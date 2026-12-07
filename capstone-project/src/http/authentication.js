import { DomainError } from '../domain/errors.js';

export const SESSION_COOKIE_NAME = 'event_ticketing_session';
export const SESSION_COOKIE_MAX_AGE_SECONDS = 12 * 60 * 60;

const COOKIE_PATH_ATTRIBUTES = 'Path=/; SameSite=Lax';
const EXPIRED_COOKIE_ATTRIBUTES = 'Path=/; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';

export function readSessionId(req) {
  const cookieHeader = req.headers?.cookie;
  if (typeof cookieHeader !== 'string') return undefined;

  let sessionId;
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== SESSION_COOKIE_NAME) continue;
    if (sessionId !== undefined) return undefined;
    sessionId = part.slice(separator + 1).trim();
  }
  return sessionId || undefined;
}

export function requireAuthenticatedSession(req, sessionService) {
  const sessionId = readSessionId(req);
  if (!sessionId) {
    throw new DomainError('INVALID_SESSION', 'Session is invalid or no longer active.');
  }
  return {
    sessionId,
    ...sessionService.validateSession(sessionId),
  };
}

export function verifyRequestCsrfToken(req, sessionService, sessionId) {
  return sessionService.verifyCsrfToken(
    sessionId,
    req.headers?.['x-csrf-token'],
  );
}

function isSecureRequest(req) {
  return req.socket?.encrypted === true;
}

export function sessionCookieHeaders(req, session) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  const expires = new Date(session.expiresAt).toUTCString();
  const cookieAttributes = `${COOKIE_PATH_ATTRIBUTES}${secure}`;

  return {
    'Cache-Control': 'no-store',
    'Set-Cookie':
      `${SESSION_COOKIE_NAME}=${session.sessionId}; ${cookieAttributes}; HttpOnly; Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}; Expires=${expires}`,
  };
}

export function clearedSessionCookieHeaders(req) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return {
    'Cache-Control': 'no-store',
    'Set-Cookie':
      `${SESSION_COOKIE_NAME}=; ${EXPIRED_COOKIE_ATTRIBUTES}${secure}; HttpOnly`,
  };
}
