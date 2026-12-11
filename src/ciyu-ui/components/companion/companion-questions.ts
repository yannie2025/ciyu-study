import { el } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import type { MistakeControlPayload } from './companion-helpers';
import type {
  ExamChoiceQuestion,
  ExamPaperDocument,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
} from '../../types';

export interface CompanionQuestionsContext {
  root: HTMLElement;
  bodyHost: HTMLElement;
  paper: ExamPaperDocument;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  eliminatedOptions: Set<string>;
  armedResetKey: string | null;
  armResetConfirm: (key: string) => void;
  clearArmedReset: () => void;
  getFocusedMatchNo: () => number | null;
  setFocusedMatchNo: (no: number | null) => void;
  getFocusedCarefulNo: () => number | null;
  setFocusedCarefulNo: (no: number | null) => void;
  createMistakeControl: (payload: MistakeControlPayload) => HTMLElement;
  render: () => void;
}

function renderChoiceQuestion(ctx: CompanionQuestionsContext, paperId: string, q: ExamChoiceQuestion): HTMLElement {
  const {
    root,
    bodyHost,
    props,
    callbacks,
    eliminatedOptions,
    getFocusedCarefulNo,
    setFocusedCarefulNo,
    createMistakeControl,
    render,
  } = ctx;

  const isTarget = props.highlightedQuestionBlockId === q.blockId;
  const isFocused = getFocusedCarefulNo() === q.number;
  const item = el(
    'div',
    [
      'ciyu-question-item',
      isTarget ? 'ciyu-block-highlight' : '',
      isFocused ? 'ciyu-question-item--focused' : '',
    ]
      .filter(Boolean)
      .join(' ')
  );
  item.dataset.blockId = q.blockId;
  item.dataset.qNo = String(q.number);
  item.tabIndex = 0;
  item.addEventListener('click', () => {
    if (getFocusedCarefulNo() !== q.number) {
      setFocusedCarefulNo(q.number);
      bodyHost.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
        n.classList.remove('ciyu-question-item--focused')
      );
      item.classList.add('ciyu-question-item--focused');
    }
  });

  const headRow = el('div', 'ciyu-question-head-row');
  headRow.appendChild(
    el('p', 'ciyu-question-stem ciyu-selectable-prose', `${q.number}. ${q.stem}`)
  );

  const actions = el('div', 'ciyu-question-head-actions');
  const uncertainSet = new Set(props.uncertainQuestions ?? []);
  const isUncertain = uncertainSet.has(q.number);
  if (callbacks.onToggleUncertainQuestion) {
    const uncBtn = el(
      'button',
      isUncertain ? 'ciyu-mini-btn ciyu-mini-btn--warn' : 'ciyu-mini-btn'
    );
    uncBtn.type = 'button';
    uncBtn.setAttribute('aria-pressed', String(isUncertain));
    uncBtn.title = isUncertain ? '已标记拿不准（点击取消）' : '标记拿不准 / 蒙的';
    uncBtn.append(createIcon('flag', 'sm'), el('span', undefined, isUncertain ? '拿不准' : '存疑'));
    uncBtn.addEventListener('click', () => callbacks.onToggleUncertainQuestion?.(q.number));
    actions.appendChild(uncBtn);
  }

  const qTrans = props.questionTranslations?.[q.blockId];
  const showTrans = qTrans?.status === 'ready' && qTrans.visible;
  const loadingTrans = qTrans?.status === 'loading';
  if (callbacks.onToggleQuestionTranslation) {
    const trBtn = el(
      'button',
      showTrans ? 'ciyu-translate-chip ciyu-translate-chip--active' : 'ciyu-translate-chip'
    );
    trBtn.type = 'button';
    trBtn.disabled = loadingTrans;
    trBtn.append(
      createIcon('languages', 'sm'),
      el('span', undefined, loadingTrans ? '译…' : showTrans ? '藏译' : '译文')
    );
    trBtn.addEventListener('click', () => callbacks.onToggleQuestionTranslation?.(q));
    actions.appendChild(trBtn);
  }

  actions.appendChild(
    createMistakeControl({
      paperId,
      questionNumber: q.number,
      blockId: q.blockId,
      questionType: 'careful_reading',
      stemPreview: q.stem,
      options: q.options.map((o) => ({ key: o.key, text: o.text })),
      myAnswer: q.selectedKey ?? '未作答',
      correctAnswer: q.answerKey,
    })
  );
  headRow.appendChild(actions);
  item.appendChild(headRow);

  if (showTrans && qTrans?.stemZh) {
    item.appendChild(el('p', 'ciyu-question-stem-zh', qTrans.stemZh));
  }

  const optList = el('div', 'ciyu-option-list');
  const carefulGraded = props.graded || (props.checkedSections?.includes('careful') ?? false);
  for (const opt of q.options) {
    const selected = q.selectedKey === opt.key;
    const elimKey = `${paperId}:${q.number}:${opt.key}`;
    const eliminated = !selected && eliminatedOptions.has(elimKey);
    let optCls = 'ciyu-option-btn';
    if (carefulGraded && opt.key === q.answerKey) optCls += ' ciyu-option-btn--correct';
    else if (carefulGraded && selected && opt.key !== q.answerKey) optCls += ' ciyu-option-btn--wrong';
    if (eliminated) optCls += ' ciyu-option-btn--eliminated';

    const optBtn = el('button', optCls);
    optBtn.type = 'button';
    optBtn.setAttribute('aria-pressed', String(selected));
    optBtn.title = eliminated ? '已排除（右键恢复 / 左键选择）' : '左键选择 · 右键划掉排除';

    const optBody = el('span', 'ciyu-option-body');
    optBody.appendChild(el('span', 'ciyu-option-en ciyu-selectable-prose', opt.text));
    const optZh = showTrans ? qTrans?.optionsZh?.[opt.key] : undefined;
    if (optZh) optBody.appendChild(el('span', 'ciyu-option-zh', optZh));

    optBtn.append(el('strong', 'ciyu-option-key', `${opt.key})`), optBody);
    optBtn.addEventListener('click', () => {
      const sel = root.ownerDocument?.getSelection?.();
      if (sel && !sel.isCollapsed) return;
      eliminatedOptions.delete(elimKey);
      callbacks.onAnswerObjective?.(q.number, opt.key);
    });
    optBtn.addEventListener('contextmenu', (e) => {
      const sel = root.ownerDocument?.getSelection?.();
      if (sel && !sel.isCollapsed) return;
      e.preventDefault();
      if (eliminatedOptions.has(elimKey)) eliminatedOptions.delete(elimKey);
      else eliminatedOptions.add(elimKey);
      render();
    });
    optList.appendChild(optBtn);
  }
  item.appendChild(optList);
  return item;
}

