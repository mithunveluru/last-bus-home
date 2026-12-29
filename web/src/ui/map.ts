import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AttributionControl,
  type CanvasSource,
  type GeoJSONSource,
  LngLatBounds,
  type MapMouseEvent,
  MercatorCoordinate,
  Map as MapLibre,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
} from 'maplibre-gl';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { clockTime } from '../engine/reach.ts';
import type { Network } from '../engine/network.ts';
import { departureAt, STEP_COUNT } from '../engine/sweep.ts';
import type { Point } from '../engine/types.ts';
import type { Frame, Ready } from '../worker/messages.ts';
import { byId } from './dom.ts';
import { clock } from './format.ts';
import { REGION, type View } from './link.ts';
import { animate, easeOut, still } from './motion.ts';
import { type Change, createPainter, type Painter } from './painter.ts';
import { tidyName } from './places.ts';
import type { RouteShape } from './route.ts';
import {
  ACCENT,
  FIRST_BUS,
  FIRST_LABEL_LAYER,
  FIRST_LAYER_OVER_REACH,
  INK,
  LAND,
  paperStyle,
  STREET_COLOUR,
  STREET_GONE,
} from './style.ts';

setWorkerUrl(mapWorkerUrl);

const NUDGE_PX = 24;
const NUDGE_SETTLE_MS = 300;
const HIT_PX = 6;
const STOPS_FROM_ZOOM = 12;
const CLOSE_ZOOM = 13;
const GLIDE_MS = 420;
const TRAVEL_MS = 1100;
/** OpenStreetMap lets the credit fold up to its button after this long. */
const CREDIT_MS = 5000;
const MARGIN = 28;
/** For a single place, with the parts of town around it. */
const AROUND_ZOOM = 12;
/** Less map than this cannot frame anything. */
const SMALLEST_PX = 60;
/** With longer gaps between frames than this, travelling to a route only holds up the page. */
const SLOW_MS = 80;
/** Room beyond the region, so that places at its edge can still be centred. */
const SLACK = 0.6;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ReachMap {
  showStops(ready: Ready): void;
  /** Colours the bus network by the last step at which each link is in reach. */
  showStreets(last: Int8Array): void;
  /** Draws a frame. `steadyMs` is the time to the next one during playback. */
  show(frame: Frame, view: View, steadyMs?: number): void;
  movePin(point: Point): void;
  /** Frames everything in reach. */
  frame(): boolean;
  /** Moves to a place and says whether it can be reached. */
  visit(stops: number[]): void;
  /** Whether the pin can be seen and moved, and whether the reach gives way to a plain city. */
  setMode(mode: { pin: boolean; quiet: boolean }): void;
  /** Draws a way home, or nothing, and frames it in what the page leaves free. */
  showRoute(shape: RouteShape | undefined): void;
}

function clampToRegion({ lat, lon }: Point): Point {
  return {
    lat: Math.min(Math.max(lat, REGION.south), REGION.north),
    lon: Math.min(Math.max(lon, REGION.west), REGION.east),
  };
}

