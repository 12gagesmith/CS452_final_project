// POST /api/route's wiring, against a fake db that answers its three queries. This covers what
// the JKB data can't produce, like a stairs-only room. The real queries run in the
// integration tests.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { JKB, path, stop } from './fakeRoute.js';

const trip = { day_of_week: 1, time: '10:00' };
const a = { ...stop('3106', 1), ...trip }, b = { ...stop('3108', 2), ...trip };

function fakeDb({ stops, rows = [], routesWithStairs = false }) {
  const asked = [];
  return {
    asked,
    query: async (sql) => {
      if (sql.includes('pgr_dijkstraVia')) { asked.push('route'); return { rows }; }
      if (sql.includes('pgr_dijkstra(')) { asked.push('stairs'); return { rows: [{ found: routesWithStairs }] }; }
      asked.push('stops');
      return { rows: stops };
    },
  };
}
const post = (db, body) => request(createApp({ db })).post('/api/route').send(body);

describe('POST /api/route', () => {
  it('returns the route, legs, steps and trip', async () => {
    const db = fakeDb({ stops: [b, a], rows: path(1, [[1, JKB(3), 'door', 'hallway'], [2, JKB(3), 'door']]) });
    const res = await post(db, { room_ids: [1, 2], avoid_stairs: false });
    expect(res.status).toBe(200);
    expect(res.body.trip).toEqual({ day_of_week: 1, time: '10:00', avoid_stairs: false });
    expect(res.body.legs).toEqual([{ leg: 1, from: 'JKB 3106', to: 'JKB 3108', distance_m: 10, minutes: 1 }]);
    expect(res.body.route.features).toHaveLength(1);
    expect(res.body.steps.map((s) => s.text)).toEqual(['Start at JKB 3106.', 'Arrive at JKB 3108.']);
    expect(res.body.failed_legs).toEqual([]);
    expect(db.asked).toEqual(['stops', 'route']);
  });

  it('sends 400 ROOM_NOT_FOUND for a room ID that doesn\'t exist, before routing', async () => {
    const db = fakeDb({ stops: [a] });
    const res = await post(db, { room_ids: [1, 99], avoid_stairs: false });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'ROOM_NOT_FOUND', message: 'No room with ID 99' } });
    expect(db.asked).toEqual(['stops']);
  });

  it('sends 400 BAD_REQUEST for a bad body, before any query', async () => {
    const db = fakeDb({ stops: [] });
    const res = await post(db, { room_ids: [1, 1], avoid_stairs: false });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(db.asked).toEqual([]);
  });

  it('says STAIRS_ONLY when a step-free leg fails but routes with stairs', async () => {
    const db = fakeDb({ stops: [a, b], routesWithStairs: true });
    const res = await post(db, { room_ids: [1, 2], avoid_stairs: true });
    expect(res.status).toBe(200);
    expect(res.body.failed_legs).toEqual([{
      leg: 1, from: 'JKB 3106', to: 'JKB 3108', reason: 'STAIRS_ONLY', message: "There's no step-free way from JKB 3106 to JKB 3108.",
    }]);
    expect(db.asked).toEqual(['stops', 'route', 'stairs']);
  });

  it('skips the stairs check when stairs were allowed, or a building is closed', async () => {
    let db = fakeDb({ stops: [a, b], routesWithStairs: true });
    expect((await post(db, { room_ids: [1, 2], avoid_stairs: false })).body.failed_legs[0].reason).toBe('NO_PATH');
    expect(db.asked).toEqual(['stops', 'route']);

    db = fakeDb({ stops: [a, { ...b, open: false }], routesWithStairs: true });
    expect((await post(db, { room_ids: [1, 2], avoid_stairs: true })).body.failed_legs[0].reason).toBe('BUILDING_CLOSED');
    expect(db.asked).toEqual(['stops', 'route']);
  });
});
