import { el } from '../../dom';
import {
  analyzeBlankCue,
  inferPosFallback,
  splitBankedSentences,
  stripBankedDirections,
  type BankedPosFilter,
  type CompanionBankedState,
  type MistakeControlPayload,
} from './companion-helpers';
import type {
  ExamPaperDocument,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
} from '../../types';

export interface CompanionBankedClozeContext {
  paper: ExamPaperDocument;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  state: CompanionBankedState;
  armedResetKey: string | null;
  armResetConfirm: (key: string) => void;
  clearArmedReset: () => void;
  dispatchLeftAnchor: (section: string, anchorKey?: string, onlyIfOutOfView?: boolean) => void;
  createMistakeControl: (payload: MistakeControlPayload) => HTMLElement;
  render: () => void;
}

/** 右屏伴侣 · 选词填空交互区（15 词网格、0ms 语法信号、词性筛选、释义抽屉、批量收词、逐空错题卡） */
export function buildBankedQuestionsPane(ctx: CompanionBankedClozeContext): HTMLElement {
  const {
    paper,
    props,
    callbacks,
    state,
    armedResetKey,
    armResetConfirm,
    clearArmedReset,
    dispatchLeftAnchor,
    createMistakeControl,
    render,
  } = ctx;

  const wrap = el('div', 'ciyu-pc-pane');
  const bankedQs = paper.bankedCloze.questions;
  const bankedQByNo = new Map(bankedQs.map((q) => [q.number, q]));
  const wordByKey = new Map(paper.bankedCloze.wordBank.map((wb) => [wb.key, wb]));
  const bankedGraded = props.graded || (props.checkedSections?.includes('banked') ?? false);
  const usedWordMap = new Map<string, number>();
  const ansWordNoMap = new Map<string, number>();
  let filledCount = 0;
  let correctCount = 0;
  for (const qItem of bankedQs) {
    if (!ansWordNoMap.has(qItem.answerKey)) ansWordNoMap.set(qItem.answerKey, qItem.number);
    if (qItem.selectedKey) {
      filledCount++;
      if (!usedWordMap.has(qItem.selectedKey)) usedWordMap.set(qItem.selectedKey, qItem.number);
      if (qItem.selectedKey === qItem.answerKey) correctCount++;
    }
  }

  const activeNo =
    props.activeBankedNo && bankedQByNo.has(props.activeBankedNo)
      ? props.activeBankedNo
      : bankedQs.find((q) => !q.selectedKey)?.number ?? bankedQs[0]?.number ?? null;
  const studyAidOn = Boolean(props.bankedStudyMode) || bankedGraded;

  // 预建「空号 -> 原句」用于 0ms 语法信号提示与收生词原句
  const sentenceByBlankNo = new Map<number, string>();
  paper.bankedCloze.paragraphsWithBlanks.forEach((para, idx) => {
    const cleaned = idx === 0 ? stripBankedDirections(para) : para;
    for (const s of splitBankedSentences(cleaned)) {
      for (const mm of s.matchAll(/〔(\d+)〕/gu)) {
        const num = Number(mm[1]);
        if (Number.isFinite(num) && !sentenceByBlankNo.has(num)) {
          sentenceByBlankNo.set(num, s);
        }
      }
    }
  });

  // 顶部状态：进度 + 考场/精学辅助
  const subHead = el('div', 'ciyu-pc-section-bar');
  subHead.appendChild(
    el('span', 'ciyu-bc-progress-pill', `选词填空 · 已填 ${filledCount} / ${bankedQs.length}`)
  );
  const modeSeg = el('div', 'ciyu-bc-mode-seg');
  const examBtn = el(
    'button',
    !studyAidOn ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
    '考场'
  );
  examBtn.type = 'button';
  examBtn.disabled = bankedGraded;
  examBtn.title = bankedGraded ? '判分后自动展开精学解析' : '纯净考场模式：不显示词性与语法提示';
  examBtn.addEventListener('click', () => {
    if (bankedGraded) return;
    state.bankedPosFilter = 'all';
    state.peekedBankWordKey = null;
    state.bankedCollectOpen = false;
    callbacks.onToggleBankedStudyMode?.(false);
  });
  const aidBtn = el(
    'button',
    studyAidOn ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
    '精学辅助'
  );
  aidBtn.type = 'button';
  aidBtn.addEventListener('click', () => callbacks.onToggleBankedStudyMode?.(true));
  modeSeg.append(examBtn, aidBtn);
  subHead.appendChild(modeSeg);
  wrap.appendChild(subHead);

  if (bankedGraded) {
    const wrongCount = bankedQs.length - correctCount;
    const pct = bankedQs.length > 0 ? Math.round((correctCount / bankedQs.length) * 100) : 0;
    const scorePts = (correctCount * 3.55).toFixed(1);
    const maxPts = (bankedQs.length * 3.55).toFixed(1);
    const scoreStrip = el('div', 'ciyu-bc-score-strip');
    scoreStrip.appendChild(
      el(
        'span',
        'ciyu-bc-score-text',
        `选词填空：对 ${correctCount}/${bankedQs.length}（${pct}% · ${scorePts}/${maxPts} 分）`
      )
    );
    const sActs = el('div', 'ciyu-bc-score-actions');
    if (wrongCount > 0 && callbacks.onAddSectionWrongToMistakes) {
      const wBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${wrongCount})`);
      wBtn.type = 'button';
      wBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('banked'));
      sActs.appendChild(wBtn);
    }
    if (callbacks.onResetReadingSection) {
      const isArmed = armedResetKey === 'banked-strip';
      const rBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认重做' : '重做'
      );
      rBtn.type = 'button';
      rBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          callbacks.onResetReadingSection?.('banked');
        } else {
          armResetConfirm('banked-strip');
        }
      });
      sActs.appendChild(rBtn);
    }
    scoreStrip.appendChild(sActs);
    wrap.appendChild(scoreStrip);
  }

  // 当前空位导航条
  const activeBar = el('div', 'ciyu-bc-active-bar');
  const activeQ = activeNo !== null ? bankedQByNo.get(activeNo) : undefined;
  const activeIdx = activeNo !== null ? bankedQs.findIndex((q) => q.number === activeNo) : -1;
  const activeLabel = el('span', 'ciyu-bc-active-label');
  if (activeQ) {
    const curWord = activeQ.selectedKey ? wordByKey.get(activeQ.selectedKey)?.word : '';
    activeLabel.textContent = curWord
      ? `空 〔${activeQ.number}〕 · ${activeQ.selectedKey}) ${curWord}`
      : `正在填空 〔${activeQ.number}〕`;
  } else {
    activeLabel.textContent = '点左侧原文空格开始填词';
  }
  const navBtns = el('div', 'ciyu-bc-active-nav');
  const prevBtn = el('button', 'ciyu-mini-btn', '‹ 上空');
  prevBtn.type = 'button';
  prevBtn.disabled = activeIdx <= 0;
  prevBtn.addEventListener('click', () => {
    if (activeIdx > 0) callbacks.onSelectBankedBlank?.(bankedQs[activeIdx - 1].number);
  });
  const nextBtn = el('button', 'ciyu-mini-btn', '下空 ›');
  nextBtn.type = 'button';
  nextBtn.disabled = activeIdx < 0 || activeIdx >= bankedQs.length - 1;
  nextBtn.addEventListener('click', () => {
    if (activeIdx >= 0 && activeIdx < bankedQs.length - 1) {
      callbacks.onSelectBankedBlank?.(bankedQs[activeIdx + 1].number);
    }
  });
  navBtns.append(prevBtn, nextBtn);
  if (activeQ?.selectedKey) {
    const clearBtn = el('button', 'ciyu-mini-btn', '清空');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => callbacks.onAnswerObjective?.(activeQ.number, ''));
    navBtns.appendChild(clearBtn);
  }
  activeBar.append(activeLabel, navBtns);
  wrap.appendChild(activeBar);

  // 精学辅助：0ms 语法信号 + 词性筛选
  if (studyAidOn && activeNo !== null) {
    const cue = analyzeBlankCue(sentenceByBlankNo.get(activeNo) || '', activeNo);
    const cueBox = el('div', 'ciyu-bc-cue-box');
    const cueHead = el('div', 'ciyu-bc-cue-head');
    cueHead.append(
      el('span', 'ciyu-bc-cue-badge', `空 ${activeNo} 析`),
      el('strong', 'ciyu-bc-cue-label', cue.label)
    );
    if (cue.targetPos !== 'all') {
      const isFiltered = state.bankedPosFilter === cue.targetPos;
      const quickBtn = el(
        'button',
        isFiltered ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        isFiltered ? '已筛词性' : `只看 ${cue.targetPos}`
      );
      quickBtn.type = 'button';
      quickBtn.addEventListener('click', () => {
        state.bankedPosFilter = isFiltered ? 'all' : cue.targetPos;
        render();
      });
      cueHead.appendChild(quickBtn);
    }
    cueBox.append(cueHead, el('p', 'ciyu-bc-cue-reason', cue.reason));
    wrap.appendChild(cueBox);

    const posBar = el('div', 'ciyu-bc-pos-bar');
    const posItems: ReadonlyArray<{ id: BankedPosFilter; label: string }> = [
      { id: 'all', label: '全部' },
      { id: 'n.', label: '名词 n.' },
      { id: 'v.', label: '动词 v.' },
      { id: 'adj.', label: '形容词' },
      { id: 'adv.', label: '副词' },
    ];
    for (const pi of posItems) {
      const pBtn = el(
        'button',
        state.bankedPosFilter === pi.id ? 'ciyu-bc-pos-pill ciyu-bc-pos-pill--active' : 'ciyu-bc-pos-pill',
        pi.label
      );
      pBtn.type = 'button';
      pBtn.addEventListener('click', () => {
        state.bankedPosFilter = pi.id;
        render();
      });
      posBar.appendChild(pBtn);
    }
    wrap.appendChild(posBar);
  }

  // 15 词交互网格（考场模式紧凑双栏；精学/判分模式单栏完整展示避免长词截断）
  const wbGrid = el(
    'div',
    studyAidOn ? 'ciyu-bc-word-grid ciyu-bc-word-grid--detailed' : 'ciyu-bc-word-grid'
  );
  for (const item of paper.bankedCloze.wordBank) {
    const usedByNo = usedWordMap.get(item.key);
    const isElim = state.eliminatedBankWords.has(`${paper.paperId}:${item.key}`);
    const posTags = item.posTags && item.posTags.length > 0 ? item.posTags : inferPosFallback(item.word);
    const dimmed = studyAidOn && state.bankedPosFilter !== 'all' && !posTags.includes(state.bankedPosFilter);
    const isCur = Boolean(activeQ && activeQ.selectedKey === item.key);
    const isPeeked = studyAidOn && state.peekedBankWordKey === item.key;

    const cardCls = [
      'ciyu-bc-word-card',
      isCur ? 'ciyu-bc-word-card--current' : '',
      usedByNo !== undefined && !isCur ? 'ciyu-bc-word-card--used' : '',
      isElim ? 'ciyu-bc-word-card--eliminated' : '',
      dimmed ? 'ciyu-bc-word-card--dimmed' : '',
      isPeeked ? 'ciyu-bc-word-card--peeked' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const wordCard = el('div', cardCls);

    const mainBtn = el('button', 'ciyu-bc-word-main');
    mainBtn.type = 'button';
    mainBtn.title = `点击填入左侧空 〔${activeNo ?? 26}〕（右键可划掉排除）`;
    mainBtn.append(
      el('strong', 'ciyu-option-key', `${item.key})`),
      el('span', 'ciyu-bc-word-text', item.word)
    );
    if (studyAidOn && posTags.length > 0) {
      mainBtn.appendChild(el('span', 'ciyu-bc-word-pos', posTags.join('/')));
    }
    if (bankedGraded && ansWordNoMap.has(item.key)) {
      mainBtn.appendChild(el('span', 'ciyu-bc-word-ans-tag', `✓ ${ansWordNoMap.get(item.key)}`));
    } else if (usedByNo !== undefined) {
      mainBtn.appendChild(el('span', 'ciyu-bc-word-used-tag', `${usedByNo}`));
    }
    mainBtn.addEventListener('click', () => {
      const targetNo = activeNo ?? bankedQs[0]?.number;
      if (targetNo === undefined) return;
      const nextEmpty =
        bankedQs.find((q) => q.number > targetNo && !q.selectedKey) ??
        bankedQs.find((q) => q.number !== targetNo && !q.selectedKey);
      if (nextEmpty) {
        state.bankedPosFilter = 'all';
        callbacks.onSelectBankedBlank?.(nextEmpty.number);
        dispatchLeftAnchor('banked', String(nextEmpty.number), true);
      }
      callbacks.onAnswerObjective?.(targetNo, item.key);
    });
    mainBtn.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const eKey = `${paper.paperId}:${item.key}`;
      if (state.eliminatedBankWords.has(eKey)) state.eliminatedBankWords.delete(eKey);
      else state.eliminatedBankWords.add(eKey);
      render();
    });
    wordCard.appendChild(mainBtn);

    if (studyAidOn) {
      const peekBtn = el(
        'button',
        isPeeked ? 'ciyu-bc-peek-btn ciyu-bc-peek-btn--active' : 'ciyu-bc-peek-btn',
        '释'
      );
      peekBtn.type = 'button';
      peekBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.peekedBankWordKey = isPeeked ? null : item.key;
        render();
      });
      wordCard.appendChild(peekBtn);
    }
    wbGrid.appendChild(wordCard);

    if (isPeeked) {
      const drawer = el('div', 'ciyu-bc-peek-drawer');
      const top = el('div', 'ciyu-bc-peek-top');
      top.appendChild(el('strong', 'ciyu-bc-peek-word', `${item.key}) ${item.word}`));
      if (item.phonetic) {
        const cleanIpa = item.phonetic.replace(/^\/+|\/+$/gu, '').trim();
        if (cleanIpa) top.appendChild(el('span', 'ciyu-phonetic', `/${cleanIpa}/`));
      }
      const acts = el('div', 'ciyu-bc-peek-actions');
      if (callbacks.onSpeakWord) {
        const sp = el('button', 'ciyu-mini-btn', '朗读');
        sp.type = 'button';
        sp.addEventListener('click', () => callbacks.onSpeakWord?.(item.word));
        acts.appendChild(sp);
      }
      if (callbacks.onAddBankedWordsToVocab) {
        let collected = Boolean(item.inVocabulary);
        const addBtn = el(
          'button',
          collected ? 'ciyu-mini-btn' : 'ciyu-mini-btn ciyu-mini-btn--accent',
          collected ? '已收' : '+生词'
        );
        addBtn.type = 'button';
        addBtn.disabled = collected;
        addBtn.addEventListener('click', () => {
          if (collected) return;
          collected = true;
          addBtn.disabled = true;
          addBtn.className = 'ciyu-mini-btn';
          addBtn.textContent = '已收';
          const mq = bankedQs.find((q) => q.answerKey === item.key || q.selectedKey === item.key);
          const sent = mq ? sentenceByBlankNo.get(mq.number) : paper.bankedCloze.paragraphsWithBlanks[0];
          callbacks.onAddBankedWordsToVocab?.(paper.paperId, [{ word: item.word, sentence: sent }]);
        });
        acts.appendChild(addBtn);
      }
      if (callbacks.onLookupSelection) {
        const det = el('button', 'ciyu-mini-btn', '详解');
        det.type = 'button';
        det.addEventListener('click', () => {
          const rect = drawer.getBoundingClientRect();
          const sent = (activeNo ? sentenceByBlankNo.get(activeNo) : '') || item.word;
          callbacks.onLookupSelection?.(item.word, sent, rect);
        });
        acts.appendChild(det);
      }
      top.appendChild(acts);
      drawer.append(top, el('div', 'ciyu-bc-peek-gloss', item.gloss || '点「详解」查完整释义'));
      wbGrid.appendChild(drawer);
    }
  }
  wrap.appendChild(wbGrid);

  // 底部提示 + 批量收生词
  const foot = el('div', 'ciyu-bc-bank-foot');
  foot.appendChild(
    el(
      'span',
      'ciyu-bc-foot-tip',
      studyAidOn
        ? '点词直填 · 点「释」秒查 · 右键划掉排除'
        : '点词直填 · 右键排除 · 卡壳开「精学辅助」'
    )
  );
  if (studyAidOn && callbacks.onAddBankedWordsToVocab) {
    const colBtn = el(
      'button',
      state.bankedCollectOpen ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      state.bankedCollectOpen ? '收起收词' : '批量收词'
    );
    colBtn.type = 'button';
    colBtn.addEventListener('click', () => {
      state.bankedCollectOpen = !state.bankedCollectOpen;
      if (state.bankedCollectOpen && state.bankedCollectSelected.size === 0 && bankedGraded) {
        for (const bq of bankedQs) {
          if (bq.selectedKey !== bq.answerKey) {
            const wb = wordByKey.get(bq.answerKey);
            if (wb && !wb.inVocabulary) state.bankedCollectSelected.add(wb.key);
          }
        }
      }
      render();
    });
    foot.appendChild(colBtn);
  }
  wrap.appendChild(foot);

  // 键盘心流快捷键微提示条（桌面端清晰可见，不喧宾夺主）
  const kbdStrip = el('div', 'ciyu-bc-kbd-strip');
  const kbdPairs: ReadonlyArray<[string, string]> = [
    ['A–O', '直填'],
    ['←→', '切空'],
    ['⌫', '清空'],
    ['Space', '朗读'],
    ['Enter', '判分'],
  ];
  for (const [k, label] of kbdPairs) {
    const itemEl = el('span', 'ciyu-bc-kbd-item');
    itemEl.append(el('kbd', 'ciyu-kbd', k), el('span', undefined, label));
    kbdStrip.appendChild(itemEl);
  }
  wrap.appendChild(kbdStrip);

  if (studyAidOn && state.bankedCollectOpen && callbacks.onAddBankedWordsToVocab) {
    const box = el('div', 'ciyu-bc-collect-box');
    const grid = el('div', 'ciyu-bc-collect-grid');
    for (const wb of paper.bankedCloze.wordBank) {
      const checked = state.bankedCollectSelected.has(wb.key);
      const chip = el(
        'button',
        wb.inVocabulary
          ? 'ciyu-bc-collect-chip ciyu-bc-collect-chip--saved'
          : checked
          ? 'ciyu-bc-collect-chip ciyu-bc-collect-chip--checked'
          : 'ciyu-bc-collect-chip'
      );
      chip.type = 'button';
      chip.disabled = Boolean(wb.inVocabulary);
      chip.textContent = wb.inVocabulary ? `${wb.key}) ${wb.word} ✓` : `${wb.key}) ${wb.word}`;
      chip.addEventListener('click', () => {
        if (state.bankedCollectSelected.has(wb.key)) state.bankedCollectSelected.delete(wb.key);
        else state.bankedCollectSelected.add(wb.key);
        render();
      });
      grid.appendChild(chip);
    }
    const subBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    subBtn.type = 'button';
    subBtn.disabled = state.bankedCollectSelected.size === 0;
    subBtn.textContent =
      state.bankedCollectSelected.size > 0
        ? `收入生词本（${state.bankedCollectSelected.size} 词）`
        : '先勾选不认识的词';
    subBtn.addEventListener('click', () => {
      const payload = [...state.bankedCollectSelected]
        .map((k) => {
          const wb = wordByKey.get(k);
          if (!wb) return null;
          const mq = bankedQs.find((q) => q.answerKey === k || q.selectedKey === k);
          return { word: wb.word, sentence: mq ? sentenceByBlankNo.get(mq.number) : undefined };
        })
        .filter((x): x is { word: string; sentence: string | undefined } => Boolean(x));
      if (payload.length > 0) {
        callbacks.onAddBankedWordsToVocab?.(paper.paperId, payload);
        state.bankedCollectSelected.clear();
        state.bankedCollectOpen = false;
        render();
      }
    });
    box.append(grid, subBtn);
    wrap.appendChild(box);
  }

  // 折叠式逐空错题标记（含完整题号检查；判分后默认展开，但允许手动收起）
  const showRows = state.bankedRowsExpanded !== null ? state.bankedRowsExpanded : bankedGraded;
  const toggleRows = el(
    'button',
    'ciyu-bc-rows-toggle',
    showRows ? '收起逐空答题卡与错题标记' : `展开逐空答题卡与错题标记（${bankedQs.length} 空）`
  );
  toggleRows.type = 'button';
  toggleRows.addEventListener('click', () => {
    state.bankedRowsExpanded = !showRows;
    render();
  });
  wrap.appendChild(toggleRows);

  if (showRows) {
    const list = el('div', 'ciyu-question-list');
    for (const bq of bankedQs) {
      const row = el('div', 'ciyu-question-item');
      const head = el('div', 'ciyu-question-head-row');
      const left = el('div', 'ciyu-paper-info');
      const selW = bq.selectedKey ? wordByKey.get(bq.selectedKey)?.word || bq.selectedKey : '未填';
      const statusTxt = bankedGraded
        ? bq.selectedKey === bq.answerKey
          ? `✓ ${bq.selectedKey}) ${selW}`
          : `✗ ${bq.selectedKey || '空'} → ${bq.answerKey}) ${bq.answerWord}`
        : bq.selectedKey
        ? `${bq.selectedKey}) ${selW}`
        : '未选';
      const jumpBlank = el('button', 'ciyu-mini-btn', `空 〔${bq.number}〕 ${statusTxt}`);
      jumpBlank.type = 'button';
      jumpBlank.addEventListener('click', () => callbacks.onSelectBankedBlank?.(bq.number));
      left.appendChild(jumpBlank);
      const rightCellActs = el('div', 'ciyu-bc-score-actions');
      if (
        bankedGraded &&
        bq.selectedKey !== bq.answerKey &&
        callbacks.onAddBankedWordsToVocab
      ) {
        const wrongWb = bq.selectedKey ? wordByKey.get(bq.selectedKey) : undefined;
        const ansWb = wordByKey.get(bq.answerKey);
        if (ansWb) {
          const pairBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', wrongWb ? '成对收词' : '+收正解');
          pairBtn.type = 'button';
          pairBtn.title = wrongWb
            ? `一键将正解「${ansWb.word}」与误选干扰词「${wrongWb.word}」成对收入生词本（附真题原句对比）`
            : `将正解「${ansWb.word}」收入生词本`;
          pairBtn.addEventListener('click', () => {
            const sent = sentenceByBlankNo.get(bq.number);
            const pairPayload: Array<{ word: string; sentence?: string }> = [
              {
                word: ansWb.word,
                sentence: wrongWb
                  ? `${sent || ''} [易混干扰词：${wrongWb.word}]`.trim()
                  : sent,
              },
            ];
            if (wrongWb && wrongWb.word !== ansWb.word) {
              pairPayload.push({
                word: wrongWb.word,
                sentence: `${sent || ''} [本题正解：${ansWb.word}]`.trim(),
              });
            }
            callbacks.onAddBankedWordsToVocab?.(paper.paperId, pairPayload);
          });
          rightCellActs.appendChild(pairBtn);
        }
      }
      rightCellActs.appendChild(
        createMistakeControl({
          paperId: paper.paperId,
          questionNumber: bq.number,
          blockId: bq.blockId,
          questionType: 'banked_cloze',
          stemPreview: `选词填空第 〔${bq.number}〕 空`,
          myAnswer: bq.selectedKey ?? '未作答',
          correctAnswer: `${bq.answerKey} (${bq.answerWord})`,
        })
      );
      head.append(left, rightCellActs);
      row.appendChild(head);
      list.appendChild(row);
    }
    wrap.appendChild(list);
  }

  return wrap;
}
