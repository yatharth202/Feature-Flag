import { randomUUID } from "node:crypto";
import { ApprovalRequest } from "../models/approvalRequest.model.js";
import { FeatureFlag } from "../models/featureFlag.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { withMongoTransaction, inSession, createInSession } from "../utils/withMongoTransaction.js";
import { createAuditLogInSession } from "../utils/auditLog.js";
import { updateFeatureFlagSettings } from "../services/featureFlag.service.js";
import {
  getApprovalStalenessViolation,
  isApprovalRequester,
  getApprovalRequestFilter,
  getRejectableApprovalFilter,
  parseApprovalLimit,
} from "../utils/approvalPolicy.js";
import { getFlagSettingsError } from "../utils/featureFlagValues.js";
import { getTargetingError, normalizeTargeting } from "../utils/featureFlagTargeting.js";

const PROCESSING_LEASE_MS = 2 * 60 * 1000;
const APPROVAL_ACTIONS = ["UPDATE_SETTINGS", "UPDATE_TARGETING", "TOGGLE_FLAG", "COPY_TO_ENVIRONMENT"];

const validateTargeting = (payload) => {
  const error = getTargetingError(payload);
  if (error) throw new ApiError(400, error);
};

const snapshotForCopy = (flag) => ({
  name: flag.name, key: flag.key, description: flag.description, type: flag.type,
  value: flag.value, defaultValue: flag.defaultValue,
  targeting: flag.targeting?.toObject ? flag.targeting.toObject() : flag.targeting,
  rolloutPercentage: flag.rolloutPercentage,
});

const checkReviewer = async (requestId, projectId, reviewerId) => {
  const request = await ApprovalRequest.findOne({ _id: requestId, projectId }).select("requestedBy");
  if (!request) throw new ApiError(404, "Approval request not found");
  if (isApprovalRequester(request.requestedBy, reviewerId)) {
    throw new ApiError(403, "You cannot review your own Production change request");
  }
};

