export type QrErrorCode =
  | 'empty'
  | 'too-long'
  | 'not-found'
  | 'unsupported'
  | 'uncorrectable'
  | 'malformed'
  | 'bad-frame'
  | 'frame-too-large'
  | 'logo-too-large'
  | 'invalid-options';
export type Level = 'L' | 'M' | 'Q' | 'H';
export type Role = 'data' | 'remainder' | 'finder' | 'separator' | 'timing' | 'alignment' | 'format' | 'version' | 'dark-module';
/** Role names, indexed by the numbers in `Layout.roles`. */
export const ROLES: readonly Role[];

export interface DesignOptions {
  /** A fixed level, or `'auto'` (default) for the strongest that fits: H, then Q, M, L. */
  level?: Level | 'auto';
  /** Versions to consider, 1–10. Defaults 1 and 10. */
  minVersion?: number;
  maxVersion?: number;
  /** A fixed mask 0–7, or `'auto'` (default). */
  mask?: number | 'auto';
  /** A centred logo area; sizes are fractions of the symbol side (at most 0.6). */
  logo?: { shape?: 'circle' | 'square'; size?: number; width?: number; height?: number; padding?: number } | null;
  /** Share of each block's correction budget the logo may use, (0, 1]. Default 0.5. */
  safety?: number;
}

export interface LogoBudget {
  blocks: number;
  /** Check codewords per block. */
  check: number;
  /** Codeword errors a block can correct: `check / 2`. */
  correctable: number;
  /** Spoiled codewords a block may have, after the safety share. */
  allowed: number;
  /** Spoiled codewords per block. */
  damaged: number[];
  worst: number;
  /** Corrections the worst block has left for wear and glare. */
  spare: number;
  coveredModules: number;
}

/** A planned symbol. Arrays are `size * size`, row-major. */
export interface Layout extends Code {
  level: Level;
  version: number;
  mask: number;
  /** Indices into `ROLES`. */
  roles: Uint8Array;
  /** 1 where the logo area lies; those modules are left out when drawn. */
  covered: Uint8Array;
  budget: LogoBudget;
}
export type BarcodeErrorCode = 'empty' | 'invalid-input' | 'invalid-length' | 'invalid-checksum' | 'bad-scanline' | 'not-found';
export type BarcodeType = 'code128' | 'code39' | 'ean13';

export class QrError extends Error {
  readonly code: QrErrorCode;
}

export class BarcodeError extends Error {
  readonly code: BarcodeErrorCode;
}

/** `modules` is `size * size` bytes, row-major, 1 dark, without the quiet zone. */
export interface Code {
  size: number;
  modules: Uint8Array;
}

/** An 8-bit grayscale frame, one byte per pixel, row-major. */
export interface Frame {
  width: number;
  height: number;
  luma: Uint8Array;
}

/** A linear barcode row, including its quiet zones. */
export interface LinearCode {
  type: BarcodeType;
  width: number;
  modules: Uint8Array;
}

export interface DecodedBarcode {
  type: BarcodeType;
  data: string;
}

export type DetectedCode =
  | { type: 'qr'; data: Uint8Array }
  | DecodedBarcode;

export interface SvgOptions {
  /** Quiet zone in modules. Default 4. */
  margin?: number;
  dark?: string;
  /** `'transparent'` or `''` for no background. Default `'#fff'`. */
  light?: string;
  /** Gives the image a name for screen readers; without it the SVG is hidden from them. */
  title?: string;
}

export interface BarcodeSvgOptions {
  /** Bar height in module units. Default 60. */
  height?: number;
  /** Extra white margin outside the encoded quiet zones. Default 0. */
  margin?: number;
  dark?: string;
  light?: string;
  title?: string;
}

export interface Qr {
  encode(input: string | Uint8Array | ArrayBuffer): Code;
  /** Plan a symbol at any level with a logo area checked against every block's budget. */
  design(input: string | Uint8Array | ArrayBuffer, options?: DesignOptions): Layout;
  decode(frame: Frame): Uint8Array;
  decodeText(frame: Frame): string;
  svg(code: Code | string | Uint8Array, options?: SvgOptions): string;
  encodeBarcode(format: BarcodeType, input: string | Uint8Array | ArrayBuffer): LinearCode;
  encodeCode128(input: string | Uint8Array | ArrayBuffer): LinearCode;
  encodeCode39(input: string | Uint8Array | ArrayBuffer): LinearCode;
  encodeEan13(input: string | Uint8Array | ArrayBuffer): LinearCode;
  decodeBarcodeScanline(luma: Uint8Array): DecodedBarcode;
  scanFrame(frame: Frame): DetectedCode;
  barcodeSvg(code: LinearCode, options?: BarcodeSvgOptions): string;
}

export function loadQr(source?: BufferSource | Response | WebAssembly.Module | string | URL): Promise<Qr>;
export function svg(code: Code, options?: SvgOptions): string;
export function barcodeSvg(code: LinearCode, options?: BarcodeSvgOptions): string;
