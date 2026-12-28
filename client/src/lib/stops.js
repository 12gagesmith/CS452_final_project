// Rules for the list of stops (spec §7): up to 10 stops, never the same room twice in a row.
// Pure functions that return new lists, so React sees each change, and tests need no browser.
// A stop is a room from GET /api/rooms, or a dropped pin { lng, lat }: the stop with no
// room_id, as the API tells them apart. Each also has a `key` that tells two visits to one
// room apart, and follows a pin when it's dragged.

export const MIN_STOPS = 2;   // fewer is nothing to route or save
export const MAX_STOPS = 10;
export const FULL_MESSAGE = `Up to ${MAX_STOPS} stops. Remove one to add another.`;

export const isPin = (stop) => stop.room_id === undefined;
export const roomLabel = (room) => `${room.building} ${room.room_number}`;

/**
 * Each stop's name, in order: "JKB 3106" for a room, and "Pin 1", "Pin 2"… for the pins,
 * numbered by their order among the pins. The server names them the same way, so the
 * directions match the list. Moving a pin above another one swaps their names.
 */
export function stopNames(stops) {
  let pins = 0;
  return stops.map((stop) => (isPin(stop) ? `Pin ${++pins}` : roomLabel(stop)));
}

/** Why the stop (a room or a pin) can't go on the end of the list, or null if it can. */
export function cantAdd(stops, stop) {
  if (stops.length >= MAX_STOPS) return FULL_MESSAGE;
  if (!isPin(stop) && stops.at(-1)?.room_id === stop.room_id) return `${roomLabel(stop)} is already the last stop.`;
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

// Element IDs, so keyboard focus can be put back after the list changes. A stop's buttons are
// named by what they do and the stop's key, such as "up-3f2a…"; they follow the stop as it moves.
export const SEARCH_ID = 'room-search';
export const stopButtonId = (action, stop) => `${action}-${stop.key}`;  // 'up', 'down' or 'remove'

/**
 * Where focus goes after moving stop i (BUILD_PLAN Phase 7): the same arrow on the moved stop,
 * so pressing it again keeps moving it, or the other arrow once that one is disabled because
 * the stop reached the top or bottom. Null when it can't move.
 */
export function focusAfterMove(stops, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= stops.length) return null;
  if (j === 0) return stopButtonId('down', stops[i]);
  if (j === stops.length - 1) return stopButtonId('up', stops[i]);
  return stopButtonId(delta < 0 ? 'up' : 'down', stops[i]);
}

/**
 * Where focus goes after removing stop i: the Remove button of the stop that takes its place,
 * or of the one above if it was last, or the search box when no stops are left.
 */
export function focusAfterRemove(stops, i) {
  const next = stops[i + 1] ?? stops[i - 1];
  return next ? stopButtonId('remove', next) : SEARCH_ID;
}

/**
 * One map marker per room, at its door node, which sits in the middle of the room. A room
 * visited twice gets one marker listing both stop numbers ("1, 3"), instead of two markers
 * drawn on top of each other. Every pin gets its own marker, even two on one spot, since
 * each can be dragged on its own. A pin's marker carries its stop's key, for the drag.
 * @returns {{ id, lng, lat, level, label, title, pinKey? }[]}  id is unique, for React's key.
 *   level is undefined for a pin: it's outdoors, so it's never dimmed.
 */
export function markersFor(stops) {
  const names = stopNames(stops);
  const markers = new Map();
  stops.forEach((stop, i) => {
    const id = isPin(stop) ? `pin-${stop.key}` : `room-${stop.room_id}`;
    const marker = markers.get(id);
    if (marker) marker.numbers.push(i + 1);
    else {
      markers.set(id, {
        id, lng: stop.lng, lat: stop.lat, level: stop.level, name: names[i], numbers: [i + 1],
        ...(isPin(stop) && { pinKey: stop.key }),
      });
    }
  });
  return [...markers.values()].map(({ numbers, name, ...marker }) => ({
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
  // Two pins in a row are two spots, so only rooms count.
  const i = stops.findIndex((stop, k) => k > 0 && !isPin(stop) && stop.room_id === stops[k - 1].room_id);
  return i === -1 ? null : `Stop ${i + 1} is the same room as stop ${i}. Remove one of them.`;
}
