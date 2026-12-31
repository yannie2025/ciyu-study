const assert = require('node:assert/strict');
const { readFileSync, existsSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { test } = require('node:test');

class TFile {
  constructor(p) {
    this.path = p;
    this.name = p.split('/').pop();
    this.basename = this.name.replace(/\.md$/, '');
    this.extension = 'md';
  }
}
class TFolder {
  constructor(p) {
    this.path = p;
    this.children = [];
  }
}

function loadRuntime() {
  const file = path.join(__dirname, '../dist/ciyu-study/main.js');
  const source = readFileSync(file, 'utf8');
  const obsidian = {
    Plugin: class {}, ItemView: class {}, Modal: class {}, PluginSettingTab: class {},
    FuzzySuggestModal: class {}, Notice: class {}, TFile, TFolder,
    normalizePath: p => p,
    requestUrl: (...args) => globalThis.requestUrl(...args),
  };
  const localRequire = createRequire(file);
  const requireMock = name => (name === 'obsidian' ? obsidian : localRequire(name));
  const module = { exports: {} };
  return new Function('require', 'module', 'process', source + `
    return {
      Plugin: module.exports, CiyuUI, entryFields, normalizeAudioClip, computeReviewForecast7d,
      shapeFlowReviewQueue, normalizeCardEncounters, clozeSentence,
      extractWordBankPosTags, analyzeBankedBlankCue, splitBankedParagraphSentences, Cet6StudyController,
      parseCustomDictionaryText, decodeWordMetaRecord, Dictionaries, initialData, localDay,
      compactWordWiseGloss, shouldAnnotateWordWise, analyzeEnglishNoteReadability,
      computeVocabMilestone, computeWeeklyInsightReport, findConfusableGroup, verifyMorphemeCoverage, LookupSession,
      markdownEntry, ankiTsv,
    };
  `)(requireMock, module, { platform: process.platform });
}

const runtime = loadRuntime();

test('word-meta.json.gz is bundled and decodes Collins stars & exam tags', async () => {
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  assert.ok(existsSync(path.join(distDir, 'dictionaries/word-meta.json.gz')), 'word-meta.json.gz must be bundled');

  const plugin = {
    manifest: { dir: distDir },
    settings: runtime.initialData({}).settings,
    app: {
      vault: {
        adapter: {
          readBinary: async p => readFileSync(p),
          read: async p => readFileSync(p, 'utf8'),
        },
      },
    },
  };
  const dicts = new runtime.Dictionaries(plugin);
  const expMeta = await dicts.getWordMeta('experience');
  assert.ok(expMeta, 'experience must have wordMeta');
  assert.ok(expMeta.collinsStar >= 4, 'experience must have >=4 Collins stars');
  assert.ok(expMeta.examTags.includes('牛津3000'), 'experience must include 牛津3000');

  const resMeta = await dicts.getWordMeta('resilience');
  assert.ok(resMeta, 'resilience must have wordMeta');
  assert.ok(resMeta.examTags.length > 0, 'resilience must include exam tags');
});

test('getWordOfDay returns deterministic daily entry for the same calendar date', async () => {
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  const plugin = {
    manifest: { dir: distDir },
    settings: runtime.initialData({}).settings,
    app: {
      vault: {
        adapter: {
          readBinary: async p => readFileSync(p),
          read: async p => readFileSync(p, 'utf8'),
        },
      },
    },
  };
  const dicts = new runtime.Dictionaries(plugin);
  const dayA1 = await dicts.getWordOfDay('2026-12-08');
  dicts._wordOfDayCache = null;
  const dayA2 = await dicts.getWordOfDay('2026-12-08');
  const dayB = await dicts.getWordOfDay('2026-12-09');
  assert.ok(dayA1 && dayA1.term && dayA1.meaningZh, 'Word of Day must have term & gloss');
  assert.equal(dayA1.term, dayA2.term, 'Same calendar date must yield identical Word of Day');
  assert.notEqual(dayA1.term, dayB.term, 'Different calendar dates should pick distinct words');
});

test('parseCustomDictionaryText parses JSON, MDX </> txt, and TSV formats cleanly', () => {
  const mdxSample = [
    'serendipity',
    '<i>n.</i> /ˌserənˈdɪpəti/ 意外发现珍奇事物的运气<br>机缘巧合',
    '</>',
    'ubiquitous',
    '<b>adj.</b> 无处不在的',
    '</>',
  ].join('\n');
  const mdxRes = runtime.parseCustomDictionaryText(mdxSample);
  assert.equal(mdxRes.format, 'mdx-txt');
  assert.equal(mdxRes.count, 2);
  assert.equal(mdxRes.entries.serendipity[0], 'ˌserənˈdɪpəti');
  assert.ok(mdxRes.entries.serendipity[1].includes('意外发现'), 'HTML tags stripped & meaning preserved');
  assert.ok(!mdxRes.entries.serendipity[1].includes('<i>'), 'HTML tags must be stripped');

  const jsonRes = runtime.parseCustomDictionaryText(JSON.stringify([
    { word: 'ephemeral', phonetic: 'ɪˈfemərəl', meaning: 'adj. 短暂的，转瞬即逝的' },
  ]));
  assert.equal(jsonRes.format, 'json');
  assert.equal(jsonRes.count, 1);
  assert.equal(jsonRes.entries.ephemeral[0], 'ɪˈfemərəl');

  const tsvRes = runtime.parseCustomDictionaryText('pragmatic\tpræɡˈmætɪk\tadj. 务实的；实用的\n');
  assert.equal(tsvRes.format, 'tsv');
  assert.equal(tsvRes.count, 1);
  assert.equal(tsvRes.entries.pragmatic[0], 'præɡˈmætɪk');
});

test('audioClip normalization & persistence on entryFields', () => {
  const valid = runtime.normalizeAudioClip({
    paperId: '202606-1',
    paperTitle: '2026 年 6 月六级真题 · 第 1 套',
    startSec: 12.345,
    endSec: 18.9,
    sentenceEn: 'Test sentence.',
  });
  assert.ok(valid);
  assert.equal(valid.startSec, 12.35);
  assert.equal(valid.endSec, 18.9);

  assert.equal(runtime.normalizeAudioClip({ paperId: '202606-1', startSec: 10, endSec: 5 }), null);
  assert.equal(runtime.normalizeAudioClip({ paperId: '', startSec: 1, endSec: 5 }), null);

  const entry = runtime.entryFields({
    term: 'resilience',
    translation: 'n. 韧性',
    audioClip: valid,
  });
  assert.deepEqual(entry.audioClip, valid);
});

test('computeReviewForecast7d buckets overdue + 7 days and flags >30 peak days', () => {
  const base = new Date(2026, 11, 8, 10, 0, 0).getTime(); // 2026-12-08 10:00 local
  const dayMs = 86_400_000;
  const cards = [];
  // 2 overdue + 1 due today -> day 0 count = 3
  cards.push({ due: base - 2 * dayMs });
  cards.push({ due: base - 3600_000 });
  cards.push({ due: base + 3600_000 });
  // 35 cards due in 2 days -> day 2 peak
  for (let i = 0; i < 35; i++) {
    cards.push({ due: base + 2 * dayMs });
  }
  const forecast = runtime.computeReviewForecast7d(cards, base);
  assert.equal(forecast.length, 7);
  assert.equal(forecast[0].isToday, true);
  assert.equal(forecast[0].count, 3);
  assert.equal(forecast[0].isPeak, false);
  assert.equal(forecast[2].count, 35);
  assert.equal(forecast[2].isPeak, true);
});

test('Word Wise rules skip mastered/basic words and analyzeEnglishNoteReadability audits long notes', () => {
  assert.equal(runtime.compactWordWiseGloss('adj. 可持续的，能长期维持的（环保）'), '可持续的');
  const cardMap = new Map([
    ['mastered', { term: 'mastered', fsrs: { stability: 30 } }],
    ['learning', { term: 'learning', fsrs: { stability: 3 } }],
  ]);
  const metaMap = {
    ubiquitous: [2, 8 | 16, 9800], // CET-6 + KY
    apple: [5, 1 | 2, 400],        // Basic zk + 5-star
  };
  assert.equal(runtime.shouldAnnotateWordWise('mastered', 'cet6', cardMap, metaMap), false, 'Mastered card must NOT be annotated');
  assert.equal(runtime.shouldAnnotateWordWise('learning', 'vocab', cardMap, metaMap), true, 'Unmastered vocab card must be annotated');
  assert.equal(runtime.shouldAnnotateWordWise('ubiquitous', 'cet6', cardMap, metaMap), true, 'CET-6 word annotated in cet6 mode');
  assert.equal(runtime.shouldAnnotateWordWise('ubiquitous', 'vocab', cardMap, metaMap), false, 'Non-vocab word skipped in vocab-only mode');
  assert.equal(runtime.shouldAnnotateWordWise('apple', 'cet4', cardMap, metaMap), false, 'Ultra-basic 5-star word skipped');

  assert.equal(runtime.analyzeEnglishNoteReadability('Too short note.', [], metaMap), null);
  const longNote = [
    '```js\nconst ubiquitous = 1;\n```',
    'Modern urban planners emphasize resilience and ubiquitous transit systems across growing metropolitan regions. '.repeat(6),
    'Learning strategies help students retain vocabulary over long horizons.',
  ].join('\n');
  const audit = runtime.analyzeEnglishNoteReadability(
    longNote,
    [{ term: 'learning', due: Date.now() - 1000, fsrs: { stability: 2 } }],
    metaMap,
    'notes/urban.md',
    'urban'
  );
  assert.ok(audit && audit.wordCount >= 40);
  assert.equal(audit.dueVocabCount, 1);
  assert.equal(audit.advancedNewCount, 1);
});

test('regression: findAnyPack / analyzeWordFamily / ensureSuggestIndex / missing custom pack never trigger network downloads', async () => {
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  let networkHits = 0;
  const prevRequestUrl = globalThis.requestUrl;
  globalThis.requestUrl = async () => {
    networkHits++;
    throw new Error('unexpected network download');
  };
  try {
    const settings = runtime.initialData({}).settings;
    settings.customDictionaryPacks = [
      { id: 'custom-missing-999', label: 'Missing Custom', count: 10, isCustom: true },
    ];
    settings.dictionaryPacks = ['common', 'custom-missing-999'];
    const plugin = {
      manifest: { dir: distDir },
      settings,
      app: {
        vault: {
          adapter: {
            readBinary: async p => readFileSync(p),
            read: async p => readFileSync(p, 'utf8'),
          },
        },
      },
    };
    const dicts = new runtime.Dictionaries(plugin);
    await assert.rejects(() => dicts.load('custom-missing-999'), /本地未找到自定义词库/u);
    const miss = await dicts.findAnyPack('xyznonexistentwordabc', '');
    assert.equal(miss, null);
    const fam = await dicts.analyzeWordFamily('sustainable');
    assert.ok(Array.isArray(fam.derivatives));
    const idx = await dicts.ensureSuggestIndex();
    assert.ok(idx.items.length > 1000);
    assert.equal(networkHits, 0, 'Offline dictionary fallbacks must never call requestUrl');
  } finally {
    globalThis.requestUrl = prevRequestUrl;
  }
});

test('CHANGELOG.md parses cleanly with v1.8.0 through v2.9.6 and matches manifest version', () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, '../manifest.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const versions = JSON.parse(readFileSync(path.join(__dirname, '../versions.json'), 'utf8'));
  const md = readFileSync(path.join(__dirname, '../CHANGELOG.md'), 'utf8');
  const parsed = runtime.CiyuUI.parseChangelogMarkdown(md);
  assert.equal(manifest.version, '2.9.6');
  assert.equal(pkg.version, '2.9.6');
  assert.equal(runtime.CiyuUI.CIYU_VERSION, '2.9.6');
  for (const v of [
    '1.8.0', '1.8.1', '1.8.2', '1.8.3', '1.8.4', '1.8.5', '1.8.6', '1.8.7',
    '1.8.8', '1.8.9', '1.8.10',
    '1.9.0', '1.9.1', '1.9.2', '1.9.3', '1.9.4', '1.9.5', '1.9.6', '1.9.7', '1.9.8', '1.9.9', '1.9.10',
    '2.0.0', '2.0.1', '2.0.2', '2.0.3', '2.0.4', '2.0.5', '2.0.6', '2.0.7', '2.0.8', '2.0.9', '2.0.10',
    '2.1.0', '2.1.1', '2.1.2', '2.1.3', '2.1.4', '2.1.5',
    '2.1.6', '2.1.7', '2.1.8', '2.1.9', '2.1.10',
    '2.2.0', '2.2.1', '2.2.2', '2.2.3', '2.2.4', '2.2.5', '2.2.6', '2.2.7', '2.2.8', '2.2.9', '2.2.10',
    '2.3.0', '2.3.1', '2.3.2', '2.3.3', '2.3.4', '2.3.5', '2.3.6', '2.3.7', '2.3.8', '2.3.9', '2.3.10',
    '2.4.0', '2.4.1', '2.4.2', '2.4.3', '2.4.4', '2.4.5', '2.4.6', '2.4.7', '2.4.8', '2.4.9', '2.4.10',
    '2.5.0', '2.5.1', '2.5.2', '2.5.3', '2.5.4', '2.5.5', '2.5.6', '2.5.7', '2.5.8', '2.5.9', '2.5.10',
    '2.6.0', '2.6.1', '2.6.2', '2.6.3', '2.6.4', '2.6.5', '2.6.6', '2.6.7', '2.6.8', '2.6.9', '2.6.10',
    '2.7.0', '2.7.1', '2.7.2', '2.7.3', '2.7.4', '2.7.5', '2.7.6', '2.7.7', '2.7.8', '2.7.9', '2.7.10',
    '2.8.0', '2.8.1', '2.8.2', '2.8.3', '2.8.4', '2.8.5', '2.8.6', '2.8.7', '2.8.8', '2.8.9', '2.8.10',
    '2.9.0', '2.9.1', '2.9.2', '2.9.3', '2.9.4', '2.9.5', '2.9.6',
  ]) {
    assert.equal(versions[v], manifest.minAppVersion, `versions.json must map ${v}`);
    const entry = parsed.find(item => item.version === v);
    assert.ok(entry && entry.highlights.length >= 1, `CHANGELOG.md must parse entry for v${v}`);
  }
  assert.equal(parsed[0].version, '2.9.6');
  assert.equal(runtime.CiyuUI.CIYU_CHANGELOG[0].version, manifest.version);

  // Popout cross-realm guard: zero instanceof Node/HTMLElement/Element across entire src/
  const srcDir = path.join(__dirname, '../src');
  const walkSrc = (dir) => {
    const out = [];
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkSrc(full));
      else if (ent.name.endsWith('.ts') || ent.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  const badInstanceOf = [];
  for (const fp of walkSrc(srcDir)) {
    if (fp.endsWith('changelog.ts')) continue;
    const txt = readFileSync(fp, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    if (/\binstanceof\s+(?:Node|HTMLElement|Element)\b/.test(txt)) {
      badInstanceOf.push(path.relative(srcDir, fp));
    }
  }
  assert.deepEqual(badInstanceOf, [], 'Popout cross-realm safety: entire src/ must use isDomNode/isDomElement instead of instanceof');
});

test('Obsidian native theme preset exists and compiled CSS meets Apple 120Hz zero-violation bar', () => {
  const obsTheme = runtime.CiyuUI.CIYU_COLOR_THEMES.find(t => t.id === 'obsidian');
  assert.ok(obsTheme && obsTheme.name.includes('Obsidian'), 'obsidian native theme preset must be registered');
  const css = readFileSync(path.join(__dirname, '../dist/ciyu-study/styles.css'), 'utf8');
  assert.equal((css.match(/!important/g) || []).length, 0, 'zero !important');
  assert.equal((css.match(/:has\(/g) || []).length, 0, 'zero :has(');
  assert.equal((css.match(/\.ciyu-ui\.ciyu-ui\.ciyu-ui/g) || []).length, 0, 'zero triple .ciyu-ui specificity hacks');
  assert.equal((css.match(/cubic-bezier\([^)]*(?:1\.[1-9]|-[0-9])/g) || []).length, 0, 'zero overshoot springs');
  assert.equal((css.match(/transition\s*:[^;]*\ball\b/g) || []).length, 0, 'zero transition: all');
  const sub12 = [...css.matchAll(/font-size\s*:\s*([0-9.]+)px/g)].filter(m => parseFloat(m[1]) < 12);
  assert.equal(sub12.length, 0, `zero sub-12px ant fonts (found: ${sub12.map(m => m[0]).join(', ')})`);
  // Design-system CI guard: non-token CSS must strictly use --ciyu-text-* & --ciyu-radius-* tokens
  const stylesDir = path.join(__dirname, '../src/ciyu-ui/styles');
  for (const fname of readdirSync(stylesDir)) {
    if (!fname.endsWith('.css') || fname === 'tokens.css') continue;
    const rawCss = readFileSync(path.join(stylesDir, fname), 'utf8');
    const rawPxFont = [...rawCss.matchAll(/font-size\s*:\s*([0-9]+(?:\.[0-9]+)?)px\b/g)].filter(m => parseFloat(m[1]) > 0);
    assert.equal(rawPxFont.length, 0, `${fname} must use --ciyu-text-* tokens instead of raw px font-size (found: ${rawPxFont.map(m => m[0]).slice(0, 5).join(', ')})`);
    const rawPxRad = [...rawCss.matchAll(/border-radius\s*:\s*([0-9]+(?:\.[0-9]+)?)px\b/g)].filter(m => parseFloat(m[1]) > 0);
    assert.equal(rawPxRad.length, 0, `${fname} must use --ciyu-radius-* tokens instead of raw px border-radius (found: ${rawPxRad.map(m => m[0]).slice(0, 5).join(', ')})`);
    const highRawZ = [...rawCss.matchAll(/z-index\s*:\s*(\d+)\b/g)].filter(m => Number(m[1]) >= 15);
    assert.equal(highRawZ.length, 0, `${fname} must use --ciyu-z-* tokens instead of raw high z-index >= 15 (found: ${highRawZ.map(m => m[0]).join(', ')})`);
  }
  assert.ok(css.includes('--ciyu-fs-caption'), 'canonical Apple Dynamic Type tokens must be present');
  assert.ok(css.includes('--ciyu-motion-fast'), 'canonical Apple motion tokens must be present');
  assert.ok(css.includes('Segoe UI Variable Text'), 'Windows 11 ClearType font stack must be present');
  assert.ok(css.includes('.mod-windows .ciyu-ui'), 'Windows/Linux ClearType & scrollbar polish must be present');
  assert.ok(css.includes('.ciyu-apple-disclosure'), 'Apple Settings disclosure panel styles must be present');
  assert.ok(css.includes('.ciyu-confirm-bar-actions'), 'Narrow sidebar confirm-bar action spacing must be present');
  assert.ok(css.includes('.ciyu-alt-peek-btn:disabled'), 'Alt-hover peek disabled saved state must be styled');
  assert.ok(css.includes('.ciyu-og-fs-backdrop.ciyu-reduced-transparency'), 'Star-map reduced-transparency fallback must be present');

  // Surgery A guard: zero undefined var(--ciyu-*) tokens & strictly unique ascending --ciyu-z-* ladder
  const tokensCss = readFileSync(path.join(__dirname, '../src/ciyu-ui/styles/tokens.css'), 'utf8');
  const zDefs = [...tokensCss.matchAll(/(--ciyu-z-[a-z-]+)\s*:\s*(\d+)/g)];
  const zSeen = new Map();
  for (const [, name, val] of zDefs) {
    assert.ok(!zSeen.has(name), `tokens.css must not duplicate ${name}`);
    zSeen.set(name, Number(val));
  }
  assert.ok(
    zSeen.get('--ciyu-z-sticky') < zSeen.get('--ciyu-z-dock') &&
    zSeen.get('--ciyu-z-dock') < zSeen.get('--ciyu-z-popover') &&
    zSeen.get('--ciyu-z-popover') < zSeen.get('--ciyu-z-modal') &&
    zSeen.get('--ciyu-z-modal') < zSeen.get('--ciyu-z-menu') &&
    zSeen.get('--ciyu-z-menu') < zSeen.get('--ciyu-z-modal-top') &&
    zSeen.get('--ciyu-z-modal-top') < zSeen.get('--ciyu-z-toast'),
    'tokens.css --ciyu-z-* ladder must be strictly ascending without collisions'
  );
  const definedVars = new Set();
  for (const m of css.matchAll(/(--ciyu-[a-z0-9-]+)\s*:/g)) definedVars.add(m[1]);
  const srcRoot = path.join(__dirname, '../src');
  const collectSrc = dir => {
    for (const ent of require('node:fs').readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) collectSrc(p);
      else if (/\.(ts|js|css)$/.test(ent.name)) {
        const txt = readFileSync(p, 'utf8');
        for (const m of txt.matchAll(/(--ciyu-[a-z0-9-]+)\s*[:'"]/g)) definedVars.add(m[1]);
      }
    }
  };
  collectSrc(srcRoot);
  const undefVars = [...new Set([...css.matchAll(/var\(\s*(--ciyu-[a-z0-9-]+)\s*(?:,|\))/g)].map(m => m[1]))]
    .filter(v => !definedVars.has(v));
  assert.deepEqual(undefVars, [], `zero undefined var(--ciyu-*) tokens allowed in compiled CSS`);
});

test('psychology engines: Flow Queue Shaping, Cross-Note Encounters Cloze, and Word Wise knownSet skip', () => {
  const now = Date.now();
  const day = 86_400_000;
  // 1. Flow Queue Shaping (Kivetz Goal-Gradient warmup + Kahneman Peak-End closer + Kornell Interleaving)
  const dueCards = [
    { id: 'hard-1', term: 'obfuscate', source: 'noteA.md', due: now - 4 * day, fsrs: { stability: 1, difficulty: 8, reps: 2, lapses: 1, lastReview: now - 5 * day } },
    { id: 'hard-2', term: 'obfuscation', source: 'noteA.md', due: now - 3 * day, fsrs: { stability: 1.2, difficulty: 7.5, reps: 2, lapses: 1, lastReview: now - 4 * day } },
    { id: 'mid-1', term: 'catalyst', source: 'noteB.md', due: now - 2 * day, fsrs: { stability: 4, difficulty: 5, reps: 3, lapses: 0, lastReview: now - 3 * day } },
    { id: 'easy-1', term: 'resilient', source: 'noteC.md', due: now - 1000, fsrs: { stability: 12, difficulty: 3.5, reps: 4, lapses: 0, lastReview: now - 1 * day } },
    { id: 'easy-2', term: 'lucid', source: 'noteD.md', due: now - 500, fsrs: { stability: 10, difficulty: 3.8, reps: 4, lapses: 0, lastReview: now - 1 * day } },
  ];
  const shaped = runtime.shapeFlowReviewQueue(dueCards, now);
  assert.equal(shaped.length, 5);
  assert.ok(['easy-1', 'easy-2'].includes(shaped[0].id), 'Warmup opener must pick a high-retrievability card');
  assert.ok(['easy-1', 'easy-2'].includes(shaped[4].id), 'Peak-End closer must reserve a high-retrievability card');
  // Middle should interleave noteA cards with noteB rather than clustering obfuscate/obfuscation back-to-back
  assert.equal(shaped[2].id, 'mid-1', 'Middle cards must interleave different source/stem');

  // 2. Cross-Note Contextual Diversity (Adelman et al. 2006) feeds Cloze Stage 2 rotation
  const multiCard = {
    term: 'resilient',
    context: 'Original anchor sentence with resilient materials.',
    fsrs: { stability: 8, difficulty: 4, reps: 3, lapses: 0, lastReview: now - day },
    encounters: [
      { sentence: 'Second note showed resilient coastal ecosystems.', source: 'notes/ecology.md', at: now },
      { sentence: 'Second note showed resilient coastal ecosystems.', source: 'notes/ecology.md', at: now + 1 }, // dup
    ],
  };
  const deduped = runtime.normalizeCardEncounters(multiCard.encounters);
  assert.equal(deduped.length, 1, 'Duplicate encounters must be deduplicated');
  const cloze = runtime.clozeSentence(multiCard, { preferVariation: true });
  assert.ok(cloze && cloze.sourceLabel.includes('ecology'), 'Stage 2 Cloze must rotate to user cross-note encounter');

  // 3. Word Wise knownSet immediately skips user-marked known words
  const metaMap = { ubiquitous: [2, 8 | 16, 9800] };
  assert.equal(runtime.shouldAnnotateWordWise('ubiquitous', 'cet6', new Map(), metaMap, new Set()), true);
  assert.equal(runtime.shouldAnnotateWordWise('ubiquitous', 'cet6', new Map(), metaMap, new Set(['ubiquitous'])), false);
});

test('CET-6 Banked Cloze helpers: offline POS extraction, 0ms grammar cues, and sentence splitting', () => {
  assert.deepEqual(runtime.extractWordBankPosTags('v. 适应；改编\nn. 改编本', 'adapt'), ['v.', 'n.']);
  assert.deepEqual(runtime.extractWordBankPosTags('', 'dramatically'), ['adv.']);
  assert.deepEqual(runtime.extractWordBankPosTags('', 'resilience'), ['n.']);

  const cueVerb = runtime.analyzeBankedBlankCue('Researchers aim to 〔26〕 long-term memory stability.', 26);
  assert.equal(cueVerb.targetPos, 'v.');
  const cueNoun = runtime.analyzeBankedBlankCue('The 〔27〕 of urban green roofs has expanded rapidly.', 27);
  assert.equal(cueNoun.targetPos, 'n.');
  const cueAdj = runtime.analyzeBankedBlankCue('The method became increasingly 〔28〕 among teachers.', 28);
  assert.equal(cueAdj.targetPos, 'adj.');
  const cuePrepAdj = runtime.analyzeBankedBlankCue('Students moved into 〔26〕 inquiry quickly.', 26);
  assert.equal(cuePrepAdj.targetPos, 'adj.');
  const cueAdv = runtime.analyzeBankedBlankCue('〔29〕, few students tracked their daily progress.', 29);
  assert.equal(cueAdv.targetPos, 'adv.');

  const sents = runtime.splitBankedParagraphSentences('Dr. Lin studied 〔26〕 habits. Yet 〔27〕 results varied in the U.S. cohort!');
  assert.equal(sents.length, 2);
  assert.ok(sents[0].includes('Dr. Lin') && sents[0].includes('〔26〕'));
  assert.ok(sents[1].includes('U.S. cohort'));
});

test('Bundled CET-6 & CET-4 reading translation packs decompress cleanly and support 1-click download & uninstall', async () => {
  const { gunzipSync } = require('node:zlib');
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  const cet6Gz = readFileSync(path.join(distDir, 'transcripts/cet6-reading-trans.json.gz'));
  const cet4Gz = readFileSync(path.join(distDir, 'transcripts/cet4-reading-trans.json.gz'));
  const cet6Data = JSON.parse(gunzipSync(cet6Gz).toString('utf8'));
  const cet4Data = JSON.parse(gunzipSync(cet4Gz).toString('utf8'));

  assert.equal(Object.keys(cet6Data.papers).length, 21, 'CET-6 reading translations must cover all 21 papers');
  assert.equal(Object.keys(cet4Data.papers).length, 21, 'CET-4 reading translations must cover all 21 papers');
  const sample = cet6Data.papers['202606-1'];
  assert.ok(sample && sample.banked.length >= 4 && sample.matching.length >= 10 && sample.careful.length === 2);
  assert.ok(sample.banked.join('').includes('〔26〕') && sample.banked.join('').includes('〔35〕'));

  // End-to-end controller download -> verify vault files -> 1-click uninstall -> verify cleanup
  const files = new Map();
  const vault = {
    getName: () => 'TestVault',
    getAbstractFileByPath: p => files.get(p) || null,
    create: async (p, _content) => {
      const f = new TFile(p);
      files.set(p, f);
      return f;
    },
    delete: async f => {
      files.delete(f.path);
    },
    adapter: {
      readBinary: async p => readFileSync(p),
      read: async p => readFileSync(p, 'utf8'),
    },
  };
  const plugin = {
    manifest: { dir: distDir },
    settings: runtime.initialData({}).settings,
    data: runtime.initialData({}),
    cards: [],
    lifecycle: { signal: { aborted: false } },
    app: { vault, workspace: { getLeavesOfType: () => [] } },
    ensureFolder: async () => {},
    refresh: () => {},
    refreshWideCet6Views: () => {},
  };
  const ctrl = new runtime.Cet6StudyController(plugin);
  assert.equal(ctrl.offlineReadingTransStats('cet6').installedCount, 0);
  await ctrl.batchDownloadReadingTranslations('cet6');
  assert.equal(ctrl.offlineReadingTransStats('cet6').installedCount, 21, 'all 21 CET-6 reading translation notes must be created');
  assert.ok(ctrl.readingTransDocCache.get('202606-1')?.matching?.length >= 10);

  await ctrl.batchUninstallReadingTranslations('cet6');
  assert.equal(ctrl.offlineReadingTransStats('cet6').installedCount, 0, '1-click uninstall must remove all 21 reading translation notes');
  assert.equal(ctrl.readingTransDocCache.has('202606-1'), false);

  // Per-section answer check, empty clear deletion, and reset preserving other graded sections
  const wsCbs = ctrl.examWorkspaceCallbacks(true);
  wsCbs.onAnswerObjective(26, 'J');
  wsCbs.onAnswerObjective(26, '');
  assert.equal(ctrl.userAnswers(ctrl.activePaperId).has(26), false, 'clearing single answer must delete key instead of storing empty string');
  wsCbs.onAnswerObjective(26, 'J');
  wsCbs.onAnswerObjective(36, 'D');
  wsCbs.onCheckReadingSection('banked');
  assert.deepEqual(ctrl.examWorkspaceProps(true).checkedSections, ['banked']);
  assert.equal(ctrl.examWorkspaceProps(true).graded, false, 'checking banked cloze must not grade whole paper');
  wsCbs.onResetReadingSection('banked');
  assert.deepEqual(ctrl.examWorkspaceProps(true).checkedSections, []);
  assert.equal(ctrl.userAnswers(ctrl.activePaperId).has(26), false, 'reset banked must clear blank 26');
  assert.equal(ctrl.userAnswers(ctrl.activePaperId).get(36), 'D', 'reset banked must preserve matching Q36');

  // Resetting one reading section after full-paper grading preserves other reading sections' graded highlight
  wsCbs.onSubmitGrading();
  assert.equal(ctrl.examWorkspaceProps(true).graded, true);
  wsCbs.onResetReadingSection('banked');
  assert.equal(ctrl.examWorkspaceProps(true).graded, false);
  const preserved = ctrl.examWorkspaceProps(true).checkedSections.slice().sort();
  assert.deepEqual(preserved, ['careful', 'matching']);
});

test('regression: optional dictionary pack download works with empty githubRepo, emits downloading refresh, and saves locally', async () => {
  const savedFiles = new Map();
  const refreshLog = [];
  const fakeDict = {};
  for (let i = 0; i < 120; i++) fakeDict[`word${i}`] = ['', `n. 释义${i}`];
  const fakeJson = JSON.stringify(fakeDict);
  const prevRequestUrl = globalThis.requestUrl;
  let fetchedUrl = '';
  globalThis.requestUrl = async ({ url }) => {
    fetchedUrl = url;
    return { status: 200, text: fakeJson };
  };
  try {
    const settings = runtime.initialData({}).settings;
    settings.githubRepo = '';
    const plugin = {
      manifest: { dir: '/tmp/ciyu-test-dict' },
      settings,
      refresh: panels => refreshLog.push(panels),
      commit: async (fn, panels) => {
        fn({ settings });
        refreshLog.push(panels);
      },
      app: {
        vault: {
          adapter: {
            readBinary: async () => { throw new Error('ENOENT'); },
            read: async () => { throw new Error('ENOENT'); },
            mkdir: async () => {},
            writeBinary: async (p, buf) => savedFiles.set(p, buf),
            write: async (p, text) => savedFiles.set(p, text),
          },
        },
      },
    };
    const dicts = new runtime.Dictionaries(plugin);
    await dicts.change('zk', 'add');
    assert.ok(fetchedUrl.includes('yannie2025/ciyu-study') && fetchedUrl.includes('dictionaries/zk.json'));
    assert.ok(settings.dictionaryPacks.includes('zk'), 'zk pack must be enabled after download');
    assert.ok(refreshLog.some(p => Array.isArray(p) && p.includes('dictionaries')), 'must refresh dictionaries UI');
    assert.ok(savedFiles.size >= 1, 'downloaded dictionary must be cached locally');
  } finally {
    globalThis.requestUrl = prevRequestUrl;
  }
});

test('Full Listening 1-Pass exam mode and full-track Paper scrubbing work end-to-end', async () => {
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  const settings = runtime.initialData({}).settings;
  const plugin = {
    manifest: { dir: distDir },
    settings,
    data: { mistakes: [] },
    cards: [],
    refresh: () => {},
    commit: async () => {},
    app: {
      vault: {
        getAbstractFileByPath: () => null,
        adapter: {
          readBinary: async p => readFileSync(p),
          read: async p => readFileSync(p, 'utf8'),
        },
      },
      workspace: { getLeavesOfType: () => [] },
    },
  };
  const ctrl = new runtime.Cet6StudyController(plugin);
  const paperId = '202606-1';
  const mockDoc = {
    paperId,
    title: '2026 年 6 月六级真题 · 第 1 套',
    audioUrl: 'https://example.invalid/cet6.mp3',
    listening: {
      directions: 'Directions',
      groups: [
        {
          id: 'grp-a1',
          section: 'A',
          sectionLabel: 'Section A',
          title: 'Conversation 1',
          questionRange: '1–4 题',
          startSec: 33,
          endSec: 165,
          segments: [],
          questions: [
            { number: 1, blockId: 'q1', stem: '', options: [{ key: 'A', text: 'Opt A' }], answerKey: 'A' },
          ],
        },
        {
          id: 'grp-c1',
          section: 'C',
          sectionLabel: 'Section C',
          title: 'Recording 1',
          questionRange: '16–18 题',
          startSec: 620,
          endSec: 840,
          segments: [],
          questions: [
            { number: 16, blockId: 'q16', stem: '', options: [{ key: 'B', text: 'Opt B' }], answerKey: 'B' },
          ],
        },
      ],
    },
  };
  ctrl.docCache.set(paperId, mockDoc);
  ctrl.activePaperId = paperId;
  ctrl.listeningSection = 'A';
  ctrl.listeningGroupId = 'grp-a1';
  ctrl.clipMode = 'group';
  ctrl.transcriptMode = 'bilingual';
  ctrl.audioRate = 1.25;
  ctrl.audioDuration = 1500;

  // 1. In Paper View, activeClipRange must be null so embedded audio & scrubber cover full track (0..1500)
  ctrl.subView = 'paper';
  assert.equal(ctrl.activeClipRange(paperId), null, 'Paper View must not clamp audio to Group 1');
  const wsCbs = ctrl.examWorkspaceCallbacks(true);
  wsCbs.onSeekEmbeddedAudio(700);
  assert.equal(ctrl.audioCurrentTime, 700, 'Paper View embedded scrubber seek must reach 700s');

  // 2. Starting Full Listening 1-Pass Mode enforces blind + 1x + full track and tracks live group
  ctrl.subView = 'listening';
  await ctrl.startFullListeningExam(paperId);
  assert.equal(ctrl.fullListeningExamMode, true);
  assert.equal(ctrl.clipMode, 'full');
  assert.equal(ctrl.transcriptMode, 'blind');
  assert.equal(ctrl.audioRate, 1);
  assert.equal(ctrl.activeClipRange(paperId), null);
  ctrl.seekAudio(700);
  assert.equal(ctrl.audioCurrentTime, 700);
  assert.equal(ctrl.fullListeningActiveGroupId, 'grp-c1', 'Live group tracker must hit Section C at 700s');
  const lp = ctrl.listeningProps(true);
  assert.equal(lp.fullExamMode, true);
  assert.equal(lp.fullExamActiveGroupId, 'grp-c1');

  // 3. Exiting Full Listening Mode restores prior intensive study settings
  ctrl.exitFullListeningExam();
  assert.equal(ctrl.fullListeningExamMode, false);
  assert.equal(ctrl.clipMode, 'group');
  assert.equal(ctrl.transcriptMode, 'bilingual');
  assert.equal(ctrl.audioRate, 1.25);

  // 4. Review jump from Full Listening Mode lands directly on chosen group in bilingual mode
  await ctrl.startFullListeningExam(paperId);
  ctrl.exitFullListeningExam({ reviewGroupId: 'grp-c1' });
  assert.equal(ctrl.fullListeningExamMode, false);
  assert.equal(ctrl.listeningSection, 'C');
  assert.equal(ctrl.listeningGroupId, 'grp-c1');
  assert.equal(ctrl.transcriptMode, 'bilingual');
});

test('Item 1 ruthless simplification: unified save default, 5 pure Apple themes, zero retired skin CSS & zero joke models', () => {
  // 1. archiveAutoAddVocab defaults to true
  const defaults = runtime.initialData({}).settings;
  assert.equal(defaults.archiveAutoAddVocab, true, 'archiveAutoAddVocab must default to true');

  // 2. Compiled CSS has 0 retired non-Apple skin selectors and 0 dead sticky result-footer selectors
  const css = readFileSync(path.join(__dirname, '../dist/ciyu-study/styles.css'), 'utf8');
  assert.equal(
    /data-ui-style="(powershell|geist|editorial|primer)"/.test(css),
    false,
    'Compiled CSS must not contain retired non-Apple UI skins'
  );
  assert.equal(
    /data-card-style="(powershell|geist|primer)"/.test(css),
    false,
    'Compiled CSS must not contain retired theme card styles'
  );
  assert.equal(
    css.includes('.ciyu-apple-result-footer'),
    false,
    'Compiled CSS must not contain dead duplicate sticky result footer rules'
  );

  // 3. Compiled main.js has zero joke fake models and only 5 pure Apple/Obsidian/Custom themes
  const mainJs = readFileSync(path.join(__dirname, '../dist/ciyu-study/main.js'), 'utf8');
  assert.equal(mainJs.includes('王者灵宝'), false, 'Production bundle must not contain joke model 王者灵宝');
  assert.equal(mainJs.includes('会说话的汤姆猫'), false, 'Production bundle must not contain joke model 会说话的汤姆猫');

  const themes = runtime.CiyuUI.CIYU_COLOR_THEMES;
  assert.deepEqual(
    themes.map((t) => t.id),
    ['system', 'obsidian', 'apple-light', 'apple-dark', 'custom'],
    'Theme catalog must stay focused on the 5 Apple/Obsidian/Custom presets'
  );
  // Legacy retired skin IDs gracefully map to apple-dark / apple-light without throwing
  const retiredDark = runtime.CiyuUI.resolveThemeColors('powershell-classic');
  assert.equal(retiredDark?.isDark, true);
  const retiredLight = runtime.CiyuUI.resolveThemeColors('pure-white');
  assert.equal(retiredLight?.isDark, false);
});

test('Item 2 retention engine: status bar pulse, configurable daily goal & ring celebration, warmup 5, exam countdown, and stale-day reset', () => {
  const defaults = runtime.initialData({}).settings;
  assert.equal(defaults.dailyGoalWords, 10);
  assert.equal(defaults.showStatusBarReminder, true);

  // Build a lightweight plugin instance with mock status bar
  const plugin = new runtime.Plugin();
  const futureDate = new Date(Date.now() + 30 * 86_400_000);
  const targetStr = `${futureDate.getFullYear()}-${String(futureDate.getMonth() + 1).padStart(2, '0')}-${String(futureDate.getDate()).padStart(2, '0')}`;
  const yesterdayTs = Date.now() - 86_400_000;
  const twoDaysAgoTs = Date.now() - 2 * 86_400_000;

  plugin.data = runtime.initialData({
    settings: { dailyGoalWords: 5, showStatusBarReminder: true, examTargetDate: targetStr },
    cards: [
      { id: 'c1', term: 'resilience', translation: '韧性', created: yesterdayTs, due: Date.now() + 2 * 86_400_000, reviews: [{ at: yesterdayTs, grade: 'good' }], fsrs: { stability: 1.2, difficulty: 5, reps: 1, lapses: 0 } },
      { id: 'c2', term: 'ubiquitous', translation: '无处不在的', created: twoDaysAgoTs, due: Date.now() + 10 * 86_400_000, reviews: [{ at: twoDaysAgoTs, grade: 'good' }], fsrs: { stability: 9.0, difficulty: 4, reps: 3, lapses: 0 } },
    ],
  });
  plugin.settings = plugin.data.settings;
  plugin.cards = plugin.data.cards;

  const statusEl = {
    hidden: false,
    textContent: '',
    dataset: {},
    title: '',
    setAttribute() {},
  };
  plugin.statusBarEl = statusEl;

  // 1. Streak at risk (2 days streak, 0 activity today) + exam countdown
  const hub1 = plugin.computeTodayHub();
  assert.equal(hub1.dailyGoalWords, 5);
  assert.equal(hub1.streakDays, 2);
  assert.equal(hub1.streakAtRisk, true);
  assert.ok(hub1.examDaysLeft >= 29 && hub1.examDaysLeft <= 31, 'examDaysLeft must reflect target exam date');

  plugin.updateStatusBar();
  assert.equal(statusEl.hidden, false);
  assert.equal(statusEl.dataset.state, 'streak');
  assert.ok(statusEl.textContent.includes('保 2 天连胜'), 'Status bar must nudge streak preservation');
  assert.ok(statusEl.title.includes('距考期'), 'Status bar tooltip must include exam countdown');

  // Toggle status bar off
  plugin.settings.showStatusBarReminder = false;
  plugin.updateStatusBar();
  assert.equal(statusEl.hidden, true);
  plugin.settings.showStatusBarReminder = true;

  // 2. pickWarmupCards orders higher-risk / sooner-due card first even when 0 cards are due
  assert.equal(plugin.dueCards().length, 0);
  const warmup = plugin.pickWarmupCards(5);
  assert.equal(warmup.length, 2);
  assert.equal(warmup[0].term, 'resilience', 'Warmup must prioritize lower-stability / sooner-due card');

  // 3. Daily goal ring closure celebrates once per day when reaching dailyGoalWords (5)
  assert.equal(plugin.maybeCelebrateDailyGoal(), false, 'Must not celebrate before reaching goal');
  const now = Date.now();
  for (let i = 0; i < 5; i++) {
    plugin.cards.push({ id: `t${i}`, term: `word${i}`, translation: '释义', created: now, due: now + 86_400_000, reviews: [] });
  }
  assert.equal(plugin.maybeCelebrateDailyGoal(), true, 'Must celebrate first time reaching daily goal');
  assert.equal(plugin.maybeCelebrateDailyGoal(), false, 'Must not repeat celebration on the same day');

  plugin.updateStatusBar();
  assert.equal(statusEl.dataset.state, 'clear');
  assert.ok(statusEl.textContent.includes('今日 5/5'), 'Status bar must reflect completed daily goal');
});

test('Item 3 craft polish: unified dock clearance token, zero nested double-blur scrims, dead CSS pruned, recursive CSS optimizer', () => {
  const css = readFileSync(path.join(__dirname, '../dist/ciyu-study/styles.css'), 'utf8');
  assert.ok(css.includes('--ciyu-dock-clearance'), 'Unified --ciyu-dock-clearance token must exist in compiled CSS');
  assert.equal(css.includes('.ciyu-action-row{'), false, 'Dead .ciyu-action-row must be pruned');
  assert.equal(css.includes('.ciyu-theme-expand-btn'), false, 'Dead .ciyu-theme-expand-btn must be pruned');
  assert.equal(css.includes('.ciyu-target-file-prefix'), false, 'Dead .ciyu-target-file-prefix must be pruned');

  // Verify backdrop scrims & scrollable mindmap drawer do not apply nested backdrop-filter
  assert.equal(
    /\.ciyu-rings-modal-backdrop\{[^}]*backdrop-filter:blur/.test(css),
    false,
    'Rings modal backdrop scrim must not double-blur'
  );
  assert.equal(
    /\.ciyu-cn-popover-backdrop\{[^}]*backdrop-filter:blur/.test(css),
    false,
    'Countability modal backdrop scrim must not double-blur'
  );
  assert.equal(
    /\.ciyu-og-drawer\{[^}]*backdrop-filter:blur/.test(css),
    false,
    'Scrollable mindmap drawer must not run per-frame backdrop-filter'
  );

  // Verify optimize-css recursively optimizes @container/@media and deduplicates exact duplicate rules
  const { optimizeMinifiedCss } = require(path.join(__dirname, '../scripts/optimize-css.cjs'));
  const sample = '.a{color:red}.b{padding:4px}.a{color:red}@media (min-width:1px){.c{margin:0}.c{margin:2px}}';
  const opt = optimizeMinifiedCss(sample);
  assert.equal(opt, '.b{padding:4px}.a{color:red}@media (min-width:1px){.c{margin:2px}}');
});

test('Final 4-Cut polish: zero regex lookbehinds across src/, onboarding & vocab milestones, exam score delta, tier-aware CSS shadow pruning', () => {
  // 1. Cut 1: Zero regex lookbehinds (?<= / (?<! anywhere in src/ (iOS <16.4 Safari safety)
  const srcRoot = path.join(__dirname, '../src');
  const lookbehindHits = [];
  function scanDir(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scanDir(full);
      else if (/\.(ts|js)$/.test(entry.name)) {
        const text = readFileSync(full, 'utf8');
        if (/\(\?<[=!]/.test(text)) lookbehindHits.push(path.relative(srcRoot, full));
      }
    }
  }
  scanDir(srcRoot);
  assert.deepEqual(lookbehindHits, [], `Found regex lookbehind in src/: ${lookbehindHits.join(', ')}`);

  // 2. Cut 2 & Cut 3: onboardingDone defaults to false; computeVocabMilestone tracks mastered tiers
  const init = runtime.initialData({});
  assert.equal(init.settings.onboardingDone, false, 'onboardingDone must default to false for fresh installs');

  const emptyMs = runtime.computeVocabMilestone([]);
  assert.equal(emptyMs.masteredCount, 0);
  assert.equal(emptyMs.currentTier, 0);
  assert.equal(emptyMs.nextTier, 10);
  assert.equal(emptyMs.pct, 0);

  const cards15 = Array.from({ length: 15 }, (_, idx) => ({
    id: `m${idx}`,
    term: `word${idx}`,
    fsrs: { stability: idx < 12 ? 9.5 : 1.0 },
    reviews: [],
  }));
  const ms12 = runtime.computeVocabMilestone(cards15);
  assert.equal(ms12.masteredCount, 12);
  assert.equal(ms12.totalCount, 15);
  assert.equal(ms12.currentTier, 10);
  assert.equal(ms12.nextTier, 30);
  assert.equal(ms12.pct, 10);

  const report = runtime.computeWeeklyInsightReport({ cards: cards15, mistakes: [] });
  assert.equal(report.milestone.masteredCount, 12);
  assert.equal(report.milestone.nextTier, 30);

  // 3. Cut 3: Exam 2nd-attempt score delta & personal best tracking
  const ctrl = new runtime.Cet6StudyController({
    settings: runtime.initialData({}).settings,
    app: { vault: { adapter: {} } },
    cards: [],
  });
  const mockPaperId = '202506-1';
  ctrl.docCache.set(mockPaperId, {
    listening: {
      groups: [
        { questions: [{ number: 1, answer: 'A' }, { number: 16, answer: 'B' }] },
      ],
    },
    bankedCloze: { questions: [{ number: 26, answer: 'C' }] },
    matching: { questions: [{ number: 36, answer: 'D' }] },
    carefulReading: { passages: [{ questions: [{ number: 46, answer: 'A' }] }] },
  });
  const ans = ctrl.userAnswers(mockPaperId);
  ans.set(1, 'A');   // +7.1
  ans.set(16, 'C');  // wrong
  ans.set(26, 'C');  // +3.55
  const s1 = ctrl.recordPaperScoreAttempt(mockPaperId);
  assert.ok(s1, 'First graded attempt must record score summary');
  assert.equal(s1.latestScore, 10.7);
  assert.equal(s1.attemptCount, 1);
  assert.equal(s1.deltaFromPrev, undefined);
  assert.equal(s1.isNewBest, false);

  // Simulate second attempt with higher score (avoid 2.5s dedup by shifting first timestamp)
  ctrl.paperScoreHistory.get(mockPaperId)[0].at -= 10_000;
  ans.set(16, 'B');  // +14.2
  ans.set(46, 'A');  // +14.2
  const s2 = ctrl.recordPaperScoreAttempt(mockPaperId);
  assert.equal(s2.latestScore, 39.1);
  assert.equal(s2.attemptCount, 2);
  assert.equal(s2.deltaFromPrev, 28.4);
  assert.equal(s2.isNewBest, true);
  assert.equal(s2.bestScore, 39.1);

  // 4. Cut 4: Tier-aware CSS shadowed declaration pruning (without elevating tier-1 specificity to tier-2: P2-01) & zero dead legacy classes
  const { optimizeMinifiedCss } = require(path.join(__dirname, '../scripts/optimize-css.cjs'));
  const shadowSample =
    '.ciyu-ui .ciyu-x{color:red;padding:8px}.ciyu-ui .ciyu-other{margin:0}.ciyu-ui.ciyu-ui .ciyu-x{color:blue}';
  assert.equal(
    optimizeMinifiedCss(shadowSample),
    '.ciyu-ui .ciyu-x{padding:8px}.ciyu-ui .ciyu-other{margin:0}.ciyu-ui.ciyu-ui .ciyu-x{color:blue}'
  );
  const compiledCss = readFileSync(path.join(__dirname, '../dist/ciyu-study/styles.css'), 'utf8');
  assert.equal(compiledCss.includes('.ciyu-action-btn'), false, 'Dead .ciyu-action-btn must be removed');
  assert.equal(compiledCss.includes('.ciyu-vocab-card'), false, 'Dead .ciyu-vocab-card must be removed');
  assert.equal(compiledCss.includes('.ciyu-onboarding-card'), true, 'New .ciyu-onboarding-card must be compiled');
  assert.equal(compiledCss.includes('.ciyu-paper-score-banner'), true, 'New .ciyu-paper-score-banner must be compiled');
  assert.equal(compiledCss.includes('.ciyu-milestone-bar-box'), true, 'New .ciyu-milestone-bar-box must be compiled');
  assert.equal(compiledCss.includes('.ciyu-mobile-pulse-pill'), true, 'New .ciyu-mobile-pulse-pill must be compiled');
});

test('Masterpiece Round 1 & 2: zero JSON.stringify in ResultCard/CiyuSidebar hot paths, IME guard, unified z-index & elevation tokens, touch hover & swipe CSS', () => {
  const resultCardSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/ResultCard.ts'), 'utf8');
  assert.equal(resultCardSrc.includes('JSON.stringify(props)'), false, 'ResultCard must not JSON.stringify full props on render');
  assert.equal(resultCardSrc.includes('JSON.stringify(nextProps)'), false, 'ResultCard must not JSON.stringify full props on update');
  assert.ok(resultCardSrc.includes('updateSpeechButton(liveSpeakBtn'), 'ResultCard must patch speaking state in-place');

  const lookupSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/LookupView.ts'), 'utf8');
  assert.ok(lookupSrc.includes('compositionstart') && lookupSrc.includes('isComposing'), 'LookupView must guard Chinese IME composition');

  const reviewSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/ReviewView.ts'), 'utf8');
  assert.ok(reviewSrc.includes('ciyu-swipe-stamp--good') && reviewSrc.includes('ciyu-flashcard--fly-out'), 'ReviewView must support physical swipe-to-rate');

  const css = readFileSync(path.join(__dirname, '../dist/ciyu-study/styles.css'), 'utf8');
  for (const tok of ['--ciyu-z-sticky', '--ciyu-z-dock', '--ciyu-z-popover', '--ciyu-z-modal', '--ciyu-z-menu', '--ciyu-z-toast', '--ciyu-elev-1', '--ciyu-elev-2', '--ciyu-elev-3']) {
    assert.ok(css.includes(tok), `Compiled CSS must define semantic token ${tok}`);
  }
  assert.ok(css.includes('focus-visible'), 'Compiled CSS must include keyboard :focus-visible ring');
  assert.ok(css.includes('ciyu-skeleton-shimmer'), 'Compiled CSS must include Apple shimmer skeleton keyframes');
  assert.ok(css.includes('ciyu-swipe-stamp--again'), 'Compiled CSS must include swipe-to-rate stamp styles');
  assert.ok(css.includes('ciyu-word-meta-strip--inline'), 'Compiled CSS must include single-row ResultCard metadata');
});

test('Masterpiece Round 3: offline confusables (40+ groups), Write-in-Place offline/range-guard, click-any-word micro-peek & FSRS incidental review', async () => {
  // 1. Offline confusable word groups + inflection handling
  const g1 = runtime.findConfusableGroup('affect');
  assert.ok(g1 && g1.items.some(x => x.word === 'effect'), 'affect must match effect confusable group');
  const g2 = runtime.findConfusableGroup('adapting');
  assert.ok(g2 && g2.matchedWord === 'adapt' && g2.items.length === 3, 'inflected adapting must match adapt/adopt/adept');
  const g3 = runtime.findConfusableGroup('economical');
  assert.ok(g3 && g3.items.some(x => x.word === 'economic'), 'economical must match economic group');
  assert.equal(runtime.findConfusableGroup('hello'), null, 'non-confusable word must return null');

  // 2. Write-in-Place editor translation (offline ZH -> EN + concurrent edit range safety)
  const plugin = new runtime.Plugin();
  plugin.data = runtime.initialData({});
  plugin.lifecycle = new AbortController();
  plugin.dictionaries = {
    searchByChinese: async q => (q === '责任' ? { items: [{ word: 'responsibility' }] } : { items: [] }),
    findAnyPack: async w => (w === 'resilience' ? { entry: { translation: 'n. 韧性，恢复力' } } : null),
  };
  let replaced = null;
  const mockEditor = {
    getSelection: () => '责任',
    getCursor: side => (side === 'from' ? { line: 0, ch: 0 } : { line: 0, ch: 2 }),
    getRange: () => '责任',
    replaceRange: (text, from, to) => { replaced = { text, from, to }; },
  };
  const okZh = await plugin.writeInPlaceTranslate(mockEditor);
  assert.equal(okZh, true);
  assert.equal(replaced.text, 'responsibility');

  // Concurrent edit guard: if editor range changed while awaiting model, refuse overwrite
  replaced = null;
  const staleEditor = {
    getSelection: () => 'resilience',
    getCursor: side => (side === 'from' ? { line: 0, ch: 0 } : { line: 0, ch: 10 }),
    getRange: () => 'something-else',
    replaceRange: (text, from, to) => { replaced = { text, from, to }; },
  };
  const okStale = await plugin.writeInPlaceTranslate(staleEditor);
  assert.equal(okStale, false, 'Must abort replacement if editor range was concurrently modified');
  assert.equal(replaced, null);

  // 3. Click-any-word micro-peek & FSRS incidental review compiled CSS + code hooks
  const css = readFileSync(path.join(__dirname, '../dist/ciyu-study/styles.css'), 'utf8');
  assert.ok(css.includes('.ciyu-inline-peek-bubble'), 'Compiled CSS must include click-any-word micro-peek bubble');
  assert.ok(/\.ciyu-inline-peek-bubble\{[^}]*container-type:normal/.test(css), 'Micro-peek bubble must reset container-type:normal to avoid 0px collapse');
  assert.ok(/\.ciyu-inline-peek-bubble\{[^}]*z-index:var\(--ciyu-z-menu/.test(css), 'Micro-peek bubble must sit above SelectionPopover (z-index 9998)');
  const domSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/dom.ts'), 'utf8');
  assert.ok(domSrc.includes('style.setProperty'), 'applyCssProps must apply standard CSS properties via style.setProperty');
  const rcSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/ResultCard.ts'), 'utf8');
  assert.ok(rcSrc.includes('root.contains(sel.anchorNode)'), 'ResultCard micro-peek click must NOT be blocked by external note text selection');
  assert.ok(css.includes('.ciyu-confusable-card'), 'Compiled CSS must include confusable distinction card');
  assert.ok(css.includes('.ciyu-incidental-popover'), 'Compiled CSS must include FSRS incidental review popover');
  assert.ok(css.includes('.ciyu-ww-ruby--incidental'), 'Compiled CSS must include incidental review underline');
});

test('Daily Ergonomics + 120Hz Smooth Listening Scrubber: 1-4 reorder, Space flow, A/S/R/C, select-all, auto-speak, right-click write-in-place, popover dblclick, banked cloze auto-advance & rAF glide', () => {
  // 1. ReviewView: 1=easy, 2=good, 3=hard, 4=again + Space reveal-then-good with 220ms guard
  const reviewSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/ReviewView.ts'), 'utf8');
  const easyIdx = reviewSrc.indexOf("key: 'easy'");
  const goodIdx = reviewSrc.indexOf("key: 'good'");
  const hardIdx = reviewSrc.indexOf("key: 'hard'");
  const againIdx = reviewSrc.indexOf("key: 'again'");
  assert.ok(easyIdx > 0 && easyIdx < goodIdx && goodIdx < hardIdx && hardIdx < againIdx, 'RATING_CONFIG must be ordered 1:easy, 2:good, 3:hard, 4:again');
  assert.ok(reviewSrc.includes('RATING_CONFIG[Number(e.key) - 1]') && reviewSrc.includes('Date.now() - revealedAt >= 220'), 'ReviewView must support 1-4 indexing and Spacebar reveal-then-good with 220ms anti-bounce guard');

  // 2. LookupView: first-click auto-select-all & A/S/R/C single-key hotkeys
  const lookupSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/LookupView.ts'), 'utf8');
  assert.ok(lookupSrc.includes('autoSelectOnMouseUp') && lookupSrc.includes('input.select()'), 'LookupView search input must auto-select-all on first focus');
  assert.ok(
    lookupSrc.includes("k === 'a'") &&
    lookupSrc.includes("k === 's'") &&
    lookupSrc.includes("k === 'r'") &&
    lookupSrc.includes("k === 'c'"),
    'LookupView must support A/S/R/C single-key result actions'
  );

  // 3. Optional autoSpeakOnLookup (default false) across core, settings-ui, SettingsView & LookupSession
  const d0 = runtime.initialData({});
  assert.equal(d0.settings.autoSpeakOnLookup, false, 'autoSpeakOnLookup must default to false');
  const settingsSpeechSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/settings/settings-appearance-speech.ts'), 'utf8');
  assert.ok(settingsSpeechSrc.includes('查词自动朗读') && settingsSpeechSrc.includes('onAutoSpeakOnLookupChange'), 'SettingsView speech pane must expose autoSpeakOnLookup toggle');
  const lookupSessionSrc = readFileSync(path.join(__dirname, '../src/lookup-session.js'), 'utf8');
  assert.ok(lookupSessionSrc.includes('autoSpeakOnLookup') && lookupSessionSrc.includes('_lastAutoSpokenTerm'), 'LookupSession must auto-speak words once when enabled');

  // 4. Editor right-click Write-in-Place + SelectionPopover dblclick full/mini toggle
  const mainSrc = readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  assert.ok(mainSrc.includes('词屿：原地译文替换'), 'Editor right-click menu must include 词屿：原地译文替换');
  const popoverSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/SelectionPopover.ts'), 'utf8');
  assert.ok(popoverSrc.includes("'dblclick'") && popoverSrc.includes('isCurrentlyMini'), 'SelectionPopover must support dblclick toggle between full card and mini-bar');

  // 5. Banked Cloze auto-advance in Cet6StudyController (works in both single & dual pane)
  const ctrl = new runtime.Cet6StudyController({
    app: { vault: { adapter: { exists: async () => false } }, workspace: {} },
    settings: {},
    data: runtime.initialData({}),
    refresh: () => {},
  });
  ctrl.activePaperId = 'cet6-mock-bc';
  ctrl.activeBankedNo = 26;
  ctrl.docCache.set('cet6-mock-bc', {
    bankedCloze: {
      questions: [
        { number: 26, answerKey: 'A' },
        { number: 27, answerKey: 'B' },
        { number: 28, answerKey: 'C' },
      ],
    },
  });
  ctrl.saveExamProgressDebounced = () => {};
  ctrl.notify = () => {};
  const examCbs = ctrl.examWorkspaceCallbacks();
  examCbs.onAnswerObjective(26, 'A');
  assert.equal(ctrl.activeBankedNo, 27, 'Answering blank 26 must auto-advance activeBankedNo to 27');
  examCbs.onAnswerObjective(28, 'C');
  assert.equal(ctrl.activeBankedNo, 27, 'Answering blank 28 when 27 is empty must wrap back to unanswered blank 27');

  // 6. Smooth 120Hz rAF visual progress bar animation in BOTH ListeningIntensiveView & ExamWorkspaceView
  const listeningSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/ListeningIntensiveView.ts'), 'utf8');
  assert.ok(listeningSrc.includes('syncScrubGlide') && listeningSrc.includes('stopScrubGlide') && listeningSrc.includes('requestAnimationFrame'), 'ListeningIntensiveView must use 120Hz rAF glide for smooth scrubber animation');
  const examSrc = readFileSync(path.join(__dirname, '../src/ciyu-ui/components/ExamWorkspaceView.ts'), 'utf8');
  assert.ok(examSrc.includes('syncEmbedScrubGlide') && examSrc.includes('stopEmbedScrubGlide') && examSrc.includes('requestAnimationFrame'), 'ExamWorkspaceView must use 120Hz rAF glide for smooth embedded scrubber animation');
  assert.ok(examSrc.includes('onAudioFocusOrPlaying') && examSrc.includes("callbacks.onToggleEmbeddedPlay?.()"), 'ExamWorkspaceView must support Space/ArrowLeft/ArrowRight keyboard control for embedded listening');
});

test('Offline Etymology Engine (roots-core.json.gz) & Anti-Hallucination Guards: resilience/salary/window/supervise + morpheme coverage', async () => {
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  const rootsGzPath = path.join(distDir, 'dictionaries', 'roots-core.json.gz');
  assert.ok(existsSync(rootsGzPath), 'roots-core.json.gz must be bundled in dist/ciyu-study/dictionaries/');

  const mockPlugin = {
    manifest: { id: 'ciyu-study', dir: distDir },
    settings: { dictionaryPacks: ['common', 'cet6'] },
    app: {
      vault: {
        configDir: '.obsidian',
        adapter: {
          readBinary: async (p) => {
            const rel = p.replace(/^.*?dictionaries\//, 'dictionaries/');
            return readFileSync(path.join(distDir, rel));
          },
          read: async (p) => {
            const rel = p.replace(/^.*?dictionaries\//, 'dictionaries/');
            return readFileSync(path.join(distDir, rel), 'utf8');
          },
          exists: async (p) => {
            const rel = p.replace(/^.*?dictionaries\//, 'dictionaries/');
            return existsSync(path.join(distDir, rel));
          },
        },
      },
    },
  };

  const dm = new runtime.Dictionaries(mockPlugin);

  // 1. Curated Latin root with allomorphs: resilience
  const res = await dm.analyzeWordEtymologyOffline('resilience');
  assert.ok(res && res.source === 'offline-curated' && res.verified === true, 'resilience must hit curated offline etymology');
  assert.equal(res.morphemes.length, 3);
  assert.equal(res.morphemes[1].form, 'sil-');
  assert.ok(res.morphemes[1].cognates && res.morphemes[1].cognates.some(c => c.word === 'salient' || c.word === 'result'), 'resilience root must hydrate real ECDICT cognates');
  assert.ok(res.chain.length >= 2 && res.memoryHook.includes('弹回'));

  // 2. Cultural etymology: salary
  const sal = await dm.analyzeWordEtymologyOffline('salary');
  assert.ok(sal && sal.etymologyType === 'single_root' && sal.morphemes[0].form === 'sal-');
  assert.ok(sal.morphemes[0].cognates.some(c => c.word === 'salad' || c.word === 'sauce'));

  // 3. Anti-forced-split compound guard: window (Old Norse vindr + auga, never Latin prefix)
  const win = await dm.analyzeWordEtymologyOffline('window');
  assert.ok(win && win.etymologyType === 'compound' && win.originLang.includes('古诺斯'));
  assert.equal(win.morphemes.some(m => m.role === 'prefix'), false, 'window must never be split with a fake Latin prefix');

  // 4. Core Latin root table lookup: supervise (super- + vis + -e)
  const sup = await dm.analyzeWordEtymologyOffline('supervise');
  assert.ok(sup && sup.source === 'offline-root' && sup.verified === true);
  assert.ok(sup.morphemes.some(m => m.role === 'root' && m.form === 'vis'));
  const visRoot = sup.morphemes.find(m => m.role === 'root');
  assert.ok(visRoot.cognates && visRoot.cognates.some(c => c.word === 'visible' || c.word === 'vision'));

  // 4b. Step 2.5 long-root & stem-recovery scanner + expanded 160-root table + formula memoryHook + LRU cache
  const con = await dm.analyzeWordEtymologyOffline('constructive');
  assert.ok(con && con.source === 'offline-root' && con.morphemes.some(m => m.role === 'root' && m.form === 'struct'), 'constructive must match struct root via long-root scanner');
  assert.equal(con.memoryHook.includes('点击词根积木'), false, 'memoryHook must use real morpheme formula instead of UI instructions');
  assert.ok(con.memoryHook.includes('→'), 'memoryHook must show formula arrow');
  const ctv = await dm.analyzeWordEtymologyOffline('controversial');
  assert.ok(ctv && ctv.source === 'offline-root' && ctv.morphemes.some(m => m.role === 'root' && m.form === 'vers'), 'controversial must match vert/vers root via stem recovery');
  const clud = await dm.analyzeWordEtymologyOffline('conclude');
  assert.ok(clud && clud.morphemes.some(m => m.role === 'root' && m.form === 'clud'), 'conclude must match newly added clud root');
  const ann = await dm.analyzeWordEtymologyOffline('annual');
  assert.ok(ann && ann.morphemes.some(m => m.role === 'root' && m.form === 'ann'), 'annual must match newly added ann root');
  const refl = await dm.analyzeWordEtymologyOffline('reflect');
  assert.ok(refl && refl.morphemes.some(m => m.role === 'root' && m.form === 'flect'), 'reflect must match newly added flect root');
  const conCached = await dm.analyzeWordEtymologyOffline('constructive');
  assert.equal(conCached.word, 'constructive', 'LRU cache hit must return identical word result');
  assert.equal(res.morphemes[1].meaningZh.includes('拉丁'), false, 'morpheme meaningZh must strip redundant parenthetical origin');

  // 5. Client-side anti-hallucination guard #1: verifyMorphemeCoverage
  assert.equal(
    runtime.verifyMorphemeCoverage('resilience', [{ form: 're-' }, { form: 'sil-' }, { form: '-ience' }]),
    true,
    'Valid morpheme breakdown must pass coverage check'
  );
  assert.equal(
    runtime.verifyMorphemeCoverage('window', [{ form: 'pro-' }, { form: 'spect-' }, { form: '-ion' }]),
    false,
    'Hallucinated unrelated morphemes must fail coverage check'
  );

  // 6. Compiled CSS includes all 9-upgrade .ciyu-etym-* classes
  const compiledCss = readFileSync(path.join(distDir, 'styles.css'), 'utf8');
  assert.ok(
    compiledCss.includes('.ciyu-etym-card')
    && compiledCss.includes('.ciyu-etym-brick--root')
    && compiledCss.includes('.ciyu-etym-tl-chip')
    && compiledCss.includes('.ciyu-etym-cognate-add')
    && compiledCss.includes('.ciyu-etym-legacy-collapse')
    && compiledCss.includes('.ciyu-etym-fallback'),
    'Compiled CSS must include upgraded etymology brick, cognate quick-add, timeline chip, collapse, and fallback styles'
  );

  // 7. End-to-end cognate quick-collect, atomic batch-collect, FSRS review protection, and zero dead persist/addVocabulary calls
  const uiCombinedSrc = ['ui.js', 'lookup-session.js', 'selection-popup.js', 'vocab-import.js']
    .map(f => readFileSync(path.join(__dirname, '../src', f), 'utf8')).join('\n');
  assert.equal(uiCombinedSrc.includes('addVocabulary('), false, 'UI modules must never call nonexistent addVocabulary()');
  const cet6CombinedSrc = ['cet6-catalog.js', 'cet6-props.js', 'cet6-audio.js', 'cet6-workspace-view.js']
    .map(f => readFileSync(path.join(__dirname, '../src', f), 'utf8')).join('\n');
  assert.equal(cet6CombinedSrc.includes('this.plugin.persist('), false, 'CET6 modules must use commit() instead of nonexistent persist()');

  const plugin = new runtime.Plugin();
  plugin.app = mockPlugin.app;
  plugin.manifest = mockPlugin.manifest;
  plugin.data = runtime.initialData({});
  plugin.pending = Promise.resolve();
  let commitCount = 0;
  plugin.loadData = async () => plugin.data;
  plugin.saveData = async () => { commitCount++; };
  plugin.refresh = () => {};
  plugin.updateStatusBar = () => {};
  plugin.maybeCelebrateDailyGoal = () => false;
  plugin.dictionaries = dm;

  const session = new runtime.LookupSession(plugin);
  session.morphemeAssist = { status: 'ready', items: [], etymology: res };
  const cbs = session.callbacks();

  // Single quick-collect via real plugin.addCard()
  await cbs.onQuickCollectCognate('salient', 'adj. 显著的');
  assert.equal(plugin.cards.length, 1, 'onQuickCollectCognate must add card to plugin.cards');
  assert.equal(plugin.cards[0].term, 'salient');

  // Atomic batch collect via real plugin.addCardsBatch() — must execute in 1 commit
  const commitsBeforeBatch = commitCount;
  await cbs.onBatchCollectCognates([
    { word: 'assault', meaningZh: 'n. 攻击' },
    { word: 'insult', meaningZh: 'n. 侮辱' },
    { word: 'salient', meaningZh: 'adj. 显著的' }, // duplicate must be skipped
  ]);
  assert.equal(plugin.cards.length, 3, 'onBatchCollectCognates must add 2 unique cognates');
  assert.equal(commitCount - commitsBeforeBatch, 1, 'onBatchCollectCognates must persist in a single atomic commit');

  // Newly collected card (zero reviews) can be removed via onRemoveCognate
  await cbs.onRemoveCognate('assault');
  assert.equal(plugin.cards.some(c => c.term === 'assault'), false, 'Newly collected cognate without reviews should be removable');

  // Card WITH FSRS review history must be protected against accidental deletion
  const salientCard = plugin.cards.find(c => c.term === 'salient');
  salientCard.reviews = [{ at: Date.now(), rating: 'good' }];
  await cbs.onRemoveCognate('salient');
  assert.equal(plugin.cards.some(c => c.term === 'salient'), true, 'Card with FSRS review history must NOT be silently deleted by cognate click');
});

test('Phase 1 cold-start slimming: countability-rules.json.gz lazy-loads cleanly and main.js drops inline bloat', async () => {
  const vm = require('node:vm');
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  const gzPath = path.join(distDir, 'dictionaries', 'countability-rules.json.gz');
  assert.ok(existsSync(gzPath), 'dist/ciyu-study/dictionaries/countability-rules.json.gz must be bundled');
  const gz = readFileSync(gzPath);
  const text = await new Response(
    new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const payload = JSON.parse(text);
  assert.ok(Object.keys(payload.curated || {}).length >= 110, 'countability-rules.json.gz must contain curated cn/un nouns');
  assert.ok(Object.keys(payload.uncountable || {}).length >= 70, 'countability-rules.json.gz must contain curated uncountable nouns');
  assert.ok(Object.keys(payload.exactPlurals || {}).length >= 85, 'countability-rules.json.gz must contain exact plural table');

  // Verify CHANGELOG.md is copied to dist and inline CIYU_CHANGELOG stays lean (<= 8 recent versions)
  assert.ok(existsSync(path.join(distDir, 'CHANGELOG.md')), 'dist/ciyu-study/CHANGELOG.md must be shipped alongside main.js');
  assert.ok(runtime.CiyuUI.CIYU_CHANGELOG.length >= 1 && runtime.CiyuUI.CIYU_CHANGELOG.length <= 8, 'Inline CIYU_CHANGELOG must stay lean');

  // Verify main.js does not inline old changelog entries or heavy countability tables
  const mainJs = readFileSync(path.join(distDir, 'main.js'), 'utf8');
  assert.ok(!mainJs.includes('把「塑料弹跳」请出房间'), 'main.js must not inline historical v1.8.x changelog prose');
  assert.ok(!mainJs.includes('She has rich experience in teaching.'), 'main.js must not inline CURATED_NOUN_COUNTABILITY prose');

  // Verify lazy hydration in a fresh VM without touching main.js
  const srcFiles = ['core.js', 'dictionaries.js'];
  const combined = srcFiles.map(f => readFileSync(path.join(__dirname, '../src', f), 'utf8')).join('\n')
    + '\nmodule.exports = { CURATED_NOUN_COUNTABILITY, CURATED_UNCOUNTABLE_NOUNS, EXACT_NOUN_PLURALS, ensureNounCountabilityRulesLoaded };';
  const mod = { exports: {} };
  const ctx = vm.createContext({
    module: mod,
    exports: mod.exports,
    require,
    console,
    URL,
    Buffer,
    Blob,
    Response,
    DecompressionStream,
    TextEncoder,
    TextDecoder,
    pluginDirectory: p => p.manifest.dir,
  });
  vm.runInContext(combined, ctx);
  assert.equal(Object.keys(mod.exports.CURATED_NOUN_COUNTABILITY).length, 0, 'Fresh cold-start countability table must start empty');
  const ok = await mod.exports.ensureNounCountabilityRulesLoaded({
    manifest: { id: 'ciyu-study', dir: distDir },
    app: {
      vault: {
        adapter: {
          readBinary: async p => readFileSync(p),
        },
      },
    },
  });
  assert.equal(ok, true);
  assert.ok(mod.exports.CURATED_NOUN_COUNTABILITY.experience);
  assert.ok(mod.exports.CURATED_UNCOUNTABLE_NOUNS.information);
  assert.equal(mod.exports.EXACT_NOUN_PLURALS.child, 'children');
});

test('Phase 2 modularity & 100% core strictNullChecks guard: zero monolith regressions and all delegated prototypes intact', () => {
  const strictCfg = JSON.parse(readFileSync(path.join(__dirname, '../tsconfig.core-strict.json'), 'utf8'));
  assert.equal(strictCfg.compilerOptions?.strictNullChecks, true, 'tsconfig.core-strict.json must keep strictNullChecks enabled');
  assert.ok(Array.isArray(strictCfg.include) && strictCfg.include.includes('src/*.js'), 'tsconfig.core-strict.json must cover 100% of src/*.js');

  const splitModules = [
    'lookup-session.js', 'selection-popup.js', 'vocab-import.js', 'ui.js',
    'cet6-catalog.js', 'cet6-props.js', 'cet6-audio.js', 'cet6-workspace-view.js',
    'main.js', 'word-wise-engine.js',
  ];
  for (const name of splitModules) {
    const fp = path.join(__dirname, '../src', name);
    assert.ok(existsSync(fp), `Split module src/${name} must exist`);
    const lineCount = readFileSync(fp, 'utf8').split('\n').length;
    assert.ok(lineCount <= 2500, `src/${name} must stay modular (<= 2500 lines, got ${lineCount})`);
  }

  // Verify compiled runtime preserves every delegated method on CiyuPlugin & Cet6StudyController
  for (const m of ['auditActiveNote', 'markWordWiseKnown', 'applyWordWisePostProcess', 'writeInPlaceTranslate', 'mountDesktopAltHoverPeek', 'renderDesktopAltHoverPeek']) {
    assert.equal(typeof runtime.Plugin.prototype[m], 'function', `CiyuPlugin.prototype.${m} must remain callable`);
  }
  for (const m of ['openExamModal', 'examBankProps', 'examWorkspaceProps', 'examWorkspaceCallbacks', 'listeningProps', 'listeningCallbacks', 'mistakesProps', 'mistakesCallbacks', 'safePlayAudio', 'downloadAudioOffline']) {
    assert.equal(typeof runtime.Cet6StudyController.prototype[m], 'function', `Cet6StudyController.prototype.${m} must remain callable`);
  }
});

test('Phase 3 CSS slimming & hot-path zero-JSON.stringify guards', () => {
  const { transformSync } = require('esbuild');
  const distDir = path.join(__dirname, '../dist/ciyu-study');
  const css = readFileSync(path.join(distDir, 'styles.css'), 'utf8');
  assert.ok(Buffer.byteLength(css) <= 450_000, `Compiled styles.css must stay slim (<= 450 KB, got ${Buffer.byteLength(css)} B)`);
  const parsed = transformSync(css, { loader: 'css', minify: false });
  assert.equal((parsed.warnings || []).length, 0, 'Optimized styles.css must have zero CSS syntax warnings');

  for (const deadCls of [
    '.ciyu-completion-ring',
    '.ciyu-hub-exam-pill',
    '.ciyu-hub-dot',
    '.ciyu-vocab-filter-pills',
    '.ciyu-vocab-sort-btn',
    '.ciyu-exam-bank-notice-close',
    '.ciyu-exam-bank-notice-lead',
    '.ciyu-transcript-meta-tools',
    '.ciyu-paper-card',
    '.ciyu-paper-passage',
  ]) {
    assert.equal(css.includes(deadCls), false, `Dead CSS class ${deadCls} must stay pruned`);
  }

  for (const hotFile of [
    'src/ciyu-ui/glass.ts',
    'src/cet6-workspace-view.js',
  ]) {
    const src = readFileSync(path.join(__dirname, '..', hotFile), 'utf8');
    assert.equal(src.includes('JSON.stringify('), false, `Hot-path file ${hotFile} must avoid JSON.stringify allocations`);
  }
  const uiSrc = readFileSync(path.join(__dirname, '../src/ui.js'), 'utf8');
  const uiAuditFn = uiSrc.slice(uiSrc.indexOf('ensureActiveNoteAudit()'), uiSrc.indexOf('getViewType()'));
  const uiPropsFn = uiSrc.slice(uiSrc.indexOf('  props() {'), uiSrc.indexOf('  cardById('));
  assert.equal(uiAuditFn.includes('JSON.stringify('), false, 'StudyView.ensureActiveNoteAudit must avoid JSON.stringify');
  assert.equal(uiPropsFn.includes('JSON.stringify('), false, 'StudyView.props must avoid JSON.stringify on every render');
  const lookupSrc = readFileSync(path.join(__dirname, '../src/lookup-session.js'), 'utf8');
  const wordMetaFn = lookupSrc.slice(lookupSrc.indexOf('async loadWordMetaFor('), lookupSrc.indexOf('async loadNounCountability('));
  assert.equal(wordMetaFn.includes('JSON.stringify('), false, 'LookupSession.loadWordMetaFor must avoid JSON.stringify equality checks');

  // Whole-repo security compliance: zero .innerHTML assignments across all src/ files
  const walkSrc = (dir) => {
    const out = [];
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkSrc(full));
      else if (ent.name.endsWith('.ts') || ent.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  const badInnerHtml = [];
  for (const fp of walkSrc(path.join(__dirname, '../src'))) {
    if (fp.endsWith('changelog.ts')) continue;
    const stripped = readFileSync(fp, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    if (/\.innerHTML\s*=/.test(stripped)) badInnerHtml.push(path.relative(path.join(__dirname, '../src'), fp));
  }
  assert.deepEqual(badInnerHtml, [], `Whole src/ must have zero .innerHTML assignments (found: ${badInnerHtml.join(', ')})`);
});

test('Unified phonetic /.../ formatting across UI components, Markdown archive & Anki export', () => {
  const fmt = runtime.CiyuUI.formatPhonetic;
  assert.equal(fmt("ә'bændәn"), "/ә'bændәn/");
  assert.equal(fmt('/rɪˈzɪliəns/'), '/rɪˈzɪliəns/');
  assert.equal(fmt('//rɪˈzɪliəns//'), '/rɪˈzɪliəns/');
  assert.equal(fmt('[rɪˈzɪliəns]'), '[rɪˈzɪliəns]');
  assert.equal(fmt('美 /kəˈrɪə/ 英 /kəˈrɪə/'), '美 /kəˈrɪə/ 英 /kəˈrɪə/');
  assert.equal(fmt(''), '');

  const md = runtime.markdownEntry({
    term: 'abandon',
    pronunciation: "ә'bændәn",
    partOfSpeech: 'vt.',
    translation: '放弃',
  });
  assert.ok(md.includes("- **音标**：/ә'bændәn/"), `markdownEntry must wrap bare IPA in /.../ (got: ${md})`);

  const mdAlready = runtime.markdownEntry({
    term: 'resilience',
    pronunciation: '/rɪˈzɪliəns/',
    partOfSpeech: 'n.',
    translation: '韧性',
  });
  assert.ok(mdAlready.includes('- **音标**：/rɪˈzɪliəns/') && !mdAlready.includes('//rɪˈzɪliəns//'), 'markdownEntry must not double-slash existing /.../');

  const tsv = runtime.ankiTsv([{ term: 'abandon', pronunciation: "ә'bændәn", translation: '放弃' }]);
  assert.ok(tsv.includes("<b>音标</b>：/ә&#39;bændәn/"), `ankiTsv must wrap bare IPA in /.../ (got: ${tsv})`);

  for (const rel of [
    'src/ciyu-ui/components/VocabularyView.ts',
    'src/ciyu-ui/components/ReviewView.ts',
    'src/ciyu-ui/components/ArchiveView.ts',
    'src/ciyu-ui/components/SelectionPopover.ts',
    'src/ciyu-ui/components/VocabularyQuickImportModal.ts',
    'src/ciyu-ui/components/ResultCard.ts',
    'src/ciyu-ui/components/LookupView.ts',
  ]) {
    const src = readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(src.includes('formatPhonetic('), `${rel} must format phonetics via unified formatPhonetic()`);
  }
  const ipadSrc = readFileSync(path.join(__dirname, '../src/ipad-pencil.js'), 'utf8');
  assert.ok(ipadSrc.includes('formatPhoneticDisplay(phonetic)'), 'ipad-pencil.js peek card must format phonetics via formatPhoneticDisplay()');
});

test('v2.7.7–v2.7.8 final craft guards: 100% ALL icon-button aria-label, reduced-transparency fallbacks, reduced-motion scrolls & Popout-safe rAF', () => {
  const walkTs = (dir) => {
    const out = [];
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkTs(full));
      else if (ent.name.endsWith('.ts')) out.push(full);
    }
    return out;
  };
  const uiTsFiles = walkTs(path.join(__dirname, '../src/ciyu-ui'));

  // 1. Variable-anchored check: EVERY icon-only <button> (any class name) in src/ciyu-ui/ must declare aria-label
  const missingAria = [];
  for (const fp of uiTsFiles) {
    const lines = readFileSync(fp, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      const m = /const\s+(\w+)\s*=\s*el\(\s*['"]button['"]/.exec(line);
      if (!m) return;
      const v = m[1];
      const callChunk = lines.slice(idx, idx + 6).join(' ');
      const endIdx = callChunk.indexOf(');');
      const callExpr = endIdx >= 0 ? callChunk.slice(0, endIdx) : callChunk;
      const open = callExpr.indexOf('el(') + 3;
      let depth = 0, commas = 0, inStr = null;
      for (let k = open; k < callExpr.length; k++) {
        const c = callExpr[k];
        if (inStr) { if (c === '\\') k++; else if (c === inStr) inStr = null; continue; }
        if (c === '\'' || c === '"' || c === '`') { inStr = c; continue; }
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') depth--;
        else if (c === ',' && depth === 0) commas++;
      }
      if (commas >= 2) return;
      const blk = lines.slice(idx, Math.min(lines.length, idx + 20)).join('\n');
      const vLines = lines.slice(idx, Math.min(lines.length, idx + 22)).filter(x => x.includes(v)).join('\n');
      const hasIcon = new RegExp(`\\b${v}\\.(?:appendChild|append)\\([^;]*createIcon\\(`).test(blk);
      const hasText =
        new RegExp(`\\b${v}\\.textContent\\s*=`).test(vLines) ||
        new RegExp(`\\b${v}\\.append\\([^;]*(?:el\\(\\s*['"]span|['"][^'"]+['"])`).test(blk) ||
        new RegExp(`\\b${v}\\.appendChild\\([^;]*el\\(\\s*['"]span`).test(blk);
      const hasAria = new RegExp(`\\b${v}\\.setAttribute\\(\\s*['"]aria-label['"]`).test(vLines);
      if (hasIcon && !hasText && !hasAria) {
        missingAria.push(`${path.relative(path.join(__dirname, '..'), fp)}:${idx + 1} (${v})`);
      }
    });
  }
  assert.deepEqual(missingAria, [], `Every icon-only button across src/ciyu-ui/ must set aria-label (missing: ${missingAria.join(', ')})`);

  // 2. Compiled styles.css must include reduced-transparency solid fallbacks for all 7 overlays (direct or :is()-factored) & dynamic jumper fade
  const css = readFileSync(path.join(__dirname, '../dist/ciyu-study/styles.css'), 'utf8');
  for (const rx of [
    /\.ciyu-reduced-transparency[^}]*\.ciyu-cn-popover/,
    /\.ciyu-reduced-transparency[^}]*\.ciyu-rings-modal-card/,
    /\.ciyu-reduced-transparency[^}]*\.ciyu-shortcuts-overlay/,
    /\.ciyu-reduced-transparency[^}]*\.ciyu-palette-overlay/,
    /\.ciyu-reduced-transparency[^}]*\.ciyu-pencil-peek/,
    /\.ciyu-reduced-transparency[^}]*\.ciyu-range-action-bar/,
    /\.ciyu-reduced-transparency[^}]*\.ciyu-ipad-dock-bar/,
    /\.ciyu-paper-jumper\[data-fade-right=true\]/,
    /\.ciyu-paper-jumper\[data-fade-left=true\]/,
  ]) {
    assert.match(css, rx, `Compiled styles.css must match ${rx}`);
  }
  const baseCss = readFileSync(path.join(__dirname, '../src/ciyu-ui/styles/base.css'), 'utf8');
  assert.ok(
    baseCss.includes('-webkit-backdrop-filter: blur(0.6px) saturate(185%) contrast(1.04) brightness(1.02);'),
    'base.css liquid lens drag rule must include -webkit-backdrop-filter for Safari/WKWebView'
  );

  // 3. Zero hardcoded behavior: 'smooth' across src/ciyu-ui/ & runtime scrollBehaviorFor respects reducedMotion
  const badSmooth = [];
  for (const fp of uiTsFiles) {
    if (fp.endsWith('/dom.ts')) continue;
    const src = readFileSync(fp, 'utf8');
    if (/behavior\s*:\s*['"]smooth['"]/.test(src)) {
      badSmooth.push(path.relative(path.join(__dirname, '..'), fp));
    }
  }
  assert.deepEqual(badSmooth, [], `All programmatic scrolls must use scrollBehaviorFor() instead of hardcoded smooth (found: ${badSmooth.join(', ')})`);
  assert.equal(runtime.CiyuUI.scrollBehaviorFor({ closest: () => ({ dataset: { reducedMotion: 'true' } }) }), 'auto');
  assert.equal(runtime.CiyuUI.scrollBehaviorFor({ closest: () => ({ dataset: { reducedMotion: 'false' }, classList: { contains: () => false } }) }), 'smooth');

  // 4. Zero direct window.requestAnimationFrame inside src/ciyu-ui/components/ (except ListeningRingsModal targetWin fallback)
  const badWinRaf = [];
  for (const fp of walkTs(path.join(__dirname, '../src/ciyu-ui/components'))) {
    if (fp.endsWith('ListeningRingsModal.ts')) continue;
    const src = readFileSync(fp, 'utf8');
    if (/window\.requestAnimationFrame/.test(src)) {
      badWinRaf.push(path.relative(path.join(__dirname, '..'), fp));
    }
  }
  assert.deepEqual(badWinRaf, [], `UI components must use Popout-safe scheduleFrame() instead of window.requestAnimationFrame (found: ${badWinRaf.join(', ')})`);
});
