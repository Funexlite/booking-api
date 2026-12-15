import { Router } from "express";
import { query, withTransaction } from "../db.js";
import * as clock from "../clock.js";
import { HttpError } from "../middleware/errorHandler.js";
import { toServiceApi, toStaffApi } from "../serializers.js";
import {
    buildUpdate,
    ownedService,
    ownedStaff,
    parseId
} from "../services/access.js";
import { rPCl } from "../time.js";
import {
    p,
    servicePatchSchema,
    staffPatchSchema,
    staffServicesSchema,
    timeOffSchema,
    toMinuteRows,
    workingHoursSchema,
} from "../validation.js";

const lockStaff = (client, staffId) =>
    client.query("SELECT id FROM staff WHERE id = $1 FOR UPDATE", [staffId]);


const toTimeOffApi = (r) =>
({
    id: r.id,
    staffId: r.staff_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    reason: r.reason
});

export const staffRouter = Router();

staffRouter.patch("/:staffId", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    const changes = p(staffPatchSchema, req.body);
    const { sets, values } = buildUpdate(changes, { name: "name", active: "active" });
    const { rows } = await query(`UPDATE staff SET ${sets.join(", ")} WHERE id = $${values.length + 1} RETURNING *`, [...values, staff.id]);
    res.json(toStaffApi(rows[0]));
});

const readHours = async (staffId) => {
    const { rows } = await query(
        "SELECT weekday, start_minute, end_minute FROM working_hours WHERE staff_id = $1 ORDER BY weekday, start_minute",
        [staffId],
    );
    return rows.map((r) => ({ weekday: r.weekday, start: rPCl(r.start_minute), end: rPCl(r.end_minute) }));
};

staffRouter.get("/:staffId/working-hours", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    res.json({ timezone: staff.timezone, hours: await readHours(staff.id) });
});

// Replaces the whole weekly schedule
staffRouter.put("/:staffId/working-hours", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    const { hours } = p(workingHoursSchema, req.body);

    await withTransaction(async (client) => {
        await lockStaff(client, staff.id); // so a booking can't be checked against half-replaced hours
        await client.query("DELETE FROM working_hours WHERE staff_id = $1", [staff.id]);
        for (const row of toMinuteRows(hours)) {
            await client.query(
                "INSERT INTO working_hours (staff_id, weekday, start_minute, end_minute) VALUES ($1, $2, $3, $4)",
                [staff.id, row.weekday, row.startMinute, row.endMinute],
            );
        }
    });
    res.json({ timezone: staff.timezone, hours: await readHours(staff.id) });
});

staffRouter.put("/:staffId/services", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    const { serviceIds } = p(staffServicesSchema, req.body);
    const unique = [...new Set(serviceIds)];

    const valid = await query("SELECT id FROM services WHERE business_id = $1 AND id = ANY($2::int[])", [staff.business_id, unique]);
    if (valid.rowCount !== unique.length) {
        throw new HttpError(400, "Invalid request.", { code: "validation_failed", details: { serviceIds: "Every id must be a service of this business." } });
    }

    await withTransaction(async (client) => {
        await lockStaff(client, staff.id);
        await client.query("DELETE FROM staff_services WHERE staff_id = $1", [staff.id]);
        await client.query("INSERT INTO staff_services (staff_id, service_id) SELECT $1::int, unnest($2::int[])", [staff.id, unique]);
    });
    res.json({ staffId: staff.id, serviceIds: unique });
});


staffRouter.post("/:staffId/time-off", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    const input = p(timeOffSchema, req.body);

    const created = await withTransaction(async (client) => {
        await lockStaff(client, staff.id);
        const clash = await client.query(
            `SELECT id FROM bookings
            WHERE staff_id = $1 AND status IN ('pending', 'confirmed')
            AND tstzrange(starts_at, ends_at) && tstzrange($2::timestamptz, $3::timestamptz)`,
            [staff.id, input.startsAt, input.endsAt],
        );
        if (clash.rowCount > 0) {
            throw new HttpError(409, "Existing bookings fall inside that time. Cancel or reschedule them first.", {
                code: "time_off_conflict",
                details: { bookingIds: clash.rows.map((r) => r.id).join(", ") },
            });
        }
        const { rows } = await client.query(
            "INSERT INTO time_off (staff_id, starts_at, ends_at, reason) VALUES ($1, $2, $3, $4) RETURNING *",
            [staff.id, input.startsAt, input.endsAt, input.reason ?? null],
        );
        return rows[0];
    });
    res.status(201).json(toTimeOffApi(created));
});

// Only time off that hasn't finished yet
staffRouter.get("/:staffId/time-off", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    const { rows } = await query("SELECT * FROM time_off WHERE staff_id = $1 AND ends_at > $2 ORDER BY starts_at", [staff.id, clock.now()]);
    res.json(rows.map(toTimeOffApi));
});


// /api/services
export const servicesRouter = Router();

servicesRouter.patch("/:serviceId", async (req, res) => {
    const service = await ownedService(parseId(req.params.serviceId, "Service id"), req.user.id);
    const changes = p(servicePatchSchema, req.body);
    const { sets, values } = buildUpdate(changes, {
        name: "name", durationMinutes: "duration_minutes", bufferMinutes: "buffer_minutes", priceCents: "price_cents", active: "active",
    });
    const { rows } = await query(`UPDATE services SET ${sets.join(", ")} WHERE id = $${values.length + 1} RETURNING *`, [...values, service.id]);
    res.json(toServiceApi(rows[0]));
});

// /api/time-off

export const timeOffRouter = Router();

timeOffRouter.delete("/:timeOffId", async (req, res) => {
    const id = parseId(req.params.timeOffId, "Time off id");
    const { rowCount } = await query(
        `DELETE FROM time_off t USING staff st, businesses bu
     WHERE t.id = $1 AND st.id = t.staff_id AND bu.id = st.business_id AND bu.owner_id = $2`,
        [id, req.user.id],
    );
    if (rowCount === 0) throw new HttpError(404, "Time off not found.", { code: "not_found" });
    res.status(204).end();
});