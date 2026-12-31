import { applyCssProps, el, formatPhonetic, runAsync, scheduleFrame, scrollBehaviorFor } from '../dom';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { createIcon } from '../icons';
import { buildRetentionTrendCard } from './RetentionTrendCard';
import {
  applyStudyTypographyVars,
  buildDocExchangePanel,
  buildTypographyPanel,
  resolveUiTypography,
} from './StudyToolsBar';
import type {
  ArchiveViewCallbacks,
  ArchiveViewProps,
  UIComponentHandle,
} from '../types';

const ARCHIVE_POS_MAP: Record<string, string> = {
  名词: 'n.',
  可数名词: 'n.',
  不可数名词: 'n.',
  动词: 'v.',
  及物动词: 'vt.',
  不及物动词: 'vi.',
  形容词: 'adj.',
  副词: 'adv.',
  介词: 'prep.',
  连词: 'conj.',
  代词: 'pron.',
  短语: 'phr.',
  词组: 'phr.',
  noun: 'n.',
  verb: 'v.',
  adjective: 'adj.',
  adverb: 'adv.',
  phrase: 'phr.',
};

function formatArchivePos(rawPos: string | undefined, isMultiWordPhrase: boolean): string {
  if (isMultiWordPhrase) return 'phr.';
  const s = (rawPos ?? '').trim();
  if (!s) return '';
  return ARCHIVE_POS_MAP[s] ?? ARCHIVE_POS_MAP[s.toLowerCase()] ?? s;
}

