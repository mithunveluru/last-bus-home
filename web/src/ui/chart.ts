import { departureAt, STEP_COUNT, type StepStats } from '../engine/sweep.ts';
import { byId } from './dom.ts';
import { area, clock } from './format.ts';

const WIDTH = 480;
const HEIGHT = 72;
const TOP = 6;

const line = byId('chart-line');
const fill = byId('chart-fill');
const marker = byId('chart-marker');
const peak = byId('chart-peak');
const chart = byId('chart');

const x = (step: number) => (step / (STEP_COUNT - 1)) * WIDTH;

export function drawChart(stats: StepStats[]): void {
  const most = Math.max(...stats.map((item) => item.areaKm2));
  const y = (km2: number) => HEIGHT - (most > 0 ? km2 / most : 0) * (HEIGHT - TOP);
  const points = stats.map((item, i) => `${x(i).toFixed(1)},${y(item.areaKm2).toFixed(1)}`);
  line.setAttribute('d', `M${points.join('L')}`);
  fill.setAttribute('d', `M0,${HEIGHT}L${points.join('L')}L${WIDTH},${HEIGHT}Z`);
  peak.textContent = `peak ${area(most)} km²`;
  const first = stats[0];
  const last = stats[stats.length - 1];
  chart.setAttribute(
    'aria-label',
    `Area against departure time: ${area(first.areaKm2)} km² at ${clock(departureAt(0))}, ` +
      `${area(last.areaKm2)} km² at ${clock(departureAt(STEP_COUNT - 1))}.`,
  );
}

export function clearChart(): void {
  line.removeAttribute('d');
  fill.removeAttribute('d');
  peak.textContent = '';
}

export function moveMarker(step: number): void {
  marker.setAttribute('x1', String(x(step)));
  marker.setAttribute('x2', String(x(step)));
}
