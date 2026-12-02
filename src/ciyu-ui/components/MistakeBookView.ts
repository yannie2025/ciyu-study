import { el } from '../dom';
import { createIcon } from '../icons';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { attachLiquidLens } from './LiquidSegmented';
import type {
  MistakeBookCallbacks,
  MistakeBookProps,
  MistakeQuestionType,
  MistakeReviewStatus,
  UIComponentHandle,
} from '../types';

const TYPE_OPTIONS: ReadonlyArray<{ id: 'all' | MistakeQuestionType; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'listening', label: '听力' },
  { id: 'banked_cloze', label: '选词' },
  { id: 'matching', label: '匹配' },
  { id: 'careful_reading', label: '阅读' },
];

const STATUS_LABELS: Record<'all' | MistakeReviewStatus, string> = {
  all: '全部状态',
  reviewing: '仅待复习',
  mastered: '仅已掌握',
};

/**
 * 四、错题本与双向块级跳转（Apple Reminders / iOS 26 原生极简重构）
 */
export function createMistakeBookView(
  initialProps: MistakeBookProps,
  callbacks: MistakeBookCallbacks = {}
): UIComponentHandle<MistakeBookProps> {
  let props = initialProps;
  let editingNoteId: string | null = null;
  let lastScrolledMistakeBlock: string | null = null;

  const root = el('section', 'ciyu-mistake-view');

  function render(): void {
    root.replaceChildren();

    const reviewingCount = props.items.filter((i) => i.status === 'reviewing').length;
    const masteredCount = props.items.filter((i) => i.status === 'mastered').length;

    // 1. 苹果原生无框副顶栏：左统计，右考次毛玻璃菜单 + 「•••」UIMenu（状态筛选 & 错题索引笔记）
    const topBar = el('div', 'ciyu-apple-subbar');
    const leftMeta = el('div', 'ciyu-apple-subbar-left');
    leftMeta.append(
      el('span', 'ciyu-apple-subbar-meta', `待复习 ${reviewingCount}`),
      el('span', 'ciyu-apple-subbar-dot', '·'),
      el('span', 'ciyu-apple-subbar-meta', `已掌握 ${masteredCount}`)
    );

    const rightMeta = el('div', 'ciyu-apple-subbar-right');

    if (props.availableSessions.length > 0) {
      const sessionBtn = el('button', 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm');
      sessionBtn.type = 'button';
      sessionBtn.title = '按考次筛选错题';
      sessionBtn.setAttribute('aria-haspopup', 'menu');
      sessionBtn.setAttribute('aria-expanded', 'false');
      sessionBtn.append(
        el(
          'span',
          'ciyu-apple-menu-picker-label',
          props.sessionFilter === 'all' ? '全部考次' : props.sessionFilter
        ),
        createIcon('chevron-down', 'sm')
      );
      sessionBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const items: AppleMenuItem[] = [
          {
            label: '全部考次',
            subtitle: `共 ${props.items.length} 道错题`,
            checked: props.sessionFilter === 'all',
            onSelect: () => callbacks.onSessionFilterChange?.('all'),
          },
          { type: 'separator' },
          ...props.availableSessions.map((s) => {
            const count = props.items.filter((it) => it.session === s).length;
            return {
              label: s,
              subtitle: `${count} 道错题`,
              checked: props.sessionFilter === s,
              onSelect: () => callbacks.onSessionFilterChange?.(s),
            };
          }),
        ];
        toggleAppleMenu(sessionBtn, items, { align: 'right', minWidth: 196, maxHeight: 340 });
      });
      rightMeta.appendChild(sessionBtn);
    }

    const moreBtn = el(
      'button',
      props.statusFilter !== 'all'
        ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
        : 'ciyu-apple-circle-btn'
    );
    moreBtn.type = 'button';
    moreBtn.title = '状态筛选 · 打开错题索引笔记';
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.appendChild(createIcon('more-horizontal', 'sm'));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const statusKeys: Array<'all' | MistakeReviewStatus> = ['all', 'reviewing', 'mastered'];
      const items: AppleMenuItem[] = statusKeys.map((st) => ({
        label: STATUS_LABELS[st],
        subtitle:
          st === 'all'
            ? `共 ${props.items.length} 道错题`
            : st === 'reviewing'
            ? `${reviewingCount} 道仍需巩固`
            : `${masteredCount} 道已熟练掌握`,
        checked: props.statusFilter === st,
        onSelect: () => callbacks.onStatusFilterChange?.(st),
      }));
      items.push(
        { type: 'separator' },
        {
          label: '打开错题索引笔记',
          subtitle: props.indexNotePath,
          icon: 'file-text',
          onSelect: () => callbacks.onOpenMistakeIndexNote?.(props.indexNotePath),
        }
      );
      if (callbacks.onBackToBank) {
        items.push({
          label: '返回题库选卷',
          subtitle: '浏览四六级历年真题',
          icon: 'arrow-left',
          onSelect: () => callbacks.onBackToBank?.(),
        });
      }
      toggleAppleMenu(moreBtn, items, { align: 'right', minWidth: 240 });
    });

    rightMeta.appendChild(moreBtn);
    topBar.append(leftMeta, rightMeta);
    root.appendChild(topBar);

    // 2. 题型液态玻璃拖拽分段胶囊（iOS 26 真光学水滴）
    const typeNav = el('div', 'ciyu-apple-segmented ciyu-apple-year-seg');
    typeNav.setAttribute('role', 'tablist');
    const typeBtns: HTMLButtonElement[] = [];
    let activeTypeIdx = 0;
    TYPE_OPTIONS.forEach((t, idx) => {
      const active = props.typeFilter === t.id;
      if (active) activeTypeIdx = idx;
      const btn = el(
        'button',
        active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
        t.label
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(active));
      typeBtns.push(btn);
      typeNav.appendChild(btn);
    });
    attachLiquidLens({
      container: typeNav,
      buttons: typeBtns,
      activeIndex: activeTypeIdx,
      cacheKey: 'cet6-mistake-type-filter',
      onSelect: (idx) => {
        const next = TYPE_OPTIONS[idx]?.id;
        if (next && next !== props.typeFilter) callbacks.onTypeFilterChange?.(next);
      },
    });
    root.appendChild(typeNav);

    // 3. 过滤后的错题列表
    const filtered = props.items.filter((item) => {
      if (props.sessionFilter !== 'all' && item.session !== props.sessionFilter) return false;
      if (props.typeFilter !== 'all' && item.questionType !== props.typeFilter) return false;
      if (props.statusFilter !== 'all' && item.status !== props.statusFilter) return false;
      return true;
    });

    if (filtered.length === 0) {
      const empty = el('div', 'ciyu-surface ciyu-state-card');
      const icon = el('div', 'ciyu-state-icon');
      icon.appendChild(createIcon('flag', 'lg'));
      empty.append(
        icon,
        el('h4', 'ciyu-state-title', '当前筛选下暂无错题记录'),
        el(
          'p',
          'ciyu-state-desc',
          '做题或听力自查时点击「加入错题」，或交卷后一键归集即可在此复盘。'
        )
      );
      root.appendChild(empty);
      return;
    }

    const list = el('ul', 'ciyu-surface ciyu-apple-inset-list ciyu-apple-mistake-list');

    for (const item of filtered) {
      const isHighlighted = props.highlightedMistakeBlockId === item.mistakeBlockId;
      const row = el(
        'li',
        isHighlighted
          ? 'ciyu-apple-mistake-row ciyu-block-highlight'
          : 'ciyu-apple-mistake-row'
      );
      row.dataset.mistakeBlockId = item.mistakeBlockId;
      row.id = item.mistakeBlockId;

      const head = el('div', 'ciyu-apple-mistake-head');
      const metaLeft = el('div', 'ciyu-apple-mistake-meta');
      metaLeft.append(
        el(
          'strong',
          'ciyu-apple-mistake-title',
          `${item.session} · ${item.setLabel} · 第 ${item.questionNumber} 题`
        ),
        el('span', 'ciyu-apple-mistake-kind', item.questionTypeLabel)
      );

      const headActions = el('div', 'ciyu-apple-paper-row-actions');
      const backToQBtn = el('button', 'ciyu-apple-text-action');
      backToQBtn.type = 'button';
      backToQBtn.title = `跳回原题：${item.backToQuestionWikiLink}`;
      backToQBtn.append(el('span', undefined, '原题'), createIcon('arrow-up-right', 'sm'));
      backToQBtn.addEventListener('click', () => callbacks.onJumpToOriginalQuestion?.(item));

      const rowMoreBtn = el('button', 'ciyu-apple-row-icon-btn ciyu-apple-row-icon-btn--ghost');
      rowMoreBtn.type = 'button';
      rowMoreBtn.title = '状态 · 备注 · 移除';
      rowMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
      rowMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rowItems: AppleMenuItem[] = [
          {
            label: item.status === 'mastered' ? '重新标记为待复习' : '标记为已掌握',
            subtitle: item.status === 'mastered' ? '移回待复习清单' : '巩固完成后减少干扰',
            icon: 'check-circle-2',
            checked: item.status === 'mastered',
            onSelect: () =>
              callbacks.onToggleMistakeStatus?.(
                item.id,
                item.status === 'mastered' ? 'reviewing' : 'mastered'
              ),
          },
          {
            label: item.note ? '编辑错因备注' : '添加错因备注',
            subtitle: item.note || '记录易错点或干扰项陷阱',
            icon: 'pencil',
            onSelect: () => {
              editingNoteId = item.id;
              render();
            },
          },
          { type: 'separator' },
          {
            label: '移除此条错题',
            subtitle: '从错题本中删除记录',
            icon: 'trash-2',
            destructive: true,
            onSelect: () => callbacks.onRemoveMistake?.(item.id),
          },
        ];
        toggleAppleMenu(rowMoreBtn, rowItems, { align: 'right', minWidth: 224 });
      });

      headActions.append(backToQBtn, rowMoreBtn);
      head.append(metaLeft, headActions);
      row.appendChild(head);

      if (item.stemPreview) {
        row.appendChild(el('p', 'ciyu-apple-mistake-stem ciyu-selectable-prose', item.stemPreview));
      }

      // 精简语义对照行（我选 vs 正解 + 状态轻点切换）
      const compareRow = el('div', 'ciyu-apple-mistake-compare');
      const statusPill = el(
        'button',
        item.status === 'mastered'
          ? 'ciyu-apple-status-dot-pill ciyu-apple-status-dot-pill--ok'
          : 'ciyu-apple-status-dot-pill ciyu-apple-status-dot-pill--warn',
        item.status === 'mastered' ? '已掌握' : '待复习'
      );
      statusPill.type = 'button';
      statusPill.title = '点击切换复习状态';
      statusPill.addEventListener('click', () =>
        callbacks.onToggleMistakeStatus?.(
          item.id,
          item.status === 'mastered' ? 'reviewing' : 'mastered'
        )
      );

      compareRow.append(
        statusPill,
        el('span', 'ciyu-apple-ans-wrong', `我选 ${item.myAnswer}`),
        el('span', 'ciyu-apple-subbar-dot', '·'),
        el('span', 'ciyu-apple-ans-right', `正解 ${item.correctAnswer}`)
      );
      row.appendChild(compareRow);

      // 备注展示与内联编辑
      if (editingNoteId === item.id) {
        const noteForm = el('form', 'ciyu-inline-editor');
        const input = el('input', 'ciyu-input');
        input.type = 'text';
        input.value = item.note;
        input.placeholder = '记录错因，例如：转折连词后才是女士真实意图…';
        const formBtns = el('div', 'ciyu-form-actions');
        const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => {
          editingNoteId = null;
          render();
        });
        const saveBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '保存备注');
        saveBtn.type = 'submit';
        formBtns.append(cancelBtn, saveBtn);
        noteForm.append(input, formBtns);
        noteForm.addEventListener('submit', (e) => {
          e.preventDefault();
          callbacks.onUpdateMistakeNote?.(item.id, input.value.trim());
          editingNoteId = null;
          render();
        });
        row.appendChild(noteForm);
      } else if (item.note) {
        const noteEl = el('p', 'ciyu-apple-mistake-note', item.note);
        noteEl.title = '点击编辑错因备注';
        noteEl.addEventListener('click', () => {
          editingNoteId = item.id;
          render();
        });
        row.appendChild(noteEl);
      }

      list.appendChild(row);
    }

    root.appendChild(list);

    if (
      props.highlightedMistakeBlockId &&
      props.highlightedMistakeBlockId !== lastScrolledMistakeBlock
    ) {
      lastScrolledMistakeBlock = props.highlightedMistakeBlockId;
      window.requestAnimationFrame(() => {
        const target = root.querySelector<HTMLElement>(
          `[data-mistake-block-id="${props.highlightedMistakeBlockId}"]`
        );
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    } else if (!props.highlightedMistakeBlockId) {
      lastScrolledMistakeBlock = null;
    }
  }

  render();

  return {
    element: root,
    update(nextProps) {
      props = nextProps;
      render();
    },
    destroy() {
      root.remove();
    },
  };
}
