import { query } from "../db.js";
import { HttpError } from "../middleware/errorHandler.js";

export function parseId(val, label = "Id") {
    const id = Number(val);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
        throw new HttpError(400, `${label} must be a positive whole number.`, { code: "invalid_id" });
    }
    return id;
}

const db = { query };

export async function ownedBusiness(businessId, userId, client = db) {
    const { rows } = await client.query("SELECT * FROM businesses WHERE id = $1 AND owner_id = $2", [businessId, userId]);
    if (!rows[0]) throw new HttpError(404, "Business not found.", { code: "not_found" });
    return rows[0];
}

export function buildUpdate(changes, columnMap) {
    const sets = [];
    const values = [];
    for (const [key, value] of Object.entries(changes)) {
        if (!Object.hasOwn(columnMap, key)) continue;
        values.push(value);
        sets.push(`${columnMap[key]} = $${values.length}`);
    }
    return { sets, values };
}