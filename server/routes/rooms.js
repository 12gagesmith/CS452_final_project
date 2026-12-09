// GET /api/rooms?q=JKB%203106 (spec §7): looks up one room, for the search box.
import express from 'express';
import { AppError } from '../lib/errors.js';
import { parseRoom } from '../lib/parseRoom.js';

// Spec §5 "Room lookup". The door node is where routes to the room start and end,
// and where the map centers when the room is found.
const ROOM_SQL = `
  select r.room_id, b.code as building, r.room_number, f.level,
         ST_X(n.geom) as lng, ST_Y(n.geom) as lat
  from rooms r
  join buildings b using (building_id)
  join floors f    using (floor_id)
  join nodes n     on n.node_id = r.node_id
  where b.code = $1 and r.room_number = $2`;

export function roomsRouter({ db }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const room = parseRoom(req.query.q);  // null for a bad format, a missing q, or ?q=a&q=b
    if (!room) throw new AppError(400, 'BAD_ROOM_FORMAT', 'Type a building code and a room number, such as JKB 3106.');

    const { rows } = await db.query(ROOM_SQL, [room.building, room.roomNumber]);
    // One message whether the building has no indoor map yet or the room isn't in it. The
    // panel lists the mapped buildings (GET /api/buildings), so this doesn't need to.
    if (!rows.length) throw new AppError(404, 'ROOM_NOT_FOUND', 'That room is not mapped');
    res.json(rows[0]);
  });

  return router;
}
