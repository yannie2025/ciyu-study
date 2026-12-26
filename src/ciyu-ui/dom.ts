/**
 * 轻量级 DOM 辅助工具，保持语义 HTML 清晰且避免 XSS。
 */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const resolvedClass =
    className &&
    /(?:^|\s)ciyu-ui(?:\s|$)/.test(className) &&
    !/(?:^|\s)cyu(?:\s|$)/.test(className)
      ? `${className} cyu`
      : className;
  const maybeCreateEl =
    typeof window !== 'undefined'
      ? (window as Window & { createEl?: (t: K, o?: { cls?: string; text?: string }) => HTMLElementTagNameMap[K] }).createEl
      : undefined;
  if (typeof maybeCreateEl === 'function') {
    return maybeCreateEl(tag, { cls: resolvedClass, text });
  }
  const node = document.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
  if (resolvedClass) node.className = resolvedClass;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>
): SVGElementTagNameMap[K] {
  const maybeCreateSvg =
    typeof window !== 'undefined'
      ? (window as Window & { createSvg?: (t: K, o?: { attr?: Record<string, string> }) => SVGElementTagNameMap[K] }).createSvg
      : undefined;
  if (typeof maybeCreateSvg === 'function') {
    return maybeCreateSvg(tag, attrs ? { attr: attrs } : undefined);
  }
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
  }
  return node;
}

const VAULT_STORAGE_FALLBACK = new Map<string, string>();

type ObsidianStorageApp = {
  loadLocalStorage?: (key: string) => unknown;
  saveLocalStorage?: (key: string, value: unknown) => void;
};

function getObsidianStorageApp(): ObsidianStorageApp | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as Window & { app?: ObsidianStorageApp }).app;
}

export function readVaultStorage(key: string): string | null {
  try {
    const app = getObsidianStorageApp();
    if (typeof app?.loadLocalStorage === 'function') {
      const value = app.loadLocalStorage(key);
      return typeof value === 'string' ? value : null;
    }
  } catch {
    return VAULT_STORAGE_FALLBACK.get(key) ?? null;
  }
  return VAULT_STORAGE_FALLBACK.get(key) ?? null;
}

export function writeVaultStorage(key: string, value: string | null): void {
  if (value === null) VAULT_STORAGE_FALLBACK.delete(key);
  else VAULT_STORAGE_FALLBACK.set(key, value);
  try {
    const app = getObsidianStorageApp();
    if (typeof app?.saveLocalStorage === 'function') {
      app.saveLocalStorage(key, value);
    }
  } catch {
    // 忽略宿主存储受限
  }
}

export function applyCssProps(el: HTMLElement | SVGElement, props: Record<string, string>): void {
  const maybeObsidianEl = el as (HTMLElement | SVGElement) & {
    setCssProps?: (p: Record<string, string>) => void;
  };
  const customProps: Record<string, string> = {};
  let hasCustom = false;
  for (const [prop, value] of Object.entries(props)) {
    if (prop.startsWith('--')) {
      customProps[prop] = value;
      hasCustom = true;
    } else if (value === '') {
      el.style.removeProperty(prop);
    } else {
      el.style.setProperty(prop, value);
    }
  }
  if (hasCustom) {
    if (typeof maybeObsidianEl.setCssProps === 'function') {
      maybeObsidianEl.setCssProps(customProps);
    } else {
      for (const [prop, value] of Object.entries(customProps)) {
        if (value === '') el.style.removeProperty(prop);
        else el.style.setProperty(prop, value);
      }
    }
  }
}

export function runAsync<T extends unknown[]>(fn: (...args: T) => Promise<void>): (...args: T) => void {
  return (...args: T) => {
    void fn(...args);
  };
}

/** 跨 Realm（Obsidian 独立 Popout 窗口）安全的 DOM 节点判定，避免 instanceof Node 失效 */
export function isDomNode(value: unknown): value is Node {
  return Boolean(value && typeof value === 'object' && typeof (value as Node).nodeType === 'number');
}

/** 跨 Realm（Obsidian 独立 Popout 窗口）安全的 HTMLElement 判定，避免 instanceof HTMLElement 失效 */
export function isHtmlElementNode(value: unknown): value is HTMLElement {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as Node).nodeType === 1 &&
      typeof (value as HTMLElement).tagName === 'string'
  );
}

/**
 * 统一规范音标展示为 `/ipa/` 格式（保留已有 `[ipa]` 或含多组斜杠的英/美双音标，避免缺失斜杠或出现 `//...//`）
 */
export function formatPhonetic(raw?: string | null): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (/^\/.*\/$/u.test(text)) {
    const inner = text.replace(/^\/+|\/+$/gu, '').trim();
    return inner ? `/${inner}/` : '';
  }
  if (/^\[.*\]$/u.test(text) || /\/[^/]+\//u.test(text) || /\[[^\]]+\]/u.test(text)) {
    return text;
  }
  const inner = text.replace(/^\/+|\/+$/gu, '').trim();
  return inner ? `/${inner}/` : '';
}

