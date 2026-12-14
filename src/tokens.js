import jwt from "jsonwebtoken";
import { config } from "./config.js";

export function sT(u) {
    return jwt.sign({}, config.jwtSecret, {
        subject: String(u.id),
        expiresIn: config.jwtExpiresIn,
        algorithm: "HS256",
    });
}

export function vT(t) {
    return jwt.verify(t, config.jwtSecret, { algorithms: ["HS256"] });
}