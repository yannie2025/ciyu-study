import { el, applyCssProps, isHtmlElementNode, scheduleFrame, scrollBehaviorFor } from '../dom';
import { createIcon } from '../icons';
import {
  hasBlockingOverlay,
  isEditableTarget,
  isFocusInScope,
  isImeComposing,
  resolveTargetDocument,
} from '../keyboard';
import { syncStudyTabs, type LiquidLensHandle } from './LiquidSegmented';
import { createListeningScoreCalculator } from './ListeningScoreCalculator';
import { openListeningRingsModal } from './ListeningRingsModal';
import {
  formatTime,
  getSectionMeta,
  RATES,
  resolveActiveGroup,
  computeClipWindow,
  resolveFullExamPhaseText,
} from './listening/listening-helpers';
import { renderFullExamWorkspace } from './listening/listening-full-exam';
import { buildListeningTopbar, buildSectionTabs } from './listening/listening-header';
import { renderListeningPlayerSection } from './listening/listening-player-bar';
import { buildQuestionsColumn } from './listening/listening-questions';
import {
  buildTranscriptColumn,
  renderTranscriptOnlyCompanion,
  type TranscriptColumnContext,
} from './listening/listening-transcript';
import type {
  ListeningIntensiveCallbacks,
  ListeningIntensiveProps,
  ListeningNarrowPane,
  ListeningQuestionGroup,
  UIComponentHandle,
} from '../types';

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

  let preReadPaperId = '';

  function isViewVisible(): boolean {
    if (!root.isConnected || root.hidden) return false;
    if (root.closest?.('[hidden]')) return false;
    if (root.ownerDocument?.hidden) return false;
    const rect = root.getBoundingClientRect?.();
    if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
    return true;
  }

  function stopPreReadCountdown(shouldRender = false): void {
    if (preReadTimer !== null) {
      const hostWin = root.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      (hostWin?.clearInterval ?? window.clearInterval)(preReadTimer);
      preReadTimer = null;
    }
    preReadTimerEl = null;
    const wasActive = preReadRemainingSec > 0;
    preReadRemainingSec = 0;
    preReadGroupId = '';
    preReadPaperId = '';
    if (shouldRender && wasActive) render();
  }

  function startPreReadCountdown(seconds: number, groupId: string): void {
    stopPreReadCountdown(false);
    if (!isViewVisible()) return;
    preReadRemainingSec = Math.max(5, Math.round(seconds));
    preReadGroupId = groupId;
    preReadPaperId = props.paperId || '';
    const hostWin = root.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    preReadTimer = (hostWin?.setInterval ?? window.setInterval)(() => {
      if (
        !isViewVisible()
        || (preReadPaperId && props.paperId !== preReadPaperId)
        || (preReadGroupId && props.activeGroupId && props.activeGroupId !== preReadGroupId)
      ) {
        stopPreReadCountdown(false);
        return;
      }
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
  // 120Hz 视觉丝滑插值动画（仅视觉平滑推进进度条与滑块，消除 HTMLAudio ~250ms timeupdate 顿挫感）
  let scrubGlideRaf: number | null = null;
  let scrubGlideRafWin: Window | null = null;
  let scrubGlideBaseRel = 0;
  let scrubGlideBasePerf = 0;
  let scrubGlideDur = 1;
  let scrubGlideRate = 1;
  let scrubLastPaintedRel = -1;
  let scrubLastPaintedSecInt = -1;
  let scrollCompactCleanup: (() => void) | null = null;
  let narrowSheetExpanded = false;
  let trainingDrawerOpen = false;
  let playerBarEl: HTMLElement | null = null;
  let playerFillEl: HTMLElement | null = null;
  let playerThumbEl: HTMLElement | null = null;
  let playerCurTimeEl: HTMLElement | null = null;
  let playerDurTimeEl: HTMLElement | null = null;
  let playerPlayBtnEl: HTMLButtonElement | null = null;
  let fullExamPhaseEl: HTMLElement | null = null;
  let fullExamSkipIntroBtnEl: HTMLButtonElement | null = null;
  let fullExamLocateBtnEl: HTMLButtonElement | null = null;
  let syncTranscriptInPlace: ((
    activeGroup: ListeningQuestionGroup,
    clip: ReturnType<typeof computeClipWindow>,
    tsLevel: string
  ) => boolean) | null = null;
  let followHighlightBtnEl: HTMLButtonElement | null = null;
  let lastAutoScrolledSegmentId: string | null = null;
  let currentClipStart = 0;
  let currentClipDuration = 1;
  let lastStructureSig = '';
  let lastShellSig = '';
  let sectionNav: HTMLElement | null = null;
  let secTabsLens: LiquidLensHandle | null = null;
  let transcriptModeLens: LiquidLensHandle | null = null;
  let scoreCalcCleanup: (() => void) | null = null;
  let ringsModalCleanup: (() => void) | null = null;
  let lastScrollContext = '';
  let scrollRestoreGen = 0;
  let audioBarResizeObs: ResizeObserver | null = null;
  let lastAudioBarHeight = -1;
  let scoreCalcOpen = false;
  let confirmingRemoveAudio = false;
  const scoreCalcWrongs = new Set<number>();
  let openSoundDrawerSentId: string | null = null;
  const openPhoneticSentIds = new Set<string>();

  const getProps = (): ListeningIntensiveProps => props;

  function stopScrubGlide(): void {
    if (scrubGlideRaf !== null) {
      const win = scrubGlideRafWin ?? playerBarEl?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      win?.cancelAnimationFrame?.(scrubGlideRaf);
      scrubGlideRaf = null;
      scrubGlideRafWin = null;
    }
  }

  function cancelActiveScrub(): void {
    stopScrubGlide();
    scrubLastPaintedRel = -1;
    scrubLastPaintedSecInt = -1;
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
        applyCssProps(root, { '--ciyu-audio-bar-h': `${h}px` });
      }
    };
    scheduleFrame(root, syncHeight);
    if (typeof ResizeObserver === 'function') {
      audioBarResizeObs = new ResizeObserver(syncHeight);
      audioBarResizeObs.observe(barEl);
    }
  }

  function findListeningScrollHost(elRef: HTMLElement = root): HTMLElement | null {
    const preferred = elRef.closest<HTMLElement>('.ciyu-wide-study-body, .ciyu-sidebar-body');
    if (preferred && (preferred.scrollHeight > preferred.clientHeight + 4 || preferred.scrollTop > 0)) {
      return preferred;
    }
    const win = elRef.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    let cur = elRef.parentElement;
    while (cur) {
      const oy = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(cur).overflowY : '';
      if (
        (oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
        (cur.scrollHeight > cur.clientHeight + 4 || cur.scrollTop > 0)
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return preferred;
  }

  function restoreScrollPosition(
    scrollHost: HTMLElement | null,
    savedScrollTop: number,
    savedAnchor: { segmentId: string; top: number } | null = null
  ): void {
    if (!scrollHost || savedScrollTop < 0) return;
    scrollHost.scrollTop = savedScrollTop;
    restoreVisibleSegmentAnchor(scrollHost, savedAnchor);
    if (savedScrollTop > 0 && Math.abs(scrollHost.scrollTop - savedScrollTop) > 1) {
      const gen = ++scrollRestoreGen;
      scheduleFrame(scrollHost, () => {
        if (gen !== scrollRestoreGen || !scrollHost.isConnected) return;
        scrollHost.scrollTop = savedScrollTop;
        restoreVisibleSegmentAnchor(scrollHost, savedAnchor);
      });
    }
  }

  function attachCompactOnScroll(barEl: HTMLElement | null): void {
    scrollCompactCleanup?.();
    scrollCompactCleanup = null;
    if (!barEl) return;
    const doc = root.ownerDocument;
    if (!doc) return;
    const initSt = findListeningScrollHost(root)?.scrollTop || 0;
    let isCompact = initSt > 90;
    if (isCompact) barEl.dataset.compact = 'true';
    const onCaptureScroll = (ev: Event) => {
      const t = ev.target;
      if (!isHtmlElementNode(t) || !barEl.isConnected || !t.contains(barEl)) return;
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

  // 零分配 FNV-1a 数值指纹（彻底替代音频播放态每 250ms 的 JSON.stringify 大对象序列化）
  const fnvFeed = (h: number, s: string): number => {
    let out = h;
    for (let i = 0; i < s.length; i++) {
      out ^= s.charCodeAt(i);
      out = Math.imul(out, 0x01000193);
    }
    out ^= 0x1f;
    return Math.imul(out, 0x01000193);
  };
  const fnvNum = (h: number, n: number | boolean | null | undefined): number => {
    let v = 0;
    if (typeof n === 'boolean') v = n ? 1 : 0;
    else if (typeof n === 'number' && Number.isFinite(n)) v = Math.round(n * 100);
    else v = -999999;
    let out = h ^ (v & 0xff);
    out = Math.imul(out, 0x01000193);
    out ^= (v >>> 8) & 0xff;
    out = Math.imul(out, 0x01000193);
    out ^= (v >>> 16) & 0xff;
    out = Math.imul(out, 0x01000193);
    out ^= (v >>> 24) & 0xff;
    return Math.imul(out, 0x01000193);
  };

  function shellSignature(p: ListeningIntensiveProps): string {
    if (p.loadingPaper || p.loadError || p.fullExamMode) return '';
    let h = 0x811c9dc5;
    h = fnvFeed(h, p.paperId);
    h = fnvFeed(h, p.paperTitle);
    h = fnvNum(h, Boolean(p.isWideOpen));
    h = fnvFeed(h, p.companionRole ?? 'full');
    h = fnvNum(h, scoreCalcOpen);
    h = fnvNum(h, confirmingRemoveAudio);
    h = fnvNum(h, scoreCalcWrongs.size);
    h = fnvFeed(h, p.transcriptDownloadStatus ?? '');
    h = fnvFeed(h, p.transcriptSavedPath ?? '');
    h = fnvFeed(h, p.sharedTranscriptInfo?.notePath ?? '');
    h = fnvFeed(h, p.audioDownloadStatus ?? '');
    h = fnvNum(h, p.audioDownloadPercent ?? 0);
    for (const sec of getSectionMeta(p.examLevel)) {
      let firstS: number | undefined;
      let lastE: number | undefined;
      let cnt = 0;
      for (const g of p.groups) {
        if (g.section !== sec.id) continue;
        cnt++;
        if (firstS === undefined && typeof g.startSec === 'number') firstS = g.startSec;
        if (typeof g.endSec === 'number') lastE = g.endSec;
      }
      h = fnvNum(h, cnt);
      h = fnvNum(h, firstS);
      h = fnvNum(h, lastE);
    }
    return (h >>> 0).toString(36);
  }

  function structureSignature(p: ListeningIntensiveProps): string {
    let h = 0x811c9dc5;
    h = fnvFeed(h, p.paperId);
    h = fnvFeed(h, p.paperTitle);
    h = fnvNum(h, Boolean(p.isWideOpen));
    h = fnvFeed(h, p.companionRole ?? 'full');
    h = fnvNum(h, Boolean(p.loadingPaper));
    h = fnvFeed(h, p.loadError ?? '');
    h = fnvFeed(h, p.activeSection);
    h = fnvFeed(h, p.activeGroupId);
    h = fnvFeed(h, p.clipMode ?? 'group');
    h = fnvNum(h, Boolean(p.fullExamMode));
    h = fnvNum(h, Boolean(p.fullExamFinished));
    if (trainingDrawerOpen) {
      h = fnvNum(h, p.transcriptMode === 'blind' ? 0 : 1);
    }
    h = fnvFeed(h, p.audioState);
    h = fnvFeed(h, p.audioErrorDetail ?? '');
    h = fnvNum(h, Boolean(p.audioStalled));
    h = fnvFeed(h, p.transcriptDownloadStatus ?? '');
    h = fnvFeed(h, p.transcriptSavedPath ?? '');
    h = fnvFeed(h, p.audioDownloadStatus ?? '');
    h = fnvNum(h, p.audioDownloadPercent ?? 0);
    h = fnvFeed(h, p.audioAlignmentStatus ?? 'idle');
    h = fnvNum(h, p.playbackRate);
    h = fnvNum(h, p.shadowingGapRatio ?? 0);
    h = fnvNum(h, p.shadowingPauseRemainingSec ?? null);
    h = fnvNum(h, p.vocabHighlightWords?.length ?? 0);
    h = fnvNum(h, keywordHighlightOn);
    h = fnvNum(h, contentClozeOn);
    h = fnvNum(h, trainingDrawerOpen ? 1 : 0);
    h = fnvNum(h, preReadRemainingSec);
    h = fnvNum(h, confirmingRemoveAudio);
    h = fnvFeed(h, p.loopSegmentId ?? '');
    h = fnvFeed(h, p.loopSentenceId ?? '');
    h = fnvNum(h, p.followHighlight !== false ? 1 : 0);
    h = fnvNum(h, p.highlightOffsetMs ?? 280);
    h = fnvFeed(h, p.highlightedQuestionBlockId ?? '');
    h = fnvNum(h, Boolean(p.answersExpanded));
    if (p.selfCheck) {
      h = fnvNum(h, Boolean(p.selfCheck.fullSubmitted));
      h = fnvNum(h, p.selfCheck.checkedGroupIds?.length ?? 0);
      for (const gid of p.selfCheck.checkedGroupIds || []) h = fnvFeed(h, gid);
    } else {
      h = fnvNum(h, -1);
    }
    if (p.mistakeByQuestion) {
      const mKeys = Object.keys(p.mistakeByQuestion);
      h = fnvNum(h, mKeys.length);
      for (const mk of mKeys) h = fnvFeed(h, mk);
    }
    if (p.questionTranslations) {
      for (const [k, v] of Object.entries(p.questionTranslations)) {
        h = fnvFeed(h, k);
        h = fnvFeed(h, v.status ?? '');
        h = fnvNum(h, Boolean(v.visible));
        h = fnvNum(h, Boolean(v.builtIn));
        h = fnvFeed(h, v.stemZh ?? '');
        h = fnvFeed(h, v.optionsZh?.A ?? '');
        h = fnvFeed(h, v.optionsZh?.B ?? '');
        h = fnvFeed(h, v.optionsZh?.C ?? '');
        h = fnvFeed(h, v.optionsZh?.D ?? '');
        h = fnvFeed(h, v.error ?? '');
      }
    }
    const activeGrp = resolveActiveGroup(p);
    const checkedSet = new Set(p.selfCheck?.checkedGroupIds ?? []);
    const answersAffectLayout = Boolean(
      p.selfCheck?.fullSubmitted ||
      p.answersExpanded ||
      scoreCalcOpen ||
      (activeGrp && checkedSet.has(activeGrp.id))
    );
    h = fnvNum(h, p.groups.length);
    for (const g of p.groups) {
      h = fnvFeed(h, g.id);
      h = fnvNum(h, g.startSec);
      h = fnvNum(h, g.endSec);
      h = fnvNum(h, g.segments.length);
      h = fnvNum(h, g.questions.length);
      for (const q of g.questions) {
        h = fnvNum(h, q.number);
        if (answersAffectLayout) {
          h = fnvFeed(h, q.selectedKey ?? '');
        }
      }
    }
    return `${p.groups.length}:${(h >>> 0).toString(36)}`;
  }

  function paintScrubVisualFrame(relSec: number, durSec: number, syncAria: boolean): void {
    const safeDur = Math.max(1, durSec);
    const clamped = Math.max(0, Math.min(safeDur, relSec));
    const pct = (clamped / safeDur) * 100;
    const pctStr = `${pct.toFixed(3)}%`;
    if (playerFillEl) applyCssProps(playerFillEl, { width: pctStr });
    if (playerThumbEl) applyCssProps(playerThumbEl, { left: pctStr });
    scrubLastPaintedRel = clamped;
    const secInt = Math.floor(clamped);
    if (syncAria || secInt !== scrubLastPaintedSecInt) {
      scrubLastPaintedSecInt = secInt;
      if (playerCurTimeEl) playerCurTimeEl.textContent = formatTime(clamped);
      if (playerDurTimeEl) playerDurTimeEl.textContent = formatTime(safeDur);
      if (playerBarEl) {
        playerBarEl.setAttribute('aria-valuemax', String(Math.round(safeDur)));
        playerBarEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
        playerBarEl.setAttribute('aria-valuetext', `${formatTime(clamped)} / ${formatTime(safeDur)}`);
      }
    }
  }

  function applyScrubVisual(relSec: number, durSec: number): void {
    paintScrubVisualFrame(relSec, durSec, true);
  }

  function syncScrubGlide(relSec: number, durSec: number): void {
    const safeDur = Math.max(1, durSec);
    const clamped = Math.max(0, Math.min(safeDur, relSec));
    const rate = Math.max(0.25, Math.min(3, props.playbackRate || 1));
    const win = playerBarEl?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    // P2-03: 节点跨窗口迁移时先取消旧窗口 rAF 并按当前宿主窗口时钟重置插值基准，禁止混用主窗/Popout 时间原点
    if (scrubGlideRaf !== null && scrubGlideRafWin !== win) {
      stopScrubGlide();
    }
    const nowPerf =
      typeof win?.performance?.now === 'function'
        ? win.performance.now()
        : (typeof performance !== 'undefined' ? performance.now() : Date.now());
    // 连续播放中音频 timeupdate 轻微回抖（< 0.35s）时保持单调顺滑推进，避免进度球倒退一像素
    const continuousForward =
      scrubGlideRaf !== null &&
      scrubGlideRafWin === win &&
      scrubLastPaintedRel >= 0 &&
      scrubLastPaintedRel > clamped &&
      scrubLastPaintedRel - clamped < 0.35;
    scrubGlideBaseRel = continuousForward ? Math.min(safeDur, scrubLastPaintedRel) : clamped;
    scrubGlideBasePerf = nowPerf;
    scrubGlideDur = safeDur;
    scrubGlideRate = rate;

    if (!continuousForward) {
      paintScrubVisualFrame(clamped, safeDur, true);
    }

    const isBarVisible = (requireConnected = true): boolean => {
      if (!playerBarEl || root.hidden) return false;
      if (requireConnected && (!root.isConnected || !playerBarEl.isConnected)) return false;
      if (playerBarEl.closest?.('[hidden]')) return false;
      if (playerBarEl.ownerDocument?.hidden) return false;
      if (requireConnected) {
        const rect = playerBarEl.getBoundingClientRect?.();
        if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
      }
      return true;
    };

    const shouldGlide = Boolean(
      props.playing &&
      !props.audioStalled &&
      !isScrubbing &&
      isBarVisible(false) &&
      scrubGlideBaseRel < safeDur
    );
    if (!shouldGlide) {
      stopScrubGlide();
      return;
    }
    if (scrubGlideRaf !== null) return;
    if (!win?.requestAnimationFrame) return;

    const tick = (frameNow: number) => {
      scrubGlideRaf = null;
      const liveWin = playerBarEl?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      if (liveWin !== win) {
        scrubGlideRafWin = null;
        return;
      }
      if (!props.playing || props.audioStalled || isScrubbing || !isBarVisible(true)) {
        scrubGlideRafWin = null;
        return;
      }
      const tickNow =
        typeof frameNow === 'number' && Number.isFinite(frameNow)
          ? frameNow
          : (typeof win.performance?.now === 'function' ? win.performance.now() : Date.now());
      const elapsedSec = Math.max(0, (tickNow - scrubGlideBasePerf) / 1000) * scrubGlideRate;
      const maxGlideSec = 0.85 * scrubGlideRate;
      const cappedElapsed = Math.min(elapsedSec, maxGlideSec);
      const nextRel = Math.max(0, Math.min(scrubGlideDur, scrubGlideBaseRel + cappedElapsed));
      paintScrubVisualFrame(nextRel, scrubGlideDur, false);
      // 达到 0.85s 插值上限（数值停止变化）后主动停止续帧，等待下一次 timeupdate
      if (nextRel < scrubGlideDur && elapsedSec < maxGlideSec) {
        scrubGlideRafWin = win;
        scrubGlideRaf = win.requestAnimationFrame(tick);
      } else {
        scrubGlideRafWin = null;
      }
    };
    scrubGlideRafWin = win;
    scrubGlideRaf = win.requestAnimationFrame(tick);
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
          if (r.height > 0 && r.bottom > visibleTop + 4 && r.top < hostRect.bottom - 16) {
            return { segmentId: props.activeSegmentId, top: r.top };
          }
        }
      }
    }
    for (const item of items) {
      const r = item.getBoundingClientRect();
      if (r.height > 0 && r.bottom > visibleTop + 4) {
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

  function openRingsDirect(): void {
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
  }

  function bindPlayerRefs(refs: {
    playBtn: HTMLButtonElement;
    bar: HTMLElement;
    fill: HTMLElement;
    thumb: HTMLElement;
    curTime: HTMLElement;
    durTime: HTMLElement;
  }): void {
    playerPlayBtnEl = refs.playBtn;
    playerBarEl = refs.bar;
    playerFillEl = refs.fill;
    playerThumbEl = refs.thumb;
    playerCurTimeEl = refs.curTime;
    playerDurTimeEl = refs.durTime;
  }

  function buildTranscriptCtx(
    companionRole: NonNullable<ListeningIntensiveProps['companionRole']>
  ): TranscriptColumnContext {
    return {
      root,
      getProps,
      callbacks,
      companionRole,
      getShowPasteBox: () => showPasteBox,
      setShowPasteBox: (show) => {
        showPasteBox = show;
      },
      getPasteDraft: () => pasteDraft,
      setPasteDraft: (draft) => {
        pasteDraft = draft;
      },
      getKeywordHighlightOn: () => keywordHighlightOn,
      setKeywordHighlightOn: (on) => {
        keywordHighlightOn = on;
      },
      getContentClozeOn: () => contentClozeOn,
      setContentClozeOn: (on) => {
        contentClozeOn = on;
      },
      revealedClozeKeys,
      blindPeekedIds,
      getOpenSoundDrawerSentId: () => openSoundDrawerSentId,
      setOpenSoundDrawerSentId: (id) => {
        openSoundDrawerSentId = id;
      },
      openPhoneticSentIds,
      setTranscriptModeLens: (lens) => {
        transcriptModeLens?.destroy?.();
        transcriptModeLens = lens;
      },
      bindTranscriptRefs: (refs) => {
        syncTranscriptInPlace = refs.syncTranscriptInPlace;
        followHighlightBtnEl = refs.followHighlightBtnEl;
      },
      requestRender: render,
    };
  }

  function patchAnswersInPlace(): void {
    const selectedByQno = new Map<number, string | undefined>();
    let totalQs = 0;
    let totalAnswered = 0;
    const grpCounts = new Map<string, { answered: number; total: number }>();
    for (const g of props.groups) {
      let ga = 0;
      for (const q of g.questions) {
        totalQs++;
        selectedByQno.set(q.number, q.selectedKey);
        if (q.selectedKey) {
          totalAnswered++;
          ga++;
        }
      }
      grpCounts.set(g.id, { answered: ga, total: g.questions.length });
    }

    for (const btn of Array.from(root.querySelectorAll<HTMLElement>('[data-q-no][data-opt-key]'))) {
      const qNo = Number(btn.dataset.qNo);
      const optKey = btn.dataset.optKey ?? '';
      const chosen = selectedByQno.get(qNo) === optKey;
      btn.setAttribute('aria-pressed', String(chosen));
      const elimKey = `${props.paperId}:${qNo}:${optKey}`;
      const eliminated = eliminatedOptions.has(elimKey) && !chosen;
      btn.classList.toggle('ciyu-option-btn--eliminated', eliminated);
      if (btn.getAttribute('role') === 'button') {
        btn.title = eliminated ? '已排除（右键恢复 / 左键选择）' : '左键选择 · 右键划掉排除干扰项';
      }
    }

    if (props.companionRole === 'transcript-only') {
      const submitBtn = root.querySelector<HTMLElement>('[data-ciyu-full-submit]');
      if (submitBtn) submitBtn.textContent = `交卷判分 (${totalAnswered}/${totalQs})`;
      const guardDesc = root.querySelector<HTMLElement>('[data-ciyu-full-guard-desc]');
      if (guardDesc) {
        guardDesc.textContent = `听力原文与译文已自动遮蔽防剧透。当前已作答 ${totalAnswered} / ${totalQs} 题，交卷判分后将立即解锁完整中英对照复盘。`;
      }
      return;
    }

    if (props.fullExamMode) {
      const toggleBtn = root.querySelector<HTMLElement>('[data-ciyu-full-sheet-toggle]');
      if (toggleBtn) {
        toggleBtn.textContent = `答题卡 ${totalAnswered}/${totalQs} ${narrowSheetExpanded ? '▴' : '▾'}`;
      }
      const submitBtn = root.querySelector<HTMLElement>('[data-ciyu-full-submit]');
      if (submitBtn) submitBtn.textContent = `交卷判分 (${totalAnswered}/${totalQs})`;
      const doneText = root.querySelector<HTMLElement>('[data-ciyu-full-done-text]');
      if (doneText) {
        doneText.textContent = `整套听力已播完！当前已作答 ${totalAnswered} / ${totalQs} 题，准备好即可交卷判分。`;
      }
      for (const dot of Array.from(root.querySelectorAll<HTMLElement>('[data-exam-dot-qno]'))) {
        const qNo = Number(dot.dataset.examDotQno);
        const picked = selectedByQno.get(qNo);
        const isAns = Boolean(picked);
        dot.classList.toggle('ciyu-exam-sheet-dot--answered', isAns);
        dot.title = isAns ? `第 ${qNo} 题（已选 ${picked}）` : `第 ${qNo} 题（未作答）`;
      }
      for (const meta of Array.from(root.querySelectorAll<HTMLElement>('[data-ciyu-full-grp-meta]'))) {
        const gid = meta.dataset.ciyuFullGrpMeta ?? '';
        const cnt = grpCounts.get(gid);
        if (!cnt) continue;
        const timeTag = meta.dataset.timeTag ?? '';
        meta.textContent = timeTag ? `${timeTag} · ${cnt.answered}/${cnt.total}` : `${cnt.answered}/${cnt.total}`;
      }
      return;
    }

    const submitAllBtn = root.querySelector<HTMLElement>('[data-ciyu-submit-all]');
    if (submitAllBtn) {
      submitAllBtn.textContent = `交全卷 (${totalAnswered}/${totalQs})`;
    }
    const activeGroup = resolveActiveGroup(props);
    if (activeGroup) {
      const cnt = grpCounts.get(activeGroup.id);
      const grpMeta = root.querySelector<HTMLElement>('[data-ciyu-grp-answered]');
      if (grpMeta && cnt) {
        grpMeta.textContent = `${cnt.answered}/${cnt.total}`;
      }
    }
  }

  function patchPlaybackInPlace(): void {
    root.dataset.playing = String(Boolean(props.playing));
    patchAnswersInPlace();
    const activeGroup = resolveActiveGroup(props);
    const clip = computeClipWindow(props, activeGroup);
    currentClipStart = clip.startSec;
    currentClipDuration = clip.duration;

    if (playerPlayBtnEl) {
      playerPlayBtnEl.title = props.playing ? '暂停（快捷键 Space）' : '播放（快捷键 Space）';
      playerPlayBtnEl.setAttribute('aria-label', props.playing ? '暂停' : '播放');
      playerPlayBtnEl.setAttribute('aria-pressed', String(props.playing));
      playerPlayBtnEl.replaceChildren(createIcon(props.playing ? 'pause-solid' : 'play-solid', 'md'));
      const audioBarRegion = playerPlayBtnEl.closest<HTMLElement>('.ciyu-audio-bar');
      if (audioBarRegion) audioBarRegion.dataset.playing = String(Boolean(props.playing));
    }

    if (playerBarEl && !isScrubbing) {
      const rel = Math.max(0, Math.min(clip.duration, props.currentTimeSec - clip.startSec));
      syncScrubGlide(rel, clip.duration);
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

    // 原地同步窄栏页签与听力原文模式（保留顶栏 DOM 与液态玻璃透镜，杜绝按钮栏跳行与重排闪跳）
    const focusedBeforeModeSync = root.ownerDocument?.activeElement as HTMLElement | null;
    const focusedInModeSeg = Boolean(
      focusedBeforeModeSync &&
      root.contains(focusedBeforeModeSync) &&
      focusedBeforeModeSync.closest?.('.ciyu-listening-mode-seg')
    );
    if (root.dataset.narrowPane !== props.narrowPane) {
      root.dataset.narrowPane = props.narrowPane;
      const narrowSwitchEl = root.querySelector<HTMLElement>('.ciyu-narrow-pane-switch');
      const gridEl = root.querySelector<HTMLElement>('.ciyu-listening-dual-grid');
      if (narrowSwitchEl && gridEl) {
        const narrowOrder: ListeningNarrowPane[] = ['questions', 'en', 'bilingual'];
        syncStudyTabs(narrowSwitchEl, gridEl, narrowOrder.indexOf(props.narrowPane), '精听内容');
      }
    }
    let didSwapTranscriptBody = false;
    if (syncTranscriptInPlace && activeGroup) {
      const scrollHost = findListeningScrollHost(root);
      const stickyHead = root.querySelector<HTMLElement>('.ciyu-transcript-sticky-head');
      const stickyBeforeTop = stickyHead ? stickyHead.getBoundingClientRect().top : null;
      const savedTop = scrollHost ? scrollHost.scrollTop : -1;
      const tsLevel = activeGroup.timestampLevel ?? (activeGroup.hasTimestamps ? 'paragraph' : 'none');
      didSwapTranscriptBody = syncTranscriptInPlace(activeGroup, clip, tsLevel);
      if (didSwapTranscriptBody && scrollHost && savedTop >= 0) {
        if (Math.abs(scrollHost.scrollTop - savedTop) > 0.5) {
          scrollHost.scrollTop = savedTop;
        }
        if (stickyHead && stickyBeforeTop !== null) {
          const stickyDelta = stickyHead.getBoundingClientRect().top - stickyBeforeTop;
          if (Math.abs(stickyDelta) > 0.5) {
            scrollHost.scrollTop = Math.max(0, scrollHost.scrollTop + stickyDelta);
          }
        }
      }
    }
    if (
      focusedInModeSeg &&
      focusedBeforeModeSync &&
      typeof focusedBeforeModeSync.getClientRects === 'function' &&
      focusedBeforeModeSync.getClientRects().length === 0
    ) {
      root
        .querySelector<HTMLElement>('.ciyu-narrow-pane-switch [aria-selected="true"]')
        ?.focus({ preventScroll: true });
    }
    if (didSwapTranscriptBody && !trainingDrawerOpen) {
      const trainingBtn = root.querySelector<HTMLElement>('.ciyu-training-drawer-trigger');
      if (trainingBtn) {
        const notBlind = props.transcriptMode !== 'blind';
        let activePrefCount = 0;
        if (notBlind && contentClozeOn) activePrefCount += 1;
        if (callbacks.onChangeShadowingGap && (props.shadowingGapRatio ?? 0) > 0) activePrefCount += 1;
        if (preReadRemainingSec > 0) activePrefCount += 1;
        trainingBtn.classList.toggle('ciyu-apple-audio-pill--active', activePrefCount > 0);
        const labelSpan = trainingBtn.querySelector<HTMLElement>('[data-ciyu-training-label]');
        if (labelSpan) {
          labelSpan.textContent = activePrefCount > 0 ? `训练 · ${activePrefCount}` : '训练设置';
        }
      }
    }

    // 同步隐藏/显示中文状态而不重建 DOM，并按当前视口内的对话条精确锚定纵向像素位置
    const nextHideZh = String(Boolean(props.hideChineseInBilingual));
    if (root.dataset.hideZh !== nextHideZh) {
      const scrollHost = findListeningScrollHost(root);
      const anchor = captureVisibleSegmentAnchor(scrollHost);
      root.dataset.hideZh = nextHideZh;
      restoreVisibleSegmentAnchor(scrollHost, anchor);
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
      const playBtn = pair.querySelector<HTMLButtonElement>('.ciyu-sent-play-btn:not(.ciyu-sent-tool-btn)');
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
          targetEl.scrollIntoView({ behavior: scrollBehaviorFor(targetEl), block: 'center', inline: 'nearest' });
          lastAutoScrolledSegmentId = scrollKey;
        }
      }
    }
  }

  function render(): void {
    // Rebuilding the transcript replaces its buttons. Return focus only to this view.
    const focused = root.ownerDocument.activeElement;
    const restoreSelector = focused && root.contains(focused)
      ? ['.ciyu-listening-mode-seg', '.ciyu-narrow-pane-switch', '.ciyu-section-tabs']
          .find((name) => focused.closest?.(name))
      : undefined;
    const restoreTab = () => {
      if (!restoreSelector || focused?.isConnected) return;
      const tab = root.querySelector<HTMLElement>(`${restoreSelector} [aria-selected="true"]`);
      if (tab?.getClientRects?.().length) tab.focus({ preventScroll: true });
      else root.querySelector<HTMLElement>('.ciyu-narrow-pane-switch [aria-selected="true"]')?.focus({ preventScroll: true });
    };
    root.dataset.playing = String(Boolean(props.playing));
    scrollRestoreGen++;
    const scrollHost = findListeningScrollHost(root);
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
    syncTranscriptInPlace = null;
    followHighlightBtnEl = null;
    if (!sameContext) lastAutoScrolledSegmentId = null;

    const companionRole = props.companionRole ?? 'full';
    const nextShellSig = companionRole === 'transcript-only' ? '' : shellSignature(props);
    const reuseShell = Boolean(
      nextShellSig &&
      nextShellSig === lastShellSig &&
      sectionNav &&
      sectionNav.isConnected &&
      sectionNav.parentElement === root
    );

    transcriptModeLens?.destroy?.();
    transcriptModeLens = null;
    if (reuseShell && sectionNav) {
      // Keep the live lens and tab buttons. Group controls follow the new section.
      sectionNav.querySelector('.ciyu-group-pills')?.remove();
      while (sectionNav.nextSibling) {
        sectionNav.nextSibling.remove();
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
      sectionNav = null;
      secTabsLens = null;
      root.replaceChildren();
    }
    root.dataset.companionRole = companionRole;
    root.dataset.narrowPane = props.narrowPane;
    root.dataset.hideZh = String(Boolean(props.hideChineseInBilingual));

    const transcriptCtx = buildTranscriptCtx(companionRole);

    // 双屏协作·右侧边栏专属模式
    if (companionRole === 'transcript-only') {
      const renderedTranscript = renderTranscriptOnlyCompanion({
        ...transcriptCtx,
        setClipWindow: (startSec, durationSec) => {
          currentClipStart = startSec;
          currentClipDuration = durationSec;
        },
        trackStickyAudioBarHeight,
        clearScrollCompact: () => {
          scrollCompactCleanup?.();
          scrollCompactCleanup = null;
        },
      });
      restoreTab();
      if (renderedTranscript && savedScrollTop >= 0 && scrollHost) {
        restoreScrollPosition(scrollHost, savedScrollTop, savedAnchor);
      }
      return;
    }

    // 1. 卷首栏 + 算分器 + 加载/错误/全卷模考 + Section 切换（已模块化至 listening/listening-header.ts）
    if (!reuseShell) {
      root.appendChild(
        buildListeningTopbar({
          getProps,
          callbacks,
          getScoreCalcOpen: () => scoreCalcOpen,
          setScoreCalcOpen: (open) => {
            scoreCalcOpen = open;
          },
          scoreCalcWrongs,
          openRingsDirect,
          onRequestRemoveAudioOffline: () => {
            confirmingRemoveAudio = true;
            render();
          },
          requestRender: render,
        })
      );

      if (confirmingRemoveAudio && props.audioDownloadStatus === 'saved' && callbacks.onRemoveAudioOffline) {
        const removeBar = el('div', 'ciyu-confirm-bar');
        removeBar.setAttribute('role', 'alert');
        removeBar.appendChild(
          el(
            'span',
            'ciyu-confirm-bar-text',
            `确认卸载「${props.paperTitle}」的本地离线 MP3 音频？（卸载后释放空间并自动切回在线播放）`
          )
        );
        const removeActs = el('div', 'ciyu-confirm-bar-actions');
        const cancelRm = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
        cancelRm.type = 'button';
        cancelRm.addEventListener('click', () => {
          confirmingRemoveAudio = false;
          render();
        });
        const confirmRm = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', '确认卸载');
        confirmRm.type = 'button';
        confirmRm.addEventListener('click', () => {
          confirmingRemoveAudio = false;
          callbacks.onRemoveAudioOffline?.(props.paperId);
          render();
        });
        removeActs.append(cancelRm, confirmRm);
        removeBar.appendChild(removeActs);
        root.appendChild(removeBar);
      }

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

      // 1.5 完整听一遍（考场模考）专属工作台（已模块化至 listening/listening-full-exam.ts）
      if (props.fullExamMode) {
        renderFullExamWorkspace({
          root,
          props,
          getProps,
          callbacks,
          scoreCalcWrongs,
          eliminatedOptions,
          narrowSheetExpanded,
          setNarrowSheetExpanded: (v) => {
            narrowSheetExpanded = v;
          },
          setClipWindow: (startSec, durationSec) => {
            currentClipStart = startSec;
            currentClipDuration = durationSec;
          },
          bindPlayerRefs,
          bindFullExamHudRefs: (refs) => {
            fullExamPhaseEl = refs.phaseEl;
            fullExamSkipIntroBtnEl = refs.skipIntroBtnEl;
            fullExamLocateBtnEl = refs.locateBtnEl;
          },
          applyScrubVisual,
          attachInteractiveScrubber,
          trackStickyAudioBarHeight,
          attachCompactOnScroll,
          openRingsDirect,
        });
        if (savedScrollTop >= 0 && scrollHost) {
          restoreScrollPosition(scrollHost, savedScrollTop);
        }
        if (playerBarEl && !isScrubbing) {
          const fullRel = Math.max(0, Math.min(currentClipDuration, props.currentTimeSec - currentClipStart));
          syncScrubGlide(fullRel, currentClipDuration);
        }
        return;
      }
      delete root.dataset.fullExam;

      // 2. Section A / B / C 切换
      const builtTabs = buildSectionTabs(getProps, callbacks);
      sectionNav = el('div', 'ciyu-section-nav');
      sectionNav.appendChild(builtTabs.element);
      secTabsLens = builtTabs.lens;
      root.appendChild(sectionNav);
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
        if (clipTag && !grpChecked) {
          // The single-group desktop layout already shows the range in the section tab.
          pill.title = `${grp.title} · ${clipTag}`;
          pill.setAttribute('aria-label', pill.title);
        }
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
      (sectionNav ?? root).appendChild(groupRow);
    }

    const clip = computeClipWindow(props, activeGroup);
    currentClipStart = clip.startSec;
    currentClipDuration = clip.duration;
    const tsLevel = activeGroup?.timestampLevel ?? (activeGroup?.hasTimestamps ? 'paragraph' : 'none');
    const hasAnyTimestamp = tsLevel !== 'none' || clip.hasGroupClip;

    // 3. 在线/离线音频播放器（已模块化至 listening/listening-player-bar.ts）
    renderListeningPlayerSection({
      root,
      getProps,
      callbacks,
      activeGroup,
      clip,
      tsLevel,
      hasAnyTimestamp,
      getShowAudioHelp: () => showAudioHelp,
      setShowAudioHelp: (show) => {
        showAudioHelp = show;
      },
      getKeywordHighlightOn: () => keywordHighlightOn,
      setKeywordHighlightOn: (on) => {
        keywordHighlightOn = on;
      },
      getContentClozeOn: () => contentClozeOn,
      setContentClozeOn: (on) => {
        contentClozeOn = on;
      },
      clearRevealedClozeKeys: () => {
        revealedClozeKeys.clear();
      },
      getTrainingDrawerOpen: () => trainingDrawerOpen,
      setTrainingDrawerOpen: (open) => {
        trainingDrawerOpen = open;
      },
      getPreReadRemainingSec: () => preReadRemainingSec,
      startPreReadCountdown,
      stopPreReadCountdown,
      bindPreReadTimerEl: (timerEl) => {
        preReadTimerEl = timerEl;
      },
      bindPlayerRefs,
      applyScrubVisual,
      attachInteractiveScrubber,
      syncScrubGlide,
      attachCompactOnScroll,
      trackStickyAudioBarHeight,
      requestRender: render,
    });

    if (!props.transcriptVerified) {
      const warnBar = el('div', 'ciyu-banner ciyu-banner--warn');
      warnBar.appendChild(
        el('span', undefined, '提示：当前听力文稿来源待人工核对，标点与说话者划分请结合原卷参考。')
      );
      root.appendChild(warnBar);
    }

    const grid = el('div', 'ciyu-listening-dual-grid');
    const sections = sectionNav?.querySelector<HTMLElement>('.ciyu-section-tabs');
    if (sections) {
      const index = getSectionMeta(props.examLevel).findIndex((item) => item.id === props.activeSection);
      syncStudyTabs(sections, grid, index, '听力章节');
    }
    if (!activeGroup) {
      root.appendChild(grid);
      restoreTab();
      return;
    }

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
          if (nt.id !== 'questions' && props.transcriptMode !== nt.id) {
            callbacks.onChangeTranscriptMode?.(nt.id);
          }
        });
        narrowSwitch.appendChild(btn);
      }
      syncStudyTabs(narrowSwitch, grid, narrowTabs.findIndex((t) => t.id === props.narrowPane), '精听内容');
      root.appendChild(narrowSwitch);
    }

    // 5. 主体双栏（左栏：listening-questions.ts，右栏：listening-transcript.ts）
    const questionCol = buildQuestionsColumn({
      root,
      getProps,
      callbacks,
      activeGroup,
      checkedIds,
      fullSubmitted,
      eliminatedOptions,
      getArmedResetKey: () => armedResetKey,
      armListeningReset,
      clearListeningReset,
      findScrollHost: () => findListeningScrollHost(root),
    });

    if (companionRole === 'questions-only') {
      grid.append(questionCol);
    } else {
      grid.append(questionCol, buildTranscriptColumn(transcriptCtx, activeGroup, clip, tsLevel));
    }
    root.appendChild(grid);
    restoreTab();

    if (savedScrollTop >= 0 && scrollHost) {
      restoreScrollPosition(scrollHost, savedScrollTop, savedAnchor);
    }
  }

  // 精听键盘快捷流（捕获阶段 + 防双视图重复触发 + 防按钮 keyup 二次点击）：
  // Space 播放/暂停，← / → 快退/快进 5 秒，R 重听当前题组
  const onListeningKeydown = (e: KeyboardEvent) => {
    if (props.companionRole === 'transcript-only') return;
    if (isImeComposing(e) || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!root.isConnected || root.hidden) return;
    if (props.groups.length === 0) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const doc = root.ownerDocument;
    if (hasBlockingOverlay(doc)) return;
    const activeEl = doc?.activeElement as HTMLElement | null;
    if (isEditableTarget(activeEl)) return;
    if (!isFocusInScope(root, activeEl, { allowBodyFallback: true })) return;
    // Capture must not preempt native controls or widgets with their own key model.
    if (activeEl?.closest?.('button,a[href],input,select,textarea,summary,[role="button"],[role="tab"],[role="slider"],[role="listbox"],[role="menu"],[role="radiogroup"]')) return;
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
  let boundKeyDoc = resolveTargetDocument(root);
  const syncKeyDocListener = () => {
    const nextDoc = resolveTargetDocument(root);
    if (nextDoc !== boundKeyDoc) {
      boundKeyDoc.removeEventListener('keydown', onListeningKeydown, true);
      boundKeyDoc = nextDoc;
      boundKeyDoc.addEventListener('keydown', onListeningKeydown, true);
    }
  };
  boundKeyDoc.addEventListener('keydown', onListeningKeydown, true);

  render();

  return {
    element: root,
    syncDocument() {
      syncKeyDocListener();
    },
    update(nextProps) {
      syncKeyDocListener();
      if (nextProps.playing && preReadRemainingSec > 0) {
        stopPreReadCountdown(false);
      }
      if (nextProps.activeGroupId !== props.activeGroupId || nextProps.paperId !== props.paperId) {
        stopPreReadCountdown(false);
        revealedClozeKeys.clear();
        blindPeekedIds.clear();
        openSoundDrawerSentId = null;
        openPhoneticSentIds.clear();
        clearListeningReset();
        confirmingRemoveAudio = false;
      } else if (nextProps.audioDownloadStatus !== 'saved') {
        confirmingRemoveAudio = false;
      }
      props = nextProps;
      const nextSig = structureSignature(props);
      const canPatchTranscript =
        props.fullExamMode ||
        props.companionRole === 'questions-only' ||
        syncTranscriptInPlace !== null;
      if (
        nextSig === lastStructureSig &&
        canPatchTranscript &&
        (playerBarEl?.isConnected ||
          props.companionRole === 'transcript-only' ||
          Boolean(root.querySelector('.ciyu-question-list')))
      ) {
        patchPlaybackInPlace();
        return;
      }
      render();
    },
    destroy() {
      scrollRestoreGen++;
      cancelActiveScrub();
      clearListeningReset();
      scrollCompactCleanup?.();
      scrollCompactCleanup = null;
      stopPreReadCountdown(false);
      boundKeyDoc.removeEventListener('keydown', onListeningKeydown, true);
      secTabsLens?.destroy?.();
      secTabsLens = null;
      transcriptModeLens?.destroy?.();
      transcriptModeLens = null;
      syncTranscriptInPlace = null;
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
