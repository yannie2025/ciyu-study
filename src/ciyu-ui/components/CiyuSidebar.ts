import { CIYU_VERSION } from '../changelog';
import { el, applyCssProps } from '../dom';
import { applyGlassPreferences } from '../glass';
import { createBrandLogo, createIcon } from '../icons';
import { attachAdaptiveProMotion } from '../promotion';
import type {
  CiyuSidebarCallbacks,
  CiyuSidebarProps,
  ExamSubViewId,
  UIComponentHandle,
} from '../types';
import { createArchiveView } from './ArchiveView';
import { createExamBankView } from './ExamBankView';
import { createExamWorkspaceView } from './ExamWorkspaceView';
import { attachLiquidLens } from './LiquidSegmented';
import { createListeningIntensiveView } from './ListeningIntensiveView';
import { createLookupView } from './LookupView';
import { createMistakeBookView } from './MistakeBookView';
import { createReviewView } from './ReviewView';
import { createSegmentedNav } from './SegmentedNav';
import { createSettingsView } from './SettingsView';
import { createVocabularyView } from './VocabularyView';

/**
 * 词屿 Obsidian 侧栏总容器
 * 负责承载顶部品牌状态、分段导航和五个侧栏视图（查词 / 生词本 / 今日复习 / 每日归档 / 模型设置）。
 * 所有样式严格在 .ciyu-ui 内生效。
 */
