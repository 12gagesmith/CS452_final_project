// Saved plans (spec §2 flow 5, §7): turning what's on screen into a plan to save, a saved
// plan back into stops, and the checks around them. Pure functions, so tests need no browser.
//
// The app keeps class times apart from the stops, as arriveBy = { [stop.key]: "09:00" }.
// Typing a time then doesn't change the stops, so it doesn't re-send the route request.
import { isPin, MIN_STOPS, repeatWarning } from './stops.js';

/** A stop as the API takes it: a room as { room_id }, a pin as { lng, lat }. */
export const stopBody = (s) => (isPin(s) ? { lng: s.lng, lat: s.lat } : { room_id: s.room_id });

/**
 * The body for POST or PUT /api/itineraries. An emptied time box ("") is no class time (null).
 * @returns {{ name: string, avoid_stairs: boolean,
 *   stops: ({ room_id, arrive_by } | { lng, lat, arrive_by })[] }}
 */
export function planBody(name, stops, arriveBy, avoidStairs) {
  return {
    name: name.trim(),
    avoid_stairs: avoidStairs,
    stops: stops.map((s) => ({ ...stopBody(s), arrive_by: arriveBy[s.key] || null })),
  };
}

/** Why these stops can't be saved yet, in words for the student, or null if they can. */
export function cantSave(stops) {
  if (stops.length < MIN_STOPS) return `Add at least ${MIN_STOPS} stops to save a plan.`;
  if (repeatWarning(stops)) return 'Remove the repeated stop before saving.';
  return null;
}

/**
 * A saved plan's stops, ready for the stop list: each gets a fresh key, and its class time
 * goes into arriveBy under that key. A pin comes back as { lng, lat }, so it's a pin here too.
 * Where each pin joins the paths isn't saved: App asks the server again when it opens the plan.
 * @param newKey  makes the keys; tests pass a predictable one
 */
export function fromPlan(plan, newKey = () => crypto.randomUUID()) {
  const arriveBy = {};
  const stops = plan.stops.map(({ arrive_by, ...room }) => {
    const key = newKey();
    if (arrive_by) arriveBy[key] = arrive_by;
    return { ...room, key };
  });
  return { stops, arriveBy };
}

/**
 * The trip to plan for when a saved plan is opened (spec §2, flow 5): today, or Monday if today
 * is Sunday (when every building is closed), at the first stop's class time, or now if it has none.
 * @param now  { day_of_week, time } in Provo, from provoNow()
 * @returns null for "Now" (today, now), or { day_of_week, time }
 */
export function tripForPlan(plan, now) {
  const day = now.day_of_week === 0 ? 1 : now.day_of_week;
  const first = plan.stops[0]?.arrive_by ?? null;
  if (!first && day === now.day_of_week) return null;
  return { day_of_week: day, time: first ?? now.time };
}

// Comparing plans. Both sides are in the API's shape: { name, avoid_stairs, stops }. A room is
// compared by its room_id, and a pin by its spot, so dragging a pin is an unsaved change.
const stopsKey = (stops) => JSON.stringify(stops.map((s) =>
  (isPin(s) ? ['pin', s.lng, s.lat, s.arrive_by ?? null] : [s.room_id, s.arrive_by ?? null])));
export const sameStops = (a, b) => stopsKey(a.stops) === stopsKey(b.stops);
/** Whether saving `current` would change nothing in `saved`. */
export const samePlan = (current, saved) =>
  current.name === saved.name && current.avoid_stairs === saved.avoid_stairs && sameStops(current, saved);

/**
 * Before opening `target`: what to ask if that would throw away stops that aren't saved.
 * @param current  what's on screen, from planBody
 * @param open  the plan last opened or saved, or null
 * @param target  the plan being opened, from the list
 * @returns the question, or null to open it straight away
 */
export function replaceQuestion(current, open, target) {
  const n = current.stops.length;
  if (n === 0 || (open && sameStops(current, open))) return null;
  if (open?.itinerary_id === target.itinerary_id) return `Go back to the saved "${target.name}"? Your changes to its stops will be lost.`;
  if (open) return `Replace your unsaved changes to "${open.name}" with "${target.name}"?`;
  return `Replace your ${n} unsaved ${n === 1 ? 'stop' : 'stops'} with "${target.name}"?`;
}

/** The plan list after saving `saved`: its entry updated and moved to the top, the newest. */
export function withSaved(list, saved) {
  const { itinerary_id, name, avoid_stairs, updated_at, stops } = saved;
  return [
    { itinerary_id, name, avoid_stairs, updated_at, stop_count: stops.length },
    ...list.filter((p) => p.itinerary_id !== itinerary_id),
  ];
}
