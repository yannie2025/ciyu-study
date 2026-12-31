const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const PROJECT_ROOT = path.resolve(__dirname, '..');

/**
 * Loads the freshly built dist/ciyu-study/main.js inside a clean isolated VM
 * (strictly in-memory, zero Vault/network/fs side effects).
 */
function loadBuiltRuntime(overrides = {}) {
  const notices = [];
  const networkIntents = [];

  class TFile {
    constructor(p) {
      this.path = p;
      this.name = path.basename(p);
      this.basename = path.basename(p, path.extname(p));
      this.extension = path.extname(p).slice(1);
    }
  }
  class TFolder {
    constructor(p, children = []) {
      this.path = p;
      this.children = children;
    }
  }
  class Plugin {
    constructor(app, manifest) {
      this.app = app;
      this.manifest = manifest;
    }
    addRibbonIcon() {}
    addCommand() {}
    addSettingTab() {}
    addStatusBarItem() { return { dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addClass() {}, setText() {}, empty() {}, createSpan() { return { dataset: {}, setText() {}, addClass() {} }; }, addEventListener() {}, setAttribute() {}, style: {} }; }
    registerView() {}
    registerDomEvent() {}
    registerEvent() {}
    registerInterval() {}
    registerMarkdownPostProcessor() {}
    registerEditorExtension() {}
    async loadData() { return null; }
    async saveData() {}
  }
  class ItemView {
    constructor(leaf) {
      this.leaf = leaf;
      this.contentEl = { empty() {}, addClass() {}, appendChild() {}, createDiv() { return { createDiv() {}, createEl() {}, empty() {} }; } };
    }
  }
  class Modal { constructor(app) { this.app = app; } open() {} close() {} }
  class FuzzySuggestModal extends Modal {}
  class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; } }
  class Notice { constructor(msg) { notices.push(String(msg)); } }
  class MarkdownView {}
  class Setting {
    setName() { return this; }
    setDesc() { return this; }
    addToggle() { return this; }
    addText() { return this; }
    addButton() { return this; }
    addDropdown() { return this; }
  }

  const obsidian = {
    Plugin, ItemView, Modal, FuzzySuggestModal, PluginSettingTab, Notice, TFile, TFolder, MarkdownView, Setting,
    setIcon: () => {},
    loadPdfJs: overrides.loadPdfJs || (async () => { throw new Error('loadPdfJs not mocked'); }),
    Platform: overrides.Platform || { isMobile: false, isDesktop: true, isMacOS: true },
    requestUrl: overrides.requestUrl || (async (opts) => {
      const url = typeof opts === 'string' ? opts : opts.url;
      networkIntents.push({ url, method: opts?.method || 'GET', body: opts?.body || '' });
      throw new Error('Blocked external network in test: ' + url);
    }),
    normalizePath: (p) => String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, ''),
  };

  const canvasDraws = [];
  let canvasIndex = 0;

  const ctx = {
    console,
    setTimeout: (fn, ms, ...a) => {
      const timer = setTimeout(fn, ms, ...a);
      // Export yields await a zero-delay timer. Keep it alive when Node 20 has no other work.
      if (ms > 0) timer.unref();
      return timer;
    },
    clearTimeout,
    setInterval: (fn, ms, ...a) => { const t = setInterval(fn, ms, ...a); t?.unref?.(); return t; },
    clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView,
    Map, Set, WeakMap, WeakSet, Promise, Date, Math, JSON, RegExp, Error, TypeError,
    Object, Array, Number, String, Boolean, Symbol, BigInt, Intl, Buffer, structuredClone,
    AbortController, AbortSignal, atob, btoa,
    require: (m) => {
      if (m === 'obsidian') return obsidian;
      if (m === 'zlib') return zlib;
      if (m === 'path') return path;
      if (m === 'child_process' && overrides.childProcess) return overrides.childProcess;
      return {};
    },
    addEventListener() {},
    removeEventListener() {},
    window: {},
    document: {
      addEventListener() {},
      removeEventListener() {},
      createElement: (tag) => {
        if (String(tag || '').toLowerCase() === 'canvas') {
          const noop = () => {};
          const idx = canvasIndex++;
          const canvasEl = {
            width: 1240,
            height: 1754,
            style: {},
            setAttribute() {},
            appendChild() {},
            classList: { add() {}, remove() {}, toggle() {} },
          };
          const estimateWidth = (txt, fontStr) => {
            const mPx = String(fontStr || '').match(/(\d+(?:\.\d+)?)px/);
            const px = mPx ? Number(mPx[1]) : 16;
            let w = 0;
            for (const ch of String(txt || '')) {
              w += /[^\x00-\x7f]/.test(ch) ? px * 0.98 : px * 0.56;
            }
            return w;
          };
          const ctx2d = {
            fillStyle: '', strokeStyle: '', lineWidth: 1, font: '16px sans-serif', textBaseline: '', textAlign: '', globalAlpha: 1,
            fillRect: noop, strokeRect: noop, clearRect: noop, strokeText: noop,
            fillText: (text, x, y) => {
              const str = String(text ?? '');
              canvasDraws.push({
                canvasIdx: idx,
                canvasW: canvasEl.width,
                canvasH: canvasEl.height,
                text: str,
                x: Number(x),
                y: Number(y),
                width: estimateWidth(str, ctx2d.font),
                font: ctx2d.font,
              });
            },
            beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, quadraticCurveTo: noop,
            bezierCurveTo: noop, roundRect: noop, rect: noop, fill: noop, stroke: noop, clip: noop,
            save: noop, restore: noop, scale: noop, translate: noop, drawImage: noop, setLineDash: noop,
            measureText: (txt) => ({ width: estimateWidth(txt, ctx2d.font) }),
            createLinearGradient: () => ({ addColorStop: noop }),
          };
          canvasEl.getContext = () => ctx2d;
          canvasEl.toDataURL = (mime) => mime === 'image/jpeg'
            ? 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k='
            : 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
          return canvasEl;
        }
        return { style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } };
      },
      querySelectorAll: () => [],
      body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    },
    navigator: { userAgent: overrides.userAgent || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    performance: { now: () => Date.now() },
    module: { exports: {} },
    exports: {},
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);

  // Load raw source modules in exact build.cjs order (validating fresh source + built bundle)
  const buildSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'scripts/build.cjs'), 'utf8');
  const m = buildSrc.match(/const runtime\s*=\s*\[([\s\S]*?)\];/);
  const runtimeFiles = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  ctx.CiyuUI = {};
  const joined = runtimeFiles.map(f => '// src/' + f + '\n' + fs.readFileSync(path.join(PROJECT_ROOT, 'src', f), 'utf8')).join('\n');
  vm.runInContext(
    "'use strict';\n" + joined + '\n;globalThis.__EXPORT = { CiyuPlugin, appearance, CiyuCet6WorkspaceView, StudyView, Cet6StudyController, LookupSession, SelectionPopup, VocabImportController, Dictionaries, ModelSettings, initialData, computeDataQuickSig, cardProgressRank, mergePersistedData, scheduleReview, wordBlockId, markdownEntry, mergeMarkdownWordEntry, removeMarkdownArchiveBlock, patchVerifiedListeningAnswersInMarkdown, buildListeningAnswerCalloutBlock, formatCet6PaperFromDoc, ensureCetOverridesLoaded, ensureCetTimingsLoaded, ensureNounCountabilityRulesLoaded, CET6_SENTENCE_TIMINGS, CET6_REFERENCE_FALLBACKS, CURATED_NOUN_COUNTABILITY, freeKeylessTranslateEnToZh, translateQuestionWithModel, exportStudyDocument, importStudyDocument, parseImportedStudyLines, buildStudyDocx, buildPptxFromSlidePngs, renderA4PdfJpegPages, renderPptSlidePngs, formatPhoneticDisplay, docFormatPhonetic, duplicateKey, readPdfExam, recognizeImageBytes, CET6_CATALOG, CET4_CATALOG };',
    ctx,
    { filename: 'runtime-src.js' }
  );
  return { ctx, E: ctx.__EXPORT, notices, networkIntents, obsidian, canvasDraws };
}

function makeMemoryPlugin(E, initialDisk) {
  let disk = initialDisk === undefined ? null : structuredClone(initialDisk);
  let loadError = null;
  let saveError = null;
  let saveCalls = 0;

  const plugin = new E.CiyuPlugin(
    {
      vault: {
        adapter: { exists: async () => false, read: async () => '', write: async () => {} },
        getAbstractFileByPath: () => null,
        getMarkdownFiles: () => [],
        on: () => ({}),
      },
      workspace: {
        getLeavesOfType: () => [],
        getActiveViewOfType: () => null,
        onLayoutReady: () => {},
        on: () => ({}),
        iterateAllLeaves: () => {},
      },
    },
    { id: 'ciyu-study', version: '2.7.10', dir: '.obsidian/plugins/ciyu-study' }
  );

  plugin.loadData = async () => {
    if (loadError) throw loadError;
    return disk === null ? null : structuredClone(disk);
  };
  plugin.saveData = async (d) => {
    saveCalls++;
    if (saveError) throw saveError;
    disk = structuredClone(d);
  };
  plugin.refresh = () => {};
  plugin.refreshViews = () => {};
  plugin.noteView = () => null;
  plugin.targetFor = () => null;

  return {
    plugin,
    getDisk: () => structuredClone(disk),
    setDisk: (next) => { disk = next === null ? null : structuredClone(next); },
    setLoadError: (err) => { loadError = err; },
    setSaveError: (err) => { saveError = err; },
    getSaveCalls: () => saveCalls,
    resetSaveCalls: () => { saveCalls = 0; },
  };
}

// ============================================================================
// STAGE 01: P0-02 (Untrusted pre-save read guard) & P0-01 (Real-schema 3-way merge)
// ============================================================================

test('Stage 01 [P0-02]: load failure, null-with-baseline, future v2 block saveData (0 writes); recovery retries once; first install succeeds', async () => {
  const { E } = loadBuiltRuntime();

  // 1. First install control (no prior file on disk): saveData MUST succeed once
  const fresh = makeMemoryPlugin(E, null);
  await fresh.plugin.onload();
  await fresh.plugin.addCard({ term: 'genesis', translation: 'n. 起源' }, 'note.md');
  assert.equal(fresh.getSaveCalls(), 1, 'First install with no existing file must write once');
  assert.equal(fresh.getDisk().cards.length, 1);

  // 2. Existing v1 baseline + loadData throws EIO -> 0 writes, baseline unchanged, retry after recovery writes once
  const seeded = makeMemoryPlugin(E, fresh.getDisk());
  await seeded.plugin.onload();
  const baseSigBefore = seeded.plugin._lastWrittenDiskSig;
  const baseDataBefore = structuredClone(seeded.plugin._lastBaseData);
  seeded.resetSaveCalls();
  seeded.setLoadError(new Error('EIO: transient iCloud read failure'));
  await assert.rejects(
    () => seeded.plugin.commit(d => { d.settings.dailyGoal = 33; }),
    /读取|失败|取消/u,
    'Save must abort when pre-save loadData throws'
  );
  assert.equal(seeded.getSaveCalls(), 0, 'Read failure must perform 0 saveData calls');
  assert.equal(seeded.plugin._lastWrittenDiskSig, baseSigBefore, 'Baseline sig must not advance on read failure');
  assert.deepEqual(seeded.plugin._lastBaseData, baseDataBefore, 'Baseline snapshot must not advance on read failure');
  assert.equal(seeded.getDisk().settings.dailyGoal, baseDataBefore.settings.dailyGoal);

  // Recovery retry -> writes exactly once
  seeded.setLoadError(null);
  await seeded.plugin.commit(d => { d.settings.dailyGoal = 33; });
  assert.equal(seeded.getSaveCalls(), 1, 'Retry after read recovery must write exactly once');
  assert.equal(seeded.getDisk().settings.dailyGoal, 33);

  // 3. Existing v1 baseline + loadData returns null (transient eviction) -> 0 writes
  seeded.resetSaveCalls();
  seeded.setDisk(null);
  await assert.rejects(
    () => seeded.plugin.commit(d => { d.settings.dailyGoal = 44; }),
    /读取|空|取消/u,
    'Save must abort when pre-save loadData unexpectedly returns null on an existing baseline'
  );
  assert.equal(seeded.getSaveCalls(), 0, 'Unexpected null disk read with existing baseline must perform 0 writes');

  // 4. Existing v1 baseline + disk upgraded to future version 2 -> 0 writes, v2 data untouched
  const v2Disk = { version: 2, futureField: 'precious-v2', settings: { dailyGoal: 99 }, cards: [{ id: 'v2-card', term: 'future', translation: '未来' }], mistakes: [] };
  seeded.setDisk(v2Disk);
  seeded.resetSaveCalls();
  await assert.rejects(
    () => seeded.plugin.commit(d => { d.settings.dailyGoal = 55; }),
    /更新版本|版本/u,
    'Future schema version (>1) must enter read-only guard and refuse downgrade save'
  );
  assert.equal(seeded.getSaveCalls(), 0, 'Future v2 disk must receive 0 writes');
  assert.equal(seeded.getDisk().version, 2);
  assert.equal(seeded.getDisk().futureField, 'precious-v2');
  assert.equal(seeded.getDisk().cards[0].id, 'v2-card');

  // 5. Write failure keeps baseline intact; subsequent retry succeeds once
  const writableDisk = structuredClone(baseDataBefore);
  seeded.setDisk(writableDisk);
  await seeded.plugin.onload();
  seeded.resetSaveCalls();
  seeded.setSaveError(new Error('ENOSPC'));
  await assert.rejects(() => seeded.plugin.commit(d => { d.settings.dailyGoal = 66; }), /ENOSPC/);
  assert.equal(seeded.plugin.settings.dailyGoal, writableDisk.settings.dailyGoal, 'In-memory data must not advance when saveData throws');
  seeded.setSaveError(null);
  seeded.resetSaveCalls();
  await seeded.plugin.commit(d => { d.settings.dailyGoal = 66; });
  assert.equal(seeded.getSaveCalls(), 1);
  assert.equal(seeded.getDisk().settings.dailyGoal, 66);
});

test('Stage 01 [P0-01]: real production factory cards & mistakes detect external edits, merge content+schedule separately, preserve conflicts, and detect reversion to startup snapshot', async () => {
  const { E } = loadBuiltRuntime();

  // Build baseline using REAL production addCard + mistake structure (NO fake updatedAt/repetitions!)
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  await mem.plugin.addCard({ term: 'sign', translation: 'n. 符号', note: '', examples: ['A good sign.'] }, 'note-a.md');
  await mem.plugin.addCard({ term: 'delete-me', translation: 'v. 待删' }, '');
  await mem.plugin.commit(d => {
    d.mistakes.push({
      id: '202506-2-q1',
      paperId: '202506-2',
      questionNumber: 1,
      status: 'reviewing',
      retestDue: 10000,
      retestStep: 0,
      retestStreak: 0,
      note: '',
      causeTags: ['漏听转折'],
      createdAt: '2026-12-16',
    });
  });

  const startupSnapshot = mem.getDisk();
  const c1Id = startupSnapshot.cards[0].id;
  const cDelId = startupSnapshot.cards[1].id;

  // Scenario A: Remote ONLY edits production card translation & updated + mistake status/note/retestStep (same createdAt!)
  // Local ONLY changes settings.dailyGoal -> signature MUST detect change and preserve remote card & mistake!
  const remoteA = structuredClone(startupSnapshot);
  remoteA.cards[0].translation = 'n. 征兆；迹象';
  remoteA.cards[0].updated = remoteA.cards[0].updated + 60_000;
  remoteA.mistakes[0].status = 'mastered';
  remoteA.mistakes[0].note = '转折词 but 后是考点';
  remoteA.mistakes[0].retestStep = 2;
  assert.notEqual(
    E.computeDataQuickSig(startupSnapshot),
    E.computeDataQuickSig(remoteA),
    'computeDataQuickSig MUST change on real production translation/updated/mistake status & note edits'
  );
  mem.setDisk(remoteA);
  await mem.plugin.commit(d => { d.settings.dailyGoal = 25; });
  const afterA = mem.getDisk();
  assert.equal(afterA.settings.dailyGoal, 25, 'Local setting edit preserved');
  assert.equal(afterA.cards.find(c => c.id === c1Id).translation, 'n. 征兆；迹象', 'Remote card translation edit preserved');
  assert.equal(afterA.mistakes[0].status, 'mastered', 'Remote mistake status preserved even with identical date-only createdAt');
  assert.equal(afterA.mistakes[0].note, '转折词 but 后是考点', 'Remote mistake note preserved');
  assert.equal(afterA.mistakes[0].retestStep, 2, 'Remote mistake retestStep preserved');
  assert.equal('wrongCount' in afterA.mistakes[0], false, 'Must NOT inject phantom wrongCount into real production mistake');

  // Scenario B: Concurrent split-domain edit on SAME real card:
  // Local rates the card via real scheduleReview(); Remote edits card translation & adds note.
  // Also remote deletes cDel while local edits cDel -> edit vs delete conflict must preserve modified card!
  const baseB = structuredClone(afterA);
  const remoteB = structuredClone(baseB);
  remoteB.cards[0].translation = 'n. 征兆；符号（远端修订）';
  remoteB.cards[0].note = '远端补充笔记';
  remoteB.cards[0].updated = remoteB.cards[0].updated + 120_000;
  remoteB.cards = remoteB.cards.filter(c => c.id !== cDelId); // remote deletes cDel
  mem.setDisk(remoteB);

  const reviewNow = Date.now() + 5000;
  await mem.plugin.commit(d => {
    const idx = d.cards.findIndex(c => c.id === c1Id);
    d.cards[idx] = E.scheduleReview(d.cards[idx], 'good', reviewNow);
    const delCard = d.cards.find(c => c.id === cDelId);
    delCard.note = '本机刚补了笔记';
    delCard.updated = reviewNow;
  });
  const afterB = mem.getDisk();
  const mergedC1 = afterB.cards.find(c => c.id === c1Id);
  assert.equal(mergedC1.translation, 'n. 征兆；符号（远端修订）', 'Remote content edit must survive local FSRS review');
  assert.equal(mergedC1.note, '远端补充笔记', 'Remote note must survive local FSRS review');
  assert.equal(mergedC1.reviews.length, 1, 'Local FSRS review history must survive remote content edit');
  assert.equal(mergedC1.fsrs.reps, 1, 'Local FSRS schedule reps must survive remote content edit');
  assert.ok(afterB.cards.some(c => c.id === cDelId && c.note === '本机刚补了笔记'), 'Edit vs delete conflict must keep edited card');

  // Scenario C: Both sides edit the SAME text field (note) with identical timestamps -> preserve BOTH losslessly!
  const baseC = structuredClone(afterB);
  const tieTs = Date.now() + 300_000;
  const remoteC = structuredClone(baseC);
  remoteC.cards[0].note = 'iPad 端批注内容';
  remoteC.cards[0].updated = tieTs;
  mem.setDisk(remoteC);
  await mem.plugin.commit(d => {
    d.cards[0].note = 'Mac 端批注内容';
    d.cards[0].updated = tieTs;
  });
  const afterC = mem.getDisk();
  assert.ok(afterC.cards[0].note.includes('Mac 端批注内容'), 'Same-field conflict must keep local note');
  assert.ok(afterC.cards[0].note.includes('iPad 端批注内容'), 'Same-field conflict must also keep remote note');

  // Scenario D: Remote reverts disk back to startupSnapshot (same sig as _lastLoadedDiskSig, different from _lastWrittenDiskSig)
  // Must NOT skip merge just because diskSig === _lastLoadedDiskSig!
  const freshRever = makeMemoryPlugin(E, startupSnapshot);
  await freshRever.plugin.onload();
  // Local makes commit #1 changing dailyGoal from default to 40
  await freshRever.plugin.commit(d => { d.settings.dailyGoal = 40; });
  // Now disk externally reverts back to startupSnapshot (dailyGoal back to default, plus imagine remote kept original state)
  freshRever.setDisk(startupSnapshot);
  // Local makes commit #2 changing an unrelated field (hideExamTab = true)
  await freshRever.plugin.commit(d => { d.settings.hideExamTab = true; });
  const afterRevert = freshRever.getDisk();
  assert.equal(afterRevert.settings.hideExamTab, true, 'Local edit #2 preserved');
  assert.equal(afterRevert.settings.dailyGoal, startupSnapshot.settings.dailyGoal, 'External revert to startup snapshot must be detected and merged instead of skipped by stale _lastLoadedDiskSig');
});

// ============================================================================
// STAGE 02: P0-07 (Close unconsented public translation fallback paths)
// ============================================================================

test('Stage 02 [P0-07]: public fallback translation (MyMemory/Google) makes 0 calls unless explicitly opted-in, never fires when cloud-only or cancelled, and works cleanly when opted-in', async () => {
  const publicHosts = ['api.mymemory.translated.net', 'translate.googleapis.com'];
  const recorded = [];
  let myMemoryShouldFail = false;

  const { E } = loadBuiltRuntime({
    requestUrl: async (opts) => {
      const url = typeof opts === 'string' ? opts : String(opts?.url || '');
      const parsed = new URL(url);
      recorded.push({
        host: parsed.hostname,
        url,
        method: opts?.method || 'GET',
        queryLen: (parsed.searchParams.get('q') || '').length,
      });
      if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
        throw new Error('ECONNREFUSED local Ollama');
      }
      if (parsed.hostname === 'cloud.example.test') {
        throw new Error('503 Cloud API temporary error');
      }
      if (parsed.hostname === 'api.mymemory.translated.net') {
        if (myMemoryShouldFail) return { status: 500, text: 'error' };
        return {
          status: 200,
          json: { responseData: { translatedText: '合成句子的公共译文。' } },
        };
      }
      if (parsed.hostname === 'translate.googleapis.com') {
        return {
          status: 200,
          json: [[['合成句子的备用译文。', 'synthetic']]],
        };
      }
      throw new Error('Unexpected host in Stage 02 test: ' + parsed.hostname);
    },
  });

  const publicCalls = () => recorded.filter(r => publicHosts.includes(r.host));

  // Verify legacy/default config NEVER implicitly enables public fallback
  assert.equal(E.initialData({}).settings.allowPublicFallbackTranslate, false, 'Default allowPublicFallbackTranslate must be false');
  assert.equal(E.initialData({ settings: { allowPublicFallbackTranslate: 'yes' } }).settings.allowPublicFallbackTranslate, false, 'Non-boolean truthy value must normalize to false');
  assert.equal(E.initialData({ settings: { allowPublicFallbackTranslate: true } }).settings.allowPublicFallbackTranslate, true, 'Explicit boolean true is preserved');

  // Helper to run LookupSession sentence lookup with synthetic text
  const runSentenceLookup = async (settingsPatch = {}, abortEarly = false) => {
    const mem = makeMemoryPlugin(E, null);
    await mem.plugin.onload();
    Object.assign(mem.plugin.settings, settingsPatch);
    mem.plugin.dictionaries = {
      find: async () => null,
      findAnyPack: async () => null,
      suggest: async () => [],
      searchByChinese: async () => ({ items: [] }),
    };
    const session = new E.LookupSession(mem.plugin, {
      term: 'Synthetic study sentence for authorization test.',
      context: '',
    });
    const p = session.search(session.initialTerm, '');
    if (abortEarly && session.request) session.request.abort();
    await p;
    return session;
  };

  // Case 1: Default unconsented -> local model fails -> 0 calls to MyMemory/Google (sentence lookup + question translation)
  recorded.length = 0;
  const s1 = await runSentenceLookup({ allowPublicFallbackTranslate: false });
  assert.equal(publicCalls().length, 0, 'Unconsented sentence lookup must make 0 public fallback calls');
  assert.equal(s1.status, 'error', 'Unconsented sentence lookup should surface error instead of leaking text');

  recorded.length = 0;
  await assert.rejects(
    () => E.translateQuestionWithModel(
      { ...E.initialData({}).settings, allowPublicFallbackTranslate: false },
      { stem: 'Synthetic exam stem question?', options: [{ key: 'A', text: 'Synthetic option alpha.' }] }
    )
  );
  assert.equal(publicCalls().length, 0, 'Unconsented translateQuestionWithModel must make 0 public fallback calls');

  // Case 2: Cloud-only authorized (cloudApi.enabled = true, allowPublicFallbackTranslate = false) -> 0 public calls even on cloud failure
  const cloudSettings = {
    ...E.initialData({}).settings,
    allowPublicFallbackTranslate: false,
    cloudApi: {
      enabled: true,
      preset: 'custom',
      baseUrl: 'https://cloud.example.test/v1',
      model: 'test-cloud-model',
      apiKey: 'sk-synthetic-test-key',
    },
  };
  recorded.length = 0;
  await runSentenceLookup(cloudSettings);
  assert.equal(publicCalls().length, 0, 'Cloud-only sentence lookup must make 0 public fallback calls');

  recorded.length = 0;
  await assert.rejects(
    () => E.translateQuestionWithModel(
      cloudSettings,
      { stem: 'Synthetic cloud exam stem?', options: [{ key: 'A', text: 'Option A text.' }] }
    )
  );
  assert.equal(publicCalls().length, 0, 'Cloud-only translateQuestionWithModel must make 0 public fallback calls');

  // Case 3: Cancelled request even WITH opt-in enabled -> 0 public calls, 0 retries
  const optInSettings = { ...E.initialData({}).settings, allowPublicFallbackTranslate: true };
  recorded.length = 0;
  const abortedCtrl = new AbortController();
  abortedCtrl.abort();
  await assert.rejects(
    () => E.translateQuestionWithModel(
      optInSettings,
      { stem: 'Cancelled exam stem.', options: [{ key: 'A', text: 'Cancelled option.' }] },
      abortedCtrl.signal
    )
  );
  assert.equal(recorded.length, 0, 'Pre-aborted translateQuestionWithModel must make 0 requests (no retry, no public fallback)');

  recorded.length = 0;
  await runSentenceLookup({ allowPublicFallbackTranslate: true }, true);
  assert.equal(publicCalls().length, 0, 'Aborted sentence lookup must make 0 public fallback calls');

  // Case 4: Explicit opt-in (allowPublicFallbackTranslate = true, no cloudApi, not aborted) -> calls authorized public stub cleanly
  recorded.length = 0;
  myMemoryShouldFail = false;
  const sOptIn = await runSentenceLookup({ allowPublicFallbackTranslate: true });
  assert.equal(sOptIn.status, 'success', 'Explicit opt-in sentence lookup should succeed via public fallback stub');
  assert.equal(publicCalls().length, 1, 'Explicit opt-in sentence lookup should hit MyMemory once');
  assert.equal(publicCalls()[0].host, 'api.mymemory.translated.net');
  assert.ok(publicCalls()[0].queryLen <= 500, 'Public fallback payload must remain bounded <= 500 chars');
  assert.match(String(sOptIn.resultProvider || ''), /公开|在线|MyMemory|免 Key/u, 'Provider attribution must be traceable');

  recorded.length = 0;
  const qOptIn = await E.translateQuestionWithModel(
    optInSettings,
    { stem: 'Synthetic opted-in stem.', options: [{ key: 'A', text: 'Opted-in option.' }] }
  );
  assert.equal(qOptIn.stemZh, '合成句子的公共译文。');
  assert.equal(qOptIn.optionsZh.A, '合成句子的公共译文。');
  assert.ok(publicCalls().length >= 2, 'Explicit opt-in translateQuestionWithModel should reach public stub');
});

