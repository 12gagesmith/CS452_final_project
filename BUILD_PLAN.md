# Campus Room Router: Build Plan

Step-by-step instructions for building the app described in [SPEC.md](SPEC.md). The spec says *what* to build. This file says *in what order*, and *how to check that each piece works* before moving on. Where the two disagree, the spec wins, except for the [changes listed at the end](#changes-to-fold-into-the-spec), which go into the spec as they're implemented.

**How to use this**
- Work through the phases in order. Each one ends with something you can run and check, so a broken piece never hides under the next one.
- Tick the boxes as you go, and commit at the end of each phase. When a phase implements one of the [spec changes](#changes-to-fold-into-the-spec), update SPEC.md in that same commit.
- Log your hours in [time_log.md](time_log.md). The estimates below add up to about 32 hours. With the ~3 hours already spent, that lands inside the 30–40 hour budget.
- To hand a phase to Claude, say "Do Phase 3 of BUILD_PLAN.md."

| Phase | What works at the end | Est. hours |
|-------|-----------------------|-----------:|
| [0. Prep](#phase-0-prep) | Decisions made, tools installed, repo skeleton | 1 |
| [1. Database](#phase-1-database) | `campus-dev` has the schema, and pgRouting is confirmed | 2 |
| [2. Map data: one building](#phase-2-map-data-for-one-building) | JKB and nearby walkways loaded as one connected graph | 6 |
| [3. API](#phase-3-api) | `/api/rooms`, `/api/route` and floor plans, tested | 5 |
| [4. React UI](#phase-4-react-ui) | Map, search, route, floor switcher, directions | 7 |
| [5. Login and plans](#phase-5-login-and-saved-plans) | Magic link login and saved itineraries | 4 |
| [6. Deploy](#phase-6-deploy) | `campus-demo` and the live Render site | 2 |
| [7. More buildings and polish](#phase-7-more-buildings-and-polish) | 2–4 buildings, full test checklist passing | 5 |

---

## Phase 0: Prep

*About 1 hour.* Start the items that depend on other people first, so the answers are back by the time you need them.

- [x] **Check the CS 452 requirements** (spec §15). If the course asks for specific database features (views, triggers, transactions) or a write-up format, note them now so they can shape Phases 1 and 3.
- [x] **Pick the buildings.** JKB goes first, in Phase 2. Choose 1–3 more for Phase 7 that are close to JKB, so routes between them use the walkways you'll already have loaded. TMCB and MARB match the spec's examples.
- [x] **Look up the building hours** for those buildings and write them to `data/building_hours.csv` with the columns `code,day_of_week,open,close`. Day 0 is Sunday, and a missing row means closed that day.
- [x] **Confirm Render and magic link** (spec §15). Phases 5 and 6 assume both.
- [x] **Install the tools:** Node 22 LTS or newer, the Supabase CLI (`brew install supabase/tap/supabase`) and QGIS. `psql` is optional, because the Supabase dashboard's SQL Editor works too.
- [x] **Create the repo skeleton** (spec §11):
  ```bash
  mkdir -p server data
  printf '.DS_Store\n.env\n.env.*\n!.env.example\nnode_modules/\ndist/\n' > .gitignore
  npm create vite@latest client -- --template react
  ```
  Then run the two install commands from spec §11.
- [x] **Set up `server/package.json`:** add `"type": "module"` and `"engines": { "node": ">=22" }`, and these scripts:
  ```json
  "dev": "node --watch --env-file=.env index.js",
  "test": "vitest",
  "seed": "node --env-file=.env scripts/seed.js",
  "check-graph": "node --env-file=.env scripts/check-graph.js"
  ```
  Node reads `.env` itself, so there's no need for `dotenv`. For tests, add a Vitest setup file that calls `process.loadEnvFile()`.
- [x] **Write `server/.env.example` and `client/.env.example`** listing the variables from spec §11 with empty values. Commit those, and never the real `.env` files.

**Done when:** `npm run dev` in `client/` shows the Vite starter page, and `git status` shows no `.env` or `node_modules/`.

---

## Phase 1: Database

*About 2 hours. Spec §14, step 1.*

- [x] **Create the Supabase project `campus-dev`.** Pick a US West region, which is closest to Utah and to Render's Oregon region. Save the database password in your password manager.
- [x] **Link the CLI** from the repo root:
  ```bash
  supabase init
  supabase login
  supabase link --project-ref <campus-dev project ref>
  ```
- [x] **Write the first migration.** Run `supabase migration new init_schema`, then paste in the migration from spec §5 and the `routable_edges` function from spec §6. Replace the first line with these two, so the extensions go in Supabase's `extensions` schema:
  ```sql
  create extension if not exists postgis   with schema extensions;
  create extension if not exists pgrouting with schema extensions;
  ```
  Otherwise PostGIS puts its `spatial_ref_sys` table in `public`, where the Data API exposes it and Supabase's security advisor flags it.
- [x] **Push it:** `supabase db push`.
- [x] **Confirm that pgRouting works.** In the SQL Editor:
  ```sql
  select pgr_version();

  select * from pgr_dijkstraVia(
    'select * from (values (1, 1, 2, 1.0::float8, 1.0::float8),
                           (2, 2, 3, 1.0::float8, 1.0::float8))
       as e(id, source, target, cost, reverse_cost)',
    array[1, 2, 3]);
  ```
  You should get two paths (1 → 2 and 2 → 3). If `pgr_dijkstraVia` errors, use the `pgr_dijkstra` fallback (spec §6). Its "combinations" form routes every leg in one call. Either way, record the result in spec §15.
- [x] **Confirm that the Data API returns nothing:**
  ```bash
  curl "https://<ref>.supabase.co/rest/v1/rooms?select=*" -H "apikey: <publishable key>"
  ```
  It should print `[]` or a `permission denied for table rooms` error (code `42501`). Both mean the API can't read the table (spec §8):
  - `[]`: the `anon` role may read the table, but RLS hides every row.
  - Permission denied: the project never gave `anon` access to the table, so Postgres refuses before RLS is checked.

  Don't run the `GRANT` that the error message suggests. Any rows in the output mean the check failed.
- [x] **Fill in `server/.env`:**
  - `DATABASE_URL` is the Session pooler string, from the dashboard's **Connect** button. If your password has special characters, URL-encode them.
  - `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` come from the project's API settings.
- [x] **Update SPEC.md** with [change 1](#changes-to-fold-into-the-spec), and tick it there.

**Done when:** the migration is in `supabase/migrations/`, both SQL checks pass, and the curl prints `[]` or a permission-denied error. Commit.

---

## Phase 2: Map data for one building

*About 6 hours. Spec §10 and §14, step 2.* This is the slowest, riskiest phase. Map **only JKB** and the walkways around it, and don't draw a second building until routes work end to end in Phase 4.

### 2a. Decide the file formats first

The seed script reads these files, so every feature you draw needs these attributes:

| File | Geometry | Attributes |
|------|----------|------------|
| `data/walkways.geojson` | LineString | `highway` (from OSM; `steps` means not accessible) |
| `data/buildings.geojson` | Polygon | `code`, `name` |
| `data/indoor_lines.geojson` | LineString | `building`, `level`, `type` = `hallway`, `doorway` or `steps` |
| `data/indoor_points.geojson` | Point | `building`, `level`, `type` = `door`, `entrance`, `stairs`, `elevator` or `ramp`; `room` for doors; `shaft` for stairs, elevators and ramps |
| `data/floor_plans.geojson` | Polygon | `building`, `level` |
| `data/building_hours.csv` | none | `code,day_of_week,open,close` |

The seed script works out the graph from how features touch, so these drawing rules matter:

- **Points sit on line vertices.** In QGIS, turn on snapping (to vertex and segment) and **topological editing**. Every door, entrance, stair, elevator and ramp point must sit exactly on a vertex of a line on the same floor.
- **Lines connect only at shared vertices.** Snap a doorway's end onto the hallway; topological editing adds the matching vertex to the hallway for you. Lines that cross without a shared vertex stay unconnected. That's correct for a bridge outdoors and a mistake indoors.
- **Door points go in the middle of the room,** at the end of a straight `doorway` line that starts on the hallway in front of the room's main door. That's where routes end and where the map marks the room. For several rooms behind one door, set `room` to a list like `3106,3108` and put the point in the room the door opens into. *(Until Phase 7, door points sat at the door itself; see [change 15](#changes-to-fold-into-the-spec).)*
- **`shaft` links floors.** The stair points for one staircase share an ID on every floor, such as `S1`. Elevators work the same way, such as `E1`.
- **A ramp between floors** gets a `ramp` point at each end, sharing an ID such as `R1`, each at the end of a short hallway line on its floor. Don't use `stairs` points for it: they make the link not accessible. JKB has one, by 3100A, from floor 3 up to floor 4.
- **Entrances** are points on the indoor lines of the floor their outside door is on. JKB sits on a slope, so it has them on more than one floor. The outdoor walkways need a line that ends a step outside each one.
- **Steps within a floor** get their own short line with `type` = `steps`, split from the hallway at the top and bottom step. JKB's wings meet at different heights on floors 2 and 3. A ramp within a floor is an ordinary `hallway`.
- **One door per room.** `rooms` points each room at a single door node, so put a room number on only one door, its main one. The seed stops if a room number is on two doors.
- **A room with two doors** gets one dot and a `doorway` line from each hallway. Routes only enter rooms that are stops ([change 18](#changes-to-fold-into-the-spec)), so it doesn't become a shortcut. For the same reason, start every room's doorway line at a hallway, never at another room's dot: `check-graph` flags a room that's only reached through another one.
- **Field types:** `level` is a whole number. `building`, `type`, `room` and `shaft` are text, so `B101` and `3106,3108` survive.
- **Basements are level -1,** and the one below is -2. Skip level 0: a shaft links each floor to the next one drawn, so stairs from -1 to 1 are one flight. The app shows -1 as `B`.
- **Save every layer in EPSG:4326** (WGS 84). The seed stops if coordinates don't look like longitude and latitude near BYU, which catches a layer saved in meters.

### 2b. Outdoors

- [x] Run the Overpass query from spec §10, step 1 in [Overpass Turbo](https://overpass-turbo.eu) and choose **Export → GeoJSON**.
- [x] In QGIS, save the walkway lines as `data/walkways.geojson`, keeping only `highway`. Save the outlines of your chosen buildings as `data/buildings.geojson`, and add `code` and `name`. *(Done with a script against the Overpass API, from the 2026-12-03 data: 2,658 walkways, and outlines for JKB and TMCB. JFSB isn't one of the plain building outlines the query returns, so find it in Phase 7.)*
- [ ] Add an OpenStreetMap base layer (**XYZ Tiles → OpenStreetMap**), and check that walkways reach every JKB entrance. Draw short paths where they don't.

### 2c. Indoors (JKB)

- [ ] For each floor, place the floor image with **Layer → Georeferencer** (spec §10, step 2). Use 4 or more control points on building corners and a Polynomial 1 transformation.
- [ ] On each floor, draw the hallway centerlines, doorway lines and points, then trace the rooms as polygons into `floor_plans.geojson`. Leave restricted rooms off the map (spec §8).
- [ ] Save yourself typing: in each layer's **Properties → Attributes Form**, set default values for `building` and `level`, and change them when you move to the next floor.

### 2d. Seed script

- [x] **Write `server/seed/buildGraph.js`** as pure functions, with no database access, so it's easy to test. It turns the GeoJSON into nodes, edges and rooms:
  1. Group lines into *spaces*: outdoors, or one building's floor.
  2. Round coordinates to 7 decimal places (about 1 cm). A vertex's key is its space plus its rounded coordinates.
  3. A vertex becomes a node if it's the end of a line, is shared by 2 or more lines, or has a point on it.
  4. Split each line at its node vertices. Each piece becomes an edge of type `hallway`, `doorway` or `outdoor`, and an indoor `steps` line becomes a `hallway` edge. Pieces from `highway=steps` or `type=steps` get `accessible = false`.
  5. Points set the type of the node they sit on. Other nodes are `junction` indoors and `outdoor` outdoors. **A point that isn't on a vertex is an error:** print its building, level, type and room, and stop.
  6. For each `shaft`, sort its points by level, and add an edge between each pair of floors that are next to each other: `stairs` (cost 15, `accessible = false`) or `elevator` (cost 30; in Phase 7 this became a 50 m wait once a ride plus 5 m a floor, [change 16](#changes-to-fold-into-the-spec)), with no geometry, or `ramp`, whose geometry is a straight line between its two points, so its cost is its length like any other edge. Ramps stay `accessible`. A shaft whose points aren't all the same type is an error.
  7. Each door point produces one room per room number. Store room numbers in uppercase.
- [x] **Unit-test it** with tiny hand-made GeoJSON: two lines forming a T, a door at the end of a doorway, a staircase across two floors, a ramp across two floors (accessible, with a geometry), steps within a floor, and a point that isn't snapped (which should throw).
- [x] **Add a migration for ramps.** Run `supabase migration new ramp_type`, paste this in, and push it with `supabase db push`:
  ```sql
  alter table nodes drop constraint nodes_node_type_check,
    add constraint nodes_node_type_check check (node_type in
      ('junction', 'door', 'entrance', 'stairs', 'elevator', 'ramp', 'outdoor'));
  alter table edges drop constraint edges_edge_type_check,
    add constraint edges_edge_type_check check (edge_type in
      ('hallway', 'doorway', 'stairs', 'elevator', 'ramp', 'outdoor'));
  ```
  Postgres named the original checks `<table>_<column>_check`. If the push says one doesn't exist, look up its real name with `\d nodes` or `\d edges`.
- [x] **Write `server/scripts/seed.js`.** It loads everything into `DATABASE_URL` in **one transaction**:
  1. Upsert `buildings` by `code`, using `ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(...), 4326))` for the footprint. Upsert `floors` by `(building_id, level)`, with `plan` set to the floor's polygons combined with `ST_Collect`. Replace all `building_hours` rows.
  2. Note the IDs of the existing nodes. Then insert the new nodes and edges, with `cost = ST_Length(geom::geography)` for edges that have a geometry.
  3. Upsert `rooms` by `(building_id, room_number)`, pointing at the new door nodes.
  4. Connect each entrance to its nearest outdoor node with an `outdoor` edge (spec §10, step 3).
  5. Delete the rooms that are no longer in the data, then the old nodes. Their edges go with them through the cascade.

  Upserting keeps `room_id`s the same, so saved plans survive a reseed. If a saved plan uses a room that has been removed from the data, step 5 fails and the whole transaction rolls back, on purpose.
- [x] **Insert in bulk, not row by row.** Thousands of single inserts through the pooler take minutes. Send each table as one JSON parameter and use `jsonb_to_recordset($1::jsonb)`. Pass `JSON.stringify(rows)`, because `pg` turns a plain JS array into a Postgres array, not JSON. To know the new node IDs in advance, reserve them with `select nextval('nodes_node_id_seq') from generate_series(1, $1)` and insert them explicitly.
- [x] Run `npm run seed` in `server/`.

### 2e. Check the graph

- [x] **Write `server/scripts/check-graph.js`** (`npm run check-graph`). It runs:
  ```sql
  select component, count(*) as nodes
  from pgr_connectedComponents(
    'select edge_id as id, source, target, cost, reverse_cost from edges')
  group by component
  order by nodes desc;
  ```
  One row means the graph is connected. If there are more, print the nodes in the smaller groups with their building and level, find them in QGIS, fix them, and reseed.
- [x] Also have it flag entrance connectors longer than about 20 m, which probably attached to the wrong walkway, and entrances that attached to the same walkway point (such as two doors stacked on different floors). It also lists rooms that only stairs or steps reach, as a note rather than an error, since that can be true of a real building.
- [x] **Try routes by hand** with the spec §6 query in the SQL Editor, using the door node IDs of two JKB rooms on different floors. Run it once with `avoid_stairs = false` and once with `true`.

### 2f. Update the spec

- [x] **Update SPEC.md** with [changes 2–5](#changes-to-fold-into-the-spec), and tick them there.

**Done when:** `check-graph` finds one connected group, and a route between rooms on different floors comes back, using the elevator when stairs are avoided. Commit the data and the scripts.

---

## Phase 3: API

*About 5 hours. Spec §7 and §14, step 3.*

Suggested layout:

```
server/
  index.js              reads env vars, calls app.listen(PORT)
  app.js                createApp({ db, verifyToken }): no listen, so Supertest can use it
  db.js                 the pg Pool
  routes/               rooms.js, buildings.js, route.js, itineraries.js
  middleware/auth.js    (Phase 5)
  lib/                  parseRoom.js, validate.js, routing.js, directions.js, errors.js
  seed/  scripts/  test/
```

### App setup

- [x] **`db.js`:** `new pg.Pool({ connectionString, max: 5, ssl: { ca } })`.
  - Keep `max` small, because the free plan's pooler allows only a few session connections.
  - Supabase requires SSL. Download the CA certificate from the dashboard's database settings and pass it as `ca`. That fixes a "self-signed certificate" error.
  - Don't add `?sslmode=` to the URL; set `ssl` in code instead.
- [x] **`lib/errors.js`:** an `AppError(status, code, message)` class, and one error middleware that sends `{ error: { code, message } }`.
  - Anything that isn't an `AppError` gets logged and returns a 500 with code `INTERNAL` and a generic message.
  - Express 5 passes errors from `async` handlers to this middleware automatically, so routes don't each need `try/catch`.
- [x] **`app.js`,** in this order:
  1. `app.set('trust proxy', 1)`. Render sits behind a proxy, and without this, rate limiting sees every user as the same IP address.
  2. `helmet` with the CSP below.
  3. `express.json({ limit: '20kb' })`.
  4. The rate limiters.
  5. `/api/health`, returning `{ ok: true }` for Render's health check.
  6. The `/api` router, followed by a JSON 404 for any other `/api/...` path. Without it, unknown API paths fall through to `index.html`.
  7. The static files and the catch-all (spec §11). In ES modules, use `import.meta.dirname` instead of `__dirname`.
  8. The error middleware, last.
- [x] **Helmet's default CSP blocks MapLibre,** but only in production, because Vite serves the page in development. Add these directives:
  ```js
  helmet({
    contentSecurityPolicy: {
      directives: {
        'connect-src': ["'self'", 'https://tiles.openfreemap.org', process.env.SUPABASE_URL],
        'img-src': ["'self'", 'data:', 'blob:', 'https://tiles.openfreemap.org'],
        'worker-src': ["'self'", 'blob:'],
        'child-src': ['blob:'],
      },
    },
  })
  ```
  A blank map on the live site usually means a missing directive. The browser console names it.
- [x] **Rate limits** on `/api/rooms` and `/api/route`, using `express-rate-limit` with a `handler` that sends the standard error shape with code `RATE_LIMITED`. Start generous, such as 120 requests a minute for rooms and 60 for routes, because many students on campus Wi-Fi can share one IP address.

### Endpoints

- [x] **`GET /api/rooms`:** parse the input with the spec §7 pattern, and uppercase both the building code and the room number.
  - A bad format returns 400 `BAD_ROOM_FORMAT`.
  - An unknown room returns 404 `ROOM_NOT_FOUND`, with the message "No room JKB 9999".
- [x] **`GET /api/buildings/:code/floors`:** a FeatureCollection with one feature per floor. Each has `properties: { building, level }` and `geometry: ST_AsGeoJSON(plan)::json`.
  - An unknown building returns 404 `BUILDING_NOT_FOUND`.
  - Send `Cache-Control: public, max-age=3600`, because floor plans rarely change.
- [x] **`POST /api/route`,** in these steps:
  1. **Validate** (`lib/validate.js`). `room_ids` holds 2–10 integers with no room twice in a row, `avoid_stairs` is a boolean, `day_of_week` is 0–6, and `time` is `HH:MM`. Anything else returns 400 `BAD_REQUEST` with a specific message.
  2. **Look up the stops** in one query (`where room_id = any($1)`), getting each one's door node, building and level, and keep the request's order. A missing room returns 400 `ROOM_NOT_FOUND`.
  3. **Fill in a missing day or time** with the current time in Provo (spec §6):
     ```sql
     select extract(dow from t)::int as dow, to_char(t, 'HH24:MI') as time
     from (select now() at time zone 'America/Denver' as t) x;
     ```
  4. **Run the spec §6 routing query.** Extend it to join `nodes` for both `e.source` and `e.target`, to get both ends' floors, and `buildings` for the building code (for "Enter TMCB"). Time it against the 1 s target.
  5. **Shape the result** in `lib/routing.js`, a pure function you can unit-test with fake rows:
     - **Legs:** match each expected `(start_vid, end_vid)` pair, in order, to the rows. Don't rely on `path_id` numbering when a leg is missing. Each leg is `{ leg, from, to, distance_m, minutes }`, assuming about 80 m per minute of walking.
     - **Route features:** one LineString per edge that has a geometry, with `properties: { leg, level, edge_type }`. Set `level` only when both ends of the edge are on the same floor, and otherwise null. That way, entrance connectors are drawn with the outdoor parts.
     - **Failed legs:** the expected pairs with no rows.
     - If two stops in a row share a door (rooms in a suite), skip routing that leg and just add "Arrive at …".
  6. **Give each failed leg a reason,** checking the cheapest cause first:
     1. A stop's building is closed at that time: `BUILDING_CLOSED`, "JKB is closed at that time."
     2. `avoid_stairs` is on, and the leg routes with it off: `STAIRS_ONLY`, "TMCB 1170 can only be reached by stairs."
     3. Otherwise, `NO_PATH`: the way between them goes through a closed building, or there's a gap in the map.
  7. **Write the directions** in `lib/directions.js` (spec §6):
     - Start with "Start at JKB 3106."
     - Merge a run of stair, elevator or ramp edges of the same type into one step that names the last floor, such as "Take the elevator to floor 4" or "Take the ramp to floor 4."
     - At an entrance, say "Enter" if the previous node was outdoors, and "Exit" if the next one is.
     - Make each step `{ text, leg, level }`, so the UI can switch floors when a step is clicked.

### Tests

- [x] **Unit tests:** `parseRoom` with the spec §13 inputs, `validate`, `routing.js` and `directions.js`, all with fake rows. These need no database.
- [x] **Integration tests** with Supertest against `campus-dev`:
  - room lookups: valid, badly formatted, not found, and `jkb3106`
  - routes: same floor, different floors, and avoid stairs using the elevator
  - `day_of_week: 0`, which lists the closed buildings in `failed_legs` with a 200
  - Monday at `10:00`, which succeeds
  - a late-night time, which doesn't pass through closed buildings
  - the error shape on 400s and 404s
- [x] **Check that a 500 leaks nothing:** pass `createApp` a fake `db` whose query throws, and check that the message is generic.
- [x] **Try it with curl** (spec §14, step 3):
  ```bash
  curl "localhost:3000/api/rooms?q=jkb3106"
  ```
  ```bash
  curl -X POST localhost:3000/api/route -H 'content-type: application/json' -d '{"room_ids":[1,2],"avoid_stairs":false,"day_of_week":1,"time":"10:00"}'
  ```

### Update the spec

- [x] **Update SPEC.md** with [changes 6–11](#changes-to-fold-into-the-spec), and tick them there.

**Done when:** the tests pass, the curl returns features, legs and steps, and a Sunday route returns a 200 with `failed_legs`. Commit.

---

## Phase 4: React UI

*About 7 hours. Spec §2, §9 and §14, step 4.*

Suggested layout:

```
client/src/
  lib/api.js             fetch wrapper: JSON in and out, auth header, throws { code, message }
  App.jsx                state: stops, avoidStairs, trip ({ day, time } or null), route, level
  components/
    MapView.jsx          map, floor plans, route line, stop markers
    SearchBox.jsx        "JKB 3106" → look it up → add it as a stop
    StopList.jsx         reorder (▲ ▼), remove, optional arrive_by
    TripOptions.jsx      avoid-stairs toggle, day and time (blank = now)
    FloorSwitcher.jsx
    Directions.jsx       an <ol> of steps
```

*As built:* the pure logic went into more `lib/` files, each with Vitest tests: `stops.js` (adding, moving and removing stops, markers), `floors.js`, `route.js` (splitting by floor, bounds), `directions.js` and `trip.js`. Spec §2 ("UI") describes how it behaves.

- [x] **Add the Vite proxy** (spec §11). Run `npm run dev` in both `server/` and `client/`.
- [x] **`MapView`:** start from the spec §9 snippet. Check that the OpenStreetMap credit shows.
- [x] **`SearchBox`:** one box that always adds a stop. With one stop, the app shows that room; with two or more, it routes.
  - On success, fly to the room, switch to its level, add it to the stops, and fetch its building's floor plans.
  - On error, show the message under the box, in an `aria-live="polite"` region.
- [x] **Floor plans:** cache them by building code, and merge every stop's building into one FeatureCollection. Draw a light `fill` layer and a `line` layer, both filtered to the current level.
- [x] **Route:** whenever there are 2 or more stops, and whenever the stops, avoid-stairs or trip time change, POST `/api/route`.
  - Draw the features whose `level` is the current level or null. The simplest way is to filter `route.features` in JS with `useMemo`.
  - Optionally, draw the other floors' parts faded in a second layer.
  - Fit the map to a new route's bounds once, when it arrives.
- [x] **Stop markers:** numbered `<Marker>`s at each room's door, dimmed when they're on another floor.
- [x] **`FloorSwitcher`:** a button for each level in the floor-plan data, with the highest at the top and the current one marked with `aria-pressed`.
- [x] **`Directions`:** steps grouped by leg, with each leg's distance and minutes. Clicking a step switches to its level. Show failed legs in the list as warnings with their reason.
- [x] **`TripOptions`:** an avoid-stairs checkbox, a day `<select>` and an `<input type="time">`. Until the user changes them, they read "Now" and the request leaves both fields out.
- [x] **Layout:** on desktop, a sidebar about 360 px wide next to the map. Below 768 px, the map on top at about 55% of the screen height, with the panel scrolling below it. Check it at 375 px in the browser's device toolbar.
- [x] **Flows 1–4 in spec §2** work in the browser. Flow 2 used three JKB rooms, since TMCB and MARB come in Phase 7.
- [x] **VoiceOver** (Cmd+F5): it reads the directions in order, a leg heading as "JKB 3106 to JKB 1102, 310 ft, 1 min", and "Route ready…" when a route arrives.

**Done when:** flows 1–4 in spec §2 work in the browser, the layout works at 375 px, and VoiceOver (Cmd+F5) reads the directions in order. Commit.

---

## Phase 5: Login and saved plans

*About 4 hours. Spec §7 and §14, step 5.*

### Server

- [x] **`middleware/auth.js`,** following the 5 steps in spec §7:
  - Make the server-side Supabase client with `auth: { persistSession: false, autoRefreshToken: false }`.
  - On first login, run `insert into users (auth_id, email) values ($1, $2) on conflict (auth_id) do nothing`, then select the row. That's safe if two requests arrive at once.
  - Pass the token check into `createApp` as `verifyToken`, so tests can swap in a fake one.
- [x] **Itinerary routes.** Every query includes `and user_id = $userId`.
  - **List:** ID, name, `avoid_stairs`, `updated_at` and the number of stops.
  - **Get one:** the plan and its stops, joined to the room data so each stop has the same shape as `/api/rooms`, plus `arrive_by`.
  - **Create and replace:** check that the name is 1–100 characters, the stops follow the same rules as routes, and each `arrive_by` is `HH:MM` or null.
  - **Replace (PUT)** runs on one client from the pool: `begin`, update the itinerary where both the ID and the user match (no rows means `rollback` and 404), delete its stops, insert the new ones numbered 1 to n, `commit`, and release the client in `finally`.
  - **Delete** returns 204, or 404.
  - **An `:id` that isn't a UUID returns 404**, the same answer as someone else's plan. Otherwise Postgres rejects it and it becomes a 500.
- [x] **Privacy** (spec §8): don't log request bodies, or routes together with user IDs.

### Client

- [x] **`lib/supabase.js`** creates the client from the `VITE_` variables. An `AuthContext` calls `getSession()` on load, listens with `onAuthStateChange`, and provides `user`, `session`, `signIn(email)` and `signOut()`.
- [x] **Sign-in form:** an email box that calls `supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } })`, then says "Check your email."
- [x] **In the Supabase dashboard,** go to **Authentication → URL Configuration** and add `http://localhost:5173` (spec §11).
- [x] **`lib/api.js`** gets the current session just before each call and adds `Authorization: Bearer <access_token>`. On a 401, sign out and ask the user to sign in again.
- [x] **Plans panel,** shown only when signed in: list, open, save, "Save as new" and delete (with a confirmation). Save asks for a name, then POSTs a new plan or PUTs the one that's open.
- [x] **Opening a plan** sets the day and time as described in spec §2, flow 5.

*As built:* only the saved-plan calls carry the token, so routes stay anonymous (spec §8). The "Saved plans" section sits between the stops and the directions; signed in, each stop gets an optional "Arrive by" time, kept apart from the stops so typing one doesn't re-send the route. Opening a plan over unsaved stops asks first, and so does deleting. The pure logic is in `lib/plans.js` and `lib/auth.js`, with Vitest tests; the panel is `components/SavedPlans.jsx`, `MyPlans.jsx` and `SignIn.jsx`.

### Tests

- [x] **Create two test users** in the dashboard (**Authentication → Users → Add user**, with auto-confirm). In tests, the fake `verifyToken` maps `token-a` and `token-b` to their auth IDs. They have to be real users, because `users.auth_id` references `auth.users`.
  - *As built:* the users are `plan-test-a@example.com` and `plan-test-b@example.com`, and `test/itineraries.test.js` looks up their auth IDs by email. Before and after each run it deletes their `users` rows, which takes their plans with them, so every run also tests the first login.
- [x] **Write the spec §13 access-control and itinerary tests:**
  - user B gets a 404 for user A's plan
  - a request with no token gets a 401
  - reordering and saving works
  - a PUT with an unknown `room_id` rolls back, leaving the old stops in place

  Delete the test plans afterwards.

### Update the spec

- [x] **Update SPEC.md** with [change 12](#changes-to-fold-into-the-spec), and tick it there.

**Done when:** flow 5 works end to end with a real emailed link, and the access-control tests pass. Commit.

---

## Phase 6: Deploy

*About 2 hours. Spec §11 and §14, step 6.*

- [x] **Create `campus-demo`** in the same region as `campus-dev`. Put its values in `server/.env.demo`, which `.gitignore` already covers. Then load it:
  ```bash
  supabase db push --db-url "<campus-demo session pooler URL>"
  ```
  ```bash
  cd server && node --env-file=.env.demo scripts/seed.js && node --env-file=.env.demo scripts/check-graph.js
  ```
  Run the Data API curl from Phase 1 against `campus-demo` too. As before, `[]` or a permission-denied error passes, and any rows fail.
  - *As built:* the seed matched `campus-dev`'s map data exactly (3,877 nodes, 4,894 edges, 65 rooms, 4 floors), and all 9 tables answered the Data API with permission denied (`42501`). Run the scripts as `env -u DATABASE_URL node --env-file=.env.demo …`: `--env-file` doesn't override a variable that's already set in the shell, so a stray `DATABASE_URL` would send the seed to the wrong project.
- [x] **Add a root `package.json`,** so Render's commands stay short:
  ```json
  {
    "private": true,
    "engines": { "node": "24.x" },
    "scripts": {
      "build": "npm ci --prefix server --omit=dev && npm ci --prefix client --include=dev && npm run build --prefix client",
      "start": "node server/index.js"
    }
  }
  ```
  `--include=dev` makes sure Vite gets installed even if `NODE_ENV` is `production`.
  - *As built:* Node is pinned to `24.x`, the version used in development. `>=22` would let Render pick a newer major version that was never tested. The build was tried first in a fresh clone with `NODE_ENV=production` and the `VITE_` values in the environment, as on Render, and the built server was run against `campus-dev`.
- [x] **Create a Render Web Service** from the GitHub repo:
  - Build command: `npm run build`. Start command: `npm start`.
  - Health check path: `/api/health`. Region: Oregon.
  - Environment variables, all from `campus-demo`: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
  - Use the Free instance type for now.
  - *As built:* the service is `byu-room-router`, live at <https://byu-room-router.onrender.com>. It's connected through Render's GitHub app with Auto-Deploy on Commit, so every push to `main` goes live. Render keeps values exactly as typed, so leave out any quotes `.env.demo` has around `DATABASE_URL`.
- [x] **In `campus-demo`'s Auth URL configuration,** set the Site URL to the Render URL, and add it to the Redirect URLs.
  - *As built:* that's the only Auth setting `campus-demo` needs. Phase 5's two test users stay in `campus-dev`, where the tests run.
- [x] **Smoke-test on your phone:** look up a room, plan a route, switch floors, sign in with a magic link, save a plan and reopen it. Then load the site on a laptop and check the browser console for CSP errors.
  - *As built:* all five flows worked on a phone. The sign-in created one `users` row in `campus-demo`, and the saved plan kept its 4 stops. On a laptop the console showed no errors. The CSP header and the built JavaScript both name `campus-demo`'s URL and not `campus-dev`'s.

**Done when:** flows 1–5 work on the Render URL from a phone. Commit.

---

## Phase 7: More buildings and polish

*About 5 hours. Spec §14, step 7.*

- [ ] **Add the other buildings one at a time:** draw it, seed `campus-dev`, run `check-graph`, test a route into it, and only then start the next.
  - *So far:* JKB was redrawn first. Its room dots moved to the middle of each room ([change 15](#changes-to-fold-into-the-spec)), its stairwells were redrawn with `steps` lines inside them, and two stairwells were added between floors 3 and 4 (`S8`, `S9`). Seeded into `campus-dev`, all 65 rooms kept their `room_id`, the graph stayed one connected group, and every room can still be reached without stairs.
  - *TMCB so far:* the basement and floors 1–3 are drawn (278 rooms), with stairs `S1`–`S5` and elevator `E1`. All four were drawn by a script from the floor-plan PDFs, lined up with the georeferenced floor images. They map every room except closets, small storage rooms, stairwells and elevators: the basement has 13 rooms (3 restrooms), floor 1 has 82 (7 restrooms), floor 2 has 113 (5 restrooms) and floor 3 has 70 (5 restrooms). Restrooms are `restroom` points. Inner rooms (such as 3343A, 246A and 167B) get their own dot, with a doorway line through the outer room's door. The hallway lines, stairs, elevator and entrances in the basement and on floors 1 and 2 are the ones drawn by hand, with short stubs added where a corridor runs past the end of a hallway line. Floor 1's 1185 and 1180 open only to the outside, so they're drawn as outlines without a dot. The basement's outline now takes in its north part (1006, 1008 and 1010), also drawn without dots, and stops before 1036 and the 1038 hallway. Its 1029 and 1031 are one open space, so they share an outline with a dot each. All four redraws are seeded into `campus-dev`: every room that was there before kept its `room_id`, the graph is one connected group, and every room can be reached without stairs. `S1` stops at floor 2, because the north wing has no third floor. Floor 2's south wing overhangs the building outline by about 8 m, above the south entrance. Floor 2's room 203 has a door on two hallways, and routes cut through it, which led to [change 18](#changes-to-fold-into-the-spec).
- [x] **Tune the stair and elevator costs** (spec §6) against how long they take on foot.
  - *As built:* stairs stay at 15 m a floor (about 12 s), and the elevator became a 50 m wait once a ride plus 5 m a floor ([change 16](#changes-to-fold-into-the-spec)). At 30 m a floor, JKB 3106 → TMCB 1170 took the elevator down one floor because the stairs were a little farther away; now it takes the stairs. Lowering stairs to 5 m was tried first and also fixed that route, but counted a flight as about 4 s. With the new costs, step-free routes from floor 1 to 4 are 25 m shorter, none of the 1,004 pairs of rooms on one floor leaves its floor, and a 10-stop route takes about 85 ms. The wait is an estimate: timing a real one in JKB between classes would pin it down.
- [ ] **Run the whole spec §13 checklist,** and turn each item into an automated test where you can. Time a 10-stop route against the 1 s target.
  - [x] **The items one building can test.** Most were already tests from Phases 3 and 5. Phase 7 added three to `test/integration.test.js`: the graph is one connected group; `STAIRS_ONLY` end to end, by closing the elevators, ramps and walkways to step-free routes inside a transaction that's rolled back (every JKB room has a step-free way in, so the data has no real case); and the Data API giving the publishable key no rows from all 9 tables.
  - [x] **Time a 10-stop route.** About 140 ms (median) from a laptop against `campus-dev`, both before and after the JKB redraw, and about 100 ms on the live site.
  - [ ] **The items that need two buildings,** once TMCB is seeded: a route between buildings, and failed legs with one building closed.
- [x] **Polish:** loading states, empty states, clear error messages and keyboard focus.
  - *As built:* loading, failed-request and failed-leg states were already in place from Phases 4 and 5. Phase 7 added a hint before the first stop that lists the mapped buildings ([change 13](#changes-to-fold-into-the-spec)), the message "That room is not mapped" ([change 14](#changes-to-fold-into-the-spec)), and keyboard focus that follows a stop after ▲, ▼ or ✕, which used to drop to the top of the page. `lib/focus.js` holds the focus hook, now shared with the saved plans.
- [ ] **Before the demo** (spec §11): reseed `campus-demo`, switch Render to Starter, and check that the Supabase project isn't paused.
- [ ] **Wrap up the docs:** add local setup steps and the live link to the README, update the ERD image (`users.auth_id` as `uuid`), close the items in spec §15, and check that every [spec change](#changes-to-fold-into-the-spec) is ticked.
  - [ ] **README:** local setup steps and the live link.
  - [x] **ERD image:** `users.auth_id` is shown as `uuid`. The image is exported from `campus_map_erd.mmd`.
  - [ ] **Spec §15:** close the remaining items.
  - [ ] **Spec changes:** check that every one is ticked.
- [ ] **Stretch goals,** only once everything above is done: the best stop order (spec §1), self-hosted PMTiles (spec §9) and checking hours per leg.

---

## Changes to fold into the spec

This plan adds to or changes the spec in the places below. They're accepted, but SPEC.md should describe what's actually built, so each change goes into the spec **when it's implemented**: update the named section in the same commit as the code, then tick the box here. Each phase ends with a reminder. If a change ends up built differently than described here, write what was built into the spec.

**Phase 1**
- [x] **1. PostGIS and pgRouting go in the `extensions` schema** (§5).

**Phase 2**
- [x] **2. Line splitting moves into the seed script** (§10, step 1, which says to do it in QGIS). Splitting at shared vertices gives the same graph, can be re-run after every edit, and doesn't connect paths that only cross on a bridge.
- [x] **3. Steps that don't change floors aren't `stairs` edges.** Outdoor steps are `edge_type = 'outdoor'` and steps within a floor are `'hallway'`, both with `accessible = false`, so directions don't say "Take the stairs to floor null" (§6, §10).
- [x] **4. The seed upserts rooms by building and room number,** so saved plans survive a reseed (§10, step 4).
- [x] **5. Ramps between floors are a `ramp` node and edge type.** Two `ramp` points with the same `shaft` become an accessible `ramp` edge drawn as a straight line between them, and directions say "Take the ramp to floor 4". A migration adds `'ramp'` to the `node_type` and `edge_type` checks (§5, §6, §10).

**Phase 3**
- [x] **6. Room numbers are stored and looked up in uppercase** (§7).
- [x] **7. Helmet's CSP gets directives** for MapLibre, OpenFreeMap and Supabase (§8).
- [x] **8. `trust proxy` is set,** so rate limiting sees real IP addresses behind Render (§8).
- [x] **9. A route feature's `level` is null** when its edge changes floors or goes outdoors (§6, §7).
- [x] **10. Failed legs have reason codes:** `BUILDING_CLOSED`, `STAIRS_ONLY` and `NO_PATH` (§6).
- [x] **11. The API gains `GET /api/health`** and a JSON 404 for unknown `/api` paths (§7).

**Phase 5**
- [x] **12. A plan ID that isn't a UUID returns 404,** the same answer as someone else's plan (§7).

**Phase 7**
- [x] **13. The API gains `GET /api/buildings`,** the buildings that have rooms, for the hint shown before the first stop (§2, §7).
- [x] **14. A room that isn't found says "That room is not mapped",** whether or not its building is mapped (§2, §7).
- [x] **15. Room dots go in the middle of the room,** at the end of a doorway line from the hallway, instead of at the door, so the map marks the room itself (§2, §10).
- [x] **16. An elevator costs a 50 m wait once a ride plus 5 m a floor,** instead of 30 m a floor. Each stop gets a car node; getting in and out cost 25 m each (§5, §6, §10).
- [x] **17. A basement is level -1, not 0,** and shows as `B` on the floor switcher, "Basement" to screen readers, and "the basement" in directions (§2, §5, §6, §10).
- [x] **18. A route only enters rooms that are its stops,** so a room with two doors isn't a shortcut between hallways. The filter is in the route query, so it needs no migration, and `check-graph` flags a room that's only reached through another room (§6, §10, §13).
- [x] **19. Clicking a step bolds only that step's part of the route,** and moves the map to it, so a route that doubles back doesn't look like a fork. Each route feature gains a `step`, the index of the step that walks it (§2, §6, §7).
