import { readFile, realpath, stat } from "node:fs/promises";
import {
  extname,
  isAbsolute,
  normalize,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import { routeApiRequest } from "../http/router.js";
import { sendJson } from "../http/responses.js";

const ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const REAL_ROOT = realpath(ROOT);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const PUBLIC = new Set(["index.html", "pages", "css", "js", "assets"]);

async function resolveFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const relativePath =
    normalize(decoded).replace(/^[/\\]+/, "") || "index.html";
  const first = relativePath.split(sep)[0];
  if (!PUBLIC.has(first)) return null;

  const target = resolve(ROOT, relativePath);
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;

  const info = await stat(target).catch(() => null);
  if (!info) return null;

  const file = info.isDirectory() ? resolve(target, "index.html") : target;
  const [realRoot, realFile] = await Promise.all([REAL_ROOT, realpath(file)]);
  const actualRelative = relative(realRoot, realFile);
  if (
    isAbsolute(actualRelative) ||
    actualRelative === ".." ||
    actualRelative.startsWith(`..${sep}`) ||
    !PUBLIC.has(actualRelative.split(sep)[0])
  ) {
    return null;
  }
  return realFile;
}

function sendNotFound(res) {
  res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
}

export function createApp({ apiRouter = routeApiRequest } = {}) {
  const securityHeaders = {
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
  return async function handleRequest(req, res) {
    try {
      for (const [name, value] of Object.entries(securityHeaders)) {
        res.setHeader(name, value);
      }
      if (await apiRouter(req, res)) return;
    } catch (error) {
      console.error("API request failed:", error);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      sendJson(
        res,
        500,
        {
          error: {
            code: "INTERNAL_SERVER_ERROR",
            message: "An unexpected error occurred.",
          },
        },
        {},
        { head: req.method === "HEAD" },
      );
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end("Method not allowed");
      return;
    }

    try {
      const file = await resolveFile(req.url ?? "/");
      if (!file) {
        sendNotFound(res);
        return;
      }

      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
        "Content-Length": body.byteLength,
        "Cache-Control": "no-cache",
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch {
      sendNotFound(res);
    }
  };
}
