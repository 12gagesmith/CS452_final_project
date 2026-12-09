// A button for each floor in the loaded floor plans, highest at the top, floating on the map.
// The floor being shown is pressed. Nothing shows until a building's floor plans load.
import { floorButtonText, floorName } from '../lib/floors.js';

/**
 * @param levels  from levelsOf(floorPlans): highest first
 * @param level  the floor being shown
 * @param onChange  called with the level of the button pressed
 */
export default function FloorSwitcher({ levels, level, onChange }) {
  if (!levels.length) return null;

  return (
    <div className="floor-switcher" role="group" aria-labelledby="floor-label">
      <span id="floor-label" className="floor-label">Floor</span>
      {levels.map((l) => (
        // aria-pressed makes it a toggle: VoiceOver reads "Floor 3, toggle button, selected",
        // and "Basement" for the B button.
        <button key={l} type="button" aria-label={floorName(l)} aria-pressed={l === level} onClick={() => onChange(l)}>
          {floorButtonText(l)}
        </button>
      ))}
    </div>
  );
}
