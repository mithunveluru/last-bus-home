import 'maplibre-gl/dist/maplibre-gl.css';
import {
  type CanvasSource,
  type MapMouseEvent,
  Map as MapLibre,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
} from 'maplibre-gl';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { clockTime } from '../engine/reach.ts';
import { departureAt } from '../engine/sweep.ts';
import type { Point } from '../engine/types.ts';
import type { Frame, Ready } from '../worker/messages.ts';
import { byId } from './dom.ts';
import { clock } from './format.ts';
import { REGION, type View } from './link.ts';
import { FIRST_LABEL_LAYER, FIRST_ROAD_LAYER, nightStyle } from './style.ts';

setWorkerUrl(mapWorkerUrl);

const NUDGE_PX = 24;
const NUDGE_SETTLE_MS = 300;
const HIT_PX = 6;
const STOPS_FROM_ZOOM = 11;

export interface ReachMap {
  showStops(ready: Ready): void;
  show(frame: Frame, view: View): void;
  movePin(point: Point): void;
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
): Promise<ReachMap> {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = new MapLibre({
    container: 'map',
    style: nightStyle,
    center: [start.lon, start.lat],
    zoom: 10.4,
    minZoom: 8.5,
    maxZoom: 16,
    maxBounds: [REGION.west, REGION.south, REGION.east, REGION.north],
    dragRotate: false,
    pitchWithRotate: false,
    fadeDuration: still ? 0 : 200,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  let basemapSeen = false;
  map.on('error', () => {
    // A stray missing tile is not worth a warning once the map has shown up.
    if (!basemapSeen) onBasemap(false);
  });
  map.on('sourcedata', (event) => {
    if (basemapSeen || event.sourceId !== 'basemap' || !event.tile) return;
    basemapSeen = true;
    onBasemap(true);
  });

  const pinElement = byId('pin');
  pinElement.hidden = false;
  const pin = new Marker({ element: pinElement, draggable: true, anchor: 'bottom' })
    .setLngLat([start.lon, start.lat])
    .addTo(map);

  const place = (point: Point) => {
    const inside = clampToRegion(point);
    pin.setLngLat([inside.lon, inside.lat]);
    onPin(inside);
  };
  const pinPoint = (): Point => {
    const { lat, lng } = pin.getLngLat();
    return { lat, lon: lng };
  };
  pin.on('dragend', () => place(pinPoint()));
  map.on('click', (event) => {
    if (pinElement.contains(event.originalEvent.target as Node)) return;
    place({ lat: event.lngLat.lat, lon: event.lngLat.lng });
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
    const at = map.project(pin.getLngLat());
    const next = map.unproject([at.x + move[0], at.y + move[1]]);
    pin.setLngLat(next);
    if (!map.getBounds().contains(next)) map.panTo(next);
    clearTimeout(settle);
    settle = window.setTimeout(() => place(pinPoint()), NUDGE_SETTLE_MS);
  });

  await new Promise<void>((resolve) => {
    if (map.isStyleLoaded()) resolve();
    else map.once('style.load', () => resolve());
  });

  const canvas = document.createElement('canvas');
  let names: string[] = [];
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

  function addTooltip() {
    const popup = new Popup({ closeButton: false, closeOnClick: false, offset: 10 });
    map.on('mousemove', (event: MapMouseEvent) => {
      const { x, y } = event.point;
      const [feature] = map.queryRenderedFeatures(
        [[x - HIT_PX, y - HIT_PX], [x + HIT_PX, y + HIT_PX]],
        { layers: ['stops'] },
      );
      if (!feature || !shown) {
        popup.remove();
        return;
      }
      const stop = Number(feature.id);
      const { frame, view } = shown;
      const travel = frame.travel[stop];
      const time = clock(clockTime(view.mode, departureAt(frame.step), view.maxTravel, travel));
      let status = 'out of reach';
      if (travel !== Infinity) status = view.mode === 'leave' ? `there by ${time}` : `leave by ${time}`;
      // setText never parses markup, which matters because names come from the feed.
      popup.setLngLat(event.lngLat).setText(`${names[stop]}: ${status}`).addTo(map);
    });
    map.on('mouseout', () => popup.remove());
  }

  return {
    showStops(ready) {
      names = ready.names;
      reachable = new Uint8Array(names.length);
      canvas.width = ready.width;
      canvas.height = ready.height;
      const { west, south, east, north } = ready.bounds;
      map.addSource('reach', {
        type: 'canvas',
        canvas,
        animate: false,
        coordinates: [[west, north], [east, north], [east, south], [west, south]],
      });
      map.addLayer(
        { id: 'reach', type: 'raster', source: 'reach', paint: { 'raster-fade-duration': 0 } },
        FIRST_ROAD_LAYER,
      );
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
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1.4, 14, 4.5],
            'circle-color': ['case', isReachable, '#fffaf0', '#151b29'] as never,
            'circle-stroke-color': ['case', isReachable, '#3a1f06', '#7c89a5'] as never,
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 14, 1.4],
          },
        },
        FIRST_LABEL_LAYER,
      );
      addTooltip();
      map.on('zoom', markReachableStops);
    },

    show(frame, view) {
      shown = { frame, view };
      const image = new ImageData(frame.pixels, canvas.width, canvas.height);
      canvas.getContext('2d')?.putImageData(image, 0, 0);
      const source = map.getSource<CanvasSource>('reach');
      // Playing and pausing uploads the canvas once.
      source?.play();
      source?.pause();
      markReachableStops();
      map.triggerRepaint();
    },

    movePin(point) {
      pin.setLngLat([point.lon, point.lat]);
      if (!map.getBounds().contains([point.lon, point.lat])) {
        map.jumpTo({ center: [point.lon, point.lat] });
      }
    },
  };
}
