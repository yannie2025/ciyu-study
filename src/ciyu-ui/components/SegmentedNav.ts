import { el, applyCssProps, cancelFrame, scheduleFrame } from '../dom';
import { createIcon, type IconName } from '../icons';
import { normalizeDragVelocity } from '../promotion';
import { isReducedMotionActive, triggerLensBoundaryFeedback } from './LiquidSegmented';
import type { CiyuTabId, UIComponentHandle } from '../types';

export interface SegmentedNavProps {
  activeTab: CiyuTabId;
  dueTodayCount: number;
  hideExamTab?: boolean;
}

export interface SegmentedNavCallbacks {
  onTabChange?: (tab: CiyuTabId) => void;
  onReselectActiveTab?: (tab: CiyuTabId) => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: CiyuTabId;
  label: string;
  fullLabel: string;
  icon: IconName;
}> = [
  { id: 'lookup', label: '查词', fullLabel: '查词', icon: 'search' },
  { id: 'vocabulary', label: '生词', fullLabel: '生词本', icon: 'book-open' },
  { id: 'review', label: '复习', fullLabel: '今日复习', icon: 'layers' },
  { id: 'archive', label: '归档', fullLabel: '每日归档', icon: 'calendar-days' },
  { id: 'exams', label: '题库', fullLabel: '四六级题库', icon: 'file-text' },
];

/**
 * 分段导航控件（iOS 26 / macOS 风格 Liquid Glass 交互式可拖拽液态玻璃胶囊）
 * 支持点击弹簧滑移，以及按住拖动时的液态玻璃放大折射、速度拉伸形变与吸附回弹。
 */
