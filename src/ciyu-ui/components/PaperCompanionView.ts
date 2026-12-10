import { el } from '../dom';
import { createIcon } from '../icons';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { buildExamWritingGraderCard } from './ExamWritingGrader';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import type {
  ExamChoiceQuestion,
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  MistakeQuestionType,
  PaperCompanionTab,
  UIComponentHandle,
} from '../types';

type BankedPosFilter = 'all' | 'n.' | 'v.' | 'adj.' | 'adv.';
type ReadingSectionTab = 'banked' | 'matching' | 'careful';
type CompanionSectionTab = 'writing' | 'listening' | 'banked' | 'matching' | 'careful' | 'translation';

function stripBankedDirections(paragraph: string): string {
  return String(paragraph || '')
    .replace(
      /^(?:Directions\s*:\s*)?(?:In this section[\s\S]*?)?select one word for each blank[\s\S]*?(?:more than once|only once)\.\s*/iu,
      ''
    )
    .trim();
}

function splitBankedSentences(paragraph: string): string[] {
  const clean = String(paragraph || '').replace(/\s+/gu, ' ').trim();
  if (!clean) return [];
  const raw = clean.replace(/([.!?]["”’）)]?)\s+(?=[A-Z“"‘'〔])/gu, '$1\n').split('\n');
  const out: string[] = [];
  for (const part of raw) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (out.length > 0 && /\b(?:U\.S|U\.K|Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|No)\.$/.test(out[out.length - 1])) {
      out[out.length - 1] = `${out[out.length - 1]} ${trimmed}`;
    } else {
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : [clean];
}

function inferPosFallback(word: string): Array<'n.' | 'v.' | 'adj.' | 'adv.'> {
  const w = String(word || '').trim().toLowerCase();
  const out = new Set<'n.' | 'v.' | 'adj.' | 'adv.'>();
  if (w.endsWith('ly') && w.length > 4) out.add('adv.');
  if (/(?:tion|sion|ment|ness|ity|ance|ence|ship|ism|ist|ure|dom|hood|logy)$/u.test(w)) out.add('n.');
  if (/(?:ous|ive|ful|less|able|ible|al|ic|ary|ory|ent|ant)$/u.test(w)) out.add('adj.');
  if (/(?:ize|ise|ify|ate|ed|ing)$/u.test(w)) out.add('v.');
  if (w.endsWith('ed') || w.endsWith('ing')) out.add('adj.');
  return [...out];
}

function analyzeBlankCue(sentence: string, blankNo: number): { targetPos: BankedPosFilter; label: string; reason: string } {
  const token = `〔${blankNo}〕`;
  const idx = sentence.indexOf(token);
  if (idx < 0) {
    return { targetPos: 'all', label: '语境判断', reason: '结合前后句主谓结构与逻辑关系选择词性与词义。' };
  }
  const before = sentence.slice(0, idx).trim();
  const after = sentence.slice(idx + token.length).trim();
  const prevWord = (before.match(/([A-Za-z'-]+)\s*$/u)?.[1] || '').toLowerCase();
  const nextWord = (after.match(/^([A-Za-z'-]+)/u)?.[1] || '').toLowerCase();

  if (/\b(?:to|will|would|shall|should|can|could|may|might|must|do|does|did)\s*$/iu.test(before)) {
    return { targetPos: 'v.', label: '动词原形 v.', reason: `空格前有「${prevWord}」，优先寻找动词原形。` };
  }
  if (/\b(?:is|are|was|were|be|been|being|become|became|seem|seems|remain|remains|feel|feels)\s*$/iu.test(before)) {
    return {
      targetPos: 'adj.',
      label: '形容词 / 分词',
      reason: `系动词「${prevWord}」后常接形容词、过去分词（被动）或现在分词。`,
    };
  }
  if (/\b(?:has|have|had)\s+(?:been\s+)?$/iu.test(before)) {
    return { targetPos: 'v.', label: '过去分词 v.-ed', reason: '完成时助动词 have/has/had 后需填动词过去分词。' };
  }
  if (/\b(?:a|an|the|this|that|these|those|my|your|his|her|its|our|their|some|any|many|few|several|no|every|each)\s*$/iu.test(before)) {
    if (/^(?:(?:of|in|on|at|to|for|with|by|from|that|which|who|and|or|but|is|are|was|were)\b|[,.;:!?])/iu.test(after) || !nextWord) {
      return { targetPos: 'n.', label: '名词 n.', reason: `限定词「${prevWord}」后紧接介词或句尾，空格应填名词。` };
    }
    return { targetPos: 'adj.', label: '形容词 / 名词', reason: `限定词「${prevWord}」与「${nextWord}」之间，常填形容词作定语或复合名词。` };
  }
  if (/\b(?:very|more|most|less|quite|rather|extremely|highly|deeply|increasingly|so|too)\s*$/iu.test(before)) {
    return { targetPos: 'adj.', label: '形容词 / 副词', reason: `程度副词「${prevWord}」后常修饰形容词或副词。` };
  }
  if (/\b(?:in|on|at|by|for|with|without|from|about|through|during|into|of|after|before|when|while)\s*$/iu.test(before)) {
    const endsAfter =
      !nextWord ||
      /^(?:(?:of|in|on|at|to|for|with|by|from|that|which|who|and|or|but|is|are|was|were)\b|[,.;:!?])/iu.test(after);
    if (!endsAfter) {
      return {
        targetPos: 'adj.',
        label: '形容词 / 名词',
        reason: `介词「${prevWord}」与「${nextWord}」之间，常填形容词修饰后面名词。`,
      };
    }
    return { targetPos: 'n.', label: '名词 / 动名词', reason: `介词/连词「${prevWord}」后常接名词或 -ing 形式。` };
  }
  return { targetPos: 'all', label: '结合句意', reason: '先判断空缺成分（主/谓/宾/定/状），再用词性筛选缩小范围。' };
}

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
  let bankedPosFilter: BankedPosFilter = 'all';
  let peekedBankWordKey: string | null = null;
  const eliminatedBankWords = new Set<string>();
  const eliminatedOptions = new Set<string>();
  let bankedCollectOpen = false;
  const bankedCollectSelected = new Set<string>();
  let bankedRowsExpanded: boolean | null = null;
  let translationDisplayMode: 'zh' | 'bilingual' = 'zh';
  let activeCompanionSection: CompanionSectionTab = (() => {
    const s = initialProps.activeSection;
    if (s === 'writing' || s === 'listening' || s === 'banked' || s === 'matching' || s === 'careful' || s === 'translation') {
      return s;
    }
    return 'banked';
  })();
  let writingRefExpanded = false;
  let translationRefExpanded = false;
  let lastPaperId: string | null = initialProps.activePaper?.paperId ?? null;
  let lastSyncedPropSection: ExamPaperSectionId = initialProps.activeSection;

  // 防误清空（二次轻触确认）& 漏题判分确认条 & 匹配/精读键盘焦点题号
  let armedResetKey: string | null = null;
  let armedResetTimer: number | null = null;
  let pendingSectionGrade: { section: ReadingSectionTab; missingCount: number; firstMissingNo: number | null } | null = null;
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

  function renderWritingCompanion(paper: NonNullable<ExamWorkspaceProps['activePaper']>): HTMLElement {
    const wrap = el('div', 'ciyu-pc-pane');
    const bar = el('div', 'ciyu-pc-section-bar');
    bar.append(
      el('span', 'ciyu-bc-progress-pill', 'Part I · 写作助手'),
      el('span', 'ciyu-pc-hint', '建议 30 分钟 · 150–200 词')
    );
    wrap.appendChild(bar);

    const card = el('div', 'ciyu-surface ciyu-pc-assist-card');
    card.append(
      el('strong', 'ciyu-settings-title', '写作思路速览'),
      el(
        'p',
        'ciyu-toggle-desc',
        '1. 审清题干核心立场与体裁；2. 首段开门见山亮观点，主体两段分别给论据/例证，尾段重申升华；3. 写完可展开下方范文对照高分表达。'
      )
    );
    if (paper.writing.sampleEssay) {
      const toggleBtn = el(
        'button',
        writingRefExpanded ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        writingRefExpanded ? '收起写作参考范文' : '展开写作参考范文'
      );
      toggleBtn.type = 'button';
      toggleBtn.setAttribute('aria-expanded', String(writingRefExpanded));
      toggleBtn.addEventListener('click', () => {
        writingRefExpanded = !writingRefExpanded;
        render();
      });
      card.appendChild(toggleBtn);
      if (writingRefExpanded) {
        const refBox = el('div', 'ciyu-pc-ref-body ciyu-selectable-prose');
        for (const para of paper.writing.sampleEssay.split(/\n+/).filter(Boolean)) {
          refBox.appendChild(el('p', 'ciyu-pc-ref-para', para));
        }
        card.appendChild(refBox);
      }
    }
    card.appendChild(
      buildExamWritingGraderCard({
        paperId: paper.paperId,
        kind: 'writing',
        promptText: `${paper.writing.directions}\n${paper.writing.prompt}`,
        referenceText: paper.writing.sampleEssay,
        grade: props.writingGrades?.[`${paper.paperId}:writing`] ?? null,
        callbacks,
      })
    );
    wrap.appendChild(card);
    return wrap;
  }

  function renderListeningCompanion(paper: NonNullable<ExamWorkspaceProps['activePaper']>): HTMLElement {
    const wrap = el('div', 'ciyu-pc-pane');
    const allQs = paper.listening.groups.flatMap((g) => g.questions);
    const answered = allQs.filter((q) => Boolean(q.selectedKey)).length;
    const bar = el('div', 'ciyu-pc-section-bar');
    bar.append(
      el('span', 'ciyu-bc-progress-pill', `Part II · 听力 ${answered} / ${allQs.length}`),
      el('span', 'ciyu-pc-hint', '点题号定位左屏')
    );
    wrap.appendChild(bar);

    const card = el('div', 'ciyu-surface ciyu-pc-assist-card');
    const ctaRow = el('div', 'ciyu-pc-assist-actions');
    if (callbacks.onStartFullListeningExam) {
      const fullBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '完整听一遍');
      fullBtn.type = 'button';
      fullBtn.title = '从 00:00 连播 25 题考场模考';
      fullBtn.addEventListener('click', () => callbacks.onStartFullListeningExam?.(paper.paperId));
      ctaRow.appendChild(fullBtn);
    }
    if (callbacks.onEnterDualListening) {
      const dualBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '双屏逐段精听');
      dualBtn.type = 'button';
      dualBtn.title = '左屏听音做题 · 右屏实时双语原文对照';
      dualBtn.addEventListener('click', () => callbacks.onEnterDualListening?.());
      ctaRow.appendChild(dualBtn);
    }
    if (ctaRow.childElementCount > 0) card.appendChild(ctaRow);

    if (allQs.length > 0) {
      const dotGrid = el('div', 'ciyu-exam-sheet-strip');
      for (const q of allQs) {
        let cls = 'ciyu-exam-sheet-dot';
        if (props.graded) {
          cls += q.selectedKey === q.answerKey ? ' ciyu-exam-sheet-dot--right' : ' ciyu-exam-sheet-dot--wrong';
        } else if (q.selectedKey) {
          cls += ' ciyu-exam-sheet-dot--answered';
        }
        const dot = el('button', cls, String(q.number));
        dot.type = 'button';
        dot.title = q.selectedKey ? `第 ${q.number} 题（已选 ${q.selectedKey}）· 点击定位左屏` : `第 ${q.number} 题（未作答）· 点击定位左屏`;
        dot.addEventListener('click', () => dispatchLeftAnchor('listening', String(q.number)));
        dotGrid.appendChild(dot);
      }
      card.appendChild(dotGrid);
    }
    wrap.appendChild(card);
    return wrap;
  }

  function renderTranslationCompanion(paper: NonNullable<ExamWorkspaceProps['activePaper']>): HTMLElement {
    const wrap = el('div', 'ciyu-pc-pane');
    const bar = el('div', 'ciyu-pc-section-bar');
    bar.append(
      el('span', 'ciyu-bc-progress-pill', 'Part IV · 翻译对照'),
      el('span', 'ciyu-pc-hint', '建议 30 分钟 · 汉译英')
    );
    wrap.appendChild(bar);

    const card = el('div', 'ciyu-surface ciyu-pc-assist-card');
    card.append(
      el('strong', 'ciyu-settings-title', '翻译自检建议'),
      el(
        'p',
        'ciyu-toggle-desc',
        '先拆主干定主谓与时态，再处理定语从句、被动语态与高频专有名词；翻完点击下方展开官方参考译文与要点逐句核对。'
      )
    );
    if (paper.translation.referenceEn) {
      const toggleBtn = el(
        'button',
        translationRefExpanded ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        translationRefExpanded ? '收起参考译文与要点' : '展开参考译文与要点'
      );
      toggleBtn.type = 'button';
      toggleBtn.setAttribute('aria-expanded', String(translationRefExpanded));
      toggleBtn.addEventListener('click', () => {
        translationRefExpanded = !translationRefExpanded;
        render();
      });
      card.appendChild(toggleBtn);
      if (translationRefExpanded) {
        const refBox = el('div', 'ciyu-pc-ref-body ciyu-selectable-prose');
        for (const para of paper.translation.referenceEn.split(/\n+/).filter(Boolean)) {
          refBox.appendChild(el('p', 'ciyu-pc-ref-para', para));
        }
        card.appendChild(refBox);
      }
    }
    card.appendChild(
      buildExamWritingGraderCard({
        paperId: paper.paperId,
        kind: 'translation',
        promptText: `${paper.translation.directions}\n${paper.translation.sourceZh}`,
        referenceText: paper.translation.referenceEn,
        grade: props.writingGrades?.[`${paper.paperId}:translation`] ?? null,
        callbacks,
      })
    );
    wrap.appendChild(card);
    return wrap;
  }

  function createMistakeControl(payload: {
    paperId: string;
    questionNumber: number;
    blockId: string;
    questionType: MistakeQuestionType;
    stemPreview: string;
    myAnswer: string;
    correctAnswer: string;
    options?: Array<{ key: string; text: string }>;
  }): HTMLElement {
    const existing = props.mistakeByQuestion[payload.questionNumber];
    if (existing) {
      const btn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
      btn.type = 'button';
      btn.append(createIcon('flag', 'sm'), el('span', undefined, '已收错题'));
      btn.addEventListener('click', () => callbacks.onViewMistakeRecord?.(existing));
      return btn;
    }
    const btn = el('button', 'ciyu-mini-btn');
    btn.type = 'button';
    btn.append(createIcon('plus', 'sm'), el('span', undefined, '错题'));
    btn.addEventListener('click', () => callbacks.onAddQuestionToMistakes?.(payload));
    return btn;
  }

  function renderChoiceQuestion(paperId: string, q: ExamChoiceQuestion): HTMLElement {
    const isTarget = props.highlightedQuestionBlockId === q.blockId;
    const isFocused = focusedCarefulNo === q.number;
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
      if (focusedCarefulNo !== q.number) {
        focusedCarefulNo = q.number;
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

  function renderBankedQuestions(paper: NonNullable<ExamWorkspaceProps['activePaper']>): HTMLElement {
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
      bankedPosFilter = 'all';
      peekedBankWordKey = null;
      bankedCollectOpen = false;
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
        : `正在填 空 〔${activeQ.number}〕`;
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
        const isFiltered = bankedPosFilter === cue.targetPos;
        const quickBtn = el(
          'button',
          isFiltered ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
          isFiltered ? '已筛词性' : `只看 ${cue.targetPos}`
        );
        quickBtn.type = 'button';
        quickBtn.addEventListener('click', () => {
          bankedPosFilter = isFiltered ? 'all' : cue.targetPos;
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
          bankedPosFilter === pi.id ? 'ciyu-bc-pos-pill ciyu-bc-pos-pill--active' : 'ciyu-bc-pos-pill',
          pi.label
        );
        pBtn.type = 'button';
        pBtn.addEventListener('click', () => {
          bankedPosFilter = pi.id;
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
      const isElim = eliminatedBankWords.has(`${paper.paperId}:${item.key}`);
      const posTags = item.posTags && item.posTags.length > 0 ? item.posTags : inferPosFallback(item.word);
      const dimmed = studyAidOn && bankedPosFilter !== 'all' && !posTags.includes(bankedPosFilter);
      const isCur = Boolean(activeQ && activeQ.selectedKey === item.key);
      const isPeeked = studyAidOn && peekedBankWordKey === item.key;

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
          bankedPosFilter = 'all';
          callbacks.onSelectBankedBlank?.(nextEmpty.number);
          dispatchLeftAnchor('banked', String(nextEmpty.number), true);
        }
        callbacks.onAnswerObjective?.(targetNo, item.key);
      });
      mainBtn.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        const eKey = `${paper.paperId}:${item.key}`;
        if (eliminatedBankWords.has(eKey)) eliminatedBankWords.delete(eKey);
        else eliminatedBankWords.add(eKey);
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
          peekedBankWordKey = isPeeked ? null : item.key;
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
          const addBtn = el(
            'button',
            item.inVocabulary ? 'ciyu-mini-btn' : 'ciyu-mini-btn ciyu-mini-btn--accent',
            item.inVocabulary ? '已收' : '+生词'
          );
          addBtn.type = 'button';
          addBtn.disabled = Boolean(item.inVocabulary);
          addBtn.addEventListener('click', () => {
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
        bankedCollectOpen ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        bankedCollectOpen ? '收起收词' : '批量收词'
      );
      colBtn.type = 'button';
      colBtn.addEventListener('click', () => {
        bankedCollectOpen = !bankedCollectOpen;
        if (bankedCollectOpen && bankedCollectSelected.size === 0 && bankedGraded) {
          for (const bq of bankedQs) {
            if (bq.selectedKey !== bq.answerKey) {
              const wb = wordByKey.get(bq.answerKey);
              if (wb && !wb.inVocabulary) bankedCollectSelected.add(wb.key);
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

    if (studyAidOn && bankedCollectOpen && callbacks.onAddBankedWordsToVocab) {
      const box = el('div', 'ciyu-bc-collect-box');
      const grid = el('div', 'ciyu-bc-collect-grid');
      for (const wb of paper.bankedCloze.wordBank) {
        const checked = bankedCollectSelected.has(wb.key);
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
          if (bankedCollectSelected.has(wb.key)) bankedCollectSelected.delete(wb.key);
          else bankedCollectSelected.add(wb.key);
          render();
        });
        grid.appendChild(chip);
      }
      const subBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      subBtn.type = 'button';
      subBtn.disabled = bankedCollectSelected.size === 0;
      subBtn.textContent =
        bankedCollectSelected.size > 0
          ? `收入生词本（${bankedCollectSelected.size} 词）`
          : '先勾选不认识的词';
      subBtn.addEventListener('click', () => {
        const payload = [...bankedCollectSelected]
          .map((k) => {
            const wb = wordByKey.get(k);
            if (!wb) return null;
            const mq = bankedQs.find((q) => q.answerKey === k || q.selectedKey === k);
            return { word: wb.word, sentence: mq ? sentenceByBlankNo.get(mq.number) : undefined };
          })
          .filter((x): x is { word: string; sentence: string | undefined } => Boolean(x));
        if (payload.length > 0) {
          callbacks.onAddBankedWordsToVocab?.(paper.paperId, payload);
          bankedCollectSelected.clear();
          bankedCollectOpen = false;
          render();
        }
      });
      box.append(grid, subBtn);
      wrap.appendChild(box);
    }

    // 折叠式逐空错题标记（含完整题号检查；判分后默认展开，但允许手动收起）
    const showRows = bankedRowsExpanded !== null ? bankedRowsExpanded : bankedGraded;
    const toggleRows = el(
      'button',
      'ciyu-bc-rows-toggle',
      showRows ? '收起逐空答题卡与错题标记' : `展开逐空答题卡与错题标记（${bankedQs.length} 空）`
    );
    toggleRows.type = 'button';
    toggleRows.addEventListener('click', () => {
      bankedRowsExpanded = !showRows;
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

  function renderMatchingQuestions(paper: NonNullable<ExamWorkspaceProps['activePaper']>): HTMLElement {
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

    if (focusedMatchNo === null || !qs.some((q) => q.number === focusedMatchNo)) {
      focusedMatchNo = qs.find((q) => !q.selectedKey)?.number ?? qs[0]?.number ?? null;
    }

    const list = el('div', 'ciyu-question-list');
    for (const mq of qs) {
      const isFocused = focusedMatchNo === mq.number;
      const row = el(
        'div',
        isFocused ? 'ciyu-question-item ciyu-question-item--focused' : 'ciyu-question-item'
      );
      row.dataset.blockId = mq.blockId;
      row.dataset.qNo = String(mq.number);
      row.tabIndex = 0;
      row.addEventListener('click', () => {
        if (focusedMatchNo !== mq.number) {
          focusedMatchNo = mq.number;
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

  function renderCarefulQuestions(paper: NonNullable<ExamWorkspaceProps['activePaper']>): HTMLElement {
    const wrap = el('div', 'ciyu-pc-pane');
    const allQs = paper.carefulReading.passages.flatMap((p) => p.questions);
    const carefulGraded = props.graded || (props.checkedSections?.includes('careful') ?? false);
    const filled = allQs.filter((q) => Boolean(q.selectedKey)).length;
    const correctCount = allQs.filter((q) => q.selectedKey === q.answerKey).length;
    const bar = el('div', 'ciyu-pc-section-bar');
    bar.append(
      el('span', 'ciyu-bc-progress-pill', `仔细阅读 · 已答 ${filled} / ${allQs.length}`),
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

    if (focusedCarefulNo === null || !allQs.some((q) => q.number === focusedCarefulNo)) {
      focusedCarefulNo = allQs.find((q) => !q.selectedKey)?.number ?? allQs[0]?.number ?? null;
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
        qList.appendChild(renderChoiceQuestion(paper.paperId, q));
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

  function renderTranslationPane(
    paper: NonNullable<ExamWorkspaceProps['activePaper']>,
    sec: ReadingSectionTab
  ): HTMLElement {
    const wrap = el('div', 'ciyu-pc-pane');
    const isCet4 = props.examLevel === 'cet4' || paper.paperId.startsWith('cet4-');
    const levelLabel = isCet4 ? '四级' : '六级';
    const installedCount = props.readingTransInstalledCount ?? 0;
    const totalCount = props.readingTransTotalCount ?? (isCet4 ? 18 : 15);
    const busy = props.readingTransBatchBusy ?? null;

    if (busy && props.readingTransBatchProgressText) {
      const prog = el('div', 'ciyu-banner ciyu-banner--info');
      const m = el('div', 'ciyu-banner-main');
      m.append(el('span', 'ciyu-spinner'), el('span', undefined, props.readingTransBatchProgressText));
      prog.appendChild(m);
      wrap.appendChild(prog);
    }

    // 若尚未下载当前级别的阅读译文对照库 → 展示苹果风一键下载卡片（与离线听力一致）
    if (!props.readingTransInstalled || !props.readingTranslation) {
      const emptyCard = el('div', 'ciyu-surface ciyu-pc-trans-empty');
      const iconWrap = el('div', 'ciyu-state-icon');
      iconWrap.appendChild(createIcon('languages', 'lg'));
      emptyCard.append(
        iconWrap,
        el('h4', 'ciyu-pc-trans-empty-title', `下载${levelLabel}完整文章翻译对照库`),
        el(
          'p',
          'ciyu-pc-trans-empty-desc',
          `像离线听力一样，一键将全部 ${totalCount} 套${levelLabel}真题阅读（选词填空 + 段落匹配 + 仔细阅读）的完整逐段精译导入本地库，右侧秒开对照，也支持随时一键删除释放空间。`
        )
      );
      const dlBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      dlBtn.type = 'button';
      dlBtn.disabled = Boolean(busy);
      dlBtn.append(
        createIcon('download', 'sm'),
        el(
          'span',
          undefined,
          busy === 'downloading'
            ? '正在导入阅读译文库…'
            : `一键下载${levelLabel}阅读译文库（${totalCount} 套）`
        )
      );
      dlBtn.addEventListener('click', () =>
        callbacks.onBatchDownloadReadingTranslations?.(isCet4 ? 'cet4' : 'cet6')
      );
      emptyCard.appendChild(dlBtn);
      wrap.appendChild(emptyCard);
      return wrap;
    }

    const rTrans = props.readingTranslation;

    // 顶部控制栏：仅译文 / 中英对照 + 打开笔记 / 一键删除译文库
    const ctrlBar = el('div', 'ciyu-pc-trans-bar');
    const dispSeg = el('div', 'ciyu-bc-mode-seg');
    const zhOnlyBtn = el(
      'button',
      translationDisplayMode === 'zh' ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
      '仅译文'
    );
    zhOnlyBtn.type = 'button';
    zhOnlyBtn.title = '左侧已有英文原文，右侧只看中文译文更清爽';
    zhOnlyBtn.addEventListener('click', () => {
      translationDisplayMode = 'zh';
      render();
    });
    const biBtn = el(
      'button',
      translationDisplayMode === 'bilingual' ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
      '中英对照'
    );
    biBtn.type = 'button';
    biBtn.title = '每段同时展示英文原文与中文译文';
    biBtn.addEventListener('click', () => {
      translationDisplayMode = 'bilingual';
      render();
    });
    dispSeg.append(zhOnlyBtn, biBtn);

    const rightActs = el('div', 'ciyu-pc-trans-acts');
    if (rTrans.notePath && callbacks.onOpenLocalNote) {
      const noteBtn = el('button', 'ciyu-mini-btn', '译文笔记');
      noteBtn.type = 'button';
      noteBtn.title = rTrans.notePath;
      noteBtn.addEventListener('click', () => callbacks.onOpenLocalNote?.(rTrans.notePath!));
      rightActs.appendChild(noteBtn);
    }
    if (callbacks.onBatchUninstallReadingTranslations) {
      // 破坏性「一键删除库」收纳进 ••• 菜单，彻底杜绝紧挨「译文笔记」误触
      const moreTransBtn = el('button', 'ciyu-icon-btn');
      moreTransBtn.type = 'button';
      moreTransBtn.disabled = Boolean(busy);
      moreTransBtn.title = '阅读译文库管理';
      moreTransBtn.setAttribute('aria-label', '阅读译文库管理');
      moreTransBtn.setAttribute('aria-haspopup', 'menu');
      moreTransBtn.appendChild(createIcon('more-horizontal', 'sm'));
      moreTransBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mItems: AppleMenuItem[] = [
          {
            label: `一键删除${levelLabel}阅读译文库`,
            subtitle: `移除全部 ${installedCount} 套本地译文文件（可随时重新离线下载）`,
            icon: 'trash-2',
            destructive: true,
            onSelect: () =>
              callbacks.onBatchUninstallReadingTranslations?.(isCet4 ? 'cet4' : 'cet6'),
          },
        ];
        toggleAppleMenu(moreTransBtn, mItems, { align: 'right', minWidth: 232, ariaLabel: '阅读译文库管理' });
      });
      rightActs.appendChild(moreTransBtn);
    }
    ctrlBar.append(dispSeg, rightActs);
    wrap.appendChild(ctrlBar);

    const list = el('div', 'ciyu-pc-trans-list');

    if (sec === 'banked') {
      const enParas = paper.bankedCloze.paragraphsWithBlanks.map((p, i) =>
        i === 0 ? stripBankedDirections(p) : p
      );
      const count = Math.max(enParas.length, rTrans.banked.length);
      for (let i = 0; i < count; i++) {
        const card = el('article', 'ciyu-pc-trans-card');
        card.appendChild(el('span', 'ciyu-pc-trans-tag', `第 ${i + 1} 段`));
        if (translationDisplayMode === 'bilingual' && enParas[i]) {
          card.appendChild(el('p', 'ciyu-pc-trans-en ciyu-selectable-prose', enParas[i]));
        }
        const zh = rTrans.banked[i] || '（该段译文暂缺）';
        const zhEl = el('p', 'ciyu-pc-trans-zh');
        // 高亮空号 〔26〕–〔35〕 方便核对
        for (const part of zh.split(/(〔\d+〕)/gu)) {
          if (/^〔\d+〕$/u.test(part)) {
            zhEl.appendChild(el('span', 'ciyu-pc-blank-chip', part));
          } else {
            zhEl.appendChild(document.createTextNode(part));
          }
        }
        card.appendChild(zhEl);
        list.appendChild(card);
      }
    } else if (sec === 'matching') {
      const zhByLetter = new Map(rTrans.matching.map((m) => [m.letter, m.zh]));
      for (const p of paper.matching.paragraphs) {
        const card = el('article', 'ciyu-pc-trans-card');
        const head = el('div', 'ciyu-pc-trans-card-head');
        const letterBtn = el('button', 'ciyu-pc-trans-letter-btn', `段落 ${p.letter}`);
        letterBtn.type = 'button';
        letterBtn.title = `点击将左侧原文定位到段落 ${p.letter}`;
        letterBtn.addEventListener('click', () =>
          callbacks.onScrollLeftToParagraph?.('matching', p.letter)
        );
        head.appendChild(letterBtn);
        card.appendChild(head);
        if (translationDisplayMode === 'bilingual') {
          card.appendChild(el('p', 'ciyu-pc-trans-en ciyu-selectable-prose', p.text));
        }
        card.appendChild(
          el('p', 'ciyu-pc-trans-zh', zhByLetter.get(p.letter) || '（该段译文暂缺）')
        );
        list.appendChild(card);
      }
    } else {
      paper.carefulReading.passages.forEach((psg, pIdx) => {
        const groupHead = el('div', 'ciyu-pc-passage-qhead');
        groupHead.appendChild(el('strong', 'ciyu-settings-title', psg.title));
        if (callbacks.onScrollLeftToParagraph) {
          const locBtn = el('button', 'ciyu-mini-btn', '定位左侧文章');
          locBtn.type = 'button';
          locBtn.addEventListener('click', () =>
            callbacks.onScrollLeftToParagraph?.('careful', String(pIdx))
          );
          groupHead.appendChild(locBtn);
        }
        list.appendChild(groupHead);
        const zhParas = rTrans.careful[pIdx]?.paragraphs || [];
        const count = Math.max(psg.paragraphs.length, zhParas.length);
        for (let i = 0; i < count; i++) {
          const card = el('article', 'ciyu-pc-trans-card');
          card.appendChild(el('span', 'ciyu-pc-trans-tag', `第 ${i + 1} 段`));
          if (translationDisplayMode === 'bilingual' && psg.paragraphs[i]) {
            card.appendChild(el('p', 'ciyu-pc-trans-en ciyu-selectable-prose', psg.paragraphs[i]));
          }
          card.appendChild(el('p', 'ciyu-pc-trans-zh', zhParas[i] || '（该段译文暂缺）'));
          list.appendChild(card);
        }
      });
    }

    wrap.appendChild(list);
    return wrap;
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

    bodyHost.replaceChildren();
    if (secTab === 'writing') {
      bodyHost.appendChild(renderWritingCompanion(paper));
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }
    if (secTab === 'listening') {
      bodyHost.appendChild(renderListeningCompanion(paper));
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }
    if (secTab === 'translation') {
      bodyHost.appendChild(renderTranslationCompanion(paper));
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }

    if (companionTab === 'translation') {
      bodyHost.appendChild(renderTranslationPane(paper, readingTab));
      // 译文对照模式下不展示做题判分底栏，给译文卡片腾出完整阅读空间
      footHost.hidden = true;
      if (savedScrollTop >= 0 && scrollHost) scrollHost.scrollTop = savedScrollTop;
      return;
    }

    if (readingTab === 'banked') {
      bodyHost.appendChild(renderBankedQuestions(paper));
    } else if (readingTab === 'matching') {
      bodyHost.appendChild(renderMatchingQuestions(paper));
    } else {
      bodyHost.appendChild(renderCarefulQuestions(paper));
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
          window.requestAnimationFrame(() => {
            bodyHost
              .querySelector<HTMLElement>(`[data-q-no="${targetNo}"]`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

  // 全阅读模块键盘流：选词填空 A–O / ←→ · 段落匹配 A–P / ↑↓ · 仔细阅读 A–D(1–4) / ↑↓（仅焦点在词屿内响应，绝不劫持外部窗格）
  const onCompanionKeydown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!root.isConnected || root.hidden) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const paper = props.activePaper;
    if (
      !paper ||
      (props.companionTab ?? 'questions') !== 'questions' ||
      (activeCompanionSection !== 'banked' &&
        activeCompanionSection !== 'matching' &&
        activeCompanionSection !== 'careful')
    ) {
      return;
    }
    const activeEl = root.ownerDocument?.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT' ||
        activeEl.isContentEditable)
    ) {
      return;
    }
    // 严格防止劫持 Obsidian 其他编辑器/面板中的焦点（仅在焦点位于词屿 UI 或 body 时响应）
    const inCiyuUi = Boolean(
      !activeEl ||
        activeEl === root.ownerDocument?.body ||
        activeEl.closest?.('.ciyu-ui')
    );
    if (!inCiyuUi) return;

    if (activeCompanionSection === 'matching') {
      const matchQs = paper.matching.questions;
      if (!matchQs.length) return;
      const curNo =
        focusedMatchNo && matchQs.some((q) => q.number === focusedMatchNo)
          ? focusedMatchNo
          : matchQs.find((q) => !q.selectedKey)?.number ?? matchQs[0].number;
      const curIdx = matchQs.findIndex((q) => q.number === curNo);

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const nextIdx = e.key === 'ArrowUp' ? curIdx - 1 : curIdx + 1;
        if (nextIdx >= 0 && nextIdx < matchQs.length) {
          e.preventDefault();
          e.stopPropagation();
          focusedMatchNo = matchQs[nextIdx].number;
          render();
          window.requestAnimationFrame(() => {
            bodyHost
              .querySelector<HTMLElement>(`[data-q-no="${focusedMatchNo}"]`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (matchQs[curIdx]?.selectedKey) {
          e.preventDefault();
          e.stopPropagation();
          callbacks.onAnswerObjective?.(curNo, '');
        }
        return;
      }
      if (e.key === 'Enter') {
        const graded = props.graded || (props.checkedSections?.includes('matching') ?? false);
        if (!graded && matchQs.every((q) => Boolean(q.selectedKey))) {
          e.preventDefault();
          e.stopPropagation();
          if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection('matching');
          else callbacks.onSubmitGrading?.();
        }
        return;
      }
      if (/^[a-zA-Z]$/u.test(e.key)) {
        const letter = e.key.toUpperCase();
        if (!paper.matching.paragraphs.some((p) => p.letter === letter)) return;
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          matchQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (curIdx + 1 < matchQs.length ? matchQs[curIdx + 1] : null);
        if (nextEmpty) focusedMatchNo = nextEmpty.number;
        callbacks.onAnswerObjective?.(curNo, letter);
        window.requestAnimationFrame(() => {
          bodyHost
            .querySelector<HTMLElement>(`[data-q-no="${focusedMatchNo}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return;
    }

    if (activeCompanionSection === 'careful') {
      const carefulQs = paper.carefulReading.passages.flatMap((p) => p.questions);
      if (!carefulQs.length) return;
      const curNo =
        focusedCarefulNo && carefulQs.some((q) => q.number === focusedCarefulNo)
          ? focusedCarefulNo
          : carefulQs.find((q) => !q.selectedKey)?.number ?? carefulQs[0].number;
      const curIdx = carefulQs.findIndex((q) => q.number === curNo);

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const nextIdx = e.key === 'ArrowUp' ? curIdx - 1 : curIdx + 1;
        if (nextIdx >= 0 && nextIdx < carefulQs.length) {
          e.preventDefault();
          e.stopPropagation();
          focusedCarefulNo = carefulQs[nextIdx].number;
          render();
          window.requestAnimationFrame(() => {
            bodyHost
              .querySelector<HTMLElement>(`[data-q-no="${focusedCarefulNo}"]`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (carefulQs[curIdx]?.selectedKey) {
          e.preventDefault();
          e.stopPropagation();
          callbacks.onAnswerObjective?.(curNo, '');
        }
        return;
      }
      if (e.key === 'Enter') {
        const graded = props.graded || (props.checkedSections?.includes('careful') ?? false);
        if (!graded && carefulQs.every((q) => Boolean(q.selectedKey))) {
          e.preventDefault();
          e.stopPropagation();
          if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection('careful');
          else callbacks.onSubmitGrading?.();
        }
        return;
      }
      const keyMap: Record<string, string> = {
        a: 'A', b: 'B', c: 'C', d: 'D',
        '1': 'A', '2': 'B', '3': 'C', '4': 'D',
      };
      const picked = keyMap[e.key.toLowerCase()];
      if (picked) {
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          carefulQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (curIdx + 1 < carefulQs.length ? carefulQs[curIdx + 1] : null);
        if (nextEmpty) focusedCarefulNo = nextEmpty.number;
        callbacks.onAnswerObjective?.(curNo, picked);
        window.requestAnimationFrame(() => {
          bodyHost
            .querySelector<HTMLElement>(`[data-q-no="${focusedCarefulNo}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return;
    }
    const bankedQs = paper.bankedCloze.questions;
    if (!bankedQs.length) return;
    const curNo =
      props.activeBankedNo && bankedQs.some((q) => q.number === props.activeBankedNo)
        ? props.activeBankedNo
        : bankedQs.find((q) => !q.selectedKey)?.number ?? bankedQs[0].number;
    const curIdx = bankedQs.findIndex((q) => q.number === curNo);

    if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      if (curIdx > 0) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSelectBankedBlank?.(bankedQs[curIdx - 1].number);
      }
      return;
    }
    if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      if (curIdx >= 0 && curIdx < bankedQs.length - 1) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSelectBankedBlank?.(bankedQs[curIdx + 1].number);
      }
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      const curQ = bankedQs[curIdx];
      if (curQ?.selectedKey) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onAnswerObjective?.(curQ.number, '');
      }
      return;
    }
    if (e.code === 'Space' || e.key === ' ') {
      const curQ = bankedQs[curIdx];
      const wb = curQ?.selectedKey
        ? paper.bankedCloze.wordBank.find((w) => w.key === curQ.selectedKey)
        : undefined;
      if (wb && callbacks.onSpeakWord) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSpeakWord(wb.word);
      }
      return;
    }
    if (e.key === 'Enter') {
      const bankedGraded = props.graded || (props.checkedSections?.includes('banked') ?? false);
      const allFilled = bankedQs.every((q) => Boolean(q.selectedKey));
      if (!bankedGraded && allFilled) {
        e.preventDefault();
        e.stopPropagation();
        if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection('banked');
        else callbacks.onSubmitGrading?.();
      }
      return;
    }
    if (/^[a-oA-O]$/u.test(e.key)) {
      const letter = e.key.toUpperCase();
      const exists = paper.bankedCloze.wordBank.some((w) => w.key === letter);
      if (!exists) return;
      e.preventDefault();
      e.stopPropagation();
      const nextEmpty =
        bankedQs.find((q) => q.number > curNo && !q.selectedKey) ??
        bankedQs.find((q) => q.number !== curNo && !q.selectedKey);
      if (nextEmpty) {
        bankedPosFilter = 'all';
        callbacks.onSelectBankedBlank?.(nextEmpty.number);
      }
      callbacks.onAnswerObjective?.(curNo, letter);
    }
  };
  const compKeyDoc = root.ownerDocument;
  compKeyDoc?.addEventListener('keydown', onCompanionKeydown, true);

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
      window.requestAnimationFrame(() => {
        const targetGrp = bodyHost.querySelector<HTMLElement>(
          `[data-pc-careful-passage="${detail.carefulPassageIdx}"]`
        );
        targetGrp?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('ciyu:paper-focus-sync', onLeftFocusSync);
  }

  render();

  return {
    element: root,
    update(nextProps) {
      const nextPaperId = nextProps.activePaper?.paperId ?? null;
      if (nextPaperId !== lastPaperId) {
        lastPaperId = nextPaperId;
        bankedPosFilter = 'all';
        peekedBankWordKey = null;
        bankedCollectOpen = false;
        bankedCollectSelected.clear();
        bankedRowsExpanded = null;
        writingRefExpanded = false;
        translationRefExpanded = false;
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
      render();
    },
    destroy() {
      clearArmedReset();
      compKeyDoc?.removeEventListener('keydown', onCompanionKeydown, true);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('ciyu:paper-focus-sync', onLeftFocusSync);
      }
      modeLensHandle?.destroy?.();
      modeLensHandle = null;
      root.remove();
    },
  };
}
