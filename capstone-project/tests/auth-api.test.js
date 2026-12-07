import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { SESSION_COOKIE_NAME } from '../src/http/authentication.js';
import { createApiRouter } from '../src/http/router.js';
import { createApp } from '../src/server/app.js';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';

async function withAuthServer(run, { secure = false } = {}) {
  const repository = new InMemoryRepository();
  const routeApiRequest = createApiRouter({ repository });
  const apiRouter = (req, res) => {
    if (secure) req.socket.encrypted = true;
    return routeApiRequest(req, res);
  };
  const server = createServer(createApp({ apiRouter }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    return await run(`http://127.0.0.1:${server.address().port}`, repository);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function postJson(baseUrl, path, body, headers = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function responseCookies(response) {
  return response.headers.getSetCookie();
}

function cookiePair(cookies, name) {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  assert.ok(cookie, `Expected ${name} cookie.`);
  return cookie.split(';', 1)[0];
}

function cookieValue(cookiePairValue) {
  return cookiePairValue.slice(cookiePairValue.indexOf('=') + 1);
}

function cookieRequestHeader(cookies) {
  return cookies.map((cookie) => cookie.split(';', 1)[0]).join('; ');
}

test('signup and login issue opaque session cookies and expose the authenticated user', async () => {
  await withAuthServer(async (baseUrl) => {
    const signupResponse = await postJson(baseUrl, '/api/auth/signup', {
      role: 'attendee',
      fullName: 'Ada Obi',
      email: 'ada@example.com',
      password: 'Correct Horse 7!',
    });
    assert.equal(signupResponse.status, 201);
    assert.equal(signupResponse.headers.get('cache-control'), 'no-store');
    const signupBody = await signupResponse.json();
    assert.equal(signupBody.data.user.email, 'ada@example.com');
    assert.equal(Object.hasOwn(signupBody.data.user, 'passwordHash'), false);
    assert.equal(Object.hasOwn(signupBody.data, 'sessionId'), false);
    assert.match(signupBody.data.csrfToken, /^[A-Za-z0-9_-]{43}$/);

    const signupCookies = responseCookies(signupResponse);
    assert.equal(signupCookies.length, 1);
    const sessionCookie = signupCookies.find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`));
    assert.match(sessionCookie, /; HttpOnly(?:;|$)/);
    assert.match(sessionCookie, /; SameSite=Lax(?:;|$)/);
    assert.match(sessionCookie, /; Path=\/(?:;|$)/);
    assert.match(sessionCookie, /; Max-Age=43200(?:;|$)/);
    assert.equal(sessionCookie.includes('; Secure'), false);
    const sessionId = cookieValue(cookiePair(signupCookies, SESSION_COOKIE_NAME));
    assert.match(sessionId, /^[A-Za-z0-9_-]{43}$/);

    const currentUserResponse = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieRequestHeader(signupCookies) },
    });
    assert.equal(currentUserResponse.status, 200);
    const currentUserBody = await currentUserResponse.json();
    assert.deepEqual(currentUserBody.data.user, signupBody.data.user);
    assert.equal(Object.hasOwn(currentUserBody.data.session, 'id'), false);
    assert.equal(Object.hasOwn(currentUserBody.data.session, 'csrfTokenHash'), false);

    const loginResponse = await postJson(baseUrl, '/api/auth/login', {
      email: ' ADA@EXAMPLE.COM ',
      password: 'Correct Horse 7!',
    });
    assert.equal(loginResponse.status, 200);
    const loginBody = await loginResponse.json();
    assert.deepEqual(loginBody.data.user, signupBody.data.user);
    assert.equal(Object.hasOwn(loginBody.data.user, 'passwordHash'), false);
    assert.equal(Object.hasOwn(loginBody.data, 'sessionId'), false);
    const loginSessionCookie = cookiePair(responseCookies(loginResponse), SESSION_COOKIE_NAME);
    assert.notEqual(cookieValue(loginSessionCookie), sessionId);
  });
});

test('missing and invalid sessions are rejected while health and event browsing stay public', async () => {
  await withAuthServer(async (baseUrl) => {
    const missing = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(missing.status, 401);
    assert.deepEqual(await missing.json(), {
      error: { code: 'INVALID_SESSION', message: 'Session is invalid or no longer active.' },
    });
    assert.equal(missing.headers.get('cache-control'), 'no-store');

    const invalid = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=malformed` },
    });
    assert.equal(invalid.status, 401);
    assert.deepEqual(await invalid.json(), {
      error: { code: 'INVALID_SESSION', message: 'Session is invalid or no longer active.' },
    });

    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const events = await fetch(`${baseUrl}/api/events`);
    assert.equal(events.status, 200);
  });
});

test('logout requires CSRF verification, revokes the session and clears cookies', async () => {
  await withAuthServer(async (baseUrl) => {
    const signup = await postJson(baseUrl, '/api/auth/signup', {
      role: 'attendee',
      fullName: 'Ada Obi',
      email: 'ada@example.com',
      password: 'Correct Horse 7!',
    });
    const signupBody = await signup.json();
    const cookies = responseCookies(signup);
    const requestHeaders = { Cookie: cookieRequestHeader(cookies) };

    const missingCsrfLogout = await postJson(
      baseUrl,
      '/api/auth/logout',
      {},
      requestHeaders,
    );
    assert.equal(missingCsrfLogout.status, 403);
    assert.deepEqual(await missingCsrfLogout.json(), {
      error: { code: 'INVALID_CSRF_TOKEN', message: 'CSRF token is invalid.' },
    });

    const malformedCsrfLogout = await postJson(
      baseUrl,
      '/api/auth/logout',
      {},
      { ...requestHeaders, 'X-CSRF-Token': 'malformed' },
    );
    assert.equal(malformedCsrfLogout.status, 403);
    assert.deepEqual(await malformedCsrfLogout.json(), {
      error: { code: 'INVALID_CSRF_TOKEN', message: 'CSRF token is invalid.' },
    });

    const rejectedLogout = await postJson(
      baseUrl,
      '/api/auth/logout',
      {},
      { ...requestHeaders, 'X-CSRF-Token': randomBytes(32).toString('base64url') },
    );
    assert.equal(rejectedLogout.status, 403);
    assert.deepEqual(await rejectedLogout.json(), {
      error: { code: 'INVALID_CSRF_TOKEN', message: 'CSRF token is invalid.' },
    });

    const stillAuthenticated = await fetch(`${baseUrl}/api/auth/me`, {
      headers: requestHeaders,
    });
    assert.equal(stillAuthenticated.status, 200);

    const logout = await postJson(
      baseUrl,
      '/api/auth/logout',
      {},
      { ...requestHeaders, 'X-CSRF-Token': signupBody.data.csrfToken },
    );
    assert.equal(logout.status, 200);
    assert.deepEqual(await logout.json(), { data: { loggedOut: true } });
    const clearedCookies = responseCookies(logout);
    assert.equal(clearedCookies.length, 1);
    assert.ok(clearedCookies[0].includes('; Max-Age=0'));

    const afterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: requestHeaders,
    });
    assert.equal(afterLogout.status, 401);
  });
});

test('HTTPS auth responses mark the session cookie Secure and HttpOnly', async () => {
  await withAuthServer(async (baseUrl) => {
    const response = await postJson(baseUrl, '/api/auth/signup', {
      role: 'organizer',
      fullName: 'Ada Obi',
      email: 'ada@example.com',
      password: 'Correct Horse 7!',
      organization: 'BuildHaus',
    });
    assert.equal(response.status, 201);
    const cookies = responseCookies(response);
    const sessionCookie = cookies.find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`));

    assert.match(sessionCookie, /; Secure(?:;|$)/);
    assert.match(sessionCookie, /; HttpOnly(?:;|$)/);
  }, { secure: true });
});
