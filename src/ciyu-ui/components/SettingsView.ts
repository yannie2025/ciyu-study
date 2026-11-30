import { CIYU_CHANGELOG, CIYU_CHANGELOG_FOREWORD, CIYU_VERSION } from '../changelog';
import { el, applyCssProps } from '../dom';
import { createBrandLogo, createIcon, type IconName } from '../icons';
import { getProMotionState, probeDisplayRefreshRate, subscribeProMotion } from '../promotion';
import { CIYU_COLOR_THEMES, DEFAULT_CUSTOM_THEME, normalizeHexColor } from '../themes';
import { showCiyuToast } from '../toast';
import type {
  CiyuCustomThemeColors,
  OllamaConnectionStatus,
  SettingsViewCallbacks,
  SettingsViewProps,
  UIComponentHandle,
} from '../types';

type AppleSettingsCategory = 'hotkeys' | 'appearance' | 'dictionaries' | 'speech' | 'model' | 'vault' | 'about';
type SquircleTone = 'blue' | 'cyan' | 'pink' | 'indigo' | 'purple' | 'orange' | 'green' | 'gray';

function connectionMeta(status: OllamaConnectionStatus): {
  label: string;
  pillClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'connected':
      return {
        label: '已连接',
        pillClass: 'ciyu-status-pill ciyu-status-pill--ok',
        dotClass: 'ciyu-status-dot ciyu-status-dot--ok',
      };
    case 'checking':
      return {
        label: '检测中…',
        pillClass: 'ciyu-status-pill ciyu-status-pill--warn',
        dotClass: 'ciyu-status-dot ciyu-status-dot--warn',
      };
    case 'disconnected':
      return {
        label: '未连接',
        pillClass: 'ciyu-status-pill ciyu-status-pill--error',
        dotClass: 'ciyu-status-dot ciyu-status-dot--error',
      };
    case 'error':
      return {
        label: '连接异常',
        pillClass: 'ciyu-status-pill ciyu-status-pill--error',
        dotClass: 'ciyu-status-dot ciyu-status-dot--error',
      };
  }
}

function createSquircleIcon(icon: IconName, tone: SquircleTone): HTMLSpanElement {
  const badge = el('span', `ciyu-squircle ciyu-squircle--${tone}`);
  badge.setAttribute('aria-hidden', 'true');
  badge.appendChild(createIcon(icon, 'sm'));
  return badge;
}

function createAppleGroup(
  headerText: string,
  rows: HTMLElement[],
  footerText?: string
): HTMLElement {
  const group = el('section', 'ciyu-apple-group');
  if (headerText) {
    group.appendChild(el('h4', 'ciyu-apple-group-header', headerText));
  }
  const card = el('div', 'ciyu-surface ciyu-apple-group-card');
  for (const r of rows) card.appendChild(r);
  group.appendChild(card);
  if (footerText) {
    group.appendChild(el('p', 'ciyu-apple-group-footer', footerText));
  }
  return group;
}

const prevAppleSegIndex = new Map<string, number>();
const cachedAppleSegGeom = new Map<string, Array<{ left: number; width: number }>>();

