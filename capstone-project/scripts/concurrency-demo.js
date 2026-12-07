import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApiRouter } from '../src/http/router.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';
import { createApp } from '../src/server/app.js';

async function postJson(baseUrl, path, body) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function main() {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-concurrency-'));
  const repository = new SQLiteRepository({
    dbPath: join(directory, 'events.sqlite'),
  });
  const server = createServer(createApp({
    apiRouter: createApiRouter({ repository }),
  }));

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const eventResponse = await postJson(baseUrl, '/api/events', {
      title: 'Last Ticket Concurrency Demo',
      city: 'Lagos',
      venue: 'Community Hall',
      date: '2027-01-15T18:00:00.000Z',
    });
    assert.equal(eventResponse.status, 201);
    const event = (await eventResponse.json()).data;

    const tierResponse = await postJson(baseUrl, `/api/events/${event.id}/tiers`, {
      name: 'Last Seat',
      priceKobo: 1000,
      capacity: 1,
    });
    assert.equal(tierResponse.status, 201);
    const tier = (await tierResponse.json()).data;

    const publishResponse = await postJson(baseUrl, `/api/events/${event.id}/publish`);
    assert.equal(publishResponse.status, 200);

    const attempts = await Promise.all(Array.from({ length: 50 }, async () => {
      const response = await postJson(baseUrl, `/api/events/${event.id}/bookings`, {
        tierId: tier.id,
        quantity: 1,
      });
      return { status: response.status, body: await response.json() };
    }));

    const successful = attempts.filter((attempt) => attempt.status === 201);
    const soldOut = attempts.filter((attempt) => (
      attempt.status === 409 && attempt.body.error?.code === 'SOLD_OUT'
    ));
    assert.equal(successful.length, 1);
    assert.equal(soldOut.length, 49);
    assert.equal(repository.getEvent(event.id).tiers[0].sold, 1);
    assert.equal(repository.getBookingReferenceLookup().size(), 1);

    console.log('Concurrent attempts: 50');
    console.log(`Bookings created: ${successful.length}`);
    console.log(`Rejected as SOLD_OUT: ${soldOut.length}`);
    console.log('Inventory: 1/1 ticket sold; capacity was not exceeded.');
  } finally {
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    repository.close();
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
