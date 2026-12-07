// Helpers for drawing a POST /api/route response. Pure, so they're tested without a map.
// Each route feature is a LineString with properties { leg, level, edge_type }. level is
// null outdoors, at an entrance, or on a ramp between floors (spec §7).

const collection = (features) => ({ type: 'FeatureCollection', features });

/**
 * Splits the route for the floor being shown.
 * @returns {{ here, elsewhere }}  here: this floor's lines plus the null-level ones, which
 *   belong on every floor; elsewhere: the other floors' lines, drawn faded
 */
export function splitByLevel(route, level) {
  const here = [];
  const elsewhere = [];
  for (const feature of route.features) {
    const l = feature.properties.level;
    (l === null || l === level ? here : elsewhere).push(feature);
  }
  return { here: collection(here), elsewhere: collection(elsewhere) };
}

/**
 * The box around every line of the route and every stop, for map.fitBounds.
 * The stops count too, because a leg that failed has no line.
 * @returns {[[number, number], [number, number]] | null}  [[west, south], [east, north]]
 */
export function boundsOf(route, stops) {
  const points = [
    ...route.features.flatMap((f) => f.geometry.coordinates),  // a LineString's [lng, lat] points
    ...stops.map((s) => [s.lng, s.lat]),
  ];
  if (!points.length) return null;
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
}
