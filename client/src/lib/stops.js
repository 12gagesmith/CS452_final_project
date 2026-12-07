// Rules for the list of stops (spec §7): up to 10 rooms, never the same room twice in a row.
// Pure functions that return new lists, so React sees each change, and tests need no browser.
// A stop is a room from GET /api/rooms, plus a `key` that tells two visits to one room apart.

export const MIN_STOPS = 2;   // fewer is nothing to route or save
export const MAX_STOPS = 10;
export const FULL_MESSAGE = `Up to ${MAX_STOPS} stops. Remove one to add another.`;

export const roomLabel = (room) => `${room.building} ${room.room_number}`;

/** Why the room can't go on the end of the list, or null if it can. */
export function cantAdd(stops, room) {
  if (stops.length >= MAX_STOPS) return FULL_MESSAGE;
  if (stops.at(-1)?.room_id === room.room_id) return `${roomLabel(room)} is already the last stop.`;
  return null;
}

/** Swaps stop i with the one above (delta -1) or below (delta +1). */
export function moveStop(stops, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= stops.length) return stops;
  const next = [...stops];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export const removeStop = (stops, i) => stops.filter((_, k) => k !== i);

/**
 * One map marker per room, at its door. A room visited twice gets one marker listing both
 * stop numbers ("1, 3"), instead of two markers drawn on top of each other.
 * @returns {{ room_id, lng, lat, level, label, title }[]}
 */
export function markersFor(stops) {
  const byRoom = new Map();
  stops.forEach((stop, i) => {
    const marker = byRoom.get(stop.room_id);
    if (marker) marker.numbers.push(i + 1);
    else byRoom.set(stop.room_id, { room_id: stop.room_id, lng: stop.lng, lat: stop.lat, level: stop.level, name: roomLabel(stop), numbers: [i + 1] });
  });
  return [...byRoom.values()].map(({ numbers, name, ...marker }) => ({
    ...marker,
    label: numbers.join(', '),
    title: `${numbers.length > 1 ? 'Stops' : 'Stop'} ${numbers.join(', ')}: ${name}`,
  }));
}

/**
 * Removing or moving a stop can leave one room twice in a row, which the API rejects.
 * Returns the first such place, in the server's words, or null. While there is one, the
 * app shows this and doesn't ask for a route.
 */
export function repeatWarning(stops) {
  const i = stops.findIndex((stop, k) => k > 0 && stop.room_id === stops[k - 1].room_id);
  return i === -1 ? null : `Stop ${i + 1} is the same room as stop ${i}. Remove one of them.`;
}