export async function createMap(
  start: Point,
  onPin: (point: Point) => void,
  onBasemap: (available: boolean) => void,
  /** How much of each side of the map is hidden behind the page. */
  insets: () => Insets,
  /** A tap while the pin is put away. */
  onTap: (point: Point) => void,
): Promise<ReachMap> {
  const map = new MapLibre({
    container: 'map',
    style: paperStyle,
    center: [start.lon, start.lat],
    zoom: 10.4,
    attributionControl: false,
    minZoom: 8.5,
    maxZoom: 16,
    maxBounds: [REGION.west - SLACK, REGION.south - SLACK, REGION.east + SLACK, REGION.north + SLACK],
    dragRotate: false,
    pitchWithRotate: false,
    fadeDuration: still ? 0 : 200,
  });
  map.setPadding(insets());
  map.on('resize', () => map.setPadding(insets()));
  map.touchZoomRotate.disableRotation();
  map.addControl(new AttributionControl({ compact: true }), 'bottom-left');
  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-left');
  let basemapSeen = false;
  map.on('error', () => {
    // A stray missing tile is not worth a warning once the map has shown up.
    if (!basemapSeen) onBasemap(false);
  });
  map.on('sourcedata', (event) => {
    if (basemapSeen || event.sourceId !== 'basemap' || !event.tile) return;
    basemapSeen = true;
    onBasemap(true);
    setTimeout(() => {
      creditRead = true;
      foldCredit();
    }, CREDIT_MS);
  });

  const pinElement = byId('pin');
  pinElement.hidden = false;
  const pin = new Marker({ element: pinElement, draggable: true, anchor: 'bottom' })
    .setLngLat([start.lon, start.lat])
    .addTo(map);

  let stopGliding: () => void = () => undefined;
  const glideTo = (to: Point) => {
    stopGliding();
    const from = pin.getLngLat();
    stopGliding = animate(GLIDE_MS, easeOut, (t) =>
      pin.setLngLat([from.lng + (to.lon - from.lng) * t, from.lat + (to.lat - from.lat) * t]),
    );
  };
  const inView = ({ lat, lon }: Point) => {
    const { x, y } = map.project([lon, lat]);
    const { top, right, bottom, left } = insets();
    const { clientWidth, clientHeight } = map.getContainer();
    // The pin stands on its point, so all of it has to fit above.
    const { offsetWidth, offsetHeight } = pinElement;
    return (
      x > left + offsetWidth / 2 && x < clientWidth - right - offsetWidth / 2 &&
      y > top + offsetHeight && y < clientHeight - bottom
    );
  };

  let pinShown = true;
  let quiet = false;
  let creditRead = false;
  /** On a phone the credit would lie over the start of the way home. */
  const foldCredit = () => {
    if (!quiet || !creditRead) return;
    map.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
  };
  /** Where the rider left their own map. */
  let camera: { center: [number, number]; zoom: number } | undefined;

  const place = (point: Point) => {
    const inside = clampToRegion(point);
    glideTo(inside);
    onPin(inside);
  };
  const pinPoint = (): Point => {
    const { lat, lng } = pin.getLngLat();
    return { lat, lon: lng };
  };
  pin.on('dragstart', () => stopGliding());
  pin.on('dragend', () => place(pinPoint()));
  map.on('click', (event) => {
    if (pinElement.contains(event.originalEvent.target as Node)) return;
    const point = { lat: event.lngLat.lat, lon: event.lngLat.lng };
    if (pinShown) place(point);
    else onTap(clampToRegion(point));
  });

  let settle = 0;
  pinElement.addEventListener('keydown', (event) => {
    const moves: Record<string, [number, number]> = {
      ArrowUp: [0, -NUDGE_PX],
      ArrowDown: [0, NUDGE_PX],
      ArrowLeft: [-NUDGE_PX, 0],
      ArrowRight: [NUDGE_PX, 0],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    stopGliding();
    const at = map.project(pin.getLngLat());
    const next = map.unproject([at.x + move[0], at.y + move[1]]);
    pin.setLngLat(next);
    if (!inView({ lat: next.lat, lon: next.lng })) map.panTo(next);
    clearTimeout(settle);
    settle = window.setTimeout(() => place(pinPoint()), NUDGE_SETTLE_MS);
  });

  await new Promise<void>((resolve) => {
    if (map.isStyleLoaded()) resolve();
    else map.once('style.load', () => resolve());
  });

  let painter: Painter | undefined;
  let toCell: (point: Point) => { x: number; y: number } = () => ({ x: 0, y: 0 });
  let names: string[] = [];
  let positions: Pick<Ready, 'lat' | 'lon'> = { lat: new Float64Array(0), lon: new Float64Array(0) };
  let shown: { frame: Frame; view: View } | undefined;
  let reachable = new Uint8Array(0);

  /** Skipped while stops are too small to draw, because thousands of updates are not free. */
  function markReachableStops() {
    if (!shown || map.getZoom() < STOPS_FROM_ZOOM) return;
    shown.frame.travel.forEach((travel, stop) => {
      const now = travel === Infinity ? 0 : 1;
      if (now === reachable[stop]) return;
      reachable[stop] = now;
      map.setFeatureState({ source: 'stops', id: stop }, { reachable: now === 1 });
    });
  }

  let network: Network | undefined;
  let goneBefore = 0;

  /**
   * Streets are grouped into one feature per step, so moving the slider flips the state of a few
   * features instead of rebuilding thousands of lines.
   */
  function markGoneStreets(step: number) {
    for (let last = 0; last < STEP_COUNT; last++) {
      const gone = last < step;
      if (gone !== last < goneBefore) map.setFeatureState({ source: 'streets', id: last }, { gone });
    }
    goneBefore = step;
  }

  const gone = ['boolean', ['feature-state', 'gone'], false];
  /** Close in, straight links stray from the road, so they give way to stops and streets. */
  const visible = (when: [number, number]) =>
    ['interpolate', ['linear'], ['zoom'], 13, ['case', gone, ...when], 15, ['case', gone, ...when.map((v) => v * 0.3)]] as never;

  function addStreets() {
    map.addSource('streets', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const width = (thin: number, thick: number) =>
      ['interpolate', ['linear'], ['zoom'], 9, thin * 0.6, 11, thin, 15, thick] as never;
    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
    map.addLayer(
      {
        id: 'streets-gone',
        type: 'line',
        source: 'streets',
        layout,
        paint: {
          'line-color': STREET_GONE,
          'line-width': width(1, 2),
          'line-opacity': visible([1, 0]),
        },
      },
      FIRST_LABEL_LAYER,
    );
    map.addLayer(
      {
        id: 'streets',
        type: 'line',
        source: 'streets',
        // The streets that last longest go on top.
        layout: { ...layout, 'line-sort-key': ['get', 'last'] },
        paint: {
          'line-color': STREET_COLOUR,
          'line-width': width(2.6, 5),
          'line-opacity': visible([0, 1]),
        },
      },
      FIRST_LABEL_LAYER,
    );
  }

  /** The reach, its streets and its stops step back while a way home is on the map. */
  function applyQuiet() {
    if (!map.getLayer('streets')) return;
    for (const layer of ['reach', 'stops', 'streets']) {
      map.setLayoutProperty(layer, 'visibility', quiet ? 'none' : 'visible');
    }
    map.setPaintProperty('streets-gone', 'line-opacity', quiet ? 1 : visible([1, 0]));
  }

  /** Every street of the network, as one step, for a city without a reach. */
  function showPlainStreets() {
    if (network) drawStreets(new Int8Array(network.from.length));
  }

  let route: RouteShape | undefined;
  const NOTHING = { type: 'FeatureCollection' as const, features: [] };
  map.addSource('way-home', { type: 'geojson', data: NOTHING });

  function addRoute() {
    const kind = (...kinds: string[]) => ['match', ['get', 'kind'], kinds, true, false] as never;
    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
    const width = (extra: number) => ['interpolate', ['linear'], ['zoom'], 9, 3 + extra, 13, 5 + extra] as never;
    map.addLayer({
      id: 'way-edge', type: 'line', source: 'way-home', filter: kind('first', 'later'), layout,
      paint: { 'line-color': LAND, 'line-width': width(4) },
    });
    map.addLayer({
      id: 'way-bus', type: 'line', source: 'way-home', filter: kind('first', 'later'), layout,
      paint: {
        'line-color': ['match', ['get', 'kind'], 'first', FIRST_BUS, ACCENT] as never,
        'line-width': width(0),
      },
    });
    map.addLayer({
      id: 'way-walk', type: 'line', source: 'way-home', filter: kind('walk'), layout,
      paint: { 'line-color': INK, 'line-width': 4, 'line-dasharray': [0, 2] },
    });
    map.addLayer({
      id: 'way-ends', type: 'circle', source: 'way-home', filter: kind('stop', 'home'),
      paint: {
        'circle-radius': 6,
        'circle-color': '#ffffff',
        'circle-stroke-width': 2.5,
        'circle-stroke-color': ['match', ['get', 'kind'], 'home', ACCENT, INK] as never,
      },
    });
    map.addLayer({
      id: 'way-names', type: 'symbol', source: 'way-home', filter: kind('stop', 'home'),
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 14,
        'text-max-width': 9,
        'text-variable-anchor-offset': [
          'match', ['get', 'line'],
          'east', ['literal', ['right', [-0.9, 0], 'top', [0, 0.6], 'bottom', [0, -0.6], 'left', [0.9, 0]]],
          ['literal', ['left', [0.9, 0], 'right', [-0.9, 0], 'top', [0, 0.6], 'bottom', [0, -0.6]]],
        ] as never,
        'text-justify': 'auto',
      },
      paint: { 'text-color': INK, 'text-halo-color': LAND, 'text-halo-width': 2 },
    });
  }
  addRoute();

  function drawStreets(last: Int8Array) {
    if (!network) return;
    const { from, to, hubLat, hubLon } = network;
    const lines = Array.from({ length: STEP_COUNT }, (): [number, number][][] => []);
    last.forEach((step, link) => {
      if (step < 0) return;
      const [a, b] = [from[link], to[link]];
      lines[step].push([
        [hubLon[a], hubLat[a]],
        [hubLon[b], hubLat[b]],
      ]);
    });
    map.getSource<GeoJSONSource>('streets')?.setData({
      type: 'FeatureCollection',
      features: lines.map((coordinates, step) => ({
        type: 'Feature',
        id: step,
        properties: { last: step },
        geometry: { type: 'MultiLineString', coordinates },
      })),
    });
  }

  function frameRoute() {
    map.setPadding(insets());
    const spots = [...(route?.lines.flatMap(({ path }) => path) ?? []), ...(route?.marks.map(({ at }) => at) ?? [])];
    if (spots.length === 0) return;
    const { top, right, bottom, left } = insets();
    const { clientWidth, clientHeight } = map.getContainer();
    const [wide, high] = [clientWidth - left - right, clientHeight - top - bottom];
    if (wide < SMALLEST_PX || high < SMALLEST_PX) return;
    const bounds = spots.reduce((all, at) => all.extend(at), new LngLatBounds(spots[0], spots[0]));
    // The names at the ends need room beside them.
    const go = (animate: boolean) => map.fitBounds(bounds, {
      padding: { top: Math.min(MARGIN, high / 6), bottom: Math.min(MARGIN, high / 6), left: Math.min(90, wide / 5), right: Math.min(90, wide / 5) },
      maxZoom: spots.length > 1 ? CLOSE_ZOOM : AROUND_ZOOM, duration: TRAVEL_MS, animate,
    });
    const smooth = !still && pace < SLOW_MS;
    // Halved so that one slow spell is not held against the device for good.
    pace /= 2;
    lastFrame = undefined;
    arrive = smooth ? () => go(false) : undefined;
    go(smooth);
  }

  /** Running average of the time between frames while travelling to a route. */
  let pace = 0;
  let lastFrame: number | undefined;
  let arrive: (() => void) | undefined;
  map.on('moveend', () => (arrive = undefined));
  map.on('render', () => {
    if (!arrive) return;
    const now = performance.now();
    if (lastFrame !== undefined) pace += (now - lastFrame - pace) * 0.35;
    lastFrame = now;
    if (pace < SLOW_MS) return;
    const finish = arrive;
    arrive = undefined;
    finish();
  });

  const popup = new Popup({ closeButton: false, closeOnClick: true, offset: 10 });

  function statusOf(stop: number, { frame, view }: { frame: Frame; view: View }): string {
    const travel = frame.travel[stop];
    if (travel === Infinity) return 'out of reach at this time';
    const time = clock(clockTime(view.mode, departureAt(frame.step), view.maxTravel, travel));
    return view.mode === 'leave' ? `there by ${time}` : `be here by ${time}`;
  }

  function addTooltip() {
    let hovering = false;
    map.on('mousemove', (event: MapMouseEvent) => {
      const { x, y } = event.point;
      const [feature] = map.queryRenderedFeatures(
        [[x - HIT_PX, y - HIT_PX], [x + HIT_PX, y + HIT_PX]],
        { layers: ['stops'] },
      );
      if (!feature || !shown) {
        if (hovering) popup.remove();
        hovering = false;
        return;
      }
      hovering = true;
      const stop = Number(feature.id);
      // setText never parses markup, which matters because names come from the feed.
      const label = `${tidyName(names[stop])}, ${statusOf(stop, shown)}`;
      popup.setLngLat([positions.lon[stop], positions.lat[stop]]).setText(label).addTo(map);
    });
  }

  return {
    showStops(ready) {
      names = ready.names;
      positions = ready;
      reachable = new Uint8Array(names.length);
      const { west, south, east, north } = ready.bounds;
      const reach = createPainter(ready.width, ready.height, (moving) => {
        const source = map.getSource<CanvasSource>('reach');
        // The map copies the canvas on every frame while playing, and once more on pause.
        source?.play();
        if (!moving) source?.pause();
        map.triggerRepaint();
      });
      painter = reach;
      toCell = ({ lat, lon }) => {
        const [low, high, here] = [south, north, lat].map((l) => MercatorCoordinate.fromLngLat([0, l]).y);
        return {
          x: ((lon - west) / (east - west)) * ready.width,
          y: ((here - high) / (low - high)) * ready.height,
        };
      };
      map.addSource('reach', {
        type: 'canvas',
        canvas: reach.canvas,
        animate: false,
        coordinates: [[west, north], [east, north], [east, south], [west, south]],
      });
      map.addLayer(
        {
          id: 'reach',
          type: 'raster',
          source: 'reach',
          paint: {
            'raster-fade-duration': 0,
            // Close in, the streets matter more than the shading.
            'raster-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.9, 15, 0.45],
          },
        },
        FIRST_LAYER_OVER_REACH,
      );
      network = ready.network;
      addStreets();
      const features = names.map((_, stop) => ({
        type: 'Feature' as const,
        id: stop,
        properties: {},
        geometry: { type: 'Point' as const, coordinates: [ready.lon[stop], ready.lat[stop]] },
      }));
      map.addSource('stops', { type: 'geojson', data: { type: 'FeatureCollection', features } });
      const isReachable = ['boolean', ['feature-state', 'reachable'], false];
      map.addLayer(
        {
          id: 'stops',
          type: 'circle',
          source: 'stops',
          minzoom: STOPS_FROM_ZOOM,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 1.6, 15, 5],
            'circle-color': ['case', isReachable, '#ffffff', STREET_GONE] as never,
            'circle-stroke-color': ['case', isReachable, INK, '#ffffff'] as never,
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 15, 2],
          },
        },
        FIRST_LABEL_LAYER,
      );
      addTooltip();
      map.on('zoom', markReachableStops);
      applyQuiet();
      if (quiet) showPlainStreets();
    },

    showStreets: drawStreets,

    show(frame, view, steadyMs) {
      const old = shown;
      shown = { frame, view: { ...view } };
      const moved = !old || old.view.lat !== view.lat || old.view.lon !== view.lon;
      let change: Change = { kind: 'blend', ms: 180, steady: false };
      if (moved) change = { kind: 'bloom', ...toCell(view) };
      // Slightly longer than the gap between frames, so the picture never waits for the next one.
      else if (steadyMs) change = { kind: 'blend', ms: steadyMs * 1.15, steady: true };
      else if (old.frame.id !== frame.id) change = { kind: 'blend', ms: 600, steady: false };
      painter?.paint(frame.pixels, change);
      markGoneStreets(frame.step);
      markReachableStops();
    },

    movePin(point) {
      glideTo(point);
      if (!inView(point)) {
        map.easeTo({ center: [point.lon, point.lat], duration: TRAVEL_MS, animate: !still });
      }
    },

    frame() {
      const { top, bottom } = insets();
      if (!shown || map.getContainer().clientHeight - top - bottom < SMALLEST_PX) return false;
      const { lat, lon } = shown.view;
      const bounds = new LngLatBounds([lon, lat], [lon, lat]);
      shown.frame.travel.forEach((travel, stop) => {
        if (travel !== Infinity) bounds.extend([positions.lon[stop], positions.lat[stop]]);
      });
      map.fitBounds(bounds, { padding: MARGIN, maxZoom: CLOSE_ZOOM, animate: false });
      return true;
    },

    visit(stops) {
      if (!shown) return;
      const { frame } = shown;
      const best = stops.reduce((a, b) => (frame.travel[b] < frame.travel[a] ? b : a));
      const at: [number, number] = [positions.lon[best], positions.lat[best]];
      map.flyTo({ center: at, zoom: CLOSE_ZOOM, duration: TRAVEL_MS * 1.4, animate: !still });
      popup.setLngLat(at).setText(`${tidyName(names[best])}, ${statusOf(best, shown)}`).addTo(map);
    },

    setMode(mode) {
      if (shown && !quiet) camera = { center: map.getCenter().toArray(), zoom: map.getZoom() };
      const back = quiet && !mode.quiet;
      pinShown = mode.pin;
      pinElement.hidden = !mode.pin;
      if (quiet !== mode.quiet) {
        quiet = mode.quiet;
        popup.remove();
        applyQuiet();
        if (quiet) showPlainStreets();
        foldCredit();
      }
      map.setPadding(insets());
      if (back && camera) map.jumpTo(camera);
    },

    showRoute(shape) {
      route = shape;
      map.getSource<GeoJSONSource>('way-home')?.setData({
        type: 'FeatureCollection',
        features: [
          ...(shape?.lines ?? []).map(({ kind, path }) => ({
            type: 'Feature' as const, properties: { kind }, geometry: { type: 'LineString' as const, coordinates: path },
          })),
          ...(shape?.marks ?? []).map(({ kind, at, label, line = 'west' }) => ({
            type: 'Feature' as const, properties: { kind, label, line }, geometry: { type: 'Point' as const, coordinates: at },
          })),
        ],
      });
      // Beside a reach it is only a mark, and the reach decides what is in view.
      if (quiet) frameRoute();
      else map.setPadding(insets());
    },
  };
}
