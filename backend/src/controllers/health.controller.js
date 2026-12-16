import mongoose from "mongoose";

export const healthCheck = (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  if (!connected) {
    return res.status(503).json({ status: "unavailable" });
  }
  return res.status(200).json({ status: "ok" });
};
