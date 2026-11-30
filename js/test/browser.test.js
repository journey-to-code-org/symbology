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
const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#0b0b0b"/><circle cx="5" cy="5" r="3" fill="#5df12d"/></svg>';
const wasm = readFileSync(wasmPath);
const siteFile = (name) => readFileSync(fileURLToPath(new URL(`../../site/${name}`, import.meta.url)));
const zubraElement = readFileSync(fileURLToPath(new URL('../dist/symbology-code.js', import.meta.url)));
let browser, server, base;

before(async () => {
  if (!chrome) return;
  server = createServer((req, res) => {
    const path = req.url.replace(/\?.*$/, '').replace(/^\/symbology(?:\/|$)/, '/');
    if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(siteFile('index.html'));
    if (path === '/app.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(siteFile('app.js'));
    if (path === '/styles.css') return res.writeHead(200, { 'content-type': 'text/css' }).end(siteFile('styles.css'));
    if (['/compress.js', '/art.js', '/eggs.js'].includes(path)) return res.writeHead(200, { 'content-type': 'text/javascript' }).end(siteFile(path.slice(1)));
    if (path === '/hero/') return res.writeHead(200, { 'content-type': 'text/html' }).end(siteFile('hero/index.html'));
    const egg = /^\/egg\/([a-z]+)\/?$/.exec(path);
    if (egg) return res.writeHead(200, { 'content-type': 'text/html' }).end(siteFile(`egg/${egg[1]}/index.html`));
    if (path === '/dist/symbology-code.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(zubraElement);
    if (path === '/assets/qr.js' || path === '/qr.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(loader);
    if (path === '/assets/style.js' || path === '/style.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(styleModule);
    if (path === '/assets/ai.js' || path === '/assets/schema.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(fileURLToPath(new URL(`..${path.slice(7)}`, import.meta.url))));
    if (path === '/logo.svg') return res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(LOGO_SVG);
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

/** Wait for the studio to finish checking and pass. */
const studioOk = (page) => page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok') && document.querySelector('#style-preview svg'));

test('static demo generates codes and scans an uploaded image', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await studioOk(page);
  await page.locator('#format').selectOption('ean13');
  await page.waitForFunction(() => document.querySelector('#preview-type')?.textContent === 'EAN-13');
  await page.locator('#payload').fill('400638133393');
  await studioOk(page);
  assert.match(await page.locator('#style-preview').innerHTML(), /<svg/);
  assert.equal(await page.locator('#qr-style').isVisible(), false, 'QR controls hide for a barcode');
  assert.equal(await page.locator('#bar-style').isVisible(), true);

  await page.locator('#format').selectOption('qr');
  await page.locator('#payload').fill('symbology demo scan');
  await page.waitForFunction(() => document.querySelector('#style-preview svg')?.getAttribute('aria-label') === 'QR code for symbology demo scan');
  await studioOk(page);
  const svgMarkup = await page.locator('#style-preview').innerHTML();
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
  await page.locator('#payload').fill('https://nu-finish.com?ref=businesscard');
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

/** Paint `markup` in the page at 480 px wide and decode it with the packaged loader. */
const decodeInPage = (page, markup) => page.evaluate(async (svg) => {
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await image.decode();
  const width = 480;
  const height = Math.round((width * image.naturalHeight) / image.naturalWidth);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const luma = new Uint8Array(width * height);
  for (let i = 0; i < luma.length; i++) luma[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
  const { loadQr } = await import('/qr.js');
  return (await loadQr()).decodeText({ width, height, luma });
}, markup);

test('the demo compresses an oversized photo under the limit instead of refusing it', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok'));
  // Random pixels don't compress, so this is the worst case: an ~8 MB PNG to bring under 150 kB.
  // It is generated in the page, not stored in the repository.
  const noise = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 1600 });
    const context = canvas.getContext('2d');
    const pixels = context.createImageData(1600, 1600);
    let seed = 7;
    for (let i = 0; i < pixels.data.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      pixels.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
    }
    context.putImageData(pixels, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  assert.ok(noise.length > 1_000_000, 'the fixture is far over the 150 kB limit');
  await page.locator('#style-logo').setInputFiles({ name: 'big-photo.png', mimeType: 'image/png', buffer: Buffer.from(noise) });
  await page.waitForFunction(() => /→ .* \(was /.test(document.querySelector('#style-logo-name')?.textContent ?? ''), null, { timeout: 60000 });
  const label = await page.locator('#style-logo-name').textContent();
  assert.doesNotMatch(label, /still over the limit/, label);
  const kb = Number(/→ ([\d.]+) kB/.exec(label)?.[1]);
  assert.ok(kb > 0 && kb <= 150, label);
  // The preview re-renders a moment after the label changes, so wait for the new logo to appear.
  await page.locator('#style-preview svg image').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok'));
  assert.match(await page.locator('#style-badge').textContent(), /SCANS/);
  assert.equal(await page.locator('#style-download').isEnabled(), true);
});

test('the demo downloads a PNG, and a Canva kit: the code without an image inside, and the logo on its own sheet', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  await page.goto(`${base}/symbology/`);
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok'));
  assert.equal(await page.locator('#style-download-canva').isVisible(), false, 'no kit without a logo');
  await page.locator('#style-logo').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(LOGO_SVG) });
  await page.locator('#style-frame-text').fill('Scan me');
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok') && document.querySelector('#style-preview svg image'));
  await page.waitForFunction(() => !document.querySelector('#style-download-canva').disabled);
  assert.equal(await page.locator('#style-canva-hint').isVisible(), true);

  const read = async (download) => new Uint8Array(readFileSync(await download.path()));
  const [png] = await Promise.all([page.waitForEvent('download'), page.locator('#style-download-png').click()]);
  assert.equal(png.suggestedFilename(), 'symbology-qr.png');

  const downloads = [];
  page.on('download', (download) => downloads.push(download));
  await page.locator('#style-download-canva').click();
  for (let i = 0; downloads.length < 2 && i < 50; i++) await page.waitForTimeout(100);
  const names = downloads.map((download) => download.suggestedFilename()).sort();
  assert.deepEqual(names, ['symbology-qr-canva.svg', 'symbology-qr-logo.png']);
  const kitSvg = new TextDecoder().decode(await read(downloads.find((d) => d.suggestedFilename().endsWith('.svg'))));
  assert.doesNotMatch(kitSvg, /<image |data:/, 'no image inside, so Canva opens it');

  // The PNG still scans; the logo sheet has the code's shape, is clear outside the logo and filled
  // where the logo sits, so the two line up when given the same size and position.
  const pngBytes = Array.from(await read(png));
  const sheetBytes = Array.from(await read(downloads.find((d) => d.suggestedFilename().endsWith('.png'))));
  const result = await page.evaluate(async ({ pngBytes, sheetBytes, kitSvg }) => {
    const paint = async (bytes, type) => {
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
    };
    const card = await paint(pngBytes, 'image/png');
    const sheet = await paint(sheetBytes, 'image/png');
    const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(kitSvg).map(Number);
    const width = 600;
    const height = Math.round((width * card.height) / card.width);
    const small = Object.assign(document.createElement('canvas'), { width, height });
    const image = new Image();
    image.src = URL.createObjectURL(new Blob([new Uint8Array(pngBytes)], { type: 'image/png' }));
    await image.decode();
    const context = small.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const luma = new Uint8Array(width * height);
    for (let i = 0; i < luma.length; i++) luma[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    const { loadQr } = await import('/assets/qr.js');
    const decoded = (await loadQr(await fetch('/assets/symbology.wasm'))).decodeText({ width, height, luma });
    const alpha = (x, y) => sheet.data[(Math.round(y) * sheet.width + Math.round(x)) * 4 + 3];
    const scale = sheet.width / w;
    // The symbol fills the square above the frame band, and the logo sits at its centre.
    const centre = [w / 2, w / 2];
    return {
      decoded,
      card: [card.width, card.height],
      sheet: [sheet.width, sheet.height],
      ratio: w / h,
      corner: alpha(2, 2),
      centre: alpha(centre[0] * scale, centre[1] * scale),
    };
  }, { pngBytes, sheetBytes, kitSvg });
  assert.equal(result.decoded, 'https://example.com/jane-doe?ref=card');
  assert.deepEqual(result.sheet, result.card, 'the logo sheet is the size of the PNG');
  assert.ok(Math.abs(result.card[0] / result.card[1] - result.ratio) < 0.01, 'and the shape of the SVG');
  assert.equal(result.corner, 0, 'clear outside the logo');
  assert.equal(result.centre, 255, 'filled where the logo sits');
});

test('the studio styles every barcode format, reads it back, and downloads it as SVG and PNG', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  await page.goto(`${base}/symbology/`);
  await studioOk(page);
  const shapes = ['square', 'rounded', 'pill', 'skyline', 'wave'];
  for (const [i, [format, data, expected]] of [['code128', 'TICKET-42', 'TICKET-42'], ['code39', 'HELLO-39', 'HELLO-39'], ['ean13', '400638133393', '4006381333931']].entries()) {
    await page.locator('#format').selectOption(format);
    await page.locator('#payload').fill(data);
    for (const shape of shapes) {
      await page.locator('#bar-shape').selectOption(shape);
      await page.waitForFunction((label) => document.querySelector('#style-preview svg')?.getAttribute('aria-label')?.endsWith(label), data);
      await studioOk(page);
      // Paint the preview at a whole 4 px a module and read it with the page's own frame scanner.
      // (Its EAN-13 reader misses fractional scales, styled or plain, so the scale is kept whole.)
      const preview = await page.locator('#style-preview').innerHTML();
      const modules = Number(/viewBox="0 0 ([\d.]+)/.exec(preview)[1]);
      const markup = preview.replace('<svg ', `<svg width="${modules * 4}" `);
      const read = await page.evaluate(async (svg) => {
        const image = new Image();
        image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        const luma = new Uint8Array(canvas.width * canvas.height);
        for (let p = 0; p < luma.length; p++) luma[p] = (data[p * 4] * 299 + data[p * 4 + 1] * 587 + data[p * 4 + 2] * 114) / 1000;
        const { loadQr } = await import('/assets/qr.js');
        const result = (await loadQr(await fetch('/assets/symbology.wasm'))).scanFrame({ width: canvas.width, height: canvas.height, luma });
        return { type: result.type, data: result.data };
      }, markup);
      assert.deepEqual(read, { type: format, data: expected }, `${format} ${shape}`);
    }
    if (i === 0) {
      // A gradient, a custom caption, then no caption.
      await page.locator('#bar-fade').evaluate((input) => { input.value = '#8d2d5a'; input.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.locator('#bar-caption').fill('ADMIT ONE');
      await studioOk(page);
      await page.waitForFunction(() => /linearGradient/.test(document.querySelector('#style-preview').innerHTML) && /ADMIT ONE/.test(document.querySelector('#style-preview').innerHTML));
      await page.locator('#bar-no-caption').check();
      await page.waitForFunction(() => !/<text/.test(document.querySelector('#style-preview').innerHTML));
      assert.equal(await page.locator('#style-download-canva').isVisible(), false, 'no Canva kit for a barcode');
      const [svg] = await Promise.all([page.waitForEvent('download'), page.locator('#style-download').click()]);
      assert.equal(svg.suggestedFilename(), 'symbology-code128.svg');
      const [png] = await Promise.all([page.waitForEvent('download'), page.locator('#style-download-png').click()]);
      assert.equal(png.suggestedFilename(), 'symbology-code128.png');
      await page.locator('#bar-no-caption').uncheck();
    }
  }
  // Content typed for one format is kept when switching away and back.
  await page.locator('#format').selectOption('qr');
  assert.equal(await page.locator('#payload').inputValue(), 'https://example.com/jane-doe?ref=card');
  await page.locator('#format').selectOption('code128');
  assert.equal(await page.locator('#payload').inputValue(), 'TICKET-42');
  // A bad EAN-13 is refused in plain words, and nothing can be downloaded.
  await page.locator('#format').selectOption('ean13');
  await page.locator('#payload').fill('12345');
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-bad'));
  assert.match(await page.locator('#style-notes').textContent(), /EAN-13 takes 12 digits/);
  assert.equal(await page.locator('#style-download').isEnabled(), false);
});

/** Answer the page's Claude calls with `replies` in turn, and record each request. */
async function fakeClaude(page, replies, { status = 200 } = {}) {
  const requests = [];
  await page.route('https://api.anthropic.com/v1/messages', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    requests.push({ headers: request.headers(), body: JSON.parse(request.postData()) });
    const text = replies[Math.min(requests.length - 1, replies.length - 1)];
    const body = status === 200 ? { content: [{ type: 'text', text }], stop_reason: 'end_turn' } : { error: { message: text } };
    await route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  return requests;
}

test('Describe it: the model designs the code, the page verifies it, and controls adjust it', { skip: !chrome && 'no Chrome' }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const requests = await fakeClaude(page, [
    JSON.stringify({ colors: { foreground: '#eeeeee', background: '#ffffff' } }),
    JSON.stringify({ modules: { shape: 'dot', scale: 0.9 }, eyes: { frame: 'circle', ball: 'leaf' }, colors: { foreground: { type: 'linear', angle: 45, stops: ['#0b2545', '#5a1e3c'] }, eyeBall: '#8d6a00', background: '#fffaf0' }, frame: { text: 'SEE OUR WORK', color: '#0b2545', textColor: '#fffaf0' }, title: 'Law firm card' }),
  ]);
  await page.goto(`${base}/symbology/`);
  await studioOk(page);
  await page.locator('#ai-panel summary').first().click();

  // Nothing is sent without a brief and a key.
  await page.locator('#ai-design').click();
  assert.match(await page.locator('#ai-status').textContent(), /Describe the look/);
  await page.locator('#ai-surprise').click();
  assert.ok((await page.locator('#ai-brief').inputValue()).length > 10, 'Surprise me fills the brief');
  await page.locator('#ai-design').click();
  assert.match(await page.locator('#ai-status').textContent(), /API key/);
  assert.equal(await page.locator('#ai-key').isVisible(), true, 'the settings open to ask for it');
  assert.equal(requests.length, 0);

  await page.locator('#ai-brief').fill('Elegant navy and gold for a law firm');
  await page.locator('#ai-key').fill('sk-ant-test');
  await page.locator('#ai-design').click();
  await page.waitForFunction(() => /verified/.test(document.querySelector('#ai-status').textContent));
  assert.match(await page.locator('#ai-status').textContent(), /after 2 tries/, 'the refused first proposal went back to the model');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].headers['x-api-key'], 'sk-ant-test');
  assert.equal(requests[0].headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(requests[0].body.model, 'claude-opus-5-5');
  assert.match(requests[0].body.messages[0].content, /Brief: Elegant navy and gold/);
  assert.match(requests[1].body.messages.at(-1).content, /contrast/);

  // The design is drawn (gradient kept), and the controls show what they can.
  await studioOk(page);
  const preview = () => page.locator('#style-preview').innerHTML();
  assert.match(await preview(), /linearGradient/);
  assert.match(await preview(), /SEE OUR WORK/);
  assert.equal(await page.locator('#style-shape').inputValue(), 'dot');
  assert.equal(await page.locator('#style-eye-frame').inputValue(), 'circle');
  assert.equal(await page.locator('#style-foreground').inputValue(), '#0b2545');
  assert.equal(await page.locator('#style-frame-text').inputValue(), 'SEE OUR WORK');

  // Changing one control overrides only that part.
  await page.locator('#style-shape').selectOption('square');
  await studioOk(page);
  assert.match(await preview(), /linearGradient/, 'the gradient survives a shape change');
  await page.locator('#style-foreground').evaluate((input) => { input.value = '#123456'; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForFunction(() => !/linearGradient/.test(document.querySelector('#style-preview').innerHTML));
  await studioOk(page);

  // Undo puts the controls back as they were.
  await page.locator('#ai-undo').click();
  await studioOk(page);
  assert.equal(await page.locator('#style-shape').inputValue(), '');
  assert.equal(await page.locator('#style-frame-text').inputValue(), '');
  assert.equal(await page.locator('#ai-undo').isVisible(), false);

  // The key is not kept unless asked.
  assert.equal(await page.evaluate(() => localStorage.getItem('symbology-ai')), null);
  await page.locator('#ai-remember').check();
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('symbology-ai'))).key, 'sk-ant-test');
  await page.reload();
  await studioOk(page);
  assert.equal(await page.locator('#ai-key').inputValue(), 'sk-ant-test');
  await page.locator('#ai-panel summary').first().click();
  await page.locator('#ai-settings summary').click();
  await page.locator('#ai-remember').uncheck();
  assert.equal(await page.evaluate(() => localStorage.getItem('symbology-ai')), null);
  await context.close();
});

test('Describe it designs barcodes too, and explains provider errors', { skip: !chrome && 'no Chrome' }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const requests = await fakeClaude(page, [JSON.stringify({ bars: 'skyline', height: 60, colors: { bars: { type: 'linear', stops: ['#7a1f5c', '#a33a28'] }, background: '#fff4ec' }, caption: 'GOLDEN HOUR' })]);
  await page.goto(`${base}/symbology/`);
  await studioOk(page);
  await page.locator('#format').selectOption('code128');
  await studioOk(page);
  await page.locator('#ai-panel summary').first().click();
  await page.locator('#ai-brief').fill('A festival wristband at sunset');
  await page.locator('#ai-settings summary').click();
  await page.locator('#ai-key').fill('sk-ant-test');
  await page.locator('#ai-design').click();
  await page.waitForFunction(() => /verified/.test(document.querySelector('#ai-status').textContent));
  assert.match(requests[0].body.system, /linear barcodes/);
  assert.match(requests[0].body.messages[0].content, /Format: Code 128/);
  await studioOk(page);
  assert.equal(await page.locator('#bar-shape').inputValue(), 'skyline');
  assert.equal(await page.locator('#bar-colour').inputValue(), '#7a1f5c');
  assert.equal(await page.locator('#bar-fade').inputValue(), '#a33a28');
  assert.equal(await page.locator('#bar-caption').inputValue(), 'GOLDEN HOUR');
  assert.match(await page.locator('#style-preview').innerHTML(), /GOLDEN HOUR/);
  // Switching format sets the barcode design aside.
  await page.locator('#format').selectOption('qr');
  assert.equal(await page.locator('#ai-undo').isVisible(), false);
  await context.close();

  const failing = await browser.newContext();
  const errorPage = await failing.newPage();
  await fakeClaude(errorPage, ['invalid x-api-key'], { status: 401 });
  await errorPage.goto(`${base}/symbology/`);
  await studioOk(errorPage);
  await errorPage.locator('#ai-panel summary').first().click();
  await errorPage.locator('#ai-brief').fill('anything');
  await errorPage.locator('#ai-settings summary').click();
  await errorPage.locator('#ai-key').fill('bad');
  await errorPage.locator('#ai-design').click();
  await errorPage.waitForFunction(() => document.querySelector('#ai-status').classList.contains('is-error'));
  assert.match(await errorPage.locator('#ai-status').textContent(), /401: invalid x-api-key/);
  assert.match(await errorPage.locator('#ai-design').textContent(), /Design it/, 'the button is ready again');
  await failing.close();
});

/**
 * Serve the demo as a deploy with the AI service at https://ai.test, and fake that service:
 * `/me` and `/design` answer from `state`, and each request is recorded.
 */
async function hostedDemo(page, state) {
  const requests = [];
  await page.route(`${base}/symbology/`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('__AI_SERVICE__', 'https://ai.test') });
  });
  await page.route('https://ai.test/**', async (route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname;
    requests.push({ path, headers: request.headers(), body: request.postData() ? JSON.parse(request.postData()) : null });
    const reply = (status, body, delay = 0) => new Promise((resolve) => setTimeout(resolve, delay)).then(() => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }));
    if (path === '/me') return state.me.status === 200 ? reply(200, { user: { id: 'github:42', name: 'octo' }, quota: state.quota }) : reply(state.me.status, { error: 'Sign in' });
    if (path === '/design') {
      const next = state.designs.shift();
      if (next.quota) state.quota = next.quota;
      return reply(next.status, next.body, next.delay ?? 0);
    }
    return reply(404, {});
  });
  return requests;
}

/** A session token shaped like the service's: base64url JSON, a dot, a signature. */
const fakeSession = (name) => `${Buffer.from(JSON.stringify({ sub: 'github:42', name, exp: 9e9 })).toString('base64url')}.sig`;
const quota = (left) => ({ limit: 3, used: 3 - left, left, resetsAt: new Date(Date.now() + 5 * 3600_000).toISOString() });

test('Symbology AI: sign in with GitHub or Google, three designs a day shown as pips, progress while designing', { skip: !chrome && 'no Chrome' }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const state = {
    me: { status: 200 },
    quota: quota(2),
    designs: [
      { status: 200, delay: 700, body: { style: { modules: { shape: 'dot', scale: 0.9 }, colors: { foreground: { type: 'linear', stops: ['#0b2545', '#5a1e3c'] }, background: '#fffaf0' } }, score: 80, attempts: 1, quota: quota(1) } },
      { status: 429, body: { error: "That's today's 3 designs used. More tomorrow.", quota: quota(0) } },
    ],
  };
  const requests = await hostedDemo(page, state);

  // Signed out: the sign-in buttons point at the service, and designing waits for a sign-in.
  await page.goto(`${base}/symbology/`);
  await studioOk(page);
  await page.locator('#ai-panel summary').first().click();
  assert.equal(await page.locator('#ai-signin-github').getAttribute('href'), 'https://ai.test/auth/github/start');
  assert.equal(await page.locator('#ai-signin-google').getAttribute('href'), 'https://ai.test/auth/google/start');
  assert.equal(await page.locator('#ai-design').isDisabled(), true);
  assert.equal(await page.locator('#ai-settings').isVisible(), false, 'no key needed for Symbology AI');
  await page.locator('input[name="ai-mode"][value="own"]').check();
  assert.equal(await page.locator('#ai-settings').isVisible(), true, 'own key is still there');
  await page.locator('input[name="ai-mode"][value="hosted"]').check();

  // Back from sign-in: the session comes in the fragment, which is then cleared from the address.
  await page.goto(`${base}/symbology/#ai-session=${encodeURIComponent(fakeSession('octo'))}`);
  await studioOk(page);
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(await page.evaluate(() => localStorage.getItem('symbology-ai-session')), fakeSession('octo'));
  await page.waitForFunction(() => /2 of 3 designs left today/.test(document.querySelector('#ai-quota-text').textContent));
  assert.equal(await page.locator('#ai-user').textContent(), 'octo');
  assert.equal(await page.locator('.ai-quota-pip.is-left').count(), 2);
  assert.equal(requests.find((r) => r.path === '/me').headers.authorization, `Bearer ${fakeSession('octo')}`);

  // A design: the progress bar shows while waiting; the pips drop to one.
  await page.locator('#ai-brief').fill('navy and plum');
  await page.locator('#ai-design').click();
  await page.locator('#ai-progress').waitFor({ state: 'visible' });
  await page.waitForFunction(() => /verified/.test(document.querySelector('#ai-status').textContent));
  const sent = requests.find((r) => r.path === '/design');
  assert.equal(sent.headers.authorization, `Bearer ${fakeSession('octo')}`);
  assert.deepEqual(sent.body, { format: 'qr', data: 'https://example.com/jane-doe?ref=card', prompt: 'navy and plum' });
  assert.equal(await page.locator('.ai-quota-pip.is-left').count(), 1);
  await studioOk(page);
  assert.match(await page.locator('#style-preview').innerHTML(), /linearGradient/);
  assert.equal(await page.locator('#style-shape').inputValue(), 'dot');
  await page.locator('#ai-progress').waitFor({ state: 'hidden' });

  // Out of designs: said plainly, pips empty, button off.
  await page.locator('#ai-design').click();
  await page.waitForFunction(() => document.querySelector('#ai-status').classList.contains('is-error'));
  assert.match(await page.locator('#ai-status').textContent(), /today's 3 designs used/);
  assert.equal(await page.locator('.ai-quota-pip.is-left').count(), 0);
  assert.match(await page.locator('#ai-quota-text').textContent(), /You've used today's 3 designs\. More in \d/);
  assert.equal(await page.locator('#ai-design').isDisabled(), true);

  // Sign out forgets the session.
  await page.locator('#ai-signout').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('symbology-ai-session')), null);
  assert.equal(await page.locator('#ai-signin-github').isVisible(), true);
  await context.close();
});

