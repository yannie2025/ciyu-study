import { bindDocumentKeydown, el, formatPhonetic, svgEl } from '../dom';
import { createIcon } from '../icons';
import { playTactileTick } from '../tactile';
import {
  hasBlockingOverlay,
  isEditableTarget,
  isImeComposing as isKeyboardImeComposing,
  isVisiblePeerPresent,
} from '../keyboard';
import { showCiyuToast } from '../toast';
import type {
  LookupSuggestion,
  LookupViewCallbacks,
  LookupViewProps,
  PinyinCandidate,
  ReverseLookupItem,
  ReverseLookupResult,
  ReversePosBucket,
  UIComponentHandle,
} from '../types';
import { nativeLookupButtons, speechButton, updateSpeechButton } from './LookupTools';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import { createResultCard } from './ResultCard';
import {
  createWordMindMapFullscreenOverlay,
  type FullscreenStarfieldHandle,
} from './WordMindMap';

type ReverseFilterKey = 'all' | 'exact' | ReversePosBucket;

const REVERSE_PAGE_SIZE = 80;

function appendHighlightedChinese(parent: HTMLElement, text: string, tokens: string[]): void {
  const expanded: string[] = [];
  for (const raw of tokens) {
    const t = raw.trim();
    if (!t) continue;
    expanded.push(t);
    if (t.length >= 2 && /[的地]$/u.test(t)) {
      const stem = t.replace(/[的地]$/u, '');
      if (stem) expanded.push(stem);
    }
  }
  const uniq = Array.from(new Set(expanded)).sort((a, b) => b.length - a.length);
  if (!uniq.length || !text) {
    parent.textContent = text;
    return;
  }
  const escaped = uniq.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(escaped.join('|'), 'gu');
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > cursor) {
      parent.appendChild(document.createTextNode(text.slice(cursor, m.index)));
    }
    parent.appendChild(el('mark', 'ciyu-zh-hl', m[0]));
    cursor = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (cursor < text.length) {
    parent.appendChild(document.createTextNode(text.slice(cursor)));
  }
}

/**
 * 视图 1：「查词」侧栏
 * 支持英译汉、汉译英全量反查、短语或句子主动输入，Enter 查询；完整覆盖空白、加载中、错误重试、反查列表与成功态。
 */
