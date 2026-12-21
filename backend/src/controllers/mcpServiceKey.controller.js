import { randomBytes, createHash } from "node:crypto";
import { Project } from "../models/project.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const createMcpServiceKey = asyncHandler(async (req, res) => {
  if (req.projectRole !== "owner") {
    throw new ApiError(403, "Only the project owner can manage MCP service credentials");
  }

  const serviceKey = "fp_mcp_" + randomBytes(32).toString("hex");
  req.project.mcpServiceKeyHash = createHash("sha256").update(serviceKey).digest("hex");
  await req.project.save();

  return res.status(201).json(
    new ApiResponse(201, { serviceKey }, "MCP service key created. Store it securely; it will not be shown again.")
  );
});

export const revokeMcpServiceKey = asyncHandler(async (req, res) => {
  if (req.projectRole !== "owner") {
    throw new ApiError(403, "Only the project owner can revoke MCP service credentials");
  }

  req.project.mcpServiceKeyHash = null;
  await req.project.save();

  return res.status(200).json(
    new ApiResponse(200, { revoked: true }, "MCP service key revoked")
  );
});
