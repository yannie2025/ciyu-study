import { el } from '../dom';
import { createIcon } from '../icons';
import type {
  SelectionPopoverCallbacks,
  SelectionPopoverProps,
  UIComponentHandle,
} from '../types';
import { createResultCard } from './ResultCard';

/**
 * 视图 2：「划词」浮窗
 * 采用高对比度实色卡片材质（不使用 Liquid Glass 半透明模糊），支持按住顶部标题栏自由鼠标拖动。
 * 根节点自带 .ciyu-ui，可由 Obsidian 编辑器浮层独立挂载。
 */
export function createSelectionPopover(
  initialProps: SelectionPopoverProps,
  callbacks: SelectionPopoverCallbacks = {}
): UIComponentHandle<SelectionPopoverProps> {
  let props = initialProps;
  let cardHandle: ReturnType<typeof createResultCard> | null = null;

  const shell = el('div', 'ciyu-ui ciyu-reduced-transparency ciyu-popover-shell');
  shell.dataset.reducedTransparency = 'true';
  shell.setAttribute('role', 'dialog');
  shell.setAttribute('aria-modal', 'false');

  const header = el('header', 'ciyu-popover-header');
  header.title = '按住顶栏可拖动浮窗位置';

  const pill = el('span', 'ciyu-popover-pill');
  pill.appendChild(createIcon('languages', 'sm'));
  const pillLabel = el('span', undefined, initialProps.selectionLabel ?? '划词翻译');
  pill.appendChild(pillLabel);

  const grip = el('span', 'ciyu-popover-drag-grip');
  grip.setAttribute('aria-hidden', 'true');

  const controls = el('div', 'ciyu-card-tools');

  const pinBtn = el('button', 'ciyu-icon-btn');
  pinBtn.type = 'button';
  pinBtn.title = '固定到右侧查词栏';
  pinBtn.setAttribute('aria-label', '固定到右侧查词栏');
  pinBtn.appendChild(createIcon('pin', 'sm'));
  pinBtn.addEventListener('click', () => callbacks.onPinToSidebar?.(props.entry));

  const closeBtn = el('button', 'ciyu-icon-btn');
  closeBtn.type = 'button';
  closeBtn.title = '关闭浮窗 (Esc)';
  closeBtn.setAttribute('aria-label', '关闭划词浮窗');
  closeBtn.appendChild(createIcon('x', 'sm'));
  closeBtn.addEventListener('click', () => callbacks.onClose?.());

  controls.append(pinBtn, closeBtn);
  header.append(pill, grip, controls);

  const body = el('div', 'ciyu-popover-body');
  shell.append(header, body);

  // 鼠标按住顶栏自由拖动（缓存初始尺寸 + rAF 合帧 GPU translate3d，120Hz 零同步回流）
  let dragState: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    baseLeft: number;
    baseTop: number;
    width: number;
    height: number;
    lastX: number;
    lastY: number;
    rafId: number | null;
  } | null = null;

  const commitDragTransform = () => {
    if (!dragState) return;
    dragState.rafId = null;
    const dx = dragState.lastX - dragState.baseLeft;
    const dy = dragState.lastY - dragState.baseTop;
    shell.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select')) return;
    const win = shell.ownerDocument.defaultView ?? window;
    const rect = shell.getBoundingClientRect();
    const width = rect.width || 360;
    const height = rect.height || 240;
    const baseLeft = Math.max(8, Math.min(rect.left, win.innerWidth - width - 8));
    const baseTop = Math.max(8, Math.min(rect.top, win.innerHeight - height - 8));
    dragState = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      baseLeft,
      baseTop,
      width,
      height,
      lastX: baseLeft,
      lastY: baseTop,
      rafId: null,
    };
    shell.dataset.dragging = 'true';
    header.setPointerCapture?.(e.pointerId);
    shell.style.left = `${baseLeft}px`;
    shell.style.top = `${baseTop}px`;
    shell.style.transform = 'translate3d(0, 0, 0)';
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const win = shell.ownerDocument.defaultView ?? window;
    const rawX = dragState.baseLeft + (e.clientX - dragState.startClientX);
    const rawY = dragState.baseTop + (e.clientY - dragState.startClientY);
    dragState.lastX = Math.max(8, Math.min(win.innerWidth - dragState.width - 8, rawX));
    dragState.lastY = Math.max(8, Math.min(win.innerHeight - dragState.height - 8, rawY));
    if (dragState.rafId === null) {
      dragState.rafId = win.requestAnimationFrame(commitDragTransform);
    }
  };

  const endDrag = (e: PointerEvent) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const win = shell.ownerDocument.defaultView ?? window;
    if (dragState.rafId !== null) {
      win.cancelAnimationFrame(dragState.rafId);
      dragState.rafId = null;
    }
    if (header.hasPointerCapture?.(e.pointerId)) {
      header.releasePointerCapture(e.pointerId);
    }
    const finalX = Math.round(dragState.lastX);
    const finalY = Math.round(dragState.lastY);
    shell.style.transform = '';
    shell.style.left = `${finalX}px`;
    shell.style.top = `${finalY}px`;
    callbacks.onDragMove?.({ x: finalX, y: finalY });
    dragState = null;
    delete shell.dataset.dragging;
  };

  header.addEventListener('pointerdown', onPointerDown);
  header.addEventListener('pointermove', onPointerMove);
  header.addEventListener('pointerup', endDrag);
  header.addEventListener('pointercancel', endDrag);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && props.visible) {
      callbacks.onClose?.();
    }
  };
  shell.addEventListener('keydown', onKeyDown);

  function render(): void {
    shell.hidden = !props.visible;
    pillLabel.textContent = props.selectionLabel ?? '划词翻译';

    if (!props.visible) return;

    if (!cardHandle) {
      cardHandle = createResultCard(
        {
          entry: props.entry,
          targetNotePath: props.targetNotePath,
          detailsExpanded: props.detailsExpanded ?? false,
          isSpeaking: props.isSpeaking,
          compact: true,
        },
        callbacks
      );
      body.appendChild(cardHandle.element);
    } else {
      cardHandle.update({
        entry: props.entry,
        targetNotePath: props.targetNotePath,
        detailsExpanded: props.detailsExpanded ?? false,
        isSpeaking: props.isSpeaking,
        compact: true,
      });
    }
  }

  render();

  return {
    element: shell,
    update(nextProps) {
      props = nextProps;
      render();
    },
    destroy() {
      header.removeEventListener('pointerdown', onPointerDown);
      header.removeEventListener('pointermove', onPointerMove);
      header.removeEventListener('pointerup', endDrag);
      header.removeEventListener('pointercancel', endDrag);
      shell.removeEventListener('keydown', onKeyDown);
      cardHandle?.destroy();
      shell.remove();
    },
  };
}
