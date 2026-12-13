export class HttpError extends Error {
    constructor(status, message, { code, details } = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

export function notFound(req, res) {
    res.status(404).json({
        error: `Route not found: ${req.method} ${req.originalUrl}`,
        code: "route_not_found"
    });
}

export function errorHandler(err, req, res, next) {
    if (err instanceof HttpError) {
        return res.status(err.status).json({
            error: err.message,
            ...(err.code && { code: err.code }),
            ...(err.details && { details: err.details }),
        });
    }

    if (err.type === "entity.parse.failed") {
        return res.status(400).json({
            error: "Request body is not valid JSON.",
            code: "invalid_json"
        });
    }

    if (err.code === "23P01") {
        if (err.constraint === "bookings_no_customer_overlap") {
            return res.status(409).json({
                error: "You already have a booking that overlaps this time.",
                code: "customer_overlap"
            });
        }
        return res.status(409).json({
            error: "That time is no longer available.",
            code: "slot_unavailable"
        });
    }

    console.error(err);
    res.status(500).json({
        error: "Something went wrong on the server.",
        code: "internal_error"
    });
}