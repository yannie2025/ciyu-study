import { el } from '../../dom';
import { createIcon } from '../../icons';
import type {
  ExamChoiceQuestion,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  MistakeQuestionType,
} from '../../types';

export interface MistakeActionParams {
  paperId: string;
  questionNumber: number;
  blockId: string;
  questionType: MistakeQuestionType;
  stemPreview: string;
  myAnswer: string;
  correctAnswer: string;
  options?: Array<{ key: string; text: string }>;
  confidenceMismatch?: 'high_conf_wrong' | 'low_conf_lucky' | 'low_conf_wrong';
}

export interface ExamChoiceContext {
  root: HTMLElement;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  eliminatedOptions: Set<string>;
}

/** 渲染每题右上角低干扰「加入错题」或「查看错题记录（双向块跳转）」 */
export function buildMistakeActionControl(
  ctx: Pick<ExamChoiceContext, 'props' | 'callbacks'>,
  params: MistakeActionParams
): HTMLElement {
  const existing = ctx.props.mistakeByQuestion[params.questionNumber];
  if (existing) {
    const linkBtn = el('button', 'ciyu-mistake-chip ciyu-mistake-chip--saved');
    linkBtn.type = 'button';
    linkBtn.title = `Obsidian 双向块链接：${existing.mistakeWikiLink}`;
    linkBtn.append(
      createIcon('flag', 'sm'),
      el('span', undefined, '查看错题记录'),
      createIcon('arrow-up-right', 'sm')
    );
    linkBtn.addEventListener('click', () => ctx.callbacks.onViewMistakeRecord?.(existing));
    return linkBtn;
  }

  const addBtn = el('button', 'ciyu-mistake-chip');
  addBtn.type = 'button';
  addBtn.title = `加入错题本（绑定块 #^${params.blockId}）`;
  addBtn.append(createIcon('plus', 'sm'), el('span', undefined, '加入错题'));
  addBtn.addEventListener('click', () => ctx.callbacks.onAddQuestionToMistakes?.(params));
  return addBtn;
}

export function buildUncertainToggle(
  ctx: Pick<ExamChoiceContext, 'props' | 'callbacks'>,
  questionNumber: number
): HTMLButtonElement {
  const isUncertain = (ctx.props.uncertainQuestions ?? []).includes(questionNumber);
  const btn = el(
    'button',
    isUncertain ? 'ciyu-uncertain-chip ciyu-uncertain-chip--active' : 'ciyu-uncertain-chip'
  );
  btn.type = 'button';
  btn.setAttribute('aria-pressed', String(isUncertain));
  btn.title = isUncertain
    ? '已标记为「拿不准」（交卷后若蒙对将自动触发预警）'
    : '做题拿不准或靠猜时点一下，交卷后自动揪出「蒙对假会题」';
  btn.append(createIcon('flag', 'sm'), el('span', undefined, '拿不准'));
  btn.addEventListener('click', () => ctx.callbacks.onToggleUncertainQuestion?.(questionNumber));
  return btn;
}

export function buildChoiceQuestionItem(
  ctx: ExamChoiceContext,
  paperId: string,
  q: ExamChoiceQuestion,
  qType: MistakeQuestionType,
  twoColOptions = false
): HTMLLIElement {
  const { root, props, callbacks, eliminatedOptions } = ctx;
  const isTarget = props.highlightedQuestionBlockId === q.blockId;
  const isUncertain = (props.uncertainQuestions ?? []).includes(q.number);
  const isQuestionGraded = Boolean(
    props.graded ||
      (qType === 'careful_reading' && (props.checkedSections?.includes('careful') ?? false))
  );
  const isHighConfWrong = Boolean(
    isQuestionGraded && q.selectedKey && q.selectedKey !== q.answerKey && !isUncertain
  );
  const isLuckyGuess = Boolean(
    isQuestionGraded && q.selectedKey && q.selectedKey === q.answerKey && isUncertain
  );
  const qItem = el(
    'li',
    isTarget ? 'ciyu-question-item ciyu-block-highlight' : 'ciyu-question-item'
  );
  qItem.dataset.blockId = q.blockId;
  qItem.id = q.blockId;

  const headRow = el('div', 'ciyu-question-head-row');
  const stem = el('p', 'ciyu-question-stem ciyu-selectable-prose', `${q.number}. ${q.stem}`);

  const qTrans = props.questionTranslations?.[q.blockId];
  const showTrans = Boolean(qTrans?.visible && qTrans?.status === 'ready');
  const loadingTrans = qTrans?.status === 'loading';
  const errorTrans = Boolean(qTrans?.visible && qTrans?.status === 'error');

  const rightMeta = el('div', 'ciyu-paper-actions');
  if (isHighConfWrong) {
    rightMeta.appendChild(
      el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--hyper', '高信心误判 · 重点对比')
    );
  } else if (isLuckyGuess) {
    rightMeta.appendChild(
      el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--lucky', '蒙对预警 · 建议复盘')
    );
  }
  if (callbacks.onToggleUncertainQuestion) {
    rightMeta.appendChild(buildUncertainToggle(ctx, q.number));
  }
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
    rightMeta.appendChild(transBtn);
  }
  rightMeta.appendChild(
    buildMistakeActionControl(ctx, {
      paperId,
      questionNumber: q.number,
      blockId: q.blockId,
      questionType: qType,
      stemPreview: q.stem,
      myAnswer: q.selectedKey ?? '未作答',
      correctAnswer: q.answerKey,
      options: q.options.map((o) => ({ key: o.key, text: o.text })),
      confidenceMismatch: isLuckyGuess
        ? 'low_conf_lucky'
        : isHighConfWrong
          ? 'high_conf_wrong'
          : isUncertain && q.selectedKey && q.selectedKey !== q.answerKey
            ? 'low_conf_wrong'
            : undefined,
    })
  );
  headRow.append(stem, rightMeta);

  const optGrid = el(
    'div',
    twoColOptions ? 'ciyu-option-list ciyu-option-list--2col' : 'ciyu-option-list'
  );
  for (const opt of q.options) {
    const chosen = q.selectedKey === opt.key;
    const elimKey = `${paperId}:${q.number}:${opt.key}`;
    const eliminated = eliminatedOptions.has(elimKey);
    let cls = 'ciyu-option-btn ciyu-selectable-prose';
    if (eliminated && !chosen) cls += ' ciyu-option-btn--eliminated';
    if (isQuestionGraded && chosen && opt.key !== q.answerKey) {
      cls += ' ciyu-option-btn--wrong';
    } else if (isQuestionGraded && opt.key === q.answerKey) {
      cls += ' ciyu-option-btn--correct';
    }
    const optBtn = el('div', cls);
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
    optBtn.append(el('span', 'ciyu-option-key', `${opt.key})`), optBody);
    optBtn.addEventListener('click', () => {
      const sel = root.ownerDocument.getSelection();
      if (sel && !sel.isCollapsed) return;
      eliminatedOptions.delete(elimKey);
      callbacks.onAnswerObjective?.(q.number, opt.key);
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
        callbacks.onAnswerObjective?.(q.number, opt.key);
      }
    });
    optGrid.appendChild(optBtn);
  }

  qItem.appendChild(headRow);
  if (showTrans && q.stem && qTrans?.stemZh) {
    qItem.appendChild(el('p', 'ciyu-question-stem-zh', qTrans.stemZh));
  }
  qItem.appendChild(optGrid);
  if (errorTrans && qTrans?.error) {
    qItem.appendChild(el('p', 'ciyu-question-trans-error', qTrans.error));
  }
  return qItem;
}
