import { el, scheduleFrame, scrollBehaviorFor } from '../dom';
import { createIcon } from '../icons';
import { resolveTargetDocument } from '../keyboard';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import {
  buildMistakeControl,
  type CompanionAssistState,
  type CompanionBankedState,
  type CompanionSectionTab,
  type MistakeControlPayload,
  type PendingSectionGrade,
  type ReadingSectionTab,
} from './companion/companion-helpers';
import { buildBankedQuestionsPane } from './companion/companion-banked-cloze';
import {
  buildCarefulQuestionsPane,
  buildMatchingQuestionsPane,
  type CompanionQuestionsContext,
} from './companion/companion-questions';
import {
  buildListeningCompanionPane,
  buildReadingTranslationPane,
  buildTranslationCompanionPane,
  buildWritingCompanionPane,
  type CompanionTranslationContext,
} from './companion/companion-translation';
import { createCompanionKeydownHandler } from './companion/companion-keyboard';
import type {
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  PaperCompanionTab,
  UIComponentHandle,
} from '../types';

/**
 * 宽屏双屏阅读伴侣视图（右屏：题目交互区 + 完整文章翻译对照库）
 * 与左侧宽屏原文（ExamWorkspaceView dualPaneRole='passage'）实时双向同步：
 * - 左原文 · 右题目：选词填空 A–O 备选词 / 段落匹配 36–45 题 / 仔细阅读 46–55 题
 * - 左原文 · 右译文对照：内置离线完整文章逐段精译（支持一键下载与一键删除）
 */
