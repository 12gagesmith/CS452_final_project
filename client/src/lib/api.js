// Talks to the Express API (spec §7). Requests and responses are JSON. Every failure
// throws an ApiError carrying the server's { code, message }, so a component can show
// error.message to the student as it is.
//
// Saved-plan calls carry the login token. Room searches and routes don't, so the server never
// has a way to tie someone's routes to their account (spec §8, privacy).
import { supabase } from './supabase.js';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;      // such as ROOM_NOT_FOUND (spec §7)
    this.status = status;  // the HTTP status, or 0 when the server couldn't be reached
  }
}

const GENERIC = 'Something went wrong. Try again in a moment.';
const SIGN_IN = 'Sign in to use saved plans.';

/**
 * @param {string} path  the part after /api, such as '/rooms?q=JKB%203106'
 * @param {{ method?: string, body?: object, signal?: AbortSignal, auth?: boolean }} options
 *   signal lets the caller cancel a request that a newer one has replaced.
 *   auth sends the login token, for the endpoints that need one.
 * @returns the response's JSON, or null for a success with no body (a delete's 204)
 */
export async function api(path, { method = 'GET', body, signal, auth = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth) {
    // Read just before each call: Supabase refreshes the token first if it's about to expire.
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new ApiError('UNAUTHORIZED', SIGN_IN, 401);
    headers.authorization = `Bearer ${data.session.access_token}`;
  }

  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;  // cancelled on purpose: not an error to show
    throw new ApiError('NETWORK', 'Can\'t reach the server. Check your connection and try again.', 0);
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);  // null when the body isn't JSON
  if (res.ok && data !== null) return data;

  // The server no longer accepts this login (expired, or the account was deleted). Sign out
  // here too, so the page shows the sign-in button again instead of failing on every click.
  if (res.status === 401 && auth) await supabase.auth.signOut({ scope: 'local' });

  const { code = 'INTERNAL', message = GENERIC } = data?.error ?? {};
  throw new ApiError(code, message, res.status);
}

// One function per endpoint, so components don't build URLs.

/** GET /api/rooms: { room_id, building, room_number, level, lng, lat } */
export const findRoom = (text) => api(`/rooms?q=${encodeURIComponent(text)}`);

/**
 * GET /api/pins/nearest: where a dropped pin joins the walking paths, { lng, lat, distance_m },
 * or an ApiError with code PIN_TOO_FAR when it's over 100 m from every path.
 */
export const nearestNode = ({ lng, lat }) => api(`/pins/nearest?lng=${lng}&lat=${lat}`);

/** GET /api/buildings: the buildings with rooms to find, [{ code, name }] */
export const getBuildings = () => api('/buildings');

/** GET /api/buildings/:code/floors: a FeatureCollection, one feature per floor */
export const getFloorPlans = (code) => api(`/buildings/${encodeURIComponent(code)}/floors`);

/**
 * POST /api/route: { trip, route, legs, steps, failed_legs }
 * @param body  { stops: [{ room_id } | { lng, lat }], avoid_stairs, day_of_week?, time? }
 * @param signal  to cancel it when the stops change again before it comes back
 */
export const getRoute = (body, signal) => api('/route', { method: 'POST', body, signal });

// Saved plans: these need a login. A plan body is { name, avoid_stairs, stops }, each stop a room
// { room_id, arrive_by } or a pin { lng, lat, arrive_by }.
const plans = (path, options) => api(`/itineraries${path}`, { ...options, auth: true });

/** GET /api/itineraries: [{ itinerary_id, name, avoid_stairs, updated_at, stop_count }], newest first */
export const listPlans = () => plans('');

/** GET /api/itineraries/:id: { itinerary_id, name, avoid_stairs, updated_at, stops } */
export const getPlan = (id) => plans(`/${id}`);

/** POST /api/itineraries: the saved plan, as getPlan returns it */
export const createPlan = (body) => plans('', { method: 'POST', body });

/** PUT /api/itineraries/:id: replaces the plan; returns it as getPlan does */
export const updatePlan = (id, body) => plans(`/${id}`, { method: 'PUT', body });

/** DELETE /api/itineraries/:id: null */
export const deletePlan = (id) => plans(`/${id}`, { method: 'DELETE' });
