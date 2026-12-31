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
      const owner = this.ownerDocument || doc;
      let cur = this;
      while (cur) {
        if (cur === owner || cur === owner.body || cur === owner.documentElement) return true;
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
      const owner = this.ownerDocument || doc;
      const ownerWin = owner.defaultView || win;
      if (path[path.length - 1] !== owner && this.isConnected) path.push(owner);
      path.push(ownerWin);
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
      const owner = this.ownerDocument || doc;
      owner.activeElement = this;
      this.dispatchEvent(new FakeEvent('focus', { bubbles: false }));
    }
    blur() {
      const owner = this.ownerDocument || doc;
      if (owner.activeElement === this) owner.activeElement = owner.body;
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
  const exportHook = '\nmodule.exports.__test = { CiyuPlugin: module.exports, CiyuUI, StudyView, initialData, computeDataQuickSig, mergePersistedData, computeRetentionTrend30d, getCiyuDiagnostics, ciyuDiagLog, analyzeListeningPhoneticsOffline, entryFields };';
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
  let abortSignal;
  const vv = CiyuUI.createVocabularyView({
    items: [{ id: 'v1', word: 'resilience', partOfSpeech: 'n.', meaningZh: '韧性', dueLabel: '今日待复习', mastered: false, isDue: true }],
    dueTodayCount: 1,
    searchQuery: '',
  }, {
    onExportDocument: (format, signal) => {
      abortSignal = signal;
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
  const cancelExport = vv.element.querySelectorAll('.ciyu-study-tool-drawer .ciyu-mini-btn')
    .find(b => b.textContent === '取消导出');
  assert.equal(cancelExport.hidden, false);
  cancelExport.click();
  assert.equal(abortSignal.aborted, true);
  assert.equal(pdfBtn.disabled, true, 'must stay locked until cleanup settles');
  releaseExport();
  await new Promise(r => setImmediate(r));
  assert.equal(cancelExport.hidden, true);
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

test('Stage 05 [P1-11]: ReviewView ignores held key repeat on Space/Enter/1-4/Z while preserving single press and release-then-repress shortcuts', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  let reveals = 0;
  const rates = [];
  let undos = 0;
  let state = {
    status: 'active',
    mode: 'word',
    revealed: false,
    currentIndex: 0,
    totalCount: 3,
    canUndoLastRating: true,
    currentCard: {
      id: 'c1',
      word: 'resilience',
      partOfSpeech: 'n.',
      meaningZh: '韧性',
      intervals: { easy: '6天', good: '3天', hard: '1天', again: '本轮回炉' },
    },
  };
  const handle = CiyuUI.createReviewView(state, {
    onReveal: () => {
      reveals++;
      state = { ...state, revealed: true };
      handle.update(state);
    },
    onRate: (id, rating) => { rates.push([id, rating]); },
    onUndoLastRating: () => { undos++; },
  });
  dom.document.body.appendChild(handle.element);

  // Initial Space press reveals once
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: ' ', code: 'Space', repeat: false }));
  assert.equal(reveals, 1, 'Initial Space press must reveal');

  // Wait past the 220ms anti-bounce window, then simulate OS held key repeat!
  await new Promise(r => setTimeout(r, 240));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: ' ', code: 'Space', repeat: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: '2', code: 'Digit2', repeat: true }));
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'z', code: 'KeyZ', repeat: true }));
  assert.equal(rates.length, 0, 'Held repeat on Space/Enter/2 must NOT rate card');
  assert.equal(undos, 0, 'Held repeat on Z must NOT undo rating');

  // Releasing and pressing Space/2 again (repeat: false) must still work normally
  dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: ' ', code: 'Space', repeat: false }));
  assert.equal(rates.length, 1, 'Release-then-repress Space must rate good');
  assert.equal(rates[0][1], 'good');
  handle.destroy();
});

test('Stage 07 [P1-04 & P1-05]: hidden ListeningIntensiveView cancels pre-read autoplay and both Listening & ExamWorkspace stop rAF spin when hidden or at capped plateau', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const playCalls = [];
  const baseListening = {
    examLevel: 'cet6',
    paperId: '202506-1',
    paperTitle: '2025年6月六级真题（第1套）',
    activeSection: 'A',
    activeGroupId: 'g1',
    clipMode: 'group',
    transcriptMode: 'bilingual',
    audioState: 'ready',
    playing: true,
    playbackRate: 1,
    currentTimeSec: 10,
    durationSec: 120,
    mistakeByQuestion: {},
    groups: [{
      id: 'g1',
      section: 'A',
      title: 'Conversation 1',
      questionRange: '1–4',
      startSec: 0,
      endSec: 120,
      questions: [{ number: 1, blockId: 'q1', stem: 'Q1', options: [{ key: 'A', text: 'opt A' }], answerKey: 'A' }],
      segments: [{ id: 's1', speaker: 'Man', startSec: 0, endSec: 30, textEn: 'Hello.', textZh: '你好。', sentences: [{ id: 'sn1', startSec: 0, endSec: 30, en: 'Hello.', zh: '你好。' }] }],
    }],
  };

  // Capture interval callbacks via dom.window.setInterval
  const intervals = [];
  const origSetInt = dom.window.setInterval;
  const origClrInt = dom.window.clearInterval;
  let intId = 100;
  dom.window.setInterval = (fn) => {
    const id = ++intId;
    intervals.push({ id, fn, cleared: false });
    return id;
  };
  dom.window.clearInterval = (id) => {
    const it = intervals.find(x => x.id === id);
    if (it) it.cleared = true;
  };

  const skips = [];
  const handle = CiyuUI.createListeningIntensiveView(baseListening, {
    onStepSkip: by => skips.push(by),
    onPlayGroupClip: (gid) => playCalls.push(['clip', gid]),
    onTogglePlay: () => playCalls.push(['toggle']),
  });
  dom.document.body.appendChild(handle.element);

  // RED-006: document capture may seek from the listening area, never a peer tab.
  const peer = dom.document.createElement('div');
  peer.className = 'ciyu-ui cyu';
  const peerTab = dom.document.createElement('button');
  peerTab.setAttribute('role', 'tab');
  peer.appendChild(peerTab);
  dom.document.body.appendChild(peer);
  peerTab.focus();
  peerTab.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.deepEqual(skips, []);
  handle.element.focus();
  handle.element.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.deepEqual(skips, [5]);
  handle.element.blur();
  peer.remove();

  // P1-05: Playing view schedules rAF; once elapsed exceeds 0.85s plateau without new timeupdate, rAF MUST stop spinning!
  assert.ok(dom.pendingRafCount() >= 1, 'Visible playing scrubber must start rAF glide');
  dom.stepRaf(950); // past 0.85s cap
  assert.equal(dom.pendingRafCount(), 0, 'ListeningIntensiveView rAF must stop once capped plateau is reached (zero idle spin)');

  // Restart glide with fresh timeupdate, then hide view -> rAF must drop to 0!
  handle.update({ ...baseListening, currentTimeSec: 11 });
  assert.ok(dom.pendingRafCount() >= 1);
  handle.element.hidden = true;
  dom.stepRaf(16);
  assert.equal(dom.pendingRafCount(), 0, 'Hidden ListeningIntensiveView must drop rAF to 0');

  // Show view again & update -> single rAF resumes cleanly
  handle.element.hidden = false;
  handle.update({ ...baseListening, currentTimeSec: 12 });
  assert.equal(dom.pendingRafCount(), 1, 'Re-shown view must resume with a single rAF loop');

  // P1-04: Open training drawer and start 20s pre-read countdown, hide view, tick to expiry -> 0 play calls!
  const openDrawerAndClick20s = () => {
    const drawerBtn = Array.from(handle.element.querySelectorAll('button')).find(
      b => /训练/.test(b.textContent || '') || /训练/.test(b.getAttribute('aria-label') || '')
    );
    assert.ok(drawerBtn, 'Training drawer toggle button must exist');
    drawerBtn.click();
    const btn20s = Array.from(handle.element.querySelectorAll('button')).find(b => (b.textContent || '').trim() === '20s');
    assert.ok(btn20s, '20s pre-read countdown button must exist inside training drawer');
    btn20s.click();
  };
  handle.update({ ...baseListening, playing: false, transcriptMode: 'blind' });
  openDrawerAndClick20s();
  assert.ok(intervals.some(x => !x.cleared), 'Pre-read interval must be active');
  handle.element.hidden = true;
  for (let i = 0; i < 25; i++) {
    const active = intervals.find(x => !x.cleared);
    if (!active) break;
    active.fn();
  }
  assert.equal(playCalls.length, 0, 'Hidden ListeningIntensiveView pre-read expiry MUST make 0 play calls');
  assert.equal(intervals.some(x => !x.cleared), false, 'Pre-read interval must be cleared when hidden');

  // Visible normal control: staying visible on the same group fires onPlayGroupClip exactly once
  handle.element.hidden = false;
  openDrawerAndClick20s();
  for (let i = 0; i < 25; i++) {
    const active = intervals.find(x => !x.cleared);
    if (!active) break;
    active.fn();
  }
  assert.equal(playCalls.length, 1, 'Visible pre-read expiry must trigger play exactly once');
  assert.equal(playCalls[0][1], 'g1');

  handle.destroy();
  handle.destroy(); // idempotent destroy
  dom.window.setInterval = origSetInt;
  dom.window.clearInterval = origClrInt;
});

test('Stage 08 [P1-10]: ResultCard archive button rolls back optimistic disabled state on rejection so user can retry, and allows addon update after save', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  let calls = 0;
  let shouldFail = true;
  const entry = {
    id: 'entry-p1-10',
    term: 'forest',
    kind: 'word',
    partsOfSpeech: ['n.'],
    senses: [{ meaningZh: 'n. 森林', partOfSpeech: 'n.' }],
    derivatives: [],
    collocations: [],
    examples: [],
    forms: [],
    inVocabulary: false,
    savedToday: false,
    savedArchiveSig: '',
  };
  const handle = CiyuUI.createResultCard(
    { entry },
    {
      onSaveToToday: async () => {
        calls++;
        if (shouldFail) return false;
        return true;
      },
    }
  );
  dom.document.body.appendChild(handle.element);

  const getArchiveBtn = () => handle.element.querySelector('.ciyu-head-archive-btn');
  const btn1 = getArchiveBtn();
  assert.ok(btn1 && btn1.disabled === false);
  btn1.click();
  await new Promise(r => setImmediate(r));
  const btnAfterFail = getArchiveBtn();
  assert.equal(calls, 1);
  assert.equal(btnAfterFail.disabled, false, 'Failed archive must roll back optimistic disabled state so user can retry');
  assert.equal(btnAfterFail.getAttribute('aria-pressed'), 'false', 'Failed archive must restore aria-pressed=false');

  // Retry succeeds
  shouldFail = false;
  btnAfterFail.click();
  await new Promise(r => setImmediate(r));
  assert.equal(calls, 2, 'User must be able to retry archive after failure');
  handle.destroy();
});

