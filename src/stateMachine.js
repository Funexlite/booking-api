import { HttpError } from "./middleware/errorHandler.js";

export const BOOKING_STATUSES = ["pending", "confirmed", "cancelled", "completed", "no_show"];

export const ACTIVE_STATUSES = ["pending", "confirmed"];

export const ACTIONS = {
    confirm: { from: ["pending"], to: "confirmed", actors: ["owner"] },
    cancel: { from: ["pending", "confirmed"], to: "cancelled", actors: ["owner", "customer", "system"] },
    complete: { from: ["confirmed"], to: "completed", actors: ["owner"], afterStart: true },
    "no-show": { from: ["confirmed"], to: "no_show", actors: ["owner"], afterStart: true },
};

function assertOutWindow({ booking, business, role, now, action }) {
    if (role !== "customer" || booking.status !== "confirmed") return;
    const hoursLeft = (booking.starts_at.getTime() - now.getTime()) / 3_600_000;
    if (hoursLeft < business.cancellation_window_hours) {
        throw new HttpError(
            409,
            `This booking can't be ${action} within ${business.cancellation_window_hours} hours of its start. Please contact the business.`,
            { code: "cancellation_window_closed" },
        );
    }
}

export function decide({ action, booking, business, role, now }) {
    const rule = ACTIONS[action];
    if (!rule) throw new HttpError(404, `Unknown action: ${action}.`, { code: "unknown_action" });

    if (!rule.actors.includes(role)) {
        throw new HttpError(403, `Only the business owner can ${action.replace("-", " ")} a booking.`, { code: "forbidden_action" });
    }
    if (!rule.from.includes(booking.status)) {
        throw new HttpError(409, `A booking that is ${booking.status} can't be ${rule.to.replace("_", "-")}.`, {
            code: "invalid_transition",
        });
    }
    if (rule.afterStart && now < booking.starts_at) {
        throw new HttpError(409, "That can only be done once the booking has started.", { code: "too_early" });
    }
    if (action === "cancel") assertOutWindow({ booking, business, role, now, action: "cancelled" });

    return { to: rule.to };
}

export function decideReschedule({ booking, business, role, now }) {
    if (!ACTIVE_STATUSES.includes(booking.status)) {
        throw new HttpError(409, `A booking that is ${booking.status} can't be rescheduled.`, { code: "invalid_transition" });
    }
    assertOutWindow({ booking, business, role, now, action: "rescheduled" });
}