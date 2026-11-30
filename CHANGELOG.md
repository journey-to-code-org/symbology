# Changelog

Notable changes to Symbology are documented here.

## Unreleased

## 0.4.0 - 2026-11-29

### Added

- `styledBarcode()` in `@journey-to-code/symbology/style` draws Code 128,
  Code 39 and EAN-13 with square, rounded, pill, skyline or wave bars, a
  colour or gradient, a bar height and a caption. Each drawing is read back
  along several lines across the bars before it is returned. Also exports
  `normalizeBarcodeStyle`, `BAR_SHAPES`, `BARCODE_FORMATS` and
  `BAR_MODULE_MM`.
- `styledQr()` returns `parts`: the code with its logo area left as a blank
  plate, and where the logo goes. Editors that refuse an image inside an
  SVG, such as Canva, can take the two separately.
- The AI designer takes `format` (`qr`, `code128`, `code39` or `ean13`) and
  designs barcodes with a barcode prompt and schema. It also exports
  `barcodeToolDefinitions`, `barcodeStyleSchema` and `FORMATS`, and the
  package ships `barcode-style.schema.json`.
- The MCP server adds a `design_barcode` tool, and `describe_style_schema`
  takes `kind: "barcode"`.
- The demo site has one Studio for every format, replacing the separate
  generator and Business card sections. It previews live, verifies every
  design, and downloads SVG, PNG, and a Canva kit (the code and its logo as
  two files that line up) for QR codes with a logo.
- The demo site has a dark mode that follows the system and remembers a
  choice.
- The hero cards are easter eggs: a random styled QR code and barcode on
  each load. Each egg's QR opens its own page, which shows that code.

### Changed

- The demo compresses an oversized logo until it fits, instead of refusing
  it. Logos are re-encoded as PNG, then JPEG, never WebP, which Canva cannot
  open inside an SVG.
- `styledQr()` no longer warns about payload length for logo room when the
  code has no logo.
- The MCP server's title is now "Symbology code designer".

### Fixed

- The demo's hero code and easter eggs pointed at a domain that was never
  set up; they now open real pages on the site.
- The hero cards fit their codes, with padding beneath them.

### Unchanged

- The Rust crate's code is the same as in 0.3.1; its version moves with the
  npm package.

## 0.3.1 - 2026-11-29

### Added

- `<symbology-code>` draws styled QR codes with a logo, configured with the
  `preset`, `logo`, `logo-size`, `cta` and `qr-style` attributes. Visitors
  can also pick a style and upload a logo in the widget (`controls="basic"`
  hides those fields). Designs are verified before they are shown or
  offered for download.
- The demo site has a Business card section for designing styled codes.

## 0.3.0 - 2026-11-29

### Added

- Error-correction levels L, Q and H alongside M (`ec.rs`). The decoder now
  reads symbols at any level.
- `design()`, which plans styled symbols with a centred logo area. The area
  is accepted only when every Reed–Solomon block can still correct what it
  hides, within a safety share of its budget. The planner also reports
  module roles and the budget, and is exported to WebAssembly as `qr_design`
  (the `KQRS` layout) and to JavaScript as `qr.design()`.
- `@journey-to-code/symbology/style`, a styled SVG renderer with module
  shapes, eye shapes, gradients, embedded logos, call-to-action frames and
  presets. Every drawing is decoded back before it is returned.
- `@journey-to-code/symbology/ai`, a dependency-free LLM designer for
  Anthropic, OpenAI and OpenAI-compatible APIs. It feeds refusals back to
  the model and never returns a code that fails to scan. Also exports tool
  definitions and `style.schema.json`.
- The `symbology-mcp` stdio MCP server, which serves both the 2026-07-28
  and the earlier `initialize` protocol eras.
- `QrError` codes `logo-too-large` and `invalid-options`.

### Unchanged

- `encode()`, `qr_encode` and the `KQRM` layout draw exactly the same
  symbols as before.

## 0.2.0 - 2026-11-13

### Added

- Dependency-free Rust encoders and decoders for Code 128, Code 39, and
  EAN-13, with unified frame scanning for QR and linear codes.
- JavaScript and WebAssembly APIs for barcode encoding, decoding, SVG output,
  and unified scanning.
- A static browser demo and GitHub Pages deployment workflow.
- A public npm package build that includes the WebAssembly binary and a
  Zubra-compiled `<symbology-code>` generator widget.

### Changed

- Renamed the Rust crate and JavaScript package from `qr` to `symbology`.
- `loadQr()` can now load the WebAssembly binary included with the npm package
  without requiring callers to provide a separate URL.
