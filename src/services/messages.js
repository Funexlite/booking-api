import { fmL } from "../time.js";

// The words of every notification. Times are written in the business's zone, and in the customer's
// own zone as well when the two differ.

const what = (row) => 
    `${row.service_name} with ${row.staff_name} at ${row.business_name}`;

function when(row, forCustomer) {
    const base = `${fmL(row.starts_at, row.timezone)} (${row.timezone})`;
    if (!forCustomer || row.customer_timezone === row.timezone) return base;
    return `${base}, which is ${fmL(row.starts_at, row.customer_timezone)} in your time zone (${row.customer_timezone})`;
}

function lead(minutes) {
    if (minutes % 1440 === 0) {
        const days = minutes / 1440;
        return `${days} day${days === 1 ? "" : "s"}`;
    }
    if (minutes % 60 === 0) {
        const hours = minutes / 60;
        return `${hours} hour${hours === 1 ? "" : "s"}`;
    }
    return `${minutes} minutes`;
}

export const toOwnerNewBooking = (row) => ({
    kind: "booking_created",
    title: row.status === "pending" ? "New booking request" : "New booking",
    body: `${row.customer_name} ${row.status === "pending" ? "requested" : "booked"} ${what(row)} for ${when(row, false)}.`,
});

export const toCustomerBookingReceived = (row) =>
    row.status === "pending"
        ? { kind: "booking_requested", title: "Booking request received", body: `Your request for ${what(row)} on ${when(row, true)} is waiting for the business to confirm it.` }
        : { kind: "booking_confirmed", title: "Booking confirmed", body: `Your ${what(row)} is confirmed for ${when(row, true)}.` };

export const toCustomerConfirmed = (row) => ({
    kind: "booking_confirmed",
    title: "Booking confirmed",
    body: `Your ${what(row)} is confirmed for ${when(row, true)}.`,
});

export const toCustomerCancelled = (row, role, reason) => ({
    kind: "booking_cancelled",
    title: "Booking cancelled",
    body: `Your ${what(row)} on ${when(row, true)} was cancelled${role === "system" ? " because it wasn't confirmed in time" : " by the business"}.${reason && role !== "system" ? ` Reason: ${reason}` : ""}`,
});

export const toOwnerCancelled = (row, reason) => ({
    kind: "booking_cancelled",
    title: "Booking cancelled by customer",
    body: `${row.customer_name} cancelled ${what(row)} on ${when(row, false)}.${reason ? ` Reason: ${reason}` : ""}`,
});

export const toCustomerNoShow = (row) => ({
    kind: "booking_no_show",
    title: "Missed appointment",
    body: `You were marked as not attending your ${what(row)} on ${when(row, true)}.`,
});

export const toRescheduled = (row, previousStartsAt, forCustomer) => ({
    kind: "booking_rescheduled",
    title: "Booking rescheduled",
    body: `${forCustomer ? "Your" : `${row.customer_name}'s`} ${what(row)} moved from ${fmL(previousStartsAt, row.timezone)} to ${when(row, forCustomer)}.`,
});

export const toReminder = (row, offsetMinutes) => ({
    kind: "reminder",
    title: `Upcoming: ${row.service_name}`,
    body: `Your ${what(row)} starts in about ${lead(offsetMinutes)}: ${when(row, true)}.`,
});