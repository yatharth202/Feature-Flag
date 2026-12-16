import mongoose from "mongoose";
import { FeatureFlag } from "../models/featureFlag.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { evaluateFeatureFlag, getFeatureFlagVersions, rollbackFeatureFlag, updateFeatureFlagSettings } from "../services/featureFlag.service.js";
import { ApprovalRequest } from "../models/approvalRequest.model.js";
import { withMongoTransaction, inSession, createInSession } from "../utils/withMongoTransaction.js";
import { createAuditLogInSession } from "../utils/auditLog.js";
import { validateUserAttributes, validateUserId } from "../services/evaluationEngine.js";
import { getTargetingError, normalizeTargeting } from "../utils/featureFlagTargeting.js";
import { getVersionPageOffset } from "../utils/versionPagination.js";
import { isValidFlagKey, normalizeFlagKey } from "../utils/featureFlagKey.js";
import {
  FLAG_TYPES,
  defaultValueForType,
  enabledValueForType,
  getFlagSettingsError,
  valueIsTooLarge,
  valueMatchesType,
} from "../utils/featureFlagValues.js";

export const createFeatureFlag = asyncHandler(async (req, res) => {
    const {
        name, key, description = "", type = "boolean", enabled = false,
        rolloutPercentage = 0, environment, value, defaultValue,
    } = req.body || {};

    if (typeof name !== "string" || !name.trim() || name.trim().length > 80) {
        throw new ApiError(400, "Feature name is required and must be at most 80 characters");
    }
    if (typeof key !== "string" || !key.trim()) {
        throw new ApiError(400, "Feature key is required");
    }

    const normalizedKey = normalizeFlagKey(key);
    if (!isValidFlagKey(normalizedKey)) {
        throw new ApiError(400, "Feature key may contain letters, numbers, dots, underscores, and hyphens");
    }
    if (!FLAG_TYPES.includes(type)) {
        throw new ApiError(400, "Invalid feature flag type");
    }
    if (environment !== undefined && !["dev", "prod"].includes(environment)) {
        throw new ApiError(400, "Environment must be dev or prod");
    }
    if (typeof enabled !== "boolean") {
        throw new ApiError(400, "enabled must be a boolean");
    }
    if (typeof rolloutPercentage !== "number" || !Number.isFinite(rolloutPercentage) || rolloutPercentage < 0 || rolloutPercentage > 100) {
        throw new ApiError(400, "rolloutPercentage must be a number between 0 and 100");
    }
    if (typeof description !== "string" || description.length > 500) {
        throw new ApiError(400, "description must be a string of at most 500 characters");
    }

    const normalizedDefault = defaultValue === undefined ? defaultValueForType(type) : defaultValue;
    const normalizedValue = value === undefined ? enabledValueForType(type) : value;
    if (!valueMatchesType(type, normalizedValue) || !valueMatchesType(type, normalizedDefault)) {
        throw new ApiError(400, `value and defaultValue must match the selected ${type} flag type`);
    }
    if (valueIsTooLarge(normalizedValue) || valueIsTooLarge(normalizedDefault)) {
        throw new ApiError(400, "Flag value and defaultValue must not exceed 64 KB each");
    }

    const targetEnvironment = environment || "prod";
    if (req.projectRole === "developer" && targetEnvironment !== "dev") {
        throw new ApiError(403, "Developers can create flags only in Development. Submit a Production change request instead.");
    }
    if (targetEnvironment === "prod" && (enabled !== false || rolloutPercentage !== 0)) {
        throw new ApiError(400, "Production flags must be created disabled with 0% rollout. Increase exposure through staged rollout after creation.");
    }
    const existingFlag = await FeatureFlag.findOne({ projectId: req.project._id, key: normalizedKey, environment: targetEnvironment });
    if (existingFlag) {
        throw new ApiError(409, "A feature flag with this key already exists in this environment");
    }

    let flag;
    try {
      flag = await withMongoTransaction(async (session) => {
        const created = new FeatureFlag({
            projectId: req.project._id,
            name: name.trim(), key: normalizedKey, description, type, enabled,
            rolloutPercentage, environment: targetEnvironment,
            value: normalizedValue, defaultValue: normalizedDefault,
        });
        await created.save(session ? { session } : undefined);
        await createAuditLogInSession({
            projectId: req.project._id, flagId: created._id, action: "CREATE_FLAG",
            changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before: null, after: created.toObject(),
        }, session);
        return created;
      });
    } catch (error) {
      if (error.code === 11000) {
        throw new ApiError(409, "A feature flag with this key already exists in this environment");
      }
      throw error;
    }

    return res.status(201).json(new ApiResponse(201, flag, "Feature flag created"));
});


