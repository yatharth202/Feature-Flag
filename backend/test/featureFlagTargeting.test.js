import test from "node:test";
import assert from "node:assert/strict";
import { getTargetingError, normalizeTargeting } from "../src/utils/featureFlagTargeting.js";

test("targeting accepts explicit IDs, roles and equals rules", () => {
  assert.equal(getTargetingError({
    explicit: { roles: ["beta"], userIds: ["user-1"] },
    rules: [{ field: "plan.tier", operator: "equals", value: "pro" }],
  }), null);
});

test("targeting rejects empty payloads, unknown fields and invalid arrays", () => {
  assert.match(getTargetingError({}), /Provide explicit targeting/);
  assert.match(getTargetingError({ explicit: { roles: [] }, other: true }), /only explicit targeting and rules/);
  assert.match(getTargetingError({ rules: [{ field: "country", operator: "equals", value: "IN", other: true }] }), /valid field/);
  assert.match(getTargetingError({ explicit: { roles: "beta" } }), /roles must be an array/);
  assert.match(getTargetingError({ rules: "country=IN" }), /rules must be an array/);
});

test("targeting rejects unsafe and malformed field paths", () => {
  assert.match(getTargetingError({ rules: [{ field: "plan.__proto__.tier", value: "pro" }] }), /valid field/);
  assert.match(getTargetingError({ rules: [{ field: "plan..tier", value: "pro" }] }), /valid field/);
  assert.match(getTargetingError({ rules: [{ field: "country", operator: "contains", value: "IN" }] }), /valid field/);
});

test("targeting enforces simple size and length limits", () => {
  assert.match(getTargetingError({ explicit: { roles: Array(101).fill("beta") } }), /at most 100/);
  assert.match(getTargetingError({ explicit: { userIds: Array(1001).fill("u") } }), /at most 100/);
  assert.match(getTargetingError({ rules: Array(101).fill({ field: "country", value: "IN" }) }), /at most 100/);
  assert.match(getTargetingError({ rules: [{ field: "x", value: "v".repeat(201) }] }), /valid field/);
});

test("targeting values are trimmed before they are saved", () => {
  assert.deepEqual(normalizeTargeting({
    explicit: { roles: [" beta "], userIds: [" user-1 "] },
    rules: [{ field: " plan.tier ", operator: "equals", value: "pro" }],
  }), {
    explicit: { roles: ["beta"], userIds: ["user-1"] },
    rules: [{ field: "plan.tier", operator: "equals", value: "pro" }],
  });
});
