import { el, applyCssProps, readVaultStorage, scheduleFrame, scrollBehaviorFor } from '../dom';
import { createIcon } from '../icons';
import {
  hasBlockingOverlay,
  isEditableTarget,
  isImeComposing,
} from '../keyboard';
import { openListeningRingsModal } from './ListeningRingsModal';
import { formatClock } from './exam/exam-helpers';
import {
  buildMistakeActionControl,
  buildChoiceQuestionItem,
  type MistakeActionParams,
} from './exam/exam-choice-card';
import { renderExamIndexView } from './exam/exam-index-view';
import {
  renderPaperHeaderAndToc,
  type PendingGradeConfirm,
} from './exam/exam-paper-header';
import {
  buildBankedClozeSection,
  type BankedClozeState,
} from './exam/exam-banked-cloze';
import {
  buildWritingSection,
  buildMatchingSection,
  buildCarefulReadingSection,
  buildTranslationSection,
  buildAnswersSection,
  type ReadingWritingContext,
} from './exam/exam-reading-writing';
import type {
  ExamChoiceQuestion,
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  MistakeQuestionType,
  UIComponentHandle,
} from '../types';

/**
 * 二、真题索引与忠实原卷阅读做题（ExamWorkspaceView）
 * - 真题索引：展示库内可点击真题索引、状态筛选、直达试卷与精听；
 * - 忠实原卷：严格保留写作 → 听力（内置在线播放器 + 独立下载全文/音频） → 选词填空（原空号 + 词库）
 *   → 段落匹配（段落字母 A–I） → 仔细阅读（题随文后） → 翻译 → 默认折叠参考答案/解析/译文；
 * - 每道题分配稳定 Obsidian 块 ID（#^blockId），附低干扰「加入错题 / 查看错题记录」双向段落跳转。
 */