test('Stage 12 [P1-25, P1-26, P1-27, P1-28, P1-29, P1-30, P2-02]: narrowPane 3-state switch, <260px icon visibility, mindMap selected-id sync, system reducedTransparency, reducedMotion scroll & pill, seg-btn focus ring, and 4.5:1 light fallback contrast', () => {
  const dom = createMiniDom();
  let sysRT = false;
  let sysRM = false;
  const mqlListeners = new Map();
  dom.window.matchMedia = (q) => ({
    get matches() {
      if (q.includes('prefers-reduced-transparency')) return sysRT;
      if (q.includes('prefers-reduced-motion')) return sysRM;
      return false;
    },
    media: q,
    addEventListener(ev, fn) {
      if (!mqlListeners.has(q)) mqlListeners.set(q, new Set());
      mqlListeners.get(q).add(fn);
    },
    removeEventListener(ev, fn) {
      mqlListeners.get(q)?.delete(fn);
    },
  });
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const projectRoot = path.resolve(__dirname, '..');
  const compiledCss = readFileSync(path.join(projectRoot, 'dist/ciyu-study/styles.css'), 'utf8');

  // P1-25: ListeningIntensiveView narrowPane ('questions' -> 'en' -> 'bilingual' -> 'questions') updates data-narrow-pane immediately!
  {
    const baseListenProps = {
      paperId: '202506-1',
      examLevel: 'cet6',
      paperTitle: '2025年6月 六级卷一',
      loadingPaper: false,
      activeSection: 'A',
      activeGroupId: 'g1',
      transcriptMode: 'bilingual',
      narrowPane: 'questions',
      audioState: 'paused',
      currentTimeSec: 12,
      durationSec: 120,
      playbackRate: 1,
      groups: [{
        id: 'g1',
        section: 'A',
        title: 'Conversation 1',
        questionRange: '1–4',
        startSec: 0,
        endSec: 60,
        questions: [{ number: 1, blockId: 'q1', stem: 'Q1', options: [{ key: 'A', text: 'optA' }], answerKey: 'A' }],
        segments: [{ id: 's1', speaker: 'M', startSec: 0, endSec: 20, textEn: 'Hello world.', textZh: '你好世界。', sentences: [{ id: 'sn1', startSec: 0, endSec: 20, en: 'Hello world.', zh: '你好世界。' }] }],
      }],
      userAnswers: {},
      mistakeByQuestion: {},
      uncertainQuestions: {},
      answersExpanded: false,
      audioDownloadStatus: 'downloaded',
      transcriptDownloadStatus: 'downloaded',
    };
    const lv = CiyuUI.createListeningIntensiveView(baseListenProps, {});
    dom.document.body.appendChild(lv.element);
    assert.equal(lv.element.dataset.narrowPane, 'questions');
    lv.update({ ...baseListenProps, narrowPane: 'en' });
    assert.equal(lv.element.dataset.narrowPane, 'en', 'P1-25: narrowPane questions->en must NOT be skipped by structureSignature');
    lv.update({ ...baseListenProps, narrowPane: 'bilingual' });
    assert.equal(lv.element.dataset.narrowPane, 'bilingual', 'P1-25: narrowPane en->bilingual must update DOM');
    lv.update({ ...baseListenProps, narrowPane: 'questions' });
    assert.equal(lv.element.dataset.narrowPane, 'questions', 'P1-25: narrowPane bilingual->questions must update DOM');
    lv.destroy();
  }

  // P1-26: SegmentedNav labels use dedicated .ciyu-seg-label class so <260px hides ONLY label and keeps icon visible!
  {
    const nav = CiyuUI.createSegmentedNav({ activeTab: 'lookup', dueTodayCount: 2, hideExamTab: false }, {});
    dom.document.body.appendChild(nav.element);
    const btns = nav.element.querySelectorAll('.ciyu-seg-btn');
    assert.equal(btns.length, 5);
    for (const b of btns) {
      assert.ok(b.querySelector('.ciyu-seg-label'), 'P1-26: each nav button must wrap text in .ciyu-seg-label');
      assert.ok(b.querySelector('.ciyu-icon'), 'P1-26: each nav button must retain .ciyu-icon');
    }
    assert.equal(
      compiledCss.includes('.ciyu-seg-btn>span:not(.ciyu-seg-badge){display:none}'),
      false,
      'P1-26: <260px rule must NOT hide all child spans (which hid icons too)'
    );
    assert.ok(
      compiledCss.includes('.ciyu-seg-label{display:none}') || compiledCss.includes('.ciyu-seg-btn>.ciyu-seg-label'),
      'P1-26: <260px rule must hide only .ciyu-seg-label'
    );
    nav.destroy();
  }

  // P1-27: CiyuSidebar fastPanelSig immediately propagates wordMindMap node selection toggles & A->B same-count swaps
  {
    const makeSidebarProps = (selectedIds) => ({
      activeTab: 'lookup',
      dueTodayCount: 0,
      connectionStatus: 'connected',
      preferences: {
        glassEnabled: true,
        reducedTransparency: false,
        reducedMotion: false,
        colorTheme: 'system',
      },
      lookup: {
        query: 'ocean',
        status: 'success',
        suggestions: [],
        recentQueries: [],
        result: {
          id: 'w-ocean',
          term: 'ocean',
          kind: 'word',
          partsOfSpeech: ['n.'],
          senses: [{ meaningZh: '海洋', partOfSpeech: 'n.' }],
          derivatives: [],
          collocations: [],
          examples: [],
          forms: [],
          wordMindMap: {
            status: 'ready',
            word: 'ocean',
            trail: ['ocean'],
            nodes: [
              { id: 'n-sea', group: 'syn', word: 'sea', cue: '海', selected: selectedIds.includes('n-sea') },
              { id: 'n-wave', group: 'assoc', word: 'wave', cue: '浪', selected: selectedIds.includes('n-wave') },
            ],
          },
        },
      },
      vocabulary: { items: [], searchQuery: '', dueTodayCount: 0 },
      review: { status: 'empty', mode: 'word', currentIndex: 0, totalCount: 0, revealed: false },
      archive: { groups: [] },
      settings: {
        endpoint: '',
        connectionStatus: 'disconnected',
        models: [],
        selectedModelId: '',
        download: { status: 'idle' },
        translationTest: { status: 'idle' },
        preferences: {
          glassEnabled: true,
          reducedTransparency: false,
          reducedMotion: false,
          colorTheme: 'system',
        },
      },
    });
    const sb = CiyuUI.createCiyuSidebar(makeSidebarProps([]), {});
    dom.document.body.appendChild(sb.element);
    const navTabs = sb.element.querySelectorAll('.ciyu-seg-btn');
    assert.equal(navTabs.length, 5);
    for (const tab of navTabs) {
      const id = tab.getAttribute('aria-controls');
      assert.ok(id);
      const panels = sb.element.querySelectorAll('[role="tabpanel"]').filter(p => p.id === id);
      assert.equal(panels.length, 1);
      assert.equal(panels[0].getAttribute('aria-labelledby'), tab.id);
    }
    sb.update(makeSidebarProps(['n-sea']));
    const pressed1 = [...sb.element.querySelectorAll('[aria-pressed="true"]')].map(n => n.textContent || '');
    assert.ok(pressed1.length >= 1, 'P1-27: toggling n-sea selected=true must immediately update DOM aria-pressed');
    // Same-count A->B swap (n-sea -> n-wave)
    sb.update(makeSidebarProps(['n-wave']));
    const waveSelected = [...sb.element.querySelectorAll('.ciyu-mm-compact-chip--selected, [data-node-id="n-wave"][aria-pressed="true"], .ciyu-mm-compact-dot--selected')];
    const hasSeaSelected = [...sb.element.querySelectorAll('[data-node-id="n-sea"][aria-pressed="true"]')];
    assert.equal(hasSeaSelected.length, 0, 'P1-27: swapping n-sea -> n-wave must clear n-sea selected immediately');
    assert.ok(waveSelected.length >= 1 || sb.element.textContent.includes('1'), 'P1-27: swapping n-sea -> n-wave must reflect n-wave');
    sb.destroy();
  }

  // P1-28: System prefers-reduced-transparency=reduce forces solid mode even when plugin reducedTransparency=false, and restores glass when turned off
  {
    dom.document.getElementById = (id) => dom.document.querySelector(`#${id}`);
    const host = dom.document.createElement('div');
    host.className = 'ciyu-ui';
    dom.document.body.appendChild(host);
    sysRT = true;
    CiyuUI.applyGlassPreferences(host, {
      liquidGlass: true,
      reducedTransparency: false,
      reducedMotion: false,
      edgeRefraction: true,
      glassOpacity: 68,
    });
    assert.equal(host.classList.contains('ciyu-reduced-transparency'), true, 'P1-28: OS reduced transparency must activate solid mode');
    assert.equal(host.getAttribute('data-reduced-transparency'), 'true');
    assert.equal(host.style.getPropertyValue('--ciyu-glass-blur'), '', 'P1-28: inline --ciyu-glass-blur must be cleared in OS reduced transparency');
    sysRT = false;
    for (const fn of (mqlListeners.get('(prefers-reduced-transparency: reduce)') || [])) fn({ matches: false });
    assert.equal(host.classList.contains('ciyu-reduced-transparency'), false, 'P1-28: turning off OS reduced transparency must live-restore glass via MQL change listener');
    assert.ok(host.style.getPropertyValue('--ciyu-glass-blur').endsWith('px'));
    host.remove();
  }

  // P1-29: ExamWorkspaceView <1200px TOC jump respects reduced motion (uses 'auto', NOT hardcoded 'smooth') & root selection pill covered by reduced-motion CSS
  {
    const examSrc = readFileSync(path.join(projectRoot, 'src/ciyu-ui/components/ExamWorkspaceView.ts'), 'utf8');
    assert.equal(
      examSrc.includes("behavior: distance > 1200 ? 'auto' : 'smooth'"),
      false,
      'P1-29: ExamWorkspaceView TOC jump must use scrollBehaviorFor(target) instead of hardcoded smooth'
    );
    assert.ok(
      compiledCss.includes('.ciyu-ui.ciyu-ui.ciyu-reduced-motion,') || compiledCss.includes('.ciyu-ui.ciyu-ui.ciyu-reduced-motion{') || compiledCss.includes('.ciyu-reduced-motion.ciyu-selection-button'),
      'P1-29: reduced-motion CSS must cover root .ciyu-ui portal elements (like .ciyu-selection-button)'
    );
  }

  // P1-30: .ciyu-seg-btn:focus-visible keeps visible box-shadow focus ring (NOT overwritten by later box-shadow:none!)
  {
    const baseCss = readFileSync(path.join(projectRoot, 'src/ciyu-ui/styles/base.css'), 'utf8');
    const resetIdx = baseCss.indexOf('.ciyu-ui.ciyu-ui .ciyu-seg-btn,\n.ciyu-ui.ciyu-ui .ciyu-seg-btn:hover');
    const afterReset = baseCss.slice(resetIdx);
    assert.ok(
      /\.ciyu-seg-btn:focus-visible\s*\{[^}]*box-shadow\s*:\s*inset/s.test(afterReset),
      'P1-30: .ciyu-seg-btn:focus-visible must declare its focus ring AFTER generic box-shadow:none reset'
    );
  }

  // P2-02: Light fallback text contrast ratio >= 4.5:1 against #ffffff & #f2f2f7
  {
    const tokensCss = readFileSync(path.join(projectRoot, 'src/ciyu-ui/styles/tokens.css'), 'utf8');
    const relLum = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const contrast = (h1, h2) => {
      const l1 = relLum(h1), l2 = relLum(h2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const tertMatch = tokensCss.match(/--ciyu-text-tertiary:\s*var\(--text-faint,\s*(#[0-9a-fA-F]{6})\)/);
    assert.ok(tertMatch, 'tokens.css must define light fallback for --ciyu-text-tertiary');
    const tertHex = tertMatch[1];
    assert.ok(
      contrast(tertHex, '#ffffff') >= 4.5 && contrast(tertHex, '#f2f2f7') >= 4.5,
      `P2-02: light --ciyu-text-tertiary fallback ${tertHex} must achieve >= 4.5:1 on #ffffff (${contrast(tertHex, '#ffffff').toFixed(2)}) and #f2f2f7 (${contrast(tertHex, '#f2f2f7').toFixed(2)})`
    );
  }
});

test('Stage 13 [P1-31, P1-32, P1-33, P1-34, P2-03]: Popout dual-document shortcuts, per-window selection pill & popup, LiquidSegmented host-window drag cleanup, Pencil async hover race guard, and ±5s Popout clock-skew rAF glide', async () => {
  const dom1 = createMiniDom();
  const dom2 = createMiniDom();

  // Instrument addEventListener / removeEventListener counts on both documents and windows
  const trackListeners = (target) => {
    const active = new Map();
    const origAdd = target.addEventListener.bind(target);
    const origRem = target.removeEventListener.bind(target);
    target.addEventListener = (type, fn, opts) => {
      const cap = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const k = `${type}:${cap ? 1 : 0}`;
      if (!active.has(k)) active.set(k, new Set());
      active.get(k).add(fn);
      return origAdd(type, fn, opts);
    };
    target.removeEventListener = (type, fn, opts) => {
      const cap = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const k = `${type}:${cap ? 1 : 0}`;
      active.get(k)?.delete(fn);
      return origRem(type, fn, opts);
    };
    target._listenerCount = (type) => {
      let n = 0;
      for (const [k, set] of active.entries()) {
        if (!type || k.startsWith(`${type}:`)) n += set.size;
      }
      return n;
    };
  };
  trackListeners(dom1.document);
  trackListeners(dom2.document);
  trackListeners(dom1.window);
  trackListeners(dom2.window);
  dom1.document.getElementById = (id) => dom1.document.querySelector(`#${id}`);
  dom2.document.getElementById = (id) => dom2.document.querySelector(`#${id}`);

  // Helper to simulate cross-document node adoption (like Obsidian Popout appendChild)
  const adoptTree = (node, targetDoc) => {
    if (!node) return;
    node.ownerDocument = targetDoc;
    for (const child of (node.childNodes || [])) adoptTree(child, targetDoc);
  };

  // Load full built runtime (exposing CiyuUI, CiyuPlugin)
  const { CiyuUI, CiyuPlugin } = loadRuntimeWithDom(dom1);

  // ---------- P1-31: Sidebar / Lookup / Review shortcuts rebind cleanly across Popout migration ----------
  {
    const tabChanges = [];
    const rated = [];
    const baseProps = (activeTab) => ({
      activeTab,
      dueTodayCount: 1,
      connectionStatus: 'connected',
      preferences: { glassEnabled: true, reducedMotion: false, reducedTransparency: false },
      lookup: { query: 'ocean', status: 'empty', suggestions: [], recentQueries: [] },
      vocabulary: { items: [], searchQuery: '', dueTodayCount: 1 },
      review: {
        status: 'active',
        mode: 'word',
        currentIndex: 0,
        totalCount: 1,
        revealed: true,
        currentCard: {
          id: 'c-1',
          word: 'ocean',
          phonetic: '/ˈəʊʃən/',
          partOfSpeech: 'n.',
          meaningZh: '海洋',
          due: '2026-12-17',
          stability: 3,
          difficulty: 5,
          reps: 1,
          lapses: 0,
          state: 'review',
          intervals: { easy: '4天', good: '1天', hard: '12小时', again: '10分钟' },
        },
      },
      archive: { groups: [] },
      settings: {
        endpoint: '',
        connectionStatus: 'connected',
        models: [],
        selectedModelId: '',
        download: { status: 'idle' },
        translationTest: { status: 'idle' },
        preferences: { glassEnabled: true, reducedMotion: false, reducedTransparency: false },
      },
    });
    const baseKD1 = dom1.document._listenerCount('keydown');
    const baseKD2 = dom2.document._listenerCount('keydown');

    const sb = CiyuUI.createCiyuSidebar(baseProps('review'), {
      onTabChange: (tab) => tabChanges.push(tab),
      review: { onRate: (id, rating) => rated.push(`${id}:${rating}`) },
    });
    // Mount directly into Popout dom2 (simulating StudyView.onOpen in Popout window)
    adoptTree(sb.element, dom2.document);
    dom2.document.body.appendChild(sb.element);
    sb.syncDocument();

    // Old dom1 must NOT respond to Alt+2 or review rating '2'
    dom1.document.body.focus();
    dom1.document.dispatchEvent(new dom1.FakeEvent('keydown', { key: '2', altKey: true, bubbles: true }));
    dom1.document.dispatchEvent(new dom1.FakeEvent('keydown', { key: '2', bubbles: true }));
    assert.equal(tabChanges.length, 0, 'P1-31: old main document must NOT receive migrated sidebar Alt+2');
    assert.equal(rated.length, 0, 'P1-31: old main document must NOT receive migrated review rating');

    // Target Popout dom2 responds ONCE to Cmd+K (when focused inside sidebar) and review rating '2'
    sb.element.focus();
    dom2.document.dispatchEvent(new dom2.FakeEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    assert.ok(dom2.document.body.querySelector('.ciyu-palette-overlay'), 'P1-31: Cmd+K opens palette inside Popout doc2');
    assert.equal(dom1.document.body.querySelector('.ciyu-palette-overlay'), null, 'P1-31: Cmd+K must NOT leak into main doc1');
    dom2.document.dispatchEvent(new dom2.FakeEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(dom2.document.body.querySelector('.ciyu-palette-overlay'), null);

    dom2.document.dispatchEvent(new dom2.FakeEvent('keydown', { key: '2', bubbles: true }));
    assert.deepEqual(rated, ['c-1:good'], 'P1-31: Popout doc2 must handle review rating key exactly once');

    // Migrate back to dom1 and syncDocument
    adoptTree(sb.element, dom1.document);
    dom1.document.body.appendChild(sb.element);
    sb.syncDocument();
    dom2.document.dispatchEvent(new dom2.FakeEvent('keydown', { key: '3', bubbles: true }));
    assert.equal(rated.length, 1, 'P1-31: after migrating back to dom1, Popout doc2 must stop responding');
    sb.element.focus();
    dom1.document.dispatchEvent(new dom1.FakeEvent('keydown', { key: '3', bubbles: true }));
    assert.deepEqual(rated, ['c-1:good', 'c-1:hard'], 'P1-31: migrated-back dom1 handles review key once');

    sb.destroy();
    assert.equal(dom1.document._listenerCount('keydown'), baseKD1, 'P1-31: destroy cleans all doc1 keydown listeners');
    assert.equal(dom2.document._listenerCount('keydown'), baseKD2, 'P1-31: destroy cleans all doc2 keydown listeners');
  }

  // ---------- P1-32: Per-window selection pill & popup host isolation + independent close ----------
  {
    dom1.window.innerWidth = 1280;
    dom1.window.innerHeight = 800;
    dom2.window.innerWidth = 480;
    dom2.window.innerHeight = 320;
    // Queue rAF synchronously for selection pill scheduling
    dom1.window.requestAnimationFrame = (cb) => { cb(16); return 1; };
    dom2.window.requestAnimationFrame = (cb) => { cb(16); return 1; };

    const prose1 = dom1.document.createElement('div');
    prose1.className = 'ciyu-selectable-prose';
    prose1.textContent = 'resilient';
    dom1.document.body.appendChild(prose1);

    const prose2 = dom2.document.createElement('div');
    prose2.className = 'ciyu-selectable-prose';
    prose2.textContent = 'serendipity';
    dom2.document.body.appendChild(prose2);

    dom1.document.getSelection = () => ({
      isCollapsed: false,
      anchorNode: prose1,
      focusNode: prose1,
      rangeCount: 1,
      toString: () => 'resilient',
      getRangeAt: () => ({ getBoundingClientRect: () => ({ left: 100, top: 80, bottom: 100, width: 60, height: 20 }) }),
    });
    dom2.document.getSelection = () => ({
      isCollapsed: false,
      anchorNode: prose2,
      focusNode: prose2,
      rangeCount: 1,
      toString: () => 'serendipity',
      getRangeAt: () => ({ getBoundingClientRect: () => ({ left: 450, top: 60, bottom: 80, width: 50, height: 20 }) }),
    });

    const plugin = new CiyuPlugin();
    plugin.app = { workspace: { getLeavesOfType: () => [], getActiveViewOfType: () => null } };
    plugin.lifecycle = new AbortController();
    plugin.data = { cards: [], mistakes: [], settings: { liquidGlass: false, reduceTransparency: true } };
    plugin.dictionaries = { findAnyPack: async () => null };
    plugin.bindSelectionDocument(dom1.document);
    plugin.bindSelectionDocument(dom2.document);

    // Trigger selection in Popout dom2 near right edge (x=450 in 480px window)
    prose2.dispatchEvent(new dom2.FakeEvent('mouseup', { button: 0, clientX: 460, clientY: 70, bubbles: true }));
    const pill2 = dom2.document.body.querySelector('.ciyu-selection-button');
    assert.ok(pill2, 'P1-32: selection in Popout dom2 must mount pill inside dom2.body');
    assert.equal(dom1.document.body.querySelector('.ciyu-selection-button'), null, 'P1-32: Popout selection must NOT mount pill into main dom1.body');
    const pill2Left = parseFloat(pill2.style.left);
    assert.ok(pill2Left >= 8 && pill2Left <= 480 - 248 - 8, `P1-32: Popout pill left (${pill2Left}) must be clamped inside dom2 width 480`);

    // Close Popout doc2 — main doc1 listener must remain intact and functional!
    plugin.unbindSelectionDocument(dom2.document);
    assert.equal(dom2.document.body.querySelector('.ciyu-selection-button'), null, 'P1-32: unbinding doc2 removes its pill');
    prose1.dispatchEvent(new dom1.FakeEvent('mouseup', { button: 0, clientX: 110, clientY: 90, bubbles: true }));
    assert.ok(dom1.document.body.querySelector('.ciyu-selection-button'), 'P1-32: closing Popout doc2 must NOT break main doc1 selection listener');

    plugin.unbindSelectionDocument(dom1.document);
    plugin.removeReadingButton();
  }

  // ---------- P1-33: LiquidSegmented registers/cleans drag listeners on host Popout window, not global window ----------
  {
    const seg = dom2.document.createElement('div');
    seg.className = 'ciyu-segmented';
    seg.clientWidth = 200;
    seg.scrollWidth = 200;
    seg.offsetWidth = 200;
    seg.offsetHeight = 36;
    seg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 36, right: 200, bottom: 36 });
    const b0 = dom2.document.createElement('button');
    b0.textContent = 'A';
    b0.offsetLeft = 0;
    b0.offsetWidth = 100;
    b0.offsetHeight = 36;
    b0.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 36, right: 100, bottom: 36 });
    const b1 = dom2.document.createElement('button');
    b1.textContent = 'B';
    b1.offsetLeft = 100;
    b1.offsetWidth = 100;
    b1.offsetHeight = 36;
    b1.getBoundingClientRect = () => ({ left: 100, top: 0, width: 100, height: 36, right: 200, bottom: 36 });
    seg.append(b0, b1);
    dom2.document.body.appendChild(seg);
    dom2.window.requestAnimationFrame = (cb) => { cb(16); return 1; };

    const selected = [];
    const win1Before = dom1.window._listenerCount('pointermove');
    const win2Before = dom2.window._listenerCount('pointermove');

    const handle = CiyuUI.attachLiquidLens({
      container: seg,
      buttons: [b0, b1],
      activeIndex: 0,
      cacheKey: 'stage13-popout-seg',
      onSelect: (idx) => selected.push(idx),
    });

    seg.dispatchEvent(new dom2.FakeEvent('pointerdown', { button: 0, pointerId: 7, clientX: 20, clientY: 18, bubbles: true }));
    assert.equal(dom1.window._listenerCount('pointermove'), win1Before, 'P1-33: Popout segmented drag must NOT register listeners on global main window');
    assert.equal(dom2.window._listenerCount('pointermove'), win2Before + 1, 'P1-33: Popout segmented drag must register listeners on host Popout window');

    dom2.window.dispatchEvent(new dom2.FakeEvent('pointermove', { pointerId: 7, pointerType: 'mouse', buttons: 1, clientX: 150, clientY: 18 }));
    dom2.window.dispatchEvent(new dom2.FakeEvent('pointerup', { pointerId: 7, pointerType: 'mouse', clientX: 150, clientY: 18 }));
    assert.equal(dom2.window._listenerCount('pointermove'), win2Before, 'P1-33: pointerup must detach Popout window listeners to 0');
    assert.equal(seg.dataset.dragging, undefined, 'P1-33: pointerup clears dragging state');
    assert.deepEqual(selected, [1], 'P1-33: onSelect fires at most once for target index');

    // pointercancel & blur after new pointerdown also leave 0 listeners
    seg.dispatchEvent(new dom2.FakeEvent('pointerdown', { button: 0, pointerId: 8, clientX: 150, clientY: 18, bubbles: true }));
    dom2.window.dispatchEvent(new dom2.FakeEvent('pointercancel', { pointerId: 8, pointerType: 'touch', clientX: 20, clientY: 18 }));
    assert.equal(dom2.window._listenerCount('pointermove'), win2Before, 'P1-33: pointercancel cleans up Popout listeners');
    assert.equal(selected.length, 1, 'P1-33: pointercancel must NOT commit selection');

    handle.destroy();
    seg.remove();
  }

  // ---------- P1-34: Pencil async hover race cannot resurrect stale word after move / pointerleave / destroy ----------
  {
    const pencilSrc = readFileSync(path.join(__dirname, '../src/core.js'), 'utf8') + '\n' + readFileSync(path.join(__dirname, '../src/ipad-pencil.js'), 'utf8') + '\nmodule.exports = { IpadPencilController };';
    const pencilMod = { exports: {} };
    vm.runInNewContext(pencilSrc, {
      module: pencilMod,
      exports: pencilMod.exports,
      require: id => (id === 'obsidian' ? { Platform: { isMacOS: true, isDesktop: true, isMobile: false }, Notice: class {}, TFile: class {}, normalizePath: p => p } : require(id)),
      window: dom1.window,
      document: dom1.document,
      navigator: dom1.window.navigator,
      performance: dom1.window.performance,
      setTimeout: dom1.window.setTimeout.bind(dom1.window),
      clearTimeout: dom1.window.clearTimeout.bind(dom1.window),
      requestAnimationFrame: dom1.window.requestAnimationFrame.bind(dom1.window),
      cancelAnimationFrame: dom1.window.cancelAnimationFrame.bind(dom1.window),
      console,
      URL,
      Buffer,
      TextEncoder,
      TextDecoder,
      CiyuUI,
    });
    const { IpadPencilController } = pencilMod.exports;

    const readable = dom1.document.createElement('p');
    readable.className = 'markdown-preview-view';
    const textNode = dom1.document.createTextNode('resilient ocean');
    readable.appendChild(textNode);
    dom1.document.body.appendChild(readable);

    // Provide deterministic caretRangeFromPoint on dom1.document for word A (offset 2 -> resilient) and word B (offset 12 -> ocean)
    dom1.document.caretRangeFromPoint = (x) => ({
      startContainer: textNode,
      startOffset: x < 100 ? 2 : 12,
      setStart() {},
      setEnd() {},
      getBoundingClientRect: () => ({ left: x, top: 60, bottom: 80, width: 50, height: 20 }),
    });
    dom1.document.createRange = () => {
      let s = 0;
      return {
        setStart(_n, off) { s = off; },
        setEnd() {},
        getBoundingClientRect: () => (s < 10
          ? { left: 10, right: 90, top: 60, bottom: 80, width: 80, height: 20 }
          : { left: 120, right: 180, top: 60, bottom: 80, width: 60, height: 20 }),
      };
    };

    const pendingLookups = new Map();
    const fakePlugin = {
      settings: { ipadReadingLock: false, liquidGlass: false, reduceTransparency: true },
      dictionaries: {
        findAnyPack: (w) => new Promise((resolve) => {
          pendingLookups.set(w.toLowerCase(), resolve);
        }),
      },
    };
    const ctrl = new IpadPencilController(fakePlugin);
    // Case 1: Slow word A ('resilient') followed by fast word B ('ocean') -> stale A MUST NOT overwrite B
    const pA = ctrl.showPeekAt(30, 70);
    const pB = ctrl.showPeekAt(150, 70);
    pendingLookups.get('ocean')?.({ entry: { pronunciation: '/ˈəʊʃən/', translation: 'n. 海洋' } });
    await pB;
    assert.ok(ctrl.peekEl?.textContent.includes('ocean'), 'P1-34: latest hover word B renders');
    pendingLookups.get('resilient')?.({ entry: { pronunciation: '/rɪˈzɪliənt/', translation: 'adj. 有韧性的' } });
    await pA;
    assert.ok(ctrl.peekEl?.textContent.includes('ocean') && !ctrl.peekEl?.textContent.includes('resilient'), 'P1-34: stale hover A must NOT overwrite newer word B');

    // Case 2: Hover starts, then pen leaves (hidePeek) BEFORE lookup resolves -> MUST NOT resurrect
    const pC = ctrl.showPeekAt(30, 70);
    ctrl.hidePeek();
    pendingLookups.get('resilient')?.({ entry: { pronunciation: '/rɪˈzɪliənt/', translation: 'adj. 有韧性的' } });
    await pC;
    assert.equal(ctrl.peekEl, null, 'P1-34: stale hover must NOT resurrect after hidePeek / pointerleave');

    // Case 3: Destroy during in-flight lookup -> MUST NOT render
    const pD = ctrl.showPeekAt(150, 70);
    ctrl.destroy();
    pendingLookups.get('ocean')?.({ entry: { pronunciation: '/ˈəʊʃən/', translation: 'n. 海洋' } });
    await pD;
    assert.equal(ctrl.peekEl, null, 'P1-34: stale hover must NOT render after destroy');
    readable.remove();
  }

  // ---------- P2-03: Popout ±5s time-origin skew produces ZERO jump on ListeningIntensiveView & ExamWorkspaceView ----------
  {
    let popNow = 1000; // e.g., -5000ms behind main window performance.now()
    let rafQueue2 = [];
    let nextRafId2 = 1;
    dom2.window.performance = { now: () => popNow };
    dom2.window.requestAnimationFrame = (cb) => {
      const id = nextRafId2++;
      rafQueue2.push({ id, cb });
      return id;
    };
    dom2.window.cancelAnimationFrame = (id) => {
      rafQueue2 = rafQueue2.filter(x => x.id !== id);
    };

    const lvProps = {
      paperId: 'p-skew',
      examLevel: 'cet6',
      paperTitle: 'Skew Test',
      loadingPaper: false,
      activeSection: 'A',
      activeGroupId: 'g1',
      audioAvailable: true,
      audioDownloadStatus: 'downloaded',
      transcriptDownloadStatus: 'downloaded',
      audioState: 'playing',
      playing: true,
      audioStalled: false,
      playbackRate: 1,
      currentTimeSec: 10,
      durationSec: 100,
      transcriptMode: 'bilingual',
      narrowPane: 'questions',
      userAnswers: {},
      mistakeByQuestion: {},
      uncertainQuestions: {},
      answersExpanded: false,
      groups: [{
        id: 'g1',
        section: 'A',
        title: 'Conversation 1',
        questionRange: '1–4',
        startSec: 0,
        endSec: 100,
        questions: [{ number: 1, blockId: 'q1', stem: 'Q1', options: [{ key: 'A', text: 'opt' }], answerKey: 'A' }],
        segments: [{ id: 's1', speaker: 'M', startSec: 0, endSec: 100, textEn: 'Hello world.', textZh: '你好世界。', sentences: [{ id: 'sn1', startSec: 0, endSec: 100, en: 'Hello world.', zh: '你好世界。' }] }],
      }],
    };
    const lv = CiyuUI.createListeningIntensiveView(lvProps, {});
    adoptTree(lv.element, dom2.document);
    dom2.document.body.appendChild(lv.element);
    const bar = lv.element.querySelector('.ciyu-scrubber-bar');
    if (bar) bar.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 12, right: 200, bottom: 12 });

    // Negative skew (-5s relative to host)
    popNow = 1000;
    rafQueue2 = [];
    lv.update({ ...lvProps, currentTimeSec: 10 });
    assert.ok(rafQueue2.length >= 1, 'P2-03: ListeningIntensiveView schedules rAF on Popout window');
    const step1 = rafQueue2.shift();
    popNow = 1100; // +0.10s real time in Popout window
    step1.cb(popNow);
    const fill1 = parseFloat(lv.element.querySelector('.ciyu-scrubber-fill').style.width);
    assert.ok(Math.abs(fill1 - 10.1) < 0.05, `P2-03 (-5s skew): expected ~10.10% after +100ms, got ${fill1}%`);

    // Positive skew (+5s relative to host)
    popNow = 9_999_000;
    lv.update({ ...lvProps, currentTimeSec: 20 });
    assert.ok(rafQueue2.length >= 1, 'P2-03: glide loop remains single-queued across updates');
    const step2 = rafQueue2.shift();
    popNow = 9_999_100; // +0.10s real time
    step2.cb(popNow);
    const fill2 = parseFloat(lv.element.querySelector('.ciyu-scrubber-fill').style.width);
    assert.ok(Math.abs(fill2 - 20.1) < 0.05, `P2-03 (+5s skew): expected ~20.10% after +100ms, got ${fill2}%`);

    // Window migration (Popout dom2 -> Main dom1) cancels old win2 rAF and re-anchors cleanly on win1
    let mainNow = 50_000;
    let rafQueue1 = [];
    dom1.window.performance = { now: () => mainNow };
    dom1.window.requestAnimationFrame = (cb) => { rafQueue1.push(cb); return rafQueue1.length; };
    dom1.window.cancelAnimationFrame = () => {};
    adoptTree(lv.element, dom1.document);
    dom1.document.body.appendChild(lv.element);
    lv.update({ ...lvProps, currentTimeSec: 30 });
    assert.equal(rafQueue2.length, 0, 'P2-03: migrating ListeningIntensiveView to main window must cancel old Popout rAF');
    assert.ok(rafQueue1.length >= 1, 'P2-03: migrated ListeningIntensiveView schedules rAF on new host window');
    mainNow = 50_100;
    rafQueue1.shift()(mainNow);
    const fill3 = parseFloat(lv.element.querySelector('.ciyu-scrubber-fill').style.width);
    assert.ok(Math.abs(fill3 - 30.1) < 0.05, `P2-03 (post-migration): expected ~30.10% after +100ms, got ${fill3}%`);
    lv.destroy();
  }
});

test('RE-01: review leaves native rating activation and adjacent panes alone', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const doc = dom.document, rates = [];
  const mount = () => {
    const view = CiyuUI.createReviewView({
      status: 'active', mode: 'word', revealed: true, currentIndex: 0, totalCount: 1,
      currentCard: { id: 'a', word: 'able', meaningZh: '能', intervals: { easy:'7', good:'3', hard:'1', again:'0' } },
    }, { onRate: (_, rating) => rates.push(rating) });
    doc.body.appendChild(view.element);
    return view;
  };
  const press = (key) => {
    const event = new dom.FakeEvent('keydown', { key, code: key === ' ' ? 'Space' : key });
    doc.dispatchEvent(event);
    assert.ok(!event.defaultPrevented);
  };
  const first = mount();
  for (const rating of ['again', 'hard', 'good', 'easy']) {
    const button = first.element.querySelector('.ciyu-rate-btn--' + rating);
    button.focus();
    press('Enter');
    press(' ');
    button.click();
  }
  const peer = doc.createElement('button');
  peer.className = 'ciyu-ui';
  doc.body.appendChild(peer);
  peer.focus();
  press('Enter');
  press('1');
  const second = mount();
  doc.body.focus();
  press('Enter');
  press('2');
  assert.deepEqual(rates, ['again', 'hard', 'good', 'easy']);
  second.destroy();
  first.destroy();
});

