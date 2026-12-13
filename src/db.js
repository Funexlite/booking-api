import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
pool.on("error", (error) => console.error("Unexpected database connection error:", error.message));

export const query = (t, p) => pool.query(t, p);

export async function withTransaction(c) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await c(client);
        await client.query("COMMIT");
        return result;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}