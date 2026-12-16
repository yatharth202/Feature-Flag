import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../src/utils/ApiError.js";

test("API errors keep their status and useful message when sent as JSON", () => {
  const error = new ApiError(403, "You do not have permission to perform this action");

  assert.deepEqual(JSON.parse(JSON.stringify(error)), {
    statusCode: 403,
    data: null,
    message: "You do not have permission to perform this action",
    success: false,
    errors: [],
  });
});
