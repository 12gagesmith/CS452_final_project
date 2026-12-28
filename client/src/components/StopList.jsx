// The stops in order, rooms and pins, with buttons to move each one up or down or remove it.
// When signed in, each stop also has an optional "Arrive by" time (a class time), which saved
// plans keep.
import { repeatWarning, stopButtonId, stopNames } from '../lib/stops.js';

/**
 * @param stops  the stops, each with a unique key
 * @param onMove  called with (index, -1 or +1)
 * @param onRemove  called with the index
 * @param showTimes  show the "Arrive by" boxes (only when signed in: only saved plans use them)
 * @param arriveBy  class times by stop key, such as { "3f2a…": "09:00" }
 * @param onArriveBy  called with (stop key, "HH:MM", or "" when emptied)
 */
export default function StopList({ stops, onMove, onRemove, showTimes, arriveBy, onArriveBy }) {
  if (!stops.length) return null;
  const warning = repeatWarning(stops);
  const names = stopNames(stops);  // "JKB 3106", or "Pin 1" by the pins' order in the list

  return (
    <section className="stops" aria-labelledby="stops-heading">
      <h2 id="stops-heading">Stops</h2>
      {/* role="list": Safari stops treating a list as one for VoiceOver when its numbers are hidden. */}
      <ol className="stop-list" role="list">
        {stops.map((stop, i) => {
          // "stop 3, JKB 1129": the number tells two visits to one room apart for screen readers
          const name = `stop ${i + 1}, ${names[i]}`;
          const timeId = `arrive-${stop.key}`;
          return (
            <li key={stop.key}>
              <div className="stop-row">
                {/* Matches the marker's number on the map. Screen readers already hear the
                    position from the <ol>, so this copy is hidden from them. */}
                <span className="stop-number" aria-hidden="true">{i + 1}</span>
                <span className="stop-name">{names[i]}</span>
                {/* The ids let App put focus back on a stop's button after it moves or one goes. */}
                <button id={stopButtonId('up', stop)} type="button" onClick={() => onMove(i, -1)} disabled={i === 0} aria-label={`Move ${name} up`}>▲</button>
                <button id={stopButtonId('down', stop)} type="button" onClick={() => onMove(i, +1)} disabled={i === stops.length - 1} aria-label={`Move ${name} down`}>▼</button>
                <button id={stopButtonId('remove', stop)} type="button" onClick={() => onRemove(i)} aria-label={`Remove ${name}`}>✕</button>
              </div>
              {showTimes && (
                <div className="stop-time">
                  {/* Screen readers hear "Arrive by, stop 1, JKB 3106", so each box is named. */}
                  <label htmlFor={timeId}>Arrive by<span className="visually-hidden">, {name}</span></label>
                  <input id={timeId} type="time" value={arriveBy[stop.key] ?? ''} onChange={(e) => onArriveBy(stop.key, e.target.value)} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {warning && <p className="warning" role="alert">{warning}</p>}
    </section>
  );
}
