import { describe, expect, test } from 'vitest';
import { floorButtonText, floorName, levelsOf, mergeFloorPlans } from './floors.js';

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

describe('basement levels', () => {
  test('sort below the ground floor in the floor switcher', () => {
    const withBasement = { type: 'FeatureCollection', features: [floor('TMCB', 1), floor('TMCB', -1), floor('TMCB', 2)] };
    expect(levelsOf(withBasement)).toEqual([2, 1, -1]);
  });

  test('show as B and B2 on the buttons, and floors as their number', () => {
    expect([3, 1, -1, -2].map(floorButtonText)).toEqual(['3', '1', 'B', 'B2']);
  });

  test('are read out as Basement and Basement 2', () => {
    expect([3, -1, -2].map(floorName)).toEqual(['Floor 3', 'Basement', 'Basement 2']);
  });
});
