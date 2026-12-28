// GET /api/pins/nearest against a fake db that answers the nearest-node query. The real
// query runs in the integration tests.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

function fakeDb(nearest) {
  const asked = [];
  return { asked, query: async (sql, params) => { asked.push(params); return { rows: [nearest] }; } };
}
const nearest = (db, query) => request(createApp({ db })).get('/api/pins/nearest').query(query);
const NODE = { node_id: 50, lng: -111.6498, lat: 40.2497, distance_m: 12.4 };

describe('GET /api/pins/nearest', () => {
  it('sends the nearest outdoor node and how far it is, to the meter', async () => {
    const db = fakeDb(NODE);
    const res = await nearest(db, { lng: '-111.6497', lat: '40.2496' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ lng: -111.6498, lat: 40.2497, distance_m: 12 });
    expect(db.asked).toEqual([[[-111.6497], [40.2496]]]);  // one pin, as numbers
  });

  it('accepts a node exactly 100 m away, and refuses one farther with 400 PIN_TOO_FAR', async () => {
    expect((await nearest(fakeDb({ ...NODE, distance_m: 100 }), { lng: '-111.65', lat: '40.25' })).status).toBe(200);
    const res = await nearest(fakeDb({ ...NODE, distance_m: 100.5 }), { lng: '-111.65', lat: '40.25' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'PIN_TOO_FAR', message: 'That spot is too far from a campus path. Drop the pin closer to one.' } });
  });

  it('refuses a pin when there are no outdoor nodes at all', async () => {
    const res = await nearest(fakeDb({ node_id: null, lng: null, lat: null, distance_m: null }), { lng: '-111.65', lat: '40.25' });
    expect(res.body.error.code).toBe('PIN_TOO_FAR');
  });

  it.each([
    [{}],
    [{ lng: '-111.65' }],
    [{ lng: '', lat: '' }],
    [{ lng: ' ', lat: '40.25' }],
    [{ lng: 'west', lat: '40.25' }],
    [{ lng: '-181', lat: '40.25' }],
    [{ lng: '-111.65', lat: '91' }],
    [{ lng: 'Infinity', lat: '40.25' }],
    ['lng=1&lng=2&lat=40'],
  ])('sends 400 BAD_REQUEST for %j, before any query', async (query) => {
    const db = fakeDb(NODE);
    const res = await nearest(db, query);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(db.asked).toEqual([]);
  });
});
