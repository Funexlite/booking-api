import { Router } from "express";
import bcrypt from "bcryptjs";
import { config } from "../config.js";
import { query } from "../db.js";
import { HttpError } from "../middleware/errorHandler.js";
import { rA } from "../middleware/requireAuth.js";
import { toUserApi } from "../serializers.js";
import { sT } from "../tokens.js";
import { loginSchema, p, profilePatchSchema, regSchema } from "../validation.js";
import { buildUpdate } from "../services/access.js";

const authRouter = Router();

const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", config.bcryptRounds);

authRouter.post("/register", async (req, res) => {
    const { email, password, name, timezone } = p(regSchema, req.body);
    const pwdHash = await bcrypt.hash(password, config.bcryptRounds);

    try {
        const { rows } = await query(
            "INSERT INTO users (email, password_hash, name, timezone) VALUES ($1, $2, $3, $4) RETURNING *",
            [email, pwdHash, name, timezone],
        );
        res.status(201).json({ user: toUserApi(rows[0]), token: sT(rows[0]) });
    } catch (err) {
        if (err.code === "23505") throw new HttpError(409, "An account with this email already exists.", { code: "email_taken" });
        throw err;
    }
});

authRouter.post("/login", async (req, res) => {
    const { email, pwd } = p(loginSchema, req.body);
    const { rows } = await query("SELECT * FROM users WHERE email = $1", [email]);
    const user = rows[0];

    const matches = await bcrypt.compare(pwd, user ? user.password_hash : DUMMY_HASH);
    if (!user || !matches) throw new HttpError(401, "Invalid email or password.", { code: "invalid_credentials" });

    res.json({ user: toUserApi(user), token: sT(user) });
});

authRouter.get("/me", rA, async (req, res) => {
    const { rows } = await query("SELECT * FROM users WHERE id = $1", [req.user.id]);
    if (!rows[0]) throw new HttpError(401, "This account no longer exists.", { code: "invalid_token" });
    res.json(toUserApi(rows[0]));
});

// The time zone here decides how reminders are worded for this person
authRouter.patch("/me", rA, async (req, res) => {
    const changes = p(profilePatchSchema, req.body);
    const { sets, values } = buildUpdate(changes, { name: "name", timezone: "timezone" });
    const { rows } = await query(`UPDATE users SET ${sets.join(", ")} WHERE id = $${values.length + 1} RETURNING *`, [...values, req.user.id]);
    res.json(toUserApi(rows[0]));
});

export default authRouter;