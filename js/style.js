// Styled QR codes: shapes, colours, eyes, a centred logo and a call-to-action frame, drawn from a
// layout made by `qr.design()` (the Rust planner). No dependencies.
//
//   const { svg, report } = styledQr(qr, 'https://example.com/jane', { preset: 'liquid', logo });
//
// Every style is checked before it is drawn: colours must parse (hex or rgb()), shapes must cover
// each module's centre, the foreground must contrast with the background, and a logo must fit the
// error-correction budget. Then the same geometry the SVG uses is rasterized and read back by the
// decoder, twice: once with the logo area as the plate shows it and once with every hidden module
// wrong. `report.ok` is true only when all of that passes.

export const MODULE_SHAPES = ['square', 'dot', 'rounded', 'diamond', 'squircle', 'liquid', 'bars-vertical', 'bars-horizontal'];
export const EYE_FRAMES = ['square', 'rounded', 'circle', 'leaf'];
export const EYE_BALLS = ['square', 'rounded', 'circle', 'diamond', 'leaf'];
export const LEVELS = ['auto', 'L', 'M', 'Q', 'H'];

/** Smallest module scale accepted: a shape must still cover the centre a reader samples. */
export const MIN_MODULE_SCALE = 0.7;
/** Largest logo side, as a fraction of the symbol. */
export const MAX_LOGO_SIZE = 0.4;
/** Recommended smallest printed module, in millimetres. */
export const PRINT_MODULE_MM = 0.4;

export const PRESETS = {
  classic: {},
  corporate: {
    modules: { shape: 'rounded', scale: 0.92 },
    eyes: { frame: 'rounded', ball: 'rounded' },
    colors: { foreground: '#0b2545', eyeFrame: '#13315c', eyeBall: '#8d6a00', background: '#ffffff' },
  },
  'minimal-dots': {
    modules: { shape: 'dot', scale: 0.85 },
    eyes: { frame: 'circle', ball: 'circle' },
    colors: { foreground: '#111111', background: '#ffffff' },
  },
  liquid: {
    modules: { shape: 'liquid', scale: 1 },
    eyes: { frame: 'rounded', ball: 'circle' },
    colors: { foreground: { type: 'linear', angle: 45, stops: ['#3a0ca3', '#7209b7'] }, background: '#ffffff' },
  },
  'monochrome-print': {
    modules: { shape: 'square', scale: 1 },
    eyes: { frame: 'square', ball: 'square' },
    colors: { foreground: '#000000', background: '#ffffff' },
    margin: 4,
  },
  bars: {
    modules: { shape: 'bars-vertical', scale: 0.85 },
    eyes: { frame: 'leaf', ball: 'leaf' },
    colors: { foreground: '#1b4332', eyeBall: '#2d6a4f', background: '#f8fff4' },
  },
};

const DEFAULTS = {
  modules: { shape: 'square', scale: 1 },
  eyes: { frame: 'square', ball: 'square' },
  colors: { foreground: '#000000', background: '#ffffff', eyeFrame: null, eyeBall: null },
  logo: null,
  frame: null,
  margin: 4,
  level: 'auto',
  maxVersion: 10,
  safety: 0.5,
  minContrast: 4,
  title: '',
};

// ---------------------------------------------------------------------------
// Colours: a strict grammar, so nothing from a style (or a model) reaches the SVG unparsed.
// ---------------------------------------------------------------------------

/** `#rgb`, `#rrggbb` or `rgb(r, g, b)` as `[r, g, b]`, or null. Alpha is refused: it hides contrast. */
export function parseColor(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  let match = /^#([0-9a-f]{3})$/.exec(text);
  if (match) return [...match[1]].map((digit) => parseInt(digit + digit, 16));
  match = /^#([0-9a-f]{6})$/.exec(text);
  if (match) return [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16));
  match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(text);
  if (match) {
    const channels = match.slice(1, 4).map(Number);
    return channels.every((channel) => channel <= 255) ? channels : null;
  }
  return null;
}

const hex = ([r, g, b]) => `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance([r, g, b]) {
  const linear = (channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** The luma a camera pipeline sees (BT.601), as the tests compute it from a canvas. */
const luma = ([r, g, b]) => Math.round((r * 299 + g * 587 + b * 114) / 1000);

/** A paint: a colour, or `{ type: 'linear', angle, stops }` / `{ type: 'radial', stops }`. */
function parsePaint(value, path, errors) {
  if (typeof value === 'string') {
    const rgb = parseColor(value);
    if (!rgb) errors.push(`${path}: "${String(value).slice(0, 40)}" is not a colour (use #rrggbb or rgb(r, g, b))`);
    return rgb ? { type: 'solid', stops: [rgb] } : null;
  }
  if (!value || typeof value !== 'object' || !['linear', 'radial'].includes(value.type)) {
    errors.push(`${path}: expected a colour or a { type: "linear" | "radial", stops } gradient`);
    return null;
  }
  const stops = Array.isArray(value.stops) ? value.stops.map(parseColor) : [];
  if (stops.length < 2 || stops.length > 4 || stops.some((stop) => !stop)) {
    errors.push(`${path}.stops: two to four colours (#rrggbb or rgb(r, g, b))`);
    return null;
  }
  const angle = value.angle ?? 0;
  if (value.type === 'linear' && !(Number.isFinite(angle) && angle >= 0 && angle <= 360)) {
    errors.push(`${path}.angle: degrees from 0 to 360`);
    return null;
  }
  return { type: value.type, angle, stops };
}

// ---------------------------------------------------------------------------
// Logos: embedded as a data URI in <image>, which browsers render as a static image (no scripts,
// no network). The checks below are defence in depth on top of that sandbox.
// ---------------------------------------------------------------------------

