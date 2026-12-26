import { cancelFrame, el, scheduleFrame } from '../dom';
import { normalizeDragVelocity } from '../promotion';

const prevLensIndexMap = new Map<string, number>();
const cachedGeometryMap = new Map<string, Array<{ left: number; width: number }>>();
const recentGlideMap = new Map<string, { fromIdx: number; toIdx: number; ts: number }>();

let studyPanelSequence = 0;
const wiredStudyTabs = new WeakSet<HTMLElement>();

/** Shared, automatically activated tabs. The existing click path owns the selection. */
export function syncStudyTabs(list: HTMLElement, panel: HTMLElement, active: number, label: string): void {
  const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  if (!tabs.length) return;
  if (!panel.id) panel.id = `ciyu-study-panel-${++studyPanelSequence}`;
  if (panel.tagName === 'DIV') panel.setAttribute('role', 'tabpanel');
  list.setAttribute('aria-label', label);
  const selected = tabs[active] ? active : 0;
  tabs.forEach((tab, index) => {
    tab.tabIndex = index === selected ? 0 : -1;
    tab.setAttribute('aria-selected', String(index === selected));
    tab.setAttribute('aria-controls', panel.id);
  });
  panel.setAttribute('aria-label', `${label} · ${tabs[selected].textContent}`);
  if (wiredStudyTabs.has(list)) return;
  wiredStudyTabs.add(list);
  list.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const from = tabs.findIndex((tab) => tab === e.target);
    if (from < 0) return;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1
      : e.key === 'ArrowLeft' ? (from + tabs.length - 1) % tabs.length
      : e.key === 'ArrowRight' ? (from + 1) % tabs.length : -1;
    if (next < 0 || tabs[next].disabled) return;
    e.preventDefault();
    e.stopPropagation();
    tabs[next].focus({ preventScroll: true });
    if (tabs[next].tabIndex !== 0) tabs[next].click();
  });
}

export interface AttachLiquidLensOptions {
  container: HTMLElement;
  buttons: HTMLButtonElement[];
  activeIndex: number;
  cacheKey: string;
  onSelect: (index: number) => void;
  /** 允许重复点击当前激活项时也触发 onSelect（适用于页内目录跳转） */
  allowReselect?: boolean;
}

export interface LiquidLensHandle {
  setActive: (index: number, instant?: boolean) => void;
  syncLabels?: () => void;
  destroy?: () => void;
}

/** 检测当前宿主是否处于「减弱动态效果」无障碍模式 */
export function isReducedMotionActive(host: HTMLElement): boolean {
  if (host.closest('.ciyu-reduced-motion, [data-reduced-motion="true"]')) return true;
  const win = host.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/** 跨 Tab 边界轻量触感与光学微脉冲反馈（零重排、自动尊重减弱动态） */
export function triggerLensBoundaryFeedback(
  lensEl: HTMLElement,
  reducedMotion: boolean,
  timerRef: { id: number | null; win?: Window | null }
): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(6);
    }
  } catch {
    // 忽略部分 WebView 的 vibrate 权限限制
  }
  if (reducedMotion) return;
  const win = lensEl.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  lensEl.dataset.pulse = 'true';
  if (timerRef.id !== null) {
    (timerRef.win ?? win ?? window).clearTimeout(timerRef.id);
  }
  const timerWin = win ?? (typeof window !== 'undefined' ? window : null);
  timerRef.win = timerWin;
  timerRef.id = timerWin
    ? timerWin.setTimeout(() => {
        delete lensEl.dataset.pulse;
        timerRef.id = null;
        timerRef.win = null;
      }, 130)
    : null;
}

/**
 * 为任意横向分段栏挂载 iOS 27 悬浮液态玻璃透镜（纯白银亮高光边、零重排 rAF 合帧、全局 window 防丢追踪）
 */
