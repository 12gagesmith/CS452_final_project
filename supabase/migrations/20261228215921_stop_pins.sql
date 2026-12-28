-- A saved stop can be a dropped pin instead of a room (spec §5). The pin's spot is saved,
-- not the walkway node it joins, so reseeding the map never breaks a saved plan: every
-- route finds the nearest node again.
-- The check is true when exactly one of the two is set: a stop is a room or a pin, never
-- both and never neither.
alter table itinerary_stops
  alter column room_id drop not null,
  add column pin extensions.geometry(Point, 4326),
  add constraint itinerary_stops_room_or_pin check ((room_id is null) <> (pin is null));