const PORTAL_SYNC_CSS_VARS = [
  '--ciyu-accent',
  '--ciyu-accent-hover',
  '--ciyu-accent-active',
  '--ciyu-accent-soft',
  '--ciyu-accent-soft-strong',
  '--ciyu-accent-border',
  '--ciyu-accent-text',
  '--ciyu-on-accent',
  '--ciyu-cta-bg',
  '--ciyu-cta-bg-hover',
  '--ciyu-canvas-bg',
  '--ciyu-reading-bg',
  '--ciyu-reading-bg-solid',
  '--ciyu-reading-subtle',
  '--ciyu-input-bg',
  '--ciyu-glass-bg',
  '--ciyu-glass-bg-elevated',
  '--ciyu-glass-bg-popover',
  '--ciyu-glass-thumb-bg',
  '--ciyu-glass-pill-bg',
  '--ciyu-glass-pill-hover',
  '--ciyu-glass-blur',
  '--ciyu-glass-blur-heavy',
  '--ciyu-sticky-bg',
  '--ciyu-text-primary',
  '--ciyu-text-secondary',
  '--ciyu-text-tertiary',
  '--ciyu-text-meta',
  '--ciyu-border-subtle',
  '--ciyu-border-outer',
  '--ciyu-border-glass',
  '--ciyu-focus-ring',
] as const;

function resolvePortalHost(
  overlay: HTMLElement,
  sourceRoot?: HTMLElement | null
): HTMLElement | null {
  if (sourceRoot) return sourceRoot;
  const doc = overlay.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (typeof doc?.querySelector === 'function') {
    const inSameDoc = doc.querySelector<HTMLElement>(
      '.ciyu-ui.ciyu-sidebar, .ciyu-ui.ciyu-wide-study-shell, .ciyu-ui.ciyu-root, .ciyu-ui[data-reduced-transparency]'
    );
    if (inSameDoc && inSameDoc !== overlay) return inSameDoc;
  }
  return null;
}

/**
 * 将宿主 .ciyu-ui 的无障碍状态（降低透明度 / 减弱动态 / 主题 / 自定义主题变量）双向同步到挂载在 document.body 的浮层节点
 */
export function syncPortalAccessibility(
  overlay: HTMLElement,
  sourceRoot?: HTMLElement | null
): void {
  if (overlay.classList?.contains('ciyu-ui')) {
    overlay.classList.add('cyu');
  }
  const host = resolvePortalHost(overlay, sourceRoot);
  if (!host) return;

  const reducedTransparency = Boolean(
    host.dataset?.reducedTransparency === 'true' ||
      host.classList?.contains('ciyu-reduced-transparency')
  );
  overlay.classList?.toggle?.('ciyu-reduced-transparency', reducedTransparency);
  overlay.dataset.reducedTransparency = reducedTransparency ? 'true' : 'false';

  const reducedMotion = Boolean(
    host.dataset?.reducedMotion === 'true' ||
      host.classList?.contains('ciyu-reduced-motion')
  );
  overlay.classList?.toggle?.('ciyu-reduced-motion', reducedMotion);
  overlay.dataset.reducedMotion = reducedMotion ? 'true' : 'false';

  for (const attr of ['data-theme', 'data-color-theme', 'data-ui-style', 'data-liquid-glass', 'data-ciyu-serif'] as const) {
    const val = host.getAttribute?.(attr);
    if (val) overlay.setAttribute?.(attr, val);
    else overlay.removeAttribute?.(attr);
  }

  if (host.style && overlay.style) {
    for (const cssVar of PORTAL_SYNC_CSS_VARS) {
      const val = host.style.getPropertyValue(cssVar);
      if (val) overlay.style.setProperty(cssVar, val);
      else overlay.style.removeProperty(cssVar);
    }
  }
}

/**
 * 在 Portal 浮层打开期间持续监听宿主 .ciyu-ui 的外观/主题/无障碍变更并实时双向同步，关闭浮层时调用返回函数对称释放（R11）
 */
export function observePortalAccessibility(
  overlay: HTMLElement,
  sourceRoot?: HTMLElement | null
): () => void {
  const host = resolvePortalHost(overlay, sourceRoot);
  syncPortalAccessibility(overlay, host);
  if (!host) return () => {};
  const win = host.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const MO = (win as (Window & { MutationObserver?: typeof MutationObserver }) | null)?.MutationObserver
    ?? (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
  if (typeof MO !== 'function') return () => {};

  let stopped = false;
  const obs = new MO(() => {
    if (stopped) return;
    syncPortalAccessibility(overlay, host);
  });
  try {
    obs.observe(host, {
      attributes: true,
      attributeFilter: [
        'class',
        'style',
        'data-theme',
        'data-color-theme',
        'data-liquid-glass',
        'data-reduced-transparency',
        'data-reduced-motion',
        'data-ui-style',
        'data-ciyu-serif',
      ],
    });
  } catch {
    return () => {};
  }
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      obs.disconnect();
    } catch {
      // 忽略已断开的观察器
    }
  };
}

