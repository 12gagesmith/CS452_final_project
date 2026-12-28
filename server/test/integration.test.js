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

  // Stops by room name, such as 'JKB 3106', or a pin as { lng, lat }.
  const stopsOf = (stops) => stops.map((s) => (typeof s === 'string' ? { room_id: id[s] } : s));
  const route = (stops, extra = {}) => request(app).post('/api/route')
    .send({ stops: stopsOf(stops), avoid_stairs: false, day_of_week: 1, time: '10:00', ...extra });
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
      // A room missing from a mapped building, and a building with no indoor map, read the same.
      for (const q of ['JKB 9999', 'ESC 101']) {
        const res = await request(app).get('/api/rooms').query({ q });
        expectError(res, 404, 'ROOM_NOT_FOUND');
        expect(res.body.error.message).toBe('That room is not mapped');
      }
    });
  });

  describe('mapped buildings', () => {
    it('lists the buildings that have rooms, JKB among them', async () => {
      const res = await request(app).get('/api/buildings');
      expect(res.status).toBe(200);
      expect(res.body).toContainEqual({ code: 'JKB', name: 'Jesse Knight Building' });
      const { rows } = await pool.query('select distinct b.code from rooms join buildings b using (building_id) order by 1');
      expect(res.body.map((b) => b.code)).toEqual(rows.map((r) => r.code));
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

    it('says STAIRS_ONLY, naming both rooms, when only stairs reach a stop', async () => {
      // Every JKB room has a step-free way in, so make one that doesn't: inside a transaction
      // that's rolled back, close the elevators, ramps and outdoor walkways to step-free
      // routes. JKB has entrances on several floors, so closing the outdoors too keeps a way
      // around outside from counting, whatever the walkways look like after a reseed.
      // The route endpoint only calls db.query, so the app can run on that one connection.
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query(`update edges set accessible = false where edge_type in ('elevator', 'ramp', 'outdoor')`);
        const inTransaction = createApp({ db: client, limits: { rooms: 1000, route: 1000 } });
        const trip = { stops: stopsOf(['JKB 3106', 'JKB 1129']), day_of_week: 1, time: '10:00' };

        const stepFree = await request(inTransaction).post('/api/route').send({ ...trip, avoid_stairs: true });
        expect(stepFree.status).toBe(200);
        expect(stepFree.body.failed_legs).toEqual([{
          leg: 1, from: 'JKB 3106', to: 'JKB 1129', reason: 'STAIRS_ONLY', message: "There's no step-free way from JKB 3106 to JKB 1129.",
        }]);
        const withStairs = await request(inTransaction).post('/api/route').send({ ...trip, avoid_stairs: false });
        expect(withStairs.body.failed_legs).toEqual([]);
      } finally {
        await client.query('rollback');
        client.release();
      }
    });

    it('walks through a room only when it\'s a stop', async () => {
      // Inside a transaction that's rolled back, give JKB 3108 a second door, so that it joins
      // JKB 3106 and 1129 with two 1 m edges: a shortcut far shorter than the real way.
      const client = await pool.connect();
      try {
        await client.query('begin');
        const inTransaction = createApp({ db: client, limits: { rooms: 1000, route: 1000 } });
        const meters = async (...rooms) => {
          const res = await request(inTransaction).post('/api/route')
            .send({ stops: stopsOf(rooms), avoid_stairs: false, day_of_week: 1, time: '10:00' });
          expect(res.status).toBe(200);
          expect(res.body.failed_legs).toEqual([]);
          return res.body.legs.map((l) => l.distance_m);
        };
        const before = await meters('JKB 3106', 'JKB 1129');
        await client.query(`
          insert into edges (source, target, cost, reverse_cost, edge_type, accessible)
          select r.node_id, via.node_id, 1, 1, 'elevator', true
          from rooms r, rooms via
          where r.room_id = any($1::int[]) and via.room_id = $2`, [[id['JKB 3106'], id['JKB 1129']], id['JKB 3108']]);

        expect(await meters('JKB 3106', 'JKB 1129')).toEqual(before);
        expect(await meters('JKB 3106', 'JKB 3108', 'JKB 1129')).toEqual([1, 1]);
      } finally {
        await client.query('rollback');
        client.release();
      }
    });

    it('routes every leg of a multi-stop trip, with each leg\'s features tagged', async () => {
      const res = await route(['JKB 3106', 'JKB 1129', 'JKB 4057']);
      expect(res.body.legs.map((l) => [l.from, l.to])).toEqual([['JKB 3106', 'JKB 1129'], ['JKB 1129', 'JKB 4057']]);
      expect(new Set(res.body.route.features.map((f) => f.properties.leg))).toEqual(new Set([1, 2]));
      // Each line's step is one of its own leg's, and the steps come in walking order.
      const { steps, route: { features } } = res.body;
      expect(features.every((f) => steps[f.properties.step].leg === f.properties.leg)).toBe(true);
      const order = features.map((f) => f.properties.step);
      expect(order).toEqual(order.toSorted((x, y) => x - y));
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

  describe('dropped pins', () => {
    const LAKE = { lng: -111.75, lat: 40.25 };  // out on Utah Lake, kilometers from any path
    let pin;  // about 5 m north of the outdoor node nearest JKB 3106's door

    beforeAll(async () => {
      const { rows } = await pool.query(`
        select ST_X(n.geom) as lng, ST_Y(n.geom) as lat
        from nodes n, rooms r join nodes door on door.node_id = r.node_id
        where n.floor_id is null and r.room_id = $1
        order by n.geom::geography <-> door.geom::geography
        limit 1`, [id['JKB 3106']]);
      pin = { lng: rows[0].lng, lat: rows[0].lat + 0.000045 };  // 0.000045° of latitude is about 5 m
    });
    const nearest = (spot) => request(app).get('/api/pins/nearest').query(spot);

    it('finds the outdoor node nearest a pin, and how far away it is', async () => {
      const res = await nearest(pin);
      expect(res.status).toBe(200);
      expect(res.body.distance_m).toBeLessThanOrEqual(5);
      const { rows } = await pool.query(
        'select floor_id from nodes where ST_X(geom) = $1 and ST_Y(geom) = $2', [res.body.lng, res.body.lat]);
      expect(rows).toEqual([{ floor_id: null }]);
    });

    it('refuses a pin far from every path, both when it\'s dropped and in a route', async () => {
      expectError(await nearest(LAKE), 400, 'PIN_TOO_FAR');
      const res = await route([LAKE, 'JKB 3106']);
      expectError(res, 400, 'PIN_TOO_FAR');
      expect(res.body.error.message).toBe('Pin 1 is too far from a campus path. Move it closer to one.');
    });

    it('routes from a pin into JKB to a room', async () => {
      const res = await route([pin, 'JKB 3106']);
      expect(res.status).toBe(200);
      expect(res.body.failed_legs).toEqual([]);
      expect(res.body.legs).toEqual([{ leg: 1, from: 'Pin 1', to: 'JKB 3106', distance_m: expect.any(Number), minutes: expect.any(Number) }]);
      expect(texts(res)[0]).toBe('Start at Pin 1.');
      expect(texts(res)).toContain('Enter JKB.');
      expect(texts(res).at(-1)).toBe('Arrive at JKB 3106.');
    });

    it('routes through pins anywhere in the list, numbering them in order', async () => {
      const other = { lng: pin.lng + 0.0006, lat: pin.lat };  // about 50 m east
      const res = await route(['JKB 3106', pin, 'JKB 1129', other]);
      expect(res.status).toBe(200);
      expect(res.body.failed_legs).toEqual([]);
      expect(res.body.legs.map((l) => [l.from, l.to])).toEqual([['JKB 3106', 'Pin 1'], ['Pin 1', 'JKB 1129'], ['JKB 1129', 'Pin 2']]);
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
      const res = await request(app).post('/api/route').send({ stops: stopsOf(['JKB 3106', 'JKB 1129']), avoid_stairs: false });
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

  describe('graph', () => {
    it('is one connected group, so every node can reach every other', async () => {
      const { rows } = await pool.query(`
        select count(distinct component)::int as groups
        from pgr_connectedComponents('select edge_id as id, source, target, cost, reverse_cost from edges')`);
      expect(rows[0].groups).toBe(1);
    });

    it('gives every room a way in that isn\'t through another room', async () => {
      // Routes only enter rooms that are stops, so a room behind another room would be cut off.
      const { rows } = await pool.query(`
        select b.code || ' ' || r.room_number as room
        from rooms r join buildings b using (building_id)
        where not exists (
          select 1 from edges e
          where r.node_id in (e.source, e.target)
            and case when e.source = r.node_id then e.target else e.source end not in (select node_id from rooms))`);
      expect(rows).toEqual([]);
    });
  });

  describe('errors', () => {
    it('sends the standard shape on every 400 and 404', async () => {
      expectError(await route(['JKB 3106']), 400, 'BAD_REQUEST');
      expectError(await route(['JKB 3106', 'JKB 3106']), 400, 'BAD_REQUEST');
      expectError(await request(app).post('/api/route').send({ stops: [{ room_id: id['JKB 3106'] }, { room_id: 2 ** 31 - 1 }], avoid_stairs: false }), 400, 'ROOM_NOT_FOUND');
      expectError(await request(app).get('/api/nope'), 404, 'NOT_FOUND');
    });
  });
});

// Supabase's Data API must hand out nothing with the publishable key: RLS is on and no table
// grants anything to anon (spec §8, §13). This is the Phase 1 curl, for every table.
const TABLES = ['buildings', 'building_hours', 'floors', 'nodes', 'edges', 'rooms', 'users', 'itineraries', 'itinerary_stops'];

describe.skipIf(!process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY)('Data API on campus-dev', () => {
  it.each(TABLES)('gives the publishable key no rows from %s', async (table) => {
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${table}?select=*&limit=1`, {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY },
    });
    const body = await res.json();
    // An empty list or permission denied (42501) both pass. Any rows fail.
    expect(res.ok ? body : body.code).toEqual(res.ok ? [] : '42501');
  });
});
