// Checks request bodies (spec §7): POST /api/route (BUILD_PLAN.md Phase 3, step 1), and
// creating or replacing a saved plan (Phase 5). Every problem is a 400 BAD_REQUEST that says
// what to fix, so a client bug is easy to find from the response.
// In both, a stop is a room { room_id } or a dropped pin { lng, lat }.
import { AppError } from './errors.js';

export const MIN_STOPS = 2;
export const MAX_STOPS = 10;
export const MAX_NAME = 100;
const MAX_ID = 2 ** 31 - 1;  // Postgres int. A bigger number would make the query fail with a 500.
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const bad = (message) => new AppError(400, 'BAD_REQUEST', message);
const missing = (v) => v === undefined || v === null;
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRoomId = (id) => Number.isInteger(id) && id >= 1 && id <= MAX_ID;
const isTime = (v) => typeof v === 'string' && TIME.test(v);
const isNumberIn = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** A longitude and latitude a pin can have. How far it is from a path is checked later. */
export const isLngLat = (lng, lat) => isNumberIn(lng, -180, 180) && isNumberIn(lat, -90, 90);

// The stop rules routes and plans share (spec §7).

/** 2–10 stops. `what` is "A route" or "A plan", for the message. */
function checkStopCount(count, what) {
  if (count < MIN_STOPS || count > MAX_STOPS) {
    throw bad(`${what} needs ${MIN_STOPS} to ${MAX_STOPS} stops; this one has ${count}.`);
  }
}

/**
 * Stop i (counting from 0) as { roomId } for a room or { lng, lat } for a pin. Any stop with
 * a lng or lat is a pin, so a pin with a bad lat says so instead of asking for a room_id.
 */
function readStop(stop, i) {
  const n = i + 1;
  if (!isObject(stop)) throw bad(`Stop ${n} must be an object: a room { room_id } or a pin { lng, lat }.`);
  const isPin = !missing(stop.lng) || !missing(stop.lat);
  if (isPin && !missing(stop.room_id)) throw bad(`Stop ${n} must be a room or a pin, not both.`);
  if (isPin) {
    if (!isLngLat(stop.lng, stop.lat)) throw bad(`Stop ${n}'s lng and lat must be numbers: longitude -180 to 180 and latitude -90 to 90.`);
    return { lng: stop.lng, lat: stop.lat };
  }
  if (!isRoomId(stop.room_id)) throw bad(`Stop ${n}'s room_id must be a room ID: a whole number from 1 up.`);
  return { roomId: stop.room_id };
}

/** Never the same room twice in a row: pgRouting finds no path from a node to itself, so a
 *  repeat would look like a failed leg. Two pins in a row are fine: they're two spots. */
function checkNoRepeats(stops) {
  const repeat = stops.findIndex((s, i) => i > 0 && s.roomId !== undefined && s.roomId === stops[i - 1].roomId);
  if (repeat !== -1) throw bad(`Stop ${repeat + 1} is the same room as stop ${repeat}. Remove one of them.`);
}

/**
 * Checks a POST /api/route body: { stops: [{ room_id } | { lng, lat }], avoid_stairs, day_of_week?, time? }.
 * @returns {{ stops: ({ roomId } | { lng, lat })[], avoidStairs: boolean, dayOfWeek: number | null, time: string | null }}
 *   dayOfWeek and time are null when the request leaves them out, to be filled in with now in Provo
 * @throws {AppError} 400 BAD_REQUEST
 */
export function validateRouteRequest(body) {
  if (!isObject(body)) throw bad('Send a JSON object with stops and avoid_stairs.');
  const { stops: list, avoid_stairs: avoidStairs, day_of_week: dayOfWeek, time } = body;

  if (!Array.isArray(list)) throw bad('stops must be a list of rooms { room_id } and pins { lng, lat }.');
  checkStopCount(list.length, 'A route');
  const stops = list.map(readStop);
  checkNoRepeats(stops);

  if (typeof avoidStairs !== 'boolean') throw bad('avoid_stairs must be true or false.');
  if (!missing(dayOfWeek) && !(Number.isInteger(dayOfWeek) && dayOfWeek >= 0 && dayOfWeek <= 6)) {
    throw bad('day_of_week must be a whole number from 0 (Sunday) to 6 (Saturday).');
  }
  if (!missing(time) && !isTime(time)) throw bad('time must be HH:MM in 24-hour time, such as 09:00 or 14:30.');

  return {
    stops,
    avoidStairs,
    dayOfWeek: missing(dayOfWeek) ? null : dayOfWeek,
    time: missing(time) ? null : time,
  };
}

/**
 * Checks a POST or PUT /api/itineraries body: { name, avoid_stairs, stops }, where each stop is
 * a room { room_id, arrive_by } or a pin { lng, lat, arrive_by }.
 * The name is trimmed first, so "  " doesn't count as a name.
 * @returns {{ name: string, avoidStairs: boolean, roomIds: (number | null)[], lngs: (number | null)[],
 *   lats: (number | null)[], arriveBys: (string | null)[] }}
 *   four lists in stop order, ready for the SQL that saves them: a room has a null lng and lat,
 *   and a pin a null room ID. A missing arrive_by becomes null: that stop has no class time.
 * @throws {AppError} 400 BAD_REQUEST
 */
export function validateItinerary(body) {
  if (!isObject(body)) throw bad('Send a JSON object with name, avoid_stairs and stops.');
  const { name, avoid_stairs: avoidStairs, stops } = body;

  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed.length < 1 || trimmed.length > MAX_NAME) throw bad(`name must be 1 to ${MAX_NAME} characters.`);
  if (typeof avoidStairs !== 'boolean') throw bad('avoid_stairs must be true or false.');

  if (!Array.isArray(stops)) throw bad('stops must be a list of rooms { room_id, arrive_by } and pins { lng, lat, arrive_by }.');
  checkStopCount(stops.length, 'A plan');
  const read = stops.map((stop, i) => {
    const place = readStop(stop, i);
    if (!missing(stop.arrive_by) && !isTime(stop.arrive_by)) {
      throw bad(`Stop ${i + 1}'s arrive_by must be HH:MM in 24-hour time, such as 09:00, or null.`);
    }
    return place;
  });
  checkNoRepeats(read);

  return {
    name: trimmed,
    avoidStairs,
    roomIds: read.map((s) => s.roomId ?? null),
    lngs: read.map((s) => s.lng ?? null),
    lats: read.map((s) => s.lat ?? null),
    arriveBys: stops.map((s) => s.arrive_by ?? null),
  };
}
