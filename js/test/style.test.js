// Styled codes: every shape, eye and preset reads back; bad styles and hostile logos are refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadQr, ROLES } from '../qr.js';
import { styledQr, styledBarcode, normalizeBarcodeStyle, BAR_SHAPES, normalizeStyle, sanitizeLogoSvg, checkUrl, contrast, parseColor, PRESETS, MODULE_SHAPES, EYE_FRAMES, EYE_BALLS } from '../style.js';
import { styleSchema } from '../schema.js';
import { wasmPath, frameOf } from './load.js';

const qr = await loadQr(readFileSync(wasmPath));
const URL_ = 'https://journey-to-code.org/cards/jane-doe';
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#c00"/></svg>';

test('design plans level H with a logo area clear of the function patterns', () => {
  const layout = qr.design(URL_, { logo: { size: 0.22 } });
  assert.equal(layout.level, 'H');
  assert.ok(layout.version <= 6);
  assert.equal(layout.modules.length, layout.size * layout.size);
  assert.ok(layout.budget.coveredModules > 0);
  assert.ok(layout.budget.worst <= layout.budget.allowed);
  for (let i = 0; i < layout.covered.length; i++) {
    if (layout.covered[i]) assert.ok(['data', 'remainder'].includes(ROLES[layout.roles[i]]));
  }
  // The true modules are all there: drawn plainly, with nothing hidden, the code reads.
  assert.equal(new TextDecoder().decode(qr.decode(frameOf(layout))), URL_);
});

test('design at level M with no logo is the plain encoder', () => {
  const layout = qr.design('kin://invite/abc', { level: 'M' });
  assert.deepEqual(layout.modules, qr.encode('kin://invite/abc').modules);
});

test('design refuses what it cannot make safe', () => {
  assert.throws(() => qr.design(URL_, { logo: { size: 0.6 } }), { code: 'logo-too-large' });
  assert.throws(() => qr.design(URL_, { logo: { size: 0.9 } }), { code: 'invalid-options' });
  assert.throws(() => qr.design(URL_, { level: 'X' }), { code: 'invalid-options' });
  assert.throws(() => qr.design('a'.repeat(120), { level: 'H' }), { code: 'too-long' });
});

test('every preset reads back, with and without a logo and frame', () => {
  for (const preset of Object.keys(PRESETS)) {
    for (const extras of [{}, { logo: { svg: LOGO }, frame: { text: 'SCAN ME' } }]) {
      const { svg, report } = styledQr(qr, URL_, { preset, ...extras, title: 'Jane' });
      assert.ok(report.ok, `${preset}: ${report.errors.join('; ')}`);
      assert.ok(report.checks.length >= 2 && report.checks.every((check) => check.ok));
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(svg, /aria-label="Jane"/);
      if (extras.logo) assert.match(svg, /<image href="data:image\/svg\+xml;base64,/);
    }
  }
});

test('parts split the logo out for editors that refuse an image inside an SVG', () => {
  const { svg, parts } = styledQr(qr, URL_, { logo: { svg: LOGO, shape: 'circle' }, frame: { text: 'SCAN ME' } });
  assert.match(svg, /<image /);
  assert.doesNotMatch(parts.svg, /<image |clip-path|data:/, 'no image, so Canva opens it');
  const withoutImage = svg.replace(/<clipPath id="symbology-logo-clip-[0-9a-z]+">.*?<\/clipPath>/, '').replace('<defs></defs>', '').replace(/<image [^>]*\/>/, '');
  assert.ok(parts.svg === withoutImage, 'the same drawing, minus the image (the plate stays as the blank logo area)');
  const viewBox = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(parts.svg).slice(1).map(Number);
  assert.deepEqual([parts.width, parts.height], viewBox);
  const image = /<image href="([^"]+)" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/.exec(svg);
  assert.equal(parts.logo.href, image[1]);
  assert.equal(parts.logo.shape, 'circle');
  for (const [key, value] of [['x', image[2]], ['y', image[3]], ['size', image[4]]]) assert.ok(Math.abs(parts.logo[key] - Number(value)) < 0.01, key);

  const plain = styledQr(qr, URL_, {});
  assert.equal(plain.parts.svg, plain.svg);
  assert.equal(plain.parts.logo, null);
  assert.equal(styledQr(qr, URL_, { colors: { foreground: '#eeeeee' } }).parts, null);
});

test('every module shape at its smallest scale, and every eye, reads with a logo', () => {
  for (const shape of MODULE_SHAPES) {
    const { report } = styledQr(qr, URL_, { modules: { shape, scale: 0.7 }, logo: { svg: LOGO } });
    assert.ok(report.ok, `${shape}: ${report.errors.join('; ')}`);
  }
  for (const frame of EYE_FRAMES) {
    for (const ball of EYE_BALLS) {
      const { report } = styledQr(qr, URL_, { eyes: { frame, ball }, logo: { svg: LOGO } });
      assert.ok(report.ok, `${frame}/${ball}: ${report.errors.join('; ')}`);
    }
  }
});