export function attachLiquidLens(options: AttachLiquidLensOptions): LiquidLensHandle {
  const { container, buttons, activeIndex, cacheKey, onSelect, allowReselect = false } = options;
  if (!container || !Array.isArray(buttons) || buttons.length === 0) {
    return { setActive: () => {}, destroy: () => {} };
  }
  if (typeof container.insertBefore !== 'function' || typeof container.getBoundingClientRect !== 'function') {
    const cleanups = buttons.map((btn, idx) => {
      const onClick = () => onSelect(idx);
      btn.addEventListener('click', onClick);
      return () => btn.removeEventListener('click', onClick);
    });
    return {
      setActive: () => {},
      destroy: () => {
        for (const fn of cleanups) fn();
      },
    };
  }

  let currentActive = Math.max(0, Math.min(buttons.length - 1, activeIndex));
  const prevIdx = prevLensIndexMap.get(cacheKey);
  prevLensIndexMap.set(cacheKey, currentActive);

  container.classList.add('ciyu-liquid-seg-host');
  const lens = el('div', 'ciyu-liquid-lens');
  lens.setAttribute('aria-hidden', 'true');

  // 与底部导航栏统一的 iOS 26 真光学凸透镜水滴（中心锐利放大 Apple 蓝 + 左右曲壁对称青蓝/紫红色散）
  const refractClip = el('div', 'ciyu-seg-refract-clip');
  const buildRefractLayer = (variant: 'center' | 'cyan' | 'magenta') => {
    const zone = el('div', `ciyu-seg-refract-zone ciyu-seg-refract-zone--${variant}`);
    const stage = el(
      'div',
      `ciyu-seg-refract-stage ciyu-seg-refract-stage--free ciyu-seg-refract-stage--${variant}`
    );
    const items = buttons.map((btn) => {
      const clone = el('div', 'ciyu-seg-refract-free-item');
      const rawChildren = Array.from(btn.childNodes ?? btn.children ?? []);
      if (rawChildren.length > 0 && rawChildren.every((c) => typeof c.cloneNode === 'function')) {
        for (const child of rawChildren) {
          clone.appendChild(child.cloneNode(true));
        }
      } else {
        clone.textContent = btn.textContent ?? '';
      }
      stage.appendChild(clone);
      return clone;
    });
    zone.appendChild(stage);
    return { zone, stage, items };
  };
  const layerCenter = buildRefractLayer('center');
  const layerCyan = buildRefractLayer('cyan');
  const layerMagenta = buildRefractLayer('magenta');
  const refractGloss = el('div', 'ciyu-seg-refract-gloss');
  refractClip.append(layerCyan.zone, layerMagenta.zone, layerCenter.zone, refractGloss);
  lens.appendChild(refractClip);
  container.insertBefore(lens, container.firstChild);

  let pointerDown = false;
  let isDragging = false;
  let activePointerId = -1;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let hoveredIdx = currentActive;
  let downIdx = currentActive;
  let holdTimer: number | null = null;
  let glideTimer: number | null = null;
  let dragRaf: number | null = null;
  const pulseTimerRef: { id: number | null } = { id: null };
  let cachedRect: DOMRect | null = null;
  let cachedStageW = 0;
  let cachedReducedTransparency = false;
  let cachedReducedMotion = false;
  let cachedBtns: Array<{ left: number; width: number; center: number }> = [];

  function syncRefractLayout(): void {
    if (cachedStageW <= 0 || cachedBtns.length !== buttons.length) return;
    const wPx = `${cachedStageW.toFixed(1)}px`;
    const sampleStyle = typeof getComputedStyle === 'function' ? getComputedStyle(buttons[0]) : null;
    const flexDir = sampleStyle?.flexDirection === 'column' ? 'column' : 'row';
    const fontSize = sampleStyle?.fontSize || '';
    const lineHeight = sampleStyle?.lineHeight || '';
    const gap = sampleStyle?.gap || '';
    const layers = [layerCenter, layerCyan, layerMagenta];
    for (const layer of layers) {
      layer.stage.style.width = wPx;
      layer.items.forEach((item, i) => {
        const g = cachedBtns[i];
        item.style.left = `${g.left.toFixed(1)}px`;
        item.style.width = `${g.width.toFixed(1)}px`;
        item.style.flexDirection = flexDir;
        if (fontSize) item.style.fontSize = fontSize;
        if (lineHeight && lineHeight !== 'normal') item.style.lineHeight = lineHeight;
        if (gap && gap !== 'normal') item.style.gap = gap;
      });
    }
  }

  function syncRefractStages(bubbleLeft: number, bubbleW: number, stretchDelta: number): void {
    if (cachedReducedTransparency || cachedStageW <= 0) return;
    const cx = bubbleLeft + bubbleW * 0.5;
    const origin = `${cx.toFixed(1)}px 50%`;
    const centerSx = 1.12 + stretchDelta * 0.04;
    const centerSy = 1.12;
    const magSx = 1.26 + stretchDelta * 0.07;
    const magSy = 1.12;
    const cyanSx = 1.4 + stretchDelta * 0.1;
    const cyanSy = 1.18;

    layerCenter.stage.style.transformOrigin = origin;
    layerCenter.stage.style.transform = `translate3d(${(-bubbleLeft).toFixed(1)}px, 0, 0) scale(${centerSx.toFixed(3)}, ${centerSy.toFixed(3)})`;

    layerMagenta.stage.style.transformOrigin = origin;
    layerMagenta.stage.style.transform = `translate3d(${(-bubbleLeft).toFixed(1)}px, 0.35px, 0) scale(${magSx.toFixed(3)}, ${magSy.toFixed(3)})`;

    layerCyan.stage.style.transformOrigin = origin;
    layerCyan.stage.style.transform = `translate3d(${(-bubbleLeft).toFixed(1)}px, -0.35px, 0) scale(${cyanSx.toFixed(3)}, ${cyanSy.toFixed(3)})`;
  }

  function cacheGeometry(): void {
    cachedRect = container.getBoundingClientRect();
    cachedStageW = Math.max(container.scrollWidth || 0, cachedRect.width || 0);
    cachedReducedTransparency = Boolean(
      container.closest('.ciyu-reduced-transparency, [data-reduced-transparency="true"]')
    );
    cachedReducedMotion = isReducedMotionActive(container);
    cachedBtns = buttons.map((b) => ({
      left: b.offsetLeft,
      width: b.offsetWidth,
      center: b.offsetLeft + b.offsetWidth / 2,
    }));
    if (cachedBtns.every((b) => b.width > 0)) {
      cachedGeometryMap.set(
        cacheKey,
        cachedBtns.map((b) => ({ left: b.left, width: b.width }))
      );
    }
    syncRefractLayout();
  }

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
      cachedGeometryMap.set(cacheKey, allGeom);
    }
    applyLensGeom(left, width, instant);
  }

  function indexFromClientX(clientX: number): number {
    const rect = cachedRect ?? container.getBoundingClientRect();
    if (rect.width <= 0 || buttons.length === 0) return 0;
    const maxW = Math.max(rect.width, cachedStageW || container.scrollWidth || rect.width);
    const rel = Math.max(0, Math.min(maxW - 1, clientX - rect.left + (container.scrollLeft || 0)));
    const list =
      cachedBtns.length === buttons.length
        ? cachedBtns
        : buttons.map((b) => ({
            left: b.offsetLeft,
            width: b.offsetWidth,
            center: b.offsetLeft + b.offsetWidth / 2,
          }));
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < list.length; i++) {
      const d = Math.abs(rel - list[i].center);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  function updateDragLens(clientX: number, clientY: number, vx: number): void {
    const rect = cachedRect ?? container.getBoundingClientRect();
    const ref = cachedBtns[hoveredIdx] ?? cachedBtns[0];
    if (!ref || rect.width <= 0) return;
    const stageW = Math.max(rect.width, cachedStageW || container.scrollWidth || rect.width);
    const speed = Math.min(28, Math.abs(vx));
    const stretchDelta = cachedReducedMotion ? 0 : speed / 28;
    // 饱满凸透镜水滴宽度：略宽于当前胶囊，拖动跨项时左右曲壁同时捕获邻项色散折射
    const isBinarySwitch = buttons.length <= 2;
    const widthFactor = cachedReducedMotion ? 1 : isBinarySwitch ? 1.32 : 1.36;
    const maxStageRatio = isBinarySwitch ? 0.68 : 0.48;
    const edgePad = cachedReducedMotion ? 0 : isBinarySwitch ? 6 : 5;
    const targetW = ref.width * (widthFactor + stretchDelta * 0.08);
    const bubbleW = cachedReducedMotion
      ? ref.width
      : Math.min(stageW * maxStageRatio, Math.max(ref.width + 14, targetW));
    const firstBtn = cachedBtns[0];
    const lastBtn = cachedBtns[cachedBtns.length - 1];
    const minLeft = (firstBtn?.left ?? 3) - edgePad;
    const maxRight = lastBtn ? lastBtn.left + lastBtn.width : stageW - 3;
    const maxLeft = Math.max(minLeft, maxRight - bubbleW + edgePad);
    const pointerX = clientX - rect.left + (container.scrollLeft || 0);
    let rawLeft = pointerX - bubbleW / 2;
    // 两端柔和橡皮筋阻尼（0.2 系数）
    if (rawLeft < minLeft) rawLeft = minLeft - Math.min(8, (minLeft - rawLeft) * 0.2);
    else if (rawLeft > maxLeft) rawLeft = maxLeft + Math.min(8, (rawLeft - maxLeft) * 0.2);

    const sheenPct = Math.max(12, Math.min(88, (pointerX / Math.max(1, stageW)) * 100));
    const localLensX = Math.max(12, Math.min(88, ((pointerX - rawLeft) / Math.max(1, bubbleW)) * 100));
    const localLensY =
      rect.height > 0
        ? Math.max(10, Math.min(90, ((clientY - rect.top) / rect.height) * 100))
        : 22;
    const dragScale = cachedReducedMotion ? 1 : 1.045 + stretchDelta * 0.015;
    lens.style.width = `${bubbleW.toFixed(1)}px`;
    lens.style.setProperty('--ciyu-lens-sheen-x', `${sheenPct.toFixed(1)}%`);
    lens.style.setProperty('--lens-x', `${localLensX.toFixed(1)}%`);
    lens.style.setProperty('--lens-y', `${localLensY.toFixed(1)}%`);
    lens.style.transform = `translate3d(${rawLeft.toFixed(1)}px, 0, 0) scale(${dragScale.toFixed(3)})`;
    if (!cachedReducedMotion) syncRefractStages(rawLeft, bubbleW, stretchDelta);

    const idx = indexFromClientX(clientX);
    if (idx !== hoveredIdx) {
      hoveredIdx = idx;
      triggerLensBoundaryFeedback(lens, cachedReducedMotion, pulseTimerRef);
      buttons.forEach((b, i) => {
        if (i === hoveredIdx) b.dataset.dragHover = 'true';
        else delete b.dataset.dragHover;
      });
    }
  }

  function enterDrag(clientX: number, clientY: number): void {
    if (isDragging) return;
    isDragging = true;
    lastMoveTime = 0;
    container.dataset.dragging = 'true';
    // 当横栏未触发横向滚动溢出时，放开 overflow 让水滴上下隆出胶囊边界；窄屏滚动态保持安全内收
    const overflowsX = (container.scrollWidth || 0) > (container.clientWidth || 0) + 2;
    container.dataset.dragOverflow = overflowsX ? 'scroll' : 'visible';
    hoveredIdx = indexFromClientX(clientX);
    updateDragLens(clientX, clientY, 0);
  }

  const getHostWin = (): Window | null =>
    container.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  let activeWin: Window | null = null;
  let holdTimerWin: Window | null = null;
  let glideTimerWin: Window | null = null;
  let dragRafWin: Window | null = null;

  const clearHoldTimer = (): void => {
    if (holdTimer !== null) {
      (holdTimerWin ?? activeWin ?? getHostWin() ?? window).clearTimeout(holdTimer);
      holdTimer = null;
      holdTimerWin = null;
    }
  };
  const scheduleHoldTimer = (fn: () => void, ms: number): void => {
    clearHoldTimer();
    const w = activeWin ?? getHostWin() ?? (typeof window !== 'undefined' ? window : null);
    holdTimerWin = w;
    holdTimer = w ? w.setTimeout(fn, ms) : null;
  };
  const clearGlideTimer = (): void => {
    if (glideTimer !== null) {
      (glideTimerWin ?? getHostWin() ?? window).clearTimeout(glideTimer);
      glideTimer = null;
      glideTimerWin = null;
    }
  };
  const scheduleGlideTimer = (fn: () => void, ms: number): void => {
    clearGlideTimer();
    const w = getHostWin() ?? (typeof window !== 'undefined' ? window : null);
    glideTimerWin = w;
    glideTimer = w ? w.setTimeout(fn, ms) : null;
  };
  const clearDragRaf = (): void => {
    if (dragRaf) {
      if (dragRafWin && typeof dragRafWin.cancelAnimationFrame === 'function') {
        dragRafWin.cancelAnimationFrame(dragRaf);
      } else {
        cancelFrame(container, dragRaf);
      }
      dragRaf = null;
      dragRafWin = null;
    }
  };

  let lastMoveTime = 0;
  let lastVelocity = 0;
  const onWinMove = (e: PointerEvent) => {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    if (!container.isConnected) {
      cleanupLens();
      return;
    }
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      finishPointer(e, true);
      return;
    }
    const perfWin = activeWin ?? getHostWin();
    const now = typeof perfWin?.performance?.now === 'function' ? perfWin.performance.now() : Date.now();
    const dt = lastMoveTime > 0 ? now - lastMoveTime : 16.67;
    lastMoveTime = now;
    const vx = normalizeDragVelocity(e.clientX - lastX, dt);
    lastVelocity = vx;
    lastX = e.clientX;
    lastY = e.clientY;
    if (!isDragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 3) {
      clearHoldTimer();
      enterDrag(e.clientX, e.clientY);
    }
    if (isDragging) {
      clearDragRaf();
      const cx = e.clientX;
      const cy = e.clientY;
      const rafWin = activeWin ?? getHostWin();
      dragRafWin = rafWin;
      dragRaf = rafWin && typeof rafWin.requestAnimationFrame === 'function'
        ? rafWin.requestAnimationFrame(() => {
            dragRaf = null;
            dragRafWin = null;
            if (!container.isConnected) {
              cleanupLens();
              return;
            }
            if (isDragging) updateDragLens(cx, cy, vx);
          })
        : scheduleFrame(container, () => {
            dragRaf = null;
            dragRafWin = null;
            if (!container.isConnected) {
              cleanupLens();
              return;
            }
            if (isDragging) updateDragLens(cx, cy, vx);
          });
    }
  };

  const onWinUp = (e: PointerEvent) => finishPointer(e, true);
  const onWinMouseUp = () => {
    if (pointerDown || isDragging) onWinBlur();
  };
  const onWinCancel = (e: PointerEvent) => finishPointer(e, false);
  const onWinBlur = () => {
    if (!pointerDown && !isDragging) return;
    detachWin();
    pointerDown = false;
    clearHoldTimer();
    clearDragRaf();
    const wasDrag = isDragging;
    isDragging = false;
    delete container.dataset.dragging;
    delete container.dataset.dragOverflow;
    buttons.forEach((b) => delete b.dataset.dragHover);
    const targetIdx = wasDrag ? indexFromClientX(lastX) : currentActive;
    cachedRect = null;
    // 依据松手瞬间拖拽速度自适应弹簧吸附时长（快甩 125ms 利落吸住，轻拖 205ms 顺滑归位）
    const speedRatio = Math.min(1, Math.abs(lastVelocity) / 22);
    const settleMs = Math.round(205 - speedRatio * 80);
    lastVelocity = 0;
    lens.style.setProperty('--ciyu-lens-settle-ms', `${settleMs}ms`);
    positionLens(targetIdx, false);
    if (targetIdx !== currentActive) {
      currentActive = targetIdx;
      prevLensIndexMap.set(cacheKey, targetIdx);
      onSelect(targetIdx);
    }
  };

  function attachWin(win: Window | null): void {
    detachWin();
    if (!win) return;
    activeWin = win;
    activeWin.addEventListener('pointermove', onWinMove, true);
    activeWin.addEventListener('pointerup', onWinUp, true);
    activeWin.addEventListener('mouseup', onWinMouseUp, true);
    activeWin.addEventListener('pointercancel', onWinCancel, true);
    activeWin.addEventListener('blur', onWinBlur);
  }

  function detachWin(): void {
    if (!activeWin) return;
    activeWin.removeEventListener('pointermove', onWinMove, true);
    activeWin.removeEventListener('pointerup', onWinUp, true);
    activeWin.removeEventListener('mouseup', onWinMouseUp, true);
    activeWin.removeEventListener('pointercancel', onWinCancel, true);
    activeWin.removeEventListener('blur', onWinBlur);
    activeWin = null;
  }

  container.addEventListener('lostpointercapture', () => {
    if (pointerDown || isDragging) onWinBlur();
  });

  function finishPointer(e: PointerEvent, commit: boolean): void {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    detachWin();
    pointerDown = false;
    clearHoldTimer();
    clearDragRaf();
    try {
      if (container.hasPointerCapture?.(e.pointerId)) container.releasePointerCapture(e.pointerId);
    } catch (err) { void err; }
    const wasDrag = isDragging;
    isDragging = false;
    delete container.dataset.dragging;
    delete container.dataset.dragOverflow;
    buttons.forEach((b) => delete b.dataset.dragHover);

    const targetIdx = commit ? (wasDrag ? indexFromClientX(e.clientX) : downIdx) : currentActive;
    cachedRect = null;
    const prevActive = currentActive;
    const changed = commit && targetIdx !== prevActive;
    if (changed) {
      currentActive = targetIdx;
      prevLensIndexMap.set(cacheKey, targetIdx);
      buttons.forEach((b, i) => {
        if (b.hasAttribute?.('aria-selected')) b.setAttribute('aria-selected', String(i === targetIdx));
        if (b.hasAttribute?.('aria-pressed')) b.setAttribute('aria-pressed', String(i === targetIdx));
      });
      if (!wasDrag) {
        recentGlideMap.set(cacheKey, { fromIdx: prevActive, toIdx: targetIdx, ts: Date.now() });
        container.dataset.gliding = 'true';
        scheduleGlideTimer(() => {
          glideTimer = null;
          glideTimerWin = null;
          delete container.dataset.gliding;
        }, 170);
      } else {
        recentGlideMap.delete(cacheKey);
      }
    }
    // 依据松手瞬间拖拽速度自适应弹簧吸附时长（快甩 125ms 利落吸住，轻拖 205ms 顺滑归位）
    const speedRatio = Math.min(1, Math.abs(lastVelocity) / 22);
    const settleMs = Math.round(205 - speedRatio * 80);
    lastVelocity = 0;
    lens.style.setProperty('--ciyu-lens-settle-ms', `${settleMs}ms`);
    positionLens(targetIdx, false);
    if (changed || (commit && allowReselect && !wasDrag)) {
      scheduleFrame(container, () => onSelect(targetIdx));
    }
  }

  container.addEventListener('touchstart', (e) => {
    e.stopPropagation();
  }, { passive: true });
  container.addEventListener('touchmove', (e) => {
    e.stopPropagation();
    if (isDragging || pointerDown) {
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });
  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    cacheGeometry();
    pointerDown = true;
    isDragging = false;
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    downIdx = indexFromClientX(e.clientX);
    hoveredIdx = downIdx;
    try {
      container.setPointerCapture(e.pointerId);
    } catch (err) { void err; }
    attachWin(getHostWin());
    scheduleHoldTimer(() => {
      holdTimer = null;
      holdTimerWin = null;
      if (!container.isConnected) {
        cleanupLens();
        return;
      }
      if (pointerDown && !isDragging) enterDrag(lastX, lastY);
    }, 90);
  });

  // 键盘无障碍直触 click
  buttons.forEach((btn, idx) => {
    btn.addEventListener('click', (e) => {
      if (e.detail === 0 && (idx !== currentActive || allowReselect)) {
        const prevActive = currentActive;
        currentActive = idx;
        prevLensIndexMap.set(cacheKey, idx);
        if (prevActive !== idx) {
          recentGlideMap.set(cacheKey, { fromIdx: prevActive, toIdx: idx, ts: Date.now() });
        }
        positionLens(idx, false);
        onSelect(idx);
      }
    });
  });

  // 首帧同步定位（使用上次缓存的像素几何，0 回流、0 白块闪烁、0 延迟；并承接父组件重建时的跨项滑移）
  const cachedList = cachedGeometryMap.get(cacheKey);
  const hasCachedMatch = Boolean(cachedList && cachedList.length === buttons.length);
  const recentGlide = recentGlideMap.get(cacheKey);
  let glideFromIdx: number | null =
    prevIdx !== undefined && prevIdx !== currentActive && Boolean(buttons[prevIdx]) ? prevIdx : null;
  if (
    glideFromIdx === null &&
    recentGlide &&
    recentGlide.toIdx === currentActive &&
    recentGlide.fromIdx !== currentActive &&
    Date.now() - recentGlide.ts <= 240 &&
    Boolean(buttons[recentGlide.fromIdx])
  ) {
    glideFromIdx = recentGlide.fromIdx;
    recentGlideMap.delete(cacheKey);
  }

  if (hasCachedMatch && cachedList) {
    const initialIdx = glideFromIdx !== null ? glideFromIdx : currentActive;
    const initGeom = cachedList[initialIdx];
    if (initGeom) applyLensGeom(initGeom.left, initGeom.width, true);
  }

  scheduleFrame(container, () => {
    if (!container.isConnected) return;
    if (glideFromIdx !== null) {
      if (!hasCachedMatch) {
        positionLens(glideFromIdx, true);
        scheduleFrame(container, () => {
          if (!container.isConnected) return;
          container.dataset.gliding = 'true';
          positionLens(currentActive, false);
          scheduleGlideTimer(() => {
            glideTimer = null;
            glideTimerWin = null;
            delete container.dataset.gliding;
          }, 170);
        });
      } else {
        container.dataset.gliding = 'true';
        positionLens(currentActive, false);
        scheduleGlideTimer(() => {
          glideTimer = null;
          glideTimerWin = null;
          delete container.dataset.gliding;
        }, 170);
      }
    } else {
      positionLens(currentActive, true);
    }
  });

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    let roReady = false;
    ro = new ResizeObserver(() => {
      if (!container.isConnected) {
        ro?.disconnect();
        return;
      }
      if (!roReady) {
        roReady = true;
        return;
      }
      if (!isDragging && !container.dataset.gliding) {
        positionLens(currentActive, true);
      }
    });
    ro.observe(container);
  }

  function syncLabels(): void {
    const layers = [layerCenter, layerCyan, layerMagenta];
    for (const layer of layers) {
      layer.items.forEach((clone, i) => {
        const btn = buttons[i];
        if (!btn) return;
        clone.replaceChildren();
        const rawChildren = Array.from(btn.childNodes ?? btn.children ?? []);
        if (rawChildren.length > 0 && rawChildren.every((c) => typeof c.cloneNode === 'function')) {
          for (const child of rawChildren) {
            clone.appendChild(child.cloneNode(true));
          }
        } else {
          clone.textContent = btn.textContent ?? '';
        }
      });
    }
    if (!isDragging && container.isConnected) {
      positionLens(currentActive, true);
    }
  }

  function cleanupLens(): void {
    detachWin();
    pointerDown = false;
    isDragging = false;
    delete container.dataset.dragging;
    delete container.dataset.dragOverflow;
    clearHoldTimer();
    clearGlideTimer();
    if (pulseTimerRef.id !== null) {
      ((pulseTimerRef as { id: number | null; win?: Window | null }).win ?? getHostWin() ?? window).clearTimeout(pulseTimerRef.id);
      pulseTimerRef.id = null;
      (pulseTimerRef as { id: number | null; win?: Window | null }).win = null;
    }
    clearDragRaf();
    ro?.disconnect();
    ro = null;
  }

  return {
    setActive(nextIndex: number, instant = false) {
      const clamped = Math.max(0, Math.min(buttons.length - 1, nextIndex));
      const changed = clamped !== currentActive;
      currentActive = clamped;
      prevLensIndexMap.set(cacheKey, clamped);
      buttons.forEach((b, i) => {
        if (b.hasAttribute?.('aria-selected')) b.setAttribute('aria-selected', String(i === clamped));
        if (b.hasAttribute?.('aria-pressed')) b.setAttribute('aria-pressed', String(i === clamped));
      });
      if (changed && !instant) {
        container.dataset.gliding = 'true';
        scheduleGlideTimer(() => {
          glideTimer = null;
          glideTimerWin = null;
          delete container.dataset.gliding;
        }, 170);
      }
      positionLens(clamped, instant);
    },
    syncLabels,
    destroy: cleanupLens,
  };
}
