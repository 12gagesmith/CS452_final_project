// GET /api/pins/nearest?lng=…&lat=… (spec §7): where a dropped pin joins the walking paths.
// The client asks when a pin is dropped, let go after a drag, or comes from an opened plan,
// and draws a dashed line from the pin to the node. A spot too far from any path is refused
// here, so a pin that can't be routed is never placed.
import express from 'express';
import { AppError } from '../lib/errors.js';
import { isTooFar, nearestNodes } from '../lib/pins.js';
import { isLngLat } from '../lib/validate.js';

export const TOO_FAR_MESSAGE = 'That spot is too far from a campus path. Drop the pin closer to one.';

// A query value as a number, or NaN. Number('') is 0, so an empty value is caught first,
// and ?lng=1&lng=2 (which Express reads as a list) isn't a string at all.
const toNumber = (value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN);

export function pinsRouter({ db }) {
  const router = express.Router();

  router.get('/nearest', async (req, res) => {
    const lng = toNumber(req.query.lng), lat = toNumber(req.query.lat);
    if (!isLngLat(lng, lat)) {
      throw new AppError(400, 'BAD_REQUEST', 'Send lng and lat as numbers: longitude -180 to 180 and latitude -90 to 90.');
    }

    const [node] = await nearestNodes(db, [{ lng, lat }]);
    if (isTooFar(node)) throw new AppError(400, 'PIN_TOO_FAR', TOO_FAR_MESSAGE);
    res.json({ lng: node.lng, lat: node.lat, distance_m: Math.round(node.distance_m) });
  });

  return router;
}
