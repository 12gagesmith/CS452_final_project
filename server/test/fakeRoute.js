// Fake stops and pgr_dijkstraVia rows for the routing and directions tests, shaped like
// what routes/route.js gets from its queries.

export const JKB = (level) => ({ floor_id: level, level, building: 'JKB' });
export const TMCB = (level) => ({ floor_id: 10 + level, level, building: 'TMCB' });
export const OUT = { floor_id: null, level: null, building: null };

const LINE = { type: 'LineString', coordinates: [[-111.65, 40.25], [-111.6501, 40.2501]] };

/** A room whose door is node_id. */
export const stop = (room_number, node_id, place = JKB(Number(room_number[0])), extra = {}) =>
  ({ room_id: node_id, node_id, room_number, building: place.building, level: place.level, open: true, ...extra });

/**
 * One leg's rows. nodes are in walking order, each [node_id, place, node_type, edge_type],
 * where edge_type is the edge to the next node (left off the last one). Every edge costs 10.
 */
export function path(path_id, nodes) {
  const start_vid = nodes[0][0], end_vid = nodes.at(-1)[0];
  return nodes.map(([node, place, node_type, edge_type = null], k) => ({
    path_id, start_vid, end_vid, node, edge: edge_type ? 1000 + node : -1, agg_cost: k * 10,
    node_type, ...place, edge_type,
    geometry: edge_type && edge_type !== 'stairs' && edge_type !== 'elevator' ? LINE : null,
  }));
}
