# FlagPilot Dashboard

React and Vite frontend for the FlagPilot API.

## Setup

1. Copy `.env.example` to `.env` and set `VITE_API_URL` to the backend base URL.
2. Install and run:

   ```bash
   npm ci
   npm run dev
   ```

## Main pages

- `/login` and `/register`: email/password authentication.
- `/dashboard`: feature flags, environment selection, rollout, targeting, evaluation preview and flag history.
- `/analytics`: project/environment-scoped analytics.
- `/logs`: SDK event logs.
- `/activity`: project audit history.
- `/developers`: SDK keys, setup instructions, team invitations and Production approvals.
- `/invite/accept`: accept a project invitation.

The independent SDK consumer application is in `Test_web/consumer-test-app`.
