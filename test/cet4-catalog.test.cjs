const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const project = path.join(__dirname, '..');
const distDir = path.join(project, 'dist', 'ciyu-study');

function loadCetContext() {
  const srcFiles = ['core.js', 'cet6-timings.js', 'cet6-parser.js', 'cet6-alignment.js', 'cet6-catalog.js'];
  const combined = srcFiles
    .map(f => fs.readFileSync(path.join(project, 'src', f), 'utf8'))
    .join('\n') + '\nmodule.exports = { CET4_CATALOG, CET6_CATALOG, ALL_EXAM_CATALOG, examCatalogFor, findExamPaper, examLevelOf, cet6VaultPaths, parseCet6PaperStructured, formatCet6Paper, parseTranscriptMarkdownIntoSegments, applyExactSentenceTimingsForGroup, Cet6StudyController };';
  const mod = { exports: {} };
  const ctx = vm.createContext({
    module: mod,
    exports: mod.exports,
    require,
    console,
    URL,
    TextEncoder,
    TextDecoder,
    DOMParser: undefined,
    CET6_SAMPLE: { basename: 'sample' },
    TFile: class TFile {},
    TFolder: class TFolder {},
    ItemView: class ItemView {},
    Modal: class Modal {},
    Notice: class Notice {},
    normalizePath: p => p,
    requestUrl: async () => ({ status: 200, text: '' }),
  });
  vm.runInContext(combined, ctx);
  return mod.exports;
}

test('CET-4 catalog provides 18 papers (2023-12 to 2026-06) with isolated vault paths and IDs', () => {
  const api = loadCetContext();
  assert.equal(api.CET4_CATALOG.length, 18);
  assert.equal(api.CET6_CATALOG.length, 15);
  assert.equal(api.ALL_EXAM_CATALOG.length, 33);

  const first4 = api.CET4_CATALOG[0];
  assert.equal(first4.id, 'cet4-202606-1');
  assert.equal(first4.examLevel, 'cet4');
  assert.equal(first4.url, 'https://eol.nju.edu.cn/cet4/papers/202606-1.html');
  assert.ok(first4.title.includes('四级真题'));

  assert.equal(api.findExamPaper('cet4-202312-3')?.examLevel, 'cet4');
  assert.equal(api.findExamPaper('202606-1')?.examLevel, 'cet6');
  assert.equal(api.examLevelOf('cet4-202512-2'), 'cet4');
  assert.equal(api.examLevelOf('202512-2'), 'cet6');

  const p4 = api.cet6VaultPaths('词屿', 'cet4');
  const p6 = api.cet6VaultPaths('词屿', 'cet6');
  assert.equal(p4.papersFolder, '词屿/四级题库/历年真题');
  assert.equal(p4.audioFolder, '词屿/四级题库/听力音频');
  assert.equal(p4.transcriptsFolder, '词屿/四级题库/听力原文');
  assert.equal(p6.papersFolder, '词屿/六级题库/历年真题');
});

