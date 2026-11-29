# Security

ShrinkLedger is a static site with no backend, accounts or cookies. This page
lists what it does to protect users and how to report a problem.

## Data and network

- **Your data stays on your device.** Receipts, products, sizes and settings
  are stored in the browser's localStorage. Nothing is uploaded.
- **Receipt photos never leave the phone.** They're read by the vendored OCR
  engine on the device and discarded, not stored. Only the lines you save are
  kept.
- **The app talks to exactly one outside host:** `world.openfoodfacts.org`,
  for read-only barcode lookups. Its Content-Security-Policy allows nothing
  else, and the OCR engine and barcode decoder are served from this site. A
  full browser run (demo data, pasted receipt, photo OCR, barcode lookup) was
  recorded at the network level and contacted only this site and
  `world.openfoodfacts.org`.
- **Requests carry no cookies or referrer** (`credentials: "omit"`,
  `no-referrer`). Open Food Facts sees the barcodes you look up and nothing
  else.
- **Camera** access is requested only when you tap "Use the camera" to scan a
  barcode, and it stops when the dialog closes or you switch apps.

## Hardening in the code

- No `innerHTML`, `eval` or inline scripts or styles. All text is rendered
  with `textContent` (including the SVG chart, which is built with DOM calls),
  and the CSP blocks inline code. Trusted Types are enforced
  (`require-trusted-types-for 'script'`), with a default policy that accepts
  only this app's own worker and service-worker scripts.
- OCR text, pasted text, Open Food Facts responses and imported backups are
  untrusted. Each record is rebuilt field by field with type, length and
  pattern checks (`js/store.js` `sanitize`, `js/off.js` `cleanOff`). Barcodes
  must pass their GS1 check digit, and lines pointing at missing receipts or
  products are dropped or unlinked.
- Inputs are capped: up to 6 photos of up to 25 MB each, pasted text up to
  20,000 characters, backups up to 10 MB (they must identify as ShrinkLedger
  backups), and record counts are bounded.
- CSV export prefixes cells that start with `= + - @` (or a tab or carriage
  return) so they can't run as spreadsheet formulas.
- Requests to Open Food Facts are paced below its published rate limit,
  cached for a week, and backed off when the service is busy.
- **Security headers from the service worker.** GitHub Pages can't send
  response headers, so `sw.js` adds them:
  - Pages get a real `Content-Security-Policy` (the `<meta>` one plus
    `frame-ancestors 'none'`), `Permissions-Policy` (camera for this site only;
    microphone, location, payment and others off),
    `Cross-Origin-Opener-Policy: same-origin`, `X-Frame-Options: DENY`,
    `nosniff` and `no-referrer`.
  - **Web Workers get their own CSP**
    (`default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'`).
    Workers wait (up to 4 s) for the service worker to take control first.
- **Worker guard as a second layer.** Both workers load `js/worker-guard.js`
  first. It limits `fetch`, `importScripts` and XHR to this site and disables
  WebSocket, EventSource and WebTransport.
- **Framing** is refused twice: by the service worker's headers, and by a
  frame-bust in `js/app.js` for cases where the service worker isn't used.
- Third-party code is vendored at pinned versions (see `vendor/*/README.md`):
  tesseract.js 7.0.0, tesseract.js-core 7.0.0, @tesseract.js-data/eng 1.0.0
  (`4.0.0_best_int`) and zxing-wasm 3.1.6. These are the same files, byte for
  byte, as those verified against npm for ShrinkScan.

## Known limits

- **Shared origin.** GitHub Pages serves every `datawithdon.github.io` app
  from one origin, so those apps share localStorage. A flaw in a sibling app
  could read ShrinkLedger's saved receipts. They hold no passwords, keys or
  payment details, only what you bought, where and when. A custom domain
  would isolate the app.
- **Open Food Facts** sees the barcodes you look up and your IP address, as
  with any lookup.
- The test fixtures (`tests/fixtures.js`) are synthetic. They contain no real
  addresses, phone numbers, store numbers or transactions.

## Audit log

- 2026-11-28: full audit. Every git object (local and the GitHub mirror) was
  scanned for personal data and secrets, and the vendored files were
  re-verified against the npm releases. The served Pages files match the repo
  byte for byte. Hostile backups and pastes were fuzzed. Fixes: item lookups
  use a null-prototype map (a route like `#/item/__proto__` crashed the page),
  receipt lines are capped at 160 characters (a 20,000-character single-line
  paste took up to 0.5 s to parse), size inputs are capped, and the fixtures
  no longer name real cities or stores.

## Reporting

Please open a private security advisory on the GitHub repository rather than a
public issue.
