// The map (spec §9). OpenFreeMap's "liberty" style draws the base map with no API key,
// and brings its own attribution. On top, in drawing order: the floor plans for the current
// level, the route (the faded parts, then the bold ones on top), the dashed lines from each
// pin to the path it joins, and the stop markers. Pins are navy teardrops you can drag.
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useMemo } from 'react';
import Map, { Layer, Marker, Source } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { splitRoute } from '../lib/route.js';
import { isPin, markersFor } from '../lib/stops.js';

// MapLibre 6 looks for its worker file next to its own script, but Vite moves that script
// (to node_modules/.vite in development, and into one bundle in a build), so the worker
// isn't found. `?url` makes Vite serve the worker file and give its URL, which we pass on.
setWorkerUrl(workerUrl);

const BYU = { longitude: -111.6493, latitude: 40.2518, zoom: 16 };
const BASE_MAP = 'https://tiles.openfreemap.org/styles/liberty';
const ROUTE_COLOR = '#0062B8';  // spec §9
const ROUND = { 'line-cap': 'round', 'line-join': 'round' };  // smooth corners where lines meet
const DASHED = { 'line-color': ROUTE_COLOR, 'line-width': 2, 'line-dasharray': [2, 2] };  // in line widths

/**
 * A straight line from each pin to the node where it joins the walking paths. A pin whose node
 * isn't known (yet) gets none.
 * @param stops  every stop; only the pins are used
 * @param pinNodes  { [stop key]: { lng, lat } } from GET /api/pins/nearest
 */
function gapLines(stops, pinNodes) {
  const features = stops
    .filter((s) => isPin(s) && pinNodes[s.key])
    .map((s) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[s.lng, s.lat], [pinNodes[s.key].lng, pinNodes[s.key].lat]] },
    }));
  return { type: 'FeatureCollection', features };
}

/** A pin's marker: a navy teardrop with its stop number, its point at the bottom on the spot. */
function PinShape({ label, title }) {
  return (
    <svg className="pin-marker" width="30" height="40" viewBox="-1 -1 30 40" aria-hidden="true">
      <title>{title}</title>
      <path d="M14 0C6.3 0 0 6.3 0 14c0 10 14 24 14 24s14-14 14-24C28 6.3 21.7 0 14 0z" />
      <text x="14" y="14">{label}</text>
    </svg>
  );
}

/**
 * @param ref  App uses it to move the map (flyTo, fitBounds)
 * @param floorPlans  one FeatureCollection with every floor of the stops' buildings
 * @param level  the floor being shown, or null before any room is found
 * @param route  the route's FeatureCollection, or null with fewer than 2 stops
 * @param step  the only step to draw in bold, or null for every step on this floor
 * @param stops  the stops, in order: rooms and pins
 * @param pinNodes  where each pin joins the paths, by stop key, for the dashed lines
 * @param dropping  drop mode is on: the cursor is a crosshair, and a click drops a pin
 * @param onDrop  called with { lng, lat } where the map was clicked in drop mode
 * @param onPinMove  called with (stop key, { lng, lat }) when a pin is let go after a drag.
 *   Resolves to false if the spot was refused, and the pin goes back where it was.
 */
export default function MapView({ ref, floorPlans, level, route, step, stops, pinNodes, dropping, onDrop, onPinMove }) {
  // MapLibre's filter syntax: keep features whose "level" property equals the current level.
  const onLevel = ['==', ['get', 'level'], level];
  const split = useMemo(() => route && splitRoute(route, level, step), [route, level, step]);
  const gaps = useMemo(() => gapLines(stops, pinNodes), [stops, pinNodes]);
  const markers = useMemo(() => markersFor(stops), [stops]);

  /**
   * A pin was let go. If the new spot is refused, the marker is put back by hand: the stops
   * didn't change, so React has no reason to draw it again in its old place.
   * @param marker  the pin's marker, from markersFor: its pinKey, and the spot it came from
   * @param e  react-map-gl's drag event: lngLat is the new spot, target the MapLibre marker
   */
  async function handleDragEnd(marker, e) {
    const { lng, lat } = e.lngLat;
    const moved = await onPinMove(marker.pinKey, { lng, lat });
    if (!moved) e.target.setLngLat([marker.lng, marker.lat]);
  }

  return (
    <Map ref={ref} initialViewState={BYU} mapStyle={BASE_MAP} style={{ width: '100%', height: '100%' }}
      cursor={dropping ? 'crosshair' : undefined}
      onClick={dropping ? (e) => onDrop({ lng: e.lngLat.lng, lat: e.lngLat.lat }) : undefined}>
      <Source id="floors" type="geojson" data={floorPlans}>
        {/* A light fill hides the base map's building underneath, so the rooms read clearly. */}
        <Layer id="floor-fill" type="fill" filter={onLevel} paint={{ 'fill-color': '#ffffff', 'fill-opacity': 0.85 }} />
        <Layer id="floor-line" type="line" filter={onLevel} paint={{ 'line-color': '#5b6770', 'line-width': 1 }} />
      </Source>

      {split && (
        <>
          <Source id="route-faded" type="geojson" data={split.faded}>
            <Layer id="route-faded" type="line" layout={ROUND}
              paint={{ 'line-color': ROUTE_COLOR, 'line-width': 3, 'line-opacity': 0.3 }} />
          </Source>
          <Source id="route-bold" type="geojson" data={split.bold}>
            <Layer id="route-bold" type="line" layout={ROUND}
              paint={{ 'line-color': ROUTE_COLOR, 'line-width': 5 }} />
          </Source>
        </>
      )}

      <Source id="pin-gaps" type="geojson" data={gaps}>
        <Layer id="pin-gaps" type="line" paint={DASHED} />
      </Source>

      {/* Markers are HTML on top of the map. The stop list already reads them out, so
          screen readers skip these copies. A pin's point is its bottom, so it's anchored
          there, and it's never dimmed: it's outdoors, on every floor. */}
      {markers.map((m) => (m.pinKey ? (
        <Marker key={m.id} longitude={m.lng} latitude={m.lat} anchor="bottom" draggable
          onDragEnd={(e) => handleDragEnd(m, e)}>
          <PinShape label={m.label} title={m.title} />
        </Marker>
      ) : (
        <Marker key={m.id} longitude={m.lng} latitude={m.lat} anchor="center">
          <div className={m.level === level ? 'stop-marker' : 'stop-marker dimmed'} title={m.title} aria-hidden="true">
            {m.label}
          </div>
        </Marker>
      )))}
    </Map>
  );
}
