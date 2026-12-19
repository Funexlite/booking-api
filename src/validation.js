import { z } from "zod";
import { HttpError } from "./middleware/errorHandler.js";
import { BOOKING_STATUSES } from "./stateMachine.js";
import { isValZ, pCl, pI } from "./time.js";

// Turns a Zod failure into our standard 400, with one message per field
export function p(schema, d) {
    const result = schema.safeParse(d ?? {});
    if (result.success) return result.data;

    const details = {};
    for (const issue of result.error.issues) {
        const k = issue.path.length > 0 ? issue.path.join(".") : "body";
        details[k] ??= issue.message;
    }
    throw new HttpError(400, "Invalid request.", { code: "validation_failed", details });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (m, label = "This field") =>
    z.string().trim().min(1, `${label} is required.`).max(m, `${label} must be ${m} characters or fewer.`);

const zone = z.string().refine(isValZ, "Must be a valid IANA time zone, such as Africa/Lagos or America/New_York.");

const instant = z.string().transform((v, ctx) => {
    const date = pI(v);
    if (!date) {
        ctx.addIssue({
            code: "custom",
            message: "Must be an ISO 8601 date and time with an offset, such as 2027-03-14T09:00:00-04:00 or 2027-03-14T13:00:00Z.",
        });
        return z.NEVER;
    }
    return date;
})

const id = z.number().int().positive();
const atLeastI = (v) => Object.keys(v).length > 0;
const atLeastIMsg = "Send at least one field to change.";


const pwd = z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "Password must be 72 bytes or fewer.");

export const regSchema = z.object({
    email: z.string().trim().toLowerCase().max(254).regex(EMAIL, "Enter a valid email address."),
    password: pwd,
    name: text(100, "Name"),
    timezone: zone.default("UTC"),
});

export const loginSchema = z.object({
    email: z.string().trim().toLowerCase().min(1, "Email is required."),
    password: z.string().min(1, "Password is required."),
}).transform(({ email, password }) => ({ email, pwd: password }));

export const profilePatchSchema = z
    .object({ name: text(100, "Name"), timezone: zone })
    .partial()
    .refine(atLeastI, atLeastIMsg);


const businessFields = {
    name: text(120, "Name"),
    timezone: zone,
    slotIntervalMins: z.number().int().refine((v) => [5, 10, 15, 20, 30, 60].includes(v), "Must be one of 5, 10, 15, 20, 30 or 60."),
    minNoticeMins: z.number().int().min(0).max(10_080),
    maxAdvanceDays: z.number().int().min(1).max(365),
    cancelWindowHours: z.number().int().min(0).max(720),
    autoConfirm: z.boolean(),
    pendingExpiryHours: z.number().int().min(1).max(720),
};

export const businessCreateSchema = z.object({
    name: businessFields.name,
    timezone: businessFields.timezone,
    slug: z
        .string()
        .trim()
        .toLowerCase()
        .min(3)
        .max(60)
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.")
        .optional(),
    slotIntervalMins: businessFields.slotIntervalMins.default(30),
    minNoticeMins: businessFields.minNoticeMins.default(60),
    maxAdvanceDays: businessFields.maxAdvanceDays.default(60),
    cancelWindowHours: businessFields.cancelWindowHours.default(24),
    autoConfirm: businessFields.autoConfirm.default(true),
    pendingExpiryHours: businessFields.pendingExpiryHours.default(24),
});

export const businessPatchSchema = z.object(businessFields).partial().refine(atLeastI, atLeastIMsg);

const serviceFields = {
    name: text(120, "Name"),
    durationMins: z.number().int().min(5).max(480),
    bufferMins: z.number().int().min(0).max(120),
    priceCents: z.number().int().min(0).nullable(),
    active: z.boolean(),
};

export const serviceCreateSchema = z.object({
    name: serviceFields.name,
    durationMins: serviceFields.durationMins,
    bufferMins: serviceFields.bufferMins.default(0),
    priceCents: serviceFields.priceCents.optional(),
});

