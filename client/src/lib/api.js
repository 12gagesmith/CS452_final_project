// Talks to the Express API (spec §7). Requests and responses are JSON. Every failure
// throws an ApiError carrying the server's { code, message }, so a component can show
// error.message to the student as it is. Phase 5 adds the login token here.

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;      // such as ROOM_NOT_FOUND (spec §7)
    this.status = status;  // the HTTP status, or 0 when the server couldn't be reached
  }
}

const GENERIC = 'Something went wrong. Try again in a moment.';

/**
 * @param {string} path  the part after /api, such as '/rooms?q=JKB%203106'
 * @param {{ method?: string, body?: object, signal?: AbortSignal }} options
 *   signal lets the caller cancel a request that a newer one has replaced
 */
export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;  // cancelled on purpose: not an error to show
    throw new ApiError('NETWORK', 'Can\'t reach the server. Check your connection and try again.', 0);
  }

  const data = await res.json().catch(() => null);  // null when the body isn't JSON
  if (res.ok && data !== null) return data;
  const { code = 'INTERNAL', message = GENERIC } = data?.error ?? {};
  throw new ApiError(code, message, res.status);
}

// One function per endpoint, so components don't build URLs.

/** GET /api/rooms: { room_id, building, room_number, level, lng, lat } */
export const findRoom = (text) => api(`/rooms?q=${encodeURIComponent(text)}`);

/** GET /api/buildings/:code/floors: a FeatureCollection, one feature per floor */
export const getFloorPlans = (code) => api(`/buildings/${encodeURIComponent(code)}/floors`);

/**
 * POST /api/route: { trip, route, legs, steps, failed_legs }
 * @param body  { room_ids, avoid_stairs, day_of_week?, time? }
 * @param signal  to cancel it when the stops change again before it comes back
 */
export const getRoute = (body, signal) => api('/route', { method: 'POST', body, signal });
