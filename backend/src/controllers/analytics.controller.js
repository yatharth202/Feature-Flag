
import { Analytics } from "../models/analytics.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { FeatureFlag } from "../models/featureFlag.model.js";

import {
  getFlagAnalytics,
  getFlagPerformance,
  getFlagAnomalies,
  investigateFlagRelease
} from "../services/analytics.service.js";


const allowedEvents = ["exposure", "conversion", "evaluation", "usage"];

const allowedVariants = [
  "control",
  "rollout",
  "targeted_user",
  "targeted_role",
  "rule_match",
  "A"
];


const validateEvent = (body, environment) => {
  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "Invalid client-key environment");
  }

  const userId = typeof body.userId === "string" ? body.userId.trim() : "";
  const eventId = typeof body.eventId === "string" ? body.eventId.trim() : "";
  const flagKey = typeof body.flagKey === "string"
    ? body.flagKey.trim().toLowerCase()
    : "";

  const event = body.event || "exposure";
  const variant = body.variant || "control";
  const metadata = body.metadata || {};

  if (!userId || userId.length > 200 || /[\u0000-\u001f\u007f]/.test(userId)) {
    throw new ApiError(400, "A valid userId is required");
  }

  if (["anonymous", "anon"].includes(userId.toLowerCase())) {
    throw new ApiError(400, "Use a distinct stable userId");
  }

  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(eventId)) {
    throw new ApiError(400, "A valid eventId is required");
  }

  if (!/^[a-z0-9][a-z0-9_.-]{0,99}$/.test(flagKey)) {
    throw new ApiError(400, "A valid flagKey is required");
  }

  if (!allowedEvents.includes(event)) {
    throw new ApiError(400, "Unsupported analytics event");
  }

  if (!allowedVariants.includes(variant)) {
    throw new ApiError(400, "Invalid variant");
  }

  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new ApiError(400, "Metadata must be an object");
  }

  if (Buffer.byteLength(JSON.stringify(metadata), "utf8") > 4096) {
    throw new ApiError(400, "Metadata must not exceed 4 KB");
  }

  return {
    userId,
    eventId,
    flagKey,
    event,
    variant,
    metadata,
    environment
  };
};

// Check whether a repeated event ID contains the same event data
const isSameEvent = (existing, event) => {
  return (
    existing.userId === event.userId &&
    existing.flagKey === event.flagKey &&
    existing.environment === event.environment &&
    existing.event === event.event &&
    (event.event !== "exposure" || existing.variant === event.variant) &&
    JSON.stringify(existing.metadata || {}) === JSON.stringify(event.metadata || {})
  );
};

const duplicateResponse = (res, eventId) => {
  return res.status(200).json(
    new ApiResponse(
      200,
      { accepted: true, duplicate: true, eventId },
      "Duplicate event ignored"
    )
  );
};




export const trackEvent = asyncHandler(async (req, res) => {
  const event = validateEvent(req.body || {}, req.sdkEnvironment);
  const projectId = req.project._id;

  const priorEvent = await Analytics.findOne({
    projectId,
    eventId: event.eventId
  }).lean();

  if (priorEvent) {
    if (!isSameEvent(priorEvent, event)) {
      throw new ApiError(409, "Event ID already used with different event data");
    }

    return duplicateResponse(res, event.eventId);
  }

  const flagExists = await FeatureFlag.exists({
    projectId,
    key: event.flagKey,
    environment: event.environment
  });

  if (!flagExists) {
    throw new ApiError(404, "Feature flag not found");
  }

  let attributedVariant = event.variant;

  if (event.event === "conversion") {
    const exposure = await Analytics.findOne({
      projectId,
      flagKey: event.flagKey,
      environment: event.environment,
      userId: event.userId,
      event: "exposure",
      deduplicatedAt: null
    }).select("variant").lean();

    if (!exposure) {
      throw new ApiError(409, "Record an exposure before tracking a conversion");
    }

    attributedVariant = exposure.variant || "control";
  }

  try {
    const log = await Analytics.create({
      projectId,
      userId: event.userId,
      eventId: event.eventId,
      flagKey: event.flagKey,
      environment: event.environment,
      variant: attributedVariant,
      event: event.event,
      metadata: event.metadata
    });

    return res.status(201).json(
      new ApiResponse(
        201,
        { ...log.toObject(), duplicate: false },
        "Event tracked"
      )
    );

  } catch (error) {
    if (error.code !== 11000) throw error;

    const sameIdEvent = await Analytics.findOne({
      projectId,
      eventId: event.eventId
    }).lean();

    if (sameIdEvent) {
      if (!isSameEvent(sameIdEvent, event)) {
        throw new ApiError(409, "Event ID already used with different event data");
      }

      return duplicateResponse(res, event.eventId);
    }

    if (event.event === "exposure") {
      const existingExposure = await Analytics.findOne({
        projectId,
        flagKey: event.flagKey,
        environment: event.environment,
        userId: event.userId,
        event: "exposure",
        deduplicatedAt: null
      }).select("_id").lean();

      if (existingExposure) {
        return duplicateResponse(res, event.eventId);
      }
    }

    throw error;
  }
});


