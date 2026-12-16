// The whole app. It holds the state, and the components show it and report changes.
import { useEffect, useMemo, useRef, useState } from 'react';
import Directions from './components/Directions.jsx';
import FloorSwitcher from './components/FloorSwitcher.jsx';
import MapView from './components/MapView.jsx';
import SavedPlans from './components/SavedPlans.jsx';
import SearchBox from './components/SearchBox.jsx';
import StartHint from './components/StartHint.jsx';
import StopList from './components/StopList.jsx';
import TripOptions from './components/TripOptions.jsx';
import { getBuildings, getFloorPlans, getRoute } from './lib/api.js';
import { levelsOf, mergeFloorPlans } from './lib/floors.js';
import { routeSummary } from './lib/directions.js';
import { boundsOf, splitRoute, viewOfStep } from './lib/route.js';
import { useAuth } from './lib/auth.js';
import { useFocusLater } from './lib/focus.js';
import { fromPlan, tripForPlan } from './lib/plans.js';
import { cantAdd, focusAfterMove, focusAfterRemove, MAX_STOPS, moveStop, removeStop, repeatWarning } from './lib/stops.js';
import { provoNow, tripFields } from './lib/trip.js';
import './App.css';

const ROOM_ZOOM = 19;  // close enough to see the rooms of one building
const FIT = { padding: 48, maxZoom: ROOM_ZOOM };  // room around a route, or one step of it, when the map fits it

