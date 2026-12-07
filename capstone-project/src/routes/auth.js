import { readJsonBody } from '../http/request.js';
import {
  clearedSessionCookieHeaders,
  requireAuthenticatedSession,
  sessionCookieHeaders,
} from '../http/authentication.js';
import { sendJson, sendJsonError } from '../http/responses.js';

const NO_STORE = Object.freeze({ 'Cache-Control': 'no-store' });

function methodNotAllowed(res, methods, head = false) {
  sendJsonError(
    res,
    405,
    'METHOD_NOT_ALLOWED',
    'Method not allowed.',
    { ...NO_STORE, Allow: methods.join(', ') },
    { head },
  );
}

export function createAuthRoutes({ signupService, loginService, sessionService }) {
  return async function handleAuthRoutes(req, res, pathname) {
    const segments = pathname.split('/').filter(Boolean);
    if (segments[0] !== 'api' || segments[1] !== 'auth' || segments.length !== 3) {
      return false;
    }

    const head = req.method === 'HEAD';
    const action = segments[2];
    if (action === 'signup' || action === 'login') {
      if (req.method !== 'POST') {
        methodNotAllowed(res, ['POST'], head);
        return true;
      }

      const input = await readJsonBody(req);
      const user = action === 'signup'
        ? await signupService.signup(input)
        : await loginService.login(input);
      const session = sessionService.createSession(user.id);
      sendJson(
        res,
        action === 'signup' ? 201 : 200,
        { data: { user, csrfToken: session.csrfToken } },
        sessionCookieHeaders(req, session),
      );
      return true;
    }

    if (action === 'me') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        methodNotAllowed(res, ['GET', 'HEAD'], head);
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      sendJson(
        res,
        200,
        { data: { user: authentication.user, session: authentication.session } },
        NO_STORE,
        { head },
      );
      return true;
    }

    if (action === 'logout') {
      if (req.method !== 'POST') {
        methodNotAllowed(res, ['POST'], head);
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      sessionService.verifyCsrfToken(
        authentication.sessionId,
        req.headers['x-csrf-token'],
      );
      sessionService.revokeSession(authentication.sessionId);
      sendJson(
        res,
        200,
        { data: { loggedOut: true } },
        clearedSessionCookieHeaders(req),
      );
      return true;
    }

    return false;
  };
}
