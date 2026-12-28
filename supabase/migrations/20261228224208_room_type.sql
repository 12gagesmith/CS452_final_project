-- A room can be a restroom (spec §5), so a later search can find the nearest one.
-- Every room already in the table is an ordinary room, which the default fills in.
-- In QGIS a restroom is a point of type `restroom` in place of `door`. Its node is still
-- a `door` node, since a restroom is walked into like any room; only the room keeps the type.
-- The check is named the way Postgres names inline checks, so a later category (such as a
-- study space) can drop and re-add it like the ramp migration does.
alter table rooms
  add column room_type text not null default 'room'
    constraint rooms_room_type_check check (room_type in ('room', 'restroom'));