export function createSegmentedNav(
  initialProps: SegmentedNavProps,
  callbacks: SegmentedNavCallbacks = {}
): UIComponentHandle<SegmentedNavProps> {
  let props = initialProps;
  const nav = el('nav', 'ciyu-glass ciyu-glass-refract ciyu-segmented');
  nav.setAttribute('role', 'tablist');

  // 悬浮液态玻璃透镜层（iOS 26 真光学凸透镜水滴：中心清晰放大 + 左右曲壁青蓝/紫红弯曲色散）
  const lens = el('div', 'ciyu-seg-lens');
  lens.setAttribute('aria-hidden', 'true');

  const refractClip = el('div', 'ciyu-seg-refract-clip');
  // 每条折射通道外包一层与水滴等宽（100%）的遮罩视窗，确保遮罩始终锁定在透镜左右曲壁而非整条导航栏
  const buildRefractLayer = (variant: 'center' | 'cyan' | 'magenta') => {
    const zone = el('div', `ciyu-seg-refract-zone ciyu-seg-refract-zone--${variant}`);
    const stage = el('div', `ciyu-seg-refract-stage ciyu-seg-refract-stage--${variant}`);
    for (const item of NAV_ITEMS) {
      const cell = el('div', 'ciyu-seg-refract-item');
      cell.dataset.tabId = item.id;
      cell.append(createIcon(item.icon, 'sm'), el('span', 'ciyu-seg-label', item.label));
      stage.appendChild(cell);
    }
    zone.appendChild(stage);
    return { zone, stage };
  };
  const layerCenter = buildRefractLayer('center');
  const layerCyan = buildRefractLayer('cyan');
  const layerMagenta = buildRefractLayer('magenta');
  const stageCenter = layerCenter.stage;
  const stageCyan = layerCyan.stage;
  const stageMagenta = layerMagenta.stage;
  const refractGloss = el('div', 'ciyu-seg-refract-gloss');
  refractClip.append(layerCyan.zone, layerMagenta.zone, layerCenter.zone, refractGloss);
  lens.appendChild(refractClip);
  nav.appendChild(lens);

  const buttons: HTMLButtonElement[] = [];
  let reviewBadgeEl: HTMLSpanElement | null = null;

  NAV_ITEMS.forEach((item, index) => {
    const btn = el('button', 'ciyu-seg-btn');
    btn.type = 'button';
    btn.dataset.tabId = item.id;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-label', item.fullLabel);
    btn.title = item.fullLabel;
    btn.appendChild(createIcon(item.icon, 'sm'));
    btn.appendChild(el('span', 'ciyu-seg-label', item.label));

    if (item.id === 'review') {
      reviewBadgeEl = el('span', 'ciyu-seg-badge');
      reviewBadgeEl.hidden = true;
      btn.appendChild(reviewBadgeEl);
    }

    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const visibleIndices = NAV_ITEMS.map((it, i) => (props.hideExamTab && it.id === 'exams' ? -1 : i)).filter((i) => i >= 0);
        if (!visibleIndices.length) return;
        let nextIdx = visibleIndices[0];
        if (e.key === 'Home') {
          nextIdx = visibleIndices[0];
        } else if (e.key === 'End') {
          nextIdx = visibleIndices[visibleIndices.length - 1];
        } else {
          const curPos = Math.max(0, visibleIndices.indexOf(index));
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          nextIdx = visibleIndices[(curPos + delta + visibleIndices.length) % visibleIndices.length] ?? 0;
        }
        const next = NAV_ITEMS[nextIdx];
        callbacks.onTabChange?.(next.id);
        scheduleFrame(nav, () => buttons[nextIdx]?.focus());
      }
    });

    buttons.push(btn);
    nav.appendChild(btn);
  });

  function activeIndex(): number {
    return NAV_ITEMS.findIndex((i) => i.id === props.activeTab);
  }

  function positionLensToIndex(index: number, instant = false): void {
    if (index < 0) {
      applyCssProps(lens, { 'opacity': '0' });
      return;
    }
    const targetBtn = buttons[index];
    if (!targetBtn) return;
    applyCssProps(lens, { 'opacity': '' });
    const navRect = nav.getBoundingClientRect();
    const btnRect = targetBtn.getBoundingClientRect();
    if (navRect.width <= 0 || btnRect.width <= 0) {
      // 未挂载或不可见时按实际可见页签数（兼容 4-Tab 极简模式）用百分比兜底
      const visCount = Math.max(1, visibleCount());
      const visPos = Math.min(visCount - 1, Math.max(0, index));
      const pct = 100 / visCount;
      lens.style.width = `calc(${pct}% - 4px)`;
      lens.style.transform = `translate3d(calc(${visPos * 100}% + ${visPos * 2}px), 0, 0) scale(1, 1)`;
      return;
    }
    const left = btnRect.left - navRect.left;
    const width = btnRect.width;
    lens.style.transition = instant ? 'none' : '';
    lens.style.width = `${width}px`;
    lens.style.transform = `translate3d(${left}px, 0, 0) scale(1, 1)`;
  }

  function visibleCount(): number {
    return props.hideExamTab ? NAV_ITEMS.length - 1 : NAV_ITEMS.length;
  }

  function syncSelection(instantLens = false): void {
    const hideExam = Boolean(props.hideExamTab);
    nav.dataset.tabCount = String(visibleCount());
    buttons.forEach((btn, i) => {
      const isExam = NAV_ITEMS[i].id === 'exams';
      btn.hidden = hideExam && isExam;
    });
    for (const stage of [stageCenter, stageCyan, stageMagenta]) {
      const examCell = stage.querySelector<HTMLElement>('[data-tab-id="exams"]');
      if (examCell) examCell.hidden = hideExam;
    }
    const idx = activeIndex();
    buttons.forEach((btn, i) => {
      const selected = i === idx && !btn.hidden;
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = (idx >= 0 && !buttons[idx].hidden ? selected : i === 0) ? 0 : -1;
      delete btn.dataset.dragHover;
    });
    if (reviewBadgeEl) {
      if (props.dueTodayCount > 0) {
        reviewBadgeEl.hidden = false;
        reviewBadgeEl.textContent = props.dueTodayCount > 99 ? '99+' : String(props.dueTodayCount);
        reviewBadgeEl.setAttribute('aria-label', `今日待复习 ${props.dueTodayCount} 项`);
      } else {
        reviewBadgeEl.hidden = true;
      }
    }
    if (!isDragging) {
      positionLensToIndex(idx, instantLens);
    }
  }

  // ---------- Liquid Glass 按住拖动 & 单击跨项弹簧滑移 ----------
  let pointerDown = false;
  let isDragging = false;
  let activePointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let hoveredIdx = -1;
  let settleRaf: number | null = null;
  let holdTimer: number | null = null;
  let glideTimer: number | null = null;
  const pulseTimerRef: { id: number | null } = { id: null };
  let suppressNextClick = false;

  function triggerGlideHighlight(): void {
    nav.dataset.gliding = 'true';
    if (glideTimer) window.clearTimeout(glideTimer);
    glideTimer = window.setTimeout(() => {
      delete nav.dataset.gliding;
      glideTimer = null;
    }, 170);
  }

  let cachedNavRect: DOMRect | null = null;
  let cachedBtnRects: Array<{ left: number; width: number }> = [];
  let cachedStageW = '';
  let cachedReducedTransparency = false;
  let cachedReducedMotion = false;

  function cacheNavGeometry(): void {
    cachedNavRect = nav.getBoundingClientRect();
    cachedBtnRects = buttons.map((b) => {
      const r = b.getBoundingClientRect();
      return { left: r.left - cachedNavRect!.left, width: r.width };
    });
    cachedReducedTransparency = Boolean(
      nav.closest('.ciyu-reduced-transparency, [data-reduced-transparency="true"]')
    );
    cachedReducedMotion = isReducedMotionActive(nav);
    if (cachedNavRect.width > 0) {
      const wPx = `${cachedNavRect.width.toFixed(1)}px`;
      if (wPx !== cachedStageW) {
        cachedStageW = wPx;
        stageCenter.style.width = wPx;
        stageCyan.style.width = wPx;
        stageMagenta.style.width = wPx;
      }
    }
  }

  function enterDragMode(clientX: number, clientY: number): void {
    if (isDragging) return;
    isDragging = true;
    applyCssProps(lens, { 'opacity': '' });
    nav.dataset.dragging = 'true';
    delete nav.dataset.gliding;
    updateDragLens(clientX, clientY, 0);
  }

  function indexFromClientX(clientX: number): number {
    const navRect = cachedNavRect ?? nav.getBoundingClientRect();
    if (navRect.width <= 0) return activeIndex();
    const visCount = visibleCount();
    const rel = Math.max(0, Math.min(navRect.width - 1, clientX - navRect.left));
    const idx = Math.floor((rel / navRect.width) * visCount);
    return Math.max(0, Math.min(visCount - 1, idx));
  }

  function syncRefractStages(bubbleLeft: number, bubbleW: number, navW: number, stretchDelta: number): void {
    if (cachedReducedTransparency) return;
    const wPx = `${navW.toFixed(1)}px`;
    if (wPx !== cachedStageW) {
      cachedStageW = wPx;
      stageCenter.style.width = wPx;
      stageCyan.style.width = wPx;
      stageMagenta.style.width = wPx;
    }
    const cx = bubbleLeft + bubbleW * 0.5;
    const origin = `${cx.toFixed(1)}px 50%`;
    // 物理凸透镜径向色散（左右曲壁 100% 对称：中心锐利蓝 → 紫红分光 → 外沿青蓝分光）
    const centerSx = 1.12 + stretchDelta * 0.04;
    const centerSy = 1.12;
    const magSx = 1.26 + stretchDelta * 0.07;
    const magSy = 1.12;
    const cyanSx = 1.4 + stretchDelta * 0.1;
    const cyanSy = 1.18;

    stageCenter.style.transformOrigin = origin;
    stageCenter.style.transform = `translate3d(${(-bubbleLeft).toFixed(1)}px, 0, 0) scale(${centerSx.toFixed(3)}, ${centerSy.toFixed(3)})`;

    stageMagenta.style.transformOrigin = origin;
    stageMagenta.style.transform = `translate3d(${(-bubbleLeft).toFixed(1)}px, 0.35px, 0) scale(${magSx.toFixed(3)}, ${magSy.toFixed(3)})`;

    stageCyan.style.transformOrigin = origin;
    stageCyan.style.transform = `translate3d(${(-bubbleLeft).toFixed(1)}px, -0.35px, 0) scale(${cyanSx.toFixed(3)}, ${cyanSy.toFixed(3)})`;
  }

  function updateDragLens(clientX: number, clientY: number, velocityX: number): void {
    const navRect = cachedNavRect ?? nav.getBoundingClientRect();
    if (navRect.width <= 0) return;
    const pad = 4;
    const firstCached = cachedBtnRects[0];
    const baseBtnW = firstCached ? firstCached.width : (navRect.width - pad * 2) / NAV_ITEMS.length;
    // iOS 27 饱满水滴尺寸：横向略宽于单个页签，滑过两图标之间时左右曲壁同时捕获双侧图标色散折射
    const speed = Math.min(28, Math.abs(velocityX));
    const stretchDelta = cachedReducedMotion ? 0 : speed / 28;
    const bubbleW = cachedReducedMotion
      ? baseBtnW
      : Math.min(navRect.width * 0.44, baseBtnW * (1.38 + stretchDelta * 0.08));
    const minLeft = cachedReducedMotion ? 0 : -4;
    const maxLeft = Math.max(minLeft, navRect.width - bubbleW + (cachedReducedMotion ? 0 : 4));
    const pointerX = clientX - navRect.left;
    const rawLeft = pointerX - bubbleW / 2;

    // 边缘柔和橡皮筋阻尼（0.2 系数）
    let clampedLeft = rawLeft;
    if (rawLeft < minLeft) {
      clampedLeft = minLeft - Math.min(8, (minLeft - rawLeft) * 0.2);
    } else if (rawLeft > maxLeft) {
      clampedLeft = maxLeft + Math.min(8, (rawLeft - maxLeft) * 0.2);
    }

    const sheenPct = Math.max(12, Math.min(88, (pointerX / navRect.width) * 100));
    const localLensX = Math.max(12, Math.min(88, ((pointerX - clampedLeft) / Math.max(1, bubbleW)) * 100));
    const localLensY =
      navRect.height > 0
        ? Math.max(10, Math.min(90, ((clientY - navRect.top) / navRect.height) * 100))
        : 20;
    const dragScale = cachedReducedMotion ? 1 : 1.045 + stretchDelta * 0.015;

    lens.style.width = `${bubbleW.toFixed(1)}px`;
    lens.style.setProperty('--ciyu-lens-sheen-x', `${sheenPct.toFixed(1)}%`);
    lens.style.setProperty('--lens-x', `${localLensX.toFixed(1)}%`);
    lens.style.setProperty('--lens-y', `${localLensY.toFixed(1)}%`);
    lens.style.transform = `translate3d(${clampedLeft.toFixed(1)}px, 0, 0) scale(${dragScale.toFixed(3)})`;
    if (!cachedReducedMotion) syncRefractStages(clampedLeft, bubbleW, navRect.width, stretchDelta);

    const nextHover = indexFromClientX(clientX);
    if (nextHover !== hoveredIdx) {
      hoveredIdx = nextHover;
      triggerLensBoundaryFeedback(lens, cachedReducedMotion, pulseTimerRef);
      buttons.forEach((btn, i) => {
        if (i === hoveredIdx) btn.dataset.dragHover = 'true';
        else delete btn.dataset.dragHover;
      });
    }
  }

  let lastMoveTime = 0;
  const onWinPointerMove = (e: PointerEvent) => {
    if (!pointerDown || activePointerId !== e.pointerId) return;
    // 在窗口外松开鼠标后再移回时，buttons 变为 0，立即完成吸附切换
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      finishPointer(e, true);
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = lastMoveTime > 0 ? now - lastMoveTime : 16.67;
    lastMoveTime = now;
    const vx = normalizeDragVelocity(e.clientX - lastX, dt);
    lastX = e.clientX;
    lastY = e.clientY;
    if (!isDragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 5) {
      if (holdTimer) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      enterDragMode(e.clientX, e.clientY);
      return;
    }
    if (!isDragging) return;
    if (settleRaf) cancelFrame(nav, settleRaf);
    const cx = e.clientX;
    const cy = e.clientY;
    settleRaf = scheduleFrame(nav, () => {
      if (!isDragging) return;
      updateDragLens(cx, cy, vx);
    });
  };

  const onWinPointerUp = (e: PointerEvent) => finishPointer(e, true);
  const onWinPointerCancel = (e: PointerEvent) => finishPointer(e, false);
  const onWinBlur = () => {
    if (!pointerDown) return;
    const commitIdx = hoveredIdx >= 0 ? hoveredIdx : indexFromClientX(lastX);
    detachGlobalPointerListeners();
    pointerDown = false;
    isDragging = false;
    activePointerId = null;
    if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = null; }
    if (settleRaf) { cancelFrame(nav, settleRaf); settleRaf = null; }
    delete nav.dataset.dragging;
    buttons.forEach((btn) => delete btn.dataset.dragHover);
    hoveredIdx = -1;
    positionLensToIndex(commitIdx, false);
    const targetItem = NAV_ITEMS[commitIdx];
    if (targetItem && targetItem.id !== props.activeTab) {
      callbacks.onTabChange?.(targetItem.id);
    }
  };

  function attachGlobalPointerListeners(): void {
    window.addEventListener('pointermove', onWinPointerMove, true);
    window.addEventListener('pointerup', onWinPointerUp, true);
    window.addEventListener('pointercancel', onWinPointerCancel, true);
    window.addEventListener('blur', onWinBlur);
  }

  function detachGlobalPointerListeners(): void {
    window.removeEventListener('pointermove', onWinPointerMove, true);
    window.removeEventListener('pointerup', onWinPointerUp, true);
    window.removeEventListener('pointercancel', onWinPointerCancel, true);
    window.removeEventListener('blur', onWinBlur);
  }

  nav.addEventListener('touchstart', (e: TouchEvent) => {
    e.stopPropagation();
  }, { passive: true });
  nav.addEventListener('touchmove', (e: TouchEvent) => {
    e.stopPropagation();
    if (isDragging || pointerDown) {
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });

  nav.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0) return;
    cacheNavGeometry();
    pointerDown = true;
    isDragging = false;
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    lastMoveTime = 0;
    hoveredIdx = -1;
    try { nav.setPointerCapture(e.pointerId); } catch (err) { void err; }
    attachGlobalPointerListeners();

    // 长按 160ms（不移动）也进入液态玻璃水滴隆起态；快速单击则保持在原位置，松手后完整滑移
    if (holdTimer) window.clearTimeout(holdTimer);
    const downX = e.clientX;
    const downY = e.clientY;
    holdTimer = window.setTimeout(() => {
      holdTimer = null;
      if (pointerDown && !isDragging) {
        enterDragMode(downX, downY);
      }
    }, 160);
  });

  const finishPointer = (e: PointerEvent, commit: boolean) => {
    if (!pointerDown || activePointerId !== e.pointerId) return;
    detachGlobalPointerListeners();
    const wasDragging = isDragging;
    pointerDown = false;
    isDragging = false;
    activePointerId = null;
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (settleRaf) {
      cancelFrame(nav, settleRaf);
      settleRaf = null;
    }
    delete nav.dataset.dragging;
    try {
      if (nav.hasPointerCapture?.(e.pointerId)) nav.releasePointerCapture(e.pointerId);
    } catch (err) { void err; }

    const prevIdx = activeIndex();
    const targetIdx = commit ? indexFromClientX(e.clientX) : prevIdx;
    cachedNavRect = null;
    cachedBtnRects = [];
    buttons.forEach((btn) => delete btn.dataset.dragHover);
    hoveredIdx = -1;

    suppressNextClick = true;
    window.setTimeout(() => { suppressNextClick = false; }, 0);

    const targetItem = NAV_ITEMS[targetIdx];
    if (!wasDragging && targetIdx !== prevIdx) {
      // 单击切换：玻璃胶囊从上一个页签平滑弹簧滑移到目标页签
      triggerGlideHighlight();
    }
    positionLensToIndex(targetIdx, false);
    if (commit && targetItem) {
      if (targetItem.id !== props.activeTab) {
        callbacks.onTabChange?.(targetItem.id);
      } else if (!wasDragging) {
        callbacks.onReselectActiveTab?.(targetItem.id);
      }
    }
  };

  // 键盘回车或辅助工具直接触发 click 时仍正常带滑移动画切换
  buttons.forEach((btn, i) => {
    btn.addEventListener('click', (e) => {
      if (suppressNextClick) {
        e.preventDefault();
        return;
      }
      const item = NAV_ITEMS[i];
      if (props.activeTab !== item.id) {
        triggerGlideHighlight();
        positionLensToIndex(i, false);
        callbacks.onTabChange?.(item.id);
      } else {
        callbacks.onReselectActiveTab?.(item.id);
      }
    });
  });

  let resizeObs: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    resizeObs = new ResizeObserver(() => {
      if (!isDragging) positionLensToIndex(activeIndex(), true);
    });
    resizeObs.observe(nav);
  }

  syncSelection(true);
  scheduleFrame(nav, () => positionLensToIndex(activeIndex(), true));

  return {
    element: nav,
    update(nextProps) {
      const prevTab = props.activeTab;
      props = nextProps;
      if (prevTab !== props.activeTab && !isDragging) {
        triggerGlideHighlight();
      }
      syncSelection(false);
    },
    destroy() {
      detachGlobalPointerListeners();
      if (holdTimer) window.clearTimeout(holdTimer);
      if (glideTimer) window.clearTimeout(glideTimer);
      if (pulseTimerRef.id !== null) window.clearTimeout(pulseTimerRef.id);
      if (settleRaf) cancelFrame(nav, settleRaf);
      resizeObs?.disconnect();
      resizeObs = null;
      nav.remove();
    },
  };
}
