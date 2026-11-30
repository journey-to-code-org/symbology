// The MCP server: both protocol eras in-process, then the real stdio binary end to end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadQr } from '../qr.js';
import { createServer, TOOLS } from '../mcp.js';
import { wasmPath } from './load.js';

const qr = await loadQr(readFileSync(wasmPath));
const URL_ = 'https://journey-to-code.org/cards/jane-doe';
const meta = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } };

test('modern requests: discover, list, call', async () => {
  const { handle } = createServer({ qr });
  const discover = await handle({ jsonrpc: '2.0', id: 1, method: 'server/discover', params: meta });
  assert.equal(discover.result.resultType, 'complete');
  assert.ok(discover.result.supportedVersions.includes('2026-07-28'));
  assert.deepEqual(discover.result.capabilities, { tools: {} });
  assert.equal(discover.result._meta['io.modelcontextprotocol/serverInfo'].name, 'symbology');

  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: meta });
  assert.deepEqual(list.result.tools.map((tool) => tool.name), TOOLS.map((tool) => tool.name));

  const call = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { ...meta, name: 'design_qr', arguments: { url: URL_, style: { preset: 'liquid', logo: { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>' } } } } });
  assert.equal(call.result.resultType, 'complete');
  assert.equal(call.result.isError, false);
  assert.equal(call.result.structuredContent.ok, true);
  assert.match(call.result.structuredContent.svg, /^<svg/);
  assert.match(call.result.content[0].text, /Verified: decodes to/);
});

test('refusals are tool errors the model can act on', async () => {
  const { handle } = createServer({ qr });
  const call = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { ...meta, name: 'design_qr', arguments: { url: URL_, style: { colors: { foreground: '#fff' } } } } });
  assert.equal(call.result.isError, true);
  assert.match(call.result.content[0].text, /Fix these/);
  assert.equal(call.result.structuredContent.svg, null);
});

test('design_barcode draws each format, verified, and refusals say what to change', async () => {
  const { handle } = createServer({ qr });
  const list = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: meta });
  const tool = list.result.tools.find((entry) => entry.name === 'design_barcode');
  assert.deepEqual(tool.inputSchema.required, ['format', 'data']);
  assert.ok(tool.inputSchema.properties.style.properties.bars);
  for (const [format, data, expected] of [['code128', 'TICKET-42', 'TICKET-42'], ['code39', 'HELLO-39', 'HELLO-39'], ['ean13', '400638133393', '4006381333931']]) {
    const call = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { ...meta, name: 'design_barcode', arguments: { format, data, style: { bars: 'wave', colors: { bars: { type: 'linear', stops: ['#0b2545', '#5a1e3c'] } } } } } });
    assert.equal(call.result.isError, false, format);
    assert.equal(call.result.structuredContent.data, expected);
    assert.match(call.result.structuredContent.svg, /^<svg/);
    assert.match(call.result.content[0].text, new RegExp(`reads back as ${expected}`));
  }
  const pale = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { ...meta, name: 'design_barcode', arguments: { format: 'code128', data: 'A1', style: { colors: { bars: '#eeeeee' } } } } });
  assert.equal(pale.result.isError, true);
  assert.match(pale.result.content[0].text, /Fix these and call design_barcode again/);
  assert.match(pale.result.content[0].text, /contrast/);
  const short = await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { ...meta, name: 'design_barcode', arguments: { format: 'ean13', data: '123' } } });
  assert.match(short.result.content[0].text, /12 digits/);
  const unknown = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { ...meta, name: 'design_barcode', arguments: { format: 'pdf417', data: 'x' } } });
  assert.equal(unknown.result.isError, true);
  const schema = await handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { ...meta, name: 'describe_style_schema', arguments: { kind: 'barcode' } } });
  assert.ok(schema.result.structuredContent.schema.properties.bars);
  const qrSchema = await handle({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { ...meta, name: 'describe_style_schema', arguments: {} } });
  assert.ok(qrSchema.result.structuredContent.schema.properties.eyes);
});

test('protocol errors: unknown version, missing version, unknown tool and method', async () => {
  const { handle } = createServer({ qr });
  const old = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } } });
  assert.equal(old.error.code, -32022);
  assert.ok(old.error.data.supported.includes('2026-07-28'));
  assert.equal((await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).error.code, -32600);
  assert.equal((await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { ...meta, name: 'nope' } })).error.code, -32602);
  assert.equal((await handle({ jsonrpc: '2.0', id: 4, method: 'resources/list', params: meta })).error.code, -32601);
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('legacy clients: initialize, then plain requests', async () => {
  const { handle } = createServer({ qr });
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  assert.equal(list.result.resultType, undefined);
  assert.equal(list.result.tools.length, TOOLS.length);
  const presets = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_presets', arguments: {} } });
  assert.ok(presets.result.structuredContent.presets.corporate);
});

test('the stdio binary answers line by line', async () => {
  const bin = fileURLToPath(new URL('../bin/symbology-mcp.js', import.meta.url));
  const child = spawn(process.execPath, [bin], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = [];
  let buffer = '';
  const done = new Promise((resolve) => {
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        replies.push(JSON.parse(buffer.slice(0, newline)));
        buffer = buffer.slice(newline + 1);
        if (replies.length === 3) resolve();
      }
    });
  });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  send({ jsonrpc: '2.0', id: 1, method: 'server/discover', params: meta });
  child.stdin.write('not json\n');
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { ...meta, name: 'design_qr', arguments: { url: URL_, includeSvg: false } } });
  await done;
  child.kill();
  assert.equal(replies[0].id, 1);
  assert.equal(replies[1].error.code, -32700);
  assert.equal(replies[2].result.structuredContent.ok, true);
  assert.equal(replies[2].result.structuredContent.svg, null);
});
