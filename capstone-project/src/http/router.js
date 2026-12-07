import { handleHealth } from '../routes/health.js';
import { sendJson } from './responses.js';

const ROUTES = new Map([
  ['/health', { GET: handleHealth }],
]);

function isApiPath(pathname) {
  return pathname === '/health' || pathname === '/api' || pathname.startsWith('/api/');
}

export async function routeApiRequest(req, res) {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (!isApiPath(pathname)) return false;

  const route = ROUTES.get(pathname);
  if (!route) {
    sendJson(res, 404, {
      error: { code: 'NOT_FOUND', message: 'API route not found.' },
    });
    return true;
  }

  const handler = Object.hasOwn(route, req.method) ? route[req.method] : undefined;
  if (!handler) {
    sendJson(
      res,
      405,
      { error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } },
      { Allow: Object.keys(route).join(', ') },
    );
    return true;
  }

  await handler(req, res);
  return true;
}
