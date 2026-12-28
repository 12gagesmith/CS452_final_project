// Saved plans (spec §7, BUILD_PLAN.md Phase 5): list, open, create, replace and delete.
// requireAuth runs first and sets req.user. Every query includes `user_id = $userId`, so a
// student only ever reads or changes their own plans. Someone else's plan gets the same 404
// as one that doesn't exist, so the answer doesn't even reveal that it's there.
import express from 'express';
import { AppError } from '../lib/errors.js';
import { validateItinerary } from '../lib/validate.js';

// Postgres rejects an ID that isn't a UUID with an error, which would become a 500.
// Checking first gives the same 404 as someone else's plan (spec change 12).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new AppError(404, 'ITINERARY_NOT_FOUND', 'No saved plan with that ID.');

// The list: most recently saved first, with a count of the stops instead of the stops.
const LIST_SQL = `
  select i.itinerary_id, i.name, i.avoid_stairs, i.updated_at, count(s.stop_id)::int as stop_count
  from itineraries i
  left join itinerary_stops s on s.itinerary_id = i.itinerary_id
  where i.user_id = $1
  group by i.itinerary_id
  order by i.updated_at desc`;

const PLAN_SQL = `
  select itinerary_id, name, avoid_stairs, updated_at
  from itineraries
  where itinerary_id = $1 and user_id = $2`;

// A room stop has the same shape as GET /api/rooms, plus arrive_by, so the client can put it
// straight into its stop list. A pin stop has no room, so the room columns are left-joined
// and come back null, and lng and lat are the pin's spot. to_char sends "09:00", not
// Postgres's "09:00:00".
const STOPS_SQL = `
  select r.room_id, b.code as building, r.room_number, f.level,
         ST_X(coalesce(n.geom, s.pin)) as lng, ST_Y(coalesce(n.geom, s.pin)) as lat,
         to_char(s.arrive_by, 'HH24:MI') as arrive_by
  from itinerary_stops s
  join itineraries i    on i.itinerary_id = s.itinerary_id
  left join rooms r     on r.room_id = s.room_id
  left join buildings b on b.building_id = r.building_id
  left join floors f    on f.floor_id = r.floor_id
  left join nodes n     on n.node_id = r.node_id
  where s.itinerary_id = $1 and i.user_id = $2
  order by s.stop_order`;

// A pin stop is { lng, lat, arrive_by }: the stop with no room_id (spec §7).
const asStop = (row) => (row.room_id === null ? { lng: row.lng, lat: row.lat, arrive_by: row.arrive_by } : row);

const CREATE_SQL = `
  insert into itineraries (user_id, name, avoid_stairs) values ($1, $2, $3)
  returning itinerary_id`;

const UPDATE_SQL = `
  update itineraries set name = $3, avoid_stairs = $4, updated_at = now()
  where itinerary_id = $1 and user_id = $2`;

// itinerary_stops has no user_id, so these two join to the plan to check its owner.
const DELETE_STOPS_SQL = `
  delete from itinerary_stops s
  using itineraries i
  where s.itinerary_id = i.itinerary_id and i.itinerary_id = $1 and i.user_id = $2`;

// unnest turns the four lists into rows, side by side: (room_id, lng, lat, arrive_by), and
// `with ordinality` numbers them 1, 2, 3…, which becomes stop_order. A room's row has a null
// lng and lat, and ST_MakePoint of nulls is null, so its pin is null. A pin's row has a null
// room_id. The table's check makes sure every stop is exactly one of the two.
const INSERT_STOPS_SQL = `
  insert into itinerary_stops (itinerary_id, stop_order, room_id, pin, arrive_by)
  select i.itinerary_id, s.stop_order, s.room_id,
         ST_SetSRID(ST_MakePoint(s.lng, s.lat), 4326), s.arrive_by
  from itineraries i
  cross join unnest($3::int[], $4::float8[], $5::float8[], $6::time[])
    with ordinality as s(room_id, lng, lat, arrive_by, stop_order)
  where i.itinerary_id = $1 and i.user_id = $2`;

const DELETE_SQL = 'delete from itineraries where itinerary_id = $1 and user_id = $2';

