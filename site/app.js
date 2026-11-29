// The ?v= placeholder becomes the commit on deploy (pages.yml), so these always match the page.
import { loadQr } from './assets/qr.js?v=__BUILD__';
import { styledQr } from './assets/style.js?v=__BUILD__';
import { compressImage, formatBytes } from './compress.js?v=__BUILD__';
import { heroQr, heroBarcode, makeEgg, pickEgg } from './art.js?v=__BUILD__';

const $ = (selector) => document.querySelector(selector);
const elements = {
  format: $('#format'),
  payload: $('#payload'),
  hint: $('#format-hint'),
  error: $('#generate-error'),
  generate: $('#generate'),
  preview: $('#preview'),
  previewType: $('#preview-type'),
  previewSize: $('#preview-size'),
  download: $('#download'),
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
  copyResult: $('#copy-result'),
};

let api;
let currentCode;
let currentSvg = '';
let cameraStream;
let currentResult = '';

const hints = {
  qr: 'QR supports up to 213 bytes. Text is encoded as UTF-8.',
  code128: 'Code 128 supports printable ASCII characters.',
  code39: 'Use uppercase letters, digits, spaces, and - . $ / + %.',
  ean13: 'Enter 12 digits to add a check digit, or 13 digits to validate it.',
};

function setFormatHint() {
  const format = elements.format.value;
  elements.hint.textContent = hints[format];
  elements.payload.maxLength = format === 'qr' ? '213' : format === 'ean13' ? '13' : '512';
  elements.payload.placeholder = format === 'ean13' ? '400638133393' : 'Type something to encode…';
  elements.error.hidden = true;
}

function makeCode() {
  if (!api) return;
  const format = elements.format.value;
  const value = elements.payload.value;
  try {
    if (format === 'qr') {
      currentCode = api.encode(value);
      currentSvg = api.svg(currentCode, { margin: 4, title: 'Generated QR code' });
      elements.previewSize.textContent = `${currentCode.size} × ${currentCode.size} MODULES`;
      elements.previewType.textContent = 'QR CODE';
    } else {
      currentCode = api.encodeBarcode(format, value);
      currentSvg = api.barcodeSvg(currentCode, { height: 72, title: `Generated ${format} barcode` });
      elements.previewSize.textContent = `${currentCode.width} MODULES · QUIET ZONE INCLUDED`;
      elements.previewType.textContent = format.toUpperCase();
    }
    elements.preview.innerHTML = currentSvg;
    elements.error.hidden = true;
    elements.download.disabled = false;
  } catch (error) {
    elements.preview.replaceChildren();
    elements.previewSize.textContent = 'Check your input and try again';
    elements.error.textContent = error.message.replace(/^(qr|barcode): /, '');
    elements.error.hidden = false;
    elements.download.disabled = true;
    currentCode = undefined;
    currentSvg = '';
  }
}

