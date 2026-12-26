# FlagPilot

<p align="center">
  <strong>AI-powered feature flag management for controlled releases.</strong>
  <br />
  Ship features progressively, target the right users, monitor release signals, and investigate changes with an AI-assisted workflow.
</p>

<p align="center">
  <a href="https://github.com/yatharth202/Feature-Flag"><img src="https://img.shields.io/badge/Project-FlagPilot-635BFF" alt="FlagPilot" /></a>
  <img src="https://img.shields.io/badge/Node.js-22+-339933?logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/MongoDB-Mongoose-47A248?logo=mongodb&logoColor=white" alt="MongoDB" />
  <img src="https://img.shields.io/badge/AI-Gemini-8E75B2" alt="Gemini" />
  <img src="https://img.shields.io/badge/Protocol-MCP-444444" alt="MCP" />
</p>

## Overview

FlagPilot is a multi-project feature-flag platform built to help teams control feature exposure independently of application deployments. It supports Development and Production environments, user and attribute-based targeting, percentage rollouts, audit history, and an SDK for integrating evaluations into JavaScript applications.

FlagPilot also includes an AI agent powered by **Gemini Function Calling** and **Model Context Protocol (MCP)**. The agent can inspect flag configurations, review audit history, investigate release signals, detect analytics anomalies, and prepare controlled Development changes that require explicit approval before execution.

## Live links

