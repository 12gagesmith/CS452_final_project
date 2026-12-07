import { describe, expect, test } from 'vitest';
import { levelsOf, mergeFloorPlans } from './floors.js';

const floor = (building, level) => ({ type: 'Feature', properties: { building, level }, geometry: null });
const plans = {
  JKB: { type: 'FeatureCollection', features: [floor('JKB', 1), floor('JKB', 2)] },
  TMCB: { type: 'FeatureCollection', features: [floor('TMCB', 1)] },
};
const names = (fc) => fc.features.map((f) => `${f.properties.building} ${f.properties.level}`);

describe('mergeFloorPlans', () => {
  test('puts every floor of the given buildings in one collection', () => {
    expect(names(mergeFloorPlans(plans, ['JKB', 'TMCB']))).toEqual(['JKB 1', 'JKB 2', 'TMCB 1']);
  });

  test('includes a building once, however many stops are in it', () => {
    expect(names(mergeFloorPlans(plans, ['JKB', 'JKB', 'JKB']))).toEqual(['JKB 1', 'JKB 2']);
  });

  test('leaves out buildings that aren\'t asked for or haven\'t loaded', () => {
    expect(names(mergeFloorPlans(plans, ['TMCB', 'MARB']))).toEqual(['TMCB 1']);
  });

  test('is an empty collection with no stops', () => {
    expect(mergeFloorPlans(plans, [])).toEqual({ type: 'FeatureCollection', features: [] });
  });
});

describe('levelsOf', () => {
  test('lists each level once, highest first', () => {
    expect(levelsOf(mergeFloorPlans(plans, ['TMCB', 'JKB']))).toEqual([2, 1]);
  });

  test('is empty when no floor plans are loaded', () => {
    expect(levelsOf(mergeFloorPlans(plans, []))).toEqual([]);
  });
});
