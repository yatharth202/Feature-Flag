
import test from "node:test";
import assert from "node:assert/strict";
import { FlagPilotClient } from "../src/index.js";

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
});

const successDecision = {
  enabled: true,
  value: true,
  variant: "rollout",
  reason: "ROLLOUT_MATCH",
};

test("defaults to the hosted FlagPilot API", () => {
  const client = new FlagPilotClient({
    clientKey: "fp_prod_test",
    fetchImpl: async () => jsonResponse({ data: successDecision }),
  });

  assert.equal(client.apiBaseUrl, "https://feature-flag-backend-ml2d.onrender.com/api/v1");
});

test("initializes with a client key and evaluates a feature flag", async () => {
  let request;
  const client = new FlagPilotClient({
    apiBaseUrl: "http://localhost:8000",
    clientKey: "fp_dev_test",
    environment: "dev",
    user: { id: "user-1" },
    fetchImpl: async (url, options) => {
      if (url.endsWith("/analytics/track")) {
        return jsonResponse({ data: { accepted: true } }, 201);
      }

      request = { url, options };
      return jsonResponse({ data: successDecision });
    },
  });

  const decision = await client.evaluate("new_checkout");

  assert.equal(request.url, "http://localhost:8000/api/v1/feature-flags/evaluate");
  assert.equal(request.options.headers["x-flagpilot-client-key"], "fp_dev_test");
  assert.equal(JSON.parse(request.options.body).environment, "dev");
  assert.equal(JSON.parse(request.options.body).userId, "user-1");
  assert.equal(decision.reason, "ROLLOUT_MATCH");
});

test("caches evaluations for the same user", async () => {
  let evaluationCalls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-1" },
    fetchImpl: async (url) => {
      if (url.endsWith("/analytics/track")) {
        return jsonResponse({ data: { accepted: true } }, 201);
      }

      evaluationCalls += 1;
      return jsonResponse({ data: successDecision });
    },
  });

  await client.evaluate("new_checkout");
  await client.evaluate("new_checkout");
  assert.equal(evaluationCalls, 1);

  client.setUser({ id: "user-2" });
  await client.evaluate("new_checkout");
  assert.equal(evaluationCalls, 2);
});

test("skipCache forces a fresh evaluation", async () => {
  let calls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ data: successDecision });
    },
  });

  await client.evaluate("new_checkout");
  await client.evaluate("new_checkout", { skipCache: true });
  assert.equal(calls, 2);
});

test("getBooleanValue and getValue use the fallback for the backend's missing-flag decision", async () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => jsonResponse({
      statusCode: 200,
      data: {
        enabled: false,
        value: false,
        variant: "control",
        reason: "FLAG_NOT_FOUND",
      },
      message: "Flag evaluated",
    }),
  });

  assert.equal(await client.getBooleanValue("missing_flag", true), true);
  assert.deepEqual(await client.getValue("missing_flag", { fallback: true }), { fallback: true });
});

test("a wrong API route returns SDK_ERROR, not FLAG_NOT_FOUND", async () => {
  let reported = false;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => jsonResponse({ message: "Route not found: POST /wrong-path" }, 404),
    onError: () => { reported = true; },
  });

  const decision = await client.evaluate("new_checkout");
  assert.equal(decision.reason, "SDK_ERROR");
  assert.equal(reported, true);
});

test("an unrelated HTTP 404 is an SDK error, not a missing-flag decision", async () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => jsonResponse({ message: "Feature flag not found at this API route" }, 404),
  });

  const decision = await client.evaluate("new_checkout");
  assert.equal(decision.reason, "SDK_ERROR");
});

test("network errors fail safely and call onError", async () => {
  let reported = false;
  const client = new FlagPilotClient({
    clientKey: "fp_prod_key",
    fetchImpl: async () => { throw new Error("network down"); },
    onError: () => { reported = true; },
  });

  const decision = await client.evaluate("new_checkout");
  assert.equal(decision.enabled, false);
  assert.equal(decision.reason, "SDK_ERROR");
  assert.equal(reported, true);
});

