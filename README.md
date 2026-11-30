# symbology

Dependency-free Rust encoders and decoders for QR codes and linear barcodes:
Code 128, Code 39, and EAN-13.

## Where it came from

The QR code was written for [Kin](https://github.com/mnichols08/ZTM-Build-Fest/tree/main/projects/kin) (`rust/src/qr/`, copied at commit 272b8fc), which uses it for invitation and sign-in links and allows itself no crates. `encode.rs`, `layout.rs`, `rs.rs`, `tables.rs`, `tests.rs` and `coverage.rs` are unchanged from Kin, so the two can be compared file by file. `decode.rs` differs only in reading the format's error-correction level (from `ec.rs`) instead of assuming M. `lib.rs` and `wire.rs` adapt the QR code here; `ec.rs` and `design.rs` add levels L, Q and H and logo planning; `barcode.rs` adds the linear barcode formats.

## What it supports

| | |
| --- | --- |
| Mode | Byte mode only (any bytes; UTF-8 text in practice) |
| Error correction | `encode()` uses level M; `design()` uses L, M, Q or H; the decoder reads all four |
| Versions | 1 to 10, so up to 213 bytes at M (119 at H) |
| Decode input | An 8-bit grayscale frame up to 1280 × 720 pixels; dark-on-light, then inverted |
| Allocation | Encoding works in fixed-size storage; the decoder reuses a scratch buffer between frames |

Known limit: a version 1 symbol (14 bytes or fewer) is not read from a frame taken at an angle, because version 1 has no alignment pattern.

## Use

```rust
use symbology::{decode, encode, Frame};

let code = encode(b"https://example.org/t/8F3K")?;   // Code { size, dark }
for row in code.modules().chunks(code.size) { /* 1 is dark, 0 is light; add a quiet zone of 4 */ }

let bytes = decode(&Frame { width, height, luma })?;  // luma: one byte per pixel, row-major
```

`symbology::wire` has the same two operations as flat byte buffers, for a WebAssembly or C caller: `matrix(data)` returns a `KQRM` header and one byte per module, and `read_frame(bytes)` takes `width`, `height` and the luma.

### From JavaScript (a server or a browser)

Install the JavaScript package with `npm install @journey-to-code/symbology`.
Its build includes the WebAssembly module, so `loadQr()` works without a
separately supplied WASM URL:

```js
import { loadQr } from '@journey-to-code/symbology';

const qr = await loadQr(); // Or pass WASM bytes, a Response, Module, or URL.
const code = qr.encode('https://potomac.solutions/t/8F3K'); // { size, modules }
const markup = qr.svg(code, { title: 'Your ticket' });     // one <path>, a 4-module quiet zone
const text = qr.decodeText({ width, height, luma });        // from a camera frame

const bars = qr.encodeCode128('Ticket-42');                 // { type, width, modules }
const barsSvg = qr.barcodeSvg(bars, { title: 'Ticket' });
const decoded = qr.decodeBarcodeScanline(lumaRow);          // { type, data }
const detected = qr.scanFrame({ width, height, luma });     // QR or linear code
```

The package also ships a Zubra-built custom element. Import it once, then use
`<symbology-code>` in HTML:

```js
import '@journey-to-code/symbology/symbology-code';
```

```html
<symbology-code format="qr" value="https://example.com"></symbology-code>
```

The widget lets a visitor generate QR, Code 128, Code 39, and EAN-13 symbols
and download them as SVG. QR codes can be styled with a logo through
attributes (`preset`, `logo`, `logo-size`, `cta`, `qr-style`) or by the
visitor in the widget itself. Styled designs are verified like
`styledQr()`'s:

```html
<symbology-code value="https://example.com/jane" preset="liquid" logo="/logo.svg" cta="SCAN ME"></symbology-code>
```

See [`js/README.md`](./js/README.md#custom-element) for every attribute.
Zubra is only a development dependency; consuming the compiled element does
not install Zubra or its runtime. Build or pack the
JavaScript package with `npm --prefix js run build` (Rust and the
`wasm32-unknown-unknown` target are required).

Errors are `QrError`, with `code` one of `empty`, `too-long`, `not-found`, `unsupported`, `uncorrectable`, `malformed`, `bad-frame`, `frame-too-large`, `logo-too-large`, `invalid-options`. Underneath is `src/exports.rs`, a small C ABI (`qr_alloc`, `qr_encode`, `qr_design`, `qr_decode`, `qr_barcode_encode`, `qr_barcode_scanline`, `qr_scan`, `qr_result_ptr`/`qr_result_len`, `qr_free`) any WebAssembly host can call.
Linear-code input errors are `BarcodeError` values: `empty`, `invalid-input`,
`invalid-length`, `invalid-checksum`, `bad-scanline`, or `not-found`. Barcode
encoding and decoding are implemented by the Rust crate and exposed to
JavaScript through its WebAssembly exports.

### Styled codes with a logo

`design()` plans a symbol for a styled rendering: a choice of level, a
version range, and a centred logo area. A logo hides modules, and every
hidden module can spoil the codeword it belongs to. The planner maps each
hidden module to its codeword and Reed–Solomon block. It accepts a layout
only when every block's spoiled codewords stay within `safety` (default
one half) of what that block can correct. The rest of the budget is kept
for wear, glare and blur. Function patterns are never covered. Versions
7–10 have an alignment pattern in the centre, so a centred logo needs
version 6 or lower: 58 bytes at level H, which is plenty for a URL.

```rust
use symbology::{design, Level, Logo, LogoShape, Options};

let styled = design(b"https://example.org/jane", &Options {
    logo: Some(Logo { shape: LogoShape::Circle, width: 0.22, height: 0.22, padding: 0.5 }),
    ..Options::default()
})?;                           // level H, a version ≤ 6, a mask chosen for the visible modules
styled.modules();              // every module's true value
styled.covered_map();          // where the logo goes; draw those modules as you like
styled.role_map();             // finder, timing, alignment, data… for styling the eyes apart
styled.budget.spare();         // corrections the worst block still has after the logo
```

The data is never changed, so a code with nothing over the logo area still
reads. Tests decode every accepted layout with the logo area drawn light,
dark, as noise, and with every hidden module wrong.

From JavaScript, `@journey-to-code/symbology/style` draws these layouts as
SVG. It offers module shapes (square, dot, rounded, diamond, squircle,
liquid, bars), eye frame and ball shapes, solid or gradient colours, an
embedded logo, a "scan me" frame, and presets. Before it returns an SVG, it
checks colours against a strict grammar and a contrast minimum, checks
logos for scripts and external links, and decodes the drawing back with a
built-in rasterizer: as drawn, blurred, and with the logo area showing the
worst possible pattern. When any check fails, `svg` is `null` and
`report.errors` says what to change.

```js
import { loadQr } from '@journey-to-code/symbology';
import { styledQr } from '@journey-to-code/symbology/style';

const qr = await loadQr();
const { svg, report } = styledQr(qr, 'https://example.org/jane', {
  preset: 'corporate',
  modules: { shape: 'rounded', scale: 0.9 },
  eyes: { frame: 'leaf', ball: 'circle' },
  colors: { foreground: '#0b2545', eyeBall: '#8d6a00', background: '#ffffff' },
  logo: { svg: logoMarkup, size: 0.22 },
  frame: { text: 'SCAN FOR MY PORTFOLIO' },
  title: "Jane Doe's portfolio",
});
// report: { ok, errors, warnings, level, version, score, budget, print: { minWidthMm } }
```

[`examples/nu-finish/`](./examples/nu-finish/) is a complete worked example:
a business-card code for a body shop with a spray-gun logo in its brand
colours, proofed in Chrome. Try it in the browser with the
[demo's Studio](https://journey-to-code-org.github.io/symbology/#make).

`styledQr()` also returns `parts`: the same code with the logo area left as its
blank plate (`parts.svg`), and where the logo goes (`parts.logo`). Canva refuses
an SVG with an SVG or WebP image inside it, so the demo's **Canva kit** download
uses `parts` to hand over the code and the logo as two files that line up.

### Styled barcodes

`styledBarcode()` draws Code 128, Code 39 and EAN-13 with shaped bars, a colour
or gradient, and a caption, and reads the drawing back across the bars before
returning it, like `styledQr()`:

```js
import { styledBarcode } from '@journey-to-code/symbology/style';

const { svg, report } = styledBarcode(qr, 'code128', 'TICKET-42', {
  bars: 'pill',          // square, rounded, pill, skyline or wave
  colors: { bars: { type: 'linear', stops: ['#0b2545', '#8d2d5a'] }, background: '#ffffff' },
  height: 50,            // bar height in modules, 20 to 120
  caption: 'ADMIT ONE',  // null (default) shows the encoded data; false shows none
});
// report: { ok, errors, warnings, data, width, score, checks, print: { minWidthMm } }
```

Skyline and wave bars move the bar ends but keep a band where every bar is
whole, and the read-back runs along lines across that band. EAN-13 from 12
digits gets its check digit, and `report.data` and the default caption show it.

### Designing with a language model

`@journey-to-code/symbology/ai` lets an application describe a code in words
and get back a verified design. It has no SDK dependencies: it calls
Anthropic, OpenAI, or any OpenAI-compatible endpoint (Ollama, OpenRouter, a
proxy) with `fetch`. The model only proposes a style. Each proposal is
validated, drawn and decoded. If it fails, the errors go back to the model,
up to `maxAttempts` times. A code that does not scan is never returned.

```js
import { createDesigner } from '@journey-to-code/symbology/ai';

const designer = createDesigner({ provider: 'anthropic', model: process.env.MODEL, apiKey: process.env.ANTHROPIC_API_KEY });
const { svg, style, report } = await designer.generate({
  data: 'https://example.org/jane',
  prompt: 'Elegant navy and gold for a law firm business card',
  logo: { svg: logoMarkup },   // yours always wins; or drawLogo: true for a simple model-drawn mark
});

// Barcodes too: format is code128, code39 or ean13 (no logo). The result is read back across the bars.
const ticket = await designer.generate({ format: 'code128', data: 'TICKET-42', prompt: 'a neon festival wristband' });
```

Keep keys on a server; in a browser, set `baseUrl` to your own proxy. If you
make your own model calls, `toolDefinitions` (Anthropic, OpenAI, plain JSON
Schema) and `style.schema.json` describe the style object, and
`styledQr()` does the checking. For barcodes, the same comes as
`barcodeToolDefinitions`, `barcode-style.schema.json` and `styledBarcode()`.

An MCP server ships as `symbology-mcp`. With it, Claude Desktop, Cursor,
Cline and other MCP clients can design codes with their own model, and no
key reaches this package:

```json
{ "mcpServers": { "symbology": { "command": "npx", "args": ["-y", "-p", "@journey-to-code/symbology", "symbology-mcp"] } } }
```

It provides `design_qr`, `design_barcode` (Code 128, Code 39, EAN-13),
`list_presets` and `describe_style_schema`. It
accepts both stateless 2026-07-28 requests and the older `initialize`
handshake.

### Linear barcodes (Rust)

```rust
use symbology::barcode::{decode_scanline, encode_code128, encode_code39, encode_ean13};

let code128 = encode_code128(b"Ticket-42")?; // printable ASCII, Code Set B
let code39 = encode_code39(b"TICKET-42")?;   // Code 39's uppercase alphabet
let ean13 = encode_ean13(b"400638133393")?;  // 12 digits; adds the check digit
let modules = code128.modules();             // one row: 1 dark, 0 light, quiet zones included

// `scanline` is an 8-bit grayscale row through one barcode, dark bars on light.
let decoded = decode_scanline(scanline)?;
```

Code 128 accepts printable ASCII in Code Set B. Code 39 accepts `0-9`, `A-Z`,
and `-. $/+%`; it does not add the optional Mod-43 check character. EAN-13
accepts 12 digits (computes the check digit) or 13 digits (validates it). The
scanline decoder reads either direction and is enabled by the default `decode`
feature.

### Scan a whole frame

When the code type is not known in advance, `scan_frame` tries QR decoding on
the full image, then probes up to 17 evenly spaced rows for Code 128, Code 39,
or EAN-13. It returns the first readable result; it does not enumerate every
symbol in a frame.

```rust
use symbology::{scan_frame, DetectedCode, Frame};

let result = scan_frame(&Frame { width, height, luma })?;
match result {
    DetectedCode::Qr(bytes) => { /* QR payload bytes */ }
    DetectedCode::Linear(barcode) => { /* symbology and text */ }
}
```

## Features

| Feature | Default | What it adds |
| --- | --- | --- |
| `decode` | on | Reading QR symbols from frames, linear barcodes from scanlines, and unified scanning with `scan_frame`. Turn it off (`default-features = false`) for encoder-only builds |

## Checking it

```sh
cargo test                          # round trips, every version and mask, perspective, damage, fuzzing
cargo test --no-default-features    # the encoder alone
cargo test --release -- --ignored   # the long fuzz run
cd js && npm run build && npm test  # builds WASM and the Zubra element, then tests Node and Chrome
```

`js/test/fixtures.txt` holds 24 codes drawn by the native encoder, every version 1 to 10. The JavaScript tests require the WebAssembly build to draw them exactly, in Node and in Chrome, read back an SVG painted on a canvas, and exercise the Zubra custom element. `cargo test` fails if the native encoder ever draws differently; `UPDATE_FIXTURES=1 cargo test` rewrites the file.

CI runs formatting, clippy, both test configurations, both WebAssembly builds, and the JavaScript tests between them; it keeps `symbology.wasm` as an artifact.

## Try the browser demo

The static demo in [`site/`](./site/) designs QR and linear codes, exports SVG
and PNG, and scans uploaded images or camera frames entirely in the browser. The image
data stays on your device.

To preview it locally, build the WebAssembly module, copy it into the ignored
site asset path, then serve the repository root over HTTP:

```sh
cargo build --release --target wasm32-unknown-unknown
mkdir -p site/assets
cp target/wasm32-unknown-unknown/release/symbology.wasm site/assets/
cp js/qr.js js/style.js site/assets/
python -m http.server 8000
```

The demo's **Studio** designs every format in one place. For a QR code: a
preset, module and eye shapes, colours, a logo upload and a call to action. For
Code 128, Code 39 and EAN-13: bar shape, height, a colour or gradient and a
caption. A badge shows whether the code scans and the smallest safe print size.
Downloads (SVG, PNG, and a Canva kit for a QR code with a logo) stay disabled
until the design verifies.

**Describe it** asks a language model for the design instead: type a brief (or
press Surprise me) and it fills in the controls with a verified design you can
keep adjusting. Signed in with GitHub or Google, visitors get 3 designs a day
from the Symbology AI service ([`worker/`](./worker/), a Cloudflare Worker that
keeps the Claude key and counts each account and each household). Or they can
use their own API key (Anthropic, OpenAI or an OpenAI-compatible endpoint): the
brief and content then go from the page straight to that provider, and the key
is kept only if they tick Remember.

Open `http://localhost:8000/site/`. GitHub Pages deployment is handled by
`.github/workflows/pages.yml` on pushes to `main`.

## Not here yet

- Other modes and versions above 10.
- Picture-in-code (QArt-style) designs and halftone module images.

## Licence

MIT, as in Kin.
