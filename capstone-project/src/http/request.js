import { DomainError } from '../domain/errors.js';

const MAX_JSON_BODY_BYTES = 1024 * 1024;

export async function readJsonBody(req) {
  const contentType = req.headers['content-type'] ?? '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new DomainError('UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
  }

  const declaredLength = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
    req.resume();
    throw new DomainError('PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size.');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_JSON_BODY_BYTES) {
      req.resume();
      throw new DomainError('PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size.');
    }
    chunks.push(chunk);
  }

  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) {
    throw new DomainError('VALIDATION', 'A JSON request body is required.');
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new DomainError('VALIDATION', 'Request body must contain valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object.');
  }
  return body;
}
