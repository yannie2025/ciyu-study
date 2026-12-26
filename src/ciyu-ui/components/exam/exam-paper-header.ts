import { el, isHtmlElementNode, scheduleFrame, scrollBehaviorFor } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import { attachLiquidLens } from '../LiquidSegmented';
import { TOC_ITEMS } from './exam-helpers';
import type {
  ExamPaperDocument,
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
} from '../../types';

export interface PendingGradeConfirm {
  scope: 'all' | 'banked' | 'matching' | 'careful';
  missingCount: number;
  firstMissingNo: number | null;
}

export interface PaperHeaderContext {
  root: HTMLElement;
  host: HTMLElement;
  paper: ExamPaperDocument;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  pendingGradeConfirm: PendingGradeConfirm | null;
  setPendingGradeConfirm: (next: PendingGradeConfirm | null) => void;
  getPendingJumpSection: () => ExamPaperSectionId | null;
  setPendingJumpSection: (sec: ExamPaperSectionId | null) => void;
  pauseScrollSpyFor: (ms: number) => void;
  isScrollSpyPaused: () => boolean;
  findPaperScroller: (elRef: HTMLElement) => HTMLElement | null;
  scrollToPaperSection: (sectionId: ExamPaperSectionId) => void;
  scrollToQuestionNumber: (qNo: number) => void;
  emitPaperFocusSync: (
    section: ExamPaperSectionId,
    extra?: { carefulPassageIdx?: number; matchLetter?: string; blankNo?: number }
  ) => void;
  openPaperRings: () => void;
  render: () => void;
}

export interface PaperHeaderResult {
  tocLensCleanup: () => void;
  scrollSpyCleanup: (() => void) | null;
}

