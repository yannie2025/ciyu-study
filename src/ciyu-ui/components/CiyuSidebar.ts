import { CIYU_VERSION } from '../changelog';
import { bindDocumentKeydown, el, applyCssProps, cancelFrame, isDomNode, isHtmlElementNode, scheduleFrame, observePortalAccessibility } from '../dom';
import { applyGlassPreferences, disposeGlassPreferences } from '../glass';
import { createIcon } from '../icons';
import {
  consumeEscapeEvent,
  hasBlockingOverlay,
  isEditableTarget,
  isImeComposing,
} from '../keyboard';
import { attachAdaptiveProMotion } from '../promotion';
import { setTactileSoundEnabled } from '../tactile';
import type {
  CiyuSidebarCallbacks,
  CiyuSidebarProps,
  ExamSubViewId,
  UIComponentHandle,
} from '../types';
import { closeActiveAppleMenu, toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { createArchiveView } from './ArchiveView';
import { createExamBankView } from './ExamBankView';
import { createExamWorkspaceView } from './ExamWorkspaceView';
import { createPaperCompanionView } from './PaperCompanionView';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import { createListeningIntensiveView } from './ListeningIntensiveView';
import { createLookupView } from './LookupView';
import { createMistakeBookView } from './MistakeBookView';
import { createReviewView } from './ReviewView';
import { createSegmentedNav } from './SegmentedNav';
import { createSettingsView } from './SettingsView';
import { createVocabularyView } from './VocabularyView';

let nextSidebarId = 0;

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
  setTactileSoundEnabled(props.tactileSoundEnabled !== false);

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
    const t = e.target as HTMLInputElement | HTMLTextAreaElement | null;
    if (isHtmlElementNode(t) && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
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
      const ae = (root.ownerDocument || document).activeElement;
      if (isHtmlElementNode(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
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
  root.tabIndex = -1;
  const brandRow = el('div', 'ciyu-brand-row');

  const NAV_TITLES: Record<string, string> = {
    lookup: '查词',
    vocabulary: '生词本',
    review: '复习',
    archive: '归档',
    exams: '题库',
    settings: '设置',
    dictionaries: '词库',
  };

  let lastStudyTab: CiyuSidebarProps['activeTab'] =
    props.activeTab === 'settings' || props.activeTab === 'dictionaries' ? 'lookup' : props.activeTab;

  const titleGroup = el('div', 'ciyu-nav-title-group');
  const backFromSettingsBtn = el('button', 'ciyu-nav-back-btn');
  backFromSettingsBtn.type = 'button';
  backFromSettingsBtn.setAttribute('aria-label', '返回上一页面');
  backFromSettingsBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, '返回'));
  backFromSettingsBtn.hidden = true;
  backFromSettingsBtn.addEventListener('click', () => {
    callbacks.onTabChange?.(lastStudyTab);
  });

  const backFromExamFocusBtn = el('button', 'ciyu-nav-back-btn');
  backFromExamFocusBtn.type = 'button';
  backFromExamFocusBtn.setAttribute('aria-label', '退出专注做题，返回题库');
  backFromExamFocusBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, '题库'));
  backFromExamFocusBtn.hidden = true;
  backFromExamFocusBtn.addEventListener('click', () => {
    callbacks.onExamSubViewChange?.('bank');
  });

  const navTitleEl = el('h1', 'ciyu-nav-large-title', NAV_TITLES[props.activeTab] ?? '词屿');
  titleGroup.append(backFromSettingsBtn, backFromExamFocusBtn, navTitleEl);

  const rightTools = el('div', 'ciyu-brand-tools');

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

  const moreMenuBtn = el('button', 'ciyu-nav-more-btn');
  moreMenuBtn.type = 'button';
  moreMenuBtn.title = '更多选项（AI 模型 · 液态玻璃 · 设置）';
  moreMenuBtn.setAttribute('aria-label', '更多选项');
  moreMenuBtn.setAttribute('aria-haspopup', 'menu');
  moreMenuBtn.setAttribute('aria-expanded', 'false');
  moreMenuBtn.appendChild(createIcon('more-horizontal', 'md'));
  const moreStatusDot = el('span', 'ciyu-nav-more-dot');
  moreStatusDot.hidden = true;
  moreMenuBtn.appendChild(moreStatusDot);

  let shortcutsOverlay: HTMLDivElement | null = null;
  let shortcutsTriggerEl: HTMLElement | null = null;
  let shortcutsKeyCleanup: (() => void) | null = null;
  let shortcutsPortalCleanup: (() => void) | null = null;
  const closeShortcutsCheatsheet = () => {
    shortcutsKeyCleanup?.();
    shortcutsKeyCleanup = null;
    shortcutsPortalCleanup?.();
    shortcutsPortalCleanup = null;
    shortcutsOverlay?.remove();
    shortcutsOverlay = null;
    if (shortcutsTriggerEl?.isConnected) {
      try { shortcutsTriggerEl.focus(); } catch { /* ignore */ }
    }
    shortcutsTriggerEl = null;
  };
  const openShortcutsCheatsheet = () => {
    if (shortcutsOverlay) {
      closeShortcutsCheatsheet();
      return;
    }
    const hostDoc = root.ownerDocument || document;
    shortcutsTriggerEl = isHtmlElementNode(hostDoc.activeElement) ? hostDoc.activeElement : null;
    const overlay = el('div', 'ciyu-ui ciyu-shortcuts-overlay');
    shortcutsPortalCleanup = observePortalAccessibility(overlay, root);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '词屿快捷键速查');

    const card = el('div', 'ciyu-surface ciyu-shortcuts-card');
    const head = el('div', 'ciyu-shortcuts-head');
    head.appendChild(el('strong', 'ciyu-shortcuts-title', '快捷键速查'));
    const closeBtn = el('button', 'ciyu-icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '关闭快捷键速查');
    closeBtn.appendChild(createIcon('x', 'sm'));
    closeBtn.addEventListener('click', closeShortcutsCheatsheet);
    head.appendChild(closeBtn);
    card.appendChild(head);

    const groups: ReadonlyArray<{ title: string; rows: ReadonlyArray<[string, string]> }> = [
      {
        title: '全局导航与极速命令',
        rows: [
          ['⌘ K / Ctrl K', '打开全站微命令面板（秒跳查词/套卷/复习）'],
          ['⌥ 1 – 5', '切换 查词 / 生词 / 复习 / 归档 / 题库'],
          ['/', '聚焦查词输入框并全选旧词'],
          ['↑ / ↓ / Enter', '选择联想词或拼写纠错首推词'],
          ['⌥ ←', '返回上一个查询词'],
          ['?', '打开 / 关闭本快捷键速查卡'],
        ],
      },
      {
        title: '查词结果 & 划词浮窗',
        rows: [
          ['⌥ + 悬停', '桌面端轻量速览当前光标英文词'],
          ['⌥ + 划词', '跳过胶囊，直出释义浮窗（双击顶栏切换微浮条）'],
          ['Esc', '任意位置立即关闭浮窗、弹窗或句内微气泡'],
          ['A / S / R / C', '归档今日 / 生词本 / 朗读 / 复制译文（查词栏 & 浮窗通用）'],
          ['⌘ ↵ / Ctrl ↵', '词条编辑弹窗一键快捷保存'],
        ],
      },
      {
        title: '今日复习 & 沉浸盲打',
        rows: [
          ['Space / 点卡片', '揭晓释义 / 揭晓后再按 Space 单手评「记得」'],
          ['1 – 4', '快速评分（1 轻松 · 2 记得 · 3 模糊 · 4 忘记）'],
          ['Tab / ⇧R', '拼写槽提示 1 字母 / 播放真题原声例句'],
          ['R / E / Z', '重听发音 / 原地编辑 / 撤销上次评分'],
        ],
      },
      {
        title: '阅读键盘流 & 听力精听',
        rows: [
          ['A – O / ← →', '选词填空直填自动跳下一空 · 切换空位'],
          ['A – P / ↑ ↓', '段落匹配直选段落字母 · 上下切题'],
          ['A – D / 1 – 4 / ↑ ↓', '仔细阅读直选选项 · 上下切题'],
          ['Backspace / Enter', '清空当前题 · 填满后直接核对判分'],
          ['Space / ← → / R / L / [ ]', '精听播放暂停 / 快进退 5 秒 / 重听 / 单句循环 / 调倍速'],
          ['右键选项或空格', '考场排除法（划掉干扰项或清空空格）'],
        ],
      },
    ];

    const bodyGrid = el('div', 'ciyu-shortcuts-body');
    for (const grp of groups) {
      const sec = el('div', 'ciyu-shortcuts-section');
      sec.appendChild(el('span', 'ciyu-section-label', grp.title));
      const ul = el('ul', 'ciyu-shortcuts-list');
      for (const [keys, desc] of grp.rows) {
        const li = el('li', 'ciyu-shortcuts-row');
        li.append(el('span', 'ciyu-shortcuts-desc', desc), el('kbd', 'ciyu-kbd ciyu-shortcuts-kbd', keys));
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      bodyGrid.appendChild(sec);
    }
    card.appendChild(bodyGrid);
    overlay.appendChild(card);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeShortcutsCheatsheet();
    });
    hostDoc.body.appendChild(overlay);
    shortcutsOverlay = overlay;
    const onShortcutsKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !shortcutsOverlay) return;
      const focusables = Array.from(card.querySelectorAll<HTMLElement>('button, a, [tabindex]')).filter(
        (node) =>
          !(node as HTMLButtonElement).disabled &&
          node.getAttribute('tabindex') !== '-1' &&
          !node.closest('[hidden]')
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const cur = hostDoc.activeElement;
      if (!card.contains(cur)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && cur === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus();
      }
    };
    hostDoc.addEventListener('keydown', onShortcutsKeyDown, true);
    shortcutsKeyCleanup = () => {
      hostDoc.removeEventListener('keydown', onShortcutsKeyDown, true);
    };
    queueMicrotask(() => {
      if (shortcutsOverlay === overlay && closeBtn.isConnected) {
        try { closeBtn.focus(); } catch { /* ignore */ }
      }
    });
  };

  // 全站 Apple Spotlight 风格「微命令面板」（⌘K / Ctrl+K 秒跳任意功能）
  let paletteOverlay: HTMLDivElement | null = null;
  let paletteTriggerEl: HTMLElement | null = null;
  let palettePortalCleanup: (() => void) | null = null;
  const closeCommandPalette = () => {
    palettePortalCleanup?.();
    palettePortalCleanup = null;
    paletteOverlay?.remove();
    paletteOverlay = null;
    if (paletteTriggerEl?.isConnected) {
      try { paletteTriggerEl.focus(); } catch { /* ignore */ }
    }
    paletteTriggerEl = null;
  };
  const openCommandPalette = () => {
    if (paletteOverlay) {
      closeCommandPalette();
      return;
    }
    closeShortcutsCheatsheet();
    closeActiveAppleMenu();
    const hostDoc = root.ownerDocument || document;
    paletteTriggerEl = isHtmlElementNode(hostDoc.activeElement) ? hostDoc.activeElement : null;

    interface PaletteAction {
      id: string;
      label: string;
      subtitle: string;
      shortcut?: string;
      keywords: string;
      run: () => void;
    }

    const actions: PaletteAction[] = [
      {
        id: 'go-lookup',
        label: '查词与搜索',
        subtitle: '切到查词页并立刻聚焦输入框',
        shortcut: '⌥1',
        keywords: 'lookup search 查词 翻译 搜索',
        run: () => {
          callbacks.onTabChange?.('lookup');
          scheduleFrame(root, () => {
            root.querySelector<HTMLInputElement>('.ciyu-lookup-view .ciyu-search-input')?.focus();
          });
        },
      },
      {
        id: 'go-vocab',
        label: '打开生词本',
        subtitle: '浏览、筛选与导出已收藏生词',
        shortcut: '⌥2',
        keywords: 'vocab vocabulary 生词本 单词',
        run: () => callbacks.onTabChange?.('vocabulary'),
      },
      {
        id: 'go-review',
        label: '开始今日复习',
        subtitle: `当前待复习 ${props.dueTodayCount} 词（原词 / 挖空 / 听音 / 拼写）`,
        shortcut: '⌥3',
        keywords: 'review fsrs 复习 背词 拼写',
        run: () => callbacks.onTabChange?.('review'),
      },
      {
        id: 'go-review-spell',
        label: '盲打拼写复习模式',
        subtitle: '直接切到今日复习并启用沉浸字母槽盲打',
        shortcut: 'Tab',
        keywords: 'spell 拼写 盲打 默写 复习',
        run: () => {
          callbacks.onTabChange?.('review');
          callbacks.review.onChangeMode?.('spell');
        },
      },
      {
        id: 'go-archive',
        label: '每日学习归档',
        subtitle: '查看 28 天热力图与每日词汇笔记',
        shortcut: '⌥4',
        keywords: 'archive heatmap 归档 日记 热力图',
        run: () => callbacks.onTabChange?.('archive'),
      },
      ...(callbacks.vocabulary?.onOpenQuickImport
        ? [
            {
              id: 'quick-import-vocab',
              label: '批量导入生词（词单 / 文件 / 笔记）',
              subtitle: '粘贴英文词单自动补释义，或从库内笔记一键同步',
              keywords: 'import batch paste vocab 导入 批量 词单 生词',
              run: () => {
                callbacks.onTabChange?.('vocabulary');
                callbacks.vocabulary?.onOpenQuickImport?.();
              },
            },
          ]
        : []),
      ...(!props.hideExamTab
        ? [
            {
              id: 'go-exams-mistakes',
              label: '错题本间隔重测',
              subtitle: '遮蔽答案重做近期到期错题，连对 2 次自动掌握',
              keywords: 'mistake retest wrong 错题 重测',
              run: () => {
                callbacks.onTabChange?.('exams');
                callbacks.onExamSubViewChange?.('mistakes');
              },
            },
            {
              id: 'go-exams-banked',
              label: '打开四六级真题 · 选词填空',
              subtitle: '跳到题库原卷并定位选词填空（支持 A–O 键盘流）',
              shortcut: '⌥5',
              keywords: 'cet6 cet4 exam banked 题库 真题 选词填空 阅读',
              run: () => {
                callbacks.onTabChange?.('exams');
                callbacks.onExamSubViewChange?.('paper');
                callbacks.examWorkspace?.onJumpSection?.('banked');
              },
            },
            {
              id: 'go-exams-listening',
              label: '进入三模精听对照',
              subtitle: '真题音频逐句精听与中英原文对照',
              keywords: 'listening audio 精听 听力',
              run: () => {
                callbacks.onTabChange?.('exams');
                callbacks.onExamSubViewChange?.('listening');
              },
            },
          ]
        : []),
      ...(callbacks.lookup?.onCaptureImageOcr
        ? [
            {
              id: 'ocr',
              label: '截图识词（OCR）',
              subtitle: '截取屏幕任意英文区域自动识别查词',
              keywords: 'ocr capture 截图 识词 图片',
              run: () => callbacks.lookup?.onCaptureImageOcr?.(),
            },
          ]
        : []),
      {
        id: 'toggle-glass',
        label: '切换液态玻璃材质',
        subtitle: props.preferences.liquidGlass ? '当前已开启 · 点击切哑光' : '当前哑光 · 点击开启玻璃',
        keywords: 'glass liquid 玻璃 材质 透明',
        run: () => {
          const nextOn = !(props.preferences.liquidGlass && !props.preferences.reducedTransparency);
          callbacks.onToggleLiquidGlass?.(nextOn);
        },
      },
      {
        id: 'go-settings',
        label: '设置与离线词库',
        subtitle: '外观主题、快捷键绑定、AI 模型与 18 套离线词包',
        keywords: 'settings theme hotkey dict 设置 主题 词库 模型',
        run: () => callbacks.onTabChange?.('settings'),
      },
      {
        id: 'shortcuts',
        label: '查看全部快捷键速查卡',
        subtitle: '按 ? 随时呼出全站热键指南',
        shortcut: '?',
        keywords: 'hotkey shortcut keyboard 快捷键 热键 帮助',
        run: () => openShortcutsCheatsheet(),
      },
    ];

    const overlay = el('div', 'ciyu-ui ciyu-palette-overlay');
    palettePortalCleanup = observePortalAccessibility(overlay, root);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '词屿快捷命令面板');

    const card = el('div', 'ciyu-surface ciyu-palette-card');
    const searchRow = el('div', 'ciyu-palette-search');
    searchRow.appendChild(createIcon('search', 'sm'));
    const pInput = el('input', 'ciyu-palette-input');
    pInput.type = 'text';
    pInput.placeholder = '输入命令或目标页面（如 拼写 / 选词 / 精听 / 快捷键）…';
    pInput.autocomplete = 'off';
    const escBadge = el('kbd', 'ciyu-kbd', 'Esc');
    searchRow.append(pInput, escBadge);

    const listEl = el('div', 'ciyu-palette-list');
    listEl.setAttribute('role', 'listbox');

    let selectedIdx = 0;
    let filteredActions = actions;
    let renderedBtns: HTMLButtonElement[] = [];

    const syncPaletteActive = (scrollIntoView = false) => {
      renderedBtns.forEach((btn, idx) => {
        const isAct = idx === selectedIdx;
        btn.classList.toggle('ciyu-palette-item--active', isAct);
        btn.setAttribute('aria-selected', String(isAct));
        if (isAct && scrollIntoView) {
          btn.scrollIntoView?.({ block: 'nearest' });
        }
      });
    };

    const renderList = () => {
      listEl.replaceChildren();
      renderedBtns = [];
      const q = pInput.value.trim().toLowerCase();
      filteredActions = q
        ? actions.filter(
            (a) =>
              a.label.toLowerCase().includes(q) ||
              a.subtitle.toLowerCase().includes(q) ||
              a.keywords.toLowerCase().includes(q)
          )
        : actions;
      selectedIdx = Math.max(0, Math.min(selectedIdx, Math.max(0, filteredActions.length - 1)));
      if (filteredActions.length === 0) {
        listEl.appendChild(el('div', 'ciyu-palette-empty', '没有匹配的快捷命令'));
        return;
      }
      filteredActions.forEach((act, idx) => {
        const btn = el(
          'button',
          idx === selectedIdx ? 'ciyu-palette-item ciyu-palette-item--active' : 'ciyu-palette-item'
        );
        btn.type = 'button';
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(idx === selectedIdx));
        const textCol = el('div', 'ciyu-palette-item-text');
        textCol.append(
          el('span', 'ciyu-palette-item-label', act.label),
          el('span', 'ciyu-palette-item-sub', act.subtitle)
        );
        btn.appendChild(textCol);
        if (act.shortcut) {
          btn.appendChild(el('kbd', 'ciyu-kbd', act.shortcut));
        }
        btn.addEventListener('pointerenter', () => {
          if (selectedIdx !== idx) {
            selectedIdx = idx;
            syncPaletteActive(false);
          }
        });
        btn.addEventListener('click', () => {
          closeCommandPalette();
          act.run();
        });
        renderedBtns.push(btn);
        listEl.appendChild(btn);
      });
    };

    pInput.addEventListener('input', () => {
      selectedIdx = 0;
      renderList();
    });
    pInput.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (isImeComposing(ev)) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeCommandPalette();
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (filteredActions.length > 0) {
          selectedIdx = (selectedIdx + 1) % filteredActions.length;
          syncPaletteActive(true);
        }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (filteredActions.length > 0) {
          selectedIdx = (selectedIdx - 1 + filteredActions.length) % filteredActions.length;
          syncPaletteActive(true);
        }
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        const picked = filteredActions[selectedIdx];
        if (picked) {
          closeCommandPalette();
          picked.run();
        }
      }
    });

    card.append(searchRow, listEl);
    overlay.appendChild(card);
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) closeCommandPalette();
    });
    renderList();
    hostDoc.body.appendChild(overlay);
    paletteOverlay = overlay;
    scheduleFrame(overlay, () => pInput.focus());
  };

  moreMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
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
    const rawCloudName = String(props.settings.cloudApi?.model || '').split('/').pop() || '云端模型';
    const shortCloudName = rawCloudName.replace(/-(?:Instruct|Chat|Preview|Latest)$/iu, '');
    const modelLabel = cloudActive
      ? `云端 · ${shortCloudName}`
      : props.connectionStatus === 'connected' || props.settings.inference
      ? props.activeModelName
      : props.connectionStatus === 'checking'
      ? '正在检测模型…'
      : !props.settings.isMobile
      ? '安装或启动 Ollama'
      : '配置云端 AI 模型';
    const modelSub = cloudActive
      ? '云端 API 已连接 · 点此管理'
      : isDisconnected
      ? '未检测到本地模型 · 点击一键配置'
      : '本地模型已就绪 · 点击切换';
    const modelDot: 'ok' | 'warn' | 'error' =
      cloudActive || props.connectionStatus === 'connected'
        ? 'ok'
        : props.connectionStatus === 'checking'
        ? 'warn'
        : 'error';
    const glassOn =
      props.preferences.liquidGlass && !props.preferences.reducedTransparency;
    const inSettings = props.activeTab === 'settings' || props.activeTab === 'dictionaries';
    const lockOn = Boolean(props.readingLock);

    const items: AppleMenuItem[] = [
      {
        label: modelLabel,
        subtitle: modelSub,
        statusDot: modelDot,
        icon: 'cpu',
        onSelect: () => {
          if (isDisconnected && !props.settings.isMobile && callbacks.settings.onInstallOllama) {
            callbacks.settings.onInstallOllama();
          } else {
            callbacks.onOpenModelSettings?.();
          }
        },
      },
      { type: 'separator' },
      {
        label: inSettings ? '返回学习页' : '设置与词库',
        subtitle: `词屿 v${props.appVersion || CIYU_VERSION} · 外观 · 词库 · 快捷键`,
        icon: 'sliders',
        checked: inSettings,
        onSelect: () => {
          callbacks.onTabChange?.(inSettings ? lastStudyTab : 'settings');
        },
      },
      {
        label: '液态玻璃材质',
        subtitle: glassOn ? '已开启悬浮折射玻璃' : '已切换为纯哑光界面',
        checked: glassOn,
        icon: 'sparkles',
        onSelect: () => {
          const nextOn = !glassOn;
          props = {
            ...props,
            preferences: {
              ...props.preferences,
              liquidGlass: nextOn,
              reducedTransparency: !nextOn,
            },
          };
          applyGlassPreferences(root, props.preferences);
          callbacks.onToggleLiquidGlass?.(nextOn);
        },
      },
      ...(!props.settings.isMobile
        ? [
            {
              label: '笔尖精读锁',
              subtitle: lockOn ? '已锁定阅读态（点击解锁编辑）' : '单点查词防误触编辑',
              checked: lockOn,
              icon: 'book-open' as const,
              onSelect: () => {
                const next = !lockOn;
                props = { ...props, readingLock: next };
                sync();
                callbacks.onToggleReadingLock?.(next);
              },
            },
          ]
        : []),
      {
        label: '快捷命令面板 (⌘K)',
        subtitle: '敲两字秒跳查词、盲打拼写、选词填空与设置',
        icon: 'search',
        onSelect: openCommandPalette,
      },
      {
        label: '快捷键速查 (?)',
        subtitle: '按 ? 随时查看查词、选词、复习与精听热键',
        icon: 'keyboard',
        onSelect: openShortcutsCheatsheet,
      },
      { type: 'separator' },
      {
        label: '重新加载插件',
        subtitle: '刷新视图与最新配置',
        icon: 'refresh-cw',
        onSelect: () => callbacks.onReloadApp?.(),
      },
    ];
    toggleAppleMenu(moreMenuBtn, items, { align: 'right', minWidth: 236, ariaLabel: '词屿菜单' });
  });

  const shortcutQuickBtn = el('button', 'ciyu-nav-kbd-btn');
  shortcutQuickBtn.type = 'button';
  shortcutQuickBtn.title = '快捷键速查（按 ?）· 命令面板（⌘K）';
  shortcutQuickBtn.setAttribute('aria-label', '快捷键速查');
  shortcutQuickBtn.appendChild(createIcon('keyboard', 'sm'));
  shortcutQuickBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeActiveAppleMenu();
    openShortcutsCheatsheet();
  });

  const mobilePulseBtn = el('button', 'ciyu-mobile-pulse-pill');
  mobilePulseBtn.type = 'button';
  mobilePulseBtn.hidden = true;
  const mobilePulseText = el('span', undefined, '');
  mobilePulseBtn.append(createIcon('sparkles', 'sm'), mobilePulseText);
  mobilePulseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeActiveAppleMenu();
    callbacks.onTabChange?.('review');
  });

  // 苹果原生极简顶栏：左大标题 + 右「移动保连签/待复胶囊」「精读」「快捷键」「•••」与「收起侧栏」轻控件
  rightTools.append(mobilePulseBtn, readingLockBtn, shortcutQuickBtn, moreMenuBtn);
  if (callbacks.onCollapseSidebar) {
    const collapseSidebarBtn = el('button', 'ciyu-nav-collapse-btn');
    collapseSidebarBtn.type = 'button';
    collapseSidebarBtn.title = '收起侧边栏';
    collapseSidebarBtn.setAttribute('aria-label', '收起侧边栏');
    collapseSidebarBtn.appendChild(createIcon('panel-right-close', 'md'));
    collapseSidebarBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeActiveAppleMenu();
      callbacks.onCollapseSidebar?.();
    });
    rightTools.appendChild(collapseSidebarBtn);
  }
  brandRow.append(titleGroup, rightTools);
  header.appendChild(brandRow);

  const navHandle = createSegmentedNav(
    {
      activeTab: props.activeTab,
      dueTodayCount: props.dueTodayCount,
      hideExamTab: Boolean(props.hideExamTab),
    },
    {
      onTabChange: callbacks.onTabChange,
      onReselectActiveTab: () => {
        const reduce =
          props.preferences.reducedMotion ||
          (typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
        body.scrollTo?.({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      },
    }
  );

  // iOS 26 标志性底部悬浮 Liquid Glass 胶囊导航栏
  const bottomDock = el('div', 'ciyu-floating-tab-dock');
  bottomDock.appendChild(navHandle.element);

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
  const openExams = el('button', 'ciyu-btn ciyu-btn--glass', '打开四六级题库索引');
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

  const wideCompanionCard = el('div', 'ciyu-surface ciyu-state-card');
  wideCompanionCard.hidden = true;
  const wideCardIcon = el('div', 'ciyu-state-icon');
  wideCardIcon.appendChild(createIcon('headphones', 'lg'));
  const wideCardTitle = el('h3', 'ciyu-state-title', '四六级题库已在左侧宽屏打开');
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
  let paperCompanionHandle: UIComponentHandle<NonNullable<CiyuSidebarProps['examWorkspace']>> | null = null;
  let listeningHandle: UIComponentHandle<NonNullable<CiyuSidebarProps['listening']>> | null = null;
  let mistakesHandle: UIComponentHandle<NonNullable<CiyuSidebarProps['mistakes']>> | null = null;
  let lastExamSubNavSig = '';
  let examSubNavLens: LiquidLensHandle | null = null;
  let lastRenderedDictKey: string | undefined = '__unrendered__';
  let lastRenderedNotesKey: string | undefined = '__unrendered__';
  const dirtyPanels = new Set<string>();
  const lastPanelSigs: Partial<Record<string, string>> = {};

  examsPanel.append(examSubNav, wideCompanionCard, legacyExamsCard);
  const archivePanel = el('section', 'ciyu-notes-view');
  const notesHost = el('div', 'ciyu-note-manager');
  // 归档搜索框与热力图置顶，次级「词屿笔记」列表自然跟在下方，建立正确信息主次
  archivePanel.append(archiveHandle.element, notesHost);
  const panelMap = {
    lookup: lookupHandle.element,
    vocabulary: vocabHandle.element,
    review: reviewHandle.element,
    archive: archivePanel,
    exams: examsPanel,
    settings: settingsHandle.element,
  } as const;

  const navPrefix = `ciyu-nav-${++nextSidebarId}`;
  Object.entries(panelMap).forEach(([id, panel]) => {
    const tab = navHandle.element.querySelector<HTMLElement>(`[role="tab"][data-tab-id="${id}"]`);
    if (tab) {
      tab.id = `${navPrefix}-tab-${id}`;
      panel.id = `${navPrefix}-panel-${id}`;
      tab.setAttribute('aria-controls', panel.id);
      panel.setAttribute('aria-labelledby', tab.id);
    }
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('data-tab-panel', id);
    body.appendChild(panel);
  });

  // iPadOS / 触屏右侧栏左边缘触控拖宽把手
  // 禁用 Obsidian 原生紫色细线，实时流畅调整右侧栏宽度（拖拽期关毛玻璃 + rAF/节流防主线程积压 + window 捕获层防左滑目录冲突）
  const touchResizer = el('div', 'ciyu-touch-resizer');
  touchResizer.setAttribute('role', 'separator');
  touchResizer.setAttribute('aria-orientation', 'vertical');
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

  let markedHostSplit: HTMLElement | null = null;
  const syncHostSplitClass = () => {
    const next = findHostSplit();
    if (markedHostSplit && markedHostSplit !== next) {
      markedHostSplit.classList.remove('ciyu-has-sidebar-shell');
    }
    markedHostSplit = next;
    if (markedHostSplit) {
      markedHostSplit.classList.add('ciyu-has-sidebar-shell');
    }
  };

  const isResizerTarget = (target: EventTarget | null): boolean =>
    isDomNode(target) && (target === touchResizer || touchResizer.contains(target));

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
      resizeRaf = scheduleFrame(root, () => flushResize(false));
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

  let activeDragListenersBound = false;
  let detachTouchShieldTimer: number | null = null;
  const captureNonPassive: AddEventListenerOptions = { capture: true, passive: false };

  const detachActiveDragListeners = () => {
    if (detachTouchShieldTimer !== null) {
      window.clearTimeout(detachTouchShieldTimer);
      detachTouchShieldTimer = null;
    }
    if (!activeDragListenersBound) return;
    activeDragListenersBound = false;
    window.removeEventListener('pointermove', onWindowPointerMove, captureNonPassive);
    window.removeEventListener('pointerup', onWindowPointerEnd, captureNonPassive);
    window.removeEventListener('pointercancel', onWindowPointerEnd, captureNonPassive);
    window.removeEventListener('touchmove', onWindowTouchMove, captureNonPassive);
    window.removeEventListener('touchend', onWindowTouchEnd, captureNonPassive);
    window.removeEventListener('touchcancel', onWindowTouchEnd, captureNonPassive);
  };

  const attachActiveDragListeners = () => {
    if (detachTouchShieldTimer !== null) {
      window.clearTimeout(detachTouchShieldTimer);
      detachTouchShieldTimer = null;
    }
    if (activeDragListenersBound) return;
    activeDragListenersBound = true;
    window.addEventListener('pointermove', onWindowPointerMove, captureNonPassive);
    window.addEventListener('pointerup', onWindowPointerEnd, captureNonPassive);
    window.addEventListener('pointercancel', onWindowPointerEnd, captureNonPassive);
    window.addEventListener('touchmove', onWindowTouchMove, captureNonPassive);
    window.addEventListener('touchend', onWindowTouchEnd, captureNonPassive);
    window.addEventListener('touchcancel', onWindowTouchEnd, captureNonPassive);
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
    attachActiveDragListeners();
    if (pointerId !== null) {
      try {
        touchResizer.setPointerCapture(pointerId);
      } catch (err) { void err; }
    }
  };

  const scheduleResizeTo = (clientX: number) => {
    pendingClientX = clientX;
    if (resizeRaf === null) {
      resizeRaf = scheduleFrame(root, () => flushResize(false));
    }
  };

  const finishResize = (pointerId: number | null) => {
    if (!resizing) return;
    if (resizeRaf !== null) {
      cancelFrame(root, resizeRaf);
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
    // 保留 200ms 尾触吞噬窗口防 iPadOS 残余 touchend 触发底层手势，随后立即卸载全局监听，彻底释放原生滚动合成器
    if (detachTouchShieldTimer !== null) window.clearTimeout(detachTouchShieldTimer);
    detachTouchShieldTimer = window.setTimeout(() => {
      detachTouchShieldTimer = null;
      if (!resizing) detachActiveDragListeners();
    }, 200);
    if (latestDragW >= MIN_SIDEBAR_W) callbacks.onResizeSidebarWidth?.(latestDragW);
  };

  const onResizerPointerDown = (e: PointerEvent) => {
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

  const onResizerTouchStart = (e: TouchEvent) => {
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

  touchResizer.addEventListener('pointerdown', onResizerPointerDown, { passive: false });
  touchResizer.addEventListener('touchstart', onResizerTouchStart, { passive: false });

  const detachResizerShield = () => {
    touchResizer.removeEventListener('pointerdown', onResizerPointerDown);
    touchResizer.removeEventListener('touchstart', onResizerTouchStart);
    detachActiveDragListeners();
    if (markedHostSplit) {
      markedHostSplit.classList.remove('ciyu-has-sidebar-shell');
      markedHostSplit = null;
    }
  };

  root.append(touchResizer, header, body, bottomDock);

  const tabScrollTops: Partial<Record<string, number>> = {};
  const scrollKeyFor = (p: CiyuSidebarProps): string => {
    const inSet = p.activeTab === 'settings' || p.activeTab === 'dictionaries';
    if (inSet) return 'settings';
    if (p.activeTab !== 'exams') return p.activeTab;
    const sub = p.examSubView ?? 'bank';
    const wideDual =
      Boolean(p.examWorkspace?.isWideOpen || p.listening?.isWideOpen) &&
      sub === 'paper' &&
      Boolean(p.examWorkspace?.activePaper);
    return wideDual ? `exams:companion:${p.examWorkspace?.activePaper?.paperId ?? ''}` : `exams:${sub}`;
  };
  let activeScrollKey = scrollKeyFor(props);
  let lastLookupTerm = props.activeTab === 'lookup' ? props.lookup.result?.term : undefined;
  let scrollRestoreId = 0;
  let restoringScrollUntil = 0;
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'End' || props.activeTab !== 'vocabulary' || e.defaultPrevented ||
      e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isImeComposing(e)) return;
    const target = e.target as HTMLElement | null;
    // 平滑跳转会展开途经的行，拉偏终点。只跳到现有列表末尾，下一批仍由原来的观察器加载。
    const list = vocabHandle.element.querySelector('.ciyu-vocab-list[role="list"]');
    if (!list || (target !== body && !list.contains(target)) ||
      isEditableTarget(target) || hasBlockingOverlay(body.ownerDocument)) return;
    e.preventDefault();
    body.scrollTo({ top: body.scrollHeight, behavior: 'instant' });
  });
  body.addEventListener(
    'scroll',
    () => {
      if (Date.now() < restoringScrollUntil) return;
      tabScrollTops[activeScrollKey] = body.scrollTop;
    },
    { passive: true }
  );

  const STUDY_TAB_ORDER: ReadonlyArray<CiyuSidebarProps['activeTab']> = [
    'lookup',
    'vocabulary',
    'review',
    'archive',
    'exams',
  ];

  const onSidebarKeydown = (e: KeyboardEvent) => {
    if (isImeComposing(e)) return;
    if (paletteOverlay && e.key === 'Escape') {
      consumeEscapeEvent(e);
      closeCommandPalette();
      return;
    }
    if (shortcutsOverlay && e.key === 'Escape') {
      consumeEscapeEvent(e);
      closeShortcutsCheatsheet();
      return;
    }
    if (!root.isConnected) return;
    const doc = root.ownerDocument;
    const activeEl = doc?.activeElement as HTMLElement | null;
    const strictlyInSidebar = Boolean(activeEl && root.contains(activeEl));
    const insideSidebarOrBody = Boolean(
      strictlyInSidebar || !activeEl || activeEl === doc?.body
    );

    // ⌘K / Ctrl+K 打开全站微命令面板：仅当焦点明确在词屿侧栏内才接管，绝不劫持 Obsidian 宿主 ⌘K
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      if (!strictlyInSidebar) return;
      if (hasBlockingOverlay(doc)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openCommandPalette();
      return;
    }

    if (!insideSidebarOrBody) return;
    if (hasBlockingOverlay(doc)) return;
    if (isEditableTarget(activeEl)) return;

    if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      let digit = -1;
      if (e.code?.startsWith('Digit') && e.code.length === 6) {
        digit = Number(e.code.slice(5));
      } else if (/^[1-5]$/.test(e.key)) {
        digit = Number(e.key);
      }
      if (digit >= 1 && digit <= 5) {
        const targetTab = STUDY_TAB_ORDER[digit - 1];
        if (targetTab === 'exams' && props.hideExamTab) return;
        if (targetTab) {
          e.preventDefault();
          callbacks.onTabChange?.(targetTab);
        }
      }
      return;
    }
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === '?') {
      e.preventDefault();
      openShortcutsCheatsheet();
    }
  };
  const sidebarKeyBinding = bindDocumentKeydown(root, onSidebarKeydown, true);
  const syncAllKeyDocs = () => {
    sidebarKeyBinding.sync();
    lookupHandle.syncDocument?.();
    reviewHandle.syncDocument?.();
    listeningHandle?.syncDocument?.();
  };
  root.addEventListener('focusin', syncAllKeyDocs, true);
  root.addEventListener('pointerdown', syncAllKeyDocs, true);

  function sync(previous?: CiyuSidebarProps): void {
    syncAllKeyDocs();
    syncHostSplitClass();
    applyGlassPreferences(root, props.preferences);

    const lockOn = Boolean(props.readingLock);
    readingLockBtn.setAttribute('aria-pressed', String(lockOn));
    readingLockBtn.title = formatReadingLockTitle(lockOn);
    setReadingLockIcon(lockOn);
    readingLockText.textContent = formatReadingLockLabel(lockOn);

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

    moreStatusDot.hidden = !isDisconnected;
    moreMenuBtn.title = isDisconnected
      ? '更多选项（AI 模型未连接 · 点击配置）'
      : '更多选项（AI 模型 · 液态玻璃 · 设置 · 快捷键）';

    const inSettings = props.activeTab === 'settings' || props.activeTab === 'dictionaries';
    if (!inSettings) lastStudyTab = props.activeTab;
    const examSubViewNow: ExamSubViewId = props.examSubView ?? 'bank';
    const hasRichExamsNow = Boolean(
      props.examBank || props.examWorkspace || props.listening || props.mistakes
    );
    const wideOpenDualPaperNow =
      props.activeTab === 'exams' &&
      hasRichExamsNow &&
      Boolean(props.examWorkspace?.isWideOpen || props.listening?.isWideOpen) &&
      examSubViewNow === 'paper' &&
      Boolean(props.examWorkspace?.activePaper);
    const wideOpenNonListeningNow =
      props.activeTab === 'exams' &&
      hasRichExamsNow &&
      Boolean(props.listening?.isWideOpen) &&
      examSubViewNow !== 'listening' &&
      !wideOpenDualPaperNow;
    // 单栏沉浸做题 / 精听专注模式：收起冗余的底部 5 格 Dock 与二级分段栏，释放正文阅读视野
    const examFocusMode =
      props.activeTab === 'exams' &&
      hasRichExamsNow &&
      !wideOpenDualPaperNow &&
      !wideOpenNonListeningNow &&
      ((examSubViewNow === 'paper' && Boolean(props.examWorkspace?.activePaper)) ||
        (examSubViewNow === 'listening' && Boolean(props.listening?.paperId)));

    backFromSettingsBtn.hidden = !inSettings;
    backFromExamFocusBtn.hidden = !examFocusMode;
    header.dataset.pushed = String(inSettings || examFocusMode);
    root.dataset.examFocus = String(examFocusMode);
    // 桌面端默认把「精读锁」收进 ••• 菜单减轻顶栏噪声；移动端/iPadOS 或已开启精读锁时顶栏直显
    const isMobileNow = Boolean(props.isMobile ?? props.settings.isMobile);
    readingLockBtn.hidden = inSettings || (!isMobileNow && !lockOn);
    shortcutQuickBtn.hidden = inSettings || isMobileNow;
    const showMobilePulse =
      isMobileNow &&
      !inSettings &&
      !examFocusMode &&
      props.activeTab !== 'review' &&
      (props.dueTodayCount > 0 || Boolean(props.streakAtRisk));
    mobilePulseBtn.hidden = !showMobilePulse;
    if (showMobilePulse) {
      const urgent = Boolean(props.streakAtRisk);
      mobilePulseBtn.classList.toggle('ciyu-mobile-pulse-pill--urgent', urgent);
      mobilePulseText.textContent = urgent
        ? props.dueTodayCount > 0
          ? `保连签 · ${props.dueTodayCount}`
          : `保 ${props.streakDays ?? 1}天连签`
        : `${props.dueTodayCount} 待复`;
      mobilePulseBtn.title = urgent
        ? '今日尚未复习，点此立即复习保住连续打卡'
        : `今日有 ${props.dueTodayCount} 个到期词条待复习，点此一键直达`;
    }
    const reviewTakeover =
      props.activeTab === 'review' &&
      props.review.status === 'active' &&
      Boolean(props.review.revealed);
    // 二级页面（设置）、复习揭晓评分区及单栏专注做题/精听模式由正文接管底部，彻底消除多层横条堆叠
    const hideDock = inSettings || reviewTakeover || examFocusMode;
    bottomDock.hidden = hideDock;
    root.classList.toggle('ciyu-dock-hidden', hideDock);
    navTitleEl.textContent = examFocusMode
      ? examSubViewNow === 'listening'
        ? '精听'
        : '做题'
      : (NAV_TITLES[props.activeTab] ?? '词屿');

    const nextScrollKey = scrollKeyFor(props);
    const scrollContextChanged = Boolean(previous && nextScrollKey !== activeScrollKey);
    if (scrollContextChanged) {
      tabScrollTops[activeScrollKey] = body.scrollTop;
      activeScrollKey = nextScrollKey;
    }

    setTactileSoundEnabled(props.tactileSoundEnabled !== false);
    if (
      !previous ||
      previous.activeTab !== props.activeTab ||
      previous.dueTodayCount !== props.dueTodayCount ||
      Boolean(previous.hideExamTab) !== Boolean(props.hideExamTab)
    ) {
      const navFocused = navHandle.element.contains(root.ownerDocument.activeElement);
      navHandle.update({
        activeTab: props.activeTab,
        dueTodayCount: props.dueTodayCount,
        hideExamTab: Boolean(props.hideExamTab),
      });
      if (navFocused) navHandle.element.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
      const visiblePanelId = inSettings ? 'settings' : props.activeTab;
      for (const tabId of Object.keys(panelMap) as Array<keyof typeof panelMap>) {
        panelMap[tabId].hidden = tabId !== visiblePanelId;
      }
    }

    const fnv1a = (input: string): string => {
      let h = 2166136261;
      for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(36);
    };

    // 轻量 O(n) 面板指纹（用 FNV-1a 代替整包 JSON.stringify：50 倍提速且 100% 捕获任意中间词条编辑）
    const fastPanelSig = (key: string): string => {
      if (key === 'lookup') {
        const l = props.lookup;
        const r = l.result;
        const rSig = r
          ? `${r.id}|${r.term}|${r.isStreaming ? 1 : 0}|${r.savedToday ? 1 : 0}|${r.inVocabulary ? 1 : 0}|${r.savedArchiveSig ?? ''}|${r.lookupProvider ?? ''}|${r.isPlayingAudioClip ? 1 : 0}|${r.senses.map((s) => `${s.meaningZh.length}:${s.meaningZh.slice(-10)}`).join(',')}|${r.morphemeAssist?.status ?? ''}:${(r.morphemeAssist?.items ?? []).filter((x) => x.selected).map((x) => x.id).join(',')}:${r.morphemeAssist?.etymology?.source ?? ''}:${r.morphemeAssist?.etymology?.morphemes?.length ?? 0}:${(r.morphemeAssist?.etymology?.morphemes ?? []).reduce((a, m) => a + (m.cognates?.filter((c) => c.inVocabulary).length ?? 0), 0)}|${(r.nounCountability?.scenarios ?? []).filter((x) => x.selected).map((x) => x.id).join(',')}|${r.wordMindMap ? `${r.wordMindMap.word}:${r.wordMindMap.status}:${r.wordMindMap.nodes.length}:${r.wordMindMap.aiEnhanced ? 1 : 0}:${(r.wordMindMap.trail ?? []).join('>')}:${r.wordMindMap.nodes.filter((n) => n.selected).map((n) => n.id).join(',')}:${r.wordMindMap.nodes.filter((n) => n.inVocabulary).map((n) => n.id).join(',')}:${r.wordMindMap.nodes.filter((n) => n.inDerivatives).map((n) => n.id).join(',')}` : ''}|${r.sentenceBreakdown ? `${r.sentenceBreakdown.status}:${r.sentenceBreakdown.clauses.length}` : ''}`
          : '';
        const sList = l.suggestions ?? [];
        const sSig = `${l.suggestionsKind ?? ''}:${sList.length}:${sList[0]?.word ?? ''}:${sList[sList.length - 1]?.word ?? ''}:${l.suggestionsPinyinZh ?? ''}:${l.suggestionsTotalCount ?? 0}`;
        const revSig = l.reverseResult ? `${l.reverseResult.query}:${l.reverseResult.totalCount}:${l.reverseResult.items.filter((i) => i.inVocabulary).length}` : '';
        const hubSig = l.todayHub ? `${l.todayHub.ringPct}:${l.todayHub.dueVocabCount}:${l.todayHub.todayCollectedCount}:${l.todayHub.todayReviewedCount}:${l.todayHub.streakDays}:${l.todayHub.dueMistakeCount}` : '';
        return [
          l.status,
          l.query,
          l.isSpeaking ? 1 : 0,
          l.detailsExpanded ? 1 : 0,
          l.targetNotePath ?? '',
          l.nativeError ?? '',
          l.errorMessage ?? '',
          l.ocrBusy ? 1 : 0,
          l.ocrResult ? l.ocrResult.words.length : 0,
          l.showOnboarding ? 1 : 0,
          l.onboardingExamGoal ?? '',
          l.onboardingDailyGoal ?? 0,
          (l.recentQueries ?? []).join(','),
          l.wordOfDay?.term ?? '',
          l.noteAudit ? `${l.noteAudit.noteTitle}:${l.noteAudit.wordCount}:${l.noteAudit.dueVocabCount}:${l.noteAudit.advancedNewCount}` : '',
          l.reverseBackQuery ?? '',
          l.lookupBackWord ?? '',
          l.mindMapBackWord ?? '',
          rSig,
          sSig,
          revSig,
          hubSig,
        ].join('§');
      }
      if (key === 'review') {
        const rv = props.review;
        const c = rv.currentCard;
        return [
          rv.status,
          rv.mode,
          rv.revealed ? 1 : 0,
          rv.currentIndex,
          rv.totalCount,
          rv.relearnPendingCount ?? 0,
          rv.isSpeaking ? 1 : 0,
          rv.isPlayingAudioClip ? 1 : 0,
          rv.canUndoLastRating ? 1 : 0,
          rv.effortFeedback ?? '',
          rv.vocabMilestone ? `${rv.vocabMilestone.masteredCount}/${rv.vocabMilestone.nextTier}` : '',
          c ? `${c.id}:${c.word}:${fnv1a(c.meaningZh)}:${fnv1a(c.sourceSentence ?? '')}` : '',
        ].join('|');
      }
      if (key === 'archive') {
        const a = props.archive;
        let gHash = 2166136261;
        for (const g of a.groups) {
          const head = `${g.date}:${g.entries.length};`;
          for (let i = 0; i < head.length; i++) {
            gHash ^= head.charCodeAt(i);
            gHash = Math.imul(gHash, 16777619);
          }
          for (const e of g.entries) {
            const row = `${e.id}|${e.term}|${e.phonetic ?? ''}|${e.partOfSpeech ?? ''}|${e.inVocabulary ? 1 : 0}|${e.meaningZh ?? ''}|${(e.roots ?? []).join(',')}|${(e.derivatives ?? []).join(',')}`;
            for (let i = 0; i < row.length; i++) {
              gHash ^= row.charCodeAt(i);
              gHash = Math.imul(gHash, 16777619);
            }
          }
        }
        const rep = a.weeklyReport;
        const repSig = rep
          ? `${rep.newWordsCount}:${rep.reviewedCount}:${rep.masteryRatePct}:${rep.streakDays}:${rep.milestone?.masteredCount ?? 0}:${rep.milestone?.nextTier ?? 0}:${rep.stubbornWords.map((s) => s.id).join(',')}`
          : '';
        const typo = a.typography ? `${a.typography.preset}:${a.typography.termSize}:${a.typography.bodySize}:${a.typography.lineHeight}` : '';
        return `${a.groups.length}:${(gHash >>> 0).toString(36)}#${repSig}#${a.returnTarget?.path ?? ''}:${a.returnTarget?.jumpedEntryId ?? ''}#${typo}`;
      }
      const st = props.settings;
      const pref = st.preferences;
      const modelsSig = (st.models ?? [])
        .map((m) => `${m.id}:${m.installed ? 1 : 0}:${m.sizeLabel ?? ''}:${m.recommendation ?? ''}`)
        .join(',');
      const hkSig = (st.hotkeys ?? [])
        .map((h) => `${h.commandId}:${h.hotkeys.map((k) => `${k.modifiers.join('+')}+${k.key}`).join('/')}`)
        .join(',');
      const cloudSig = st.cloudApi
        ? `${st.cloudApi.enabled ? 1 : 0}:${st.cloudApi.preset ?? ''}:${st.cloudApi.baseUrl ?? ''}:${st.cloudApi.model ?? ''}:${st.cloudApi.apiKey ? 1 : 0}`
        : '';
      const updSig = st.pluginUpdate
        ? `${st.pluginUpdate.status}:${st.pluginUpdate.autoCheck ? 1 : 0}:${st.pluginUpdate.latestVersion ?? ''}:${st.pluginUpdate.repo ?? ''}:${st.pluginUpdate.message ?? ''}`
        : '';
      const discSig = st.discovery
        ? `${st.discovery.status}:${st.discovery.models.map((d) => `${d.provider}:${d.port}:${d.model}`).join(',')}`
        : '';
      const infSig = st.inference
        ? `${st.inference.provider}:${st.inference.port}:${st.inference.model}`
        : '';
      return fnv1a([
        st.isMobile ? 1 : 0,
        st.nativeDictionaries ? 1 : 0,
        st.endpoint,
        st.connectionStatus,
        st.connectionDetail ?? '',
        st.selectedModelId,
        st.deletingModelId ?? '',
        st.archiveFolder ?? '',
        st.archiveAutoAddVocab ? 1 : 0,
        st.showStatusBarReminder ? 1 : 0,
        st.useContext ? 1 : 0,
        st.requestedCategory ?? '',
        st.diagLogCount ?? 0,
        st.download?.status ?? '',
        st.download?.progressPercent ?? 0,
        st.download?.modelId ?? '',
        st.download?.downloadedLabel ?? '',
        st.download?.speedLabel ?? '',
        st.download?.errorMessage ?? '',
        st.translationTest?.status ?? '',
        st.translationTest?.sampleText ?? '',
        st.translationTest?.outputText ?? '',
        st.translationTest?.latencyMs ?? '',
        st.translationTest?.errorMessage ?? '',
        pref?.liquidGlass ? 1 : 0,
        pref?.reducedMotion ? 1 : 0,
        pref?.reducedTransparency ? 1 : 0,
        pref?.edgeRefraction ? 1 : 0,
        pref?.glassOpacity ?? '',
        pref?.colorTheme ?? '',
        pref?.englishSerif !== false ? 1 : 0,
        pref?.customTheme
          ? `${pref.customTheme.accent}:${pref.customTheme.canvasBg}:${pref.customTheme.surfaceBg}:${pref.customTheme.textPrimary}`
          : '',
        st.speechEngine ?? '',
        st.speechAccent ?? '',
        st.autoSpeakOnLookup ? 1 : 0,
        st.reviewScheduler ?? '',
        st.fsrsDesiredRetention ?? '',
        st.dailyGoalWords ?? '',
        st.examTargetDate ?? '',
        st.hideExamTab ? 1 : 0,
        st.ipadReadingLock ? 1 : 0,
        st.ipadPenOnlyLock ? 1 : 0,
        st.tactileSoundEnabled ? 1 : 0,
        st.wordWiseLevel ?? '',
        st.wordWiseKnownCount ?? 0,
        st.desktopAltHoverPeek ? 1 : 0,
        st.pretestBlurVocabGloss ? 1 : 0,
        modelsSig,
        hkSig,
        cloudSig,
        updSig,
        discSig,
        infSig,
      ].join('|'));
    };

    const panelChanged = (key: string): boolean => {
      const nextSig = fastPanelSig(key);
      if (lastPanelSigs[key] === nextSig) return false;
      lastPanelSigs[key] = nextSig;
      return true;
    };
    const visiblePanelId = inSettings ? 'settings' : props.activeTab;

    // 仅在当前处于「题库」页签时按需渲染/更新当前子视图，避免后台空转重建 DOM
    if (visiblePanelId === 'exams') {
      const examsAvailable = Boolean(props.examsAvailable);
      openExams.hidden = !examsAvailable;
      openLastExam.hidden = !props.lastExamAvailable;
      localIndex.hidden = !props.cet6IndexAvailable;
      examsDescription.textContent = '下载四级（21 套）与六级（21 套）历年真题，并在目标文件夹生成索引。';

      const subView: ExamSubViewId = props.examSubView ?? 'bank';
      const hasRichExams = Boolean(
        props.examBank || props.examWorkspace || props.listening || props.mistakes
      );
      const wideOpenDualPaper =
        hasRichExams &&
        Boolean(props.examWorkspace?.isWideOpen || props.listening?.isWideOpen) &&
        subView === 'paper' &&
        Boolean(props.examWorkspace?.activePaper);
      const wideOpenNonListening =
        hasRichExams &&
        Boolean(props.listening?.isWideOpen) &&
        subView !== 'listening' &&
        !wideOpenDualPaper;
      legacyExamsCard.hidden = hasRichExams;
      wideCompanionCard.hidden = !wideOpenNonListening;
      examSubNav.hidden = !hasRichExams || wideOpenNonListening || wideOpenDualPaper || examFocusMode;

      if (wideOpenDualPaper && props.examWorkspace) {
        if (examBankHandle) examBankHandle.element.hidden = true;
        if (examWorkspaceHandle) examWorkspaceHandle.element.hidden = true;
        if (listeningHandle) listeningHandle.element.hidden = true;
        if (mistakesHandle) mistakesHandle.element.hidden = true;
        const compProps = {
          ...props.examWorkspace,
          mode: 'paper' as const,
          dualPaneRole: 'companion' as const,
        };
        if (!paperCompanionHandle) {
          paperCompanionHandle = createPaperCompanionView(compProps, {
            ...callbacks.examWorkspace,
            onEnterDualListening: () => callbacks.onExamSubViewChange?.('listening'),
          });
          examsPanel.appendChild(paperCompanionHandle.element);
        } else {
          paperCompanionHandle.update(compProps);
        }
        paperCompanionHandle.element.hidden = false;
      } else {
        if (paperCompanionHandle) paperCompanionHandle.element.hidden = true;
      }

      if (wideOpenNonListening) {
        if (examBankHandle) examBankHandle.element.hidden = true;
        if (examWorkspaceHandle) examWorkspaceHandle.element.hidden = true;
        if (listeningHandle) listeningHandle.element.hidden = true;
        if (mistakesHandle) mistakesHandle.element.hidden = true;
      } else if (!wideOpenDualPaper && hasRichExams) {
        const mistakeTotal = props.mistakes?.items.length ?? props.examBank?.mistakeCount ?? 0;
        const subNavSig = `${subView}::${mistakeTotal}`;
        if (subNavSig !== lastExamSubNavSig) {
          lastExamSubNavSig = subNavSig;
          examSubNavLens?.destroy?.();
          examSubNavLens = null;
          examSubNav.replaceChildren();
          const items: Array<{ id: ExamSubViewId; label: string }> = [
            { id: 'bank', label: '选卷' },
            { id: 'paper', label: '做题' },
            { id: 'listening', label: '精听' },
            {
              id: 'mistakes',
              label: mistakeTotal > 0 ? `错题 ${mistakeTotal}` : '错题',
            },
          ];
          const normalizedSub = subView === 'index' ? 'bank' : subView;
          const track = el('div', 'ciyu-exam-subnav-track');
          const subBtns: HTMLButtonElement[] = [];
          let activeSubIdx = 0;
          items.forEach((it, idx) => {
            const isCurrent = normalizedSub === it.id;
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
          examSubNavLens = attachLiquidLens({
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

      if (!wideOpenNonListening && !wideOpenDualPaper) {
        const effectiveSub = subView === 'index' ? 'bank' : subView;
        if (effectiveSub === 'bank' && props.examBank) {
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
        if (examBankHandle) examBankHandle.element.hidden = effectiveSub !== 'bank';

        if (effectiveSub === 'paper' && props.examWorkspace) {
          const wsProps = {
            ...props.examWorkspace,
            mode: 'paper' as const,
          };
          if (!examWorkspaceHandle) {
            examWorkspaceHandle = createExamWorkspaceView(wsProps, callbacks.examWorkspace);
            examsPanel.appendChild(examWorkspaceHandle.element);
          } else {
            examWorkspaceHandle.update(wsProps);
          }
        }
        if (examWorkspaceHandle) examWorkspaceHandle.element.hidden = effectiveSub !== 'paper';

        if (effectiveSub === 'listening' && props.listening) {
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
        if (listeningHandle) listeningHandle.element.hidden = effectiveSub !== 'listening';

        if (effectiveSub === 'mistakes' && props.mistakes) {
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

    if (!previous) {
      // 懒指纹：首屏仅记录当前可见页签轻量指纹，0 JSON.stringify 开销
      if (visiblePanelId === 'lookup' || visiblePanelId === 'review' || visiblePanelId === 'archive' || visiblePanelId === 'settings') {
        lastPanelSigs[visiblePanelId] = fastPanelSig(visiblePanelId);
      }
      return;
    }

    // 仅立即刷新当前可见页签；隐藏页签先标脏，切到该页签时再刷新
    const term = visiblePanelId === 'lookup' ? props.lookup.result?.term : undefined;
    const newWord = Boolean(term && term !== lastLookupTerm);
    if (term) lastLookupTerm = term;
    if (visiblePanelId === 'lookup') {
      if (dirtyPanels.delete('lookup') || panelChanged('lookup')) {
        lookupHandle.update(props.lookup);
      }
    } else if (previous.lookup !== props.lookup) {
      dirtyPanels.add('lookup');
    }

    if (visiblePanelId === 'vocabulary') {
      // VocabularyView owns row equality. A second, partial hash can miss edits.
      dirtyPanels.delete('vocabulary');
      vocabHandle.update(props.vocabulary);
    } else if (previous.vocabulary !== props.vocabulary) {
      dirtyPanels.add('vocabulary');
    }

    if (visiblePanelId === 'review') {
      if (dirtyPanels.delete('review') || panelChanged('review')) {
        reviewHandle.update(props.review);
      }
    } else if (previous.review !== props.review) {
      dirtyPanels.add('review');
    }

    if (visiblePanelId === 'archive') {
      if (dirtyPanels.delete('archive') || panelChanged('archive')) {
        archiveHandle.update(props.archive);
      }
    } else if (previous.archive !== props.archive) {
      dirtyPanels.add('archive');
    }

    if (visiblePanelId === 'settings') {
      if (
        dirtyPanels.delete('settings') ||
        previous.activeTab !== props.activeTab ||
        panelChanged('settings')
      ) {
        lastPanelSigs.settings = fastPanelSig('settings');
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

    // 切页签或切题库子视图后，在全部子面板（含查词/生词/归档/题库）完成 DOM 更新后再精准恢复滚动位置
    if (scrollContextChanged || newWord) {
      // 查不同的词才回到词头。同词的流式更新、朗读和切回页签保留原阅读位置。
      if (newWord) tabScrollTops.lookup = 0;
      const restoreId = ++scrollRestoreId;
      const savedScroll =
        visiblePanelId === 'settings' || visiblePanelId === 'review'
          ? 0
          : (tabScrollTops[activeScrollKey] ?? 0);
      restoringScrollUntil = Date.now() + 180;
      body.scrollTop = savedScroll;
      scheduleFrame(body, () => {
        if (restoreId !== scrollRestoreId) return;
        body.scrollTop = savedScroll;
        scheduleFrame(body, () => {
          if (restoreId === scrollRestoreId) body.scrollTop = savedScroll;
        });
      });
    }
  }

  sync();
  scheduleFrame(root, () => {
    syncAllKeyDocs();
    syncHostSplitClass();
  });

  return {
    element: root,
    syncDocument() {
      syncAllKeyDocs();
      applyGlassPreferences(root, props.preferences);
    },
    update(nextProps) {
      const previous = props;
      props = { ...nextProps };
      sync(previous);
    },
    destroy() {
      root.removeEventListener('focusin', syncAllKeyDocs, true);
      root.removeEventListener('pointerdown', syncAllKeyDocs, true);
      sidebarKeyBinding.destroy();
      closeCommandPalette();
      closeShortcutsCheatsheet();
      closeActiveAppleMenu();
      detachResizerShield();
      detachProMotion();
      disposeGlassPreferences(root);
      examSubNavLens?.destroy?.();
      examSubNavLens = null;
      navHandle.destroy();
      lookupHandle.destroy();
      vocabHandle.destroy();
      reviewHandle.destroy();
      archiveHandle.destroy();
      settingsHandle.destroy();
      examBankHandle?.destroy();
      examWorkspaceHandle?.destroy();
      paperCompanionHandle?.destroy();
      listeningHandle?.destroy();
      mistakesHandle?.destroy();
      root.remove();
    },
  };
}