test('gradients are checked stop by stop', () => {
  const ok = styledQr(qr, URL_, { colors: { foreground: { type: 'radial', stops: ['#000000', '#1d3557'] } } });
  assert.ok(ok.report.ok, ok.report.errors.join('; '));
  assert.match(ok.svg, /<radialGradient/);
  const faint = styledQr(qr, URL_, { colors: { foreground: { type: 'linear', stops: ['#000000', '#dddddd'] } } });
  assert.equal(faint.report.ok, false);
  assert.match(faint.report.errors.join(), /contrast/);
});

test('light-on-dark and low-contrast colours are refused before drawing', () => {
  const inverted = styledQr(qr, URL_, { colors: { foreground: '#ffffff', background: '#000000' } });
  assert.equal(inverted.svg, null);
  assert.match(inverted.report.errors.join(), /not darker than the background/);
  assert.match(styledQr(qr, URL_, { colors: { foreground: '#bbbbbb' } }).report.errors.join(), /contrast/);
  assert.match(styledQr(qr, URL_, { colors: { background: 'transparent' } }).report.errors.join(), /background/);
});

test('colours follow a strict grammar, so nothing reaches the SVG unparsed', () => {
  for (const hostile of ['red" onload="alert(1)', 'url(#x)', 'var(--x)', '#12345', 'rgb(300,0,0)', 'rgba(0,0,0,0.5)']) {
    assert.equal(parseColor(hostile), null, hostile);
    assert.equal(styledQr(qr, URL_, { colors: { foreground: hostile } }).svg, null, hostile);
  }
  assert.deepEqual(parseColor('#0B2545'), [11, 37, 69]);
  assert.deepEqual(parseColor('rgb( 1, 2, 3 )'), [1, 2, 3]);
  assert.ok(contrast([0, 0, 0], [255, 255, 255]) > 20.9);
});

test('hostile logos are refused', () => {
  const hostile = [
    '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>',
    '<svg viewBox="0 0 1 1" onload="alert(1)"></svg>',
    '<svg viewBox="0 0 1 1"><foreignObject><div/></foreignObject></svg>',
    '<svg viewBox="0 0 1 1"><image href="https://evil.example/x.png"/></svg>',
    '<svg viewBox="0 0 1 1"><a href="javascript:alert(1)"><rect/></a></svg>',
    '<svg viewBox="0 0 1 1"><style>@import "https://evil.example/x.css";</style></svg>',
    '<svg viewBox="0 0 1 1"><rect style="fill:url(https://evil.example/x)"/></svg>',
    '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg viewBox="0 0 1 1">&x;</svg>',
    '<svg><rect/></svg>',
    'not svg',
  ];
  for (const markup of hostile) {
    assert.ok(sanitizeLogoSvg(markup).errors.length, markup);
    assert.equal(styledQr(qr, URL_, { logo: { svg: markup } }).svg, null, markup);
  }
  assert.equal(styledQr(qr, URL_, { logo: { href: 'https://example.com/logo.png' } }).svg, null);
  const script = btoa('<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>');
  assert.equal(styledQr(qr, URL_, { logo: { href: `data:image/svg+xml;base64,${script}` } }).svg, null);
  assert.ok(styledQr(qr, URL_, { logo: { href: 'data:image/png;base64,iVBORw0KGgo=' } }).report.ok);
});

test('an oversized logo explains how to fix it', () => {
  const { svg, report } = styledQr(qr, 'https://journey-to-code.org/cards/jane-doe/portfolio/2026', { logo: { svg: LOGO, size: 0.4 } });
  assert.equal(svg, null);
  assert.match(report.errors.join(), /make the logo smaller, shorten the URL/);
});

test('text in the SVG is escaped', () => {
  const { svg } = styledQr(qr, URL_, { title: '<b>"x"</b> & y', frame: { text: '<script>' } });
  assert.doesNotMatch(svg, /<script>|<b>/);
  assert.match(svg, /&lt;script&gt;/);
});

test('URL notes cover scheme and length', () => {
  assert.deepEqual(checkUrl('https://a.example').warnings, []);
  assert.match(checkUrl('http://a.example').warnings.join(), /https/);
  assert.match(checkUrl('hello').warnings.join(), /not a URL/);
  assert.match(checkUrl(`https://a.example/${'x'.repeat(60)}`).warnings.join(), /too long for a logo/);
});

test('unknown style fields warn; bad values list what is allowed', () => {
  const { errors, warnings } = normalizeStyle({ nonsense: 1, modules: { shape: 'heart', scale: 0.3 }, margin: 2 });
  assert.match(warnings.join(), /nonsense/);
  assert.match(errors.join(), /modules\.shape: one of square/);
  assert.match(errors.join(), /modules\.scale/);
  assert.match(errors.join(), /margin/);
});