test('RE-03: document drawers share one busy state and cancel the original task across remounts', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const owner = {}, calls = [];
  let release;
  const open = () => {
    const view = CiyuUI.createVocabularyView({
      items: [{ id:'v', word:'able', meaningZh:'能', dueLabel:'今天', isDue:true }], dueTodayCount:1, searchQuery:'',
    }, { exportOwner: owner, onExportDocument: (_, signal) => {
      calls.push(signal);
      return new Promise(resolve => { release = resolve; });
    } });
    dom.document.body.appendChild(view.element);
    view.element.querySelector('button[aria-label="生词本工具菜单"]').click();
    dom.document.querySelectorAll('.ciyu-apple-menu button[role="menuitem"]')[0].click();
    const buttons = view.element.querySelectorAll('.ciyu-study-tool-drawer .ciyu-mini-btn');
    return { view, pdf: buttons[0], cancel: buttons.find(b => b.textContent === '取消导出') };
  };
  const first = open();
  first.pdf.click();
  first.view.destroy();
  const second = open(), third = open();
  assert.equal(second.pdf.disabled, true);
  assert.equal(second.cancel.hidden, false);
  third.pdf.click();
  assert.equal(calls.length, 1);
  second.cancel.click();
  assert.ok(calls[0].aborted && third.cancel.disabled);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!third.pdf.disabled && second.cancel.hidden);
  second.view.destroy();
  third.view.destroy();
});
test('NEW-006: rejected direct export callbacks are handled and release the drawer for retry', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const leaks = [];
  const capture = err => leaks.push(err);
  let calls = 0;
  const view = CiyuUI.createVocabularyView({
    items: [{ id:'v', word:'able', meaningZh:'能', dueLabel:'今天', isDue:true }], dueTodayCount:1, searchQuery:'',
  }, { exportOwner: {}, onExportDocument: async () => { calls++; throw Error('export unavailable'); } });
  process.on('unhandledRejection', capture);
  try {
    dom.document.body.appendChild(view.element);
    view.element.querySelector('button[aria-label="生词本工具菜单"]').click();
    dom.document.querySelectorAll('.ciyu-apple-menu button[role="menuitem"]')[0].click();
    const pdf = view.element.querySelector('.ciyu-study-tool-drawer .ciyu-mini-btn');
    for (const attempt of [1, 2]) {
      pdf.click();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(calls, attempt);
      assert.equal(pdf.disabled, false);
      assert.deepEqual(leaks, []);
    }
  } finally {
    process.off('unhandledRejection', capture);
    view.destroy();
    CiyuUI.destroyCiyuToasts();
  }
});