test("validates environment and requires a client key", () => {
  assert.throws(
    () => new FlagPilotClient({ clientKey: "fp_dev_key", environment: "stage" }),
    /environment must be/,
  );
  assert.throws(() => new FlagPilotClient(), /client key.*required/i);
});

test("accepts one key or separate Development and Production keys", async () => {
  const client = new FlagPilotClient({
    clientKeys: { dev: "fp_dev_key", prod: "fp_prod_key" },
    environment: "dev",
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers["x-flagpilot-client-key"], "fp_prod_key");
      assert.equal(JSON.parse(options.body).environment, "prod");
      return jsonResponse({ data: successDecision });
    },
  });

  client.setEnvironment("prod");
  await client.evaluate("new_checkout");
  assert.throws(() => client.setEnvironment("stage"), /environment must be/);
});

test("does not switch environments without the matching key", () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    environment: "dev",
    fetchImpl: async () => jsonResponse({ data: successDecision }),
  });

  assert.throws(() => client.setEnvironment("prod"), /No prod client key/);
});

test("retries a temporary server error once", async () => {
  let calls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return jsonResponse({ message: "temporarily unavailable" }, 503);
      return jsonResponse({ data: successDecision });
    },
  });

  const decision = await client.evaluate("new_checkout");
  assert.equal(decision.enabled, true);
  assert.equal(calls, 2);
});

test("does not retry a permanent client error", async () => {
  let calls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ message: "Bad request" }, 400);
    },
  });

  const decision = await client.evaluate("new_checkout");
  assert.equal(decision.reason, "SDK_ERROR");
  assert.equal(calls, 1);
});

test("tracks events with the configured project key and user ID", async () => {
  let request;
  const client = new FlagPilotClient({
    apiBaseUrl: "http://localhost:8000",
    clientKey: "fp_dev_key",
    environment: "dev",
    user: { id: "user-123" },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return jsonResponse({ data: { accepted: true } }, 201);
    },
  });

  await client.trackEvent({ flagKey: "new_checkout", event: "exposure", variant: "rollout" });

  const body = JSON.parse(request.options.body);
  assert.equal(request.url, "http://localhost:8000/api/v1/analytics/track");
  assert.equal(request.options.headers["x-flagpilot-client-key"], "fp_dev_key");
  assert.equal(body.userId, "user-123");
  assert.equal(body.environment, "dev");
});

test("sends the attribute-rule variant returned by feature evaluation", async () => {
  let eventBody;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async (_url, options) => {
      eventBody = JSON.parse(options.body);
      return jsonResponse({ data: { accepted: true } }, 201);
    },
  });

  await client.trackEvent({ flagKey: "new_checkout", variant: "rule_match" });
  assert.equal(eventBody.variant, "rule_match");
});

test("retries analytics with the same event ID and payload", async () => {
  const requestBodies = [];
  const metadata = { source: "before-first-request" };
  let calls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_prod_key",
    user: { id: "user-123" },
    fetchImpl: async (_url, options) => {
      calls += 1;
      requestBodies.push(JSON.parse(options.body));
      if (calls === 1) {
        metadata.source = "changed-after-first-request";
        return jsonResponse({ message: "try again" }, 503);
      }
      return jsonResponse({ data: { accepted: true } }, 201);
    },
  });

  await client.trackEvent({ flagKey: "checkout", event: "conversion", metadata });

  assert.equal(requestBodies.length, 2);
  assert.equal(requestBodies[0].eventId, requestBodies[1].eventId);
  assert.deepEqual(requestBodies[0], requestBodies[1]);
});

test("requires a stable user ID for analytics", async () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => jsonResponse({ data: {} }, 201),
  });

  await assert.rejects(
    () => client.trackEvent({ flagKey: "checkout" }),
    /stable userId is required/,
  );
});

test("does not accept shared anonymous analytics identities", async () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "anonymous" },
    fetchImpl: async () => jsonResponse({ data: {} }, 201),
  });

  await assert.rejects(
    () => client.trackEvent({ flagKey: "checkout" }),
    /shared anonymous identity/,
  );
});

