// Turn-by-turn steps for a route (spec §6, BUILD_PLAN.md Phase 3, step 7). Pure, like
// routing.js, and reads the legs matchLegs made. Each step is { text, leg, level }, so the
// UI can switch to that floor when a step is clicked. level is where you are after the step.
import { label } from './routing.js';

const FLOOR_CHANGES = new Set(['stairs', 'elevator', 'ramp']);

/**
 * A floor as the steps name it: "floor 3". Levels below ground are basements, so -1 is "the
 * basement" and -2 "basement 2", the way the floor switcher shows B and B2 (spec §2, §6).
 */
export function floorName(level) {
  if (level === -1) return 'the basement';
  if (level < 0) return `basement ${-level}`;
  return `floor ${level}`;
}
const isOutdoors = (row) => row !== undefined && row.floor_id === null;

/** @param {{ leg, from, to, rows }[]} matched  from matchLegs; rows is null for a failed leg */
export function buildSteps(matched) {
  const steps = [];
  matched.forEach((m, i) => {
    if (!m.rows) return;  // a failed leg is listed in failed_legs instead
    const add = (text, level) => steps.push({ text, leg: m.leg, level });

    // The first leg starts somewhere, and so does a leg after a failed one.
    if (i === 0 || !matched[i - 1].rows) add(`Start at ${label(m.from)}.`, m.from.level);

    m.rows.forEach((row, k) => {
      const prev = m.rows[k - 1], next = m.rows[k + 1];

      // Through an entrance: in from outdoors, or out to them.
      if (row.node_type === 'entrance') {
        if (isOutdoors(prev) && !isOutdoors(next)) add(`Enter ${row.building}.`, row.level);
        if (isOutdoors(next) && !isOutdoors(prev)) add(`Exit ${row.building}.`, row.level);
      }

      // A run of stair, elevator or ramp edges of one type is one step, named for the floor
      // where the run ends. So stairs from 1 to 3 say "to floor 3", not "to 2", then "to 3".
      if (next && FLOOR_CHANGES.has(row.edge_type) && next.edge_type !== row.edge_type) {
        add(`Take the ${row.edge_type} to ${floorName(next.level)}.`, next.level);
      }
    });

    add(`Arrive at ${label(m.to)}.`, m.to.level);
  });
  return steps;
}
