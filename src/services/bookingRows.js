import { toLI } from "../time.js";

// One query shape for a booking plus everything around it, used by the API, the reminder worker and the msgs.
export const FULL_SELECT = `
  b.id, b.business_id, b.staff_id, b.service_id, b.customer_id,
  b.starts_at, b.ends_at, b.blocked_until, b.status, b.customer_note,
  b.cancel_reason, b.cancelled_at, b.created_at, b.updated_at,
  s.name AS service_name, s.duration_minutes, s.buffer_minutes,
  st.name AS staff_name,
  bu.name AS business_name, bu.timezone, bu.owner_id, bu.cancellation_window_hours,
  bu.slot_interval_minutes, bu.min_notice_minutes, bu.max_advance_days,
  cu.name AS customer_name, cu.timezone AS customer_timezone`;

export const FULL_FROM = `
  FROM bookings b
  JOIN services s ON s.id = b.service_id
  JOIN staff st ON st.id = b.staff_id
  JOIN businesses bu ON bu.id = b.business_id
  JOIN users cu ON cu.id = b.customer_id`;

// `lock: true` adds FOR UPDATE OF bs
export async function loadBooking(client, id, { lock = false } = {}) {
    const { rows } = await client.query(`SELECT ${FULL_SELECT} ${FULL_FROM} WHERE b.id = $1${lock ? " FOR UPDATE OF b" : ""}`, [id]);
    return rows[0] ?? null;
}

// Instants go out as UTC (Date -> "...Z"), and again as local time in the business's zone, so a client
// can show "09:00" without doing any time zone maths.
export function toApi(r) {
    return {
        id: r.id,
        businessId: r.business_id,
        businessName: r.business_name,
        serviceId: r.service_id,
        serviceName: r.service_name,
        staffId: r.staff_id,
        staffName: r.staff_name,
        customerId: r.customer_id,
        customerName: r.customer_name,
        status: r.status,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        timezone: r.timezone,
        startsAtLocal: toLI(r.starts_at, r.timezone),
        endsAtLocal: toLI(r.ends_at, r.timezone),
        customerNote: r.customer_note,
        cancelReason: r.cancel_reason,
        cancelledAt: r.cancelled_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
    };
}