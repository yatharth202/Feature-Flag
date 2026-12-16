
const DEFAULT_API_URL = "https://feature-flag-backend-ml2d.onrender.com/api/v1";
const CACHE_TTL_MS = 5_000;
const MAX_CACHE_ENTRIES = 500;
const DEFAULT_TIMEOUT_MS = 5_000;
const RETRY_DELAY_MS = 150;
const ALLOWED_ENVIRONMENTS = ["dev", "prod"];
const MAX_JSON_DEPTH = 8;
const MAX_JSON_NODES = 500;
const RETRYABLE_STATUS_CODES = [408, 425, 429, 500, 502, 503, 504];
const ALLOWED_EVENTS = ["exposure", "conversion", "evaluation", "usage"];
const ALLOWED_VARIANTS = ["control", "rollout", "targeted_user", "targeted_role", "rule_match", "A"];

const isPlainObject = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const isJsonValue = (value, depth = 0, count = { total: 0 }, maxDepth = MAX_JSON_DEPTH, maxNodes = MAX_JSON_NODES) => {
  count.total += 1;
  if (depth > maxDepth || count.total > maxNodes) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);

  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item, depth + 1, count, maxDepth, maxNodes));
  }

  if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (["__proto__", "prototype", "constructor"].includes(key)) return false;
      if (!isJsonValue(item, depth + 1, count, maxDepth, maxNodes)) return false;
    }

    return true;
  }

  return false;
};

const validateObject = (value, label, maxBytes = 16 * 1024, maxDepth = MAX_JSON_DEPTH, maxNodes = MAX_JSON_NODES) => {
  if (!isPlainObject(value)) throw new TypeError(`${label} must be a plain object`);
  if (!isJsonValue(value, 0, { total: 0 }, maxDepth, maxNodes)) {
    throw new TypeError(`${label} must contain valid JSON values and stay within the supported size and nesting limits`);
  }

  let json;
  try {
    json = JSON.stringify(value);
  } catch {
    throw new TypeError(`${label} must contain valid JSON values`);
  }

  if (new TextEncoder().encode(json).length > maxBytes) {
    throw new TypeError(`${label} must not exceed ${maxBytes / 1024} KB`);
  }

  return value;
};

const normalizeApiUrl = (url) => {
  let parsed;
  try {
    parsed = new URL(String(url || DEFAULT_API_URL));
  } catch {
    throw new TypeError("apiBaseUrl must be a valid absolute URL");
  }

  const isLocalHost = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname.toLowerCase());
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalHost)) {
    throw new TypeError("apiBaseUrl must use HTTPS, except for localhost development");
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new TypeError("apiBaseUrl must not contain credentials, query parameters or a fragment");
  }

  const path = parsed.pathname.replace(/\/+$/, "");
  const apiPath = path.endsWith("/api/v1") ? path : `${path}/api/v1`;
  return `${parsed.origin}${apiPath}`;
};

