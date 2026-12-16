export const REFRESH_COOKIE_NAME = "fp_refresh";
export const REFRESH_COOKIE_PATH = "/api/v1/auth";
const COOKIE_AGE = 7 * 24 * 60 * 60 * 1000;

export const getRefreshCookieOptions = (env = process.env) => {
  const production = env.NODE_ENV === "production";
  const sameSite = (env.REFRESH_COOKIE_SAME_SITE || (production ? "none" : "lax")).toLowerCase();

  return {
    httpOnly: true,
    secure: production,
    sameSite,
    path: REFRESH_COOKIE_PATH,
    maxAge: COOKIE_AGE,
  };
};

export const readRefreshCookieValue = (cookieHeader) => {
  if (typeof cookieHeader !== "string") return null;

  const matchingCookies = cookieHeader
    .split(";")
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(`${REFRESH_COOKIE_NAME}=`));

  if (matchingCookies.length !== 1) return null;

  const value = matchingCookies[0].slice(REFRESH_COOKIE_NAME.length + 1);
  return value && value.length <= 4096 ? value : null;
};

export const setRefreshCookie = (res, token, env = process.env) => {
  return res.cookie(REFRESH_COOKIE_NAME, token, getRefreshCookieOptions(env));
};

export const clearRefreshCookie = (res, env = process.env) => {
  const { maxAge, ...options } = getRefreshCookieOptions(env);
  return res.clearCookie(REFRESH_COOKIE_NAME, options);
};
