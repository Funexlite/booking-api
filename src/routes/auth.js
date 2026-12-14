import { Router } from "express";
import bcrypt from "bcryptjs";
import { query } from "../db.js";
import { HttpError } from "../middleware/errorHandler.js";
import { rA } from "../middleware/requireAuth.js";
import { config } from "../config.js";
import { sT } from "../tokens.js";

const authRouter = Router();

const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", config.bcryptRounds);