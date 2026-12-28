// POST /api/route's wiring, against a fake db that answers its three queries. This covers what
// the JKB data can't produce, like a stairs-only room. The real queries run in the
// integration tests.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { JKB, OUT, path, stop } from './fakeRoute.js';

const trip = { day_of_week: 1, time: '10:00' };
const a = { ...stop('3106', 1), ...trip }, b = { ...stop('3108', 2), ...trip };
// What the stops query sends for a route with no rooms: just the trip, and a null room_id.
const onlyTrip = { room_id: null, ...trip };
const rooms = (...ids) => ids.map((room_id) => ({ room_id }));
const PIN = { lng: -111.6497, lat: 40.2496 };
// A pin's nearest outdoor node, as lib/pins.js's query sends it.
const node = (node_id, distance_m = 12) => ({ node_id, lng: -111.6498, lat: 40.2497, distance_m });

/**
 * Answers each query by what's in its SQL. nearest is one row per pin, as the real query
 * sends; it's checked so a test fails if the server asks about the wrong number of pins.
 */
function fakeDb({ stops, rows = [], routesWithStairs = false, nearest = [] }) {
  const asked = [];
  return {
    asked,
    query: async (sql, params) => {
      if (sql.includes('pgr_dijkstraVia')) { asked.push('route'); return { rows }; }
      if (sql.includes('pgr_dijkstra(')) { asked.push('stairs'); return { rows: [{ found: routesWithStairs }] }; }
      if (sql.includes('ST_Distance')) {
        asked.push('pins');
        expect(params[0]).toHaveLength(nearest.length);
        return { rows: nearest };
      }
      asked.push('stops');
      return { rows: stops };
    },
  };
}
const post = (db, body) => request(createApp({ db })).post('/api/route').send(body);

describe('POST /api/route', () => {
  it('returns the route, legs, steps and trip', async () => {
    const db = fakeDb({ stops: [b, a], rows: path(1, [[1, JKB(3), 'door', 'hallway'], [2, JKB(3), 'door']]) });
    const res = await post(db, { stops: rooms(1, 2), avoid_stairs: false });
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
    const res = await post(db, { stops: rooms(1, 99), avoid_stairs: false });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'ROOM_NOT_FOUND', message: 'No room with ID 99' } });
    expect(db.asked).toEqual(['stops']);
  });

  it('sends 400 BAD_REQUEST for a bad body, before any query', async () => {
    const db = fakeDb({ stops: [] });
    const res = await post(db, { stops: rooms(1, 1), avoid_stairs: false });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(db.asked).toEqual([]);
  });

  it('says STAIRS_ONLY when a step-free leg fails but routes with stairs', async () => {
    const db = fakeDb({ stops: [a, b], routesWithStairs: true });
    const res = await post(db, { stops: rooms(1, 2), avoid_stairs: true });
    expect(res.status).toBe(200);
    expect(res.body.failed_legs).toEqual([{
      leg: 1, from: 'JKB 3106', to: 'JKB 3108', reason: 'STAIRS_ONLY', message: "There's no step-free way from JKB 3106 to JKB 3108.",
    }]);
    expect(db.asked).toEqual(['stops', 'route', 'stairs']);
  });

  it('skips the stairs check when stairs were allowed, or a building is closed', async () => {
    let db = fakeDb({ stops: [a, b], routesWithStairs: true });
    expect((await post(db, { stops: rooms(1, 2), avoid_stairs: false })).body.failed_legs[0].reason).toBe('NO_PATH');
    expect(db.asked).toEqual(['stops', 'route']);

    db = fakeDb({ stops: [a, { ...b, open: false }], routesWithStairs: true });
    expect((await post(db, { stops: rooms(1, 2), avoid_stairs: true })).body.failed_legs[0].reason).toBe('BUILDING_CLOSED');
    expect(db.asked).toEqual(['stops', 'route']);
  });

  describe('with dropped pins', () => {
    it('starts at a pin, named Pin 1, from its nearest outdoor node', async () => {
      // Pin 1's node is 50, outdoors. The path walks in through an entrance to JKB 3108's door.
      const db = fakeDb({
        stops: [b],
        nearest: [node(50)],
        rows: path(1, [[50, OUT, 'outdoor', 'outdoor'], [7, JKB(3), 'entrance', 'hallway'], [2, JKB(3), 'door']]),
      });
      const res = await post(db, { stops: [PIN, { room_id: 2 }], avoid_stairs: false });
      expect(res.status).toBe(200);
      expect(res.body.legs).toEqual([{ leg: 1, from: 'Pin 1', to: 'JKB 3108', distance_m: 20, minutes: 1 }]);
      expect(res.body.steps).toEqual([
        { text: 'Start at Pin 1.', leg: 1, level: null },  // outdoors: no floor
        { text: 'Enter JKB.', leg: 1, level: 3 },
        { text: 'Arrive at JKB 3108.', leg: 1, level: 3 },
      ]);
      expect(db.asked).toEqual(['stops', 'pins', 'route']);
    });

    it('names pins by their order among the pins, and routes a trip of only pins', async () => {
      const db = fakeDb({
        stops: [onlyTrip],
        nearest: [node(50), node(60)],
        rows: path(1, [[60, OUT, 'outdoor', 'outdoor'], [50, OUT, 'outdoor']]),
      });
      // The second pin in the list is Pin 2, wherever it was dropped from.
      const res = await post(db, { stops: [{ lng: -111.65, lat: 40.25 }, PIN], avoid_stairs: false });
      expect(res.status).toBe(200);
      expect(res.body.trip).toEqual({ ...trip, avoid_stairs: false });
      expect(res.body.failed_legs.map((f) => [f.from, f.to])).toEqual([['Pin 1', 'Pin 2']]);  // no path from 50 to 60
    });

    it('sends 400 PIN_TOO_FAR, naming the pin, when one is over 100 m from every outdoor node', async () => {
      const db = fakeDb({ stops: [b], nearest: [node(50), node(60, 140)] });
      const res = await post(db, { stops: [PIN, { room_id: 2 }, PIN], avoid_stairs: false });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: { code: 'PIN_TOO_FAR', message: 'Pin 2 is too far from a campus path. Move it closer to one.' } });
      expect(db.asked).toEqual(['stops', 'pins']);
    });

    it('names a pin in a failed leg\'s message, and never calls it closed', async () => {
      const db = fakeDb({ stops: [{ ...b, open: false }], nearest: [node(50)], routesWithStairs: true });
      const res = await post(db, { stops: [PIN, { room_id: 2 }], avoid_stairs: true });
      expect(res.body.failed_legs).toEqual([{ leg: 1, from: 'Pin 1', to: 'JKB 3108', reason: 'BUILDING_CLOSED', message: 'JKB is closed at that time.' }]);

      const open = fakeDb({ stops: [b], nearest: [node(50)], routesWithStairs: true });
      expect((await post(open, { stops: [PIN, { room_id: 2 }], avoid_stairs: true })).body.failed_legs[0].message)
        .toBe("There's no step-free way from Pin 1 to JKB 3108.");
    });
  });
});
