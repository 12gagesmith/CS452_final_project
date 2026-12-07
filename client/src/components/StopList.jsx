// The stops in order, with buttons to move each one up or down or remove it.
// arrive_by (class times) comes in Phase 5, with saved plans.
import { repeatWarning, roomLabel } from '../lib/stops.js';

export default function StopList({ stops, onMove, onRemove }) {
  if (!stops.length) return null;
  const warning = repeatWarning(stops);

  return (
    <section className="stops" aria-labelledby="stops-heading">
      <h2 id="stops-heading">Stops</h2>
      {/* role="list": Safari stops treating a list as one for VoiceOver when its numbers are hidden. */}
      <ol className="stop-list" role="list">
        {stops.map((stop, i) => {
          // "stop 3, JKB 1129": the number tells two visits to one room apart for screen readers
          const name = `stop ${i + 1}, ${roomLabel(stop)}`;
          return (
            <li key={stop.key}>
              {/* Matches the marker's number on the map. Screen readers already hear the
                  position from the <ol>, so this copy is hidden from them. */}
              <span className="stop-number" aria-hidden="true">{i + 1}</span>
              <span className="stop-name">{roomLabel(stop)}</span>
              <button type="button" onClick={() => onMove(i, -1)} disabled={i === 0} aria-label={`Move ${name} up`}>▲</button>
              <button type="button" onClick={() => onMove(i, +1)} disabled={i === stops.length - 1} aria-label={`Move ${name} down`}>▼</button>
              <button type="button" onClick={() => onRemove(i)} aria-label={`Remove ${name}`}>✕</button>
            </li>
          );
        })}
      </ol>
      {warning && <p className="warning" role="alert">{warning}</p>}
    </section>
  );
}
