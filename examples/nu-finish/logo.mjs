// A spray-gun badge in Nu Finish Collision Center's lime, chrome and black: black disc, lime and
// chrome rings, honeycomb mesh, a gravity-feed gun with a lime cup and a lime spray cone. Paths
// only (no fonts), so it renders the same everywhere.

export const LIME = '#5df12d';

export const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs>
  <linearGradient id="chrome" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset="0.45" stop-color="#b9b9b9"/>
    <stop offset="0.6" stop-color="#f4f4f4"/><stop offset="1" stop-color="#7d7d7d"/>
  </linearGradient>
  <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset="0.5" stop-color="#8c8c8c"/><stop offset="1" stop-color="#f0f0f0"/>
  </linearGradient>
  <linearGradient id="spray" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${LIME}"/><stop offset="1" stop-color="${LIME}" stop-opacity="0"/>
  </linearGradient>
  <pattern id="hex" width="6" height="10.392" patternUnits="userSpaceOnUse">
    <path d="M0 0 L3 1.732 L6 0 M3 1.732 V5.196 M0 6.928 L3 5.196 L6 6.928 M0 6.928 V10.392 M6 6.928 V10.392" fill="none" stroke="#3a3a3a" stroke-width="0.6"/>
  </pattern>
  <clipPath id="badge"><circle cx="50" cy="50" r="49"/></clipPath>
</defs>
<circle cx="50" cy="50" r="50" fill="#0b0b0b"/>
<circle cx="50" cy="50" r="39" fill="url(#hex)"/>
<circle cx="50" cy="50" r="46.5" fill="none" stroke="${LIME}" stroke-width="2.4"/>
<circle cx="50" cy="50" r="42" fill="none" stroke="url(#ring)" stroke-width="3"/>
<g clip-path="url(#badge)">
  <path d="M74 52 L97 37 L97 67 Z" fill="url(#spray)"/>
  <g transform="rotate(-35 40 32)">
    <rect x="31" y="6" width="18" height="28" rx="3" fill="#1b1b1b" stroke="#dcdcdc" stroke-width="1.2"/>
    <path d="M31 17 Q40 21 49 17 V31 a3 3 0 0 1 -3 3 H34 a3 3 0 0 1 -3 -3 Z" fill="${LIME}"/>
    <rect x="33.5" y="9" width="2.5" height="22" rx="1.2" fill="#ffffff" opacity="0.35"/>
    <rect x="29.5" y="4" width="21" height="4" rx="2" fill="url(#chrome)"/>
    <path d="M32 34 H48 L44.5 41 H35.5 Z" fill="url(#chrome)"/>
  </g>
  <path d="M42 38 L47.5 38 L49.5 48 L44 48 Z" fill="url(#chrome)"/>
  <rect x="21" y="48.5" width="7" height="3" rx="1" fill="url(#chrome)"/>
  <rect x="21" y="53" width="7" height="3" rx="1" fill="url(#chrome)"/>
  <path d="M28 47 H62 a4 4 0 0 1 4 4 V54 a4 4 0 0 1 -4 4 H28 Z" fill="url(#chrome)" stroke="#5a5a5a" stroke-width="0.5"/>
  <rect x="66" y="49" width="6" height="6.5" rx="1" fill="url(#chrome)" stroke="#5a5a5a" stroke-width="0.5"/>
  <rect x="72" y="50.6" width="3" height="3.3" rx="0.6" fill="#d8d8d8"/>
  <path d="M32 58 H41 L39 80 a3 3 0 0 1 -3 3 h-1 a3 3 0 0 1 -3 -3 Z" fill="url(#chrome)" stroke="#5a5a5a" stroke-width="0.5"/>
  <path d="M46 55 q6 10 1.5 21" fill="none" stroke="url(#chrome)" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M16 74 Q48 60 86 64" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
</g>
</svg>`;
