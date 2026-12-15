import { Router } from "express";
import { query, withTransaction } from "../db.js";
import * as clock from "../clock.js";
import { HttpError } from "../middleware/errorHandler.js";
import { toServiceApi, toStaffApi } from "../serializers.js";
import {
    buildUpdate,
    ownedService,
    ownedStaff,
    parseId
} from "../services/access.js";
import { rPCl } from "../time.js";
import {
    p,
    servicePatchSchema,
    staffPatchSchema,
    staffServicesSchema,
    timeOffSchema,
    toMinuteRows,
    workingHoursSchema,
} from "../validation.js";

const lockStaff = (client, staffId) =>
    client.query("SELECT id FROM staff WHERE id = $1 FOR UPDATE", [staffId]);


const toTimeOffApi = (r) =>
({
    id: r.id,
    staffId: r.staff_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    reason: r.reason
});

export const staffRouter = Router();

staffRouter.patch("/:staffId", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    const changes = p(staffPatchSchema, req.body);
    const { sets, values } = buildUpdate(changes, { name: "name", active: "active" });
    const { rows } = await query(`UPDATE staff SET ${sets.join(", ")} WHERE id = $${values.length + 1} RETURNING *`, [...values, staff.id]);
    res.json(toStaffApi(rows[0]));
});

const readHours = async (staffId) => {
    const { rows } = await query(
        "SELECT weekday, start_minute, end_minute FROM working_hours WHERE staff_id = $1 ORDER BY weekday, start_minute",
        [staffId],
    );
    return rows.map((r) => ({ weekday: r.weekday, start: formatMinutes(r.start_minute), end: formatMinutes(r.end_minute) }));
};

staffRouter.get("/:staffId/working-hours", async (req, res) => {
    const staff = await ownedStaff(parseId(req.params.staffId, "Staff id"), req.user.id);
    res.json({ timezone: staff.timezone, hours: await readHours(staff.id) });
});