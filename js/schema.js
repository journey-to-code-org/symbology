// The style contract as JSON Schema (2020-12), written for both validators and language models:
// every description says what a field does to the printed code. `normalizeStyle` in style.js is
// the enforcing check; this schema is what tools and models are shown. A test keeps them in step.

import { BAR_SHAPES, EYE_BALLS, EYE_FRAMES, MAX_LOGO_SIZE, MIN_MODULE_SCALE, MODULE_SHAPES, PRESETS } from './style.js';

const color = {
  type: 'string',
  pattern: '^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|rgb\\(\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*\\))$',
  description: 'A solid colour: #rgb, #rrggbb, or rgb(r, g, b). No transparency.',
};

const paint = {
  description: 'A solid colour, or a gradient whose every stop is dark enough to contrast with the background.',
  anyOf: [
    color,
    {
      type: 'object',
      additionalProperties: false,
      required: ['type', 'stops'],
      properties: {
        type: { enum: ['linear', 'radial'] },
        angle: { type: 'number', minimum: 0, maximum: 360, description: 'Linear only: degrees, 0 left to right, 90 top to bottom.' },
        stops: { type: 'array', minItems: 2, maxItems: 4, items: color, description: 'Colours from start to end.' },
      },
    },
  ],
};

const modules = {
  type: 'object',
  additionalProperties: false,
  description: 'The small squares that carry the data.',
  properties: {
    shape: {
      enum: MODULE_SHAPES,
      description: 'square is crispest; dot and rounded are friendly; diamond is sharp; squircle is soft; liquid merges neighbours into flowing blobs; bars-vertical and bars-horizontal join runs into pills.',
    },
    scale: { type: 'number', minimum: MIN_MODULE_SCALE, maximum: 1, description: 'Size of each shape within its cell. Smaller looks airy but prints fainter; 0.85 to 1 is safest.' },
  },
};

const eyes = {
  type: 'object',
  additionalProperties: false,
  description: 'The three large corner squares (finder patterns) scanners lock on to.',
  properties: {
    frame: { enum: EYE_FRAMES, description: 'Outer ring shape.' },
    ball: { enum: EYE_BALLS, description: 'Inner square shape.' },
  },
};

const colors = {
  type: 'object',
  additionalProperties: false,
  properties: {
    foreground: paint,
    background: { ...color, description: 'Solid and light. Keep it the lightest colour in the design.' },
    eyeFrame: { ...paint, description: 'Optional accent for the eye rings; defaults to the foreground.' },
    eyeBall: { ...paint, description: 'Optional accent for the eye centres; defaults to the eye frame colour.' },
  },
};

const logo = {
  type: 'object',
  additionalProperties: false,
  description: 'Placement of the centred logo. The image itself is supplied by the application.',
  properties: {
    size: { type: 'number', minimum: 0.05, maximum: MAX_LOGO_SIZE, description: 'Logo width as a fraction of the code. 0.18 to 0.25 suits most URLs; larger needs a shorter URL.' },
    shape: { enum: ['circle', 'square'], description: 'Shape of the clear area behind the logo.' },
    padding: { type: 'number', minimum: 0, maximum: 2, description: 'Clear space around the logo, in modules.' },
    plate: { ...color, description: 'Colour behind the logo; defaults to the background. Keep it light.' },
  },
};

const frame = {
  type: 'object',
  additionalProperties: false,
  description: 'An optional border with a call to action below the code.',
  properties: {
    text: { type: 'string', maxLength: 32, description: 'Short call to action, for example SCAN ME or VIEW MY PORTFOLIO.' },
    color,
    textColor: color,
  },
};