test("reuses an event ID supplied by the consumer application", async () => {
  let eventBody;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async (_url, options) => {
      eventBody = JSON.parse(options.body);
      return jsonResponse({ data: { accepted: true } }, 201);
    },
  });

  await client.trackEvent({
    flagKey: "checkout",
    event: "conversion",
    eventId: "order-success-123",
  });
  assert.equal(eventBody.eventId, "order-success-123");
});

test("rejects invalid user IDs, attributes, event IDs and variants", async () => {
  assert.throws(
    () => new FlagPilotClient({ clientKey: "fp_dev_key", user: { id: "bad\nuser" } }),
    /printable characters/,
  );
  assert.throws(
    () => new FlagPilotClient({ clientKey: "fp_dev_key", user: { attributes: null } }),
    /plain object/,
  );
  assert.throws(
    () => new FlagPilotClient({ clientKey: "fp_dev_key", user: { attributes: { bad: Infinity } } }),
    /valid JSON values/,
  );
  assert.throws(
    () => new FlagPilotClient({
      clientKey: "fp_dev_key",
      user: { attributes: JSON.parse('{"constructor":{"prototype":{"polluted":true}}}') },
    }),
    /valid JSON values/,
  );

  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async () => jsonResponse({ data: {} }, 201),
  });

  await assert.rejects(
    () => client.trackEvent({ flagKey: "checkout", eventId: "", event: "conversion" }),
    /eventId/,
  );
  await assert.rejects(
    () => client.trackEvent({ flagKey: "checkout", variant: "invalid" }),
    /variant is not supported/,
  );
});

test("rejects unsafe API URLs and times out slow requests", async () => {
  assert.throws(
    () => new FlagPilotClient({ clientKey: "fp_dev_key", apiBaseUrl: "http://api.example.com" }),
    /HTTPS/,
  );

  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    timeoutMs: 10,
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("Request timed out")), { once: true });
    }),
  });

  const decision = await client.evaluate("checkout");
  assert.equal(decision.reason, "SDK_ERROR");
});

test("cache has a fixed size limit", async () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => jsonResponse({ data: successDecision }),
  });

  for (let index = 0; index < 501; index += 1) {
    await client.evaluate(`flag_${index}`);
  }

  assert.equal(client.cache.size, 500);
});

test("uses user attributes when evaluating and typed helpers return valid values", async () => {
  let requestBody;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: {
      id: "user-123",
      attributes: { plan: "pro", country: "IN" },
    },
    fetchImpl: async (url, options) => {
      if (url.endsWith("/analytics/track")) {
        return jsonResponse({ data: { accepted: true } }, 201);
      }

      requestBody = JSON.parse(options.body);
      return jsonResponse({
        data: {
          enabled: true,
          value: "Welcome back",
          variant: "targeted_user",
          reason: "TARGETED_USER",
        },
      });
    },
  });

  assert.equal(await client.getValue("welcome_banner", "Hello"), "Welcome back");
  assert.deepEqual(requestBody.attributes, { plan: "pro", country: "IN" });
  assert.equal(await client.getBooleanValue("welcome_banner", false), false);
});

test("accepts JSON metadata and rejects metadata that is too large", async () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async () => jsonResponse({ data: { accepted: true } }, 201),
  });

  await client.trackEvent({ flagKey: "checkout", metadata: { source: "consumer-app" } });
  await assert.rejects(
    () => client.trackEvent({ flagKey: "checkout", metadata: { value: "x".repeat(5_000) } }),
    /4 KB/,
  );
});

test("rejects user attributes with more than the backend's 500-value limit", () => {
  const attributes = {};
  for (let index = 0; index < 500; index += 1) {
    attributes[`field${index}`] = index;
  }

  assert.throws(
    () => new FlagPilotClient({ clientKey: "fp_dev_key", user: { attributes } }),
    /supported size and nesting limits/,
  );
});

test("accepts analytics metadata within the backend's nesting limit", async () => {
  let metadata = { value: "ok" };
  for (let index = 0; index < 9; index += 1) {
    metadata = { nested: metadata };
  }

  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async () => jsonResponse({ data: { accepted: true } }, 201),
  });

  await client.trackEvent({ flagKey: "checkout", metadata });
});

