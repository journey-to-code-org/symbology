// The hero's two cards are the easter eggs. On every page load each card gets a random egg, drawn
// by the library: 01 / MATRIX a styled QR code, 02 / LINEAR a styled barcode. Scanning either
// reveals its egg. Every drawing is decoded back before it is shown, so a card never shows a code
// that will not scan.

import { styledQr, styledBarcode } from './assets/style.js?v=__BUILD__';
import { EGGS, pickEgg } from './eggs.js?v=__BUILD__';

/** Put a random egg's styled QR code in `host`. Its payload is the egg page's address. */
export function heroQrEgg(api, host) {
  for (const egg of shuffled(EGGS)) {
    const { svg, report } = styledQr(api, egg.url, egg.style);
    if (!report.ok) continue;
    host.innerHTML = svg;
    host.dataset.egg = egg.slug;
    host.setAttribute('aria-label', `${egg.name}: a QR code. Scan it to find the easter egg.`);
    return egg;
  }
  return null;
}

/**
 * Put a random egg's styled barcode in `host`, avoiding `exclude` so the two cards differ. Its
 * payload is the egg's short code (EGG-HIVE). The library reads the drawing back first.
 */
export function heroBarcodeEgg(api, host, exclude) {
  for (const egg of [pickEgg(exclude), ...shuffled(EGGS)]) {
    const { svg, report } = styledBarcode(api, 'code128', egg.code, { height: 42, ...egg.bar });
    if (!report.ok) continue;
    host.innerHTML = svg;
    host.dataset.egg = egg.slug;
    host.setAttribute('aria-label', `${egg.name}: a barcode. Scan it to find the easter egg.`);
    return egg;
  }
  return null;
}

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
