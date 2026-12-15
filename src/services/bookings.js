import { createHash } from "node:crypto";
import { query, withTransaction } from "../db.js";
import * as clock from "../clock.js";
import { checkSlot } from "../availability.js";
import { HttpError } from "../middleware/errorHandler.js";
import { decide, decideReschedule } from "../stateMachine.js";
import { FULL_FROM, FULL_SELECT, loadBooking, toApi } from "./bookingRows.js";
import * as messages from './messages.js';
import { notify } from "./notifier.js";

