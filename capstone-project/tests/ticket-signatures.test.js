import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createTicketSignature,
  createTicketQrToken,
  verifyTicketQrToken,
} from "../src/security/ticket-signatures.js";

const secret = "test-signing-secret-at-least-32-bytes-long";
const ticketId = "123e4567-e89b-42d3-a456-426614174000";

test("creates and verifies a valid QR token", () => {
  const token = createTicketQrToken(ticketId, secret);

  assert.equal(verifyTicketQrToken(token, secret), ticketId);
});

test("rejects a token signed with a different secret", () => {
  const token = createTicketQrToken(ticketId, secret);

  assert.equal(
    verifyTicketQrToken(token, "another-secret-that-is-at-least-32-bytes"),
    null,
  );
});

test("rejects forged and malformed tokens", () => {
  assert.equal(verifyTicketQrToken("forged.token", secret), null);
  assert.equal(verifyTicketQrToken("", secret), null);
  assert.equal(verifyTicketQrToken(null, secret), null);
  assert.equal(verifyTicketQrToken("not-a-valid-token", secret), null);
});

test("rejects a token whose ticket ID has been changed", () => {
  const token = createTicketQrToken(ticketId, secret);
  const [, signature] = token.split(".");
  const changedId = "123e4567-e89b-42d3-a456-426614174001";

  assert.equal(verifyTicketQrToken(`${changedId}.${signature}`, secret), null);
});

test("rejects a token whose signature has been changed", () => {
  const token = createTicketQrToken(ticketId, secret);
  const [id, signature] = token.split(".");
  const changedSignature = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;

  assert.equal(verifyTicketQrToken(`${id}.${changedSignature}`, secret), null);
});

test("rejects signing secrets shorter than 32 bytes", () => {
  assert.throws(() => createTicketSignature(ticketId, "too-short"), {
    code: "VALIDATION",
  });

  assert.throws(() => verifyTicketQrToken("anything", "too-short"), {
    code: "VALIDATION",
  });
});

test("rejects invalid ticket IDs when creating signatures", () => {
  assert.throws(() => createTicketSignature("", secret), {
    code: "VALIDATION",
  });
});
