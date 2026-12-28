// Helpers for drawing a POST /api/route response. Pure, so they're tested without a map.
// Each route feature is a LineString with properties { leg, step, level, edge_type }. step is
// the index of the step that walks it, and level is null outdoors, at an entrance, or on a
// ramp between floors (spec §7).

const collection = (features) => ({ type: 'FeatureCollection', features });

/**
 * Splits the route into the lines to draw bold and the lines to draw faded.
 * @param level  the floor being shown
 * @param step  bold only this step's lines, or null for every step's
 * @returns {{ bold, faded }}  bold: this floor's lines plus the null-level ones, which belong
 *   on every floor; faded: the other floors' lines, and the other steps' if one is picked
 */
export function splitRoute(route, level, step = null) {
  const bold = [];
  const faded = [];
  for (const feature of route.features) {
    const p = feature.properties;
    const onFloor = p.level === null || p.level === level;
    const inStep = step === null || p.step === step;
    (onFloor && inStep ? bold : faded).push(feature);
  }
  return { bold: collection(bold), faded: collection(faded) };
}

/**
 * What the map shows for a step of the directions.
 * A step's lines are the way to what it says, so "Take the stairs to floor 1" is the walk to
 * the stairs, on the floor above. A step with nothing to walk, such as "Start at JKB 3106",
 * shows the next step's lines instead: the way to set off.
 * @param answer  POST /api/route's answer
 * @param index  the step's index in answer.steps
 * @returns {{ step, level }}  the step whose lines to bold, and the floor they're on. Lines
 *   that are only outdoors have no floor, so that's the floor the step ends on.
 */
export function viewOfStep({ route, steps }, index) {
  const linesOf = (i) => route.features.filter((f) => f.properties.step === i);
  let step = index;
  let lines = linesOf(index);
  // Only within the leg: the next leg's lines would be the way to a different room.
  if (!lines.length && steps[index + 1]?.leg === steps[index].leg) {
    step = index + 1;
    lines = linesOf(step);
  }
  const indoors = lines.find((f) => f.properties.level !== null);
  return { step, level: indoors ? indoors.properties.level : steps[index].level };
}

/**
 * The floor to show for a step, from viewOfStep. A step that's only outdoors, such as "Start
 * at Pin 1", has no floor (null), so the map stays on the floor it's showing.
 */
export const stepLevel = (view, level) => view.level ?? level;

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
