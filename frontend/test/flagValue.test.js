import test from "node:test";
import assert from "node:assert/strict";
import { formatFlagValue, parseFlagValue, typeDefaults } from "../src/utils/flagValue.js";

test("default values are provided for all supported flag types", () => {
  assert.deepEqual(Object.keys(typeDefaults), ["boolean", "string", "number", "json"]);
  assert.equal(parseFlagValue("boolean", typeDefaults.boolean.valueText), true);
  assert.equal(parseFlagValue("boolean", typeDefaults.boolean.defaultValueText), false);
  assert.equal(parseFlagValue("string", typeDefaults.string.valueText), "enabled");
  assert.equal(parseFlagValue("number", typeDefaults.number.valueText), 1);
  assert.deepEqual(parseFlagValue("json", typeDefaults.json.valueText), { enabled: true });
});

test("values are parsed according to the selected type", () => {
  assert.equal(parseFlagValue("boolean", "false"), false);
  assert.equal(parseFlagValue("string", "hello"), "hello");
  assert.equal(parseFlagValue("number", "12.5"), 12.5);
  assert.deepEqual(parseFlagValue("json", '[{"name":"test"}]'), [{ name: "test" }]);
});

test("invalid numbers and JSON values are rejected", () => {
  assert.throws(() => parseFlagValue("number", ""), /Enter a number/);
  assert.throws(() => parseFlagValue("number", "Infinity"), /valid number/);
  assert.throws(() => parseFlagValue("json", "{"), /valid JSON/);
  assert.throws(() => parseFlagValue("json", "null"), /object or array/);
  assert.throws(() => parseFlagValue("boolean", "yes"), /true or false/);
});

test("stored values are formatted for editing", () => {
  assert.equal(formatFlagValue("boolean", false), "false");
  assert.equal(formatFlagValue("string", "hello"), "hello");
  assert.equal(formatFlagValue("number", 15), "15");
  assert.equal(formatFlagValue("json", { enabled: true }), '{\n  "enabled": true\n}');
});
