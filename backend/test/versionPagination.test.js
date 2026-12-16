import test from "node:test";
import assert from "node:assert/strict";
import { getVersionPageOffset } from "../src/utils/versionPagination.js";

test("version pagination calculates normal offsets", () => {
  assert.equal(getVersionPageOffset(1, 10), 0);
  assert.equal(getVersionPageOffset(2, 10), 10);
  assert.equal(getVersionPageOffset(5, 25), 100);
});

test("version pagination rejects an offset outside the safe integer range", () => {
  assert.throws(
    () => getVersionPageOffset(90_071_992_547_411, 100),
    (error) => error.statusCode === 400 && error.message === "Version history page is too large"
  );
});

test("version pagination rejects a page that cannot produce a safe next page", () => {
  assert.throws(
    () => getVersionPageOffset(Number.MAX_SAFE_INTEGER, 1),
    (error) => error.statusCode === 400 && error.message === "Version history page is too large"
  );
});
