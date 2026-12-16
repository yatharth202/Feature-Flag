import { getUserRolloutBucket } from "../utils/hash.util.js";
import { getTargetingError } from "../utils/featureFlagTargeting.js";

const UNSAFE_KEYS = ["__proto__", "prototype", "constructor"];
const MAX_ATTRIBUTE_SIZE = 16 * 1024;
const MAX_ATTRIBUTE_DEPTH = 8;
const MAX_ATTRIBUTE_NODES = 500;

const isPlainObject = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const validateAttributeValue = (value, depth = 0, count = { total: 0 }) => {
  count.total += 1;
  if (count.total > MAX_ATTRIBUTE_NODES) return "attributes contain too many values";
  if (depth > MAX_ATTRIBUTE_DEPTH) return "attributes are nested too deeply";
  if (value === null || typeof value === "string" || typeof value === "boolean") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? null : "attributes must contain finite numbers";
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const error = validateAttributeValue(item, depth + 1, count);
      if (error) return error;
    }
    return null;
  }
  if (!isPlainObject(value)) return "attributes must contain only JSON values";

  for (const [key, item] of Object.entries(value)) {
    if (UNSAFE_KEYS.includes(key)) return "attributes contain an unsafe object key";
    const error = validateAttributeValue(item, depth + 1, count);
    if (error) return error;
  }
  return null;
};

export const validateUserId = (userId) => {
  if (userId === undefined || userId === null) return null;
  if (
    typeof userId !== "string" ||
    !userId.trim() ||
    userId.trim().length > 200 ||
    /[\u0000-\u001f\u007f]/.test(userId)
  ) {
    return "userId must be a non-empty string of at most 200 printable characters";
  }
  return null;
};

export const validateUserAttributes = (attributes) => {
  if (!isPlainObject(attributes)) return "attributes must be a plain object";

  const error = validateAttributeValue(attributes);
  if (error) return error;

  let serialized;
  try {
    serialized = JSON.stringify(attributes);
  } catch {
    return "attributes must be valid JSON";
  }
  const size = Buffer.byteLength(serialized, "utf8");
  if (size > MAX_ATTRIBUTE_SIZE) return "attributes must not exceed 16 KB";
  return null;
};

const getAttributeValue = (attributes, field) => {
  if (typeof field !== "string" || !field.trim()) return undefined;
  const parts = field.trim().split(".");
  let value = attributes;

  for (const part of parts) {
    if (UNSAFE_KEYS.includes(part) || value === null || typeof value !== "object") {
      return undefined;
    }
    if (!Object.prototype.hasOwnProperty.call(value, part)) return undefined;
    value = value[part];
  }

  return value;
};

const matchesRules = (rules, attributes) => {
  return rules.every((rule) => {
    const actualValue = getAttributeValue(attributes, rule.field);
    if (!["string", "number", "boolean"].includes(typeof actualValue)) return false;
    if (typeof actualValue === "number" && !Number.isFinite(actualValue)) return false;

    return String(actualValue) === rule.value;
  });
};

const controlDecision = (value, reason) => ({
  enabled: false,
  value,
  variant: "control",
  reason,
});

export const evaluateFlagDocument = (flag, {
  key = flag?.key,
  environment = "prod",
  userId,
  userAttributes = {},
} = {}) => {
  const fallback = flag?.defaultValue ?? false;

  if (!flag) return controlDecision(false, "FLAG_NOT_FOUND");
  if (flag.environment !== environment) return controlDecision(fallback, "ENV_MISMATCH");
  if (flag.enabled !== true) return controlDecision(fallback, "FLAG_DISABLED");

  // The public API validates SDK attributes before calling this evaluator.
  const stableUserId = typeof userId === "string" && userId.trim() ? userId.trim() : null;
  // Old flags without targeting are treated as having no targeting rules.
  const targeting = flag.targeting === undefined
  ? { explicit: { userIds: [], roles: [] }, rules: [] }
  : flag.targeting;


const cleanTargeting = targeting && typeof targeting === "object" && !Array.isArray(targeting)
  ? {
      ...targeting,
      ...(Array.isArray(targeting.rules) ? {
        rules: targeting.rules.map((rule) => {
          if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
            return rule;
          }

          const { _id, ...fields } = rule;
          return fields;
        }),
      } : {}),
    }
  : targeting;

  if (getTargetingError(cleanTargeting)) {
    return controlDecision(fallback, "INVALID_TARGETING_CONFIGURATION");
  }

  const explicit = cleanTargeting.explicit || {};
  const userIds = explicit.userIds || [];
  const roles = explicit.roles || [];

  if (stableUserId && userIds.includes(stableUserId)) {
    return { enabled: true, value: flag.value, variant: "targeted_user", reason: "TARGETED_USER" };
  }

  if (typeof userAttributes?.role === "string" && roles.includes(userAttributes.role)) {
    return { enabled: true, value: flag.value, variant: "targeted_role", reason: "TARGETED_ROLE" };
  }

  const rules = cleanTargeting.rules || [];
  const hasAttributeRules = rules.length > 0;
  if (hasAttributeRules && !matchesRules(rules, userAttributes)) {
    return controlDecision(fallback, "RULE_MISS");
  }

  const rollout = flag.rolloutPercentage ?? 0;
  if (typeof rollout !== "number" || !Number.isFinite(rollout) || rollout < 0 || rollout > 100) {
    return controlDecision(fallback, "INVALID_ROLLOUT_CONFIGURATION");
  }
  if (rollout === 0) return controlDecision(fallback, "ROLLOUT_ZERO");
  if (!stableUserId) return controlDecision(fallback, "USER_ID_REQUIRED");

  const bucket = getUserRolloutBucket(stableUserId, key);
  if (bucket >= rollout) return controlDecision(fallback, "ROLLOUT_MISS");

  return {
    enabled: true,
    value: flag.value,
    variant: hasAttributeRules ? "rule_match" : "rollout",
    reason: "ROLLOUT_MATCH",
  };
};
