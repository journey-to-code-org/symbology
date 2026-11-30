// The ?v= placeholder becomes the commit on deploy (pages.yml), so these always match the page.
import { loadQr } from './assets/qr.js?v=__BUILD__';
import { styledQr, styledBarcode } from './assets/style.js?v=__BUILD__';
import { compressImage, formatBytes } from './compress.js?v=__BUILD__';
import { heroQrEgg, heroBarcodeEgg } from './art.js?v=__BUILD__';
import { eggFromScan } from './eggs.js?v=__BUILD__';

const $ = (selector) => document.querySelector(selector);
const elements = {
  imageFile: $('#image-file'),
  camera: $('#camera'),
  cameraStart: $('#camera-start'),
  scanNow: $('#scan-now'),
  cameraStop: $('#camera-stop'),
  canvas: $('#image-canvas'),
  scanEmpty: $('#scan-empty'),
  scanStatus: $('#scan-status'),
  scanResult: $('#scan-result'),
  resultType: $('#result-type'),
  resultData: $('#result-data'),
  resultEgg: $('#result-egg'),
  resultEggName: $('#result-egg-name'),
  resultEggLink: $('#result-egg-link'),
  copyResult: $('#copy-result'),
};

let api;
let cameraStream;
let currentResult = '';

function toLuma(imageData) {
  const rgba = imageData.data;
  const luma = new Uint8Array(imageData.width * imageData.height);
  for (let pixel = 0, channel = 0; pixel < luma.length; pixel++, channel += 4) {
    luma[pixel] = Math.round((rgba[channel] * 299 + rgba[channel + 1] * 587 + rgba[channel + 2] * 114) / 1000);
  }
  return luma;
}

function showResult(result) {
  currentResult = result.type === 'qr' ? new TextDecoder().decode(result.data) : result.data;
  elements.resultType.textContent = result.type.toUpperCase();
  elements.resultData.textContent = currentResult;
  elements.scanResult.hidden = false;
  elements.scanEmpty.hidden = true;
  elements.scanStatus.textContent = 'Code found';
  // Scanned one of the hero's codes? Reveal its easter egg.
  const egg = eggFromScan(currentResult);
  elements.resultEgg.hidden = !egg;
  if (egg) {
    elements.resultEggName.textContent = egg.name;
    elements.resultEggLink.href = egg.url;
    elements.scanStatus.textContent = 'You found an easter egg';
  }
}

function scanCanvas() {
  const context = elements.canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser could not read image pixels.');
  const frame = {
    width: elements.canvas.width,
    height: elements.canvas.height,
    luma: toLuma(context.getImageData(0, 0, elements.canvas.width, elements.canvas.height)),
  };
  const result = api.scanFrame(frame);
  showResult(result);
}

function drawImage(image) {
  const scale = Math.min(1, 1280 / image.width, 720 / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  elements.canvas.width = width;
  elements.canvas.height = height;
  elements.canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0, width, height);
}

async function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    elements.scanStatus.textContent = 'Choose a supported image file.';
    return;
  }
  stopCamera();
  elements.scanStatus.textContent = 'Reading image…';
  elements.scanResult.hidden = true;
  elements.scanEmpty.hidden = true;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    drawImage(image);
    elements.canvas.hidden = false;
    scanCanvas();
  } catch (error) {
    elements.scanStatus.textContent = error.name === 'QrError' ? 'No supported code found. Try a sharper or better-lit image.' : error.message;
    elements.scanEmpty.hidden = false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    elements.scanStatus.textContent = 'Camera access is not available in this browser. Try an image instead.';
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    elements.camera.srcObject = cameraStream;
    await elements.camera.play();
    elements.camera.hidden = false;
    elements.canvas.hidden = true;
    elements.scanEmpty.hidden = true;
    elements.scanResult.hidden = true;
    elements.cameraStart.hidden = true;
    elements.scanNow.hidden = false;
    elements.cameraStop.hidden = false;
    elements.scanStatus.textContent = 'Camera on — hold a code in view, then scan.';
  } catch (error) {
    elements.scanStatus.textContent = error.name === 'NotAllowedError'
      ? 'Camera permission was denied. You can scan an image instead.'
      : `Could not start camera: ${error.message}`;
  }
}

function stopCamera() {
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = undefined;
  elements.camera.srcObject = null;
  elements.camera.hidden = true;
  elements.cameraStart.hidden = false;
  elements.scanNow.hidden = true;
  elements.cameraStop.hidden = true;
}

function scanCamera() {
  if (!cameraStream || !elements.camera.videoWidth) return;
  drawImage(elements.camera);
  try {
    scanCanvas();
  } catch (error) {
    elements.scanResult.hidden = true;
    elements.scanEmpty.hidden = true;
    elements.scanStatus.textContent = error.name === 'QrError'
      ? 'No code yet — keep it steady and try Scan now.'
      : error.message;
  }
}

// ---------------------------------------------------------------------------
// Studio: every format, styled and verified before it can be downloaded.
// ---------------------------------------------------------------------------

