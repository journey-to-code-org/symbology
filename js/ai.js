// A language-model designer for styled QR codes, with no dependencies: plain fetch to Anthropic,
// OpenAI, or any OpenAI-compatible server (Ollama, OpenRouter, a company proxy).
//
//   const designer = createDesigner({ provider: 'anthropic', apiKey, model: 'claude-…' });
//   const { svg, style, report } = await designer.generate({ data: url, prompt: 'navy and gold' });
//
// The model only proposes a style. Every proposal is validated, drawn, and read back by the
// decoder (style.js); failures go back to the model with the reasons, up to `maxAttempts` times.
// A design that does not scan is never returned: `generate` throws DesignError instead.
//
// Keep API keys on a server. In a browser, point `baseUrl` at your own proxy instead.

import { loadQr } from './qr.js';
import { styleSchema, styleWithLogoSchema } from './schema.js';
import { styledQr, PRESETS } from './style.js';

export { styleSchema, styleWithLogoSchema };

export class DesignError extends Error {
  constructor(message, { attempts = [], cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'DesignError';
    /** Each attempt: `{ style, errors, warnings }`, or `{ error }` when the model's reply was unusable. */
    this.attempts = attempts;
  }
}

const PROVIDERS = {
  anthropic: { baseUrl: 'https://api.anthropic.com/v1' },
  openai: { baseUrl: 'https://api.openai.com/v1' },
  'openai-compatible': { baseUrl: null },
};

const DESCRIPTION =
  'Design a distinctive, scannable QR code for a URL (business cards, flyers, slides). Returns a style object for the Symbology renderer. ' +
  'Foreground colours must be clearly darker than a light, solid background; a centred logo is allowed only where error correction can recover it.';

/** Tool definitions for wiring the renderer into your own model calls (no API key needed here). */
export const toolDefinitions = {
  /** For Anthropic's Messages API `tools` array. */
  anthropic: { name: 'design_qr_code', description: DESCRIPTION, input_schema: stripMeta(styleSchema) },
  /** For OpenAI's Chat Completions `tools` array. */
  openai: { type: 'function', function: { name: 'design_qr_code', description: DESCRIPTION, parameters: stripMeta(styleSchema) } },
  /** Plain JSON Schema, for anything else. */
  jsonSchema: styleSchema,
};

function stripMeta(schema) {
  const { $schema, $id, ...rest } = schema;
  return rest;
}

const SYSTEM = [
  'You design QR codes that stay easy to scan. Reply with one JSON object only: a style matching the JSON Schema below. No prose, no code fences.',
  'Rules that keep codes scannable:',
  '- The background is solid and light; every foreground, eyeFrame and eyeBall colour (and every gradient stop) is clearly darker, contrast 4:1 or more.',
  '- Keep module scale at 0.85 or above for print. Leave level on auto and margin at 4 unless asked.',
  '- A logo of 0.18 to 0.25 suits most URLs. If told the logo is too large, make it smaller.',
  '- Use eye colours and shapes for personality; they are the safest place for accents.',
  '- Set title to a short accessible description.',
  `Presets you may start from: ${Object.keys(PRESETS).join(', ')}.`,
].join('\n');

function userMessage({ data, prompt, brand, logo, drawLogo }) {
  const lines = [`URL: ${new TextDecoder().decode(typeof data === 'string' ? new TextEncoder().encode(data) : data)}`];
  if (prompt) lines.push(`Brief: ${String(prompt).slice(0, 2000)}`);
  if (brand?.name) lines.push(`Brand name: ${String(brand.name).slice(0, 200)}`);
  if (brand?.colors?.length) lines.push(`Brand colours: ${brand.colors.slice(0, 8).map(String).join(', ')}`);
  if (logo) lines.push('The application supplies the logo image; choose only logo size, shape, padding and plate.');
  else if (drawLogo) lines.push('Also draw a simple logo as logo.svg (flat paths, a viewBox, no <text>, under 8000 characters).');
  else lines.push('There is no logo; omit the logo field.');
  return lines.join('\n');
}

/** The first balanced JSON object in `text`, parsed, or an Error. */
export function extractJson(text) {
  if (typeof text !== 'string') return new Error('the reply had no text');
  const start = text.indexOf('{');
  if (start < 0) return new Error('the reply contained no JSON object');
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch (error) {
        return new Error(`the reply's JSON did not parse: ${error.message}`);
      }
    }
  }
  return new Error('the reply\'s JSON object was not closed');
}

async function post(fetcher, url, headers, body, signal) {
  const host = new URL(url).host;
  let response;
  try {
    response = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  } catch (cause) {
    throw new DesignError(`could not reach ${host}: ${cause?.message ?? cause}`, { cause });
  }
  const text = await response.text();
  if (!response.ok) {
    let detail = text.slice(0, 300);
    try {
      detail = JSON.parse(text)?.error?.message ?? detail;
    } catch {}
    throw new DesignError(`${host} answered ${response.status}: ${detail}`);
  }
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new DesignError(`${host} sent a reply that is not JSON`, { cause });
  }
}

/** One model turn: the system prompt and conversation in, the reply text out. */
function chat({ provider, apiKey, model, baseUrl, fetch: fetcher, maxTokens, headers = {}, jsonMode, browser }) {
  const root = String(baseUrl).replace(/\/+$/, '');
  if (provider === 'anthropic') {
    return async (system, messages, signal) => {
      const reply = await post(
        fetcher,
        `${root}/messages`,
        {
          ...(apiKey ? { 'x-api-key': apiKey } : {}),
          'anthropic-version': '2023-06-01',
          ...(browser ? { 'anthropic-dangerous-direct-browser-access': 'true' } : {}),
          ...headers,
        },
        { model, max_tokens: maxTokens, system, messages },
        signal,
      );
      return (reply.content ?? []).filter((part) => part.type === 'text').map((part) => part.text).join('');
    };
  }
  return async (system, messages, signal) => {
    const reply = await post(
      fetcher,
      `${root}/chat/completions`,
      { ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}), ...headers },
      {
        model,
        max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, ...messages],
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      },
      signal,
    );
    return reply.choices?.[0]?.message?.content ?? '';
  };
}

