// The hero's two cards are the easter eggs. On every page load each card gets a random egg, drawn
// by the library: 01 / MATRIX a styled QR code, 02 / LINEAR a styled barcode. Scanning either
// reveals its egg. Every drawing is decoded back before it is shown, so a card never shows a code
// that will not scan.

import { styledQr } from './assets/style.js?v=__BUILD__';
import { EGGS, pickEgg } from './eggs.js?v=__BUILD__';

/** Put a random egg's styled QR code in `host`. Its payload is the egg page's address. */
export function heroQrEgg(api, host) {
  for (const egg of shuffled(EGGS)) {
    const { svg, report } = styledQr(api, egg.url, egg.style);
    if (!report.ok) continue;
    host.innerHTML = svg;
    host.dataset.egg = egg.slug;
    host.setAttribute('aria-label', `${egg.name}: a QR code. Scan it to find the easter egg.`);
    return egg;
  }
  return null;
}

/**
 * Put a random egg's styled barcode in `host`, avoiding `exclude` so the two cards differ. Its
 * payload is the egg's short code (EGG-HIVE). The drawing is read back row by row first.
 */
export function heroBarcodeEgg(api, host, exclude) {
  for (const egg of [pickEgg(exclude), ...shuffled(EGGS)]) {
    const code = api.encodeCode128(egg.code);
    const drawing = barcodeDrawing(code.modules, egg.bar);
    if (!readsBack(api, code.modules, egg.bar, egg.code)) continue;
    host.innerHTML = drawing;
    host.dataset.egg = egg.slug;
    host.setAttribute('aria-label', `${egg.name}: a barcode. Scan it to find the easter egg.`);
    return egg;
  }
  return null;
}

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const BAR_HEIGHT = 42;
const QUIET = 10;
const escapeXml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Runs of dark modules: [start, length], from the encoder's row (quiet zones included). */
function runs(modules) {
  const out = [];
  for (let x = 0; x < modules.length; x++) {
    if (!modules[x]) continue;
    let length = 1;
    while (modules[x + length]) length++;
    out.push([x, length]);
    x += length - 1;
  }
  return out;
}

/** A styled barcode SVG: coloured or gradient bars, rounded or square ends, a caption beneath. */
function barcodeDrawing(modules, style) {
  const width = modules.length + 2 * QUIET;
  const height = BAR_HEIGHT + 14;
  const { bars, background } = style.colors;
  const fill = typeof bars === 'string' ? bars : 'url(#egg-bars)';
  const gradient = typeof bars === 'string'
    ? ''
    : `<defs><linearGradient id="egg-bars" x1="0" y1="0" x2="1" y2="0">${bars.stops.map((stop, i) => `<stop offset="${i / (bars.stops.length - 1)}" stop-color="${stop}"/>`).join('')}</linearGradient></defs>`;
  const radius = style.ends === 'round' ? 0.5 : 0;
  const rects = runs(modules)
    .map(([x, length]) => `<rect x="${x + QUIET}" y="4" width="${length}" height="${BAR_HEIGHT}" rx="${Math.min(radius, length / 2)}"/>`)
    .join('');
  const ink = typeof bars === 'string' ? bars : bars.stops[0];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" aria-hidden="true">${gradient}` +
    `<rect width="${width}" height="${height}" fill="${background}"/>` +
    `<g fill="${fill}">${rects}</g>` +
    `<text x="${width / 2}" y="${height - 2}" text-anchor="middle" font-family="ui-monospace, Consolas, monospace" font-size="7" letter-spacing="1" fill="${ink}">${escapeXml(style.caption)}</text>` +
    '</svg>'
  );
}

/** Luma of the bar colour at a point across the barcode (gradients run left to right). */
function barLuma(style, t) {
  const { bars } = style.colors;
  const stops = typeof bars === 'string' ? [bars, bars] : bars.stops;
  const rgb = stops.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  const scaled = Math.min(Math.max(t, 0), 1) * (rgb.length - 1);
  const i = Math.min(Math.floor(scaled), rgb.length - 2);
  const mix = rgb[i].map((channel, k) => channel + (rgb[i + 1][k] - channel) * (scaled - i));
  return (mix[0] * 299 + mix[1] * 587 + mix[2] * 114) / 1000;
}

/** Draw the bars as a scanline at 3 px a module, in the barcode's own colours, and decode it. */
function readsBack(api, modules, style, expected) {
  const scale = 3;
  const total = modules.length + 2 * QUIET;
  const bg = style.colors.background;
  const paper = (parseInt(bg.slice(1, 3), 16) * 299 + parseInt(bg.slice(3, 5), 16) * 587 + parseInt(bg.slice(5, 7), 16) * 114) / 1000;
  const line = new Uint8Array(total * scale).fill(Math.round(paper));
  modules.forEach((dark, x) => {
    if (!dark) return;
    const value = Math.round(barLuma(style, (x + QUIET) / total));
    line.fill(value, (x + QUIET) * scale, (x + QUIET + 1) * scale);
  });
  try {
    return api.decodeBarcodeScanline(line).data === expected;
  } catch {
    return false;
  }
}
