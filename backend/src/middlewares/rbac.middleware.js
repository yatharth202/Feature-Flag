import { ApiError } from "../utils/ApiError.js";

export const requireRole = (allowedRoles) => {
  return (req, _res, next) => {
    if (!req.user) {
      throw new ApiError(401, "Not authenticated");
    }

    if (!req.projectRole || !allowedRoles.includes(req.projectRole)) {
      throw new ApiError(403, "You do not have permission to perform this action");
    }

    next();
  };
};
