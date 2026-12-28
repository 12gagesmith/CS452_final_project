// Turns the map's GeoJSON into graph rows: nodes, edges and rooms (BUILD_PLAN.md, 2d).
// Pure functions with no database access, so the rules are easy to unit-test.
// Node IDs here are array indexes. seed.js swaps them for real node_ids.

// Fixed costs in meters of walking, at the app's 80 m a minute (spec §6).
export const STAIRS_COST = 15;        // a flight of stairs between two floors: about 12 s
export const ELEVATOR_WAIT = 50;      // waiting for the elevator and its doors, once a ride: about 38 s
export const ELEVATOR_PER_FLOOR = 5;  // riding it one floor: about 4 s

// Every coordinate must look like longitude/latitude near BYU. A layer saved in a
// projected CRS (meters) fails this, instead of quietly loading somewhere else.
export const BYU_BOUNDS = { minLon: -111.7, maxLon: -111.6, minLat: 40.2, maxLat: 40.3 };

const OUTDOORS = 'outdoors';
const LINE_TYPES = new Set(['hallway', 'doorway', 'steps']);
const POINT_TYPES = new Set(['door', 'restroom', 'entrance', 'stairs', 'elevator', 'ramp']);
// A point of one of these types is a room's door, and gives the room its room_type (spec §5).
const ROOM_POINTS = new Map([['door', 'room'], ['restroom', 'restroom']]);
const SHAFT_TYPES = new Set(['stairs', 'elevator', 'ramp']);

/** Thrown with every problem found, so one run lists everything to fix in QGIS. */
export class MapDataError extends Error {
  constructor(problems) {
    super(`${problems.length} problem(s) in the map data:\n  - ${problems.join('\n  - ')}`);
    this.name = 'MapDataError';
    this.problems = problems;
  }
}

export function isNearBYU(coord) {
  const [lon, lat] = coord ?? [];
  const b = BYU_BOUNDS;
  return Number.isFinite(lon) && Number.isFinite(lat)
    && lon >= b.minLon && lon <= b.maxLon && lat >= b.minLat && lat <= b.maxLat;
}

/** "3106, 3108a" → ['3106', '3108A']. Room numbers are stored in uppercase. */
export function parseRoomList(room) {
  return String(room ?? '').split(',').map((r) => r.trim().toUpperCase()).filter(Boolean);
}

// Latitude first, the way QGIS and map apps show a location.
const where = ([lon, lat] = []) =>
  Number.isFinite(lon) && Number.isFinite(lat) ? `at ${lat.toFixed(7)}, ${lon.toFixed(7)}` : 'with no usable coordinates';

const round7 = (n) => Number(n.toFixed(7));  // 7 decimal places is about 1 cm
const vertexKey = (space, [lon, lat]) => `${space}|${lon.toFixed(7)},${lat.toFixed(7)}`;

// A LineString or MultiLineString as a list of coordinate arrays.
function lineParts(geometry) {
  if (geometry?.type === 'LineString') return [geometry.coordinates];
  if (geometry?.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

// Rounds each vertex and drops any that round onto the vertex before it.
function cleanCoords(coords) {
  const out = [];
  for (const [lon, lat] of coords) {
    const c = [round7(lon), round7(lat)];
    const prev = out.at(-1);
    if (!prev || prev[0] !== c[0] || prev[1] !== c[1]) out.push(c);
  }
  return out;
}

// Groups lines that share vertices into pieces and keeps only the biggest piece.
// The OSM walkways have small islands that touch nothing else. No route can use them,
// and they would split the graph into several connected groups (BUILD_PLAN.md, 2e).
function keepLargestPiece(lines) {
  const parent = new Map();
  const find = (k) => {
    while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); }
    return k;
  };
  for (const line of lines) for (const k of line.keys) if (!parent.has(k)) parent.set(k, k);
  for (const line of lines) {
    for (let j = 1; j < line.keys.length; j++) {
      const a = find(line.keys[j - 1]), b = find(line.keys[j]);
      if (a !== b) parent.set(a, b);
    }
  }
  const size = new Map();
  for (const line of lines) {
    const root = find(line.keys[0]);
    size.set(root, (size.get(root) ?? 0) + 1);
  }
  const biggest = [...size.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [null, 0])[0];
  const kept = lines.filter((line) => find(line.keys[0]) === biggest);
  return { kept, pieces: size.size, droppedLines: lines.length - kept.length };
}

/**
 * @param {object} input  GeoJSON features: walkways, indoorLines, indoorPoints
 * @returns {{ nodes, edges, rooms, stats }}
 *   nodes: { id, building, level, type, lon, lat }; building and level are null outdoors
 *   edges: { source, target, type, accessible, cost, coords }; cost is null when it
 *          should be the length of coords, and coords is null for stairs and elevators
 *   rooms: { building, level, roomNumber, node, roomType }; roomType is 'room' or 'restroom'
 * @throws {MapDataError} listing every problem, if there are any
 */
