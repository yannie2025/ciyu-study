'use strict';

/**
 * 阶段 A 专项回归测试套件：
 * - A2 (R01 / R17): CSS 优化器层叠语义保护 CSS-07..CSS-14（混合特异性 :is()、嵌套 :is()/:where()、属性+元素混合、多媒体同权冲突、简写/长写交叉、forced-colors 焦点、局部子树变量覆盖、动态 Portal 根作用域）
 * - A4 / A5: 构建期短别名与 .cyu 作用域门禁（<= 410,000 B、零语法警告、零禁止 API、全根节点覆盖）
 * - A6 (R05): 玻璃系统偏好 MediaQueryList 与浮层 100 次开关净增量 === 0
 * - A6 (R06): OCR 异步代际保护、销毁后拒写、截屏并发防重入与失败重试恢复
 * - A6 (R11): Portal 浮层打开期间实时双向外观/自定义主题同步与同签名 Popout 跨文档迁移
 * - A6 (R16): ResultCard 词源条零冗余 --ciyu-etym-cols 写入
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { dumpChromeHtml, findChrome } = require('../scripts/chrome-probe.cjs');
const { transformSync } = require('esbuild');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const {
  optimizeMinifiedCss,
  calcSelectorSpecificity,
  selectorsCanTie,
  applyTokenShortAliases,
  applyShortRootScope,
} = require(path.join(PROJECT_ROOT, 'scripts/optimize-css.cjs'));

function createTrackedDom(docLabel = 'main') {
  const mqlRegistry = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const activeResizeObservers = new Set();
  const activeMutationObservers = new Set();
  const activeTimers = new Map();
  const activeRafs = new Map();
  let timerSeq = 1;
  let rafSeq = 1;

  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _sync(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
      this._el._notifyMutation('class');
    }
    add(...cls) {
      let changed = false;
      for (const c of cls) {
        if (c && !this._set.has(c)) {
          this._set.add(c);
          changed = true;
        }
      }
      if (changed) this._el._notifyMutation('class');
    }
    remove(...cls) {
      let changed = false;
      for (const c of cls) {
        if (this._set.delete(c)) changed = true;
      }
      if (changed) this._el._notifyMutation('class');
    }
    contains(c) { return this._set.has(c); }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this.add(c);
      else this.remove(c);
      return next;
    }
    toString() { return [...this._set].join(' '); }
  }

  class FakeStyle {
    constructor(el) {
      this._el = el;
      this._props = Object.create(null);
    }
    setProperty(k, v) {
      if (v === '' || v === null || v === undefined) delete this._props[k];
      else this._props[k] = String(v);
      this._el._notifyMutation('style');
    }
    removeProperty(k) {
      if (k in this._props) {
        delete this._props[k];
        this._el._notifyMutation('style');
      }
    }
    getPropertyValue(k) { return this._props[k] || ''; }
    get left() { return this._props.left || ''; }
    set left(v) { this.setProperty('left', v); }
    get top() { return this._props.top || ''; }
    set top(v) { this.setProperty('top', v); }
    get transform() { return this._props.transform || ''; }
    set transform(v) { this.setProperty('transform', v); }
    get minWidth() { return this._props['min-width'] || ''; }
    set minWidth(v) { this.setProperty('min-width', v); }
    get maxHeight() { return this._props['max-height'] || ''; }
    set maxHeight(v) { this.setProperty('max-height', v); }
    get transformOrigin() { return this._props['transform-origin'] || ''; }
    set transformOrigin(v) { this.setProperty('transform-origin', v); }
  }

  const camelToAttr = (k) => 'data-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
  const attrToCamel = (a) => a.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());

  class FakeElement {
    constructor(tag, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.children = [];
      this._attrs = Object.create(null);
      this._listeners = new Map();
      this._observers = new Set();
      this.classList = new FakeClassList(this);
      this.style = new FakeStyle(this);
      this.hidden = false;
      this.textContent = '';
      this.offsetWidth = 340;
      this.offsetHeight = 180;
      this.scrollHeight = 180;
      this.clientHeight = 180;
      this.dataset = new Proxy({}, {
        get: (_, prop) => {
          if (typeof prop !== 'string') return undefined;
          return this._attrs[camelToAttr(prop)];
        },
        set: (_, prop, val) => {
          if (typeof prop !== 'string') return true;
          this.setAttribute(camelToAttr(prop), String(val));
          return true;
        },
        deleteProperty: (_, prop) => {
          if (typeof prop !== 'string') return true;
          this.removeAttribute(camelToAttr(prop));
          return true;
        },
      });
    }
    _notifyMutation(attrName) {
      for (const rec of this._observers) {
        if (!rec.filter || rec.filter.has(attrName)) {
          rec.cb([{ type: 'attributes', attributeName: attrName, target: this }]);
        }
      }
    }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._sync(v); }
    get id() { return this._attrs.id || ''; }
    set id(v) { this.setAttribute('id', v); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    setAttribute(k, v) {
      this._attrs[k] = String(v);
      if (k === 'class') this.classList._sync(v);
      else this._notifyMutation(k);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this._attrs ? this._attrs[k] : null;
    }
    removeAttribute(k) {
      if (k in this._attrs) {
        delete this._attrs[k];
        this._notifyMutation(k);
      }
    }
    addClass(...cls) { this.classList.add(...cls); }
    removeClass(...cls) { this.classList.remove(...cls); }
    appendChild(child) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      if (child.nodeType === 1) {
        const propagateDoc = (n, d) => {
          n.ownerDocument = d;
          for (const c of (n.children || [])) propagateDoc(c, d);
        };
        propagateDoc(child, this.ownerDocument);
      }
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') continue;
        this.appendChild(n);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    createDiv(opts = {}) {
      const d = this.ownerDocument.createElement('div');
      if (opts.cls) d.className = opts.cls;
      if (opts.text !== undefined) d.textContent = opts.text;
      if (opts.attr) for (const [k, v] of Object.entries(opts.attr)) d.setAttribute(k, v);
      this.appendChild(d);
      return d;
    }
    createSpan(opts = {}) {
      const s = this.ownerDocument.createElement('span');
      if (opts.cls) s.className = opts.cls;
      if (opts.text !== undefined) s.textContent = opts.text;
      if (opts.attr) for (const [k, v] of Object.entries(opts.attr)) s.setAttribute(k, v);
      this.appendChild(s);
      return s;
    }
    createEl(tag, opts = {}) {
      const e = this.ownerDocument.createElement(tag);
      if (opts.cls) e.className = opts.cls;
      if (opts.text !== undefined) e.textContent = opts.text;
      if (opts.attr) for (const [k, v] of Object.entries(opts.attr)) e.setAttribute(k, v);
      this.appendChild(e);
      return e;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      for (const part of sel.split(',').map(s => s.trim())) {
        let ok = true;
        for (const m of part.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
          if (!this.classList.contains(m[1])) { ok = false; break; }
        }
        if (!ok) continue;
        for (const m of part.matchAll(/\[([a-z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]/gi)) {
          const val = this.getAttribute(m[1]);
          if (val === null || (m[2] !== undefined && val !== m[2])) { ok = false; break; }
        }
        if (!ok) continue;
        const idM = /#([A-Za-z0-9_-]+)/.exec(part);
        if (idM && this.id !== idM[1]) continue;
        return true;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const res = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.nodeType === 1) {
            if (ch.matches(sel)) res.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return res;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    focus() { this.ownerDocument.activeElement = this; }
    blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
    getBoundingClientRect() { return { left: 20, top: 20, right: 360, bottom: 200, width: 340, height: 180 }; }
    scrollIntoView() {}
  }

  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
    }
    observe(target, opts = {}) {
      const rec = {
        cb: this._cb,
        filter: opts.attributeFilter ? new Set(opts.attributeFilter) : null,
      };
      target._observers.add(rec);
      this._targets.push({ target, rec });
      activeMutationObservers.add(this);
    }
    disconnect() {
      for (const { target, rec } of this._targets) target._observers.delete(rec);
      this._targets = [];
      activeMutationObservers.delete(this);
    }
  }

  class FakeResizeObserver {
    constructor(cb) { this._cb = cb; }
    observe() { activeResizeObservers.add(this); }
    unobserve() {}
    disconnect() { activeResizeObservers.delete(this); }
  }

  const mqlState = {
    '(prefers-reduced-transparency: reduce)': false,
    '(prefers-reduced-motion: reduce)': false,
    '(pointer: coarse)': false,
  };

  const doc = {
    label: docLabel,
    activeElement: null,
    createElement(tag) { return new FakeElement(tag, doc); },
    createElementNS(_, tag) { return new FakeElement(tag, doc); },
    createTextNode(t) { return { nodeType: 3, textContent: String(t), parentNode: null, remove() {} }; },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, opts) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
      if (opts && typeof opts === 'object' && opts.signal) {
        opts.signal.addEventListener('abort', () => doc.removeEventListener(type, fn), { once: true });
      }
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.body = new FakeElement('body', doc);
  doc.body.classList.add('is-desktop');
  doc.documentElement.appendChild(doc.body);

  const win = {
    chrome: {},
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 2,
    document: doc,
    MutationObserver: FakeMutationObserver,
    ResizeObserver: FakeResizeObserver,
    matchMedia(query) {
      if (!mqlRegistry.has(query)) mqlRegistry.set(query, new Set());
      return {
        media: query,
        get matches() { return Boolean(mqlState[query]); },
        addEventListener(type, fn) { if (type === 'change') mqlRegistry.get(query).add(fn); },
        removeEventListener(type, fn) { if (type === 'change') mqlRegistry.get(query).delete(fn); },
      };
    },
    addEventListener(type, fn, opts) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
      if (opts && typeof opts === 'object' && opts.signal) {
        opts.signal.addEventListener('abort', () => win.removeEventListener(type, fn), { once: true });
      }
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      activeRafs.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { activeRafs.delete(id); },
    setTimeout(cb) {
      const id = timerSeq++;
      activeTimers.set(id, cb);
      return id;
    },
    clearTimeout(id) { activeTimers.delete(id); },
    getComputedStyle(el) {
      return {
        getPropertyValue: (k) => el.style.getPropertyValue(k),
      };
    },
  };
  doc.defaultView = win;

  const counts = () => ({
    mql: [...mqlRegistry.values()].reduce((s, set) => s + set.size, 0),
    doc: [...docListeners.values()].reduce((s, set) => s + set.size, 0),
    win: [...winListeners.values()].reduce((s, set) => s + set.size, 0),
    ro: activeResizeObservers.size,
    mo: activeMutationObservers.size,
    timers: activeTimers.size,
    rafs: activeRafs.size,
  });

  const fireMql = (query, matches) => {
    mqlState[query] = matches;
    for (const fn of [...(mqlRegistry.get(query) || [])]) fn({ matches, media: query });
  };

  return { doc, win, counts, fireMql, activeTimers, activeRafs, mqlState };
}

function loadBuiltCiyuUI(dom) {
  const mainJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const mod = { exports: {} };
  const fakeObsidian = {
    Plugin: class {},
    ItemView: class {},
    PluginSettingTab: class {},
    Modal: class {},
    FuzzySuggestModal: class {},
    MarkdownView: class {},
    Setting: class {},
    Notice: class {},
    TFile: class {},
    TFolder: class {},
    Menu: class {},
    Platform: { isMacOS: true, isDesktop: true, isDesktopApp: true, isMobile: false },
    normalizePath: p => p,
    requestUrl: async () => ({ status: 200, text: '', json: {}, arrayBuffer: new ArrayBuffer(0) }),
  };
  const ctx = vm.createContext({
    module: mod,
    exports: mod.exports,
    require: id => (id === 'obsidian' ? fakeObsidian : require(id)),
    window: dom.win,
    document: dom.doc,
    MutationObserver: dom.win.MutationObserver,
    ResizeObserver: dom.win.ResizeObserver,
    requestAnimationFrame: dom.win.requestAnimationFrame,
    cancelAnimationFrame: dom.win.cancelAnimationFrame,
    setTimeout: dom.win.setTimeout,
    clearTimeout: dom.win.clearTimeout,
    getComputedStyle: dom.win.getComputedStyle,
    queueMicrotask,
    console,
    URL,
    Blob,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    AbortController,
    WeakRef,
    performance: { now: () => 1000 },
    navigator: { userAgent: 'Mozilla/5.0 Chrome/126.0', maxTouchPoints: 0 },
  });
  vm.runInContext(mainJs + '\n;globalThis.__CIYU_UI__ = CiyuUI;', ctx);
  return { CiyuUI: ctx.__CIYU_UI__, ctx };
}

test('Stage A2 [R01 / R17]: CSS optimizer preserves cascade across CSS-07..CSS-14 (optimizer unit + real Chromium check)', () => {
  // CSS-07: Mixed-specificity :is() must take MAX argument specificity (0,2,1), blocking button.ciyu-a (0,2,1) from crossing
  assert.deepEqual(calcSelectorSpecificity('.ciyu-ui button.ciyu-a'), [0, 2, 1]);
  assert.deepEqual(calcSelectorSpecificity('.ciyu-ui :is(.ciyu-a, div.ciyu-b)'), [0, 2, 1]);
  assert.equal(
    selectorsCanTie('.ciyu-ui button.ciyu-a', '.ciyu-ui :is(.ciyu-a, div.ciyu-b)'),
    true,
    'CSS-07: .ciyu-ui button.ciyu-a (0,2,1) MUST tie with .ciyu-ui :is(.ciyu-a, div.ciyu-b) (0,2,1)'
  );
  const css07In = '.ciyu-ui button.ciyu-a{color:red}.ciyu-ui :is(.ciyu-a,div.ciyu-b){color:blue}.ciyu-ui button.ciyu-a{display:flex}';
  const css07Out = optimizeMinifiedCss(css07In);
  assert.ok(
    css07Out.indexOf('color:red') < css07Out.indexOf('color:blue'),
    `CSS-07: color:red MUST stay before color:blue after optimization (got: ${css07Out})`
  );

  // CSS-08: Nested :is() and :where() specificity + :not() positive-exclusion safety
  assert.deepEqual(calcSelectorSpecificity('.ciyu-ui :where(:is(#hero, div.ciyu-x))'), [0, 1, 0]);
  assert.deepEqual(calcSelectorSpecificity('.ciyu-ui :is(.ciyu-a, :is(.ciyu-b, span.ciyu-c))'), [0, 2, 1]);
  assert.equal(
    selectorsCanTie('.ciyu-ui .ciyu-btn[data-state=idle]', '.ciyu-ui .ciyu-btn:not([data-state=loading])'),
    true,
    'CSS-08: :not([data-state=loading]) must NOT falsely claim mutual exclusion with [data-state=idle]'
  );
  const css08In = '.ciyu-ui :where(:is(#hero,.ciyu-a)){color:red}.ciyu-ui .ciyu-a{color:green}.ciyu-ui :is(.ciyu-a,:is(.ciyu-b,span.ciyu-c)){color:blue}.ciyu-ui span.ciyu-a{color:purple}.ciyu-ui :is(.ciyu-a,:is(.ciyu-b,span.ciyu-c)){display:block}';
  const css08Out = optimizeMinifiedCss(css08In);
  assert.ok(
    css08Out.indexOf('color:blue') < css08Out.indexOf('color:purple'),
    `CSS-08: nested :is() color:blue MUST stay before span.ciyu-a color:purple (got: ${css08Out})`
  );

  // CSS-09: Attribute + element mixed specificity inside :is()
  assert.deepEqual(calcSelectorSpecificity('.ciyu-ui button[data-role=primary].ciyu-a'), [0, 3, 1]);
  assert.deepEqual(calcSelectorSpecificity('.ciyu-ui :is(.ciyu-a, button[data-role=alt].ciyu-b)'), [0, 3, 1]);
  const css09In = '.ciyu-ui button[data-role=primary].ciyu-a{color:red}.ciyu-ui :is(.ciyu-a,button[data-role=alt].ciyu-b){color:teal}.ciyu-ui button[data-role=primary].ciyu-a{padding:4px}';
  const css09Out = optimizeMinifiedCss(css09In);
  assert.ok(
    css09Out.indexOf('color:red') < css09Out.indexOf('color:teal'),
    `CSS-09: attr+tag mixed :is() must block forward merge (got: ${css09Out})`
  );

  // CSS-10: Multi-@media same-specificity collision guard
  const css10In = '@media (min-width:100px){.ciyu-ui .ciyu-box{color:red}}@media (min-width:50px){.ciyu-ui .ciyu-box{color:blue}}@media (min-width:100px){.ciyu-ui .ciyu-box{padding:4px}}';
  const css10Out = optimizeMinifiedCss(css10In);
  assert.ok(
    css10Out.indexOf('color:red') < css10Out.indexOf('color:blue'),
    `CSS-10: @media(min-width:100px) color:red must NOT jump after @media(min-width:50px) color:blue (got: ${css10Out})`
  );

  // CSS-11: Shorthand vs longhand cross-override (border-top-color vs border, padding-inline-start vs padding, grid-row vs grid)
  const css11In = '.ciyu-ui .ciyu-card{border-top-color:red;padding-inline-start:8px;grid-row:1}.ciyu-ui .ciyu-card--alt{border:1px solid blue;padding:4px;grid:auto/1fr}.ciyu-ui .ciyu-card{display:flex}';
  const css11Out = optimizeMinifiedCss(css11In);
  assert.ok(css11Out.indexOf('border-top-color:red') < css11Out.indexOf('border:1px solid blue'), 'CSS-11: border-top-color must not cross border shorthand');
  assert.ok(css11Out.indexOf('padding-inline-start:8px') < css11Out.indexOf('padding:4px'), 'CSS-11: padding-inline-start must not cross padding shorthand');
  assert.ok(css11Out.indexOf('grid-row:1') < css11Out.indexOf('grid:auto/1fr'), 'CSS-11: grid-row must not cross grid shorthand');

  // CSS-12: Compiled dist/ciyu-study/styles.css has forced-colors :focus-visible outline fallback (R17)
  const distCss = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  assert.match(distCss, /@media\(forced-colors:active\)\{[^}]*:focus-visible\{[^}]*outline:2px solid CanvasText/, 'CSS-12: forced-colors focus-visible CanvasText outline must be present');

  const physical = '.ciyu-ui button.ciyu-a{width:44px;text-wrap:nowrap}.ciyu-ui button.ciyu-b{inline-size:66px;text-wrap-mode:wrap}.ciyu-ui button.ciyu-a{display:flex}';
  const optimized = optimizeMinifiedCss(physical);
  for (const [before, after] of [['width:44px', 'inline-size:66px'], ['text-wrap:nowrap', 'text-wrap-mode:wrap']]) {
    assert.ok(optimized.includes(before) && optimized.indexOf(after) > optimized.indexOf(before));
  }

  // CSS-13 & CSS-14: Real Chromium verification (fail-closed via unified findChrome + short file URL)
  const chromeBin = findChrome({ requireBrowser: true });
  {
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      ${distCss}
      ${optimized.replace(/\.ciyu-ui/g, '.physical')}
      /* CSS-07 raw vs opt test */
      .raw-scope button.ciyu-a{color:red}.raw-scope :is(.ciyu-a,div.ciyu-b){color:blue}.raw-scope button.ciyu-a{display:flex}
      ${css07Out.replace(/\.ciyu-ui/g, '.opt-scope')}
      /* CSS-13 local subtree override via stylesheet */
      .ciyu-ui .local-theme-zone { --ciyu-accent: rgb(16, 185, 129); }
      .ciyu-ui * { --_1: magenta; }
      .ciyu-ui .local-probe { color: var(--cy1); }
    </style></head><body>
      <div class="physical"><button id="both" class="ciyu-a ciyu-b"></button></div>
      <div class="raw-scope"><button id="r7" class="ciyu-a">raw</button></div>
      <div class="opt-scope"><button id="o7" class="ciyu-a">opt</button></div>
      <div class="ciyu-ui cyu" style="--ciyu-accent: rgb(0, 122, 255)">
        <div class="local-theme-zone"><span id="p13" class="local-probe">sub</span></div>
      </div>
      <div id="p14-portal" class="ciyu-ui cyu ciyu-palette-overlay" style="--ciyu-accent: rgb(225, 29, 72)">
        <span id="p14" class="local-probe">portal</span>
      </div>
      <script>
        const out = {
          size: getComputedStyle(document.getElementById('both')).inlineSize,
          wrap: getComputedStyle(document.getElementById('both')).textWrapMode,
          raw7: getComputedStyle(document.getElementById('r7')).color,
          opt7: getComputedStyle(document.getElementById('o7')).color,
          p13: getComputedStyle(document.getElementById('p13')).color,
          p14: getComputedStyle(document.getElementById('p14')).color,
        };
        document.title = JSON.stringify(out);
      </script>
    </body></html>`;
    const dumped = dumpChromeHtml(chromeBin, html);
    const titleMatch = /<title>([^<]+)<\/title>/.exec(dumped);
    assert.ok(titleMatch, 'Chromium must evaluate CSS-07 / CSS-13 / CSS-14 probe');
    const res = JSON.parse(titleMatch[1].replace(/&quot;/g, '"'));
    assert.equal(res.size, '66px');
    assert.equal(res.wrap, 'wrap');
    assert.equal(res.raw7, 'rgb(0, 0, 255)', 'CSS-07 raw Chrome color must be blue');
    assert.equal(res.opt7, 'rgb(0, 0, 255)', 'CSS-07 optimized Chrome color must stay blue');
    assert.equal(res.p13, 'rgb(16, 185, 129)', 'CSS-13 local subtree --ciyu-accent override must take effect through A4 token short alias');
    assert.equal(res.p14, 'rgb(225, 29, 72)', 'CSS-14 dynamic Portal root inline --ciyu-accent must take effect through A4 token short alias');
  }
});

test('Stage A4 / A5: Compiled CSS <= 410,000 B hard gate, zero syntax warnings, version untouched, and 100% .cyu root parity', () => {
  const distCssPath = path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css');
  const distCss = fs.readFileSync(distCssPath, 'utf8');
  const bytes = Buffer.byteLength(distCss, 'utf8');
  assert.ok(bytes <= 410_000, `Stage A CSS gate requires <= 410,000 B UTF-8 (got ${bytes} B)`);

  const parsed = transformSync(distCss, { loader: 'css', minify: false });
  assert.equal((parsed.warnings || []).length, 0, 'Compiled styles.css must have zero syntax warnings');
  assert.equal((distCss.match(/!important/g) || []).length, 0, 'zero !important');
  assert.equal((distCss.match(/:has\(/g) || []).length, 0, 'zero :has(');
  assert.equal((distCss.match(/\.ciyu-ui\.ciyu-ui\.ciyu-ui/g) || []).length, 0, 'zero triple .ciyu-ui');

  // Manifest & package version must stay in sync with isDesktopOnly: false
  const manifest = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.version, '2.9.6');
  assert.equal(manifest.isDesktopOnly, false);

  // Verify A4 universal zero-specificity alias bridge is present
  assert.ok(
    distCss.startsWith(':where(.ciyu-ui,.ciyu-ui *,.ciyu-ui ::before,.ciyu-ui ::after){--cy0:var(--ciyu-text-xs);'),
    'A4 alias bridge must scope with :where(.ciyu-ui,.ciyu-ui *,.ciyu-ui ::before,.ciyu-ui ::after)'
  );

  // Verify EVERY Vanilla JS .ciyu-ui root creation site carries cyu alongside ciyu-ui
  const jsFiles = [
    'src/cet6-workspace-view.js',
    'src/forms.js',
    'src/ipad-pencil.js',
    'src/selection-popup.js',
    'src/settings-ui.js',
    'src/word-wise-engine.js',
  ];
  for (const rel of jsFiles) {
    const src = fs.readFileSync(path.join(PROJECT_ROOT, rel), 'utf8');
    const lines = src.split('\n');
    lines.forEach((line, idx) => {
      if (/(?:className\s*=|cls:\s*|addClass\(|classList\.add\()/.test(line) && line.includes('ciyu-ui')) {
        assert.ok(line.includes('cyu'), `${rel}:${idx + 1} creates a .ciyu-ui root without .cyu: ${line.trim()}`);
      }
    });
  }

  // Runtime check: el() in TS automatically attaches .cyu to every .ciyu-ui root
  const dom = createTrackedDom();
  const { CiyuUI } = loadBuiltCiyuUI(dom);
  const pop = CiyuUI.createSelectionPopover(
    {
      query: 'test',
      status: 'success',
      visible: true,
      entry: { id: 'e1', term: 'test', kind: 'word', senses: [{ meaningZh: '测试' }], partsOfSpeech: ['n.'], derivatives: [], collocations: [], examples: [], forms: [] },
    },
    {}
  );
  assert.equal(pop.element.classList.contains('ciyu-ui'), true);
  assert.equal(pop.element.classList.contains('cyu'), true);
  pop.destroy();
});

test('Stage A6 [R05]: 100x open/close SelectionPopover, SelectionPill, Modals, and Menus yield 0 net listener/observer/rAF/timer delta', () => {
  const dom = createTrackedDom('main');
  const { CiyuUI } = loadBuiltCiyuUI(dom);
  const prefs = {
    liquidGlass: true,
    reducedTransparency: false,
    reducedMotion: false,
    edgeRefraction: true,
    glassOpacity: 64,
    colorTheme: 'system',
  };

  const baseCounts = dom.counts();

  // 1. 100x selection popover host + applyGlassPreferences + disposeGlassPreferences
  for (let i = 0; i < 100; i++) {
    const pop = CiyuUI.createSelectionPopover(
      {
        query: `word-${i}`,
        status: 'success',
        visible: true,
        entry: { id: `id-${i}`, term: `word-${i}`, kind: 'word', senses: [{ meaningZh: '释义' }], partsOfSpeech: ['n.'], derivatives: [], collocations: [], examples: [], forms: [] },
      },
      {}
    );
    dom.doc.body.appendChild(pop.element);
    CiyuUI.applyGlassPreferences(pop.element, prefs);
    pop.destroy();
  }
  assert.deepEqual(dom.counts(), baseCounts, '100x SelectionPopover open/close must leave 0 leaked MQL/DOM listeners');

  // 2. 100x selection quick pill mount + applyGlassPreferences + disposeGlassPreferences (matching removeReadingButton)
  for (let i = 0; i < 100; i++) {
    const pill = dom.doc.createElement('div');
    pill.className = 'ciyu-ui cyu ciyu-selection-button';
    dom.doc.body.appendChild(pill);
    CiyuUI.applyGlassPreferences(pill, prefs);
    CiyuUI.disposeGlassPreferences(pill);
    pill.remove();
  }
  assert.deepEqual(dom.counts(), baseCounts, '100x selection pill mount/unmount must leave 0 leaked MQL listeners');

  // 3. Stale connected->disconnected auto-sweep safety: pre-append root stays bound, detached old root gets swept
  const detachedOld = dom.doc.createElement('div');
  detachedOld.className = 'ciyu-ui';
  dom.doc.body.appendChild(detachedOld);
  CiyuUI.applyGlassPreferences(detachedOld, prefs);
  assert.equal(dom.counts().mql, baseCounts.mql + 2, 'active connected root binds 2 MQL listeners');
  detachedOld.remove(); // removed without calling disposeGlassPreferences
  const freshPreAppend = dom.doc.createElement('div');
  freshPreAppend.className = 'ciyu-ui';
  CiyuUI.applyGlassPreferences(freshPreAppend, prefs); // triggers sweep of detachedOld, keeps freshPreAppend!
  assert.equal(dom.counts().mql, baseCounts.mql + 2, 'detached old root swept, fresh pre-append root preserved');
  CiyuUI.disposeGlassPreferences(freshPreAppend);
  assert.deepEqual(dom.counts(), baseCounts, 'disposing fresh root returns MQL count to 0');

  // 4. 100x EntryEditorModal & AppleMenu open/close -> 0 leaked listeners/observers/timers
  const host = dom.doc.createElement('div');
  host.className = 'ciyu-ui cyu ciyu-sidebar';
  const anchor = dom.doc.createElement('button');
  host.appendChild(anchor);
  dom.doc.body.appendChild(host);
  for (let i = 0; i < 100; i++) {
    const modal = CiyuUI.createEntryEditorModal(
      { open: true, mode: 'add', busy: false, values: { term: 'x', pronunciation: '', partOfSpeech: '', translation: 'y', context: '', example: '', roots: '', derivatives: '', collocations: '', note: '' } },
      {}
    );
    dom.doc.body.appendChild(modal.element);
    CiyuUI.applyGlassPreferences(modal.element, prefs);
    modal.destroy();

    CiyuUI.toggleAppleMenu(anchor, [{ label: '项 1' }]);
    CiyuUI.closeActiveAppleMenu();
  }
  host.remove();
  assert.deepEqual(dom.counts(), baseCounts, '100x EntryEditorModal & AppleMenu open/close must leave 0 leaked resources');
});

test('Stage A6 [R06]: OCR async generation guard blocks late results after manual search/setQuery/dispose, prevents double capture, and recovers after failure', async () => {
  const files = ['src/core.js', 'src/lookup-session.js'];
  const src = files.map(f => fs.readFileSync(path.join(PROJECT_ROOT, f), 'utf8')).join('\n')
    + '\nmodule.exports = { LookupSession };';

  let recognizeDeferred = null;
  let recognizeReadyResolver = null;
  let recognizeCalls = 0;
  let captureDeferred = null;
  let captureCalls = 0;
  const reportedErrors = [];
  const notices = [];

  const waitForNextRecognize = () => new Promise(res => {
    if (recognizeDeferred) {
      const d = recognizeDeferred;
      recognizeDeferred = null;
      res(d);
    } else {
      recognizeReadyResolver = res;
    }
  });

  const mod = { exports: {} };
  const fakeObsidian = {
    Platform: { isMacOS: true, isDesktop: true, isDesktopApp: true, isMobile: false },
    Notice: class { constructor(m) { notices.push(m); } },
    TFile: class {},
    normalizePath: p => p,
    requestUrl: async () => ({ status: 200, text: '', json: {} }),
  };

  vm.runInNewContext(src, {
    module: mod,
    exports: mod.exports,
    require: id => (id === 'obsidian' ? fakeObsidian : require(id)),
    Notice: fakeObsidian.Notice,
    Platform: fakeObsidian.Platform,
    detectPlatform: () => ({ isMacDesktop: true, isMobile: false, platform: 'darwin' }),
    reportError: err => reportedErrors.push(err),
    ciyuDiagLog: () => {},
    recognizeImageBytes: async () => {
      recognizeCalls++;
      return new Promise((resolve, reject) => {
        const d = { resolve, reject };
        if (recognizeReadyResolver) {
          const cb = recognizeReadyResolver;
          recognizeReadyResolver = null;
          cb(d);
        } else {
          recognizeDeferred = d;
        }
      });
    },
    captureScreenImageBytes: async () => {
      captureCalls++;
      return new Promise((resolve, reject) => {
        captureDeferred = { resolve, reject };
      });
    },
    setTimeout,
    clearTimeout,
    AbortController,
    Uint8Array,
    Date,
    console,
  });

  const makeSession = () => {
    const searched = [];
    let updates = 0;
    const plugin = {
      settings: { speechAccent: 'us', autoSpeakLookup: false, lookupHistory: [] },
      lifecycle: new AbortController(),
      cards: [],
      recentQueries: [],
      dictionaries: { suggest: async () => ({ items: [] }) },
      noteView: () => null,
      targetFor: () => null,
      refresh: () => {},
    };
    const sess = new mod.exports.LookupSession(plugin);
    sess.onUpdate = () => { updates++; };
    const origSearch = sess.search.bind(sess);
    sess.search = async (val, ...rest) => {
      searched.push(val);
      // Mirror search()'s OCR generation invalidation & query update without full dictionary I/O
      sess._ocrSeq++;
      sess.ocrBusy = false;
      sess.query = val;
      sess.status = 'success';
      void origSearch;
      void rest;
    };
    return { sess, searched, getUpdates: () => updates };
  };

  // Case 1: OCR A starts -> manual search('banana') -> OCR A resolves late with ['apple']
  {
    const { sess, searched } = makeSession();
    const ocrP = sess.runImageOcr(new Uint8Array([1, 2, 3]), '截图识词');
    const d1 = await waitForNextRecognize();
    assert.equal(sess.ocrBusy, true);
    await sess.search('banana');
    assert.equal(sess.ocrBusy, false);
    d1.resolve({ text: 'apple', words: ['apple'], lines: ['apple'] });
    await ocrP;
    assert.deepEqual(searched, ['banana'], 'R06: late OCR A MUST NOT overwrite manual search banana');
    assert.equal(sess.query, 'banana');
    assert.equal(sess.ocrResult ?? null, null);
    sess.dispose();
  }

  // Case 2: OCR starts -> session.dispose() -> OCR resolves late
  {
    const { sess, searched, getUpdates } = makeSession();
    const ocrP = sess.runImageOcr(new Uint8Array([4, 5, 6]), '图片识词');
    const d2 = await waitForNextRecognize();
    const updatesBeforeDispose = getUpdates();
    sess.dispose();
    d2.resolve({ text: 'resilience', words: ['resilience'], lines: ['resilience'] });
    await ocrP;
    assert.deepEqual(searched, [], 'R06: disposed session MUST NOT invoke search() on late OCR');
    assert.equal(sess.ocrResult ?? null, null);
    assert.equal(getUpdates(), updatesBeforeDispose, 'R06: disposed session MUST NOT trigger update()');
  }

  // Case 3: Concurrent captureImageOcr() while waiting for screenshot -> only 1 capture spawned
  {
    captureCalls = 0;
    const { sess, searched } = makeSession();
    const p1 = sess.captureImageOcr();
    const p2 = sess.captureImageOcr();
    assert.equal(captureCalls, 1, 'R06: concurrent captureImageOcr() must NOT spawn duplicate screenshot captures');
    captureDeferred.resolve(new Uint8Array([7, 8, 9]));
    const d3 = await waitForNextRecognize();
    d3.resolve({ text: 'catalyst', words: ['catalyst'], lines: ['catalyst'] });
    await Promise.all([p1, p2]);
    assert.deepEqual(searched, ['catalyst'], 'R06: valid single-word capture must execute search once');
    assert.equal(sess.ocrBusy, false);
    sess.dispose();
  }

  // Case 4: OCR failure resets ocrBusy cleanly and subsequent OCR retry succeeds
  {
    reportedErrors.length = 0;
    const { sess, searched } = makeSession();
    const failP = sess.runImageOcr(new Uint8Array([1]), '图片识词');
    const d4a = await waitForNextRecognize();
    d4a.reject(new Error('OCR engine timeout'));
    await failP;
    assert.equal(sess.ocrBusy, false, 'R06: failed OCR must release ocrBusy');
    assert.equal(reportedErrors.length, 1);

    const retryP = sess.runImageOcr(new Uint8Array([2]), '图片识词');
    const d4b = await waitForNextRecognize();
    d4b.resolve({ text: 'coherent', words: ['coherent'], lines: ['coherent'] });
    await retryP;
    assert.deepEqual(searched, ['coherent'], 'R06: retry after failed OCR must succeed');
    sess.dispose();
  }

  // Case 5: OCR starts -> user edits query via setQuery() -> late OCR dropped
  {
    const { sess, searched } = makeSession();
    const ocrP = sess.runImageOcr(new Uint8Array([9]), '图片识词');
    const d5 = await waitForNextRecognize();
    sess.setQuery('manual-typing');
    d5.resolve({ text: 'staleword', words: ['staleword'], lines: ['staleword'] });
    await ocrP;
    assert.deepEqual(searched, [], 'R06: late OCR after setQuery must not hijack user input');
    assert.equal(sess.query, 'manual-typing');
    sess.dispose();
  }
});

test('Stage A6 [R11 / R16]: Portal live bidirectional appearance sync, Popout same-sig cross-doc migration, and zero --ciyu-etym-cols write', () => {
  const dom1 = createTrackedDom('main');
  const dom2 = createTrackedDom('popout');
  const { CiyuUI } = loadBuiltCiyuUI(dom1);

  // 1. R11: Live bidirectional Portal sync while open (reducedTransparency, reducedMotion, dark theme, custom theme vars)
  const host = dom1.doc.createElement('div');
  host.className = 'ciyu-ui cyu ciyu-sidebar';
  dom1.doc.body.appendChild(host);

  CiyuUI.applyGlassPreferences(host, {
    liquidGlass: false,
    reducedTransparency: true,
    reducedMotion: true,
    edgeRefraction: false,
    colorTheme: 'custom',
    customTheme: { accent: '#e11d48', canvasBg: '#121318', surfaceBg: '#1b1d24', textPrimary: '#f1f5f9' },
  });

  const portal = dom1.doc.createElement('div');
  portal.className = 'ciyu-ui ciyu-palette-overlay';
  dom1.doc.body.appendChild(portal);

  const stopSync = CiyuUI.observePortalAccessibility(portal, host);
  assert.equal(portal.classList.contains('cyu'), true);
  assert.equal(portal.classList.contains('ciyu-reduced-transparency'), true);
  assert.equal(portal.dataset.reducedTransparency, 'true');
  assert.equal(portal.classList.contains('ciyu-reduced-motion'), true);
  assert.equal(portal.getAttribute('data-theme'), 'dark');
  assert.equal(portal.style.getPropertyValue('--ciyu-accent'), '#e11d48');
  assert.equal(portal.style.getPropertyValue('--ciyu-reading-bg-solid'), '#1b1d24');

  // Now toggle preferences OFF and switch back to system theme WHILE Portal stays open
  CiyuUI.applyGlassPreferences(host, {
    liquidGlass: true,
    reducedTransparency: false,
    reducedMotion: false,
    edgeRefraction: true,
    glassOpacity: 60,
    colorTheme: 'system',
  });
  assert.equal(portal.classList.contains('ciyu-reduced-transparency'), false, 'R11: turning off reducedTransparency must live-sync to open Portal');
  assert.equal(portal.dataset.reducedTransparency, 'false');
  assert.equal(portal.classList.contains('ciyu-reduced-motion'), false, 'R11: turning off reducedMotion must live-sync to open Portal');
  assert.equal(portal.getAttribute('data-theme'), null, 'R11: reverting to system theme must clear data-theme on open Portal');
  assert.equal(portal.style.getPropertyValue('--ciyu-accent'), '', 'R11: reverting custom theme must clear inline --ciyu-accent on open Portal');

  stopSync();
  assert.equal(dom1.counts().mo, 0, 'R11: closing Portal must disconnect MutationObserver with 0 leak');
  portal.remove();

  // 2. R11: Cross-document Popout migration with IDENTICAL preference signature (sig unchanged!)
  const samePrefs = {
    liquidGlass: true,
    reducedTransparency: false,
    reducedMotion: false,
    edgeRefraction: true,
    glassOpacity: 60,
    colorTheme: 'system',
  };
  assert.ok(dom1.doc.getElementById('ciyu-liquid-glass-defs'), 'main doc has SVG refraction filter');
  assert.equal(dom2.doc.getElementById('ciyu-liquid-glass-defs'), null, 'popout doc starts without SVG filter');

  // Migrate host from dom1 -> dom2 (simulating Obsidian Popout move)
  dom2.doc.body.appendChild(host);
  assert.equal(host.ownerDocument, dom2.doc);
  CiyuUI.applyGlassPreferences(host, samePrefs);
  assert.ok(
    dom2.doc.getElementById('ciyu-liquid-glass-defs'),
    'R11: moving root to Popout with identical sig MUST still initialize document-scoped SVG filter in Popout doc'
  );
  assert.equal(dom1.counts().mql, 0, 'R11: migrating to Popout must detach old main-window MQL listeners');
  assert.equal(dom2.counts().mql, 2, 'R11: migrating to Popout must attach MQL listeners to Popout window');
  CiyuUI.disposeGlassPreferences(host);
  assert.equal(dom2.counts().mql, 0, 'R11: closing Popout root must leave 0 MQL listeners');

  // 3. R16: ResultCard etymology strip sets data-cols without redundant inline --ciyu-etym-cols
  const card = CiyuUI.createResultCard(
    {
      entry: {
        id: 'w-resilience',
        term: 'resilience',
        kind: 'word',
        pronunciation: '/rɪˈzɪliəns/',
        partsOfSpeech: ['n.'],
        senses: [{ partOfSpeech: 'n.', meaningZh: '韧性；恢复力' }],
        roots: [],
        derivatives: [],
        collocations: [],
        examples: [],
        forms: [],
        morphemeAssist: {
          status: 'ready',
          word: 'resilience',
          items: [],
          roots: [],
          suffixes: [],
          family: [],
          etymology: {
            originLang: '拉丁语借词',
            verified: true,
            chain: [],
            morphemes: [
              { form: 're-', role: 'prefix', meaningZh: '回', cognates: [] },
              { form: 'sil-', role: 'root', meaningZh: '跳跃', cognates: [] },
              { form: '-ience', role: 'suffix', meaningZh: '名词后缀', cognates: [] },
            ],
          },
        },
      },
      saved: false,
      archived: false,
    },
    {}
  );
  const strip = card.element.querySelector('.ciyu-etym-strip');
  assert.ok(strip, 'ResultCard must render .ciyu-etym-strip');
  assert.equal(strip.dataset.cols, '3', 'R16: data-cols must remain intact');
  assert.equal(strip.style.getPropertyValue('--ciyu-etym-cols'), '', 'R16: redundant inline --ciyu-etym-cols must not be written');
  card.destroy();
});

test('OPT-C1: compact CSS keeps local fallback scope, specificity, literals and public host rules', () => {
  const {compactStudyCss}=require('../scripts/optimize-css.cjs');
  const bridge=':where(.ciyu-ui,.ciyu-ui *,.ciyu-ui ::before,.ciyu-ui ::after){--cy1:var(--ciyu-accent)}';
  const dark=':is(.theme-dark .cyu.cyu,.cyu.cyu[data-theme=dark])';
  const short='.cyu.cyu:is(.theme-dark *,[data-theme=dark])';
  const mix='color-mix(in srgb,var(--cy1) 12%,transparent)';
  const plain='.outside{background:'+mix+'}';
  const input=bridge+dark+' .ciyu-btn{transition:color .2s ease,opacity .3s linear;background:transparent}'+
    '.mod-windows .ciyu-ui{color:red}.cyu .ciyu-t{--sample:transparent;content:"transparent, .3s ease";mask:url(transparent)}'+
    '@media(hover:hover){'+Array.from({length:8},(_,i)=>'.cyu .ciyu-tag'+i+'{background:'+mix+'}').join('')+'}'+plain;
  const out=compactStudyCss(input);
  assert.ok(out.includes(short+' .ciyu-btn{transition:color .2s,opacity .3s linear;background:#0000}'));
  assert.deepEqual(calcSelectorSpecificity(short),calcSelectorSpecificity(dark));
  assert.ok(out.includes('.mod-windows .ciyu-ui{color:red}'));
  assert.ok(out.includes('--sample:transparent;content:"transparent, .3s ease";mask:url(transparent)'));
  assert.ok(out.includes('--cz0:color-mix(in srgb,var(--cy1) 12%,#0000)'));
  assert.equal((out.match(/background:var\(--cz0\)/g)||[]).length,8);
  assert.ok(out.includes('.outside{background:color-mix(in srgb,var(--cy1) 12%,#0000)}'));
  assert.equal(compactStudyCss(out),out);
  assert.equal(compactStudyCss(plain),plain);
  assert.equal(transformSync(out,{loader:'css'}).warnings.length,0);
});

test('OPT-C2: the compact stylesheet fits the 395000 byte budget and every private expression has a definition',()=>{
  const css=fs.readFileSync(path.join(PROJECT_ROOT,'dist/ciyu-study/styles.css'),'utf8');
  assert.ok(Buffer.byteLength(css)<=395000);
  const definitions=new Set(Array.from(css.matchAll(/(--cz\w):/g),m=>m[1]));
  assert.ok(definitions.size>0 && definitions.size<=40);
  for(const [,name] of css.matchAll(/var\((--cz\w)\)/g))assert.ok(definitions.has(name),name);
});

test('Performance: root descendant rules keep their individual class selectors and order', () => {
  for (const root of ['.ciyu-ui', '.ciyu-ui.ciyu-ui']) {
    for (const suffix of ['', ':hover', ' button']) {
      const css = `${root} .ciyu-a${suffix},${root} .ciyu-b${suffix}{color:red}`;
      assert.equal(optimizeMinifiedCss(css), css);
    }
  }
});

test('Performance: vocabulary batches reuse SVG markup and keep independent rows through the last item', () => {
  const { extractPublishedUi } = require('../scripts/visual/fixture-loader.cjs');
  const ui = extractPublishedUi(fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8'));
  const html = `<!doctype html><body><script>${ui}</script><script>
    const items = Array.from({length:81}, (_, i) => ({
      id: String(i), word: 'word'+i, meaningZh: '词', dueToday: false, nextReviewLabel: '明天'
    }));
    const spoken = [];
    const view = CiyuUI.createVocabularyView({items, searchQuery:'', dueTodayCount:0},
      {onSpeak: word => spoken.push(word)});
    const host = view.element;
    document.body.appendChild(host);
    const more = host.querySelector('.ciyu-vocab-load-more button');
    const rows = () => [...host.querySelectorAll('.ciyu-vocab-item')];
    const first = rows()[0];
    const counts = [rows().length];
    let parses = 0;
    const parse = DOMParser.prototype.parseFromString;
    DOMParser.prototype.parseFromString = function(...args) { parses++; return parse.apply(this,args); };
    more.click();
    counts.push(rows().length);
    more.click();
    counts.push(rows().length);
    const buttons = [...host.querySelectorAll('[data-vocab-speak-id]')];
    buttons[0].click();
    buttons[80].click();
    const svg = buttons.map(btn => btn.querySelector('svg'));
    document.title = JSON.stringify({ counts, parses, spoken, sameFirst: first === rows()[0],
      unique: new Set(rows().map(row => row.dataset.vocabId)).size, finished: !more.isConnected,
      icons: new Set(svg).size === 81 && svg.every(icon => icon && icon.isEqualNode(svg[0])) });
    view.destroy();
  </script></body>`;
  const dump = dumpChromeHtml(findChrome({ requireBrowser: true }), html);
  const title = /<title>([^<]+)<\/title>/.exec(dump);
  assert.ok(title, 'Chromium must evaluate the vocabulary list');
  assert.deepEqual(JSON.parse(title[1].replace(/&quot;/g, '"')), {
    counts: [40, 80, 81], parses: 0, spoken: ['word0', 'word80'],
    sameFirst: true, unique: 81, finished: true, icons: true,
  });
});

test('Host: long vocabulary groups preserve the boundary, partial tail, row order and focus', () => {
  const { extractPublishedUi } = require('../scripts/visual/fixture-loader.cjs');
  const ui = extractPublishedUi(fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8'));
  const css = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const html = `<!doctype html><style>${css}</style><body class="ciyu-ui cyu"><script>${ui}</script><script>
    const items = Array.from({length:201}, (_, i) => ({
      id:String(i), word:'word'+i, meaningZh:'词', dueToday:false, nextReviewLabel:'明天'
    }));
    const result = [];
    for (const count of [200,201]) {
      const v = CiyuUI.createVocabularyView({items:items.slice(0,count), searchQuery:'', dueTodayCount:0}, {});
      document.body.appendChild(v.element);
      const list = v.element.querySelector('.ciyu-vocab-list');
      const first = list.querySelector('.ciyu-vocab-word');
      const more = v.element.querySelector('.ciyu-vocab-load-more button');
      for(let i=0; i<6 && more.isConnected; i++) more.click();
      const rows = [...list.querySelectorAll('.ciyu-vocab-item')];
      const last = rows.at(-1).querySelector('.ciyu-vocab-word');
      last.focus();
      result.push([list.tagName,list.children.length,rows.length,
        rows.every((r,i)=>r.dataset.vocabId===String(i)),document.activeElement===last,
        !more.isConnected, first===list.querySelector('.ciyu-vocab-word'),
        getComputedStyle(rows[8],'::before').content!=='none']);
      if (count===201) result.push([list.getAttribute('role'),list.lastElementChild.children.length,
        getComputedStyle(list.firstElementChild).contentVisibility, getComputedStyle(rows[0]).contentVisibility]);
      v.destroy();v.element.remove();
    }
    document.title=JSON.stringify(result);
  </script></body>`;
  const dump = dumpChromeHtml(findChrome({requireBrowser:true}), html);
  assert.deepEqual(JSON.parse(/<title>([^<]+)<\/title>/.exec(dump)[1]), [
    ['UL',200,200,true,true,true,true,true], ['DIV',26,201,true,true,true,true,true],
    ['list',1,'auto','visible'],
  ]);
});

test('Host: continued editing keeps required and optional fields visible in a short dialog', () => {
  const { extractPublishedUi } = require('../scripts/visual/fixture-loader.cjs');
  const ui = extractPublishedUi(fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8'));
  const css = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const html = `<!doctype html><style>${css}</style><body><script>${ui}</script><script>
    const editor = CiyuUI.createEntryEditorModal({
      open: true, title: '编辑词条', values: { term: 'iris', translation: '鸢尾' }
    });
    document.body.append(editor.element);
    const dialog = editor.element.querySelector('.ciyu-entry-editor-dialog');
    dialog.style.maxHeight = '360px';
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    queueMicrotask(() => {
      const result = [];
      for (const name of ['translation', 'otherMeanings', 'roots', 'note']) {
        const field = () => dialog.querySelector('[data-entry-field="' + name + '"]');
        const group = field().closest('details');
        if (group) group.open = true;
        field().value = '合成样例';
        field().dispatchEvent(new Event('input', { bubbles: true }));
        escape();
        escape();
        const target = field();
        const box = target.getBoundingClientRect();
        const body = dialog.querySelector('.ciyu-modal-body').getBoundingClientRect();
        const hit = y => document.elementFromPoint(box.left + box.width / 2, y) === target;
        result.push(document.activeElement === target && target.value === '合成样例' &&
          box.top >= body.top + 6 && box.bottom <= body.bottom - 6 &&
          hit(box.top + 4) && hit(box.bottom - 4));
      }
      document.title = JSON.stringify(result);
      editor.destroy();
    });
  </script></body>`;
  const dump = dumpChromeHtml(findChrome({requireBrowser:true}), html);
  assert.deepEqual(JSON.parse(/<title>([^<]+)<\/title>/.exec(dump)[1]), [true, true, true, true]);
});
