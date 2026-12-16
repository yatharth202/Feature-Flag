export const typeDefaults = {
  boolean: {
    valueText: "true",
    defaultValueText: "false",
  },
  string: {
    valueText: "enabled",
    defaultValueText: "",
  },
  number: {
    valueText: "1",
    defaultValueText: "0",
  },
  json: {
    valueText: '{\n  "enabled": true\n}',
    defaultValueText: "{}",
  },
};

export const parseFlagValue = (type, text) => {
  if (type === "boolean") {
    if (text !== "true" && text !== "false") {
      throw new Error("Choose true or false.");
    }
    return text === "true";
  }

  if (type === "number") {
    if (String(text).trim() === "") {
      throw new Error("Enter a number.");
    }

    const number = Number(text);
    if (!Number.isFinite(number)) {
      throw new Error("Enter a valid number.");
    }
    return number;
  }

  if (type === "json") {
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error("Enter valid JSON.");
    }

    if (value === null || typeof value !== "object") {
      throw new Error("JSON value must be an object or array.");
    }
    return value;
  }

  if (type === "string") return String(text);
  throw new Error("Unsupported feature flag type.");
};

export const formatFlagValue = (type, value) => {
  if (type === "json") return JSON.stringify(value ?? {}, null, 2);
  if (type === "boolean") return value ? "true" : "false";
  if (type === "number") return String(value ?? 0);
  return String(value ?? "");
};
