/** Query all non-archived projects a user can access. */
export const buildAccessibleProjectsFilter = (userId) => {
  if (!userId) throw new TypeError("userId is required");
  return {
    archivedAt: null,
    $or: [{ ownerId: userId }, { "members.userId": userId }],
  };
};


export const resolvePreferredProjectId = (user) => user?.defaultProjectId || user?.projectId || null;


export const resolveRequestedProjectId = (headerValue, user) => {
  const selected = typeof headerValue === "string" ? headerValue.trim() : "";
  return selected || resolvePreferredProjectId(user);
};

export const putPreferredProjectFirst = (projects, user) => {
  const preferredId = String(resolvePreferredProjectId(user) || "");
  if (!preferredId) return projects;

  return [...projects].sort((first, second) => {
    if (String(first.id) === preferredId) return -1;
    if (String(second.id) === preferredId) return 1;
    return 0;
  });
};
