// Checks request bodies (spec §7): POST /api/route (BUILD_PLAN.md Phase 3, step 1), and
// creating or replacing a saved plan (Phase 5). Every problem is a 400 BAD_REQUEST that says
// what to fix, so a client bug is easy to find from the response.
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

// The stop rules routes and plans share (spec §7).

/** 2–10 stops. `what` is "A route" or "A plan", for the message. */
function checkStopCount(count, what) {
  if (count < MIN_STOPS || count > MAX_STOPS) {
    throw bad(`${what} needs ${MIN_STOPS} to ${MAX_STOPS} stops; this one has ${count}.`);
  }
}

/** Never the same room twice in a row: pgRouting finds no path from a node to itself, so a
 *  repeat would look like a failed leg. */
function checkNoRepeats(roomIds) {
  const repeat = roomIds.findIndex((id, i) => i > 0 && id === roomIds[i - 1]);
  if (repeat !== -1) throw bad(`Stop ${repeat + 1} is the same room as stop ${repeat}. Remove one of them.`);
}

/**
 * @returns {{ roomIds: number[], avoidStairs: boolean, dayOfWeek: number | null, time: string | null }}
 *   dayOfWeek and time are null when the request leaves them out, to be filled in with now in Provo
 * @throws {AppError} 400 BAD_REQUEST
 */
export function validateRouteRequest(body) {
  if (!isObject(body)) throw bad('Send a JSON object with room_ids and avoid_stairs.');
  const { room_ids: roomIds, avoid_stairs: avoidStairs, day_of_week: dayOfWeek, time } = body;

  if (!Array.isArray(roomIds)) throw bad('room_ids must be a list of room IDs.');
  checkStopCount(roomIds.length, 'A route');
  if (!roomIds.every(isRoomId)) throw bad('room_ids must all be room IDs: whole numbers from 1 up.');
  checkNoRepeats(roomIds);

  if (typeof avoidStairs !== 'boolean') throw bad('avoid_stairs must be true or false.');
  if (!missing(dayOfWeek) && !(Number.isInteger(dayOfWeek) && dayOfWeek >= 0 && dayOfWeek <= 6)) {
    throw bad('day_of_week must be a whole number from 0 (Sunday) to 6 (Saturday).');
  }
  if (!missing(time) && !isTime(time)) throw bad('time must be HH:MM in 24-hour time, such as 09:00 or 14:30.');

  return {
    roomIds,
    avoidStairs,
    dayOfWeek: missing(dayOfWeek) ? null : dayOfWeek,
    time: missing(time) ? null : time,
  };
}

/**
 * Checks a POST or PUT /api/itineraries body: { name, avoid_stairs, stops: [{ room_id, arrive_by }] }.
 * The name is trimmed first, so "  " doesn't count as a name.
 * @returns {{ name: string, avoidStairs: boolean, roomIds: number[], arriveBys: (string | null)[] }}
 *   roomIds and arriveBys are two lists in stop order, ready for the SQL that saves them.
 *   A missing arrive_by becomes null: that stop has no class time.
 * @throws {AppError} 400 BAD_REQUEST
 */
export function validateItinerary(body) {
  if (!isObject(body)) throw bad('Send a JSON object with name, avoid_stairs and stops.');
  const { name, avoid_stairs: avoidStairs, stops } = body;

  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed.length < 1 || trimmed.length > MAX_NAME) throw bad(`name must be 1 to ${MAX_NAME} characters.`);
  if (typeof avoidStairs !== 'boolean') throw bad('avoid_stairs must be true or false.');

  if (!Array.isArray(stops)) throw bad('stops must be a list of { room_id, arrive_by }.');
  checkStopCount(stops.length, 'A plan');
  stops.forEach((stop, i) => {
    if (!isObject(stop)) throw bad(`Stop ${i + 1} must be an object with room_id and arrive_by.`);
    if (!isRoomId(stop.room_id)) throw bad(`Stop ${i + 1}'s room_id must be a room ID: a whole number from 1 up.`);
    if (!missing(stop.arrive_by) && !isTime(stop.arrive_by)) {
      throw bad(`Stop ${i + 1}'s arrive_by must be HH:MM in 24-hour time, such as 09:00, or null.`);
    }
  });
  const roomIds = stops.map((s) => s.room_id);
  checkNoRepeats(roomIds);

  return { name: trimmed, avoidStairs, roomIds, arriveBys: stops.map((s) => s.arrive_by ?? null) };
}
