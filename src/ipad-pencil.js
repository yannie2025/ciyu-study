// ============================================================================
// 词屿（Ciyu Study）iPadOS & Apple Pencil Pro 专属交互控制器
// 1. Apple Pencil Pro 悬停速览（Hover Peek）：笔尖悬停单词 300ms 零点击出离线释义微卡
// 2. 笔尖精读锁（Reading Lock）：锁定阅读模式 + 拦截误触编辑与软键盘弹出 + 点词/圈句直查
// 3. 避让系统菜单的右下角停靠查词条（Docked Lookup Bar）：永不与 iPadOS「拷贝/查询」条打架
// 4. 右侧边栏常驻固定 + 触控/笔尖拖宽把手同步
// ============================================================================

const READABLE_SCOPE_SELECTOR = [
  '.markdown-preview-view',
  '.markdown-reading-view',
  '.cm-content',
  '.ciyu-selectable-prose',
  '.ciyu-paper-section',
  '.ciyu-bc-passage',
  '.ciyu-paper-prose',
  '.ciyu-question-stem',
  '.ciyu-segment-en',
  '.ciyu-option-text',
  '.ciyu-transcript-line',
].join(', ');

const RANGE_GROUP_SELECTOR = [
  '.markdown-preview-view',
  '.markdown-reading-view',
  '.cm-content',
  '.ciyu-exam-workspace',
  '.ciyu-wide-study-body',
  '.ciyu-sidebar-body',
].join(', ');

function resolveTextCaret(node, offset) {
  if (!node) return null;
  if (node.nodeType === 3) {
    if (!String(node.textContent || '').trim()) return null;
    const len = String(node.textContent || '').length;
    return { node, offset: Math.max(0, Math.min(len, offset || 0)) };
  }
  if (node.nodeType === 1) {
    const children = node.childNodes || [];
    const idx = Math.max(0, Math.min(children.length - 1, (offset || 0) >= children.length ? children.length - 1 : (offset || 0)));
    const probes = [children[idx], children[idx - 1], children[idx + 1]];
    for (const candidate of probes) {
      if (!candidate) continue;
      if (candidate.nodeType === 3 && String(candidate.textContent || '').trim()) {
        return { node: candidate, offset: 0 };
      }
      if (candidate.nodeType === 1 && typeof node.ownerDocument?.createTreeWalker === 'function') {
        const walker = node.ownerDocument.createTreeWalker(candidate, NodeFilter.SHOW_TEXT);
        const firstText = walker.nextNode();
        if (firstText && String(firstText.textContent || '').trim()) {
          return { node: firstText, offset: 0 };
        }
      }
    }
  }
  return null;
}

function caretAtExactPoint(doc, clientX, clientY) {
  if (!doc) return null;
  let node = null;
  let offset = 0;
  if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (range?.startContainer) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  } else if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (pos?.offsetNode) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  }
  return resolveTextCaret(node, offset);
}

function caretFromPoint(doc, clientX, clientY) {
  const direct = caretAtExactPoint(doc, clientX, clientY);
  if (direct) return direct;
  // 笔尖划过行间空隙或词边微距时，做 ±5px 十字微探针，杜绝跨行拖选长句中途断选
  const probes = [
    [clientX, clientY - 4],
    [clientX, clientY + 4],
    [clientX - 5, clientY],
    [clientX + 5, clientY],
  ];
  for (const [px, py] of probes) {
    const hit = caretAtExactPoint(doc, px, py);
    if (hit) return hit;
  }
  return null;
}

function buildExpandedWordRange(doc, startCaret, endCaret) {
  if (!doc || !startCaret?.node || !endCaret?.node) return null;
  if (startCaret.node.nodeType !== 3 || endCaret.node.nodeType !== 3) return null;
  try {
    // 确保起止点在同一阅读/真题容器内，既支持跨段拖选长句，又绝不跨出正文框选整页
    const startScope = startCaret.node.parentElement?.closest?.(RANGE_GROUP_SELECTOR)
      || startCaret.node.parentElement?.closest?.(READABLE_SCOPE_SELECTOR);
    const endScope = endCaret.node.parentElement?.closest?.(RANGE_GROUP_SELECTOR)
      || endCaret.node.parentElement?.closest?.(READABLE_SCOPE_SELECTOR);
    if (!startScope || startScope !== endScope) return null;

    const cmp = doc.createRange();
    cmp.setStart(startCaret.node, startCaret.offset);
    let a = startCaret;
    let b = endCaret;
    if (cmp.comparePoint(endCaret.node, endCaret.offset) < 0) {
      a = endCaret;
      b = startCaret;
    }
    const isWord = ch => /[A-Za-z0-9'-]/u.test(ch);
    let startOffset = a.offset;
    if (a.node.nodeType === 3) {
      const txt = String(a.node.textContent || '');
      while (startOffset > 0 && isWord(txt[startOffset - 1])) startOffset--;
    }
    let endOffset = b.offset;
    if (b.node.nodeType === 3) {
      const txt = String(b.node.textContent || '');
      while (endOffset < txt.length && isWord(txt[endOffset])) endOffset++;
    }
    const out = doc.createRange();
    out.setStart(a.node, startOffset);
    out.setEnd(b.node, endOffset);
    const text = out.toString().trim();
    if (!text || text.length > 20000) return null;
    const box = out.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) {
      return null;
    }
    return out;
  } catch {
    return null;
  }
}

function extractRangeTextWithBreaks(range) {
  if (!range) return '';
  let raw = '';
  try {
    const frag = range.cloneContents();
    const parts = [];
    const blockTags = new Set([
      'P', 'DIV', 'LI', 'UL', 'OL', 'BR', 'BLOCKQUOTE',
      'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'PRE', 'SECTION', 'ARTICLE',
    ]);
    const walk = node => {
      if (!node) return;
      if (node.nodeType === 3) {
        parts.push(String(node.textContent || ''));
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) return;
      const tag = node.tagName ? node.tagName.toUpperCase() : '';
      if (tag === 'BR') {
        parts.push('\n');
        return;
      }
      const isBlock = blockTags.has(tag);
      if (isBlock && parts.length && !parts[parts.length - 1].endsWith('\n')) {
        parts.push('\n');
      }
      for (const child of node.childNodes || []) walk(child);
      if (isBlock && parts.length && !parts[parts.length - 1].endsWith('\n')) {
        parts.push('\n');
      }
    };
    walk(frag);
    raw = parts.join('');
  } catch {
    raw = String(range.toString?.() || '');
  }
  return raw
    .replace(/\r\n?/gu, '\n')
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n[ \t]+/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .replace(/[ \t]{2,}/gu, ' ')
    .trim();
}

