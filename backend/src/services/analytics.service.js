
import { Analytics } from "../models/analytics.model.js";
import { AuditLog } from "../models/auditLog.model.js";
import { FeatureFlag } from "../models/featureFlag.model.js";


export const getFlagAnalytics = async (
  projectId,
  flagKey,
  environment,
  startDate
) => {
  const filter = {
    projectId,
    flagKey,
    environment,
    deduplicatedAt: null,
    createdAt: { $gte: startDate }
  };

  const evaluations = await Analytics.countDocuments({
    ...filter,
    event: "evaluation"
  });

  const exposures = await Analytics.countDocuments({
    ...filter,
    event: "exposure"
  });

  const usage = await Analytics.countDocuments({
    ...filter,
    event: "usage"
  });

  const conversions = await Analytics.countDocuments({
    ...filter,
    event: "conversion"
  });

  const uniqueUsers = await Analytics.distinct("userId", filter);

  return {
    flagKey,
    environment,
    evaluations,
    exposures,
    usage,
    conversions,
    uniqueUsers: uniqueUsers.length
  };
};


export const getFlagPerformance = async (
  projectId,
  flagKey,
  environment,
  startDate
) => {
  const filter = {
    projectId,
    flagKey,
    environment,
    deduplicatedAt: null,
    createdAt: { $gte: startDate }
  };

  const exposures = await Analytics.find({
    ...filter,
    event: "exposure"
  }).select("userId variant").lean();

  const usageEvents = await Analytics.find({
    ...filter,
    event: "usage"
  }).select("userId").lean();

  const conversionEvents = await Analytics.find({
    ...filter,
    event: "conversion"
  }).select("userId").lean();

  const variants = {};
  const exposureByUser = new Map();

  // Create variant groups and map each exposed user
  for (const exposure of exposures) {
    const variant = exposure.variant || "control";

    if (!variants[variant]) {
      variants[variant] = {
        variant,
        exposedUsers: new Set(),
        activeUsers: new Set(),
        convertedUsers: new Set(),
        usageEvents: 0,
        conversionEvents: 0
      };
    }

    variants[variant].exposedUsers.add(exposure.userId);
    exposureByUser.set(exposure.userId, variant);
  }

  // Attribute usage to the exposure variant
  for (const usage of usageEvents) {
    const variant = exposureByUser.get(usage.userId);

    if (variant) {
      variants[variant].activeUsers.add(usage.userId);
      variants[variant].usageEvents++;
    }
  }

  // Attribute conversions to the exposure variant
  for (const conversion of conversionEvents) {
    const variant = exposureByUser.get(conversion.userId);

    if (variant) {
      variants[variant].convertedUsers.add(conversion.userId);
      variants[variant].conversionEvents++;
    }
  }

  return Object.values(variants).map((item) => {
    const exposed = item.exposedUsers.size;

    return {
      variant: item.variant,
      exposedUsers: exposed,
      activeUsers: item.activeUsers.size,
      convertedUsers: item.convertedUsers.size,
      usageEvents: item.usageEvents,
      conversionEvents: item.conversionEvents,

      usageRate: exposed > 0
        ? Number((item.activeUsers.size / exposed * 100).toFixed(2))
        : 0,

      conversionRate: exposed > 0
        ? Number((item.convertedUsers.size / exposed * 100).toFixed(2))
        : 0
    };
  });
};


