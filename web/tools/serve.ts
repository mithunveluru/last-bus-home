/**
 * Serves dist the way a static host would, with gzip for text files.
 * Usage: node tools/serve.ts [port] [data dir to use instead of dist/data]
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { createGzip } from 'node:zlib';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.gz': 'application/octet-stream',
};
const COMPRESSED = new Set(['.html', '.js', '.css', '.json', '.svg']);

const port = Number(process.argv[2] ?? 4173);
const dist = resolve(import.meta.dirname, '../dist');
const data = process.argv[3] ? resolve(process.argv[3]) : join(dist, 'data');

createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname));
  const file = path.startsWith('/data/')
    ? join(data, path.slice('/data/'.length))
    : join(dist, path === '/' ? 'index.html' : path);
  if (!existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  const type = extname(file);
  const gzip = COMPRESSED.has(type);
  response.writeHead(200, {
    'Content-Type': TYPES[type] ?? 'application/octet-stream',
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...(gzip && { 'Content-Encoding': 'gzip' }),
  });
  const body = createReadStream(file);
  if (gzip) body.pipe(createGzip()).pipe(response);
  else body.pipe(response);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