function splitMetaInput(raw: string): string[] {
  return raw
    .split(/[；;\n\r]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeMetaKey(raw: string): string {
  const text = raw.trim();
  if (!text) return '';
  const head = text.split(/\s*(?:[—–|]|:\s|：\s?)\s*|\s+-\s+|[（(]/u)[0]?.trim() || text;
  return head.toLowerCase();
}

function parseMorphemeChip(raw: string): { label: string; meaningZh: string } {
  const text = raw.trim();
  const dashMatch = text.match(/^(.+?)\s*(?:[—–|]|:\s|：\s?|\s+-\s+)\s*(.+)$/u);
  if (dashMatch) {
    return { label: dashMatch[1].trim(), meaningZh: dashMatch[2].trim() };
  }
  const parenMatch = text.match(/^([^（(]+?)\s*[（(]([^）)]+)[）)]$/u);
  if (parenMatch) {
    return { label: parenMatch[1].trim(), meaningZh: parenMatch[2].trim() };
  }
  return { label: text, meaningZh: '' };
}

function localIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildHeatmapDays(groups: ArchiveViewProps['groups']): {
  days: Array<{ date: string; count: number; level: number; isToday: boolean }>;
  streak: number;
  total28: number;
} {
  const countByDate = new Map<string, number>();
  for (const g of groups) {
    if (g.date) countByDate.set(g.date, (countByDate.get(g.date) ?? 0) + g.entries.length);
  }
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const todayStr = localIsoDate(now);
  const days: Array<{ date: string; count: number; level: number; isToday: boolean }> = [];
  let total28 = 0;

  for (let i = 27; i >= 0; i--) {
    const dt = new Date(now.getTime() - i * 86_400_000);
    const iso = localIsoDate(dt);
    const count = countByDate.get(iso) ?? 0;
    total28 += count;
    const level = count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 10 ? 3 : 4;
    days.push({ date: iso, count, level, isToday: iso === todayStr });
  }

  let streak = 0;
  for (let offset = 0; offset < 365; offset++) {
    const dt = new Date(now.getTime() - offset * 86_400_000);
    const iso = localIsoDate(dt);
    if ((countByDate.get(iso) ?? 0) > 0) {
      streak++;
    } else if (offset === 0) {
      // 今天尚未查词时，允许从昨天起算连续天数
      continue;
    } else {
      break;
    }
  }

  return { days, streak, total28 };
}

/**
 * 视图 5：「每日归档」
 * - 按日期分组，每个单词独立成块清晰区分；
 * - 支持每个词块原地自主添加/编辑「词根词缀」与「派生词」并同步写回归档 Markdown 笔记；
 * - 支持一键定位到 Obsidian 每日归档笔记中的对应词块。
 */
export function createArchiveView(
  initialProps: ArchiveViewProps,
  callbacks: ArchiveViewCallbacks = {}
): UIComponentHandle<ArchiveViewProps> {
  let props = initialProps;
  let editingEntryId: string | null = null;
  let savingEntryId: string | null = null;
  let confirmingDeleteId: string | null = null;
  let deletingEntryId: string | null = null;
  let activeToolDrawer: null | 'typo' | 'doc' = null;
  let archiveSearchQuery = '';
  let draftRootsText = '';
  let draftDerivsText = '';
  let suggestAbort: AbortController | null = null;
  let suggestState: {
    entryId: string;
    status: 'idle' | 'loading' | 'ready' | 'error';
    sourceLabel: string;
    roots: string[];
    derivatives: string[];
    errorMessage?: string;
  } = { entryId: '', status: 'idle', sourceLabel: '', roots: [], derivatives: [] };

  function closeEditor(): void {
    suggestAbort?.abort();
    suggestAbort = null;
    editingEntryId = null;
    draftRootsText = '';
    draftDerivsText = '';
    suggestState = { entryId: '', status: 'idle', sourceLabel: '', roots: [], derivatives: [] };
  }

  function loadEntrySuggestions(entryId: string, term: string, forceRefresh = false): void {
    if (!callbacks.onSuggestEntryMorphemes) return;
    suggestAbort?.abort();
    const ctrl = new AbortController();
    suggestAbort = ctrl;
    suggestState = {
      entryId,
      status: 'loading',
      sourceLabel: '',
      roots: forceRefresh ? [] : suggestState.entryId === entryId ? suggestState.roots : [],
      derivatives: forceRefresh ? [] : suggestState.entryId === entryId ? suggestState.derivatives : [],
    };
    renderContent();
    void callbacks
      .onSuggestEntryMorphemes(term, {
        forceRefresh,
        signal: ctrl.signal,
        onPartial: (partial) => {
          if (ctrl.signal.aborted || editingEntryId !== entryId) return;
          suggestState = {
            entryId,
            status: 'ready',
            sourceLabel: partial.sourceLabel || '离线词库构词分析',
            roots: partial.roots || [],
            derivatives: partial.derivatives || [],
          };
          renderContent();
        },
      })
      .then((res) => {
        if (ctrl.signal.aborted || editingEntryId !== entryId) return;
        suggestState = {
          entryId,
          status: 'ready',
          sourceLabel: res.sourceLabel || '',
          roots: res.roots || [],
          derivatives: res.derivatives || [],
        };
        renderContent();
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted || editingEntryId !== entryId) return;
        suggestState = {
          entryId,
          status: 'error',
          sourceLabel: '',
          roots: suggestState.entryId === entryId ? suggestState.roots : [],
          derivatives: suggestState.entryId === entryId ? suggestState.derivatives : [],
          errorMessage: err instanceof Error ? err.message : '解析失败，可手动输入或点击重析。',
        };
        renderContent();
      });
  }

  let insightExpanded = false;
  let visibleGroupLimit = 10;
  let loadMoreObserver: IntersectionObserver | null = null;
  let searchDebounceTimer: number | null = null;
  let searchWindow: Window | null = null;

  const root = el('section', 'ciyu-archive-view');

  // 持久胶囊搜索框（过滤日期组与词块时不丢失输入焦点）
  const searchWrap = el('div', 'ciyu-glass ciyu-glass-refract ciyu-search-capsule ciyu-archive-search-capsule');
  searchWrap.setAttribute('role', 'search');
  const sIcon = createIcon('search', 'sm');
  sIcon.classList.add('ciyu-search-icon');
  const searchInput = el('input', 'ciyu-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索归档单词、释义、词根或日期…';
  const searchClearBtn = el('button', 'ciyu-icon-btn');
  searchClearBtn.type = 'button';
  searchClearBtn.title = '清除搜索';
  searchClearBtn.setAttribute('aria-label', '清除搜索');
  searchClearBtn.appendChild(createIcon('x', 'sm'));
  searchClearBtn.hidden = true;
  searchClearBtn.addEventListener('click', () => {
    if (searchDebounceTimer !== null) {
      searchWindow?.clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    archiveSearchQuery = '';
    visibleGroupLimit = 10;
    searchInput.value = '';
    searchClearBtn.hidden = true;
    renderContent();
    searchInput.focus();
  });
  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    searchClearBtn.hidden = val.length === 0;
    if (searchDebounceTimer !== null) searchWindow?.clearTimeout(searchDebounceTimer);
    searchWindow = searchInput.ownerDocument?.defaultView ?? window;
    searchDebounceTimer = searchWindow.setTimeout(() => {
      searchDebounceTimer = null;
      searchWindow = null;
      archiveSearchQuery = val;
      visibleGroupLimit = 10;
      renderContent();
    }, 120);
  });
  searchWrap.append(sIcon, searchInput, searchClearBtn);

  const topHost = el('div', 'ciyu-archive-top-host');
  const searchHost = el('div', 'ciyu-archive-search-host');
  searchHost.appendChild(searchWrap);
  const contentHost = el('div', 'ciyu-archive-content-host');
  root.append(topHost, searchHost, contentHost);

  function disarmAllDeleteConfirm(): void {
    confirmingDeleteId = null;
    root.querySelectorAll<HTMLButtonElement>('.ciyu-archive-del-btn.ciyu-icon-btn--armed').forEach((btn) => {
      btn.classList.remove('ciyu-icon-btn--armed');
      btn.setAttribute('aria-pressed', 'false');
      const term = btn.dataset.term || '';
      btn.title = term ? `删除「${term}」词块（连点两次直接删除）` : '删除词块';
    });
    root.querySelectorAll<HTMLElement>('.ciyu-archive-confirm-bar').forEach((bar) => {
      bar.hidden = true;
    });
    root.querySelectorAll<HTMLElement>('.ciyu-archive-word-block.ciyu-actions-pinned').forEach((block) => {
      if (block.dataset.pinBase !== 'true') {
        block.classList.remove('ciyu-actions-pinned');
      }
    });
  }

  let drawerCleanup: (() => void) | null = null;

  function toggleDocDrawer(): void {
    activeToolDrawer = activeToolDrawer === 'doc' ? null : 'doc';
    render();
    const target = activeToolDrawer ? '.ciyu-study-tool-drawer' : 'button[aria-label="归档工具菜单"]';
    topHost.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }

  function render(): void {
    const keepDocFocus = topHost.querySelector('.ciyu-study-tool-drawer')?.contains(root.ownerDocument.activeElement);
    applyStudyTypographyVars(root, props.typography);
    drawerCleanup?.();
    drawerCleanup = null;
    topHost.replaceChildren();

    // 苹果原生极简单行工具栏：左统计信息，右工具菜单
    const totalCount = props.groups.reduce((sum, g) => sum + g.entries.length, 0);
    const subbar = el('div', 'ciyu-apple-subbar ciyu-archive-toolbar');
    const leftCluster = el('div', 'ciyu-apple-subbar-left');
    leftCluster.append(
      el('span', 'ciyu-apple-subbar-meta', `${props.groups.length} 天 · 共 ${totalCount} 词`)
    );

    const rightCluster = el('div', 'ciyu-apple-subbar-right');
    const moreBtn = el(
      'button',
      activeToolDrawer
        ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
        : 'ciyu-apple-circle-btn'
    );
    moreBtn.type = 'button';
    moreBtn.title = '文档互导 · 排版 Aa';
    moreBtn.setAttribute('aria-label', '归档工具菜单');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.appendChild(createIcon('sliders', 'sm'));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const docBusy = !!topHost.querySelector('.ciyu-study-tool-drawer[aria-busy="true"]');
      const items: AppleMenuItem[] = [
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
            render();
          },
        },
      ];
      toggleAppleMenu(moreBtn, items, { align: 'right', minWidth: 224, ariaLabel: '归档工具菜单' });
    });

    rightCluster.appendChild(moreBtn);
    subbar.append(leftCluster, rightCluster);
    topHost.appendChild(subbar);

    if (activeToolDrawer === 'typo' && callbacks.onChangeTypography) {
      topHost.appendChild(
        buildTypographyPanel(
          resolveUiTypography(props.typography),
          (next) => callbacks.onChangeTypography?.(next),
          (fn) => {
            drawerCleanup = fn;
          }
        )
      );
    } else if (activeToolDrawer === 'doc') {
      topHost.appendChild(
        buildDocExchangePanel({
          owner: callbacks.exportOwner ?? callbacks,
          scope: 'archive',
          onClose: toggleDocDrawer,
          onCleanup: fn => { drawerCleanup = fn; },
          scopeLabel: '每日归档',
          hasRecords: totalCount > 0,
          onExport: callbacks.onExportDocument,
          onImport: callbacks.onImportDocument,
        })
      );
      if (keepDocFocus) topHost.querySelector<HTMLElement>('.ciyu-study-tool-drawer')?.focus({ preventScroll: true });
    }

    searchHost.hidden = props.groups.length === 0;
    renderContent();
  }

  function renderWeeklyReportCard(host: HTMLElement): boolean {
    const report = props.weeklyReport;
    if (
      !report ||
      !(
        report.newWordsCount > 0 ||
        report.reviewedCount > 0 ||
        report.stubbornWords.length > 0 ||
        Boolean(report.weakestSection) ||
        (report.milestone?.totalCount ?? 0) > 0
      )
    ) {
      return false;
    }
    const repCard = el('section', 'ciyu-surface ciyu-weekly-report-card');
    const repHead = el('div', 'ciyu-weekly-report-head');
    const repTitleWrap = el('div', 'ciyu-weekly-report-title-wrap');
    repTitleWrap.append(
      createIcon('activity-rings', 'sm'),
      el('strong', 'ciyu-weekly-report-title', '本周词屿简报')
    );
    repHead.append(
      repTitleWrap,
      el('span', 'ciyu-weekly-report-range', report.weekRangeLabel)
    );
    repCard.appendChild(repHead);

    const metricsRow = el('div', 'ciyu-weekly-metrics-grid');
    const addMetric = (val: string, label: string) => {
      const cell = el('div', 'ciyu-weekly-metric-cell');
      cell.append(
        el('strong', 'ciyu-weekly-metric-val', val),
        el('span', 'ciyu-weekly-metric-label', label)
      );
      metricsRow.appendChild(cell);
    };
    addMetric(`+${report.newWordsCount}`, '本周新词');
    addMetric(String(report.reviewedCount), '本周复习');
    addMetric(report.reviewedCount > 0 ? `${report.masteryRatePct}%` : '—', '掌握率');
    addMetric(`${report.streakDays} 天`, '连续打卡');
    repCard.appendChild(metricsRow);

    if (report.milestone && report.milestone.totalCount > 0) {
      const ms = report.milestone;
      const msBox = el('div', 'ciyu-milestone-bar-box');
      const msHead = el('div', 'ciyu-milestone-bar-head');
      msHead.append(
        el('span', 'ciyu-milestone-bar-title', `掌握词汇里程碑 · ${ms.masteredCount} / ${ms.nextTier} 词`),
        el('span', 'ciyu-milestone-bar-pct', `${ms.pct}%`)
      );
      const msTrack = el('div', 'ciyu-milestone-track');
      msTrack.setAttribute('role', 'progressbar');
      msTrack.setAttribute('aria-valuemin', '0');
      msTrack.setAttribute('aria-valuemax', '100');
      msTrack.setAttribute('aria-valuenow', String(ms.pct));
      const msFill = el('div', 'ciyu-milestone-fill');
      applyCssProps(msFill, { width: `${ms.pct}%` });
      msTrack.appendChild(msFill);
      const remain = Math.max(0, ms.nextTier - ms.masteredCount);
      const msSub = el(
        'span',
        'ciyu-milestone-bar-sub',
        ms.currentTier > 0
          ? `已达成 ${ms.currentTier} 词阶段 · 距 ${ms.nextTier} 词里程碑还差 ${remain} 词`
          : `共收藏 ${ms.totalCount} 词 · 稳固掌握满 ${ms.nextTier} 词解锁首个里程碑`
      );
      msBox.append(msHead, msTrack, msSub);
      repCard.appendChild(msBox);
    }

    if (report.trend30d && (report.trend30d.totalReviews > 0 || report.trend30d.currentMastered > 0)) {
      repCard.appendChild(buildRetentionTrendCard(report.trend30d, false));
    }

    if (report.weakestSection) {
      const weakBox = el('div', 'ciyu-weekly-weak-box');
      weakBox.append(
        el(
          'div',
          'ciyu-weekly-weak-title',
          `薄弱题型定位 · ${report.weakestSection.label}（待攻克 ${report.weakestSection.wrongCount} 题）`
        ),
        el('p', 'ciyu-weekly-weak-tip', report.weakestSection.tip)
      );
      repCard.appendChild(weakBox);
    }

    if (report.stubbornWords.length > 0) {
      const stubWrap = el('div', 'ciyu-weekly-stubborn-wrap');
      const stubHead = el('div', 'ciyu-weekly-stubborn-head');
      stubHead.appendChild(
        el('span', 'ciyu-section-label', `顽固词 Top ${report.stubbornWords.length}（高频遗忘 / 反复查词）`)
      );
      if (callbacks.onStartStubbornReview) {
        const sniperBtn = el(
          'button',
          'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
          `一键狙击 ${report.stubbornWords.length} 词`
        );
        sniperBtn.type = 'button';
        sniperBtn.addEventListener('click', () =>
          callbacks.onStartStubbornReview?.(report.stubbornWords.map((w) => w.id))
        );
        stubHead.appendChild(sniperBtn);
      }
      stubWrap.appendChild(stubHead);

      const stubList = el('div', 'ciyu-weekly-stubborn-list');
      for (const sw of report.stubbornWords) {
        const chip = el('span', 'ciyu-weekly-stubborn-chip');
        chip.title = `${sw.word}：${sw.meaningZh}（遗忘 ${sw.lapses} 次）`;
        chip.append(
          el('strong', undefined, sw.word),
          el('span', 'ciyu-weekly-stubborn-zh', sw.meaningZh)
        );
        stubList.appendChild(chip);
      }
      stubWrap.appendChild(stubList);
      repCard.appendChild(stubWrap);
    }

    host.appendChild(repCard);
    return true;
  }

  function renderContent(): void {
    loadMoreObserver?.disconnect();
    loadMoreObserver = null;
    contentHost.replaceChildren();

    const q = archiveSearchQuery.trim().toLowerCase();
    const report = props.weeklyReport;
    const hasWeekly = Boolean(
      report &&
        (report.newWordsCount > 0 ||
          report.reviewedCount > 0 ||
          report.stubbornWords.length > 0 ||
          Boolean(report.weakestSection) ||
          (report.milestone?.totalCount ?? 0) > 0)
    );

    if (props.groups.length === 0) {
      if (!q && hasWeekly) {
        renderWeeklyReportCard(contentHost);
      }
      const empty = el('div', 'ciyu-surface ciyu-state-card');
      const icon = el('div', 'ciyu-state-icon');
      icon.appendChild(createIcon('calendar-days', 'lg'));
      empty.append(
        icon,
        el('h3', 'ciyu-state-title', '尚无每日归档记录'),
        el(
          'p',
          'ciyu-state-desc',
          '在查词或划词结果卡中点击「收词」，每个单词会自动按独立词块归档到每日笔记，并支持补充词根词缀与派生词。'
        )
      );
      contentHost.appendChild(empty);
      return;
    }

    if (props.returnTarget && callbacks.onReturnToOriginNote) {
      const retBar = el('div', 'ciyu-surface ciyu-archive-return-bar');
      const retInfo = el('div', 'ciyu-paper-info');
      retInfo.append(
        createIcon('file-text', 'sm'),
        el('span', 'ciyu-archive-return-text', `原笔记：${props.returnTarget.title}`)
      );
      const retBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      retBtn.type = 'button';
      retBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, '返回原笔记'));
      retBtn.addEventListener('click', () => callbacks.onReturnToOriginNote?.());
      retBar.append(retInfo, retBtn);
      contentHost.appendChild(retBar);
    }

    const filteredGroups = q
      ? props.groups
          .map((g) => {
            const dateMatch =
              g.date.toLowerCase().includes(q) || g.displayLabel.toLowerCase().includes(q);
            const entries = dateMatch
              ? g.entries
              : g.entries.filter(
                  (e) =>
                    e.term.toLowerCase().includes(q) ||
                    (e.meaningZh ?? '').toLowerCase().includes(q) ||
                    (e.roots ?? []).some((r) => r.toLowerCase().includes(q)) ||
                    (e.derivatives ?? []).some((d) => d.toLowerCase().includes(q))
                );
            return { ...g, entries };
          })
          .filter((g) => g.entries.length > 0)
      : props.groups;

    if (!q) {
      const { days, streak, total28 } = buildHeatmapDays(props.groups);
      const insightWrap = el('section', 'ciyu-archive-insight-wrap');
      const triggerBtn = el(
        'button',
        insightExpanded
          ? 'ciyu-archive-insight-trigger is-open'
          : 'ciyu-archive-insight-trigger'
      );
      triggerBtn.type = 'button';
      triggerBtn.setAttribute('aria-expanded', String(insightExpanded));

      const summaryBits: string[] = [];
      if (hasWeekly && report) {
        summaryBits.push(`本周 +${report.newWordsCount} 词`);
        if (report.reviewedCount > 0) summaryBits.push(`掌握 ${report.masteryRatePct}%`);
        if (report.streakDays > 0) summaryBits.push(`连续 ${report.streakDays} 天`);
        else if (streak > 0) summaryBits.push(`连续 ${streak} 天`);
      } else {
        summaryBits.push(`近 28 天归档 ${total28} 词`);
        if (streak > 0) summaryBits.push(`连续 ${streak} 天`);
      }
      const triggerLeft = el('span', 'ciyu-archive-insight-summary');
      triggerLeft.append(
        createIcon('activity-rings', 'sm'),
        el('span', undefined, summaryBits.join(' · '))
      );
      const triggerRight = el(
        'span',
        'ciyu-archive-insight-toggle',
        insightExpanded ? '收起 ▴' : '简报与热力图 ▾'
      );
      triggerBtn.append(triggerLeft, triggerRight);

      const insightBody = el('div', 'ciyu-archive-insight-body');
      insightBody.hidden = !insightExpanded;

      const renderedWeekly = hasWeekly ? renderWeeklyReportCard(insightBody) : false;

      const heatCard = el('div', 'ciyu-surface ciyu-heatmap-card');
      const heatHead = el('div', 'ciyu-heatmap-head');
      const heatTitleWrap = el('div', 'ciyu-heatmap-title-wrap');
      heatTitleWrap.append(
        createIcon('sparkles', 'sm'),
        el('span', 'ciyu-heatmap-title', '近 28 天学习热力图')
      );
      const heatBadges = el('div', 'ciyu-heatmap-badges');
      if (streak > 0 && !renderedWeekly) {
        heatBadges.appendChild(
          el('span', 'ciyu-badge ciyu-badge--accent ciyu-streak-badge', `连续 ${streak} 天`)
        );
      }
      heatBadges.appendChild(el('span', 'ciyu-count-pill', `${total28} 词`));
      heatHead.append(heatTitleWrap, heatBadges);

      const heatGrid = el('div', 'ciyu-heatmap-grid');
      heatGrid.setAttribute('role', 'list');
      for (const cell of days) {
        const btn = el('button', 'ciyu-heatmap-cell');
        btn.type = 'button';
        btn.dataset.level = String(cell.level);
        if (cell.isToday) btn.dataset.today = 'true';
        btn.title = `${cell.date} · ${cell.count > 0 ? `归档 ${cell.count} 词` : '暂无记录'}`;
        btn.setAttribute('aria-label', btn.title);
        if (cell.count === 0) {
          btn.disabled = true;
        } else {
          btn.addEventListener('click', () => {
            const scrollAndPulse = () => {
              const target = root.querySelector<HTMLElement>(
                `.ciyu-archive-group[data-archive-date="${cell.date}"]`
              );
              if (target) {
                target.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'start' });
                target.classList.remove('ciyu-archive-group--pulse');
                void target.offsetWidth;
                target.classList.add('ciyu-archive-group--pulse');
              }
            };
            const existing = root.querySelector<HTMLElement>(
              `.ciyu-archive-group[data-archive-date="${cell.date}"]`
            );
            if (!existing) {
              const idx = filteredGroups.findIndex((g) => g.date === cell.date);
              if (idx >= 0 && idx + 1 > visibleGroupLimit) {
                visibleGroupLimit = idx + 2;
                renderContent();
                scheduleFrame(root, scrollAndPulse);
                return;
              }
            }
            scrollAndPulse();
          });
        }
        heatGrid.appendChild(btn);
      }
      const heatRange = el('div', 'ciyu-heatmap-axis');
      const firstDate = days[0]?.date?.slice(5) || '';
      const lastDate = days[days.length - 1]?.date?.slice(5) || '';
      heatRange.append(
        el('span', undefined, firstDate),
        el('span', undefined, '一 · 三 · 五 · 日'),
        el('span', undefined, `${lastDate} (今)`)
      );

      const heatLegend = el('div', 'ciyu-heatmap-legend');
      heatLegend.appendChild(el('span', 'ciyu-heatmap-legend-hint', '点击有记录的日期可快速跳转'));
      const legendScale = el('span', 'ciyu-heatmap-legend-scale');
      legendScale.appendChild(el('span', undefined, '少'));
      for (let lv = 0; lv <= 4; lv++) {
        const swatch = el('span', 'ciyu-heatmap-swatch');
        swatch.dataset.level = String(lv);
        swatch.setAttribute('aria-hidden', 'true');
        legendScale.appendChild(swatch);
      }
      legendScale.appendChild(el('span', undefined, '多'));
      heatLegend.appendChild(legendScale);

      heatCard.append(heatHead, heatGrid, heatRange, heatLegend);
      insightBody.appendChild(heatCard);

      triggerBtn.addEventListener('click', () => {
        insightExpanded = !insightExpanded;
        insightBody.hidden = !insightExpanded;
        triggerBtn.classList.toggle('is-open', insightExpanded);
        triggerBtn.setAttribute('aria-expanded', String(insightExpanded));
        triggerRight.textContent = insightExpanded ? '收起 ▴' : '简报与热力图 ▾';
      });

      insightWrap.append(triggerBtn, insightBody);
      contentHost.appendChild(insightWrap);
    }

    if (q && filteredGroups.length === 0) {
      const noMatch = el('div', 'ciyu-surface ciyu-state-card');
      noMatch.append(
        el('h3', 'ciyu-state-title', '没有匹配的归档词块'),
        el('p', 'ciyu-state-desc', `未找到包含「${archiveSearchQuery.trim()}」的归档记录。`)
      );
      contentHost.appendChild(noMatch);
      return;
    }

    const list = el('ul', 'ciyu-archive-list');

    const buildGroupLi = (group: (typeof filteredGroups)[number]): HTMLLIElement => {
      const item = el('li', 'ciyu-surface ciyu-archive-group');
      item.dataset.archiveDate = group.date;

      const headerBtn = el('button', 'ciyu-archive-header');
      headerBtn.type = 'button';
      headerBtn.title = `打开归档笔记：${group.notePath}`;

      const left = el('div', 'ciyu-archive-date-wrap');
      const dateRow = el('span', 'ciyu-archive-date');
      dateRow.append(
        createIcon('calendar-days', 'sm'),
        el('span', undefined, group.displayLabel)
      );
      const cleanNoteLabel = (group.notePath || '')
        .split('/')
        .pop()
        ?.replace(/\.md$/iu, '') || group.date;
      left.append(dateRow, el('span', 'ciyu-archive-sub', `每日词汇 · ${cleanNoteLabel}`));

      const right = el('div', 'ciyu-archive-right');
      right.append(
        el('span', 'ciyu-count-pill', `${group.entries.length} 个词块`),
        createIcon('external-link', 'sm')
      );

      headerBtn.append(left, right);
      headerBtn.addEventListener('click', () =>
        callbacks.onOpenArchiveNote?.(group.date, group.notePath)
      );

      item.appendChild(headerBtn);

      if (group.entries.length > 0) {
        const entryList = el('ul', 'ciyu-archive-blocks');
        group.entries.forEach((entry, entryIdx) => {
          const isEditing = editingEntryId === entry.id;
          const isSaving = savingEntryId === entry.id;
          const roots = (entry.roots ?? []).filter(Boolean);
          const derivatives = (entry.derivatives ?? []).filter(Boolean);

          const card = el('li', 'ciyu-archive-word-block');

          // 顶部：序号 + 原词 + 音标/词性 + 操作按钮（添加词根派生词 / 跳转词块）
          const topRow = el('div', 'ciyu-archive-block-head');
          const titleWrap = el('div', 'ciyu-archive-block-title-wrap');

          titleWrap.appendChild(
            el('span', 'ciyu-archive-block-index', String(entryIdx + 1))
          );

          const termBtn = el('button', 'ciyu-archive-word', entry.term);
          termBtn.type = 'button';
          termBtn.title = '在查词栏打开详情';
          termBtn.addEventListener('click', () =>
            callbacks.onSelectEntry?.(entry.term, group.notePath, entry.id)
          );
          titleWrap.appendChild(termBtn);

          const isMultiWordPhrase = /\s/u.test(entry.term.trim()) && /[A-Za-z]/u.test(entry.term);
          if (entry.phonetic && !isMultiWordPhrase) {
            const formattedPh = formatPhonetic(entry.phonetic);
            if (formattedPh) titleWrap.appendChild(el('span', 'ciyu-archive-phonetic', formattedPh));
          }
          const cleanPos = formatArchivePos(entry.partOfSpeech, isMultiWordPhrase);
          if (cleanPos) {
            titleWrap.appendChild(el('span', 'ciyu-sense-pos', cleanPos));
          }

          const actions = el('div', 'ciyu-archive-block-actions');

          if (callbacks.onSpeak) {
            const speakBtn = el('button', 'ciyu-icon-btn');
            speakBtn.type = 'button';
            speakBtn.title = '朗读';
            speakBtn.setAttribute('aria-label', `朗读 ${entry.term}`);
            speakBtn.appendChild(createIcon('volume-2', 'sm'));
            speakBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              callbacks.onSpeak?.(entry.term);
            });
            actions.appendChild(speakBtn);
          }

          if (callbacks.onAddToVocabulary) {
            const inVocab = Boolean(entry.inVocabulary);
            const vocabBtn = el(
              'button',
              inVocab
                ? 'ciyu-icon-btn ciyu-icon-btn--saved ciyu-touch-secondary-btn'
                : 'ciyu-icon-btn ciyu-touch-secondary-btn'
            );
            vocabBtn.type = 'button';
            vocabBtn.disabled = inVocab;
            vocabBtn.title = inVocab ? '已在生词本' : '加入生词本';
            vocabBtn.setAttribute('aria-label', inVocab ? `${entry.term} 已在生词本` : `加入生词本 ${entry.term}`);
            vocabBtn.appendChild(createIcon(inVocab ? 'bookmark-check' : 'bookmark', 'sm'));
            vocabBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              void callbacks.onAddToVocabulary?.(entry, group.notePath);
            });
            actions.appendChild(vocabBtn);
          }

          if (callbacks.onUpdateEntryMeta) {
            const editMetaBtn = el(
              'button',
              isEditing
                ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md ciyu-touch-secondary-btn'
                : 'ciyu-mini-btn ciyu-toggle-stable-btn--md ciyu-touch-secondary-btn'
            );
            editMetaBtn.type = 'button';
            editMetaBtn.title = '点选词根与派生词';
            editMetaBtn.setAttribute('aria-expanded', String(isEditing));
            editMetaBtn.append(
              createIcon(isEditing ? 'x' : 'plus', 'sm'),
              el('span', undefined, isEditing ? '收起词根' : '词根/派生')
            );
            editMetaBtn.addEventListener('click', () => {
              if (isEditing) {
                closeEditor();
                renderContent();
                return;
              }
              editingEntryId = entry.id;
              draftRootsText = roots.join('；');
              draftDerivsText = derivatives.join('；');
              renderContent();
              loadEntrySuggestions(entry.id, entry.term, false);
            });
            actions.appendChild(editMetaBtn);
          }

          const isJumpedHere = Boolean(
            props.returnTarget &&
              props.returnTarget.jumpedEntryId === entry.id &&
              callbacks.onReturnToOriginNote
          );
          const pinBase = Boolean(isEditing || isJumpedHere);
          card.dataset.pinBase = pinBase ? 'true' : 'false';
          if (pinBase || confirmingDeleteId === entry.id) {
            card.classList.add('ciyu-actions-pinned');
          }
          const jumpBtn = el(
            'button',
            isJumpedHere
              ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md ciyu-touch-secondary-btn'
              : 'ciyu-mini-btn ciyu-toggle-stable-btn--md ciyu-touch-secondary-btn'
          );
          jumpBtn.type = 'button';
          if (isJumpedHere) {
            jumpBtn.title = `一键返回跳转前的笔记：${props.returnTarget!.title}`;
            jumpBtn.append(
              createIcon('arrow-left', 'sm'),
              el('span', undefined, '返回笔记')
            );
            jumpBtn.addEventListener('click', () => callbacks.onReturnToOriginNote?.());
          } else {
            jumpBtn.title = `打开 ${group.date} 笔记并定位到「${entry.term}」词块`;
            jumpBtn.append(
              el('span', undefined, '定位词块'),
              createIcon('arrow-up-right', 'sm')
            );
            jumpBtn.addEventListener('click', () => {
              if (callbacks.onJumpToEntryBlock) {
                callbacks.onJumpToEntryBlock(entry, group.notePath);
              } else {
                callbacks.onOpenArchiveNote?.(group.date, group.notePath);
              }
            });
          }
          actions.appendChild(jumpBtn);

          let confirmBarEl: HTMLDivElement | null = null;
          let runDeleteFn: (() => Promise<void>) | null = null;
          if (callbacks.onDeleteEntryBlock) {
            const isArmed = confirmingDeleteId === entry.id;
            const isDeleting = deletingEntryId === entry.id;
            const delBtn = el(
              'button',
              isArmed
                ? 'ciyu-icon-btn ciyu-archive-del-btn ciyu-icon-btn--armed ciyu-touch-secondary-btn'
                : 'ciyu-icon-btn ciyu-archive-del-btn ciyu-touch-secondary-btn'
            );
            delBtn.type = 'button';
            delBtn.disabled = isDeleting;
            delBtn.dataset.term = entry.term;
            delBtn.title = isArmed
              ? `再次点击直接删除「${entry.term}」`
              : `删除「${entry.term}」词块（连点两次直接删除）`;
            delBtn.setAttribute('aria-label', `删除 ${entry.term}`);
            delBtn.setAttribute('aria-pressed', String(isArmed));
            delBtn.appendChild(createIcon('trash-2', 'sm'));

            const runDelete = async () => {
              if (deletingEntryId) return;
              deletingEntryId = entry.id;
              confirmingDeleteId = null;
              render();
              try {
                await callbacks.onDeleteEntryBlock?.(entry, group.notePath);
              } finally {
                deletingEntryId = null;
                render();
              }
            };
            runDeleteFn = runDelete;

            confirmBarEl = el('div', 'ciyu-confirm-bar ciyu-archive-confirm-bar');
            confirmBarEl.setAttribute('role', 'alertdialog');
            confirmBarEl.hidden = !isArmed;
            confirmBarEl.appendChild(
              el('span', undefined, `确认删除「${entry.term}」？`)
            );
            const confirmActions = el('div', 'ciyu-form-actions');
            const cancelDelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
            cancelDelBtn.type = 'button';
            cancelDelBtn.addEventListener('click', () => disarmAllDeleteConfirm());
            const okDelBtn = el(
              'button',
              'ciyu-btn ciyu-btn--danger ciyu-btn--sm',
              isDeleting ? '删除中…' : '删除'
            );
            okDelBtn.type = 'button';
            okDelBtn.disabled = isDeleting;
            okDelBtn.addEventListener('click', () => void runDelete());
            confirmActions.append(cancelDelBtn, okDelBtn);
            confirmBarEl.appendChild(confirmActions);

            delBtn.addEventListener('click', () => {
              if (confirmingDeleteId === entry.id) {
                void runDelete();
                return;
              }
              // 原地展开确认条并标红按钮（不重建 delBtn），确保连续双击垃圾桶稳定直接删除
              disarmAllDeleteConfirm();
              confirmingDeleteId = entry.id;
              card.classList.add('ciyu-actions-pinned');
              delBtn.classList.add('ciyu-icon-btn--armed');
              delBtn.setAttribute('aria-pressed', 'true');
              delBtn.title = `再次点击直接删除「${entry.term}」`;
              if (confirmBarEl) confirmBarEl.hidden = false;
            });

            actions.appendChild(delBtn);
          }

          const touchMoreBtn = el('button', 'ciyu-icon-btn ciyu-touch-more-btn');
          touchMoreBtn.type = 'button';
          touchMoreBtn.title = `更多操作（${entry.term}）`;
          touchMoreBtn.setAttribute('aria-label', `更多操作 ${entry.term}`);
          touchMoreBtn.setAttribute('aria-haspopup', 'menu');
          touchMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
          touchMoreBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const menuItems: AppleMenuItem[] = [];
            if (callbacks.onAddToVocabulary) {
              const inVocab = Boolean(entry.inVocabulary);
              menuItems.push({
                label: inVocab ? '已在生词本中' : '加入生词本复习',
                subtitle: inVocab ? '已进入 FSRS 间隔复习队列' : '同步加入生词本并安排间隔复习',
                icon: inVocab ? 'bookmark-check' : 'bookmark',
                checked: inVocab,
                disabled: inVocab,
                onSelect: () => {
                  void callbacks.onAddToVocabulary?.(entry, group.notePath);
                },
              });
            }
            if (callbacks.onUpdateEntryMeta) {
              menuItems.push({
                label: isEditing ? '收起词根与派生词' : '补充词根与派生词',
                subtitle: '点选或编辑该词的词根与同源派生词',
                icon: isEditing ? 'x' : 'plus',
                onSelect: () => {
                  if (isEditing) {
                    closeEditor();
                    renderContent();
                    return;
                  }
                  editingEntryId = entry.id;
                  draftRootsText = roots.join('；');
                  draftDerivsText = derivatives.join('；');
                  renderContent();
                  loadEntrySuggestions(entry.id, entry.term, false);
                },
              });
            }
            menuItems.push({
              label: isJumpedHere ? '返回跳转前笔记' : '定位归档词块',
              subtitle: isJumpedHere ? props.returnTarget!.title : `${group.date} 笔记原文`,
              icon: isJumpedHere ? 'arrow-left' : 'arrow-up-right',
              onSelect: () => {
                if (isJumpedHere) {
                  callbacks.onReturnToOriginNote?.();
                } else if (callbacks.onJumpToEntryBlock) {
                  callbacks.onJumpToEntryBlock(entry, group.notePath);
                } else {
                  callbacks.onOpenArchiveNote?.(group.date, group.notePath);
                }
              },
            });
            if (runDeleteFn) {
              menuItems.push(
                { type: 'separator' },
                {
                  label: '删除该归档词块',
                  subtitle: '从当日归档笔记中移除该词条',
                  icon: 'trash-2',
                  destructive: true,
                  onSelect: () => {
                    void runDeleteFn?.();
                  },
                }
              );
            }
            toggleAppleMenu(touchMoreBtn, menuItems, { align: 'right', minWidth: 220 });
          });
          actions.appendChild(touchMoreBtn);

          topRow.append(titleWrap, actions);
          card.appendChild(topRow);

          if (confirmBarEl) {
            card.appendChild(confirmBarEl);
          }

          if (entry.meaningZh) {
            const cleanMeaningZh = cleanPos
              ? entry.meaningZh
                  .trim()
                  .replace(
                    /^(?:(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|phr|aux|modal|n|v|a)\.?\s*(?:[/&]\s*(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|phr|n|v|a)\.?)?\s+)+/iu,
                    ''
                  )
                  .trim() || entry.meaningZh
              : entry.meaningZh;
            card.appendChild(el('p', 'ciyu-archive-block-meaning', cleanMeaningZh));
          }

          // 已添加的词根词缀与派生词标签展示
          if (!isEditing && (roots.length > 0 || derivatives.length > 0)) {
            const metaBox = el('div', 'ciyu-archive-meta-box');
            if (roots.length > 0) {
              const row = el('div', 'ciyu-archive-meta-row');
              row.appendChild(el('span', 'ciyu-archive-meta-label', '词根词缀'));
              const chips = el('div', 'ciyu-archive-meta-chips');
              for (const r of roots) {
                chips.appendChild(el('span', 'ciyu-morpheme', r));
              }
              row.appendChild(chips);
              metaBox.appendChild(row);
            }
            if (derivatives.length > 0) {
              const row = el('div', 'ciyu-archive-meta-row ciyu-archive-meta-row--stack');
              row.appendChild(el('span', 'ciyu-archive-meta-label', '派生词'));
              const derivList = el('ul', 'ciyu-archive-deriv-list');
              for (const rawDeriv of derivatives) {
                const liDeriv = el('li', 'ciyu-archive-deriv-item');
                const match = rawDeriv.match(/^([A-Za-z][A-Za-z\s'-]*?)\s*(?:[—–-]{1,2}|[:：])\s*(.+)$/);
                if (match) {
                  liDeriv.append(
                    el('span', 'ciyu-archive-deriv-word', match[1].trim()),
                    el('span', 'ciyu-archive-deriv-desc', match[2].trim())
                  );
                } else {
                  liDeriv.appendChild(el('span', 'ciyu-archive-deriv-desc', rawDeriv));
                }
                derivList.appendChild(liDeriv);
              }
              row.appendChild(derivList);
              metaBox.appendChild(row);
            }
            card.appendChild(metaBox);
          }

          // 原地自主编辑：可点选候选词根/派生词 + 自定义文本微调
          if (isEditing) {
            const form = el('form', 'ciyu-archive-inline-form');

            const currentRoots = splitMetaInput(draftRootsText);
            const currentDerivs = splitMetaInput(draftDerivsText);

            const toggleDraftValue = (kind: 'root' | 'derivative', rawText: string) => {
              const list = kind === 'root' ? splitMetaInput(draftRootsText) : splitMetaInput(draftDerivsText);
              const key = normalizeMetaKey(rawText);
              const idx = list.findIndex((item) => normalizeMetaKey(item) === key);
              if (idx >= 0) {
                list.splice(idx, 1);
              } else {
                list.push(rawText);
              }
              if (kind === 'root') {
                draftRootsText = list.join('；');
              } else {
                draftDerivsText = list.join('；');
              }
              renderContent();
            };

            // 候选词根与派生词点选区（自动拉取离线词库 + 本地/云端模型分析）
            if (callbacks.onSuggestEntryMorphemes) {
              const s =
                suggestState.entryId === entry.id
                  ? suggestState
                  : { entryId: entry.id, status: 'idle' as const, sourceLabel: '', roots: [], derivatives: [] };
              const pickerBox = el('div', 'ciyu-morpheme-assist ciyu-archive-morpheme-picker');

              const pickerHead = el('div', 'ciyu-morpheme-assist-head');
              const headTitle = el('span', 'ciyu-section-label');
              headTitle.append(
                createIcon('sparkles', 'sm'),
                document.createTextNode('点选词根与派生词')
              );

              const headTools = el('div', 'ciyu-archive-block-actions');
              if (s.sourceLabel) {
                headTools.appendChild(el('span', 'ciyu-morpheme-model-tag', s.sourceLabel));
              }

              const totalCandidates = s.roots.length + s.derivatives.length;
              if (totalCandidates > 0) {
                const selectedRootKeys = new Set(currentRoots.map(normalizeMetaKey));
                const selectedDerivKeys = new Set(currentDerivs.map(normalizeMetaKey));
                const allPicked =
                  s.roots.every((r) => selectedRootKeys.has(normalizeMetaKey(r))) &&
                  s.derivatives.every((d) => selectedDerivKeys.has(normalizeMetaKey(d)));
                const toggleAllBtn = el(
                  'button',
                  'ciyu-mini-btn',
                  allPicked ? '清空勾选' : '全选'
                );
                toggleAllBtn.type = 'button';
                toggleAllBtn.addEventListener('click', () => {
                  if (allPicked) {
                    const candRootKeys = new Set(s.roots.map(normalizeMetaKey));
                    const candDerivKeys = new Set(s.derivatives.map(normalizeMetaKey));
                    draftRootsText = currentRoots
                      .filter((r) => !candRootKeys.has(normalizeMetaKey(r)))
                      .join('；');
                    draftDerivsText = currentDerivs
                      .filter((d) => !candDerivKeys.has(normalizeMetaKey(d)))
                      .join('；');
                  } else {
                    const nextRoots = [...currentRoots];
                    const nextDerivs = [...currentDerivs];
                    for (const r of s.roots) {
                      if (!selectedRootKeys.has(normalizeMetaKey(r))) nextRoots.push(r);
                    }
                    for (const d of s.derivatives) {
                      if (!selectedDerivKeys.has(normalizeMetaKey(d))) nextDerivs.push(d);
                    }
                    draftRootsText = nextRoots.join('；');
                    draftDerivsText = nextDerivs.join('；');
                  }
                  renderContent();
                });
                headTools.appendChild(toggleAllBtn);
              }

              const refreshBtn = el('button', 'ciyu-mini-btn');
              refreshBtn.type = 'button';
              refreshBtn.disabled = s.status === 'loading';
              refreshBtn.title = '重新解析该词的候选词根与派生词';
              refreshBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重析'));
              refreshBtn.addEventListener('click', () => loadEntrySuggestions(entry.id, entry.term, true));
              headTools.appendChild(refreshBtn);

              pickerHead.append(headTitle, headTools);
              pickerBox.appendChild(pickerHead);

              if (s.status === 'loading' && totalCandidates === 0) {
                const loadingRow = el('div', 'ciyu-morpheme-loading');
                loadingRow.append(
                  el('span', 'ciyu-spinner'),
                  el('span', undefined, `正在解析「${entry.term}」的候选词根与派生词…`)
                );
                pickerBox.appendChild(loadingRow);
              } else if (totalCandidates === 0) {
                pickerBox.appendChild(
                  el(
                    'p',
                    'ciyu-toggle-desc',
                    s.errorMessage || '暂未自动匹配到候选词根或派生词，可在下方直接手动输入或点「重析」。'
                  )
                );
              } else {
                const renderPickerGroup = (
                  label: string,
                  kind: 'root' | 'derivative',
                  candidates: string[],
                  selectedList: string[]
                ) => {
                  if (candidates.length === 0) return;
                  const selectedKeys = new Set(selectedList.map(normalizeMetaKey));
                  const grp = el('div', 'ciyu-morpheme-group');
                  grp.appendChild(el('span', 'ciyu-archive-meta-label', label));
                  const grid = el('div', 'ciyu-morpheme-grid');
                  for (const rawItem of candidates) {
                    const picked = selectedKeys.has(normalizeMetaKey(rawItem));
                    const { label: chipLabel, meaningZh } = parseMorphemeChip(rawItem);
                    const chipBtn = el(
                      'button',
                      picked
                        ? 'ciyu-morpheme-module ciyu-morpheme-module--selected'
                        : 'ciyu-morpheme-module'
                    );
                    chipBtn.type = 'button';
                    chipBtn.setAttribute('aria-pressed', String(picked));
                    chipBtn.title = picked ? '点击取消勾选' : '点击勾选加入词块';
                    chipBtn.appendChild(createIcon(picked ? 'check' : 'plus', 'sm'));
                    chipBtn.appendChild(el('span', 'ciyu-morpheme-module-label', chipLabel));
                    if (meaningZh) {
                      chipBtn.appendChild(el('span', 'ciyu-morpheme-module-zh', meaningZh));
                    }
                    chipBtn.addEventListener('click', () => toggleDraftValue(kind, rawItem));
                    grid.appendChild(chipBtn);
                  }
                  grp.appendChild(grid);
                  pickerBox.appendChild(grp);
                };

                renderPickerGroup('词根 / 前缀 / 词尾', 'root', s.roots, currentRoots);
                renderPickerGroup('派生词', 'derivative', s.derivatives, currentDerivs);
              }

              form.appendChild(pickerBox);
            }

            const rootField = el('div', 'ciyu-field');
            rootField.appendChild(el('label', undefined, '已选 / 自定义词根词缀（分号或换行分隔）'));
            const rootInput = el('input', 'ciyu-input');
            rootInput.type = 'text';
            rootInput.placeholder = '点选上方标签自动填入，或手动补充…';
            rootInput.value = draftRootsText;
            rootInput.addEventListener('input', () => {
              draftRootsText = rootInput.value;
            });
            rootField.appendChild(rootInput);

            const derivField = el('div', 'ciyu-field');
            derivField.appendChild(el('label', undefined, '已选 / 自定义派生词（分号或换行分隔）'));
            const derivInput = el('input', 'ciyu-input');
            derivInput.type = 'text';
            derivInput.placeholder = '点选上方标签自动填入，或手动补充…';
            derivInput.value = draftDerivsText;
            derivInput.addEventListener('input', () => {
              draftDerivsText = derivInput.value;
            });
            derivField.appendChild(derivInput);

            const pickedTotal = currentRoots.length + currentDerivs.length;
            const formActions = el('div', 'ciyu-form-actions');
            const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
            cancelBtn.type = 'button';
            cancelBtn.disabled = isSaving;
            cancelBtn.addEventListener('click', () => {
              closeEditor();
              renderContent();
            });

            const saveBtn = el(
              'button',
              'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
              isSaving
                ? '保存中…'
                : pickedTotal > 0
                ? `保存到词块（${pickedTotal} 项）`
                : '保存到词块'
            );
            saveBtn.type = 'submit';
            saveBtn.disabled = isSaving;
            formActions.append(cancelBtn, saveBtn);

            form.addEventListener('submit', runAsync(async (e) => {
              e.preventDefault();
              if (savingEntryId) return;
              savingEntryId = entry.id;
              renderContent();
              try {
                await callbacks.onUpdateEntryMeta?.(group.notePath, entry.term, {
                  roots: splitMetaInput(rootInput.value),
                  derivatives: splitMetaInput(derivInput.value),
                });
                closeEditor();
              } finally {
                savingEntryId = null;
                render();
              }
            }));

            form.append(rootField, derivField, formActions);
            card.appendChild(form);
          }

          entryList.appendChild(card);
        });
        item.appendChild(entryList);
      }

      return item;
    };

    // 按日期组每批 10 天渐进渲染，大归档库 120fps 顺滑滚屏
    const initialGroups = filteredGroups.slice(0, visibleGroupLimit);
    let renderedGroupCount = initialGroups.length;
    for (const group of initialGroups) {
      list.appendChild(buildGroupLi(group));
    }
    contentHost.appendChild(list);

    if (renderedGroupCount < filteredGroups.length) {
      const loadMoreWrap = el('div', 'ciyu-vocab-load-more');
      const loadMoreBtn = el(
        'button',
        'ciyu-mini-btn',
        `展开更多日期（已显示 ${renderedGroupCount} / ${filteredGroups.length} 天）`
      );
      loadMoreBtn.type = 'button';
      const appendNextBatch = () => {
        const nextBatch = filteredGroups.slice(renderedGroupCount, renderedGroupCount + 10);
        for (const group of nextBatch) {
          list.appendChild(buildGroupLi(group));
        }
        renderedGroupCount += nextBatch.length;
        visibleGroupLimit = Math.max(visibleGroupLimit, renderedGroupCount);
        if (renderedGroupCount >= filteredGroups.length) {
          loadMoreObserver?.disconnect();
          loadMoreObserver = null;
          loadMoreWrap.remove();
        } else {
          loadMoreBtn.textContent = `展开更多日期（已显示 ${renderedGroupCount} / ${filteredGroups.length} 天）`;
        }
      };
      loadMoreBtn.addEventListener('click', appendNextBatch);
      loadMoreWrap.appendChild(loadMoreBtn);
      contentHost.appendChild(loadMoreWrap);

      if (typeof IntersectionObserver !== 'undefined') {
        loadMoreObserver = new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              appendNextBatch();
            }
          },
          { rootMargin: '280px 0px' }
        );
        loadMoreObserver.observe(loadMoreWrap);
      }
    }
  }

  const archivePropsSig = (p: ArchiveViewProps): string => {
    const groupsSig = p.groups
      .map(
        (g) =>
          `${g.date}:${g.entries.length}:${g.entries
            .map(
              (e) =>
                `${e.id}|${e.term}|${e.phonetic ?? ''}|${e.partOfSpeech ?? ''}|${e.inVocabulary ? 1 : 0}|${(e.roots?.length ?? 0)}|${(e.derivatives?.length ?? 0)}|${e.meaningZh ?? ''}`
            )
            .join(',')}`
      )
      .join(';');
    const rep = p.weeklyReport;
    const repSig = rep
      ? `${rep.newWordsCount}|${rep.reviewedCount}|${rep.masteryRatePct}|${rep.streakDays}|${rep.milestone?.masteredCount ?? 0}|${rep.milestone?.nextTier ?? 0}|${rep.trend30d?.totalReviews ?? 0}|${rep.weakestSection?.wrongCount ?? 0}|${rep.stubbornWords.map((s) => s.id).join(',')}`
      : '';
    const retSig = p.returnTarget ? `${p.returnTarget.path}|${p.returnTarget.jumpedEntryId ?? ''}` : '';
    const typoSig = p.typography
      ? `${p.typography.preset}|${p.typography.termSize}|${p.typography.bodySize}|${p.typography.lineHeight}`
      : '';
    return `${groupsSig}#${repSig}#${retSig}#${typoSig}`;
  };
  let lastPropsSig = archivePropsSig(props);

  render();

  return {
    element: root,
    update(nextProps) {
      const nextSig = archivePropsSig(nextProps);
      const same = nextSig === lastPropsSig;
      props = nextProps;
      if (same) return;
      lastPropsSig = nextSig;
      if (editingEntryId && !nextProps.groups.some((g) => g.entries.some((e) => e.id === editingEntryId))) {
        closeEditor();
      }
      if (!editingEntryId) render();
    },
    destroy() {
      if (searchDebounceTimer !== null) {
        searchWindow?.clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      drawerCleanup?.();
      drawerCleanup = null;
      loadMoreObserver?.disconnect();
      loadMoreObserver = null;
      suggestAbort?.abort();
      suggestAbort = null;
      root.remove();
    },
  };
}
