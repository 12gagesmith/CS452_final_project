# Campus Room Router: Spec

A web app for BYU students. Type a classroom like `JKB 3106` to see it on a campus map, or add several to get a walking route through all of them, indoors and outdoors. Logged-in users can save their plans.

This spec is the source of truth for the design. The [README](README.md) has the project description and diagrams.

---

## 1. Scope

**In scope**
- **Find a room** by building code and number (`JKB 3106`): show it on the map and switch to its floor.
- **Plan a route** through 2–10 rooms in order, using hallways, stairs, elevators and outdoor walkways.
- **Avoid stairs:** route using elevators and ramps only.
- **Building hours:** never route through a building that is closed at the trip's day and time. This defaults to now, and the user can pick another day and time to plan ahead.
- **Save plans** (login required): save, load, edit and delete itineraries such as "Monday/Wednesday".
- **Directions:** the route line, a floor switcher, and short text steps ("Take the stairs to floor 3").

**Out of scope:**
- Category search (restrooms, study spaces).
- Outdoor areas as stops. Outdoor walkways stay in the routing graph.
- GPS "you are here." GPS is unreliable indoors.
- Turn-by-turn navigation.
- A native app. The site is phone-friendly instead.
- In-app map editing. Map data loads through migrations and seed scripts.

**Stretch:**
- A self-hosted PMTiles base map ([§9](#9-base-map)).
- Visiting the stops in the best order. Brute force is fine for 8 or fewer stops.

**Known limitations**
- **One door per room.** Big lecture halls use their main door. A `room_doors` table could fix this later.
- **Weekly hours only.** No holidays, breaks or finals-week hours.
- **Hours are checked at the trip's start time**, not at each leg's `arrive_by`. Checking per leg is a stretch goal.
- **Outdoor steps are avoided only if OpenStreetMap tags them** `highway=steps`.

**Targets**
- A 10-stop route comes back in under 1 s, and a room lookup in under 200 ms.
- Works on a 375 px phone screen and on desktop, in current Chrome, Safari and Firefox.
- Directions are also shown as text, for screen readers.

---

## 2. User flows

1. **Look up a room:** type `JKB 3106`. The map zooms to the JKB, switches to floor 3 and marks the room's door.
2. **Plan a day:** add `JKB 3106`, `TMCB 1170` and `MARB 130`. The map draws the route and lists the steps. Each floor shows its own part of the route plus the outdoor parts.
3. **Avoid stairs:** turn on the toggle, and the route is recalculated without stairs.
4. **Plan ahead:** pick a day and time (the default is now). On a Sunday, every building is closed.
5. **Save and reopen:** sign in with an emailed magic link, name the plan and save it. When the plan is reopened, the day is today (or Monday, if today is Sunday). The time is the first stop's `arrive_by`, or now if it has none.

Searching and routing don't need a login. Only saving does.

---

## 3. Architecture

![System design diagram](campus_map_design_diagram.png)

| # | From → To | What |
|---|-----------|------|
| 1 | React → Express | Loads the app; `/api` calls for room search, routes and plans |
| 2 | React → OpenFreeMap | Base map tiles |
| 3 | supabase-js → Supabase Auth | Magic-link login, which returns an access token |
| 4 | Express → Supabase Auth | Checks the token and gets the user's ID |
| 5 | Express → Postgres | SQL through Supabase's pooler: lookups, pgRouting, itineraries |
| 6 | Data prep → Postgres | Migrations and seed map data |

- **The browser never connects to Postgres.** It talks to Supabase only to log in. All data goes through Express.
- **Express enforces every access rule.** It trusts only tokens it has checked, and adds the user's ID to every itinerary query.
- **Routes are never stored.** They're recalculated from the stops each time, so editing the map never leaves an outdated path in a saved plan.

---

## 4. Tech stack

| Layer | Choice | Notes |
|-------|--------|-------|
| Frontend | React + Vite | `fetch`, `useState` and one context for the logged-in user. No Redux. |
| Map | MapLibre GL JS via `react-map-gl/maplibre` | Free, no API key. Coordinates are `[lng, lat]`. |
| Base map | OpenFreeMap `liberty` style | Free, no API key. See [§9](#9-base-map). |
| Login (browser) | `@supabase/supabase-js` | Used for login only. |
| Backend | Node + Express | Serves the React build and `/api`. |
| Database access | `pg`, raw parameterized SQL | No ORM: PostGIS and pgRouting calls are awkward in ORMs. |
| Database | Supabase Postgres + PostGIS + pgRouting | Both extensions go in Supabase's `extensions` schema ([§5](#first-migration)). |
| Auth | Supabase Auth, email magic link | No passwords stored anywhere. |
| Hosting | Render, one service | Free tier for development; Starter (~$7/mo) for the demo month. |
| Testing | Vitest + Supertest | Supertest calls Express without starting a server. |
| Map data tools | QGIS, OpenStreetMap (Overpass), Supabase CLI | Used offline to build and load the walking graph. |

---

## 5. Data model

![ERD](campus_map_erd.png)

| Table | Purpose |
|-------|---------|
| `buildings` | One row per building. `code` (`JKB`) is what users type. `footprint` is the outline drawn on the map. |
| `building_hours` | Open and close times for each building on each day of the week. No row means closed that day. |
| `floors` | One row per floor. `level` is the floor number (3 for `JKB 3106`). `plan` is the floor drawing shown when that floor is selected. |
| `nodes` | Points in the walking graph: hallway junctions, doors, entrances, stairs, elevators, the ends of ramps between floors, sidewalk junctions. A NULL `floor_id` means outdoors. |
| `edges` | Walkable segments between nodes, with the column names pgRouting expects. `accessible = false` marks stairs and steps. |
| `rooms` | Links `JKB` + `3106` to a floor and to the room's door node, where routes start and end. |
| `users` | One row per account, linked to Supabase Auth. No password column. `role` is `user` or `editor`. |
| `itineraries` | A saved plan owned by one user, with one `avoid_stairs` setting for the whole plan. |
| `itinerary_stops` | The plan's rooms in `stop_order`, each with an optional `arrive_by` (class time). |

### First migration

All geometry is longitude/latitude, **SRID 4326**, which is what MapLibre uses. The migration is `supabase/migrations/20261202224402_init_schema.sql`, which also creates `routable_edges` ([§6](#6-routing)).

```sql
create extension if not exists postgis   with schema extensions;
create extension if not exists pgrouting with schema extensions;

create table buildings (
  building_id  serial primary key,
  code         text not null unique,                 -- 'JKB'
  name         text not null,                        -- 'Jesse Knight Building'
  footprint    extensions.geometry(MultiPolygon, 4326)
);

create table building_hours (
  building_id  int not null references buildings on delete cascade,
  day_of_week  smallint not null check (day_of_week between 0 and 6),  -- 0 = Sunday
  open_time    time not null,
  close_time   time not null check (close_time > open_time),
  primary key (building_id, day_of_week)
);

create table floors (
  floor_id     serial primary key,
  building_id  int not null references buildings on delete cascade,
  level        smallint not null,
  plan         extensions.geometry(Geometry, 4326),
  unique (building_id, level),
  unique (floor_id, building_id)      -- target for the composite FK in rooms
);

create table nodes (
  node_id    serial primary key,
  floor_id   int references floors on delete cascade,   -- null = outdoors
  node_type  text not null check (node_type in
               ('junction', 'door', 'entrance', 'stairs', 'elevator', 'outdoor')),
  geom       extensions.geometry(Point, 4326) not null
);

create table edges (
  edge_id       serial primary key,
  source        int not null references nodes (node_id) on delete cascade,
  target        int not null references nodes (node_id) on delete cascade,
  cost          float8 not null check (cost >= 0),       -- meters
  reverse_cost  float8 not null,                         -- -1 = one-way
  edge_type     text not null check (edge_type in
                  ('hallway', 'doorway', 'stairs', 'elevator', 'outdoor')),
  accessible    boolean not null default true,
  geom          extensions.geometry(LineString, 4326),
  -- vertical stair/elevator edges have no meaningful line to draw
  check (geom is not null or edge_type in ('stairs', 'elevator'))
);

create table rooms (
  room_id      serial primary key,
  building_id  int not null references buildings,
  room_number  text not null,                          -- '3106'
  floor_id     int not null,
  node_id      int not null references nodes,
  unique (building_id, room_number),
  foreign key (floor_id, building_id) references floors (floor_id, building_id)
);

create table users (
  user_id     uuid primary key default gen_random_uuid(),
  auth_id     uuid not null unique references auth.users (id) on delete cascade,
  email       text not null,
  role        text not null default 'user' check (role in ('user', 'editor')),
  created_at  timestamptz not null default now()
);

create table itineraries (
  itinerary_id  uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users on delete cascade,
  name          text not null,
  avoid_stairs  boolean not null default false,
  updated_at    timestamptz not null default now()
);

create table itinerary_stops (
  stop_id       serial primary key,
  itinerary_id  uuid not null references itineraries on delete cascade,
  stop_order    smallint not null check (stop_order >= 1),
  room_id       int not null references rooms,
  arrive_by     time,
  unique (itinerary_id, stop_order)
);

-- Block Supabase's auto-generated Data API (§8): RLS on, no policies.
alter table buildings       enable row level security;
alter table building_hours  enable row level security;
alter table floors          enable row level security;
alter table nodes           enable row level security;
alter table edges           enable row level security;
alter table rooms           enable row level security;
alter table users           enable row level security;
alter table itineraries     enable row level security;
alter table itinerary_stops enable row level security;

-- Postgres indexes primary keys and UNIQUE constraints, but not foreign keys.
create index on buildings using gist (footprint);   -- spatial: map drawing,
create index on floors    using gist (plan);        -- nearest-node lookups
create index on nodes     using gist (geom);
create index on edges     using gist (geom);
create index on edges (source);
create index on edges (target);
create index on nodes (floor_id);
create index on rooms (floor_id);
create index on rooms (node_id);           -- node → room, for "Arrive at TMCB 1170"
create index on itineraries (user_id);     -- "my plans"
create index on itinerary_stops (room_id);
```

Notes:
- **Extensions schema.** PostGIS and pgRouting go in Supabase's `extensions` schema, not `public`. Otherwise PostGIS puts its `spatial_ref_sys` table in `public`, where the Data API exposes it and Supabase's security advisor flags it.
  - The columns name the type as `extensions.geometry`, so the migration works whatever the session's search path is.
  - The `postgres` role's search path includes `extensions` on Supabase, so queries from Express can call `ST_*` and `pgr_*` functions without the prefix.
- **Constraints.** `UNIQUE (building_id, room_number)` allows only one JKB 3106. The composite foreign key on `(floor_id, building_id)` keeps a room's floor and building in agreement.
- **Saving a plan replaces all its stops.** Delete the old stops and insert the new ones in one transaction, so reordering never runs into the `stop_order` unique constraint.
- **Indexes.** These foreign keys need no extra index, because a constraint already provides one: `floors (building_id)`, `rooms (building_id)`, `itinerary_stops (itinerary_id)`, `building_hours (building_id)` and `users (auth_id)`. At this size, foreign key indexes matter more for deletes than for lookups: deleting a node has to find every edge that uses it.
- **Change from the ERD image:** `users.auth_id` is `uuid`, not `text`, so it can reference `auth.users(id)`. Deleting an account then deletes that user's plans.

### Second migration: ramps

`supabase/migrations/20261206092432_ramp_type.sql` adds `ramp` to both type lists, for a ramp that joins two floors ([§6](#6-routing)). JKB's floor 3 north wing reaches the elevator without steps only by a ramp up to floor 4. Postgres named the first migration's inline checks `<table>_<column>_check`:

```sql
alter table nodes drop constraint nodes_node_type_check,
  add constraint nodes_node_type_check check (node_type in
    ('junction', 'door', 'entrance', 'stairs', 'elevator', 'ramp', 'outdoor'));

alter table edges drop constraint edges_edge_type_check,
  add constraint edges_edge_type_check check (edge_type in
    ('hallway', 'doorway', 'stairs', 'elevator', 'ramp', 'outdoor'));
```

A ramp edge has a geometry, so the check that only stair and elevator edges may leave `geom` null stays as it is.

### Room lookup

```sql
SELECT r.room_id, r.node_id, f.level, ST_X(n.geom) AS lng, ST_Y(n.geom) AS lat
FROM rooms r
JOIN buildings b USING (building_id)
JOIN floors f    USING (floor_id)
JOIN nodes n     ON n.node_id = r.node_id
WHERE b.code = $1 AND r.room_number = $2;
```

---

## 6. Routing

**Graph rules**
- **Edge `cost` is in meters,** computed at import with `ST_Length(geom::geography)`.
- **Floor changes have fixed costs:** about 15 m per floor for stairs and about 30 m for an elevator, to allow for waiting. Tune both by testing. A ramp between floors costs its length, like a hallway.
- **Edges are two-way** (`reverse_cost = cost`). Set `reverse_cost = -1` for a one-way path.
- **Stairs and steps are `accessible = false`.** Only edges that change floors are `stairs` edges. Steps that stay on one level keep the type of where they are: outdoor steps, which OpenStreetMap tags `highway=steps`, are `outdoor` edges, and steps within a floor are `hallway` edges. That way directions never say "Take the stairs to floor null".
- **Stair, elevator and ramp edges link floors.** Points that share a `shaft` ID (`S1`, `E1`, `R1`) are linked between each pair of floors next to each other in that shaft, so no extra table is needed. Stair and elevator edges have no geometry. A `ramp` edge is accessible and is drawn as a straight line between its two ends.
- **Every building entrance connects to the outdoor walkways.**

**Edges for a trip.** This function leaves out stairs when asked, along with any edge that touches a floor of a building that is closed at the trip's day and time:

```sql
create or replace function routable_edges(avoid_stairs boolean, trip_dow smallint, trip_time time)
returns table (id int, source int, target int, cost float8, reverse_cost float8)
language sql stable
set search_path = ''
as $$
  select e.edge_id, e.source, e.target, e.cost, e.reverse_cost
  from public.edges e
  join public.nodes s on s.node_id = e.source
  join public.nodes t on t.node_id = e.target
  where (e.accessible or not avoid_stairs)
    and not exists (
      select 1 from public.floors f
      where f.floor_id in (s.floor_id, t.floor_id)
        and not exists (
          select 1 from public.building_hours h
          where h.building_id = f.building_id
            and h.day_of_week = trip_dow
            and trip_time between h.open_time and h.close_time))
$$;
```

**Fixed search path.** `set search_path = ''` and the `public.` table names stop the function from finding tables through the caller's search path. Supabase's security advisor warns about any function in `public` that doesn't fix its search path.

**Trip day and time** come from the route request (day 0 = Sunday). If the request doesn't include them, Express uses the current time at BYU, `now() AT TIME ZONE 'America/Denver'`. Don't use the server's clock or UTC, which is 6–7 hours ahead of Provo.

**Multi-stop route.** `pgr_dijkstraVia` routes through the stops' door nodes in a single call:

```sql
SELECT r.path_id, r.start_vid, r.end_vid, r.path_seq, r.node, r.edge, r.agg_cost,
       ST_AsGeoJSON(e.geom) AS geometry, e.edge_type, f.level
FROM pgr_dijkstraVia(
       format('SELECT * FROM routable_edges(%L, %L, %L)',
              $1::boolean, $2::smallint, $3::time),   -- avoid_stairs, day, time
       $4::int[]                -- door node_ids of the stops, in order
     ) r
LEFT JOIN edges  e ON e.edge_id = r.edge
LEFT JOIN nodes  n ON n.node_id = r.node
LEFT JOIN floors f ON f.floor_id = n.floor_id
ORDER BY r.seq;
```

- **User input stays parameterized.** `$1`–`$4` are query parameters, and `format(%L)` quotes them safely inside the edge query's text.
- **`pgr_dijkstraVia` is marked "proposed" in pgRouting.** Run `SELECT pgr_version();` and try it early. If it doesn't work, call `pgr_dijkstra` once for each pair of consecutive stops.
- **Failed legs are easy to miss.** By default (`strict := false`), a leg that can't be routed is silently skipped.
  - With n stops, the result should contain n − 1 `(start_vid, end_vid)` pairs. Any missing pair is a failed leg. With the `pgr_dijkstra` fallback, an empty result means the leg failed.
  - The usual causes are a closed building on the way or a stop that only stairs can reach.
  - Return each failed leg in `failed_legs` with a reason, and still draw the legs that worked.

**Directions.** Walk through the route's edges in order and add a step:
- when the edge type becomes `stairs`, `elevator` or `ramp` ("Take the stairs to floor 3", "Take the ramp to floor 4")
- at an `entrance` node ("Exit JKB", "Enter TMCB")
- at each stop ("Arrive at TMCB 1170")

---

## 7. API (Express)

All responses are JSON. Search and routing are public and rate-limited. Itinerary routes need `Authorization: Bearer <supabase access token>`.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/rooms?q=JKB%203106` | — | Look up one room. Returns `{ room_id, building, room_number, level, lng, lat }`, or 404. |
| GET | `/api/buildings/:code/floors` | — | One building's floor plans as GeoJSON, each feature tagged with `level`. |
| POST | `/api/route` | — | Body `{ room_ids: [..], avoid_stairs, day_of_week?, time? }`. Returns `{ route: FeatureCollection, legs: [...], steps: [...], failed_legs: [...] }`. |
| GET | `/api/itineraries` | ✔ | The user's saved plans. |
| POST | `/api/itineraries` | ✔ | Create `{ name, avoid_stairs, stops: [{ room_id, arrive_by }] }`. |
| GET | `/api/itineraries/:id` | ✔ | One plan and its stops. |
| PUT | `/api/itineraries/:id` | ✔ | Replace the name, `avoid_stairs` and all stops in one transaction. Sets `updated_at = now()`. |
| DELETE | `/api/itineraries/:id` | ✔ | Delete a plan. |

Rules:
- **Room input:** `^\s*([A-Za-z]{2,5})\s*-?\s*([A-Za-z]?\d{1,4}[A-Za-z]?)\s*$` accepts `JKB 3106`, `jkb3106` and `MARB 130`. Uppercase the building code before the lookup.
- **Stops:** 2–10 rooms per route or plan, and never the same room twice in a row. pgRouting finds no path from a node to itself, so a repeated stop would look like a failed leg.
- **Trip time:** `day_of_week` is 0–6 and `time` is `HH:MM`. Both are optional ([§6](#6-routing)).
- **Ownership:** every itinerary query includes `WHERE user_id = $userId`. A request for someone else's plan gets a **404, not a 403**, so the response doesn't reveal that the plan exists.
- **Route response:** each feature in `route` carries `leg`, `level` (null outdoors) and `edge_type`, so the map can filter by floor. `failed_legs` lists `{ from, to, reason }`.
- **Errors** all have the same shape: `{ "error": { "code": "ROOM_NOT_FOUND", "message": "No room JKB 9999" } }`.
  - The status is 400 for bad input, 401 for a missing or invalid token, 404 for not found, and 429 when rate limited.
  - Anything else is a 500, with no internal details in the message.
  - A route with failed legs is still a 200.

**Auth middleware**
1. Read the Bearer token.
2. Call `supabase.auth.getUser(token)` using a server-side client made with the project URL and the publishable key.
3. If the token is missing or invalid, return 401.
4. Look up the `users` row by `auth_id`, and insert it only on first login.
5. Set `req.user = { user_id, role }`.

---

## 8. Security

The browser is untrusted. Express enforces every access rule ([§3](#3-architecture)), and only Express can reach the database.

**Supabase**
- **The Data API is blocked.** Supabase exposes tables in the `public` schema through its Data API to anyone with the publishable key, running those requests as the `anon` role. The migration turns on RLS for every table and adds no policies, so that API returns nothing.
  - Some projects don't give `anon` any privileges on new tables. Then the API returns a `permission denied` error (`42501`) instead of `[]`. Both results are fine, and RLS stays on in case a grant is ever added.
  - Never grant `anon` or `authenticated` access to these tables, even when an error message suggests it.
  - You can also turn the Data API off in the project settings.
- **Express checks ownership itself.** It connects as the `postgres` role, which owns the tables, so RLS doesn't apply to it.
- **Only the publishable key reaches the browser.** The secret key and database password stay in the server's environment variables.

**Application**
- Use parameterized SQL everywhere, with `format(%L)` inside pgRouting's edge query.
- Validate the room format, stop count and flags.
- Rate-limit `/api/rooms` and `/api/route` with `express-rate-limit`.
- Set security headers with `helmet`. Render provides HTTPS.

**Privacy:** a saved plan is a student's schedule, showing where they'll be and when. Treat it as sensitive:
- use random UUIDs
- don't allow sharing
- don't log routes together with user IDs
- don't use GPS

**Physical security**
- Leave restricted areas, such as staff-only rooms, labs and mechanical rooms, off the map.
- `building_hours` keeps routes out of locked buildings.
- Ask BYU Physical Facilities whether publishing detailed floor plans is OK.

**Roles:** `editor` is reserved for future map editing. For now, map data changes only through migrations and seed scripts.

---

## 9. Base map

**OpenFreeMap for now.** It needs no sign-up or API key and has no usage limits. One person runs it on donations, so it is an outside dependency.

```jsx
import Map, { Source, Layer } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';

<Map
  initialViewState={{ longitude: -111.6493, latitude: 40.2518, zoom: 16 }}  // BYU
  style={{ width: '100%', height: '100vh' }}
  mapStyle="https://tiles.openfreemap.org/styles/liberty"
>
  <Source id="floors" type="geojson" data={floorPlans}>
    <Layer id="floor-plan" type="line" filter={['==', ['get', 'level'], level]} />
  </Source>
  {route && (
    <Source id="route" type="geojson" data={route}>
      <Layer id="route-line" type="line" paint={{ 'line-color': '#0062B8', 'line-width': 5 }} />
    </Source>
  )}
</Map>
```

**Keep "© OpenStreetMap contributors" visible.** OpenFreeMap's style already shows it. The walkway and building data also come from OpenStreetMap, and its license (ODbL) requires the credit.

**Stretch: self-hosted PMTiles on Supabase Storage.** A PMTiles file holds all of an area's map tiles in one file.
1. Install the `pmtiles` CLI ([docs](https://docs.protomaps.com/pmtiles/cli)). Choose a dated build from maps.protomaps.com/builds. Builds are kept for only about a week, so download one instead of linking to it.
2. Extract the BYU area. Run it with `--dry-run` first to check the size.
   ```bash
   pmtiles extract https://build.protomaps.com/YYYYMMDD.pmtiles byu.pmtiles --bbox=-111.68,40.23,-111.62,40.27
   ```
3. Upload the file to a public Storage bucket. Storage supports the range requests PMTiles needs; check CORS.
4. Register the `pmtiles` protocol with MapLibre and use `@protomaps/basemaps` for the style. Supabase has a [tutorial](https://supabase.com/blog/self-host-maps-storage-protomaps) for this setup.

---

## 10. Map data prep

This is the biggest time cost in the project. Map only **2–4 buildings** indoors.

1. **Outdoors.** Export walkways and building outlines from OpenStreetMap with [Overpass Turbo](https://overpass-turbo.eu) and save them as GeoJSON:
   ```
   [out:json][timeout:60];
   (
     way["highway"~"footway|path|steps|pedestrian"](40.240,-111.660,40.262,-111.638);
     way["building"](40.240,-111.660,40.262,-111.638);
   );
   out geom;
   ```
   Keep the outlines of your chosen buildings for `buildings.footprint`. Don't split the walkways in QGIS: the seed script splits lines where they share a vertex (step 4). Two paths that cross without a shared vertex stay apart, which is right for a bridge. The seed also keeps only the largest connected piece of walkways and drops the small islands that touch nothing else (34 in the 2026-12-03 export), since no route can use them.
2. **Indoors.** For each floor, place a floor-plan image on the map with QGIS's Georeferencer. Images can come from posted evacuation maps, Physical Facilities, or walking the building yourself. Then:
   - draw hallway centerlines, and a short doorway line from the hallway to each door
   - give steps within a floor their own line, typed `steps`
   - add points for doors, entrances, stairs, elevators and the ends of ramps between floors, each exactly on a line vertex. Stair, elevator and ramp points that link floors share a `shaft` ID.
   - tag each feature with its building code, level, type, and room number (for doors)
   - trace walls and rooms for `floors.plan`
   - set `level` from the building's own numbering (JKB 3106 is on level 3); basements are 0, and lower basements are negative
3. **Connect.**
   - Join each entrance to its nearest outdoor node with `ORDER BY geom <-> entrance_geom LIMIT 1`, which uses the GiST index.
   - Add stair, elevator and ramp edges between floors, by `shaft` ID.
4. **Load.** `npm run seed` in `server/` loads everything in one transaction:
   - `server/seed/buildGraph.js` turns the GeoJSON into nodes, edges and rooms. It rounds coordinates to 7 decimal places (about 1 cm) and makes a node of every vertex that ends a line, is shared by two lines in the same space (outdoors, or one floor), or has a point on it. It then splits the lines at those nodes. It has no database access, so it's unit-tested, and it stops with a list of every problem it finds, such as a point that isn't on a vertex or a room on two doors.
   - `server/scripts/seed.js` upserts buildings and floors, and replaces `building_hours` from `data/building_hours.csv`, entered by hand from BYU's published hours. It inserts the new nodes and edges beside the old ones, setting `cost` as described in [§6](#6-routing).
   - It **upserts rooms by building and room number**, pointing them at the new door nodes, so each room keeps its `room_id` and saved plans survive a reseed. Then it joins the entrances (step 3) and deletes the old nodes, whose edges go with them. If a saved plan uses a room that's no longer in the data, that delete fails and the whole seed rolls back.
5. **Check.** `npm run check-graph` runs `pgr_connectedComponents` and lists the nodes in any smaller group, such as a hallway that isn't connected to anything. It also flags entrance connectors longer than 20 m or sharing a walkway point, and lists rooms that only stairs reach. Fix problems before testing routes.
6. **Keep it reproducible.** Put the schema in Supabase CLI migrations (`supabase/migrations/`) and the seed data in the repo, so the database can be rebuilt from scratch.

---

## 11. Setup and deployment

```
final_project/
  client/      React + Vite app
  server/      Express API (serves client/dist in production)
  supabase/    migrations (Supabase CLI)
  data/        map data: GeoJSON exports from QGIS / Overpass, and building_hours.csv
```

```bash
npm create vite@latest client -- --template react
cd client && npm install react-map-gl maplibre-gl @supabase/supabase-js && npm install -D vitest && cd ..
mkdir -p server && cd server && npm install express pg @supabase/supabase-js helmet express-rate-limit && npm install -D vitest supertest
```

**Two Supabase projects,** the free plan's limit: `campus-dev` for development and `campus-demo` for the demo, so experiments never break the demo. Push the same migrations and seed data to both. Each project has its own URL, keys, connection string and Auth redirect URLs.

**Dev proxy.** Vite forwards `/api` to Express. The browser then sees one origin, just as in production, so CORS never needs setting up.
```js
// client/vite.config.js
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
```

**Production serving.** Mount the API first, then the static build, then a catch-all that returns `index.html`. This works on Express 4 and 5.
```js
app.use('/api', apiRouter);
app.use(express.static(path.join(__dirname, '../client/dist')));
app.use((req, res) => res.sendFile(path.join(__dirname, '../client/dist/index.html')));
```

**Environment variables.** Keep `.env` out of git.

| Where | Variable | Value |
|-------|----------|-------|
| server | `DATABASE_URL` | Supabase **Session pooler** connection string. The direct connection is IPv6-only; the pooler also works over IPv4. |
| server | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Used to check login tokens |
| server | `PORT` | `3000` locally; Render sets it in production |
| client | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Vite only exposes `VITE_` variables to the browser |

**Supabase Auth.** Add `http://localhost:5173` and the Render URL to the Site URL and Redirect URLs. Otherwise, magic links won't return to the app.

**Render.** Use one Web Service, with its environment variables pointing at `campus-demo`.
- The build step installs both packages and builds `client/`. The `VITE_` variables must be set at build time.
- The start step runs `node server/index.js`.

**Before the demo**
- Free Supabase projects pause after about 7 days of low activity. Check the dashboard and make sure the project is active.
- Render's free tier sleeps when idle, and the first request can take up to a minute. Use Starter for the demo month.
- Supabase's built-in email sender allows only a few emails per hour. That's fine for a demo; add your own SMTP provider if you need more.

---

## 12. Scaling and costs

Traffic is mostly reads, and the map rarely changes. Load spikes are predictable: the first week of the semester, and the 10 minutes between classes. Even all ~35k students wouldn't be hard to handle.

- **Map tiles and the frontend** are most of the data sent. OpenFreeMap already serves tiles from a CDN. The next step is to serve the React build from a CDN too.
- **Express** keeps no state between requests, so it scales by running more copies.
- **pgRouting is the first bottleneck,** because it puts routing work on the database. The fixes, in order:
  1. Cache routes by stops, `avoid_stairs` and which buildings are open.
  2. Load the graph into Express's memory and run A* there, which leaves Postgres only user data. A few thousand nodes fits easily.
  3. Upgrade the Supabase plan.
- **Connections** always go through Supabase's pooler.
- **Login checks:** `getUser` calls Supabase Auth on every logged-in request. At higher traffic, check tokens locally against the project's public signing keys (JWKS) instead.

| Scale | Monthly | What |
|-------|---------|------|
| Development | **$0** | Supabase Free (both projects, 500 MB each, pause when idle), Render Free, OpenFreeMap |
| Demo month | **~$7** | Render Starter, so the app doesn't sleep |
| Whole campus (estimate) | **~$50–150** | Supabase Pro with a larger instance, 2 or more Render instances, CDN traffic |

A domain name is optional and costs about $12/year. Avoid tile providers that charge per map load; self-hosted PMTiles avoids that cost.

---

## 13. Testing checklist

- **Room lookup:** valid, badly formatted and not-found rooms; lowercase input with no space (`jkb3106`).
- **Routes:** same floor, different floors, and different buildings (which goes outdoors).
- **Avoid stairs:** the route uses elevators. A stop that only stairs can reach shows up in `failed_legs` with a clear reason.
- **Building hours:**
  - on a Sunday, a route with no day or time given lists the closed buildings in `failed_legs` instead of returning nothing
  - the same route on Monday (`day_of_week = 1`) at `10:00` succeeds
  - a route at night doesn't pass through closed buildings
- **Failed legs:** with one building closed, the legs that don't need it are still drawn.
- **Graph:** `pgr_connectedComponents` finds one connected group in the seed data.
- **Access control (IDOR):**
  - user B requesting user A's plan gets a 404
  - a request with no token gets a 401
  - the Data API returns `[]` or a `permission denied` error, never rows
- **Itineraries:** reordering stops and saving works, and the replace-all-stops transaction rolls back cleanly on error.
- **Validation and errors:**
  - fewer than 2 stops, more than 10, or the same room twice in a row gets a 400
  - every error has the `{ error: { code, message } }` shape
  - a 500 leaks no internal details
- **Speed:** a 10-stop route comes back in under 1 s.

---

## 14. Build order

1. Create `campus-dev`. Write the first migration (schema, RLS, indexes), and confirm that `pgr_version()` and `pgr_dijkstraVia` work.
2. Seed **one** building plus the nearby walkways, and check that the graph is connected.
3. Build `/api/rooms` and `/api/route` in Express, and test them with curl.
4. React: map, room search, route drawing, floor switcher, directions.
5. Magic-link login and itinerary saving.
6. Create `campus-demo` and deploy to Render.
7. Add the remaining buildings and polish.

---

## 15. Open questions and to-dos

- [ ] **Which 2–4 buildings** to map indoors (JKB is the likely first one).
- [ ] Confirm the defaults: **Render** for hosting and **magic link** for login.
- [x] Check that `pgr_dijkstraVia` works on the Supabase project (otherwise use the per-leg `pgr_dijkstra` fallback). It works on `campus-dev` (pgRouting 3.4.1, PostGIS 3.3.7): the test route 1 → 2 → 3 returned both legs, so routing uses `pgr_dijkstraVia`.
- [ ] Find BYU's published building hours for the chosen buildings.
- [ ] Check any CS 452 requirements (database features, write-up format) that should shape the build.
- [x] Add `.env`, `node_modules/` and `dist/` to `.gitignore`.
- [ ] Update `campus_map_erd.png` to show `users.auth_id` as `uuid`.
