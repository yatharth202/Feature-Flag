import mongoose from "mongoose";
import { Project } from "../models/project.model.js";
import { makeClientKey } from "../utils/clientKeyPolicy.js";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { canManageProjectMember, resolveProjectRole } from "../utils/projectRole.js";
import {
  buildAccessibleProjectsFilter,
  putPreferredProjectFirst,
} from "../utils/projectAccessPolicy.js";
import { withMongoTransaction, inSession, createInSession } from "../utils/withMongoTransaction.js";
import { createAuditLogInSession } from "../utils/auditLog.js";

// Find another project when a user's current project is archived or removed.
const findFallbackProject = async (userId, excludedProjectId, session) => {
  const projects = await inSession(Project.find({
    ...buildAccessibleProjectsFilter(userId),
    _id: { $ne: excludedProjectId },
  }).sort({ createdAt: 1 }).select("ownerId members"), session);

  return projects.find((project) => resolveProjectRole(project, userId)) || null;
};

const serializeProject = (project, userId) => ({
  id: String(project._id),
  name: project.name,
  role: resolveProjectRole(project, userId),
  ownerId: String(project.ownerId),
  createdAt: project.createdAt,
  updatedAt: project.updatedAt,
});

// GET /projects
export const listAccessibleProjects = asyncHandler(async (req, res) => {
  const projects = await Project.find(buildAccessibleProjectsFilter(req.user._id))
    .sort({ updatedAt: -1, createdAt: -1 })
    .select("name ownerId members createdAt updatedAt")
    .lean();

  const accessible = projects
    .map((project) => serializeProject(project, req.user._id))
    .filter((project) => project.role);

  return res.status(200).json(
    new ApiResponse(200, putPreferredProjectFirst(accessible, req.user), "Projects loaded")
  );
});

// POST /projects
export const createProject = asyncHandler(async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 100) {
    throw new ApiError(400, "Project name is required and must be at most 100 characters");
  }

  const project = await withMongoTransaction(async (session) => {
    const owner = await inSession(User.findById(req.user._id), session);
    if (!owner) throw new ApiError(401, "Account not found");

    const created = await createInSession(Project, { ownerId: owner._id, name }, session);
    const previousDefault = owner.defaultProjectId || owner.projectId || null;

    if (!previousDefault) {
      owner.defaultProjectId = created._id;
      owner.projectId = created._id; // Keep older records working during migration.
      await owner.save(session ? { session, validateBeforeSave: false } : { validateBeforeSave: false });
    }

    await createAuditLogInSession({
      projectId: created._id, entityType: "project", entityId: created._id, flagId: null,
      action: "CREATE_PROJECT", changedBy: owner._id, actorId: owner._id,
      actorRole: "owner", requestId: req.id,
      before: { defaultProjectId: previousDefault ? String(previousDefault) : null },
      after: { name: created.name, ownerId: String(owner._id) },
    }, session);

    return created;
  });

  return res.status(201).json(new ApiResponse(201, {
    ...serializeProject(project, req.user._id),
    clientKeys: { dev: project.devClientKey, prod: project.prodClientKey },
  }, "Project created"));
});

// POST /projects/:projectId/select
export const selectProject = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  if (!mongoose.isValidObjectId(projectId)) throw new ApiError(400, "Invalid project ID");

  const project = await Project.findOne({
    _id: projectId,
    ...buildAccessibleProjectsFilter(req.user._id),
  }).select("name ownerId members createdAt updatedAt");

  if (!project || !resolveProjectRole(project, req.user._id)) {
    throw new ApiError(404, "Project not found or you do not have access to it");
  }

  await User.updateOne(
    { _id: req.user._id },
    { $set: { defaultProjectId: project._id, projectId: project._id } }
  );

  return res.status(200).json(
    new ApiResponse(200, serializeProject(project, req.user._id), "Active project selected")
  );
});