/** Largest logo accepted, in bytes of markup or data URI. */
export const MAX_LOGO_BYTES = 200_000;
const DATA_URI = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[a-z0-9+/]+={0,2}$/i;
const FORBIDDEN_SVG = [
  [/<script\b/i, 'script elements'],
  [/<foreignobject\b/i, 'foreignObject elements'],
  [/<!(doctype|entity)\b/i, 'DOCTYPE or ENTITY declarations'],
  [/<\?xml-stylesheet\b/i, 'external stylesheets'],
  [/\son[a-z]+\s*=/i, 'event handler attributes'],
  [/javascript\s*:/i, 'javascript: URLs'],
  [/@import\b/i, 'CSS @import rules'],
  [/(?:href|src)\s*=\s*["'](?!#|data:image\/(?:png|jpeg|webp);base64,)/i, 'links to anything but #fragments or embedded raster images'],
  [/url\(\s*["']?(?!#)/i, 'CSS url() values other than #fragments'],
  [/<(iframe|embed|object|audio|video|animate|set)\b/i, 'embedded or animated elements'],
];

function base64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Check logo SVG markup. Returns `{ href, errors }`; `href` is a base64 data URI. */
export function sanitizeLogoSvg(markup) {
  const errors = [];
  if (typeof markup !== 'string' || !/^\s*(<\?xml[^>]*\?>\s*)?<svg[\s>]/i.test(markup) || !/<\/svg>\s*$/i.test(markup)) {
    errors.push('logo.svg: expected one <svg>…</svg> document');
  } else if (markup.length > MAX_LOGO_BYTES) {
    errors.push(`logo.svg: larger than ${MAX_LOGO_BYTES} bytes`);
  } else {
    for (const [pattern, what] of FORBIDDEN_SVG) if (pattern.test(markup)) errors.push(`logo.svg: ${what} are not allowed`);
    if (!/\sviewbox\s*=/i.test(markup)) errors.push('logo.svg: needs a viewBox so it scales into the logo area');
  }
  if (errors.length) return { href: null, errors };
  return { href: `data:image/svg+xml;base64,${base64(new TextEncoder().encode(markup))}`, errors };
}

function normalizeLogo(logo, errors) {
  if (logo == null || logo === false) return null;
  if (typeof logo !== 'object') {
    errors.push('logo: expected { svg | href, size, shape, padding, plate }');
    return null;
  }
  let href = null;
  if (logo.svg != null) {
    const checked = sanitizeLogoSvg(logo.svg);
    errors.push(...checked.errors);
    href = checked.href;
  } else if (logo.href != null) {
    if (typeof logo.href !== 'string' || logo.href.length > MAX_LOGO_BYTES || !DATA_URI.test(logo.href)) {
      errors.push('logo.href: a base64 data URI of a PNG, JPEG, WebP or SVG image (remote URLs are refused so the SVG stays self-contained)');
    } else if (logo.href.toLowerCase().startsWith('data:image/svg+xml')) {
      const encoded = atob(logo.href.slice(logo.href.indexOf(',') + 1));
      const checked = sanitizeLogoSvg(new TextDecoder().decode(Uint8Array.from(encoded, (c) => c.charCodeAt(0))));
      errors.push(...checked.errors);
      href = checked.href;
    } else {
      href = logo.href;
    }
  }
  const size = logo.size ?? 0.22;
  if (!(Number.isFinite(size) && size >= 0.05 && size <= MAX_LOGO_SIZE)) errors.push(`logo.size: a fraction of the symbol from 0.05 to ${MAX_LOGO_SIZE}`);
  const shape = logo.shape ?? 'circle';
  if (!['circle', 'square'].includes(shape)) errors.push('logo.shape: "circle" or "square"');
  const padding = logo.padding ?? 0.5;
  if (!(Number.isFinite(padding) && padding >= 0 && padding <= 2)) errors.push('logo.padding: modules of clear space, 0 to 2');
  const plate = logo.plate == null ? null : parseColor(logo.plate);
  if (logo.plate != null && !plate) errors.push('logo.plate: a colour (#rrggbb or rgb(r, g, b))');
  return { href, size, shape, padding, plate };
}

// ---------------------------------------------------------------------------
// Style normalization
// ---------------------------------------------------------------------------

const pick = (value, allowed, fallback, path, errors) => {
  if (value == null) return fallback;
  if (allowed.includes(value)) return value;
  errors.push(`${path}: one of ${allowed.join(', ')}`);
  return fallback;
};

const STYLE_KEYS = new Set(['preset', 'modules', 'eyes', 'colors', 'logo', 'frame', 'margin', 'level', 'maxVersion', 'safety', 'minContrast', 'title']);

/**
 * Merge a style with its preset and the defaults, and check every field. Unknown fields are
 * reported as warnings and ignored. Returns `{ style, errors, warnings }`; `style` is null when
 * there are errors.
 */
export function normalizeStyle(input = {}) {
  const errors = [];
  const warnings = [];
  if (input == null || typeof input !== 'object' || Array.isArray(input)) return { style: null, errors: ['style: expected an object'], warnings };
  for (const key of Object.keys(input)) if (!STYLE_KEYS.has(key)) warnings.push(`style.${key}: unknown, ignored`);
  if (input.preset != null && !Object.hasOwn(PRESETS, input.preset)) errors.push(`preset: one of ${Object.keys(PRESETS).join(', ')}`);
  const preset = PRESETS[input.preset] ?? {};
  const merged = (key) => ({ ...DEFAULTS[key], ...(preset[key] ?? {}), ...(input[key] ?? {}) });

  const modulesIn = merged('modules');
  const shape = pick(modulesIn.shape, MODULE_SHAPES, 'square', 'modules.shape', errors);
  let scale = modulesIn.scale ?? 1;
  if (!(Number.isFinite(scale) && scale >= MIN_MODULE_SCALE && scale <= 1)) {
    errors.push(`modules.scale: from ${MIN_MODULE_SCALE} (shapes must still cover each module's centre) to 1`);
    scale = 1;
  }
  if (shape === 'liquid') scale = 1;

  const eyesIn = merged('eyes');
  const eyes = {
    frame: pick(eyesIn.frame, EYE_FRAMES, 'square', 'eyes.frame', errors),
    ball: pick(eyesIn.ball, EYE_BALLS, 'square', 'eyes.ball', errors),
  };

  const colorsIn = merged('colors');
  const foreground = parsePaint(colorsIn.foreground, 'colors.foreground', errors);
  const background = parseColor(colorsIn.background);
  if (!background) errors.push('colors.background: a solid colour (#rrggbb or rgb(r, g, b)); transparency is refused because the paper behind it is unknown');
  const eyeFrame = colorsIn.eyeFrame == null ? foreground : parsePaint(colorsIn.eyeFrame, 'colors.eyeFrame', errors);
  const eyeBall = colorsIn.eyeBall == null ? eyeFrame : parsePaint(colorsIn.eyeBall, 'colors.eyeBall', errors);

  const number = (key, low, high, integer = false) => {
    const value = input[key] ?? preset[key] ?? DEFAULTS[key];
    if (Number.isFinite(value) && value >= low && value <= high && (!integer || Number.isInteger(value))) return value;
    errors.push(`${key}: ${integer ? 'an integer' : 'a number'} from ${low} to ${high}`);
    return DEFAULTS[key];
  };
  const margin = number('margin', 4, 8, true);
  const maxVersion = number('maxVersion', 1, 10, true);
  const safety = number('safety', 0.1, 0.8);
  const minContrast = number('minContrast', 3, 21);
  const level = pick(input.level ?? preset.level, LEVELS, 'auto', 'level', errors);

  let frame = null;
  const frameIn = input.frame ?? preset.frame;
  if (frameIn) {
    const text = String(frameIn.text ?? 'SCAN ME');
    if (text.length > 32) errors.push('frame.text: at most 32 characters');
    const color = parseColor(frameIn.color ?? '#000000');
    const textColor = parseColor(frameIn.textColor ?? '#ffffff');
    if (!color) errors.push('frame.color: a colour (#rrggbb or rgb(r, g, b))');
    if (!textColor) errors.push('frame.textColor: a colour (#rrggbb or rgb(r, g, b))');
    if (color && textColor && contrast(color, textColor) < 3) warnings.push('frame: the text barely contrasts with the frame');
    frame = { text: text.slice(0, 32), color, textColor };
  }

  const logo = normalizeLogo(input.logo ?? preset.logo, errors);
  if (logo && (level === 'L' || level === 'M')) warnings.push(`level ${level}: a logo usually needs level Q or H; the planner refuses it if it does not fit`);

  if (foreground && background) {
    for (const [name, paint] of [['foreground', foreground], ['eyeFrame', eyeFrame], ['eyeBall', eyeBall]]) {
      for (const stop of paint?.stops ?? []) {
        const ratio = contrast(stop, background);
        if (luminance(stop) >= luminance(background)) {
          errors.push(`colors.${name}: ${hex(stop)} is not darker than the background ${hex(background)}; many scanners only read dark codes on light backgrounds`);
        } else if (ratio < minContrast) {
          errors.push(`colors.${name}: ${hex(stop)} on ${hex(background)} has contrast ${ratio.toFixed(2)}, below ${minContrast}`);
        }
      }
    }
  }
  if (logo?.plate && background && luminance(logo.plate) < 0.5) warnings.push('logo.plate: a dark plate can read as a cluster of modules; a light plate is safer');

  const style = {
    preset: input.preset ?? null,
    modules: { shape, scale },
    eyes,
    colors: { foreground, background, eyeFrame, eyeBall },
    logo,
    frame,
    margin,
    level,
    maxVersion,
    safety,
    minContrast,
    title: String(input.title ?? '').slice(0, 200),
  };
  return { style: errors.length ? null : style, errors, warnings };
}

// ---------------------------------------------------------------------------
// Geometry. One shape list, in module units, feeds both the SVG and the rasterizer, so what is
// verified is exactly what is drawn. Shapes: rect (per-corner radii tl, tr, br, bl), circle,
// poly. Each group is filled with one paint under the even-odd rule.
// ---------------------------------------------------------------------------

const FINDER = 2;
const SEPARATOR = 3;
const rect = (x, y, w, h, r = [0, 0, 0, 0]) => {
  const limit = Math.min(w, h) / 2;
  return { t: 'rect', x, y, w, h, r: r.map((radius) => Math.min(Math.max(radius, 0), limit)) };
};
const circle = (cx, cy, r) => ({ t: 'circle', cx, cy, r });
const poly = (p) => ({ t: 'poly', p });
const diamond = (cx, cy, half) => poly([[cx, cy - half], [cx + half, cy], [cx, cy + half], [cx - half, cy]]);

/** Corner radii for a leaf: two opposite corners rounded, oriented away from the symbol centre. */
const leafCorners = (corner, radius) => (corner === 'tr' || corner === 'bl' ? [0, radius, 0, radius] : [radius, 0, radius, 0]);

function eyeShapes(style, ox, oy, corner) {
  const outer = (inset, side, kind, rounding) => {
    const [x, y] = [ox + inset, oy + inset];
    if (kind === 'circle') return circle(x + side / 2, y + side / 2, side / 2);
    if (kind === 'diamond') return diamond(x + side / 2, y + side / 2, side / 2);
    if (kind === 'leaf') return rect(x, y, side, side, leafCorners(corner, side / 2.4));
    const radius = kind === 'rounded' ? rounding : 0;
    return rect(x, y, side, side, [radius, radius, radius, radius]);
  };
  return {
    frame: [outer(0, 7, style.eyes.frame, 2), outer(1, 5, style.eyes.frame, 1.2)],
    ball: [outer(2, 3, style.eyes.ball, 0.8)],
  };
}

function barShapes(on, size, scale, vertical, ox, oy) {
  const shapes = [];
  const inset = (1 - scale) / 2;
  const seen = new Uint8Array(size * size);
  const radius = scale / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!on(x, y) || seen[y * size + x]) continue;
      let run = 1;
      while (vertical ? on(x, y + run) : on(x + run, y)) run++;
      for (let k = 0; k < run; k++) seen[vertical ? (y + k) * size + x : y * size + x + k] = 1;
      const length = run - 1 + scale;
      shapes.push(rect(ox + x + inset, oy + y + inset, vertical ? scale : length, vertical ? length : scale, [radius, radius, radius, radius]));
    }
  }
  return shapes;
}

function moduleShapes(layout, style, ox, oy) {
  const { size, modules, roles, covered } = layout;
  const { shape, scale } = style.modules;
  const on = (x, y) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return false;
    const index = y * size + x;
    return Boolean(modules[index]) && !covered[index] && roles[index] !== FINDER && roles[index] !== SEPARATOR;
  };
  if (shape === 'bars-vertical' || shape === 'bars-horizontal') return barShapes(on, size, scale, shape === 'bars-vertical', ox, oy);
  const shapes = [];
  const inset = (1 - scale) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!on(x, y)) continue;
      const [left, top, cx, cy] = [ox + x + inset, oy + y + inset, ox + x + 0.5, oy + y + 0.5];
      if (shape === 'dot') shapes.push(circle(cx, cy, scale / 2));
      else if (shape === 'diamond') shapes.push(diamond(cx, cy, scale / 2 + 0.06));
      else if (shape === 'rounded') shapes.push(rect(left, top, scale, scale, Array(4).fill(scale * 0.28)));
      else if (shape === 'squircle') shapes.push(rect(left, top, scale, scale, Array(4).fill(scale * 0.42)));
      else if (shape === 'liquid') {
        // Round an outer corner only where both of its neighbours are light, so runs flow together.
        const [n, s, w, e] = [on(x, y - 1), on(x, y + 1), on(x - 1, y), on(x + 1, y)];
        const r = (a, b) => (a || b ? 0 : 0.5);
        shapes.push(rect(ox + x, oy + y, 1, 1, [r(n, w), r(n, e), r(s, e), r(s, w)]));
      } else shapes.push(rect(left, top, scale, scale));
    }
  }
  return shapes;
}

