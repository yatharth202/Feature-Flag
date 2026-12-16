import jwt from "jsonwebtoken";
import { createHash } from "node:crypto";


export const issueAccessToken = (userId, authVersion = 0) => {
  return jwt.sign(
    { authVersion },
    process.env.JWT_SECRET,
    { subject: String(userId), expiresIn: "15m" }
  );
};

export const issueRefreshToken = (userId, authVersion = 0) => {
  return jwt.sign(
    { authVersion },
    process.env.JWT_REFRESH_SECRET,
    { subject: String(userId), expiresIn: "7d" }
  );
};

export const verifyAccessToken = (token) => {
  return jwt.verify(token, process.env.JWT_SECRET);
};

export const verifyRefreshToken = (token) => {
  return jwt.verify(token, process.env.JWT_REFRESH_SECRET);
};

// Store only a hash of the refresh token in MongoDB.
export const hashRefreshToken = (token) => {
  return createHash("sha256").update(token).digest("hex");
};
