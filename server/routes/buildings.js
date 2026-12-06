// GET /api/buildings/:code/floors (spec §7): one building's floor plans, for the floor switcher.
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

export function buildingsRouter({ db }) {
  const router = express.Router();

  router.get('/:code/floors', async (req, res) => {
    const code = req.params.code.toUpperCase();
    const { rows } = await db.query(FLOORS_SQL, [code]);
    if (!rows.length) throw new AppError(404, 'BUILDING_NOT_FOUND', `No building ${code}`);

    // Floor plans change only when the map is reseeded, so browsers can keep them for an hour.
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({
      type: 'FeatureCollection',
      features: rows
        .filter((r) => r.level !== null)
        .map((r) => ({ type: 'Feature', properties: { building: r.code, level: r.level }, geometry: r.geometry })),
    });
  });

  return router;
}