const solid = (rgb) => ({ type: 'solid', stops: [rgb] });

/** The full drawing: canvas size in modules, and paint groups in painting order. */
function compose(layout, style) {
  const { size } = layout;
  const { margin, frame, logo, colors } = style;
  const border = frame ? 1 : 0;
  const band = frame ? 3.2 : 0;
  const inner = size + 2 * margin;
  const width = inner + 2 * border;
  const height = width + band;
  const [ox, oy] = [border + margin, border + margin];
  const groups = [];
  if (frame) {
    groups.push({ paint: solid(frame.color), shapes: [rect(0, 0, width, height, [1.2, 1.2, 1.2, 1.2])], role: 'frame' });
    groups.push({ paint: solid(colors.background), shapes: [rect(border, border, inner, inner, [0.8, 0.8, 0.8, 0.8])], role: 'background' });
  } else {
    groups.push({ paint: solid(colors.background), shapes: [rect(0, 0, width, height)], role: 'background' });
  }
  groups.push({ paint: colors.foreground, shapes: moduleShapes(layout, style, ox, oy), role: 'modules' });
  const balls = [];
  for (const [fx, fy, corner] of [[0, 0, 'tl'], [size - 7, 0, 'tr'], [0, size - 7, 'bl']]) {
    const eye = eyeShapes(style, ox + fx, oy + fy, corner);
    // A frame is a ring (outer then inner under even-odd), so each gets its own group.
    groups.push({ paint: colors.eyeFrame, shapes: eye.frame, role: 'eye-frame' });
    balls.push(...eye.ball);
  }
  groups.push({ paint: colors.eyeBall, shapes: balls, role: 'eye-ball' });

  let logoBox = null;
  if (logo) {
    const centre = size / 2;
    const half = (logo.size * size) / 2;
    const padded = half + logo.padding;
    const [cx, cy] = [ox + centre, oy + centre];
    const plate = logo.shape === 'circle'
      ? circle(cx, cy, padded)
      : rect(cx - padded, cy - padded, 2 * padded, 2 * padded, Array(4).fill(Math.min(1, logo.padding + 0.5)));
    groups.push({ paint: solid(logo.plate ?? colors.background), shapes: [plate], role: 'logo-plate' });
    logoBox = { x: cx - half, y: cy - half, size: 2 * half, shape: logo.shape };
  }
  return { width, height, groups, logoBox, border, inner, band, origin: [ox, oy] };
}

