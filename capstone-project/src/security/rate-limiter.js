import { sendJsonError } from "../http/responses.js";

export function createRateLimiter({
  limit = 100,
  windowMs = 60_000,
  maxClients = 10_000,
  clock = () => Date.now(),
} = {}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError("Rate limit must be a positive integer.");
  }

  if (!Number.isFinite(windowMs) || windowMs < 1) {
    throw new TypeError("Rate-limit window must be a positive number.");
  }

  if (!Number.isInteger(maxClients) || maxClients < 1) {
    throw new TypeError("Maximum clients must be a positive integer.");
  }

  if (typeof clock !== "function") {
    throw new TypeError("Rate-limit clock must be a function.");
  }

  const clients = new Map();

  function makeRoom(now) {
    if (clients.size < maxClients) return;

    for (const [key, entry] of clients) {
      if (now >= entry.resetAt) {
        clients.delete(key);
      }
    }

    if (clients.size >= maxClients) {
      const oldestClient = clients.keys().next().value;
      clients.delete(oldestClient);
    }
  }

  return function checkRateLimit(req, res) {
    const key = req.socket?.remoteAddress ?? "unknown";
    const now = clock();
    let entry = clients.get(key);

    if (!entry || now >= entry.resetAt) {
      if (!entry) makeRoom(now);

      entry = { count: 0, resetAt: now + windowMs };
      clients.set(key, entry);
    }

    if (entry.count >= limit) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

      sendJsonError(
        res,
        429,
        "RATE_LIMIT_EXCEEDED",
        "Too many requests. Please try again later.",
        {
          "Retry-After": String(retryAfter),
          "Cache-Control": "no-store",
        },
        { head: req.method === "HEAD" },
      );

      return false;
    }

    entry.count += 1;
    return true;
  };
}
