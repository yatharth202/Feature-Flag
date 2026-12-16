import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { User } from "../src/models/user.model.js";
import { Project } from "../src/models/project.model.js";
import { FeatureFlag } from "../src/models/featureFlag.model.js";
import { ApprovalRequest } from "../src/models/approvalRequest.model.js";
import { ProjectInvitation } from "../src/models/projectInvitation.model.js";
import { Analytics } from "../src/models/analytics.model.js";
import { AuditLog } from "../src/models/auditLog.model.js";

const hasIndex = (model, fields, options = {}) => {
  return model.schema.indexes().some(([keys, indexOptions]) => {
    const sameFields = JSON.stringify(keys) === JSON.stringify(fields);
    return sameFields && Object.entries(options).every(([key, value]) => {
      return JSON.stringify(indexOptions[key]) === JSON.stringify(value);
    });
  });
};

test("user model stores password sessions and keeps project selection separate from access", () => {
  assert.equal(User.schema.path("password").isRequired, true);
  assert.equal(User.schema.path("password").options.select, false);
  assert.equal(User.schema.path("refreshToken").options.select, false);
  assert.equal(User.schema.path("googleId"), undefined);
  assert.equal(User.schema.path("role"), undefined);
  assert.equal(User.schema.path("defaultProjectId").options.ref, "Project");
  assert.equal(User.schema.path("projectId").options.ref, "Project");
});

test("project model has separate public keys and project-level member roles", () => {
  const firstProject = new Project({ ownerId: new mongoose.Types.ObjectId() });
  const secondProject = new Project({ ownerId: new mongoose.Types.ObjectId() });

  assert.match(firstProject.devClientKey, /^fp_dev_/);
  assert.match(firstProject.prodClientKey, /^fp_prod_/);
  assert.notEqual(firstProject.devClientKey, secondProject.devClientKey);
  assert.equal(hasIndex(Project, { devClientKey: 1 }, { unique: true }), true);
  assert.equal(hasIndex(Project, { prodClientKey: 1 }, { unique: true }), true);
  assert.deepEqual(Project.schema.path("members").schema.path("role").enumValues, ["admin", "developer", "viewer"]);
});

test("feature flags are unique by project, key and environment", () => {
  assert.equal(FeatureFlag.schema.path("projectId").isRequired, true);
  assert.deepEqual(FeatureFlag.schema.path("type").enumValues, ["boolean", "string", "number", "json"]);
  assert.equal(
    hasIndex(FeatureFlag, { projectId: 1, key: 1, environment: 1 }, { unique: true, name: "project_key_environment_unique" }),
    true
  );
});

test("approval and invitation records remain project-scoped", () => {
  assert.equal(ApprovalRequest.schema.path("projectId").options.ref, "Project");
  assert.equal(ApprovalRequest.schema.path("flagId").options.ref, "FeatureFlag");
  assert.equal(ProjectInvitation.schema.path("projectId").options.ref, "Project");
  assert.equal(ProjectInvitation.schema.path("tokenHash").options.select, false);
  assert.equal(
    hasIndex(ProjectInvitation, { projectId: 1, email: 1 }, {
      unique: true,
      name: "one_pending_invitation_per_project_email",
      partialFilterExpression: { status: "pending" },
    }),
    true
  );
});

test("analytics records are project-scoped and deduplicate SDK event IDs", () => {
  assert.equal(Analytics.schema.path("projectId").isRequired, true);
  assert.equal(Analytics.schema.options.timestamps, true);
  assert.equal(hasIndex(Analytics, { projectId: 1, eventId: 1 }, { unique: true, name: "project_event_id_unique" }), true);
});

test("audit records exclude removed integrations, support flag deletion and reject updates", async () => {
  assert.ok(AuditLog.schema.path("action").enumValues.includes("DELETE_FLAG"));
  assert.deepEqual(AuditLog.schema.path("entityType").enumValues, [
    "feature_flag", "project", "project_member", "client_key", "approval_request", "project_invitation",
  ]);
  await assert.rejects(
    AuditLog.updateOne({ _id: new mongoose.Types.ObjectId() }, { $set: { action: "UPDATE_SETTINGS" } }).exec(),
    /append-only/
  );
  await assert.rejects(
    AuditLog.deleteMany({}).exec(),
    /append-only/
  );
});