test('Symbology AI: an expired sign-in or a sign-in error is explained', { skip: !chrome && 'no Chrome' }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await hostedDemo(page, { me: { status: 401 }, quota: quota(3), designs: [] });
  await page.goto(`${base}/symbology/#ai-session=${encodeURIComponent(fakeSession('octo'))}`);
  await studioOk(page);
  await page.waitForFunction(() => /expired/.test(document.querySelector('#ai-status').textContent));
  assert.equal(await page.evaluate(() => localStorage.getItem('symbology-ai-session')), null);
  await page.goto(`${base}/symbology/#ai-error=${encodeURIComponent('Could not sign in: GitHub did not sign you in')}`);
  await studioOk(page);
  assert.match(await page.locator('#ai-status').textContent(), /GitHub did not sign you in/);
  assert.equal(await page.locator('#ai-panel').getAttribute('open'), '');
  await context.close();
});

test('without an AI service, the page offers only own keys', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await studioOk(page);
  await page.locator('#ai-panel summary').first().click();
  assert.equal(await page.locator('#ai-hosted').isVisible(), false);
  assert.equal(await page.locator('#ai-design').isDisabled(), false);
  await page.close();
});

test('the demo re-encodes a WebP logo, which Canva cannot open inside an SVG', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await page.waitForFunction(() => document.querySelector('#style-badge')?.classList.contains('is-ok'));
  const webp = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const context = canvas.getContext('2d');
    context.fillStyle = '#c00';
    context.fillRect(8, 8, 48, 48);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.locator('#style-logo').setInputFiles({ name: 'logo.webp', mimeType: 'image/webp', buffer: Buffer.from(webp) });
  await page.locator('#style-preview svg image').waitFor({ timeout: 15000 });
  const href = await page.locator('#style-preview svg image').getAttribute('href');
  assert.match(href, /^data:image\/png;base64,/);
});

