import { el } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import { buildExamWritingGraderCard } from '../ExamWritingGrader';
import type { MistakeActionParams } from './exam-choice-card';
import type { PendingGradeConfirm } from './exam-paper-header';
import type {
  ExamChoiceQuestion,
  ExamPaperDocument,
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  MistakeQuestionType,
} from '../../types';

export interface ReadingWritingContext {
  root: HTMLElement;
  host: HTMLElement;
  paper: ExamPaperDocument;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  isPassageOnlyDual: boolean;
  matchingGraded: boolean;
  carefulGraded: boolean;
  armedResetKey: string | null;
  pendingGradeConfirm: PendingGradeConfirm | null;
  getFocusedStandaloneQNo: () => number | null;
  setFocusedStandaloneQNo: (no: number | null) => void;
  armResetConfirm: (key: string) => void;
  clearArmedReset: () => void;
  setPendingGradeConfirm: (next: PendingGradeConfirm | null) => void;
  scrollToQuestionNumber: (qNo: number) => void;
  emitPaperFocusSync: (
    section: ExamPaperSectionId,
    extra?: { carefulPassageIdx?: number; matchLetter?: string; blankNo?: number }
  ) => void;
  createMistakeActionControl: (params: MistakeActionParams) => HTMLElement;
  renderChoiceQuestion: (
    paperId: string,
    q: ExamChoiceQuestion,
    qType: MistakeQuestionType,
    twoColOptions?: boolean
  ) => HTMLLIElement;
  render: () => void;
}

/** 3. Part I · 写作 */
export function buildWritingSection(
  ctx: Pick<ReadingWritingContext, 'paper' | 'props' | 'callbacks'>
): HTMLElement {
  const { paper, props, callbacks } = ctx;
  const writingSec = el('section', 'ciyu-surface ciyu-paper-section');
  writingSec.dataset.paperSection = 'writing';
  writingSec.dataset.blockId = paper.writing.blockId;
  writingSec.append(
    el('h4', undefined, 'Part I · Writing'),
    el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.writing.directions),
    el('p', 'ciyu-paper-prose ciyu-selectable-prose', paper.writing.prompt)
  );
  if (props.dualPaneRole !== 'passage') {
    writingSec.appendChild(
      buildExamWritingGraderCard({
        paperId: paper.paperId,
        kind: 'writing',
        promptText: `${paper.writing.directions}\n${paper.writing.prompt}`,
        referenceText: paper.writing.sampleEssay,
        grade: props.writingGrades?.[`${paper.paperId}:writing`] ?? null,
        callbacks,
      })
    );
  }
  return writingSec;
}

