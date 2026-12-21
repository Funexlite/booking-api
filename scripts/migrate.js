import { readdir, readFile } from "node:fs/promises";
import { pool, withTransaction } from "../src/db.js";

// Applies the numbered files in sql/ that this database hasn't seen yet, in order.
// It remembers which ones it has run in a table called schema_migrations, so it is safe to run on every start.

const dir = new URL("../sql/", import.meta.url);

try {
    await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);

    const applied = new Set((await pool.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

    for (const file of files) {
        if (applied.has(file)) continue;

        const sql = await readFile(new URL(file, dir), "utf8");
        // The file and its record succeed together, or neither does
        await withTransaction(async (client) => {
            await client.query(sql);
            await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        });
        console.log(`Applied migration ${file}`);
    }

    console.log("Database is up to date");
} catch (error) {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
} finally {
    await pool.end();
}