// The first of the plan's rooms that isn't in the rooms table, for the error message.
const MISSING_ROOM_SQL = `
  select id from unnest($1::int[]) as ids(id)
  where not exists (select 1 from rooms where room_id = id)
  limit 1`;

/**
 * Runs fn(client) as one transaction: either all of it is saved, or none of it is.
 * A transaction has to stay on one connection, so this borrows one from the pool instead
 * of using db.query, which can use a different connection for each query.
 */
async function inTransaction(db, fn) {
  const client = await db.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback');  // undo everything since `begin`
    throw err;
  } finally {
    client.release();  // always hand the connection back, or the pool runs dry
  }
}

/** Saves the stops, numbered 1 to n. An unknown room_id is a 400, as in /api/route. */
async function insertStops(db, client, id, userId, input) {
  try {
    await client.query(INSERT_STOPS_SQL, [id, userId, input.roomIds, input.lngs, input.lats, input.arriveBys]);
  } catch (err) {
    // 23503 is Postgres's code for a broken foreign key: here, a room that doesn't exist.
    if (err.code !== '23503' || err.constraint !== 'itinerary_stops_room_id_fkey') throw err;
    // This transaction can't run more queries after an error, so ask on another connection.
    const { rows } = await db.query(MISSING_ROOM_SQL, [input.roomIds.filter((roomId) => roomId !== null)]);
    throw new AppError(400, 'ROOM_NOT_FOUND', rows.length ? `No room with ID ${rows[0].id}` : 'A stop\'s room no longer exists.');
  }
}

/** One plan and its stops, or a 404. */
async function loadPlan(db, id, userId) {
  const { rows } = await db.query(PLAN_SQL, [id, userId]);
  if (!rows.length) throw notFound();
  const { rows: stops } = await db.query(STOPS_SQL, [id, userId]);
  return { ...rows[0], stops: stops.map(asStop) };
}

export function itinerariesRouter({ db }) {
  const router = express.Router();

  // Runs before any route with :id in its path, so they all get the same 404 for a bad ID.
  router.param('id', (req, res, next, id) => next(UUID.test(id) ? undefined : notFound()));

  // GET /api/itineraries: [{ itinerary_id, name, avoid_stairs, updated_at, stop_count }]
  router.get('/', async (req, res) => {
    const { rows } = await db.query(LIST_SQL, [req.user.user_id]);
    res.json(rows);
  });

  // GET /api/itineraries/:id: { itinerary_id, name, avoid_stairs, updated_at, stops }
  router.get('/:id', async (req, res) => {
    res.json(await loadPlan(db, req.params.id, req.user.user_id));
  });

  // POST /api/itineraries: create a plan. 201 with the saved plan.
  router.post('/', async (req, res) => {
    const input = validateItinerary(req.body);
    const userId = req.user.user_id;
    const id = await inTransaction(db, async (client) => {
      const { rows } = await client.query(CREATE_SQL, [userId, input.name, input.avoidStairs]);
      await insertStops(db, client, rows[0].itinerary_id, userId, input);
      return rows[0].itinerary_id;
    });
    res.status(201).json(await loadPlan(db, id, userId));
  });

  // PUT /api/itineraries/:id: replace the name, avoid_stairs and every stop. 200 with the saved plan.
  // Deleting the old stops first means a reorder never trips the unique (itinerary_id, stop_order).
  router.put('/:id', async (req, res) => {
    const input = validateItinerary(req.body);
    const { id } = req.params;
    const userId = req.user.user_id;
    await inTransaction(db, async (client) => {
      const { rowCount } = await client.query(UPDATE_SQL, [id, userId, input.name, input.avoidStairs]);
      if (!rowCount) throw notFound();  // not theirs, or already deleted
      await client.query(DELETE_STOPS_SQL, [id, userId]);
      await insertStops(db, client, id, userId, input);  // if this fails, the old stops come back
    });
    res.json(await loadPlan(db, id, userId));
  });

  // DELETE /api/itineraries/:id: 204 with no body. Its stops go too (on delete cascade).
  router.delete('/:id', async (req, res) => {
    const { rowCount } = await db.query(DELETE_SQL, [req.params.id, req.user.user_id]);
    if (!rowCount) throw notFound();
    res.status(204).end();
  });

  return router;
}