/** The style object `styledQr()` accepts, minus the logo image itself (which the caller supplies). */
export const styleSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://github.com/journey-to-code-org/symbology/style.schema.json',
  title: 'Symbology QR style',
  description:
    'How to draw a QR code for a URL. Scanning comes first: foreground colours must be clearly darker than a light background, and a logo is only allowed where error correction can recover what it hides. Anything outside these limits is refused.',
  type: 'object',
  additionalProperties: false,
  properties: {
    preset: { enum: Object.keys(PRESETS), description: 'A starting point; other fields override it.' },
    modules,
    eyes,
    colors,
    logo,
    frame,
    margin: { type: 'integer', minimum: 4, maximum: 8, description: 'Quiet zone around the code, in modules. 4 is the standard minimum.' },
    level: { enum: ['auto', 'L', 'M', 'Q', 'H'], description: 'Error correction. auto picks the strongest that fits; leave it on auto.' },
    maxVersion: { type: 'integer', minimum: 1, maximum: 10, description: 'Largest symbol version allowed. Lower keeps modules bigger on small cards.' },
    safety: { type: 'number', minimum: 0.1, maximum: 0.8, description: 'Share of the error-correction budget a logo may use; the rest is kept for wear and glare. 0.5 is a good default.' },
    minContrast: { type: 'number', minimum: 3, maximum: 21, description: 'Least contrast ratio allowed between any foreground colour and the background. Default 4.' },
    title: { type: 'string', maxLength: 200, description: 'Accessible name, for example "QR code for Jane Doe\'s portfolio".' },
  },
};

/** The same schema with `logo.svg`, for asking a model to draw a simple mark as well. */
export const styleWithLogoSchema = {
  ...styleSchema,
  $id: 'https://github.com/journey-to-code-org/symbology/style-with-logo.schema.json',
  properties: {
    ...styleSchema.properties,
    logo: {
      ...logo,
      description: 'The centred logo, including svg: a small self-contained SVG mark.',
      properties: {
        ...logo.properties,
        svg: {
          type: 'string',
          maxLength: 8000,
          description: 'A simple flat SVG, for example a monogram drawn with <path> elements in one or two colours. Requires a viewBox; no scripts, links, external images, or <text> (fonts vary).',
        },
      },
    },
  },
};

/** The style object `styledBarcode()` accepts, for Code 128, Code 39 and EAN-13. */
export const barcodeStyleSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://github.com/journey-to-code-org/symbology/barcode-style.schema.json',
  title: 'Symbology barcode style',
  description:
    'How to draw a linear barcode (Code 128, Code 39 or EAN-13). A scanner reads it along one line across the bars, so bar colours must be clearly darker than a light, solid background. Anything outside these limits is refused.',
  type: 'object',
  additionalProperties: false,
  properties: {
    bars: {
      enum: BAR_SHAPES,
      description: 'square is the classic look; rounded softens the corners; pill rounds each end fully; skyline gives bars uneven tops like a city skyline; wave lifts and drops the bars along a gentle curve. Every shape keeps a band where all bars are whole.',
    },
    colors: {
      type: 'object',
      additionalProperties: false,
      properties: {
        bars: { ...paint, description: 'The bars: a solid colour, or a gradient (linear, angle 0 runs left to right) whose every stop is clearly darker than the background.' },
        background: { ...color, description: 'Solid and light. Keep it the lightest colour in the design.' },
      },
    },
    height: { type: 'number', minimum: 20, maximum: 120, description: 'Bar height in modules (a module is the narrowest bar). 40 to 60 suits most uses; taller is easier to scan.' },
    caption: {
      anyOf: [{ type: 'string', maxLength: 40 }, { const: false }, { type: 'null' }],
      description: 'Text under the bars. null (or leave it out) shows the encoded data, which is usual; a short label such as ADMIT ONE replaces it; false shows nothing.',
    },
    minContrast: { type: 'number', minimum: 3, maximum: 21, description: 'Least contrast ratio allowed between each bar colour and the background. Default 4.' },
    title: { type: 'string', maxLength: 200, description: 'Accessible name, for example "Barcode for ticket 42".' },
  },
};
