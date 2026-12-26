'use strict';

/**
 * 阶段 C 专项回归测试套件（C1–C10 + 混合视觉架构验收）：
 * - C1: 三级材质纪律（阅读纸面不透明零模糊 / 二级控件 5%–6% 零模糊 / 悬浮玻璃保留自适应模糊）
 * - C2: V2 查词辞书排版（语境义 2.5px 左强调条去内框、词头 28/23/20px、20px 区段节奏、15.5px 例句）
 * - C3: V1 词源细线卡（0.5px 边零阴影、核心词根唯一琥珀色 #8B5700 / #F9C46B、前后缀中性化、无核心词根不伪造）
 * - C4: V2 精听无框单焦点（透明段落 + 0.5px 发丝底边、无双高亮、中性说话人 + 6px 色点、静默「已选本段」、3px 活跃句 + scroll-margin-top）
 * - C5: V2 原卷阅读（主纸面、无框发丝 Directions、15.5px/1.74 长文、宽屏 70ch）
 * - C6 / C7: V2 复习卡四档严格等权（零 data-recommended 诱导）+ 单焦点主 CTA
 * - C8: 底部响应 Edge Fade（110/118/122px）+ 顶部播放浮岛 22px 独立 ::after 羽化（pointer-events: none，降透关闭）
 * - C9: 可选英文辞书衬线开关（默认 false；开启后仅英文词头/例句/长文应用本地衬线，中文/音标/控件保持无衬线，同步至 Portal）
 * - C10 (R12): 大词库协同分片导出（字节级一致、进度回调、AbortSignal 即时取消零落盘、同日导出防覆盖）
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { dumpChromeHtml, findChrome } = require('../scripts/chrome-probe.cjs');
const { transformSync } = require('esbuild');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function loadBuiltPluginContext() {
  class FakeClassList {
    constructor() { this._s = new Set(); }
    _sync(v) { this._s = new Set(String(v || '').trim().split(/\s+/).filter(Boolean)); }
    add(...cs) { for (const c of cs) if (c) this._s.add(c); }
    remove(...cs) { for (const c of cs) this._s.delete(c); }
    contains(c) { return this._s.has(c); }
    toggle(c, f) { const n = f === undefined ? !this._s.has(c) : Boolean(f); if (n) this._s.add(c); else this._s.delete(c); return n; }
    toString() { return [...this._s].join(' '); }
  }
  class FakeStyle {
    constructor() { this._p = Object.create(null); }
    setProperty(k, v) { if (v === '' || v == null) delete this._p[k]; else this._p[k] = String(v); }
    removeProperty(k) { delete this._p[k]; }
    getPropertyValue(k) { return this._p[k] || ''; }
  }
  const toAttr = k => 'data-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
  class FakeEl {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.ownerDocument = doc;
      this.parentNode = null;
      this.children = [];
      this._a = Object.create(null);
      this._l = new Map();
      this.classList = new FakeClassList();
      this.style = new FakeStyle();
      this.hidden = false;
      this.textContent = '';
      this.tabIndex = 0;
      this.offsetWidth = 120;
      this.offsetHeight = 36;
      this.offsetLeft = 0;
      this.offsetTop = 0;
      this.clientWidth = 360;
      this.clientHeight = 400;
      this.dataset = new Proxy({}, {
        get: (_, p) => (typeof p === 'string' ? this._a[toAttr(p)] : undefined),
        set: (_, p, v) => { if (typeof p === 'string') this._a[toAttr(p)] = String(v); return true; },
        deleteProperty: (_, p) => { if (typeof p === 'string') delete this._a[toAttr(p)]; return true; },
      });
    }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._sync(v); }
    get isConnected() { let c = this; while (c) { if (c === this.ownerDocument.body) return true; c = c.parentNode; } return false; }
    setAttribute(k, v) { this._a[k] = String(v); if (k === 'class') this.classList._sync(v); }
    getAttribute(k) { return k === 'class' ? this.className : (k in this._a ? this._a[k] : null); }
    removeAttribute(k) { delete this._a[k]; }
    appendChild(ch) { if (ch.parentNode) ch.remove(); ch.parentNode = this; this.children.push(ch); return ch; }
    append(...ns) { for (const n of ns) if (n && typeof n !== 'string') this.appendChild(n); }
    replaceChildren(...ns) { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...ns); }
    remove() { if (!this.parentNode) return; const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); this.parentNode = null; }
    addEventListener(t, fn) { if (!this._l.has(t)) this._l.set(t, new Set()); this._l.get(t).add(fn); }
    removeEventListener(t, fn) { this._l.get(t)?.delete(fn); }
    matches(sel) {
      for (const p of sel.split(',').map(s => s.trim())) {
        let ok = true;
        for (const m of p.matchAll(/\.([A-Za-z0-9_-]+)/g)) if (!this.classList.contains(m[1])) { ok = false; break; }
        if (!ok) continue;
        for (const m of p.matchAll(/\[([a-z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]/gi)) {
          const val = this.getAttribute(m[1]);
          if (val === null || (m[2] !== undefined && val !== m[2])) { ok = false; break; }
        }
        if (ok) return true;
      }
      return false;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = n => { for (const c of n.children) if (c.nodeType === 1) { if (c.matches(sel)) out.push(c); walk(c); } };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 390, bottom: 44, width: 390, height: 44 }; }
    getContext() {
      return {
        font: '', fillStyle: '', strokeStyle: '', lineWidth: 1,
        fillRect() {}, fillText() {}, stroke() {}, fill() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {},
        measureText: t => ({ width: String(t || '').length * 10 }),
        createLinearGradient: () => ({ addColorStop() {} }),
      };
    }
    toDataURL(mime) {
      const fake = mime === 'image/png' ? 'iVBORw0KGgo=' : '/9j/4AAQSkZJRg==';
      return `data:${mime || 'image/png'};base64,${fake}`;
    }
  }
  const doc = {
    createElement: t => new FakeEl(t, doc),
    createElementNS: (_, t) => new FakeEl(t, doc),
    createTextNode: t => ({ nodeType: 3, textContent: String(t), parentNode: null, remove() {} }),
    getElementById: () => null,
    querySelector: sel => doc.body.querySelector(sel),
    querySelectorAll: sel => doc.body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = new FakeEl('html', doc);
  doc.body = new FakeEl('body', doc);
  doc.documentElement.appendChild(doc.body);
  const win = {
    chrome: {}, document: doc, innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: cb => { cb(16); return 1; }, cancelAnimationFrame() {},
    setTimeout, clearTimeout,
  };
  doc.defaultView = win;

  const mainJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const mod = { exports: {} };
  const notifications = [];
  const fakeObsidian = {
    Plugin: class {}, ItemView: class {}, PluginSettingTab: class {}, Modal: class {},
    FuzzySuggestModal: class {}, MarkdownView: class {}, Setting: class {}, Notice: class { constructor(msg) { notifications.push(msg); } },
    TFile: class {}, TFolder: class {}, Menu: class {},
    Platform: { isMacOS: true, isDesktop: true, isDesktopApp: true, isMobile: false },
    normalizePath: p => String(p || '').replace(/\\/g, '/').replace(/\/+$/g, ''),
    requestUrl: async () => ({ status: 200, text: '', json: {}, arrayBuffer: new ArrayBuffer(0) }),
  };
  const ctx = vm.createContext({
    module: mod, exports: mod.exports,
    require: id => (id === 'obsidian' ? fakeObsidian : require(id)),
    window: win, document: doc,
    requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame,
    setTimeout, clearTimeout, queueMicrotask, console, URL, Blob, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, AbortController, WeakRef, Buffer,
    performance, navigator: { userAgent: 'Mozilla/5.0 Chrome/126.0', maxTouchPoints: 0 },
  });
  vm.runInContext(
    mainJs + '\n;globalThis.__EXP__ = { CiyuUI, DEFAULT_SETTINGS, appearance, buildStudyDocx, buildStudyDocxAsync, renderA4PdfJpegPages, renderA4PdfJpegPagesAsync, buildPdfFromJpegPages, buildPdfFromJpegPagesAsync, renderPptSlidePngs, renderPptSlidePngsAsync, buildPptxFromSlidePngs, buildPptxFromSlidePngsAsync, exportStudyDocument };',
    ctx
  );
  return { ...ctx.__EXP__, doc, win, ctx, notifications };
}

test('Stage C6 / C9: Review rating buttons carry zero data-recommended bias; CET-6 Times New Roman defaults true and syncs cleanly to Portals', () => {
  const env = loadBuiltPluginContext();
  const { CiyuUI, DEFAULT_SETTINGS, appearance, doc } = env;

  // C9: CET-6 Times New Roman defaults true globally, while explicit false reverts cleanly
  assert.equal(DEFAULT_SETTINGS.englishSerif, true, 'C9: englishSerif defaults true (CET-6 Times New Roman)');
  assert.equal(appearance(DEFAULT_SETTINGS).englishSerif, true);
  assert.equal(appearance({ ...DEFAULT_SETTINGS, englishSerif: false }).englishSerif, false);
  assert.equal(appearance({ ...DEFAULT_SETTINGS, englishSerif: true }).englishSerif, true);

  // C9: applyGlassPreferences toggles data-ciyu-serif & syncPortalAccessibility mirrors it
  const root = doc.createElement('div');
  root.className = 'ciyu-ui cyu ciyu-sidebar';
  doc.body.appendChild(root);
  const portal = doc.createElement('div');
  portal.className = 'ciyu-ui cyu ciyu-popover-shell';
  doc.body.appendChild(portal);

  CiyuUI.applyGlassPreferences(root, {
    liquidGlass: true, reducedTransparency: false, reducedMotion: false, edgeRefraction: true, englishSerif: false,
  });
  assert.equal(root.getAttribute('data-ciyu-serif'), 'false', 'C9: explicit false stamps data-ciyu-serif="false"');
  CiyuUI.syncPortalAccessibility(portal, root);
  assert.equal(portal.getAttribute('data-ciyu-serif'), 'false');

  CiyuUI.applyGlassPreferences(root, {
    liquidGlass: true, reducedTransparency: false, reducedMotion: false, edgeRefraction: true, englishSerif: true,
  });
  assert.equal(root.getAttribute('data-ciyu-serif'), 'true', 'C9: englishSerif=true sets data-ciyu-serif="true"');
  CiyuUI.syncPortalAccessibility(portal, root);
  assert.equal(portal.getAttribute('data-ciyu-serif'), 'true', 'C9/R11: Portal inherits data-ciyu-serif="true"');
  CiyuUI.disposeGlassPreferences(root);

  // C6: ReviewView after reveal renders 4 equal-weight rating buttons with ZERO data-recommended induction
  const review = CiyuUI.createReviewView(
    {
      status: 'active',
      mode: 'recall',
      revealed: true,
      currentIndex: 0,
      totalCount: 5,
      currentCard: {
        id: 'card-1',
        word: 'experience',
        phonetic: '/ɪkˈspɪriəns/',
        partOfSpeech: 'n.',
        meaningZh: '经验；经历',
        sourceSentence: 'Practical experience builds judgment.',
        maskedSentence: 'Practical _____ builds judgment.',
        intervals: { again: '10 分钟', hard: '1 天', good: '4 天', easy: '9 天' },
      },
    },
    {}
  );
  doc.body.appendChild(review.element);
  const rateBtns = review.element.querySelectorAll('.ciyu-rate-btn');
  assert.equal(rateBtns.length, 4, 'C6: must preserve all 4 FSRS rating buttons');
  for (const b of rateBtns) {
    assert.equal(b.getAttribute('data-recommended'), null, 'C6: rating buttons must never set data-recommended bias');
  }
  review.destroy();

  // C9: SettingsView renders live inline serif/sans specimen right inside the English Serif toggle row
  const settingsView = CiyuUI.createSettingsView(
    {
      endpoint: 'http://127.0.0.1:11434',
      connectionStatus: 'disconnected',
      models: [],
      selectedModelId: '',
      download: { status: 'idle', progressPercent: 0 },
      discovery: { status: 'idle', items: [] },
      translationTest: { status: 'idle', sampleText: 'resilience' },
      preferences: { ...appearance(DEFAULT_SETTINGS), englishSerif: true },
      requestedCategory: 'appearance',
    },
    {}
  );
  doc.body.appendChild(settingsView.element);
  assert.ok(settingsView.element.querySelector('.ciyu-serif-specimen-en'), 'C9: Appearance settings renders live English serif specimen');
  assert.ok(settingsView.element.querySelector('.ciyu-serif-specimen-zh'), 'C9: Appearance settings renders Chinese sans contrast specimen');
  settingsView.destroy();

  // C9: VocabularyView stamps data-study-preset so default presets follow englishSerif while mono-focus stays monospace
  const vocabDefault = CiyuUI.createVocabularyView({ items: [], searchQuery: '', dueTodayCount: 0 }, {});
  assert.equal(vocabDefault.element.dataset.studyPreset, 'memory-editorial');
  vocabDefault.destroy();
  const vocabMono = CiyuUI.createVocabularyView(
    { items: [], searchQuery: '', dueTodayCount: 0, typography: { preset: 'mono-focus', termSize: 15.5, bodySize: 13.5, lineHeight: 1.62 } },
    {}
  );
  assert.equal(vocabMono.element.dataset.studyPreset, 'mono-focus');
  vocabMono.destroy();

  // C9: ModelSettings.setEnglishSerif performs 0ms optimistic update, refreshes settings+lookup, and rolls back on error
  const settingsSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/settings-ui.js'), 'utf8');
  assert.ok(settingsSrc.includes('async setEnglishSerif(enabled)'), 'C9: setEnglishSerif helper exists for 0ms optimistic toggle');
  assert.ok(settingsSrc.includes("onToggleEnglishSerif: launch(enabled => this.setEnglishSerif(enabled))"), 'C9: onToggleEnglishSerif wired to setEnglishSerif');
});

test('Stage C10 [R12]: Async chunked export matches sync byte-for-byte, yields event loop, honors AbortSignal with 0 files written, and keeps same-day unique filenames', async () => {
  const env = loadBuiltPluginContext();
  const records = Array.from({ length: 240 }, (_, i) => ({
    term: `empirical_${i + 1}`,
    phonetic: 'ɪmˈpɪrɪkəl',
    partOfSpeech: 'adj.',
    meaningZh: `以观察或实验为依据的，实证的（第 ${i + 1} 条）`,
    roots: ['en- (进入)', 'peri (尝试)'],
    derivatives: ['empirically', 'empiricism'],
    sourceSentence: `Empirical evidence supports hypothesis ${i + 1}.`,
    date: '2026-12-17',
  }));

  // 1. Byte-for-byte equality for DOCX + progress emission
  const syncDocx = env.buildStudyDocx(records, { title: '词屿 · 生词本' });
  const docxProgress = [];
  const asyncDocx = await env.buildStudyDocxAsync(records, {
    title: '词屿 · 生词本',
    onProgress: p => docxProgress.push(p.percent),
  });
  assert.equal(Buffer.compare(Buffer.from(syncDocx), Buffer.from(asyncDocx)), 0, 'C10: async DOCX must match sync byte-for-byte');
  assert.ok(docxProgress.length >= 2 && docxProgress[docxProgress.length - 1] === 100, 'C10: DOCX must emit progress up to 100%');

  // 2. PDF & PPTX async builders produce valid headers & identical page/slide counts
  const pdfPages = await env.renderA4PdfJpegPagesAsync(records.slice(0, 24), { title: '词屿 · 生词本' });
  const pdfBuf = await env.buildPdfFromJpegPagesAsync(pdfPages);
  assert.equal(Buffer.from(pdfBuf.slice(0, 5)).toString('ascii'), '%PDF-', 'C10: async PDF must carry valid %PDF- header');
  assert.ok(pdfPages.length >= 2);

  const pptSlides = await env.renderPptSlidePngsAsync(records.slice(0, 12), { title: '词屿 · 生词本' });
  const pptxBuf = await env.buildPptxFromSlidePngsAsync(pptSlides);
  assert.equal(pptxBuf[0], 0x50);
  assert.equal(pptxBuf[1], 0x4b);
  assert.equal(pptSlides.length, 3, 'C10: 12 short records -> cover + 2 grid slides');

  // 3. Cancellation responds immediately & writes ZERO files to Vault
  const writtenFiles = new Map();
  const makeMockPlugin = () => ({
    settings: {},
    cards: records.slice(0, 30).map((r, i) => ({
      id: `c-${i}`, term: r.term, translation: r.meaningZh, pronunciation: r.phonetic, partOfSpeech: r.partOfSpeech, createdAt: '2026-12-17',
    })),
    app: {
      vault: {
        getAbstractFileByPath: p => writtenFiles.get(p) || null,
        adapter: {
          exists: async p => writtenFiles.has(p),
          mkdir: async () => {},
          writeBinary: async (p, data) => { writtenFiles.set(p, { path: p, size: data.byteLength }); },
        },
        createFolder: async () => {},
        createBinary: async (p, data) => { writtenFiles.set(p, { path: p, size: data.byteLength }); },
        modifyBinary: async (f, data) => { writtenFiles.set(f.path, { path: f.path, size: data.byteLength }); },
        create: async (p, text) => { writtenFiles.set(p, { path: p, size: text.length }); },
        modify: async (f, text) => { writtenFiles.set(f.path, { path: f.path, size: text.length }); },
      },
    },
  });

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => env.exportStudyDocument(makeMockPlugin(), { scope: 'vocabulary', format: 'docx', signal: ac.signal }),
    err => err && err.name === 'AbortError'
  );
  assert.equal(writtenFiles.size, 0, 'C10: aborted export must write ZERO files to Vault');

  // 4. Same-day duplicate export never overwrites existing file
  const p1 = await env.exportStudyDocument(makeMockPlugin(), { scope: 'vocabulary', format: 'docx' });
  const p2 = await env.exportStudyDocument(makeMockPlugin(), { scope: 'vocabulary', format: 'docx' });
  assert.notEqual(p1.path, p2.path, 'C10: same-day duplicate export must allocate unique filename');
  assert.ok(p2.path.endsWith('-2.docx'), `Expected -2.docx suffix, got ${p2.path}`);
  assert.equal(writtenFiles.size, 2);
});

test('Stage C1–C9: Production CSS <= 425 KB (target <= 415 KB) & real Chromium verification of Hybrid Visual Architecture + Serif + Edge Fade', () => {
  const { anchors } = require('../scripts/style-anchors.cjs');
  const distCss = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const bytes = Buffer.byteLength(distCss, 'utf8');
  assert.ok(bytes <= 415_000, `Stage C CSS target requires <= 415,000 B UTF-8 (got ${bytes} B)`);
  const parsed = transformSync(distCss, { loader: 'css', minify: false });
  assert.equal((parsed.warnings || []).length, 0, 'Stage C styles.css must have zero CSS syntax warnings');
  assert.equal((distCss.match(/!important/g) || []).length, 0);
  assert.equal((distCss.match(/:has\(/g) || []).length, 0);

  const chromeBin = findChrome({ requireBrowser: true });

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${distCss}
    body{margin:0;padding:0;background:#fff;}
  </style></head><body>
    <!-- Light C1-C8 probe (wide 720px) -->
    <div id="wideL" class="ciyu-ui cyu" style="width:720px;container-type:inline-size;container-name:ciyu-root;">
      <div id="searchL" class="ciyu-search-capsule"></div>
      <div id="paperL" class="ciyu-result-reading ciyu-result-reading--apple-paper">
        <h2 id="hwL" class="ciyu-headword">experience</h2>
        <div id="ctxSense" class="ciyu-sense-item ciyu-sense-item--context">经验</div>
        <div id="etymCard" class="ciyu-etym-card">
          <div id="etymRoot" class="ciyu-etym-brick ciyu-etym-brick--root"><span id="etymRootForm" class="ciyu-etym-brick-form">peri</span></div>
          <div id="etymPre" class="ciyu-etym-brick"><span id="preDot" class="ciyu-etym-role-dot ciyu-etym-role-dot--prefix"></span></div>
        </div>
      </div>
      <div class="ciyu-listening-view">
        <div id="audioBar" class="ciyu-audio-bar"></div>
        <ul class="ciyu-segment-list">
          <li id="segItem" class="ciyu-segment-item" data-active="true" data-has-sentences="true">
            <span id="spkA" class="ciyu-speaker-badge" data-role="a">女士</span>
            <button id="segBtn" class="ciyu-mini-btn ciyu-mini-btn--accent ciyu-seg-select-btn">已选本段</button>
            <div id="sentAct" class="ciyu-sentence-pair" data-active="true"><p class="ciyu-segment-en">Hello</p></div>
          </li>
        </ul>
      </div>
      <div id="examSec" class="ciyu-paper-section">
        <p id="dirBox" class="ciyu-directions-box">Directions: Read carefully.</p>
        <p id="proseW" class="ciyu-paper-prose">Well-designed academic reading environments balance typography.</p>
      </div>
      <div id="dockL" class="ciyu-floating-tab-dock"></div>
    </div>
    <!-- Dark C3 probe -->
    <div id="darkProbe" class="ciyu-ui cyu" data-theme="dark">
      <div class="ciyu-etym-card"><div id="etymRootD" class="ciyu-etym-brick ciyu-etym-brick--root"><span id="etymRootFormD" class="ciyu-etym-brick-form">fer</span></div></div>
    </div>
    <!-- C9 CET-6 Times New Roman probe (default active without requiring data-ciyu-serif="true") -->
    <div id="serifProbe" class="ciyu-ui cyu">
      <div class="ciyu-result-reading ciyu-result-reading--apple-paper">
        <h3 id="sHw" class="ciyu-headword">experience</h3>
        <h3 id="sHwSent" class="ciyu-headword ciyu-headword--sentence">Take advantage of opportunities</h3>
        <h3 id="sHwBi" class="ciyu-headword ciyu-headword--bilingual-title">双语对照 · 4 项</h3>
        <span id="sPh" class="ciyu-phonetic">/ɪkˈspɪriəns/</span>
        <span id="sZh" class="ciyu-sense-item">经验；经历</span>
        <p id="sHeroEnc" class="ciyu-hero-encounter-quote">He gained rich experience abroad.</p>
        <span id="sColl" class="ciyu-collocation-phrase">hands-on experience</span>
        <span id="sCog" class="ciyu-etym-cognate-word">experiment</span>
        <span id="sEtymForm" class="ciyu-etym-brick-form">peri</span>
        <strong id="sConf" class="ciyu-confusable-word">affect</strong>
        <p id="sEx" class="ciyu-example-en">Practical experience matters.</p>
      </div>
      <button id="sWotd" class="ciyu-wotd-word">resilience</button>
      <div class="ciyu-vocab-view" data-study-preset="memory-editorial" style="--ciyu-study-term-font: -apple-system, sans-serif">
        <button id="sVocab" class="ciyu-vocab-word">eloquent</button>
      </div>
      <div class="ciyu-vocab-view" data-study-preset="mono-focus" style="--ciyu-study-term-font: 'SF Mono', monospace">
        <button id="sVocabMono" class="ciyu-vocab-word">eloquent</button>
      </div>
      <div class="ciyu-archive-view" data-study-preset="memory-editorial" style="--ciyu-study-term-font: -apple-system, sans-serif">
        <button id="sArchive" class="ciyu-archive-word">pragmatic</button>
      </div>
      <h3 id="sFlash" class="ciyu-flashcard-word">subtle</h3>
      <p id="sProse" class="ciyu-paper-prose">Academic English prose.</p>
      <blockquote id="sDir" class="ciyu-directions-box">Directions: Read carefully.</blockquote>
      <p id="sStem" class="ciyu-question-stem">46. What does the author imply?</p>
      <div class="ciyu-question-card ${anchors.get('ciyu-question-card')}"><button class="ciyu-option-btn"><span id="sOptKey" class="ciyu-option-key ${anchors.get('ciyu-option-key')}">A)</span><span id="sOpt" class="ciyu-option-en">Innovation requires patience.</span></button></div>
      <p id="sSeg" class="ciyu-segment-en">Good evening, everyone.</p>
      <p id="sPcTrans" class="ciyu-pc-trans-en">China has made steady progress.</p>
      <div class="ciyu-serif-specimen">
        <span id="sSpecEn" class="ciyu-serif-specimen-en">Resilience</span>
        <span id="sSpecZh" class="ciyu-serif-specimen-zh">韧性</span>
      </div>
      <strong id="sPencil" class="ciyu-pencil-peek-word">alacrity</strong>
    </div>
    <div id="sansOptOutProbe" class="ciyu-ui cyu" data-ciyu-serif="false">
      <h3 id="sHwOff" class="ciyu-headword">experience</h3>
    </div>
    <!-- C8 Reduced Transparency Edge Fade disabled probe -->
    <div id="rtProbe" class="ciyu-ui cyu ciyu-reduced-transparency" data-reduced-transparency="true">
      <div class="ciyu-listening-view"><div id="audioBarRT" class="ciyu-audio-bar"></div></div>
      <div id="dockRT" class="ciyu-floating-tab-dock"></div>
    </div>
    <script>
      const cs = id => getComputedStyle(document.getElementById(id));
      const pcs = (id, pe) => getComputedStyle(document.getElementById(id), pe);
      document.title = JSON.stringify({
        paperBg: cs('paperL').backgroundColor,
        paperBlur: cs('paperL').backdropFilter,
        searchBlur: cs('searchL').backdropFilter,
        ctxRadius: cs('ctxSense').borderTopLeftRadius,
        ctxLeftW: cs('ctxSense').borderLeftWidth,
        etymShadow: cs('etymCard').boxShadow,
        etymBorderW: cs('etymCard').borderTopWidth,
        etymRootFormColL: cs('etymRootForm').color,
        etymRootFormFs: cs('etymRootForm').fontSize,
        etymRootRad: cs('etymRoot').borderTopLeftRadius,
        etymRootFormColD: cs('etymRootFormD').color,
        segBg: cs('segItem').backgroundColor,
        segShadow: cs('segItem').boxShadow,
        spkBg: cs('spkA').backgroundColor,
        spkDotW: pcs('spkA', '::before').width,
        segBtnBg: cs('segBtn').backgroundColor,
        sentLeftW: cs('sentAct').borderLeftWidth,
        sentScrollTop: cs('sentAct').scrollMarginTop,
        dirBg: cs('dirBox').backgroundColor,
        dirLeftW: cs('dirBox').borderLeftWidth,
        proseMaxW: cs('proseW').maxWidth,
        proseFs: cs('proseW').fontSize,
        audioFadeH: pcs('audioBar', '::after').height,
        audioFadePE: pcs('audioBar', '::after').pointerEvents,
        audioFadeRT: pcs('audioBarRT', '::after').display,
        dockFadeH: pcs('dockL', '::before').height,
        dockFadeRTImg: pcs('dockRT', '::before').backgroundImage,
        dockFadeRTBg: pcs('dockRT', '::before').backgroundColor,
        serifHw: cs('sHw').fontFamily,
        serifHwSent: cs('sHwSent').fontFamily,
        serifHwBi: cs('sHwBi').fontFamily,
        serifEx: cs('sEx').fontFamily,
        serifHeroEnc: cs('sHeroEnc').fontFamily,
        serifColl: cs('sColl').fontFamily,
        serifCog: cs('sCog').fontFamily,
        serifEtymForm: cs('sEtymForm').fontFamily,
        serifConf: cs('sConf').fontFamily,
        serifWotd: cs('sWotd').fontFamily,
        serifVocab: cs('sVocab').fontFamily,
        serifVocabMono: cs('sVocabMono').fontFamily,
        serifArchive: cs('sArchive').fontFamily,
        serifFlash: cs('sFlash').fontFamily,
        serifProse: cs('sProse').fontFamily,
        serifDir: cs('sDir').fontFamily,
        serifStem: cs('sStem').fontFamily,
        serifOptKey: cs('sOptKey').fontFamily,
        serifOpt: cs('sOpt').fontFamily,
        serifSeg: cs('sSeg').fontFamily,
        serifPcTrans: cs('sPcTrans').fontFamily,
        serifSpecEn: cs('sSpecEn').fontFamily,
        serifSpecZh: cs('sSpecZh').fontFamily,
        serifPencil: cs('sPencil').fontFamily,
        serifPh: cs('sPh').fontFamily,
        serifZh: cs('sZh').fontFamily,
        serifHwOff: cs('sHwOff').fontFamily,
      });
    </script>
  </body></html>`;

  const dumped = dumpChromeHtml(chromeBin, html);
  const m = /<title>([^<]+)<\/title>/.exec(dumped);
  assert.ok(m);
  const r = JSON.parse(m[1].replace(/&quot;/g, '"'));

  // C1 & C2
  assert.equal(r.paperBg, 'rgb(255, 255, 255)', 'C1: lookup paper is opaque #FFFFFF');
  assert.equal(r.paperBlur, 'none', 'C1: reading paper has zero persistent blur');
  assert.equal(r.searchBlur, 'none', 'C1: tier-2 search capsule has zero persistent blur');
  assert.equal(r.ctxRadius, '0px', 'C2: context sense de-boxed (radius 0)');
  assert.ok(parseFloat(r.ctxLeftW) >= 2 && parseFloat(r.ctxLeftW) <= 3, `C2: context sense uses 2.5px left accent bar (1x floor=2px, 2x=2.5px; got ${r.ctxLeftW})`);

  // C3 (V1 Etymology)
  assert.equal(r.etymShadow, 'none', 'C3 V1: etymology card has zero drop shadow');
  assert.ok(parseFloat(r.etymBorderW) > 0 && parseFloat(r.etymBorderW) <= 1, `C3 V1: etymology card keeps subtle 0.5px hairline border (1x snaps to 1px, 2x renders 0.5px; got ${r.etymBorderW})`);
  assert.equal(r.etymRootFormColL, 'rgb(139, 87, 0)', 'C3: light core root #8B5700');
  assert.equal(r.etymRootFormColD, 'rgb(249, 196, 107)', 'C3: dark core root #F9C46B');
  assert.equal(r.etymRootFormFs, '16px', 'C3: morpheme form 16px');
  assert.equal(r.etymRootRad, '10px', 'C3: core root 10px radius');

  // C4 (V2 Listening)
  assert.equal(r.segBg, 'rgba(0, 0, 0, 0)', 'C4: listening segment is transparent borderless');
  assert.equal(r.segShadow, 'none', 'C4: sentence-level active segment has zero dual highlight');
  assert.equal(r.spkBg, 'rgba(0, 0, 0, 0)', 'C4: speaker badge loses competing pill fill');
  assert.equal(r.spkDotW, '6px', 'C4: speaker badge renders 6px soft role dot');
  assert.equal(r.segBtnBg, 'rgba(0, 0, 0, 0)', 'C4: 已选本段 becomes quiet transparent text');
  assert.equal(r.sentLeftW, '3px', 'C4: sole 3px active sentence left bar');
  assert.ok(parseFloat(r.sentScrollTop) >= 150, `C4: active sentence scroll-margin-top clears sticky audio bar (got ${r.sentScrollTop})`);

  // C5 (V2 Exam Paper)
  assert.equal(r.dirBg, 'rgba(0, 0, 0, 0)', 'C5: Directions box removes gray card background');
  assert.equal(r.dirLeftW, '2px', 'C5: Directions keeps calm 2px left hairline');
  assert.equal(r.proseFs, '15.5px', 'C5: exam prose 15.5px');
  assert.ok(r.proseMaxW !== 'none' && parseFloat(r.proseMaxW) > 300, `C5: wide exam prose constrained to 70ch (got ${r.proseMaxW})`);

  // C8 (Edge Fade)
  assert.equal(r.audioFadeH, '22px', 'C8: sticky audio bar 22px ::after Edge Fade');
  assert.equal(r.audioFadePE, 'none', 'C8: Edge Fade strictly pointer-events: none');
  assert.equal(r.audioFadeRT, 'none', 'C8: audio Edge Fade disabled in reduced-transparency');
  assert.equal(r.dockFadeH, '122px', 'C8: wide dock ::before Edge Fade scales to 122px (~30px above dock)');
  assert.equal(r.dockFadeRTImg, 'none', 'C8: dock decorative gradient feathering disabled in reduced-transparency (replaced by solid opaque gutter)');
  assert.notEqual(r.dockFadeRTBg, 'rgba(0, 0, 0, 0)', 'C8: reduced-transparency dock gutter stays solid opaque to prevent text peeking underneath');

  // C9 (Optional English Serif — full coverage across all 7 views + popups + Settings specimen, while keeping Chinese/IPA/mono-focus intact)
  for (const [label, val] of [
    ['headword', r.serifHw],
    ['phrase/sentence headword', r.serifHwSent],
    ['English example', r.serifEx],
    ['hero encounter quote', r.serifHeroEnc],
    ['collocation phrase', r.serifColl],
    ['etymology cognate', r.serifCog],
    ['etymology root brick', r.serifEtymForm],
    ['confusable English word', r.serifConf],
    ['Word of the Day', r.serifWotd],
    ['Vocab word (default preset)', r.serifVocab],
    ['Archive word (default preset)', r.serifArchive],
    ['Flashcard word', r.serifFlash],
    ['exam prose', r.serifProse],
    ['exam Directions', r.serifDir],
    ['exam question stem', r.serifStem],
    ['exam option key', r.serifOptKey],
    ['exam option', r.serifOpt],
    ['listening transcript', r.serifSeg],
    ['companion translation EN', r.serifPcTrans],
    ['Settings live specimen EN', r.serifSpecEn],
    ['iPad Pencil peek word', r.serifPencil],
  ]) {
    assert.ok(/^"?Times New Roman"?/i.test(val), `C9: ${label} must lead with CET-6 Times New Roman (${val})`);
  }
  assert.ok(!/Times New Roman/i.test(r.serifHwOff), `C9: explicit data-ciyu-serif="false" reverts headword to sans-serif (${r.serifHwOff})`);
  assert.ok(/mono/i.test(r.serifPh), `C9: IPA phonetics stay monospace (${r.serifPh})`);
  assert.ok(/mono/i.test(r.serifVocabMono), `C9: Vocab mono-focus preset stays monospace (${r.serifVocabMono})`);
  assert.ok(!/Georgia|New York|Times New Roman|Noto Serif/i.test(r.serifZh), `C9: Chinese senses stay sans-serif (${r.serifZh})`);
  assert.ok(!/Georgia|New York|Times New Roman|Noto Serif/i.test(r.serifSpecZh), `C9: Settings specimen ZH stays sans-serif (${r.serifSpecZh})`);
  assert.ok(!/Georgia|New York|Times New Roman|Noto Serif/i.test(r.serifHwBi), `C9: Bilingual Chinese title stays sans-serif (${r.serifHwBi})`);
});

function exportVaultFixture() {
  const nodes = new Map();
  const files = new Map();
  function create(path, data) {
    assert.ok(!nodes.has(path), 'must not replace ' + path);
    const file = { path, stat: { mtime: 1, size: data.byteLength ?? data.length } };
    nodes.set(path, file);
    files.set(path, data);
    return file;
  }
  const vault = {
    getAbstractFileByPath: p => nodes.get(p) || null,
    readBinary: async file => files.get(file.path),
    read: async file => files.get(file.path),
    adapter: {
      exists: async p => nodes.has(p),
      list: async path => ({ files: [...files.keys()].filter(k => k.startsWith(path + '/')), folders: [] }),
      writeBinary: () => assert.fail('bypassed Vault.createBinary'),
    },
    createBinary: async (path, bytes) => create(path, bytes),
    create: async (path, text) => create(path, text),
    createFolder: async path => {
      assert.ok(!nodes.has(path));
      const folder = { path, get children() { return [...nodes.keys()].filter(k => k.startsWith(path + '/')); } };
      nodes.set(path, folder);
      return folder;
    },
    delete: async file => {
      assert.equal(file, nodes.get(file.path));
      assert.ok(!file.children?.length);
      nodes.delete(file.path);
      files.delete(file.path);
    },
  };
  const plugin = term => ({ app: { vault }, settings: {}, cards: [{ term, translation: '示例' }] });
  return { vault, files, nodes, plugin, create };
}

test('RED-001: distinct callers share the vault queue for DOCX, PDF, PPTX and photo albums', async () => {
  const env = loadBuiltPluginContext();
  const { inflateRawSync } = require('node:zlib');
  for (const format of ['docx', 'pdf', 'pptx', 'ppt-images']) {
    const { files, plugin } = exportVaultFixture();
    const jobs = Array.from({ length: 10 }, (_, i) => env.exportStudyDocument(plugin('term_' + i + '_end'), { format }));
    const results = await Promise.all(jobs);
    assert.equal(new Set(results.map(r => r.path)).size, jobs.length);
    if (format.startsWith('ppt')) assert.equal(new Set(results.map(r => r.photoFolder)).size, jobs.length);
    for (const [index, result] of results.entries()) {
      assert.ok(files.has(result.path));
      if (result.photoFolder) {
        const album = files.get(result.photoFolder + '/PPT照片相册.md');
        assert.ok(album.includes(result.photoFolder + '/slide-01.png'));
      }
      if (format !== 'docx') continue;
      const data = Buffer.from(files.get(result.path));
      let text = '';
      for (let offset = 0; data.readUInt32LE(offset) === 0x04034b50;) {
        const pos = offset + 30 + data.readUInt16LE(offset + 26) + data.readUInt16LE(offset + 28);
        const end = pos + data.readUInt32LE(offset + 18);
        const chunk = data.subarray(pos, end);
        text += data.readUInt16LE(offset + 8) === 8 ? inflateRawSync(chunk).toString() : chunk.toString();
        offset = end;
      }
      assert.ok(text.includes('term_' + index + '_end'));
    }
  }
});

test('RED-002: uncertain path never replaces an unindexed file, the next job can retry', async () => {
  const { exportStudyDocument } = loadBuiltPluginContext();
  const { vault, plugin, files } = exportVaultFixture();
  const run = () => exportStudyDocument(plugin('gamma'), { format: 'docx' });
  const { path } = await run();
  const original = files.get(path);
  const index = vault.getAbstractFileByPath;
  const exists = vault.adapter.exists;
  vault.getAbstractFileByPath = p => p === path ? null : index(p);
  for (const error of ['EIO', 'EACCES']) {
    vault.adapter.exists = async () => { throw Error(error); };
    await assert.rejects(run, new RegExp(error));
  }
  vault.adapter.exists = async () => undefined;
  await assert.rejects(run, /检查结果异常/);
  vault.adapter.exists = null;
  await assert.rejects(run, /无法确认/);
  assert.equal(files.size, 1);
  assert.equal(files.get(path), original);
  vault.adapter.exists = exists;
  assert.notEqual((await run()).path, path);
});

test('RED-003: abort during path check or after a PNG, roll back owned batch only, release queue', async () => {
  const { exportStudyDocument } = loadBuiltPluginContext();
  for (const format of ['docx', 'pdf', 'pptx', 'ppt-images']) {
    const { vault, plugin, files } = exportVaultFixture();
    const ac = new AbortController();
    const exists = vault.adapter.exists;
    vault.adapter.exists = async p => { ac.abort(); return exists(p); };
    await assert.rejects(exportStudyDocument(plugin('abort'), { format, signal: ac.signal }), { name: 'AbortError' });
    assert.equal(files.size, 0);
  }
  for (const mode of ['cancel', 'edit', 'album-error']) {
    const { vault, plugin, files, nodes } = exportVaultFixture();
    const ac = new AbortController();
    const binary = vault.createBinary, create = vault.create;
    vault.createBinary = async (path, bytes) => {
      const file = await binary(path, bytes);
      if (mode !== 'album-error') ac.abort();
      return file;
    };
    if (mode === 'edit') {
      const lookup = vault.getAbstractFileByPath;
      vault.getAbstractFileByPath = path => {
        const f = lookup(path);
        if (f && path.endsWith('.png')) f.stat.mtime++;
        return f;
      };
    }
    if (mode === 'album-error') vault.create = async () => { throw Error('album failed'); };
    await assert.rejects(exportStudyDocument(plugin('abort'), { format: 'pptx', signal: ac.signal }),
      mode === 'album-error' ? /album failed/ : { name: 'AbortError' });
    assert.equal(files.size, mode === 'edit' ? 1 : 0);
    if (mode !== 'edit') assert.ok(![...nodes.keys()].some(k => k.includes('PPT照片')));
    vault.create = create;
    vault.createBinary = binary;
    assert.ok((await exportStudyDocument(plugin('retry'), { format: 'pptx' })).path.endsWith('.pptx'));
  }
});


test('RED-001/003: queued abort is immediate and does not release the preceding writer', async () => {
  const { exportStudyDocument } = loadBuiltPluginContext();
  const { vault, plugin, files } = exportVaultFixture();
  const ac = new AbortController();
  const run = signal => exportStudyDocument(plugin('wait'), { format: 'docx', signal });
  const binary = vault.createBinary;
  vault.createBinary = undefined;
  await assert.rejects(run(), /安全创建/);
  let resume, entered;
  const gate = new Promise(r => { resume = r; });
  const writing = new Promise(r => { entered = r; });
  let active = 0;
  vault.createBinary = async (...args) => {
    assert.equal(++active, 1);
    entered();
    await gate;
    active--;
    return binary(...args);
  };
  const first = run();
  await writing;
  const cancelled = run(ac.signal);
  await new Promise(r => setImmediate(r));
  ac.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  const last = run();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(files.size, 0);
  resume();
  await Promise.all([first, last]);
  assert.equal(files.size, 2);
});


test('RE-02: rollback verifies contents, reports retained paths and never removes uncertain directories', async () => {
  const { exportStudyDocument } = loadBuiltPluginContext();
  for (const mode of ['same-size', 'missing', 'read-error', 'delete-error', 'changed-after-read', 'hidden-child', 'album']) {
    const { plugin, vault, files, nodes } = exportVaultFixture();
    const controller = new AbortController();
    const binary = vault.createBinary, create = vault.create;
    vault.createBinary = async (path, bytes) => {
      const file = await binary(path, bytes);
      if (mode === 'album') return file;
      controller.abort();
      if (mode === 'same-size') new Uint8Array(files.get(path))[0] ^= 1;
      if (mode === 'missing') nodes.delete(path);
      if (mode === 'read-error') vault.readBinary = async () => { throw Error('read failed'); };
      if (mode === 'delete-error') vault.delete = async () => { throw Error('delete failed'); };
      if (mode === 'changed-after-read') vault.readBinary = async () => {
        file.stat.mtime++;
        return bytes;
      };
      if (mode === 'hidden-child') vault.adapter.list = async () => ({ files: ['external'], folders: [] });
      return file;
    };
    vault.create = async (path, value) => {
      const file = await create(path, value);
      files.set(path, 'X' + value.slice(1));
      controller.abort();
      return file;
    };
    await assert.rejects(exportStudyDocument(plugin('a'), { format: 'pptx', signal: controller.signal }), err =>
      err.name === 'AbortError' && err.retainedPaths?.length > 0 && err.message.includes('PPT照片'));
    assert.equal(files.size, mode === 'hidden-child' ? 0 : 1, mode);
    assert.ok([...nodes.keys()].some(k => k.includes('PPT照片') && !k.endsWith('.png') && !k.endsWith('.md')));
    assert.ok((await exportStudyDocument(plugin('b'), { format: 'docx' })).path.endsWith('.docx'));
  }
});

test('RE-04: plugin lifetime and caller independently stop queued and pre-commit operations', async () => {
  const { exportStudyDocument } = loadBuiltPluginContext();
  const { getEventListeners } = require('node:events');
  for (const mode of ['pre', 'queue', 'path', 'path-no-caller', 'caller', 'committed']) {
    const { plugin, vault, files } = exportVaultFixture();
    const p = plugin('word');
    const life = p.lifecycle = new AbortController();
    const caller = new AbortController();
    const options = { format: 'docx', signal: mode === 'path-no-caller' ? undefined : caller.signal };
    const exists = vault.adapter.exists, create = vault.createBinary;
    let unblock, started;
    const blocked = new Promise(resolve => { unblock = resolve; });
    const ready = new Promise(resolve => { started = resolve; });
    vault.adapter.exists = async path => {
      if (path.endsWith('.docx')) {
        if (mode.startsWith('path')) life.abort();
        if (mode === 'caller') caller.abort();
        if (mode === 'queue') { started(); await blocked; }
      }
      return exists(path);
    };
    vault.createBinary = async (...args) => {
      const file = await create(...args);
      if (mode === 'committed') life.abort();
      return file;
    };
    if (mode === 'pre') life.abort();
    const first = mode === 'queue' ? exportStudyDocument(plugin('first'), { format: 'docx' }) : null;
    if (first) await ready;
    const op = exportStudyDocument(p, options);
    if (first) { await new Promise(resolve => setImmediate(resolve)); life.abort(); }
    if (mode === 'committed') assert.ok((await op).path.endsWith('.docx'));
    else await assert.rejects(op, { name: 'AbortError' });
    assert.equal(files.size, mode === 'committed' ? 1 : 0, mode);
    for (const signal of [life.signal, caller.signal]) assert.equal(getEventListeners(signal, 'abort').length, 0);
    unblock();
    if (first) await first;
    assert.ok((await exportStudyDocument(plugin('next'), { format: 'docx' })).path.endsWith('.docx'));
  }
});

test('NEW-004: a create can commit and then reject; never remove its target or hide its path', async () => {
  for (const sync of [true,false]) for (const suffix of ['slide-02.png', 'PPT照片相册.md', '.pptx', '.docx', '.pdf']) {
    const { ctx, doc, CiyuUI, notifications, exportStudyDocument } = loadBuiltPluginContext();
    const { vault, plugin, files, create } = exportVaultFixture();
    const p = plugin('a');
    const created = [];
    let suspect;
    for (const method of ['createBinary', 'create']) {
      const write = (path, payload) => {
        const file = create(path, payload);
        created.push(path);
        if (path.endsWith(suffix)) {
          suspect = path;
          throw new Error('lost acknowledgement');
        }
        return file;
      };
      vault[method] = sync ? write : async (...args) => write(...args);
    }
    const format = suffix === '.docx' || suffix === '.pdf' ? suffix.slice(1) : 'pptx';
    const failure = await exportStudyDocument(p, { format }).then(() => null, err => err);
    assert.ok(suspect && failure?.retainedPaths.includes(suspect), suffix);
    assert.equal(failure.retainedPaths.filter(path => path === suspect).length, 1);
    assert.deepEqual([...files.keys()], [suspect], created.join(', '));
    assert.ok(failure.message.includes(suspect));
    ctx.failure = failure;
    // Exercise both the in-app toast and Obsidian fallback.
    try {
      vm.runInContext('reportError(failure)', ctx);
      assert.ok(doc.body.querySelector('.ciyu-sonner-text')?.textContent.includes(suspect), suffix);
    } finally {
      CiyuUI.destroyCiyuToasts();
    }
    doc.body = null;
    vm.runInContext('reportError(failure)', ctx);
    assert.ok(notifications.some(msg => msg.includes(suspect)), suffix);
  }
});

test('NEW-004: uncertain path is reported on failed probe but not on confirmed absence', async () => {
  for (const unavailable of [true, false]) {
    const { exportStudyDocument } = loadBuiltPluginContext();
    const { vault, plugin } = exportVaultFixture();
    let target;
    vault.createBinary = path => {
      target = path;
      if (unavailable) vault.adapter.exists = async () => { throw Error('offline'); };
      throw Error('create rejected');
    };
    const failure = await exportStudyDocument(plugin('b'), { format: 'docx' }).catch(err => err);
    assert.ok(target);
    assert.equal(Boolean(failure.retainedPaths?.includes(target)), unavailable);
  }
});

test('NEW-005: WebCrypto retains fixed-size proofs, checks length, rejects same-stat mutation and releases queue', async () => {
  const { ctx, exportStudyDocument } = loadBuiltPluginContext();
  ctx.crypto = globalThis.crypto;
  const proofs = ctx.proofs = [];
  vm.runInContext('const record = rememberExport; rememberExport = (...args) => { record(...args); proofs.push(args[0].created.at(-1)); };', ctx);
  for (const change of ['none','first','last','length']) {
    proofs.length = 0;
    const { vault, files, plugin } = exportVaultFixture();
    const ac = new AbortController(), create = vault.createBinary;
    vault.createBinary = async (path, bytes) => {
      const file = await create(path, bytes);
      if (change === 'length') files.set(path, bytes.slice(1));
      if (change === 'first' || change === 'last') new Uint8Array(bytes)[change === 'first' ? 0 : bytes.byteLength - 1] ^= 1;
      ac.abort();
      return file;
    };
    await assert.rejects(exportStudyDocument(plugin('c'), { format:'pptx', signal:ac.signal }), { name:'AbortError' });
    const proof = proofs.find(e => e.path.endsWith('.png')).expected;
    assert.equal(proof.digest.byteLength, 32);
    assert.equal(proof.digest.buffer.byteLength, 32);
    assert.deepEqual(Object.keys(proof).sort(), ['digest','expectedByteLength']);
    assert.ok(proof.expectedByteLength > 0);
    assert.equal(files.size, change === 'none' ? 0 : 1, change);
    vault.createBinary = create;
    assert.ok((await exportStudyDocument(plugin('retry'), { format:'docx' })).path.endsWith('.docx'));
  }
});

test('CROSS-007: rollback rechecks data after snapshot and releases scoped vault listeners', async () => {
  for (const mode of ['silent','event','stable']) {
    const { ctx, exportStudyDocument }=loadBuiltPluginContext();
    ctx.crypto=globalThis.crypto;
    const { vault,plugin,files }=exportVaultFixture();
    const hooks=new Map(), ac=new AbortController();
    vault.on=(key,fn)=>{ hooks.set(key,fn); return key; };
    vault.offref=ref=>hooks.delete(ref);
    const create=vault.createBinary;
    vault.createBinary=async (...args)=>{const file=await create(...args);ac.abort();return file;};
    let reads=0;
    vault.readBinary=async file=>{
      const snapshot=files.get(file.path).slice(0);
      if (++reads===1) queueMicrotask(()=>{
        if (mode==='event') hooks.get('modify')(file);
        if (mode==='silent') new Uint8Array(files.get(file.path))[0]^=1;
      });
      return snapshot;
    };
    await assert.rejects(exportStudyDocument(plugin('apple'),{format:'pptx',signal:ac.signal}),e=>
      e.name==='AbortError' && (mode==='stable'||e.retainedPaths.some(p=>p.endsWith('.png'))));
    assert.equal(files.size, mode==='stable'?0:1);
    assert.equal(hooks.size,0);
  }
});

test('CROSS-004/013: editor-first archive DOCX, no silent partial export, cancel after first read', async () => {
  for (const mode of ['editor','offline','abort']) {
    const { exportStudyDocument,ctx }=loadBuiltPluginContext();
    const {plugin,vault,files}=exportVaultFixture();
    const appPlugin=plugin('archive');
    const docs=Array.from({length:8},(_,i)=>({path:'day'+i+'.md',basename:'day'+i}));
    appPlugin.archiveFiles=()=>docs;
    const ac=new AbortController();
    let reads=0;
    if (mode==='editor') appPlugin.app.workspace={getLeavesOfType:()=>[{view:{
      file:docs[0], getMode:()=>'source', editor:{getValue:()=>'## unsavedTERM\n新释义\n'},
    }}]};
    vault.cachedRead=async f=>{
      reads++;
      if (mode==='offline' && f===docs[2]) throw Error('offline');
      if (mode==='abort') ac.abort();
      return '## '+f.basename+'TERM\n示例\n';
    };
    const task=exportStudyDocument(appPlugin,{format:'docx',scope:'archive',signal:ac.signal});
    if (mode==='editor') {
      const result=await task;
      assert.equal(result.count,8);
      ctx.bytes=files.get(result.path);
      const text=vm.runInContext('extractTextFromDocxBytes(new Uint8Array(bytes)).text',ctx);
      assert.ok(text.includes('unsavedTERM')&&!text.includes('day0TERM'));
      assert.equal(reads,7);
    } else {
      await assert.rejects(task,mode==='offline'?/day2\.md/:{name:'AbortError'});
      assert.equal(files.size,0);
      assert.equal(reads,mode==='abort'?1:3);
    }
  }
});

test('OPT-B1: Blob ZIP keeps identical bytes and never materializes the archive during cancelled photo writes',async()=>{
  const {ctx,exportStudyDocument,buildPptxFromSlidePngs}=loadBuiltPluginContext();
  const real=ctx.document.createElement.bind(ctx.document);
  const pixels=Uint8Array.from([137,80,78,71,13,10,26,10,1,2,3]);
  let archiveReads=0;
  class TrackBlob extends Blob {
    async arrayBuffer(){archiveReads++;return super.arrayBuffer()}
  }
  ctx.Blob=TrackBlob;
  ctx.document.createElement=name=>{
    const element=real(name);
    if(name==='canvas')element.toBlob=cb=>queueMicrotask(()=>cb(new Blob([pixels])));
    return element;
  };
  const {plugin,vault,files}=exportVaultFixture();
  const ac=new AbortController();
  const create=vault.createBinary;
  vault.createBinary=async(...args)=>{const f=await create(...args);ac.abort();return f;};
  await assert.rejects(exportStudyDocument(plugin('abort'),{format:'pptx',signal:ac.signal}),{name:'AbortError'});
  assert.equal(archiveReads,0);
  assert.equal(files.size,0);
  vault.createBinary=create;
  const result=await exportStudyDocument(plugin('ok'),{format:'pptx'});
  assert.equal(archiveReads,1);
  const photos=[...files.entries()].filter(([p])=>p.endsWith('.png'));
  assert.equal(photos.length,result.photoCount);
  const expected=buildPptxFromSlidePngs(photos.map(()=>pixels));
  assert.deepEqual(Buffer.from(files.get(result.path)),Buffer.from(expected));
  for(const [,data] of photos)assert.deepEqual(new Uint8Array(data),pixels);
});

test('OPT-B2: a deferred archive read failure unwinds photos and index, then permits retry',async()=>{
  const {ctx,exportStudyDocument}=loadBuiltPluginContext();
  const real=ctx.document.createElement.bind(ctx.document);
  ctx.Blob=class extends Blob {async arrayBuffer(){throw Error('archive unavailable')}};
  ctx.document.createElement=name=>{
    const element=real(name);
    if(name==='canvas')element.toBlob=cb=>queueMicrotask(()=>cb(new Blob(['slide'])));
    return element;
  };
  const {plugin,files}=exportVaultFixture();
  await assert.rejects(exportStudyDocument(plugin('a'),{format:'pptx'}),/archive unavailable/);
  assert.equal(files.size,0);
  ctx.Blob=Blob;
  const result=await exportStudyDocument(plugin('b'),{format:'pptx'});
  assert.ok(files.has(result.path));
});

test('LISTENING-SCROLL-03: real Chromium verifies 0px scroll jump when clicking listening options across wide, sidebar, graded, and fallback scrollers', () => {
  const { extractPublishedUi } = require('../scripts/visual/fixture-loader.cjs');
  const distJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const distCss = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const uiBundle = extractPublishedUi(distJs);
  const chromeBin = findChrome({ requireBrowser: true });

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;height:100%;overflow:hidden;font-family:-apple-system,sans-serif;}
    :root{--background-primary:#fff;--background-secondary:#f2f2f7;--text-normal:#1c1c1e;--text-muted:#636366;--text-faint:#8e8e93;}
    .workspace-leaf-content{display:flex;flex-direction:column;height:720px;overflow:hidden;}
    .workspace-leaf-content>.view-content{flex:1 1 0;min-height:0;height:100%;overflow:auto;}
    ${distCss}
  </style></head><body class="theme-light"><div id="stage"></div>
  <script>${uiBundle}</script>
  <script>
    function makeGroups() {
      const qs = [];
      for (let i = 1; i <= 5; i++) {
        qs.push({
          number: i, blockId: 'q-' + i,
          stem: 'Question ' + i + ': What does the speaker mainly emphasize about urban policy?',
          options: [
            { key: 'A', text: 'Expanding regional commuter rail lines before building highway lanes.' },
            { key: 'B', text: 'Retrofitting historic neighborhoods with climate-resilient drainage systems.' },
            { key: 'C', text: 'Offering targeted subsidies to small local grocery cooperatives.' },
            { key: 'D', text: 'Measuring air quality changes across multiple metropolitan districts.' },
          ],
          answerKey: 'B', selectedKey: undefined, explanation: 'Explanation ' + i,
        });
      }
      const segs = [];
      for (let s = 1; s <= 8; s++) {
        segs.push({
          id: 'seg-' + s, speaker: s % 2 ? 'Woman' : 'Man', speakerRole: s % 2 ? 'a' : 'b',
          timeLabel: '00:' + String(s * 10).padStart(2, '0'),
          textEn: 'Segment ' + s + ' long realistic CET-6 listening dialogue transcript text for scrolling measurement.',
          translationZh: '第 ' + s + ' 句中文对照译文，用于验证双栏精听滚动位置稳定性。',
          startSec: s * 10, endSec: s * 10 + 9, sentences: [],
        });
      }
      return [{
        id: 'g-a1', section: 'A', sectionLabel: 'Section A', title: 'Conversation 1',
        questionRange: 'Q1–Q5', directions: 'Directions test.', startSec: 10, endSec: 120,
        hasTimestamps: true, timestampLevel: 'paragraph', segments: segs, questions: qs,
      }];
    }
    function runCase(name, shellHtml, scrollerSel, propsOverrides) {
      const stage = document.getElementById('stage');
      stage.innerHTML = shellHtml;
      const host = stage.querySelector('.mount-target');
      const scroller = stage.querySelector(scrollerSel);
      let state = Object.assign({
        examLevel: 'cet6', paperId: '202606-1', paperTitle: '2026-06 #1',
        isWideOpen: true, companionRole: 'questions-only',
        availablePapers: [{ id: '202606-1', title: '2026-06 #1', session: '2026-06', imported: true, hasAudio: true }],
        activeSection: 'A', activeGroupId: 'g-a1', groups: makeGroups(),
        selfCheck: { checkedGroupIds: [], fullSubmitted: false },
        transcriptMode: 'bilingual', hideChineseInBilingual: false, followHighlight: true,
        narrowPane: 'questions', audioState: 'ready', sourceAudioUrl: 'https://example.edu.cn/a.mp3',
        transcriptVerified: true, playing: false, currentTimeSec: 15, durationSec: 120,
        playbackRate: 1, activeSegmentId: 'seg-1', mistakeByQuestion: {}, answersExpanded: false,
        fullExamMode: false, fullExamFinished: false,
      }, propsOverrides);
      const handle = CiyuUI.createListeningIntensiveView(state, {
        onSelectOption(qNo, key) {
          for (const g of state.groups) for (const q of g.questions) if (q.number === qNo) q.selectedKey = key;
          state = { ...state, groups: state.groups.map(g => ({ ...g, questions: g.questions.map(q => ({ ...q })) })) };
          handle.update(state);
        },
      });
      host.appendChild(handle.element);
      const q5Btn = host.querySelector('[data-q-no="5"][data-opt-key="B"]');
      q5Btn.scrollIntoView({ block: 'center', behavior: 'auto' });
      const before = scroller.scrollTop;
      q5Btn.click();
      const after = scroller.scrollTop;
      const pressed = host.querySelector('[data-q-no="5"][data-opt-key="B"]')?.getAttribute('aria-pressed');
      handle.destroy();
      return { name, before, after, drift: after - before, pressed };
    }
    const wideShell = '<div class="workspace-leaf-content" data-type="ciyu-cet6-workspace" style="width:1200px"><div class="view-content ciyu-view-host"><div class="ciyu-ui cyu ciyu-wide-study-shell"><div class="ciyu-wide-study-header"><h1>六级</h1></div><div class="ciyu-wide-study-body mount-target"></div></div></div></div>';
    const sideShell = '<div class="workspace-leaf-content" data-type="ciyu-study" style="width:360px"><div class="view-content ciyu-view-host"><div class="ciyu-ui cyu ciyu-sidebar" style="height:720px;display:flex;flex-direction:column"><div class="ciyu-sidebar-body mount-target" style="flex:1;min-height:0;overflow-y:auto"></div></div></div></div>';
    const fallbackShell = '<div class="workspace-leaf-content" style="width:1200px"><div class="view-content" style="height:720px;overflow-y:auto"><div class="ciyu-ui cyu"><div class="mount-target"></div></div></div></div>';
    const out = [
      runCase('wide-questions-only', wideShell, '.ciyu-wide-study-body', { companionRole: 'questions-only' }),
      runCase('wide-full-bilingual', wideShell, '.ciyu-wide-study-body', { companionRole: 'full' }),
      runCase('sidebar-narrow-360', sideShell, '.ciyu-sidebar-body', { isWideOpen: false, companionRole: 'full', narrowPane: 'questions' }),
      runCase('wide-graded-rebuild', wideShell, '.ciyu-wide-study-body', { companionRole: 'questions-only', selfCheck: { checkedGroupIds: ['g-a1'], fullSubmitted: false } }),
      runCase('fallback-view-content', fallbackShell, '.view-content', { companionRole: 'full' }),
    ];
    document.title = JSON.stringify(out);
  </script></body></html>`;

  const domOut = dumpChromeHtml(chromeBin, html, { prefix: 'ciyu-listening-scroll-' });
  const m = domOut.match(/<title>([\s\S]*?)<\/title>/);
  assert.ok(m, 'Chrome probe must serialize listening scroll results into <title>');
  const rows = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  assert.equal(rows.length, 5);
  for (const row of rows) {
    assert.ok(row.before > 300, `${row.name}: expected scrolled down before click (got ${row.before})`);
    assert.equal(row.after, row.before, `${row.name}: scrollTop jumped from ${row.before} to ${row.after} (drift ${row.drift})`);
    assert.equal(row.pressed, 'true', `${row.name}: clicked option must be marked aria-pressed=true`);
  }
});

test('LISTENING-MODE-STABLE-02 (Real Chromium): transcript mode segmented bar maintains 0px (x, y, stickyHeight) drift across blind/en/bilingual at wrap boundary widths', () => {
  const { extractPublishedUi } = require('../scripts/visual/fixture-loader.cjs');
  const chromeBin = findChrome({ requireBrowser: true });
  const mainJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const shippingCss = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const uiBundle = extractPublishedUi(mainJs);

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
    :root { --background-primary: #ffffff; --background-secondary: #f2f2f7; --text-normal: #1c1c1e; --text-muted: #636366; --text-faint: #8e8e93; }
  </style><style id="ciyu-css"></style></head><body class="theme-light"><div id="stage"></div><script>
    document.getElementById('ciyu-css').textContent = ${JSON.stringify(shippingCss)};
  </script><script>${uiBundle}</script><script>
    function makeGroups() {
      const segs = [];
      for (let s = 1; s <= 6; s++) {
        segs.push({
          id: 'seg-' + s, speaker: s % 2 ? 'Woman' : 'Man', speakerRole: s % 2 ? 'a' : 'b',
          timeLabel: '00:' + String(s * 10).padStart(2, '0'),
          textEn: 'Segment ' + s + ' realistic CET-6 dialogue sentence for header stability probe.',
          translationZh: '第 ' + s + ' 段中文译文，用于检测模式切换栏零像素位移。',
          startSec: s * 10, endSec: s * 10 + 9,
          sentences: [{ id: 'sn-' + s, timeLabel: '00:00', en: 'Realistic sentence ' + s + '.', zh: '测试译文 ' + s + '。', startSec: s * 10, endSec: s * 10 + 9 }],
        });
      }
      return [{
        id: 'g-a1', section: 'A', sectionLabel: 'Section A', title: 'Conversation 1',
        questionRange: 'Q1–Q2', directions: 'Directions.', startSec: 10, endSec: 90,
        hasTimestamps: true, timestampLevel: 'sentence', segments: segs,
        questions: [{ number: 1, blockId: 'q1', stem: 'Q1', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], answerKey: 'A' }],
      }];
    }
    function probeCase(name, width, companionRole) {
      const stage = document.getElementById('stage');
      stage.innerHTML = companionRole === 'transcript-only'
        ? '<div class="workspace-leaf-content" data-type="ciyu-study" style="width:' + width + 'px;height:720px;display:flex;flex-direction:column;overflow:hidden"><div class="view-content ciyu-view-host" style="flex:1;min-height:0"><div class="ciyu-ui cyu ciyu-sidebar" style="height:100%;display:flex;flex-direction:column"><div class="ciyu-sidebar-body mount-target" style="flex:1;min-height:0;overflow-y:auto"></div></div></div></div>'
        : '<div class="workspace-leaf-content" data-type="ciyu-cet6-workspace" style="width:' + width + 'px;height:720px;display:flex;flex-direction:column;overflow:hidden"><div class="view-content ciyu-view-host" style="flex:1;min-height:0"><div class="ciyu-ui cyu ciyu-wide-study-shell"><div class="ciyu-wide-study-header"><h1>六级</h1></div><div class="ciyu-wide-study-body mount-target"></div></div></div></div>';
      const host = stage.querySelector('.mount-target');
      let state = {
        examLevel: 'cet6', paperId: '202606-1', paperTitle: '2026-06 #1',
        isWideOpen: companionRole === 'transcript-only', companionRole,
        availablePapers: [{ id: '202606-1', title: '2026-06 #1', session: '2026-06', imported: true, hasAudio: true }],
        activeSection: 'A', activeGroupId: 'g-a1', groups: makeGroups(),
        selfCheck: { checkedGroupIds: [], fullSubmitted: false },
        transcriptMode: 'blind', hideChineseInBilingual: false, followHighlight: true,
        audioAlignmentStatus: 'aligned', narrowPane: 'bilingual', audioState: 'ready',
        sourceAudioUrl: 'https://example.edu.cn/a.mp3', transcriptSourceLabel: '南京大学六级历年真题自测库',
        transcriptVerified: true, playing: false, currentTimeSec: 15, durationSec: 90,
        playbackRate: 1, activeSegmentId: 'seg-1', activeSentenceId: 'sn-1', mistakeByQuestion: {},
        answersExpanded: false, fullExamMode: false, fullExamFinished: false,
      };
      const handle = CiyuUI.createListeningIntensiveView(state, {
        onChangeTranscriptMode(mode) {
          state = { ...state, transcriptMode: mode, narrowPane: mode === 'blind' ? 'questions' : mode };
          handle.update(state);
        },
      });
      host.appendChild(handle.element);
      const sticky0 = host.querySelector('.ciyu-transcript-sticky-head');
      const seg0 = host.querySelector('.ciyu-listening-mode-seg');
      const measure = () => {
        const sr = seg0.getBoundingClientRect();
        const hr = sticky0.getBoundingClientRect();
        return {
          x: Math.round(sr.left), y: Math.round(sr.top), w: Math.round(sr.width), h: Math.round(sr.height),
          stickyH: Math.round(hr.height),
          sameDom: host.querySelector('.ciyu-transcript-sticky-head') === sticky0 && host.querySelector('.ciyu-listening-mode-seg') === seg0,
        };
      };
      const seq = [measure()];
      for (const mode of ['en', 'bilingual', 'blind', 'bilingual', 'en']) {
        state = { ...state, transcriptMode: mode, narrowPane: mode === 'blind' ? 'questions' : mode };
        handle.update(state);
        seq.push(measure());
      }
      handle.destroy();
      const base = seq[0];
      return {
        name,
        base,
        maxDx: Math.max(...seq.map(m => Math.abs(m.x - base.x))),
        maxDy: Math.max(...seq.map(m => Math.abs(m.y - base.y))),
        maxDw: Math.max(...seq.map(m => Math.abs(m.w - base.w))),
        maxDh: Math.max(...seq.map(m => Math.abs(m.stickyH - base.stickyH))),
        allSameDom: seq.every(m => m.sameDom),
      };
    }
    document.title = JSON.stringify([
      probeCase('wide-880', 880, 'full'),
      probeCase('wide-960', 960, 'full'),
      probeCase('wide-1040', 1040, 'full'),
      probeCase('sidebar-360', 360, 'transcript-only'),
      probeCase('sidebar-440', 440, 'transcript-only'),
      probeCase('sidebar-500', 500, 'transcript-only'),
    ]);
  </script></body></html>`;

  const domOut = dumpChromeHtml(chromeBin, html, { prefix: 'ciyu-mode-stable-' });
  const m = domOut.match(/<title>([\s\S]*?)<\/title>/);
  assert.ok(m, 'Chrome probe must serialize transcript mode stability results');
  const rows = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  assert.equal(rows.length, 6);
  for (const row of rows) {
    assert.equal(row.allSameDom, true, `${row.name}: sticky header and mode segmented bar DOM must not remount`);
    assert.equal(row.maxDx, 0, `${row.name}: expected 0px horizontal shift on mode switch (got ${row.maxDx}px)`);
    assert.equal(row.maxDy, 0, `${row.name}: expected 0px vertical shift on mode switch (got ${row.maxDy}px)`);
    assert.equal(row.maxDw, 0, `${row.name}: expected 0px segmented width change (got ${row.maxDw}px)`);
    assert.equal(row.maxDh, 0, `${row.name}: expected 0px sticky header height change (got ${row.maxDh}px)`);
  }
});