// ============================================================================
// STAGE 03: P0-03 (CET-6 paper calibration), P0-04 (Uninstall ownership),
//           P0-05 (Archive block ID collision), P0-08 (Same-day export overwrite)
// ============================================================================

test('Stage 03 [P0-03]: auto-calibrating 202506-2 preserves all 55 anchors, personal notes, fenced code, trailing blockquotes across LF & CRLF, and is idempotent', async () => {
  const { E } = loadBuiltRuntime();
  const distDir = path.join(PROJECT_ROOT, 'dist/ciyu-study');
  const readPluginFile = async (p) => fs.readFileSync(p);
  const pluginStub = {
    manifest: { dir: distDir },
    app: {
      vault: {
        adapter: {
          exists: async (p) => fs.existsSync(p),
          readBinary: readPluginFile,
          read: async (p) => fs.readFileSync(p, 'utf8'),
        },
      },
    },
  };
  await E.ensureCetOverridesLoaded(pluginStub);

  // Load real bundled official 202506-2 paper to construct authentic 55-question Markdown
  const papersGz = fs.readFileSync(path.join(distDir, 'transcripts/cet6-official-papers.json.gz'));
  const bundle = JSON.parse(zlib.gunzipSync(papersGz).toString('utf8'));
  const rawPaper = bundle.papers['202506-2'];
  const paperMeta = E.CET6_CATALOG.find(p => p.id === '202506-2');
  assert.ok(rawPaper && paperMeta, '202506-2 bundled official paper must exist');

  // Reconstruct doc in the exact format formatCet6PaperFromDoc expects
  const answersMap = new Map();
  for (const [k, v] of Object.entries(rawPaper.answers || {})) answersMap.set(Number(k), v);
  const expMap = new Map();
  for (const [k, v] of Object.entries(rawPaper.explanations || {})) expMap.set(Number(k), v);
  const doc = { ...rawPaper, answers: answersMap, explanations: expMap };
  const baseMd = E.formatCet6PaperFromDoc(paperMeta, doc);

  // Inject personal notes, fenced code block with fake tokens, and trailing user blockquote right after listening answer callout
  const userNoteA = '> 我的选词填空批注：注意转折与词性搭配';
  const userFenceB = '```text\n个人代码块：32% 保留原样 **〔26〕**% 不得被改写\n```';
  const userNoteC = '我的仔细阅读复盘笔记：排除绝对化选项。';
  const trailingQuote = '> 我的听力答案反思：第 12 题漏听了 however。';
  const annotatedLf = baseMd
    .replace('#### 备选词', `${userNoteA}\n\n#### 备选词`)
    .replace('### Section C · 仔细阅读（46–55）', `${userFenceB}\n\n### Section C · 仔细阅读（46–55）`)
    .replace('## Part IV · 翻译', `${userNoteC}\n\n## Part IV · 翻译`)
    .replace(/(> \| 21–25 \|[^\n]*\n)/u, `$1${trailingQuote}\n`);

  const anchorsBefore = [...annotatedLf.matchAll(/\^(cet6-202506-2-q\d+)\b/gu)].map(m => m[1]);
  assert.equal(anchorsBefore.length, 55, 'Baseline 202506-2 Markdown must contain all 55 question anchors');

  // Run calibration on LF
  const res1 = E.patchVerifiedListeningAnswersInMarkdown(annotatedLf, '202506-2');
  const anchorsAfter = [...res1.content.matchAll(/\^(cet6-202506-2-q\d+)\b/gu)].map(m => m[1]);
  assert.deepEqual(anchorsAfter, anchorsBefore, 'All 55 ^cet6-202506-2-q1..q55 anchors must survive calibration');
  assert.ok(res1.content.includes(userNoteA), 'Personal note in Section A must survive byte-for-byte');
  assert.ok(res1.content.includes(userFenceB), 'Fenced code block must survive byte-for-byte without regex corruption');
  assert.ok(res1.content.includes(userNoteC), 'Personal note in Section C must survive byte-for-byte');
  assert.ok(res1.content.includes(trailingQuote), 'Trailing user blockquote right after answer callout must survive');

  // Second run must be strictly idempotent
  const res2 = E.patchVerifiedListeningAnswersInMarkdown(res1.content, '202506-2');
  assert.equal(res2.changed, false, 'Repeated calibration must be idempotent (changed === false)');
  assert.equal(res2.content, res1.content);

  // Also test CRLF input with stale listening answer -> updates answer, preserves CRLF, anchors & trailing quote
  const staleCrlf = annotatedLf
    .replace('| 1–5 | 1. D · 2. A · 3. B · 4. C · 5. D |', '| 1–5 | 1. A · 2. A · 3. A · 4. A · 5. A |')
    .replace(/\n/g, '\r\n');
  const crlfRes1 = E.patchVerifiedListeningAnswersInMarkdown(staleCrlf, '202506-2');
  assert.ok(crlfRes1.content.includes('\r\n'), 'CRLF style must be preserved');
  assert.ok(crlfRes1.content.includes(trailingQuote), 'Trailing quote must survive CRLF answer update');
  assert.equal([...crlfRes1.content.matchAll(/\^(cet6-202506-2-q\d+)\b/gu)].length, 55, 'All 55 anchors must survive CRLF calibration');
  assert.equal(E.patchVerifiedListeningAnswersInMarkdown(crlfRes1.content, '202506-2').changed, false, 'CRLF calibration must be idempotent');
});

test('Stage 03 [P0-04]: uninstalling reading translations or listening audio never deletes personal files, modified translations, other levels, or shared audio in use, and prefers vault.trash', async () => {
  const { E, obsidian } = loadBuiltRuntime();
  const distDir = path.join(PROJECT_ROOT, 'dist/ciyu-study');
  const fileMap = new Map();
  const textMap = new Map();
  const trashedPaths = [];
  const deletedPaths = [];

  const addVirtualFile = (p, content = '') => {
    const f = new obsidian.TFile(p);
    fileMap.set(p, f);
    textMap.set(p, content);
    return f;
  };
  const makeFolder = (folderPath) => {
    const prefix = folderPath.endsWith('/') ? folderPath : folderPath + '/';
    const children = [];
    for (const [p, f] of fileMap.entries()) {
      if (p.startsWith(prefix) && !p.slice(prefix.length).includes('/')) children.push(f);
    }
    return new obsidian.TFolder(folderPath, children);
  };

  const vault = {
    getAbstractFileByPath: (p) => {
      if (fileMap.has(p)) return fileMap.get(p);
      // Treat folder queries cleanly
      const prefix = p.endsWith('/') ? p : p + '/';
      if ([...fileMap.keys()].some(k => k.startsWith(prefix))) return makeFolder(p);
      return null;
    },
    cachedRead: async (f) => textMap.get(f.path) ?? '',
    read: async (f) => textMap.get(f.path) ?? '',
    create: async (p, content) => addVirtualFile(p, content),
    trash: async (f) => {
      trashedPaths.push(f.path);
      fileMap.delete(f.path);
      textMap.delete(f.path);
    },
    delete: async (f) => {
      deletedPaths.push(f.path);
      fileMap.delete(f.path);
      textMap.delete(f.path);
    },
    adapter: {
      exists: async (p) => fileMap.has(p) || fs.existsSync(p),
      readBinary: async (p) => fs.readFileSync(p),
      read: async (p) => fs.readFileSync(p, 'utf8'),
    },
  };

  const plugin = {
    manifest: { dir: distDir },
    settings: E.initialData({}).settings,
    data: E.initialData({}),
    cards: [],
    lifecycle: { signal: { aborted: false } },
    app: { vault, workspace: { getLeavesOfType: () => [] } },
    ensureFolder: async () => {},
    refresh: () => {},
    refreshWideCet6Views: () => {},
  };
  const ctrl = new E.Cet6StudyController(plugin);
  const cet6Paths = ctrl.paths('cet6');
  const cet4Paths = ctrl.paths('cet4');

  // Seed official CET-6 reading translations via real download
  await ctrl.batchDownloadReadingTranslations('cet6');
  const p1 = E.CET6_CATALOG.find(p => p.id === '202606-1');
  const p2 = E.CET6_CATALOG.find(p => p.id === '202606-2');
  const p1TransPath = ctrl.readingTransPathFor(p1);
  const p2TransPath = ctrl.readingTransPathFor(p2);

  // Add personal note in readingTrans folder + modify p1's official translation + add CET-4 file
  const personalNotePath = `${cet6Paths.readingTransFolder}/我的阅读总结笔记.md`;
  addVirtualFile(personalNotePath, '# 我的个人阅读总结\n绝不能被插件卸载删除！\n');
  textMap.set(p1TransPath, textMap.get(p1TransPath) + '\n> 我的个人译文批注：保留此文件！\n');
  const cet4TransPath = ctrl.readingTransPathFor(E.CET4_CATALOG[0]);
  addVirtualFile(cet4TransPath, '# 四级译文\n> 来源：词屿内置离线阅读译文对照库\n');

  await ctrl.batchUninstallReadingTranslations('cet6');
  assert.ok(fileMap.has(personalNotePath), 'Personal Markdown note in readingTransFolder MUST NOT be deleted');
  assert.ok(fileMap.has(p1TransPath), 'User-modified official translation MUST NOT be deleted');
  assert.ok(fileMap.has(cet4TransPath), 'Other exam level (CET-4) translation MUST NOT be deleted');
  assert.equal(fileMap.has(p2TransPath), false, 'Unmodified official CET-6 translation should be uninstalled');
  assert.equal(deletedPaths.length, 0, 'Uninstall must prefer vault.trash instead of permanent vault.delete');
  assert.ok(trashedPaths.includes(p2TransPath), 'Unmodified official translation should go to vault.trash');

  // Idempotent retry: running uninstall again removes 0 files and preserves personal & modified files
  const trashedCountAfter1 = trashedPaths.length;
  await ctrl.batchUninstallReadingTranslations('cet6');
  assert.equal(trashedPaths.length, trashedCountAfter1, 'Repeated reading translation uninstall must be idempotent');

  // Seed listening audio: official CET-6 Set 1 (shared with Set 3!), personal recording MP3, and CET-4 MP3
  const personalMp3 = `${cet6Paths.audioFolder}/我的跟读录音.mp3`;
  const cet6SharedMp3 = ctrl.audioPathFor(p1);
  const cet4Mp3 = ctrl.audioPathFor(E.CET4_CATALOG.find(p => p.id === 'cet4-202606-1'));
  addVirtualFile(personalMp3, 'personal-audio');
  addVirtualFile(cet6SharedMp3, 'cet6-official-audio');
  addVirtualFile(cet4Mp3, 'cet4-official-audio');

  // Mark Set 1 AND Set 3 as downloaded papers sharing cet6SharedMp3 -> removing Set 3 alone must keep shared audio!
  const p3 = E.CET6_CATALOG.find(p => p.id === '202606-3');
  ctrl.savedFiles.set(p1.id, new obsidian.TFile(`${cet6Paths.papersFolder}/${p1.title}.md`));
  ctrl.savedFiles.set(p3.id, new obsidian.TFile(`${cet6Paths.papersFolder}/${p3.title}.md`));
  await ctrl.removeAudioOffline(p3.id);
  assert.ok(fileMap.has(cet6SharedMp3), 'Shared audio still used by another downloaded set (Set 1) must be preserved on single-paper remove');

  // Batch uninstall CET-6 audio -> removes official CET-6 MP3 via trash, NEVER touches personalMp3 or cet4Mp3!
  await ctrl.batchUninstallListeningAudio('cet6');
  assert.ok(fileMap.has(personalMp3), 'Personal MP3 in audioFolder MUST NOT be deleted');
  assert.ok(fileMap.has(cet4Mp3), 'CET-4 MP3 MUST NOT be deleted when uninstalling CET-6');
  assert.equal(fileMap.has(cet6SharedMp3), false, 'Official CET-6 audio should be removed on batch uninstall');
  assert.equal(deletedPaths.length, 0, 'Audio uninstall must prefer vault.trash over permanent vault.delete');

  // Idempotent retry on audio uninstall
  const trashedCountAfterAudio = trashedPaths.length;
  await ctrl.batchUninstallListeningAudio('cet6');
  assert.equal(trashedPaths.length, trashedCountAfterAudio, 'Repeated audio uninstall must be idempotent');
});

test('Stage 03 [P0-05]: archive block ID collision disambiguates on creation and deletion, protects adjacent entries, refuses ambiguous duplicates (0 writes), and ignores fenced fake anchors', () => {
  const { E } = loadBuiltRuntime();

  // Case 1: Existing note already has well-being and well being sharing legacy colliding ^ciyu-well-being
  const collidingDoc = [
    '# 2026-12-16 每日词汇归档',
    '',
    '---',
    '',
    '## 1. well-being',
    '',
    'n. 幸福；健康',
    '',
    '我的第一条附注：绝对不能被误删！',
    '',
    '^ciyu-well-being',
    '',
    '---',
    '',
    '## 2. well being',
    '',
    'n. 良好状态',
    '',
    '^ciyu-well-being',
    '',
  ].join('\n');

  const delSecond = E.removeMarkdownArchiveBlock(collidingDoc, 'well being', 'ciyu-well-being');
  assert.equal(delSecond.removed, true, 'Deleting second colliding term should succeed');
  assert.ok(delSecond.content.includes('well-being'), 'First term (well-being) MUST remain untouched');
  assert.ok(delSecond.content.includes('我的第一条附注：绝对不能被误删！'), 'First term personal note MUST remain untouched');
  assert.equal(delSecond.content.includes('n. 良好状态'), false, 'Second term (well being) should be removed');

  // Case 2: 42-char prefix collision
  const longA = 'electroencephalographically-characterized-alpha';
  const longB = 'electroencephalographically-characterized-beta';
  const existingIds = new Set([E.wordBlockId(longA)]);
  const idB = E.wordBlockId(longB, existingIds);
  assert.notEqual(idB, E.wordBlockId(longA), 'New colliding 42-char prefix term must receive unique stable suffix');

  // Case 3: Ambiguous duplicate blocks (same heading AND same blockId) -> refuse deletion (0 writes)
  const dupDoc = [
    '## 1. echo',
    '',
    'n. 回声 A',
    '',
    '^ciyu-echo',
    '',
    '---',
    '',
    '## 2. echo',
    '',
    'v. 附和 B',
    '',
    '^ciyu-echo',
    '',
  ].join('\n');
  const dupRes = E.removeMarkdownArchiveBlock(dupDoc, 'echo', 'ciyu-echo');
  assert.equal(dupRes.removed, false, 'Ambiguous duplicate blocks must NOT be silently deleted');
  assert.equal(dupRes.ambiguous, true, 'Result must flag ambiguity');
  assert.equal(dupRes.content, dupDoc, 'Ambiguous delete must leave Markdown byte-identical (0 writes)');

  // Case 4: Fake heading & fake anchor inside fenced code block must be ignored
  const fencedDoc = [
    '## 1. anchor',
    '',
    'n. 锚',
    '',
    '```md',
    '## 2. target',
    '^ciyu-target',
    '```',
    '',
    '^ciyu-anchor',
    '',
    '---',
    '',
    '## 2. target',
    '',
    'n. 目标',
    '',
    '^ciyu-target',
    '',
  ].join('\n');
  const fenceDel = E.removeMarkdownArchiveBlock(fencedDoc, 'target', 'ciyu-target');
  assert.equal(fenceDel.removed, true);
  assert.ok(fenceDel.content.includes('## 2. target\n^ciyu-target'), 'Fenced code block fake heading/anchor must remain untouched');
  assert.equal(fenceDel.content.includes('n. 目标'), false, 'Real target block should be removed');
});

test('Stage 03 [P0-08]: repeated same-day DOCX/PDF/PPTX/photo-album exports allocate unique batch paths, preserve earlier edited files & hashes, and isolate mid-write failures', async () => {
  const { E, obsidian } = loadBuiltRuntime();
  const binFiles = new Map();
  const mdFiles = new Map();
  let failOnPathMatch = null;

  const vault = {
    getAbstractFileByPath: (p) => {
      if (binFiles.has(p) || mdFiles.has(p)) return new obsidian.TFile(p);
      const prefix = p.endsWith('/') ? p : p + '/';
      if ([...binFiles.keys(), ...mdFiles.keys()].some(k => k.startsWith(prefix))) {
        return new obsidian.TFolder(p, []);
      }
      return null;
    },
    createBinary: async (p, ab) => {
      assert.ok(!binFiles.has(p) && !mdFiles.has(p), 'createBinary must never overwrite');
      await vault.adapter.writeBinary(p, ab);
      return new obsidian.TFile(p);
    },
    createFolder: async () => {},
    create: async (p, content) => {
      if (failOnPathMatch && p.includes(failOnPathMatch)) throw new Error('Simulated mid-batch md failure');
      mdFiles.set(p, content);
      return new obsidian.TFile(p);
    },
    modify: async (f, content) => {
      if (failOnPathMatch && f.path.includes(failOnPathMatch)) throw new Error('Simulated mid-batch modify failure');
      mdFiles.set(f.path, content);
    },
    adapter: {
      exists: async (p) => {
        if (binFiles.has(p) || mdFiles.has(p)) return true;
        const prefix = p.endsWith('/') ? p : p + '/';
        return [...binFiles.keys(), ...mdFiles.keys()].some(k => k.startsWith(prefix));
      },
      writeBinary: async (p, ab) => {
        if (failOnPathMatch && p.includes(failOnPathMatch)) throw new Error('Simulated mid-batch binary failure');
        binFiles.set(p, Buffer.from(ab));
      },
    },
  };

  const plugin = {
    app: { vault },
    settings: E.initialData({}).settings,
    cards: [
      { id: 'c1', term: 'resilience', pronunciation: '/rɪˈzɪliəns/', partOfSpeech: 'n.', translation: '韧性', created: 1000 },
      { id: 'c2', term: 'integrity', pronunciation: '/ɪnˈteɡrəti/', partOfSpeech: 'n.', translation: '完整性', created: 2000 },
    ],
  };

  // 1. Export DOCX twice on the same day; simulate user editing batch 1 in between
  const docx1 = await E.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'docx' });
  const editedDocx1Bytes = Buffer.from('USER-EDITED-DOCX-BATCH-1-BYTES');
  binFiles.set(docx1.path, editedDocx1Bytes);

  const docx2 = await E.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'docx' });
  assert.notEqual(docx2.path, docx1.path, 'Second same-day DOCX export must NOT overwrite batch 1 path');
  assert.deepEqual(binFiles.get(docx1.path), editedDocx1Bytes, 'Batch 1 edited DOCX bytes must remain untouched');
  assert.ok(binFiles.has(docx2.path), 'Batch 2 DOCX must be written to a unique path');

  // 2. Export PDF twice on the same day
  const pdf1 = await E.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'pdf' });
  const editedPdf1Bytes = Buffer.from('USER-EDITED-PDF-BATCH-1');
  binFiles.set(pdf1.path, editedPdf1Bytes);
  const pdf2 = await E.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'pdf' });
  assert.notEqual(pdf2.path, pdf1.path, 'Second same-day PDF export must NOT overwrite batch 1 path');
  assert.deepEqual(binFiles.get(pdf1.path), editedPdf1Bytes, 'Batch 1 edited PDF must remain untouched');

  // 3. Export PPTX + photo album twice on the same day -> isolated photo folders & album notes
  const ppt1 = await E.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'pptx' });
  const album1Path = `${ppt1.photoFolder}/PPT照片相册.md`;
  const editedAlbum1 = mdFiles.get(album1Path) + '\n我的相册批注\n';
  mdFiles.set(album1Path, editedAlbum1);
  const ppt1Bytes = Buffer.from(binFiles.get(ppt1.path));

  const ppt2 = await E.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'pptx' });
  assert.notEqual(ppt2.path, ppt1.path, 'Second same-day PPTX must use unique file path');
  assert.notEqual(ppt2.photoFolder, ppt1.photoFolder, 'Second same-day photo album must use isolated folder');
  assert.equal(mdFiles.get(album1Path), editedAlbum1, 'Batch 1 album Markdown edits must remain intact');
  assert.deepEqual(binFiles.get(ppt1.path), ppt1Bytes, 'Batch 1 PPTX bytes must remain intact');

  // 4. Mid-write failure during batch 3 PPTX export must leave batch 1 and batch 2 completely intact
  const ppt2Bytes = Buffer.from(binFiles.get(ppt2.path));
  failOnPathMatch = 'PPT照片相册.md';
  await assert.rejects(() => E.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'pptx' }), /Simulated mid-batch/);
  failOnPathMatch = null;
  assert.equal(mdFiles.get(album1Path), editedAlbum1, 'Batch 1 album must survive batch 3 failure');
  assert.deepEqual(binFiles.get(ppt2.path), ppt2Bytes, 'Batch 2 PPTX must survive batch 3 failure');
});

// ============================================================================
// STAGE 04: P0-06 (Review rating undo must revert ONLY schedule/history delta)
// ============================================================================

