import { readFileSync } from "node:fs";
import express from "express";
import swaggerUi from "swagger-ui-express";
import YAML from "yaml";
import { config } from "./config.js";
import * as clock from './clock.js';
import authRouter from "./routes/auth.js";
import publicRouter from "./routes/public.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";
import { rA } from "./middleware/requireAuth.js";
import businessRouter from "./routes/businesses.js";
import bookingRouter from "./routes/bookings.js";
import { servicesRouter, staffRouter, timeOffRouter } from "./routes/manage.js";
import msgRouter from "./routes/notifications.js";

const openapi = YAML.parse(readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8"));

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
app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openapi));
app.get("/api/openapi.json", (req, res) => res.json(openapi));

app.use("/api/auth", authRouter);
app.use("/api/public", publicRouter);

// Everything below needs a logged-in user
app.use("/api/businesses", rA, businessRouter);
app.use("/api/staff", rA, staffRouter);
app.use("/api/services", rA, servicesRouter);
app.use("/api/time-off", rA, timeOffRouter);
app.use("/api/bookings", rA, bookingRouter);
app.use("/api/notifications", rA, msgRouter);

app.use(notFound);
app.use(errorHandler);


export default app;
