import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveProjectRole,
  canManageProjectMember,
} from "../src/utils/projectRole.js";
import { requireRole } from "../src/middlewares/rbac.middleware.js";
import { ApiError } from "../src/utils/ApiError.js";

const project = {
  ownerId: "owner-1",
  members: [
    { userId: "admin-1", role: "admin" },
    { userId: "developer-1", role: "developer" },
    { userId: "viewer-1", role: "viewer" },
  ],
};

test("project role resolution is authoritative and distinguishes all four roles", () => {
  assert.equal(resolveProjectRole(project, "owner-1"), "owner");
  assert.equal(resolveProjectRole(project, "admin-1"), "admin");
  assert.equal(resolveProjectRole(project, "developer-1"), "developer");
  assert.equal(resolveProjectRole(project, "viewer-1"), "viewer");
  assert.equal(resolveProjectRole(project, "unknown-user"), null);
});

test("ambiguous or invalid membership fails closed", () => {
  assert.equal(resolveProjectRole({ ...project, members: [...project.members, { userId: "developer-1", role: "admin" }] }, "developer-1"), null);
  assert.equal(resolveProjectRole({ ...project, members: [{ userId: "broken-user", role: "owner" }] }, "broken-user"), null);
  assert.equal(resolveProjectRole(null, "owner-1"), null);
  assert.equal(resolveProjectRole(project, null), null);
});

test("Owner can manage any supported member role", () => {
  for (const role of ["admin", "developer", "viewer"]) {
    assert.equal(canManageProjectMember("owner", role), true);
  }
});

test("Admin can manage Developer and Viewer but not Admin", () => {
  assert.equal(canManageProjectMember("admin", "developer"), true);
  assert.equal(canManageProjectMember("admin", "viewer"), true);
  assert.equal(canManageProjectMember("admin", "admin"), false);
});

test("Developer and Viewer cannot manage project membership", () => {
  for (const actorRole of ["developer", "viewer", "unknown"]) {
    assert.equal(canManageProjectMember(actorRole, "developer"), false);
    assert.equal(canManageProjectMember(actorRole, "viewer"), false);
  }
});

test("requireRole uses the project role, not the user/JWT role", () => {
  const middleware = requireRole(["owner"]);
  const req = { user: { role: "owner" }, project: { _id: "p1" }, projectRole: "viewer" };
  assert.throws(() => middleware(req, {}, () => {}), (error) => error instanceof ApiError && error.statusCode === 403);
});

test("requireRole fails when project authorization context is absent", () => {
  const middleware = requireRole(["admin"]);
  assert.throws(() => middleware({ user: { role: "admin" } }, {}, () => {}), (error) => error instanceof ApiError && error.statusCode === 403);
});

test("removing a project membership removes access without changing other project roles", () => {
  const firstProject = {
    ownerId: "owner-1",
    members: [{ userId: "member-1", role: "developer" }],
  };
  const secondProject = {
    ownerId: "owner-2",
    members: [{ userId: "member-1", role: "viewer" }],
  };

  const updatedFirstProject = {
    ...firstProject,
    members: firstProject.members.filter((member) => member.userId !== "member-1"),
  };

  assert.equal(resolveProjectRole(updatedFirstProject, "member-1"), null);
  assert.equal(resolveProjectRole(secondProject, "member-1"), "viewer");
});