function createAppleSegmented<T extends string>(
  options: ReadonlyArray<{ id: T; label: string }>,
  activeId: T,
  onSelect: (id: T) => void,
  ariaLabel: string
): HTMLDivElement {
  const wrap = el('div', 'ciyu-apple-segmented');
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', ariaLabel);

  const lens = el('div', 'ciyu-apple-seg-lens');
  lens.setAttribute('aria-hidden', 'true');
  wrap.appendChild(lens);

  const buttons: HTMLButtonElement[] = [];
  const activeIdx = Math.max(0, options.findIndex((o) => o.id === activeId));
  const prevIdx = prevAppleSegIndex.get(ariaLabel);
  prevAppleSegIndex.set(ariaLabel, activeIdx);

  options.forEach((opt, idx) => {
    const active = idx === activeIdx;
    const btn = el(
      'button',
      active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      opt.label
    );
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', (e) => {
      // 键盘或辅助工具直接触发 click
      if (e.detail === 0 && idx !== activeIdx) onSelect(opt.id);
    });
    buttons.push(btn);
    wrap.appendChild(btn);
  });

  function applyLensGeom(left: number, width: number, instant = false): void {
    if (width <= 0) return;
    lens.style.transition = instant ? 'none' : '';
    lens.style.width = `${width}px`;
    lens.style.transform = `translate3d(${left}px, 0, 0) scale(1, 1)`;
  }

  function positionLens(index: number, instant = false): void {
    const btn = buttons[index];
    if (!btn) return;
    const left = btn.offsetLeft;
    const width = btn.offsetWidth;
    if (width <= 0) return;
    const allGeom = buttons.map((b) => ({ left: b.offsetLeft, width: b.offsetWidth }));
    if (allGeom.every((b) => b.width > 0)) {
      cachedAppleSegGeom.set(ariaLabel, allGeom);
    }
    applyLensGeom(left, width, instant);
  }

  function indexFromClientX(clientX: number): number {
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || buttons.length === 0) return 0;
    const rel = Math.max(0, Math.min(rect.width - 1, clientX - rect.left));
    let best = 0;
    let bestDist = Infinity;
    buttons.forEach((b, i) => {
      const center = b.offsetLeft + b.offsetWidth / 2;
      const d = Math.abs(rel - center);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return best;
  }

  let pointerDown = false;
  let isDragging = false;
  let activePointerId = -1;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let hoveredIdx = activeIdx;
  let holdTimer: number | null = null;
  let dragRaf: number | null = null;
  let downIdx = activeIdx;
  let cachedRect: DOMRect | null = null;
  let cachedBtns: Array<{ left: number; width: number; center: number }> = [];

  function cacheGeometry(): void {
    cachedRect = wrap.getBoundingClientRect();
    cachedBtns = buttons.map((b) => ({
      left: b.offsetLeft,
      width: b.offsetWidth,
      center: b.offsetLeft + b.offsetWidth / 2,
    }));
  }

  function indexFromClientXCached(clientX: number): number {
    const rect = cachedRect ?? wrap.getBoundingClientRect();
    if (rect.width <= 0 || cachedBtns.length === 0) return indexFromClientX(clientX);
    const rel = Math.max(0, Math.min(rect.width - 1, clientX - rect.left));
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < cachedBtns.length; i++) {
      const d = Math.abs(rel - cachedBtns[i].center);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  function updateDragLens(clientX: number, vx: number): void {
    const rect = cachedRect ?? wrap.getBoundingClientRect();
    const ref = cachedBtns[hoveredIdx] ?? cachedBtns[0];
    if (!ref || rect.width <= 0) return;
    const lensW = ref.width;
    const minLeft = cachedBtns[0]?.left ?? 3;
    const lastBtn = cachedBtns[cachedBtns.length - 1];
    const maxLeft = lastBtn ? lastBtn.left : Math.max(minLeft, rect.width - lensW - 3);
    let rawLeft = clientX - rect.left - lensW / 2;
    if (rawLeft < minLeft) rawLeft = minLeft - Math.min(6, (minLeft - rawLeft) * 0.2);
    else if (rawLeft > maxLeft) rawLeft = maxLeft + Math.min(6, (rawLeft - maxLeft) * 0.2);

    const speed = Math.min(20, Math.abs(vx));
    const sx = 1.05 + speed * 0.005;
    const sy = 1.1 - speed * 0.002;
    lens.style.width = `${lensW}px`;
    lens.style.transform = `translate3d(${rawLeft.toFixed(1)}px, 0, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;

    const idx = indexFromClientXCached(clientX);
    if (idx !== hoveredIdx) {
      hoveredIdx = idx;
      buttons.forEach((b, i) => {
        if (i === hoveredIdx) b.dataset.dragHover = 'true';
        else delete b.dataset.dragHover;
      });
    }
  }

  function enterDrag(clientX: number): void {
    if (isDragging) return;
    isDragging = true;
    wrap.dataset.dragging = 'true';
    hoveredIdx = indexFromClientXCached(clientX);
    updateDragLens(clientX, 0);
  }

  const onWinMove = (e: PointerEvent) => {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      finishPointer(e, true);
      return;
    }
    const vx = e.clientX - lastX;
    lastX = e.clientX;
    if (!isDragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 4) {
      if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = null; }
      enterDrag(e.clientX);
    }
    if (isDragging) {
      if (dragRaf) cancelAnimationFrame(dragRaf);
      const cx = e.clientX;
      dragRaf = requestAnimationFrame(() => {
        dragRaf = null;
        if (isDragging) updateDragLens(cx, vx);
      });
    }
  };

  const onWinUp = (e: PointerEvent) => finishPointer(e, true);
  const onWinCancel = (e: PointerEvent) => finishPointer(e, false);

  function attachWin(): void {
    window.addEventListener('pointermove', onWinMove, true);
    window.addEventListener('pointerup', onWinUp, true);
    window.addEventListener('pointercancel', onWinCancel, true);
  }

  function detachWin(): void {
    window.removeEventListener('pointermove', onWinMove, true);
    window.removeEventListener('pointerup', onWinUp, true);
    window.removeEventListener('pointercancel', onWinCancel, true);
  }

  function finishPointer(e: PointerEvent, commit: boolean): void {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    detachWin();
    pointerDown = false;
    if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = null; }
    if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = null; }
    try {
      if (wrap.hasPointerCapture?.(e.pointerId)) wrap.releasePointerCapture(e.pointerId);
    } catch {}
    const wasDrag = isDragging;
    isDragging = false;
    delete wrap.dataset.dragging;
    buttons.forEach((b) => delete b.dataset.dragHover);

    const targetIdx = commit ? (wasDrag ? indexFromClientXCached(e.clientX) : downIdx) : activeIdx;
    cachedRect = null;
    positionLens(targetIdx, false);
    if (commit && targetIdx !== activeIdx && options[targetIdx]) {
      onSelect(options[targetIdx].id);
    }
  }

  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    cacheGeometry();
    pointerDown = true;
    isDragging = false;
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    lastX = e.clientX;
    downIdx = indexFromClientXCached(e.clientX);
    hoveredIdx = downIdx;
    try { wrap.setPointerCapture(e.pointerId); } catch {}
    attachWin();
    if (holdTimer) window.clearTimeout(holdTimer);
    holdTimer = window.setTimeout(() => {
      if (pointerDown && !isDragging) enterDrag(lastX);
    }, 150);
  });

  // 初次挂载或重绘时：若刚从另一个选项切换过来，则从旧位置弹簧滑移到新位置
  const cachedList = cachedAppleSegGeom.get(ariaLabel);
  const hasCached = Boolean(cachedList && cachedList.length === buttons.length);
  const shouldGlide = prevIdx !== undefined && prevIdx !== activeIdx && Boolean(buttons[prevIdx]);
  if (hasCached && cachedList) {
    const initGeom = cachedList[shouldGlide ? (prevIdx as number) : activeIdx];
    if (initGeom) applyLensGeom(initGeom.left, initGeom.width, true);
  }

  requestAnimationFrame(() => {
    if (!wrap.isConnected) return;
    if (shouldGlide) {
      if (!hasCached) {
        positionLens(prevIdx as number, true);
        requestAnimationFrame(() => {
          if (wrap.isConnected) positionLens(activeIdx, false);
        });
      } else {
        positionLens(activeIdx, false);
      }
    } else {
      positionLens(activeIdx, true);
    }
  });
  if (typeof ResizeObserver !== 'undefined') {
    let roReady = false;
    const ro = new ResizeObserver(() => {
      if (!wrap.isConnected) {
        ro.disconnect();
        return;
      }
      if (!roReady) {
        roReady = true;
        return;
      }
      if (!isDragging) positionLens(activeIdx, true);
    });
    ro.observe(wrap);
  }

  return wrap;
}

/**
 * 视图 6：Apple System Settings 风格设置中心
 * - 宽屏（>= 560px）：左侧 Squircle 图标分类侧栏 + 右侧 Inset Grouped 详情面板
 * - 窄侧栏（< 560px）：顶部快捷分类胶囊 + 单列 Apple Inset Grouped 分组列表
 */
export function createSettingsView(
  initialProps: SettingsViewProps,
  callbacks: SettingsViewCallbacks = {}
): UIComponentHandle<SettingsViewProps> {
  let props = initialProps;
  let activeCategory: AppleSettingsCategory = initialProps.requestedCategory ?? 'hotkeys';
  let narrowFilter: AppleSettingsCategory | 'all' = initialProps.requestedCategory ?? 'all';
  let aboutChangelogExpanded = false;
  let recordingCommandId: string | null = null;
  let hotkeyCaptureCleanup: (() => void) | null = null;

  function stopHotkeyRecording(): void {
    recordingCommandId = null;
    hotkeyCaptureCleanup?.();
    hotkeyCaptureCleanup = null;
  }

  const isMacPlatform =
    typeof document !== 'undefined' &&
    Boolean(
      document.body?.classList.contains('mod-macos') ||
        document.body?.classList.contains('mod-ios')
    );

  function formatHotkeyDisplay(h: { modifiers: string[]; key: string }): string[] {
    const modSymbols: Record<string, string> = isMacPlatform
      ? {
          Mod: '⌘',
          Meta: '⌘',
          Ctrl: '⌃',
          Control: '⌃',
          Alt: '⌥',
          Shift: '⇧',
        }
      : {
          Mod: 'Ctrl',
          Meta: 'Win',
          Ctrl: 'Ctrl',
          Control: 'Ctrl',
          Alt: 'Alt',
          Shift: 'Shift',
        };
    const parts = (h.modifiers || []).map((m) => modSymbols[m] ?? m);
    const keyLabel = h.key === ' ' ? 'Space' : h.key.length === 1 ? h.key.toUpperCase() : h.key;
    parts.push(keyLabel);
    return parts;
  }

  function startHotkeyRecording(commandId: string): void {
    stopHotkeyRecording();
    recordingCommandId = commandId;
    const doc = root.ownerDocument;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        stopHotkeyRecording();
        render();
        return;
      }
      if (['Meta', 'Control', 'Alt', 'Shift', 'CapsLock'].includes(e.key)) return;
      const modifiers: string[] = [];
      if (isMacPlatform) {
        if (e.metaKey) modifiers.push('Mod');
        if (e.ctrlKey) modifiers.push('Ctrl');
      } else {
        if (e.ctrlKey) modifiers.push('Mod');
        if (e.metaKey) modifiers.push('Meta');
      }
      if (e.altKey) modifiers.push('Alt');
      if (e.shiftKey) modifiers.push('Shift');
      if (modifiers.length === 0 && !/^F\d{1,2}$/u.test(e.key)) {
        showCiyuToast(
          isMacPlatform
            ? '请配合 ⌘ / ⌃ / ⌥ / ⇧ 修饰键组合绑定快捷键'
            : '请配合 Ctrl / Alt / Shift 修饰键组合绑定快捷键',
          { tone: 'warning' }
        );
        return;
      }
      let key = e.key;
      if (e.code?.startsWith('Key') && e.code.length === 4) {
        key = e.code.slice(3).toUpperCase();
      } else if (e.code?.startsWith('Digit') && e.code.length === 6) {
        key = e.code.slice(5);
      } else if (key.length === 1) {
        key = key.toUpperCase();
      }
      stopHotkeyRecording();
      callbacks.onSetHotkey?.(commandId, { modifiers, key });
      render();
    };
    doc?.addEventListener('keydown', onKey, true);
    hotkeyCaptureCleanup = () => doc?.removeEventListener('keydown', onKey, true);
    render();
  }
  let proMotionBadgeEl: HTMLSpanElement | null = null;
  const unsubProMotion = subscribeProMotion((state) => {
    if (proMotionBadgeEl) {
      proMotionBadgeEl.textContent = state.label;
      proMotionBadgeEl.className =
        state.tier === 'promotion'
          ? 'ciyu-badge ciyu-badge--ok'
          : state.tier === 'high'
          ? 'ciyu-badge ciyu-badge--accent'
          : 'ciyu-badge ciyu-badge--neutral';
    }
  });

  const root = el('section', 'ciyu-settings-view ciyu-apple-settings');
  root.setAttribute('aria-label', '模型与外观设置');

  function createToggleRow(options: {
    title: string;
    description?: string;
    icon?: IconName;
    tone?: SquircleTone;
    checked: boolean;
    disabled?: boolean;
    onChange: (next: boolean) => void;
  }): HTMLDivElement {
    const row = el('div', 'ciyu-apple-row ciyu-toggle-row');
    if (options.icon) row.classList.add('ciyu-apple-row--with-icon');
    const lead = el('div', 'ciyu-apple-row-lead');
    if (options.icon) {
      lead.appendChild(createSquircleIcon(options.icon, options.tone ?? 'blue'));
    }
    const text = el('div', 'ciyu-toggle-text');
    text.appendChild(el('span', 'ciyu-toggle-title', options.title));
    if (options.description) {
      text.appendChild(el('span', 'ciyu-toggle-desc', options.description));
    }
    lead.appendChild(text);

    const sw = el('button', 'ciyu-switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(options.checked));
    sw.setAttribute('aria-label', options.title);
    sw.disabled = Boolean(options.disabled);
    sw.addEventListener('click', () => options.onChange(!options.checked));

    row.append(lead, sw);
    return row;
  }

  function render(): void {
    root.innerHTML = '';

    const categories: Array<{
      id: AppleSettingsCategory;
      label: string;
      shortLabel: string;
      icon: IconName;
      tone: SquircleTone;
    }> = [
      {
        id: 'hotkeys',
        label: props.isMobile ? '触控与笔尖' : '快捷键绑定',
        shortLabel: props.isMobile ? '触控' : '快捷键',
        icon: props.isMobile ? 'sparkles' : 'scan-text',
        tone: 'purple',
      },
      { id: 'appearance', label: '外观与配色', shortLabel: '外观', icon: 'sparkles', tone: 'blue' },
      { id: 'dictionaries', label: '离线词库', shortLabel: '词库', icon: 'book-open', tone: 'green' },
      { id: 'speech', label: '朗读与发音', shortLabel: '发音', icon: 'volume-2', tone: 'pink' },
      { id: 'model', label: '本地模型', shortLabel: '模型', icon: 'sliders', tone: 'indigo' },
      { id: 'vault', label: '笔记与归档', shortLabel: '归档', icon: 'calendar-days', tone: 'orange' },
      { id: 'about', label: '关于词屿', shortLabel: '关于', icon: 'file-text', tone: 'gray' },
    ];

    // 1. 窄屏快捷分类过滤胶囊（< 560px 显示）
    const narrowBar = el('div', 'ciyu-apple-narrow-pills');
    const allPill = el(
      'button',
      narrowFilter === 'all' ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      '全部'
    );
    allPill.type = 'button';
    allPill.addEventListener('click', () => {
      narrowFilter = 'all';
      render();
    });
    narrowBar.appendChild(allPill);
    for (const cat of categories) {
      const pBtn = el(
        'button',
        narrowFilter === cat.id ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        cat.shortLabel
      );
      pBtn.type = 'button';
      pBtn.addEventListener('click', () => {
        narrowFilter = cat.id;
        activeCategory = cat.id;
        render();
      });
      narrowBar.appendChild(pBtn);
    }

    // 2. 宽屏左侧 Apple System Settings 分类导航栏（>= 560px 显示，与顶部导航一致的 iOS 27 悬浮液态玻璃透镜）
    const layout = el('div', 'ciyu-apple-settings-shell');
    const sideNav = el('nav', 'ciyu-glass ciyu-glass-refract ciyu-apple-settings-nav');
    sideNav.setAttribute('aria-label', '设置分类');

    const navLens = el('div', 'ciyu-apple-nav-lens');
    navLens.setAttribute('aria-hidden', 'true');
    sideNav.appendChild(navLens);

    const detail = el('div', 'ciyu-apple-settings-detail');
    detail.dataset.activeCat = activeCategory;
    detail.dataset.narrowFilter = narrowFilter;

    const navButtons: HTMLButtonElement[] = [];
    let navGlideTimer: number | null = null;

    function positionNavLens(index: number, instant = false): void {
      const targetBtn = navButtons[index];
      if (!targetBtn) return;
      const height = targetBtn.offsetHeight || targetBtn.getBoundingClientRect().height;
      if (height <= 0) return;
      const top = targetBtn.offsetTop;
      if (instant) {
        applyCssProps(navLens, { 'transition': 'none' });
      } else {
        applyCssProps(navLens, { 'transition': '' });
      }
      navLens.style.height = `${height}px`;
      navLens.style.transform = `translate3d(0, ${top.toFixed(1)}px, 0) scale(1, 1)`;
      if (instant) {
        void navLens.offsetHeight;
        applyCssProps(navLens, { 'transition': '' });
      }
    }

    function selectCategory(catId: AppleSettingsCategory, animate = true): void {
      const prevIdx = categories.findIndex((c) => c.id === activeCategory);
      const nextIdx = categories.findIndex((c) => c.id === catId);
      if (nextIdx < 0) return;
      activeCategory = catId;
      detail.dataset.activeCat = catId;
      navButtons.forEach((btn, i) => {
        const isCurrent = i === nextIdx;
        btn.classList.toggle('ciyu-apple-nav-item--active', isCurrent);
        btn.setAttribute('aria-current', String(isCurrent));
        delete btn.dataset.dragHover;
      });
      if (animate && prevIdx !== nextIdx) {
        sideNav.dataset.gliding = 'true';
        if (navGlideTimer) window.clearTimeout(navGlideTimer);
        navGlideTimer = window.setTimeout(() => {
          delete sideNav.dataset.gliding;
        }, 380);
      }
      positionNavLens(nextIdx, !animate);
    }

    for (const cat of categories) {
      const isCurrent = activeCategory === cat.id;
      const itemBtn = el(
        'button',
        isCurrent ? 'ciyu-apple-nav-item ciyu-apple-nav-item--active' : 'ciyu-apple-nav-item'
      );
      itemBtn.type = 'button';
      itemBtn.dataset.catId = cat.id;
      itemBtn.setAttribute('aria-current', String(isCurrent));
      itemBtn.append(
        createSquircleIcon(cat.icon, cat.tone),
        el('span', 'ciyu-apple-nav-label', cat.label)
      );
      navButtons.push(itemBtn);
      sideNav.appendChild(itemBtn);
    }

    // 左侧分类栏：支持单击弹簧滑移 + 全平台（macOS / Windows / iPadOS）上下滑动液态玻璃透镜实时切换
    // 使用 window 级监听（不锁死 pointerCapture），绝不卡死弹窗且透镜恒在文字下方保持清晰可读
    let suppressNextClick = false;
    let dragActive = false;
    let dragStarted = false;
    let dragPointerId: number | null = null;
    let dragStartY = 0;
    let dragLastY = 0;
    let dragLastTime = 0;
    let dragVelocityY = 0;
    let dragGrabOffsetY = 0;
    let dragHoverIdx = -1;
    let dragHoldTimer: number | null = null;
    let dragRaf: number | null = null;
    let dragPendingY = 0;
    let dragSlots: Array<{ top: number; height: number; center: number }> = [];
    let dragNavRectTop = 0;
    let dragNavHeight = 0;

    const cleanupNavDragListeners = () => {
      if (dragHoldTimer !== null) {
        window.clearTimeout(dragHoldTimer);
        dragHoldTimer = null;
      }
      if (dragRaf !== null) {
        cancelAnimationFrame(dragRaf);
        dragRaf = null;
      }
      window.removeEventListener('pointermove', onNavPointerMove, true);
      window.removeEventListener('pointerup', onNavPointerEnd, true);
      window.removeEventListener('pointercancel', onNavPointerEnd, true);
      window.removeEventListener('mouseup', onNavPointerEnd, true);
      window.removeEventListener('blur', onNavPointerEnd, true);
    };

    const setDragHoverIndex = (idx: number) => {
      if (idx === dragHoverIdx || idx < 0 || idx >= categories.length) return;
      dragHoverIdx = idx;
      const catId = categories[idx].id;
      activeCategory = catId;
      detail.dataset.activeCat = catId;
      navButtons.forEach((btn, i) => {
        const hit = i === idx;
        btn.classList.toggle('ciyu-apple-nav-item--active', hit);
        btn.setAttribute('aria-current', String(hit));
        if (hit) btn.dataset.dragHover = 'true';
        else delete btn.dataset.dragHover;
      });
    };

    const enterDragMode = () => {
      if (dragStarted || !dragActive) return;
      dragStarted = true;
      sideNav.dataset.dragging = 'true';
      delete sideNav.dataset.gliding;
      // 进入拖拽态立刻微弹起透镜
      const curIdx = categories.findIndex((c) => c.id === activeCategory);
      if (curIdx >= 0 && dragSlots[curIdx]) {
        const s = dragSlots[curIdx];
        navLens.style.height = `${s.height}px`;
        navLens.style.transform = `translate3d(0, ${s.top.toFixed(1)}px, 0) scale(1.015, 1.02)`;
      }
    };

    const flushNavDrag = () => {
      dragRaf = null;
      if (!dragActive || !dragStarted || dragSlots.length === 0) return;

      // 若左侧栏可纵滚且指针靠近上下 26px 边缘，轻柔自动滚动
      if (sideNav.scrollHeight > sideNav.clientHeight + 2) {
        const relViewY = dragPendingY - dragNavRectTop;
        if (relViewY < 26) {
          sideNav.scrollTop = Math.max(0, sideNav.scrollTop - 6);
        } else if (relViewY > dragNavHeight - 26) {
          sideNav.scrollTop = Math.min(sideNav.scrollHeight - sideNav.clientHeight, sideNav.scrollTop + 6);
        }
      }

      const contentY = dragPendingY - dragNavRectTop + sideNav.scrollTop;
      const first = dragSlots[0];
      const last = dragSlots[dragSlots.length - 1];
      const rawTop = contentY - dragGrabOffsetY;
      // 顶部与底部柔和橡皮筋阻尼（最多弹性超出 10px）
      let visualTop = rawTop;
      if (rawTop < first.top) {
        const over = first.top - rawTop;
        visualTop = first.top - Math.min(10, over * 0.28);
      } else if (rawTop > last.top) {
        const over = rawTop - last.top;
        visualTop = last.top + Math.min(10, over * 0.28);
      }

      // 速度驱动的液态形变（快速上下滑时纵向微拉伸、横向微收束）
      const speed = Math.min(1.6, Math.abs(dragVelocityY));
      const scaleY = 1.02 + speed * 0.04;
      const scaleX = 1.015 - speed * 0.03;

      // 找到离透镜中心最近的分类并实时高亮 + 预览右侧内容
      const lensCenter = visualTop + (first.height * 0.5);
      let nearestIdx = 0;
      let nearestDist = Infinity;
      for (let i = 0; i < dragSlots.length; i++) {
        const dist = Math.abs(dragSlots[i].center - lensCenter);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearestIdx = i;
        }
      }
      setDragHoverIndex(nearestIdx);

      const targetH = dragSlots[nearestIdx]?.height || first.height;
      navLens.style.height = `${targetH}px`;
      navLens.style.transform = `translate3d(0, ${visualTop.toFixed(1)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
    };

    const onNavPointerMove = (e: PointerEvent) => {
      if (!dragActive) return;
      if (dragPointerId !== null && e.pointerId !== dragPointerId) return;
      const now = performance.now();
      const dt = Math.max(8, now - dragLastTime);
      dragVelocityY = (e.clientY - dragLastY) / dt;
      dragLastY = e.clientY;
      dragLastTime = now;
      dragPendingY = e.clientY;

      if (!dragStarted && Math.abs(e.clientY - dragStartY) >= 5) {
        if (dragHoldTimer !== null) {
          window.clearTimeout(dragHoldTimer);
          dragHoldTimer = null;
        }
        enterDragMode();
      }
      if (dragStarted) {
        if (e.cancelable) e.preventDefault();
        if (dragRaf === null) {
          dragRaf = requestAnimationFrame(flushNavDrag);
        }
      }
    };

    const onNavPointerEnd = () => {
      if (!dragActive) return;
      const wasDragging = dragStarted;
      dragActive = false;
      dragStarted = false;
      dragPointerId = null;
      cleanupNavDragListeners();
      delete sideNav.dataset.dragging;
      navButtons.forEach((btn) => delete btn.dataset.dragHover);

      if (wasDragging) {
        suppressNextClick = true;
        window.setTimeout(() => {
          suppressNextClick = false;
        }, 120);
        const finalIdx = dragHoverIdx >= 0
          ? dragHoverIdx
          : Math.max(0, categories.findIndex((c) => c.id === activeCategory));
        dragHoverIdx = -1;
        selectCategory(categories[finalIdx].id, true);
      }
    };

    sideNav.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const rect = sideNav.getBoundingClientRect();
      if (rect.height <= 0 || navButtons.length === 0) return;
      dragSlots = navButtons.map((btn) => {
        const top = btn.offsetTop;
        const height = btn.offsetHeight || 38;
        return { top, height, center: top + height * 0.5 };
      });
      dragNavRectTop = rect.top;
      dragNavHeight = rect.height;
      dragActive = true;
      dragStarted = false;
      dragPointerId = e.pointerId;
      dragStartY = e.clientY;
      dragLastY = e.clientY;
      dragPendingY = e.clientY;
      dragLastTime = performance.now();
      dragVelocityY = 0;

      const curIdx = Math.max(0, categories.findIndex((c) => c.id === activeCategory));
      dragHoverIdx = curIdx;
      const contentY = e.clientY - rect.top + sideNav.scrollTop;
      const clickedSlot = dragSlots.find((s) => contentY >= s.top && contentY <= s.top + s.height);
      dragGrabOffsetY = clickedSlot
        ? Math.max(8, Math.min(clickedSlot.height - 8, contentY - clickedSlot.top))
        : (dragSlots[curIdx]?.height || 38) * 0.5;

      // 长按 110ms 即可起拖，或纵向移动超过 5px 立即起拖
      dragHoldTimer = window.setTimeout(() => {
        dragHoldTimer = null;
        if (dragActive && !dragStarted) {
          enterDragMode();
          flushNavDrag();
        }
      }, 110);

      window.addEventListener('pointermove', onNavPointerMove, true);
      window.addEventListener('pointerup', onNavPointerEnd, true);
      window.addEventListener('pointercancel', onNavPointerEnd, true);
      window.addEventListener('mouseup', onNavPointerEnd, true);
      window.addEventListener('blur', onNavPointerEnd, true);
    });

    navButtons.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        if (suppressNextClick) return;
        selectCategory(categories[idx].id, true);
      });
    });

    // 初次挂载与容器尺寸变化时自动校准透镜位置（含切到设置页/拖拽窗格宽度）
    const syncLensNow = () => {
      const idx = categories.findIndex((c) => c.id === activeCategory);
      positionNavLens(idx >= 0 ? idx : 0, true);
    };
    requestAnimationFrame(syncLensNow);
    if (typeof ResizeObserver !== 'undefined') {
      let roReady = false;
      const ro = new ResizeObserver(() => {
        if (!sideNav.isConnected) {
          ro.disconnect();
          return;
        }
        if (!roReady) {
          roReady = true;
          return;
        }
        syncLensNow();
      });
      ro.observe(sideNav);
    }

    // ==================== 分类 0：快捷键绑定 / iPadOS 触控与笔尖（置顶首位） ====================
    const hotkeysPane = el('div', 'ciyu-apple-pane');
    hotkeysPane.dataset.applePane = 'hotkeys';
    const hkHeadRow = el('div', 'ciyu-session-head');
    hkHeadRow.appendChild(el('h3', 'ciyu-apple-pane-title', props.isMobile ? '触控与笔尖快捷' : '快捷键绑定'));
    if (!props.isMobile && callbacks.onOpenObsidianHotkeys) {
      const openObsHkBtn = el('button', 'ciyu-mini-btn', 'Obsidian 快捷键 ↗');
      openObsHkBtn.type = 'button';
      openObsHkBtn.title = '打开 Obsidian 原生快捷键设置并筛选词屿命令';
      openObsHkBtn.addEventListener('click', () => callbacks.onOpenObsidianHotkeys?.());
      hkHeadRow.appendChild(openObsHkBtn);
    }
    hotkeysPane.appendChild(hkHeadRow);

    if (props.isMobile) {
      hotkeysPane.appendChild(
        createAppleGroup('iPadOS 精读与笔尖开关', [
          createToggleRow({
            title: '精读防弹键盘锁',
            description: '单点查词绝不弹键盘，双击正文立刻切入编辑模式',
            icon: 'book-open',
            tone: 'blue',
            checked: Boolean(props.ipadReadingLock),
            onChange: (next) => callbacks.onToggleReadingLock?.(next),
          }),
          createToggleRow({
            title: '手指点直接编辑（仅锁笔尖）',
            description: 'Apple Pencil 悬停/点词只查词，手指点正文直接弹键盘编辑',
            icon: 'sparkles',
            tone: 'purple',
            checked: Boolean(props.ipadPenOnlyLock),
            onChange: (next) => callbacks.onTogglePenOnlyLock?.(next),
          }),
        ])
      );

      const gestureSpecs: Array<[string, string, string]> = [
        ['Apple Pencil Pro 悬停高亮 + 速览', '笔尖移到英文单词上方 0ms 实时高亮，停顿 0.3 秒浮出离线释义微卡', '悬停'],
        ['手指 / 笔尖横向划过一句话', '像荧光笔一样实时选中整句，松手直接浮出「翻译整句」（竖划仍正常滚屏）', '横划'],
        ['普通手写笔 / 手指：轻点单词', '没有悬停硬件也能点一下 0ms 直出同款离线速览微卡（音标/释义/朗读/收生词）', '单点'],
        ['精读态双击正文', '瞬间解锁切入编辑模式并弹出键盘，改完点顶栏「编辑」锁回', '双击'],
      ];
      const gestureRows = gestureSpecs.map(([title, desc, badge]) => {
        const row = el('div', 'ciyu-apple-row');
        const tw = el('div', 'ciyu-toggle-text');
        tw.append(el('span', 'ciyu-toggle-title', title), el('span', 'ciyu-toggle-desc', desc));
        const b = el('span', 'ciyu-kbd', badge);
        row.append(tw, b);
        return row;
      });
      hotkeysPane.appendChild(createAppleGroup('iPad 专属手势与快捷入口', gestureRows));
    }

    const hkItems = props.hotkeys ?? [];
    const hkRows: HTMLElement[] = [];
    for (const item of hkItems) {
      const isRec = recordingCommandId === item.commandId;
      const row = el('div', 'ciyu-apple-row');
      const textWrap = el('div', 'ciyu-toggle-text');
      textWrap.appendChild(el('span', 'ciyu-toggle-title', item.name));
      if (item.description) {
        textWrap.appendChild(el('span', 'ciyu-toggle-desc', item.description));
      }

      const rightWrap = el('div', 'ciyu-toolbar-actions');
      if (isRec) {
        const recPill = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-hotkey-recording', '请按下组合键…');
        recPill.type = 'button';
        recPill.title = '按 Esc 或点击取消录制';
        recPill.addEventListener('click', () => {
          stopHotkeyRecording();
          render();
        });
        rightWrap.appendChild(recPill);
      } else {
        if (item.hotkeys.length > 0) {
          const capWrap = el('span', 'ciyu-hotkey-caps');
          for (const sym of formatHotkeyDisplay(item.hotkeys[0])) {
            capWrap.appendChild(el('kbd', 'ciyu-kbd', sym));
          }
          rightWrap.appendChild(capWrap);
        }
        const bindBtn = el(
          'button',
          item.hotkeys.length > 0 ? 'ciyu-mini-btn' : 'ciyu-mini-btn ciyu-mini-btn--accent',
          item.hotkeys.length > 0 ? '修改' : '绑定'
        );
        bindBtn.type = 'button';
        bindBtn.addEventListener('click', () => startHotkeyRecording(item.commandId));
        rightWrap.appendChild(bindBtn);

        if (item.hotkeys.length > 0 && callbacks.onClearHotkey) {
          const clearHkBtn = el('button', 'ciyu-icon-btn');
          clearHkBtn.type = 'button';
          clearHkBtn.title = '清除该快捷键';
          clearHkBtn.setAttribute('aria-label', `清除 ${item.name} 快捷键`);
          clearHkBtn.appendChild(createIcon('x', 'sm'));
          clearHkBtn.addEventListener('click', () => callbacks.onClearHotkey?.(item.commandId));
          rightWrap.appendChild(clearHkBtn);
        }
      }

      row.append(textWrap, rightWrap);
      hkRows.push(row);
    }

    if (hkRows.length === 0) {
      const emptyHk = el('div', 'ciyu-apple-row');
      emptyHk.appendChild(el('span', 'ciyu-toggle-desc', '在 Obsidian 桌面端打开设置即可直接录制并绑定全局快捷键。'));
      hkRows.push(emptyHk);
    }
    if (props.isMobile) {
      const kbdDetails = el('details', 'ciyu-apple-group');
      const kbdSummary = el('summary', 'ciyu-apple-group-title', '外接妙控键盘精简快捷键（可选 · 点击展开）');
      applyCssProps(kbdSummary, { 'cursor': 'pointer' });
      kbdDetails.appendChild(kbdSummary);
      kbdDetails.appendChild(createAppleGroup('', hkRows));
      hotkeysPane.appendChild(kbdDetails);
    } else {
      hotkeysPane.appendChild(
        createAppleGroup(
          isMacPlatform
            ? '全局快捷命令（点击「绑定」后直接按下组合键，如 ⌘⇧O）'
            : '全局快捷命令（点击「绑定」后直接按下组合键，如 Ctrl+Shift+O）',
          hkRows
        )
      );
    }

    // ==================== 分类 A：外观与配色 ====================
    const appearancePane = el('div', 'ciyu-apple-pane');
    appearancePane.dataset.applePane = 'appearance';
    appearancePane.appendChild(el('h3', 'ciyu-apple-pane-title', '外观与配色'));

    const activeThemeId = props.preferences.colorTheme ?? 'system';
    const currentCustom: CiyuCustomThemeColors = {
      ...DEFAULT_CUSTOM_THEME,
      ...(props.preferences.customTheme || {}),
    };

    // 迷你 macOS 窗口色板行
    const paletteRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const themeGrid = el('div', 'ciyu-theme-grid ciyu-apple-theme-grid');

    // 首位：Apple 黑白玻璃专属交互卡（鼠标悬停自动浮出「浅白 / 深黑 / 自动」切换）
    const isAppleActive =
      activeThemeId === 'system' ||
      activeThemeId === 'apple-light' ||
      activeThemeId === 'apple-dark';
    const appleCard = el(
      'div',
      isAppleActive
        ? 'ciyu-apple-theme-card ciyu-apple-theme-card--split ciyu-apple-theme-card--active'
        : 'ciyu-apple-theme-card ciyu-apple-theme-card--split'
    );
    appleCard.setAttribute('role', 'group');
    appleCard.setAttribute('aria-label', 'Apple 玻璃黑白模式');
    appleCard.dataset.cardStyle = 'apple';

    const appleWin = el('div', 'ciyu-mini-win');
    const appleWinBody = el('div', 'ciyu-mini-win-body');
    const appleWinCard = el('div', 'ciyu-mini-win-card');
    const appleWinBar = el('span', 'ciyu-mini-win-accent');
    const appleWinLine = el('span', 'ciyu-mini-win-line');
    appleWinCard.append(appleWinBar, appleWinLine);
    appleWinBody.appendChild(appleWinCard);

    const applyApplePreview = (mode: 'system' | 'apple-light' | 'apple-dark') => {
      if (mode === 'apple-dark') {
        applyCssProps(appleWin, { 'background': '#1c1c1e' });
        applyCssProps(appleWinCard, { 'background': '#2c2c2e' });
        applyCssProps(appleWinBar, { 'background': '#0a84ff' });
        applyCssProps(appleWinLine, { 'background': '#f5f5f7' });
      } else if (mode === 'apple-light') {
        applyCssProps(appleWin, { 'background': '#f2f2f7' });
        applyCssProps(appleWinCard, { 'background': '#ffffff' });
        applyCssProps(appleWinBar, { 'background': '#007aff' });
        applyCssProps(appleWinLine, { 'background': '#1d1d1f' });
      } else {
        applyCssProps(appleWin, { 'background': 'linear-gradient(135deg, #f2f2f7 50%, #1c1c1e 50%)' });
        applyCssProps(appleWinCard, { 'background': '#ffffff' });
        applyCssProps(appleWinBar, { 'background': '#007aff' });
        applyCssProps(appleWinLine, { 'background': '#1d1d1f' });
      }
    };
    const currentAppleMode: 'system' | 'apple-light' | 'apple-dark' =
      activeThemeId === 'apple-dark'
        ? 'apple-dark'
        : activeThemeId === 'apple-light'
          ? 'apple-light'
          : 'system';
    applyApplePreview(currentAppleMode);

    const splitPicker = el('div', 'ciyu-apple-split-picker');
    const appleChoices: Array<{
      id: 'apple-light' | 'apple-dark' | 'system';
      label: string;
      tip: string;
    }> = [
      { id: 'apple-light', label: '浅白', tip: 'Apple 玻璃 · 固定浅白模式' },
      { id: 'apple-dark', label: '深黑', tip: 'Apple 玻璃 · 固定深黑模式' },
      { id: 'system', label: '自动', tip: 'Apple 玻璃 · 跟随 Obsidian 浅/深色' },
    ];
    for (const ch of appleChoices) {
      const chBtn = el(
        'button',
        activeThemeId === ch.id
          ? 'ciyu-apple-split-pill ciyu-apple-split-pill--active'
          : 'ciyu-apple-split-pill',
        ch.label
      );
      chBtn.type = 'button';
      chBtn.dataset.mode = ch.id;
      chBtn.title = ch.tip;
      chBtn.setAttribute('aria-pressed', String(activeThemeId === ch.id));
      chBtn.addEventListener('pointerenter', () => applyApplePreview(ch.id));
      chBtn.addEventListener('focus', () => applyApplePreview(ch.id));
      chBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onSelectColorTheme?.(ch.id);
      });
      splitPicker.appendChild(chBtn);
    }
    appleCard.addEventListener('pointerleave', () => applyApplePreview(currentAppleMode));

    appleWin.append(appleWinBody, splitPicker);

    const appleMeta = el('div', 'ciyu-theme-meta');
    const appleModeTag =
      activeThemeId === 'apple-light'
        ? '浅白模式 · 悬停切换'
        : activeThemeId === 'apple-dark'
          ? '深黑模式 · 悬停切换'
          : activeThemeId === 'system'
            ? '跟随系统 · 悬停选黑白'
            : 'Apple 风格 · 悬停选黑白';
    appleMeta.append(
      el('span', 'ciyu-theme-name', 'Apple 黑白玻璃'),
      el('span', 'ciyu-theme-tag', appleModeTag)
    );
    appleCard.append(appleWin, appleMeta);
    appleCard.addEventListener('click', () => {
      const next =
        activeThemeId === 'apple-light'
          ? 'apple-dark'
          : activeThemeId === 'apple-dark'
            ? 'apple-light'
            : 'system';
      callbacks.onSelectColorTheme?.(next);
    });
    themeGrid.appendChild(appleCard);

    for (const preset of CIYU_COLOR_THEMES) {
      if (preset.id === 'system' || preset.id === 'apple-light' || preset.id === 'apple-dark') {
        continue;
      }
      const isSelected = activeThemeId === preset.id;
      const swatchBtn = el(
        'button',
        isSelected ? 'ciyu-apple-theme-card ciyu-apple-theme-card--active' : 'ciyu-apple-theme-card'
      );
      swatchBtn.type = 'button';
      swatchBtn.dataset.cardStyle = preset.uiStyle ?? 'apple';
      swatchBtn.setAttribute('aria-pressed', String(isSelected));
      swatchBtn.title = preset.source ? `${preset.name}（${preset.source}）` : preset.name;

      const canvasHex =
        preset.id === 'custom' ? currentCustom.canvasBg : preset.colors!.canvasBg;
      const surfHex =
        preset.id === 'custom' ? currentCustom.surfaceBg : preset.colors!.surfaceBg;
      const accentHex =
        preset.id === 'custom' ? currentCustom.accent : preset.colors!.accent;
      const textHex =
        preset.id === 'custom' ? currentCustom.textPrimary : preset.colors!.textPrimary;

      const winPreview = el('div', 'ciyu-mini-win');
      winPreview.style.background = canvasHex;
      const winBody = el('div', 'ciyu-mini-win-body');
      const winCard = el('div', 'ciyu-mini-win-card');
      winCard.style.background = surfHex;
      const winBar = el('span', 'ciyu-mini-win-accent');
      winBar.style.background = accentHex;
      const winLine = el('span', 'ciyu-mini-win-line');
      winLine.style.background = textHex;
      winCard.append(winBar, winLine);
      winBody.appendChild(winCard);
      winPreview.appendChild(winBody);

      const meta = el('div', 'ciyu-theme-meta');
      meta.append(
        el('span', 'ciyu-theme-name', preset.name),
        el('span', 'ciyu-theme-tag', preset.tag)
      );

      swatchBtn.append(winPreview, meta);
      swatchBtn.addEventListener('click', () => callbacks.onSelectColorTheme?.(preset.id));
      themeGrid.appendChild(swatchBtn);
    }
    paletteRow.appendChild(themeGrid);

    const themeRows: HTMLElement[] = [paletteRow];
    const activePreset = CIYU_COLOR_THEMES.find((t) => t.id === activeThemeId);
    if (activePreset?.colors && activeThemeId !== 'custom') {
      const forkRow = el('div', 'ciyu-apple-row');
      forkRow.append(
        el('span', 'ciyu-toggle-desc', `当前使用「${activePreset.name}」`),
        (() => {
          const actions = el('div', 'ciyu-theme-actions');
          const forkBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '以此为基础微调');
          forkBtn.type = 'button';
          forkBtn.addEventListener('click', () =>
            callbacks.onCustomThemeChange?.({ ...activePreset.colors! })
          );
          const resetSysBtn = el('button', 'ciyu-mini-btn', '恢复默认');
          resetSysBtn.type = 'button';
          resetSysBtn.addEventListener('click', () => callbacks.onSelectColorTheme?.('system'));
          actions.append(forkBtn, resetSysBtn);
          return actions;
        })()
      );
      themeRows.push(forkRow);
    }

    if (activeThemeId === 'custom') {
      const fields: Array<{ key: keyof CiyuCustomThemeColors; label: string; desc: string }> = [
        { key: 'accent', label: '主题强调色', desc: '按钮、进度条与选中高亮' },
        { key: 'canvasBg', label: '画布背景色', desc: '主面板与工作区底色' },
        { key: 'surfaceBg', label: '卡片表面色', desc: '分组卡片、浮窗与输入框底色' },
        { key: 'textPrimary', label: '正文文字色', desc: '主文字颜色（次级文字自动推算）' },
      ];
      for (const f of fields) {
        const row = el('div', 'ciyu-apple-row');
        const info = el('div', 'ciyu-toggle-text');
        info.append(
          el('span', 'ciyu-toggle-title', f.label),
          el('span', 'ciyu-toggle-desc', f.desc)
        );
        const controls = el('div', 'ciyu-color-picker-controls');
        const currentVal = normalizeHexColor(currentCustom[f.key], DEFAULT_CUSTOM_THEME[f.key]);

        const colorInput = el('input', 'ciyu-color-input');
        colorInput.type = 'color';
        colorInput.value = currentVal;
        colorInput.setAttribute('aria-label', `${f.label}取色器`);

        const hexInput = el('input', 'ciyu-input ciyu-hex-input');
        hexInput.type = 'text';
        hexInput.defaultValue = currentVal;
        hexInput.value = currentVal;
        hexInput.maxLength = 7;
        hexInput.setAttribute('aria-label', `${f.label}色值`);

        const commitColor = (nextHex: string) => {
          const safe = normalizeHexColor(nextHex, currentVal);
          if (safe === currentVal) return;
          callbacks.onCustomThemeChange?.({ ...currentCustom, [f.key]: safe });
        };

        colorInput.addEventListener('change', () => {
          hexInput.value = colorInput.value;
          commitColor(colorInput.value);
        });
        hexInput.addEventListener('change', () => {
          const val = hexInput.value.trim();
          if (/^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(val)) {
            const normalized = normalizeHexColor(val.startsWith('#') ? val : `#${val}`, currentVal);
            hexInput.value = normalized;
            colorInput.value = normalized;
            commitColor(normalized);
          } else {
            hexInput.value = currentVal;
          }
        });

        controls.append(colorInput, hexInput);
        row.append(info, controls);
        themeRows.push(row);
      }

      const resetRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const actionsHead = el('div', 'ciyu-slider-head');
      const actions = el('div', 'ciyu-theme-actions');

      const copyThemeBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '复制配色');
      copyThemeBtn.type = 'button';
      copyThemeBtn.addEventListener('click', () => {
        const payload = JSON.stringify(currentCustom);
        const done = () => showCiyuToast('已复制 4 色配色代码，可直接备份或分享', { tone: 'success' });
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(payload).then(done).catch(() => {
            const ta = document.createElement('textarea');
            ta.value = payload;
            applyCssProps(ta, { 'position': 'fixed' });
            applyCssProps(ta, { 'opacity': '0' });
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch {}
            ta.remove();
            done();
          });
        } else {
          done();
        }
      });

      const importForm = el('form', 'ciyu-endpoint-row');
      importForm.hidden = true;
      const importInput = el('input', 'ciyu-input');
      importInput.type = 'text';
      importInput.placeholder = '粘贴配色 JSON 或 4 个 #hex 色值…';
      importInput.setAttribute('aria-label', '导入配色代码');
      const applyImportBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '应用');
      applyImportBtn.type = 'submit';
      importForm.append(importInput, applyImportBtn);
      importForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const raw = importInput.value.trim();
        if (!raw) return;
        let parsed: Partial<CiyuCustomThemeColors> | null = null;
        try {
          const obj = JSON.parse(raw);
          if (obj && typeof obj === 'object') parsed = obj;
        } catch {
          const hexes = raw.match(/#[0-9a-fA-F]{3,6}\b/g);
          if (hexes && hexes.length >= 4) {
            parsed = {
              accent: hexes[0],
              canvasBg: hexes[1],
              surfaceBg: hexes[2],
              textPrimary: hexes[3],
            };
          }
        }
        if (!parsed) {
          showCiyuToast('未识别到有效配色代码，请粘贴 JSON 或 4 个 #hex 色值', { tone: 'warning' });
          return;
        }
        const next: CiyuCustomThemeColors = {
          accent: normalizeHexColor(parsed.accent, currentCustom.accent),
          canvasBg: normalizeHexColor(parsed.canvasBg, currentCustom.canvasBg),
          surfaceBg: normalizeHexColor(parsed.surfaceBg, currentCustom.surfaceBg),
          textPrimary: normalizeHexColor(parsed.textPrimary, currentCustom.textPrimary),
        };
        importForm.hidden = true;
        importInput.value = '';
        callbacks.onCustomThemeChange?.(next);
        showCiyuToast('已导入并应用自定义配色', { tone: 'success' });
      });

      const importToggleBtn = el('button', 'ciyu-mini-btn', '导入配色');
      importToggleBtn.type = 'button';
      importToggleBtn.addEventListener('click', () => {
        importForm.hidden = !importForm.hidden;
        if (!importForm.hidden) importInput.focus();
      });

      const resetCustomBtn = el('button', 'ciyu-mini-btn', '重置色值');
      resetCustomBtn.type = 'button';
      resetCustomBtn.addEventListener('click', () =>
        callbacks.onCustomThemeChange?.({ ...DEFAULT_CUSTOM_THEME })
      );
      const backSysBtn = el('button', 'ciyu-mini-btn', '切回默认');
      backSysBtn.type = 'button';
      backSysBtn.addEventListener('click', () => callbacks.onSelectColorTheme?.('system'));

      actions.append(copyThemeBtn, importToggleBtn, resetCustomBtn, backSysBtn);
      actionsHead.append(el('span', 'ciyu-toggle-desc', '分享与重置'), actions);
      resetRow.append(actionsHead, importForm);
      themeRows.push(resetRow);
    }

    appearancePane.appendChild(
      createAppleGroup(
        '主题配色',
        themeRows,
        '除系统黑白默认外，内置 Catppuccin、Nord、Rosé Pine、Everforest、Solarized 等 MIT 开源色板，并支持 4 色自定义实时预览。'
      )
    );

    // iOS 27 Liquid Glass 与无障碍分组
    const glassActive =
      props.preferences.liquidGlass && !props.preferences.reducedTransparency;
    const glassOpacity =
      typeof props.preferences.glassOpacity === 'number'
        ? Math.max(10, Math.min(100, Math.round(props.preferences.glassOpacity)))
        : 42;

    const opacityRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    if (!glassActive) opacityRow.classList.add('ciyu-slider-row--disabled');
    const opacityHead = el('div', 'ciyu-slider-head');
    const opacityLead = el('div', 'ciyu-apple-row-lead');
    opacityLead.append(
      createSquircleIcon('sparkles', 'cyan'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '玻璃不透明度'),
          el('span', 'ciyu-toggle-desc', 'iOS 27 水晶通透曲线，数值越低越晶莹透底')
        );
        return t;
      })()
    );
    const opacityValueBadge = el('span', 'ciyu-apple-value', `${glassOpacity}%`);
    opacityHead.append(opacityLead, opacityValueBadge);

    const opacitySliderWrap = el('div', 'ciyu-opacity-slider-wrap');
    const opacitySlider = el('input', 'ciyu-opacity-slider');
    opacitySlider.type = 'range';
    opacitySlider.min = '10';
    opacitySlider.max = '100';
    opacitySlider.step = '2';
    opacitySlider.defaultValue = String(glassOpacity);
    opacitySlider.value = String(glassOpacity);
    opacitySlider.disabled = !glassActive;
    opacitySlider.setAttribute('aria-label', '玻璃不透明度');
    const updateSliderFill = (pct: number) => {
      const ratio = Math.max(0, Math.min(100, ((pct - 10) / 90) * 100));
      opacitySlider.style.setProperty('--ciyu-slider-pct', `${ratio}%`);
    };
    updateSliderFill(glassOpacity);
    opacitySliderWrap.appendChild(opacitySlider);

    const applyLivePreview = (pct: number) => {
      opacityValueBadge.textContent = `${pct}%`;
      updateSliderFill(pct);
      const host = root.closest<HTMLElement>('.ciyu-ui');
      if (host && glassActive) {
        const glassPct = Math.max(10, Math.min(96, Math.round(pct * 0.62)));
        const elevatedPct = Math.max(16, Math.min(96, Math.round(pct * 0.78)));
        const readingPct = Math.max(14, Math.min(96, Math.round(pct * 0.74)));
        const stickyPct = Math.min(94, Math.max(46, Math.round(pct * 0.86)));
        const blurPx = Math.round(8 + ((100 - pct) / 90) * 6);
        const blurHeavyPx = Math.round(11 + ((100 - pct) / 90) * 7);
        host.style.setProperty('--ciyu-glass-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${glassPct}%, transparent)`);
        host.style.setProperty('--ciyu-glass-bg-elevated', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${elevatedPct}%, transparent)`);
        host.style.setProperty('--ciyu-reading-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${readingPct}%, transparent)`);
        host.style.setProperty('--ciyu-sticky-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${stickyPct}%, transparent)`);
        host.style.setProperty('--ciyu-glass-blur', `${blurPx}px`);
        host.style.setProperty('--ciyu-glass-blur-heavy', `${blurHeavyPx}px`);
      }
    };

    opacitySlider.addEventListener('input', () => applyLivePreview(Number(opacitySlider.value)));
    opacitySlider.addEventListener('change', () =>
      callbacks.onGlassOpacityChange?.(Number(opacitySlider.value))
    );

    const quickRow = el('div', 'ciyu-theme-actions');
    for (const p of [
      { label: '极透 24%', val: 24 },
      { label: '清透 42%', val: 42 },
      { label: '默认 58%', val: 58 },
      { label: '柔和 76%', val: 76 },
      { label: '实色 94%', val: 94 },
    ]) {
      const qBtn = el(
        'button',
        glassOpacity === p.val ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        p.label
      );
      qBtn.type = 'button';
      qBtn.disabled = !glassActive;
      qBtn.addEventListener('click', () => {
        opacitySlider.value = String(p.val);
        updateSliderFill(p.val);
        applyLivePreview(p.val);
        callbacks.onGlassOpacityChange?.(p.val);
      });
      quickRow.appendChild(qBtn);
    }
    opacityRow.append(opacityHead, opacitySliderWrap, quickRow);

    const pmState = getProMotionState();
    const proMotionRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const pmLead = el('div', 'ciyu-apple-row-lead');
    pmLead.appendChild(createSquircleIcon('sparkles', 'green'));
    const pmText = el('div', 'ciyu-toggle-text');
    pmText.append(
      el('span', 'ciyu-toggle-title', '自适应 ProMotion 刷新率'),
      el('span', 'ciyu-toggle-desc', '自动探测屏幕 60Hz / 90Hz / 120Hz，动态调节弹簧时长与模糊预算，静止 0 消耗')
    );
    pmLead.appendChild(pmText);

    const pmRight = el('div', 'ciyu-toolbar-actions');
    const pmBadge = el(
      'span',
      pmState.tier === 'promotion'
        ? 'ciyu-badge ciyu-badge--ok'
        : pmState.tier === 'high'
        ? 'ciyu-badge ciyu-badge--accent'
        : 'ciyu-badge ciyu-badge--neutral',
      pmState.label
    );
    proMotionBadgeEl = pmBadge;
    const pmReprobeBtn = el('button', 'ciyu-mini-btn', '重测');
    pmReprobeBtn.type = 'button';
    pmReprobeBtn.title = '重新采样当前显示器刷新率（跨屏或切换省电模式后可手动刷新）';
    pmReprobeBtn.addEventListener('click', () => {
      probeDisplayRefreshRate(true, (state) => {
        showCiyuToast(`当前屏幕刷新率：${state.label}`, { tone: 'success' });
      });
    });
    pmRight.append(pmBadge, pmReprobeBtn);
    proMotionRow.append(pmLead, pmRight);

    appearancePane.appendChild(
      createAppleGroup(
        'LIQUID GLASS 材质与无障碍',
        [
          createToggleRow({
            title: 'Liquid Glass 清透材质',
            description: '液态玻璃、磨砂透底与高光边缘',
            icon: 'sparkles',
            tone: 'cyan',
            checked: glassActive,
            onChange: (next) => callbacks.onToggleLiquidGlass?.(next),
          }),
          opacityRow,
          proMotionRow,
          createToggleRow({
            title: '边缘微折射效果',
            description: '在玻璃壳层边缘叠加低幅度光学折射',
            icon: 'layers',
            tone: 'blue',
            checked: props.preferences.edgeRefraction && glassActive,
            disabled: !glassActive,
            onChange: (next) => callbacks.onToggleEdgeRefraction?.(next),
          }),
          createToggleRow({
            title: '降低透明度（纯色模式）',
            description: '关闭半透明与折射，切换高对比纯色表面',
            icon: 'sliders',
            tone: 'gray',
            checked: props.preferences.reducedTransparency || !props.preferences.liquidGlass,
            onChange: (next) => callbacks.onToggleReducedTransparency?.(next),
          }),
          createToggleRow({
            title: '减少动态效果',
            description: '关闭弹簧滑移与微交互过渡，适配系统无障碍偏好',
            icon: 'refresh-cw',
            tone: 'blue',
            checked: props.preferences.reducedMotion,
            onChange: (next) => callbacks.onToggleReducedMotion?.(next),
          }),
        ]
      )
    );

    // ==================== 分类 B：朗读与发音 ====================
    const speechPane = el('div', 'ciyu-apple-pane');
    speechPane.dataset.applePane = 'speech';
    speechPane.appendChild(el('h3', 'ciyu-apple-pane-title', '朗读与发音'));

    const speechEngine = props.speechEngine ?? 'human';
    const speechAccent = props.speechAccent ?? 'us';

    const engineRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const engineLead = el('div', 'ciyu-apple-row-lead');
    engineLead.append(
      createSquircleIcon('volume-2', 'pink'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '发音来源'),
          el('span', 'ciyu-toggle-desc', speechEngine === 'human' ? '真人播音优先，离线回退' : '仅使用系统离线语音')
        );
        return t;
      })()
    );
    engineRow.append(
      engineLead,
      createAppleSegmented(
        [
          { id: 'human' as const, label: '真人优先' },
          { id: 'system' as const, label: '系统离线' },
        ],
        speechEngine,
        (id) => callbacks.onSpeechEngineChange?.(id),
        '朗读发音来源'
      )
    );

    const accentRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const accentLead = el('div', 'ciyu-apple-row-lead');
    accentLead.append(
      createSquircleIcon('headphones', 'pink'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '英语口音'),
          el('span', 'ciyu-toggle-desc', '适用于单词与整句朗读')
        );
        return t;
      })()
    );
    accentRow.append(
      accentLead,
      createAppleSegmented(
        [
          { id: 'us' as const, label: '美音 US' },
          { id: 'uk' as const, label: '英音 UK' },
        ],
        speechAccent,
        (id) => callbacks.onSpeechAccentChange?.(id),
        '英语口音偏好'
      )
    );

    const previewRow = el('div', 'ciyu-apple-row');
    previewRow.append(
      el('span', 'ciyu-toggle-title', '试听效果'),
      (() => {
        const btns = el('div', 'ciyu-theme-actions');
        const previewWordBtn = el('button', 'ciyu-mini-btn');
        previewWordBtn.type = 'button';
        previewWordBtn.append(createIcon('volume-2', 'sm'), el('span', undefined, 'resilience'));
        previewWordBtn.addEventListener('click', () => callbacks.onPreviewSpeech?.('resilience'));
        const previewSentBtn = el('button', 'ciyu-mini-btn');
        previewSentBtn.type = 'button';
        previewSentBtn.append(createIcon('volume-2', 'sm'), el('span', undefined, '英文整句'));
        previewSentBtn.addEventListener('click', () =>
          callbacks.onPreviewSpeech?.('They have helped boost the local economy.')
        );
        btns.append(previewWordBtn, previewSentBtn);
        return btns;
      })()
    );

    speechPane.appendChild(
      createAppleGroup(
        '英语真人发音',
        [engineRow, accentRow, previewRow],
        '单词与短语优先使用有道真人录音并自动本地缓存，整句优先自然语音，离线自动优选系统原生自然音色。'
      )
    );

    if (props.nativeDictionaries) {
      const dictRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
      const dLead = el('div', 'ciyu-apple-row-lead');
      dLead.append(
        createSquircleIcon('book-open', 'green'),
        (() => {
          const t = el('div', 'ciyu-toggle-text');
          t.append(
            el('span', 'ciyu-toggle-title', 'macOS 桌面词典联动'),
            el('span', 'ciyu-toggle-desc', '可交给系统词典、有道桌面或 Easydict')
          );
          return t;
        })()
      );
      const link = el('a', 'ciyu-mini-btn', 'Easydict 发布页');
      link.href = 'https://github.com/tisfeng/Easydict/releases';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      dictRow.append(dLead, link);
      speechPane.appendChild(createAppleGroup('桌面词典', [dictRow]));
    }

    // ==================== 分类 C：AI 与本地模型 ====================
    const modelPane = el('div', 'ciyu-apple-pane');
    modelPane.dataset.applePane = 'model';
    modelPane.appendChild(el('h3', 'ciyu-apple-pane-title', props.isMobile ? 'AI 模型（免 Ollama）' : 'AI 与本地模型'));

    // 云端 API 模型（免 Ollama · 全端通用，iPad 推荐）
    if (callbacks.onCloudApiChange) {
      const cloud = props.cloudApi ?? {
        enabled: false,
        preset: 'siliconflow' as const,
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'Qwen/Qwen2.5-7B-Instruct',
        apiKey: '',
      };
      const CLOUD_PRESETS: Array<{
        id: 'siliconflow' | 'zhipu' | 'deepseek' | 'custom';
        label: string;
        baseUrl: string;
        model: string;
        keyUrl?: string;
      }> = [
        { id: 'siliconflow', label: '硅基流动(免费)', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct', keyUrl: 'https://cloud.siliconflow.cn/account/ak' },
        { id: 'zhipu', label: '智谱(免费·极速)', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys' },
        { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', keyUrl: 'https://platform.deepseek.com/api_keys' },
        { id: 'custom', label: '自定义', baseUrl: cloud.baseUrl || '', model: cloud.model || '' },
      ];
      const activePreset = CLOUD_PRESETS.find((p) => p.id === cloud.preset) ?? CLOUD_PRESETS[0];

      const cloudToggleRow = createToggleRow({
        title: '启用云端 API（免装 Ollama）',
        description: 'iPad 与桌面通用：填一个 API Key 即可随时 AI 翻译与拆词根，彻底不用装 Ollama',
        icon: 'sparkles',
        tone: 'blue',
        checked: Boolean(cloud.enabled),
        onChange: (next) => callbacks.onCloudApiChange?.({ enabled: next }),
      });

      const presetRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const presetPills = el('div', 'ciyu-toolbar-actions');
      for (const p of CLOUD_PRESETS) {
        const pBtn = el(
          'button',
          cloud.preset === p.id ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
          p.label
        );
        pBtn.type = 'button';
        pBtn.addEventListener('click', () => {
          callbacks.onCloudApiChange?.(
            p.id === 'custom'
              ? { preset: 'custom' }
              : { preset: p.id, baseUrl: p.baseUrl, model: p.model }
          );
        });
        presetPills.appendChild(pBtn);
      }
      presetRow.appendChild(presetPills);

      const cloudFormRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const keyInput = el('input', 'ciyu-input');
      keyInput.type = 'password';
      keyInput.defaultValue = cloud.apiKey || '';
      keyInput.placeholder = '粘贴 API Key（如 sk-...）';
      keyInput.setAttribute('aria-label', '云端 API Key');

      const modelInput = el('input', 'ciyu-input');
      modelInput.type = 'text';
      modelInput.defaultValue = cloud.model || '';
      modelInput.placeholder = '模型名（如 Qwen/Qwen2.5-7B-Instruct）';
      modelInput.setAttribute('aria-label', '云端模型名');

      const urlInput = el('input', 'ciyu-input');
      urlInput.type = 'url';
      urlInput.defaultValue = cloud.baseUrl || '';
      urlInput.placeholder = '接口地址（如 https://api.siliconflow.cn/v1）';
      urlInput.setAttribute('aria-label', '云端接口地址');

      const cloudBtnRow = el('div', 'ciyu-toolbar-actions');
      if (activePreset.keyUrl) {
        const getKeyLink = el('a', 'ciyu-mini-btn', '免费领 Key ↗');
        getKeyLink.href = activePreset.keyUrl;
        getKeyLink.target = '_blank';
        getKeyLink.rel = 'noopener noreferrer';
        cloudBtnRow.appendChild(getKeyLink);
      }

      const pasteKeyBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '剪贴板一键填入并启用');
      pasteKeyBtn.type = 'button';
      pasteKeyBtn.addEventListener('click', async () => {
        try {
          const clip = (await navigator.clipboard.readText()).trim();
          if (!clip || clip.length < 10 || /\s/.test(clip)) {
            pasteKeyBtn.textContent = '剪贴板无有效 Key';
            window.setTimeout(() => { pasteKeyBtn.textContent = '剪贴板一键填入并启用'; }, 2000);
            return;
          }
          keyInput.value = clip;
          callbacks.onCloudApiChange?.({
            enabled: true,
            apiKey: clip,
            model: modelInput.value.trim() || activePreset.model,
            baseUrl: urlInput.value.trim() || activePreset.baseUrl,
          });
          window.setTimeout(() => callbacks.onTestCloudApi?.(), 150);
        } catch {
          pasteKeyBtn.textContent = '请手动粘贴到上方输入框';
          window.setTimeout(() => { pasteKeyBtn.textContent = '剪贴板一键填入并启用'; }, 2200);
        }
      });

      const saveCloudBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '保存配置');
      saveCloudBtn.type = 'button';
      saveCloudBtn.addEventListener('click', () => {
        callbacks.onCloudApiChange?.({
          apiKey: keyInput.value.trim(),
          model: modelInput.value.trim(),
          baseUrl: urlInput.value.trim(),
        });
      });

      const testCloudBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '保存并测试连接');
      testCloudBtn.type = 'button';
      testCloudBtn.addEventListener('click', async () => {
        callbacks.onCloudApiChange?.({
          enabled: true,
          apiKey: keyInput.value.trim(),
          model: modelInput.value.trim(),
          baseUrl: urlInput.value.trim(),
        });
        window.setTimeout(() => callbacks.onTestCloudApi?.(), 120);
      });
      cloudBtnRow.append(pasteKeyBtn, saveCloudBtn, testCloudBtn);
      cloudFormRow.append(keyInput, modelInput, urlInput, cloudBtnRow);

      modelPane.appendChild(
        createAppleGroup('云端 API 模型（免 Ollama · 支持免费额度）', [cloudToggleRow, presetRow, cloudFormRow])
      );
    }

    // Ollama 连接状态分组
    const connStatusRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const connLead = el('div', 'ciyu-apple-row-lead');
    connLead.append(
      createSquircleIcon('sliders', 'indigo'),
      el('span', 'ciyu-toggle-title', 'Ollama 本地服务')
    );
    const meta = connectionMeta(props.connectionStatus);
    const pill = el('span', meta.pillClass);
    pill.append(el('span', meta.dotClass), el('span', undefined, meta.label));
    connStatusRow.append(connLead, pill);

    const epRowWrap = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const epRow = el('div', 'ciyu-endpoint-row');
    const epInput = el('input', 'ciyu-input');
    epInput.type = 'url';
    epInput.defaultValue = props.endpoint;
    epInput.placeholder = 'http://127.0.0.1:11434';
    epInput.setAttribute('aria-label', 'Ollama 服务地址');

    const checkBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
    checkBtn.type = 'button';
    checkBtn.disabled = props.connectionStatus === 'checking' || Boolean(props.deletingModelId);
    checkBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '检测'));
    checkBtn.addEventListener('click', () => {
      if (epInput.value.trim() !== props.endpoint) callbacks.onEndpointChange?.(epInput.value.trim());
      else callbacks.onCheckConnection?.();
    });
    epInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        checkBtn.click();
      }
    });
    epRow.append(epInput, checkBtn);
    epRowWrap.appendChild(epRow);

    const connFooterRow = el('div', 'ciyu-apple-row');
    const ollamaBtn = el(
      'button',
      props.connectionStatus === 'connected' ? 'ciyu-mini-btn' : 'ciyu-mini-btn ciyu-mini-btn--accent',
      props.isMobile
        ? 'iPad 局域网接入向导'
        : props.connectionStatus === 'connected'
        ? '启动 / 更新 Ollama'
        : '傻瓜式一键安装 Ollama'
    );
    ollamaBtn.type = 'button';
    ollamaBtn.title = props.isMobile
      ? '查看 iPad 通过同 Wi-Fi 连接电脑 Ollama 的 3 步向导'
      : '已安装直接启动 Ollama；未安装打开傻瓜式一键安装向导';
    ollamaBtn.addEventListener('click', () => callbacks.onInstallOllama?.());
    connFooterRow.append(
      el(
        'span',
        'ciyu-toggle-desc',
        props.connectionDetail || (props.isMobile ? '离线查词免装模型；需 AI 翻译时可连电脑 Ollama' : '仅连接本机回环地址 127.0.0.1')
      ),
      ollamaBtn
    );

    modelPane.appendChild(createAppleGroup('服务连接', [connStatusRow, epRowWrap, connFooterRow]));

    // 自动发现本机模型（若有）
    if (props.discovery && callbacks.onDiscoverModels) {
      const discTopRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
      const dLead = el('div', 'ciyu-apple-row-lead');
      dLead.append(
        createSquircleIcon('search', 'purple'),
        (() => {
          const t = el('div', 'ciyu-toggle-text');
          t.append(
            el('span', 'ciyu-toggle-title', '自动发现本机模型'),
            el(
              'span',
              'ciyu-toggle-desc',
              props.inference ? `当前使用：${props.inference.model}` : '检测 Ollama、LM Studio 及兼容端口'
            )
          );
          return t;
        })()
      );
      const searchBtn = el(
        'button',
        'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
        props.discovery.status === 'finding' ? '检测中…' : '搜索本机模型'
      );
      searchBtn.type = 'button';
      searchBtn.disabled = props.discovery.status === 'finding';
      searchBtn.addEventListener('click', () => callbacks.onDiscoverModels?.());
      discTopRow.append(dLead, searchBtn);

      const discRows: HTMLElement[] = [discTopRow];
      if (props.discovery.status === 'ready' && !props.discovery.models.length) {
        const emptyRow = el('div', 'ciyu-apple-row');
        emptyRow.appendChild(el('span', 'ciyu-toggle-desc', '未发现可用的本机模型，请先启动本地服务。'));
        discRows.push(emptyRow);
      }
      for (const item of props.discovery.models) {
        const row = el('div', 'ciyu-apple-row');
        const info = el('div', 'ciyu-model-info');
        info.append(
          el('strong', 'ciyu-model-name', item.model),
          el('span', 'ciyu-toggle-desc', `${item.label} · ${item.port}`)
        );
        const use = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '接入');
        use.type = 'button';
        use.addEventListener('click', () => callbacks.onUseDiscovered?.(item));
        row.append(info, use);
        discRows.push(row);
      }
      modelPane.appendChild(createAppleGroup('本机兼容推理服务', discRows));
    }

    // 翻译与释义模型列表
    const modelRows: HTMLElement[] = [];
    const curModelRow = el('div', 'ciyu-apple-row');
    curModelRow.append(
      el('span', 'ciyu-toggle-title', '当前选定模型'),
      el(
        'span',
        'ciyu-apple-value',
        'Ollama：' +
          props.selectedModelId +
          (props.models.some((m) => m.id === props.selectedModelId && m.installed) ? '' : '（未安装）')
      )
    );
    modelRows.push(curModelRow);

    for (const model of props.models) {
      const selected = model.id === props.selectedModelId && !props.inference;
      const row = el('div', 'ciyu-apple-row ciyu-model-option');
      row.setAttribute('data-selected', String(selected));
      const info = el('div', 'ciyu-model-info');
      info.append(
        el('span', 'ciyu-model-name', model.name),
        el('span', 'ciyu-model-desc', `${model.sizeLabel} · ${model.recommendation}`)
      );

      if (model.installed) {
        const useBtn = el(
          'button',
          selected ? 'ciyu-btn ciyu-btn--saved ciyu-btn--sm' : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
          selected ? '使用中' : '切换'
        );
        useBtn.type = 'button';
        useBtn.setAttribute('aria-pressed', String(selected));
        useBtn.disabled = Boolean(props.deletingModelId);
        useBtn.addEventListener('click', () => callbacks.onSelectModel?.(model.id));
        const actions = el('div', 'ciyu-model-actions');
        actions.appendChild(useBtn);
        if (callbacks.onDeleteModel) {
          const deleting = props.deletingModelId === model.id;
          const remove = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', deleting ? '删除中…' : '删除');
          remove.type = 'button';
          remove.setAttribute('aria-label', '删除本地模型 ' + model.name);
          remove.disabled =
            Boolean(props.deletingModelId) ||
            props.download.status === 'downloading' ||
            props.connectionStatus !== 'connected';
          remove.addEventListener('click', () => callbacks.onDeleteModel?.(model.id));
          actions.appendChild(remove);
        }
        row.append(info, actions);
      } else {
        const isDownloadingThis =
          props.download.status === 'downloading' && props.download.modelId === model.id;
        const dlBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        dlBtn.type = 'button';
        dlBtn.disabled = props.download.status === 'downloading' || Boolean(props.deletingModelId);
        dlBtn.append(
          createIcon('download', 'sm'),
          el('span', undefined, isDownloadingThis ? '下载中…' : '下载')
        );
        dlBtn.addEventListener('click', () => callbacks.onStartDownload?.(model.id));
        row.append(info, dlBtn);
      }
      modelRows.push(row);
    }

    if (callbacks.onCustomModel) {
      const formRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const form = el('form', 'ciyu-endpoint-row');
      const custom = el('input', 'ciyu-input');
      custom.placeholder = '输入本地模型名称（如 qwen2.5:1.5b）';
      custom.setAttribute('aria-label', '本地模型名称');
      custom.required = true;
      custom.maxLength = 200;
      const add = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '选择');
      add.type = 'submit';
      form.append(custom, add);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        callbacks.onCustomModel?.(custom.value.trim());
      });
      formRow.appendChild(form);
      modelRows.push(formRow);
    }

    if (props.download.status !== 'idle') {
      const dlRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const dlBox = el('div', 'ciyu-download-box');
      const dlMeta = el('div', 'ciyu-download-meta');
      if (props.download.status === 'downloading') {
        dlMeta.append(
          el('strong', undefined, `正在拉取 ${props.download.modelId ?? ''}`),
          el('span', undefined, `${props.download.progressPercent}%`)
        );
        const track = el('div', 'ciyu-progress-track');
        track.setAttribute('role', 'progressbar');
        track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', '100');
        track.setAttribute('aria-valuenow', String(props.download.progressPercent));
        const fill = el('div', 'ciyu-progress-fill');
        fill.style.width = `${props.download.progressPercent}%`;
        track.appendChild(fill);
        const bottom = el('div', 'ciyu-download-meta');
        bottom.appendChild(
          el(
            'span',
            undefined,
            [props.download.downloadedLabel, props.download.speedLabel].filter(Boolean).join(' · ')
          )
        );
        const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => callbacks.onCancelDownload?.());
        bottom.appendChild(cancelBtn);
        dlBox.append(dlMeta, track, bottom);
      } else if (props.download.status === 'completed') {
        dlMeta.append(
          el('span', undefined, `${props.download.modelId ?? '模型'} 已下载就绪`),
          el('span', 'ciyu-status-pill ciyu-status-pill--ok', '100%')
        );
        dlBox.appendChild(dlMeta);
      } else if (props.download.status === 'error') {
        dlMeta.append(
          el('span', undefined, props.download.errorMessage ?? '模型下载中断'),
          el('span', 'ciyu-status-pill ciyu-status-pill--error', '失败')
        );
        const retryBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        retryBtn.type = 'button';
        retryBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重试下载'));
        retryBtn.addEventListener('click', () =>
          callbacks.onRetryDownload?.(props.download.modelId ?? props.selectedModelId)
        );
        dlBox.append(dlMeta, retryBtn);
      }
      dlRow.appendChild(dlBox);
      modelRows.push(dlRow);
    }

    const easterEggModels: ReadonlyArray<{
      id: string;
      name: string;
      size: string;
      tag: string;
      reply: string;
    }> = [
      {
        id: 'lingbao-honor:v99',
        name: '王者灵宝',
        size: '0.01 GB',
        tag: '峡谷伴学',
        reply: '🦊 王者灵宝正在峡谷帮你抢蓝 Buff，暂时没空背单词，请选用上方正经本地模型~',
      },
      {
        id: 'talking-tom:pro',
        name: '会说话的汤姆猫',
        size: '1.14 MB',
        tag: '复读机引擎',
        reply: '🐱 汤姆猫只会用尖嗓子学你读单词，不会拆解词根，还是交给 Qwen 吧！',
      },
    ];

    for (const egg of easterEggModels) {
      const eggRow = el('div', 'ciyu-apple-row');
      const eggLead = el('div', 'ciyu-toggle-text');
      const eggHead = el('div', 'ciyu-paper-info');
      eggHead.append(
        el('span', 'ciyu-toggle-title', egg.name),
        el('span', 'ciyu-badge ciyu-badge--neutral', egg.tag)
      );
      eggLead.append(
        eggHead,
        el('span', 'ciyu-toggle-desc', `${egg.id} · ${egg.size}`)
      );
      const eggBtn = el('button', 'ciyu-mini-btn', '选用');
      eggBtn.type = 'button';
      eggBtn.addEventListener('click', () => {
        showCiyuToast(egg.reply, { tone: 'info' });
      });
      eggRow.append(eggLead, eggBtn);
      modelRows.push(eggRow);
    }

    modelPane.appendChild(createAppleGroup('翻译与释义模型', modelRows));

    // 测试翻译分组
    const testTopRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const testLead = el('div', 'ciyu-apple-row-lead');
    testLead.append(
      createSquircleIcon('sparkles', 'purple'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '测试翻译连通性'),
          el('span', 'ciyu-toggle-desc', `测试词：${props.translationTest.sampleText}`)
        );
        return t;
      })()
    );
    const runBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    runBtn.type = 'button';
    runBtn.disabled = props.translationTest.status === 'running';
    runBtn.append(
      createIcon(props.translationTest.status === 'error' ? 'refresh-cw' : 'sparkles', 'sm'),
      el(
        'span',
        undefined,
        props.translationTest.status === 'running'
          ? '测试中…'
          : props.translationTest.status === 'error'
            ? '重试测试'
            : '运行测试'
      )
    );
    runBtn.addEventListener('click', () => {
      if (props.translationTest.status === 'error') callbacks.onRetryTranslationTest?.();
      else callbacks.onRunTranslationTest?.();
    });
    testTopRow.append(testLead, runBtn);

    const testRows: HTMLElement[] = [testTopRow];
    if (props.translationTest.status === 'success' && props.translationTest.outputText) {
      const okRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const okBox = el('div', 'ciyu-test-result ciyu-test-result--ok');
      okBox.append(
        el('div', undefined, props.translationTest.outputText),
        el('span', 'ciyu-next-review-tag', `响应正常 · 耗时 ${props.translationTest.latencyMs ?? 420} ms`)
      );
      okRow.appendChild(okBox);
      testRows.push(okRow);
    } else if (props.translationTest.status === 'error') {
      const errRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const errBox = el('div', 'ciyu-test-result ciyu-test-result--error');
      errBox.setAttribute('role', 'alert');
      errBox.appendChild(
        el(
          'div',
          undefined,
          props.translationTest.errorMessage ?? '翻译测试超时：请检查本地 Ollama 是否已加载对应模型。'
        )
      );
      errRow.appendChild(errBox);
      testRows.push(errRow);
    }
    modelPane.appendChild(createAppleGroup('翻译自检', testRows));

    // ==================== 分类 D：笔记与归档 ====================
    const vaultPane = el('div', 'ciyu-apple-pane');
    vaultPane.dataset.applePane = 'vault';
    vaultPane.appendChild(el('h3', 'ciyu-apple-pane-title', '笔记与归档'));

    if (props.archiveFolder !== undefined) {
      const dirRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const dirLead = el('div', 'ciyu-apple-row-lead');
      dirLead.append(
        createSquircleIcon('calendar-days', 'orange'),
        (() => {
          const t = el('div', 'ciyu-toggle-text');
          t.append(
            el('span', 'ciyu-toggle-title', '每日词汇归档目录'),
            el('span', 'ciyu-toggle-desc', '以「一词一独立块」按日期归档，并支持跨天查重跳转')
          );
          return t;
        })()
      );
      const form = el('form', 'ciyu-endpoint-row');
      const folder = el('input', 'ciyu-input');
      folder.defaultValue = props.archiveFolder;
      folder.setAttribute('aria-label', '每日归档目录');
      folder.required = true;
      const save = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '保存目录');
      save.type = 'submit';
      form.append(folder, save);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        callbacks.onArchiveFolderChange?.(folder.value.trim());
      });
      dirRow.append(dirLead, form);

      vaultPane.appendChild(
        createAppleGroup('每日归档与划词上下文', [
          dirRow,
          createToggleRow({
            title: '划词使用附近上下文',
            description: '将选区附近句子一并交给本地模型提升释义准确度',
            icon: 'file-text',
            tone: 'orange',
            checked: Boolean(props.useContext),
            onChange: (next) => callbacks.onContextChange?.(next),
          }),
        ])
      );

      if (!props.isMobile) {
        vaultPane.appendChild(
          createAppleGroup('iPadOS 精读与笔尖交互', [
            createToggleRow({
              title: '精读防弹键盘锁',
              description: 'iPad 默认开启：单点查词绝不弹键盘，双击正文立刻切入编辑模式',
              icon: 'book-open',
              tone: 'blue',
              checked: Boolean(props.ipadReadingLock),
              onChange: (next) => callbacks.onToggleReadingLock?.(next),
            }),
            createToggleRow({
              title: '手指点直接编辑（仅锁笔尖）',
              description: '开启后 Apple Pencil 悬停/点词只查词不弹键盘，手指点击正文直接弹出键盘编辑',
              icon: 'sparkles',
              tone: 'purple',
              checked: Boolean(props.ipadPenOnlyLock),
              onChange: (next) => callbacks.onTogglePenOnlyLock?.(next),
            }),
          ])
        );
      }
    } else {
      const emptyVaultRow = el('div', 'ciyu-apple-row');
      emptyVaultRow.appendChild(el('span', 'ciyu-toggle-desc', '在 Obsidian 仓库内打开设置即可配置每日归档目录。'));
      vaultPane.appendChild(createAppleGroup('每日归档', [emptyVaultRow]));
    }

    // ==================== 分类 E：关于词屿 ====================
    const aboutPane = el('div', 'ciyu-apple-pane');
    aboutPane.dataset.applePane = 'about';
    aboutPane.appendChild(el('h3', 'ciyu-apple-pane-title', '关于词屿'));

    // 自动更新板块（自动查找 GitHub 最新 Release 并一键覆盖更新，严格保留 data.json）
    const upd = props.pluginUpdate ?? {
      repo: '',
      autoCheck: true,
      status: 'idle' as const,
      currentVersion: CIYU_VERSION,
    };

    const updateStatusRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const updLead = el('div', 'ciyu-apple-row-lead');
    updLead.append(
      createSquircleIcon('refresh-cw', upd.status === 'available' || upd.status === 'updated' ? 'green' : 'blue'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        const headLine = el('div', 'ciyu-paper-info');
        headLine.appendChild(el('span', 'ciyu-toggle-title', '软件更新'));
        const badgeText =
          upd.status === 'checking'
            ? '检查中…'
            : upd.status === 'updating'
            ? '正在更新…'
            : upd.status === 'available'
            ? `发现 v${upd.latestVersion}`
            : upd.status === 'updated'
            ? '已更新 · 待重载'
            : upd.status === 'up-to-date'
            ? '已是最新'
            : upd.status === 'error'
            ? '检查失败'
            : `v${upd.currentVersion}`;
        const badgeCls =
          upd.status === 'available' || upd.status === 'updated' || upd.status === 'up-to-date'
            ? 'ciyu-badge ciyu-badge--ok'
            : upd.status === 'error'
            ? 'ciyu-badge ciyu-badge--error'
            : 'ciyu-badge ciyu-badge--neutral';
        headLine.appendChild(el('span', badgeCls, badgeText));
        t.append(
          headLine,
          el(
            'span',
            'ciyu-toggle-desc',
            upd.message ||
              (upd.repo
                ? `当前 v${upd.currentVersion} · 仓库 ${upd.repo}${upd.lastCheckedAt ? ` · 上次检查 ${upd.lastCheckedAt}` : ''}`
                : `当前 v${upd.currentVersion} · 填入 GitHub 仓库（owner/repo）即可自动检查并一键更新`)
          )
        );
        return t;
      })()
    );

    const updActions = el('div', 'ciyu-toolbar-actions');
    if (upd.status === 'updated') {
      const reloadBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '立即重载生效');
      reloadBtn.type = 'button';
      reloadBtn.addEventListener('click', () => callbacks.onReloadPlugin?.());
      updActions.appendChild(reloadBtn);
    } else if (upd.status === 'available') {
      const installBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      installBtn.type = 'button';
      installBtn.append(
        createIcon('download', 'sm'),
        el('span', undefined, `更新到 v${upd.latestVersion}`)
      );
      installBtn.addEventListener('click', () => callbacks.onInstallPluginUpdate?.());
      updActions.appendChild(installBtn);

      if (upd.releaseUrl) {
        const relLinkBtn = el('button', 'ciyu-mini-btn', '查看发布页');
        relLinkBtn.type = 'button';
        relLinkBtn.addEventListener('click', () => window.open(upd.releaseUrl!, '_blank', 'noopener'));
        updActions.appendChild(relLinkBtn);
      }
    } else {
      const checkBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
      checkBtn.type = 'button';
      checkBtn.disabled = upd.status === 'checking' || upd.status === 'updating';
      checkBtn.append(
        createIcon('refresh-cw', 'sm'),
        el('span', undefined, upd.status === 'checking' ? '检查中…' : '检查更新')
      );
      checkBtn.addEventListener('click', () => callbacks.onCheckPluginUpdate?.());
      updActions.appendChild(checkBtn);
    }
    updateStatusRow.append(updLead, updActions);

    const repoRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const repoForm = el('form', 'ciyu-endpoint-row');
    const repoInput = el('input', 'ciyu-input');
    repoInput.type = 'text';
    repoInput.value = upd.repo;
    repoInput.placeholder = 'GitHub 仓库（如 username/ciyu-study 或完整链接）';
    repoInput.setAttribute('aria-label', 'GitHub 仓库地址');
    const repoSaveBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '保存');
    repoSaveBtn.type = 'submit';
    repoForm.append(repoInput, repoSaveBtn);
    repoForm.addEventListener('submit', (e) => {
      e.preventDefault();
      callbacks.onGithubRepoChange?.(repoInput.value.trim());
    });
    repoRow.append(
      el('span', 'ciyu-toggle-desc', '绑定 GitHub 仓库后，自动读取最新 Release 并安全覆盖 main.js / styles.css / manifest.json（不改动 data.json）'),
      repoForm
    );

    const updateRows: HTMLElement[] = [
      updateStatusRow,
      repoRow,
      createToggleRow({
        title: '启动时自动检查更新',
        description: '打开 Obsidian 时在后台静默检查 GitHub 是否有新版本',
        icon: 'sparkles',
        tone: 'cyan',
        checked: upd.autoCheck,
        onChange: (next) => callbacks.onToggleAutoCheckUpdates?.(next),
      }),
    ];

    if ((upd.status === 'available' || upd.status === 'updated') && upd.releaseNotes) {
      const notesRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      notesRow.append(
        el(
          'span',
          'ciyu-toggle-title',
          `${upd.releaseName || `v${upd.latestVersion}`}${upd.publishedAt ? ` · ${upd.publishedAt}` : ''} 更新内容`
        ),
        el('pre', 'ciyu-vault-tree', upd.releaseNotes)
      );
      updateRows.push(notesRow);
    }

    aboutPane.appendChild(createAppleGroup('自动更新（GitHub）', updateRows));

    const heroRow = el('div', 'ciyu-apple-row ciyu-apple-about-hero');
    const brandIcon = el('span', 'ciyu-apple-about-icon');
    brandIcon.appendChild(createBrandLogo());
    const brandInfo = el('div', 'ciyu-toggle-text');
    brandInfo.append(
      el('strong', 'ciyu-apple-about-name', '词屿 · Ciyu Study'),
      el('span', 'ciyu-toggle-desc', `版本 v${CIYU_VERSION} · Obsidian 英语查词、生词复习与六级精听插件`)
    );
    heroRow.append(brandIcon, brandInfo);

    const githubRow = el('button', 'ciyu-apple-row ciyu-apple-row--with-icon ciyu-apple-row--clickable');
    githubRow.type = 'button';
    const repoSlug = upd.repo || 'yannie2025/ciyu-study';
    const githubLead = el('div', 'ciyu-apple-row-lead');
    githubLead.append(
      createSquircleIcon('book-open', 'gray'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '开源仓库（GitHub）'),
          el('span', 'ciyu-toggle-desc', `https://github.com/${repoSlug}`)
        );
        return t;
      })()
    );
    githubRow.append(githubLead, el('span', 'ciyu-apple-value', '打开 ↗'));
    githubRow.addEventListener('click', () =>
      window.open(`https://github.com/${repoSlug}`, '_blank', 'noopener')
    );

    const logToggleRow = el('button', 'ciyu-apple-row ciyu-apple-row--with-icon ciyu-apple-row--clickable');
    logToggleRow.type = 'button';
    logToggleRow.setAttribute('aria-expanded', String(aboutChangelogExpanded));
    const logLead = el('div', 'ciyu-apple-row-lead');
    logLead.append(
      createSquircleIcon('file-text', 'blue'),
      el('span', 'ciyu-toggle-title', '缘起与完整更新日志')
    );
    const logRight = el('span', 'ciyu-apple-value', aboutChangelogExpanded ? '收起 ▴' : `v${CIYU_VERSION} ▾`);
    logToggleRow.append(logLead, logRight);
    logToggleRow.addEventListener('click', () => {
      aboutChangelogExpanded = !aboutChangelogExpanded;
      render();
    });

    const aboutRows: HTMLElement[] = [heroRow, githubRow, logToggleRow];
    if (aboutChangelogExpanded) {
      const logBoxRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const fw = el('div', 'ciyu-changelog-foreword');
      fw.appendChild(el('strong', 'ciyu-changelog-foreword-title', CIYU_CHANGELOG_FOREWORD.title));
      for (const para of CIYU_CHANGELOG_FOREWORD.paragraphs) {
        fw.appendChild(el('p', 'ciyu-changelog-foreword-text', para));
      }
      const list = el('ol', 'ciyu-changelog-list');
      CIYU_CHANGELOG.forEach((entry, idx) => {
        const li = el('li', 'ciyu-changelog-item');
        const head = el('div', 'ciyu-changelog-item-head');
        head.append(
          el(
            'span',
            idx === 0 ? 'ciyu-changelog-ver ciyu-changelog-ver--latest' : 'ciyu-changelog-ver',
            `v${entry.version}`
          ),
          el('span', 'ciyu-changelog-item-title', entry.title),
          el('span', 'ciyu-changelog-date', entry.date)
        );
        const ul = el('ul', 'ciyu-changelog-points');
        for (const pt of entry.highlights) ul.appendChild(el('li', undefined, pt));
        li.append(head, ul);
        list.appendChild(li);
      });
      logBoxRow.append(fw, list);
      aboutRows.push(logBoxRow);
    }

    aboutPane.appendChild(createAppleGroup('通用信息', aboutRows));

    // ==================== 分类 B：离线词库 ====================
    const dictionariesPane = el('div', 'ciyu-apple-pane');
    dictionariesPane.dataset.applePane = 'dictionaries';
    dictionariesPane.appendChild(el('h3', 'ciyu-apple-pane-title', '离线词库'));
    if (props.dictionarySlot) {
      dictionariesPane.appendChild(props.dictionarySlot);
    } else {
      dictionariesPane.appendChild(
        createAppleGroup('词库包', [
          el('div', 'ciyu-apple-row', '暂无可管理的离线词库包。'),
        ])
      );
    }

    detail.append(hotkeysPane, appearancePane, dictionariesPane, speechPane, modelPane, vaultPane, aboutPane);
    layout.append(sideNav, detail);
    root.append(narrowBar, layout);
  }

  render();

  return {
    element: root,
    update(nextProps) {
      const focused = root.ownerDocument.activeElement;
      const inputs = Array.from(root.querySelectorAll('input'));
      const edited = inputs
        .filter((input) => input.value !== input.defaultValue)
        .map((input) => [input.getAttribute('aria-label'), input.value] as const);
      const focusLabel = root.contains(focused) ? focused?.getAttribute('aria-label') : null;
      const old = props;
      props = nextProps;
      if (nextProps.requestedCategory && nextProps.requestedCategory !== old.requestedCategory) {
        activeCategory = nextProps.requestedCategory;
        narrowFilter = nextProps.requestedCategory;
      }
      render();
      for (const input of root.querySelectorAll('input')) {
        const label = input.getAttribute('aria-label');
        if (
          (label !== 'Ollama 服务地址' || old.endpoint === props.endpoint) &&
          (label !== '每日归档目录' || old.archiveFolder === props.archiveFolder) &&
          (label !== '本地模型名称' || old.selectedModelId === props.selectedModelId) &&
          (label !== 'GitHub 仓库地址' || old.pluginUpdate?.repo === props.pluginUpdate?.repo) &&
          label !== '玻璃不透明度'
        ) {
          const editedInput = edited.find((item) => item[0] === label);
          if (editedInput) input.value = editedInput[1];
        }
        if (focusLabel && label === focusLabel) input.focus();
      }
      if (focusLabel) {
        Array.from(root.querySelectorAll('button'))
          .find((button) => button.getAttribute('aria-label') === focusLabel)
          ?.focus();
      }
    },
    destroy() {
      stopHotkeyRecording();
      unsubProMotion();
      root.remove();
    },
  };
}
