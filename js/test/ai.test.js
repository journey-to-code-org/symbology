// The LLM designer against scripted fake providers (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadQr } from '../qr.js';
import { barcodeToolDefinitions, createDesigner, DesignError, extractJson, FORMATS, toolDefinitions } from '../ai.js';
import { wasmPath } from './load.js';

const qr = await loadQr(readFileSync(wasmPath));
const URL_ = 'https://journey-to-code.org/cards/jane-doe';
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0b2545"/></svg>';

/** A fetch that answers with `replies` in turn, in the provider's format, and records requests. */
function fakeFetch(provider, replies) {
  const requests = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, headers: init.headers, body });
    const text = replies[Math.min(requests.length - 1, replies.length - 1)];
    const payload = provider === 'anthropic' ? { content: [{ type: 'text', text }] } : { choices: [{ message: { content: text } }] };
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, requests };
}

const good = JSON.stringify({ preset: 'corporate', modules: { shape: 'rounded', scale: 0.9 }, colors: { foreground: '#0b2545', background: '#ffffff' }, title: 'Jane' });

test('a good first proposal comes back verified, with the provider called correctly', async () => {
  for (const provider of ['anthropic', 'openai']) {
    const { fetch, requests } = fakeFetch(provider, [`Here you go:\n\`\`\`json\n${good}\n\`\`\``]);
    const designer = createDesigner({ provider, model: 'test-model', apiKey: 'sk-test', fetch, qr });
    const { svg, report, attempts } = await designer.generate({ data: URL_, prompt: 'navy' });
    assert.ok(report.ok);
    assert.match(svg, /^<svg/);
    assert.equal(attempts.length, 1);
    const [{ url, headers, body }] = requests;
    if (provider === 'anthropic') {
      assert.equal(url, 'https://api.anthropic.com/v1/messages');
      assert.equal(headers['x-api-key'], 'sk-test');
      assert.equal(headers['anthropic-version'], '2023-06-01');
      assert.match(body.system, /JSON Schema/);
    } else {
      assert.equal(url, 'https://api.openai.com/v1/chat/completions');
      assert.equal(headers.authorization, 'Bearer sk-test');
      assert.equal(body.response_format.type, 'json_object');
      assert.equal(body.messages[0].role, 'system');
    }
    assert.equal(body.model, 'test-model');
    assert.match(JSON.stringify(body), /journey-to-code\.org/);
  }
});

test('refusals go back to the model until it fixes them', async () => {
  const unreadable = JSON.stringify({ colors: { foreground: '#eeeeee', background: '#ffffff' } });
  const { fetch, requests } = fakeFetch('openai', ['no json here', unreadable, good]);
  const designer = createDesigner({ provider: 'openai-compatible', baseUrl: 'http://localhost:11434/v1', model: 'local', fetch, qr });
  const { report, attempts } = await designer.generate({ data: URL_ });
  assert.ok(report.ok);
  assert.equal(attempts.length, 3);
  assert.match(attempts[0].error, /no JSON object/);
  assert.match(attempts[1].errors.join(), /contrast/);
  const lastTurn = requests[2].body.messages.at(-1).content;
  assert.match(lastTurn, /refused/);
  assert.match(lastTurn, /contrast/);
  assert.equal(requests[0].headers.authorization, undefined, 'no key sent when none was given');
});

test('a model that never complies gets a DesignError, never an unscannable code', async () => {
  const { fetch } = fakeFetch('anthropic', [JSON.stringify({ colors: { foreground: '#ffffff', background: '#000000' } })]);
  const designer = createDesigner({ model: 'm', apiKey: 'k', fetch, qr, maxAttempts: 2 });
  await assert.rejects(designer.generate({ data: URL_ }), (error) => error instanceof DesignError && error.attempts.length === 2);
});

test("the caller's logo always wins over the model's", async () => {
  const sneaky = JSON.stringify({ logo: { size: 0.2, svg: '<svg viewBox="0 0 1 1"><script>x</script></svg>', href: 'https://evil.example/x.png' } });
  const { fetch } = fakeFetch('anthropic', [sneaky]);
  const designer = createDesigner({ model: 'm', apiKey: 'k', fetch, qr });
  const { style, svg } = await designer.generate({ data: URL_, logo: { svg: LOGO } });
  assert.equal(style.logo.svg, LOGO);
  assert.equal(style.logo.href, undefined);
  assert.equal(style.logo.size, 0.2);
  assert.doesNotMatch(svg, /evil|script/);
});

test('a model-drawn logo is used only when asked for, and is still checked', async () => {
  const drawn = JSON.stringify({ logo: { size: 0.2, svg: LOGO } });
  const unasked = await createDesigner({ model: 'm', apiKey: 'k', fetch: fakeFetch('anthropic', [drawn]).fetch, qr }).generate({ data: URL_ });
  assert.equal(unasked.style.logo, undefined);
  const asked = await createDesigner({ model: 'm', apiKey: 'k', fetch: fakeFetch('anthropic', [drawn]).fetch, qr }).generate({ data: URL_, drawLogo: true });
  assert.equal(asked.style.logo.svg, LOGO);
  assert.match(asked.svg, /<image href="data:image\/svg\+xml;base64,/);
  const hostile = JSON.stringify({ logo: { svg: '<svg viewBox="0 0 1 1" onload="x()"></svg>' } });
  const designer = createDesigner({ model: 'm', apiKey: 'k', fetch: fakeFetch('anthropic', [hostile]).fetch, qr, maxAttempts: 1 });
  await assert.rejects(designer.generate({ data: URL_, drawLogo: true }), DesignError);
});

test('provider errors and bad configuration are explained', async () => {
  const failing = async () => new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 });
  await assert.rejects(createDesigner({ model: 'm', apiKey: 'bad', fetch: failing, qr }).generate({ data: URL_ }), /401: invalid x-api-key/);
  assert.throws(() => createDesigner({ apiKey: 'k' }), /model is required/);
  assert.throws(() => createDesigner({ model: 'm' }), /apiKey is required/);
  assert.throws(() => createDesigner({ provider: 'openai-compatible', model: 'm' }), /baseUrl is required/);
  assert.throws(() => createDesigner({ provider: 'other', model: 'm', apiKey: 'k' }), /provider must be/);
});

