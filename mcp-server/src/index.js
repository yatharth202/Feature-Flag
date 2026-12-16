
import "dotenv/config";

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

// Backend configuration
const API_URL = process.env.FLAGPILOT_API_URL;
const ACCESS_TOKEN = process.env.FLAGPILOT_ACCESS_TOKEN;
const PROJECT_ID = process.env.FLAGPILOT_PROJECT_ID;

// Create MCP server
const server = new McpServer({
  name: "flagpilot",
  version: "0.1.0",
});

// Shared configuration validation
function checkConfiguration() {
  if (!API_URL || !ACCESS_TOKEN || !PROJECT_ID) {
    throw new Error("Missing FlagPilot environment configuration.");
  }
}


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

      const url = new URL("/api/v1/feature-flags", API_URL);

      if (environment) {
        url.searchParams.set("environment", environment);
      }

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

      const url = new URL("/api/v1/analytics/anomalies", API_URL);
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

      const url = new URL("/api/v1/analytics/investigation", API_URL);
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

// Start MCP server
void serveStdio(() => server);

console.error("FlagPilot MCP server started!");
