
import { FeatureFlag } from "../models/featureFlag.model.js";
import { ApiError } from "../utils/ApiError.js";
import { evaluateFlagDocument } from "./evaluationEngine.js";
import { AuditLog } from "../models/auditLog.model.js";
import { isValidFlagKey, normalizeFlagKey } from "../utils/featureFlagKey.js";
import { getProductionRolloutViolation, getProductionRolloutPolicyConfig } from "../utils/rolloutPolicy.js";
import { withMongoTransaction, inSession, createInSession } from "../utils/withMongoTransaction.js";
import { createAuditLogInSession } from "../utils/auditLog.js";
import { getFlagSettingsError } from "../utils/featureFlagValues.js";
import { isRestorableFlagSnapshot } from "../utils/auditSnapshotPolicy.js";
import { getVersionPageOffset } from "../utils/versionPagination.js";
import { resolveProjectRole } from "../utils/projectRole.js";


const getFlagByKey = (projectId, key, environment) => {
  return FeatureFlag.findOne({ projectId, key, environment }).lean();
};

const getLastRolloutIncreaseAt = async (flag, projectId, session, cooldownMs) => {
  if (flag.lastRolloutIncreaseAt) return flag.lastRolloutIncreaseAt;
  if (cooldownMs === 0) return null;

  // Compatibility fallback for legacy flags. Restrict the scan to the exact
  // cooldown window and use the indexed project/flag/time key; a fixed limit
  // could miss an increase after many subsequent emergency decreases.
  const since = new Date(Date.now() - cooldownMs);
  const history = await inSession(AuditLog.find({
    projectId,
    flagId: flag._id,
    action: { $in: ["UPDATE_SETTINGS", "ROLLBACK"] },
    createdAt: { $gte: since },
  }).sort({ createdAt: -1 }).select("before after createdAt").lean(), session);

  const latestIncrease = history.find((entry) => {
    const before = Number(entry.before?.rolloutPercentage);
    const after = Number(entry.after?.rolloutPercentage);
    return Number.isFinite(before) && Number.isFinite(after) && after > before;
  });
  return latestIncrease?.createdAt || null;
};

const recordRolloutIncrease = (flag, previousValue, requestedValue, now = new Date()) => {
  if (requestedValue > previousValue) {
    flag.lastRolloutIncreaseAt = now;
    flag.lastRolloutIncreaseFrom = previousValue;
    flag.lastRolloutIncreaseTo = requestedValue;
  }
};

export const evaluateFeatureFlag = async ({ projectId, key, environment, userId, userAttributes = {} }) => {
  if (!projectId) throw new ApiError(401, "A project-scoped client key is required for evaluation");
  if (typeof key !== "string") throw new ApiError(400, "A valid flag key is required");
  const normalizedKey = normalizeFlagKey(key);
  if (!isValidFlagKey(normalizedKey)) throw new ApiError(400, "A valid flag key is required");

  const selectedEnvironment = environment || "prod";
  if (!['dev', 'prod'].includes(selectedEnvironment)) {
    throw new ApiError(400, "Environment must be dev or prod");
  }

  const flag = await getFlagByKey(projectId, normalizedKey, selectedEnvironment);

  if (!flag) throw new ApiError(404, "Feature flag not found in this project and environment");
  return evaluateFlagDocument(flag, { key: normalizedKey, environment: selectedEnvironment, userId, userAttributes });
};

const FLAG_VERSION_ACTIONS = [
  "CREATE_FLAG",
  "UPDATE_SETTINGS",
  "UPDATE_TARGETING",
  "TOGGLE_FLAG",
  "COPY_TO_ENVIRONMENT",
  "ROLLBACK",
];

