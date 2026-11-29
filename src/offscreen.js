const DEFAULT_SCALE = 4;
let workerPromise;

function getWorker() {
  const base = chrome.runtime.getURL('vendor/tesseract/');
  workerPromise ??= Tesseract.createWorker('eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    gzip: true,
    cacheMethod: 'none',
  }).then(async (w) => {
    await w.setParameters({ tessedit_pageseg_mode: '11', debug_file: '/dev/null' });
    return w;
  });
  return workerPromise;
}

async function variants(dataUrl, SCALE) {
  const img = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const canvas = document.createElement('canvas');
  canvas.width = img.width * SCALE;
  canvas.height = img.height * SCALE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const src = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const n = src.width * src.height;
  const gray = new Uint8ClampedArray(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const v = (src.data[i * 4] + src.data[i * 4 + 1] + src.data[i * 4 + 2]) / 3;
    gray[i] = v;
    hist[gray[i]]++;
  }
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) if ((acc += hist[v]) > n * 0.01) { lo = v; break; }
  acc = 0;
  for (let v = 255; v >= 0; v--) if ((acc += hist[v]) > n * 0.01) { hi = v; break; }
  const span = Math.max(1, hi - lo);
  const out = [];
  for (const mode of ['invert', 'threshold']) {
    const im = new ImageData(src.width, src.height);
    for (let i = 0; i < n; i++) {
      const g = Math.min(255, Math.max(0, ((gray[i] - lo) * 255) / span));
      const v = mode === 'invert' ? 255 - g : g > 110 ? 0 : 255;
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v;
      im.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
    out.push(canvas.toDataURL('image/png'));
  }
  return out;
}

async function scaled(dataUrl, SCALE) {
  const img = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const canvas = document.createElement('canvas');
  canvas.width = img.width * SCALE;
  canvas.height = img.height * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

async function ocrLines(w, crops) {
  const out = [];
  await w.setParameters({ tessedit_pageseg_mode: '7' });
  try {
    for (const crop of crops) {
      const { data } = await w.recognize(await scaled(crop.dataUrl, crop.scale || 3));
      out.push({ id: crop.id, text: (data.text || '').trim(), conf: data.confidence ?? 0 });
    }
  } finally {
    await w.setParameters({ tessedit_pageseg_mode: '11' });
  }
  return out;
}

async function ocr(crops) {
  const w = await getWorker();
  const results = [];
  const lineCrops = crops.filter((c) => c.mode === 'line');
  if (lineCrops.length) results.push(...(await ocrLines(w, lineCrops)));
  for (const crop of crops) {
    if (crop.mode === 'line') continue;
    const words = [];
    const lines = [];
    const SCALE = crop.scale || DEFAULT_SCALE;
    for (const img of await variants(crop.dataUrl, SCALE)) {
      const { data } = await w.recognize(img, {}, { blocks: true });
      for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) lines.push(l.text.trim());
      for (const b of data.blocks || [])
        for (const p of b.paragraphs)
          for (const l of p.lines)
            for (const wd of l.words)
              words.push({ text: wd.text, conf: wd.confidence, x0: wd.bbox.x0 / SCALE, y0: wd.bbox.y0 / SCALE, x1: wd.bbox.x1 / SCALE, y1: wd.bbox.y1 / SCALE });
    }
    results.push({ id: crop.id, words, lines });
  }
  return results;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.target !== 'offscreen') return false;
  if (msg.type === 'warm') {
    getWorker().then(() => reply({ ok: true }), (e) => reply({ error: String(e) }));
    return true;
  }
  if (msg.type !== 'ocr') return false;
  ocr(msg.crops)
    .then((results) => reply({ results }))
    .catch((e) => reply({ error: String(e) }));
  return true;
});
