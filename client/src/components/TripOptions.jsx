// When the trip is, and whether to avoid stairs. "When" reads "Now" until a day is picked;
// then a time box appears, filled in with the current Provo time.
import { DAYS, provoNow } from '../lib/trip.js';

/**
 * @param trip  null for now, or { day_of_week, time }
 * @param onTrip  called with the new trip
 * @param avoidStairs  whether the route keeps to elevators and ramps
 * @param onAvoidStairs  called with true or false
 */
export default function TripOptions({ trip, onTrip, avoidStairs, onAvoidStairs }) {
  function pickDay(value) {
    if (value === 'now') return onTrip(null);
    // Changing from one day to another keeps the time already chosen.
    onTrip({ day_of_week: Number(value), time: trip ? trip.time : provoNow().time });
  }

  return (
    // A fieldset groups the controls; screen readers hear "Trip options" on entering it.
    <fieldset className="trip-options">
      <legend className="visually-hidden">Trip options</legend>
      <div className="when-row">
        <label htmlFor="trip-day">When</label>
        <select id="trip-day" value={trip ? trip.day_of_week : 'now'} onChange={(e) => pickDay(e.target.value)}>
          <option value="now">Now</option>
          {DAYS.map((day, i) => <option key={day} value={i}>{day}</option>)}
        </select>
        {trip && (
          <>
            <label htmlFor="trip-time" className="visually-hidden">Time</label>
            <input id="trip-time" type="time" value={trip.time} onChange={(e) => onTrip({ ...trip, time: e.target.value })} />
          </>
        )}
      </div>
      <label className="check">
        <input type="checkbox" checked={avoidStairs} onChange={(e) => onAvoidStairs(e.target.checked)} />
        Avoid stairs
      </label>
    </fieldset>
  );
}
