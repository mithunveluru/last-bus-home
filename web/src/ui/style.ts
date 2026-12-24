import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';

const TILES = 'https://tiles.openfreemap.org';

const LAND = '#f2f4f3';
const WATER = '#cddfe4';
const LABEL = '#51656a';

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
  '#0e4f6e',
  48,
  '#a30f60',
];
export const STREET_GONE = '#c9d3d6';

/** Reach is drawn beneath this layer so that streets stay readable on top of it. */
export const FIRST_ROAD_LAYER = 'roads-minor';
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
      paint: { 'fill-color': '#e3ece4' },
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
      id: FIRST_ROAD_LAYER,
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      minzoom: 12.5,
      filter: oneOf('minor', 'service', 'tertiary'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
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
      paint: { 'line-color': '#b4c0c2', 'line-width': widthBy(10, 0.6, 15, 1.2) },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      filter: oneOf('motorway', 'trunk', 'primary', 'secondary'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.7, 12, 1],
        'line-width': widthBy(8, 0.4, 11, 1, 16, 10),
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
      paint: { 'text-color': LABEL, 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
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
        'text-color': '#1c3338',
        'text-halo-color': 'rgba(255, 255, 255, 0.85)',
        'text-halo-width': 1.6,
      },
    },
  ],
};
