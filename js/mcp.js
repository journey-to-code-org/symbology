// A Model Context Protocol server over stdio, with no dependencies. The client's own model calls
// these tools, so no API key reaches this package. Run it with `bin/symbology-mcp.js`, or add it
// to a client as the command `npx -y -p @journey-to-code/symbology symbology-mcp`.
//
// Tools: design_qr and design_barcode (style in, decoder-verified SVG out), list_presets,
// describe_style_schema.
// It speaks both protocol eras: stateless requests carrying
// `_meta["io.modelcontextprotocol/protocolVersion"]` (2026-07-28) and the `initialize` handshake.

import { createInterface } from 'node:readline';
import { loadQr } from './qr.js';
import { barcodeStyleSchema, styleSchema, styleWithLogoSchema } from './schema.js';
import { styledBarcode, styledQr, BARCODE_FORMATS, PRESETS } from './style.js';

const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'symbology', title: 'Symbology code designer', version: '0.4.0' };
const INSTRUCTIONS =
  'Design scannable, branded QR codes for URLs with design_qr, and styled barcodes (Code 128, Code 39, EAN-13) with design_barcode. ' +
  'Call describe_style_schema (kind qr or barcode) or list_presets first if unsure. ' +
  'If a design tool reports errors, change only what they name and call it again. Every returned SVG has been decoded back to its data.';
const FORMAT_NAMES = { code128: 'Code 128', code39: 'Code 39', ean13: 'EAN-13' };

const resultSchema = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    svg: { type: ['string', 'null'] },
    errors: { type: 'array', items: { type: 'string' } },
    warnings: { type: 'array', items: { type: 'string' } },
    level: { type: 'string' },
    version: { type: 'integer' },
    score: { type: 'integer' },
    printMinWidthMm: { type: 'number' },
  },
  required: ['ok', 'errors', 'warnings'],
};

const barcodeResultSchema = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    svg: { type: ['string', 'null'] },
    errors: { type: 'array', items: { type: 'string' } },
    warnings: { type: 'array', items: { type: 'string' } },
    data: { type: 'string', description: 'What a scanner reads back; for EAN-13 from 12 digits, with the check digit.' },
    width: { type: 'integer', description: 'Width in modules, quiet zones included.' },
    score: { type: 'integer' },
    printMinWidthMm: { type: 'number' },
  },
  required: ['ok', 'errors', 'warnings'],
};

export const TOOLS = [
  {
    name: 'design_qr',
    title: 'Design a QR code',
    description:
      'Draw a styled QR code for a URL and verify it scans. Returns SVG markup and a report; when ok is false, errors say exactly what to change. Pass logo.svg for a centred logo (a small flat SVG with a viewBox).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['url'],
      properties: {
        url: { type: 'string', minLength: 1, maxLength: 213, description: 'The link to encode. Shorter URLs give smaller, sturdier codes.' },
        style: { ...stripMeta(styleWithLogoSchema), description: 'How to draw it. All fields optional.' },
        includeSvg: { type: 'boolean', description: 'Return the SVG markup (default true).' },
      },
    },
    outputSchema: resultSchema,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'design_barcode',
    title: 'Design a barcode',
    description:
      'Draw a styled linear barcode (Code 128, Code 39 or EAN-13) and verify it scans by reading it back across the bars. Returns SVG markup and a report; when ok is false, errors say exactly what to change.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['format', 'data'],
      properties: {
        format: { enum: BARCODE_FORMATS, description: 'code128 takes printable ASCII; code39 takes uppercase letters, digits, spaces and - . $ / + %; ean13 takes 12 digits (the check digit is added) or 13.' },
        data: { type: 'string', minLength: 1, maxLength: 80, description: 'What the barcode holds. Short is easier to scan.' },
        style: { ...stripMeta(barcodeStyleSchema), description: 'How to draw it. All fields optional.' },
        includeSvg: { type: 'boolean', description: 'Return the SVG markup (default true).' },
      },
    },
    outputSchema: barcodeResultSchema,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_presets',
    title: 'List style presets',
    description: 'Named starting styles for design_qr, with their settings. (design_barcode has no presets; its schema is short.)',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'describe_style_schema',
    title: 'Describe the style schema',
    description: 'The JSON Schema for the style argument of design_qr (kind qr, the default) or design_barcode (kind barcode), with what each field does to the printed code.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { kind: { enum: ['qr', 'barcode'], description: 'Which schema: qr (default) or barcode.' } } },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
];

function stripMeta(schema) {
  const { $schema, $id, ...rest } = schema;
  return rest;
}

const text = (value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];

/** Run one tool. Tool failures come back as `isError` results, as the protocol asks. */
export async function callTool(qr, name, args = {}) {
  if (name === 'list_presets') return { content: text(PRESETS), structuredContent: { presets: PRESETS } };
  if (name === 'describe_style_schema') {
    if (args.kind === 'barcode') return { content: text(barcodeStyleSchema), structuredContent: { schema: barcodeStyleSchema } };
    return { content: text(styleSchema), structuredContent: { schema: styleWithLogoSchema } };
  }
  if (name === 'design_barcode') return designBarcode(qr, args);
  if (name !== 'design_qr') return null;
  if (typeof args.url !== 'string' || !args.url) return { isError: true, content: text('url: required') };
  const style = args.style ?? {};
  if (typeof style !== 'object' || Array.isArray(style)) return { isError: true, content: text('style: must be an object') };
  const { svg, report } = styledQr(qr, args.url, style);
  const summary = {
    ok: report.ok,
    svg: args.includeSvg === false ? null : svg,
    errors: report.errors,
    warnings: report.warnings,
    ...(report.level ? { level: report.level, version: report.version, score: report.score, printMinWidthMm: report.print.minWidthMm } : {}),
  };
  const lines = report.ok
    ? [`Verified: decodes to ${args.url} (level ${report.level}, version ${report.version}, score ${report.score}/100). Print at least ${report.print.minWidthMm} mm wide.`]
    : ['Refused; nothing was drawn. Fix these and call design_qr again:', ...report.errors.map((error) => `- ${error}`)];
  if (report.warnings.length) lines.push('Warnings:', ...report.warnings.map((warning) => `- ${warning}`));
  const content = text(lines.join('\n'));
  if (summary.svg) content.push({ type: 'text', text: summary.svg });
  return { content, structuredContent: summary, isError: !report.ok };
}

