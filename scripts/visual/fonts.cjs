'use strict';

const assert = require('node:assert/strict');

const SERIF_FAMILIES = new Set([
  'ui-serif',
  'serif',
  'new york',
  'georgia',
  'times new roman',
  'times',
  'noto serif',
  'liberation serif',
  'dejavu serif',
  'cambria',
  'palatino',
  'baskerville',
  'garamond',
  'stix two text',
]);

const SANS_FAMILIES = new Set([
  'sans-serif',
  'ui-sans-serif',
  'system-ui',
  '-apple-system',
  'blinkmacsystemfont',
  'sf pro text',
  'sf pro display',
  'segoe ui variable text',
  'segoe ui',
  'arial',
  'helvetica',
  'helvetica neue',
  'roboto',
  'noto sans',
  'liberation sans',
  'dejavu sans',
  'inter',
]);

const MONO_FAMILIES = new Set([
  'monospace',
  'ui-monospace',
  'sf mono',
  'sfmono-regular',
  'cascadia mono',
  'menlo',
  'monaco',
  'consolas',
  'liberation mono',
  'dejavu sans mono',
  'noto sans mono',
  'courier new',
]);

function splitFontList(fontFamily) {
  return String(fontFamily || '')
    .split(',')
    .map(part => part.trim().replace(/^['"]|['"]$/g, '').toLowerCase())
    .filter(Boolean);
}

/**
 * Semantic font-stack classification: accurately distinguishes serif vs sans-serif vs mono
 * without relying on macOS-only family names like Georgia.
 */
function classifyFontStack(fontFamily) {
  const parts = splitFontList(fontFamily);
  if (!parts.length) return 'unknown';
  const first = parts[0];
  if (MONO_FAMILIES.has(first) || /\bmono\b/i.test(first)) return 'mono';
  if (SERIF_FAMILIES.has(first) || (/\bserif\b/i.test(first) && !/sans-serif/i.test(first))) return 'serif';
  if (SANS_FAMILIES.has(first) || /sans/i.test(first)) return 'sans';
  const last = parts[parts.length - 1];
  if (last === 'monospace') return 'mono';
  if (last === 'serif') return 'serif';
  if (last === 'sans-serif' || last === 'system-ui') return 'sans';
  return 'unknown';
}

function isSerifStack(fontFamily) {
  return classifyFontStack(fontFamily) === 'serif';
}

function isSansStack(fontFamily) {
  return classifyFontStack(fontFamily) === 'sans';
}

function isMonoStack(fontFamily) {
  return classifyFontStack(fontFamily) === 'mono';
}

/**
 * Browser-side helper snippet string for classifying fontFamily strings cleanly.
 */
const BROWSER_FONT_CLASSIFIER = `((ff) => {
  const parts = String(ff || '').split(',').map(p => p.trim().replace(/^['"]|['"]$/g, '').toLowerCase()).filter(Boolean);
  if (!parts.length) return 'unknown';
  const first = parts[0], last = parts[parts.length - 1];
  const serifSet = new Set(['ui-serif','serif','new york','georgia','times new roman','times','noto serif','liberation serif','dejavu serif','cambria']);
  const monoSet = new Set(['monospace','ui-monospace','sf mono','sfmono-regular','cascadia mono','menlo','monaco','consolas','liberation mono','dejavu sans mono','noto sans mono','courier new']);
  const sansSet = new Set(['sans-serif','ui-sans-serif','system-ui','-apple-system','blinkmacsystemfont','sf pro text','sf pro display','segoe ui variable text','segoe ui','arial','helvetica','helvetica neue','roboto','noto sans','liberation sans','dejavu sans','inter']);
  if (monoSet.has(first) || /\\bmono\\b/i.test(first)) return 'mono';
  if (serifSet.has(first) || (/\\bserif\\b/i.test(first) && !/sans-serif/i.test(first))) return 'serif';
  if (sansSet.has(first) || /sans/i.test(first)) return 'sans';
  if (last === 'monospace') return 'mono';
  if (last === 'serif') return 'serif';
  if (last === 'sans-serif' || last === 'system-ui') return 'sans';
  return 'unknown';
})`;

async function getRenderedFontsForSelector(call, selector) {
  const { root } = await call('DOM.getDocument', { depth: 0 });
  const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector });
  if (!nodeId) return [];
  const { fonts } = await call('CSS.getPlatformFontsForNode', { nodeId });
  return fonts.map(f => [f.familyName, f.glyphCount]);
}

/**
 * Mounts temporary reference spans styled with the project's real CSS font tokens
 * (--ciyu-font-serif, --ciyu-font-sans, --ciyu-font-mono) and inspects CDP platform fonts
 * so tests verify actual rendered glyphs against the runner's true OS fonts.
 */
async function probeReferenceFonts(call, run) {
  await run(`(() => {
    const old = document.getElementById('ciyu-font-ref-probe');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'ciyu-font-ref-probe';
    wrap.className = 'ciyu-ui cyu';
    wrap.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;';
    const specs = [
      ['serif', 'var(--ciyu-font-serif)', 'Experience sustainable resilience'],
      ['sans', 'var(--ciyu-font-sans)', 'Experience sustainable resilience'],
      ['mono', 'var(--ciyu-font-mono)', 'Experience 0123456789'],
      ['cjk', 'var(--ciyu-font-sans)', '可持续的韧性与经验'],
      ['ipa', 'var(--ciyu-font-mono)', '/ɪkˈspɪr.i.əns/'],
    ];
    for (const [id, ff, text] of specs) {
      const s = document.createElement('span');
      s.dataset.refKind = id;
      s.style.fontFamily = ff;
      s.textContent = text;
      wrap.appendChild(s);
    }
    document.body.appendChild(wrap);
  })()`);
  try {
    const out = {};
    for (const kind of ['serif', 'sans', 'mono', 'cjk', 'ipa']) {
      out[kind] = await getRenderedFontsForSelector(call, `#ciyu-font-ref-probe [data-ref-kind="${kind}"]`);
    }
    // Fail closed if runner lacks discernible serif/sans/cjk fonts
    assert.ok(out.serif.some(f => f[1] > 0), 'Runner environment failed to render serif reference glyphs');
    assert.ok(out.sans.some(f => f[1] > 0), 'Runner environment failed to render sans reference glyphs');
    assert.ok(out.mono.some(f => f[1] > 0), 'Runner environment failed to render mono reference glyphs');
    assert.ok(out.cjk.some(f => f[1] > 0), 'Runner environment failed to render CJK reference glyphs');
    const serifNames = new Set(out.serif.filter(f => f[1] > 0).map(f => f[0]));
    const sansNames = new Set(out.sans.filter(f => f[1] > 0).map(f => f[0]));
    const distinct = [...serifNames].some(n => !sansNames.has(n));
    assert.ok(distinct, `Runner lacks distinguishable serif vs sans fonts (serif=${[...serifNames]}, sans=${[...sansNames]})`);
    return out;
  } finally {
    await run(`document.getElementById('ciyu-font-ref-probe')?.remove(); void 0`);
  }
}

function assertRenderedMatchesReference(
  renderedFonts,
  refFonts,
  label,
  { requireGeorgiaOnDarwin = false, requireTimesNewRomanOnDarwin = false } = {}
) {
  assert.ok(Array.isArray(renderedFonts) && renderedFonts.some(f => f[1] > 0), `No rendered font glyphs for ${label}`);
  const refFamilies = new Set((refFonts || []).filter(f => f[1] > 0).map(f => f[0]));
  assert.ok(
    renderedFonts.some(f => f[1] > 0 && refFamilies.has(f[0])),
    `Rendered fonts for ${label} (${JSON.stringify(renderedFonts)}) do not match platform reference (${JSON.stringify(refFonts)})`
  );
  if (requireTimesNewRomanOnDarwin && process.platform === 'darwin') {
    assert.ok(
      renderedFonts.some(f => f[0] === 'Times New Roman' && f[1] > 0),
      `Expected Times New Roman rendered on macOS for ${label}, got ${JSON.stringify(renderedFonts)}`
    );
  }
  if (requireGeorgiaOnDarwin && process.platform === 'darwin') {
    assert.ok(
      renderedFonts.some(f => f[0] === 'Georgia' && f[1] > 0),
      `Expected Georgia rendered on macOS for ${label}, got ${JSON.stringify(renderedFonts)}`
    );
  }
}

module.exports = {
  splitFontList,
  classifyFontStack,
  isSerifStack,
  isSansStack,
  isMonoStack,
  BROWSER_FONT_CLASSIFIER,
  getRenderedFontsForSelector,
  probeReferenceFonts,
  assertRenderedMatchesReference,
};