test('the JSON Schema offers exactly what the renderer accepts', () => {
  const props = styleSchema.properties;
  assert.deepEqual(props.modules.properties.shape.enum, MODULE_SHAPES);
  assert.deepEqual(props.eyes.properties.frame.enum, EYE_FRAMES);
  assert.deepEqual(props.eyes.properties.ball.enum, EYE_BALLS);
  assert.deepEqual(props.preset.enum, Object.keys(PRESETS));
  const { warnings } = normalizeStyle(Object.fromEntries(Object.keys(props).map((key) => [key, undefined])));
  assert.deepEqual(warnings, [], 'every schema field is a style field');
  for (const preset of Object.values(PRESETS)) assert.deepEqual(normalizeStyle(preset).errors, []);
});

test('the barcode JSON Schema offers exactly what the barcode renderer accepts', async () => {
  const { barcodeStyleSchema } = await import('../schema.js');
  const props = barcodeStyleSchema.properties;
  assert.deepEqual(props.bars.enum, BAR_SHAPES);
  const { warnings } = normalizeBarcodeStyle(Object.fromEntries(Object.keys(props).map((key) => [key, undefined])));
  assert.deepEqual(warnings, [], 'every schema field is a barcode style field');
  assert.deepEqual(Object.keys(props.colors.properties), ['bars', 'background']);
});

test('styled barcodes: every format and bar shape reads back, and bad styles are refused', () => {
  for (const [format, data, expected] of [['code128', 'Ticket-42', 'Ticket-42'], ['code39', 'HELLO-42', 'HELLO-42'], ['ean13', '400638133393', '4006381333931']]) {
    for (const bars of BAR_SHAPES) {
      const { svg, report } = styledBarcode(qr, format, data, { bars, colors: { bars: { type: 'linear', stops: ['#3d2b00', '#7a5c00'] }, background: '#fff8dc' }, title: 'Ticket' });
      assert.ok(report.ok, `${format} ${bars}: ${report.errors.join('; ')}`);
      assert.equal(report.checks.length, 4);
      assert.equal(report.data, expected);
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(svg, /aria-label="Ticket"/);
      assert.match(svg, /<linearGradient id="symbology-bars-[0-9a-z]+"/);
      assert.ok(svg.includes(`>${expected}</text>`), 'the caption defaults to what a scanner reads');
    }
  }
  assert.doesNotMatch(styledBarcode(qr, 'code128', 'A1', { caption: false }).svg, /<text/);
  assert.match(styledBarcode(qr, 'code128', 'A1', { caption: 'ADMIT <ONE>' }).svg, />ADMIT &lt;ONE&gt;<\/text>/);
  const refuse = (format, data, style, pattern) => {
    const { svg, report } = styledBarcode(qr, format, data, style);
    assert.equal(svg, null);
    assert.match(report.errors.join('\n'), pattern);
  };
  refuse('code128', 'A1', { colors: { bars: '#eeeeee' } }, /contrast/);
  refuse('code128', 'A1', { colors: { bars: '#ffffff', background: '#000000' } }, /not darker/);
  refuse('code128', 'A1', { bars: 'zigzag' }, /bars: one of/);
  refuse('code128', 'A1', { height: 5 }, /height/);
  refuse('code39', 'lower', {}, /uppercase/);
  refuse('ean13', '123', {}, /12 digits/);
  refuse('ean13', '4006381333930', {}, /check digit/);
  refuse('qr', 'A1', {}, /format: one of/);
});

test('without a logo, a QR code skips the logo-size advice', () => {
  const long = `https://example.com/${'a'.repeat(60)}`;
  assert.doesNotMatch(styledQr(qr, long, {}).report.warnings.join('\n'), /bytes/);
  assert.match(styledQr(qr, long, { logo: { svg: LOGO, size: 0.1 } }).report.warnings.join('\n'), /bytes/);
});

test('ids inside a drawing are its own, so codes can share a page', () => {
  const ids = (svg) => [...svg.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
  const gradient = (stops) => ({ colors: { foreground: { type: 'linear', stops }, background: '#ffffff' } });
  const a = styledQr(qr, URL_, gradient(['#0b2545', '#5a1e3c'])).svg;
  const b = styledQr(qr, URL_, gradient(['#7a1f5c', '#5a1e3c'])).svg;
  assert.ok(ids(a).length > 0);
  assert.deepEqual(ids(a), ids(styledQr(qr, URL_, gradient(['#0b2545', '#5a1e3c'])).svg), 'the same code gets the same ids');
  assert.ok(ids(a).every((id) => !ids(b).includes(id)), 'different codes do not collide');
  const bars = (stops) => styledBarcode(qr, 'code128', 'A1', { colors: { bars: { type: 'linear', stops } } }).svg;
  assert.notDeepEqual(ids(bars(['#0b2545', '#5a1e3c'])), ids(bars(['#7a1f5c', '#5a1e3c'])));
});
