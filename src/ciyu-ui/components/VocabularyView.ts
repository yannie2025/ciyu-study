import { el, studySourceLabel, applyCssProps, formatPhonetic, runAsync, scheduleFrame } from '../dom';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import {
  inferCountabilityBadgeFromLines,
  parseCountabilityLine,
} from './CountabilityPopover';
import { createIcon, type IconName } from '../icons';
import { consumeEscapeEvent, hasBlockingOverlay, isImeComposing } from '../keyboard';
import { attachLiquidLens, syncStudyTabs, type LiquidLensHandle } from './LiquidSegmented';
import {
  applyStudyTypographyVars,
  buildDocExchangePanel,
  buildTypographyPanel,
  resolveUiTypography,
} from './StudyToolsBar';
import type {
  UIComponentHandle,
  VocabularyDraft,
  VocabularyItem,
  VocabularyViewCallbacks,
  VocabularyViewProps,
} from '../types';

/**
 * 视图 3：「生词本」列表
 * 提供搜索、手动添加、编辑、删除确认、批量管理、来源笔记跳转、今日待复习数量及 Anki 导出入口。
 */
export function createVocabularyView(
  initialProps: VocabularyViewProps,
  callbacks: VocabularyViewCallbacks = {}
): UIComponentHandle<VocabularyViewProps> {
  let props = initialProps;
  let activeToolDrawer: null | 'typo' | 'doc' = null;
  let statusFilter: 'all' | 'due' | 'learned' = 'all';
  let sortMode: 'recent' | 'due' | 'alpha' = 'recent';
  let editorMode: null | { type: 'add' } | {
    type: 'edit'; item: VocabularyItem; trigger: HTMLButtonElement | null; fromMenu: boolean;
    scrollTop: number; offset: number; query: string; filter: string; sort: string;
  } = null;
  let compactDensity = true;
  let visibleLimit = 40;
  let loadMoreObserver: IntersectionObserver | null = null;
  let filterLens: LiquidLensHandle | null = null;
  let batchMode = false;
  const selectedIds = new Set<string>();
  let searchDebounceTimer: number | null = null;
  let searchWindow: Window | null = null;
  let confirmingDeleteId: string | null = null;
  let confirmDeleteTimer: number | null = null;
  let confirmWindow: Window | null = null;
  let editorGeneration = 0;

  function clearConfirmDelete(): void {
    confirmingDeleteId = null;
    if (confirmDeleteTimer !== null) {
      confirmWindow?.clearTimeout(confirmDeleteTimer);
      confirmWindow = null;
      confirmDeleteTimer = null;
    }
    listHost.querySelectorAll<HTMLButtonElement>('.ciyu-icon-btn--armed').forEach((btn) => {
      btn.classList.remove('ciyu-icon-btn--armed');
      btn.setAttribute('aria-pressed', 'false');
      const word = btn.dataset.word || '';
      btn.title = '双击垃圾桶删除词条';
      btn.setAttribute('aria-label', word ? `删除 ${word}` : '删除词条');
    });
    listHost.querySelectorAll<HTMLElement>('.ciyu-vocab-confirm-bar').forEach((bar) => {
      bar.hidden = true;
    });
    listHost.querySelectorAll<HTMLElement>('.ciyu-vocab-item.ciyu-actions-pinned').forEach((elItem) => {
      elItem.classList.remove('ciyu-actions-pinned');
    });
  }

  const root = el('section', 'ciyu-vocab-view');

  // 持久胶囊搜索框，避免输入时丢失焦点
  const searchWrap = el('div', 'ciyu-glass ciyu-glass-refract ciyu-search-capsule');
  searchWrap.setAttribute('role', 'search');
  const sIcon = createIcon('search', 'sm');
  sIcon.classList.add('ciyu-search-icon');

  const searchInput = el('input', 'ciyu-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索单词、释义或来源笔记…';
  searchInput.value = initialProps.searchQuery;

  const clearBtn = el('button', 'ciyu-icon-btn');
  clearBtn.type = 'button';
  clearBtn.title = '清除搜索';
  clearBtn.setAttribute('aria-label', '清除搜索');
  clearBtn.appendChild(createIcon('x', 'sm'));
  clearBtn.hidden = initialProps.searchQuery.length === 0;
  function clearSearch(): void {
    if (searchDebounceTimer !== null) {
      searchWindow?.clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
      searchWindow = null;
    }
    searchInput.value = '';
    clearBtn.hidden = true;
    callbacks.onSearchChange?.('');
    searchInput.focus();
  }
  clearBtn.addEventListener('click', clearSearch);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || hasBlockingOverlay(searchInput.ownerDocument)) return;
    if (isImeComposing(e)) {
      // 原生 search 输入框会把选字时的 Esc 当成清空整个查询。
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!searchInput.value) return;
    consumeEscapeEvent(e);
    clearSearch();
  });

  searchInput.addEventListener('input', () => {
    clearBtn.hidden = searchInput.value.length === 0;
    const nextVal = searchInput.value;
    if (searchDebounceTimer !== null) searchWindow?.clearTimeout(searchDebounceTimer);
    searchWindow = searchInput.ownerDocument?.defaultView ?? window;
    searchDebounceTimer = searchWindow.setTimeout(() => {
      searchDebounceTimer = null;
      searchWindow = null;
      callbacks.onSearchChange?.(nextVal);
    }, 120);
  });

  searchWrap.append(sIcon, searchInput, clearBtn);

  const stickySearchHost = el('div', 'ciyu-vocab-sticky-search');
  stickySearchHost.appendChild(searchWrap);

  const summaryHost = el('div');
  const filterHost = el('div', 'ciyu-vocab-filter-bar');
  const editorHost = el('div');
  const listHost = el('div');
  const batchBarHost = el('div', 'ciyu-vocab-batch-host');
  batchBarHost.hidden = true;

  root.append(summaryHost, stickySearchHost, filterHost, editorHost, listHost, batchBarHost);

  let drawerCleanup: (() => void) | null = null;

  function toggleDocDrawer(): void {
    activeToolDrawer = activeToolDrawer === 'doc' ? null : 'doc';
    renderSummary();
    const target = activeToolDrawer ? '.ciyu-study-tool-drawer' : 'button[aria-label="生词本工具菜单"]';
    summaryHost.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }

  function renderSummary(): void {
    const keepDocFocus = summaryHost.querySelector('.ciyu-study-tool-drawer')?.contains(root.ownerDocument.activeElement);
    drawerCleanup?.();
    drawerCleanup = null;
    summaryHost.replaceChildren();
    // 苹果原生极简单行工具栏：左「今日待复习 0 › · 共 N 词」，右「+」「•••」弹出带注释 UIMenu
    const subbar = el('div', 'ciyu-apple-subbar');

    const leftCluster = el('div', 'ciyu-apple-subbar-left');
    const dueBtn = el('button', 'ciyu-apple-text-action');
    dueBtn.type = 'button';
    dueBtn.title = '点击进入「今日复习」，开始背诵到期单词';
    dueBtn.append(
      el('span', undefined, `待复习 ${props.dueTodayCount}`),
      el('span', 'ciyu-apple-chevron', '›')
    );
    dueBtn.addEventListener('click', () => callbacks.onStartReview?.());

    const totalMeta = el('span', 'ciyu-apple-subbar-meta', `共 ${props.items.length} 词`);
    leftCluster.append(dueBtn, el('span', 'ciyu-apple-subbar-dot', '·'), totalMeta);

    const rightCluster = el('div', 'ciyu-apple-subbar-right');

    const plusBtn = el(
      'button',
      editorMode?.type === 'add'
        ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
        : 'ciyu-apple-circle-btn'
    );
    plusBtn.type = 'button';
    plusBtn.title = callbacks.onOpenQuickImport ? '添加或批量导入生词' : '手动添加生词';
    plusBtn.setAttribute('aria-label', '添加生词');
    plusBtn.setAttribute('aria-haspopup', callbacks.onOpenQuickImport ? 'menu' : 'false');
    plusBtn.appendChild(createIcon('plus', 'sm'));
    plusBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!callbacks.onOpenQuickImport) {
        editorMode = editorMode?.type === 'add' ? null : { type: 'add' };
        confirmingDeleteId = null;
        renderSummary();
        renderEditor();
        return;
      }
      const addItems: AppleMenuItem[] = [
        {
          label: '批量导词',
          subtitle: '粘贴词单、TXT/CSV/Anki 或从笔记提取',
          icon: 'download',
          onSelect: () => callbacks.onOpenQuickImport?.(),
        },
        {
          label: '手动添加',
          subtitle: '新建单个生词与释义',
          icon: 'plus',
          checked: editorMode?.type === 'add',
          onSelect: () => {
            editorMode = editorMode?.type === 'add' ? null : { type: 'add' };
            confirmingDeleteId = null;
            renderSummary();
            renderEditor();
          },
        },
      ];
      toggleAppleMenu(plusBtn, addItems, { align: 'right', minWidth: 230, ariaLabel: '添加生词选项' });
    });

    const moreBtn = el(
      'button',
      activeToolDrawer
        ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
        : 'ciyu-apple-circle-btn'
    );
    moreBtn.type = 'button';
    moreBtn.title = '文档互导 · 排版 Aa · 导出 Anki';
    moreBtn.setAttribute('aria-label', '生词本工具菜单');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.appendChild(createIcon('sliders', 'sm'));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const docBusy = !!summaryHost.querySelector('.ciyu-study-tool-drawer[aria-busy="true"]');
      const moreItems: AppleMenuItem[] = [
        {
          label: '文档互导',
          subtitle: '导出或导入 PDF · Word · PPT',
          icon: 'file-text',
          checked: activeToolDrawer === 'doc',
          disabled: docBusy,
          onSelect: toggleDocDrawer,
        },
        {
          label: '排版 Aa',
          subtitle: '切换字体预设、字号与行距',
          icon: 'sliders',
          checked: activeToolDrawer === 'typo',
          disabled: docBusy,
          onSelect: () => {
            activeToolDrawer = activeToolDrawer === 'typo' ? null : 'typo';
            renderSummary();
          },
        },
        { type: 'separator' },
        {
          label: '导出 Anki',
          subtitle: '生成 .tsv 牌组导入 Anki 记忆',
          icon: 'upload',
          onSelect: () => callbacks.onExportAnki?.(),
        },
      ];
      toggleAppleMenu(moreBtn, moreItems, { align: 'right', minWidth: 232, ariaLabel: '生词本工具菜单' });
    });

    rightCluster.append(plusBtn, moreBtn);
    subbar.append(leftCluster, rightCluster);
    summaryHost.appendChild(subbar);

    if (activeToolDrawer === 'typo' && callbacks.onChangeTypography) {
      summaryHost.appendChild(
        buildTypographyPanel(
          resolveUiTypography(props.typography),
          (next) => callbacks.onChangeTypography?.(next),
          (fn) => {
            drawerCleanup = fn;
          }
        )
      );
    } else if (activeToolDrawer === 'doc') {
      summaryHost.appendChild(
        buildDocExchangePanel({
          owner: callbacks.exportOwner ?? callbacks,
          scope: 'vocabulary',
          onClose: toggleDocDrawer,
          onCleanup: fn => { drawerCleanup = fn; },
          scopeLabel: '生词本',
          hasRecords: props.items.length > 0,
          onExport: callbacks.onExportDocument,
          onImport: callbacks.onImportDocument,
        })
      );
      if (keepDocFocus) summaryHost.querySelector<HTMLElement>('.ciyu-study-tool-drawer')?.focus({ preventScroll: true });
    }
  }

  function startEdit(item: VocabularyItem, trigger: HTMLButtonElement, fromMenu: boolean): void {
    const body = root.closest<HTMLElement>('.ciyu-sidebar-body');
    editorMode = {
      type: 'edit', item, trigger, fromMenu, query: props.searchQuery, filter: statusFilter, sort: sortMode,
      scrollTop: body?.scrollTop ?? 0,
      offset: trigger.getBoundingClientRect().top - (body?.getBoundingClientRect().top ?? 0),
    };
    if (confirmingDeleteId !== null) clearConfirmDelete();
    renderEditor();
  }

  function closeEditor(): void {
    const origin = editorMode;
    editorMode = null;
    renderEditor();
    if (origin?.type !== 'edit' || !root.isConnected || root.closest('[hidden]') || batchMode ||
      origin.query !== props.searchQuery || origin.filter !== statusFilter || origin.sort !== sortMode) return;
    const trigger = origin.trigger;
    if (!trigger?.isConnected) {
      searchInput.focus({ preventScroll: true });
      return;
    }
    const body = root.closest<HTMLElement>('.ciyu-sidebar-body');
    if (body) {
      // 先回到附近，再用原按钮的位置校正长列表的估算行高。
      body.scrollTop = origin.scrollTop;
      const align = () => {
        if (editorMode || !trigger.isConnected || root.closest('[hidden]')) return;
        const bounds = body.getBoundingClientRect();
        const button = trigger.getBoundingClientRect();
        if (!(bounds.bottom > bounds.top && button.height > 0)) return;
        const dock = body.parentElement?.querySelector('.ciyu-floating-tab-dock');
        const dockTop = dock?.getBoundingClientRect().top ?? bounds.bottom;
        const bottom = dockTop > bounds.top ? Math.min(dockTop, bounds.bottom) : bounds.bottom;
        const first = Math.max(bounds.top, stickySearchHost.getBoundingClientRect().bottom);
        const last = Math.max(first, bottom - button.height);
        let top = bounds.top + origin.offset;
        // 只有搜索框或底栏挡住按钮时才挪动，空间足够就留出 8 像素。
        if (top < first) top = Math.min(first + 8, last);
        else if (top > last) top = Math.max(first, last - 8);
        const delta = button.top - top;
        if (Math.abs(delta) >= 0.5) body.scrollTop += delta;
      };
      align();
      scheduleFrame(body, align);
    }
    trigger.focus({ preventScroll: true });
  }

  let editorResize: ResizeObserver | undefined;
  function renderEditor(): void {
    editorResize?.disconnect();
    editorResize = undefined;
    const generation = ++editorGeneration;
    editorHost.replaceChildren();
    stickySearchHost.style.position = editorMode?.type === 'edit' ? 'static' : '';
    if (!editorMode) return;

    const isEdit = editorMode.type === 'edit';
    const current = editorMode.type === 'edit' ? editorMode.item : null;

    const form = el('form', 'ciyu-surface ciyu-inline-editor');
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isImeComposing(e)) e.stopPropagation();
    });

    const title = el(
      'strong',
      'ciyu-settings-title',
      isEdit ? `编辑「${current!.word}」` : '手动添加生词'
    );

    const wordField = el('div', 'ciyu-field');
    wordField.appendChild(el('label', undefined, '单词或短语 *'));
    const wordRow = el('div', 'ciyu-endpoint-row');
    const wordInput = el('input', 'ciyu-input');
    wordInput.required = true;
    wordInput.placeholder = '输入英文，点右侧自动补全释义';
    wordInput.value = current?.word ?? '';
    wordRow.appendChild(wordInput);

    if (callbacks.onAutoFillDraft) {
      const autoBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '词库补全');
      autoBtn.type = 'button';
      autoBtn.title = '从内置离线词典自动带出音标、词性与中文释义';
      let ticket = 0;
      const untouched = new Map<HTMLInputElement, string>();
      const edited = new Set<EventTarget>();
      form.addEventListener('input', (event) => {
        if (event.target && event.target !== wordInput) edited.add(event.target);
      });
      wordInput.addEventListener('input', () => {
        ++ticket;
        for (const [input, value] of untouched) {
          if (!edited.has(input) && input.value === value) input.value = input === posInput ? 'n.' : '';
        }
        untouched.clear();
      });
      const triggerAutoFill = async () => {
        const w = wordInput.value.trim();
        const request = ++ticket;
        if (!w || submitBtn.disabled) return;
        const currentRequest = () => request === ticket && generation === editorGeneration &&
          wordInput.value.trim() === w && !submitBtn.disabled;
        try {
          const filled = await callbacks.onAutoFillDraft?.(w);
          if (!filled || !currentRequest()) return;
          const apply = (input: HTMLInputElement, value?: string) => {
            if (!value || edited.has(input)) return;
            if (input.value.trim() && !(input === posInput && input.value === 'n.')) return;
            input.value = value;
            untouched.set(input, value);
          };
          apply(phoneticInput, filled.phonetic);
          apply(posInput, filled.partOfSpeech);
          apply(meaningInput, filled.meaningZh);
          form.querySelector('[data-fill-error]')?.remove();
        } catch {
          if (!currentRequest()) return;
          if (!form.querySelector('[data-fill-error]')) {
            const error = el('p', 'ciyu-toggle-desc', '词库补全失败，请重试或手动填写。');
            error.setAttribute('role', 'alert');
            error.setAttribute('data-fill-error', '');
            form.insertBefore(error, actions);
          }
        }
      };
      autoBtn.addEventListener('click', () => void triggerAutoFill());
      wordInput.addEventListener('blur', (event) => {
        if (!isEdit && event.relatedTarget !== autoBtn && wordInput.value.trim() && !meaningInput.value.trim()) {
          void triggerAutoFill();
        }
      });
      wordRow.appendChild(autoBtn);
    }
    wordField.appendChild(wordRow);

    const metaGrid = el('div', 'ciyu-endpoint-row');
    const posField = el('div', 'ciyu-field');
    applyCssProps(posField, { 'flex': '1' });
    posField.appendChild(el('label', undefined, '词性'));
    const posInput = el('input', 'ciyu-input');
    posInput.placeholder = 'n. / adj.';
    posInput.value = current?.partOfSpeech ?? 'n.';
    posField.appendChild(posInput);

    const phoneticField = el('div', 'ciyu-field');
    applyCssProps(phoneticField, { 'flex': '1.4' });
    phoneticField.appendChild(el('label', undefined, '音标'));
    const phoneticInput = el('input', 'ciyu-input');
    phoneticInput.placeholder = '/ˌserənˈdɪpəti/';
    phoneticInput.value = current?.phonetic ?? '';
    phoneticField.appendChild(phoneticInput);
    metaGrid.append(posField, phoneticField);

    const meaningField = el('div', 'ciyu-field');
    meaningField.appendChild(el('label', undefined, '中文释义 *'));
    const meaningInput = el('input', 'ciyu-input');
    meaningInput.required = true;
    meaningInput.placeholder = '例如：意外发现美好事物的运气；机缘巧合';
    meaningInput.value = current?.meaningZh ?? '';
    meaningField.appendChild(meaningInput);

    const sourceField = el('div', 'ciyu-field');
    sourceField.appendChild(el('label', undefined, '来源笔记路径'));
    const sourceInput = el('input', 'ciyu-input');
    sourceInput.placeholder = '例如：阅读笔记/交互设计随笔.md';
    sourceInput.value = current?.sourceNotePath ?? '';
    sourceField.appendChild(sourceInput);

    const sentenceField = el('div', 'ciyu-field');
    sentenceField.appendChild(el('label', undefined, '来源例句（可选）'));
    const sentenceInput = el('textarea', 'ciyu-textarea');
    sentenceInput.rows = 2;
    sentenceInput.placeholder = '贴入原文语境，复习时可启用原句挖空';
    sentenceInput.value = current?.sourceSentence ?? '';
    sentenceField.appendChild(sentenceInput);

    const actions = el('div', 'ciyu-form-actions');
    const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeEditor);

    const submitBtn = el(
      'button',
      'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
      isEdit ? '保存更改' : '添加到生词本'
    );
    submitBtn.type = 'submit';
    actions.append(cancelBtn, submitBtn);

    // 悬浮底栏会挡住表单底部。出现校验提示后重新测量，优先露出提示和操作按钮。
    function positionEditor(showActions: boolean, active?: Element): void {
      const body = root.closest<HTMLElement>('.ciyu-sidebar-body');
      if (!isEdit || !body || !form.isConnected || root.closest('[hidden]')) return;
      const bounds = body.getBoundingClientRect();
      const dock = body.parentElement?.querySelector('.ciyu-floating-tab-dock');
      const bottom = dock?.getBoundingClientRect().top || bounds.bottom;
      const space = bottom - bounds.top;
      if (form.getBoundingClientRect().height > space - 8) {
        form.style.gap = '5px';
        form.style.paddingBlock = '7px';
        form.querySelectorAll<HTMLElement>('.ciyu-field').forEach(field => { field.style.gap = '2px'; });
      }
      const rect = form.getBoundingClientRect();
      if (showActions) {
        body.scrollTop += Math.max(0, rect.bottom - bottom + 3);
      } else {
        const inset = Math.max(3, Math.min(12, (space - rect.height) / 2));
        let shift = rect.top - bounds.top - inset;
        // 缩小后表单放不下时，先让正在输入的字段露出来。
        if (active) {
          const field = active.getBoundingClientRect();
          shift = Math.max(shift, Math.min(field.top - bounds.top, field.bottom - bottom + 4));
        }
        body.scrollTop += shift;
      }
    }
    const showError = (text: string) => {
      let message = form.querySelector<HTMLElement>('[role="alert"]');
      if (!message) {
        message = el('span', 'ciyu-toggle-desc');
        message.setAttribute('role', 'alert');
        form.insertBefore(message, actions);
      }
      message.textContent = text;
      positionEditor(true);
    };
    if (isEdit && current && callbacks.onEditItemDetails) {
      const fullEdit = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '编辑全部字段');
      fullEdit.type = 'button';
      fullEdit.addEventListener('click', () => {
        if (submitBtn.disabled || generation !== editorGeneration) return;
        const draft = readDraft();
        if (draft.sourceNotePath !== opened.sourceNotePath) {
          showError('来源路径已改，请先保存或还原路径。');
          sourceInput.focus();
          return;
        }
        form.querySelector('[role="alert"]')?.remove();
        fullEdit.focus({ preventScroll: true });
        callbacks.onEditItemDetails?.(current.id, draft, opened, () => {
          if (generation === editorGeneration) closeEditor();
        });
      });
      actions.insertBefore(fullEdit, submitBtn);
    }

    const readInputs = (): VocabularyDraft => ({
      word: wordInput.value.trim(),
      phonetic: phoneticInput.value.trim(),
      partOfSpeech: posInput.value.trim(),
      meaningZh: meaningInput.value.trim(),
      sourceNotePath: sourceInput.value.trim(),
      sourceSentence: sentenceInput.value.trim(),
    });
    // 单行输入框会去掉换行。保留原文作冲突检查，未动过的字段也沿用原文。
    const displayed = readInputs();
    const opened = { ...displayed };
    const keys = Object.keys(displayed) as Array<keyof VocabularyDraft>;
    if (current) {
      for (const key of keys) opened[key] = current[key] ?? '';
    }
    const readDraft = () => {
      const draft = readInputs();
      for (const key of keys) {
        if (draft[key] === displayed[key]) draft[key] = opened[key];
      }
      return draft;
    };
    function setSaving(saving: boolean): void {
      // 保存的是提交那一刻的内容，等待期间不能让后来输入的字随表单消失。
      for (const field of [wordInput, posInput, phoneticInput, meaningInput, sourceInput, sentenceInput]) {
        field.readOnly = saving;
      }
      form.querySelectorAll('button').forEach(button => { button.disabled = saving; });
    }
    form.addEventListener('submit', runAsync(async (e) => {
      e.preventDefault();
      const draft = readDraft();
      if (!draft.word || !draft.meaningZh) return;
      if (submitBtn.disabled) return;
      const doc = form.ownerDocument;
      const fromButton = doc.activeElement === submitBtn;
      form.querySelector('[role="alert"]')?.remove();
      setSaving(true);
      try {
        if (isEdit && current) await callbacks.onEditItem?.(current.id, draft, opened);
        else await callbacks.onAddItem?.(draft);
        if (generation !== editorGeneration) return;
        closeEditor();
      } catch (error) {
        showError(error instanceof Error ? error.message : '保存失败。');
      } finally {
        setSaving(false);
        if (fromButton && form.isConnected && doc.hasFocus() && doc.activeElement === doc.body &&
          !root.closest('[hidden]') && !hasBlockingOverlay(doc)) {
          submitBtn.focus({ preventScroll: true });
        }
      }
    }));

    form.append(
      title,
      wordField,
      metaGrid,
      meaningField,
      sourceField,
      sentenceField,
      actions
    );
    editorHost.appendChild(form);
    scheduleFrame(wordInput, () => {
      if (generation !== editorGeneration || !wordInput.isConnected || root.closest('[hidden]')) return;
      positionEditor(false);
      const body = isEdit && root.closest<HTMLElement>('.ciyu-sidebar-body');
      const Observer = wordInput.ownerDocument.defaultView?.ResizeObserver;
      if (body && Observer) {
        let height = body.clientHeight;
        let placedAt = body.scrollTop;
        // 拉矮侧栏时复用打开表单的紧凑间距。已手动滚动或离开表单时保留当前位置。
        editorResize = new Observer(() => {
          const next = body.clientHeight;
          if (!next) return;
          const shorter = next < height;
          height = next;
          const active = form.ownerDocument.activeElement;
          if (!shorter || generation !== editorGeneration || body.scrollTop !== placedAt ||
            !active || !form.contains(active)) return;
          positionEditor(false, active);
          placedAt = body.scrollTop;
        });
        editorResize.observe(body);
      }
      if (hasBlockingOverlay(wordInput.ownerDocument)) return;
      wordInput.focus({ preventScroll: isEdit && !!root.closest('.ciyu-sidebar-body') });
    });
  }

  let currentFilteredIds: string[] = [];

  function syncPick(btn: HTMLButtonElement, selected: boolean): void {
    btn.classList.toggle('is-checked', selected);
    btn.setAttribute('aria-pressed', String(selected));
    btn.setAttribute('aria-label', (selected ? '取消选择 ' : '选择 ') + btn.dataset.word);
  }

  function renderBatchBar(): void {
    batchBarHost.replaceChildren();
    if (!batchMode || props.items.length === 0) {
      batchBarHost.hidden = true;
      return;
    }
    const validSet = new Set(props.items.map((i) => i.id));
    for (const id of Array.from(selectedIds)) {
      if (!validSet.has(id)) selectedIds.delete(id);
    }
    batchBarHost.hidden = false;

    const bar = el('div', 'ciyu-vocab-batch-bar');
    const left = el('div', 'ciyu-vocab-batch-left');
    const count = selectedIds.size;
    const hidden = count - currentFilteredIds.filter(id => selectedIds.has(id)).length;
    const summary = el('strong', 'ciyu-vocab-batch-count',
      '已选 ' + count + ' 词' + (hidden ? '（隐藏 ' + hidden + '）' : ''));
    summary.setAttribute('aria-live', 'polite');
    left.appendChild(summary);
    // Keep cross-filter selection. Expose hidden scope before acting; any
    // filter/selection change rebuilds this bar and disarms confirmation.
    const reviewScope = (action: string, apply: () => void): boolean => {
      if (!hidden) return false;
      const notice = el('strong', 'ciyu-vocab-batch-count',
        '共 ' + count + ' 词，含筛选外的 ' + hidden + ' 词');
      notice.setAttribute('role', 'alert');
      const cancel = el('button', 'ciyu-mini-btn', '取消');
      const accept = el('button', 'ciyu-mini-btn', '确认' + action);
      cancel.type = accept.type = 'button';
      cancel.addEventListener('click', renderBatchBar);
      accept.addEventListener('click', () => {
        if (batchBarHost.contains(accept)) apply();
      });
      const buttons = el('div', 'ciyu-vocab-batch-actions');
      buttons.append(cancel, accept);
      bar.replaceChildren(notice, buttons);
      cancel.focus();
      return true;
    };

    const allInViewSelected =
      currentFilteredIds.length > 0 && currentFilteredIds.every((id) => selectedIds.has(id));
    const toggleAllBtn = el(
      'button',
      'ciyu-mini-btn',
      allInViewSelected ? '取消全选' : '全选当前'
    );
    toggleAllBtn.type = 'button';
    toggleAllBtn.disabled = currentFilteredIds.length === 0;
    toggleAllBtn.addEventListener('click', () => {
      if (allInViewSelected) {
        currentFilteredIds.forEach((id) => selectedIds.delete(id));
      } else {
        currentFilteredIds.forEach((id) => selectedIds.add(id));
      }
      listHost.querySelectorAll<HTMLButtonElement>('.ciyu-batch-check[data-vocab-id]').forEach((btn) => {
        const on = selectedIds.has(btn.dataset.vocabId || '');
        syncPick(btn, on);
      });
      renderBatchBar();
    });
    left.appendChild(toggleAllBtn);

    const right = el('div', 'ciyu-vocab-batch-actions');
    if (callbacks.onPromoteItemsDue) {
      const dueBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '送入今日复习');
      dueBtn.type = 'button';
      dueBtn.disabled = count === 0;
      const promote = () => {
        const ids = Array.from(selectedIds);
        if (!ids.length) return;
        void callbacks.onPromoteItemsDue?.(ids);
        selectedIds.clear();
        batchMode = false;
        renderFilterBar();
        renderList();
        renderBatchBar();
      };
      dueBtn.addEventListener('click', () => {
        if (!reviewScope('送入复习', promote)) promote();
      });
      right.appendChild(dueBtn);
    }
    if (callbacks.onDeleteItemsBatch || callbacks.onDeleteItem) {
      const delBatchBtn = el(
        'button',
        'ciyu-mini-btn ciyu-mini-btn--danger',
        count > 0 ? `删除 (${count})` : '删除'
      );
      delBatchBtn.type = 'button';
      delBatchBtn.disabled = count === 0;
      const remove = () => {
        const ids = Array.from(selectedIds);
        if (!ids.length) return;
        if (callbacks.onDeleteItemsBatch) {
          void callbacks.onDeleteItemsBatch(ids);
        } else {
          ids.forEach((id) => callbacks.onDeleteItem?.(id));
        }
        selectedIds.clear();
        batchMode = false;
        renderFilterBar();
        renderList();
        renderBatchBar();
      };
      delBatchBtn.addEventListener('click', () => {
        if (!reviewScope('删除', remove)) remove();
      });
      right.appendChild(delBatchBtn);
    }

    bar.append(left, right);
    batchBarHost.appendChild(bar);
  }

  function renderFilterBar(): void {
    filterLens?.destroy?.();
    filterLens = null;
    filterHost.replaceChildren();
    if (props.items.length === 0) {
      filterHost.hidden = true;
      batchMode = false;
      selectedIds.clear();
      renderBatchBar();
      return;
    }
    filterHost.hidden = false;
    const dueCount = props.items.filter((i) => i.dueToday).length;

    const seg = el('div', 'ciyu-apple-segmented ciyu-vocab-seg');
    seg.setAttribute('role', 'tablist');
    const filters: ReadonlyArray<{ id: 'all' | 'due' | 'learned'; label: string }> = [
      { id: 'all', label: `全部 ${props.items.length}` },
      { id: 'due', label: dueCount > 0 ? `待复习 ${dueCount}` : '待复习' },
      { id: 'learned', label: '已排期' },
    ];
    const segBtns: HTMLButtonElement[] = [];
    let activeIdx = 0;
    filters.forEach((f, idx) => {
      const isAct = statusFilter === f.id;
      if (isAct) activeIdx = idx;
      const btn = el(
        'button',
        isAct ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
        f.label
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isAct));
      segBtns.push(btn);
      seg.appendChild(btn);
    });
    syncStudyTabs(seg, listHost, activeIdx, '生词筛选');
    filterLens = attachLiquidLens({
      container: seg,
      buttons: segBtns,
      activeIndex: activeIdx,
      cacheKey: 'ciyu-vocab-status',
      onSelect: (idx) => {
        const picked = filters[idx];
        if (!picked || statusFilter === picked.id) return;
        statusFilter = picked.id;
        syncStudyTabs(seg, listHost, idx, '生词筛选');
        visibleLimit = 40;
        segBtns.forEach((b, i) => {
          const on = i === idx;
          b.classList.toggle('ciyu-apple-seg-btn--active', on);
          b.setAttribute('aria-selected', String(on));
        });
        renderList();
        renderBatchBar();
      },
    });

    const sortLabels: Record<'recent' | 'due' | 'alpha', string> = {
      recent: '最近添加',
      due: '复习优先',
      alpha: 'A–Z',
    };
    const rightTools = el('div', 'ciyu-vocab-filter-right');
    const sortMenuBtn = el('button', 'ciyu-apple-circle-btn ciyu-vocab-sort-trigger');
    sortMenuBtn.type = 'button';
    sortMenuBtn.title = `排序：${sortLabels[sortMode]} · ${compactDensity ? '紧凑' : '舒适'}视图`;
    sortMenuBtn.setAttribute('aria-label', '排序与视图密度');
    sortMenuBtn.setAttribute('aria-haspopup', 'menu');
    sortMenuBtn.appendChild(el('span', 'ciyu-sort-glyph', '⇅'));
    sortMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menuItems: AppleMenuItem[] = [
        {
          label: '最近添加',
          subtitle: '按加入生词本的先后顺序排列',
          checked: sortMode === 'recent',
          onSelect: () => {
            sortMode = 'recent';
            visibleLimit = 40;
            renderFilterBar();
            renderList();
          },
        },
        {
          label: '复习优先',
          subtitle: '今日到期生词置顶，方便集中扫读',
          checked: sortMode === 'due',
          onSelect: () => {
            sortMode = 'due';
            visibleLimit = 40;
            renderFilterBar();
            renderList();
          },
        },
        {
          label: '字母顺序 A–Z',
          subtitle: '按英文词头字母顺序浏览',
          checked: sortMode === 'alpha',
          onSelect: () => {
            sortMode = 'alpha';
            visibleLimit = 40;
            renderFilterBar();
            renderList();
          },
        },
        { type: 'separator' },
        {
          label: '紧凑 3 行扫读',
          subtitle: '一屏展示更多生词',
          checked: compactDensity,
          onSelect: () => {
            compactDensity = true;
            renderFilterBar();
            renderList();
          },
        },
        {
          label: '舒适宽松视图',
          subtitle: '更充裕的行距与例句呼吸感',
          checked: !compactDensity,
          onSelect: () => {
            compactDensity = false;
            renderFilterBar();
            renderList();
          },
        },
      ];
      toggleAppleMenu(sortMenuBtn, menuItems, { align: 'right', minWidth: 224, ariaLabel: '排序与密度设置' });
    });
    rightTools.appendChild(sortMenuBtn);

    if (callbacks.onDeleteItemsBatch || callbacks.onPromoteItemsDue || callbacks.onDeleteItem) {
      const batchBtn = el(
        'button',
        batchMode ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        batchMode ? '完成' : '多选'
      );
      batchBtn.type = 'button';
      batchBtn.title = batchMode ? '退出批量管理模式' : '精准勾选多个生词批量删除或提前复习';
      batchBtn.setAttribute('aria-pressed', String(batchMode));
      batchBtn.addEventListener('click', () => {
        batchMode = !batchMode;
        if (!batchMode) selectedIds.clear();
        clearConfirmDelete();
        renderFilterBar();
        renderList();
        renderBatchBar();
      });
      rightTools.appendChild(batchBtn);
    }

    filterHost.append(seg, rightTools);
  }

  function formatCleanSourceLabel(rawTitle?: string, rawPath?: string): string {
    const raw = (rawTitle || rawPath || '').trim();
    const base = raw.split(/[\\/]/u).pop() || raw;
    return studySourceLabel(base.replace(/\.md$/iu, ''));
  }

  function renderList(): void {
    loadMoreObserver?.disconnect();
    loadMoreObserver = null;
    if (editorMode?.type === 'edit') editorMode.trigger = null;
    listHost.replaceChildren();

    const q = props.searchQuery.trim().toLowerCase();
    let filtered = q
      ? props.items.filter(
          (item) =>
            item.word.toLowerCase().includes(q) ||
            item.meaningZh.toLowerCase().includes(q) ||
            item.searchableDetails?.some(value => value.toLowerCase().includes(q)) ||
            (item.sourceNotePath ?? '').toLowerCase().includes(q)
        )
      : [...props.items];

    if (statusFilter === 'due') {
      filtered = filtered.filter((i) => i.dueToday);
    } else if (statusFilter === 'learned') {
      filtered = filtered.filter((i) => !i.dueToday);
    }

    if (sortMode === 'due') {
      filtered.sort((a, b) => Number(b.dueToday) - Number(a.dueToday) || a.word.localeCompare(b.word));
    } else if (sortMode === 'alpha') {
      filtered.sort((a, b) => a.word.localeCompare(b.word));
    }

    currentFilteredIds = filtered.map((i) => i.id);

    if (filtered.length === 0) {
      const empty = el('div', 'ciyu-surface ciyu-state-card');
      const isTrulyEmpty = props.items.length === 0;
      const isDueCleared = !isTrulyEmpty && !q && statusFilter === 'due';
      const isLearnedEmpty = !isTrulyEmpty && !q && statusFilter === 'learned';

      const icon = el(
        'div',
        isDueCleared ? 'ciyu-state-icon ciyu-state-icon--success' : 'ciyu-state-icon'
      );
      icon.appendChild(createIcon(isDueCleared ? 'check' : 'book-open', 'lg'));

      const title = isTrulyEmpty
        ? '生词本还是空的'
        : q
          ? '没有匹配的生词'
          : isDueCleared
            ? '今日待复习已清零'
            : '暂无已排期词条';

      const desc = isTrulyEmpty
        ? '支持批量粘贴单词单（自动补全释义）、导入 TXT / CSV / Anki 文件，或从库内笔记一键提取。'
        : q
          ? `未找到包含「${props.searchQuery}」的词条，可换个关键词或清空搜索。`
          : isDueCleared
            ? `生词本共 ${props.items.length} 词均在稳定记忆期，可切回全部词表或抢先热身。`
            : '当前词条都在待复习队列中，完成首轮复习后会自动进入间隔排期。';

      empty.append(icon, el('h3', 'ciyu-state-title', title), el('p', 'ciyu-state-desc', desc));

      const emptyActions = el('div', 'ciyu-quick-picks');
      if (isTrulyEmpty && callbacks.onOpenQuickImport) {
        const emptyImportBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        emptyImportBtn.type = 'button';
        emptyImportBtn.append(
          createIcon('download', 'sm'),
          el('span', undefined, '快捷批量导入生词')
        );
        emptyImportBtn.addEventListener('click', () => callbacks.onOpenQuickImport?.());
        emptyActions.appendChild(emptyImportBtn);
      } else if (q) {
        const clearSearchBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '清空搜索');
        clearSearchBtn.type = 'button';
        clearSearchBtn.addEventListener('click', clearSearch);
        emptyActions.appendChild(clearSearchBtn);
      } else if (isDueCleared || isLearnedEmpty) {
        const showAllBtn = el(
          'button',
          'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
          `查看全部 ${props.items.length} 词`
        );
        showAllBtn.type = 'button';
        showAllBtn.addEventListener('click', () => {
          statusFilter = 'all';
          renderFilterBar();
          renderList();
        });
        emptyActions.appendChild(showAllBtn);
        if (isDueCleared && callbacks.onStartWarmupReview) {
          const warmupBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
          warmupBtn.type = 'button';
          warmupBtn.append(createIcon('sparkles', 'sm'), el('span', undefined, '抢先热身 5 词'));
          warmupBtn.addEventListener('click', () => callbacks.onStartWarmupReview?.());
          emptyActions.appendChild(warmupBtn);
        } else if (isLearnedEmpty && callbacks.onStartReview) {
          const revBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '去开始复习');
          revBtn.type = 'button';
          revBtn.addEventListener('click', () => callbacks.onStartReview?.());
          emptyActions.appendChild(revBtn);
        }
      }
      if (emptyActions.childElementCount > 0) {
        empty.appendChild(emptyActions);
      }
      listHost.appendChild(empty);
      renderBatchBar();
      return;
    }

    const grouped = filtered.length > 200;
    const list = el(
      grouped ? 'div' : 'ul',
      compactDensity ? 'ciyu-vocab-list ciyu-vocab-list--compact' : 'ciyu-vocab-list'
    );
    if (grouped) list.setAttribute('role', 'list');

    // 同一列表只解析一次各个小图标。每行复制独立节点，按钮和事件仍属于该词条。
    const rowIcons = new Map<IconName, HTMLSpanElement>();
    const rowIcon = (name: IconName) => {
      let icon = rowIcons.get(name);
      if (!icon) {
        icon = createIcon(name, 'sm');
        rowIcons.set(name, icon);
      }
      return icon.cloneNode(true);
    };

    const buildVocabRow = (item: VocabularyItem): HTMLLIElement => {
      const li = el(
        'li',
        batchMode ? 'ciyu-vocab-item ciyu-vocab-item--selectable' : 'ciyu-vocab-item'
      );
      li.dataset.vocabId = item.id;
      if (grouped) li.setAttribute('role', 'listitem');

      const top = el('div', 'ciyu-vocab-top');
      const titleArea = el('div', 'ciyu-word-title-wrap');

      if (batchMode) {
        const isPicked = selectedIds.has(item.id);
        const chkBtn = el('button', isPicked ? 'ciyu-batch-check is-checked' : 'ciyu-batch-check', '✓');
        chkBtn.type = 'button';
        chkBtn.dataset.vocabId = item.id;
        chkBtn.dataset.word = item.word;
        syncPick(chkBtn, isPicked);
        const togglePick = (e?: Event) => {
          e?.stopPropagation();
          if (selectedIds.has(item.id)) {
            selectedIds.delete(item.id);
          } else {
            selectedIds.add(item.id);
          }
          const on = selectedIds.has(item.id);
          syncPick(chkBtn, on);
          renderBatchBar();
        };
        chkBtn.addEventListener('click', togglePick);
        li.addEventListener('click', (e) => {
          if ((e.target as HTMLElement | null)?.closest('button, a, input')) return;
          togglePick();
        });
        titleArea.appendChild(chkBtn);
      }

      const wordBtn = el('button', 'ciyu-vocab-word', item.word);
      wordBtn.type = 'button';
      applyCssProps(wordBtn, { 'text-align': 'left' });
      wordBtn.title = batchMode ? `点选「${item.word}」` : '在查词面板查看详情';
      wordBtn.addEventListener('click', () => {
        if (batchMode) {
          const chk = li.querySelector<HTMLButtonElement>('.ciyu-batch-check');
          chk?.click();
          return;
        }
        callbacks.onInspectWord?.(item.word, item.id);
      });
      titleArea.appendChild(wordBtn);

      const metaBadges = el('div', 'ciyu-phonetic-row');
      if (item.soundCard) {
        metaBadges.appendChild(el('span', 'ciyu-badge ciyu-badge--accent', '声音卡'));
      }
      if (item.partOfSpeech) {
        metaBadges.appendChild(el('span', 'ciyu-pos-tag', item.partOfSpeech));
      }
      const cnBadge = inferCountabilityBadgeFromLines(item.countability);
      if (cnBadge) {
        const cnTag = el(
          'span',
          cnBadge === 'cn'
            ? 'ciyu-cn-mini-tag ciyu-cn-mini-tag--cn'
            : cnBadge === 'un'
            ? 'ciyu-cn-mini-tag ciyu-cn-mini-tag--un'
            : 'ciyu-cn-mini-tag ciyu-cn-mini-tag--both',
          cnBadge === 'cn/un' ? 'cn / un' : cnBadge
        );
        cnTag.title = (item.countability || []).join('\n');
        metaBadges.appendChild(cnTag);
      }
      if (item.phonetic) {
        const formattedPh = formatPhonetic(item.phonetic);
        if (formattedPh) metaBadges.appendChild(el('span', 'ciyu-phonetic', formattedPh));
      }

      const tools = el('div', 'ciyu-card-tools');
      if (callbacks.onSpeak) {
        const speakIconBtn = el(
          'button',
          item.isSpeaking ? 'ciyu-icon-btn ciyu-icon-btn--active' : 'ciyu-icon-btn'
        );
        speakIconBtn.type = 'button';
        speakIconBtn.dataset.vocabSpeakId = item.id;
        speakIconBtn.dataset.vocabWord = item.word;
        speakIconBtn.title = item.isSpeaking ? '停止朗读' : `朗读「${item.word}」`;
        speakIconBtn.setAttribute('aria-label', item.isSpeaking ? `停止朗读 ${item.word}` : `朗读 ${item.word}`);
        speakIconBtn.appendChild(rowIcon('volume-2'));
        speakIconBtn.addEventListener('click', () => callbacks.onSpeak?.(item.word));
        tools.appendChild(speakIconBtn);
      }
      const editBtn = el('button', 'ciyu-icon-btn ciyu-touch-secondary-btn');
      editBtn.type = 'button';
      editBtn.title = '编辑词条';
      editBtn.setAttribute('aria-label', `编辑 ${item.word}`);
      editBtn.appendChild(rowIcon('pencil'));
      editBtn.addEventListener('click', () => startEdit(item, editBtn, false));

      const isArmed = confirmingDeleteId === item.id;
      if (isArmed) li.classList.add('ciyu-actions-pinned');
      const delBtn = el(
        'button',
        isArmed
          ? 'ciyu-icon-btn ciyu-icon-btn--armed ciyu-touch-secondary-btn'
          : 'ciyu-icon-btn ciyu-touch-secondary-btn'
      );
      delBtn.type = 'button';
      delBtn.dataset.word = item.word;
      delBtn.title = isArmed ? `再次点击确认删除「${item.word}」` : '双击垃圾桶删除词条';
      delBtn.setAttribute('aria-label', isArmed ? `再次点击确认删除 ${item.word}` : `删除 ${item.word}`);
      delBtn.setAttribute('aria-pressed', String(isArmed));
      delBtn.appendChild(rowIcon('trash-2'));

      const confirmBar = el('div', 'ciyu-confirm-bar ciyu-vocab-confirm-bar');
      confirmBar.setAttribute('role', 'alertdialog');
      confirmBar.hidden = !isArmed;
      confirmBar.appendChild(el('span', undefined, `确认删除「${item.word}」？（支持 7 秒撤销）`));
      const confirmActions = el('div', 'ciyu-form-actions');
      const cancelDelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
      cancelDelBtn.type = 'button';
      cancelDelBtn.addEventListener('click', () => clearConfirmDelete());
      const okDelBtn = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', '确认删除');
      okDelBtn.type = 'button';
      okDelBtn.addEventListener('click', () => {
        clearConfirmDelete();
        callbacks.onDeleteItem?.(item.id);
      });
      confirmActions.append(cancelDelBtn, okDelBtn);
      confirmBar.appendChild(confirmActions);

      const armDeleteRow = () => {
        clearConfirmDelete();
        confirmingDeleteId = item.id;
        li.classList.add('ciyu-actions-pinned');
        delBtn.classList.add('ciyu-icon-btn--armed');
        delBtn.setAttribute('aria-pressed', 'true');
        delBtn.title = `再次点击确认删除「${item.word}」`;
        delBtn.setAttribute('aria-label', `再次点击确认删除 ${item.word}`);
        confirmBar.hidden = false;
        confirmWindow = delBtn.ownerDocument.defaultView ?? window;
        confirmDeleteTimer = confirmWindow.setTimeout(() => {
          if (confirmingDeleteId === item.id) clearConfirmDelete();
        }, 5000);
      };

      delBtn.addEventListener('click', () => {
        if (confirmingDeleteId === item.id) {
          clearConfirmDelete();
          callbacks.onDeleteItem?.(item.id);
          return;
        }
        // 原地切为红色待确认态（不重建 DOM），确保快速双击垃圾桶稳定命中第二次点击
        armDeleteRow();
      });

      const touchMoreBtn = el('button', 'ciyu-icon-btn ciyu-touch-more-btn');
      touchMoreBtn.type = 'button';
      touchMoreBtn.title = `更多操作（${item.word}）`;
      touchMoreBtn.setAttribute('aria-label', `更多操作 ${item.word}`);
      touchMoreBtn.setAttribute('aria-haspopup', 'menu');
      touchMoreBtn.appendChild(rowIcon('more-horizontal'));
      touchMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menuItems: AppleMenuItem[] = [
          {
            label: '编辑词条',
            subtitle: '修改释义、例句、可数性或笔记',
            icon: 'pencil',
            onSelect: () => startEdit(item, touchMoreBtn, true),
          },
        ];
        if (item.sourceNotePath && callbacks.onOpenSourceNote) {
          menuItems.push({
            label: '打开来源笔记',
            subtitle: item.sourceNoteTitle || item.sourceNotePath,
            icon: 'file-text',
            onSelect: () => callbacks.onOpenSourceNote?.(item.sourceNotePath!),
          });
        }
        menuItems.push(
          { type: 'separator' },
          {
            label: '删除该生词',
            subtitle: '展开确认条后再移除（支持 7 秒撤销）',
            icon: 'trash-2',
            destructive: true,
            onSelect: () => armDeleteRow(),
          }
        );
        toggleAppleMenu(touchMoreBtn, menuItems, { align: 'right', minWidth: 218 });
      });

      if (!batchMode) {
        tools.append(editBtn, delBtn, touchMoreBtn);
        // 保存会刷新列表。只认原词条的 ID，不能按原序号猜测焦点。
        if (editorMode?.type === 'edit' && editorMode.item.id === item.id) {
          editorMode.trigger = editorMode.fromMenu ? touchMoreBtn : editBtn;
        }
      }
      top.append(titleArea, tools);

      const meaning = el('p', 'ciyu-vocab-meaning', item.meaningZh);

      let cnListEl: HTMLElement | null = null;
      if (item.countability && item.countability.length > 0) {
        cnListEl = el('div', 'ciyu-vocab-cn-list');
        for (const line of item.countability) {
          const parsed = parseCountabilityLine(line);
          const row = el('div', 'ciyu-vocab-cn-item');
          if (parsed.tag) {
            row.appendChild(
              el(
                'span',
                parsed.tag === 'cn'
                  ? 'ciyu-cn-inline-pill ciyu-cn-inline-pill--cn'
                  : 'ciyu-cn-inline-pill ciyu-cn-inline-pill--un',
                parsed.tag
              )
            );
          }
          row.appendChild(el('span', 'ciyu-vocab-cn-text', parsed.text));
          cnListEl.appendChild(row);
        }
      }

      const footer = el('div', 'ciyu-vocab-meta');
      if (item.audioClip && callbacks.onPlayAudioClip) {
        const clipBtn = el(
          'button',
          item.isPlayingAudioClip
            ? 'ciyu-audio-clip-pill ciyu-audio-clip-pill--playing'
            : 'ciyu-audio-clip-pill'
        );
        clipBtn.type = 'button';
        clipBtn.dataset.vocabClipId = item.id;
        clipBtn.setAttribute('aria-pressed', String(Boolean(item.isPlayingAudioClip)));
        clipBtn.title = item.audioClip.paperTitle
          ? `播放原声例句 · ${item.audioClip.paperTitle}`
          : '播放真题原声例句片段';
        clipBtn.append(
          rowIcon(item.isPlayingAudioClip ? 'volume-2' : 'play'),
          el('span', undefined, '原声')
        );
        clipBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onPlayAudioClip?.(item.audioClip!);
        });
        footer.appendChild(clipBtn);
      }
      if (item.sourceNotePath) {
        const noteBtn = el('button', 'ciyu-note-link');
        noteBtn.type = 'button';
        noteBtn.title = `跳转到来源笔记：${item.sourceNotePath}`;
        noteBtn.append(
          rowIcon('file-text'),
          el('span', undefined, formatCleanSourceLabel(item.sourceNoteTitle, item.sourceNotePath))
        );
        noteBtn.addEventListener('click', () =>
          callbacks.onOpenSourceNote?.(item.sourceNotePath!)
        );
        footer.appendChild(noteBtn);
      } else {
        footer.appendChild(el('span', 'ciyu-next-review-tag', '手动录入'));
      }

      const due = el('span', 'ciyu-next-review-tag', item.dueToday ? '今日复习' : item.nextReviewLabel);
      if (item.dueToday) due.classList.add('ciyu-due');
      due.title = item.dueToday ? '今日待复习' : `下次复习：${(item.nextReviewLabel || '').replace(/^下次(?:复习)?[：: ]*/u, '')}`;
      footer.appendChild(due);

      if (cnListEl) {
        li.append(top, confirmBar, metaBadges, meaning, cnListEl, footer);
      } else {
        li.append(top, confirmBar, metaBadges, meaning, footer);
      }

      return li;
    };

    // 长列表每 8 行共用一次可见性判断，5,000 行只需检查 625 组。保留原行和按键焦点。
    const appendRows = (rows: VocabularyItem[]) => {
      if (!grouped) {
        list.append(...rows.map(buildVocabRow));
        return;
      }
      for (let i = 0; i < rows.length; i += 8) {
        const part = rows.slice(i, i + 8);
        const group = el('ul');
        group.setAttribute('role', 'presentation');
        // 每组用自己的坐标，避免长列表末端的圆形按钮只剩图标能点。
        group.style.translate = '0';
        group.style.containIntrinsicBlockSize = `auto ${128 * part.length}px`;
        group.append(...part.map(buildVocabRow));
        list.appendChild(group);
      }
    };
    const initialSlice = filtered.slice(0, visibleLimit);
    let renderedCount = initialSlice.length;
    appendRows(initialSlice);
    listHost.appendChild(list);

    if (renderedCount < filtered.length) {
      const loadMoreWrap = el('div', 'ciyu-vocab-load-more');
      const loadMoreBtn = el(
        'button',
        'ciyu-mini-btn',
        `加载更多（已显示 ${renderedCount} / ${filtered.length}）`
      );
      loadMoreBtn.type = 'button';
      const appendNextBatch = () => {
        const nextBatch = filtered.slice(renderedCount, renderedCount + 40);
        appendRows(nextBatch);
        renderedCount += nextBatch.length;
        visibleLimit = Math.max(visibleLimit, renderedCount);
        if (renderedCount >= filtered.length) {
          loadMoreObserver?.disconnect();
          loadMoreObserver = null;
          loadMoreWrap.remove();
        } else {
          loadMoreBtn.textContent = `加载更多（已显示 ${renderedCount} / ${filtered.length}）`;
        }
      };
      loadMoreBtn.addEventListener('click', appendNextBatch);
      loadMoreWrap.appendChild(loadMoreBtn);
      listHost.appendChild(loadMoreWrap);

      if (typeof IntersectionObserver !== 'undefined') {
        loadMoreObserver = new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              appendNextBatch();
            }
          },
          { rootMargin: '260px 0px' }
        );
        loadMoreObserver.observe(loadMoreWrap);
      }
    }
  }

  function sameList(a?: string[], b?: string[]): boolean {
    return a === b || (!!a && !!b && a.length === b.length && a.every((line, i) => line === b[i]));
  }

  function sameRows(a: VocabularyViewProps, b: VocabularyViewProps): boolean {
    const x = a.typography, y = b.typography;
    if (a.searchQuery !== b.searchQuery || a.dueTodayCount !== b.dueTodayCount ||
        x?.preset !== y?.preset || x?.termSize !== y?.termSize || x?.bodySize !== y?.bodySize ||
        x?.lineHeight !== y?.lineHeight || a.items.length !== b.items.length) return false;
    return a.items === b.items || a.items.every((item, index) => {
      const next = b.items[index];
      const clip = item.audioClip, audio = next.audioClip;
      return item === next || (item.id === next.id && item.word === next.word &&
        item.phonetic === next.phonetic && item.partOfSpeech === next.partOfSpeech &&
        item.meaningZh === next.meaningZh && item.sourceSentence === next.sourceSentence &&
        item.sourceNotePath === next.sourceNotePath && item.sourceNoteTitle === next.sourceNoteTitle &&
        item.dueToday === next.dueToday && item.nextReviewLabel === next.nextReviewLabel &&
        item.createdAt === next.createdAt && sameList(item.countability, next.countability) &&
        sameList(item.searchableDetails, next.searchableDetails) &&
        clip?.paperId === audio?.paperId && clip?.paperTitle === audio?.paperTitle &&
        clip?.startSec === audio?.startSec && clip?.endSec === audio?.endSec &&
        clip?.sentenceEn === audio?.sentenceEn);
    });
  }

  function patchAudioIndicatorsInPlace(nextProps: VocabularyViewProps): void {
    const byId = new Map(nextProps.items.map((item) => [item.id, item]));
    listHost.querySelectorAll<HTMLButtonElement>('[data-vocab-speak-id]').forEach((btn) => {
      const item = byId.get(btn.dataset.vocabSpeakId || '');
      if (!item) return;
      const speaking = Boolean(item.isSpeaking);
      btn.classList.toggle('ciyu-icon-btn--active', speaking);
      btn.title = speaking ? '停止朗读' : `朗读「${item.word}」`;
      btn.setAttribute('aria-label', speaking ? `停止朗读 ${item.word}` : `朗读 ${item.word}`);
    });
    listHost.querySelectorAll<HTMLButtonElement>('[data-vocab-clip-id]').forEach((btn) => {
      const item = byId.get(btn.dataset.vocabClipId || '');
      if (!item) return;
      const playing = Boolean(item.isPlayingAudioClip);
      btn.classList.toggle('ciyu-audio-clip-pill--playing', playing);
      btn.setAttribute('aria-pressed', String(playing));
      btn.replaceChildren(
        createIcon(playing ? 'volume-2' : 'play', 'sm'),
        el('span', undefined, '原声')
      );
    });
  }

  function renderAll(): void {
    applyStudyTypographyVars(root, props.typography);
    if ((searchInput.ownerDocument ?? document).activeElement !== searchInput && searchInput.value !== props.searchQuery) {
      searchInput.value = props.searchQuery;
      clearBtn.hidden = searchInput.value.length === 0;
    }
    renderSummary();
    renderFilterBar();
    if (!editorMode) renderEditor();
    renderList();
    renderBatchBar();
  }

  renderAll();

  return {
    element: root,
    update(nextProps) {
      const previous = props;
      props = nextProps;
      if (sameRows(previous, nextProps)) {
        if (previous.items !== nextProps.items && previous.items.some((item, i) =>
          item.isSpeaking !== nextProps.items[i].isSpeaking ||
          item.isPlayingAudioClip !== nextProps.items[i].isPlayingAudioClip)) {
          patchAudioIndicatorsInPlace(nextProps);
        }
        return;
      }
      renderAll();
    },
    destroy() {
      ++editorGeneration;
      editorResize?.disconnect();
      if (searchDebounceTimer !== null) {
        searchWindow?.clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      filterLens?.destroy?.();
      filterLens = null;
      drawerCleanup?.();
      drawerCleanup = null;
      loadMoreObserver?.disconnect();
      loadMoreObserver = null;
      clearConfirmDelete();
      root.remove();
    },
  };
}
