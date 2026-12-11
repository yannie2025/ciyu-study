/**
 * 词屿 (Ciyu) 统一键盘治理中心（单一事实源）
 * 统一处理：
 * 1. IME 输入法组词态拦截（防止中文/日文选词误触发单键快捷键）
 * 2. 可编辑控件拦截（含 Obsidian CodeMirror `.cm-content`）
 * 3. 顶层弹层/菜单/划词浮窗阻塞判定（防止底层视图捕获阶段抢键）
 * 4. 焦点归属判定（绝不劫持左侧 Obsidian 笔记阅读模式、PDF、白板）
 * 5. macOS Option+字母物理键码归一化（修复 Option+A/S/I/R/P 产出 å/ß/Dead/®/π 失效）
 * 6. 顶层浮窗 Escape 逐层消费（按一次 Esc 仅关闭最顶层）
 */

export const CIYU_OVERLAY_SELECTOR = [
  '.modal-container',
  '.ciyu-modal-backdrop',
  '.ciyu-rings-modal-backdrop',
  '.ciyu-cn-popover-backdrop',
  '.ciyu-cn-popover',
  '.ciyu-og-fs-backdrop',
  '.ciyu-mindmap-fs-overlay',
  '.ciyu-apple-menu',
  '.ciyu-shortcuts-overlay',
  '.ciyu-palette-overlay',
  '.ciyu-selection-host',
  '.ciyu-popover-shell',
  '.ciyu-inline-peek-bubble',
  '.ciyu-incidental-popover',
  '.ciyu-alt-peek-card',
  '[role="dialog"][aria-modal="true"]',
].join(', ');

export const CIYU_UPPER_POPOVER_OVERLAY_SELECTOR = [
  '.modal-container',
  '.ciyu-modal-backdrop',
  '.ciyu-rings-modal-backdrop',
  '.ciyu-cn-popover-backdrop',
  '.ciyu-cn-popover',
  '.ciyu-og-fs-backdrop',
  '.ciyu-mindmap-fs-overlay',
  '.ciyu-apple-menu',
  '.ciyu-shortcuts-overlay',
  '.ciyu-palette-overlay',
  '.ciyu-inline-peek-bubble',
  '.ciyu-incidental-popover',
  '.ciyu-alt-peek-card',
  '[role="dialog"][aria-modal="true"]',
].join(', ');

/**
 * 解析当前应承载弹层的目标 Document（兼容 Obsidian 双屏 Popout 独立窗口）。
 */
export function resolveTargetDocument(anchor?: Element | null): Document {
  if (anchor?.ownerDocument) return anchor.ownerDocument;
  const win =
    typeof window !== 'undefined'
      ? (window as Window & { activeDocument?: Document })
      : null;
  return win?.activeDocument ?? document;
}

export function isImeComposing(e: KeyboardEvent): boolean {
  return Boolean(e.isComposing || e.keyCode === 229);
}

export function isEditableTarget(el: Element | null | undefined): boolean {
  if (!el) return false;
  const h = el as HTMLElement;
  const tag = h.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (h.isContentEditable) return true;
  if (
    typeof h.closest === 'function' &&
    h.closest('.cm-content, [contenteditable="true"]')
  ) {
    return true;
  }
  return false;
}

/**
 * 检测文档中是否存在比当前面板更高层级的弹窗、菜单、划词浮窗或微气泡。
 * 自动忽略 `[hidden]` 容器，并支持跳过自身所在浮层节点。
 */
export function hasBlockingOverlay(
  doc: Document | null | undefined,
  ignoreInside?: Element | null,
  selector: string = CIYU_OVERLAY_SELECTOR
): boolean {
  if (!doc || typeof doc.querySelectorAll !== 'function') return false;
  const nodes = doc.querySelectorAll<HTMLElement>(selector);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node || !node.isConnected || node.hidden) continue;
    if (typeof node.closest === 'function' && node.closest('[hidden]')) continue;
    if (
      ignoreInside &&
      (node === ignoreInside || node.contains(ignoreInside) || ignoreInside.contains(node))
    ) {
      continue;
    }
    return true;
  }
  return false;
}

/**
 * 判断当前键盘焦点是否归属目标词屿面板（防止劫持外部 Obsidian 笔记/PDF/白板）。
 * - 焦点在 root 内部 → true
 * - 焦点在同屏另一个 `.ciyu-ui` 面板内 → 由 allowPeerCiyu 决定
 * - 焦点在 document.body / documentElement → 由 allowBodyFallback 决定
 * - 焦点在外部 Obsidian 笔记/PDF/Canvas/其他插件面板 → false
 */
export function isFocusInScope(
  root: HTMLElement,
  activeEl: Element | null | undefined,
  options?: { allowBodyFallback?: boolean; allowPeerCiyu?: boolean }
): boolean {
  const allowBody = options?.allowBodyFallback ?? true;
  const allowPeer = options?.allowPeerCiyu ?? false;
  const doc = root.ownerDocument;
  if (!activeEl || activeEl === doc?.body || activeEl === doc?.documentElement) {
    return allowBody;
  }
  if (root.contains(activeEl)) return true;
  if (
    allowPeer &&
    typeof (activeEl as HTMLElement).closest === 'function' &&
    Boolean((activeEl as HTMLElement).closest('.ciyu-ui'))
  ) {
    return true;
  }
  return false;
}

/**
 * 判断同屏中是否存在另一个处于可见态的互斥词屿主视图（如精听/复习/错题重测）。
 */
export function isVisiblePeerPresent(
  doc: Document | null | undefined,
  selfRoot: HTMLElement,
  selector: string
): boolean {
  if (!doc || typeof doc.querySelectorAll !== 'function') return false;
  const peers = doc.querySelectorAll<HTMLElement>(selector);
  for (let i = 0; i < peers.length; i++) {
    const p = peers[i];
    if (!p || !p.isConnected || p.hidden || p === selfRoot || selfRoot.contains(p) || p.contains(selfRoot)) {
      continue;
    }
    if (typeof p.closest === 'function' && p.closest('[hidden]')) continue;
    const r = typeof p.getBoundingClientRect === 'function' ? p.getBoundingClientRect() : null;
    if (!r || (r.width > 0 && r.height > 0)) return true;
  }
  return false;
}

/**
 * 归一化单字母快捷键：
 * macOS 上 Option+A/S/I/R/P 会把 e.key 变成 å/ß/Dead/®/π，此时按物理键码 e.code（KeyA..KeyZ）还原。
 */
export function resolveShortcutLetter(e: KeyboardEvent): string {
  if (e.altKey && typeof e.code === 'string' && /^Key[A-Z]$/.test(e.code)) {
    return e.code.slice(3).toLowerCase();
  }
  return typeof e.key === 'string' ? e.key.toLowerCase() : '';
}

/**
 * 顶层浮窗/菜单消费 Escape：同时阻断同节点捕获兄弟监听与冒泡，确保按一次 Esc 仅关闭最顶层。
 */
export function consumeEscapeEvent(e: KeyboardEvent): void {
  e.preventDefault?.();
  e.stopPropagation?.();
  e.stopImmediatePropagation?.();
}
