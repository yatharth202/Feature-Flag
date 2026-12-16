import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimit } from "../src/utils/rateLimit.js";

const makeResponse = () => ({
  headers: {},
  statusCode: 200,
  body: null,
  setHeader(name, value) { this.headers[name] = value; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("in-memory rate limiter allows requests up to the configured limit", () => {
  const limit = createRateLimit({ windowMs: 60_000, max: 1, message: "Test requests" });
  const request = { ip: "127.0.0.1" };
  let nextCalls = 0;

  const firstResponse = makeResponse();
  limit(request, firstResponse, () => nextCalls++);
  assert.equal(nextCalls, 1);
  assert.equal(firstResponse.headers["RateLimit-Remaining"], "0");

  const secondResponse = makeResponse();
  limit(request, secondResponse, () => nextCalls++);
  assert.equal(nextCalls, 1);
  assert.equal(secondResponse.statusCode, 429);
  assert.equal(secondResponse.body.message, "Test requests");
});

test("rate limits keep different identities separate", () => {
  const limit = createRateLimit({ windowMs: 60_000, max: 1, message: "Test requests" });
  let nextCalls = 0;

  limit({ ip: "127.0.0.1" }, makeResponse(), () => nextCalls++);
  const otherResponse = makeResponse();
  limit({ ip: "127.0.0.2" }, otherResponse, () => nextCalls++);

  assert.equal(nextCalls, 2);
  assert.equal(otherResponse.statusCode, 200);
});
