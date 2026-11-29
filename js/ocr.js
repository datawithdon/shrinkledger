// On-device receipt OCR with Tesseract.js. The library, its WebAssembly core
// and the English model are served from vendor/ on this site (no CDN), so the
// photo never leaves the phone.
//
// Receipts are long and narrow. Shrinking a whole one to OCR width would make
// the text too small, so the photo is scaled to a fixed width and then cut
// into strips at blank rows between lines of text, and the strips are read in
// order.

import Tesseract from "../vendor/tesseract/tesseract.esm.min.js";
import { swControl } from "./sw-ready.js";

const VENDOR = new URL("../vendor/tesseract/", import.meta.url).href;
const OCR_WIDTH = 1500;
const STRIP = 2200;

let workerPromise = null;
const onProgressRef = { fn: () => {} };

function getWorker(onProgress) {
  if (!workerPromise) {
    workerPromise = swControl().then(() => Tesseract.createWorker("eng", Tesseract.OEM.LSTM_ONLY, {
      workerPath: new URL("./tesseract-worker.js", import.meta.url).href,   // guard + vendor/tesseract/worker.min.js
      corePath: `${VENDOR}core/`,
      langPath: `${VENDOR}lang/`,
      workerBlobURL: false,
      gzip: true,
      logger: (m) => {
        if (m && typeof m.progress === "number" && typeof m.status === "string") onProgressRef.fn(m);
      },
    })).catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  onProgressRef.fn = onProgress || (() => {});
  return workerPromise;
}

/** Load a picked file into a bitmap-like source (EXIF rotation applied). */
export async function loadImage(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }
}

/**
 * Scale to OCR width, greyscale and stretch contrast (1% clipped each end):
 * thermal paper is low-contrast and photos are lit unevenly.
 */
function prepare(source) {
  const w = source.naturalWidth || source.width, hgt = source.naturalHeight || source.height;
  const scale = Math.min(OCR_WIDTH / w, 3);
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.min(30000, Math.round(hgt * scale));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = g;
    hist[g]++;
  }
  const n = d.length / 4, clip = n * 0.01;
  let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && (acc += hist[lo]) < clip) lo++;
  acc = 0;
  while (hi > 0 && (acc += hist[hi]) < clip) hi--;
  const span = Math.max(1, hi - lo);
  const ink = new Float64Array(c.height);
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.max(0, Math.min(255, ((d[i] - lo) / span) * 255));
    d[i] = d[i + 1] = d[i + 2] = g;
    ink[(i / 4 / c.width) | 0] += 255 - g;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, ink };
}

/** Cut points: every ~STRIP px, moved to the emptiest row in the 300 px above. */
export function cuts(ink, height, strip = STRIP) {
  const out = [0];
  while (height - out.at(-1) > strip) {
    const target = out.at(-1) + strip;
    let best = target, bestInk = Infinity;
    for (let y = target; y > target - 300; y--) if (ink[y] < bestInk) { bestInk = ink[y]; best = y; }
    out.push(best);
  }
  out.push(height);
  return out;
}

/**
 * Read one or more receipt photos (in order: top of the receipt first).
 * Returns { text, confidence }.
 */
export async function readReceipt(files, onProgress = () => {}) {
  const parts = [];
  let conf = 0, count = 0;
  for (let f = 0; f < files.length; f++) {
    const src = await loadImage(files[f]);
    const { canvas, ink } = prepare(src);
    src.close?.();
    const ys = cuts(ink, canvas.height);
    for (let s = 0; s < ys.length - 1; s++) {
      const piece = document.createElement("canvas");
      piece.width = canvas.width;
      piece.height = ys[s + 1] - ys[s];
      piece.getContext("2d").drawImage(canvas, 0, ys[s], canvas.width, piece.height, 0, 0, canvas.width, piece.height);
      const label = `Photo ${f + 1} of ${files.length}${ys.length > 2 ? `, part ${s + 1} of ${ys.length - 1}` : ""}`;
      const worker = await getWorker((m) => onProgress({ label, status: m.status, progress: m.progress }));
      // PSM 4: one column of text of varying sizes, which is what a receipt is.
      await worker.setParameters({ tessedit_pageseg_mode: "4", preserve_interword_spaces: "1", user_defined_dpi: "300" });
      const res = await worker.recognize(piece);
      parts.push(res.data.text || "");
      conf += res.data.confidence ?? 0;
      count++;
    }
  }
  return { text: parts.join("\n"), confidence: count ? Math.round(conf / count) : 0 };
}
