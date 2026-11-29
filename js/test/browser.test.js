// The same build in Chrome: the same matrices as the server, and a code drawn as an SVG,
// painted on a canvas, and read back from the canvas's pixels.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { loadQr } from '../qr.js';
import { wasmPath, fixtures } from './load.js';

const chrome = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((path) => path && existsSync(path));
const loader = readFileSync(fileURLToPath(new URL('../qr.js', import.meta.url)));
const styleModule = readFileSync(fileURLToPath(new URL('../style.js', import.meta.url)));
const wasm = readFileSync(wasmPath);
const siteFile = (name) => readFileSync(fileURLToPath(new URL(`../../site/${name}`, import.meta.url)));
const zubraElement = readFileSync(fileURLToPath(new URL('../dist/symbology-code.js', import.meta.url)));
let browser, server, base;

before(async () => {
  if (!chrome) return;
  server = createServer((req, res) => {
    const path = req.url.replace(/^\/symbology(?:\/|$)/, '/');
    if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(siteFile('index.html'));
    if (path === '/app.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(siteFile('app.js'));
    if (path === '/styles.css') return res.writeHead(200, { 'content-type': 'text/css' }).end(siteFile('styles.css'));
    if (path === '/dist/symbology-code.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(zubraElement);
    if (path === '/assets/qr.js' || path === '/qr.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(loader);
    if (path === '/assets/style.js' || path === '/style.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(styleModule);
    if (path === '/assets/symbology.wasm' || path === '/symbology.wasm') return res.writeHead(200, { 'content-type': 'application/wasm' }).end(wasm);
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>qr</title>');
  });
  await new Promise((done) => server.listen(0, done));
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch({ executablePath: chrome });
});
after(async () => {
  await browser?.close();
  server?.close();
});

test('the browser draws exactly what the server draws', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  const inBrowser = await page.evaluate(async (hexes) => {
    const { loadQr } = await import('/qr.js');
    const qr = await loadQr(await fetch('/symbology.wasm'));
    const bytes = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
    return hexes.map((hex) => Array.from(qr.encode(bytes(hex)).modules).join(''));
  }, fixtures.map(({ bytes }) => Buffer.from(bytes).toString('hex')));
  const onServer = await loadQr(wasm);
  fixtures.forEach((fixture, i) => {
    assert.equal(inBrowser[i], fixture.modules, `fixture ${i} matches the native encoder`);
    assert.equal(inBrowser[i], Array.from(onServer.encode(fixture.bytes).modules).join(''), `fixture ${i} matches the server`);
  });
});

test('an SVG made on the server, painted in the browser, reads back', { skip: !chrome && 'no Chrome' }, async () => {
  const server = await loadQr(wasm);
  const text = 'https://potomac.solutions/t/8F3K?seat=A12';
  const markup = server.svg(text, { title: 'Your ticket' });
  const page = await browser.newPage();
  await page.goto(base);
  const read = await page.evaluate(async (markup) => {
    const { loadQr } = await import('/qr.js');
    const qr = await loadQr(await fetch('/symbology.wasm'));
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 360, height: 360 });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, 360, 360);
    const { data } = context.getImageData(0, 0, 360, 360);
    const luma = new Uint8Array(360 * 360);
    for (let i = 0; i < luma.length; i++) luma[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    return qr.decodeText({ width: 360, height: 360, luma });
  }, markup);
  assert.equal(read, text);
});

test('styled codes painted by Chrome, logo and all, read back', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  const results = await page.evaluate(async () => {
    const { loadQr } = await import('/qr.js');
    const { styledQr, PRESETS } = await import('/style.js');
    const qr = await loadQr(await fetch('/symbology.wasm'));
    const url = 'https://journey-to-code.org/cards/jane-doe';
    // A busy, dark logo: the worst case for a reader, since it looks like modules.
    const checker = Array.from({ length: 64 }, (_, i) => ((i + Math.floor(i / 8)) % 2 ? `<rect x="${i % 8}" y="${Math.floor(i / 8)}" width="1" height="1"/>` : '')).join('');
    const logo = { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><g fill="#000">${checker}</g></svg>`, size: 0.22 };
    const read = async (svg) => {
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      await image.decode();
      const width = 420;
      const height = Math.round((width * image.naturalHeight) / image.naturalWidth) || width;
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);
      const luma = new Uint8Array(width * height);
      for (let i = 0; i < luma.length; i++) luma[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
      try {
        return qr.decodeText({ width, height, luma });
      } catch (error) {
        return `error: ${error.code}`;
      }
    };
    const out = [];
    for (const preset of Object.keys(PRESETS)) {
      const { svg, report } = styledQr(qr, url, { preset, logo, frame: { text: 'SCAN ME', color: '#111111' } });
      out.push({ preset, ok: report.ok, errors: report.errors, read: svg ? await read(svg) : null });
    }
    return { url, out };
  });
  for (const { preset, ok, errors, read } of results.out) {
    assert.ok(ok, `${preset}: ${errors.join('; ')}`);
    assert.equal(read, results.url, `${preset} reads back from Chrome's pixels`);
  }
});

test('linear barcodes encode, scan, and render in the browser', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  const result = await page.evaluate(async () => {
    const { loadQr } = await import('/qr.js');
    const qr = await loadQr(await fetch('/symbology.wasm'));
    const code = qr.encodeEan13('400638133393');
    const scale = 3;
    const width = code.width * scale;
    const height = 68;
    const luma = new Uint8Array(width * height).fill(255);
    for (let x = 0; x < code.width; x++) {
      if (code.modules[x]) {
        for (let y = 0; y < height; y++) luma.fill(0, y * width + x * scale, y * width + (x + 1) * scale);
      }
    }
    return {
      type: code.type,
      width: code.width,
      decoded: qr.decodeBarcodeScanline(luma.subarray(34 * width, 35 * width)),
      scanned: qr.scanFrame({ width, height, luma }),
      svg: qr.barcodeSvg(code, { title: 'EAN-13' }),
    };
  });
  assert.equal(result.type, 'ean13');
  assert.equal(result.width, 117);
  assert.deepEqual(result.decoded, { type: 'ean13', data: '4006381333931' });
  assert.deepEqual(result.scanned, { type: 'ean13', data: '4006381333931' });
  assert.match(result.svg, /aria-label="EAN-13"/);
  assert.match(result.svg, /viewBox="0 0 117 60"/);
});

test('static demo generates codes and scans an uploaded image', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await page.waitForSelector('#preview svg');
  await page.locator('#format').selectOption('ean13');
  await page.locator('#payload').fill('400638133393');
  await page.locator('#generate').click();
  await page.waitForFunction(() => document.querySelector('#preview-type')?.textContent === 'EAN13');
  assert.match(await page.locator('#preview').innerHTML(), /<svg/);

  await page.locator('#format').selectOption('qr');
  await page.locator('#payload').fill('symbology demo scan');
  await page.locator('#generate').click();
  const svgMarkup = await page.locator('#preview').innerHTML();
  const imageSvg = svgMarkup.replace('<svg ', '<svg width="420" height="420" ');
  await page.locator('#image-file').setInputFiles({
    name: 'demo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(imageSvg),
  });
  await page.waitForFunction(() => !document.querySelector('#scan-result')?.hidden);
  assert.equal(await page.locator('#result-type').textContent(), 'QR');
  assert.equal(await page.locator('#result-data').textContent(), 'symbology demo scan');
});

