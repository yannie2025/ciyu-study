import { el, runAsync } from '../dom';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { createIcon } from '../icons';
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
  searchClearBtn.appendChild(createIcon('x', 'sm'));
  searchClearBtn.hidden = true;
  searchClearBtn.addEventListener('click', () => {
    archiveSearchQuery = '';
    searchInput.value = '';
    searchClearBtn.hidden = true;
    renderContent();
    searchInput.focus();
  });
  searchInput.addEventListener('input', () => {
    archiveSearchQuery = searchInput.value;
    searchClearBtn.hidden = archiveSearchQuery.length === 0;
    renderContent();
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

  function render(): void {
    applyStudyTypographyVars(root, props.typography);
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
      const items: AppleMenuItem[] = [
        {
          label: '文档互导',
          subtitle: '导出或导入 PDF · Word · PPT',
          icon: 'file-text',
          checked: activeToolDrawer === 'doc',
          onSelect: () => {
            activeToolDrawer = activeToolDrawer === 'doc' ? null : 'doc';
            render();
          },
        },
        {
          label: '排版 Aa',
          subtitle: '切换字体预设、字号与行距',
          icon: 'sliders',
          checked: activeToolDrawer === 'typo',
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
        buildTypographyPanel(resolveUiTypography(props.typography), (next) =>
          callbacks.onChangeTypography?.(next)
        )
      );
    } else if (activeToolDrawer === 'doc') {
      topHost.appendChild(
        buildDocExchangePanel({
          scopeLabel: '每日归档',
          hasRecords: totalCount > 0,
          onExport: callbacks.onExportDocument,
          onImport: callbacks.onImportDocument,
        })
      );
    }

    searchHost.hidden = props.groups.length === 0;
    renderContent();
  }

  function renderWeeklyReportCard(): void {
    const report = props.weeklyReport;
    if (
      !report ||
      !(
        report.newWordsCount > 0 ||
        report.reviewedCount > 0 ||
        report.stubbornWords.length > 0 ||
        Boolean(report.weakestSection)
      )
    ) {
      return;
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

    contentHost.appendChild(repCard);
  }

  function renderContent(): void {
    contentHost.replaceChildren();

    const q = archiveSearchQuery.trim().toLowerCase();
    if (!q) {
      // Bug 6 修复：即使尚未创建每日归档笔记，只要有复习/生词/错题记录也立刻呈现本周词屿简报
      renderWeeklyReportCard();
    }

    if (props.groups.length === 0) {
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

    if (!q) {

      const { days, streak, total28 } = buildHeatmapDays(props.groups);
      const heatCard = el('div', 'ciyu-surface ciyu-heatmap-card');
      const heatHead = el('div', 'ciyu-heatmap-head');
      const heatTitleWrap = el('div', 'ciyu-heatmap-title-wrap');
      heatTitleWrap.append(
        createIcon('sparkles', 'sm'),
        el('span', 'ciyu-heatmap-title', '近 28 天学习热力图')
      );
      const heatBadges = el('div', 'ciyu-heatmap-badges');
      if (streak > 0) {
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
            const target = root.querySelector<HTMLElement>(
              `.ciyu-archive-group[data-archive-date="${cell.date}"]`
            );
            if (target) {
              target.scrollIntoView({ behavior: 'smooth', block: 'start' });
              target.classList.remove('ciyu-archive-group--pulse');
              void target.offsetWidth;
              target.classList.add('ciyu-archive-group--pulse');
            }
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
      contentHost.appendChild(heatCard);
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

    for (const group of filteredGroups) {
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
            titleWrap.appendChild(el('span', 'ciyu-archive-phonetic', entry.phonetic));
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
              inVocab ? 'ciyu-icon-btn ciyu-icon-btn--saved' : 'ciyu-icon-btn'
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
                ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
                : 'ciyu-mini-btn ciyu-toggle-stable-btn--md'
            );
            editMetaBtn.type = 'button';
            editMetaBtn.title = '自主添加或编辑该单词的词根词缀与派生词';
            editMetaBtn.setAttribute('aria-expanded', String(isEditing));
            editMetaBtn.append(
              createIcon(isEditing ? 'x' : 'plus', 'sm'),
              el('span', undefined, isEditing ? '收起词根' : '词根/派生')
            );
            editMetaBtn.addEventListener('click', () => {
              editingEntryId = isEditing ? null : entry.id;
              render();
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
              ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
              : 'ciyu-mini-btn ciyu-toggle-stable-btn--md'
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
          if (callbacks.onDeleteEntryBlock) {
            const isArmed = confirmingDeleteId === entry.id;
            const isDeleting = deletingEntryId === entry.id;
            const delBtn = el(
              'button',
              isArmed
                ? 'ciyu-icon-btn ciyu-archive-del-btn ciyu-icon-btn--armed'
                : 'ciyu-icon-btn ciyu-archive-del-btn'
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

          topRow.append(titleWrap, actions);
          card.appendChild(topRow);

          if (confirmBarEl) {
            card.appendChild(confirmBarEl);
          }

          if (entry.meaningZh) {
            card.appendChild(el('p', 'ciyu-archive-block-meaning', entry.meaningZh));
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

          // 原地自主编辑：词根词缀 + 派生词
          if (isEditing) {
            const form = el('form', 'ciyu-archive-inline-form');

            const rootField = el('div', 'ciyu-field');
            rootField.appendChild(el('label', undefined, '词根词缀 / 词尾（多项用分号或换行分隔）'));
            const rootInput = el('input', 'ciyu-input');
            rootInput.type = 'text';
            rootInput.placeholder = '例如：re-（回）+ sil-（跳）+ -ience（名词后缀）';
            rootInput.value = roots.join('；');
            rootField.appendChild(rootInput);

            const derivField = el('div', 'ciyu-field');
            derivField.appendChild(el('label', undefined, '派生词（多项用分号或换行分隔）'));
            const derivInput = el('input', 'ciyu-input');
            derivInput.type = 'text';
            derivInput.placeholder = '例如：resilient — 有韧性的；resiliently — 有弹性地';
            derivInput.value = derivatives.join('；');
            derivField.appendChild(derivInput);

            const formActions = el('div', 'ciyu-form-actions');
            const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
            cancelBtn.type = 'button';
            cancelBtn.disabled = isSaving;
            cancelBtn.addEventListener('click', () => {
              editingEntryId = null;
              render();
            });

            const saveBtn = el(
              'button',
              'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
              isSaving ? '保存中…' : '保存到词块'
            );
            saveBtn.type = 'submit';
            saveBtn.disabled = isSaving;
            formActions.append(cancelBtn, saveBtn);

            form.addEventListener('submit', runAsync(async (e) => {
              e.preventDefault();
              if (savingEntryId) return;
              savingEntryId = entry.id;
              render();
              try {
                await callbacks.onUpdateEntryMeta?.(group.notePath, entry.term, {
                  roots: splitMetaInput(rootInput.value),
                  derivatives: splitMetaInput(derivInput.value),
                });
                editingEntryId = null;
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

      list.appendChild(item);
    }

    contentHost.appendChild(list);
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
      ? `${rep.newWordsCount}|${rep.reviewedCount}|${rep.masteryRatePct}|${rep.streakDays}|${rep.weakestSection?.wrongCount ?? 0}|${rep.stubbornWords.map((s) => s.id).join(',')}`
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
      if (editingEntryId && !savingEntryId && same) return;
      if (!editingEntryId || !same) {
        lastPropsSig = nextSig;
        if (editingEntryId && !nextProps.groups.some((g) => g.entries.some((e) => e.id === editingEntryId))) {
          editingEntryId = null;
        }
        if (!editingEntryId) render();
      }
    },
    destroy() {
      root.remove();
    },
  };
}
