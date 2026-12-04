const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const project = path.join(__dirname, '..');
const distDir = path.join(project, 'dist', 'ciyu-study');

function loadCetContext() {
  const srcFiles = ['core.js', 'dictionaries.js', 'cet6-timings.js', 'cet6-parser.js', 'cet6-alignment.js', 'cet6-catalog.js'];
  const combined = srcFiles
    .map(f => fs.readFileSync(path.join(project, 'src', f), 'utf8'))
    .join('\n') + '\nmodule.exports = { CET4_CATALOG, CET6_CATALOG, ALL_EXAM_CATALOG, examCatalogFor, findExamPaper, examLevelOf, cet6VaultPaths, parseCet6PaperStructured, formatCet6Paper, parseTranscriptMarkdownIntoSegments, applyExactSentenceTimingsForGroup, applySpokenQuestionTimingsForGroup, CET6_QUESTION_TIMINGS, CET6_REFERENCE_FALLBACKS, EXAM_VERIFIED_LISTENING_ANSWERS, verifiedListeningAnswerFor, patchVerifiedListeningAnswersInMarkdown, Cet6StudyController };';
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

test('All 21 bundled CET-6 & CET-4 transcripts include 25 bilingual spokenQuestions each (525 total) with millisecond timings', async () => {
  const api = loadCetContext();
  let totalQuestions = 0;

  for (const [level, expectedPapers, expectedGroups] of [
    ['cet6', 10, 7],
    ['cet4', 11, 8],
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

  assert.equal(totalQuestions, 525, 'All 21 unique papers × 25 questions = 525 bilingual spoken questions');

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

test('Bundled gzipped CET-6 & CET-4 listening question translations cover all 33 papers offline with hideable 0ms toggle', async () => {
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

  assert.equal(Object.keys(bundles.cet6.papers).length, 10, '10 unique CET-6 listening question sets');
  assert.equal(Object.keys(bundles.cet4.papers).length, 12, '12 unique CET-4 listening question sets');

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

test('Verified listening answer overrides fix all 18 affected CET-4/CET-6 papers and patch local Markdown notes idempotently', () => {
  const api = loadCetContext();
  const overrides = api.EXAM_VERIFIED_LISTENING_ANSWERS;
  assert.equal(Object.keys(overrides).length, 18);
  for (const [paperId, seq] of Object.entries(overrides)) {
    assert.match(seq, /^[ABCD]{25}$/, `${paperId} verified listening answers must be 25 valid letters`);
  }

  // Verify Set 3 papers share the exact listening key of their corresponding Set 1 / Set 2 source
  assert.equal(overrides['202412-3'], overrides['202412-1']);
  assert.equal(overrides['202406-3'], overrides['202406-1']);
  assert.equal(overrides['202512-3'], overrides['202512-1']);
  assert.equal(overrides['cet4-202312-3'], overrides['cet4-202312-1']);
  assert.equal(overrides['cet4-202406-3'], overrides['cet4-202406-2']);
  assert.equal(overrides['cet4-202412-3'], overrides['cet4-202412-2']);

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

  // Spot-check 2025-12 CET-6 Set 1 (Q16-Q25 were empty upstream and previously defaulted to A)
  const q16to25 = Array.from({ length: 10 }, (_, i) => api.verifiedListeningAnswerFor('202512-1', 16 + i)).join('');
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
});
