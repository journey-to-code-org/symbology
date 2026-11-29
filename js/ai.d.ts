import type { Qr } from './qr.js';
import type { LogoStyle, QrStyle, StyleReport } from './style.js';

export class DesignError extends Error {
  readonly attempts: Array<{ style?: QrStyle; errors?: string[]; warnings?: string[]; error?: string }>;
}

export interface DesignerOptions {
  provider?: 'anthropic' | 'openai' | 'openai-compatible';
  /** Your provider's model ID. Required. */
  model: string;
  apiKey?: string;
  /** Required for openai-compatible; also routes calls through your own proxy. */
  baseUrl?: string;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
  maxTokens?: number;
  /** Model turns before giving up, 1 to 10. Default 3. */
  maxAttempts?: number;
  /** For the whole design. Default 60000. */
  timeoutMs?: number;
  jsonMode?: boolean;
  /** Allow direct Anthropic calls from a browser. This exposes the key to the page. */
  browser?: boolean;
  qr?: Qr;
}

export interface GenerateOptions {
  /** The URL to encode. */
  data: string | Uint8Array;
  prompt?: string;
  brand?: { name?: string; colors?: string[] };
  /** Your logo image; it always wins over anything the model proposes. */
  logo?: LogoStyle;
  /** Ask the model to draw a simple SVG mark when there is no logo. */
  drawLogo?: boolean;
  /** A style the model's proposal is layered over. */
  base?: QrStyle;
  signal?: AbortSignal;
}

export interface Designer {
  readonly provider: string;
  readonly model: string;
  generate(options: GenerateOptions): Promise<{ svg: string; style: QrStyle; report: StyleReport; attempts: DesignError['attempts'] }>;
}

export function createDesigner(options: DesignerOptions): Designer;
export function extractJson(text: string): unknown;
export const toolDefinitions: {
  anthropic: { name: string; description: string; input_schema: object };
  openai: { type: 'function'; function: { name: string; description: string; parameters: object } };
  jsonSchema: object;
};
export const styleSchema: object;
export const styleWithLogoSchema: object;
