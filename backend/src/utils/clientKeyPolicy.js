import { randomBytes } from "node:crypto";

const ALLOWED_ENVIRONMENTS = ["dev", "prod"];

export const makeClientKey = (environment) => {
  if (!ALLOWED_ENVIRONMENTS.includes(environment)) {
    throw new TypeError("environment must be dev or prod");
  }

  return `fp_${environment}_${randomBytes(24).toString("base64url")}`;
};

export const resolveClientKeyEnvironment = (project, key) => {
  if (!project || typeof key !== "string" || !key) return null;
  if (project.devClientKey === key) return "dev";
  if (project.prodClientKey === key) return "prod";
  return null;
};


export const isEnvironmentAllowedForClientKey = (keyEnvironment, requestedEnvironment) => {
  if (!ALLOWED_ENVIRONMENTS.includes(keyEnvironment)) return false;
  if (requestedEnvironment === undefined) return true;
  return requestedEnvironment === keyEnvironment;
};
