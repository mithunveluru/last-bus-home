import { departureAt, STEP_COUNT, type StepStats } from '../engine/sweep.ts';
import { createCurve } from './curve.ts';
import { byId } from './dom.ts';
import { area, clock } from './format.ts';
import { animate, easeOut, still } from './motion.ts';

const LAST = STEP_COUNT - 1;
const WIDTH = 480;
const HEIGHT = 72;
const TOP = 12;
const FLOOR = 6;
const RESHAPE_MS = 700;
/** How quickly the moon catches up with a finger. Smaller is tighter. */
const FOLLOW_MS = 55;

const card = byId('evening');
const chart = byId('chart');
const ahead = byId('chart-ahead');
const behind = byId('chart-behind');
const fill = byId('chart-fill');
const past = byId('chart-past');
const future = byId('chart-future');
const moon = byId('moon');

let heights = new Array<number>(STEP_COUNT).fill(HEIGHT - FLOOR);
let curve = createCurve(heights);
let width = chart.clientWidth;
let position = 0;
let target = 0;
let speed: number | undefined;
let last: number | undefined;
let request = 0;
let stopReshaping: () => void = () => undefined;

function place() {
  const share = position / LAST;
  moon.style.transform = `translate(${share * width}px, ${curve.at(position)}px)`;
  past.setAttribute('width', String(share * WIDTH));
  future.setAttribute('x', String(share * WIDTH));
  card.style.setProperty('--night', share.toFixed(3));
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

/** Moves the moon. With `stepMs` it travels at a constant speed, which suits playback. */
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
  curve = createCurve(heights);
  const path = curve.path(WIDTH / LAST);
  ahead.setAttribute('d', path);
  behind.setAttribute('d', path);
  fill.setAttribute('d', `${path}V${HEIGHT}H0Z`);
  place();
}

/** Reshapes the curve to a new evening. */
export function drawEvening(stats: StepStats[]): void {
  const most = Math.max(...stats.map((item) => item.areaKm2));
  const from = heights;
  const to = stats.map(
    ({ areaKm2 }) => HEIGHT - FLOOR - (most > 0 ? areaKm2 / most : 0) * (HEIGHT - FLOOR - TOP),
  );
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
