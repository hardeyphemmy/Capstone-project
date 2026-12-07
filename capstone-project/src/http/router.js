import { posix } from 'node:path';
import { handleHealth } from '../routes/health.js';
import { sendJson } from './responses.js';

const ROUTES = new Map([
  ['/health', { GET: handleHealth, HEAD: handleHealth }],
]);

function requestPath(target) {
  const rawTarget = target ?? '/';
  const absoluteTarget = /^[a-z][a-z\d+.-]*:\/\/[^/?#]*(\/[^?#]*)?/i.exec(rawTarget);
  const rawPath = (absoluteTarget ? absoluteTarget[1] ?? '/' : rawTarget).split(/[?#]/, 1)[0] || '/';
  const slashPath = rawPath.replace(/\\/g, '/');
  const rawFirstSegment = slashPath.split('/').filter(Boolean)[0] ?? '';
  const encodedSeparator = /%(?:2f|5c)/i.exec(rawFirstSegment);
  const firstSegmentPart = encodedSeparator
    ? rawFirstSegment.slice(0, encodedSeparator.index)
    : rawFirstSegment;

  let decodedFirstSegment = null;
  try {
    decodedFirstSegment = decodeURIComponent(firstSegmentPart);
  } catch {
    // The full path check below decides whether this malformed path targets the API.
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(slashPath).replace(/\\/g, '/');
  } catch {
    const malformedApiPrefix = /^api%(?:$|[^0-9a-f]|[0-9a-f]$)/.test(rawFirstSegment);
    return {
      api: decodedFirstSegment === 'api' || rawFirstSegment === 'api' || malformedApiPrefix,
      malformed: true,
    };
  }

  const pathname = posix.normalize(decodedPath.startsWith('/') ? decodedPath : `/${decodedPath}`);
  const firstDecodedSegment = decodedPath.split('/').filter(Boolean)[0];
  const firstNormalizedSegment = pathname.split('/').filter(Boolean)[0];
  return {
    api: decodedFirstSegment === 'api'
      || firstDecodedSegment === 'api'
      || firstNormalizedSegment === 'api',
    malformed: false,
    pathname,
  };
}

export async function routeApiRequest(req, res) {
  const path = requestPath(req.url);
  if (!path.api && path.pathname !== '/health') return false;

  const head = req.method === 'HEAD';
  if (path.malformed) {
    sendJson(
      res,
      400,
      { error: { code: 'VALIDATION', message: 'Malformed request path.' } },
      {},
      { head },
    );
    return true;
  }

  if (path.api && path.pathname !== '/api' && !path.pathname.startsWith('/api/')) {
    sendJson(
      res,
      404,
      { error: { code: 'NOT_FOUND', message: 'API route not found.' } },
      {},
      { head },
    );
    return true;
  }

  const route = ROUTES.get(path.pathname);
  if (!route) {
    sendJson(
      res,
      404,
      { error: { code: 'NOT_FOUND', message: 'API route not found.' } },
      {},
      { head },
    );
    return true;
  }

  const handler = Object.hasOwn(route, req.method) ? route[req.method] : undefined;
  if (!handler) {
    sendJson(
      res,
      405,
      { error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } },
      { Allow: Object.keys(route).join(', ') },
      { head },
    );
    return true;
  }

  await handler(req, res);
  return true;
}