// GET /projects/current
export const getCurrentProject = asyncHandler(async (req, res) => {
  const project = req.project;
  return res.status(200).json(new ApiResponse(200, {
    id: project._id,
    name: project.name,
    role: req.projectRole,
    ownerId: project.ownerId,
    clientKeys: { dev: project.devClientKey, prod: project.prodClientKey },
    createdAt: project.createdAt,
  }, "Project loaded"));
});

// PATCH /projects/current (Owner only)
export const updateCurrentProject = asyncHandler(async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 100) {
    throw new ApiError(400, "Project name is required and must be at most 100 characters");
  }

  const updated = await withMongoTransaction(async (session) => {
    const project = await inSession(Project.findById(req.project._id), session);
    if (!project) throw new ApiError(404, "Project not found");

    const previousName = project.name;
    project.name = name;
    await project.save(session ? { session } : undefined);

    await createAuditLogInSession({
      projectId: project._id, entityType: "project", entityId: project._id, flagId: null,
      action: "UPDATE_PROJECT", changedBy: req.user._id, actorId: req.user._id,
      actorRole: req.projectRole, requestId: req.id,
      before: { name: previousName }, after: { name: project.name },
    }, session);

    return project;
  });

  return res.status(200).json(
    new ApiResponse(200, { id: updated._id, name: updated.name }, "Project updated")
  );
});

// DELETE /projects/current (Owner only). Archive so project history is retained.
export const archiveCurrentProject = asyncHandler(async (req, res) => {
  const result = await withMongoTransaction(async (session) => {
    const project = await inSession(
      Project.findOne({ _id: req.project._id, archivedAt: null }), session
    );
    if (!project) throw new ApiError(404, "Project not found or already archived");

    // An owner must have another active project before archiving this one.
    const ownerFallback = await findFallbackProject(req.user._id, project._id, session);
    if (!ownerFallback) {
      throw new ApiError(409, "Create or join another project before archiving your only active project");
    }

    const previousState = { name: project.name, archivedAt: project.archivedAt || null };
    project.archivedAt = new Date();
    await project.save(session ? { session } : undefined);

    // Move users who had this project selected to another project they can access.
    const affectedUsers = await inSession(User.find({
      $or: [{ defaultProjectId: project._id }, { projectId: project._id }],
    }), session);

    for (const user of affectedUsers) {
      const selectedId = user.defaultProjectId || user.projectId;

      if (String(selectedId || "") === String(project._id)) {
        const fallback = await findFallbackProject(user._id, project._id, session);
        user.defaultProjectId = fallback?._id || null;
        user.projectId = fallback?._id || null;
      } else if (user.defaultProjectId) {
        user.projectId = user.defaultProjectId;
      }

      await user.save({ ...(session ? { session } : {}), validateBeforeSave: false });
    }

    await createAuditLogInSession({
      projectId: project._id, entityType: "project", entityId: project._id, flagId: null,
      action: "ARCHIVE_PROJECT", changedBy: req.user._id, actorId: req.user._id,
      actorRole: req.projectRole, requestId: req.id,
      before: previousState, after: { name: project.name, archivedAt: project.archivedAt },
    }, session);

    return { projectId: project._id, affectedUsers: affectedUsers.length };
  });

  return res.status(200).json(new ApiResponse(
    200, result, "Project archived. Its data and audit history have been retained."
  ));
});