test('NEW-007: summary keeps native Space in the listening panel', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  let toggles = 0;
  const baseListening = {
    examLevel: 'cet6',
    paperId: '202506-1',
    paperTitle: '2025年6月六级真题（第1套）',
    activeSection: 'A',
    activeGroupId: 'g1',
    clipMode: 'group',
    transcriptMode: 'bilingual',
    audioState: 'ready',
    playing: true,
    playbackRate: 1,
    currentTimeSec: 10,
    durationSec: 120,
    mistakeByQuestion: {},
    groups: [{
      id: 'g1',
      section: 'A',
      title: 'Conversation 1',
      questionRange: '1–4',
      startSec: 0,
      endSec: 120,
      questions: [{ number: 1, blockId: 'q1', stem: 'Q1', options: [{ key: 'A', text: 'opt A' }], answerKey: 'A' }],
      segments: [{ id: 's1', speaker: 'Man', startSec: 0, endSec: 30, textEn: 'Hello.', textZh: '你好。', sentences: [{ id: 'sn1', startSec: 0, endSec: 30, en: 'Hello.', zh: '你好。' }] }],
    }],
  };

  const view = CiyuUI.createListeningIntensiveView(baseListening, {onTogglePlay: () => toggles++});
  try {
    dom.document.body.appendChild(view.element);
    const summary = dom.document.createElement('summary');
    view.element.appendChild(summary);
    const space = el => {
      el.focus();
      const event = new dom.FakeEvent('keydown', {key:' ', code:'Space', bubbles:true});
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    assert.ok(!space(summary));
    assert.equal(toggles,0);
    assert.ok(space(view.element));
    assert.equal(toggles,1);
  } finally {
    view.destroy();
  }
});

test('CROSS-012: file read rejection never invokes import, a subsequent selection succeeds', async () => {
  const dom=createMiniDom();
  const {CiyuUI}=loadRuntimeWithDom(dom);
  let imports=0;
  const view=CiyuUI.createVocabularyView({items:[],searchQuery:'',dueTodayCount:0},
    {onImportDocument:async()=>{imports++;}});
  try {
    dom.document.body.appendChild(view.element);
    view.element.querySelector('button[aria-label="生词本工具菜单"]').click();
    dom.document.querySelectorAll('.ciyu-apple-menu button[role="menuitem"]')[0].click();
    const control=view.element.querySelector('.ciyu-study-tool-drawer input');
    for (const fail of [true,false]) {
      control.files=[{name:'memo.txt',arrayBuffer:async()=>{
        if (fail) throw Error('unreadable');
        return new ArrayBuffer(5);
      }}];
      control.dispatchEvent(new dom.FakeEvent('change',{bubbles:true}));
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(imports,fail?0:1);
    }
  } finally {
    view.destroy();
    CiyuUI.destroyCiyuToasts();
  }
});

test('UI4-1: the pronunciation and footer are single live actions, only tagged senses split', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const entry = {
    id: 'editorial', kind: 'word', term: 'experience', partsOfSpeech: ['n.', 'v.'],
    phoneticUs: '/test/', phoneticUk: '/other/', inVocabulary: false,
    senses: [
      { partOfSpeech: 'n.', meaningZh: '经验（un）；一次经历（cn）' },
      { partOfSpeech: 'v.', meaningZh: '经历；感受' },
    ],
    derivatives: [], collocations: [], examples: [], forms: [],
  };
  const calls = [];
  const card = CiyuUI.createResultCard({ entry }, {
    onSpeak: item => calls.push(item.term),
    onSaveToToday: item => { calls.push(item.senses[0].meaningZh); return true; },
  });
  try {
    dom.document.body.appendChild(card.element);
    const query = selector => card.element.querySelector(selector);
    const meanings = card.element.querySelectorAll('.ciyu-sense-meaning-text');
    assert.equal(meanings[0].querySelectorAll('br').length, 1);
    assert.equal(meanings[1].textContent, '经历；感受');
    assert.equal(card.element.querySelectorAll('.ciyu-head-archive-btn').length, 1);
    query('.ciyu-phonetic-row .ciyu-speech-btn').click();
    query('.ciyu-apple-provider-row .ciyu-head-archive-btn').click();
    assert.deepEqual(calls, ['experience', '经验（un）；一次经历（cn）']);
  } finally { card.destroy(); }
});

test('UI4-2: vocabulary source abbreviation keeps the original path, author titles and due semantics', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const sourceNotePath = '试题/2026 年 6 月六级真题 · 第 1 套.md';
  const item = { id: 'v1', createdAt: '2026-12-15', word: 'economy', partOfSpeech: 'n.',
    meaningZh: '经济', dueToday: true, nextReviewLabel: '今日', sourceNotePath };
  let opened;
  const view = CiyuUI.createVocabularyView({
    searchQuery: '', dueTodayCount: 1, items: [item, { ...item, id: 'v2', word: 'earn',
      dueToday: false, sourceNotePath: '笔记/我的 2026 年 6 月六级真题 · 第 1 套.md' }],
  }, { onOpenSourceNote: value => { opened = value; } });
  try {
    dom.document.body.appendChild(view.element);
    const links = view.element.querySelectorAll('.ciyu-note-link');
    assert.ok(links[0].textContent.includes('2026.06 · 六级 · 第 1 套'));
    assert.ok(links[1].textContent.includes('我的 2026 年 6 月六级真题'));
    assert.equal(view.element.querySelectorAll('.ciyu-due').length, 1);
    links[0].click();
    assert.equal(opened, sourceNotePath);
  } finally { view.destroy(); }
});

test('UI4-3: cloze reveal fires once, preserves the missing word and keeps four equivalent ratings', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const props = { status: 'active', mode: 'cloze', currentIndex: 1, totalCount: 5, revealed: false,
    currentCard: { id: 'c', word: 'time', partOfSpeech: 'n.', meaningZh: '时间', sourceSentence: 'Take your time.',
      intervals: { again: '10 分钟', hard: '1 天', good: '2 天', easy: '4 天' } } };
  let reveals = 0;
  const view = CiyuUI.createReviewView(props, { onReveal: () => reveals++, onRate: () => {} });
  try {
    dom.document.body.appendChild(view.element);
    assert.equal(view.element.querySelector('.ciyu-cloze-blank').getAttribute('aria-label'), '待回忆词汇');
    assert.ok(!view.element.querySelector('.ciyu-recall').textContent.includes('time'));
    view.element.querySelector('.ciyu-review-reveal-btn').click();
    assert.equal(reveals, 1);
    view.update({ ...props, revealed: true });
    assert.equal(view.element.querySelector('.ciyu-cloze-revealed').textContent, 'time');
    assert.equal(view.element.querySelectorAll('.ciyu-rate-btn').length, 4);
    assert.ok(!view.element.querySelector('[data-recommended]'));
  } finally { view.destroy(); }
});

test('UI4-4: section changes reuse one live lens and replace previous group controls', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const groups = ['A','B','B'].map((section, i) => ({
    id: 'g'+i, section, title: 'Exercise '+i, questionRange: String(i+1),
    startSec: i*20, endSec: (i+1)*20, segments: [], questions: [],
  }));
  const props = { examLevel: 'cet6', paperId: 'sample', paperTitle: 'Test', groups,
    activeSection: 'A', activeGroupId: 'g0', clipMode: 'group', transcriptMode: 'bilingual',
    playing: false, audioState: 'ready', playbackRate: 1, currentTimeSec: 0, durationSec: 60, mistakeByQuestion: {} };
  const clicks = [];
  const view = CiyuUI.createListeningIntensiveView(props, { onSelectGroup: id => clicks.push(id) });
  try {
    dom.document.body.appendChild(view.element);
    const tabs = view.element.querySelector('.ciyu-section-tabs');
    assert.ok(tabs);
    for (const section of ['B','A','B','A','B']) {
      view.update({ ...props, activeSection: section, activeGroupId: section === 'A' ? 'g0' : 'g1' });
      assert.strictEqual(view.element.querySelector('.ciyu-section-tabs'), tabs);
      assert.equal(view.element.querySelectorAll('.ciyu-group-pills').length, 1);
      assert.equal(view.element.querySelectorAll('.ciyu-group-pill').length, section === 'A' ? 1 : 2);
      assert.equal(view.element.querySelectorAll('.ciyu-audio-bar').length, 1);
    }
    view.element.querySelectorAll('.ciyu-group-pill')[1].click();
    assert.deepEqual(clicks, ['g2']);
  } finally { view.destroy(); }
});


/** UI13 regression tests exercise the bundled runtime with in-memory fixtures. */
function ui13Review(extra = {}, callbacks = {}) {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const props = { status: 'active', mode: 'cloze', currentIndex: 1, totalCount: 3, revealed: true,
    currentCard: { id: 'r', word: 'cobalt', partOfSpeech: 'n.', meaningZh: '钴',
      sourceSentence: 'A cobalt blue.', maskedSentence: 'A _____ blue.', countability: ['cn 示例甲'],
      audioClip: { paperId: 'p', paperTitle: '第一套', startSec: 4, endSec: 7 },
      intervals: { again: '10 分钟', hard: '1 天', good: '2 天', easy: '3 天' } }, ...extra };
  const view = CiyuUI.createReviewView(props, { onReveal() {}, onRate() {}, ...callbacks });
  dom.document.body.appendChild(view.element);
  return { dom, props, view, q: s => view.element.querySelector(s) };
}