/** 渲染原卷顶栏、漏题交卷确认条、吸顶目录（含 Scroll-Spy）以及交卷后成绩与校准横幅 */
export function renderPaperHeaderAndToc(ctx: PaperHeaderContext): PaperHeaderResult {
  const {
    root,
    host,
    paper,
    props,
    callbacks,
    pendingGradeConfirm,
    setPendingGradeConfirm,
    getPendingJumpSection,
    setPendingJumpSection,
    pauseScrollSpyFor,
    isScrollSpyPaused,
    findPaperScroller,
    scrollToPaperSection,
    scrollToQuestionNumber,
    emitPaperFocusSync,
    openPaperRings,
    render,
  } = ctx;

  const allObjQuestions = [
    ...paper.listening.groups.flatMap((g) => g.questions),
    ...paper.bankedCloze.questions,
    ...paper.matching.questions,
    ...paper.carefulReading.passages.flatMap((p) => p.questions),
  ];
  const answered = allObjQuestions.filter((q) => Boolean(q.selectedKey));
  const wrongAnswered = answered.filter((q) => q.selectedKey !== q.answerKey);
  const uncertainSet = new Set(props.uncertainQuestions ?? []);
  const highConfWrong = wrongAnswered.filter((q) => !uncertainSet.has(q.number));
  const luckyGuesses = answered.filter(
    (q) => q.selectedKey === q.answerKey && uncertainSet.has(q.number)
  );

  // 1. 苹果原生无框原卷单行顶栏（左返回+标题，右进度+判分+「•••」UIMenu）
  const header = el('header', 'ciyu-apple-paper-head');
  const left = el('div', 'ciyu-apple-subbar-left');
  const backIdx = el('button', 'ciyu-nav-back-btn');
  backIdx.type = 'button';
  backIdx.append(createIcon('arrow-left', 'sm'), el('span', undefined, '选卷'));
  backIdx.addEventListener('click', () => {
    if (callbacks.onBackToBank) callbacks.onBackToBank();
    else callbacks.onChangeMode?.('index');
  });
  left.append(backIdx, el('strong', 'ciyu-apple-paper-head-title', paper.title));

  const right = el('div', 'ciyu-apple-subbar-right');
  right.appendChild(
    el('span', 'ciyu-apple-subbar-meta', `${answered.length}/${allObjQuestions.length}`)
  );

  const ringsPaperBtn = el('button', 'ciyu-apple-circle-btn');
  ringsPaperBtn.type = 'button';
  ringsPaperBtn.title = '调出 Apple 三环精密听力算分仪';
  ringsPaperBtn.setAttribute('aria-label', '打开听力三环精密算分仪');
  ringsPaperBtn.appendChild(createIcon('activity-rings', 'sm'));
  ringsPaperBtn.addEventListener('click', () => openPaperRings());
  right.appendChild(ringsPaperBtn);

  if (callbacks.onOpenInWideWorkspace) {
    const wideBtn = el(
      'button',
      'ciyu-apple-wide-pill',
      props.isWideOpen ? '回侧栏' : '宽屏做题'
    );
    wideBtn.type = 'button';
    wideBtn.title = props.isWideOpen
      ? '收起主区宽屏，返回右侧栏'
      : '在 Obsidian 主阅读区以双栏宽屏打开本卷（选词填空支持左右对照填词）';
    wideBtn.addEventListener('click', () =>
      callbacks.onOpenInWideWorkspace?.(paper.paperId, props.activeSection)
    );
    right.appendChild(wideBtn);
  }

  const submitBtn = el(
    'button',
    props.graded ? 'ciyu-apple-wide-pill' : 'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
    props.graded ? '重判' : '交卷判分'
  );
  submitBtn.type = 'button';
  submitBtn.addEventListener('click', () => {
    const missingQs = allObjQuestions.filter((q) => !q.selectedKey);
    if (!props.graded && missingQs.length > 0) {
      setPendingGradeConfirm({
        scope: 'all',
        missingCount: missingQs.length,
        firstMissingNo: missingQs[0]?.number ?? null,
      });
      render();
      return;
    }
    setPendingGradeConfirm(null);
    callbacks.onSubmitGrading?.();
  });
  right.appendChild(submitBtn);

  const paperMoreBtn = el('button', 'ciyu-apple-circle-btn');
  paperMoreBtn.type = 'button';
  paperMoreBtn.title = '精听 · 错题本 · Markdown 笔记';
  paperMoreBtn.setAttribute('aria-label', '更多原卷操作');
  paperMoreBtn.setAttribute('aria-haspopup', 'menu');
  paperMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
  paperMoreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const menuItems: AppleMenuItem[] = [
      {
        label: '逐段听力精听',
        subtitle: '进入双栏听力自查与中英原文对照',
        icon: 'headphones',
        onSelect: () => callbacks.onOpenPaperListening?.(paper.paperId),
      },
      {
        label: 'Apple 三环精密听力算分仪',
        subtitle: '以苹果三同心表盘环查看本卷听力得分与拿不准预警',
        icon: 'activity-rings',
        onSelect: () => openPaperRings(),
      },
    ];
    if (props.graded && wrongAnswered.length > 0) {
      menuItems.push({
        label: `归集本次错题 (${wrongAnswered.length})`,
        subtitle: '一键写入四六级错题本与双链索引',
        icon: 'flag',
        onSelect: () => callbacks.onAddAllWrongToMistakes?.(),
      });
    }
    if (callbacks.onOpenMistakeBook) {
      menuItems.push({
        label: '打开错题本',
        subtitle: '查看已收集的四六级错题记录',
        icon: 'flag',
        onSelect: () => callbacks.onOpenMistakeBook?.(),
      });
    }
    if (callbacks.onToggleAutoWideExam) {
      const autoWideOn = Boolean(props.autoWideExam);
      menuItems.push(
        { type: 'separator' },
        {
          label: '写题库时自动宽屏',
          subtitle: autoWideOn
            ? '已开启 · 进入原卷或听力精听自动主区双栏展开'
            : '开启后点开真题将自动在主阅读区双栏打开',
          icon: 'arrow-up-right',
          checked: autoWideOn,
          onSelect: () => callbacks.onToggleAutoWideExam?.(!autoWideOn),
        }
      );
    }
    if (paper.notePath) {
      menuItems.push(
        { type: 'separator' },
        {
          label: '打开 Markdown 原卷笔记',
          subtitle: paper.notePath,
          icon: 'file-text',
          onSelect: () => callbacks.onOpenLocalNote?.(paper.notePath!),
        }
      );
    }
    toggleAppleMenu(paperMoreBtn, menuItems, { align: 'right', minWidth: 244 });
  });
  right.appendChild(paperMoreBtn);

  header.append(left, right);
  host.appendChild(header);

  // 漏题交卷防误触内联确认条（零弹窗打断，支持一键定位首个漏题或仍然判分）
  if (pendingGradeConfirm && pendingGradeConfirm.scope === 'all' && !props.graded) {
    const confirmBar = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
    confirmBar.setAttribute('role', 'alert');
    const cMain = el('div', 'ciyu-banner-main');
    cMain.append(
      createIcon('alert-circle', 'sm'),
      el('span', undefined, `还有 ${pendingGradeConfirm.missingCount} 道客观题未作答，确定现在交卷判分吗？`)
    );
    const cActs = el('div', 'ciyu-paper-actions');
    if (pendingGradeConfirm.firstMissingNo !== null) {
      const targetNo = pendingGradeConfirm.firstMissingNo;
      const locBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位第 ${targetNo} 题`);
      locBtn.type = 'button';
      locBtn.addEventListener('click', () => {
        setPendingGradeConfirm(null);
        render();
        scheduleFrame(root, () => scrollToQuestionNumber(targetNo));
      });
      cActs.appendChild(locBtn);
    }
    const forceBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然判分');
    forceBtn.type = 'button';
    forceBtn.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      callbacks.onSubmitGrading?.();
    });
    const cancelBtn = el('button', 'ciyu-mini-btn', '取消');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      render();
    });
    cActs.append(forceBtn, cancelBtn);
    confirmBar.append(cMain, cActs);
    host.appendChild(confirmBar);
  }

  // 2. 卷首可跳转目录（Sticky Wrapper 吸顶防透字鬼影，正常流绝不遮挡上方「交卷判分」按钮）
  const tocWrap = el('div', 'ciyu-paper-jumper-wrap');
  const toc = el('nav', 'ciyu-paper-jumper');
  const tocBtns: HTMLButtonElement[] = [];
  let activeTocIdx = 0;
  TOC_ITEMS.forEach((item, idx) => {
    const active = props.activeSection === item.id;
    if (active) activeTocIdx = idx;
    const btn = el('button', 'ciyu-jump-btn', item.label);
    btn.type = 'button';
    btn.setAttribute('aria-current', String(active));
    tocBtns.push(btn);
    toc.appendChild(btn);
  });
  const tocLens = attachLiquidLens({
    container: toc,
    buttons: tocBtns,
    activeIndex: activeTocIdx,
    cacheKey: 'cet6-paper-jumper',
    allowReselect: true,
    onSelect: (idx) => {
      const picked = TOC_ITEMS[idx];
      if (!picked) return;
      setPendingJumpSection(picked.id);
      pauseScrollSpyFor(650);
      tocBtns.forEach((b, i) => b.setAttribute('aria-current', String(i === idx)));
      emitPaperFocusSync(picked.id);
      callbacks.onJumpSection?.(picked.id);
      // 若回调未触发重绘（例如重复点击当前分节），立即消费并滚动
      if (getPendingJumpSection() === picked.id) {
        setPendingJumpSection(null);
        scheduleFrame(root, () => {
          scrollToPaperSection(picked.id);
        });
      }
    },
  });
  const tocLensCleanup = () => tocLens.destroy?.();
  tocWrap.appendChild(toc);
  host.appendChild(tocWrap);

  // 滚动联动（Scroll-Spy）+ 窄栏横滑目录双向渐隐提示：使用宿主窗口 rAF（Popout 多窗安全）并完整回收句柄
  let scrollSpyCleanup: (() => void) | null = null;
  const doc = root.ownerDocument;
  if (doc) {
    const targetWin = doc.defaultView || window;
    let spyIdx = activeTocIdx;
    let spyCarefulIdx = -1;
    let spyRaf = 0;
    let fadeRaf = 0;
    let lastScroller: HTMLElement | null = null;
    const syncTocFade = () => {
      fadeRaf = 0;
      if (!toc.isConnected) return;
      const maxScroll = toc.scrollWidth - toc.clientWidth;
      const overflow = maxScroll > 2;
      toc.dataset.fadeLeft = overflow && toc.scrollLeft > 2 ? 'true' : 'false';
      toc.dataset.fadeRight = overflow && toc.scrollLeft < maxScroll - 2 ? 'true' : 'false';
    };
    const scheduleTocFade = () => {
      if (!fadeRaf) fadeRaf = targetWin.requestAnimationFrame(syncTocFade);
    };
    toc.addEventListener('scroll', scheduleTocFade, { passive: true });
    targetWin.addEventListener('resize', scheduleTocFade, { passive: true });
    scheduleTocFade();
    const syncSpy = () => {
      spyRaf = 0;
      if (!toc.isConnected || isScrollSpyPaused()) return;
      const scroller =
        lastScroller && lastScroller.isConnected ? lastScroller : findPaperScroller(tocWrap);
      if (!scroller) return;
      const sRect = scroller.getBoundingClientRect();
      const tocH = Math.ceil(tocWrap.getBoundingClientRect().height || 48);
      const probeY = sRect.top + tocH + 44;
      let matchedIdx = 0;
      for (let i = 0; i < TOC_ITEMS.length; i++) {
        const secEl = host.querySelector<HTMLElement>(`[data-paper-section="${TOC_ITEMS[i].id}"]`);
        if (!secEl) continue;
        const r = secEl.getBoundingClientRect();
        if (r.top <= probeY) matchedIdx = i;
      }
      // 滚动到最底部时自动激活末项（参考答案）
      if (
        scroller.scrollTop > 20 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 24
      ) {
        matchedIdx = TOC_ITEMS.length - 1;
      }
      const matchedSection = TOC_ITEMS[matchedIdx]?.id ?? 'writing';
      let nextCarefulIdx = -1;
      if (matchedSection === 'careful') {
        const psgNodes = host.querySelectorAll<HTMLElement>('[data-careful-passage]');
        psgNodes.forEach((node) => {
          const pIdx = Number(node.dataset.carefulPassage);
          if (Number.isFinite(pIdx) && node.getBoundingClientRect().top <= probeY + 28) {
            nextCarefulIdx = pIdx;
          }
        });
        if (nextCarefulIdx < 0) nextCarefulIdx = 0;
      }
      const sectionChanged = matchedIdx !== spyIdx;
      const carefulChanged = matchedSection === 'careful' && nextCarefulIdx !== spyCarefulIdx;
      if (sectionChanged) {
        spyIdx = matchedIdx;
        tocBtns.forEach((b, i) => b.setAttribute('aria-current', String(i === matchedIdx)));
        tocLens.setActive(matchedIdx, false);
        const activeBtn = tocBtns[matchedIdx];
        if (activeBtn && toc.scrollWidth > toc.clientWidth + 4) {
          const targetScroll = Math.max(
            0,
            activeBtn.offsetLeft - (toc.clientWidth - activeBtn.offsetWidth) / 2
          );
          toc.scrollTo?.({ left: targetScroll, behavior: scrollBehaviorFor(toc) });
        }
      }
      if (sectionChanged || carefulChanged) {
        spyCarefulIdx = nextCarefulIdx;
        emitPaperFocusSync(
          matchedSection,
          matchedSection === 'careful' && nextCarefulIdx >= 0
            ? { carefulPassageIdx: nextCarefulIdx }
            : undefined
        );
      }
    };
    const onCaptureScroll = (ev: Event) => {
      const t = ev.target;
      if (!isHtmlElementNode(t) || !tocWrap.isConnected || !t.contains(tocWrap)) return;
      lastScroller = t;
      if (!spyRaf) spyRaf = targetWin.requestAnimationFrame(syncSpy);
    };
    doc.addEventListener('scroll', onCaptureScroll, { passive: true, capture: true });
    scrollSpyCleanup = () => {
      doc.removeEventListener('scroll', onCaptureScroll, true);
      toc.removeEventListener('scroll', scheduleTocFade);
      targetWin.removeEventListener('resize', scheduleTocFade);
      if (spyRaf) {
        targetWin.cancelAnimationFrame(spyRaf);
        spyRaf = 0;
      }
      if (fadeRaf) {
        targetWin.cancelAnimationFrame(fadeRaf);
        fadeRaf = 0;
      }
    };
  }

  // 仅在交卷判分后呈现简洁成绩单、多刷进步对比条与元认知校准（超矫正高信心误判 + 低信心蒙对预警）
  if (props.graded) {
    if (props.scoreHistory) {
      const sh = props.scoreHistory;
      const scoreBanner = el('div', 'ciyu-surface ciyu-paper-score-banner');
      const scoreLeft = el('div', 'ciyu-paper-score-left');
      scoreLeft.append(
        el('strong', 'ciyu-paper-score-num', `客观题 ${sh.latestScore} / 497`),
        el('span', 'ciyu-paper-score-meta', `第 ${sh.attemptCount} 次作答`)
      );
      if (sh.attemptCount >= 2 && !sh.isNewBest) {
        scoreLeft.appendChild(el('span', 'ciyu-paper-score-meta', `最高 ${sh.bestScore}`));
      }
      const scoreRight = el('div', 'ciyu-paper-score-badges');
      if (typeof sh.deltaFromPrev === 'number') {
        const deltaCls =
          sh.deltaFromPrev > 0
            ? 'ciyu-score-delta-pill ciyu-score-delta-pill--up'
            : sh.deltaFromPrev < 0
              ? 'ciyu-score-delta-pill ciyu-score-delta-pill--down'
              : 'ciyu-score-delta-pill';
        const deltaText =
          sh.deltaFromPrev > 0
            ? `较上次 +${sh.deltaFromPrev} 分 ↑`
            : sh.deltaFromPrev < 0
              ? `较上次 ${sh.deltaFromPrev} 分 ↓`
              : '与上次持平';
        scoreRight.appendChild(el('span', deltaCls, deltaText));
      }
      if (sh.isNewBest) {
        scoreRight.appendChild(
          el('span', 'ciyu-score-delta-pill ciyu-score-delta-pill--best', '刷新个人最高分')
        );
      }
      scoreBanner.append(scoreLeft, scoreRight);
      host.appendChild(scoreBanner);
    }

    const gradeStrip = el('div', 'ciyu-banner ciyu-banner--ok ciyu-grade-summary-strip');
    const gradeLeft = el('div', 'ciyu-banner-main');
    const parts = [`已判分：作答 ${answered.length} 题，答错 ${wrongAnswered.length} 题`];
    if (highConfWrong.length > 0) parts.push(`高信心误判 ${highConfWrong.length} 题`);
    if (luckyGuesses.length > 0) parts.push(`蒙对预警 ${luckyGuesses.length} 题`);
    gradeLeft.appendChild(el('span', undefined, parts.join(' · ')));
    gradeStrip.appendChild(gradeLeft);

    const gradeBtns = el('div', 'ciyu-paper-actions');
    if (luckyGuesses.length > 0 && callbacks.onAddLuckyGuessesToMistakes) {
      const luckyBtn = el(
        'button',
        'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
        `归集 ${luckyGuesses.length} 道蒙对预警`
      );
      luckyBtn.type = 'button';
      luckyBtn.title = '低信心蒙对的题记忆极脆弱，建议纳入错题本间隔重测';
      luckyBtn.addEventListener('click', () => callbacks.onAddLuckyGuessesToMistakes?.());
      gradeBtns.appendChild(luckyBtn);
    }
    if (wrongAnswered.length > 0) {
      const batchWrongBtn = el(
        'button',
        'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
        `归集 ${wrongAnswered.length} 道错题`
      );
      batchWrongBtn.type = 'button';
      batchWrongBtn.addEventListener('click', () => callbacks.onAddAllWrongToMistakes?.());
      gradeBtns.appendChild(batchWrongBtn);
    }
    if (gradeBtns.childElementCount > 0) gradeStrip.appendChild(gradeBtns);
    host.appendChild(gradeStrip);
  }

  return { tocLensCleanup, scrollSpyCleanup };
}
