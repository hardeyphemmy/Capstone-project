import assert from "node:assert/strict";
import { test } from "node:test";
import { createRateLimiter } from "../src/security/rate-limiter.js";

function createResponse() {
  return {
    status: null,
    headers: null,
    body: null,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
      return this;
    },
    end(body) {
      this.body = body;
      return this;
    },
  };
}

test("rate limiter allows requests within the configured limit", () => {
  let now = 1_000;
  const limiter = createRateLimiter({
    limit: 2,
    windowMs: 10_000,
    clock: () => now,
  });

  const req = { socket: { remoteAddress: "127.0.0.1" } };

  assert.equal(limiter(req, createResponse()), true);
  assert.equal(limiter(req, createResponse()), true);
});

test("rate limiter rejects requests above the limit with Retry-After", () => {
  let now = 1_000;
  const limiter = createRateLimiter({
    limit: 1,
    windowMs: 5_000,
    clock: () => now,
  });

  const req = { socket: { remoteAddress: "127.0.0.1" } };
  const firstResponse = createResponse();
  const blockedResponse = createResponse();

  assert.equal(limiter(req, firstResponse), true);
  assert.equal(limiter(req, blockedResponse), false);
  assert.equal(blockedResponse.status, 429);
  assert.equal(blockedResponse.headers["Retry-After"], "5");
  assert.equal(blockedResponse.headers["Cache-Control"], "no-store");

  const body = JSON.parse(blockedResponse.body);
  assert.equal(body.error.code, "RATE_LIMIT_EXCEEDED");
});

test("rate limiter resets after its window expires", () => {
  let now = 1_000;
  const limiter = createRateLimiter({
    limit: 1,
    windowMs: 1_000,
    clock: () => now,
  });

  const req = { socket: { remoteAddress: "127.0.0.1" } };

  assert.equal(limiter(req, createResponse()), true);
  assert.equal(limiter(req, createResponse()), false);

  now = 2_000;
  assert.equal(limiter(req, createResponse()), true);
});

test("rate limiter keeps separate client counters", () => {
  const limiter = createRateLimiter({ limit: 1 });

  assert.equal(
    limiter({ socket: { remoteAddress: "127.0.0.1" } }, createResponse()),
    true,
  );
  assert.equal(
    limiter({ socket: { remoteAddress: "127.0.0.2" } }, createResponse()),
    true,
  );
});

test("rate limiter rejects invalid configuration", () => {
  assert.throws(() => createRateLimiter({ maxClients: 0 }), TypeError);
  assert.throws(() => createRateLimiter({ limit: 0 }), TypeError);
  assert.throws(() => createRateLimiter({ windowMs: 0 }), TypeError);
  assert.throws(() => createRateLimiter({ clock: 123 }), TypeError);
});
test("rate limiter cleans expired clients when capacity is reached", () => {
  let now = 1_000;
  const limiter = createRateLimiter({
    limit: 1,
    windowMs: 1_000,
    maxClients: 2,
    clock: () => now,
  });

  const request = (ip) => ({
    socket: { remoteAddress: ip },
  });

  assert.equal(limiter(request("client-a"), createResponse()), true);
  assert.equal(limiter(request("client-b"), createResponse()), true);

  now = 2_000;

  assert.equal(limiter(request("client-c"), createResponse()), true);
  assert.equal(limiter(request("client-a"), createResponse()), true);
});
