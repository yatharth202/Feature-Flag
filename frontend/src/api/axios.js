import axios from "axios";

const apiUrl = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");
const BASE_URL = apiUrl.endsWith("/api/v1") ? apiUrl : `${apiUrl}/api/v1`;


let accessToken = null;

export const setAccessToken = (token) => {
  accessToken = typeof token === "string" && token ? token : null;
};

export const getAccessToken = () => accessToken;

const API = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
});

API.interceptors.request.use((req) => {
  if (accessToken) {
    req.headers.Authorization = `Bearer ${accessToken}`;
  } else {
    delete req.headers.Authorization;
  }

  const projectId = localStorage.getItem("flagpilot_active_project_id");
  if (projectId) {
    req.headers["x-flagpilot-project-id"] = projectId;
  } else {
    delete req.headers["x-flagpilot-project-id"];
  }


  if (req.url?.endsWith("/feature-flags/evaluate") || req.url?.endsWith("/analytics/track")) {
    const environment = req.data?.environment === "prod" ? "prod" : "dev";
    const clientKey = localStorage.getItem(`flagpilot_client_key_${environment}`);
    if (clientKey) req.headers["x-flagpilot-client-key"] = clientKey;
  }

  return req;
});

export const restoreSession = async () => {
  try {
    const response = await axios.post(
      `${BASE_URL}/auth/refresh-token`,
      {},
      { withCredentials: true }
    );

    const token = response.data?.data?.accessToken;
    setAccessToken(token);
    return token || null;
  } catch {
    setAccessToken(null);
    return null;
  }
};

API.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    const isAuthRequest = config?.url?.includes("/auth/login")
      || config?.url?.includes("/auth/register")
      || config?.url?.includes("/auth/refresh-token")
      || config?.url?.includes("/auth/logout");

    if (error.response?.status !== 401 || !config || config._retried || isAuthRequest) {
      return Promise.reject(error);
    }

    config._retried = true;
    const newToken = await restoreSession();

    if (!newToken) {
      setAccessToken(null);
      if (window.location.pathname !== "/login" && window.location.pathname !== "/register") {
        window.location.href = "/login";
      }
      return Promise.reject(error);
    }

    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${newToken}`;
    return API(config);
  }
);

export const getErrorMessage = (error, fallback = "Something went wrong") => {
  if (!error?.response) return "Network error - request could not reach the server";

  const { status, data } = error.response;
  if (data?.message) return data.message;

  switch (status) {
    case 400: return "Invalid request";
    case 401: return "Your session has expired. Please log in again.";
    case 403: return "You do not have permission to do that";
    case 404: return "Not found";
    case 413: return "Request body is too large";
    case 429: return "Too many requests. Try again later.";
    case 500: return "Server error. Please try again.";
    default: return fallback;
  }
};

export default API;