export function createCiyuSidebar(
  initialProps: CiyuSidebarProps,
  callbacks: CiyuSidebarCallbacks
): UIComponentHandle<CiyuSidebarProps> {
  let props: CiyuSidebarProps = { ...initialProps };

  const root = el('aside', 'ciyu-ui ciyu-sidebar ciyu-sidebar-shell');
  // 阻断右侧栏内触摸事件向外冒泡到 Obsidian 工作区，防止在词屿内滑动时误触发 Obsidian 本地右滑手势
  // 使用 passive: true 保证原生纵滚 100% 流畅，子控件仍先于 root 正常响应
  const stopSidebarTouchBubble = (e: TouchEvent) => {
    e.stopPropagation();
  };
  root.addEventListener('touchstart', stopSidebarTouchBubble, { passive: true });
  root.addEventListener('touchmove', stopSidebarTouchBubble, { passive: true });
  root.addEventListener('touchend', stopSidebarTouchBubble, { passive: true });
  root.addEventListener('touchcancel', stopSidebarTouchBubble, { passive: true });

  // 防止在 iPad 上用 Apple Pencil / 手写笔滑动右侧栏时误触输入框聚焦或随手写弹出键盘
  // 轻点输入框仍可正常打字，只要手写笔移动超过 6px（判定为滑动）立刻屏蔽聚焦并收起键盘
  let sidebarPenDownY = 0;
  let sidebarPenDownX = 0;
  let sidebarPenScrolling = false;
  let sidebarPenTargetInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  let sidebarPenPrevInputMode: string | null = null;
  let sidebarPenPrevReadOnly = false;

  const restorePenInput = () => {
    if (sidebarPenTargetInput) {
      if (sidebarPenPrevInputMode === null) {
        sidebarPenTargetInput.removeAttribute('inputmode');
      } else {
        sidebarPenTargetInput.setAttribute('inputmode', sidebarPenPrevInputMode);
      }
      sidebarPenTargetInput.readOnly = sidebarPenPrevReadOnly;
      sidebarPenTargetInput = null;
    }
    sidebarPenScrolling = false;
  };

  root.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.pointerType !== 'pen' && e.pointerType !== 'touch') return;
    restorePenInput();
    sidebarPenDownX = e.clientX;
    sidebarPenDownY = e.clientY;
    sidebarPenScrolling = false;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) {
      sidebarPenTargetInput = t;
      sidebarPenPrevInputMode = t.getAttribute('inputmode');
      sidebarPenPrevReadOnly = t.readOnly;
      // 手写笔刚落到输入框时先暂锁 inputmode，若只是轻点未滑动则在 pointerup 立刻放开聚焦
      if (e.pointerType === 'pen') {
        t.setAttribute('inputmode', 'none');
        t.readOnly = true;
      }
    }
  }, true);

  root.addEventListener('pointermove', (e: PointerEvent) => {
    if (e.pointerType !== 'pen' && e.pointerType !== 'touch') return;
    if (!sidebarPenScrolling && Math.hypot(e.clientX - sidebarPenDownX, e.clientY - sidebarPenDownY) > 6) {
      sidebarPenScrolling = true;
      if (sidebarPenTargetInput) {
        sidebarPenTargetInput.setAttribute('inputmode', 'none');
        sidebarPenTargetInput.readOnly = true;
        try { sidebarPenTargetInput.blur(); } catch (err) { void err; }
      }
      const ae = document.activeElement;
      if (ae instanceof HTMLElement && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
        try { ae.blur(); } catch (err) { void err; }
      }
    }
  }, { capture: true, passive: true });

  root.addEventListener('pointerup', (e: PointerEvent) => {
    if (e.pointerType !== 'pen' && e.pointerType !== 'touch') return;
    const input = sidebarPenTargetInput;
    const wasScrolling = sidebarPenScrolling;
    restorePenInput();
    if (wasScrolling) {
      if (input) {
        try { input.blur(); } catch (err) { void err; }
      }
    } else if (e.pointerType === 'pen' && input) {
      // 确认为手写笔轻点输入框（非滑动），主动聚焦以正常打字/随手写
      try { input.focus(); } catch (err) { void err; }
    }
  }, true);

  root.addEventListener('pointercancel', () => restorePenInput(), true);
  const detachProMotion = attachAdaptiveProMotion(root, () => {
    applyGlassPreferences(root, props.preferences);
  });

  const header = el('header', 'ciyu-sidebar-header');
  const brandRow = el('div', 'ciyu-brand-row');

  const brand = el('div', 'ciyu-brand');
  const brandMark = el('span', 'ciyu-brand-mark');
  brandMark.appendChild(createBrandLogo());
  brand.append(
    brandMark,
    el('span', 'ciyu-brand-title', '词屿')
  );

  const rightTools = el('div', 'ciyu-brand-tools');

  const glassToggleBtn = el('button', 'ciyu-settings-top-btn ciyu-glass-quick-toggle');
  glassToggleBtn.type = 'button';
  glassToggleBtn.title = '一键开关 Liquid Glass 液态玻璃材质';
  glassToggleBtn.setAttribute('aria-label', '开关 Liquid Glass 材质');
  glassToggleBtn.append(createIcon('sparkles', 'sm'));
  glassToggleBtn.addEventListener('click', () => {
    const currentOn =
      props.preferences.liquidGlass && !props.preferences.reducedTransparency;
    const nextOn = !currentOn;
    // 0ms 乐观立即切换视觉材质，不等 iCloud 磁盘写入完成
    props = {
      ...props,
      preferences: {
        ...props.preferences,
        liquidGlass: nextOn,
        reducedTransparency: !nextOn,
      },
    };
    applyGlassPreferences(root, props.preferences);
    glassToggleBtn.setAttribute('aria-pressed', String(nextOn));
    callbacks.onToggleLiquidGlass?.(nextOn);
  });

  const metaPill = el('button', 'ciyu-brand-meta ciyu-brand-meta--btn');
  metaPill.type = 'button';
  const statusDot = el('span', 'ciyu-status-dot');
  const modelText = el('span');
  metaPill.append(statusDot, modelText);
  metaPill.addEventListener('click', () => {
    const isDisconnected =
      props.connectionStatus !== 'connected'
      && props.connectionStatus !== 'checking'
      && !props.settings.inference;
    if (isDisconnected && !props.settings.isMobile && callbacks.settings.onInstallOllama) {
      callbacks.settings.onInstallOllama();
    } else {
      callbacks.onOpenModelSettings?.();
    }
  });

  const versionBadge = el('span', 'ciyu-version-pill');
  versionBadge.title = `当前版本 v${props.appVersion || CIYU_VERSION}（完整更新日志请见「设置 → 关于词屿」）`;
  const versionLabel = el('span', 'ciyu-version-text', `v${props.appVersion || CIYU_VERSION}`);
  versionBadge.appendChild(versionLabel);

  let lastStudyTab: CiyuSidebarProps['activeTab'] =
    props.activeTab === 'settings' || props.activeTab === 'dictionaries' ? 'lookup' : props.activeTab;

  const settingsTopBtn = el('button', 'ciyu-settings-top-btn');
  settingsTopBtn.type = 'button';
  settingsTopBtn.title = '设置与离线词库';
  settingsTopBtn.setAttribute('aria-label', '设置');
  settingsTopBtn.appendChild(createIcon('sliders', 'sm'));
  settingsTopBtn.addEventListener('click', () => {
    const inSettings = props.activeTab === 'settings' || props.activeTab === 'dictionaries';
    callbacks.onTabChange?.(inSettings ? lastStudyTab : 'settings');
  });

  const readingLockBtn = el('button', 'ciyu-glass-quick-toggle ciyu-reading-lock-btn');
  readingLockBtn.type = 'button';
  const formatReadingLockLabel = (locked: boolean) => (locked ? '精读' : '编辑');
  const formatReadingLockTitle = (locked: boolean) =>
    locked
      ? '当前为精读态：单点查词不弹键盘，双击正文立刻切入编辑（点此手动切编辑）'
      : '当前为编辑态：可自由修改笔记（点此一键锁回精读防弹键盘）';
  const readingLockIconWrap = el('span', 'ciyu-top-pill-icon');
  const setReadingLockIcon = (locked: boolean) => {
    readingLockIconWrap.replaceChildren(createIcon(locked ? 'book-open' : 'pencil', 'sm'));
  };
  setReadingLockIcon(Boolean(props.readingLock));
  readingLockBtn.title = formatReadingLockTitle(Boolean(props.readingLock));
  const readingLockText = el('span', undefined, formatReadingLockLabel(Boolean(props.readingLock)));
  readingLockBtn.append(readingLockIconWrap, readingLockText);
  readingLockBtn.setAttribute('aria-pressed', String(Boolean(props.readingLock)));
  readingLockBtn.addEventListener('click', () => {
    const next = !props.readingLock;
    props = { ...props, readingLock: next };
    readingLockBtn.setAttribute('aria-pressed', String(next));
    readingLockBtn.title = formatReadingLockTitle(next);
    setReadingLockIcon(next);
    readingLockText.textContent = formatReadingLockLabel(next);
    callbacks.onToggleReadingLock?.(next);
  });

  const reloadTopBtn = el('button', 'ciyu-settings-top-btn ciyu-reload-top-btn');
  reloadTopBtn.type = 'button';
  reloadTopBtn.title = '一键重载 Obsidian（方便 iPad 调试与刷新插件）';
  reloadTopBtn.setAttribute('aria-label', '一键重载');
  reloadTopBtn.appendChild(createIcon('refresh-cw', 'sm'));
  reloadTopBtn.addEventListener('click', () => callbacks.onReloadApp?.());

  // 极简顶栏：只保留「精读/编辑」「模型状态」「玻璃」「重载」「设置」（版本号收纳于设置→关于词屿，留白更清爽）
  rightTools.append(readingLockBtn, metaPill, glassToggleBtn, reloadTopBtn, settingsTopBtn);
  brandRow.append(brand, rightTools);

  const navHandle = createSegmentedNav(
    {
      activeTab: props.activeTab,
      dueTodayCount: props.dueTodayCount,
    },
    {
      onTabChange: callbacks.onTabChange,
    }
  );

  header.append(brandRow, navHandle.element);

  const body = el('main', 'ciyu-sidebar-body');

  const lookupHandle = createLookupView(props.lookup, callbacks.lookup);
  const vocabHandle = createVocabularyView(props.vocabulary, callbacks.vocabulary);
  const reviewHandle = createReviewView(props.review, callbacks.review);
  const archiveHandle = createArchiveView(props.archive, callbacks.archive);
  const dictionaryPanel = el('section', 'ciyu-dictionaries-view');
  const settingsHandle = createSettingsView(
    {
      ...props.settings,
      dictionarySlot: dictionaryPanel,
      requestedCategory: props.activeTab === 'dictionaries' ? 'dictionaries' : undefined,
    },
    callbacks.settings
  );

  const examsPanel = el('section', 'ciyu-exams-view');

  // 兼容旧版 v0.3.5 未传 examBank 时的回退按钮卡片
  const legacyExamsCard = el('div', 'ciyu-surface ciyu-state-card');
  const examsDescription = el('p', 'ciyu-state-desc');
  const batchCet6 = el('button', 'ciyu-btn ciyu-btn--primary', '批量下载历年真题');
  batchCet6.type = 'button';
  batchCet6.addEventListener('click', () => callbacks.onDownloadCet6?.());
  const localIndex = el('button', 'ciyu-btn ciyu-btn--glass', '打开真题下载索引');
  localIndex.type = 'button';
  localIndex.addEventListener('click', () => callbacks.onOpenCet6Index?.());
  const importExams = el('button', 'ciyu-btn ciyu-btn--glass', '导入样卷或其他试卷');
  importExams.type = 'button';
  importExams.addEventListener('click', () => callbacks.onImportExams?.());
  const openLastExam = el('button', 'ciyu-btn ciyu-btn--glass', '打开上次导入的文字版');
  openLastExam.type = 'button';
  openLastExam.addEventListener('click', () => callbacks.onOpenLastExam?.());
  const openExams = el('button', 'ciyu-btn ciyu-btn--glass', '打开六级题库索引');
  openExams.type = 'button';
  openExams.addEventListener('click', () => callbacks.onOpenExamBank?.());
  legacyExamsCard.append(
    el('h3', 'ciyu-state-title', '六级考试题库'),
    examsDescription,
    batchCet6,
    localIndex,
    importExams,
    openLastExam,
    openExams
  );

  const examSubNav = el('div', 'ciyu-exam-subnav');
  examSubNav.setAttribute('role', 'navigation');
  examSubNav.setAttribute('aria-label', '六级闭环子页面切换');

  const wideCompanionCard = el('div', 'ciyu-surface ciyu-state-card');
  wideCompanionCard.hidden = true;
  const wideCardIcon = el('div', 'ciyu-state-icon');
  wideCardIcon.appendChild(createIcon('headphones', 'lg'));
  const wideCardTitle = el('h3', 'ciyu-state-title', '六级题库已在左侧宽屏打开');
  const wideCardDesc = el(
    'p',
    'ciyu-state-desc',
    '左侧主窗口当前正在显示题库内容，已自动避免左右重复。你可以切到「查词 / 生词 / 复习 / 归档」配合学习，或点击下方直接进入双屏听力自查（左做题 · 右原文）。'
  );
  const wideCardActions = el('div', 'ciyu-quick-picks');
  const enterDualListeningBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '进入双屏听力自查');
  enterDualListeningBtn.type = 'button';
  enterDualListeningBtn.addEventListener('click', () => {
    callbacks.onExamSubViewChange?.('listening');
  });
  const returnToSidebarBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '收起左侧宽屏，回到右侧栏');
  returnToSidebarBtn.type = 'button';
  returnToSidebarBtn.addEventListener('click', () => {
    const pid = props.listening?.paperId ?? '202606-1';
    callbacks.listening?.onOpenInWideWorkspace?.(pid);
  });
  wideCardActions.append(enterDualListeningBtn, returnToSidebarBtn);
  wideCompanionCard.append(wideCardIcon, wideCardTitle, wideCardDesc, wideCardActions);

  let examBankHandle: UIComponentHandle<NonNullable<CiyuSidebarProps['examBank']>> | null = null;
  let examWorkspaceHandle: UIComponentHandle<NonNullable<CiyuSidebarProps['examWorkspace']>> | null = null;
  let listeningHandle: UIComponentHandle<NonNullable<CiyuSidebarProps['listening']>> | null = null;
  let mistakesHandle: UIComponentHandle<NonNullable<CiyuSidebarProps['mistakes']>> | null = null;
  let lastExamSubNavSig = '';
  let lastRenderedDictKey: string | undefined;
  let lastRenderedNotesKey: string | undefined;
  const dirtyPanels = new Set<string>();

  examsPanel.append(examSubNav, wideCompanionCard, legacyExamsCard);
  const archivePanel = el('section', 'ciyu-notes-view');
  const notesHost = el('div', 'ciyu-note-manager');
  archivePanel.append(notesHost, archiveHandle.element);
  const panelMap = {
    lookup: lookupHandle.element,
    vocabulary: vocabHandle.element,
    review: reviewHandle.element,
    archive: archivePanel,
    exams: examsPanel,
    settings: settingsHandle.element,
  } as const;

  Object.entries(panelMap).forEach(([id, panel]) => {
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('data-tab-panel', id);
    body.appendChild(panel);
  });

  // iPadOS / 触屏右侧栏左边缘触控拖宽把手
  // 禁用 Obsidian 原生紫色细线，实时流畅调整右侧栏宽度（拖拽期关毛玻璃 + rAF/节流防主线程积压 + window 捕获层防左滑目录冲突）
  const touchResizer = el('div', 'ciyu-touch-resizer');
  touchResizer.setAttribute('role', 'separator');
  touchResizer.setAttribute('aria-orientation', 'vertical');
  touchResizer.setAttribute('aria-label', '左右拖动调整词屿侧边栏宽度');
  touchResizer.appendChild(el('span', 'ciyu-touch-resizer-pill'));
  let resizing = false;
  let activePointerId: number | null = null;
  let resizeStartX = 0;
  let resizeStartW = 0;
  let latestDragW = 0;
  let lastApplyTime = 0;
  let cachedHostSplit: HTMLElement | null = null;
  let cachedPrevTransition = '';
  let cachedPrevTouchAction = '';
  let resizeRaf: number | null = null;
  let pendingClientX = 0;
  let swallowTouchUntil = 0;

  const MIN_SIDEBAR_W = 240;

  const findHostSplit = (): HTMLElement | null =>
    root.closest<HTMLElement>('.workspace-split.mod-right-split, .workspace-drawer.mod-right');

  const isResizerTarget = (target: EventTarget | null): boolean =>
    target instanceof Node && (target === touchResizer || touchResizer.contains(target));

  const applyHostWidth = (widthPx: number) => {
    if (!cachedHostSplit) return;
    cachedHostSplit.style.width = `${widthPx}px`;
    cachedHostSplit.style.flexBasis = `${widthPx}px`;
  };

  const flushResize = (force = false) => {
    resizeRaf = null;
    if (!resizing || !cachedHostSplit) return;
    const now = performance.now();
    if (!force && now - lastApplyTime < 20) {
      resizeRaf = window.requestAnimationFrame(() => flushResize(false));
      return;
    }
    const dx = resizeStartX - pendingClientX;
    const maxW = Math.max(320, Math.round((window.innerWidth || 1024) * 0.65));
    const nextW = Math.max(MIN_SIDEBAR_W, Math.min(maxW, Math.round(resizeStartW + dx)));
    if (!force && Math.abs(nextW - latestDragW) < 2) return;
    if (nextW === latestDragW) return;
    latestDragW = nextW;
    lastApplyTime = now;
    applyHostWidth(nextW);
  };

  const beginResize = (clientX: number, pointerId: number | null) => {
    if (resizing) {
      if (pointerId !== null && activePointerId === null) activePointerId = pointerId;
      return;
    }
    cachedHostSplit = findHostSplit();
    if (!cachedHostSplit) return;
    const rect = cachedHostSplit.getBoundingClientRect();
    resizing = true;
    activePointerId = pointerId;
    resizeStartX = clientX;
    pendingClientX = clientX;
    resizeStartW = Math.round(rect.width || 360);
    latestDragW = resizeStartW;
    lastApplyTime = 0;
    cachedPrevTransition = cachedHostSplit.style.transition;
    cachedPrevTouchAction = cachedHostSplit.style.touchAction;
    applyCssProps(cachedHostSplit, { 'transition': 'none' });
    applyCssProps(cachedHostSplit, { 'touch-action': 'none' });
    touchResizer.dataset.dragging = 'true';
    root.dataset.resizing = 'true';
    if (pointerId !== null) {
      try {
        touchResizer.setPointerCapture(pointerId);
      } catch (err) { void err; }
    }
  };

  const scheduleResizeTo = (clientX: number) => {
    pendingClientX = clientX;
    if (resizeRaf === null) {
      resizeRaf = window.requestAnimationFrame(() => flushResize(false));
    }
  };

  const finishResize = (pointerId: number | null) => {
    if (!resizing) return;
    if (resizeRaf !== null) {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = null;
    }
    flushResize(true);
    resizing = false;
    swallowTouchUntil = Date.now() + 180;
    const releaseId = pointerId ?? activePointerId;
    activePointerId = null;
    delete touchResizer.dataset.dragging;
    delete root.dataset.resizing;
    if (cachedHostSplit) {
      cachedHostSplit.style.transition = cachedPrevTransition;
      cachedHostSplit.style.touchAction = cachedPrevTouchAction;
      cachedHostSplit = null;
    }
    if (releaseId !== null) {
      try {
        if (touchResizer.hasPointerCapture?.(releaseId)) {
          touchResizer.releasePointerCapture(releaseId);
        }
      } catch (err) { void err; }
    }
    if (latestDragW >= MIN_SIDEBAR_W) callbacks.onResizeSidebarWidth?.(latestDragW);
  };

  const onWindowPointerDown = (e: PointerEvent) => {
    if (!isResizerTarget(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopImmediatePropagation();
    e.stopPropagation();
    e.preventDefault();
    beginResize(e.clientX, e.pointerId);
  };

  const onWindowPointerMove = (e: PointerEvent) => {
    if (!resizing) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    e.stopImmediatePropagation();
    e.stopPropagation();
    e.preventDefault();
    scheduleResizeTo(e.clientX);
  };

  const onWindowPointerEnd = (e: PointerEvent) => {
    if (!resizing) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    e.stopImmediatePropagation();
    e.stopPropagation();
    finishResize(e.pointerId);
  };

  const onWindowTouchStart = (e: TouchEvent) => {
    if (!resizing && !isResizerTarget(e.target)) return;
    e.stopImmediatePropagation();
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    const t = e.touches[0];
    if (t) beginResize(t.clientX, null);
  };

  const onWindowTouchMove = (e: TouchEvent) => {
    if (!resizing && !isResizerTarget(e.target)) return;
    e.stopImmediatePropagation();
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    const t = e.touches[0];
    if (t) scheduleResizeTo(t.clientX);
  };

  const onWindowTouchEnd = (e: TouchEvent) => {
    const shouldSwallow = resizing || isResizerTarget(e.target) || Date.now() < swallowTouchUntil;
    if (!shouldSwallow) return;
    e.stopImmediatePropagation();
    e.stopPropagation();
    if (resizing) finishResize(null);
  };

  const captureNonPassive: AddEventListenerOptions = { capture: true, passive: false };
  window.addEventListener('pointerdown', onWindowPointerDown, captureNonPassive);
  window.addEventListener('pointermove', onWindowPointerMove, captureNonPassive);
  window.addEventListener('pointerup', onWindowPointerEnd, captureNonPassive);
  window.addEventListener('pointercancel', onWindowPointerEnd, captureNonPassive);
  window.addEventListener('touchstart', onWindowTouchStart, captureNonPassive);
  window.addEventListener('touchmove', onWindowTouchMove, captureNonPassive);
  window.addEventListener('touchend', onWindowTouchEnd, captureNonPassive);
  window.addEventListener('touchcancel', onWindowTouchEnd, captureNonPassive);

  const detachResizerShield = () => {
    window.removeEventListener('pointerdown', onWindowPointerDown, captureNonPassive);
    window.removeEventListener('pointermove', onWindowPointerMove, captureNonPassive);
    window.removeEventListener('pointerup', onWindowPointerEnd, captureNonPassive);
    window.removeEventListener('pointercancel', onWindowPointerEnd, captureNonPassive);
    window.removeEventListener('touchstart', onWindowTouchStart, captureNonPassive);
    window.removeEventListener('touchmove', onWindowTouchMove, captureNonPassive);
    window.removeEventListener('touchend', onWindowTouchEnd, captureNonPassive);
    window.removeEventListener('touchcancel', onWindowTouchEnd, captureNonPassive);
  };

  root.append(touchResizer, header, body);

  function sync(previous?: CiyuSidebarProps): void {
    applyGlassPreferences(root, props.preferences);

    const glassOn =
      props.preferences.liquidGlass && !props.preferences.reducedTransparency;
    glassToggleBtn.setAttribute('aria-pressed', String(glassOn));
    glassToggleBtn.setAttribute(
      'aria-label',
      glassOn ? '关闭 Liquid Glass 效果' : '开启 Liquid Glass 效果'
    );
    glassToggleBtn.title = glassOn ? 'Liquid Glass：已开启（点击关闭）' : 'Liquid Glass：已关闭（点击开启）';
    const lockOn = Boolean(props.readingLock);
    readingLockBtn.setAttribute('aria-pressed', String(lockOn));
    readingLockBtn.title = formatReadingLockTitle(lockOn);
    setReadingLockIcon(lockOn);
    readingLockText.textContent = formatReadingLockLabel(lockOn);
    versionLabel.textContent = `v${props.appVersion || CIYU_VERSION}`;

    const cloudActive = Boolean(
      props.settings.cloudApi?.enabled
      && props.settings.cloudApi.apiKey
      && props.settings.cloudApi.model
    );
    const isDisconnected =
      !cloudActive
      && props.connectionStatus !== 'connected'
      && props.connectionStatus !== 'checking'
      && !props.settings.inference;

    statusDot.className =
      cloudActive || props.connectionStatus === 'connected'
        ? 'ciyu-status-dot ciyu-status-dot--ok'
        : props.connectionStatus === 'checking'
        ? 'ciyu-status-dot ciyu-status-dot--warn'
        : 'ciyu-status-dot ciyu-status-dot--error';

    metaPill.dataset.disconnected = String(isDisconnected);
    if (cloudActive) {
      metaPill.title = `当前已启用云端 API：${props.settings.cloudApi?.model}（点此管理模型）`;
    } else if (isDisconnected) {
      metaPill.title = !props.settings.isMobile
        ? '点击打开傻瓜式一键安装 / 启动 Ollama 向导'
        : '点击配置免 Ollama 云端 API 或局域网 Ollama';
    } else {
      metaPill.title = '点击打开模型设置';
    }

    const rawCloudName = String(props.settings.cloudApi?.model || '').split('/').pop() || '云端模型';
    const shortCloudName = rawCloudName.replace(/-(?:Instruct|Chat|Preview|Latest)$/iu, '');
    modelText.textContent = cloudActive
      ? `云端·${shortCloudName}`
      : props.connectionStatus === 'connected' || props.settings.inference
      ? props.activeModelName
      : props.connectionStatus === 'checking'
      ? '检测中…'
      : !props.settings.isMobile
      ? '安装 Ollama'
      : '配置 AI';

    const inSettings = props.activeTab === 'settings' || props.activeTab === 'dictionaries';
    if (!inSettings) lastStudyTab = props.activeTab;
    settingsTopBtn.classList.toggle('ciyu-settings-top-btn--active', inSettings);
    settingsTopBtn.setAttribute('aria-pressed', String(inSettings));

    if (!previous || previous.activeTab !== props.activeTab || previous.dueTodayCount !== props.dueTodayCount) {
      const navFocused = navHandle.element.contains(root.ownerDocument.activeElement);
      navHandle.update({ activeTab: props.activeTab, dueTodayCount: props.dueTodayCount });
      if (navFocused) navHandle.element.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
      const visiblePanelId = inSettings ? 'settings' : props.activeTab;
      for (const tabId of Object.keys(panelMap) as Array<keyof typeof panelMap>) {
        panelMap[tabId].hidden = tabId !== visiblePanelId;
      }
    }

    const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    const visiblePanelId = inSettings ? 'settings' : props.activeTab;

    // 仅在当前处于「题库」页签时按需渲染/更新当前子视图，避免后台空转重建 DOM
    if (visiblePanelId === 'exams') {
      const examsAvailable = Boolean(props.examsAvailable);
      openExams.hidden = !examsAvailable;
      openLastExam.hidden = !props.lastExamAvailable;
      localIndex.hidden = !props.cet6IndexAvailable;
      examsDescription.textContent = '下载 2024 年 6 月至 2026 年 6 月的 15 套六级真题，并在目标文件夹生成索引。';

      const subView: ExamSubViewId = props.examSubView ?? 'bank';
      const hasRichExams = Boolean(
        props.examBank || props.examWorkspace || props.listening || props.mistakes
      );
      const wideOpenNonListening = hasRichExams && Boolean(props.listening?.isWideOpen) && subView !== 'listening';
      legacyExamsCard.hidden = hasRichExams;
      wideCompanionCard.hidden = !wideOpenNonListening;
      examSubNav.hidden = !hasRichExams || wideOpenNonListening;

      if (wideOpenNonListening) {
        if (examBankHandle) examBankHandle.element.hidden = true;
        if (examWorkspaceHandle) examWorkspaceHandle.element.hidden = true;
        if (listeningHandle) listeningHandle.element.hidden = true;
        if (mistakesHandle) mistakesHandle.element.hidden = true;
      } else if (hasRichExams) {
        const mistakeTotal = props.mistakes?.items.length ?? props.examBank?.mistakeCount ?? 0;
        const subNavSig = `${subView}::${mistakeTotal}`;
        if (subNavSig !== lastExamSubNavSig) {
          lastExamSubNavSig = subNavSig;
          examSubNav.replaceChildren();
          const items: Array<{ id: ExamSubViewId; label: string }> = [
            { id: 'bank', label: '题库选卷' },
            { id: 'index', label: '真题索引' },
            { id: 'paper', label: '试卷做题' },
            { id: 'listening', label: '听力自查' },
            {
              id: 'mistakes',
              label: mistakeTotal > 0 ? `错题本 (${mistakeTotal})` : '错题本',
            },
          ];
          const track = el('div', 'ciyu-exam-subnav-track');
          const subBtns: HTMLButtonElement[] = [];
          let activeSubIdx = 0;
          items.forEach((it, idx) => {
            const isCurrent = subView === it.id;
            if (isCurrent) activeSubIdx = idx;
            const btn = el(
              'button',
              isCurrent ? 'ciyu-exam-subnav-btn ciyu-exam-subnav-btn--active' : 'ciyu-exam-subnav-btn',
              it.label
            );
            btn.type = 'button';
            btn.setAttribute('aria-current', String(isCurrent));
            subBtns.push(btn);
            track.appendChild(btn);
          });
          attachLiquidLens({
            container: track,
            buttons: subBtns,
            activeIndex: activeSubIdx,
            cacheKey: 'cet6-exam-subnav',
            onSelect: (idx) => {
              const picked = items[idx];
              if (picked) callbacks.onExamSubViewChange?.(picked.id);
            },
          });
          examSubNav.appendChild(track);
        }
      }

      if (!wideOpenNonListening) {
        if (subView === 'bank' && props.examBank) {
          if (!examBankHandle) {
            examBankHandle = createExamBankView(props.examBank, {
              onOpenBatchDownloadModal:
                callbacks.examBank?.onOpenBatchDownloadModal ?? callbacks.onDownloadCet6,
              onOpenCet6Index:
                callbacks.examBank?.onOpenCet6Index ?? callbacks.onOpenCet6Index,
              onOpenImportModal:
                callbacks.examBank?.onOpenImportModal ?? callbacks.onImportExams,
              onOpenLastImported:
                callbacks.examBank?.onOpenLastImported ?? callbacks.onOpenLastExam,
              ...callbacks.examBank,
            });
            examsPanel.appendChild(examBankHandle.element);
          } else {
            examBankHandle.update(props.examBank);
          }
        }
        if (examBankHandle) examBankHandle.element.hidden = subView !== 'bank';

        if ((subView === 'index' || subView === 'paper') && props.examWorkspace) {
          const wsProps = {
            ...props.examWorkspace,
            mode: subView === 'paper' ? ('paper' as const) : ('index' as const),
          };
          if (!examWorkspaceHandle) {
            examWorkspaceHandle = createExamWorkspaceView(wsProps, callbacks.examWorkspace);
            examsPanel.appendChild(examWorkspaceHandle.element);
          } else {
            examWorkspaceHandle.update(wsProps);
          }
        }
        if (examWorkspaceHandle) examWorkspaceHandle.element.hidden = subView !== 'index' && subView !== 'paper';

        if (subView === 'listening' && props.listening) {
          if (!listeningHandle) {
            listeningHandle = createListeningIntensiveView(
              props.listening,
              callbacks.listening
            );
            examsPanel.appendChild(listeningHandle.element);
          } else {
            listeningHandle.update(props.listening);
          }
        }
        if (listeningHandle) listeningHandle.element.hidden = subView !== 'listening';

        if (subView === 'mistakes' && props.mistakes) {
          if (!mistakesHandle) {
            mistakesHandle = createMistakeBookView(props.mistakes, callbacks.mistakes);
            examsPanel.appendChild(mistakesHandle.element);
          } else {
            mistakesHandle.update(props.mistakes);
          }
        }
        if (mistakesHandle) mistakesHandle.element.hidden = subView !== 'mistakes';
      }
    }

    if (visiblePanelId === 'settings' && lastRenderedDictKey !== props.dictionaryKey) {
      lastRenderedDictKey = props.dictionaryKey;
      dictionaryPanel.replaceChildren();
      callbacks.renderDictionaries?.(dictionaryPanel);
    }
    if (visiblePanelId === 'archive' && lastRenderedNotesKey !== props.notesKey) {
      lastRenderedNotesKey = props.notesKey;
      notesHost.replaceChildren();
      callbacks.renderNotes?.(notesHost);
    }

    if (!previous) return;

    // 仅立即刷新当前可见页签；隐藏页签先标脏，切到该页签时再刷新
    if (visiblePanelId === 'lookup') {
      if (dirtyPanels.delete('lookup') || differs(previous.lookup, props.lookup)) {
        lookupHandle.update(props.lookup);
      }
    } else if (previous.lookup !== props.lookup) {
      dirtyPanels.add('lookup');
    }

    if (visiblePanelId === 'vocabulary') {
      if (dirtyPanels.delete('vocabulary') || differs(previous.vocabulary, props.vocabulary)) {
        vocabHandle.update(props.vocabulary);
      }
    } else if (previous.vocabulary !== props.vocabulary) {
      dirtyPanels.add('vocabulary');
    }

    if (visiblePanelId === 'review') {
      if (dirtyPanels.delete('review') || differs(previous.review, props.review)) {
        reviewHandle.update(props.review);
      }
    } else if (previous.review !== props.review) {
      dirtyPanels.add('review');
    }

    if (visiblePanelId === 'archive') {
      if (dirtyPanels.delete('archive') || differs(previous.archive, props.archive)) {
        archiveHandle.update(props.archive);
      }
    } else if (previous.archive !== props.archive) {
      dirtyPanels.add('archive');
    }

    if (visiblePanelId === 'settings') {
      if (
        dirtyPanels.delete('settings') ||
        previous.activeTab !== props.activeTab ||
        differs(previous.settings, props.settings)
      ) {
        settingsHandle.update({
          ...props.settings,
          dictionarySlot: dictionaryPanel,
          requestedCategory:
            props.activeTab === 'dictionaries'
              ? 'dictionaries'
              : props.settings.requestedCategory,
        });
      }
    } else if (previous.settings !== props.settings) {
      dirtyPanels.add('settings');
    }
  }

  sync();

  return {
    element: root,
    update(nextProps) {
      const previous = props;
      props = { ...nextProps };
      sync(previous);
    },
    destroy() {
      detachResizerShield();
      detachProMotion();
      navHandle.destroy();
      lookupHandle.destroy();
      vocabHandle.destroy();
      reviewHandle.destroy();
      archiveHandle.destroy();
      settingsHandle.destroy();
      examBankHandle?.destroy();
      examWorkspaceHandle?.destroy();
      listeningHandle?.destroy();
      mistakesHandle?.destroy();
      root.remove();
    },
  };
}