export function createPaperCompanionView(
  initialProps: ExamWorkspaceProps,
  callbacks: ExamWorkspaceCallbacks = {}
): UIComponentHandle<ExamWorkspaceProps> {
  let props = initialProps;
  const bankedState: CompanionBankedState = {
    bankedPosFilter: 'all',
    peekedBankWordKey: null,
    eliminatedBankWords: new Set<string>(),
    bankedCollectOpen: false,
    bankedCollectSelected: new Set<string>(),
    bankedRowsExpanded: null,
  };
  const assistState: CompanionAssistState = {
    writingRefExpanded: false,
    translationRefExpanded: false,
    translationDisplayMode: 'zh',
  };
  const eliminatedOptions = new Set<string>();
  let activeCompanionSection: CompanionSectionTab = (() => {
    const s = initialProps.activeSection;
    if (s === 'writing' || s === 'listening' || s === 'banked' || s === 'matching' || s === 'careful' || s === 'translation') {
      return s;
    }
    return 'banked';
  })();
  let lastPaperId: string | null = initialProps.activePaper?.paperId ?? null;
  let lastSyncedPropSection: ExamPaperSectionId = initialProps.activeSection;

  // 防误清空（二次轻触确认）& 漏题判分确认条 & 匹配/精读键盘焦点题号
  let armedResetKey: string | null = null;
  let armedResetTimer: number | null = null;
  let pendingSectionGrade: PendingSectionGrade | null = null;
  let focusedMatchNo: number | null = null;
  let focusedCarefulNo: number | null = null;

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

  const root = el('section', 'ciyu-paper-companion');

  function activeReadingTab(): ReadingSectionTab {
    if (
      activeCompanionSection === 'banked' ||
      activeCompanionSection === 'matching' ||
      activeCompanionSection === 'careful'
    ) {
      return activeCompanionSection;
    }
    return 'banked';
  }

  function dispatchLeftAnchor(section: string, anchorKey?: string, onlyIfOutOfView = false): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') {
      return;
    }
    window.dispatchEvent(
      new CustomEvent('ciyu:scroll-paper-anchor', {
        detail: { section, anchorKey, onlyIfOutOfView },
      })
    );
  }

  function createMistakeControl(payload: MistakeControlPayload): HTMLElement {
    return buildMistakeControl(props, callbacks, payload);
  }

  // 持久顶栏与分段透镜外壳（极简 2 行头部，避免每次点击空位/选项销毁重建 LiquidSegmented 与 ResizeObserver）
  const topBar = el('header', 'ciyu-pc-header');
  const titleCol = el('div', 'ciyu-pc-title-col');
  const subtitleEl = el('strong', 'ciyu-pc-title', '');
  titleCol.append(subtitleEl);

  const topActs = el('div', 'ciyu-pc-top-actions');
  const listenBtn = el('button', 'ciyu-mini-btn');
  listenBtn.type = 'button';
  listenBtn.title = '切换到双屏听力自查（左做题 · 右原文）';
  listenBtn.append(createIcon('headphones', 'sm'), el('span', undefined, '听力'));
  listenBtn.addEventListener('click', () => callbacks.onEnterDualListening?.());
  const closeWideBtn = el('button', 'ciyu-mini-btn', '收起宽屏');
  closeWideBtn.type = 'button';
  closeWideBtn.title = '收起左侧宽屏，回到右侧栏单栏模式';
  closeWideBtn.addEventListener('click', () => {
    const pid = props.activePaper?.paperId;
    if (pid) callbacks.onOpenInWideWorkspace?.(pid);
  });
  topActs.append(listenBtn, closeWideBtn);
  topBar.append(titleCol, topActs);

  const modeTrack = el('div', 'ciyu-apple-segmented ciyu-pc-mode-seg');
  modeTrack.setAttribute('role', 'tablist');
  const modeItems: Array<{ id: PaperCompanionTab; label: string }> = [
    { id: 'questions', label: '右屏题目' },
    { id: 'translation', label: '译文对照' },
  ];
  const modeBtns: HTMLButtonElement[] = modeItems.map((m, idx) => {
    const isAct = (props.companionTab ?? 'questions') === m.id;
    const b = el(
      'button',
      isAct ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      m.label
    );
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(isAct));
    modeTrack.appendChild(b);
    void idx;
    return b;
  });
  let modeLensHandle: LiquidLensHandle | null = attachLiquidLens({
    container: modeTrack,
    buttons: modeBtns,
    activeIndex: (props.companionTab ?? 'questions') === 'translation' ? 1 : 0,
    cacheKey: 'cet6-paper-companion-mode',
    onSelect: (idx) => {
      const picked = modeItems[idx]?.id;
      if (picked) callbacks.onChangeCompanionTab?.(picked);
    },
  });

  const secBar = el('div', 'ciyu-pc-sec-tabs');
  const secItems: Array<{ id: CompanionSectionTab; label: string }> = [
    { id: 'writing', label: '写作' },
    { id: 'listening', label: '听力' },
    { id: 'banked', label: '选词' },
    { id: 'matching', label: '匹配' },
    { id: 'careful', label: '精读' },
    { id: 'translation', label: '翻译' },
  ];
  const secBtnMap = new Map<CompanionSectionTab, HTMLButtonElement>();
  for (const s of secItems) {
    const btn = el('button', 'ciyu-pc-sec-btn', s.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      activeCompanionSection = s.id;
      render();
      callbacks.onJumpSection?.(s.id);
      if (s.id === 'banked' || s.id === 'matching' || s.id === 'careful') {
        callbacks.onScrollLeftToParagraph?.(s.id);
      } else {
        dispatchLeftAnchor(s.id);
      }
    });
    secBtnMap.set(s.id, btn);
    secBar.appendChild(btn);
  }

  const bodyHost = el('div', 'ciyu-pc-body');
  const footHost = el('footer', 'ciyu-pc-foot');
  root.append(topBar, modeTrack, secBar, bodyHost, footHost);

  let renderedCompanionSection: CompanionSectionTab | null = null;

  function render(): void {
    const paper = props.activePaper;
    if (!paper) {
      bodyHost.replaceChildren();
      footHost.hidden = true;
      return;
    }

    const scrollHost = root.closest<HTMLElement>('.ciyu-sidebar-body');
    const sameSection = renderedCompanionSection === activeCompanionSection;
    const savedScrollTop = sameSection && scrollHost ? scrollHost.scrollTop : -1;
    renderedCompanionSection = activeCompanionSection;

    const companionTab: PaperCompanionTab = props.companionTab ?? 'questions';
    const secTab = activeCompanionSection;
    const readingTab = activeReadingTab();

    subtitleEl.textContent = `${paper.session} ${paper.setLabel}`;
    listenBtn.hidden = !callbacks.onEnterDualListening;
    closeWideBtn.hidden = !callbacks.onOpenInWideWorkspace;

    const activeModeIdx = companionTab === 'translation' ? 1 : 0;
    modeBtns.forEach((b, idx) => {
      const isAct = idx === activeModeIdx;
      b.classList.toggle('ciyu-apple-seg-btn--active', isAct);
      b.setAttribute('aria-selected', String(isAct));
    });
    modeLensHandle?.setActive(activeModeIdx);

    for (const [secId, btn] of secBtnMap.entries()) {
      const isAct = secTab === secId;
      btn.classList.toggle('ciyu-pc-sec-btn--active', isAct);
      btn.setAttribute('aria-pressed', String(isAct));
    }

    const translationCtx: CompanionTranslationContext = {
      paper,
      props,
      callbacks,
      state: assistState,
      dispatchLeftAnchor,
      render,
    };

    bodyHost.replaceChildren();
    if (secTab === 'writing') {
      bodyHost.appendChild(buildWritingCompanionPane(translationCtx));
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }
    if (secTab === 'listening') {
      bodyHost.appendChild(buildListeningCompanionPane(translationCtx));
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }
    if (secTab === 'translation') {
      bodyHost.appendChild(buildTranslationCompanionPane(translationCtx));
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }

    if (companionTab === 'translation') {
      bodyHost.appendChild(buildReadingTranslationPane(translationCtx, readingTab));
      // 译文对照模式下不展示做题判分底栏，给译文卡片腾出完整阅读空间
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }

    if (readingTab === 'banked') {
      bodyHost.appendChild(
        buildBankedQuestionsPane({
          paper,
          props,
          callbacks,
          state: bankedState,
          armedResetKey,
          armResetConfirm,
          clearArmedReset,
          dispatchLeftAnchor,
          createMistakeControl,
          render,
        })
      );
    } else {
      const questionsCtx: CompanionQuestionsContext = {
        root,
        bodyHost,
        paper,
        props,
        callbacks,
        eliminatedOptions,
        armedResetKey,
        armResetConfirm,
        clearArmedReset,
        getFocusedMatchNo: () => focusedMatchNo,
        setFocusedMatchNo: (no) => {
          focusedMatchNo = no;
        },
        getFocusedCarefulNo: () => focusedCarefulNo,
        setFocusedCarefulNo: (no) => {
          focusedCarefulNo = no;
        },
        createMistakeControl,
        render,
      };
      if (readingTab === 'matching') {
        bodyHost.appendChild(buildMatchingQuestionsPane(questionsCtx));
      } else {
        bodyHost.appendChild(buildCarefulQuestionsPane(questionsCtx));
      }
    }

    if (savedScrollTop >= 0 && scrollHost) {
      scrollHost.scrollTop = savedScrollTop;
    }

    // 底部操作条仅在「未判分」时展示；判分后顶部得分条已承载错题入本与重做，消除重复按钮
    const activeSecQs =
      readingTab === 'banked'
        ? paper.bankedCloze.questions
        : readingTab === 'matching'
        ? paper.matching.questions
        : paper.carefulReading.passages.flatMap((p) => p.questions);
    const activeSecLabel =
      readingTab === 'banked' ? '选词填空' : readingTab === 'matching' ? '段落匹配' : '仔细阅读';
    const activeSecChecked =
      props.graded || (props.checkedSections?.includes(readingTab) ?? false);

    if (activeSecChecked) {
      footHost.hidden = true;
      return;
    }

    footHost.hidden = false;
    footHost.replaceChildren();
    const activeAnswered = activeSecQs.filter((q) => Boolean(q.selectedKey)).length;
    if (pendingSectionGrade && pendingSectionGrade.section === readingTab) {
      footHost.appendChild(
        el('span', 'ciyu-pc-foot-stat ciyu-pc-foot-stat--warn', `还有 ${pendingSectionGrade.missingCount} 题未答`)
      );
      const confirmActs = el('div', 'ciyu-bc-score-actions');
      if (pendingSectionGrade.firstMissingNo !== null) {
        const targetNo = pendingSectionGrade.firstMissingNo;
        const locBtn = el('button', 'ciyu-mini-btn', `定位 ${targetNo}`);
        locBtn.type = 'button';
        locBtn.addEventListener('click', () => {
          pendingSectionGrade = null;
          if (readingTab === 'banked') {
            callbacks.onSelectBankedBlank?.(targetNo);
            dispatchLeftAnchor('banked', String(targetNo));
          } else if (readingTab === 'matching') {
            focusedMatchNo = targetNo;
          } else {
            focusedCarefulNo = targetNo;
          }
          render();
          scheduleFrame(bodyHost, () => {
            bodyHost
              .querySelector<HTMLElement>(`[data-q-no="${targetNo}"]`)
              ?.scrollIntoView({ behavior: scrollBehaviorFor(bodyHost), block: 'center' });
          });
        });
        confirmActs.appendChild(locBtn);
      }
      const forceBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然判分');
      forceBtn.type = 'button';
      forceBtn.addEventListener('click', () => {
        pendingSectionGrade = null;
        if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection(readingTab);
        else callbacks.onSubmitGrading?.();
      });
      const cancelBtn = el('button', 'ciyu-mini-btn', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        pendingSectionGrade = null;
        render();
      });
      confirmActs.append(forceBtn, cancelBtn);
      footHost.appendChild(confirmActs);
      return;
    }

    footHost.appendChild(
      el('span', 'ciyu-pc-foot-stat', `${activeSecLabel} · 已答 ${activeAnswered} / ${activeSecQs.length}`)
    );
    const footActs = el('div', 'ciyu-bc-score-actions');
    if (activeAnswered > 0 && callbacks.onResetReadingSection) {
      const resetKey = `foot-${readingTab}`;
      const isArmed = armedResetKey === resetKey;
      const clearBtn = el(
        'button',
        isArmed ? 'ciyu-btn ciyu-btn--danger-subtle ciyu-btn--sm' : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
        isArmed ? '再点确认清空' : '清空答案'
      );
      clearBtn.type = 'button';
      clearBtn.title = isArmed
        ? `3.5 秒内再点一次清空${activeSecLabel}答案`
        : `一键清空${activeSecLabel}当前已填答案（不影响其他模块）`;
      clearBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          pendingSectionGrade = null;
          callbacks.onResetReadingSection?.(readingTab);
        } else {
          armResetConfirm(resetKey);
        }
      });
      footActs.appendChild(clearBtn);
    }
    const checkBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '本模块判分');
    checkBtn.type = 'button';
    checkBtn.title = `单独核对并计算${activeSecLabel}得分`;
    checkBtn.addEventListener('click', () => {
      const missing = activeSecQs.filter((q) => !q.selectedKey);
      if (missing.length > 0) {
        pendingSectionGrade = {
          section: readingTab,
          missingCount: missing.length,
          firstMissingNo: missing[0]?.number ?? null,
        };
        render();
        return;
      }
      pendingSectionGrade = null;
      if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection(readingTab);
      else callbacks.onSubmitGrading?.();
    });
    footActs.appendChild(checkBtn);
    footHost.appendChild(footActs);
  }

  const onCompanionKeydown = createCompanionKeydownHandler({
    root,
    bodyHost,
    getProps: () => props,
    callbacks,
    bankedState,
    getActiveCompanionSection: () => activeCompanionSection,
    getFocusedMatchNo: () => focusedMatchNo,
    setFocusedMatchNo: (no) => {
      focusedMatchNo = no;
    },
    getFocusedCarefulNo: () => focusedCarefulNo,
    setFocusedCarefulNo: (no) => {
      focusedCarefulNo = no;
    },
    render,
  });
  let compKeyDoc = resolveTargetDocument(root);
  const syncCompKeyDoc = () => {
    const nextDoc = resolveTargetDocument(root);
    if (nextDoc !== compKeyDoc) {
      compKeyDoc.removeEventListener('keydown', onCompanionKeydown, true);
      compKeyDoc = nextDoc;
      compKeyDoc.addEventListener('keydown', onCompanionKeydown, true);
    }
  };
  compKeyDoc.addEventListener('keydown', onCompanionKeydown, true);

  // 接收左侧宽屏原卷的滚动/点击实时聚焦事件：自动将右侧伴侣栏对齐到当前正在做的题型与子段落
  const onLeftFocusSync = (ev: Event) => {
    if (!root.isConnected || root.hidden || !props.activePaper) return;
    const detail = (
      ev as CustomEvent<{
        paperId?: string;
        section?: ExamPaperSectionId;
        carefulPassageIdx?: number;
        matchLetter?: string;
        blankNo?: number;
      }>
    ).detail;
    if (!detail?.section) return;
    if (detail.paperId && detail.paperId !== props.activePaper.paperId) return;
    const sec = detail.section;
    const mapped: CompanionSectionTab | null =
      sec === 'writing' ||
      sec === 'listening' ||
      sec === 'banked' ||
      sec === 'matching' ||
      sec === 'careful' ||
      sec === 'translation'
        ? sec
        : null;
    if (!mapped) return;
    const changed = mapped !== activeCompanionSection;
    if (changed) {
      activeCompanionSection = mapped;
      render();
      const scrollHost = root.closest<HTMLElement>('.ciyu-sidebar-body');
      if (scrollHost && !(mapped === 'careful' && typeof detail.carefulPassageIdx === 'number')) {
        scrollHost.scrollTo?.({ top: 0, behavior: 'auto' });
      }
    }
    if (mapped === 'careful' && typeof detail.carefulPassageIdx === 'number') {
      scheduleFrame(bodyHost, () => {
        const targetGrp = bodyHost.querySelector<HTMLElement>(
          `[data-pc-careful-passage="${detail.carefulPassageIdx}"]`
        );
        targetGrp?.scrollIntoView({ behavior: scrollBehaviorFor(targetGrp), block: 'start' });
      });
    }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('ciyu:paper-focus-sync', onLeftFocusSync);
  }

  let lastCompanionSig = '';

  function companionPropsSig(p: ExamWorkspaceProps): string {
    const paper = p.activePaper;
    if (!paper) return 'empty';
    const sec = activeCompanionSection;
    const tab = p.companionTab ?? 'questions';
    const base = [
      paper.paperId,
      p.examLevel ?? '',
      sec,
      tab,
      p.graded ? 1 : 0,
      p.isWideOpen ? 1 : 0,
      p.activeBankedNo ?? '',
      p.bankedStudyMode ? 1 : 0,
      (p.checkedSections ?? []).join(','),
      (p.uncertainQuestions ?? []).join(','),
      p.highlightedQuestionBlockId ?? '',
      p.readingTransInstalled ? 1 : 0,
      p.readingTransInstalledCount ?? 0,
      p.readingTransBatchBusy ?? '',
      p.readingTransBatchProgressText ?? '',
      p.readingTranslation?.paperId ?? '',
      Object.keys(p.mistakeByQuestion ?? {}).join(','),
    ];
    if (sec === 'writing' || sec === 'translation') {
      const g = p.writingGrades?.[`${paper.paperId}:${sec}`];
      base.push(
        g ? `${g.status}:${g.score ?? ''}:${g.issues.length}:${g.upgrades.length}:${g.expressions.length}:${g.errorMessage ?? ''}` : ''
      );
      return base.join('|');
    }
    if (sec === 'banked') {
      base.push(
        paper.bankedCloze.questions.map((q) => `${q.number}:${q.selectedKey ?? ''}`).join(','),
        paper.bankedCloze.wordBank.map((w) => (w.inVocabulary ? '1' : '0')).join('')
      );
    } else if (sec === 'matching') {
      base.push(
        paper.matching.questions.map((q) => `${q.number}:${q.selectedKey ?? ''}`).join(',')
      );
    } else if (sec === 'careful') {
      const qs = paper.carefulReading.passages.flatMap((ps) => ps.questions);
      const qTrans = p.questionTranslations ?? {};
      base.push(
        qs.map((q) => {
          const qt = qTrans[q.blockId];
          return `${q.number}:${q.selectedKey ?? ''}:${qt ? `${qt.status}:${qt.visible ? 1 : 0}` : ''}`;
        }).join(',')
      );
    }
    return base.join('|');
  }

  render();
  lastCompanionSig = companionPropsSig(props);

  return {
    element: root,
    update(nextProps) {
      syncCompKeyDoc();
      const nextPaperId = nextProps.activePaper?.paperId ?? null;
      const paperChanged = nextPaperId !== lastPaperId;
      if (paperChanged) {
        lastPaperId = nextPaperId;
        bankedState.bankedPosFilter = 'all';
        bankedState.peekedBankWordKey = null;
        bankedState.bankedCollectOpen = false;
        bankedState.bankedCollectSelected.clear();
        bankedState.bankedRowsExpanded = null;
        assistState.writingRefExpanded = false;
        assistState.translationRefExpanded = false;
        clearArmedReset();
        pendingSectionGrade = null;
        focusedMatchNo = null;
        focusedCarefulNo = null;
      }
      if (nextProps.activeSection !== lastSyncedPropSection) {
        lastSyncedPropSection = nextProps.activeSection;
        const s = nextProps.activeSection;
        if (
          s === 'writing' ||
          s === 'listening' ||
          s === 'banked' ||
          s === 'matching' ||
          s === 'careful' ||
          s === 'translation'
        ) {
          activeCompanionSection = s;
        }
      }
      props = nextProps;
      const nextSig = companionPropsSig(props);
      if (!paperChanged && nextSig === lastCompanionSig) {
        return;
      }
      lastCompanionSig = nextSig;
      render();
    },
    destroy() {
      clearArmedReset();
      compKeyDoc.removeEventListener('keydown', onCompanionKeydown, true);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('ciyu:paper-focus-sync', onLeftFocusSync);
      }
      modeLensHandle?.destroy?.();
      modeLensHandle = null;
      root.remove();
    },
  };
}
