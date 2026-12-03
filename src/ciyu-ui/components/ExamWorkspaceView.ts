import { el, applyCssProps } from '../dom';
import { createIcon } from '../icons';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { attachLiquidLens } from './LiquidSegmented';
import { openListeningRingsModal } from './ListeningRingsModal';
import type {
  Cet6AudioAvailability,
  Cet6PaperStatus,
  ExamChoiceQuestion,
  ExamIndexFilter,
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  MistakeQuestionType,
  UIComponentHandle,
} from '../types';

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function statusTag(status: Cet6PaperStatus): { label: string; cls: string } {
  switch (status) {
    case 'downloaded':
      return { label: '已导入', cls: 'ciyu-badge ciyu-badge--ok' };
    case 'downloading':
      return { label: '导入中…', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'error':
      return { label: '下载失败', cls: 'ciyu-badge ciyu-badge--error' };
    case 'not_downloaded':
    default:
      return { label: '未导入', cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

function audioTag(audio: Cet6AudioAvailability): { label: string; cls: string } {
  switch (audio) {
    case 'local_ready':
      return { label: '听力就绪', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'link_only':
      return { label: '在线音频', cls: 'ciyu-badge ciyu-badge--neutral' };
    case 'unverified_transcript':
      return { label: '原文待核对', cls: 'ciyu-badge ciyu-badge--warn' };
    case 'audio_error':
      return { label: '音频异常', cls: 'ciyu-badge ciyu-badge--error' };
    case 'no_audio':
    default:
      return { label: '无听力音频', cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

const TOC_ITEMS: ReadonlyArray<{ id: ExamPaperSectionId; label: string }> = [
  { id: 'writing', label: '写作' },
  { id: 'listening', label: '听力' },
  { id: 'banked', label: '选词填空' },
  { id: 'matching', label: '段落匹配' },
  { id: 'careful', label: '仔细阅读' },
  { id: 'translation', label: '翻译' },
  { id: 'answers', label: '参考答案' },
];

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
  let closeRingsModal: (() => void) | null = null;

  const root = el('section', 'ciyu-exam-workspace');

  const searchCapsule = el('div', 'ciyu-glass ciyu-search-capsule');
  applyCssProps(searchCapsule, { 'min-height': '36px' });
  const sIcon = createIcon('search', 'sm');
  sIcon.classList.add('ciyu-search-icon');
  const searchInput = el('input', 'ciyu-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = '按年份、月份或套卷筛选…';
  searchInput.addEventListener('input', () => callbacks.onSearchChange?.(searchInput.value));
  searchCapsule.append(sIcon, searchInput);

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
  function createMistakeActionControl(params: {
    paperId: string;
    questionNumber: number;
    blockId: string;
    questionType: MistakeQuestionType;
    stemPreview: string;
    myAnswer: string;
    correctAnswer: string;
    options?: Array<{ key: string; text: string }>;
    confidenceMismatch?: 'high_conf_wrong' | 'low_conf_lucky' | 'low_conf_wrong';
  }): HTMLElement {
    const existing = props.mistakeByQuestion[params.questionNumber];
    if (existing) {
      const linkBtn = el('button', 'ciyu-mistake-chip ciyu-mistake-chip--saved');
      linkBtn.type = 'button';
      linkBtn.title = `Obsidian 双向块链接：${existing.mistakeWikiLink}`;
      linkBtn.append(
        createIcon('flag', 'sm'),
        el('span', undefined, '查看错题记录'),
        createIcon('arrow-up-right', 'sm')
      );
      linkBtn.addEventListener('click', () => callbacks.onViewMistakeRecord?.(existing));
      return linkBtn;
    }

    const addBtn = el('button', 'ciyu-mistake-chip');
    addBtn.type = 'button';
    addBtn.title = `加入错题本（绑定块 #^${params.blockId}）`;
    addBtn.append(createIcon('plus', 'sm'), el('span', undefined, '加入错题'));
    addBtn.addEventListener('click', () => callbacks.onAddQuestionToMistakes?.(params));
    return addBtn;
  }

  function createUncertainToggle(questionNumber: number): HTMLButtonElement {
    const isUncertain = (props.uncertainQuestions ?? []).includes(questionNumber);
    const btn = el(
      'button',
      isUncertain ? 'ciyu-uncertain-chip ciyu-uncertain-chip--active' : 'ciyu-uncertain-chip'
    );
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isUncertain));
    btn.title = isUncertain
      ? '已标记为「拿不准」（交卷后若蒙对将自动触发预警）'
      : '做题拿不准或靠猜时点一下，交卷后自动揪出「蒙对假会题」';
    btn.append(createIcon('flag', 'sm'), el('span', undefined, isUncertain ? '拿不准' : '拿不准'));
    btn.addEventListener('click', () => callbacks.onToggleUncertainQuestion?.(questionNumber));
    return btn;
  }

  function renderChoiceQuestion(
    paperId: string,
    q: ExamChoiceQuestion,
    qType: MistakeQuestionType,
    twoColOptions = false
  ): HTMLLIElement {
    const isTarget = props.highlightedQuestionBlockId === q.blockId;
    const isUncertain = (props.uncertainQuestions ?? []).includes(q.number);
    const isHighConfWrong = Boolean(props.graded && q.selectedKey && q.selectedKey !== q.answerKey && !isUncertain);
    const isLuckyGuess = Boolean(props.graded && q.selectedKey && q.selectedKey === q.answerKey && isUncertain);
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
      rightMeta.appendChild(createUncertainToggle(q.number));
    }
    rightMeta.appendChild(el('code', 'ciyu-block-id-tag', `#^${q.blockId}`));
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
      createMistakeActionControl({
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
      let cls = 'ciyu-option-btn ciyu-selectable-prose';
      if (props.graded && chosen && opt.key !== q.answerKey) {
        cls += ' ciyu-option-btn--wrong';
      } else if (props.graded && opt.key === q.answerKey) {
        cls += ' ciyu-option-btn--correct';
      }
      const optBtn = el('div', cls);
      optBtn.setAttribute('role', 'button');
      optBtn.tabIndex = 0;
      optBtn.setAttribute('aria-pressed', String(chosen));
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
        callbacks.onAnswerObjective?.(q.number, opt.key);
      });
      optBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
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

  function renderIndex(): void {
    const allPapers = props.sessions.flatMap((s) => s.papers);
    const importedCount = allPapers.filter((p) => p.status === 'downloaded').length;

    // 苹果无框副顶栏：已导入进度 + 右侧「•••」UIMenu
    const topBar = el('div', 'ciyu-apple-subbar');
    const leftMeta = el('div', 'ciyu-apple-subbar-left');
    leftMeta.appendChild(
      el('span', 'ciyu-apple-subbar-meta', `已导入 ${importedCount} / ${allPapers.length} 套真题`)
    );

    const rightMeta = el('div', 'ciyu-apple-subbar-right');
    const idxMoreBtn = el('button', 'ciyu-apple-circle-btn');
    idxMoreBtn.type = 'button';
    idxMoreBtn.title = '索引笔记 · 错题本';
    idxMoreBtn.setAttribute('aria-haspopup', 'menu');
    idxMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
    idxMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menuItems: AppleMenuItem[] = [];
      if (props.indexNotePath) {
        menuItems.push({
          label: '打开真题索引笔记',
          subtitle: props.indexNotePath,
          icon: 'file-text',
          onSelect: () => callbacks.onOpenIndexNote?.(props.indexNotePath!),
        });
      }
      if (callbacks.onOpenMistakeBook) {
        menuItems.push({
          label: '打开错题本',
          subtitle: '查看与复盘全部已收集错题',
          icon: 'flag',
          onSelect: () => callbacks.onOpenMistakeBook?.(),
        });
      }
      if (callbacks.onBackToBank) {
        menuItems.push({
          label: '返回题库选卷',
          subtitle: '下载或管理更多历年真题',
          icon: 'arrow-left',
          onSelect: () => callbacks.onBackToBank?.(),
        });
      }
      if (menuItems.length > 0) {
        toggleAppleMenu(idxMoreBtn, menuItems, { align: 'right', minWidth: 244 });
      }
    });
    rightMeta.appendChild(idxMoreBtn);
    topBar.append(leftMeta, rightMeta);
    host.appendChild(topBar);

    const filterBar = el('div', 'ciyu-index-filter-bar');
    const filterNav = el('div', 'ciyu-apple-segmented');
    filterNav.setAttribute('role', 'tablist');
    const filters: Array<{ id: ExamIndexFilter; label: string }> = [
      { id: 'all', label: '全部' },
      { id: 'downloaded', label: '已导入' },
      { id: 'with_audio', label: '含听力' },
      { id: 'pending', label: '未导入' },
    ];
    const filterBtns: HTMLButtonElement[] = [];
    let activeFilterIdx = 0;
    filters.forEach((f, idx) => {
      const active = props.filter === f.id;
      if (active) activeFilterIdx = idx;
      const btn = el(
        'button',
        active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
        f.label
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(active));
      filterBtns.push(btn);
      filterNav.appendChild(btn);
    });
    attachLiquidLens({
      container: filterNav,
      buttons: filterBtns,
      activeIndex: activeFilterIdx,
      cacheKey: 'cet6-index-filter',
      onSelect: (idx) => {
        const next = filters[idx]?.id;
        if (next && next !== props.filter) callbacks.onFilterChange?.(next);
      },
    });

    if (root.ownerDocument.activeElement !== searchInput && searchInput.value !== props.searchQuery) {
      searchInput.value = props.searchQuery;
    }
    filterBar.append(filterNav, searchCapsule);
    host.appendChild(filterBar);

    const table = el('ul', 'ciyu-surface ciyu-apple-inset-list');
    table.setAttribute('role', 'list');

    const q = props.searchQuery.trim().toLowerCase();
    const filtered = allPapers.filter((p) => {
      if (props.filter === 'downloaded' && p.status !== 'downloaded') return false;
      if (
        props.filter === 'with_audio' &&
        p.audioStatus !== 'local_ready' &&
        p.audioStatus !== 'link_only'
      ) {
        return false;
      }
      if (props.filter === 'pending' && p.status === 'downloaded') return false;
      if (q && !`${p.session} 第 ${p.setNumber} 套 ${p.title}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    for (const paper of filtered) {
      const row = el('li', 'ciyu-apple-paper-row');
      row.setAttribute('role', 'listitem');

      const main = el('div', 'ciyu-apple-paper-row-text');
      main.appendChild(
        el('span', 'ciyu-apple-paper-row-title', `${paper.session} · 第 ${paper.setNumber} 套`)
      );
      const st = statusTag(paper.status);
      const au = audioTag(paper.audioStatus);
      main.appendChild(
        el('span', 'ciyu-apple-paper-row-sub', `${st.label} · ${au.label}`)
      );

      const actions = el('div', 'ciyu-apple-paper-row-actions');
      if (paper.status === 'downloaded') {
        const readBtn = el('button', 'ciyu-apple-row-pill', '原卷');
        readBtn.type = 'button';
        readBtn.addEventListener('click', () => callbacks.onSelectPaper?.(paper.id));

        const listenBtn = el('button', 'ciyu-apple-row-icon-btn');
        listenBtn.type = 'button';
        listenBtn.title = '逐段精听与原文对照';
        listenBtn.appendChild(createIcon('headphones', 'sm'));
        listenBtn.addEventListener('click', () => callbacks.onOpenPaperListening?.(paper.id));

        actions.append(readBtn, listenBtn);

        if (paper.notePath) {
          const noteBtn = el('button', 'ciyu-apple-row-icon-btn ciyu-apple-row-icon-btn--ghost');
          noteBtn.type = 'button';
          noteBtn.title = '打开 Markdown 笔记';
          noteBtn.appendChild(createIcon('file-text', 'sm'));
          noteBtn.addEventListener('click', () => callbacks.onOpenLocalNote?.(paper.notePath!));
          actions.appendChild(noteBtn);
        }
      } else {
        const dlBtn = el('button', 'ciyu-apple-row-pill', '去导入');
        dlBtn.type = 'button';
        dlBtn.addEventListener('click', () =>
          callbacks.onBackToBank ? callbacks.onBackToBank() : callbacks.onOpenBatchDownloadModal?.()
        );
        actions.appendChild(dlBtn);
      }

      row.append(main, actions);
      table.appendChild(row);
    }

    host.appendChild(table);
  }

  function renderPaper(): void {
    const paper = props.activePaper;
    if (!paper) {
      renderIndex();
      return;
    }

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
    const luckyGuesses = answered.filter((q) => q.selectedKey === q.answerKey && uncertainSet.has(q.number));

    // 1. 苹果原生无框原卷单行顶栏（左返回+标题，右进度+判分+「•••」UIMenu）
    const header = el('header', 'ciyu-apple-paper-head');
    const left = el('div', 'ciyu-apple-subbar-left');
    const backIdx = el('button', 'ciyu-nav-back-btn');
    backIdx.type = 'button';
    backIdx.append(createIcon('arrow-left', 'sm'), el('span', undefined, '索引'));
    backIdx.addEventListener('click', () => callbacks.onChangeMode?.('index'));
    left.append(backIdx, el('strong', 'ciyu-apple-paper-head-title', paper.title));

    const right = el('div', 'ciyu-apple-subbar-right');
    right.appendChild(
      el('span', 'ciyu-apple-subbar-meta', `${answered.length}/${allObjQuestions.length}`)
    );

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

    const ringsPaperBtn = el('button', 'ciyu-apple-circle-btn');
    ringsPaperBtn.type = 'button';
    ringsPaperBtn.title = '调出 Apple 三环精密听力算分仪';
    ringsPaperBtn.appendChild(createIcon('activity-rings', 'sm'));
    ringsPaperBtn.addEventListener('click', () => openPaperRings());
    right.appendChild(ringsPaperBtn);

    const submitBtn = el(
      'button',
      props.graded ? 'ciyu-apple-wide-pill' : 'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
      props.graded ? '重判' : '交卷判分'
    );
    submitBtn.type = 'button';
    submitBtn.addEventListener('click', () => callbacks.onSubmitGrading?.());
    right.appendChild(submitBtn);

    const paperMoreBtn = el('button', 'ciyu-apple-circle-btn');
    paperMoreBtn.type = 'button';
    paperMoreBtn.title = '精听 · 错题本 · Markdown 笔记';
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

    // 2. 卷首可跳转目录（Sticky TOC · 真光学液态玻璃水滴）
    const toc = el('nav', 'ciyu-glass ciyu-glass-refract ciyu-paper-jumper');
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
    attachLiquidLens({
      container: toc,
      buttons: tocBtns,
      activeIndex: activeTocIdx,
      cacheKey: 'cet6-paper-jumper',
      onSelect: (idx) => {
        const picked = TOC_ITEMS[idx];
        if (!picked) return;
        callbacks.onJumpSection?.(picked.id);
        const target = host.querySelector<HTMLElement>(`[data-paper-section="${picked.id}"]`);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    });
    host.appendChild(toc);

    // 仅在交卷判分后呈现简洁成绩单与元认知校准（超矫正高信心误判 + 低信心蒙对预警）
    if (props.graded) {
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

    // 3. Part I · 写作
    const writingSec = el('section', 'ciyu-surface ciyu-paper-section');
    writingSec.dataset.paperSection = 'writing';
    writingSec.dataset.blockId = paper.writing.blockId;
    writingSec.append(
      el('h4', undefined, 'Part I · Writing'),
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.writing.directions),
      el('p', 'ciyu-paper-prose ciyu-selectable-prose', paper.writing.prompt)
    );

    // 4. Part II · 听力理解（内置在线播放器 + 下载全文 + 下载音频 + 逐段精听入口）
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

    // 内嵌苹果轻量化双排播放栏（严格自适应分屏窄宽，零文字遮挡、零卡片套娃）
    const embedPlayer = el('div', 'ciyu-paper-audio-bar');
    const pTop = el('div', 'ciyu-paper-audio-top');

    const transport = el('div', 'ciyu-paper-audio-controls');
    const backStepBtn = el('button', 'ciyu-paper-audio-step');
    backStepBtn.type = 'button';
    backStepBtn.title = '后退 5 秒';
    backStepBtn.appendChild(createIcon('rewind-solid', 'sm'));
    backStepBtn.addEventListener('click', () => callbacks.onStepEmbeddedAudio?.(-5));

    const playBtn = el('button', 'ciyu-paper-audio-play');
    playBtn.type = 'button';
    playBtn.title = paper.listening.playing ? '暂停听力' : '播放听力';
    playBtn.appendChild(createIcon(paper.listening.playing ? 'pause-solid' : 'play-solid', 'md'));
    playBtn.addEventListener('click', () => callbacks.onToggleEmbeddedPlay?.());

    const fwdStepBtn = el('button', 'ciyu-paper-audio-step');
    fwdStepBtn.type = 'button';
    fwdStepBtn.title = '前进 5 秒';
    fwdStepBtn.appendChild(createIcon('fast-forward-solid', 'sm'));
    fwdStepBtn.addEventListener('click', () => callbacks.onStepEmbeddedAudio?.(5));
    transport.append(backStepBtn, playBtn, fwdStepBtn);

    const curSec = paper.listening.currentTimeSec ?? 0;
    const totSec = paper.listening.durationSec ?? 0;
    const scrub = el('div', 'ciyu-paper-audio-scrub');
    const track = el('div', 'ciyu-progress-track');
    const fill = el('div', 'ciyu-progress-fill');
    fill.style.width = `${totSec > 0 ? Math.min(100, (curSec / totSec) * 100) : 0}%`;
    track.appendChild(fill);
    const timeRow = el('div', 'ciyu-paper-audio-times');
    timeRow.append(
      el('span', undefined, formatClock(curSec)),
      el('span', undefined, totSec > 0 ? formatClock(totSec) : '--:--')
    );
    scrub.append(track, timeRow);

    pTop.append(transport, scrub);

    const pFoot = el('div', 'ciyu-paper-audio-foot');
    const rateVal = paper.listening.playbackRate ?? 1;
    const sourceLabel = paper.listening.audioSaved ? '离线音频' : '在线播放';
    pFoot.appendChild(
      el('span', 'ciyu-paper-audio-meta', `${rateVal}× 倍速 · ${sourceLabel}`)
    );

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
    pFoot.appendChild(intensiveJumpBtn);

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

    // 5. Part III · Section A 选词填空（保留原空号与 A–O 词库）
    const bankedSec = el('section', 'ciyu-surface ciyu-paper-section');
    bankedSec.dataset.paperSection = 'banked';
    bankedSec.append(
      el('h4', undefined, 'Part III · Reading Comprehension · Section A（选词填空）'),
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.bankedCloze.directions)
    );
    for (const para of paper.bankedCloze.paragraphsWithBlanks) {
      bankedSec.appendChild(el('p', 'ciyu-paper-prose ciyu-selectable-prose', para));
    }

    const wbBox = el('div', 'ciyu-wordbank-grid ciyu-selectable-prose');
    for (const item of paper.bankedCloze.wordBank) {
      const cell = el('span', 'ciyu-wordbank-cell');
      cell.append(
        el('strong', 'ciyu-option-key', `${item.key})`),
        el('span', undefined, ` ${item.word}`)
      );
      wbBox.appendChild(cell);
    }
    bankedSec.appendChild(wbBox);

    const bankedList = el('div', 'ciyu-question-list');
    const wordByKey = new Map<string, string>(
      paper.bankedCloze.wordBank.map((wb) => [wb.key, wb.word])
    );
    const usedWordMap = new Map<string, number>();
    for (const qItem of paper.bankedCloze.questions) {
      if (qItem.selectedKey && !usedWordMap.has(qItem.selectedKey)) {
        usedWordMap.set(qItem.selectedKey, qItem.number);
      }
    }
    for (const bq of paper.bankedCloze.questions) {
      const isTarget = props.highlightedQuestionBlockId === bq.blockId;
      const row = el(
        'div',
        isTarget ? 'ciyu-question-item ciyu-block-highlight' : 'ciyu-question-item'
      );
      row.dataset.blockId = bq.blockId;
      row.id = bq.blockId;
      const head = el('div', 'ciyu-question-head-row');
      const leftWrap = el('div', 'ciyu-paper-info');
      leftWrap.appendChild(el('strong', undefined, `空 〔${bq.number}〕 选择词库字母：`));

      let pickerCls = 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm ciyu-exam-picker';
      if (props.graded && bq.selectedKey && bq.selectedKey === bq.answerKey) {
        pickerCls += ' ciyu-exam-picker--correct';
      } else if (props.graded && bq.selectedKey && bq.selectedKey !== bq.answerKey) {
        pickerCls += ' ciyu-exam-picker--wrong';
      } else if (bq.selectedKey) {
        pickerCls += ' ciyu-exam-picker--filled';
      }
      const pickerBtn = el('button', pickerCls);
      pickerBtn.type = 'button';
      pickerBtn.setAttribute('aria-haspopup', 'menu');
      pickerBtn.setAttribute('aria-expanded', 'false');
      const selectedWord = bq.selectedKey ? wordByKey.get(bq.selectedKey) : '';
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
                : undefined,
            checked: bq.selectedKey === wb.key,
            onSelect: () => callbacks.onAnswerObjective?.(bq.number, wb.key),
          });
        }
        toggleAppleMenu(pickerBtn, menuItems, { align: 'left', minWidth: 212 });
      });
      leftWrap.appendChild(pickerBtn);

      const rightWrap = el('div', 'ciyu-paper-actions');
      rightWrap.appendChild(el('code', 'ciyu-block-id-tag', `#^${bq.blockId}`));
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

    // 6. Part III · Section B 段落匹配（保留段落字母 A–I）
    const matchingSec = el('section', 'ciyu-surface ciyu-paper-section');
    matchingSec.dataset.paperSection = 'matching';
    matchingSec.append(
      el('h4', undefined, 'Part III · Section B（长篇阅读段落匹配）'),
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.matching.directions)
    );
    for (const p of paper.matching.paragraphs) {
      const pEl = el('p', 'ciyu-paper-prose ciyu-selectable-prose');
      pEl.append(
        el('strong', 'ciyu-option-key', `${p.letter}) `),
        document.createTextNode(p.text)
      );
      matchingSec.appendChild(pEl);
    }
    const matchList = el('div', 'ciyu-question-list');
    for (const mq of paper.matching.questions) {
      const isTarget = props.highlightedQuestionBlockId === mq.blockId;
      const row = el(
        'div',
        isTarget ? 'ciyu-question-item ciyu-block-highlight' : 'ciyu-question-item'
      );
      row.dataset.blockId = mq.blockId;
      row.id = mq.blockId;
      const head = el('div', 'ciyu-question-head-row');
      head.appendChild(
        el('p', 'ciyu-question-stem ciyu-selectable-prose', `${mq.number}. ${mq.statement}`)
      );

      const rightWrap = el('div', 'ciyu-paper-actions');
      let matchPickerCls = 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm ciyu-exam-picker';
      if (props.graded && mq.selectedKey && mq.selectedKey === mq.answerKey) {
        matchPickerCls += ' ciyu-exam-picker--correct';
      } else if (props.graded && mq.selectedKey && mq.selectedKey !== mq.answerKey) {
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
        el('code', 'ciyu-block-id-tag', `#^${mq.blockId}`),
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

    // 7. Part III · Section C 仔细阅读（阅读题严格跟在对应文章后）
    const carefulSec = el('section', 'ciyu-surface ciyu-paper-section');
    carefulSec.dataset.paperSection = 'careful';
    carefulSec.append(
      el('h4', undefined, 'Part III · Section C（仔细阅读 · 题随文后）'),
      el(
        'blockquote',
        'ciyu-directions-box ciyu-selectable-prose',
        paper.carefulReading.directions
      )
    );

    for (const passage of paper.carefulReading.passages) {
      const pWrap = el('div', 'ciyu-detail-block');
      pWrap.appendChild(el('strong', 'ciyu-settings-title', passage.title));
      for (const para of passage.paragraphs) {
        pWrap.appendChild(el('p', 'ciyu-paper-prose ciyu-selectable-prose', para));
      }
      const qList = el('ol', 'ciyu-question-list');
      for (const q of passage.questions) {
        qList.appendChild(
          renderChoiceQuestion(paper.paperId, q, 'careful_reading', true)
        );
      }
      pWrap.appendChild(qList);
      carefulSec.appendChild(pWrap);
    }

    // 8. Part IV · 汉译英
    const transSec = el('section', 'ciyu-surface ciyu-paper-section');
    transSec.dataset.paperSection = 'translation';
    transSec.dataset.blockId = paper.translation.blockId;
    transSec.append(
      el('h4', undefined, 'Part IV · Translation（汉译英）'),
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.translation.directions),
      el('p', 'ciyu-paper-prose', paper.translation.sourceZh)
    );

    // 9. 参考答案、解析与参考译文（默认折叠）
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
      window.requestAnimationFrame(() => {
        const target = host.querySelector<HTMLElement>(
          `[data-block-id="${props.highlightedQuestionBlockId}"]`
        );
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    } else if (!props.highlightedQuestionBlockId) {
      lastScrolledBlockId = null;
    }
  }

  function render(): void {
    host.replaceChildren();
    if (props.mode === 'paper' && props.activePaper) {
      renderPaper();
    } else {
      renderIndex();
    }
  }

  render();

  return {
    element: root,
    update(nextProps) {
      props = nextProps;
      render();
    },
    destroy() {
      closeRingsModal?.();
      closeRingsModal = null;
      root.remove();
    },
  };
}