const styleInputs = {
  form: $('#style-form'),
  format: $('#format'),
  payload: $('#payload'),
  hint: $('#format-hint'),
  previewType: $('#preview-type'),
  qrStyle: $('#qr-style'),
  barStyle: $('#bar-style'),
  barShape: $('#bar-shape'),
  barHeight: $('#bar-height'),
  barHeightValue: $('#bar-height-value'),
  barColour: $('#bar-colour'),
  barFade: $('#bar-fade'),
  barBackground: $('#bar-background'),
  barCaption: $('#bar-caption'),
  barNoCaption: $('#bar-no-caption'),
  preset: $('#style-preset'),
  shape: $('#style-shape'),
  eyeFrame: $('#style-eye-frame'),
  eyeBall: $('#style-eye-ball'),
  foreground: $('#style-foreground'),
  eyeColour: $('#style-eye-colour'),
  background: $('#style-background'),
  logo: $('#style-logo'),
  logoName: $('#style-logo-name'),
  logoControls: $('#style-logo-controls'),
  logoSize: $('#style-logo-size'),
  logoSizeValue: $('#style-logo-size-value'),
  logoShape: $('#style-logo-shape'),
  logoClear: $('#style-logo-clear'),
  frameText: $('#style-frame-text'),
  badge: $('#style-badge'),
  preview: $('#style-preview'),
  notes: $('#style-notes'),
  summary: $('#style-summary'),
  download: $('#style-download'),
  downloadPng: $('#style-download-png'),
  downloadCanva: $('#style-download-canva'),
  canvaHint: $('#style-canva-hint'),
  aiPanel: $('#ai-panel'),
  aiBrief: $('#ai-brief'),
  aiSurprise: $('#ai-surprise'),
  aiDesign: $('#ai-design'),
  aiStatus: $('#ai-status'),
  aiUndo: $('#ai-undo'),
  aiProvider: $('#ai-provider'),
  aiModel: $('#ai-model'),
  aiKey: $('#ai-key'),
  aiBase: $('#ai-base'),
  aiRemember: $('#ai-remember'),
  aiHosted: $('#ai-hosted'),
  aiSignin: $('#ai-signin'),
  aiSigninGithub: $('#ai-signin-github'),
  aiSigninGoogle: $('#ai-signin-google'),
  aiAccount: $('#ai-account'),
  aiUser: $('#ai-user'),
  aiSignout: $('#ai-signout'),
  aiQuota: $('#ai-quota'),
  aiQuotaText: $('#ai-quota-text'),
  aiProgress: $('#ai-progress'),
};

const MAX_LOGO_FILE = 150_000;
const PRESET_COLOURS = {
  classic: ['#000000', '#000000', '#ffffff'],
  corporate: ['#0b2545', '#8d6a00', '#ffffff'],
  'minimal-dots': ['#111111', '#111111', '#ffffff'],
  liquid: ['#3a0ca3', '#7209b7', '#ffffff'],
  bars: ['#1b4332', '#2d6a4f', '#f8fff4'],
  'monochrome-print': ['#000000', '#000000', '#ffffff'],
};
const FORMATS = {
  qr: { name: 'QR CODE', example: 'https://example.com/jane-doe?ref=card', maxLength: 213, hint: 'A link or any text, up to 213 bytes. Under 58 bytes leaves room for a logo; shorter is sturdier.' },
  code128: { name: 'CODE 128', example: 'TICKET-42', maxLength: 40, hint: 'Letters, digits, punctuation and spaces (printable ASCII). Short is easier to scan.' },
  code39: { name: 'CODE 39', example: 'SYMBOLOGY-39', maxLength: 30, hint: 'Uppercase letters, digits, spaces and - . $ / + %.' },
  ean13: { name: 'EAN-13', example: '400638133393', maxLength: 13, hint: 'Enter 12 digits to have the check digit added, or all 13 to check it.' },
};
// What was typed for each format, so switching back and forth keeps it.
const contents = Object.fromEntries(Object.entries(FORMATS).map(([format, { example }]) => [format, example]));
let currentFormat = 'qr';
// FADE TO follows BARS until it is set to something else, so a solid colour stays solid.
let fadeTouched = false;
let styleLogo = null;
let styleSvg = '';
let styleParts = null;
/** Width of the PNG downloads, in pixels: about 1500 dpi on a 4 cm business-card code. */
const PNG_WIDTH = 2400;
let styleTimer;
// An AI design is kept whole, including what the controls cannot show (gradients, eye frame
// colours, module scale); a control the visitor changes afterwards overrides its part of it.
let aiDesign = null;
const touched = new Set();

function readStyle() {
  const manual = readManualStyle();
  if (!aiDesign || aiDesign.format !== 'qr') return manual;
  const style = structuredClone(aiDesign.style);
  style.colors ??= {};
  const changed = (input) => touched.has(input);
  if (changed(styleInputs.shape)) style.modules = { ...style.modules, shape: manual.modules?.shape };
  if (changed(styleInputs.eyeFrame)) style.eyes = { ...style.eyes, frame: manual.eyes?.frame };
  if (changed(styleInputs.eyeBall)) style.eyes = { ...style.eyes, ball: manual.eyes?.ball };
  if (changed(styleInputs.foreground)) {
    style.colors.foreground = manual.colors.foreground;
    delete style.colors.eyeFrame;
    if (style.frame) style.frame.color = manual.colors.foreground;
  }
  if (changed(styleInputs.eyeColour)) style.colors.eyeBall = manual.colors.eyeBall;
  if (changed(styleInputs.background)) {
    style.colors.background = manual.colors.background;
    if (style.frame) style.frame.textColor = manual.colors.background;
  }
  if (changed(styleInputs.frameText)) {
    if (manual.frame) style.frame = { ...style.frame, text: manual.frame.text, color: style.frame?.color ?? manual.frame.color, textColor: style.frame?.textColor ?? manual.frame.textColor };
    else delete style.frame;
  }
  // The visitor's own logo image always wins; the AI chose only where and how big.
  if (styleLogo) {
    style.logo = { ...(style.logo ?? {}), ...styleLogo };
    if (styleLogo.svg != null) delete style.logo.href;
    else delete style.logo.svg;
    if (changed(styleInputs.logoSize) || style.logo.size == null) style.logo.size = manual.logo.size;
    if (changed(styleInputs.logoShape) || style.logo.shape == null) style.logo.shape = manual.logo.shape;
  } else {
    delete style.logo;
  }
  style.title = manual.title;
  return style;
}