export const getFeatureFlagVersions = async (flagId, projectId, { page = 1, limit = 10 } = {}) => {
  const safePage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const safeLimit = Number.isSafeInteger(limit) ? Math.min(100, Math.max(1, limit)) : 10;
  const offset = getVersionPageOffset(safePage, safeLimit);
  const flag = await FeatureFlag.findOne({ _id: flagId, projectId }).select("_id environment").lean();

  if (!flag) {
    throw new ApiError(404, "Feature flag not found");
  }

  const rows = await AuditLog.find({
    flagId,
    projectId,
    action: { $in: FLAG_VERSION_ACTIONS },
  })
    .populate({ path: "actorId", select: "name email" })
    .sort({ createdAt: -1, _id: -1 })
    .skip(offset)
    .limit(safeLimit + 1)
    .lean();

  const hasMore = rows.length > safeLimit;
  const pageRows = hasMore ? rows.slice(0, safeLimit) : rows;
  const items = pageRows.map((log) => ({
    versionId: String(log._id),
    action: log.action,
    changedBy: log.changedBy,
    actor: log.actorId ? {
      id: String(log.actorId._id),
      name: log.actorId.name,
      email: log.actorId.email,
    } : null,
    actorRole: log.actorRole || "unknown",
    requestId: log.requestId || null,
    createdAt: log.createdAt,
    snapshot: log.after,
    restorable: isRestorableFlagSnapshot(log.after, flag.environment),
  }));

  return {
    items,
    hasMore,
    nextPage: hasMore ? safePage + 1 : null,
  };
};

export const rollbackFeatureFlag = async (flagId, versionId, projectId, changedBy = "system", actorRole = "system", requestId = null) => {
  const result = await withMongoTransaction(async (session) => {
    const flag = await inSession(FeatureFlag.findOne({ _id: flagId, projectId }), session);
    if (!flag) throw new ApiError(404, "Feature flag not found");

    const versionLog = await inSession(AuditLog.findOne({
      _id: versionId,
      flagId,
      projectId,
      action: { $in: FLAG_VERSION_ACTIONS },
    }), session);
    if (!versionLog) throw new ApiError(404, "Version not found");
    const beforeState = flag.toObject();
    const snapshot = versionLog.after;
    if (!isRestorableFlagSnapshot(snapshot, flag.environment)) {
      throw new ApiError(400, "This historical entry does not contain a complete snapshot for this environment");
    }

    if (flag.environment === "prod") {
      const requestedRollout = Number(snapshot.rolloutPercentage ?? 0);
      const currentRollout = Number(flag.rolloutPercentage ?? 0);
      if (requestedRollout > currentRollout) {
        const { maxStep, cooldownMs } = getProductionRolloutPolicyConfig();
        const lastIncreaseAt = await getLastRolloutIncreaseAt(flag, projectId, session, cooldownMs);
        const violation = getProductionRolloutViolation({
          current: currentRollout, requested: requestedRollout,
          lastIncreaseAt, maxStep, cooldownMs,
        });
        if (violation) throw new ApiError(429, `Production rollback would violate staged rollout policy: ${violation}`);
      }
      if (snapshot.enabled === true && !flag.enabled && requestedRollout > 25) {
        throw new ApiError(400, "Cannot enable a Production flag above 25% during rollback; use staged rollout");
      }
    }

    flag.name = snapshot.name;
    flag.key = snapshot.key;
    flag.description = snapshot.description ?? "";
    flag.type = snapshot.type;
    flag.enabled = snapshot.enabled;
    flag.value = snapshot.value;
    flag.defaultValue = snapshot.defaultValue;
    flag.targeting = snapshot.targeting;
    flag.rolloutPercentage = snapshot.rolloutPercentage;
    flag.environment = snapshot.environment;
    recordRolloutIncrease(flag, Number(beforeState.rolloutPercentage ?? 0), Number(snapshot.rolloutPercentage ?? 0));
    await flag.save(session ? { session } : undefined);
    await createAuditLogInSession({
      projectId, flagId, action: "ROLLBACK", changedBy, actorId: changedBy === "system" ? null : changedBy, actorRole, requestId, before: beforeState, after: flag.toObject(),
    }, session);
    return flag;
  });

  return result;
};

