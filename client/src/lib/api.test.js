import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, ApiError, deletePlan, findRoom, listPlans } from './api.js';

// A stand-in for the Supabase client, so these tests never load the real one or go online.
// getSession says who is signed in; signOut records that the API signed someone out.
const auth = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }));
vi.mock('./supabase.js', () => ({ supabase: { auth } }));
const signedIn = () => auth.getSession.mockResolvedValue({ data: { session: { access_token: 'token-123' } } });
const signedOut = () => auth.getSession.mockResolvedValue({ data: { session: null } });
beforeEach(() => vi.clearAllMocks());

// Each test swaps in a fake fetch that returns a canned response.
const reply = (status, body) => vi.fn(async () => new Response(
  typeof body === 'string' ? body : JSON.stringify(body),
  { status, headers: { 'content-type': 'application/json' } },
));

afterEach(() => vi.unstubAllGlobals());

describe('api', () => {
  test('returns the JSON body of a success', async () => {
    vi.stubGlobal('fetch', reply(200, { room_id: 1 }));
    await expect(api('/rooms?q=JKB%201129')).resolves.toEqual({ room_id: 1 });
    expect(fetch).toHaveBeenCalledWith('/api/rooms?q=JKB%201129', expect.objectContaining({ method: 'GET' }));
  });

  test('sends a body as JSON', async () => {
    vi.stubGlobal('fetch', reply(200, {}));
    await api('/route', { method: 'POST', body: { stops: [{ room_id: 1 }] } });
    const [, options] = fetch.mock.calls[0];
    expect(options.headers).toEqual({ 'content-type': 'application/json' });
    expect(options.body).toBe('{"stops":[{"room_id":1}]}');
  });

  test('throws the server\'s code and message', async () => {
    vi.stubGlobal('fetch', reply(404, { error: { code: 'ROOM_NOT_FOUND', message: 'That room is not mapped' } }));
    const err = await api('/rooms?q=JKB%209999').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'ROOM_NOT_FOUND', message: 'That room is not mapped', status: 404 });
  });

  test('throws a generic error when the body isn\'t JSON', async () => {
    vi.stubGlobal('fetch', reply(502, '<html>Bad Gateway</html>'));
    await expect(api('/rooms?q=x')).rejects.toMatchObject({ code: 'INTERNAL', status: 502 });
  });

  test('throws NETWORK when the server can\'t be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(api('/rooms?q=x')).rejects.toMatchObject({ code: 'NETWORK', status: 0 });
  });

  test('passes a cancel through unchanged, so callers can ignore it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('aborted', 'AbortError'); }));
    await expect(api('/route')).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('saved-plan calls', () => {
  test('carry the login token', async () => {
    signedIn();
    vi.stubGlobal('fetch', reply(200, []));
    await expect(listPlans()).resolves.toEqual([]);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/api/itineraries');
    expect(options.headers.authorization).toBe('Bearer token-123');
  });

  test('room searches and routes don\'t, even when signed in', async () => {
    signedIn();
    vi.stubGlobal('fetch', reply(200, {}));
    await findRoom('JKB 3106');
    await api('/route', { method: 'POST', body: {} });
    for (const [, options] of fetch.mock.calls) expect(options.headers.authorization).toBeUndefined();
    expect(auth.getSession).not.toHaveBeenCalled();
  });

  test('throw a 401 without calling the server when nobody is signed in', async () => {
    signedOut();
    vi.stubGlobal('fetch', reply(200, []));
    await expect(listPlans()).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('sign out on this device when the server answers 401, and pass on its message', async () => {
    signedIn();
    vi.stubGlobal('fetch', reply(401, { error: { code: 'UNAUTHORIZED', message: 'Your sign-in has expired. Sign in again.' } }));
    await expect(listPlans()).rejects.toMatchObject({ status: 401, message: 'Your sign-in has expired. Sign in again.' });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  test('don\'t sign out for other errors', async () => {
    signedIn();
    vi.stubGlobal('fetch', reply(404, { error: { code: 'ITINERARY_NOT_FOUND', message: 'No saved plan with that ID.' } }));
    await expect(listPlans()).rejects.toMatchObject({ status: 404 });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  test('treat a delete\'s empty 204 as success', async () => {
    signedIn();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    await expect(deletePlan('9b1c')).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledWith('/api/itineraries/9b1c', expect.objectContaining({ method: 'DELETE' }));
  });
});
