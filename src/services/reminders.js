import { pool } from "../db.js";
import * as clock from "../clock.js";
import { config } from "../config.js";
import { loadBooking } from "./bookingRows.js";
import { toReminder } from "./messages.js";
import { notify } from "./notifier.js";

// -> Scheduling: called inside the same transaction that confirms, creates or moves a booking

export async function schReminders(client, booking, now = clock.now()) {
    await cancelReminders(client, booking.id);
    for (const offset of config.reminderOffsetsMins) {
        const dueAt = new Date(booking.starts_at.getTime() - offset * 60000);
        if (dueAt <= now) continue;
        await client.query(
            "INSERT INTO reminders (booking_id, offset_minutes, due_at, next_attempt_at) VALUES ($1, $2, $3, $3)",
            [booking.id, offset, dueAt],
        );
    }
}

export async function cancelReminders(client, bookingId) {
    await client.query(
        "UPDATE reminders SET status = 'cancelled', locked_until = NULL WHERE booking_id = $1 AND status IN ('scheduled', 'processing')",
        [bookingId],
    );
}


// The worker 


//any number of workers can run at once, each gets different rows, and no reminder is sent twice.
const CLAIM =
    `UPDATE reminders r
  SET status = 'processing', attempts = r.attempts + 1, locked_until = $1::timestamptz + interval '5 minutes'
  WHERE r.id IN (
    SELECT id FROM reminders
    WHERE (status = 'scheduled' AND next_attempt_at <= $1::timestamptz)
       OR (status = 'processing' AND locked_until < $1::timestamptz)
    ORDER BY next_attempt_at
    LIMIT $2
    FOR UPDATE SKIP LOCKED
  )
  RETURNING r.*`;

export async function processDueReminders({ now = clock.now(), batchSize = 25 } = {}) {
    const claimed = await pool.query(CLAIM, [now, batchSize]);
    const result = { claimed: claimed.rowCount, sent: 0, skipped: 0, retried: 0, failed: 0 };

    for (const reminder of claimed.rows) {
        result[await handle(reminder, now)] += 1;
    }
    return result;
}


async function handle(reminder, now) {
    const booking = await loadBooking(pool, reminder.booking_id);

    // Re-check before sending: the booking may have been cancelled or moved since this was scheduled
    const stillValid =
        booking &&
        booking.status === "confirmed" &&
        booking.starts_at > now &&
        booking.starts_at.getTime() - reminder.offset_minutes * 60_000 === reminder.due_at.getTime();

    if (!stillValid) {
        await pool.query("UPDATE reminders SET status = 'cancelled', locked_until = NULL WHERE id = $1", [reminder.id]);
        return "skipped";
    }

    try {
        await notify(pool, { userId: booking.customer_id, bookingId: booking.id, ...toReminder(booking, reminder.offset_minutes) });
        await pool.query(
            "UPDATE reminders SET status = 'sent', sent_at = $2, locked_until = NULL, last_error = NULL WHERE id = $1",
            [reminder.id, now],
        );
        return "sent";
    } catch (error) {
        // Try again later with exponential backoff (2, 4, 8, 16 minutes ... capped at an hour), then give up
        const exhausted = reminder.attempts >= config.reminderMaxAtts;
        const backoffMs = Math.min(2 ** reminder.attempts * 60_000, 3_600_000);
        await pool.query(
            "UPDATE reminders SET status = $2, next_attempt_at = $3, locked_until = NULL, last_error = $4 WHERE id = $1",
            [reminder.id, exhausted ? "failed" : "scheduled", new Date(now.getTime() + backoffMs), String(error.message).slice(0, 500)],
        );
        return exhausted ? "failed" : "retried";
    }
}