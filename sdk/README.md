# FlagPilot JavaScript SDK

The SDK lets an external JavaScript application evaluate feature flags and send exposure/conversion events to FlagPilot.

It uses the built-in `fetch` API and has no runtime dependencies.

## Install the local package

The package is not published to npm yet. To test it from this repository:

```bash
cd sdk
npm pack
```

Copy `flagpilot-client-0.2.0.tgz` into your consumer application's folder and install it:

```bash
npm install ./flagpilot-client-0.2.0.tgz
```

After the package is published, it can be installed with `npm install @flagpilot/client`.

## Initialize the SDK

```js
import { FlagPilotClient } from "@flagpilot/client";

const flags = new FlagPilotClient({
  apiBaseUrl: "https://your-flagpilot-api.com/api/v1",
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

Use a stable user ID for the same person between visits. Do not send email addresses, phone numbers or access tokens as user IDs.

## Evaluate a flag

```js
const decision = await flags.evaluate("new_checkout");

if (decision.reason !== "SDK_ERROR" && decision.reason !== "FLAG_NOT_FOUND") {
  if (decision.enabled) {
    // Show the new experience.
  } else {
    // Show the default experience.
  }
}
```

For simple typed values, use:

```js
const showNewCheckout = await flags.getBooleanValue("new_checkout", false);
const bannerText = await flags.getValue("checkout_banner", "Welcome");
```

The fallback is returned when the flag is missing, the API is unavailable, or the value has the wrong type for `getBooleanValue`.

## Identify the user

Call `setUser` after your application signs in a user or when their targeting attributes change:

```js
flags.setUser({
  id: "customer-123",
  attributes: {
    plan: "business",
    country: "IN",
  },
});
```

Changing the user clears cached evaluations.

## Development and Production

Each FlagPilot project has a different public key for Development and Production. Configure both keys if the same SDK instance needs to switch environments:

```js
const flags = new FlagPilotClient({
  apiBaseUrl: "https://your-flagpilot-api.com/api/v1",
  clientKeys: {
    dev: "fp_dev_YOUR_DEVELOPMENT_KEY",
    prod: "fp_prod_YOUR_PRODUCTION_KEY",
  },
  environment: "dev",
  user: { id: "customer-123" },
});

flags.setEnvironment("prod");
```

A client created with only one key cannot switch to the other environment. When a key is rotated in FlagPilot, create a new SDK client with the replacement key. The old key stops working immediately.

## Track events

The SDK does not send analytics automatically. Record an exposure after your application shows the selected experience:

```js
const decision = await flags.evaluate("new_checkout");

if (decision.reason !== "SDK_ERROR" && decision.reason !== "FLAG_NOT_FOUND") {
  // Show the selected experience first.
  await flags.trackEvent({
    flagKey: "new_checkout",
    event: "exposure",
    variant: decision.variant,
  });
}
```

Record a conversion only after the real action succeeds. Reuse the same event ID when retrying the same conversion:

```js
await flags.trackEvent({
  flagKey: "new_checkout",
  event: "conversion",
  eventId: `purchase-${order.id}`,
});
```

A stable user ID is required for analytics. The backend deduplicates repeated exposures and identical event IDs. A conversion must follow an exposure. Successful evaluations that pass configured attribute rules use the `rule_match` variant; successful evaluations that pass percentage rollout without attribute rules use `rollout`.

## Main SDK methods

| Method | Purpose |
|---|---|
| `evaluate(key, options)` | Returns the decision, reason and variant. |
| `getBooleanValue(key, fallback)` | Returns a boolean or the supplied fallback. |
| `getValue(key, fallback)` | Returns a value of any supported type or the fallback. |
| `setUser(user)` | Changes the user and clears the cache. |
| `setEnvironment(environment)` | Switches to the matching configured key. |
| `clearCache()` | Clears cached evaluations. |
| `trackEvent(event)` | Sends an exposure or conversion event. |

Use `{ skipCache: true }` as the second argument to `evaluate` or the value helpers when a fresh result is required.

## Defaults and errors

- Evaluations are cached for 5 seconds, with a maximum of 500 entries. Cached JSON values are copied, so changing a returned object does not change the next cached result.
- Requests time out after 5 seconds by default, including while the response body is being read. Change this with `timeoutMs` if required; set it to `0` only when you intentionally want no timeout.
- The SDK retries once after a network failure or temporary server response.
- User attributes must be JSON data no larger than 16 KB, no deeper than 8 levels, and no larger than 500 total JSON nodes, including the root object. These limits match the evaluation API.
- Event metadata must be JSON data no larger than 4 KB and no deeper than 10 levels.
- The evaluation API returns a normal HTTP 200 decision with `reason: "FLAG_NOT_FOUND"` when a flag does not exist. Typed value helpers use the caller's fallback.
- An incorrect API route, network/API failure, or invalid successful JSON response returns `reason: "SDK_ERROR"` and uses the caller's fallback in the value helpers.
- Pass `onError(error, context)` in the constructor to log SDK errors.

## Important notes

Client keys are public identifiers. They allow evaluation and event tracking for one project/environment; they do not authorize dashboard management operations.

User attributes come from the consumer application. Use them for feature targeting only, never as authorization for your application's private APIs.
