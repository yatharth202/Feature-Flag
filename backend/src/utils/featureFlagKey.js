export const normalizeFlagKey = (key) => String(key || "").trim().toLowerCase();

export const isValidFlagKey = (key) => (
  typeof key === "string" && /^[a-z0-9][a-z0-9_.-]{0,99}$/.test(normalizeFlagKey(key))
);
