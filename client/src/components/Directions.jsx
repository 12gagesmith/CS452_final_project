// The route as text (spec §1: directions are also text, for screen readers). A total, then a
// heading per leg with its steps under it. Clicking a step shows its floor on the map.
// A leg that couldn't be routed sits in its place, with the server's reason in red.
import { directionsFor, feet } from '../lib/directions.js';
import { floorName } from '../lib/floors.js';
import { plannedFor } from '../lib/trip.js';

// Separators drawn as symbols, which screen readers would read out as "right arrow" or
// "middle dot". Each one shows the symbol and gives screen readers a word instead.
const To = () => <><span aria-hidden="true"> → </span><span className="visually-hidden"> to </span></>;
const Dot = () => <><span aria-hidden="true"> · </span><span className="visually-hidden">, </span></>;
const Stats = ({ meters, minutes }) => <>{feet(meters)}<Dot />{minutes} min</>;

/**
 * @param answer  POST /api/route's answer
 * @param onStep  called with a step's level when it's clicked
 */
export default function Directions({ answer, onStep }) {
  const { total, legs } = directionsFor(answer);

  return (
    <section className="directions" aria-labelledby="directions-heading">
      <h2 id="directions-heading">Directions</h2>
      {/* The day and time the server planned for: its "now" when none was picked. */}
      <p className="planned">Planned for {plannedFor(answer.trip)}</p>
      {total && (
        <p className="total"><strong>{total.label}:</strong> <Stats {...total} /></p>
      )}

      {legs.map((leg) => (
        <div key={leg.leg} className="leg">
          <h3>
            {leg.from}<To />{leg.to}
            {!leg.failed && <><Dot /><Stats {...leg} /></>}
          </h3>
          {leg.failed ? (
            <p className="warning"><span aria-hidden="true">⚠ </span>{leg.failed}</p>
          ) : (
            <ol className="steps">
              {/* The steps never change order, so their position is a safe key. A leg can
                  repeat a step's text, such as two flights to the same floor. */}
              {leg.steps.map((step, i) => (
                <li key={i}>
                  <button type="button" className="step" title={`Show ${floorName(step.level).toLowerCase()}`} onClick={() => onStep(step.level)}>
                    {step.text}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
    </section>
  );
}
