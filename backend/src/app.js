import express from "express";
import cors from "cors";
import featureFlagRoutes from "./routes/featureFlag.routes.js";
import authRoutes from "./routes/auth.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import projectRoutes from "./routes/project.routes.js";
import approvalRoutes from "./routes/approval.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import invitationRoutes from "./routes/invitation.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import { ApiError } from "./utils/ApiError.js";
import { healthCheck } from "./controllers/health.controller.js";
import { randomUUID } from "node:crypto";
import { parseFrontendOrigins } from "./utils/deploymentPolicy.js";
import { createRateLimit } from "./utils/rateLimit.js";

const app = express();
app.set("trust proxy", process.env.TRUST_PROXY === "1" ? 1 : false);
app.set("query parser", "simple");

const configuredOrigins = parseFrontendOrigins(process.env.FRONTEND_ORIGIN, { production: process.env.NODE_ENV === "production" });


app.disable("x-powered-by");
app.use((req, res, next) => {
  req.id = randomUUID();
  res.setHeader("X-Request-Id", req.id);
  next();
});
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV === "production") res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
});
// Dashboard/admin APIs use an explicit allow-list and cookie credentials.
const dashboardCors = cors({
  origin(origin, callback) {
    if (!origin || configuredOrigins.includes(origin)) return callback(null, true);
    return callback(new ApiError(403, "Origin is not allowed by CORS"));
  },
  credentials: true,
});

// Public SDK endpoints authenticate with project/environment client keys, not cookies.
// CORS is not authentication; key validation and project-scoped limits remain in the routes.
const sdkCors = cors({
  origin: true,
  credentials: false,
  methods: ["POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "x-flagpilot-client-key"],
  maxAge: 600,
});

const healthCors = cors({
  origin: true,
  credentials: false,
  methods: ["GET", "OPTIONS"],
  allowedHeaders: ["Accept"],
  maxAge: 600,
});

app.use("/api/v1/feature-flags/evaluate", sdkCors);
app.use("/api/v1/analytics/track", sdkCors);
app.use("/health", healthCors);
// SDK endpoints are public browser APIs; keep them outside the dashboard origin allow-list.
const sdkPublicPaths = new Set([
  "/health",
  "/api/v1/feature-flags/evaluate",
  "/api/v1/analytics/track",
]);

app.use((req, res, next) => {
  const requestPath = req.path.replace(/\/+$/, "");
  if (sdkPublicPaths.has(requestPath)) return next();
  return dashboardCors(req, res, next);
});
app.use(express.json({ limit: "1mb", strict: true, type: ["application/json", "application/*+json"] }));

app.get("/", (req, res) => res.status(200).json({ success: true, message: "Feature Flag API is running" }));
app.get("/health", healthCheck);

app.use("/api/v1", createRateLimit({ windowMs: 60_000, max: 600, message: "API request rate limit exceeded" }));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/feature-flags", featureFlagRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/v1/projects", projectRoutes);
app.use("/api/v1/approvals", approvalRoutes);
app.use("/api/v1/audit", auditRoutes);
app.use("/api/v1/invitations", invitationRoutes);
app.use("/api/v1/ai", aiRoutes);

app.use((req, res) => {
  res.status(404).json(new ApiError(404, `Route not found: ${req.method} ${req.path}`));
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err instanceof ApiError) {
    return res.status(err.statusCode).json(err);
  }

  if (err?.type === "entity.parse.failed") {
    return res.status(400).json(new ApiError(400, "Malformed JSON request body"));
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json(new ApiError(413, "Request body exceeds the 1 MB limit"));
  }
  if (err?.type === "request.aborted") {
    return res.status(400).json(new ApiError(400, "Request body was interrupted"));
  }

  if (err?.code === 11000) {
    return res.status(409).json(new ApiError(409, "A record with this unique value already exists"));
  }

  if (err?.name === "ValidationError") {
    return res.status(400).json(new ApiError(400, "Request validation failed", Object.values(err.errors || {}).map((item) => item.message)));
  }

  if (err?.name === "CastError") {
    return res.status(400).json(new ApiError(400, "Invalid identifier or value"));
  }

  console.error("Unhandled API error:", { name: err?.name, code: err?.code, method: req.method, path: req.path });
  return res.status(500).json(new ApiError(500, "Internal server error"));
});

export default app;
