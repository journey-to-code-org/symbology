# @journey-to-code/symbology

Dependency-free QR and linear barcode encoding and decoding, with a Rust
WebAssembly implementation and an optional Zubra-built custom element.

## Install

```sh
npm install @journey-to-code/symbology
```

The package includes the WebAssembly binary. Load it with no URL or pass an
alternate source:

```js
import { loadQr } from '@journey-to-code/symbology';

const symbology = await loadQr();
const code = symbology.encode('https://example.com');
const svg = symbology.svg(code);
```

`loadQr` also accepts WASM bytes, a `Response`, a `WebAssembly.Module`, or a
URL. Encoding supports QR, Code 128, Code 39, and EAN-13. The decoder reads
QR frames and linear-barcode scanlines or frames.

## Styled codes, logos, and LLM design

```js
import { styledQr } from '@journey-to-code/symbology/style';

const { svg, report } = styledQr(symbology, 'https://example.com/jane', {
  preset: 'liquid',
  logo: { svg: logoMarkup, size: 0.22 },
  frame: { text: 'SCAN ME' },
});
```

Each result has been decoded back to the URL. `svg` is `null`, and
`report.errors` explains why, when it could not be verified.

`styledBarcode(symbology, 'code128', 'TICKET-42', { bars: 'pill' })` does the
same for Code 128, Code 39 and EAN-13: square, rounded, pill, skyline or wave
bars, a colour or gradient, and a caption, read back across the bars first.
`@journey-to-code/symbology/ai` adds `createDesigner()`, which lets an LLM
write the style for you (Anthropic, OpenAI, or any OpenAI-compatible API,
using plain `fetch`). The `symbology-mcp` binary exposes the same thing to
MCP clients. See the repository README for details.

## Custom element

Import the widget once from a JavaScript entry point that resolves npm
package imports (for example, your bundler entry point):

```js
import '@journey-to-code/symbology/symbology-code';
```

Then use it in HTML:

```html
<symbology-code format="qr" value="https://example.com"></symbology-code>
```

The element offers a format picker, editable content, SVG preview, and
download. `format` accepts `qr`, `code128`, `code39`, or `ean13`; `value`
sets the initial content. It is authored in Zubra and distributed as a
standalone custom element, so applications do not need Zubra or its runtime.

For QR codes it can also draw a styled code with a logo. Like `styledQr()`,
it shows a design only after decoding it back; otherwise it explains what
to change:

```html
<symbology-code
  value="https://example.com/jane-doe"
  preset="corporate"
  logo="/images/logo.svg"
  logo-size="0.22"
  cta="SCAN FOR MY PORTFOLIO"
  qr-style='{"colors": {"foreground": "#0b2545", "background": "#ffffff"}}'
></symbology-code>
```

| Attribute | |
| --- | --- |
| `preset` | `classic`, `corporate`, `minimal-dots`, `liquid`, `bars`, or `monochrome-print` |
| `logo` | An image URL (fetched and embedded) or data URI: SVG, PNG, JPEG, or WebP, up to 150 kB |
| `logo-size` | Logo width as a fraction of the code, 0.05 to 0.4 (default 0.22) |
| `cta` | Call-to-action text under the code, up to 32 characters |
| `qr-style` | A JSON style object merged over the preset (the `qrStyle` property takes an object) |
| `controls` | `full` (default) also lets visitors pick a style and upload a logo; `basic` hides those fields |

## Build from source

Packing the package runs its build automatically. Building requires Rust with
the `wasm32-unknown-unknown` target and Node.js 20 or newer:

```sh
npm run build
npm test
```

Zubra is a development dependency used to compile
[`components/symbology-code.zb`](./components/symbology-code.zb); it is not a
runtime dependency of the published package.
