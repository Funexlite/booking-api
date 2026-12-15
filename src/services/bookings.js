import { createHash } from "node:crypto";
import { query, withTransaction } from "../db.js";
import * as clock from "../clock.js";
import { checkSlot } from "../availability.js";
import { HttpError } from "../middleware/errorHandler.js";
import { decide, decideReschedule } from "../stateMachine.js";
import { FULL_FROM, FULL_SELECT, loadBooking, toApi } from "./bookingRows.js";
import * as messages from './messages.js';
import { notify } from "./notifier.js";
import { cancelReminders, schReminders } from "./reminders.js";


// DOUBLE BOOKING IS PREVENTED
// Two requests for the same person queue up one behind the other
// The bookings table has an EXCLUSION CONSTRAINT

const lockStaff = (client, staffId) =>
    client.query("SELECT id FROM staff WHERE id = $1 FOR UPDATE", [staffId]);

const roleOf = (row, userId) =>
    (row.owner_id === userId ? "owner" : row.customer_id === userId ? "customer" : null);

const REASON_MESSAGES = {
    outside_hours: () => "That time is outside the staff member's working hours, or doesn't fall on the booking grid.",
    too_soon: (b) => `Bookings need at least ${b.min_notice_minutes} minutes' notice.`,
    too_far: (b) => `Bookings can only be made up to ${b.max_advance_days} days ahead.`,
    time_off: () => "The staff member is unavailable at that time.",
};
const describeReason = (reason, business) => REASON_MESSAGES[reason](business);