test('Stage 04 [P0-06]: rating undo preserves subsequent text/source edits, never resurrects deleted cards, refuses to overwrite newer cross-window ratings, and stays idempotent', async () => {
  const { E } = loadBuiltRuntime();

  const makeReviewHarness = async (seedCard) => {
    const mem = makeMemoryPlugin(E, null);
    await mem.plugin.onload();
    await mem.plugin.addCard(seedCard, 'origin.md');
    const view = new E.StudyView({ containerEl: {} }, mem.plugin);
    view.tab = 'review';
    view.handle = { element: { querySelector: () => null }, update() {} };
    const card = mem.plugin.cards[0];
    view.reviewCard = card;
    view.revealed = true;
    const cbs = view.callbacks().review;
    return { mem, view, cbs, cardId: card.id };
  };

  // 1. Normal single rating + undo: exact restoration of schedule & history, double undo idempotent
  {
    const { mem, view, cbs, cardId } = await makeReviewHarness({ term: 'salient', translation: 'adj. 显著的' });
    const before = structuredClone(mem.plugin.cards.find(c => c.id === cardId));
    await cbs.onRate(cardId, 'good');
    const afterRate = structuredClone(mem.plugin.cards.find(c => c.id === cardId));
    assert.equal(afterRate.reviews.length, 1);
    assert.ok(afterRate.due > before.due);

    await cbs.onUndoLastRating();
    const afterUndo = structuredClone(mem.plugin.cards.find(c => c.id === cardId));
    assert.equal(afterUndo.due, before.due, 'Normal undo must restore original due');
    assert.equal(afterUndo.step, before.step, 'Normal undo must restore original step');
    assert.deepEqual(afterUndo.reviews, before.reviews, 'Normal undo must restore original reviews');
    assert.deepEqual(afterUndo.fsrs, before.fsrs, 'Normal undo must restore original fsrs');

    // Double undo is strictly idempotent (0 additional writes)
    mem.resetSaveCalls();
    await cbs.onUndoLastRating();
    assert.equal(mem.getSaveCalls(), 0, 'Double undo must be a no-op with 0 writes');
  }

  // 2. Rate -> edit translation/note/source -> Undo MUST preserve text/source edits while reverting schedule
  {
    const { mem, cbs, cardId } = await makeReviewHarness({ term: 'ephemeral', translation: 'adj. 短暂的' });
    const before = structuredClone(mem.plugin.cards.find(c => c.id === cardId));
    await cbs.onRate(cardId, 'easy');
    await mem.plugin.editCard(cardId, {
      term: 'ephemeral',
      translation: 'adj. 朝生暮死的；转瞬即逝的（修订）',
      note: '用户新增个人例句笔记',
      source: 'updated-source.md',
    });
    await cbs.onUndoLastRating();
    const afterUndo = mem.plugin.cards.find(c => c.id === cardId);
    assert.equal(afterUndo.translation, 'adj. 朝生暮死的；转瞬即逝的（修订）', 'Undo MUST preserve subsequent translation edit');
    assert.equal(afterUndo.note, '用户新增个人例句笔记', 'Undo MUST preserve subsequent note edit');
    assert.equal(afterUndo.source, 'updated-source.md', 'Undo MUST preserve subsequent source edit');
    assert.equal(afterUndo.due, before.due, 'Undo must still revert due to pre-rating value');
    assert.equal(afterUndo.reviews.length, 0, 'Undo must still revert reviews history');
  }

  // 3. Rate -> delete card -> Undo MUST NOT resurrect the deleted card
  {
    const { mem, cbs, cardId } = await makeReviewHarness({ term: 'obsolete', translation: 'adj. 过时的' });
    await cbs.onRate(cardId, 'hard');
    await mem.plugin.commit(d => { d.cards = d.cards.filter(c => c.id !== cardId); });
    assert.equal(mem.plugin.cards.length, 0);
    await cbs.onUndoLastRating();
    assert.equal(mem.plugin.cards.length, 0, 'Undo MUST NOT resurrect a deleted card');
    assert.equal(mem.getDisk().cards.length, 0, 'Disk must still have 0 cards after undo on deleted card');
  }

  // 4. Rate -> another window / external device records a newer rating -> Undo MUST NOT overwrite the newer rating
  {
    const { mem, cbs, cardId } = await makeReviewHarness({ term: 'ubiquitous', translation: 'adj. 无处不在的' });
    await cbs.onRate(cardId, 'good');
    const afterFirstRate = structuredClone(mem.plugin.cards.find(c => c.id === cardId));
    // Simulate another window / cross-device rating arriving later
    await mem.plugin.commit(d => {
      const idx = d.cards.findIndex(c => c.id === cardId);
      d.cards[idx] = E.scheduleReview(d.cards[idx], 'easy', Date.now() + 60_000);
    });
    const afterExternalRate = structuredClone(mem.plugin.cards.find(c => c.id === cardId));
    assert.equal(afterExternalRate.reviews.length, afterFirstRate.reviews.length + 1);

    await cbs.onUndoLastRating();
    const afterUndo = mem.plugin.cards.find(c => c.id === cardId);
    assert.equal(afterUndo.reviews.length, afterExternalRate.reviews.length, 'Undo MUST NOT overwrite newer rating from another window');
    assert.equal(afterUndo.due, afterExternalRate.due, 'Newer cross-window due must remain intact');
  }
});

// ============================================================================
// STAGE 05: P1-13 (Debounced flush conflict replay), P1-14 (Delete undo snapshot & dedup),
//           P1-12 (Stale rating callback session isolation)
// ============================================================================

test('Stage 05 [P1-13]: flushPendingSave replays debounced edits arriving during blocked conflict merge and flushes them to disk without losing remote edits', async () => {
  const { E } = loadBuiltRuntime();
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  await mem.plugin.commit(d => {
    d.settings.sidebarWidthPx = 300;
    d.settings.dailyGoal = 10;
  });

  // External device edits dailyGoal = 25 on disk
  const remote = mem.getDisk();
  remote.settings.dailyGoal = 25;
  mem.setDisk(remote);

  // Intercept first saveData inside flushPendingSave with a controllable gate
  let releaseSave1;
  let saveStarted;
  const save1StartedP = new Promise(r => { saveStarted = r; });
  const origSave = mem.plugin.saveData;
  let intercepted = false;
  mem.plugin.saveData = async (d) => {
    if (!intercepted) {
      intercepted = true;
      saveStarted();
      await new Promise(r => { releaseSave1 = r; });
    }
    return origSave(d);
  };

  // Trigger debounced edit #1 (width = 320, miniPeekBar = false) and immediately start flush
  mem.plugin.commitDebounced(d => {
    d.settings.sidebarWidthPx = 320;
    d.settings.miniPeekBar = false;
  }, [], 80);
  const flush1 = mem.plugin.flushPendingSave();
  await save1StartedP;

  // While flush #1 is blocked awaiting saveData after conflict merge, user resizes to 411!
  mem.plugin.commitDebounced(d => {
    d.settings.sidebarWidthPx = 411;
  }, [], 80);

  releaseSave1();
  await flush1;
  // Flush any scheduled follow-up save
  await mem.plugin.flushPendingSave();

  assert.equal(mem.plugin.settings.sidebarWidthPx, 411, 'In-memory width must retain 411 arriving during conflict merge');
  assert.equal(mem.plugin.settings.dailyGoal, 25, 'Remote dailyGoal=25 must be preserved');
  assert.equal(mem.getDisk().settings.sidebarWidthPx, 411, 'Persisted disk width must also reach 411 (restarted state)');
  assert.equal(mem.getDisk().settings.dailyGoal, 25, 'Persisted disk must preserve remote dailyGoal=25');
});

test('Stage 05 [P1-14]: removeCard & removeCardsBatch snapshot inside commit (preserving queued edits) and undo skips duplicateKey collisions while allowing different senses', async () => {
  const { ctx, E } = loadBuiltRuntime();
  const capturedActions = [];
  ctx.CiyuUI.showCiyuToast = (_msg, opts) => {
    if (opts?.action?.onClick) capturedActions.push(opts.action.onClick);
    return { hide() {}, setMessage() {} };
  };
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  await mem.plugin.addCard({ term: 'bank', translation: 'n. 银行' }, 'a.md');
  await mem.plugin.addCard({ term: 'crisp', translation: 'adj. 脆的' }, 'a.md');
  const bankId = mem.plugin.cards[0].id;
  const crispId = mem.plugin.cards[1].id;

  // Block the queued editCard so removeCard is queued BEFORE editCard resolves!
  let releaseEdit;
  let editStarted;
  const editStartedP = new Promise(r => { editStarted = r; });
  const origSave = mem.plugin.saveData;
  let blockOnce = true;
  mem.plugin.saveData = async (d) => {
    if (blockOnce) {
      blockOnce = false;
      editStarted();
      await new Promise(r => { releaseEdit = r; });
    }
    return origSave(d);
  };

  const editP = mem.plugin.editCard(bankId, { term: 'bank', translation: 'n. 银行；金融机构（已修订）', note: '新备注' });
  await editStartedP;
  const removeP = mem.plugin.removeCard(bankId);
  releaseEdit();
  await Promise.all([editP, removeP]);
  assert.equal(mem.plugin.cards.some(c => c.id === bankId), false);

  // Clicking Undo from removeCard MUST restore the edited version (not stale pre-edit snapshot!)
  assert.ok(capturedActions.length >= 1, 'removeCard must offer Undo action');
  await capturedActions.pop()();
  await mem.plugin.pending;
  const restoredBank = mem.plugin.cards.find(c => c.id === bankId);
  assert.equal(restoredBank?.translation, 'n. 银行；金融机构（已修订）', 'removeCard undo must preserve edit queued right before delete');

  // Same check for removeCardsBatch
  let releaseEdit2;
  let edit2Started;
  const edit2StartedP = new Promise(r => { edit2Started = r; });
  let blockOnce2 = true;
  mem.plugin.saveData = async (d) => {
    if (blockOnce2) {
      blockOnce2 = false;
      edit2Started();
      await new Promise(r => { releaseEdit2 = r; });
    }
    return origSave(d);
  };
  const editP2 = mem.plugin.editCard(crispId, { term: 'crisp', translation: 'adj. 清脆的（队列中修订）' });
  await edit2StartedP;
  const batchRemoveP = mem.plugin.removeCardsBatch([crispId]);
  releaseEdit2();
  await Promise.all([editP2, batchRemoveP]);
  assert.ok(capturedActions.length >= 1, 'removeCardsBatch must offer Undo action');
  await capturedActions.pop()();
  await mem.plugin.pending;
  assert.equal(
    mem.plugin.cards.find(c => c.id === crispId)?.translation,
    'adj. 清脆的（队列中修订）',
    'removeCardsBatch undo must preserve edit queued right before batch delete'
  );

  // Verify restoreCard dedup: same term+meaning already exists -> MUST NOT create duplicate!
  const countBeforeRestore = mem.plugin.cards.length;
  await mem.plugin.restoreCard({ id: 'old-bank-id', term: 'bank', translation: 'n. 银行；金融机构（已修订）', created: 1, updated: 1, due: 1, step: -1, reviews: [] }, 0);
  assert.equal(mem.plugin.cards.length, countBeforeRestore, 'restoreCard must NOT create duplicate when same term+meaning already exists');

  // Different sense of same word ('bank' = 河岸) MUST still be allowed to coexist!
  await mem.plugin.restoreCard({ id: 'old-bank-river', term: 'bank', translation: 'n. 河岸', created: 1, updated: 1, due: 1, step: -1, reviews: [] }, 0);
  assert.equal(mem.plugin.cards.length, countBeforeRestore + 1, 'restoreCard MUST allow a different meaning of the same word to coexist');
});

test('Stage 05 [P1-12]: stale rating callback resolving after switching to a new review session cannot pollute Session B ratings/relearn/undo/pending lock', async () => {
  const { E } = loadBuiltRuntime();
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  await mem.plugin.addCard({ term: 'alpha', translation: 'n. 阿尔法' }, 'a.md');
  await mem.plugin.addCard({ term: 'beta', translation: 'n. 贝塔' }, 'b.md');
  const cardA = mem.plugin.cards[0];
  const cardB = mem.plugin.cards[1];

  const view = new E.StudyView({ containerEl: {} }, mem.plugin);
  view.app = mem.plugin.app;
  view.tab = 'review';
  view.refresh = () => {};
  let focusCalls = 0;
  view.handle = {
    element: { querySelector: () => ({ focus: () => { focusCalls++; } }) },
    update() {},
  };
  view.reviewCard = cardA;
  view.revealed = true;

  // Delay rateCard for A so we can start Session B before A finishes
  let releaseRateA;
  let rateAStarted;
  const rateAStartedP = new Promise(r => { rateAStarted = r; });
  const origRate = mem.plugin.rateCard.bind(mem.plugin);
  let rateCallCount = 0;
  mem.plugin.rateCard = (...args) => {
    rateCallCount++;
    if (rateCallCount === 1) {
      rateAStarted();
      return new Promise((resolve, reject) => {
        releaseRateA = () => origRate(...args).then(resolve, reject);
      });
    }
    return origRate(...args);
  };

  const cbs = view.callbacks().review;
  const rateAPromise = cbs.onRate(cardA.id, 'again');
  await rateAStartedP;
  assert.equal(view.ratingPending, true);

  // User starts a NEW review session (Session B) containing ONLY card B while A is still saving!
  view.startCustomReviewQueue([cardB], 'Session B');
  view.reviewCard = cardB;
  view.revealed = true;
  assert.deepEqual([...view.ratings], []);
  const focusBefore = focusCalls;

  // Now stale rateA resolves!
  releaseRateA();
  await rateAPromise;

  // Card A was persisted once, AND Session B state MUST remain unpolluted!
  assert.equal(mem.plugin.cards.find(c => c.id === cardA.id).reviews.length, 1, 'Card A must be saved once');
  assert.deepEqual([...view.ratings], [], 'Stale Session A callback MUST NOT push into Session B ratings');
  assert.equal(view.relearnQueue.some(e => e.id === cardA.id), false, 'Stale Session A callback MUST NOT add Card A to Session B relearnQueue');
  assert.equal(view.lastReviewUndo, null, 'Stale Session A callback MUST NOT set Session B lastReviewUndo');
  assert.equal(focusCalls, focusBefore, 'Stale Session A callback MUST NOT steal focus in Session B');
});

// ============================================================================
// STAGE 06: P1-16, P1-15, P1-17, P1-18, P1-19, P1-20, P1-21
// ============================================================================

test('Stage 06 [P1-16 & P1-15]: unknown answers never convert to A; all 29 bundled official papers score 497.0 (55/55) and record score history', async () => {
  const { E } = loadBuiltRuntime();
  const distDir = path.join(PROJECT_ROOT, 'dist/ciyu-study');
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  mem.plugin.manifest.dir = distDir;
  mem.plugin.app.vault.adapter = {
    exists: async (p) => fs.existsSync(p),
    readBinary: async (p) => fs.readFileSync(p),
    read: async (p) => fs.readFileSync(p, 'utf8'),
    write: async () => {},
  };
  const ctrl = new E.Cet6StudyController(mem.plugin);

  // P1-16: Missing answerKey ('') must NOT match 'A' and must NOT score or fabricate 'A'
  ctrl.docCache.set('synthetic-missing', {
    listening: {
      groups: [{
        id: 'g1',
        questions: [
          { number: 1, answerKey: '' },
          { number: 2, answerKey: 'A' },
          { number: 3, answerKey: 'INVALID' },
        ],
      }],
    },
    bankedCloze: { questions: [] },
    matching: { questions: [] },
    carefulReading: { passages: [] },
  });
  ctrl.userAnswers('synthetic-missing').set(1, 'A');
  ctrl.userAnswers('synthetic-missing').set(2, 'A');
  ctrl.userAnswers('synthetic-missing').set(3, 'A');
  const synthScore = ctrl.computeObjectiveScore497('synthetic-missing');
  assert.equal(synthScore.total, 1, 'Only valid single-letter answerKey should be scorable');
  assert.equal(synthScore.correct, 1, 'Picking A on unknown answer Q1 must NOT count as correct');

  // P1-15: Load ALL 29 bundled official papers (14 CET-6 + 15 CET-4 = 1,595 questions)
  let checkedPapers = 0;
  for (const level of ['cet6', 'cet4']) {
    const gz = fs.readFileSync(path.join(distDir, `transcripts/${level}-official-papers.json.gz`));
    const bundle = JSON.parse(zlib.gunzipSync(gz).toString('utf8'));
    for (const [pid, rawDoc] of Object.entries(bundle.papers || {})) {
      checkedPapers++;
      ctrl.docCache.set(pid, rawDoc);
      const ans = ctrl.userAnswers(pid);
      ans.clear();
      const allQs = [
        ...(rawDoc.listening?.groups || []).flatMap(g => g.questions || []),
        ...(rawDoc.bankedCloze?.questions || []),
        ...(rawDoc.matching?.questions || []),
        ...(rawDoc.carefulReading?.passages || []).flatMap(p => p.questions || []),
      ];
      assert.equal(allQs.length, 55, `${pid} must have 55 objective questions`);

      // All-blank control
      const blank = ctrl.computeObjectiveScore497(pid);
      assert.equal(blank.total, 55, `${pid} total must be 55`);
      assert.equal(blank.answered, 0);
      assert.equal(blank.score, 0);

      // All-correct check -> 497.0 & history recorded
      for (const q of allQs) ans.set(q.number, q.answerKey);
      const full = ctrl.computeObjectiveScore497(pid);
      assert.equal(full.score, 497, `${pid} all-correct must score 497.0`);
      assert.equal(full.correct, 55, `${pid} correct must be 55`);
      assert.equal(full.total, 55, `${pid} total must be 55`);
      assert.equal(full.answered, 55, `${pid} answered must be 55`);
      const hist = ctrl.recordPaperScoreAttempt(pid);
      assert.ok(hist && hist.latestScore === 497 && hist.attemptCount === 1, `${pid} must record score history`);

      // Miss 1 careful reading question (-14.2 -> 482.8)
      const q55 = allQs.find(q => q.number === 55);
      ans.set(55, q55.answerKey === 'A' ? 'B' : 'A');
      const missOne = ctrl.computeObjectiveScore497(pid);
      assert.equal(missOne.correct, 54);
      assert.equal(missOne.score, 482.8, `${pid} missing Q55 must score 482.8`);
    }
  }
  assert.equal(checkedPapers, 29, 'Must validate all 29 bundled official papers (14 CET-6 + 15 CET-4)');
});

test('Stage 06 [P1-17, P1-18, P1-19, P1-20, P1-21]: mistake collection freezes paperId, empty clear persists, late startup load preserves edits, mistake delete undo works, and CRLF patches cleanly', async () => {
  const { ctx, E } = loadBuiltRuntime();
  const capturedActions = [];
  ctx.CiyuUI.showCiyuToast = (_msg, opts) => {
    if (opts?.action?.onClick) capturedActions.push(opts.action.onClick);
    return { hide() {}, setMessage() {} };
  };

  // P1-18 & P1-19: Exam progress persistence + empty clear + late startup load race
  const progressDisk = new Map();
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  let releaseRead;
  let readStarted;
  const readStartedP = new Promise(r => { readStarted = r; });
  let blockNextRead = false;
  mem.plugin.app.vault.adapter = {
    exists: async (p) => progressDisk.has(p),
    read: async (p) => {
      if (blockNextRead) {
        blockNextRead = false;
        readStarted();
        await new Promise(r => { releaseRead = r; });
      }
      return progressDisk.get(p);
    },
    write: async (p, text) => { progressDisk.set(p, text); },
  };
  const ctrl = new E.Cet6StudyController(mem.plugin);
  const wsCbs = ctrl.examWorkspaceCallbacks(true);
  const listenCbs = ctrl.listeningCallbacks();

  // Answer via listening, persist, then clear last answer and flush -> MUST persist empty!
  ctrl.activePaperId = '202606-1';
  listenCbs.onSelectOption(1, 'B');
  await ctrl.flushExamProgress();
  assert.ok(progressDisk.has(ctrl.examProgressFilePath()), 'Listening answer must persist to exam-progress.json');
  wsCbs.onAnswerObjective(1, '');
  await ctrl.flushExamProgress();
  const ctrlReload = new E.Cet6StudyController(mem.plugin);
  await ctrlReload.loadExamProgress();
  assert.equal(ctrlReload.userAnswers('202606-1').size, 0, 'Clearing last answer must persist and stay empty after reload');

  // P1-19: Seed disk with old progress for paper A (Q1=A) and paper B (Q2=C); delay loadExamProgress while user selects paper C & answers paper A Q1=D!
  progressDisk.set(ctrl.examProgressFilePath(), JSON.stringify({
    v: 1,
    activePaperId: '202606-1',
    activePaperSection: 'listening',
    answers: { '202606-1': { '1': 'A' }, '202606-2': { '2': 'C' } },
    gradedPapers: [],
    scoreHistory: {},
  }));
  const ctrlRace = new E.Cet6StudyController(mem.plugin);
  blockNextRead = true;
  const loadP = ctrlRace.loadExamProgress();
  await readStartedP;
  ctrlRace.activePaperId = '202606-1';
  ctrlRace.examWorkspaceCallbacks(true).onAnswerObjective(1, 'D');
  ctrlRace.openPaperReader('202606-3', { skipAutoWide: true }).catch(() => {});
  releaseRead();
  await loadP;
  assert.equal(ctrlRace.activePaperId, '202606-3', 'Late loadExamProgress must NOT clobber user paper selection');
  assert.equal(ctrlRace.userAnswers('202606-1').get(1), 'D', 'Late loadExamProgress must NOT overwrite user answer');
  assert.equal(ctrlRace.userAnswers('202606-2').get(2), 'C', 'Untouched paper B progress must still be restored');

  // P1-17: Freeze paperId during mistake collection even if activePaperId switches mid-flight
  ctrl.docCache.set('202606-1', {
    listening: { groups: [] },
    bankedCloze: {
      wordBank: [{ key: 'A', word: 'alpha' }, { key: 'B', word: 'beta' }],
      questions: [
        { number: 26, blockId: 'cet6-202606-1-q26', answerKey: 'A', answerWord: 'alpha' },
        { number: 27, blockId: 'cet6-202606-1-q27', answerKey: 'B', answerWord: 'beta' },
      ],
    },
    matching: { questions: [] },
    carefulReading: { passages: [] },
  });
  ctrl.activePaperId = '202606-1';
  ctrl.userAnswers('202606-1').set(26, 'C');
  ctrl.userAnswers('202606-1').set(27, 'C');
  const origCommit = mem.plugin.commit.bind(mem.plugin);
  let switchedOnce = false;
  mem.plugin.commit = (fn, panels) => {
    const p = origCommit(fn, panels);
    if (!switchedOnce) {
      switchedOnce = true;
      ctrl.activePaperId = '202606-2'; // user switches paper right after first await!
    }
    return p;
  };
  ctrl.examWorkspaceCallbacks(true).onAddSectionWrongToMistakes('banked');
  await new Promise(r => setImmediate(r));
  await mem.plugin.pending;
  mem.plugin.commit = origCommit;
  assert.equal(mem.plugin.data.mistakes.length, 2);
  assert.ok(mem.plugin.data.mistakes.every(m => m.paperId === '202606-1'), 'All collected mistakes must keep starting paperId 202606-1');

  // P1-20: Deleting a mistake offers working Undo restoring note, status & position
  const victimId = mem.plugin.data.mistakes[0].id;
  await mem.plugin.commit(d => { d.mistakes[0].note = '关键错因笔记'; d.mistakes[0].status = 'reviewing'; });
  capturedActions.length = 0;
  ctrl.mistakesCallbacks().onRemoveMistake(victimId);
  await new Promise(r => setImmediate(r));
  await mem.plugin.pending;
  await new Promise(r => setImmediate(r));
  assert.equal(mem.plugin.data.mistakes.some(m => m.id === victimId), false);
  assert.equal(capturedActions.length, 1, 'onRemoveMistake MUST offer Undo toast action');
  capturedActions.pop()();
  await new Promise(r => setImmediate(r));
  await mem.plugin.pending;
  const restoredM = mem.plugin.data.mistakes.find(m => m.id === victimId);
  assert.ok(restoredM && restoredM.note === '关键错因笔记', 'Mistake undo must restore note and status');

  // P1-21: CRLF listening answer patch matches LF and preserves CRLF + trailing blockquote
  const lfSample = '### 听力答案（1–25）\n\n> [!check]- 展开听力答案\n> | 题号 | 答案 |\n> | --- | --- |\n> | 1–5 | 1. A · 2. A · 3. A · 4. A · 5. A |\n> 个人补充\n';
  const crlfSample = lfSample.replace(/\n/g, '\r\n');
  const lfRes = E.patchVerifiedListeningAnswersInMarkdown(lfSample, '202412-1');
  const crlfRes = E.patchVerifiedListeningAnswersInMarkdown(crlfSample, '202412-1');
  assert.equal(lfRes.changed, true);
  assert.equal(crlfRes.changed, true, 'CRLF note must NOT be silently skipped');
  assert.equal(crlfRes.content.replace(/\r\n/g, '\n'), lfRes.content, 'CRLF and LF must yield identical repaired answers');
  assert.ok(crlfRes.content.includes('\r\n') && crlfRes.content.includes('> 个人补充'));
  assert.equal(E.patchVerifiedListeningAnswersInMarkdown(crlfRes.content, '202412-1').changed, false);
});

// ============================================================================
// STAGE 07: P1-01 (Stale paper load hijacks foreground), P1-02 (Group switch keeps loopSentence),
//           P1-03 (Listening _segmentById & _sortedSentences empty after transcript injection)
// ============================================================================

