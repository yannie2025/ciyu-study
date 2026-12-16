import { el } from '../dom';
import { createIcon, type IconName } from '../icons';

export type AppleMenuItem =
  | {
      type?: 'item';
      label: string;
      subtitle?: string;
      icon?: IconName;
      checked?: boolean;
      statusDot?: 'ok' | 'warn' | 'error';
      destructive?: boolean;
      disabled?: boolean;
      onSelect?: () => void;
    }
  | {
      type: 'header';
      label: string;
    }
  | {
      type: 'separator';
    };

export interface AppleMenuOptions {
  align?: 'right' | 'left';
  minWidth?: number;
  maxHeight?: number;
  ariaLabel?: string;
}

interface ActiveMenuState {
  anchor: HTMLElement;
  menu: HTMLElement;
  cleanup: () => void;
}

let activeMenu: ActiveMenuState | null = null;

export function closeActiveAppleMenu(): void {
  if (!activeMenu) return;
  const current = activeMenu;
  activeMenu = null;
  current.cleanup();
  current.anchor.setAttribute('aria-expanded', 'false');
  current.menu.remove();
}

/**
 * iOS 26 / macOS 原生 UIMenu 风格悬浮毛玻璃菜单（纯 DOM，零 innerHTML）
 * 用于将次要功能优雅收纳，保持主界面极致简约，同时保留每项的清晰中文说明。
 */
