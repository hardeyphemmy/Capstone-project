import assert from 'node:assert/strict';
import { test } from 'node:test';

let moduleSequence = 0;

async function loadApi() {
  return import(`../js/api.js?test=${moduleSequence++}`);
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

async function withFetch(fetchImplementation, run) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchImplementation;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('signup and login send their backend payloads and logout sends then clears the CSRF token', async () => {
  const api = await loadApi();
  const calls = [];
  const responses = [
    jsonResponse({ data: { user: { id: 'user-1', role: 'organizer' }, csrfToken: 's'.repeat(43) } }, 201),
    jsonResponse({ data: { user: { id: 'user-2', role: 'attendee' }, csrfToken: 'l'.repeat(43) } }),
    jsonResponse({ data: { loggedOut: true } }),
    jsonResponse({ data: { csrfToken: 'r'.repeat(43) } }),
    jsonResponse({ data: { loggedOut: true } }),
  ];

  await withFetch(async (url, options) => {
    calls.push({ url, options });
    return responses.shift();
  }, async () => {
    const signupPayload = {
      role: 'organizer',
      fullName: 'Ada Obi',
      email: 'ada@example.com',
      organization: 'BuildHaus',
      password: 'Correct Horse 7!',
    };
    const registered = await api.register(signupPayload);
    assert.deepEqual(registered, { id: 'user-1', role: 'organizer' });

    const loginPayload = { email: 'ada@example.com', password: 'Correct Horse 7!' };
    const loggedIn = await api.login(loginPayload);
    assert.deepEqual(loggedIn, { id: 'user-2', role: 'attendee' });

    assert.equal(calls[0].url, '/api/auth/signup');
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].options.body), signupPayload);
    assert.equal(calls[0].options.headers['X-CSRF-Token'], undefined);
    assert.equal(calls[1].url, '/api/auth/login');
    assert.equal(calls[1].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[1].options.body), loginPayload);

    await api.logout();
    assert.equal(calls[2].url, '/api/auth/logout');
    assert.equal(calls[2].options.headers['X-CSRF-Token'], 'l'.repeat(43));

    await api.logout();
    assert.equal(calls[3].url, '/api/auth/csrf');
    assert.equal(calls[3].options.headers['X-CSRF-Token'], undefined);
    assert.equal(calls[4].url, '/api/auth/logout');
    assert.equal(calls[4].options.headers['X-CSRF-Token'], 'r'.repeat(43));

    for (const { options } of calls) {
      assert.equal(options.credentials, 'same-origin');
    }
  });
});

test('current-user lookup restores a missing CSRF token and uses it for logout', async () => {
  const api = await loadApi();
  const calls = [];
  const responses = [
    jsonResponse({ data: { user: { id: 'user-1', role: 'attendee' }, session: {} } }),
    jsonResponse({ data: { csrfToken: 'c'.repeat(43) } }),
    jsonResponse({ data: { loggedOut: true } }),
  ];

  await withFetch(async (url, options) => {
    calls.push({ url, options });
    return responses.shift();
  }, async () => {
    assert.deepEqual(await api.getCurrentUser(), { id: 'user-1', role: 'attendee' });
    assert.equal(calls[0].url, '/api/auth/me');
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[1].url, '/api/auth/csrf');
    assert.equal(calls[1].options.method, 'POST');
    assert.equal(calls[1].options.body, undefined);

    await api.logout();
    assert.equal(calls[2].options.headers['X-CSRF-Token'], 'c'.repeat(43));
  });
});

test('concurrent current-user lookups share one CSRF token rotation', async () => {
  const api = await loadApi();
  const calls = [];
  const responses = [
    jsonResponse({ data: { user: { id: 'attendee-1', role: 'attendee' }, session: {} } }),
    jsonResponse({ data: { user: { id: 'attendee-1', role: 'attendee' }, session: {} } }),
    jsonResponse({ data: { csrfToken: 'd'.repeat(43) } }),
  ];

  await withFetch(async (url, options) => {
    calls.push({ url, options });
    return responses.shift();
  }, async () => {
    const users = await Promise.all([api.getCurrentUser(), api.getCurrentUser()]);
    assert.deepEqual(users.map(({ id }) => id), ['attendee-1', 'attendee-1']);
    assert.equal(calls.filter(({ url }) => url === '/api/auth/csrf').length, 1);
  });
});

test('a 401 clears the in-memory CSRF token before the next authenticated mutation', async () => {
  const api = await loadApi();
  const calls = [];
  const responses = [
    jsonResponse({ data: { user: { id: 'user-1' }, csrfToken: 's'.repeat(43) } }),
    jsonResponse({ error: { code: 'INVALID_SESSION', message: 'Session expired.' } }, 401),
    jsonResponse({ error: { code: 'INVALID_SESSION', message: 'Session expired.' } }, 401),
  ];

  await withFetch(async (url, options) => {
    calls.push({ url, options });
    return responses.shift();
  }, async () => {
    await api.login({ email: 'ada@example.com', password: 'password' });
    await assert.rejects(
      api.getCurrentUser(),
      (error) => error instanceof api.ApiError && error.code === 'INVALID_SESSION',
    );
    await assert.rejects(
      api.logout(),
      (error) => error instanceof api.ApiError && error.code === 'INVALID_SESSION',
    );

    assert.equal(calls[0].url, '/api/auth/login');
    assert.equal(calls[1].url, '/api/auth/me');
    assert.equal(calls[2].url, '/api/auth/csrf');
    assert.equal(calls[2].options.headers['X-CSRF-Token'], undefined);
  });
});

