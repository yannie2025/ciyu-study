const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const project = path.join(__dirname, '..');
const distDir = path.join(project, 'dist', 'ciyu-study');

function loadCetContext() {
  const srcFiles = ['core.js', 'dictionaries.js', 'cet6-timings.js', 'cet6-parser.js', 'cet6-alignment.js', 'cet6-catalog.js', 'cet6-props.js', 'cet6-audio.js', 'cet6-workspace-view.js'];
  const combined = srcFiles
    .map(f => fs.readFileSync(path.join(project, 'src', f), 'utf8'))
    .join('\n') + '\nmodule.exports = { CET4_CATALOG, CET6_CATALOG, ALL_EXAM_CATALOG, EXAM_SHARED_LISTENING_SOURCE, sharedListeningSourceId, examCatalogFor, findExamPaper, examLevelOf, cet6VaultPaths, parseCet6PaperStructured, formatCet6Paper, formatCet6PaperFromDoc, hydrateBundledOfficialDoc, parseTranscriptMarkdownIntoSegments, applyExactSentenceTimingsForGroup, applySpokenQuestionTimingsForGroup, CET6_SENTENCE_TIMINGS, CET6_QUESTION_TIMINGS, ensureCetTimingsLoaded, ensureCetOverridesLoaded, CET6_REFERENCE_FALLBACKS, EXAM_VERIFIED_LISTENING_ANSWERS, verifiedListeningAnswerFor, EXAM_VERIFIED_READING_ANSWERS, verifiedReadingAnswerFor, EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES, EXAM_VERIFIED_MATCHING_OVERRIDES, EXAM_VERIFIED_CAREFUL_OVERRIDES, EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES, stripBankedDirectionsLeak, replaceBankedBlanksMonotonic, repairMatchingSection, patchVerifiedListeningAnswersInMarkdown, Cet6StudyController };';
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
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    DOMParser: undefined,
    CET6_SAMPLE: { basename: 'sample' },
    TFile: class TFile {},
    TFolder: class TFolder {},
    ItemView: class ItemView {},
    Modal: class Modal {},
    Notice: class Notice {},
    normalizePath: p => p,
    safeUi: fn => fn(),
    pluginDirectory: p => p.manifest.dir || (p.app.vault.configDir + '/plugins/' + p.manifest.id),
    requestUrl: async () => ({ status: 200, text: '' }),
  });
  vm.runInContext(combined, ctx);
  const timingsRaw = JSON.parse(fs.readFileSync(path.join(project, 'transcripts', 'cet-timings.json'), 'utf8'));
  Object.assign(mod.exports.CET6_SENTENCE_TIMINGS, timingsRaw.sentenceTimings || {});
  Object.assign(mod.exports.CET6_QUESTION_TIMINGS, timingsRaw.questionTimings || {});
  const overridesRaw = JSON.parse(fs.readFileSync(path.join(project, 'transcripts', 'cet-overrides.json'), 'utf8'));
  Object.assign(mod.exports.CET6_REFERENCE_FALLBACKS, overridesRaw.referenceFallbacks || {});
  Object.assign(mod.exports.EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES, overridesRaw.bankedClozeOverrides || {});
  Object.assign(mod.exports.EXAM_VERIFIED_MATCHING_OVERRIDES, overridesRaw.matchingOverrides || {});
  Object.assign(mod.exports.EXAM_VERIFIED_CAREFUL_OVERRIDES, overridesRaw.carefulOverrides || {});
  Object.assign(mod.exports.EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES, overridesRaw.carefulPassageOverrides || {});
  return mod.exports;
}

