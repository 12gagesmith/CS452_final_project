// Floor plans. The API sends one FeatureCollection per building, with a feature per floor
// carrying { building, level }. The map draws them all from one source, filtered by level.

/**
 * @param {Record<string, object>} plansByBuilding  loaded plans, such as { JKB: FeatureCollection }
 * @param {string[]} codes  the buildings to show, such as every stop's building; repeats are fine
 * @returns one FeatureCollection with every floor of those buildings. A building whose plans
 *   haven't loaded yet is left out, and appears once they arrive.
 */
export function mergeFloorPlans(plansByBuilding, codes) {
  return {
    type: 'FeatureCollection',
    features: [...new Set(codes)].flatMap((code) => plansByBuilding[code]?.features ?? []),
  };
}

// Levels below ground are basements (spec §2): -1 is the basement, like the B on an
// elevator's buttons, and -2 the one under it. There's no level 0.

/** A floor switcher button's text: "3", or "B" and "B2" for basements. */
export function floorButtonText(level) {
  if (level === -1) return 'B';
  if (level < 0) return `B${-level}`;
  return String(level);
}

/** A floor's name, for screen readers and tooltips: "Floor 3", "Basement", "Basement 2". */
export function floorName(level) {
  if (level === -1) return 'Basement';
  if (level < 0) return `Basement ${-level}`;
  return `Floor ${level}`;
}

/** The levels in the floor plans, highest first, as the floor switcher lists them. */
export function levelsOf(floorPlans) {
  return [...new Set(floorPlans.features.map((f) => f.properties.level))].sort((a, b) => b - a);
}