// ---------------------------------------------------------------------------
// SVG
// ---------------------------------------------------------------------------

const num = (value) => String(Math.round(value * 1000) / 1000);
const escapeXml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function shapePath(shape) {
  if (shape.t === 'circle') {
    const { cx, cy, r } = shape;
    return `M${num(cx - r)} ${num(cy)}a${num(r)} ${num(r)} 0 1 0 ${num(2 * r)} 0a${num(r)} ${num(r)} 0 1 0 ${num(-2 * r)} 0z`;
  }
  if (shape.t === 'poly') return `M${shape.p.map(([x, y]) => `${num(x)} ${num(y)}`).join('L')}z`;
  const { x, y, w, h, r: [tl, tr, br, bl] } = shape;
  if (!tl && !tr && !br && !bl) return `M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}z`;
  const arc = (radius, dx, dy) => (radius ? `a${num(radius)} ${num(radius)} 0 0 1 ${num(dx)} ${num(dy)}` : '');
  return (
    `M${num(x + tl)} ${num(y)}h${num(w - tl - tr)}${arc(tr, tr, tr)}` +
    `v${num(h - tr - br)}${arc(br, -br, br)}` +
    `h${num(-(w - br - bl))}${arc(bl, -bl, -bl)}` +
    `v${num(-(h - bl - tl))}${arc(tl, tl, -tl)}z`
  );
}

function paintDefinition(paint, id) {
  const stops = paint.stops.map((stop, i) => `<stop offset="${num(i / (paint.stops.length - 1))}" stop-color="${hex(stop)}"/>`).join('');
  if (paint.type === 'radial') return `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.7">${stops}</radialGradient>`;
  const radians = (paint.angle * Math.PI) / 180;
  const [dx, dy] = [Math.cos(radians) / 2, Math.sin(radians) / 2];
  return `<linearGradient id="${id}" x1="${num(0.5 - dx)}" y1="${num(0.5 - dy)}" x2="${num(0.5 + dx)}" y2="${num(0.5 + dy)}">${stops}</linearGradient>`;
}

/**
 * A short suffix for the ids inside one drawing. SVGs inlined in one page share an id space, so
 * two codes with `symbology-paint-2` would both use whichever gradient comes first. The suffix
 * comes from the drawing itself: the same code always gets the same ids, different codes differ.
 */
function idSuffix(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function toSvg(drawing, style, pixelSize, { withLogo = true } = {}) {
  const { width, height, groups, logoBox } = drawing;
  const defs = [];
  const body = [];
  const paths = groups.map((group) => group.shapes.map(shapePath).join(''));
  // From the paths and paints only, so a code and its logo-free part share their ids.
  const suffix = idSuffix(groups.map((group, index) => `${JSON.stringify(group.paint)}${paths[index]}`).join('|'));
  groups.forEach((group, index) => {
    if (!group.shapes.length) return;
    let fill = hex(group.paint.stops[0]);
    if (group.paint.type !== 'solid') {
      const id = `symbology-paint-${index}-${suffix}`;
      defs.push(paintDefinition(group.paint, id));
      fill = `url(#${id})`;
    }
    body.push(`<path fill="${fill}" fill-rule="evenodd" d="${paths[index]}"/>`);
  });
  if (withLogo && logoBox && style.logo.href) {
    const { x, y, size } = logoBox;
    const round = style.logo.shape === 'circle';
    const clip = `symbology-logo-clip-${suffix}`;
    if (round) defs.push(`<clipPath id="${clip}"><circle cx="${num(x + size / 2)}" cy="${num(y + size / 2)}" r="${num(size / 2)}"/></clipPath>`);
    body.push(`<image href="${escapeXml(style.logo.href)}" x="${num(x)}" y="${num(y)}" width="${num(size)}" height="${num(size)}" preserveAspectRatio="xMidYMid meet"${round ? ` clip-path="url(#${clip})"` : ''}/>`);
  }
  if (style.frame) {
    const { text, textColor } = style.frame;
    const fontSize = Math.min(2, (drawing.inner * 1.6) / Math.max(text.length, 1));
    const baseline = drawing.border + drawing.inner + drawing.band / 2;
    body.push(`<text x="${num(width / 2)}" y="${num(baseline)}" fill="${hex(textColor)}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-weight="700" font-size="${num(fontSize)}" letter-spacing="0.08em" text-anchor="middle" dominant-baseline="central">${escapeXml(text)}</text>`);
  }
  const label = style.title ? ` role="img" aria-label="${escapeXml(style.title)}"` : ' aria-hidden="true"';
  const dimensions = pixelSize ? ` width="${num(pixelSize)}" height="${num((pixelSize * height) / width)}"` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(width)} ${num(height)}"${dimensions}${label}>` +
    (style.title ? `<title>${escapeXml(style.title)}</title>` : '') +
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') +
    body.join('') +
    '</svg>'
  );
}

