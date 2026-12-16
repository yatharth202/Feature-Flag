import { ApiError } from "./ApiError.js";

export const getVersionPageOffset = (page, limit) => {
  const offset = (page - 1) * limit;

  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(page + 1)) {
    throw new ApiError(400, "Version history page is too large");
  }

  return offset;
};
