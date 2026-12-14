import { DateTime } from "luxon";
import { wT } from "./time.js";

// A booking that ends at 10:00 and one that starts at 10:00 do NOT overlap.

const MINUTE = 60000;
const DAY = 86_400_000;

const ms = (v) => (v instanceof Date ? v.getTime() : v);

export const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

export function gridStarts({ day, business, workingHours, durationMins }) {
    const step = business.slot_interval_minutes * MINUTE;
    const len = durationMins * MINUTE;
    const windows = workingHours
        .filter((w) => w.weekday === day.weekday)
        .sort((a, b) => a.start_minute - b.start_minute);

    const starts = [];
    for (const w of windows) {
        const open = wT(day, w.start_minute).toMillis();
        const close = wT(day, w.end_minute).toMillis();
        // The slots are spaced in real elapsed time from the opening instant, and the visit must end by closing time
        for (let start = open; start + len <= close; start += step) starts.push(start);
    }
    return starts;
}

// The grid, minus anything too soon, too far ahead, or overlapping time off
export function bookableStarts({ day, business, workingHours, durationMins, now, timeOff = [] }) {
    const length = durationMins * MINUTE;
    const earliest = ms(now) + business.min_notice_minutes * MINUTE;
    const latest = ms(now) + business.max_advance_days * DAY;

    return gridStarts({ day, business, workingHours, durationMins }).filter(
        (start) =>
            start >= earliest &&
            start <= latest &&
            !timeOff.some((t) => overlaps(start, start + length, ms(t.starts_at), ms(t.ends_at))),
    );
}

export function freeStarts({ bookings = [], bufferMins = 0, durationMins, ...rest }) {
    const block = (durationMins + bufferMins) * MINUTE;
    return bookableStarts({ durationMins, ...rest }).filter(
        (start) => !bookings.some((b) => overlaps(start, start + block, ms(b.starts_at), ms(b.blocked_until))),
    );
}

// It runs the same rules as the availability list, so what customers see and what the server accepts always agree.
export function checkSlot({ startsAt, business, workingHours, durationMins, now, timeOff = [] }) {
    const start = ms(startsAt);
    const day = DateTime.fromMillis(start, { zone: business.timezone }).startOf("day");

    if (!gridStarts({ day, business, workingHours, durationMins }).includes(start)) {
        return { ok: false, reason: "outside_hours" };
    }
    if (start < ms(now) + business.min_notice_minutes * MINUTE) return { ok: false, reason: "too_soon" };
    if (start > ms(now) + business.max_advance_days * DAY) return { ok: false, reason: "too_far" };

    const end = start + durationMins * MINUTE;
    if (timeOff.some((t) => overlaps(start, end, ms(t.starts_at), ms(t.ends_at)))) {
        return { ok: false, reason: "time_off" };
    }
    return { ok: true };
}