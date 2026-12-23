import { MAX_ACCESS_WALK_S, WALK_M_PER_S } from './walk.ts';

const MERCATOR_RADIUS_M = 6_378_137;
const EARTH_RADIUS_M = 6_371_000;
const RADIANS = Math.PI / 180;

/** Areas above 2 km2 stay within 0.3% of a 25 m grid at a fraction of the cost. */
export const CELL_M = 100;

/** Marks a cell nobody can reach. */
export const UNREACHED = 0xffff;

/**
 * A grid over the service area, square in Web Mercator so it lines up with the map when drawn
 * as a flat image. Row 0 is the north edge.
 */
export interface RasterGrid {
  width: number;
  height: number;
  west: number;
  north: number;
  /** Cell size in Mercator metres. */
  cell: number;
}

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

const mercatorX = (lon: number) => MERCATOR_RADIUS_M * lon * RADIANS;
const mercatorY = (lat: number) =>
  MERCATOR_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + (lat * RADIANS) / 2));
const latitudeOf = (y: number) =>
  (2 * Math.atan(Math.exp(y / MERCATOR_RADIUS_M)) - Math.PI / 2) / RADIANS;

/** Mercator metres per ground metre at a latitude. */
const stretch = (lat: number) => MERCATOR_RADIUS_M / EARTH_RADIUS_M / Math.cos(lat * RADIANS);

export function createGrid(lat: Float64Array, lon: Float64Array, spacing: number): RasterGrid {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let stop = 0; stop < lat.length; stop++) {
    west = Math.min(west, mercatorX(lon[stop]));
    east = Math.max(east, mercatorX(lon[stop]));
    south = Math.min(south, mercatorY(lat[stop]));
    north = Math.max(north, mercatorY(lat[stop]));
  }
  if (west === Infinity) throw new Error('no stops to cover');
  const middle = latitudeOf((south + north) / 2);
  const margin = MAX_ACCESS_WALK_S * WALK_M_PER_S * stretch(latitudeOf(north)) + spacing;
  const cell = spacing * stretch(middle);
  return {
    width: Math.ceil((east - west + 2 * margin) / cell),
    height: Math.ceil((north - south + 2 * margin) / cell),
    west: west - margin,
    north: north + margin,
    cell,
  };
}

export function gridBounds(grid: RasterGrid): Bounds {
  const longitudeOf = (x: number) => x / MERCATOR_RADIUS_M / RADIANS;
  return {
    west: longitudeOf(grid.west),
    east: longitudeOf(grid.west + grid.width * grid.cell),
    north: latitudeOf(grid.north),
    south: latitudeOf(grid.north - grid.height * grid.cell),
  };
}

/**
 * Calls `visit` for every cell within `margin` cells of a stop's walking disk. A walk is at most
 * ten minutes and never runs past the travel limit. `inside` is how many cells lie between the
 * cell centre and the edge of the disk, negative outside it.
 */
function visitDisks(
  grid: RasterGrid,
  lat: Float64Array,
  lon: Float64Array,
  travel: Float64Array,
  maxTravel: number,
  margin: number,
  visit: (index: number, seconds: number, inside: number) => void,
): void {
  const { width, height, cell } = grid;
  for (let stop = 0; stop < travel.length; stop++) {
    const used = travel[stop];
    const walkLimit = Math.min(MAX_ACCESS_WALK_S, maxTravel - used);
    if (!(walkLimit >= 0)) continue;
    const perMetre = stretch(lat[stop]);
    const radius = (walkLimit * WALK_M_PER_S * perMetre) / cell;
    const outer = radius + margin;
    const secondsPerCell = cell / perMetre / WALK_M_PER_S;
    // Position in cell units, measured to cell centres.
    const x = (mercatorX(lon[stop]) - grid.west) / cell - 0.5;
    const y = (grid.north - mercatorY(lat[stop])) / cell - 0.5;
    const lastRow = Math.min(height - 1, Math.floor(y + outer));
    for (let row = Math.max(0, Math.ceil(y - outer)); row <= lastRow; row++) {
      const down = (row - y) * (row - y);
      const half = Math.sqrt(Math.max(0, outer * outer - down));
      const lastColumn = Math.min(width - 1, Math.floor(x + half));
      for (let column = Math.max(0, Math.ceil(x - half)); column <= lastColumn; column++) {
        // Math.hypot is many times slower than this and the loop runs millions of times.
        const away = Math.sqrt(down + (column - x) * (column - x));
        visit(row * width + column, used + away * secondsPerCell, radius - away);
      }
    }
  }
}

/** Travel seconds at each cell centre: the best stop's time plus the walk from it. */
export function paintReach(
  grid: RasterGrid,
  lat: Float64Array,
  lon: Float64Array,
  travel: Float64Array,
  maxTravel: number,
): Uint16Array {
  const cells = new Uint16Array(grid.width * grid.height).fill(UNREACHED);
  visitDisks(grid, lat, lon, travel, maxTravel, 0, (index, seconds) => {
    if (seconds < cells[index]) cells[index] = seconds;
  });
  return cells;
}

/** What the map draws: travel seconds and how much of each cell is covered, 0 to 255. */
export interface Picture {
  seconds: Uint16Array;
  coverage: Uint8Array;
}

/** Like `paintReach`, with cells on the rim partly covered so that drawn edges are smooth. */
export function paintPicture(
  grid: RasterGrid,
  lat: Float64Array,
  lon: Float64Array,
  travel: Float64Array,
  maxTravel: number,
): Picture {
  const seconds = new Uint16Array(grid.width * grid.height).fill(UNREACHED);
  const coverage = new Uint8Array(seconds.length);
  visitDisks(grid, lat, lon, travel, maxTravel, 0.5, (index, time, inside) => {
    if (time < seconds[index]) seconds[index] = time;
    const covered = Math.min(255, (inside + 0.5) * 255);
    if (covered > coverage[index]) coverage[index] = covered;
  });
  return { seconds, coverage };
}

export function areaKm2(grid: RasterGrid, cells: Uint16Array): number {
  let total = 0;
  for (let row = 0; row < grid.height; row++) {
    let reached = 0;
    const start = row * grid.width;
    for (let i = start; i < start + grid.width; i++) if (cells[i] !== UNREACHED) reached++;
    if (reached === 0) continue;
    const side = grid.cell / stretch(latitudeOf(grid.north - (row + 0.5) * grid.cell));
    total += reached * side * side;
  }
  return total / 1e6;
}