| Resource | Link |
|---|---|
| Live website | [FlagPilot Dashboard](https://feature-flag-ashy.vercel.app/) |
| Integration demo | [Try the integration demo](https://feature-flag-1tsy.vercel.app/) |
| npm SDK | [@flagpilot-platform/client](https://www.npmjs.com/package/@flagpilot-platform/client) |
| Repository | [GitHub](https://github.com/yatharth202/Feature-Flag) |

> The links above are the deployed website and integration demo. Availability depends on the hosting service.

## Why FlagPilot?

Traditional feature releases often require a new deployment or a code change to control who sees a feature. Feature flags separate release decisions from application deployments.

With FlagPilot, teams can:

- Release a feature to a controlled percentage of users.
- Target users by ID, role, or application attributes.
- Keep Development and Production flag configurations separate.
- Review changes through audit logs and flag version history.
- Monitor exposure and conversion events.
- Use an AI agent to investigate release behavior and analytics signals.
- Integrate flag evaluation into JavaScript applications using the published SDK.

## Key capabilities

### Feature flag management

- Create and manage flags with typed values: boolean, string, number, and JSON.
- Enable or disable a flag independently of application deployment.
- Configure a default value and the value returned when targeting succeeds.
- Maintain separate Development and Production configurations.
- Organize flags inside isolated projects.

### Targeting and evaluation

FlagPilot evaluates a flag using a defined sequence:

1. Verify that the flag exists and matches the requested environment.
2. Check whether the flag is globally enabled.
3. Apply explicit user ID targeting.
4. Apply explicit role targeting.
5. Evaluate configured attribute rules.
6. Apply percentage rollout to eligible users.

All configured attribute rules must match (AND logic). A failed attribute rule does not get overridden by percentage rollout. A stable user ID is required for percentage-based rollout evaluation.

### Controlled rollouts

- Gradually increase or decrease the percentage of users receiving a feature.
- Apply production rollout safeguards.
- By default, production rollout increases are limited to **25 percentage points per step**.
- Enforce a **15-minute cooldown** between production rollout increases.
- Allow decreases for faster mitigation.

### Analytics and release investigation

The platform accepts exposure and conversion events through the SDK and provides analytics endpoints used by the AI/MCP workflows.

- Compare exposure, usage, and conversion trends.
- Inspect anomalies over a recent analytics window.
- Investigate a flag release alongside audit-log changes.
- Use event IDs to support idempotent conversion tracking.

### AI agent and MCP integration

FlagPilot includes an AI assistant built around Gemini Function Calling and MCP tools. It can use platform data to help with:

- Listing flags and inspecting flag configuration.
- Reviewing flag audit history and version history.
- Investigating release behavior.
- Detecting analytics anomalies.
- Producing evidence-based release recommendations.
- Preparing Development change proposals.

The MCP server exposes tools to connected AI clients and authenticates requests with a bearer token. The agent is designed to use tool results rather than inventing flag configurations or evaluation outcomes.

### Approval-gated changes

AI-generated changes are not applied just because the model suggests them. Development change proposals follow an approval workflow. The backend validates the authenticated user, project membership, role permissions, proposal expiry, and current flag settings before executing an approved change.

## Architecture

```text
                   ┌──────────────────────────┐
                   │       React Frontend     │
                   │    Dashboard & Projects  │
                   └────────────┬─────────────┘
                                │ REST API
                                ▼
┌──────────────────┐   ┌──────────────────────────┐
│ JavaScript Apps  │──▶│     Express API          │
│ FlagPilot SDK    │   │ Auth, Projects, Flags,    │
│ Evaluate & Track │   │ Targeting, Audit, Metrics│
└──────────────────┘   └────────────┬─────────────┘
                                    │
                                    ▼
                          ┌──────────────────────┐
                          │       MongoDB        │
                          │ Projects, Flags,     │
                          │ Events, Audit History│
                          └──────────────────────┘

          ┌──────────────────────┐
          │ Gemini AI Agent      │
          │ Function Calling     │
          └──────────┬───────────┘
                     │ MCP Client
                     ▼
          ┌──────────────────────┐
          │ FlagPilot MCP Server │
          │ Authenticated Tools  │
          └──────────┬───────────┘
                     │
                     ▼
                FlagPilot API
```

## Tech stack

| Area | Technologies |
|---|---|
| Frontend | React 19, Vite, React Router, Tailwind CSS, Axios, Recharts |
| Backend | Node.js, Express 5, JavaScript ES Modules |
| Database | MongoDB, Mongoose |
| Authentication | JWT access tokens, refresh tokens, role-based access control |
| AI | Google Gemini API, Function Calling |
| Agent connectivity | Model Context Protocol (MCP) |
| SDK | JavaScript, native Fetch API, npm |
| Deployment | Vercel (frontend), Render (backend) |

## Repository structure

```text
Feature-Flag/
├── backend/
│   ├── scripts/              # Database migration and index scripts
│   ├── src/
│   │   ├── config/           # Application configuration
│   │   ├── controllers/      # Request handlers
│   │   ├── middlewares/      # Authentication and request middleware
│   │   ├── models/           # Mongoose models
│   │   ├── routes/           # API routes
│   │   ├── services/         # Business logic
│   │   ├── utils/            # Shared utilities
│   │   ├── app.js
│   │   └── server.js
│   ├── test/
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── api/
│   │   ├── components/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── pages/
│   │   └── utils/
│   └── .env.example
├── mcp-server/
│   ├── src/
│   │   └── index.js          # MCP server and tool definitions
│   └── agent.js              # Gemini agent using MCP tools
├── sdk/
│   ├── src/
│   │   └── index.js
│   └── README.md              # Full SDK usage documentation
└── render.yaml
```

## Getting started

### Prerequisites

- Node.js 22 or later for the application.
- MongoDB (local instance or MongoDB Atlas).
- npm.
- A Google Gemini API key for the AI agent.

### 1. Clone the repository

```bash
git clone https://github.com/yatharth202/Feature-Flag.git
cd Feature-Flag
```

### 2. Configure and run the backend

```bash
cd backend
npm install
```

Create a `.env` file using the example:

```bash
cp .env.example .env
```

Set the required values in `.env`:

```env
PORT=8000
MONGODB_URI=mongodb://127.0.0.1:27017/feature_flag_platform
JWT_SECRET=replace-with-a-random-secret-at-least-32-characters-long
JWT_REFRESH_SECRET=use-a-different-random-secret-at-least-32-characters-long
FRONTEND_ORIGIN=http://localhost:5173
NODE_ENV=development
MONGODB_ALLOW_NON_TRANSACTIONAL_DEV=true
TRUST_PROXY=0
```

Use two different, randomly generated JWT secrets. Do not commit your real `.env` file or production credentials.

Start the backend:

```bash
npm run dev
```

The backend runs on `http://localhost:8000` by default. Its health endpoint is:

```text
GET http://localhost:8000/health
```

### 3. Configure and run the frontend

Open another terminal:

```bash
cd frontend
npm install
```

Create `frontend/.env`:

```env
VITE_API_URL=http://localhost:8000
```

Start the Vite development server:

```bash
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

### 4. Configure the MCP server

The MCP server connects to the deployed or self-hosted FlagPilot API. Create `mcp-server/.env` and configure:

```env
PORT=3001
FLAGPILOT_API_URL=http://localhost:8000
FLAGPILOT_ACCESS_TOKEN=your_flagpilot_management_access_token
FLAGPILOT_PROJECT_ID=your_project_id
MCP_ACCESS_TOKEN=your_mcp_client_bearer_token
```

Install dependencies:

```bash
cd mcp-server
npm install
```

Start the MCP server:

```bash
node src/index.js
```

The server exposes its health check at `/health` and the authenticated MCP endpoint at `/mcp`.

### 5. Run the Gemini agent

Create `mcp-server/.env` or extend the existing file with:

```env
GEMINI_API_KEY=your_gemini_api_key
```

Run the agent from the `mcp-server` directory:

```bash
node agent.js
```

The terminal agent connects to the MCP server over stdio and makes the MCP tools available to Gemini through Function Calling.

## Using the JavaScript SDK

FlagPilot publishes a JavaScript SDK on npm.

### Install

```bash
npm install @flagpilot-platform/client
```

### Initialize

```javascript
import { FlagPilotClient } from "@flagpilot-platform/client";

const flags = new FlagPilotClient({
  clientKey: "fp_dev_YOUR_DEVELOPMENT_KEY",
  environment: "dev",
  user: {
    id: "customer-123",
    attributes: {
      plan: "pro",
      country: "IN",
    },
  },
});
```

Use the Development or Production public client key generated for your project.

### Evaluate a feature flag

```javascript
const decision = await flags.evaluate("new_checkout");

if (decision.reason !== "SDK_ERROR" && decision.reason !== "FLAG_NOT_FOUND") {
  if (decision.enabled) {
    // Render the new checkout experience.
  } else {
    // Render the default checkout experience.
  }
}
```

### Track exposure and conversion

```javascript
const decision = await flags.evaluate("new_checkout");

if (decision.reason !== "SDK_ERROR" && decision.reason !== "FLAG_NOT_FOUND") {
  // Track exposure after displaying the selected experience.
  await flags.trackEvent({
    flagKey: "new_checkout",
    event: "exposure",
    variant: decision.variant,
  });
}

// Track conversion only after the user's action succeeds.
await flags.trackEvent({
  flagKey: "new_checkout",
  event: "conversion",
  eventId: "purchase-12345",
});
```

The SDK does not send analytics events automatically. Your application decides when an exposure or conversion has actually occurred.

For environment switching, caching, timeout behavior, error handling, and the complete API reference, see the [SDK documentation](sdk/README.md).

## Production configuration

The backend's `.env.example` documents the available configuration. Important production settings include:

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Access-token signing secret |
| `JWT_REFRESH_SECRET` | Separate refresh-token signing secret |
| `FRONTEND_ORIGIN` | Allowed frontend origin |
| `NODE_ENV` | Runtime environment |
| `TRUST_PROXY` | Reverse-proxy configuration |
| `REFRESH_COOKIE_SAME_SITE` | Refresh-cookie SameSite policy |
| `PROD_ROLLOUT_MAX_STEP` | Maximum production rollout increase (default: 25 percentage points) |
| `PROD_ROLLOUT_COOLDOWN_MS` | Production rollout increase cooldown (default: 900000 ms) |
| `RESEND_API_KEY` | Optional invitation email delivery |
| `EMAIL_FROM` | Sender identity for invitation emails |
| `INVITATION_TTL_HOURS` | Invitation expiry duration |

Keep secrets in your hosting provider's environment configuration. Never expose management tokens, JWT secrets, database credentials, or Gemini API keys in frontend variables.

## Testing

Run the backend test suite:

```bash
cd backend
npm test
```

Run the frontend test suite:

```bash
cd frontend
npm test
```

Run the SDK test suite:

```bash
cd sdk
npm test
```

Build the frontend:

```bash
cd frontend
npm run build
```

## Security notes

- Keep management access tokens and server secrets on the server.
- Use project-scoped permissions when managing flags and project resources.
- Use public client keys only for SDK evaluation and event ingestion; they do not grant dashboard management access.
- Do not use SDK-supplied user attributes as authorization for your own application's private APIs.
- Use HTTPS and production-grade MongoDB configuration when deploying.
- Review and approve AI-proposed changes before execution.

## Current limitations

FlagPilot is an actively developed project. Before using it for critical production releases, validate the deployment configuration, permissions, rollout safeguards, analytics instrumentation, and failure behavior in your own environment. Analytics quality depends on applications sending correctly timed exposure and conversion events.

## Author

**Yatharth Patel**  
Agentic AI Developer | Backend Engineer

- GitHub: [@yatharth202](https://github.com/yatharth202)
- LinkedIn: [Connect on LinkedIn](https://linkedin.com/in/yatharth-patel-07840a209)
- npm: [@flagpilot-platform/client](https://www.npmjs.com/package/@flagpilot-platform/client)

---

<p align="center">
  Built to make feature releases more controlled, observable, and easier to investigate.
</p>
