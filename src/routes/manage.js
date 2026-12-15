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