function downloadSvg() {
  if (!currentSvg) return;
  const blob = new Blob([currentSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `symbology-${elements.format.value}.svg`;
  link.click();
  URL.revokeObjectURL(url);
}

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
// Business card: styled codes with a logo, verified before they can be downloaded.
// ---------------------------------------------------------------------------

const styleInputs = {
  form: $('#style-form'),
  url: $('#style-url'),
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
let styleLogo = null;
let styleSvg = '';
let styleTimer;

function readStyle() {
  const style = {
    preset: styleInputs.preset.value,
    colors: { foreground: styleInputs.foreground.value, eyeBall: styleInputs.eyeColour.value, background: styleInputs.background.value },
    title: `QR code for ${styleInputs.url.value}`,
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

function note(text, isError) {
  const item = document.createElement('li');
  item.textContent = text;
  if (isError) item.className = 'is-error';
  return item;
}

function renderStyled() {
  if (!api) return;
  const { svg, report } = styledQr(api, styleInputs.url.value.trim(), readStyle());
  styleSvg = svg ?? '';
  styleInputs.notes.replaceChildren(...report.errors.map((text) => note(text, true)), ...report.warnings.map((text) => note(text, false)));
  styleInputs.badge.classList.toggle('is-ok', report.ok);
  styleInputs.badge.classList.toggle('is-bad', !report.ok);
  if (report.ok) {
    styleInputs.preview.innerHTML = svg;
    styleInputs.badge.textContent = `✓ SCANS · SCORE ${report.score}`;
    styleInputs.summary.textContent = `LEVEL ${report.level} · VERSION ${report.version} · PRINT ≥ ${report.print.minWidthMm} MM`;
  } else {
    styleInputs.preview.replaceChildren();
    styleInputs.badge.textContent = '✕ WILL NOT SCAN';
    styleInputs.summary.textContent = 'Fix the notes above to download';
  }
  styleInputs.download.disabled = !report.ok;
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

function downloadStyled() {
  if (!styleSvg) return;
  const url = URL.createObjectURL(new Blob([styleSvg], { type: 'image/svg+xml;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'symbology-business-card.svg';
  link.click();
  URL.revokeObjectURL(url);
}

styleInputs.form.addEventListener('input', (event) => {
  if (event.target === styleInputs.logo) return;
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

// ---------------------------------------------------------------------------
// Easter eggs: hidden in the header. Opening one draws a random egg's code, checked before it
// shows. Each code links to its own page on this site.
// ---------------------------------------------------------------------------

let eggShown;
const eggPopover = $('#egg-popover');
const eggTrigger = $('#egg-trigger');
const eggElements = { art: $('#egg-art'), name: $('#egg-name'), note: $('#egg-note'), next: $('#egg-next') };

function showEgg(egg) {
  try {
    const { svg } = makeEgg(api, egg);
    eggElements.art.innerHTML = svg;
    eggElements.art.setAttribute('aria-label', `${egg.name}: scan to open its page`);
    eggElements.name.textContent = egg.name;
    eggElements.note.textContent = egg.note;
    eggShown = egg;
    eggElements.next.disabled = false;
  } catch (error) {
    eggElements.name.textContent = 'That egg could not be drawn';
    eggElements.note.textContent = error.message;
  }
}

function openEgg() {
  showEgg(pickEgg(eggShown));
  eggPopover.hidden = false;
  eggTrigger.setAttribute('aria-expanded', 'true');
  $('#egg-close').focus();
}

function closeEgg() {
  eggPopover.hidden = true;
  eggTrigger.setAttribute('aria-expanded', 'false');
  eggTrigger.focus();
}

eggTrigger.addEventListener('click', openEgg);
$('#egg-close').addEventListener('click', closeEgg);
eggElements.next.addEventListener('click', () => showEgg(pickEgg(eggShown)));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !eggPopover.hidden) closeEgg();
});

async function initialize() {
  try {
    const wasmUrl = new URL('./assets/symbology.wasm?v=__BUILD__', import.meta.url);
    api = await loadQr(wasmUrl);
    heroQr(api, $('#hero-qr'));
    heroBarcode(api, $('#hero-bar'));
    eggTrigger.disabled = false;
    elements.preview.replaceChildren();
    elements.previewSize.textContent = 'Ready when you are';
    elements.generate.disabled = false;
    makeCode();
    renderStyled();
  } catch (error) {
    elements.preview.textContent = 'The demo engine could not load. Refresh the page or check the project build.';
    elements.previewSize.textContent = 'Engine unavailable';
    elements.generate.disabled = true;
    elements.scanStatus.textContent = `Could not load WebAssembly: ${error.message}`;
  }
}

elements.format.addEventListener('change', () => {
  setFormatHint();
  makeCode();
});
elements.generate.addEventListener('click', makeCode);
elements.download.addEventListener('click', downloadSvg);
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
setFormatHint();
elements.generate.disabled = true;
initialize();
