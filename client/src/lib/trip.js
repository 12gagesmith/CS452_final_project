// The trip's day and time (spec §6). The app keeps trip = null for "now", or
// { day_of_week, time } once a day is picked: day 0 is Sunday and time is "HH:MM", or ""
// when the time box is emptied. Times are Provo's, whatever the device's time zone.

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const provoClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Denver',
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',  // "09:41" and "17:05", the format <input type="time"> and the API use
});

/** The current day and time in Provo, to fill in the time box when a day is picked. */
export function provoNow(date = new Date()) {
  const parts = Object.fromEntries(provoClock.formatToParts(date).map((p) => [p.type, p.value]));
  return { day_of_week: DAYS.indexOf(parts.weekday), time: `${parts.hour}:${parts.minute}` };
}

/**
 * The trip's part of the route request. Anything left out, the server fills in with now
 * in Provo: both for "now", or just the time when the time box is empty.
 */
export function tripFields(trip) {
  if (!trip) return {};
  return trip.time ? { day_of_week: trip.day_of_week, time: trip.time } : { day_of_week: trip.day_of_week };
}

/** The answer's trip, for the directions: "Monday at 9:41 AM, avoiding stairs". */
export function plannedFor({ day_of_week, time, avoid_stairs }) {
  const [hour, minute] = time.split(':').map(Number);
  const clock = `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
  return `${DAYS[day_of_week]} at ${clock}${avoid_stairs ? ', avoiding stairs' : ''}`;
}
