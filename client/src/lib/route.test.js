import { describe, expect, test } from 'vitest';
import { boundsOf, splitByLevel } from './route.js';

const line = (level, coordinates = [[0, 0], [1, 1]]) => ({
  type: 'Feature',
  properties: { leg: 1, level, edge_type: 'hallway' },
  geometry: { type: 'LineString', coordinates },
});
const route = (...features) => ({ type: 'FeatureCollection', features });
const levels = (fc) => fc.features.map((f) => f.properties.level);

describe('splitByLevel', () => {
  const r = route(line(3), line(null), line(1), line(3), line(2));

  test('puts this floor\'s lines and the outdoor ones on this floor', () => {
    expect(levels(splitByLevel(r, 3).here)).toEqual([3, null, 3]);
  });

  test('puts every other floor\'s lines elsewhere', () => {
    expect(levels(splitByLevel(r, 3).elsewhere)).toEqual([1, 2]);
  });

  test('shows the outdoor lines on any floor', () => {
    expect(levels(splitByLevel(r, 4).here)).toEqual([null]);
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

  test('is null with nothing to show', () => {
    expect(boundsOf(route(), [])).toBeNull();
  });
});
