import express from "express";
import { config } from "./config.js";
import * as clock from './clock.js';
import authRouter from "./routes/auth.js";
import publicRouter from "./routes/public.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";
import { rA } from "./middleware/requireAuth.js";
import businessRouter from "./routes/businesses.js";
import bookingRouter from "./routes/bookings.js";
import msgRouter from "./routes/notifications.js";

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

// Everything below needs a logged-in user
app.use("/api/businesses", rA, businessRouter);
app.use("/api/bookings", rA, bookingRouter);
app.use("/api/notifications", rA, msgRouter);

app.use(notFound);
app.use(errorHandler);


export default app;
