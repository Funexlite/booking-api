import { readFileSync } from "node:fs";
import request from "supertest";
import app from "../src/app.js";
import { pool } from "../src/db.js";
import { setNow } from "../src/clock.js";

// SAFETY: these tests wipe the tables. Refuse to run unless the database is clearly a test one.
const url = process.env.DATABASE_URL;
if (!url || !/test/i.test(new URL(url).pathname)) {
    throw new Error('Refusing to run: DATABASE_URL must point at a database whose name contains "test".');
}

// The tests freeze the app's clock. 1 March 2027 is a Monday, and well before the US and UK clock changes.
export const NOW = new Date("2027-03-01T00:00:00Z");
export const TUESDAY_9AM = Date.parse("2027-03-02T14:00:00Z"); // 09:00 in New York (EST, UTC-5)

export const api = () => request(app);
export const auth = (token) => ({ Authorization: `Bearer ${token}` });

export async function initializeDatabase() {
    const { rows } = await pool.query(`
        SELECT to_regclass('public.users') AS users,
               to_regclass('public.businesses') AS businesses,
               to_regclass('public.bookings') AS bookings
    `);
    const schema = rows[0];
    if (schema.users && schema.businesses && schema.bookings) return;
    if (schema.users || schema.businesses || schema.bookings) {
        throw new Error("The test database schema is only partially initialized.");
    }

    for (const migration of ["001_users.sql", "002_business.sql", "003_bookings.sql", "004_support.sql"]) {
        const sql = readFileSync(new URL(`../sql/${migration}`, import.meta.url), "utf8");
        await pool.query(sql);
    }
}

// "minutes after Tuesday 09:00 New York time", as an ISO instant
export const at = (minutes = 0, base = TUESDAY_9AM) => new Date(base + minutes * 60_000).toISOString();

export async function resetDatabase() {
    await pool.query("TRUNCATE users RESTART IDENTITY CASCADE");
    setNow(NOW);
}

export async function closeDatabase() {
    setNow(null);
    await pool.end();
}

export async function registerUser(email = "owner@test.com", { name = "Test User", timezone = "UTC" } = {}) {
    const res = await api().post("/api/auth/register").send({ email, password: "password123", name, timezone });
    return { token: res.body.token, user: res.body.user };
}

// A business in New York with one service and staff who work 09:00-17:00 every day
export async function setupBusiness(owner, { business = {}, staffCount = 1, duration = 30, buffer = 0 } = {}) {
    const created = await api().post("/api/businesses").set(auth(owner.token)).send({ name: "Test Salon", timezone: "America/New_York", ...business });
    const service = await api()
        .post(`/api/businesses/${created.body.id}/services`)
        .set(auth(owner.token))
        .send({ name: "Cut", durationMinutes: duration, bufferMinutes: buffer });

    const staff = [];
    for (let i = 1; i <= staffCount; i++) {
        const member = await api().post(`/api/businesses/${created.body.id}/staff`).set(auth(owner.token)).send({ name: `Staff ${i}` });
        await api()
            .put(`/api/staff/${member.body.id}/working-hours`)
            .set(auth(owner.token))
            .send({ hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: "09:00", end: "17:00" })) });
        await api().put(`/api/staff/${member.body.id}/services`).set(auth(owner.token)).send({ serviceIds: [service.body.id] });
        staff.push(member.body);
    }
    return { business: created.body, service: service.body, staff };
}

export const book = (token, body, headers = {}) => api().post("/api/bookings").set({ ...auth(token), ...headers }).send(body);

export const liveBookings = async () =>
    (await pool.query("SELECT COUNT(*)::int AS n FROM bookings WHERE status IN ('pending', 'confirmed')")).rows[0].n;

// True if any two live bookings of one staff member overlap: it must always be false
export const hasOverlap = async () =>
    (
        await pool.query(`
      SELECT COUNT(*)::int AS n FROM bookings a JOIN bookings b
        ON a.id < b.id AND a.staff_id = b.staff_id
       AND a.status IN ('pending', 'confirmed') AND b.status IN ('pending', 'confirmed')
       AND tstzrange(a.starts_at, a.blocked_until) && tstzrange(b.starts_at, b.blocked_until)`)
    ).rows[0].n > 0;