-- Campus Room Router: initial schema.
-- Tables, RLS and indexes from SPEC.md §5; routable_edges from SPEC.md §6.
-- All geometry is longitude/latitude, SRID 4326, which is what MapLibre uses.

-- PostGIS and pgRouting go in Supabase's `extensions` schema, not `public`,
-- so the Data API doesn't expose PostGIS's spatial_ref_sys table.
-- Geometry types are written as extensions.geometry so this file doesn't
-- depend on the migration session's search_path.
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
-- Express connects as `postgres`, which owns the tables, so RLS doesn't apply to it.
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

-- Edges for one trip (§6): leaves out stairs when asked, and any edge that
-- touches a floor of a building that is closed at the trip's day and time.
-- pgr_dijkstraVia calls it as its edge query.
-- The empty search_path and public.-qualified names keep the function from
-- resolving tables through the caller's search_path (Supabase security advisor).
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
