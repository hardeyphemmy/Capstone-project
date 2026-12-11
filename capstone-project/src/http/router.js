import { posix } from "node:path";
import { InMemoryRepository } from "../data/in-memory-repository.js";
import { DomainError } from "../domain/errors.js";
import { createAuthRoutes } from "../routes/auth.js";
import { handleHealth } from "../routes/health.js";
import { createBookingRoutes } from "../routes/bookings.js";
import { createEventRoutes } from "../routes/events.js";
import { createWaitlistRoutes } from "../routes/waitlist.js";
import { BookingService } from "../services/booking-service.js";
import { EventService } from "../services/event-service.js";
import { LoginService } from "../services/login-service.js";
import { SessionService } from "../services/session-service.js";
import { SignupService } from "../services/signup-service.js";
import { WaitlistService } from "../services/waitlist-service.js";
import { sendJson, sendJsonError } from "./responses.js";
import { createTicketRoutes } from "../routes/tickets.js";
import { TicketService } from "../services/ticket-service.js";
import { createRateLimiter } from "../security/rate-limiter.js";

const ROUTES = new Map([
  ["/health", { GET: handleHealth, HEAD: handleHealth }],
]);

const DOMAIN_ERROR_STATUS = Object.freeze({
  VALIDATION: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  NOT_FOUND: 404,
  BOOKING_NOT_FOUND: 404,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  CHECKOUT_EXPIRED: 409,
  INVENTORY_MISMATCH: 409,
  DUPLICATE_TIER: 409,
  DUPLICATE_REFERENCE: 409,
  DUPLICATE_WAITLIST_ENTRY: 409,
  DUPLICATE_EVENT: 409,
  DUPLICATE_EMAIL: 409,
  FORBIDDEN: 403,
  INVALID_CREDENTIALS: 401,
  INVALID_SESSION: 401,
  INVALID_CSRF_TOKEN: 403,
  USER_NOT_FOUND: 404,
  INVALID_TICKET: 400,
  DUPLICATE_TICKET: 409,
  TICKET_NOT_FOUND: 404,
});

function requestPath(target) {
  const rawTarget = target ?? "/";
  const absoluteTarget = /^[a-z][a-z\d+.-]*:\/\/[^/?#]*(\/[^?#]*)?/i.exec(
    rawTarget,
  );
  const rawPath =
    (absoluteTarget ? (absoluteTarget[1] ?? "/") : rawTarget).split(
      /[?#]/,
      1,
    )[0] || "/";
  const slashPath = rawPath.replace(/\\/g, "/");
  const rawFirstSegment = slashPath.split("/").filter(Boolean)[0] ?? "";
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
    decodedPath = decodeURIComponent(slashPath).replace(/\\/g, "/");
  } catch {
    const malformedApiPrefix = /^api%(?:$|[^0-9a-f]|[0-9a-f]$)/.test(
      rawFirstSegment,
    );
    return {
      api:
        decodedFirstSegment === "api" ||
        rawFirstSegment === "api" ||
        malformedApiPrefix,
      malformed: true,
    };
  }

  const pathname = posix.normalize(
    decodedPath.startsWith("/") ? decodedPath : `/${decodedPath}`,
  );
  const firstDecodedSegment = decodedPath.split("/").filter(Boolean)[0];
  const firstNormalizedSegment = pathname.split("/").filter(Boolean)[0];
  return {
    api:
      decodedFirstSegment === "api" ||
      firstDecodedSegment === "api" ||
      firstNormalizedSegment === "api",
    malformed: false,
    pathname,
  };
}

function parseConfiguredOrigin(value, settingName) {
  if (typeof value !== "string") {
    throw new TypeError(`${settingName} must be a valid HTTP(S) origin.`);
  }
  let origin;
  try {
    origin = new URL(value);
  } catch {
    throw new TypeError(`${settingName} must be a valid HTTP(S) origin.`);
  }
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.origin !== value
  ) {
    throw new TypeError(`${settingName} must contain only an HTTP(S) origin.`);
  }
  return origin;
}

