import { config } from "./config.js";
import app from "./app.js";
import { pool } from "./db.js";

try {
    await pool.query("SELECT 1");
    console.log("Database connected");
} catch (err) {
    console.error("Could not connect to the database:", err.message);
    process.exit(1);
}

app.listen(config.port, () => {
    console.log(`API running on port ${config.port}`);
});