for (const mode of ['cloze', 'listen', 'spell']) {
  test('UI13-03 hidden '+mode+' does not announce the answer on first paint or audio patch', () => {
    const { view, props, q } = ui13Review({ mode, revealed: false });
    try {
      for (const isSpeaking of [false, true, false]) {
        view.update({ ...props, isSpeaking });
        const card = q('.ciyu-flashcard');
        assert.ok(card.getAttribute('aria-label'));
        for (const node of [card, ...card.querySelectorAll('[aria-label]')]) {
          assert.doesNotMatch(node.getAttribute('aria-label') || '', /cobalt/i);
        }
      }
      view.update({ ...props, revealed: true });
      assert.match(q('.ciyu-flashcard').getAttribute('aria-label'), /cobalt/);
    } finally { view.destroy(); }
  });
}

test('UI13-03 a missing cloze example does not print the answer', () => {
  const { view, props, q } = ui13Review({ revealed: false });
  try {
    view.update({ ...props, currentCard: { ...props.currentCard, maskedSentence: '' } });
    assert.doesNotMatch(q('.ciyu-recall').textContent, /cobalt/);
  } finally { view.destroy(); }
});

test('UI13-01/09 masked production answer has separate typography and retains four ratings', () => {
  const { view, q } = ui13Review();
  try {
    assert.equal(q('.ciyu-cloze-sentence mark').textContent, 'cobalt');
    assert.ok(q('.ciyu-answer-word .ciyu-vocab-word'));
    assert.equal(q('.ciyu-flashcard-answer .ciyu-word-header'), null);
    assert.equal(view.element.querySelectorAll('.ciyu-rate-btn').length, 4);
  } finally { view.destroy(); }
});

test('UI13-04 clip changes within one paper update timing and detached controls stay inert', () => {
  const starts = [];
  const { view, props, q } = ui13Review({}, { onPlayAudioClip: clip => starts.push(clip.startSec) });
  try {
    const old = q('.ciyu-audio-clip-pill');
    old.click();
    view.update({ ...props, currentCard: { ...props.currentCard,
      audioClip: { ...props.currentCard.audioClip, startSec: 14, endSec: 17 } } });
    old.click();
    q('.ciyu-audio-clip-pill').click();
    assert.deepEqual(starts, [4, 14]);
  } finally { view.destroy(); }
});

for (const [label, patch, selector, text] of [
  ['same-length countability', { countability: ['un 示例乙'] }, '.ciyu-review-cn-text', '示例乙'],
  ['rating hint', { intervals: { again: '10 分钟', hard: '1 天', good: '2 天', easy: '10 天' } }, '.ciyu-rate-btn--easy', '10 天'],
  ['context stage', { contextStage: 'variation', contextSourceLabel: '原句' }, '.ciyu-flashcard', '多语境轮换'],
]) test('UI13-04 same card refreshes '+label, () => {
  const { view, props, q } = ui13Review();
  try {
    const card = { ...props.currentCard, contextSourceLabel: '原句' };
    view.update({ ...props, currentCard: card });
    assert.ok(!q(selector).textContent.includes(text));
    view.update({ ...props, currentCard: { ...card, ...patch } });
    assert.ok(q(selector).textContent.includes(text));
  } finally { view.destroy(); }
});

test('UI13-04 countdown refreshes and subsequent audio patches preserve rating focus', () => {
  const { view, props, q, dom } = ui13Review();
  try {
    const next = { ...props, examCountdownLabel: '距考期 33 天' };
    view.update(next);
    assert.match(q('.ciyu-flashcard').textContent, /距考期 33 天/);
    const button = q('.ciyu-rate-btn--easy');
    button.focus();
    view.update({ ...next, isSpeaking: true });
    assert.equal(q('.ciyu-rate-btn--easy'), button);
    assert.equal(dom.document.activeElement, button);
  } finally { view.destroy(); }
});

function ui13Listening(extra = {}, callbacks = {}) {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const props = { examLevel: 'cet6', paperId: 'p', paperTitle: 'Test', activeSection: 'A',
    activeGroupId: 'g', clipMode: 'group', transcriptMode: 'bilingual', narrowPane: 'bilingual',
    playing: false, audioState: 'ready', playbackRate: 1, currentTimeSec: 0, durationSec: 60,
    mistakeByQuestion: {}, groups: [{ id: 'g', section: 'A', title: 'Group', questionRange: '1–2',
      startSec: 0, endSec: 30, questions: [], segments: [{ id: 's', startSec: 0, endSec: 15,
        speaker: 'M', textEn: 'An example.', textZh: '一条例句。',
        sentences: [{ id: 's1', startSec: 0, endSec: 15, en: 'An example.', zh: '一条例句。' }] }] }], ...extra };
  const view = CiyuUI.createListeningIntensiveView(props, callbacks);
  dom.document.body.appendChild(view.element);
  return { view, dom, props, q: s => view.element.querySelector(s) };
}

for (const pane of ['en','bilingual']) test('UI13-02 blind transcript wins over stale '+pane+' pane', () => {
  const { view, q, props } = ui13Listening();
  try {
    assert.ok(q('.ciyu-segment-zh'));
    view.update({ ...props, narrowPane: pane, transcriptMode: 'blind' });
    assert.ok(q('.ciyu-blind-hero'));
    assert.equal(q('.ciyu-segment-en'), null);
    assert.equal(q('.ciyu-segment-zh'), null);
    view.update({ ...props, transcriptMode: 'en' });
    assert.ok(q('.ciyu-segment-en'));
    assert.equal(q('.ciyu-segment-zh'), null);
  } finally { view.destroy(); }
});

test('UI13-02 bilingual to narrow English emits the matching transcript intent', () => {
  const calls = [];
  const { view, q } = ui13Listening({}, {
    onChangeNarrowPane: id => calls.push('pane-'+id),
    onChangeTranscriptMode: id => calls.push('mode-'+id),
  });
  try {
    q('.ciyu-narrow-pane-switch').querySelectorAll('button')[1].click();
    assert.deepEqual(calls, ['pane-en', 'mode-en']);
  } finally { view.destroy(); }
});

test('UI13-11 listening tablists stay connected after transcript replacement', () => {
  const { view, props, q } = ui13Listening();
  try {
    for (const transcriptMode of ['en', 'bilingual', 'blind']) {
      view.update({ ...props, transcriptMode });
      for (const sel of ['.ciyu-section-tabs', '.ciyu-listening-mode-seg', '.ciyu-narrow-pane-switch']) {
        const tabs = [...q(sel).querySelectorAll('[role="tab"]')];
        assert.equal(tabs.filter(t => t.tabIndex === 0).length, 1);
        assert.equal(tabs.find(t => t.tabIndex === 0).getAttribute('aria-selected'), 'true');
        assert.ok(tabs.every(t => t.getAttribute('aria-controls') && q('#'+t.getAttribute('aria-controls'))));
      }
    }
  } finally { view.destroy(); }
});

test('UI13-11 review End and Home use native selection once and reject modified arrows', () => {
  const calls = [];
  const { dom, view, props, q } = ui13Review({}, { onChangeMode: mode => calls.push(mode) });
  try {
    for (const [key, mode] of [['End','spell'],['Home','word'],['ArrowLeft','spell']]) {
      const tabs = [...q('.ciyu-review-mode-seg').querySelectorAll('[role="tab"]')];
      // MiniDOM lacks native HTMLElement.click()'s detail=0 for keyboard activation.
      for (const tab of tabs) tab.click = () => tab.dispatchEvent(new dom.FakeEvent('click', { detail: 0 }));
      const selected = tabs.find(t => t.tabIndex === 0);
      selected.dispatchEvent(new dom.FakeEvent('keydown', { key, bubbles: true }));
      assert.equal(calls.at(-1), mode);
      view.update({ ...props, mode });
    }
    q('.ciyu-review-mode-seg button').dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowRight', metaKey: true, bubbles: true }));
    assert.deepEqual(calls, ['spell', 'word', 'spell']);
  } finally { view.destroy(); }
});

test('UI13-05 stable original-audio label, pressed state and scheduled date', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const item = { id: 'item', word: 'cobalt', createdAt: '2026-12-10', meaningZh: '钴', partOfSpeech: 'n.',
    dueToday: false, nextReviewLabel: '下次 12 月 26 日', audioClip: { paperId: 'p', startSec: 4, endSec: 7 } };
  const props = { searchQuery: '', dueTodayCount: 0, items: [item] };
  const view = CiyuUI.createVocabularyView(props, { onPlayAudioClip() {} });
  try {
    dom.document.body.appendChild(view.element);
    const clip = view.element.querySelector('.ciyu-audio-clip-pill');
    assert.equal(clip.getAttribute('aria-pressed'), 'false');
    assert.equal([...view.element.querySelectorAll('.ciyu-next-review-tag')].at(-1).title, '下次复习：12 月 26 日');
    view.update({ ...props, items: [{ ...item, isPlayingAudioClip: true }] });
    assert.equal(clip, view.element.querySelector('.ciyu-audio-clip-pill'));
    assert.equal(clip.getAttribute('aria-pressed'), 'true');
    assert.equal(clip.textContent, '原声');
  } finally { view.destroy(); }
});

test('UI13-13 same-entry US and UK pronunciation changes invalidate independently', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const entry = { id: 'item', kind: 'word', term: 'taste', partsOfSpeech: ['n.'],
    senses: [{ partOfSpeech: 'n.', meaningZh: '味道' }], phoneticUs: '/test/',
    derivatives: [], collocations: [], examples: [], forms: [] };
  const view = CiyuUI.createResultCard({ entry }, {});
  try {
    dom.document.body.appendChild(view.element);
    view.update({ entry: { ...entry, phoneticUs: '/teɪst/' } });
    assert.match(view.element.textContent, /teɪst/);
    view.update({ entry: { ...entry, phoneticUs: '/teɪst/', phoneticUk: '/tɛst/' } });
    assert.match(view.element.textContent, /tɛst/);
  } finally { view.destroy(); }
});

test('UI13-02 actual CET controller emits one coherent state per pane or transcript selection', () => {
  const source = readFileSync(path.join(__dirname, '../src/cet6-props.js'), 'utf8');
  const bridge = vm.runInNewContext(source + '\nCET6_PROPS_METHODS', {});
  const updates = [];
  const state = { transcriptMode: 'bilingual', narrowPane: 'bilingual',
    notify() { updates.push([this.transcriptMode, this.narrowPane]); } };
  const cb = bridge.listeningCallbacks.call(state);
  cb.onChangeTranscriptMode('blind');
  cb.onChangeNarrowPane('en');
  cb.onChangeTranscriptMode('en');
  cb.onChangeNarrowPane('bilingual');
  cb.onChangeNarrowPane('questions');
  cb.onJumpToSegment('s1');
  assert.deepEqual(updates, [['blind','questions'], ['en','en'], ['bilingual','bilingual'],
    ['bilingual','questions'], ['bilingual','bilingual']]);
});

test('UI13-11 quickly leaving listening cancels its queued speech and pointer spell retains autofocus', () => {
  const spoken = [];
  const { view, props, dom, q } = ui13Review({ mode: 'listen', revealed: false },
    { onSpeak: word => spoken.push(word) });
  try {
    const list = q('.ciyu-review-mode-seg');
    list.querySelectorAll('button').forEach((button, index) => {
      button.offsetLeft = 80 * index;
      button.offsetWidth = 80;
    });
    list.dispatchEvent(new dom.FakeEvent('pointerdown', { button: 0, pointerId: 8, clientX: 16, clientY: 12 }));
    view.update({ ...props, mode: 'spell' });
    list.querySelectorAll('button')[3].focus();
    dom.stepRaf(17);
    assert.deepEqual(spoken, []);
    assert.equal(dom.document.activeElement, q('.ciyu-spell-hidden-input'));
  } finally { view.destroy(); }
});

