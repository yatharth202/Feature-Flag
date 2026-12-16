
export const getApprovalStalenessViolation = ({
  action,
  baseVersion,
  currentVersion,
  baseUpdatedAt,
  currentUpdatedAt,
} = {}) => {
  if (action === "COPY_TO_ENVIRONMENT") return null;
  if (!Number.isInteger(baseVersion) || !Number.isInteger(currentVersion)) {
    return "This approval has no valid base version. Ask the Developer to submit it again.";
  }
  if (baseVersion !== currentVersion) {
    return "The Production flag changed after this request was submitted. Ask the Developer to submit a fresh request.";
  }
  if (!baseUpdatedAt || !currentUpdatedAt) {
    return "This approval has no valid version timestamp. Ask the Developer to submit it again.";
  }
  const baseTime = new Date(baseUpdatedAt).getTime();
  const currentTime = new Date(currentUpdatedAt).getTime();
  if (!Number.isFinite(baseTime) || !Number.isFinite(currentTime)) {
    return "This approval has invalid version metadata. Ask the Developer to submit it again.";
  }
  if (baseTime !== currentTime) {
    return "The Production flag changed after this request was submitted. Ask the Developer to submit a fresh request.";
  }
  return null;
};

export const isApprovalRequester = (requestedBy, reviewerId) =>
  Boolean(requestedBy && reviewerId && String(requestedBy) === String(reviewerId));

// Developers can see only their own requests. Owners and Admins review the whole project queue.
export const getApprovalRequestFilter = ({ projectId, projectRole, userId }) => {
  const filter = { projectId };
  if (projectRole !== "owner" && projectRole !== "admin") filter.requestedBy = userId;
  return filter;
};

export const getRejectableApprovalFilter = ({ requestId, projectId, staleBefore }) => ({
  _id: requestId,
  projectId,
  $or: [
    { status: "pending" },
    { status: "processing", processingAt: { $lte: staleBefore } },
    { status: "processing", processingAt: null },
  ],
});

export const parseApprovalLimit = (value) => {
  if (value === undefined) return 50;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;

  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return null;
  return limit;
};