test('CET-4 & CET-6 catalogs provide 42 papers (2023-06 to 2026-06) with isolated vault paths and IDs', () => {
  const api = loadCetContext();
  assert.equal(api.CET4_CATALOG.length, 21);
  assert.equal(api.CET6_CATALOG.length, 21);
  assert.equal(api.ALL_EXAM_CATALOG.length, 42);

  const first4 = api.CET4_CATALOG[0];
  assert.equal(first4.id, 'cet4-202606-1');
  assert.equal(first4.examLevel, 'cet4');
  assert.equal(first4.url, 'https://eol.nju.edu.cn/cet4/papers/202606-1.html');
  assert.ok(first4.title.includes('四级真题'));

  assert.equal(api.findExamPaper('cet4-202306-3')?.examLevel, 'cet4');
  assert.equal(api.findExamPaper('cet4-202312-3')?.examLevel, 'cet4');
  assert.equal(api.findExamPaper('202306-1')?.examLevel, 'cet6');
  assert.equal(api.findExamPaper('202312-3')?.examLevel, 'cet6');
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

test('Bundled gzipped CET-6 transcripts decompress cleanly via Web Streams and cover all 21 papers', async () => {
  const gzPath = path.join(distDir, 'transcripts', 'cet6.json.gz');
  assert.ok(fs.existsSync(gzPath), 'dist/ciyu-study/transcripts/cet6.json.gz should exist');
  const gz = fs.readFileSync(gzPath);
  const text = await new Response(
    new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const map = JSON.parse(text);
  assert.equal(Object.keys(map).length, 14, '14 unique CET-6 listening sets cover all 21 papers (Set 3 shares Set 1)');
  assert.ok(map['202606-1'].includes('Section A'), '202606-1 bundled transcript should contain Section A');
  assert.ok(map['202306-1'].includes('Section A'), '202306-1 bundled transcript should contain Section A');
  assert.ok(map['202312-2'].includes('译文：'), '202312-2 bundled transcript should include bilingual Chinese translations');
});

test('Bundled gzipped CET-4 transcripts cover all 13 unique sets with 8 bilingual groups and exact millisecond timings', async () => {
  const api = loadCetContext();
  const gzPath = path.join(distDir, 'transcripts', 'cet4.json.gz');
  assert.ok(fs.existsSync(gzPath), 'dist/ciyu-study/transcripts/cet4.json.gz should exist');
  const gz = fs.readFileSync(gzPath);
  const text = await new Response(
    new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const map = JSON.parse(text);
  const ids = Object.keys(map).sort();
  assert.equal(ids.length, 13, '13 unique CET-4 listening sets cover all 20 audio-backed papers');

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
      const expectedSrc = api.sharedListeningSourceId(set3Id);
      if (expectedSrc === id) {
        const grp = { segments: parsed.groupedSegments.get(0).map(s => ({ ...s })) };
        assert.equal(api.applyExactSentenceTimingsForGroup(set3Id, grp, 0), true, `${set3Id} should share ${id} exact timings`);
      }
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
  assert.equal(ctrl.audioPathFor(cet4P3), ctrl.audioPathFor(cet4P1), 'CET-4 2026-06 Set 3 shares Set 1 audio file');
  assert.equal(ctrl.audioPathFor(api.findExamPaper('cet4-202412-3')), ctrl.audioPathFor(api.findExamPaper('cet4-202412-2')), 'CET-4 2024-12 Set 3 shares Set 2 audio file');
  assert.equal(ctrl.audioPathFor(api.findExamPaper('cet4-202512-3')), ctrl.audioPathFor(api.findExamPaper('cet4-202512-2')), 'CET-4 2025-12 Set 3 shares Set 2 audio file');
  assert.equal(ctrl.uniqueAudioPapers('cet4').length, 13, 'CET-4 has 13 unique official audio files');
  assert.equal(ctrl.uniqueAudioPapers('cet6').length, 14, 'CET-6 has 14 unique official audio files');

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

test('All 27 bundled CET-6 & CET-4 transcripts include 25 bilingual spokenQuestions each (675 total) with millisecond timings', async () => {
  const api = loadCetContext();
  let totalQuestions = 0;

  for (const [level, expectedPapers, expectedGroups] of [
    ['cet6', 14, 7],
    ['cet4', 13, 8],
  ]) {
    const gzPath = path.join(distDir, 'transcripts', `${level}.json.gz`);
    assert.ok(fs.existsSync(gzPath), `dist/ciyu-study/transcripts/${level}.json.gz should exist`);
    const gz = fs.readFileSync(gzPath);
    const text = await new Response(
      new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).text();
    const map = JSON.parse(text);
    const ids = Object.keys(map).sort();
    assert.equal(ids.length, expectedPapers);

    for (const id of ids) {
      const parsed = api.parseTranscriptMarkdownIntoSegments(map[id], id);
      assert.ok(parsed.groupedSegments, `${id} should parse grouped segments`);
      assert.equal(parsed.groupedSegments.size, expectedGroups, `${id} should keep ${expectedGroups} body groups intact`);
      assert.ok(parsed.groupedQuestions, `${id} should parse grouped spokenQuestions`);
      assert.equal(parsed.groupedQuestions.size, expectedGroups, `${id} should have spokenQuestions in every group`);
      assert.equal(parsed.spokenQuestions.length, 25, `${id} should have all 25 spoken questions`);

      const builtGroups = [];
      for (let g = 0; g < expectedGroups; g++) {
        const segs = parsed.groupedSegments.get(g) || [];
        const sqs = parsed.groupedQuestions.get(g) || [];
        assert.ok(sqs.length >= 2 && sqs.length <= 4, `${id} group ${g} should have 2-4 questions`);
        assert.ok(sqs.every(q => q.en && q.en.endsWith('?') && q.zh && /[\u4e00-\u9fff]/.test(q.zh)), `${id} group ${g} questions should all have EN+? and ZH`);

        const grp = {
          segments: segs.map(s => ({ ...s })),
          spokenQuestions: sqs.map(q => ({ ...q })),
        };
        assert.equal(api.applyExactSentenceTimingsForGroup(id, grp, g), true, `${id} group ${g} exact body timings must remain unaffected`);
        const qTimed = api.applySpokenQuestionTimingsForGroup(id, grp);
        assert.equal(qTimed, true, `${id} group ${g} should resolve spoken question timings`);
        if (id !== 'cet4-202412-1') {
          assert.ok(
            grp.spokenQuestions.every(q => typeof q.startSec === 'number' && typeof q.endSec === 'number' && q.endSec > q.startSec),
            `${id} group ${g} should have exact startSec/endSec on every spoken question`
          );
        }

        // Strict intra-group monotonic sentences
        let prevSentEnd = -1;
        for (const seg of grp.segments) {
          for (const sent of seg.sentences || []) {
            assert.ok(sent.startSec >= prevSentEnd - 0.001, `${id} g${g} sentence start must be monotonic`);
            assert.ok(sent.endSec > sent.startSec, `${id} g${g} sentence duration must be positive`);
            prevSentEnd = sent.endSec;
          }
        }
        builtGroups.push(grp);
      }

      // Cross-group boundary invariants: zero overlap with previous group's questions, zero spill into own questions, zero bleed into next group
      for (let g = 0; g < builtGroups.length; g++) {
        const cur = builtGroups[g];
        const prev = g > 0 ? builtGroups[g - 1] : null;
        const next = g + 1 < builtGroups.length ? builtGroups[g + 1] : null;
        const curQs = cur.spokenQuestions.filter(q => typeof q.startSec === 'number');
        const prevQs = prev ? prev.spokenQuestions.filter(q => typeof q.endSec === 'number') : [];
        if (prevQs.length) {
          const prevLastQEnd = prevQs[prevQs.length - 1].endSec;
          assert.ok(cur.startSec >= prevLastQEnd, `${id} g${g} startSec (${cur.startSec}) must not overlap prev Q end (${prevLastQEnd})`);
          assert.ok(cur.speechStartSec >= prevLastQEnd, `${id} g${g} speechStartSec (${cur.speechStartSec}) must not overlap prev Q end (${prevLastQEnd})`);
        }
        if (curQs.length) {
          const firstQ = curQs[0].startSec;
          const lastQEnd = curQs[curQs.length - 1].endSec;
          assert.ok(cur.speechEndSec < firstQ - 0.3, `${id} g${g} speechEndSec (${cur.speechEndSec}) must end before own Q (${firstQ})`);
          assert.ok(firstQ - cur.speechEndSec <= 20, `${id} g${g} speechEndSec (${cur.speechEndSec}) must not end prematurely before Q (${firstQ})`);
          assert.ok(cur.endSec >= lastQEnd, `${id} g${g} endSec (${cur.endSec}) must cover last Q end (${lastQEnd})`);
        }
        if (next) {
          assert.ok(cur.endSec <= next.speechStartSec, `${id} g${g} endSec (${cur.endSec}) must not bleed into next group (${next.speechStartSec})`);
        }
      }

      if (id.endsWith('-1')) {
        const set3Id = id.replace(/-1$/, '-3');
        assert.ok(api.CET6_QUESTION_TIMINGS[set3Id], `${set3Id} should alias Set 1 spoken question timings`);
      }

      totalQuestions += parsed.spokenQuestions.length;
    }
  }

  assert.equal(totalQuestions, 675, 'All 27 unique papers × 25 questions = 675 bilingual spoken questions');

  // Guard test: even if HTML source supplies a stale startSec overlapping previous group's last question, alignment clamps it cleanly
  const tr6 = JSON.parse(fs.readFileSync(path.join(project, 'transcripts', 'cet6.json'), 'utf8'));
  const p202506 = api.parseTranscriptMarkdownIntoSegments(tr6['202506-1'], '202506-1');
  const g5 = {
    startSec: 1038.0, // stale start inside g4's Q16-18 (1046.3..1090.3)
    endSec: 1250.0,   // stale end cutting off Q19-21 (1266.8..1308.9)
    segments: p202506.groupedSegments.get(5).map(s => ({ ...s })),
    spokenQuestions: p202506.groupedQuestions.get(5).map(q => ({ ...q })),
  };
  api.applyExactSentenceTimingsForGroup('202506-1', g5, 5);
  api.applySpokenQuestionTimingsForGroup('202506-1', g5);
  assert.ok(g5.startSec >= 1092.0 && g5.startSec <= 1106.0, `202506-1 g5 startSec (${g5.startSec}) must skip Q16-18 and start right before Lecture 2`);
  assert.ok(g5.endSec >= 1309.0 && g5.endSec <= 1324.5, `202506-1 g5 endSec (${g5.endSec}) must cover Q19-21 without bleeding into Lecture 3`);

  // Verify 2025-06 CET-6 reference translation & writing fallbacks cover all 3 sets in standard format
  for (const pid of ['202506-1', '202506-2', '202506-3']) {
    const fb = api.CET6_REFERENCE_FALLBACKS[pid];
    assert.ok(fb && fb.translation && fb.writing, `${pid} should provide both writing and translation fallbacks`);
    assert.ok(fb.translation.includes('Part IV Translation') && fb.translation.includes('参考译文：') && fb.translation.includes('翻译要点：'), `${pid} translation fallback must match standard CET-6 format`);
    assert.ok(fb.writing.includes('题目回顾：') && fb.writing.includes('写作思路：') && fb.writing.includes('参考范文：'), `${pid} writing fallback must match standard CET-6 format`);
  }
});

test('Bundled gzipped CET-6 & CET-4 listening question translations cover all 42 papers offline with hideable 0ms toggle', async () => {
  const api = loadCetContext();
  const cjkRe = /[\u4e00-\u9fff]/;

  // 1. Decompress both gzipped qtrans bundles via zero-Node Web Streams & verify full coverage
  const bundles = {};
  for (const level of ['cet6', 'cet4']) {
    const gzPath = path.join(distDir, 'transcripts', `${level}-qtrans.json.gz`);
    assert.ok(fs.existsSync(gzPath), `dist/ciyu-study/transcripts/${level}-qtrans.json.gz should exist`);
    const gz = fs.readFileSync(gzPath);
    const text = await new Response(
      new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).text();
    const parsed = JSON.parse(text);
    assert.ok(parsed.papers && typeof parsed.papers === 'object', `${level} bundle must contain papers`);
    assert.ok(parsed.aliases && typeof parsed.aliases === 'object', `${level} bundle must contain aliases`);
    bundles[level] = parsed;
  }

  assert.equal(Object.keys(bundles.cet6.papers).length, 14, '14 unique CET-6 listening question sets');
  assert.equal(Object.keys(bundles.cet4.papers).length, 14, '14 unique CET-4 listening question sets');

  // 2. Wire Cet6StudyController with dist/ciyu-study adapter (zero AI/network) and verify all 33 papers
  const plugin = {
    manifest: { id: 'ciyu-study', dir: distDir },
    settings: { cet6CatalogFolder: '词屿/六级题库', cet4CatalogFolder: '词屿/四级题库' },
    data: {},
    app: {
      vault: {
        configDir: '.obsidian',
        adapter: {
          readBinary: async p => fs.readFileSync(p),
          read: async p => fs.readFileSync(p, 'utf8'),
        },
        getAbstractFileByPath: () => null,
      },
    },
  };
  const ctrl = new api.Cet6StudyController(plugin);
  ctrl.notify = () => {};

  for (const paper of api.ALL_EXAM_CATALOG) {
    for (let n = 1; n <= 25; n++) {
      const tr = await ctrl.getBundledListeningQuestionTranslation(paper.id, n);
      assert.ok(tr, `${paper.id} Q${n} should have built-in listening translation`);
      for (const optKey of ['A', 'B', 'C', 'D']) {
        assert.ok(
          tr.optionsZh?.[optKey] && cjkRe.test(tr.optionsZh[optKey]),
          `${paper.id} Q${n} option ${optKey} should have Chinese translation`
        );
      }
      if (paper.id.startsWith('cet4-202512-')) {
        assert.ok(
          tr.stemZh && cjkRe.test(tr.stemZh),
          `${paper.id} Q${n} should include built-in Chinese stem translation`
        );
      }
    }
  }

  // 3. Verify hydrate defaults to hidden, single-question & group toggle flip cleanly offline without AI
  const samplePaper = api.findExamPaper('cet4-202406-3'); // Set 3 aliased to Set 2!
  const mockQs = [1, 2, 3].map(n => ({
    number: n,
    blockId: `cet6-${samplePaper.id}-q${n}`,
    stem: '',
    options: [
      { key: 'A', text: 'opt A' },
      { key: 'B', text: 'opt B' },
      { key: 'C', text: 'opt C' },
      { key: 'D', text: 'opt D' },
    ],
  }));
  await ctrl.hydrateBuiltInListeningTranslations(samplePaper, {
    listening: { groups: [{ id: 'g0', questions: mockQs }] },
  });

  // Defaults to hidden (visible: false) & marked builtIn
  for (const q of mockQs) {
    const entry = ctrl.questionTranslations.get(q.blockId);
    assert.equal(entry?.status, 'ready');
    assert.equal(entry?.visible, false);
    assert.equal(entry?.builtIn, true);
  }

  // Single question peek toggle on/off
  await ctrl.toggleQuestionTranslation(mockQs[0]);
  assert.equal(ctrl.questionTranslations.get(mockQs[0].blockId)?.visible, true);
  assert.equal(ctrl.questionTranslations.get(mockQs[1].blockId)?.visible, false);
  await ctrl.toggleQuestionTranslation(mockQs[0]);
  assert.equal(ctrl.questionTranslations.get(mockQs[0].blockId)?.visible, false);

  // Group toggle reveal all & hide all
  await ctrl.toggleGroupTranslations(mockQs, true);
  assert.ok(mockQs.every(q => ctrl.questionTranslations.get(q.blockId)?.visible === true));
  await ctrl.toggleGroupTranslations(mockQs, false);
  assert.ok(mockQs.every(q => ctrl.questionTranslations.get(q.blockId)?.visible === false));
});

test('Uncertain question flagging, hypercorrection classification, cause tags, and spaced mistake retest work end-to-end', async () => {
  const api = loadCetContext();
  const data = { mistakes: [], settings: { cet6CatalogFolder: '词屿/六级题库/文字版/历年真题' } };
  const written = new Map();
  const mockPlugin = {
    data,
    settings: data.settings,
    manifest: { id: 'ciyu-study', dir: distDir },
    async ensureFolder() {},
    async commit(mutator) { mutator(data); },
    refresh() {},
    app: {
      vault: {
        configDir: '.obsidian',
        getName: () => 'TestVault',
        getAbstractFileByPath: p => written.get(p) || null,
        async create(p, content) { written.set(p, { path: p, content }); },
        async modify(file, content) { file.content = content; },
        adapter: {
          readBinary: async p => fs.readFileSync(p),
          read: async p => fs.readFileSync(p, 'utf8'),
        },
      },
    },
  };
  const ctrl = new api.Cet6StudyController(mockPlugin);
  ctrl.activePaperId = '202606-1';

  // 1. High-confidence error (not marked uncertain, answered wrong)
  await ctrl.addMistakeEntry({
    paperId: '202606-1',
    questionNumber: 1,
    blockId: 'cet6-202606-1-q1',
    questionType: 'listening',
    stemPreview: 'What does the man say?',
    options: [
      { key: 'A', text: 'He missed the train.' },
      { key: 'B', text: 'He finished the report.' },
      { key: 'C', text: 'He changed jobs.' },
      { key: 'D', text: 'He called a taxi.' },
    ],
    myAnswer: 'A',
    correctAnswer: 'B',
  });
  assert.equal(data.mistakes[0].confidenceMismatch, 'high_conf_wrong');
  assert.equal(data.mistakes[0].options.length, 4);

  // 2. Low-confidence lucky guess (marked uncertain, answered right)
  ctrl.toggleUncertainQuestion('202606-1', 2);
  assert.ok(ctrl.examWorkspaceProps().uncertainQuestions.includes(2));
  await ctrl.addMistakeEntry({
    paperId: '202606-1',
    questionNumber: 2,
    blockId: 'cet6-202606-1-q2',
    questionType: 'listening',
    stemPreview: 'What is the woman worried about?',
    myAnswer: 'C',
    correctAnswer: 'C',
  });
  const lucky = data.mistakes.find(m => m.questionNumber === 2);
  assert.equal(lucky.confidenceMismatch, 'low_conf_lucky');

  // 3. 1-tap structured cause tags + spaced retest (1d -> 4d -> auto-mastered on 2nd streak)
  const cbs = ctrl.mistakesCallbacks();
  await cbs.onToggleCauseTag('202606-1-q1', '连读弱读漏听');
  await cbs.onToggleCauseTag('202606-1-q1', '同义替换未辨');
  assert.deepEqual([...data.mistakes.find(m => m.id === '202606-1-q1').causeTags], ['连读弱读漏听', '同义替换未辨']);
  await cbs.onToggleCauseTag('202606-1-q1', '连读弱读漏听');
  assert.deepEqual([...data.mistakes.find(m => m.id === '202606-1-q1').causeTags], ['同义替换未辨']);

  // First retest correct: streak = 1, still reviewing, step advances to 1 (4d)
  await cbs.onRecordMistakeRetest('202606-1-q1', true, 'B');
  let m1 = data.mistakes.find(m => m.id === '202606-1-q1');
  assert.equal(m1.retestStreak, 1);
  assert.equal(m1.retestStep, 1);
  assert.equal(m1.status, 'reviewing');

  // Wrong retest resets streak & step back to 0 (1d)
  await cbs.onRecordMistakeRetest('202606-1-q1', false, 'D');
  m1 = data.mistakes.find(m => m.id === '202606-1-q1');
  assert.equal(m1.retestStreak, 0);
  assert.equal(m1.retestStep, 0);
  assert.equal(m1.myAnswer, 'D');

  // Two consecutive correct retests auto-promote to mastered!
  await cbs.onRecordMistakeRetest('202606-1-q1', true, 'B');
  await cbs.onRecordMistakeRetest('202606-1-q1', true, 'B');
  m1 = data.mistakes.find(m => m.id === '202606-1-q1');
  assert.equal(m1.retestStreak, 2);
  assert.equal(m1.status, 'mastered');
});

test('Listening shadowing gap, vocab highlight words, and authentic CET exam sentence corpus work offline', async () => {
  const api = loadCetContext();
  const mockPlugin = {
    cards: [
      { id: 'c1', term: 'curiosity', translation: '好奇心' },
      { id: 'c2', term: 'environment', translation: '环境' },
      { id: 'c3', term: '中文词条', translation: '过滤掉' },
    ],
    data: { mistakes: [] },
    settings: { cet6CatalogFolder: '词屿/六级题库/文字版/历年真题' },
    manifest: { id: 'ciyu-study', dir: distDir },
    refresh() {},
    app: {
      vault: {
        configDir: '.obsidian',
        getName: () => 'TestVault',
        getAbstractFileByPath: () => null,
        adapter: {
          readBinary: async p => fs.readFileSync(p),
          read: async p => fs.readFileSync(p, 'utf8'),
        },
      },
    },
  };
  const ctrl = new api.Cet6StudyController(mockPlugin);

  // 1. Offline CET-6 & CET-4 authentic sentence corpus extracts real exam sentences
  const corpus = await ctrl.ensureExamSentenceCorpus();
  assert.ok(corpus.length > 500, `expected >500 exam sentences, got ${corpus.length}`);
  const hits = ctrl.findAuthenticExamSentences('research', 3);
  assert.ok(hits.length >= 1, 'expected authentic CET exam sentences containing "research"');
  assert.ok(hits[0].sourceLabel.startsWith('真题语境 · '));

  // 2. listeningProps surfaces normalized English wordbook terms for keyword highlighting
  const lp = ctrl.listeningProps(false);
  assert.ok(lp.vocabHighlightWords.includes('curiosity'));
  assert.ok(lp.vocabHighlightWords.includes('environment'));
  assert.ok(!lp.vocabHighlightWords.includes('中文词条'));

  // 3. Shadowing gap ratio + pause & skip lifecycle cleans timers reliably
  const cbs = ctrl.listeningCallbacks(false);
  cbs.onChangeShadowingGap(1.2);
  assert.equal(ctrl.listeningProps(false).shadowingGapRatio, 1.2);

  let paused = false;
  let resumed = false;
  const fakeAudio = {
    currentTime: 5.0,
    duration: 120,
    pause() { paused = true; },
    play() { resumed = true; return Promise.resolve(); },
  };
  ctrl.audio = fakeAudio;
  ctrl.triggerShadowingPause({ id: 'sent-1', startSec: 2.0, endSec: 5.0 }, fakeAudio);
  assert.equal(paused, true);
  assert.ok(ctrl.listeningProps(false).shadowingPauseRemainingSec > 0);
  cbs.onSkipShadowingPause();
  assert.equal(resumed, true);
  assert.equal(ctrl.listeningProps(false).shadowingPauseRemainingSec, null);
  ctrl.destroy();
});

test('Verified listening answer overrides cover all 42 CET-4/CET-6 papers and patch local Markdown notes idempotently', () => {
  const api = loadCetContext();
  const overrides = api.EXAM_VERIFIED_LISTENING_ANSWERS;
  assert.equal(Object.keys(overrides).length, 42);
  for (const [paperId, seq] of Object.entries(overrides)) {
    assert.match(seq, /^[ABCD]{25}$/, `${paperId} verified listening answers must be 25 valid letters`);
  }

  // Verify Set 3 papers share the exact listening key of their corresponding Set 1 / Set 2 source
  assert.equal(overrides['202306-3'], overrides['202306-1']);
  assert.equal(overrides['202312-3'], overrides['202312-1']);
  assert.equal(overrides['202406-3'], overrides['202406-1']);
  assert.equal(overrides['202412-3'], overrides['202412-1']);
  assert.equal(overrides['202506-3'], overrides['202506-1']);
  assert.equal(overrides['202512-3'], overrides['202512-2']);
  assert.equal(overrides['202606-3'], overrides['202606-1']);
  assert.equal(overrides['cet4-202306-3'], overrides['cet4-202306-1']);
  assert.equal(overrides['cet4-202312-3'], overrides['cet4-202312-1']);
  assert.equal(overrides['cet4-202406-3'], overrides['cet4-202406-1']);
  assert.equal(overrides['cet4-202412-3'], overrides['cet4-202412-2']);
  assert.equal(overrides['cet4-202506-3'], overrides['cet4-202506-1']);
  assert.equal(overrides['cet4-202512-3'], overrides['cet4-202512-2']);
  assert.equal(overrides['cet4-202606-3'], overrides['cet4-202606-1']);

  // Spot-check 2024-12 CET-6 Set 1 (upstream guessed 15/25 wrong due to missing audio)
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 1), 'D');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 2), 'D');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 3), 'B');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 4), 'C');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 5), 'A');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 19), 'A');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 20), 'D');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 21), 'B');
  assert.equal(api.verifiedListeningAnswerFor('202412-1', 25), 'A');

  // Spot-check 2025-12 CET-6 Set 2 (Lord Blackwell recording; Q16-Q25 were empty upstream and previously defaulted to A)
  const q16to25 = Array.from({ length: 10 }, (_, i) => api.verifiedListeningAnswerFor('202512-2', 16 + i)).join('');
  assert.equal(q16to25, 'BADCBDCACD');

  // Patching legacy Markdown note replaces ONLY the listening table and stays strictly idempotent
  const legacyMd = [
    '# 2024 年 12 月六级真题 · 第 1 套',
    '',
    '我的笔记：这里一定要保留！',
    '',
    '## 参考答案',
    '',
    '### 听力答案（1–25）',
    '',
    '> [!check]- 展开听力答案',
    '> | 题号 | 答案 |',
    '> | --- | --- |',
    '> | 1–5 | 1. D · 2. A · 3. C · 4. A · 5. D |',
    '> | 6–10 | 6. C · 7. A · 8. B · 9. C · 10. B |',
    '> | 11–15 | 11. A · 12. C · 13. B · 14. D · 15. A |',
    '> | 16–20 | 16. C · 17. B · 18. D · 19. B · 20. A |',
    '> | 21–25 | 21. D · 22. C · 23. C · 24. C · 25. D |',
    '',
    '### 选词填空答案（26–35）',
    '> | 26–30 | 26. O · 27. B · 28. A · 29. J · 30. L |',
    '',
  ].join('\n');

  const firstPass = api.patchVerifiedListeningAnswersInMarkdown(legacyMd, '202412-1');
  assert.equal(firstPass.changed, true);
  assert.ok(firstPass.content.includes('我的笔记：这里一定要保留！'));
  assert.ok(firstPass.content.includes('| 1–5 | 1. D · 2. D · 3. B · 4. C · 5. A |'));
  assert.ok(firstPass.content.includes('| 21–25 | 21. B · 22. C · 23. C · 24. D · 25. A |'));
  assert.ok(firstPass.content.includes('26. O · 27. B · 28. A · 29. J · 30. L'));

  const secondPass = api.patchVerifiedListeningAnswersInMarkdown(firstPass.content, '202412-1');
  assert.equal(secondPass.changed, false);
  assert.equal(secondPass.content, firstPass.content);

  // Verify 2025-06 CET-6 Set 2 official full Part III restoration (Banked Cloze, Matching, Careful Reading) and idempotent Markdown patching
  const banked2506 = Array.from({ length: 10 }, (_, i) => api.verifiedReadingAnswerFor('202506-2', 26 + i)).join('');
  const match2506 = Array.from({ length: 10 }, (_, i) => api.verifiedReadingAnswerFor('202506-2', 36 + i)).join('');
  const careful2506 = Array.from({ length: 10 }, (_, i) => api.verifiedReadingAnswerFor('202506-2', 46 + i)).join('');
  assert.equal(banked2506, 'BEFAIDCGLN');
  assert.equal(match2506, 'CHBIMEOLGN');
  assert.equal(careful2506, 'CAADBACBDB');

  const broken2506Md = [
    '# 2025 年 6 月六级真题 · 第 2 套',
    '',
    '### Section A · 选词填空（26–35）',
    '',
    'No beast on Earth is tougher than the tiny tardigrade.',
    '',
    '#### 备选词',
    '',
    '| A–E | F–J | K–O |',
    '| --- | --- | --- |',
    '| **A)** adaptations | **F)** interior | **K)** survive |',
    '',
    '### Section B · 段落匹配（36–45）',
    '',
    '**A)** Meat and climate change placeholder.',
    '',
    '### Section C · 仔细阅读（46–55）',
    '',
    '#### Passage One',
    '',
    'Career anxiety placeholder.',
    '',
    '## Part IV · 翻译',
    '',
    '### 选词填空答案（26–35）',
    '',
    '> [!check]- 展开选词填空答案',
    '> | 题号 | 答案 |',
    '> | --- | --- |',
    '> | 26–30 | 26. K · 27. B · 28. I · 29. A · 30. J |',
    '> | 31–35 | 31. C · 32. D · 33. F · 34. O · 35. E |',
    '',
    '### 段落匹配答案（36–45）',
    '',
    '> [!check]- 展开段落匹配答案',
    '> | 题号 | 答案 |',
    '> | --- | --- |',
    '> | 36–40 | 36. E · 37. K · 38. H · 39. A · 40. I |',
    '> | 41–45 | 41. M · 42. D · 43. L · 44. C · 45. J |',
    '',
    '### 仔细阅读答案（46–55）',
    '',
    '> [!check]- 展开仔细阅读答案',
    '> | 题号 | 答案 |',
    '> | --- | --- |',
    '> | 46–50 | 46. A · 47. C · 48. D · 49. A · 50. B |',
    '> | 51–55 | 51. B · 52. B · 53. C · 54. D · 55. B |',
    '',
  ].join('\n');
  const p1 = api.patchVerifiedListeningAnswersInMarkdown(broken2506Md, '202506-2');
  assert.equal(p1.changed, true);
  assert.ok(p1.content.includes('The slow progress of women in elective office'));
  assert.ok(p1.content.includes('**A)** bolsters'));
  assert.ok(p1.content.includes('I can be a reluctant socializer.'));
  assert.ok(p1.content.includes('Simulators are most often utilized'));
  assert.ok(p1.content.includes('GDP growth is not a good indicator'));
  assert.ok(p1.content.includes('| 26–30 | 26. B · 27. E · 28. F · 29. A · 30. I |'));
  assert.ok(p1.content.includes('| 36–40 | 36. C · 37. H · 38. B · 39. I · 40. M |'));
  assert.ok(p1.content.includes('| 46–50 | 46. C · 47. A · 48. A · 49. D · 50. B |'));
  assert.ok(p1.content.includes('| 51–55 | 51. A · 52. C · 53. B · 54. D · 55. B |'));
  assert.equal(api.patchVerifiedListeningAnswersInMarkdown(p1.content, '202506-2').changed, false);
});

