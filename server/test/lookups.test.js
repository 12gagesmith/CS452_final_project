// GET /api/rooms, GET /api/buildings and GET /api/buildings/:code/floors against a fake db,
// which returns canned rows and records the parameters each query got. No database needed.
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';

function fakeDb(rows = []) {
  const params = [];
  return { params, query: async (sql, p) => { params.push(p); return { rows }; } };
}

afterEach(() => vi.restoreAllMocks());

describe('GET /api/rooms', () => {
  const jkb3106 = { room_id: 60, building: 'JKB', room_number: '3106', level: 3, lng: -111.65, lat: 40.25 };

  it('looks up the room in uppercase and returns it', async () => {
    const db = fakeDb([jkb3106]);
    const res = await request(createApp({ db })).get('/api/rooms').query({ q: 'jkb3106' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(jkb3106);
    expect(db.params).toEqual([['JKB', '3106']]);
  });

  it('sends 400 BAD_ROOM_FORMAT without querying, for input that isn\'t a room', async () => {
    const db = fakeDb();
    for (const q of [{ q: 'hello world' }, {}, { q: ['JKB 3106', 'JKB 3108'] }]) {
      const res = await request(createApp({ db })).get('/api/rooms').query(q);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_ROOM_FORMAT');
    }
    expect(db.params).toEqual([]);
  });

  it('sends 404 ROOM_NOT_FOUND, saying the room is not mapped', async () => {
    const res = await request(createApp({ db: fakeDb() })).get('/api/rooms').query({ q: 'esc 101' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'ROOM_NOT_FOUND', message: 'That room is not mapped' } });
  });

  it('sends a generic 500 when the database fails, leaking nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = { query: async () => { throw new Error('password authentication failed for user "postgres.exampleref" at aws-0-us-west-1.pooler.supabase.com'); } };
    const res = await request(createApp({ db })).get('/api/rooms').query({ q: 'JKB 3106' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'Something went wrong on our end. Try again in a moment.' } });
  });
});

describe('GET /api/buildings', () => {
  it('lists the mapped buildings as { code, name }, cacheable for an hour', async () => {
    const jkb = { code: 'JKB', name: 'Jesse Knight Building' };
    const res = await request(createApp({ db: fakeDb([jkb]) })).get('/api/buildings');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([jkb]);
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
  });
});

describe('GET /api/buildings/:code/floors', () => {
  const plan = { type: 'MultiPolygon', coordinates: [] };

  it('returns one feature per floor, tagged with building and level, cacheable for an hour', async () => {
    const db = fakeDb([{ code: 'JKB', level: 1, geometry: plan }, { code: 'JKB', level: 2, geometry: plan }]);
    const res = await request(createApp({ db })).get('/api/buildings/jkb/floors');
    expect(res.status).toBe(200);
    expect(db.params).toEqual([['JKB']]);
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
    expect(res.body).toEqual({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { building: 'JKB', level: 1 }, geometry: plan },
        { type: 'Feature', properties: { building: 'JKB', level: 2 }, geometry: plan },
      ],
    });
  });

  it('returns no features for a building with no floors mapped yet', async () => {
    const res = await request(createApp({ db: fakeDb([{ code: 'TMCB', level: null, geometry: null }]) })).get('/api/buildings/TMCB/floors');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ type: 'FeatureCollection', features: [] });
  });

  it('sends 404 BUILDING_NOT_FOUND for an unknown code, and doesn\'t cache it', async () => {
    const res = await request(createApp({ db: fakeDb() })).get('/api/buildings/xyz/floors');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'BUILDING_NOT_FOUND', message: 'No building XYZ' } });
    expect(res.headers['cache-control']).toBeUndefined();
  });
});
