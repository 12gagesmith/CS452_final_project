// GET /api/buildings (spec §7): the buildings with rooms to search, for the panel's hint.
// GET /api/buildings/:code/floors: one building's floor plans, for the floor switcher.
import express from 'express';
import { AppError } from '../lib/errors.js';

// A left join, so a building with no floors mapped yet (TMCB, for now) gives one row with
// a null level and an empty list, while an unknown code gives no rows and a 404.
// 7 decimal places is about 1 cm, finer than the drawings, and trims the response.
const FLOORS_SQL = `
  select b.code, f.level, ST_AsGeoJSON(f.plan, 7)::json as geometry
  from buildings b
  left join floors f using (building_id)
  where b.code = $1
  order by f.level`;

// Only buildings with rooms: TMCB's outline is in the table before its floors are drawn.
const MAPPED_SQL = `
  select b.code, b.name
  from buildings b
  where exists (select 1 from rooms r where r.building_id = b.building_id)
  order by b.code`;

// Both answers change only when the map is reseeded, so browsers can keep them for an hour.
const CACHE_AN_HOUR = 'public, max-age=3600';

export function buildingsRouter({ db }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const { rows } = await db.query(MAPPED_SQL);
    res.set('Cache-Control', CACHE_AN_HOUR);
    res.json(rows);
  });

  router.get('/:code/floors', async (req, res) => {
    const code = req.params.code.toUpperCase();
    const { rows } = await db.query(FLOORS_SQL, [code]);
    if (!rows.length) throw new AppError(404, 'BUILDING_NOT_FOUND', `No building ${code}`);

    res.set('Cache-Control', CACHE_AN_HOUR);
    res.json({
      type: 'FeatureCollection',
      features: rows
        .filter((r) => r.level !== null)
        .map((r) => ({ type: 'Feature', properties: { building: r.code, level: r.level }, geometry: r.geometry })),
    });
  });

  return router;
}
