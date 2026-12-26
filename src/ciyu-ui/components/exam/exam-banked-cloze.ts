import { el, scheduleFrame, writeVaultStorage } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import {
  type BankedPosFilter,
  stripBankedDirectionsBoilerplate,
  splitBankedSentences,
  inferBankedPosFallback,
  analyzeBlankCueLocal,
} from './exam-helpers';
import type { MistakeActionParams } from './exam-choice-card';
import type { PendingGradeConfirm } from './exam-paper-header';
import type {
  ExamPaperDocument,
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
} from '../../types';

export interface BankedClozeState {
  bankedStudyMode: boolean;
  bankedBankSide: 'left' | 'right';
  activeBankedNo: number | null;
  bankedPosFilter: BankedPosFilter;
  peekedBankWordKey: string | null;
  eliminatedBankWords: Set<string>;
  bankedCollectOpen: boolean;
  bankedCollectSelected: Set<string>;
  bankedMistakesExpanded: boolean | null;
}

export interface BankedClozeContext {
  root: HTMLElement;
  paper: ExamPaperDocument;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  state: BankedClozeState;
  isPassageOnlyDual: boolean;
  bankedGraded: boolean;
  armedResetKey: string | null;
  pendingGradeConfirm: PendingGradeConfirm | null;
  armResetConfirm: (key: string) => void;
  clearArmedReset: () => void;
  setPendingGradeConfirm: (next: PendingGradeConfirm | null) => void;
  scrollToQuestionNumber: (qNo: number) => void;
  emitPaperFocusSync: (
    section: ExamPaperSectionId,
    extra?: { carefulPassageIdx?: number; matchLetter?: string; blankNo?: number }
  ) => void;
  createMistakeActionControl: (params: MistakeActionParams) => HTMLElement;
  render: () => void;
}

