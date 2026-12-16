import test from "node:test";
import assert from "node:assert/strict";
import { boundAuditSnapshot, isRestorableFlagSnapshot } from "../src/utils/auditSnapshotPolicy.js";

test("audit snapshot policy preserves null and small snapshots", () => {
  assert.equal(boundAuditSnapshot(null), null);
  const snapshot = { enabled: true, rolloutPercentage: 25 };
  assert.equal(boundAuditSnapshot(snapshot), snapshot);
});

test("audit snapshot policy bounds large records and reports truncation", () => {
  const input = { payload: "x".repeat(20_000) };
  const result = boundAuditSnapshot(input);
  assert.equal(result.truncated, true);
  assert.ok(result.originalBytes > 16 * 1024);
  assert.ok(Buffer.byteLength(result.preview) <= 16 * 1024);
  const unicodeResult = boundAuditSnapshot({ payload: "🚀".repeat(10_000) });
  assert.ok(Buffer.byteLength(unicodeResult.preview) <= 16 * 1024);
});


test("only complete, type-correct snapshots for the same environment can be restored", () => {
  const snapshot = {
    name: "New dashboard",
    key: "new_dashboard",
    type: "boolean",
    enabled: true,
    value: true,
    defaultValue: false,
    targeting: { explicit: { roles: [], userIds: [] }, rules: [] },
    rolloutPercentage: 50,
    environment: "dev",
  };

  assert.equal(isRestorableFlagSnapshot(snapshot, "dev"), true);
  assert.equal(isRestorableFlagSnapshot(snapshot, "prod"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, value: "true" }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, targeting: null }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, defaultValue: "false" }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, rolloutPercentage: 120 }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({
    ...snapshot,
    targeting: { explicit: { roles: [1], userIds: [] }, rules: [] },
  }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({
    ...snapshot,
    targeting: { explicit: { roles: [], userIds: [] }, rules: [{ field: "plan", operator: "contains", value: "pro" }] },
  }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ approvalRequestId: "123", action: "UPDATE_SETTINGS" }, "dev"), false);
});

test("restorable snapshots use the same targeting limits and field checks as normal updates", () => {
  const snapshot = {
    name: "New dashboard",
    key: "new_dashboard",
    description: "A valid flag",
    type: "boolean",
    enabled: true,
    value: true,
    defaultValue: false,
    targeting: { explicit: { roles: [], userIds: [] }, rules: [] },
    rolloutPercentage: 50,
    environment: "dev",
  };

  assert.equal(isRestorableFlagSnapshot(snapshot, "dev"), true);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, name: undefined }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, enabled: undefined }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, rolloutPercentage: undefined }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, value: undefined }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, defaultValue: undefined }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, key: "not a valid key" }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({
    ...snapshot,
    targeting: { explicit: { roles: [], userIds: [] }, rules: [{ field: "profile.__proto__", operator: "equals", value: "x" }] },
  }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({
    ...snapshot,
    targeting: { explicit: { roles: [], userIds: [] }, rules: Array.from({ length: 101 }, (_, index) => ({ field: `field${index}`, operator: "equals", value: "x" })) },
  }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, description: 123 }, "dev"), false);
  assert.equal(isRestorableFlagSnapshot({ ...snapshot, name: "x".repeat(81) }, "dev"), false);
});