export function buildGraph({ walkways = [], indoorLines = [], indoorPoints = [] }) {
  const problems = [];
  const stats = { outdoorPieces: 0, droppedIslands: 0, droppedWalkways: 0, skippedLines: 0, skippedLoops: 0 };

  // 1. Group lines into spaces: outdoors, or one building's floor.
  const outdoorLines = [];
  walkways.forEach((f, i) => {
    const parts = lineParts(f.geometry);
    if (!parts.length) problems.push(`walkway #${i} isn't a line`);
    for (const part of parts) {
      if (!part.every(isNearBYU)) {
        problems.push(`walkway #${i} has coordinates that aren't longitude/latitude near BYU, ${where(part.find((c) => !isNearBYU(c)))}`);
        continue;
      }
      const coords = cleanCoords(part);
      if (coords.length < 2) { stats.skippedLines++; continue; }
      outdoorLines.push({
        space: OUTDOORS, building: null, level: null, coords,
        edgeType: 'outdoor', accessible: f.properties?.highway !== 'steps',
      });
    }
  });

  const indoorLinesOut = [];
  indoorLines.forEach((f, i) => {
    const { building, level, type } = f.properties ?? {};
    const label = `indoor line #${i} (${building ?? '?'} level ${level ?? '?'}, ${type ?? 'no type'})`;
    if (typeof building !== 'string' || !building.trim()) return problems.push(`${label} has no building`);
    if (!Number.isInteger(level)) return problems.push(`${label} has a level that isn't a whole number`);
    if (!LINE_TYPES.has(type)) return problems.push(`${label} has type "${type}", not hallway, doorway or steps`);
    const parts = lineParts(f.geometry);
    if (!parts.length) problems.push(`${label} isn't a line`);
    for (const part of parts) {
      if (!part.every(isNearBYU)) {
        problems.push(`${label} has coordinates that aren't longitude/latitude near BYU, ${where(part.find((c) => !isNearBYU(c)))}`);
        continue;
      }
      const coords = cleanCoords(part);
      if (coords.length < 2) { stats.skippedLines++; continue; }
      // Steps within a floor are a hallway you can't take in a wheelchair (BUILD_PLAN.md, change 3).
      indoorLinesOut.push({
        space: `${building}|${level}`, building, level, coords,
        edgeType: type === 'doorway' ? 'doorway' : 'hallway', accessible: type !== 'steps',
      });
    }
  });

  // 2. A vertex's key is its space plus its rounded coordinates, so lines on different
  //    floors never join, even where they're drawn on top of each other.
  for (const line of [...outdoorLines, ...indoorLinesOut]) line.keys = line.coords.map((c) => vertexKey(line.space, c));

  const piece = keepLargestPiece(outdoorLines);
  stats.outdoorPieces = piece.pieces;
  stats.droppedIslands = Math.max(0, piece.pieces - 1);
  stats.droppedWalkways = piece.droppedLines;
  const lines = [...piece.kept, ...indoorLinesOut];

  // 3. A vertex becomes a node if it ends a line, is shared by 2 or more lines, or has a point on it.
  const uses = new Map();
  const ends = new Set();
  for (const line of lines) {
    for (const k of line.keys) uses.set(k, (uses.get(k) ?? 0) + 1);
    ends.add(line.keys[0]);
    ends.add(line.keys.at(-1));
  }

  // Points must sit exactly on a vertex of a line on their own floor.
  const pointAt = new Map();
  indoorPoints.forEach((f, i) => {
    const { building, level, type, room, shaft } = f.properties ?? {};
    const c = f.geometry?.type === 'Point' ? f.geometry.coordinates : null;
    const label = `${type ?? 'point'}${room ? ` ${room}` : ''}${shaft ? ` ${shaft}` : ''} (${building ?? '?'} level ${level ?? '?'}) ${where(c ?? [])}`;
    if (!c) return problems.push(`point #${i} isn't a Point`);
    if (!isNearBYU(c)) return problems.push(`${label}: coordinates aren't longitude/latitude near BYU`);
    if (typeof building !== 'string' || !building.trim()) return problems.push(`${label} has no building`);
    if (!Number.isInteger(level)) return problems.push(`${label} has a level that isn't a whole number`);
    if (!POINT_TYPES.has(type)) return problems.push(`${label} has type "${type}", not door, restroom, entrance, stairs, elevator or ramp`);
    if (ROOM_POINTS.has(type) && !parseRoomList(room).length) return problems.push(`${label} is a ${type} with no room number`);
    if (SHAFT_TYPES.has(type) && !(typeof shaft === 'string' && shaft.trim())) return problems.push(`${label} has no shaft ID`);

    const coord = [round7(c[0]), round7(c[1])];
    const key = vertexKey(`${building}|${level}`, coord);
    if (!uses.has(key)) return problems.push(`${label} isn't on a vertex of a line on its floor`);
    if (pointAt.has(key)) return problems.push(`${label} is on the same vertex as ${pointAt.get(key).label}`);
    // A restroom's point is its door, like any room's, so its node is a door node.
    const nodeType = ROOM_POINTS.has(type) ? 'door' : type;
    pointAt.set(key, { building, level, type, nodeType, room, shaft: shaft?.trim(), coord, key, label });
  });

  // 4–5. Split each line at its node vertices; each piece becomes an edge. Points set
  //      the type of the node they sit on; other nodes are junctions indoors.
  const nodes = [];
  const nodeIndex = new Map();
  const isNode = (k) => ends.has(k) || uses.get(k) > 1 || pointAt.has(k);
  const nodeFor = (line, j) => {
    const key = line.keys[j];
    let id = nodeIndex.get(key);
    if (id === undefined) {
      id = nodes.length;
      const [lon, lat] = line.coords[j];
      const type = pointAt.get(key)?.nodeType ?? (line.space === OUTDOORS ? 'outdoor' : 'junction');
      nodes.push({ id, building: line.building, level: line.level, type, lon, lat });
      nodeIndex.set(key, id);
    }
    return id;
  };

  const edges = [];
  for (const line of lines) {
    let start = 0;
    for (let j = 1; j < line.coords.length; j++) {
      if (j < line.coords.length - 1 && !isNode(line.keys[j])) continue;
      const source = nodeFor(line, start);
      const target = nodeFor(line, j);
      if (source === target) stats.skippedLoops++;  // a closed loop with no other node on it
      else {
        edges.push({
          source, target, type: line.edgeType, accessible: line.accessible,
          cost: null, coords: line.coords.slice(start, j + 1),
        });
      }
      start = j;
    }
  }

  // 6. Link each shaft's points on floors next to each other, in level order.
  const shafts = new Map();
  for (const p of pointAt.values()) {
    if (!SHAFT_TYPES.has(p.type)) continue;
    const k = `${p.building}|${p.shaft}`;
    if (!shafts.has(k)) shafts.set(k, []);
    shafts.get(k).push(p);
  }
  // An elevator's wait is paid once a ride, not once a floor (BUILD_PLAN.md, change 16). So
  // each of its stops gets a "car" node in the same spot: getting in and getting out cost half
  // the wait each, and the cars are linked floor to floor by the ride. Walking past the
  // elevator's door costs nothing, since the cars hang off it.
  const carFor = (p) => {
    const door = nodeIndex.get(p.key);
    const car = nodes.length;
    nodes.push({ ...nodes[door], id: car });
    edges.push({ source: door, target: car, type: 'elevator', accessible: true, cost: ELEVATOR_WAIT / 2, coords: null });
    return car;
  };
  for (const ps of shafts.values()) {
    const { building, shaft } = ps[0];
    const types = [...new Set(ps.map((p) => p.type))];
    if (types.length > 1) { problems.push(`${building} shaft ${shaft} mixes ${types.join(' and ')} points`); continue; }
    ps.sort((a, b) => a.level - b.level);
    // A shaft on one floor so far links nothing, so it gets no car either.
    const stopAt = ps[0].type === 'elevator' && ps.length > 1 ? ps.map(carFor) : ps.map((p) => nodeIndex.get(p.key));
    for (let j = 1; j < ps.length; j++) {
      const a = ps[j - 1], b = ps[j];
      if (a.level === b.level) { problems.push(`${building} shaft ${shaft} is on level ${a.level} twice: ${where(a.coord)} and ${where(b.coord)}`); continue; }
      const edge = { source: stopAt[j - 1], target: stopAt[j], type: a.type };
      if (a.type === 'stairs') Object.assign(edge, { accessible: false, cost: STAIRS_COST, coords: null });
      if (a.type === 'elevator') Object.assign(edge, { accessible: true, cost: ELEVATOR_PER_FLOOR, coords: null });
      // A ramp is walked like a hallway, so it's drawn and costed by its length (BUILD_PLAN.md, change 5).
      if (a.type === 'ramp') Object.assign(edge, { accessible: true, cost: null, coords: [a.coord, b.coord] });
      edges.push(edge);
    }
  }

  // 7. Each door or restroom point produces one room per room number. One door per room.
  const rooms = [];
  const roomDoor = new Map();
  for (const p of pointAt.values()) {
    const roomType = ROOM_POINTS.get(p.type);
    if (!roomType) continue;
    for (const roomNumber of parseRoomList(p.room)) {
      const k = `${p.building}|${roomNumber}`;
      if (roomDoor.has(k)) { problems.push(`${p.building} ${roomNumber} is on two doors: ${roomDoor.get(k)} and ${where(p.coord)}`); continue; }
      roomDoor.set(k, where(p.coord));
      rooms.push({ building: p.building, level: p.level, roomNumber, node: nodeIndex.get(p.key), roomType });
    }
  }

  if (problems.length) throw new MapDataError(problems);
  return { nodes, edges, rooms, stats };
}
