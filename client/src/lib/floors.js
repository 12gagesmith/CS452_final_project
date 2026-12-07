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

/** The levels in the floor plans, highest first, as the floor switcher lists them. */
export function levelsOf(floorPlans) {
  return [...new Set(floorPlans.features.map((f) => f.properties.level))].sort((a, b) => b - a);
}
