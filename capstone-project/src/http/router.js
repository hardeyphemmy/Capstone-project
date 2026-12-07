import { posix } from 'node:path';
import { InMemoryRepository } from '../data/in-memory-repository.js';
import { DomainError } from '../domain/errors.js';
import { handleHealth } from '../routes/health.js';
import { createBookingRoutes } from '../routes/bookings.js';
import { createEventRoutes } from '../routes/events.js';
import { BookingService } from '../services/booking-service.js';
import { EventService } from '../services/event-service.js';
import { sendJson, sendJsonError } from './responses.js';

const ROUTES = new Map([
  ['/health', { GET: handleHealth, HEAD: handleHealth }],
]);

const DOMAIN_ERROR_STATUS = Object.freeze({
  VALIDATION: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  NOT_FOUND: 404,
  BOOKING_NOT_FOUND: 404,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVENTORY_MISMATCH: 409,
  DUPLICATE_TIER: 409,
  DUPLICATE_REFERENCE: 409,
  DUPLICATE_EVENT: 409,
});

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

export function createApiRouter({
  repository = new InMemoryRepository(),
  referenceGenerator,
} = {}) {
  const bookingService = new BookingService(repository, { referenceGenerator });
  const eventRoutes = createEventRoutes({
    eventService: new EventService(repository),
    bookingService,
  });
  const bookingRoutes = createBookingRoutes({ bookingService });

  return async function routeApiRequest(req, res) {
    const path = requestPath(req.url);
    if (!path.api && path.pathname !== '/health') return false;

    const head = req.method === 'HEAD';
    if (path.malformed) {
      sendJsonError(res, 400, 'VALIDATION', 'Malformed request path.', {}, { head });
      return true;
    }

    if (path.api && path.pathname !== '/api' && !path.pathname.startsWith('/api/')) {
      sendJsonError(res, 404, 'NOT_FOUND', 'API route not found.', {}, { head });
      return true;
    }

    const route = ROUTES.get(path.pathname);
    if (route) {
      const handler = Object.hasOwn(route, req.method) ? route[req.method] : undefined;
      if (!handler) {
        sendJsonError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          'Method not allowed.',
          { Allow: Object.keys(route).join(', ') },
          { head },
        );
        return true;
      }

      await handler(req, res);
      return true;
    }

    if (!path.api) return false;

    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (await eventRoutes(req, res, path.pathname, url.searchParams)) return true;
      if (await bookingRoutes(req, res, path.pathname)) return true;
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      const status = DOMAIN_ERROR_STATUS[error.code];
      if (status === undefined) throw error;
      sendJsonError(res, status, error.code, error.message, {}, { head });
      return true;
    }

    sendJsonError(res, 404, 'NOT_FOUND', 'API route not found.', {}, { head });
    return true;
  };
}

export const routeApiRequest = createApiRouter();