// POST /projects/current/rotate-client-key (Owner only)
export const rotateClientKey = asyncHandler(async (req, res) => {
  const { environment } = req.body || {};
  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "environment must be dev or prod");
  }

  const clientKey = await withMongoTransaction(async (session) => {
    const project = await inSession(Project.findById(req.project._id), session);
    if (!project) throw new ApiError(404, "Project not found");

    const field = environment === "dev" ? "devClientKey" : "prodClientKey";
    const previousFingerprint = project[field] ? project[field].slice(-8) : null;
    project[field] = makeClientKey(environment);
    await project.save(session ? { session } : undefined);

    await createAuditLogInSession({
      projectId: project._id, entityType: "client_key", entityId: project._id, flagId: null,
      action: "ROTATE_CLIENT_KEY", changedBy: req.user._id, actorId: req.user._id,
      actorRole: req.projectRole, requestId: req.id,
      before: { environment, clientKeyFingerprint: previousFingerprint },
      after: { environment, clientKeyFingerprint: project[field].slice(-8) },
    }, session);

    return project[field];
  });

  return res.status(200).json(new ApiResponse(200, {
    environment,
    clientKey,
    warning: "Update every app using the old key; the old key is revoked immediately.",
  }, "Client key rotated"));
});

// GET /projects/current/members
export const listProjectMembers = asyncHandler(async (req, res) => {
  const project = await Project.findById(req.project._id)
    .populate({ path: "ownerId", select: "name email" })
    .populate({ path: "members.userId", select: "name email" });

  if (!project) throw new ApiError(404, "Project not found");

  const members = [
    {
      id: String(project.ownerId._id), name: project.ownerId.name,
      email: project.ownerId.email, role: "owner", isOwner: true,
    },
    ...project.members.filter((member) => member.userId).map((member) => ({
      id: String(member.userId._id), name: member.userId.name,
      email: member.userId.email, role: member.role, isOwner: false,
      addedAt: member.addedAt,
    })),
  ];

  return res.status(200).json(new ApiResponse(200, members, "Project members loaded"));
});

// DELETE /projects/current/members/:userId (Owner/Admin only)
export const removeProjectMember = asyncHandler(async (req, res) => {
  const memberId = req.params.userId;
  if (!mongoose.isValidObjectId(memberId)) throw new ApiError(400, "Invalid member ID");

  const result = await withMongoTransaction(async (session) => {
    const project = await inSession(
      Project.findOne({ _id: req.project._id, archivedAt: null }), session
    );
    const memberUser = await inSession(
      User.findById(memberId).select("name defaultProjectId projectId"), session
    );

    if (!project || !memberUser) throw new ApiError(404, "Project or member account not found");

    // Check the latest role and membership inside the transaction.
    const membership = project.members.find(
      (member) => String(member.userId) === String(memberId)
    );
    if (!membership) throw new ApiError(404, "Project member not found");

    const actorRole = resolveProjectRole(project, req.user._id);
    if (!canManageProjectMember(actorRole, membership.role)) {
      const message = actorRole === "admin"
        ? "Admins can remove Developer or Viewer members only"
        : "Only the project owner can remove this member";
      throw new ApiError(403, message);
    }

    const previousRole = membership.role;
    project.members = project.members.filter(
      (member) => String(member.userId) !== String(memberId)
    );
    await project.save(session ? { session } : undefined);

    const selectedId = memberUser.defaultProjectId || memberUser.projectId;
    let fallbackProject = null;

    if (String(selectedId || "") === String(project._id)) {
      fallbackProject = await findFallbackProject(memberUser._id, project._id, session);
      memberUser.defaultProjectId = fallbackProject?._id || null;
      memberUser.projectId = fallbackProject?._id || null;
      await memberUser.save({ ...(session ? { session } : {}), validateBeforeSave: false });
    }

    // Membership is checked on every project request, so other project sessions stay active.
    await createAuditLogInSession({
      projectId: project._id, entityType: "project_member", entityId: memberUser._id, flagId: null,
      action: "REMOVE_PROJECT_MEMBER", changedBy: req.user._id, actorId: req.user._id,
      actorRole, requestId: req.id,
      before: { role: previousRole }, after: { membership: null },
    }, session);

    return { member: memberUser, fallbackProjectId: fallbackProject?._id || null };
  });

  return res.status(200).json(new ApiResponse(200, {
    id: result.member._id,
    name: result.member.name,
    fallbackProjectId: result.fallbackProjectId,
  }, "Member removed from this project. Their other project memberships remain unchanged."));
});