function designBarcode(qr, args) {
  if (!BARCODE_FORMATS.includes(args.format)) return { isError: true, content: text(`format: one of ${BARCODE_FORMATS.join(', ')}`) };
  if (typeof args.data !== 'string' || !args.data) return { isError: true, content: text('data: required') };
  const style = args.style ?? {};
  if (typeof style !== 'object' || Array.isArray(style)) return { isError: true, content: text('style: must be an object') };
  const { svg, report } = styledBarcode(qr, args.format, args.data, style);
  const summary = {
    ok: report.ok,
    svg: args.includeSvg === false ? null : svg,
    errors: report.errors,
    warnings: report.warnings,
    ...(report.ok ? { data: report.data, width: report.width, score: report.score, printMinWidthMm: report.print.minWidthMm } : {}),
  };
  const lines = report.ok
    ? [`Verified: the ${FORMAT_NAMES[args.format]} barcode reads back as ${report.data} (${report.width} modules, score ${report.score}/100). Print at least ${report.print.minWidthMm} mm wide.`]
    : ['Refused; nothing was drawn. Fix these and call design_barcode again:', ...report.errors.map((error) => `- ${error}`)];
  if (report.warnings.length) lines.push('Warnings:', ...report.warnings.map((warning) => `- ${warning}`));
  const content = text(lines.join('\n'));
  if (summary.svg) content.push({ type: 'text', text: summary.svg });
  return { content, structuredContent: summary, isError: !report.ok };
}

const PROTOCOL_KEY = 'io.modelcontextprotocol/protocolVersion';
const error = (id, code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });
const result = (id, value) => ({ jsonrpc: '2.0', id, result: value });

/**
 * A request handler. `handle(message)` resolves to the response object, or null for
 * notifications. State is only the legacy era's negotiated version, per process.
 */
export function createServer({ qr } = {}) {
  let qrPromise = qr ? Promise.resolve(qr) : null;
  let legacyVersion = null;

  async function handle(message) {
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return message && 'id' in message ? error(message.id ?? null, -32600, 'Invalid Request') : null;
    }
    const { id, method } = message;
    const params = message.params ?? {};
    const notification = !('id' in message);
    if (notification) return null;

    if (method === 'initialize') {
      const requested = params.protocolVersion;
      legacyVersion = LEGACY.includes(requested) ? requested : LEGACY[0];
      return result(id, { protocolVersion: legacyVersion, capabilities: { tools: {} }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    if (method === 'ping') return result(id, {});

    const declared = params._meta?.[PROTOCOL_KEY];
    const modern = declared != null;
    if (modern && !MODERN.includes(declared)) {
      return error(id, -32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested: declared });
    }
    if (!modern && !legacyVersion && method !== 'server/discover') {
      return error(id, -32600, `Missing _meta["${PROTOCOL_KEY}"]; send it on every request, or call initialize first`);
    }
    const complete = (value) => result(id, modern ? { resultType: 'complete', ...value } : value);

    switch (method) {
      case 'server/discover':
        return result(id, {
          resultType: 'complete',
          supportedVersions: [...MODERN, ...LEGACY],
          capabilities: { tools: {} },
          _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
          instructions: INSTRUCTIONS,
        });
      case 'tools/list':
        return complete({ tools: TOOLS });
      case 'tools/call': {
        if (typeof params.name !== 'string') return error(id, -32602, 'tools/call: name is required');
        if (!TOOLS.some((tool) => tool.name === params.name)) return error(id, -32602, `Unknown tool: ${params.name}`);
        const instance = await (qrPromise ??= loadQr());
        try {
          return complete(await callTool(instance, params.name, params.arguments ?? {}));
        } catch (cause) {
          return complete({ isError: true, content: text(`${params.name} failed: ${cause?.message ?? cause}`) });
        }
      }
      default:
        return error(id, -32601, `Method not found: ${method}`);
    }
  }

  return { handle };
}

/** Serve newline-delimited JSON-RPC on stdin/stdout. Logs go to stderr only. */
export function serveStdio({ input = process.stdin, output = process.stdout } = {}) {
  const server = createServer();
  const lines = createInterface({ input, crlfDelay: Infinity });
  let queue = Promise.resolve();
  lines.on('line', (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        output.write(`${JSON.stringify(error(null, -32700, 'Parse error'))}\n`);
        return;
      }
      const batch = Array.isArray(message);
      const responses = (await Promise.all((batch ? message : [message]).map(server.handle))).filter(Boolean);
      if (responses.length) output.write(`${JSON.stringify(batch ? responses : responses[0])}\n`);
    }).catch((cause) => process.stderr.write(`symbology-mcp: ${cause?.stack ?? cause}\n`));
  });
  return lines;
}
