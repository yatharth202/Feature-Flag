export const FLAG_TYPES = ["boolean", "string", "number", "json"];

export const valueMatchesType = (type, value) => {
  if (type === "boolean") return typeof value === "boolean";
  if (type === "string") return typeof value === "string";
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "json") return value !== null && typeof value === "object";
  return false;
};

export const defaultValueForType = (type) => {
  if (type === "string") return "";
  if (type === "number") return 0;
  if (type === "json") return {};
  return false;
};

export const enabledValueForType = (type) => {
  if (type === "string") return "enabled";
  if (type === "number") return 1;
  if (type === "json") return { enabled: true };
  return true;
};

export const valueIsTooLarge = (value) => {
  return Buffer.byteLength(JSON.stringify(value)) > 64 * 1024;
};

// Shared validation for direct settings updates and Production approval requests.
export const getFlagSettingsError = (type, updates) => {
  if (!updates || typeof updates !== "object" || Array.isArray(updates)) {
    return "Settings payload must be an object";
  }

  const allowedFields = ["name", "enabled", "rolloutPercentage", "description", "value", "defaultValue", "environment"];
  const fields = Object.keys(updates);

  if (!fields.length) return "Settings request is empty";

  const unknownField = fields.find((field) => !allowedFields.includes(field));
  if (unknownField) return `Unsupported settings field: ${unknownField}`;

  if (updates.name !== undefined && (typeof updates.name !== "string" || !updates.name.trim() || updates.name.trim().length > 80)) {
    return "name must be a non-empty string of at most 80 characters";
  }
  if (updates.enabled !== undefined && typeof updates.enabled !== "boolean") {
    return "enabled must be a boolean";
  }
  if (updates.rolloutPercentage !== undefined && (
    typeof updates.rolloutPercentage !== "number" ||
    !Number.isFinite(updates.rolloutPercentage) ||
    updates.rolloutPercentage < 0 ||
    updates.rolloutPercentage > 100
  )) {
    return "rolloutPercentage must be a number between 0 and 100";
  }
  if (updates.description !== undefined && (typeof updates.description !== "string" || updates.description.length > 500)) {
    return "description must be a string of at most 500 characters";
  }
  if (updates.environment !== undefined && !["dev", "prod"].includes(updates.environment)) {
    return "environment must be dev or prod";
  }

  for (const field of ["value", "defaultValue"]) {
    if (updates[field] === undefined) continue;
    if (!valueMatchesType(type, updates[field])) {
      return `${field} must match the ${type} flag type`;
    }
    if (valueIsTooLarge(updates[field])) {
      return `${field} must not exceed 64 KB`;
    }
  }

  return null;
};
