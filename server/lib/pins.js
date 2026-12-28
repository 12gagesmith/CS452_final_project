// Dropped pins (spec §6): a stop at any spot on campus, not just a room. A pin joins the
// walking graph at the nearest outdoor node. One that's more than 100 m from every node is
// refused, because it's off campus or in the middle of a field.

export const MAX_PIN_DISTANCE_M = 100;

// For each pin, in order: the outdoor node (floor_id null) nearest to it, and how far away
// that is in meters. The distance is measured on the ground (geography), not in degrees,
// where a degree of longitude is only about 3/4 as long as a degree of latitude at BYU.
// lng and lat are the node's, so the map can draw the dashed line from the pin to it.
// The left join gives every pin a row, with a null node_id if there are no outdoor nodes.
const NEAREST_SQL = `
  select nearest.node_id, ST_X(nearest.geom) as lng, ST_Y(nearest.geom) as lat, nearest.distance_m
  from unnest($1::float8[], $2::float8[]) with ordinality as pin(lng, lat, i)
  left join lateral (
    select n.node_id, n.geom,
           ST_Distance(n.geom::geography, ST_SetSRID(ST_MakePoint(pin.lng, pin.lat), 4326)::geography) as distance_m
    from nodes n
    where n.floor_id is null
    order by distance_m
    limit 1) nearest on true
  order by pin.i`;

/**
 * The nearest outdoor node to each pin, in one query.
 * @param pins  [{ lng, lat }]
 * @returns {Promise<{ node_id, lng, lat, distance_m }[]>}  one per pin, in the same order
 */
export async function nearestNodes(db, pins) {
  if (!pins.length) return [];
  const { rows } = await db.query(NEAREST_SQL, [pins.map((p) => p.lng), pins.map((p) => p.lat)]);
  return rows;
}

/** Whether a pin's nearest node is too far away to use, or there isn't one. */
export const isTooFar = (node) => node.node_id === null || node.distance_m > MAX_PIN_DISTANCE_M;
