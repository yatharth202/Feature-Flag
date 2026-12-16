import test from "node:test";
import assert from "node:assert/strict";
import {
  issueAccessToken,
  issueRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashRefreshToken,
} from "../src/utils/jwtTokens.js";

process.env.JWT_SECRET = "test-access-secret-for-flagpilot";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-for-flagpilot";

const userId = "507f1f77bcf86cd799439011";

test("access token contains the user id and current session version", () => {
  const token = issueAccessToken(userId, 2);
  const decoded = verifyAccessToken(token);

  assert.equal(decoded.sub, userId);
  assert.equal(decoded.authVersion, 2);
});

test("refresh token uses a separate secret and contains the session version", () => {
  const token = issueRefreshToken(userId, 3);
  const decoded = verifyRefreshToken(token);

  assert.equal(decoded.sub, userId);
  assert.equal(decoded.authVersion, 3);
  assert.throws(() => verifyAccessToken(token));
});

test("refresh token hashes are consistent and do not expose the original token", () => {
  const token = "example-refresh-token";
  const firstHash = hashRefreshToken(token);

  assert.equal(firstHash, hashRefreshToken(token));
  assert.notEqual(firstHash, token);
});