test('extractJson finds the object in chatty replies', () => {
  assert.deepEqual(extractJson('Sure! {"a": {"b": "}"}} hope that helps'), { a: { b: '}' } });
  assert.ok(extractJson('{"a": ') instanceof Error);
  assert.ok(extractJson('nothing') instanceof Error);
});

test('tool definitions are ready for each provider', () => {
  assert.equal(toolDefinitions.anthropic.name, 'design_qr_code');
  assert.equal(toolDefinitions.anthropic.input_schema.type, 'object');
  assert.equal(toolDefinitions.anthropic.input_schema.$schema, undefined);
  assert.equal(toolDefinitions.openai.function.parameters.type, 'object');
});

const goodBars = JSON.stringify({ bars: 'pill', colors: { bars: { type: 'linear', stops: ['#0b2545', '#5a1e3c'] }, background: '#fffaf0' }, height: 50, title: 'Ticket' });

test('barcodes: each format is designed with the barcode schema and verified by reading it back', async () => {
  for (const [format, data, expected] of [['code128', 'TICKET-42', 'TICKET-42'], ['code39', 'HELLO-39', 'HELLO-39'], ['ean13', '400638133393', '4006381333931']]) {
    const { fetch, requests } = fakeFetch('anthropic', [goodBars]);
    const designer = createDesigner({ model: 'm', apiKey: 'k', fetch, qr });
    const { svg, style, report } = await designer.generate({ format, data, prompt: 'festival wristband', brand: { colors: ['#0b2545'] } });
    assert.ok(report.ok, format);
    assert.equal(report.data, expected);
    assert.equal(style.bars, 'pill');
    assert.match(svg, /<linearGradient id="symbology-bars-[0-9a-z]+"/);
    const [{ body }] = requests;
    assert.match(body.system, /linear barcodes/);
    assert.match(body.system, /"bars"/, 'the barcode schema, not the QR one');
    assert.doesNotMatch(body.system, /"eyes"/);
    assert.match(body.messages[0].content, new RegExp(`Data: ${data}`));
    assert.match(body.messages[0].content, /Brief: festival wristband/);
  }
});

test('barcodes: refusals go back to the model, and base styles are layered under the proposal', async () => {
  const pale = JSON.stringify({ bars: 'wave', colors: { bars: '#dddddd' } });
  const { fetch, requests } = fakeFetch('openai', [pale, JSON.stringify({ bars: 'wave', colors: { bars: '#123456' } })]);
  const designer = createDesigner({ provider: 'openai', model: 'm', apiKey: 'k', fetch, qr });
  const { style, report, attempts } = await designer.generate({ format: 'code128', data: 'A-1', base: { height: 70, colors: { background: '#fff8dc' }, caption: 'ADMIT ONE' } });
  assert.ok(report.ok);
  assert.equal(attempts.length, 2);
  assert.match(attempts[0].errors.join(), /contrast/);
  assert.match(requests[1].body.messages.at(-1).content, /refused/);
  assert.deepEqual(style.colors, { background: '#fff8dc', bars: '#123456' });
  assert.equal(style.height, 70);
  assert.equal(style.caption, 'ADMIT ONE');
});

test('barcodes: bad input is explained before any model call', async () => {
  let called = false;
  const fetch = async () => { called = true; throw new Error('no'); };
  const designer = createDesigner({ model: 'm', apiKey: 'k', fetch, qr });
  await assert.rejects(designer.generate({ format: 'pdf417', data: 'x' }), /format must be one of qr, code128, code39, ean13/);
  await assert.rejects(designer.generate({ format: 'code128', data: '' }), /what the barcode holds/);
  await assert.rejects(designer.generate({ format: 'code128', data: 'x', logo: { svg: LOGO } }), /take no logo/);
  await assert.rejects(designer.generate({ format: 'ean13', data: '1', drawLogo: true }), /take no logo/);
  assert.equal(called, false);
  assert.deepEqual(FORMATS, ['qr', 'code128', 'code39', 'ean13']);
  // Data the format cannot hold comes back from the renderer, and the model cannot fix it.
  const stuck = createDesigner({ model: 'm', apiKey: 'k', fetch: fakeFetch('anthropic', [goodBars]).fetch, qr, maxAttempts: 2 });
  await assert.rejects(stuck.generate({ format: 'ean13', data: '123' }), (error) => error instanceof DesignError && /12 digits/.test(error.attempts[0].errors.join()));
});

test('barcode tool definitions are ready for each provider', () => {
  assert.equal(barcodeToolDefinitions.anthropic.name, 'design_barcode');
  assert.equal(barcodeToolDefinitions.anthropic.input_schema.$schema, undefined);
  assert.deepEqual(Object.keys(barcodeToolDefinitions.openai.function.parameters.properties), ['bars', 'colors', 'height', 'caption', 'minContrast', 'title']);
});
