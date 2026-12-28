# Campus Room Router: Spec

A web app for BYU students. Type a classroom like `JKB 3106` to see it on a campus map, or add several to get a walking route through all of them, indoors and outdoors. A dropped pin can stand in for a room, so a route can start or stop anywhere on campus. Logged-in users can save their plans.

This spec is the source of truth for the design. The [README](README.md) has the project description and diagrams.

---

## 1. Scope

**In scope**
- **Find a room** by building code and number (`JKB 3106`): show it on the map and switch to its floor.
- **Plan a route** through 2–10 rooms in order, using hallways, stairs, elevators and outdoor walkways.
- **Drop a pin** on the map to use any spot on campus as a stop, like a room: start at your car, or end at a bus stop.
- **Avoid stairs:** route using elevators and ramps only.
- **Building hours:** never route through a building that is closed at the trip's day and time. This defaults to now, and the user can pick another day and time to plan ahead.
- **Save plans** (login required): save, load, edit and delete itineraries such as "Monday/Wednesday".
- **Directions:** the route line, a floor switcher, and short text steps ("Take the stairs to floor 3").

**Out of scope:**
- Category search (restrooms, study spaces). Restrooms are already tagged as a room type ([§5](#5-data-model)), ready for a "nearest restroom" search later.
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
- **Pins need a mouse or a finger.** There's no keyboard way to drop or move one, so keyboard and screen-reader users plan routes between rooms.
- **A pin joins the paths at the nearest outdoor node,** not the nearest point along a path, even when it's dropped inside a building. The few meters between the pin and its node are drawn dashed, and aren't counted in distances.

**Targets**
- A 10-stop route comes back in under 1 s, and a room lookup in under 200 ms.
- Works on a 375 px phone screen and on desktop, in current Chrome, Safari and Firefox.
- Directions are also shown as text, for screen readers.

---

## 2. User flows

1. **Look up a room:** type `JKB 3106`. The map zooms to the JKB, switches to floor 3 and marks the middle of the room.
2. **Plan a day:** add `JKB 3106`, `TMCB 1170` and `MARB 130`. The map draws the route and lists the steps. Each floor shows its own part of the route plus the outdoor parts.
3. **Avoid stairs:** turn on the toggle, and the route is recalculated without stairs.
4. **Plan ahead:** pick a day and time (the default is now). On a Sunday, every building is closed.
5. **Save and reopen:** sign in with an emailed magic link, name the plan and save it. When the plan is reopened, the day is today (or Monday, if today is Sunday). The time is the first stop's `arrive_by`, or now if it has none; on a weekday with no class time, "When" just reads "Now".

6. **Start from a pin:** click **Drop a pin**, tap the map by the JKB, then add `JKB 3106`. The route starts at "Pin 1", and the directions read "Start at Pin 1." … "Arrive at JKB 3106."

Searching and routing don't need a login. Only saving does.

### UI

One page: a panel (search, trip options, stops, saved plans, directions) beside the map. In `client/src/`, `App.jsx` holds the state, `components/` shows it, and `lib/` holds the pure helpers, which have Vitest tests (`npm test` in `client/`).

- **Layout.** At 768 px and wider, the panel is a 360 px sidebar left of the map. Narrower, the map is on top at 55% of the screen height and the panel scrolls below it. The panel stays first in the page, so keyboard and screen reader users start at the search box.
- **Colors.** Dark text on white. BYU royal blue `#0062B8` for the route, the markers, the Add button and the pressed floor. BYU navy `#002E5D` for pins. Red `#b3261e` for errors.
- **Adding stops.** One search box always adds a stop. A found room switches the map to its floor, and its building's floor plans load once.
  - The map flies to the room when it's the first stop or isn't added. Otherwise the new route fits the map, so there's one camera move each time.
  - The room that's already the last stop isn't added: "JKB 3106 is already the last stop." At 10 stops the box is disabled: "Up to 10 stops. Remove one to add another."
  - Messages show under the box, in an `aria-live="polite"` region. A room that isn't in the map, whether or not its building is mapped, gets "That room is not mapped".
  - Before the first stop, a hint under the box says what to do and lists the buildings that have rooms, from `GET /api/buildings`: "Type a room to find it on the map, or drop a pin. Add two or more stops for a walking route between them. Mapped so far: JKB, TMCB." The box's `aria-describedby` names the hint, so screen readers read it with the box. If the list can't be loaded, the hint leaves it out.
- **Dropping pins.** A **Drop a pin** button under the search box turns on drop mode: it reads **Cancel**, the line under it says "Tap the map where you want the pin.", and the map's cursor is a crosshair. The next click or tap on the map drops one pin at the end of the list, and drop mode ends. **Cancel** or Esc ends it without a pin. At 10 stops the button is disabled.
  - The client asks `GET /api/pins/nearest` before placing a pin. A spot more than 100 m from every outdoor node isn't placed, and the line says "That spot is too far from a campus path. Drop the pin closer to one."
  - Dropping a pin doesn't move the map or change the floor. Once there's a route, a new pin fits it like any new stop.
  - Drag a pin's marker to move it. The same check runs when it's let go, and a refused spot puts it back. A dragged pin keeps its key, so the map doesn't refit, but the route is asked for again.
  - A dashed line in the route's blue joins each pin to its node, on every floor. Where each pin joins the paths is kept by stop key, apart from the stops like the class times, so learning it doesn't re-send the route.
- **Stop list.** Each stop has ▲, ▼ and ✕ buttons, named like "Move stop 2, JKB 1102 up". If a move or removal leaves one room twice in a row, the list warns in the server's words ("Stop 3 is the same room as stop 2. Remove one of them.") and no route is requested. Two pins in a row are fine: they're two spots.
  - Pins are named by their order among the pins: the highest in the list is "Pin 1", the next "Pin 2". Moving a pin above another swaps their names. The server names them the same way, so the directions match the list.
  - Keyboard focus follows the stop. After ▲ or ▼ it stays on the same arrow of the moved stop, or moves to the other arrow once that one is disabled at the top or bottom. After ✕ it goes to the ✕ of the stop that took its place, the one above if it was last, or the search box when none are left. Without this, the button pressed moves or disappears and focus drops to the top of the page.
  - When signed in, each stop has an optional "Arrive by" time under it: its class time, saved as `arrive_by`. Screen readers hear it as "Arrive by, stop 1, JKB 3106".
  - The times are kept apart from the stops, keyed by each stop's key, so typing one doesn't change the stops or re-send the route.
- **Saved plans.** A section between the stops and the directions.
  - Signed out, a "Sign in to save plans" button opens an email box, and Supabase emails a magic link back to this page. A link that expired or was already used comes back with the reason in the address, which the section shows: "That sign-in link has expired or was already used. Send yourself a new one."
  - Signed in, it shows "Signed in as …" with **Sign out**, which signs out this device only.
  - A "Plan name" box, with **Save** and, once a plan is open, **Save as new**. Save updates the open plan, or creates one if none is open. It needs 2 stops and no room twice in a row, and the line under it says "Not saved yet", "Unsaved changes" or "All changes saved".
  - "Your plans" lists the plans, most recently saved first, each with **Open** and **Delete**. Deleting, and opening over stops that aren't saved, first ask in the row ("Replace your 2 unsaved stops with "Monday classes"?"), with focus on **Cancel**.
  - Opening a plan sets the stops, avoid-stairs and trip time (flow 5) and shows the first room's floor (a plan of only pins leaves the floor as it is); the new route fits the map when it arrives. Saved pins come back where they were, and the client asks where each joins the paths, for its dashed line.
  - If the API answers 401, the browser signs out, and the section says "Your sign-in has expired. Sign in again."
- **Routing.** With 2 or more stops, a route is requested whenever the room IDs, avoid-stairs or the trip time change.
  - While it loads, the old route stays drawn and the panel says "Finding a route…". A newer request cancels the older one, so a slow answer never replaces a newer route.
  - The map fits a route when it arrives, but only when the stops changed, not for avoid-stairs or a new time.
  - A failed request clears the route and shows the error with a **Try again** button, which resends it.
  - When a route arrives, screen readers hear "Route ready: 560 ft, 2 min.", "Route ready, but 1 leg couldn't be routed." or "No route: every leg failed. See the directions." This text is hidden from sight, since the route itself shows.
- **Floors.** A floor switcher floats in the map's top-right corner: a button for each level in the loaded floor plans, highest at the top, with the shown floor marked `aria-pressed`. The floor stays put when a route arrives.
  - A basement's button says `B` (and `B2` for the one below), and screen readers hear "Basement" ("Basement 2").
  - The route on the shown floor and outdoors (`level` null) is drawn solid. Other floors' parts are drawn faded. While a step of the directions is picked, only that step's part is solid.
  - Stop markers carry the list's numbers ("1, 3" for a room visited twice) and are dimmed on other floors.
  - A pin's marker is a navy teardrop with its stop number, its point on the spot. Every pin has its own marker, even two on one spot, since each can be dragged. It's never dimmed: a pin is outdoors.
- **Directions.** First "Planned for Monday at 9:41 AM, avoiding stairs", from the answer's `trip`, so the server's "now" shows. Then a total, and a heading for each leg with its distance and minutes, over an `<ol>` of its steps.
  - Distances are in feet, to the nearest 10. They count stairs and elevators by their fixed costs ([§6](#6-routing)), so they're estimates.
  - The total adds up the legs' figures. With failed legs it says how many it counts ("Total for 2 of 3 legs"). A one-leg route has no total.
  - A failed leg sits in its place, with the server's message in red.
  - Clicking a step picks it: the map shows its floor and draws only its part of the route solid, so a route that doubles back doesn't look like a fork. The picked step is highlighted in the route's color and marked `aria-pressed`.
    - A step's part is the way to what it says. "Exit JKB" is the walk to that entrance. "Take the stairs to floor 1" is the walk to the stairs, so it shows the floor they're taken from.
    - "Start at …" has nothing to walk, so it shows the next step's part: the way to set off.
    - A step only outdoors, such as "Start at Pin 1.", has no floor, so the map stays on the floor it's showing.
    - The map moves to fit the step's part, no closer than zoom 19. A step with no part to show, such as arriving at a room behind the same door as the last one, doesn't move it.
    - Clicking the picked step again shows the whole route and fits the map to it. A new route arriving also goes back to the whole route. Changing floors keeps the step picked, and clicking it then goes back to its floor.
  - Screen readers hear "to" and commas instead of "→" and "·".
- **Trip options.** "When" reads "Now", then Sunday to Saturday.
  - Picking a day shows a time box, filled in with the current Provo time (`America/Denver`, whatever the device's time zone).
  - "Now" leaves `day_of_week` and `time` out of the request. An emptied time box leaves out just `time`, so the server uses the current time.
  - "Avoid stairs" is a checkbox.
- **Map credit.** MapLibre's default. On a map up to 640 px wide, the credit shows in full when the map loads, and folds into ⓘ after the first drag.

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
| Testing | Vitest + Supertest | Supertest calls Express without starting a server. The client's tests cover its pure helpers in `client/src/lib/`. |
| Map data tools | QGIS, OpenStreetMap (Overpass), Supabase CLI | Used offline to build and load the walking graph. |

---

## 5. Data model

![ERD](campus_map_erd.png)

| Table | Purpose |
|-------|---------|
| `buildings` | One row per building. `code` (`JKB`) is what users type. `footprint` is the outline drawn on the map. |
| `building_hours` | Open and close times for each building on each day of the week. No row means closed that day. |
| `floors` | One row per floor. `level` is the floor number (3 for `JKB 3106`; -1 for a basement). `plan` is the floor drawing shown when that floor is selected. |
| `nodes` | Points in the walking graph: hallway junctions, doors, entrances, stairs, elevators (with a car node at each stop, [§6](#6-routing)), the ends of ramps between floors, sidewalk junctions. A NULL `floor_id` means outdoors. |
| `edges` | Walkable segments between nodes, with the column names pgRouting expects. `accessible = false` marks stairs and steps. |
| `rooms` | Links `JKB` + `3106` to a floor and to the room's door node, where routes start and end. `room_type` is `room`, or `restroom` for a restroom. |
| `users` | One row per account, linked to Supabase Auth. No password column. `role` is `user` or `editor`. |
| `itineraries` | A saved plan owned by one user, with one `avoid_stairs` setting for the whole plan. |
| `itinerary_stops` | The plan's stops in `stop_order`, each a room or a dropped pin, with an optional `arrive_by` (class time). |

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
- **Link to Supabase Auth.** `users.auth_id` is a `uuid` so it can reference `auth.users(id)`. Deleting an account then deletes that user's plans.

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

### Third migration: pins

`supabase/migrations/20261228215921_stop_pins.sql` lets a saved stop be a dropped pin instead of a room:

```sql
alter table itinerary_stops
  alter column room_id drop not null,
  add column pin extensions.geometry(Point, 4326),
  add constraint itinerary_stops_room_or_pin check ((room_id is null) <> (pin is null));
```

- **The check** is true when exactly one of the two is set, so a stop is a room or a pin, never both and never neither.
- **The pin's spot is saved,** not the node it joins. Reseeding the map renumbers nodes, but a saved pin still works: every route finds its nearest node again.
- **Saving** unnests four lists side by side (`room_id`, `lng`, `lat`, `arrive_by`). A room's row has a null `lng` and `lat`, and `ST_MakePoint` of nulls is null, so one insert handles both kinds of stop.

### Fourth migration: restrooms

`supabase/migrations/20261228224208_room_type.sql` gives each room a type, so a later search can find the nearest restroom:

```sql
alter table rooms
  add column room_type text not null default 'room'
    constraint rooms_room_type_check check (room_type in ('room', 'restroom'));
```

- **Every room already loaded is a `room`,** which the default fills in.
- **A restroom is drawn as a `restroom` point** in place of a `door` point ([§10](#10-map-data-prep)), with a room number like any room. The seed gives its room the type `restroom`. Its node is still a `door` node, since a restroom is walked into like any room, so the type lives only on `rooms`.
- **A restroom is a room in every other way:** it's found by its number, can be a stop and saved in a plan, and routes don't cut through it ([§6](#6-routing)).
- **The seed updates `room_type` on its upsert,** so redrawing a door as a restroom keeps the room's `room_id` and the saved plans that use it.
- **Another category,** such as study spaces, is one more value in the check: drop and re-add `rooms_room_type_check`, like the ramp migration does.

### Room lookup

**Room numbers are stored and looked up in uppercase.** The seed uppercases them when it reads the door and restroom points, and the API uppercases both parts of what's typed ([§7](#7-api-express)), so `jkb 1001a` finds JKB 1001A. The room's door is where routes to it start and end, and where the map centers when it's found.

```sql
SELECT r.room_id, b.code AS building, r.room_number, f.level,
       ST_X(n.geom) AS lng, ST_Y(n.geom) AS lat
FROM rooms r
JOIN buildings b USING (building_id)
JOIN floors f    USING (floor_id)
JOIN nodes n     ON n.node_id = r.node_id
WHERE b.code = $1 AND r.room_number = $2;   -- both uppercase
```

---

## 6. Routing

**Graph rules**
- **Edge `cost` is in meters,** computed at import with `ST_Length(geom::geography)`.
- **Floor changes have fixed costs,** in meters of walking at 80 m a minute, so a route's minutes come out about right. A ramp between floors costs its length, like a hallway.
  - **Stairs: 15 m a floor,** about 12 s for a flight.
  - **Elevator: 50 m once a ride, plus 5 m a floor.** The wait for the elevator and its doors (about 38 s) is paid once, however far it goes, and each floor adds about 4 s. So one floor costs 55 m and three cost 65 m. With stairs allowed, the stairs win unless they're more than 40 m farther away for one floor, or 20 m for three.
  - These replaced 15 m a floor for stairs and 30 m a floor for the elevator in Phase 7. Charging the wait on every floor made a one-floor ride too cheap, so routes took the elevator down a floor when the stairs were a little farther away, and made a three-floor ride cost 90 m.
- **Edges are two-way** (`reverse_cost = cost`). Set `reverse_cost = -1` for a one-way path.
- **Stairs and steps are `accessible = false`.** Only edges that change floors are `stairs` edges. Steps that stay on one level keep the type of where they are: outdoor steps, which OpenStreetMap tags `highway=steps`, are `outdoor` edges, and steps within a floor are `hallway` edges. That way directions never say "Take the stairs to floor null".
- **Stair, elevator and ramp edges link floors.** Points that share a `shaft` ID (`S1`, `E1`, `R1`) are linked between each pair of floors next to each other in that shaft, so no extra table is needed. Stair and elevator edges have no geometry. A `ramp` edge is accessible and is drawn as a straight line between its two ends.
- **An elevator has a car node at each stop,** in the same spot as its point. Getting in and getting out are `elevator` edges between the point and the car, 25 m each, so one ride pays the 50 m wait once. The cars are linked floor to floor by 5 m `elevator` edges. Walking past an elevator's door costs nothing, since the cars hang off it. A shaft drawn on one floor so far gets no car.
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
- The query that looks up the stops fills them in, with `coalesce($2::smallint, extract(dow from t)::smallint)` and the same for the time, so it costs no extra round trip.
- The same query returns whether each stop's building is open then, the first thing to check when a leg fails.
- The response's `trip` says which day and time were used ([§7](#7-api-express)).

**Multi-stop route.** `pgr_dijkstraVia` routes through the stops' door nodes in a single call:

```sql
SELECT r.path_id::int, r.start_vid::int, r.end_vid::int, r.node::int, r.edge::int, r.agg_cost,
       n.node_type, n.floor_id, f.level, b.code AS building, e.edge_type,
       ST_AsGeoJSON(CASE WHEN e.source = r.node THEN e.geom ELSE ST_Reverse(e.geom) END, 7)::json AS geometry
FROM pgr_dijkstraVia(
       format('
         WITH other_rooms AS (SELECT node_id FROM rooms WHERE node_id <> ALL(%4$L::int[]))
         SELECT e.* FROM routable_edges(%1$L, %2$L, %3$L) e
         WHERE e.source NOT IN (SELECT node_id FROM other_rooms)
           AND e.target NOT IN (SELECT node_id FROM other_rooms)',
              $1::boolean, $2::smallint, $3::time,    -- avoid_stairs, day, time
              $4::int[]),       -- the stops again: the only rooms a route may enter
       $4::int[]                -- door node_ids of the stops, in order
     ) r
JOIN nodes n          ON n.node_id = r.node
LEFT JOIN floors f    ON f.floor_id = n.floor_id
LEFT JOIN buildings b ON b.building_id = f.building_id
LEFT JOIN edges e     ON e.edge_id = r.edge
ORDER BY r.seq;
```

- **A route only enters rooms that are its stops.** A room with a door on each of two hallways joins them at its dot, so without this a route could cut through a class (TMCB 203 and JKB 2105 both did). The edge query leaves out every edge that touches any other room. A room that is a stop can still be walked through on another leg of the same trip.
- **User input stays parameterized.** `$1`–`$4` are query parameters, and `format(%L)` quotes them safely inside the edge query's text.
- **Each row is one node on the path, plus the edge from it to the next row's node.** So an edge's two floors are this row's and the next row's, and the node's building names the entrance in "Enter TMCB".
- **pgRouting's IDs are `bigint`,** which node-postgres returns as strings. They're cast to `int` so they compare equal to `node_id`s.
- **Lines point the way the student walks.** An edge walked from target to source has its line reversed.
- **A 10-stop route takes about 0.25 s** on `campus-dev`, well under the 1 s target.
- **`pgr_dijkstraVia` is marked "proposed" in pgRouting,** but it works on Supabase's pgRouting 3.4.1. If a later version drops it, call `pgr_dijkstra` once for each pair of consecutive stops.

**Dropped pins.** A pin is a stop at any spot. It joins the graph at the nearest outdoor node (`floor_id` null):
- **One query finds every pin's node** (`server/lib/pins.js`). `unnest` makes a row per pin, and a `lateral` subquery sorts the outdoor nodes by `ST_Distance(geom::geography, pin::geography)` and keeps the first. That's meters on the ground. Sorting by degrees could pick a farther node, since at BYU a degree of longitude is only about ¾ as long as a degree of latitude. On `campus-dev`, with about 3,700 outdoor nodes, 1 pin takes about 50 ms and 10 take about 150 ms.
- **A pin more than 100 m from every outdoor node is refused** with `PIN_TOO_FAR`: it's off campus or in the middle of a field.
- **The route request finds each pin's node again,** so the server never trusts a node from the client.
- **A pin becomes a stop like a room's:** `{ name: 'Pin 1', node_id, level: null, building: null, open: true }`, named by its order among the pins. It's outdoors, so it's never in a closed building, and `BUILDING_CLOSED` only names rooms. Its steps ("Start at Pin 1.", "Arrive at Pin 2.") have `level` null.
- **The rooms query left-joins the rooms to the trip,** so a route of only pins still gets one row, with the trip's day and time.
- **The few meters from a pin to its node** aren't part of the route or its distance. The map draws them dashed.

**Legs.** By default (`strict := false`), `pgr_dijkstraVia` silently skips a leg it can't route, and still returns the legs after it.
- **Match the legs by their stops.** With n stops, the request expects n − 1 `(start_vid, end_vid)` pairs. Match each pair, in order, to the paths in the result by their start and end nodes, never by `path_id`. A pair with no path is a failed leg.
- **Two rooms behind one door** (rooms in a suite) share a node. pgRouting skips that pair too, so it's a 0 m leg whose only step is "Arrive at …".
- **Each leg** that routed is `{ leg, from, to, distance_m, minutes }`. `distance_m` is the path's `agg_cost`, which counts stairs and elevators by their fixed costs (their time as walking distance), so `minutes` at 80 m a minute comes out about right.
- **Route features.** One LineString per edge that has a line, with `{ leg, step, level, edge_type }`. `step` is the index in `steps` of the step that walks the edge. `level` is set only when both ends of the edge are on the same floor, so the map shows the edge with that floor. Outdoor edges, entrance connectors and ramps between floors get `null`, and are drawn whichever floor is showing. Stair and elevator edges have no line.

**Failed legs** still get a 200, and the legs that worked are still drawn. Each one in `failed_legs` gets a reason, checking the cheapest cause first:
1. `BUILDING_CLOSED`: a stop's building is closed at the trip's time. "JKB is closed at that time."
2. `STAIRS_ONLY`: `avoid_stairs` is on, and one `pgr_dijkstra` call finds the leg with stairs allowed. "There's no step-free way from JKB 3106 to TMCB 1170." It names both rooms, because finding which one needs the stairs would take another query.
3. `NO_PATH`: anything else. The way between them goes through a closed building, or there's a gap in the map.

**Directions.** Walk through each leg's path in order. Each step is `{ text, leg, level }`, where `level` is the floor you're on after the step, so the UI can switch floors when a step is clicked. Add a step:
- at the start ("Start at JKB 3106"), and at the start of a leg after a failed one
- for a run of `stairs`, `elevator` or `ramp` edges of one type, naming the floor where the run ends ("Take the stairs to floor 1", not "to floor 2", then "to floor 1"; "Take the ramp to floor 4"). Getting in and out of an elevator are `elevator` edges too, so they're part of its one step. A level below ground is named as a basement: "Take the stairs to the basement" for -1, "to basement 2" for -2.
- at an `entrance` node, "Enter TMCB" if the node before it is outdoors, or "Exit JKB" if the node after it is
- at each stop ("Arrive at TMCB 1170")

Each edge belongs to the first step added at its end or later: the step it leads to. A leg always ends with "Arrive", so every edge has a step in its own leg.

---

## 7. API (Express)

All responses are JSON. Search and routing are public and rate-limited. Itinerary routes need `Authorization: Bearer <supabase access token>`.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/health` | — | Render's health check. Returns `{ ok: true }` without touching the database, since restarting the server wouldn't fix a database outage. |
| GET | `/api/rooms?q=JKB%203106` | — | Look up one room. Returns `{ room_id, building, room_number, level, lng, lat }`, or a 404 `ROOM_NOT_FOUND` saying "That room is not mapped". |
| GET | `/api/pins/nearest?lng=…&lat=…` | — | Where a dropped pin joins the walking paths: `{ lng, lat, distance_m }` of the nearest outdoor node, or a 400 `PIN_TOO_FAR` saying "That spot is too far from a campus path. Drop the pin closer to one." |
| GET | `/api/buildings` | — | The buildings that have rooms, for the hint before the first stop: `[{ code, name }]`, by code. A building whose outline is loaded but whose floors aren't drawn yet isn't listed. Sent with `Cache-Control: public, max-age=3600`. |
| GET | `/api/buildings/:code/floors` | — | One building's floor plans as a GeoJSON FeatureCollection, one feature per floor with `properties: { building, level }`. A building with no floors mapped yet has no features; an unknown code is a 404. Sent with `Cache-Control: public, max-age=3600`. |
| POST | `/api/route` | — | Body `{ stops: [{ room_id } \| { lng, lat }], avoid_stairs, day_of_week?, time? }`. Returns `{ trip, route: FeatureCollection, legs: [...], steps: [...], failed_legs: [...] }`. |
| GET | `/api/itineraries` | ✔ | The user's saved plans, most recently saved first: `[{ itinerary_id, name, avoid_stairs, updated_at, stop_count }]`. |
| POST | `/api/itineraries` | ✔ | Create `{ name, avoid_stairs, stops }`, each stop a room `{ room_id, arrive_by }` or a pin `{ lng, lat, arrive_by }`. Returns a 201 and the plan, as GET one does. |
| GET | `/api/itineraries/:id` | ✔ | One plan and its stops: `{ itinerary_id, name, avoid_stairs, updated_at, stops }`. A room stop has the shape `/api/rooms` returns, plus `arrive_by` (`HH:MM` or null). A pin stop is `{ lng, lat, arrive_by }`: the stop with no `room_id`. |
| PUT | `/api/itineraries/:id` | ✔ | Replace the name, `avoid_stairs` and all stops in one transaction. Sets `updated_at = now()`. Returns the plan, as GET one does. |
| DELETE | `/api/itineraries/:id` | ✔ | Delete a plan and its stops. A 204 with no body. |

Rules:
- **Room input:** `^\s*([A-Za-z]{2,5})\s*-?\s*([A-Za-z]?\d{1,4}[A-Za-z]?)\s*$` accepts `JKB 3106`, `jkb3106` and `MARB 130`.
  - Uppercase both the building code and the room number before the lookup ([§5](#room-lookup)).
  - Reject input over 40 characters before trying the pattern. Its back-to-back `\s*` make a long run of spaces slow to reject: 16,000 spaces took 186 ms.
- **Stops:** 2–10 per route or plan, rooms and pins together, and never the same room twice in a row. pgRouting finds no path from a node to itself, so a repeated stop would look like a failed leg. Two pins in a row are fine. Room IDs are whole numbers from 1 to 2³¹ − 1, Postgres's `int`.
  - A stop is a room `{ room_id }` or a pin `{ lng, lat }`. One with a `lng` or `lat` is a pin, and one with both a `room_id` and a `lng` or `lat` is refused. `lng` is −180 to 180 and `lat` −90 to 90; how far a pin is from a path is checked against the map, with `PIN_TOO_FAR`.
  - A route whose pin is more than 100 m from every outdoor node gets a 400 `PIN_TOO_FAR` naming it: "Pin 2 is too far from a campus path. Move it closer to one."
- **Trip time:** `day_of_week` is 0–6 and `time` is `HH:MM`. Both are optional: a missing one is filled in with now in Provo ([§6](#6-routing)).
- **Ownership:** every itinerary query includes `WHERE user_id = $userId`. A request for someone else's plan gets a **404, not a 403**, so the response doesn't reveal that the plan exists.
  - `itinerary_stops` has no `user_id`, so its queries join to `itineraries` to check the owner.
  - A plan ID that isn't a UUID gets the same 404. Otherwise Postgres rejects it, and it becomes a 500.
- **Plans:** the name is 1–100 characters once trimmed, the stops follow the rules above, and each `arrive_by` is `HH:MM` or null (left out counts as null).
  - Creating and replacing a plan each run as one transaction on one connection from the pool: `begin`, the writes, `commit`, and `rollback` on any error.
  - Replacing deletes the old stops and inserts the new ones numbered 1 to n. If a `room_id` isn't a room, the foreign key fails, everything rolls back, and the old stops stay. That's a 400 `ROOM_NOT_FOUND`, as in `/api/route`.
- **Route response** ([§6](#6-routing)):
  - `trip` is `{ day_of_week, time, avoid_stairs }`, the values the route was planned for. When the server fills in the time, the UI can show which one it used.
  - Each feature in `route` carries `leg`, `step`, `level` and `edge_type`, so the map can filter by floor and by step. `step` is an index into `steps`. `level` is null unless both ends of the edge are on the same floor: outdoors, at an entrance, or on a ramp between floors.
  - `legs` lists `{ leg, from, to, distance_m, minutes }` for each leg that routed, with rooms named like `"JKB 3106"` and pins like `"Pin 1"`.
  - `steps` lists `{ text, leg, level }`.
  - `failed_legs` lists `{ leg, from, to, reason, message }`, where `reason` is `BUILDING_CLOSED`, `STAIRS_ONLY` or `NO_PATH`.
- **Unknown API paths** get a JSON 404 with code `NOT_FOUND`. Without it, they would fall through to the catch-all and get `index.html` with a 200 ([§11](#11-setup-and-deployment)).
- **Errors** all have the same shape: `{ "error": { "code": "ROOM_NOT_FOUND", "message": "That room is not mapped" } }`.
  - The status is 400 for bad input, 401 for a missing or invalid token, 404 for not found, and 429 when rate limited.
  - The codes: `BAD_REQUEST` (including a body that isn't JSON, or is over 20 KB), `BAD_ROOM_FORMAT`, `ROOM_NOT_FOUND` (404 from `/api/rooms`; 400 from `/api/route` and when saving a plan), `PIN_TOO_FAR` (400 from `/api/pins/nearest` and `/api/route`), `BUILDING_NOT_FOUND`, `ITINERARY_NOT_FOUND`, `NOT_FOUND`, `UNAUTHORIZED` and `RATE_LIMITED`.
  - Anything else is a 500 with code `INTERNAL` and a generic message. The details are logged on the server, never sent: a database error can name the host, a table or a column.
  - A route with failed legs is still a 200.

**Auth middleware** (`server/middleware/auth.js`)
1. Read the Bearer token.
2. Call `supabase.auth.getUser(token)` using a server-side client made with the project URL and the publishable key, and `auth: { persistSession: false, autoRefreshToken: false }`. `createApp` takes this check as `verifyToken`, so tests can pass a fake one.
3. If the token is missing, or Supabase rejects it with a 4xx, return 401 `UNAUTHORIZED`. If Supabase can't be reached, it's a 500 instead, so the browser doesn't sign the student out over an outage.
4. Look up the `users` row by `auth_id`. On first login, insert it with `on conflict (auth_id) do nothing` and look it up again, which is safe if two first requests arrive at once.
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
- Validate the room format, stop count and flags. JSON bodies are capped at 20 KB; the biggest real one, a 10-stop route, is well under 1 KB.
- **Rate limits.** Limit `/api/rooms` to 120 requests a minute and `/api/route` to 60, from each IP address, with `express-rate-limit`. `/api/pins` shares the room search's limiter, so the two share one count of 120 a minute.
  - They're generous because many students on campus Wi-Fi can share one address.
  - Over the limit is a 429 with code `RATE_LIMITED`, and the `RateLimit` headers say when to try again.
- **`trust proxy` is set to 1.** Render's proxy is the one hop in front of Express. Trusting it makes `req.ip` the student's address from `X-Forwarded-For`; without it, every request has the proxy's address, and everyone shares one rate limit.
- **Security headers** come from `helmet`. Render provides HTTPS. Helmet's default Content-Security-Policy would block the map in production: MapLibre fetches tiles, fonts and sprites from OpenFreeMap, draws tiles from `blob:` URLs and starts its worker from one, and the page calls Supabase Auth. So the policy adds:
  ```js
  helmet({
    contentSecurityPolicy: {
      directives: {
        // filter: SUPABASE_URL isn't set in the tests, and Helmet rejects an undefined source
        'connect-src': ["'self'", 'https://tiles.openfreemap.org', process.env.SUPABASE_URL].filter(Boolean),
        'img-src': ["'self'", 'data:', 'blob:', 'https://tiles.openfreemap.org'],
        'worker-src': ["'self'", 'blob:'],
        'child-src': ['blob:'],
      },
    },
  })
  ```
  A blank map on the live site usually means a missing directive, and the browser console names it. In development Vite serves the page, so the policy doesn't apply there.

**Privacy:** a saved plan is a student's schedule, showing where they'll be and when. Treat it as sensitive:
- use random UUIDs
- don't allow sharing
- don't log request bodies, or routes together with user IDs
- send the login token only with saved-plan requests, so a route is never tied to an account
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

**Keep the OpenStreetMap credit visible.** OpenFreeMap's style already adds one: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", with OpenStreetMap linked to its copyright page. The walkway and building data also come from OpenStreetMap, and its license (ODbL) requires the credit.

**Tell MapLibre where its worker is.** MapLibre 6 loads a worker script from next to its own file, but Vite moves that file, so the map stays blank with "Worker failed to load". Import the worker's URL through Vite and pass it on, once, before the map is created:
```js
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
setWorkerUrl(workerUrl);
```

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
   - draw hallway centerlines, and a straight doorway line from the hallway, in front of each room's main door, to the middle of the room
   - give steps within a floor their own line, typed `steps`
   - add points for doors, entrances, stairs, elevators and the ends of ramps between floors, each exactly on a line vertex. Stair, elevator and ramp points that link floors share a `shaft` ID.
   - give a restroom a `restroom` point in place of a `door` point. It's drawn the same way and needs a room number too.
   - put each door point at the room end of its doorway line, in the middle of the room, so routes end there and the map marks the room rather than its doorway
   - tag each feature with its building code, level, type, and room number (for doors and restrooms)
   - trace walls and rooms for `floors.plan`
   - set `level` from the building's own numbering (JKB 3106 is on level 3). A basement is -1 and the one below it -2, like the B on an elevator's buttons. There's no level 0: a shaft links each floor to the next one drawn, so the stairs from -1 to 1 are one flight.
3. **Connect.**
   - Join each entrance to its nearest outdoor node with `ORDER BY geom <-> entrance_geom LIMIT 1`, which uses the GiST index.
   - Add stair, elevator and ramp edges between floors, by `shaft` ID, with a car node at each elevator stop ([§6](#6-routing)).
4. **Load.** `npm run seed` in `server/` loads everything in one transaction:
   - `server/seed/buildGraph.js` turns the GeoJSON into nodes, edges and rooms. It rounds coordinates to 7 decimal places (about 1 cm) and makes a node of every vertex that ends a line, is shared by two lines in the same space (outdoors, or one floor), or has a point on it. It then splits the lines at those nodes. It has no database access, so it's unit-tested, and it stops with a list of every problem it finds, such as a point that isn't on a vertex or a room on two doors.
   - `server/scripts/seed.js` upserts buildings and floors, and replaces `building_hours` from `data/building_hours.csv`, entered by hand from BYU's published hours. It inserts the new nodes and edges beside the old ones, setting `cost` as described in [§6](#6-routing).
   - It **upserts rooms by building and room number**, pointing them at the new door nodes, so each room keeps its `room_id` and saved plans survive a reseed. Then it joins the entrances (step 3) and deletes the old nodes, whose edges go with them. If a saved plan uses a room that's no longer in the data, that delete fails and the whole seed rolls back.
5. **Check.** `npm run check-graph` runs `pgr_connectedComponents` and lists the nodes in any smaller group, such as a hallway that isn't connected to anything. It also flags entrance connectors longer than 20 m or sharing a walkway point, lists rooms that only stairs reach, and flags any room whose only way in is through another room, since routes don't walk through rooms ([§6](#6-routing)). Fix problems before testing routes.
6. **Keep it reproducible.** Put the schema in Supabase CLI migrations (`supabase/migrations/`) and the seed data in the repo, so the database can be rebuilt from scratch.

---

## 11. Setup and deployment

```
final_project/
  package.json build and start commands for Render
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

**Production serving.** In `server/app.js`, mount the API first, then a JSON 404 for any other `/api` path ([§7](#7-api-express)), then the static build, then a catch-all that returns `index.html`. This works on Express 4 and 5.
- The last two are added only when the client has been built. In development Vite serves the page and there may be no `client/dist`, so every other request would log a missing file as a 500.
- ES modules have no `__dirname`; use `import.meta.dirname` instead.
```js
const dist = path.join(import.meta.dirname, '../client/dist');
app.use('/api', api);
app.use('/api', apiNotFound);
if (existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.use((req, res) => res.sendFile(path.join(dist, 'index.html')));
}
```

**Server layout.** `createApp({ db, verifyToken })` in `app.js` builds the app without starting it, so tests can give it a fake database and a fake token check; `index.js` starts it with the real pool from `db.js` and the Supabase check from `middleware/auth.js`. The routes are in `routes/`. The pure logic is in `lib/`: `parseRoom`, `validate`, `routing` (matching legs and shaping the response) and `directions`. Each has unit tests that need no database.
- `test/integration.test.js` runs the API against `campus-dev`, skipping itself when `DATABASE_URL` isn't set.
- `test/itineraries.test.js` does the same for saved plans. It also needs two Auth users, made in the dashboard with auto-confirm: `plan-test-a@example.com` and `plan-test-b@example.com`. A fake `verifyToken` stands in for their logins, and each run deletes their `users` rows, and so their plans, before and after.

**Environment variables.** Keep `.env` out of git.

| Where | Variable | Value |
|-------|----------|-------|
| server | `DATABASE_URL` | Supabase **Session pooler** connection string. The direct connection is IPv6-only; the pooler also works over IPv4. |
| server | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Used to check login tokens. `SUPABASE_URL` is also allowed in the CSP's `connect-src` ([§8](#8-security)). |
| server | `PORT` | `3000` locally; Render sets it in production |
| client | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Vite only exposes `VITE_` variables to the browser |

**Supabase Auth.** In each project, set the Site URL and add it to the Redirect URLs: `http://localhost:5173` in `campus-dev`, and the Render URL in `campus-demo`. Otherwise, magic links won't return to the app.

**Render.** Use one Web Service, `byu-room-router` at <https://byu-room-router.onrender.com>, with its environment variables pointing at `campus-demo`. It redeploys on every push to `main`.
- The root `package.json` holds both steps, so Render's commands are just `npm run build` and `npm start`. It also pins Node to `24.x`, the version used in development.
- The build step installs both packages and builds `client/`. The `VITE_` variables must be set at build time.
- The start step runs `node server/index.js`.

**Before the demo**
- Free Supabase projects pause after about 7 days of low activity. Check the dashboard and make sure the project is active.
- Render's free tier sleeps when idle, and the first request can take up to a minute. Use Starter for the demo month.
- Supabase's built-in email sender only delivers to people on the project's team, and only a few emails an hour ([Supabase docs](https://supabase.com/docs/guides/auth/auth-smtp)). Anyone else who tries to sign in gets no link. If people outside the team will sign in at the demo, set up your own SMTP provider in the project's Auth settings.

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
- **Rooms aren't shortcuts:** a route never passes through a room that isn't one of its stops, and every room has a way in that isn't through another room.
- **Restrooms:** a `restroom` point loads as a room with `room_type = 'restroom'` on a `door` node, and one with no room number is refused.
- **Building hours:**
  - on a Sunday, a route with no day or time given lists the closed buildings in `failed_legs` instead of returning nothing
  - the same route on Monday (`day_of_week = 1`) at `10:00` succeeds
  - a route at night doesn't pass through closed buildings
- **Failed legs:** with one building closed, the legs that don't need it are still drawn.
- **Graph:** `pgr_connectedComponents` finds one connected group in the seed data.
- **Access control (IDOR):**
  - user B requesting user A's plan gets a 404, and can't replace or delete it
  - a plan ID that isn't a UUID gets the same 404
  - a request with no token gets a 401
  - the Data API returns `[]` or a `permission denied` error, never rows
- **Itineraries:** reordering stops and saving works, and the replace-all-stops transaction rolls back cleanly on error.
- **Pins:**
  - the nearest outdoor node is found, and a pin far from every path is refused, both when it's dropped and in a route
  - a route from a pin into a building reaches the room, and pins anywhere in the list are named in order
  - a saved pin comes back as `{ lng, lat, arrive_by }`, and a stop that's neither a room nor a pin breaks the table's check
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
- [x] Update `campus_map_erd.png` to show `users.auth_id` as `uuid`. Its Mermaid source is `campus_map_erd.mmd`.
