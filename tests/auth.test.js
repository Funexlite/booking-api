import { describe, it, expect, beforeEach, afterAll } from "@jest/globals";
import jwt from "jsonwebtoken";
import { config } from "../src/config.js";
import { api, auth, closeDatabase, registerUser, resetDatabase } from "./helpers.js";

beforeEach(resetDatabase);
afterAll(closeDatabase);

describe("accounts", () => {
    it("registers, returns a token, and never exposes the password", async () => {
        const res = await api().post("/api/auth/register").send({ email: "new@test.com", password: "password123", name: "New User", timezone: "Africa/Lagos" });
        expect(res.status).toBe(201);
        expect(res.body.user).toMatchObject({ email: "new@test.com", name: "New User", timezone: "Africa/Lagos" });
        expect(typeof res.body.token).toBe("string");
        expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    });

    it("refuses a second account with the same email, however it is capitalised", async () => {
        await registerUser("dupe@test.com");
        const res = await api().post("/api/auth/register").send({ email: "DUPE@test.com", password: "password123", name: "Again" });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("email_taken");
    });

    it("rejects bad input and names each field", async () => {
        const res = await api().post("/api/auth/register").send({ email: "nope", password: "short", name: "", timezone: "Mars/Base" });
        expect(res.status).toBe(400);
        expect(Object.keys(res.body.details)).toEqual(expect.arrayContaining(["email", "password", "name", "timezone"]));
    });

    it("logs in, and gives the same 401 for a wrong password and an unknown email", async () => {
        await registerUser("login@test.com");
        const ok = await api().post("/api/auth/login").send({ email: "login@test.com", password: "password123" });
        expect(ok.status).toBe(200);

        const wrong = await api().post("/api/auth/login").send({ email: "login@test.com", password: "wrong-password" });
        const unknown = await api().post("/api/auth/login").send({ email: "nobody@test.com", password: "password123" });
        expect([wrong.status, unknown.status]).toEqual([401, 401]);
        expect(unknown.body.error).toBe(wrong.body.error);
    });

    it("rejects missing, tampered, forged and expired tokens", async () => {
        const { token } = await registerUser();
        expect((await api().get("/api/auth/me")).status).toBe(401);
        expect((await api().get("/api/auth/me").set(auth(`${token}x`))).status).toBe(401);

        const forged = jwt.sign({}, "some-other-secret-that-is-at-least-32-characters", { subject: "1" });
        expect((await api().get("/api/auth/me").set(auth(forged))).status).toBe(401);

        const expired = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 10 }, config.jwtSecret, { subject: "1" });
        const res = await api().get("/api/auth/me").set(auth(expired));
        expect(res.status).toBe(401);
        expect(res.body.code).toBe("token_expired");
    });

    it("updates the profile time zone, and refuses an invalid one", async () => {
        const { token } = await registerUser();
        const ok = await api().patch("/api/auth/me").set(auth(token)).send({ timezone: "Europe/London" });
        expect(ok.body.timezone).toBe("Europe/London");
        expect((await api().patch("/api/auth/me").set(auth(token)).send({ timezone: "Nowhere/Land" })).status).toBe(400);
        expect((await api().patch("/api/auth/me").set(auth(token)).send({})).status).toBe(400);
    });
});