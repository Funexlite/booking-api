import { Router } from "express";
import { query } from "../db.js";

const msgRouter = Router();

msgRouter.get("/", async (req, res) => {
    const unreadOnly = req.query.unread === "true";
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const { rows } = await query(
        `SELECT id, booking_id AS "bookingId", kind, title, body, created_at AS "createdAt", read_at AS "readAt"
        FROM notifications WHERE user_id = $1 ${unreadOnly ? "AND read_at IS NULL" : ""}
        ORDER BY id DESC LIMIT $2`,
        [req.user.id, limit],
    );
    res.json(rows);
});

msgRouter.post("/read-all", async (req, res) => {
    const { rowCount } = await query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [req.user.id]);
    res.json({ marked: rowCount });
});

export default msgRouter;