test("request timeout also covers a stalled response body", async () => {
  let calls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    timeoutMs: 10,
    fetchImpl: async (_url, options) => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: () => new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(new Error("Response body timed out")), { once: true });
        }),
      };
    },
  });

  const decision = await client.evaluate("checkout");
  assert.equal(decision.reason, "SDK_ERROR");
  assert.equal(calls, 2);
});

test("consumer changes to a cached JSON value do not change later evaluations", async () => {
  let calls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({
        data: {
          enabled: true,
          value: { theme: "dark", layout: "compact" },
          variant: "rollout",
          reason: "ROLLOUT_MATCH",
        },
      });
    },
  });

  const firstValue = await client.getValue("dashboard_settings", {});
  firstValue.theme = "light";

  const secondValue = await client.getValue("dashboard_settings", {});
  assert.equal(secondValue.theme, "dark");
  assert.equal(calls, 1);
});

test("rejects a successful response that does not contain valid JSON", async () => {
  let calls = 0;
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => { throw new Error("Unexpected token"); },
      };
    },
  });

  const decision = await client.evaluate("checkout");
  assert.equal(decision.reason, "SDK_ERROR");
  assert.equal(calls, 2);

  await assert.rejects(
    () => client.trackEvent({ flagKey: "checkout", event: "exposure" }),
    /invalid JSON response/,
  );
});

test("does not replace an explicitly empty analytics userId with the current user", async () => {
  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async () => jsonResponse({ data: { accepted: true } }, 201),
  });

  await assert.rejects(
    () => client.trackEvent({ flagKey: "checkout", userId: "" }),
    /stable userId is required/,
  );
});

test("tracks feature evaluation events", async () => {
  let eventBody;

  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async (_url, options) => {
      eventBody = JSON.parse(options.body);
      return jsonResponse({ data: { accepted: true } }, 201);
    },
  });

  await client.trackEvaluation({
    flagKey: "new_checkout",
    variant: "rollout",
  });

  assert.equal(eventBody.flagKey, "new_checkout");
  assert.equal(eventBody.event, "evaluation");
  assert.equal(eventBody.userId, "user-123");
  assert.equal(eventBody.variant, "rollout");
});

test("tracks feature usage events with an action", async () => {
  let eventBody;

  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async (_url, options) => {
      eventBody = JSON.parse(options.body);
      return jsonResponse({ data: { accepted: true } }, 201);
    },
  });

  await client.trackUsage({
    flagKey: "new_checkout",
    variant: "rollout",
    action: "checkout_button_clicked",
  });

  assert.equal(eventBody.flagKey, "new_checkout");
  assert.equal(eventBody.event, "usage");
  assert.equal(eventBody.userId, "user-123");
  assert.equal(eventBody.metadata.action, "checkout_button_clicked");
});

test("automatically tracks successful feature evaluations", async () => {
  const requests = [];

  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async (url, options) => {
      requests.push({
        url,
        body: JSON.parse(options.body),
      });

      if (url.endsWith("/analytics/track")) {
        return jsonResponse({ data: { accepted: true } }, 201);
      }

      return jsonResponse({ data: successDecision });
    },
  });

  await client.evaluate("new_checkout");

  const event = requests.find((request) =>
    request.url.endsWith("/analytics/track")
  );

  assert.ok(event);
  assert.equal(event.body.event, "evaluation");
  assert.equal(event.body.flagKey, "new_checkout");
});

test("tracks evaluations even when the decision comes from cache", async () => {
  let evaluationCalls = 0;
  let analyticsCalls = 0;

  const client = new FlagPilotClient({
    clientKey: "fp_dev_key",
    user: { id: "user-123" },
    fetchImpl: async (url) => {
      if (url.endsWith("/analytics/track")) {
        analyticsCalls += 1;
        return jsonResponse({ data: { accepted: true } }, 201);
      }

      evaluationCalls += 1;
      return jsonResponse({ data: successDecision });
    },
  });

  await client.evaluate("new_checkout");
  await client.evaluate("new_checkout");

  assert.equal(evaluationCalls, 1);
  assert.equal(analyticsCalls, 2);
});
