import test from 'node:test';
import assert from 'node:assert/strict';
import { moveTo } from '../lib/move.js';

const main = 'https://sparkandco.app';
const old = 'https://spark.sparkandco.workers.dev';
const chrome = 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36';
const androidApp = `${chrome} SparkAndroid/1.2`;

test('the main address answers itself', () => {
  assert.equal(moveTo({ url: `${main}/app`, main }), null);
  assert.equal(moveTo({ url: `${main}/auth/google`, main }), null);
});

test('www moves to the main address, keeping the path and query', () => {
  assert.deepEqual(moveTo({ url: 'https://www.sparkandco.app/apps?x=1', main }), { status: 301, location: `${main}/apps?x=1` });
  assert.equal(moveTo({ method: 'POST', url: 'https://www.sparkandco.app/api/ask', main }).status, 308);
});

test('pages on the old address move; the API, sign-in returns and the health check stay', () => {
  assert.deepEqual(moveTo({ url: `${old}/`, userAgent: chrome, main }), { status: 302, location: `${main}/` });
  assert.deepEqual(moveTo({ url: `${old}/login?next=1`, userAgent: chrome, main }), { status: 302, location: `${main}/login?next=1` });
  for (const p of ['/healthz', '/api/me', '/auth/google/callback?code=x', '/auth/app/redeem']) {
    assert.equal(moveTo({ url: `${old}${p}`, userAgent: chrome, main }), null, p);
  }
  assert.equal(moveTo({ method: 'POST', url: `${old}/api/brief`, userAgent: chrome, main }), null);
});

test('the Android app 1.2 keeps using the old address, but its sign-in (in Chrome) moves', () => {
  assert.equal(moveTo({ url: `${old}/app`, userAgent: androidApp, main }), null);
  assert.deepEqual(moveTo({ url: `${old}/auth/google?app=${'a'.repeat(43)}`, userAgent: chrome, main }),
    { status: 302, location: `${main}/auth/google?app=${'a'.repeat(43)}` });
});

test('other addresses (local testing, preview URLs) are left alone', () => {
  assert.equal(moveTo({ url: 'http://localhost:8799/app', main }), null);
  assert.equal(moveTo({ url: 'https://abc123-spark.sparkandco.workers.dev/', main }), null);
  assert.equal(moveTo({ url: `${old}/`, main: '' }), null);
});
