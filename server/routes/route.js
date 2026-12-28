// POST /api/route (spec §6–7, BUILD_PLAN.md Phase 3): a walking route through 2–10 stops,
// each a room or a dropped pin. Body { stops: [{ room_id } | { lng, lat }], avoid_stairs,
// day_of_week?, time? }. Returns { trip, route: FeatureCollection, legs, steps, failed_legs },
// with a 200 even if legs failed.
import express from 'express';
import { buildSteps } from '../lib/directions.js';
import { AppError } from '../lib/errors.js';
import { isTooFar, nearestNodes } from '../lib/pins.js';
import { failureReason, label, routeLines, shapeRoute } from '../lib/routing.js';
import { validateRouteRequest } from '../lib/validate.js';

// Steps 2–3: the rooms, plus the trip's day and time. A missing day or time is filled in
// with now at BYU, never the server's clock or UTC (spec §6). open says whether the
// room's building is open then, the first thing to check when a leg fails.
// The rooms are left-joined to the trip, so a route of only pins still gets one row, with
// the trip and a null room_id.
const STOPS_SQL = `
  with trip as (
    select coalesce($2::smallint, extract(dow from t)::smallint) as dow,
           coalesce($3::time, date_trunc('minute', t)::time)     as time
    from (select now() at time zone 'America/Denver' as t) as now_in_provo)
  select r.room_id, r.node_id, r.room_number, b.code as building, f.level,
         trip.dow as day_of_week, to_char(trip.time, 'HH24:MI') as time,
         exists (select 1 from building_hours h
                 where h.building_id = r.building_id and h.day_of_week = trip.dow
                   and trip.time between h.open_time and h.close_time) as open
  from trip
  left join (rooms r
             join buildings b using (building_id)
             join floors f    using (floor_id))
    on r.room_id = any($1::int[])`;

// The edge query pgRouting runs, built by format(): routable_edges, minus every edge that
// touches a room that isn't a stop. A room with a door on each of two hallways joins them at
// its dot, so without this a route could cut through the middle of a class.
// Its arguments are avoid_stairs, day, time and the stops' node_ids.
const EDGES = `
  with other_rooms as (select node_id from rooms where node_id <> all(%4$L::int[]))
  select e.* from routable_edges(%1$L, %2$L, %3$L) e
  where e.source not in (select node_id from other_rooms)
    and e.target not in (select node_id from other_rooms)`;

// Step 4: spec §6's routing query. pgRouting's IDs are bigints, which pg returns as strings,
// so they're cast to int to compare with node_ids. Each row is one node on the path, with
// the edge from it to the next row's node. An edge's line is reversed when the path walks
// it backwards, so every line in the route points the way the student walks.
const ROUTE_SQL = `
  select r.path_id::int, r.start_vid::int, r.end_vid::int, r.node::int, r.edge::int, r.agg_cost,
         n.node_type, n.floor_id, f.level, b.code as building, e.edge_type,
         ST_AsGeoJSON(case when e.source = r.node then e.geom else ST_Reverse(e.geom) end, 7)::json as geometry
  from pgr_dijkstraVia(
         format('${EDGES}', $1::boolean, $2::smallint, $3::time, $4::int[]),
         $4::int[]) r
  join nodes n          on n.node_id = r.node
  left join floors f    on f.floor_id = n.floor_id
  left join buildings b on b.building_id = f.building_id
  left join edges e     on e.edge_id = r.edge
  order by r.seq`;

// Step 6: does a failed leg route when stairs are allowed? Only asked for failed legs.
const ROUTES_WITH_STAIRS_SQL = `
  select exists (
    select 1 from pgr_dijkstra(
      format('${EDGES}', false, $1::smallint, $2::time, $3::int[]),
      $4::bigint, $5::bigint)) as found`;

export function routeRouter({ db }) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    // 1. Validate.
    const input = validateRouteRequest(req.body);

    // 2–3. Look up the rooms and the trip's day and time.
    const roomIds = input.stops.filter((s) => s.roomId !== undefined).map((s) => s.roomId);
    const { rows: found } = await db.query(STOPS_SQL, [roomIds, input.dayOfWeek, input.time]);
    const byId = new Map(found.filter((r) => r.room_id !== null).map((r) => [r.room_id, r]));
    const missing = roomIds.find((id) => !byId.has(id));
    if (missing !== undefined) throw new AppError(400, 'ROOM_NOT_FOUND', `No room with ID ${missing}`);
    const trip = { day_of_week: found[0].day_of_week, time: found[0].time, avoid_stairs: input.avoidStairs };

    // The pins' nearest outdoor nodes, found again here so the server never trusts a node
    // from the client. Each pin becomes a stop like a room's: a name, and the node routes
    // start and end at. Pins are outdoors, so they have no floor and are never closed.
    const pins = input.stops.filter((s) => s.roomId === undefined);
    const nodes = await nearestNodes(db, pins);
    const pinStops = pins.map((_, k) => ({ name: `Pin ${k + 1}`, node_id: nodes[k].node_id, level: null, building: null, open: true }));
    const far = pinStops.find((_, k) => isTooFar(nodes[k]));
    if (far) throw new AppError(400, 'PIN_TOO_FAR', `${far.name} is too far from a campus path. Move it closer to one.`);

    // Every stop, in the request's order. Pins are named by their order among the pins.
    let pinCount = 0;
    const stops = input.stops.map((s) => (s.roomId === undefined ? pinStops[pinCount++] : byId.get(s.roomId)));

    // 4–5. Route through every stop's node (a room's door, a pin's nearest node) in one
    //      call, then shape the result.
    const stopNodes = stops.map((s) => s.node_id);
    const { rows } = await db.query(ROUTE_SQL, [trip.avoid_stairs, trip.day_of_week, trip.time, stopNodes]);
    const { matched, legs, failedLegs } = shapeRoute(stops, rows);

    // 6. A reason for each failed leg. Usually there are none, so this costs nothing.
    const failed_legs = [];
    for (const leg of failedLegs) {
      const routesWithStairs = trip.avoid_stairs && leg.from.open && leg.to.open
        && (await db.query(ROUTES_WITH_STAIRS_SQL, [trip.day_of_week, trip.time, stopNodes, leg.from.node_id, leg.to.node_id])).rows[0].found;
      failed_legs.push({ leg: leg.leg, from: label(leg.from), to: label(leg.to), ...failureReason(leg, { routesWithStairs }) });
    }

    // 7. Directions, the lines to draw, each tagged with its step, and the response.
    const { steps, stepOf } = buildSteps(matched);
    res.json({ trip, route: routeLines(matched, stepOf), legs, steps, failed_legs });
  });

  return router;
}
