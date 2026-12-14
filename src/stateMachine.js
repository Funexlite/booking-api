import { HttpError } from "./middleware/errorHandler.js";

export const BOOKING_STATUSES = ["pending", "confirmed", "cancelled", "completed", "no_show"];

export const ACTIVE_STATUSES = ["pending", "confirmed"];