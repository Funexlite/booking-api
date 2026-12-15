import { Router } from "express";
import { ACTIONS } from "../stateMachine.js";
import { parseId } from "../services/access.js";
import { toApi } from "../services/bookingRows.js";
import { HttpError } from "../middleware/errorHandler.js";
import {
    createBooking
} from "../services/bookings.js";
import {
    actionBodySchema,
    bookingCreateSchema,
    IDEMPOTENCY_KEY,
    listBookingsQuerySchema,
    p, rescheduleSchema,
} from "../validation.js";

const bookingRouter = Router();

bookingRouter.post("/", async (req, res) => {
    const input = p(bookingCreateSchema, req.body);

    const key = req.get("Idempotency-Key") ?? undefined;
    if (key !== undefined && !IDEMPOTENCY_KEY.test(key)) {
        throw new HttpError(400, "Idempotency-Key must be 8 to 128 characters: letters, numbers and . _ : -", { code: "invalid_idempotency_key" });
    }

    const result = await createBooking({ user: req.user, input, idempotencyKey: key });
    if (result.replayed) res.set("Idempotent-Replayed", "true");
    res.status(result.status).json(result.body);
});