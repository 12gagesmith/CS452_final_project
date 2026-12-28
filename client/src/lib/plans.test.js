import { describe, expect, test } from 'vitest';
import { cantSave, fromPlan, planBody, replaceQuestion, samePlan, tripForPlan, withSaved } from './plans.js';

const room = (room_id, room_number) => ({ room_id, building: 'JKB', room_number, level: Number(room_number[0]), lng: -111.65, lat: 40.25 });
const stops = [{ ...room(1, '3106'), key: 'a' }, { ...room(2, '1129'), key: 'b' }];
const PIN = { lng: -111.6497, lat: 40.2496 };
// A plan as the API sends it back.
const saved = {
  itinerary_id: 'p1', name: 'Monday classes', avoid_stairs: false, updated_at: '2026-12-07T20:00:00Z',
  stops: [{ ...room(1, '3106'), arrive_by: '09:00' }, { ...room(2, '1129'), arrive_by: null }],
};

describe('planBody', () => {
  test('trims the name and turns empty or missing times into null', () => {
    expect(planBody('  Monday classes ', stops, { a: '09:00', b: '' }, true)).toEqual({
      name: 'Monday classes',
      avoid_stairs: true,
      stops: [{ room_id: 1, arrive_by: '09:00' }, { room_id: 2, arrive_by: null }],
    });
    expect(planBody('x', stops, {}, false).stops.map((s) => s.arrive_by)).toEqual([null, null]);
  });

  test('sends a pin as its spot, with its class time', () => {
    expect(planBody('x', [{ ...PIN, key: 'p' }, stops[0]], { p: '08:00' }, false).stops).toEqual([
      { ...PIN, arrive_by: '08:00' },
      { room_id: 1, arrive_by: null },
    ]);
  });
});

describe('cantSave', () => {
  test('needs 2 stops and no room twice in a row', () => {
    expect(cantSave([])).toBe('Add at least 2 stops to save a plan.');
    expect(cantSave(stops.slice(0, 1))).toMatch(/at least 2/);
    expect(cantSave([stops[0], { ...stops[0], key: 'c' }])).toBe('Remove the repeated stop before saving.');
    expect(cantSave(stops)).toBeNull();
  });
});

describe('fromPlan', () => {
  test('gives each stop a new key and moves the class times into arriveBy', () => {
    let n = 0;
    const { stops: out, arriveBy } = fromPlan(saved, () => `k${++n}`);
    expect(out).toEqual([{ ...room(1, '3106'), key: 'k1' }, { ...room(2, '1129'), key: 'k2' }]);
    expect(arriveBy).toEqual({ k1: '09:00' });
  });

  test('round-trips with planBody', () => {
    const { stops: out, arriveBy } = fromPlan(saved);
    expect(samePlan(planBody('Monday classes', out, arriveBy, false), saved)).toBe(true);
  });

  test('keeps a saved pin a pin, and counts a dragged pin as a change', () => {
    const withPin = { ...saved, stops: [{ ...PIN, arrive_by: '08:00' }, ...saved.stops] };
    let n = 0;
    const { stops: out, arriveBy } = fromPlan(withPin, () => `k${++n}`);
    expect(out[0]).toEqual({ ...PIN, key: 'k1' });
    expect(samePlan(planBody('Monday classes', out, arriveBy, false), withPin)).toBe(true);
    const dragged = [{ ...out[0], lng: PIN.lng + 0.001 }, ...out.slice(1)];
    expect(samePlan(planBody('Monday classes', dragged, arriveBy, false), withPin)).toBe(false);
  });
});

describe('tripForPlan (spec §2, flow 5)', () => {
  const monday = { day_of_week: 1, time: '14:05' };
  const sunday = { day_of_week: 0, time: '14:05' };
  const noTimes = { ...saved, stops: saved.stops.map((s) => ({ ...s, arrive_by: null })) };

  test('plans for today at the first stop\'s class time', () => {
    expect(tripForPlan(saved, monday)).toEqual({ day_of_week: 1, time: '09:00' });
  });

  test('uses Monday instead of Sunday', () => {
    expect(tripForPlan(saved, sunday)).toEqual({ day_of_week: 1, time: '09:00' });
    expect(tripForPlan(noTimes, sunday)).toEqual({ day_of_week: 1, time: '14:05' });
  });

  test('is "Now" on a weekday when the first stop has no class time', () => {
    expect(tripForPlan(noTimes, monday)).toBeNull();
  });

  test('looks only at the first stop', () => {
    const laterOnly = { ...saved, stops: [{ ...saved.stops[0], arrive_by: null }, { ...saved.stops[1], arrive_by: '11:00' }] };
    expect(tripForPlan(laterOnly, monday)).toBeNull();
  });
});

describe('samePlan', () => {
  const current = planBody('Monday classes', stops, { a: '09:00' }, false);

  test('is true when saving would change nothing', () => {
    expect(samePlan(current, saved)).toBe(true);
  });

  test('notices a new name, avoid-stairs, order or class time', () => {
    expect(samePlan({ ...current, name: 'Tuesday' }, saved)).toBe(false);
    expect(samePlan({ ...current, avoid_stairs: true }, saved)).toBe(false);
    expect(samePlan({ ...current, stops: [...current.stops].reverse() }, saved)).toBe(false);
    expect(samePlan(planBody('Monday classes', stops, { a: '09:30' }, false), saved)).toBe(false);
  });
});

describe('replaceQuestion', () => {
  const other = { itinerary_id: 'p2', name: 'Thursday labs' };
  const current = planBody('Monday classes', stops, { a: '09:00' }, false);

  test('asks nothing when there are no stops, or they\'re the open plan\'s as saved', () => {
    expect(replaceQuestion({ ...current, stops: [] }, null, other)).toBeNull();
    expect(replaceQuestion(current, saved, other)).toBeNull();
    // A new name or avoid-stairs alone loses no stops.
    expect(replaceQuestion({ ...current, name: 'Renamed', avoid_stairs: true }, saved, other)).toBeNull();
  });

  test('asks before replacing stops that were never saved', () => {
    expect(replaceQuestion(current, null, other)).toBe('Replace your 2 unsaved stops with "Thursday labs"?');
    expect(replaceQuestion({ ...current, stops: current.stops.slice(0, 1) }, null, other)).toBe('Replace your 1 unsaved stop with "Thursday labs"?');
  });

  test('asks before replacing changes to the open plan', () => {
    const changed = { ...current, stops: [...current.stops].reverse() };
    expect(replaceQuestion(changed, saved, other)).toBe('Replace your unsaved changes to "Monday classes" with "Thursday labs"?');
    expect(replaceQuestion(changed, saved, saved)).toBe('Go back to the saved "Monday classes"? Your changes to its stops will be lost.');
  });
});

describe('withSaved', () => {
  test('puts the saved plan first, replacing its old entry', () => {
    const list = [
      { itinerary_id: 'p2', name: 'Thursday labs', avoid_stairs: false, updated_at: 'x', stop_count: 4 },
      { itinerary_id: 'p1', name: 'Old name', avoid_stairs: true, updated_at: 'y', stop_count: 5 },
    ];
    expect(withSaved(list, saved)).toEqual([
      { itinerary_id: 'p1', name: 'Monday classes', avoid_stairs: false, updated_at: '2026-12-07T20:00:00Z', stop_count: 2 },
      list[0],
    ]);
  });
});
