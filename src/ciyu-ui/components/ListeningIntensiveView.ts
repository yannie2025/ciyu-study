import { el, applyCssProps } from '../dom';
import { createIcon } from '../icons';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import { createListeningScoreCalculator } from './ListeningScoreCalculator';
import { openListeningRingsModal } from './ListeningRingsModal';
import type {
  ExamChoiceQuestion,
  ListeningIntensiveCallbacks,
  ListeningIntensiveProps,
  ListeningNarrowPane,
  ListeningPlaybackRate,
  ListeningQuestionGroup,
  ListeningSectionId,
  ListeningTranscriptMode,
  ShadowingGapRatio,
  UIComponentHandle,
} from '../types';

const OPTION_STOP_WORDS = new Set([
  'about', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already', 'always', 'among',
  'another', 'around', 'because', 'before', 'behind', 'being', 'below', 'between', 'both', 'bring',
  'cannot', 'could', 'doing', 'during', 'either', 'enough', 'every', 'first', 'found', 'further',
  'going', 'great', 'having', 'hence', 'however', 'inside', 'instead', 'itself', 'large', 'later',
  'least', 'little', 'making', 'maybe', 'might', 'moreover', 'never', 'nothing', 'often', 'other',
  'others', 'ought', 'people', 'perhaps', 'place', 'point', 'quite', 'rather', 'really', 'right',
  'several', 'shall', 'should', 'since', 'small', 'someone', 'something', 'sometimes', 'still',
  'taking', 'their', 'there', 'these', 'thing', 'things', 'think', 'those', 'though', 'three',
  'through', 'today', 'together', 'toward', 'under', 'until', 'using', 'usually', 'where', 'whether',
  'which', 'while', 'within', 'without', 'woman', 'women', 'would', 'years', 'young',
]);

function extractOptionKeywords(group: ListeningQuestionGroup | undefined): Set<string> {
  const out = new Set<string>();
  if (!group) return out;
  for (const q of group.questions) {
    for (const opt of q.options) {
      const words = opt.text.toLowerCase().match(/[a-z]{5,}/g) ?? [];
      for (const w of words) {
        if (!OPTION_STOP_WORDS.has(w)) out.add(w);
      }
    }
  }
  return out;
}

function appendDecoratedEnglishText(
  container: HTMLElement,
  text: string,
  vocabSet: Set<string>,
  optionKwSet: Set<string>,
  highlightOn: boolean,
  clozeOn: boolean,
  revealedSet: Set<string>,
  keyPrefix: string,
  onToggleReveal: (key: string) => void
): void {
  if (!highlightOn && !clozeOn) {
    container.textContent = text;
    return;
  }
  const tokens = text.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/g);
  let clozeBudget = 3;
  let tokenIdx = 0;

  for (const tok of tokens) {
    if (!tok) continue;
    const isWord = /^[A-Za-z]/.test(tok);
    if (!isWord) {
      container.appendChild(document.createTextNode(tok));
      continue;
    }
    const lower = tok.toLowerCase();
    const stem = lower.replace(/(?:ing|ed|es|s)$/u, '');
    const inVocab = vocabSet.has(lower) || (stem.length >= 4 && vocabSet.has(stem));
    const inOption = optionKwSet.has(lower) || (stem.length >= 5 && optionKwSet.has(stem));
    const isLongContent = lower.length >= 7 && !OPTION_STOP_WORDS.has(lower);

    if (clozeOn && clozeBudget > 0 && (inVocab || inOption || isLongContent)) {
      clozeBudget -= 1;
      const key = `${keyPrefix}:${tokenIdx}`;
      const isRevealed = revealedSet.has(key);
      const blank = el(
        'span',
        isRevealed ? 'ciyu-kw-cloze ciyu-kw-cloze--revealed' : 'ciyu-kw-cloze',
        tok
      );
      blank.title = isRevealed ? '点击重新遮蔽该词' : '点击揭晓该核心实词';
      blank.addEventListener('click', (e) => {
        const sel = container.ownerDocument.getSelection();
        if (sel && !sel.isCollapsed) return;
        e.stopPropagation();
        onToggleReveal(key);
      });
      container.appendChild(blank);
      tokenIdx += 1;
      continue;
    }

    if (highlightOn && inVocab) {
      const span = el('span', 'ciyu-kw-vocab', tok);
      span.title = '生词本已收录词汇';
      container.appendChild(span);
    } else if (highlightOn && inOption) {
      const span = el('span', 'ciyu-kw-option', tok);
      span.title = '本题组选项高频关键词（Montero Perez 关键词字幕高亮）';
      container.appendChild(span);
    } else {
      container.appendChild(document.createTextNode(tok));
    }
    tokenIdx += 1;
  }
}

function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function computeListeningWeightedScore(groups: ReadonlyArray<ListeningQuestionGroup>): {
  correct: number;
  total: number;
  score: number;
  maxScore: number;
} {
  let correct = 0;
  let total = 0;
  let score = 0;
  let maxScore = 0;
  for (const grp of groups) {
    for (const q of grp.questions) {
      const weight = q.number >= 16 ? 14.2 : 7.1;
      total += 1;
      maxScore += weight;
      if (q.selectedKey && q.answerKey && q.selectedKey === q.answerKey) {
        correct += 1;
        score += weight;
      }
    }
  }
  return {
    correct,
    total,
    score: Math.round(score * 10) / 10,
    maxScore: Math.round(maxScore * 10) / 10,
  };
}

const SECTION_META_CET6: ReadonlyArray<{
  id: ListeningSectionId;
  title: string;
  subtitle: string;
}> = [
  { id: 'A', title: 'Section A', subtitle: '长对话' },
  { id: 'B', title: 'Section B', subtitle: '短文理解' },
  { id: 'C', title: 'Section C', subtitle: '讲座或讲话' },
];

const SECTION_META_CET4: ReadonlyArray<{
  id: ListeningSectionId;
  title: string;
  subtitle: string;
}> = [
  { id: 'A', title: 'Section A', subtitle: '新闻报道' },
  { id: 'B', title: 'Section B', subtitle: '长对话' },
  { id: 'C', title: 'Section C', subtitle: '短文理解' },
];

function getSectionMeta(level?: 'cet6' | 'cet4') {
  return level === 'cet4' ? SECTION_META_CET4 : SECTION_META_CET6;
}

const RATES: ReadonlyArray<ListeningPlaybackRate> = [0.75, 0.85, 1, 1.1, 1.25, 1.5];

/**
 * 三、扩展内听力自查与逐段精听（支持按 Section / 题组精确截取音频片段 + 丝滑可拖动进度条 + 选项可划词）
 */