export const getFlagAnomalies = async (
  projectId,
  flagKey,
  environment
) => {
  const now = new Date();

  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

  const currentStart = new Date(now.getTime() - SEVEN_DAYS);
  const previousStart = new Date(now.getTime() - 2 * SEVEN_DAYS);

  const events = await Analytics.find({
    projectId,
    flagKey,
    environment,
    deduplicatedAt: null,
    createdAt: {
      $gte: previousStart,
      $lt: now
    },
    event: {
      $in: ["exposure", "usage", "conversion"]
    }
  })
    .select("userId variant event createdAt")
    .lean();

  // Separate events into current and previous periods
  const currentEvents = [];
  const previousEvents = [];

  for (const event of events) {
    if (event.createdAt >= currentStart) {
      currentEvents.push(event);
    } else {
      previousEvents.push(event);
    }
  }

  // Calculate metrics for one period
  function calculateMetrics(periodEvents) {
    const exposures = new Map();

    let usageEvents = 0;
    let conversionEvents = 0;

    const activeUsers = new Set();
    const convertedUsers = new Set();

    // Record exposed users and their variants
    for (const event of periodEvents) {
      if (event.event === "exposure") {
        exposures.set(
          event.userId,
          event.variant || "control"
        );
      }
    }

    // Count usage and conversion events
    for (const event of periodEvents) {
      if (!exposures.has(event.userId)) {
        continue;
      }

      if (event.event === "usage") {
        usageEvents++;
        activeUsers.add(event.userId);
      }

      if (event.event === "conversion") {
        conversionEvents++;
        convertedUsers.add(event.userId);
      }
    }

    const exposedUsers = exposures.size;

    const usageRate = exposedUsers > 0
      ? Number((activeUsers.size / exposedUsers * 100).toFixed(2))
      : 0;

    const conversionRate = exposedUsers > 0
      ? Number((convertedUsers.size / exposedUsers * 100).toFixed(2))
      : 0;

    return {
      exposedUsers,
      activeUsers: activeUsers.size,
      convertedUsers: convertedUsers.size,
      usageEvents,
      conversionEvents,
      usageRate,
      conversionRate
    };
  }

  const current = calculateMetrics(currentEvents);
  const previous = calculateMetrics(previousEvents);

  const anomalies = [];

  // Minimum sample size before evaluating rate changes
  const MINIMUM_SAMPLE_SIZE = 20;

  if (
    current.exposedUsers < MINIMUM_SAMPLE_SIZE ||
    previous.exposedUsers < MINIMUM_SAMPLE_SIZE
  ) {
    anomalies.push({
      type: "LOW_SAMPLE_SIZE",
      severity: "warning",
      message: "Not enough exposed users to reliably detect performance changes.",
      currentExposedUsers: current.exposedUsers,
      previousExposedUsers: previous.exposedUsers,
      minimumRequired: MINIMUM_SAMPLE_SIZE
    });
  } else {

    // Detect conversion rate drops
    if (
      previous.conversionRate > 0 &&
      current.conversionRate <= previous.conversionRate * 0.7
    ) {
      anomalies.push({
        type: "CONVERSION_RATE_DROP",
        severity: "high",
        message: "Conversion rate dropped by at least 30% compared with the previous period.",
        previousRate: previous.conversionRate,
        currentRate: current.conversionRate,
        dropPercentage: Number(
          (
            (previous.conversionRate - current.conversionRate) /
            previous.conversionRate * 100
          ).toFixed(2)
        )
      });
    }

    // Detect usage rate drops
    if (
      previous.usageRate > 0 &&
      current.usageRate <= previous.usageRate * 0.7
    ) {
      anomalies.push({
        type: "USAGE_RATE_DROP",
        severity: "medium",
        message: "Usage rate dropped by at least 30% compared with the previous period.",
        previousRate: previous.usageRate,
        currentRate: current.usageRate,
        dropPercentage: Number(
          (
            (previous.usageRate - current.usageRate) /
            previous.usageRate * 100
          ).toFixed(2)
        )
      });
    }
  }

  // Detect unusual exposure increases
  if (
    previous.exposedUsers > 0 &&
    current.exposedUsers >= Math.max(
      20,
      previous.exposedUsers * 2
    )
  ) {
    anomalies.push({
      type: "EXPOSURE_SPIKE",
      severity: "medium",
      message: "Exposure count increased to at least twice the previous period.",
      previousExposures: previous.exposedUsers,
      currentExposures: current.exposedUsers
    });
  }

  return {
    flagKey,
    environment,
    comparison: "last 7 days vs previous 7 days",
    currentPeriod: {
      startDate: currentStart,
      endDate: now,
      ...current
    },
    previousPeriod: {
      startDate: previousStart,
      endDate: currentStart,
      ...previous
    },
    anomalies,
    anomalyCount: anomalies.length,
    status: anomalies.some(item => item.severity === "high")
      ? "critical"
      : anomalies.length > 0
        ? "warning"
        : "healthy"
  };
};

