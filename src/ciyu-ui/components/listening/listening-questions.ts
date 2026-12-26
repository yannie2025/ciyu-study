import { el, scrollBehaviorFor } from '../../dom';
import { createIcon } from '../../icons';
import type {
  ExamChoiceQuestion,
  ListeningIntensiveCallbacks,
  ListeningIntensiveProps,
  ListeningQuestionGroup,
} from '../../types';

export interface QuestionsColumnContext {
  root: HTMLElement;
  getProps: () => ListeningIntensiveProps;
  callbacks: ListeningIntensiveCallbacks;
  activeGroup: ListeningQuestionGroup;
  checkedIds: Set<string>;
  fullSubmitted: boolean;
  eliminatedOptions: Set<string>;
  getArmedResetKey: () => string | null;
  armListeningReset: (key: string) => void;
  clearListeningReset: () => void;
  findScrollHost: () => HTMLElement | null;
}

/** 精听左栏：当前题组自查作答、核对判分、一键加错题、解析对照与底部切组导航 */
export function buildQuestionsColumn(ctx: QuestionsColumnContext): HTMLElement {
  const {
    root,
    getProps,
    callbacks,
    activeGroup,
    checkedIds,
    fullSubmitted,
    eliminatedOptions,
    getArmedResetKey,
    armListeningReset,
    clearListeningReset,
    findScrollHost,
  } = ctx;

  const props = getProps();
  const armedResetKey = getArmedResetKey();

  const questionCol = el('section', 'ciyu-surface ciyu-question-card ciyu-listen-col-questions');

  const allQuestions = props.groups.flatMap((g) => g.questions);
  const totalAnswered = allQuestions.filter((q) => Boolean(q.selectedKey)).length;
  const groupAnswered = activeGroup.questions.filter((q) => Boolean(q.selectedKey)).length;
  const isGroupChecked = fullSubmitted || checkedIds.has(activeGroup.id);

  const qHead = el('div', 'ciyu-session-head ciyu-session-head--stacked');
  const qHeadRight = el('div', 'ciyu-paper-actions ciyu-session-head-actions');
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
      checkAllBtn.dataset.ciyuSubmitAll = '1';
      checkAllBtn.addEventListener('click', () => callbacks.onSubmitFullSelfCheck?.());
      qHeadRight.appendChild(checkAllBtn);
    }
  }

  const qTitleWrap = el('div', 'ciyu-apple-qhead-left');
  const titleAlreadyHasRange = /\d+\s*[-–—]\s*\d+/u.test(activeGroup.title);
  const cleanGroupTitle = titleAlreadyHasRange || !activeGroup.questionRange
    ? activeGroup.title.replace(/-/gu, '–')
    : `${activeGroup.title} · ${activeGroup.questionRange}`;
  const grpMeta = el(
    'span',
    'ciyu-apple-subbar-meta',
    isGroupChecked
      ? '已核对'
      : `${groupAnswered}/${activeGroup.questions.length}`
  );
  if (!isGroupChecked) grpMeta.dataset.ciyuGrpAnswered = '1';
  qTitleWrap.append(
    el('h4', 'ciyu-session-title', cleanGroupTitle),
    grpMeta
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

    // 1 分钟微复盘 + 点选挑词批量收入生词本（不想收的词可取消勾选，已在生词本自动置灰）
    if (callbacks.onBatchSaveWords) {
      const STOP = new Set([
        'about', 'after', 'again', 'against', 'always', 'another', 'around', 'because',
        'before', 'being', 'between', 'could', 'different', 'during', 'every', 'first',
        'found', 'great', 'having', 'however', 'might', 'never', 'other', 'people',
        'place', 'really', 'right', 'several', 'should', 'since', 'small', 'something',
        'still', 'study', 'their', 'there', 'these', 'thing', 'think', 'those', 'three',
        'through', 'today', 'under', 'until', 'using', 'water', 'where', 'which', 'while',
        'without', 'women', 'world', 'would', 'years', 'young', 'conversation', 'question',
        'questions', 'speakers', 'mention', 'according', 'following', 'section', 'passage',
      ]);
      const vocabSet = new Set((props.vocabHighlightWords ?? []).map((w) => w.toLowerCase()));
      const candidates: Array<{ word: string; context: string; inVocab: boolean }> = [];
      const seen = new Set<string>();
      for (const seg of activeGroup.segments) {
        const text = seg.textEn || '';
        const matches = text.match(/\b[a-zA-Z]{6,14}\b/g) ?? [];
        for (const raw of matches) {
          const w = raw.toLowerCase();
          if (seen.has(w) || STOP.has(w)) continue;
          seen.add(w);
          candidates.push({ word: w, context: text.slice(0, 180), inVocab: vocabSet.has(w) });
          if (candidates.length >= 6) break;
        }
        if (candidates.length >= 6) break;
      }
      if (candidates.length > 0) {
        const recapCard = el('div', 'ciyu-recap-vocab-card');
        const recapHead = el('div', 'ciyu-recap-vocab-head');
        recapHead.appendChild(
          el('span', 'ciyu-recap-vocab-title', '点选本段高频词批量收入生词本')
        );
        const toggleAllBtn = el('button', 'ciyu-recap-toggle-all', '全选 / 清空');
        toggleAllBtn.type = 'button';
        recapHead.appendChild(toggleAllBtn);

        const chipsWrap = el('div', 'ciyu-recap-word-chips');
        const selectable = candidates.filter((c) => !c.inVocab);
        const selectedWords = new Set<string>(selectable.slice(0, 3).map((c) => c.word));
        const chipEls: Array<{ btn: HTMLButtonElement; word: string }> = [];

        const foot = el('div', 'ciyu-recap-vocab-foot');
        const footHint = el('span', 'ciyu-recap-vocab-hint');
        const saveBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
        saveBtn.type = 'button';
        let batchSaved = false;

        const syncRecapUI = () => {
          for (const item of chipEls) {
            const on = selectedWords.has(item.word);
            item.btn.className = on
              ? 'ciyu-recap-word-chip ciyu-recap-word-chip--selected'
              : 'ciyu-recap-word-chip';
            item.btn.setAttribute('aria-pressed', String(on));
            item.btn.textContent = on ? `✓ ${item.word}` : item.word;
          }
          if (batchSaved) return;
          const cnt = selectedWords.size;
          saveBtn.disabled = cnt === 0;
          saveBtn.textContent = cnt > 0 ? `+ 收入已选 ${cnt} 词` : '请先点选词条';
          footHint.textContent =
            cnt > 0 ? `已选 ${cnt} 词 · 自动附带本段听力原句` : '点击上方词条即可勾选或取消';
        };

        for (const c of candidates) {
          if (c.inVocab) {
            const doneChip = el('span', 'ciyu-recap-word-chip ciyu-recap-word-chip--saved', `${c.word} · 已在词库`);
            doneChip.title = '该词已在生词本中';
            chipsWrap.appendChild(doneChip);
          } else {
            const chipBtn = el('button', 'ciyu-recap-word-chip', c.word);
            chipBtn.type = 'button';
            chipBtn.title = '点击勾选或取消收入生词本';
            chipBtn.addEventListener('click', () => {
              batchSaved = false;
              if (selectedWords.has(c.word)) selectedWords.delete(c.word);
              else selectedWords.add(c.word);
              syncRecapUI();
            });
            chipEls.push({ btn: chipBtn, word: c.word });
            chipsWrap.appendChild(chipBtn);
          }
        }

        toggleAllBtn.addEventListener('click', () => {
          batchSaved = false;
          if (selectedWords.size === selectable.length) {
            selectedWords.clear();
          } else {
            for (const c of selectable) selectedWords.add(c.word);
          }
          syncRecapUI();
        });

        saveBtn.addEventListener('click', () => {
          const picked = selectable
            .filter((c) => selectedWords.has(c.word))
            .map((c) => ({ word: c.word, context: c.context }));
          if (picked.length === 0) return;
          batchSaved = true;
          saveBtn.disabled = true;
          saveBtn.textContent = `✓ 已收入 ${picked.length} 词`;
          footHint.textContent = `已收入：${picked.map((x) => x.word).join('、')}`;
          void callbacks.onBatchSaveWords?.(picked);
        });

        if (selectable.length === 0) {
          toggleAllBtn.hidden = true;
          saveBtn.hidden = true;
          footHint.textContent = '本段高频词均已在生词本中 ✓';
        } else {
          syncRecapUI();
        }

        foot.append(footHint, saveBtn);
        recapCard.append(recapHead, chipsWrap, foot);
        questionCol.appendChild(recapCard);
      }
    }
  }

  if (activeGroup.directions) {
    const dirWrap = el('div', 'ciyu-directions-disclosure');
    const dirBtn = el('button', 'ciyu-directions-toggle', 'Directions ▾');
    dirBtn.type = 'button';
    dirBtn.setAttribute('aria-expanded', 'false');
    const dirBody = el('p', 'ciyu-toggle-desc ciyu-selectable-prose ciyu-directions-body', activeGroup.directions);
    dirBody.hidden = true;
    dirBtn.addEventListener('click', () => {
      const nextOpen = dirBody.hidden;
      dirBody.hidden = !nextOpen;
      dirBtn.setAttribute('aria-expanded', String(nextOpen));
      dirBtn.textContent = nextOpen ? 'Directions ▴' : 'Directions ▾';
    });
    dirWrap.append(dirBtn, dirBody);
    questionCol.appendChild(dirWrap);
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
      optBtn.dataset.qNo = String(q.number);
      optBtn.dataset.optKey = opt.key;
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
    const liveProps = getProps();
    if (!isGroupChecked) {
      callbacks.onSubmitGroupSelfCheck?.(activeGroup.id);
      if (!liveProps.answersExpanded) callbacks.onToggleAnswers?.(true);
    } else {
      callbacks.onToggleAnswers?.(!liveProps.answersExpanded);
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
        const scroller = findScrollHost();
        scroller?.scrollTo?.({ top: 0, behavior: scrollBehaviorFor(scroller) });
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

  return questionCol;
}