export const copyFlagToEnvironment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { environment } = req.body || {};

  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "Target environment must be dev or prod");
  }

  let result;
  try {
    result = await withMongoTransaction(async (session) => {
      const source = await inSession(
        FeatureFlag.findOne({ _id: id, projectId: req.project._id }),
        session
      );

      if (!source) throw new ApiError(404, "Feature flag not found");
      if (source.environment === environment) {
        throw new ApiError(400, "This flag is already in the selected environment");
      }

      if (req.projectRole === "developer" && environment === "prod") {
        const snapshot = {
          name: source.name,
          key: source.key,
          description: source.description,
          type: source.type,
          value: source.value,
          defaultValue: source.defaultValue,
          targeting: source.targeting?.toObject ? source.targeting.toObject() : source.targeting,
          rolloutPercentage: source.rolloutPercentage,
        };

        const approval = await createInSession(ApprovalRequest, {
          projectId: req.project._id,
          flagId: source._id,
          requestedBy: req.user._id,
          action: "COPY_TO_ENVIRONMENT",
          targetEnvironment: "prod",
          sourceSnapshot: snapshot,
          payload: {},
        }, session);

        await createAuditLogInSession({
          projectId: req.project._id,
          flagId: source._id,
          action: "APPROVAL_REQUESTED",
          changedBy: req.user._id,
          actorId: req.user._id,
          actorRole: req.projectRole,
          requestId: req.id,
          before: null,
          after: { approvalRequestId: approval._id, action: approval.action, payload: snapshot },
        }, session);

        return { approval };
      }

      const existing = await inSession(
        FeatureFlag.findOne({ projectId: req.project._id, key: source.key, environment }),
        session
      );
      if (existing) {
        const label = environment === "dev" ? "Development" : "Production";
        throw new ApiError(409, `A flag named ${source.key} already exists in ${label}`);
      }

      const copy = new FeatureFlag({
        projectId: req.project._id,
        name: source.name,
        key: source.key,
        description: source.description,
        type: source.type,
        enabled: false,
        value: source.value,
        defaultValue: source.defaultValue,
        targeting: source.targeting?.toObject ? source.targeting.toObject() : source.targeting,
        rolloutPercentage: environment === "prod" ? 0 : source.rolloutPercentage,
        environment,
      });

      await copy.save(session ? { session } : undefined);
      await createAuditLogInSession({
        projectId: req.project._id,
        flagId: copy._id,
        action: "COPY_TO_ENVIRONMENT",
        changedBy: req.user._id,
        actorId: req.user._id,
        actorRole: req.projectRole,
        requestId: req.id,
        before: null,
        after: copy.toObject(),
      }, session);

      return { copy };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "A flag with this key already exists in the target environment");
    }
    throw error;
  }

  if (result.approval) {
    return res.status(202).json(
      new ApiResponse(202, result.approval, "Production copy submitted for approval")
    );
  }

  return res.status(201).json(
    new ApiResponse(201, result.copy, "Disabled environment copy created")
  );
});

export const getAllFeatureFlags = asyncHandler(async (req, res) => {
    const { environment } = req.query;

    if (environment && !["dev", "prod"].includes(environment)) {
        throw new ApiError(400, "Invalid environment");
    }

    const filter = environment
        ? { projectId: req.project._id, environment }
        : { projectId: req.project._id };
    const flags = await FeatureFlag.find(filter).sort({ createdAt: -1 });

    return res.status(200).json(
        new ApiResponse(200, flags, "Feature flags fetched")
    );
});

