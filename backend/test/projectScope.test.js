import test from "node:test";
import assert from "node:assert/strict";
import { isValidFlagKey, normalizeFlagKey } from "../src/utils/featureFlagKey.js";
import { isEnvironmentAllowedForClientKey, makeClientKey, resolveClientKeyEnvironment } from "../src/utils/clientKeyPolicy.js";

test("flag keys are normalized and follow one format", () => {
  assert.equal(normalizeFlagKey(" NEW_CHECKOUT "), "new_checkout");
  assert.equal(isValidFlagKey("new_checkout"), true);
  assert.equal(isValidFlagKey("New Checkout"), false);
  assert.equal(isValidFlagKey(""), false);
  assert.equal(isValidFlagKey(123), false);
});

test("client keys resolve only to their configured environment", () => {
  const project = { devClientKey: "fp_dev_example", prodClientKey: "fp_prod_example" };
  assert.equal(resolveClientKeyEnvironment(project, "fp_dev_example"), "dev");
  assert.equal(resolveClientKeyEnvironment(project, "fp_prod_example"), "prod");
  assert.equal(resolveClientKeyEnvironment(project, "wrong"), null);
  assert.equal(isEnvironmentAllowedForClientKey("dev", "dev"), true);
  assert.equal(isEnvironmentAllowedForClientKey("prod", "prod"), true);
  assert.equal(isEnvironmentAllowedForClientKey("dev", undefined), true);
  assert.equal(isEnvironmentAllowedForClientKey("dev", "prod"), false);
  assert.equal(isEnvironmentAllowedForClientKey("dev", null), false);
  assert.equal(isEnvironmentAllowedForClientKey("dev", ""), false);
  assert.equal(isEnvironmentAllowedForClientKey("dev", "stage"), false);
  assert.equal(isEnvironmentAllowedForClientKey(null, "dev"), false);
});

test("client keys are generated for one environment with enough random characters", () => {
  const devKey = makeClientKey("dev");
  const anotherDevKey = makeClientKey("dev");
  const prodKey = makeClientKey("prod");

  assert.match(devKey, /^fp_dev_[A-Za-z0-9_-]{32}$/);
  assert.match(prodKey, /^fp_prod_[A-Za-z0-9_-]{32}$/);
  assert.notEqual(devKey, anotherDevKey);
  assert.notEqual(devKey, prodKey);
  assert.throws(() => makeClientKey("stage"), /environment must be dev or prod/);
});

import { resolveProjectRole } from "../src/utils/projectRole.js";

test("project role distinguishes Owner, Admin, Developer, and Viewer", () => {
  const project = { ownerId: "owner-id", members: [
    { userId: "admin-id", role: "admin" },
    { userId: "developer-id", role: "developer" },
    { userId: "viewer-id", role: "viewer" },
  ] };
  assert.equal(resolveProjectRole(project, "owner-id"), "owner");
  assert.equal(resolveProjectRole(project, "admin-id"), "admin");
  assert.equal(resolveProjectRole(project, "developer-id"), "developer");
  assert.equal(resolveProjectRole(project, "viewer-id"), "viewer");
  assert.equal(resolveProjectRole(project, "stranger"), null);
});