function readManualStyle() {
  const style = {
    preset: styleInputs.preset.value,
    colors: { foreground: styleInputs.foreground.value, eyeBall: styleInputs.eyeColour.value, background: styleInputs.background.value },
    title: `QR code for ${styleInputs.payload.value.trim()}`,
  };
  if (styleInputs.shape.value) style.modules = { shape: styleInputs.shape.value };
  const eyes = {};
  if (styleInputs.eyeFrame.value) eyes.frame = styleInputs.eyeFrame.value;
  if (styleInputs.eyeBall.value) eyes.ball = styleInputs.eyeBall.value;
  if (Object.keys(eyes).length) style.eyes = eyes;
  if (styleLogo) style.logo = { ...styleLogo, size: Number(styleInputs.logoSize.value) / 100, shape: styleInputs.logoShape.value };
  const cta = styleInputs.frameText.value.trim();
  if (cta) style.frame = { text: cta.toUpperCase(), color: styleInputs.foreground.value, textColor: styleInputs.background.value };
  return style;
}

function readBarStyle() {
  const manual = readManualBarStyle();
  if (!aiDesign || aiDesign.format !== currentFormat) return manual;
  const style = structuredClone(aiDesign.style);
  style.colors ??= {};
  const changed = (input) => touched.has(input);
  if (changed(styleInputs.barShape)) style.bars = manual.bars;
  if (changed(styleInputs.barHeight)) style.height = manual.height;
  if (changed(styleInputs.barColour) || changed(styleInputs.barFade)) style.colors.bars = manual.colors.bars;
  if (changed(styleInputs.barBackground)) style.colors.background = manual.colors.background;
  if (changed(styleInputs.barCaption) || changed(styleInputs.barNoCaption)) style.caption = manual.caption;
  style.title = manual.title;
  return style;
}

function readManualBarStyle() {
  const [from, to] = [styleInputs.barColour.value, styleInputs.barFade.value];
  const caption = styleInputs.barNoCaption.checked ? false : styleInputs.barCaption.value.trim() || null;
  return {
    bars: styleInputs.barShape.value,
    height: Number(styleInputs.barHeight.value),
    colors: { bars: from === to ? from : { type: 'linear', stops: [from, to] }, background: styleInputs.barBackground.value },
    caption,
    title: `${FORMATS[currentFormat].name} barcode for ${styleInputs.payload.value.trim()}`,
  };
}

function note(text, isError) {
  const item = document.createElement('li');
  item.textContent = text;
  if (isError) item.className = 'is-error';
  return item;
}

function renderStyled() {
  if (!api) return;
  const data = styleInputs.payload.value.trim();
  const isQr = currentFormat === 'qr';
  const { svg, parts = null, report } = isQr ? styledQr(api, data, readStyle()) : styledBarcode(api, currentFormat, data, readBarStyle());
  styleSvg = svg ?? '';
  styleParts = parts;
  styleInputs.notes.replaceChildren(...report.errors.map((text) => note(text, true)), ...report.warnings.map((text) => note(text, false)));
  styleInputs.badge.classList.toggle('is-ok', report.ok);
  styleInputs.badge.classList.toggle('is-bad', !report.ok);
  if (report.ok) {
    styleInputs.preview.innerHTML = svg;
    styleInputs.badge.textContent = `✓ SCANS · SCORE ${report.score}`;
    styleInputs.summary.textContent = isQr
      ? `LEVEL ${report.level} · VERSION ${report.version} · PRINT ≥ ${report.print.minWidthMm} MM`
      : `${report.width} MODULES · PRINT ≥ ${report.print.minWidthMm} MM WIDE`;
  } else {
    styleInputs.preview.replaceChildren();
    styleInputs.badge.textContent = '✕ WILL NOT SCAN';
    styleInputs.summary.textContent = 'Fix the notes above to download';
  }
  styleInputs.download.disabled = styleInputs.downloadPng.disabled = styleInputs.downloadCanva.disabled = !report.ok;
  const kit = isQr && Boolean(styleLogo);
  styleInputs.downloadCanva.hidden = styleInputs.canvaHint.hidden = !kit;
}

function setFormat(format) {
  if (aiDesign && aiDesign.format !== format) clearAiDesign('');
  contents[currentFormat] = styleInputs.payload.value;
  currentFormat = format;
  const { name, maxLength, hint } = FORMATS[format];
  styleInputs.payload.maxLength = maxLength;
  styleInputs.payload.value = contents[format];
  styleInputs.hint.textContent = hint;
  styleInputs.previewType.textContent = name;
  styleInputs.qrStyle.hidden = format !== 'qr';
  styleInputs.barStyle.hidden = format === 'qr';
}

