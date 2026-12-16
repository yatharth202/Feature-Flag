import { User } from "../models/user.model.js";
import { Project } from "../models/project.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import {issueAccessToken,issueRefreshToken,verifyRefreshToken,hashRefreshToken,} from "../utils/jwtTokens.js";
import {setRefreshCookie,clearRefreshCookie,readRefreshCookieValue,} from "../utils/authCookie.js";

const getRefreshToken = (req) => readRefreshCookieValue(req.headers.cookie);

const getEmail = (value) => {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
};

const makeUserResponse = (user, extra = {}) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  ...extra,
});

export const register = asyncHandler(async (req, res) => {
  const { name, password } = req.body || {};
  const email = getEmail(req.body?.email);
  const cleanName = typeof name === "string" ? name.trim() : "";

  if (!cleanName || !email || !password) {
    throw new ApiError(400, "Name, email and password are required");
  }

  if (cleanName.length > 80 || email.length > 254) {
    throw new ApiError(400, "Name or email is too long");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(400, "Invalid email format");
  }

  if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    throw new ApiError(400, "Password must be at least 8 characters and no longer than 72 bytes");
  }

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new ApiError(409, "User already exists");
  }

  // Password hashing happens in the User model before the user is saved.
  const user = await User.create({ name: cleanName, email, password });
  let project;

  let accessToken;
  let refreshToken;

  try {
    // Every new account gets its own first project.
    project = await Project.create({
      ownerId: user._id,
      name: `${cleanName}'s project`,
    });

    user.defaultProjectId = project._id;
    user.projectId = project._id; // Kept for existing project code and old records.

    accessToken = issueAccessToken(user._id, user.authVersion);
    refreshToken = issueRefreshToken(user._id, user.authVersion);
    user.refreshToken = hashRefreshToken(refreshToken);
    await user.save();
  } catch (error) {
    // Do not leave an account behind when its first project cannot be created.
    if (project) await Project.deleteOne({ _id: project._id }).catch(() => {});
    await User.deleteOne({ _id: user._id }).catch(() => {});
    throw error;
  }

  setRefreshCookie(res, refreshToken);

  return res.status(201).json(
    new ApiResponse(
      201,
      {
        user: makeUserResponse(user, { role: "owner", projectId: project._id }),
        accessToken,
      },
      "User registered successfully"
    )
  );
});

export const login = asyncHandler(async (req, res) => {
  const email = getEmail(req.body?.email);
  const password = req.body?.password;

  if (!email || email.length > 254 || typeof password !== "string" || password.length === 0) {
    throw new ApiError(400, "Email and password are required");
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new ApiError(400, "Password is too long");
  }

  const user = await User.findOne({ email }).select("+password");
  if (!user || !(await user.comparePassword(password))) {
    throw new ApiError(401, "Invalid email or password");
  }

  // A new login invalidates access tokens from the previous session.
  user.authVersion = Number(user.authVersion || 0) + 1;

  const accessToken = issueAccessToken(user._id, user.authVersion);
  const refreshToken = issueRefreshToken(user._id, user.authVersion);
  user.refreshToken = hashRefreshToken(refreshToken);
  await user.save();

  setRefreshCookie(res, refreshToken);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        user: makeUserResponse(user, { projectId: user.defaultProjectId || user.projectId || null }),
        accessToken,
      },
      "Login successful"
    )
  );
});

export const refreshAccessToken = asyncHandler(async (req, res) => {
  const refreshToken = getRefreshToken(req);
  if (!refreshToken) {
    clearRefreshCookie(res);
    throw new ApiError(401, "Please log in again");
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch {
    clearRefreshCookie(res);
    throw new ApiError(401, "Refresh token is invalid or expired");
  }

  const user = await User.findById(decoded.sub).select("+refreshToken");
  const tokenMatches = user && user.refreshToken === hashRefreshToken(refreshToken);
  const sessionMatches = user && Number(decoded.authVersion) === Number(user.authVersion || 0);

  if (!user || !tokenMatches || !sessionMatches) {
    clearRefreshCookie(res);
    throw new ApiError(401, "Session expired. Please log in again");
  }

  // The refresh token stays valid for its seven-day lifetime. We issue a new
  // short-lived access token without adding a token-rotation system.
  const accessToken = issueAccessToken(user._id, user.authVersion);

  return res.status(200).json(
    new ApiResponse(200, { accessToken }, "Session restored")
  );
});

export const logout = asyncHandler(async (req, res) => {
  const refreshToken = getRefreshToken(req);

  if (refreshToken) {
    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      decoded = null;
    }

    if (decoded) {
      await User.updateOne(
        {
          _id: decoded.sub,
          refreshToken: hashRefreshToken(refreshToken),
          authVersion: decoded.authVersion,
        },
        {
          $unset: { refreshToken: 1 },
          $inc: { authVersion: 1 },
        }
      );
    }
  }

  clearRefreshCookie(res);
  return res.status(200).json(new ApiResponse(200, null, "Logged out"));
});