export function createListeningIntensiveView(
  initialProps: ListeningIntensiveProps,
  callbacks: ListeningIntensiveCallbacks = {}
): UIComponentHandle<ListeningIntensiveProps> {
  let props = initialProps;
  let showPasteBox = false;
  let pasteDraft = '';
  let showAudioHelp = false;
  let keywordHighlightOn = true;
  let contentClozeOn = false;
  const revealedClozeKeys = new Set<string>();
  const blindPeekedIds = new Set<string>();
  const eliminatedOptions = new Set<string>();
  let armedResetKey: string | null = null;
  let armedResetTimer: number | null = null;
  let preReadRemainingSec = 0;
  let preReadGroupId = '';
  let preReadTimer: number | null = null;
  let preReadTimerEl: HTMLElement | null = null;

  function armListeningReset(key: string): void {
    if (armedResetTimer !== null) window.clearTimeout(armedResetTimer);
    armedResetKey = key;
    armedResetTimer = window.setTimeout(() => {
      armedResetTimer = null;
      if (armedResetKey === key) {
        armedResetKey = null;
        render();
      }
    }, 3500);
    render();
  }

  function clearListeningReset(): void {
    if (armedResetTimer !== null) {
      window.clearTimeout(armedResetTimer);
      armedResetTimer = null;
    }
    armedResetKey = null;
  }

  function stopPreReadCountdown(shouldRender = false): void {
    if (preReadTimer !== null) {
      window.clearInterval(preReadTimer);
      preReadTimer = null;
    }
    preReadTimerEl = null;
    const wasActive = preReadRemainingSec > 0;
    preReadRemainingSec = 0;
    preReadGroupId = '';
    if (shouldRender && wasActive) render();
  }

  function startPreReadCountdown(seconds: number, groupId: string): void {
    stopPreReadCountdown(false);
    preReadRemainingSec = Math.max(5, Math.round(seconds));
    preReadGroupId = groupId;
    preReadTimer = window.setInterval(() => {
      if (preReadRemainingSec <= 1) {
        const targetGrp = preReadGroupId;
        stopPreReadCountdown(false);
        render();
        if (targetGrp && callbacks.onPlayGroupClip) {
          callbacks.onPlayGroupClip(targetGrp);
        } else {
          callbacks.onTogglePlay?.();
        }
        return;
      }
      preReadRemainingSec -= 1;
      // 局部就地更新倒计时数字，避免每秒整页重建 DOM
      if (preReadTimerEl && preReadTimerEl.isConnected) {
        preReadTimerEl.textContent = `${preReadRemainingSec}s`;
      } else {
        render();
      }
    }, 1000);
    render();
  }

  // 播放器局部 DOM 引用与拖动状态（防止 timeupdate / 拖动进度条时重建 DOM 导致滑块失焦卡顿）
  let isScrubbing = false;
  let scrubPreviewRelSec = 0;
  let scrubCleanup: (() => void) | null = null;
  let scrollCompactCleanup: (() => void) | null = null;
  let narrowSheetExpanded = false;
  let playerBarEl: HTMLElement | null = null;
  let playerFillEl: HTMLElement | null = null;
  let playerThumbEl: HTMLElement | null = null;
  let playerCurTimeEl: HTMLElement | null = null;
  let playerDurTimeEl: HTMLElement | null = null;
  let playerPlayBtnEl: HTMLButtonElement | null = null;
  let fullExamPhaseEl: HTMLElement | null = null;
  let fullExamSkipIntroBtnEl: HTMLButtonElement | null = null;
  let fullExamLocateBtnEl: HTMLButtonElement | null = null;
  let hideZhBtnEl: HTMLButtonElement | null = null;
  let followHighlightBtnEl: HTMLButtonElement | null = null;
  let lastAutoScrolledSegmentId: string | null = null;
  let currentClipStart = 0;
  let currentClipDuration = 1;
  let lastStructureSig = '';
  let lastShellSig = '';
  let secTabsEl: HTMLElement | null = null;
  let secTabsLens: LiquidLensHandle | null = null;
  let transcriptModeLens: LiquidLensHandle | null = null;
  let scoreCalcCleanup: (() => void) | null = null;
  let ringsModalCleanup: (() => void) | null = null;
  let lastScrollContext = '';
  let audioBarResizeObs: ResizeObserver | null = null;
  let lastAudioBarHeight = -1;

  function cancelActiveScrub(): void {
    isScrubbing = false;
    scrubCleanup?.();
    scrubCleanup = null;
  }

  function attachInteractiveScrubber(bar: HTMLElement): void {
    const relFromClientX = (clientX: number): number => {
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * currentClipDuration;
    };

    bar.addEventListener('touchstart', (e: TouchEvent) => e.stopPropagation(), { passive: true });
    bar.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        e.stopPropagation();
        e.preventDefault();
      },
      { passive: false }
    );
    bar.addEventListener('touchend', (e: TouchEvent) => e.stopPropagation(), { passive: true });

    bar.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      cancelActiveScrub();
      isScrubbing = true;
      bar.dataset.dragging = 'true';
      const pointerId = e.pointerId;
      try {
        bar.setPointerCapture?.(pointerId);
      } catch {
        // 忽略个别宿主不支持 pointer capture
      }
      scrubPreviewRelSec = relFromClientX(e.clientX);
      applyScrubVisual(scrubPreviewRelSec, currentClipDuration);

      const onMove = (mv: PointerEvent) => {
        if (!isScrubbing || mv.pointerId !== pointerId) return;
        mv.stopPropagation();
        scrubPreviewRelSec = relFromClientX(mv.clientX);
        applyScrubVisual(scrubPreviewRelSec, currentClipDuration);
      };
      const finish = (ev: PointerEvent, commit: boolean) => {
        if (!isScrubbing || ev.pointerId !== pointerId) return;
        cancelActiveScrub();
        delete bar.dataset.dragging;
        try {
          if (bar.hasPointerCapture?.(pointerId)) bar.releasePointerCapture(pointerId);
        } catch {
          // 忽略释放异常
        }
        if (commit) {
          scrubPreviewRelSec = relFromClientX(ev.clientX);
          applyScrubVisual(scrubPreviewRelSec, currentClipDuration);
          callbacks.onSeek?.(currentClipStart + scrubPreviewRelSec);
        }
      };
      const onUp = (ev: PointerEvent) => finish(ev, true);
      const onCancel = (ev: PointerEvent) => finish(ev, false);
      const win = bar.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      win?.addEventListener('pointermove', onMove, true);
      win?.addEventListener('pointerup', onUp, true);
      win?.addEventListener('pointercancel', onCancel, true);
      scrubCleanup = () => {
        delete bar.dataset.dragging;
        win?.removeEventListener('pointermove', onMove, true);
        win?.removeEventListener('pointerup', onUp, true);
        win?.removeEventListener('pointercancel', onCancel, true);
      };
    });

    bar.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        callbacks.onStepSkip?.(-5);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        callbacks.onStepSkip?.(5);
      }
    });
  }

  const root = el('section', 'ciyu-listening-view');

  function trackStickyAudioBarHeight(barEl: HTMLElement | null): void {
    audioBarResizeObs?.disconnect();
    audioBarResizeObs = null;
    if (!barEl) {
      if (lastAudioBarHeight !== 0) {
        lastAudioBarHeight = 0;
        applyCssProps(root, { '--ciyu-audio-bar-h': '0px' });
      }
      return;
    }
    const syncHeight = () => {
      if (!barEl.isConnected) {
        audioBarResizeObs?.disconnect();
        audioBarResizeObs = null;
        return;
      }
      const h = Math.ceil(barEl.getBoundingClientRect().height || barEl.offsetHeight || 0);
      if (h > 0 && h !== lastAudioBarHeight) {
        lastAudioBarHeight = h;
        root.style.setProperty('--ciyu-audio-bar-h', `${h}px`);
      }
    };
    if (typeof requestAnimationFrame === 'function') window.requestAnimationFrame(syncHeight);
    if (typeof ResizeObserver === 'function') {
      audioBarResizeObs = new ResizeObserver(syncHeight);
      audioBarResizeObs.observe(barEl);
    }
  }

  function attachCompactOnScroll(barEl: HTMLElement | null): void {
    scrollCompactCleanup?.();
    scrollCompactCleanup = null;
    if (!barEl) return;
    const doc = root.ownerDocument;
    if (!doc) return;
    let isCompact = false;
    const onCaptureScroll = (ev: Event) => {
      const t = ev.target;
      if (!(t instanceof HTMLElement) || !barEl.isConnected || !t.contains(barEl)) return;
      const st = t.scrollTop || 0;
      const nextCompact = isCompact ? st > 45 : st > 90;
      if (nextCompact !== isCompact) {
        isCompact = nextCompact;
        if (isCompact) barEl.dataset.compact = 'true';
        else delete barEl.dataset.compact;
      }
    };
    doc.addEventListener('scroll', onCaptureScroll, { passive: true, capture: true });
    scrollCompactCleanup = () => {
      doc.removeEventListener('scroll', onCaptureScroll, true);
    };
  }

  root.addEventListener('mouseup', () => {
    const doc = root.ownerDocument;
    const sel = doc.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString().trim();
    if (!text || text.length > 240) return;
    const anchorNode = sel.anchorNode;
    const anchorEl = anchorNode?.nodeType === 1 ? (anchorNode as Element) : anchorNode?.parentElement;
    if (!anchorEl || !anchorEl.closest('.ciyu-selectable-prose')) return;
    const contextText = anchorEl.closest('.ciyu-selectable-prose')?.textContent?.trim() ?? text;
    const rect = sel.rangeCount > 0 ? sel.getRangeAt(0).getBoundingClientRect() : undefined;
    const clipHost = anchorEl.closest<HTMLElement>('[data-ciyu-paper-id][data-start-sec][data-end-sec]');
    const startSec = clipHost ? Number(clipHost.dataset.startSec) : NaN;
    const endSec = clipHost ? Number(clipHost.dataset.endSec) : NaN;
    const audioClip =
      clipHost && Number.isFinite(startSec) && Number.isFinite(endSec) && endSec > startSec
        ? {
            paperId: clipHost.dataset.ciyuPaperId || props.paperId,
            paperTitle: clipHost.dataset.ciyuPaperTitle || props.paperTitle,
            startSec,
            endSec,
            sentenceEn: clipHost.dataset.sentenceEn || contextText,
          }
        : undefined;
    callbacks.onLookupSelection?.(text, contextText, rect, audioClip);
  });

  function resolveActiveGroup(p: ListeningIntensiveProps): ListeningQuestionGroup | undefined {
    const sectionGroups = p.groups.filter((g) => g.section === p.activeSection);
    return (
      sectionGroups.find((g) => g.id === p.activeGroupId) ??
      sectionGroups[0] ??
      p.groups[0]
    );
  }

  function computeClipWindow(p: ListeningIntensiveProps, grp?: ListeningQuestionGroup) {
    if (p.fullExamMode) {
      const duration = Math.max(1, p.durationSec || 1);
      return { hasGroupClip: false, clipActive: false, startSec: 0, endSec: duration, duration };
    }
    const grpStart = grp?.startSec;
    const grpEnd = grp?.endSec;
    const hasGroupClip =
      typeof grpStart === 'number' &&
      typeof grpEnd === 'number' &&
      grpEnd > grpStart;
    const clipActive = hasGroupClip && (p.clipMode ?? 'group') === 'group';
    const startSec = clipActive ? grpStart : 0;
    const endSec = clipActive ? grpEnd : Math.max(1, p.durationSec || 1);
    const duration = Math.max(1, endSec - startSec);
    return { hasGroupClip, clipActive, startSec, endSec, duration };
  }

  function resolveFullExamPhaseText(p: ListeningIntensiveProps): {
    label: string;
    group: ListeningQuestionGroup | null;
    firstStartSec: number | null;
  } {
    const firstGrp = p.groups.find((g) => typeof g.startSec === 'number') ?? null;
    const firstStartSec = typeof firstGrp?.startSec === 'number' ? firstGrp.startSec : null;
    const liveGrp =
      p.groups.find((g) => g.id === p.fullExamActiveGroupId) ?? null;
    if (p.fullExamFinished) {
      return { label: '整套听力播放完毕', group: null, firstStartSec };
    }
    if (liveGrp) {
      return {
        label: `Section ${liveGrp.section} · ${liveGrp.title}（${liveGrp.questionRange}）`,
        group: liveGrp,
        firstStartSec,
      };
    }
    if (firstStartSec !== null && p.currentTimeSec < firstStartSec - 1.5) {
      return {
        label: `开头试音与读题说明（第 1 题约 ${formatTime(firstStartSec)} 开始）`,
        group: null,
        firstStartSec,
      };
    }
    return { label: '整套听力连播中', group: null, firstStartSec };
  }

  function shellSignature(p: ListeningIntensiveProps): string {
    if (p.loadingPaper || p.loadError || p.fullExamMode) return '';
    return JSON.stringify({
      paperId: p.paperId,
      paperTitle: p.paperTitle,
      isWideOpen: Boolean(p.isWideOpen),
      companionRole: p.companionRole ?? 'full',
      scoreCalcOpen,
      scoreCalcWrongCount: scoreCalcWrongs.size,
      transcriptDownloadStatus: p.transcriptDownloadStatus,
      transcriptSavedPath: p.transcriptSavedPath ?? '',
      sharedPath: p.sharedTranscriptInfo?.notePath ?? '',
      audioDownloadStatus: p.audioDownloadStatus,
      audioDownloadPercent: p.audioDownloadPercent ?? 0,
      secRanges: getSectionMeta(p.examLevel).map((sec) => {
        const sg = p.groups.filter((g) => g.section === sec.id);
        const s = sg.find((g) => typeof g.startSec === 'number')?.startSec;
        const e = [...sg].reverse().find((g) => typeof g.endSec === 'number')?.endSec;
        return typeof s === 'number' && typeof e === 'number' ? `${s}-${e}` : sg.length;
      }),
    });
  }

  function structureSignature(p: ListeningIntensiveProps): string {
    return JSON.stringify({
      paperId: p.paperId,
      paperTitle: p.paperTitle,
      isWideOpen: Boolean(p.isWideOpen),
      companionRole: p.companionRole ?? 'full',
      loadingPaper: p.loadingPaper,
      loadError: p.loadError,
      activeSection: p.activeSection,
      activeGroupId: p.activeGroupId,
      clipMode: p.clipMode ?? 'group',
      fullExamMode: Boolean(p.fullExamMode),
      fullExamFinished: Boolean(p.fullExamFinished),
      transcriptMode: p.transcriptMode,
      narrowPane: p.narrowPane,
      audioState: p.audioState,
      audioErrorDetail: p.audioErrorDetail,
      audioStalled: Boolean(p.audioStalled),
      transcriptDownloadStatus: p.transcriptDownloadStatus,
      transcriptSavedPath: p.transcriptSavedPath,
      audioDownloadStatus: p.audioDownloadStatus,
      audioDownloadPercent: p.audioDownloadPercent,
      audioAlignmentStatus: p.audioAlignmentStatus ?? 'idle',
      playbackRate: p.playbackRate,
      shadowingGapRatio: p.shadowingGapRatio ?? 0,
      shadowingPauseRemainingSec: p.shadowingPauseRemainingSec ?? null,
      vocabHighlightCount: p.vocabHighlightWords?.length ?? 0,
      keywordHighlightOn,
      contentClozeOn,
      preReadRemainingSec,
      loopSegmentId: p.loopSegmentId,
      loopSentenceId: p.loopSentenceId ?? null,
      highlightOffsetMs: p.highlightOffsetMs ?? 280,
      highlightedQuestionBlockId: p.highlightedQuestionBlockId,
      answersExpanded: p.answersExpanded,
      selfCheck: p.selfCheck,
      mistakeKeys: Object.keys(p.mistakeByQuestion || {}),
      questionTranslations: Object.entries(p.questionTranslations || {}).map(([k, v]) => [
        k,
        v.status,
        v.visible ? 1 : 0,
        v.builtIn ? 1 : 0,
        v.stemZh || '',
        v.optionsZh ? `${v.optionsZh.A || ''}|${v.optionsZh.B || ''}|${v.optionsZh.C || ''}|${v.optionsZh.D || ''}` : '',
        v.error || '',
      ]),
      groupsMeta: p.groups.map((g) => ({
        id: g.id,
        s: g.startSec,
        e: g.endSec,
        segCount: g.segments.length,
        ans: g.questions.map((q) => q.selectedKey ?? ''),
      })),
    });
  }

  function applyScrubVisual(relSec: number, durSec: number): void {
    const safeDur = Math.max(1, durSec);
    const clamped = Math.max(0, Math.min(safeDur, relSec));
    const pct = (clamped / safeDur) * 100;
    const pctStr = `${pct.toFixed(2)}%`;
    if (playerFillEl) playerFillEl.style.width = pctStr;
    if (playerThumbEl) playerThumbEl.style.left = pctStr;
    if (playerBarEl) {
      playerBarEl.setAttribute('aria-valuemax', String(Math.round(safeDur)));
      playerBarEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
      playerBarEl.setAttribute('aria-valuetext', `${formatTime(clamped)} / ${formatTime(safeDur)}`);
    }
    if (playerCurTimeEl) playerCurTimeEl.textContent = formatTime(clamped);
    if (playerDurTimeEl) playerDurTimeEl.textContent = formatTime(safeDur);
  }

  function captureVisibleSegmentAnchor(scrollHost: HTMLElement | null): {
    segmentId: string;
    top: number;
  } | null {
    if (!scrollHost || scrollHost.scrollTop <= 2) return null;
    const stickyHead = root.querySelector<HTMLElement>('.ciyu-transcript-sticky-head');
    const hostRect = scrollHost.getBoundingClientRect();
    const visibleTop = stickyHead
      ? Math.max(hostRect.top, stickyHead.getBoundingClientRect().bottom)
      : hostRect.top;
    const items = root.querySelectorAll<HTMLElement>('.ciyu-segment-item[data-segment-id]');
    if (props.activeSegmentId) {
      for (const item of items) {
        if (item.dataset.segmentId === props.activeSegmentId) {
          const r = item.getBoundingClientRect();
          if (r.bottom > visibleTop + 4 && r.top < hostRect.bottom - 16) {
            return { segmentId: props.activeSegmentId, top: r.top };
          }
        }
      }
    }
    for (const item of items) {
      const r = item.getBoundingClientRect();
      if (r.bottom > visibleTop + 4) {
        return { segmentId: item.dataset.segmentId!, top: r.top };
      }
    }
    return null;
  }

  function restoreVisibleSegmentAnchor(
    scrollHost: HTMLElement | null,
    anchor: { segmentId: string; top: number } | null
  ): void {
    if (!scrollHost || !anchor) return;
    const items = root.querySelectorAll<HTMLElement>('.ciyu-segment-item[data-segment-id]');
    for (const item of items) {
      if (item.dataset.segmentId === anchor.segmentId) {
        const afterTop = item.getBoundingClientRect().top;
        const delta = afterTop - anchor.top;
        if (Math.abs(delta) > 0.5) {
          scrollHost.scrollTop = Math.max(0, scrollHost.scrollTop + delta);
        }
        return;
      }
    }
  }

  let scoreCalcOpen = false;
  const scoreCalcWrongs = new Set<number>();

  function patchPlaybackInPlace(): void {
    root.dataset.playing = String(Boolean(props.playing));
    const activeGroup = resolveActiveGroup(props);
    const clip = computeClipWindow(props, activeGroup);
    currentClipStart = clip.startSec;
    currentClipDuration = clip.duration;

    if (playerPlayBtnEl) {
      playerPlayBtnEl.title = props.playing ? '暂停（快捷键 Space）' : '播放（快捷键 Space）';
      playerPlayBtnEl.setAttribute('aria-pressed', String(props.playing));
      playerPlayBtnEl.replaceChildren(createIcon(props.playing ? 'pause-solid' : 'play-solid', 'md'));
      const audioBarRegion = playerPlayBtnEl.closest<HTMLElement>('.ciyu-audio-bar');
      if (audioBarRegion) audioBarRegion.dataset.playing = String(Boolean(props.playing));
    }

    if (playerBarEl && !isScrubbing) {
      const rel = Math.max(0, Math.min(clip.duration, props.currentTimeSec - clip.startSec));
      applyScrubVisual(rel, clip.duration);
    }

    if (props.fullExamMode) {
      const phase = resolveFullExamPhaseText(props);
      if (fullExamPhaseEl) fullExamPhaseEl.textContent = phase.label;
      if (fullExamSkipIntroBtnEl) {
        const showSkip =
          !props.selfCheck?.fullSubmitted &&
          phase.firstStartSec !== null &&
          props.currentTimeSec < phase.firstStartSec - 2;
        fullExamSkipIntroBtnEl.hidden = !showSkip;
      }
      if (fullExamLocateBtnEl) {
        fullExamLocateBtnEl.hidden = !phase.group;
        if (phase.group) {
          fullExamLocateBtnEl.dataset.targetGroupId = phase.group.id;
        }
      }
      const liveId = props.fullExamActiveGroupId ?? '';
      for (const card of Array.from(root.querySelectorAll<HTMLElement>('[data-full-exam-group]'))) {
        const isLive = Boolean(liveId && card.dataset.fullExamGroup === liveId && !props.fullExamFinished);
        card.dataset.liveGroup = String(isLive);
      }
      for (const dot of Array.from(root.querySelectorAll<HTMLElement>('[data-exam-dot-group]'))) {
        const isLive = Boolean(liveId && dot.dataset.examDotGroup === liveId && !props.fullExamFinished);
        dot.dataset.live = String(isLive);
      }
      return;
    }

    // 同步隐藏/显示中文状态而不重建 DOM，并按当前视口内的对话条精确锚定纵向像素位置
    const nextHideZh = String(Boolean(props.hideChineseInBilingual));
    if (root.dataset.hideZh !== nextHideZh) {
      const scrollHost = root.closest<HTMLElement>('.ciyu-wide-study-body, .ciyu-sidebar-body');
      const anchor = captureVisibleSegmentAnchor(scrollHost);
      root.dataset.hideZh = nextHideZh;
      restoreVisibleSegmentAnchor(scrollHost, anchor);
    }
    if (hideZhBtnEl) {
      hideZhBtnEl.textContent = props.hideChineseInBilingual ? '显示中文译文' : '单独隐藏中文';
      hideZhBtnEl.className = props.hideChineseInBilingual
        ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
        : 'ciyu-mini-btn ciyu-toggle-stable-btn--md';
      hideZhBtnEl.setAttribute('aria-pressed', String(props.hideChineseInBilingual));
    }

    const followOn = props.followHighlight !== false;
    if (followHighlightBtnEl) {
      followHighlightBtnEl.textContent = followOn ? '跟随高亮：开' : '跟随高亮：关';
      followHighlightBtnEl.className = followOn
        ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
        : 'ciyu-mini-btn ciyu-toggle-stable-btn--md';
      followHighlightBtnEl.setAttribute('aria-pressed', String(followOn));
    }

    // 同步段落与句子高亮而不重建 DOM
    let activeSegEl: HTMLElement | null = null;
    for (const item of Array.from(root.querySelectorAll<HTMLElement>('.ciyu-segment-item'))) {
      const isActive = item.dataset.segmentId === props.activeSegmentId;
      item.dataset.active = String(isActive);
      if (isActive) activeSegEl = item;
      const selBtn = item.querySelector<HTMLButtonElement>('.ciyu-seg-select-btn');
      if (selBtn) {
        selBtn.textContent = isActive ? '已选本段' : '选定本段';
        selBtn.className = isActive
          ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-seg-select-btn'
          : 'ciyu-mini-btn ciyu-seg-select-btn';
      }
    }
    let activeSentEl: HTMLElement | null = null;
    for (const pair of Array.from(root.querySelectorAll<HTMLElement>('.ciyu-sentence-pair'))) {
      const isSentActive = pair.dataset.sentenceId === props.activeSentenceId;
      pair.dataset.active = String(isSentActive);
      const playBtn = pair.querySelector<HTMLButtonElement>('.ciyu-sent-play-btn');
      if (playBtn) {
        playBtn.classList.toggle('ciyu-sent-play-btn--active', isSentActive);
        playBtn.setAttribute('aria-pressed', String(isSentActive));
      }
      if (isSentActive) activeSentEl = pair;
    }

    if (!followOn) {
      lastAutoScrolledSegmentId = null;
    } else if (props.activeSegmentId && (props.playing || activeSegEl)) {
      const scrollKey = `${props.activeSegmentId}::${props.activeSentenceId ?? ''}`;
      if (props.playing && scrollKey !== lastAutoScrolledSegmentId) {
        const targetEl = activeSentEl ?? activeSegEl;
        if (targetEl && targetEl.offsetParent !== null) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          lastAutoScrolledSegmentId = scrollKey;
        }
      }
    }
  }

  function render(): void {
    root.dataset.playing = String(Boolean(props.playing));
    const scrollHost = root.closest<HTMLElement>('.ciyu-wide-study-body, .ciyu-sidebar-body');
    const nextScrollContext = props.fullExamMode
      ? `${props.paperId}::full-exam`
      : `${props.paperId}::${props.activeSection}::${props.activeGroupId}`;
    const sameContext = Boolean(scrollHost && lastScrollContext === nextScrollContext);
    const savedScrollTop = sameContext && scrollHost ? scrollHost.scrollTop : -1;
    const savedAnchor = sameContext ? captureVisibleSegmentAnchor(scrollHost) : null;
    lastScrollContext = nextScrollContext;

    lastStructureSig = structureSignature(props);
    cancelActiveScrub();
    playerBarEl = null;
    playerFillEl = null;
    playerThumbEl = null;
    playerCurTimeEl = null;
    playerDurTimeEl = null;
    playerPlayBtnEl = null;
    fullExamPhaseEl = null;
    fullExamSkipIntroBtnEl = null;
    fullExamLocateBtnEl = null;
    hideZhBtnEl = null;
    followHighlightBtnEl = null;
    if (!sameContext) lastAutoScrolledSegmentId = null;

    const companionRole = props.companionRole ?? 'full';
    const nextShellSig = companionRole === 'transcript-only' ? '' : shellSignature(props);
    const reuseShell = Boolean(
      nextShellSig &&
      nextShellSig === lastShellSig &&
      secTabsEl &&
      secTabsEl.isConnected &&
      secTabsEl.parentElement === root
    );

    transcriptModeLens?.destroy?.();
    transcriptModeLens = null;
    if (reuseShell && secTabsEl) {
      while (secTabsEl.nextSibling) {
        secTabsEl.nextSibling.remove();
      }
      const nextSecIdx = Math.max(0, getSectionMeta(props.examLevel).findIndex((s) => s.id === props.activeSection));
      secTabsLens?.setActive(nextSecIdx, false);
    } else {
      lastShellSig = nextShellSig;
      scoreCalcCleanup?.();
      scoreCalcCleanup = null;
      ringsModalCleanup?.();
      ringsModalCleanup = null;
      secTabsLens?.destroy?.();
      secTabsEl = null;
      secTabsLens = null;
      root.replaceChildren();
    }
    root.dataset.companionRole = companionRole;
    root.dataset.narrowPane = props.narrowPane;
    root.dataset.hideZh = String(Boolean(props.hideChineseInBilingual));

    const buildTranscriptColumn = (
      activeGroup: ListeningQuestionGroup,
      clip: ReturnType<typeof computeClipWindow>,
      tsLevel: string
    ): HTMLElement => {
      const transcriptCol = el(
        'article',
        'ciyu-surface ciyu-transcript-card ciyu-listen-col-transcript'
      );

      const modeHeader = el('div', 'ciyu-transcript-mode-header');
      const modeTitleWrap = el('div', 'ciyu-paper-info');
      modeTitleWrap.appendChild(el('strong', 'ciyu-settings-title', '听力原文对照'));

      const tsBadge = el(
        'span',
        tsLevel === 'sentence'
          ? 'ciyu-meta-plain ciyu-meta-plain--ok'
          : clip.hasGroupClip || tsLevel === 'paragraph'
          ? 'ciyu-meta-plain ciyu-meta-plain--accent'
          : 'ciyu-meta-plain',
        tsLevel === 'sentence'
          ? '句级时间戳'
          : clip.hasGroupClip
          ? `题组切片 ${formatTime(clip.startSec)}–${formatTime(clip.endSec)}`
          : tsLevel === 'paragraph'
          ? '段落级时间戳'
          : '整轨播放'
      );
      modeTitleWrap.appendChild(tsBadge);

      const modeSwitch = el('div', 'ciyu-apple-segmented ciyu-listening-mode-seg');
      modeSwitch.setAttribute('role', 'tablist');
      const modes: Array<{ id: ListeningTranscriptMode; label: string }> = [
        { id: 'blind', label: '盲听' },
        { id: 'en', label: '英文对照' },
        { id: 'bilingual', label: '中英对照' },
      ];
      const modeBtns: HTMLButtonElement[] = [];
      let activeModeIdx = 0;
      modes.forEach((m, idx) => {
        const isCurrent = props.transcriptMode === m.id;
        if (isCurrent) activeModeIdx = idx;
        const mBtn = el(
          'button',
          isCurrent
            ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active'
            : 'ciyu-apple-seg-btn',
          m.label
        );
        mBtn.type = 'button';
        mBtn.setAttribute('role', 'tab');
        mBtn.setAttribute('aria-selected', String(isCurrent));
        modeBtns.push(mBtn);
        modeSwitch.appendChild(mBtn);
      });
      transcriptModeLens?.destroy?.();
      transcriptModeLens = attachLiquidLens({
        container: modeSwitch,
        buttons: modeBtns,
        activeIndex: activeModeIdx,
        cacheKey: 'cet6-listening-transcript-mode',
        onSelect: (idx) => {
          const picked = modes[idx];
          if (picked && picked.id !== props.transcriptMode) {
            callbacks.onChangeTranscriptMode?.(picked.id);
          }
        },
      });
      modeHeader.append(modeTitleWrap, modeSwitch);

      const sourceMeta = el('div', 'ciyu-source-meta-bar');
      const srcInfo = el('span', 'ciyu-paper-info');
      srcInfo.append(
        el('span', 'ciyu-section-label', '来源：'),
        el('span', undefined, props.transcriptSourceLabel)
      );
      if (props.transcriptMode !== 'blind') {
        if (props.audioAlignmentStatus === 'aligning') {
          srcInfo.appendChild(el('span', 'ciyu-badge ciyu-badge--neutral', '波形对齐中…'));
        } else if (props.audioAlignmentStatus === 'aligned') {
          srcInfo.appendChild(el('span', 'ciyu-badge ciyu-badge--ok', '毫秒句对齐'));
        }
      }
      sourceMeta.appendChild(srcInfo);

      const metaTools = el('div', 'ciyu-paper-actions');
      if (callbacks.onToggleFollowHighlight && props.transcriptMode !== 'blind') {
        const followOn = props.followHighlight !== false;
        const followBtn = el(
          'button',
          followOn
            ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
            : 'ciyu-mini-btn ciyu-toggle-stable-btn--md',
          followOn ? '跟随高亮：开' : '跟随高亮：关'
        );
        followBtn.type = 'button';
        followBtn.setAttribute('aria-pressed', String(followOn));
        followBtn.title = followOn
          ? '播放时自动高亮并滚动到当前段落（点击关闭）'
          : '已关闭自动跟随高亮（点击开启）';
        followBtn.addEventListener('click', () =>
          callbacks.onToggleFollowHighlight?.(!(props.followHighlight !== false))
        );
        followHighlightBtnEl = followBtn;
        metaTools.appendChild(followBtn);

        if (callbacks.onAdjustHighlightOffset && followOn) {
          const curOffset = props.highlightOffsetMs ?? 280;
          const stepper = el('span', 'ciyu-offset-stepper');
          stepper.title = '微调高亮提前量（适配蓝牙耳机延迟；点中间数值恢复默认 +0.28s）';
          const minusBtn = el('button', 'ciyu-offset-btn', '-0.1s');
          minusBtn.type = 'button';
          minusBtn.addEventListener('click', () =>
            callbacks.onAdjustHighlightOffset?.((props.highlightOffsetMs ?? 280) - 100)
          );
          const valBtn = el(
            'button',
            'ciyu-offset-val',
            `${curOffset >= 0 ? '+' : ''}${(curOffset / 1000).toFixed(2)}s`
          );
          valBtn.type = 'button';
          valBtn.addEventListener('click', () => callbacks.onAdjustHighlightOffset?.(280));
          const plusBtn = el('button', 'ciyu-offset-btn', '+0.1s');
          plusBtn.type = 'button';
          plusBtn.addEventListener('click', () =>
            callbacks.onAdjustHighlightOffset?.((props.highlightOffsetMs ?? 280) + 100)
          );
          stepper.append(minusBtn, valBtn, plusBtn);
          metaTools.appendChild(stepper);
        }
      }

      if (props.transcriptMode !== 'blind') {
        const kwBtn = el(
          'button',
          keywordHighlightOn
            ? 'ciyu-mini-btn ciyu-mini-btn--accent'
            : 'ciyu-mini-btn',
          keywordHighlightOn ? '关键词轻亮：开' : '关键词轻亮：关'
        );
        kwBtn.type = 'button';
        kwBtn.setAttribute('aria-pressed', String(keywordHighlightOn));
        kwBtn.title = '自动轻亮生词本已收录词汇与本题组选项关键词（Montero Perez 关键词字幕研究）';
        kwBtn.addEventListener('click', () => {
          keywordHighlightOn = !keywordHighlightOn;
          render();
        });
        metaTools.appendChild(kwBtn);

        const clozeBtn = el(
          'button',
          contentClozeOn
            ? 'ciyu-mini-btn ciyu-mini-btn--accent'
            : 'ciyu-mini-btn',
          contentClozeOn ? '实词挖空：开' : '实词挖空'
        );
        clozeBtn.type = 'button';
        clozeBtn.setAttribute('aria-pressed', String(contentClozeOn));
        clozeBtn.title = '遮蔽原文高频实词，点按单格即显，将看字幕升级为主动抓词听写';
        clozeBtn.addEventListener('click', () => {
          contentClozeOn = !contentClozeOn;
          if (!contentClozeOn) revealedClozeKeys.clear();
          render();
        });
        metaTools.appendChild(clozeBtn);
      }

      if (props.transcriptMode === 'bilingual') {
        const hideZhBtn = el(
          'button',
          props.hideChineseInBilingual
            ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
            : 'ciyu-mini-btn ciyu-toggle-stable-btn--md',
          props.hideChineseInBilingual ? '显示中文译文' : '单独隐藏中文'
        );
        hideZhBtn.type = 'button';
        hideZhBtn.setAttribute('aria-pressed', String(props.hideChineseInBilingual));
        hideZhBtn.addEventListener('click', () =>
          callbacks.onToggleHideChinese?.(!props.hideChineseInBilingual)
        );
        hideZhBtnEl = hideZhBtn;
        metaTools.appendChild(hideZhBtn);
      }
      if (metaTools.childElementCount > 0) {
        sourceMeta.appendChild(metaTools);
      }

      const stickyHead = el('div', 'ciyu-transcript-sticky-head');
      stickyHead.append(modeHeader, sourceMeta);
      transcriptCol.appendChild(stickyHead);

      const effectiveMode: ListeningTranscriptMode =
        companionRole === 'transcript-only'
          ? props.transcriptMode
          : props.narrowPane === 'bilingual'
          ? 'bilingual'
          : props.narrowPane === 'en' && props.transcriptMode === 'blind'
          ? 'en'
          : props.transcriptMode;

      if (effectiveMode === 'blind') {
        const blindBox = el('div', 'ciyu-state-card ciyu-blind-hero');
        const icon = el('div', 'ciyu-state-icon');
        icon.appendChild(createIcon('headphones', 'lg'));
        blindBox.append(
          icon,
          el('h4', 'ciyu-state-title', '当前处于「盲听自查」模式'),
          el(
            'p',
            'ciyu-state-desc',
            clip.clipActive
              ? `已自动截取本题组音频（${formatTime(clip.startSec)} – ${formatTime(clip.endSec)}），播完自动暂停。卡壳时可点下方任意单句「临时偷看」而不剧透后续句子。`
              : '已遮蔽全文原文与译文。卡壳时可点击下方单句卡片原地「临时偷看这一句」，绝不剧透整篇。'
          )
        );
        const revealActions = el('div', 'ciyu-quick-picks');
        const showEn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '展开英文对照');
        showEn.type = 'button';
        showEn.addEventListener('click', () => callbacks.onChangeTranscriptMode?.('en'));

        const showBi = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '展开中英对照');
        showBi.type = 'button';
        showBi.addEventListener('click', () => callbacks.onChangeTranscriptMode?.('bilingual'));

        revealActions.append(showEn, showBi);
        if (blindPeekedIds.size > 0) {
          const hideAllPeekBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `重新遮蔽已偷看 (${blindPeekedIds.size})`);
          hideAllPeekBtn.type = 'button';
          hideAllPeekBtn.addEventListener('click', () => {
            blindPeekedIds.clear();
            render();
          });
          revealActions.appendChild(hideAllPeekBtn);
        }
        blindBox.appendChild(revealActions);
        transcriptCol.appendChild(blindBox);

        // 盲听单句防剧透临时偷看列表：只揭示点击的这一句，其余句子保持遮罩
        if (activeGroup.segments.length > 0) {
          const peekList = el('ul', 'ciyu-blind-peek-list');
          let sentOrdinal = 0;
          for (const seg of activeGroup.segments) {
            const units =
              seg.sentences && seg.sentences.length > 0
                ? seg.sentences
                : [{ id: seg.id, en: seg.textEn, zh: seg.translationZh, startSec: seg.startSec, endSec: seg.endSec, timeLabel: seg.timeLabel }];
            for (const unit of units) {
              sentOrdinal += 1;
              const isPeeked = blindPeekedIds.has(unit.id);
              const isLive =
                (tsLevel === 'sentence' && props.activeSentenceId === unit.id) ||
                (tsLevel !== 'sentence' && props.activeSegmentId === seg.id);
              const li = el(
                'li',
                [
                  'ciyu-blind-peek-card',
                  isPeeked ? 'ciyu-blind-peek-card--open' : '',
                  isLive ? 'ciyu-blind-peek-card--live' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
              );
              li.dataset.sentenceId = unit.id;

              const rowHead = el('div', 'ciyu-blind-peek-head');
              const metaLeft = el('div', 'ciyu-paper-info');
              const spBadge = el('span', 'ciyu-speaker-badge', seg.speaker);
              if (seg.speakerRole) spBadge.dataset.role = seg.speakerRole;
              metaLeft.append(
                spBadge,
                el('span', 'ciyu-blind-peek-idx', `第 ${sentOrdinal} 句`)
              );
              if (isLive) {
                metaLeft.appendChild(el('span', 'ciyu-badge ciyu-badge--accent', '播放中'));
              }

              const metaRight = el('div', 'ciyu-paper-actions');
              if (typeof unit.startSec === 'number') {
                const playSentBtn = el(
                  'button',
                  'ciyu-time-jump-btn',
                  unit.timeLabel ?? formatTime(unit.startSec)
                );
                playSentBtn.type = 'button';
                playSentBtn.title = '重听这一句';
                playSentBtn.addEventListener('click', (ev) => {
                  ev.stopPropagation();
                  if (seg.sentences && seg.sentences.length > 0 && callbacks.onSelectSentence) {
                    callbacks.onSelectSentence(seg.id, unit.id, unit.startSec);
                  } else {
                    callbacks.onSelectSegment?.(seg.id, true);
                  }
                });
                metaRight.appendChild(playSentBtn);
              }
              const peekToggleBtn = el(
                'button',
                isPeeked ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
                isPeeked ? '遮起本句' : '偷看本句'
              );
              peekToggleBtn.type = 'button';
              peekToggleBtn.setAttribute('aria-expanded', String(isPeeked));
              peekToggleBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (isPeeked) blindPeekedIds.delete(unit.id);
                else blindPeekedIds.add(unit.id);
                render();
              });
              metaRight.appendChild(peekToggleBtn);
              rowHead.append(metaLeft, metaRight);
              li.appendChild(rowHead);

              if (isPeeked) {
                const revealedBody = el('div', 'ciyu-blind-peek-body');
                revealedBody.appendChild(el('p', 'ciyu-segment-en ciyu-selectable-prose', unit.en));
                if (unit.zh) {
                  revealedBody.appendChild(el('p', 'ciyu-segment-zh', unit.zh));
                }
                li.appendChild(revealedBody);
              } else {
                const maskBtn = el('button', 'ciyu-blind-mask-bar');
                maskBtn.type = 'button';
                maskBtn.title = '点击仅展开这一句的中英原文，不剧透后续句子';
                maskBtn.append(
                  el('span', 'ciyu-blind-mask-lines'),
                  el('span', 'ciyu-blind-mask-tip', '点击偷看这一句（不剧透其他句）')
                );
                maskBtn.addEventListener('click', () => {
                  blindPeekedIds.add(unit.id);
                  render();
                });
                li.appendChild(maskBtn);
              }
              peekList.appendChild(li);
            }
          }
          transcriptCol.appendChild(peekList);
        }
      } else if (activeGroup.segments.length === 0) {
        const emptyTranscriptCard = el('div', 'ciyu-state-card');
        emptyTranscriptCard.append(
          el('h4', 'ciyu-state-title', '当前套卷暂未附带独立听力文字稿'),
          el(
            'p',
            'ciyu-state-desc',
            '已为你截取每组音频片段并载入全部 25 道选择题与解析，支持选项划词查词与盲听自查。若有英文/双语听力原文（支持 [00:15] 时间戳），可粘贴补充保存。'
          )
        );

        if (callbacks.onPasteTranscript) {
          const togglePasteBtn = el(
            'button',
            'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
            showPasteBox ? '收起原文录入框' : '粘贴补充本套听力原文'
          );
          togglePasteBtn.type = 'button';
          togglePasteBtn.addEventListener('click', () => {
            showPasteBox = !showPasteBox;
            render();
          });
          emptyTranscriptCard.appendChild(togglePasteBtn);

          if (showPasteBox) {
            const pasteForm = el('div', 'ciyu-paste-transcript-box');
            const area = el('textarea', 'ciyu-textarea');
            area.rows = 6;
            area.placeholder =
              '粘贴英文或双语听力原文（支持 [00:12] W: ... 或段落文本），保存后自动写入 词屿/六级题库/听力原文/ 并支持划词翻译。';
            area.value = pasteDraft;
            area.addEventListener('input', () => {
              pasteDraft = area.value;
            });
            const saveTranscriptBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '保存并启用原文对照');
            saveTranscriptBtn.type = 'button';
            saveTranscriptBtn.addEventListener('click', () => {
              if (!pasteDraft.trim()) return;
              callbacks.onPasteTranscript?.(props.paperId, pasteDraft.trim());
              showPasteBox = false;
              pasteDraft = '';
            });
            pasteForm.append(area, saveTranscriptBtn);
            emptyTranscriptCard.appendChild(pasteForm);
          }
        }
        transcriptCol.appendChild(emptyTranscriptCard);
      } else {
        const hasDialogueSpeakers = activeGroup.segments.some(
          (s) => s.speakerRole === 'a' || s.speakerRole === 'b'
        );
        const guideText = hasDialogueSpeakers
          ? '♂ 男士（蓝标）· ♀ 女士（玫红标）｜点击「选定本段」自动跳到该段进度（暂停时保持暂停），拖选英文可查词。'
          : '点击「选定本段」可自动跳到该段音频进度（暂停时保持暂停）；直接拖选英文可查词或加入生词本。';
        transcriptCol.appendChild(el('div', 'ciyu-next-review-tag', guideText));

        const vocabSet = new Set(props.vocabHighlightWords ?? []);
        const optionKwSet = extractOptionKeywords(activeGroup);
        const onToggleClozeWord = (key: string) => {
          if (revealedClozeKeys.has(key)) revealedClozeKeys.delete(key);
          else revealedClozeKeys.add(key);
          render();
        };

        const segList = el('ul', 'ciyu-segment-list');
        for (const seg of activeGroup.segments) {
          const isSegActive = props.activeSegmentId === seg.id;
          const item = el('li', 'ciyu-segment-item');
          item.dataset.active = String(isSegActive);
          item.dataset.segmentId = seg.id;
          item.dataset.role = seg.speakerRole ?? 'narrator';

          const segTop = el('div', 'ciyu-segment-top');
          const leftBadges = el('div', 'ciyu-paper-info');
          const speakerBadge = el('span', 'ciyu-speaker-badge', seg.speaker);
          if (seg.speakerRole) speakerBadge.dataset.role = seg.speakerRole;
          leftBadges.appendChild(speakerBadge);

          if (seg.questionNumbers && seg.questionNumbers.length > 0) {
            const firstQNo = seg.questionNumbers[0];
            const targetQ = activeGroup.questions.find((q) => q.number === firstQNo);
            const qJump = el(
              'button',
              'ciyu-meta-link',
              `对应第 ${seg.questionNumbers.join('、')} 题`
            );
            qJump.type = 'button';
            qJump.addEventListener('click', () =>
              callbacks.onJumpToQuestion?.(
                firstQNo,
                targetQ?.blockId ?? `cet6-${props.paperId}-q${firstQNo}`
              )
            );
            leftBadges.appendChild(qJump);
          }
          segTop.appendChild(leftBadges);

          const rightControls = el('div', 'ciyu-paper-actions');
          if (typeof seg.startSec === 'number') {
            const jumpBtn = el(
              'button',
              'ciyu-time-jump-btn',
              seg.timeLabel ?? formatTime(seg.startSec)
            );
            jumpBtn.type = 'button';
            jumpBtn.title = '跳转到本段音频位置（保持当前播放/暂停状态）';
            jumpBtn.addEventListener('click', () => {
              callbacks.onSelectSegment?.(seg.id, false);
            });
            rightControls.appendChild(jumpBtn);
          }
          const manualBtn = el(
            'button',
            isSegActive
              ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-seg-select-btn'
              : 'ciyu-mini-btn ciyu-seg-select-btn',
            isSegActive ? '已选本段' : '选定本段'
          );
          manualBtn.type = 'button';
          manualBtn.title = '选定本段并自动跳转到该段音频进度（原暂停则保持暂停）';
          manualBtn.addEventListener('click', () => callbacks.onSelectSegment?.(seg.id, false));
          rightControls.appendChild(manualBtn);
          segTop.appendChild(rightControls);
          item.appendChild(segTop);

          if (seg.sentences && seg.sentences.length > 0) {
            item.dataset.hasSentences = 'true';
            const sentWrap = el('div', 'ciyu-sentence-stack');
            for (const sent of seg.sentences) {
              const isSentActive =
                tsLevel === 'sentence' && props.activeSentenceId === sent.id;
              const isSentLooping = props.loopSentenceId === sent.id;
              const pair = el('div', 'ciyu-sentence-pair');
              pair.dataset.active = String(isSentActive);
              pair.dataset.looping = String(isSentLooping);
              pair.dataset.sentenceId = sent.id;
              if (typeof sent.startSec === 'number' && typeof sent.endSec === 'number' && sent.endSec > sent.startSec) {
                pair.dataset.ciyuPaperId = props.paperId;
                pair.dataset.ciyuPaperTitle = props.paperTitle;
                pair.dataset.startSec = String(sent.startSec);
                pair.dataset.endSec = String(sent.endSec);
                pair.dataset.sentenceEn = sent.en;
              }

              const pairBody = el('div', 'ciyu-sentence-pair-body');
              // 英文原文专用于阅读与划词/精读查词，支持生词/选项关键词轻亮与实词轻挖空
              const enLine = el('p', 'ciyu-segment-en ciyu-selectable-prose');
              appendDecoratedEnglishText(
                enLine,
                sent.en,
                vocabSet,
                optionKwSet,
                keywordHighlightOn,
                contentClozeOn,
                revealedClozeKeys,
                sent.id,
                onToggleClozeWord
              );
              pairBody.appendChild(enLine);

              if (effectiveMode === 'bilingual') {
                if (sent.zh) {
                  const zhLine = el('p', 'ciyu-segment-zh', sent.zh);
                  if (tsLevel === 'sentence' && typeof sent.startSec === 'number') {
                    zhLine.classList.add('ciyu-sentence-clickable');
                    zhLine.title = `点击中文译文从该句重听 (${sent.timeLabel ?? formatTime(sent.startSec)})`;
                    zhLine.addEventListener('click', () => {
                      const sel = root.ownerDocument.getSelection();
                      if (sel && !sel.isCollapsed) return;
                      if (root.ownerDocument.body.classList.contains('ciyu-reading-lock')) return;
                      callbacks.onSelectSentence?.(seg.id, sent.id, sent.startSec);
                    });
                  }
                  pairBody.appendChild(zhLine);
                } else {
                  pairBody.appendChild(
                    el('p', 'ciyu-segment-zh ciyu-segment-zh--missing', '（来源暂无该句中文译文）')
                  );
                }
              }

              pair.appendChild(pairBody);

              const canJumpSent =
                tsLevel === 'sentence' && typeof sent.startSec === 'number';
              const canLoopSent = Boolean(
                callbacks.onToggleLoopSentence &&
                canJumpSent &&
                typeof sent.endSec === 'number' &&
                sent.endSec > sent.startSec!
              );
              if (canJumpSent || canLoopSent) {
                const sentActions = el('div', 'ciyu-sent-actions');
                const sentEq = el('span', 'ciyu-sent-eq');
                sentEq.setAttribute('aria-hidden', 'true');
                sentEq.append(el('i'), el('i'), el('i'));
                sentActions.appendChild(sentEq);
                if (canJumpSent) {
                  const playSentBtn = el(
                    'button',
                    isSentActive
                      ? 'ciyu-sent-play-btn ciyu-sent-play-btn--active'
                      : 'ciyu-sent-play-btn'
                  );
                  playSentBtn.type = 'button';
                  playSentBtn.setAttribute('aria-pressed', String(isSentActive));
                  playSentBtn.title = `从本句开始播放 (${sent.timeLabel ?? formatTime(sent.startSec!)})`;
                  playSentBtn.appendChild(createIcon('play', 'sm'));
                  playSentBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    callbacks.onSelectSentence?.(seg.id, sent.id, sent.startSec);
                  });
                  sentActions.appendChild(playSentBtn);
                }
                if (canLoopSent) {
                  const loopSentBtn = el(
                    'button',
                    isSentLooping
                      ? 'ciyu-sent-loop-btn ciyu-sent-loop-btn--active'
                      : 'ciyu-sent-loop-btn'
                  );
                  loopSentBtn.type = 'button';
                  loopSentBtn.setAttribute('aria-pressed', String(isSentLooping));
                  loopSentBtn.title = isSentLooping ? '取消单句循环复读' : '单句循环复读本句';
                  loopSentBtn.appendChild(createIcon('repeat', 'sm'));
                  loopSentBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    callbacks.onToggleLoopSentence?.(seg.id, sent.id, sent.startSec!, sent.endSec!);
                  });
                  sentActions.appendChild(loopSentBtn);
                }
                pair.appendChild(sentActions);
              }
              sentWrap.appendChild(pair);
            }
            item.appendChild(sentWrap);
          } else {
            const fallbackEn = el('p', 'ciyu-segment-en ciyu-selectable-prose');
            if (typeof seg.startSec === 'number' && typeof seg.endSec === 'number' && seg.endSec > seg.startSec) {
              fallbackEn.dataset.ciyuPaperId = props.paperId;
              fallbackEn.dataset.ciyuPaperTitle = props.paperTitle;
              fallbackEn.dataset.startSec = String(seg.startSec);
              fallbackEn.dataset.endSec = String(seg.endSec);
              fallbackEn.dataset.sentenceEn = seg.textEn;
            }
            appendDecoratedEnglishText(
              fallbackEn,
              seg.textEn,
              vocabSet,
              optionKwSet,
              keywordHighlightOn,
              contentClozeOn,
              revealedClozeKeys,
              seg.id,
              onToggleClozeWord
            );
            item.appendChild(fallbackEn);
            if (effectiveMode === 'bilingual') {
              if (seg.translationZh) {
                item.appendChild(el('p', 'ciyu-segment-zh', seg.translationZh));
              } else {
                item.appendChild(
                  el('p', 'ciyu-segment-zh ciyu-segment-zh--missing', '（来源缺少本段中文译文，已保留完整英文）')
                );
              }
            }
          }

          segList.appendChild(item);
        }

        const spokenQs = Array.isArray(activeGroup.spokenQuestions) ? activeGroup.spokenQuestions : [];
        const hasQuestionsAudio =
          typeof activeGroup.questionsAudioStartSec === 'number' &&
          typeof activeGroup.startSec === 'number' &&
          activeGroup.questionsAudioStartSec > activeGroup.startSec;

        if (spokenQs.length > 0 || hasQuestionsAudio) {
          const spokenSegId = `${activeGroup.id}-spoken-questions`;
          const qAudioItem = el('li', 'ciyu-segment-item ciyu-spoken-q-card');
          qAudioItem.dataset.role = 'narrator';
          qAudioItem.dataset.segmentId = spokenSegId;
          qAudioItem.dataset.active = String(props.activeSegmentId === spokenSegId);

          const qTop = el('div', 'ciyu-segment-top');
          const qBadge = el('span', 'ciyu-speaker-badge', `原声读题 · ${activeGroup.questionRange || activeGroup.title}`);
          qBadge.dataset.role = 'narrator';
          const qRight = el('div', 'ciyu-paper-actions');
          if (hasQuestionsAudio) {
            const qRelSec = Math.max(0, activeGroup.questionsAudioStartSec! - activeGroup.startSec!);
            const qTimeBtn = el('button', 'ciyu-time-jump-btn', `~${formatTime(qRelSec)}`);
            qTimeBtn.type = 'button';
            qTimeBtn.title = '跳转到本题组原声提问起点（保持当前播放/暂停状态）';
            qTimeBtn.addEventListener('click', () => callbacks.onSeek?.(activeGroup.questionsAudioStartSec!));
            const qJumpBtn = el('button', 'ciyu-mini-btn', '跳到提问音频');
            qJumpBtn.type = 'button';
            qJumpBtn.addEventListener('click', () => callbacks.onSeek?.(activeGroup.questionsAudioStartSec!));
            qRight.append(qTimeBtn, qJumpBtn);
          }
          qTop.append(qBadge, qRight);
          qAudioItem.appendChild(qTop);

          if (spokenQs.length > 0) {
            qAudioItem.dataset.hasSentences = 'true';
            const qStack = el('div', 'ciyu-sentence-stack ciyu-spoken-q-stack');
            for (const sq of spokenQs) {
              const isQActive = props.activeSentenceId === sq.id;
              const isQLooping = props.loopSentenceId === sq.id;
              const pair = el('div', 'ciyu-sentence-pair ciyu-spoken-q-pair');
              pair.dataset.active = String(isQActive);
              pair.dataset.looping = String(isQLooping);
              pair.dataset.sentenceId = sq.id;

              const pairBody = el('div', 'ciyu-sentence-pair-body');
              const enLineWrap = el('div', 'ciyu-spoken-q-line');
              enLineWrap.append(
                el('span', 'ciyu-spoken-q-num', `Q${sq.number}`),
                el('p', 'ciyu-segment-en ciyu-selectable-prose', sq.en)
              );
              pairBody.appendChild(enLineWrap);

              if (effectiveMode === 'bilingual' && sq.zh) {
                const zhLine = el('p', 'ciyu-segment-zh ciyu-spoken-q-zh', sq.zh);
                if (typeof sq.startSec === 'number') {
                  zhLine.classList.add('ciyu-sentence-clickable');
                  zhLine.title = `点击中文译文重听第 ${sq.number} 题提问`;
                  zhLine.addEventListener('click', () => {
                    const sel = root.ownerDocument.getSelection();
                    if (sel && !sel.isCollapsed) return;
                    if (root.ownerDocument.body.classList.contains('ciyu-reading-lock')) return;
                    callbacks.onSelectSentence?.(spokenSegId, sq.id, sq.startSec);
                  });
                }
                pairBody.appendChild(zhLine);
              }

              pair.appendChild(pairBody);

              const canJumpQ = typeof sq.startSec === 'number';
              const canLoopQ = Boolean(
                callbacks.onToggleLoopSentence &&
                canJumpQ &&
                typeof sq.endSec === 'number' &&
                sq.endSec > sq.startSec!
              );
              if (canJumpQ || canLoopQ) {
                const sentActions = el('div', 'ciyu-sent-actions');
                if (canJumpQ) {
                  const playQBtn = el(
                    'button',
                    isQActive
                      ? 'ciyu-sent-play-btn ciyu-sent-play-btn--active'
                      : 'ciyu-sent-play-btn'
                  );
                  playQBtn.type = 'button';
                  playQBtn.setAttribute('aria-pressed', String(isQActive));
                  playQBtn.title = `从第 ${sq.number} 题提问开始播放${sq.timeLabel ? ` (${sq.timeLabel})` : ''}`;
                  playQBtn.appendChild(createIcon('play', 'sm'));
                  playQBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    callbacks.onSelectSentence?.(spokenSegId, sq.id, sq.startSec);
                  });
                  sentActions.appendChild(playQBtn);
                }
                if (canLoopQ) {
                  const loopQBtn = el(
                    'button',
                    isQLooping
                      ? 'ciyu-sent-loop-btn ciyu-sent-loop-btn--active'
                      : 'ciyu-sent-loop-btn'
                  );
                  loopQBtn.type = 'button';
                  loopQBtn.setAttribute('aria-pressed', String(isQLooping));
                  loopQBtn.title = isQLooping ? '取消单题循环复读' : `单题循环复读第 ${sq.number} 题`;
                  loopQBtn.appendChild(createIcon('repeat', 'sm'));
                  loopQBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    callbacks.onToggleLoopSentence?.(spokenSegId, sq.id, sq.startSec!, sq.endSec!);
                  });
                  sentActions.appendChild(loopQBtn);
                }
                pair.appendChild(sentActions);
              }
              qStack.appendChild(pair);
            }
            qAudioItem.appendChild(qStack);
          } else {
            qAudioItem.appendChild(
              el('p', 'ciyu-toggle-desc', `本题组切片已完整包含 ${activeGroup.questionRange || activeGroup.title} 的原声提问与作答停顿，点击可直接定位到提问处。`)
            );
          }
          segList.appendChild(qAudioItem);
        }

        transcriptCol.appendChild(segList);
      }

      return transcriptCol;
    };

    // 双屏协作·右侧边栏专属模式：整屏专注显示当前题组的英文原文与中英对照翻译，与左侧宽屏实时联动
    if (companionRole === 'transcript-only') {
      trackStickyAudioBarHeight(null);
      scrollCompactCleanup?.();
      scrollCompactCleanup = null;
      const activeGroup = resolveActiveGroup(props);
      const compBar = el('header', 'ciyu-surface ciyu-companion-bar');
      const compMeta = el('div', 'ciyu-companion-meta');
      compMeta.appendChild(el('span', 'ciyu-badge ciyu-badge--accent', '双屏原文'));
      compMeta.appendChild(
        el(
          'span',
          'ciyu-companion-title',
          activeGroup ? `Section ${activeGroup.section} · ${activeGroup.title}` : props.paperTitle
        )
      );
      if (activeGroup?.questionRange) {
        compMeta.appendChild(el('span', 'ciyu-badge ciyu-badge--neutral', activeGroup.questionRange));
      }

      const compActions = el('div', 'ciyu-toolbar-actions');
      if (props.transcriptSavedPath) {
        const openNoteBtn = el('button', 'ciyu-mini-btn');
        openNoteBtn.type = 'button';
        openNoteBtn.title = '在 Obsidian 中打开完整听力原文 Markdown';
        openNoteBtn.append(createIcon('file-text', 'sm'), el('span', undefined, '全文'));
        openNoteBtn.addEventListener('click', () =>
          callbacks.onOpenSavedTranscriptNote?.(props.transcriptSavedPath!)
        );
        compActions.appendChild(openNoteBtn);
      }
      if (callbacks.onOpenInWideWorkspace) {
        const closeWideBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm ciyu-wide-toggle-btn');
        closeWideBtn.type = 'button';
        closeWideBtn.title = '关闭左侧宽屏并恢复侧栏完整听力视图';
        closeWideBtn.setAttribute('aria-pressed', 'true');
        closeWideBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, '收起宽屏'));
        closeWideBtn.addEventListener('click', () =>
          callbacks.onOpenInWideWorkspace?.(props.paperId)
        );
        compActions.appendChild(closeWideBtn);
      }
      compBar.append(compMeta, compActions);
      root.appendChild(compBar);

      if (props.loadingPaper) {
        const loadingCard = el('div', 'ciyu-surface ciyu-state-card');
        loadingCard.append(
          el('h4', 'ciyu-state-title', '正在同步听力原文…'),
          el('p', 'ciyu-state-desc', '左侧加载完成后将自动显示本组英文原文与中文译文。')
        );
        root.appendChild(loadingCard);
        return;
      }
      if (props.loadError) {
        const errCard = el('div', 'ciyu-surface ciyu-state-card');
        errCard.append(
          el('h4', 'ciyu-state-title', '听力原文暂未载入'),
          el('p', 'ciyu-state-desc', props.loadError)
        );
        root.appendChild(errCard);
        return;
      }
      if (!activeGroup) return;

      if (props.fullExamMode && !props.selfCheck?.fullSubmitted) {
        const allQs = props.groups.flatMap((g) => g.questions);
        const answeredCnt = allQs.filter((q) => Boolean(q.selectedKey)).length;
        const guardCard = el('div', 'ciyu-surface ciyu-state-card ciyu-full-exam-guard');
        const guardBtns = el('div', 'ciyu-toolbar-actions');
        if (callbacks.onSubmitFullSelfCheck) {
          const submitNow = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', `交卷判分 (${answeredCnt}/${allQs.length})`);
          submitNow.type = 'button';
          submitNow.addEventListener('click', () => callbacks.onSubmitFullSelfCheck?.());
          guardBtns.appendChild(submitNow);
        }
        if (callbacks.onExitFullListeningExam) {
          const exitNow = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '退出模考回精听');
          exitNow.type = 'button';
          exitNow.addEventListener('click', () => callbacks.onExitFullListeningExam?.());
          guardBtns.appendChild(exitNow);
        }
        guardCard.append(
          el('h4', 'ciyu-state-title', '完整听一遍模考进行中'),
          el(
            'p',
            'ciyu-state-desc',
            `听力原文与译文已自动遮蔽防剧透。当前已作答 ${answeredCnt} / ${allQs.length} 题，交卷判分后将立即解锁完整中英对照复盘。`
          ),
          guardBtns
        );
        root.appendChild(guardCard);
        return;
      }

      const clip = computeClipWindow(props, activeGroup);
      currentClipStart = clip.startSec;
      currentClipDuration = clip.duration;
      const tsLevel = activeGroup.timestampLevel ?? (activeGroup.hasTimestamps ? 'paragraph' : 'none');
      root.appendChild(buildTranscriptColumn(activeGroup, clip, tsLevel));

      if (savedScrollTop >= 0 && scrollHost) {
        scrollHost.scrollTop = savedScrollTop;
        restoreVisibleSegmentAnchor(scrollHost, savedAnchor);
      }
      return;
    }

    // 1. 苹果原生单行卷首栏：无框大字切卷选择器 + 四/六级轻胶囊 + 右侧仅「宽屏」与「•••」UIMenu
    if (!reuseShell) {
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
      const parsePaperMeta = (p: { id: string; title: string }) => {
        const isCet4Paper = p.id.startsWith('cet4-') || props.examLevel === 'cet4';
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
        el('span', 'ciyu-apple-menu-picker-label', parsePaperMeta(activePaper).shortLabel),
        createIcon('chevron-down', 'sm')
      );
      pickerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menuItems: AppleMenuItem[] = [];
        let lastSession = '';
        for (const p of props.availablePapers ?? []) {
          const meta = parsePaperMeta(p);
          if (meta.sessionHeader !== lastSession) {
            if (menuItems.length > 0) menuItems.push({ type: 'separator' });
            menuItems.push({ type: 'header', label: meta.sessionHeader });
            lastSession = meta.sessionHeader;
          }
          menuItems.push({
            label: meta.itemLabel,
            checked: p.id === props.paperId,
            onSelect: () => {
              if (p.id !== props.paperId) callbacks.onSelectPaper?.(p.id);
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
        callbacks.onSwitchExamLevel?.(currentLevel === 'cet4' ? 'cet6' : 'cet4');
      });
      leftNav.appendChild(levelBtn);
    }

    const rightTools = el('div', 'ciyu-toolbar-actions ciyu-listening-top-actions');

    const openRingsDirect = () => {
      // 若尚未在纸质算分器中手动标错，则顺手预同步当前卷面已判错的线上题号
      if (scoreCalcWrongs.size === 0) {
        for (const g of props.groups) {
          for (const q of g.questions) {
            if (q.selectedKey && q.answerKey && q.selectedKey !== q.answerKey) {
              scoreCalcWrongs.add(q.number);
            }
          }
        }
      }
      ringsModalCleanup?.();
      ringsModalCleanup = openListeningRingsModal({
        paperTitle: props.paperTitle,
        initialLevel: props.examLevel,
        wrongSet: scoreCalcWrongs,
        onChange: () => {
          if (scoreCalcOpen) render();
        },
        onClose: () => {
          ringsModalCleanup = null;
        },
      });
    };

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
        if (inFullExam) {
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
        callbacks.onOpenInWideWorkspace?.(props.paperId)
      );
      rightTools.appendChild(wideBtn);
    }

    // 全部次要工具优雅收纳进 iOS 原生 UIMenu，每项带清晰中文注释
    const moreBtn = el(
      'button',
      scoreCalcOpen
        ? 'ciyu-apple-circle-btn ciyu-apple-circle-btn--active'
        : 'ciyu-apple-circle-btn'
    );
    moreBtn.type = 'button';
    moreBtn.title = '全文笔记 · 离线音频 · 算分器 · 整卷';
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.appendChild(createIcon('more-horizontal', 'sm'));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const savedBaseName = props.transcriptSavedPath
        ? props.transcriptSavedPath.split('/').pop()?.replace(/\.md$/i, '') || '听力原文'
        : '';
      const audioSaved = props.audioDownloadStatus === 'saved';
      const audioDownloading = props.audioDownloadStatus === 'downloading';
      const menuItems: AppleMenuItem[] = [
        {
          label:
            props.transcriptDownloadStatus === 'saving'
              ? '正在保存全文…'
              : props.transcriptDownloadStatus === 'saved'
              ? '打开已存听力全文'
              : '保存听力全文到笔记',
          subtitle:
            props.transcriptDownloadStatus === 'saved' && savedBaseName
              ? savedBaseName
              : '导出完整题组与中英对照原文 Markdown',
          icon: props.transcriptDownloadStatus === 'saved' ? 'file-text' : 'download',
          checked: props.transcriptDownloadStatus === 'saved',
          disabled: Boolean(props.loadingPaper) || props.transcriptDownloadStatus === 'saving',
          onSelect: () => {
            if (props.transcriptDownloadStatus === 'saved' && props.transcriptSavedPath) {
              callbacks.onOpenSavedTranscriptNote?.(props.transcriptSavedPath);
            } else {
              callbacks.onDownloadTranscriptMarkdown?.(props.paperId);
            }
          },
        },
      ];

      if (callbacks.onToggleAutoWideExam) {
        const autoWideOn = Boolean(props.autoWideExam);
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

      if (props.sharedTranscriptInfo) {
        menuItems.push({
          label: '打开共用听力原文',
          subtitle: `与「${props.sharedTranscriptInfo.sourcePaperTitle}」共用同一套音频`,
          icon: 'link',
          onSelect: () =>
            callbacks.onOpenSavedTranscriptNote?.(props.sharedTranscriptInfo!.notePath),
        });
      }

      menuItems.push({
        label: audioDownloading
          ? `正在下载音频 (${props.audioDownloadPercent ?? 45}%)`
          : audioSaved
          ? '音频已离线缓存'
          : '下载离线音频',
        subtitle: audioSaved
          ? `已存于 词屿/${props.examLevel === 'cet4' ? '四级' : '六级'}题库/听力音频/`
          : '离线流畅播放，断网可用',
        icon: 'download',
        checked: audioSaved,
        disabled: Boolean(props.loadingPaper) || audioDownloading,
        onSelect: () => callbacks.onDownloadAudioOffline?.(props.paperId),
      });

      if (audioSaved && callbacks.onRemoveAudioOffline) {
        menuItems.push({
          label: '卸载本套离线音频',
          subtitle: '释放存储空间，自动切回在线播放',
          icon: 'trash-2',
          destructive: true,
          onSelect: () => callbacks.onRemoveAudioOffline?.(props.paperId),
        });
      }

      menuItems.push({ type: 'separator' });

      menuItems.push({
        label: scoreCalcWrongs.size > 0 ? `听力算分器（${scoreCalcWrongs.size} 错）` : '听力算分器',
        subtitle: '按四六级官方权重精确换算听力分值',
        icon: 'sliders',
        checked: scoreCalcOpen,
        onSelect: () => {
          scoreCalcOpen = !scoreCalcOpen;
          render();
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
          onSelect: () => callbacks.onOpenReader?.(props.paperId),
        });
      }

      if (callbacks.onBackToBank && props.isWideOpen) {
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
    root.appendChild(topbar);

    if (scoreCalcOpen) {
      root.appendChild(
        createListeningScoreCalculator({
          paperTitle: props.paperTitle,
          initialLevel: props.examLevel,
          wrongSet: scoreCalcWrongs,
          registerCleanup: (fn) => {
            scoreCalcCleanup?.();
            scoreCalcCleanup = fn;
          },
          getOnlineWrongNumbers: () => {
            const wrongs: number[] = [];
            for (const g of props.groups) {
              for (const q of g.questions) {
                if (q.selectedKey && q.answerKey && q.selectedKey !== q.answerKey) {
                  wrongs.push(q.number);
                }
              }
            }
            return wrongs;
          },
          onClose: () => {
            scoreCalcCleanup?.();
            scoreCalcCleanup = null;
            scoreCalcOpen = false;
            render();
          },
        })
      );
    }

    if (props.loadingPaper) {
      const loadingCard = el('div', 'ciyu-surface ciyu-state-card');
      loadingCard.setAttribute('aria-live', 'polite');
      loadingCard.append(
        el('span', 'ciyu-spinner'),
        el('h4', 'ciyu-state-title', `正在载入「${props.paperTitle}」听力自查题组…`),
        el('p', 'ciyu-state-desc', '正在准备 Section A / B / C 听力题目、分段音频时间戳与解析。')
      );
      root.appendChild(loadingCard);
      return;
    }

    if (props.loadError) {
      const errCard = el('div', 'ciyu-surface ciyu-state-card');
      errCard.setAttribute('role', 'alert');
      const retryBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      retryBtn.type = 'button';
      retryBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重新加载本套听力'));
      retryBtn.addEventListener('click', () =>
        callbacks.onRetryLoadPaper
          ? callbacks.onRetryLoadPaper(props.paperId)
          : callbacks.onSelectPaper?.(props.paperId)
      );
      errCard.append(
        el('h4', 'ciyu-state-title', '听力题组暂未载入'),
        el('p', 'ciyu-state-desc', props.loadError),
        retryBtn
      );
      root.appendChild(errCard);
      return;
    }

    // 1.5 完整听一遍（考场模考）专属工作台：00:00 整轨连播 + 全部 25 题顺序作答 + 实时题组追踪 + 播完交卷算分
    if (props.fullExamMode) {
      root.dataset.fullExam = 'true';
      const allExamQuestions = props.groups.flatMap((g) => g.questions);
      const answeredCount = allExamQuestions.filter((q) => Boolean(q.selectedKey)).length;
      const fullGraded = Boolean(props.selfCheck?.fullSubmitted);
      const weighted = computeListeningWeightedScore(props.groups);
      const examFinished = Boolean(props.fullExamFinished);
      const clip = computeClipWindow(props);
      currentClipStart = 0;
      currentClipDuration = clip.duration;
      const phase = resolveFullExamPhaseText(props);

      // 顶部吸顶考场 HUD（状态 + 整轨可拖进度条 + 1-25 题卡速览）
      const hud = el('div', 'ciyu-glass ciyu-audio-bar ciyu-full-exam-hud');
      hud.setAttribute('role', 'region');
      hud.setAttribute('aria-label', '完整听一遍考场控制台');
      hud.dataset.playing = String(Boolean(props.playing));
      hud.dataset.sheetExpanded = String(narrowSheetExpanded);

      const hudTop = el('div', 'ciyu-full-exam-hud-top');
      const hudStatusWrap = el('div', 'ciyu-full-exam-status');
      const liveBadge = el(
        'span',
        fullGraded
          ? 'ciyu-full-exam-badge ciyu-full-exam-badge--graded'
          : examFinished
            ? 'ciyu-full-exam-badge ciyu-full-exam-badge--done'
            : 'ciyu-full-exam-badge'
      );
      const dot = el('i', 'ciyu-full-exam-dot');
      dot.setAttribute('aria-hidden', 'true');
      liveBadge.append(
        dot,
        el(
          'span',
          undefined,
          fullGraded
            ? `已判分 · 约 ${weighted.score} / ${weighted.maxScore} 分`
            : examFinished
              ? '播放完毕 · 请交卷'
              : '完整模考 · 连播一遍'
        )
      );
      const phaseSpan = el('span', 'ciyu-full-exam-phase', phase.label);
      fullExamPhaseEl = phaseSpan;
      hudStatusWrap.append(liveBadge, phaseSpan);

      const hudActions = el('div', 'ciyu-toolbar-actions ciyu-full-exam-actions');
      if (callbacks.onExitFullListeningExam) {
        const hudExitBtn = el('button', 'ciyu-apple-audio-pill ciyu-full-exam-hud-exit', '退出模考');
        hudExitBtn.type = 'button';
        hudExitBtn.title = '退出完整模考，恢复逐段精听与中英原文对照';
        hudExitBtn.addEventListener('click', () => callbacks.onExitFullListeningExam?.());
        hudActions.appendChild(hudExitBtn);
      }
      if (allExamQuestions.length > 0) {
        const sheetToggleBtn = el(
          'button',
          'ciyu-apple-audio-pill ciyu-exam-sheet-toggle',
          `答题卡 ${answeredCount}/${allExamQuestions.length} ${narrowSheetExpanded ? '▴' : '▾'}`
        );
        sheetToggleBtn.type = 'button';
        sheetToggleBtn.setAttribute('aria-expanded', String(narrowSheetExpanded));
        sheetToggleBtn.addEventListener('click', () => {
          narrowSheetExpanded = !narrowSheetExpanded;
          hud.dataset.sheetExpanded = String(narrowSheetExpanded);
          sheetToggleBtn.setAttribute('aria-expanded', String(narrowSheetExpanded));
          sheetToggleBtn.textContent = `答题卡 ${answeredCount}/${allExamQuestions.length} ${narrowSheetExpanded ? '▴' : '▾'}`;
        });
        hudActions.appendChild(sheetToggleBtn);
      }
      if (phase.firstStartSec !== null) {
        const skipIntroBtn = el('button', 'ciyu-apple-audio-pill', '跳过试音');
        skipIntroBtn.type = 'button';
        skipIntroBtn.title = `直接跳转到第 1 题开始处（${formatTime(phase.firstStartSec)}）`;
        skipIntroBtn.hidden = fullGraded || props.currentTimeSec >= phase.firstStartSec - 2;
        skipIntroBtn.addEventListener('click', () => {
          if (phase.firstStartSec !== null) callbacks.onSeek?.(phase.firstStartSec);
        });
        fullExamSkipIntroBtnEl = skipIntroBtn;
        hudActions.appendChild(skipIntroBtn);
      }

      const locateBtn = el('button', 'ciyu-apple-audio-pill', '定位当前题组');
      locateBtn.type = 'button';
      locateBtn.title = '平滑滚动到音频正在播放的题组';
      locateBtn.hidden = !phase.group;
      if (phase.group) locateBtn.dataset.targetGroupId = phase.group.id;
      locateBtn.addEventListener('click', () => {
        const targetId = locateBtn.dataset.targetGroupId || props.fullExamActiveGroupId;
        if (!targetId) return;
        const targetEl = root.querySelector<HTMLElement>(`[data-full-exam-group="${targetId}"]`);
        targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      fullExamLocateBtnEl = locateBtn;
      hudActions.appendChild(locateBtn);

      if (!fullGraded && callbacks.onSubmitFullSelfCheck) {
        const submitBtn = el(
          'button',
          'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
          `交卷判分 (${answeredCount}/${allExamQuestions.length})`
        );
        submitBtn.type = 'button';
        submitBtn.addEventListener('click', () => callbacks.onSubmitFullSelfCheck?.());
        hudActions.appendChild(submitBtn);
      } else if (fullGraded) {
        const ringsCta = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '三环算分仪');
        ringsCta.type = 'button';
        ringsCta.addEventListener('click', () => {
          scoreCalcWrongs.clear();
          for (const q of allExamQuestions) {
            if (!q.selectedKey || q.selectedKey !== q.answerKey) scoreCalcWrongs.add(q.number);
          }
          openRingsDirect();
        });
        hudActions.appendChild(ringsCta);

        if (callbacks.onStartFullListeningExam) {
          const againBtn = el('button', 'ciyu-apple-audio-pill', '再来一遍');
          againBtn.type = 'button';
          againBtn.addEventListener('click', () =>
            callbacks.onStartFullListeningExam?.({ resetAnswers: true })
          );
          hudActions.appendChild(againBtn);
        }
      }

      hudTop.append(hudStatusWrap, hudActions);
      hud.appendChild(hudTop);

      // 音频控制条（整轨可拖进度条 + 暂停/继续 + ±5s + 倍速）
      if (props.audioState === 'ready') {
        const mainRow = el('div', 'ciyu-audio-main');
        const transport = el('div', 'ciyu-audio-transport');

        const back5 = el('button', 'ciyu-transport-step-btn');
        back5.type = 'button';
        back5.title = '后退 5 秒（快捷键 ←）';
        back5.appendChild(createIcon('rewind-solid', 'md'));
        back5.addEventListener('click', () => callbacks.onStepSkip?.(-5));

        const playBtn = el('button', 'ciyu-play-btn');
        playBtn.type = 'button';
        playBtn.title = props.playing ? '暂停（快捷键 Space）' : '播放（快捷键 Space）';
        playBtn.setAttribute('aria-pressed', String(props.playing));
        playBtn.appendChild(createIcon(props.playing ? 'pause-solid' : 'play-solid', 'md'));
        playBtn.addEventListener('click', () => callbacks.onTogglePlay?.());
        playerPlayBtnEl = playBtn;

        const fwd5 = el('button', 'ciyu-transport-step-btn');
        fwd5.type = 'button';
        fwd5.title = '前进 5 秒（快捷键 →）';
        fwd5.appendChild(createIcon('fast-forward-solid', 'md'));
        fwd5.addEventListener('click', () => callbacks.onStepSkip?.(5));
        transport.append(back5, playBtn, fwd5);

        const scrubWrap = el('div', 'ciyu-scrubber-wrap');
        const curSec = Math.max(0, Math.min(clip.duration, props.currentTimeSec || 0));
        const bar = el('div', 'ciyu-scrubber-bar');
        bar.setAttribute('role', 'slider');
        bar.setAttribute('aria-label', '整套听力进度条');
        bar.tabIndex = 0;
        bar.setAttribute('aria-valuemin', '0');

        const track = el('div', 'ciyu-scrubber-track');
        const fill = el('div', 'ciyu-scrubber-fill');
        const thumb = el('div', 'ciyu-scrubber-thumb');
        track.appendChild(fill);
        bar.append(track, thumb);

        const curTimeSpan = el('span', undefined, formatTime(curSec));
        const durTimeSpan = el('span', undefined, formatTime(clip.duration));
        playerBarEl = bar;
        playerFillEl = fill;
        playerThumbEl = thumb;
        playerCurTimeEl = curTimeSpan;
        playerDurTimeEl = durTimeSpan;
        applyScrubVisual(curSec, clip.duration);
        attachInteractiveScrubber(bar);

        const timeRow = el('div', 'ciyu-time-row');
        const hintWrap = el('span', 'ciyu-audio-status-hint');
        const eqBars = el('span', 'ciyu-eq-bars');
        eqBars.setAttribute('aria-hidden', 'true');
        eqBars.append(el('i'), el('i'), el('i'));
        hintWrap.append(
          eqBars,
          el(
            'span',
            undefined,
            `${props.playbackRate}× 考场原速 · ${props.audioDownloadStatus === 'saved' ? '离线音频' : '在线音频流'} · 可随时拖动进度条`
          )
        );
        timeRow.append(curTimeSpan, hintWrap, durTimeSpan);
        scrubWrap.append(bar, timeRow);
        mainRow.append(transport, scrubWrap);
        hud.appendChild(mainRow);
      } else if (props.audioState === 'audio_error') {
        const errTip = el('div', 'ciyu-banner ciyu-banner--error');
        errTip.appendChild(
          el('span', undefined, props.audioErrorDetail || '在线听力音频加载失败，请关闭代理/设为直连或下载离线音频后重试。')
        );
        if (callbacks.onRetryLoadAudio) {
          const rBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '重试加载音频');
          rBtn.type = 'button';
          rBtn.addEventListener('click', () => callbacks.onRetryLoadAudio?.());
          errTip.appendChild(rBtn);
        }
        hud.appendChild(errTip);
      }

      // 1-25 题号微型答题卡导航条
      if (allExamQuestions.length > 0) {
        const strip = el('div', 'ciyu-exam-sheet-strip');
        strip.setAttribute('role', 'navigation');
        strip.setAttribute('aria-label', `听力 1–${allExamQuestions.length} 题答题进度卡`);
        for (const grp of props.groups) {
          const isLiveGrp = Boolean(
            props.fullExamActiveGroupId && grp.id === props.fullExamActiveGroupId && !examFinished
          );
          for (const q of grp.questions) {
            const isAns = Boolean(q.selectedKey);
            let cls = 'ciyu-exam-sheet-dot';
            if (fullGraded) {
              cls += q.selectedKey === q.answerKey
                ? ' ciyu-exam-sheet-dot--right'
                : ' ciyu-exam-sheet-dot--wrong';
            } else if (isAns) {
              cls += ' ciyu-exam-sheet-dot--answered';
            }
            const dotBtn = el('button', cls, String(q.number));
            dotBtn.type = 'button';
            dotBtn.dataset.examDotGroup = grp.id;
            dotBtn.dataset.live = String(isLiveGrp);
            dotBtn.title = isAns
              ? `第 ${q.number} 题（已选 ${q.selectedKey}）`
              : `第 ${q.number} 题（未作答）`;
            dotBtn.addEventListener('click', () => {
              const target = root.querySelector<HTMLElement>(`[data-exam-qno="${q.number}"]`);
              target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
            strip.appendChild(dotBtn);
          }
        }
        hud.appendChild(strip);
      }

      root.appendChild(hud);
      trackStickyAudioBarHeight(hud);
      attachCompactOnScroll(hud);

      // 播完提醒 / 判分成绩单横幅
      if (examFinished && !fullGraded) {
        const doneBar = el('div', 'ciyu-selfcheck-bar ciyu-full-exam-done-bar');
        const lead = el('div', 'ciyu-banner-main');
        lead.append(
          createIcon('check-circle-2', 'sm'),
          el(
            'strong',
            undefined,
            `整套听力已播完！当前已作答 ${answeredCount} / ${allExamQuestions.length} 题，准备好即可交卷判分。`
          )
        );
        const acts = el('div', 'ciyu-toolbar-actions');
        if (callbacks.onSubmitFullSelfCheck) {
          const gradeNow = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '立即交卷判分');
          gradeNow.type = 'button';
          gradeNow.addEventListener('click', () => callbacks.onSubmitFullSelfCheck?.());
          acts.appendChild(gradeNow);
        }
        doneBar.append(lead, acts);
        root.appendChild(doneBar);
      } else if (fullGraded) {
        const wrongQs = allExamQuestions.filter((q) => !q.selectedKey || q.selectedKey !== q.answerKey);
        const unaddedWrongs = wrongQs.filter((q) => !props.mistakeByQuestion[q.number]);
        const acc = weighted.total > 0 ? Math.round((weighted.correct * 100) / weighted.total) : 0;
        const scoreBar = el('div', 'ciyu-selfcheck-bar ciyu-selfcheck-bar--graded');
        const lead = el('div', 'ciyu-banner-main');
        lead.append(
          createIcon('check-circle-2', 'sm'),
          el(
            'strong',
            undefined,
            `整套听力答对 ${weighted.correct}/${weighted.total}（${acc}%）· 折合听力约 ${weighted.score} / ${weighted.maxScore} 分`
          )
        );
        const acts = el('div', 'ciyu-toolbar-actions');
        if (unaddedWrongs.length > 0 && callbacks.onAddWrongListeningToMistakes) {
          const addBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
          addBtn.type = 'button';
          addBtn.append(createIcon('flag', 'sm'), el('span', undefined, `将 ${unaddedWrongs.length} 道错题入错题本`));
          addBtn.addEventListener('click', () => callbacks.onAddWrongListeningToMistakes?.(unaddedWrongs));
          acts.appendChild(addBtn);
        }
        if (callbacks.onExitFullListeningExam) {
          const toIntensive = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '回到逐段精听');
          toIntensive.type = 'button';
          toIntensive.addEventListener('click', () => callbacks.onExitFullListeningExam?.());
          acts.appendChild(toIntensive);
        }
        scoreBar.append(lead, acts);
        root.appendChild(scoreBar);
      }

      // 顺序呈现全部 Section A / B / C 共 25 题（无剧透纯净考卷）
      const sheet = el('div', 'ciyu-full-exam-sheet');
      const secMeta = getSectionMeta(props.examLevel);
      for (const sec of secMeta) {
        const secGroups = props.groups.filter((g) => g.section === sec.id);
        if (secGroups.length === 0) continue;
        const secWrap = el('section', 'ciyu-full-exam-section');
        const secTitle = el('div', 'ciyu-full-exam-sec-head');
        const firstNo = secGroups[0]?.questions[0]?.number;
        const lastGrp = secGroups[secGroups.length - 1];
        const lastNo = lastGrp?.questions[lastGrp.questions.length - 1]?.number;
        secTitle.append(
          el('h3', 'ciyu-full-exam-sec-title', `${sec.title} · ${sec.subtitle}`),
          el(
            'span',
            'ciyu-apple-subbar-meta',
            firstNo && lastNo ? `第 ${firstNo}–${lastNo} 题 · 每题 ${sec.id === 'C' ? '14.2' : '7.1'} 分` : ''
          )
        );
        secWrap.appendChild(secTitle);

        for (const grp of secGroups) {
          const isLive = Boolean(
            props.fullExamActiveGroupId && grp.id === props.fullExamActiveGroupId && !examFinished
          );
          const grpCard = el('article', 'ciyu-surface ciyu-full-exam-group');
          grpCard.dataset.fullExamGroup = grp.id;
          grpCard.dataset.liveGroup = String(isLive);

          const grpHead = el('div', 'ciyu-session-head');
          const grpLeft = el('div', 'ciyu-apple-qhead-left');
          const grpAnswered = grp.questions.filter((q) => Boolean(q.selectedKey)).length;
          const timeTag =
            typeof grp.startSec === 'number' && typeof grp.endSec === 'number'
              ? `${formatTime(grp.startSec)}–${formatTime(grp.endSec)}`
              : '';
          grpLeft.append(
            el('h4', 'ciyu-session-title', `${grp.title} · ${grp.questionRange}`),
            el('span', 'ciyu-full-exam-live-pill', '正在播放'),
            el(
              'span',
              'ciyu-apple-subbar-meta',
              timeTag ? `${timeTag} · ${grpAnswered}/${grp.questions.length}` : `${grpAnswered}/${grp.questions.length}`
            )
          );

          const grpRight = el('div', 'ciyu-paper-actions');
          if (fullGraded && callbacks.onReviewGroupFromFullExam) {
            const revBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
            revBtn.type = 'button';
            revBtn.append(createIcon('headphones', 'sm'), el('span', undefined, '精听本段'));
            revBtn.addEventListener('click', () => callbacks.onReviewGroupFromFullExam?.(grp.id));
            grpRight.appendChild(revBtn);
          }
          grpHead.append(grpLeft, grpRight);
          grpCard.appendChild(grpHead);

          if (grp.directions) {
            grpCard.appendChild(el('p', 'ciyu-toggle-desc ciyu-selectable-prose', grp.directions));
          }

          const qList = el('ol', 'ciyu-question-list');
          for (const q of grp.questions) {
            const qItem = el('li', 'ciyu-question-item');
            qItem.dataset.examQno = String(q.number);
            qItem.dataset.blockId = q.blockId;

            const stemTop = el('div', 'ciyu-question-head-row');
            const stemLabel = q.stem ? `${q.number}. ${q.stem}` : `第 ${q.number} 题`;
            stemTop.appendChild(el('p', 'ciyu-question-stem ciyu-selectable-prose', stemLabel));

            if (fullGraded) {
              const qTools = el('div', 'ciyu-paper-actions');
              const isRight = q.selectedKey === q.answerKey;
              qTools.appendChild(
                el(
                  'span',
                  isRight ? 'ciyu-badge ciyu-badge--ok' : 'ciyu-badge ciyu-badge--error',
                  isRight
                    ? `✓ 正确 (${q.answerKey})`
                    : `✗ 选 ${q.selectedKey ?? '未答'} · 正解 ${q.answerKey}`
                )
              );
              const existingMistake = props.mistakeByQuestion[q.number];
              if (existingMistake) {
                const mBtn = el('button', 'ciyu-mistake-chip ciyu-mistake-chip--saved');
                mBtn.type = 'button';
                mBtn.append(createIcon('flag', 'sm'), el('span', undefined, '查看错题'));
                mBtn.addEventListener('click', () => callbacks.onViewMistakeRecord?.(existingMistake));
                qTools.appendChild(mBtn);
              } else if (!isRight) {
                const addMBtn = el('button', 'ciyu-mistake-chip');
                addMBtn.type = 'button';
                addMBtn.append(createIcon('plus', 'sm'), el('span', undefined, '加入错题'));
                addMBtn.addEventListener('click', () => callbacks.onAddMistake?.(q, 'listening'));
                qTools.appendChild(addMBtn);
              }
              stemTop.appendChild(qTools);
            }

            const optList = el('div', 'ciyu-option-list');
            for (const opt of q.options) {
              const chosen = q.selectedKey === opt.key;
              const elimKey = `${props.paperId}:${q.number}:${opt.key}`;
              const eliminated = eliminatedOptions.has(elimKey);
              let optCls = 'ciyu-option-btn ciyu-selectable-prose';
              if (eliminated && !chosen) optCls += ' ciyu-option-btn--eliminated';
              if (fullGraded) {
                if (opt.key === q.answerKey) optCls += ' ciyu-option-btn--correct';
                else if (chosen && opt.key !== q.answerKey) optCls += ' ciyu-option-btn--wrong';
              }
              const optBtn = el('button', optCls);
              optBtn.type = 'button';
              optBtn.title = '左键选择 · 右键划掉排除项';
              optBtn.setAttribute('aria-pressed', String(chosen));
              optBtn.append(
                el('span', 'ciyu-option-key', opt.key),
                el('span', 'ciyu-option-text', opt.text)
              );
              optBtn.addEventListener('click', () => {
                const sel = root.ownerDocument.getSelection();
                if (sel && !sel.isCollapsed) return;
                if (eliminatedOptions.has(elimKey)) eliminatedOptions.delete(elimKey);
                callbacks.onSelectOption?.(q.number, opt.key);
              });
              optBtn.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                if (eliminatedOptions.has(elimKey)) eliminatedOptions.delete(elimKey);
                else eliminatedOptions.add(elimKey);
                optBtn.classList.toggle('ciyu-option-btn--eliminated', eliminatedOptions.has(elimKey) && !chosen);
              });
              optList.appendChild(optBtn);
            }

            qItem.append(stemTop, optList);
            if (fullGraded && q.explanation) {
              qItem.appendChild(el('p', 'ciyu-toggle-desc ciyu-selectable-prose', q.explanation));
            }
            qList.appendChild(qItem);
          }

          grpCard.appendChild(qList);
          secWrap.appendChild(grpCard);
        }
        sheet.appendChild(secWrap);
      }

      root.appendChild(sheet);
      if (savedScrollTop >= 0 && scrollHost) {
        scrollHost.scrollTop = savedScrollTop;
      }
      return;
    }
    delete root.dataset.fullExam;

    // 已保存全文与共用原文入口已收纳至顶栏「•••」原生菜单，保持卷首干净零路径条干扰

    // 2. Section A / B / C 切换 + 题组片段选择（带精确起止时间戳如 00:33–02:45，统一 iOS 27 悬浮液态玻璃透镜）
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
      btn.append(
        el('span', undefined, sec.title),
        el('small', undefined, rangeStr ? `${sec.subtitle} · ${rangeStr}` : sec.subtitle)
      );
      secBtns.push(btn);
      secTabs.appendChild(btn);
    });
    secTabsLens = attachLiquidLens({
      container: secTabs,
      buttons: secBtns,
      activeIndex: activeSecIdx,
      cacheKey: 'cet6-listening-sections',
      onSelect: (idx) => {
        const picked = sectionMeta[idx];
        if (picked && picked.id !== props.activeSection) {
          callbacks.onChangeSection?.(picked.id);
        }
      },
    });
    secTabsEl = secTabs;
    root.appendChild(secTabs);
    }

    const sectionGroups = props.groups.filter((g) => g.section === props.activeSection);
    const activeGroup = resolveActiveGroup(props);

    const checkedIds = new Set(props.selfCheck?.checkedGroupIds ?? []);
    const fullSubmitted = Boolean(props.selfCheck?.fullSubmitted);

    if (sectionGroups.length > 0) {
      const groupRow = el('div', 'ciyu-group-pills');
      groupRow.setAttribute('role', 'group');
      for (const grp of sectionGroups) {
        const isCurrent = grp.id === activeGroup?.id;
        const grpChecked = fullSubmitted || checkedIds.has(grp.id);
        const pill = el('button', 'ciyu-group-pill');
        pill.type = 'button';
        pill.setAttribute('aria-pressed', String(isCurrent));
        const grpCorrect = grp.questions.filter((q) => q.selectedKey === q.answerKey).length;
        const clipTag =
          grp.timeRangeLabel ||
          (typeof grp.startSec === 'number' && typeof grp.endSec === 'number'
            ? `${formatTime(grp.startSec)}–${formatTime(grp.endSec)}`
            : grp.questionRange);
        pill.append(
          el('span', undefined, grp.title),
          el(
            'span',
            grpChecked
              ? grpCorrect === grp.questions.length
                ? 'ciyu-badge ciyu-badge--ok'
                : 'ciyu-badge ciyu-badge--warn'
              : 'ciyu-badge ciyu-badge--neutral',
            grpChecked ? `${grpCorrect}/${grp.questions.length} 正确` : clipTag
          )
        );
        pill.addEventListener('click', () => callbacks.onSelectGroup?.(grp.id));
        groupRow.appendChild(pill);
      }
      root.appendChild(groupRow);
    }

    const clip = computeClipWindow(props, activeGroup);
    currentClipStart = clip.startSec;
    currentClipDuration = clip.duration;
    const tsLevel = activeGroup?.timestampLevel ?? (activeGroup?.hasTimestamps ? 'paragraph' : 'none');
    const hasAnyTimestamp = tsLevel !== 'none' || clip.hasGroupClip;

    const renderAudioHelpCard = (dismissible = true): HTMLElement => {
      const card = el('div', 'ciyu-audio-help-card');
      card.setAttribute('role', dismissible ? 'note' : 'alert');
      const head = el('div', 'ciyu-audio-help-head');
      head.appendChild(
        el('strong', undefined, dismissible ? '音频加载不出？常见原因与解决' : '在线听力音频暂未加载 · 常见原因与解决')
      );
      if (dismissible) {
        const closeBtn = el('button', 'ciyu-mini-btn', '收起');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', () => {
          showAudioHelp = false;
          render();
        });
        head.appendChild(closeBtn);
      }
      const list = el('ul', 'ciyu-audio-help-list');
      list.append(
        el('li', undefined, '请先关闭代理 / VPN，或将 eol.nju.edu.cn 设为「直连（DIRECT）」：南京大学校园网会拦截走海外节点的连接，开着全局代理时在线播放与离线下载都会失败。'),
        el('li', undefined, '直连下点一次「下载离线音频」保存到本地库后，以后再开代理或断网均可永久离线秒播。')
      );
      const bar = el('div', 'ciyu-toolbar-actions');
      if (callbacks.onRetryLoadAudio) {
        const retryNow = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '重试加载音频');
        retryNow.type = 'button';
        retryNow.addEventListener('click', () => callbacks.onRetryLoadAudio?.());
        bar.appendChild(retryNow);
      }
      if (callbacks.onDownloadAudioOffline && props.audioDownloadStatus !== 'saved') {
        const dlNow = el(
          'button',
          'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
          props.audioDownloadStatus === 'downloading'
            ? `下载中 ${props.audioDownloadPercent ?? 0}%`
            : '下载离线音频'
        );
        dlNow.type = 'button';
        dlNow.disabled = props.audioDownloadStatus === 'downloading';
        dlNow.addEventListener('click', () => callbacks.onDownloadAudioOffline?.(props.paperId));
        bar.appendChild(dlNow);
      }
      if (props.sourceAudioUrl && callbacks.onOpenSourceAudioLink) {
        const extNow = el('button', 'ciyu-mini-btn', '外部播放音频');
        extNow.type = 'button';
        extNow.addEventListener('click', () =>
          callbacks.onOpenSourceAudioLink?.(props.sourceAudioUrl!)
        );
        bar.appendChild(extNow);
      }
      card.append(head, list);
      if (bar.childElementCount > 0) card.appendChild(bar);
      return card;
    };

    const createAudioHelpTrigger = (): HTMLButtonElement => {
      const btn = el(
        'button',
        showAudioHelp ? 'ciyu-audio-help-btn ciyu-audio-help-btn--active' : 'ciyu-audio-help-btn',
        '?'
      );
      btn.type = 'button';
      btn.setAttribute('aria-expanded', String(showAudioHelp));
      btn.setAttribute('aria-label', '音频无法加载排查说明');
      btn.title = '音频加载不出？点此查看代理直连与离线下载说明';
      btn.addEventListener('click', () => {
        showAudioHelp = !showAudioHelp;
        render();
      });
      return btn;
    };

    // 3. 在线/离线音频播放器（支持题组精准片段截取 + 60fps 丝滑拖动进度条）
    if (props.audioState === 'audio_error') {
      root.appendChild(renderAudioHelpCard(false));
    } else if (props.audioState === 'no_audio') {
      const noBar = el('div', 'ciyu-banner');
      const main = el('div', 'ciyu-banner-main');
      main.append(
        createIcon('headphones', 'sm'),
        el('span', undefined, '当前套卷暂无在线音频流，仍可阅读原文自查或关联本地 MP3 音频。')
      );
      const attachBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '关联本地音频');
      attachBtn.type = 'button';
      attachBtn.addEventListener('click', () => callbacks.onAttachLocalAudio?.(props.paperId));
      noBar.append(main, attachBtn);
      root.appendChild(noBar);
    } else {
      const player = el('div', 'ciyu-glass ciyu-glass-refract ciyu-audio-bar');
      player.setAttribute('role', 'region');
      player.dataset.playing = String(Boolean(props.playing));

      const mainRow = el('div', 'ciyu-audio-main');

      const transport = el('div', 'ciyu-audio-transport');

      const prevBtn = el('button', 'ciyu-transport-step-btn');
      prevBtn.type = 'button';
      prevBtn.title = '后退 5 秒（快捷键 ←）';
      prevBtn.appendChild(createIcon('rewind-solid', 'md'));
      prevBtn.addEventListener('click', () => callbacks.onStepSkip?.(-5));

      const playBtn = el('button', 'ciyu-play-btn');
      playBtn.type = 'button';
      playBtn.title = props.playing ? '暂停（快捷键 Space）' : '播放（快捷键 Space）';
      playBtn.setAttribute('aria-pressed', String(props.playing));
      playBtn.appendChild(createIcon(props.playing ? 'pause-solid' : 'play-solid', 'md'));
      playBtn.addEventListener('click', () => callbacks.onTogglePlay?.());
      playerPlayBtnEl = playBtn;

      const nextBtn = el('button', 'ciyu-transport-step-btn');
      nextBtn.type = 'button';
      nextBtn.title = '前进 5 秒（快捷键 →）';
      nextBtn.appendChild(createIcon('fast-forward-solid', 'md'));
      nextBtn.addEventListener('click', () => callbacks.onStepSkip?.(5));

      transport.append(prevBtn, playBtn, nextBtn);

      const scrubWrap = el('div', 'ciyu-scrubber-wrap');
      const relSec = Math.max(0, Math.min(clip.duration, props.currentTimeSec - clip.startSec));

      const bar = el('div', 'ciyu-scrubber-bar');
      bar.setAttribute('role', 'slider');
      bar.tabIndex = 0;
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(Math.round(clip.duration)));
      bar.setAttribute('aria-valuenow', String(Math.round(relSec)));

      const track = el('div', 'ciyu-scrubber-track');
      const fill = el('div', 'ciyu-scrubber-fill');
      const thumb = el('div', 'ciyu-scrubber-thumb');
      track.appendChild(fill);
      bar.append(track, thumb);

      playerBarEl = bar;
      playerFillEl = fill;
      playerThumbEl = thumb;

      const curTimeSpan = el('span', undefined, formatTime(relSec));
      const durTimeSpan = el('span', undefined, formatTime(clip.duration));
      playerCurTimeEl = curTimeSpan;
      playerDurTimeEl = durTimeSpan;
      applyScrubVisual(relSec, clip.duration);
      attachInteractiveScrubber(bar);

      const modeHint = clip.clipActive
        ? `仅播本段 · 原轨 ${formatTime(clip.startSec)}–${formatTime(clip.endSec)}`
        : tsLevel === 'sentence'
        ? '句级时间戳同步中'
        : clip.hasGroupClip
        ? '整轨播放模式'
        : props.audioDownloadStatus === 'saved'
        ? '离线音频就绪'
        : '在线音频流';

      const timeRow = el('div', 'ciyu-time-row');
      const modeHintWrap = el('span', 'ciyu-audio-status-hint');
      const eqBars = el('span', 'ciyu-eq-bars');
      eqBars.setAttribute('aria-hidden', 'true');
      eqBars.append(el('i'), el('i'), el('i'));
      modeHintWrap.append(eqBars, el('span', undefined, modeHint));
      timeRow.append(curTimeSpan, modeHintWrap, durTimeSpan);
      scrubWrap.append(bar, timeRow);
      mainRow.append(transport, scrubWrap);

      // Apple Podcasts 风格极简底排控制：单一倍速菜单胶囊 + 截取/重播/循环轻按钮
      const toolsRow = el('div', 'ciyu-audio-tools ciyu-apple-audio-tools');

      const rateMenuBtn = el('button', 'ciyu-apple-audio-pill ciyu-apple-rate-trigger');
      rateMenuBtn.type = 'button';
      rateMenuBtn.title = '切换播放倍速';
      rateMenuBtn.setAttribute('aria-haspopup', 'menu');
      rateMenuBtn.append(
        el('span', undefined, `${props.playbackRate}×`),
        createIcon('chevron-down', 'sm')
      );
      rateMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rateItems: AppleMenuItem[] = RATES.map((r) => ({
          label: `${r}× 倍速`,
          subtitle: r === 1 ? '原速播放' : r < 1 ? '慢速精听细节' : '快速泛听训练',
          checked: props.playbackRate === r,
          onSelect: () => callbacks.onChangeRate?.(r),
        }));
        toggleAppleMenu(rateMenuBtn, rateItems, { align: 'left', minWidth: 176 });
      });
      toolsRow.appendChild(rateMenuBtn);

      const segActions = el('div', 'ciyu-toolbar-actions ciyu-apple-audio-right');
      if (clip.hasGroupClip && callbacks.onToggleClipMode) {
        const clipToggleBtn = el(
          'button',
          clip.clipActive ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active' : 'ciyu-apple-audio-pill',
          clip.clipActive ? '仅播本段' : '整轨播放'
        );
        clipToggleBtn.type = 'button';
        clipToggleBtn.title = clip.clipActive
          ? '当前仅播放本题组片段，点击切换回整套音频'
          : '点击仅截取播放当前题组片段';
        clipToggleBtn.addEventListener('click', () =>
          callbacks.onToggleClipMode?.(clip.clipActive ? 'full' : 'group')
        );
        segActions.appendChild(clipToggleBtn);
      }

      if (hasAnyTimestamp && activeGroup) {
        const currentSeg =
          activeGroup.segments.find((s) => s.id === props.activeSegmentId) ??
          activeGroup.segments[0];
        const loopTargetId = currentSeg?.id ?? activeGroup.id;

        const replayBtn = el('button', 'ciyu-apple-audio-pill');
        replayBtn.type = 'button';
        replayBtn.title = '按 R 键重听当前题组';
        replayBtn.append(
          createIcon('rotate-ccw', 'sm'),
          el('span', undefined, '重播')
        );
        replayBtn.addEventListener('click', () => {
          if (clip.hasGroupClip && callbacks.onPlayGroupClip) {
            callbacks.onPlayGroupClip(activeGroup.id);
          } else {
            callbacks.onReplaySegment?.(loopTargetId);
          }
        });

        const looping = props.loopSegmentId === loopTargetId;
        const loopBtn = el(
          'button',
          looping
            ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active'
            : 'ciyu-apple-audio-pill'
        );
        loopBtn.type = 'button';
        loopBtn.setAttribute('aria-pressed', String(looping));
        loopBtn.append(
          createIcon('repeat', 'sm'),
          el('span', undefined, looping ? '循环中' : '循环')
        );
        loopBtn.addEventListener('click', () =>
          callbacks.onToggleLoopSegment?.(loopTargetId)
        );
        segActions.append(replayBtn, loopBtn);
      }

      if (callbacks.onChangeShadowingGap) {
        const ratio = props.shadowingGapRatio ?? 0;
        const shadowBtn = el(
          'button',
          ratio > 0 ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active' : 'ciyu-apple-audio-pill'
        );
        shadowBtn.type = 'button';
        shadowBtn.setAttribute('aria-haspopup', 'menu');
        shadowBtn.title = '句级跟读留白（Shadowing Gap）：每句播完自动停顿等价时长留给你开口复述';
        shadowBtn.append(
          createIcon('volume-2', 'sm'),
          el('span', undefined, ratio > 0 ? `跟读 ${ratio}×` : '跟读留白')
        );
        shadowBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const ratioOpts: ReadonlyArray<{ val: ShadowingGapRatio; label: string; sub: string }> = [
            { val: 0, label: '关闭跟读留白', sub: '连续正常播放' },
            { val: 1, label: '1.0× 原长留白', sub: '紧跟原速复述，练反应速度' },
            { val: 1.2, label: '1.2× 推荐留白', sub: '兼顾完整复述与流畅节奏' },
            { val: 1.5, label: '1.5× 充裕留白', sub: '适合长难句慢速模仿连读弱读' },
          ];
          const items: AppleMenuItem[] = ratioOpts.map((opt) => ({
            label: opt.label,
            subtitle: opt.sub,
            checked: ratio === opt.val,
            onSelect: () => callbacks.onChangeShadowingGap?.(opt.val),
          }));
          toggleAppleMenu(shadowBtn, items, { align: 'right', minWidth: 230 });
        });
        segActions.appendChild(shadowBtn);
      }

      if (activeGroup) {
        const preBtn = el(
          'button',
          preReadRemainingSec > 0
            ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active'
            : 'ciyu-apple-audio-pill'
        );
        preBtn.type = 'button';
        preBtn.setAttribute('aria-haspopup', 'menu');
        preBtn.title = '考场预读倒计时（Vandergrift 元认知听力循环：先扫选项预测，结束自动开播）';
        preBtn.append(
          createIcon('sparkles', 'sm'),
          el('span', undefined, preReadRemainingSec > 0 ? `预读 ${preReadRemainingSec}s` : '考场预读')
        );
        preBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const items: AppleMenuItem[] = [
            {
              label: '20 秒考场预读',
              subtitle: '模拟真实试音空窗，速扫选项差异词后自动开播',
              onSelect: () => startPreReadCountdown(20, activeGroup.id),
            },
            {
              label: '30 秒充裕预读',
              subtitle: '适合长对话 / 讲座题组提前圈定关键词',
              onSelect: () => startPreReadCountdown(30, activeGroup.id),
            },
          ];
          if (preReadRemainingSec > 0) {
            items.push(
              { type: 'separator' },
              {
                label: '取消当前预读倒计时',
                destructive: true,
                onSelect: () => stopPreReadCountdown(true),
              }
            );
          }
          toggleAppleMenu(preBtn, items, { align: 'right', minWidth: 236 });
        });
        segActions.appendChild(preBtn);
      }

      if (props.audioDownloadStatus !== 'saved') {
        segActions.appendChild(createAudioHelpTrigger());
      }

      if (segActions.childElementCount > 0) {
        toolsRow.appendChild(segActions);
      }

      player.append(mainRow, toolsRow);
      root.appendChild(player);
      attachCompactOnScroll(player);

      preReadTimerEl = null;
      if (preReadRemainingSec > 0 && activeGroup) {
        const preBar = el('div', 'ciyu-listening-scaffold-bar ciyu-listening-scaffold-bar--preread');
        const lead = el('div', 'ciyu-scaffold-lead');
        const timerSpan = el('span', 'ciyu-scaffold-timer', `${preReadRemainingSec}s`);
        preReadTimerEl = timerSpan;
        lead.append(
          timerSpan,
          el('span', undefined, '考场预读中：快速扫读选项差异词并预测话题，归零后自动开播')
        );
        const acts = el('div', 'ciyu-paper-actions');
        const playNowBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '立刻开播');
        playNowBtn.type = 'button';
        playNowBtn.addEventListener('click', () => {
          const grpId = activeGroup.id;
          stopPreReadCountdown(true);
          if (callbacks.onPlayGroupClip) callbacks.onPlayGroupClip(grpId);
          else callbacks.onTogglePlay?.();
        });
        const cancelPreBtn = el('button', 'ciyu-mini-btn', '取消');
        cancelPreBtn.type = 'button';
        cancelPreBtn.addEventListener('click', () => stopPreReadCountdown(true));
        acts.append(playNowBtn, cancelPreBtn);
        preBar.append(lead, acts);
        root.appendChild(preBar);
      }

      if (typeof props.shadowingPauseRemainingSec === 'number' && props.shadowingPauseRemainingSec > 0) {
        const shBar = el('div', 'ciyu-listening-scaffold-bar ciyu-listening-scaffold-bar--shadow');
        const lead = el('div', 'ciyu-scaffold-lead');
        lead.append(
          el('span', 'ciyu-scaffold-timer', `${props.shadowingPauseRemainingSec.toFixed(1)}s`),
          el('span', undefined, '跟读留白中：请大声复述刚才那一句（结束后自动续播下一句）')
        );
        const skipBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '跳过留白');
        skipBtn.type = 'button';
        skipBtn.addEventListener('click', () => callbacks.onSkipShadowingPause?.());
        shBar.append(lead, skipBtn);
        root.appendChild(shBar);
      }

      if (showAudioHelp || props.audioStalled) root.appendChild(renderAudioHelpCard());
      trackStickyAudioBarHeight(player);
    }

    if (props.audioState === 'audio_error' || props.audioState === 'no_audio') {
      trackStickyAudioBarHeight(null);
    }

    if (!props.transcriptVerified) {
      const warnBar = el('div', 'ciyu-banner ciyu-banner--warn');
      warnBar.appendChild(
        el('span', undefined, '提示：当前听力文稿来源待人工核对，标点与说话者划分请结合原卷参考。')
      );
      root.appendChild(warnBar);
    }

    if (!activeGroup) return;

    // 4. 窄侧栏专用「自查题目 / 英文原文 / 中英对照」切换条（双屏左栏做题模式下隐藏，避免与右侧原文栏重复）
    if (companionRole !== 'questions-only') {
      const narrowSwitch = el('div', 'ciyu-glass ciyu-narrow-pane-switch');
      narrowSwitch.setAttribute('role', 'tablist');
      const narrowTabs: Array<{ id: ListeningNarrowPane; label: string }> = [
        { id: 'questions', label: '自查题目' },
        { id: 'en', label: '英文原文' },
        { id: 'bilingual', label: '中英对照' },
      ];
      for (const nt of narrowTabs) {
        const active = props.narrowPane === nt.id;
        const btn = el('button', 'ciyu-modal-tab', nt.label);
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(active));
        btn.addEventListener('click', () => {
          callbacks.onChangeNarrowPane?.(nt.id);
          if (nt.id === 'en' && props.transcriptMode === 'blind') {
            callbacks.onChangeTranscriptMode?.('en');
          } else if (nt.id === 'bilingual' && props.transcriptMode !== 'bilingual') {
            callbacks.onChangeTranscriptMode?.('bilingual');
          }
        });
        narrowSwitch.appendChild(btn);
      }
      root.appendChild(narrowSwitch);
    }

    // 5. 主体双栏（宽窗口：左栏听力自查做题判分，右栏听力原文三模式对照）
    const grid = el('div', 'ciyu-listening-dual-grid');

    // ========== 左栏：当前题组自查作答、核对判分、一键加错题、解析对照 ==========
    const questionCol = el('section', 'ciyu-surface ciyu-question-card ciyu-listen-col-questions');

    const allQuestions = props.groups.flatMap((g) => g.questions);
    const totalAnswered = allQuestions.filter((q) => Boolean(q.selectedKey)).length;
    const groupAnswered = activeGroup.questions.filter((q) => Boolean(q.selectedKey)).length;
    const isGroupChecked = fullSubmitted || checkedIds.has(activeGroup.id);

    const qHead = el('div', 'ciyu-session-head');
    const qHeadRight = el('div', 'ciyu-paper-actions');
    if (callbacks.onToggleGroupTranslations && activeGroup.questions.length > 0) {
      const qTransMap = props.questionTranslations ?? {};
      const anyLoading = activeGroup.questions.some(
        (q) => qTransMap[q.blockId]?.status === 'loading'
      );
      const visibleCount = activeGroup.questions.filter(
        (q) => qTransMap[q.blockId]?.status === 'ready' && qTransMap[q.blockId]?.visible
      ).length;
      const allBuiltIn = activeGroup.questions.every((q) => Boolean(qTransMap[q.blockId]?.builtIn));
      const allVisible = visibleCount === activeGroup.questions.length;
      const partialVisible = visibleCount > 0 && !allVisible;
      const grpTransBtn = el(
        'button',
        allVisible
          ? 'ciyu-translate-chip ciyu-translate-chip--active ciyu-translate-chip--group'
          : partialVisible
            ? 'ciyu-translate-chip ciyu-translate-chip--partial ciyu-translate-chip--group'
            : 'ciyu-translate-chip ciyu-translate-chip--group'
      );
      grpTransBtn.type = 'button';
      grpTransBtn.disabled = anyLoading;
      grpTransBtn.setAttribute('aria-pressed', String(allVisible));
      grpTransBtn.title = allVisible
        ? '收起本组所有题目译文'
        : allBuiltIn
          ? '展开本组内置中文译文（离线秒开，可随时隐藏）'
          : '显示本组所有题目与选项中文翻译';
      const labelText = anyLoading
        ? '翻译中…'
        : allVisible
          ? '隐藏译文'
          : partialVisible
            ? `译文 ${visibleCount}/${activeGroup.questions.length}`
            : '本组译文';
      grpTransBtn.append(
        createIcon('languages', 'sm'),
        el('span', undefined, labelText)
      );
      grpTransBtn.addEventListener('click', () =>
        callbacks.onToggleGroupTranslations?.(activeGroup.questions, !allVisible)
      );
      qHeadRight.appendChild(grpTransBtn);
    }
    if (!isGroupChecked) {
      if (callbacks.onSubmitGroupSelfCheck) {
        const checkGrpBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        checkGrpBtn.type = 'button';
        checkGrpBtn.append(
          createIcon('check-circle-2', 'sm'),
          el('span', undefined, '核对本组')
        );
        checkGrpBtn.addEventListener('click', () =>
          callbacks.onSubmitGroupSelfCheck?.(activeGroup.id)
        );
        qHeadRight.appendChild(checkGrpBtn);
      }

      if (callbacks.onSubmitFullSelfCheck && allQuestions.length > activeGroup.questions.length) {
        const checkAllBtn = el(
          'button',
          'ciyu-apple-text-btn ciyu-apple-submit-all-btn',
          `交全卷 (${totalAnswered}/${allQuestions.length})`
        );
        checkAllBtn.type = 'button';
        checkAllBtn.addEventListener('click', () => callbacks.onSubmitFullSelfCheck?.());
        qHeadRight.appendChild(checkAllBtn);
      }
    }

    const qTitleWrap = el('div', 'ciyu-apple-qhead-left');
    qTitleWrap.append(
      el('h4', 'ciyu-session-title', `${activeGroup.title} · ${activeGroup.questionRange}`),
      el(
        'span',
        'ciyu-apple-subbar-meta',
        isGroupChecked
          ? '已核对'
          : `${groupAnswered}/${activeGroup.questions.length}`
      )
    );
    qHead.append(qTitleWrap, qHeadRight);
    questionCol.appendChild(qHead);

    if (isGroupChecked) {
    const selfCheckBar = el('div', 'ciyu-selfcheck-bar ciyu-selfcheck-bar--graded');
      const scopeQuestions: ExamChoiceQuestion[] = fullSubmitted
        ? allQuestions
        : activeGroup.questions;
      const correctCount = scopeQuestions.filter((q) => q.selectedKey === q.answerKey).length;
      const wrongQuestions = scopeQuestions.filter(
        (q) => !q.selectedKey || q.selectedKey !== q.answerKey
      );
      const unaddedWrong = wrongQuestions.filter((q) => !props.mistakeByQuestion[q.number]);
      const accuracy = scopeQuestions.length
        ? Math.round((correctCount * 100) / scopeQuestions.length)
        : 0;

      const scoreSummary = el('div', 'ciyu-banner-main');
      scoreSummary.append(
        createIcon('check-circle-2', 'sm'),
        el(
          'strong',
          undefined,
          fullSubmitted
            ? `整套听力得分 ${correctCount}/${scopeQuestions.length}（${accuracy}%）`
            : `本组得分 ${correctCount}/${scopeQuestions.length}（${accuracy}%）`
        )
      );

      const barActions = el('div', 'ciyu-toolbar-actions');
      if (unaddedWrong.length > 0 && callbacks.onAddWrongListeningToMistakes) {
        const addWrongsBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        addWrongsBtn.type = 'button';
        addWrongsBtn.append(
          createIcon('flag', 'sm'),
          el('span', undefined, `将 ${unaddedWrong.length} 道错题加入错题本`)
        );
        addWrongsBtn.addEventListener('click', () =>
          callbacks.onAddWrongListeningToMistakes?.(unaddedWrong)
        );
        barActions.appendChild(addWrongsBtn);
      }

      if (callbacks.onResetGroupSelfCheck) {
        const isArmed = armedResetKey === `grp-${activeGroup.id}`;
        const resetBtn = el(
          'button',
          isArmed ? 'ciyu-btn ciyu-btn--danger-subtle ciyu-btn--sm' : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
          isArmed ? '再点确认重做' : '重做本组'
        );
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', () => {
          if (isArmed) {
            clearListeningReset();
            callbacks.onResetGroupSelfCheck?.(activeGroup.id);
          } else {
            armListeningReset(`grp-${activeGroup.id}`);
          }
        });
        barActions.appendChild(resetBtn);
      }

      if (fullSubmitted && callbacks.onResetFullSelfCheck) {
        const isAllArmed = armedResetKey === 'reset-all';
        const resetAllBtn = el(
          'button',
          isAllArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
          isAllArmed ? '再点确认重置' : '重置整卷'
        );
        resetAllBtn.type = 'button';
        resetAllBtn.addEventListener('click', () => {
          if (isAllArmed) {
            clearListeningReset();
            callbacks.onResetFullSelfCheck?.();
          } else {
            armListeningReset('reset-all');
          }
        });
        barActions.appendChild(resetAllBtn);
      }

      selfCheckBar.append(scoreSummary, barActions);
      questionCol.appendChild(selfCheckBar);
    }

    if (activeGroup.directions) {
      questionCol.appendChild(
        el('p', 'ciyu-toggle-desc ciyu-selectable-prose', activeGroup.directions)
      );
    }

    const qList = el('ol', 'ciyu-question-list');
    for (const q of activeGroup.questions) {
      const isHighlighted = props.highlightedQuestionBlockId === q.blockId;
      const qItem = el(
        'li',
        isHighlighted ? 'ciyu-question-item ciyu-block-highlight' : 'ciyu-question-item'
      );
      qItem.dataset.blockId = q.blockId;

      const stemTop = el('div', 'ciyu-question-head-row');
      const stemLabel = q.stem ? `${q.number}. ${q.stem}` : `第 ${q.number} 题`;
      const stem = el('p', 'ciyu-question-stem ciyu-selectable-prose', stemLabel);

      const qTools = el('div', 'ciyu-paper-actions');
      if (isGroupChecked) {
        const isRight = q.selectedKey === q.answerKey;
        qTools.appendChild(
          el(
            'span',
            isRight ? 'ciyu-badge ciyu-badge--ok' : 'ciyu-badge ciyu-badge--error',
            isRight
              ? `✓ 正确 (${q.answerKey})`
              : `✗ 选 ${q.selectedKey ?? '未答'} · 正解 ${q.answerKey}`
          )
        );
      }

      if (q.segmentId) {
        const toSegBtn = el('button', 'ciyu-mini-btn', '对应段落');
        toSegBtn.type = 'button';
        toSegBtn.title = '跳转到该题对应的听力原文段落';
        toSegBtn.addEventListener('click', () => callbacks.onJumpToSegment?.(q.segmentId!));
        qTools.appendChild(toSegBtn);
      }

      const qTrans = props.questionTranslations?.[q.blockId];
      const showTrans = Boolean(qTrans?.visible && qTrans?.status === 'ready');
      const loadingTrans = qTrans?.status === 'loading';
      const errorTrans = Boolean(qTrans?.visible && qTrans?.status === 'error');

      if (callbacks.onToggleQuestionTranslation) {
        const isBuiltIn = Boolean(qTrans?.builtIn);
        const transBtn = el(
          'button',
          showTrans
            ? 'ciyu-translate-chip ciyu-translate-chip--active'
            : loadingTrans
              ? 'ciyu-translate-chip ciyu-translate-chip--loading'
              : 'ciyu-translate-chip'
        );
        transBtn.type = 'button';
        transBtn.disabled = loadingTrans;
        transBtn.setAttribute('aria-pressed', String(showTrans));
        transBtn.title = showTrans
          ? '收起本题中文译文'
          : errorTrans
            ? '重新翻译本题与选项'
            : isBuiltIn
              ? '展开本题内置中文译文（离线秒开）'
              : '显示本题与选项中文翻译';
        transBtn.append(
          createIcon('languages', 'sm'),
          el(
            'span',
            undefined,
            loadingTrans
              ? '翻译中…'
              : showTrans
                ? isBuiltIn ? '隐藏' : '隐藏译文'
                : errorTrans
                  ? '重试翻译'
                  : isBuiltIn ? '译文' : '题目翻译'
          )
        );
        transBtn.addEventListener('click', () => callbacks.onToggleQuestionTranslation?.(q));
        qTools.appendChild(transBtn);
      }

      const existingMistake = props.mistakeByQuestion[q.number];
      if (existingMistake) {
        const mBtn = el('button', 'ciyu-mistake-chip ciyu-mistake-chip--saved');
        mBtn.type = 'button';
        mBtn.title = existingMistake.mistakeWikiLink;
        mBtn.append(
          createIcon('flag', 'sm'),
          el('span', undefined, '查看错题记录'),
          createIcon('arrow-up-right', 'sm')
        );
        mBtn.addEventListener('click', () =>
          callbacks.onViewMistakeRecord?.(existingMistake)
        );
        qTools.appendChild(mBtn);
      } else {
        const addMBtn = el('button', 'ciyu-mistake-chip');
        addMBtn.type = 'button';
        addMBtn.append(createIcon('plus', 'sm'), el('span', undefined, '加入错题'));
        addMBtn.addEventListener('click', () => callbacks.onAddMistake?.(q, 'listening'));
        qTools.appendChild(addMBtn);
      }

      stemTop.append(stem, qTools);

      const optList = el('div', 'ciyu-option-list');
      for (const opt of q.options) {
        const chosen = q.selectedKey === opt.key;
        const elimKey = `${props.paperId}:${q.number}:${opt.key}`;
        const eliminated = eliminatedOptions.has(elimKey);
        let optCls = 'ciyu-option-btn ciyu-selectable-prose';
        if (eliminated && !chosen) optCls += ' ciyu-option-btn--eliminated';
        if (isGroupChecked) {
          if (opt.key === q.answerKey) {
            optCls += ' ciyu-option-btn--correct';
          } else if (chosen && opt.key !== q.answerKey) {
            optCls += ' ciyu-option-btn--wrong';
          }
        }
        // 使用 div[role="button"] 替代原生 <button>，彻底允许在选项文字中拖选划词查词！
        const optBtn = el('div', optCls);
        optBtn.setAttribute('role', 'button');
        optBtn.tabIndex = 0;
        optBtn.setAttribute('aria-pressed', String(chosen));
        optBtn.title = eliminated ? '已排除（右键恢复 / 左键选择）' : '左键选择 · 右键划掉排除干扰项';
        const optBody = el('div', 'ciyu-option-body');
        optBody.appendChild(el('span', 'ciyu-option-en', opt.text));
        const optZh = showTrans ? qTrans?.optionsZh?.[opt.key] : undefined;
        if (optZh) {
          optBody.appendChild(el('span', 'ciyu-option-zh', optZh));
        }
        optBtn.append(
          el('span', 'ciyu-option-key', `${opt.key})`),
          optBody
        );
        optBtn.addEventListener('click', () => {
          const sel = root.ownerDocument.getSelection();
          if (sel && !sel.isCollapsed) return;
          eliminatedOptions.delete(elimKey);
          callbacks.onSelectOption?.(q.number, opt.key);
        });
        optBtn.addEventListener('contextmenu', (e) => {
          const sel = root.ownerDocument.getSelection();
          if (sel && !sel.isCollapsed) return;
          e.preventDefault();
          if (eliminatedOptions.has(elimKey)) {
            eliminatedOptions.delete(elimKey);
            optBtn.classList.remove('ciyu-option-btn--eliminated');
            optBtn.title = '左键选择 · 右键划掉排除干扰项';
          } else {
            eliminatedOptions.add(elimKey);
            optBtn.classList.add('ciyu-option-btn--eliminated');
            optBtn.title = '已排除（右键恢复 / 左键选择）';
          }
        });
        optBtn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            eliminatedOptions.delete(elimKey);
            callbacks.onSelectOption?.(q.number, opt.key);
          }
        });
        optList.appendChild(optBtn);
      }

      qItem.appendChild(stemTop);
      if (showTrans && q.stem && qTrans?.stemZh) {
        qItem.appendChild(el('p', 'ciyu-question-stem-zh', qTrans.stemZh));
      }
      qItem.appendChild(optList);
      if (errorTrans && qTrans?.error) {
        qItem.appendChild(el('p', 'ciyu-question-trans-error', qTrans.error));
      }

      if (isGroupChecked && q.explanation) {
        const expNote = el('div', 'ciyu-inline-explanation ciyu-selectable-prose');
        expNote.append(
          el('strong', undefined, '解析：'),
          el('span', undefined, q.explanation)
        );
        qItem.appendChild(expNote);
      }

      qList.appendChild(qItem);
    }
    questionCol.appendChild(qList);

    const weightPerQ = activeGroup.section === 'C' ? 14.2 : 7.1;
    const grpTotal = activeGroup.questions.length;
    const grpCorrectCount = activeGroup.questions.filter(
      (q) => q.selectedKey && q.selectedKey === q.answerKey
    ).length;
    const grpWrongCount = activeGroup.questions.filter(
      (q) => q.selectedKey && q.selectedKey !== q.answerKey
    ).length;
    const grpEarned = Math.round(grpCorrectCount * weightPerQ * 10) / 10;
    const grpMax = Math.round(grpTotal * weightPerQ * 10) / 10;

    const showAnsBox = props.answersExpanded;
    const answerBtn = el(
      'button',
      isGroupChecked ? 'ciyu-disclosure-btn ciyu-disclosure-btn--checked' : 'ciyu-disclosure-btn'
    );
    answerBtn.type = 'button';
    answerBtn.setAttribute('aria-expanded', String(showAnsBox));
    const btnLeft = el('span', 'ciyu-paper-info');
    btnLeft.append(
      createIcon(isGroupChecked ? 'check-circle-2' : 'sparkles', 'sm'),
      el(
        'span',
        undefined,
        isGroupChecked
          ? showAnsBox
            ? `收起本组核对结果（${activeGroup.questionRange}）`
            : `展开本组核对结果（${activeGroup.questionRange}）`
          : `一键核对本组答案（${activeGroup.questionRange}）`
      )
    );
    if (isGroupChecked) {
      btnLeft.appendChild(
        el(
          'span',
          grpWrongCount === 0 && grpCorrectCount === grpTotal
            ? 'ciyu-badge ciyu-badge--ok'
            : 'ciyu-badge ciyu-badge--accent',
          `对 ${grpCorrectCount}/${grpTotal} · ${grpEarned.toFixed(1)}/${grpMax.toFixed(1)} 分`
        )
      );
    }
    answerBtn.appendChild(btnLeft);
    const chev = createIcon('chevron-down', 'sm');
    chev.classList.add('ciyu-disclosure-chevron');
    answerBtn.appendChild(chev);
    answerBtn.addEventListener('click', () => {
      if (!isGroupChecked) {
        callbacks.onSubmitGroupSelfCheck?.(activeGroup.id);
        if (!props.answersExpanded) callbacks.onToggleAnswers?.(true);
      } else {
        callbacks.onToggleAnswers?.(!props.answersExpanded);
      }
    });
    questionCol.appendChild(answerBtn);

    if (showAnsBox) {
      const ansBox = el('div', 'ciyu-answer-box ciyu-answer-box--graded');
      const summaryBar = el('div', 'ciyu-answer-summary-bar');
      summaryBar.append(
        el(
          'span',
          'ciyu-toggle-title',
          `本组核对：对 ${grpCorrectCount} / ${grpTotal} 题 · 得 ${grpEarned.toFixed(1)} / ${grpMax.toFixed(1)} 分`
        )
      );
      const wrongQs = activeGroup.questions.filter(
        (q) => q.selectedKey && q.selectedKey !== q.answerKey
      );
      if (wrongQs.length > 0 && callbacks.onAddWrongListeningToMistakes) {
        const addAllWrongBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--danger', `本组 ${wrongQs.length} 道错题入错题本`);
        addAllWrongBtn.type = 'button';
        addAllWrongBtn.addEventListener('click', () =>
          callbacks.onAddWrongListeningToMistakes?.(wrongQs)
        );
        summaryBar.appendChild(addAllWrongBtn);
      }
      ansBox.appendChild(summaryBar);

      for (const q of activeGroup.questions) {
        const isCorrect = Boolean(q.selectedKey && q.selectedKey === q.answerKey);
        const isWrong = Boolean(q.selectedKey && q.selectedKey !== q.answerKey);
        const row = el('div', 'ciyu-answer-graded-row');
        const headLine = el('div', 'ciyu-answer-graded-head');
        headLine.append(
          el('strong', 'ciyu-answer-qnum', `第 ${q.number} 题`),
          el(
            'span',
            isCorrect
              ? 'ciyu-badge ciyu-badge--ok'
              : isWrong
                ? 'ciyu-badge ciyu-badge--danger'
                : 'ciyu-badge ciyu-badge--neutral',
            isCorrect
              ? `✓ 正确（选 ${q.answerKey}）`
              : isWrong
                ? `✗ 错 · 选 ${q.selectedKey} → 正解 ${q.answerKey}`
                : `未作答 · 正解 ${q.answerKey}`
          )
        );
        row.appendChild(headLine);
        if (q.explanation) {
          row.appendChild(el('p', 'ciyu-toggle-desc', q.explanation));
        }
        ansBox.appendChild(row);
      }
      questionCol.appendChild(ansBox);
    }

    // 精听左栏底部「上一组 / 下一组 →」直达胶囊（刷完当前题组无需滚回顶部切组）
    if (props.groups.length > 1 && callbacks.onSelectGroup) {
      const curGroupIdx = props.groups.findIndex((g) => g.id === activeGroup.id);
      const prevGrp = curGroupIdx > 0 ? props.groups[curGroupIdx - 1] : null;
      const nextGrp = curGroupIdx >= 0 && curGroupIdx < props.groups.length - 1 ? props.groups[curGroupIdx + 1] : null;
      if (prevGrp || nextGrp) {
        const navFoot = el('div', 'ciyu-listen-group-nav-foot');
        const jumpToGroup = (targetId: string) => {
          callbacks.onSelectGroup?.(targetId);
          const scroller = root.closest<HTMLElement>('.ciyu-wide-study-body, .ciyu-sidebar-body');
          scroller?.scrollTo?.({ top: 0, behavior: 'smooth' });
        };
        if (prevGrp) {
          const prevBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm ciyu-listen-group-nav-btn');
          prevBtn.type = 'button';
          prevBtn.append(
            createIcon('arrow-left', 'sm'),
            el('span', undefined, `上一组：${prevGrp.title}`)
          );
          prevBtn.addEventListener('click', () => jumpToGroup(prevGrp.id));
          navFoot.appendChild(prevBtn);
        } else {
          navFoot.appendChild(el('span', 'ciyu-listen-group-nav-spacer'));
        }
        if (nextGrp) {
          const nextBtn = el(
            'button',
            isGroupChecked
              ? 'ciyu-btn ciyu-btn--primary ciyu-btn--sm ciyu-listen-group-nav-btn'
              : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm ciyu-listen-group-nav-btn'
          );
          nextBtn.type = 'button';
          nextBtn.append(
            el('span', undefined, `下一组：${nextGrp.title}`),
            createIcon('arrow-right', 'sm')
          );
          nextBtn.addEventListener('click', () => jumpToGroup(nextGrp.id));
          navFoot.appendChild(nextBtn);
        }
        questionCol.appendChild(navFoot);
      }
    }

    if (companionRole === 'questions-only') {
      grid.append(questionCol);
    } else {
      grid.append(questionCol, buildTranscriptColumn(activeGroup, clip, tsLevel));
    }
    root.appendChild(grid);

    if (savedScrollTop >= 0 && scrollHost) {
      scrollHost.scrollTop = savedScrollTop;
      restoreVisibleSegmentAnchor(scrollHost, savedAnchor);
    }
  }

  // 精听键盘快捷流（捕获阶段 + 防双视图重复触发 + 防按钮 keyup 二次点击）：
  // Space 播放/暂停，← / → 快退/快进 5 秒，R 重听当前题组
  const onListeningKeydown = (e: KeyboardEvent) => {
    if (props.companionRole === 'transcript-only') return;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!root.isConnected || root.hidden) return;
    if (props.groups.length === 0) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const activeEl = root.ownerDocument?.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT' ||
        activeEl.isContentEditable)
    ) {
      return;
    }
    // 双栏并存保护：若右侧「今日复习」正处于可见态且当前焦点不在精听面板内，将 Space / R 优先让渡给复习卡片
    const reviewPane = root.ownerDocument?.querySelector<HTMLElement>('.ciyu-review-view');
    if (reviewPane && !reviewPane.hidden) {
      const rr = reviewPane.getBoundingClientRect();
      if (rr.width > 0 && rr.height > 0 && (!activeEl || !root.contains(activeEl))) {
        return;
      }
    }
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (activeEl && activeEl.tagName === 'BUTTON' && root.contains(activeEl)) {
        activeEl.blur();
      }
      callbacks.onTogglePlay?.();
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      callbacks.onStepSkip?.(-5);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      callbacks.onStepSkip?.(5);
      return;
    }
    if (props.fullExamMode && !props.selfCheck?.fullSubmitted) {
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      const grp = resolveActiveGroup(props);
      if (grp) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (callbacks.onPlayGroupClip && typeof grp.startSec === 'number') {
          callbacks.onPlayGroupClip(grp.id);
        } else if (typeof grp.startSec === 'number') {
          callbacks.onSeek?.(grp.startSec);
        }
      }
      return;
    }
    if (e.key === '[' || e.key === ']') {
      const idx = RATES.indexOf(props.playbackRate);
      const curIdx = idx >= 0 ? idx : RATES.indexOf(1);
      const nextIdx = e.key === '['
        ? Math.max(0, curIdx - 1)
        : Math.min(RATES.length - 1, curIdx + 1);
      if (nextIdx !== curIdx && callbacks.onChangeRate) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        callbacks.onChangeRate(RATES[nextIdx]);
      }
      return;
    }
    if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (props.transcriptMode === 'bilingual' && callbacks.onToggleHideChinese) {
        callbacks.onToggleHideChinese(!props.hideChineseInBilingual);
      } else if (callbacks.onChangeTranscriptMode) {
        callbacks.onChangeTranscriptMode(props.transcriptMode === 'bilingual' ? 'en' : 'bilingual');
      }
      return;
    }
    if (e.key === 'l' || e.key === 'L') {
      const grp = resolveActiveGroup(props);
      if (!grp) return;
      const flatSents: Array<{ segId: string; id: string; startSec: number; endSec: number }> = [];
      for (const seg of grp.segments) {
        for (const sn of seg.sentences ?? []) {
          if (typeof sn.startSec === 'number' && typeof sn.endSec === 'number' && sn.endSec > sn.startSec) {
            flatSents.push({ segId: seg.id, id: sn.id, startSec: sn.startSec, endSec: sn.endSec });
          }
        }
      }
      const activeSent = flatSents.find((s) => s.id === props.activeSentenceId) ?? flatSents[0];
      if (activeSent && callbacks.onToggleLoopSentence) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        callbacks.onToggleLoopSentence(activeSent.segId, activeSent.id, activeSent.startSec, activeSent.endSec);
      } else if (props.activeSegmentId && callbacks.onToggleLoopSegment) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        callbacks.onToggleLoopSegment(props.activeSegmentId);
      }
      return;
    }
    if (e.key === 'j' || e.key === 'J' || e.key === 'k' || e.key === 'K') {
      const grp = resolveActiveGroup(props);
      if (!grp) return;
      const delta = e.key === 'j' || e.key === 'J' ? 1 : -1;
      const flatSents: Array<{ segId: string; id: string; startSec?: number }> = [];
      for (const seg of grp.segments) {
        for (const sn of seg.sentences ?? []) {
          flatSents.push({ segId: seg.id, id: sn.id, startSec: sn.startSec });
        }
      }
      if (flatSents.length > 0 && callbacks.onSelectSentence) {
        const curIdx = flatSents.findIndex((s) => s.id === props.activeSentenceId);
        const targetIdx = curIdx < 0
          ? (delta > 0 ? 0 : flatSents.length - 1)
          : Math.max(0, Math.min(flatSents.length - 1, curIdx + delta));
        const target = flatSents[targetIdx];
        if (target) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          callbacks.onSelectSentence(target.segId, target.id, target.startSec);
        }
      } else if (grp.segments.length > 0 && callbacks.onSelectSegment) {
        const curIdx = grp.segments.findIndex((s) => s.id === props.activeSegmentId);
        const targetIdx = curIdx < 0
          ? 0
          : Math.max(0, Math.min(grp.segments.length - 1, curIdx + delta));
        const target = grp.segments[targetIdx];
        if (target) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          callbacks.onSelectSegment(target.id, true);
        }
      }
    }
  };
  const keyDoc = root.ownerDocument;
  if (keyDoc) {
    keyDoc.addEventListener('keydown', onListeningKeydown, true);
  }

  render();

  return {
    element: root,
    update(nextProps) {
      if (nextProps.playing && preReadRemainingSec > 0) {
        stopPreReadCountdown(false);
      }
      if (nextProps.activeGroupId !== props.activeGroupId || nextProps.paperId !== props.paperId) {
        stopPreReadCountdown(false);
        revealedClozeKeys.clear();
        blindPeekedIds.clear();
        clearListeningReset();
      }
      props = nextProps;
      const nextSig = structureSignature(props);
      if (nextSig === lastStructureSig && (playerBarEl?.isConnected || props.companionRole === 'transcript-only')) {
        patchPlaybackInPlace();
        return;
      }
      render();
    },
    destroy() {
      cancelActiveScrub();
      clearListeningReset();
      scrollCompactCleanup?.();
      scrollCompactCleanup = null;
      stopPreReadCountdown(false);
      if (keyDoc) {
        keyDoc.removeEventListener('keydown', onListeningKeydown, true);
      }
      secTabsLens?.destroy?.();
      secTabsLens = null;
      transcriptModeLens?.destroy?.();
      transcriptModeLens = null;
      scoreCalcCleanup?.();
      scoreCalcCleanup = null;
      ringsModalCleanup?.();
      ringsModalCleanup = null;
      audioBarResizeObs?.disconnect();
      audioBarResizeObs = null;
      root.remove();
    },
  };
}