export function createLookupView(
  initialProps: LookupViewProps,
  callbacks: LookupViewCallbacks = {}
): UIComponentHandle<LookupViewProps> {
  let props = initialProps;
  let resultCardHandle: ReturnType<typeof createResultCard> | null = null;
  let reverseFilterLens: LiquidLensHandle | null = null;
  let mindMapFsOpen = false;
  let mindMapFsHandle: FullscreenStarfieldHandle | null = null;
  let activeSuggestionIndex = -1;
  let lastSuggestionsSig = '';
  let lastReverseQuery = '';
  let lastRenderedReverseSig = '';
  let reverseFilter: ReverseFilterKey = 'all';
  let reverseVisibleLimit = REVERSE_PAGE_SIZE;
  let reverseBatchMode = false;
  const reverseSelectedWords = new Set<string>();
  const optimisticSavedReverse = new Set<string>();

  const root = el('section', 'ciyu-lookup-view');

  // 胶囊搜索框（保持持久 DOM 避免输入失焦）
  const form = el('form', 'ciyu-search-form');
  form.setAttribute('role', 'search');

  const capsule = el('div', 'ciyu-glass ciyu-glass-refract ciyu-search-capsule');

  const searchIcon = createIcon('search', 'md');
  searchIcon.classList.add('ciyu-search-icon');

  const input = el('input', 'ciyu-search-input');
  input.type = 'text';
  input.placeholder = '输入中英文词句或划选查询…';
  input.maxLength = 1000;
  input.autocomplete = 'off';
  input.spellcheck = false;

  // Safari / Spotlight 地址栏手感：点入已有旧词的搜索框时首击自动全选，直接打字即覆盖，再点一次恢复光标定位
  let autoSelectOnMouseUp = false;
  input.addEventListener('focus', () => {
    if (input.value.trim().length > 0) {
      autoSelectOnMouseUp = true;
      try {
        input.select();
      } catch {
        // 忽略个别环境不允许立即 select 的情况
      }
    }
  });
  input.addEventListener('mouseup', (e: MouseEvent) => {
    if (!autoSelectOnMouseUp) return;
    autoSelectOnMouseUp = false;
    if (input.selectionStart === 0 && input.selectionEnd === input.value.length && input.value.length > 0) {
      e.preventDefault();
    }
  });
  input.addEventListener('blur', () => {
    autoSelectOnMouseUp = false;
  });

  const clearBtn = el('button', 'ciyu-icon-btn');
  clearBtn.type = 'button';
  clearBtn.title = '清空输入';
  clearBtn.setAttribute('aria-label', '清空输入');
  clearBtn.appendChild(createIcon('x', 'sm'));
  clearBtn.addEventListener('click', () => {
    input.value = '';
    callbacks.onClearQuery?.();
    input.focus();
  });

  const ocrBtn = el('button', 'ciyu-icon-btn ciyu-ocr-trigger-btn');
  ocrBtn.type = 'button';
  ocrBtn.title = '截图识词（也支持 ⌘V 粘贴图片）';
  ocrBtn.setAttribute('aria-label', '截图识词');
  ocrBtn.appendChild(createIcon('scan-text', 'sm'));
  ocrBtn.addEventListener('click', () => callbacks.onCaptureImageOcr?.());

  const submitBtn = el('button', 'ciyu-search-submit');
  submitBtn.type = 'submit';
  submitBtn.title = '查词（Enter）';
  submitBtn.setAttribute('aria-label', '查词');
  submitBtn.appendChild(createIcon('corner-down-left', 'sm'));

  capsule.append(searchIcon, input, clearBtn, ocrBtn, submitBtn);
  form.appendChild(capsule);

  input.addEventListener('paste', (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items || !callbacks.onPasteImageOcr) return;
    for (const item of Array.from(items)) {
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void file.arrayBuffer().then((buf) => {
            callbacks.onPasteImageOcr?.(new Uint8Array(buf));
          });
          return;
        }
      }
    }
  });

  function pickSuggestion(word: string): void {
    activeSuggestionIndex = -1;
    input.value = word;
    clearBtn.hidden = false;
    callbacks.onSearch?.(word);
  }

  function syncActiveSuggestionDom(): void {
    const heroBtn = stage.querySelector<HTMLButtonElement>('.ciyu-dym-hero-btn[data-suggest-idx]');
    if (heroBtn) {
      const isAct = Number(heroBtn.dataset.suggestIdx) === activeSuggestionIndex;
      heroBtn.classList.toggle('ciyu-dym-hero-btn--active', isAct);
      heroBtn.setAttribute('aria-selected', String(isAct));
      if (isAct) heroBtn.scrollIntoView({ block: 'nearest' });
    }
    const buttons = stage.querySelectorAll<HTMLButtonElement>('.ciyu-suggest-item[data-suggest-idx]');
    buttons.forEach((btn) => {
      const idx = Number(btn.dataset.suggestIdx);
      const isAct = idx === activeSuggestionIndex;
      btn.classList.toggle('ciyu-suggest-item--active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
      if (isAct) btn.scrollIntoView({ block: 'nearest' });
    });
  }

  function buildSuggestionRow(item: LookupSuggestion, idx?: number, highlightTokens?: string[]): HTMLLIElement {
    const li = el('li', 'ciyu-suggest-row');
    const btn = el(
      'button',
      typeof idx === 'number' && idx === activeSuggestionIndex
        ? 'ciyu-suggest-item ciyu-suggest-item--active'
        : 'ciyu-suggest-item'
    );
    btn.type = 'button';
    btn.setAttribute('role', 'option');
    if (typeof idx === 'number') {
      btn.dataset.suggestIdx = String(idx);
      btn.setAttribute('aria-selected', String(idx === activeSuggestionIndex));
    }
    const main = el('div', 'ciyu-suggest-main');
    const topLine = el('div', 'ciyu-suggest-top');
    topLine.appendChild(el('span', 'ciyu-suggest-word', item.word));
    if (item.phonetic) {
      const formattedPh = formatPhonetic(item.phonetic);
      if (formattedPh) topLine.appendChild(el('span', 'ciyu-suggest-phonetic', formattedPh));
    }
    main.appendChild(topLine);
    if (item.meaningZh) {
      const glossEl = el('span', 'ciyu-suggest-gloss');
      if (highlightTokens && highlightTokens.length > 0) {
        appendHighlightedChinese(glossEl, item.meaningZh, highlightTokens);
      } else {
        glossEl.textContent = item.meaningZh;
      }
      main.appendChild(glossEl);
    }
    const arrow = createIcon('arrow-up-right', 'sm');
    arrow.classList.add('ciyu-suggest-arrow');
    btn.append(main, arrow);
    btn.addEventListener('click', () => pickSuggestion(item.word));
    li.appendChild(btn);
    return li;
  }

  let isImeComposing = false;

  input.addEventListener('compositionstart', () => {
    isImeComposing = true;
  });

  input.addEventListener('compositionend', () => {
    isImeComposing = false;
    clearBtn.hidden = input.value.length === 0;
    activeSuggestionIndex = -1;
    callbacks.onQueryChange?.(input.value);
  });

  input.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.isComposing || isImeComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      if (activeSuggestionIndex >= 0) {
        e.preventDefault();
        activeSuggestionIndex = -1;
        syncActiveSuggestionDom();
        return;
      }
      if (input.value.length > 0) {
        e.preventDefault();
        input.value = '';
        clearBtn.hidden = true;
        callbacks.onClearQuery?.();
        return;
      }
      input.blur();
      return;
    }
    const sugs =
      props.status === 'empty' || props.status === 'miss'
        ? (props.suggestions ?? [])
        : [];
    if (!sugs.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeSuggestionIndex = (activeSuggestionIndex + 1) % sugs.length;
      syncActiveSuggestionDom();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeSuggestionIndex = activeSuggestionIndex <= 0 ? sugs.length - 1 : activeSuggestionIndex - 1;
      syncActiveSuggestionDom();
    } else if (e.key === 'Enter' && e.shiftKey && props.status === 'miss' && callbacks.onQuickTranslate) {
      e.preventDefault();
      callbacks.onQuickTranslate(props.query || input.value.trim());
    } else if (e.key === 'Enter' && activeSuggestionIndex >= 0 && sugs[activeSuggestionIndex]) {
      e.preventDefault();
      pickSuggestion(sugs[activeSuggestionIndex].word);
    }
  });

  const UPPER_ACRONYM_WHITELIST = new Set([
    'AI', 'API', 'CEO', 'CFO', 'CTO', 'CET', 'CPU', 'DNA', 'GDP', 'GPA', 'GPS',
    'GRE', 'IELTS', 'MBA', 'NGO', 'PDF', 'PHD', 'SAT', 'TOEFL', 'UI', 'UK', 'UN', 'US', 'USA', 'VIP',
  ]);
  const normalizeCapsInput = (raw: string, forceCapsLock: boolean): string => {
    if (!/[A-Z]/u.test(raw)) return raw;
    const trimmed = raw.trim();
    if (UPPER_ACRONYM_WHITELIST.has(trimmed)) return raw;
    if (forceCapsLock && /^[A-Za-z0-9\s'’.,?!:;/-]+$/u.test(raw)) {
      return raw.toLowerCase();
    }
    const upperCount = (trimmed.match(/[A-Z]/gu) || []).length;
    if (upperCount >= 2 && !/[a-z]/u.test(trimmed) && !/\p{Script=Han}/u.test(trimmed)) {
      return raw.toLowerCase();
    }
    return raw;
  };
  let capsLockOn = false;
  input.addEventListener('keydown', (e: KeyboardEvent) => {
    if (typeof e.getModifierState === 'function') {
      capsLockOn = e.getModifierState('CapsLock');
    }
  });

  input.addEventListener('input', (e) => {
    const empty = input.value.length === 0;
    clearBtn.hidden = empty;
    if ((e as InputEvent).isComposing || isImeComposing) return;
    const lowered = normalizeCapsInput(input.value, capsLockOn);
    if (lowered !== input.value) {
      const s = input.selectionStart;
      const en = input.selectionEnd;
      input.value = lowered;
      if (typeof s === 'number' && typeof en === 'number') {
        try { input.setSelectionRange(s, en); } catch { /* ignore */ }
      }
    }
    activeSuggestionIndex = -1;
    callbacks.onQueryChange?.(input.value);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const rawTrimmed = input.value.trim();
    if (rawTrimmed) {
      const normalized = normalizeCapsInput(rawTrimmed, capsLockOn);
      if (normalized !== rawTrimmed) {
        input.value = normalized;
      }
      callbacks.onSearch?.(normalized);
    }
  });

  const stage = el('div', 'ciyu-lookup-stage');
  stage.setAttribute('aria-live', 'polite');

  const shortcuts = el('div', 'ciyu-quick-picks');
  const readInput = speechButton('', false, () => callbacks.onSpeakQuery?.(input.value.trim()));
  if (callbacks.onSpeakQuery) shortcuts.appendChild(readInput);
  if (callbacks.onTranslateSentence) {
    const sentence = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '翻译句子');
    sentence.type = 'button';
    sentence.addEventListener('click', () => callbacks.onTranslateSentence?.(input.value.trim()));
    shortcuts.appendChild(sentence);
  }
  nativeLookupButtons(shortcuts, () => input.value.trim(), callbacks.onNativeLookup);
  const ocrPanel = el('div', 'ciyu-ocr-host');
  ocrPanel.hidden = true;

  const nativeStatus = el('p', 'ciyu-toggle-desc');
  nativeStatus.setAttribute('role', 'status');

  const reverseBackBar = el('div', 'ciyu-reverse-back-bar');
  reverseBackBar.hidden = true;

  root.append(form, shortcuts, ocrPanel, nativeStatus, reverseBackBar, stage);

  function renderOcrPanel(): void {
    ocrBtn.hidden = !callbacks.onCaptureImageOcr;
    ocrBtn.disabled = Boolean(props.ocrBusy);
    ocrPanel.replaceChildren();

    if (props.ocrBusy) {
      ocrPanel.hidden = false;
      const busyCard = el('div', 'ciyu-surface ciyu-ocr-card ciyu-ocr-card--busy');
      busyCard.append(
        el('span', 'ciyu-spinner'),
        el('span', 'ciyu-toggle-desc', '正在使用本机视觉引擎识别图片中的单词…')
      );
      ocrPanel.appendChild(busyCard);
      return;
    }

    const ocr = props.ocrResult;
    if (!ocr || (!ocr.words.length && !ocr.text)) {
      ocrPanel.hidden = true;
      return;
    }

    ocrPanel.hidden = false;
    const card = el('div', 'ciyu-surface ciyu-ocr-card');
    const head = el('div', 'ciyu-ocr-head');
    const titleWrap = el('div', 'ciyu-paper-info');
    titleWrap.append(
      createIcon('scan-text', 'sm'),
      el('strong', 'ciyu-settings-title', ocr.sourceLabel || '图片识词'),
      el('span', 'ciyu-badge ciyu-badge--accent', `${ocr.words.length} 词`)
    );

    const headActions = el('div', 'ciyu-toolbar-actions');
    if (ocr.text && callbacks.onTranslateSentence) {
      const transBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '整段翻译');
      transBtn.type = 'button';
      transBtn.addEventListener('click', () => {
        const compact = ocr.text.replace(/\s+/g, ' ').trim().slice(0, 900);
        if (compact) callbacks.onTranslateSentence?.(compact);
      });
      headActions.appendChild(transBtn);
    }
    const closeBtn = el('button', 'ciyu-icon-btn');
    closeBtn.type = 'button';
    closeBtn.title = '收起识词结果';
    closeBtn.setAttribute('aria-label', '收起识词结果');
    closeBtn.appendChild(createIcon('x', 'sm'));
    closeBtn.addEventListener('click', () => callbacks.onDismissOcrResult?.());
    headActions.appendChild(closeBtn);
    head.append(titleWrap, headActions);
    card.appendChild(head);

    if (ocr.words.length > 0) {
      const chips = el('div', 'ciyu-ocr-words');
      for (const word of ocr.words) {
        const chip = el(
          'button',
          props.query.trim().toLowerCase() === word.toLowerCase()
            ? 'ciyu-mini-btn ciyu-mini-btn--accent'
            : 'ciyu-mini-btn',
          word
        );
        chip.type = 'button';
        chip.title = `点击查询「${word}」`;
        chip.addEventListener('click', () => callbacks.onSearch?.(word));
        chips.appendChild(chip);
      }
      card.appendChild(chips);
    }

    if (ocr.text) {
      const pre = el('p', 'ciyu-ocr-preview ciyu-selectable-prose', ocr.text);
      card.appendChild(pre);
    }

    ocrPanel.appendChild(card);
  }

  function closeMindMapFullscreen(): void {
    mindMapFsOpen = false;
    mindMapFsHandle?.destroy();
    mindMapFsHandle = null;
  }

  function syncMindMapFullscreen(): void {
    if (!mindMapFsOpen) {
      if (mindMapFsHandle) {
        mindMapFsHandle.destroy();
        mindMapFsHandle = null;
      }
      return;
    }
    if (props.status === 'loading') {
      // 全屏内跳词加载过渡态保持浮层存活，避免闪烁关闭
      return;
    }
    if (props.status === 'success' && props.result?.wordMindMap?.nodes?.length) {
      if (mindMapFsHandle) {
        mindMapFsHandle.update(props.result, props.result.wordMindMap, callbacks);
      } else {
        mindMapFsHandle = createWordMindMapFullscreenOverlay(
          props.result,
          props.result.wordMindMap,
          callbacks,
          closeMindMapFullscreen
        );
      }
      return;
    }
    closeMindMapFullscreen();
  }

  function renderReverseBackBar(): void {
    const backQuery = props.status === 'success' ? props.reverseBackQuery : null;
    const mindMapBack = props.status === 'success' ? props.mindMapBackWord : null;
    const lookupBack = props.status === 'success' ? props.lookupBackWord : null;
    const hasReverseBack = Boolean(backQuery && callbacks.onReturnToReverse);
    const hasMindMapBack = Boolean(mindMapBack && callbacks.onJumpMindMapWord);
    const hasLookupBack = Boolean(lookupBack && callbacks.onReturnToPreviousWord);

    if (!hasReverseBack && !hasMindMapBack && !hasLookupBack) {
      reverseBackBar.hidden = true;
      reverseBackBar.replaceChildren();
      return;
    }
    reverseBackBar.hidden = false;
    reverseBackBar.replaceChildren();

    if (hasLookupBack && lookupBack) {
      const prevBtn = el('button', 'ciyu-reverse-back-btn');
      prevBtn.type = 'button';
      prevBtn.title = `返回上一个查询词（⌥←）`;
      prevBtn.append(
        createIcon('arrow-left', 'sm'),
        el('span', undefined, `返回「${lookupBack}」`)
      );
      prevBtn.addEventListener('click', () => callbacks.onReturnToPreviousWord?.());
      reverseBackBar.appendChild(prevBtn);
    }

    if (hasMindMapBack && mindMapBack) {
      const mmBackBtn = el('button', 'ciyu-reverse-back-btn');
      mmBackBtn.type = 'button';
      mmBackBtn.append(
        createIcon('arrow-left', 'sm'),
        el('span', undefined, `返回「${mindMapBack}」词网`)
      );
      mmBackBtn.addEventListener('click', () => callbacks.onJumpMindMapWord?.(mindMapBack));
      reverseBackBar.appendChild(mmBackBtn);

      if (
        props.mindMapRootWord &&
        props.mindMapRootWord.toLowerCase() !== mindMapBack.toLowerCase()
      ) {
        const rootWord = props.mindMapRootWord;
        const rootBtn = el('button', 'ciyu-mm-back-root-btn', `回起点 ${rootWord}`);
        rootBtn.type = 'button';
        rootBtn.addEventListener('click', () => callbacks.onJumpMindMapWord?.(rootWord));
        reverseBackBar.appendChild(rootBtn);
      }
    }

    if (hasReverseBack && backQuery) {
      const backBtn = el('button', 'ciyu-reverse-back-btn');
      backBtn.type = 'button';
      const countLabel = props.reverseBackCount ? `（共 ${props.reverseBackCount} 词）` : '';
      backBtn.append(
        createIcon('arrow-left', 'sm'),
        el('span', undefined, `返回「${backQuery}」全部英文${countLabel}`)
      );
      backBtn.addEventListener('click', () => callbacks.onReturnToReverse?.());
      reverseBackBar.appendChild(backBtn);
    }
  }

  function buildPinyinSwitcher(
    candidates: PinyinCandidate[],
    activeZh: string,
    formattedPinyin?: string,
    sourceQuery?: string,
    onPick?: (zh: string) => void
  ): HTMLElement {
    const bar = el('div', 'ciyu-pinyin-bar');
    const tagText = formattedPinyin
      ? `拼音 · ${formattedPinyin}`
      : sourceQuery
        ? `拼音 · ${sourceQuery}`
        : '拼音识别';
    bar.appendChild(el('span', 'ciyu-pinyin-tag', tagText));

    const chips = el('div', 'ciyu-pinyin-chips');
    for (const cand of candidates.slice(0, 6)) {
      const isAct = cand.zh === activeZh;
      const chip = el(
        'button',
        isAct ? 'ciyu-pinyin-chip ciyu-pinyin-chip--active' : 'ciyu-pinyin-chip'
      );
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(isAct));
      chip.title = `查看「${cand.zh}」对应的 ${cand.hitCount} 个英文词`;
      chip.append(
        el('span', 'ciyu-pinyin-chip-zh', cand.zh),
        el('span', 'ciyu-pinyin-chip-count', String(cand.hitCount))
      );
      chip.addEventListener('click', () => onPick?.(cand.zh));
      chips.appendChild(chip);
    }
    bar.appendChild(chips);
    return bar;
  }

  function patchReverseSavedStateInPlace(rev: ReverseLookupResult): void {
    const savedMap = new Map<string, boolean>();
    for (const item of rev.items) {
      const k = item.word.toLowerCase();
      if (item.inVocabulary) optimisticSavedReverse.add(k);
      savedMap.set(k, Boolean(item.inVocabulary || optimisticSavedReverse.has(k)));
    }
    stage.querySelectorAll<HTMLElement>('.ciyu-reverse-row[data-rev-word]').forEach((li) => {
      const wKey = li.dataset.revWord || '';
      const isSaved = Boolean(savedMap.get(wKey));
      if (!isSaved) return;
      li.classList.add('ciyu-actions-pinned');
      const addBtn = li.querySelector<HTMLButtonElement>('.ciyu-reverse-add-btn');
      if (addBtn && !addBtn.disabled) {
        addBtn.disabled = true;
        addBtn.classList.add('ciyu-reverse-action-btn--saved');
        addBtn.title = `「${addBtn.dataset.word || wKey}」已在生词本`;
        addBtn.replaceChildren(createIcon('check', 'sm'));
      }
      const topLine = li.querySelector<HTMLElement>('.ciyu-reverse-top');
      if (topLine && !topLine.querySelector('.ciyu-reverse-saved-tag')) {
        topLine.appendChild(el('span', 'ciyu-reverse-saved-tag', '已收'));
      }
      const chk = li.querySelector<HTMLButtonElement>('.ciyu-batch-check');
      if (chk) {
        chk.disabled = true;
        chk.classList.remove('is-checked');
        reverseSelectedWords.delete(addBtn?.dataset.word || wKey);
      }
    });
  }

  function renderReverseStage(rev: ReverseLookupResult): void {
    if (lastReverseQuery !== rev.query) {
      lastReverseQuery = rev.query;
      reverseFilter = 'all';
      reverseVisibleLimit = REVERSE_PAGE_SIZE;
      reverseBatchMode = false;
      reverseSelectedWords.clear();
      optimisticSavedReverse.clear();
    }
    for (const item of rev.items) {
      if (item.inVocabulary) optimisticSavedReverse.add(item.word.toLowerCase());
    }

    const card = el('div', 'ciyu-surface ciyu-reverse-card');

    // 1. 头部：中文关键词 + 命中总数 + 批选开关 + 可选 AI 译句
    const head = el('div', 'ciyu-reverse-head');
    const titleWrap = el('div', 'ciyu-reverse-title-wrap');
    const langIcon = createIcon('languages', 'sm');
    langIcon.classList.add('ciyu-suggest-head-icon');
    titleWrap.append(
      langIcon,
      el('span', 'ciyu-reverse-title', `「${rev.query}」对应英文`),
      el('span', 'ciyu-badge ciyu-badge--accent', `共 ${rev.totalCount} 词`)
    );
    head.appendChild(titleWrap);

    const headTools = el('div', 'ciyu-reverse-head-tools');
    let batchToggleBtn: HTMLButtonElement | null = null;
    const batchBarHost = el('div', 'ciyu-reverse-batch-host');
    batchBarHost.hidden = true;

    const canBatchAdd = Boolean(callbacks.onQuickAddReverseWordsBatch || callbacks.onQuickAddReverseWord);
    if (canBatchAdd && rev.items.length > 1) {
      batchToggleBtn = el(
        'button',
        reverseBatchMode ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        reverseBatchMode ? '完成' : '批选'
      );
      batchToggleBtn.type = 'button';
      batchToggleBtn.title = '精准勾选多个近义英文词一次收入生词本';
      headTools.appendChild(batchToggleBtn);
    }

    if (callbacks.onTranslateSentence) {
      const aiBtn = el('button', 'ciyu-reverse-ai-btn', 'AI 译句');
      aiBtn.type = 'button';
      aiBtn.title = '调用 AI 生成地道英文表达或整句翻译';
      aiBtn.addEventListener('click', () => callbacks.onTranslateSentence?.(rev.query));
      headTools.appendChild(aiBtn);
    }
    if (headTools.childElementCount > 0) head.appendChild(headTools);
    card.appendChild(head);

    if (rev.pinyinCandidates && rev.pinyinCandidates.length > 0) {
      card.appendChild(
        buildPinyinSwitcher(
          rev.pinyinCandidates,
          rev.query,
          rev.pinyinFormatted,
          rev.pinyinSourceQuery,
          (zh) => {
            if (zh !== rev.query) {
              callbacks.onPickPinyinCandidate?.(zh, true);
            }
          }
        )
      );
    }

    // 2. 词性与精准度筛选条（仅在有多类结果时出现，方便快速定位动词/形容词/名词等）
    const posCounts: Record<ReversePosBucket, number> = {
      'n.': 0,
      'v.': 0,
      'adj.': 0,
      'adv.': 0,
      other: 0,
    };
    for (const item of rev.items) {
      posCounts[item.posBucket] = (posCounts[item.posBucket] || 0) + 1;
    }

    const filterDefs: Array<{ key: ReverseFilterKey; label: string; count: number }> = [
      { key: 'all', label: '全部', count: rev.totalCount },
    ];
    if (rev.exactCount > 0 && rev.exactCount < rev.totalCount) {
      filterDefs.push({ key: 'exact', label: '精准', count: rev.exactCount });
    }
    const posLabels: ReadonlyArray<[ReversePosBucket, string]> = [
      ['v.', 'v.'],
      ['n.', 'n.'],
      ['adj.', 'adj.'],
      ['adv.', 'adv.'],
      ['other', '其他'],
    ];
    for (const [bucket, label] of posLabels) {
      if (posCounts[bucket] > 0 && posCounts[bucket] < rev.totalCount) {
        filterDefs.push({ key: bucket, label, count: posCounts[bucket] });
      }
    }

    if (!filterDefs.some((f) => f.key === reverseFilter)) {
      reverseFilter = 'all';
    }

    const listHost = el('div', 'ciyu-reverse-list-host');

    const syncReverseBatchBar = (): void => {
      batchBarHost.replaceChildren();
      if (batchToggleBtn) {
        batchToggleBtn.className = reverseBatchMode
          ? 'ciyu-mini-btn ciyu-mini-btn--accent'
          : 'ciyu-mini-btn';
        batchToggleBtn.textContent = reverseBatchMode
          ? (reverseSelectedWords.size > 0 ? `完成 (${reverseSelectedWords.size})` : '完成')
          : '批选';
      }
      if (!reverseBatchMode) {
        batchBarHost.hidden = true;
        return;
      }
      batchBarHost.hidden = false;
      const picked = Array.from(reverseSelectedWords).filter(
        (w) => !optimisticSavedReverse.has(w.toLowerCase())
      );
      const bar = el('div', 'ciyu-reverse-batch-bar');
      const commitBtn = el(
        'button',
        'ciyu-btn ciyu-btn--primary ciyu-btn--sm ciyu-reverse-batch-commit',
        picked.length > 0 ? `一键收入已选 ${picked.length} 词至生词本` : '请点选上方需要收入的英文词'
      );
      commitBtn.type = 'button';
      commitBtn.disabled = picked.length === 0;
      commitBtn.addEventListener('click', () => {
        if (!picked.length) return;
        picked.forEach((w) => optimisticSavedReverse.add(w.toLowerCase()));
        reverseSelectedWords.clear();
        reverseBatchMode = false;
        if (callbacks.onQuickAddReverseWordsBatch) {
          void callbacks.onQuickAddReverseWordsBatch(picked);
        } else {
          picked.forEach((w) => callbacks.onQuickAddReverseWord?.(w));
        }
        renderReverseList();
        syncReverseBatchBar();
      });
      bar.appendChild(commitBtn);
      batchBarHost.appendChild(bar);
    };

    const renderReverseList = (): void => {
      listHost.replaceChildren();
      // 3. 过滤并展示所有对应英文词条
      const filtered: ReverseLookupItem[] = rev.items.filter((item) => {
        if (reverseFilter === 'all') return true;
        if (reverseFilter === 'exact') return item.matchTier === 'exact';
        return item.posBucket === reverseFilter;
      });

      const visibleItems = filtered.slice(0, reverseVisibleLimit);
      const list = el('ul', 'ciyu-reverse-list');
      list.setAttribute('role', 'list');

      for (const item of visibleItems) {
        const wKey = item.word.toLowerCase();
        const isSaved = Boolean(item.inVocabulary || optimisticSavedReverse.has(wKey));
        const li = el('li', 'ciyu-reverse-row');
        li.dataset.revWord = wKey;

        if (reverseBatchMode) {
          const isPicked = !isSaved && reverseSelectedWords.has(item.word);
          const chk = el(
            'button',
            isPicked ? 'ciyu-batch-check is-checked' : 'ciyu-batch-check',
            '✓'
          );
          chk.type = 'button';
          chk.disabled = isSaved;
          chk.setAttribute('aria-pressed', String(isPicked));
          chk.setAttribute('aria-label', isSaved ? `${item.word} 已在生词本` : `勾选 ${item.word}`);
          chk.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isSaved) return;
            if (reverseSelectedWords.has(item.word)) {
              reverseSelectedWords.delete(item.word);
            } else {
              reverseSelectedWords.add(item.word);
            }
            const on = reverseSelectedWords.has(item.word);
            chk.classList.toggle('is-checked', on);
            chk.setAttribute('aria-pressed', String(on));
            syncReverseBatchBar();
          });
          li.appendChild(chk);
        }

        const mainBtn = el('button', 'ciyu-reverse-item-main');
        mainBtn.type = 'button';

        const topLine = el('div', 'ciyu-reverse-top');
        topLine.appendChild(el('span', 'ciyu-reverse-word', item.word));
        if (item.phonetic) {
          const formattedPh = formatPhonetic(item.phonetic);
          if (formattedPh) topLine.appendChild(el('span', 'ciyu-suggest-phonetic', formattedPh));
        }
        if (item.pos) {
          topLine.appendChild(el('span', 'ciyu-reverse-pos', item.pos));
        }
        if (item.matchTier === 'exact') {
          topLine.appendChild(el('span', 'ciyu-reverse-exact-tag', '精准'));
        }
        if (isSaved) {
          topLine.appendChild(el('span', 'ciyu-reverse-saved-tag', '已收'));
        }
        mainBtn.appendChild(topLine);

        const glossEl = el('div', 'ciyu-reverse-gloss');
        appendHighlightedChinese(glossEl, item.meaningZh, rev.tokens);
        mainBtn.appendChild(glossEl);

        mainBtn.addEventListener('click', () => {
          if (reverseBatchMode) {
            const chk = li.querySelector<HTMLButtonElement>('.ciyu-batch-check');
            if (chk && !chk.disabled) chk.click();
            return;
          }
          if (callbacks.onInspectReverseWord) {
            callbacks.onInspectReverseWord(item.word);
          } else {
            pickSuggestion(item.word);
          }
        });

        li.appendChild(mainBtn);

        const rowActions = el('div', 'ciyu-reverse-item-actions');
        if (callbacks.onSpeakQuery) {
          const speakBtn = el('button', 'ciyu-reverse-action-btn');
          speakBtn.type = 'button';
          speakBtn.title = `朗读 ${item.word}`;
          speakBtn.setAttribute('aria-label', `朗读 ${item.word}`);
          speakBtn.appendChild(createIcon('volume-2', 'sm'));
          speakBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onSpeakQuery?.(item.word);
          });
          rowActions.appendChild(speakBtn);
        }
        if (callbacks.onQuickAddReverseWord) {
          if (isSaved) li.classList.add('ciyu-actions-pinned');
          const addBtn = el(
            'button',
            isSaved
              ? 'ciyu-reverse-action-btn ciyu-reverse-add-btn ciyu-reverse-action-btn--saved'
              : 'ciyu-reverse-action-btn ciyu-reverse-add-btn'
          );
          addBtn.type = 'button';
          addBtn.dataset.word = item.word;
          addBtn.disabled = isSaved;
          addBtn.title = isSaved ? `「${item.word}」已在生词本` : `将「${item.word}」加入生词本`;
          addBtn.appendChild(createIcon(isSaved ? 'check' : 'plus', 'sm'));
          addBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (addBtn.disabled || optimisticSavedReverse.has(wKey)) return;
            optimisticSavedReverse.add(wKey);
            reverseSelectedWords.delete(item.word);
            li.classList.add('ciyu-actions-pinned');
            addBtn.disabled = true;
            addBtn.classList.add('ciyu-reverse-action-btn--saved');
            addBtn.title = `「${item.word}」已在生词本`;
            addBtn.replaceChildren(createIcon('check', 'sm'));
            if (!topLine.querySelector('.ciyu-reverse-saved-tag')) {
              topLine.appendChild(el('span', 'ciyu-reverse-saved-tag', '已收'));
            }
            const chk = li.querySelector<HTMLButtonElement>('.ciyu-batch-check');
            if (chk) {
              chk.disabled = true;
              chk.classList.remove('is-checked');
            }
            syncReverseBatchBar();
            callbacks.onQuickAddReverseWord?.(item.word);
          });
          rowActions.appendChild(addBtn);
        }
        if (rowActions.childElementCount > 0) {
          li.appendChild(rowActions);
        }
        list.appendChild(li);
      }
      listHost.appendChild(list);

      // 4. 大结果集渐进展开（保证单字查出数百词时 120fps，同时支持一键展开全部）
      if (filtered.length > visibleItems.length) {
        const remaining = filtered.length - visibleItems.length;
        const moreBar = el('div', 'ciyu-reverse-more-bar');
        moreBar.appendChild(
          el('span', 'ciyu-reverse-more-meta', `已显示 ${visibleItems.length} / ${filtered.length} 词`)
        );
        const moreActions = el('div', 'ciyu-reverse-more-actions');
        const nextStep = Math.min(REVERSE_PAGE_SIZE, remaining);
        const loadMoreBtn = el('button', 'ciyu-reverse-more-btn', `再展开 ${nextStep} 词`);
        loadMoreBtn.type = 'button';
        loadMoreBtn.addEventListener('click', () => {
          reverseVisibleLimit += REVERSE_PAGE_SIZE;
          renderReverseList();
        });
        const showAllBtn = el('button', 'ciyu-reverse-more-btn ciyu-reverse-more-btn--accent', `展开全部 (${filtered.length})`);
        showAllBtn.type = 'button';
        showAllBtn.addEventListener('click', () => {
          reverseVisibleLimit = filtered.length;
          renderReverseList();
        });
        moreActions.append(loadMoreBtn, showAllBtn);
        moreBar.appendChild(moreActions);
        listHost.appendChild(moreBar);
      }
    };

    if (batchToggleBtn) {
      batchToggleBtn.addEventListener('click', () => {
        reverseBatchMode = !reverseBatchMode;
        if (!reverseBatchMode) reverseSelectedWords.clear();
        renderReverseList();
        syncReverseBatchBar();
      });
    }

    if (filterDefs.length > 1) {
      const filterScroll = el('div', 'ciyu-reverse-filter-scroll');
      const filterBar = el('div', 'ciyu-apple-segmented ciyu-reverse-filter-seg');
      filterBar.setAttribute('role', 'tablist');
      const filterBtns: HTMLButtonElement[] = [];
      let activeIdx = 0;

      filterDefs.forEach((f, idx) => {
        const isActive = reverseFilter === f.key;
        if (isActive) activeIdx = idx;
        const btn = el(
          'button',
          isActive
            ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active ciyu-reverse-seg-btn'
            : 'ciyu-apple-seg-btn ciyu-reverse-seg-btn'
        );
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(isActive));
        btn.append(
          el('span', undefined, f.label),
          el('span', 'ciyu-reverse-filter-count', String(f.count))
        );
        filterBtns.push(btn);
        filterBar.appendChild(btn);
      });

      reverseFilterLens?.destroy?.();
      reverseFilterLens = attachLiquidLens({
        container: filterBar,
        buttons: filterBtns,
        activeIndex: activeIdx,
        cacheKey: 'ciyu-reverse-filter',
        onSelect: (idx) => {
          const picked = filterDefs[idx];
          if (!picked || reverseFilter === picked.key) return;
          reverseFilter = picked.key;
          reverseVisibleLimit = REVERSE_PAGE_SIZE;
          filterBtns.forEach((b, i) => {
            const on = i === idx;
            b.classList.toggle('ciyu-apple-seg-btn--active', on);
            b.setAttribute('aria-selected', String(on));
          });
          renderReverseList();
        },
      });
      filterScroll.appendChild(filterBar);
      card.appendChild(filterScroll);
    }

    renderReverseList();
    syncReverseBatchBar();
    card.append(listHost, batchBarHost);
    stage.appendChild(card);
  }

  function renderStage(): void {
    renderOcrPanel();
    renderReverseBackBar();
    syncMindMapFullscreen();
    const isLongSelection =
      (props.query.includes('\n') || props.query.length > 70) &&
      (props.status === 'success' || props.status === 'loading');
    if (isLongSelection && (input.ownerDocument ?? document).activeElement !== input) {
      if (input.value !== '') input.value = '';
      input.placeholder = '已翻译选中内容 · 输入中英文查询…';
    } else {
      input.placeholder = '输入中英文词句或划选查询…';
      if (input.value !== props.query) input.value = props.query;
    }
    clearBtn.hidden = input.value.length === 0;
    const sugs = props.suggestions ?? [];
    const showingLiveSuggest = props.status === 'empty' && sugs.length > 0 && input.value.trim().length > 0;
    shortcuts.hidden =
      !input.value.trim() ||
      props.status === 'success' ||
      props.status === 'reverse' ||
      showingLiveSuggest ||
      shortcuts.children.length === 0;
    if (callbacks.onSpeakQuery) updateSpeechButton(readInput, props.query, Boolean(props.isSpeaking));
    submitBtn.disabled = props.status === 'loading';
    nativeStatus.hidden = !props.nativeError;
    nativeStatus.textContent = props.nativeError || '';
    if (resultCardHandle && props.status === 'success' && props.result) {
      resultCardHandle.update({ entry: props.result, targetNotePath: props.targetNotePath,
        detailsExpanded: props.detailsExpanded, isSpeaking: props.isSpeaking });
      return;
    }
    if (props.status === 'reverse' && props.reverseResult) {
      const rev = props.reverseResult;
      const revSig = `${rev.query}::${rev.totalCount}::${rev.items.length}`;
      if (revSig === lastRenderedReverseSig && stage.querySelector('.ciyu-reverse-card')) {
        patchReverseSavedStateInPlace(rev);
        return;
      }
    }
    lastRenderedReverseSig = '';
    if (resultCardHandle) {
      resultCardHandle.destroy();
      resultCardHandle = null;
    }
    if (reverseFilterLens) {
      reverseFilterLens.destroy?.();
      reverseFilterLens = null;
    }
    stage.replaceChildren();

    const nextSugSig = `${props.status}::${props.suggestionsKind ?? ''}::${sugs.map((s) => s.word).join('|')}`;
    if (nextSugSig !== lastSuggestionsSig) {
      lastSuggestionsSig = nextSugSig;
      activeSuggestionIndex = props.status === 'miss' && sugs.length > 0 ? 0 : -1;
    }

    if (props.status === 'reverse' && props.reverseResult) {
      lastRenderedReverseSig = `${props.reverseResult.query}::${props.reverseResult.totalCount}::${props.reverseResult.items.length}`;
      renderReverseStage(props.reverseResult);
      return;
    }

    if (props.status === 'empty') {
      if (sugs.length > 0 && input.value.trim().length > 0) {
        const isCorrection = props.suggestionsKind === 'correction';
        const isReverseLive = props.suggestionsKind === 'reverse';
        const isPinyinLive = props.suggestionsKind === 'pinyin';
        const trimmedInput = input.value.trim();
        const pinyinZh = props.suggestionsPinyinZh || sugs[0]?.pinyinZh || '';
        const highlightTokens = isReverseLive
          ? trimmedInput.split(/\s+/u).filter(Boolean)
          : isPinyinLive && pinyinZh
            ? [pinyinZh]
            : undefined;
        const card = el('div', 'ciyu-surface ciyu-suggest-card');
        const head = el('div', 'ciyu-suggest-head');
        const headLeft = el('div', 'ciyu-suggest-head-left');
        const headIcon = createIcon(
          isReverseLive ? 'languages' : isCorrection || isPinyinLive ? 'sparkles' : 'search',
          'sm'
        );
        headIcon.classList.add('ciyu-suggest-head-icon');
        headLeft.append(
          headIcon,
          el(
            'span',
            isCorrection || isReverseLive || isPinyinLive ? 'ciyu-badge ciyu-badge--accent' : 'ciyu-section-label',
            isReverseLive
              ? '汉译英反查'
              : isPinyinLive
                ? `猜你想搜 · ${pinyinZh}`
                : isCorrection
                  ? '猜你可能想搜'
                  : '词库联想'
          )
        );
        const totalReverse = props.suggestionsTotalCount || sugs.length;
        head.append(
          headLeft,
          el(
            'span',
            'ciyu-suggest-hint',
            isReverseLive || isPinyinLive ? `共 ${totalReverse} 词 · 回车查全部` : '点击或 ↑↓ 选择'
          )
        );
        card.appendChild(head);

        if (isPinyinLive && props.suggestionsPinyinCandidates && props.suggestionsPinyinCandidates.length > 0) {
          card.appendChild(
            buildPinyinSwitcher(
              props.suggestionsPinyinCandidates,
              pinyinZh,
              props.suggestionsPinyinFormatted,
              trimmedInput,
              (zh) => {
                if (zh !== pinyinZh) {
                  callbacks.onPickPinyinCandidate?.(zh, false);
                } else {
                  callbacks.onPickPinyinCandidate?.(zh, true);
                }
              }
            )
          );
        }

        const list = el('ul', 'ciyu-suggest-list');
        list.setAttribute('role', 'listbox');
        sugs.forEach((item, idx) => {
          list.appendChild(buildSuggestionRow(item, idx, highlightTokens));
        });
        card.appendChild(list);

        if (isReverseLive) {
          const viewAllBtn = el('button', 'ciyu-suggest-viewall-btn');
          viewAllBtn.type = 'button';
          viewAllBtn.append(
            el('span', undefined, `查看「${trimmedInput}」全部 ${totalReverse} 个英文词`),
            createIcon('arrow-up-right', 'sm')
          );
          viewAllBtn.addEventListener('click', () => callbacks.onSearch?.(trimmedInput));
          card.appendChild(viewAllBtn);
        } else if (isPinyinLive && pinyinZh) {
          const viewAllBtn = el('button', 'ciyu-suggest-viewall-btn');
          viewAllBtn.type = 'button';
          viewAllBtn.append(
            el('span', undefined, `查看「${pinyinZh}」全部 ${totalReverse} 个英文词`),
            createIcon('arrow-up-right', 'sm')
          );
          viewAllBtn.addEventListener('click', () => {
            if (callbacks.onPickPinyinCandidate) {
              callbacks.onPickPinyinCandidate(pinyinZh, true);
            } else {
              callbacks.onSearch?.(pinyinZh);
            }
          });
          card.appendChild(viewAllBtn);
        }

        stage.appendChild(card);
        return;
      }

      const hasTypedQuery = Boolean((props.query || input.value).trim());

      // -1. 首次使用 30 秒极简引导卡（仅零生词且零查询历史的新用户可见，老用户完全无打扰）
      if (!hasTypedQuery && props.showOnboarding && callbacks.onCompleteOnboarding) {
        let selectedExam: 'cet6' | 'cet4' | 'general' = props.onboardingExamGoal ?? 'cet6';
        let selectedGoal: number = props.onboardingDailyGoal ?? 10;

        const obCard = el('section', 'ciyu-surface ciyu-onboarding-card');
        const obHead = el('div', 'ciyu-onboarding-head');
        const obTitleWrap = el('div', 'ciyu-onboarding-title-wrap');
        obTitleWrap.append(
          createIcon('sparkles', 'sm'),
          el('strong', 'ciyu-onboarding-title', '30 秒定制你的词屿')
        );
        const skipBtn = el('button', 'ciyu-onboarding-skip', '先逛逛');
        skipBtn.type = 'button';
        skipBtn.addEventListener('click', () => callbacks.onDismissOnboarding?.());
        obHead.append(obTitleWrap, skipBtn);
        obCard.appendChild(obHead);

        obCard.appendChild(
          el(
            'p',
            'ciyu-onboarding-sub',
            '内置离线英汉词典开箱即用，无需配置 Ollama 或 API Key 即可秒查与复习。'
          )
        );

        const examRow = el('div', 'ciyu-onboarding-row');
        examRow.appendChild(el('span', 'ciyu-onboarding-label', '备考方向'));
        const examPills = el('div', 'ciyu-onboarding-pills');
        const examChoices: ReadonlyArray<{ id: 'cet6' | 'cet4' | 'general'; label: string }> = [
          { id: 'cet6', label: '六级 CET-6' },
          { id: 'cet4', label: '四级 CET-4' },
          { id: 'general', label: '通用精读' },
        ];
        const examBtns: Array<{ id: 'cet6' | 'cet4' | 'general'; btn: HTMLButtonElement }> = [];
        for (const item of examChoices) {
          const btn = el(
            'button',
            selectedExam === item.id ? 'ciyu-onboarding-pill ciyu-onboarding-pill--active' : 'ciyu-onboarding-pill',
            item.label
          );
          btn.type = 'button';
          btn.setAttribute('aria-pressed', String(selectedExam === item.id));
          btn.addEventListener('click', () => {
            selectedExam = item.id;
            for (const x of examBtns) {
              const on = x.id === selectedExam;
              x.btn.classList.toggle('ciyu-onboarding-pill--active', on);
              x.btn.setAttribute('aria-pressed', String(on));
            }
          });
          examBtns.push({ id: item.id, btn });
          examPills.appendChild(btn);
        }
        examRow.appendChild(examPills);
        obCard.appendChild(examRow);

        const goalRow = el('div', 'ciyu-onboarding-row');
        goalRow.appendChild(el('span', 'ciyu-onboarding-label', '每日目标'));
        const goalPills = el('div', 'ciyu-onboarding-pills');
        const goalChoices = [5, 10, 20];
        const goalBtns: Array<{ val: number; btn: HTMLButtonElement }> = [];
        for (const g of goalChoices) {
          const btn = el(
            'button',
            selectedGoal === g ? 'ciyu-onboarding-pill ciyu-onboarding-pill--active' : 'ciyu-onboarding-pill',
            `${g} 词 / 天`
          );
          btn.type = 'button';
          btn.setAttribute('aria-pressed', String(selectedGoal === g));
          btn.addEventListener('click', () => {
            selectedGoal = g;
            for (const x of goalBtns) {
              const on = x.val === selectedGoal;
              x.btn.classList.toggle('ciyu-onboarding-pill--active', on);
              x.btn.setAttribute('aria-pressed', String(on));
            }
          });
          goalBtns.push({ val: g, btn });
          goalPills.appendChild(btn);
        }
        goalRow.appendChild(goalPills);
        obCard.appendChild(goalRow);

        const obFoot = el('div', 'ciyu-onboarding-foot');
        const tryRow = el('div', 'ciyu-onboarding-quick-try');
        const tryWordBtn = el('button', 'ciyu-mini-btn', '① 试查 resilient');
        tryWordBtn.type = 'button';
        tryWordBtn.addEventListener('click', () => {
          callbacks.onSearch?.('resilient');
        });
        tryRow.appendChild(tryWordBtn);
        if (callbacks.onHubResumeExam) {
          const tryListenBtn = el('button', 'ciyu-mini-btn', '② 体验四六级精听');
          tryListenBtn.type = 'button';
          tryListenBtn.addEventListener('click', () => {
            const targetId = props.todayHub?.resumeExam?.paperId || '202606-1';
            callbacks.onHubResumeExam?.(targetId, 'listening');
          });
          tryRow.appendChild(tryListenBtn);
        }
        const startBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '开始使用');
        startBtn.type = 'button';
        startBtn.addEventListener('click', () => {
          callbacks.onCompleteOnboarding?.({
            examGoal: selectedExam,
            dailyGoalWords: selectedGoal,
          });
        });
        obFoot.append(tryRow, startBtn);
        obCard.appendChild(obFoot);
        stage.appendChild(obCard);
      }

      // 0. 方案 5：「今日摘要」—— 3 秒扫完今日到期复习、未完成真题、到期错题与轻完成度环
      let hasTodayHubRendered = false;
      if (!hasTypedQuery && props.todayHub) {
        const hub = props.todayHub;
        const hasHubAction =
          hub.dueVocabCount > 0 ||
          Boolean(hub.resumeExam) ||
          hub.dueMistakeCount > 0 ||
          hub.todayCollectedCount > 0 ||
          hub.todayReviewedCount > 0;
        if (hasHubAction) {
          hasTodayHubRendered = true;
          const pct = Math.max(0, Math.min(100, hub.ringPct));
          const isCleared = hub.dueVocabCount === 0 && (pct >= 100 || hub.todayReviewedCount > 0);
          const hubCard = el(
            'section',
            isCleared
              ? 'ciyu-surface ciyu-today-hub ciyu-today-hub--breathing ciyu-today-hub--cleared'
              : 'ciyu-surface ciyu-today-hub ciyu-today-hub--breathing'
          );
          const hubHead = el('div', 'ciyu-today-hub-head');

          // 迷你 Apple 健身环
          const r = 14;
          const circ = 2 * Math.PI * r;
          const ringWrap = el(
            'div',
            pct >= 100 ? 'ciyu-hub-ring-wrap ciyu-hub-ring-wrap--done' : 'ciyu-hub-ring-wrap'
          );
          const dashOffset = circ * (1 - pct / 100);
          const svg = svgEl('svg', {
            viewBox: '0 0 36 36',
            class: 'ciyu-hub-ring-svg',
            'aria-hidden': 'true',
          });
          const track = svgEl('circle', {
            class: 'ciyu-hub-ring-track',
            cx: '18',
            cy: '18',
            r: String(r),
          });
          const arc = svgEl('circle', {
            class: 'ciyu-hub-ring-arc',
            cx: '18',
            cy: '18',
            r: String(r),
            'stroke-dasharray': circ.toFixed(2),
            'stroke-dashoffset': dashOffset.toFixed(2),
          });
          svg.append(track, arc);
          ringWrap.append(svg, el('span', 'ciyu-hub-ring-pct', pct >= 100 ? '✓' : `${pct}%`));

          const headText = el('div', 'ciyu-hub-head-text');
          const primaryHeadline = hub.dueVocabCount > 0
            ? `今日待巩固 ${hub.dueVocabCount} 词`
            : isCleared
            ? '今日已清零'
            : '今日心流';
          const titleRow = el('div', 'ciyu-hub-title-row');
          titleRow.appendChild(el('div', 'ciyu-hub-title', primaryHeadline));
          if (hub.dueVocabCount > 0 && hub.dueVocabEtaMin > 0) {
            titleRow.appendChild(el('span', 'ciyu-hub-eta-inline', `· 约 ${hub.dueVocabEtaMin} 分钟`));
          }

          const metaParts: string[] = [];
          if (hub.streakAtRisk) {
            metaParts.push(`刷 1 词保住 ${hub.streakDays} 天连胜`);
          } else {
            metaParts.push(`收词 ${hub.todayCollectedCount} · 复习 ${hub.todayReviewedCount}/${hub.dailyGoalWords}`);
            if (hub.streakDays > 0) metaParts.push(`连续 ${hub.streakDays} 天`);
          }
          if (hub.examDaysLeft && hub.examDaysLeft > 0) {
            metaParts.push(`距考期 ${hub.examDaysLeft} 天`);
          }
          headText.append(
            titleRow,
            el(
              'div',
              hub.streakAtRisk ? 'ciyu-hub-sub ciyu-hub-sub--nudge' : 'ciyu-hub-sub',
              metaParts.join(' · ')
            )
          );
          hubHead.append(ringWrap, headText);

          // Things 3 零决策主入口：有待复习词时右侧单颗极简启动胶囊，一键直入心流
          if (hub.dueVocabCount > 0 && callbacks.onHubStartReview) {
            const startBtn = el('button', 'ciyu-hub-flow-cta');
            startBtn.type = 'button';
            startBtn.title = `开始今日到期复习（${hub.dueVocabCount} 词 · 约 ${hub.dueVocabEtaMin} 分钟）`;
            startBtn.append(el('span', undefined, '开始复习'));
            startBtn.addEventListener('click', () => callbacks.onHubStartReview?.());
            hubHead.appendChild(startBtn);
          }
          hubCard.appendChild(hubHead);

          const rows = el('div', 'ciyu-today-hub-rows');
          if (hub.resumeExam && callbacks.onHubResumeExam) {
            const ex = hub.resumeExam;
            const row = el('button', 'ciyu-hub-row ciyu-hub-row--exam');
            row.type = 'button';
            row.append(
              el('span', 'ciyu-hub-row-label', `继续真题 · ${ex.paperTitle}`),
              el('span', 'ciyu-hub-row-meta', `${ex.answeredCount}/${ex.totalCount}`),
              el('span', 'ciyu-apple-chevron', '›')
            );
            row.addEventListener('click', () =>
              callbacks.onHubResumeExam?.(ex.paperId, ex.lastSection)
            );
            rows.appendChild(row);
          }

          if (hub.dueMistakeCount > 0 && callbacks.onHubStartDueMistakes) {
            const row = el('button', 'ciyu-hub-row ciyu-hub-row--mistake');
            row.type = 'button';
            row.append(
              el('span', 'ciyu-hub-row-label', `到期错题重测 · ${hub.dueMistakeCount} 题`),
              el('span', 'ciyu-hub-row-meta', '优先清错'),
              el('span', 'ciyu-apple-chevron', '›')
            );
            row.addEventListener('click', () => callbacks.onHubStartDueMistakes?.());
            rows.appendChild(row);
          }

          if (rows.children.length > 0) hubCard.appendChild(rows);
          stage.appendChild(hubCard);
        }
      }

      // 1. 当前笔记生词体检条（Comprehensible Input HUD：仅完全未输入且英文笔记 >= 40 词时出现）
      if (!hasTypedQuery && props.noteAudit && props.noteAudit.wordCount >= 40) {
        const audit = props.noteAudit;
        const auditPill = el(
          'div',
          hasTodayHubRendered
            ? 'ciyu-surface ciyu-note-audit-pill ciyu-lookup-secondary-strip'
            : 'ciyu-surface ciyu-note-audit-pill'
        );
        const auditLeft = el('div', 'ciyu-note-audit-info');
        auditLeft.append(
          el('span', 'ciyu-note-audit-title', audit.noteTitle || '当前笔记'),
          el(
            'span',
            'ciyu-note-audit-stats',
            `${audit.wordCount} 词 · 待复习 ${audit.dueVocabCount} · 进阶生词 ${audit.advancedNewCount}`
          )
        );
        auditPill.appendChild(auditLeft);
        if (callbacks.onOpenNoteAuditImport) {
          const auditBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '提取生词');
          auditBtn.type = 'button';
          auditBtn.addEventListener('click', () => callbacks.onOpenNoteAuditImport?.());
          auditPill.appendChild(auditBtn);
        }
        stage.appendChild(auditPill);
      }

      // 2. 紧凑双行「今日一词」微卡（窄侧栏首屏不抢戏，整卡点击直达完整释义）
      if (!hasTypedQuery && props.wordOfDay) {
        const wotd = props.wordOfDay;
        const wotdCard = el(
          'article',
          hasTodayHubRendered
            ? 'ciyu-surface ciyu-wotd-card ciyu-wotd-card--compact ciyu-lookup-secondary-strip'
            : 'ciyu-surface ciyu-wotd-card ciyu-wotd-card--compact'
        );
        wotdCard.title = `点击查看「${wotd.term}」完整释义`;
        const openWotd = () => {
          input.value = wotd.term;
          clearBtn.hidden = false;
          callbacks.onSearch?.(wotd.term);
        };
        wotdCard.addEventListener('click', (ev) => {
          if ((ev.target as HTMLElement | null)?.closest('button')) return;
          openWotd();
        });

        const wotdHead = el('div', 'ciyu-wotd-head');
        const wotdLead = el('div', 'ciyu-wotd-lead');
        wotdLead.appendChild(el('span', 'ciyu-wotd-eyebrow', '今日一词'));
        const wotdWordBtn = el('button', 'ciyu-wotd-word', wotd.term);
        wotdWordBtn.type = 'button';
        wotdWordBtn.addEventListener('click', openWotd);
        wotdLead.appendChild(wotdWordBtn);
        if (wotd.phonetic) {
          const formattedPh = formatPhonetic(wotd.phonetic);
          if (formattedPh) wotdLead.appendChild(el('span', 'ciyu-wotd-phonetic', formattedPh));
        }

        const wotdTools = el('div', 'ciyu-wotd-tools');
        if (callbacks.onSpeakQuery) {
          const speakWotd = speechButton(wotd.term, false, () => callbacks.onSpeakQuery?.(wotd.term));
          wotdTools.appendChild(speakWotd);
        }
        if (callbacks.onArchiveWordOfDay) {
          const archBtn = el('button', 'ciyu-mini-btn', '归档');
          archBtn.type = 'button';
          archBtn.title = `将「${wotd.term}」归档今日并加入复习`;
          archBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            callbacks.onArchiveWordOfDay?.(wotd);
          });
          wotdTools.appendChild(archBtn);
        }
        wotdHead.append(wotdLead, wotdTools);

        const wotdSub = el('div', 'ciyu-wotd-subrow');
        wotdSub.appendChild(el('p', 'ciyu-wotd-meaning', wotd.meaningZh));
        const tagLabel = wotd.examTags && wotd.examTags.length > 0 ? wotd.examTags[0] : '';
        if (tagLabel) {
          wotdSub.appendChild(el('span', 'ciyu-wotd-tag', tagLabel));
        }

        wotdCard.append(wotdHead, wotdSub);
        stage.appendChild(wotdCard);
      }

      const card = el('div', 'ciyu-surface ciyu-state-card ciyu-state-card--quiet');
      if (props.recentQueries.length === 0) {
        const quietHead = el('div', 'ciyu-quiet-empty-head');
        const iconBox = el('span', 'ciyu-quiet-empty-glyph');
        iconBox.appendChild(createIcon('search', 'sm'));
        quietHead.append(iconBox, el('span', 'ciyu-quiet-empty-hint', '划选笔记词句，或在上方输入开始查词'));
        card.appendChild(quietHead);
      }

      if (props.recentQueries.length > 0) {
        const recentSection = el('div', 'ciyu-recent-section');
        const recentHead = el('div', 'ciyu-recent-head');
        recentHead.appendChild(el('span', 'ciyu-section-label', '最近搜索'));
        if (callbacks.onClearRecentQueries) {
          const clearAllBtn = el('button', 'ciyu-recent-clear-btn', '清空全部');
          clearAllBtn.type = 'button';
          clearAllBtn.addEventListener('click', () => callbacks.onClearRecentQueries?.());
          recentHead.appendChild(clearAllBtn);
        }
        recentSection.appendChild(recentHead);

        const chips = el('div', 'ciyu-quick-picks');
        for (const item of props.recentQueries) {
          const wrap = el('span', 'ciyu-recent-chip-wrap');
          const chip = el('button', 'ciyu-quick-chip', item);
          chip.type = 'button';
          chip.title = item;
          chip.addEventListener('click', () => {
            input.value = item;
            clearBtn.hidden = false;
            callbacks.onSearch?.(item);
          });
          wrap.appendChild(chip);

          if (callbacks.onRemoveRecentQuery) {
            const delBtn = el('button', 'ciyu-quick-chip-del');
            delBtn.type = 'button';
            delBtn.title = `删除「${item}」`;
            delBtn.setAttribute('aria-label', `删除最近查询 ${item}`);
            delBtn.appendChild(createIcon('x', 'sm'));
            delBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              callbacks.onRemoveRecentQuery?.(item);
            });
            wrap.appendChild(delBtn);
          }

          chips.appendChild(wrap);
        }
        recentSection.appendChild(chips);
        card.appendChild(recentSection);
      }

      stage.appendChild(card);
      return;
    }

    if (props.status === 'loading') {
      const card = el('div', 'ciyu-surface ciyu-loading-card');
      card.setAttribute('aria-busy', 'true');

      const top = el('div', 'ciyu-loading-header');
      const label = el('span', 'ciyu-loading-label');
      label.append(
        el('span', 'ciyu-spinner'),
        el(
          'span',
          undefined,
          props.checkingDictionary ? '正在查离线词库…' : props.sentenceTranslation ? '正在翻译整句…' : `正在用 ${props.activeModelName ?? '本地模型'} 解析「${props.query || '词条'}」…`
        )
      );

      const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => callbacks.onCancelSearch?.());

      top.append(label, cancelBtn);

      const line1 = el('div', 'ciyu-skeleton-line ciyu-skeleton-line--lg');
      const line2 = el('div', 'ciyu-skeleton-line ciyu-skeleton-line--md');
      const line3 = el('div', 'ciyu-skeleton-line ciyu-skeleton-line--sm');
      const line4 = el('div', 'ciyu-skeleton-line ciyu-skeleton-line--md');

      card.append(top, line1, line2, line3, line4);
      stage.appendChild(card);
      return;
    }

    if (props.status === 'miss') {
      const card = el('div', sugs.length > 0 ? 'ciyu-surface ciyu-dym-card' : 'ciyu-surface ciyu-state-card');

      if (sugs.length > 0) {
        const isPinyinMiss = props.suggestionsKind === 'pinyin';
        const pinyinZh = props.suggestionsPinyinZh || sugs[0]?.pinyinZh || '';
        const missHlTokens = isPinyinMiss && pinyinZh ? [pinyinZh] : undefined;
        const top = sugs[0];
        const hero = el('div', 'ciyu-dym-hero');
        const eyebrow = el('div', 'ciyu-dym-eyebrow');
        const spark = createIcon('sparkles', 'sm');
        spark.classList.add('ciyu-suggest-head-icon');
        eyebrow.append(
          spark,
          el(
            'span',
            undefined,
            isPinyinMiss && pinyinZh
              ? `猜你可能想搜「${pinyinZh}」${props.suggestionsPinyinFormatted ? ` (${props.suggestionsPinyinFormatted})` : ''}`
              : '猜你可能想搜'
          )
        );

        const heroBtn = el(
          'button',
          activeSuggestionIndex === 0
            ? 'ciyu-dym-hero-btn ciyu-dym-hero-btn--active'
            : 'ciyu-dym-hero-btn'
        );
        heroBtn.type = 'button';
        heroBtn.dataset.suggestIdx = '0';
        heroBtn.setAttribute('aria-selected', String(activeSuggestionIndex === 0));
        const heroLeft = el('div', 'ciyu-dym-hero-main');
        const heroTop = el('div', 'ciyu-suggest-top');
        heroTop.appendChild(el('strong', 'ciyu-dym-hero-word', top.word));
        if (top.phonetic) {
          const formattedPh = formatPhonetic(top.phonetic);
          if (formattedPh) heroTop.appendChild(el('span', 'ciyu-suggest-phonetic', formattedPh));
        }
        heroLeft.appendChild(heroTop);
        if (top.meaningZh) {
          const heroGloss = el('span', 'ciyu-dym-hero-gloss');
          if (missHlTokens) {
            appendHighlightedChinese(heroGloss, top.meaningZh, missHlTokens);
          } else {
            heroGloss.textContent = top.meaningZh;
          }
          heroLeft.appendChild(heroGloss);
        }
        const heroRight = el('span', 'ciyu-dym-hero-cta');
        heroRight.append(
          el('span', undefined, '直查'),
          el('kbd', 'ciyu-kbd', '↵'),
          createIcon('arrow-up-right', 'sm')
        );
        heroBtn.append(heroLeft, heroRight);
        heroBtn.addEventListener('click', () => pickSuggestion(top.word));

        hero.append(eyebrow);
        if (isPinyinMiss && props.suggestionsPinyinCandidates && props.suggestionsPinyinCandidates.length > 0) {
          hero.appendChild(
            buildPinyinSwitcher(
              props.suggestionsPinyinCandidates,
              pinyinZh,
              props.suggestionsPinyinFormatted,
              props.query,
              (zh) => callbacks.onPickPinyinCandidate?.(zh, true)
            )
          );
        }
        hero.append(heroBtn);
        card.appendChild(hero);

        if (sugs.length > 1) {
          const moreWrap = el('div', 'ciyu-dym-more');
          moreWrap.appendChild(
            el('span', 'ciyu-section-label', isPinyinMiss && pinyinZh ? `更多「${pinyinZh}」对应英文` : '其他相近词条')
          );
          const list = el('ul', 'ciyu-suggest-list');
          list.setAttribute('role', 'listbox');
          sugs.slice(1).forEach((item, offset) => {
            list.appendChild(buildSuggestionRow(item, offset + 1, missHlTokens));
          });
          moreWrap.appendChild(list);
          card.appendChild(moreWrap);
        }

        if (isPinyinMiss && pinyinZh) {
          const totalPy = props.suggestionsTotalCount || sugs.length;
          const viewAllBtn = el('button', 'ciyu-suggest-viewall-btn');
          viewAllBtn.type = 'button';
          viewAllBtn.append(
            el('span', undefined, `查看「${pinyinZh}」全部 ${totalPy} 个英文词`),
            createIcon('arrow-up-right', 'sm')
          );
          viewAllBtn.addEventListener('click', () => {
            if (callbacks.onPickPinyinCandidate) {
              callbacks.onPickPinyinCandidate(pinyinZh, true);
            } else {
              callbacks.onSearch?.(pinyinZh);
            }
          });
          card.appendChild(viewAllBtn);
        }

        const fallback = el('div', 'ciyu-dym-fallback');
        fallback.appendChild(
          el('p', 'ciyu-dym-miss-note', `离线词库未收录「${props.query}」，如需查询原词可继续：`)
        );
        const actions = el('div', 'ciyu-quick-picks');
        const translate = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '用本地 AI 翻译');
        translate.type = 'button';
        translate.addEventListener('click', () => callbacks.onQuickTranslate?.(props.query));
        if (callbacks.onQuickTranslate) actions.appendChild(translate);
        const manual = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '手动填写');
        manual.type = 'button';
        manual.addEventListener('click', () => callbacks.onManualEntry?.());
        if (callbacks.onManualEntry) actions.appendChild(manual);
        fallback.appendChild(actions);
        card.appendChild(fallback);
      } else {
        const isReverseMiss = props.suggestionsKind === 'reverse';
        card.append(
          el('h3', 'ciyu-state-title', isReverseMiss ? '离线词库暂未收录该中文含义' : '离线词库未收录'),
          el(
            'p',
            'ciyu-state-desc',
            isReverseMiss
              ? '可以简化为更核心的中文词（如“重要”“坚持”），或点击下方按钮调用 AI 翻译成英文。'
              : '可以用上面的桌面词典，或点击下方按钮调用本地 AI。'
          )
        );
        const actions = el('div', 'ciyu-quick-picks');
        const translate = el(
          'button',
          'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
          isReverseMiss ? '用 AI 翻译成英文' : '用本地 AI 翻译'
        );
        translate.type = 'button';
        translate.addEventListener('click', () => callbacks.onQuickTranslate?.(props.query));
        if (callbacks.onQuickTranslate) actions.appendChild(translate);
        const manual = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '手动填写');
        manual.type = 'button';
        manual.addEventListener('click', () => callbacks.onManualEntry?.());
        if (callbacks.onManualEntry) actions.appendChild(manual);
        card.appendChild(actions);
      }

      stage.appendChild(card);
      return;
    }

    if (props.status === 'error') {
      const card = el('div', 'ciyu-surface ciyu-state-card');
      card.setAttribute('role', 'alert');

      const iconBox = el('div', 'ciyu-state-icon ciyu-state-icon--error');
      iconBox.appendChild(createIcon('alert-circle', 'lg'));

      card.append(
        iconBox,
        el('h3', 'ciyu-state-title', props.errorMessage ?? '查词请求未能完成'),
        el(
          'p',
          'ciyu-state-desc',
          props.errorDetail ??
            '未能连接到本地 Ollama 服务，请确认服务已启动或切换可用模型后重试。'
        )
      );

      const actions = el('div', 'ciyu-quick-picks');
      const retryBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      retryBtn.type = 'button';
      retryBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重试查询'));
      retryBtn.addEventListener('click', () =>
        callbacks.onRetrySearch?.(props.query || input.value.trim())
      );

      const settingsBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
      settingsBtn.type = 'button';
      settingsBtn.append(createIcon('sliders', 'sm'), el('span', undefined, '模型设置'));
      settingsBtn.addEventListener('click', () => callbacks.onOpenSettings?.());

      actions.append(retryBtn, settingsBtn);
      if (callbacks.onManualEntry) {
        const manual = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '手动填写');
        manual.type = 'button';
        manual.addEventListener('click', () => callbacks.onManualEntry?.());
        actions.appendChild(manual);
      }
      card.appendChild(actions);
      stage.appendChild(card);
      return;
    }

    if (props.status === 'success' && props.result) {
      resultCardHandle = createResultCard(
        {
          entry: props.result,
          targetNotePath: props.targetNotePath,
          detailsExpanded: props.detailsExpanded,
          isSpeaking: props.isSpeaking,
        },
        {
          ...callbacks,
          onOpenMindMapFullscreen: () => {
            mindMapFsOpen = true;
            syncMindMapFullscreen();
          },
        }
      );
      stage.appendChild(resultCardHandle.element);
    }
  }

  const onLookupGlobalKeydown = (e: KeyboardEvent) => {
    if (isImeComposing || isKeyboardImeComposing(e)) return;
    if (!root.isConnected || root.hidden) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const doc = root.ownerDocument;
    if (hasBlockingOverlay(doc)) return;
    const activeEl = doc?.activeElement as HTMLElement | null;
    const inEditable = isEditableTarget(activeEl);
    if (e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowLeft') {
      if (props.status === 'success' && props.lookupBackWord && callbacks.onReturnToPreviousWord) {
        e.preventDefault();
        callbacks.onReturnToPreviousWord();
      }
      return;
    }
    if (!inEditable && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const sidebar = root.closest('.ciyu-sidebar');
      const inLookupSelf = Boolean(activeEl && root.contains(activeEl));
      const inSidebarOrBody = Boolean(
        !sidebar || !activeEl || sidebar.contains(activeEl) || activeEl === doc?.body
      );
      if (e.key === '/' && inSidebarOrBody) {
        e.preventDefault();
        input.focus();
        input.select();
        return;
      }
      // 查词结果单键快操（A 归档今日 · S 加生词本 · R 朗读 · C 复制中文释义）
      if (props.status === 'success' && props.result && (inLookupSelf || inSidebarOrBody)) {
        // 双栏并存保护：若焦点不在查词视图内且精听/复习/原卷/伴侣/错题视图当前可见，不抢占其单键快操
        if (
          !inLookupSelf &&
          isVisiblePeerPresent(
            doc,
            root,
            '.ciyu-listening-view, .ciyu-review-view, .ciyu-paper-companion, .ciyu-exam-workspace, .ciyu-mistake-view'
          )
        ) {
          return;
        }
        const k = e.key.toLowerCase();
        if (k === 'a' && callbacks.onSaveToToday) {
          e.preventDefault();
          playTactileTick('archive');
          callbacks.onSaveToToday(props.result);
          return;
        }
        if (k === 's' && callbacks.onAddToVocabulary) {
          e.preventDefault();
          playTactileTick('archive');
          callbacks.onAddToVocabulary(props.result);
          return;
        }
        if (k === 'r' && callbacks.onSpeak) {
          e.preventDefault();
          callbacks.onSpeak(props.result);
          return;
        }
        if (k === 'c') {
          const gloss = (props.result.senses || [])
            .map((s) => s.meaningZh)
            .filter(Boolean)
            .join('；');
          if (gloss) {
            e.preventDefault();
            const nav = doc?.defaultView?.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
            void nav?.clipboard?.writeText?.(gloss).then(
              () => showCiyuToast('已复制中文译文', { tone: 'success', duration: 1800 }),
              () => {}
            );
          }
        }
      }
    }
  };
  const lookupKeyBinding = bindDocumentKeydown(root, onLookupGlobalKeydown, true);
  const syncLookupKeyDoc = () => lookupKeyBinding.sync();
  root.addEventListener('focusin', syncLookupKeyDoc, true);
  root.addEventListener('pointerdown', syncLookupKeyDoc, true);

  input.value = props.query;
  renderStage();

  return {
    element: root,
    syncDocument() {
      syncLookupKeyDoc();
    },
    update(nextProps) {
      syncLookupKeyDoc();
      props = nextProps;
      renderStage();
    },
    destroy() {
      root.removeEventListener('focusin', syncLookupKeyDoc, true);
      root.removeEventListener('pointerdown', syncLookupKeyDoc, true);
      lookupKeyBinding.destroy();
      closeMindMapFullscreen();
      reverseFilterLens?.destroy?.();
      reverseFilterLens = null;
      resultCardHandle?.destroy();
      root.remove();
    },
  };
}
