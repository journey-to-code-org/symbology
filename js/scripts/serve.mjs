// Serve the demo locally as Pages does: site/ at /symbology/, the library and the WebAssembly
// build under /symbology/assets/, build stamps filled in. Nothing to copy first.
//
//   cargo build --release --target wasm32-unknown-unknown
//   node js/scripts/serve.mjs                                        # http://localhost:8000/
//   SYMBOLOGY_AI_SERVICE=http://localhost:8787 node js/scripts/serve.mjs   # with a local AI service

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const port = Number(process.env.PORT ?? 8000);
const service = process.env.SYMBOLOGY_AI_SERVICE ?? '';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const ASSETS = {
  'qr.js': 'js/qr.js',
  'style.js': 'js/style.js',
  'ai.js': 'js/ai.js',
  'schema.js': 'js/schema.js',
  'symbology.wasm': process.env.SYMBOLOGY_WASM ?? 'target/wasm32-unknown-unknown/release/symbology.wasm',
};

createServer(async (request, response) => {
  let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (path === '/') {
    response.writeHead(302, { location: '/symbology/' }).end();
    return;
  }
  if (!path.startsWith('/symbology/')) return response.writeHead(404).end('Not found');
  path = path.slice('/symbology'.length);
  const asset = path.startsWith('/assets/') ? ASSETS[path.slice('/assets/'.length)] : null;
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(root, asset ?? `site${path}`);
  if (!file.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    let body = await readFile(file);
    const type = types[extname(file)] ?? 'application/octet-stream';
    if (type === 'text/html' || (type === 'text/javascript' && !asset)) {
      body = body.toString('utf8').replaceAll('__BUILD__', 'dev').replaceAll('__AI_SERVICE__', service);
    }
    response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
  } catch {
    response.writeHead(404).end(asset ? `Missing ${asset}: build the WebAssembly first (see the comment in js/scripts/serve.mjs)` : 'Not found');
  }
}).listen(port, () => {
  console.log(`Symbology demo: http://localhost:${port}/symbology/`);
  console.log(service ? `AI service: ${service}` : 'No AI service: Describe it offers "My own key" only. Set SYMBOLOGY_AI_SERVICE to use a local Worker.');
});
