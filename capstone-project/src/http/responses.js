export function sendJson(res, status, body, headers = {}, { head = false } = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...headers,
  });
  res.end(head ? undefined : payload);
}

export function sendJsonError(res, status, code, message, headers = {}, { head = false } = {}) {
  sendJson(res, status, { error: { code, message } }, headers, { head });
}
