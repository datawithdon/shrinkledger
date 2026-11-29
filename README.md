# ShrinkLedger

Snap your grocery receipts. ShrinkLedger follows the price per 100 g of the
things you buy again and again, and tells you when a package quietly gets
smaller or the unit price creeps up.

**Live app:** https://datawithdon.github.io/shrinkledger/

It's a static web app for Canadian shoppers, with no account and no server.
Receipts are read on your phone, and everything you save stays in your browser.

## How it works

1. **Add a receipt.** Take a photo (or several, for a long receipt), paste the
   text of an e-receipt, or type the lines. An on-device text reader
   (Tesseract.js) reads the photo. The parser then pulls out item lines, prices,
   quantities ("2 @ $3.49"), weighed produce ("0.765 kg @ $4.39/kg"),
   discounts ("PRICE REDUCTION 1.00-", "RABAIS", Costco "TPD"), the store and
   the date. It handles English and Quebec French receipts. You check every
   line before saving.
2. **Lines link to products.** The match key is the printed name with the size
   taken out, so "CHIPS SEA SALT 235G" and, later, "CHIPS SEA SALT 220G" land
   on the same product, now with a smaller size. A key only links on its own
   when the sizes are plausibly the same product (within 40%). Similar names
   are offered as a suggestion, and you can merge products later.
3. **Sizes.** Receipts rarely print the package size, so each purchase's size
   comes from, best first:
   - the weight, for things sold by weight;
   - a size printed in the line ("235G", "4L", "12X355ML");
   - your size log: scan the barcode once (size from
     [Open Food Facts](https://world.openfoodfacts.org)) or type it in.
     Each purchase uses the size in effect on its date.
4. **Alerts.**
   - **Same price, less product:** a later size is at least 1% smaller and
     the regular price you paid didn't drop with it.
   - **Got smaller:** the size dropped, but the prices don't tell the whole
     story yet.
   - **Unit-price creep:** the regular-price unit cost rose by your threshold
     (10% by default) across purchases at least two months apart. A rise the
     shrink already explains isn't reported twice.
   - **To do:** add a size for something you buy often, or re-check a size
     you haven't scanned in four months.

   A drop to under half the size counts as a different product or a typo, and
   a bonus pack going back to its normal size isn't a shrink.

### Why re-scanning matters

Under GS1 rules, a change in net contents normally gets a **new barcode**.
That means a database lookup of your old barcode will never show the shrink.
(ShrinkScan's test of about 120 Open Food Facts revisions found no in-place
size drops.) The receipt name, though, usually stays the same. That's why
ShrinkLedger anchors products to receipt names and asks you to re-scan the
package now and then. When the new scan returns a smaller size, or a
different barcode, the change shows up.

## Features

- Receipt OCR on the device, with multi-photo receipts split into strips at
  blank rows. It repairs the common misreads ("3.4O" → 3.40, "1b" → lb) and
  checks the items and fees against the printed subtotal.
- Paste text from a store app or emailed e-receipt.
- My basket: every repeat buy with its latest unit price and the change since
  you first bought it.
- A unit-price chart per product, with a crosshair tooltip and keyboard
  stepping. Sale prices are shown but not joined to the line, and size
  changes are marked on the chart. A purchase table sits underneath.
- Barcode scanning with the camera (native `BarcodeDetector`, or a vendored
  zxing-wasm decoder), from a photo, or by typing the digits.
- Re-link any receipt line, merge duplicate products, rename, stop tracking.
- Backup and restore (JSON), CSV export of every purchase with its unit price,
  and a year of demo data to try it out.
- Works offline after the first visit (service worker), and can be installed
  as a phone app.

## Privacy

- The photo is read on your phone and thrown away. Only the lines you save are
  kept, in this browser's localStorage.
- The only network request the app makes is the barcode you scan, sent to
  Open Food Facts to look up its size. No analytics, cookies or CDNs.
- See [SECURITY.md](SECURITY.md) for the hardening details.

## Run it locally

```sh
python3 -m http.server 8000 --bind 127.0.0.1
# open http://127.0.0.1:8000/
npm test   # node --test: receipt parser, matching, alerts, storage
```

The tests include synthetic receipts in Loblaw-banner, Walmart, Costco and
Quebec French layouts, plus an OCR-noisy one (`tests/fixtures.js`). They're
made up, not real transactions.

## Limits

- OCR quality depends on the photo. Faded thermal paper and crumpled receipts
  need fixing by hand on the review screen.
- Store-specific layouts vary. If a chain's receipts parse badly, the review
  screen still lets you fix and save them, and pasting an e-receipt is more
  reliable.
- Count-based shrinks (a 12-pack becoming a 10-pack) aren't tracked yet; sizes
  are in grams and millilitres.
- Data lives in one browser. Use the backup to move it.

## Credits

Package sizes from [Open Food Facts](https://world.openfoodfacts.org) (ODbL).
OCR by [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0).
Barcode decoding by [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT).
ShrinkLedger isn't affiliated with any retailer or with Open Food Facts.

MIT licence.