export function createApiRouter(options = {}) {
  const {
    repository = new InMemoryRepository(),
    referenceGenerator,
    applicationOrigin,
    clock = { now: () => Date.now() },
    waitlistService: configuredWaitlistService,
  } = options;
  const isProduction = process.env.NODE_ENV === "production";
  const environmentOrigin = process.env.APP_ORIGIN;
  if (isProduction && (!environmentOrigin || !environmentOrigin.trim())) {
    throw new TypeError("APP_ORIGIN must be set in production.");
  }

  const parsedEnvironmentOrigin =
    environmentOrigin === undefined
      ? undefined
      : parseConfiguredOrigin(environmentOrigin, "APP_ORIGIN");
  const hasApplicationOrigin = Object.hasOwn(options, "applicationOrigin");
  const parsedApplicationOrigin = hasApplicationOrigin
    ? parseConfiguredOrigin(applicationOrigin, "applicationOrigin")
    : undefined;
  if (isProduction) {
    if (parsedEnvironmentOrigin.protocol !== "https:") {
      throw new TypeError("APP_ORIGIN must use HTTPS in production.");
    }
    if (
      parsedApplicationOrigin &&
      parsedApplicationOrigin.protocol !== "https:"
    ) {
      throw new TypeError("applicationOrigin must use HTTPS in production.");
    }
  }
  const resolvedOrigin =
    parsedApplicationOrigin?.origin ??
    parsedEnvironmentOrigin?.origin ??
    "http://localhost:3000";

  const signingSecret =
    options.ticketSigningSecret ?? process.env.TICKET_SIGNING_SECRET;

  if (
    isProduction &&
    (typeof signingSecret !== "string" ||
      Buffer.byteLength(signingSecret, "utf8") < 32)
  ) {
    throw new TypeError(
      "TICKET_SIGNING_SECRET must contain at least 32 bytes in production.",
    );
  }

  const ticketService =
    options.ticketService ??
    (typeof signingSecret === "string" &&
    Buffer.byteLength(signingSecret, "utf8") >= 32
      ? new TicketService(repository, { signingSecret, clock })
      : undefined);

  const bookingService = new BookingService(repository, {
    referenceGenerator,
    clock,
    ticketService,
  });
  const waitlistService =
    configuredWaitlistService ??
    new WaitlistService(repository, { clock, referenceGenerator });
  const sessionService = new SessionService(repository);
  const eventRoutes = createEventRoutes({
    eventService: new EventService(repository),
    bookingService,
    sessionService,
  });
  const bookingRoutes = createBookingRoutes({
    bookingService,
    sessionService,
  });
  const ticketRoutes = ticketService
    ? createTicketRoutes({ ticketService, sessionService })
    : null;
  const waitlistRoutes = createWaitlistRoutes({
    waitlistService,
    sessionService,
  });
  const authRoutes = createAuthRoutes({
    signupService: new SignupService(repository),
    loginService: new LoginService(repository),
    sessionService,
    applicationOrigin: resolvedOrigin,
  });

  const checkRateLimit = createRateLimiter(options.rateLimit);

  return async function routeApiRequest(req, res) {
    const path = requestPath(req.url);
    if (!path.api && path.pathname !== "/health") return false;
    if (path.api && !checkRateLimit(req, res)) return true;

    const head = req.method === "HEAD";
    if (path.malformed) {
      sendJsonError(
        res,
        400,
        "VALIDATION",
        "Malformed request path.",
        {},
        { head },
      );
      return true;
    }

    if (
      path.api &&
      path.pathname !== "/api" &&
      !path.pathname.startsWith("/api/")
    ) {
      sendJsonError(
        res,
        404,
        "NOT_FOUND",
        "API route not found.",
        {},
        { head },
      );
      return true;
    }

    const route = ROUTES.get(path.pathname);
    if (route) {
      const handler = Object.hasOwn(route, req.method)
        ? route[req.method]
        : undefined;
      if (!handler) {
        sendJsonError(
          res,
          405,
          "METHOD_NOT_ALLOWED",
          "Method not allowed.",
          { Allow: Object.keys(route).join(", ") },
          { head },
        );
        return true;
      }

      await handler(req, res);
      return true;
    }

    if (!path.api) return false;

    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (await authRoutes(req, res, path.pathname)) return true;
      if (await eventRoutes(req, res, path.pathname, url.searchParams))
        return true;
      if (await bookingRoutes(req, res, path.pathname)) return true;
      if (ticketRoutes && (await ticketRoutes(req, res, path.pathname)))
        return true;
      if (await waitlistRoutes(req, res, path.pathname)) return true;
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      const status = DOMAIN_ERROR_STATUS[error.code];
      if (status === undefined) throw error;
      const headers =
        path.pathname.startsWith("/api/auth/") ||
        path.pathname.startsWith("/api/bookings/") ||
        /^\/api\/events\/[^/]+\/bookings$/.test(path.pathname)
          ? { "Cache-Control": "no-store" }
          : {};
      sendJsonError(res, status, error.code, error.message, headers, { head });
      return true;
    }

    sendJsonError(res, 404, "NOT_FOUND", "API route not found.", {}, { head });
    return true;
  };
}

export const routeApiRequest = createApiRouter();
