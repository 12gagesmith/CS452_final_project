// Saved plans against the real campus-dev database (BUILD_PLAN.md, Phase 5 "Tests"; spec §13).
// Needs DATABASE_URL in server/.env, and skips itself without it. Also needs two test users,
// made in the dashboard (Authentication → Users → Add user, auto-confirmed):
// plan-test-a@example.com and plan-test-b@example.com. They have to be real Supabase users,
// because users.auth_id references auth.users.
//
// Supabase isn't asked about tokens here: a fake verifyToken treats the token "token-a" as
// user A and "token-b" as user B. Everything after that check is the real code and database.
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

const EMAILS = { a: 'plan-test-a@example.com', b: 'plan-test-b@example.com' };
const ROOMS = ['JKB 3106', 'JKB 1129', 'JKB 4057'];
const NO_SUCH_ROOM = 2 ** 31 - 1;  // a valid room ID that no room has
const SOME_UUID = '00000000-0000-4000-8000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe.skipIf(!process.env.DATABASE_URL)('saved plans on campus-dev', () => {
  let pool, app;
  const users = {};  // 'token-a' → { id, email }: who the fake verifyToken says each token is
  const room = {};   // 'JKB 3106' → the room as GET /api/rooms returns it

  // Deleting the test users' rows deletes their plans too (on delete cascade), and the next
  // request makes the rows again, so every run also tests the first login.
  const cleanUp = () => pool.query('delete from users where auth_id = any($1::uuid[])', [Object.values(users).map((u) => u.id)]);

  beforeAll(async () => {
    ({ pool } = await import('../db.js'));  // here, so it isn't loaded when skipped
    const { rows } = await pool.query('select id, email from auth.users where email = any($1)', [Object.values(EMAILS)]);
    for (const [who, email] of Object.entries(EMAILS)) {
      const user = rows.find((r) => r.email === email);
      if (!user) throw new Error(`Make the test user ${email} in the campus-dev dashboard first (Authentication → Users → Add user).`);
      users[`token-${who}`] = user;
    }
    await cleanUp();  // in case an earlier run stopped halfway

    app = createApp({ db: pool, verifyToken: async (token) => users[token] ?? null, limits: { rooms: 1000, route: 1000 } });
    for (const name of ROOMS) room[name] = (await request(app).get('/api/rooms').query({ q: name })).body;
  });
  afterAll(async () => {
    if (pool) await cleanUp();
    await pool?.end();
  });

  /** A request to /api/itineraries{path}, signed in as user 'a' or 'b', or not at all (null). */
  const as = (who, method, path = '', body) => {
    const req = request(app)[method](`/api/itineraries${path}`);
    if (who) req.set('Authorization', `Bearer token-${who}`);
    return body === undefined ? req : req.send(body);
  };
  /** A plan body for these rooms. arriveBys lines up with rooms; missing ones are null. */
  const planOf = (rooms, { arriveBys = [], ...rest } = {}) => ({
    name: 'Monday classes',
    avoid_stairs: false,
    stops: rooms.map((name, i) => ({ room_id: room[name].room_id, arrive_by: arriveBys[i] ?? null })),
    ...rest,
  });
  /** Saves a plan as `who` and returns its ID. */
  const create = async (who, rooms = ROOMS, options) => {
    const res = await as(who, 'post', '', planOf(rooms, options));
    expect(res.status).toBe(201);
    return res.body.itinerary_id;
  };
  // The standard error shape and nothing else (spec §7).
  const expectError = (res, status, code) => {
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { code, message: expect.any(String) } });
  };

  describe('logging in', () => {
    it('gets a 401 with no token or a token Supabase rejects', async () => {
      expectError(await as(null, 'get'), 401, 'UNAUTHORIZED');
      expectError(await request(app).get('/api/itineraries').set('Authorization', 'Bearer token-nobody'), 401, 'UNAUTHORIZED');
      expectError(await as(null, 'post', '', planOf(ROOMS)), 401, 'UNAUTHORIZED');
    });

    it('makes one users row on the first login, even for two requests at once', async () => {
      const authId = users['token-b'].id;
      await pool.query('delete from users where auth_id = $1', [authId]);
      const both = await Promise.all([as('b', 'get'), as('b', 'get')]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      const { rows } = await pool.query('select email, role from users where auth_id = $1', [authId]);
      expect(rows).toEqual([{ email: EMAILS.b, role: 'user' }]);
    });
  });

  describe('access control (IDOR)', () => {
    let planA;
    beforeEach(async () => { planA = await create('a'); });

    it('gives user B a 404 for user A\'s plan, the same answer as a plan that doesn\'t exist', async () => {
      const theirs = await as('b', 'get', `/${planA}`);
      const nobodys = await as('b', 'get', `/${SOME_UUID}`);
      expectError(theirs, 404, 'ITINERARY_NOT_FOUND');
      expect(theirs.body).toEqual(nobodys.body);
      expect((await as('b', 'get')).body.map((p) => p.itinerary_id)).not.toContain(planA);
    });

    it('doesn\'t let user B replace or delete user A\'s plan', async () => {
      expectError(await as('b', 'put', `/${planA}`, planOf(['JKB 3106', 'JKB 1129'], { name: 'Hijacked' })), 404, 'ITINERARY_NOT_FOUND');
      expectError(await as('b', 'delete', `/${planA}`), 404, 'ITINERARY_NOT_FOUND');
      const mine = await as('a', 'get', `/${planA}`);
      expect(mine.body.name).toBe('Monday classes');
      expect(mine.body.stops).toHaveLength(3);
    });

    it('gives the same 404 for a plan ID that isn\'t a UUID, instead of a 500 (spec change 12)', async () => {
      const nobodys = await as('a', 'get', `/${SOME_UUID}`);
      for (const bad of ['123', 'not-a-uuid', `${planA}x`]) {
        for (const method of ['get', 'put', 'delete']) {
          const res = await as('a', method, `/${bad}`, method === 'put' ? planOf(ROOMS) : undefined);
          expect(res.status).toBe(404);
          expect(res.body).toEqual(nobodys.body);
        }
      }
    });
  });

  describe('saving plans', () => {
    it('creates a plan and sends it back, each stop shaped like GET /api/rooms plus arrive_by', async () => {
      const res = await as('a', 'post', '', planOf(ROOMS, { name: '  Monday classes  ', arriveBys: ['09:00'] }));
      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        itinerary_id: expect.stringMatching(UUID),
        name: 'Monday classes',
        avoid_stairs: false,
        updated_at: expect.any(String),
        stops: [
          { ...room['JKB 3106'], arrive_by: '09:00' },
          { ...room['JKB 1129'], arrive_by: null },
          { ...room['JKB 4057'], arrive_by: null },
        ],
      });
      expect((await as('a', 'get', `/${res.body.itinerary_id}`)).body).toEqual(res.body);
    });

    it('saves pins with the plan and sends them back as { lng, lat, arrive_by }', async () => {
      const pin = { lng: -111.6497, lat: 40.2496 };
      const body = planOf(['JKB 3106', 'JKB 1129']);
      body.stops = [{ ...pin, arrive_by: '08:00' }, body.stops[0], { ...pin, arrive_by: null }, body.stops[1]];
      const res = await as('a', 'post', '', body);
      expect(res.status).toBe(201);
      expect(res.body.stops).toEqual([
        { ...pin, arrive_by: '08:00' },
        { ...room['JKB 3106'], arrive_by: null },
        { ...pin, arrive_by: null },
        { ...room['JKB 1129'], arrive_by: null },
      ]);
      expect((await as('a', 'get', `/${res.body.itinerary_id}`)).body).toEqual(res.body);

      // In the table, a pin is a point and no room. A stop that's neither breaks its check.
      const { rows } = await pool.query(`
        select room_id, ST_AsText(pin) as pin from itinerary_stops where itinerary_id = $1 order by stop_order`, [res.body.itinerary_id]);
      expect(rows[0]).toEqual({ room_id: null, pin: 'POINT(-111.6497 40.2496)' });
      expect(rows[1]).toEqual({ room_id: room['JKB 3106'].room_id, pin: null });
      await expect(pool.query('insert into itinerary_stops (itinerary_id, stop_order) values ($1, 9)', [res.body.itinerary_id]))
        .rejects.toMatchObject({ code: '23514', constraint: 'itinerary_stops_room_or_pin' });  // 23514: a check failed
    });

    it('lists the user\'s plans, most recently saved first, with a stop count', async () => {
      const older = await create('a', ['JKB 3106', 'JKB 1129'], { name: 'Older' });
      const newer = await create('a', ROOMS, { name: 'Newer' });
      const res = await as('a', 'get');
      expect(res.status).toBe(200);
      const [first, second] = res.body.filter((p) => [older, newer].includes(p.itinerary_id));
      expect(first).toEqual({ itinerary_id: newer, name: 'Newer', avoid_stairs: false, updated_at: expect.any(String), stop_count: 3 });
      expect(second).toMatchObject({ itinerary_id: older, stop_count: 2 });
    });

    it('reorders the stops and saves them (spec §13)', async () => {
      const id = await create('a', ROOMS, { arriveBys: ['09:00', '10:00', '11:00'] });
      const before = (await as('a', 'get', `/${id}`)).body;

      const res = await as('a', 'put', `/${id}`, planOf(['JKB 4057', 'JKB 3106', 'JKB 1129'], {
        name: 'Tuesday classes', avoid_stairs: true, arriveBys: ['08:00', null, '13:30'],
      }));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ itinerary_id: id, name: 'Tuesday classes', avoid_stairs: true });
      expect(res.body.stops.map((s) => [`${s.building} ${s.room_number}`, s.arrive_by]))
        .toEqual([['JKB 4057', '08:00'], ['JKB 3106', null], ['JKB 1129', '13:30']]);
      expect(new Date(res.body.updated_at) > new Date(before.updated_at)).toBe(true);

      // The database has them numbered 1 to n, and opening the plan again gives the same answer.
      const { rows } = await pool.query('select stop_order from itinerary_stops where itinerary_id = $1 order by stop_order', [id]);
      expect(rows.map((r) => r.stop_order)).toEqual([1, 2, 3]);
      expect((await as('a', 'get', `/${id}`)).body).toEqual(res.body);
    });

    it('rolls back a PUT with an unknown room_id, leaving the old name and stops in place (spec §13)', async () => {
      const id = await create('a');
      const before = (await as('a', 'get', `/${id}`)).body;

      const bad = planOf(['JKB 1129', 'JKB 3106'], { name: 'Should not stick' });
      bad.stops.push({ room_id: NO_SUCH_ROOM, arrive_by: null });
      const res = await as('a', 'put', `/${id}`, bad);
      expectError(res, 400, 'ROOM_NOT_FOUND');
      expect(res.body.error.message).toBe(`No room with ID ${NO_SUCH_ROOM}`);

      expect((await as('a', 'get', `/${id}`)).body).toEqual(before);
    });

    it('saves nothing when a new plan has an unknown room_id', async () => {
      const count = async () => (await as('a', 'get')).body.length;
      const before = await count();
      const bad = planOf(ROOMS);
      bad.stops[1].room_id = NO_SUCH_ROOM;
      expectError(await as('a', 'post', '', bad), 400, 'ROOM_NOT_FOUND');
      expect(await count()).toBe(before);
    });

    it('sends a 400 for a plan that breaks the rules', async () => {
      expectError(await as('a', 'post', '', planOf(['JKB 3106'])), 400, 'BAD_REQUEST');
      expectError(await as('a', 'post', '', planOf(ROOMS, { name: '' })), 400, 'BAD_REQUEST');
    });

    it('deletes a plan and its stops: 204, then 404', async () => {
      const id = await create('a');
      const res = await as('a', 'delete', `/${id}`);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expectError(await as('a', 'get', `/${id}`), 404, 'ITINERARY_NOT_FOUND');
      expectError(await as('a', 'delete', `/${id}`), 404, 'ITINERARY_NOT_FOUND');
      const { rows } = await pool.query('select count(*)::int as n from itinerary_stops where itinerary_id = $1', [id]);
      expect(rows[0].n).toBe(0);
    });
  });
});
