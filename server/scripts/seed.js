// Loads the map data from data/ into DATABASE_URL in one transaction (BUILD_PLAN.md, 2d).
// Run `npm run seed` in server/. It's safe to re-run after every edit in QGIS:
// rooms are upserted, so their room_ids (and the saved plans that use them) survive.
import { readFileSync } from 'node:fs';
import { buildGraph, isNearBYU, MapDataError } from '../seed/buildGraph.js';

const DATA = new URL('../../data/', import.meta.url);
const readFeatures = (name) => JSON.parse(readFileSync(new URL(`${name}.geojson`, DATA), 'utf8')).features;
const where = ([lon, lat]) => `at ${lat.toFixed(7)}, ${lon.toFixed(7)}`;
const ENTRANCE_WARN_METERS = 20;

// Every coordinate of a Polygon or MultiPolygon, to check it's near BYU.
const polygonCoords = (g) =>
  g?.type === 'Polygon' ? g.coordinates.flat() : g?.type === 'MultiPolygon' ? g.coordinates.flat(2) : null;

function readHours(problems) {
  const [header, ...rows] = readFileSync(new URL('building_hours.csv', DATA), 'utf8').trim().split(/\r?\n/);
  if (header.trim() !== 'code,day_of_week,open,close') problems.push(`building_hours.csv: header should be code,day_of_week,open,close`);
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  return rows.filter((row) => row.trim()).map((row, i) => {
    const [code, day, open, close] = row.split(',').map((s) => s.trim());
    const dayOfWeek = Number(day);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) problems.push(`building_hours.csv line ${i + 2}: day_of_week "${day}" isn't 0–6`);
    if (!time.test(open) || !time.test(close) || close <= open) problems.push(`building_hours.csv line ${i + 2}: "${open}"–"${close}" isn't an HH:MM open time before the close time`);
    return { code, day_of_week: dayOfWeek, open_time: open, close_time: close };
  });
}

// Reads every file and checks it before connecting, so bad data never reaches the database.
function loadData() {
  const problems = [];
  const buildings = readFeatures('buildings');
  const plans = readFeatures('floor_plans');
  const hours = readHours(problems);
  let graph;
  try {
    graph = buildGraph({
      walkways: readFeatures('walkways'),
      indoorLines: readFeatures('indoor_lines'),
      indoorPoints: readFeatures('indoor_points'),
    });
  } catch (err) {
    if (!(err instanceof MapDataError)) throw err;
    problems.push(...err.problems);
  }

  const codes = new Set();
  buildings.forEach((f, i) => {
    const { code, name } = f.properties ?? {};
    if (!code || !name) problems.push(`buildings.geojson #${i} needs a code and a name`);
    const coords = polygonCoords(f.geometry);
    if (!coords) problems.push(`building ${code} isn't a polygon`);
    else if (!coords.every(isNearBYU)) problems.push(`building ${code} has coordinates that aren't longitude/latitude near BYU`);
    if (codes.has(code)) problems.push(`building ${code} is in buildings.geojson twice`);
    codes.add(code);
  });

  // A floor for every building and level that has graph nodes or room shapes.
  const floors = new Map();
  const floorFor = (code, level) => {
    const k = `${code}|${level}`;
    if (!floors.has(k)) floors.set(k, { code, level, plans: [] });
    return floors.get(k);
  };
  plans.forEach((f, i) => {
    const { building, level } = f.properties ?? {};
    const coords = polygonCoords(f.geometry);
    if (!Number.isInteger(level)) problems.push(`floor_plans.geojson #${i} (${building}) has a level that isn't a whole number`);
    else if (!coords) problems.push(`floor_plans.geojson #${i} (${building} level ${level}) isn't a polygon`);
    else if (!coords.every(isNearBYU)) problems.push(`floor_plans.geojson #${i} (${building} level ${level}) has coordinates that aren't longitude/latitude near BYU`);
    else floorFor(building, level).plans.push(f.geometry);
  });
  for (const n of graph?.nodes ?? []) if (n.building !== null) floorFor(n.building, n.level);
  for (const { code, level } of floors.values()) {
    if (!codes.has(code)) problems.push(`${code} level ${level} is mapped, but ${code} isn't in buildings.geojson`);
  }

  const skippedHours = [...new Set(hours.filter((h) => !codes.has(h.code)).map((h) => h.code))];
  if (problems.length) throw new MapDataError(problems);
  return { buildings, floors: [...floors.values()], hours: hours.filter((h) => codes.has(h.code)), skippedHours, graph };
}

