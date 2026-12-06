// The API against the real campus-dev database (BUILD_PLAN.md, Phase 3 "Tests"; spec §13).
// Needs DATABASE_URL in server/.env, and skips itself without it. Room IDs are looked up by
// name, so these work on any database seeded with the JKB map.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

const ROOMS = ['JKB 3106', 'JKB 3108', 'JKB 1129', 'JKB 4057', 'JKB 2114', 'JKB 1001A', 'JKB 3135', 'JKB 3012', 'JKB 1127', 'JKB 1125'];

describe.skipIf(!process.env.DATABASE_URL)('API on campus-dev', () => {
  let pool, app;
  const id = {};

  beforeAll(async () => {
    ({ pool } = await import('../db.js'));  // here, so it isn't loaded when skipped
    app = createApp({ db: pool, limits: { rooms: 1000, route: 1000 } });
    for (const room of ROOMS) id[room] = (await request(app).get('/api/rooms').query({ q: room })).body.room_id;
  });
  afterAll(() => pool?.end());

  const route = (rooms, extra = {}) => request(app).post('/api/route')
    .send({ room_ids: rooms.map((r) => id[r]), avoid_stairs: false, day_of_week: 1, time: '10:00', ...extra });
  const texts = (res) => res.body.steps.map((s) => s.text);

  // The standard error shape and nothing else (spec §7).
  const expectError = (res, status, code) => {
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { code, message: expect.any(String) } });
  };

  describe('room lookup', () => {
    it('finds a room, typed lowercase with no space', async () => {
      const res = await request(app).get('/api/rooms').query({ q: 'jkb3106' });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ room_id: id['JKB 3106'], building: 'JKB', room_number: '3106', level: 3, lng: expect.any(Number), lat: expect.any(Number) });
      expect(res.body.lng).toBeCloseTo(-111.65, 1);
      expect(res.body.lat).toBeCloseTo(40.25, 1);
    });

    it('finds a room number with a letter, typed lowercase', async () => {
      expect((await request(app).get('/api/rooms').query({ q: 'JKB 1001a' })).body.room_number).toBe('1001A');
    });

    it('sends 400 for a bad format and 404 for a room that isn\'t there', async () => {
      expectError(await request(app).get('/api/rooms').query({ q: 'the JKB' }), 400, 'BAD_ROOM_FORMAT');
      const res = await request(app).get('/api/rooms').query({ q: 'JKB 9999' });
      expectError(res, 404, 'ROOM_NOT_FOUND');
      expect(res.body.error.message).toBe('No room JKB 9999');
    });
  });

  describe('floor plans', () => {
    it('returns each JKB floor as a polygon feature', async () => {
      const res = await request(app).get('/api/buildings/jkb/floors');
      expect(res.status).toBe(200);
      expect(res.body.features.map((f) => f.properties)).toEqual([1, 2, 3, 4].map((level) => ({ building: 'JKB', level })));
      expect(res.body.features.every((f) => f.geometry.type === 'MultiPolygon')).toBe(true);
    });

    it('sends 404 for an unknown building', async () => {
      expectError(await request(app).get('/api/buildings/NOPE/floors'), 404, 'BUILDING_NOT_FOUND');
    });
  });

  describe('routes', () => {
    it('stays on one floor between two rooms on it', async () => {
      const res = await route(['JKB 3106', 'JKB 3108']);
      expect(res.status).toBe(200);
      expect(texts(res)).toEqual(['Start at JKB 3106.', 'Arrive at JKB 3108.']);
      expect(res.body.route.features.length).toBeGreaterThan(0);
      expect(res.body.route.features.every((f) => f.properties.level === 3)).toBe(true);
    });

    it('goes between floors on Monday at 10:00, by stairs when they\'re allowed', async () => {
      const res = await route(['JKB 3106', 'JKB 1129']);
      expect(res.status).toBe(200);
      expect(res.body.failed_legs).toEqual([]);
      expect(res.body.legs).toEqual([{ leg: 1, from: 'JKB 3106', to: 'JKB 1129', distance_m: expect.any(Number), minutes: expect.any(Number) }]);
      expect(texts(res)).toContain('Take the stairs to floor 1.');
      const levels = new Set(res.body.route.features.map((f) => f.properties.level));
      expect(levels).toContain(3);
      expect(levels).toContain(1);
    });

    it('uses the elevator, and no stairs, when avoiding stairs', async () => {
      const res = await route(['JKB 3106', 'JKB 1129'], { avoid_stairs: true });
      expect(res.status).toBe(200);
      expect(res.body.failed_legs).toEqual([]);
      expect(texts(res)).toContain('Take the elevator to floor 1.');
      expect(texts(res).some((t) => t.includes('stairs'))).toBe(false);
    });

    it('routes every leg of a multi-stop trip, with each leg\'s features tagged', async () => {
      const res = await route(['JKB 3106', 'JKB 1129', 'JKB 4057']);
      expect(res.body.legs.map((l) => [l.from, l.to])).toEqual([['JKB 3106', 'JKB 1129'], ['JKB 1129', 'JKB 4057']]);
      expect(new Set(res.body.route.features.map((f) => f.properties.leg))).toEqual(new Set([1, 2]));
      expect(texts(res).at(-1)).toBe('Arrive at JKB 4057.');
    });

    it('routes 10 stops in under 1 s', async () => {
      const stops = ROOMS;
      await route(stops);  // warm up the connection pool, as a running server would be
      const start = performance.now();
      const res = await route(stops, { avoid_stairs: true });
      expect(performance.now() - start).toBeLessThan(1000);
      expect(res.body.legs).toHaveLength(9);
      expect(res.body.failed_legs).toEqual([]);
    });
  });

  describe('building hours', () => {
    it('lists the closed building in failed_legs on Sunday, with a 200', async () => {
      const res = await route(['JKB 3106', 'JKB 1129'], { day_of_week: 0 });
      expect(res.status).toBe(200);
      expect(res.body.failed_legs).toEqual([{ leg: 1, from: 'JKB 3106', to: 'JKB 1129', reason: 'BUILDING_CLOSED', message: 'JKB is closed at that time.' }]);
      expect(res.body.legs).toEqual([]);
      expect(res.body.route.features).toEqual([]);
    });

    it('fills in a missing day and time with now in Provo, not UTC', async () => {
      const provoNow = () => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/Denver', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(new Date()).map((p) => [p.type, p.value]));
        return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday), time: `${parts.hour}:${parts.minute}` };
      };
      const before = provoNow();
      const res = await request(app).post('/api/route').send({ room_ids: [id['JKB 3106'], id['JKB 1129']], avoid_stairs: false });
      const after = provoNow();
      expect(res.status).toBe(200);
      expect([before.day, after.day]).toContain(res.body.trip.day_of_week);
      expect([before.time, after.time]).toContain(res.body.trip.time);
    });

    it('keeps late-night routes out of closed buildings', async () => {
      // JKB closes at 23:00 on Mondays. At 23:30 no edge that touches a JKB floor can be used,
      // though the outdoor walkways still can.
      const edges = async (time) => (await pool.query(`
        select count(*)::int as total,
               count(*) filter (where exists (
                 select 1 from nodes n join floors f using (floor_id) join buildings b using (building_id)
                 where n.node_id in (e.source, e.target) and b.code = 'JKB'))::int as jkb
        from routable_edges(false, 1::smallint, $1::time) e`, [time])).rows[0];
      expect((await edges('10:00')).jkb).toBeGreaterThan(0);
      const late = await edges('23:30');
      expect(late.jkb).toBe(0);
      expect(late.total).toBeGreaterThan(0);

      const res = await route(['JKB 3106', 'JKB 1129'], { time: '23:30' });
      expect(res.status).toBe(200);
      expect(res.body.failed_legs.map((f) => f.reason)).toEqual(['BUILDING_CLOSED']);
      expect(res.body.route.features).toEqual([]);
    });
  });

  describe('errors', () => {
    it('sends the standard shape on every 400 and 404', async () => {
      expectError(await route(['JKB 3106']), 400, 'BAD_REQUEST');
      expectError(await route(['JKB 3106', 'JKB 3106']), 400, 'BAD_REQUEST');
      expectError(await request(app).post('/api/route').send({ room_ids: [id['JKB 3106'], 2 ** 31 - 1], avoid_stairs: false }), 400, 'ROOM_NOT_FOUND');
      expectError(await request(app).get('/api/nope'), 404, 'NOT_FOUND');
    });
  });
});
