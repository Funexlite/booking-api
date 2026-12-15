const secret = process.env.JWT_SECRET;

if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must be set in .env and be at least 32 characters long.");
}

const isTest = process.env.NODE_ENV === "test";

export const config = {
    port: Number(process.env.PORT) || 3000,
    jwtSecret: secret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1h",
    isTest,
    bcryptRounds: isTest ? 4 : 12,

    reminderOffsetsMins: [1440, 120],
    reminderMaxAtts: 5,

    schedulerEnabled: !isTest && process.env.SCHEDULER_ENABLED !== "false",
    schedulerIntervalSeconds: Number(process.env.SCHEDULER_INTERVAL_SECONDS) || 30,
}