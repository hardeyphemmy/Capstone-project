import { readJsonBody } from '../http/request.js';
import {
  requireAuthenticatedSession,
  verifyRequestCsrfToken,
} from '../http/authentication.js';
import { sendJson, sendJsonError } from '../http/responses.js';
import { DomainError } from '../domain/errors.js';

const EVENT_METHODS = ['GET', 'HEAD', 'POST'];
const EVENT_ACTION_METHODS = ['POST'];
const EVENT_TIER_METHODS = ['POST'];
const EVENT_BOOKING_METHODS = ['POST'];

function sendMethodNotAllowed(res, methods, head = false) {
  sendJsonError(
    res,
    405,
    'METHOD_NOT_ALLOWED',
    'Method not allowed.',
    { Allow: methods.join(', ') },
    { head },
  );
}

function searchCriteria(searchParams) {
  const criteria = {
    text: searchParams.get('text') ?? searchParams.get('q') ?? '',
    city: searchParams.get('city') ?? '',
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
  };
  for (const key of ['minPriceKobo', 'maxPriceKobo']) {
    const value = searchParams.get(key);
    if (value === null || value === '') continue;
    if (!/^\d+$/.test(value)) {
      throw new DomainError('VALIDATION', `${key} must be a non-negative integer amount in kobo.`);
    }
    const amount = Number(value);
    if (!Number.isSafeInteger(amount)) {
      throw new DomainError('VALIDATION', `${key} must be a safe integer amount in kobo.`);
    }
    criteria[key] = amount;
  }
  return criteria;
}

export function createEventRoutes({ eventService, bookingService, sessionService }) {
  return async function handleEventRoutes(req, res, pathname, searchParams) {
    const segments = pathname.split('/').filter(Boolean);
    if (segments[0] !== 'api' || segments[1] !== 'events') return false;

    const head = req.method === 'HEAD';
    if (segments.length === 2) {
      if (req.method === 'GET' || head) {
        const criteria = searchCriteria(searchParams);
        const events = await eventService.search(criteria, searchParams.get('sort') ?? 'date');
        sendJson(res, 200, { data: events }, {}, { head });
        return true;
      }
      if (req.method === 'POST') {
        const authentication = requireAuthenticatedSession(req, sessionService);
        verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
        const event = await eventService.create(await readJsonBody(req), authentication.user);
        sendJson(res, 201, { data: event });
        return true;
      }
      sendMethodNotAllowed(res, EVENT_METHODS);
      return true;
    }

    if (segments.length === 4 && segments[3] === 'tiers') {
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, EVENT_TIER_METHODS, head);
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
      const tier = await eventService.addTier(
        segments[2],
        await readJsonBody(req),
        authentication.user,
      );
      sendJson(res, 201, { data: tier });
      return true;
    }

    if (segments.length === 4 && segments[3] === 'publish') {
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, EVENT_ACTION_METHODS, head);
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
      const event = await eventService.publish(segments[2], authentication.user);
      sendJson(res, 200, { data: event });
      return true;
    }

    if (segments.length === 4 && segments[3] === 'bookings') {
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, EVENT_BOOKING_METHODS, head);
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
      const booking = await bookingService.create(
        segments[2],
        await readJsonBody(req),
        authentication.user,
      );
      sendJson(res, 201, { data: booking });
      return true;
    }

    return false;
  };
}
