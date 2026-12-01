import { el, applyCssProps } from '../dom';
import { createIcon } from '../icons';
import type {
  Cet6AudioAvailability,
  Cet6OverallStatus,
  Cet6PaperStatus,
  ExamBankViewCallbacks,
  ExamBankViewProps,
  UIComponentHandle,
} from '../types';

function overallStatusMeta(
  status: Cet6OverallStatus,
  downloadedCount: number,
  totalCount: number
): { text: string; cls: string } {
  switch (status) {
    case 'downloaded':
      return { text: `已导入 ${downloadedCount} / ${totalCount}`, cls: 'ciyu-badge ciyu-badge--ok' };
    case 'downloading':
      return { text: `导入中 ${downloadedCount} / ${totalCount}`, cls: 'ciyu-badge ciyu-badge--accent' };
    case 'partial':
      return { text: `部分已导入 ${downloadedCount} / ${totalCount}`, cls: 'ciyu-badge ciyu-badge--warn' };
    case 'error':
      return { text: '下载异常', cls: 'ciyu-badge ciyu-badge--error' };
    case 'not_downloaded':
    default:
      return { text: `待导入 0 / ${totalCount}`, cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

function paperStatusBadge(status: Cet6PaperStatus): { text: string; cls: string } {
  switch (status) {
    case 'downloaded':
      return { text: '已导入', cls: 'ciyu-badge ciyu-badge--ok' };
    case 'downloading':
      return { text: '导入中…', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'error':
      return { text: '失败', cls: 'ciyu-badge ciyu-badge--error' };
    case 'not_downloaded':
    default:
      return { text: '未导入', cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

function audioBadgeMeta(audio: Cet6AudioAvailability): { text: string; cls: string } | null {
  switch (audio) {
    case 'local_ready':
      return { text: '音频就绪', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'link_only':
      return { text: '在线音频', cls: 'ciyu-badge ciyu-badge--neutral' };
    case 'unverified_transcript':
      return { text: '原文待核对', cls: 'ciyu-badge ciyu-badge--warn' };
    case 'audio_error':
      return { text: '音频异常', cls: 'ciyu-badge ciyu-badge--error' };
    case 'no_audio':
    default:
      return null;
  }
}

/**
 * 一、题库与一键下载（最高优先级）
 * 按年份、月份、套卷直接浏览与勾选真题；
 * 支持下载单套、勾选多套（「下载并导入文字版」）与「一键下载全部」；
 * 自动展示库内默认目录结构、导入成功直达「打开试卷 / 打开索引」、重复点击防覆盖提示与失败重试。
 */
export function createExamBankView(
  initialProps: ExamBankViewProps,
  callbacks: ExamBankViewCallbacks = {}
): UIComponentHandle<ExamBankViewProps> {
  let props = initialProps;
  let showFolderTree = false;
  let showMoreTools = false;
  let yearFilter: string = 'all';

  const root = el('section', 'ciyu-exam-bank');
  root.setAttribute('aria-label', '四六级真题题库与一键下载');

  function render(): void {
    root.replaceChildren();
    const isDownloading = props.overallStatus === 'downloading';
    const selectedSet = new Set(props.selectedPaperIds);
    const examLevel = props.examLevel === 'cet4' ? 'cet4' : 'cet6';
    const isCet4 = examLevel === 'cet4';
    if (yearFilter !== 'all' && !props.sessions.some((s) => s.year === yearFilter)) {
      yearFilter = 'all';
    }

    // 1. 极简顶部 Hero 卡（默认仅展示标题状态 + 2 枚核心按钮，其余路径/批量管理收纳进「管理」抽屉）
    const vaultCard = el('div', 'ciyu-surface ciyu-exam-hero');

    const heroTop = el('div', 'ciyu-exam-hero-top');
    const titleWrap = el('div');
    titleWrap.append(
      el(
        'h3',
        'ciyu-exam-hero-title',
        isCet4 ? '四级历年真题（2023 – 2026）' : '六级历年真题（2024 – 2026）'
      ),
      el(
        'p',
        'ciyu-exam-hero-sub',
        `保存至 ${props.vaultPaths.rootFolder}/ · 支持在线精听与 Markdown 真题导入`
      )
    );

    const heroRight = el('div', 'ciyu-toolbar-actions');
    if (callbacks.onSwitchExamLevel) {
      const levelSwitch = el('div', 'ciyu-level-switch');
      levelSwitch.setAttribute('role', 'tablist');
      levelSwitch.setAttribute('aria-label', '切换四级或六级题库');
      const levels: ReadonlyArray<{ id: 'cet6' | 'cet4'; label: string }> = [
        { id: 'cet6', label: '六级' },
        { id: 'cet4', label: '四级' },
      ];
      for (const lv of levels) {
        const btn = el(
          'button',
          examLevel === lv.id ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
          lv.label
        );
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(examLevel === lv.id));
        btn.disabled = isDownloading;
        btn.addEventListener('click', () => {
          if (examLevel !== lv.id) {
            yearFilter = 'all';
            callbacks.onSwitchExamLevel?.(lv.id);
          }
        });
        levelSwitch.appendChild(btn);
      }
      heroRight.appendChild(levelSwitch);
    }
    const statusMeta = overallStatusMeta(
      props.overallStatus,
      props.downloadedCount,
      props.totalCount
    );
    const manageBtn = el(
      'button',
      showMoreTools ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      showMoreTools ? '收起管理' : '管理'
    );
    manageBtn.type = 'button';
    manageBtn.setAttribute('aria-expanded', String(showMoreTools));
    manageBtn.addEventListener('click', () => {
      showMoreTools = !showMoreTools;
      render();
    });
    heroRight.append(el('span', statusMeta.cls, statusMeta.text), manageBtn);
    heroTop.append(titleWrap, heroRight);
    vaultCard.appendChild(heroTop);

    const allPapers = props.sessions.flatMap((s) => s.papers);
    const selectedImportedIds = allPapers
      .filter((p) => selectedSet.has(p.id) && p.status === 'downloaded')
      .map((p) => p.id);
    const defaultListenPaperId =
      props.lastImportedPaperId ||
      allPapers.find((p) => p.status === 'downloaded')?.id ||
      allPapers[0]?.id ||
      '202606-1';

    // 主操作区：仅保留最高频两枚按钮（下载所选 + 启动听力自查）
    const ctaGrid = el('div', 'ciyu-exam-cta-grid');

    const primaryBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    primaryBtn.type = 'button';
    primaryBtn.disabled = isDownloading || selectedSet.size === 0;
    primaryBtn.append(
      createIcon('download', 'sm'),
      el(
        'span',
        undefined,
        isDownloading
          ? '正在下载并导入…'
          : selectedSet.size > 0
          ? `下载所选 (${selectedSet.size})`
          : '勾选套卷后下载'
      )
    );
    primaryBtn.addEventListener('click', () =>
      callbacks.onDownloadAndImportSelected?.(Array.from(selectedSet))
    );

    const selfCheckBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
    selfCheckBtn.type = 'button';
    selfCheckBtn.title = isCet4
      ? '在扩展内直接启动四级听力自查、在线播放与原文对照'
      : '在扩展内直接启动六级听力自查、在线播放与原文对照';
    selfCheckBtn.append(
      createIcon('headphones', 'sm'),
      el('span', undefined, '启动听力自查')
    );
    selfCheckBtn.addEventListener('click', () =>
      callbacks.onOpenPaperListening?.(defaultListenPaperId)
    );

    ctaGrid.append(primaryBtn, selfCheckBtn);
    vaultCard.appendChild(ctaGrid);

    // 离线听力一键管理栏（随时一键下载或卸载当前级别的全部官方听力音频，方便按需管理空间）
    if (callbacks.onBatchDownloadAudio || callbacks.onBatchUninstallAudio) {
      const levelLabel = isCet4 ? '四级' : '六级';
      const audioBusy = props.audioBatchBusy ?? null;
      const audioUniqueCount = props.offlineAudioUniqueCount ?? 0;
      const audioUniqueTotal = props.offlineAudioUniqueTotal ?? (isCet4 ? 11 : 10);
      const allAudioOffline = audioUniqueTotal > 0 && audioUniqueCount >= audioUniqueTotal;

      const audioBar = el('div', 'ciyu-exam-audio-bar');
      const audioMeta = el(
        'div',
        'ciyu-exam-audio-meta',
        audioBusy && props.audioBatchProgressText
          ? props.audioBatchProgressText
          : `${levelLabel}离线听力 · 已下载 ${audioUniqueCount} / ${audioUniqueTotal} 套音频`
      );
      const audioBtns = el('div', 'ciyu-exam-audio-actions');

      if (callbacks.onBatchDownloadAudio) {
        const dlAudioAllBtn = el(
          'button',
          allAudioOffline
            ? 'ciyu-mini-btn ciyu-mini-btn--accent'
            : 'ciyu-mini-btn'
        );
        dlAudioAllBtn.type = 'button';
        dlAudioAllBtn.disabled = Boolean(audioBusy) || isDownloading || allAudioOffline;
        dlAudioAllBtn.title = allAudioOffline
          ? `${levelLabel}全部官方听力音频均已离线保存`
          : `一键下载全部 ${audioUniqueTotal} 套${levelLabel}官方听力 MP3 到本地离线播放`;
        dlAudioAllBtn.append(
          createIcon(allAudioOffline ? 'check' : 'download', 'sm'),
          el(
            'span',
            undefined,
            audioBusy === 'downloading'
              ? '下载听力中…'
              : allAudioOffline
              ? `${levelLabel}听力已全部离线`
              : `一键下载${levelLabel}听力`
          )
        );
        dlAudioAllBtn.addEventListener('click', () =>
          callbacks.onBatchDownloadAudio?.(examLevel)
        );
        audioBtns.appendChild(dlAudioAllBtn);
      }

      if (callbacks.onBatchUninstallAudio) {
        const uninstallAudioBtn = el(
          'button',
          audioUniqueCount > 0 ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn'
        );
        uninstallAudioBtn.type = 'button';
        uninstallAudioBtn.disabled = Boolean(audioBusy) || isDownloading || audioUniqueCount === 0;
        uninstallAudioBtn.title =
          audioUniqueCount > 0
            ? `一键删除本地已下载的 ${audioUniqueCount} 个${levelLabel}听力音频文件以释放空间（不影响试卷、笔记与内置双语原文，仍可在线播放）`
            : `当前暂无已下载的离线${levelLabel}听力音频`;
        uninstallAudioBtn.append(
          createIcon('trash-2', 'sm'),
          el(
            'span',
            undefined,
            audioBusy === 'uninstalling'
              ? '卸载听力中…'
              : audioUniqueCount > 0
              ? `一键卸载${levelLabel}听力 (${audioUniqueCount})`
              : `一键卸载${levelLabel}听力`
          )
        );
        uninstallAudioBtn.addEventListener('click', () =>
          callbacks.onBatchUninstallAudio?.(examLevel)
        );
        audioBtns.appendChild(uninstallAudioBtn);
      }

      audioBar.append(audioMeta, audioBtns);
      vaultCard.appendChild(audioBar);
    }

    // 折叠管理区：路径切换、目录预览、全部下载、导入样卷、批量删除
    if (showMoreTools) {
      const subActions = el('div', 'ciyu-exam-sub-actions');

      const dlAllBtn = el('button', 'ciyu-mini-btn');
      dlAllBtn.type = 'button';
      dlAllBtn.disabled = isDownloading;
      dlAllBtn.append(
        createIcon('sparkles', 'sm'),
        el('span', undefined, `全部下载 (${props.totalCount})`)
      );
      dlAllBtn.addEventListener('click', () => callbacks.onDownloadAllPapers?.());

      const extraImportBtn = el('button', 'ciyu-mini-btn');
      extraImportBtn.type = 'button';
      extraImportBtn.disabled = isDownloading;
      extraImportBtn.append(createIcon('file-plus', 'sm'), el('span', undefined, '导入样卷/本地'));
      extraImportBtn.addEventListener('click', () => callbacks.onOpenImportModal?.());

      const changeFolderBtn = el('button', 'ciyu-mini-btn', '更换目录');
      changeFolderBtn.type = 'button';
      changeFolderBtn.disabled = isDownloading;
      changeFolderBtn.addEventListener('click', () => callbacks.onPickTargetFolder?.());

      const treeBtn = el(
        'button',
        showFolderTree ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        showFolderTree ? '收起目录' : '目录结构'
      );
      treeBtn.type = 'button';
      treeBtn.addEventListener('click', () => {
        showFolderTree = !showFolderTree;
        render();
      });

      subActions.append(dlAllBtn, extraImportBtn, changeFolderBtn, treeBtn);

      if (props.downloadedCount > 0) {
        const batchDeleteBtn = el(
          'button',
          selectedImportedIds.length > 0
            ? 'ciyu-mini-btn ciyu-mini-btn--danger'
            : 'ciyu-mini-btn'
        );
        batchDeleteBtn.type = 'button';
        batchDeleteBtn.disabled = isDownloading;
        const deleteTargets =
          selectedImportedIds.length > 0
            ? selectedImportedIds
            : allPapers.filter((p) => p.status === 'downloaded').map((p) => p.id);
        batchDeleteBtn.append(
          createIcon('trash-2', 'sm'),
          el(
            'span',
            undefined,
            selectedImportedIds.length > 0
              ? `删除所选 (${selectedImportedIds.length})`
              : `批量删除 (${props.downloadedCount})`
          )
        );
        batchDeleteBtn.addEventListener('click', () =>
          callbacks.onRequestBatchDeletePapers?.(deleteTargets)
        );
        subActions.appendChild(batchDeleteBtn);
      }

      vaultCard.appendChild(subActions);

      if (showFolderTree) {
        const treePre = el('pre', 'ciyu-vault-tree');
        const r = props.vaultPaths.rootFolder || '词屿';
        treePre.textContent =
          `${r}/\n` +
          `  ${isCet4 ? '四级题库' : '六级题库'}/\n` +
          `    真题索引.md\n` +
          `    历年真题/\n` +
          `    听力原文/\n` +
          `    听力音频/\n` +
          `  错题本/\n` +
          `    ${isCet4 ? '四级' : '六级'}错题索引.md`;
        vaultCard.appendChild(treePre);
      }
    }

    root.appendChild(vaultCard);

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
      root.appendChild(okBanner);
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
      dismiss.setAttribute('aria-label', '关闭提示');
      dismiss.appendChild(createIcon('x', 'sm'));
      dismiss.addEventListener('click', () => callbacks.onDismissDuplicateNotice?.());

      btns.append(openExisting, openMd, dismiss);
      dupBanner.append(main, btns);
      root.appendChild(dupBanner);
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
      closeDel.setAttribute('aria-label', '关闭删除提示');
      closeDel.appendChild(createIcon('x', 'sm'));
      closeDel.addEventListener('click', () => callbacks.onDismissDeleteNotice?.());
      btns.appendChild(closeDel);
      delBanner.append(main, btns);
      root.appendChild(delBanner);
    }

    // 4. 下载进度 / 部分成功 / 失败重试状态条
    const failedIds = props.sessions
      .flatMap((s) => s.papers)
      .filter((p) => p.status === 'error')
      .map((p) => p.id);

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
      root.appendChild(banner);
    } else if (props.overallStatus === 'partial' && failedIds.length > 0) {
      const banner = el('div', 'ciyu-banner ciyu-banner--warn');
      banner.setAttribute('role', 'status');
      const main = el('div', 'ciyu-banner-main');
      main.append(
        createIcon('alert-circle', 'sm'),
        el(
          'span',
          undefined,
          props.errorMessage ??
            `已导入 ${props.downloadedCount} 套，另有 ${failedIds.length} 套网络超时未完成。`
        )
      );
      const retryBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      retryBtn.type = 'button';
      retryBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重试失败套卷'));
      retryBtn.addEventListener('click', () => callbacks.onRetryFailedPapers?.(failedIds));
      banner.append(main, retryBtn);
      root.appendChild(banner);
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
      root.appendChild(banner);
    }

    // 5. 年份筛选 + 全选/清空工具栏
    const years = Array.from(new Set(props.sessions.map((s) => s.year)));
    const filterToolbar = el('div', 'ciyu-check-toolbar');

    const yearPills = el('div', 'ciyu-filter-pills');
    const makeYearPill = (yr: string, label: string) => {
      const btn = el(
        'button',
        yearFilter === yr ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        label
      );
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(yearFilter === yr));
      btn.addEventListener('click', () => {
        yearFilter = yr;
        render();
      });
      return btn;
    };
    yearPills.appendChild(makeYearPill('all', '全部年份'));
    for (const yr of years) {
      yearPills.appendChild(makeYearPill(yr, `${yr} 年`));
    }

    const selTools = el('div', 'ciyu-toolbar-actions');
    const allBtn = el('button', 'ciyu-mini-btn', '全选');
    allBtn.type = 'button';
    allBtn.disabled = isDownloading || selectedSet.size === props.totalCount;
    allBtn.addEventListener('click', () => callbacks.onSelectAllPapers?.());

    if (props.downloadedCount > 0) {
      const selImpBtn = el('button', 'ciyu-mini-btn', '选已导入');
      selImpBtn.type = 'button';
      selImpBtn.disabled = isDownloading;
      selImpBtn.title = '一键勾选全部已导入真题，便于批量删除管理';
      selImpBtn.addEventListener('click', () => callbacks.onSelectImportedPapers?.());
      selTools.appendChild(selImpBtn);
    }

    const clrBtn = el('button', 'ciyu-mini-btn', '清空');
    clrBtn.type = 'button';
    clrBtn.disabled = isDownloading || selectedSet.size === 0;
    clrBtn.addEventListener('click', () => callbacks.onClearSelection?.());

    selTools.append(allBtn, clrBtn);
    filterToolbar.append(yearPills, selTools);
    root.appendChild(filterToolbar);

    // 6. 按年份 · 月份 · 套卷分组卡片（支持直接勾选多套或单套下载/打开）
    const sessionList = el('ul', 'ciyu-session-list');
    sessionList.setAttribute('aria-label', isCet4 ? '按年份与月份分组的四级真题' : '按年份与月份分组的六级真题');

    const visibleSessions =
      yearFilter === 'all'
        ? props.sessions
        : props.sessions.filter((s) => s.year === yearFilter);

    for (const session of visibleSessions) {
      const li = el('li', 'ciyu-surface ciyu-session-card');

      const head = el('div', 'ciyu-session-head');
      const sessionLabelWrap = el('label', 'ciyu-check-pill-left');
      applyCssProps(sessionLabelWrap, { 'cursor': 'pointer' });
      const sessionCb = el('input');
      sessionCb.type = 'checkbox';
      sessionCb.disabled = isDownloading;
      sessionCb.checked = session.papers.every((p) => selectedSet.has(p.id));
      sessionCb.setAttribute('aria-label', `勾选 ${session.sessionLabel} 全部 3 套`);
      sessionCb.addEventListener('change', () =>
        callbacks.onToggleSessionSelect?.(session.sessionId, sessionCb.checked)
      );
      sessionLabelWrap.append(
        sessionCb,
        el('h4', 'ciyu-session-title', `${session.year} 年 · ${session.month}`)
      );

      const readyInSession = session.papers.filter((p) => p.status === 'downloaded').length;
      head.append(
        sessionLabelWrap,
        el(
          'span',
          readyInSession === session.papers.length
            ? 'ciyu-badge ciyu-badge--ok'
            : 'ciyu-badge ciyu-badge--neutral',
          `${readyInSession} / ${session.papers.length} 已导入`
        )
      );

      const paperRows = el('ul', 'ciyu-paper-rows');
      for (const paper of session.papers) {
        const row = el('li', 'ciyu-paper-row');

        const info = el('label', 'ciyu-paper-info');
        applyCssProps(info, { 'cursor': 'pointer' });
        const cb = el('input');
        cb.type = 'checkbox';
        cb.disabled = isDownloading;
        cb.checked = selectedSet.has(paper.id);
        cb.addEventListener('change', () =>
          callbacks.onTogglePaperSelect?.(paper.id, cb.checked)
        );
        info.append(cb, el('span', 'ciyu-paper-set', `第 ${paper.setNumber} 套`));

        const pBadge = paperStatusBadge(paper.status);
        const badgeEl = el('span', pBadge.cls, pBadge.text);
        if (paper.errorMessage) badgeEl.title = paper.errorMessage;
        info.appendChild(badgeEl);

        const aBadge = audioBadgeMeta(paper.audioStatus);
        if (aBadge && paper.status === 'downloaded') {
          info.appendChild(el('span', aBadge.cls, aBadge.text));
        }

        const actions = el('div', 'ciyu-paper-actions');
        if (paper.status === 'downloaded') {
          const openBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '打开试卷');
          openBtn.type = 'button';
          openBtn.addEventListener('click', () => callbacks.onOpenPaperReader?.(paper.id));

          const listenBtn = el('button', 'ciyu-mini-btn');
          listenBtn.type = 'button';
          listenBtn.title = '启动本套真题的听力自查与原文对照';
          listenBtn.append(createIcon('headphones', 'sm'), el('span', undefined, '听力自查'));
          listenBtn.addEventListener('click', () => callbacks.onOpenPaperListening?.(paper.id));

          const delOneBtn = el('button', 'ciyu-icon-btn ciyu-icon-btn--danger-hover');
          delOneBtn.type = 'button';
          delOneBtn.title = `删除「${paper.title}」`;
          delOneBtn.setAttribute('aria-label', `删除 ${paper.title}`);
          delOneBtn.appendChild(createIcon('trash-2', 'sm'));
          delOneBtn.addEventListener('click', () =>
            callbacks.onRequestDeleteSinglePaper
              ? callbacks.onRequestDeleteSinglePaper(paper.id)
              : callbacks.onRequestBatchDeletePapers?.([paper.id])
          );

          actions.append(openBtn, listenBtn, delOneBtn);
        } else if (paper.status === 'downloading') {
          const busyBtn = el('button', 'ciyu-mini-btn', '导入中…');
          busyBtn.type = 'button';
          busyBtn.disabled = true;
          actions.appendChild(busyBtn);
        } else if (paper.status === 'error') {
          const retryOne = el('button', 'ciyu-mini-btn');
          retryOne.type = 'button';
          retryOne.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重试'));
          retryOne.addEventListener('click', () => callbacks.onDownloadSinglePaper?.(paper.id));
          actions.appendChild(retryOne);
        } else {
          const listenQuick = el('button', 'ciyu-mini-btn');
          listenQuick.type = 'button';
          listenQuick.disabled = isDownloading;
          listenQuick.title = '直接在线启动本套听力自查';
          listenQuick.append(createIcon('headphones', 'sm'), el('span', undefined, '自查'));
          listenQuick.addEventListener('click', () => callbacks.onOpenPaperListening?.(paper.id));

          const dlOne = el('button', 'ciyu-mini-btn');
          dlOne.type = 'button';
          dlOne.disabled = isDownloading;
          dlOne.append(createIcon('download', 'sm'), el('span', undefined, '下载单套'));
          dlOne.addEventListener('click', () => callbacks.onDownloadSinglePaper?.(paper.id));
          actions.append(listenQuick, dlOne);
        }

        row.append(info, actions);
        paperRows.appendChild(row);
      }

      li.append(head, paperRows);
      sessionList.appendChild(li);
    }

    root.appendChild(sessionList);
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