async function seed(pool, { buildings, floors, hours, graph }) {
  const client = await pool.connect();
  // Each table goes in as one JSON parameter, read back with jsonb_to_recordset: a few
  // round trips instead of thousands of single inserts through the pooler.
  const q = (sql, rows) => client.query(sql, rows === undefined ? [] : [JSON.stringify(rows)]);
  try {
    await client.query('begin');
    await client.query('set local search_path = public, extensions');  // PostGIS lives in extensions

    // 1. Buildings by code, floors by (building, level), and all building hours.
    const { rows: bRows } = await q(`
      insert into buildings (code, name, footprint)
      select code, name, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(geom::text), 4326))
      from jsonb_to_recordset($1::jsonb) as b(code text, name text, geom jsonb)
      on conflict (code) do update set name = excluded.name, footprint = excluded.footprint
      returning building_id, code`,
      buildings.map((f) => ({ code: f.properties.code, name: f.properties.name, geom: f.geometry })));
    const buildingId = new Map(bRows.map((r) => [r.code, r.building_id]));

    const { rows: fRows } = await q(`
      insert into floors (building_id, level, plan)
      select f.building_id, f.level,
             (select ST_Collect(ST_SetSRID(ST_GeomFromGeoJSON(g::text), 4326)) from jsonb_array_elements(f.plans) g)
      from jsonb_to_recordset($1::jsonb) as f(building_id int, level int, plans jsonb)
      on conflict (building_id, level) do update set plan = excluded.plan
      returning floor_id, building_id, level`,
      floors.map((f) => ({ building_id: buildingId.get(f.code), level: f.level, plans: f.plans })));
    const floorId = new Map(fRows.map((r) => [`${r.building_id}|${r.level}`, r.floor_id]));
    const floorOf = (code, level) => (code === null ? null : floorId.get(`${buildingId.get(code)}|${level}`));

    await client.query('delete from building_hours');
    await q(`
      insert into building_hours (building_id, day_of_week, open_time, close_time)
      select b.building_id, h.day_of_week, h.open_time::time, h.close_time::time
      from jsonb_to_recordset($1::jsonb) as h(code text, day_of_week smallint, open_time text, close_time text)
      join buildings b on b.code = h.code`, hours);

    // 2. Remember the existing nodes, then insert the new graph beside them. The new
    //    node_ids are reserved first, so edges and rooms can point at them directly.
    await client.query('create temp table old_nodes (node_id int primary key) on commit drop');
    await client.query('insert into old_nodes select node_id from nodes');
    const { rows: ids } = await client.query(
      `select nextval(pg_get_serial_sequence('public.nodes', 'node_id'))::int as id from generate_series(1, $1::int)`,
      [graph.nodes.length]);
    const nodeId = ids.map((r) => r.id);

    await q(`
      insert into nodes (node_id, floor_id, node_type, geom)
      select node_id, floor_id, node_type, ST_SetSRID(ST_MakePoint(lon, lat), 4326)
      from jsonb_to_recordset($1::jsonb) as n(node_id int, floor_id int, node_type text, lon float8, lat float8)`,
      graph.nodes.map((n) => ({ node_id: nodeId[n.id], floor_id: floorOf(n.building, n.level), node_type: n.type, lon: n.lon, lat: n.lat })));

    // Edges with a geometry cost their length in meters; stairs and elevators have fixed costs.
    await q(`
      insert into edges (source, target, cost, reverse_cost, edge_type, accessible, geom)
      select e.source, e.target, c.cost, c.cost, e.edge_type, e.accessible, g.geom
      from jsonb_to_recordset($1::jsonb) as e(source int, target int, cost float8, edge_type text, accessible boolean, coords jsonb)
      cross join lateral (
        select case when e.coords is null then null else ST_SetSRID(ST_GeomFromGeoJSON(
          jsonb_build_object('type', 'LineString', 'coordinates', e.coords)::text), 4326) end as geom) g
      cross join lateral (select coalesce(e.cost, ST_Length(g.geom::geography)) as cost) c`,
      graph.edges.map((e) => ({
        source: nodeId[e.source], target: nodeId[e.target], cost: e.cost,
        edge_type: e.type, accessible: e.accessible, coords: e.coords,
      })));

    // 3. Rooms by (building, room number), pointing at the new door nodes. xmax = 0 means inserted.
    //    The type is updated too, so redrawing a door as a restroom keeps the room's room_id.
    const { rows: roomRows } = await q(`
      insert into rooms (building_id, room_number, floor_id, node_id, room_type)
      select building_id, room_number, floor_id, node_id, room_type
      from jsonb_to_recordset($1::jsonb) as r(building_id int, room_number text, floor_id int, node_id int, room_type text)
      on conflict (building_id, room_number) do update
        set floor_id = excluded.floor_id, node_id = excluded.node_id, room_type = excluded.room_type
      returning (xmax = 0) as inserted`,
      graph.rooms.map((r) => ({
        building_id: buildingId.get(r.building), room_number: r.roomNumber,
        floor_id: floorOf(r.building, r.level), node_id: nodeId[r.node], room_type: r.roomType,
      })));

    // 4. Join each entrance to its nearest new outdoor node (spec §10, step 3). <-> uses the GiST index.
    const { rows: connectors } = await client.query(`
      insert into edges (source, target, cost, reverse_cost, edge_type, accessible, geom)
      select e.node_id, o.node_id, ST_Length(c.geom::geography), ST_Length(c.geom::geography), 'outdoor', true, c.geom
      from nodes e
      cross join lateral (
        select o.node_id, o.geom from nodes o
        where o.floor_id is null and not exists (select 1 from old_nodes x where x.node_id = o.node_id)
        order by o.geom <-> e.geom
        limit 1) o
      cross join lateral (select ST_MakeLine(e.geom, o.geom) as geom) c
      where e.node_type = 'entrance' and not exists (select 1 from old_nodes x where x.node_id = e.node_id)
      returning source, cost`);

    // 5. Rooms still on an old node weren't in the new data. Delete them, then the old
    //    nodes; their edges go too (on delete cascade). A saved plan that uses a deleted
    //    room makes this fail, and the whole transaction rolls back on purpose.
    const { rows: removedRooms } = await client.query(`
      delete from rooms r using buildings b
      where b.building_id = r.building_id and r.node_id in (select node_id from old_nodes)
      returning b.code, r.room_number`);
    const { rowCount: removedNodes } = await client.query('delete from nodes where node_id in (select node_id from old_nodes)');

    await client.query('commit');
    return { roomRows, connectors, removedRooms, removedNodes, nodeId };
  } catch (err) {
    await client.query('rollback').catch(() => {});
    if (err.code === '23503' && /itinerary_stops/.test(err.detail ?? err.message)) {
      err.message = `A saved plan uses a room that's no longer in the map data, so nothing was changed. (${err.detail ?? err.message})`;
    }
    throw err;
  } finally {
    client.release();
  }
}