function scheduleStyled() {
  clearTimeout(styleTimer);
  styleInputs.badge.classList.remove('is-ok', 'is-bad');
  styleInputs.badge.textContent = 'CHECKING…';
  styleTimer = setTimeout(renderStyled, 150);
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function loadLogo(file) {
  if (!file) return;
  if (file.type === 'image/svg+xml' && file.size > MAX_LOGO_FILE) {
    styleInputs.logoName.textContent = `That SVG is over ${MAX_LOGO_FILE / 1000} kB. Export it smaller, or use a PNG and we'll compress it.`;
    return;
  }
  styleInputs.logoName.textContent = `Preparing ${file.name}…`;
  const squeezed = await compressImage(file, { limit: MAX_LOGO_FILE });
  styleLogo = squeezed.type === 'image/svg+xml'
    ? { svg: await squeezed.blob.text() }
    : { href: await readAsDataUrl(squeezed.blob) };
  styleInputs.logoName.textContent = squeezed.steps.length === 0
    ? file.name
    : `${file.name} → ${formatBytes(squeezed.bytes)} (was ${formatBytes(squeezed.originalBytes)})${squeezed.fits ? '' : ' — still over the limit'}`;
  styleInputs.logoControls.hidden = false;
  styleInputs.logoClear.hidden = false;
  scheduleStyled();
}

function clearLogo() {
  styleLogo = null;
  styleInputs.logo.value = '';
  styleInputs.logoName.textContent = 'Add a logo (SVG, PNG, JPEG)';
  styleInputs.logoControls.hidden = true;
  styleInputs.logoClear.hidden = true;
  scheduleStyled();
}

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function loadImage(src) {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}

/** A canvas PNG_WIDTH wide with the same shape as the drawing (`width` x `height` in viewBox units). */
function sheet(width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width: PNG_WIDTH, height: Math.round((PNG_WIDTH * height) / width) });
  return { canvas, context: canvas.getContext('2d'), scale: PNG_WIDTH / width };
}

const toPng = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

async function svgToPng(markup) {
  const [, width, height] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(markup).map(Number);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = await loadImage(url);
    const { canvas, context } = sheet(width, height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return toPng(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The logo alone on a transparent sheet the size of the code, placed and clipped as the SVG does. */
async function logoSheet({ width, height, logo }) {
  const image = await loadImage(logo.href);
  const { canvas, context, scale } = sheet(width, height);
  const [x, y, size] = [logo.x * scale, logo.y * scale, logo.size * scale];
  if (logo.shape === 'circle') {
    context.beginPath();
    context.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    context.clip();
  }
  // preserveAspectRatio="xMidYMid meet": fit inside the box, centred.
  const natural = [image.naturalWidth || size, image.naturalHeight || size];
  const fit = size / Math.max(...natural);
  const [w, h] = [natural[0] * fit, natural[1] * fit];
  context.drawImage(image, x + (size - w) / 2, y + (size - h) / 2, w, h);
  return toPng(canvas);
}

function downloadStyled() {
  if (!styleSvg) return;
  saveFile(new Blob([styleSvg], { type: 'image/svg+xml;charset=utf-8' }), `symbology-${currentFormat}.svg`);
}

async function downloadStyledPng() {
  if (!styleSvg) return;
  saveFile(await svgToPng(styleSvg), `symbology-${currentFormat}.png`);
}

async function downloadCanvaKit() {
  if (!styleParts?.logo) return;
  const parts = styleParts;
  const logo = await logoSheet(parts);
  saveFile(new Blob([parts.svg], { type: 'image/svg+xml;charset=utf-8' }), 'symbology-qr-canva.svg');
  // A beat between the two, so browsers treat them as two downloads rather than a burst.
  setTimeout(() => saveFile(logo, 'symbology-qr-logo.png'), 300);
}

const reportDownloadError = (error) => {
  styleInputs.summary.textContent = `Could not make that download: ${error.message}`;
};

// ---------------------------------------------------------------------------
// Describe it: a language model proposes the style; the page draws and verifies it like any other.
// The visitor's own key (or a proxy at the base URL) is used, straight from this page.
// ---------------------------------------------------------------------------

const AI_SETTINGS_KEY = 'symbology-ai';
const AI_DEFAULT_MODELS = { anthropic: 'claude-opus-5-5', openai: '', 'openai-compatible': '' };
const AI_INPUTS = new Set(['ai-brief', 'ai-provider', 'ai-model', 'ai-key', 'ai-base', 'ai-remember', 'ai-mode']);
/** The hosted AI service (worker/), or '' when this deploy has none: then only own keys work. */
const AI_SERVICE = (() => {
  const value = document.querySelector('meta[name="symbology-ai-service"]')?.content.trim() ?? '';
  // https, or a Worker running locally under `wrangler dev`.
  return /^(https:\/\/[^\s"]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)\/?$/.test(value) ? value.replace(/\/+$/, '') : '';
})();
const AI_SESSION_KEY = 'symbology-ai-session';
const AI_MODE_KEY = 'symbology-ai-mode';
let aiSession = localStorage.getItem(AI_SESSION_KEY) ?? '';
let aiQuota = null;
let aiProgressTimer = null;
const SURPRISES = {
  qr: [
    'Elegant navy and gold for a law firm business card',
    'A playful candy-shop look in raspberry and mint',
    'Calm forest greens for a hiking club, with leaf-shaped eyes',
    'Bold monochrome for a print magazine, crisp and editorial',
    'Warm terracotta and sand for a ceramics studio',
    'A neon arcade feel on pale paper, dots and round eyes',
    'Deep ocean blues for a surf school, flowing and liquid',
    'Soft lavender and plum for a wedding invitation',
  ],
  bar: [
    'A festival wristband in sunset purple fading to orange',
    'A no-nonsense warehouse label: classic, crisp and black',
    'A bakery price tag in warm brown with rounded bars',
    'A concert ticket with a skyline of bars in midnight blue',
    'A library card in bottle green with a gentle wave',
    'A boutique gift tag in deep plum with pill-shaped bars',
  ],
};
let aiAbort = null;

function loadAiSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_SETTINGS_KEY) ?? 'null');
    if (!saved) return;
    styleInputs.aiProvider.value = saved.provider ?? 'anthropic';
    styleInputs.aiModel.value = saved.model ?? AI_DEFAULT_MODELS[styleInputs.aiProvider.value];
    styleInputs.aiKey.value = saved.key ?? '';
    styleInputs.aiBase.value = saved.baseUrl ?? '';
    styleInputs.aiRemember.checked = true;
  } catch {
    localStorage.removeItem(AI_SETTINGS_KEY);
  }
}

function saveAiSettings() {
  if (!styleInputs.aiRemember.checked) {
    localStorage.removeItem(AI_SETTINGS_KEY);
    return;
  }
  localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({
    provider: styleInputs.aiProvider.value,
    model: styleInputs.aiModel.value.trim(),
    key: styleInputs.aiKey.value.trim(),
    baseUrl: styleInputs.aiBase.value.trim(),
  }));
}

