import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';

const TILES = 'https://tiles.openfreemap.org';

export const LAND = '#fafcfb';
/** The panel is this colour too (--sea in app.css), so that the two read as one sheet of water. */
export const WATER = '#d3e4ec';
const SHALLOW = '#bcd5e0';
export const INK = '#0b2b3d';
const QUIET = '#35515f';
const ROAD = '#e9eeee';

const name: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const oneOf = (...classes: string[]): ExpressionSpecification => [
  'match',
  ['get', 'class'],
  classes,
  true,
  false,
];
const widthBy = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as unknown as ExpressionSpecification;

/** As --after-11 and --mark in app.css. On a way home the first bus and the later ones. */
export const FIRST_BUS = '#0e4f6e';
export const ACCENT = '#a30f60';

/** When a street drops out of reach, by slider step: before 9 pm, by 10, by 11, later, midnight. */
export const STREET_COLOUR: ExpressionSpecification = [
  'step',
  ['get', 'last'],
  '#9cc6d0',
  12,
  '#5fa3b5',
  25,
  '#2a7d98',
  37,
  FIRST_BUS,
  48,
  ACCENT,
];
export const STREET_GONE = '#c9d3d6';

/** Reach is drawn beneath this layer, so that the tint never hides the coast or the roads. */
export const FIRST_LAYER_OVER_REACH = 'shallows';
export const FIRST_LABEL_LAYER = 'road-names';

/** A pale basemap on the OpenMapTiles schema that leaves the colour to the reach layer. */
export const paperStyle: StyleSpecification = {
  version: 8,
  glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
  sources: { basemap: { type: 'vector', url: `${TILES}/planet` } },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': LAND } },
    {
      id: 'parks',
      type: 'fill',
      source: 'basemap',
      'source-layer': 'park',
      paint: { 'fill-color': '#f1f6f2' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'basemap',
      'source-layer': 'water',
      paint: { 'fill-color': WATER },
    },
    {
      id: 'rivers',
      type: 'line',
      source: 'basemap',
      'source-layer': 'waterway',
      paint: { 'line-color': WATER, 'line-width': widthBy(9, 0.5, 15, 3) },
    },
    {
      id: FIRST_LAYER_OVER_REACH,
      type: 'line',
      source: 'basemap',
      'source-layer': 'water',
      filter: oneOf('ocean'),
      layout: { 'line-join': 'round' },
      paint: { 'line-color': SHALLOW, 'line-width': 8, 'line-blur': 2 },
    },
    {
      id: 'coast',
      type: 'line',
      source: 'basemap',
      'source-layer': 'water',
      filter: oneOf('ocean'),
      layout: { 'line-join': 'round' },
      paint: { 'line-color': INK, 'line-width': 1 },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      minzoom: 12.5,
      filter: oneOf('minor', 'service', 'tertiary'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ROAD,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0.35, 14, 0.9],
        'line-width': widthBy(12.5, 0.5, 16, 5),
      },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      minzoom: 10,
      filter: oneOf('rail'),
      paint: { 'line-color': ROAD, 'line-width': widthBy(10, 0.6, 15, 1.2) },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      filter: oneOf('motorway', 'trunk', 'primary', 'secondary'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ROAD,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.7, 12, 1],
        'line-width': widthBy(8, 0.4, 12, 1, 16, 10),
      },
    },
    {
      id: FIRST_LABEL_LAYER,
      type: 'symbol',
      source: 'basemap',
      'source-layer': 'transportation_name',
      minzoom: 14,
      filter: oneOf('motorway', 'trunk', 'primary', 'secondary', 'tertiary'),
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'symbol-placement': 'line',
        'symbol-spacing': 400,
      },
      paint: { 'text-color': QUIET, 'text-halo-color': LAND, 'text-halo-width': 1.5 },
    },
    {
      id: 'places',
      type: 'symbol',
      source: 'basemap',
      'source-layer': 'place',
      filter: oneOf('town', 'suburb', 'village', 'quarter'),
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 14, 14],
        'text-max-width': 7,
        'text-padding': 10,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      },
      paint: {
        'text-color': INK,
        'text-halo-color': LAND,
        'text-halo-width': 1.6,
      },
    },
  ],
};
