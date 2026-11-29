import test from 'node:test';
import assert from 'node:assert/strict';
import { clientKey, createRateLimiter, readJsonBody } from './rateLimit';
import { createNominatimClient } from '../geospatial/nominatim';

test('rate limiter allows a burst, then refuses until tokens refill', () => {
  const limiter = createRateLimiter({ limit: 3, windowMs: 3000 });
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(limiter.check('ip', t0).allowed, true);
  const refused = limiter.check('ip', t0);
  assert.equal(refused.allowed, false);
  assert.equal(refused.retryAfterSeconds, 1);
  assert.equal(limiter.check('other-ip', t0).allowed, true, 'keys are independent');
  assert.equal(limiter.check('ip', t0 + 1000).allowed, true, 'one token refills per second');
});

test('rate limiter keeps memory bounded', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2 });
  limiter.check('a', 0);
  limiter.check('b', 0);
  limiter.check('c', 0); // evicts "a"
  assert.equal(limiter.check('a', 0).allowed, true);
});

test('client key ignores caller-supplied X-Forwarded-For entries', () => {
  const spoofed = new Headers({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' });
  assert.equal(clientKey(spoofed, 1), '198.51.100.7');
  assert.equal(clientKey(spoofed, 2), '203.0.113.9');
  assert.equal(clientKey(new Headers(), 1), 'unknown');
});

test('readJsonBody rejects oversized bodies and parses small ones', async () => {
  const small = new Request('http://x', { method: 'POST', body: '{"a":1}' });
  assert.deepEqual(await readJsonBody(small, 100), { a: 1 });
  const large = new Request('http://x', { method: 'POST', body: JSON.stringify({ a: 'x'.repeat(500) }) });
  assert.equal(await readJsonBody(large, 100), undefined);
  const invalid = new Request('http://x', { method: 'POST', body: '{nope' });
  await assert.rejects(readJsonBody(invalid, 100), SyntaxError);
});

test('Nominatim client caches results and refuses when the throttle queue is too long', async () => {
  let calls = 0;
  const fetcher = (async () => {
    calls++;
    return Response.json([]);
  }) as typeof fetch;
  const client = createNominatimClient({ fetcher, minIntervalMs: 1000, maxWaitMs: 1500 });
  await client.search('Shah Alam');
  await client.search('  shah   alam ');
  assert.equal(calls, 1, 'normalised repeat is served from cache');
  const second = client.search('Klang'); // waits ~1s for its slot
  await assert.rejects(client.search('Ipoh'), /busy/); // would wait ~2s
  await second;
  assert.equal(calls, 2);
});