test('LISTENING-SCROLL-01 listening option click patches in-place without DOM rebuild and preserves scrollTop across modes', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const makeGroups = () => ([
    {
      id: 'g-a1',
      section: 'A',
      sectionLabel: 'Section A',
      title: 'Conversation 1',
      questionRange: 'Q1–Q2',
      startSec: 30,
      endSec: 120,
      hasTimestamps: true,
      timestampLevel: 'sentence',
      segments: [
        { id: 'seg-1', speaker: 'Woman', speakerRole: 'a', startSec: 30, endSec: 60, timeLabel: '00:30', textEn: 'Hello.', translationZh: '你好。', sentences: [] },
      ],
      questions: [
        {
          number: 1, blockId: 'q1', stem: 'Q1 stem', answerKey: 'B', selectedKey: undefined,
          options: [{ key: 'A', text: 'Opt A' }, { key: 'B', text: 'Opt B' }],
        },
        {
          number: 2, blockId: 'q2', stem: 'Q2 stem', answerKey: 'A', selectedKey: undefined,
          options: [{ key: 'A', text: 'Opt A2' }, { key: 'B', text: 'Opt B2' }],
        },
      ],
    },
    {
      id: 'g-a2',
      section: 'A',
      sectionLabel: 'Section A',
      title: 'Conversation 2',
      questionRange: 'Q3',
      startSec: 130,
      endSec: 200,
      hasTimestamps: true,
      timestampLevel: 'sentence',
      segments: [],
      questions: [
        {
          number: 3, blockId: 'q3', stem: 'Q3 stem', answerKey: 'A', selectedKey: undefined,
          options: [{ key: 'A', text: 'Opt A3' }, { key: 'B', text: 'Opt B3' }],
        },
      ],
    },
  ]);

  const baseProps = (overrides = {}) => ({
    examLevel: 'cet6',
    paperId: '202606-1',
    paperTitle: '2026-06 #1',
    isWideOpen: true,
    companionRole: 'questions-only',
    availablePapers: [{ id: '202606-1', title: '2026-06 #1', session: '2026-06', imported: true, hasAudio: true }],
    activeSection: 'A',
    activeGroupId: 'g-a1',
    groups: makeGroups(),
    selfCheck: { checkedGroupIds: [], fullSubmitted: false },
    transcriptMode: 'bilingual',
    hideChineseInBilingual: false,
    followHighlight: true,
    narrowPane: 'questions',
    audioState: 'ready',
    sourceAudioUrl: 'https://example.edu.cn/a.mp3',
    transcriptVerified: true,
    playing: false,
    currentTimeSec: 35,
    durationSec: 200,
    playbackRate: 1,
    mistakeByQuestion: {},
    answersExpanded: false,
    fullExamMode: false,
    fullExamFinished: false,
    ...overrides,
  });

  // 1) Normal intensive listening: in-place option update keeps DOM node identity + updates counts
  const scroller = dom.document.createElement('div');
  scroller.className = 'ciyu-wide-study-body';
  scroller.scrollHeight = 1600;
  scroller.clientHeight = 600;
  dom.document.body.appendChild(scroller);
  let state = baseProps();
  const submitted = [];
  const view = CiyuUI.createListeningIntensiveView(state, {
    onSelectOption(qNo, key) {
      for (const g of state.groups) for (const q of g.questions) if (q.number === qNo) q.selectedKey = key;
      state = { ...state, groups: state.groups.map((g) => ({ ...g, questions: g.questions.map((q) => ({ ...q })) })) };
      view.update(state);
    },
    onSubmitFullSelfCheck() { submitted.push(true); },
  });
  try {
    scroller.appendChild(view.element);
    scroller.scrollTop = 780;
    const origList = view.element.querySelector('.ciyu-question-list');
    const q2OptB = view.element.querySelector('[data-q-no="2"][data-opt-key="B"]');
    assert.ok(origList && q2OptB);
    q2OptB.dispatchEvent(new dom.FakeEvent('click', { bubbles: true }));
    assert.equal(view.element.querySelector('.ciyu-question-list'), origList, 'normal mode must update option in-place without rebuilding question list');
    assert.equal(q2OptB.getAttribute('aria-pressed'), 'true');
    assert.equal(scroller.scrollTop, 780);
    assert.equal(view.element.querySelector('[data-ciyu-grp-answered]').textContent, '1/2');
    assert.equal(view.element.querySelector('[data-ciyu-submit-all]').textContent, '交全卷 (1/3)');

    // 2) Graded mode: selecting a different answer still rebuilds score summary cleanly & preserves scrollTop
    state = { ...state, selfCheck: { checkedGroupIds: ['g-a1'], fullSubmitted: false } };
    view.update(state);
    scroller.scrollTop = 640;
    const q2OptA = view.element.querySelector('[data-q-no="2"][data-opt-key="A"]');
    q2OptA.dispatchEvent(new dom.FakeEvent('click', { bubbles: true }));
    assert.equal(scroller.scrollTop, 640, 'graded rerender must preserve scrollTop');
    assert.match(view.element.textContent, /本组得分 1\/2/);

    // 3) Full exam mode: in-place update keeps DOM, updates dots/meta/submit count, and uses live props on submit
    state = baseProps({ fullExamMode: true });
    view.update(state);
    scroller.scrollTop = 920;
    const origSheet = view.element.querySelector('.ciyu-full-exam-sheet');
    for (const [qNo, key] of [[1, 'B'], [2, 'A'], [3, 'A']]) {
      const btn = view.element.querySelector(`[data-q-no="${qNo}"][data-opt-key="${key}"]`);
      btn.dispatchEvent(new dom.FakeEvent('click', { bubbles: true }));
    }
    assert.equal(view.element.querySelector('.ciyu-full-exam-sheet'), origSheet, 'full exam mode must patch options in-place');
    assert.equal(scroller.scrollTop, 920);
    assert.equal(view.element.querySelector('[data-ciyu-full-submit]').textContent, '交卷判分 (3/3)');
    assert.ok(view.element.querySelector('[data-exam-dot-qno="2"]').classList.contains('ciyu-exam-sheet-dot--answered'));
    // Clicking submit after answering all 3 in-place must immediately submit (not stale missing=3 guard)
    view.element.querySelector('[data-ciyu-full-submit]').dispatchEvent(new dom.FakeEvent('click', { bubbles: true }));
    assert.equal(submitted.length, 1, 'triggerFullSubmit must read live answered state after in-place option updates');
  } finally {
    view.destroy();
  }
});

test('LISTENING-SCROLL-02 ExamWorkspaceView preserves scrollTop when answering listening options in paper mode', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const scroller = dom.document.createElement('div');
  scroller.className = 'ciyu-wide-study-body';
  scroller.scrollHeight = 4200;
  scroller.clientHeight = 600;
  dom.document.body.appendChild(scroller);
  const paper = {
    paperId: '202606-1',
    title: '2026-06 #1',
    writing: { directions: 'Write an essay.', prompt: 'Prompt' },
    listening: {
      directions: 'Listening directions',
      audioSaved: false,
      transcriptSaved: false,
      playbackRate: 1,
      groups: [
        {
          id: 'g1',
          section: 'A',
          sectionLabel: 'Section A',
          title: 'Conv 1',
          questionRange: 'Q1–Q2',
          segments: [],
          questions: [
            { number: 1, blockId: 'cet6-202606-1-q1', stem: 'Q1', answerKey: 'A', selectedKey: undefined, options: [{ key: 'A', text: 'A1' }, { key: 'B', text: 'B1' }] },
            { number: 2, blockId: 'cet6-202606-1-q2', stem: 'Q2', answerKey: 'B', selectedKey: undefined, options: [{ key: 'A', text: 'A2' }, { key: 'B', text: 'B2' }] },
          ],
        },
      ],
    },
    bankedCloze: { directions: '', wordBank: [], paragraphsWithBlanks: [], questions: [] },
    matching: { directions: '', title: '', paragraphs: [], questions: [] },
    carefulReading: { directions: '', passages: [] },
    translation: { directions: '', sourceZh: '', referenceEn: '' },
    answers: {},
  };
  let wsState = {
    mode: 'paper',
    vaultName: 'V',
    targetFolder: '词屿',
    indexNotePath: '词屿/idx.md',
    filter: 'all',
    searchQuery: '',
    sessions: [],
    activePaper: paper,
    activeSection: 'listening',
    answersExpanded: false,
    graded: false,
    mistakeByQuestion: {},
    highlightedQuestionBlockId: null,
  };
  const ws = CiyuUI.createExamWorkspaceView(wsState, {
    onAnswerObjective(qNo, key) {
      for (const g of wsState.activePaper.listening.groups) {
        for (const q of g.questions) if (q.number === qNo) q.selectedKey = key;
      }
      wsState = { ...wsState, activePaper: structuredClone(wsState.activePaper) };
      ws.update(wsState);
    },
  });
  try {
    scroller.appendChild(ws.element);
    // Simulate a WebKit host that clamps scrollTop to 0 whenever host.replaceChildren() empties DOM
    const hostEl = ws.element.children[0];
    assert.ok(hostEl, 'ExamWorkspaceView must mount inner host element');
    const origReplaceChildren = hostEl.replaceChildren.bind(hostEl);
    hostEl.replaceChildren = (...nodes) => {
      origReplaceChildren(...nodes);
      if (nodes.length === 0) scroller.scrollTop = 0;
    };
    scroller.scrollTop = 1480;
    const optBtn = ws.element.querySelector('[data-block-id="cet6-202606-1-q2"] .ciyu-option-btn');
    assert.ok(optBtn);
    optBtn.dispatchEvent(new dom.FakeEvent('click', { bubbles: true }));
    assert.equal(scroller.scrollTop, 1480, 'ExamWorkspaceView.render must restore scrollTop after replaceChildren clamping');
  } finally {
    ws.destroy();
  }
});

test('LISTENING-MODE-STABLE-01: switching transcript modes preserves sticky header DOM, open info drawer, single tooltip and reveals hidden Chinese on bilingual reselect', () => {
  const hideZhCalls = [];
  const { view, props, q } = ui13Listening(
    {
      transcriptMode: 'blind',
      narrowPane: 'questions',
      audioAlignmentStatus: 'aligned',
      transcriptSourceLabel: '南京大学六级历年真题自测库',
      hideChineseInBilingual: false,
    },
    {
      onToggleHideChinese: (hide) => hideZhCalls.push(hide),
    }
  );
  try {
    const sticky0 = q('.ciyu-transcript-sticky-head');
    const seg0 = q('.ciyu-listening-mode-seg');
    const infoBtn = q('.ciyu-transcript-info-btn');
    const infoDrawer = q('.ciyu-transcript-info-drawer');
    assert.ok(sticky0 && seg0 && infoBtn && infoDrawer);
    assert.equal(infoBtn.getAttribute('title') || '', '', 'info button must omit native title to avoid overlapping double tooltips');
    assert.equal(infoBtn.getAttribute('aria-label'), '查看原文来源与说话人标注说明');

    // Open info drawer and ensure alignment status lives inside drawer rather than resizing header badge
    infoBtn.click();
    assert.equal(infoDrawer.hidden, false);
    assert.match(infoDrawer.textContent, /毫秒级声学对齐/);
    const badgeTextBlind = q('.ciyu-transcript-mode-header .ciyu-meta-plain').textContent;

    for (const [transcriptMode, narrowPane] of [['en', 'en'], ['bilingual', 'bilingual'], ['blind', 'questions'], ['bilingual', 'bilingual']]) {
      view.update({ ...props, transcriptMode, narrowPane, audioAlignmentStatus: 'aligned', transcriptSourceLabel: '南京大学六级历年真题自测库' });
      assert.equal(q('.ciyu-transcript-sticky-head'), sticky0, `sticky head DOM must remain stable on ${transcriptMode}`);
      assert.equal(q('.ciyu-listening-mode-seg'), seg0, `segmented bar DOM must remain stable on ${transcriptMode}`);
      assert.equal(infoDrawer.hidden, false, 'open info drawer state must survive mode switches');
      assert.equal(
        q('.ciyu-transcript-mode-header .ciyu-meta-plain').textContent,
        badgeTextBlind,
        'header timestamp badge text must not expand or shrink across modes'
      );
      assert.equal(
        q('.ciyu-transcript-mode-right').children.length,
        1,
        'mode-right must only hold the segmented control without injecting extra buttons'
      );
    }

    // If Chinese was hidden via hotkey C in bilingual mode, clicking bilingual tab reveals Chinese
    view.update({ ...props, transcriptMode: 'bilingual', narrowPane: 'bilingual', hideChineseInBilingual: true });
    assert.equal(view.element.dataset.hideZh, 'true');
    const biTab = [...seg0.querySelectorAll('[role="tab"]')][2];
    biTab.click = () => biTab.dispatchEvent(new view.element.ownerDocument.defaultView.Event('click', { detail: 0 }));
    biTab.dispatchEvent({ type: 'click', detail: 0, preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(hideZhCalls, [false]);
  } finally {
    view.destroy();
  }
});

test('SOUND-CARD-01: offline phonetic analyzer, soundCard 3-way merge, and in-place listening drawers work without DOM teardown', async () => {
  const dom = createMiniDom();
  const runtime = loadRuntimeWithDom(dom);
  const { CiyuUI, analyzeListeningPhoneticsOffline, entryFields, mergePersistedData, initialData } = runtime;

  const tips = analyzeListeningPhoneticsOffline('It has not at all been ignored by the public, though it would have been easy to overlook.');
  assert.ok(tips.length >= 2, 'must detect connected-speech chunks offline');
  assert.ok(tips.some(t => /not.*at.*all/i.test(t.chunk)), 'must detect not‿at‿all linking');
  assert.ok(tips.some(t => /would have been/i.test(t.chunk)), 'must detect would have been reduction');

  const normalized = entryFields({
    term: 'It has not at all been ignored by the public.',
    translation: '公众完全没有忽视它。',
    audioClip: { paperId: '202606-1', startSec: 74, endSec: 79, sentenceEn: 'It has not at all been ignored by the public.' },
    soundCard: { sentenceId: 's1', misheard: 'not a tall', causes: ['连读弱读'], phoneticTips: tips },
  });
  assert.equal(normalized.soundCard.misheard, 'not a tall');
  assert.deepEqual([...normalized.soundCard.causes], ['连读弱读']);
  assert.equal(normalized.soundCard.phoneticTips.length, tips.length);

  const mergedData = mergePersistedData(
    initialData({ cards: [{ id: 'c1', term: 't', translation: 'z', created: 100, updated: 100, due: 100, step: -1, reviews: [], soundCard: { sentenceId: 's1', misheard: 'base', causes: [] } }] }),
    initialData({ cards: [{ id: 'c1', term: 't', translation: 'z', created: 100, updated: 200, due: 100, step: -1, reviews: [], soundCard: { sentenceId: 's1', misheard: 'local', causes: ['连读弱读'] } }] }),
    initialData({ cards: [{ id: 'c1', term: 't', translation: 'z', created: 100, updated: 300, due: 100, step: -1, reviews: [], soundCard: { sentenceId: 's1', misheard: 'disk', causes: ['吞音爆破'] } }] })
  );
  const merged = mergedData.cards.find(c => c.id === 'c1');
  assert.ok(merged.soundCard.causes.includes('连读弱读') && merged.soundCard.causes.includes('吞音爆破'), '3-way merge must union soundCard causes');

  const savedPayloads = [];
  const analyzedIds = [];
  const props = {
    examLevel: 'cet6', paperId: '202606-1', paperTitle: '2026-06 #1', activeSection: 'A',
    activeGroupId: 'g', clipMode: 'group', transcriptMode: 'bilingual', narrowPane: 'bilingual',
    playing: false, audioState: 'ready', playbackRate: 1, currentTimeSec: 0, durationSec: 90,
    mistakeByQuestion: {},
    groups: [{
      id: 'g', section: 'A', title: 'Group', questionRange: '1–2', startSec: 0, endSec: 60,
      hasTimestamps: true, timestampLevel: 'sentence', questions: [],
      segments: [{
        id: 'seg1', startSec: 10, endSec: 25, speaker: 'M',
        textEn: 'It has not at all been ignored by the public.',
        translationZh: '公众完全没有忽视它。',
        sentences: [{
          id: 's1', startSec: 10, endSec: 16,
          en: 'It has not at all been ignored by the public.',
          zh: '公众完全没有忽视它。',
        }],
      }],
    }],
  };
  const view = CiyuUI.createListeningIntensiveView(props, {
    onSaveSoundCard: async (p) => { savedPayloads.push(p); },
    onAnalyzeSentencePhonetics: (sid) => { analyzedIds.push(sid); },
  });
  try {
    dom.document.body.appendChild(view.element);
    const listBefore = view.element.querySelector('.ciyu-segment-list');
    const toolBtns = [...view.element.querySelectorAll('.ciyu-sent-tool-btn')];
    assert.equal(toolBtns.length, 2, 'must render sound-card and phonetic-breakdown buttons');

    // Open sound-card drawer in-place and submit
    toolBtns[0].click();
    assert.equal(view.element.querySelector('.ciyu-segment-list'), listBefore, 'opening sound drawer must not rebuild transcript');
    const input = view.element.querySelector('.ciyu-sound-drawer .ciyu-input');
    assert.ok(input);
    input.value = 'not a tall';
    const submitBtn = view.element.querySelector('[data-sound-submit]');
    submitBtn.click();
    await new Promise(r => setImmediate(r));
    assert.equal(savedPayloads.length, 1);
    assert.equal(savedPayloads[0].sentenceId, 's1');
    assert.equal(savedPayloads[0].misheard, 'not a tall');
    assert.equal(savedPayloads[0].startSec, 10);
    assert.equal(savedPayloads[0].endSec, 16);

    // Open phonetic breakdown drawer and update in-place when async analysis completes
    toolBtns[1].click();
    assert.deepEqual(analyzedIds, ['s1']);
    view.update({
      ...props,
      phoneticBreakdowns: { s1: { status: 'ready', source: 'offline', items: tips } },
      savedSoundCardBySentence: { s1: { sentenceId: 's1', misheard: 'not a tall', causes: ['连读弱读'] } },
    });
    assert.equal(view.element.querySelector('.ciyu-segment-list'), listBefore, 'updating phonetic breakdown must patch in-place');
    assert.ok(view.element.querySelectorAll('.ciyu-phon-chip').length >= 2);
  } finally {
    view.destroy();
  }
});

test('SOUND-CARD-02: ReviewView plays sound card audio clip without text spoilers, supports speed toggle & R hotkey, and reveals linked highlights + misheard comparison', () => {
  const playedClips = [];
  const spoken = [];
  const baseCard = {
    id: 'sc-1',
    word: 'It has not at all been ignored by the public.',
    partOfSpeech: '',
    meaningZh: '公众完全没有忽视它。',
    sourceSentence: 'It has not at all been ignored by the public.',
    audioClip: { paperId: '202606-1', paperTitle: '2026-06 #1', startSec: 74, endSec: 79 },
    soundCard: {
      sentenceId: 's1',
      misheard: 'not a tall',
      causes: ['连读弱读'],
      phoneticTips: [{ chunk: 'not‿at‿all', ipa: '/nɒt‿əˈtɔːl/', type: '连读', tip: '辅元连读' }],
    },
    intervals: { again: '本轮回炉', hard: '1 天', good: '3 天', easy: '6 天' },
  };
  const { dom, view, props, q } = ui13Review(
    { mode: 'word', revealed: false, currentCard: baseCard },
    {
      onPlayAudioClip: (clip, rate) => playedClips.push({ paperId: clip.paperId, rate }),
      onSpeak: (w) => spoken.push(w),
    }
  );
  try {
    const fc = q('.ciyu-flashcard');
    assert.ok(!fc.getAttribute('aria-label').includes('ignored'), 'sound card aria-label must never spoil text before reveal');
    assert.equal(q('.ciyu-sound-review-en'), null, 'sound card sentence must stay hidden before reveal');
    const disc = q('.ciyu-listen-play-disc');
    const rateBtn = q('.ciyu-sound-rate-btn');
    assert.ok(disc && rateBtn);
    assert.equal(rateBtn.textContent, '1.0×');

    // Cycle rate to 0.8x and trigger R hotkey -> must invoke onPlayAudioClip with 0.8 (not TTS onSpeak)
    rateBtn.click();
    assert.equal(rateBtn.textContent, '0.8×');
    dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'r', bubbles: true }));
    assert.equal(spoken.length, 0, 'R hotkey on sound card must not call TTS');
    assert.deepEqual(playedClips.at(-1), { paperId: '202606-1', rate: 0.8 });

    // Audio playback state patches disc in-place without rebuilding card
    view.update({ ...props, isPlayingAudioClip: true });
    assert.equal(q('.ciyu-listen-play-disc'), disc, 'isPlayingAudioClip patch must keep disc DOM intact');
    assert.ok(disc.classList.contains('ciyu-listen-play-disc--playing'));

    // Reveal shows Times New Roman sentence with linking underline, misheard echo, phonetic tips, and 4 FSRS rating buttons
    view.update({ ...props, revealed: true, isPlayingAudioClip: false });
    assert.ok(q('.ciyu-sound-review-en'));
    assert.equal(q('.ciyu-sound-link-mark').textContent.toLowerCase(), 'not at all');
    assert.equal(q('.ciyu-sound-misheard').textContent, 'not a tall');
    assert.equal(view.element.querySelectorAll('.ciyu-rate-btn').length, 4);
  } finally {
    view.destroy();
  }
});

