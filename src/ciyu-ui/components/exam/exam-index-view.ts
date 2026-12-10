import { el } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import { attachLiquidLens } from '../LiquidSegmented';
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
}

export function renderExamIndexView(params: ExamIndexRenderParams): void {
  const { root, host, props, callbacks, searchCapsule, searchInput } = params;
  const allPapers = props.sessions.flatMap((s) => s.papers);
  const importedCount = allPapers.filter((p) => p.status === 'downloaded').length;

  const indexNotice = el('div', 'ciyu-exam-bank-notice');
  indexNotice.setAttribute('role', 'note');
  const indexNoticeIcon = createIcon('alert-circle', 'sm');
  indexNoticeIcon.classList.add('ciyu-exam-bank-notice-icon');
  const indexNoticeText = el('p', 'ciyu-exam-bank-notice-text');
  indexNoticeText.append(
    el('strong', 'ciyu-exam-bank-notice-title', '套卷编号说明：'),
    document.createTextNode(
      '四六级考场原卷无官方套次号，不同纸质真题册的“第 1/2/3 套”编号可能与本库略有差异，刷题对照请以文章首句或主题为准。'
    )
  );
  indexNotice.append(indexNoticeIcon, indexNoticeText);
  host.appendChild(indexNotice);

  // 苹果无框副顶栏：已导入进度 + 右侧「•••」UIMenu
  const topBar = el('div', 'ciyu-apple-subbar');
  const leftMeta = el('div', 'ciyu-apple-subbar-left');
  leftMeta.appendChild(
    el('span', 'ciyu-apple-subbar-meta', `已导入 ${importedCount} / ${allPapers.length} 套真题`)
  );

  const rightMeta = el('div', 'ciyu-apple-subbar-right');
  const idxMoreBtn = el('button', 'ciyu-apple-circle-btn');
  idxMoreBtn.type = 'button';
  idxMoreBtn.title = '索引笔记 · 错题本';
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
  host.appendChild(topBar);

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
  attachLiquidLens({
    container: filterNav,
    buttons: filterBtns,
    activeIndex: activeFilterIdx,
    cacheKey: 'cet6-index-filter',
    onSelect: (idx) => {
      const next = filters[idx]?.id;
      if (next && next !== props.filter) callbacks.onFilterChange?.(next);
    },
  });

  if (root.ownerDocument.activeElement !== searchInput && searchInput.value !== props.searchQuery) {
    searchInput.value = props.searchQuery;
  }
  filterBar.append(filterNav, searchCapsule);
  host.appendChild(filterBar);

  const table = el('ul', 'ciyu-surface ciyu-apple-inset-list');
  table.setAttribute('role', 'list');

  const q = props.searchQuery.trim().toLowerCase();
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

  for (const paper of filtered) {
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
    main.appendChild(
      el('span', 'ciyu-apple-paper-row-sub', `${st.label} · ${au.label}`)
    );

    const actions = el('div', 'ciyu-apple-paper-row-actions');
    if (paper.status === 'downloaded') {
      const readBtn = el('button', 'ciyu-apple-row-pill', '原卷');
      readBtn.type = 'button';
      readBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onSelectPaper?.(paper.id);
      });

      const listenBtn = el('button', 'ciyu-apple-row-icon-btn');
      listenBtn.type = 'button';
      listenBtn.title = '逐段精听与原文对照';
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
        noteBtn.appendChild(createIcon('file-text', 'sm'));
        noteBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onOpenLocalNote?.(paper.notePath!);
        });
        actions.appendChild(noteBtn);
      }
    } else {
      const dlBtn = el('button', 'ciyu-apple-row-pill', '去导入');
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

  host.appendChild(table);
}