// ---------------------------------------------------------------------------
// Rasterizer: the same shapes, filled into an 8-bit luma frame for the decoder. A pixel is in a
// shape when its centre is (no antialiasing), which is harsher than a browser.
// ---------------------------------------------------------------------------

function insideShape(shape, px, py) {
  if (shape.t === 'circle') return (px - shape.cx) ** 2 + (py - shape.cy) ** 2 <= shape.r ** 2;
  if (shape.t === 'poly') {
    let inside = false;
    const p = shape.p;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [[xi, yi], [xj, yj]] = [p[i], p[j]];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const { x, y, w, h, r: [tl, tr, br, bl] } = shape;
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const corner = (cx, cy, radius) => (px - cx) ** 2 + (py - cy) ** 2 <= radius ** 2;
  if (tl && px < x + tl && py < y + tl) return corner(x + tl, y + tl, tl);
  if (tr && px > x + w - tr && py < y + tr) return corner(x + w - tr, y + tr, tr);
  if (br && px > x + w - br && py > y + h - br) return corner(x + w - br, y + h - br, br);
  if (bl && px < x + bl && py > y + h - bl) return corner(x + bl, y + h - bl, bl);
  return true;
}

function bounds(shape) {
  if (shape.t === 'circle') return [shape.cx - shape.r, shape.cy - shape.r, shape.cx + shape.r, shape.cy + shape.r];
  if (shape.t === 'poly') {
    const xs = shape.p.map(([x]) => x);
    const ys = shape.p.map(([, y]) => y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  return [shape.x, shape.y, shape.x + shape.w, shape.y + shape.h];
}

/** A paint's luma at a point; gradients span the group's bounding box, as SVG's default does. */
function paintLuma(paint, [x0, y0, x1, y1]) {
  const lumas = paint.stops.map(luma);
  if (paint.type === 'solid') return () => lumas[0];
  const [w, h] = [Math.max(x1 - x0, 1e-9), Math.max(y1 - y0, 1e-9)];
  const radians = (paint.angle * Math.PI) / 180;
  const [dx, dy] = [Math.cos(radians), Math.sin(radians)];
  const at = (t) => {
    const scaled = Math.min(Math.max(t, 0), 1) * (lumas.length - 1);
    const i = Math.min(Math.floor(scaled), lumas.length - 2);
    return lumas[i] + (lumas[i + 1] - lumas[i]) * (scaled - i);
  };
  if (paint.type === 'radial') return (px, py) => at(Math.hypot((px - x0) / w - 0.5, (py - y0) / h - 0.5) / 0.7);
  return (px, py) => at(((px - x0) / w - 0.5) * dx + ((py - y0) / h - 0.5) * dy + 0.5);
}

/** Rasterize at `scale` pixels per module; `logoFill(x, y)` (module units) paints the logo box. */
function rasterize(drawing, scale, logoFill) {
  const width = Math.round(drawing.width * scale);
  const height = Math.round(drawing.height * scale);
  const pixels = new Uint8Array(width * height).fill(255);
  const coverage = new Uint8Array(width * height);
  for (const group of drawing.groups) {
    if (!group.shapes.length) continue;
    const boxes = group.shapes.map(bounds);
    const box = boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
    const shade = paintLuma(group.paint, box);
    const [gx0, gy0] = [Math.max(0, Math.floor(box[0] * scale)), Math.max(0, Math.floor(box[1] * scale))];
    const [gx1, gy1] = [Math.min(width, Math.ceil(box[2] * scale)), Math.min(height, Math.ceil(box[3] * scale))];
    for (let y = gy0; y < gy1; y++) coverage.fill(0, y * width + gx0, y * width + gx1);
    group.shapes.forEach((shape, i) => {
      const [bx0, by0, bx1, by1] = boxes[i];
      const [x0, y0] = [Math.max(0, Math.floor(bx0 * scale)), Math.max(0, Math.floor(by0 * scale))];
      const [x1, y1] = [Math.min(width, Math.ceil(bx1 * scale)), Math.min(height, Math.ceil(by1 * scale))];
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (insideShape(shape, (x + 0.5) / scale, (y + 0.5) / scale)) coverage[y * width + x] ^= 1;
        }
      }
    });
    for (let y = gy0; y < gy1; y++) {
      for (let x = gx0; x < gx1; x++) {
        if (coverage[y * width + x]) pixels[y * width + x] = shade((x + 0.5) / scale, (y + 0.5) / scale);
      }
    }
  }
  const logo = drawing.logoBox;
  if (logo && logoFill) {
    const r = logo.size / 2;
    for (let y = Math.max(0, Math.floor(logo.y * scale)); y < Math.min(height, Math.ceil((logo.y + logo.size) * scale)); y++) {
      for (let x = Math.max(0, Math.floor(logo.x * scale)); x < Math.min(width, Math.ceil((logo.x + logo.size) * scale)); x++) {
        const [mx, my] = [(x + 0.5) / scale, (y + 0.5) / scale];
        if (mx < logo.x || my < logo.y || mx > logo.x + logo.size || my > logo.y + logo.size) continue;
        if (logo.shape === 'circle' && (mx - logo.x - r) ** 2 + (my - logo.y - r) ** 2 > r * r) continue;
        pixels[y * width + x] = logoFill(mx, my);
      }
    }
  }
  return { width, height, luma: pixels };
}

/** A 3×3 box blur, standing in for a soft print or an out-of-focus camera. */
function blur({ width, height, luma: source }) {
  const out = new Uint8Array(source.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let [sum, count] = [0, 0];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [sx, sy] = [x + dx, y + dy];
          if (sx >= 0 && sy >= 0 && sx < width && sy < height) {
            sum += source[sy * width + sx];
            count++;
          }
        }
      }
      out[y * width + x] = Math.round(sum / count);
    }
  }
  return { width, height, luma: out };
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