export const getAnalytics = asyncHandler(async (req, res) => {
  const {
    key,
    environment = "dev",
    period = "7d"
  } = req.query;

  if (typeof key !== "string" || !key.trim()) {
    throw new ApiError(400, "Flag key is required");
  }

  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "Invalid environment");
  }

  let days = 7;

  if (period === "24h") days = 1;
  else if (period === "7d") days = 7;
  else if (period === "30d") days = 30;
  else {
    throw new ApiError(400, "Period must be 24h, 7d or 30d");
  }

  const flagKey = key.trim().toLowerCase();

  const flagExists = await FeatureFlag.exists({
    projectId: req.project._id,
    key: flagKey,
    environment
  });

  if (!flagExists) {
    throw new ApiError(404, "Feature flag not found");
  }

  const startDate = new Date();
  startDate.setTime(startDate.getTime() - days * 24 * 60 * 60 * 1000);

  const data = await getFlagAnalytics(
    req.project._id,
    flagKey,
    environment,
    startDate
  );

  return res.status(200).json(
    new ApiResponse(200, data, "Analytics fetched")
  );
});


export const getFlagPerformanceController = asyncHandler(async (req, res) => {
  const {
    key,
    environment = "dev",
    period = "7d"
  } = req.query;

  if (typeof key !== "string" || !key.trim()) {
    throw new ApiError(400, "Flag key is required");
  }

  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "Invalid environment");
  }

  let days = 7;

  if (period === "24h") days = 1;
  else if (period === "7d") days = 7;
  else if (period === "30d") days = 30;
  else {
    throw new ApiError(400, "Invalid period");
  }

  const flagKey = key.trim().toLowerCase();

  const flagExists = await FeatureFlag.exists({
    projectId: req.project._id,
    key: flagKey,
    environment
  });

  if (!flagExists) {
    throw new ApiError(404, "Feature flag not found");
  }

  const startDate = new Date();
  startDate.setTime(startDate.getTime() - days * 24 * 60 * 60 * 1000);

  const data = await getFlagPerformance(
    req.project._id,
    flagKey,
    environment,
    startDate
  );

  return res.status(200).json(
    new ApiResponse(200, data, "Flag performance fetched")
  );
});



export const getFlagAnomaliesController = asyncHandler(async (req, res) => {
  const {
    key,
    environment = "dev"
  } = req.query;

  if (typeof key !== "string" || !key.trim()) {
    throw new ApiError(400, "Flag key is required");
  }

  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "Invalid environment");
  }

  const flagKey = key.trim().toLowerCase();

  const flagExists = await FeatureFlag.exists({
    projectId: req.project._id,
    key: flagKey,
    environment
  });

  if (!flagExists) {
    throw new ApiError(404, "Feature flag not found");
  }

  const data = await getFlagAnomalies(
    req.project._id,
    flagKey,
    environment
  );

  return res.status(200).json(
    new ApiResponse(200, data, "Flag anomalies detected")
  );
});



export const getLogs = asyncHandler(async (req, res) => {
  const environment = req.query.environment || "dev";

  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "Invalid environment");
  }

  const logs = await Analytics.find({
    projectId: req.project._id,
    environment,
    deduplicatedAt: null
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(50)
    .lean();

  return res.status(200).json(
    new ApiResponse(200, logs, "Environment event logs fetched")
  );
});




export const investigateFlagReleaseController = asyncHandler(async (req, res) => {
  const {
    key,
    environment = "dev"
  } = req.query;

  if (typeof key !== "string" || !key.trim()) {
    throw new ApiError(400, "Flag key is required");
  }

  if (!["dev", "prod"].includes(environment)) {
    throw new ApiError(400, "Invalid environment");
  }

  const flagKey = key.trim().toLowerCase();

  const data = await investigateFlagRelease(
    req.project._id,
    flagKey,
    environment
  );

  return res.status(200).json(
    new ApiResponse(200, data, "Release investigation completed")
  );
});
