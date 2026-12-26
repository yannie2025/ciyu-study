'use strict';

/**
 * Browser-side metric extractor for host-fidelity checks (readability, real alpha-composited
 * contrast, font classification, overflow, and interactive focus visibility).
 */
const MEASURE_HOST_PAGE_FN = `(tab) => {
  const box = tab === 'listening' ? work : side;
  const targetSel = '.ciyu-' + ({
    lookup: 'headword',
    vocabulary: 'vocab-word',
    review: 'cloze-sentence',
    listening: 'segment-en',
  }[tab]);
  const text = box.querySelector(targetSel);
  if (!text) throw new Error('Missing host target ' + targetSel);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const rgb = s => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data); };
  const lum = a => a.slice(0, 3).map(c => c / 255).reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
  const merge = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] / 255 + b[i] * (1 - a[3] / 255));

  const layers = [];
  let opacity = 1;
  for (let el = text; el; el = el.parentElement) {
    const s = st(el);
    opacity *= +s.opacity;
    const b = rgb(s.backgroundColor);
    layers.push(b);
    if (b[3] === 255) break;
  }
  if (!layers.length || layers[layers.length - 1][3] !== 255) {
    layers.push(document.body.classList.contains('theme-dark') ? [26, 28, 32, 255] : [255, 255, 255, 255]);
  }
  const bg = layers.reverse().reduce((a, b) => merge(b, a), [0, 0, 0]);
  const fgRaw = rgb(st(text).color);
  fgRaw[3] *= opacity;
  const fg = merge(fgRaw, bg);
  const l1 = lum(fg), l2 = lum(bg);
  const contrast = +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(3);

  return {
    width: r(box).width,
    over: box.scrollWidth - box.clientWidth,
    font: st(text).fontSize,
    ff: st(text).fontFamily,
    color: st(text).color,
    contrast,
    visible: r(text).height > 0 && r(text).width > 0,
    leaks: leaks(box),
  };
}`;

module.exports = { MEASURE_HOST_PAGE_FN };
