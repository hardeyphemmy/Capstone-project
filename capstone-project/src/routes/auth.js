import { readJsonBody } from "../http/request.js";
import {
  clearedSessionCookieHeaders,
  requireAuthenticatedSession,
  sessionCookieHeaders,
  verifyRequestCsrfToken,
} from "../http/authentication.js";
import { sendJson, sendJsonError } from "../http/responses.js";
import { DomainError } from "../domain/errors.js";

const NO_STORE = Object.freeze({ "Cache-Control": "no-store" });

function configuredOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(
      "The configured application origin must be a valid origin URL.",
    );
  }
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== value) {
    throw new TypeError(
      "The configured application origin must contain only an HTTP(S) origin.",
    );
  }
  return url.origin;
}

function requestOriginMatches(req, expectedOrigin) {
  const origin = req.headers?.origin;
  if (typeof origin !== "string") return false;
  try {
    const url = new URL(origin);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      url.origin === origin &&
      origin === expectedOrigin
    );
  } catch {
    return false;
  }
}

function methodNotAllowed(res, methods, head = false) {
  sendJsonError(
    res,
    405,
    "METHOD_NOT_ALLOWED",
    "Method not allowed.",
    { ...NO_STORE, Allow: methods.join(", ") },
    { head },
  );
}

export function createAuthRoutes({
  signupService,
  loginService,
  sessionService,
  applicationOrigin,
}) {
  const expectedOrigin = configuredOrigin(applicationOrigin);
  return async function handleAuthRoutes(req, res, pathname) {
    const segments = pathname.split("/").filter(Boolean);
    if (
      segments[0] !== "api" ||
      segments[1] !== "auth" ||
      segments.length !== 3
    ) {
      return false;
    }

    const head = req.method === "HEAD";
    const action = segments[2];
    if (action === "signup" || action === "login") {
      if (req.method !== "POST") {
        methodNotAllowed(res, ["POST"], head);
        return true;
      }
      if (!requestOriginMatches(req, expectedOrigin)) {
        throw new DomainError("FORBIDDEN", "Request origin is not allowed.");
      }
      const input = await readJsonBody(req);
      const user =
        action === "signup"
          ? await signupService.signup(input)
          : await loginService.login(input);
      const session = sessionService.createSession(user.id);
      sendJson(
        res,
        action === "signup" ? 201 : 200,
        { data: { user, csrfToken: session.csrfToken } },
        sessionCookieHeaders(req, session),
      );
      return true;
    }

    if (action === "me") {
      if (req.method !== "GET" && req.method !== "HEAD") {
        methodNotAllowed(res, ["GET", "HEAD"], head);
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      sendJson(
        res,
        200,
        {
          data: { user: authentication.user, session: authentication.session },
        },
        NO_STORE,
        { head },
      );
      return true;
    }

    if (action === "csrf") {
      if (req.method !== "POST") {
        methodNotAllowed(res, ["POST"], head);
        return true;
      }
      if (!requestOriginMatches(req, expectedOrigin)) {
        throw new DomainError("FORBIDDEN", "Request origin is not allowed.");
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      const { csrfToken } = sessionService.rotateCsrfToken(
        authentication.sessionId,
      );
      sendJson(res, 200, { data: { csrfToken } }, NO_STORE);
      return true;
    }

    if (action === "logout") {
      if (req.method !== "POST") {
        methodNotAllowed(res, ["POST"], head);
        return true;
      }
      const authentication = requireAuthenticatedSession(req, sessionService);
      verifyRequestCsrfToken(req, sessionService, authentication.sessionId);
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
