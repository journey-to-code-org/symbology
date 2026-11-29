// A business-card QR code for Nu Finish Collision Center, pointing to
// https://nu-finish.com?ref=businesscard, with the spray-gun badge in the middle.
//
//   cargo build --release --target wasm32-unknown-unknown && npm --prefix js ci
//   CHROME=/path/to/chrome node examples/nu-finish/generate.mjs
//
// Writes nu-finish-qr.svg (the artwork) and nu-finish-qr.png (a 1200 px proof that Chrome paints
// and the decoder reads back).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadQr } from '../../js/qr.js';
import { styledQr } from '../../js/style.js';
import { logo, LIME } from './logo.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const URL_ = 'https://nu-finish.com?ref=businesscard';

const style = {
  modules: { shape: 'liquid' },
  eyes: { frame: 'rounded', ball: 'leaf' },
  colors: {
    foreground: { type: 'linear', angle: 45, stops: ['#0b0b0b', '#14400a'] },
    eyeFrame: '#0b0b0b',
    eyeBall: '#238010',
    background: '#f6ffef',
  },
  logo: { svg: logo, size: 0.25, shape: 'circle', padding: 0.6, plate: '#0b0b0b' },
  frame: { text: 'NU FINISH COLLISION CENTER', color: '#0b0b0b', textColor: LIME },
  title: 'QR code for Nu Finish Collision Center',
};

const qr = await loadQr(readFileSync(here('../../target/wasm32-unknown-unknown/release/symbology.wasm')));
const { svg, report } = styledQr(qr, URL_, style);
const { ok, level, version, score, budget, contrast, print, errors, warnings } = report;
console.log(JSON.stringify({ ok, level, version, score, budget, contrast, print, errors, warnings }, null, 2));
if (!svg) process.exit(1);
writeFileSync(here('./nu-finish-qr.svg'), svg);

const chrome = [process.env.CHROME, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((path) => path && existsSync(path));
if (!chrome) {
  console.log('No Chrome found; skipped the PNG proof.');
  process.exit(0);
}
const { chromium } = createRequire(here('../../js/package.json'))('playwright-core');
const browser = await chromium.launch({ executablePath: chrome });
const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
await page.setContent(`<!doctype html><body style="margin:0;background:#fff">${svg.replace('<svg ', '<svg width="1200" ')}</body>`);
writeFileSync(here('./nu-finish-qr.png'), await page.locator('svg').screenshot());
const frame = await page.evaluate(async (markup) => {
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  await image.decode();
  const width = 600;
  const height = Math.round((width * image.naturalHeight) / image.naturalWidth);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const luma = Array.from({ length: width * height }, (_, i) => Math.round((data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000));
  return { width, height, luma };
}, svg);
await browser.close();
const decoded = qr.decodeText({ ...frame, luma: Uint8Array.from(frame.luma) });
console.log(`Chrome-painted proof decodes to: ${decoded}`);
if (decoded !== URL_) process.exit(1);
