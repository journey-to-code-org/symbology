// Shrink an image until it fits a byte limit, instead of refusing it. The steps, cheapest first:
// keep the file if it already fits; re-encode as PNG, halving the dimensions until it fits; then
// JPEG with falling quality at each size. The result is the first attempt that fits, or the
// smallest there is if nothing fits (the caller says so). Works on any browser canvas; no dependencies.

export const DEFAULT_LIMIT = 150_000;
const QUALITIES = [0.92, 0.82, 0.7, 0.55, 0.4];
const MIN_SIDE = 64;

/** Decode a File/Blob into an ImageBitmap-like source with width and height. */
export async function decodeImage(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Paint `source` at `width` x `height` on a canvas and encode it; resolves to a Blob or null. */
export function encode(source, width, height, type, quality) {
  const canvas = typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(width, height)
    : Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  if (type === 'image/jpeg') {
    // JPEG has no transparency: paper behind it, so transparent PNGs don't turn black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(source, 0, 0, width, height);
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Compress `file` to at most `limit` bytes if it's bigger. Returns
 * `{ blob, type, width, height, originalBytes, bytes, fits, steps }`. `type` is the file's own type
 * when it fits as-is, otherwise `image/png` (shrunk until it fits, keeping transparency) or, if no
 * PNG down to MIN_SIDE fits, `image/jpeg`. Never WebP: Canva refuses SVGs with WebP inside.
 */
export async function compressImage(file, { limit = DEFAULT_LIMIT, maxSide = 1200 } = {}) {
  if (!file?.type?.startsWith('image/')) throw new TypeError('compressImage: not an image');
  const originalBytes = file.size;
  // WebP is re-encoded even when small enough: Canva refuses an SVG with a WebP image inside.
  if (originalBytes <= limit && file.type !== 'image/svg+xml' && file.type !== 'image/webp') {
    return { blob: file, type: file.type, width: null, height: null, originalBytes, bytes: originalBytes, fits: true, steps: [] };
  }
  if (file.type === 'image/svg+xml') {
    // SVG is text: shrinking it means trimming, which is not safe to guess at. Refuse only this.
    return { blob: file, type: file.type, width: null, height: null, originalBytes, bytes: originalBytes, fits: originalBytes <= limit, steps: [] };
  }
  const source = await decodeImage(file);
  const sourceWidth = source.width || source.naturalWidth;
  const sourceHeight = source.height || source.naturalHeight;
  const scale0 = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const sizes = [];
  for (let scale = scale0; ; scale /= 2) {
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    sizes.push([width, height]);
    if (Math.max(width, height) / 2 < MIN_SIDE) break;
  }
  const steps = [];
  let best = null;
  const attempt = async (type, width, height, quality) => {
    const blob = await encode(source, width, height, type, quality);
    if (!blob) return false;
    steps.push({ type, width, height, quality, bytes: blob.size });
    if (!best || blob.size < best.blob.size) best = { blob, type, width, height };
    return blob.size <= limit;
  };
  // PNG first, largest that fits: lossless and transparent, which a logo on a plate wants.
  for (const [width, height] of sizes) {
    if (await attempt('image/png', width, height)) return result(best, originalBytes, true, steps);
  }
  // Then JPEG (photos, noise): falling quality, then smaller.
  for (const [width, height] of sizes) {
    for (const quality of QUALITIES) {
      if (await attempt('image/jpeg', width, height, quality)) return result(best, originalBytes, true, steps);
    }
  }
  if (!best) throw new Error('This browser could not encode the image.');
  return result(best, originalBytes, false, steps);
}

function result(best, originalBytes, fits, steps) {
  return { blob: best.blob, type: best.type, width: best.width, height: best.height, originalBytes, bytes: best.blob.size, fits, steps };
}

/** Human size: 812 B, 148 kB, 1.2 MB. */
export function formatBytes(bytes) {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 100) / 10} kB`;
  return `${Math.round(bytes / 100_000) / 10} MB`;
}
