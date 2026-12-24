import { departureAt, STEP_COUNT, type StepStats } from '../engine/sweep.ts';
import { createCurve } from './curve.ts';
import { byId } from './dom.ts';
import { area, clock } from './format.ts';
import { animate, easeOut, still } from './motion.ts';

const LAST = STEP_COUNT - 1;
const WIDTH = 480;
const HEIGHT = 60;
const RESHAPE_MS = 700;
/** How quickly the dot catches up with a finger. Smaller is tighter. */
const FOLLOW_MS = 55;

const chart = byId('chart');
const line = byId('chart-line');
const fill = byId('chart-fill');
const dot = byId('moon');

let heights = new Array<number>(STEP_COUNT).fill(HEIGHT);
let width = chart.clientWidth;
let position = 0;
let target = 0;
let speed: number | undefined;
let last: number | undefined;
let request = 0;
let stopReshaping: () => void = () => undefined;

function place() {
  dot.style.transform = `translateX(${(position / LAST) * width}px)`;
}

function tick(now: number) {
  const elapsed = Math.min(now - (last ?? now), 50);
  last = now;
  const gap = target - position;
  if (speed === undefined) position += gap * (1 - Math.exp(-elapsed / FOLLOW_MS));
  else position += Math.sign(gap) * Math.min(Math.abs(gap), speed * elapsed);
  if (Math.abs(target - position) < 0.004) position = target;
  request = position === target ? 0 : requestAnimationFrame(tick);
  place();
}

/** Moves the dot. With `stepMs` it travels at a constant speed, which suits playback. */
export function moveTo(step: number, stepMs?: number): void {
  target = step;
  speed = stepMs === undefined ? undefined : 1 / stepMs;
  if (still) {
    position = step;
    place();
  } else if (!request) {
    last = undefined;
    request = requestAnimationFrame(tick);
  }
}

function drawCurve() {
  const path = createCurve(heights).path(WIDTH / LAST);
  line.setAttribute('d', path);
  fill.setAttribute('d', `${path}V${HEIGHT}H0Z`);
}

/** Reshapes the curve to a new evening. The baseline is no reach at all. */
export function drawEvening(stats: StepStats[]): void {
  const most = Math.max(...stats.map((item) => item.areaKm2));
  const from = heights;
  const to = stats.map(({ areaKm2 }) => HEIGHT * (1 - (most > 0 ? areaKm2 / most : 0)));
  stopReshaping();
  stopReshaping = animate(RESHAPE_MS, easeOut, (t) => {
    heights = to.map((height, i) => from[i] + (height - from[i]) * t);
    drawCurve();
  });
  chart.setAttribute(
    'aria-label',
    `Area against departure time: ${area(stats[0].areaKm2)} km² at ${clock(departureAt(0))}, ` +
      `${area(stats[LAST].areaKm2)} km² at ${clock(departureAt(LAST))}.`,
  );
}

new ResizeObserver(() => {
  width = chart.clientWidth;
  place();
}).observe(chart);
drawCurve();
