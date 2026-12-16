import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { verifyAccessToken } from "../utils/jwtTokens.js";

export const protect = asyncHandler(async (req, _res, next) => {
  const authHeader = req.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";

  if (!token) {
    throw new ApiError(401, "Please log in to access this route");
  }

  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch {
    throw new ApiError(401, "Access token is invalid or expired");
  }

  const user = await User.findById(decoded.sub);
  if (!user || Number(decoded.authVersion) !== Number(user.authVersion || 0)) {
    throw new ApiError(401, "Your session has expired. Please log in again");
  }

  user.password = undefined;
  req.user = user;
  next();
});
