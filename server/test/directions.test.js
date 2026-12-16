import { describe, expect, it } from 'vitest';
import { buildSteps, floorName } from '../lib/directions.js';
import { matchLegs } from '../lib/routing.js';
import { JKB, OUT, path, stop, TMCB } from './fakeRoute.js';

const stepsFor = (stops, rows) => buildSteps(matchLegs(stops, rows)).steps.map((s) => `${s.leg} L${s.level} ${s.text}`);
const a = stop('3106', 1), b = stop('3108', 2), c = stop('1129', 3);

describe('buildSteps', () => {
  it('starts and arrives, with nothing in between on one hallway', () => {
    expect(stepsFor([a, b], path(1, [[1, JKB(3), 'door', 'hallway'], [2, JKB(3), 'door']]))).toEqual([
      '1 L3 Start at JKB 3106.',
      '1 L3 Arrive at JKB 3108.',
    ]);
  });

  it('merges a run of stairs into one step naming the last floor', () => {
    const rows = path(1, [
      [1, JKB(3), 'door', 'hallway'],
      [10, JKB(3), 'stairs', 'stairs'],
      [11, JKB(2), 'stairs', 'stairs'],
      [12, JKB(1), 'stairs', 'hallway'],
      [3, JKB(1), 'door'],
    ]);
    expect(stepsFor([a, c], rows)).toEqual([
      '1 L3 Start at JKB 3106.',
      '1 L1 Take the stairs to floor 1.',
      '1 L1 Arrive at JKB 1129.',
    ]);
  });

  it('makes a ramp and then an elevator two steps', () => {
    const rows = path(1, [
      [1, JKB(3), 'door', 'ramp'],
      [20, JKB(4), 'ramp', 'hallway'],
      [21, JKB(4), 'elevator', 'elevator'],
      [22, JKB(3), 'elevator', 'elevator'],
      [23, JKB(2), 'elevator', 'elevator'],
      [24, JKB(1), 'elevator', 'hallway'],
      [3, JKB(1), 'door'],
    ]);
    expect(stepsFor([a, c], rows)).toEqual([
      '1 L3 Start at JKB 3106.',
      '1 L4 Take the ramp to floor 4.',
      '1 L1 Take the elevator to floor 1.',
      '1 L1 Arrive at JKB 1129.',
    ]);
  });

  it('counts getting in and out of the elevator as part of one ride', () => {
    const rows = path(1, [
      [3, JKB(1), 'door', 'hallway'],
      [30, JKB(1), 'elevator', 'elevator'],  // the elevator's door: getting in
      [31, JKB(1), 'elevator', 'elevator'],  // the car on floor 1
      [32, JKB(2), 'elevator', 'elevator'],
      [33, JKB(3), 'elevator', 'elevator'],  // the car on floor 3: getting out
      [34, JKB(3), 'elevator', 'hallway'],   // the elevator's door on floor 3
      [1, JKB(3), 'door'],
    ]);
    expect(stepsFor([c, a], rows)).toEqual([
      '1 L1 Start at JKB 1129.',
      '1 L3 Take the elevator to floor 3.',
      '1 L3 Arrive at JKB 3106.',
    ]);
  });

  it('names the basement instead of numbering it', () => {
    const lecture = stop('1170', 4, TMCB(1)), basement = stop('B092', 5, TMCB(-1));
    const rows = path(1, [
      [4, TMCB(1), 'door', 'hallway'],
      [40, TMCB(1), 'stairs', 'stairs'],
      [41, TMCB(-1), 'stairs', 'hallway'],
      [5, TMCB(-1), 'door'],
    ]);
    expect(stepsFor([lecture, basement], rows)).toEqual([
      '1 L1 Start at TMCB 1170.',
      '1 L-1 Take the stairs to the basement.',
      '1 L-1 Arrive at TMCB B092.',
    ]);
    expect([2, -1, -2].map(floorName)).toEqual(['floor 2', 'the basement', 'basement 2']);
  });

  it('exits one building and enters the next', () => {
    const rows = path(1, [
      [3, JKB(1), 'door', 'hallway'],
      [5, JKB(1), 'entrance', 'outdoor'],
      [6, OUT, 'outdoor', 'outdoor'],
      [8, TMCB(1), 'entrance', 'hallway'],
      [9, TMCB(1), 'door'],
    ]);
    expect(stepsFor([c, stop('1170', 9, TMCB(1))], rows)).toEqual([
      '1 L1 Start at JKB 1129.',
      '1 L1 Exit JKB.',
      '1 L1 Enter TMCB.',
      '1 L1 Arrive at TMCB 1170.',
    ]);
  });

  it('says nothing at an entrance it only walks past indoors', () => {
    const rows = path(1, [[3, JKB(1), 'door', 'hallway'], [5, JKB(1), 'entrance', 'hallway'], [4, JKB(1), 'door']]);
    expect(stepsFor([c, stop('1127', 4)], rows)).toHaveLength(2);
  });

  it('continues each leg from the last stop, and starts again after a failed leg', () => {
    const d = stop('1127', 4);
    const rows = [
      ...path(1, [[1, JKB(3), 'door', 'hallway'], [2, JKB(3), 'door']]),
      // leg 2, JKB 3108 → JKB 1129, failed
      ...path(3, [[3, JKB(1), 'door', 'hallway'], [4, JKB(1), 'door']]),
    ];
    expect(stepsFor([a, b, c, d], rows)).toEqual([
      '1 L3 Start at JKB 3106.',
      '1 L3 Arrive at JKB 3108.',
      '3 L1 Start at JKB 1129.',
      '3 L1 Arrive at JKB 1127.',
    ]);
  });

  it('just arrives at a room behind the same door', () => {
    const rows = path(1, [[1, JKB(3), 'door', 'hallway'], [2, JKB(3), 'door']]);
    expect(stepsFor([a, b, stop('3108A', 2)], rows)).toEqual([
      '1 L3 Start at JKB 3106.',
      '1 L3 Arrive at JKB 3108.',
      '2 L3 Arrive at JKB 3108A.',
    ]);
  });
});
