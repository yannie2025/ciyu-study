import { applyCssProps, el, formatPhonetic } from '../dom';
import { disposeGlassPreferences } from '../glass';
import { createIcon } from '../icons';
import {
  CIYU_UPPER_POPOVER_OVERLAY_SELECTOR,
  consumeEscapeEvent,
  hasBlockingOverlay,
} from '../keyboard';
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
  let expandedOverride = false;
  let miniCollectedId: string | null = null;

  const shell = el('div', 'ciyu-ui ciyu-reduced-transparency ciyu-popover-shell');
  shell.dataset.reducedTransparency = 'true';
  shell.setAttribute('role', 'dialog');
  shell.setAttribute('aria-modal', 'false');

  const header = el('header', 'ciyu-popover-header');
  header.title = '按住拖动位置 · 双击切换 2 行随读微浮条';

  const pill = el('span', 'ciyu-popover-pill');
  pill.appendChild(createIcon('languages', 'sm'));
  const pillLabel = el('span', undefined, initialProps.selectionLabel ?? '划词翻译');
  pill.appendChild(pillLabel);

  const grip = el('span', 'ciyu-popover-drag-grip');
  grip.setAttribute('aria-hidden', 'true');

  const controls = el('div', 'ciyu-card-tools');

  const compactToggleBtn = el('button', 'ciyu-icon-btn');
  compactToggleBtn.type = 'button';
  compactToggleBtn.title = '切换为 2 行随读微浮条（不遮正文）';
  compactToggleBtn.setAttribute('aria-label', '切换为随读微浮条');
  compactToggleBtn.appendChild(createIcon('chevron-down', 'sm'));
  compactToggleBtn.addEventListener('click', () => {
    expandedOverride = false;
    props = { ...props, miniBarMode: true };
    render();
    callbacks.onToggleMiniBarMode?.(true);
  });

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

  controls.append(compactToggleBtn, pinBtn, closeBtn);
  header.append(pill, grip, controls);

  const miniBarHost = el('div', 'ciyu-mini-peek-bar');
  miniBarHost.title = '按住空白处可拖动浮条位置';
  miniBarHost.hidden = true;

  const body = el('div', 'ciyu-popover-body');
  shell.append(header, miniBarHost, body);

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

  let dragHandleEl: HTMLElement | null = null;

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
    dragHandleEl = (e.currentTarget as HTMLElement | null) ?? header;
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
    dragHandleEl.setPointerCapture?.(e.pointerId);
    applyCssProps(shell, {
      left: `${baseLeft}px`,
      top: `${baseTop}px`,
      transform: 'translate3d(0, 0, 0)',
    });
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
    if (dragHandleEl?.hasPointerCapture?.(e.pointerId)) {
      dragHandleEl.releasePointerCapture(e.pointerId);
    }
    dragHandleEl = null;
    const finalX = Math.round(dragState.lastX);
    const finalY = Math.round(dragState.lastY);
    applyCssProps(shell, {
      transform: '',
      left: `${finalX}px`,
      top: `${finalY}px`,
    });
    callbacks.onDragMove?.({ x: finalX, y: finalY });
    dragState = null;
    delete shell.dataset.dragging;
  };

  for (const dragEl of [header, miniBarHost]) {
    dragEl.addEventListener('pointerdown', onPointerDown);
    dragEl.addEventListener('pointermove', onPointerMove);
    dragEl.addEventListener('pointerup', endDrag);
    dragEl.addEventListener('pointercancel', endDrag);
    dragEl.addEventListener('dblclick', (e) => {
      if (props.entry.kind === 'sentence') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, textarea, select')) return;
      const isCurrentlyMini = Boolean(props.miniBarMode) && !expandedOverride;
      if (isCurrentlyMini) {
        expandedOverride = true;
        props = { ...props, miniBarMode: false };
        render();
        callbacks.onToggleMiniBarMode?.(false);
      } else {
        expandedOverride = false;
        props = { ...props, miniBarMode: true };
        render();
        callbacks.onToggleMiniBarMode?.(true);
      }
    });
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && props.visible) {
      if (hasBlockingOverlay(shell.ownerDocument, shell, CIYU_UPPER_POPOVER_OVERLAY_SELECTOR)) {
        return;
      }
      consumeEscapeEvent(e);
      callbacks.onClose?.();
    }
  };
  shell.addEventListener('keydown', onKeyDown);

  function renderMiniBar(): void {
    miniBarHost.replaceChildren();
    const entry = props.entry;
    const topSense = entry.senses[0];

    const topRow = el('div', 'ciyu-mini-peek-top');
    const titleCluster = el('div', 'ciyu-mini-peek-word-wrap');
    titleCluster.appendChild(el('strong', 'ciyu-mini-peek-word', entry.term));
    if (topSense?.isContextMatch) {
      titleCluster.appendChild(el('span', 'ciyu-context-sense-badge', '本句义'));
    }

    const actions = el('div', 'ciyu-mini-peek-actions');
    const speakBtn = el('button', 'ciyu-icon-btn');
    speakBtn.type = 'button';
    speakBtn.title = '朗读 (R)';
    speakBtn.setAttribute('aria-label', '朗读');
    speakBtn.appendChild(createIcon('volume-2', 'sm'));
    speakBtn.addEventListener('click', () => callbacks.onSpeak?.(entry));

    const isSaved = Boolean(entry.inVocabulary || miniCollectedId === entry.id);
    const collectBtn = el(
      'button',
      isSaved
        ? 'ciyu-mini-peek-collect-btn ciyu-mini-peek-collect-btn--saved'
        : 'ciyu-mini-peek-collect-btn'
    );
    collectBtn.type = 'button';
    collectBtn.disabled = isSaved;
    collectBtn.title = isSaved ? '已收词（生词本 + 今日归档）' : '一键收词（生词本 + 今日归档）';
    collectBtn.setAttribute('aria-label', isSaved ? '已收词' : '一键收词');
    collectBtn.append(
      createIcon(isSaved ? 'bookmark-check' : 'bookmark', 'sm'),
      el('span', undefined, isSaved ? '已收' : '收词')
    );
    collectBtn.addEventListener('click', () => {
      if (collectBtn.disabled || entry.inVocabulary || miniCollectedId === entry.id) return;
      miniCollectedId = entry.id;
      collectBtn.disabled = true;
      collectBtn.classList.add('ciyu-mini-peek-collect-btn--saved');
      collectBtn.title = '已收词（生词本 + 今日归档）';
      collectBtn.setAttribute('aria-label', '已收词');
      collectBtn.replaceChildren(createIcon('bookmark-check', 'sm'), el('span', undefined, '已收'));
      if (callbacks.onQuickCollect) {
        callbacks.onQuickCollect(entry);
      } else {
        if (!entry.inVocabulary) callbacks.onAddToVocabulary?.(entry);
        callbacks.onSaveToToday?.(entry);
      }
    });

    const expandBtn = el('button', 'ciyu-mini-peek-expand-btn', '展开');
    expandBtn.type = 'button';
    expandBtn.title = '展开完整释义、搭配与词根词网';
    expandBtn.addEventListener('click', () => {
      expandedOverride = true;
      render();
      callbacks.onToggleMiniBarMode?.(false);
    });

    const miniCloseBtn = el('button', 'ciyu-icon-btn');
    miniCloseBtn.type = 'button';
    miniCloseBtn.title = '关闭 (Esc)';
    miniCloseBtn.setAttribute('aria-label', '关闭划词浮窗');
    miniCloseBtn.appendChild(createIcon('x', 'sm'));
    miniCloseBtn.addEventListener('click', () => callbacks.onClose?.());

    actions.append(speakBtn, collectBtn, expandBtn, miniCloseBtn);
    topRow.append(titleCluster, actions);

    const glossRow = el('div', 'ciyu-mini-peek-gloss');
    if (topSense?.partOfSpeech) {
      glossRow.appendChild(el('span', 'ciyu-mini-peek-pos', topSense.partOfSpeech));
    }
    const phoneticText = formatPhonetic(entry.phonetic || entry.phoneticUs || '');
    if (phoneticText) {
      glossRow.appendChild(el('span', 'ciyu-mini-peek-phonetic', phoneticText));
    }
    const briefMeaning =
      entry.senses
        .slice(0, 2)
        .map((s) => s.meaningZh)
        .filter(Boolean)
        .join('；') || '暂无释义';
    glossRow.appendChild(el('span', 'ciyu-mini-peek-text', briefMeaning));

    miniBarHost.append(topRow, glossRow);
  }

  function render(): void {
    shell.hidden = !props.visible;
    pillLabel.textContent = props.selectionLabel ?? '划词翻译';

    if (!props.visible) return;

    const showMiniBar =
      Boolean(props.miniBarMode) && !expandedOverride && props.entry.kind !== 'sentence';
    shell.classList.toggle('ciyu-popover-shell--minibar', showMiniBar);
    header.hidden = showMiniBar;
    miniBarHost.hidden = !showMiniBar;
    body.hidden = showMiniBar;
    compactToggleBtn.hidden = props.entry.kind === 'sentence';

    if (showMiniBar) {
      renderMiniBar();
      return;
    }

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
      if (nextProps.entry.id !== props.entry.id) {
        expandedOverride = false;
        miniCollectedId = null;
      }
      props = nextProps;
      render();
    },
    destroy() {
      if (dragState && dragState.rafId !== null) {
        const win = shell.ownerDocument.defaultView ?? window;
        win.cancelAnimationFrame(dragState.rafId);
        dragState.rafId = null;
      }
      dragState = null;
      dragHandleEl = null;
      for (const dragEl of [header, miniBarHost]) {
        dragEl.removeEventListener('pointerdown', onPointerDown);
        dragEl.removeEventListener('pointermove', onPointerMove);
        dragEl.removeEventListener('pointerup', endDrag);
        dragEl.removeEventListener('pointercancel', endDrag);
      }
      shell.removeEventListener('keydown', onKeyDown);
      disposeGlassPreferences(shell);
      cardHandle?.destroy();
      shell.remove();
    },
  };
}
