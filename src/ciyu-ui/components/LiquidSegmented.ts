import { el } from '../dom';
import { normalizeDragVelocity } from '../promotion';

const prevLensIndexMap = new Map<string, number>();
const cachedGeometryMap = new Map<string, Array<{ left: number; width: number }>>();

export interface AttachLiquidLensOptions {
  container: HTMLElement;
  buttons: HTMLButtonElement[];
  activeIndex: number;
  cacheKey: string;
  onSelect: (index: number) => void;
}

export interface LiquidLensHandle {
  setActive: (index: number, instant?: boolean) => void;
  destroy?: () => void;
}

/**
 * 为任意横向分段栏挂载 iOS 27 悬浮液态玻璃透镜（纯白银亮高光边、零重排 rAF 合帧、全局 window 防丢追踪）
 */
export function attachLiquidLens(options: AttachLiquidLensOptions): LiquidLensHandle {
  const { container, buttons, activeIndex, cacheKey, onSelect } = options;
  if (!container || !Array.isArray(buttons) || buttons.length === 0) {
    return { setActive: () => {}, destroy: () => {} };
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
      for (const child of Array.from(btn.childNodes)) {
        clone.appendChild(child.cloneNode(true));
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
  let hoveredIdx = currentActive;
  let downIdx = currentActive;
  let holdTimer: number | null = null;
  let glideTimer: number | null = null;
  let dragRaf: number | null = null;
  let cachedRect: DOMRect | null = null;
  let cachedStageW = 0;
  let cachedReducedTransparency = false;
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

  function updateDragLens(clientX: number, vx: number): void {
    const rect = cachedRect ?? container.getBoundingClientRect();
    const ref = cachedBtns[hoveredIdx] ?? cachedBtns[0];
    if (!ref || rect.width <= 0) return;
    const stageW = Math.max(rect.width, cachedStageW || container.scrollWidth || rect.width);
    const speed = Math.min(28, Math.abs(vx));
    const stretchDelta = speed / 28;
    // 饱满凸透镜水滴宽度：略宽于当前胶囊，拖动跨项时左右曲壁同时捕获邻项色散折射
    const targetW = ref.width * (1.24 + stretchDelta * 0.08);
    const bubbleW = Math.min(stageW * 0.56, Math.max(ref.width + 10, targetW));
    const firstBtn = cachedBtns[0];
    const lastBtn = cachedBtns[cachedBtns.length - 1];
    const minLeft = (firstBtn?.left ?? 3) - 4;
    const maxRight = lastBtn ? lastBtn.left + lastBtn.width : stageW - 3;
    const maxLeft = Math.max(minLeft, maxRight - bubbleW + 4);
    const pointerX = clientX - rect.left + (container.scrollLeft || 0);
    let rawLeft = pointerX - bubbleW / 2;
    if (rawLeft < minLeft) rawLeft = minLeft - Math.min(8, (minLeft - rawLeft) * 0.22);
    else if (rawLeft > maxLeft) rawLeft = maxLeft + Math.min(8, (rawLeft - maxLeft) * 0.22);

    const sheenPct = Math.max(15, Math.min(85, (pointerX / Math.max(1, stageW)) * 100));
    lens.style.width = `${bubbleW.toFixed(1)}px`;
    lens.style.setProperty('--ciyu-lens-sheen-x', `${sheenPct.toFixed(1)}%`);
    lens.style.transform = `translate3d(${rawLeft.toFixed(1)}px, 0, 0)`;
    syncRefractStages(rawLeft, bubbleW, stretchDelta);

    const idx = indexFromClientX(clientX);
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
    lastMoveTime = 0;
    container.dataset.dragging = 'true';
    // 当横栏未触发横向滚动溢出时，放开 overflow 让水滴上下隆出胶囊边界；窄屏滚动态保持安全内收
    const overflowsX = (container.scrollWidth || 0) > (container.clientWidth || 0) + 2;
    container.dataset.dragOverflow = overflowsX ? 'scroll' : 'visible';
    hoveredIdx = indexFromClientX(clientX);
    updateDragLens(clientX, 0);
  }

  let lastMoveTime = 0;
  const onWinMove = (e: PointerEvent) => {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      finishPointer(e, true);
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = lastMoveTime > 0 ? now - lastMoveTime : 16.67;
    lastMoveTime = now;
    const vx = normalizeDragVelocity(e.clientX - lastX, dt);
    lastX = e.clientX;
    if (!isDragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 3) {
      if (holdTimer) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      enterDrag(e.clientX);
    }
    if (isDragging) {
      if (dragRaf) cancelAnimationFrame(dragRaf);
      const cx = e.clientX;
      dragRaf = window.requestAnimationFrame(() => {
        dragRaf = null;
        if (isDragging) updateDragLens(cx, vx);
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
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (dragRaf) {
      cancelAnimationFrame(dragRaf);
      dragRaf = null;
    }
    const wasDrag = isDragging;
    isDragging = false;
    delete container.dataset.dragging;
    delete container.dataset.dragOverflow;
    buttons.forEach((b) => delete b.dataset.dragHover);
    const targetIdx = wasDrag ? indexFromClientX(lastX) : currentActive;
    cachedRect = null;
    positionLens(targetIdx, false);
    if (targetIdx !== currentActive) {
      currentActive = targetIdx;
      prevLensIndexMap.set(cacheKey, targetIdx);
      onSelect(targetIdx);
    }
  };

  function attachWin(): void {
    window.addEventListener('pointermove', onWinMove, true);
    window.addEventListener('pointerup', onWinUp, true);
    window.addEventListener('mouseup', onWinMouseUp, true);
    window.addEventListener('pointercancel', onWinCancel, true);
    window.addEventListener('blur', onWinBlur);
  }

  function detachWin(): void {
    window.removeEventListener('pointermove', onWinMove, true);
    window.removeEventListener('pointerup', onWinUp, true);
    window.removeEventListener('mouseup', onWinMouseUp, true);
    window.removeEventListener('pointercancel', onWinCancel, true);
    window.removeEventListener('blur', onWinBlur);
  }

  container.addEventListener('lostpointercapture', () => {
    if (pointerDown || isDragging) onWinBlur();
  });

  function finishPointer(e: PointerEvent, commit: boolean): void {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    detachWin();
    pointerDown = false;
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (dragRaf) {
      cancelAnimationFrame(dragRaf);
      dragRaf = null;
    }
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
    const changed = commit && targetIdx !== currentActive;
    if (changed) {
      currentActive = targetIdx;
      prevLensIndexMap.set(cacheKey, targetIdx);
      buttons.forEach((b, i) => {
        if (b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', String(i === targetIdx));
      });
      if (!wasDrag) {
        container.dataset.gliding = 'true';
        if (glideTimer) window.clearTimeout(glideTimer);
        glideTimer = window.setTimeout(() => {
          delete container.dataset.gliding;
        }, 170);
      }
    }
    positionLens(targetIdx, false);
    if (changed) {
      if (typeof requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => onSelect(targetIdx));
      } else {
        onSelect(targetIdx);
      }
    }
  }

  container.addEventListener('touchstart', (e) => {
    e.stopPropagation();
  }, { passive: true });
  container.addEventListener('touchmove', (e) => {
    e.stopPropagation();
  }, { passive: true });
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
    downIdx = indexFromClientX(e.clientX);
    hoveredIdx = downIdx;
    try {
      container.setPointerCapture(e.pointerId);
    } catch (err) { void err; }
    attachWin();
    if (holdTimer) window.clearTimeout(holdTimer);
    holdTimer = window.setTimeout(() => {
      if (pointerDown && !isDragging) enterDrag(lastX);
    }, 90);
  });

  // 键盘无障碍直触 click
  buttons.forEach((btn, idx) => {
    btn.addEventListener('click', (e) => {
      if (e.detail === 0 && idx !== currentActive) {
        currentActive = idx;
        prevLensIndexMap.set(cacheKey, idx);
        positionLens(idx, false);
        onSelect(idx);
      }
    });
  });

  // 首帧同步定位（使用上次缓存的像素几何，0 回流、0 白块闪烁、0 延迟）
  const cachedList = cachedGeometryMap.get(cacheKey);
  const hasCachedMatch = Boolean(cachedList && cachedList.length === buttons.length);
  const glideFromIdx =
    prevIdx !== undefined && prevIdx !== currentActive && Boolean(buttons[prevIdx]) ? prevIdx : null;

  if (hasCachedMatch && cachedList) {
    const initialIdx = glideFromIdx !== null ? glideFromIdx : currentActive;
    const initGeom = cachedList[initialIdx];
    if (initGeom) applyLensGeom(initGeom.left, initGeom.width, true);
  }

  window.requestAnimationFrame(() => {
    if (!container.isConnected) return;
    if (glideFromIdx !== null) {
      if (!hasCachedMatch) {
        positionLens(glideFromIdx, true);
        window.requestAnimationFrame(() => {
          if (!container.isConnected) return;
          container.dataset.gliding = 'true';
          positionLens(currentActive, false);
          glideTimer = window.setTimeout(() => {
            delete container.dataset.gliding;
          }, 170);
        });
      } else {
        container.dataset.gliding = 'true';
        positionLens(currentActive, false);
        glideTimer = window.setTimeout(() => {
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

  return {
    setActive(nextIndex: number, instant = false) {
      const clamped = Math.max(0, Math.min(buttons.length - 1, nextIndex));
      const changed = clamped !== currentActive;
      currentActive = clamped;
      prevLensIndexMap.set(cacheKey, clamped);
      buttons.forEach((b, i) => {
        if (b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', String(i === clamped));
      });
      if (changed && !instant) {
        container.dataset.gliding = 'true';
        if (glideTimer) window.clearTimeout(glideTimer);
        glideTimer = window.setTimeout(() => {
          delete container.dataset.gliding;
        }, 170);
      }
      positionLens(clamped, instant);
    },
    destroy() {
      detachWin();
      if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = null; }
      if (glideTimer) { window.clearTimeout(glideTimer); glideTimer = null; }
      if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = null; }
      ro?.disconnect();
      ro = null;
    },
  };
}
