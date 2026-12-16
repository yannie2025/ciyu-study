import { el } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import { attachLiquidLens, type LiquidLensHandle } from '../LiquidSegmented';
import { formatTime, getSectionMeta } from './listening-helpers';
import type {
  ListeningIntensiveCallbacks,
  ListeningIntensiveProps,
} from '../../types';

export interface ListeningHeaderContext {
  getProps: () => ListeningIntensiveProps;
  callbacks: ListeningIntensiveCallbacks;
  getScoreCalcOpen: () => boolean;
  setScoreCalcOpen: (open: boolean) => void;
  scoreCalcWrongs: Set<number>;
  openRingsDirect: () => void;
  onRequestRemoveAudioOffline?: () => void;
  requestRender: () => void;
}

/** 1. 苹果原生单行卷首栏：无框大字切卷选择器 + 四/六级轻胶囊 + 右侧仅「宽屏」与「•••」UIMenu */
export function buildListeningTopbar(ctx: ListeningHeaderContext): HTMLElement {
  const {
    getProps,
    callbacks,
    getScoreCalcOpen,
    setScoreCalcOpen,
    scoreCalcWrongs,
    openRingsDirect,
    requestRender,
  } = ctx;
  const props = getProps();

  const topbar = el('header', 'ciyu-topbar-nav ciyu-apple-listening-hero');
  const leftNav = el('div', 'ciyu-paper-info ciyu-apple-paper-bar');

  if (callbacks.onBackToBank && !props.isWideOpen) {
    const backBtn = el('button', 'ciyu-nav-back-btn');
    backBtn.type = 'button';
    backBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, '题库'));
    backBtn.addEventListener('click', () => callbacks.onBackToBank?.());
    leftNav.appendChild(backBtn);
  }

  if (props.availablePapers && props.availablePapers.length > 0 && callbacks.onSelectPaper) {
    const cnNums = ['', '一', '二', '三', '四', '五'];
    const parsePaperMeta = (p: { id: string; title: string }, examLevel?: 'cet6' | 'cet4') => {
      const isCet4Paper = p.id.startsWith('cet4-') || examLevel === 'cet4';
      const lvTag = isCet4Paper ? '四级' : '六级';
      const m = p.id.match(/^(?:cet4-)?(\d{4})(\d{2})-(\d+)$/);
      if (m) {
        const monthNum = Number(m[2]);
        const setIdx = Number(m[3]);
        const setTag = cnNums[setIdx] ? `卷${cnNums[setIdx]}` : `卷${m[3]}`;
        return {
          shortLabel: `${lvTag} · ${m[1]}年${monthNum}月 ${setTag}`,
          sessionHeader: `${m[1]} 年 ${monthNum} 月${lvTag}`,
          itemLabel: `第 ${setIdx} 套（${setTag}）`,
        };
      }
      const cleaned = p.title
        .replace(/\s+/g, '')
        .replace(/[四六]级真题·第(\d+)套/u, (_, n) => ` 卷${cnNums[Number(n)] || n}`);
      return {
        shortLabel: `${lvTag} · ${cleaned}`,
        sessionHeader: `${lvTag}真题`,
        itemLabel: p.title,
      };
    };

    const activePaper =
      props.availablePapers.find((p) => p.id === props.paperId) ?? props.availablePapers[0];
    const pickerBtn = el('button', 'ciyu-apple-menu-picker');
    pickerBtn.type = 'button';
    pickerBtn.title = '切换听力自查真题套卷';
    pickerBtn.setAttribute('aria-haspopup', 'menu');
    pickerBtn.setAttribute('aria-expanded', 'false');
    pickerBtn.append(
      el('span', 'ciyu-apple-menu-picker-label', parsePaperMeta(activePaper, props.examLevel).shortLabel),
      createIcon('chevron-down', 'sm')
    );
    pickerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const liveProps = getProps();
      const menuItems: AppleMenuItem[] = [];
      let lastSession = '';
      for (const p of liveProps.availablePapers ?? []) {
        const meta = parsePaperMeta(p, liveProps.examLevel);
        if (meta.sessionHeader !== lastSession) {
          if (menuItems.length > 0) menuItems.push({ type: 'separator' });
          menuItems.push({ type: 'header', label: meta.sessionHeader });
          lastSession = meta.sessionHeader;
        }
        menuItems.push({
          label: meta.itemLabel,
          checked: p.id === liveProps.paperId,
          onSelect: () => {
            if (p.id !== getProps().paperId) callbacks.onSelectPaper?.(p.id);
          },
        });
      }
      toggleAppleMenu(pickerBtn, menuItems, {
        align: 'left',
        minWidth: 216,
        maxHeight: 380,
      });
    });
    leftNav.appendChild(pickerBtn);
  } else {
    leftNav.appendChild(el('strong', 'ciyu-apple-paper-title', props.paperTitle));
  }

  if (callbacks.onSwitchExamLevel) {
    const currentLevel = props.examLevel === 'cet4' ? 'cet4' : 'cet6';
    const levelBtn = el(
      'button',
      'ciyu-apple-level-chip',
      currentLevel === 'cet4' ? '切六级' : '切四级'
    );
    levelBtn.type = 'button';
    levelBtn.title = currentLevel === 'cet4' ? '切换到六级真题听力' : '切换到四级真题听力';
    levelBtn.addEventListener('click', () => {
      const liveLevel = getProps().examLevel === 'cet4' ? 'cet4' : 'cet6';
      callbacks.onSwitchExamLevel?.(liveLevel === 'cet4' ? 'cet6' : 'cet4');
    });
    leftNav.appendChild(levelBtn);
  }

  const rightTools = el('div', 'ciyu-toolbar-actions ciyu-listening-top-actions');

  if (callbacks.onStartFullListeningExam || callbacks.onExitFullListeningExam) {
    const inFullExam = Boolean(props.fullExamMode);
    const fullExamBtn = el(
      'button',
      inFullExam
        ? 'ciyu-apple-wide-pill ciyu-full-exam-pill ciyu-full-exam-pill--active'
        : 'ciyu-apple-wide-pill ciyu-full-exam-pill'
    );
    fullExamBtn.type = 'button';
    fullExamBtn.setAttribute('aria-pressed', String(inFullExam));
    fullExamBtn.title = inFullExam
      ? '退出完整模考，恢复逐段精听与中英原文对照'
      : '从 00:00 连续播完整套 25 题听力（盲听考场模拟，播完一键交卷算分）';
    fullExamBtn.append(
      createIcon(inFullExam ? 'arrow-left' : 'play-solid', 'sm'),
      el('span', undefined, inFullExam ? '退出模考' : '完整听一遍')
    );
    fullExamBtn.addEventListener('click', () => {
      if (getProps().fullExamMode) {
        callbacks.onExitFullListeningExam?.();
      } else {
        callbacks.onStartFullListeningExam?.();
      }
    });
    rightTools.appendChild(fullExamBtn);
  }

  const ringsDirectBtn = el('button', 'ciyu-apple-wide-pill ciyu-rings-direct-pill');
  ringsDirectBtn.type = 'button';
  ringsDirectBtn.title = '一键调出 Apple 三环精密听力算分仪（60fps 动效 · 支持点击光柱调分）';
  ringsDirectBtn.append(createIcon('activity-rings', 'sm'), el('span', undefined, '三环仪'));
  ringsDirectBtn.addEventListener('click', () => openRingsDirect());
  rightTools.appendChild(ringsDirectBtn);

  if (callbacks.onOpenInWideWorkspace) {
    const isWide = Boolean(props.isWideOpen);
    const wideBtn = el('button', 'ciyu-apple-wide-pill');
    wideBtn.type = 'button';
    wideBtn.title = isWide
      ? '关闭宽屏工作区并回到侧栏'
      : '在 Obsidian 主阅读区打开左右双栏宽屏听力自查';
    wideBtn.setAttribute('aria-pressed', String(isWide));
    wideBtn.append(
      createIcon(isWide ? 'arrow-left' : 'arrow-up-right', 'sm'),
      el('span', undefined, isWide ? '收起宽屏' : '宽屏')
    );
    wideBtn.addEventListener('click', () =>
      callbacks.onOpenInWideWorkspace?.(getProps().paperId)
    );
    rightTools.appendChild(wideBtn);
  }

  // 全部次要工具优雅收纳进 iOS 原生 UIMenu，每项带清晰中文注释
  const moreBtn = el(
    'button',
    getScoreCalcOpen()
      ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
      : 'ciyu-apple-circle-btn'
  );
  moreBtn.type = 'button';
  moreBtn.title = '全文笔记 · 离线音频 · 算分器 · 整卷';
  moreBtn.setAttribute('aria-label', '更多精听操作');
  moreBtn.setAttribute('aria-haspopup', 'menu');
  moreBtn.appendChild(createIcon('more-horizontal', 'sm'));
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const liveProps = getProps();
    const savedBaseName = liveProps.transcriptSavedPath
      ? liveProps.transcriptSavedPath.split('/').pop()?.replace(/\.md$/i, '') || '听力原文'
      : '';
    const audioSaved = liveProps.audioDownloadStatus === 'saved';
    const audioDownloading = liveProps.audioDownloadStatus === 'downloading';
    const menuItems: AppleMenuItem[] = [
      {
        label:
          liveProps.transcriptDownloadStatus === 'saving'
            ? '正在保存全文…'
            : liveProps.transcriptDownloadStatus === 'saved'
            ? '打开已存听力全文'
            : '保存听力全文到笔记',
        subtitle:
          liveProps.transcriptDownloadStatus === 'saved' && savedBaseName
            ? savedBaseName
            : '导出完整题组与中英对照原文 Markdown',
        icon: liveProps.transcriptDownloadStatus === 'saved' ? 'file-text' : 'download',
        checked: liveProps.transcriptDownloadStatus === 'saved',
        disabled: Boolean(liveProps.loadingPaper) || liveProps.transcriptDownloadStatus === 'saving',
        onSelect: () => {
          const cur = getProps();
          if (cur.transcriptDownloadStatus === 'saved' && cur.transcriptSavedPath) {
            callbacks.onOpenSavedTranscriptNote?.(cur.transcriptSavedPath);
          } else {
            callbacks.onDownloadTranscriptMarkdown?.(cur.paperId);
          }
        },
      },
    ];

    if (callbacks.onToggleAutoWideExam) {
      const autoWideOn = Boolean(liveProps.autoWideExam);
      menuItems.push({
        label: '写题库时自动宽屏',
        subtitle: autoWideOn
          ? '已开启 · 进入原卷或听力精听自动主区双栏展开'
          : '开启后点开真题将自动在主阅读区双栏打开',
        icon: 'arrow-up-right',
        checked: autoWideOn,
        onSelect: () => callbacks.onToggleAutoWideExam?.(!autoWideOn),
      });
    }

    if (liveProps.sharedTranscriptInfo) {
      const sharedInfo = liveProps.sharedTranscriptInfo;
      menuItems.push({
        label: '打开共用听力原文',
        subtitle: `与「${sharedInfo.sourcePaperTitle}」共用同一套音频`,
        icon: 'link',
        onSelect: () => callbacks.onOpenSavedTranscriptNote?.(sharedInfo.notePath),
      });
    }

    menuItems.push({
      label: audioDownloading
        ? `正在下载音频 (${liveProps.audioDownloadPercent ?? 45}%)`
        : audioSaved
        ? '音频已离线缓存'
        : '下载离线音频',
      subtitle: audioSaved
        ? `已存于 词屿/${liveProps.examLevel === 'cet4' ? '四级' : '六级'}题库/听力音频/`
        : '离线流畅播放，断网可用',
      icon: 'download',
      checked: audioSaved,
      disabled: Boolean(liveProps.loadingPaper) || audioDownloading,
      onSelect: () => callbacks.onDownloadAudioOffline?.(getProps().paperId),
    });

    if (audioSaved && callbacks.onRemoveAudioOffline) {
      menuItems.push({
        label: '卸载本套离线音频',
        subtitle: '释放存储空间，自动切回在线播放',
        icon: 'trash-2',
        destructive: true,
        onSelect: () => {
          if (ctx.onRequestRemoveAudioOffline) {
            ctx.onRequestRemoveAudioOffline();
          } else {
            callbacks.onRemoveAudioOffline?.(getProps().paperId);
          }
        },
      });
    }

    menuItems.push({ type: 'separator' });

    const scoreOpen = getScoreCalcOpen();
    menuItems.push({
      label: scoreCalcWrongs.size > 0 ? `听力算分器（${scoreCalcWrongs.size} 错）` : '听力算分器',
      subtitle: '按四六级官方权重精确换算听力分值',
      icon: 'sliders',
      checked: scoreOpen,
      onSelect: () => {
        setScoreCalcOpen(!getScoreCalcOpen());
        requestRender();
      },
    });

    menuItems.push({
      label: 'Apple 三环精密算分仪',
      subtitle: '60fps 苹果表盘三环动效 · 点击 25 根加权光柱实时算分',
      icon: 'activity-rings',
      onSelect: () => openRingsDirect(),
    });

    if (callbacks.onOpenReader) {
      menuItems.push({
        label: '打开完整原卷',
        subtitle: '切换到整套真题阅读与做题视图',
        icon: 'book-open',
        onSelect: () => callbacks.onOpenReader?.(getProps().paperId),
      });
    }

    if (callbacks.onBackToBank && liveProps.isWideOpen) {
      menuItems.push({
        label: '返回题库选卷',
        subtitle: '浏览全部四六级历年真题',
        icon: 'arrow-left',
        onSelect: () => callbacks.onBackToBank?.(),
      });
    }

    toggleAppleMenu(moreBtn, menuItems, { align: 'right', minWidth: 252 });
  });
  rightTools.appendChild(moreBtn);

  topbar.append(leftNav, rightTools);
  return topbar;
}

