import test, { before, after } from "node:test";
import assert from "node:assert/strict";

const previousNodeEnv = process.env.NODE_ENV;
const previousFrontendOrigin = process.env.FRONTEND_ORIGIN;

process.env.NODE_ENV = "test";
process.env.FRONTEND_ORIGIN = "https://dashboard.flagpilot.example";

const { default: app } = await import("../src/app.js");

if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = previousNodeEnv;

if (previousFrontendOrigin === undefined) delete process.env.FRONTEND_ORIGIN;
else process.env.FRONTEND_ORIGIN = previousFrontendOrigin;

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server) return;
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test("SDK preflight accepts a customer origin without cookie credentials", async () => {
  const customerOrigin = "https://customer.example";

  const response = await fetch(`${baseUrl}/api/v1/feature-flags/evaluate`, {
    method: "OPTIONS",
    headers: {
      Origin: customerOrigin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-flagpilot-client-key",
    },
  });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), customerOrigin);
  assert.equal(response.headers.get("access-control-allow-credentials"), null);
  assert.match(
    response.headers.get("access-control-allow-headers") || "",
    /x-flagpilot-client-key/i
  );
});

test("health check allows customer origins without cookie credentials", async () => {
  const customerOrigin = "https://customer.example";
  const response = await fetch(`${baseUrl}/health`, {
    headers: { Origin: customerOrigin, Accept: "application/json" },
  });

  // The health handler may return 503 when tests have no MongoDB connection.
  assert.ok([200, 503].includes(response.status));
  assert.equal(response.headers.get("access-control-allow-origin"), customerOrigin);
  assert.equal(response.headers.get("access-control-allow-credentials"), null);
});

test("dashboard APIs still reject origins outside FRONTEND_ORIGIN", async () => {
  const response = await fetch(`${baseUrl}/api/v1/projects`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://customer.example",
      "Access-Control-Request-Method": "GET",
    },
  });

  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});