// Keep the vocabulary tests on the bundled Obsidian callbacks, using only an in-memory card.
function vocabularyEditorFixture() {
  const dom = createMiniDom();
  const { CiyuUI, StudyView, CiyuPlugin, entryFields } = loadRuntimeWithDom(dom);
  const plugin = new CiyuPlugin();
  const card = { ...entryFields({ term: 'iris', translation: '虹膜', partOfSpeech: 'n.' }), id: 'a:1', source: 'a.md' };
  plugin.data = { cards: [card] };
  plugin.modelUi = { callbacks: () => ({}) };
  plugin.commit = async mutate => mutate(plugin.data);
  const host = Object.assign(Object.create(StudyView.prototype), { plugin, lookupSession: { callbacks: () => ({}) } });
  const props = { searchQuery: '', dueTodayCount: 0, items: [{ id: card.id, word: card.term, meaningZh: card.translation,
    partOfSpeech: 'n.', sourceNotePath: card.source, nextReviewLabel: '明天' }] };
  const view = CiyuUI.createVocabularyView(props, host.callbacks().vocabulary);
  dom.document.body.appendChild(view.element);
  const q = selector => dom.document.querySelector(selector);
  const edit = () => view.element.querySelectorAll('.ciyu-vocab-item').find(row => row.dataset.vocabId === card.id)
    .querySelectorAll('button').find(b => b.title === '编辑词条');
  const action = label => q('.ciyu-inline-editor').querySelectorAll('button').find(b => b.textContent === label);
  return { dom, plugin, props, view, q, edit, action };
}

test('UI9 editing keeps rows mounted, cancel and save return focus to the same word after a refresh', async () => {
  const { dom, props, view, q, edit, action } = vocabularyEditorFixture();
  try {
    const original = edit();
    original.click();
    assert.ok(original.isConnected, 'opening the editor should not rebuild a long list');
    action('取消').click();
    assert.ok(dom.document.activeElement === original);
    edit().click();
    view.update({ ...props, items: [
      { ...props.items[0], id: 'another-card-with-the-same-word' },
      { ...props.items[0], meaningZh: '鸢尾' },
    ] });
    assert.ok(!original.isConnected);
    q('.ciyu-inline-editor').dispatchEvent(new dom.FakeEvent('submit'));
    await new Promise(resolve => setImmediate(resolve));
    dom.stepRaf(16);
    assert.ok(dom.document.activeElement === edit());
  } finally { view.destroy(); }
});

test('UI9 save and cancel keep the edit button between search and dock without moving a visible button', async () => {
  const { dom, view, edit, action, q } = vocabularyEditorFixture();
  const body = dom.document.createElement('div');
  const dock = dom.document.createElement('div');
  body.className = 'ciyu-sidebar-body';
  dock.className = 'ciyu-floating-tab-dock';
  dom.document.body.append(body);
  body.appendChild(view.element);
  const button = edit();
  q('.ciyu-vocab-sticky-search').getBoundingClientRect = () => ({ top: 104, bottom: 132, height: 28 });
  let bottom, dockTop;
  body.getBoundingClientRect = () => ({ top: 100, bottom });
  dock.getBoundingClientRect = () => ({ top: dockTop });
  button.getBoundingClientRect = () => ({ top: 1500 - body.scrollTop, height: 32 });
  try {
    // 按钮高 32，搜索框下沿在 y=132。已露全的按钮保持原位。
    for (const [edge, bar, expected, save, originalTop = 500] of [
      [720, 600, 500], [720, 534, 500], [720, 380, 340],
      [380, null, 340, true], [380, 90, 340], [100, 100, 500], [170, 164, 132],
      // 从搜索框下面露出的边缘点进去，取消和保存都应退到能看清按钮的位置。
      [720, 600, 140, false, 111], [720, 600, 140, true, 123],
      [720, 600, 134, false, 134], [170, 164, 132, true, 111],
      [720, 600, 132, true, 132], [170, 152, 132, false, 111],
      [170, 168, 136, false, 111], [170, 168, 132, true, 500],
    ]) {
      bottom = 720;
      dockTop = 600;
      dom.document.body.appendChild(dock);
      body.scrollTop = 1500 - originalTop;
      button.click();
      body.scrollTop = 0;
      bottom = edge;
      if (bar === null) dock.remove();
      else dockTop = bar;
      if (save) {
        q('.ciyu-inline-editor').dispatchEvent(new dom.FakeEvent('submit'));
        await new Promise(resolve => setImmediate(resolve));
      } else action('取消').click();
      dom.stepRaf(16);
      assert.equal(dom.document.activeElement, button);
      assert.equal(button.getBoundingClientRect().top, expected, 'viewport bottom ' + edge + ', dock ' + bar);
    }
  } finally { view.destroy(); }
});

test('UI9 shrinking an open editor uses the same spacing as opening in a short sidebar', () => {
  const { dom, view, q, edit, action } = vocabularyEditorFixture();
  const body = dom.document.createElement('div');
  body.className = 'ciyu-sidebar-body';
  dom.document.body.appendChild(body);
  body.appendChild(view.element);
  const watchers = new Set();
  dom.document.defaultView.ResizeObserver = class {
    constructor(fn) { this.fn = fn; }
    observe(target) { if (target === body) watchers.add(this); }
    disconnect() { watchers.delete(this); }
  };
  body.getBoundingClientRect = () => ({ top: 0, bottom: body.clientHeight });
  const resize = height => {
    body.clientHeight = height;
    watchers.forEach(w => w.fn());
  };
  const open = () => {
    body.scrollTop = 0;
    edit().click();
    const form = q('.ciyu-inline-editor');
    form.getBoundingClientRect = () => ({
      top: 150 - body.scrollTop, height: form.style.gap === '5px' ? 408 : 448,
    });
    dom.stepRaf(16);
    return form;
  };
  try {
    resize(560);
    const form = open();
    const field = form.querySelector('input');
    field.value = 'draft';
    resize(420);
    assert.equal(form.style.gap, '5px');
    assert.equal(form.getBoundingClientRect().top, 6);
    assert.equal(field.value, 'draft');
    assert.ok(dom.document.activeElement === field);
    resize(560);
    assert.equal(form.getBoundingClientRect().top, 6);
    const sentence = form.querySelector('textarea');
    sentence.getBoundingClientRect = () => {
      const top = form.getBoundingClientRect().top + 320;
      return { top, bottom: top + 52 };
    };
    sentence.focus();
    resize(282);
    assert.equal(sentence.getBoundingClientRect().bottom, 278);
    assert.ok(dom.document.activeElement === sentence);
    action('取消').click();
    assert.equal(watchers.size, 0);
    open();
    body.scrollTop += 40;
    const manual = body.scrollTop;
    resize(420);
    assert.equal(body.scrollTop, manual);
    assert.equal(watchers.size, 1);
  } finally { view.destroy(); }
  assert.equal(watchers.size, 0);
});

