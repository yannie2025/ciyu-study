import { applyCssProps, el } from '../dom';
import { createIcon } from '../icons';
import { subscribeProMotion } from '../promotion';
import { showCiyuToast } from '../toast';
import type {
  SettingsViewCallbacks,
  SettingsViewProps,
  UIComponentHandle,
} from '../types';
import { buildAboutPane, type AboutPaneState } from './settings/settings-about';
import { buildAppearancePane, buildSpeechPane } from './settings/settings-appearance-speech';
import { buildModelPane, buildVaultPane } from './settings/settings-model-vault';
import {
  createAppleGroup,
  createAppleSideNav,
  createToggleRow,
  type AppleSettingsCategory,
  type SettingsCategoryDef,
} from './settings/settings-primitives';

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
  let activeCategory: AppleSettingsCategory = initialProps.requestedCategory ?? 'appearance';
  let narrowFilter: AppleSettingsCategory | 'all' = initialProps.requestedCategory ?? 'all';
  let advancedAppearanceExpanded = false;
  let advancedPanesOpen = false;
  const aboutState: AboutPaneState = {
    changelogExpanded: false,
    fullChangelogEntries: null,
    loadingFullChangelog: false,
  };
  let recordingCommandId: string | null = null;
  let hotkeyCaptureCleanup: (() => void) | null = null;
  let settingsSearchQuery = '';
  const disposableTimers = new Set<number>();
  const renderCleanups: Array<() => void> = [];

  function registerRenderCleanup(fn: () => void): void {
    renderCleanups.push(fn);
  }

  function flushRenderCleanups(): void {
    while (renderCleanups.length > 0) {
      const fn = renderCleanups.pop();
      try {
        fn?.();
      } catch {
        // ignore cleanup error
      }
    }
  }

  function scheduleTimer(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      disposableTimers.delete(id);
      fn();
    }, ms);
    disposableTimers.add(id);
    return id;
  }

  function clearTrackedTimer(id: number | null): void {
    if (id === null) return;
    window.clearTimeout(id);
    disposableTimers.delete(id);
  }

  function clearAllTimers(): void {
    for (const id of disposableTimers) window.clearTimeout(id);
    disposableTimers.clear();
  }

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

  // 持久设置页实时检索栏（跨 7 大分类即时过滤，输入不失焦）
  const searchBarHost = el('div', 'ciyu-settings-search-host');
  const searchCapsule = el(
    'div',
    'ciyu-glass ciyu-glass-refract ciyu-search-capsule ciyu-settings-search-capsule'
  );
  searchCapsule.setAttribute('role', 'search');
  const searchIcon = createIcon('search', 'sm');
  searchIcon.classList.add('ciyu-search-icon');
  const searchInput = el('input', 'ciyu-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索设置项（归档、快捷键、玻璃、发音…）';
  searchInput.setAttribute('aria-label', '搜索设置项');
  const searchBadge = el('span', 'ciyu-settings-search-count');
  searchBadge.hidden = true;
  const searchClearBtn = el('button', 'ciyu-icon-btn');
  searchClearBtn.type = 'button';
  searchClearBtn.title = '清空搜索';
  searchClearBtn.setAttribute('aria-label', '清空搜索');
  searchClearBtn.appendChild(createIcon('x', 'sm'));
  searchClearBtn.hidden = true;
  searchCapsule.append(searchIcon, searchInput, searchBadge, searchClearBtn);
  searchBarHost.appendChild(searchCapsule);

  const settingsBodyHost = el('div', 'ciyu-settings-body-host');
  const searchEmptyState = el('div', 'ciyu-surface ciyu-state-card ciyu-settings-search-empty');
  searchEmptyState.hidden = true;
  searchEmptyState.append(
    el('h3', 'ciyu-state-title', '没有找到匹配的设置项'),
    el('p', 'ciyu-state-desc', '试试搜索“归档”“玻璃”“快捷键”“发音”“模型”或“更新”。')
  );
  root.append(searchBarHost, searchEmptyState, settingsBodyHost);

  function applySettingsSearchFilter(): void {
    const q = settingsSearchQuery.trim().toLowerCase();
    searchClearBtn.hidden = q.length === 0;
    const detail = settingsBodyHost.querySelector<HTMLElement>('.ciyu-apple-settings-detail');
    const narrowBar = settingsBodyHost.querySelector<HTMLElement>('.ciyu-apple-narrow-pills');
    const sideNav = settingsBodyHost.querySelector<HTMLElement>('.ciyu-apple-settings-nav');
    if (!detail) return;

    if (!q) {
      delete detail.dataset.searching;
      if (narrowBar) narrowBar.hidden = false;
      if (sideNav) sideNav.hidden = false;
      searchBadge.hidden = true;
      searchEmptyState.hidden = true;
      detail
        .querySelectorAll<HTMLElement>(
          '.ciyu-apple-pane, .ciyu-apple-group, .ciyu-apple-row, .ciyu-apple-disclosure'
        )
        .forEach((node) => {
          node.hidden = false;
          if (node.tagName === 'DETAILS' && node.classList.contains('ciyu-apple-disclosure')) {
            (node as HTMLDetailsElement).open = node.dataset.defaultOpen === 'true';
          }
        });
      return;
    }

    detail.dataset.searching = 'true';
    if (narrowBar) narrowBar.hidden = true;
    if (sideNav) sideNav.hidden = true;

    let matchRows = 0;
    detail.querySelectorAll<HTMLElement>('.ciyu-apple-pane').forEach((pane) => {
      const paneTitle = (pane.querySelector('.ciyu-apple-pane-title')?.textContent || '').toLowerCase();
      const paneMatchAll = paneTitle.includes(q);
      let paneHasHit = false;
      const groups = pane.querySelectorAll<HTMLElement>('.ciyu-apple-group');
      if (groups.length === 0) {
        const hit = paneMatchAll || (pane.textContent || '').toLowerCase().includes(q);
        pane.hidden = !hit;
        if (hit) matchRows += 1;
        return;
      }
      groups.forEach((grp) => {
        const grpHead = (grp.querySelector('.ciyu-apple-group-header')?.textContent || '').toLowerCase();
        const grpMatchAll = paneMatchAll || grpHead.includes(q);
        let grpHasHit = false;
        const rows = grp.querySelectorAll<HTMLElement>('.ciyu-apple-row');
        if (rows.length === 0) {
          const hit = grpMatchAll || (grp.textContent || '').toLowerCase().includes(q);
          grp.hidden = !hit;
          if (hit) {
            grpHasHit = true;
            matchRows += 1;
          }
        } else {
          rows.forEach((row) => {
            const hit = grpMatchAll || (row.textContent || '').toLowerCase().includes(q);
            row.hidden = !hit;
            if (hit) {
              grpHasHit = true;
              matchRows += 1;
            }
          });
          grp.hidden = !grpHasHit;
        }
        if (grpHasHit) paneHasHit = true;
      });
      pane.querySelectorAll<HTMLDetailsElement>('.ciyu-apple-disclosure').forEach((disc) => {
        const innerGroups = Array.from(disc.querySelectorAll<HTMLElement>('.ciyu-apple-group'));
        const summaryText = (
          disc.querySelector('.ciyu-apple-disclosure-summary')?.textContent || ''
        ).toLowerCase();
        const anyInnerVisible = innerGroups.some((g) => !g.hidden);
        if (anyInnerVisible || summaryText.includes(q)) {
          disc.hidden = false;
          disc.open = true;
          if (!anyInnerVisible) {
            innerGroups.forEach((g) => {
              g.hidden = false;
              g.querySelectorAll<HTMLElement>('.ciyu-apple-row').forEach((r) => {
                r.hidden = false;
              });
            });
            matchRows += 1;
          }
          paneHasHit = true;
        } else {
          disc.hidden = true;
        }
      });
      pane.hidden = !paneHasHit;
    });

    searchBadge.textContent = `${matchRows} 项`;
    searchBadge.hidden = false;
    searchEmptyState.hidden = matchRows > 0;
  }

  let searchDebounceTimer: number | null = null;
  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    searchClearBtn.hidden = val.trim().length === 0;
    if (searchDebounceTimer !== null) clearTrackedTimer(searchDebounceTimer);
    searchDebounceTimer = scheduleTimer(() => {
      searchDebounceTimer = null;
      settingsSearchQuery = val;
      applySettingsSearchFilter();
    }, 100);
  });
  searchClearBtn.addEventListener('click', () => {
    if (searchDebounceTimer !== null) {
      clearTrackedTimer(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    settingsSearchQuery = '';
    searchInput.value = '';
    applySettingsSearchFilter();
    searchInput.focus();
  });

  function buildHotkeysPane(): HTMLElement {
    const hotkeysPane = el('div', 'ciyu-apple-pane');
    hotkeysPane.dataset.applePane = 'hotkeys';
    const hkHeadRow = el('div', 'ciyu-session-head');
    hkHeadRow.appendChild(
      el('h3', 'ciyu-apple-pane-title', props.isMobile ? '触控与笔尖快捷' : '快捷键绑定')
    );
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
        [
          'Apple Pencil Pro 悬停高亮 + 速览',
          '笔尖移到英文单词上方 0ms 实时高亮，停顿 0.3 秒浮出离线释义微卡',
          '悬停',
        ],
        [
          '手指 / 笔尖横向划过一句话',
          '像荧光笔一样实时选中整句，松手直接浮出「翻译整句」（竖划仍正常滚屏）',
          '横划',
        ],
        [
          '普通手写笔 / 手指：轻点单词',
          '没有悬停硬件也能点一下 0ms 直出同款离线速览微卡（音标/释义/朗读/收生词）',
          '单点',
        ],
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
        const recPill = el(
          'button',
          'ciyu-mini-btn ciyu-mini-btn--accent ciyu-hotkey-recording',
          '请按下组合键…'
        );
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
      emptyHk.appendChild(
        el('span', 'ciyu-toggle-desc', '在 Obsidian 桌面端打开设置即可直接录制并绑定全局快捷键。')
      );
      hkRows.push(emptyHk);
    }
    if (props.isMobile) {
      const kbdDetails = el('details', 'ciyu-apple-group');
      const kbdSummary = el('summary', 'ciyu-apple-group-title', '外接妙控键盘精简快捷键（可选 · 点击展开）');
      applyCssProps(kbdSummary, { cursor: 'pointer' });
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

    return hotkeysPane;
  }

  function render(): void {
    flushRenderCleanups();
    settingsBodyHost.replaceChildren();

    const categories: SettingsCategoryDef[] = [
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
    allPill.setAttribute('aria-pressed', String(narrowFilter === 'all'));
    allPill.addEventListener('click', () => {
      narrowFilter = 'all';
      render();
    });
    narrowBar.appendChild(allPill);
    for (const cat of categories) {
      const isNarrowActive = narrowFilter === cat.id;
      const pBtn = el(
        'button',
        isNarrowActive ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        cat.shortLabel
      );
      pBtn.type = 'button';
      pBtn.setAttribute('aria-pressed', String(isNarrowActive));
      pBtn.addEventListener('click', () => {
        narrowFilter = cat.id;
        activeCategory = cat.id;
        render();
      });
      narrowBar.appendChild(pBtn);
    }

    // 2. 宽屏左侧导航 + 右侧详情区
    const layout = el('div', 'ciyu-apple-settings-shell');
    const detail = el('div', 'ciyu-apple-settings-detail');
    detail.dataset.activeCat = activeCategory;
    detail.dataset.narrowFilter = narrowFilter;

    const sideNav = createAppleSideNav({
      categories,
      detail,
      getActiveCategory: () => activeCategory,
      onCategoryChange: (catId, syncNarrow) => {
        activeCategory = catId;
        if (syncNarrow) narrowFilter = catId;
      },
      scheduleTimer,
      clearTrackedTimer,
      registerCleanup: registerRenderCleanup,
    });

    const hotkeysPane = buildHotkeysPane();
    const appearanceResult = buildAppearancePane({
      props,
      callbacks,
      root,
      isSearching: () => detail.dataset.searching === 'true',
      advancedAppearanceExpanded,
      onAdvancedAppearanceExpandedChange: (open) => {
        advancedAppearanceExpanded = open;
      },
    });
    proMotionBadgeEl = appearanceResult.proMotionBadgeEl;

    const dictionariesPane = el('div', 'ciyu-apple-pane');
    dictionariesPane.dataset.applePane = 'dictionaries';
    dictionariesPane.appendChild(el('h3', 'ciyu-apple-pane-title', '离线词库'));
    if (props.dictionarySlot) {
      dictionariesPane.appendChild(props.dictionarySlot);
    } else {
      dictionariesPane.appendChild(
        createAppleGroup('词库包', [el('div', 'ciyu-apple-row', '暂无可管理的离线词库包。')])
      );
    }

    const speechPane = buildSpeechPane(props, callbacks, registerRenderCleanup);
    const modelPane = buildModelPane(props, callbacks, scheduleTimer);
    const vaultPane = buildVaultPane(props, callbacks, registerRenderCleanup);
    const aboutPane = buildAboutPane({
      props,
      callbacks,
      state: aboutState,
      onRequestRender: render,
    });

    modelPane.classList.add('ciyu-apple-pane--advanced');
    hotkeysPane.classList.add('ciyu-apple-pane--advanced');
    aboutPane.classList.add('ciyu-apple-pane--advanced');
    detail.dataset.advOpen = String(advancedPanesOpen);

    const advToggleBtn = el(
      'button',
      advancedPanesOpen
        ? 'ciyu-settings-adv-toggle ciyu-settings-adv-toggle--open'
        : 'ciyu-settings-adv-toggle'
    );
    advToggleBtn.type = 'button';
    advToggleBtn.setAttribute('aria-expanded', String(advancedPanesOpen));
    advToggleBtn.append(
      createIcon('sliders', 'sm'),
      el('span', undefined, '高级与模型配置（本地模型 · 快捷键 · 关于）'),
      createIcon('chevron-down', 'sm')
    );
    advToggleBtn.addEventListener('click', () => {
      advancedPanesOpen = !advancedPanesOpen;
      detail.dataset.advOpen = String(advancedPanesOpen);
      advToggleBtn.setAttribute('aria-expanded', String(advancedPanesOpen));
      advToggleBtn.classList.toggle('ciyu-settings-adv-toggle--open', advancedPanesOpen);
    });

    detail.append(
      appearanceResult.pane,
      dictionariesPane,
      speechPane,
      vaultPane,
      advToggleBtn,
      modelPane,
      hotkeysPane,
      aboutPane
    );
    layout.append(sideNav, detail);
    settingsBodyHost.append(narrowBar, layout);
    applySettingsSearchFilter();
  }

  render();

  return {
    element: root,
    update(nextProps) {
      const scrollHost = root.closest<HTMLElement>('.ciyu-sidebar-body');
      const prevScrollTop = scrollHost ? scrollHost.scrollTop : 0;
      const focused = root.ownerDocument.activeElement;
      const inputs = Array.from(root.querySelectorAll('input'));
      const edited = inputs
        .filter((input) => {
          const label = input.getAttribute('aria-label');
          return Boolean(label) && input.value !== input.defaultValue;
        })
        .map((input) => [input.getAttribute('aria-label')!, input.value] as const);
      const focusLabel = root.contains(focused) ? focused?.getAttribute('aria-label') : null;
      const old = props;
      props = nextProps;
      if (nextProps.requestedCategory && nextProps.requestedCategory !== old.requestedCategory) {
        activeCategory = nextProps.requestedCategory;
        narrowFilter = nextProps.requestedCategory;
      }
      render();
      if (scrollHost && prevScrollTop > 0) {
        scrollHost.scrollTop = prevScrollTop;
      }
      for (const input of root.querySelectorAll('input')) {
        const label = input.getAttribute('aria-label');
        if (
          (label !== 'Ollama 服务地址' || old.endpoint === props.endpoint) &&
          (label !== '每日归档目录' || old.archiveFolder === props.archiveFolder) &&
          (label !== '本地模型名称' || old.selectedModelId === props.selectedModelId) &&
          (label !== 'GitHub 仓库地址' || old.pluginUpdate?.repo === props.pluginUpdate?.repo) &&
          label !== '玻璃不透明度' &&
          label !== '目标记忆保留率' &&
          label !== '目标考试日期'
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
      flushRenderCleanups();
      clearAllTimers();
      stopHotkeyRecording();
      unsubProMotion();
      root.remove();
    },
  };
}
