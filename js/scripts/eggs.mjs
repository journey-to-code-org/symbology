// Writes one landing page per easter egg into site/egg/<slug>/index.html, from the same data that
// draws its code (site/eggs.js), so the page a code opens always matches the code. Each page shows
// the egg's own QR code, drawn and verified here, as static SVG. Run it after changing an egg:
// `node scripts/eggs.mjs` (needs the WebAssembly build, or $SYMBOLOGY_WASM). The Pages build
// copies the result with the rest of site/.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EGGS, SITE_BASE } from '../../site/eggs.js';
import { loadQr } from '../qr.js';
import { styledQr } from '../style.js';

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, '../../site');
const wasmPath = process.env.SYMBOLOGY_WASM ?? resolve(here, '../../target/wasm32-unknown-unknown/release/symbology.wasm');

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The colours the egg's code uses on its own page: its paper and ink, from the style. */
function palette(egg) {
  const { colors = {} } = egg.style;
  const ink = typeof colors.foreground === 'string' ? colors.foreground : colors.foreground?.stops?.[0] ?? '#17241f';
  const paper = colors.background ?? '#ffffff';
  return { ink, paper };
}

/** The egg's QR code, as the hero card draws it. Throws if it does not verify. */
export function eggSvg(qr, egg) {
  const { svg, report } = styledQr(qr, egg.url, egg.style);
  if (!report.ok) throw new Error(`egg ${egg.slug}: ${report.errors.join('; ')}`);
  return svg;
}

export function eggPage(egg, index, svg) {
  const { ink, paper } = palette(egg);
  const others = EGGS.filter((other) => other !== egg);
  const next = others[index % others.length];
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>${escape(egg.name)} · Symbology easter egg</title>
    <meta name="description" content="${escape(egg.note)}">
    <style>
      /* Each egg keeps its own colours in every system theme, so its code and page stay in step. */
      :root { color-scheme: light; --egg-ink: ${ink}; --egg-paper: ${paper}; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 32px 20px; font-family: system-ui, 'Segoe UI', sans-serif; background: var(--egg-paper); color: var(--egg-ink); }
      main { max-width: 34rem; text-align: center; }
      .kicker { font: 500 11px ui-monospace, Consolas, monospace; letter-spacing: 1.5px; text-transform: uppercase; opacity: .7; }
      h1 { font-size: clamp(30px, 6vw, 44px); letter-spacing: -1px; margin: 10px 0 14px; }
      p { line-height: 1.6; margin: 0 0 22px; }
      .actions { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
      a.button { padding: 11px 16px; border-radius: 4px; border: 1px solid currentColor; color: inherit; text-decoration: none; font-weight: 700; font-size: 14px; }
      a.button.solid { background: var(--egg-ink); color: var(--egg-paper); border-color: var(--egg-ink); }
      a.button:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
      .code { width: min(260px, 70vw); margin: 0 auto 22px; }
      .code svg { display: block; width: 100%; height: auto; }
    </style>
  </head>
  <body>
    <main>
      <p class="kicker">Symbology easter egg</p>
      <figure class="code">${svg}</figure>
      <h1>${escape(egg.name)}</h1>
      <p>${escape(egg.note)}</p>
      <div class="actions">
        <a class="button solid" href="${SITE_BASE}#make">Make your own code</a>
        <a class="button" href="${SITE_BASE}egg/${next.slug}/">Another egg</a>
      </div>
    </main>
  </body>
</html>
`;
}

/** The hero code's landing page: what the code is, and a way to make one. */
export function heroPage() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Made with Symbology</title>
    <meta name="description" content="This QR code was generated in the browser by Symbology.">
    <style>
      :root { color-scheme: light; --hero-ink: #17241f; --hero-paper: #f5f4ee; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 32px 20px; font-family: system-ui, 'Segoe UI', sans-serif; background: var(--hero-paper); color: var(--hero-ink); }
      main { max-width: 34rem; text-align: center; }
      .kicker { font: 500 11px ui-monospace, Consolas, monospace; letter-spacing: 1.5px; text-transform: uppercase; opacity: .7; }
      h1 { font-size: clamp(30px, 6vw, 44px); letter-spacing: -1px; margin: 10px 0 14px; }
      p { line-height: 1.6; margin: 0 0 22px; }
      a.button { display: inline-block; padding: 11px 16px; border-radius: 4px; background: var(--hero-ink); color: var(--hero-paper); text-decoration: none; font-weight: 700; font-size: 14px; }
      a.button:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
    </style>
  </head>
  <body>
    <main>
      <p class="kicker">Symbology</p>
      <h1>Made with Symbology</h1>
      <p>This code was drawn in your browser by a dependency-free Rust engine, and checked by decoding it back before it was shown.</p>
      <a class="button" href="${SITE_BASE}#make">Make your own code</a>
    </main>
  </body>
</html>
`;
}

mkdirSync(resolve(siteRoot, 'hero'), { recursive: true });
writeFileSync(resolve(siteRoot, 'hero', 'index.html'), heroPage());
console.log('wrote hero/index.html');

const qr = await loadQr(readFileSync(wasmPath));
for (const [index, egg] of EGGS.entries()) {
  const dir = resolve(siteRoot, 'egg', egg.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'index.html'), eggPage(egg, index, eggSvg(qr, egg)));
  console.log(`wrote egg/${egg.slug}/index.html`);
}