/** 右屏伴侣 · 段落匹配交互区（36–45 题、段落字母下拉选择、左屏定位、键盘提示） */
export function buildMatchingQuestionsPane(ctx: CompanionQuestionsContext): HTMLElement {
  const {
    bodyHost,
    paper,
    props,
    callbacks,
    armedResetKey,
    armResetConfirm,
    clearArmedReset,
    getFocusedMatchNo,
    setFocusedMatchNo,
    createMistakeControl,
  } = ctx;

  const wrap = el('div', 'ciyu-pc-pane');
  const qs = paper.matching.questions;
  const matchingGraded = props.graded || (props.checkedSections?.includes('matching') ?? false);
  const filled = qs.filter((q) => Boolean(q.selectedKey)).length;
  const correctCount = qs.filter((q) => q.selectedKey === q.answerKey).length;
  const bar = el('div', 'ciyu-pc-section-bar');
  bar.append(
    el('span', 'ciyu-bc-progress-pill', `段落匹配 · 已填 ${filled} / ${qs.length}`),
    el('span', 'ciyu-pc-hint', '左看 A–N 原文 · 右选段落字母')
  );
  wrap.appendChild(bar);

  if (matchingGraded) {
    const wrongCount = qs.length - correctCount;
    const pct = qs.length > 0 ? Math.round((correctCount / qs.length) * 100) : 0;
    const scorePts = (correctCount * 7.1).toFixed(1);
    const maxPts = (qs.length * 7.1).toFixed(1);
    const scoreStrip = el('div', 'ciyu-bc-score-strip');
    scoreStrip.appendChild(
      el(
        'span',
        'ciyu-bc-score-text',
        `段落匹配：对 ${correctCount}/${qs.length}（${pct}% · ${scorePts}/${maxPts} 分）`
      )
    );
    const sActs = el('div', 'ciyu-bc-score-actions');
    if (wrongCount > 0 && callbacks.onAddSectionWrongToMistakes) {
      const wBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${wrongCount})`);
      wBtn.type = 'button';
      wBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('matching'));
      sActs.appendChild(wBtn);
    }
    if (callbacks.onResetReadingSection) {
      const isArmed = armedResetKey === 'matching-strip';
      const rBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认重做' : '重做'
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
      sActs.appendChild(rBtn);
    }
    scoreStrip.appendChild(sActs);
    wrap.appendChild(scoreStrip);
  }

  const curFocusedMatchNo = getFocusedMatchNo();
  if (curFocusedMatchNo === null || !qs.some((q) => q.number === curFocusedMatchNo)) {
    setFocusedMatchNo(qs.find((q) => !q.selectedKey)?.number ?? qs[0]?.number ?? null);
  }

  const list = el('div', 'ciyu-question-list');
  for (const mq of qs) {
    const isFocused = getFocusedMatchNo() === mq.number;
    const row = el(
      'div',
      isFocused ? 'ciyu-question-item ciyu-question-item--focused' : 'ciyu-question-item'
    );
    row.dataset.blockId = mq.blockId;
    row.dataset.qNo = String(mq.number);
    row.tabIndex = 0;
    row.addEventListener('click', () => {
      if (getFocusedMatchNo() !== mq.number) {
        setFocusedMatchNo(mq.number);
        bodyHost.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
          n.classList.remove('ciyu-question-item--focused')
        );
        row.classList.add('ciyu-question-item--focused');
      }
    });
    row.appendChild(
      el('p', 'ciyu-question-stem ciyu-selectable-prose', `${mq.number}. ${mq.statement}`)
    );

    const actRow = el('div', 'ciyu-pc-match-actions');
    let pickerCls = 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm ciyu-exam-picker';
    if (matchingGraded && mq.selectedKey && mq.selectedKey === mq.answerKey) {
      pickerCls += ' ciyu-exam-picker--correct';
    } else if (matchingGraded && mq.selectedKey !== mq.answerKey) {
      pickerCls += ' ciyu-exam-picker--wrong';
    } else if (mq.selectedKey) {
      pickerCls += ' ciyu-exam-picker--filled';
    }
    const pickerBtn = el('button', pickerCls);
    pickerBtn.type = 'button';
    pickerBtn.append(
      el(
        'span',
        'ciyu-apple-menu-picker-label',
        matchingGraded && mq.selectedKey !== mq.answerKey
          ? `${mq.selectedKey || '空'} → ${mq.answerKey}`
          : mq.selectedKey
          ? `段落 ${mq.selectedKey}`
          : '选段落'
      ),
      createIcon('chevron-down', 'sm')
    );
    pickerBtn.addEventListener('click', () => {
      const items: AppleMenuItem[] = [];
      if (mq.selectedKey) {
        items.push(
          {
            label: '清空选择',
            icon: 'x',
            onSelect: () => callbacks.onAnswerObjective?.(mq.number, ''),
          },
          { type: 'separator' }
        );
      }
      for (const p of paper.matching.paragraphs) {
        const preview = p.text.replace(/\s+/gu, ' ').trim();
        items.push({
          label: `段落 ${p.letter}`,
          subtitle: preview.length > 26 ? `${preview.slice(0, 26)}…` : preview,
          checked: mq.selectedKey === p.letter,
          onSelect: () => callbacks.onAnswerObjective?.(mq.number, p.letter),
        });
      }
      toggleAppleMenu(pickerBtn, items, { align: 'left', minWidth: 224 });
    });
    actRow.appendChild(pickerBtn);

    const locateLetter = matchingGraded ? mq.answerKey : mq.selectedKey;
    if (locateLetter && callbacks.onScrollLeftToParagraph) {
      const locBtn = el('button', 'ciyu-mini-btn', `看左侧 ${locateLetter} 段`);
      locBtn.type = 'button';
      locBtn.addEventListener('click', () =>
        callbacks.onScrollLeftToParagraph?.('matching', locateLetter)
      );
      actRow.appendChild(locBtn);
    }

    actRow.appendChild(
      createMistakeControl({
        paperId: paper.paperId,
        questionNumber: mq.number,
        blockId: mq.blockId,
        questionType: 'matching',
        stemPreview: mq.statement,
        myAnswer: mq.selectedKey || '未作答',
        correctAnswer: mq.answerKey,
      })
    );
    row.appendChild(actRow);
    list.appendChild(row);
  }
  wrap.appendChild(list);

  const lastLetter = paper.matching.paragraphs[paper.matching.paragraphs.length - 1]?.letter || 'N';
  const kbdStrip = el('div', 'ciyu-bc-kbd-strip');
  for (const [k, label] of [
    [`A–${lastLetter}`, '直选段落'],
    ['↑↓', '切题'],
    ['⌫', '清空'],
    ['Enter', '判分'],
  ] as ReadonlyArray<[string, string]>) {
    const itemEl = el('span', 'ciyu-bc-kbd-item');
    itemEl.append(el('kbd', 'ciyu-kbd', k), el('span', undefined, label));
    kbdStrip.appendChild(itemEl);
  }
  wrap.appendChild(kbdStrip);
  return wrap;
}

/** 右屏伴侣 · 仔细阅读交互区（46–55 题、按篇分组、左屏定位、右键划除选项、存疑与译文） */
export function buildCarefulQuestionsPane(ctx: CompanionQuestionsContext): HTMLElement {
  const {
    paper,
    props,
    callbacks,
    armedResetKey,
    armResetConfirm,
    clearArmedReset,
    getFocusedCarefulNo,
    setFocusedCarefulNo,
  } = ctx;

  const wrap = el('div', 'ciyu-pc-pane');
  const allQs = paper.carefulReading.passages.flatMap((p) => p.questions);
  const carefulGraded = props.graded || (props.checkedSections?.includes('careful') ?? false);
  const filled = allQs.filter((q) => Boolean(q.selectedKey)).length;
  const correctCount = allQs.filter((q) => q.selectedKey === q.answerKey).length;
  const bar = el('div', 'ciyu-pc-section-bar');
  bar.append(
    el('span', 'ciyu-bc-progress-pill', `仔细阅读 · 已答 ${filled}/${allQs.length}`),
    el('span', 'ciyu-pc-hint', '左读全文 · 右做选择')
  );
  wrap.appendChild(bar);

  if (carefulGraded) {
    const wrongCount = allQs.length - correctCount;
    const pct = allQs.length > 0 ? Math.round((correctCount / allQs.length) * 100) : 0;
    const scorePts = (correctCount * 14.2).toFixed(1);
    const maxPts = (allQs.length * 14.2).toFixed(1);
    const scoreStrip = el('div', 'ciyu-bc-score-strip');
    scoreStrip.appendChild(
      el(
        'span',
        'ciyu-bc-score-text',
        `仔细阅读：对 ${correctCount}/${allQs.length}（${pct}% · ${scorePts}/${maxPts} 分）`
      )
    );
    const sActs = el('div', 'ciyu-bc-score-actions');
    if (wrongCount > 0 && callbacks.onAddSectionWrongToMistakes) {
      const wBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${wrongCount})`);
      wBtn.type = 'button';
      wBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('careful'));
      sActs.appendChild(wBtn);
    }
    if (callbacks.onResetReadingSection) {
      const isArmed = armedResetKey === 'careful-strip';
      const rBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认重做' : '重做'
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
      sActs.appendChild(rBtn);
    }
    scoreStrip.appendChild(sActs);
    wrap.appendChild(scoreStrip);
  }

  const curFocusedCarefulNo = getFocusedCarefulNo();
  if (curFocusedCarefulNo === null || !allQs.some((q) => q.number === curFocusedCarefulNo)) {
    setFocusedCarefulNo(allQs.find((q) => !q.selectedKey)?.number ?? allQs[0]?.number ?? null);
  }

  paper.carefulReading.passages.forEach((psg, idx) => {
    const grp = el('div', 'ciyu-pc-passage-qgrp');
    grp.dataset.pcCarefulPassage = String(idx);
    const gHead = el('div', 'ciyu-pc-passage-qhead');
    gHead.appendChild(el('strong', 'ciyu-settings-title', psg.title));
    if (callbacks.onScrollLeftToParagraph) {
      const locBtn = el('button', 'ciyu-mini-btn', '定位左侧文章');
      locBtn.type = 'button';
      locBtn.addEventListener('click', () =>
        callbacks.onScrollLeftToParagraph?.('careful', String(idx))
      );
      gHead.appendChild(locBtn);
    }
    grp.appendChild(gHead);
    const qList = el('div', 'ciyu-question-list');
    for (const q of psg.questions) {
      qList.appendChild(renderChoiceQuestion(ctx, paper.paperId, q));
    }
    grp.appendChild(qList);
    wrap.appendChild(grp);
  });

  const kbdStrip = el('div', 'ciyu-bc-kbd-strip');
  for (const [k, label] of [
    ['A–D / 1–4', '直选'],
    ['↑↓', '切题'],
    ['⌫', '清空'],
    ['Enter', '判分'],
  ] as ReadonlyArray<[string, string]>) {
    const itemEl = el('span', 'ciyu-bc-kbd-item');
    itemEl.append(el('kbd', 'ciyu-kbd', k), el('span', undefined, label));
    kbdStrip.appendChild(itemEl);
  }
  wrap.appendChild(kbdStrip);
  return wrap;
}
