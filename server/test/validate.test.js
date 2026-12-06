import { describe, expect, it } from 'vitest';
import { validateRouteRequest } from '../lib/validate.js';

const ok = { room_ids: [1, 2], avoid_stairs: false };
const messageFor = (body) => {
  try { validateRouteRequest(body); } catch (err) { expect(err.status).toBe(400); expect(err.code).toBe('BAD_REQUEST'); return err.message; }
  throw new Error('expected a 400');
};

describe('validateRouteRequest', () => {
  it('accepts a full request', () => {
    expect(validateRouteRequest({ room_ids: [1, 2, 1], avoid_stairs: true, day_of_week: 0, time: '23:59' }))
      .toEqual({ roomIds: [1, 2, 1], avoidStairs: true, dayOfWeek: 0, time: '23:59' });
  });

  it('leaves a missing or null day and time as null, to be filled in with now', () => {
    expect(validateRouteRequest(ok)).toMatchObject({ dayOfWeek: null, time: null });
    expect(validateRouteRequest({ ...ok, day_of_week: null, time: null })).toMatchObject({ dayOfWeek: null, time: null });
  });

  it.each([
    [undefined, /JSON object/],
    [[1, 2], /JSON object/],
    [{ avoid_stairs: false }, /room_ids must be a list/],
    [{ ...ok, room_ids: [1] }, /2 to 10 stops; this one has 1/],
    [{ ...ok, room_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }, /has 11/],
    [{ ...ok, room_ids: [1, 2.5] }, /whole numbers/],
    [{ ...ok, room_ids: [1, '2'] }, /whole numbers/],
    [{ ...ok, room_ids: [0, 1] }, /whole numbers/],
    [{ ...ok, room_ids: [1, 2 ** 31] }, /whole numbers/],
    [{ ...ok, room_ids: [1, 2, 2, 3] }, 'Stop 3 is the same room as stop 2. Remove one of them.'],
    [{ room_ids: [1, 2] }, /avoid_stairs must be true or false/],
    [{ ...ok, avoid_stairs: 'true' }, /avoid_stairs/],
    [{ ...ok, day_of_week: 7 }, /day_of_week/],
    [{ ...ok, day_of_week: '1' }, /day_of_week/],
    [{ ...ok, time: '9:00' }, /HH:MM/],
    [{ ...ok, time: '24:00' }, /HH:MM/],
    [{ ...ok, time: '12:60' }, /HH:MM/],
  ])('rejects %j', (body, message) => {
    expect(messageFor(body)).toMatch(message);
  });
});