/** 6. Part III · Section B 段落匹配（保留段落字母 A–N；双屏模式左屏专注原文，右屏承接 36–45 题与译文） */
export function buildMatchingSection(ctx: ReadingWritingContext): HTMLElement {
  const {
    root,
    host,
    paper,
    props,
    callbacks,
    isPassageOnlyDual,
    matchingGraded,
    armedResetKey,
    pendingGradeConfirm,
    getFocusedStandaloneQNo,
    setFocusedStandaloneQNo,
    armResetConfirm,
    clearArmedReset,
    setPendingGradeConfirm,
    scrollToQuestionNumber,
    emitPaperFocusSync,
    createMistakeActionControl,
    render,
  } = ctx;

  const matchingSec = el('section', 'ciyu-surface ciyu-paper-section');
  matchingSec.dataset.paperSection = 'matching';
  const matchHead = el('div', 'ciyu-bc-header');
  const matchTitleWrap = el('div', 'ciyu-bc-title-wrap');
  matchTitleWrap.appendChild(el('h4', undefined, 'Part III · Section B（长篇阅读段落匹配）'));
  const mFirstNo = paper.matching.questions[0]?.number;
  const mLastNo = paper.matching.questions[paper.matching.questions.length - 1]?.number;
  const mRangeLabel =
    mFirstNo && mLastNo
      ? mFirstNo === mLastNo
        ? `第 ${mFirstNo} 题`
        : `${mFirstNo}–${mLastNo} 题`
      : '段落匹配';
  if (isPassageOnlyDual) {
    matchTitleWrap.appendChild(
      el('span', 'ciyu-dual-reading-badge', `左原文 · 右侧作答 ${mRangeLabel}`)
    );
  }
  matchHead.appendChild(matchTitleWrap);
  const mFilledCount = paper.matching.questions.filter((q) => Boolean(q.selectedKey)).length;
  if (!isPassageOnlyDual) {
    const matchTools = el('div', 'ciyu-bc-header-tools');
    if (callbacks.onResetReadingSection && (mFilledCount > 0 || matchingGraded)) {
      const isArmed = armedResetKey === 'matching-head';
      const clearMBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认清空' : matchingGraded ? '清空重做' : '清空答案'
      );
      clearMBtn.type = 'button';
      clearMBtn.title = isArmed ? '3.5 秒内再次点击以清空段落匹配作答' : '一键清空段落匹配的全部作答';
      clearMBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          callbacks.onResetReadingSection?.('matching');
        } else {
          armResetConfirm('matching-head');
        }
      });
      matchTools.appendChild(clearMBtn);
    }
    if (callbacks.onCheckReadingSection && !matchingGraded) {
      const btn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '核对答案');
      btn.type = 'button';
      btn.title = '单独判分段落匹配';
      btn.addEventListener('click', () => {
        const missing = paper.matching.questions.filter((q) => !q.selectedKey);
        if (missing.length > 0) {
          setPendingGradeConfirm({
            scope: 'matching',
            missingCount: missing.length,
            firstMissingNo: missing[0]?.number ?? null,
          });
          render();
          return;
        }
        setPendingGradeConfirm(null);
        callbacks.onCheckReadingSection?.('matching');
      });
      matchTools.appendChild(btn);
    }
    if (matchTools.childElementCount > 0) matchHead.appendChild(matchTools);
  }
  matchingSec.append(
    matchHead,
    el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.matching.directions)
  );
  if (pendingGradeConfirm && pendingGradeConfirm.scope === 'matching' && !matchingGraded && !isPassageOnlyDual) {
    const cb = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
    const cm = el('div', 'ciyu-banner-main');
    cm.append(
      createIcon('alert-circle', 'sm'),
      el('span', undefined, `段落匹配还有 ${pendingGradeConfirm.missingCount} 题未答，确定现在核对吗？`)
    );
    const ca = el('div', 'ciyu-paper-actions');
    if (pendingGradeConfirm.firstMissingNo !== null) {
      const no = pendingGradeConfirm.firstMissingNo;
      const lb = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位第 ${no} 题`);
      lb.type = 'button';
      lb.addEventListener('click', () => {
        setPendingGradeConfirm(null);
        setFocusedStandaloneQNo(no);
        render();
        window.requestAnimationFrame(() => scrollToQuestionNumber(no));
      });
      ca.appendChild(lb);
    }
    const fb = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然核对');
    fb.type = 'button';
    fb.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      callbacks.onCheckReadingSection?.('matching');
    });
    const xb = el('button', 'ciyu-mini-btn', '取消');
    xb.type = 'button';
    xb.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      render();
    });
    ca.append(fb, xb);
    cb.append(cm, ca);
    matchingSec.appendChild(cb);
  }
  if (matchingGraded && !isPassageOnlyDual) {
    const mTotal = paper.matching.questions.length;
    const mCorrect = paper.matching.questions.filter((q) => q.selectedKey === q.answerKey).length;
    const mWrong = mTotal - mCorrect;
    const mPct = mTotal > 0 ? Math.round((mCorrect / mTotal) * 100) : 0;
    const mStrip = el('div', 'ciyu-bc-score-strip');
    mStrip.appendChild(
      el(
        'span',
        'ciyu-bc-score-text',
        `段落匹配核对完成：答对 ${mCorrect} / ${mTotal}（正确率 ${mPct}% · 约 ${(mCorrect * 7.1).toFixed(1)} / ${(mTotal * 7.1).toFixed(1)} 分）`
      )
    );
    const mActs = el('div', 'ciyu-bc-score-actions');
    if (mWrong > 0 && callbacks.onAddSectionWrongToMistakes) {
      const wBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${mWrong})`);
      wBtn.type = 'button';
      wBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('matching'));
      mActs.appendChild(wBtn);
    }
    if (callbacks.onResetReadingSection) {
      const isArmed = armedResetKey === 'matching-strip';
      const rBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认清空' : '清空重做'
      );
      rBtn.type = 'button';
      rBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          callbacks.onResetReadingSection?.('matching');
        } else {
          armResetConfirm('matching-strip');
        }
      });
      mActs.appendChild(rBtn);
    }
    mStrip.appendChild(mActs);
    matchingSec.appendChild(mStrip);
  }
  for (const p of paper.matching.paragraphs) {
    const pEl = el('p', 'ciyu-paper-prose ciyu-selectable-prose');
    pEl.dataset.matchLetter = p.letter;
    pEl.append(
      el('strong', 'ciyu-option-key', `${p.letter}) `),
      document.createTextNode(p.text)
    );
    if (isPassageOnlyDual) {
      pEl.addEventListener('click', () => {
        const sel = root.ownerDocument?.getSelection?.();
        if (sel && !sel.isCollapsed) return;
        emitPaperFocusSync('matching', { matchLetter: p.letter });
      });
    }
    matchingSec.appendChild(pEl);
  }
  if (!isPassageOnlyDual) {
    const matchList = el('div', 'ciyu-question-list');
    for (const mq of paper.matching.questions) {
      const isTarget = props.highlightedQuestionBlockId === mq.blockId;
      const isFocused = getFocusedStandaloneQNo() === mq.number;
      const row = el(
        'div',
        [
          'ciyu-question-item',
          isTarget ? 'ciyu-block-highlight' : '',
          isFocused ? 'ciyu-question-item--focused' : '',
        ]
          .filter(Boolean)
          .join(' ')
      );
      row.dataset.blockId = mq.blockId;
      row.dataset.qNo = String(mq.number);
      row.id = mq.blockId;
      row.tabIndex = 0;
      row.addEventListener('click', () => {
        if (getFocusedStandaloneQNo() !== mq.number) {
          setFocusedStandaloneQNo(mq.number);
          host.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
            n.classList.remove('ciyu-question-item--focused')
          );
          row.classList.add('ciyu-question-item--focused');
        }
      });
      const head = el('div', 'ciyu-question-head-row');
      head.appendChild(
        el('p', 'ciyu-question-stem ciyu-selectable-prose', `${mq.number}. ${mq.statement}`)
      );

      const rightWrap = el('div', 'ciyu-paper-actions');
      let matchPickerCls = 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm ciyu-exam-picker';
      if (matchingGraded && mq.selectedKey && mq.selectedKey === mq.answerKey) {
        matchPickerCls += ' ciyu-exam-picker--correct';
      } else if (matchingGraded && mq.selectedKey !== mq.answerKey) {
        matchPickerCls += ' ciyu-exam-picker--wrong';
      } else if (mq.selectedKey) {
        matchPickerCls += ' ciyu-exam-picker--filled';
      }
      const matchPickerBtn = el('button', matchPickerCls);
      matchPickerBtn.type = 'button';
      matchPickerBtn.setAttribute('aria-haspopup', 'menu');
      matchPickerBtn.setAttribute('aria-expanded', 'false');
      matchPickerBtn.append(
        el('span', 'ciyu-apple-menu-picker-label', mq.selectedKey ? `段落 ${mq.selectedKey}` : '段落'),
        createIcon('chevron-down', 'sm')
      );
      matchPickerBtn.addEventListener('click', () => {
        const menuItems: AppleMenuItem[] = [];
        if (mq.selectedKey) {
          menuItems.push(
            {
              label: '清空选择',
              icon: 'x',
              onSelect: () => callbacks.onAnswerObjective?.(mq.number, ''),
            },
            { type: 'separator' }
          );
        }
        for (const p of paper.matching.paragraphs) {
          const preview = p.text.replace(/\s+/g, ' ').trim();
          menuItems.push({
            label: `段落 ${p.letter}`,
            subtitle: preview.length > 28 ? `${preview.slice(0, 28)}…` : preview,
            checked: mq.selectedKey === p.letter,
            onSelect: () => callbacks.onAnswerObjective?.(mq.number, p.letter),
          });
        }
        toggleAppleMenu(matchPickerBtn, menuItems, { align: 'right', minWidth: 224 });
      });

      rightWrap.append(
        matchPickerBtn,
        createMistakeActionControl({
          paperId: paper.paperId,
          questionNumber: mq.number,
          blockId: mq.blockId,
          questionType: 'matching',
          stemPreview: mq.statement,
          myAnswer: mq.selectedKey || '未作答',
          correctAnswer: mq.answerKey,
        })
      );
      head.appendChild(rightWrap);
      row.appendChild(head);
      matchList.appendChild(row);
    }
    matchingSec.appendChild(matchList);
  }
  return matchingSec;
}