export const servicePatchSchema = z.object(serviceFields).partial().refine(atLeastI, atLeastIMsg);

export const staffCreateSchema = z.object({ name: text(120, "Name") });
export const staffPatchSchema = z
    .object({ name: text(120, "Name"), active: z.boolean() })
    .partial()
    .refine(atLeastI, atLeastIMsg);

// availability rules
const clockString = (what) =>
    z.string().refine((v) => parseClock(v) !== null, `${what} must look like 09:00 (24-hour time).`);

export const workingHoursSchema = z
    .object({
        hours: z
            .array(
                z.object({
                    weekday: z.number().int().min(1, "Weekday is 1 (Monday) to 7 (Sunday).").max(7, "Weekday is 1 (Monday) to 7 (Sunday)."),
                    start: clockString("Start"),
                    end: clockString("End"),
                }),
            )
            .max(50),
    })
    .superRefine((value, ctx) => {
        const rows = value.hours.map((row, index) => ({ index, weekday: row.weekday, s: parseClock(row.start), e: parseClock(row.end) }));

        for (const row of rows) {
            if (row.s === null || row.e === null) continue;
            if (row.s >= 1440) ctx.addIssue({ code: "custom", path: ["hours", row.index, "start"], message: "Start must be before 24:00." });
            else if (row.e <= row.s) ctx.addIssue({ code: "custom", path: ["hours", row.index, "end"], message: "End must be after start." });
        }

        // two intervals on one day must not overlap
        for (let day = 1; day <= 7; day++) {
            const sorted = rows.filter((r) => r.weekday === day && r.s !== null && r.e !== null && r.e > r.s).sort((a, b) => a.s - b.s);
            for (let i = 1; i < sorted.length; i++) {
                if (sorted[i].s < sorted[i - 1].e) {
                    ctx.addIssue({ code: "custom", path: ["hours", sorted[i].index], message: "Overlaps another interval on the same day." });
                }
            }
        }
    });


export const toMinuteRows = (hours) =>
    hours.map((h) => ({
        weekday: h.weekday,
        startMinute: parseClock(h.start),
        endMinute: parseClock(h.end)
    }));

export const staffServicesSchema = z.object({ serviceIds: z.array(id).max(100) });

export const timeOffSchema = z
    .object({ startsAt: instant, endsAt: instant, reason: z.string().trim().max(200).optional() })
    .refine((v) => v.endsAt > v.startsAt, { message: "End must be after start.", path: ["endsAt"] });


// bookings 
export const bookingCreateSchema = z.object({
    serviceId: id,
    staffId: id.optional(), // leave out to be given any free staff member
    startsAt: instant,
    note: z.string().trim().max(500).optional(),
});

export const rescheduleSchema = z.object({ startsAt: instant });
export const actionBodySchema = z.object(
    { reason: z.string().trim().max(300).optional() }
);

const statusList = z.string().optional().transform((value, ctx) => {
    if (!value) return [];
    const list = value.split(",").map((s) => s.trim()).filter(Boolean);
    const unknown = list.filter((s) => !BOOKING_STATUSES.includes(s));
    if (unknown.length > 0) {
        ctx.addIssue({ code: "custom", message: `Unknown status: ${unknown.join(", ")}. Allowed: ${BOOKING_STATUSES.join(", ")}.` });
        return z.NEVER;
    }
    return list;
});

export const listBookingsQuerySchema = z.object({
    status: statusList,
    from: instant.optional(),
    to: instant.optional(),
    staffId: z.coerce.number().int().positive().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    order: z.enum(["asc", "desc"]).default("asc"),
});

export const availabilityQuerySchema = z.object({
    serviceId: z.coerce.number().int().positive(),
    staffId: z.coerce.number().int().positive().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
    days: z.coerce.number().int().min(1).max(14).default(1),
});

export const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;