/** Layer the model's proposal over `base`, then put the caller's logo image back on top. */
function mergeStyle(base, proposal, logo, drawLogo) {
  const style = { ...base, ...proposal };
  for (const key of ['modules', 'eyes', 'colors', 'frame']) {
    if (base[key] || proposal[key]) style[key] = { ...(base[key] ?? {}), ...(proposal[key] ?? {}) };
  }
  const placement = { ...(base.logo ?? {}), ...(proposal.logo ?? {}) };
  delete placement.href;
  if (logo) {
    delete placement.svg;
    style.logo = { ...placement, ...(logo.svg != null ? { svg: logo.svg } : { href: logo.href }) };
    for (const key of ['size', 'shape', 'padding', 'plate']) if (logo[key] != null) style.logo[key] = logo[key];
  } else if (drawLogo && placement.svg) {
    style.logo = placement;
  } else {
    delete style.logo;
  }
  return style;
}

/**
 * A designer bound to one model. Options: `provider` ('anthropic', 'openai', or
 * 'openai-compatible'), `model` (required: your provider's model ID), `apiKey`, `baseUrl`
 * (required for openai-compatible; also how to route through your own proxy), `fetch`,
 * `headers`, `maxTokens` (default 2000), `maxAttempts` (default 3), `timeoutMs` (default 60000,
 * for the whole design), `jsonMode` (OpenAI's response_format; default on for openai), `browser`
 * (allow direct Anthropic calls from a page, which exposes the key), and `qr` (a `loadQr()`
 * instance; loaded on first use otherwise).
 */
export function createDesigner(options = {}) {
  const { provider = 'anthropic', model, apiKey, maxAttempts = 3, timeoutMs = 60_000, maxTokens = 2000 } = options;
  if (!Object.hasOwn(PROVIDERS, provider)) throw new TypeError(`createDesigner: provider must be one of ${Object.keys(PROVIDERS).join(', ')}`);
  if (typeof model !== 'string' || !model) throw new TypeError("createDesigner: model is required (your provider's model ID)");
  const baseUrl = options.baseUrl ?? PROVIDERS[provider].baseUrl;
  if (!baseUrl) throw new TypeError('createDesigner: baseUrl is required for openai-compatible providers');
  if (!apiKey && !options.baseUrl) throw new TypeError(`createDesigner: apiKey is required for ${provider} (or set baseUrl to a proxy that adds it)`);
  if (!(Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 10)) throw new TypeError('createDesigner: maxAttempts must be 1 to 10');
  const fetcher = options.fetch ?? globalThis.fetch;
  if (typeof fetcher !== 'function') throw new TypeError('createDesigner: no fetch available; pass options.fetch');
  const send = chat({
    provider,
    apiKey,
    model,
    baseUrl,
    fetch: fetcher,
    maxTokens,
    headers: options.headers,
    jsonMode: options.jsonMode ?? provider === 'openai',
    browser: options.browser === true,
  });
  let qrPromise = options.qr ? Promise.resolve(options.qr) : null;

  /**
   * Design a code for `data` (the URL). `prompt` is the brief; `brand` may hold `name` and
   * `colors`; `logo` is your image (`{ svg }` or `{ href }`, optionally with size, shape, padding,
   * plate), which always wins over anything the model proposes; `drawLogo: true` asks the model
   * for a simple SVG mark when you have none; `base` is a style the proposal is layered over.
   * Resolves to `{ svg, style, report, attempts }`, or rejects with DesignError.
   */
  async function generate({ data, prompt = '', brand, logo, drawLogo = false, base = {}, signal } = {}) {
    if (data == null || data === '') throw new TypeError('generate: data (the URL) is required');
    const qr = await (qrPromise ??= loadQr());
    const schema = drawLogo && !logo ? styleWithLogoSchema : styleSchema;
    const system = `${SYSTEM}\n\nJSON Schema:\n${JSON.stringify(stripMeta(schema))}`;
    const messages = [{ role: 'user', content: userMessage({ data, prompt, brand, logo, drawLogo }) }];
    const attempts = [];
    const timeout = AbortSignal.timeout(timeoutMs);
    const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const reply = await send(system, messages, abort);
      messages.push({ role: 'assistant', content: reply || '(empty reply)' });
      const proposal = extractJson(reply);
      if (proposal instanceof Error || proposal === null || typeof proposal !== 'object' || Array.isArray(proposal)) {
        const error = proposal instanceof Error ? proposal.message : 'the reply was not a JSON object';
        attempts.push({ error });
        messages.push({ role: 'user', content: `That could not be used: ${error}. Reply with one JSON object matching the schema.` });
        continue;
      }
      const style = mergeStyle(base, proposal, logo, drawLogo);
      const result = styledQr(qr, data, style);
      attempts.push({ style, errors: result.report.errors, warnings: result.report.warnings });
      if (result.report.ok) return { svg: result.svg, style, report: result.report, attempts };
      messages.push({
        role: 'user',
        content: `That design was refused, so it was not drawn. Fix these and reply with the whole corrected JSON object:\n- ${result.report.errors.join('\n- ')}`,
      });
    }
    throw new DesignError(`no scannable design after ${maxAttempts} attempt(s)`, { attempts });
  }

  return { generate, provider, model };
}
