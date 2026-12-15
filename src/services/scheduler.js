import * as clock from "../clock.js";
import { config } from "../config.js";
import { expirePendingBookings } from "./bookings.js";
import { processDueReminders } from "./reminders.js";

// Runs the background jobs on a timer inside the API process
export function startScheduler() {
    let running = false;

    const tick = async () => {
        if (running) return;
        running = true;
        try {
            const reminders = await processDueReminders({ now: clock.now() });
            const expiry = await expirePendingBookings({ now: clock.now() });
            if (reminders.claimed > 0 || expiry.expired > 0) console.log("Scheduler:", { ...reminders, ...expiry });
        } catch (err) {
            console.error("Scheduler error:", err);
        } finally {
            running = false;
        }
    };

    const timer = setInterval(tick, config.schedulerIntervalSeconds * 1000);
    timer.unref(); // don't keep the process alive just for this timer
    tick();
    return () => clearInterval(timer);
}