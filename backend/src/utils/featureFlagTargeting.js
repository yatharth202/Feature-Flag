const UNSAFE_FIELD_PARTS = ["__proto__", "prototype", "constructor"];

export const getTargetingError = (targeting) => {
  if (!targeting || typeof targeting !== "object" || Array.isArray(targeting)) {
    return "Targeting must be an object";
  }

  if (Object.keys(targeting).some((key) => !["explicit", "rules"].includes(key))) {
    return "targeting supports only explicit targeting and rules";
  }

  const { explicit, rules } = targeting;
  if (explicit === undefined && rules === undefined) {
    return "Provide explicit targeting or targeting rules to update";
  }

  if (explicit !== undefined) {
    if (!explicit || typeof explicit !== "object" || Array.isArray(explicit)) {
      return "explicit targeting must be an object";
    }
    if (Object.keys(explicit).some((key) => !["roles", "userIds"].includes(key))) {
      return "explicit targeting supports only roles and userIds";
    }
    if (explicit.roles !== undefined && !Array.isArray(explicit.roles)) {
      return "Targeting roles must be an array";
    }
    if (explicit.userIds !== undefined && !Array.isArray(explicit.userIds)) {
      return "Targeting userIds must be an array";
    }
    if ((explicit.roles?.length || 0) > 100 || (explicit.userIds?.length || 0) > 1000) {
      return "Targeting supports at most 100 roles and 1,000 user IDs";
    }
    if (explicit.roles?.some((value) => typeof value !== "string" || !value.trim() || value.length > 100)) {
      return "Targeting roles must be non-empty strings of at most 100 characters";
    }
    if (explicit.userIds?.some((value) => typeof value !== "string" || !value.trim() || value.length > 200)) {
      return "Targeting user IDs must be non-empty strings of at most 200 characters";
    }
  }

  if (rules !== undefined) {
    if (!Array.isArray(rules) || rules.length > 100) {
      return "Targeting rules must be an array of at most 100 entries";
    }

    const invalidRule = rules.some((rule) => {
      if (!rule || typeof rule !== "object" || Array.isArray(rule)) return true;
      if (Object.keys(rule).some((key) => !["field", "operator", "value"].includes(key))) return true;
      if (typeof rule.field !== "string" || !rule.field.trim() || rule.field.length > 100) {
        return true;
      }
      const parts = rule.field.trim().split(".");
      if (parts.some((part) => !part || UNSAFE_FIELD_PARTS.includes(part))) return true;
      if ((rule.operator || "equals") !== "equals") return true;
      return typeof rule.value !== "string" || rule.value.length > 200;
    });

    if (invalidRule) {
      return "Each rule needs a valid field, equals operator and string value (max 200 characters)";
    }
  }

  return null;
};

export const normalizeTargeting = (targeting) => ({
  ...(targeting.explicit !== undefined ? {
    explicit: {
      roles: (targeting.explicit.roles || []).map((role) => role.trim()),
      userIds: (targeting.explicit.userIds || []).map((userId) => userId.trim()),
    },
  } : {}),
  ...(targeting.rules !== undefined ? {
    rules: targeting.rules.map((rule) => ({
      field: rule.field.trim(),
      operator: "equals",
      value: rule.value,
    })),
  } : {}),
});