/** 7. Part III · Section C 仔细阅读（双屏模式左屏专注文章，右屏承接 46–55 题与完整译文对照） */
export function buildCarefulReadingSection(ctx: ReadingWritingContext): HTMLElement {
  const {
    root,
    host,
    paper,
    callbacks,
    isPassageOnlyDual,
    carefulGraded,
    armedResetKey,
    pendingGradeConfirm,
    getFocusedStandaloneQNo,
    setFocusedStandaloneQNo,
    armResetConfirm,
    clearArmedReset,
    setPendingGradeConfirm,
    scrollToQuestionNumber,
    emitPaperFocusSync,
    renderChoiceQuestion,
    render,
  } = ctx;

  const carefulSec = el('section', 'ciyu-surface ciyu-paper-section');
  carefulSec.dataset.paperSection = 'careful';
  const carefulHead = el('div', 'ciyu-bc-header');
  const carefulTitleWrap = el('div', 'ciyu-bc-title-wrap');
  carefulTitleWrap.appendChild(
    el(
      'h4',
      undefined,
      isPassageOnlyDual
        ? 'Part III · Section C（仔细阅读）'
        : 'Part III · Section C（仔细阅读 · 题随文后）'
    )
  );
  const carefulAllQs = paper.carefulReading.passages.flatMap((p) => p.questions);
  const cFirstNo = carefulAllQs[0]?.number;
  const cLastNo = carefulAllQs[carefulAllQs.length - 1]?.number;
  const cRangeLabel =
    cFirstNo && cLastNo
      ? cFirstNo === cLastNo
        ? `第 ${cFirstNo} 题`
        : `${cFirstNo}–${cLastNo} 题`
      : '仔细阅读';
  if (isPassageOnlyDual) {
    carefulTitleWrap.appendChild(
      el('span', 'ciyu-dual-reading-badge', `左原文 · 右侧作答 ${cRangeLabel}`)
    );
  }
  carefulHead.appendChild(carefulTitleWrap);
  const cFilledCount = carefulAllQs.filter((q) => Boolean(q.selectedKey)).length;
  if (!isPassageOnlyDual) {
    const carefulTools = el('div', 'ciyu-bc-header-tools');
    if (callbacks.onResetReadingSection && (cFilledCount > 0 || carefulGraded)) {
      const isArmed = armedResetKey === 'careful-head';
      const clearCBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认清空' : carefulGraded ? '清空重做' : '清空答案'
      );
      clearCBtn.type = 'button';
      clearCBtn.title = isArmed ? '3.5 秒内再次点击以清空仔细阅读作答' : '一键清空仔细阅读的全部作答';
      clearCBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          callbacks.onResetReadingSection?.('careful');
        } else {
          armResetConfirm('careful-head');
        }
      });
      carefulTools.appendChild(clearCBtn);
    }
    if (callbacks.onCheckReadingSection && !carefulGraded) {
      const btn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '核对答案');
      btn.type = 'button';
      btn.title = '单独判分仔细阅读';
      btn.addEventListener('click', () => {
        const missing = carefulAllQs.filter((q) => !q.selectedKey);
        if (missing.length > 0) {
          setPendingGradeConfirm({
            scope: 'careful',
            missingCount: missing.length,
            firstMissingNo: missing[0]?.number ?? null,
          });
          render();
          return;
        }
        setPendingGradeConfirm(null);
        callbacks.onCheckReadingSection?.('careful');
      });
      carefulTools.appendChild(btn);
    }
    if (carefulTools.childElementCount > 0) carefulHead.appendChild(carefulTools);
  }
  carefulSec.append(
    carefulHead,
    el(
      'blockquote',
      'ciyu-directions-box ciyu-selectable-prose',
      paper.carefulReading.directions
    )
  );
  if (pendingGradeConfirm && pendingGradeConfirm.scope === 'careful' && !carefulGraded && !isPassageOnlyDual) {
    const cb = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
    const cm = el('div', 'ciyu-banner-main');
    cm.append(
      createIcon('alert-circle', 'sm'),
      el('span', undefined, `仔细阅读还有 ${pendingGradeConfirm.missingCount} 题未答，确定现在核对吗？`)
    );
    const ca = el('div', 'ciyu-paper-actions');
    if (pendingGradeConfirm.firstMissingNo !== null) {
      const no = pendingGradeConfirm.firstMissingNo;
      const lb = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位第 ${no} 题`);
      lb.type = 'button';
      lb.addEventListener('click', () => {
        setPendingGradeConfirm(null);
        setFocusedStandaloneQNo(no);
        render();
        window.requestAnimationFrame(() => scrollToQuestionNumber(no));
      });
      ca.appendChild(lb);
    }
    const fb = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然核对');
    fb.type = 'button';
    fb.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      callbacks.onCheckReadingSection?.('careful');
    });
    const xb = el('button', 'ciyu-mini-btn', '取消');
    xb.type = 'button';
    xb.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      render();
    });
    ca.append(fb, xb);
    cb.append(cm, ca);
    carefulSec.appendChild(cb);
  }
  if (carefulGraded && !isPassageOnlyDual) {
    const cQs = paper.carefulReading.passages.flatMap((p) => p.questions);
    const cCorrect = cQs.filter((q) => q.selectedKey === q.answerKey).length;
    const cWrong = cQs.length - cCorrect;
    const cPct = cQs.length > 0 ? Math.round((cCorrect / cQs.length) * 100) : 0;
    const cStrip = el('div', 'ciyu-bc-score-strip');
    cStrip.appendChild(
      el(
        'span',
        'ciyu-bc-score-text',
        `仔细阅读核对完成：答对 ${cCorrect} / ${cQs.length}（正确率 ${cPct}% · 约 ${(cCorrect * 14.2).toFixed(1)} / ${(cQs.length * 14.2).toFixed(1)} 分）`
      )
    );
    const cActs = el('div', 'ciyu-bc-score-actions');
    if (cWrong > 0 && callbacks.onAddSectionWrongToMistakes) {
      const wBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${cWrong})`);
      wBtn.type = 'button';
      wBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('careful'));
      cActs.appendChild(wBtn);
    }
    if (callbacks.onResetReadingSection) {
      const isArmed = armedResetKey === 'careful-strip';
      const rBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认清空' : '清空重做'
      );
      rBtn.type = 'button';
      rBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          callbacks.onResetReadingSection?.('careful');
        } else {
          armResetConfirm('careful-strip');
        }
      });
      cActs.appendChild(rBtn);
    }
    cStrip.appendChild(cActs);
    carefulSec.appendChild(cStrip);
  }

  paper.carefulReading.passages.forEach((passage, pIdx) => {
    const pWrap = el('div', 'ciyu-detail-block');
    pWrap.dataset.carefulPassage = String(pIdx);
    if (isPassageOnlyDual) {
      pWrap.addEventListener('click', () => {
        const sel = root.ownerDocument?.getSelection?.();
        if (sel && !sel.isCollapsed) return;
        emitPaperFocusSync('careful', { carefulPassageIdx: pIdx });
      });
    }
    pWrap.appendChild(el('strong', 'ciyu-settings-title', passage.title));
    for (const para of passage.paragraphs) {
      pWrap.appendChild(el('p', 'ciyu-paper-prose ciyu-selectable-prose', para));
    }
    if (!isPassageOnlyDual) {
      const qList = el('ol', 'ciyu-question-list');
      for (const q of passage.questions) {
        const itemEl = renderChoiceQuestion(paper.paperId, q, 'careful_reading', true);
        itemEl.dataset.qNo = String(q.number);
        itemEl.tabIndex = 0;
        if (getFocusedStandaloneQNo() === q.number) itemEl.classList.add('ciyu-question-item--focused');
        itemEl.addEventListener('click', () => {
          if (getFocusedStandaloneQNo() !== q.number) {
            setFocusedStandaloneQNo(q.number);
            host.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
              n.classList.remove('ciyu-question-item--focused')
            );
            itemEl.classList.add('ciyu-question-item--focused');
          }
        });
        qList.appendChild(itemEl);
      }
      pWrap.appendChild(qList);
    }
    carefulSec.appendChild(pWrap);
  });

  return carefulSec;
}

