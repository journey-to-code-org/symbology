// Shrink an image until it fits a byte limit, instead of refusing it. The steps, cheapest first:
// keep the size if it already fits; re-encode at full size with falling quality; then halve the
// dimensions and try again. The result is the smallest attempt that fits, or the smallest one
// there is if nothing fits (the caller says so). Works on any browser canvas; no dependencies.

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
 * `{ blob, type, width, height, originalBytes, bytes, fits, steps }`. `type` is `image/png` for
 * a PNG that fits as-is, otherwise `image/webp` (or `image/jpeg` if the browser can't write WebP).
 */
export async function compressImage(file, { limit = DEFAULT_LIMIT, maxSide = 1200 } = {}) {
  if (!file?.type?.startsWith('image/')) throw new TypeError('compressImage: not an image');
  const originalBytes = file.size;
  if (originalBytes <= limit && file.type !== 'image/svg+xml') {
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
  const types = await supportedTypes();
  const steps = [];
  let best = null;
  let width = Math.max(1, Math.round(sourceWidth * scale0));
  let height = Math.max(1, Math.round(sourceHeight * scale0));

  while (true) {
    for (const quality of QUALITIES) {
      const blob = await encode(source, width, height, types.target, quality);
      if (!blob) break;
      steps.push({ width, height, quality, bytes: blob.size });
      if (!best || blob.size < best.blob.size) best = { blob, width, height };
      if (blob.size <= limit) return result(best, types.target, originalBytes, true, steps);
    }
    if (Math.max(width, height) / 2 < MIN_SIDE) break;
    width = Math.max(MIN_SIDE, Math.round(width / 2));
    height = Math.max(MIN_SIDE, Math.round(height / 2));
  }
  if (!best) throw new Error('This browser could not encode the image.');
  return result(best, types.target, originalBytes, false, steps);
}

function result(best, type, originalBytes, fits, steps) {
  return { blob: best.blob, type, width: best.width, height: best.height, originalBytes, bytes: best.blob.size, fits, steps };
}

/** WebP if the browser can write it (most can), otherwise JPEG. */
export async function supportedTypes() {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  const webp = await new Promise((resolve) => probe.toBlob((blob) => resolve(blob?.type === 'image/webp'), 'image/webp'));
  return { target: webp ? 'image/webp' : 'image/jpeg' };
}

/** Human size: 812 B, 148 kB, 1.2 MB. */
export function formatBytes(bytes) {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 100) / 10} kB`;
  return `${Math.round(bytes / 100_000) / 10} MB`;
}