test('Parser guards fix Banked Cloze Directions leaks, fake percentage/underline blanks, Matching truncation, and Careful passage overrides across all 33 papers', () => {
  const api = loadCetContext();

  // 1. Directions leak stripper
  const leaked = 'select one word for each blank from a list of choices given in a word bank following the passage. You may not use any of the words in the bank more than once. Real opening sentence.';
  assert.equal(api.stripBankedDirectionsLeak(leaked), 'Real opening sentence.');

  // 2. Monotonic blank matcher: ignores 32%..35% percentages and handles ___26___ underscores
  const pctBlocks = [
    'Text 26 and 27 then a 28 of 32% to 35% plus 29 and 30.',
    'Next 31 and 32 and 33 and 34 and 35.',
  ];
  const pctOut = api.replaceBankedBlanksMonotonic(pctBlocks).join(' ');
  assert.ok(pctOut.includes('of 32% to 35%'), 'Percentage numbers 32% and 35% must not become blanks');
  assert.deepEqual(
    [...pctOut.matchAll(/〔(\d+)〕/g)].map(m => Number(m[1])),
    [26, 27, 28, 29, 30, 31, 32, 33, 34, 35]
  );

  const underBlocks = ['___26___ ___27___ ___28___ ___29___ ___30___ ___31___ ___32___ ___33___ ___34___ ___35___'];
  const underOut = api.replaceBankedBlanksMonotonic(underBlocks).join(' ');
  assert.deepEqual(
    [...underOut.matchAll(/〔(\d+)〕/g)].map(m => Number(m[1])),
    [26, 27, 28, 29, 30, 31, 32, 33, 34, 35]
  );

  // 3. Matching repair: splits swallowed P) paragraph, strips stray Chinese, reassembles chopped statements
  const paras = [
    { letter: 'N', text: 'Normal paragraph N.' },
    { letter: 'O', text: 'Paragraph O ends properly. P) Swallowed paragraph P ends cleanly. tail one. tail two. 如下。' },
  ];
  const qs = [
    { number: 36, statement: 'Truncated statement needing' },
    { number: 37, statement: 'Complete statement already.' },
    { number: 38, statement: 'Another truncated statement needing' },
    { number: 45, statement: 'Last statement with stray Chinese. 如下。' },
  ];
  api.repairMatchingSection(paras, qs);
  assert.equal(paras.length, 3);
  assert.equal(paras[1].letter, 'O');
  assert.equal(paras[1].text, 'Paragraph O ends properly.');
  assert.equal(paras[2].letter, 'P');
  assert.equal(paras[2].text, 'Swallowed paragraph P ends cleanly.');
  assert.equal(qs[0].statement, 'Truncated statement needing tail one.');
  assert.equal(qs[1].statement, 'Complete statement already.');
  assert.equal(qs[2].statement, 'Another truncated statement needing tail two.');
  assert.equal(qs[3].statement, 'Last statement with stray Chinese.');

  // 4. Careful Reading passage overrides cover cet4-202512-1 & cet4-202512-2 with non-empty passages
  for (const id of ['cet4-202512-1', 'cet4-202512-2']) {
    const ov = api.EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES[id];
    assert.ok(Array.isArray(ov) && ov.length === 2, `${id} should define 2 Careful Reading passages`);
    assert.ok(ov[0].paragraphs.length >= 5 && ov[1].paragraphs.length >= 5, `${id} passages must be non-empty`);
  }

  // 5. Legacy Markdown patching heals fake %, DirLeak, and truncated Section B idempotently
  const legacyBroken = [
    '# 2026 年 6 月六级真题 · 第 1 套',
    '',
    '### Section A · 选词填空（26–35）',
    '',
    'select one word for each blank from a list of choices more than once. Real text with **〔28〕** of **〔32〕**% to **〔35〕**%.',
    '',
    '### Section B · 段落匹配（36–45）',
    '',
    '**A)** Para A.',
    '',
    '**B)** Para B.',
    '',
    '**C)** Para C.',
    '',
    '**D)** Para D.',
    '',
    '**E)** Para E ends cleanly. alpha tail. beta tail.',
    '',
    '**36.** First truncated ^cet6-202606-1-q36',
    '',
    '**37.** Complete sentence. ^cet6-202606-1-q37',
    '',
    '**38.** Complete sentence. ^cet6-202606-1-q38',
    '',
    '**39.** Complete sentence. ^cet6-202606-1-q39',
    '',
    '**40.** Complete sentence. ^cet6-202606-1-q40',
    '',
    '**41.** Complete sentence. ^cet6-202606-1-q41',
    '',
    '**42.** Complete sentence. ^cet6-202606-1-q42',
    '',
    '**43.** Complete sentence. ^cet6-202606-1-q43',
    '',
    '**44.** Complete sentence. ^cet6-202606-1-q44',
    '',
    '**45.** Second truncated ^cet6-202606-1-q45',
    '',
    '### Section C · 仔细阅读（46–55）',
  ].join('\n');
  const healed = api.patchVerifiedListeningAnswersInMarkdown(legacyBroken, '202606-1');
  assert.equal(healed.changed, true);
  assert.ok(healed.content.includes('Real text with **〔28〕** of 32% to 35%.'));
  assert.ok(!healed.content.includes('more than once.'));
  assert.ok(healed.content.includes('**E)** Para E ends cleanly.\n'));
  assert.ok(healed.content.includes('**36.** First truncated alpha tail. ^cet6-202606-1-q36'));
  assert.ok(healed.content.includes('**45.** Second truncated beta tail. ^cet6-202606-1-q45'));
  assert.equal(api.patchVerifiedListeningAnswersInMarkdown(healed.content, '202606-1').changed, false);

  // 6. Bundled reading translation JSONs cover all 33 papers cleanly with 10 distinct blanks 26..35 and zero DirLeak/garbage tails
  const rt6 = JSON.parse(fs.readFileSync(path.join(project, 'transcripts', 'cet6-reading-trans.json'), 'utf8')).papers;
  const rt4 = JSON.parse(fs.readFileSync(path.join(project, 'transcripts', 'cet4-reading-trans.json'), 'utf8')).papers;
  for (const paper of api.ALL_EXAM_CATALOG) {
    const rt = paper.examLevel === 'cet4' ? rt4[paper.id] : rt6[paper.id];
    assert.ok(rt, `${paper.id} must have reading translation entry`);
    const bTxt = (rt.banked || []).join('\n');
    const bSet = new Set([...bTxt.matchAll(/〔(\d+)〕/g)].map(m => Number(m[1])));
    assert.equal(bSet.size, 10, `${paper.id} banked ZH must contain all 10 blanks 26..35`);
    assert.ok(!/从短文后所给词库|词库中的每个词只能|答题卡2/.test(bTxt), `${paper.id} banked ZH must not leak Directions`);
    assert.ok((rt.matching || []).length >= 10, `${paper.id} matching ZH must have >= 10 paragraphs`);
    for (const m of rt.matching) {
      assert.ok(m.zh && !/(?:如下|点及论据|整涵盖论点与案例)[。.]?$/.test(m.zh.trim()), `${paper.id} matching [${m.letter}] ZH must be clean`);
    }
    assert.equal((rt.careful || []).length, 2, `${paper.id} careful ZH must have 2 passages`);
    assert.ok(
      rt.careful[0].paragraphs.length >= 1 &&
      rt.careful[1].paragraphs.length >= 1 &&
      rt.careful[0].paragraphs.every(s => String(s).trim().length > 15) &&
      rt.careful[1].paragraphs.every(s => String(s).trim().length > 15),
      `${paper.id} careful ZH passages must be non-empty`
    );
  }
});