/** 8. Part IV · 汉译英 */
export function buildTranslationSection(
  ctx: Pick<ReadingWritingContext, 'paper' | 'props' | 'callbacks'>
): HTMLElement {
  const { paper, props, callbacks } = ctx;
  const transSec = el('section', 'ciyu-surface ciyu-paper-section');
  transSec.dataset.paperSection = 'translation';
  transSec.dataset.blockId = paper.translation.blockId;
  transSec.append(
    el('h4', undefined, 'Part IV · Translation（汉译英）'),
    el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.translation.directions),
    el('p', 'ciyu-paper-prose', paper.translation.sourceZh)
  );
  if (props.dualPaneRole !== 'passage') {
    transSec.appendChild(
      buildExamWritingGraderCard({
        paperId: paper.paperId,
        kind: 'translation',
        promptText: `${paper.translation.directions}\n${paper.translation.sourceZh}`,
        referenceText: paper.translation.referenceEn,
        grade: props.writingGrades?.[`${paper.paperId}:translation`] ?? null,
        callbacks,
      })
    );
  }
  return transSec;
}

/** 9. 参考答案、解析与参考译文（默认折叠） */
export function buildAnswersSection(
  ctx: Pick<ReadingWritingContext, 'paper' | 'props' | 'callbacks'>
): HTMLElement {
  const { paper, props, callbacks } = ctx;
  const ansSec = el('section', 'ciyu-surface ciyu-paper-section');
  ansSec.dataset.paperSection = 'answers';
  ansSec.appendChild(el('h4', undefined, '参考答案、解析与参考译文'));

  const toggleAns = el('button', 'ciyu-disclosure-btn');
  toggleAns.type = 'button';
  toggleAns.setAttribute('aria-expanded', String(props.answersExpanded));
  toggleAns.appendChild(
    el(
      'span',
      undefined,
      props.answersExpanded
        ? '收起参考答案、客观题解析与参考译文'
        : '展开参考答案、客观题解析与参考译文（默认折叠）'
    )
  );
  const chev = createIcon('chevron-down', 'sm');
  chev.classList.add('ciyu-disclosure-chevron');
  toggleAns.appendChild(chev);
  toggleAns.addEventListener('click', () =>
    callbacks.onToggleAnswers?.(!props.answersExpanded)
  );
  ansSec.appendChild(toggleAns);

  if (props.answersExpanded) {
    const table = el('table', 'ciyu-answer-table');
    const thead = el('thead');
    const hr = el('tr');
    hr.append(
      el('th', undefined, '分节'),
      el('th', undefined, '题号'),
      el('th', undefined, '参考答案')
    );
    thead.appendChild(hr);
    const tbody = el('tbody');
    for (const row of paper.answerSummaryRows) {
      const tr = el('tr');
      tr.append(
        el('td', undefined, row.sectionLabel),
        el('td', undefined, row.rangeLabel),
        el('td', undefined, row.answersText)
      );
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    ansSec.appendChild(table);

    if (paper.writing.sampleEssay) {
      const wBox = el('div', 'ciyu-answer-box');
      wBox.append(
        el('strong', undefined, 'Part I 写作参考范文'),
        el('p', 'ciyu-paper-prose ciyu-selectable-prose', paper.writing.sampleEssay)
      );
      ansSec.appendChild(wBox);
    }
    if (paper.translation.referenceEn) {
      const tBox = el('div', 'ciyu-answer-box');
      tBox.append(
        el('strong', undefined, 'Part IV 翻译参考译文'),
        el('p', 'ciyu-paper-prose ciyu-selectable-prose', paper.translation.referenceEn)
      );
      ansSec.appendChild(tBox);
    }
  }
  return ansSec;
}
