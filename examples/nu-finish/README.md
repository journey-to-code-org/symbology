# Example: a business-card QR code with a logo

A code for Nu Finish Collision Center that opens
`https://nu-finish.com?ref=businesscard`. It has a spray-gun badge in the
middle, the shop's lime, chrome and black, and the name underneath.

![Nu Finish business-card QR code](./nu-finish-qr.png)

## What it shows

- **A real logo in the middle without breaking the code.** The planner picks
  error-correction level H and checks every Reed–Solomon block. Here the
  logo hides 137 modules, and the worst block uses 7 of its 14 possible
  corrections. The other 7 are left for scuffs, glare and blur.
- **Brand styling.** Liquid modules with a black-to-green gradient, rounded
  eye frames with green leaf centres, a pale green paper colour, and a black
  call-to-action frame with lime text.
- **Proof before print.** The script writes the SVG only after the built-in
  check reads it back. It then has Chrome paint the SVG and decodes Chrome's
  pixels, which match what a phone camera sees on screen.

| | |
| --- | --- |
| Level / version | H / 6 (41 × 41 modules) |
| Logo | 25% of the code, circle, black plate |
| Smallest print width | 20.5 mm (about 0.8 in); 25 mm or more on a card is comfortable |

## Run it

From the repository root:

```sh
cargo build --release --target wasm32-unknown-unknown
npm --prefix js ci
node examples/nu-finish/generate.mjs
```

The script writes `nu-finish-qr.svg` (vector, for print) and
`nu-finish-qr.png` (a 1200 px proof). Chrome is found automatically on
Windows and Linux; set `CHROME=/path/to/chrome` anywhere else. Without
Chrome, the script still writes the verified SVG and skips the PNG.

## Make it yours

Everything is in `generate.mjs`:

- **Link:** change `URL_`. Logo codes need URLs of 58 bytes or fewer, and
  shorter URLs give larger, sturdier modules.
- **Logo:** `logo.mjs` is a hand-drawn SVG. To use your own artwork instead,
  set `logo: { svg: await readFile('my-logo.svg', 'utf8') }` or
  `logo: { href: 'data:image/png;base64,…' }`. Remote URLs are refused, so the
  SVG stays self-contained.
- **Colours and shapes:** edit `style`. See
  [the style reference](../../README.md#styled-codes-with-a-logo) for every
  option. The `colors` must stay darker than `background`.
- **Safer printing:** the run prints a warning about the dark logo plate. It
  scans as is, but `plate: '#ffffff'` is the safest choice for worn cards or
  low-quality printers.

If a change makes the code unreadable, the script prints what to change
(for example "make the logo smaller, shorten the URL") and writes nothing.

The logo in `logo.mjs` is an illustration in the style of the shop's mark,
made for this example.
