// The easter-egg codes. Each one is a real styled code whose link opens a real page on this site
// (site/egg/<slug>/index.html), so a scan always lands somewhere. `url` is built from the slug
// and the site's base address, so a code and its page cannot drift apart. Every egg is verified
// before it is shown, like any other design.

/** Where the demo lives. Pages serves it here; eggs are relative to this. */
export const SITE_BASE = 'https://journey-to-code-org.github.io/symbology/';

const egg = (slug, fields) => ({ slug, url: `${SITE_BASE}egg/${slug}/`, ...fields });

export const EGGS = [
  egg('hive', {
    name: 'Ticket to the hive',
    note: 'Honeycomb modules, a hex-grid background: the bees approve.',
    style: { preset: 'liquid', modules: { shape: 'diamond', scale: 0.9 }, eyes: { frame: 'leaf', ball: 'diamond' }, colors: { foreground: { type: 'radial', stops: ['#3d2b00', '#8a6a00'] }, eyeBall: '#7a5c00', background: '#fff8dc' }, frame: { text: 'BZZ · SCAN ME', color: '#1f1600', textColor: '#ffd23f' }, title: 'Easter egg: hive ticket' },
  }),
  egg('neon', {
    name: 'Neon night',
    note: 'Round dots and green-glow eyes on pale paper, with a dark call-to-action band.',
    style: { modules: { shape: 'dot', scale: 0.9 }, eyes: { frame: 'circle', ball: 'circle' }, colors: { foreground: '#0b0b0b', eyeFrame: '#0b0b0b', eyeBall: '#238010', background: '#f6ffef' }, frame: { text: 'AFTER HOURS', color: '#0b0b0b', textColor: '#5df12d' }, title: 'Easter egg: neon night' },
  }),
  egg('blueprint', {
    name: 'Blueprint',
    note: 'Technical-drawing blue with square modules and square eyes.',
    style: { modules: { shape: 'square' }, eyes: { frame: 'square', ball: 'square' }, colors: { foreground: '#0c3b72', eyeFrame: '#0c3b72', eyeBall: '#1d6fd1', background: '#eaf3ff' }, frame: { text: 'BUILT TO SPEC', color: '#0c3b72', textColor: '#eaf3ff' }, title: 'Easter egg: blueprint' },
  }),
  egg('sunset', {
    name: 'Sunset strip',
    note: 'Vertical bars with a warm linear gradient.',
    style: { modules: { shape: 'bars-vertical', scale: 0.85 }, eyes: { frame: 'rounded', ball: 'circle' }, colors: { foreground: { type: 'linear', angle: 90, stops: ['#7a1f5c', '#b5452a'] }, eyeBall: '#b5452a', background: '#fff4ec' }, frame: { text: 'GOLDEN HOUR', color: '#7a1f5c', textColor: '#fff4ec' }, title: 'Easter egg: sunset strip' },
  }),
  egg('pixel', {
    name: 'Pixel paper',
    note: 'Squircle modules and leaf eyes on warm paper.',
    style: { modules: { shape: 'squircle', scale: 0.92 }, eyes: { frame: 'leaf', ball: 'leaf' }, colors: { foreground: '#3b2f2f', eyeBall: '#a0522d', background: '#fbf6ee' }, title: 'Easter egg: pixel paper' },
  }),
];

/** One egg, picked at random without repeating the last one shown. */
export function pickEgg(exclude) {
  const options = EGGS.filter((egg) => egg !== exclude);
  return options[Math.floor(Math.random() * options.length)];
}
