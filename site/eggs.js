// The easter-egg codes. Each one is a real styled code whose link opens a real page on this site
// (site/egg/<slug>/index.html), so a scan always lands somewhere. `url` is built from the slug
// and the site's base address, so a code and its page cannot drift apart. Every egg is verified
// before it is shown, like any other design.

/** Where the demo lives. Pages serves it here; eggs are relative to this. */
export const SITE_BASE = 'https://journey-to-code-org.github.io/symbology/';

/**
 * `code` is what the egg's barcode carries. A barcode holding the whole page address is too wide
 * to scan at the size of the hero card, so it holds this short code instead, and `eggFromScan`
 * turns the code (or the page address, from the QR) back into its egg.
 */
const egg = (slug, fields) => ({ slug, url: `${SITE_BASE}egg/${slug}/`, code: `EGG-${slug.toUpperCase()}`, ...fields });

export const EGGS = [
  egg('hive', {
    name: 'Ticket to the hive',
    note: 'Diamond modules in a honey-brown glow, leaf-shaped eyes on cream paper: the bees approve.',
    style: { preset: 'liquid', modules: { shape: 'diamond', scale: 0.9 }, eyes: { frame: 'leaf', ball: 'diamond' }, colors: { foreground: { type: 'radial', stops: ['#3d2b00', '#8a6a00'] }, eyeBall: '#7a5c00', background: '#fff8dc' }, frame: { text: 'BZZ · SCAN ME', color: '#1f1600', textColor: '#ffd23f' }, title: 'Easter egg: hive ticket' },
    bar: { colors: { bars: { type: 'linear', stops: ['#3d2b00', '#7a5c00'] }, background: '#fff8dc' }, ends: 'round', caption: 'BZZ' },
  }),
  egg('neon', {
    name: 'Neon night',
    note: 'Round dots and green-glow eyes on pale paper, with a dark call-to-action band.',
    style: { modules: { shape: 'dot', scale: 0.9 }, eyes: { frame: 'circle', ball: 'circle' }, colors: { foreground: '#0b0b0b', eyeFrame: '#0b0b0b', eyeBall: '#238010', background: '#f6ffef' }, frame: { text: 'AFTER HOURS', color: '#0b0b0b', textColor: '#5df12d' }, title: 'Easter egg: neon night' },
    bar: { colors: { bars: '#0b0b0b', background: '#f6ffef' }, ends: 'round', caption: 'AFTER HOURS' },
  }),
  egg('blueprint', {
    name: 'Blueprint',
    note: 'Technical-drawing blue with square modules and square eyes.',
    style: { modules: { shape: 'square' }, eyes: { frame: 'square', ball: 'square' }, colors: { foreground: '#0c3b72', eyeFrame: '#0c3b72', eyeBall: '#1d6fd1', background: '#eaf3ff' }, frame: { text: 'BUILT TO SPEC', color: '#0c3b72', textColor: '#eaf3ff' }, title: 'Easter egg: blueprint' },
    bar: { colors: { bars: '#0c3b72', background: '#eaf3ff' }, ends: 'square', caption: 'BUILT TO SPEC' },
  }),
  egg('sunset', {
    name: 'Sunset strip',
    note: 'Vertical bars with a warm linear gradient.',
    style: { modules: { shape: 'bars-vertical', scale: 0.85 }, eyes: { frame: 'rounded', ball: 'circle' }, colors: { foreground: { type: 'linear', angle: 90, stops: ['#7a1f5c', '#b5452a'] }, eyeBall: '#b5452a', background: '#fff4ec' }, frame: { text: 'GOLDEN HOUR', color: '#7a1f5c', textColor: '#fff4ec' }, title: 'Easter egg: sunset strip' },
    bar: { colors: { bars: { type: 'linear', stops: ['#7a1f5c', '#a33a28'] }, background: '#fff4ec' }, ends: 'round', caption: 'GOLDEN HOUR' },
  }),
  egg('pixel', {
    name: 'Pixel paper',
    note: 'Squircle modules and leaf eyes on warm paper.',
    style: { modules: { shape: 'squircle', scale: 0.92 }, eyes: { frame: 'leaf', ball: 'leaf' }, colors: { foreground: '#3b2f2f', eyeBall: '#a0522d', background: '#fbf6ee' }, title: 'Easter egg: pixel paper' },
    bar: { colors: { bars: '#3b2f2f', background: '#fbf6ee' }, ends: 'square', caption: 'PIXEL PAPER' },
  }),
];

/** The egg a scan reveals: its barcode code (EGG-HIVE) or its QR's page address, else null. */
export function eggFromScan(text) {
  const value = String(text ?? '').trim();
  return EGGS.find((egg) => egg.code === value.toUpperCase() || egg.url === value) ?? null;
}

/** One egg, picked at random without repeating the last one shown. */
export function pickEgg(exclude) {
  const options = EGGS.filter((egg) => egg !== exclude);
  return options[Math.floor(Math.random() * options.length)];
}