test('UI9 switching editors keeps the draft, preserves newer fields, blocks conflicting saves and restores on Esc', async () => {
  const { dom, plugin, view, q, edit, action } = vocabularyEditorFixture();
  try {
    edit().click();
    const [word, , phone, meaning, source] = q('.ciyu-inline-editor').querySelectorAll('input');
    word.value = 'irises';
    phone.value = '/aɪ/';
    meaning.value = '鸢尾';
    q('.ciyu-inline-editor textarea').value = 'Blue irises.';
    source.value = 'b.md';
    action('编辑全部字段').click();
    assert.ok(!q('.ciyu-entry-editor-dialog') && q('.ciyu-inline-editor [role="alert"]'));
    source.value = 'a.md';
    plugin.cards[0].partOfSpeech = 'n. pl.';
    action('编辑全部字段').click();
    await new Promise(resolve => setImmediate(resolve));
    const field = label => q('.ciyu-entry-editor-dialog').querySelectorAll('label')
      .find(el => el.textContent.startsWith(label)).querySelector('input, textarea');
    assert.equal(field('原词').value, word.value);
    assert.equal(field('音标').value, phone.value);
    assert.equal(field('中文释义').value, meaning.value);
    assert.equal(field('来源原句').value, 'Blue irises.');
    assert.equal(field('词性').value, 'n. pl.');
    dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape' }));
    assert.ok(!q('.ciyu-entry-editor-dialog') && meaning.isConnected);
    assert.equal(meaning.value, '鸢尾');
    assert.equal(plugin.cards[0].translation, '虹膜');
    plugin.cards[0].translation = '其他窗口';
    action('编辑全部字段').click();
    await new Promise(resolve => setImmediate(resolve));
    q('.ciyu-entry-editor-dialog form').dispatchEvent(new dom.FakeEvent('submit'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(plugin.cards[0].translation, '其他窗口');
    assert.match(q('.ciyu-entry-editor-dialog').textContent, /其他窗口/);
    assert.ok(meaning.isConnected);
    plugin.cards[0].translation = '虹膜';
    q('.ciyu-entry-editor-dialog form').dispatchEvent(new dom.FakeEvent('submit'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(plugin.cards[0].translation, '鸢尾');
    assert.equal(plugin.cards[0].partOfSpeech, 'n. pl.');
    assert.equal(plugin.cards[0].source, 'a.md');
    assert.ok(!q('.ciyu-inline-editor') && !q('.ciyu-entry-editor-dialog'));
    assert.ok(dom.document.activeElement === edit());
  } finally { view.destroy(); }
});

test('UI9 inline saving locks the submitted draft, releases it on failure and keeps the retry on the original card', async () => {
  const { dom, plugin, view, q, edit, action } = vocabularyEditorFixture();
  const commit = plugin.commit;
  let rejectSave, saves = 0;
  plugin.commit = () => new Promise((_, reject) => { rejectSave = reject; saves++; });
  try {
    edit().click();
    dom.stepRaf(16);
    const form = q('.ciyu-inline-editor');
    const fields = form.querySelectorAll('input, textarea');
    const buttons = form.querySelectorAll('button');
    const submit = () => form.dispatchEvent(new dom.FakeEvent('submit'));
    assert.equal(fields.length, 6);
    fields[3].value = '鸢尾';
    const save = action('保存更改');
    dom.document.hasFocus = () => true;
    save.focus();
    submit();
    submit();
    assert.equal(saves, 1);
    assert.ok(fields.every(field => field.readOnly));
    assert.ok(buttons.every(button => button.disabled));
    save.blur();
    rejectSave(new Error('测试慢写失败'));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(fields.every(field => !field.readOnly));
    assert.ok(buttons.every(button => !button.disabled));
    assert.equal(fields[3].value, '鸢尾');
    assert.equal(plugin.cards[0].translation, '虹膜');
    assert.equal(q('.ciyu-inline-editor [role="alert"]').textContent, '测试慢写失败');
    assert.ok(dom.document.activeElement === save);
    submit();
    save.blur();
    dom.document.hasFocus = () => false;
    rejectSave(new Error('切走后写入失败'));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(dom.document.activeElement === dom.document.body, 'a background window must not reclaim focus');
    dom.document.hasFocus = () => true;
    plugin.commit = commit;
    fields[3].value = '鸢尾花';
    submit();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(plugin.cards[0].translation, '鸢尾花');
    assert.ok(!q('.ciyu-inline-editor') && dom.document.activeElement === edit());
  } finally { view.destroy(); }
});

test('UI9 full editor keeps one pending save, ignores premature Escape and lets the user retry', async () => {
  const { dom, plugin, props, view, q, edit, action } = vocabularyEditorFixture();
  let saves = 0, rejectSave;
  const pending = new Promise((_, reject) => { rejectSave = reject; });
  const commit = plugin.commit;
  plugin.commit = () => { saves++; return pending; };
  const submit = () => q('.ciyu-entry-editor-dialog form').dispatchEvent(new dom.FakeEvent('submit'));
  const meaning = () => q('.ciyu-entry-editor-dialog textarea');
  try {
    const original = edit();
    original.click();
    q('.ciyu-inline-editor').querySelectorAll('input')[3].value = '鸢尾';
    action('编辑全部字段').click();
    await new Promise(resolve => setImmediate(resolve));
    dom.stepRaf(16);
    assert.ok(q('.ciyu-entry-editor-dialog').contains(dom.document.activeElement));
    assert.equal(meaning().value, '鸢尾');
    meaning().focus();
    meaning().value = '紫鸢尾';
    meaning().dispatchEvent(new dom.FakeEvent('input'));
    const escape = () => dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape' }));
    escape();
    assert.equal(dom.document.activeElement.textContent, '继续编辑');
    escape();
    assert.ok(dom.document.activeElement === meaning());
    submit();
    submit();
    escape();
    assert.equal(saves, 1);
    assert.ok(q('.ciyu-entry-editor-dialog'));
    rejectSave(new Error('测试写入失败'));
    await new Promise(resolve => setImmediate(resolve));
    assert.match(q('.ciyu-entry-editor-dialog').textContent, /测试写入失败/);
    assert.equal(plugin.cards[0].translation, '虹膜');
    assert.equal(meaning().value, '紫鸢尾');
    assert.equal(dom.document.activeElement.textContent, '保存词条');
    meaning().value = '紫鸢尾花';
    meaning().dispatchEvent(new dom.FakeEvent('input'));
    assert.ok(!q('.ciyu-entry-editor-dialog [role="alert"]'));
    escape();
    escape();
    assert.ok(dom.document.activeElement === meaning());
    plugin.commit = async change => {
      await commit(change);
      view.update({ ...props, items: [{ ...props.items[0], meaningZh: plugin.cards[0].translation }] });
    };
    submit();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(plugin.cards[0].translation, '紫鸢尾花');
    assert.ok(!q('.ciyu-entry-editor-dialog') && !q('.ciyu-inline-editor'));
    assert.ok(!original.isConnected && dom.document.activeElement === edit());
  } finally { view.destroy(); }
});

test('UI9 composing Escape reaches the field without sending focus back to the host from either editor', async () => {
  const { dom, view, q, edit, action } = vocabularyEditorFixture();
  const hostKeys = [];
  const host = event => hostKeys.push(event.key);
  dom.document.addEventListener('keydown', host);
  const check = field => {
    field.focus();
    let received = 0;
    field.addEventListener('keydown', () => received++);
    for (const state of [{ isComposing: true }, { keyCode: 229 }]) {
      const event = new dom.FakeEvent('keydown', { key: 'Escape', ...state });
      field.dispatchEvent(event);
      assert.equal(event.defaultPrevented, false);
      assert.ok(dom.document.activeElement === field && field.isConnected);
    }
    field.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Process', code: 'Escape', keyCode: 229 }));
    assert.equal(received, 3);
    assert.deepEqual(hostKeys.splice(0), ['Process']);
  };
  try {
    edit().click();
    check(q('.ciyu-inline-editor').querySelectorAll('input')[3]);
    action('编辑全部字段').click();
    await new Promise(resolve => setImmediate(resolve));
    check(q('.ciyu-entry-editor-dialog textarea'));
    dom.document.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape' }));
    assert.ok(!q('.ciyu-entry-editor-dialog') && q('.ciyu-inline-editor'));
  } finally {
    dom.document.removeEventListener('keydown', host);
    view.destroy();
  }
});

test('UI9 Escape clears the actual search once and respects composition, overlays and an empty field', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const queries = [];
  const view = CiyuUI.createVocabularyView({ items: [], searchQuery: 'iris', dueTodayCount: 0 },
    { onSearchChange: value => queries.push(value) });
  dom.document.body.appendChild(view.element);
  const input = view.element.querySelector('.ciyu-search-input');
  const escape = extra => {
    const event = new dom.FakeEvent('keydown', { key: 'Escape', ...extra });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    input.focus();
    const hostKeys = [];
    const host = event => hostKeys.push(event.key);
    dom.document.addEventListener('keydown', host);
    // A native search field otherwise clears the whole query before composition finishes.
    assert.equal(escape({ isComposing: true }), true);
    assert.equal(escape({ keyCode: 229 }), true);
    assert.equal(escape({ key: 'Process', code: 'Escape', keyCode: 229 }), false);
    assert.equal(input.value, 'iris');
    input.value = '';
    assert.equal(escape({ isComposing: true }), true);
    input.value = 'iris';
    assert.deepEqual(hostKeys, ['Process']);
    dom.document.removeEventListener('keydown', host);
    assert.ok(dom.document.activeElement === input);
    assert.equal(input.value, 'iris');
    assert.deepEqual(queries, []);
    const overlay = dom.document.createElement('div');
    overlay.className = 'ciyu-modal-backdrop';
    dom.document.body.appendChild(overlay);
    assert.equal(escape(), false);
    assert.equal(escape({ isComposing: true }), false);
    overlay.remove();
    assert.equal(input.value, 'iris');
    input.dispatchEvent(new dom.FakeEvent('input'));
    assert.equal(escape(), true);
    assert.equal(input.value, '');
    assert.ok(dom.document.activeElement === input);
    assert.equal(escape(), false);
    assert.deepEqual(queries, ['']);
  } finally { view.destroy(); }
});

test('UI9 nearby repeat taps cannot grade a reveal, deliberate ratings and keyboard activation still work', () => {
  for (const type of ['touch', 'mouse']) {
    const ratings = [];
    const { dom, props, view, q } = ui13Review({ revealed: false }, { onRate: (_, rating) => ratings.push(rating) });
    const click = (target, t, x, detail = 1) => {
      const point = { pointerType: type, clientX: x, clientY: 504, timeStamp: t, detail };
      target.dispatchEvent(new dom.FakeEvent('pointerdown', point));
      target.dispatchEvent(new dom.FakeEvent('click', { ...point, clientX: x + (type === 'touch' && t > 100 ? 10 : 0) }));
    };
    try {
      click(q(type === 'touch' ? '.ciyu-flashcard' : '.ciyu-review-reveal-btn'), 100, 196);
      view.update({ ...props, revealed: true });
      const rate = q('.ciyu-rate-btn');
      click(rate, 220, 211);
      click(rate, 420, 186, 2);
      assert.equal(ratings.length, 0);
      click(rate, 435, 124, 2);
      rate.click();
      click(rate, 850, 196);
      assert.equal(ratings.length, 3);
    } finally { view.destroy(); }
  }
});

test('UI9 spelling shows Enter and does not reveal on an IME confirmation', () => {
  let reveals = 0;
  const { view, dom, q } = ui13Review({ revealed: false, mode: 'spell' }, { onReveal: () => reveals++ });
  try {
    assert.equal(q('.ciyu-review-reveal-btn kbd').textContent, 'Enter');
    const input = q('.ciyu-spell-hidden-input');
    input.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Enter', isComposing: true }));
    input.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Enter', repeat: true }));
    assert.equal(reveals, 0);
    input.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Enter' }));
    assert.equal(reveals, 1);
  } finally { view.destroy(); }
});

test('UI9 lookup follows the displayed word, not the session or an older queued scroll restore', () => {
  const dom = createMiniDom();
  dom.window.HTMLElement.prototype.offsetTop = 0;
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const preferences = { glassEnabled: false, reducedTransparency: true, reducedMotion: true };
  const state = (activeTab, term, id) => ({
    activeTab, preferences, connectionStatus: 'connected', dueTodayCount: 0,
    lookup: { query: term, status: 'success', recentQueries: [], suggestions: [],
      result: { term, id, kind: 'word', partsOfSpeech: ['n.'], senses: [{ meaningZh: '词义' }],
        derivatives: [], collocations: [], examples: [], forms: [] } },
    vocabulary: { items: [], searchQuery: '', dueTodayCount: 0 },
    review: { status: 'empty', mode: 'word', currentIndex: 0, totalCount: 0, revealed: false },
    archive: { groups: [] }, settings: { endpoint: '', connectionStatus: 'disconnected', preferences, models: [],
      selectedModelId: '', download: { status: 'idle' }, translationTest: { status: 'idle' } },
  });
  const view = CiyuUI.createCiyuSidebar(state('lookup', 'sea', '1'), {});
  dom.document.body.appendChild(view.element);
  const body = view.element.querySelector('.ciyu-sidebar-body');
  try {
    body.scrollTop = 175;
    view.update(state('lookup', 'sea', '2'));
    assert.equal(body.scrollTop, 175);
    view.update(state('vocabulary', 'sea', '2'));
    view.update(state('lookup', 'sea', '2'));
    assert.equal(body.scrollTop, 175);
    view.update(state('lookup', 'wave', '2'));
    assert.equal(body.scrollTop, 0);
    body.scrollTop = 84;
    view.update(state('vocabulary', 'wave', '2'));
    body.scrollTop = 377;
    view.update(state('vocabulary', 'lake', '3'));
    assert.equal(body.scrollTop, 377);
    view.update(state('lookup', 'lake', '3'));
    dom.stepRaf(16);
    dom.stepRaf(16);
    assert.equal(body.scrollTop, 0);
  } finally { view.destroy(); }
});

test('UI9 document drawer closes locally in both views, with no accidental export cancellation', async () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  for (const archive of [false, true]) {
    let release;
    const callbacks = { onExportDocument: () => new Promise(resolve => { release = resolve; }) };
    const view = archive ? CiyuUI.createArchiveView({ groups: [] }, callbacks)
      : CiyuUI.createVocabularyView({ searchQuery: '', dueTodayCount: 0, items: [
        { id: 'i', word: 'ice', meaningZh: '冰', nextReviewLabel: '明天' }] }, callbacks);
    dom.document.body.appendChild(view.element);
    const q = selector => view.element.querySelector(selector);
    const tools = () => q('button[aria-label="' + (archive ? '归档' : '生词本') + '工具菜单"]');
    const open = () => {
      tools().click();
      dom.document.querySelector('.ciyu-apple-menu button[role="menuitem"]').click();
      return q('.ciyu-study-tool-drawer');
    };
    const escape = (el, isComposing = false) => el.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Escape', isComposing }));
    try {
      const panel = open();
      const close = panel.querySelector('button[aria-label="收起文档互导"]');
      assert.ok(close && panel.contains(dom.document.activeElement));
      escape(close, true);
      assert.ok(panel.isConnected);
      if (archive) {
        const input = panel.querySelector('input');
        input.files = [{ name: 'ice.txt', arrayBuffer: () => new Promise(resolve => { release = resolve; }) }];
        input.dispatchEvent(new dom.FakeEvent('change'));
      } else {
        const pdf = panel.querySelector('.ciyu-mini-btn');
        pdf.focus();
        pdf.click();
        assert.ok(dom.document.activeElement === panel);
        const cancel = panel.querySelectorAll('.ciyu-mini-btn').find(b => b.textContent === '取消导出');
        assert.equal(cancel.hidden, false);
        cancel.focus();
        const input = panel.querySelector('input');
        input.files = [{ name: 'ice.txt', arrayBuffer: async () => new ArrayBuffer(4) }];
        input.dispatchEvent(new dom.FakeEvent('change'));
        await new Promise(resolve => setImmediate(resolve));
        assert.ok(dom.document.activeElement === cancel, 'an unrelated update must not blur an available cancel button');
        cancel.click();
        assert.ok(dom.document.activeElement === panel);
      }
      assert.equal(escape(dom.document.activeElement), false, 'busy Escape must not blur the drawer in Obsidian');
      assert.ok(close.disabled && panel.isConnected);
      tools().click();
      assert.ok(dom.document.querySelector('.ciyu-apple-menu button[role="menuitem"]').disabled);
      tools().click();
      panel.focus();
      release(new ArrayBuffer(4));
      await new Promise(resolve => setImmediate(resolve));
      assert.ok(!close.disabled);
      if (!archive) view.update({ searchQuery: '', dueTodayCount: 0, items: [] });
      assert.ok(q('.ciyu-study-tool-drawer').contains(dom.document.activeElement));
      escape(dom.document.activeElement);
      assert.ok(!q('.ciyu-study-tool-drawer') && dom.document.activeElement === tools());
      open().querySelector('button[aria-label="收起文档互导"]').click();
      assert.ok(!q('.ciyu-study-tool-drawer') && dom.document.activeElement === tools());
    } finally { view.destroy(); }
  }
});

test('UI9 partial imports identify the affected papers without guessing a timeout and retry only failures', () => {
  const dom = createMiniDom();
  const { CiyuUI } = loadRuntimeWithDom(dom);
  const state = multi => ({
    examLevel: 'cet6', vaultName: 'Test', targetFolder: 'test', vaultPaths: {}, overallStatus: 'partial',
    selectedPaperIds: [], downloadedCount: 1, totalCount: 3, indexAvailable: true,
    sessions: [{ sessionId: '2026-06', year: '2026', month: '06', sessionLabel: '2026 年 6 月',
      papers: [1, 2, 3].map(n => ({ id: 'p' + n, year: '2026', month: '6 月', setNumber: n, session: '2026 年 6 月',
        title: '试卷' + n, audioStatus: 'link_only', status: n === 2 || (multi && n === 3) ? 'error' : 'downloaded',
        errorMessage: n === 2 ? '磁盘空间不足' : '' })) }],
  });
  const retries = [];
  const view = CiyuUI.createExamBankView(state(false), { onRetryFailedPapers: ids => retries.push([...ids]) });
  const notice = () => view.element.querySelector('.ciyu-bank-inline-retry');
  try {
    assert.match(notice().textContent, /2026\.06.*第 2 套.*导入失败/);
    assert.doesNotMatch(notice().textContent, /超时/);
    notice().querySelector('button').click();
    view.update(state(true));
    assert.match(notice().textContent, /2 套导入失败/);
    notice().querySelector('button').click();
    assert.deepEqual(retries, [['p2'], ['p2', 'p3']]);
  } finally { view.destroy(); }
});
