import { describe, it, expect } from "@jest/globals";
import { decide, decideReschedule } from "../src/stateMachine.js";

const business = { cancellation_window_hours: 24 };
const now = new Date("2027-03-01T00:00:00Z");
const booking = (status, start = "2027-03-10T12:00:00Z") => ({ status, starts_at: new Date(start) });
const started = "2027-02-28T10:00:00Z"; // already in the past relative to `now`
const soon = "2027-03-01T20:00:00Z"; // inside the 24-hour window

// UNIT tests: the whole rulebook, with no database
function outcome(args) {
    try {
        return decide({ business, now, ...args }).to;
    } catch (error) {
        return `${error.status}:${error.code}`;
    }
}

describe("the booking state machine", () => {
    it.each([
        ["owner confirms a pending booking", { action: "confirm", booking: booking("pending"), role: "owner" }, "confirmed"],
        ["customers cannot confirm", { action: "confirm", booking: booking("pending"), role: "customer" }, "403:forbidden_action"],
        ["a confirmed booking can't be confirmed again", { action: "confirm", booking: booking("confirmed"), role: "owner" }, "409:invalid_transition"],
        ["a customer can cancel a pending booking at any time", { action: "cancel", booking: booking("pending", soon), role: "customer" }, "cancelled"],
        ["a customer can cancel a confirmed booking outside the window", { action: "cancel", booking: booking("confirmed"), role: "customer" }, "cancelled"],
        ["a customer cannot cancel inside the window", { action: "cancel", booking: booking("confirmed", soon), role: "customer" }, "409:cancellation_window_closed"],
        ["an owner can cancel inside the window", { action: "cancel", booking: booking("confirmed", soon), role: "owner" }, "cancelled"],
        ["the system can cancel a pending booking", { action: "cancel", booking: booking("pending"), role: "system" }, "cancelled"],
        ["cancelled is final", { action: "cancel", booking: booking("cancelled"), role: "owner" }, "409:invalid_transition"],
        ["completed is final", { action: "cancel", booking: booking("completed", started), role: "owner" }, "409:invalid_transition"],
        ["cannot complete before the start", { action: "complete", booking: booking("confirmed"), role: "owner" }, "409:too_early"],
        ["can complete after the start", { action: "complete", booking: booking("confirmed", started), role: "owner" }, "completed"],
        ["can mark a no-show after the start", { action: "no-show", booking: booking("confirmed", started), role: "owner" }, "no_show"],
        ["cannot complete a pending booking", { action: "complete", booking: booking("pending", started), role: "owner" }, "409:invalid_transition"],
        ["customers cannot complete", { action: "complete", booking: booking("confirmed", started), role: "customer" }, "403:forbidden_action"],
        ["an unknown action is refused", { action: "explode", booking: booking("pending"), role: "owner" }, "404:unknown_action"],
    ])("%s", (name, args, expected) => {
        expect(outcome(args)).toBe(expected);
    });
});

describe("rescheduling rules", () => {
    const result = (args) => {
        try {
            decideReschedule({ business, now, ...args });
            return "ok";
        } catch (error) {
            return `${error.status}:${error.code}`;
        }
    };

    it("lets a customer move a booking outside the window", () => {
        expect(result({ booking: booking("confirmed"), role: "customer" })).toBe("ok");
    });
    it("blocks a customer inside the window, but not the owner", () => {
        expect(result({ booking: booking("confirmed", soon), role: "customer" })).toBe("409:cancellation_window_closed");
        expect(result({ booking: booking("confirmed", soon), role: "owner" })).toBe("ok");
    });
    it("only live bookings can move", () => {
        expect(result({ booking: booking("cancelled"), role: "owner" })).toBe("409:invalid_transition");
        expect(result({ booking: booking("completed", started), role: "owner" })).toBe("409:invalid_transition");
    });
});