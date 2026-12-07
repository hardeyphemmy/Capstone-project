import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createApp } from '../src/server/app.js';

let server;
let baseUrl;

before(async () => {
  server = createServer(createApp());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test('GET /health returns the health JSON response', async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/json(?:;|$)/);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('unknown API routes return a JSON 404', async () => {
  const response = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(response.status, 404);
  assert.match(response.headers.get('content-type'), /^application\/json(?:;|$)/);
  assert.deepEqual(await response.json(), {
    error: { code: 'NOT_FOUND', message: 'API route not found.' },
  });
});

test('unsupported methods on /health return 405', async () => {
  const response = await fetch(`${baseUrl}/health`, { method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
  assert.match(response.headers.get('content-type'), /^application\/json(?:;|$)/);
});

test('existing frontend routes and assets remain available', async () => {
  const routes = [
    ['/', 'text/html'],
    ['/pages/explore.html', 'text/html'],
    ['/css/base.css', 'text/css'],
    ['/js/pages/home.js', 'text/javascript'],
    ['/assets/img/events/music.svg', 'image/svg+xml'],
  ];

  for (const [path, contentType] of routes) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.get('content-type').startsWith(contentType), path);
    assert.ok((await response.arrayBuffer()).byteLength > 0, path);
  }
});

test('missing static files return 404', async () => {
  const response = await fetch(`${baseUrl}/pages/does-not-exist.html`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('content-type'), 'text/plain');
});

test('path traversal cannot expose private project files', async () => {
  const response = await fetch(`${baseUrl}/css/..%2fpackage.json`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('content-type'), 'text/plain');
  assert.doesNotMatch(await response.text(), /event-ticketing-capstone/);
});
