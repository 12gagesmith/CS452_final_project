// The map (spec §9). OpenFreeMap's "liberty" style draws the base map with no API key,
// and brings its own attribution. On top, in drawing order: the floor plans for the current
// level, the route (the faded parts, then the bold ones on top), and the stop markers.
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useMemo } from 'react';
import Map, { Layer, Marker, Source } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { splitRoute } from '../lib/route.js';
import { markersFor } from '../lib/stops.js';

// MapLibre 6 looks for its worker file next to its own script, but Vite moves that script
// (to node_modules/.vite in development, and into one bundle in a build), so the worker
// isn't found. `?url` makes Vite serve the worker file and give its URL, which we pass on.
setWorkerUrl(workerUrl);

const BYU = { longitude: -111.6493, latitude: 40.2518, zoom: 16 };
const BASE_MAP = 'https://tiles.openfreemap.org/styles/liberty';
const ROUTE_COLOR = '#0062B8';  // spec §9
const ROUND = { 'line-cap': 'round', 'line-join': 'round' };  // smooth corners where lines meet

/**
 * @param ref  App uses it to move the map (flyTo, fitBounds)
 * @param floorPlans  one FeatureCollection with every floor of the stops' buildings
 * @param level  the floor being shown, or null before any room is found
 * @param route  the route's FeatureCollection, or null with fewer than 2 stops
 * @param step  the only step to draw in bold, or null for every step on this floor
 * @param stops  the rooms, in order
 */
export default function MapView({ ref, floorPlans, level, route, step, stops }) {
  // MapLibre's filter syntax: keep features whose "level" property equals the current level.
  const onLevel = ['==', ['get', 'level'], level];
  const split = useMemo(() => route && splitRoute(route, level, step), [route, level, step]);
  const markers = useMemo(() => markersFor(stops), [stops]);

  return (
    <Map ref={ref} initialViewState={BYU} mapStyle={BASE_MAP} style={{ width: '100%', height: '100%' }}>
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

      {/* Markers are HTML on top of the map. The stop list already reads them out, so
          screen readers skip these copies. */}
      {markers.map((m) => (
        <Marker key={m.room_id} longitude={m.lng} latitude={m.lat} anchor="center">
          <div className={m.level === level ? 'stop-marker' : 'stop-marker dimmed'} title={m.title} aria-hidden="true">
            {m.label}
          </div>
        </Marker>
      ))}
    </Map>
  );
}
