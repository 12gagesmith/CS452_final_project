// Shapes POST /api/route's answer for the Directions list. The API sends the legs that
// routed, the legs that failed and the steps as three separate lists; the list shows them
// together, one leg at a time, in trip order.

const FEET_PER_METER = 3.28084;

/** 94 → "310 ft". To the nearest 10 ft, since the distances are estimates. */
export function feet(meters) {
  const ft = Math.round((meters * FEET_PER_METER) / 10) * 10;
  return `${ft.toLocaleString('en-US')} ft`;
}

/**
 * @param {{ legs, failed_legs, steps }} answer  from POST /api/route
 * @returns {{ total, legs }}
 *   total: { label, meters, minutes } for the legs that routed, or null with a single leg
 *     (it would repeat the leg's own line) or when none routed. When some legs failed,
 *     the label says how many it counts, such as "Total for 2 of 3 legs".
 *   legs: in trip order, each { leg, from, to, meters, minutes, steps, failed }. A leg
 *     that routed has its steps and failed = null; a failed one has failed = the server's
 *     message, such as "JKB is closed at that time.", and no steps. Each step also gets its
 *     index in the answer's steps, which is how the route's lines name it.
 */
export function directionsFor({ legs, failed_legs, steps }) {
  const numbered = steps.map((step, index) => ({ ...step, index }));
  const routed = legs.map(({ leg, from, to, distance_m, minutes }) => ({
    leg, from, to,
    meters: distance_m,
    minutes,
    steps: numbered.filter((s) => s.leg === leg),
    failed: null,
  }));
  const failed = failed_legs.map(({ leg, from, to, message }) => ({
    leg, from, to, meters: null, minutes: null, steps: [], failed: message,
  }));
  const all = [...routed, ...failed].sort((a, b) => a.leg - b.leg);

  let total = null;
  if (all.length > 1 && routed.length > 0) {
    total = {
      label: failed.length ? `Total for ${routed.length} of ${all.length} legs` : 'Total',
      // Adding the legs' own figures, so the total matches the lines below it.
      meters: routed.reduce((sum, l) => sum + l.meters, 0),
      minutes: routed.reduce((sum, l) => sum + l.minutes, 0),
    };
  }
  return { total, legs: all };
}

/**
 * What screen readers hear when a route arrives. Everyone else sees the route appear, so
 * the app shows this to screen readers only.
 */
export function routeSummary(answer) {
  const { total, legs } = directionsFor(answer);
  const routed = legs.filter((l) => !l.failed);
  const failed = legs.length - routed.length;
  if (!routed.length) return 'No route: every leg failed. See the directions.';
  if (failed) return `Route ready, but ${failed} ${failed === 1 ? 'leg' : 'legs'} couldn't be routed.`;
  const { meters, minutes } = total ?? routed[0];  // a single leg has no total
  return `Route ready: ${feet(meters)}, ${minutes} min.`;
}
