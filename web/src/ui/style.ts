import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';

const TILES = 'https://tiles.openfreemap.org';

const LAND = '#151b29';
const LABEL = '#b9c3d6';

const name: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const roadClass = (...classes: string[]): ExpressionSpecification => [
  'match',
  ['get', 'class'],
  classes,
  true,
  false,
];
const widthBy = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.4], ['zoom'], ...stops] as unknown as ExpressionSpecification;

/** Reach is drawn beneath this layer so that streets stay readable on top of it. */
export const FIRST_ROAD_LAYER = 'roads-minor';
export const FIRST_LABEL_LAYER = 'road-names';

/** A quiet night basemap on the OpenMapTiles schema. */
export const nightStyle: StyleSpecification = {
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
      paint: { 'fill-color': '#17211f' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'basemap',
      'source-layer': 'water',
      paint: { 'fill-color': '#0a0e17' },
    },
    {
      id: 'rivers',
      type: 'line',
      source: 'basemap',
      'source-layer': 'waterway',
      paint: { 'line-color': '#0a0e17', 'line-width': widthBy(9, 0.6, 15, 4) },
    },
    {
      id: FIRST_ROAD_LAYER,
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      minzoom: 12.5,
      filter: roadClass('minor', 'service', 'tertiary'),
      paint: { 'line-color': '#2b3448', 'line-width': widthBy(12, 0.4, 16, 5) },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      filter: roadClass('motorway', 'trunk', 'primary', 'secondary'),
      paint: { 'line-color': '#3a4560', 'line-width': widthBy(8, 0.5, 12, 1.6, 16, 9) },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      minzoom: 10,
      filter: roadClass('rail'),
      paint: { 'line-color': '#3a4560', 'line-width': 1, 'line-dasharray': [3, 3] },
    },
    {
      id: FIRST_LABEL_LAYER,
      type: 'symbol',
      source: 'basemap',
      'source-layer': 'transportation_name',
      minzoom: 13,
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'symbol-placement': 'line',
      },
      paint: { 'text-color': LABEL, 'text-halo-color': LAND, 'text-halo-width': 1.4 },
    },
    {
      id: 'places',
      type: 'symbol',
      source: 'basemap',
      'source-layer': 'place',
      filter: roadClass('city', 'town', 'suburb', 'village', 'quarter'),
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['match', ['get', 'class'], 'city', 16, 'town', 13, 12],
        'text-max-width': 7,
        'text-padding': 8,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      },
      paint: { 'text-color': '#e2e7f0', 'text-halo-color': LAND, 'text-halo-width': 1.6 },
    },
  ],
};
