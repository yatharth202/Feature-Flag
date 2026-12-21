import { Router } from "express";
import { createMcpServiceKey, revokeMcpServiceKey } from "../controllers/mcpServiceKey.controller.js";
import { protect } from "../middlewares/auth.middleware.js";
import { requireProject } from "../middlewares/project.middleware.js";
import { requireRole } from "../middlewares/rbac.middleware.js";
import { createRateLimit } from "../utils/rateLimit.js";
import {
  listAccessibleProjects,
  createProject,
  selectProject,
  getCurrentProject,
  rotateClientKey,
  updateCurrentProject,
  listProjectMembers,
  removeProjectMember,
  archiveCurrentProject,
} from "../controllers/project.controller.js";
import {
  createProjectInvitation,
  listProjectInvitations,
  resendProjectInvitation,
  revokeProjectInvitation,
} from "../controllers/invitation.controller.js";

const router = Router();


router.use(protect);


router.get("/", listAccessibleProjects);
router.post("/", createProject);
router.post("/:projectId/select", selectProject);

router.use(requireProject);

router.get("/current", getCurrentProject);
router.patch("/current", requireRole(["owner"]), updateCurrentProject);
router.delete("/current", requireRole(["owner"]), archiveCurrentProject);
router.post("/current/rotate-client-key", requireRole(["owner"]), rotateClientKey);
router.post("/current/mcp-service-key", requireRole(["owner"]), createMcpServiceKey);
router.delete("/current/mcp-service-key", requireRole(["owner"]), revokeMcpServiceKey);

router.get("/current/members", listProjectMembers);
router.delete(
  "/current/members/:userId",
  requireRole(["owner", "admin"]),
  removeProjectMember
);

router.get(
  "/current/invitations",
  requireRole(["owner", "admin"]),
  listProjectInvitations
);
router.post(
  "/current/invitations",
  requireRole(["owner", "admin"]),
  createRateLimit({
    windowMs: 60 * 60_000,
    max: 20,
    message: "Invitation creation limit reached for this project",
    keyGenerator: (req) => `project:${req.project._id}:actor:${req.user._id}`,
  }),
  createProjectInvitation
);
router.post(
  "/current/invitations/:invitationId/resend",
  requireRole(["owner", "admin"]),
  createRateLimit({
    windowMs: 60 * 60_000,
    max: 10,
    message: "Invitation resend limit reached for this project",
    keyGenerator: (req) => `project:${req.project._id}:actor:${req.user._id}`,
  }),
  resendProjectInvitation
);
router.delete(
  "/current/invitations/:invitationId",
  requireRole(["owner", "admin"]),
  revokeProjectInvitation
);

export default router;