/** 2. Section A / B / C 切换 + 题组片段选择（带精确起止时间戳如 00:33–02:45，统一 iOS 27 悬浮液态玻璃透镜） */
export function buildSectionTabs(
  getProps: () => ListeningIntensiveProps,
  callbacks: ListeningIntensiveCallbacks
): { element: HTMLElement; lens: LiquidLensHandle } {
  const props = getProps();
  const secTabs = el('div', 'ciyu-glass ciyu-section-tabs');
  secTabs.setAttribute('role', 'tablist');
  const secBtns: HTMLButtonElement[] = [];
  let activeSecIdx = 0;
  const sectionMeta = getSectionMeta(props.examLevel);
  sectionMeta.forEach((sec, idx) => {
    const selected = props.activeSection === sec.id;
    if (selected) activeSecIdx = idx;
    const secGroups = props.groups.filter((g) => g.section === sec.id);
    const secQuestions = secGroups.flatMap((g) => g.questions);
    const secAnswered = secQuestions.filter((q) => Boolean(q.selectedKey)).length;
    const firstStart = secGroups.find((g) => typeof g.startSec === 'number')?.startSec;
    const lastEnd = [...secGroups].reverse().find((g) => typeof g.endSec === 'number')?.endSec;
    const rangeStr =
      typeof firstStart === 'number' && typeof lastEnd === 'number'
        ? `${formatTime(firstStart)}–${formatTime(lastEnd)}`
        : secQuestions.length > 0
        ? `${secAnswered}/${secQuestions.length}`
        : '';
    const btn = el('button', 'ciyu-section-tab');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(selected));
    btn.title = rangeStr ? `${sec.title} · ${sec.subtitle}（${rangeStr}）` : `${sec.title} · ${sec.subtitle}`;
    const subWrap = el('small', 'ciyu-section-sub');
    subWrap.appendChild(el('span', 'ciyu-section-sub-label', sec.subtitle));
    if (rangeStr) {
      subWrap.appendChild(el('span', 'ciyu-section-sub-time', rangeStr));
    }
    btn.append(el('span', undefined, sec.title), subWrap);
    secBtns.push(btn);
    secTabs.appendChild(btn);
  });
  const lens = attachLiquidLens({
    container: secTabs,
    buttons: secBtns,
    activeIndex: activeSecIdx,
    cacheKey: 'cet6-listening-sections',
    onSelect: (idx) => {
      const picked = sectionMeta[idx];
      if (picked && picked.id !== getProps().activeSection) {
        callbacks.onChangeSection?.(picked.id);
      }
    },
  });
  return { element: secTabs, lens };
}