export const updateFeatureFlagSettings = async (flagId, updates, role = "system", changedBy = "system", projectId, { session: parentSession = null, requestId = null } = {}) => {
  const apply = async (session) => {
    const flag = await inSession(FeatureFlag.findOne({ _id: flagId, projectId }), session);
    if (!flag) throw new ApiError(404, "Feature flag not found");

    const settingsError = getFlagSettingsError(flag.type, updates);
    if (settingsError) throw new ApiError(400, settingsError);

    const { name, enabled, rolloutPercentage, description, value, defaultValue, environment } = updates;
    if (role === "developer" && flag.environment === "prod") {
      throw new ApiError(403, "Developers cannot directly change Production settings; submit an approval request");
    }
    if (role === "developer" && environment !== undefined) {
      throw new ApiError(403, "Developers cannot move flags between environments");
    }
    if (environment !== undefined && environment !== flag.environment) {
      throw new ApiError(400, "Environment is fixed when a flag is created. Create a corresponding flag in the other environment instead.");
    }
    if (flag.environment === "prod" && enabled === true && flag.enabled === false) {
      const effectiveRollout = rolloutPercentage ?? flag.rolloutPercentage ?? 0;
      if (effectiveRollout > 25) throw new ApiError(400, "Enable a Production flag only after staged rollout has reached 25% or less");
    }

    if (flag.environment === "prod" && rolloutPercentage !== undefined && rolloutPercentage > Number(flag.rolloutPercentage ?? 0)) {
      const { maxStep, cooldownMs } = getProductionRolloutPolicyConfig();
      const lastIncreaseAt = await getLastRolloutIncreaseAt(flag, projectId, session, cooldownMs);
      const violation = getProductionRolloutViolation({
        current: flag.rolloutPercentage ?? 0,
        requested: rolloutPercentage,
        lastIncreaseAt,
        maxStep,
        cooldownMs,
      });
      if (violation) throw new ApiError(429, violation);
    }

    const beforeState = flag.toObject();
    if (enabled !== undefined) flag.enabled = enabled;
    if (rolloutPercentage !== undefined) {
      const previousRollout = Number(flag.rolloutPercentage ?? 0);
      flag.rolloutPercentage = rolloutPercentage;
      if (flag.environment === "prod") recordRolloutIncrease(flag, previousRollout, rolloutPercentage);
    }
    if (name !== undefined) flag.name = name.trim();
    if (description !== undefined) flag.description = description;
    if (value !== undefined) flag.value = value;
    if (defaultValue !== undefined) flag.defaultValue = defaultValue;
    await flag.save(session ? { session } : undefined);
    await createAuditLogInSession({
      projectId,
      flagId: flag._id,
      action: "UPDATE_SETTINGS",
      changedBy,
      actorId: changedBy === "system" ? null : changedBy,
      actorRole: changedBy === "system" ? "system" : role,
      requestId,
      before: beforeState,
      after: flag.toObject(),
    }, session);
    return flag;
  };

  return parentSession
    ? await apply(parentSession)
    : await withMongoTransaction(apply);
};



export const createDevBooleanFlag = async({projectId,userId,projectRole,requestId,payload}) => {
     
  if(!["owner","admin","developer"].includes(projectRole)){
    throw new ApiError(403, "You cannot create feature flags.");
  }

  const name = typeof payload.name==="string" ? payload.name.trim():"";
  const key = typeof payload.key==="string" ? normalizeFlagKey(payload.key):"";
  const description = typeof payload.description==="string" ? payload.description.trim():"";

    if(!name || name.length>80){
        throw new ApiError(400, "Invalid feature flag name.");
    }

    if(!key || !isValidFlagKey(key)){
        throw new ApiError(400, "Invalid feature flag key.");
    }

    if(description.length > 500){
        throw new ApiError(400, "Description is too long.");
    }

    const existingFlag = await FeatureFlag.findOne({
      projectId,
      key,
      environment:"dev"
    })

    if(existingFlag){
      throw new ApiError(409,"Feature flag already exists in development")
    }

    const flag = await FeatureFlag.create({
      projectId,
      name,
      key,
      description,
      type: "boolean",
      environment: "dev",
      enabled: false,
      rolloutPercentage: 0,
      value: false,
      defaultValue: false
    })

    await AuditLog.create({
        projectId,
        flagId: flag._id,
        entityType: "feature_flag",
        entityId: flag._id,
        action: "CREATE_FLAG",
        changedBy: String(userId),
        actorId: userId,
        actorType: "user",
        actorRole: projectRole,
        requestId,
        before: null,
        after: flag.toObject()
    });
    return flag;
}