test('Stage 07 [P1-01, P1-02, P1-03]: stale paper load cannot hijack active player, group switch clears loopSentence (no 250s->54s snapback), and transcript injection rebuilds segment & sentence indexes', async () => {
  const { E } = loadBuiltRuntime();
  const distDir = path.join(PROJECT_ROOT, 'dist/ciyu-study');
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  mem.plugin.manifest.dir = distDir;
  mem.plugin.app.vault.adapter = {
    exists: async (p) => fs.existsSync(p),
    readBinary: async (p) => fs.readFileSync(p),
    read: async (p) => fs.readFileSync(p, 'utf8'),
    write: async () => {},
  };
  const ctrl = new E.Cet6StudyController(mem.plugin);

  // P1-03: Loading bundled paper with transcripts MUST populate _segmentById & sorted _sortedSentences
  const doc1 = await ctrl.ensurePaperLoaded('202506-1');
  assert.ok(doc1 && doc1.listening.groups.length > 0);
  const allSegs = doc1.listening.groups.flatMap(g => g.segments || []).filter(s => s?.id);
  assert.ok(allSegs.length > 0, '202506-1 must have transcript segments');
  assert.equal(doc1._segmentById?.size, allSegs.length, '_segmentById must index every segment after transcript injection');
  assert.ok(Array.isArray(doc1._sortedSentences) && doc1._sortedSentences.length > 0, '_sortedSentences must be populated after transcript/timing injection');
  for (let i = 1; i < doc1._sortedSentences.length; i++) {
    assert.ok(doc1._sortedSentences[i].endSec >= doc1._sortedSentences[i - 1].endSec, '_sortedSentences must be sorted ascending by endSec');
  }

  // P1-02: Switching group/section MUST clear loopSentence so playback at 250s is NEVER snapped back to 54s
  const listenCbs = ctrl.listeningCallbacks();
  ctrl.activePaperId = '202506-1';
  ctrl.listeningGroupId = doc1.listening.groups[0].id;
  listenCbs.onToggleLoopSentence('sent-1', 'seg-1', 54, 62);
  assert.ok(ctrl.loopSentence && ctrl.loopSentence.startSec === 54);
  // Toggling segment loop must be mutually exclusive with sentence loop
  listenCbs.onToggleLoopSegment('seg-2');
  assert.equal(ctrl.loopSentence, null, 'Enabling loopSegment must clear loopSentence (mutually exclusive)');
  // Re-arm sentence loop, then switch to group 2
  listenCbs.onToggleLoopSentence('sent-1', 'seg-1', 54, 62);
  assert.equal(ctrl.loopSegmentId, null, 'Enabling loopSentence must clear loopSegmentId');
  const group2 = doc1.listening.groups[1];
  listenCbs.onSelectGroup(group2.id);
  assert.equal(ctrl.loopSentence, null, 'Switching group must clear loopSentence so 250s is never pulled back to 54s');
  // Re-arm sentence loop, then switch section
  listenCbs.onToggleLoopSentence('sent-2', 'seg-2', 54, 62);
  listenCbs.onChangeSection('B');
  assert.equal(ctrl.loopSentence, null, 'Switching section must clear loopSentence');

  // P1-01: Stale ensurePaperLoaded(A) finishing AFTER user opened paper B must NOT hijack foreground audio or group!
  const ctrlRace = new E.Cet6StudyController(mem.plugin);
  const preparedPapers = [];
  ctrlRace.prepareAudioForPaper = (paper) => {
    preparedPapers.push(paper.id);
    ctrlRace.audioPaperId = paper.id;
  };
  let releasePaperA;
  let paperAStarted;
  const paperAStartedP = new Promise(r => { paperAStarted = r; });
  const origBundled = ctrlRace.getBundledOfficialPaperDoc.bind(ctrlRace);
  ctrlRace.getBundledOfficialPaperDoc = async (paper) => {
    const d = await origBundled(paper);
    if (paper.id === '202506-1') {
      paperAStarted();
      await new Promise(r => { releasePaperA = r; });
    }
    return d;
  };
  const openA = ctrlRace.openListeningSelfCheck('202506-1', undefined, { skipAutoWide: true });
  await paperAStartedP;
  await ctrlRace.openListeningSelfCheck('202506-2', undefined, { skipAutoWide: true });
  assert.equal(ctrlRace.activePaperId, '202506-2');
  assert.equal(ctrlRace.audioPaperId, '202506-2');
  const groupAfterB = ctrlRace.listeningGroupId;

  // Now paper A finishes late!
  releasePaperA();
  await openA;
  assert.ok(ctrlRace.docCache.has('202506-1'), 'Stale paper A may still populate docCache');
  assert.equal(ctrlRace.activePaperId, '202506-2', 'Stale paper A must NOT change activePaperId');
  assert.equal(ctrlRace.audioPaperId, '202506-2', 'Stale paper A must NOT hijack foreground audio player');
  assert.equal(ctrlRace.listeningGroupId, groupAfterB, 'Stale paper A must NOT overwrite paper B listeningGroupId');
});

// ============================================================================
// STAGE 08: P1-06, P1-07, P1-08, P1-09, P1-35, P1-36, P2-12
// ============================================================================

test('Stage 08 [P1-06, P1-07, P1-08, P1-09, P2-12]: stale suggest/stream/breakdown/archive callbacks cannot corrupt newer lookup entries and dispose() cancels all derived requests', async () => {
  const { E } = loadBuiltRuntime();
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();

  // P1-06: Stale suggest() rejection must NOT overwrite newer successful lookup B with 'miss'
  {
    let rejectSuggestA;
    let suggestAStarted;
    const suggestAStartedP = new Promise(r => { suggestAStarted = r; });
    mem.plugin.dictionaries = {
      find: async (term) => term === 'ocean' ? { source: '常用词库', entry: { term: 'ocean', translation: 'n. 海洋' } } : null,
      findAnyPack: async () => null,
      suggest: () => {
        suggestAStarted();
        return new Promise((_res, rej) => { rejectSuggestA = rej; });
      },
      searchByPinyin: async () => null,
    };
    const session = new E.LookupSession(mem.plugin);
    const searchA = session.search('zzztypo');
    await suggestAStartedP;
    await session.search('ocean');
    assert.equal(session.status, 'success');
    assert.equal(session.entry.term, 'ocean');
    rejectSuggestA(new Error('late suggest error'));
    await searchA;
    assert.equal(session.status, 'success', 'Stale suggest catch must NOT flip newer success B into miss');
    assert.equal(session.entry?.term, 'ocean');
  }

  // P1-07: Cancelled streaming search resets isStreaming=false for next offline word lookup
  {
    const session = new E.LookupSession(mem.plugin);
    session.isStreaming = true;
    mem.plugin.dictionaries = {
      find: async () => ({ source: '常用词库', entry: { term: 'forest', translation: 'n. 森林' } }),
      findAnyPack: async () => null,
      suggest: async () => ({ items: [] }),
    };
    await session.search('forest');
    assert.equal(session.isStreaming, false, 'New offline word lookup must have isStreaming=false after prior streaming');
  }

  // P1-08: Stale offline sentence breakdown resolving AFTER switching to a new query must NOT attach to new entry
  {
    let releaseDictLoad;
    let dictLoadStarted;
    const dictLoadStartedP = new Promise(r => { dictLoadStarted = r; });
    mem.plugin.settings.model = '';
    mem.plugin.dictionaries = {
      load: () => {
        dictLoadStarted();
        return new Promise(r => { releaseDictLoad = () => r({ entries: { resilience: ['rɪˈzɪliəns', 'n. 韧性', {}] } }); });
      },
      find: async () => ({ source: '常用词库', entry: { term: 'forest', translation: 'n. 森林' } }),
      findAnyPack: async () => null,
    };
    const session = new E.LookupSession(mem.plugin);
    session.setEntry({ term: 'Resilience helps people recover quickly from adversity.', translation: '韧性帮助人们快速恢复。' });
    const bdP = session.analyzeSentenceBreakdown();
    await dictLoadStartedP;
    // Switch to a brand new entry before runOffline resolves!
    session.setEntry({ term: 'ocean', translation: 'n. 海洋' });
    releaseDictLoad();
    await bdP;
    assert.equal(session.sentenceBreakdown, null, 'Stale offline sentence breakdown must NOT attach to new entry');
  }

  // P1-09: Stale archive for 'forest' finishing AFTER switching to 'ocean' must NOT mark 'ocean' archived!
  {
    let releaseArchiveA;
    let archiveAStarted;
    const archiveAStartedP = new Promise(r => { archiveAStarted = r; });
    mem.plugin.archive = () => {
      archiveAStarted();
      return new Promise(r => { releaseArchiveA = () => r('词屿/每日词汇/2026-12-17.md'); });
    };
    mem.plugin.findArchivedWord = async (term) => (
      String(term).toLowerCase() === 'forest'
        ? { date: '2026-12-17', notePath: '词屿/每日词汇/2026-12-17.md', term, blockId: 'ciyu-' + term, line: 1, isToday: true }
        : null
    );
    mem.plugin.notifyArchiveWithJump = () => {};
    const session = new E.LookupSession(mem.plugin);
    session.setEntry({ term: 'forest', translation: 'n. 森林' });
    const forestDisplayed = session.props().result;
    assert.ok(forestDisplayed?.id, 'forestDisplayed must have id');
    const archP = session.callbacks().onSaveToToday(forestDisplayed);
    await archiveAStartedP;
    // Switch to 'ocean' before archive(forest) finishes!
    session.setEntry({ term: 'ocean', translation: 'n. 海洋' });
    releaseArchiveA();
    const ok = await archP;
    assert.equal(ok, true, 'onSaveToToday resolves true when archive succeeded');
    assert.equal(session.props().result.savedToday, false, 'Stale forest archive must NOT mark ocean as savedToday');
    assert.equal(session.archivedMatch, null, 'Stale forest archive must NOT overwrite ocean archivedMatch');

    // Partial failure truthfulness: addCard throws while archive succeeds -> notice must report partial failure, NOT false success
    const notices = [];
    mem.plugin.notifyArchiveWithJump = (msg) => notices.push(String(msg));
    mem.plugin.addCard = async () => { throw new Error('disk full'); };
    mem.plugin.archive = async () => '词屿/每日词汇/2026-12-17.md';
    const oceanDisplayed = session.props().result;
    await session.callbacks().onSaveToToday(oceanDisplayed);
    assert.ok(
      notices.some(m => m.includes('失败') && m.includes('ocean')),
      `Partial failure notice must mention addCard failure, got: ${JSON.stringify(notices)}`
    );
  }

  // P2-12: Unified dispose() cancels ALL derived requests (morpheme, mindMap, countability, breakdown, request)
  {
    const session = new E.LookupSession(mem.plugin);
    session.request = new AbortController();
    session.breakdownRequest = new AbortController();
    session.morphemeRequest = new AbortController();
    session.mindMapRequest = new AbortController();
    session.countabilityRequest = new AbortController();
    let updatesAfterDispose = 0;
    session.onUpdate = () => { updatesAfterDispose++; };
    assert.equal(typeof session.dispose, 'function', 'LookupSession must expose unified dispose()');
    session.dispose();
    assert.equal(session.request.signal.aborted, true);
    assert.equal(session.breakdownRequest.signal.aborted, true);
    assert.equal(session.morphemeRequest.signal.aborted, true);
    assert.equal(session.mindMapRequest.signal.aborted, true);
    assert.equal(session.countabilityRequest.signal.aborted, true);
    session.update();
    assert.equal(updatesAfterDispose, 0, 'Disposed session must not emit updates');
  }
});

test('Stage 08 [P1-35 & P1-36]: public fallback cache preserves true provider, isolates truncated 749-char text and endpoint changes; offline sentence breakdown decodes real common.json.gz tuple entries', async () => {
  const { E } = loadBuiltRuntime({
    requestUrl: async (opts) => {
      const url = typeof opts === 'string' ? opts : String(opts?.url || '');
      const parsed = new URL(url);
      if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
        throw new Error('ECONNREFUSED local Ollama');
      }
      if (parsed.hostname === 'api.mymemory.translated.net') {
        return { status: 200, json: { responseData: { translatedText: '这是一段公开兜底译文。' } } };
      }
      throw new Error('Unexpected host: ' + parsed.hostname);
    },
  });
  const distDir = path.join(PROJECT_ROOT, 'dist/ciyu-study');
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  mem.plugin.manifest.dir = distDir;
  mem.plugin.settings.allowPublicFallbackTranslate = true;
  mem.plugin.dictionaries = {
    find: async () => null,
    findAnyPack: async () => null,
    suggest: async () => ({ items: [] }),
    load: async () => {
      const gz = fs.readFileSync(path.join(distDir, 'dictionaries/common.json.gz'));
      return JSON.parse(zlib.gunzipSync(gz).toString('utf8'));
    },
  };

  // P1-35 part 1: Short sentence cached from opted-in public fallback MUST keep public provider on 2nd lookup (NEVER say 本地整句翻译!)
  const session = new E.LookupSession(mem.plugin);
  await session.search('Short synthetic sentence for cache test.');
  assert.match(String(session.resultProvider || ''), /公开|MyMemory/u);
  await session.search('Short synthetic sentence for cache test.');
  assert.doesNotMatch(String(session.resultProvider || ''), /本地整句翻译/u, 'Cached public fallback must NEVER be relabeled as 本地整句翻译');
  assert.match(String(session.resultProvider || ''), /公开|MyMemory/u, '2nd hit must preserve real public provider');

  // P1-35 part 2: 749-char truncated fallback must NOT be cached as a full-text hit
  const prefix500 = 'Resilience grows through deliberate practice and reflection. '.repeat(9).slice(0, 520);
  const longTextA = prefix500 + ' Tail alpha ending with unique clause one.' + 'x'.repeat(187);
  assert.equal(longTextA.length, 749);
  const cacheSizeBeforeLong = mem.plugin.modelCache.size;
  await session.search(longTextA);
  assert.equal(mem.plugin.modelCache.size, cacheSizeBeforeLong, 'Truncated (>500 char) public fallback must NOT pollute full-text modelCache');
  assert.match(String(session.resultProvider || ''), /500|截断|节选/u, 'Truncated fallback provider label must indicate partial scope');

  // P1-36: Offline sentence breakdown with REAL common.json.gz tuple format [phonetic, translation, forms]
  mem.plugin.settings.model = '';
  const bdSession = new E.LookupSession(mem.plugin);
  bdSession.setEntry({
    term: 'Resilience requires persistent curiosity and discipline in modern society.',
    translation: '韧性需要持续的好奇心和自律。',
  });
  await bdSession.analyzeSentenceBreakdown();
  assert.equal(bdSession.sentenceBreakdown?.status, 'ready');
  assert.ok(
    bdSession.sentenceBreakdown.keyWords.length >= 2,
    'Offline sentence breakdown must decode real common.json.gz tuple entries [p, t, forms]'
  );
  const resKw = bdSession.sentenceBreakdown.keyWords.find(k => /resilience|curiosity|discipline|persistent/i.test(k.word));
  assert.ok(resKw && resKw.meaningZh && /[\p{Script=Han}]/u.test(resKw.meaningZh), 'Decoded keyword must contain Chinese gloss');
});

// ============================================================================
// STAGE 09 — Doc Import/Export, Homograph Dedup, Phonetics & Runtime Contract
// (P1-37, P1-38, P2-05, P2-06, P2-13)
// ============================================================================

test('Stage 09 [P1-37 & P1-38]: PDF/PPTX study import uses real readPdfExam & recognizeImageBytes adapters (both vocab & archive) and DOCX round-trip preserves homographs via duplicateKey', async () => {
  // 1) Text PDF import (vocab & archive) + Scanned PDF actionable error
  let pdfPages = [
    '1. resilience /rɪˈzɪliəns/ [n.]\n韧性；恢复力\n2. catalyst /ˈkætəlɪst/ [n.]\n催化剂',
  ];
  let ocrCalled = 0;
  const mockExecFile = (_helper, _args, _opts, cb) => {
    ocrCalled++;
    const stdin = { on() {}, end() { cb(null, JSON.stringify(['1. synergy /ˈsɪnərdʒi/ [n.]', '协同效应']), ''); } };
    return { stdin };
  };
  const { E } = loadBuiltRuntime({
    Platform: { isMobile: false, isDesktop: true, isDesktopApp: true, isMacOS: true },
    childProcess: { execFile: mockExecFile },
    loadPdfJs: async () => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: pdfPages.length,
          getPage: async (n) => ({
            getTextContent: async () => ({
              items: pdfPages[n - 1].split('\n').map(str => ({ str, hasEOL: true })),
            }),
            cleanup() {},
          }),
        }),
        destroy: async () => {},
      }),
    }),
  });

  const initMem = (rtE) => {
    const m = makeMemoryPlugin(rtE, rtE.initialData({}));
    m.plugin.data = rtE.initialData({});
    m.plugin.pending = Promise.resolve();
    m.plugin._lastSavedSig = rtE.computeDataQuickSig(m.plugin.data);
    m.plugin._lastSavedBase = structuredClone(m.plugin.data);
    m.plugin._hasPersistedBaseline = true;
    m.plugin.refresh = () => {};
    return m;
  };
  const mem = initMem(E);
  const vaultFiles = new Map();
  mem.plugin.app.vault.getAbstractFileByPath = (p) => vaultFiles.get(p) || null;
  mem.plugin.app.vault.createFolder = async () => {};
  mem.plugin.app.vault.create = async (p, content) => { const f = { path: p, content }; vaultFiles.set(p, f); return f; };
  mem.plugin.app.vault.modify = async (f, content) => { f.content = content; vaultFiles.set(f.path, f); };
  mem.plugin.app.vault.adapter = {
    exists: async (p) => vaultFiles.has(p),
    writeBinary: async (p, ab) => { vaultFiles.set(p, { path: p, data: new Uint8Array(ab) }); },
    getFullPath: (p) => '/mock/vault/' + p,
  };
  const archivedTerms = [];
  mem.plugin.archive = async (entry) => { archivedTerms.push(entry.term); return '词屿/每日词汇/2026-12-17.md'; };

  // Text PDF -> vocabulary
  const pdfVocabRes = await E.importStudyDocument(mem.plugin, {
    scope: 'vocabulary',
    fileName: 'notes.pdf',
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
  });
  assert.equal(pdfVocabRes.imported, 2, 'Text PDF must import 2 entries into vocabulary via readPdfExam');
  assert.ok(mem.plugin.cards.some(c => c.term === 'resilience'));
  assert.ok(mem.plugin.cards.some(c => c.term === 'catalyst'));

  // Text PDF -> archive (must work via plugin.archive!)
  const pdfArchiveRes = await E.importStudyDocument(mem.plugin, {
    scope: 'archive',
    fileName: 'notes.pdf',
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
  });
  assert.equal(pdfArchiveRes.imported, 2, 'Text PDF must also import into daily archive');
  assert.deepEqual(archivedTerms, ['resilience', 'catalyst']);

  // Scanned PDF (empty text layer) -> explicit error mentioning 无文字层/扫描
  pdfPages = ['   \n  '];
  await assert.rejects(
    () => E.importStudyDocument(mem.plugin, {
      scope: 'vocabulary',
      fileName: 'scanned.pdf',
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    }),
    /文字层|扫描/u,
    'Scanned PDF must report clear missing text layer message'
  );

  // PPTX with embedded image & no text on macOS (OCR enabled) -> saves image AND runs recognizeImageBytes OCR
  const tinyPng = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
  const pptxBytes = E.buildPptxFromSlidePngs([tinyPng]);
  const pptMacRes = await E.importStudyDocument(mem.plugin, {
    scope: 'vocabulary',
    fileName: 'slides.pptx',
    bytes: pptxBytes,
  });
  assert.ok(ocrCalled >= 1, 'PPTX image-only import on macOS must reach real recognizeImageBytes OCR');
  assert.equal(pptMacRes.photoCount, 1);
  assert.equal(pptMacRes.imported, 1);
  assert.ok(mem.plugin.cards.some(c => c.term === 'synergy'));

  // PPTX on non-OCR platform (e.g. iPad/Windows) -> preserves saved photos cleanly without crash
  const nonOcrRt = loadBuiltRuntime({
    Platform: { isMobile: true, isDesktop: false, isMacOS: false, isIosApp: true },
  });
  const memIpad = initMem(nonOcrRt.E);
  const ipadFiles = new Map();
  memIpad.plugin.app.vault.getAbstractFileByPath = (p) => ipadFiles.get(p) || null;
  memIpad.plugin.app.vault.createFolder = async () => {};
  memIpad.plugin.app.vault.adapter = {
    exists: async (p) => ipadFiles.has(p),
    writeBinary: async (p, ab) => { ipadFiles.set(p, new Uint8Array(ab)); },
  };
  const pptIpadRes = await nonOcrRt.E.importStudyDocument(memIpad.plugin, {
    scope: 'vocabulary',
    fileName: 'slides.pptx',
    bytes: pptxBytes,
  });
  assert.equal(pptIpadRes.photoCount, 1, 'Non-OCR platform must still save PPTX photos');
  assert.equal(pptIpadRes.imported, 0);

  // 2) P1-38: DOCX round-trip with homographs bank (银行) and bank (河岸) in BOTH orders + exact duplicate skip count
  const docxAB = E.buildStudyDocx([
    { term: 'bank', phonetic: '/bæŋk/', partOfSpeech: 'n.', meaningZh: '银行' },
    { term: 'bank', phonetic: '/bæŋk/', partOfSpeech: 'n.', meaningZh: '河岸' },
  ]);
  const docxBA = E.buildStudyDocx([
    { term: 'bank', phonetic: '/bæŋk/', partOfSpeech: 'n.', meaningZh: '河岸' },
    { term: 'bank', phonetic: '/bæŋk/', partOfSpeech: 'n.', meaningZh: '银行' },
  ]);
  const docxDup = E.buildStudyDocx([
    { term: 'bank', phonetic: '/bæŋk/', partOfSpeech: 'n.', meaningZh: '银行' },
    { term: 'bank', phonetic: '/bæŋk/', partOfSpeech: 'n.', meaningZh: '银行' },
  ]);

  const m1 = initMem(E);
  const r1 = await E.importStudyDocument(m1.plugin, { scope: 'vocabulary', fileName: 'ab.docx', bytes: docxAB });
  assert.equal(r1.imported, 2, 'Both bank homographs must be imported into empty vocab');
  assert.equal(r1.skipped, 0);
  const setAB = [...m1.plugin.cards.map(c => `${c.term}:${c.translation}`)].sort();
  assert.deepEqual(setAB, ['bank:河岸', 'bank:银行']);

  const m2 = initMem(E);
  const r2 = await E.importStudyDocument(m2.plugin, { scope: 'vocabulary', fileName: 'ba.docx', bytes: docxBA });
  assert.equal(r2.imported, 2, 'Reversed homograph DOCX must yield same 2 cards');
  assert.deepEqual([...m2.plugin.cards.map(c => `${c.term}:${c.translation}`)].sort(), setAB);

  // Import into collection that already has bank:银行 -> imports bank:河岸, skips bank:银行
  const m3 = initMem(E);
  await m3.plugin.addCard({ term: 'bank', translation: '银行', pronunciation: '/bæŋk/', partOfSpeech: 'n.' }, '');
  const r3 = await E.importStudyDocument(m3.plugin, { scope: 'vocabulary', fileName: 'ab.docx', bytes: docxAB });
  assert.equal(r3.imported, 1);
  assert.equal(r3.skipped, 1);
  assert.deepEqual([...m3.plugin.cards.map(c => `${c.term}:${c.translation}`)].sort(), setAB);

  // Identical duplicate entries in same DOCX -> imported: 1, skipped: 1
  const m4 = initMem(E);
  const r4 = await E.importStudyDocument(m4.plugin, { scope: 'vocabulary', fileName: 'dup.docx', bytes: docxDup });
  assert.equal(r4.imported, 1);
  assert.equal(r4.skipped, 1);
  assert.equal(m4.plugin.cards.length, 1);
});

test('Stage 09 [P2-05, P2-06, P2-13]: single-side slash phonetics normalize idempotently, long PDF/PPTX entries avoid date/column overlap and drop 0 lines, and runtime contract catches missing declared symbols', async () => {
  const { E, canvasDraws } = loadBuiltRuntime();

  // P2-05: single-side slashes + normal cases + idempotency
  for (const fn of [E.formatPhoneticDisplay, E.docFormatPhonetic]) {
    assert.equal(fn('/wɜːd'), '/wɜːd/');
    assert.equal(fn('wɜːd/'), '/wɜːd/');
    assert.equal(fn(fn('/wɜːd')), '/wɜːd/');
    assert.equal(fn('/wɜːd/'), '/wɜːd/');
    assert.equal(fn('[wɜːd]'), '[wɜːd]');
    assert.equal(fn('英 /wɜːd/ 美 /wɜːrd/'), '英 /wɜːd/ 美 /wɜːrd/');
    assert.equal(fn(''), '');
    assert.equal(fn('/'), '');
  }

  // P2-06: Long PDF entry must NOT collide with date or exceed margins, and short entry stays single-line
  const longMeaning = 'START_SENTINEL 第一条详细释义用于测试自动换行与高度预估；第二条释义继续扩展以确保跨越四行以上；第三条释义涵盖学术与日常语境的细微差别；第四条释义补充固定搭配与考频说明，确保完整保留末尾标记 END_SENTINEL。';
  const longRec = {
    term: 'extraordinary interdisciplinary internationalization framework',
    phonetic: '/ɪkˌstrɔːdnri ˌɪntəˈdɪsəplɪnəri/',
    partOfSpeech: 'n. phr.',
    date: '2026-12-17',
    meaningZh: longMeaning,
    roots: ['extra- 超出', 'inter- 相互'],
    sourceSentence: 'An extraordinary interdisciplinary internationalization framework requires sustained institutional commitment.',
  };
  const shortRec = {
    term: 'apple',
    phonetic: '/ˈæpl/',
    partOfSpeech: 'n.',
    date: '2026-12-17',
    meaningZh: '苹果',
  };

  canvasDraws.length = 0;
  E.renderA4PdfJpegPages([longRec, shortRec], { title: '测试词表' });
  const pdfDraws = [...canvasDraws];
  const pdfAllText = pdfDraws.map(d => d.text).join('\n');
  assert.ok(pdfAllText.includes('START_SENTINEL'), 'PDF must contain START_SENTINEL');
  assert.ok(pdfAllText.includes('END_SENTINEL'), 'PDF must contain END_SENTINEL');
  // Check date collision on the first record's first line
  const longDateDraw = pdfDraws.find(d => d.text === '2026-12-17');
  assert.ok(longDateDraw, 'PDF must draw date');
  const sameRowDraws = pdfDraws.filter(d => d !== longDateDraw && d.canvasIdx === longDateDraw.canvasIdx && Math.abs(d.y - longDateDraw.y) < 12);
  for (const d of sameRowDraws) {
    assert.ok(
      d.x + d.width <= longDateDraw.x - 4,
      `PDF header text "${d.text}" (right=${(d.x + d.width).toFixed(1)}) must NOT overlap date (left=${longDateDraw.x.toFixed(1)})`
    );
  }
  for (const d of pdfDraws) {
    assert.ok(d.x + d.width <= d.canvasW - 40, `PDF text "${d.text}" must stay inside right margin`);
    assert.ok(d.y <= d.canvasH - 40, `PDF text "${d.text}" must stay inside bottom margin`);
  }

  // P2-06: PPTX short-only keeps 2 slides (cover + 1 grid slide); long entry never overflows column and renders ALL lines including END_SENTINEL
  canvasDraws.length = 0;
  const shortSlides = E.renderPptSlidePngs([shortRec], { title: '短词测试' });
  assert.equal(shortSlides.length, 2, 'Short-only PPTX must keep exact 2-slide layout');

  canvasDraws.length = 0;
  const longSlides = E.renderPptSlidePngs([longRec, shortRec], { title: '长词测试' });
  const pptDraws = [...canvasDraws];
  const pptAllText = pptDraws.map(d => d.text).join('\n');
  assert.ok(pptAllText.includes('START_SENTINEL'), 'PPTX must draw START_SENTINEL');
  assert.ok(pptAllText.includes('END_SENTINEL'), 'PPTX must draw END_SENTINEL (not silently truncated after line 3)');
  assert.ok(longSlides.length >= 3, 'Overflowing PPTX card must emit continuation detail slide');
  // Verify left-column summary card (card 0, x < 960) never spills into right column (x >= 942)
  const summarySlideIdx = pptDraws.find(d => d.text.startsWith('02 /'))?.canvasIdx;
  const leftCardDraws = pptDraws.filter(d => d.canvasIdx === summarySlideIdx && d.x < 940 && d.y > 110);
  for (const d of leftCardDraws) {
    assert.ok(
      d.x + d.width <= 942,
      `PPTX left-column text "${d.text}" (right=${(d.x + d.width).toFixed(1)}) must NOT spill into right column`
    );
  }

  // P2-13: Build-time runtime contract verifier checks every declared symbol and FAILS on missing required implementation
  const contractMod = require(path.join(PROJECT_ROOT, 'scripts/verify-runtime-contract.cjs'));
  assert.equal(typeof contractMod.verifyRuntimeContract, 'function');
  const okRes = contractMod.verifyRuntimeContract(PROJECT_ROOT);
  assert.equal(okRes.missing.length, 0, `Runtime contract must have 0 missing symbols, got: ${JSON.stringify(okRes.missing)}`);
  assert.throws(
    () => contractMod.verifyRuntimeContract(PROJECT_ROOT, { omitSymbolsForTest: ['readPdfExam'] }),
    /readPdfExam/,
    'Runtime contract verifier MUST fail when a required declared function is missing'
  );
});

