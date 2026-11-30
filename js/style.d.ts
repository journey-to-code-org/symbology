import type { Layout, Level, LinearCode, LogoBudget, Qr } from './qr.js';

export type ModuleShape = 'square' | 'dot' | 'rounded' | 'diamond' | 'squircle' | 'liquid' | 'bars-vertical' | 'bars-horizontal';
export type EyeFrame = 'square' | 'rounded' | 'circle' | 'leaf';
export type EyeBall = 'square' | 'rounded' | 'circle' | 'diamond' | 'leaf';
export type PresetName = 'classic' | 'corporate' | 'minimal-dots' | 'liquid' | 'monochrome-print' | 'bars';

/** `#rgb`, `#rrggbb`, or `rgb(r, g, b)`. */
export type Color = string;
export type Paint = Color | { type: 'linear'; angle?: number; stops: Color[] } | { type: 'radial'; stops: Color[] };

export interface LogoStyle {
  /** SVG markup; checked, then embedded as a data URI. */
  svg?: string;
  /** A base64 data URI of a PNG, JPEG, WebP, or SVG image. */
  href?: string;
  /** Fraction of the symbol, 0.05 to 0.4. Default 0.22. */
  size?: number;
  shape?: 'circle' | 'square';
  /** Clear space in modules, 0 to 2. Default 0.5. */
  padding?: number;
  /** Colour behind the logo; defaults to the background. */
  plate?: Color;
}

export interface QrStyle {
  preset?: PresetName;
  modules?: { shape?: ModuleShape; scale?: number };
  eyes?: { frame?: EyeFrame; ball?: EyeBall };
  colors?: { foreground?: Paint; background?: Color; eyeFrame?: Paint; eyeBall?: Paint };
  logo?: LogoStyle | null;
  frame?: { text?: string; color?: Color; textColor?: Color } | null;
  /** Quiet zone, 4 to 8 modules. */
  margin?: number;
  level?: Level | 'auto';
  maxVersion?: number;
  /** Share of the correction budget a logo may use, 0.1 to 0.8. Default 0.5. */
  safety?: number;
  /** Least contrast ratio between foreground colours and the background. Default 4. */
  minContrast?: number;
  title?: string;
}

export interface Check {
  name: string;
  ok: boolean;
}

export interface StyleReport {
  /** True only when the style is valid and every read-back check passed. */
  ok: boolean;
  errors: string[];
  warnings: string[];
  score: number;
  checks: Check[];
  level?: Level;
  version?: number;
  mask?: number;
  size?: number;
  budget?: LogoBudget;
  contrast?: number;
  verified?: boolean;
  print?: { widthModules: number; minWidthMm: number };
}

export interface StyledParts {
  svg: string;
  /** The viewBox size. */
  width: number;
  height: number;
  /** The logo's data URI and square box in viewBox units, or null without a logo. */
  logo: { href: string; shape: 'circle' | 'square'; x: number; y: number; size: number } | null;
}

export interface StyledResult {
  /** The SVG, or null when `report.ok` is false. */
  svg: string | null;
  /**
   * The code split for editors that refuse an SVG with an image inside (Canva): `svg` leaves the
   * logo area as its blank plate; `logo` says what goes there, in viewBox units. Null when `svg` is.
   */
  parts: StyledParts | null;
  report: StyleReport;
  layout: Layout | null;
  /** The normalized style, or null when it was invalid. */
  style: object | null;
}

export const MODULE_SHAPES: readonly ModuleShape[];
export const EYE_FRAMES: readonly EyeFrame[];
export const EYE_BALLS: readonly EyeBall[];
export const LEVELS: readonly (Level | 'auto')[];
export const PRESETS: Readonly<Record<PresetName, QrStyle>>;
export const MIN_MODULE_SCALE: number;
export const MAX_LOGO_SIZE: number;
export const MAX_LOGO_BYTES: number;
export const PRINT_MODULE_MM: number;

export function styledQr(qr: Qr, data: string | Uint8Array, style?: QrStyle, options?: { verify?: boolean; pixelSize?: number }): StyledResult;
export function normalizeStyle(style?: QrStyle): { style: object | null; errors: string[]; warnings: string[] };
export function sanitizeLogoSvg(markup: string): { href: string | null; errors: string[] };
export function checkUrl(data: string | Uint8Array): { bytes: number; warnings: string[] };
export function parseColor(value: string): [number, number, number] | null;
export function luminance(rgb: [number, number, number]): number;
export function contrast(a: [number, number, number], b: [number, number, number]): number;

export type BarShape = 'square' | 'rounded' | 'pill' | 'skyline' | 'wave';
export type StyledBarcodeFormat = 'code128' | 'code39' | 'ean13';

export interface BarcodeStyle {
  /** Bar shape. skyline and wave move bar ends but keep a band where every bar is whole. Default square. */
  bars?: BarShape;
  /** Bars: a colour or gradient, darker than the solid background. */
  colors?: { bars?: Paint; background?: Color };
  /** Bar height in modules, 20 to 120. Default 50. */
  height?: number;
  /** Text under the bars: null (default) for the encoded data, false for none. At most 40 characters. */
  caption?: string | false | null;
  /** Lowest contrast accepted between each bar colour and the background, 3 to 21. Default 4. */
  minContrast?: number;
  title?: string;
}

export interface BarcodeReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  score: number;
  checks: Check[];
  format?: StyledBarcodeFormat;
  /** What a scanner returns: for EAN-13 from 12 digits, with the check digit. */
  data?: string;
  width?: number;
  contrast?: number;
  verified?: boolean;
  print?: { widthModules: number; minWidthMm: number };
}

export interface StyledBarcodeResult {
  /** The SVG, or null when `report.ok` is false. */
  svg: string | null;
  report: BarcodeReport;
  code: LinearCode | null;
  style: object | null;
}

export const BAR_SHAPES: readonly BarShape[];
export const BARCODE_FORMATS: readonly StyledBarcodeFormat[];
export const BAR_MODULE_MM: number;

/** Draw `data` as a styled barcode and read it back across the bars before returning it. */
export function styledBarcode(qr: Qr, format: StyledBarcodeFormat, data: string | Uint8Array, style?: BarcodeStyle, options?: { verify?: boolean }): StyledBarcodeResult;
export function normalizeBarcodeStyle(style?: BarcodeStyle): { style: object | null; errors: string[]; warnings: string[] };
