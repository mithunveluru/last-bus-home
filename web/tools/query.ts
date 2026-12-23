/**
 * Answers queries from stdin so the Python tests can compare engines.
 * Usage: node tools/query.ts <data dir> < queries.json
 */
import { readFileSync } from 'node:fs';
import { clockTime, createEngine } from '../src/engine/reach.ts';
import type { Query } from '../src/engine/types.ts';
import { loadTimetable } from './load.ts';

const engine = createEngine(loadTimetable(process.argv[2]));
const queries = JSON.parse(readFileSync(0, 'utf8')) as Query[];
const answers = queries.map((query) =>
  Array.from(engine.travel(query), (travel) =>
    travel === Infinity ? null : clockTime(query.mode, query.depart, query.maxTravel, travel),
  ),
);
process.stdout.write(JSON.stringify(answers));
