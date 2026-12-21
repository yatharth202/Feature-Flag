import "dotenv/config";
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import * as z from "zod/v4";

const API_URL = process.env.FLAGPILOT_API_URL;
const MCP_SERVICE_KEY = process.env.FLAGPILOT_MCP_SERVICE_KEY;
const PROJECT_ID = process.env.FLAGPILOT_PROJECT_ID;

console.log("MCP API URL:", API_URL);
console.log("MCP service key loaded:", Boolean(MCP_SERVICE_KEY));
console.log("Project ID loaded:", Boolean(PROJECT_ID));

function createFlagPilotServer() {

  const server = new McpServer({
    name: "flagpilot",
    version: "1.0.0",
  });

server.registerTool(
  "list_feature_flags",
  {
    description: "Get feature flags from the selected FlagPilot project.",
    inputSchema: z.object({
      environment: z.enum(["dev", "prod"]).optional(),
    }),
  },
  async ({ environment }) => {
    try {
      checkConfiguration();

      const url = new URL("/api/v1/feature-flags/mcp", API_URL);

      if (environment) {
        url.searchParams.set("environment", environment);
      }

      const response = await fetch(url, {
        method: "GET",
        headers: {
          "x-flagpilot-mcp-key": MCP_SERVICE_KEY,
          "x-flagpilot-project-id": PROJECT_ID,
        },
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Failed to fetch feature flags.");
      }

      if (!Array.isArray(result.data)) {
        throw new Error("Invalid response from FlagPilot API.");
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: error.message,
          },
        ],
      };
    }
  }
);



server.registerTool(
  "get_feature_flag_details",
  {
    description: "Get complete details of a specific feature flag.",
    inputSchema: z.object({
      key: z.string().min(1),
      environment: z.enum(["dev", "prod"]),
    }),
  },
  async ({ key, environment }) => {
    try {
      checkConfiguration();

      const url = new URL("/api/v1/feature-flags", API_URL);
      url.searchParams.set("environment", environment);

      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${ACCESS_TOKEN}`,
          "x-flagpilot-project-id": PROJECT_ID,
        },
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Failed to fetch feature flags.");
      }

      if (!Array.isArray(result.data)) {
        throw new Error("Invalid response from FlagPilot API.");
      }

      const flag = result.data.find(
        (item) => item.key === key
      );

      if (!flag) {
        throw new Error(
          `Feature flag '${key}' not found in ${environment}.`
        );
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(flag, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: error.message,
          },
        ],
      };
    }
  }
);


server.registerTool(
  "get_flag_anomalies",
  {
    description: "Analyze feature flag performance and detect anomalies over the last 7 days.",
    inputSchema: z.object({
      key: z.string().min(1).max(120),
      environment: z.enum(["dev", "prod"]),
    }),
  },
  async ({ key, environment }) => {
    try {
      checkConfiguration();

      const url = new URL("/api/v1/analytics/mcp/anomalies", API_URL);
      url.searchParams.set("key", key.trim().toLowerCase());
      url.searchParams.set("environment", environment);

      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${ACCESS_TOKEN}`,
          "x-flagpilot-project-id": PROJECT_ID,
        },
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Failed to fetch flag anomalies.");
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: error.message }],
      };
    }
  }
);


server.registerTool(
  "investigate_flag_release",
  {
    description: "Investigate a feature flag release using performance anomalies and audit log changes over the last 14 days.",
    inputSchema: z.object({
      key: z.string().min(1).max(120),
      environment: z.enum(["dev", "prod"]),
    }),
  },
  async ({ key, environment }) => {
    try {
      checkConfiguration();

      const url = new URL("/api/v1/analytics/mcp/investigation", API_URL);
      url.searchParams.set("key", key.trim().toLowerCase());
      url.searchParams.set("environment", environment);

      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${ACCESS_TOKEN}`,
          "x-flagpilot-project-id": PROJECT_ID,
        },
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Failed to investigate flag release.");
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: error.message }],
      };
    }
  }
);


server.registerTool(
  "flagpilot_ping",
  {
    description: "Check whether FlagPilot MCP server is working.",
    inputSchema: z.object({}),
  },
  async () => {
    return {
      content: [
        {
          type: "text",
          text: "FlagPilot MCP connection successful!",
        },
      ],
    };
  }
);

  return server;
}

// Shared configuration validation
function checkConfiguration() {
  if (!API_URL || !MCP_SERVICE_KEY || !PROJECT_ID) {
    throw new Error("Missing FlagPilot environment configuration.");
  }
}




// Create the remote MCP handler
const handler = createMcpHandler(() => createFlagPilotServer());

// Convert the MCP handler into a Node.js HTTP handler
const handleMcp = toNodeHandler(handler);

const PORT = process.env.PORT || 3001;
const MCP_ACCESS_TOKEN = process.env.MCP_ACCESS_TOKEN;

if (!MCP_ACCESS_TOKEN) {
  throw new Error("MCP_ACCESS_TOKEN is required");
}

const expectedToken = Buffer.from(MCP_ACCESS_TOKEN);

const httpServer = createServer((req, res) => {

  // Health check
if (req.method === "GET" && req.url?.split("?")[0] === "/health") {
    res.writeHead(200, {
      "Content-Type": "application/json"
    });

    res.end(JSON.stringify({
      status: "ok",
      service: "FlagPilot MCP Server"
    }));

    return;
  }

  // Only expose the MCP endpoint
  if (req.url?.split("?")[0] !== "/mcp") {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  // Authenticate external MCP clients
  const authorization = req.headers.authorization || "";
  const suppliedToken = Buffer.from(
    authorization.replace(/^Bearer\s+/i, "")
  );

  const validToken =
    /^Bearer\s+\S+$/i.test(authorization) &&
    suppliedToken.length === expectedToken.length &&
    timingSafeEqual(suppliedToken, expectedToken);

  if (!validToken) {
    res.writeHead(401, {
      "Content-Type": "application/json",
      "WWW-Authenticate": "Bearer"
    });

    res.end(JSON.stringify({
      error: "Unauthorized"
    }));

    return;
  }

  // Forward the request to the MCP handler
  handleMcp(req, res);
});

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`FlagPilot MCP running on port ${PORT}`);
});