test('static demo designs a business-card code with a logo, and refuses an unscannable one', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok'));
  await page.locator('#style-url').fill('https://nu-finish.com?ref=businesscard');
  await page.locator('#style-preset').selectOption('liquid');
  await page.locator('#style-logo').setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#5df12d"/></svg>'),
  });
  await page.locator('#style-frame-text').fill('Scan me');
  await page.waitForFunction(() => document.querySelector('#style-logo-name')?.textContent === 'logo.svg');
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok') && document.querySelector('#style-preview svg image'));
  assert.match(await page.locator('#style-summary').textContent(), /LEVEL H/);
  assert.equal(await page.locator('#style-download').isEnabled(), true);

  const decoded = await page.evaluate(async () => {
    const markup = document.querySelector('#style-preview').innerHTML;
    const image = new Image();
    image.src = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    await image.decode();
    const width = 480;
    const height = Math.round((width * image.naturalHeight) / image.naturalWidth);
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const luma = new Uint8Array(width * height);
    for (let i = 0; i < luma.length; i++) luma[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    const { loadQr } = await import('/assets/qr.js');
    return (await loadQr(await fetch('/assets/symbology.wasm'))).decodeText({ width, height, luma });
  });
  assert.equal(decoded, 'https://nu-finish.com?ref=businesscard');

  await page.locator('#style-foreground').evaluate((input) => {
    input.value = '#eeeeee';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-bad'));
  assert.equal(await page.locator('#style-download').isEnabled(), false);
  assert.match(await page.locator('#style-notes').textContent(), /contrast/);
});

test('Zubra element loads the packaged WASM and generates a QR code', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  await page.evaluate(async () => {
    await import('/dist/symbology-code.js');
    const element = document.createElement('symbology-code');
    element.setAttribute('value', 'widget integration test');
    document.body.append(element);
  });
  const element = page.locator('symbology-code');
  await element.locator('svg:not([hidden])').waitFor();
  assert.equal(await element.locator('select').inputValue(), 'qr');

  const decoded = await page.evaluate(async () => {
    const element = document.querySelector('symbology-code');
    const image = new Image();
    const markup = new XMLSerializer().serializeToString(element.querySelector('svg'));
    image.src = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 360, height: 360 });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const luma = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < luma.length; i++) luma[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    const { loadQr } = await import('/qr.js');
    return (await loadQr()).decodeText({ width: canvas.width, height: canvas.height, luma });
  });
  assert.equal(decoded, 'widget integration test');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    element.getByRole('link', { name: 'Download SVG' }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'symbology-qr.svg');
});