export const investigateFlagRelease = async (
  projectId,
  flagKey,
  environment
) => {
  // Find the requested flag inside the active project
  const flag = await FeatureFlag.findOne({
    projectId,
    key: flagKey,
    environment
  }).select("_id name key environment").lean();

  if (!flag) {
    throw new Error("Feature flag not found");
  }

  // Investigate the last 14 days of audit activity
  const now = new Date();
  const fourteenDays = 14 * 24 * 60 * 60 * 1000;
  const investigationStart = new Date(now.getTime() - fourteenDays);

  const auditLogs = await AuditLog.find({
    projectId,
    flagId: flag._id,
    createdAt: { $gte: investigationStart },
    action: {
      $in: [
        "CREATE_FLAG",
        "UPDATE_SETTINGS",
        "UPDATE_TARGETING",
        "TOGGLE_FLAG",
        "ROLLBACK",
        "COPY_TO_ENVIRONMENT"
      ]
    }
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(50)
    .lean();

  // Get actual performance anomalies
  const anomalyReport = await getFlagAnomalies(
    projectId,
    flagKey,
    environment
  );

  // Prepare a readable summary of each configuration change
  const changes = auditLogs.map((log) => {
    const before = log.before || {};
    const after = log.after || {};

    const rolloutChanged =
      before.rolloutPercentage !== after.rolloutPercentage;

    const enabledChanged =
      before.enabled !== after.enabled;

    const targetingChanged =
      JSON.stringify(before.targeting || {}) !==
      JSON.stringify(after.targeting || {});

    const changedSettings = [];

    if (rolloutChanged) {
      changedSettings.push({
        setting: "rolloutPercentage",
        before: before.rolloutPercentage ?? null,
        after: after.rolloutPercentage ?? null
      });
    }

    if (enabledChanged) {
      changedSettings.push({
        setting: "enabled",
        before: before.enabled ?? null,
        after: after.enabled ?? null
      });
    }

    if (targetingChanged) {
      changedSettings.push({
        setting: "targeting",
        before: before.targeting ?? null,
        after: after.targeting ?? null
      });
    }

    if (before.value !== undefined || after.value !== undefined) {
      if (
        JSON.stringify(before.value) !==
        JSON.stringify(after.value)
      ) {
        changedSettings.push({
          setting: "value",
          before: before.value ?? null,
          after: after.value ?? null
        });
      }
    }

    return {
      action: log.action,
      changedBy: log.changedBy,
      actorRole: log.actorRole,
      requestId: log.requestId,
      changedAt: log.createdAt,
      changedSettings
    };
  });

  // Identify changes that happened during the current performance period
  const currentPeriodStart = new Date(
    anomalyReport.currentPeriod.startDate
  );

  const currentPeriodChanges = changes.filter((change) => {
    return new Date(change.changedAt) >= currentPeriodStart;
  });

  const previousPeriodChanges = changes.filter((change) => {
    return (
      new Date(change.changedAt) < currentPeriodStart &&
      new Date(change.changedAt) >= investigationStart
    );
  });

  // Do not claim causation from timing alone
  let investigationSummary;

  if (anomalyReport.anomalyCount === 0) {
    investigationSummary =
      "No performance anomalies were detected in the current comparison. Configuration changes are shown for investigation.";
  } else if (currentPeriodChanges.length > 0) {
    investigationSummary =
      "Configuration changes occurred during the current performance period. These changes may be relevant to the detected anomalies, but timing alone does not prove causation.";
  } else {
    investigationSummary =
      "Performance anomalies were detected, but no recorded flag configuration changes were found during the current performance period.";
  }

  return {
    flag: {
      name: flag.name,
      key: flag.key,
      environment: flag.environment
    },

    investigationPeriod: {
      startDate: investigationStart,
      endDate: now,
      duration: "14 days"
    },

    performance: anomalyReport,

    auditSummary: {
      totalChanges: changes.length,
      currentPeriodChanges: currentPeriodChanges.length,
      previousPeriodChanges: previousPeriodChanges.length
    },

    currentPeriodChanges,
    previousPeriodChanges,

    investigationSummary
  };
};


export const getFlagRecommendations = async (
  projectId,
  environment = null,
  flagKey = null
) => {
  const filter = { projectId };

  if (environment) {
    filter.environment = environment;
  }

  if (flagKey) {
    filter.key = flagKey;
  }

  const flags = await FeatureFlag.find(filter)
    .select("name key environment enabled rolloutPercentage")
    .limit(50)
    .lean();

  const recommendations = [];

  for (const flag of flags) {
    const report = await getFlagAnomalies(
      projectId,
      flag.key,
      flag.environment
    );

    for (const anomaly of report.anomalies) {
      let recommendation = null;

      if (anomaly.type === "CONVERSION_RATE_DROP") {
        recommendation = {
          type: "INVESTIGATE_CONVERSION_DROP",
          severity: "high",
          title: "Investigate conversion rate decline",
          summary: anomaly.message,
          suggestedAction:
            "Review recent targeting changes, rollout settings and variant performance before changing the rollout.",
          evidence: {
            previousRate: anomaly.previousRate,
            currentRate: anomaly.currentRate,
            dropPercentage: anomaly.dropPercentage
          }
        };
      }

      else if (anomaly.type === "USAGE_RATE_DROP") {
        recommendation = {
          type: "INVESTIGATE_USAGE_DROP",
          severity: "medium",
          title: "Investigate usage rate decline",
          summary: anomaly.message,
          suggestedAction:
            "Compare variant usage and inspect recent feature configuration changes.",
          evidence: {
            previousRate: anomaly.previousRate,
            currentRate: anomaly.currentRate,
            dropPercentage: anomaly.dropPercentage
          }
        };
      }

      else if (anomaly.type === "EXPOSURE_SPIKE") {
        recommendation = {
          type: "REVIEW_EXPOSURE_SPIKE",
          severity: "medium",
          title: "Review unusual exposure increase",
          summary: anomaly.message,
          suggestedAction:
            "Check recent rollout changes and verify that the increased exposure matches your release plan.",
          evidence: {
            previousExposures: anomaly.previousExposures,
            currentExposures: anomaly.currentExposures
          }
        };
      }

else if (anomaly.type === "LOW_SAMPLE_SIZE") {
    if (!flag.enabled || flag.rolloutPercentage === 0) {
        recommendation = {
            type: "NO_EXPOSURE_EXPECTED",
            severity: "info",
            title: "No exposure expected",
            summary:
                "This flag is disabled or has 0% rollout, so insufficient exposure is expected.",
            suggestedAction:
                "No action is needed if this configuration is intentional. If you expect traffic, review the flag's intended release configuration through the normal approval workflow.",
            evidence: {
                enabled: flag.enabled,
                rolloutPercentage: flag.rolloutPercentage,
                currentExposedUsers: anomaly.currentExposedUsers,
                previousExposedUsers: anomaly.previousExposedUsers
            }
        };
    } else {
        recommendation = {
            type: "COLLECT_MORE_DATA",
            severity: "warning",
            title: "Collect more performance data",
            summary: anomaly.message,
            suggestedAction:
                "Collect more exposed-user data before making decisions based on usage or conversion rate changes.",
            evidence: {
                currentExposedUsers: anomaly.currentExposedUsers,
                previousExposedUsers: anomaly.previousExposedUsers,
                minimumRequired: anomaly.minimumRequired
            }
        };
    }
}

      if (recommendation) {
        recommendations.push({
          id: `${flag.key}-${flag.environment}-${recommendation.type}`,
          flag: {
            name: flag.name,
            key: flag.key,
            environment: flag.environment,
            enabled: flag.enabled,
            rolloutPercentage: flag.rolloutPercentage
          },
          ...recommendation
        });
      }
    }
  }

const severityOrder = {
    high: 1,
    medium: 2,
    warning: 3,
    info: 4
};

  recommendations.sort(
    (a, b) =>
      severityOrder[a.severity] - severityOrder[b.severity]
  );

  return {
    generatedAt: new Date(),
    totalFlagsAnalyzed: flags.length,
    recommendationCount: recommendations.length,
    recommendations,
    summary: recommendations.length > 0
      ? `Generated ${recommendations.length} recommendations from ${flags.length} analyzed feature flags.`
      : `No actionable anomalies detected across ${flags.length} analyzed feature flags.`
  };
};
