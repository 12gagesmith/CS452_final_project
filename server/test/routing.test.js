import { describe, expect, it } from 'vitest';
import { failureReason, matchLegs, shapeRoute } from '../lib/routing.js';
import { JKB, OUT, path, stop, TMCB } from './fakeRoute.js';

const a = stop('3106', 1), b = stop('3108', 2), c = stop('1129', 3), d = stop('1127', 4);
const hall = (from, to, level) => [[from, JKB(level), 'door', 'hallway'], [to, JKB(level), 'door']];

describe('matchLegs', () => {
  it('gives each leg its path', () => {
    const legs = matchLegs([a, b, c], [...path(1, hall(1, 2, 3)), ...path(2, hall(2, 3, 3))]);
    expect(legs.map((l) => [l.leg, l.from.node_id, l.to.node_id, l.rows.length])).toEqual([[1, 1, 2, 2], [2, 2, 3, 2]]);
  });

  it('marks a leg pgRouting skipped as failed, and still matches the legs after it', () => {
    // pgRouting dropped leg 2. Whatever path_id it gives leg 3, the start and end nodes match it.
    for (const pathId of [2, 3]) {
      const legs = matchLegs([a, b, c, d], [...path(1, hall(1, 2, 3)), ...path(pathId, hall(3, 4, 1))]);
      expect(legs.map((l) => l.rows && l.rows.length)).toEqual([2, null, 2]);
    }
  });

  it('marks every leg failed when there are no rows', () => {
    expect(matchLegs([a, b, c], []).map((l) => l.rows)).toEqual([null, null]);
  });

  it('gives two rooms behind one door an empty leg, which pgRouting skips', () => {
    const suite = stop('3108A', 2);
    const legs = matchLegs([a, b, suite, c], [...path(1, hall(1, 2, 3)), ...path(2, hall(2, 3, 3))]);
    expect(legs.map((l) => l.rows && l.rows.length)).toEqual([2, 0, 2]);
  });
});

describe('shapeRoute', () => {
  // JKB 3106 to TMCB 1170: hallway, stairs down 3 → 1, out the entrance, along the walkway,
  // in TMCB's entrance, down its hallway to the door.
  const t1170 = stop('1170', 9, TMCB(1));
  const across = path(1, [
    [1, JKB(3), 'door', 'hallway'],
    [2, JKB(3), 'stairs', 'stairs'],
    [3, JKB(2), 'stairs', 'stairs'],
    [4, JKB(1), 'stairs', 'hallway'],
    [5, JKB(1), 'entrance', 'outdoor'],
    [6, OUT, 'outdoor', 'outdoor'],
    [7, OUT, 'outdoor', 'outdoor'],
    [8, TMCB(1), 'entrance', 'hallway'],
    [9, TMCB(1), 'door'],
  ]);

  it('draws one feature per edge with a line, tagged with its leg and floor', () => {
    const { route } = shapeRoute([a, t1170], across);
    expect(route.features.map((f) => [f.properties.edge_type, f.properties.level])).toEqual([
      ['hallway', 3],
      // the two stair edges have no line
      ['hallway', 1],
      ['outdoor', null],  // entrance connector: JKB floor 1 to outdoors
      ['outdoor', null],
      ['outdoor', null],  // outdoors to TMCB's entrance
      ['hallway', 1],
    ]);
    expect(route.features.every((f) => f.properties.leg === 1 && f.geometry.type === 'LineString')).toBe(true);
  });

  it('gives a ramp between floors no level, so it shows on both', () => {
    const { route } = shapeRoute([a, stop('4057', 3)], path(1, [[1, JKB(3), 'door', 'ramp'], [2, JKB(4), 'ramp', 'hallway'], [3, JKB(4), 'door']]));
    expect(route.features.map((f) => [f.properties.edge_type, f.properties.level])).toEqual([['ramp', null], ['hallway', 4]]);
  });

  it('sums each leg into meters and minutes at 80 m a minute', () => {
    const { legs, failedLegs } = shapeRoute([a, t1170], across);
    expect(legs).toEqual([{ leg: 1, from: 'JKB 3106', to: 'TMCB 1170', distance_m: 80, minutes: 1 }]);
    expect(failedLegs).toEqual([]);
  });

  it('lists the legs it couldn\'t route, and gives a suite leg 0 m', () => {
    const suite = stop('3106A', 1);
    const { legs, failedLegs } = shapeRoute([a, suite, b, c], path(1, hall(1, 2, 3)));
    expect(legs.map((l) => [l.leg, l.distance_m, l.minutes])).toEqual([[1, 0, 0], [2, 10, 1]]);
    expect(failedLegs.map((l) => [l.leg, l.from.room_number, l.to.room_number])).toEqual([[3, '3108', '1129']]);
  });
});

describe('failureReason', () => {
  const t1170 = stop('1170', 9, TMCB(1));

  it('blames a closed building first, even if stairs would also help', () => {
    expect(failureReason({ from: a, to: { ...t1170, open: false } }, { routesWithStairs: true }))
      .toEqual({ reason: 'BUILDING_CLOSED', message: 'TMCB is closed at that time.' });
    expect(failureReason({ from: { ...a, open: false }, to: { ...t1170, open: false } }, { routesWithStairs: false }).message)
      .toBe('JKB and TMCB are closed at that time.');
    expect(failureReason({ from: { ...a, open: false }, to: { ...b, open: false } }, { routesWithStairs: false }).message)
      .toBe('JKB is closed at that time.');
  });

  it('says STAIRS_ONLY when the leg routes with stairs allowed', () => {
    expect(failureReason({ from: a, to: t1170 }, { routesWithStairs: true }))
      .toEqual({ reason: 'STAIRS_ONLY', message: "There's no step-free way from JKB 3106 to TMCB 1170." });
  });

  it('says NO_PATH otherwise', () => {
    expect(failureReason({ from: a, to: t1170 }, { routesWithStairs: false }).reason).toBe('NO_PATH');
  });
});
