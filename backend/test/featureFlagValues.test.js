import test from "node:test";
import assert from "node:assert/strict";
import {
  FLAG_TYPES,
  defaultValueForType,
  enabledValueForType,
  getFlagSettingsError,
  valueIsTooLarge,
  valueMatchesType,
} from "../src/utils/featureFlagValues.js";

test("all supported feature flag types have matching initial values", () => {
  assert.deepEqual(FLAG_TYPES, ["boolean", "string", "number", "json"]);

  for (const type of FLAG_TYPES) {
    assert.equal(valueMatchesType(type, defaultValueForType(type)), true);
    assert.equal(valueMatchesType(type, enabledValueForType(type)), true);
  }
});

test("feature flag values must match their selected type", () => {
  assert.equal(valueMatchesType("boolean", true), true);
  assert.equal(valueMatchesType("boolean", "true"), false);
  assert.equal(valueMatchesType("string", "hello"), true);
  assert.equal(valueMatchesType("string", 10), false);
  assert.equal(valueMatchesType("number", 10), true);
  assert.equal(valueMatchesType("number", Number.NaN), false);
  assert.equal(valueMatchesType("json", { enabled: true }), true);
  assert.equal(valueMatchesType("json", [{ enabled: true }]), true);
  assert.equal(valueMatchesType("json", null), false);
});

test("large values are rejected using their actual JSON byte size", () => {
  assert.equal(valueIsTooLarge({ message: "small" }), false);
  assert.equal(valueIsTooLarge("x".repeat(65 * 1024)), true);
});

test("settings validation accepts editable fields but rejects key, type and environment changes", () => {
  assert.equal(getFlagSettingsError("boolean", {
    name: "New name",
    description: "Updated description",
    value: true,
    defaultValue: false,
  }), null);

  assert.match(getFlagSettingsError("boolean", { type: "string" }), /Unsupported settings field/);
  assert.match(getFlagSettingsError("boolean", { key: "new_key" }), /Unsupported settings field/);
  assert.match(getFlagSettingsError("boolean", { value: "true" }), /value must match/);
  assert.match(getFlagSettingsError("number", { defaultValue: Infinity }), /defaultValue must match/);
  assert.match(getFlagSettingsError("string", { name: "   " }), /name must be/);
  assert.match(getFlagSettingsError("boolean", {}), /empty/);
});

test("settings validation checks rollout, environment and value size", () => {
  assert.match(getFlagSettingsError("boolean", { rolloutPercentage: 101 }), /between 0 and 100/);
  assert.match(getFlagSettingsError("boolean", { environment: "staging" }), /environment must be/);
  assert.match(getFlagSettingsError("string", { value: "x".repeat(65 * 1024) }), /64 KB/);
});