function aiStatus(text, isError = false) {
  styleInputs.aiStatus.textContent = text;
  styleInputs.aiStatus.classList.toggle('is-error', isError);
}

const firstStop = (paint) => (typeof paint === 'string' ? paint : paint?.stops?.[0]);
const asHex = (value) => (/^#[0-9a-f]{6}$/i.test(value ?? '') ? value.toLowerCase() : /^#[0-9a-f]{3}$/i.test(value ?? '') ? `#${[...value.slice(1)].map((c) => c + c).join('')}`.toLowerCase() : null);
const setColour = (input, paint) => {
  const value = asHex(firstStop(paint));
  if (value) input.value = value;
};
const setSelect = (select, value) => {
  select.value = [...select.options].some((option) => option.value === value) ? value : '';
};

/** Show an AI design in the controls, as far as they can show it. */
function showDesign(format, style) {
  if (format === 'qr') {
    // No preset in the design means none: classic is the empty preset.
    styleInputs.preset.value = style.preset ?? 'classic';
    setSelect(styleInputs.shape, style.modules?.shape ?? '');
    setSelect(styleInputs.eyeFrame, style.eyes?.frame ?? '');
    setSelect(styleInputs.eyeBall, style.eyes?.ball ?? '');
    setColour(styleInputs.foreground, style.colors?.foreground);
    setColour(styleInputs.eyeColour, style.colors?.eyeBall ?? style.colors?.eyeFrame ?? style.colors?.foreground);
    setColour(styleInputs.background, style.colors?.background);
    styleInputs.frameText.value = style.frame?.text ?? '';
    if (style.logo?.size != null) {
      styleInputs.logoSize.value = String(Math.round(style.logo.size * 100));
      styleInputs.logoSizeValue.textContent = `${styleInputs.logoSize.value}%`;
    }
    if (style.logo?.shape) styleInputs.logoShape.value = style.logo.shape;
  } else {
    if (style.bars) styleInputs.barShape.value = style.bars;
    if (style.height != null) {
      styleInputs.barHeight.value = String(style.height);
      styleInputs.barHeightValue.textContent = styleInputs.barHeight.value;
    }
    const bars = style.colors?.bars;
    setColour(styleInputs.barColour, bars);
    const last = typeof bars === 'string' ? bars : bars?.stops?.at(-1);
    if (asHex(last)) styleInputs.barFade.value = asHex(last);
    fadeTouched = styleInputs.barFade.value !== styleInputs.barColour.value;
    setColour(styleInputs.barBackground, style.colors?.background);
    styleInputs.barNoCaption.checked = style.caption === false;
    styleInputs.barCaption.disabled = style.caption === false;
    styleInputs.barCaption.value = typeof style.caption === 'string' ? style.caption : '';
  }
}

function clearAiDesign(message = 'AI design removed.') {
  aiDesign = null;
  touched.clear();
  styleInputs.aiUndo.hidden = true;
  aiStatus(message);
}

/** Restore the controls as they were before the AI design. */
function undoAiDesign() {
  const before = aiDesign?.before;
  clearAiDesign();
  if (before) for (const [input, value, checked] of before) {
    input.value = value;
    if (checked != null) input.checked = checked;
  }
  styleInputs.barCaption.disabled = styleInputs.barNoCaption.checked;
  styleInputs.logoSizeValue.textContent = `${styleInputs.logoSize.value}%`;
  styleInputs.barHeightValue.textContent = styleInputs.barHeight.value;
  scheduleStyled();
}

function snapshotControls() {
  const inputs = [...styleInputs.qrStyle.querySelectorAll('select, input:not([type="file"])'), ...styleInputs.barStyle.querySelectorAll('select, input')];
  return inputs.map((input) => [input, input.value, input.type === 'checkbox' ? input.checked : null]);
}

const hostedMode = () => Boolean(AI_SERVICE) && document.querySelector('input[name="ai-mode"]:checked')?.value === 'hosted';

/** Show which AI route is in use: the hosted service (signed in or not) or the visitor's own key. */
function showAiMode() {
  styleInputs.aiHosted.hidden = !AI_SERVICE;
  const hosted = hostedMode();
  styleInputs.aiSettings.hidden = hosted;
  styleInputs.aiSignin.hidden = !hosted || Boolean(aiSession);
  styleInputs.aiAccount.hidden = !hosted || !aiSession;
  styleInputs.aiDesign.disabled = hosted && !aiSession;
}

function readSessionName(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
    return String(payload.name ?? '');
  } catch {
    return '';
  }
}