test('backend errors preserve their code and malformed responses produce useful ApiErrors', async () => {
  const api = await loadApi();
  const responses = [
    jsonResponse({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' } }, 401),
    jsonResponse({ message: 'missing data envelope' }),
    {
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('invalid JSON'); },
    },
  ];

  await withFetch(async () => responses.shift(), async () => {
    await assert.rejects(
      api.login({ email: 'ada@example.com', password: 'wrong' }),
      (error) => error instanceof api.ApiError
        && error.code === 'INVALID_CREDENTIALS'
        && error.message === 'Invalid email or password.',
    );
    await assert.rejects(
      api.getCurrentUser(),
      (error) => error instanceof api.ApiError && error.code === 'INVALID_RESPONSE',
    );
    await assert.rejects(
      api.getCurrentUser(),
      (error) => error instanceof api.ApiError && error.code === 'INVALID_RESPONSE',
    );
  });
});

test('network failures are reported as ApiErrors', async () => {
  const api = await loadApi();
  await withFetch(async () => {
    throw new TypeError('fetch failed');
  }, async () => {
    await assert.rejects(
      api.getCurrentUser(),
      (error) => error instanceof api.ApiError && error.code === 'NETWORK',
    );
  });
});

test('attendee booking APIs load bookings, preview refunds and cancel with CSRF', async () => {
  const api = await loadApi();
  const calls = [];
  const token = 'b'.repeat(43);
  const responses = [
    jsonResponse({ data: { user: { id: 'attendee-1', role: 'attendee' }, session: {} } }),
    jsonResponse({ data: { csrfToken: token } }),
    jsonResponse({ data: [
      { reference: 'PENDING-1', status: 'pending' },
      { reference: 'PAID-0', status: 'paid' },
    ] }),
    jsonResponse({ data: { reference: 'PENDING-1', status: 'pending', refundAmountKobo: 0, refundPercent: 0 } }),
    jsonResponse({ data: { reference: 'PENDING-1', status: 'cancelled' } }),
    jsonResponse({ data: { reference: 'PAID-0', status: 'paid', refundAmountKobo: 0, refundPercent: 0 } }),
    jsonResponse({ data: { reference: 'PAID-0', status: 'refunded', refundAmountKobo: 0 } }),
  ];

  await withFetch(async (url, options) => {
    calls.push({ url, options });
    return responses.shift();
  }, async () => {
    await api.getCurrentUser();
    const bookings = await api.listMyBookings();
    assert.deepEqual(bookings.map(({ status }) => status), ['pending', 'paid']);
    assert.equal(calls[2].url, '/api/bookings/mine');
    assert.equal(calls[2].options.method, 'GET');
    assert.equal(calls[2].options.headers['X-CSRF-Token'], undefined);

    const pendingPreview = await api.previewBookingCancellation('PENDING /1');
    assert.equal(pendingPreview.refundAmountKobo, 0);
    assert.equal(pendingPreview.refundPercent, 0);
    assert.equal(calls[3].url, '/api/bookings/PENDING%20%2F1/refund-preview');
    const pendingResult = await api.cancelBooking('PENDING /1');
    assert.equal(pendingResult.status, 'cancelled');
    assert.equal(calls[4].options.method, 'DELETE');
    assert.equal(calls[4].options.headers['X-CSRF-Token'], token);

    const noRefundPreview = await api.previewBookingCancellation('PAID-0');
    assert.equal(noRefundPreview.refundAmountKobo, 0);
    assert.equal(noRefundPreview.refundPercent, 0);
    const refunded = await api.cancelBooking('PAID-0');
    assert.equal(refunded.status, 'refunded');
    assert.equal(refunded.refundAmountKobo, 0);
  });
});

test('booking API preserves ownership and cancellation failures', async () => {
  const api = await loadApi();
  const calls = [];
  const token = 'o'.repeat(43);
  const responses = [
    jsonResponse({ data: { user: { id: 'attendee-1', role: 'attendee' }, session: {} } }),
    jsonResponse({ data: { csrfToken: token } }),
    jsonResponse({ error: { code: 'FORBIDDEN', message: 'Booking not found.' } }, 403),
    jsonResponse({ error: { code: 'INVALID_STATE', message: 'This booking cannot be cancelled.' } }, 409),
  ];

  await withFetch(async (url, options) => {
    calls.push({ url, options });
    return responses.shift();
  }, async () => {
    await api.getCurrentUser();
    await assert.rejects(api.previewBookingCancellation('OTHER-OWNER'), { code: 'FORBIDDEN' });
    await assert.rejects(api.cancelBooking('ALREADY-CANCELLED'), { code: 'INVALID_STATE' });
    assert.equal(calls[3].options.method, 'DELETE');
    assert.equal(calls[3].options.headers['X-CSRF-Token'], token);
  });
});
