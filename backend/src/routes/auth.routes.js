import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import { requireRole } from "../middlewares/rbac.middleware.js";
import { requireProject } from "../middlewares/project.middleware.js";
import { createRateLimit } from "../utils/rateLimit.js";
import { requireTrustedOrigin } from "../middlewares/trustedOrigin.middleware.js";
import {
  register,
  login,
  logout,
  refreshAccessToken,
} from "../controllers/auth.controller.js";

const router = express.Router();

// The refresh token uses a cookie, so auth requests must come from the app's
// configured frontend origin when a browser sends an Origin header.
router.use(requireTrustedOrigin);

router.post(
  "/register",
  createRateLimit({ windowMs: 15 * 60_000, max: 10, message: "Too many registration attempts. Try again later" }),
  register
);

router.post(
  "/login",
  createRateLimit({ windowMs: 15 * 60_000, max: 20, message: "Too many login attempts. Try again later" }),
  login
);

router.post(
  "/refresh-token",
  createRateLimit({ windowMs: 60_000, max: 60, message: "Too many token refresh requests" }),
  refreshAccessToken
);

router.post("/logout", logout);

// A user may temporarily have no projects after being removed from a team.
// They still need to access their account so they can create or join a project.
router.get("/me", protect, (req, res) => {
  res.json({
    message: "Access granted",
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      createdAt: req.user.createdAt,
    },
  });
});

router.get("/admin", protect, requireProject, requireRole(["owner", "admin"]), (req, res) => {
  res.json({ message: "Admin access granted" });
});

export default router;
