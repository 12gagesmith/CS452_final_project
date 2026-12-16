import { describe, expect, test } from 'vitest';
import { directionsFor, feet, routeSummary } from './directions.js';

describe('feet', () => {
  test('converts meters to feet, to the nearest 10', () => {
    expect(feet(94)).toBe('310 ft');
    expect(feet(0)).toBe('0 ft');
  });

  test('puts a comma in big numbers', () => {
    expect(feet(500)).toBe('1,640 ft');
  });
});

// Shaped like the API's answer for JKB 3106 → JKB 1102 → JKB 2110 on a Monday morning.
const leg1 = { leg: 1, from: 'JKB 3106', to: 'JKB 1102', distance_m: 94, minutes: 1 };
const leg2 = { leg: 2, from: 'JKB 1102', to: 'JKB 2110', distance_m: 78, minutes: 1 };
const steps = [
  { text: 'Start at JKB 3106.', leg: 1, level: 3 },
  { text: 'Take the stairs to floor 1.', leg: 1, level: 1 },
  { text: 'Arrive at JKB 1102.', leg: 1, level: 1 },
  { text: 'Take the elevator to floor 2.', leg: 2, level: 2 },
  { text: 'Arrive at JKB 2110.', leg: 2, level: 2 },
];
const closed = (leg, from, to) => ({ leg, from, to, reason: 'BUILDING_CLOSED', message: 'JKB is closed at that time.' });

describe('directionsFor', () => {
  test('groups the steps under their legs', () => {
    const { legs } = directionsFor({ legs: [leg1, leg2], failed_legs: [], steps });
    expect(legs.map((l) => l.steps.length)).toEqual([3, 2]);
    // Each step keeps its index in the whole list, since the route's lines name it by that.
    expect(legs[1].steps.map((s) => s.index)).toEqual([3, 4]);
    expect(legs[1]).toMatchObject({ leg: 2, from: 'JKB 1102', to: 'JKB 2110', meters: 78, minutes: 1, failed: null });
  });

  test('adds up a total when every leg routed', () => {
    const { total } = directionsFor({ legs: [leg1, leg2], failed_legs: [], steps });
    expect(total).toEqual({ label: 'Total', meters: 172, minutes: 2 });
  });

  test('puts a failed leg in its place, with the server\'s message and no steps', () => {
    const { legs } = directionsFor({ legs: [leg2], failed_legs: [closed(1, 'JKB 3106', 'JKB 1102')], steps: steps.slice(3) });
    expect(legs.map((l) => l.leg)).toEqual([1, 2]);
    expect(legs[0]).toMatchObject({ failed: 'JKB is closed at that time.', steps: [] });
  });

  test('says how many legs the total counts when some failed', () => {
    const { total } = directionsFor({
      legs: [leg1, leg2], failed_legs: [closed(3, 'JKB 2110', 'TMCB 1170')], steps,
    });
    expect(total).toEqual({ label: 'Total for 2 of 3 legs', meters: 172, minutes: 2 });
  });

  test('has no total for a single leg, or when no leg routed', () => {
    expect(directionsFor({ legs: [leg1], failed_legs: [], steps: steps.slice(0, 3) }).total).toBeNull();
    const sunday = { legs: [], steps: [], failed_legs: [closed(1, 'JKB 3106', 'JKB 1102'), closed(2, 'JKB 1102', 'JKB 2110')] };
    expect(directionsFor(sunday).total).toBeNull();
  });
});

describe('routeSummary', () => {
  test('gives the total when every leg routed', () => {
    expect(routeSummary({ legs: [leg1, leg2], failed_legs: [], steps })).toBe('Route ready: 560 ft, 2 min.');
  });

  test('gives the leg\'s own figures for a single leg', () => {
    expect(routeSummary({ legs: [leg1], failed_legs: [], steps: steps.slice(0, 3) })).toBe('Route ready: 310 ft, 1 min.');
  });

  test('says how many legs failed', () => {
    const one = { legs: [leg1], failed_legs: [closed(2, 'JKB 1102', 'JKB 2110')], steps: steps.slice(0, 3) };
    expect(routeSummary(one)).toBe('Route ready, but 1 leg couldn\'t be routed.');
    const two = { legs: [leg1], failed_legs: [closed(2, 'JKB 1102', 'JKB 2110'), closed(3, 'JKB 2110', 'JKB 3106')], steps: steps.slice(0, 3) };
    expect(routeSummary(two)).toBe('Route ready, but 2 legs couldn\'t be routed.');
  });

  test('says when no leg routed', () => {
    expect(routeSummary({ legs: [], steps: [], failed_legs: [closed(1, 'JKB 3106', 'JKB 1102')] }))
      .toBe('No route: every leg failed. See the directions.');
  });
});
