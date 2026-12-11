'use strict';

/**
 * 方案 1：真实 DOM 交互 E2E 回归套件（零字符串 grep 凑数）
 * 真实挂载编译后的 CiyuUI 组件（ResultCard / SelectionPopover / LookupView / ReviewView /
 * ExamWorkspaceView / ListeningIntensiveView / SegmentedNav），真实派发 pointer / click /
 * dblclick / focus / mouseup / keydown 事件并步进 requestAnimationFrame 时钟，验证 8 条高危交互链路 +
 * iCloud 多端三方冲突合并与 30 天趋势计算。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMiniDom() {
  let perfNowMs = 1000;
  let rafSeq = 1;
  const rafQueue = new Map();
  let timerSeq = 1;
  const timers = new Map();
  const clipboardWrites = [];
  let activeSelection = { isCollapsed: true, anchorNode: null, toString: () => '' };
  let doc = null;

  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    add(...cls) { for (const c of cls) if (c) this._set.add(c); }
    remove(...cls) { for (const c of cls) this._set.delete(c); }
    contains(c) { return this._set.has(c); }
    toggle(c, force) {
      if (force === true) { this._set.add(c); return true; }
      if (force === false) { this._set.delete(c); return false; }
      if (this._set.has(c)) { this._set.delete(c); return false; }
      this._set.add(c); return true;
    }
    toString() { return [...this._set].join(' '); }
  }

  class FakeStyle {
    constructor() { this._props = Object.create(null); }
    setProperty(k, v) {
      if (v === '' || v === null || v === undefined) delete this._props[k];
      else this._props[k] = String(v);
    }
    removeProperty(k) { delete this._props[k]; }
    getPropertyValue(k) { return this._props[k] || ''; }
    get width() { return this._props.width || ''; }
    set width(v) { this.setProperty('width', v); }
    get height() { return this._props.height || ''; }
    set height(v) { this.setProperty('height', v); }
    get left() { return this._props.left || ''; }
    set left(v) { this.setProperty('left', v); }
    get top() { return this._props.top || ''; }
    set top(v) { this.setProperty('top', v); }
    get opacity() { return this._props.opacity || ''; }
    set opacity(v) { this.setProperty('opacity', v); }
    get transform() { return this._props.transform || ''; }
    set transform(v) { this.setProperty('transform', v); }
    get transformOrigin() { return this._props['transform-origin'] || ''; }
    set transformOrigin(v) { this.setProperty('transform-origin', v); }
    get transition() { return this._props.transition || ''; }
    set transition(v) { this.setProperty('transition', v); }
    get cursor() { return this._props.cursor || ''; }
    set cursor(v) { this.setProperty('cursor', v); }
    get zIndex() { return this._props['z-index'] || ''; }
    set zIndex(v) { this.setProperty('z-index', v); }
  }

  class FakeEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = init.bubbles !== false;
      this.cancelable = init.cancelable !== false;
      this.defaultPrevented = false;
      this._stopped = false;
      this._immediateStopped = false;
      this.target = null;
      this.currentTarget = null;
      Object.assign(this, init);
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this._stopped = true; }
    stopImmediatePropagation() { this._stopped = true; this._immediateStopped = true; }
  }

  function matchesSimpleSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts.some(p => matchesSimpleSelector(el, p));
    // Handle descendant combinators ("A B")
    const chain = sel.trim().split(/\s+/);
    if (chain.length > 1) {
      if (!matchesCompound(el, chain[chain.length - 1])) return false;
      let cur = el.parentNode;
      let idx = chain.length - 2;
      while (cur && idx >= 0) {
        if (matchesCompound(cur, chain[idx])) idx--;
        cur = cur.parentNode;
      }
      return idx < 0;
    }
    return matchesCompound(el, sel.trim());
  }

  function matchesCompound(el, compound) {
    if (!el || el.nodeType !== 1) return false;
    let rest = compound;
    // Tag prefix
    const tagM = /^([a-zA-Z0-9_-]+)/.exec(rest);
    if (tagM) {
      if (el.tagName.toLowerCase() !== tagM[1].toLowerCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    // Match .class and [attr="val"] / [attr]
    const tokRe = /\.([a-zA-Z0-9_-]+)|\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
    let m;
    while ((m = tokRe.exec(rest)) !== null) {
      if (m[1]) {
        if (!el.classList.contains(m[1])) return false;
      } else if (m[2]) {
        const attr = m[2].trim();
        const expected = m[3] ?? m[4] ?? m[5];
        const actual = el.getAttribute(attr);
        if (expected === undefined) {
          if (actual === null) return false;
        } else if (actual !== expected) {
          return false;
        }
      }
    }
    return true;
  }

  class FakeNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentNode = null;
      this.childNodes = [];
      this.ownerDocument = doc;
      this._listeners = new Map();
    }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc || cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const c of [...child.childNodes]) this.appendChild(c);
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        this.appendChild(typeof n === 'string' ? doc.createTextNode(n) : n);
      }
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = this.childNodes.indexOf(ref);
      child.parentNode = this;
      if (idx < 0) this.childNodes.push(child);
      else this.childNodes.splice(idx, 0, child);
      return child;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of [...this.childNodes]) c.parentNode = null;
      this.childNodes = [];
      this.append(...nodes);
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    cloneNode(deep = false) {
      if (this.nodeType === 3) return doc.createTextNode(this._text);
      if (this.nodeType === 1) {
        const copy = doc.createElement(this.tagName);
        copy.className = this.className;
        for (const [k, v] of this._attrs.entries()) copy.setAttribute(k, v);
        copy.hidden = this.hidden;
        if (deep) {
          for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
        }
        return copy;
      }
      return doc.createDocumentFragment();
    }
    get firstChild() { return this.childNodes[0] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 ? this.parentNode.childNodes[idx + 1] || null : null;
    }
    get children() { return this.childNodes.filter(c => c.nodeType === 1); }
    get childElementCount() { return this.children.length; }
    get textContent() {
      if (this.nodeType === 3) return this._text || '';
      return this.childNodes.map(c => c.textContent).join('');
    }
    set textContent(v) {
      if (this.nodeType === 3) { this._text = String(v ?? ''); return; }
      for (const c of [...this.childNodes]) c.parentNode = null;
      this.childNodes = [];
      if (v !== '' && v !== null && v !== undefined) {
        this.appendChild(doc.createTextNode(String(v)));
      }
    }
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push({ fn, capture });
    }
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(type, list.filter(x => !(x.fn === fn && x.capture === capture)));
    }
    dispatchEvent(event) {
      const ev = event instanceof FakeEvent ? event : new FakeEvent(event.type, event);
      ev.target = this;
      const path = [];
      let cur = this;
      while (cur) { path.push(cur); cur = cur.parentNode; }
      if (path[path.length - 1] !== doc && this.isConnected) path.push(doc);
      path.push(win);
      // Capture phase (top -> target)
      for (let i = path.length - 1; i >= 0; i--) {
        const node = path[i];
        ev.currentTarget = node;
        for (const item of [...(node._listeners?.get(ev.type) || [])]) {
          if (item.capture || i === 0) {
            if (i === 0 && !item.capture) continue;
            item.fn.call(node, ev);
            if (ev._immediateStopped) break;
          }
        }
        if (ev._stopped) return !ev.defaultPrevented;
      }
      // Bubble phase (target -> top)
      for (let i = 0; i < path.length; i++) {
        if (i > 0 && !ev.bubbles) break;
        const node = path[i];
        ev.currentTarget = node;
        for (const item of [...(node._listeners?.get(ev.type) || [])]) {
          if (!item.capture) {
            item.fn.call(node, ev);
            if (ev._immediateStopped) break;
          }
        }
        if (ev._stopped) break;
      }
      return !ev.defaultPrevented;
    }
  }

  class FakeText extends FakeNode {
    constructor(text) { super(3); this._text = String(text ?? ''); }
  }

  class FakeElement extends FakeNode {
    constructor(tagName) {
      super(1);
      this.tagName = String(tagName).toUpperCase();
      this.classList = new FakeClassList(this);
      this.style = new FakeStyle();
      this._attrs = new Map();
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.value = '';
      this.defaultValue = '';
      this.checked = false;
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.isContentEditable = false;
      this._selectedCount = 0;
      this._rect = { left: 20, top: 40, width: 320, height: 32, right: 340, bottom: 72 };
      this.dataset = new Proxy({}, {
        get: (_, key) => {
          const attr = 'data-' + String(key).replace(/[A-Z]/g, m => '-' + m.toLowerCase());
          const v = this._attrs.get(attr);
          return v === undefined ? undefined : v;
        },
        set: (_, key, val) => {
          const attr = 'data-' + String(key).replace(/[A-Z]/g, m => '-' + m.toLowerCase());
          this._attrs.set(attr, String(val));
          return true;
        },
        deleteProperty: (_, key) => {
          const attr = 'data-' + String(key).replace(/[A-Z]/g, m => '-' + m.toLowerCase());
          this._attrs.delete(attr);
          return true;
        },
      });
    }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList._syncFromString(v); }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this._attrs.set(key, val);
      if (key === 'class') this.classList._syncFromString(val);
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'class') return this.className;
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    setCssProps(props) {
      for (const [k, v] of Object.entries(props || {})) this.style.setProperty(k, v);
    }
    setCssStyles(styles) {
      for (const [k, v] of Object.entries(styles || {})) this.style.setProperty(k, v);
    }
    createEl(tag, opts) {
      const child = doc.createElement(tag);
      if (opts?.cls) child.className = opts.cls;
      if (opts?.text !== undefined) child.textContent = opts.text;
      this.appendChild(child);
      return child;
    }
    createSvg(tag, opts) {
      const child = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      if (opts?.cls) child.className = opts.cls;
      if (opts?.attr) {
        for (const [k, v] of Object.entries(opts.attr)) child.setAttribute(k, String(v));
      }
      this.appendChild(child);
      return child;
    }
    getBoundingClientRect() {
      if (this.hidden) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
      return { ...this._rect };
    }
    scrollIntoView() {}
    scrollTo() {}
    setPointerCapture() {}
    releasePointerCapture() {}
    hasPointerCapture() { return false; }
    focus() {
      doc.activeElement = this;
      this.dispatchEvent(new FakeEvent('focus', { bubbles: false }));
    }
    blur() {
      if (doc.activeElement === this) doc.activeElement = doc.body;
      this.dispatchEvent(new FakeEvent('blur', { bubbles: false }));
    }
    select() {
      this._selectedCount++;
      this.selectionStart = 0;
      this.selectionEnd = String(this.value || '').length;
    }
    click() {
      this.dispatchEvent(new FakeEvent('click', { bubbles: true }));
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const c of node.childNodes) {
          if (c.nodeType === 1) {
            if (matchesSimpleSelector(c, sel)) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  doc = new FakeNode(9);
  doc.ownerDocument = doc;
  doc.documentElement = new FakeElement('html');
  doc.documentElement.parentNode = doc;
  doc.body = new FakeElement('body');
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  doc.createElement = tag => new FakeElement(tag);
  doc.createElementNS = (_ns, tag) => new FakeElement(tag);
  doc.createTextNode = text => new FakeText(text);
  doc.createDocumentFragment = () => new FakeNode(11);
  doc.querySelector = sel => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = sel => doc.documentElement.querySelectorAll(sel);
  doc.getSelection = () => activeSelection;

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    _listeners: new Map(),
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push({ fn, capture });
    },
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(type, list.filter(x => !(x.fn === fn && x.capture === capture)));
    },
    dispatchEvent(ev) {
      for (const item of [...(this._listeners.get(ev.type) || [])]) item.fn.call(win, ev);
      return !ev.defaultPrevented;
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(cb, ms) {
      const id = timerSeq++;
      timers.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(cb, ms) {
      const id = timerSeq++;
      timers.set(id, { cb, ms });
      return id;
    },
    clearInterval(id) { timers.delete(id); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    navigator: {
      clipboard: {
        writeText: async text => { clipboardWrites.push(text); },
      },
      userAgent: 'Macintosh',
      maxTouchPoints: 0,
    },
    performance: { now: () => perfNowMs },
    HTMLElement: FakeElement,
    HTMLInputElement: FakeElement,
    HTMLTextAreaElement: FakeElement,
    HTMLButtonElement: FakeElement,
    HTMLDetailsElement: FakeElement,
    Node: FakeNode,
    Event: FakeEvent,
    KeyboardEvent: FakeEvent,
    MouseEvent: FakeEvent,
    PointerEvent: FakeEvent,
    CustomEvent: FakeEvent,
  };
  doc.defaultView = win;

  return {
    window: win,
    document: doc,
    FakeEvent,
    clipboardWrites,
    setSelection(sel) { activeSelection = sel; },
    stepRaf(deltaMs) {
      perfNowMs += deltaMs;
      const pending = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of pending) cb(perfNowMs);
      return pending.length;
    },
    pendingRafCount: () => rafQueue.size,
    advanceNow(deltaMs) { perfNowMs += deltaMs; },
  };
}

function loadRuntimeWithDom(dom) {
  const code = readFileSync(path.join(__dirname, '../dist/ciyu-study/main.js'), 'utf8');
  const exportHook = '\nmodule.exports.__test = { CiyuUI, initialData, computeDataQuickSig, mergePersistedData, computeRetentionTrend30d, getCiyuDiagnostics, ciyuDiagLog };';
  const mod = { exports: {} };
  const fakeObsidian = {
    Plugin: class {
      constructor() {
        this.app = { vault: { adapter: {} }, workspace: {} };
        this.manifest = { id: 'ciyu-study', version: '2.1.5' };
      }
      loadData() { return Promise.resolve(null); }
      saveData() { return Promise.resolve(); }
    },
    ItemView: class {},
    Modal: class {},
    FuzzySuggestModal: class {},
    SuggestModal: class {},
    Notice: class {},
    Menu: class {},
    Setting: class {},
    PluginSettingTab: class {},
    TFile: class {},
    TFolder: class {},
    MarkdownView: class {},
    Platform: { isMacOS: true, isDesktop: true, isMobile: false },
    normalizePath: p => p,
    requestUrl: async () => ({ status: 200, text: '', json: {} }),
  };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: id => (id === 'obsidian' ? fakeObsidian : require(id)),
    window: dom.window,
    document: dom.document,
    navigator: dom.window.navigator,
    performance: dom.window.performance,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    setTimeout: dom.window.setTimeout.bind(dom.window),
    clearTimeout: dom.window.clearTimeout.bind(dom.window),
    setInterval: dom.window.setInterval.bind(dom.window),
    clearInterval: dom.window.clearInterval.bind(dom.window),
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    HTMLDetailsElement: dom.window.HTMLDetailsElement,
    Node: dom.window.Node,
    Event: dom.window.Event,
    KeyboardEvent: dom.window.KeyboardEvent,
    MouseEvent: dom.window.MouseEvent,
    PointerEvent: dom.window.PointerEvent,
    CustomEvent: dom.window.CustomEvent,
    console,
    URL,
    Buffer,
    TextEncoder,
    TextDecoder,
    structuredClone,
    Date,
    Math,
    Promise,
    Set,
    Map,
    WeakMap,
    Proxy,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
    AbortController,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code + exportHook, sandbox, { filename: 'dist/ciyu-study/main.js' });
  return { PluginClass: mod.exports, ...mod.exports.__test, sandbox };
}

test('E2E Flow 1: ResultCard click-any-word mounts real micro-peek bubble even when external note has active text selection', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const externalNote = dom.document.createElement('div');
  externalNote.textContent = 'External selected sentence in note';
  dom.document.body.appendChild(externalNote);
  // 模拟左侧笔记仍高亮选中整句（历史真实 Bug 复现场景）
  dom.setSelection({ isCollapsed: false, anchorNode: externalNote.firstChild, toString: () => 'External selected' });

  const peekedWords = [];
  const handle = CiyuUI.createResultCard(
    {
      entry: {
        id: 'sent-1',
        term: 'Students cultivate cultural confidence.',
        kind: 'sentence',
        senses: [{ meaningZh: '学生培养文化自信。', partOfSpeech: '' }],
        partsOfSpeech: [],
        derivatives: [],
        collocations: [],
        examples: [],
        forms: [],
        inVocabulary: false,
      },
    },
    {
      onPeekWord: async word => {
        peekedWords.push(word);
        return { word: 'cultivate', phonetic: "'kʌltɪveɪt", meaningZh: 'v. 培养；耕作', inVocabulary: false };
      },
    }
  );
  dom.document.body.appendChild(handle.element);

  const tokens = handle.element.querySelectorAll('.ciyu-peek-word');
  const cultivateTok = tokens.find(t => t.textContent === 'cultivate');
  assert.ok(cultivateTok, 'Sentence must tokenize "cultivate" into clickable span');

  cultivateTok.dispatchEvent(new dom.FakeEvent('pointerdown', { clientX: 80, clientY: 60 }));
  cultivateTok.dispatchEvent(new dom.FakeEvent('pointerup', { clientX: 81, clientY: 60 }));
  cultivateTok.click();
  await new Promise(r => setImmediate(r));

  assert.deepEqual(peekedWords, ['cultivate'], 'Clicking word token must invoke onPeekWord despite external note selection');
  const bubble = dom.document.body.querySelector('.ciyu-inline-peek-bubble');
  assert.ok(bubble, 'Micro-peek bubble must actually mount onto document.body');
  assert.equal(bubble.getAttribute('role'), 'dialog');
  assert.ok(bubble.textContent.includes('培养；耕作'), 'Bubble must display returned Chinese gloss');
  assert.ok(bubble.style.getPropertyValue('left').endsWith('px'), 'Bubble must position left via style.setProperty');
  assert.ok(bubble.style.getPropertyValue('top').endsWith('px'), 'Bubble must position top via style.setProperty');

  // Re-clicking same token toggles bubble closed
  cultivateTok.click();
  assert.equal(dom.document.body.querySelector('.ciyu-inline-peek-bubble'), null, 'Re-clicking same word must close micro-peek bubble');
  handle.destroy();
});

test('E2E Flow 2: SelectionPopover dblclick on mini-bar & header toggles full card vs 2-line mini-bar', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const anchorRect = { left: 120, top: 140, width: 80, height: 22, right: 200, bottom: 162 };
  const handle = CiyuUI.createSelectionPopover(
    {
      visible: true,
      anchorRect,
      miniBarMode: true,
      entry: {
        id: 'w-1',
        term: 'resilience',
        kind: 'word',
        phonetic: "rɪ'zɪliəns",
        partsOfSpeech: ['n.'],
        senses: [{ meaningZh: 'n. 韧性；恢复力', partOfSpeech: 'n.' }],
        derivatives: [],
        collocations: [],
        examples: [],
        forms: [],
        inVocabulary: false,
      },
    },
    {}
  );
  dom.document.body.appendChild(handle.element);

  const miniBar = handle.element.querySelector('.ciyu-mini-peek-bar');
  const header = handle.element.querySelector('.ciyu-popover-header');
  assert.ok(miniBar && header, 'Popover must render both miniBar and header');
  assert.equal(miniBar.hidden, false, 'Initial miniBarMode:true must show mini-bar');

  // Double-click mini-bar -> expand full card
  miniBar.dispatchEvent(new dom.FakeEvent('dblclick', { bubbles: true }));
  assert.equal(miniBar.hidden, true, 'Double-clicking mini-bar must expand to full card');

  // Double-click header -> collapse back to mini-bar
  header.dispatchEvent(new dom.FakeEvent('dblclick', { bubbles: true }));
  assert.equal(miniBar.hidden, false, 'Double-clicking header must collapse back to mini-bar');
  handle.destroy();
});

test('E2E Flow 3: LookupView first-click auto-select-all and A/S/R/C single-key hotkeys', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const events = [];
  const entry = {
    id: 'lk-1',
    term: 'resilience',
    kind: 'word',
    partsOfSpeech: ['n.'],
    senses: [{ meaningZh: 'n. 韧性；恢复力', partOfSpeech: 'n.' }],
    derivatives: [],
    collocations: [],
    examples: [],
    forms: [],
    inVocabulary: false,
  };
  const handle = CiyuUI.createLookupView(
    { query: 'resilience', status: 'success', result: entry },
    {
      onSaveToToday: e => events.push(`archive:${e.term}`),
      onAddToVocabulary: e => events.push(`vocab:${e.term}`),
      onSpeak: e => events.push(`speak:${e.term}`),
    }
  );
  dom.document.body.appendChild(handle.element);

  // First-click auto-select-all
  const input = handle.element.querySelector('.ciyu-search-input');
  assert.ok(input);
  input.focus();
  assert.equal(input._selectedCount, 1, 'Focusing non-empty search input must call select()');
  const upEv = new dom.FakeEvent('mouseup', { bubbles: true, cancelable: true });
  input.dispatchEvent(upEv);
  assert.equal(upEv.defaultPrevented, true, 'First mouseup after focus must preventDefault to keep selection');
  input.blur();

  // Single-key A / S / R / C
  for (const key of ['a', 's', 'r', 'c']) {
    dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key, bubbles: true }));
  }
  await new Promise(r => setImmediate(r));
  assert.deepEqual(events, ['archive:resilience', 'vocab:resilience', 'speak:resilience']);
  assert.equal(dom.clipboardWrites[0], 'n. 韧性；恢复力', 'Pressing C must copy Chinese gloss to clipboard');
  handle.destroy();
});

test('E2E Flow 4: ReviewView 1-4 order (1=easy..4=again), Spacebar 220ms anti-bounce guard, and RetentionTrendCard SVG on completion', () => {
  const dom = createMiniDom();
  const { CiyuUI, computeRetentionTrend30d } = loadRuntimeWithDom(dom);
  const rated = [];
  let revealedCalls = 0;

  const baseProps = {
    status: 'active',
    mode: 'word',
    revealed: false,
    currentIndex: 0,
    totalCount: 2,
    currentCard: {
      id: 'card-1',
      word: 'resilience',
      meaningZh: 'n. 韧性',
      intervals: { easy: '6天', good: '3天', hard: '1天', again: '本轮回炉' },
    },
  };
  const handle = CiyuUI.createReviewView(baseProps, {
    onReveal: () => { revealedCalls++; },
    onRate: (id, grade) => { rated.push(`${id}:${grade}`); },
  });
  dom.document.body.appendChild(handle.element);

  // Space reveals unrevealed card
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
  assert.equal(revealedCalls, 1, 'Pressing Space on unrevealed card must reveal');

  // Update to revealed -> immediate Space within 220ms must be blocked
  handle.update({ ...baseProps, revealed: true });
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
  assert.equal(rated.length, 0, 'Immediate Space within 220ms after reveal must not double-rate');

  // Verify 1 -> easy, 2 -> good, 3 -> hard, 4 -> again
  for (const k of ['1', '2', '3', '4']) {
    dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: k, bubbles: true }));
  }
  assert.deepEqual(rated, ['card-1:easy', 'card-1:good', 'card-1:hard', 'card-1:again']);

  // Verify RetentionTrendCard mounts SVG polyline & bars on completion screen
  const now = Date.now();
  const trend = computeRetentionTrend30d([
    {
      id: 'c1', term: 'resilience', intervalDays: 10, repetitions: 4,
      reviews: [
        { at: now - 2 * 86_400_000, grade: 'good' },
        { at: now - 86_400_000, grade: 'easy' },
        { at: now, grade: 'good' },
      ],
    },
  ], 14);
  handle.update({
    ...baseProps,
    status: 'completed',
    summary: { totalReviewed: 3, againCount: 0, hardCount: 0, goodCount: 2, easyCount: 1 },
    trend30d: trend,
  });
  const trendCard = handle.element.querySelector('.ciyu-trend-card');
  assert.ok(trendCard, 'Completed review screen must render RetentionTrendCard');
  assert.ok(trendCard.querySelector('.ciyu-trend-line'), 'Trend SVG must render retention polyline');
  assert.ok(trendCard.querySelectorAll('.ciyu-trend-bar').length >= 3, 'Trend SVG must render daily review volume bars');
  handle.destroy();
});

test('E2E Flow 5 & 6: ListeningIntensiveView & ExamWorkspaceView 120Hz rAF smooth progress bar glide, monotonic guard, zero DOM teardown, and Banked Cloze auto-advance', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. ListeningIntensiveView 120Hz rAF glide
  const listeningProps = {
    examLevel: 'cet6',
    paperId: 'cet6-202506-1',
    paperTitle: '2025年6月六级第1套',
    activeSection: 'A',
    activeGroupId: 'g1',
    clipMode: 'full',
    transcriptMode: 'bilingual',
    audioState: 'ready',
    playing: true,
    playbackRate: 1.5,
    currentTimeSec: 20,
    durationSec: 200,
    mistakeByQuestion: {},
    groups: [
      {
        id: 'g1',
        section: 'A',
        title: 'Conversation 1',
        questionRange: '1–4',
        startSec: 0,
        endSec: 200,
        segments: [{ id: 'seg1', textEn: 'Hello world.', textZh: '你好世界。', startSec: 0, endSec: 5 }],
        questions: [{ number: 1, stem: 'Q1', options: [{ key: 'A', text: 'opt A' }], answerKey: 'A' }],
      },
    ],
  };
  const lHandle = CiyuUI.createListeningIntensiveView(listeningProps, {});
  dom.document.body.appendChild(lHandle.element);

  const barBefore = lHandle.element.querySelector('.ciyu-scrubber-bar');
  const fill = lHandle.element.querySelector('.ciyu-scrubber-fill');
  assert.ok(barBefore && fill);
  assert.equal(barBefore.getAttribute('aria-orientation'), 'horizontal');
  assert.equal(fill.style.width, '10.000%');
  assert.ok(dom.pendingRafCount() >= 1, 'Playing listening bar must schedule rAF smooth glide');

  // Step 500ms at 1.5x -> +0.75s -> 20.75 / 200 = 10.375%
  dom.stepRaf(500);
  assert.equal(fill.style.width, '10.375%', 'rAF must smoothly glide progress bar proportional to playbackRate');

  // Simulate timeupdate arriving slightly behind (20.55s) -> monotonic guard prevents backwards stutter & preserves DOM node
  lHandle.update({ ...listeningProps, currentTimeSec: 20.55 });
  assert.strictEqual(lHandle.element.querySelector('.ciyu-scrubber-bar'), barBefore, 'FNV-1a fast path must patch in-place without rebuilding scrubber DOM');
  assert.equal(fill.style.width, '10.375%', 'Monotonic anti-jitter guard must never jump thumb backwards on minor timeupdate lag');

  // Pause -> stops rAF loop cleanly
  lHandle.update({ ...listeningProps, playing: false, currentTimeSec: 21 });
  assert.equal(dom.pendingRafCount(), 0, 'Pausing playback must cancel rAF glide immediately');
  lHandle.destroy();

  // 2. ExamWorkspaceView Banked Cloze auto-advance + embedded 120Hz rAF glide + keyboard flow
  const selectedBlanks = [];
  const answered = [];
  const audioActs = [];
  const examProps = {
    mode: 'paper',
    activeSection: 'listening',
    activeBankedNo: 26,
    papers: [],
    mistakeByQuestion: {},
    activePaper: {
      paperId: 'cet6-202506-1',
      title: '2025年6月六级第1套',
      writing: { directions: 'Write an essay.', prompt: 'Topic' },
      listening: {
        playing: true,
        currentTimeSec: 10,
        durationSec: 100,
        playbackRate: 1,
        groups: [],
      },
      bankedCloze: {
        directions: 'Fill in blanks.',
        paragraphsWithBlanks: ['The quick __26__ fox jumps __27__ the lazy __28__ dog.'],
        wordBank: [
          { key: 'A', word: 'brown' },
          { key: 'B', word: 'over' },
        ],
        questions: [
          { number: 26, answerKey: 'A' },
          { number: 27, answerKey: 'B' },
          { number: 28, answerKey: 'A' },
        ],
      },
      matching: { directions: '', paragraphs: [], questions: [] },
      carefulReading: { directions: '', passages: [] },
      translation: { directions: '', sourceZh: '' },
      answers: {},
    },
  };
  const eHandle = CiyuUI.createExamWorkspaceView(examProps, {
    onSelectBankedBlank: no => selectedBlanks.push(no),
    onAnswerObjective: (no, key) => answered.push(`${no}:${key}`),
    onToggleEmbeddedPlay: () => audioActs.push('toggle'),
    onStepEmbeddedAudio: d => audioActs.push(`step:${d}`),
  });
  dom.document.body.appendChild(eHandle.element);

  const embedFill = eHandle.element.querySelector('.ciyu-paper-scrubber-bar .ciyu-scrubber-fill');
  const embedBar = eHandle.element.querySelector('.ciyu-paper-scrubber-bar');
  assert.ok(embedFill && embedBar);
  assert.equal(embedFill.style.width, '10.000%');
  dom.stepRaf(250);
  assert.equal(embedFill.style.width, '10.250%', 'Embedded listening scrubber must glide smoothly via rAF');

  // Keyboard flow on embedded scrubber
  embedBar.focus();
  eHandle.element.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
  eHandle.element.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.deepEqual(audioActs, ['toggle', 'step:5']);

  // Banked Cloze word click auto-advances blank 26 -> 27
  const firstWordBtn = eHandle.element.querySelector('.ciyu-bc-word-main');
  assert.ok(firstWordBtn);
  firstWordBtn.click();
  assert.deepEqual(selectedBlanks, [27], 'Clicking word bank item must call onSelectBankedBlank(27)');
  assert.deepEqual(answered, ['26:A'], 'Clicking word bank item must answer active blank 26');
  eHandle.destroy();
});

test('E2E Flow 7: SegmentedNav hideExamTab 4-tab minimal mode skips hidden exam tab on ArrowRight', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const switched = [];
  const nav = CiyuUI.createSegmentedNav(
    { activeTab: 'archive', dueTodayCount: 2, hideExamTab: true },
    { onTabChange: tab => switched.push(tab) }
  );
  dom.document.body.appendChild(nav.element);

  const examBtn = nav.element.querySelector('button[data-tab-id="exams"]');
  const archiveBtn = nav.element.querySelector('button[data-tab-id="archive"]');
  assert.ok(examBtn && archiveBtn);
  assert.equal(examBtn.hidden, true, 'hideExamTab:true must hide exams tab button');
  assert.equal(nav.element.dataset.tabCount, '4');

  archiveBtn.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.deepEqual(switched, ['lookup'], 'ArrowRight from archive in 4-tab mode must wrap to lookup, skipping hidden exams');
  nav.destroy();
});

test('E2E Flow 8: Plan 2 Mac + iPad iCloud 3-way data.json conflict merge preserves both devices without data loss', async () => {
  const dom = createMiniDom();
  const { PluginClass, initialData, mergePersistedData, getCiyuDiagnostics } = loadRuntimeWithDom(dom);

  const base = initialData({
    version: 1,
    settings: { dailyGoalWords: 10, colorTheme: 'system' },
    cards: [
      { id: 'c1', term: 'resilience', translation: 'n. 韧性', updatedAt: '2026-12-10T08:00:00Z', repetitions: 1, note: '' },
      { id: 'c-del', term: 'obsolete', translation: 'a. 过时的', updatedAt: '2026-12-10T08:00:00Z', repetitions: 1 },
    ],
    mistakes: [{ id: 'm1', questionNo: 1, wrongCount: 1, updatedAt: '2026-12-10T08:00:00Z' }],
  });

  // Mac edits dailyGoalWords=20, adds c-mac, deletes c-del, adds note on c1
  const localDraft = structuredClone(base);
  localDraft.settings.dailyGoalWords = 20;
  localDraft.cards = localDraft.cards.filter(c => c.id !== 'c-del');
  localDraft.cards[0].note = 'Mac personal note';
  localDraft.cards[0].updatedAt = '2026-12-10T09:00:00Z';
  localDraft.cards.push({ id: 'c-mac', term: 'pragmatic', translation: 'a. 务实的', updatedAt: '2026-12-10T09:00:00Z', repetitions: 0 });

  // iPad concurrently switches colorTheme='apple-dark', reviews c1 (newer ts + reps=3), adds c-ipad, bumps m1 wrongCount=2
  const diskData = structuredClone(base);
  diskData.settings.colorTheme = 'apple-dark';
  diskData.cards[0].repetitions = 3;
  diskData.cards[0].updatedAt = '2026-12-10T10:00:00Z';
  diskData.cards.push({ id: 'c-ipad', term: 'ubiquitous', translation: 'a. 无处不在的', updatedAt: '2026-12-10T10:00:00Z', repetitions: 1 });
  diskData.mistakes[0].wrongCount = 2;
  diskData.mistakes[0].updatedAt = '2026-12-10T10:00:00Z';

  const merged = mergePersistedData(base, localDraft, diskData);
  assert.equal(merged.settings.dailyGoalWords, 20, 'Mac setting edit must survive');
  assert.equal(merged.settings.colorTheme, 'apple-dark', 'iPad setting edit must survive');
  const ids = merged.cards.map(c => c.id);
  assert.ok(ids.includes('c1') && ids.includes('c-mac') && ids.includes('c-ipad'), 'Cards added on both Mac and iPad must both survive');
  assert.equal(ids.includes('c-del'), false, 'Single-side intentional deletion must be honored');
  const mergedC1 = merged.cards.find(c => c.id === 'c1');
  assert.equal(mergedC1.repetitions, 3, 'Newer iPad review progress must win');
  assert.equal(mergedC1.note, 'Mac personal note', 'Mac note must be preserved onto winning card');
  assert.equal(merged.mistakes[0].wrongCount, 2, 'Higher mistake wrongCount must survive');

  // Verify Plugin._saveWithConflictMerge detects live external iCloud change and logs diagnostic entry
  const plugin = new PluginClass();
  let diskBlob = structuredClone(base);
  plugin.loadData = async () => structuredClone(diskBlob);
  plugin.saveData = async d => { diskBlob = structuredClone(d); };
  plugin.refresh = () => {};
  plugin.data = initialData(diskBlob);
  plugin._lastLoadedDiskSig = '';
  plugin._lastWrittenDiskSig = 'sig-initial';
  plugin._lastBaseData = structuredClone(base);
  plugin.pending = Promise.resolve();
  // Simulate iPad updating diskBlob before Mac commits
  diskBlob = structuredClone(diskData);
  await plugin.commit(d => {
    d.settings.dailyGoalWords = 25;
    d.cards.push({ id: 'c-mac-live', term: 'catalyst', translation: 'n. 催化剂', updatedAt: '2026-12-10T10:05:00Z', repetitions: 0 });
  }, []);
  assert.ok(diskBlob.cards.some(c => c.id === 'c-ipad'), 'Live commit must keep iPad card from disk');
  assert.ok(diskBlob.cards.some(c => c.id === 'c-mac-live'), 'Live commit must keep Mac newly added card');
  assert.equal(diskBlob.settings.dailyGoalWords, 25);
  assert.equal(diskBlob.settings.colorTheme, 'apple-dark');
  assert.ok(getCiyuDiagnostics().some(e => e.scope === 'sync:mergedExternalData'), 'External merge must be logged to diagnostics ring');
});

test('E2E Flow 9: ReviewView never hijacks external Cmd+Z/Space, overlays, or IME composition', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  let undoCount = 0;
  let revealCount = 0;
  const rev = CiyuUI.createReviewView(
    {
      status: 'active',
      mode: 'word',
      currentIndex: 0,
      totalCount: 3,
      revealed: false,
      canUndoLastRating: true,
      currentCard: {
        id: 'c1',
        word: 'resilient',
        meaningZh: 'a. 有韧性的',
        phonetic: '/rɪˈzɪljənt/',
        intervals: { easy: '6天', good: '3天', hard: '1天', again: '本轮回炉' },
      },
    },
    {
      onUndoLastRating: () => { undoCount += 1; },
      onReveal: () => { revealCount += 1; },
    }
  );
  const extPane = dom.document.createElement('div');
  extPane.className = 'markdown-preview-view';
  dom.document.body.appendChild(extPane);
  dom.document.body.appendChild(rev.element);

  // 1. Focus in external Obsidian reading pane: Cmd+Z & Space must NOT be hijacked
  extPane.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'z', metaKey: true, bubbles: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
  assert.equal(undoCount, 0, 'External Obsidian reading pane Cmd+Z must not trigger ReviewView undo');
  assert.equal(revealCount, 0, 'External Obsidian reading pane Space must not reveal ReviewView card');

  // 2. Focus on body: Cmd+Z still must NOT be hijacked (requires focus strictly inside ReviewView)
  dom.document.body.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'z', metaKey: true, bubbles: true }));
  assert.equal(undoCount, 0, 'Cmd+Z on document.body must not be stolen by ReviewView');

  // 3. IME composing Space must NOT reveal
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', isComposing: true, bubbles: true }));
  assert.equal(revealCount, 0, 'IME composing Space must be ignored');

  // 4. Blocking overlay open: Space & Z must NOT penetrate overlay
  const modal = dom.document.createElement('div');
  modal.className = 'ciyu-selection-host';
  dom.document.body.appendChild(modal);
  rev.element.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'z', bubbles: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
  assert.equal(undoCount, 0, 'ReviewView must yield Z when SelectionPopover overlay is open');
  assert.equal(revealCount, 0, 'ReviewView must yield Space when SelectionPopover overlay is open');
  modal.remove();

  // 5. Focus inside ReviewView with no overlay: Cmd+Z & Space work cleanly
  rev.element.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'z', metaKey: true, bubbles: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
  assert.equal(undoCount, 1);
  assert.equal(revealCount, 1);
  rev.destroy();
});

test('E2E Flow 10: ListeningIntensiveView & PaperCompanionView yield R/A/Space to SelectionPopover overlay', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  let listenPlays = 0;
  let listenGroupReplays = 0;
  let answeredCalls = [];

  const lHandle = CiyuUI.createListeningIntensiveView(
    {
      examLevel: 'cet6',
      paperId: '202606-1',
      paperTitle: '2026 年 6 月六级真题 · 第 1 套',
      activeSection: 'A',
      activeGroupId: 'g1',
      clipMode: 'full',
      audioState: 'ready',
      playing: false,
      currentTimeSec: 12,
      durationSec: 120,
      playbackRate: 1,
      transcriptMode: 'bilingual',
      hideChineseInBilingual: false,
      groups: [
        {
          id: 'g1',
          section: 'A',
          title: 'Conversation 1',
          questionRange: '1–4',
          startSec: 0,
          endSec: 60,
          questions: [{ number: 1, stem: 'Q1', options: [{ key: 'A', text: 'opt A' }], answerKey: 'A' }],
          segments: [{ id: 's1', textEn: 'Hello world.', textZh: '你好世界。', startSec: 0, endSec: 5 }],
        },
      ],
      mistakeByQuestion: {},
    },
    {
      onTogglePlay: () => { listenPlays += 1; },
      onPlayGroupClip: () => { listenGroupReplays += 1; },
    }
  );
  const cHandle = CiyuUI.createPaperCompanionView(
    {
      mode: 'paper',
      companionTab: 'questions',
      activeSection: 'banked',
      activePaper: {
        paperId: '202606-1',
        title: '2026 年 6 月六级真题 · 第 1 套',
        writing: { directions: '', prompt: '' },
        listening: { groups: [] },
        bankedCloze: {
          paragraphsWithBlanks: ['Sample 〔26〕 text.'],
          wordBank: [{ key: 'A', word: 'active' }, { key: 'I', word: 'impact' }],
          questions: [{ number: 26, blockId: 'q26', selectedKey: '', answerKey: 'A' }],
        },
        matching: { paragraphs: [], questions: [] },
        carefulReading: { passages: [] },
        translation: { directions: '', sourceZh: '' },
      },
      mistakeByQuestion: {},
    },
    {
      onAnswerObjective: (no, key) => answeredCalls.push(`${no}:${key}`),
    }
  );
  dom.document.body.appendChild(lHandle.element);
  dom.document.body.appendChild(cHandle.element);

  // Mount SelectionPopover overlay on top
  const popHost = dom.document.createElement('div');
  popHost.className = 'ciyu-ui ciyu-selection-host';
  dom.document.body.appendChild(popHost);
  popHost.focus();

  // Pressing R / Space / A / I while SelectionPopover is open must NOT fire Listening or Companion
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'r', bubbles: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'a', bubbles: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'i', bubbles: true }));
  assert.equal(listenPlays, 0, 'Listening Space must not fire while SelectionPopover is open');
  assert.equal(listenGroupReplays, 0, 'Listening R must not hijack SelectionPopover pronunciation');
  assert.deepEqual(answeredCalls, [], 'PaperCompanionView must not fill exam blanks A/I while SelectionPopover is open');

  popHost.remove();
  lHandle.destroy();
  cHandle.destroy();
});

test('E2E Flow 11: macOS Option+A/S/I/R/P physical keycode resolution & layered Esc isolation', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. Verify macOS Option dead-key / symbol output resolves back to a/s/i/r/p via e.code
  assert.equal(CiyuUI.resolveShortcutLetter({ altKey: true, key: 'å', code: 'KeyA' }), 'a');
  assert.equal(CiyuUI.resolveShortcutLetter({ altKey: true, key: 'ß', code: 'KeyS' }), 's');
  assert.equal(CiyuUI.resolveShortcutLetter({ altKey: true, key: 'Dead', code: 'KeyI' }), 'i');
  assert.equal(CiyuUI.resolveShortcutLetter({ altKey: true, key: '®', code: 'KeyR' }), 'r');
  assert.equal(CiyuUI.resolveShortcutLetter({ altKey: true, key: 'π', code: 'KeyP' }), 'p');
  assert.equal(CiyuUI.resolveShortcutLetter({ altKey: false, key: 'A', code: 'KeyA' }), 'a');

  // 2. Verify layered Escape: top ResultCard inline peek consumes Escape with stopImmediatePropagation
  let lowerEscFired = 0;
  const card = CiyuUI.createResultCard(
    {
      entry: {
        id: 'w1',
        term: 'A resilient catalyst sparks progress.',
        kind: 'sentence',
        senses: [{ meaningZh: '有韧性的催化剂激发进步。', partOfSpeech: '' }],
        partsOfSpeech: [],
        derivatives: [],
        collocations: [],
        examples: [],
        forms: [],
        inVocabulary: false,
      },
      savedInVocabulary: false,
      archivedToday: false,
    },
    {
      onPeekWord: async () => ({ word: 'resilient', phonetic: '/rɪˈzɪljənt/', meaningZh: 'a. 有韧性的', inVocabulary: false }),
    }
  );
  dom.document.body.appendChild(card.element);
  const peekWord = card.element.querySelectorAll('.ciyu-peek-word').find(t => t.textContent === 'resilient');
  assert.ok(peekWord, 'Sentence should render clickable peek word');
  peekWord.dispatchEvent(new dom.FakeEvent('pointerdown', { clientX: 50, clientY: 50 }));
  peekWord.dispatchEvent(new dom.FakeEvent('pointerup', { clientX: 50, clientY: 50 }));
  peekWord.click();
  await new Promise(r => setImmediate(r));
  assert.ok(dom.document.body.querySelector('.ciyu-inline-peek-bubble'), 'Inline micro-peek bubble should mount');

  // Verify stopImmediatePropagation stops sibling capture handlers registered after bubble mount
  const siblingEsc = () => { lowerEscFired += 1; };
  dom.document.addEventListener('keydown', siblingEsc, true);
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(dom.document.body.querySelector('.ciyu-inline-peek-bubble'), null, 'Escape must close top micro-peek bubble');
  assert.equal(lowerEscFired, 0, 'Top micro-peek Escape must stopImmediatePropagation so lower handlers do not cascade-close');
  dom.document.removeEventListener('keydown', siblingEsc, true);
  card.destroy();
});

test('E2E Flow 12: CiyuSidebar Cmd+K respects strict focus & Alt+5 respects hideExamTab minimal mode', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const tabChanges = [];
  const sidebar = CiyuUI.createCiyuSidebar(
    {
      activeTab: 'lookup',
      hideExamTab: true,
      connectionStatus: 'connected',
      dueTodayCount: 0,
      preferences: { glassEnabled: true, reducedMotion: false, reducedTransparency: false },
      lookup: { query: '', status: 'empty', suggestions: [], recentQueries: [] },
      vocabulary: { items: [], searchQuery: '', dueTodayCount: 0 },
      review: { status: 'empty', mode: 'word', currentIndex: 0, totalCount: 0, revealed: false },
      archive: { groups: [] },
      settings: {
        endpoint: 'http://127.0.0.1:11434',
        connectionStatus: 'connected',
        models: [],
        selectedModelId: 'qwen',
        download: { status: 'idle' },
        translationTest: { status: 'idle' },
        preferences: { glassEnabled: true, reducedMotion: false, reducedTransparency: false },
      },
    },
    {
      onTabChange: tab => tabChanges.push(tab),
    }
  );
  dom.document.body.appendChild(sidebar.element);

  // 1. Cmd+K when activeElement is document.body must NOT open Ciyu command palette (preserves Obsidian Cmd+K)
  dom.document.body.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
  assert.equal(dom.document.body.querySelector('.ciyu-palette-overlay'), null, 'Cmd+K on document.body must not hijack Obsidian');

  // 2. Cmd+K when focus is strictly inside sidebar opens command palette, and Escape closes it cleanly
  sidebar.element.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
  assert.ok(dom.document.body.querySelector('.ciyu-palette-overlay'), 'Cmd+K inside sidebar must open command palette');
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(dom.document.body.querySelector('.ciyu-palette-overlay'), null, 'Escape must close command palette');

  // 3. Alt+5 in 4-tab hideExamTab mode must NOT navigate to hidden exams tab, while Alt+2 switches to vocabulary
  sidebar.element.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: '5', code: 'Digit5', altKey: true, bubbles: true }));
  assert.deepEqual(tabChanges, [], 'Alt+5 must be blocked when hideExamTab is true');
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: '2', code: 'Digit2', altKey: true, bubbles: true }));
  assert.deepEqual(tabChanges, ['vocabulary'], 'Alt+2 must still switch to vocabulary');
  sidebar.destroy();
});

test('E2E Flow 13: Alt-hover peek overlay blocking & Popout resolveTargetDocument safety', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. Alt-hover peek card is recognized as a blocking overlay for both panels and SelectionPopover
  const altCard = dom.document.createElement('div');
  altCard.className = 'ciyu-ui ciyu-alt-peek-card';
  dom.document.body.appendChild(altCard);
  assert.equal(CiyuUI.hasBlockingOverlay(dom.document), true);
  assert.equal(
    CiyuUI.hasBlockingOverlay(dom.document, null, CiyuUI.CIYU_UPPER_POPOVER_OVERLAY_SELECTOR),
    true
  );
  altCard.remove();
  assert.equal(CiyuUI.hasBlockingOverlay(dom.document), false);

  // 2. resolveTargetDocument resolves anchor's ownerDocument safely
  const host = dom.document.createElement('div');
  assert.strictEqual(CiyuUI.resolveTargetDocument(host), dom.document);
});
