import { readJsonBody } from '../http/request.js';
import { requireAuthenticatedSession, verifyRequestCsrfToken } from '../http/authentication.js';
import { sendJson, sendJsonError } from '../http/responses.js';

const PRIVATE_HEADERS = Object.freeze({ 'Cache-Control': 'no-store' });

export function createWaitlistRoutes({ waitlistService, sessionService }) {
  return async function handleWaitlistRoutes(req, res, pathname) {
    const segments = pathname.split('/').filter(Boolean);
    if (segments[0] !== 'api' || segments[1] !== 'waitlist') return false;
    const head = req.method === 'HEAD';

    if (segments.length === 2) {
      if (req.method !== 'POST') {
        sendJsonError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', { Allow: 'POST' }, { head });
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
      const { eventId, ...selection } = await readJsonBody(req);
      const result = await waitlistService.join(eventId, selection, authentication.user);
      sendJson(res, 201, { data: result }, PRIVATE_HEADERS);
      return true;
    }

    if (segments.length === 3 && segments[2] === 'offers') {
      if (req.method !== 'GET' && !head) {
        sendJsonError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', { Allow: 'GET, HEAD' }, { head });
        return true;
      }
      const user = requireAuthenticatedSession(req, sessionService).user;
      const offers = await waitlistService.listActiveOffers(user);
      sendJson(res, 200, { data: offers }, PRIVATE_HEADERS, { head });
      return true;
    }

    if (segments.length === 5 && segments[2] === 'offers' && segments[4] === 'accept') {
      if (req.method !== 'POST') {
        sendJsonError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', { Allow: 'POST' }, { head });
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
      const booking = await waitlistService.accept(segments[3], authentication.user);
      sendJson(res, 200, { data: booking }, PRIVATE_HEADERS);
      return true;
    }

    return false;
  };
}
