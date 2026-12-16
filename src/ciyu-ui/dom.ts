/**
 * 轻量级 DOM 辅助工具，保持语义 HTML 清晰且避免 XSS。
 */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const maybeCreateEl =
    typeof window !== 'undefined'
      ? (window as Window & { createEl?: (t: K, o?: { cls?: string; text?: string }) => HTMLElementTagNameMap[K] }).createEl
      : undefined;
  if (typeof maybeCreateEl === 'function') {
    return maybeCreateEl(tag, { cls: className, text });
  }
  const node = document.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
  if (className) node.className = className;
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
  return `/${text}/`;
}

/**
 * 将宿主 .ciyu-ui 的无障碍状态（降低透明度 / 减弱动态 / 主题）同步到挂载在 document.body 的浮层节点
 */
export function syncPortalAccessibility(
  overlay: HTMLElement,
  sourceRoot?: HTMLElement | null
): void {
  const doc = overlay.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const host =
    sourceRoot ||
    (typeof doc?.querySelector === 'function'
      ? doc.querySelector<HTMLElement>('.ciyu-ui.ciyu-root, .ciyu-ui[data-reduced-transparency]')
      : null);
  if (!host) return;
  if (
    host.dataset?.reducedTransparency === 'true' ||
    host.classList?.contains('ciyu-reduced-transparency')
  ) {
    overlay.dataset.reducedTransparency = 'true';
    overlay.classList.add('ciyu-reduced-transparency');
  }
  if (
    host.dataset?.reducedMotion === 'true' ||
    host.classList?.contains('ciyu-reduced-motion')
  ) {
    overlay.dataset.reducedMotion = 'true';
    overlay.classList.add('ciyu-reduced-motion');
  }
  if (host.dataset?.theme) {
    overlay.dataset.theme = host.dataset.theme;
  }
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