/** Notes on a payload meant to be a URL: scheme, length, and what the length costs. */
export function checkUrl(data) {
  const warnings = [];
  const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
  const bytes = new TextEncoder().encode(text).length;
  let url = null;
  try {
    url = new URL(text);
  } catch {
    warnings.push('payload: not a URL; phones will show it as text');
  }
  if (url && !['https:', 'http:'].includes(url.protocol)) warnings.push(`payload: ${url.protocol} links may not open from a phone camera`);
  if (url?.protocol === 'http:') warnings.push('payload: http links show a "not secure" warning on many phones; prefer https');
  if (bytes > 58) warnings.push(`payload: ${bytes} bytes is too long for a logo at level H below version 7 (58 bytes); a shorter URL gives a smaller, sturdier code`);
  else if (bytes > 42) warnings.push(`payload: ${bytes} bytes; under 42 keeps a logo code at version 5 or below`);
  return { bytes, warnings };
}

function verifyScale(drawing) {
  const fit = Math.min(1280 / drawing.width, Math.sqrt((1280 * 720) / (drawing.width * drawing.height)));
  return Math.max(3, Math.min(8, Math.floor(fit)));
}

/**
 * Read the drawing back with the decoder: as drawn, blurred, and (with a logo) with every hidden
 * module shown wrong, which is the worst any logo could do.
 */
function verify(qr, drawing, layout, expected, background) {
  const scale = verifyScale(drawing);
  const [ox, oy] = drawing.origin;
  const reads = (frame) => {
    try {
      const got = qr.decode(frame);
      return got.length === expected.length && got.every((byte, i) => byte === expected[i]);
    } catch {
      return false;
    }
  };
  const light = luma(background);
  const wrong = (mx, my) => {
    const [x, y] = [Math.floor(mx - ox), Math.floor(my - oy)];
    const inside = x >= 0 && y >= 0 && x < layout.size && y < layout.size;
    return inside && !layout.modules[y * layout.size + x] ? 0 : light;
  };
  const asDrawn = rasterize(drawing, scale);
  const checks = [
    { name: 'reads as drawn', ok: reads(asDrawn) },
    { name: 'reads when blurred', ok: reads(blur(asDrawn)) },
  ];
  if (drawing.logoBox) checks.push({ name: 'reads whatever the logo shows', ok: reads(rasterize(drawing, scale, wrong)) });
  return checks;
}

