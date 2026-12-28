import { describe, expect, it } from 'vitest';
import { buildGraph, ELEVATOR_PER_FLOOR, ELEVATOR_WAIT, MapDataError, parseRoomList, STAIRS_COST } from '../seed/buildGraph.js';

// Tiny hand-made maps near BYU. p(x, y) is a point x and y steps of 0.0001° (about 9 m)
// east and north of a spot on campus.
const p = (x, y) => [-111.65 + x * 0.0001, 40.25 + y * 0.0001];
const line = (coords, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: coords } });
const point = (coord, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: coord } });
const hall = (coords, level = 1, type = 'hallway') => line(coords, { building: 'JKB', level, type });
const pt = (coord, level, type, extra = {}) => point(coord, { building: 'JKB', level, type, room: null, shaft: null, ...extra });
const walk = (coords, highway = 'footway') => line(coords, { highway });

const nodeAt = (graph, coord, level = 1) =>
  graph.nodes.find((n) => n.level === level && n.lon === Number(coord[0].toFixed(7)) && n.lat === Number(coord[1].toFixed(7)));
const problemsOf = (input) => {
  try { buildGraph(input); } catch (err) { if (err instanceof MapDataError) return err.problems; throw err; }
  throw new Error('expected buildGraph to throw');
};

describe('buildGraph', () => {
  it('splits a T into three edges that meet at the shared vertex', () => {
    const g = buildGraph({ indoorLines: [hall([p(0, 0), p(1, 0), p(2, 0)]), hall([p(1, 0), p(1, 1)])] });
    expect(g.nodes).toHaveLength(4);
    expect(g.edges).toHaveLength(3);
    const middle = nodeAt(g, p(1, 0));
    expect(middle.type).toBe('junction');
    expect(g.edges.filter((e) => e.source === middle.id || e.target === middle.id)).toHaveLength(3);
    expect(g.edges.every((e) => e.type === 'hallway' && e.accessible)).toBe(true);
  });

  it('keeps a vertex that only one line passes through inside the edge', () => {
    const g = buildGraph({ indoorLines: [hall([p(0, 0), p(1, 0), p(1, 1)])] });
    expect(g.nodes).toHaveLength(2);
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0].coords).toHaveLength(3);
    expect(g.edges[0].cost).toBeNull();  // seed.js measures the geometry
  });

  it('puts a door at the end of a doorway and gives each room number a room', () => {
    const g = buildGraph({
      indoorLines: [hall([p(0, 0), p(2, 0)]), hall([p(1, 0), p(1, 1)], 3, 'doorway'), hall([p(0, 0), p(1, 0), p(2, 0)], 3)],
      indoorPoints: [pt(p(1, 1), 3, 'door', { room: '3106, 3108a' })],
    });
    const door = nodeAt(g, p(1, 1), 3);
    expect(door.type).toBe('door');
    expect(g.edges.find((e) => e.target === door.id || e.source === door.id).type).toBe('doorway');
    expect(g.rooms).toEqual([
      { building: 'JKB', level: 3, roomNumber: '3106', node: door.id, roomType: 'room' },
      { building: 'JKB', level: 3, roomNumber: '3108A', node: door.id, roomType: 'room' },
    ]);
  });

  it('makes a restroom point a restroom room behind a door node', () => {
    const g = buildGraph({
      indoorLines: [hall([p(0, 0), p(1, 0)]), hall([p(1, 0), p(1, 1)], 1, 'doorway'), hall([p(1, 0), p(2, 0)], 1, 'doorway')],
      indoorPoints: [pt(p(1, 1), 1, 'restroom', { room: '1102' }), pt(p(2, 0), 1, 'door', { room: '1104' })],
    });
    const restroom = nodeAt(g, p(1, 1));
    expect(restroom.type).toBe('door');
    expect(g.rooms).toEqual([
      { building: 'JKB', level: 1, roomNumber: '1102', node: restroom.id, roomType: 'restroom' },
      { building: 'JKB', level: 1, roomNumber: '1104', node: nodeAt(g, p(2, 0)).id, roomType: 'room' },
    ]);
  });

  it('links a staircase and an elevator across floors, without geometry', () => {
    const lines = [1, 2, 3].map((level) => hall([p(0, 0), p(1, 0)], level));
    const points = [1, 2, 3].flatMap((level) => [
      pt(p(0, 0), level, 'stairs', { shaft: 'S1' }),
      pt(p(1, 0), level, 'elevator', { shaft: 'E1' }),
    ]);
    const g = buildGraph({ indoorLines: lines, indoorPoints: points });
    const levels = (e) => [g.nodes[e.source].level, g.nodes[e.target].level];
    const stairs = g.edges.filter((e) => e.type === 'stairs');
    expect(stairs).toHaveLength(2);  // 1–2 and 2–3, not 1–3
    expect(stairs.every((e) => e.cost === STAIRS_COST && !e.accessible && e.coords === null)).toBe(true);
    expect(stairs.map(levels)).toEqual([[1, 2], [2, 3]]);

    // The elevator: getting in or out on each floor, and a ride between floors next to each other.
    const elevator = g.edges.filter((e) => e.type === 'elevator');
    expect(elevator.every((e) => e.accessible && e.coords === null)).toBe(true);
    const inOut = elevator.filter((e) => levels(e)[0] === levels(e)[1]);
    const rides = elevator.filter((e) => levels(e)[0] !== levels(e)[1]);
    expect(inOut.map(levels)).toEqual([[1, 1], [2, 2], [3, 3]]);
    expect(inOut.every((e) => e.cost === ELEVATOR_WAIT / 2)).toBe(true);
    expect(rides.map(levels)).toEqual([[1, 2], [2, 3]]);
    expect(rides.every((e) => e.cost === ELEVATOR_PER_FLOOR)).toBe(true);
  });

  it('charges the elevator wait once a ride, and nothing for walking past its door', () => {
    // On floor 1 a hallway runs straight through the elevator's door.
    const lines = [hall([p(0, 0), p(1, 0), p(2, 0)], 1), hall([p(1, 0), p(1, 1)], 2), hall([p(1, 0), p(1, 1)], 3)];
    const points = [1, 2, 3].map((level) => pt(p(1, 0), level, 'elevator', { shaft: 'E1' }));
    const g = buildGraph({ indoorLines: lines, indoorPoints: points });

    // The cheapest way between two nodes over the fixed-cost edges, by relaxing them all.
    const cheapest = (from, to) => {
      const dist = new Map([[from, 0]]);
      for (let round = 0; round < g.nodes.length; round++) {
        for (const e of g.edges.filter((x) => x.cost !== null)) {
          for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) {
            if (dist.has(a) && dist.get(a) + e.cost < (dist.get(b) ?? Infinity)) dist.set(b, dist.get(a) + e.cost);
          }
        }
      }
      return dist.get(to);
    };
    const door = (level) => nodeAt(g, p(1, 0), level);
    // Getting in costs half the wait and getting out the other half, so a ride pays it once,
    // plus a little per floor. (The old 30 m a floor also made 1 to 3 cost 60; 1 to 2 tells them apart.)
    expect(cheapest(door(1).id, door(2).id)).toBe(ELEVATOR_WAIT + ELEVATOR_PER_FLOOR);
    expect(cheapest(door(1).id, door(3).id)).toBe(ELEVATOR_WAIT + 2 * ELEVATOR_PER_FLOOR);

    // Walking past: the door on floor 1 joins both halves of the hallway directly.
    const hallways = g.edges.filter((e) => e.type === 'hallway' && [e.source, e.target].includes(door(1).id));
    expect(hallways).toHaveLength(2);
  });

  it('gives an elevator drawn on one floor so far no car and no edges', () => {
    const g = buildGraph({ indoorLines: [hall([p(0, 0), p(1, 0)])], indoorPoints: [pt(p(1, 0), 1, 'elevator', { shaft: 'E1' })] });
    expect(g.nodes).toHaveLength(2);
    expect(g.edges.filter((e) => e.type === 'elevator')).toEqual([]);
  });

  it('links a ramp across floors as an accessible edge with a geometry', () => {
    const g = buildGraph({
      indoorLines: [hall([p(0, 0), p(1, 0)], 3), hall([p(1, 0), p(1, 1)], 4)],
      indoorPoints: [pt(p(1, 0), 3, 'ramp', { shaft: 'R1' }), pt(p(1, 1), 4, 'ramp', { shaft: 'R1' })],
    });
    const ramp = g.edges.find((e) => e.type === 'ramp');
    expect(ramp).toMatchObject({ accessible: true, cost: null, coords: [p(1, 0), p(1, 1)].map((c) => c.map((n) => Number(n.toFixed(7)))) });
    expect(nodeAt(g, p(1, 0), 3).type).toBe('ramp');
  });

  it('makes steps within a floor a hallway edge that is not accessible', () => {
    const g = buildGraph({ indoorLines: [hall([p(0, 0), p(1, 0)]), hall([p(1, 0), p(2, 0)], 1, 'steps')] });
    expect(g.edges.map((e) => [e.type, e.accessible])).toEqual([['hallway', true], ['hallway', false]]);
  });

  it('marks outdoor steps as not accessible', () => {
    const g = buildGraph({ walkways: [walk([p(0, 0), p(1, 0)]), walk([p(1, 0), p(2, 0)], 'steps')] });
    expect(g.edges.map((e) => [e.type, e.accessible])).toEqual([['outdoor', true], ['outdoor', false]]);
    expect(g.nodes.every((n) => n.type === 'outdoor' && n.building === null && n.level === null)).toBe(true);
  });

  it('drops outdoor islands and keeps the largest walkway piece', () => {
    const g = buildGraph({
      walkways: [walk([p(0, 0), p(1, 0)]), walk([p(1, 0), p(2, 0)]), walk([p(5, 5), p(6, 5)])],
    });
    expect(g.stats).toMatchObject({ outdoorPieces: 2, droppedIslands: 1, droppedWalkways: 1 });
    expect(g.nodes).toHaveLength(3);
    expect(nodeAt(g, p(5, 5), null)).toBeUndefined();
  });

  it('joins lines whose ends match to 7 decimal places', () => {
    const [lon, lat] = p(1, 0);
    const g = buildGraph({ indoorLines: [hall([p(0, 0), [lon, lat]]), hall([[lon + 2e-8, lat - 2e-8], p(2, 0)])] });
    expect(g.nodes).toHaveLength(3);
  });

  it('keeps the same spot on two floors apart', () => {
    const g = buildGraph({ indoorLines: [hall([p(0, 0), p(1, 0)], 1), hall([p(0, 0), p(1, 0)], 2)] });
    expect(g.nodes).toHaveLength(4);
  });

  it('throws for a point that is not on a vertex, naming it', () => {
    const problems = problemsOf({
      indoorLines: [hall([p(0, 0), p(2, 0)], 2)],
      indoorPoints: [pt(p(1, 0), 2, 'door', { room: '2104' })],  // on the line, but not on a vertex
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/door 2104 \(JKB level 2\).*isn't on a vertex/);
  });

  it('throws for a room number on two doors', () => {
    const problems = problemsOf({
      indoorLines: [hall([p(0, 0), p(1, 0)])],
      indoorPoints: [pt(p(0, 0), 1, 'door', { room: '1101' }), pt(p(1, 0), 1, 'door', { room: '1101' })],
    });
    expect(problems[0]).toMatch(/JKB 1101 is on two doors/);
  });

  it('throws for a restroom with no room number', () => {
    const problems = problemsOf({ indoorLines: [hall([p(0, 0), p(1, 0)])], indoorPoints: [pt(p(1, 0), 1, 'restroom')] });
    expect(problems).toEqual([expect.stringMatching(/^restroom \(JKB level 1\).* is a restroom with no room number$/)]);
  });

  it('throws for a shaft that mixes stairs and a ramp', () => {
    const problems = problemsOf({
      indoorLines: [hall([p(0, 0), p(1, 0)], 1), hall([p(0, 0), p(1, 0)], 2)],
      indoorPoints: [pt(p(0, 0), 1, 'stairs', { shaft: 'S1' }), pt(p(0, 0), 2, 'ramp', { shaft: 'S1' })],
    });
    expect(problems[0]).toMatch(/shaft S1 mixes stairs and ramp/);
  });

  it('throws for coordinates in meters instead of longitude and latitude', () => {
    const problems = problemsOf({ indoorLines: [hall([[445000, 4456000], [445010, 4456000]])] });
    expect(problems[0]).toMatch(/aren't longitude\/latitude near BYU/);
  });

  it('lists every problem at once', () => {
    const problems = problemsOf({
      indoorLines: [hall([p(0, 0), p(1, 0)]), line([p(0, 0), p(1, 0)], { building: 'JKB', level: '2', type: 'hallway' })],
      indoorPoints: [pt(p(5, 5), 1, 'entrance'), pt(p(0, 0), 1, 'stairs')],
    });
    expect(problems).toHaveLength(3);  // text level, unsnapped entrance, stairs with no shaft
  });
});

describe('parseRoomList', () => {
  it('splits, trims and uppercases', () => {
    expect(parseRoomList(' 3106,3108a ,, ')).toEqual(['3106', '3108A']);
    expect(parseRoomList(null)).toEqual([]);
    expect(parseRoomList(1101)).toEqual(['1101']);
  });
});