export const deleteFeatureFlag = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const deletedFlag = await withMongoTransaction(async (session) => {
    const flag = await inSession(
      FeatureFlag.findOne({ _id: id, projectId: req.project._id }),
      session
    );

    if (!flag) throw new ApiError(404, "Feature flag not found");
    if (req.projectRole === "developer" && flag.environment === "prod") {
      throw new ApiError(403, "Developers can delete Development flags only");
    }

    const pendingApproval = await inSession(
      ApprovalRequest.findOne({
        projectId: req.project._id,
        flagId: flag._id,
        status: { $in: ["pending", "processing"] },
      }),
      session
    );

    if (pendingApproval) {
      throw new ApiError(409, "This flag has a pending Production approval request. Resolve it before deleting the flag.");
    }

    const flagSnapshot = flag.toObject();

    await createAuditLogInSession({
      projectId: req.project._id,
      flagId: flag._id,
      action: "DELETE_FLAG",
      changedBy: req.user._id,
      actorId: req.user._id,
      actorRole: req.projectRole,
      requestId: req.id,
      before: flagSnapshot,
      after: {
        deleted: true,
        name: flag.name,
        key: flag.key,
        environment: flag.environment,
      },
    }, session);

    await inSession(
      FeatureFlag.deleteOne({ _id: flag._id, projectId: req.project._id }),
      session
    );

    return { id: String(flag._id) };
  });

  return res.status(200).json(
    new ApiResponse(200, { id: deletedFlag.id, deleted: true }, "Feature flag deleted")
  );
});

export const updateTargeting = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const targeting = req.body || {};
  const targetingError = getTargetingError(targeting);

  if (targetingError) throw new ApiError(400, targetingError);
  const normalizedTargeting = normalizeTargeting(targeting);

  const result = await withMongoTransaction(async (session) => {
    const flag = await inSession(FeatureFlag.findOne({ _id: id, projectId: req.project._id }), session);
    if (!flag) throw new ApiError(404, "Feature flag not found");
    const payload = normalizedTargeting;
    if (req.projectRole === "developer" && flag.environment === "prod") {
      const approval = await createInSession(ApprovalRequest, {
        projectId: req.project._id, flagId: flag._id, requestedBy: req.user._id,
        action: "UPDATE_TARGETING", targetEnvironment: "prod", payload, baseUpdatedAt: flag.updatedAt, baseVersion: flag.__v,
      }, session);
      await createAuditLogInSession({
        projectId: req.project._id, flagId: flag._id, action: "APPROVAL_REQUESTED",
        changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before: null,
        after: { approvalRequestId: approval._id, action: approval.action, payload: approval.payload },
      }, session);
      return { approval };
    }

    const beforeState = flag.toObject();
    if (normalizedTargeting.explicit !== undefined) {
      flag.targeting.explicit = normalizedTargeting.explicit;
    }
    if (normalizedTargeting.rules !== undefined) {
      flag.targeting.rules = normalizedTargeting.rules;
    }
    await flag.save(session ? { session } : undefined);
    await createAuditLogInSession({
      projectId: req.project._id, flagId: flag._id, action: "UPDATE_TARGETING",
      changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before: beforeState, after: flag.toObject(),
    }, session);
    return { flag };
  });

  if (result.approval) {
    return res.status(202).json(new ApiResponse(202, result.approval, "Production targeting submitted for approval"));
  }
  return res.status(200).json(new ApiResponse(200, result.flag, "Targeting updated"));
});

export const getFeatureFlagVersionsController = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);

  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, "Invalid feature flag ID");
  }
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new ApiError(400, "page must be a positive integer");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new ApiError(400, "limit must be between 1 and 100");
  }
  getVersionPageOffset(page, limit);

  const versions = await getFeatureFlagVersions(id, req.project._id, { page, limit });
  return res.status(200).json(
    new ApiResponse(200, versions, "Feature flag version history loaded")
  );
});

export const rollbackFeatureFlagController = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { versionId } = req.body || {};

  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, "Invalid feature flag ID");
  }
  if (!mongoose.isValidObjectId(versionId)) {
    throw new ApiError(400, "A valid versionId is required");
  }

  const updatedFlag = await rollbackFeatureFlag(
    id, versionId, req.project._id, req.user._id, req.projectRole, req.id
  );

  return res.status(200).json(
    new ApiResponse(200, updatedFlag, "Feature flag rolled back successfully")
  );
});

