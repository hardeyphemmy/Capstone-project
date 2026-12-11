import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { createApiRouter } from "../src/http/router.js";
import { createApp } from "../src/server/app.js";

test("API rate limiting returns 429 while health checks remain available", async (t) => {
  const server = createServer(
    createApp({
      apiRouter: createApiRouter({
        rateLimit: {
          limit: 1,
          windowMs: 60_000,
        },
      }),
    }),
  );

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const first = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(first.status, 404);

  const second = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(second.status, 429);
  assert.equal(second.headers.get("retry-after"), "60");

  const error = await second.json();
  assert.equal(error.error.code, "RATE_LIMIT_EXCEEDED");

  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });
});