test('Auto-wide exam toggle persists setting and automatically opens wide workspace when entering paper or listening without recursion', async () => {
  const api = loadCetContext();
  const wideCalls = [];
  let wideOpen = false;
  const settings = { cet6CatalogFolder: '词屿/六级题库/文字版/历年真题', autoWideExam: false };
  const mockPlugin = {
    settings,
    data: { settings, mistakes: [] },
    manifest: { id: 'ciyu-study', dir: distDir },
    async commit(mutator) { mutator({ settings }); },
    refresh() {},
    async openWideCet6Workspace(subView, paperId) {
      wideCalls.push({ subView, paperId });
      wideOpen = true;
      // Simulate src/main.js calling back with skipAutoWide: true
      if (subView === 'paper') await ctrl.openPaperReader(paperId, { skipAutoWide: true });
      if (subView === 'listening') await ctrl.openListeningSelfCheck(paperId, undefined, { skipAutoWide: true });
    },
    app: {
      workspace: {
        getLeavesOfType: () => (wideOpen ? [{ id: 'wide-leaf' }] : []),
      },
      vault: {
        configDir: '.obsidian',
        getName: () => 'TestVault',
        getAbstractFileByPath: () => null,
        adapter: {
          readBinary: async p => fs.readFileSync(p),
          read: async p => fs.readFileSync(p, 'utf8'),
        },
      },
    },
  };
  const ctrl = new api.Cet6StudyController(mockPlugin);
  ctrl.ensurePaperLoaded = async () => null;
  ctrl.syncAudioToActiveGroup = () => {};

  // 1. Default OFF: entering paper/listening stays in sidebar
  assert.equal(ctrl.examBankProps().autoWideExam, false);
  await ctrl.openPaperReader('202606-1');
  assert.equal(wideCalls.length, 0);

  // 2. Enabling autoWideExam while already in 'paper' immediately expands wide workspace
  await ctrl.setAutoWideExam(true);
  assert.equal(settings.autoWideExam, true);
  assert.equal(ctrl.examBankProps().autoWideExam, true);
  assert.equal(wideCalls.length, 1);
  assert.deepEqual(wideCalls[0], { subView: 'paper', paperId: '202606-1' });

  // 3. Closing wide workspace, then opening listening auto-opens wide workspace once (no recursion)
  wideOpen = false;
  await ctrl.openListeningSelfCheck('202506-2');
  assert.equal(wideCalls.length, 2);
  assert.deepEqual(wideCalls[1], { subView: 'listening', paperId: '202506-2' });

  // 4. Turning OFF persists false and stops auto-opening
  wideOpen = false;
  await ctrl.setAutoWideExam(false);
  assert.equal(settings.autoWideExam, false);
  await ctrl.openPaperReader('202506-2');
  assert.equal(wideCalls.length, 2);
});