/** 5. Part III · Section A 选词填空（交互式内联填词 + 独立核对答案 + 考场/精学双模式 + 0ms 词性筛选 + 逐句轻译） */
export function buildBankedClozeSection(ctx: BankedClozeContext): HTMLElement {
  const {
    root,
    paper,
    props,
    callbacks,
    state,
    isPassageOnlyDual,
    bankedGraded,
    armedResetKey,
    pendingGradeConfirm,
    armResetConfirm,
    clearArmedReset,
    setPendingGradeConfirm,
    scrollToQuestionNumber,
    emitPaperFocusSync,
    createMistakeActionControl,
    render,
  } = ctx;

  if (props.bankedStudyMode !== undefined) {
    state.bankedStudyMode = Boolean(props.bankedStudyMode);
  }
  if (props.activeBankedNo !== undefined && props.activeBankedNo !== null) {
    state.activeBankedNo = props.activeBankedNo;
  }
  const bankedSec = el('section', 'ciyu-surface ciyu-paper-section ciyu-bc-section');
  bankedSec.dataset.paperSection = 'banked';

  const bankedQs = paper.bankedCloze.questions;
  const bankedQByNo = new Map(bankedQs.map((q) => [q.number, q]));
  const wordByKey = new Map(paper.bankedCloze.wordBank.map((wb) => [wb.key, wb]));
  const usedWordMap = new Map<string, number>();
  let filledBankedCount = 0;
  let correctBankedCount = 0;
  for (const qItem of bankedQs) {
    if (qItem.selectedKey) {
      filledBankedCount++;
      if (!usedWordMap.has(qItem.selectedKey)) {
        usedWordMap.set(qItem.selectedKey, qItem.number);
      }
      if (qItem.selectedKey === qItem.answerKey) correctBankedCount++;
    }
  }
  if (state.activeBankedNo === null || !bankedQByNo.has(state.activeBankedNo)) {
    const firstUnfilled = bankedQs.find((q) => !q.selectedKey);
    state.activeBankedNo = firstUnfilled?.number ?? bankedQs[0]?.number ?? null;
  }
  const studyAidOn = state.bankedStudyMode || bankedGraded;

  // 顶部栏：标题 + 进度 + 考场/精学双模式切换
  const bcTop = el('div', 'ciyu-bc-header');
  const bcTitleWrap = el('div', 'ciyu-bc-title-wrap');
  bcTitleWrap.append(
    el('h4', undefined, 'Part III · Section A（选词填空）'),
    el(
      'span',
      'ciyu-bc-progress-pill',
      bankedGraded
        ? `答对 ${correctBankedCount} / ${bankedQs.length}`
        : `已填 ${filledBankedCount} / ${bankedQs.length}`
    )
  );
  if (isPassageOnlyDual) {
    bcTitleWrap.appendChild(
      el('span', 'ciyu-dual-reading-badge', '左原文 · 右侧作答与判分')
    );
  }

  const bcHeaderTools = el('div', 'ciyu-bc-header-tools');
  if (!isPassageOnlyDual) {
    const bcModeGroup = el('div', 'ciyu-bc-mode-seg');
    bcModeGroup.setAttribute('role', 'tablist');
    const examModeBtn = el(
      'button',
      !studyAidOn ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
      '考场模式'
    );
    examModeBtn.type = 'button';
    examModeBtn.title = '纯净真题模式：不剧透词性与译文，专注实战';
    examModeBtn.addEventListener('click', () => {
      if (!state.bankedStudyMode) return;
      state.bankedStudyMode = false;
      state.bankedPosFilter = 'all';
      state.peekedBankWordKey = null;
      state.bankedCollectOpen = false;
      callbacks.onToggleBankedStudyMode?.(false);
      render();
    });
    const studyModeBtn = el(
      'button',
      studyAidOn ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
      '精学辅助'
    );
    studyModeBtn.type = 'button';
    studyModeBtn.title = '解锁 0ms 离线词性筛选、语法信号提示、点词释义、逐句译文与批量收词';
    studyModeBtn.addEventListener('click', () => {
      if (state.bankedStudyMode) return;
      state.bankedStudyMode = true;
      callbacks.onToggleBankedStudyMode?.(true);
      render();
    });
    bcModeGroup.append(examModeBtn, studyModeBtn);

    if (callbacks.onOpenInWideWorkspace && !props.isWideOpen) {
      const bcWideBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '宽屏双栏');
      bcWideBtn.type = 'button';
      bcWideBtn.title = '切到 Obsidian 宽屏主区：左侧显示原文，右侧显示题目与译文对照';
      bcWideBtn.addEventListener('click', () =>
        callbacks.onOpenInWideWorkspace?.(paper.paperId, 'banked')
      );
      bcHeaderTools.appendChild(bcWideBtn);
    }
    const swapSideBtn = el(
      'button',
      'ciyu-mini-btn ciyu-bc-swap-side-btn',
      state.bankedBankSide === 'left' ? '词库在左 ⇄' : '词库在右 ⇄'
    );
    swapSideBtn.type = 'button';
    swapSideBtn.title = '一键切换宽屏备选词库在左侧还是右侧';
    swapSideBtn.addEventListener('click', () => {
      state.bankedBankSide = state.bankedBankSide === 'left' ? 'right' : 'left';
      writeVaultStorage('ciyu-bc-bank-side', state.bankedBankSide);
      render();
    });
    bcHeaderTools.appendChild(swapSideBtn);
    bcHeaderTools.appendChild(bcModeGroup);
    if (callbacks.onResetReadingSection && (filledBankedCount > 0 || bankedGraded)) {
      const isArmed = armedResetKey === 'banked-head';
      const clearBcBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认清空' : bankedGraded ? '清空重做' : '清空答案'
      );
      clearBcBtn.type = 'button';
      clearBcBtn.title = isArmed
        ? '3.5 秒内再次点击以清空选词填空作答'
        : '一键清空选词填空（26–35）的全部作答';
      clearBcBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          callbacks.onResetReadingSection?.('banked');
        } else {
          armResetConfirm('banked-head');
        }
      });
      bcHeaderTools.appendChild(clearBcBtn);
    }
    if (callbacks.onCheckReadingSection && !bankedGraded) {
      const checkBcBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '核对答案');
      checkBcBtn.type = 'button';
      checkBcBtn.title = '立即核对选词填空（26–35）正误并显示折合分与正确选项';
      checkBcBtn.addEventListener('click', () => {
        const missing = bankedQs.filter((q) => !q.selectedKey);
        if (missing.length > 0) {
          setPendingGradeConfirm({
            scope: 'banked',
            missingCount: missing.length,
            firstMissingNo: missing[0]?.number ?? null,
          });
          render();
          return;
        }
        setPendingGradeConfirm(null);
        callbacks.onCheckReadingSection?.('banked');
      });
      bcHeaderTools.appendChild(checkBcBtn);
    }
  }
  bcTop.append(bcTitleWrap, bcHeaderTools);

  bankedSec.append(
    bcTop,
    el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.bankedCloze.directions)
  );

  if (pendingGradeConfirm && pendingGradeConfirm.scope === 'banked' && !bankedGraded && !isPassageOnlyDual) {
    const cb = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
    const cm = el('div', 'ciyu-banner-main');
    cm.append(
      createIcon('alert-circle', 'sm'),
      el('span', undefined, `选词填空还有 ${pendingGradeConfirm.missingCount} 空未填，确定现在核对吗？`)
    );
    const ca = el('div', 'ciyu-paper-actions');
    if (pendingGradeConfirm.firstMissingNo !== null) {
      const no = pendingGradeConfirm.firstMissingNo;
      const lb = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位空 ${no}`);
      lb.type = 'button';
      lb.addEventListener('click', () => {
        setPendingGradeConfirm(null);
        state.activeBankedNo = no;
        callbacks.onSelectBankedBlank?.(no);
        render();
        scheduleFrame(lb, () => scrollToQuestionNumber(no));
      });
      ca.appendChild(lb);
    }
    const fb = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然核对');
    fb.type = 'button';
    fb.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      callbacks.onCheckReadingSection?.('banked');
    });
    const xb = el('button', 'ciyu-mini-btn', '取消');
    xb.type = 'button';
    xb.addEventListener('click', () => {
      setPendingGradeConfirm(null);
      render();
    });
    ca.append(fb, xb);
    cb.append(cm, ca);
    bankedSec.appendChild(cb);
  }

  if (bankedGraded && !isPassageOnlyDual) {
    const wrongBcCount = bankedQs.length - correctBankedCount;
    const pct = bankedQs.length > 0 ? Math.round((correctBankedCount / bankedQs.length) * 100) : 0;
    const scorePts = (correctBankedCount * 3.55).toFixed(1);
    const maxPts = (bankedQs.length * 3.55).toFixed(1);
    const scoreStrip = el('div', 'ciyu-bc-score-strip');
    scoreStrip.appendChild(
      el(
        'span',
        'ciyu-bc-score-text',
        `选词填空核对完成：答对 ${correctBankedCount} / ${bankedQs.length}（正确率 ${pct}% · 约 ${scorePts} / ${maxPts} 分）`
      )
    );
    const scoreActs = el('div', 'ciyu-bc-score-actions');
    if (wrongBcCount > 0 && callbacks.onAddSectionWrongToMistakes) {
      const addWrongBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${wrongBcCount})`);
      addWrongBtn.type = 'button';
      addWrongBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('banked'));
      scoreActs.appendChild(addWrongBtn);
    }
    if (callbacks.onResetReadingSection) {
      const isArmed = armedResetKey === 'banked-strip';
      const redoBtn = el(
        'button',
        isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
        isArmed ? '再点确认清空' : '清空重做'
      );
      redoBtn.type = 'button';
      redoBtn.addEventListener('click', () => {
        if (isArmed) {
          clearArmedReset();
          callbacks.onResetReadingSection?.('banked');
        } else {
          armResetConfirm('banked-strip');
        }
      });
      scoreActs.appendChild(redoBtn);
    }
    scoreStrip.appendChild(scoreActs);
    bankedSec.appendChild(scoreStrip);
  }

  // 预建「空号 -> 所在完整原句」映射（清洗首段可能混入的 Directions 残余文本）
  const sentenceByBlankNo = new Map<number, string>();
  const parsedParagraphs = paper.bankedCloze.paragraphsWithBlanks.map((para, idx) => {
    const cleanedPara = idx === 0 ? stripBankedDirectionsBoilerplate(para) : para;
    const sents = splitBankedSentences(cleanedPara);
    for (const s of sents) {
      const matches = s.matchAll(/〔(\d+)〕/gu);
      for (const mm of matches) {
        const num = Number(mm[1]);
        if (Number.isFinite(num) && !sentenceByBlankNo.has(num)) {
          sentenceByBlankNo.set(num, s);
        }
      }
    }
    return sents;
  });

  // 主工作台：宽屏左文章 + 右悬浮 A–O 词库（可一键换边到左词库）；窄栏优雅上下堆叠
  const bcWorkbench = el('div', 'ciyu-bc-workbench');
  bcWorkbench.dataset.bankSide = state.bankedBankSide;
  const bcPassageCol = el('div', 'ciyu-bc-passage');

  // 双击正文任意英文单词直接触发词屿查词
  bcPassageCol.addEventListener('dblclick', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('button')) return;
    const sel = root.ownerDocument?.getSelection?.();
    const word = sel?.toString().trim() || '';
    if (!/^[A-Za-z][A-Za-z'-]{1,32}$/u.test(word)) return;
    const sentEl = target?.closest('.ciyu-bc-sent-block');
    const sentText = (sentEl?.textContent || word).replace(/\s+/gu, ' ').trim().slice(0, 360);
    const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    const r = range?.getBoundingClientRect();
    callbacks.onLookupSelection?.(word, sentText, r);
  });

  const sentTransMap = props.bankedSentenceTranslations ?? {};

  parsedParagraphs.forEach((sentences, pIdx) => {
    const pEl = el('div', 'ciyu-bc-para ciyu-selectable-prose');
    sentences.forEach((sentText, sIdx) => {
      const sentKey = `${paper.paperId}:${pIdx}:${sIdx}`;
      const transState = sentTransMap[sentKey];
      const sentBlock = el('span', 'ciyu-bc-sent-block');

      // 将 〔26〕 解析为可点击内联填空槽
      const parts = sentText.split(/(〔\d+〕)/gu);
      for (const part of parts) {
        const blankMatch = /^〔(\d+)〕$/u.exec(part);
        if (!blankMatch) {
          sentBlock.appendChild(document.createTextNode(part));
          continue;
        }
        const qNo = Number(blankMatch[1]);
        const bq = bankedQByNo.get(qNo);
        const isActive = state.activeBankedNo === qNo;
        const pickedKey = bq?.selectedKey || '';
        const pickedWord = pickedKey ? wordByKey.get(pickedKey)?.word || pickedKey : '';
        const isCorrect = Boolean(bankedGraded && bq && pickedKey && pickedKey === bq.answerKey);
        const isWrong = Boolean(bankedGraded && bq && pickedKey !== bq.answerKey);

        const slotCls = [
          'ciyu-bc-slot',
          isActive ? 'ciyu-bc-slot--active' : '',
          pickedKey && !bankedGraded ? 'ciyu-bc-slot--filled' : '',
          isCorrect ? 'ciyu-bc-slot--correct' : '',
          isWrong ? 'ciyu-bc-slot--wrong' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const slotBtn = el('button', slotCls);
        slotBtn.type = 'button';
        slotBtn.dataset.blankNo = String(qNo);
        slotBtn.title = pickedWord
          ? `空 〔${qNo}〕 已填 ${pickedKey}) ${pickedWord}（点击选中重填，右键清空）`
          : `点击选中空 〔${qNo}〕，再点右侧词库直接填入`;

        if (bankedGraded && bq && isWrong) {
          slotBtn.append(
            el('span', 'ciyu-bc-slot-num', String(qNo)),
            el(
              'span',
              'ciyu-bc-slot-wrong-word',
              pickedWord ? `${pickedKey}) ${pickedWord}` : '未填'
            ),
            el('span', 'ciyu-bc-slot-arrow', '→'),
            el('span', 'ciyu-bc-slot-ans-word', `${bq.answerKey}) ${bq.answerWord}`)
          );
        } else if (pickedWord) {
          slotBtn.append(
            el('span', 'ciyu-bc-slot-num', String(qNo)),
            ...(isCorrect ? [el('span', 'ciyu-bc-slot-check', '✓')] : []),
            el('span', 'ciyu-bc-slot-key', `${pickedKey})`),
            el('span', 'ciyu-bc-slot-word', pickedWord)
          );
        } else {
          slotBtn.appendChild(el('span', 'ciyu-bc-slot-empty', `〔${qNo}〕`));
        }

        slotBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          state.activeBankedNo = qNo;
          emitPaperFocusSync('banked', { blankNo: qNo });
          callbacks.onSelectBankedBlank?.(qNo);
          render();
        });
        slotBtn.addEventListener('contextmenu', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (pickedKey) {
            callbacks.onAnswerObjective?.(qNo, '');
          }
        });
        sentBlock.appendChild(slotBtn);
      }

      // 精学模式或交卷后：每句末尾附极轻「译」按钮，点击原地展开/收起该句中文译文
      if (studyAidOn && callbacks.onToggleBankedSentenceTranslation) {
        const isVisible = Boolean(transState?.visible);
        const isLoading = transState?.status === 'loading';
        const trBtn = el(
          'button',
          isVisible ? 'ciyu-bc-tr-btn ciyu-bc-tr-btn--active' : 'ciyu-bc-tr-btn',
          isLoading ? '…' : '译'
        );
        trBtn.type = 'button';
        trBtn.disabled = isLoading;
        trBtn.title = isVisible ? '收起本句中文译文' : '翻译本句中文（结果自动本地缓存）';
        trBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          callbacks.onToggleBankedSentenceTranslation?.(paper.paperId, sentKey, sentText);
        });
        sentBlock.appendChild(trBtn);
      }

      sentBlock.appendChild(document.createTextNode(' '));
      pEl.appendChild(sentBlock);

      if (studyAidOn && transState?.visible) {
        const zhLine = el(
          'div',
          transState.status === 'error'
            ? 'ciyu-bc-sent-zh ciyu-bc-sent-zh--error'
            : 'ciyu-bc-sent-zh'
        );
        if (transState.status === 'loading') {
          zhLine.textContent = '正在翻译本句…';
        } else if (transState.status === 'error') {
          zhLine.textContent = transState.error || '翻译失败，请先连接本地或云端模型。';
        } else {
          zhLine.textContent = transState.zh || '';
        }
        pEl.appendChild(zhLine);
      }
    });
    bcPassageCol.appendChild(pEl);
  });

  // 右侧：智能 A–O 备选词工作台（宽屏自动吸顶跟随）
  const bcBankPane = el('aside', 'ciyu-bc-bank-pane');

  // 1) 当前选中空位导航条
  const activeBar = el('div', 'ciyu-bc-active-bar');
  const activeQ = state.activeBankedNo !== null ? bankedQByNo.get(state.activeBankedNo) : undefined;
  const activeIdx =
    state.activeBankedNo !== null ? bankedQs.findIndex((q) => q.number === state.activeBankedNo) : -1;

  const activeLabel = el('span', 'ciyu-bc-active-label');
  if (activeQ) {
    const curWord = activeQ.selectedKey ? wordByKey.get(activeQ.selectedKey)?.word : '';
    activeLabel.textContent = curWord
      ? `空 〔${activeQ.number}〕 · ${activeQ.selectedKey}) ${curWord}`
      : `正在填空 〔${activeQ.number}〕`;
  } else {
    activeLabel.textContent = '点文章空格开始填词';
  }

  const activeNavBtns = el('div', 'ciyu-bc-active-nav');
  const prevBlankBtn = el('button', 'ciyu-mini-btn', '‹ 上空');
  prevBlankBtn.type = 'button';
  prevBlankBtn.disabled = activeIdx <= 0;
  prevBlankBtn.addEventListener('click', () => {
    if (activeIdx > 0) {
      state.activeBankedNo = bankedQs[activeIdx - 1].number;
      render();
    }
  });
  const nextBlankBtn = el('button', 'ciyu-mini-btn', '下空 ›');
  nextBlankBtn.type = 'button';
  nextBlankBtn.disabled = activeIdx < 0 || activeIdx >= bankedQs.length - 1;
  nextBlankBtn.addEventListener('click', () => {
    if (activeIdx >= 0 && activeIdx < bankedQs.length - 1) {
      state.activeBankedNo = bankedQs[activeIdx + 1].number;
      render();
    }
  });
  activeNavBtns.append(prevBlankBtn, nextBlankBtn);
  if (activeQ?.selectedKey) {
    const clearCurBtn = el('button', 'ciyu-mini-btn', '清空');
    clearCurBtn.type = 'button';
    clearCurBtn.addEventListener('click', () => {
      callbacks.onAnswerObjective?.(activeQ.number, '');
    });
    activeNavBtns.appendChild(clearCurBtn);
  }
  activeBar.append(activeLabel, activeNavBtns);
  bcBankPane.appendChild(activeBar);

  // 2) 精学模式 / 交卷后：0ms 语法信号提示（析）+ 词性一键过滤
  if (studyAidOn && state.activeBankedNo !== null) {
    const activeSent = sentenceByBlankNo.get(state.activeBankedNo) || '';
    const cue = analyzeBlankCueLocal(activeSent, state.activeBankedNo);
    const cueBox = el('div', 'ciyu-bc-cue-box');
    const cueHead = el('div', 'ciyu-bc-cue-head');
    cueHead.append(
      el('span', 'ciyu-bc-cue-badge', `空 ${state.activeBankedNo} 析`),
      el('strong', 'ciyu-bc-cue-label', cue.label)
    );
    if (cue.targetPos !== 'all') {
      const isFiltered = state.bankedPosFilter === cue.targetPos;
      const quickFilterBtn = el(
        'button',
        isFiltered ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        isFiltered ? '已筛词性' : `只看 ${cue.targetPos}`
      );
      quickFilterBtn.type = 'button';
      quickFilterBtn.addEventListener('click', () => {
        state.bankedPosFilter = isFiltered ? 'all' : cue.targetPos;
        render();
      });
      cueHead.appendChild(quickFilterBtn);
    }
    cueBox.append(cueHead, el('p', 'ciyu-bc-cue-reason', cue.reason));
    bcBankPane.appendChild(cueBox);

    // 词性筛选胶囊条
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
    bcBankPane.appendChild(posBar);
  }

  // 3) A–O 15 词交互网格（左键直填当前空并自动跳下一空，右键划掉排除，精学态可一键看音标释义+收词）
  const wbGrid = el('div', 'ciyu-bc-word-grid');
  for (const item of paper.bankedCloze.wordBank) {
    const usedByNo = usedWordMap.get(item.key);
    const isEliminated = state.eliminatedBankWords.has(`${paper.paperId}:${item.key}`);
    const posTags =
      item.posTags && item.posTags.length > 0 ? item.posTags : inferBankedPosFallback(item.word);
    const dimmedByPos =
      studyAidOn && state.bankedPosFilter !== 'all' && !posTags.includes(state.bankedPosFilter);
    const isSelectedForActive = Boolean(activeQ && activeQ.selectedKey === item.key);
    const isPeeked = studyAidOn && state.peekedBankWordKey === item.key;

    const cardCls = [
      'ciyu-bc-word-card',
      isSelectedForActive ? 'ciyu-bc-word-card--current' : '',
      usedByNo !== undefined && !isSelectedForActive ? 'ciyu-bc-word-card--used' : '',
      isEliminated ? 'ciyu-bc-word-card--eliminated' : '',
      dimmedByPos ? 'ciyu-bc-word-card--dimmed' : '',
      isPeeked ? 'ciyu-bc-word-card--peeked' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const wordCard = el('div', cardCls);

    const mainBtn = el('button', 'ciyu-bc-word-main');
    mainBtn.type = 'button';
    mainBtn.title =
      usedByNo !== undefined
        ? `${item.key}) ${item.word}（已填入第 ${usedByNo} 空 · 左键填入当前空，右键划掉排除）`
        : `点击填入空 〔${state.activeBankedNo ?? 26}〕（右键可划掉排除）`;
    mainBtn.append(
      el('strong', 'ciyu-option-key', `${item.key})`),
      el('span', 'ciyu-bc-word-text', item.word)
    );
    if (studyAidOn && posTags.length > 0) {
      mainBtn.appendChild(el('span', 'ciyu-bc-word-pos', posTags.join('/')));
    }
    if (usedByNo !== undefined) {
      mainBtn.appendChild(el('span', 'ciyu-bc-word-used-tag', `${usedByNo}`));
    }
    mainBtn.addEventListener('click', () => {
      const targetNo = state.activeBankedNo ?? bankedQs[0]?.number;
      if (targetNo === undefined) return;
      // 填完立刻推进到下一个未填空（须在 onAnswerObjective 同步触发重绘之前更新），形成无阻断流畅做题节奏
      const nextEmpty =
        bankedQs.find((q) => q.number > targetNo && !q.selectedKey) ??
        bankedQs.find((q) => q.number !== targetNo && !q.selectedKey);
      if (nextEmpty) {
        state.activeBankedNo = nextEmpty.number;
        state.bankedPosFilter = 'all';
        callbacks.onSelectBankedBlank?.(nextEmpty.number);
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
      peekBtn.title = `查看「${item.word}」音标与释义`;
      peekBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.peekedBankWordKey = isPeeked ? null : item.key;
        render();
      });
      wordCard.appendChild(peekBtn);
    }

    wbGrid.appendChild(wordCard);

    // 点击「释」后原地展开精简释义条（音标 + 释义 + 朗读 + 一键 +生词）
    if (isPeeked) {
      const peekDrawer = el('div', 'ciyu-bc-peek-drawer');
      const peekTop = el('div', 'ciyu-bc-peek-top');
      peekTop.appendChild(el('strong', 'ciyu-bc-peek-word', `${item.key}) ${item.word}`));
      if (item.phonetic) {
        const cleanIpa = item.phonetic.replace(/^\/+|\/+$/gu, '').trim();
        if (cleanIpa) peekTop.appendChild(el('span', 'ciyu-phonetic', `/${cleanIpa}/`));
      }
      const peekActs = el('div', 'ciyu-bc-peek-actions');
      if (callbacks.onSpeakWord) {
        const spBtn = el('button', 'ciyu-mini-btn', '朗读');
        spBtn.type = 'button';
        spBtn.addEventListener('click', () => callbacks.onSpeakWord?.(item.word));
        peekActs.appendChild(spBtn);
      }
      if (callbacks.onAddBankedWordsToVocab) {
        const addBtn = el(
          'button',
          item.inVocabulary ? 'ciyu-mini-btn' : 'ciyu-mini-btn ciyu-mini-btn--accent',
          item.inVocabulary ? '已在生词本' : '+ 生词本'
        );
        addBtn.type = 'button';
        addBtn.disabled = Boolean(item.inVocabulary);
        addBtn.addEventListener('click', () => {
          const matchedQ = bankedQs.find((q) => q.answerKey === item.key || q.selectedKey === item.key);
          const sent = matchedQ
            ? sentenceByBlankNo.get(matchedQ.number)
            : paper.bankedCloze.paragraphsWithBlanks[0];
          callbacks.onAddBankedWordsToVocab?.(paper.paperId, [{ word: item.word, sentence: sent }]);
        });
        peekActs.appendChild(addBtn);
      }
      if (callbacks.onLookupSelection) {
        const detailBtn = el('button', 'ciyu-mini-btn', '详解');
        detailBtn.type = 'button';
        detailBtn.addEventListener('click', () => {
          const rect = peekDrawer.getBoundingClientRect();
          const sent = (state.activeBankedNo ? sentenceByBlankNo.get(state.activeBankedNo) : '') || item.word;
          callbacks.onLookupSelection?.(item.word, sent, rect);
        });
        peekActs.appendChild(detailBtn);
      }
      peekTop.appendChild(peekActs);
      peekDrawer.append(
        peekTop,
        el('div', 'ciyu-bc-peek-gloss', item.gloss || '点击右侧「详解」可查完整离线词库与 AI 解析')
      );
      wbGrid.appendChild(peekDrawer);
    }
  }
  bcBankPane.appendChild(wbGrid);

  // 4) 底部快捷条：精学/交卷后支持一键批量把不熟备选词收入生词本
  const bcBankFoot = el('div', 'ciyu-bc-bank-foot');
  bcBankFoot.appendChild(
    el(
      'span',
      'ciyu-bc-foot-tip',
      studyAidOn
        ? '提示：点「释」秒查生词 · 双击正文查词 · 右键备选词划掉排除'
        : '点击文章空格再点词填入 · 右键备选词可划掉排除 · 卡壳可切右上「精学辅助」'
    )
  );
  if (studyAidOn && callbacks.onAddBankedWordsToVocab) {
    const toggleCollectBtn = el(
      'button',
      state.bankedCollectOpen ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      state.bankedCollectOpen ? '收起批量收词' : '批量收生词'
    );
    toggleCollectBtn.type = 'button';
    toggleCollectBtn.addEventListener('click', () => {
      state.bankedCollectOpen = !state.bankedCollectOpen;
      if (state.bankedCollectOpen && state.bankedCollectSelected.size === 0) {
        // 默认勾选未收录的错题正解词（支持单模块核对与整卷判分）
        for (const bq of bankedQs) {
          if (bankedGraded && bq.selectedKey !== bq.answerKey) {
            const wb = wordByKey.get(bq.answerKey);
            if (wb && !wb.inVocabulary) state.bankedCollectSelected.add(wb.key);
          }
        }
      }
      render();
    });
    bcBankFoot.appendChild(toggleCollectBtn);
  }
  bcBankPane.appendChild(bcBankFoot);

  if (studyAidOn && state.bankedCollectOpen && callbacks.onAddBankedWordsToVocab) {
    const collectBox = el('div', 'ciyu-bc-collect-box');
    const collectList = el('div', 'ciyu-bc-collect-grid');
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
      chip.append(
        el('span', undefined, `${wb.key}) ${wb.word}`),
        ...(wb.inVocabulary ? [el('span', 'ciyu-bc-collect-saved-tag', '已收')] : [])
      );
      chip.addEventListener('click', () => {
        if (state.bankedCollectSelected.has(wb.key)) state.bankedCollectSelected.delete(wb.key);
        else state.bankedCollectSelected.add(wb.key);
        render();
      });
      collectList.appendChild(chip);
    }
    const collectActRow = el('div', 'ciyu-bc-collect-actions');
    const selCount = state.bankedCollectSelected.size;
    const submitCollectBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    submitCollectBtn.type = 'button';
    submitCollectBtn.disabled = selCount === 0;
    submitCollectBtn.textContent =
      selCount > 0 ? `收入生词本（${selCount} 词 · 带真题原句）` : '先点选不认识的词';
    submitCollectBtn.addEventListener('click', () => {
      const payload = [...state.bankedCollectSelected]
        .map((k) => {
          const wb = wordByKey.get(k);
          if (!wb) return null;
          const matchedQ = bankedQs.find((q) => q.answerKey === k || q.selectedKey === k);
          const sent = matchedQ
            ? sentenceByBlankNo.get(matchedQ.number)
            : paper.bankedCloze.paragraphsWithBlanks[0];
          return { word: wb.word, sentence: sent };
        })
        .filter((x): x is { word: string; sentence: string | undefined } => Boolean(x));
      if (payload.length > 0) {
        callbacks.onAddBankedWordsToVocab?.(paper.paperId, payload);
        state.bankedCollectSelected.clear();
        state.bankedCollectOpen = false;
        render();
      }
    });
    collectActRow.appendChild(submitCollectBtn);
    collectBox.append(collectList, collectActRow);
    bcBankPane.appendChild(collectBox);
  }

  if (isPassageOnlyDual) {
    bcWorkbench.classList.add('ciyu-bc-workbench--passage-only');
    bcWorkbench.appendChild(bcPassageCol);
    bankedSec.appendChild(bcWorkbench);
  } else {
    bcWorkbench.append(bcPassageCol, bcBankPane);
    bankedSec.appendChild(bcWorkbench);

    // 折叠式题号与错题操作清单（保留完整 blockId 与错题本双向跳转；判分后允许手动收起）
    const hasHighlightedBanked = bankedQs.some((q) => q.blockId === props.highlightedQuestionBlockId);
    const showBankedRows =
      state.bankedMistakesExpanded !== null
        ? state.bankedMistakesExpanded
        : bankedGraded || hasHighlightedBanked;
    const toggleRowsBtn = el('button', 'ciyu-bc-rows-toggle');
    toggleRowsBtn.type = 'button';
    toggleRowsBtn.textContent = showBankedRows
      ? '收起逐空错题标记与下拉清单'
      : `展开逐空下拉与错题标记（${bankedQs.length} 空）`;
    toggleRowsBtn.addEventListener('click', () => {
      state.bankedMistakesExpanded = !showBankedRows;
      render();
    });
    bankedSec.appendChild(toggleRowsBtn);

    if (showBankedRows) {
      const bankedList = el('div', 'ciyu-question-list');
      for (const bq of bankedQs) {
        const isTarget = props.highlightedQuestionBlockId === bq.blockId;
        const row = el(
          'div',
          isTarget ? 'ciyu-question-item ciyu-block-highlight' : 'ciyu-question-item'
        );
        row.dataset.blockId = bq.blockId;
        row.id = bq.blockId;
        const head = el('div', 'ciyu-question-head-row');
        const leftWrap = el('div', 'ciyu-paper-info');
        leftWrap.appendChild(el('strong', undefined, `空 〔${bq.number}〕：`));

        let pickerCls = 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm ciyu-exam-picker';
        if (bankedGraded && bq.selectedKey && bq.selectedKey === bq.answerKey) {
          pickerCls += ' ciyu-exam-picker--correct';
        } else if (bankedGraded && bq.selectedKey !== bq.answerKey) {
          pickerCls += ' ciyu-exam-picker--wrong';
        } else if (bq.selectedKey) {
          pickerCls += ' ciyu-exam-picker--filled';
        }
        const pickerBtn = el('button', pickerCls);
        pickerBtn.type = 'button';
        pickerBtn.setAttribute('aria-haspopup', 'menu');
        pickerBtn.setAttribute('aria-expanded', 'false');
        const selectedWord = bq.selectedKey ? wordByKey.get(bq.selectedKey)?.word : '';
        const pickerLabel = bq.selectedKey
          ? `${bq.selectedKey}) ${selectedWord ?? ''}`.trim()
          : '未选';
        pickerBtn.append(
          el('span', 'ciyu-apple-menu-picker-label', pickerLabel),
          createIcon('chevron-down', 'sm')
        );
        pickerBtn.addEventListener('click', () => {
          const menuItems: AppleMenuItem[] = [];
          if (bq.selectedKey) {
            menuItems.push(
              {
                label: '清空选择',
                subtitle: '恢复为未作答',
                icon: 'x',
                onSelect: () => callbacks.onAnswerObjective?.(bq.number, ''),
              },
              { type: 'separator' }
            );
          }
          for (const wb of paper.bankedCloze.wordBank) {
            const usedBy = usedWordMap.get(wb.key);
            menuItems.push({
              label: `${wb.key}) ${wb.word}`,
              subtitle:
                usedBy !== undefined && usedBy !== bq.number
                  ? `已用于第 ${usedBy} 空`
                  : studyAidOn && wb.gloss
                  ? wb.gloss
                  : undefined,
              checked: bq.selectedKey === wb.key,
              onSelect: () => callbacks.onAnswerObjective?.(bq.number, wb.key),
            });
          }
          toggleAppleMenu(pickerBtn, menuItems, { align: 'left', minWidth: 212 });
        });
        leftWrap.appendChild(pickerBtn);

        const rightWrap = el('div', 'ciyu-paper-actions');
        rightWrap.appendChild(
          createMistakeActionControl({
            paperId: paper.paperId,
            questionNumber: bq.number,
            blockId: bq.blockId,
            questionType: 'banked_cloze',
            stemPreview: `选词填空第 〔${bq.number}〕 空`,
            myAnswer: bq.selectedKey ?? '未作答',
            correctAnswer: `${bq.answerKey} (${bq.answerWord})`,
          })
        );
        head.append(leftWrap, rightWrap);
        row.appendChild(head);
        bankedList.appendChild(row);
      }
      bankedSec.appendChild(bankedList);
    }
  }

  return bankedSec;
}