// ============================================================================
// STAGE 10 — External Lazy Tables Hot Recovery & Atomic Update Consistency
// (P1-40, P1-39)
// ============================================================================

test('Stage 10 [P1-40]: all 4 external data tables reject wrong JSON schema {}, recover hot in same instance, fall back to valid plaintext, and dedup concurrent first reads', async () => {
  const realFiles = {
    'dictionaries/countability-rules.json': fs.readFileSync(path.join(PROJECT_ROOT, 'dictionaries/countability-rules.json'), 'utf8'),
    'dictionaries/roots-core.json': fs.readFileSync(path.join(PROJECT_ROOT, 'dictionaries/roots-core.json'), 'utf8'),
    'transcripts/cet-timings.json': fs.readFileSync(path.join(PROJECT_ROOT, 'transcripts/cet-timings.json'), 'utf8'),
    'transcripts/cet-overrides.json': fs.readFileSync(path.join(PROJECT_ROOT, 'transcripts/cet-overrides.json'), 'utf8'),
  };
  const emptyObjGz = zlib.gzipSync(Buffer.from('{}', 'utf8'));
  const truncatedGz = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x99]);

  // Helper to create fresh VM runtime with controllable virtual plugin files
  const createFsEnv = () => {
    const rt = loadBuiltRuntime();
    const binFiles = new Map();
    const textFiles = new Map();
    let readCalls = 0;
    let delayGate = null;
    const adapter = {
      readBinary: async (p) => {
        readCalls++;
        if (delayGate) await delayGate;
        if (!binFiles.has(p)) throw new Error('ENOENT ' + p);
        const buf = binFiles.get(p);
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      },
      read: async (p) => {
        readCalls++;
        if (delayGate) await delayGate;
        if (!textFiles.has(p)) throw new Error('ENOENT ' + p);
        return textFiles.get(p);
      },
    };
    const plugin = {
      manifest: { id: 'ciyu-study', dir: '.obsidian/plugins/ciyu-study' },
      app: { vault: { configDir: '.obsidian', adapter } },
      settings: { dictionaryPacks: ['common'] },
      cards: [],
    };
    return {
      E: rt.E,
      plugin,
      binFiles,
      textFiles,
      getReads: () => readCalls,
      resetReads: () => { readCalls = 0; },
      setGate: (p) => { delayGate = p; },
      root: '.obsidian/plugins/ciyu-study',
    };
  };

  // Test each of the 3 global lazy loaders: countability-rules, cet-timings, cet-overrides
  const globalCases = [
    {
      name: 'countability-rules',
      rel: 'dictionaries/countability-rules.json',
      load: (E, p) => E.ensureNounCountabilityRulesLoaded(p),
      countKeys: (E) => Object.keys(E.CURATED_NOUN_COUNTABILITY).length,
    },
    {
      name: 'cet-timings',
      rel: 'transcripts/cet-timings.json',
      load: (E, p) => E.ensureCetTimingsLoaded(p),
      countKeys: (E) => Object.keys(E.CET6_SENTENCE_TIMINGS).length,
    },
    {
      name: 'cet-overrides',
      rel: 'transcripts/cet-overrides.json',
      load: (E, p) => E.ensureCetOverridesLoaded(p),
      countKeys: (E) => Object.keys(E.CET6_REFERENCE_FALLBACKS).length,
    },
  ];

  for (const c of globalCases) {
    // (a) Wrong schema gzip('{}') -> MUST return false, NOT mark loaded, then hot-recover when real gz arrives!
    const env = createFsEnv();
    const gzKey = `${env.root}/${c.rel}.gz`;
    const jsonKey = `${env.root}/${c.rel}`;
    env.binFiles.set(gzKey, emptyObjGz);
    const badRes = await c.load(env.E, env.plugin);
    assert.equal(badRes, false, `${c.name}: gzip('{}') wrong schema must return false`);
    assert.equal(c.countKeys(env.E), 0, `${c.name}: must not populate on '{}'`);

    // (b) Truncated gzip -> false
    env.binFiles.set(gzKey, truncatedGz);
    assert.equal(await c.load(env.E, env.plugin), false, `${c.name}: truncated gzip must return false`);

    // (c) Hot recovery in SAME instance + concurrent first-read dedup
    env.binFiles.set(gzKey, zlib.gzipSync(Buffer.from(realFiles[c.rel], 'utf8')));
    env.resetReads();
    let release;
    env.setGate(new Promise(r => { release = r; }));
    const p1 = c.load(env.E, env.plugin);
    const p2 = c.load(env.E, env.plugin);
    release();
    const [ok1, ok2] = await Promise.all([p1, p2]);
    assert.equal(ok1, true, `${c.name}: hot recovery after failure must succeed`);
    assert.equal(ok2, true);
    assert.equal(env.getReads(), 1, `${c.name}: concurrent first reads must dedup to 1 disk read`);
    assert.ok(c.countKeys(env.E) > 0, `${c.name}: real keys must be populated`);
    // Subsequent hit stays cached (0 disk reads)
    env.resetReads();
    assert.equal(await c.load(env.E, env.plugin), true);
    assert.equal(env.getReads(), 0, `${c.name}: steady-state hit must not re-read disk`);

    // (d) Corrupt OR wrong-schema gzip + valid plaintext .json -> must fall back to valid plaintext!
    const envFallback = createFsEnv();
    envFallback.binFiles.set(`${envFallback.root}/${c.rel}.gz`, emptyObjGz);
    envFallback.textFiles.set(`${envFallback.root}/${c.rel}`, realFiles[c.rel]);
    assert.equal(await c.load(envFallback.E, envFallback.plugin), true, `${c.name}: wrong-schema gz must fall back to valid plaintext json`);
    assert.ok(c.countKeys(envFallback.E) > 0);
  }

  // Test 4th table: roots-core on Dictionaries instance
  {
    const env = createFsEnv();
    const dicts = new env.E.Dictionaries(env.plugin);
    const gzKey = `${env.root}/dictionaries/roots-core.json.gz`;
    const jsonKey = `${env.root}/dictionaries/roots-core.json`;

    // Missing both gz & json -> returns null, must NOT permanently stick null promise!
    assert.equal(await dicts.loadRootsCore(), null);
    // Wrong schema gzip('{}') -> returns null
    env.binFiles.set(gzKey, emptyObjGz);
    assert.equal(await dicts.loadRootsCore(), null, 'roots-core: gzip({}) must return null');
    // Truncated gzip + valid plaintext -> succeeds via fallback
    const envFb = createFsEnv();
    const dictsFb = new envFb.E.Dictionaries(envFb.plugin);
    envFb.binFiles.set(`${envFb.root}/dictionaries/roots-core.json.gz`, truncatedGz);
    envFb.textFiles.set(`${envFb.root}/dictionaries/roots-core.json`, realFiles['dictionaries/roots-core.json']);
    const fbLoaded = await dictsFb.loadRootsCore();
    assert.ok(fbLoaded && fbLoaded.roots.length > 50, 'roots-core: truncated gz must fall back to valid plaintext');

    // Hot recovery on SAME Dictionaries instance after missing + wrong-schema failures + concurrent dedup
    env.binFiles.set(gzKey, zlib.gzipSync(Buffer.from(realFiles['dictionaries/roots-core.json'], 'utf8')));
    env.resetReads();
    let release;
    env.setGate(new Promise(r => { release = r; }));
    const r1 = dicts.loadRootsCore();
    const r2 = dicts.loadRootsCore();
    release();
    const [d1, d2] = await Promise.all([r1, r2]);
    assert.ok(d1 && d1.roots.length > 50, 'roots-core: SAME instance must hot-recover once valid gz is restored');
    assert.equal(d1, d2);
    assert.equal(env.getReads(), 1, 'roots-core: concurrent reads must dedup to 1 read');
    env.resetReads();
    const d3 = await dicts.loadRootsCore();
    assert.equal(d3, d1);
    assert.equal(env.getReads(), 0, 'roots-core: steady-state hit must not re-read disk');
  }
});

test('Stage 10 [P1-39]: installLatestUpdate stages & validates all 4 tag-pinned external assets, writes manifest.json last, rolls back cleanly on any mid-write failure, and never touches data.json', async () => {
  const realAssets = {
    'dictionaries/countability-rules.json': fs.readFileSync(path.join(PROJECT_ROOT, 'dictionaries/countability-rules.json'), 'utf8'),
    'dictionaries/roots-core.json': fs.readFileSync(path.join(PROJECT_ROOT, 'dictionaries/roots-core.json'), 'utf8'),
    'transcripts/cet-timings.json': fs.readFileSync(path.join(PROJECT_ROOT, 'transcripts/cet-timings.json'), 'utf8'),
    'transcripts/cet-overrides.json': fs.readFileSync(path.join(PROJECT_ROOT, 'transcripts/cet-overrides.json'), 'utf8'),
  };
  const newManifest = JSON.stringify({ id: 'ciyu-study', version: '2.8.0', minAppVersion: '1.5.0' });
  const newMainJs = '// ciyu v2.8.0\n' + 'x'.repeat(2000);
  const newStyles = '/* ciyu v2.8.0 */ .ciyu-ui { color: inherit; }';
  const newChangelog = '# Changelog\n## v2.8.0\n';

  const makeUpdaterHarness = ({ failAtWritePath = null, corruptAsset = null } = {}) => {
    const requestedUrls = [];
    const writeLog = [];
    const disk = new Map([
      ['.obsidian/plugins/ciyu-study/manifest.json', JSON.stringify({ id: 'ciyu-study', version: '2.7.10' })],
      ['.obsidian/plugins/ciyu-study/main.js', '// old v2.7.10 main.js'],
      ['.obsidian/plugins/ciyu-study/styles.css', '/* old v2.7.10 css */'],
      ['.obsidian/plugins/ciyu-study/data.json', '{"version":1,"cards":[{"id":"keep-me"}]}'],
      // Stale gz file from older release to ensure updater does not leave mixed-version .gz behind!
      ['.obsidian/plugins/ciyu-study/dictionaries/roots-core.json.gz', zlib.gzipSync(Buffer.from('{"stale":true}', 'utf8'))],
    ]);

    const rt = loadBuiltRuntime({
      requestUrl: async (opts) => {
        const url = typeof opts === 'string' ? opts : String(opts?.url || '');
        requestedUrls.push(url);
        if (url.includes('/main/')) {
          return { status: 404, text: 'Must never fetch moving main branch' };
        }
        if (url.endsWith('/manifest.json')) return { status: 200, text: newManifest };
        if (url.endsWith('/main.js')) return { status: 200, text: newMainJs };
        if (url.endsWith('/styles.css')) return { status: 200, text: newStyles };
        if (url.endsWith('/CHANGELOG.md')) return { status: 200, text: newChangelog };
        for (const [rel, body] of Object.entries(realAssets)) {
          if (url.includes('/v2.8.0/') && url.endsWith('/' + rel)) {
            if (corruptAsset === rel) return { status: 200, text: '{}' };
            return { status: 200, text: body };
          }
        }
        return { status: 404, text: 'Not found: ' + url };
      },
    });

    const adapter = {
      exists: async (p) => disk.has(p),
      read: async (p) => {
        const v = disk.get(p);
        if (typeof v !== 'string') throw new Error('ENOENT text ' + p);
        return v;
      },
      readBinary: async (p) => {
        const v = disk.get(p);
        if (!v) throw new Error('ENOENT bin ' + p);
        const buf = Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8');
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      },
      mkdir: async () => {},
      write: async (p, content) => {
        writeLog.push(p);
        if (failAtWritePath && p.endsWith(failAtWritePath)) {
          throw new Error('Injected disk write error at ' + p);
        }
        disk.set(p, String(content));
      },
      writeBinary: async (p, ab) => {
        writeLog.push(p);
        if (failAtWritePath && p.endsWith(failAtWritePath)) {
          throw new Error('Injected binary write error at ' + p);
        }
        disk.set(p, Buffer.from(new Uint8Array(ab)));
      },
      remove: async (p) => {
        disk.delete(p);
      },
    };

    const plugin = {
      manifest: { id: 'ciyu-study', version: '2.7.10', dir: '.obsidian/plugins/ciyu-study' },
      settings: { githubRepo: 'yannie2025/ciyu-study' },
      app: { vault: { configDir: '.obsidian', adapter } },
      lifecycle: new AbortController(),
      refresh() {},
    };
    const ms = new rt.E.ModelSettings(plugin);
    ms.updateState = {
      status: 'available',
      latestVersion: '2.8.0',
      latestTag: 'v2.8.0',
      assets: [],
      message: '',
    };
    return { ms, disk, writeLog, requestedUrls };
  };

  // (1) Happy path: manifest.json written LAST, all 4 assets fetched at tag v2.8.0 (zero /main/), stale gz cleaned/updated, data.json untouched
  {
    const h = makeUpdaterHarness();
    await h.ms.installLatestUpdate();
    assert.equal(h.ms.updateState.status, 'updated');
    assert.equal(h.requestedUrls.some(u => u.includes('/main/')), false, 'Updater must NEVER fetch external assets from moving /main/ branch');
    assert.equal(
      h.writeLog[h.writeLog.length - 1],
      '.obsidian/plugins/ciyu-study/manifest.json',
      'manifest.json MUST be committed LAST after all data assets, styles.css, and main.js'
    );
    assert.equal(JSON.parse(h.disk.get('.obsidian/plugins/ciyu-study/manifest.json')).version, '2.8.0');
    assert.equal(h.disk.get('.obsidian/plugins/ciyu-study/main.js'), newMainJs);
    assert.equal(h.disk.get('.obsidian/plugins/ciyu-study/styles.css'), newStyles);
    assert.equal(h.disk.get('.obsidian/plugins/ciyu-study/data.json'), '{"version":1,"cards":[{"id":"keep-me"}]}');
    for (const rel of Object.keys(realAssets)) {
      const hasJson = typeof h.disk.get(`.obsidian/plugins/ciyu-study/${rel}`) === 'string';
      const hasGz = Buffer.isBuffer(h.disk.get(`.obsidian/plugins/ciyu-study/${rel}.gz`));
      assert.ok(hasJson || hasGz, `Updated plugin must contain valid ${rel}`);
    }
    // Stale roots-core.json.gz with {"stale":true} must NOT remain on disk!
    const rootsGz = h.disk.get('.obsidian/plugins/ciyu-study/dictionaries/roots-core.json.gz');
    if (rootsGz) {
      const decoded = JSON.parse(zlib.gunzipSync(rootsGz).toString('utf8'));
      assert.ok(Array.isArray(decoded.roots) && decoded.roots.length > 50, 'Updated roots-core.json.gz must not remain stale');
    }
  }

  // (2) Corrupt external asset ('{}') -> aborts BEFORE writing a single file, status='error', never false 'updated'
  {
    const h = makeUpdaterHarness({ corruptAsset: 'dictionaries/roots-core.json' });
    await assert.rejects(() => h.ms.installLatestUpdate());
    assert.equal(h.ms.updateState.status, 'error');
    assert.equal(h.writeLog.length, 0, 'Must abort before touching disk when required asset fails validation');
    assert.equal(JSON.parse(h.disk.get('.obsidian/plugins/ciyu-study/manifest.json')).version, '2.7.10');
  }

  // (3) Mid-write failure at EVERY critical write point -> full rollback to complete v2.7.10 old version, data.json untouched!
  for (const failTarget of ['transcripts/cet-timings.json', 'styles.css', 'main.js', 'manifest.json']) {
    const h = makeUpdaterHarness({ failAtWritePath: failTarget });
    await assert.rejects(() => h.ms.installLatestUpdate());
    assert.equal(h.ms.updateState.status, 'error', `Fail at ${failTarget} must set status=error`);
    assert.equal(
      JSON.parse(h.disk.get('.obsidian/plugins/ciyu-study/manifest.json')).version,
      '2.7.10',
      `Fail at ${failTarget} must keep/restore v2.7.10 manifest`
    );
    assert.equal(
      h.disk.get('.obsidian/plugins/ciyu-study/main.js'),
      '// old v2.7.10 main.js',
      `Fail at ${failTarget} must keep/restore old main.js`
    );
    assert.equal(
      h.disk.get('.obsidian/plugins/ciyu-study/styles.css'),
      '/* old v2.7.10 css */',
      `Fail at ${failTarget} must keep/restore old styles.css`
    );
    assert.equal(
      h.disk.get('.obsidian/plugins/ciyu-study/data.json'),
      '{"version":1,"cards":[{"id":"keep-me"}]}',
      `Fail at ${failTarget} must never touch data.json`
    );
  }
});

// ============================================================================
// STAGE 11 — CSS Optimizer Semantic Equivalence (P1-22, P1-23, P1-24, P2-01)
// ============================================================================

