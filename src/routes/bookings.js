import { Router } from "express";
import { ACTIONS } from "../stateMachine.js";
import { parseId } from "../services/access.js";
import { toApi } from "../services/bookingRows.js";
import { HttpError } from "../middleware/errorHandler.js";

import {
    actionBodySchema, 
    bookingCreateSchema, 
    IDEMPOTENCY_KEY, 
    listBookingsQuerySchema, 
    p, rescheduleSchema,
} from "../validation.js";