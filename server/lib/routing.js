// Turns pgr_dijkstraVia's rows into the route response (BUILD_PLAN.md, Phase 3, steps 5–6).
// Pure functions with no database access, so they're unit-tested with fake rows.
//
// A stop is a room: { room_id, node_id, room_number, building, level, open }, where node_id
// is its door and open says whether its building is open at the trip's time. Or it's a
// dropped pin: { name: 'Pin 1', node_id, level: null, building: null, open: true }, where
// node_id is the outdoor node nearest the pin.
// A row is one node on the path, plus the edge from it to the next row's node:
//   { path_id, start_vid, end_vid, node, edge, agg_cost,       from pgRouting
//     node_type, floor_id, level, building,                     the node; null outdoors
//     edge_type, geometry }                                     the edge; null on a leg's last row

export const WALKING_METERS_PER_MINUTE = 80;

// "JKB 3106" for a room, and the pin's own name, "Pin 1", for a pin.
export const label = (stop) => stop.name ?? `${stop.building} ${stop.room_number}`;

// One path per leg pgRouting found, in order. Consecutive rows with the same path_id.
function pathsOf(rows) {
  const paths = [];
  for (const row of rows) {
    const last = paths.at(-1);
    if (last?.path_id === row.path_id) last.rows.push(row);
    else paths.push({ path_id: row.path_id, start_vid: row.start_vid, end_vid: row.end_vid, rows: [row] });
  }
  return paths;
}

/**
 * Pairs each leg the request asked for with the path that pgRouting found for it.
 * pgRouting silently skips a leg it can't route, so a path is matched by its start and
 * end nodes, in order, never by its path_id.
 * @returns {{ leg, from, to, rows }[]}  rows is null for a failed leg, and [] when both
 *   stops share a door (rooms in a suite): there's nothing to walk
 */
export function matchLegs(stops, rows) {
  const paths = pathsOf(rows);
  let next = 0;
  return stops.slice(1).map((to, i) => {
    const from = stops[i];
    const leg = i + 1;
    if (from.node_id === to.node_id) return { leg, from, to, rows: [] };
    const path = paths[next];
    if (path?.start_vid === from.node_id && path.end_vid === to.node_id) {
      next++;
      return { leg, from, to, rows: path.rows };
    }
    return { leg, from, to, rows: null };
  });
}

// distance_m counts a flight of stairs as 15 m, and an elevator ride as 50 m of waiting plus
// 5 m a floor (spec §6): the time they take, as walking distance. So minutes come out about right.
function summary({ leg, from, to, rows }) {
  const meters = rows.length ? rows.at(-1).agg_cost : 0;
  return {
    leg,
    from: label(from),
    to: label(to),
    distance_m: Math.round(meters),
    minutes: meters === 0 ? 0 : Math.max(1, Math.round(meters / WALKING_METERS_PER_MINUTE)),
  };
}

/**
 * The route to draw: one LineString per edge that has a line. Stair and elevator edges have none.
 * - level is set only when both ends are on the same floor, so the map shows the edge with
 *   that floor. Outdoor edges, entrance connectors and ramps between floors get null, and
 *   are drawn whichever floor is showing (BUILD_PLAN.md, change 9).
 * - step is the index of the step that walks the edge, so the map can pick out one step.
 * @param matched  from shapeRoute
 * @param stepOf  from buildSteps (directions.js)
 */
export function routeLines(matched, stepOf) {
  const features = [];
  for (const { leg, rows } of matched) {
    if (!rows) continue;  // a failed leg
    for (let k = 0; k < rows.length - 1; k++) {
      const here = rows[k], next = rows[k + 1];
      if (!here.geometry) continue;
      const level = here.floor_id !== null && here.floor_id === next.floor_id ? here.level : null;
      const properties = { leg, step: stepOf.get(here), level, edge_type: here.edge_type };
      features.push({ type: 'Feature', properties, geometry: here.geometry });
    }
  }
  return { type: 'FeatureCollection', features };
}

/**
 * @returns {{ matched, legs, failedLegs }}  matched feeds buildSteps (directions.js), then
 *   routeLines; failedLegs still need a reason from failureReason
 */
export function shapeRoute(stops, rows) {
  const matched = matchLegs(stops, rows);
  return {
    matched,
    legs: matched.filter((m) => m.rows).map(summary),
    failedLegs: matched.filter((m) => !m.rows),
  };
}

/**
 * Why a leg failed, checking the cheapest cause first (BUILD_PLAN.md, change 10).
 * @param {{ from, to }} failed  a leg from shapeRoute's failedLegs
 * @param {{ routesWithStairs: boolean }} check  true if avoid_stairs was on and the leg
 *   routes with it off. Only asked when neither stop's building is closed.
 */
export function failureReason({ from, to }, { routesWithStairs }) {
  const closed = [...new Set([from, to].filter((s) => !s.open).map((s) => s.building))];
  if (closed.length) {
    return { reason: 'BUILDING_CLOSED', message: `${closed.join(' and ')} ${closed.length === 1 ? 'is' : 'are'} closed at that time.` };
  }
  if (routesWithStairs) {
    return { reason: 'STAIRS_ONLY', message: `There's no step-free way from ${label(from)} to ${label(to)}.` };
  }
  return {
    reason: 'NO_PATH',
    message: `There's no way from ${label(from)} to ${label(to)} at that time. The way between them may go through a closed building.`,
  };
}