function score({ style, layout, checks, minContrast }) {
  let value = 100;
  if (layout.budget.coveredModules) value -= Math.round((20 * layout.budget.worst) / Math.max(layout.budget.correctable, 1));
  value -= Math.round(Math.max(0, 7 - minContrast) * 4);
  value -= Math.round((1 - style.modules.scale) * 40);
  if (['dot', 'diamond'].includes(style.modules.shape)) value -= 5;
  if (style.colors.foreground.type !== 'solid') value -= 3;
  value -= checks.filter((check) => !check.ok).length * 40;
  return Math.max(0, Math.min(100, value));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function plannerError(error, style, bytes) {
  switch (error?.code) {
    case 'logo-too-large':
      return `logo: ${Math.round(style.logo.size * 100)}% of the symbol hides more than error correction can safely recover for a ${bytes}-byte payload; make the logo smaller, shorten the URL, or allow a larger maxVersion (a centred logo fits up to version 6)`;
    case 'too-long':
      return `payload: ${bytes} bytes does not fit level ${style.level} up to version ${style.maxVersion}`;
    case 'empty':
      return 'payload: nothing to encode';
    default:
      return null;
  }
}

/**
 * Draw `data` (a URL, ideally) as a styled QR code. `qr` is the object `loadQr()` returns.
 *
 * Returns `{ svg, parts, report, layout, style }`. `svg` and `parts` are null and `report.ok` false
 * when the style is invalid or the drawing does not read back. `parts` splits the code for editors
 * that refuse an SVG with an image inside (Canva refuses SVG and WebP ones): `parts.svg` is the code
 * with the logo area left as its blank plate, and `parts.logo` is `{ href, shape, x, y, size }` in
 * the same units as `parts.width` and `parts.height` (the viewBox), or null with no logo. Options: `verify` (default true; turn it off only for
 * live previews), `pixelSize` (adds width and height attributes).
 */
export function styledQr(qr, data, input = {}, { verify: shouldVerify = true, pixelSize } = {}) {
  const { style, errors, warnings } = normalizeStyle(input);
  const url = checkUrl(data);
  // The byte-count advice is about fitting a logo; without one it is noise.
  warnings.push(...url.warnings.filter((warning) => style?.logo || !/bytes/.test(warning)));
  const fail = (more) => ({ svg: null, parts: null, layout: null, style, report: { ok: false, errors: [...errors, ...more], warnings, score: 0, checks: [] } });
  if (!style) return fail([]);
  if (pixelSize != null && !(Number.isFinite(pixelSize) && pixelSize > 0 && pixelSize <= 20000)) return fail(['pixelSize: a positive number of pixels up to 20000']);

  let layout;
  try {
    layout = qr.design(data, {
      level: style.level,
      maxVersion: style.maxVersion,
      safety: style.safety,
      logo: style.logo && { shape: style.logo.shape, size: style.logo.size, padding: style.logo.padding },
    });
  } catch (error) {
    const message = plannerError(error, style, url.bytes);
    if (message) return fail([message]);
    throw error;
  }

  const drawing = compose(layout, style);
  const background = style.colors.background;
  const minContrast = Math.min(...['foreground', 'eyeFrame', 'eyeBall'].flatMap((key) => style.colors[key].stops.map((stop) => contrast(stop, background))));
  const expected = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const checks = shouldVerify ? verify(qr, drawing, layout, expected, background) : [];
  const failed = checks.filter((check) => !check.ok).map((check) => `verification: fails "${check.name}"`);
  if (layout.budget.coveredModules && layout.budget.spare < 2) warnings.push(`logo: leaves ${layout.budget.spare} spare correction(s) in the worst block; a smaller logo survives wear better`);
  if (style.modules.scale < 0.85) warnings.push('modules.scale: small modules print faint; 0.85 or more is safer on paper');

  const report = {
    ok: failed.length === 0,
    errors: failed,
    warnings,
    level: layout.level,
    version: layout.version,
    mask: layout.mask,
    size: layout.size,
    budget: layout.budget,
    contrast: Math.round(minContrast * 100) / 100,
    checks,
    verified: shouldVerify,
    score: score({ style, layout, checks, minContrast }),
    print: {
      widthModules: Math.round(drawing.width * 1000) / 1000,
      minWidthMm: Math.ceil(drawing.width * PRINT_MODULE_MM * 10) / 10,
    },
  };
  if (!report.ok) return { svg: null, parts: null, report, layout, style };
  const box = drawing.logoBox;
  const parts = {
    svg: toSvg(drawing, style, pixelSize, { withLogo: false }),
    width: drawing.width,
    height: drawing.height,
    logo: box && style.logo.href ? { href: style.logo.href, shape: box.shape, x: box.x, y: box.y, size: box.size } : null,
  };
  return { svg: toSvg(drawing, style, pixelSize), parts, report, layout, style };
}

// ---------------------------------------------------------------------------
// Styled barcodes: Code 128, Code 39 and EAN-13 with shaped bars, colours and a caption. A
// scanner reads a barcode along one line across the bars, so every shape keeps a band, top to
// bottom, where every bar is whole; the drawing is read back along several lines in that band.
// ---------------------------------------------------------------------------

export const BAR_SHAPES = ['square', 'rounded', 'pill', 'skyline', 'wave'];
export const BARCODE_FORMATS = ['code128', 'code39', 'ean13'];
/** Recommended narrowest printed bar, in millimetres (0.33 mm is EAN-13 at 100%). */
export const BAR_MODULE_MM = 0.33;
const BAR_KEYS = new Set(['bars', 'colors', 'height', 'caption', 'minContrast', 'title']);
const BAR_DEFAULTS = { bars: 'square', colors: { bars: '#000000', background: '#ffffff' }, height: 50, minContrast: 4 };
/** How much of the bar height skyline and wave shapes may move a bar's ends. */
const BAR_SWING = 0.25;
const CAPTION_SIZE = 7;
const BAR_PAD = 2;

/** What each format accepts, for the encoder's error codes. */
const BARCODE_INPUT = {
  code128: { empty: 'nothing to encode', 'invalid-input': 'Code 128 takes printable ASCII (letters, digits, punctuation, spaces)', 'invalid-length': 'too long for Code 128' },
  code39: { empty: 'nothing to encode', 'invalid-input': 'Code 39 takes uppercase letters, digits, spaces and - . $ / + %', 'invalid-length': 'too long for Code 39' },
  ean13: { empty: 'nothing to encode', 'invalid-input': 'EAN-13 takes digits only', 'invalid-length': 'EAN-13 takes 12 digits (the check digit is added) or 13', 'invalid-checksum': 'the 13th digit is not the right check digit; enter the first 12 to have it added' },
};

/** Merge a barcode style with the defaults and check every field, as `normalizeStyle` does. */
export function normalizeBarcodeStyle(input = {}) {
  const errors = [];
  const warnings = [];
  if (input == null || typeof input !== 'object' || Array.isArray(input)) return { style: null, errors: ['style: expected an object'], warnings };
  for (const key of Object.keys(input)) if (!BAR_KEYS.has(key)) warnings.push(`style.${key}: unknown, ignored`);
  const bars = pick(input.bars, BAR_SHAPES, 'square', 'bars', errors);
  const colorsIn = { ...BAR_DEFAULTS.colors, ...(input.colors ?? {}) };
  const ink = parsePaint(colorsIn.bars, 'colors.bars', errors);
  const background = parseColor(colorsIn.background);
  if (!background) errors.push('colors.background: a solid colour (#rrggbb or rgb(r, g, b)); transparency is refused because the paper behind it is unknown');
  const height = input.height ?? BAR_DEFAULTS.height;
  if (!(Number.isFinite(height) && height >= 20 && height <= 120)) errors.push('height: bar height in modules, from 20 to 120');
  const minContrast = input.minContrast ?? BAR_DEFAULTS.minContrast;
  if (!(Number.isFinite(minContrast) && minContrast >= 3 && minContrast <= 21)) errors.push('minContrast: a number from 3 to 21');
  const caption = input.caption ?? null;
  if (caption !== null && caption !== false && typeof caption !== 'string') errors.push('caption: text, false for none, or null for the encoded data');
  else if (typeof caption === 'string' && caption.length > 40) errors.push('caption: at most 40 characters');
  if (ink && background) {
    for (const stop of ink.stops) {
      if (luminance(stop) >= luminance(background)) {
        errors.push(`colors.bars: ${hex(stop)} is not darker than the background ${hex(background)}; scanners read dark bars on light paper`);
      } else if (contrast(stop, background) < minContrast) {
        errors.push(`colors.bars: ${hex(stop)} on ${hex(background)} has contrast ${contrast(stop, background).toFixed(2)}, below ${minContrast}`);
      }
    }
  }
  if (errors.length) return { style: null, errors, warnings };
  return { style: { bars, colors: { bars: ink, background }, height, minContrast, caption, title: String(input.title ?? '') }, errors, warnings };
}

/** Runs of dark modules: [start, length]. */
function barRuns(modules) {
  const out = [];
  for (let x = 0; x < modules.length; x++) {
    if (!modules[x]) continue;
    let length = 1;
    while (modules[x + length]) length++;
    out.push([x, length]);
    x += length - 1;
  }
  return out;
}

/** Each bar as { x, w, top, bottom, r } in module units, and the band [low, high] every bar covers. */
function barGeometry(modules, style) {
  const { height, bars } = style;
  const swing = BAR_SWING * height;
  // A fixed pseudo-random height per bar, so the same code always draws the same skyline.
  const jitter = (x) => {
    const value = Math.sin(x * 12.9898 + 78.233) * 43758.5453;
    return value - Math.floor(value);
  };
  const shapes = barRuns(modules).map(([x, w]) => {
    let top = 0;
    let bottom = height;
    if (bars === 'skyline') top = swing * jitter(x);
    if (bars === 'wave') {
      const phase = (Math.sin((2 * Math.PI * (x + w / 2)) / 36) + 1) / 2;
      top = swing * phase;
      bottom = height - swing * (1 - phase);
    }
    const r = bars === 'pill' ? w / 2 : bars === 'rounded' ? Math.min(w, 2) * 0.25 : 0;
    return { x, w, top, bottom, r };
  });
  const ends = shapes.reduce((most, shape) => Math.max(most, shape.r), 0);
  const band = bars === 'skyline' ? [swing + ends, height - ends] : bars === 'wave' ? [swing + ends, height - swing - ends] : [ends, height - ends];
  return { shapes, band };
}

function barcodeSvgMarkup(width, style, caption, geometry) {
  const { height } = style;
  const fontSize = caption ? Math.min(CAPTION_SIZE, (width * 1.6) / caption.length) : 0;
  const total = BAR_PAD + height + (caption ? fontSize + 3 : 0) + BAR_PAD;
  const path = geometry.shapes
    .map(({ x, w, top, bottom, r }) => shapePath(rect(x, BAR_PAD + top, w, bottom - top, Array(4).fill(Math.min(r, w / 2)))))
    .join('');
  let fill = hex(style.colors.bars.stops[0]);
  let defs = '';
  if (style.colors.bars.type !== 'solid') {
    const id = `symbology-bars-${idSuffix(`${JSON.stringify(style.colors.bars)}${path}`)}`;
    defs = `<defs>${paintDefinition(style.colors.bars, id)}</defs>`;
    fill = `url(#${id})`;
  }
  const label = style.title ? ` role="img" aria-label="${escapeXml(style.title)}"` : ' aria-hidden="true"';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(width)} ${num(total)}"${label}>` +
    (style.title ? `<title>${escapeXml(style.title)}</title>` : '') +
    defs +
    `<rect width="${num(width)}" height="${num(total)}" fill="${hex(style.colors.background)}"/>` +
    `<path fill="${fill}" d="${path}"/>` +
    (caption
      ? `<text x="${num(width / 2)}" y="${num(BAR_PAD + height + 1.5 + fontSize * 0.8)}" text-anchor="middle" font-family="ui-monospace, Consolas, monospace" font-size="${num(fontSize)}" letter-spacing="0.5" fill="${hex(style.colors.bars.stops[0])}">${escapeXml(caption)}</text>`
      : '') +
    '</svg>'
  );
}

