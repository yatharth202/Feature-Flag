import { Router } from "express";
import { protect } from "../middlewares/auth.middleware.js";
import { requireProject } from "../middlewares/project.middleware.js";
import { createRateLimit } from "../utils/rateLimit.js";
import { chatWithFlagPilotAI,confirmAITask } from "../controllers/ai.controller.js";
const router = Router();

// Every AI request uses the signed-in user and the active project membership.
router.use(protect, requireProject);

router.post(
    "/chat",
    createRateLimit({
        windowMs: 60_000,
        max: 20,
        message: "AI request limit reached. Try again shortly.",
        keyGenerator: (req) => `ai:${req.project._id}:user:${req.user._id}`
    }),
    chatWithFlagPilotAI
);

router.post("/tasks/:taskId/confirm", confirmAITask);

export default router;