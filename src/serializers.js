// Database rows (snake_case) to API objects (camelCase)
export const toUserApi = (r) => ({
    id: r.id,
    email: r.email, 
    name: r.name,
    timezone: r.timezone,
    createdAt: r.created_at
});

export const toBusinessApi = (r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    timezone: r.timezone,
    slotIntervalMins: r.slot_interval_minutes,
    minNoticeMins: r.min_notice_minutes,
    maxAdvanceDays: r.max_advance_days,
    cancelWindowHours: r.cancellation_window_hours,
    autoConfirm: r.auto_confirm,
    pendingExpiryHours: r.pending_expiry_hours,
    createdAt: r.created_at,
});

export const toServiceApi = (r) => ({
    id: r.id,
    businessId: r.business_id,
    name: r.name,
    durationMins: r.duration_minutes,
    bufferMinus: r.buffer_minutes,
    priceCents: r.price_cents,
    active: r.active,
    createdAt: r.created_at,
});

export const toStaffApi = (r) => ({
    id: r.id,
    businessId: r.business_id,
    name: r.name,
    active: r.active,
    createdAt: r.created_at
});