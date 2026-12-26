'use strict';

/**
 * 阶段 B 专项回归测试套件（B1–B10）：
 * - B1 (R13): 词性去胶囊化（12px 等宽斜体透明无框，浅色 #5C5C62 / 深色 #B6B6BE）
 * - B2 (R14): 259/260/261/279/299/300/319/320/321/339/340/341px 十二档容器宽度零截断与 >=12px 字号
 * - B3 (R03 / R04): Alpha 合成真实 WCAG 对比度 >= 4.5:1、双前景色决策、#0A62CC 主 CTA、自定义主题无破坏对比度预警
 * - B4 (R02 / R08): 自定义主题降透 100% 实色背景 + 减弱动态下结果页签零过渡与 :active 零缩放
 * - B5 (R07 / R09): ResultCard / SegmentedNav 完整 WAI-ARIA 页签 roving tabindex + Arrow/Home/End + 工具按钮聚焦 opacity: 1
 * - B6 (R15): 动态数字全覆盖 tabular-nums
 * - B7 / B8 / B9 (R10): 同心圆角（24/8/16、16/4/12、20/8/12）、深色顶光体系、桌面 12–16px / iPad 8–12px / 降透 0px 自适应模糊预算
 * - B10: Stage B CSS 硬门禁 <= 415,000 B、零语法警告、零禁止规则
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { dumpChromeHtml, findChrome } = require('../scripts/chrome-probe.cjs');
const { transformSync } = require('esbuild');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function loadBuiltCiyuUIWithMockDom(options = {}) {
  const isCoarse = Boolean(options.coarse);
  class FakeClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _sync(str) { this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean)); }
    add(...cls) { for (const c of cls) if (c) this._set.add(c); }
    remove(...cls) { for (const c of cls) this._set.delete(c); }
    contains(c) { return this._set.has(c); }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c); else this._set.delete(c);
      return next;
    }
    toString() { return [...this._set].join(' '); }
  }
  class FakeStyle {
    constructor() { this._props = Object.create(null); }
    setProperty(k, v) { if (v === '' || v == null) delete this._props[k]; else this._props[k] = String(v); }
    removeProperty(k) { delete this._props[k]; }
    getPropertyValue(k) { return this._props[k] || ''; }
  }
  const camelToAttr = (k) => 'data-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
  class FakeEl {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.ownerDocument = doc;
      this.parentNode = null;
      this.children = [];
      this._attrs = Object.create(null);
      this._listeners = new Map();
      this.classList = new FakeClassList(this);
      this.style = new FakeStyle();
      this.hidden = false;
      this.textContent = '';
      this.tabIndex = 0;
      this.dataset = new Proxy({}, {
        get: (_, p) => (typeof p === 'string' ? this._attrs[camelToAttr(p)] : undefined),
        set: (_, p, v) => { if (typeof p === 'string') this._attrs[camelToAttr(p)] = String(v); return true; },
        deleteProperty: (_, p) => { if (typeof p === 'string') delete this._attrs[camelToAttr(p)]; return true; },
      });
    }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._sync(v); }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = String(v); }
    get isConnected() {
      let c = this;
      while (c) { if (c === this.ownerDocument.body) return true; c = c.parentNode; }
      return false;
    }
    setAttribute(k, v) { this._attrs[k] = String(v); if (k === 'class') this.classList._sync(v); }
    getAttribute(k) { return k === 'class' ? this.className : (k in this._attrs ? this._attrs[k] : null); }
    removeAttribute(k) { delete this._attrs[k]; }
    appendChild(ch) { if (ch.parentNode) ch.remove(); ch.parentNode = this; this.children.push(ch); return ch; }
    append(...ns) { for (const n of ns) if (n && typeof n !== 'string') this.appendChild(n); }
    replaceChildren(...ns) { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...ns); }
    remove() { if (!this.parentNode) return; const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); this.parentNode = null; }
    addEventListener(t, fn) { if (!this._listeners.has(t)) this._listeners.set(t, new Set()); this._listeners.get(t).add(fn); }
    removeEventListener(t, fn) { this._listeners.get(t)?.delete(fn); }
    dispatchEvent(ev) {
      ev.target = ev.target || this;
      for (const fn of [...(this._listeners.get(ev.type) || [])]) fn(ev);
      return !ev.defaultPrevented;
    }
    focus() { this.ownerDocument.activeElement = this; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 320, bottom: 40, width: 320, height: 40 }; }
    matches(sel) {
      for (const p of sel.split(',').map(s => s.trim())) {
        let ok = true;
        for (const m of p.matchAll(/\.([A-Za-z0-9_-]+)/g)) if (!this.classList.contains(m[1])) { ok = false; break; }
        if (!ok) continue;
        for (const m of p.matchAll(/\[([a-z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]/gi)) {
          const val = this.getAttribute(m[1]);
          if (val === null || (m[2] !== undefined && val !== m[2])) { ok = false; break; }
        }
        if (!ok) continue;
        const idM = /#([A-Za-z0-9_-]+)/.exec(p);
        if (idM && this.id !== idM[1]) continue;
        return true;
      }
      return false;
    }
    closest(sel) { let c = this; while (c && c.nodeType === 1) { if (c.matches(sel)) return c; c = c.parentNode; } return null; }
    querySelectorAll(sel) {
      const out = [];
      const walk = n => { for (const c of n.children) if (c.nodeType === 1) { if (c.matches(sel)) out.push(c); walk(c); } };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  const doc = {
    activeElement: null,
    createElement: (t) => new FakeEl(t, doc),
    createElementNS: (_, t) => new FakeEl(t, doc),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), parentNode: null, remove() {} }),
    getElementById: (id) => doc.body.querySelector(`#${id}`),
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = new FakeEl('html', doc);
  doc.body = new FakeEl('body', doc);
  doc.body.classList.add('is-desktop');
  doc.documentElement.appendChild(doc.body);
  const win = {
    chrome: {},
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: (q) => ({
      media: q,
      matches: q === '(pointer: coarse)' ? isCoarse : false,
      addEventListener() {},
      removeEventListener() {},
    }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (cb) => { cb(16); return 1; },
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
  };
  doc.defaultView = win;

  const mainJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const mod = { exports: {} };
  const fakeObsidian = {
    Plugin: class {}, ItemView: class {}, PluginSettingTab: class {}, Modal: class {},
    FuzzySuggestModal: class {}, MarkdownView: class {}, Setting: class {}, Notice: class {},
    TFile: class {}, TFolder: class {}, Menu: class {},
    Platform: { isMacOS: true, isDesktop: true, isDesktopApp: true, isMobile: false },
    normalizePath: p => p,
    requestUrl: async () => ({ status: 200, text: '', json: {}, arrayBuffer: new ArrayBuffer(0) }),
  };
  const ctx = vm.createContext({
    module: mod, exports: mod.exports,
    require: id => (id === 'obsidian' ? fakeObsidian : require(id)),
    window: win, document: doc,
    requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame,
    setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
    queueMicrotask, console, URL, Blob, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, AbortController, WeakRef,
    performance: { now: () => 1000 },
    navigator: { userAgent: 'Mozilla/5.0 Chrome/126.0', maxTouchPoints: isCoarse ? 5 : 0 },
  });
  vm.runInContext(mainJs + '\n;globalThis.__CIYU_UI__ = CiyuUI;', ctx);
  return { CiyuUI: ctx.__CIYU_UI__, doc, win };
}

test('Stage B3 / B4 / B9 [R02, R03, R04, R10]: WCAG contrast utilities, custom-theme solid reduced-transparency, and adaptive blur budget', () => {
  const { CiyuUI, doc } = loadBuiltCiyuUIWithMockDom({ coarse: false });

  // R04: True WCAG foreground selection & contrast ratios
  assert.ok(CiyuUI.contrastRatio('#ffffff', '#0a62cc') >= 5.7, 'Light primary CTA #0a62cc with white text must be >= 5.7:1 (actual 5.78:1, WCAG AA >= 4.5:1)');
  assert.ok(CiyuUI.contrastRatio('#ffffff', '#1e6de8') >= 4.5, 'Dark primary CTA #1e6de8 with white text must be >= 4.5:1');
  assert.equal(CiyuUI.pickAccessibleForeground('#0a62cc'), '#ffffff');
  assert.equal(CiyuUI.pickAccessibleForeground('#4d8ef7'), '#1c1c1e', 'R04: bright #4d8ef7 must pick dark foreground (5.23:1 vs white 3.22:1)');
  assert.equal(CiyuUI.pickAccessibleForeground('#f59e0b'), '#1c1c1e');

  // R03: Alpha composition helper verifies washed-out text detection
  const washed = CiyuUI.compositeOverHex('#8e8e93', 0.78, '#ffffff');
  assert.ok(CiyuUI.contrastRatio(washed, '#ffffff') < 3.0, 'Old #8e8e93 @ 0.78 alpha on white is < 3:1');
  assert.ok(CiyuUI.contrastRatio('#5c5c62', '#ffffff') >= 6.5, 'B1 light POS #5c5c62 on white >= 6.5:1');
  assert.ok(CiyuUI.contrastRatio('#b6b6be', '#1a1c20') >= 8.4, 'B1 dark POS #b6b6be on #1a1c20 >= 8.4:1 (actual 8.47:1)');

  // R04: Custom theme audit warns on low contrast without mutating saved input object
  const savedLowContrast = { accent: '#93c5fd', canvasBg: '#ffffff', surfaceBg: '#fafafa', textPrimary: '#9ca3af' };
  const snapshotBefore = JSON.stringify(savedLowContrast);
  const auditLow = CiyuUI.auditCustomThemeContrast(savedLowContrast);
  assert.equal(auditLow.ok, false, 'Low-contrast custom theme must emit warning');
  assert.ok(auditLow.warnings.length >= 2);
  assert.equal(JSON.stringify(savedLowContrast), snapshotBefore, 'Audit MUST NOT mutate user saved custom theme');

  const auditGood = CiyuUI.auditCustomThemeContrast({ accent: '#0a62cc', canvasBg: '#f2f2f7', surfaceBg: '#ffffff', textPrimary: '#1c1c1e' });
  assert.equal(auditGood.ok, true);

  // R02: Custom white theme with reducedTransparency=true produces 100% OPAQUE surface/glass/input/sticky CSS vars
  const customRoot = doc.createElement('div');
  customRoot.className = 'ciyu-ui cyu';
  doc.body.appendChild(customRoot);
  CiyuUI.applyGlassPreferences(customRoot, {
    liquidGlass: true,
    reducedTransparency: true,
    reducedMotion: false,
    edgeRefraction: false,
    colorTheme: 'custom',
    customTheme: { accent: '#0a62cc', canvasBg: '#f5f6fa', surfaceBg: '#ffffff', textPrimary: '#1c1c1e' },
  });
  for (const v of ['--ciyu-glass-bg', '--ciyu-glass-bg-elevated', '--ciyu-glass-bg-popover', '--ciyu-reading-bg', '--ciyu-input-bg', '--ciyu-sticky-bg']) {
    const val = customRoot.style.getPropertyValue(v);
    assert.equal(val, '#ffffff', `R02: Custom white theme in reducedTransparency must set ${v} to opaque #ffffff (got: ${val})`);
  }
  assert.equal(customRoot.style.getPropertyValue('--ciyu-glass-blur'), '', 'R02: inline glass blur cleared in reducedTransparency');
  // Also verify calling applyColorTheme directly on an already reduced-transparency root preserves solid mode
  CiyuUI.applyColorTheme(customRoot, 'custom', { accent: '#0a62cc', canvasBg: '#f5f6fa', surfaceBg: '#ffffff', textPrimary: '#1c1c1e' });
  assert.equal(customRoot.style.getPropertyValue('--ciyu-reading-bg'), '#ffffff', 'R02: direct applyColorTheme auto-respects reduced-transparency root');
  assert.equal(customRoot.style.getPropertyValue('--ciyu-input-bg'), '#ffffff', 'R02: direct applyColorTheme keeps opaque --ciyu-input-bg');
  CiyuUI.disposeGlassPreferences(customRoot);

  // R10 / B9: Desktop adaptive blur budget stays in 12–16px; coarse touch (iPadOS) stays in 8–12px
  const deskRoot = doc.createElement('div');
  deskRoot.className = 'ciyu-ui cyu';
  doc.body.appendChild(deskRoot);
  CiyuUI.applyGlassPreferences(deskRoot, {
    liquidGlass: true,
    reducedTransparency: false,
    reducedMotion: false,
    edgeRefraction: true,
    glassOpacity: 42,
    colorTheme: 'system',
  });
  const deskHeavy = parseInt(deskRoot.style.getPropertyValue('--ciyu-glass-blur-heavy'), 10);
  assert.ok(deskHeavy >= 12 && deskHeavy <= 16, `B9 desktop heavy blur must be 12–16px (got ${deskHeavy}px)`);
  CiyuUI.disposeGlassPreferences(deskRoot);

  const ipadEnv = loadBuiltCiyuUIWithMockDom({ coarse: true });
  const ipadRoot = ipadEnv.doc.createElement('div');
  ipadRoot.className = 'ciyu-ui cyu';
  ipadEnv.doc.body.appendChild(ipadRoot);
  ipadEnv.CiyuUI.applyGlassPreferences(ipadRoot, {
    liquidGlass: true,
    reducedTransparency: false,
    reducedMotion: false,
    edgeRefraction: false,
    glassOpacity: 42,
    colorTheme: 'system',
  });
  const ipadHeavy = parseInt(ipadRoot.style.getPropertyValue('--ciyu-glass-blur-heavy'), 10);
  assert.ok(ipadHeavy >= 8 && ipadHeavy <= 12, `B9 iPad coarse-touch heavy blur must be 8–12px (got ${ipadHeavy}px)`);
  ipadEnv.CiyuUI.disposeGlassPreferences(ipadRoot);
});

test('Stage B5 [R07]: ResultCard tabs & SegmentedNav enforce roving tabindex, aria-controls/tabpanel linkage, and Arrow/Home/End keyboard navigation', () => {
  const { CiyuUI, doc } = loadBuiltCiyuUIWithMockDom();

  // 1. ResultCard WAI-ARIA tabs
  const detailsToggled = [];
  const card = CiyuUI.createResultCard(
    {
      entry: {
        id: 'exp-1',
        term: 'experience',
        kind: 'word',
        pronunciation: '/ɪkˈspɪriəns/',
        partsOfSpeech: ['n.', 'vt.'],
        senses: [{ partOfSpeech: 'n.', meaningZh: '经验；经历' }],
        roots: ['ex- + per-'],
        derivatives: ['experienced'],
        collocations: [{ phrase: 'gain experience', meaningZh: '积累经验' }],
        examples: [{ en: 'She gained valuable experience.', zh: '她获得了宝贵经验。' }],
        forms: [],
      },
      saved: false,
      archived: false,
    },
    { onToggleDetails: (v) => detailsToggled.push(v) }
  );
  doc.body.appendChild(card.element);

  const tablist = card.element.querySelector('[role="tablist"]');
  assert.ok(tablist, 'R07: ResultCard must render role=tablist');
  const tabs = card.element.querySelectorAll('[role="tab"]');
  assert.equal(tabs.length, 3, 'R07: should render 3 tabs (senses, examples, roots)');
  assert.equal(tabs[0].tabIndex, 0, 'R07: active tab has tabIndex=0');
  assert.equal(tabs[1].tabIndex, -1, 'R07: inactive tab 1 has tabIndex=-1');
  assert.equal(tabs[2].tabIndex, -1, 'R07: inactive tab 2 has tabIndex=-1');

  for (const t of tabs) {
    const ctrlId = t.getAttribute('aria-controls');
    assert.ok(ctrlId, 'R07: every role=tab must declare aria-controls');
    const panel = card.element.querySelector(`#${ctrlId}`);
    assert.ok(panel, `R07: aria-controls="#${ctrlId}" must match a real tabpanel in DOM`);
    assert.equal(panel.getAttribute('role'), 'tabpanel');
    assert.equal(panel.getAttribute('aria-labelledby'), t.id);
    assert.ok(t.getAttribute('aria-label'), 'B2: every tab must keep full accessible aria-label');
  }

  // ArrowRight -> tab 1 (examples)
  tabs[0].dispatchEvent({ type: 'keydown', key: 'ArrowRight', preventDefault() {} });
  assert.equal(tabs[0].tabIndex, -1);
  assert.equal(tabs[1].tabIndex, 0);
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  assert.equal(doc.activeElement, tabs[1]);

  // End -> tab 2 (roots)
  tabs[1].dispatchEvent({ type: 'keydown', key: 'End', preventDefault() {} });
  assert.equal(tabs[2].tabIndex, 0);
  assert.equal(tabs[2].getAttribute('aria-selected'), 'true');
  assert.equal(doc.activeElement, tabs[2]);

  // Home -> tab 0 (senses)
  tabs[2].dispatchEvent({ type: 'keydown', key: 'Home', preventDefault() {} });
  assert.equal(tabs[0].tabIndex, 0);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.equal(doc.activeElement, tabs[0]);

  // ArrowLeft from 0 wraps to last (tab 2)
  tabs[0].dispatchEvent({ type: 'keydown', key: 'ArrowLeft', preventDefault() {} });
  assert.equal(tabs[2].tabIndex, 0);
  assert.equal(doc.activeElement, tabs[2]);
  card.destroy();

  // 2. SegmentedNav Home / End keys respecting hideExamTab
  const picked = [];
  const nav = CiyuUI.createSegmentedNav(
    { activeTab: 'vocabulary', dueTodayCount: 3, hideExamTab: true },
    { onTabChange: (id) => picked.push(id) }
  );
  doc.body.appendChild(nav.element);
  const navBtns = nav.element.querySelectorAll('[role="tab"]');
  navBtns[1].dispatchEvent({ type: 'keydown', key: 'End', preventDefault() {} });
  assert.equal(picked[picked.length - 1], 'archive', 'R07: End in 4-tab hideExamTab mode must jump to archive (last visible tab)');
  navBtns[3].dispatchEvent({ type: 'keydown', key: 'Home', preventDefault() {} });
  assert.equal(picked[picked.length - 1], 'lookup', 'R07: Home must jump to lookup (first visible tab)');
  nav.destroy();
});

test('Stage B1 / B2 / B4 / B5 / B6 / B7 / B8 / B9 / B10: Stage B CSS <= 415 KB & real Chromium verification (POS, R02, R08, R09, tabular-nums, concentric radii, 12 narrow widths)', () => {
  const distCss = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const bytes = Buffer.byteLength(distCss, 'utf8');
  assert.ok(bytes <= 415_000, `Stage B CSS gate requires <= 415,000 B UTF-8 (got ${bytes} B)`);

  const parsed = transformSync(distCss, { loader: 'css', minify: false });
  assert.equal((parsed.warnings || []).length, 0, 'Stage B styles.css must have zero CSS syntax warnings');
  assert.equal((distCss.match(/!important/g) || []).length, 0, 'zero !important');
  assert.equal((distCss.match(/:has\(/g) || []).length, 0, 'zero :has(');
  assert.equal((distCss.match(/\.ciyu-ui\.ciyu-ui\.ciyu-ui/g) || []).length, 0, 'zero triple .ciyu-ui');

  // B9 (R10): No hardcoded blur(>=20px) left on floating dock, apple-menu, modal-dialog, cn-popover, mindmap dock/inspector, or toast
  for (const px of ['22px', '24px', '26px', '28px']) {
    assert.equal(distCss.includes(`blur(${px})`), false, `B9: hardcoded blur(${px}) must be replaced by adaptive --ciyu-glass-blur-heavy`);
  }

  const chromeBin = findChrome({ requireBrowser: true });

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${distCss}
    body{margin:0;padding:0;background:#fff;}
    body #toolBtn{transition:none;}
  </style></head><body>
    <!-- Light probe -->
    <div id="lightRoot" class="ciyu-ui cyu">
      <div class="ciyu-result-reading ciyu-result-reading--apple-paper">
        <div class="ciyu-card-tools"><button id="toolBtn" class="ciyu-icon-btn">C</button></div>
        <span id="posNounL" class="ciyu-sense-pos" data-pos="noun">n.</span>
        <span id="posVerbL" class="ciyu-sense-pos" data-pos="verb">vt.</span>
        <span id="srcNoteL" class="ciyu-apple-provider-note">来源 · 离线六级词库</span>
        <button id="ctaL" class="ciyu-btn ciyu-btn--primary">归档今日</button>
        <span id="revPill" class="ciyu-review-pill ciyu-sprint-pill">本组 9/10</span>
      </div>
      <div id="secTabs" class="ciyu-section-tabs"><button id="secTabBtn" class="ciyu-section-tab">A</button></div>
      <div id="palCard" class="ciyu-surface ciyu-palette-card"><div id="palList" class="ciyu-palette-list"><button id="palItem" class="ciyu-palette-item">Go</button></div></div>
      <div id="fcCard" class="ciyu-surface ciyu-flashcard"></div>
    </div>
    <!-- Dark probe -->
    <div id="darkRoot" class="ciyu-ui cyu" data-theme="dark">
      <div id="darkSurf" class="ciyu-surface">
        <span id="posNounD" class="ciyu-sense-pos" data-pos="noun">n.</span>
      </div>
      <div id="darkPal" class="ciyu-surface ciyu-palette-card"></div>
      <div id="darkAudio" class="ciyu-audio-bar"></div>
    </div>
    <!-- Reduced motion probe -->
    <div id="rmRoot" class="ciyu-ui cyu ciyu-reduced-motion" data-reduced-motion="true">
      <div class="ciyu-result-tabbar"><button id="rmTab" class="ciyu-result-tab-btn">释义</button></div>
    </div>
    <!-- Narrow 12-width container probe -->
    <div id="narrowHost" class="ciyu-ui cyu" style="width:260px">
      <div class="ciyu-result-reading ciyu-result-reading--apple-paper" style="padding:12px">
        <div class="ciyu-result-tabbar" role="tablist">
          <button class="ciyu-result-tab-btn ciyu-result-tab-btn--active"><span class="ciyu-result-tab-label">释义</span><span class="ciyu-result-tab-short">释义</span></button>
          <button class="ciyu-result-tab-btn"><span class="ciyu-result-tab-label">搭配例句</span><span class="ciyu-result-tab-short">例句</span><span class="ciyu-result-tab-count">2</span></button>
          <button class="ciyu-result-tab-btn"><span class="ciyu-result-tab-label">词根词网</span><span class="ciyu-result-tab-short">词根</span><span class="ciyu-result-tab-count">13</span></button>
        </div>
      </div>
    </div>
    <script>
      const cs = id => getComputedStyle(document.getElementById(id));
      const toolBeforeOpacity = cs('toolBtn').opacity;
      document.getElementById('toolBtn').focus();
      const widths = [259, 260, 261, 279, 299, 300, 319, 320, 321, 339, 340, 341];
      const host = document.getElementById('narrowHost');
      const narrowResults = widths.map(w => {
        host.style.width = w + 'px';
        const btns = Array.from(host.querySelectorAll('.ciyu-result-tab-btn'));
        let truncated = false;
        let minFont = 999;
        for (const b of btns) {
          minFont = Math.min(minFont, parseFloat(getComputedStyle(b).fontSize));
          const visSpan = w < 260 ? b.querySelector('.ciyu-result-tab-short') : b.querySelector('.ciyu-result-tab-label');
          if (visSpan && visSpan.scrollWidth > visSpan.clientWidth + 1) truncated = true;
        }
        return { w, truncated, minFont };
      });
      const out = {
        posNounL: { bg: cs('posNounL').backgroundColor, bw: cs('posNounL').borderTopWidth, fs: cs('posNounL').fontSize, fst: cs('posNounL').fontStyle, col: cs('posNounL').color },
        posVerbL: { bg: cs('posVerbL').backgroundColor, col: cs('posVerbL').color },
        posNounD: { bg: cs('posNounD').backgroundColor, col: cs('posNounD').color },
        srcNoteOpacity: cs('srcNoteL').opacity,
        toolBeforeOpacity,
        toolFocusedOpacity: cs('toolBtn').opacity,
        rmTabTransition: cs('rmTab').transitionDuration,
        revPillNum: cs('revPill').fontVariantNumeric,
        palRadii: { card: cs('palCard').borderTopLeftRadius, listPad: cs('palList').paddingTop, item: cs('palItem').borderTopLeftRadius },
        fcRadius: cs('fcCard').borderTopLeftRadius,
        segRadii: { outer: cs('secTabs').borderTopLeftRadius, pad: cs('secTabs').paddingTop, inner: cs('secTabBtn').borderTopLeftRadius },
        darkTopShadows: { surf: cs('darkSurf').boxShadow, pal: cs('darkPal').boxShadow, audio: cs('darkAudio').boxShadow },
        narrowResults,
      };
      document.title = JSON.stringify(out);
    </script>
  </body></html>`;
  const dumped = dumpChromeHtml(chromeBin, html);
  const m = /<title>([^<]+)<\/title>/.exec(dumped);
  assert.ok(m, 'Chrome must dump Stage B probe');
  const r = JSON.parse(m[1].replace(/&quot;/g, '"'));

  // B1 (R13)
  assert.equal(r.posNounL.bg, 'rgba(0, 0, 0, 0)', 'B1: noun POS must have transparent background');
  assert.equal(r.posVerbL.bg, 'rgba(0, 0, 0, 0)', 'B1: verb POS must have transparent background');
  assert.equal(r.posNounL.bw, '0px', 'B1: POS border must be 0px');
  assert.equal(r.posNounL.fs, '12px', 'B1: POS font-size must be 12px');
  assert.equal(r.posNounL.fst, 'italic', 'B1: POS font-style must be italic');
  assert.equal(r.posNounL.col, 'rgb(92, 92, 98)', 'B1: light POS color #5c5c62');
  assert.equal(r.posNounD.bg, 'rgba(0, 0, 0, 0)', 'B1: dark POS must have transparent background');
  assert.equal(r.posNounD.col, 'rgb(182, 182, 190)', 'B1: dark POS color #b6b6be');

  // B3 (R03)
  assert.equal(r.srcNoteOpacity, '1', 'B3: source provider note must not be dimmed by opacity 0.78');

  // B5 (R09)
  assert.equal(r.toolBeforeOpacity, '0.8', 'B5/R09: unfocused desktop card tool button starts dimmed at 0.8');
  assert.equal(r.toolFocusedOpacity, '1', 'B5/R09: focused card tool button must recover full opacity 1');

  // B4 (R08)
  assert.equal(r.rmTabTransition, '0s', 'B4/R08: reduced-motion result tab must have 0s transition');

  // B6 (R15)
  assert.equal(r.revPillNum, 'tabular-nums', 'B6/R15: review sprint pill must use tabular-nums');

  // B7 Concentric radii (real compound .ciyu-surface.ciyu-palette-card & .ciyu-surface.ciyu-flashcard)
  assert.deepEqual(r.palRadii, { card: '24px', listPad: '8px', item: '16px' }, 'B7: Command Palette 24/8/16 concentric radii');
  assert.equal(r.fcRadius, '20px', 'B7: Flashcard large sheet 20px outer radius');
  assert.deepEqual(r.segRadii, { outer: '16px', pad: '4px', inner: '12px' }, 'B7: Segmented control 16/4/12 concentric radii');

  // B8 Dark top specular
  assert.ok(r.darkTopShadows.surf.includes('rgba(255, 255, 255, 0.07)'), 'B8: dark surface 7% top specular');
  assert.ok(r.darkTopShadows.pal.includes('rgba(255, 255, 255, 0.12)'), 'B8: dark palette 12% top specular');
  assert.ok(r.darkTopShadows.audio.includes('rgba(255, 255, 255, 0.1)'), 'B8: dark audio bar 10% top specular');

  // B2 (R14) All 12 exact narrow boundary widths
  for (const nr of r.narrowResults) {
    assert.equal(nr.truncated, false, `B2/R14: width ${nr.w}px must NOT truncate result tabs`);
    assert.ok(nr.minFont >= 12, `B2/R14: width ${nr.w}px font-size must stay >= 12px (got ${nr.minFont}px)`);
  }
});

test('RED-007/008: all rendered button stops and metadata use the audited palette', () => {
  const { CiyuUI, doc } = loadBuiltCiyuUIWithMockDom();
  const root = doc.createElement('div');
  root.className = 'ciyu-ui cyu';
  for (const accent of ['#ffee00', '#808080', '#007aff', '#717171', '#4d8ef7', '#ffffff', '#000000']) {
    for (const dark of [true, false]) {
      const bg = dark ? '#1a1c20' : '#ffffff';
      const colors = Object.freeze({ accent, canvasBg: bg, surfaceBg: bg, textPrimary: dark ? '#fafafa' : '#111111' });
      CiyuUI.applyGlassPreferences(root, { liquidGlass: true, colorTheme: 'custom', customTheme: colors });
      const v = name => root.style.getPropertyValue('--ciyu-' + name);
      assert.equal(v('cta-bg'), accent);
      const ratio = Math.min(...['cta-bg', 'cta-bg-hover'].map(name => CiyuUI.contrastRatio(v('on-accent'), v(name))));
      assert.ok(ratio >= 4.5, accent);
      assert.equal(CiyuUI.auditCustomThemeContrast(colors).buttonWorstCase, ratio);
      assert.ok(CiyuUI.contrastRatio(v('text-meta'), bg) >= 4.5);
    }
  }
  CiyuUI.disposeGlassPreferences(root);
});


test('RE-05: re-evaluate Obsidian foreground and hover on theme change, detach observer on disposal', () => {
  const { CiyuUI, doc, win } = loadBuiltCiyuUIWithMockDom();
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  let update, disconnected = 0, accent = 'rgb(255, 238, 0)';
  win.getComputedStyle = () => ({ color: accent, backgroundColor: 'rgb(8, 35, 55)', borderTopColor: 'rgb(255, 255, 255)' });
  win.MutationObserver = class {
    constructor(callback) { update = callback; }
    observe() {}
    disconnect() { disconnected++; }
  };
  CiyuUI.applyGlassPreferences(root, { colorTheme: 'obsidian' });
  const v = k => root.style.getPropertyValue('--ciyu-' + k);
  assert.equal(v('cta-bg'), '#ffee00');
  for (const k of ['cta-bg','cta-bg-hover']) assert.ok(CiyuUI.contrastRatio(v('on-accent'), v(k)) >= 4.5);
  accent = 'rgb(0, 0, 0)';
  update();
  assert.equal(v('cta-bg'), '#000000');
  assert.equal(v('on-accent'), '#ffffff');
  assert.equal(root.children.length, 0);
  CiyuUI.disposeGlassPreferences(root);
  assert.equal(disconnected, 1);
});

test('RE-06: compiled coarse-pointer controls reserve 36px and long headwords stay inside reading area', () => {
  const bin = findChrome({ requireBrowser: true });
  const css = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const html = `<!doctype html><style>${css}</style>
    <div class="ciyu-ui cyu ciyu-sidebar" style="width:259px">
      <div id="sheet" class="ciyu-result-reading ciyu-result-reading--apple-paper">
        <div class="ciyu-word-header"><div class="ciyu-word-title-wrap"><div class="ciyu-headword-row">
          <h3 class="ciyu-headword">pneumonoultramicroscopicsilicovolcanoconiosis</h3>
          <button class="ciyu-cn-badge">cn</button>
        </div></div></div>
        <button class="ciyu-search-submit">A</button><button class="ciyu-head-archive-btn">归档</button>
        <button class="ciyu-audio-clip-pill">原声</button><button class="ciyu-phonetic">/a/</button>
        <button class="ciyu-speech-btn">B</button><button class="ciyu-nav-more-btn">C</button>
        <button class="ciyu-nav-kbd-btn">D</button><button class="ciyu-apple-text-btn">E</button>
      </div>
    </div>
    <script>
      // Activate just the coarse media blocks in desktop dump-dom mode.
      for (const rule of document.styleSheets[0].cssRules) {
        if (rule.media?.mediaText === '(pointer: coarse)') rule.media.mediaText = 'all';
      }
      const sheet = document.getElementById('sheet');
      document.title = JSON.stringify([sheet.scrollWidth - sheet.clientWidth,
        ...Array.from(sheet.querySelectorAll('button'), b => Math.min(b.offsetWidth, b.offsetHeight))]);
    </script>`;
  const result = dumpChromeHtml(bin, html);
  const [overflow, ...sizes] = JSON.parse(/<title>([^<]+)<\/title>/.exec(result)[1]);
  assert.equal(overflow, 0);
  assert.equal(sizes.length, 9);
  assert.ok(sizes.every(n => n >= 36), sizes.join(', '));
});