/**
 * 返回尊重「减弱动态效果」（插件开关或系统 prefers-reduced-motion）的滚动行为
 */
export function scrollBehaviorFor(node?: Element | null): ScrollBehavior {
  const uiRoot =
    typeof node?.closest === 'function' ? (node.closest('.ciyu-ui') as HTMLElement | null) : null;
  if (
    uiRoot?.dataset?.reducedMotion === 'true' ||
    uiRoot?.classList?.contains('ciyu-reduced-motion')
  ) {
    return 'auto';
  }
  const win = node?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  try {
    if (win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return 'auto';
    }
  } catch {
    // 忽略测试环境无 matchMedia
  }
  return 'smooth';
}

/**
 * 跨独立窗口（Obsidian Popout）安全的 requestAnimationFrame / cancelAnimationFrame
 */
export function scheduleFrame(node: Node | null | undefined, cb: FrameRequestCallback): number {
  const win = node?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  if (win && typeof win.requestAnimationFrame === 'function') {
    return win.requestAnimationFrame(cb);
  }
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
  cb(Date.now());
  return 0;
}

export function cancelFrame(node: Node | null | undefined, id: number): void {
  if (!id) return;
  const win = node?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  if (win && typeof win.cancelAnimationFrame === 'function') {
    win.cancelAnimationFrame(id);
    return;
  }
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
}

/**
 * 跨独立窗口（Obsidian Popout）安全的文档级 keydown 绑定器：
 * 组件在挂载前构造或后续在主窗/Popout 间迁移时，调用 sync() 会先从旧 Document 对称解绑再绑定到当前 ownerDocument，
 * 杜绝旧窗口残留重复响应或目标窗口无响应（P1-31）。
 */
export function bindDocumentKeydown(
  node: Node,
  handler: (e: KeyboardEvent) => void,
  capture = true
): { sync: () => void; destroy: () => void } {
  let boundDoc: Document | null = null;
  let destroyed = false;

  const sync = (): void => {
    if (destroyed) return;
    const nextDoc = node.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (nextDoc === boundDoc) return;
    if (boundDoc) {
      boundDoc.removeEventListener('keydown', handler, capture);
    }
    boundDoc = nextDoc;
    if (boundDoc) {
      boundDoc.addEventListener('keydown', handler, capture);
    }
  };

  sync();

  return {
    sync,
    destroy(): void {
      destroyed = true;
      if (boundDoc) {
        boundDoc.removeEventListener('keydown', handler, capture);
        boundDoc = null;
      }
    },
  };
}

/**
 * 将句子中包含的目标词高亮为 <mark>（纯 DOM 创建，不拼接 HTML 字符串）
 */
export function appendHighlightedText(
  container: HTMLElement,
  sentence: string,
  keyword?: string
): void {
  if (!keyword || !keyword.trim()) {
    container.textContent = sentence;
    return;
  }
  const escaped = keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = sentence.split(regex);
  for (const part of parts) {
    if (!part) continue;
    if (part.toLowerCase() === keyword.trim().toLowerCase()) {
      container.appendChild(el('mark', undefined, part));
    } else {
      container.appendChild(document.createTextNode(part));
    }
  }
}

/**
 * 原句挖空渲染（用于「今日复习」的原句挖空模式）
 */
export function appendClozeSentence(
  container: HTMLElement,
  sentence: string,
  targetWord: string,
  revealed: boolean
): void {
  const escaped = targetWord.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = sentence.split(regex);
  let matched = false;

  for (const part of parts) {
    if (!part) continue;
    if (part.toLowerCase() === targetWord.trim().toLowerCase()) {
      matched = true;
      const span = el('span', revealed ? 'ciyu-cloze-revealed' : 'ciyu-cloze-blank', revealed ? part : '______');
      if (!revealed) span.setAttribute('aria-label', '待回忆词汇');
      container.appendChild(span);
    } else {
      container.appendChild(document.createTextNode(part));
    }
  }

  if (!matched) {
    container.appendChild(document.createTextNode(' '));
    const fallback = el('span', revealed ? 'ciyu-cloze-revealed' : 'ciyu-cloze-blank', revealed ? targetWord : '______');
    container.appendChild(fallback);
  }
}

/** Compact only a complete CET paper title. Never transform the underlying note path. */
export function studySourceLabel(title: string): string {
  const match = /^(\d{4})\s*年\s*(1[0-2]|0?[1-9])\s*月\s*([四六])级真题\s*·\s*第\s*(\d+)\s*套$/u.exec(title);
  return match ? `${match[1]}.${match[2].padStart(2, '0')} · ${match[3]}级 · 第 ${match[4]} 套` : title;
}
