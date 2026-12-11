import { createHmac, timingSafeEqual } from "node:crypto";
import { DomainError } from "../domain/errors.js";

export function createTicketSignature(ticketId, secret) {
  validateSecret(secret);

  if (typeof ticketId !== "string" || ticketId.trim() === "") {
    throw new DomainError("VALIDATION", "A valid ticket ID is required.");
  }

  return createHmac("sha256", secret).update(ticketId).digest("base64url");
}

export function createTicketQrToken(ticketId, secret) {
  return `${ticketId}.${createTicketSignature(ticketId, secret)}`;
}

export function verifyTicketQrToken(token, secret) {
  validateSecret(secret);

  if (typeof token !== "string") return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [ticketId, suppliedSignature] = parts;

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      ticketId,
    ) ||
    !/^[A-Za-z0-9_-]{43}$/.test(suppliedSignature)
  ) {
    return null;
  }

  const expected = Buffer.from(
    createTicketSignature(ticketId, secret),
    "base64url",
  );
  const supplied = Buffer.from(suppliedSignature, "base64url");

  if (
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  ) {
    return null;
  }

  return ticketId;
}

function validateSecret(secret) {
  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 32) {
    throw new DomainError(
      "VALIDATION",
      "Ticket signing secret must contain at least 32 bytes.",
    );
  }
}
