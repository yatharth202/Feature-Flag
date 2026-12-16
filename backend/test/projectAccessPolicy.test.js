import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAccessibleProjectsFilter,
  resolvePreferredProjectId,
  resolveRequestedProjectId,
  putPreferredProjectFirst,
} from "../src/utils/projectAccessPolicy.js";

test("accessible project query includes both owned and member projects", () => {
  const filter = buildAccessibleProjectsFilter("user-1");
  assert.deepEqual(filter, {
    archivedAt: null,
    $or: [{ ownerId: "user-1" }, { "members.userId": "user-1" }],
  });
});

test("default project prefers defaultProjectId and supports legacy projectId", () => {
  assert.equal(resolvePreferredProjectId({ defaultProjectId: "new", projectId: "old" }), "new");
  assert.equal(resolvePreferredProjectId({ projectId: "legacy" }), "legacy");
  assert.equal(resolvePreferredProjectId({}), null);
});

test("explicit project selector takes precedence but does not grant access", () => {
  assert.equal(resolveRequestedProjectId("project-b", { defaultProjectId: "project-a" }), "project-b");
  assert.equal(resolveRequestedProjectId("  ", { defaultProjectId: "project-a" }), "project-a");
  assert.equal(resolveRequestedProjectId(null, { projectId: "legacy" }), "legacy");
});

test("one user can resolve a different role in each project", async () => {
  const { resolveProjectRole } = await import("../src/utils/projectRole.js");
  const userId = "member-1";
  const projectA = { ownerId: "owner-a", members: [{ userId, role: "admin" }] };
  const projectB = { ownerId: "owner-b", members: [{ userId, role: "developer" }] };
  assert.equal(resolveProjectRole(projectA, userId), "admin");
  assert.equal(resolveProjectRole(projectB, userId), "developer");
});

test("saved default project is listed first without changing the other projects' order", () => {
  const projects = [
    { id: "recent-project" },
    { id: "default-project" },
    { id: "older-project" },
  ];

  const ordered = putPreferredProjectFirst(projects, { defaultProjectId: "default-project" });

  assert.deepEqual(ordered.map((project) => project.id), [
    "default-project",
    "recent-project",
    "older-project",
  ]);
  assert.equal(projects[0].id, "recent-project");
});

test("project list order stays unchanged when a user has no saved default", () => {
  const projects = [{ id: "first" }, { id: "second" }];
  assert.equal(putPreferredProjectFirst(projects, {}).length, 2);
  assert.equal(putPreferredProjectFirst(projects, {})[0].id, "first");
});
