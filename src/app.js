import express from "express";
import { config } from "./config.js";
import * as clock from './clock.js';
import authRouter from "./routes/auth.js";
import publicRouter from "./routes/public.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json());

if (!config.isTest) {
    app.use((req, res, next) => {
        console.log(`${req.method} ${req.originalUrl}`);
        next();
    });
}

// confirm the server is up
app.get("/api/health", (req, res) => res.json({ status: "ok", time: clock.now() }));

app.use("/api/auth", authRouter);
app.use("/api/public", publicRouter);

app.use(notFound);
app.use(errorHandler);


export default app;
