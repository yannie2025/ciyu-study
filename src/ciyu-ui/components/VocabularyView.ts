import { el, applyCssProps, runAsync } from '../dom';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import {
  inferCountabilityBadgeFromLines,
  parseCountabilityLine,
} from './CountabilityPopover';
import { createIcon } from '../icons';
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
 * 提供搜索、手动添加、编辑、删除确认、来源笔记跳转、今日待复习数量及 Anki 导出入口。
 */
export function createVocabularyView(
  initialProps: VocabularyViewProps,
  callbacks: VocabularyViewCallbacks = {}
): UIComponentHandle<VocabularyViewProps> {
  let props = initialProps;
  let editorMode: null | { type: 'add' } | { type: 'edit'; item: VocabularyItem } = null;
  let activeToolDrawer: null | 'typo' | 'doc' = null;
  let statusFilter: 'all' | 'due' | 'learned' = 'all';
  let sortMode: 'recent' | 'due' | 'alpha' = 'recent';
  let compactDensity = true;
  let visibleLimit = 40;
  let loadMoreObserver: IntersectionObserver | null = null;
  let confirmingDeleteId: string | null = null;
  let confirmDeleteTimer: number | null = null;

  function clearConfirmDelete(): void {
    confirmingDeleteId = null;
    if (confirmDeleteTimer !== null) {
      window.clearTimeout(confirmDeleteTimer);
      confirmDeleteTimer = null;
    }
    listHost.querySelectorAll<HTMLButtonElement>('.ciyu-icon-btn--armed').forEach((btn) => {
      btn.classList.remove('ciyu-icon-btn--armed');
      btn.setAttribute('aria-pressed', 'false');
      const word = btn.dataset.word || '';
      btn.title = '双击垃圾桶删除词条';
      btn.setAttribute('aria-label', word ? `删除 ${word}` : '删除词条');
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
  clearBtn.appendChild(createIcon('x', 'sm'));
  clearBtn.hidden = initialProps.searchQuery.length === 0;
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    clearBtn.hidden = true;
    callbacks.onSearchChange?.('');
    searchInput.focus();
  });

  searchInput.addEventListener('input', () => {
    clearBtn.hidden = searchInput.value.length === 0;
    callbacks.onSearchChange?.(searchInput.value);
  });

  searchWrap.append(sIcon, searchInput, clearBtn);

  const stickySearchHost = el('div', 'ciyu-vocab-sticky-search');
  stickySearchHost.appendChild(searchWrap);

  const summaryHost = el('div');
  const filterHost = el('div', 'ciyu-vocab-filter-bar');
  const editorHost = el('div');
  const listHost = el('div');

  root.append(summaryHost, stickySearchHost, filterHost, editorHost, listHost);

  function renderSummary(): void {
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
      const moreItems: AppleMenuItem[] = [
        {
          label: '文档互导',
          subtitle: '导出或导入 PDF · Word · PPT',
          icon: 'file-text',
          checked: activeToolDrawer === 'doc',
          onSelect: () => {
            activeToolDrawer = activeToolDrawer === 'doc' ? null : 'doc';
            renderSummary();
          },
        },
        {
          label: '排版 Aa',
          subtitle: '切换字体预设、字号与行距',
          icon: 'sliders',
          checked: activeToolDrawer === 'typo',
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
        buildTypographyPanel(resolveUiTypography(props.typography), (next) =>
          callbacks.onChangeTypography?.(next)
        )
      );
    } else if (activeToolDrawer === 'doc') {
      summaryHost.appendChild(
        buildDocExchangePanel({
          scopeLabel: '生词本',
          hasRecords: props.items.length > 0,
          onExport: callbacks.onExportDocument,
          onImport: callbacks.onImportDocument,
        })
      );
    }
  }

  function renderEditor(): void {
    editorHost.replaceChildren();
    if (!editorMode) return;

    const isEdit = editorMode.type === 'edit';
    const current = editorMode.type === 'edit' ? editorMode.item : null;

    const form = el('form', 'ciyu-surface ciyu-inline-editor');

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
      const triggerAutoFill = async () => {
        const w = wordInput.value.trim();
        if (!w) return;
        const filled = await callbacks.onAutoFillDraft?.(w);
        if (!filled) return;
        if (filled.phonetic && !phoneticInput.value.trim()) phoneticInput.value = filled.phonetic;
        if (filled.partOfSpeech && (!posInput.value.trim() || posInput.value === 'n.')) {
          posInput.value = filled.partOfSpeech;
        }
        if (filled.meaningZh && !meaningInput.value.trim()) meaningInput.value = filled.meaningZh;
      };
      autoBtn.addEventListener('click', () => void triggerAutoFill());
      wordInput.addEventListener('blur', () => {
        if (!isEdit && wordInput.value.trim() && !meaningInput.value.trim()) {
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
    cancelBtn.addEventListener('click', () => {
      editorMode = null;
      renderEditor();
    });

    const submitBtn = el(
      'button',
      'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
      isEdit ? '保存更改' : '添加到生词本'
    );
    submitBtn.type = 'submit';
    actions.append(cancelBtn, submitBtn);
    if (isEdit && current && callbacks.onEditItemDetails) {
      const fullEdit = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '编辑全部字段');
      fullEdit.type = 'button';
      fullEdit.addEventListener('click', () => {
        editorMode = null;
        renderEditor();
        callbacks.onEditItemDetails?.(current.id);
      });
      actions.insertBefore(fullEdit, submitBtn);
    }

    form.addEventListener('submit', runAsync(async (e) => {
      e.preventDefault();
      const draft: VocabularyDraft = {
        word: wordInput.value.trim(),
        phonetic: phoneticInput.value.trim(),
        partOfSpeech: posInput.value.trim(),
        meaningZh: meaningInput.value.trim(),
        sourceNotePath: sourceInput.value.trim(),
        sourceSentence: sentenceInput.value.trim(),
      };
      if (!draft.word || !draft.meaningZh) return;
      if (submitBtn.disabled) return;
      submitBtn.disabled = true;
      try {
        if (isEdit && current) await callbacks.onEditItem?.(current.id, draft);
        else await callbacks.onAddItem?.(draft);
        editorMode = null;
        renderEditor();
      } catch (error) {
        let message = form.querySelector<HTMLElement>('[role="alert"]');
        if (!message) {
          message = el('p', 'ciyu-toggle-desc');
          message.setAttribute('role', 'alert');
          form.insertBefore(message, actions);
        }
        message.textContent = error instanceof Error ? error.message : '保存失败。';
      } finally {
        submitBtn.disabled = false;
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
    window.requestAnimationFrame(() => wordInput.focus());
  }

  function renderFilterBar(): void {
    filterHost.replaceChildren();
    if (props.items.length === 0) {
      filterHost.hidden = true;
      return;
    }
    filterHost.hidden = false;
    const dueCount = props.items.filter((i) => i.dueToday).length;
    const learnedCount = props.items.length - dueCount;

    const pills = el('div', 'ciyu-vocab-filter-pills');
    const filters: ReadonlyArray<{ id: 'all' | 'due' | 'learned'; label: string }> = [
      { id: 'all', label: `全部 ${props.items.length}` },
      { id: 'due', label: dueCount > 0 ? `待复习 ${dueCount}` : '待复习' },
      { id: 'learned', label: `已排期 ${learnedCount}` },
    ];
    for (const f of filters) {
      const btn = el(
        'button',
        statusFilter === f.id ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        f.label
      );
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(statusFilter === f.id));
      btn.addEventListener('click', () => {
        if (statusFilter === f.id) return;
        statusFilter = f.id;
        renderFilterBar();
        renderList();
      });
      pills.appendChild(btn);
    }

    const sortLabels: Record<'recent' | 'due' | 'alpha', string> = {
      recent: '最近添加',
      due: '复习优先',
      alpha: 'A–Z',
    };
    const rightTools = el('div', 'ciyu-vocab-filter-right');
    const sortBtn = el('button', 'ciyu-mini-btn ciyu-vocab-sort-btn');
    sortBtn.type = 'button';
    sortBtn.title = '切换生词排序方式';
    sortBtn.append(el('span', 'ciyu-sort-glyph', '⇅'), el('span', undefined, sortLabels[sortMode]));
    sortBtn.addEventListener('click', () => {
      const order: Array<'recent' | 'due' | 'alpha'> = ['recent', 'due', 'alpha'];
      sortMode = order[(order.indexOf(sortMode) + 1) % order.length];
      visibleLimit = 40;
      renderFilterBar();
      renderList();
    });

    const densityBtn = el(
      'button',
      compactDensity ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      compactDensity ? '紧凑' : '舒适'
    );
    densityBtn.type = 'button';
    densityBtn.title = compactDensity ? '当前为紧凑 3 行扫读视图（点击切舒适）' : '当前为舒适宽松视图（点击切紧凑）';
    densityBtn.addEventListener('click', () => {
      compactDensity = !compactDensity;
      renderFilterBar();
      renderList();
    });

    rightTools.append(sortBtn, densityBtn);
    filterHost.append(pills, rightTools);
  }

  function formatCleanSourceLabel(rawTitle?: string, rawPath?: string): string {
    const raw = (rawTitle || rawPath || '').trim();
    const base = raw.split('/').pop() || raw;
    return base.replace(/\.md$/iu, '');
  }

  function renderList(): void {
    loadMoreObserver?.disconnect();
    loadMoreObserver = null;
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

    if (filtered.length === 0) {
      const empty = el('div', 'ciyu-surface ciyu-state-card');
      const icon = el('div', 'ciyu-state-icon');
      icon.appendChild(createIcon('book-open', 'lg'));
      empty.append(
        icon,
        el('h3', 'ciyu-state-title', q ? '没有匹配的生词' : '生词本还是空的'),
        el(
          'p',
          'ciyu-state-desc',
          q
            ? `未找到包含「${props.searchQuery}」的词条，可换个关键词或直接添加。`
            : '支持批量粘贴单词单（自动补全释义）、导入 TXT / CSV / Anki 文件，或从库内笔记一键提取。'
        )
      );
      if (!q && callbacks.onOpenQuickImport) {
        const emptyImportBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        emptyImportBtn.type = 'button';
        emptyImportBtn.append(
          createIcon('download', 'sm'),
          el('span', undefined, '快捷批量导入生词')
        );
        emptyImportBtn.addEventListener('click', () => callbacks.onOpenQuickImport?.());
        empty.appendChild(emptyImportBtn);
      }
      listHost.appendChild(empty);
      return;
    }

    const ul = el(
      'ul',
      compactDensity ? 'ciyu-vocab-list ciyu-vocab-list--compact' : 'ciyu-vocab-list'
    );

    const buildVocabRow = (item: VocabularyItem): HTMLLIElement => {
      const li = el('li', 'ciyu-surface ciyu-vocab-item');

      const top = el('div', 'ciyu-vocab-top');
      const titleArea = el('div', 'ciyu-word-title-wrap');

      const wordBtn = el('button', 'ciyu-vocab-word', item.word);
      wordBtn.type = 'button';
      applyCssProps(wordBtn, { 'text-align': 'left' });
      wordBtn.title = '在查词面板查看详情';
      wordBtn.addEventListener('click', () => callbacks.onInspectWord?.(item.word, item.id));
      titleArea.appendChild(wordBtn);

      const metaBadges = el('div', 'ciyu-phonetic-row');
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
        metaBadges.appendChild(el('span', 'ciyu-phonetic', item.phonetic));
      }

      const tools = el('div', 'ciyu-card-tools');
      if (callbacks.onSpeak) {
        const speakIconBtn = el(
          'button',
          item.isSpeaking ? 'ciyu-icon-btn ciyu-icon-btn--active' : 'ciyu-icon-btn'
        );
        speakIconBtn.type = 'button';
        speakIconBtn.title = item.isSpeaking ? '停止朗读' : `朗读「${item.word}」`;
        speakIconBtn.setAttribute('aria-label', item.isSpeaking ? `停止朗读 ${item.word}` : `朗读 ${item.word}`);
        speakIconBtn.appendChild(createIcon('volume-2', 'sm'));
        speakIconBtn.addEventListener('click', () => callbacks.onSpeak?.(item.word));
        tools.appendChild(speakIconBtn);
      }
      const editBtn = el('button', 'ciyu-icon-btn ciyu-touch-secondary-btn');
      editBtn.type = 'button';
      editBtn.title = '编辑词条';
      editBtn.setAttribute('aria-label', `编辑 ${item.word}`);
      editBtn.appendChild(createIcon('pencil', 'sm'));
      editBtn.addEventListener('click', () => {
        editorMode = { type: 'edit', item };
        clearConfirmDelete();
        renderEditor();
        renderList();
      });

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
      delBtn.appendChild(createIcon('trash-2', 'sm'));
      delBtn.addEventListener('click', () => {
        if (confirmingDeleteId === item.id) {
          clearConfirmDelete();
          callbacks.onDeleteItem?.(item.id);
          return;
        }
        // 原地切为红色待确认态（不重建 DOM），确保快速双击垃圾桶稳定命中第二次点击
        clearConfirmDelete();
        confirmingDeleteId = item.id;
        li.classList.add('ciyu-actions-pinned');
        delBtn.classList.add('ciyu-icon-btn--armed');
        delBtn.setAttribute('aria-pressed', 'true');
        delBtn.title = `再次点击确认删除「${item.word}」`;
        delBtn.setAttribute('aria-label', `再次点击确认删除 ${item.word}`);
        confirmDeleteTimer = window.setTimeout(() => {
          if (confirmingDeleteId === item.id) clearConfirmDelete();
        }, 3000);
      });

      const touchMoreBtn = el('button', 'ciyu-icon-btn ciyu-touch-more-btn');
      touchMoreBtn.type = 'button';
      touchMoreBtn.title = `更多操作（${item.word}）`;
      touchMoreBtn.setAttribute('aria-label', `更多操作 ${item.word}`);
      touchMoreBtn.setAttribute('aria-haspopup', 'menu');
      touchMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
      touchMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menuItems: AppleMenuItem[] = [
          {
            label: '编辑词条',
            subtitle: '修改释义、例句、可数性或笔记',
            icon: 'pencil',
            onSelect: () => {
              editorMode = { type: 'edit', item };
              clearConfirmDelete();
              renderEditor();
              renderList();
            },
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
            subtitle: '从生词本与 FSRS 复习队列移除',
            icon: 'trash-2',
            destructive: true,
            onSelect: () => callbacks.onDeleteItem?.(item.id),
          }
        );
        toggleAppleMenu(touchMoreBtn, menuItems, { align: 'right', minWidth: 210 });
      });

      tools.append(editBtn, delBtn, touchMoreBtn);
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
        clipBtn.title = item.audioClip.paperTitle
          ? `播放原声例句 · ${item.audioClip.paperTitle}`
          : '播放真题原声例句片段';
        clipBtn.append(
          createIcon(item.isPlayingAudioClip ? 'volume-2' : 'play', 'sm'),
          el('span', undefined, item.isPlayingAudioClip ? '原声中' : '原声')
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
          createIcon('file-text', 'sm'),
          el('span', undefined, formatCleanSourceLabel(item.sourceNoteTitle, item.sourceNotePath))
        );
        noteBtn.addEventListener('click', () =>
          callbacks.onOpenSourceNote?.(item.sourceNotePath!)
        );
        footer.appendChild(noteBtn);
      } else {
        footer.appendChild(el('span', 'ciyu-next-review-tag', '手动录入'));
      }

      footer.appendChild(
        el(
          'span',
          'ciyu-next-review-tag',
          item.dueToday ? '今日待复习' : `下次复习：${item.nextReviewLabel}`
        )
      );

      if (cnListEl) {
        li.append(top, metaBadges, meaning, cnListEl, footer);
      } else {
        li.append(top, metaBadges, meaning, footer);
      }

      return li;
    };

    // 120Hz 渐进分批渲染：首屏先挂载 40 条，滚近底部无感追加，1500+ 生词丝滑零卡顿
    const initialSlice = filtered.slice(0, visibleLimit);
    let renderedCount = initialSlice.length;
    for (const item of initialSlice) {
      ul.appendChild(buildVocabRow(item));
    }
    listHost.appendChild(ul);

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
        for (const item of nextBatch) {
          ul.appendChild(buildVocabRow(item));
        }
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

  function renderAll(): void {
    applyStudyTypographyVars(root, props.typography);
    if (document.activeElement !== searchInput && searchInput.value !== props.searchQuery) {
      searchInput.value = props.searchQuery;
      clearBtn.hidden = searchInput.value.length === 0;
    }
    renderSummary();
    renderFilterBar();
    if (!editorMode) renderEditor();
    renderList();
  }

  renderAll();

  return {
    element: root,
    update(nextProps) {
      props = nextProps;
      renderAll();
    },
    destroy() {
      loadMoreObserver?.disconnect();
      loadMoreObserver = null;
      clearConfirmDelete();
      root.remove();
    },
  };
}
