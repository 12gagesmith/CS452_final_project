// Checks the graph in DATABASE_URL after a seed (BUILD_PLAN.md, 2e). Run `npm run check-graph`
// in server/. It exits with code 1 if the graph is split or an entrance looks wrongly joined.
import { pool } from '../db.js';

const LONG_CONNECTOR_METERS = 20;
const SHOW_NODES = 15;  // nodes listed per smaller group
const ALL_EDGES = 'select edge_id as id, source, target, cost, reverse_cost from edges';
const where = (lat, lon) => `at ${Number(lat).toFixed(7)}, ${Number(lon).toFixed(7)}`;
const place = (r) => (r.code ? `${r.code} level ${r.level}` : 'outdoors');

async function connectedGroups(client) {
  const { rows: groups } = await client.query(`
    select component, count(*)::int as nodes
    from pgr_connectedComponents($1)
    group by component
    order by nodes desc`, [ALL_EDGES]);
  console.log(`Connected groups: ${groups.length}${groups.length === 1 ? ` (all ${groups[0].nodes} nodes)` : ''}`);
  if (groups.length <= 1) return 0;

  // Every node outside the biggest group, with where it is, to find in QGIS.
  const { rows } = await client.query(`
    with c as (select node, component from pgr_connectedComponents($1))
    select c.component, n.node_id, n.node_type, b.code, f.level,
           ST_Y(n.geom) as lat, ST_X(n.geom) as lon
    from c
    join nodes n on n.node_id = c.node
    left join floors f on f.floor_id = n.floor_id
    left join buildings b on b.building_id = f.building_id
    where c.component <> $2
    order by c.component, b.code, f.level, n.node_type`, [ALL_EDGES, groups[0].component]);
  for (const g of groups.slice(1)) {
    const nodes = rows.filter((r) => r.component === g.component);
    console.log(`  Group of ${g.nodes} node(s), not joined to the main group of ${groups[0].nodes}:`);
    for (const r of nodes.slice(0, SHOW_NODES)) console.log(`    ${r.node_type} node ${r.node_id}, ${place(r)}, ${where(r.lat, r.lon)}`);
    if (nodes.length > SHOW_NODES) console.log(`    … and ${nodes.length - SHOW_NODES} more`);
  }
  return groups.length - 1;
}

async function entranceConnectors(client) {
  // The seed joins each entrance to its nearest outdoor node with one outdoor edge.
  const { rows } = await client.query(`
    select e.node_id as entrance, o.node_id as walkway, ed.cost, b.code, f.level,
           ST_Y(e.geom) as lat, ST_X(e.geom) as lon, ST_Y(o.geom) as wlat, ST_X(o.geom) as wlon
    from nodes e
    join floors f on f.floor_id = e.floor_id
    join buildings b on b.building_id = f.building_id
    join edges ed on e.node_id in (ed.source, ed.target)
    join nodes o on o.node_id = case when ed.source = e.node_id then ed.target else ed.source end
    where e.node_type = 'entrance' and o.floor_id is null
    order by b.code, f.level, ed.cost desc`);
  const { rows: [{ entrances }] } = await client.query(`select count(*)::int as entrances from nodes where node_type = 'entrance'`);
  console.log(`Entrance connectors: ${rows.length} for ${entrances} entrances, ${rows.length ? `longest ${Math.max(...rows.map((r) => r.cost)).toFixed(1)} m` : 'none'}`);

  let problems = 0;
  const joined = new Set(rows.map((r) => r.entrance));
  if (joined.size < entrances) {
    problems++;
    console.log(`  ${entrances - joined.size} entrance(s) aren't joined to any walkway`);
  }
  for (const r of rows.filter((r) => r.cost > LONG_CONNECTOR_METERS)) {
    problems++;
    console.log(`  Long: ${place(r)} entrance ${where(r.lat, r.lon)} joins a walkway ${r.cost.toFixed(1)} m away. Did it pick the wrong path? Draw one that ends a step outside the door.`);
  }
  const byWalkway = Map.groupBy(rows, (r) => r.walkway);
  for (const [, shared] of byWalkway) {
    if (shared.length < 2) continue;
    problems++;
    const [w] = shared;
    console.log(`  Shared: ${shared.map((r) => `${place(r)} entrance ${where(r.lat, r.lon)}`).join(' and ')} `
      + `all join the walkway point ${where(w.wlat, w.wlon)}. Stacked doors on different floors need their own paths.`);
  }
  return problems;
}

async function roomsBehindRooms(client) {
  // A route only enters rooms that are its stops (spec §6), so a room whose only way in is
  // through another room's dot can't be routed to. Take every room out of the graph: each
  // room must still have a line to the biggest group that's left.
  const { rows } = await client.query(`
    with c as (select node, component from pgr_connectedComponents($1::text
           || ' where source not in (select node_id from rooms) and target not in (select node_id from rooms)')),
         main as (select component from c group by component order by count(*) desc limit 1)
    select b.code, f.level, string_agg(r.room_number, ' ' order by r.room_number) as rooms, count(*)::int as n
    from rooms r
    join floors f on f.floor_id = r.floor_id
    join buildings b on b.building_id = r.building_id
    where not exists (
      select 1 from edges e
      join c on c.node = case when e.source = r.node_id then e.target else e.source end
      where r.node_id in (e.source, e.target) and c.component = (select component from main))
    group by b.code, f.level
    order by b.code, f.level`, [ALL_EDGES]);
  const n = rows.reduce((sum, r) => sum + r.n, 0);
  console.log(n ? `Rooms only reached through another room: ${n}. Start their doorway lines at the hallway, not at the other room's dot.`
    : 'Every room can be reached without walking through another room.');
  for (const r of rows) console.log(`  ${r.code} level ${r.level}: ${r.rooms}`);
  return n;
}

async function stepFreeRooms(client) {
  // Rooms outside the biggest group of accessible edges can only be reached by stairs or steps.
  // That can be true of a real building, so it's reported, not counted as an error.
  const { rows } = await client.query(`
    with c as (select node, component from pgr_connectedComponents($1::text || ' where accessible')),
         main as (select component from c group by component order by count(*) desc limit 1)
    select b.code, f.level, string_agg(r.room_number, ' ' order by r.room_number) as rooms, count(*)::int as n
    from rooms r
    join floors f on f.floor_id = r.floor_id
    join buildings b on b.building_id = r.building_id
    left join c on c.node = r.node_id
    where c.component is distinct from (select component from main)
    group by b.code, f.level
    order by b.code, f.level`, [ALL_EDGES]);
  const n = rows.reduce((sum, r) => sum + r.n, 0);
  console.log(n ? `Rooms only stairs or steps reach: ${n}` : 'Every room can be reached without stairs or steps.');
  for (const r of rows) console.log(`  ${r.code} level ${r.level}: ${r.rooms}`);
}

async function main() {
  const client = await pool.connect();
  try {
    await client.query('set search_path = public, extensions');  // pgRouting and PostGIS live in extensions
    const problems = (await connectedGroups(client)) + (await entranceConnectors(client)) + (await roomsBehindRooms(client));
    await stepFreeRooms(client);
    console.log(problems ? `\n${problems} problem(s). Fix them in QGIS, then reseed.` : '\nThe graph looks good.');
    if (problems) process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
