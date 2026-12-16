import { getFlagSettingsError } from "./featureFlagValues.js";
import { getTargetingError } from "./featureFlagTargeting.js";
import { isValidFlagKey, normalizeFlagKey } from "./featureFlagKey.js";

export const isRestorableFlagSnapshot = (snapshot, environment = null) => {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  if (typeof snapshot.name !== "string" || !snapshot.name.trim()) return false;
  if (typeof snapshot.key !== "string" || !isValidFlagKey(snapshot.key)) return false;
  if (normalizeFlagKey(snapshot.key) !== snapshot.key) return false;
  if (typeof snapshot.enabled !== "boolean") return false;
  if (typeof snapshot.rolloutPercentage !== "number") return false;
  if (snapshot.value === undefined || snapshot.defaultValue === undefined) return false;
  if (!["dev", "prod"].includes(snapshot.environment)) return false;
  if (environment && snapshot.environment !== environment) return false;

  const settingsError = getFlagSettingsError(snapshot.type, {
    name: snapshot.name,
    enabled: snapshot.enabled,
    rolloutPercentage: snapshot.rolloutPercentage,
    description: snapshot.description ?? "",
    value: snapshot.value,
    defaultValue: snapshot.defaultValue,
  });
  if (settingsError) return false;



  const targeting = snapshot.targeting;
  if (!targeting || typeof targeting !== "object" || Array.isArray(targeting)) return false;
  if (!targeting.explicit || typeof targeting.explicit !== "object" || Array.isArray(targeting.explicit)) return false;
  if (!Array.isArray(targeting.explicit.roles) || !Array.isArray(targeting.explicit.userIds)) return false;
  if (!Array.isArray(targeting.rules)) return false;
  return !getTargetingError(targeting);
};

const MAX_SNAPSHOT_BYTES = 16 * 1024;

export const boundAuditSnapshot = (value) => {
  if (value === null || value === undefined) return null;
  const serialized = JSON.stringify(value);
  const byteLength = Buffer.byteLength(serialized || "null");
  if (byteLength <= MAX_SNAPSHOT_BYTES) return value;
  return {
    truncated: true,
    originalBytes: byteLength,
    preview: Buffer.from(serialized, "utf8").subarray(0, MAX_SNAPSHOT_BYTES).toString("utf8"),
  };
};