function buildSentenceRangeFromHit(doc, hit) {
  if (!doc || !hit?.node || hit.node.nodeType !== 3) return null;
  try {
    const block = hit.node.parentElement?.closest?.(
      'p, li, blockquote, .cm-line, .ciyu-segment-en, .ciyu-option-text, h1, h2, h3, h4, h5, h6, td, div'
    ) || hit.node.parentElement;
    if (!block) return null;

    const textNodes = [];
    const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let cur;
    let totalLen = 0;
    let wordAbsStart = -1;
    let wordAbsEnd = -1;
    while ((cur = walker.nextNode())) {
      const len = String(cur.textContent || '').length;
      if (cur === hit.node) {
        wordAbsStart = totalLen + (hit.wordStart ?? 0);
        wordAbsEnd = totalLen + (hit.wordEnd ?? len);
      }
      textNodes.push({ node: cur, start: totalLen, end: totalLen + len });
      totalLen += len;
    }
    if (wordAbsStart < 0 || !textNodes.length) return null;

    const fullText = textNodes.map(t => t.node.textContent || '').join('');
    // 向前寻找句首（. ! ? 或换行符之后）
    let sStart = wordAbsStart;
    while (sStart > 0) {
      const prevCh = fullText[sStart - 1];
      if (prevCh === '\n' || ((prevCh === '.' || prevCh === '!' || prevCh === '?') && /\s/u.test(fullText[sStart] || ''))) {
        break;
      }
      sStart--;
    }
    while (sStart < wordAbsStart && /\s/u.test(fullText[sStart])) sStart++;

    // 向后寻找句尾（包含标点 . ! ? 及紧随的右引号）
    let sEnd = wordAbsEnd;
    while (sEnd < fullText.length) {
      const ch = fullText[sEnd];
      if (ch === '\n') break;
      sEnd++;
      if (ch === '.' || ch === '!' || ch === '?') {
        if (sEnd < fullText.length && /["”’'\)\]]/u.test(fullText[sEnd])) sEnd++;
        break;
      }
    }
    while (sEnd > wordAbsEnd && /\s/u.test(fullText[sEnd - 1])) sEnd--;

    const findPos = abs => {
      for (const item of textNodes) {
        if (abs >= item.start && abs <= item.end) {
          return { node: item.node, offset: abs - item.start };
        }
      }
      const last = textNodes[textNodes.length - 1];
      return { node: last.node, offset: last.end - last.start };
    };
    const pStart = findPos(sStart);
    const pEnd = findPos(sEnd);
    const range = doc.createRange();
    range.setStart(pStart.node, pStart.offset);
    range.setEnd(pEnd.node, pEnd.offset);
    return range.toString().trim() ? range : null;
  } catch {
    return null;
  }
}

function wordAndSentenceAtPoint(doc, clientX, clientY) {
  if (!doc) return null;
  let node = null;
  let offset = 0;

  if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  } else if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  }

  if (!node || node.nodeType !== 3) return null;
  const text = String(node.textContent || '');
  if (!text) return null;

  const isWordChar = ch => /[A-Za-z'-]/u.test(ch);
  let idx = Math.max(0, Math.min(text.length - 1, offset));
  if (!isWordChar(text[idx]) && idx > 0 && isWordChar(text[idx - 1])) idx--;
  if (!isWordChar(text[idx])) return null;

  let start = idx;
  let end = idx + 1;
  while (start > 0 && isWordChar(text[start - 1])) start--;
  while (end < text.length && isWordChar(text[end])) end++;

  const rawWord = text.slice(start, end).replace(/^['-]+|['-]+$/gu, '');
  if (!rawWord || rawWord.length < 2 || !/[A-Za-z]/u.test(rawWord)) return null;

  let rect = null;
  let hitInside = false;
  try {
    const r = doc.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    const rects = typeof r.getClientRects === 'function' ? [...r.getClientRects()] : [];
    const fallbackRect = r.getBoundingClientRect();
    const candidates = rects.length ? rects : (fallbackRect ? [fallbackRect] : []);
    // 严格校验点击/悬停坐标确实落在该单词可视框内（笔尖自然边缘容差 ±7px），防止点空白处误吸附到附近单词
    const padX = 7;
    const padY = 6;
    for (const box of candidates) {
      if (!box || box.width <= 0 || box.height <= 0) continue;
      if (
        clientX >= box.left - padX &&
        clientX <= box.right + padX &&
        clientY >= box.top - padY &&
        clientY <= box.bottom + padY
      ) {
        hitInside = true;
        rect = box;
        break;
      }
    }
    if (!rect) rect = fallbackRect;
  } catch {}

  if (!hitInside) return null;

  // 提取所在句子上下文
  const para = (node.parentElement?.textContent || text).replace(/\s+/gu, ' ').trim();
  const sentences = para.replace(/([.!?])\s+/gu, '$1\n').split('\n');
  const sentence = sentences.find(s => s.toLowerCase().includes(rawWord.toLowerCase())) || para.slice(0, 220);

  return {
    word: rawWord,
    sentence: sentence.slice(0, 420),
    rect,
    anchorEl: node.parentElement || null,
    node,
    wordStart: start,
    wordEnd: end,
  };
}

class IpadPencilController {
  constructor(plugin) {
    this.plugin = plugin;
    const savedLock = plugin.settings?.ipadReadingLock;
    this.readingLock = typeof savedLock === 'boolean' ? savedLock : Boolean(detectPlatform().isMobile);
    this.penOnlyLock = Boolean(plugin.settings?.ipadPenOnlyLock);
    this.hoverTimer = null;
    this.longPressTimer = null;
    this.longPressTriggered = false;
    this.lastHoverX = 0;
    this.lastHoverY = 0;
    this.lastHoverWord = '';
    this._hoverSeq = 0;
    this.highlightEl = null;
    this.highlightOriginEl = null;
    this.highlightHoldUntil = 0;
    this.highlightHoldTimer = null;
    this.activeRangeStartCaret = null;
    this.activeRangeEndCaret = null;
    this.adjustingHandle = null;
    this.peekEl = null;
    this.rangeBarEl = null;
    this.dockEl = null;
    this.selectionTimer = null;
    this.tapStart = null;
    this.penTouchingReadable = false;
    this.penTempLockedCm = null;
    this.swipeStartCaret = null;
    this.swipeActive = false;
    this.swipeRange = null;
    this.pendingMoveRaf = null;
    this.pendingMovePoint = null;
    this.lastLiveWord = '';
    this.liveLookupTimer = null;
    this.globalTouchStart = null;
    this.lastTap = null;
    this.destroyed = false;
    this._bound = [];
  }

  mount() {
    if (typeof document === 'undefined' || this.destroyed) return;
    this.applyReadingLockClass();
    this.syncEditorsInputMode();
    if (this.readingLock && !this.penOnlyLock) {
      this.enforcePreviewModeOnActiveNote();
    }

    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this._bound.push(() => target.removeEventListener(type, fn, opts));
    };

    // 1. Apple Pencil Pro/2 悬停实时单词高亮 + 300ms 速览微卡
    // 2. iPad 手写笔专属：轻点选中单个单词 + 任意方向拖动跨行框选长句子（不弹键盘、不触发误滚屏）
    // 3. 普通手指：竖向自然滚屏 + 精读锁下轻点查词/横划选句 + 双击切编辑
    on(document, 'pointermove', e => this.handlePointerMove(e), { capture: true, passive: false });
    on(document, 'pointerdown', e => this.handlePointerDown(e), { capture: true, passive: false });
    on(document, 'pointerup', e => this.handlePointerUp(e), true);
    on(document, 'pointercancel', () => this.handlePointerCancel(), true);
    on(document, 'pointerleave', e => {
      if (e.pointerType === 'pen') {
        this.clearHoverTimer();
        this.hideWordHighlight();
        this.hidePeek();
      }
    }, true);
    // 全局屏蔽 Obsidian 移动端「右滑调出左侧目录」手势 + iPadOS Apple Pencil (touchType === 'stylus') 拖选长句防原生滚屏劫持
    if (detectPlatform().isMobile) {
      on(window, 'touchstart', e => {
        const t = e.touches?.[0];
        if (!t) return;
        const target = e.target;
        // Apple Pencil 原生触控层识别：在正文/真题可读区内落笔即刻锁定防滚屏，保证跨行拖选长句不被 WebKit 劫持成竖滚
        if (t.touchType === 'stylus' && this.isInsideReadableArea(target, { allowOptionText: true })) {
          this.penTouchingReadable = true;
          this.setPenDraggingClass(true);
          this.globalTouchStart = null;
          return;
        }
        if (isDomElement(target) && target.closest('.workspace-drawer.mod-left')) {
          this.globalTouchStart = null;
          return;
        }
        this.globalTouchStart = { x: t.clientX, y: t.clientY, blockingDrawer: false };
      }, { capture: true, passive: true });

      on(window, 'touchmove', e => {
        const t = e.touches?.[0];
        if (this.swipeActive || this.penTouchingReadable || this.adjustingHandle || (t && t.touchType === 'stylus' && this.isInsideReadableArea(e.target, { allowOptionText: true }))) {
          e.stopImmediatePropagation();
          e.stopPropagation();
          if (e.cancelable) e.preventDefault();
          return;
        }
        if (!this.globalTouchStart || !t) return;
        const dx = t.clientX - this.globalTouchStart.x;
        const dy = Math.abs(t.clientY - this.globalTouchStart.y);
        // 只要出现向右横向滑动趋势，立即在 window 捕获层截断，彻底阻止 Obsidian 拉出左侧目录
        if (this.globalTouchStart.blockingDrawer || (dx > 8 && dx > dy * 0.9)) {
          this.globalTouchStart.blockingDrawer = true;
          e.stopImmediatePropagation();
          e.stopPropagation();
        }
      }, { capture: true, passive: false });

      on(window, 'touchend', e => {
        if (this.globalTouchStart?.blockingDrawer) {
          e.stopImmediatePropagation();
          e.stopPropagation();
        }
        this.globalTouchStart = null;
        if (!this.tapStart && !this.adjustingHandle) {
          this.setPenDraggingClass(false);
        }
      }, { capture: true, passive: true });

      on(window, 'touchcancel', () => {
        this.globalTouchStart = null;
        if (!this.tapStart && !this.adjustingHandle) {
          this.setPenDraggingClass(false);
        }
      }, { capture: true, passive: true });
    } else {
      // 桌面/非移动端仅在主动选句或手写笔落笔时拦截 touchmove
      on(document, 'touchmove', e => {
        if (this.swipeActive || this.penTouchingReadable || this.adjustingHandle) {
          e.stopPropagation();
          if (e.cancelable) e.preventDefault();
        }
      }, { capture: true, passive: false });
    }
    // 精读态或手写笔划选下从 DOM 事件层彻底拦截 Apple 原生框选与长按系统菜单，交由词屿自绘多行荧光高亮接管
    on(document, 'selectstart', e => {
      if ((this.penTouchingReadable || this.swipeActive || (this.readingLock && !this.penOnlyLock)) && this.isInsideReadableArea(e.target)) {
        e.preventDefault();
      }
    }, true);
    on(document, 'contextmenu', e => {
      if ((this.penTouchingReadable || (this.readingLock && !this.penOnlyLock)) && this.isInsideReadableArea(e.target)) {
        e.preventDefault();
      }
    }, true);
    on(document, 'focusin', e => this.handleFocusIn(e), true);
    on(document, 'selectionchange', () => this.handleSelectionChange(), { passive: true });
    // 当承载当前高亮/速览微卡的滚动容器发生滚动（含正文笔记滚动与听力原文自动跟随滚动）时，
    // 立即收起悬浮高亮框与速览微卡，防止它们静止漂浮在原位；同时不误清跨栏翻译时另一侧的 3.5 秒整句框
    on(window, 'scroll', e => {
      const target = e.target;
      if (isDomElement(target) && target.closest('.ciyu-pencil-peek, .ciyu-range-action-bar')) return;
      const origin = this.highlightOriginEl;
      if (origin && isDomNode(target)) {
        if (target.contains(origin) || !origin.isConnected) {
          this.hideWordHighlight();
          this.hidePeek();
          this.hideRangeBar();
        }
        return;
      }
      if (isDomElement(target) && target.closest('.ciyu-ui')) {
        if (this.peekEl?.isConnected || this.highlightEl?.isConnected || this.rangeBarEl?.isConnected) {
          this.hideWordHighlight();
          this.hidePeek();
          this.hideRangeBar();
        }
        return;
      }
      this.hideWordHighlight();
      this.hidePeek();
      this.hideRangeBar();
    }, { capture: true, passive: true });

    // iPadOS 横竖屏旋转或分栏拖宽时，立即清理旧坐标悬浮高亮与操作条，杜绝浮层漂移错位
    const handleViewportShift = () => {
      if (this.destroyed) return;
      this.hideWordHighlight();
      this.hidePeek();
      this.hideRangeBar();
      this.setPenDraggingClass(false);
    };
    on(window, 'resize', handleViewportShift, { passive: true });
    on(window, 'orientationchange', handleViewportShift, { passive: true });

    // 新切换笔记时自动保持精读态，避免打开新笔记又退回弹键盘模式
    try {
      const ref = this.plugin.app?.workspace?.on?.('active-leaf-change', () => {
        if (this.destroyed) return;
        this.syncEditorsInputMode();
        if (this.readingLock && !this.penOnlyLock) {
          this.enforcePreviewModeOnActiveNote();
        }
      });
      if (ref) {
        this._bound.push(() => {
          try { this.plugin.app?.workspace?.offref?.(ref); } catch {}
        });
      }
    } catch {}
  }

  destroy() {
    this.destroyed = true;
    this.clearHoverTimer();
    this.clearLongPressTimer();
    if (this.pendingMoveRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingMoveRaf);
      this.pendingMoveRaf = null;
    }
    this.pendingMovePoint = null;
    if (this.liveLookupTimer) {
      clearTimeout(this.liveLookupTimer);
      this.liveLookupTimer = null;
    }
    if (this.selectionTimer) {
      clearTimeout(this.selectionTimer);
      this.selectionTimer = null;
    }
    this.hideWordHighlight();
    this.hidePeek();
    this.hideRangeBar();
    this.hideDock();
    for (const off of this._bound) {
      try { off(); } catch {}
    }
    this._bound = [];
    this.restoreEditorsInputMode();
    this.setPenDraggingClass(false);
    if (typeof document !== 'undefined') {
      document.body?.classList.remove('ciyu-reading-lock-active');
    }
  }

  setPenDraggingClass(active) {
    if (typeof document === 'undefined') return;
    document.body?.classList?.toggle('ciyu-pen-dragging', Boolean(active));
  }

  isSidebarVisiblyOpen() {
    if (typeof document === 'undefined' || this.isCompactDrawerViewport()) return false;
    try {
      const sb = document.querySelector('.ciyu-sidebar');
      if (!sb || !sb.isConnected) return false;
      const rect = sb.getBoundingClientRect?.();
      return Boolean(rect && rect.width >= 200 && rect.height >= 200);
    } catch {
      return false;
    }
  }

  shouldBlockPointer(pointerType) {
    if (!this.readingLock) return false;
    if (this.penOnlyLock) return pointerType === 'pen';
    return true;
  }

  syncEditorsInputMode() {
    if (typeof document === 'undefined') return;
    const lockAll = this.readingLock && !this.penOnlyLock;
    document.querySelectorAll('.cm-content').forEach(el => {
      if (lockAll) {
        el.setAttribute('inputmode', 'none');
      } else {
        el.removeAttribute('inputmode');
      }
    });
  }

  restoreEditorsInputMode() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.cm-content[inputmode="none"]').forEach(el => {
      el.removeAttribute('inputmode');
    });
  }

  async setReadingLock(enabled, { silent = false, switchToSource = false } = {}) {
    this.readingLock = Boolean(enabled);
    this.applyReadingLockClass();
    this.syncEditorsInputMode();
    try {
      await this.plugin.commit(draft => {
        draft.settings.ipadReadingLock = this.readingLock;
      }, []);
    } catch {}

    if (this.readingLock) {
      if (!this.penOnlyLock) this.enforcePreviewModeOnActiveNote();
      this.blurVirtualKeyboard();
      if (!silent) {
        new Notice(
          this.penOnlyLock
            ? '精读锁已开启（仅锁笔尖）：Apple Pencil 查词不弹键盘，手指点可直接编辑。'
            : '精读锁已开启：单点查词不弹键盘，双击正文可随时切入编辑。',
          3600
        );
      }
    } else {
      this.hideDock();
      if (switchToSource) this.switchActiveNoteToEditMode();
      if (!silent) {
        new Notice('已切换至编辑模式：改完点顶栏「编辑 ✏️」可锁回精读态。', 2800);
      }
    }
    this.plugin.refresh?.(['lookup', 'settings']);
  }

  async setPenOnlyLock(enabled) {
    this.penOnlyLock = Boolean(enabled);
    this.syncEditorsInputMode();
    try {
      await this.plugin.commit(draft => {
        draft.settings.ipadPenOnlyLock = this.penOnlyLock;
      }, []);
    } catch {}
    if (this.penOnlyLock) {
      new Notice('已开启「仅锁笔尖」：Apple Pencil 只查词不弹键盘，手指点正文可直接编辑。', 3200);
    } else {
      if (this.readingLock) this.enforcePreviewModeOnActiveNote();
      new Notice('已关闭「仅锁笔尖」：精读锁开启时，手指与笔尖单点均不弹键盘（双击可编辑）。', 3200);
    }
    this.plugin.refresh?.(['lookup', 'settings']);
  }

  applyReadingLockClass() {
    if (typeof document === 'undefined') return;
    document.body?.classList.toggle('ciyu-reading-lock-active', this.readingLock && !this.penOnlyLock);
  }

  enforcePreviewModeOnActiveNote() {
    try {
      const leaf = this.plugin.app?.workspace?.getLeavesOfType?.('markdown')?.find(
        l => l === this.plugin.app.workspace.activeLeaf || l.view?.getMode?.() === 'source'
      );
      if (leaf?.getViewState && leaf?.setViewState) {
        const st = leaf.getViewState();
        if (st?.state?.mode !== 'preview') {
          void leaf.setViewState({ ...st, state: { ...(st.state || {}), mode: 'preview' } });
        }
      }
    } catch {}
  }

  switchActiveNoteToEditMode() {
    try {
      const leaf = this.plugin.app?.workspace?.getLeavesOfType?.('markdown')?.find(
        l => l === this.plugin.app.workspace.activeLeaf || l.view?.getMode?.() === 'preview'
      );
      if (leaf?.getViewState && leaf?.setViewState) {
        const st = leaf.getViewState();
        if (st?.state?.mode !== 'source') {
          void leaf.setViewState({
            ...st,
            state: { ...(st.state || {}), mode: 'source', source: false },
          }).then(() => {
            this.restoreEditorsInputMode();
            try { leaf.view?.editor?.focus?.(); } catch {}
          });
          return;
        }
      }
      this.restoreEditorsInputMode();
      try { leaf?.view?.editor?.focus?.(); } catch {}
    } catch {}
  }

  blurVirtualKeyboard() {
    try {
      const ae = /** @type {HTMLElement | null} */ (document.activeElement);
      if (ae && typeof ae.blur === 'function' && !ae.closest?.('.ciyu-ui')) {
        ae.blur();
      }
    } catch {}
  }

  isInsideReadableArea(target, { allowOptionText = false } = {}) {
    const el = target?.nodeType === 3 ? target.parentElement : target;
    if (!isDomElement(el)) return false;
    if (el.closest('.ciyu-pencil-peek, .ciyu-range-action-bar, .ciyu-ipad-dock-bar, .ciyu-apple-menu, .ciyu-modal-dialog, .ciyu-audio-bar')) {
      return false;
    }
    // 允许选项正文文本在拖动时选句，但不劫持其他普通交互按钮/输入框/链接/滑块
    if (el.closest('input, textarea, select, a, [role="slider"]')) return false;
    if (el.closest('button, [role="button"]')) {
      if (!(allowOptionText && el.closest('.ciyu-option-text'))) return false;
    }
    return Boolean(el.closest(READABLE_SCOPE_SELECTOR));
  }

  clearHoverTimer() {
    this._hoverSeq = (this._hoverSeq || 0) + 1;
    if (this.hoverTimer) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
  }

  clearLongPressTimer() {
    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  showWordHighlight(rect, anchorEl = null) {
    if (typeof document === 'undefined' || !rect || rect.width <= 0 || rect.height <= 0) {
      this.hideWordHighlight();
      return;
    }
    this.highlightOriginEl = anchorEl || this.highlightOriginEl;
    this.showRectsHighlight([rect]);
  }

  showRangeHighlight(range, { showHandles = false } = {}) {
    const anchor = range?.startContainer?.nodeType === 3
      ? range.startContainer.parentElement
      : (isDomElement(range?.startContainer) ? range.startContainer : null);
    if (anchor) this.highlightOriginEl = anchor;
    if (typeof document === 'undefined' || !range) {
      this.hideWordHighlight();
      return;
    }
    const rawRects = Array.from(range.getClientRects ? range.getClientRects() : [])
      .filter(r => r && r.width > 1 && r.height > 1);
    if (!rawRects.length) {
      const box = range.getBoundingClientRect?.();
      if (box && box.width > 1 && box.height > 1) {
        return this.showSeamlessLinesHighlight([box], showHandles);
      }
      this.hideWordHighlight();
      return null;
    }
    // 1. 按行合并同一行内的零碎 rect（保留每行真实的起点 left 和终点 right，绝不越过最后一个字）
    const sorted = [...rawRects].sort((a, b) => (a.top - b.top) || (a.left - b.left));
    const lines = [];
    for (const r of sorted) {
      const prev = lines[lines.length - 1];
      if (prev && Math.abs(r.top - prev.top) <= Math.max(8, Math.min(r.height, prev.height) * 0.55)) {
        prev.left = Math.min(prev.left, r.left);
        prev.top = Math.min(prev.top, r.top);
        prev.right = Math.max(prev.right, r.right);
        prev.bottom = Math.max(prev.bottom, r.bottom);
        prev.width = prev.right - prev.left;
        prev.height = prev.bottom - prev.top;
      } else {
        lines.push({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        });
      }
    }
    return this.showSeamlessLinesHighlight(lines, showHandles);
  }

  showRectsHighlight(rects, _isBlock = false, handleAnchors = null) {
    return this.showSeamlessLinesHighlight(rects, Boolean(handleAnchors));
  }

  syncHighlightAccent(layer) {
    if (!layer || typeof document === 'undefined') return;
    try {
      const uiRoot = document.querySelector('.ciyu-ui');
      const accent = uiRoot ? getComputedStyle(uiRoot).getPropertyValue('--ciyu-accent').trim() : '';
      if (accent) {
        layer.style.setProperty('--ciyu-accent', accent);
      } else {
        layer.style.removeProperty('--ciyu-accent');
      }
    } catch {}
  }

  showSeamlessLinesHighlight(lines, showHandles = false) {
    if (typeof document === 'undefined' || !lines.length) {
      this.hideWordHighlight();
      return null;
    }
    if (!this.highlightEl || !this.highlightEl.isConnected) {
      const layer = document.createElement('div');
      layer.className = 'ciyu-range-highlight-layer';
      layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
      this.highlightEl = layer;
    }
    this.syncHighlightAccent(this.highlightEl);

    const padX = 4;
    const padY = 2;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'ciyu-range-svg');
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    svg.setAttribute('width', String(vw));
    svg.setAttribute('height', String(vh));

    const aligned = lines
      .map(l => {
        if (!l) return null;
        const left = Number(l.left);
        const top = Number(l.top);
        const width = Number.isFinite(Number(l.width)) ? Number(l.width) : Number(l.right) - left;
        const height = Number.isFinite(Number(l.height)) ? Number(l.height) : Number(l.bottom) - top;
        const right = Number.isFinite(Number(l.right)) ? Number(l.right) : left + width;
        const bottom = Number.isFinite(Number(l.bottom)) ? Number(l.bottom) : top + height;
        if (
          !Number.isFinite(left) ||
          !Number.isFinite(top) ||
          !Number.isFinite(width) ||
          !Number.isFinite(height) ||
          width <= 0 ||
          height <= 0
        ) {
          return null;
        }
        return { left, top, right, bottom, width, height };
      })
      .filter(Boolean);
    if (!aligned.length) {
      this.hideWordHighlight();
      return null;
    }

    const buildRoundedOrthoPath = (rawPts, radius = 8) => {
      const pts = [];
      for (const p of rawPts) {
        const prev = pts[pts.length - 1];
        if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) {
          pts.push(p);
        }
      }
      if (pts.length > 1 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 0.5) {
        pts.pop();
      }
      if (pts.length < 3) return '';
      const n = pts.length;
      const cmds = [];
      for (let i = 0; i < n; i++) {
        const prev = pts[(i - 1 + n) % n];
        const curr = pts[i];
        const next = pts[(i + 1) % n];
        const dx1 = curr.x - prev.x;
        const dy1 = curr.y - prev.y;
        const len1 = Math.hypot(dx1, dy1);
        const dx2 = next.x - curr.x;
        const dy2 = next.y - curr.y;
        const len2 = Math.hypot(dx2, dy2);
        const r = Math.min(radius, len1 * 0.45, len2 * 0.45);
        const bx = len1 > 0 ? curr.x - (dx1 / len1) * r : curr.x;
        const by = len1 > 0 ? curr.y - (dy1 / len1) * r : curr.y;
        const ax = len2 > 0 ? curr.x + (dx2 / len2) * r : curr.x;
        const ay = len2 > 0 ? curr.y + (dy2 / len2) * r : curr.y;
        cmds.push(i === 0 ? `M ${bx.toFixed(1)} ${by.toFixed(1)}` : `L ${bx.toFixed(1)} ${by.toFixed(1)}`);
        cmds.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${ax.toFixed(1)} ${ay.toFixed(1)}`);
      }
      cmds.push('Z');
      return cmds.join(' ');
    };

    const appendPath = d => {
      if (!d) return;
      const pathEl = document.createElementNS(svgNS, 'path');
      pathEl.setAttribute('d', d);
      svg.appendChild(pathEl);
    };

    const appendRoundedRect = (rx0, ry0, rx1, ry1, radius = 8) => {
      const rectEl = document.createElementNS(svgNS, 'rect');
      rectEl.setAttribute('x', rx0.toFixed(1));
      rectEl.setAttribute('y', ry0.toFixed(1));
      rectEl.setAttribute('width', Math.max(2, rx1 - rx0).toFixed(1));
      rectEl.setAttribute('height', Math.max(4, ry1 - ry0).toFixed(1));
      rectEl.setAttribute('rx', String(radius));
      rectEl.setAttribute('ry', String(radius));
      svg.appendChild(rectEl);
    };

    // 按自然段空行拆分（若两行间垂直空隙大于行高的 65% 或 14px，则分块绘各自平直无锯齿外轮廓，保留段落呼吸感）
    const blocks = [[aligned[0]]];
    for (let i = 1; i < aligned.length; i++) {
      const prev = aligned[i - 1];
      const curr = aligned[i];
      const gapY = curr.top - prev.bottom;
      const splitThreshold = Math.max(14, Math.min(prev.height, curr.height) * 0.65);
      if (gapY > splitThreshold) {
        blocks.push([curr]);
      } else {
        blocks[blocks.length - 1].push(curr);
      }
    }

    // 跨段落统一主轴左右基准边（让多个连续自然段外边缘同样齐整如纸面印刷）
    const multiLineBlocks = blocks.filter(b => b.length >= 2);
    const sharedLeft = multiLineBlocks.length
      ? Math.max(0, Math.min(...multiLineBlocks.flatMap(b => b.slice(1).map(l => l.left))) - padX)
      : null;
    const sharedRight = multiLineBlocks.length
      ? Math.max(...multiLineBlocks.flatMap(b => b.slice(0, -1).map(l => l.right))) + padX
      : null;

    let startHandleX = Math.max(0, aligned[0].left - padX);
    let startHandleY = Math.max(0, aligned[0].top - padY);
    let endHandleX = aligned[aligned.length - 1].right + padX;
    let endHandleY = aligned[aligned.length - 1].bottom + padY;
    let minLeft = Infinity;
    let maxRight = -Infinity;
    let minTop = Infinity;
    let maxBottom = -Infinity;

    blocks.forEach((blk, bIdx) => {
      const first = blk[0];
      const last = blk[blk.length - 1];
      const yTop = Math.max(0, first.top - padY);
      const yBot = last.bottom + padY;

      if (blk.length === 1) {
        const bx0 = Math.max(0, first.left - padX);
        const bx1 = first.right + padX;
        appendRoundedRect(bx0, yTop, bx1, yBot, 8);
        if (bIdx === 0) { startHandleX = bx0; startHandleY = yTop; }
        if (bIdx === blocks.length - 1) { endHandleX = bx1; endHandleY = yBot; }
        minLeft = Math.min(minLeft, bx0);
        maxRight = Math.max(maxRight, bx1);
        minTop = Math.min(minTop, yTop);
        maxBottom = Math.max(maxBottom, yBot);
        return;
      }

      const blkLeft = Math.max(0, Math.min(...blk.slice(1).map(l => l.left), first.left) - padX);
      const blkRight = Math.max(...blk.slice(0, -1).map(l => l.right), last.right) + padX;
      const L = sharedLeft != null ? Math.min(sharedLeft, blkLeft) : blkLeft;
      const R = sharedRight != null ? Math.max(sharedRight, blkRight) : blkRight;

      let xStart = Math.max(0, first.left - padX);
      if (Math.abs(xStart - L) <= 10) xStart = L;
      let xEnd = last.right + padX;
      if (Math.abs(xEnd - R) <= 10) xEnd = R;

      const yRow1Split = (blk[0].bottom + blk[1].top) * 0.5;
      const yLastSplit = (blk[blk.length - 2].bottom + blk[blk.length - 1].top) * 0.5;

      if (bIdx === 0) { startHandleX = xStart; startHandleY = yTop; }
      if (bIdx === blocks.length - 1) { endHandleX = xEnd; endHandleY = yBot; }
      minLeft = Math.min(minLeft, L);
      maxRight = Math.max(maxRight, R);
      minTop = Math.min(minTop, yTop);
      maxBottom = Math.max(maxBottom, yBot);

      if (blk.length === 2 && xStart >= xEnd - 4) {
        appendRoundedRect(xStart, yTop, R, blk[0].bottom + padY, 8);
        appendRoundedRect(L, blk[1].top - padY, xEnd, yBot, 8);
      } else {
        const pts = [
          { x: xStart, y: yTop },
          { x: R, y: yTop },
        ];
        if (xEnd < R - 6 && yLastSplit > yTop + 4 && yLastSplit < yBot - 4) {
          pts.push({ x: R, y: yLastSplit });
          pts.push({ x: xEnd, y: yLastSplit });
          pts.push({ x: xEnd, y: yBot });
        } else {
          pts.push({ x: R, y: yBot });
        }
        pts.push({ x: L, y: yBot });
        if (xStart > L + 6 && yRow1Split > yTop + 4 && yRow1Split < yBot - 4) {
          pts.push({ x: L, y: yRow1Split });
          pts.push({ x: xStart, y: yRow1Split });
        }
        appendPath(buildRoundedOrthoPath(pts, 8));
      }
    });

    const frag = document.createDocumentFragment();
    frag.appendChild(svg);

    // 3. 精细框选起止微调手柄：精确锚定在首词左上角与末词右下角
    if (showHandles && this.activeRangeStartCaret && this.activeRangeEndCaret) {
      const makeHandle = (which, hx, hy) => {
        const h = document.createElement('div');
        h.className = `ciyu-range-handle ciyu-range-handle--${which}`;
        h.style.transform = `translate3d(${Math.round(hx)}px, ${Math.round(hy)}px, 0)`;
        h.addEventListener('pointerdown', ev => {
          ev.stopPropagation();
          ev.preventDefault();
          this.clearHighlightHold();
          this.hideRangeBar();
          this.adjustingHandle = which;
          this.penTouchingReadable = true;
        });
        return h;
      };
      frag.appendChild(makeHandle('start', startHandleX, startHandleY));
      frag.appendChild(makeHandle('end', endHandleX, endHandleY));
    }

    this.highlightEl.replaceChildren(frag);
    this.highlightEl.dataset.visible = 'true';
    return {
      startX: startHandleX,
      startY: startHandleY,
      endX: endHandleX,
      endY: endHandleY,
      left: minLeft,
      right: maxRight,
      top: minTop,
      bottom: maxBottom,
    };
  }

  clearHighlightHold() {
    this.highlightHoldUntil = 0;
    if (this.highlightHoldTimer) {
      clearTimeout(this.highlightHoldTimer);
      this.highlightHoldTimer = null;
    }
  }

  holdHighlightFor(ms = 3500) {
    this.clearHighlightHold();
    this.highlightHoldUntil = Date.now() + ms;
    this.highlightHoldTimer = setTimeout(() => {
      this.highlightHoldTimer = null;
      this.highlightHoldUntil = 0;
      this.hideWordHighlight();
    }, ms);
  }

  isCompactDrawerViewport() {
    if (typeof window === 'undefined') return false;
    return (window.innerWidth || 0) < 768 || Boolean(document.body?.classList?.contains('is-phone'));
  }

  clearAllOverlays() {
    this.hideWordHighlight();
    this.hidePeek();
    this.hideRangeBar();
    this.hideDock();
  }

  clearOverlaysOnLookup() {
    // 手机/窄屏抽屉会滑出盖住正文，查词瞬间必须立即清空正文高亮与浮条，避免蓝框浮在抽屉上
    if (this.isCompactDrawerViewport()) {
      this.clearAllOverlays();
    } else {
      this.hidePeek();
      this.hideRangeBar();
    }
  }

  hideWordHighlight() {
    this.clearHighlightHold();
    if (this.highlightEl) {
      delete this.highlightEl.dataset.visible;
      this.highlightEl.replaceChildren();
    }
  }

  handlePointerMove(e) {
    // 0. 正在拖动精细框选起止微调手柄：逐词实时扩展/收缩选区
    if (this.adjustingHandle && this.activeRangeStartCaret && this.activeRangeEndCaret) {
      if (e.cancelable) e.preventDefault();
      const caret = caretFromPoint(document, e.clientX, e.clientY);
      if (caret) {
        if (this.adjustingHandle === 'start') this.activeRangeStartCaret = caret;
        else this.activeRangeEndCaret = caret;
        const nextRange = buildExpandedWordRange(document, this.activeRangeStartCaret, this.activeRangeEndCaret);
        if (nextRange) {
          this.swipeRange = nextRange;
          this.showRangeHighlight(nextRange, { showHandles: true });
        }
      }
      return;
    }

    // 1. Apple Pencil / 鼠标 / 手指按下移动：
    //    - 手写笔（pen）：任意方向拖动 >= 6px 立即进入跨行长句荧光框选，彻底防误滚屏
    //    - 普通手指（touch）：纯竖向滑动让给原生滚屏，横向起手进入选句
    if (this.tapStart) {
      const dx = Math.abs(e.clientX - this.tapStart.x);
      const dy = Math.abs(e.clientY - this.tapStart.y);
      const isPen = this.tapStart.pointerType === 'pen';
      const isPenOrMouse = isPen || this.tapStart.pointerType === 'mouse';
      if (this.longPressTimer && Math.hypot(dx, dy) > 8) {
        this.clearLongPressTimer();
      }
      const canDragSelect = isPen || (this.readingLock && this.shouldBlockPointer(this.tapStart.pointerType));
      if (canDragSelect) {
        // 如果落笔点恰好在行首留白，在移动命中首个文本节点时懒锁定起点，保证顺手拖出整句
        if (!this.swipeStartCaret && Math.hypot(dx, dy) > 3) {
          this.swipeStartCaret = caretFromPoint(document, e.clientX, e.clientY);
        }
        if (!this.swipeActive && this.swipeStartCaret) {
          if (isPenOrMouse) {
            if (Math.hypot(dx, dy) >= 6) {
              this.swipeActive = true;
              this.clearLongPressTimer();
              this.hidePeek();
              this.setPenDraggingClass(true);
            }
          } else if (dy > 16 && dy >= dx * 1.15) {
            // 手指纯竖向滑动：交还给原生纵滚，绝不干扰
            this.swipeStartCaret = null;
          } else if (dx > 12 && dx > dy * 1.15) {
            // 手指横向起手后可自由斜向/跨行拖动框选一整句
            this.swipeActive = true;
            this.clearLongPressTimer();
          }
        }
        if (this.swipeActive && this.swipeStartCaret) {
          if (e.cancelable) e.preventDefault();
          const cx = e.clientX;
          const cy = e.clientY;
          const updateDragHighlight = () => {
            this.pendingMoveRaf = null;
            if (!this.swipeActive || !this.swipeStartCaret) return;
            const endCaret = caretFromPoint(document, cx, cy);
            const range = endCaret ? buildExpandedWordRange(document, this.swipeStartCaret, endCaret) : null;
            if (!range) return;
            this.swipeRange = range;
            try { window.getSelection()?.removeAllRanges?.(); } catch {}
            this.showRangeHighlight(range);
          };
          if (typeof requestAnimationFrame === 'function') {
            this.pendingMovePoint = { x: cx, y: cy };
            if (!this.pendingMoveRaf) {
              this.pendingMoveRaf = requestAnimationFrame(() => {
                const pt = this.pendingMovePoint;
                this.pendingMoveRaf = null;
                if (!pt || !this.swipeActive || !this.swipeStartCaret) return;
                const endCaret = caretFromPoint(document, pt.x, pt.y);
                const range = endCaret ? buildExpandedWordRange(document, this.swipeStartCaret, endCaret) : null;
                if (!range) return;
                this.swipeRange = range;
                try { window.getSelection()?.removeAllRanges?.(); } catch {}
                this.showRangeHighlight(range);
              });
            }
          } else {
            updateDragHighlight();
          }
          return;
        }
      }
    }
    // 2. Apple Pencil Pro / 2 悬停：实时单词高亮 + 300ms 速览微卡
    this.handlePenHover(e);
  }

  handlePenHover(e) {
    if (e.pointerType !== 'pen' || e.buttons !== 0) return;
    // 正在按住拖动或处于长句框选 3.5 秒保留期内，绝不抢占识别其他单个单词
    if (this.tapStart || this.swipeActive || this.penTouchingReadable || Date.now() < this.highlightHoldUntil) return;
    if (this.peekEl && isDomElement(e.target) && this.peekEl.contains(e.target)) {
      this.clearHoverTimer();
      return;
    }
    if (!this.isInsideReadableArea(e.target)) {
      this.clearHoverTimer();
      this.hideWordHighlight();
      this.hidePeek();
      return;
    }
    const dist = Math.hypot(e.clientX - this.lastHoverX, e.clientY - this.lastHoverY);
    if (dist > 4) {
      this.lastHoverX = e.clientX;
      this.lastHoverY = e.clientY;
      // 笔尖悬停即刻高亮当前英文单词（0ms 视觉反馈，不改 DOM、不重排）
      const instantHit = wordAndSentenceAtPoint(document, e.clientX, e.clientY);
      if (instantHit?.rect) {
        this.showWordHighlight(instantHit.rect, instantHit.anchorEl);
      } else {
        this.hideWordHighlight();
      }
      this.clearHoverTimer();
      const cx = e.clientX;
      const cy = e.clientY;
      const seq = ++this._hoverSeq;
      this.hoverTimer = setTimeout(() => {
        this.hoverTimer = null;
        void this.showPeekAt(cx, cy, seq);
      }, 280);
    }
  }

  async showPeekAt(clientX, clientY, seq) {
    const mySeq = typeof seq === 'number' ? seq : ++this._hoverSeq;
    const isStaleHover = (/** @type {any} */ anchorEl = null) =>
      this.destroyed ||
      mySeq !== this._hoverSeq ||
      Boolean(this.tapStart) ||
      Boolean(this.swipeActive) ||
      Boolean(this.penTouchingReadable) ||
      Date.now() < this.highlightHoldUntil ||
      Boolean(anchorEl && !anchorEl.isConnected);
    if (isStaleHover()) return;
    const hit = wordAndSentenceAtPoint(document, clientX, clientY);
    if (isStaleHover(hit?.anchorEl)) return;
    if (!hit) {
      this.hideWordHighlight();
      this.hidePeek();
      return;
    }
    if (hit.rect) this.showWordHighlight(hit.rect, hit.anchorEl);
    if (this.lastHoverWord === hit.word.toLowerCase() && this.peekEl?.isConnected) return;
    this.lastHoverWord = hit.word.toLowerCase();

    let phonetic = '';
    let meaning = '点击「详查」查看完整释义与词根';
    try {
      const dictHit = await this.plugin.dictionaries?.findAnyPack(hit.word, '');
      if (isStaleHover(hit.anchorEl)) return;
      if (dictHit?.entry) {
        phonetic = dictHit.entry.pronunciation || '';
        meaning = dictHit.entry.translation.split(/\r?\n/u).filter(Boolean).slice(0, 2).join('；');
      }
    } catch {}
    if (isStaleHover(hit.anchorEl)) return;

    this.renderPeekCard(hit, phonetic, meaning, clientX, clientY);
  }

  applyAccessibilityFlags(node) {
    const s = this.plugin && this.plugin.settings;
    if (s && (s.reduceTransparency || s.liquidGlass === false)) {
      node.classList.add('ciyu-reduced-transparency');
      node.dataset.reducedTransparency = 'true';
    }
    if (s && s.reducedMotion) {
      node.classList.add('ciyu-reduced-motion');
      node.dataset.reducedMotion = 'true';
    }
    const useSerif = (this.plugin?._serifPreview?.value ?? s?.englishSerif) !== false;
    node.setAttribute('data-ciyu-serif', useSerif ? 'true' : 'false');
  }

  renderPeekCard(hit, phonetic, meaning, clientX, clientY) {
    this.hidePeek();
    const card = document.createElement('div');
    card.className = 'ciyu-ui cyu ciyu-pencil-peek';
    if (document.body.classList.contains('theme-dark')) card.dataset.theme = 'dark';
    this.applyAccessibilityFlags(card);

    const head = document.createElement('div');
    head.className = 'ciyu-pencil-peek-head';
    const wordEl = document.createElement('strong');
    wordEl.className = 'ciyu-pencil-peek-word';
    wordEl.textContent = hit.word;
    head.appendChild(wordEl);
    const formattedPhonetic = formatPhoneticDisplay(phonetic);
    if (formattedPhonetic) {
      const phEl = document.createElement('span');
      phEl.className = 'ciyu-pencil-peek-ph';
      phEl.textContent = formattedPhonetic;
      head.appendChild(phEl);
    }

    const body = document.createElement('div');
    body.className = 'ciyu-pencil-peek-meaning';
    body.textContent = meaning;

    const actions = document.createElement('div');
    actions.className = 'ciyu-pencil-peek-actions';

    const archiveBtn = document.createElement('button');
    archiveBtn.type = 'button';
    archiveBtn.className = 'ciyu-mini-btn ciyu-mini-btn--accent';
    archiveBtn.textContent = '归档今日';
    archiveBtn.addEventListener('click', async e => {
      e.stopPropagation();
      try {
        await this.plugin.saveToToday?.(
          entryFields({ term: hit.word, translation: meaning, pronunciation: phonetic, context: hit.sentence })
        );
        new Notice(`已归档今日：${hit.word}`, 2200);
      } catch {}
      this.hidePeek();
      this.hideWordHighlight();
    });

    const lookupBtn = document.createElement('button');
    lookupBtn.type = 'button';
    lookupBtn.className = 'ciyu-mini-btn';
    lookupBtn.textContent = '详查';
    lookupBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.hidePeek();
      this.hideWordHighlight();
      void this.plugin.lookupFromSelection?.(hit.word, hit.sentence);
    });

    const sentenceBtn = document.createElement('button');
    sentenceBtn.type = 'button';
    sentenceBtn.className = 'ciyu-mini-btn';
    sentenceBtn.textContent = '整句';
    sentenceBtn.title = '一键扩选所在完整句子';
    sentenceBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.hidePeek();
      const sRange = buildSentenceRangeFromHit(document, hit);
      if (sRange) {
        this.commitSweptRange(sRange, 'mouse', { immediateLookup: true });
      } else if (hit.sentence) {
        this.hideWordHighlight();
        void this.plugin.lookupFromSelection?.(hit.sentence, hit.sentence);
      }
    });

    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'ciyu-mini-btn';
    speakBtn.textContent = '朗读';
    speakBtn.addEventListener('click', e => {
      e.stopPropagation();
      void this.plugin.speak?.(hit.word);
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ciyu-mini-btn';
    saveBtn.textContent = '生词本';
    saveBtn.addEventListener('click', async e => {
      e.stopPropagation();
      try {
        await this.plugin.addCard(
          entryFields({ term: hit.word, translation: meaning, pronunciation: phonetic, context: hit.sentence }),
          ''
        );
        new Notice(`已加入生词本：${hit.word}`, 2400);
      } catch {}
      this.hidePeek();
      this.hideWordHighlight();
    });

    actions.append(archiveBtn, lookupBtn, sentenceBtn, speakBtn, saveBtn);
    card.append(head, body, actions);
    document.body.appendChild(card);

    const anchor = hit.rect || { left: clientX, top: clientY, bottom: clientY + 18, width: 0 };
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    // 实测卡片真实宽高后再定位，保证与原单词上下严格保留 14px 呼吸间距，绝不遮盖原词
    const cardRect = card.getBoundingClientRect();
    const cardW = Math.ceil(cardRect.width || Math.min(280, vw - 24));
    const cardH = Math.ceil(cardRect.height || 140);
    const gap = 14;
    const centeredLeft = anchor.left + (anchor.width || 0) * 0.5 - cardW * 0.5;
    const left = Math.max(12, Math.min(vw - cardW - 12, centeredLeft));

    let top;
    if (anchor.top - cardH - gap >= 12) {
      top = anchor.top - cardH - gap;
    } else if (anchor.bottom + gap + cardH <= vh - 12) {
      top = anchor.bottom + gap;
    } else {
      top = anchor.top >= vh - anchor.bottom
        ? Math.max(12, anchor.top - cardH - gap)
        : Math.min(vh - cardH - 12, anchor.bottom + gap);
    }

    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    this.peekEl = card;
  }

  hidePeek() {
    this._hoverSeq = (this._hoverSeq || 0) + 1;
    this.lastHoverWord = '';
    if (this.peekEl) {
      this.peekEl.remove();
      this.peekEl = null;
    }
  }

  showRangeActionBar(text, para, bounds) {
    this.hideRangeBar();
    if (typeof document === 'undefined' || !text) return;

    const isSentence = text.includes('\n') || text.split(/\s+/u).length >= 3 || /[.!?]/u.test(text);
    const bar = document.createElement('div');
    bar.className = 'ciyu-ui cyu ciyu-range-action-bar';
    if (document.body.classList.contains('theme-dark')) bar.dataset.theme = 'dark';
    this.applyAccessibilityFlags(bar);
    bar.addEventListener('pointerdown', ev => ev.stopPropagation());

    const lookupBtn = document.createElement('button');
    lookupBtn.type = 'button';
    lookupBtn.className = 'ciyu-mini-btn ciyu-mini-btn--accent';
    lookupBtn.textContent = isSentence ? '翻译整句' : '查词';
    lookupBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      this.hideRangeBar();
      if (this.isCompactDrawerViewport()) {
        this.hideWordHighlight();
      } else {
        this.holdHighlightFor(3800);
      }
      void this.plugin.lookupFromSelection?.(text, para);
    });

    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'ciyu-mini-btn';
    speakBtn.textContent = '朗读';
    speakBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      void this.plugin.speak?.(text);
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'ciyu-mini-btn';
    copyBtn.textContent = '复制';
    copyBtn.addEventListener('click', async ev => {
      ev.stopPropagation();
      try {
        await navigator.clipboard?.writeText?.(text);
        new Notice('已复制选区文本', 1800);
      } catch {}
      this.hideRangeBar();
      this.hideWordHighlight();
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ciyu-range-action-close';
    closeBtn.setAttribute('aria-label', '取消框选');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      this.hideRangeBar();
      this.hideWordHighlight();
    });

    bar.append(lookupBtn, speakBtn, copyBtn, closeBtn);
    document.body.appendChild(bar);

    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const rect = bar.getBoundingClientRect();
    const barW = Math.ceil(rect.width || 228);
    const barH = Math.ceil(rect.height || 38);
    const gap = 14;

    const anchorCenterX = bounds ? (bounds.left + bounds.right) * 0.5 : vw * 0.5;
    const left = Math.max(12, Math.min(vw - barW - 12, anchorCenterX - barW * 0.5));
    let top = vh - barH - 20;
    if (bounds) {
      if (bounds.bottom + gap + barH <= vh - 12) {
        top = bounds.bottom + gap;
      } else if (bounds.top - barH - gap >= 12) {
        top = bounds.top - barH - gap;
      } else {
        top = Math.max(12, Math.min(vh - barH - 12, bounds.bottom + gap));
      }
    }

    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
    this.rangeBarEl = bar;
  }

  hideRangeBar() {
    if (this.rangeBarEl) {
      this.rangeBarEl.remove();
      this.rangeBarEl = null;
    }
  }

  handlePointerDown(e) {
    this.clearHoverTimer();
    this.clearLongPressTimer();
    if (this.liveLookupTimer) {
      clearTimeout(this.liveLookupTimer);
      this.liveLookupTimer = null;
    }
    this.longPressTriggered = false;
    const targetEl = isDomElement(e.target) ? e.target : (e.target?.nodeType === 3 ? e.target.parentElement : null);
    if (targetEl && targetEl.closest('.ciyu-range-action-bar, .ciyu-range-handle')) {
      return;
    }
    if (this.rangeBarEl) {
      this.hideRangeBar();
      this.hideWordHighlight();
    }
    if (this.peekEl && !(targetEl && this.peekEl.contains(targetEl))) {
      this.hidePeek();
      this.hideWordHighlight();
    }
    // 只要在词屿侧栏/手机抽屉内交互，且之前有正文残留的蓝框高亮，立刻收起避免盖住词屿界面
    if (targetEl && targetEl.closest('.ciyu-sidebar, .workspace-drawer.mod-right')) {
      this.hideWordHighlight();
    }

    const isPen = e.pointerType === 'pen';
    // Apple Pencil 在笔记或真题可读区始终生效（即使已解开精读锁方便手指打字，笔尖依然可点词单选 + 拖动选长句）
    if (!isPen && !this.readingLock) return;
    if (!this.isInsideReadableArea(e.target, { allowOptionText: isPen })) return;

    const cmEl = targetEl ? targetEl.closest('.cm-content') : null;
    if (!isPen && !this.shouldBlockPointer(e.pointerType)) {
      // 「仅锁笔尖」模式下，手指点击直接放行编辑并允许弹键盘
      if (cmEl) cmEl.removeAttribute('inputmode');
      return;
    }

    // 在 WebKit 聚焦前同步设置 inputmode="none"，从根源杜绝 Apple Pencil 触发软键盘闪烁或 Scribble 误编辑
    if (cmEl) {
      if (!this.readingLock) this.penTempLockedCm = cmEl;
      cmEl.setAttribute('inputmode', 'none');
    }
    const tappedOptionButton = Boolean(targetEl && targetEl.closest('button, [role="button"]'));
    if (isPen && !tappedOptionButton && e.cancelable) {
      e.preventDefault();
    }
    const cx = e.clientX;
    const cy = e.clientY;
    this.tapStart = {
      x: cx,
      y: cy,
      time: Date.now(),
      target: e.target,
      pointerType: e.pointerType,
      tappedOptionButton,
    };
    this.penTouchingReadable = isPen;
    if (isPen) this.setPenDraggingClass(true);
    this.swipeActive = false;
    this.swipeRange = null;
    this.swipeStartCaret = caretFromPoint(document, cx, cy);
    this.clearHighlightHold();
    // 普通手写笔（无悬停）& 纯手指：按住单词 380ms 自动高亮并浮出同款离线速览微卡
    if (!tappedOptionButton) {
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = null;
        if (!this.tapStart || this.swipeActive) return;
        this.longPressTriggered = true;
        this.blurVirtualKeyboard();
        void this.showPeekAt(cx, cy);
      }, 380);
    }
    if (targetEl && targetEl.closest('.cm-content, .markdown-source-view')) {
      this.blurVirtualKeyboard();
    }
  }

  commitSweptRange(sweptRange, pointerType, { immediateLookup = false } = {}) {
    if (this.liveLookupTimer) {
      clearTimeout(this.liveLookupTimer);
      this.liveLookupTimer = null;
    }
    this.lastLiveWord = '';
    const sweptText = extractRangeTextWithBreaks(sweptRange);
    if (sweptText && sweptText.length <= 20000 && /[A-Za-z\u4e00-\u9fff]/u.test(sweptText)) {
      const containerEl = sweptRange.commonAncestorContainer?.nodeType === 3
        ? sweptRange.commonAncestorContainer.parentElement
        : sweptRange.commonAncestorContainer;
      const para = (containerEl?.textContent || sweptText).replace(/\s+/gu, ' ').trim().slice(0, 420);
      this.activeRangeStartCaret = { node: sweptRange.startContainer, offset: sweptRange.startOffset };
      this.activeRangeEndCaret = { node: sweptRange.endContainer, offset: sweptRange.endOffset };
      this.blurVirtualKeyboard();
      const bounds = this.showRangeHighlight(sweptRange, { showHandles: true });
      this.hideDock();
      // iPad 分栏常驻侧栏时，手写笔拖完长句松手立刻在侧栏开始翻译，同时保留荧光高亮、起止微调手柄与操作条
      const autoTranslateSplit = pointerType === 'pen' && this.isSidebarVisiblyOpen();
      if (immediateLookup) {
        this.hideRangeBar();
        if (this.isCompactDrawerViewport()) {
          this.hideWordHighlight();
        } else {
          this.holdHighlightFor(4500);
        }
        void this.plugin.lookupFromSelection?.(sweptText, para);
      } else {
        this.clearHighlightHold();
        this.showRangeActionBar(sweptText, para, bounds);
        if (autoTranslateSplit) {
          void this.plugin.lookupFromSelection?.(sweptText, para);
        }
      }
    } else {
      this.hideRangeBar();
      this.hideWordHighlight();
    }
  }

  restorePenTempCm() {
    if (this.penTempLockedCm && !this.readingLock) {
      try { this.penTempLockedCm.removeAttribute('inputmode'); } catch {}
    }
    this.penTempLockedCm = null;
  }

  handlePointerCancel() {
    this.clearLongPressTimer();
    if (this.pendingMoveRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingMoveRaf);
      this.pendingMoveRaf = null;
    }
    const wasSwiping = this.swipeActive;
    const sweptRange = this.swipeRange;
    const pointerType = this.tapStart?.pointerType || 'touch';
    this.penTouchingReadable = false;
    this.setPenDraggingClass(false);
    this.restorePenTempCm();
    this.swipeActive = false;
    this.swipeStartCaret = null;
    this.swipeRange = null;
    this.tapStart = null;
    // 即使系统触发了 pointercancel，若已经框选出有效句子仍自动落定高亮与翻译条
    if (wasSwiping && sweptRange) {
      this.commitSweptRange(sweptRange, pointerType);
    }
  }

  handlePointerUp(e) {
    this.clearLongPressTimer();
    if (this.pendingMoveRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingMoveRaf);
      this.pendingMoveRaf = null;
    }
    if (this.adjustingHandle) {
      let adjusted = this.swipeRange;
      if (this.activeRangeStartCaret && this.activeRangeEndCaret) {
        const finalCaret = caretFromPoint(document, e.clientX, e.clientY);
        if (finalCaret) {
          if (this.adjustingHandle === 'start') this.activeRangeStartCaret = finalCaret;
          else this.activeRangeEndCaret = finalCaret;
          const next = buildExpandedWordRange(document, this.activeRangeStartCaret, this.activeRangeEndCaret);
          if (next) adjusted = next;
        }
      }
      this.adjustingHandle = null;
      this.penTouchingReadable = false;
      this.setPenDraggingClass(false);
      this.swipeRange = null;
      if (adjusted) this.commitSweptRange(adjusted, e.pointerType);
      return;
    }
    const wasSwiping = this.swipeActive;
    let sweptRange = this.swipeRange;
    // 笔尖疾速划句松手时同步补算落点，避免 rAF 尚未执行导致截尾或丢选区
    if (wasSwiping && this.swipeStartCaret) {
      const endPt = Number.isFinite(e.clientX) && Number.isFinite(e.clientY)
        ? { x: e.clientX, y: e.clientY }
        : this.pendingMovePoint;
      if (endPt) {
        const endCaret = caretFromPoint(document, endPt.x, endPt.y);
        const finalRange = endCaret ? buildExpandedWordRange(document, this.swipeStartCaret, endCaret) : null;
        if (finalRange) sweptRange = finalRange;
      }
    }
    this.pendingMovePoint = null;
    this.penTouchingReadable = false;
    this.setPenDraggingClass(false);
    this.restorePenTempCm();
    this.swipeActive = false;
    this.swipeStartCaret = null;
    this.swipeRange = null;

    if (!this.tapStart) return;
    const start = this.tapStart;
    this.tapStart = null;
    const isPen = start.pointerType === 'pen';
    if (!isPen && !this.readingLock) return;

    if (wasSwiping && sweptRange) {
      this.commitSweptRange(sweptRange, start.pointerType);
      return;
    }

    if (this.longPressTriggered) {
      this.longPressTriggered = false;
      return;
    }
    if (!isPen && !this.shouldBlockPointer(start.pointerType)) return;
    if (start.tappedOptionButton) return;

    const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    const elapsed = Date.now() - start.time;
    if (moved < 10 && elapsed < 420) {
      const now = Date.now();
      const prev = this.lastTap;
      // 双击笔记正文解锁编辑仅对「手指」生效，绝不因 Apple Pencil 连续点查两个相邻单词误切编辑弹键盘
      const tappedEditableNote = Boolean(
        !isPen
        && isDomElement(start.target)
        && start.target.closest('.cm-content, .markdown-preview-view, .markdown-reading-view')
        && !start.target.closest('.ciyu-segment-en, .ciyu-option-text, .ciyu-ui')
      );
      if (
        tappedEditableNote
        && prev
        && now - prev.time < 380
        && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 32
      ) {
        this.lastTap = null;
        this.hideWordHighlight();
        this.hidePeek();
        this.hideDock();
        void this.setReadingLock(false, { switchToSource: true });
        return;
      }

      this.lastTap = { x: e.clientX, y: e.clientY, time: now };
      if (isPen) {
        // Apple Pencil 轻点单个单词：清除残留原生选区，立即高亮单字并弹出速览卡（iPad 分栏下同步直查侧栏）
        try { window.getSelection()?.removeAllRanges?.(); } catch {}
        const hit = wordAndSentenceAtPoint(document, e.clientX, e.clientY);
        if (hit) {
          this.blurVirtualKeyboard();
          this.hideDock();
          this.lastHoverWord = '';
          this.activeRangeStartCaret = { node: hit.node, offset: hit.wordStart };
          this.activeRangeEndCaret = { node: hit.node, offset: hit.wordEnd };
          void this.showPeekAt(e.clientX, e.clientY);
          if (this.isSidebarVisiblyOpen()) {
            void this.plugin.lookupFromSelection?.(hit.word, hit.sentence);
          }
        } else {
          this.hideWordHighlight();
          this.hidePeek();
        }
        return;
      }

      const sel = window.getSelection()?.toString()?.trim() || '';
      if (!sel) {
        const hit = wordAndSentenceAtPoint(document, e.clientX, e.clientY);
        if (hit) {
          this.blurVirtualKeyboard();
          this.hideDock();
          // 普通手指：轻点单词直接 0ms 浮出离线速览微卡（音标+释义+归档今日/详查/朗读/生词本）
          this.lastHoverWord = '';
          void this.showPeekAt(e.clientX, e.clientY);
        } else {
          this.hideWordHighlight();
          this.hidePeek();
        }
      }
    }
  }

  handleFocusIn(e) {
    if (!this.readingLock || this.penOnlyLock) return;
    const target = e.target;
    if (!isDomElement(target)) return;
    if (target.closest('.ciyu-ui')) return;
    if (target.closest('.cm-content, .markdown-source-view, .inline-title')) {
      try { target.blur?.(); } catch {}
    }
  }

  handleSelectionChange() {
    if (!detectPlatform().isMobile && !this.readingLock) return;
    if (this.selectionTimer) clearTimeout(this.selectionTimer);
    this.selectionTimer = setTimeout(() => {
      this.selectionTimer = null;
      const sel = window.getSelection();
      const raw = (sel?.toString() || '')
        .replace(/\r\n?/gu, '\n')
        .replace(/[ \t]+\n/gu, '\n')
        .replace(/\n[ \t]+/gu, '\n')
        .replace(/\n{3,}/gu, '\n\n')
        .replace(/[ \t]{2,}/gu, ' ')
        .trim();
      if (!raw || !/[A-Za-z]/u.test(raw)) {
        if (!this.readingLock) this.hideDock();
        return;
      }
      const anchorNode = sel?.anchorNode;
      const el = anchorNode?.nodeType === 3 ? anchorNode.parentElement : anchorNode;
      if (!this.isInsideReadableArea(el)) return;
      const para = (el?.textContent || raw).replace(/\s+/gu, ' ').trim().slice(0, 260);
      this.showDockFor(raw, para);
    }, 150);
  }

  showDockFor(text, sentence) {
    this.hideDock();
    const isSentence = text.split(/\s+/u).length >= 4 || /[.!?]/u.test(text);
    const bar = document.createElement('div');
    bar.className = 'ciyu-ui cyu ciyu-ipad-dock-bar';
    if (document.body.classList.contains('theme-dark')) bar.dataset.theme = 'dark';
    this.applyAccessibilityFlags(bar);

    const preview = document.createElement('span');
    preview.className = 'ciyu-ipad-dock-text';
    const previewOneLine = text.replace(/\s+/gu, ' ').trim();
    preview.textContent = previewOneLine.length > 36 ? previewOneLine.slice(0, 36) + '…' : previewOneLine;

    const lookupBtn = document.createElement('button');
    lookupBtn.type = 'button';
    lookupBtn.className = 'ciyu-btn ciyu-btn--primary ciyu-btn--sm';
    lookupBtn.textContent = isSentence ? '翻译整句' : '查词';
    lookupBtn.addEventListener('click', () => {
      this.hideDock();
      void this.plugin.lookupFromSelection?.(text, sentence);
    });

    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'ciyu-btn ciyu-btn--glass ciyu-btn--sm';
    speakBtn.textContent = '朗读';
    speakBtn.addEventListener('click', () => void this.plugin.speak?.(text));

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ciyu-icon-btn';
    closeBtn.setAttribute('aria-label', '关闭查词条');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.hideDock());

    bar.append(preview, lookupBtn, speakBtn, closeBtn);
    document.body.appendChild(bar);
    this.dockEl = bar;
  }

  hideDock() {
    if (this.dockEl) {
      this.dockEl.remove();
      this.dockEl = null;
    }
  }
}

// ---------- 右侧边栏常驻固定 + 触控拖宽辅助 ----------
function applySavedRightSidebarWidth(app, widthPx) {
  if (typeof document === 'undefined' || !Number.isFinite(widthPx) || widthPx < 240) return;
  const maxW = Math.max(320, Math.round((window.innerWidth || 1024) * 0.65));
  const clamped = Math.max(240, Math.min(maxW, Math.round(widthPx)));
  try {
    const rightSplit = app?.workspace?.rightSplit;
    if (rightSplit?.setSize) rightSplit.setSize(clamped);
    const el = rightSplit?.containerEl
      || document.querySelector('.workspace-split.mod-right-split, .workspace-drawer.mod-right');
    if (el) {
      el.style.width = `${clamped}px`;
      el.style.flexBasis = `${clamped}px`;
    }
  } catch {}
}
