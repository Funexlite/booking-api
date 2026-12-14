import { HttpError } from "./errorHandler.js";
import { vT } from "../tokens.js";

export function rA(req, res, next) {
    const [scheme, tk] = (req.headers.authorization ?? "").split(" ");
    if (scheme !== "Bearer" || !tk) {
        throw new HttpError(401, "Missing or malformed Authorization header. Use: Bearer <token>", { code: "unauthenticated" });
    }

    let payload;
    try {
        payload = vT(tk);
    } catch (err) {
        const expired = err.name === "TokenExpiredError";
        throw new HttpError(401, expired ? "Token has expired. Please log in again." : "Invalid token.", {
            code: expired ? "token_expired" : "invalid_token",
        });
    }

    const id = Number(payload.sub);
    if (!Number.isInteger(id)) throw new HttpError(401, "Invalid token.", { code: "invalid_token" });

    req.user = { id };
    next();
}