/** One row across the bars at `y` (bar units), `scale` pixels a module, in the lightest ink. */
function barScanline(width, style, geometry, y, scale) {
  const paper = luma(style.colors.background);
  const ink = Math.max(...style.colors.bars.stops.map(luma));
  const line = new Uint8Array(width * scale).fill(paper);
  for (const { x, w, top, bottom, r } of geometry.shapes) {
    if (y < top || y > bottom) continue;
    // Rounded ends narrow a bar near its top and bottom; a pixel counts when its centre is inside.
    const radius = Math.min(r, w / 2);
    const fromEnd = Math.min(y - top, bottom - y);
    const inset = fromEnd < radius ? radius - Math.sqrt(Math.max(0, radius * radius - (radius - fromEnd) ** 2)) : 0;
    for (let px = Math.max(0, Math.ceil((x + inset) * scale - 0.5)); px < (x + w - inset) * scale - 0.5 && px < line.length; px++) line[px] = ink;
  }
  return line;
}

/**
 * Draw `data` as a styled barcode. `format` is code128, code39 or ean13; `qr` is what `loadQr()`
 * returns. Returns `{ svg, report, code, style }` like `styledQr`: `svg` is null and `report.ok`
 * false when the style is invalid, the data does not encode, or the drawing does not read back.
 * `report.data` is what a scanner returns (for EAN-13, with the check digit).
 */
export function styledBarcode(qr, format, data, input = {}, { verify: shouldVerify = true } = {}) {
  const { style, errors, warnings } = normalizeBarcodeStyle(input);
  const fail = (more) => ({ svg: null, code: null, style, report: { ok: false, errors: [...errors, ...more], warnings, score: 0, checks: [] } });
  if (!BARCODE_FORMATS.includes(format)) return fail([`format: one of ${BARCODE_FORMATS.join(', ')}`]);
  if (!style) return fail([]);
  let code;
  try {
    code = qr.encodeBarcode(format, data);
  } catch (error) {
    return fail([`payload: ${BARCODE_INPUT[format][error.code] ?? String(error.message).replace(/^(barcode|encodeBarcode): /, '')}`]);
  }
  const geometry = barGeometry(code.modules, style);
  let text = typeof data === 'string' ? data : new TextDecoder().decode(data);
  const checks = [];
  if (shouldVerify) {
    const [low, high] = geometry.band;
    const lines = [
      ['reads across the top of the band', 0.05, 3],
      ['reads across the middle', 0.5, 3],
      ['reads across the bottom of the band', 0.95, 3],
      ['reads at 2 px a module', 0.5, 2],
    ];
    for (const [name, at, scale] of lines) {
      let read = null;
      try {
        read = qr.decodeBarcodeScanline(barScanline(code.width, style, geometry, low + (high - low) * at, scale));
      } catch {
        read = null;
      }
      // EAN-13 from 12 digits reads back with its check digit.
      const ok = read?.type === format && (read.data === text || (format === 'ean13' && text.length === 12 && read.data.startsWith(text)));
      if (ok) text = read.data;
      checks.push({ name, ok });
    }
  }
  const caption = style.caption === false ? '' : (style.caption ?? text);
  const failed = checks.filter((check) => !check.ok).map((check) => `verification: fails "${check.name}"`);
  if (style.bars === 'skyline' || style.bars === 'wave') warnings.push(`bars: ${style.bars} bars read only across the band where every bar is whole; print them tall`);
  const minContrast = Math.min(...style.colors.bars.stops.map((stop) => contrast(stop, style.colors.background)));
  const shapePenalty = { square: 0, rounded: 2, pill: 5, skyline: 10, wave: 10 }[style.bars];
  const report = {
    ok: failed.length === 0,
    errors: failed,
    warnings,
    format,
    data: text,
    width: code.width,
    contrast: Math.round(minContrast * 100) / 100,
    checks,
    verified: shouldVerify,
    score: Math.max(0, Math.min(100, 100 - Math.round(Math.max(0, 7 - minContrast) * 4) - shapePenalty - failed.length * 40)),
    print: { widthModules: code.width, minWidthMm: Math.ceil(code.width * BAR_MODULE_MM * 10) / 10 },
  };
  return { svg: report.ok ? barcodeSvgMarkup(code.width, style, caption, geometry) : null, report, code, style };
}
