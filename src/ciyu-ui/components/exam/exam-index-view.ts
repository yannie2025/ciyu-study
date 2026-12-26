import { el } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import { attachLiquidLens, type LiquidLensHandle } from '../LiquidSegmented';
import { audioTag, statusTag } from './exam-helpers';
import type {
  ExamIndexFilter,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
} from '../../types';

export interface ExamIndexRenderParams {
  root: HTMLElement;
  host: HTMLElement;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  searchCapsule: HTMLElement;
  searchInput: HTMLInputElement;
  registerFilterLens?: (lens: LiquidLensHandle) => void;
}

export function renderExamIndexView(params: ExamIndexRenderParams): void {
  const { root, host, props, callbacks, searchCapsule, searchInput } = params;
  const allPapers = props.sessions.flatMap((s) => s.papers);
  const importedCount = allPapers.filter((p) => p.status === 'downloaded').length;

  // 苹果无框副顶栏：已导入进度 + ⓘ 套卷说明轻展开 + 右侧「•••」UIMenu
  const topBar = el('div', 'ciyu-apple-subbar');
  const leftMeta = el('div', 'ciyu-apple-subbar-left');
  leftMeta.appendChild(
    el('span', 'ciyu-apple-subbar-meta', `已导入 ${importedCount} / ${allPapers.length} 套真题`)
  );

  const noticeToggleBtn = el('button', 'ciyu-index-notice-btn');
  noticeToggleBtn.type = 'button';
  noticeToggleBtn.title = '套卷编号说明';
  noticeToggleBtn.setAttribute('aria-label', '查看套卷编号说明');
  noticeToggleBtn.setAttribute('aria-expanded', 'false');
  noticeToggleBtn.appendChild(createIcon('alert-circle', 'sm'));
  leftMeta.appendChild(noticeToggleBtn);

  const indexNotice = el('div', 'ciyu-exam-bank-notice ciyu-exam-bank-notice--collapsible');
  indexNotice.setAttribute('role', 'note');
  indexNotice.hidden = true;
  const indexNoticeText = el('p', 'ciyu-exam-bank-notice-text');
  indexNoticeText.append(
    el('strong', 'ciyu-exam-bank-notice-title', '套卷编号说明：'),
    document.createTextNode(
      '四六级考场原卷无官方套次号，不同纸质真题册的“第 1/2/3 套”编号可能与本库略有差异，刷题对照请以文章首句或主题为准。'
    )
  );
  indexNotice.appendChild(indexNoticeText);
  noticeToggleBtn.addEventListener('click', () => {
    const nextOpen = indexNotice.hidden;
    indexNotice.hidden = !nextOpen;
    noticeToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    noticeToggleBtn.classList.toggle('ciyu-index-notice-btn--active', nextOpen);
  });

  const rightMeta = el('div', 'ciyu-apple-subbar-right');
  const idxMoreBtn = el('button', 'ciyu-apple-circle-btn');
  idxMoreBtn.type = 'button';
  idxMoreBtn.title = '索引笔记 · 错题本';
  idxMoreBtn.setAttribute('aria-label', '更多真题索引操作');
  idxMoreBtn.setAttribute('aria-haspopup', 'menu');
  idxMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
  idxMoreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const menuItems: AppleMenuItem[] = [];
    if (props.indexNotePath) {
      menuItems.push({
        label: '打开真题索引笔记',
        subtitle: props.indexNotePath,
        icon: 'file-text',
        onSelect: () => callbacks.onOpenIndexNote?.(props.indexNotePath!),
      });
    }
    if (callbacks.onOpenMistakeBook) {
      menuItems.push({
        label: '打开错题本',
        subtitle: '查看与复盘全部已收集错题',
        icon: 'flag',
        onSelect: () => callbacks.onOpenMistakeBook?.(),
      });
    }
    if (callbacks.onBackToBank) {
      menuItems.push({
        label: '返回题库选卷',
        subtitle: '下载或管理更多历年真题',
        icon: 'arrow-left',
        onSelect: () => callbacks.onBackToBank?.(),
      });
    }
    if (menuItems.length > 0) {
      toggleAppleMenu(idxMoreBtn, menuItems, { align: 'right', minWidth: 244 });
    }
  });
  rightMeta.appendChild(idxMoreBtn);
  topBar.append(leftMeta, rightMeta);
  host.append(topBar, indexNotice);

  const filterBar = el('div', 'ciyu-index-filter-bar');
  const filterNav = el('div', 'ciyu-apple-segmented');
  filterNav.setAttribute('role', 'tablist');
  const filters: Array<{ id: ExamIndexFilter; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'downloaded', label: '已导入' },
    { id: 'with_audio', label: '含听力' },
    { id: 'pending', label: '未导入' },
  ];
  const filterBtns: HTMLButtonElement[] = [];
  let activeFilterIdx = 0;
  filters.forEach((f, idx) => {
    const active = props.filter === f.id;
    if (active) activeFilterIdx = idx;
    const btn = el(
      'button',
      active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      f.label
    );
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(active));
    filterBtns.push(btn);
    filterNav.appendChild(btn);
  });
  const filterLens = attachLiquidLens({
    container: filterNav,
    buttons: filterBtns,
    activeIndex: activeFilterIdx,
    cacheKey: 'cet6-index-filter',
    onSelect: (idx) => {
      const next = filters[idx]?.id;
      if (next && next !== props.filter) callbacks.onFilterChange?.(next);
    },
  });
  params.registerFilterLens?.(filterLens);

  if (root.ownerDocument.activeElement !== searchInput && searchInput.value !== props.searchQuery) {
    searchInput.value = props.searchQuery;
  }
  filterBar.append(filterNav, searchCapsule);
  host.appendChild(filterBar);

  // Things 3 / Apple Books 式「继续上次练习」全页唯一主焦点卡（仅在全部未搜索态展示）
  const lp = props.lastPractice;
  const lpPaper = lp ? allPapers.find((p) => p.id === lp.paperId && p.status === 'downloaded') : null;
  if (lp && lpPaper && props.filter === 'all' && !props.searchQuery.trim()) {
    const hero = el('section', 'ciyu-continue-hero');
    const heroLeft = el('div', 'ciyu-continue-hero-main');
    heroLeft.append(
      el('div', 'ciyu-continue-hero-kicker', '继续上次练习'),
      el('div', 'ciyu-continue-hero-title', `${lpPaper.session} · 第 ${lpPaper.setNumber} 套`)
    );
    const hasCount = typeof lp.answeredCount === 'number' && typeof lp.totalCount === 'number' && lp.totalCount > 0;
    const pct = hasCount ? Math.min(100, Math.round((lp.answeredCount! / lp.totalCount!) * 100)) : 0;
    const subParts: string[] = [];
    if (lp.sectionLabel) subParts.push(lp.sectionLabel);
    if (hasCount) subParts.push(`已完成 ${lp.answeredCount} / ${lp.totalCount} 题（${pct}%）`);
    if (subParts.length > 0) {
      heroLeft.appendChild(el('div', 'ciyu-continue-hero-sub', subParts.join(' · ')));
    }
    if (hasCount) {
      const progTrack = el('div', 'ciyu-continue-progress');
      const progFill = el('div', 'ciyu-continue-progress-fill');
      progFill.style.width = `${Math.max(4, pct)}%`;
      progTrack.appendChild(progFill);
      heroLeft.appendChild(progTrack);
    }

    const heroActions = el('div', 'ciyu-continue-hero-actions');
    const primaryBtn = el('button', 'ciyu-continue-primary-btn');
    primaryBtn.type = 'button';
    primaryBtn.append(
      createIcon(lp.mode === 'listening' ? 'headphones' : 'book-open', 'sm'),
      el('span', undefined, lp.mode === 'listening' ? '继续精听' : '继续做题')
    );
    primaryBtn.addEventListener('click', () => {
      if (lp.mode === 'listening') callbacks.onOpenPaperListening?.(lpPaper.id);
      else callbacks.onSelectPaper?.(lpPaper.id);
    });

    const secondaryBtn = el(
      'button',
      'ciyu-continue-secondary-btn',
      lp.mode === 'listening' ? '看原卷' : '去精听'
    );
    secondaryBtn.type = 'button';
    secondaryBtn.addEventListener('click', () => {
      if (lp.mode === 'listening') callbacks.onSelectPaper?.(lpPaper.id);
      else callbacks.onOpenPaperListening?.(lpPaper.id);
    });
    heroActions.append(primaryBtn, secondaryBtn);
    hero.append(heroLeft, heroActions);
    host.appendChild(hero);
  }

  const q = (props.searchQuery ?? '').trim().toLowerCase();
  const filtered = allPapers.filter((p) => {
    if (props.filter === 'downloaded' && p.status !== 'downloaded') return false;
    if (
      props.filter === 'with_audio' &&
      p.audioStatus !== 'local_ready' &&
      p.audioStatus !== 'link_only'
    ) {
      return false;
    }
    if (props.filter === 'pending' && p.status === 'downloaded') return false;
    if (q && !`${p.session} 第 ${p.setNumber} 套 ${p.title}`.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    const emptyCard = el('div', 'ciyu-surface ciyu-state-card');
    emptyCard.append(
      el(
        'h4',
        'ciyu-state-title',
        q ? `未找到包含「${(props.searchQuery ?? '').trim()}」的真题` : '当前筛选下暂无真题'
      ),
      el(
        'p',
        'ciyu-state-desc',
        q
          ? '请尝试更换年份或卷次关键词，或重置筛选查看全部历年真题。'
          : '可切换「全部」浏览全部历年真题，或返回题库批量导入新套卷。'
      )
    );
    if (props.filter !== 'all' || Boolean(q)) {
      const resetBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '查看全部真题');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => {
        searchInput.value = '';
        if (q) callbacks.onSearchChange?.('');
        if (props.filter !== 'all') callbacks.onFilterChange?.('all');
      });
      emptyCard.appendChild(resetBtn);
    }
    host.appendChild(emptyCard);
    return;
  }

  // 按年份拆成 Apple Inset Grouped 分组卡，提升扫视节奏
  const yearGroups = new Map<string, typeof filtered>();
  for (const paper of filtered) {
    const yearMatch = paper.session.match(/^(\d{4})/);
    const yearKey = yearMatch ? `${yearMatch[1]} 年` : '其他真题';
    const list = yearGroups.get(yearKey);
    if (list) list.push(paper);
    else yearGroups.set(yearKey, [paper]);
  }

  for (const [yearLabel, papersInYear] of yearGroups) {
    const yearSection = el('section', 'ciyu-apple-year-section');
    const readyInYear = papersInYear.filter((p) => p.status === 'downloaded').length;
    const yearHead = el('div', 'ciyu-apple-year-head');
    yearHead.append(
      el('span', 'ciyu-apple-year-title', yearLabel),
      el('span', 'ciyu-apple-year-count', `${readyInYear} / ${papersInYear.length} 已就绪`)
    );
    yearSection.appendChild(yearHead);

    const table = el('ul', 'ciyu-surface ciyu-apple-inset-list');
    table.setAttribute('role', 'list');

    for (const paper of papersInYear) {
      const canOpenRow = paper.status === 'downloaded';
      const row = el(
        'li',
        canOpenRow ? 'ciyu-apple-paper-row ciyu-apple-paper-row--clickable' : 'ciyu-apple-paper-row'
      );
      row.setAttribute('role', 'listitem');
      if (canOpenRow) {
        row.title = `点击打开「${paper.title}」`;
        row.addEventListener('click', (ev) => {
          if ((ev.target as HTMLElement | null)?.closest('button, input, label')) return;
          callbacks.onSelectPaper?.(paper.id);
        });
      }

      const main = el('div', 'ciyu-apple-paper-row-text');
      main.appendChild(
        el('span', 'ciyu-apple-paper-row-title', `${paper.session} · 第 ${paper.setNumber} 套`)
      );
      const st = statusTag(paper.status);
      const au = audioTag(paper.audioStatus);
      const subClass =
        paper.status === 'error'
          ? 'ciyu-apple-paper-row-sub ciyu-apple-paper-row-sub--error'
          : 'ciyu-apple-paper-row-sub';
      main.appendChild(
        el(
          'span',
          subClass,
          paper.status === 'error' ? `● ${st.label} · ${au.label}` : `${st.label} · ${au.label}`
        )
      );

      const actions = el('div', 'ciyu-apple-paper-row-actions');
      if (paper.status === 'downloaded') {
        const readBtn = el(
          'button',
          lpPaper ? 'ciyu-apple-row-pill ciyu-apple-row-pill--quiet' : 'ciyu-apple-row-pill',
          '原卷'
        );
        readBtn.type = 'button';
        readBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onSelectPaper?.(paper.id);
        });

        const listenBtn = el('button', 'ciyu-apple-row-icon-btn');
        listenBtn.type = 'button';
        listenBtn.title = '逐段精听与原文对照';
        listenBtn.setAttribute('aria-label', `精听 ${paper.title}`);
        listenBtn.appendChild(createIcon('headphones', 'sm'));
        listenBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onOpenPaperListening?.(paper.id);
        });

        actions.append(readBtn, listenBtn);

        if (paper.notePath) {
          const noteBtn = el('button', 'ciyu-apple-row-icon-btn ciyu-apple-row-icon-btn--ghost');
          noteBtn.type = 'button';
          noteBtn.title = '打开 Markdown 笔记';
          noteBtn.setAttribute('aria-label', `打开 ${paper.title} 笔记`);
          noteBtn.appendChild(createIcon('file-text', 'sm'));
          noteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onOpenLocalNote?.(paper.notePath!);
          });
          actions.appendChild(noteBtn);
        }
      } else {
        const dlBtn = el('button', 'ciyu-apple-row-pill ciyu-apple-row-pill--muted', '去导入');
        dlBtn.type = 'button';
        dlBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (callbacks.onBackToBank) callbacks.onBackToBank();
          else callbacks.onOpenBatchDownloadModal?.();
        });
        actions.appendChild(dlBtn);
      }

      row.append(main, actions);
      table.appendChild(row);
    }

    yearSection.appendChild(table);
    host.appendChild(yearSection);
  }
}