test('Stage 11 [P1-22, P1-23, P1-24, P2-01]: CSS optimizer preserves exact cascade winner & specificity across CSS-01..06 and compiled styles.css', () => {
  const { optimizeMinifiedCss } = require(path.join(PROJECT_ROOT, 'scripts/optimize-css.cjs'));
  const { buildSync, transformSync } = require('esbuild');

  // Lightweight CSS specificity & winning declaration evaluator for class-based rules
  const calcSpecificity = (sel) => {
    const cleaned = sel.replace(/:where\([^)]*\)/g, '');
    const expandIs = (s) => {
      const m = s.match(/:is\(([^()]+)\)/);
      if (!m) {
        const ids = (s.match(/#[A-Za-z0-9_-]+/g) || []).length;
        const attrs = (s.match(/\[[^\]]+\]/g) || []).length;
        const classes = (s.match(/\.[A-Za-z0-9_-]+/g) || []).length;
        const pseudos = (s.replace(/::[A-Za-z0-9_-]+/g, '').match(/:[A-Za-z0-9_-]+/g) || []).length;
        return [ids, classes + attrs + pseudos, 0];
      }
      let best = [0, 0, 0];
      for (const branch of m[1].split(',')) {
        const sp = expandIs(s.slice(0, m.index) + branch.trim() + s.slice(m.index + m[0].length));
        if (sp[0] > best[0] || (sp[0] === best[0] && sp[1] > best[1]) || (sp[0] === best[0] && sp[1] === best[1] && sp[2] > best[2])) {
          best = sp;
        }
      }
      return best;
    };
    return expandIs(cleaned);
  };

  const matchesSimpleCompound = (compound, clsSet, attrs = {}, pseudos = new Set()) => {
    // Handle :is(...) inside compound
    const isMatch = compound.match(/:is\(([^()]+)\)/);
    if (isMatch) {
      return isMatch[1].split(',').some(b =>
        matchesSimpleCompound(compound.slice(0, isMatch.index) + b.trim() + compound.slice(isMatch.index + isMatch[0].length), clsSet, attrs, pseudos)
      );
    }
    for (const cm of compound.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
      if (!clsSet.has(cm[1])) return false;
    }
    for (const pm of compound.replace(/::[A-Za-z0-9_-]+/g, '').matchAll(/:([A-Za-z0-9_-]+)/g)) {
      if (!pseudos.has(pm[1])) return false;
    }
    for (const am of compound.matchAll(/\[([A-Za-z0-9_-]+)=([^\]]+)\]/g)) {
      if (String(attrs[am[1]] ?? '') !== am[2].replace(/^["']|["']$/g, '')) return false;
    }
    return true;
  };

  const splitTopCommas = (s) => {
    const out = [];
    let cur = '', dep = 0;
    for (const ch of s) {
      if (ch === '(' || ch === '[') dep++;
      else if (ch === ')' || ch === ']') dep = Math.max(0, dep - 1);
      if (ch === ',' && dep === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };

  // Match selector against a 1-to-3 level ancestor chain [root, ..., target]
  const matchesChain = (sel, chain) => {
    const expanded = [];
    const expandIs = (s) => {
      const m = s.match(/:is\(([^()]+)\)/);
      if (!m) { expanded.push(s.trim()); return; }
      for (const b of splitTopCommas(m[1])) {
        expandIs(s.slice(0, m.index) + b.trim() + s.slice(m.index + m[0].length));
      }
    };
    for (const part of splitTopCommas(sel)) expandIs(part);
    return expanded.some(branch => {
      const segs = branch.split(/\s+/).filter(Boolean);
      if (!segs.length) return false;
      const target = chain[chain.length - 1];
      if (!matchesSimpleCompound(segs[segs.length - 1], target.cls, target.attrs, target.pseudos)) return false;
      let ci = chain.length - 2;
      for (let si = segs.length - 2; si >= 0; si--) {
        let found = false;
        while (ci >= 0) {
          if (matchesSimpleCompound(segs[si], chain[ci].cls, chain[ci].attrs, chain[ci].pseudos)) {
            found = true;
            ci--;
            break;
          }
          ci--;
        }
        if (!found) return false;
      }
      return true;
    });
  };

  const evalWinner = (cssText, chain, targetProp, activeMedia = new Set()) => {
    // Parse top-level and 1-level @media rules in order
    const flatRules = [];
    const walk = (src) => {
      let i = 0, start = 0, depth = 0;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            const raw = src.slice(start, i + 1).trim();
            start = i + 1;
            const brace = raw.indexOf('{');
            const head = raw.slice(0, brace).trim();
            const body = raw.slice(brace + 1, -1).trim();
            if (head.startsWith('@media')) {
              if (activeMedia.has(head.replace(/\s+/g, ''))) walk(body);
            } else if (!head.startsWith('@')) {
              flatRules.push({ sel: head, body });
            }
          }
        }
        i++;
      }
    };
    walk(cssText);

    let best = null;
    flatRules.forEach((rule, order) => {
      const decls = rule.body.split(';').map(s => s.trim()).filter(Boolean);
      let propVal = null;
      for (const d of decls) {
        const idx = d.indexOf(':');
        if (idx <= 0) continue;
        const p = d.slice(0, idx).trim().toLowerCase();
        if (p === targetProp) propVal = d.slice(idx + 1).trim();
      }
      if (propVal === null) return;
      for (const branch of splitTopCommas(rule.sel)) {
        const b = branch.trim();
        if (!matchesChain(b, chain)) continue;
        const sp = calcSpecificity(b);
        const better = !best
          || sp[0] > best.sp[0]
          || (sp[0] === best.sp[0] && sp[1] > best.sp[1])
          || (sp[0] === best.sp[0] && sp[1] === best.sp[1] && sp[2] > best.sp[2])
          || (sp[0] === best.sp[0] && sp[1] === best.sp[1] && sp[2] === best.sp[2] && order >= best.order);
        if (better) best = { val: propVal, sp, order, sel: b };
      }
    });
    return best;
  };

  // CSS-01 (P1-22): cross-block move must NOT beat intervening .ciyu-b on <div class="ciyu-a ciyu-b">
  {
    const input = '.ciyu-ui .ciyu-a{color:red}.ciyu-ui .ciyu-b{color:blue}.ciyu-ui .ciyu-a{display:flex}';
    const output = optimizeMinifiedCss(input);
    const chain = [{ cls: new Set(['ciyu-ui']) }, { cls: new Set(['ciyu-a', 'ciyu-b']) }];
    assert.equal(evalWinner(input, chain, 'color')?.val, 'blue');
    assert.equal(evalWinner(output, chain, 'color')?.val, 'blue', `CSS-01 color must remain blue, got output: ${output}`);
  }

  // CSS-02 (P1-23 forward): forward same-body merge must NOT beat intervening .ciyu-b
  {
    const input = '.ciyu-ui .ciyu-a{color:maroon}.ciyu-ui .ciyu-b{color:blue}.ciyu-ui .ciyu-c{color:maroon}';
    const output = optimizeMinifiedCss(input);
    const chain = [{ cls: new Set(['ciyu-ui']) }, { cls: new Set(['ciyu-a', 'ciyu-b']) }];
    assert.equal(evalWinner(input, chain, 'color')?.val, 'blue');
    assert.equal(evalWinner(output, chain, 'color')?.val, 'blue', `CSS-02 color must remain blue, got output: ${output}`);
  }

  // CSS-03 (P1-23 backward): backward same-body merge must NOT lose to intervening .ciyu-ab on <div class="ciyu-ab ciyu-c">
  {
    const input = '.ciyu-ui .ciyu-a{color:maroon}.ciyu-ui .ciyu-ab{color:blue}.ciyu-ui .ciyu-c{color:maroon}';
    const output = optimizeMinifiedCss(input);
    const chain = [{ cls: new Set(['ciyu-ui']) }, { cls: new Set(['ciyu-ab', 'ciyu-c']) }];
    assert.equal(evalWinner(input, chain, 'color')?.val, 'maroon');
    assert.equal(evalWinner(output, chain, 'color')?.val, 'maroon', `CSS-03 color must remain maroon, got output: ${output}`);
  }

  // CSS-04 (P1-24): non-adjacent @media must NOT be hoisted to tail over later unconditional rule
  {
    const input = '@media(hover:none),(pointer:coarse){.ciyu-ui .ciyu-a{height:32px}}.ciyu-ui .ciyu-a{height:28px}';
    const output = optimizeMinifiedCss(input);
    const chain = [{ cls: new Set(['ciyu-ui']) }, { cls: new Set(['ciyu-a']) }];
    const touchMedia = new Set(['@media(hover:none),(pointer:coarse)']);
    assert.equal(evalWinner(input, chain, 'height', touchMedia)?.val, '28px');
    assert.equal(evalWinner(output, chain, 'height', touchMedia)?.val, '28px', `CSS-04 touch height must remain 28px, got output: ${output}`);
    assert.equal(evalWinner(output, chain, 'height', new Set())?.val, '28px');
  }

  // CSS-05 (equivalence control): equal-specificity :is() factorization stays intact & preserves (0,4,0)
  {
    const input = '.ciyu-ui.ciyu-long-selector.ciyu-red:hover,.ciyu-ui.ciyu-long-selector.ciyu-blue:hover{color:red}';
    const output = optimizeMinifiedCss(input);
    assert.equal(output, '.ciyu-ui.ciyu-long-selector:is(.ciyu-red,.ciyu-blue):hover{color:red}');
    const chain = [{ cls: new Set(['ciyu-ui', 'ciyu-long-selector', 'ciyu-red']), pseudos: new Set(['hover']) }];
    assert.deepEqual(evalWinner(input, chain, 'color')?.sp, [0, 4, 0]);
    assert.deepEqual(evalWinner(output, chain, 'color')?.sp, [0, 4, 0]);
  }

  // CSS-06 (P2-01): root class doubling must NOT elevate specificity of .ciyu-ui.ciyu-selection-button
  {
    const input = '.ciyu-ui.ciyu-selection-button{animation:x 1s}.ciyu-ui.ciyu-ui.ciyu-selection-button{display:flex}';
    const output = optimizeMinifiedCss(input);
    const userOverride = '.ciyu-ui.ciyu-selection-button{animation:none}';
    const chain = [{ cls: new Set(['ciyu-ui', 'ciyu-selection-button']) }];
    assert.equal(evalWinner(input + userOverride, chain, 'animation')?.val, 'none');
    assert.equal(
      evalWinner(output + userOverride, chain, 'animation')?.val,
      'none',
      `CSS-06 user override must still win after optimization, got output: ${output}`
    );
  }

  // Real project styles.css verification (comparing raw esbuild CSS vs optimized dist/ciyu-study/styles.css)
  const bundle = buildSync({
    absWorkingDir: PROJECT_ROOT,
    entryPoints: ['src/ciyu-ui/index.ts'],
    outfile: 'ciyu-ui.js',
    write: false,
    bundle: true,
    minify: true,
    charset: 'utf8',
    legalComments: 'none',
    format: 'iife',
    globalName: 'CiyuUI',
    target: ['chrome116', 'safari16.4'],
  }).outputFiles;
  const rawBundledCss = bundle.find(f => path.extname(f.path) === '.css').text
    + '\n' + fs.readFileSync(path.join(PROJECT_ROOT, 'styles.css'), 'utf8');
  const rawMinCss = transformSync(rawBundledCss, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none', target: ['chrome116', 'safari16.4'] }).code;
  const pureOptCss = optimizeMinifiedCss(rawMinCss);
  const builtOptCss = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');

  for (const [label, candidateCss] of [['pure-optimizer', pureOptCss], ['built-styles.css', builtOptCss]]) {
    // Real P1-22: sentence headword letter-spacing matches raw CSS
    const headChain = [
      { cls: new Set(['ciyu-ui']) },
      { cls: new Set(['ciyu-result-reading', 'ciyu-result-reading--apple-paper']) },
      { cls: new Set(['ciyu-headword', 'ciyu-headword--sentence']) },
    ];
    assert.equal(
      evalWinner(candidateCss, headChain, 'letter-spacing')?.val,
      evalWinner(rawMinCss, headChain, 'letter-spacing')?.val,
      `Real P1-22 (${label}): sentence headword letter-spacing must match unoptimized CSS`
    );

    // Real P1-23: review sprint pill color & background match raw CSS
    const pillChain = [
      { cls: new Set(['ciyu-ui']) },
      { cls: new Set(['ciyu-review-pill', 'ciyu-sprint-pill']) },
    ];
    assert.equal(
      evalWinner(candidateCss, pillChain, 'color')?.val,
      evalWinner(rawMinCss, pillChain, 'color')?.val,
      `Real P1-23 (${label}): review sprint pill color must match unoptimized CSS`
    );
    assert.equal(
      evalWinner(candidateCss, pillChain, 'background')?.val,
      evalWinner(rawMinCss, pillChain, 'background')?.val,
      `Real P1-23 (${label}): review sprint pill background must match unoptimized CSS`
    );

    // Real P1-24: touch lock button height/padding match raw CSS in BOTH touch & desktop media
    const lockChain = [
      { cls: new Set(['ciyu-ui']) },
      { cls: new Set(['ciyu-study-lock-btn']) },
    ];
    for (const [mLabel, activeMedia] of [['desktop', new Set()], ['touch', new Set(['@media(hover:none),(pointer:coarse)'])]]) {
      for (const prop of ['height', 'min-height', 'padding']) {
        assert.equal(
          evalWinner(candidateCss, lockChain, prop, activeMedia)?.val,
          evalWinner(rawMinCss, lockChain, prop, activeMedia)?.val,
          `Real P1-24 (${label}, ${mLabel}): .ciyu-study-lock-btn ${prop} must match raw CSS`
        );
      }
    }

    // Real P2-01: selection button animation must remain overridable by original (0,2,0) selector
    const selBtnChain = [{ cls: new Set(['ciyu-ui', 'ciyu-selection-button']) }];
    const selOverride = '.ciyu-ui.ciyu-selection-button{animation:none}';
    assert.equal(
      evalWinner(candidateCss + selOverride, selBtnChain, 'animation')?.val,
      evalWinner(rawMinCss + selOverride, selBtnChain, 'animation')?.val,
      `Real P2-01 (${label}): .ciyu-ui.ciyu-selection-button animation must remain overridable at original specificity`
    );
  }
});

test('Stage 14 [P2-07, P2-08, P2-09, P2-10, P2-11]: O(N) bit-exact flow review queue, concurrent index dedup & pack-switch guard, batched doc import, cached streaming vocab lookup, and zero-decode sentence-timed audio guard', async () => {
  const vm = require('node:vm');
  const projectRoot = path.resolve(__dirname, '..');
  const files = [
    'src/core.js',
    'src/dictionaries.js',
    'src/lookup-session.js',
    'src/doc-exchange.js',
    'src/cet6-audio.js',
  ];
  const decodeCounter = { count: 0 };
  let decodeDeferred = null;
  const src = files.map(f => fs.readFileSync(path.join(projectRoot, f), 'utf8')).join('\n')
    + '\nmodule.exports = { shapeFlowReviewQueue, cardMemoryMetrics, Dictionaries, LookupSession, importStudyDocument, Cet6StudyController, entryFields, duplicateKey, dictionaryKey };';
  const mod = { exports: {} };
  const fakeObsidian = {
    Platform: { isMacOS: true, isDesktop: true, isDesktopApp: true, isMobile: false },
    Notice: class {},
    TFile: class { constructor(p) { this.path = p; } },
    normalizePath: p => p,
    requestUrl: async () => ({ status: 200, text: '', json: {}, arrayBuffer: new Uint8Array(8192).buffer }),
  };
  vm.runInNewContext(src, {
    module: mod,
    exports: mod.exports,
    require: id => (id === 'obsidian' ? fakeObsidian : require(id)),
    Cet6StudyController: class {},
    examBytes: b => (b instanceof Uint8Array ? b : new Uint8Array(b)),
    alignGroupSentencesWithPcm: () => true,
    console,
    URL,
    Buffer,
    TextEncoder,
    TextDecoder,
    performance,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    structuredClone,
    AbortController,
    Uint8Array,
    Float32Array,
    AudioContext: class {
      async decodeAudioData() {
        decodeCounter.count++;
        if (decodeDeferred) await decodeDeferred.promise;
        return { sampleRate: 16000, duration: 1500, getChannelData: () => new Float32Array(16000) };
      }
      async close() {}
    },
    CiyuUI: { formatPhonetic: s => s },
  });
  const rt = mod.exports;

  // ---------- P2-07: Bit-for-bit exact equivalence with naive O(N^2) reference on diverse + degenerate inputs ----------
  {
    const referenceShape = (dueCards, now) => {
      if (!Array.isArray(dueCards) || dueCards.length <= 2) return Array.isArray(dueCards) ? [...dueCards] : [];
      const scored = dueCards.map((card, idx) => {
        const m = rt.cardMemoryMetrics(card, now);
        return {
          card,
          idx,
          r: m.retrievability === null ? 0.62 : m.retrievability,
          src: String(card?.source || '').toLowerCase(),
          stem: String(card?.term || '').toLowerCase().replace(/[^a-z]/gu, '').slice(0, 4),
        };
      });
      let wIdx = 0, bestW = -Infinity;
      for (let i = 0; i < scored.length; i++) {
        const r = scored[i].r;
        const s = r <= 0.96 ? r : 0.96 - (r - 0.96);
        if (s > bestW) { bestW = s; wIdx = i; }
      }
      const [warmup] = scored.splice(wIdx, 1);
      let closer = null;
      if (scored.length >= 3) {
        let cIdx = 0, bestC = -Infinity;
        for (let i = 0; i < scored.length; i++) {
          if (scored[i].r > bestC) { bestC = scored[i].r; cIdx = i; }
        }
        [closer] = scored.splice(cIdx, 1);
      }
      const middle = [];
      let prev = warmup;
      while (scored.length > 0) {
        let pickIdx = 0, bestP = Infinity;
        for (let i = 0; i < scored.length; i++) {
          const cand = scored[i];
          let p = 0;
          if (prev.src && cand.src && prev.src === cand.src) p += 2;
          if (prev.stem.length >= 4 && cand.stem === prev.stem) p += 3;
          p += i * 0.001;
          if (p < bestP) { bestP = p; pickIdx = i; }
        }
        const [picked] = scored.splice(pickIdx, 1);
        middle.push(picked);
        prev = picked;
      }
      const ordered = [warmup, ...middle];
      if (closer) ordered.push(closer);
      return ordered.map(x => x.card);
    };

    const now = 1797400000000;
    const stems = ['resp', 'cons', 'tran', 'pres', 'comp', 'prod'];
    const diverse = Array.from({ length: 120 }, (_, i) => ({
      id: `d-${i}`,
      term: `${stems[i % stems.length]}word${i}`,
      source: `Notes/U${i % 5}.md`,
      due: now - (120 - i) * 1000,
      fsrs: { stability: 1 + (i % 12), difficulty: 5, reps: 2, lapses: i % 2, lastReview: now - 86400000 * ((i % 7) + 1) },
    }));
    const degenerate = Array.from({ length: 80 }, (_, i) => ({
      id: `g-${i}`,
      term: `sameprefix${i}`,
      source: 'Notes/Single.md',
      due: now - i * 1000,
      fsrs: { stability: 2 + (i % 4), difficulty: 5, reps: 1, lapses: 0, lastReview: now - 86400000 },
    }));
    for (const [label, set] of [['diverse-120', diverse], ['degenerate-80', degenerate], ['small-3', diverse.slice(0, 3)]]) {
      const got = Array.from(rt.shapeFlowReviewQueue(set, now), c => c.id);
      const exp = referenceShape(set, now).map(c => c.id);
      assert.deepEqual(got, exp, `P2-07 (${label}): optimized queue MUST be bit-for-bit identical to reference`);
    }
  }

  // ---------- P2-08: Concurrent index dedup, pack-switch generation guard, and failure hot-recovery ----------
  {
    let loadCalls = 0;
    let shouldFail = true;
    const plugin = { settings: { dictionaryPacks: ['common'] }, app: { vault: { adapter: {} } }, manifest: { dir: '/fake' } };
    const dict = new rt.Dictionaries(plugin);
    dict.loadLocalOnly = async (id) => {
      loadCalls++;
      await new Promise(r => setTimeout(r, 8));
      if (shouldFail) throw new Error('disk busy');
      return id === 'common'
        ? { ocean: ['/ˈəʊʃən/', 'n. 海洋'], resilient: ['/rɪˈzɪliənt/', 'adj. 有韧性的'] }
        : { glacier: ['/ˈɡleɪʃər/', 'n. 冰川'] };
    };
    // 1. Failure clears in-flight promise so retry succeeds
    await dict.ensureSuggestIndex(); // loadLocalOnly catches internally and builds empty index, test zhIndex rejection too:
    dict._invalidateSearchIndexes();
    loadCalls = 0;
    let zhRejectOnce = true;
    const origLoad = dict.loadLocalOnly;
    dict.loadLocalOnly = async (id) => {
      loadCalls++;
      await new Promise(r => setTimeout(r, 10));
      if (zhRejectOnce) { zhRejectOnce = false; throw new Error('transient read error'); }
      return id === 'common'
        ? { ocean: ['/ˈəʊʃən/', 'n. 海洋'] }
        : { glacier: ['/ˈɡleɪʃər/', 'n. 冰川'] };
    };
    await assert.rejects(() => dict.ensureZhReverseIndex(), /transient read error/);
    // Retry immediately after failure must succeed (no stuck rejected promise)
    loadCalls = 0;
    const [z1, z2, z3] = await Promise.all([
      dict.ensureZhReverseIndex(),
      dict.ensureZhReverseIndex(),
      dict.ensureZhReverseIndex(),
    ]);
    assert.equal(z1, z2);
    assert.equal(z2, z3);
    // 3 concurrent calls must share ONE pack load pass (orderedIds has all WORD_PACKS)
    const packsPerPass = loadCalls;
    loadCalls = 0;
    dict._invalidateSearchIndexes();
    await dict.ensureZhReverseIndex();
    assert.equal(packsPerPass, loadCalls, 'P2-08: 3 concurrent cold ensureZhReverseIndex calls must perform exactly 1 build pass');

    // 2. Suggest index 3 concurrent cold calls -> 1 loadLocalOnly call
    shouldFail = false;
    dict.loadLocalOnly = origLoad;
    dict._invalidateSearchIndexes();
    loadCalls = 0;
    const [s1, s2, s3] = await Promise.all([
      dict.ensureSuggestIndex(),
      dict.ensureSuggestIndex(),
      dict.ensureSuggestIndex(),
    ]);
    assert.equal(s1, s2);
    assert.equal(s2, s3);
    assert.equal(loadCalls, 1, 'P2-08: 3 concurrent cold ensureSuggestIndex calls must call loadLocalOnly once');

    // 3. Mid-flight pack switch: stale generation MUST NOT overwrite newer pack index
    dict._invalidateSearchIndexes();
    let releaseOld;
    dict.loadLocalOnly = async (id) => {
      if (id === 'common') {
        await new Promise(r => { releaseOld = r; });
        return { oldword: ['/o/', 'n. 旧词'] };
      }
      return { newword: ['/n/', 'n. 新词'] };
    };
    plugin.settings.dictionaryPacks = ['common'];
    const staleP = dict.ensureSuggestIndex();
    plugin.settings.dictionaryPacks = ['cet6'];
    const freshIdx = await dict.ensureSuggestIndex();
    assert.ok(freshIdx.byWord.has('newword'));
    releaseOld();
    await staleP;
    assert.equal(dict._suggestIndex.cacheKey, 'cet6', 'P2-08: stale older-generation build must NOT overwrite newer pack index');
  }

  // ---------- P2-09: Batched document import commits by chunk, keeps homographs & idempotency ----------
  {
    const toAlpha = (n) => {
      let s = ''; let x = n;
      for (let k = 0; k < 4; k++) { s = String.fromCharCode(97 + (x % 26)) + s; x = Math.floor(x / 26); }
      return `batch${s}`;
    };
    const lines = [];
    for (let i = 0; i < 248; i++) lines.push(`${toAlpha(i)} - n. 释义${i}`);
    lines.push('bank - n. 银行');
    lines.push('bank - n. 河岸');
    const bytes = new TextEncoder().encode(lines.join('\n'));
    let commitCount = 0;
    const plugin = {
      cards: [],
      dictionaries: {},
      async addCardsBatch(items) {
        commitCount++;
        const seen = new Set(this.cards.map(c => rt.duplicateKey(c)));
        let added = 0, skipped = 0;
        const now = Date.now();
        for (const [idx, it] of items.entries()) {
          const e = rt.entryFields(it.entry || it);
          const k = rt.duplicateKey(e);
          if (seen.has(k)) { skipped++; continue; }
          seen.add(k);
          this.cards.push({ ...e, id: `b-${commitCount}-${idx}`, source: it.source || '', created: now + idx, updated: now + idx, due: now, step: -1, reviews: [] });
          added++;
        }
        return { added, skipped };
      },
    };
    const r1 = await rt.importStudyDocument(plugin, { scope: 'vocabulary', fileName: 'list.txt', bytes });
    assert.equal(r1.imported, 250);
    assert.equal(r1.skipped, 0);
    assert.equal(commitCount, 2, 'P2-09: 250 items must commit in 2 batches (200 + 50), not 250 commits');
    assert.equal(plugin.cards.filter(c => c.term === 'bank').length, 2, 'P2-09: homographs bank(银行/河岸) preserved');

    // Re-importing same file skips all 250 with 0 extra commits
    const r2 = await rt.importStudyDocument(plugin, { scope: 'vocabulary', fileName: 'list.txt', bytes });
    assert.equal(r2.imported, 0);
    assert.equal(r2.skipped, 250);
    assert.equal(commitCount, 2, 'P2-09: duplicate re-import triggers 0 new batch commits');
  }

  // ---------- P2-10: Streaming props() reuses cached vocab Map & immediately invalidates on mutation ----------
  {
    const cards = [
      { id: 'c1', term: 'ocean', translation: 'n. 海洋', updated: 100, fsrs: { stability: 5 } },
      { id: 'c2', term: 'wave', translation: 'n. 波浪', updated: 100, fsrs: { stability: 5 } },
    ];
    const plugin = {
      cards,
      _cardsVersion: 1,
      settings: { pretestBlurVocabGloss: true, wordWiseLevel: 'off' },
      recentQueries: [],
      findArchivedWord: () => null,
      targetFor: () => null,
      cet6Controller: null,
    };
    const sess = new rt.LookupSession(plugin);
    sess.status = 'success';
    sess.query = 'ocean';
    sess.entry = rt.entryFields({ term: 'ocean', translation: 'n. 海洋', derivatives: ['wave - 波浪'] });

    sess.props();
    const map1 = plugin._vocabLookupCache.byNorm;
    // Streaming chunk updates: vocab unchanged -> MUST reuse exact same Map instance
    sess.entry.translation = 'n. 海洋；大海';
    sess.props();
    assert.equal(plugin._vocabLookupCache.byNorm, map1, 'P2-10: unchanged vocab across streaming frames must reuse cached Map');

    // After edit/import/undo (_cardsVersion bumps) -> MUST immediately rebuild & see new card
    cards.push({ id: 'c3', term: 'tide', translation: 'n. 潮汐', updated: 200, fsrs: { stability: 3 } });
    plugin._cardsVersion++;
    sess.entry = rt.entryFields({ term: 'tide', translation: 'n. 潮汐' });
    const pAfter = sess.props();
    assert.notEqual(plugin._vocabLookupCache.byNorm, map1, 'P2-10: mutating vocab must invalidate cached Map immediately');
    assert.equal(pAfter.result.pretestBlurGloss, true, 'P2-10: newly added unmastered card immediately reflected in props()');
  }

  // ---------- P2-11: Sentence-timed paper skips decodeAudioData; paper switch aborts stale write-back ----------
  {
    decodeCounter.count = 0;
    const ctrl = Object.assign(new rt.Cet6StudyController(), {
      audioAlignmentState: new Map(),
      activePaperId: 'p-aligned',
      followHighlight: false,
      audioCurrentTime: 0,
      plugin: { app: { vault: { getAbstractFileByPath: () => null } }, settings: {} },
      audioPathFor: () => 'audio/p.mp3',
      notify: () => {},
      syncActiveSegmentToTime: () => false,
    });
    const alignedDoc = {
      audioUrl: 'https://example.invalid/aligned.mp3',
      listening: {
        timestampLevel: 'sentence',
        groups: [{ id: 'g1', timestampLevel: 'sentence', startSec: 0, endSec: 60, segments: [{ id: 's1', startSec: 0, endSec: 60, sentences: [] }] }],
      },
    };
    await ctrl.alignPaperAudioWaveform({ id: 'p-aligned' }, alignedDoc);
    assert.equal(ctrl.audioAlignmentState.get('p-aligned'), 'aligned');
    assert.equal(decodeCounter.count, 0, 'P2-11: sentence-timed paper MUST NOT call decodeAudioData');

    // Unaligned paper decode aborted cleanly if activePaperId switches mid-decode
    let resolveDecode;
    decodeDeferred = { promise: new Promise(r => { resolveDecode = r; }) };
    ctrl.activePaperId = 'p-old';
    const oldDoc = {
      audioUrl: 'https://example.invalid/old.mp3',
      listening: {
        timestampLevel: 'none',
        groups: [{ id: 'g1', startSec: 0, endSec: 60, segments: [{ id: 's1', startSec: 0, endSec: 60, sentences: [] }] }],
      },
    };
    const oldTask = ctrl.alignPaperAudioWaveform({ id: 'p-old' }, oldDoc);
    await new Promise(r => setTimeout(r, 15));
    // Switch to another paper before decode resolves
    ctrl.activePaperId = 'p-new';
    resolveDecode();
    await oldTask;
    assert.notEqual(ctrl.audioAlignmentState.get('p-old'), 'aligned', 'P2-11: switching away mid-decode must NOT write stale aligned state');
    assert.equal(ctrl._activeDecodePaperId, null, 'P2-11: decode slot released in finally');
    decodeDeferred = null;
  }
});

test('RED-004: closing during vault sync invalidates the late render even if the same view reopens', async () => {
  const { E, ctx } = loadBuiltRuntime();
  let resume, renders = 0, disposed = 0;
  ctx.CiyuUI.disposeGlassPreferences = () => { disposed++; };
  const element = () => ({ addClass() {}, createDiv: element, remove() {} });
  const ctrl = { syncVaultFiles: () => new Promise(r => { resume = r; }), notify() {} };
  const view = new E.CiyuCet6WorkspaceView({}, { cet6Controller: ctrl });
  view.contentEl = element();
  view.render = () => { renders++; };
  for (let i = 0; i < 100; i++) {
    const pending = view.onOpen();
    await view.onClose();
    const old = resume;
    const next = view.onOpen();
    old();
    await pending;
    assert.equal(renders, i);
    resume();
    await next;
    await view.onClose();
    assert.equal(view.shell, null);
  }
  assert.equal(renders, 100);
  assert.equal(disposed, 200);
});

test('RED-005: five immediate serif toggles keep last intent visible and roll back to committed state', async () => {
  const { E } = loadBuiltRuntime();
  for (const failures of [[], [1], [5], [4, 5], [1, 2, 3, 4, 5]]) {
    const m = makeMemoryPlugin(E, E.initialData({ settings: { englishSerif: false } }));
    const p = m.plugin;
    p.lifecycle = new AbortController();
    p.pending = Promise.resolve();
    p.data = m.getDisk();
    p._lastBaseData = m.getDisk();
    p._lastLoadedDiskSig = E.computeDataQuickSig(p.data);
    const external = m.getDisk();
    external.settings.glassOpacity = 23;
    m.setDisk(external);
    const model = new E.ModelSettings(p);
    const log = [];
    p.refresh = () => log.push(E.appearance(p.settings, p).englishSerif);
    let index = 0;
    p.saveData = async data => {
      await new Promise(r => setImmediate(r));
      if (failures.includes(++index)) throw Error('write failed');
      m.setDisk(data);
    };
    const pending = [true, false, true, false, true].map(v => model.setEnglishSerif(v));
    assert.deepEqual(log, [true, false, true, false, true]);
    assert.equal(p.data.settings.englishSerif, false);
    const results = await Promise.allSettled(pending);
    assert.equal(results.filter(r => r.status === 'rejected').length, failures.length);
    assert.ok(log.slice(5, -1).every(Boolean));
    assert.equal(p.settings.englishSerif, m.getDisk().settings.englishSerif);
    assert.equal(log.at(-1), p.settings.englishSerif);
    if (failures.length < 5) assert.equal(m.getDisk().settings.glassOpacity, 23);
    if (failures.length === 2) assert.equal(p.settings.englishSerif, true);
  }
});


test('CROSS-001: absent collections, invalid or duplicate IDs cannot be mistaken for explicit deletion', async () => {
  const { E } = loadBuiltRuntime();
  const base = E.initialData({ cards: [{id:'c',term:'one',translation:'一'}], mistakes:[{id:'m'}] });
  const m = makeMemoryPlugin(E, base);
  await m.plugin.onload();
  for (const data of [{}, {version:1,settings:{}}, {...base,cards:[{term:'bad'}]},
      {...base, mistakes: [null]}, {...base,cards: [...base.cards,...base.cards]}]) {
    m.setDisk(data);
    await assert.rejects(m.plugin.commit(d => { d.settings.dailyGoal = 5; }), /不完整|异常/);
    assert.equal(m.plugin.cards.length, 1);
    assert.equal(m.getSaveCalls(), 0);
  }
  m.setDisk({...base, cards:[]});
  await m.plugin.commit(d => { d.settings.dailyGoal = 4; });
  assert.equal(m.getDisk().cards.length,0);
  assert.equal(m.getDisk().mistakes.length,1);
  const old = makeMemoryPlugin(E,{cards:base.cards});
  await old.plugin.onload();
  await old.plugin.commit(d=>{d.settings.dailyGoal=6;});
  assert.equal(old.getDisk().cards.length,1);
  assert.equal(old.getDisk().mistakes.length,0);
});

test('CROSS-003: rebase late peer additions once, fail closed on continuous drift', async () => {
  const { E } = loadBuiltRuntime();
  const m = makeMemoryPlugin(E,E.initialData({}));
  await m.plugin.onload();
  let reads=0;
  m.plugin.loadData = async () => {
    const version=m.getDisk();
    if (++reads===1) m.setDisk({...version,cards:[{id:'peer',term:'peer',translation:'远端'}]});
    return version;
  };
  await m.plugin.commit(d=>d.cards.push({id:'here',term:'local',translation:'本地'}));
  assert.deepEqual(m.getDisk().cards.map(x=>x.id).sort(),['here','peer']);
  const sig=m.plugin._lastWrittenDiskSig;
  m.plugin.loadData = async () => ({...m.getDisk(),epoch:++reads});
  await assert.rejects(m.plugin.commit(d=>{d.settings.dailyGoal=88;}),/连续更新/);
  assert.equal(m.plugin._lastWrittenDiskSig,sig);
  assert.equal(m.getSaveCalls(),1);
});

test('CROSS-002: edit an unrelated field without reverting peer content, reject overlapping edits', async () => {
  const { E }=loadBuiltRuntime();
  const original={id:'a',term:'apple',translation:'苹果',context:'old'};
  const m=makeMemoryPlugin(E,E.initialData({cards:[original]}));
  await m.plugin.onload();
  await m.plugin.editCard('a',{context:'peer'});
  await m.plugin.editCard('a',{...original,translation:'新释义'},undefined,original);
  assert.equal(m.plugin.cards[0].context,'peer');
  await assert.rejects(m.plugin.editCard('a',{context:'mine'},undefined,original),/相同字段/);
  const next=m.getDisk();
  next.cards[0].translation='another';
  m.setDisk(next);
  await assert.rejects(m.plugin.editCard('a',{translation:'edit'},undefined,m.plugin.cards[0]),/相同字段/);
  assert.equal(m.getDisk().cards[0].translation,'another');
});

test('CROSS-003: two instances sharing one Vault serialize writes without dropping either addition', async () => {
  const { E }=loadBuiltRuntime();
  const a=makeMemoryPlugin(E,E.initialData({}));
  const b=makeMemoryPlugin(E,a.getDisk());
  b.plugin.app.vault=a.plugin.app.vault;
  b.plugin.loadData=a.plugin.loadData;
  b.plugin.saveData=a.plugin.saveData;
  await Promise.all([a.plugin.onload(),b.plugin.onload()]);
  await Promise.all([a.plugin.addCard({term:'one',translation:'一'},''),
    b.plugin.addCard({term:'two',translation:'二'},'')]);
  assert.deepEqual(a.getDisk().cards.map(c=>c.term).sort(),['one','two']);
});

test('OPT-A1: after-write replacement, invalid data or unreadable result never advances the baseline or retries blindly', async () => {
  for (const mode of ['replace','invalid','offline']) {
    const { E } = loadBuiltRuntime();
    const m = makeMemoryPlugin(E,E.initialData({cards:[{id:'a',term:'old',translation:'旧'}]}));
    await m.plugin.onload();
    const old = m.plugin._lastWrittenDiskSig;
    const save = m.plugin.saveData;
    m.plugin.saveData = async value => {
      await save(value);
      if (mode === 'replace') m.setDisk({...m.getDisk(),cards:[{id:'b',term:'peer',translation:'远端'}]});
      if (mode === 'invalid') m.setDisk({});
      if (mode === 'offline') m.setLoadError(Error('offline'));
    };
    await assert.rejects(m.plugin.commit(d=>{d.cards[0].term='mine';}),/未能确认/);
    assert.equal(m.getSaveCalls(),1);
    assert.equal(m.plugin._lastWrittenDiskSig,old);
    assert.equal(m.plugin.cards[0].term,'old');
    if (mode==='replace') assert.equal(m.getDisk().cards[0].term,'peer');
    if (mode==='invalid') assert.deepEqual(m.getDisk(),{});
    m.setLoadError(null);
    m.plugin.saveData=save;
    if (mode!=='invalid') {
      await m.plugin.onExternalSettingsChange();
      assert.equal(m.plugin.cards[0].term,mode==='replace'?'peer':'mine');
      assert.equal(m.getSaveCalls(),1);
    }
  }
});

test('OPT-A2: different Vault wrappers with the same adapter keep both inserts and a rejected lock callback never repeats a write', async () => {
  const { E,ctx }=loadBuiltRuntime();
  const a=makeMemoryPlugin(E,E.initialData({}));
  const b=makeMemoryPlugin(E,a.getDisk());
  b.plugin.app.vault.adapter=a.plugin.app.vault.adapter;
  b.plugin.loadData=a.plugin.loadData;
  b.plugin.saveData=a.plugin.saveData;
  await Promise.all([a.plugin.onload(),b.plugin.onload()]);
  ctx.navigator.locks={request:async()=>{throw Error('disabled')}};
  await Promise.all([a.plugin.addCard({term:'one',translation:'一'},''),
    b.plugin.addCard({term:'two',translation:'二'},'')]);
  assert.deepEqual(a.getDisk().cards.map(c=>c.term).sort(),['one','two']);
  let locks=0;
  ctx.navigator.locks={request:async(name,fn)=>{locks++;return fn()}};
  a.setSaveError(Error('write rejected'));
  await assert.rejects(a.plugin.commit(d=>{d.settings.dailyGoal=123;}),/write rejected/);
  assert.equal(locks,1);
  assert.equal(a.getSaveCalls(),3);
  a.setSaveError(null);
  await a.plugin.commit(d=>{d.settings.dailyGoal=124;});
  assert.equal(a.getDisk().settings.dailyGoal,124);
});

test('OPT-A3: external change does not replace a pending debounced edit or write on its own',async()=>{
  const {E}=loadBuiltRuntime();
  const m=makeMemoryPlugin(E,E.initialData({}));
  await m.plugin.onload();
  const p=m.plugin;
  let start,release;
  const entered=new Promise(r=>{start=r});
  const read=p.loadData;
  p.loadData=async()=>{start();await new Promise(r=>{release=r});return read()};
  m.setDisk({...m.getDisk(),cards:[{id:'p',term:'peer',translation:'远端'}]});
  const event=p.onExternalSettingsChange();
  await entered;
  p.commitDebounced(d=>{d.settings.dailyGoal=71;},[],5000);
  release();
  await event;
  assert.equal(m.getSaveCalls(),0);
  assert.equal(p.settings.dailyGoal,71);
  p.loadData=read;
  await p.flushPendingSave();
  assert.equal(m.getDisk().cards[0].id,'p');
  assert.equal(m.getDisk().settings.dailyGoal,71);
  assert.equal(m.getSaveCalls(),1);
  m.setDisk({});
  await p.onExternalSettingsChange();
  assert.equal(p.cards[0].id,'p');
  assert.equal(m.getSaveCalls(),1);
});

test('OPT-A4: damaged card payload is stopped before the normalizer and a recovered source remains writable',async()=>{
  const {E}=loadBuiltRuntime();
  const m=makeMemoryPlugin(E,E.initialData({cards:[{id:'a',term:'a',translation:'甲'}]}));
  await m.plugin.onload();
  const baseline=m.getDisk();
  for (const item of [{id:'a',term:'a'},{id:'a',term:42,translation:'甲'}]) {
    m.setDisk({...baseline,cards:[item]});
    await assert.rejects(m.plugin.commit(d=>{d.settings.dailyGoal=33;}),/不完整/);
  }
  assert.equal(m.getSaveCalls(),0);
  m.setDisk(baseline);
  await m.plugin.commit(d=>{d.settings.dailyGoal=33;});
  assert.equal(m.getSaveCalls(),1);
});

test('Hardening: a stale anchor cannot delete a replacement with the same word', () => {
  const { E } = loadBuiltRuntime();
  for (const note of ['## 1. echo\n另一条释义\n^new\n', '## 1. echo ^new\n另一条释义\n']) {
    const stale = E.removeMarkdownArchiveBlock(note, 'echo', 'old');
    assert.equal(stale.removed, false);
    assert.equal(stale.content, note);
    assert.equal(E.removeMarkdownArchiveBlock(note, 'echo', 'new').removed, true);
  }
  assert.equal(E.removeMarkdownArchiveBlock('## echo\n回声', 'echo').removed, true);
});

test('Hardening: archive deletion leaves unrelated CRLF, code and trailing spaces intact', () => {
  const { E } = loadBuiltRuntime();
  const before = '## 1. keep\r\n~~~\r\nA\r\n\r\n\r\nB\r\n~~~\r\n^keep\r\n';
  const after = '---\r\n## 3. next\r\n保留换行  \r\n';
  const note = before + '---\r\n## 2. echo\r\n回声\r\n^echo\r\n' + after;
  const result = E.removeMarkdownArchiveBlock(note, 'echo', 'echo');
  assert.equal(result.content, before + after.replace('3.', '2.'));
});

test('Hardening: malformed records do not break inflections, later packs or an ordinary miss', async () => {
  const { E, networkIntents } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  plugin.settings.dictionaryPacks = ['common', 'cet6'];
  const packs = {
    common: { broken: null, empty: ['', '', { p: 'wrote' }], wrong: 'abc', learn: ['', '学习', { p: 'learned' }] },
    cet6: { write: ['', '写', { p: 'wrote' }], wrong: ['', '错误的', {}] },
  };
  const dict = plugin.dictionaries;
  dict.loadLocalOnly = async id => packs[id];
  assert.equal((await dict.find('learned', '')).entry.translation, '学习');
  assert.equal((await dict.find('wrote', '')).entry.translation, '写');
  assert.equal((await dict.find('wrong', '')).entry.translation, '错误的');
  assert.equal(await dict.find('unknown', ''), null);
  plugin.settings.dictionaryPacks = [];
  assert.equal((await dict.findAnyPack('wrote')).entry.translation, '写');
  assert.equal(networkIntents.length, 0);
});

test('Hardening: offline lookup → add → reopen → Anki preserves the chosen meaning and never overwrites', async () => {
  const { E, ctx, networkIntents } = loadBuiltRuntime();
  const mem = makeMemoryPlugin(E, null);
  await mem.plugin.onload();
  const dict = mem.plugin.dictionaries;
  dict.loadLocalOnly = async id => id === 'common' ? { run: ['rʌn', 'v. 跑 & 运行', { p: 'ran' }] } : null;
  const session = new E.LookupSession(mem.plugin);
  await session.search('RAN');
  assert.equal(session.status, 'success');
  assert.equal(session.entry.forms[0], '原形：run');
  const add = session.callbacks().onAddToVocabulary;
  assert.equal(await add({ id: 'outdated' }), false);
  assert.equal(await add({ id: session.id }), true);
  session.dispose();

  const { plugin } = makeMemoryPlugin(E, mem.getDisk());
  await plugin.onload();
  assert.equal(plugin.cards.length, 1);
  plugin.ensureFolder = async () => {};
  const files = new Map();
  const vault = plugin.app.vault;
  vault.adapter.write = async (path, text) => { files.set(path, text); };
  vault.create = async (path, text) => {
    if (files.has(path)) throw new Error('already exists');
    files.set(path, text);
  };
  ctx.crypto = { randomUUID: () => 'abcdef' };
  ctx.Date = class extends Date { constructor() { super(1800000000000); } };
  const path = await plugin.exportAnki();
  assert.match(path, /\.tsv$/);
  assert.match(files.get(path), /"ran"\t"v\. 跑 &amp; 运行/);
  files.set(path, '保留手动修改');
  await assert.rejects(plugin.exportAnki(), /already exists/);
  assert.equal(files.get(path), '保留手动修改');
  assert.equal(networkIntents.length, 0);
});

test('Hardening: duplicate validation leaves the pending sidebar save scheduled', async () => {
  const { E, ctx } = loadBuiltRuntime();
  const mem = makeMemoryPlugin(E, null);
  const { plugin } = mem;
  await plugin.onload();
  const word = { term: 'echo', translation: '回声' };
  await plugin.addCard(word, '');
  let timer;
  ctx.setTimeout = callback => (timer = callback);
  ctx.clearTimeout = () => { timer = null; };
  plugin.commitDebounced(d => { d.settings.sidebarWidthPx = 303; }, []);
  await assert.rejects(plugin.addCard(word, ''), /已有/);
  assert.equal(typeof timer, 'function');
  await timer();
  await plugin.pending;
  assert.equal(mem.getDisk().settings.sidebarWidthPx, 303);
  assert.equal(mem.getDisk().cards.length, 1);
});

test('Hardening: slow exam restore keeps untouched answers, new choices and explicit clears', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const ctrl = plugin.cet6Controller;
  const id = ctrl.activePaperId;
  const original = { [id]: { 1: 'A', 2: 'B', 3: 'C', 26: 'D', 46: 'B' }, other: { 1: 'C' } };
  let release, saved;
  const read = new Promise(resolve => { release = resolve; });
  plugin.app.vault.adapter = {
    exists: async () => true, read: () => read,
    write: async (_, text) => { saved = JSON.parse(text); },
  };
  const loading = ctrl.loadExamProgress();
  ctrl.listeningCallbacks().onSelectOption(1, 'D');
  ctrl.listeningCallbacks().onSelectOption(2, '');
  ctrl.examWorkspaceCallbacks(true).onResetReadingSection('banked');
  const saving = ctrl.flushExamProgress();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(saved, undefined, 'no write until the file is read');
  release(JSON.stringify({ v: 1, answers: original }));
  await Promise.all([loading, saving]);
  assert.deepEqual(saved.answers, { [id]: { 1: 'D', 3: 'C', 46: 'B' }, other: { 1: 'C' } });
});

test('Hardening: a slow exam write cannot overwrite a later clear, even after a failed save', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const ctrl = plugin.cet6Controller;
  const { onSelectOption } = ctrl.listeningCallbacks();
  let release, saved, calls = 0;
  const blocked = new Promise(resolve => { release = resolve; });
  plugin.app.vault.adapter.write = async (_, text) => {
    if (++calls === 1) throw new Error('ENOSPC');
    if (calls === 2) await blocked;
    saved = JSON.parse(text);
  };
  onSelectOption(1, 'A');
  await assert.rejects(ctrl.flushExamProgress(), /ENOSPC/);
  const retry = ctrl.flushExamProgress();
  await new Promise(resolve => setImmediate(resolve));
  onSelectOption(1, '');
  const clear = ctrl.flushExamProgress();
  release();
  await Promise.all([retry, clear]);
  assert.deepEqual(saved.answers, {});
});

test('Hardening: unreadable or newer exam progress stays untouched, a clean reload does not write', async () => {
  const { E } = loadBuiltRuntime();
  for (const [raw, valid] of [
    ['{', false],
    ['{"v":2,"answers":{}}', false],
    ['{"v":"1","answers":{}}', false],
    ['{"v":null,"answers":{}}', false],
    ['{"v":1,"answers":[]}', false],
    ['{"answers":{"other":{"1":"A","2":["B"]}}}', false],
    ['{"answers":{"other":{"1":"A"},"bad":null}}', false],
    ['{"answers":{"other":{"1":"A"}},"gradedPapers":"other"}', false],
    ['{"answers":{},"gradedPapers":["other",null]}', false],
    ['{"answers":{},"scoreHistory":{"other":[{"score":0,"at":"bad"}]}}', false],
    ['{"answers":{"other":{"1":"A"}},"scoreHistory":{"other":{"score":20}}}', false],
    ['{"answers":{"other":{"1":"A"}},"scoreHistory":{"other":[{"score":20}]}}', true],
    ['{"v":1,"answers":{"other":{"1":"A"}}}', true],
  ]) {
    const { plugin } = makeMemoryPlugin(E, null);
    let writes = 0;
    plugin.app.vault.adapter = {
      exists: async p => p.endsWith('exam-progress.json'),
      read: async () => raw,
      write: async () => { writes++; },
    };
    await plugin.onload();
    await new Promise(resolve => setImmediate(resolve));
    const ctrl = plugin.cet6Controller;
    if (valid) {
      assert.equal(ctrl.userAnswers('other').get(1), 'A');
      if (raw.includes('scoreHistory')) assert.equal(ctrl.paperScoreSummary('other').latestScore, 20);
      await ctrl.flushExamProgress();
    } else {
      assert.equal(ctrl.userAnswers('other').size, 0, 'do not restore part of a damaged file');
      ctrl.listeningCallbacks().onSelectOption(1, 'B');
      await assert.rejects(ctrl.flushExamProgress());
      ctrl.listeningCallbacks().onSelectOption(1, '');
      await assert.rejects(ctrl.flushExamProgress());
    }
    assert.equal(writes, 0, raw);
  }
});

test('Hardening: saving a v1 answer preserves extra fields and zero or fractional scores', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  const original = {
    v: 1, activePaperId: '202606-1', activePaperSection: 'listening', answers: {},
    scoreHistory: { other: [{ score: 0, correct: 0, total: 0, at: 0 }, { score: 87.5 }, { score: 240 }] },
    extra: { keep: true },
  };
  let saved;
  plugin.app.vault.adapter = {
    exists: async p => p.endsWith('exam-progress.json'),
    read: async () => JSON.stringify(original),
    write: async (_, text) => { saved = JSON.parse(text); },
  };
  await plugin.onload();
  const ctrl = plugin.cet6Controller;
  ctrl.listeningCallbacks().onSelectOption(1, 'A');
  await ctrl.flushExamProgress();
  assert.deepEqual(saved.extra, original.extra);
  assert.equal(saved.activePaperSection, 'listening');
  assert.equal(saved.answers[original.activePaperId][1], 'A');
  assert.equal(saved.scoreHistory.other[0].total, 0);
  assert.deepEqual(saved.scoreHistory.other.map(it => it.score), [0, 87.5, 240]);
});

