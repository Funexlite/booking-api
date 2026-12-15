import { config } from "./config.js";
import app from "./app.js";
import { pool } from "./db.js";
import { startScheduler } from "./services/scheduler.js";

try {
    await pool.query("SELECT 1");
    console.log("Database connected");
} catch (err) {
    console.error("Could not connect to the database:", err.message);
    process.exit(1);
}

const server = app.listen(config.port, () => {
    console.log(`API running on port ${config.port}`);
});

const stopScheduler = config.schedulerEnabled ? startScheduler() : () => { };
if (config.schedulerEnabled) console.log(`Scheduler running every ${config.schedulerIntervalSeconds}s`);

async function shutdown(signal) {
    console.log(`${signal} received, shutting down`);
    stopScheduler();
    server.close(async () => {
        await pool.end();
        process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));