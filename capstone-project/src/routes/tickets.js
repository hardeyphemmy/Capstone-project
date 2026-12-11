import {
  requireAuthenticatedSession,
  verifyRequestCsrfToken,
} from "../http/authentication.js";
import { readJsonBody } from "../http/request.js";
import { sendJson, sendJsonError } from "../http/responses.js";

const PRIVATE_HEADERS = Object.freeze({ "Cache-Control": "no-store" });

export function createTicketRoutes({ ticketService, sessionService }) {
  return async function handleTicketRoutes(req, res, pathname) {
    if (pathname === "/api/tickets/mine") {
      const head = req.method === "HEAD";

      if (req.method !== "GET" && !head) {
        sendJsonError(
          res,
          405,
          "METHOD_NOT_ALLOWED",
          "Method not allowed.",
          { Allow: "GET, HEAD" },
          { head },
        );
        return true;
      }

      const user = requireAuthenticatedSession(req, sessionService).user;
      const tickets = ticketService.listMine(user);
      sendJson(res, 200, { data: tickets }, PRIVATE_HEADERS, { head });
      return true;
    }

    if (pathname !== "/api/tickets/check-in") return false;

    if (req.method !== "POST") {
      sendJsonError(res, 405, "METHOD_NOT_ALLOWED", "Method not allowed.", {
        Allow: "POST",
      });
      return true;
    }

    const authentication = requireAuthenticatedSession(req, sessionService);
    verifyRequestCsrfToken(req, sessionService, authentication.sessionId);

    const body = await readJsonBody(req);
    const ticket = ticketService.checkIn(body.qrToken, authentication.user);

    // Do not return the signed token in the staff response.
    const { qrToken, ...ticketData } = ticket;
    sendJson(res, 200, { data: ticketData }, PRIVATE_HEADERS);
    return true;
  };
}