test('All 29 bundled official papers (14 CET-6 + 15 CET-4) pass full structural, answer, option, and Markdown integrity checks', async () => {
  const api = loadCetContext();
  let totalBundled = 0;

  for (const [level, expectedCount, expectedGroups] of [
    ['cet6', 14, 7],
    ['cet4', 15, 8],
  ]) {
    const gzPath = path.join(distDir, 'transcripts', `${level}-official-papers.json.gz`);
    assert.ok(fs.existsSync(gzPath), `dist/ciyu-study/transcripts/${level}-official-papers.json.gz should exist`);
    const gz = fs.readFileSync(gzPath);
    const text = await new Response(
      new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).text();
    const bundle = JSON.parse(text);
    const entries = Object.entries(bundle.papers || {});
    assert.equal(entries.length, expectedCount, `${level} should bundle ${expectedCount} official papers`);

    for (const [pid, rawDoc] of entries) {
      const paper = api.findExamPaper(pid);
      assert.ok(paper, `Bundled paper ${pid} must exist in ALL_EXAM_CATALOG`);
      const doc = api.hydrateBundledOfficialDoc(paper, rawDoc);

      // 1. Listening groups, 25 questions, A-D sorted distinct options, verified answer keys
      assert.equal(doc.listening.groups.length, expectedGroups, `${pid} should have ${expectedGroups} listening groups`);
      const lqs = doc.listening.groups.flatMap(g => g.questions);
      assert.equal(lqs.length, 25, `${pid} must have 25 listening questions`);
      for (const q of lqs) {
        assert.equal(q.options.map(o => o.key).join(''), 'ABCD', `${pid} Q${q.number} options must be A-D sorted`);
        assert.equal(new Set(q.options.map(o => o.text.trim())).size, 4, `${pid} Q${q.number} must have 4 distinct options`);
        assert.equal(q.answerKey, api.verifiedListeningAnswerFor(pid, q.number), `${pid} Q${q.number} answer must match verified table`);
      }

      // 2. Banked Cloze: 10 distinct blanks 26..35, 15 wordBank entries, 10 distinct A-O answers
      const bTxt = doc.bankedCloze.paragraphsWithBlanks.join('\n');
      const bNums = [...bTxt.matchAll(/〔(\d+)〕/g)].map(m => Number(m[1]));
      assert.deepEqual(bNums, [26, 27, 28, 29, 30, 31, 32, 33, 34, 35], `${pid} banked cloze must have exact blanks 26..35`);
      assert.equal(doc.bankedCloze.wordBank.length, 15, `${pid} wordBank must have 15 words`);
      const bAns = doc.bankedCloze.questions.map(q => q.answerKey);
      assert.equal(new Set(bAns).size, 10, `${pid} banked cloze must have 10 distinct answers`);
      assert.ok(bAns.every(k => /^[A-O]$/.test(k)), `${pid} banked cloze answers must be A-O`);

      // 3. Matching: contiguous A..N paragraphs, 10 valid Q36..45 answers
      const letters = doc.matching.paragraphs.map(p => p.letter).join('');
      assert.equal(letters, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0, letters.length), `${pid} matching letters must be contiguous`);
      assert.equal(doc.matching.questions.length, 10, `${pid} matching must have 10 statements`);
      for (const q of doc.matching.questions) {
        assert.ok(letters.includes(q.answerKey), `${pid} Q${q.number} answer ${q.answerKey} must be in ${letters}`);
      }

      // 4. Careful Reading: 2 passages × 5 questions, A-D sorted distinct options, valid answers
      assert.equal(doc.carefulReading.passages.length, 2, `${pid} carefulReading must have 2 passages`);
      for (const p of doc.carefulReading.passages) {
        assert.ok(p.paragraphs.length >= 1 && p.paragraphs.join('').length > 1000, `${pid} ${p.title} must have substantial passage text`);
        assert.equal(p.questions.length, 5, `${pid} ${p.title} must have 5 questions`);
        for (const q of p.questions) {
          assert.equal(q.options.map(o => o.key).join(''), 'ABCD', `${pid} Q${q.number} options must be A-D sorted`);
          assert.equal(new Set(q.options.map(o => o.text.trim())).size, 4, `${pid} Q${q.number} must have 4 distinct options`);
          assert.match(q.answerKey, /^[ABCD]$/, `${pid} Q${q.number} must have valid A-D answer`);
        }
      }

      // 5. Writing & Translation: non-empty, zero leaked site footers or Chinese rubric tails
      assert.ok(doc.writing.prompt.length > 40, `${pid} writing prompt must be non-empty`);
      assert.ok(!/[\u4e00-\u9fff]/u.test(doc.writing.prompt), `${pid} writing prompt must not leak Chinese rubric fragments`);
      assert.ok(doc.writing.sampleEssay.length > 150, `${pid} writing sampleEssay must be non-empty`);
      if (pid === '202512-1') {
        assert.ok(doc.writing.prompt.includes('While striving for the Chinese Dream'));
        assert.ok(doc.bankedCloze.paragraphsWithBlanks[0].includes('We  humans') || doc.bankedCloze.paragraphsWithBlanks[0].includes('We humans'));
      }
      if (pid === '202512-2') {
        assert.ok(doc.writing.prompt.includes('teachers can exert a profound influence'));
        assert.ok(doc.bankedCloze.paragraphsWithBlanks[0].includes("It's  best  to  think") || doc.bankedCloze.paragraphsWithBlanks[0].includes("It's best to think"));
      }
      if (pid === '202512-3') {
        assert.ok(doc.writing.prompt.includes('Living in an increasingly competitive world'));
        assert.ok(doc.bankedCloze.paragraphsWithBlanks[0].includes('By  now') || doc.bankedCloze.paragraphsWithBlanks[0].includes('By now'));
      }
      assert.ok(doc.translation.sourceZh.length > 40, `${pid} translation sourceZh must be non-empty`);
      assert.ok(doc.translation.referenceEn.length > 120, `${pid} translation referenceEn must be non-empty`);
      assert.ok(!/本资源根据|无商业用途/.test(doc.translation.sourceZh), `${pid} translation must not leak site footer`);

      // 6. Markdown serialization produces clean output
      const md = api.formatCet6PaperFromDoc(paper, doc);
      assert.ok(md.includes('## Part I · 写作') && md.includes('## Part IV · 翻译') && md.includes('## 参考答案'), `${pid} Markdown must have all sections`);
      totalBundled++;
    }
  }
  assert.equal(totalBundled, 29);
});