const makeEventId = () => globalThis.crypto?.randomUUID?.()
  || `fp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export class FlagPilotClient {
  constructor({
    apiBaseUrl = DEFAULT_API_URL,
    clientKey,
    clientKeys,
    environment = "prod",
    user = {},
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetchImpl = globalThis.fetch?.bind(globalThis),
    onError = () => {},
  } = {}) {
    if (!ALLOWED_ENVIRONMENTS.includes(environment)) {
      throw new TypeError("environment must be 'dev' or 'prod'");
    }

    if (typeof fetchImpl !== "function") {
      throw new TypeError("Fetch is not available. Use Node.js 18+ or provide fetchImpl.");
    }

    if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || timeoutMs > 30_000) {
      throw new TypeError("timeoutMs must be between 0 and 30000");
    }

    if (typeof onError !== "function") throw new TypeError("onError must be a function");

    this.apiBaseUrl = normalizeApiUrl(apiBaseUrl);
    this.environment = environment;
    this.clientKeys = {};

    if (clientKeys !== undefined) {
      if (!isPlainObject(clientKeys)) throw new TypeError("clientKeys must be an object");

      for (const [keyEnvironment, value] of Object.entries(clientKeys)) {
        if (!ALLOWED_ENVIRONMENTS.includes(keyEnvironment) || typeof value !== "string" || !value.trim()) {
          throw new TypeError("clientKeys may contain only non-empty dev/prod keys");
        }

        this.clientKeys[keyEnvironment] = value.trim();
      }
    }

    if (clientKey !== undefined) {
      if (typeof clientKey !== "string" || !clientKey.trim()) {
        throw new TypeError("clientKey must be a non-empty string");
      }

      if (this.clientKeys[environment] && this.clientKeys[environment] !== clientKey.trim()) {
        throw new TypeError(`clientKey conflicts with clientKeys.${environment}`);
      }

      this.clientKeys[environment] = clientKey.trim();
    }

    if (!this.clientKeys[environment]) {
      throw new TypeError(`A client key for ${environment} is required. Copy it from FlagPilot's SDK & API page.`);
    }

    this.clientKey = this.clientKeys[environment];
    this.user = this._normalizeUser(user);
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
    this.onError = onError;
    this.cache = new Map();
  }

  _normalizeUser(user) {
    if (user === undefined || user === null) return { attributes: {} };
    if (!isPlainObject(user)) throw new TypeError("user must be an object");

    if (user.id !== undefined && (
      typeof user.id !== "string" ||
      !user.id.trim() ||
      user.id.trim().length > 200 ||
      /[\u0000-\u001f\u007f]/.test(user.id)
    )) {
      throw new TypeError("user.id must be a non-empty string of at most 200 printable characters");
    }

    const attributes = validateObject(
      user.attributes === undefined ? {} : user.attributes,
      "user.attributes",
    );

    return {
      ...(user.id ? { id: user.id.trim() } : {}),
      attributes: { ...attributes },
    };
  }

  _reportError(error, context) {
    try {
      this.onError(error, context);
    } catch {
      // A logging callback must not stop feature evaluation.
    }
  }

  setUser(user) {
    this.user = this._normalizeUser(user);
    this.clearCache();
  }

  setEnvironment(environment) {
    if (!ALLOWED_ENVIRONMENTS.includes(environment)) {
      throw new TypeError("environment must be 'dev' or 'prod'");
    }

    const matchingKey = this.clientKeys[environment];
    if (!matchingKey) {
      throw new Error(`No ${environment} client key is configured. Add both keys to switch environments.`);
    }

    this.environment = environment;
    this.clientKey = matchingKey;
    this.clearCache();
  }

  clearCache() {
    this.cache.clear();
  }

  _getCache(key) {
    const entry = this.cache.get(key);
    if (!entry) return undefined;

    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return undefined;
    }

    try {
      return JSON.parse(entry.value);
    } catch {
      this.cache.delete(key);
      return undefined;
    }
  }

  _saveCache(key, value) {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }

    this.cache.set(key, {
      value,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
  }

  async _request(path, body) {
    const requestBody = JSON.stringify(body);
    let lastError;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = this.timeoutMs > 0
        ? setTimeout(() => controller.abort(), this.timeoutMs)
        : null;

      try {
        const response = await this.fetch(`${this.apiBaseUrl}${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-flagpilot-client-key": this.clientKey,
          },
          body: requestBody,
          signal: controller.signal,
        });

        if (!response || typeof response.ok !== "boolean") {
          throw new Error("FlagPilot received an invalid HTTP response");
        }

        if (attempt === 0 && RETRYABLE_STATUS_CODES.includes(response.status)) {
          await response.body?.cancel().catch(() => {});
          await wait(RETRY_DELAY_MS);
          continue;
        }

        let payload;
        try {
          payload = await response.json();
        } catch (error) {
          if (controller.signal.aborted) throw error;
          if (response.ok) {
            throw new Error("FlagPilot returned an invalid JSON response");
          }

          payload = null;
        }

        return { response, payload };
      } catch (error) {
        lastError = error;
        if (attempt === 0) {
          await wait(RETRY_DELAY_MS);
          continue;
        }
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }

    throw lastError || new Error("FlagPilot request failed");
  }

  async _recordEvaluation(flagKey, decision) {
    if (!this.user.id) return;

    if (["SDK_ERROR", "FLAG_NOT_FOUND"].includes(decision.reason)) {
      return;
    }

    try {
      await this.trackEvaluation({
        flagKey,
        variant: decision.variant || "control"
      });
    } catch (error) {
      this._reportError(error, { operation: "trackEvaluation", key: flagKey });
    }
  }

  async evaluate(key, { skipCache = false, attributes = {} } = {}) {
    const flagKey = String(key || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_.-]{0,99}$/.test(flagKey)) {
      throw new TypeError("key must be a valid feature flag key");
    }

    const extraAttributes = validateObject(attributes, "attributes");
    const userAttributes = validateObject({ ...this.user.attributes, ...extraAttributes }, "attributes");
    const cacheKey = JSON.stringify([
      this.environment,
      this.clientKey,
      flagKey,
      this.user.id || null,
      userAttributes,
    ]);

    if (!skipCache) {
      const cached = this._getCache(cacheKey);
      if (cached !== undefined) {
        this._recordEvaluation(flagKey, cached);
        return cached;
      }
    }

    try {
      const { response, payload } = await this._request("/feature-flags/evaluate", {
        key: flagKey,
        environment: this.environment,
        userId: this.user.id || null,
        attributes: userAttributes,
      });

      if (!response.ok) {
        const message = payload?.message || `Flag evaluation failed with HTTP ${response.status}`;
        throw new Error(message);
      }

      const decision = payload?.data;
      if (!decision || typeof decision.enabled !== "boolean" || !Object.hasOwn(decision, "value")) {
        throw new Error("FlagPilot returned an invalid evaluation response");
      }

      this._saveCache(cacheKey, JSON.stringify(decision));

      this._recordEvaluation(flagKey, decision);

      return decision;
    } catch (error) {
      this._reportError(error, { operation: "evaluate", key: flagKey });
      return {
        enabled: false,
        value: false,
        variant: "control",
        reason: "SDK_ERROR",
      };
    }
  }

  async getBooleanValue(key, fallback = false, options = {}) {
    const decision = await this.evaluate(key, options);
    if (["SDK_ERROR", "FLAG_NOT_FOUND"].includes(decision.reason)) return fallback;
    return typeof decision.value === "boolean" ? decision.value : fallback;
  }

  async getValue(key, fallback, options = {}) {
    const decision = await this.evaluate(key, options);
    if (["SDK_ERROR", "FLAG_NOT_FOUND"].includes(decision.reason)) return fallback;
    return decision.value;
  }

  async trackEvent({ flagKey, event = "exposure", variant = "control", userId, eventId, metadata = {} } = {}) {
    const key = String(flagKey || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_.-]{0,99}$/.test(key)) throw new TypeError("flagKey is invalid");

    if (!ALLOWED_EVENTS.includes(event)) {
      throw new TypeError("Unsupported analytics event");
    }

    if (!ALLOWED_VARIANTS.includes(variant)) throw new TypeError("variant is not supported");

    const stableUserId = userId === undefined || userId === null ? this.user.id : userId;
    if (typeof stableUserId !== "string" || !stableUserId.trim() || stableUserId.length > 200) {
      throw new TypeError("A stable userId is required to track analytics events");
    }

    if (["anonymous", "anon"].includes(stableUserId.trim().toLowerCase())) {
      throw new TypeError("Use a distinct stable userId instead of a shared anonymous identity");
    }

    if (/[\u0000-\u001f\u007f]/.test(stableUserId)) {
      throw new TypeError("userId must contain printable characters only");
    }

    const safeEventId = eventId === undefined || eventId === null
      ? makeEventId()
      : eventId;

    if (typeof safeEventId !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(safeEventId)) {
      throw new TypeError("eventId must contain 8-128 safe characters");
    }

    const safeMetadata = validateObject(metadata, "metadata", 4 * 1024, 10, Infinity);

    try {
      const { response, payload } = await this._request("/analytics/track", {
        userId: stableUserId.trim(),
        eventId: safeEventId,
        flagKey: key,
        environment: this.environment,
        variant,
        event,
        metadata: safeMetadata,
      });

      if (!response.ok) {
        throw new Error(payload?.message || `Event tracking failed with HTTP ${response.status}`);
      }

      return payload;
    } catch (error) {
      this._reportError(error, { operation: "trackEvent", key, event });
      throw error;
    }
  }

  async trackEvaluation({ flagKey, variant = "control", userId, metadata = {} } = {}) {
    return this.trackEvent({
      flagKey,
      event: "evaluation",
      variant,
      userId,
      metadata
    });
  }

  async trackUsage({ flagKey, variant = "control", userId, action, metadata = {} } = {}) {
    return this.trackEvent({
      flagKey,
      event: "usage",
      variant,
      userId,
      metadata: {
        ...metadata,
        action
      }
    });
  }
}

export default FlagPilotClient;
