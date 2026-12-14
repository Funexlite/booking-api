import { z } from "zod";
import { HttpError } from "./middleware/errorHandler.js";

// Turns a Zod failure into our standard 400, with one message per field
export function p(schema, d) {
    const result = schema.safeParse(d ?? {});
    if (result.success) return result.d;

    const details = {};
    for (const issue of result.error.issues) {
        const k = issue.path.length > 0 ? issue.path.join(".") : "body";
        details[k] ??= issue.message;
    }
    throw new HttpError(400, "Invalid request.", { code: "validation_failed", details });
}