test('Externalized cet-timings.json.gz lazy-loads cleanly and is stripped from main.js cold-start bundle', async () => {
  const gzPath = path.join(distDir, 'transcripts', 'cet-timings.json.gz');
  assert.ok(fs.existsSync(gzPath), 'dist/ciyu-study/transcripts/cet-timings.json.gz should exist');
  const gz = fs.readFileSync(gzPath);
  const text = await new Response(
    new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const payload = JSON.parse(text);
  assert.equal(Object.keys(payload.sentenceTimings || {}).length, 41, 'cet-timings.json.gz should contain 41 sentence timing sets');
  assert.equal(Object.keys(payload.questionTimings || {}).length, 41, 'cet-timings.json.gz should contain 41 question timing sets');

  // Verify cold-start bundle main.js no longer embeds the 114 KB static timing array
  const mainJs = fs.readFileSync(path.join(distDir, 'main.js'), 'utf8');
  assert.ok(!mainJs.includes('[135610,139430]'), 'main.js must not inline raw CET6_SENTENCE_TIMINGS arrays');

  // Verify ensureCetTimingsLoaded hydrates empty maps lazily from dist/ciyu-study/transcripts/cet-timings.json.gz
  const srcFiles = ['core.js', 'dictionaries.js', 'cet6-timings.js'];
  const combined = srcFiles.map(f => fs.readFileSync(path.join(project, 'src', f), 'utf8')).join('\n')
    + '\nmodule.exports = { CET6_SENTENCE_TIMINGS, CET6_QUESTION_TIMINGS, ensureCetTimingsLoaded };';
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
  assert.equal(Object.keys(mod.exports.CET6_SENTENCE_TIMINGS).length, 0, 'Fresh cold-start timings map must start empty');
  const loaded = await mod.exports.ensureCetTimingsLoaded({
    manifest: { id: 'ciyu-study', dir: distDir },
    app: {
      vault: {
        adapter: {
          readBinary: async p => fs.readFileSync(p),
        },
      },
    },
  });
  assert.equal(loaded, true);
  assert.equal(Object.keys(mod.exports.CET6_SENTENCE_TIMINGS).length, 41);
  assert.equal(Object.keys(mod.exports.CET6_QUESTION_TIMINGS).length, 41);
});

test('Externalized cet-overrides.json.gz decompresses via Web Streams and hydrates lazily without bloating main.js', async () => {
  const gzPath = path.join(distDir, 'transcripts', 'cet-overrides.json.gz');
  assert.ok(fs.existsSync(gzPath), 'dist/ciyu-study/transcripts/cet-overrides.json.gz must exist');
  const gz = fs.readFileSync(gzPath);
  const text = await new Response(
    new Blob([new Uint8Array(gz)]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
  const payload = JSON.parse(text);
  assert.deepEqual(Object.keys(payload.referenceFallbacks || {}).sort(), ['202506-1', '202506-2', '202506-3']);
  assert.ok(payload.bankedClozeOverrides?.['202506-2']?.paragraphs?.length >= 5);
  assert.ok(payload.matchingOverrides?.['202506-2']?.paragraphs?.length >= 16);
  assert.ok(payload.carefulOverrides?.['202506-2']?.length === 2);
  assert.deepEqual(Object.keys(payload.carefulPassageOverrides || {}).sort(), ['cet4-202512-1', 'cet4-202512-2']);

  // Verify cold-start bundle main.js no longer embeds the ~43 KB static CET prose overrides
  const mainJs = fs.readFileSync(path.join(distDir, 'main.js'), 'utf8');
  assert.ok(!mainJs.includes('Guangdong-Hong Kong-Macao Greater Bay Area'), 'main.js must not inline CET6_REFERENCE_FALLBACKS');
  assert.ok(!mainJs.includes('The slow progress of women in elective office'), 'main.js must not inline EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES');
  assert.ok(!mainJs.includes('I can be a reluctant socializer'), 'main.js must not inline EXAM_VERIFIED_MATCHING_OVERRIDES');

  // Verify ensureCetOverridesLoaded hydrates empty maps lazily from dist/ciyu-study/transcripts/cet-overrides.json.gz
  const srcFiles = ['core.js', 'dictionaries.js', 'cet6-parser.js'];
  const combined = srcFiles.map(f => fs.readFileSync(path.join(project, 'src', f), 'utf8')).join('\n')
    + '\nmodule.exports = { CET6_REFERENCE_FALLBACKS, EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES, EXAM_VERIFIED_MATCHING_OVERRIDES, EXAM_VERIFIED_CAREFUL_OVERRIDES, EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES, ensureCetOverridesLoaded };';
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
  assert.equal(Object.keys(mod.exports.CET6_REFERENCE_FALLBACKS).length, 0, 'Fresh cold-start fallback map must start empty');
  assert.equal(Object.keys(mod.exports.EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES).length, 0, 'Fresh cold-start passage override map must start empty');
  const loaded = await mod.exports.ensureCetOverridesLoaded({
    manifest: { id: 'ciyu-study', dir: distDir },
    app: {
      vault: {
        adapter: {
          readBinary: async p => fs.readFileSync(p),
        },
      },
    },
  });
  assert.equal(loaded, true);
  assert.equal(Object.keys(mod.exports.CET6_REFERENCE_FALLBACKS).length, 3);
  assert.ok(mod.exports.EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES['202506-2']);
  assert.ok(mod.exports.EXAM_VERIFIED_MATCHING_OVERRIDES['202506-2']);
  assert.ok(mod.exports.EXAM_VERIFIED_CAREFUL_OVERRIDES['202506-2']);
  assert.equal(Object.keys(mod.exports.EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES).length, 2);
});
