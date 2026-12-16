const MAX_BUCKETS = 25_000;

export const createRateLimit = ({ windowMs = 60_000, max = 120, message = "Too many requests", keyGenerator } = {}) => {
  const buckets = new Map();
  const namespace = String(message).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48) || "requests";

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    let identity = ip;

    if (typeof keyGenerator === "function") {
      try {
        identity = String(keyGenerator(req) || "unknown");
      } catch {
        identity = "unknown";
      }
    }

    const bucketKey = `${namespace}:${identity}`;
    const now = Date.now();
    let bucket = buckets.get(bucketKey);

    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
    }

    bucket.count++;
    buckets.set(bucketKey, bucket);

    // Remove old entries and keep memory usage bounded.
    if (buckets.size > MAX_BUCKETS) {
      for (const [key, value] of buckets) {
        if (now >= value.resetAt) buckets.delete(key);
      }
      while (buckets.size > MAX_BUCKETS) buckets.delete(buckets.keys().next().value);
    }

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    res.setHeader("RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json({ statusCode: 429, data: null, message, success: false, errors: [] });
    }

    return next();
  };
};