test('Bundled gzipped CET-6 transcripts decompress cleanly via Web Streams and cover all 15 papers', async () => {
  const gzPath = path.join(distDir, 'transcripts', 'cet6.json.gz');
  assert.ok(fs.existsSync(gzPath), 'dist/ciyu-study/transcripts/cet6.json.gz should exist');
  const gz = fs.readFileSync(gzPath);
  const text = await new Response(
    new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const map = JSON.parse(text);
  assert.equal(Object.keys(map).length, 10, '10 unique CET-6 listening sets cover all 15 papers (Set 3 shares Set 1)');
  assert.ok(map['202606-1'].includes('Section A'), '202606-1 bundled transcript should contain Section A');
  assert.ok(map['202606-1'].includes('译文：'), 'Bundled transcript should include bilingual Chinese translations');
});

test('Bundled gzipped CET-4 transcripts cover all 11 unique sets with 8 bilingual groups and exact millisecond timings', async () => {
  const api = loadCetContext();
  const gzPath = path.join(distDir, 'transcripts', 'cet4.json.gz');
  assert.ok(fs.existsSync(gzPath), 'dist/ciyu-study/transcripts/cet4.json.gz should exist');
  const gz = fs.readFileSync(gzPath);
  const text = await new Response(
    new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const map = JSON.parse(text);
  const ids = Object.keys(map).sort();
  assert.equal(ids.length, 11, '11 unique CET-4 listening sets cover all 17 audio-backed papers');

  for (const id of ids) {
    const parsed = api.parseTranscriptMarkdownIntoSegments(map[id], id);
    assert.ok(parsed.groupedSegments, `${id} should parse into grouped segments`);
    assert.equal(parsed.groupedSegments.size, 8, `${id} should have all 8 CET-4 listening groups`);
    for (let g = 0; g < 8; g++) {
      const segs = parsed.groupedSegments.get(g) || [];
      assert.ok(segs.length > 0, `${id} group ${g} should have segments`);
      assert.ok(segs.every(s => s.textEn && s.translationZh), `${id} group ${g} should have bilingual EN+ZH`);
      if (g === 3 || g === 4) {
        assert.ok(segs.some(s => s.speakerRole === 'a') && segs.some(s => s.speakerRole === 'b'), `${id} conv group ${g} should have both M and W speakers`);
      }
      const grp = { segments: segs.map(s => ({ ...s })) };
      const applied = api.applyExactSentenceTimingsForGroup(id, grp, g);
      assert.equal(applied, true, `${id} group ${g} should have exact millisecond timings`);
      assert.equal(grp.timestampLevel, 'sentence');
      assert.ok(grp.timeRangeLabel && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(grp.timeRangeLabel), `${id} group ${g} should format timeRangeLabel`);
    }
    if (id.endsWith('-1')) {
      const set3Id = id.replace(/-1$/, '-3');
      const grp = { segments: parsed.groupedSegments.get(0).map(s => ({ ...s })) };
      assert.equal(api.applyExactSentenceTimingsForGroup(set3Id, grp, 0), true, `${set3Id} should share Set 1 exact timings`);
    }
  }
});

test('Transcript parser ignores placeholder notes and multiple-choice question blocks', () => {
  const api = loadCetContext();
  const placeholderMd = [
    '## Section A · 新闻报道 1 · Questions 1-2',
    '',
    '_（当前在线题源未内置独立听力文字稿，你可以在此文件中补充英文/双语原文，词屿会自动识别并用于精听对照。）_',
    '',
    '### 对应自查题目',
    '',
    '**1.**',
    '- **A)** Option A.',
    '- **B)** Option B.',
  ].join('\n');
  const parsed = api.parseTranscriptMarkdownIntoSegments(placeholderMd, 'cet4-202606-2');
  assert.equal(parsed.segments.length, 0, 'Placeholder and question options must not be rendered as transcript segments');
});

test('One-click CET-4 / CET-6 listening download & uninstall isolates levels and shares Set 3 with Set 1', async () => {
  const api = loadCetContext();
  const files = new Map();
  const mockVault = {
    getAbstractFileByPath(p) {
      return files.get(p) || null;
    },
    async createBinary(p, buf) {
      files.set(p, { path: p, extension: 'mp3', byteLength: buf.byteLength });
    },
    async delete(f) {
      files.delete(f.path);
    },
    adapter: {
      async remove(p) { files.delete(p); },
    },
  };
  const mockPlugin = {
    app: { vault: mockVault },
    settings: {},
    ensureFolder: async () => {},
    refresh: () => {},
  };

  const ctrl = new api.Cet6StudyController(mockPlugin);
  // Seed one CET-6 and one CET-4 audio file manually + verify Set 3 sharing
  const cet6P1 = api.findExamPaper('202606-1');
  const cet6P3 = api.findExamPaper('202606-3');
  const cet4P1 = api.findExamPaper('cet4-202606-1');
  const cet4P3 = api.findExamPaper('cet4-202606-3');

  assert.equal(ctrl.audioPathFor(cet6P3), ctrl.audioPathFor(cet6P1), 'CET-6 Set 3 shares Set 1 audio file');
  assert.equal(ctrl.audioPathFor(cet4P3), ctrl.audioPathFor(cet4P1), 'CET-4 Set 3 shares Set 1 audio file');
  assert.equal(ctrl.uniqueAudioPapers('cet4').length, 11, 'CET-4 has 11 unique official audio files');
  assert.equal(ctrl.uniqueAudioPapers('cet6').length, 10, 'CET-6 has 10 unique official audio files');

  await mockVault.createBinary(ctrl.audioPathFor(cet6P1), new Uint8Array([1, 2, 3]).buffer);
  await mockVault.createBinary(ctrl.audioPathFor(cet4P1), new Uint8Array([4, 5, 6]).buffer);

  assert.equal(ctrl.hasOfflineAudio(cet4P1), true);
  assert.equal(ctrl.hasOfflineAudio(cet4P3), true);
  assert.equal(ctrl.offlineAudioStats('cet4').uniqueFiles, 1);
  assert.equal(ctrl.offlineAudioStats('cet6').uniqueFiles, 1);

  // Uninstalling CET-4 audio must remove CET-4 MP3s without touching CET-6 MP3s
  await ctrl.batchUninstallListeningAudio('cet4');
  assert.equal(ctrl.hasOfflineAudio(cet4P1), false);
  assert.equal(ctrl.hasOfflineAudio(cet4P3), false);
  assert.equal(ctrl.offlineAudioStats('cet4').uniqueFiles, 0);
  assert.equal(ctrl.hasOfflineAudio(cet6P1), true, 'CET-6 audio must remain untouched when uninstalling CET-4');

  // Single-paper removeAudioOffline removes CET-6 audio cleanly
  await ctrl.removeAudioOffline('202606-1');
  assert.equal(ctrl.hasOfflineAudio(cet6P1), false);
  assert.equal(ctrl.offlineAudioStats('cet6').uniqueFiles, 0);
});