test('the demo has dark mode that follows the system, can be overridden, and remembers the choice', { skip: !chrome && 'no Chrome' }, async () => {
  const context = await browser.newContext({ colorScheme: 'dark' });
  const page = await context.newPage();
  await page.goto(`${base}/symbology/`);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(15, 23, 20)');
  await page.locator('#theme-toggle').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  await page.reload();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', 'the choice is remembered');
  await context.close();
});

/** Paint `markup` at `width` px and return 8-bit luma, as a phone camera would see the card. */
const paintToLuma = (page, markup, width) => page.evaluate(async ({ svg, width }) => {
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await image.decode();
  const height = Math.round((width * image.naturalHeight) / image.naturalWidth);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const luma = Array.from({ length: width * height }, (_, i) => Math.round((data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000));
  return { width, height, luma };
}, { svg: markup, width });

test('the hero cards are a random styled QR and barcode, and scanning each one reveals its egg', { skip: !chrome && 'no Chrome' }, async () => {
  const { EGGS, eggFromScan } = await import('../../site/eggs.js');
  const qr = await loadQr(wasm);
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await page.locator('#hero-qr svg').waitFor();
  await page.locator('#hero-bar svg').waitFor();
  assert.equal(await page.locator('#egg-trigger, #egg-popover, #eggs').count(), 0, 'no eggs in the nav or a section');

  // The QR card decodes to its egg's page.
  const qrSlug = await page.locator('#hero-qr').getAttribute('data-egg');
  const qrFrame = await paintToLuma(page, await page.locator('#hero-qr').innerHTML(), 360);
  const qrText = qr.decodeText({ ...qrFrame, luma: Uint8Array.from(qrFrame.luma) });
  assert.equal(eggFromScan(qrText)?.slug, qrSlug, `the QR card reveals its egg: ${qrText}`);

  // The barcode card decodes to its egg's code.
  const barSlug = await page.locator('#hero-bar').getAttribute('data-egg');
  const barFrame = await paintToLuma(page, await page.locator('#hero-bar').innerHTML(), 720);
  const barScan = qr.scanFrame({ ...barFrame, luma: Uint8Array.from(barFrame.luma) });
  assert.equal(eggFromScan(barScan.data)?.slug, barSlug, `the barcode card reveals its egg: ${barScan.data}`);
  assert.notEqual(qrSlug, barSlug, 'the two cards hold different eggs');
  assert.ok(EGGS.some((egg) => egg.slug === qrSlug) && EGGS.some((egg) => egg.slug === barSlug));
  await page.close();

  // A fresh pair on each load.
  const pairs = new Set();
  for (let i = 0; i < 8; i++) {
    const again = await browser.newPage();
    await again.goto(`${base}/symbology/`);
    await again.locator('#hero-bar svg').waitFor();
    pairs.add(`${await again.locator('#hero-qr').getAttribute('data-egg')}/${await again.locator('#hero-bar').getAttribute('data-egg')}`);
    await again.close();
  }
  assert.ok(pairs.size >= 2, `the eggs change between loads: ${[...pairs].join(', ')}`);
});

test("the demo's scanner reveals the egg when it reads a hero card", { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/symbology/`);
  await page.locator('#hero-bar svg').waitFor();
  const slug = await page.locator('#hero-bar').getAttribute('data-egg');
  const markup = (await page.locator('#hero-bar').innerHTML()).replace('<svg ', '<svg width="900" ');
  await page.locator('#image-file').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(markup) });
  await page.locator('#result-egg:not([hidden])').waitFor();
  const { EGGS } = await import('../../site/eggs.js');
  const egg = EGGS.find((e) => e.slug === slug);
  assert.equal(await page.locator('#result-egg-name').textContent(), egg.name);
  assert.equal(await page.locator('#result-egg-link').getAttribute('href'), egg.url);
  assert.match(await page.locator('#scan-status').textContent(), /easter egg/);
});

test('every egg page shows its own code, and the code scans back to that page', { skip: !chrome && 'no Chrome' }, async () => {
  const { EGGS } = await import('../../site/eggs.js');
  const page = await browser.newPage();
  for (const egg of EGGS) {
    await page.goto(`${base}/symbology/egg/${egg.slug}/`);
    const code = page.locator('main .code svg');
    assert.equal(await code.isVisible(), true, `${egg.slug}: a code on the page`);
    const box = await code.boundingBox();
    assert.ok(box.width >= 150, `${egg.slug}: big enough to scan from a screen (${box.width} px)`);
    assert.equal(await decodeInPage(page, await code.evaluate((svg) => svg.outerHTML)), egg.url, egg.slug);
  }
});

test('every hero egg is a code that scans', async () => {
  const { EGGS } = await import('../../site/eggs.js');
  const { styledQr } = await import('../style.js');
  const qr = await loadQr(wasm);
  for (const egg of EGGS) {
    assert.ok(styledQr(qr, egg.url, egg.style).report.ok, `${egg.name}: QR verifies`);
    assert.ok(qr.encodeCode128(egg.code).width < 220, `${egg.name}: barcode stays short enough for the card`);
  }
});

test('every easter egg links to a page that exists on the site', { skip: !chrome && 'no Chrome' }, async () => {
  const { EGGS, SITE_BASE } = await import('../../site/eggs.js');
  const targets = [...EGGS.map((egg) => ({ name: egg.name, url: egg.url, heading: new RegExp(egg.name) }))];
  for (const target of targets) {
    assert.ok(target.url.startsWith(SITE_BASE), `${target.name} points at the site: ${target.url}`);
    const path = new URL(target.url).pathname.replace(/^\/symbology/, '');
    const page = await browser.newPage();
    const response = await page.goto(`${base}${path}`);
    assert.equal(response.status(), 200, `${target.name} at ${path}`);
    assert.match(await page.locator('h1').textContent(), target.heading);
    await page.close();
  }
});
test('Zubra element draws a styled code from attributes: preset, fetched logo, call to action', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  await page.evaluate(async () => {
    await import('/dist/symbology-code.js');
    document.body.innerHTML = `<symbology-code value="https://nu-finish.com?ref=businesscard" preset="liquid"
      logo="/logo.svg" logo-size="0.24" cta="SCAN ME"
      qr-style='{"colors":{"foreground":"#0b0b0b","eyeBall":"#238010","background":"#f6ffef"}}'></symbology-code>`;
  });
  const element = page.locator('symbology-code');
  await element.locator('.art:not([hidden]) svg').waitFor();
  assert.match(await element.locator('.verdict').textContent(), /Scans · level H/);
  const markup = await element.locator('.art').innerHTML();
  assert.match(markup, /<image href="data:image\/svg\+xml;base64,/);
  assert.match(markup, /SCAN ME/);
  assert.equal(await decodeInPage(page, markup), 'https://nu-finish.com?ref=businesscard');
  const [download] = await Promise.all([page.waitForEvent('download'), element.getByRole('link', { name: 'Download SVG' }).click()]);
  assert.equal(download.suggestedFilename(), 'symbology-qr-styled.svg');
});

test('Zubra element lets a visitor pick a style and upload a logo, and refuses what will not scan', { skip: !chrome && 'no Chrome' }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  await page.evaluate(async () => {
    await import('/dist/symbology-code.js');
    document.body.innerHTML = '<symbology-code value="https://journey-to-code.org/cards/jane"></symbology-code>';
  });
  const element = page.locator('symbology-code');
  await element.locator('svg:not([hidden])').first().waitFor();
  assert.equal(await element.locator('.art').isHidden(), true, 'plain until a style is chosen');

  await element.getByLabel('Style').selectOption('corporate');
  await element.getByLabel('Logo').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(LOGO_SVG) });
  await element.locator('.art:not([hidden]) svg image').waitFor();
  assert.equal(await decodeInPage(page, await element.locator('.art').innerHTML()), 'https://journey-to-code.org/cards/jane');
  await element.getByRole('button', { name: 'Remove uploaded logo' }).click();
  await page.waitForFunction(() => !document.querySelector('symbology-code .art svg image'));

  await element.evaluate((node) => { node.qrStyle = { colors: { foreground: '#eeeeee' } }; });
  await element.getByRole('button', { name: 'Generate code' }).click();
  await element.locator('.notes').waitFor();
  assert.match(await element.locator('.notes').textContent(), /contrast/);
  assert.match(await element.getByRole('status').textContent(), /would not scan/);
  assert.equal(await element.locator('.art').isHidden(), true);
  assert.equal(await element.locator('a', { hasText: 'Download SVG' }).getAttribute('hidden'), '');

  await element.evaluate((node) => { node.setAttribute('controls', 'basic'); });
  await page.waitForFunction(() => !document.querySelector('symbology-code input[type=file]'));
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
  assert.equal(await element.getByLabel('Format').inputValue(), 'qr');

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
