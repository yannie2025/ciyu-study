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

export function applyCssProps(el: HTMLElement | SVGElement, props: Record<string, string>): void {
  const maybeObsidianEl = el as (HTMLElement | SVGElement) & { setCssProps?: (p: Record<string, string>) => void };
  if (typeof maybeObsidianEl.setCssProps === 'function') {
    maybeObsidianEl.setCssProps(props);
    return;
  }
  for (const [prop, value] of Object.entries(props)) {
    if (value === '') {
      el.style.removeProperty(prop);
    } else {
      el.style.setProperty(prop, value);
    }
  }
}

export function runAsync<T extends unknown[]>(fn: (...args: T) => Promise<void>): (...args: T) => void {
  return (...args: T) => {
    void fn(...args);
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
