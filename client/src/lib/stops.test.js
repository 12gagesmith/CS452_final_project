import { describe, expect, test } from 'vitest';
import { cantAdd, FULL_MESSAGE, markersFor, MAX_STOPS, moveStop, removeStop, repeatWarning, roomLabel } from './stops.js';

const room = (id, number = String(1100 + id)) => ({ room_id: id, building: 'JKB', room_number: number, key: `k${id}` });
const ids = (stops) => stops.map((s) => s.room_id);

describe('roomLabel', () => {
  test('names a room the way students type it', () => {
    expect(roomLabel(room(1, '3106'))).toBe('JKB 3106');
  });
});

describe('cantAdd', () => {
  test('allows a first stop and a different next room', () => {
    expect(cantAdd([], room(1))).toBeNull();
    expect(cantAdd([room(1)], room(2))).toBeNull();
  });

  test('allows going back to an earlier room, just not twice in a row', () => {
    expect(cantAdd([room(1), room(2)], room(1))).toBeNull();
  });

  test('refuses the room that is already the last stop', () => {
    expect(cantAdd([room(1), room(2)], room(2, '3106'))).toBe('JKB 3106 is already the last stop.');
  });

  test('refuses an 11th stop', () => {
    const ten = Array.from({ length: MAX_STOPS }, (_, i) => room(i + 1));
    expect(cantAdd(ten, room(99))).toBe(FULL_MESSAGE);
  });
});

describe('moveStop', () => {
  const stops = [room(1), room(2), room(3)];

  test('moves a stop up or down', () => {
    expect(ids(moveStop(stops, 1, -1))).toEqual([2, 1, 3]);
    expect(ids(moveStop(stops, 1, +1))).toEqual([1, 3, 2]);
  });

  test('leaves the list alone at either end', () => {
    expect(moveStop(stops, 0, -1)).toBe(stops);
    expect(moveStop(stops, 2, +1)).toBe(stops);
  });

  test('returns a new list, without changing the old one', () => {
    moveStop(stops, 0, +1);
    expect(ids(stops)).toEqual([1, 2, 3]);
  });
});

describe('removeStop', () => {
  test('removes the stop at that position', () => {
    expect(ids(removeStop([room(1), room(2), room(3)], 1))).toEqual([1, 3]);
  });
});

describe('markersFor', () => {
  const LNG = { 1: -111.649, 2: -111.648 };
  const at = (id, level) => ({ ...room(id), lng: LNG[id], lat: 40.25, level });

  test('gives each stop a numbered marker at its door, with its floor', () => {
    expect(markersFor([at(1, 3), at(2, 1)])).toEqual([
      { room_id: 1, lng: -111.649, lat: 40.25, level: 3, label: '1', title: 'Stop 1: JKB 1101' },
      { room_id: 2, lng: -111.648, lat: 40.25, level: 1, label: '2', title: 'Stop 2: JKB 1102' },
    ]);
  });

  test('gives a room visited twice one marker with both numbers', () => {
    const markers = markersFor([at(1, 3), at(2, 1), at(1, 3)]);
    expect(markers.map((m) => m.label)).toEqual(['1, 3', '2']);
    expect(markers[0].title).toBe('Stops 1, 3: JKB 1101');
  });
});

describe('repeatWarning', () => {
  test('is null when no room comes twice in a row', () => {
    expect(repeatWarning([])).toBeNull();
    expect(repeatWarning([room(1), room(2), room(1)])).toBeNull();
  });

  test('names the first repeat, in the server\'s words', () => {
    const stops = [room(1), room(2), room(2), room(3), room(3)];
    expect(repeatWarning(stops)).toBe('Stop 3 is the same room as stop 2. Remove one of them.');
  });
});
