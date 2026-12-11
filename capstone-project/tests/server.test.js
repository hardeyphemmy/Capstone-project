import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { symlink, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createApp } from "../src/server/app.js";
import { routeApiRequest } from "../src/http/router.js";

let server;
let baseUrl;
const APP_ROOT = fileURLToPath(new URL("../", import.meta.url));

before(async () => {
  server = createServer(createApp());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("GET /health returns the health JSON response", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type"),
    /^application\/json(?:;|$)/,
  );
  assert.deepEqual(await response.json(), { status: "ok" });
});
test("security headers are applied to health, API, and static responses", async () => {
  const paths = ["/health", "/api/unknown", "/"];

  for (const path of paths) {
    const response = await fetch(`${baseUrl}${path}`);

    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(
      response.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin",
    );
    assert.equal(
      response.headers.get("permissions-policy"),
      "camera=(), microphone=(), geolocation=()",
    );

    const csp = response.headers.get("content-security-policy");
    assert.ok(csp);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /fonts\.googleapis\.com/);
    assert.match(csp, /fonts\.gstatic\.com/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
  }
});

test("HEAD /health matches GET headers and has no body", async () => {
  const getResponse = await fetch(`${baseUrl}/health`);
  const headResponse = await fetch(`${baseUrl}/health`, { method: "HEAD" });

  assert.equal(headResponse.status, getResponse.status);
  assert.equal(
    headResponse.headers.get("content-type"),
    getResponse.headers.get("content-type"),
  );
  assert.equal(
    headResponse.headers.get("content-length"),
    getResponse.headers.get("content-length"),
  );
  assert.equal(await headResponse.text(), "");
});

test("unknown API routes return a JSON 404", async () => {
  const response = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(response.status, 404);
  assert.match(
    response.headers.get("content-type"),
    /^application\/json(?:;|$)/,
  );
  assert.deepEqual(await response.json(), {
    error: { code: "NOT_FOUND", message: "API route not found." },
  });
});

test("unsupported methods on /health return 405", async () => {
  const response = await fetch(`${baseUrl}/health`, { method: "POST" });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, HEAD");
  assert.match(
    response.headers.get("content-type"),
    /^application\/json(?:;|$)/,
  );
});

test("encoded API paths cannot fall through to static files", async () => {
  const paths = [
    "/api%2funknown",
    "/api%2f..%2fpages/explore.html",
    "/a%70i%2f..%2fpages/explore.html",
  ];

  for (const path of paths) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 404, path);
    assert.match(
      response.headers.get("content-type"),
      /^application\/json(?:;|$)/,
      path,
    );
    assert.deepEqual(await response.json(), {
      error: { code: "NOT_FOUND", message: "API route not found." },
    });
  }
});

test("malformed API paths return a safe JSON client error", async () => {
  for (const path of ["/api/%ZZ", "/a%70i/%ZZ"]) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 400, path);
    assert.match(
      response.headers.get("content-type"),
      /^application\/json(?:;|$)/,
      path,
    );
    assert.deepEqual(await response.json(), {
      error: { code: "VALIDATION", message: "Malformed request path." },
    });
  }
});

test("/apiary is not treated as an API route", async () => {
  const response = await fetch(`${baseUrl}/apiary`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("content-type"), "text/plain");
});

test("existing frontend routes and assets remain available", async () => {
  const routes = [
    ["/", "text/html"],
    ["/pages/explore.html", "text/html"],
    ["/css/base.css", "text/css"],
    ["/js/pages/home.js", "text/javascript"],
    ["/assets/img/events/music.svg", "image/svg+xml"],
  ];

  for (const [path, contentType] of routes) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 200, path);
    assert.ok(
      response.headers.get("content-type").startsWith(contentType),
      path,
    );
    assert.ok((await response.arrayBuffer()).byteLength > 0, path);
  }
});

test("HEAD static files match GET headers and have no body", async () => {
  const path = "/pages/explore.html";
  const getResponse = await fetch(`${baseUrl}${path}`);
  const headResponse = await fetch(`${baseUrl}${path}`, { method: "HEAD" });

  assert.equal(headResponse.status, getResponse.status);
  assert.equal(
    headResponse.headers.get("content-type"),
    getResponse.headers.get("content-type"),
  );
  assert.equal(
    headResponse.headers.get("content-length"),
    getResponse.headers.get("content-length"),
  );
  assert.equal(
    headResponse.headers.get("cache-control"),
    getResponse.headers.get("cache-control"),
  );
  assert.equal(await headResponse.text(), "");
});

test("missing static files return 404", async () => {
  const response = await fetch(`${baseUrl}/pages/does-not-exist.html`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("content-type"), "text/plain");
});

test("private project paths are never served", async () => {
  for (const path of ["/package.json", "/scripts/", "/tests/"]) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("content-type"), "text/plain", path);
  }
});

test("path traversal cannot expose private project files", async () => {
  const response = await fetch(`${baseUrl}/css/..%2fpackage.json`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("content-type"), "text/plain");
  assert.doesNotMatch(await response.text(), /event-ticketing-capstone/);
});

test("symlinks in public directories cannot expose private files", async (t) => {
  const linkName = `.test-private-${randomUUID()}`;
  const linkPath = resolve(APP_ROOT, "assets", linkName);
  const isWindows = process.platform === "win32";
  const privateTarget = isWindows
    ? APP_ROOT
    : resolve(APP_ROOT, "package.json");
  const symlinkType = isWindows ? "junction" : "file";
  const requestPath = isWindows
    ? `/assets/${linkName}/package.json`
    : `/assets/${linkName}`;

  try {
    await symlink(privateTarget, linkPath, symlinkType);
  } catch (error) {
    if (
      ["EACCES", "EINVAL", "ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EPERM"].includes(
        error.code,
      )
    ) {
      t.skip(
        `The operating system does not allow creating this symlink (${error.code}).`,
      );
      return;
    }
    throw error;
  }

  try {
    const response = await fetch(`${baseUrl}${requestPath}`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("content-type"), "text/plain");
    assert.doesNotMatch(await response.text(), /event-ticketing-capstone/);
  } finally {
    await unlink(linkPath);
  }
});

test("unexpected API errors return generic JSON and remain available in server logs", async () => {
  const internalError = new Error("C:\\private\\database.sqlite: query failed");
  const originalConsoleError = console.error;
  const logged = [];
  const failingApiRouter = async (req, res) => {
    if (req.url.startsWith("/api/failure")) throw internalError;
    return routeApiRequest(req, res);
  };
  const failingServer = createServer(
    createApp({ apiRouter: failingApiRouter }),
  );

  console.error = (...args) => logged.push(args);
  try {
    await new Promise((resolve, reject) => {
      failingServer.once("error", reject);
      failingServer.listen(0, "127.0.0.1", resolve);
    });

    const response = await fetch(
      `http://127.0.0.1:${failingServer.address().port}/api/failure`,
    );
    const body = await response.text();

    assert.equal(response.status, 500);
    assert.match(
      response.headers.get("content-type"),
      /^application\/json(?:;|$)/,
    );
    assert.deepEqual(JSON.parse(body), {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
      },
    });
    assert.doesNotMatch(body, /private|database\.sqlite|query failed/);
    assert.ok(logged.some((args) => args.includes(internalError)));
  } finally {
    console.error = originalConsoleError;
    if (failingServer.listening) {
      await new Promise((resolve, reject) => {
        failingServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  }
});
