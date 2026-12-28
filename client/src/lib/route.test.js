import { describe, expect, test } from 'vitest';
import { boundsOf, splitRoute, stepLevel, viewOfStep } from './route.js';

const line = (level, coordinates = [[0, 0], [1, 1]], step = 0) => ({
  type: 'Feature',
  properties: { leg: 1, step, level, edge_type: 'hallway' },
  geometry: { type: 'LineString', coordinates },
});
const stepLine = (step, level) => line(level, undefined, step);
const route = (...features) => ({ type: 'FeatureCollection', features });
const levels = (fc) => fc.features.map((f) => f.properties.level);

describe('splitRoute', () => {
  const r = route(line(3), line(null), line(1), line(3), line(2));

  test('bolds this floor\'s lines and the outdoor ones', () => {
    expect(levels(splitRoute(r, 3).bold)).toEqual([3, null, 3]);
  });

  test('fades every other floor\'s lines', () => {
    expect(levels(splitRoute(r, 3).faded)).toEqual([1, 2]);
  });

  test('bolds the outdoor lines on any floor', () => {
    expect(levels(splitRoute(r, 4).bold)).toEqual([null]);
  });

  // Into a room and back out of it, along the same hallway, then outdoors.
  const fork = route(stepLine(1, 3), stepLine(2, 3), stepLine(3, null));
  const steps = (fc) => fc.features.map((f) => f.properties.step);

  test('bolds only the picked step, and fades the rest of its floor and the outdoors', () => {
    const { bold, faded } = splitRoute(fork, 3, 2);
    expect(steps(bold)).toEqual([2]);
    expect(steps(faded)).toEqual([1, 3]);
  });

  test('bolds nothing when the picked step is on another floor', () => {
    expect(steps(splitRoute(fork, 1, 2).bold)).toEqual([]);
  });

  test('tells step 0 from no step', () => {
    expect(steps(splitRoute(route(stepLine(0, 3), stepLine(1, 3)), 3, 0).bold)).toEqual([0]);
  });
});

describe('viewOfStep', () => {
  // JKB 3106 → TMCB 1170, whose door TMCB 1170A shares, so leg 2 has nothing to walk.
  const answer = {
    steps: [
      { text: 'Start at JKB 3106.', leg: 1, level: 3 },
      { text: 'Take the stairs to floor 2.', leg: 1, level: 2 },
      { text: 'Exit JKB.', leg: 1, level: 2 },
      { text: 'Enter TMCB.', leg: 1, level: 1 },
      { text: 'Arrive at TMCB 1170.', leg: 1, level: 1 },
      { text: 'Arrive at TMCB 1170A.', leg: 2, level: 1 },
      { text: 'Arrive at TMCB 1104.', leg: 3, level: 1 },
    ],
    route: route(stepLine(1, 3), stepLine(2, 2), stepLine(3, null), stepLine(4, 1), stepLine(6, 1)),
  };

  test('shows the walk to the stairs, on the floor it\'s on', () => {
    expect(viewOfStep(answer, 1)).toEqual({ step: 1, level: 3 });
    expect(viewOfStep(answer, 2)).toEqual({ step: 2, level: 2 });
  });

  test('shows the floor an outdoor walk ends on', () => {
    expect(viewOfStep(answer, 3)).toEqual({ step: 3, level: 1 });
  });

  test('shows the way to set off for "Start at", which has nothing to walk', () => {
    expect(viewOfStep(answer, 0)).toEqual({ step: 1, level: 3 });
  });

  test('never borrows the next leg\'s lines', () => {
    expect(viewOfStep(answer, 5)).toEqual({ step: 5, level: 1 });
  });

  test('copes with the last step having nothing to walk', () => {
    const one = { steps: [{ text: 'Arrive at JKB 3108A.', leg: 1, level: 3 }], route: route() };
    expect(viewOfStep(one, 0)).toEqual({ step: 0, level: 3 });
  });
});

describe('stepLevel', () => {
  test('is the step\'s floor, or the floor showing for a step only outdoors', () => {
    expect(stepLevel({ step: 0, level: 3 }, 1)).toBe(3);
    expect(stepLevel({ step: 0, level: null }, 1)).toBe(1);  // "Start at Pin 1."
  });
});

describe('boundsOf', () => {
  const stop = (lng, lat) => ({ lng, lat });

  test('surrounds every point of every line, and the stops', () => {
    const r = route(line(1, [[-111.65, 40.25], [-111.64, 40.26]]), line(null, [[-111.66, 40.255]]));
    expect(boundsOf(r, [stop(-111.645, 40.24)])).toEqual([[-111.66, 40.24], [-111.64, 40.26]]);
  });

  test('uses the stops alone when no leg has a line, such as when every leg failed', () => {
    expect(boundsOf(route(), [stop(1, 2), stop(3, 4)])).toEqual([[1, 2], [3, 4]]);
  });

  test('surrounds only the picked step\'s lines, given what splitRoute bolds', () => {
    const r = route(line(3, [[1, 1], [2, 2]], 1), line(3, [[2, 2], [5, 5]], 2), line(1, [[5, 5], [9, 9]], 3));
    expect(boundsOf(splitRoute(r, 3, 2).bold, [])).toEqual([[2, 2], [5, 5]]);
  });

  test('is null with nothing to show', () => {
    expect(boundsOf(route(), [])).toBeNull();
  });
});
