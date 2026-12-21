
import { Router } from "express";
import { protect } from "../middlewares/auth.middleware.js";
import {requireProject,requireClientKey,requireMcpService} from "../middlewares/project.middleware.js";
import { createRateLimit } from "../utils/rateLimit.js";

import {trackEvent,getAnalytics,getLogs,getFlagPerformanceController,getFlagAnomaliesController,investigateFlagReleaseController} from "../controllers/analytics.controller.js";

const router = Router();

router.post(
  "/track",
  createRateLimit({
    windowMs: 60_000,
    max: 90,
    message: "Event tracking rate limit exceeded"
  }),
  requireClientKey,
  createRateLimit({
    windowMs: 60_000,
    max: 3000,
    message: "Project event ingestion rate limit exceeded",
    keyGenerator: (req) => `project:${req.project._id}:${req.sdkEnvironment}`,
  }),
  trackEvent
);

router.get("/mcp/anomalies", requireMcpService, getFlagAnomaliesController);
router.get("/mcp/investigation", requireMcpService, investigateFlagReleaseController);

router.use(protect, requireProject);
router.get("/anomalies", getFlagAnomaliesController);
router.get("/performance", getFlagPerformanceController);
router.get("/investigation", investigateFlagReleaseController);
router.get("/", getAnalytics);
router.get("/logs", getLogs);

export default router;
