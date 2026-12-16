const rawBackendOrigin = (process.env.FLAGPILOT_API_ORIGIN || "").trim().replace(/\/$/, "");
const rewrites = [];

if (rawBackendOrigin) {
  let backendOrigin = "";

  try {
    const parsedUrl = new URL(rawBackendOrigin);
    if (parsedUrl.protocol !== "https:" || parsedUrl.origin !== rawBackendOrigin) {
      throw new Error("FLAGPILOT_API_ORIGIN must be an HTTPS origin without a path");
    }
    backendOrigin = parsedUrl.origin;
  } catch {
    throw new Error("FLAGPILOT_API_ORIGIN must be the HTTPS origin of your deployed Render API");
  }

  rewrites.push(
    {
      source: "/api/v1/:path*",
      destination: `${backendOrigin}/api/v1/:path*`,
    },
    {
      source: "/health",
      destination: `${backendOrigin}/health`,
    },
  );
}

// The first dashboard deploy can happen before the API exists. Add the proxy
// routes after FLAGPILOT_API_ORIGIN is configured in Vercel and redeploy.
rewrites.push({
  source: "/(.*)",
  destination: "/index.html",
});

export const config = { rewrites };
