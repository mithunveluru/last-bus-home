import { colourPicture } from '../engine/colour.ts';
import { lastBuses } from '../engine/lastBuses.ts';
import { networkOf } from '../engine/network.ts';
import {
  areaKm2,
  CELL_M,
  createGrid,
  gridBounds,
  paintPicture,
  paintReach,
  type Picture,
} from '../engine/raster.ts';
import { createEngine } from '../engine/reach.ts';
import { createRides, rescue } from '../engine/rides.ts';
import {
  countReached,
  departureAt,
  FIRST_DEPARTURE_S,
  STEP_COUNT,
  type StepStats,
} from '../engine/sweep.ts';
import type { Timetable } from '../engine/types.ts';
import { distanceM } from '../engine/walk.ts';
import { fetchTimetable } from './load.ts';
import type { Request, Response, RideHome, Trip } from './messages.ts';

const send = (message: Response, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

/** Long work stops this often to let newer requests in. */
const TURN_MS = 30;

interface Snapshot {
  travel: Float64Array;
  stats: StepStats;
}

function createSession(timetable: Timetable) {
  const { lat, lon, name } = timetable.stops;
  const engine = createEngine(timetable);
  const grid = createGrid(lat, lon, CELL_M);
  const rides = createRides(timetable, engine.near);
  const end = timetable.connections.dep.at(-1) ?? 0;
  let ridesId = 0;

  let current: { id: number; trip: Trip; baseline: Snapshot; picture: Picture } | undefined;

  function snapshot(trip: Trip, step: number): Snapshot {
    const travel = engine.travel({ ...trip, depart: departureAt(step) });
    const cells = paintReach(grid, lat, lon, travel, trip.maxTravel);
    return { travel, stats: { stops: countReached(travel), areaKm2: areaKm2(grid, cells) } };
  }

  const draw = (trip: Trip, { travel }: Snapshot) =>
    paintPicture(grid, lat, lon, travel, trip.maxTravel);

  function sendFrame(step: number) {
    if (!current) return;
    const { id, trip, baseline, picture } = current;
    const now = step === 0 ? baseline : snapshot(trip, step);
    const drawn = step === 0 ? picture : draw(trip, now);
    const pixels = colourPicture(drawn, trip.maxTravel);
    const travel = now.travel.slice();
    send(
      { type: 'frame', id, step, stats: now.stats, baseline: baseline.stats, pixels, travel },
      [pixels.buffer, travel.buffer],
    );
  }

  function sendNearby(id: number, trip: Trip) {
    const near = engine.near(trip);
    let nearestStopM = Infinity;
    for (let stop = 0; stop < lat.length; stop++) {
      nearestStopM = Math.min(nearestStopM, distanceM(trip, { lat: lat[stop], lon: lon[stop] }));
    }
    send({
      type: 'nearby',
      id,
      walkable: near.length,
      nearestStopM,
      lastBuses: lastBuses(timetable, near, trip.mode),
    });
  }

  async function sweep(id: number, trip: Trip, baseline: Snapshot) {
    const stats = [baseline.stats];
    const reached = new Uint8Array(STEP_COUNT * lat.length);
    const note = (travel: Float64Array, step: number) =>
      travel.forEach((used, stop) => {
        if (used !== Infinity) reached[step * lat.length + stop] = 1;
      });
    note(baseline.travel, 0);
    for (let step = 1; step < STEP_COUNT; step++) {
      const now = snapshot(trip, step);
      stats.push(now.stats);
      note(now.travel, step);
      // Let newer requests in, and give up if the pin has moved since.
      await new Promise((resume) => setTimeout(resume, 0));
      if (current?.id !== id) return;
    }
    send({ type: 'sweep', id, stats, reached }, [reached.buffer]);
  }

  async function sendRides({ id, from, home, maxTravel }: Extract<Request, { type: 'rides' }>) {
    ridesId = id;
    const turns = rides.ridesInTurn(from, home, FIRST_DEPARTURE_S, maxTravel);
    let turn = turns.next();
    for (let paused = performance.now(); !turn.done; turn = turns.next()) {
      if (performance.now() - paused < TURN_MS) continue;
      await new Promise((resume) => setTimeout(resume, 0));
      if (ridesId !== id) return;
      paused = performance.now();
    }
    const withPlans: RideHome[] = turn.value.map((ride) => ({
      ...ride,
      ifMissed: ride.legs.map((_, leg) => (leg > 0 ? rides.ifMissed(ride, leg, home, maxTravel) : undefined)),
    }));
    send({ type: 'rides', id, rides: withPlans, end });
  }

  send({
    type: 'ready',
    names: name,
    lat,
    lon,
    bounds: gridBounds(grid),
    network: networkOf(timetable.connections, lat, lon),
    width: grid.width,
    height: grid.height,
  });

  return (request: Request) => {
    if (request.type === 'step') {
      if (request.id === current?.id) sendFrame(request.step);
      return;
    }
    if (request.type === 'rides') {
      void sendRides(request);
      return;
    }
    if (request.type === 'rescue') {
      const { id, from, home, now } = request;
      send({ type: 'rescue', id, rescue: rescue(timetable, rides, from, home, now) });
      return;
    }
    const { id, trip, step } = request;
    const baseline = snapshot(trip, 0);
    current = { id, trip, baseline, picture: draw(trip, baseline) };
    sendFrame(step);
    sendNearby(id, trip);
    void sweep(id, trip, baseline);
  };
}

const fail = (error: unknown) =>
  send({ type: 'failure', message: error instanceof Error ? error.message : String(error) });

const session = fetchTimetable(`${import.meta.env.BASE_URL}data/`).then(createSession);
session.catch(fail);

self.addEventListener('message', (event: MessageEvent<Request>) => {
  session.then((handle) => handle(event.data)).catch(fail);
});