export default function App() {
  const [stops, setStops] = useState([]);    // rooms from /api/rooms, each with a unique key
  // Class times by stop key, { "3f2a…": "09:00" }, for saved plans. Kept apart from the stops,
  // so typing a time doesn't change the stops and re-send the route request.
  const [arriveBy, setArriveBy] = useState({});
  const { user } = useAuth();
  const [level, setLevel] = useState(null);  // the floor shown on the map
  const [plans, setPlans] = useState({});    // floor plans by building code, kept once loaded
  const requested = useRef(new Set());       // buildings whose plans are loaded or loading
  const mapRef = useRef(null);
  const focusLater = useFocusLater();        // after a stop moves or goes, focus follows it

  // The buildings with indoor maps, for the hint before the first stop. If they can't be
  // loaded, the hint just leaves the list out: it's a nicety, not worth an error message.
  const [mapped, setMapped] = useState(null);
  useEffect(() => {
    getBuildings().then(setMapped).catch(() => {});
  }, []);

  // The trip options, set in TripOptions. They start as stairs allowed, now in Provo.
  const [avoidStairs, setAvoidStairs] = useState(false);
  const [trip, setTrip] = useState(null);    // null for now, or { day_of_week, time }

  // Only the stops' buildings are drawn, so removing a building's last stop hides its plans.
  const floorPlans = useMemo(() => mergeFloorPlans(plans, stops.map((s) => s.building)), [plans, stops]);
  const levels = useMemo(() => levelsOf(floorPlans), [floorPlans]);

  // The route request the current state calls for, as a string, or null when there's
  // nothing to route: fewer than 2 stops, or one room twice in a row (StopList warns).
  const canRoute = stops.length >= 2 && !repeatWarning(stops);
  const request = canRoute
    ? JSON.stringify({ room_ids: stops.map((s) => s.room_id), avoid_stairs: avoidStairs, ...tripFields(trip) })
    : null;

  // The latest answer, labelled with the request it answers.
  const [answer, setAnswer] = useState({ request: null, data: null, error: null });
  const fittedFor = useRef('');  // the room IDs the map was last fitted to
  const [attempt, setAttempt] = useState(0);  // counts Try again clicks, to resend the same request

  // Ask for a route whenever the request changes (new stops, avoid-stairs or trip time),
  // or Try again is clicked.
  useEffect(() => {
    if (!request) {
      fittedFor.current = '';  // so the next route fits, even for the same rooms as before
      return;
    }
    const body = JSON.parse(request);
    // If the request changes again before this answer comes back, the cleanup below
    // cancels it, so an old route can never replace a newer one.
    const controller = new AbortController();
    getRoute(body, controller.signal)
      .then((data) => {
        setAnswer({ request, data, error: null });
        // Fit the map only when the stops changed, not for avoid-stairs or a new time.
        // `stops` here are the ones this request was made for.
        const ids = body.room_ids.join();
        if (fittedFor.current !== ids) {
          fittedFor.current = ids;
          const bounds = boundsOf(data.route, stops);
          if (bounds) mapRef.current?.fitBounds(bounds, FIT);
        }
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;  // replaced by a newer request: nothing to show
        // No data: the old route no longer matches the stops, so it isn't left drawn.
        setAnswer({ request, data: null, error: err.message });
      });
    return () => controller.abort();
    // `stops` is listed because the fit uses it. It never sends an extra request: every change
    // to the stops changes their room IDs too, so request changes at the same moment.
  }, [request, attempt, stops]);

  // Worked out from the answer while rendering, instead of being kept in more state:
  const routing = request !== null && answer.request !== request;  // waiting for an answer
  const route = request ? answer.data : null;  // while waiting, the old route stays drawn
  const routeError = request && answer.request === request ? answer.error : null;

  // The step clicked in the directions, kept with the answer it's from. A new answer has
  // different steps, so it doesn't match, and the map goes back to the whole route.
  const [picked, setPicked] = useState({ answer: null, index: null });
  const pickedStep = route && picked.answer === route ? picked.index : null;

  /**
   * A step was clicked: show only its part of the route, or the whole route if it was already
   * showing. Either way the map moves to fit it, since it may be off the screen.
   */
  function handleStep(index) {
    const view = viewOfStep(route, index);
    // After a look at another floor, clicking the same step goes back to its floor first.
    const showing = index === pickedStep && level === view.level;
    setPicked({ answer: route, index: showing ? null : index });
    setLevel(view.level);
    const bounds = showing
      ? boundsOf(route.route, stops)
      : boundsOf(splitRoute(route.route, view.level, view.step).bold, []);
    // No bounds: a room behind the same door as the last one, so there's nowhere to move.
    if (bounds) mapRef.current?.fitBounds(bounds, FIT);
  }

  /** Try again: forget the failed answer, so it reads "Finding a route…", and resend. */
  function retry() {
    setAnswer({ request: null, data: null, error: null });
    setAttempt((n) => n + 1);
  }

  /** Loads a building's floor plans the first time. Returns an error message, or null. */
  async function loadFloorPlans(code) {
    if (requested.current.has(code)) return null;
    requested.current.add(code);
    try {
      const fc = await getFloorPlans(code);
      setPlans((loaded) => ({ ...loaded, [code]: fc }));
      return null;
    } catch {
      requested.current.delete(code);  // the next room found in this building tries again
      return `Couldn't load the ${code} floor plans. Try again in a moment.`;
    }
  }

  /** SearchBox found a room: show it, and add it as a stop if the rules allow. */
  async function handleFound(room) {
    const problem = cantAdd(stops, room);
    setLevel(room.level);
    // Fly to a first stop, or to a room that wasn't added. Otherwise the new route will
    // fit the map to itself (your choice for Phase 4), so one camera move each time.
    if (problem || stops.length === 0) {
      mapRef.current?.flyTo({ center: [room.lng, room.lat], zoom: ROOM_ZOOM });
    }
    if (!problem) setStops([...stops, { ...room, key: crypto.randomUUID() }]);
    const planError = await loadFloorPlans(room.building);
    return { added: !problem, message: problem ?? planError };
  }

  /**
   * SavedPlans opened a plan: show its stops, avoid-stairs setting and trip time (spec §2,
   * flow 5). The new route fits the map when it arrives, as for any new stops.
   * @returns an error message, or null
   */
  async function openPlan(plan) {
    const opened = fromPlan(plan);
    setStops(opened.stops);
    setArriveBy(opened.arriveBy);
    setAvoidStairs(plan.avoid_stairs);
    setTrip(tripForPlan(plan, provoNow()));
    setLevel(opened.stops[0].level);
    // Each building's floor plans, the first time it comes up.
    const buildings = [...new Set(opened.stops.map((s) => s.building))];
    const errors = await Promise.all(buildings.map(loadFloorPlans));
    return errors.find(Boolean) ?? null;
  }

  return (
    <div className="app">
      <main className="panel">
        <h1>Campus Room Router</h1>
        <SearchBox onFound={handleFound} full={stops.length >= MAX_STOPS} />
        {stops.length === 0 && <StartHint buildings={mapped} />}
        <TripOptions trip={trip} onTrip={setTrip} avoidStairs={avoidStairs} onAvoidStairs={setAvoidStairs} />
        <StopList
          stops={stops}
          onMove={(i, delta) => {
            focusLater(focusAfterMove(stops, i, delta));
            setStops(moveStop(stops, i, delta));
          }}
          onRemove={(i) => {
            focusLater(focusAfterRemove(stops, i));
            setStops(removeStop(stops, i));
          }}
          showTimes={Boolean(user)}
          arriveBy={arriveBy}
          onArriveBy={(key, time) => setArriveBy({ ...arriveBy, [key]: time })}
        />
        <SavedPlans stops={stops} arriveBy={arriveBy} avoidStairs={avoidStairs} onOpen={openPlan} />
        {/* Always in the page, so screen readers hear when a route is loading, ready or failed.
            "Route ready" is for screen readers only: everyone else sees the route appear. */}
        <p className={routeError ? 'route-status warning' : 'route-status'} aria-live="polite">
          {routing ? 'Finding a route…' : routeError}
          {!routing && route && <span className="visually-hidden">{routeSummary(route)}</span>}
        </p>
        {/* Outside the live region, so screen readers announce the message, not the button. */}
        {routeError && <button type="button" className="retry" onClick={retry}>Try again</button>}
        {route && <Directions answer={route} picked={pickedStep} level={level} onStep={handleStep} />}
      </main>
      <div className="map">
        <MapView ref={mapRef} floorPlans={floorPlans} level={level} route={route?.route ?? null}
          step={pickedStep === null ? null : viewOfStep(route, pickedStep).step} stops={stops} />
        <FloorSwitcher levels={levels} level={level} onChange={setLevel} />
      </div>
    </div>
  );
}