// This is the endpoint useFeatureFlag.js and featureClient.js both call on
// every toggle/rollout/targeting change to refresh "Live Result". It used to
// hand-roll its own try/catch instead of using asyncHandler:
//   1. Response shape was { success, data } - missing `statusCode` and
//      `message` that every other endpoint returns, so this was the one
//      inconsistent shape in the whole API (item #10 in the audit).
//   2. Worse: it caught ApiError (e.g. 404 "Feature flag not found" thrown
//      by evaluateFeatureFlag) and always re-wrapped it as a flat 500. A
//      typo'd/unknown flag key came back as "Server Error" instead of "Not
//      Found", which is exactly the kind of mislabeled error #11 calls out.
// asyncHandler + throwing ApiError lets the shared error middleware in
// app.js apply the correct status code and the same envelope as everywhere
// else.
export const evaluatePublic = asyncHandler(async (req, res) => {
  const { key, userId, attributes } = req.body || {};

  if (attributes !== undefined) {
    const attributesError = validateUserAttributes(attributes);
    if (attributesError) throw new ApiError(400, attributesError);
  }

  const userIdError = validateUserId(userId);
  if (userIdError) throw new ApiError(400, userIdError);
  const normalizedUserId = typeof userId === "string" ? userId.trim() : null;

  // The client key middleware has already selected and checked the environment.
  const result = await evaluateFeatureFlag({
    projectId: req.project._id,
    key,
    userId: normalizedUserId,
    environment: req.sdkEnvironment,
    userAttributes: attributes || {},
  });

  return res.status(200).json(
    new ApiResponse(200, result, "Flag evaluated")
  );
});

export const updateFeatureFlagSettingsController = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const flag = await FeatureFlag.findOne({ _id: id, projectId: req.project._id });
  if (!flag) throw new ApiError(404, "Feature flag not found");
  if (req.body?.environment !== undefined && req.body.environment !== flag.environment) {
    throw new ApiError(400, "Environment cannot be changed after a flag is created");
  }

  if (req.projectRole === "developer" && flag.environment === "prod") {
    const payload = req.body || {};
    const settingsError = getFlagSettingsError(flag.type, payload);
    if (settingsError) throw new ApiError(400, settingsError);

    const approval = await withMongoTransaction(async (session) => {
      const created = await createInSession(ApprovalRequest, {
        projectId: req.project._id, flagId: flag._id, requestedBy: req.user._id,
        action: "UPDATE_SETTINGS", targetEnvironment: "prod", payload, baseUpdatedAt: flag.updatedAt, baseVersion: flag.__v,
      }, session);
      await createAuditLogInSession({
        projectId: req.project._id, flagId: flag._id, action: "APPROVAL_REQUESTED",
        changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before: null,
        after: { approvalRequestId: created._id, action: created.action, payload: created.payload },
      }, session);
      return created;
    });
    return res.status(202).json(new ApiResponse(202, approval, "Production settings submitted for approval"));
  }

  const updated = await updateFeatureFlagSettings(
    id, req.body, req.projectRole, req.user._id, req.project._id, { requestId: req.id }
  );
  return res.status(200).json(new ApiResponse(200, updated, "Settings updated"));
});

export const toggleFeatureFlag = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { enabled } = req.body || {};
  if (typeof enabled !== "boolean") throw new ApiError(400, "'enabled' must be a boolean");

  const result = await withMongoTransaction(async (session) => {
    const flag = await inSession(FeatureFlag.findOne({ _id: id, projectId: req.project._id }), session);
    if (!flag) throw new ApiError(404, "Feature flag not found");
    if (req.projectRole === "developer" && flag.environment === "prod") {
      const approval = await createInSession(ApprovalRequest, {
        projectId: req.project._id, flagId: flag._id, requestedBy: req.user._id,
        action: "TOGGLE_FLAG", targetEnvironment: "prod", payload: { enabled }, baseUpdatedAt: flag.updatedAt, baseVersion: flag.__v,
      }, session);
      await createAuditLogInSession({
        projectId: req.project._id, flagId: flag._id, action: "APPROVAL_REQUESTED",
        changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before: null,
        after: { approvalRequestId: approval._id, action: approval.action, payload: approval.payload },
      }, session);
      return { approval };
    }
    if (flag.environment === "prod" && enabled && !flag.enabled && Number(flag.rolloutPercentage || 0) > 25) {
      throw new ApiError(400, "Enable a Production flag only after staged rollout has reached 25% or less");
    }

    const before = flag.toObject();
    flag.enabled = enabled;
    await flag.save(session ? { session } : undefined);
    await createAuditLogInSession({
      projectId: req.project._id, flagId: flag._id, action: "TOGGLE_FLAG",
      changedBy: req.user._id, actorId: req.user._id, actorRole: req.projectRole, requestId: req.id, before, after: flag.toObject(),
    }, session);
    return { flag };
  });

  if (result.approval) return res.status(202).json(new ApiResponse(202, result.approval, "Production toggle submitted for approval"));
  return res.status(200).json(new ApiResponse(200, result.flag, "Flag toggled successfully"));
});
