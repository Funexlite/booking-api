import bcrypt from "bcryptjs";
import { DateTime } from "luxon";
import { pool, query } from "../src/db.js";
import { createBooking, transitionBooking } from "../src/services/bookings.js";

// Builds a demo business ("Glow Studio", a hair salon in London) with two stylists and a few bookings,
// plus an owner account and a customer account
const OWNER = process.env.DEMO_OWNER_EMAIL ?? "owner@bookly.example";
const CUSTOMER = process.env.DEMO_CUSTOMER_EMAIL ?? "customer@bookly.example";
const PASSWORD = process.env.DEMO_PASSWORD ?? "demo-password";
const ZONE = "Europe/London";

try {
    const hash = await bcrypt.hash(PASSWORD, 12);
    await query("DELETE FROM users WHERE email = ANY($1::text[])", [[OWNER, CUSTOMER]]); 

    const user = async (email, name, timezone) =>
        (await query("INSERT INTO users (email, password_hash, name, timezone) VALUES ($1, $2, $3, $4) RETURNING id", [email, hash, name, timezone])).rows[0].id;
    const ownerId = await user(OWNER, "Demo Owner", "Europe/London");
    const customerId = await user(CUSTOMER, "Demo Customer", "Africa/Lagos");

    const businessId = (
        await query(
            "INSERT INTO businesses (owner_id, name, slug, timezone, cancellation_window_hours) VALUES ($1, 'Glow Studio', 'glow-studio', $2, 24) RETURNING id",
            [ownerId, ZONE],
        )
    ).rows[0].id;

    const service = async (name, duration, buffer, price) =>
        (await query("INSERT INTO services (business_id, name, duration_minutes, buffer_minutes, price_cents) VALUES ($1, $2, $3, $4, $5) RETURNING id", [businessId, name, duration, buffer, price])).rows[0].id;
    const haircut = await service("Haircut", 45, 15, 4500);
    const colour = await service("Colour", 90, 15, 9000);
    const beard = await service("Beard trim", 20, 0, 1800);

    const staff = async (name, serviceIds, saturday) => {
        const id = (await query("INSERT INTO staff (business_id, name) VALUES ($1, $2) RETURNING id", [businessId, name])).rows[0].id;
        for (let weekday = 1; weekday <= 5; weekday++) {
            await query("INSERT INTO working_hours (staff_id, weekday, start_minute, end_minute) VALUES ($1, $2, 540, 750), ($1, $2, 810, 1050)", [id, weekday]); // 09:00-12:30, 13:30-17:30
        }
        if (saturday) await query("INSERT INTO working_hours (staff_id, weekday, start_minute, end_minute) VALUES ($1, 6, 600, 900)", [id]); // 10:00-15:00
        await query("INSERT INTO staff_services (staff_id, service_id) SELECT $1::int, unnest($2::int[])", [id, serviceIds]);
        return id;
    };
    const ada = await staff("Ada", [haircut, colour], true);
    const ben = await staff("Ben", [haircut, beard], false);

    // Bookings on upcoming weekdays at local wall-clock times, converted to instants
    const at = (daysAhead, hour, minute = 0) => {
        let day = DateTime.now().setZone(ZONE).plus({ days: daysAhead }).startOf("day");
        while (day.weekday > 5) day = day.plus({ days: 1 });
        return day.set({ hour, minute }).toJSDate();
    };
    const customer = { id: customerId };
    const made = [];
    for (const [serviceId, staffId, startsAt] of [
        [haircut, ada, at(3, 10)],
        [colour, ada, at(3, 13, 30)],
        [beard, ben, at(4, 11)],
        [haircut, ben, at(6, 15)],
    ]) {
        try {
            made.push((await createBooking({ user: customer, input: { serviceId, staffId, startsAt } })).body);
        } catch (error) {
            console.warn("Skipped a sample booking:", error.message);
        }
    }
    if (made[3]) await transitionBooking({ user: customer, bookingId: made[3].id, action: "cancel", reason: "Change of plans" });

    console.log(`Demo ready. Public page: GET /api/public/businesses/glow-studio`);
    console.log(`Owner: ${OWNER} / ${PASSWORD}    Customer: ${CUSTOMER} / ${PASSWORD}    (${made.length} sample bookings)`);
} catch (error) {
    console.error("Seeding failed:", error.message);
    process.exitCode = 1;
} finally {
    await pool.end();
}