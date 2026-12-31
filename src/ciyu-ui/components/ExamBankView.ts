import { el, applyCssProps } from '../dom';
import { createIcon } from '../icons';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import type {
  Cet6AudioAvailability,
  Cet6PaperStatus,
  ExamBankViewCallbacks,
  ExamBankViewProps,
  UIComponentHandle,
} from '../types';

function paperMetaSubtitle(
  status: Cet6PaperStatus,
  audio: Cet6AudioAvailability
): { text: string; tone?: 'ok' | 'accent' | 'warn' | 'error' } {
  if (status === 'downloading') return { text: '正在导入…', tone: 'accent' };
  if (status === 'error') return { text: '导入失败 · 可重试', tone: 'error' };
  if (status !== 'downloaded') return { text: '未导入 · 支持在线自查' };
  if (audio === 'local_ready') return { text: '已导入 · 离线音频就绪', tone: 'accent' };
  if (audio === 'unverified_transcript') return { text: '已导入 · 原文待核对', tone: 'warn' };
  if (audio === 'audio_error') return { text: '已导入 · 音频异常', tone: 'error' };
  if (audio === 'link_only') return { text: '已导入 · 在线音频', tone: 'ok' };
  return { text: '已导入', tone: 'ok' };
}

/**
 * 一、题库与一键下载（Apple Books / iOS 26 Inset Grouped 原生重构）
 * 极简无框顶栏 + 液态玻璃四/六级切换 + 年份胶囊 + 苹果分组发丝线列表；
 * 批量选择、离线音频、目录与批量删除均收纳至原生 UIMenu，主界面零按钮墙。
 */