export function createExamWorkspaceView(
  initialProps: ExamWorkspaceProps,
  callbacks: ExamWorkspaceCallbacks = {}
): UIComponentHandle<ExamWorkspaceProps> {
  let props = initialProps;
  let lastScrolledBlockId: string | null = null;
  let pendingJumpSection: ExamPaperSectionId | null =
    initialProps.mode === 'paper' && initialProps.activeSection && initialProps.activeSection !== 'writing'
      ? initialProps.activeSection
      : null;
  let closeRingsModal: (() => void) | null = null;
  const eliminatedOptions = new Set<string>();
  // 选词填空（Banked Cloze）交互工作台状态
  const bankedState: BankedClozeState = {
    bankedStudyMode: false,
    bankedBankSide: readVaultStorage('ciyu-bc-bank-side') === 'left' ? 'left' : 'right',
    activeBankedNo: null,
    bankedPosFilter: 'all',
    peekedBankWordKey: null,
    eliminatedBankWords: new Set<string>(),
    bankedCollectOpen: false,
    bankedCollectSelected: new Set<string>(),
    bankedMistakesExpanded: null,
  };
  let lastActivePaperId: string | null = initialProps.activePaper?.paperId ?? null;

  // 防误清空（二次轻触确认）& 漏题判分确认条 & 匹配/仔细阅读单栏键盘流状态
  let armedResetKey: string | null = null;
  let armedResetTimer: number | null = null;
  let pendingGradeConfirm: PendingGradeConfirm | null = null;
  let focusedStandaloneQNo: number | null = null;

  function armResetConfirm(key: string): void {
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

  function clearArmedReset(): void {
    if (armedResetTimer !== null) {
      window.clearTimeout(armedResetTimer);
      armedResetTimer = null;
    }
    armedResetKey = null;
  }

  function scrollToQuestionNumber(qNo: number): void {
    if (!props.activePaper) return;
    const blockId = `cet6-${props.activePaper.paperId}-q${qNo}`;
    let target = host.querySelector<HTMLElement>(`[data-block-id="${blockId}"]`);
    if (!target) {
      target = host.querySelector<HTMLElement>(`[data-blank-no="${qNo}"]`);
    }
    if (target) {
      target.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'center' });
      target.classList.add('ciyu-block-highlight');
      scheduleTimer(() => target?.classList.remove('ciyu-block-highlight'), 1600);
    }
  }

  // 原卷内嵌听力播放器实时 DOM 引用（支持可拖动进度条 + 0.05ms 原地刷新 + 120Hz 视觉丝滑插值动画）
  let embedScrubActive = false;
  let embedScrubCleanup: (() => void) | null = null;
  let embedGlideRaf: number | null = null;
  let embedGlideRafWin: Window | null = null;
  let embedGlideBaseSec = 0;
  let embedGlideBasePerf = 0;
  let embedGlideDurSec = 1500;
  let embedGlideRate = 1;
  let embedLastPaintedSec = -1;
  let embedLastPaintedSecInt = -1;
  let embedAudioBarEl: HTMLElement | null = null;
  let embedPlayBtnEl: HTMLButtonElement | null = null;
  let embedBarEl: HTMLElement | null = null;
  let embedFillEl: HTMLElement | null = null;
  let embedThumbEl: HTMLElement | null = null;
  let embedCurTimeEl: HTMLElement | null = null;
  let embedDurTimeEl: HTMLElement | null = null;
  let embedDurationSec = 1500;

  function stopEmbedScrubGlide(): void {
    if (embedGlideRaf !== null) {
      const win = embedGlideRafWin ?? embedBarEl?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      win?.cancelAnimationFrame?.(embedGlideRaf);
      embedGlideRaf = null;
      embedGlideRafWin = null;
    }
  }

  function cancelEmbedScrub(): void {
    stopEmbedScrubGlide();
    embedLastPaintedSec = -1;
    embedLastPaintedSecInt = -1;
    embedScrubActive = false;
    embedScrubCleanup?.();
    embedScrubCleanup = null;
  }

  function paintEmbedScrubFrame(curSec: number, totSec: number, syncAria: boolean): void {
    const safeDur = Math.max(1, totSec || 1);
    const clamped = Math.max(0, Math.min(safeDur, curSec || 0));
    const pct = `${((clamped / safeDur) * 100).toFixed(3)}%`;
    if (embedFillEl) applyCssProps(embedFillEl, { width: pct });
    if (embedThumbEl) applyCssProps(embedThumbEl, { left: pct });
    embedLastPaintedSec = clamped;
    const secInt = Math.floor(clamped);
    if (syncAria || secInt !== embedLastPaintedSecInt) {
      embedLastPaintedSecInt = secInt;
      if (embedBarEl) {
        embedBarEl.setAttribute('aria-valuemax', String(Math.round(safeDur)));
        embedBarEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
      }
      if (embedCurTimeEl) embedCurTimeEl.textContent = formatClock(clamped);
      if (embedDurTimeEl) embedDurTimeEl.textContent = totSec > 0 ? formatClock(totSec) : '--:--';
    }
  }

  function applyEmbedScrubVisual(curSec: number, totSec: number): void {
    paintEmbedScrubFrame(curSec, totSec, true);
  }

  function syncEmbedScrubGlide(curSec: number, totSec: number, playing: boolean, rate = 1): void {
    const safeDur = Math.max(1, totSec || embedDurationSec || 1);
    const clamped = Math.max(0, Math.min(safeDur, curSec || 0));
    const safeRate = Math.max(0.25, Math.min(3, rate || 1));
    const win = embedBarEl?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    // P2-03: 节点跨窗口迁移时先取消旧窗口 rAF 并按当前宿主窗口时钟重置插值基准
    if (embedGlideRaf !== null && embedGlideRafWin !== win) {
      stopEmbedScrubGlide();
    }
    const nowPerf =
      typeof win?.performance?.now === 'function'
        ? win.performance.now()
        : (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const continuousForward =
      embedGlideRaf !== null &&
      embedGlideRafWin === win &&
      embedLastPaintedSec >= 0 &&
      embedLastPaintedSec > clamped &&
      embedLastPaintedSec - clamped < 0.35;
    embedGlideBaseSec = continuousForward ? Math.min(safeDur, embedLastPaintedSec) : clamped;
    embedGlideBasePerf = nowPerf;
    embedGlideDurSec = safeDur;
    embedGlideRate = safeRate;

    if (!continuousForward) {
      paintEmbedScrubFrame(clamped, totSec, true);
    }

    const isEmbedVisible = (requireConnected = true): boolean => {
      if (!embedBarEl || root.hidden) return false;
      if (requireConnected && (!root.isConnected || !embedBarEl.isConnected)) return false;
      if (embedBarEl.closest?.('[hidden]')) return false;
      if (embedBarEl.ownerDocument?.hidden) return false;
      if (requireConnected) {
        const rect = embedBarEl.getBoundingClientRect?.();
        if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
      }
      return true;
    };

    const shouldGlide = Boolean(
      playing &&
      !embedScrubActive &&
      isEmbedVisible(false) &&
      embedGlideBaseSec < safeDur
    );
    if (!shouldGlide) {
      stopEmbedScrubGlide();
      return;
    }
    if (embedGlideRaf !== null) return;
    if (!win?.requestAnimationFrame) return;

    const tick = (frameNow: number) => {
      embedGlideRaf = null;
      const liveWin = embedBarEl?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      if (liveWin !== win) {
        embedGlideRafWin = null;
        return;
      }
      const liveListening = props.activePaper?.listening;
      if (!liveListening?.playing || embedScrubActive || !isEmbedVisible(true)) {
        embedGlideRafWin = null;
        return;
      }
      const tickNow =
        typeof frameNow === 'number' && Number.isFinite(frameNow)
          ? frameNow
          : (typeof win.performance?.now === 'function' ? win.performance.now() : Date.now());
      const elapsedSec = Math.max(0, (tickNow - embedGlideBasePerf) / 1000) * embedGlideRate;
      const maxGlideSec = 0.85 * embedGlideRate;
      const cappedElapsed = Math.min(elapsedSec, maxGlideSec);
      const nextSec = Math.max(0, Math.min(embedGlideDurSec, embedGlideBaseSec + cappedElapsed));
      paintEmbedScrubFrame(nextSec, liveListening.durationSec ?? totSec, false);
      // 达到 0.85s 插值上限（数值不再变化）即停止申请下一帧，待下次 timeupdate 再平滑续帧
      if (nextSec < embedGlideDurSec && elapsedSec < maxGlideSec) {
        embedGlideRafWin = win;
        embedGlideRaf = win.requestAnimationFrame(tick);
      } else {
        embedGlideRafWin = null;
      }
    };
    embedGlideRafWin = win;
    embedGlideRaf = win.requestAnimationFrame(tick);
  }

  function patchEmbeddedAudioInPlace(): void {
    const listening = props.activePaper?.listening;
    if (!listening) return;
    const playing = Boolean(listening.playing);
    const curSec = listening.currentTimeSec ?? 0;
    const totSec = listening.durationSec ?? 0;
    embedDurationSec = totSec > 0 ? totSec : 1500;
    if (embedAudioBarEl) embedAudioBarEl.dataset.playing = String(playing);
    if (embedPlayBtnEl) {
      embedPlayBtnEl.title = playing ? '暂停听力' : '播放听力';
      embedPlayBtnEl.setAttribute('aria-label', playing ? '暂停听力' : '播放听力');
      embedPlayBtnEl.setAttribute('aria-pressed', String(playing));
      embedPlayBtnEl.replaceChildren(createIcon(playing ? 'pause-solid' : 'play-solid', 'md'));
    }
    if (embedBarEl && !embedScrubActive) {
      syncEmbedScrubGlide(curSec, totSec, playing, listening.playbackRate ?? 1);
    }
  }

  const disposableTimers = new Set<number>();
  let scrollSpyCleanup: (() => void) | null = null;
  let tocLensCleanup: (() => void) | null = null;
  let scrollSpyPausedUntil = 0;

  function scheduleTimer(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      disposableTimers.delete(id);
      fn();
    }, ms);
    disposableTimers.add(id);
    return id;
  }

  function clearAllTimers(): void {
    for (const id of disposableTimers) window.clearTimeout(id);
    disposableTimers.clear();
  }

  function findPaperScroller(elRef: HTMLElement): HTMLElement | null {
    let scroller: HTMLElement | null = elRef.closest<HTMLElement>(
      '.ciyu-wide-study-body, .ciyu-sidebar-body'
    );
    if (scroller && scroller.scrollHeight <= scroller.clientHeight + 4 && scroller.scrollTop <= 0) {
      scroller = null;
    }
    if (!scroller) {
      const win = elRef.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      let cur = elRef.parentElement;
      while (cur) {
        const oy = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(cur).overflowY : '';
        if (
          (oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
          (cur.scrollHeight > cur.clientHeight + 4 || cur.scrollTop > 0)
        ) {
          scroller = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }
    return scroller;
  }

  function scrollToPaperSection(sectionId: ExamPaperSectionId): void {
    const target = host.querySelector<HTMLElement>(`[data-paper-section="${sectionId}"]`);
    if (!target) return;
    scrollSpyPausedUntil = Date.now() + 520;
    // 定位真实可滚动的外层容器（宽屏主阅读区、右侧栏或预览主容器），避开吸顶目录栏遮挡标题
    const scroller = findPaperScroller(target);
    const tocEl =
      host.querySelector<HTMLElement>('.ciyu-paper-jumper-wrap') ??
      host.querySelector<HTMLElement>('.ciyu-paper-jumper');
    const stickyOffset = tocEl ? Math.ceil(tocEl.getBoundingClientRect().height) + 8 : 56;
    if (scroller) {
      const computeNextTop = () => {
        const sRect = scroller.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        return Math.max(0, scroller.scrollTop + (tRect.top - sRect.top) - stickyOffset);
      };
      const targetTop = computeNextTop();
      const distance = Math.abs(targetTop - scroller.scrollTop);
      // 跨越大段直接精准到位；短距离也严格遵守系统与插件的减弱动态偏好
      const jumpBehavior = distance > 1200 ? 'auto' : scrollBehaviorFor(target);
      scroller.scrollTo?.({
        top: targetTop,
        behavior: jumpBehavior,
      });
      // 滚停后二次校准，保证标题紧贴吸顶目录正下方
      scheduleTimer(() => {
        if (!target.isConnected || !scroller?.isConnected) return;
        const sRect = scroller.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        const drift = tRect.top - sRect.top - stickyOffset;
        if (Math.abs(drift) > 8) {
          scroller.scrollTo?.({
            top: Math.max(0, scroller.scrollTop + drift),
            behavior: 'auto',
          });
        }
      }, distance > 1200 ? 60 : 280);
    } else {
      target.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'start' });
    }
  }

  function emitPaperFocusSync(
    section: ExamPaperSectionId,
    extra?: { carefulPassageIdx?: number; matchLetter?: string; blankNo?: number }
  ): void {
    if (props.dualPaneRole !== 'passage' || !props.activePaper) return;
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') {
      return;
    }
    window.dispatchEvent(
      new CustomEvent('ciyu:paper-focus-sync', {
        detail: {
          paperId: props.activePaper.paperId,
          section,
          ...extra,
        },
      })
    );
  }

  function scrollToAnchorElement(section: string, anchorKey?: string, onlyIfOutOfView = false): void {
    scrollSpyPausedUntil = Date.now() + 650;
    let target: HTMLElement | null = null;
    if (section === 'matching' && anchorKey) {
      target = host.querySelector<HTMLElement>(`[data-match-letter="${anchorKey}"]`);
    } else if (section === 'careful' && anchorKey !== undefined) {
      target = host.querySelector<HTMLElement>(`[data-careful-passage="${anchorKey}"]`);
    } else if (section === 'banked' && anchorKey) {
      target = host.querySelector<HTMLElement>(`[data-blank-no="${anchorKey}"]`);
    } else if (section === 'listening' && anchorKey && props.activePaper) {
      target = host.querySelector<HTMLElement>(
        `[data-block-id="cet6-${props.activePaper.paperId}-q${anchorKey}"]`
      );
    }
    if (!target) {
      if (!onlyIfOutOfView) {
        scrollToPaperSection(section as ExamPaperSectionId);
      }
      return;
    }
    if (onlyIfOutOfView) {
      const scroller = findPaperScroller(target);
      const sRect = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const tRect = target.getBoundingClientRect();
      if (tRect.top >= sRect.top + 56 && tRect.bottom <= sRect.bottom - 24) {
        return;
      }
    }
    target.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'center' });
    target.classList.add('ciyu-block-highlight');
    scheduleTimer(() => target?.classList.remove('ciyu-block-highlight'), 1400);
  }

  const onAnchorEvent = (ev: Event) => {
    if (props.dualPaneRole !== 'passage' || props.mode !== 'paper') return;
    const detail = (
      ev as CustomEvent<{ section?: string; anchorKey?: string; onlyIfOutOfView?: boolean }>
    ).detail;
    if (!detail?.section) return;
    scrollToAnchorElement(detail.section, detail.anchorKey, Boolean(detail.onlyIfOutOfView));
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('ciyu:scroll-paper-anchor', onAnchorEvent);
  }

  const root = el('section', 'ciyu-exam-workspace');

  const searchCapsule = el('div', 'ciyu-glass ciyu-search-capsule ciyu-bank-search-capsule');
  searchCapsule.setAttribute('role', 'search');
  const sIcon = createIcon('search', 'sm');
  sIcon.classList.add('ciyu-search-icon');
  const searchInput = el('input', 'ciyu-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = '按年份、月份或套卷筛选…';
  searchInput.setAttribute('aria-label', '按年份、月份或套卷筛选真题');
  const searchClearBtn = el('button', 'ciyu-icon-btn');
  searchClearBtn.type = 'button';
  searchClearBtn.title = '清空筛选';
  searchClearBtn.setAttribute('aria-label', '清空筛选');
  searchClearBtn.hidden = !(initialProps.searchQuery ?? '').trim();
  searchClearBtn.appendChild(createIcon('x', 'sm'));
  let indexSearchTimer: number | null = null;
  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    searchClearBtn.hidden = !val.trim();
    if (indexSearchTimer !== null) window.clearTimeout(indexSearchTimer);
    indexSearchTimer = window.setTimeout(() => {
      indexSearchTimer = null;
      callbacks.onSearchChange?.(val);
    }, 120);
  });
  searchClearBtn.addEventListener('click', () => {
    if (indexSearchTimer !== null) {
      window.clearTimeout(indexSearchTimer);
      indexSearchTimer = null;
    }
    searchInput.value = '';
    searchClearBtn.hidden = true;
    callbacks.onSearchChange?.('');
    searchInput.focus();
  });
  searchCapsule.append(sIcon, searchInput, searchClearBtn);

  const host = el('div', 'ciyu-exam-workspace');
  root.appendChild(host);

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
    callbacks.onLookupSelection?.(text, contextText, rect);
  });

  /** 渲染每题右上角低干扰「加入错题」或「查看错题记录（双向块跳转）」 */
  function createMistakeActionControl(params: MistakeActionParams): HTMLElement {
    return buildMistakeActionControl({ props, callbacks }, params);
  }

  function renderChoiceQuestion(
    paperId: string,
    q: ExamChoiceQuestion,
    qType: MistakeQuestionType,
    twoColOptions = false
  ): HTMLLIElement {
    return buildChoiceQuestionItem({ root, props, callbacks, eliminatedOptions }, paperId, q, qType, twoColOptions);
  }

  let indexFilterLensCleanup: (() => void) | null = null;

  function renderIndex(): void {
    indexFilterLensCleanup?.();
    indexFilterLensCleanup = null;
    searchClearBtn.hidden = !(props.searchQuery ?? '').trim();
    renderExamIndexView({
      root,
      host,
      props,
      callbacks,
      searchCapsule,
      searchInput,
      registerFilterLens: (lens) => {
        indexFilterLensCleanup?.();
        indexFilterLensCleanup = () => lens.destroy?.();
      },
    });
  }

  function buildListeningSection(): HTMLElement {
    const paper = props.activePaper!;
    const listeningSec = el('section', 'ciyu-surface ciyu-paper-section');
    listeningSec.dataset.paperSection = 'listening';

    const lHead = el('div', 'ciyu-session-head');
    lHead.appendChild(el('h4', undefined, 'Part II · Listening Comprehension'));

    const lActions = el('div', 'ciyu-toolbar-actions');
    const allListeningQs = paper.listening.groups.flatMap((g) => g.questions);
    if (callbacks.onToggleGroupTranslations && allListeningQs.length > 0) {
      const qTransMap = props.questionTranslations ?? {};
      const visibleCount = allListeningQs.filter(
        (q) => qTransMap[q.blockId]?.status === 'ready' && qTransMap[q.blockId]?.visible
      ).length;
      const anyLoading = allListeningQs.some(
        (q) => qTransMap[q.blockId]?.status === 'loading'
      );
      const allVisible = visibleCount === allListeningQs.length;
      const partialVisible = visibleCount > 0 && !allVisible;
      const allTransBtn = el(
        'button',
        allVisible
          ? 'ciyu-translate-chip ciyu-translate-chip--active ciyu-translate-chip--group'
          : partialVisible
            ? 'ciyu-translate-chip ciyu-translate-chip--partial ciyu-translate-chip--group'
            : 'ciyu-translate-chip ciyu-translate-chip--group'
      );
      allTransBtn.type = 'button';
      allTransBtn.disabled = anyLoading;
      allTransBtn.setAttribute('aria-pressed', String(allVisible));
      allTransBtn.title = allVisible
        ? '一键隐藏全部听力题译文'
        : '一键展开全部听力题内置中文译文（可随时隐藏）';
      allTransBtn.append(
        createIcon('languages', 'sm'),
        el(
          'span',
          undefined,
          anyLoading
            ? '翻译中…'
            : allVisible
              ? '隐藏译文'
              : partialVisible
                ? `译文 ${visibleCount}/${allListeningQs.length}`
                : '题目译文'
        )
      );
      allTransBtn.addEventListener('click', () =>
        callbacks.onToggleGroupTranslations?.(allListeningQs, !allVisible)
      );
      lActions.appendChild(allTransBtn);
    }
    const dlTextBtn = el(
      'button',
      paper.listening.transcriptSaved || paper.transcriptNotePath
        ? 'ciyu-mini-btn ciyu-mini-btn--accent'
        : 'ciyu-mini-btn'
    );
    dlTextBtn.type = 'button';
    dlTextBtn.append(
      createIcon(paper.transcriptNotePath ? 'file-text' : paper.listening.transcriptSaved ? 'check' : 'download', 'sm'),
      el('span', undefined, paper.transcriptNotePath ? '全文笔记' : paper.listening.transcriptSaved ? '已存全文' : '下载全文')
    );
    dlTextBtn.addEventListener('click', () => {
      if (paper.transcriptNotePath) {
        callbacks.onOpenLocalNote?.(paper.transcriptNotePath);
      } else {
        callbacks.onDownloadTranscriptMarkdown?.(paper.paperId);
      }
    });

    if (paper.sharedListeningNotePath && !paper.transcriptNotePath) {
      const sharedBtn = el('button', 'ciyu-mini-btn');
      sharedBtn.type = 'button';
      sharedBtn.title = `共用同考次听力原文：${paper.sharedListeningNotePath}`;
      sharedBtn.append(createIcon('link', 'sm'), el('span', undefined, '共用原文'));
      sharedBtn.addEventListener('click', () =>
        callbacks.onOpenLocalNote?.(paper.sharedListeningNotePath!)
      );
      lActions.appendChild(sharedBtn);
    }

    const dlAudioBtn = el(
      'button',
      paper.listening.audioSaved ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn'
    );
    dlAudioBtn.type = 'button';
    dlAudioBtn.append(
      createIcon(paper.listening.audioSaved ? 'check' : 'download', 'sm'),
      el('span', undefined, paper.listening.audioSaved ? '音频已离线' : '下载音频')
    );
    dlAudioBtn.addEventListener('click', () =>
      callbacks.onDownloadAudioOffline?.(paper.paperId)
    );

    lActions.append(dlTextBtn, dlAudioBtn);
    lHead.appendChild(lActions);
    listeningSec.appendChild(lHead);

    // 内嵌苹果轻量化双排播放栏（可拖动进度条 + 原地 0.05ms 更新 + 一键完整听一遍）
    const embedPlayer = el('div', 'ciyu-paper-audio-bar');
    embedPlayer.dataset.playing = String(Boolean(paper.listening.playing));
    embedAudioBarEl = embedPlayer;
    const pTop = el('div', 'ciyu-paper-audio-top');

    const transport = el('div', 'ciyu-paper-audio-controls');
    const backStepBtn = el('button', 'ciyu-paper-audio-step');
    backStepBtn.type = 'button';
    backStepBtn.title = '后退 5 秒';
    backStepBtn.setAttribute('aria-label', '后退 5 秒');
    backStepBtn.appendChild(createIcon('rewind-solid', 'sm'));
    backStepBtn.addEventListener('click', () => callbacks.onStepEmbeddedAudio?.(-5));

    const playBtn = el('button', 'ciyu-paper-audio-play');
    playBtn.type = 'button';
    playBtn.title = paper.listening.playing ? '暂停听力' : '播放听力';
    playBtn.setAttribute('aria-label', paper.listening.playing ? '暂停听力' : '播放听力');
    playBtn.setAttribute('aria-pressed', String(Boolean(paper.listening.playing)));
    playBtn.appendChild(createIcon(paper.listening.playing ? 'pause-solid' : 'play-solid', 'md'));
    playBtn.addEventListener('click', () => callbacks.onToggleEmbeddedPlay?.());
    embedPlayBtnEl = playBtn;

    const fwdStepBtn = el('button', 'ciyu-paper-audio-step');
    fwdStepBtn.type = 'button';
    fwdStepBtn.title = '前进 5 秒';
    fwdStepBtn.setAttribute('aria-label', '前进 5 秒');
    fwdStepBtn.appendChild(createIcon('fast-forward-solid', 'sm'));
    fwdStepBtn.addEventListener('click', () => callbacks.onStepEmbeddedAudio?.(5));
    transport.append(backStepBtn, playBtn, fwdStepBtn);

    const curSec = paper.listening.currentTimeSec ?? 0;
    const totSec = paper.listening.durationSec ?? 0;
    embedDurationSec = totSec > 0 ? totSec : 1500;
    const scrub = el('div', 'ciyu-paper-audio-scrub');
    const bar = el('div', 'ciyu-scrubber-bar ciyu-paper-scrubber-bar');
    bar.setAttribute('role', 'slider');
    bar.setAttribute('aria-label', '听力音频进度条');
    bar.setAttribute('aria-orientation', 'horizontal');
    bar.tabIndex = 0;
    bar.setAttribute('aria-valuemin', '0');
    const track = el('div', 'ciyu-scrubber-track');
    const fill = el('div', 'ciyu-scrubber-fill');
    const thumb = el('div', 'ciyu-scrubber-thumb');
    track.appendChild(fill);
    bar.append(track, thumb);

    const curTimeSpan = el('span', undefined, formatClock(curSec));
    const durTimeSpan = el('span', undefined, totSec > 0 ? formatClock(totSec) : '--:--');
    embedBarEl = bar;
    embedFillEl = fill;
    embedThumbEl = thumb;
    embedCurTimeEl = curTimeSpan;
    embedDurTimeEl = durTimeSpan;
    applyEmbedScrubVisual(curSec, totSec);
    syncEmbedScrubGlide(curSec, totSec, Boolean(paper.listening.playing), paper.listening.playbackRate ?? 1);

    const secFromClientX = (clientX: number): number => {
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * embedDurationSec;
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
      cancelEmbedScrub();
      embedScrubActive = true;
      bar.dataset.dragging = 'true';
      const pointerId = e.pointerId;
      try {
        bar.setPointerCapture?.(pointerId);
      } catch {
        // 忽略个别容器不支持 pointer capture 的情况
      }
      let latestSec = secFromClientX(e.clientX);
      applyEmbedScrubVisual(latestSec, embedDurationSec);

      const onMove = (mv: PointerEvent) => {
        if (!embedScrubActive || mv.pointerId !== pointerId) return;
        mv.stopPropagation();
        latestSec = secFromClientX(mv.clientX);
        applyEmbedScrubVisual(latestSec, embedDurationSec);
      };
      const finish = (ev: PointerEvent, commit: boolean) => {
        if (!embedScrubActive || ev.pointerId !== pointerId) return;
        cancelEmbedScrub();
        delete bar.dataset.dragging;
        try {
          if (bar.hasPointerCapture?.(pointerId)) bar.releasePointerCapture(pointerId);
        } catch {
          // 忽略释放异常
        }
        if (commit) {
          latestSec = secFromClientX(ev.clientX);
          applyEmbedScrubVisual(latestSec, embedDurationSec);
          if (callbacks.onSeekEmbeddedAudio) {
            callbacks.onSeekEmbeddedAudio(latestSec);
          } else {
            callbacks.onStepEmbeddedAudio?.(latestSec - (props.activePaper?.listening.currentTimeSec ?? 0));
          }
        }
      };
      const onUp = (ev: PointerEvent) => finish(ev, true);
      const onCancel = (ev: PointerEvent) => finish(ev, false);
      const win = bar.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      win?.addEventListener('pointermove', onMove, true);
      win?.addEventListener('pointerup', onUp, true);
      win?.addEventListener('pointercancel', onCancel, true);
      embedScrubCleanup = () => {
        delete bar.dataset.dragging;
        win?.removeEventListener('pointermove', onMove, true);
        win?.removeEventListener('pointerup', onUp, true);
        win?.removeEventListener('pointercancel', onCancel, true);
      };
    });
    bar.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        callbacks.onStepEmbeddedAudio?.(-5);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        callbacks.onStepEmbeddedAudio?.(5);
      }
    });

    const timeRow = el('div', 'ciyu-paper-audio-times');
    timeRow.append(curTimeSpan, durTimeSpan);
    scrub.append(bar, timeRow);

    pTop.append(transport, scrub);

    const pFoot = el('div', 'ciyu-paper-audio-foot');
    const rateVal = paper.listening.playbackRate ?? 1;
    const sourceLabel = paper.listening.audioSaved ? '离线音频' : '在线播放';
    pFoot.appendChild(
      el('span', 'ciyu-paper-audio-meta', `${rateVal}× 倍速 · ${sourceLabel} · 整轨可拖进度条`)
    );

    const footActions = el('div', 'ciyu-paper-actions');
    if (callbacks.onStartFullListeningExam) {
      const fullExamBtn = el('button', 'ciyu-paper-audio-jump ciyu-paper-audio-jump--exam');
      fullExamBtn.type = 'button';
      fullExamBtn.title = '从 00:00 完整盲听一遍全部 25 题，播完一键交卷算分';
      fullExamBtn.append(
        createIcon('play-solid', 'sm'),
        el('span', undefined, '完整听一遍')
      );
      fullExamBtn.addEventListener('click', () =>
        callbacks.onStartFullListeningExam?.(paper.paperId)
      );
      footActions.appendChild(fullExamBtn);
    }

    const intensiveJumpBtn = el('button', 'ciyu-paper-audio-jump');
    intensiveJumpBtn.type = 'button';
    intensiveJumpBtn.title = '进入逐段精听与中英原文对照模式';
    intensiveJumpBtn.append(
      createIcon('headphones', 'sm'),
      el('span', undefined, '逐段精听')
    );
    intensiveJumpBtn.addEventListener('click', () =>
      callbacks.onOpenPaperListening?.(paper.paperId)
    );
    footActions.appendChild(intensiveJumpBtn);
    pFoot.appendChild(footActions);

    embedPlayer.append(pTop, pFoot);
    listeningSec.appendChild(embedPlayer);

    listeningSec.appendChild(
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.listening.directions)
    );

    for (const grp of paper.listening.groups) {
      const grpBlock = el('div', 'ciyu-detail-block');
      const grpHead = el('div', 'ciyu-session-head');
      grpHead.appendChild(
        el('strong', 'ciyu-toggle-title', `${grp.sectionLabel} · ${grp.title}（${grp.questionRange}）`)
      );
      const grpListenBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
      grpListenBtn.type = 'button';
      grpListenBtn.append(createIcon('headphones', 'sm'), el('span', undefined, '精听本段'));
      grpListenBtn.addEventListener('click', () =>
        callbacks.onOpenPaperListening?.(paper.paperId, grp.id)
      );
      grpHead.appendChild(grpListenBtn);
      grpBlock.appendChild(grpHead);

      if (grp.directions) {
        grpBlock.appendChild(
          el('p', 'ciyu-toggle-desc ciyu-selectable-prose', grp.directions)
        );
      }

      const qList = el('ol', 'ciyu-question-list');
      for (const q of grp.questions) {
        qList.appendChild(renderChoiceQuestion(paper.paperId, q, 'listening', true));
      }
      grpBlock.appendChild(qList);
      listeningSec.appendChild(grpBlock);
    }
    return listeningSec;
  }

  function renderPaper(): void {
    const paper = props.activePaper;
    if (!paper) {
      renderIndex();
      return;
    }

    const openPaperRings = () => {
      const listeningWrongs = new Set<number>();
      for (const g of paper.listening.groups) {
        for (const q of g.questions) {
          if (q.selectedKey && q.answerKey && q.selectedKey !== q.answerKey) {
            listeningWrongs.add(q.number);
          }
        }
      }
      const listeningUncertain = new Set<number>(
        (props.uncertainQuestions ?? []).filter((n) => n >= 1 && n <= 25)
      );
      const examLevel =
        paper.paperId.toLowerCase().includes('cet4') || paper.title.includes('四级')
          ? 'cet4'
          : 'cet6';
      closeRingsModal?.();
      closeRingsModal = openListeningRingsModal({
        paperTitle: paper.title,
        initialLevel: examLevel,
        wrongSet: listeningWrongs,
        uncertainSet: listeningUncertain,
        onClose: () => {
          closeRingsModal = null;
        },
      });
    };

    const headerRes = renderPaperHeaderAndToc({
      root,
      host,
      paper,
      props,
      callbacks,
      pendingGradeConfirm,
      setPendingGradeConfirm: (next) => {
        pendingGradeConfirm = next;
      },
      getPendingJumpSection: () => pendingJumpSection,
      setPendingJumpSection: (sec) => {
        pendingJumpSection = sec;
      },
      pauseScrollSpyFor: (ms) => {
        scrollSpyPausedUntil = Date.now() + ms;
      },
      isScrollSpyPaused: () => Date.now() < scrollSpyPausedUntil,
      findPaperScroller,
      scrollToPaperSection,
      scrollToQuestionNumber,
      emitPaperFocusSync,
      openPaperRings,
      render,
    });
    tocLensCleanup = headerRes.tocLensCleanup;
    scrollSpyCleanup = headerRes.scrollSpyCleanup;

    const isPassageOnlyDual = props.dualPaneRole === 'passage';
    const checkedSet = new Set(props.checkedSections ?? []);
    const bankedGraded = props.graded || checkedSet.has('banked');
    const matchingGraded = props.graded || checkedSet.has('matching');
    const carefulGraded = props.graded || checkedSet.has('careful');

    const rwCtx: ReadingWritingContext = {
      root,
      host,
      paper,
      props,
      callbacks,
      isPassageOnlyDual,
      matchingGraded,
      carefulGraded,
      armedResetKey,
      pendingGradeConfirm,
      getFocusedStandaloneQNo: () => focusedStandaloneQNo,
      setFocusedStandaloneQNo: (no) => {
        focusedStandaloneQNo = no;
      },
      armResetConfirm,
      clearArmedReset,
      setPendingGradeConfirm: (next) => {
        pendingGradeConfirm = next;
      },
      scrollToQuestionNumber,
      emitPaperFocusSync,
      createMistakeActionControl,
      renderChoiceQuestion,
      render,
    };

    const writingSec = buildWritingSection(rwCtx);
    const listeningSec = buildListeningSection();
    const bankedSec = buildBankedClozeSection({
      root,
      paper,
      props,
      callbacks,
      state: bankedState,
      isPassageOnlyDual,
      bankedGraded,
      armedResetKey,
      pendingGradeConfirm,
      armResetConfirm,
      clearArmedReset,
      setPendingGradeConfirm: (next) => {
        pendingGradeConfirm = next;
      },
      scrollToQuestionNumber,
      emitPaperFocusSync,
      createMistakeActionControl,
      render,
    });
    const matchingSec = buildMatchingSection(rwCtx);
    const carefulSec = buildCarefulReadingSection(rwCtx);
    const transSec = buildTranslationSection(rwCtx);
    const ansSec = buildAnswersSection(rwCtx);

    host.append(
      writingSec,
      listeningSec,
      bankedSec,
      matchingSec,
      carefulSec,
      transSec,
      ansSec
    );

    // 若从错题本点击「回到原题 (#^blockId)」跳入，自动平滑滚动到目标题块
    if (
      props.highlightedQuestionBlockId &&
      props.highlightedQuestionBlockId !== lastScrolledBlockId
    ) {
      lastScrolledBlockId = props.highlightedQuestionBlockId;
      pendingJumpSection = null;
      scheduleFrame(host, () => {
        const target = host.querySelector<HTMLElement>(
          `[data-block-id="${props.highlightedQuestionBlockId}"]`
        );
        target?.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'center' });
      });
    } else if (!props.highlightedQuestionBlockId) {
      lastScrolledBlockId = null;
    }

    // 消费待跳转分节（卷首目录跳转 / 宽屏打开指定题型），在 DOM 挂载稳定后平滑滚到标题下方
    if (pendingJumpSection) {
      const targetSec = pendingJumpSection;
      pendingJumpSection = null;
      scheduleFrame(host, () => {
        scheduleFrame(host, () => {
          scrollToPaperSection(targetSec);
        });
      });
    }
  }

  function paperContentSig(p: ExamWorkspaceProps): string {
    const doc = p.activePaper;
    if (p.mode !== 'paper' || !doc) return `idx:${p.mode}:${p.filter}:${p.searchQuery}`;
    const ansSig = [
      ...doc.listening.groups.flatMap((g) => g.questions.map((q) => `${q.number}:${q.selectedKey || ''}`)),
      ...doc.bankedCloze.questions.map((q) => `${q.number}:${q.selectedKey || ''}`),
      ...doc.matching.questions.map((q) => `${q.number}:${q.selectedKey || ''}`),
      ...doc.carefulReading.passages.flatMap((ps) => ps.questions.map((q) => `${q.number}:${q.selectedKey || ''}`)),
    ].join(',');
    const transSig = Object.entries(p.bankedSentenceTranslations ?? {})
      .map(([k, v]) => `${k}:${v.status}:${v.visible ? 1 : 0}`)
      .join('|');
    const qTransSig = Object.entries(p.questionTranslations ?? {})
      .map(([k, v]) => `${k}:${v.status}:${v.visible ? 1 : 0}`)
      .join('|');
    return [
      doc.paperId,
      p.dualPaneRole || 'standalone',
      p.activeSection,
      p.graded ? 1 : 0,
      p.scoreHistory
        ? `${p.scoreHistory.attemptCount}:${p.scoreHistory.latestScore}:${p.scoreHistory.deltaFromPrev ?? ''}`
        : '',
      (p.checkedSections ?? []).join(','),
      p.bankedStudyMode ? 1 : 0,
      p.answersExpanded ? 1 : 0,
      p.isWideOpen ? 1 : 0,
      p.autoWideExam ? 1 : 0,
      p.highlightedQuestionBlockId || '',
      (p.uncertainQuestions ?? []).join(','),
      Object.keys(p.mistakeByQuestion ?? {}).join(','),
      doc.listening.audioSaved ? 1 : 0,
      doc.listening.transcriptSaved ? 1 : 0,
      doc.listening.playbackRate ?? 1,
      ansSig,
      transSig,
      qTransSig,
    ].join('::');
  }

  let lastPaperSig = '';
  let renderedMode: ExamWorkspaceProps['mode'] | null = null;
  let renderedPaperId: string | null = null;
  let paperScrollRestoreGen = 0;

  function render(): void {
    paperScrollRestoreGen++;
    cancelEmbedScrub();
    scrollSpyCleanup?.();
    scrollSpyCleanup = null;
    tocLensCleanup?.();
    tocLensCleanup = null;
    indexFilterLensCleanup?.();
    indexFilterLensCleanup = null;
    embedAudioBarEl = null;
    embedPlayBtnEl = null;
    embedBarEl = null;
    embedFillEl = null;
    embedThumbEl = null;
    embedCurTimeEl = null;
    embedDurTimeEl = null;
    const samePaperNoJump = Boolean(
      props.mode === 'paper' &&
      props.activePaper &&
      renderedMode === 'paper' &&
      renderedPaperId === props.activePaper.paperId &&
      !pendingJumpSection &&
      !(props.highlightedQuestionBlockId && props.highlightedQuestionBlockId !== lastScrolledBlockId)
    );
    const scrollHost = samePaperNoJump ? findPaperScroller(root) : null;
    const savedScrollTop = scrollHost ? scrollHost.scrollTop : -1;
    renderedMode = props.mode;
    renderedPaperId = props.activePaper?.paperId ?? null;
    lastPaperSig = paperContentSig(props);
    host.replaceChildren();
    if (props.mode === 'paper' && props.activePaper) {
      renderPaper();
      if (savedScrollTop >= 0 && scrollHost && scrollHost.isConnected) {
        scrollHost.scrollTop = savedScrollTop;
        if (Math.abs(scrollHost.scrollTop - savedScrollTop) > 1) {
          const gen = ++paperScrollRestoreGen;
          scheduleFrame(scrollHost, () => {
            if (gen !== paperScrollRestoreGen || !scrollHost.isConnected) return;
            scrollHost.scrollTop = savedScrollTop;
          });
        }
      }
    } else {
      renderIndex();
    }
  }

  // 单栏模式（非 passage-only）下：焦点位于做题区时支持段落匹配 A–P 与仔细阅读 A–D/1–4 键盘流（绝不劫持外部窗格输入）
  const onStandalonePaperKeydown = (e: KeyboardEvent) => {
    if (isImeComposing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (props.mode !== 'paper' || props.dualPaneRole === 'passage' || !props.activePaper) return;
    if (!root.isConnected || root.hidden) return;
    const doc = root.ownerDocument;
    if (hasBlockingOverlay(doc)) return;
    const activeEl = doc?.activeElement as HTMLElement | null;
    if (!activeEl || !root.contains(activeEl) || isEditableTarget(activeEl)) {
      return;
    }
    const onAudioFocusOrPlaying = Boolean(
      embedBarEl && (activeEl === embedBarEl || props.activePaper.listening?.playing || props.activeSection === 'listening')
    );
    if (onAudioFocusOrPlaying && activeEl.tagName !== 'BUTTON') {
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onToggleEmbeddedPlay?.();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onStepEmbeddedAudio?.(-5);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onStepEmbeddedAudio?.(5);
        return;
      }
    }
    const qHost = activeEl.closest<HTMLElement>('[data-q-no]');
    const curNo = qHost ? Number(qHost.dataset.qNo) : focusedStandaloneQNo;
    if (!curNo || !Number.isFinite(curNo)) return;

    const paper = props.activePaper;
    const matchQs = paper.matching.questions;
    const carefulQs = paper.carefulReading.passages.flatMap((p) => p.questions);
    const inMatch = matchQs.some((q) => q.number === curNo);
    const inCareful = !inMatch && carefulQs.some((q) => q.number === curNo);
    if (!inMatch && !inCareful) return;

    const list = inMatch ? matchQs : carefulQs;
    const idx = list.findIndex((q) => q.number === curNo);

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const nextIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
      if (nextIdx >= 0 && nextIdx < list.length) {
        e.preventDefault();
        e.stopPropagation();
        focusedStandaloneQNo = list[nextIdx].number;
        const target = host.querySelector<HTMLElement>(`[data-q-no="${focusedStandaloneQNo}"]`);
        host.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
          n.classList.remove('ciyu-question-item--focused')
        );
        target?.classList.add('ciyu-question-item--focused');
        target?.focus?.();
        target?.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'nearest' });
      }
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onAnswerObjective?.(curNo, '');
      return;
    }
    if (inMatch && /^[a-zA-Z]$/u.test(e.key)) {
      const letter = e.key.toUpperCase();
      if (paper.matching.paragraphs.some((p) => p.letter === letter)) {
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          matchQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (idx + 1 < matchQs.length ? matchQs[idx + 1] : null);
        if (nextEmpty) focusedStandaloneQNo = nextEmpty.number;
        callbacks.onAnswerObjective?.(curNo, letter);
      }
      return;
    }
    if (inCareful) {
      const kMap: Record<string, string> = { a: 'A', b: 'B', c: 'C', d: 'D', '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
      const picked = kMap[e.key.toLowerCase()];
      if (picked) {
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          carefulQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (idx + 1 < carefulQs.length ? carefulQs[idx + 1] : null);
        if (nextEmpty) focusedStandaloneQNo = nextEmpty.number;
        callbacks.onAnswerObjective?.(curNo, picked);
      }
    }
  };
  root.addEventListener('keydown', onStandalonePaperKeydown);

  render();

  return {
    element: root,
    update(nextProps) {
      const prevMode = props.mode;
      const prevPaperId = props.activePaper?.paperId;
      const nextPaperId = nextProps.activePaper?.paperId ?? null;
      if (nextPaperId !== lastActivePaperId) {
        lastActivePaperId = nextPaperId;
        bankedState.activeBankedNo = null;
        bankedState.bankedPosFilter = 'all';
        bankedState.peekedBankWordKey = null;
        bankedState.bankedCollectOpen = false;
        bankedState.bankedCollectSelected.clear();
        bankedState.bankedMistakesExpanded = null;
        clearArmedReset();
        pendingGradeConfirm = null;
        focusedStandaloneQNo = null;
      }
      const prevSection = props.activeSection;
      const prevBankedNo = bankedState.activeBankedNo;
      const nextSig = paperContentSig(nextProps);
      props = nextProps;

      // 120Hz 快速路径：音频播放进度更新、切换选词填空焦点空位或右屏切译文 tab 时，
      // 跳过 900 节点整卷重建，仅 0.05ms 原地同步播放器与高亮！
      if (props.mode === 'paper' && props.activePaper && nextSig === lastPaperSig) {
        patchEmbeddedAudioInPlace();
        if (props.dualPaneRole === 'passage') {
          const nextBankedNo = props.activeBankedNo ?? prevBankedNo;
          if (nextBankedNo !== prevBankedNo) {
            bankedState.activeBankedNo = nextBankedNo ?? null;
            host.querySelectorAll<HTMLElement>('.ciyu-bc-slot--active').forEach((n) =>
              n.classList.remove('ciyu-bc-slot--active')
            );
            if (bankedState.activeBankedNo !== null) {
              host
                .querySelector<HTMLElement>(`.ciyu-bc-slot[data-blank-no="${bankedState.activeBankedNo}"]`)
                ?.classList.add('ciyu-bc-slot--active');
            }
          }
        }
        return;
      }

      if (
        props.mode === 'paper' &&
        props.activePaper &&
        props.activeSection &&
        (props.activeSection !== prevSection ||
          prevMode !== 'paper' ||
          props.activePaper.paperId !== prevPaperId)
      ) {
        if (props.activeSection !== 'writing' || prevSection !== 'writing') {
          pendingJumpSection = props.activeSection;
        }
      }
      render();
    },
    destroy() {
      paperScrollRestoreGen++;
      if (indexSearchTimer !== null) {
        window.clearTimeout(indexSearchTimer);
        indexSearchTimer = null;
      }
      cancelEmbedScrub();
      clearArmedReset();
      clearAllTimers();
      root.removeEventListener('keydown', onStandalonePaperKeydown);
      scrollSpyCleanup?.();
      scrollSpyCleanup = null;
      tocLensCleanup?.();
      tocLensCleanup = null;
      indexFilterLensCleanup?.();
      indexFilterLensCleanup = null;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('ciyu:scroll-paper-anchor', onAnchorEvent);
      }
      closeRingsModal?.();
      closeRingsModal = null;
      root.remove();
    },
  };
}