export const submitProductionChangeRequest = asyncHandler(async (req, res) => {
  let { flagId, action, payload = {} } = req.body || {};
  if (!flagId) throw new ApiError(400, "flagId is required");
  if (!APPROVAL_ACTIONS.includes(action)) {
    throw new ApiError(400, "Unsupported production change request action");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new ApiError(400, "payload must be an object");

  const flag = await FeatureFlag.findOne({ _id: flagId, projectId: req.project._id });
  if (!flag) throw new ApiError(404, "Feature flag not found in this project");

  let sourceSnapshot = null;
  if (action === "COPY_TO_ENVIRONMENT") {
    if (flag.environment !== "dev") throw new ApiError(400, "Only a Development flag can be requested for Production copy");
    sourceSnapshot = snapshotForCopy(flag);
  } else if (flag.environment !== "prod") {
    throw new ApiError(400, "Production change requests must target a Production flag");
  }

  if (action === "UPDATE_SETTINGS") {
    const settingsError = getFlagSettingsError(flag.type, payload);
    if (settingsError) throw new ApiError(400, settingsError);
  }
  if (action === "UPDATE_TARGETING") {
    validateTargeting(payload);
    payload = normalizeTargeting(payload);
  }
  if (action === "TOGGLE_FLAG" && typeof payload.enabled !== "boolean") throw new ApiError(400, "TOGGLE_FLAG requires a boolean enabled value");

  const request = await withMongoTransaction(async (session) => {
    const created = await createInSession(ApprovalRequest, {
      projectId: req.project._id, flagId: flag._id, requestedBy: req.user._id,
      action, targetEnvironment: "prod", payload, sourceSnapshot,
      baseUpdatedAt: action === "COPY_TO_ENVIRONMENT" ? null : flag.updatedAt,
      baseVersion: action === "COPY_TO_ENVIRONMENT" ? null : flag.__v,
    }, session);
    await createAuditLogInSession({
      projectId: req.project._id, flagId: flag._id, action: "APPROVAL_REQUESTED",
      changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before: null,
      after: { approvalRequestId: created._id, action, payload, targetEnvironment: "prod" },
    }, session);
    return created;
  });
  return res.status(201).json(new ApiResponse(201, request, "Production change submitted for Owner/Admin approval"));
});

export const listProductionApprovalRequests = asyncHandler(async (req, res) => {
  const status = req.query.status || "pending";
  if (!["pending", "processing", "approved", "rejected", "failed", "all"].includes(status)) throw new ApiError(400, "Invalid approval status");
  const limit = parseApprovalLimit(req.query.limit);
  if (limit === null) throw new ApiError(400, "limit must be an integer between 1 and 100");
  const filter = getApprovalRequestFilter({
    projectId: req.project._id,
    projectRole: req.projectRole,
    userId: req.user._id,
  });
  if (status === "pending") {

    const staleBefore = new Date(Date.now() - PROCESSING_LEASE_MS);
    filter.$or = [
      { status: "pending" },
      { status: "processing", processingAt: { $lte: staleBefore } },
      { status: "processing", processingAt: null },
    ];
  } else if (status !== "all") {
    filter.status = status;
  }
  const requests = await ApprovalRequest.find(filter)
    .populate({ path: "flagId", select: "name key environment type" })
    .populate({ path: "requestedBy", select: "name email" })
    .populate({ path: "reviewedBy", select: "name email" })
    .sort({ createdAt: -1 }).limit(limit).lean();
  return res.status(200).json(new ApiResponse(200, requests, "Production approval requests loaded"));
});

const applyRequest = async (request, reviewerId, reviewerRole, requestId, session) => {
  const flag = await inSession(FeatureFlag.findOne({ _id: request.flagId, projectId: request.projectId }), session);
  if (!flag && request.action !== "COPY_TO_ENVIRONMENT") throw new ApiError(404, "The requested feature flag no longer exists");

  const staleReason = getApprovalStalenessViolation({
    action: request.action,
    baseUpdatedAt: request.baseUpdatedAt,
    currentUpdatedAt: flag?.updatedAt,
    baseVersion: request.baseVersion,
    currentVersion: flag?.__v,
  });
  if (staleReason) throw new ApiError(409, staleReason);

  if (request.action === "UPDATE_SETTINGS") {
    const applied = await updateFeatureFlagSettings(flag._id, request.payload, reviewerRole, reviewerId, request.projectId, { session, requestId });
    return { result: applied };
  }
  if (request.action === "TOGGLE_FLAG") {
    const applied = await updateFeatureFlagSettings(flag._id, { enabled: request.payload.enabled }, reviewerRole, reviewerId, request.projectId, { session, requestId });
    return { result: applied };
  }
  if (request.action === "UPDATE_TARGETING") {
    const before = flag.toObject();
    validateTargeting(request.payload);
    const targeting = normalizeTargeting(request.payload);
    if (targeting.explicit !== undefined) flag.targeting.explicit = targeting.explicit;
    if (targeting.rules !== undefined) flag.targeting.rules = targeting.rules;
    await flag.save(session ? { session } : undefined);
    await createAuditLogInSession({
      projectId: request.projectId, flagId: flag._id, action: "UPDATE_TARGETING",
      changedBy: reviewerId, actorId: reviewerId, actorRole: reviewerRole, requestId, before, after: flag.toObject(),
    }, session);
    return { result: flag };
  }
  if (request.action === "COPY_TO_ENVIRONMENT") {
    const snapshot = request.sourceSnapshot;
    if (!snapshot?.key || !snapshot?.type) throw new ApiError(400, "The submitted Development snapshot is incomplete");
    const existing = await inSession(FeatureFlag.findOne({ projectId: request.projectId, key: snapshot.key, environment: "prod" }), session);
    if (existing) throw new ApiError(409, "A Production flag with this key already exists");
    const copy = new FeatureFlag({
      projectId: request.projectId,
      ...snapshot,
      environment: "prod",
      enabled: false,
      rolloutPercentage: 0,
    });
    await copy.save(session ? { session } : undefined);
    await createAuditLogInSession({
      projectId: request.projectId, flagId: copy._id, action: "COPY_TO_ENVIRONMENT",
      changedBy: reviewerId, actorId: reviewerId, actorRole: reviewerRole, requestId, before: null, after: copy.toObject(),
    }, session);
    return { result: copy };
  }
  throw new ApiError(400, "Unsupported approval action");
};

export const approveProductionChangeRequest = asyncHandler(async (req, res) => {
  await checkReviewer(req.params.id, req.project._id, req.user._id);
  const processingToken = randomUUID();
  const now = new Date();
  const staleProcessingBefore = new Date(now.getTime() - PROCESSING_LEASE_MS);
  const claimed = await withMongoTransaction(async (session) => inSession(ApprovalRequest.findOneAndUpdate(
    {
      _id: req.params.id,
      projectId: req.project._id,
      $or: [
        { status: "pending" },
        { status: "processing", processingAt: { $lte: staleProcessingBefore } },
        { status: "processing", processingAt: null },
      ],
    },
    { $set: { status: "processing", processingAt: now, processingToken, reviewedBy: req.user._id, reviewedAt: now, failureReason: "" } },
    { new: true },
  ), session));
  if (!claimed) throw new ApiError(409, "Approval request is not pending or is already being processed");

  try {
    const committed = await withMongoTransaction(async (session) => {
      const request = await inSession(ApprovalRequest.findOne({
        _id: claimed._id,
        projectId: req.project._id,
        status: "processing",
        processingToken,
      }), session);
      if (!request) throw new ApiError(409, "Approval processing lease expired or was replaced; retry the review");
      const applied = await applyRequest(request, req.user._id, req.projectRole, req.id, session);
      request.status = "approved";
      request.processingAt = null;
      request.processingToken = null;
      request.reviewComment = String(req.body?.comment || "").slice(0, 1000);
      await request.save(session ? { session } : undefined);
      await createAuditLogInSession({
        projectId: req.project._id,
        flagId: request.action === "COPY_TO_ENVIRONMENT" ? applied.result._id : request.flagId,
        action: "APPROVAL_APPROVED", changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before: null,
        after: { approvalRequestId: request._id, requestedAction: request.action, resultingFlagId: applied.result._id },
      }, session);
      return { request, result: applied.result };
    });
    return res.status(200).json(new ApiResponse(200, { request: committed.request, result: committed.result }, "Production change approved and applied"));
  } catch (error) {
    const failureReason = String(error?.message || "Approval could not be applied").slice(0, 500);
    await withMongoTransaction(async (session) => {
      const failed = await inSession(ApprovalRequest.findOneAndUpdate(
        { _id: claimed._id, projectId: req.project._id, status: "processing", processingToken },
        { $set: { status: "failed", processingAt: null, processingToken: null, failureReason } },
        { new: true },
      ), session);
      if (failed) {
        await createAuditLogInSession({
          projectId: req.project._id, flagId: failed.flagId, entityType: "approval_request", entityId: failed._id,
          action: "APPROVAL_FAILED", changedBy: req.user._id, actorId: req.user._id,
          actorRole: req.projectRole, requestId: req.id,
          before: { status: "processing" }, after: { status: "failed", failureReason },
        }, session);
      }
    }).catch((saveError) => console.error("Could not persist approval failure and audit record:", saveError.message));
    throw error;
  }
});

export const rejectProductionChangeRequest = asyncHandler(async (req, res) => {
  await checkReviewer(req.params.id, req.project._id, req.user._id);
  const comment = String(req.body?.comment || "").trim().slice(0, 1000);
  const request = await withMongoTransaction(async (session) => {
    const rejected = await inSession(ApprovalRequest.findOneAndUpdate(
      getRejectableApprovalFilter({
        requestId: req.params.id,
        projectId: req.project._id,
        staleBefore: new Date(Date.now() - PROCESSING_LEASE_MS),
      }),
      { $set: {
        status: "rejected",
        processingAt: null,
        processingToken: null,
        reviewedBy: req.user._id,
        reviewedAt: new Date(),
        reviewComment: comment,
      } },
      { new: true },
    ), session);
    if (!rejected) throw new ApiError(409, "Approval request is not pending or is already being processed");
    await createAuditLogInSession({
      projectId: req.project._id, flagId: rejected.flagId, action: "APPROVAL_REJECTED", changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id,
      before: null, after: { approvalRequestId: rejected._id, requestedAction: rejected.action, comment },
    }, session);
    return rejected;
  });
  return res.status(200).json(new ApiResponse(200, request, "Production change request rejected"));
});