export function createExamBankView(
  initialProps: ExamBankViewProps,
  callbacks: ExamBankViewCallbacks = {}
): UIComponentHandle<ExamBankViewProps> {
  let props = initialProps;
  let showFolderTree = false;
  let selectionMode = false;
  let yearFilter: string = 'all';
  let searchQuery = '';
  let searchExpanded = false;
  let levelLensHandle: LiquidLensHandle | null = null;
  let yearLensHandle: LiquidLensHandle | null = null;
  let searchDebounceTimer: number | null = null;
  let lastBankSig = '';

  function examBankPropsSig(p: ExamBankViewProps): string {
    const sessSig = p.sessions
      .map(
        (s) =>
          `${s.sessionId}:${s.papers
            .map((pp) => `${pp.id}:${pp.status}:${pp.audioStatus}:${pp.errorMessage ?? ''}`)
            .join(',')}`
      )
      .join(';');
    return [
      p.examLevel ?? 'cet6',
      p.vaultName,
      p.targetFolder,
      p.overallStatus,
      p.downloadedCount,
      p.totalCount,
      p.indexAvailable ? 1 : 0,
      p.indexNotePath ?? '',
      p.selectedPaperIds.join(','),
      p.progressText ?? '',
      p.progressPercent ?? '',
      p.errorMessage ?? '',
      p.mistakeCount ?? 0,
      p.offlineAudioCount ?? 0,
      p.offlineAudioUniqueCount ?? 0,
      p.offlineAudioUniqueTotal ?? 0,
      p.audioBatchBusy ?? '',
      p.audioBatchProgressText ?? '',
      p.readingTransInstalledCount ?? 0,
      p.readingTransTotalCount ?? 0,
      p.readingTransBatchBusy ?? '',
      p.readingTransBatchProgressText ?? '',
      p.autoWideExam ? 1 : 0,
      p.lastImportedPaperId ?? '',
      p.justImported ? `${p.justImported.count}:${p.justImported.primaryPaperId}` : '',
      p.duplicateClickNotice ? p.duplicateClickNotice.paperId : '',
      p.justDeleted ? `${p.justDeleted.count}:${p.justDeleted.mode}:${p.justDeleted.canUndo ? 1 : 0}` : '',
      sessSig,
    ].join('|');
  }

  const root = el('section', 'ciyu-exam-bank');
  const headHost = el('div', 'ciyu-bank-head-host');
  const searchHost = el('div', 'ciyu-bank-search-host');
  const searchCapsule = el('div', 'ciyu-glass ciyu-search-capsule ciyu-bank-search-capsule');
  searchCapsule.setAttribute('role', 'search');
  const searchIconEl = createIcon('search', 'sm');
  searchIconEl.classList.add('ciyu-search-icon');
  const searchInput = el('input', 'ciyu-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜年份、套次、文章首句或翻译主题（如 accent / 自强自立）…';
  searchInput.setAttribute('aria-label', '搜索历年真题');
  const searchClearBtn = el('button', 'ciyu-icon-btn');
  searchClearBtn.type = 'button';
  searchClearBtn.title = '清空搜索';
  searchClearBtn.setAttribute('aria-label', '清空搜索');
  searchClearBtn.hidden = true;
  searchClearBtn.appendChild(createIcon('x', 'sm'));
  searchCapsule.append(searchIconEl, searchInput, searchClearBtn);
  searchHost.appendChild(searchCapsule);
  searchHost.hidden = true;
  const listHost = el('div', 'ciyu-bank-list-host');
  root.append(headHost, searchHost, listHost);

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    searchClearBtn.hidden = !searchQuery.trim();
    if (searchDebounceTimer !== null) window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(() => {
      searchDebounceTimer = null;
      renderListOnly();
    }, 120);
  });
  searchClearBtn.addEventListener('click', () => {
    if (searchDebounceTimer !== null) {
      window.clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    searchQuery = '';
    searchInput.value = '';
    searchClearBtn.hidden = true;
    renderListOnly();
    searchInput.focus();
  });

  function render(): void {
    levelLensHandle?.destroy?.();
    levelLensHandle = null;
    yearLensHandle?.destroy?.();
    yearLensHandle = null;
    headHost.replaceChildren();
    listHost.replaceChildren();
    const isDownloading = props.overallStatus === 'downloading';
    const selectedSet = new Set(props.selectedPaperIds);
    const examLevel = props.examLevel === 'cet4' ? 'cet4' : 'cet6';
    const isCet4 = examLevel === 'cet4';
    const levelLabel = isCet4 ? '四级' : '六级';
    if (yearFilter !== 'all' && !props.sessions.some((s) => s.year === yearFilter)) {
      yearFilter = 'all';
    }

    const allPapers = props.sessions.flatMap((s) => s.papers);
    const selectedImportedIds = allPapers
      .filter((p) => selectedSet.has(p.id) && p.status === 'downloaded')
      .map((p) => p.id);
    const defaultListenPaperId =
      props.lastImportedPaperId ||
      allPapers.find((p) => p.status === 'downloaded')?.id ||
      allPapers[0]?.id ||
      '202606-1';

    const audioBusy = props.audioBatchBusy ?? null;
    const audioUniqueCount = props.offlineAudioUniqueCount ?? 0;
    const audioUniqueTotal = props.offlineAudioUniqueTotal ?? (isCet4 ? 13 : 14);
    const allAudioOffline = audioUniqueTotal > 0 && audioUniqueCount >= audioUniqueTotal;

    // 1. 苹果原生无框副顶栏：左「六级/四级」液态玻璃胶囊 + 统计，右「听力自查」+「•••」UIMenu
    const topBar = el('div', 'ciyu-apple-subbar ciyu-apple-bank-head');
    const leftGroup = el('div', 'ciyu-apple-subbar-left');

    if (callbacks.onSwitchExamLevel) {
      const levelSwitch = el('div', 'ciyu-apple-segmented ciyu-bank-level-seg');
      levelSwitch.setAttribute('role', 'tablist');
      const levels: ReadonlyArray<{ id: 'cet6' | 'cet4'; label: string }> = [
        { id: 'cet6', label: '六级' },
        { id: 'cet4', label: '四级' },
      ];
      const levelBtns: HTMLButtonElement[] = [];
      levels.forEach((lv) => {
        const active = examLevel === lv.id;
        const btn = el(
          'button',
          active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
          lv.label
        );
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(active));
        btn.disabled = isDownloading;
        levelBtns.push(btn);
        levelSwitch.appendChild(btn);
      });
      levelLensHandle = attachLiquidLens({
        container: levelSwitch,
        buttons: levelBtns,
        activeIndex: isCet4 ? 1 : 0,
        cacheKey: 'cet6-bank-level-switch',
        onSelect: (idx) => {
          const nextLv = levels[idx]?.id;
          if (nextLv && nextLv !== examLevel) {
            yearFilter = 'all';
            callbacks.onSwitchExamLevel?.(nextLv);
          }
        },
      });
      leftGroup.appendChild(levelSwitch);
    }

    leftGroup.appendChild(
      el(
        'span',
        'ciyu-apple-subbar-meta',
        `${props.downloadedCount}/${props.totalCount} 已导入`
      )
    );

    const rightGroup = el('div', 'ciyu-apple-subbar-right');
    const autoWideOn = Boolean(props.autoWideExam);
    let autoWideBtn: HTMLButtonElement | null = null;
    if (callbacks.onToggleAutoWideExam) {
      autoWideBtn = el(
        'button',
        autoWideOn
          ? 'ciyu-apple-autowide-pill ciyu-apple-autowide-pill--active'
          : 'ciyu-apple-autowide-pill'
      );
      autoWideBtn.type = 'button';
      autoWideBtn.setAttribute('aria-pressed', String(autoWideOn));
      autoWideBtn.title = autoWideOn
        ? '已开启做题自动宽屏：打开真题或精听时自动在主阅读区双栏展开（点击关闭）'
        : '开启后，点开任意真题或听力精听将自动在 Obsidian 主阅读区以双栏宽屏打开';
      autoWideBtn.append(
        createIcon(autoWideOn ? 'check' : 'arrow-up-right', 'sm'),
        el('span', undefined, '自动宽屏')
      );
      autoWideBtn.addEventListener('click', () =>
        callbacks.onToggleAutoWideExam?.(!autoWideOn)
      );
    }

    const listenQuickBtn = el('button', 'ciyu-apple-bank-cta');
    listenQuickBtn.type = 'button';
    listenQuickBtn.title = `直接进入${levelLabel}听力自查与双语原文对照`;
    listenQuickBtn.append(
      createIcon('headphones', 'sm'),
      el('span', undefined, '听力自查')
    );
    listenQuickBtn.addEventListener('click', () =>
      callbacks.onOpenPaperListening?.(defaultListenPaperId)
    );

    const moreBtn = el(
      'button',
      selectionMode
        ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
        : 'ciyu-apple-circle-btn'
    );
    moreBtn.type = 'button';
    moreBtn.title = '批量选择 · 离线听力 · 导入与目录管理';
    moreBtn.setAttribute('aria-label', '真题库更多操作');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.appendChild(createIcon('sliders', 'sm'));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const items: AppleMenuItem[] = [
        ...(callbacks.onToggleAutoWideExam
          ? [
              {
                label: '写题库时自动宽屏',
                subtitle: autoWideOn
                  ? '已开启 · 打开原卷或听力精听自动进入主区双栏'
                  : '关闭中 · 开启后点开真题直接以宽屏双栏展开',
                icon: 'arrow-up-right' as const,
                checked: autoWideOn,
                onSelect: () => callbacks.onToggleAutoWideExam?.(!autoWideOn),
              },
              { type: 'separator' as const },
            ]
          : []),
        {
          label: selectionMode ? '退出批量选择' : '选择套卷（批量操作）',
          subtitle: selectionMode ? '返回纯净浏览模式' : '勾选多套真题批量下载或删除',
          icon: 'check-circle-2',
          checked: selectionMode,
          disabled: isDownloading,
          onSelect: () => {
            selectionMode = !selectionMode;
            render();
          },
        },
        {
          label: `一键下载全部${levelLabel}真题 (${props.totalCount})`,
          subtitle: `写入 ${props.vaultPaths.rootFolder}/ 并自动更新真题索引`,
          icon: 'sparkles',
          disabled: isDownloading,
          onSelect: () => callbacks.onDownloadAllPapers?.(),
        },
      ];

      if (callbacks.onBatchDownloadAudio || callbacks.onBatchUninstallAudio) {
        items.push({ type: 'separator' });
        if (callbacks.onBatchDownloadAudio) {
          items.push({
            label:
              audioBusy === 'downloading'
                ? '正在下载离线听力…'
                : allAudioOffline
                ? `${levelLabel}听力已全部离线`
                : `一键下载${levelLabel}离线听力`,
            subtitle: `已缓存 ${audioUniqueCount} / ${audioUniqueTotal} 套官方 MP3 · 断网可用`,
            icon: allAudioOffline ? 'check' : 'download',
            checked: allAudioOffline,
            disabled: Boolean(audioBusy) || isDownloading || allAudioOffline,
            onSelect: () => callbacks.onBatchDownloadAudio?.(examLevel),
          });
        }
        if (callbacks.onBatchUninstallAudio && audioUniqueCount > 0) {
          items.push({
            label: `卸载全部${levelLabel}离线音频 (${audioUniqueCount})`,
            subtitle: '释放存储空间，保留试卷与双语原文（仍可在线播放）',
            icon: 'trash-2',
            destructive: true,
            disabled: Boolean(audioBusy) || isDownloading,
            onSelect: () => callbacks.onBatchUninstallAudio?.(examLevel),
          });
        }
      }

      const readingTransCount = props.readingTransInstalledCount ?? 0;
      const readingTransTotal = props.readingTransTotalCount ?? props.totalCount;
      const readingTransBusy = props.readingTransBatchBusy ?? null;
      const allReadingTransInstalled = readingTransTotal > 0 && readingTransCount >= readingTransTotal;

      if (callbacks.onBatchDownloadReadingTranslations || callbacks.onBatchUninstallReadingTranslations) {
        items.push({ type: 'separator' });
        if (callbacks.onBatchDownloadReadingTranslations) {
          items.push({
            label:
              readingTransBusy === 'downloading'
                ? '正在下载阅读译文库…'
                : allReadingTransInstalled
                ? `${levelLabel}阅读译文库已就绪`
                : `一键下载${levelLabel}阅读译文对照库`,
            subtitle: `已安装 ${readingTransCount} / ${readingTransTotal} 套完整文章译文 · 宽屏右侧秒开对照`,
            icon: allReadingTransInstalled ? 'check' : 'languages',
            checked: allReadingTransInstalled,
            disabled: Boolean(readingTransBusy) || isDownloading || allReadingTransInstalled,
            onSelect: () => callbacks.onBatchDownloadReadingTranslations?.(examLevel),
          });
        }
        if (callbacks.onBatchUninstallReadingTranslations && readingTransCount > 0) {
          items.push({
            label: `一键删除${levelLabel}阅读译文库 (${readingTransCount})`,
            subtitle: '释放库内阅读译文文件，随时可离线重新下载',
            icon: 'trash-2',
            destructive: true,
            disabled: Boolean(readingTransBusy) || isDownloading,
            onSelect: () => callbacks.onBatchUninstallReadingTranslations?.(examLevel),
          });
        }
      }

      items.push(
        { type: 'separator' },
        {
          label: '导入样卷或本地试卷',
          subtitle: '支持 PDF / TXT / Markdown 真题导入',
          icon: 'file-plus',
          disabled: isDownloading,
          onSelect: () => callbacks.onOpenImportModal?.(),
        },
        {
          label: '更换存储目录',
          subtitle: `当前目录：${props.vaultPaths.rootFolder}/`,
          icon: 'folder',
          disabled: isDownloading,
          onSelect: () => callbacks.onPickTargetFolder?.(),
        },
        ...(props.indexNotePath && callbacks.onOpenCet6Index
          ? [
              {
                label: '打开真题索引笔记',
                subtitle: props.indexNotePath,
                icon: 'file-text' as const,
                onSelect: () => callbacks.onOpenCet6Index?.(),
              },
            ]
          : []),
        {
          label: showFolderTree ? '收起目录结构' : '查看库内目录结构',
          subtitle: '预览真题、听力原文与错题本保存路径',
          icon: 'list',
          checked: showFolderTree,
          onSelect: () => {
            showFolderTree = !showFolderTree;
            render();
          },
        }
      );

      if (props.downloadedCount > 0) {
        const deleteTargets =
          selectedImportedIds.length > 0
            ? selectedImportedIds
            : allPapers.filter((p) => p.status === 'downloaded').map((p) => p.id);
        items.push(
          { type: 'separator' },
          {
            label:
              selectedImportedIds.length > 0
                ? `删除已选真题 (${selectedImportedIds.length})`
                : `批量管理 / 删除真题 (${props.downloadedCount})`,
            subtitle: '支持安全移入回收站并随时撤销恢复',
            icon: 'trash-2',
            destructive: true,
            disabled: isDownloading,
            onSelect: () => callbacks.onRequestBatchDeletePapers?.(deleteTargets),
          }
        );
      }

      toggleAppleMenu(moreBtn, items, { align: 'right', minWidth: 256 });
    });

    const searchToggleBtn = el(
      'button',
      searchExpanded || searchQuery.trim()
        ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
        : 'ciyu-apple-circle-btn'
    );
    searchToggleBtn.type = 'button';
    searchToggleBtn.title = '按年份、文章首句或主题搜索真题（如 accent / 自强自立）';
    searchToggleBtn.setAttribute('aria-label', '搜索历年真题');
    searchToggleBtn.setAttribute('aria-pressed', String(searchExpanded || Boolean(searchQuery.trim())));
    searchToggleBtn.appendChild(createIcon('search', 'sm'));
    searchToggleBtn.addEventListener('click', () => {
      searchExpanded = !searchExpanded;
      searchHost.hidden = !searchExpanded && !searchQuery.trim();
      searchToggleBtn.classList.toggle('ciyu-apple-circle-btn--active', !searchHost.hidden);
      searchToggleBtn.setAttribute('aria-pressed', String(!searchHost.hidden));
      if (!searchHost.hidden) {
        searchInput.focus();
      }
    });

    const bankNoticeToggle = el('button', 'ciyu-index-notice-btn');
    bankNoticeToggle.type = 'button';
    bankNoticeToggle.title = '查看套卷编号说明';
    bankNoticeToggle.setAttribute('aria-label', '查看套卷编号说明');
    bankNoticeToggle.setAttribute('aria-expanded', 'false');
    bankNoticeToggle.appendChild(createIcon('alert-circle', 'sm'));
    leftGroup.appendChild(bankNoticeToggle);

    const numberingNote = el('div', 'ciyu-exam-bank-notice ciyu-exam-bank-notice--collapsible');
    numberingNote.setAttribute('role', 'note');
    numberingNote.hidden = true;
    const noteBody = el('p', 'ciyu-exam-bank-notice-text');
    noteBody.append(
      el('strong', 'ciyu-exam-bank-notice-title', '套卷编号提示：'),
      document.createTextNode(
        '全国四六级考场原卷无统一套次号，若与纸质书编号不同，点右侧搜索文章首句或主题即可定位。'
      )
    );
    numberingNote.appendChild(noteBody);
    bankNoticeToggle.addEventListener('click', () => {
      const nextOpen = numberingNote.hidden;
      numberingNote.hidden = !nextOpen;
      bankNoticeToggle.setAttribute('aria-expanded', String(nextOpen));
      bankNoticeToggle.classList.toggle('ciyu-index-notice-btn--active', nextOpen);
    });

    if (autoWideBtn) rightGroup.appendChild(autoWideBtn);
    rightGroup.append(searchToggleBtn, listenQuickBtn, moreBtn);
    topBar.append(leftGroup, rightGroup);

    headHost.append(topBar, numberingNote);
    searchHost.hidden = !searchExpanded && !searchQuery.trim();

    if (showFolderTree) {
      const treePre = el('pre', 'ciyu-vault-tree');
      const r = props.vaultPaths.rootFolder || '词屿';
      treePre.textContent =
        `${r}/\n` +
        `  ${isCet4 ? '四级题库' : '六级题库'}/\n` +
        `    真题索引.md\n` +
        `    历年真题/\n` +
        `    阅读译文/\n` +
        `    听力原文/\n` +
        `    听力音频/\n` +
        `  错题本/\n` +
        `    ${levelLabel}错题索引.md`;
      headHost.appendChild(treePre);
    }

    if (audioBusy && props.audioBatchProgressText) {
      const audioProg = el('div', 'ciyu-banner ciyu-banner--info');
      const m = el('div', 'ciyu-banner-main');
      m.append(el('span', 'ciyu-spinner'), el('span', undefined, props.audioBatchProgressText));
      audioProg.appendChild(m);
      headHost.appendChild(audioProg);
    }

    if (props.readingTransBatchBusy && props.readingTransBatchProgressText) {
      const rtProg = el('div', 'ciyu-banner ciyu-banner--info');
      const m = el('div', 'ciyu-banner-main');
      m.append(el('span', 'ciyu-spinner'), el('span', undefined, props.readingTransBatchProgressText));
      rtProg.appendChild(m);
      headHost.appendChild(rtProg);
    }

    // 2. 导入成功即时直达横幅（「打开试卷」与「打开索引」）
    if (props.justImported && !isDownloading) {
      const okBanner = el('div', 'ciyu-banner ciyu-banner--ok');
      okBanner.setAttribute('role', 'status');
      const main = el('div', 'ciyu-banner-main');
      main.append(
        createIcon('check', 'sm'),
        el(
          'span',
          undefined,
          `已成功导入 ${props.justImported.count} 套真题并更新「真题索引.md」。`
        )
      );
      const btns = el('div', 'ciyu-toolbar-actions');
      const openPaperBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '打开试卷');
      openPaperBtn.type = 'button';
      openPaperBtn.addEventListener('click', () =>
        callbacks.onOpenPaperReader?.(props.justImported!.primaryPaperId)
      );
      const openIdxBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '打开索引');
      openIdxBtn.type = 'button';
      openIdxBtn.addEventListener('click', () => callbacks.onOpenCet6Index?.());
      btns.append(openPaperBtn, openIdxBtn);
      okBanner.append(main, btns);
      headHost.appendChild(okBanner);
    }

    // 3. 重复点击已导入套卷的防覆盖保护横幅
    if (props.duplicateClickNotice) {
      const dup = props.duplicateClickNotice;
      const dupBanner = el('div', 'ciyu-banner ciyu-banner--info');
      dupBanner.setAttribute('role', 'status');
      const main = el('div', 'ciyu-banner-main');
      main.append(
        createIcon('shield-alert', 'sm'),
        el(
          'span',
          undefined,
          `「${dup.title}」已导入在库内。为保护你写过的批注，未覆盖原文件。`
        )
      );
      const btns = el('div', 'ciyu-toolbar-actions');
      const openExisting = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '打开已有试卷');
      openExisting.type = 'button';
      openExisting.addEventListener('click', () => callbacks.onOpenPaperReader?.(dup.paperId));

      const openMd = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '打开笔记文件');
      openMd.type = 'button';
      openMd.addEventListener('click', () =>
        callbacks.onOpenPaperNote?.(dup.paperId, dup.notePath)
      );

      const dismiss = el('button', 'ciyu-icon-btn');
      dismiss.type = 'button';
      dismiss.title = '关闭提示';
      dismiss.setAttribute('aria-label', '关闭提示');
      dismiss.appendChild(createIcon('x', 'sm'));
      dismiss.addEventListener('click', () => callbacks.onDismissDuplicateNotice?.());

      btns.append(openExisting, openMd, dismiss);
      dupBanner.append(main, btns);
      headHost.appendChild(dupBanner);
    }

    // 3b. 删除真题完成反馈横幅（移入回收站时支持一键撤销恢复）
    if (props.justDeleted && !isDownloading) {
      const delBanner = el('div', 'ciyu-banner ciyu-banner--info');
      delBanner.setAttribute('role', 'status');
      const main = el('div', 'ciyu-banner-main');
      main.append(
        createIcon('check', 'sm'),
        el(
          'span',
          undefined,
          props.justDeleted.mode === 'trash'
            ? `已将 ${props.justDeleted.count} 套真题安全移入「词屿/回收站」。`
            : `已从库中彻底删除 ${props.justDeleted.count} 套真题。`
        )
      );
      const btns = el('div', 'ciyu-toolbar-actions');
      if (props.justDeleted.canUndo) {
        const undoBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        undoBtn.type = 'button';
        undoBtn.append(createIcon('undo-2', 'sm'), el('span', undefined, '撤销删除'));
        undoBtn.addEventListener('click', () => callbacks.onUndoLastDelete?.());
        btns.appendChild(undoBtn);
      }
      const closeDel = el('button', 'ciyu-icon-btn');
      closeDel.type = 'button';
      closeDel.title = '关闭删除提示';
      closeDel.setAttribute('aria-label', '关闭删除提示');
      closeDel.appendChild(createIcon('x', 'sm'));
      closeDel.addEventListener('click', () => callbacks.onDismissDeleteNotice?.());
      btns.appendChild(closeDel);
      delBanner.append(main, btns);
      headHost.appendChild(delBanner);
    }

    // 4. 下载进度 / 部分成功 / 失败重试状态条
    const failed = allPapers.filter((p) => p.status === 'error');
    const failedIds = failed.map((p) => p.id);

    if (props.overallStatus === 'downloading') {
      const banner = el('div', 'ciyu-banner ciyu-banner--info');
      banner.setAttribute('aria-live', 'polite');
      const main = el('div', 'ciyu-banner-main');
      main.append(
        el('span', 'ciyu-spinner'),
        el('span', undefined, props.progressText ?? '正在创建词屿目录并写入排版后的 Markdown 真题…')
      );
      banner.appendChild(main);
      if (typeof props.progressPercent === 'number') {
        const track = el('div', 'ciyu-progress-track');
        applyCssProps(track, { 'width': '100%' });
        const fill = el('div', 'ciyu-progress-fill');
        fill.style.width = `${Math.max(6, Math.min(100, props.progressPercent))}%`;
        track.appendChild(fill);
        banner.appendChild(track);
      }
      headHost.appendChild(banner);
    } else if (props.overallStatus === 'partial' && failedIds.length > 0) {
      const first = failed[0];
      const target = failed.length === 1
        ? `${first.year}.${first.month.replace(/\D/g, '').padStart(2, '0')} 第 ${first.setNumber} 套`
        : `${failed.length} 套`;
      const retryStrip = el('div', 'ciyu-bank-inline-retry');
      retryStrip.setAttribute('role', 'status');
      retryStrip.appendChild(el('span', 'ciyu-bank-inline-retry-text', `● ${target}导入失败`));
      const retryBtn = el('button', 'ciyu-bank-inline-retry-btn', failed.length === 1 ? '重试' : '重试失败项');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => callbacks.onRetryFailedPapers?.(failedIds));
      retryStrip.appendChild(retryBtn);
      headHost.appendChild(retryStrip);
    } else if (props.overallStatus === 'error') {
      const banner = el('div', 'ciyu-banner ciyu-banner--error');
      banner.setAttribute('role', 'alert');
      const main = el('div', 'ciyu-banner-main');
      main.append(
        createIcon('alert-circle', 'sm'),
        el('span', undefined, props.errorMessage ?? '在线题库源暂不可达，请检查网络后重试。')
      );
      const retryBtn = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm');
      retryBtn.type = 'button';
      retryBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重试下载'));
      retryBtn.addEventListener('click', () =>
        callbacks.onRetryFailedPapers?.(
          failedIds.length ? failedIds : Array.from(selectedSet)
        )
      );
      banner.append(main, retryBtn);
      headHost.appendChild(banner);
    }

    // 5. 年份液态玻璃拖拽分段胶囊（与底部导航一致的真光学水滴）
    const years = Array.from(new Set(props.sessions.map((s) => s.year)));
    const yearOptions = [{ id: 'all', label: '全部' }, ...years.map((yr) => ({ id: yr, label: `${yr}` }))];
    const yearNav = el('div', 'ciyu-apple-segmented ciyu-apple-year-seg');
    yearNav.setAttribute('role', 'tablist');
    const yearBtns: HTMLButtonElement[] = [];
    let activeYrIdx = 0;
    yearOptions.forEach((opt, idx) => {
      const active = yearFilter === opt.id;
      if (active) activeYrIdx = idx;
      const btn = el(
        'button',
        active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
        opt.label
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(active));
      yearBtns.push(btn);
      yearNav.appendChild(btn);
    });
    yearLensHandle = attachLiquidLens({
      container: yearNav,
      buttons: yearBtns,
      activeIndex: activeYrIdx,
      cacheKey: `cet6-bank-year-${examLevel}`,
      onSelect: (idx) => {
        const picked = yearOptions[idx]?.id;
        if (picked && picked !== yearFilter) {
          yearFilter = picked;
          yearBtns.forEach((b, bi) => {
            const act = bi === idx;
            b.classList.toggle('ciyu-apple-seg-btn--active', act);
            b.setAttribute('aria-selected', String(act));
          });
          yearLensHandle?.setActive(idx);
          renderListOnly();
        }
      },
    });
    headHost.appendChild(yearNav);

    // 5b. 按需展开的 iOS 批量选择条（平时完全隐藏，进入「选择」模式才浮现）
    if (selectionMode) {
      const batchBar = el('div', 'ciyu-apple-batch-bar');
      const batchLeft = el('div', 'ciyu-toolbar-actions');

      const allBtn = el('button', 'ciyu-apple-text-btn', '全选');
      allBtn.type = 'button';
      allBtn.disabled = isDownloading || selectedSet.size === props.totalCount;
      allBtn.addEventListener('click', () => callbacks.onSelectAllPapers?.());

      const clrBtn = el('button', 'ciyu-apple-text-btn', '清空');
      clrBtn.type = 'button';
      clrBtn.disabled = isDownloading || selectedSet.size === 0;
      clrBtn.addEventListener('click', () => callbacks.onClearSelection?.());

      batchLeft.append(allBtn, clrBtn);

      const batchRight = el('div', 'ciyu-toolbar-actions');
      const dlSelBtn = el(
        'button',
        'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
        selectedSet.size > 0 ? `下载 (${selectedSet.size})` : '下载所选'
      );
      dlSelBtn.type = 'button';
      dlSelBtn.disabled = isDownloading || selectedSet.size === 0;
      dlSelBtn.addEventListener('click', () =>
        callbacks.onDownloadAndImportSelected?.(Array.from(selectedSet))
      );

      if (selectedImportedIds.length > 0) {
        const delSelBtn = el('button', 'ciyu-apple-text-btn ciyu-apple-text-btn--danger', `删除 (${selectedImportedIds.length})`);
        delSelBtn.type = 'button';
        delSelBtn.disabled = isDownloading;
        delSelBtn.addEventListener('click', () =>
          callbacks.onRequestBatchDeletePapers?.(selectedImportedIds)
        );
        batchRight.appendChild(delSelBtn);
      }

      const doneBtn = el('button', 'ciyu-apple-text-btn', '完成');
      doneBtn.type = 'button';
      doneBtn.addEventListener('click', () => {
        selectionMode = false;
        render();
      });

      batchRight.append(dlSelBtn, doneBtn);
      batchBar.append(batchLeft, batchRight);
      headHost.appendChild(batchBar);
    }

    renderListOnly();
  }

  function renderListOnly(): void {
    listHost.replaceChildren();
    const isDownloading = props.overallStatus === 'downloading';
    const selectedSet = new Set(props.selectedPaperIds);
    const q = searchQuery.trim().toLowerCase();

    // 6. Apple Inset Grouped 按考次分组列表（支持年份筛选 + 文章首句/主题/年份秒搜）
    const groupsWrap = el('div', 'ciyu-apple-bank-groups');
    const yearScopedSessions =
      yearFilter === 'all'
        ? props.sessions
        : props.sessions.filter((s) => s.year === yearFilter);

    const visibleSessions = q
      ? yearScopedSessions
          .map((session) => {
            const sessionHaystack = `${session.year}年${session.month} ${session.year} ${session.month} ${session.sessionId}`.toLowerCase();
            const papers = session.papers.filter((paper) => {
              const hay = [
                sessionHaystack,
                paper.id,
                paper.title,
                `第 ${paper.setNumber} 套`,
                `第${paper.setNumber}套`,
                `卷${paper.setNumber}`,
                paper.searchKeywords || '',
              ]
                .join(' ')
                .toLowerCase();
              return hay.includes(q);
            });
            return { ...session, papers };
          })
          .filter((s) => s.papers.length > 0)
      : yearScopedSessions;

    if (visibleSessions.length === 0) {
      const emptyBox = el('div', 'ciyu-surface ciyu-bank-empty-search');
      emptyBox.appendChild(
        el(
          'p',
          undefined,
          q
            ? `未找到匹配「${searchQuery.trim()}」的真题，可试试搜索文章首句英文词、翻译主题或年份`
            : '当前筛选下暂无真题'
        )
      );
      if (q) {
        const resetBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '清空搜索');
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', () => {
          searchQuery = '';
          searchInput.value = '';
          searchClearBtn.hidden = true;
          renderListOnly();
          searchInput.focus();
        });
        emptyBox.appendChild(resetBtn);
      }
      listHost.appendChild(emptyBox);
      return;
    }

    for (const session of visibleSessions) {
      const section = el('div', 'ciyu-apple-bank-section');
      const secHead = el('div', 'ciyu-apple-bank-section-head');
      const readyInSession = session.papers.filter((p) => p.status === 'downloaded').length;

      if (selectionMode) {
        const secLbl = el('label', 'ciyu-check-pill-left');
        applyCssProps(secLbl, { 'cursor': 'pointer' });
        const sessionCb = el('input');
        sessionCb.type = 'checkbox';
        sessionCb.disabled = isDownloading;
        sessionCb.checked = session.papers.every((p) => selectedSet.has(p.id));
        sessionCb.addEventListener('change', () =>
          callbacks.onToggleSessionSelect?.(session.sessionId, sessionCb.checked)
        );
        secLbl.append(
          sessionCb,
          el('span', 'ciyu-apple-section-caption', `${session.year} 年 ${session.month}`)
        );
        secHead.appendChild(secLbl);
      } else {
        secHead.appendChild(
          el('span', 'ciyu-apple-section-caption', `${session.year} 年 ${session.month}`)
        );
      }

      secHead.appendChild(
        el(
          'span',
          'ciyu-apple-section-count',
          readyInSession === session.papers.length
            ? `${readyInSession}/${session.papers.length} 已就绪`
            : `${readyInSession}/${session.papers.length}`
        )
      );

      const card = el('ul', 'ciyu-surface ciyu-apple-inset-list');
      for (const paper of session.papers) {
        const rowClickable = selectionMode || paper.status === 'downloaded' || (!isDownloading && (paper.status === 'not_downloaded' || paper.status === 'error'));
        const row = el(
          'li',
          rowClickable ? 'ciyu-apple-paper-row ciyu-apple-paper-row--clickable' : 'ciyu-apple-paper-row'
        );
        if (rowClickable) {
          row.title = selectionMode
            ? `点击勾选或取消「${paper.title}」`
            : paper.status === 'downloaded'
            ? `点击打开「${paper.title}」`
            : `点击导入「${paper.title}」`;
          row.addEventListener('click', (ev) => {
            if ((ev.target as HTMLElement | null)?.closest('button, input, label')) return;
            if (selectionMode) {
              if (!isDownloading) callbacks.onTogglePaperSelect?.(paper.id, !selectedSet.has(paper.id));
            } else if (paper.status === 'downloaded') {
              callbacks.onOpenPaperReader?.(paper.id);
            } else if (!isDownloading && (paper.status === 'not_downloaded' || paper.status === 'error')) {
              callbacks.onDownloadSinglePaper?.(paper.id);
            }
          });
        }
        const left = el('div', 'ciyu-apple-paper-row-main');

        if (selectionMode) {
          const cb = el('input');
          cb.type = 'checkbox';
          cb.disabled = isDownloading;
          cb.checked = selectedSet.has(paper.id);
          cb.addEventListener('change', () =>
            callbacks.onTogglePaperSelect?.(paper.id, cb.checked)
          );
          left.appendChild(cb);
        }

        const textWrap = el('div', 'ciyu-apple-paper-row-text');
        textWrap.appendChild(el('span', 'ciyu-apple-paper-row-title', `第 ${paper.setNumber} 套`));
        const sub = paperMetaSubtitle(paper.status, paper.audioStatus);
        const subEl = el(
          'span',
          sub.tone ? `ciyu-apple-paper-row-sub ciyu-apple-paper-row-sub--${sub.tone}` : 'ciyu-apple-paper-row-sub',
          sub.text
        );
        if (paper.errorMessage) subEl.title = paper.errorMessage;
        textWrap.appendChild(subEl);
        left.appendChild(textWrap);

        const actions = el('div', 'ciyu-apple-paper-row-actions');
        if (paper.status === 'downloaded') {
          const openBtn = el('button', 'ciyu-apple-row-pill ciyu-apple-row-pill--quiet', '原卷');
          openBtn.type = 'button';
          openBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onOpenPaperReader?.(paper.id);
          });

          const listenBtn = el('button', 'ciyu-apple-row-icon-btn');
          listenBtn.type = 'button';
          listenBtn.title = '听力自查与双语原文';
          listenBtn.setAttribute('aria-label', `精听 ${paper.title}`);
          listenBtn.appendChild(createIcon('headphones', 'sm'));
          listenBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onOpenPaperListening?.(paper.id);
          });

          const rowMoreBtn = el('button', 'ciyu-apple-row-icon-btn ciyu-apple-row-icon-btn--ghost');
          rowMoreBtn.type = 'button';
          rowMoreBtn.title = '更多操作';
          rowMoreBtn.setAttribute('aria-label', `${paper.title} 更多操作`);
          rowMoreBtn.setAttribute('aria-haspopup', 'menu');
          rowMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
          rowMoreBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const rowItems: AppleMenuItem[] = [
              {
                label: '打开完整原卷',
                subtitle: paper.title,
                icon: 'book-open',
                onSelect: () => callbacks.onOpenPaperReader?.(paper.id),
              },
              {
                label: '启动听力自查',
                subtitle: '分题组精听 · 双语原文对照',
                icon: 'headphones',
                onSelect: () => callbacks.onOpenPaperListening?.(paper.id),
              },
            ];
            if (paper.notePath) {
              rowItems.push({
                label: '打开 Markdown 笔记',
                subtitle: paper.notePath,
                icon: 'file-text',
                onSelect: () => callbacks.onOpenPaperNote?.(paper.id, paper.notePath!),
              });
            }
            rowItems.push(
              { type: 'separator' },
              {
                label: '删除此套真题',
                subtitle: '支持移入回收站随时恢复',
                icon: 'trash-2',
                destructive: true,
                onSelect: () =>
                  callbacks.onRequestDeleteSinglePaper
                    ? callbacks.onRequestDeleteSinglePaper(paper.id)
                    : callbacks.onRequestBatchDeletePapers?.([paper.id]),
              }
            );
            toggleAppleMenu(rowMoreBtn, rowItems, { align: 'right', minWidth: 232 });
          });

          actions.append(openBtn, listenBtn, rowMoreBtn);
        } else if (paper.status === 'downloading') {
          actions.appendChild(el('span', 'ciyu-apple-subbar-meta', '导入中…'));
        } else if (paper.status === 'error') {
          const retryOne = el('button', 'ciyu-apple-row-pill ciyu-apple-row-pill--muted', '重试');
          retryOne.type = 'button';
          retryOne.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onDownloadSinglePaper?.(paper.id);
          });
          actions.appendChild(retryOne);
        } else {
          const dlOne = el('button', 'ciyu-apple-row-pill ciyu-apple-row-pill--muted', '下载');
          dlOne.type = 'button';
          dlOne.disabled = isDownloading;
          dlOne.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onDownloadSinglePaper?.(paper.id);
          });

          const listenQuick = el('button', 'ciyu-apple-row-icon-btn');
          listenQuick.type = 'button';
          listenQuick.disabled = isDownloading;
          listenQuick.title = '直接在线启动本套听力自查';
          listenQuick.setAttribute('aria-label', `在线精听 ${paper.title}`);
          listenQuick.appendChild(createIcon('headphones', 'sm'));
          listenQuick.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onOpenPaperListening?.(paper.id);
          });

          actions.append(dlOne, listenQuick);
        }

        row.append(left, actions);
        card.appendChild(row);
      }

      section.append(secHead, card);
      groupsWrap.appendChild(section);
    }

    listHost.appendChild(groupsWrap);
  }

  function renderWithScrollRestore(): void {
    const scrollHost = root.closest<HTMLElement>('.ciyu-sidebar-body');
    const savedTop = scrollHost ? scrollHost.scrollTop : -1;
    render();
    if (savedTop > 0 && scrollHost) {
      scrollHost.scrollTop = savedTop;
    }
  }

  render();
  lastBankSig = examBankPropsSig(props);

  return {
    element: root,
    update(nextProps) {
      props = nextProps;
      const nextSig = examBankPropsSig(props);
      if (nextSig === lastBankSig) return;
      lastBankSig = nextSig;
      renderWithScrollRestore();
    },
    destroy() {
      if (searchDebounceTimer !== null) {
        window.clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      levelLensHandle?.destroy?.();
      levelLensHandle = null;
      yearLensHandle?.destroy?.();
      yearLensHandle = null;
      root.remove();
    },
  };
}
