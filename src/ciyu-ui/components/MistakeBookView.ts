import { el, scheduleFrame, scrollBehaviorFor } from '../dom';
import { createIcon } from '../icons';
import {
  consumeEscapeEvent,
  hasBlockingOverlay,
  isEditableTarget,
  isFocusInScope,
  isImeComposing,
} from '../keyboard';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import type {
  MistakeBookCallbacks,
  MistakeBookProps,
  MistakeEntryItem,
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

const CAUSE_TAGS_LISTENING: ReadonlyArray<string> = [
  '连读弱读漏听',
  '生词盲区',
  '同义替换未辨',
  '原词重现陷阱',
  '走神漏定位',
];

const CAUSE_TAGS_READING: ReadonlyArray<string> = [
  '长难句拆解失误',
  '生词盲区',
  '同义替换未辨',
  '定位段落偏移',
  '过度推断',
];

function causeTagsFor(type: MistakeQuestionType): ReadonlyArray<string> {
  return type === 'listening' ? CAUSE_TAGS_LISTENING : CAUSE_TAGS_READING;
}

function formatRetestBadge(item: MistakeEntryItem, now: number): { label: string; due: boolean } | null {
  if (item.status === 'mastered') return null;
  const streak = item.retestStreak ?? 0;
  if (!item.retestDue || item.retestDue <= now) {
    return { label: streak > 0 ? `今日待重测 · 连对 ${streak}/2` : '今日待重测', due: true };
  }
  const days = Math.max(1, Math.ceil((item.retestDue - now) / 86_400_000));
  return {
    label: streak > 0 ? `${days} 天后重测 · 连对 ${streak}/2` : `${days} 天后重测`,
    due: false,
  };
}

/**
 * 四、错题本、结构化错因诊断与遮答案间隔重测（Apple Reminders / iOS 26 原生极简）
 */
export function createMistakeBookView(
  initialProps: MistakeBookProps,
  callbacks: MistakeBookCallbacks = {}
): UIComponentHandle<MistakeBookProps> {
  let props = initialProps;
  let editingNoteId: string | null = null;
  let openCausePickerId: string | null = null;
  let activeCauseFilter: string | null = null;
  let onlyDueFilter = false;
  let lastScrolledMistakeBlock: string | null = null;
  let typeLensHandle: LiquidLensHandle | null = null;

  // 遮答案间隔重测会话状态
  let retestActive = false;
  let retestQueueIds: string[] = [];
  let retestIndex = 0;
  let retestPickedKey: string | null = null;
  let retestCorrectCount = 0;
  let retestTotalAttempted = 0;

  const root = el('section', 'ciyu-mistake-view');

  // 持久浏览壳与重测壳分离：点错因/改状态/切「仅看今日」绝不销毁重建 LiquidSegmented 滑块
  const retestHost = el('div', 'ciyu-mistake-retest-host');
  retestHost.hidden = true;
  const browseHost = el('div', 'ciyu-mistake-browse-host');
  const topHost = el('div', 'ciyu-mistake-top-host');
  const typeNav = el('div', 'ciyu-apple-segmented ciyu-apple-year-seg');
  typeNav.setAttribute('role', 'tablist');
  const typeBtns: HTMLButtonElement[] = [];
  TYPE_OPTIONS.forEach((t, idx) => {
    const active = initialProps.typeFilter === t.id;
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
  typeLensHandle = attachLiquidLens({
    container: typeNav,
    buttons: typeBtns,
    activeIndex: Math.max(0, TYPE_OPTIONS.findIndex((t) => t.id === initialProps.typeFilter)),
    cacheKey: 'cet6-mistake-type-filter',
    onSelect: (idx) => {
      const next = TYPE_OPTIONS[idx]?.id;
      if (next && next !== props.typeFilter) callbacks.onTypeFilterChange?.(next);
    },
  });
  const diagHost = el('div', 'ciyu-mistake-diag-host');
  const listHost = el('div', 'ciyu-mistake-list-host');
  browseHost.append(topHost, typeNav, diagHost, listHost);
  root.append(retestHost, browseHost);

  function startRetestSession(): void {
    const now = Date.now();
    const reviewing = props.items.filter((i) => i.status === 'reviewing');
    const dueFirst = reviewing.filter((i) => !i.retestDue || i.retestDue <= now);
    const pool = dueFirst.length > 0 ? dueFirst : reviewing;
    if (pool.length === 0) return;
    // 错题重测采用跨卷交错顺序（高辨析收益），并优先呈现高信心误判与蒙对预警
    const sorted = [...pool].sort((a, b) => {
      const score = (m: MistakeEntryItem) =>
        m.confidenceMismatch === 'high_conf_wrong'
          ? 0
          : m.confidenceMismatch === 'low_conf_lucky'
          ? 1
          : 2;
      return score(a) - score(b);
    });
    retestQueueIds = sorted.map((m) => m.id);
    retestIndex = 0;
    retestPickedKey = null;
    retestCorrectCount = 0;
    retestTotalAttempted = 0;
    retestActive = true;
    render();
  }

  function renderRetestMode(): void {
    const topBar = el('div', 'ciyu-apple-subbar');
    const left = el('div', 'ciyu-apple-subbar-left');
    const exitBtn = el('button', 'ciyu-nav-back-btn');
    exitBtn.type = 'button';
    exitBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, '返回错题本'));
    exitBtn.addEventListener('click', () => {
      retestActive = false;
      retestPickedKey = null;
      render();
    });
    left.append(exitBtn, el('span', 'ciyu-apple-subbar-meta', '遮答案间隔重测'));
    const right = el('div', 'ciyu-apple-subbar-right');
    right.appendChild(
      el(
        'span',
        'ciyu-apple-subbar-meta',
        `${Math.min(retestIndex + 1, retestQueueIds.length)} / ${retestQueueIds.length}`
      )
    );
    topBar.append(left, right);
    retestHost.appendChild(topBar);

    const itemMap = new Map(props.items.map((m) => [m.id, m]));
    const currentId = retestQueueIds[retestIndex];
    const current = currentId ? itemMap.get(currentId) : undefined;

    if (!current) {
      const doneCard = el('div', 'ciyu-surface ciyu-state-card');
      const icon = el('div', 'ciyu-state-icon ciyu-state-icon--success');
      icon.appendChild(createIcon('check', 'lg'));
      doneCard.append(
        icon,
        el('h4', 'ciyu-state-title', '本轮错题间隔重测完成'),
        el(
          'p',
          'ciyu-state-desc',
          `共重测 ${retestTotalAttempted} 题，答对 ${retestCorrectCount} 题；间隔重测日程（1天 → 4天 → 12天）已同步更新。`
        )
      );
      const backBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '返回错题列表');
      backBtn.type = 'button';
      backBtn.addEventListener('click', () => {
        retestActive = false;
        render();
      });
      doneCard.appendChild(backBtn);
      retestHost.appendChild(doneCard);
      return;
    }

    const card = el('article', 'ciyu-surface ciyu-retest-card');
    const head = el('div', 'ciyu-apple-mistake-head');
    const meta = el('div', 'ciyu-apple-mistake-meta');
    meta.append(
      el(
        'strong',
        'ciyu-apple-mistake-title',
        `${current.session} · ${current.setLabel} · 第 ${current.questionNumber} 题`
      ),
      el('span', 'ciyu-apple-mistake-kind', current.questionTypeLabel)
    );
    if (current.confidenceMismatch === 'high_conf_wrong') {
      meta.appendChild(el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--hyper', '高信心误判'));
    } else if (current.confidenceMismatch === 'low_conf_lucky') {
      meta.appendChild(el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--lucky', '蒙对预警'));
    }
    const headTools = el('div', 'ciyu-retest-head-tools');
    if (current.questionType === 'listening' && callbacks.onPlayQuestionAudio) {
      const replayBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
      replayBtn.type = 'button';
      replayBtn.title = '原地重听该题对应的听力片段（快捷键 R）';
      replayBtn.append(
        createIcon('volume-2', 'sm'),
        el('span', undefined, '重听本题'),
        el('kbd', 'ciyu-kbd', 'R')
      );
      replayBtn.addEventListener('click', () => callbacks.onPlayQuestionAudio?.(current));
      headTools.appendChild(replayBtn);
    }
    const openOrigBtn = el('button', 'ciyu-apple-text-action');
    openOrigBtn.type = 'button';
    openOrigBtn.append(el('span', undefined, '原题/音频'), createIcon('arrow-up-right', 'sm'));
    openOrigBtn.addEventListener('click', () => callbacks.onJumpToOriginalQuestion?.(current));
    headTools.appendChild(openOrigBtn);
    head.append(meta, headTools);
    card.appendChild(head);

    card.appendChild(
      el(
        'p',
        'ciyu-retest-prompt',
        current.stemPreview || `请回忆第 ${current.questionNumber} 题并重新作答（已遮蔽历史答案）`
      )
    );

    const optList = el('div', 'ciyu-retest-options');
    const choices =
      Array.isArray(current.options) && current.options.length > 0
        ? current.options
        : ['A', 'B', 'C', 'D'].map((k) => ({ key: k, text: `选项 ${k}` }));

    for (const opt of choices) {
      const answered = retestPickedKey !== null;
      const isPicked = retestPickedKey === opt.key;
      const isRight = opt.key === current.correctAnswer;
      let cls = 'ciyu-retest-opt-btn';
      if (answered && isRight) cls += ' ciyu-retest-opt-btn--correct';
      else if (answered && isPicked && !isRight) cls += ' ciyu-retest-opt-btn--wrong';

      const btn = el('button', cls);
      btn.type = 'button';
      btn.disabled = answered;
      btn.append(
        el('span', 'ciyu-option-key', `${opt.key})`),
        el('span', 'ciyu-retest-opt-text', opt.text)
      );
      btn.addEventListener('click', () => {
        if (retestPickedKey !== null) return;
        retestPickedKey = opt.key;
        const ok = opt.key === current.correctAnswer;
        retestTotalAttempted += 1;
        if (ok) retestCorrectCount += 1;
        callbacks.onRecordMistakeRetest?.(current.id, ok, opt.key);
        render();
      });
      optList.appendChild(btn);
    }
    card.appendChild(optList);

    if (retestPickedKey !== null) {
      const ok = retestPickedKey === current.correctAnswer;
      const feedback = el(
        'div',
        ok ? 'ciyu-retest-feedback ciyu-retest-feedback--ok' : 'ciyu-retest-feedback ciyu-retest-feedback--wrong'
      );
      feedback.append(
        el(
          'strong',
          undefined,
          ok
            ? `✓ 本次重测答对！（原记录：我选 ${current.myAnswer} · 正解 ${current.correctAnswer}）`
            : `✗ 再次选错：你选了 ${retestPickedKey}，正解为 ${current.correctAnswer}（已重置明天重测）`
        )
      );
      if (current.note) {
        feedback.appendChild(el('p', 'ciyu-apple-mistake-note', `备注：${current.note}`));
      }

      // 揭晓后顺手 1-tap 标记错因标签
      if (callbacks.onToggleCauseTag) {
        const tagRow = el('div', 'ciyu-cause-chip-row');
        const activeTags = new Set(current.causeTags ?? []);
        for (const tag of causeTagsFor(current.questionType)) {
          const tBtn = el(
            'button',
            activeTags.has(tag) ? 'ciyu-cause-chip ciyu-cause-chip--active' : 'ciyu-cause-chip',
            tag
          );
          tBtn.type = 'button';
          tBtn.addEventListener('click', () => callbacks.onToggleCauseTag?.(current.id, tag));
          tagRow.appendChild(tBtn);
        }
        feedback.appendChild(tagRow);
      }

      const nextBtn = el(
        'button',
        'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
        retestIndex + 1 < retestQueueIds.length ? '下一题' : '完成本轮重测'
      );
      nextBtn.type = 'button';
      nextBtn.addEventListener('click', () => {
        retestIndex += 1;
        retestPickedKey = null;
        render();
      });
      feedback.appendChild(nextBtn);
      card.appendChild(feedback);
    }

    retestHost.appendChild(card);
  }

  function render(): void {
    if (retestActive) {
      browseHost.hidden = true;
      retestHost.hidden = false;
      retestHost.replaceChildren();
      renderRetestMode();
      return;
    }

    retestHost.hidden = true;
    retestHost.replaceChildren();
    browseHost.hidden = false;
    topHost.replaceChildren();
    diagHost.replaceChildren();
    listHost.replaceChildren();

    const now = Date.now();
    const reviewingItems = props.items.filter((i) => i.status === 'reviewing');
    const reviewingCount = reviewingItems.length;
    const dueRetestCount = reviewingItems.filter((i) => !i.retestDue || i.retestDue <= now).length;
    const masteredCount = props.items.filter((i) => i.status === 'mastered').length;
    const hasDueHero = dueRetestCount > 0 && Boolean(callbacks.onRecordMistakeRetest);

    // 1. 苹果原生无框副顶栏：到期横幅存在时不在顶栏重复放主蓝重测按钮，严格单屏唯一主 CTA
    const topBar = el('div', 'ciyu-apple-subbar');
    const leftMeta = el('div', 'ciyu-apple-subbar-left');
    leftMeta.append(
      el('span', 'ciyu-apple-subbar-meta', `待复习 ${reviewingCount}`),
      el('span', 'ciyu-apple-subbar-dot', '·'),
      el('span', 'ciyu-apple-subbar-meta', `已掌握 ${masteredCount}`)
    );

    const rightMeta = el('div', 'ciyu-apple-subbar-right');

    if (reviewingCount > 0 && !hasDueHero && callbacks.onRecordMistakeRetest) {
      const retestBtn = el(
        'button',
        'ciyu-btn ciyu-btn--primary ciyu-btn--sm ciyu-retest-start-btn',
        '错题重测'
      );
      retestBtn.type = 'button';
      retestBtn.title = '遮蔽历史作答与正解，按 1天 → 4天 → 12天 间隔主动重做';
      retestBtn.addEventListener('click', () => startRetestSession());
      rightMeta.appendChild(retestBtn);
    }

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
    moreBtn.setAttribute('aria-label', '错题筛选与笔记操作');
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
    topHost.appendChild(topBar);

    // 1.5 今日到期错题唯一主 CTA 横幅
    if (hasDueHero) {
      const dueHero = el('div', 'ciyu-surface ciyu-retest-due-hero');
      const heroInfo = el('div', 'ciyu-retest-due-hero-info');
      heroInfo.append(
        el('strong', 'ciyu-retest-due-hero-title', `今日到期 · ${dueRetestCount} 题待攻克`),
        el('span', 'ciyu-retest-due-hero-sub', '优先排布高信心误判与蒙对预警，遮蔽原答案重做，连对 2 次自动掌握')
      );
      const heroActs = el('div', 'ciyu-retest-due-hero-actions');
      const dueOnlyBtn = el(
        'button',
        onlyDueFilter ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        onlyDueFilter ? '查看全部' : `仅看今日 (${dueRetestCount})`
      );
      dueOnlyBtn.type = 'button';
      dueOnlyBtn.addEventListener('click', () => {
        onlyDueFilter = !onlyDueFilter;
        render();
      });
      const goRetestBtn = el(
        'button',
        'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
        `立即重测 (${dueRetestCount})`
      );
      goRetestBtn.type = 'button';
      goRetestBtn.addEventListener('click', () => startRetestSession());
      heroActs.append(dueOnlyBtn, goRetestBtn);
      dueHero.append(heroInfo, heroActs);
      topHost.appendChild(dueHero);
    }

    // 2. 同步持久液态玻璃题型分段胶囊（零销毁重建，杜绝滑块闪跳）
    const activeTypeIdx = Math.max(0, TYPE_OPTIONS.findIndex((t) => t.id === props.typeFilter));
    typeBtns.forEach((btn, idx) => {
      const active = idx === activeTypeIdx;
      btn.classList.toggle('ciyu-apple-seg-btn--active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    typeLensHandle?.setActive(activeTypeIdx);

    // 2.5 高频失分主因诊断条（聚合所有错题的 1-tap 结构化错因标签）
    const causeCounts = new Map<string, number>();
    for (const m of props.items) {
      for (const tag of m.causeTags ?? []) {
        causeCounts.set(tag, (causeCounts.get(tag) ?? 0) + 1);
      }
    }
    if (causeCounts.size > 0) {
      const topCauses = [...causeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const diagBar = el('div', 'ciyu-cause-diag-bar');
      diagBar.appendChild(el('span', 'ciyu-cause-diag-label', '高频错因'));
      for (const [tag, count] of topCauses) {
        const active = activeCauseFilter === tag;
        const chip = el(
          'button',
          active ? 'ciyu-cause-chip ciyu-cause-chip--active' : 'ciyu-cause-chip',
          `${tag} · ${count}`
        );
        chip.type = 'button';
        chip.addEventListener('click', () => {
          activeCauseFilter = active ? null : tag;
          render();
        });
        diagBar.appendChild(chip);
      }
      diagHost.appendChild(diagBar);
    }

    // 3. 过滤后的错题列表
    const filtered = props.items.filter((item) => {
      if (props.sessionFilter !== 'all' && item.session !== props.sessionFilter) return false;
      if (props.typeFilter !== 'all' && item.questionType !== props.typeFilter) return false;
      if (props.statusFilter !== 'all' && item.status !== props.statusFilter) return false;
      if (activeCauseFilter && !(item.causeTags ?? []).includes(activeCauseFilter)) return false;
      if (onlyDueFilter && (item.status !== 'reviewing' || (item.retestDue && item.retestDue > now))) return false;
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
      listHost.appendChild(empty);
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
      if (item.confidenceMismatch === 'high_conf_wrong') {
        metaLeft.appendChild(el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--hyper', '高信心误判'));
      } else if (item.confidenceMismatch === 'low_conf_lucky') {
        metaLeft.appendChild(el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--lucky', '蒙对预警'));
      }

      const headActions = el('div', 'ciyu-apple-paper-row-actions');
      const backToQBtn = el('button', 'ciyu-apple-text-action');
      backToQBtn.type = 'button';
      backToQBtn.title = `跳回原题：${item.backToQuestionWikiLink}`;
      backToQBtn.append(el('span', undefined, '原题'), createIcon('arrow-up-right', 'sm'));
      backToQBtn.addEventListener('click', () => callbacks.onJumpToOriginalQuestion?.(item));

      const rowMoreBtn = el('button', 'ciyu-apple-row-icon-btn ciyu-apple-row-icon-btn--ghost');
      rowMoreBtn.type = 'button';
      rowMoreBtn.title = '状态 · 错因标签 · 备注 · 移除';
      rowMoreBtn.setAttribute('aria-label', `第 ${item.questionNumber} 题更多操作`);
      rowMoreBtn.setAttribute('aria-haspopup', 'menu');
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
            label: openCausePickerId === item.id ? '收起错因标签' : '标错因标签（1-tap）',
            subtitle: (item.causeTags ?? []).join(' / ') || '定位连读漏听、同义替换或长难句等断点',
            icon: 'sparkles',
            onSelect: () => {
              openCausePickerId = openCausePickerId === item.id ? null : item.id;
              render();
            },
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
        toggleAppleMenu(rowMoreBtn, rowItems, { align: 'right', minWidth: 236 });
      });

      headActions.append(backToQBtn, rowMoreBtn);
      head.append(metaLeft, headActions);
      row.appendChild(head);

      if (item.stemPreview) {
        row.appendChild(el('p', 'ciyu-apple-mistake-stem ciyu-selectable-prose', item.stemPreview));
      }

      // 精简语义对照行（我选 vs 正解 + 状态轻点切换 + 重测日程徽章）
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

      const retestInfo = formatRetestBadge(item, now);
      if (retestInfo) {
        compareRow.appendChild(
          el(
            'span',
            retestInfo.due ? 'ciyu-retest-due-badge ciyu-retest-due-badge--due' : 'ciyu-retest-due-badge',
            retestInfo.label
          )
        );
      }

      if (callbacks.onToggleCauseTag) {
        const tagToggle = el(
          'button',
          openCausePickerId === item.id ? 'ciyu-cause-trigger ciyu-cause-trigger--open' : 'ciyu-cause-trigger',
          '错因'
        );
        tagToggle.type = 'button';
        tagToggle.addEventListener('click', () => {
          openCausePickerId = openCausePickerId === item.id ? null : item.id;
          render();
        });
        compareRow.appendChild(tagToggle);
      }
      row.appendChild(compareRow);

      // 已选错因标签展示（或展开 1-tap 选择器）
      const activeTags = new Set(item.causeTags ?? []);
      if (openCausePickerId === item.id && callbacks.onToggleCauseTag) {
        const picker = el('div', 'ciyu-cause-chip-row');
        for (const tag of causeTagsFor(item.questionType)) {
          const btn = el(
            'button',
            activeTags.has(tag) ? 'ciyu-cause-chip ciyu-cause-chip--active' : 'ciyu-cause-chip',
            tag
          );
          btn.type = 'button';
          btn.addEventListener('click', () => callbacks.onToggleCauseTag?.(item.id, tag));
          picker.appendChild(btn);
        }
        row.appendChild(picker);
      } else if (activeTags.size > 0) {
        const selectedRow = el('div', 'ciyu-cause-chip-row');
        for (const tag of activeTags) {
          const badge = el('button', 'ciyu-cause-chip ciyu-cause-chip--active', tag);
          badge.type = 'button';
          badge.title = '点击展开/调整错因标签';
          badge.addEventListener('click', () => {
            openCausePickerId = item.id;
            render();
          });
          selectedRow.appendChild(badge);
        }
        row.appendChild(selectedRow);
      }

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

    listHost.appendChild(list);

    if (
      props.highlightedMistakeBlockId &&
      props.highlightedMistakeBlockId !== lastScrolledMistakeBlock
    ) {
      lastScrolledMistakeBlock = props.highlightedMistakeBlockId;
      scheduleFrame(root, () => {
        const target = root.querySelector<HTMLElement>(
          `[data-mistake-block-id="${props.highlightedMistakeBlockId}"]`
        );
        target?.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'center' });
      });
    } else if (!props.highlightedMistakeBlockId) {
      lastScrolledMistakeBlock = null;
    }
  }

  const onRetestKeydown = (e: KeyboardEvent) => {
    if (!retestActive || isImeComposing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!root.isConnected || root.hidden) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const doc = root.ownerDocument;
    if (hasBlockingOverlay(doc)) return;
    const activeEl = doc?.activeElement as HTMLElement | null;
    if (isEditableTarget(activeEl)) return;
    if (!isFocusInScope(root, activeEl, { allowBodyFallback: true, allowPeerCiyu: true })) return;
    if (e.key === 'Escape') {
      consumeEscapeEvent(e);
      retestActive = false;
      retestPickedKey = null;
      render();
      return;
    }
    const currentId = retestQueueIds[retestIndex];
    const current = currentId ? props.items.find((m) => m.id === currentId) : undefined;
    if (!current) return;
    if ((e.key === 'r' || e.key === 'R') && current.questionType === 'listening' && callbacks.onPlayQuestionAudio) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      callbacks.onPlayQuestionAudio(current);
      return;
    }
    if (retestPickedKey === null) {
      const keyMap: Record<string, string> = {
        a: 'A', b: 'B', c: 'C', d: 'D',
        '1': 'A', '2': 'B', '3': 'C', '4': 'D',
      };
      const picked = keyMap[e.key.toLowerCase()];
      if (picked) {
        const choices =
          Array.isArray(current.options) && current.options.length > 0
            ? current.options
            : ['A', 'B', 'C', 'D'].map((k) => ({ key: k, text: `选项 ${k}` }));
        if (choices.some((o) => o.key === picked)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          retestPickedKey = picked;
          const ok = picked === current.correctAnswer;
          retestTotalAttempted += 1;
          if (ok) retestCorrectCount += 1;
          callbacks.onRecordMistakeRetest?.(current.id, ok, picked);
          render();
        }
      }
      return;
    }
    if (e.key === 'Enter' || e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      retestIndex += 1;
      retestPickedKey = null;
      render();
    }
  };
  const retestKeyDoc = root.ownerDocument;
  retestKeyDoc?.addEventListener('keydown', onRetestKeydown, true);

  render();

  return {
    element: root,
    update(nextProps) {
      props = nextProps;
      render();
    },
    destroy() {
      retestKeyDoc?.removeEventListener('keydown', onRetestKeydown, true);
      typeLensHandle?.destroy?.();
      typeLensHandle = null;
      root.remove();
    },
  };
}
