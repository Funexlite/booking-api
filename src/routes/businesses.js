import { Router } from "express";
import { query } from "../db.js";
import { HttpError } from "../middleware/errorHandler.js";
import { toBusinessApi, toServiceApi, toStaffApi } from "../serializers.js";
import { buildUpdate, ownedBusiness, parseId } from "../services/access.js";
import {
    businessCreateSchema,
    businessPatchSchema,
    listBookingsQuerySchema,
    p,
    serviceCreateSchema,
    staffCreateSchema,
} from "../validation.js";

const businessRouter = Router();

const slugify = (t) =>
    t.toLowerCase()
        .normalize("NFKD")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 50) || "business";

const BUSINESS_COLUMNS = {
    name: "name",
    timezone: "timezone",
    slotIntervalMins: "slot_interval_minutes",
    minNoticeMins: "min_notice_minutes",
    maxAdvanceDays: "max_advance_days",
    cancelWindowHours: "cancellation_window_hours",
    autoConfirm: "auto_confirm",
    pendingExpiryHours: "pending_expiry_hours",
};


businessRouter.post("/", async (req, res) => {
    const input = p(businessCreateSchema, req.body);

    let slug = input.slug ?? slugify(input.name);
    if (!input.slug) {
        const base = slug;
        for (let n = 2; n < 100; n++) {
            const taken = await query("SELECT 1 FROM businesses WHERE slug = $1", [slug]);
            if (taken.rowCount === 0) break;
            slug = `${base}-${n}`;
        }
    }

    try {
        const { rows } = await query(
            `INSERT INTO businesses
         (owner_id, name, slug, timezone, slot_interval_minutes, min_notice_minutes, max_advance_days,
          cancellation_window_hours, auto_confirm, pending_expiry_hours)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
            [req.user.id, input.name, slug, input.timezone, input.slotIntervalMinutes, input.minNoticeMinutes,
            input.maxAdvanceDays, input.cancellationWindowHours, input.autoConfirm, input.pendingExpiryHours],
        );
        res.status(201).json(toBusinessApi(rows[0]));
    } catch (err) {
        if (err.code === "23505") throw new HttpError(409, "That slug is already taken.", { code: "slug_taken" });
        throw err;
    }
});

businessRouter.get("/", async (req, res) => {
    const { rows } = await query("SELECT * FROM businesses WHERE owner_id = $1 ORDER BY id", [req.user.id]);
    res.json(rows.map(toBusinessApi));
});

businessRouter.get("/:businessId", async (req, res) => {
    const business = await ownedBusiness(parseId(req.params.businessId, "Business id"), req.user.id);
    res.json(toBusinessApi(business));
});

// Existing bookings are fixed instants, so they don't move.
businessRouter.patch("/:businessId", async (req, res) => {
    const business = await ownedBusiness(parseId(req.params.businessId, "Business id"), req.user.id);
    const changes = p(businessPatchSchema, req.body);
    const { sets, values } = buildUpdate(changes, BUSINESS_COLUMNS);
    const { rows } = await query(`UPDATE businesses SET ${sets.join(", ")} WHERE id = $${values.length + 1} RETURNING *`, [...values, business.id]);
    res.json(toBusinessApi(rows[0]));
});

businessRouter.post("/:businessId/services", async (req, res) => {
    const business = await ownedBusiness(parseId(req.params.businessId, "Business id"), req.user.id);
    const input = p(serviceCreateSchema, req.body);
    const { rows } = await query(
        "INSERT INTO services (business_id, name, duration_minutes, buffer_minutes, price_cents) VALUES ($1, $2, $3, $4, $5) RETURNING *",
        [business.id, input.name, input.durationMinutes, input.bufferMinutes, input.priceCents ?? null],
    );
    res.status(201).json(toServiceApi(rows[0]));
});

businessRouter.get("/:businessId/services", async (req, res) => {
    const business = await ownedBusiness(parseId(req.params.businessId, "Business id"), req.user.id);
    const { rows } = await query("SELECT * FROM services WHERE business_id = $1 ORDER BY id", [business.id]);
    res.json(rows.map(toServiceApi));
});

// staff
businessRouter.post("/:businessId/staff", async (req, res) => {
    const business = await ownedBusiness(parseId(req.params.businessId, "Business id"), req.user.id);
    const input = p(staffCreateSchema, req.body);
    const { rows } = await query("INSERT INTO staff (business_id, name) VALUES ($1, $2) RETURNING *", [business.id, input.name]);
    res.status(201).json(toStaffApi(rows[0]));
});

businessRouter.get("/:businessId/staff", async (req, res) => {
    const business = await ownedBusiness(parseId(req.params.businessId, "Business id"), req.user.id);
    const { rows } = await query("SELECT * FROM staff WHERE business_id = $1 ORDER BY id", [business.id]);
    res.json(rows.map(toStaffApi));
});

// every booking of this business
businessRouter.get("/:businessId/bookings", async (req, res) => {
    const business = await ownedBusiness(parseId(req.params.businessId, "Business id"), req.user.id);
    const q = p(listBookingsQuerySchema, req.query);
    const { where, params } = bookingFilters("b.business_id = $1", [business.id], q);
    res.json(await listBookings({ where, params, page: q.page, limit: q.limit, order: q.order }));
});


export default businessRouter;