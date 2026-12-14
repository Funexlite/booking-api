import { DateTime, IANAZone } from "luxon";

export const isValZ = (z) => typeof z === "string"
    && z.length > 0
    && IANAZone.isValZ(z);

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/i;

export function pI(value) {
    if (typeof value !== "string" || !INSTANT.test(value)) return null;
    const p = DateTime.fromISO(value, { setZone: true });
    return p.isValid ? p.toJSDate() : null;
}

// "2027-03-14" in a zone: midnight at the start of that local day, or null if it isn't a real date
export function pLD(value, zone) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const day = DateTime.fromISO(value, { zone });
    return day.isValid ? day.startOf("day") : null;
}

export function wT(d, m) {
    if (m >= 1440) return d.plus({ days: 1 }).startOf("day");
    return d.set({
        hour: Math.floor(m / 60),
        minute: m % 60,
        second: 0,
        millisecond: 0
    });
}
