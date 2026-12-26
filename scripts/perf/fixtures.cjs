'use strict';

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const FIXED_NOW = 1_800_000_000_000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return +sorted[idx].toFixed(3);
}

function summarize(values) {
  if (!values.length) return { count: 0, p50: 0, p95: 0, max: 0, total: 0 };
  const total = values.reduce((a, b) => a + b, 0);
  return {
    count: values.length,
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    max: +Math.max(...values).toFixed(3),
    total: +total.toFixed(3),
  };
}

function getEnvInfo(extra = {}) {
  const mainPath = path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js');
  const cssPath = path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css');
  const hash = p => (fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : null);
  return {
    timestamp: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    release: os.release(),
    cpu: os.cpus()?.[0]?.model || 'unknown',
    cpuCores: os.cpus()?.length || 0,
    node: process.version,
    mainSha256: hash(mainPath),
    cssSha256: hash(cssPath),
    ...extra,
  };
}

function makeReviewCards(count, distribution = 'mixed', seed = 20261220) {
  const rand = mulberry32(seed);
  const prefixes = ['comp', 'cons', 'tran', 'pres', 'subs', 'inte', 'deve', 'resp', 'expr', 'eval', 'sust', 'resi', 'cohe', 'pers', 'enco', 'diver'];
  const cards = [];
  for (let i = 0; i < count; i++) {
    let term;
    let source;
    if (distribution === 'same-source') {
      const p = prefixes[Math.floor(rand() * prefixes.length)];
      term = `${p}word${i}`;
      source = 'Reading/UniformSourceNote.md';
    } else if (distribution === 'tail-skew') {
      term = i === count - 10 ? `zzzzunique${i}` : `compterm${i}`;
      source = 'Reading/UniformSourceNote.md';
    } else if (distribution === 'all-same') {
      term = `compterm${i}`;
      source = 'Reading/UniformSourceNote.md';
    } else {
      const p = prefixes[Math.floor(rand() * prefixes.length)];
      term = `${p}lex${i}`;
      source = `Reading/Note_${Math.floor(rand() * 32)}.md`;
    }
    const offsetSec = Math.floor(rand() * 86_400 * 7) + 60;
    const stability = +(1.2 + rand() * 12).toFixed(2);
    const difficulty = +(3.5 + rand() * 5).toFixed(2);
    const lastReview = FIXED_NOW - Math.floor((1 + rand() * 6) * 86_400_000);
    const reps = 1 + (i % 6);
    const lapses = i % 3 === 0 ? 1 : 0;
    cards.push({
      id: `perf-card-${distribution}-${i}`,
      term,
      translation: `释义 ${i}：表示在复杂语境下的稳定表达与关键用法。`,
      pronunciation: `/ˈpɜːr.f${i % 9}.ɪkt/`,
      partOfSpeech: ['n.', 'v.', 'adj.', 'adv.'][i % 4],
      context: `In academic discourse, the concept of ${term} demonstrates clear structural clarity.`,
      source,
      due: FIXED_NOW - offsetSec * 1000,
      created: FIXED_NOW - 86_400_000 * 14,
      fsrs: { stability, difficulty, reps, lapses, lastReview, lastDeltaStability: 0.4 },
      reviews: [{ at: FIXED_NOW - 86_400_000 * 2, grade: 'good' }],
    });
  }
  return cards;
}

function makeVocabItems(count, seed = 20261220) {
  const rand = mulberry32(seed);
  const longWords = [
    'pneumonoultramicroscopicsilicovolcanoconiosis',
    'counterrevolutionary',
    'disproportionately',
    'incomprehensibility',
    'unconstitutionally',
  ];
  const items = [];
  for (let i = 0; i < count; i++) {
    const isLong = i % 25 === 0;
    const word = isLong ? `${longWords[i % longWords.length]}-${i}` : `vocabulary_${i}`;
    const notePath = isLong
      ? `Courses/2026/AdvancedAcademicReading/Unit_${i % 12}/ExtremelyLongSourceNoteFilenameForStress_${i}.md`
      : `Notes/CET6_2026_${i % 20}.md`;
    items.push({
      id: `v-${i}`,
      word,
      phonetic: isLong ? '/ˌnjuː.mə.noʊˌʌl.trəˌmaɪ.krəˈskɒp.ɪk/' : `/vəˈkæb.${i % 9}/`,
      partOfSpeech: ['n.', 'vt.', 'adj.', 'adv.'][i % 4],
      meaningZh: isLong
        ? '极长中文释义用于验证真实高密度长列表滚动与多行截断排版稳定性，包含语境说明、近义区分与搭配提示。'
        : `常用核心词条释义 #${i}；用于验证真实生词本高密度渲染性能`,
      sourceSentence: `Sentence ${i}: researchers examined ${word} carefully.`,
      sourceNotePath: notePath,
      sourceNoteTitle: notePath.split('/').pop(),
      nextReviewLabel: i % 3 === 0 ? '今日待复习' : `${(i % 7) + 1} 天后复习`,
      dueToday: i % 3 === 0,
      createdAt: new Date(FIXED_NOW - Math.floor(rand() * 86_400_000 * 30)).toISOString(),
      searchableDetails: ['[C]', 'CET-6', `tag-${i % 15}`],
      audioClip: i % 5 === 0 ? { paperId: 'cet6-2026-06-1', paperTitle: '2026.06 六级第1套', startSec: 10, endSec: 18 } : undefined,
      isPlayingAudioClip: false,
      isSpeaking: false,
    });
  }
  return items;
}

function loadBuiltPluginVm() {
  const code = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const obsidian = {
    Plugin: class { constructor() { this.app = {}; this.manifest = { id: 'ciyu-study', version: '2.9.1' }; } },
    ItemView: class { constructor(leaf) { this.leaf = leaf; } },
    Modal: class {},
    PluginSettingTab: class {},
    FuzzySuggestModal: class {},
    MarkdownView: class {},
    TFile: class {},
    TFolder: class {},
    Notice: class {},
    Platform: { isMobile: false, isIosApp: false, isDesktop: true },
    normalizePath: p => String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, ''),
    requestUrl: async () => { throw new Error('unexpected network'); },
    loadPdfJs: async () => null,
    addIcon: () => {},
  };
  const exportsObj = {};
  const moduleObj = { exports: exportsObj };
  const sandbox = {
    module: moduleObj, exports: exportsObj,
    require: id => (id === 'obsidian' ? obsidian : require(id)),
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder,
    Uint8Array, ArrayBuffer, DataView, Blob, Response,
    DecompressionStream: globalThis.DecompressionStream,
    CompressionStream: globalThis.CompressionStream,
    crypto: globalThis.crypto,
    structuredClone,
  };
  vm.runInNewContext(
    code + '\n;globalThis.__PERF__ = { shapeFlowReviewQueue, cardMemoryMetrics, StudyView, CiyuPlugin, exportStudyDocument, buildStudyDocxAsync, ciyuZipCreateAsync, vmClone: s => JSON.parse(s) };',
    sandbox,
    { filename: 'main.js' }
  );
  return sandbox.__PERF__;
}

module.exports = {
  PROJECT_ROOT,
  FIXED_NOW,
  mulberry32,
  percentile,
  summarize,
  getEnvInfo,
  makeReviewCards,
  makeVocabItems,
  loadBuiltPluginVm,
};