async function recordEvent(client, { bookingId, action, from = null, to, actorId = null, actorRole, detail = null, at }) {
    await client.query(
        `INSERT INTO booking_events (booking_id, action, from_status, to_status, actor_id, actor_role, detail, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [bookingId, action, from, to, actorId, actorRole, detail ? JSON.stringify(detail) : null, at],
    );
}

// Is this staff member free at this instant, and does the slot obey every availability rule
async function evaluateSlot(client, { staffId, business, durationMinutes, bufferMinutes, startsAt, now, excludeBookingId = null }) {
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
    const blockedUntil = new Date(endsAt.getTime() + bufferMinutes * 60_000);

    const hours = await client.query("SELECT weekday, start_minute, end_minute FROM working_hours WHERE staff_id = $1", [staffId]);
    const timeOff = await client.query(
        "SELECT starts_at, ends_at FROM time_off WHERE staff_id = $1 AND ends_at > $2 AND starts_at < $3",
        [staffId, startsAt, endsAt],
    );

    const verdict = checkSlot({ startsAt, business, workingHours: hours.rows, durationMinutes, now, timeOff: timeOff.rows });
    if (!verdict.ok) return { ok: false, kind: "invalid", reason: verdict.reason };

    const conflict = await client.query(
        `SELECT 1 FROM bookings
     WHERE staff_id = $1 AND status IN ('pending', 'confirmed')
       AND tstzrange(starts_at, blocked_until) && tstzrange($2::timestamptz, $3::timestamptz)
       AND ($4::int IS NULL OR id <> $4)
     LIMIT 1`,
        [staffId, startsAt, blockedUntil, excludeBookingId],
    );
    if (conflict.rowCount > 0) return { ok: false, kind: "conflict" };

    return { ok: true, endsAt, blockedUntil };
}

// create

const hashRequest = ({ serviceId, staffId, startsAt, note }) =>
    createHash("sha256").update(JSON.stringify({ serviceId, staffId: staffId ?? null, startsAt: startsAt.toISOString(), note: note ?? null })).digest("hex");

// Idempotency: a client that times out can safely repeat the request with the same Idempotency-Key.
// The key row is inserted inside the booking transaction
async function claimIdempotencyKey(client, userId, key, requestHash) {
    const inserted = await client.query(
        "INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3) ON CONFLICT (user_id, key) DO NOTHING RETURNING key",
        [userId, key, requestHash],
    );
    if (inserted.rowCount === 1) return null; // first time we've seen this key

    const { rows } = await client.query(
        "SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id = $1 AND key = $2", 
        [userId, key]
    );
    const saved = rows[0];
    if (saved.request_hash !== requestHash) {
        throw new HttpError(422, 
            "This Idempotency-Key was already used with a different request.", 
            { code: "idempotency_key_reuse" }
        );
    }
    if (!saved.response_body) {
        throw new HttpError(409, "A request with this Idempotency-Key is still being processed.", { code: "idempotency_in_progress" });
    }
    return { status: saved.response_status, body: saved.response_body, replayed: true };
}

export async function createBooking({ user, input, idempotencyKey }) {
    const now = clock.now();
    const requestHash = hashRequest(input);

    return withTransaction(async (client) => {
        if (idempotencyKey) {
            const replay = await claimIdempotencyKey(client, user.id, idempotencyKey, requestHash);
            if (replay) return replay;
        }

        const service = (
            await client.query(
                `SELECT s.id, s.name, s.duration_minutes, s.buffer_minutes, s.active,
                bu.id AS business_id, bu.owner_id, bu.timezone, bu.slot_interval_minutes,
                bu.min_notice_minutes, bu.max_advance_days, bu.auto_confirm
                FROM services s JOIN businesses bu ON bu.id = s.business_id WHERE s.id = $1`,
                [input.serviceId],
            )
        ).rows[0];
        if (!service || !service.active) throw new HttpError(404, "Service not found.", { code: "not_found" });

        const candidates = (
            await client.query(
                `SELECT st.id FROM staff st JOIN staff_services ss ON ss.staff_id = st.id
                WHERE ss.service_id = $1 AND st.active = true AND ($2::int IS NULL OR st.id = $2)
                ORDER BY st.id`,
                [service.id, input.staffId ?? null],
            )
        ).rows;
        if (candidates.length === 0) {
            throw new HttpError(422, input.staffId ? "That staff member doesn't offer this service." : "No staff member currently offers this service.", { code: "no_staff" });
        }

        // Try each candidate in ascending id order
        let chosen = null;
        let sawConflict = false;
        let firstReason = null;
        for (const staff of candidates) {
            await lockStaff(client, staff.id);
            const verdict = await evaluateSlot(client, {
                staffId: staff.id,
                business: service,
                durationMinutes: service.duration_minutes,
                bufferMinutes: service.buffer_minutes,
                startsAt: input.startsAt,
                now,
            });
            if (verdict.ok) {
                chosen = { staffId: staff.id, ...verdict };
                break;
            }
            if (verdict.kind === "conflict") sawConflict = true;
            else firstReason ??= verdict.reason;
        }

        if (!chosen) {
            if (sawConflict) throw new HttpError(409, "That time is no longer available.", { code: "slot_unavailable" });
            throw new HttpError(422, describeReason(firstReason, service), { code: "slot_invalid", details: { reason: firstReason } });
        }

        const status = service.auto_confirm ? "confirmed" : "pending";
        const inserted = await client.query(
            `INSERT INTO bookings
                (business_id, staff_id, service_id, customer_id, starts_at, ends_at, blocked_until, status, customer_note, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
            RETURNING id`,
            [service.business_id, chosen.staffId, service.id, user.id, input.startsAt, chosen.endsAt, chosen.blockedUntil, status, input.note ?? null, now],
        );

        const row = await loadBooking(client, inserted.rows[0].id);
        await recordEvent(client, { bookingId: row.id, action: "create", to: status, actorId: user.id, actorRole: roleOf(row, user.id), at: now });
        if (status === "confirmed") await schReminders(client, row, now);

        await notify(client, { userId: row.owner_id, bookingId: row.id, ...messages.toOwnerNewBooking(row) });
        await notify(client, { userId: user.id, bookingId: row.id, ...messages.toCustomerBookingReceived(row) });

        const body = toApi(row);
        if (idempotencyKey) {
            await client.query(
                "UPDATE idempotency_keys SET response_status = 201, response_body = $3 WHERE user_id = $1 AND key = $2",
                [user.id, idempotencyKey, JSON.stringify(body)],
            );
        }
        return { status: 201, body };
    });
}

// state changes

async function notifyAfterTransition(client, { row, action, role, reason }) {
    if (action === "confirm") {
        await notify(client, { userId: row.customer_id, bookingId: row.id, ...messages.toCustomerConfirmed(row) });
    } else if (action === "cancel") {
        if (role === "customer") await notify(client, { userId: row.owner_id, bookingId: row.id, ...messages.toOwnerCancelled(row, reason) });
        else await notify(client, { userId: row.customer_id, bookingId: row.id, ...messages.toCustomerCancelled(row, role, reason) });
    } else if (action === "no-show") {
        await notify(client, { userId: row.customer_id, bookingId: row.id, ...messages.toCustomerNoShow(row) });
    }
}

// confirm, cancel, complete or no-show. `user: null` means the system itself acts (the expiry job)
export async function applyTransition(client, { bookingId, action, user, reason = null, now = clock.now() }) {
    const before = await loadBooking(client, bookingId, { lock: true });
    if (!before) throw new HttpError(404, "Booking not found.", { code: "not_found" });

    const role = user === null ? "system" : roleOf(before, user.id);
    if (!role) throw new HttpError(404, "Booking not found.", { code: "not_found" });

    const { to } = decide({ action, booking: before, business: before, role, now });

    await client.query(
        `UPDATE bookings
        SET status = $2::text, updated_at = $3::timestamptz,
            cancelled_at = CASE WHEN $2::text = 'cancelled' THEN $3::timestamptz ELSE cancelled_at END,
            cancel_reason = CASE WHEN $2::text = 'cancelled' THEN $4::text ELSE cancel_reason END
        WHERE id = $1`,
        [bookingId, to, now, reason],
    );

    const row = await loadBooking(client, bookingId);
    await recordEvent(client, 
        { bookingId, action, from: before.status, to, actorId: user?.id ?? null, actorRole: role, detail: reason ? { reason } : null, at: now }
    );

    if (to === "confirmed") await schReminders(client, row, now);
    else await cancelReminders(client, bookingId);

    await notifyAfterTransition(client, { row, action, role, reason });
    return toApi(row);
}

export const transitionBooking = ({ user, bookingId, action, reason }) =>
    withTransaction((client) => applyTransition(client, { bookingId, action, user, reason }));

export async function rescheduleBooking({ user, bookingId, startsAt }) {
    const now = clock.now();

    return withTransaction(async (client) => {
        // Lock order: staff first, then booking. We need the booking's staff id to take the staff lock.
        const peek = await client.query("SELECT staff_id FROM bookings WHERE id = $1", [bookingId]);
        if (peek.rowCount === 0) throw new HttpError(404, "Booking not found.", { code: "not_found" });
        await lockStaff(client, peek.rows[0].staff_id);

        const before = await loadBooking(client, bookingId, { lock: true });
        const role = roleOf(before, user.id);
        if (!role) throw new HttpError(404, "Booking not found.", { code: "not_found" });

        decideReschedule({ booking: before, business: before, role, now });

        if (before.starts_at.getTime() === startsAt.getTime()) {
            throw new HttpError(422, "The booking is already at that time.", { code: "no_change" });
        }

        const verdict = await evaluateSlot(client, {
            staffId: before.staff_id,
            business: before,
            durationMinutes: before.duration_minutes,
            bufferMinutes: before.buffer_minutes,
            startsAt,
            now,
            excludeBookingId: before.id, // the booking must not conflict with its own old time
        });
        if (!verdict.ok) {
            if (verdict.kind === "conflict") throw new HttpError(409, "That time is no longer available.", { code: "slot_unavailable" });
            throw new HttpError(422, describeReason(verdict.reason, before), { code: "slot_invalid", details: { reason: verdict.reason } });
        }

        await client.query(
            "UPDATE bookings SET starts_at = $2, ends_at = $3, blocked_until = $4, updated_at = $5 WHERE id = $1",
            [before.id, startsAt, verdict.endsAt, verdict.blockedUntil, now],
        );

        const row = await loadBooking(client, before.id);
        await recordEvent(client, {
            bookingId: row.id, action: "reschedule", from: before.status, to: row.status, actorId: user.id, actorRole: role, at: now,
            detail: { from: before.starts_at, to: startsAt },
        });
        if (row.status === "confirmed") await schReminders(client, row, now);

        const other = role === "customer" ? { userId: row.owner_id, forCustomer: false } : { userId: row.customer_id, forCustomer: true };
        await notify(client, { userId: other.userId, bookingId: row.id, ...messages.toRescheduled(row, before.starts_at, other.forCustomer) });

        return toApi(row);
    });
}

// Cancels pending bookings nobody confirmed in time
export async function expirePendingBookings({ now = clock.now(), limit = 50 } = {}) {
    const { rows } = await query(
        `SELECT b.id FROM bookings b JOIN businesses bu ON bu.id = b.business_id
     WHERE b.status = 'pending' AND b.created_at <= $1::timestamptz - make_interval(hours => bu.pending_expiry_hours)
     ORDER BY b.created_at LIMIT $2`,
        [now, limit],
    );

    let expired = 0;
    for (const { id } of rows) {
        try {
            await withTransaction((client) => applyTransition(client, { bookingId: id, action: "cancel", user: null, reason: "Not confirmed in time", now }));
            expired += 1;
        } catch (error) {
            if (error instanceof HttpError) continue; 
        }
    }
    return { expired };
}

//reading
// Used by the "who can see this booking" checks
export async function getVisibleBooking(id, userId) {
    const row = await loadBooking({ query }, id);
    if (!row || !roleOf(row, userId)) throw new HttpError(404, "Booking not found.", { code: "not_found" });
    return { row, role: roleOf(row, userId) };
}

export function bookingFilters(base, baseParams, { status = [], from, to, staffId } = {}) {
    const where = [base];
    const params = [...baseParams];
    if (status.length > 0) {
        params.push(status);
        where.push(`b.status = ANY($${params.length})`);
    }
    if (from) {
        params.push(from);
        where.push(`b.starts_at >= $${params.length}`);
    }
    if (to) {
        params.push(to);
        where.push(`b.starts_at < $${params.length}`);
    }
    if (staffId) {
        params.push(staffId);
        where.push(`b.staff_id = $${params.length}`);
    }
    return { where: where.join(" AND "), params };
}

export async function listBookings({ where, params, page, limit, order }) {
    const count = await query(`SELECT COUNT(*)::int AS total FROM bookings b WHERE ${where}`, params);
    const total = count.rows[0].total;
    const { rows } = await query(
        `SELECT ${FULL_SELECT} ${FULL_FROM} WHERE ${where}
        ORDER BY b.starts_at ${order === "desc" ? "DESC" : "ASC"}, b.id
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, (page - 1) * limit],
    );
    return { data: rows.map(toApi), meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function listEvents(bookingId) {
    const { rows } = await query(
        `SELECT action, from_status AS "from", to_status AS "to", actor_role AS "actorRole", actor_id AS "actorId",
            detail, created_at AS "createdAt"
        FROM booking_events WHERE booking_id = $1 ORDER BY id`,
        [bookingId],
    );
    return rows;
}