function untilReset(resetsAt) {
  const minutes = Math.max(1, Math.round((Date.parse(resetsAt) - Date.now()) / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

/** The daily allowance as three pips and a sentence. */
function showQuota(quota) {
  aiQuota = quota;
  const pips = styleInputs.aiQuota.querySelectorAll('.ai-quota-pip');
  pips.forEach((pip, index) => pip.classList.toggle('is-left', index < quota.left));
  styleInputs.aiQuota.classList.toggle('is-empty', quota.left === 0);
  styleInputs.aiQuota.setAttribute('aria-valuenow', String(quota.left));
  styleInputs.aiQuota.setAttribute('aria-valuetext', `${quota.left} of ${quota.limit} designs left today`);
  styleInputs.aiQuotaText.textContent = quota.left === 0
    ? `You've used today's ${quota.limit} designs. More in ${untilReset(quota.resetsAt)}.`
    : `${quota.left} of ${quota.limit} designs left today · resets in ${untilReset(quota.resetsAt)}`;
  styleInputs.aiDesign.disabled = hostedMode() && quota.left === 0;
}

function signOut(message = '') {
  aiSession = '';
  aiQuota = null;
  localStorage.removeItem(AI_SESSION_KEY);
  showAiMode();
  if (message) aiStatus(message, true);
}

async function refreshAccount() {
  if (!AI_SERVICE || !aiSession) return;
  styleInputs.aiUser.textContent = readSessionName(aiSession) || 'you';
  try {
    const response = await fetch(`${AI_SERVICE}/me`, { headers: { authorization: `Bearer ${aiSession}` } });
    if (response.status === 401) return signOut('Your sign-in has expired; sign in again.');
    const body = await response.json();
    if (body.user?.name) styleInputs.aiUser.textContent = body.user.name;
    if (body.quota) showQuota(body.quota);
  } catch {
    styleInputs.aiQuotaText.textContent = 'Could not reach the AI service just now.';
  }
}

/** Coming back from sign-in: the session (or what went wrong) is in the fragment. */
function takeSignInResult() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const session = fragment.get('ai-session');
  const error = fragment.get('ai-error');
  if (!session && !error) return;
  history.replaceState(null, '', location.pathname + location.search);
  styleInputs.aiPanel.open = true;
  if (session) {
    aiSession = session;
    localStorage.setItem(AI_SESSION_KEY, session);
    localStorage.setItem(AI_MODE_KEY, 'hosted');
  }
  if (error) aiStatus(error, true);
  requestAnimationFrame(() => $('#make').scrollIntoView());
}

/** A progress bar for a wait of unknown length: it eases toward the end and fills when done. */
function startProgress() {
  const started = Date.now();
  styleInputs.aiProgress.hidden = false;
  const bar = styleInputs.aiProgress.firstElementChild;
  const tick = () => {
    const seconds = (Date.now() - started) / 1000;
    const percent = Math.round(95 * (1 - Math.exp(-seconds / 25)));
    bar.style.width = `${percent}%`;
    styleInputs.aiProgress.setAttribute('aria-valuenow', String(percent));
    aiStatus(`Designing… ${Math.round(seconds)} s. The model proposes, then each design is drawn and checked.`);
  };
  tick();
  aiProgressTimer = setInterval(tick, 250);
}

function stopProgress() {
  clearInterval(aiProgressTimer);
  aiProgressTimer = null;
  const bar = styleInputs.aiProgress.firstElementChild;
  bar.style.width = '100%';
  styleInputs.aiProgress.setAttribute('aria-valuenow', '100');
  setTimeout(() => {
    if (aiProgressTimer) return;
    styleInputs.aiProgress.hidden = true;
    bar.style.width = '0';
  }, 500);
}

/** One design from the hosted service: { style, score, attempts }. */
async function designHosted(format, data, brief, signal) {
  const logo = format === 'qr' && styleLogo ? { size: Number(styleInputs.logoSize.value) / 100, shape: styleInputs.logoShape.value } : undefined;
  const response = await fetch(`${AI_SERVICE}/design`, {
    method: 'POST',
    headers: { authorization: `Bearer ${aiSession}`, 'content-type': 'application/json' },
    body: JSON.stringify({ format, data, prompt: brief, logo }),
    signal,
  });
  const body = await response.json().catch(() => ({}));
  if (body.quota) showQuota(body.quota);
  if (response.status === 401) {
    signOut();
    throw new Error('your sign-in has expired; sign in again');
  }
  if (!response.ok) throw Object.assign(new Error(body.error ?? `the AI service answered ${response.status}`), { plain: true });
  return { style: body.style, score: body.score, attempts: body.attempts ?? 1 };
}

/** One design with the visitor's own key, straight from this page. */
async function designOwn(format, data, brief, signal) {
  const { createDesigner } = await import('./assets/ai.js?v=__BUILD__');
  const provider = styleInputs.aiProvider.value;
  const apiKey = styleInputs.aiKey.value.trim();
  const baseUrl = styleInputs.aiBase.value.trim();
  const designer = createDesigner({
    provider,
    model: styleInputs.aiModel.value.trim(),
    apiKey: apiKey || undefined,
    baseUrl: baseUrl || undefined,
    browser: provider === 'anthropic',
    qr: api,
    maxTokens: 16000,
    timeoutMs: 180_000,
  });
  const logo = format === 'qr' && styleLogo ? { ...styleLogo } : undefined;
  const { style, report, attempts } = await designer.generate({ format, data, prompt: brief, logo, signal });
  return { style, score: report.score, attempts: attempts.length };
}

async function designWithAi() {
  if (aiAbort) {
    aiAbort.abort();
    return;
  }
  const brief = styleInputs.aiBrief.value.trim();
  const data = styleInputs.payload.value.trim();
  const hosted = hostedMode();
  if (!api) return aiStatus('The engine is still loading; try again in a moment.', true);
  if (!brief) return aiStatus('Describe the look you want first, or press Surprise me.', true);
  if (!data) return aiStatus('Add your content first: the design is checked against it.', true);
  if (hosted) {
    if (!aiSession) return aiStatus('Sign in with GitHub or Google to use Symbology AI.', true);
    if (aiQuota?.left === 0) return aiStatus(`You've used today's designs. More in ${untilReset(aiQuota.resetsAt)}, or switch to My own key.`, true);
  } else {
    if (!styleInputs.aiModel.value.trim()) {
      styleInputs.aiSettings.open = true;
      return aiStatus('Enter a model ID under Model and key.', true);
    }
    if (!styleInputs.aiKey.value.trim() && !styleInputs.aiBase.value.trim()) {
      styleInputs.aiSettings.open = true;
      return aiStatus('Enter your API key under Model and key (or a proxy base URL).', true);
    }
    saveAiSettings();
  }
  const format = currentFormat;
  aiAbort = new AbortController();
  styleInputs.aiDesign.disabled = false;
  styleInputs.aiDesign.innerHTML = 'Stop <span aria-hidden="true">■</span>';
  startProgress();
  try {
    const { style, score, attempts } = await (hosted ? designHosted : designOwn)(format, data, brief, aiAbort.signal);
    if (format !== currentFormat) return aiStatus('The format changed while designing, so the design was not applied.');
    const before = aiDesign?.before ?? snapshotControls();
    aiDesign = { format, style, before };
    touched.clear();
    showDesign(format, style);
    styleInputs.aiUndo.hidden = false;
    const tries = attempts === 1 ? '' : ` after ${attempts} tries`;
    aiStatus(`Designed${tries} and verified (score ${score}). Change any control to adjust it.`);
    renderStyled();
  } catch (error) {
    if (error?.name === 'AbortError' || aiAbort?.signal.aborted) {
      aiStatus('Stopped.');
    } else if (error?.name === 'DesignError' && error.attempts?.length) {
      const last = error.attempts.at(-1);
      const why = last.errors?.[0] ?? last.error ?? error.message;
      aiStatus(`No scannable design after ${error.attempts.length} tries. Last problem: ${why}`, true);
    } else if (error?.plain) {
      aiStatus(error.message, true);
    } else {
      aiStatus(`Could not design it: ${error?.message ?? error}`, true);
    }
  } finally {
    aiAbort = null;
    stopProgress();
    styleInputs.aiDesign.innerHTML = 'Design it <span aria-hidden="true">↗</span>';
    showAiMode();
    if (aiQuota) showQuota(aiQuota);
  }
}

function surprise() {
  const list = currentFormat === 'qr' ? SURPRISES.qr : SURPRISES.bar;
  const options = list.filter((brief) => brief !== styleInputs.aiBrief.value);
  styleInputs.aiBrief.value = options[Math.floor(Math.random() * options.length)];
  styleInputs.aiBrief.focus();
}

styleInputs.aiSettings = $('#ai-settings');
styleInputs.aiDesign.addEventListener('click', designWithAi);
styleInputs.aiSurprise.addEventListener('click', surprise);
styleInputs.aiUndo.addEventListener('click', undoAiDesign);
styleInputs.aiProvider.addEventListener('change', () => {
  styleInputs.aiModel.value = AI_DEFAULT_MODELS[styleInputs.aiProvider.value];
  styleInputs.aiModel.placeholder = styleInputs.aiProvider.value === 'anthropic' ? '' : 'Your provider\'s model ID';
});
styleInputs.aiRemember.addEventListener('change', saveAiSettings);
loadAiSettings();
if (AI_SERVICE) {
  styleInputs.aiSigninGithub.href = `${AI_SERVICE}/auth/github/start`;
  styleInputs.aiSigninGoogle.href = `${AI_SERVICE}/auth/google/start`;
  const mode = localStorage.getItem(AI_MODE_KEY) === 'own' ? 'own' : 'hosted';
  document.querySelector(`input[name="ai-mode"][value="${mode}"]`).checked = true;
}
for (const radio of document.querySelectorAll('input[name="ai-mode"]')) {
  radio.addEventListener('change', () => {
    localStorage.setItem(AI_MODE_KEY, radio.value);
    aiStatus('');
    showAiMode();
    if (aiQuota) showQuota(aiQuota);
  });
}
styleInputs.aiSignout.addEventListener('click', () => signOut());
takeSignInResult();
showAiMode();
refreshAccount();
// Sign-in normally returns with a full page load; a same-page return only changes the fragment.
window.addEventListener('hashchange', () => {
  takeSignInResult();
  showAiMode();
  refreshAccount();
});

styleInputs.form.addEventListener('input', (event) => {
  if (event.target === styleInputs.logo) return;
  // The AI panel's own fields change nothing in the drawing.
  if (AI_INPUTS.has(event.target.id) || event.target.name === 'ai-mode') return;
  if (aiDesign) {
    if (event.target === styleInputs.preset) clearAiDesign('A preset starts over, so the AI design was set aside.');
    else if (event.target !== styleInputs.payload && event.target !== styleInputs.format) touched.add(event.target);
  }
  if (event.target === styleInputs.format) setFormat(styleInputs.format.value);
  if (event.target === styleInputs.barHeight) styleInputs.barHeightValue.textContent = styleInputs.barHeight.value;
  if (event.target === styleInputs.barColour && !fadeTouched) styleInputs.barFade.value = styleInputs.barColour.value;
  if (event.target === styleInputs.barFade) fadeTouched = styleInputs.barFade.value !== styleInputs.barColour.value;
  if (event.target === styleInputs.barNoCaption) styleInputs.barCaption.disabled = styleInputs.barNoCaption.checked;
  if (event.target === styleInputs.logoSize) styleInputs.logoSizeValue.textContent = `${styleInputs.logoSize.value}%`;
  if (event.target === styleInputs.preset) {
    [styleInputs.foreground.value, styleInputs.eyeColour.value, styleInputs.background.value] = PRESET_COLOURS[styleInputs.preset.value];
  }
  scheduleStyled();
});
styleInputs.form.addEventListener('submit', (event) => event.preventDefault());
styleInputs.logo.addEventListener('change', (event) => loadLogo(event.target.files[0]).catch((error) => {
  styleInputs.logoName.textContent = `Could not read that file: ${error.message}`;
}));
styleInputs.logoClear.addEventListener('click', clearLogo);
styleInputs.download.addEventListener('click', downloadStyled);
styleInputs.downloadPng.addEventListener('click', () => downloadStyledPng().catch(reportDownloadError));
styleInputs.downloadCanva.addEventListener('click', () => downloadCanvaKit().catch(reportDownloadError));

// ---------------------------------------------------------------------------
// Theme: dark mode follows the system until the visitor picks one, then remembers it.
// ---------------------------------------------------------------------------

const themeToggle = $('#theme-toggle');
const systemDark = matchMedia('(prefers-color-scheme: dark)');

function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function setTheme(theme, remember) {
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
  themeToggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  if (remember) localStorage.setItem('symbology-theme', theme);
}

themeToggle.addEventListener('click', () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark', true));
systemDark.addEventListener('change', (event) => {
  if (!localStorage.getItem('symbology-theme')) setTheme(event.matches ? 'dark' : 'light', false);
});
setTheme(currentTheme(), false);

async function initialize() {
  try {
    const wasmUrl = new URL('./assets/symbology.wasm?v=__BUILD__', import.meta.url);
    api = await loadQr(wasmUrl);
    // The hero cards are the easter eggs: a fresh random pair on every load.
    const qrEgg = heroQrEgg(api, $('#hero-qr'));
    heroBarcodeEgg(api, $('#hero-bar'), qrEgg);
    renderStyled();
  } catch (error) {
    styleInputs.preview.textContent = 'The demo engine could not load. Refresh the page or check the project build.';
    styleInputs.summary.textContent = 'Engine unavailable';
    elements.scanStatus.textContent = `Could not load WebAssembly: ${error.message}`;
  }
}

elements.imageFile.addEventListener('change', (event) => loadImageFile(event.target.files[0]));
elements.cameraStart.addEventListener('click', startCamera);
elements.cameraStop.addEventListener('click', stopCamera);
elements.copyResult.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(currentResult);
    elements.copyResult.textContent = 'Copied!';
    setTimeout(() => { elements.copyResult.textContent = 'Copy result □'; }, 1400);
  } catch {
    elements.scanStatus.textContent = 'Could not copy automatically. Select and copy the result text.';
  }
});
elements.scanNow.addEventListener('click', scanCamera);
window.addEventListener('pagehide', stopCamera);
// Browsers restore form fields on reload; start from QR so the page and its state agree.
styleInputs.format.value = 'qr';
initialize();