function count(items, keyOf) {
  const counts = {};
  for (const item of items) counts[keyOf(item)] = (counts[keyOf(item)] ?? 0) + 1;
  return Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ');
}

async function main() {
  const data = loadData();
  const { graph } = data;
  console.log(`Map data OK: ${graph.nodes.length} nodes, ${graph.edges.length} edges, ${graph.rooms.length} rooms, ${data.floors.length} floors.`);
  console.log(`  Kept the main walkway network; dropped ${graph.stats.droppedIslands} small islands (${graph.stats.droppedWalkways} walkway lines).`);
  if (data.skippedHours.length) console.log(`  Skipped building hours for ${data.skippedHours.join(', ')}, which aren't in buildings.geojson yet.`);

  const { pool } = await import('../db.js');  // after the checks, so bad data needs no database
  try {
    const result = await seed(pool, data);
    const byNodeId = new Map(graph.nodes.map((n) => [result.nodeId[n.id], n]));
    const inserted = result.roomRows.filter((r) => r.inserted).length;
    console.log('Seeded:');
    console.log(`  nodes: ${count(graph.nodes, (n) => n.type)}`);
    console.log(`  edges: ${count(graph.edges, (e) => e.type)}, plus ${result.connectors.length} entrance connectors`);
    console.log(`  rooms: ${count(graph.rooms, (r) => r.roomType)}`);
    console.log(`         ${inserted} new, ${result.roomRows.length - inserted} kept their room_id, ${result.removedRooms.length} removed`
      + (result.removedRooms.length ? ` (${result.removedRooms.map((r) => `${r.code} ${r.room_number}`).join(', ')})` : ''));
    console.log(`  replaced ${result.removedNodes} old nodes`);
    console.log('Entrance connectors:');
    for (const c of result.connectors) {
      const n = byNodeId.get(c.source);
      const flag = c.cost > ENTRANCE_WARN_METERS ? '  <- long: check it reaches the right walkway' : '';
      console.log(`  ${n.building} level ${n.level} entrance ${where([n.lon, n.lat])}: ${c.cost.toFixed(1)} m${flag}`);
    }
    const unlinked = graph.nodes.filter((n) => n.type === 'entrance').length - result.connectors.length;
    if (unlinked) console.log(`  ${unlinked} entrance(s) found no outdoor node to join.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof MapDataError ? `Nothing was loaded. ${err.message}` : err);
  process.exitCode = 1;
});
