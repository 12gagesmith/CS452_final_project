// The app's plumbing (BUILD_PLAN.md, Phase 3 "App setup"): health check, error shape, the
// JSON 404, security headers and rate limits. A fake db is enough; none of this queries it.
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { errorHandler } from '../lib/errors.js';

const fakeDb = { query: async () => ({ rows: [] }) };
const app = createApp({ db: fakeDb });

afterEach(() => vi.restoreAllMocks());

describe('app setup', () => {
  it('answers the health check', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('sends JSON 404s for unknown /api paths', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.type).toBe('application/json');
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'No API endpoint GET /api/nope' } });
  });

  it('turns a body that isn\'t JSON into a 400 with the standard shape', async () => {
    const res = await request(app).post('/api/route').set('content-type', 'application/json').send('{"room_ids": [1,');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('turns an oversized body into a 400', async () => {
    const res = await request(app).post('/api/route').send({ padding: 'x'.repeat(25_000) });
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: 'BAD_REQUEST', message: 'The request body is too large.' });
  });

  it('lets MapLibre and OpenFreeMap through the Content-Security-Policy', async () => {
    const csp = (await request(app).get('/api/health')).headers['content-security-policy'];
    expect(csp).toContain("connect-src 'self' https://tiles.openfreemap.org");
    expect(csp).toContain("img-src 'self' data: blob: https://tiles.openfreemap.org");
    expect(csp).toContain("worker-src 'self' blob:");
  });
});

describe('errors', () => {
  it('logs an unexpected error but sends only a generic 500', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = express()
      .get('/boom', () => { throw new Error('relation "secret_table" does not exist at db.example.supabase.co'); })
      .use(errorHandler);
    const res = await request(boom).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'Something went wrong on our end. Try again in a moment.' } });
    expect(JSON.stringify(res.body)).not.toMatch(/secret_table|supabase/);
    expect(log).toHaveBeenCalledOnce();
  });
});

describe('rate limits', () => {
  const limited = () => createApp({ db: fakeDb, limits: { rooms: 1, route: 1 } });

  it('sends a 429 RATE_LIMITED once an address uses up its limit', async () => {
    const app = limited();
    await request(app).get('/api/rooms');
    const res = await request(app).get('/api/rooms');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers.ratelimit).toBeDefined();
  });

  it('counts each address behind the proxy on its own (trust proxy)', async () => {
    const app = limited();
    const from = (ip) => request(app).get('/api/rooms').set('X-Forwarded-For', ip);
    await from('203.0.113.1');
    expect((await from('203.0.113.2')).status).not.toBe(429);
    expect((await from('203.0.113.1')).status).toBe(429);
  });

  it('doesn\'t limit the health check', async () => {
    const app = limited();
    await request(app).get('/api/health');
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});
