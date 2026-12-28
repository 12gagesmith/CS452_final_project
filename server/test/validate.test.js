import { describe, expect, it } from 'vitest';
import { validateItinerary, validateRouteRequest } from '../lib/validate.js';

const rooms = (...ids) => ids.map((room_id) => ({ room_id }));
const PIN = { lng: -111.6497, lat: 40.2496 };
const ok = { stops: rooms(1, 2), avoid_stairs: false };
// The message of the 400 that `validate` throws for this body.
const messageFor = (body, validate = validateRouteRequest) => {
  try { validate(body); } catch (err) { expect(err.status).toBe(400); expect(err.code).toBe('BAD_REQUEST'); return err.message; }
  throw new Error('expected a 400');
};

describe('validateRouteRequest', () => {
  it('accepts a full request', () => {
    expect(validateRouteRequest({ stops: rooms(1, 2, 1), avoid_stairs: true, day_of_week: 0, time: '23:59' }))
      .toEqual({ stops: [{ roomId: 1 }, { roomId: 2 }, { roomId: 1 }], avoidStairs: true, dayOfWeek: 0, time: '23:59' });
  });

  it('accepts pins anywhere in the list, even two in a row or only pins', () => {
    expect(validateRouteRequest({ ...ok, stops: [PIN, { room_id: 1 }, PIN, PIN] }).stops)
      .toEqual([PIN, { roomId: 1 }, PIN, PIN]);
    expect(validateRouteRequest({ ...ok, stops: [PIN, { lng: 0, lat: -90 }] }).stops).toHaveLength(2);
  });

  it('leaves a missing or null day and time as null, to be filled in with now', () => {
    expect(validateRouteRequest(ok)).toMatchObject({ dayOfWeek: null, time: null });
    expect(validateRouteRequest({ ...ok, day_of_week: null, time: null })).toMatchObject({ dayOfWeek: null, time: null });
  });

  it.each([
    [undefined, /JSON object/],
    [[1, 2], /JSON object/],
    [{ avoid_stairs: false }, /stops must be a list/],
    [{ room_ids: [1, 2], avoid_stairs: false }, /stops must be a list/],
    [{ ...ok, stops: rooms(1) }, /2 to 10 stops; this one has 1/],
    [{ ...ok, stops: rooms(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11) }, /has 11/],
    [{ ...ok, stops: [PIN, ...rooms(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)] }, /has 11/],
    [{ ...ok, stops: [1, 2] }, 'Stop 1 must be an object: a room { room_id } or a pin { lng, lat }.'],
    [{ ...ok, stops: rooms(1, 2.5) }, /Stop 2's room_id must be a room ID/],
    [{ ...ok, stops: rooms(1, '2') }, /Stop 2's room_id/],
    [{ ...ok, stops: rooms(0, 1) }, /Stop 1's room_id/],
    [{ ...ok, stops: rooms(1, 2 ** 31) }, /Stop 2's room_id/],
    [{ ...ok, stops: [{ room_id: 1 }, {}] }, /Stop 2's room_id/],
    [{ ...ok, stops: rooms(1, 2, 2, 3) }, 'Stop 3 is the same room as stop 2. Remove one of them.'],
    [{ ...ok, stops: [{ room_id: 1 }, { ...PIN, room_id: 2 }] }, 'Stop 2 must be a room or a pin, not both.'],
    [{ ...ok, stops: [{ room_id: 1 }, { lng: PIN.lng }] }, /Stop 2's lng and lat must be numbers/],
    [{ ...ok, stops: [{ room_id: 1 }, { ...PIN, lat: '40.25' }] }, /Stop 2's lng and lat/],
    [{ ...ok, stops: [{ room_id: 1 }, { ...PIN, lng: -181 }] }, /Stop 2's lng and lat/],
    [{ ...ok, stops: [{ room_id: 1 }, { ...PIN, lat: 91 }] }, /Stop 2's lng and lat/],
    [{ stops: rooms(1, 2) }, /avoid_stairs must be true or false/],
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
    expect(validateItinerary(body)).toEqual({
      name: 'Monday classes', avoidStairs: true, roomIds: [1, 2, 1], lngs: [null, null, null], lats: [null, null, null], arriveBys: ['09:00', null, null],
    });
  });

  it('accepts pins, with or without a class time, as four lists ready to save', () => {
    const body = { ...plan, stops: [{ ...PIN, arrive_by: '08:00' }, { room_id: 2 }, PIN] };
    expect(validateItinerary(body)).toMatchObject({
      roomIds: [null, 2, null], lngs: [PIN.lng, null, PIN.lng], lats: [PIN.lat, null, PIN.lat], arriveBys: ['08:00', null, null],
    });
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
    [withStop2(2), 'Stop 2 must be an object: a room { room_id } or a pin { lng, lat }.'],
    [withStop2({ ...PIN, room_id: 2 }), 'Stop 2 must be a room or a pin, not both.'],
    [withStop2({ lat: PIN.lat, arrive_by: null }), /Stop 2's lng and lat must be numbers/],
    [withStop2({ ...PIN, arrive_by: '9:00' }), /Stop 2's arrive_by must be HH:MM/],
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
