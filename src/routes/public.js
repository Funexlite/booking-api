import { Router } from "express";
import { query } from "../db.js";
import * as clock from "../clock.js";
import { freeStarts } from "../availability.js";
import { HttpError } from "../middleware/errorHandler.js";
import { pLD, toLI } from "../time.js";
import { availabilityQuerySchema, p } from "../validation.js";

// No login needed
const publicRouter = Router();

async function findBusiness(s) {
    const { rows } = await query("SELECT * FROM businesses WHERE slug = $1", [s]);
    if (!rows[0]) throw new HttpError(404, "Business not found.", { code: "not_found" });
    return rows[0];
}

const groupByStaff = (rows) => {
    const map = new Map();
    for (const row of rows) {
        if (!map.has(row.staff_id)) map.set(row.staff_id, []);
        map.get(row.staff_id).push(row);
    }
    return map;
};

publicRouter.get("/businesses/:slug", async (req, res) => {
    const business = await findBusiness(req.params.slug);


    const services = await query(
        "SELECT id, name, duration_minutes, buffer_minutes, price_cents FROM services WHERE business_id = $1 AND active = true ORDER BY id",
        [business.id],
    );
    const staff = await query(
        `SELECT st.id, st.name,
        COALESCE(array_agg(ss.service_id ORDER BY ss.service_id) FILTER (WHERE ss.service_id IS NOT NULL), '{}') AS service_ids
        FROM staff st LEFT JOIN staff_services ss ON ss.staff_id = st.id
        WHERE st.business_id = $1 AND st.active = true
        GROUP BY st.id ORDER BY st.id`,
        [business.id],
    );

    res.json({
        name: business.name,
        slug: business.slug,
        timezone: business.timezone,
        slotIntervalMins: business.slot_interval_minutes,
        minNoticeMins: business.min_notice_minutes,
        maxAdvanceDays: business.max_advance_days,
        cancelWindowHours: business.cancellation_window_hours,
        autoConfirm: business.auto_confirm,
        services: services.rows.map((s) => ({
            id: s.id, name: s.name, durationMins: s.duration_minutes, bufferMins: s.buffer_minutes, priceCents: s.price_cents,
        })),
        staff: staff.rows.map((s) => ({ id: s.id, name: s.name, serviceIds: s.service_ids })),
    });
});


publicRouter.get("/businesses/:slug/availability", async (req, res) => {
    const q = p(availabilityQuerySchema, req.query);
    const business = await findBusiness(req.params.slug);

    const service = (await query("SELECT * FROM services WHERE id = $1 AND business_id = $2 AND active = true", [q.serviceId, business.id])).rows[0];
    if (!service) throw new HttpError(404, "Service not found.", { code: "not_found" });

    const staff = (
        await query(
            `SELECT st.id FROM staff st JOIN staff_services ss ON ss.staff_id = st.id
       WHERE ss.service_id = $1 AND st.active = true AND ($2::int IS NULL OR st.id = $2)
       ORDER BY st.id`,
            [service.id, q.staffId ?? null],
        )
    ).rows;
    if (q.staffId && staff.length === 0) throw new HttpError(404, "That staff member doesn't offer this service.", { code: "not_found" });

    const firstDay = pLD(q.date, business.timezone);
    if (!firstDay) throw new HttpError(400, "Invalid request.", { code: "validation_failed", details: { date: "Must be a real date, as YYYY-MM-DD." } });

    const days = Array.from({ length: q.days }, (_, i) => firstDay.plus({ days: i }).startOf("day"));
    const rangeStart = days[0].toJSDate();
    const rangeEnd = days[days.length - 1].plus({ days: 1 }).toJSDate();
    const ids = staff.map((s) => s.id);

    const hours = groupByStaff((await query("SELECT staff_id, weekday, start_minute, end_minute FROM working_hours WHERE staff_id = ANY($1::int[])", [ids])).rows);
    const timeOff = groupByStaff(
        (await query("SELECT staff_id, starts_at, ends_at FROM time_off WHERE staff_id = ANY($1::int[]) AND starts_at < $3 AND ends_at > $2", [ids, rangeStart, rangeEnd])).rows,
    );

    const booked = groupByStaff(
        (
            await query(
                `SELECT staff_id, starts_at, blocked_until FROM bookings
                WHERE staff_id = ANY($1::int[]) AND status IN ('pending', 'confirmed') 
                AND starts_at < $3 AND blocked_until > $2`,
                [ids, rangeStart, rangeEnd],
            )
        ).rows,
    );

    const now = clock.now();
    const length = service.duration_minutes * 60000;

    const result = days.map((day) => {
        const slots = new Map(); // start (ms) -> ids of staff free at that start
        for (const { id } of staff) {
            const starts = freeStarts({
                day,
                business,
                workingHours: hours.get(id) ?? [],
                durationMins: service.duration_minutes,
                bufferMins: service.buffer_minutes,
                now,
                timeOff: timeOff.get(id) ?? [],
                bookings: booked.get(id) ?? [],
            });
            for (const start of starts) slots.set(start, [...(slots.get(start) ?? []), id]);
        }
        return {
            date: day.toISODate(),
            slots: [...slots.entries()]
                .sort((a, b) => a[0] - b[0])
                .map(([start, staffIds]) => ({
                    startsAt: new Date(start),
                    endsAt: new Date(start + length),
                    local: toLI(new Date(start), business.timezone),
                    staffIds,
                })),
        };
    });


    res.json({
        business: { name: business.name, timezone: business.timezone, slotIntervalMins: business.slot_interval_minutes },
        service: { id: service.id, name: service.name, durationMins: service.duration_minutes, bufferMins: service.buffer_minutes },
        days: result,
    });
});

export default publicRouter;