test('Hardening: removing an archived word keeps note properties and text after its anchor', () => {
  const { E } = loadBuiltRuntime();
  const header = '---\ntags: [english]\n---\n';
  const tail = '我自己写的复习计划\n';
  const note = header + '\n## 1. echo\n回声\n^ciyu-echo\n\n' + tail;
  const result = E.removeMarkdownArchiveBlock(note, 'echo', 'ciyu-echo');
  assert.equal(result.removed, true);
  assert.equal(result.content, header + '\n' + tail);
  const first = '---\n## 1. keep\n^keep\n';
  const second = '---\n## 2. echo\n^echo\n';
  assert.equal(E.removeMarkdownArchiveBlock(first + second, 'echo', 'echo').content, first);
});

test('Hardening: lookup shows the actual last review for FSRS and older cards', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const entry = { term: 'book', translation: '书' };
  await plugin.addCard(entry, '');
  const session = new E.LookupSession(plugin);
  session.setEntry(entry);
  const echo = () => session.props().result.memoryEcho;
  assert.equal(echo().lastReviewedDaysAgo, undefined);
  const [card] = plugin.cards;
  await plugin.rateCard(card.id, card.due, 'good');
  assert.equal(echo().lastReviewedDaysAgo, 0);
  delete plugin.cards[0].fsrs;
  plugin.cards[0].reviews[0].at = new Date(Date.now() - 2 * 86400000).toISOString();
  assert.equal(echo().lastReviewedDaysAgo, 2);
  assert.equal(echo().reviewReps, 1);
  plugin.cards[0].reviews = 'bad';
  assert.equal(echo().reviewReps, 0);
  session.dispose();
});

test('Hardening: restarting a full listening exam persists the last cleared answer', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const ctrl = plugin.cet6Controller;
  ctrl.ensurePaperLoaded = async () => null;
  ctrl.safePlayAudio = () => {};
  let saved;
  plugin.app.vault.adapter.write = async (_, text) => { saved = JSON.parse(text); };
  ctrl.listeningCallbacks().onSelectOption(1, 'A');
  await ctrl.flushExamProgress();
  assert.equal(saved.answers[ctrl.activePaperId][1], 'A');
  await ctrl.startFullListeningExam(ctrl.activePaperId, { resetAnswers: true });
  await ctrl.flushExamProgress();
  assert.deepEqual(saved.answers, {});
});

test('Hardening: grading during startup keeps the latest ten attempts including the new one', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const ctrl = new E.Cet6StudyController(plugin);
  const id = ctrl.activePaperId;
  const history = Array.from({ length: 10 }, (_, i) => ({ at: i + 1, score: i + 1 }));
  let saved;
  plugin.app.vault.adapter = {
    exists: async () => true,
    read: async () => JSON.stringify({ v: 1, answers: {}, scoreHistory: { [id]: history } }),
    write: async (_, text) => { saved = JSON.parse(text); },
  };
  const loading = ctrl.loadExamProgress();
  ctrl.computeObjectiveScore497 = () => ({ score: 250, total: 55, correct: 30, answered: 55 });
  ctrl.examWorkspaceCallbacks(true).onSubmitGrading();
  await loading;
  await ctrl.flushExamProgress();
  assert.deepEqual(saved.scoreHistory[id].map(item => item.score), [2, 3, 4, 5, 6, 7, 8, 9, 10, 250]);
});

test('Hardening: a changed legacy review timestamp invalidates the cached order even with the same due date', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const now = Date.now();
  const daysAgo = days => now - days * 86400000;
  plugin.data.cards = ['one', 'two', 'three'].map((term, i) => ({
    id: term, term, due: now, step: 0, reviews: [{ at: daysAgo(1 + 2 * i), grade: 'good' }],
  }));
  const view = new E.StudyView({}, plugin);
  assert.equal(view.reviewProps(plugin.cards).currentCard.id, 'one');
  plugin.cards[0].reviews[0].at = daysAgo(30);
  view.reviewCard = null;
  assert.equal(view.reviewProps(plugin.cards).currentCard.id, 'two');
});

test('Hardening: old review dates count in both summaries and damaged history is never overwritten', async () => {
  const { E, ctx } = loadBuiltRuntime();
  const now = Date.now();
  const card = { id: 'echo', term: 'echo', translation: '回声', due: now, step: 0 };
  const recent = { at: new Date(now).toISOString(), grade: 'good' };
  const old = { at: now - 40 * 86400000, grade: 'hard' };
  const cards = [
    { ...card, reviews: { unexpected: 'keep' } },
    { ...card, id: 'other', reviews: [null, recent, old] },
  ];
  const mem = makeMemoryPlugin(E, { version: 1, cards });
  const { plugin } = mem;
  await plugin.onload();
  const view = new E.StudyView({}, plugin);
  assert.equal(view.reviewProps(plugin.cards).trend30d.totalReviews, 1);
  assert.equal(ctx.computeWeeklyInsightReport(plugin.data).reviewedCount, 1);
  await assert.rejects(plugin.rateCard(card.id, now, 'good'), /复习记录/);
  assert.deepEqual(mem.getDisk().cards, cards);
});

test('Hardening: preview, merge and delete stop before a separately anchored personal note', () => {
  const { E, ctx } = loadBuiltRuntime();
  const block = E.markdownEntry({ term: 'echo', translation: '回声' }, '', 2, { archiveBlock: true, blockIndex: 1 });
  const personal = '复习计划\n\n- **派生词**：自己写的段落\n\n^plan\n';
  const note = '# 今日词汇\n\n' + block + '\n' + personal;
  const [item] = ctx.archiveEntries(note, 'daily.md');
  assert.equal(item.blockId, 'ciyu-echo');
  assert.equal(item.derivatives.length, 0);
  const merged = E.mergeMarkdownWordEntry(note, { term: 'echo', translation: '回响' }, '', 2, { archiveBlock: true });
  assert.ok(merged.content.endsWith('^ciyu-echo\n\n' + personal));
  const deleted = E.removeMarkdownArchiveBlock(merged.content, item.term, item.blockId);
  assert.equal(deleted.removed, true);
  assert.ok(deleted.content.endsWith(personal));
});

