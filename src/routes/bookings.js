import { Router } from "express";
import { ACTIONS } from "../stateMachine.js";
import { parseId } from "../services/access.js";
import { toApi } from "../services/bookingRows.js";
import { HttpError } from "../middleware/errorHandler.js";
import {
    bookingFilters,
    createBooking,
    getVisibleBooking,
    listBookings,
    listEvents,
    rescheduleBooking,
    transitionBooking,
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

// My bookings, as a customer
bookingRouter.get("/mine", async (req, res) => {
    const q = p(listBookingsQuerySchema, req.query);
    const { where, params } = bookingFilters("b.customer_id = $1", [req.user.id], q);
    res.json(await listBookings({ where, params, page: q.page, limit: q.limit, order: q.order }));
});

bookingRouter.get("/:id", async (req, res) => {
    const { row } = await getVisibleBooking(parseId(req.params.id, "Booking id"), req.user.id);
    res.json(toApi(row));
});

bookingRouter.get("/:id/events", async (req, res) => {
    const { row } = await getVisibleBooking(parseId(req.params.id, "Booking id"), req.user.id);
    res.json(await listEvents(row.id));
});

bookingRouter.post("/:id/reschedule", async (req, res) => {
    const { startsAt } = p(rescheduleSchema, req.body);
    res.json(await rescheduleBooking({ user: req.user, bookingId: parseId(req.params.id, "Booking id"), startsAt }));
});

// confirm, cancel, complete, no-show
bookingRouter.post("/:id/:action", async (req, res) => {
  const { action } = req.params;
  if (!Object.hasOwn(ACTIONS, action)) throw new HttpError(404, `Unknown action: ${action}.`, { code: "unknown_action" });
  const { reason } = parse(actionBodySchema, req.body);
  res.json(await transitionBooking({ user: req.user, bookingId: parseId(req.params.id, "Booking id"), action, reason: reason ?? null }));
});

export default bookingRouter;