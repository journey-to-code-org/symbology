import type { Qr } from './qr.js';
import type { BarcodeReport, BarcodeStyle, LogoStyle, QrStyle, StyleReport, StyledBarcodeFormat } from './style.js';

export class DesignError extends Error {
  readonly attempts: Array<{ style?: QrStyle | BarcodeStyle; errors?: string[]; warnings?: string[]; error?: string }>;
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

export type DesignFormat = 'qr' | StyledBarcodeFormat;

export interface GenerateOptions {
  /** qr (the default), code128, code39 or ean13. */
  format?: DesignFormat;
  /** What to encode: for a QR code, usually a URL. */
  data: string | Uint8Array;
  prompt?: string;
  brand?: { name?: string; colors?: string[] };
  /** QR only. Your logo image; it always wins over anything the model proposes. */
  logo?: LogoStyle;
  /** QR only. Ask the model to draw a simple SVG mark when there is no logo. */
  drawLogo?: boolean;
  /** A style the model's proposal is layered over: a QR style, or a barcode style for a barcode. */
  base?: QrStyle | BarcodeStyle;
  signal?: AbortSignal;
}

export interface Designer {
  readonly provider: string;
  readonly model: string;
  generate(options: GenerateOptions & { format?: 'qr' }): Promise<{ svg: string; style: QrStyle; report: StyleReport; attempts: DesignError['attempts'] }>;
  generate(options: GenerateOptions & { format: StyledBarcodeFormat }): Promise<{ svg: string; style: BarcodeStyle; report: BarcodeReport; attempts: DesignError['attempts'] }>;
}

export function createDesigner(options: DesignerOptions): Designer;
export function extractJson(text: string): unknown;
export const toolDefinitions: {
  anthropic: { name: string; description: string; input_schema: object };
  openai: { type: 'function'; function: { name: string; description: string; parameters: object } };
  jsonSchema: object;
};
export const barcodeToolDefinitions: typeof toolDefinitions;
export const FORMATS: readonly DesignFormat[];
export const styleSchema: object;
export const barcodeStyleSchema: object;
export const styleWithLogoSchema: object;
