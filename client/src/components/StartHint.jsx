// The empty state (BUILD_PLAN Phase 7): what to do first, shown until there's a stop, and which
// buildings have indoor maps, so a student knows which rooms the search can find.
// SearchBox's input names this as part of its description, so screen readers read it too.

/** @param buildings  from GET /api/buildings, [{ code, name }]; null while loading or if it failed */
export default function StartHint({ buildings }) {
  return (
    <div id="start-hint" className="start-hint">
      <p>Type a room to find it on the map, or drop a pin. Add two or more stops for a walking route between them.</p>
      {buildings?.length > 0 && <p>Mapped so far: {buildings.map((b) => b.code).join(', ')}.</p>}
    </div>
  );
}
