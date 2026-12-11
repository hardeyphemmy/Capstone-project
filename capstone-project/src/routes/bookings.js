import {
  requireAuthenticatedSession,
  verifyRequestCsrfToken,
} from '../http/authentication.js';
import { sendJson, sendJsonError } from '../http/responses.js';

const PRIVATE_HEADERS = Object.freeze({ 'Cache-Control': 'no-store' });

export function createBookingRoutes({ bookingService, sessionService }) {
  return async function handleBookingRoutes(req, res, pathname) {
    const segments = pathname.split('/').filter(Boolean);
    if (segments[0] !== 'api' || segments[1] !== 'bookings') {
      return false;
    }

    const head = req.method === 'HEAD';
    if (segments.length === 3 && segments[2] === 'mine') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJsonError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          'Method not allowed.',
          { Allow: 'GET, HEAD' },
          { head },
        );
        return true;
      }
      const user = requireAuthenticatedSession(req, sessionService).user;
      const bookings = await bookingService.listByAttendee(user);
      sendJson(res, 200, { data: bookings }, PRIVATE_HEADERS, { head });
      return true;
    }

    if (segments.length === 3) {
      if (req.method === 'GET' || head) {
        const user = requireAuthenticatedSession(req, sessionService).user;
        const booking = await bookingService.get(segments[2], user);
        sendJson(res, 200, { data: booking }, PRIVATE_HEADERS, { head });
        return true;
      }

      if (req.method !== 'DELETE') {
        sendJsonError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          'Method not allowed.',
          { Allow: 'GET, HEAD, DELETE' },
          { head },
        );
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
      const booking = await bookingService.cancel(segments[2], authentication.user);
      sendJson(res, 200, { data: booking }, PRIVATE_HEADERS);
      return true;
    }

    if (segments.length !== 4) return false;
    if (segments[3] === 'refund-preview') {
      if (req.method !== 'GET' && !head) {
        sendJsonError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          'Method not allowed.',
          { Allow: 'GET, HEAD' },
          { head },
        );
        return true;
      }
      const user = requireAuthenticatedSession(req, sessionService).user;
      const preview = await bookingService.previewRefund(segments[2], user);
      sendJson(res, 200, { data: preview }, PRIVATE_HEADERS, { head });
      return true;
    }
    if (segments[3] === 'pay') {
      if (req.method !== 'POST') {
        sendJsonError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          'Method not allowed.',
          { Allow: 'POST' },
          { head },
        );
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
      const booking = await bookingService.pay(segments[2], authentication.user);
      sendJson(res, 200, { data: booking }, PRIVATE_HEADERS);
      return true;
    }

    return false;
  };
}