export function toggleAppleMenu(
  anchor: HTMLElement,
  items: ReadonlyArray<AppleMenuItem>,
  options: AppleMenuOptions = {}
): void {
  if (activeMenu && activeMenu.anchor === anchor) {
    closeActiveAppleMenu();
    return;
  }
  closeActiveAppleMenu();

  const doc = anchor.ownerDocument || document;
  const hostCiyu = anchor.closest<HTMLElement>('.ciyu-ui');
  const isDark =
    doc.body.classList.contains('theme-dark') ||
    hostCiyu?.dataset.theme === 'dark';

  const menu = el('div', 'ciyu-ui ciyu-apple-menu');
  menu.setAttribute('role', 'menu');
  // 注意：Obsidian 会将任意元素的 aria-label 自动渲染成黑色悬浮提示条，故外层菜单容器不设 aria-label
  if (isDark) menu.dataset.theme = 'dark';
  if (hostCiyu) {
    if (hostCiyu.dataset.reducedTransparency === 'true' || hostCiyu.classList.contains('ciyu-reduced-transparency')) {
      menu.dataset.reducedTransparency = 'true';
      menu.classList.add('ciyu-reduced-transparency');
    }
    if (hostCiyu.dataset.reducedMotion === 'true' || hostCiyu.classList.contains('ciyu-reduced-motion')) {
      menu.dataset.reducedMotion = 'true';
      menu.classList.add('ciyu-reduced-motion');
    }
    const accent = getComputedStyle(hostCiyu).getPropertyValue('--ciyu-accent').trim();
    if (accent) menu.style.setProperty('--ciyu-accent', accent);
  }
  if (options.minWidth) {
    menu.style.minWidth = `${options.minWidth}px`;
  }

  for (const item of items) {
    if (item.type === 'separator') {
      const sep = el('div', 'ciyu-apple-menu-sep');
      sep.setAttribute('role', 'separator');
      menu.appendChild(sep);
      continue;
    }
    if (item.type === 'header') {
      const hdr = el('div', 'ciyu-apple-menu-header', item.label);
      hdr.setAttribute('role', 'presentation');
      menu.appendChild(hdr);
      continue;
    }

    const cls = [
      'ciyu-apple-menu-item',
      item.destructive ? 'ciyu-apple-menu-item--danger' : '',
      item.checked ? 'ciyu-apple-menu-item--checked' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const btn = el('button', cls);
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    if (item.disabled) btn.disabled = true;

    const textCol = el('span', 'ciyu-apple-menu-text');
    const titleRow = el('span', 'ciyu-apple-menu-label');
    if (item.statusDot) {
      titleRow.appendChild(el('span', `ciyu-status-dot ciyu-status-dot--${item.statusDot}`));
    }
    titleRow.appendChild(el('span', undefined, item.label));
    textCol.appendChild(titleRow);
    if (item.subtitle) {
      textCol.appendChild(el('span', 'ciyu-apple-menu-sub', item.subtitle));
    }

    const trail = el('span', 'ciyu-apple-menu-trail');
    if (item.checked) {
      trail.appendChild(createIcon('check', 'sm'));
    } else if (item.icon) {
      trail.appendChild(createIcon(item.icon, 'sm'));
    }

    btn.append(textCol, trail);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeActiveAppleMenu();
      item.onSelect?.();
    });
    menu.appendChild(btn);
  }

  doc.body.appendChild(menu);

  const vw = doc.defaultView?.innerWidth || 1024;
  const vh = doc.defaultView?.innerHeight || 768;
  const gap = 8;
  const edgePad = 14;
  const maxMenuHeight = Math.min(options.maxHeight ?? 440, Math.max(180, vh - edgePad * 2));
  menu.style.maxHeight = `${Math.round(maxMenuHeight)}px`;

  const anchorRect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const align = options.align ?? 'right';

  let left =
    align === 'right'
      ? anchorRect.right - menuRect.width
      : anchorRect.left;
  left = Math.max(edgePad, Math.min(vw - menuRect.width - edgePad, left));

  let top = anchorRect.bottom + gap;
  let originY: 'top' | 'bottom' = 'top';
  if (top + menuRect.height > vh - edgePad && anchorRect.top - gap - menuRect.height >= edgePad) {
    top = anchorRect.top - gap - menuRect.height;
    originY = 'bottom';
  } else {
    top = Math.max(edgePad, Math.min(vh - menuRect.height - edgePad, top));
  }

  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  menu.style.transformOrigin = `${align === 'right' ? 'right' : 'left'} ${originY}`;
  anchor.setAttribute('aria-expanded', 'true');

  // 长列表打开时自动将当前已勾选项滚动到可视区，并聚焦已勾选项或首个可用菜单项
  const enabledMenuItems = (): HTMLButtonElement[] =>
    Array.from(menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')).filter(
      (b) => !b.disabled
    );
  const checkedItem = enabledMenuItems().find((b) =>
    b.classList.contains('ciyu-apple-menu-item--checked')
  );
  if (checkedItem && menu.scrollHeight > menu.clientHeight) {
    checkedItem.scrollIntoView({ block: 'nearest' });
  }
  queueMicrotask(() => {
    if (activeMenu?.menu !== menu) return;
    const focusTarget = checkedItem ?? enabledMenuItems()[0];
    focusTarget?.focus();
  });

  // 跨 Popout 独立窗口安全节点判定（避免主窗 Node 与 Popout Node Realm 不同导致 instanceof 恒假）
  const isNodeLike = (target: EventTarget | null): target is Node =>
    Boolean(target && typeof (target as Node).nodeType === 'number');

  const onPointerDown = (e: PointerEvent) => {
    const t = e.target;
    if (isNodeLike(t) && (menu.contains(t) || anchor.contains(t))) return;
    closeActiveAppleMenu();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      closeActiveAppleMenu();
      anchor.focus();
      return;
    }
    if (e.key === 'Tab') {
      closeActiveAppleMenu();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      const list = enabledMenuItems();
      if (!list.length) return;
      e.preventDefault();
      e.stopPropagation();
      const curIdx = list.indexOf(doc.activeElement as HTMLButtonElement);
      let nextIdx = 0;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = list.length - 1;
      else if (e.key === 'ArrowDown') nextIdx = curIdx < 0 ? 0 : (curIdx + 1) % list.length;
      else nextIdx = curIdx < 0 ? list.length - 1 : (curIdx - 1 + list.length) % list.length;
      list[nextIdx]?.focus();
      list[nextIdx]?.scrollIntoView?.({ block: 'nearest' });
    }
  };
  const onResize = () => closeActiveAppleMenu();
  const onScroll = (e: Event) => {
    const t = e.target;
    if (isNodeLike(t) && menu.contains(t)) return;
    closeActiveAppleMenu();
  };

  // 延迟到下一个事件循环绑定，避免触发点击立刻关闭
  const timer = window.setTimeout(() => {
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown, true);
    doc.defaultView?.addEventListener('resize', onResize);
    doc.addEventListener('scroll', onScroll, true);
  }, 0);

  activeMenu = {
    anchor,
    menu,
    cleanup: () => {
      window.clearTimeout(timer);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown, true);
      doc.defaultView?.removeEventListener('resize', onResize);
      doc.removeEventListener('scroll', onScroll, true);
    },
  };
}
