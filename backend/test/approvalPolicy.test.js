import test from "node:test";
import assert from "node:assert/strict";
import {
  getApprovalStalenessViolation,
  isApprovalRequester,
  getApprovalRequestFilter,
  getRejectableApprovalFilter,
  parseApprovalLimit,
} from "../src/utils/approvalPolicy.js";

const version1 = new Date("2026-10-31T10:00:00.000Z");
const version2 = new Date("2026-10-31T10:05:00.000Z");

test("approval is valid when the Production flag is still at the submitted version", () => {
  assert.equal(getApprovalStalenessViolation({ action: "UPDATE_SETTINGS", baseVersion: 4, currentVersion: 4, baseUpdatedAt: version1, currentUpdatedAt: new Date(version1) }), null);
});

test("approval is rejected when the Production flag changed after submission", () => {
  assert.match(getApprovalStalenessViolation({ action: "UPDATE_TARGETING", baseVersion: 4, currentVersion: 5, baseUpdatedAt: version1, currentUpdatedAt: version1 }), /changed after this request/);
  // Version keys catch rapid changes even when updatedAt has the same millisecond value.
  assert.match(getApprovalStalenessViolation({ action: "UPDATE_TARGETING", baseVersion: 4, currentVersion: 5, baseUpdatedAt: version1, currentUpdatedAt: version1 }), /changed after this request/);
});

test("legacy requests without a base version fail closed", () => {
  assert.match(getApprovalStalenessViolation({ action: "TOGGLE_FLAG", baseVersion: null, currentVersion: 3, baseUpdatedAt: version1, currentUpdatedAt: version1 }), /no valid base version/);
});

test("invalid version metadata fails closed", () => {
  assert.match(getApprovalStalenessViolation({ action: "UPDATE_SETTINGS", baseVersion: 3, currentVersion: 3, baseUpdatedAt: "bad-date", currentUpdatedAt: version1 }), /invalid version metadata/);
});

test("Development-to-Production copies use their immutable submitted snapshot", () => {
  assert.equal(getApprovalStalenessViolation({ action: "COPY_TO_ENVIRONMENT", baseVersion: null, currentVersion: 2, baseUpdatedAt: null, currentUpdatedAt: version2 }), null);
});

test("a requester cannot review their own Production change request", () => {
  assert.equal(isApprovalRequester("user-1", "user-1"), true);
  assert.equal(isApprovalRequester({ toString: () => "user-1" }, "user-1"), true);
  assert.equal(isApprovalRequester("user-1", "user-2"), false);
  assert.equal(isApprovalRequester(null, "user-2"), false);
});


test("developers can only see their own approval requests", () => {
  assert.deepEqual(
    getApprovalRequestFilter({ projectId: "project-1", projectRole: "developer", userId: "user-1" }),
    { projectId: "project-1", requestedBy: "user-1" }
  );
});

test("Owners and Admins can see all approval requests in their project", () => {
  assert.deepEqual(
    getApprovalRequestFilter({ projectId: "project-1", projectRole: "owner", userId: "user-1" }),
    { projectId: "project-1" }
  );
  assert.deepEqual(
    getApprovalRequestFilter({ projectId: "project-1", projectRole: "admin", userId: "user-2" }),
    { projectId: "project-1" }
  );
});

test("roles other than Owner and Admin cannot receive the whole project approval list", () => {
  assert.deepEqual(
    getApprovalRequestFilter({ projectId: "project-1", projectRole: "viewer", userId: "user-3" }),
    { projectId: "project-1", requestedBy: "user-3" }
  );
});

test("expired processing approval requests can be rejected but active ones cannot", () => {
  const staleBefore = new Date("2026-11-03T10:00:00.000Z");
  assert.deepEqual(
    getRejectableApprovalFilter({ requestId: "request-1", projectId: "project-1", staleBefore }),
    {
      _id: "request-1",
      projectId: "project-1",
      $or: [
        { status: "pending" },
        { status: "processing", processingAt: { $lte: staleBefore } },
        { status: "processing", processingAt: null },
      ],
    }
  );
});


test("approval list limit uses a default and accepts valid integers only", () => {
  assert.equal(parseApprovalLimit(undefined), 50);
  assert.equal(parseApprovalLimit("1"), 1);
  assert.equal(parseApprovalLimit("100"), 100);
});

test("approval list limit rejects malformed, repeated, fractional and out-of-range values", () => {
  for (const value of ["0", "101", "1.5", "10abc", "", "0x10", "1e2", ["10", "20"], 10, "9007199254740992"]) {
    assert.equal(parseApprovalLimit(value), null);
  }
});
