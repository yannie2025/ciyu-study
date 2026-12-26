import { applyCssProps, cancelFrame, el, scheduleFrame } from '../../dom';
import { createIcon, type IconName } from '../../icons';
import { attachLiquidLens } from '../LiquidSegmented';
import type { OllamaConnectionStatus } from '../../types';

export type AppleSettingsCategory =
  | 'hotkeys'
  | 'appearance'
  | 'dictionaries'
  | 'speech'
  | 'model'
  | 'vault'
  | 'about';

export type SquircleTone =
  | 'blue'
  | 'cyan'
  | 'pink'
  | 'indigo'
  | 'purple'
  | 'orange'
  | 'green'
  | 'gray';

export interface SettingsCategoryDef {
  id: AppleSettingsCategory;
  label: string;
  shortLabel: string;
  icon: IconName;
  tone: SquircleTone;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  highlights: ReadonlyArray<string>;
}

export type TimerScheduler = (fn: () => void, ms: number) => number;
export type TimerClearer = (id: number | null) => void;

export function connectionMeta(status: OllamaConnectionStatus): {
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

export function createSquircleIcon(icon: IconName, tone: SquircleTone): HTMLSpanElement {
  const badge = el('span', `ciyu-squircle ciyu-squircle--${tone}`);
  badge.setAttribute('aria-hidden', 'true');
  badge.appendChild(createIcon(icon, 'sm'));
  return badge;
}

export function createAppleGroup(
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

export function createAppleSegmented<T extends string>(
  options: ReadonlyArray<{ id: T; label: string }>,
  activeId: T,
  onSelect: (id: T) => void,
  ariaLabel: string,
  registerCleanup?: (fn: () => void) => void
): HTMLDivElement {
  const wrap = el('div', 'ciyu-apple-segmented');
  wrap.setAttribute('role', 'group');

  const buttons: HTMLButtonElement[] = [];
  const activeIdx = Math.max(0, options.findIndex((o) => o.id === activeId));

  options.forEach((opt, idx) => {
    const active = idx === activeIdx;
    const btn = el(
      'button',
      active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      opt.label
    );
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(active));
    buttons.push(btn);
    wrap.appendChild(btn);
  });

  const lens = attachLiquidLens({
    container: wrap,
    buttons,
    activeIndex: activeIdx,
    cacheKey: `apple-seg-${ariaLabel}`,
    onSelect: (idx) => {
      const picked = options[idx];
      if (picked && picked.id !== activeId) {
        onSelect(picked.id);
      }
    },
  });
  registerCleanup?.(() => lens.destroy?.());

  return wrap;
}

export function createToggleRow(options: {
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

export interface CreateAppleSideNavOptions {
  categories: ReadonlyArray<SettingsCategoryDef>;
  detail: HTMLElement;
  getActiveCategory: () => AppleSettingsCategory;
  onCategoryChange: (catId: AppleSettingsCategory, syncNarrow: boolean) => void;
  scheduleTimer: TimerScheduler;
  clearTrackedTimer: TimerClearer;
  registerCleanup?: (fn: () => void) => void;
}

/**
 * 宽屏左侧 Apple System Settings 分类导航栏（>= 560px 显示，与顶部导航一致的 iOS 27 悬浮液态玻璃透镜）
 * 支持单击弹簧滑移 + 全平台（macOS / Windows / iPadOS）上下滑动液态玻璃透镜实时切换。
 */
export function createAppleSideNav(options: CreateAppleSideNavOptions): HTMLElement {
  const {
    categories,
    detail,
    getActiveCategory,
    onCategoryChange,
    scheduleTimer,
    clearTrackedTimer,
    registerCleanup,
  } = options;

  const sideNav = el('nav', 'ciyu-glass ciyu-glass-refract ciyu-apple-settings-nav');

  const navLens = el('div', 'ciyu-apple-nav-lens');
  navLens.setAttribute('aria-hidden', 'true');
  sideNav.appendChild(navLens);

  const navButtons: HTMLButtonElement[] = [];
  let navGlideTimer: number | null = null;

  function positionNavLens(index: number, instant = false): void {
    const targetBtn = navButtons[index];
    if (!targetBtn) return;
    const height = targetBtn.offsetHeight || targetBtn.getBoundingClientRect().height;
    if (height <= 0) return;
    const top = targetBtn.offsetTop;
    applyCssProps(navLens, {
      transition: instant ? 'none' : '',
      height: `${height}px`,
      transform: `translate3d(0, ${top.toFixed(1)}px, 0) scale(1, 1)`,
    });
    if (instant) {
      void navLens.offsetHeight;
      applyCssProps(navLens, { transition: '' });
    }
  }

  function selectCategory(catId: AppleSettingsCategory, animate = true): void {
    const prevIdx = categories.findIndex((c) => c.id === getActiveCategory());
    const nextIdx = categories.findIndex((c) => c.id === catId);
    if (nextIdx < 0) return;
    onCategoryChange(catId, true);
    detail.dataset.activeCat = catId;
    detail.dataset.narrowFilter = catId;
    navButtons.forEach((btn, i) => {
      const isCurrent = i === nextIdx;
      btn.classList.toggle('ciyu-apple-nav-item--active', isCurrent);
      btn.setAttribute('aria-current', String(isCurrent));
      delete btn.dataset.dragHover;
    });
    if (animate && prevIdx !== nextIdx) {
      sideNav.dataset.gliding = 'true';
      clearTrackedTimer(navGlideTimer);
      navGlideTimer = scheduleTimer(() => {
        navGlideTimer = null;
        delete sideNav.dataset.gliding;
      }, 380);
    }
    positionNavLens(nextIdx, !animate);
  }

  const initialActive = getActiveCategory();
  for (const cat of categories) {
    const isCurrent = initialActive === cat.id;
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
      clearTrackedTimer(dragHoldTimer);
      dragHoldTimer = null;
    }
    if (dragRaf !== null) {
      cancelFrame(sideNav, dragRaf);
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
    onCategoryChange(catId, false);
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
    const curIdx = categories.findIndex((c) => c.id === getActiveCategory());
    if (curIdx >= 0 && dragSlots[curIdx]) {
      const s = dragSlots[curIdx];
      applyCssProps(navLens, {
        height: `${s.height}px`,
        transform: `translate3d(0, ${s.top.toFixed(1)}px, 0) scale(1.015, 1.02)`,
      });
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
    const lensCenter = visualTop + first.height * 0.5;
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
    applyCssProps(navLens, {
      height: `${targetH}px`,
      transform: `translate3d(0, ${visualTop.toFixed(1)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`,
    });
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
        clearTrackedTimer(dragHoldTimer);
        dragHoldTimer = null;
      }
      enterDragMode();
    }
    if (dragStarted) {
      if (e.cancelable) e.preventDefault();
      if (dragRaf === null) {
        dragRaf = scheduleFrame(sideNav, flushNavDrag);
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
      scheduleTimer(() => {
        suppressNextClick = false;
      }, 120);
      const finalIdx =
        dragHoverIdx >= 0
          ? dragHoverIdx
          : Math.max(0, categories.findIndex((c) => c.id === getActiveCategory()));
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

    const curIdx = Math.max(0, categories.findIndex((c) => c.id === getActiveCategory()));
    dragHoverIdx = curIdx;
    const contentY = e.clientY - rect.top + sideNav.scrollTop;
    const clickedSlot = dragSlots.find((s) => contentY >= s.top && contentY <= s.top + s.height);
    dragGrabOffsetY = clickedSlot
      ? Math.max(8, Math.min(clickedSlot.height - 8, contentY - clickedSlot.top))
      : (dragSlots[curIdx]?.height || 38) * 0.5;

    // 长按 110ms 即可起拖，或纵向移动超过 5px 立即起拖
    clearTrackedTimer(dragHoldTimer);
    dragHoldTimer = scheduleTimer(() => {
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
    const idx = categories.findIndex((c) => c.id === getActiveCategory());
    positionNavLens(idx >= 0 ? idx : 0, true);
  };
  const initRafId = scheduleFrame(sideNav, syncLensNow);
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    let roReady = false;
    ro = new ResizeObserver(() => {
      if (!sideNav.isConnected) {
        ro?.disconnect();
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
  registerCleanup?.(() => {
    cancelFrame(sideNav, initRafId);
    cleanupNavDragListeners();
    ro?.disconnect();
    ro = null;
  });

  return sideNav;
}
