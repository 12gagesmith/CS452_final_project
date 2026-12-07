import { afterEach, describe, expect, test, vi } from 'vitest';
import { api, ApiError } from './api.js';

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
    await api('/route', { method: 'POST', body: { room_ids: [1, 2] } });
    const [, options] = fetch.mock.calls[0];
    expect(options.headers).toEqual({ 'content-type': 'application/json' });
    expect(options.body).toBe('{"room_ids":[1,2]}');
  });

  test('throws the server\'s code and message', async () => {
    vi.stubGlobal('fetch', reply(404, { error: { code: 'ROOM_NOT_FOUND', message: 'No room JKB 9999' } }));
    const err = await api('/rooms?q=JKB%209999').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'ROOM_NOT_FOUND', message: 'No room JKB 9999', status: 404 });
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
