import { readFile, stat } from 'node:fs/promises';
import { extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeApiRequest } from '../http/router.js';
import { sendJson } from '../http/responses.js';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const PUBLIC = new Set(['index.html', 'pages', 'css', 'js', 'assets']);

async function resolveFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const relative = normalize(decoded).replace(/^[/\\]+/, '') || 'index.html';
  const first = relative.split(sep)[0];
  if (!PUBLIC.has(first)) return null;

  const target = resolve(ROOT, relative);
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;

  const info = await stat(target).catch(() => null);
  return info?.isDirectory() ? resolve(target, 'index.html') : target;
}

function sendNotFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
}

export function createApp() {
  return async function handleRequest(req, res) {
    if (await routeApiRequest(req, res)) return;

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed');
      return;
    }

    try {
      const file = await resolveFile(req.url ?? '/');
      if (!file) {
        sendNotFound(res);
        return;
      }

      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      sendNotFound(res);
    }
  };
}
