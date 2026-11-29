# Changelog

Notable changes to Symbology are documented here.

## Unreleased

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
