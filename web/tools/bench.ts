/** Measures the engine on the built timetable: node tools/bench.ts [data dir] */
import { cpus } from 'node:os';
import { createEngine } from '../src/engine/reach.ts';
import { areaKm2, CELL_M, createGrid, paintReach } from '../src/engine/raster.ts';
import { countReached, departureAt, STEP_COUNT } from '../src/engine/sweep.ts';
import type { Mode } from '../src/engine/types.ts';
import { loadTimetable } from './load.ts';

const PINS = { Central: [13.0827, 80.2757], Koyambedu: [13.0694, 80.1948], Tambaram: [12.9249, 80.1166] };
const maxTravel = 5400;

const loadStart = performance.now();
const timetable = loadTimetable(process.argv[2] ?? 'public/data');
const { lat, lon } = timetable.stops;
const engine = createEngine(timetable);
const grid = createGrid(lat, lon, CELL_M);
console.log(`${cpus()[0].model}, Node ${process.version}`);
console.log(`load and index ${(performance.now() - loadStart).toFixed(0)} ms`);
console.log(`grid ${grid.width} x ${grid.height}`);

for (const mode of ['leave', 'home'] as Mode[]) {
  for (const [name, [pinLat, pinLon]] of Object.entries(PINS)) {
    const scans: number[] = [];
    const paints: number[] = [];
    const reached: string[] = [];
    for (let step = 0; step < STEP_COUNT; step++) {
      const query = { mode, lat: pinLat, lon: pinLon, depart: departureAt(step), maxTravel };
      const start = performance.now();
      const travel = engine.travel(query);
      const scanned = performance.now();
      const area = areaKm2(grid, paintReach(grid, lat, lon, travel, maxTravel));
      scans.push(scanned - start);
      paints.push(performance.now() - scanned);
      if (step % 12 === 0 || step === 42) reached.push(`${countReached(travel)}/${area.toFixed(0)}`);
    }
    const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
    scans.sort((a, b) => a - b);
    console.log(
      `${mode} ${name}: scan median ${scans[24].toFixed(1)} ms, max ${scans[48].toFixed(1)} ms;`,
      `sweep scan ${total(scans).toFixed(0)} ms + paint ${total(paints).toFixed(0)} ms;`,
      `stops/km2 at 20,21,22,23,23:30,24h: ${reached.join(' ')}`,
    );
  }
}
