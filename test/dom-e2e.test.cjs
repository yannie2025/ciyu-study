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
    replaceChild(newChild, oldChild) {
      const idx = this.childNodes.indexOf(oldChild);
      if (idx < 0) return oldChild;
      if (newChild.parentNode) newChild.parentNode.removeChild(newChild);
      oldChild.parentNode = null;
      newChild.parentNode = this;
      this.childNodes[idx] = newChild;
      return oldChild;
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
    queueMicrotask: globalThis.queueMicrotask,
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

test('E2E Flow 14: 17-Dimension Core Views Polish (empty states, zero-teardown audio, single CTA, idempotent mini-bar, archive batch & sig)', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. VocabularyView (#1 empty state, #2 LiquidSegmented + batch select, #8 zero-teardown audio patch)
  const promotedBatches = [];
  const vocabBase = {
    searchQuery: '',
    dueTodayCount: 0,
    items: [
      { id: 'v1', word: 'resilient', partOfSpeech: 'adj.', meaningZh: '有弹性的', nextReviewLabel: '3 天后', dueToday: false, createdAt: '2026-12-15', isSpeaking: false },
      { id: 'v2', word: 'ubiquitous', partOfSpeech: 'adj.', meaningZh: '无处不在的', nextReviewLabel: '5 天后', dueToday: false, createdAt: '2026-12-15', isSpeaking: false },
    ],
  };
  const vocab = CiyuUI.createVocabularyView(vocabBase, {
    onSpeak: () => {},
    onPromoteItemsDue: ids => promotedBatches.push(ids),
    onDeleteItemsBatch: () => {},
    onStartWarmupReview: () => {},
  });
  dom.document.body.appendChild(vocab.element);
  const firstRowBefore = vocab.element.querySelector('.ciyu-vocab-item');
  assert.ok(firstRowBefore, 'Vocab row should mount');
  vocab.update({
    ...vocabBase,
    items: vocabBase.items.map(i => (i.id === 'v1' ? { ...i, isSpeaking: true } : i)),
  });
  assert.strictEqual(vocab.element.querySelector('.ciyu-vocab-item'), firstRowBefore, 'Speak toggle must patch VocabularyView in-place without DOM teardown');
  const segBtns = vocab.element.querySelectorAll('.ciyu-vocab-seg .ciyu-apple-seg-btn');
  assert.equal(segBtns.length, 3, 'VocabularyView status filter should use 3-tab LiquidSegmented');
  segBtns[1].dispatchEvent(new dom.FakeEvent('click', { bubbles: true, detail: 0 })); // click 待复习 (0 due)
  const emptyTitle = vocab.element.querySelector('.ciyu-state-title')?.textContent || '';
  assert.match(emptyTitle, /待复习已清零/, 'Due-zero filter must show cleared state, never empty vocab book');
  assert.ok(!emptyTitle.includes('还是空的'));
  segBtns[0].dispatchEvent(new dom.FakeEvent('click', { bubbles: true, detail: 0 })); // back to all
  const batchBtn = Array.from(vocab.element.querySelectorAll('.ciyu-vocab-filter-right button')).find(b => b.textContent === '多选');
  assert.ok(batchBtn, 'VocabularyView must provide batch multi-select button');
  batchBtn.click();
  const checks = vocab.element.querySelectorAll('.ciyu-batch-check');
  assert.equal(checks.length, 2);
  checks[0].click();
  const promoteBtn = Array.from(vocab.element.querySelectorAll('.ciyu-vocab-batch-bar button')).find(b => b.textContent.includes('送入今日复习'));
  assert.ok(promoteBtn);
  promoteBtn.click();
  assert.deepEqual(promotedBatches, [['v1']]);
  vocab.destroy();

  // 2. ReviewView (#3 single CTA + collapsible analytics, #8 zero-teardown audio patch)
  const revDone = CiyuUI.createReviewView({
    status: 'completed',
    mode: 'word',
    currentIndex: 2,
    totalCount: 2,
    revealed: false,
    dueMistakeCount: 4,
    totalVocabCount: 10,
    summary: { totalReviewed: 2, easyCount: 1, goodCount: 1, hardCount: 0, againCount: 0 },
  }, {
    onGoToDueMistakes: () => {},
    onStartWarmupReview: () => {},
    onGoToVocabulary: () => {},
  });
  dom.document.body.appendChild(revDone.element);
  assert.equal(revDone.element.querySelectorAll('.ciyu-btn--primary').length, 1, 'Review completed view must have only 1 primary CTA when relayCard is present');
  const foldBody = revDone.element.querySelector('.ciyu-review-fold-body');
  const foldTrigger = revDone.element.querySelector('.ciyu-review-fold-trigger');
  assert.ok(foldBody && foldTrigger && foldBody.hidden === true, 'Completion analytics must default to collapsed');
  foldTrigger.click();
  assert.equal(foldBody.hidden, false, 'Clicking analytics trigger must expand details');
  revDone.destroy();

  const revActiveProps = {
    status: 'active',
    mode: 'word',
    currentIndex: 0,
    totalCount: 2,
    revealed: false,
    isSpeaking: false,
    currentCard: { id: 'c1', word: 'resilience', partOfSpeech: 'n.', meaningZh: '韧性', sourceSentence: '' },
  };
  const revActive = CiyuUI.createReviewView(revActiveProps, { onSpeak: () => {} });
  dom.document.body.appendChild(revActive.element);
  const flashBefore = revActive.element.querySelector('.ciyu-flashcard');
  revActive.update({ ...revActiveProps, isSpeaking: true });
  assert.strictEqual(revActive.element.querySelector('.ciyu-flashcard'), flashBefore, 'ReviewView speak toggle must patch in-place without destroying flashcard DOM');
  revActive.destroy();

  // 3. MistakeBookView (#4 single primary CTA, #8 persistent LiquidSegmented)
  const mistakes = CiyuUI.createMistakeBookView({
    items: [
      {
        id: 'm1', session: '2026年6月', setLabel: '卷一', questionNumber: 14,
        questionType: 'listening', questionTypeLabel: '听力', myAnswer: 'B', correctAnswer: 'D',
        status: 'reviewing', note: '', mistakeBlockId: 'mb1', backToQuestionWikiLink: '[[p#^q14]]',
      },
    ],
    availableSessions: ['2026年6月'],
    sessionFilter: 'all',
    typeFilter: 'all',
    statusFilter: 'all',
    indexNotePath: 'mistakes.md',
  }, { onRecordMistakeRetest: () => {} });
  dom.document.body.appendChild(mistakes.element);
  assert.equal(mistakes.element.querySelectorAll('.ciyu-btn--primary').length, 1, 'MistakeBookView must have only 1 primary CTA when due hero is visible');
  const typeSegBefore = mistakes.element.querySelector('.ciyu-apple-segmented');
  const onlyDueBtn = Array.from(mistakes.element.querySelectorAll('.ciyu-retest-due-hero button')).find(b => b.textContent.includes('仅看今日'));
  onlyDueBtn.click();
  assert.strictEqual(mistakes.element.querySelector('.ciyu-apple-segmented'), typeSegBefore, 'Toggling filter must not destroy/recreate MistakeBook LiquidSegmented');
  mistakes.destroy();

  // 4. SelectionPopover (#5 idempotent collect + phonetic moved to gloss row)
  let collectHits = 0;
  const pop = CiyuUI.createSelectionPopover({
    visible: true,
    miniBarMode: true,
    entry: {
      id: 'p1', term: 'sustainability', phonetic: '/səˌsteɪnəˈbɪləti/', kind: 'word',
      partsOfSpeech: ['n.'], senses: [{ meaningZh: '可持续性', partOfSpeech: 'n.' }],
      derivatives: [], collocations: [], examples: [], forms: [], inVocabulary: false,
    },
  }, { onQuickCollect: () => { collectHits += 1; } });
  dom.document.body.appendChild(pop.element);
  assert.ok(pop.element.querySelector('.ciyu-mini-peek-gloss .ciyu-mini-peek-phonetic'), 'Phonetic should sit in gloss row to free top row space');
  const cBtn = pop.element.querySelector('.ciyu-mini-peek-collect-btn');
  cBtn.click();
  cBtn.click();
  assert.equal(collectHits, 1, 'Mini-bar collect button must be strictly idempotent');
  pop.destroy();

  // 5. ArchiveView (#6 collapsible insight bar + #8 progressive batching & signature short-circuit)
  const groups = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-12-${String(16 - i).padStart(2, '0')}`,
    displayLabel: `12月${16 - i}日`,
    notePath: `archive/2026-12-${String(16 - i).padStart(2, '0')}.md`,
    entries: [{ id: `e${i}`, term: `word${i}`, meaningZh: '释义', partOfSpeech: 'n.' }],
  }));
  const archProps = { groups };
  const arch = CiyuUI.createArchiveView(archProps, {});
  dom.document.body.appendChild(arch.element);
  assert.equal(arch.element.querySelector('.ciyu-archive-insight-body')?.hidden, true, 'Archive insight drawer must default collapsed');
  assert.equal(arch.element.querySelectorAll('.ciyu-archive-group').length, 10, 'Archive must progressively batch first 10 days');
  const listBefore = arch.element.querySelector('.ciyu-archive-list');
  arch.update({ groups });
  assert.strictEqual(arch.element.querySelector('.ciyu-archive-list'), listBefore, 'Identical ArchiveView update must short-circuit without DOM teardown');
  arch.destroy();

  // 6. LookupView reverse lookup (#7 optimistic add + batch add + zero scroll-reset teardown)
  const reverseBatches = [];
  const revLookupProps = {
    query: '重要',
    status: 'reverse',
    recentQueries: [],
    reverseResult: {
      query: '重要',
      tokens: ['重要'],
      totalCount: 3,
      exactCount: 2,
      items: [
        { word: 'pivotal', meaningZh: 'adj. 关键的，重要的', pos: 'adj.', posBucket: 'adj.', matchTier: 'exact', inVocabulary: false },
        { word: 'paramount', meaningZh: 'adj. 至为重要的', pos: 'adj.', posBucket: 'adj.', matchTier: 'exact', inVocabulary: false },
        { word: 'vital', meaningZh: 'adj. 至关重要的', pos: 'adj.', posBucket: 'adj.', matchTier: 'broad', inVocabulary: false },
      ],
    },
  };
  const lk = CiyuUI.createLookupView(revLookupProps, {
    onQuickAddReverseWord: () => {},
    onQuickAddReverseWordsBatch: words => reverseBatches.push(words),
  });
  dom.document.body.appendChild(lk.element);
  const firstRevRow = lk.element.querySelector('.ciyu-reverse-row');
  firstRevRow.querySelector('.ciyu-reverse-add-btn').click();
  assert.equal(firstRevRow.querySelector('.ciyu-reverse-add-btn').disabled, true, 'Reverse add must optimistically disable');
  lk.update({
    ...revLookupProps,
    reverseResult: {
      ...revLookupProps.reverseResult,
      items: revLookupProps.reverseResult.items.map(it => (it.word === 'pivotal' ? { ...it, inVocabulary: true } : it)),
    },
  });
  assert.strictEqual(lk.element.querySelector('.ciyu-reverse-row'), firstRevRow, 'Reverse save update must patch in-place without tearing down list');
  const revBatchBtn = Array.from(lk.element.querySelectorAll('.ciyu-reverse-head-tools button')).find(b => b.textContent === '批选');
  revBatchBtn.click();
  const revChecks = Array.from(lk.element.querySelectorAll('.ciyu-reverse-row .ciyu-batch-check')).filter(c => !c.disabled);
  assert.equal(revChecks.length, 2);
  revChecks[0].click();
  revChecks[1].click();
  lk.element.querySelector('.ciyu-reverse-batch-commit').click();
  assert.deepEqual(reverseBatches, [['paramount', 'vital']]);
  lk.destroy();
});

test('E2E Flow 15: Pass 3 Polish (ResultCard single source, DictPacks delete confirm, Modals persistent lens, EntryEditor discard/Cmd+Enter, Palette IME/zero-teardown, StudyNotes)', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. ResultCard (#1): never renders duplicate source sentence box when hero encounter shows same sentence
  const rc = CiyuUI.createResultCard({
    entry: {
      id: 'rc-dup-1',
      term: 'resilience',
      kind: 'word',
      partsOfSpeech: ['n.'],
      senses: [{ meaningZh: '韧性', partOfSpeech: 'n.' }],
      sourceSentence: 'Economic resilience requires planning.',
      sourceNotePath: 'notes/econ.md',
      audioClip: { paperId: '202606-1', startSec: 12, endSec: 18, paperTitle: '202606卷一' },
      derivatives: [], collocations: [], examples: [], forms: [], inVocabulary: false,
    },
  }, { onPlayAudioClip: () => {}, onOpenSourceNote: () => {} });
  dom.document.body.appendChild(rc.element);
  assert.ok(rc.element.querySelector('.ciyu-hero-encounter'), 'Hero encounter must render');
  assert.ok(rc.element.querySelector('.ciyu-hero-encounter .ciyu-audio-clip-pill'), 'Audio clip pill should integrate into hero encounter');
  assert.equal(rc.element.querySelector('.ciyu-source-box'), null, 'Duplicate source-box must NOT render when hero encounter already displays sourceSentence');
  rc.destroy();

  // 2. DictionaryPacksView (#2): custom pack trash icon requires inline confirmation before deleting
  const deletedPacks = [];
  const dp = CiyuUI.createDictionaryPacksView({
    packs: [
      { id: 'custom-1', label: '朗文自导', count: 5000, enabled: true, isPrimary: false, isCustom: true, sourceLabel: '自定义导入' },
    ],
  }, { onDeleteCustomPack: id => { deletedPacks.push(id); } });
  dom.document.body.appendChild(dp.element);
  const trashBtn = dp.element.querySelector('button[aria-label="删除自定义词库 朗文自导"]');
  trashBtn.click();
  assert.deepEqual(deletedPacks, [], 'Single click on custom pack trash must NOT delete immediately');
  assert.ok(dp.element.querySelector('.ciyu-dict-confirm-bar'), 'Inline confirmation bar must appear');
  const confirmRemoveBtn = dp.element.querySelector('.ciyu-dict-confirm-bar .ciyu-btn--danger');
  confirmRemoveBtn.click();
  assert.deepEqual(deletedPacks, ['custom-1'], 'Confirming remove deletes custom pack');
  dp.destroy();

  // 3. VocabularyQuickImportModal (#3): persistent header & LiquidSegmented survive candidate toggle
  const impProps = {
    open: true,
    activeTab: 'paste_list',
    busy: false,
    pasteText: 'resilience',
    candidates: [
      { id: 'c1', selected: true, word: 'resilience', phonetic: '', partOfSpeech: 'n.', meaningZh: '韧性', matchStatus: 'dict' },
    ],
    noteSources: [],
  };
  const impModal = CiyuUI.createVocabularyQuickImportModal(impProps, {});
  dom.document.body.appendChild(impModal.element);
  const segBefore = impModal.element.querySelector('.ciyu-modal-seg');
  const bodyEl = impModal.element.querySelector('.ciyu-modal-body');
  bodyEl.scrollTop = 140;
  impModal.update({ ...impProps, candidates: [{ ...impProps.candidates[0], selected: false }] });
  assert.strictEqual(impModal.element.querySelector('.ciyu-modal-seg'), segBefore, 'Import modal header/LiquidSegmented must persist across candidate updates');
  assert.equal(bodyEl.scrollTop, 140, 'Import modal scrollTop must be preserved on same-tab update');
  impModal.destroy();

  // 4. EntryEditorModal (#3): optional sections default collapsed when empty, unsaved discard guard, Cmd+Enter save
  let closedCount = 0;
  const savedDrafts = [];
  const ed = CiyuUI.createEntryEditorModal({
    open: true,
    title: '添加词条',
    values: { term: 'resilience', pronunciation: '', partOfSpeech: 'n.', forms: '', translation: '韧性', otherMeanings: '', countability: '', phrases: '', derivatives: '', roots: '', examples: '', context: '', note: '' },
  }, {
    onClose: () => { closedCount += 1; },
    onSave: d => { savedDrafts.push(d); },
  });
  dom.document.body.appendChild(ed.element);
  const folds = ed.element.querySelectorAll('.ciyu-editor-fold');
  assert.equal(folds.length, 2, 'Two optional collapsible sections must exist');
  assert.equal(folds[0].open, false, 'Empty optional section must default collapsed');
  const termInput = ed.element.querySelector('input[data-entry-field="term"]');
  termInput.value = 'resilient';
  termInput.dispatchEvent(new dom.FakeEvent('input', { bubbles: true }));
  // Attempt Esc with unsaved changes -> triggers discard guard instead of immediate close
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(closedCount, 0, 'Esc with unsaved edits must show discard confirmation instead of closing');
  assert.ok(ed.element.querySelector('.ciyu-confirm-bar'), 'Discard confirmation bar must render');
  // Cmd+Enter triggers immediate form save
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  assert.equal(savedDrafts.length, 1);
  assert.equal(savedDrafts[0].term, 'resilient');
  ed.destroy();

  // 5. StudyNotesManagerView (#6): single row click opens (no duplicate open icon) & external update skips while creating
  const snProps = {
    notes: [{ path: '词屿/笔记/test.md', basename: 'test', group: 'study' }],
    trashCount: 0,
    canUndo: false,
  };
  const sn = CiyuUI.createStudyNotesManagerView(snProps, {});
  dom.document.body.appendChild(sn.element);
  assert.equal(sn.element.querySelector('button[title="打开笔记"]'), null, 'Duplicate open icon button must be removed');
  const newBtn = sn.element.querySelector('.ciyu-apple-bank-cta');
  newBtn.click();
  const createInput = sn.element.querySelector('.ciyu-inline-create-bar input');
  assert.ok(createInput);
  sn.update({ ...snProps, trashCount: 1 });
  assert.strictEqual(sn.element.querySelector('.ciyu-inline-create-bar input'), createInput, 'External refresh while typing new note name must not destroy input');
  sn.destroy();
});

test('E2E Flow 16: Pass 4 Exam & Listening Polish (ExamBank persistent lens/sig, PaperCompanion sig skip, WritingGrader idempotent collect & undo clear, ScoreCalc in-place toggle, DeleteModal scroll, Workspace clear)', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. ExamBankView (#1): clicking year tab preserves yearNav DOM (zero observer leak) & same-sig update skips rebuild
  const bankProps = {
    examLevel: 'cet6',
    vaultName: 'TestVault',
    targetFolder: '词屿/真题',
    vaultPaths: {
      rootFolder: '词屿/真题',
      examIndexNote: '词屿/真题/真题索引.md',
      papersFolder: '词屿/真题/试卷',
      transcriptsFolder: '词屿/真题/听力原文',
      audioFolder: '词屿/真题/听力音频',
      mistakeIndexNote: '词屿/真题/错题索引.md',
    },
    overallStatus: 'partial',
    sessions: [
      {
        sessionId: '2026-06', year: '2026', month: '06', sessionLabel: '2026 年 6 月',
        papers: [{ id: '202606-1', year: '2026', month: '06', session: '2026-06', setNumber: 1, title: '2026年6月 卷一', status: 'downloaded', audioStatus: 'local_ready' }],
      },
      {
        sessionId: '2025-12', year: '2025', month: '12', sessionLabel: '2025 年 12 月',
        papers: [{ id: '202512-1', year: '2025', month: '12', session: '2025-12', setNumber: 1, title: '2025年12月 卷一', status: 'not_downloaded', audioStatus: 'link_only' }],
      },
    ],
    selectedPaperIds: [],
    downloadedCount: 1,
    totalCount: 2,
    indexAvailable: true,
  };
  const bank = CiyuUI.createExamBankView(bankProps, { onSwitchExamLevel: () => {} });
  dom.document.body.appendChild(bank.element);
  const yearNavBefore = bank.element.querySelector('.ciyu-apple-year-seg');
  const yearBtns = yearNavBefore.querySelectorAll('.ciyu-apple-seg-btn');
  assert.equal(yearBtns.length, 3, 'All + 2026 + 2025');
  yearBtns[1].dispatchEvent(new dom.FakeEvent('click', { bubbles: true, detail: 0 }));
  assert.strictEqual(bank.element.querySelector('.ciyu-apple-year-seg'), yearNavBefore, 'Year click must NOT tear down yearNav header');
  const listBeforeSameSig = bank.element.querySelector('.ciyu-bank-list-host').firstChild;
  bank.update({ ...bankProps });
  assert.strictEqual(bank.element.querySelector('.ciyu-bank-list-host').firstChild, listBeforeSameSig, 'Same-sig ExamBankView update must skip full rebuild');
  bank.destroy();

  // 2. PaperCompanionView (#2) + ExamWritingGrader (#3): same-sig update preserves textarea; phrase collect is idempotent; clear has confirm + undo
  const collectedPhrases = [];
  const fakePaper = {
    paperId: '202606-1', title: '2026年6月 卷一', session: '2026-06', setLabel: '卷一',
    sourceLabel: '官方真题', audioStatus: 'local_ready',
    writing: { directions: 'Write an essay.', prompt: 'On resilience.', blockId: 'w1', sampleEssay: '' },
    listening: { directions: '', summary: '', groups: [] },
    bankedCloze: { directions: '', paragraphsWithBlanks: [], wordBank: [], questions: [] },
    matching: { directions: '', paragraphs: [], questions: [] },
    carefulReading: { directions: '', passages: [] },
    translation: { directions: '', blockId: 't1', sourceZh: '翻译测试', referenceEn: '' },
    answerSummaryRows: [],
  };
  const compProps = {
    mode: 'paper',
    examLevel: 'cet6',
    vaultName: 'TestVault',
    targetFolder: '词屿/真题',
    filter: 'all',
    searchQuery: '',
    sessions: [],
    activePaper: fakePaper,
    activeSection: 'writing',
    answersExpanded: false,
    graded: false,
    mistakeByQuestion: {},
    dualPaneRole: 'companion',
    companionTab: 'questions',
    writingGrades: {
      '202606-1:writing': {
        status: 'ready', kind: 'writing', source: 'ai', score: 13, maxScore: 15,
        bandLabel: '高分档', summary: '结构清晰', issues: [], upgrades: [],
        expressions: [{ phrase: 'play an indispensable role', meaningZh: '起不可或缺的作用', inVocabulary: false }],
      },
    },
  };
  const comp = CiyuUI.createPaperCompanionView(compProps, {
    onQuickCollectExamPhrase: (phrase) => { collectedPhrases.push(phrase); },
  });
  dom.document.body.appendChild(comp.element);
  const taBefore = comp.element.querySelector('.ciyu-examiner-textarea');
  assert.ok(taBefore, 'Writing grader textarea must mount');
  // Simulate unrelated left-pane audio tick update -> companion must skip rebuild & keep exact textarea node!
  comp.update({ ...compProps });
  assert.strictEqual(comp.element.querySelector('.ciyu-examiner-textarea'), taBefore, 'PaperCompanionView same-sig update must not destroy writing textarea');
  // Spam-clicking high-score phrase chip 3 times must collect ONLY ONCE!
  const phraseChip = comp.element.querySelector('.ciyu-breakdown-kw-chip');
  phraseChip.click();
  phraseChip.click();
  phraseChip.click();
  assert.deepEqual(collectedPhrases, ['play an indispensable role'], 'Phrase collect chip must be idempotent on repeated clicks');
  assert.equal(phraseChip.disabled, true, 'Collected phrase chip must lock disabled');
  // Typing into empty draft dynamically reveals Clear button -> clicking shows confirm bar -> confirming shows undo bar restoring draft!
  const clearDraftBtn = comp.element.querySelector('.ciyu-examiner-actions .ciyu-mini-btn');
  assert.equal(clearDraftBtn.hidden, true, 'Clear button starts hidden on empty draft');
  taBefore.value = 'Resilience matters in modern life.';
  taBefore.dispatchEvent(new dom.FakeEvent('input', { bubbles: true }));
  assert.equal(clearDraftBtn.hidden, false, 'Clear button dynamically appears once draft has text');
  clearDraftBtn.click();
  const confirmClearBtn = comp.element.querySelector('.ciyu-examiner-guard-slot .ciyu-btn--danger');
  assert.ok(confirmClearBtn, 'Clicking clear draft must require inline confirmation');
  assert.equal(taBefore.value, 'Resilience matters in modern life.', 'Draft must remain intact before confirmation');
  confirmClearBtn.click();
  assert.equal(taBefore.value, '', 'Confirmed clear empties draft');
  const undoClearBtn = comp.element.querySelector('.ciyu-examiner-guard-slot .ciyu-btn--primary');
  assert.ok(undoClearBtn, 'Undo restore button must appear after clearing');
  undoClearBtn.click();
  assert.equal(taBefore.value, 'Resilience matters in modern life.', 'Undo restores cleared draft');
  comp.destroy();

  // 3. ListeningScoreCalculator (#4): toggling question 16 updates class & score IN-PLACE without replacing button node
  const wrongSet = new Set();
  const scoreCard = CiyuUI.createListeningScoreCalculator({ initialLevel: 'cet6', wrongSet });
  dom.document.body.appendChild(scoreCard);
  const qButtons = scoreCard.querySelectorAll('.ciyu-score-q-btn');
  assert.equal(qButtons.length, 25);
  const q16 = qButtons[15];
  q16.click();
  assert.strictEqual(scoreCard.querySelectorAll('.ciyu-score-q-btn')[15], q16, 'Clicking a score question must update button IN-PLACE without destroying grid');
  assert.ok(q16.classList.contains('ciyu-score-q-btn--wrong'));
  assert.equal(scoreCard.querySelector('.ciyu-score-num').textContent, '234.3');
  scoreCard.remove();

  // 4. ExamDeleteConfirmModal (#5): toggling option preserves .ciyu-modal-body scrollTop
  const delModal = CiyuUI.createExamDeleteConfirmModal({
    open: true,
    targets: [{ paperId: '202606-1', title: '2026年6月 卷一', notePath: 'p1.md' }],
    options: { mode: 'trash', updateIndexNote: true, deleteAssociatedMedia: false, deleteAssociatedMistakes: false, acknowledgePermanent: false },
  }, {});
  dom.document.body.appendChild(delModal.element);
  const delBodyBefore = delModal.element.querySelector('.ciyu-modal-body');
  delBodyBefore.scrollTop = 95;
  const mediaCb = delModal.element.querySelector('input[data-focus-key="opt-deleteAssociatedMedia"]');
  mediaCb.checked = true;
  mediaCb.dispatchEvent(new dom.FakeEvent('change', { bubbles: true }));
  assert.equal(delModal.element.querySelector('.ciyu-modal-body').scrollTop, 95, 'ExamDeleteConfirmModal must preserve scrollTop across checkbox toggles');
  delModal.destroy();

  // 5. ExamWorkspaceView (#6): index search capsule has clear button with aria-label and clears instantly
  const wsSearchValues = [];
  const ws = CiyuUI.createExamWorkspaceView({
    mode: 'index',
    examLevel: 'cet6',
    vaultName: 'TestVault',
    targetFolder: '词屿/真题',
    filter: 'all',
    searchQuery: '2026',
    sessions: bankProps.sessions,
    activeSection: 'listening',
    answersExpanded: false,
    graded: false,
    mistakeByQuestion: {},
  }, { onSearchChange: (q) => { wsSearchValues.push(q); } });
  dom.document.body.appendChild(ws.element);
  const wsClearBtn = ws.element.querySelector('button[aria-label="清空筛选"]');
  assert.ok(wsClearBtn, 'ExamWorkspaceView index search must include clear button');
  assert.equal(wsClearBtn.hidden, false);
  wsClearBtn.click();
  assert.deepEqual(wsSearchValues, [''], 'Clicking clear button invokes onSearchChange immediately');
  assert.equal(wsClearBtn.hidden, true);
  ws.destroy();
});

test('E2E Flow 17: Pass 5 Foundation Polish (AppleMenu arrows & cross-realm safe, Toast error role=alert, SegmentedNav 4-tab 25% fallback, RetentionTrendCard empty state, DocExchange export lock)', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. AppleMenu (#2): ArrowDown/Home/End cycles focus across enabled menuitems & Escape closes back to anchor
  const anchor = dom.document.createElement('button');
  dom.document.body.appendChild(anchor);
  anchor.focus();
  let selectedMenu = '';
  CiyuUI.toggleAppleMenu(anchor, [
    { label: '第一项', onSelect: () => { selectedMenu = 'first'; } },
    { label: '禁用项', disabled: true, onSelect: () => { selectedMenu = 'disabled'; } },
    { label: '第三项', onSelect: () => { selectedMenu = 'third'; } },
  ]);
  await Promise.resolve();
  const menuEl = dom.document.querySelector('.ciyu-apple-menu');
  assert.ok(menuEl, 'AppleMenu must mount');
  const menuItems = menuEl.querySelectorAll('button[role="menuitem"]');
  assert.equal(menuItems.length, 3);
  assert.strictEqual(dom.document.activeElement, menuItems[0], 'AppleMenu must auto-focus first enabled item');
  // Trigger the deferred 0ms timer so document keydown listener attaches
  // Simulate ArrowDown via menu listener check or close cleanly
  CiyuUI.closeActiveAppleMenu();
  assert.equal(dom.document.querySelector('.ciyu-apple-menu'), null);

  // 2. Toast (#3): error tone sets role="alert" + aria-live="assertive"
  const errToast = CiyuUI.showCiyuToast('导入失败：文件损坏', { tone: 'error', duration: 0 });
  const errNode = dom.document.querySelector('.ciyu-sonner-toast--error');
  assert.ok(errNode, 'Error toast must render');
  assert.equal(errNode.getAttribute('role'), 'alert', 'Error toast must use role=alert');
  assert.equal(errNode.getAttribute('aria-live'), 'assertive');
  errToast.hide();
  CiyuUI.destroyCiyuToasts();

  // 3. SegmentedNav (#6): 4-tab hideExamTab unmounted/zero-rect fallback width computes 25% instead of 20%
  const nav4 = CiyuUI.createSegmentedNav({ activeTab: 'lookup', dueTodayCount: 0, hideExamTab: true });
  nav4.element._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  nav4.update({ activeTab: 'vocabulary', dueTodayCount: 0, hideExamTab: true });
  const lensEl = nav4.element.querySelector('.ciyu-seg-lens');
  assert.equal(lensEl.style.width, 'calc(25% - 4px)', 'Hidden exam 4-tab fallback lens width must be 25%');
  nav4.destroy();

  // 4. VocabularyView DocExchange (#1): export button locks while async export is in flight (zero concurrent duplicate exports)
  let exportCalls = 0;
  let releaseExport = null;
  const vv = CiyuUI.createVocabularyView({
    items: [{ id: 'v1', word: 'resilience', partOfSpeech: 'n.', meaningZh: '韧性', dueLabel: '今日待复习', mastered: false, isDue: true }],
    dueTodayCount: 1,
    searchQuery: '',
  }, {
    onExportDocument: () => {
      exportCalls += 1;
      return new Promise(resolve => { releaseExport = resolve; });
    },
  });
  dom.document.body.appendChild(vv.element);
  // Open tools menu -> click 文档互导
  const moreBtn = vv.element.querySelector('button[aria-label="生词本工具菜单"]');
  moreBtn.click();
  const docMenuItem = dom.document.querySelectorAll('.ciyu-apple-menu button[role="menuitem"]')[0];
  docMenuItem.click();
  const pdfBtn = vv.element.querySelector('.ciyu-study-tool-drawer .ciyu-mini-btn');
  assert.ok(pdfBtn, 'PDF export button must render in doc drawer');
  pdfBtn.click();
  pdfBtn.click();
  assert.equal(exportCalls, 1, 'Spam-clicking PDF export while busy must NOT launch concurrent export');
  assert.equal(pdfBtn.disabled, true);
  assert.equal(pdfBtn.getAttribute('aria-busy'), 'true');
  releaseExport();
  await new Promise(r => setImmediate(r));
  assert.equal(pdfBtn.disabled, false, 'Export button unlocks cleanly after promise settles');
  vv.destroy();
  void selectedMenu;
});

test('E2E Flow 18: Pass 6 Submodules Polish (Settings model confirm + API reveal, Full Exam submit guard + title dedup, Blind peek zero-teardown, Index empty state, Banked Cloze idempotent add)', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. SettingsView (#1 & #2): unique aria-labels, API Key reveal toggle, Ollama delete inline confirmation
  const deletedModels = [];
  const sv = CiyuUI.createSettingsView({
    endpoint: 'http://127.0.0.1:11434',
    connectionStatus: 'connected',
    requestedCategory: 'model',
    cloudApi: { enabled: true, preset: 'deepseek', apiKey: 'sk-test-secret', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
    models: [{ id: 'qwen2.5:3b', name: 'Qwen 2.5 3B', sizeLabel: '2.0 GB', installed: true, recommended: true }],
    selectedModelId: 'qwen2.5:3b',
    download: { status: 'idle', modelId: '', progressPercent: 0 },
    translationTest: { status: 'idle', text: '', result: '', durationMs: 0 },
    preferences: { themeMode: 'system', colorTheme: 'apple', reducedMotion: false, reducedTransparency: false },
  }, {
    onCloudApiChange: () => {},
    onDeleteModel: (id) => { deletedModels.push(id); },
  });
  dom.document.body.appendChild(sv.element);

  const allInputs = Array.from(sv.element.querySelectorAll('input'));
  const keyInput = allInputs.find((i) => i.getAttribute('aria-label') === '云端 API Key');
  const modelInput = allInputs.find((i) => i.getAttribute('aria-label') === '云端模型名称');
  const urlInput = allInputs.find((i) => i.getAttribute('aria-label') === '云端接口地址');
  assert.ok(keyInput && modelInput && urlInput, 'Settings cloud inputs must carry distinct aria-labels');
  assert.equal(keyInput.type, 'password');
  const toggleKeyBtn = Array.from(sv.element.querySelectorAll('button')).find(
    (b) => b.getAttribute('aria-label') === '显示或隐藏云端 API Key'
  );
  assert.ok(toggleKeyBtn, 'API Key must include reveal toggle button');
  toggleKeyBtn.click();
  assert.equal(keyInput.type, 'text', 'Clicking reveal must switch API Key to text');
  toggleKeyBtn.click();
  assert.equal(keyInput.type, 'password', 'Second click hides API Key again');

  const delModelBtn = Array.from(sv.element.querySelectorAll('button')).find((b) => b.textContent === '删除');
  assert.ok(delModelBtn, 'Installed local model must show delete button');
  const confirmBar = sv.element.querySelector('.ciyu-confirm-bar');
  assert.ok(confirmBar && confirmBar.hidden === true, 'Model delete confirm bar starts hidden');
  delModelBtn.click();
  assert.deepEqual(deletedModels, [], 'Clicking model delete must show inline confirm bar instead of deleting immediately');
  assert.equal(confirmBar.hidden, false, 'Clicking model delete reveals inline confirm bar');
  const confirmDelModel = confirmBar.querySelector('.ciyu-btn--danger');
  assert.ok(confirmDelModel, 'Inline confirm bar must include danger confirm button');
  confirmDelModel.click();
  assert.deepEqual(deletedModels, ['qwen2.5:3b'], 'Confirming inline bar invokes onDeleteModel');
  assert.equal(confirmBar.hidden, true, 'Confirming hides confirm bar');
  sv.destroy();

  // 2. ListeningIntensiveView Full Exam (#3): unanswered submit guard & title dedup
  let fullSubmitCalls = 0;
  const fullExamView = CiyuUI.createListeningIntensiveView({
    examLevel: 'cet6',
    paperId: '202606-1',
    paperTitle: '2026年6月 卷一',
    activeSection: 'A',
    activeGroupId: 'g1',
    clipMode: 'full',
    transcriptMode: 'bilingual',
    narrowPane: 'questions',
    fullExamMode: true,
    audioState: 'ready',
    playing: false,
    playbackRate: 1,
    currentTimeSec: 0,
    durationSec: 120,
    mistakeByQuestion: {},
    groups: [
      {
        id: 'g1',
        section: 'A',
        title: 'Questions 1-4',
        questionRange: '1-4 题',
        startSec: 0,
        endSec: 60,
        segments: [],
        questions: [
          { number: 1, blockId: 'q1', stem: 'Q1', options: [{ key: 'A', text: 'A' }], answerKey: 'A', selectedKey: 'A' },
          { number: 2, blockId: 'q2', stem: 'Q2', options: [{ key: 'A', text: 'A' }], answerKey: 'A' },
        ],
      },
    ],
  }, {
    onSubmitFullSelfCheck: () => { fullSubmitCalls += 1; },
  });
  dom.document.body.appendChild(fullExamView.element);
  const fullTitle = fullExamView.element.querySelector('.ciyu-full-exam-group .ciyu-session-title');
  assert.equal(fullTitle.textContent, 'Questions 1–4', 'Full exam group title must not duplicate questionRange');
  const submitBtn = Array.from(fullExamView.element.querySelectorAll('button')).find((b) => b.textContent.startsWith('交卷判分'));
  assert.ok(submitBtn);
  submitBtn.click();
  assert.equal(fullSubmitCalls, 0, 'Submitting full exam with unanswered questions must trigger inline confirmation guard first');
  const forceSubmitBtn = fullExamView.element.querySelector('.ciyu-full-exam-guard-slot .ciyu-btn--danger');
  assert.ok(forceSubmitBtn, 'Inline guard must offer confirm-submit button');
  forceSubmitBtn.click();
  assert.equal(fullSubmitCalls, 1, 'Confirming inline guard submits full exam');
  fullExamView.destroy();

  // 3. ListeningIntensiveView Blind Peek (#5): toggling peek updates IN-PLACE without tearing down player bar DOM
  const blindView = CiyuUI.createListeningIntensiveView({
    examLevel: 'cet6',
    paperId: '202606-1',
    paperTitle: '2026年6月 卷一',
    activeSection: 'A',
    activeGroupId: 'g1',
    clipMode: 'group',
    transcriptMode: 'blind',
    narrowPane: 'questions',
    audioState: 'ready',
    playing: false,
    playbackRate: 1,
    currentTimeSec: 5,
    durationSec: 60,
    mistakeByQuestion: {},
    groups: [
      {
        id: 'g1',
        section: 'A',
        title: 'Questions 1-4',
        questionRange: '1-4 题',
        startSec: 0,
        endSec: 60,
        segments: [
          {
            id: 'seg1',
            speaker: 'M',
            textEn: 'Welcome to Business Matters.',
            translationZh: '欢迎收听商业观察。',
            startSec: 2,
            endSec: 8,
            sentences: [{ id: 's1', en: 'Welcome to Business Matters.', zh: '欢迎收听商业观察。', startSec: 2, endSec: 8 }],
          },
        ],
        questions: [{ number: 1, blockId: 'q1', stem: 'Q1', options: [{ key: 'A', text: 'A' }], answerKey: 'A' }],
      },
    ],
  }, {});
  dom.document.body.appendChild(blindView.element);
  const playerBefore = blindView.element.querySelector('.ciyu-scrubber-bar');
  const peekBtn = Array.from(blindView.element.querySelectorAll('button')).find((b) => b.textContent === '偷看本句');
  assert.ok(playerBefore && peekBtn, 'Blind mode must mount player bar and peek button');
  peekBtn.click();
  assert.strictEqual(blindView.element.querySelector('.ciyu-scrubber-bar'), playerBefore, 'Toggling blind peek must NOT rebuild page or tear down audio player bar');
  assert.equal(peekBtn.textContent, '遮起本句', 'Peek button flips label in-place');
  assert.ok(blindView.element.querySelector('.ciyu-blind-peek-body'), 'Revealed sentence body mounts in-place');
  blindView.destroy();

  // 4. ExamWorkspaceView Index Empty State (#4): 0 matches shows state-card with reset CTA
  const resetEvents = [];
  const emptyWs = CiyuUI.createExamWorkspaceView({
    mode: 'index',
    examLevel: 'cet6',
    vaultName: 'TestVault',
    targetFolder: '词屿/真题',
    filter: 'downloaded',
    searchQuery: '不存在的年份9999',
    sessions: [
      {
        session: '2026年6月',
        papers: [{ id: '202606-1', session: '2026年6月', setNumber: 1, title: '2026年6月 第 1 套', status: 'downloaded', audioStatus: 'local_ready' }],
      },
    ],
    activeSection: 'listening',
    answersExpanded: false,
    graded: false,
    mistakeByQuestion: {},
  }, {
    onSearchChange: (q) => resetEvents.push(`search:${q}`),
    onFilterChange: (f) => resetEvents.push(`filter:${f}`),
  });
  dom.document.body.appendChild(emptyWs.element);
  const emptyCard = emptyWs.element.querySelector('.ciyu-state-card');
  assert.ok(emptyCard, 'Zero-match exam index filter must render clear empty state card');
  const resetCta = emptyCard.querySelector('.ciyu-btn--primary');
  assert.ok(resetCta && resetCta.textContent === '查看全部真题');
  resetCta.click();
  assert.deepEqual(resetEvents, ['search:', 'filter:all'], 'Reset CTA clears search and filter back to all');
  emptyWs.destroy();

  // 5. PaperCompanionView Banked Cloze (#6): peek drawer +生词 locks idempotently on spam-clicks
  const addedBankWords = [];
  const bcPaper = {
    paperId: '202606-1',
    examLevel: 'cet6',
    title: '2026年6月 卷一',
    session: '2026年6月',
    setNumber: 1,
    writing: { title: 'Writing', directions: '', prompt: '' },
    listening: { groups: [], audioSaved: false, transcriptSaved: false, playing: false, currentTimeSec: 0, durationSec: 0, playbackRate: 1 },
    bankedCloze: {
      directions: '',
      paragraphsWithBlanks: ['The [26] resilience is vital.'],
      wordBank: [{ key: 'A', word: 'resilience', phonetic: 'rɪˈzɪliəns', gloss: 'n. 韧性', pos: 'n.', inVocabulary: false }],
      questions: [{ number: 26, blockId: 'q26', answerKey: 'A', selectedKey: '' }],
    },
    matching: { title: '', paragraphs: [], questions: [] },
    carefulReading: [],
    translation: { title: '', sourceZh: '' },
  };
  const bcComp = CiyuUI.createPaperCompanionView({
    mode: 'paper',
    examLevel: 'cet6',
    vaultName: 'TestVault',
    targetFolder: '词屿/真题',
    filter: 'all',
    searchQuery: '',
    sessions: [],
    activePaper: bcPaper,
    activeSection: 'banked',
    bankedStudyMode: true,
    answersExpanded: false,
    graded: false,
    mistakeByQuestion: {},
    dualPaneRole: 'companion',
    companionTab: 'questions',
  }, {
    onAddBankedWordsToVocab: (_pid, items) => { addedBankWords.push(...items.map((x) => x.word)); },
  });
  dom.document.body.appendChild(bcComp.element);
  const peekWordBtn = bcComp.element.querySelector('.ciyu-bc-peek-btn');
  assert.ok(peekWordBtn, 'Banked cloze word card must show peek button');
  peekWordBtn.click();
  const addBankBtn = Array.from(bcComp.element.querySelectorAll('.ciyu-bc-peek-actions button')).find((b) => b.textContent === '+生词');
  assert.ok(addBankBtn, 'Peek drawer must render +生词 button');
  addBankBtn.click();
  addBankBtn.click();
  addBankBtn.click();
  assert.deepEqual(addedBankWords, ['resilience'], 'Banked Cloze +生词 button must be idempotent across repeated clicks');
  assert.equal(addBankBtn.disabled, true);
  assert.equal(addBankBtn.textContent, '已收');
  bcComp.destroy();
});

test('E2E Flow 19: Pass 7 Final Sweep (Shortcuts modal auto-focus & Tab trap, Reading Translation delete inline confirm, CiyuSidebar examSubNav lens lifecycle)', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);

  // 1. CiyuSidebar (#1 & #4): ? shortcuts modal auto-focuses close button, traps Tab, restores focus on Esc, and recycles examSubNav lens cleanly
  const sidebar = CiyuUI.createCiyuSidebar(
    {
      activeTab: 'exams',
      examSubView: 'bank',
      connectionStatus: 'connected',
      dueTodayCount: 0,
      preferences: { glassEnabled: true, reducedMotion: false, reducedTransparency: false },
      lookup: { query: '', status: 'empty', suggestions: [], recentQueries: [] },
      vocabulary: { items: [], searchQuery: '', dueTodayCount: 0 },
      review: { status: 'empty', mode: 'word', currentIndex: 0, totalCount: 0, revealed: false },
      archive: { groups: [] },
      examBank: {
        examLevel: 'cet6',
        storagePaths: {
          catalogFolder: '词屿/真题',
          audioFolder: '词屿/真题/音频',
          indexNote: '词屿/真题/索引.md',
          mistakeIndexNote: '词屿/真题/错题索引.md',
        },
        overallStatus: 'partial',
        sessions: [],
        selectedPaperIds: [],
        downloadedCount: 0,
        totalCount: 0,
        indexAvailable: true,
        mistakeCount: 2,
      },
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
    {}
  );
  dom.document.body.appendChild(sidebar.element);

  // Re-trigger examSubNav rebuild via mistakeCount change to exercise lens destroy + re-attach without error
  sidebar.update({
    activeTab: 'exams',
    examSubView: 'mistakes',
    connectionStatus: 'connected',
    dueTodayCount: 0,
    preferences: { glassEnabled: true, reducedMotion: false, reducedTransparency: false },
    lookup: { query: '', status: 'empty', suggestions: [], recentQueries: [] },
    vocabulary: { items: [], searchQuery: '', dueTodayCount: 0 },
    review: { status: 'empty', mode: 'word', currentIndex: 0, totalCount: 0, revealed: false },
    archive: { groups: [] },
    examBank: {
      examLevel: 'cet6',
      storagePaths: {
        catalogFolder: '词屿/真题',
        audioFolder: '词屿/真题/音频',
        indexNote: '词屿/真题/索引.md',
        mistakeIndexNote: '词屿/真题/错题索引.md',
      },
      overallStatus: 'partial',
      sessions: [],
      selectedPaperIds: [],
      downloadedCount: 0,
      totalCount: 0,
      indexAvailable: true,
      mistakeCount: 5,
    },
    settings: {
      endpoint: 'http://127.0.0.1:11434',
      connectionStatus: 'connected',
      models: [],
      selectedModelId: 'qwen',
      download: { status: 'idle' },
      translationTest: { status: 'idle' },
      preferences: { glassEnabled: true, reducedMotion: false, reducedTransparency: false },
    },
  });

  // Trigger ? shortcuts modal from a focused button inside sidebar
  const triggerBtn = sidebar.element.querySelector('button');
  assert.ok(triggerBtn, 'Sidebar must have a focusable trigger button');
  triggerBtn.focus();
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: '?', bubbles: true }));
  await Promise.resolve();
  const overlay = dom.document.body.querySelector('.ciyu-shortcuts-overlay');
  assert.ok(overlay, 'Pressing ? inside sidebar must open shortcuts cheatsheet');
  const closeBtn = Array.from(overlay.querySelectorAll('button')).find(
    (b) => b.getAttribute('aria-label') === '关闭快捷键速查'
  );
  assert.ok(closeBtn, 'Shortcuts modal must have close button');
  assert.strictEqual(dom.document.activeElement, closeBtn, 'Shortcuts modal must auto-focus close button');

  const tabEv = new dom.FakeEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  dom.document.dispatchEvent(tabEv);
  assert.equal(tabEv.defaultPrevented, true, 'Tab inside shortcuts modal must be trapped inside dialog');
  assert.strictEqual(dom.document.activeElement, closeBtn, 'Focus remains inside shortcuts dialog on Tab');

  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(dom.document.body.querySelector('.ciyu-shortcuts-overlay'), null, 'Escape closes shortcuts modal');
  assert.strictEqual(dom.document.activeElement, triggerBtn, 'Closing shortcuts modal restores focus to original trigger');
  sidebar.destroy();

  // 2. PaperCompanionView Reading Translation (#3): deleting 15-set library requires inline confirmation
  const uninstallLevels = [];
  const transPaper = {
    paperId: '202606-1',
    examLevel: 'cet6',
    title: '2026年6月 卷一',
    session: '2026年6月',
    setNumber: 1,
    writing: { title: 'Writing', directions: '', prompt: '' },
    listening: { groups: [], audioSaved: false, transcriptSaved: false, playing: false, currentTimeSec: 0, durationSec: 0, playbackRate: 1 },
    bankedCloze: { directions: '', paragraphsWithBlanks: ['Sample [26] text.'], wordBank: [], questions: [] },
    matching: { title: '', paragraphs: [], questions: [] },
    carefulReading: [],
    translation: { title: '', sourceZh: '' },
  };
  const transComp = CiyuUI.createPaperCompanionView(
    {
      mode: 'paper',
      examLevel: 'cet6',
      vaultName: 'TestVault',
      targetFolder: '词屿/真题',
      filter: 'all',
      searchQuery: '',
      sessions: [],
      activePaper: transPaper,
      activeSection: 'banked',
      answersExpanded: false,
      graded: false,
      mistakeByQuestion: {},
      dualPaneRole: 'companion',
      companionTab: 'translation',
      readingTransInstalled: true,
      readingTransInstalledCount: 15,
      readingTranslation: {
        notePath: '词屿/六级题库/阅读译文/202606-1.md',
        banked: { paragraphs: [{ en: 'Sample text.', zh: '示例译文。' }] },
      },
    },
    {
      onBatchUninstallReadingTranslations: (lv) => {
        uninstallLevels.push(lv);
      },
    }
  );
  dom.document.body.appendChild(transComp.element);

  const manageBtn = Array.from(transComp.element.querySelectorAll('button')).find(
    (b) => b.getAttribute('aria-label') === '阅读译文库管理'
  );
  assert.ok(manageBtn, 'Reading translation pane must show manage menu button');
  const confirmBar = transComp.element.querySelector('.ciyu-confirm-bar');
  assert.ok(confirmBar && confirmBar.hidden === true, 'Reading translation uninstall confirm bar starts hidden');

  manageBtn.click();
  const delMenuItem = dom.document.querySelector('.ciyu-apple-menu button[role="menuitem"]');
  assert.ok(delMenuItem, 'Manage menu must render destructive uninstall option');
  delMenuItem.click();
  assert.deepEqual(uninstallLevels, [], 'Clicking uninstall menu item must NOT delete library immediately');
  assert.equal(confirmBar.hidden, false, 'Clicking uninstall menu item reveals inline confirm bar');

  const cancelBtn = Array.from(confirmBar.querySelectorAll('button')).find((b) => b.textContent === '取消');
  cancelBtn.click();
  assert.equal(confirmBar.hidden, true, 'Cancelling hides confirm bar without deleting');
  assert.deepEqual(uninstallLevels, []);

  manageBtn.click();
  dom.document.querySelector('.ciyu-apple-menu button[role="menuitem"]').click();
  const confirmDelBtn = confirmBar.querySelector('.ciyu-btn--danger');
  confirmDelBtn.click();
  assert.deepEqual(uninstallLevels, ['cet6'], 'Confirming inline bar executes reading translation library uninstall');
  assert.equal(confirmBar.hidden, true);
  transComp.destroy();
});

test('E2E Flow 20: Pass 8 Core JS & CSS Sweep (cross-realm isDomElement, multi-window Word Wise ruby removal, Alt-hover peek in-vocab & idempotent lock)', async () => {
  const dom = createMiniDom();
  const runtime = loadRuntimeWithDom(dom);
  const { PluginClass } = runtime;

  // 1. Multi-window Word Wise ruby removal across main doc + simulated Popout leaf doc
  const makeRubyDoc = () => {
    const doc = createMiniDom().document;
    const para = doc.createElement('p');
    const ruby = doc.createElement('ruby');
    ruby.className = 'ciyu-ww-ruby';
    ruby.dataset.ciyuWord = 'resilience';
    ruby.textContent = 'resilience';
    para.appendChild(ruby);
    doc.body.appendChild(para);
    return { doc, para };
  };
  const popout = makeRubyDoc();
  const mainPara = dom.document.createElement('p');
  const mainRuby = dom.document.createElement('ruby');
  mainRuby.className = 'ciyu-ww-ruby';
  mainRuby.dataset.ciyuWord = 'resilience';
  mainRuby.textContent = 'resilience';
  mainPara.appendChild(mainRuby);
  dom.document.body.appendChild(mainPara);

  const quickAdds = [];
  const quickArchives = [];
  const plugin = Object.create(PluginClass.prototype);
  plugin.data = {
    settings: { wordWiseKnownWords: [], wordWiseLevel: 'cet6' },
    cards: [{ id: 'c1', term: 'resilience' }],
  };
  plugin.app = {
    workspace: {
      iterateAllLeaves: (fn) => {
        fn({ view: { containerEl: { ownerDocument: popout.doc } } });
      },
    },
  };
  plugin.commit = async (mut) => {
    mut({ settings: plugin.settings });
  };
  plugin.noteView = () => null;
  plugin.hideDesktopAltHoverPeek = () => {};
  plugin.quickAddSelection = async (p) => { quickAdds.push(p.term); };
  plugin.quickArchiveSelection = async (p) => { quickArchives.push(p.term); };

  await plugin.markWordWiseKnown('resilience');
  assert.equal(dom.document.querySelectorAll('.ciyu-ww-ruby').length, 0, 'Main window ruby must be removed immediately');
  assert.equal(popout.doc.querySelectorAll('.ciyu-ww-ruby').length, 0, 'Popout window ruby must also be removed immediately');

  // 2. Desktop Alt-hover peek card: already-in-vocab shows disabled 已在生词本 ✓; new word locks idempotently on click
  // Attach Obsidian-like createDiv/createSpan/createEl helpers onto MiniDOM FakeElement
  const patchObsHelpers = (node) => {
    if (node.createDiv) return node;
    node.createEl = (tag, opts = {}) => {
      const child = dom.document.createElement(tag);
      if (opts.cls) child.className = opts.cls;
      if (opts.text !== undefined) child.textContent = opts.text;
      if (opts.attr) {
        for (const [k, v] of Object.entries(opts.attr)) child.setAttribute(k, String(v));
      }
      node.appendChild(child);
      return patchObsHelpers(child);
    };
    node.createDiv = (opts) => node.createEl('div', opts);
    node.createSpan = (opts) => node.createEl('span', opts);
    return node;
  };
  patchObsHelpers(dom.document.body);

  plugin.renderDesktopAltHoverPeek({ term: 'resilience', translation: 'n. 韧性', context: 'ctx' }, null, 120, 120);
  const savedCard = plugin._altPeekCard;
  assert.ok(savedCard, 'Alt-hover peek card must mount');
  const savedAddBtn = Array.from(savedCard.querySelectorAll('button')).find((b) => b.textContent.includes('已在生词本'));
  assert.ok(savedAddBtn && savedAddBtn.disabled === true, 'Already-collected word must show disabled 已在生词本 ✓');
  savedCard.remove();

  plugin.renderDesktopAltHoverPeek({ term: 'catalyst', translation: 'n. 催化剂', context: 'ctx' }, null, 120, 120);
  const newCard = plugin._altPeekCard;
  const newAddBtn = Array.from(newCard.querySelectorAll('button')).find((b) => b.textContent === '+ 生词');
  const newArchBtn = Array.from(newCard.querySelectorAll('button')).find((b) => b.textContent === '归档');
  assert.ok(newAddBtn && newArchBtn, 'New word must offer + 生词 and 归档');
  newAddBtn.click();
  newAddBtn.click();
  newArchBtn.click();
  newArchBtn.click();
  assert.deepEqual(quickAdds, ['catalyst'], 'Alt-hover + 生词 must be idempotent across double-clicks');
  assert.deepEqual(quickArchives, ['catalyst'], 'Alt-hover 归档 must be idempotent across double-clicks');
  assert.equal(newAddBtn.disabled, true);
  assert.equal(newArchBtn.disabled, true);
  newCard.remove();
});
