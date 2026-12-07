import { describe, expect, it } from 'vitest';
import { validateItinerary, validateRouteRequest } from '../lib/validate.js';

const ok = { room_ids: [1, 2], avoid_stairs: false };
// The message of the 400 that `validate` throws for this body.
const messageFor = (body, validate = validateRouteRequest) => {
  try { validate(body); } catch (err) { expect(err.status).toBe(400); expect(err.code).toBe('BAD_REQUEST'); return err.message; }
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

describe('validateItinerary', () => {
  const stops = [{ room_id: 1, arrive_by: '09:00' }, { room_id: 2, arrive_by: null }];
  const plan = { name: 'Monday classes', avoid_stairs: false, stops };
  const withStop2 = (stop) => ({ ...plan, stops: [stops[0], stop] });

  it('accepts a plan, trimming the name and reading a missing arrive_by as null', () => {
    const body = { name: '  Monday classes ', avoid_stairs: true, stops: [{ room_id: 1, arrive_by: '09:00' }, { room_id: 2 }, { room_id: 1, arrive_by: null }] };
    expect(validateItinerary(body)).toEqual({ name: 'Monday classes', avoidStairs: true, roomIds: [1, 2, 1], arriveBys: ['09:00', null, null] });
  });

  it('accepts names of 1 and 100 characters', () => {
    expect(validateItinerary({ ...plan, name: 'x' }).name).toBe('x');
    expect(validateItinerary({ ...plan, name: 'x'.repeat(100) }).name).toHaveLength(100);
  });

  it.each([
    [undefined, /JSON object with name, avoid_stairs and stops/],
    [[plan], /JSON object/],
    [{ ...plan, name: undefined }, 'name must be 1 to 100 characters.'],
    [{ ...plan, name: '   ' }, /name must be 1 to 100/],
    [{ ...plan, name: 'x'.repeat(101) }, /name must be 1 to 100/],
    [{ ...plan, name: 42 }, /name must be 1 to 100/],
    [{ ...plan, avoid_stairs: undefined }, /avoid_stairs must be true or false/],
    [{ ...plan, stops: undefined }, /stops must be a list/],
    [{ ...plan, stops: [stops[0]] }, 'A plan needs 2 to 10 stops; this one has 1.'],
    [{ ...plan, stops: Array.from({ length: 11 }, (_, i) => ({ room_id: i + 1 })) }, /this one has 11/],
    [withStop2(2), 'Stop 2 must be an object with room_id and arrive_by.'],
    [withStop2({ room_id: '2' }), /Stop 2's room_id must be a room ID/],
    [withStop2({ room_id: 2 ** 31 }), /Stop 2's room_id/],
    [withStop2({ arrive_by: '09:00' }), /Stop 2's room_id/],
    [withStop2({ room_id: 2, arrive_by: '9:00' }), /Stop 2's arrive_by must be HH:MM/],
    [withStop2({ room_id: 2, arrive_by: '' }), /Stop 2's arrive_by/],
    [withStop2({ room_id: 2, arrive_by: '09:00:00' }), /Stop 2's arrive_by/],
    [withStop2({ room_id: 1 }), 'Stop 2 is the same room as stop 1. Remove one of them.'],
  ])('rejects %j', (body, message) => {
    expect(messageFor(body, validateItinerary)).toMatch(message);
  });
});
