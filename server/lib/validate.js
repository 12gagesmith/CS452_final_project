// Checks a POST /api/route body (spec §7, BUILD_PLAN.md Phase 3, step 1). Every problem is a
// 400 BAD_REQUEST that says what to fix, so a client bug is easy to find from the response.
import { AppError } from './errors.js';

export const MIN_STOPS = 2;
export const MAX_STOPS = 10;
const MAX_ID = 2 ** 31 - 1;  // Postgres int. A bigger number would make the query fail with a 500.
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const bad = (message) => new AppError(400, 'BAD_REQUEST', message);
const missing = (v) => v === undefined || v === null;

/**
 * @returns {{ roomIds: number[], avoidStairs: boolean, dayOfWeek: number | null, time: string | null }}
 *   dayOfWeek and time are null when the request leaves them out, to be filled in with now in Provo
 * @throws {AppError} 400 BAD_REQUEST
 */
export function validateRouteRequest(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw bad('Send a JSON object with room_ids and avoid_stairs.');
  }
  const { room_ids: roomIds, avoid_stairs: avoidStairs, day_of_week: dayOfWeek, time } = body;

  if (!Array.isArray(roomIds)) throw bad('room_ids must be a list of room IDs.');
  if (roomIds.length < MIN_STOPS || roomIds.length > MAX_STOPS) {
    throw bad(`A route needs ${MIN_STOPS} to ${MAX_STOPS} stops; this one has ${roomIds.length}.`);
  }
  if (!roomIds.every((id) => Number.isInteger(id) && id >= 1 && id <= MAX_ID)) {
    throw bad('room_ids must all be room IDs: whole numbers from 1 up.');
  }
  // pgRouting finds no path from a node to itself, so a repeat would look like a failed leg.
  const repeat = roomIds.findIndex((id, i) => i > 0 && id === roomIds[i - 1]);
  if (repeat !== -1) throw bad(`Stop ${repeat + 1} is the same room as stop ${repeat}. Remove one of them.`);

  if (typeof avoidStairs !== 'boolean') throw bad('avoid_stairs must be true or false.');
  if (!missing(dayOfWeek) && !(Number.isInteger(dayOfWeek) && dayOfWeek >= 0 && dayOfWeek <= 6)) {
    throw bad('day_of_week must be a whole number from 0 (Sunday) to 6 (Saturday).');
  }
  if (!missing(time) && !(typeof time === 'string' && TIME.test(time))) {
    throw bad('time must be HH:MM in 24-hour time, such as 09:00 or 14:30.');
  }

  return {
    roomIds,
    avoidStairs,
    dayOfWeek: missing(dayOfWeek) ? null : dayOfWeek,
    time: missing(time) ? null : time,
  };
}