test('Hardening: conflicting archive anchors cannot move or remove a handwritten paragraph', () => {
  const { E, ctx } = loadBuiltRuntime();
  for (const note of [
    '## 1. echo ^ciyu-echo\n回声\n\n复习计划\n^plan\n',
    '## 1. echo\n回声\n^note\n\n复习计划\n^ciyu-echo\n',
    '## 1. echo\n回声\n\n复习计划\n^plan\n',
  ]) {
    const [item] = ctx.archiveEntries(note, 'daily.md');
    const removed = E.removeMarkdownArchiveBlock(note, item.term, item.blockId);
    assert.equal(removed.removed, false);
    assert.equal(removed.content, note);
    assert.throws(() => E.mergeMarkdownWordEntry(note, { term: 'echo', translation: '回响' }, '', 2, { archiveBlock: true }), /锚点/);
  }
  const inline = '## 1. echo ^old-id\n回声\n';
  const merged = E.mergeMarkdownWordEntry(inline, { term: 'echo', translation: '回响' }, '', 2, { archiveBlock: true });
  assert.equal(merged.blockId, 'old-id');
  assert.equal(merged.content.match(/\^[-\w]+/g).length, 1);
});

test('Hardening: switching exams then unloading during a slow read cannot replace progress with empty data', async () => {
  const { E, ctx } = loadBuiltRuntime();
  ctx.document.getElementById = () => null;
  for (const phase of ['exists', 'read']) {
    for (const v of [1, 2]) {
      const { plugin } = makeMemoryPlugin(E, null);
      plugin.app.workspace.detachLeavesOfType = () => {};
      const original = { v, activePaperId: '202606-1', answers: { other: { 1: 'A' } }, scoreHistory: { other: [{ score: 87.5 }] } };
      let release, saved = original;
      const paused = new Promise(resolve => { release = resolve; });
      plugin.app.vault.adapter = {
        exists: async path => {
          if (!path.endsWith('exam-progress.json')) return false;
          if (phase === 'exists') await paused;
          return true;
        },
        read: async () => {
          if (phase === 'read') await paused;
          return JSON.stringify(original);
        },
        write: async (_, text) => { saved = JSON.parse(text); },
      };
      await plugin.onload();
      const ctrl = plugin.cet6Controller;
      await ctrl.switchExamLevel('cet4');
      const chosen = ctrl.activePaperId;
      plugin.onunload();
      release();
      await ctrl._examProgressWrite;
      await new Promise(resolve => setImmediate(resolve));
      if (v === 1) {
        assert.deepEqual(saved.answers, original.answers);
        assert.equal(saved.scoreHistory.other[0].score, 87.5);
        assert.equal(saved.activePaperId, chosen);
      } else {
        assert.equal(saved, original, 'no write at all for an unsupported version');
      }
    }
  }
});

test('Hardening: inline backticks are not fences and unclosed fences cannot consume the next word', () => {
  const { E, ctx } = loadBuiltRuntime();
  const ticks = '\x60\x60\x60';
  const text = fragment => '## 1. echo\n回声\n' + fragment + '\n^ciyu-echo\n---\n## 2. hello\n你好\n^ciyu-hello\n';
  const inline = text(ticks + 'echo' + ticks + ' 用于输出');
  const entries = ctx.archiveEntries(inline, 'daily.md');
  assert.equal(entries.length, 2);
  const deleted = E.removeMarkdownArchiveBlock(inline, entries[0].term, entries[0].blockId);
  assert.equal(deleted.removed, true);
  assert.match(deleted.content, /## 1\. hello\n你好\n\^ciyu-hello/);
  for (const opening of [ticks + 'js', '~~~']) {
    const note = text(opening);
    const result = E.removeMarkdownArchiveBlock(note, 'echo');
    assert.equal(result.removed, false);
    assert.equal(result.content, note);
    assert.throws(() => E.mergeMarkdownWordEntry(note, { term: 'echo', translation: '回响' }, '', 2, { archiveBlock: true }), /代码块/);
  }
});

test('Hardening: a disk edit conflict preserves the sidebar save, a completed or uncertain write never repeats', async () => {
  for (const outcome of ['conflict', 'success', 'uncertain', 'conflict-then-error']) {
    const queuedError = outcome === 'conflict-then-error';
    const { E, ctx } = loadBuiltRuntime();
    const mem = makeMemoryPlugin(E, null);
    const { plugin } = mem;
    await plugin.onload();
    await plugin.addCard({ term: 'echo', translation: '回声' }, '');
    const original = structuredClone(plugin.cards[0]);
    if (outcome === 'conflict' || queuedError) {
      const external = mem.getDisk();
      external.cards[0].translation = '外部修改';
      mem.setDisk(external);
    }
    mem.resetSaveCalls();
    let timer;
    ctx.setTimeout = callback => (timer = callback);
    ctx.clearTimeout = () => { timer = null; };
    plugin.commitDebounced(d => { d.settings.sidebarWidthPx = 320; }, []);
    const load = plugin.loadData;
    let release;
    const read = new Promise(resolve => { release = resolve; });
    plugin.loadData = async () => { await read; return load(); };
    if (outcome === 'uncertain' || queuedError) mem.setSaveError(new Error('EIO'));
    const edit = plugin.editCard(original.id, { translation: '本地修改' }, undefined, original);
    await new Promise(resolve => setImmediate(resolve));
    const ticking = timer?.();
    const next = queuedError ? plugin.commit(d => { d.settings.dailyGoal = 55; }, []) : null;
    release();
    if (outcome === 'success') await edit;
    else await assert.rejects(edit, outcome === 'uncertain' ? /EIO/ : /相同字段/);
    if (next) await assert.rejects(next, /EIO/);
    await ticking;
    await plugin.pending;
    assert.equal(mem.getSaveCalls(), 1, outcome);
    if (outcome === 'uncertain' || queuedError) continue;
    assert.equal(mem.getDisk().settings.sidebarWidthPx, 320);
    assert.equal(mem.getDisk().cards[0].translation, outcome === 'conflict' ? '外部修改' : '本地修改');
  }
});

test('Hardening: navigating sections before or after progress restore saves the new location without losing answers', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  plugin.openWideCet6Workspace = async () => {};
  for (const restored of [false, true]) {
    for (const jump of [
      cb => cb.onJumpSection('banked'),
      cb => cb.onScrollLeftToParagraph('banked'),
      cb => cb.onOpenInWideWorkspace('202606-1', 'banked'),
    ]) {
      const ctrl = new E.Cet6StudyController(plugin);
      const answers = { [ctrl.activePaperId]: { 1: 'D' } };
      let saved = { v: 1, answers, activePaperSection: 'listening' };
      let release;
      const paused = new Promise(resolve => { release = resolve; });
      plugin.app.vault.adapter = {
        exists: async () => true,
        read: async () => { await paused; return JSON.stringify(saved); },
        write: async (_, text) => { saved = JSON.parse(text); },
      };
      const loading = ctrl.loadExamProgress();
      if (restored) { release(); await loading; }
      await jump(ctrl.examWorkspaceCallbacks());
      release();
      await loading;
      await ctrl.flushExamProgress();
      assert.equal(ctrl.activePaperSection, 'banked');
      assert.equal(saved.activePaperSection, 'banked');
      assert.deepEqual(saved.answers, answers);
    }
  }
});

test('Hardening: a slow resume cannot send the next answer to the previously active paper', async () => {
  const { E } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const ctrl = plugin.cet6Controller;
  const id = ctrl.activePaperId;
  let saved = { v: 1, activePaperId: '202606-2', answers: { '202606-2': { 2: 'C' } } };
  plugin.app.vault.adapter = {
    exists: async () => true,
    read: async () => JSON.stringify(saved),
    write: async (_, text) => { saved = JSON.parse(text); },
  };
  const loading = ctrl.loadExamProgress();
  const { onSelectOption } = ctrl.listeningCallbacks();
  onSelectOption(1, 'A');
  await loading;
  onSelectOption(2, 'B');
  await ctrl.flushExamProgress();
  assert.deepEqual(saved.answers, { [id]: { 1: 'A', 2: 'B' }, '202606-2': { 2: 'C' } });
  assert.equal(saved.activePaperId, id);
});

test('Hardening: unloading flushes new sidebar edits without repeating an unconfirmed disk write', async () => {
  for (const mode of ['settings-only', 'unconfirmed', 'new-edit']) {
    const { E, ctx } = loadBuiltRuntime();
    ctx.document.getElementById = () => null;
    const mem = makeMemoryPlugin(E, null);
    const { plugin } = mem;
    plugin.app.workspace.detachLeavesOfType = () => {};
    await plugin.onload();
    plugin.commitDebounced(d => { d.settings.sidebarWidthPx = 320; }, []);
    let release, entered;
    const paused = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    const write = plugin.saveData;
    plugin.saveData = async draft => {
      entered();
      await paused;
      await write(draft);
      if (mode === 'unconfirmed') throw new Error('EIO');
    };
    const saving = mode === 'settings-only' ? null : plugin.addCard({ term: 'echo', translation: '回声' }, '');
    if (saving) await started;
    if (mode === 'new-edit') plugin.commitDebounced(d => { d.settings.sidebarWidthPx = 430; }, []);
    plugin.onunload();
    release();
    if (mode === 'unconfirmed') await assert.rejects(saving, /EIO/);
    else await saving;
    await plugin.pending;
    assert.equal(mem.getSaveCalls(), mode === 'new-edit' ? 2 : 1, mode);
    assert.equal(mem.getDisk().settings.sidebarWidthPx, mode === 'new-edit' ? 430 : 320);
    assert.equal(mem.getDisk().cards.length, saving ? 1 : 0);
  }
});

test('Hardening: cancelling PDF export stops drawing both in progress updates and between frames', async () => {
  for (const when of ['progress', 'frame']) {
    const { ctx, canvasDraws } = loadBuiltRuntime();
    const records = Array.from({ length: 48 }, (_, i) => ({ term: 'echo ' + i, translation: '回声' }));
    const ac = new AbortController();
    let drawsAtCancel, frames = 0;
    const cancel = () => {
      drawsAtCancel = canvasDraws.length;
      ac.abort();
    };
    ctx.setTimeout = resume => {
      frames++;
      if (when === 'frame') cancel();
      queueMicrotask(resume);
    };
    const onProgress = () => { if (when === 'progress') cancel(); };
    await assert.rejects(ctx.renderA4PdfJpegPagesAsync(records, { signal: ac.signal, onProgress }), { name: 'AbortError' });
    assert.ok(drawsAtCancel > 0);
    assert.equal(canvasDraws.length, drawsAtCancel);
    assert.equal(frames, when === 'progress' ? 0 : 1);
  }
});

test('Performance: short canvas lines need one measurement, long lines keep Unicode and paragraph boundaries', () => {
  const { ctx } = loadBuiltRuntime();
  let calls = 0;
  const metrics = { measureText(text) { calls++; return { width: [...text].length }; } };
  const wrap = (text, limit) => [...ctx.canvasWrapLines(metrics, text, limit)];
  assert.deepEqual(wrap('book 书', 6), ['book 书']);
  assert.equal(calls, 1);
  assert.deepEqual(wrap('ab📚c\r\n\n词屿', 3), ['ab📚', 'c', '词屿']);
  assert.deepEqual(wrap('📚A', 0), ['📚', 'A']);
  assert.deepEqual(wrap('\n', 10), ['']);
  assert.equal(wrap('释义'.repeat(600), 11).join(''), '释义'.repeat(600));
  const joined = { measureText: text => ({ width: text === 'Aل' ? 3 : 2 }) };
  assert.deepEqual([...ctx.canvasWrapLines(joined, 'Aلا', 2)], ['A', 'لا']);
});

function pageWorkerFixture() {
  const { ctx, E } = loadBuiltRuntime();
  const state = { live: 0, urls: 0, active: 0, peak: 0, sent: 0, completed: [], fallback: 0, timeouts: 0 };
  ctx.Blob = Blob;
  ctx.OffscreenCanvas = class {};
  ctx.URL = class extends URL {
    static createObjectURL() { state.urls++; return 'blob:probe'; }
    static revokeObjectURL() { state.urls--; }
  };
  ctx.setTimeout = (fn, ms) => ms
    ? setTimeout(() => { state.timeouts++; fn(); }, ms)
    : queueMicrotask(fn);
  const create = ctx.document.createElement;
  ctx.document.createElement = tag => {
    const canvas = create(tag);
    canvas.toBlob = (cb, type) => { state.fallback++; cb(new Blob(['original'], { type })); };
    return canvas;
  };
  ctx.createImageBitmap = async canvas => ({ width: canvas.width, close() {} });
  ctx.Worker = class extends EventTarget {
    constructor() { super(); state.live++; }
    terminate() { state.live--; }
    postMessage({ bitmap, mime }) {
      const reply = text => this.onmessage?.({ data: new Blob([text], { type: mime }) });
      if (bitmap.width === 1) return queueMicrotask(() => reply('probe'));
      const index = state.sent++;
      state.peak = Math.max(state.peak, ++state.active);
      // 刻意让偶数页先返回，检查最终顺序与页数。
      const schedule = index % 2 ? queueMicrotask : setImmediate;
      schedule(() => {
        state.active--;
        state.completed.push(index);
        reply(String(index));
      });
    }
  };
  return { ctx, E, state };
}

test('Performance: PDF continuations and PPTX details keep page order with at most two snapshots', async () => {
  for (const pdf of [true, false]) {
    const { ctx, state } = pageWorkerFixture();
    const records = Array.from({ length: 1000 }, (_, i) => ({
      term: 'word' + i, meaningZh: i ? '词' : '释义\n'.repeat(180),
    }));
    const render = pdf ? ctx.renderA4PdfJpegPagesAsync : ctx.renderPptSlidePngsAsync;
    const completed = [];
    const pages = await render(records, { onProgress: event => {
      if (event.percent === 100) completed.push([event.current, event.total, state.active]);
    } });
    assert.ok(pages.length > (pdf ? 100 : 168));
    assert.deepEqual(state.completed.slice(0, 2), [1, 0]);
    assert.equal(state.peak, 2);
    assert.deepEqual([state.live, state.urls, state.fallback], [0, 0, 0]);
    const total = pdf ? records.length : pages.length;
    assert.deepEqual(completed, [[total, total, 0]]);
    pages.forEach((page, i) => assert.equal(Buffer.from(pdf ? page.jpeg : page).toString(), String(i)));
  }
});

test('Performance: failed worker probe falls back before drawing, mobile and small exports stay serial', async () => {
  for (const mode of ['blocked', 'empty', 'mobile', 'small']) {
    const { ctx, state } = pageWorkerFixture();
    let starts = 0;
    if (mode === 'mobile') ctx.navigator.userAgent = 'iPad';
    ctx.Worker = class extends ctx.Worker {
      constructor() {
        starts++;
        if (mode === 'blocked') throw new Error('CSP');
        super();
      }
      postMessage() { this.onmessage({ data: new Blob([], { type: 'image/jpeg' }) }); }
    };
    const records = Array.from({ length: mode === 'small' ? 99 : 100 }, () => ({ term: 'word' }));
    const pages = await ctx.renderA4PdfJpegPagesAsync(records);
    assert.equal(starts, { blocked: 1, empty: 2, mobile: 0, small: 0 }[mode]);
    assert.equal(state.fallback, pages.length);
    assert.deepEqual([state.live, state.urls], [0, 0]);
  }
});

test('Performance: bitmap failures, unreadable messages and cancellation write nothing and release workers', async () => {
  for (const mode of ['error', 'messageerror', 'cancel']) {
    const { ctx, E, state } = pageWorkerFixture();
    const ac = new AbortController();
    let writes = 0, closed = 0;
    const late = [];
    const snapshot = ctx.createImageBitmap;
    if (mode === 'messageerror') {
      ctx.Worker = class extends ctx.Worker {
        postMessage(data) {
          if (data.bitmap.width === 1) return super.postMessage(data);
          this.dispatchEvent(new Event('messageerror'));
        }
      };
    }
    ctx.createImageBitmap = canvas => {
      if (canvas.width === 1 || mode === 'messageerror') return snapshot(canvas);
      if (mode === 'error') throw new Error('snapshot failed');
      queueMicrotask(() => ac.abort());
      return new Promise(resolve => late.push(() => resolve({ close() { closed++; } })));
    };
    const cards = Array.from({ length: 100 }, (_, i) => ({ term: 'word' + i, created: i }));
    const plugin = { app: { vault: { createBinary() { writes++; } } }, cards };
    const job = E.exportStudyDocument(plugin, { format: 'pptx', signal: ac.signal });
    await assert.rejects(job, mode === 'cancel' ? { name: 'AbortError' } : /编码失败/);
    late.forEach(resolve => resolve());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(closed, mode === 'cancel' ? 1 : 0);
    assert.deepEqual([writes, state.live, state.urls, state.timeouts], [0, 0, 0, 0]);
  }
});

test('Host: PPTX uses the native checksum when available and writes identical ZIP bytes without it', async () => {
  const { ctx } = loadBuiltRuntime();
  const bytes = new Uint8Array(150001).map((_, i) => i % 251);
  const entries = [{ name: 'ppt/media/image1.png', data: bytes, store: true }];
  const expected = ctx.ciyuZipCreate(entries);
  let calls = 0;
  ctx.require = id => id === 'zlib' ? { crc32(data) {
    calls++;
    return ctx.ciyuCrc32(data);
  } } : null;
  const native = await ctx.ciyuZipCreateAsync(entries);
  assert.equal(calls, 1);
  ctx.require = () => ({});
  const fallback = await ctx.ciyuZipCreateAsync(entries);
  assert.deepEqual(Buffer.from(native), Buffer.from(expected));
  assert.deepEqual(Buffer.from(fallback), Buffer.from(expected));
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(ctx.ciyuZipCreateAsync(entries, aborted.signal), { name: 'AbortError' });
});

test('Host: a delayed PNG callback only changes later desktop pages of the same large export', async () => {
  const { ctx } = loadBuiltRuntime();
  ctx.Blob = Blob;
  let clock = 0;
  ctx.performance.now = () => clock;
  const events = [];
  const canvas = {
    toBlob(fn, mime) {
      events.push('async');
      clock += 101;
      fn(new Blob(['png'], { type: mime }));
    },
    toDataURL() { events.push('direct'); return 'data:image/png;base64,cG5n'; },
  };
  for (const count of [100, 99]) {
    const enc = ctx.createPageEncoder('image/png', true, null, true);
    await enc.prepare(count);
    for (let n = 0; n < 2; n++) {
      let image;
      enc.encode(canvas, value => { image = value; });
      await enc.flush();
      assert.equal(await image.text(), 'png');
    }
    enc.release();
  }
  assert.deepEqual(events, ['async', 'direct', 'async', 'async']);
});

test('Hardening: exam autosave warns once per failed streak and saves the latest answers on retry', async () => {
  const { ctx, E, notices } = loadBuiltRuntime();
  const { plugin } = makeMemoryPlugin(E, null);
  await plugin.onload();
  const ctrl = plugin.cet6Controller;
  await ctrl._examProgressLoad;
  let fire, saved, failing = true;
  ctx.setTimeout = fn => { fire = fn; return 1; };
  plugin.app.vault.adapter.write = async (_, text) => {
    if (failing) throw new Error('ENOSPC');
    saved = JSON.parse(text);
  };
  const answer = async key => {
    ctrl.listeningCallbacks().onSelectOption(1, key);
    fire(); // 直接触发防抖回调，不等 500 毫秒。
    await ctrl._examProgressWrite;
    await new Promise(resolve => setImmediate(resolve));
  };
  const warnings = () => notices.filter(text => text.includes('试卷进度保存失败')).length;
  await answer('A');
  await answer('B');
  assert.equal(warnings(), 1);
  assert.equal(ctrl._examProgressDirty, true);
  failing = false;
  await ctrl.flushExamProgress();
  assert.equal(saved.answers[ctrl.activePaperId]['1'], 'B');
  assert.equal(ctrl._examProgressDirty, false);
  failing = true;
  await answer('C');
  assert.equal(warnings(), 2);
  await assert.rejects(ctrl.flushExamProgress(), /ENOSPC/);
  assert.equal(warnings(), 2);
});

test('Hardening: an exam load error or unload does not trigger a second save warning', async () => {
  for (const badRead of [true, false]) {
    const { E, notices, ctx } = loadBuiltRuntime();
    const { plugin } = makeMemoryPlugin(E, null);
    ctx.document.getElementById = () => null;
    plugin.app.workspace.detachLeavesOfType = () => {};
    let writes = 0;
    plugin.app.vault.adapter = {
      exists: async path => badRead && path.endsWith('exam-progress.json'),
      read: async () => '{',
      write: async () => { writes++; throw new Error('ENOSPC'); },
    };
    await plugin.onload();
    const ctrl = plugin.cet6Controller;
    ctrl.listeningCallbacks().onSelectOption(1, 'B');
    if (badRead) await assert.rejects(ctrl.flushExamProgress());
    else plugin.onunload();
    await ctrl._examProgressWrite;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes, badRead ? 0 : 1);
    assert.equal(notices.filter(text => text.includes('试卷进度读取失败')).length, badRead ? 1 : 0);
    assert.equal(notices.some(text => text.includes('试卷进度保存失败')), false);
  }
});

test('Host: a missing canvas callback can be cancelled or timed out without late writes', async () => {
  for (const [format, mode] of [
    ['pdf', 'cancel'], ['pdf', 'timeout'],
    ['pptx', 'cancel'], ['pptx', 'timeout'],
    ['ppt-images', 'cancel'], ['ppt-images', 'timeout'],
  ]) {
    const { ctx, E } = loadBuiltRuntime();
    ctx.Blob = Blob;
    const ac = new AbortController();
    let timer, late, writes = 0;
    const create = ctx.document.createElement;
    ctx.document.createElement = tag => {
      const canvas = create(tag);
      canvas.toBlob = cb => { late = cb; };
      return canvas;
    };
    ctx.setTimeout = (fn, ms) => {
      if (!ms) return queueMicrotask(fn);
      assert.equal(ms, 10000);
      timer = fn;
      return 1;
    };
    ctx.clearTimeout = id => { if (id === 1) timer = null; };
    const vault = { createBinary() { writes++; }, createFolder() { writes++; } };
    const plugin = { app: { vault }, cards: [{ term: 'echo' }] };
    const job = E.exportStudyDocument(plugin, { format, signal: ac.signal });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(typeof late, 'function');
    if (mode === 'cancel') ac.abort();
    else {
      assert.equal(typeof timer, 'function');
      timer();
    }
    const result = await Promise.race([
      job.catch(err => err),
      new Promise(resolve => setImmediate(() => resolve(null))),
    ]);
    assert.ok(result, 'must settle without waiting for the missing callback');
    if (mode === 'cancel') assert.equal(result.name, 'AbortError');
    else assert.match(result.message, /编码超时/);
    late(new Blob(['late'], { type: format === 'pdf' ? 'image/jpeg' : 'image/png' }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes, 0);
    assert.equal(timer, null);
    assert.equal(require('node:events').getEventListeners(ac.signal, 'abort').length, 0);
  }
});

test('Host: a new PDF page failing before flush releases the previous page encoder', async () => {
  const { ctx, E } = loadBuiltRuntime();
  ctx.Blob = Blob;
  const ac = new AbortController();
  const create = ctx.document.createElement;
  let canvases = 0, late, timer;
  ctx.document.createElement = tag => {
    const canvas = create(tag);
    if (tag === 'canvas' && ++canvases === 2) canvas.getContext = () => null;
    canvas.toBlob = cb => { late = cb; };
    return canvas;
  };
  ctx.setTimeout = (fn, ms) => {
    if (!ms) return queueMicrotask(fn);
    assert.equal(ms, 10000);
    timer = fn;
    return 1;
  };
  ctx.clearTimeout = () => { timer = null; };
  const cards = Array.from({ length: 40 }, (_, i) => ({ term: 'word-' + i, translation: '单词' }));
  const vault = { createBinary() { assert.fail('failed PDF must not be written'); } };
  const plugin = { app: { vault }, cards };
  await assert.rejects(E.exportStudyDocument(plugin, { format: 'pdf', signal: ac.signal }), /2D Canvas/);
  assert.equal(typeof late, 'function');
  assert.equal(timer, null);
  assert.equal(require('node:events').getEventListeners(ac.signal, 'abort').length, 0);
  late(new Blob(['late'], { type: 'image/jpeg' }));
});

test('Host: toBlob success and synchronous errors release the timer and abort listener', async () => {
  const { ctx } = loadBuiltRuntime();
  ctx.Blob = Blob;
  const ac = new AbortController();
  let timers = 0;
  ctx.setTimeout = () => ++timers;
  ctx.clearTimeout = () => timers--;
  for (const throws of [false, true]) {
    const enc = ctx.createPageEncoder('image/jpeg', true, ac.signal);
    let accepted = 0;
    enc.encode({ toBlob(cb) {
      if (throws) throw new Error('canvas unavailable');
      cb(new Blob(['ok'], { type: 'image/jpeg' }));
    } }, () => accepted++);
    if (throws) await assert.rejects(enc.flush(), /canvas unavailable/);
    else await enc.flush();
    enc.release();
    assert.equal(accepted, throws ? 0 : 1);
    assert.equal(timers, 0);
    assert.equal(require('node:events').getEventListeners(ac.signal, 'abort').length, 0);
  }
});
