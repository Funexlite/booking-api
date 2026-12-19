import { describe, it, expect, afterAll, beforeAll } from "@jest/globals";
import { api, closeDatabase, initializeDatabase } from "./helpers.js";

beforeAll(initializeDatabase);
afterAll(closeDatabase);

describe("the app", () => {
    it("answers the health check", async () => {
        const res = await api().get("/api/health");
        expect(res.status).toBe(200);
        expect(res.body.status).toBe("ok");
    });

    it("returns JSON 404 for unknown routes", async () => {
        const res = await api().get("/api/nope");
        expect(res.status).toBe(404);
        expect(res.body.code).toBe("route_not_found");
    });

    it("returns 400 for a body that isn't valid JSON", async () => {
        const res = await api().post("/api/auth/login").set("Content-Type", "application/json").send('{"email":');
        expect(res.status).toBe(400);
        expect(res.body.code).toBe("invalid_json");
    });

    it("protects private routes and leaves the booking page public", async () => {
        expect((await api().get("/api/businesses")).status).toBe(401);
        expect((await api().get("/api/bookings/mine")).status).toBe(401);
        expect((await api().get("/api/public/businesses/nothing-here")).status).toBe(404);
    });

    it("serves the API description", async () => {
        const res = await api().get("/api/openapi.json");
        expect(res.status).toBe(200);
        expect(res.body.openapi).toBeDefined();
    });
});