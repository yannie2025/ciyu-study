import { appendHighlightedText, applyCssProps, cancelFrame, scheduleFrame, el, formatPhonetic, studySourceLabel, observePortalAccessibility } from '../dom';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import { speechButton, updateSpeechButton } from './LookupTools';
import { playTactileTick } from '../tactile';
import { showCiyuToast } from '../toast';
import { createIcon } from '../icons';
import {
  buildCountabilityBadge,
  createCountabilityPopover,
  type CountabilityPopoverHandle,
} from './CountabilityPopover';
import { buildWordMindMapCompactCard } from './WordMindMap';
import type {
  ResultCardCallbacks,
  ResultCardProps,
  UIComponentHandle,
} from '../types';

let nextResultId = 0;

/**
 * 查词结果卡（同时用于「查词」侧栏与「划词」浮窗）
 * 采用 Apple Dictionary 无框纯纸面阅读排版 + 顶部精简图标 + 右上角 ••• UIMenu + 贴底轻操作条。
 */
export function createResultCard(
  initialProps: ResultCardProps,
  callbacks: ResultCardCallbacks = {}
): UIComponentHandle<ResultCardProps> {
  const tabPrefix = `ciyu-rc-${++nextResultId}`;
  let props = initialProps;
  let editing = false;
  let activeDetailTab: 'senses' | 'examples' | 'roots' = 'senses';
  let copiedFeedback = false;
  let copiedTimer: number | null = null;
  let etymSavedFeedback: { entryId: string; target: 'note' | 'archive' } | null = null;
  let etymSavedTimer: number | null = null;
  let activeCompactMindMapNodeId: string | null = null;
  let countabilityPopover: CountabilityPopoverHandle | null = null;
  let lastRenderedSig = '';
  let lastAnimatedEntryId: string | null = null;
  let prevArchivedToday = Boolean(initialProps.entry.savedToday || initialProps.entry.archivedMatch?.isToday);
  let prevInVocabulary = Boolean(initialProps.entry.inVocabulary);
  let optimisticArchivedId: string | null = null;
  let optimisticArchivedSig: string | null = null;
  let optimisticVocabId: string | null = null;
  let optimisticArchiveSeq = 0;
  let optimisticVocabSeq = 0;
  let pretestRevealedEntryId: string | null = null;
  let collectedKeywordSet = new Set<string>();
  let liveSpeakBtn: HTMLButtonElement | null = null;
  let resultTabLensHandle: LiquidLensHandle | null = null;

  function fnv1aStr(input: string): string {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  /**
   * 轻量结构签名（替代整包 JSON.stringify 序列化千字节词网与全部遭遇记录），
   * 用 FNV-1a 100% 捕获任意单字符释义编辑，并刻意排除 isSpeaking 使朗读态走原地微修补。
   */
  function resultCardContentSig(p: ResultCardProps): string {
    const e = p.entry;
    const senseSig = e.senses
      .map((s) => `${s.partOfSpeech ?? ''}:${s.meaningZh.length}:${fnv1aStr(s.meaningZh)}`)
      .join('|');
    const morphSel = (e.morphemeAssist?.items ?? [])
      .map((it) => `${it.id}:${it.selected ? 1 : 0}`)
      .join(',');
    const etymSig = e.morphemeAssist?.etymology
      ? `${e.morphemeAssist.etymology.word}:${e.morphemeAssist.etymology.source}:${e.morphemeAssist.etymology.morphemes.length}:${e.morphemeAssist.etymology.morphemes.reduce((acc, m) => acc + (m.cognates?.filter((c) => c.inVocabulary).length ?? 0), 0)}:${e.morphemeAssist.etymology.chain.length}:${fnv1aStr(e.morphemeAssist.etymology.memoryHook ?? '')}`
      : '';
    const cnSel = (e.nounCountability?.scenarios ?? [])
      .map((sc) => `${sc.id}:${sc.selected ? 1 : 0}`)
      .join(',');
    const mmSig = e.wordMindMap
      ? `${e.wordMindMap.word}:${e.wordMindMap.status}:${e.wordMindMap.nodes.length}:${e.wordMindMap.aiEnhanced ? 1 : 0}:${(e.wordMindMap.trail ?? []).join('>')}:${e.wordMindMap.nodes.filter((n) => n.selected).map((n) => n.id).join(',')}`
      : '';
    const sbSig = e.sentenceBreakdown
      ? `${e.sentenceBreakdown.status}:${e.sentenceBreakdown.clauses.length}:${e.sentenceBreakdown.keyWords.length}:${e.sentenceBreakdown.keyWords.filter((k) => k.inVocabulary).length}`
      : '';
    return [
      e.id,
      e.term,
      e.kind ?? 'word',
      e.phonetic ?? '',
      e.phoneticUs ?? '',
      e.phoneticUk ?? '',
      e.lookupProvider ?? '',
      e.isStreaming ? 1 : 0,
      e.savedToday ? 1 : 0,
      e.inVocabulary ? 1 : 0,
      e.savedArchiveSig ?? '',
      e.archivedMatch ? `${e.archivedMatch.date}:${e.archivedMatch.isToday ? 1 : 0}` : '',
      e.isPlayingAudioClip ? 1 : 0,
      e.wordWiseActive ? 1 : 0,
      e.pretestBlurGloss ? 1 : 0,
      e.examSourceLabel ?? '',
      e.sourceSentence ?? '',
      e.note ?? '',
      (e.examples ?? []).length,
      (e.collocations ?? []).length,
      e.etymology ? `${(e.etymology.morphemes ?? []).join('+')}:${e.etymology.explanation ?? ''}` : '',
      (e.derivatives ?? []).map((d) => d.word).join(','),
      (e.encounters ?? []).length,
      e.memoryEcho ? `${e.memoryEcho.encounterCount}:${e.memoryEcho.lapses ?? 0}:${e.memoryEcho.reviewReps ?? 0}` : '',
      e.wordMeta ? `${e.wordMeta.collinsStar}:${(e.wordMeta.examTags ?? []).join(',')}` : '',
      e.confusableGroup ? `${e.confusableGroup.title}:${e.confusableGroup.matchedWord}` : '',
      senseSig,
      morphSel,
      etymSig,
      cnSel,
      mmSig,
      sbSig,
      p.targetNotePath ?? '',
      p.detailsExpanded ? 1 : 0,
    ].join('§');
  }

  function closeCountabilityPopover(): void {
    countabilityPopover?.destroy();
    countabilityPopover = null;
  }

  function openCountabilityPopover(): void {
    if (!props.entry.nounCountability) return;
    if (countabilityPopover) {
      countabilityPopover.update(props.entry, callbacks);
      return;
    }
    countabilityPopover = createCountabilityPopover(
      props.entry,
      callbacks,
      () => {
        closeCountabilityPopover();
      },
      root
    );
  }

  interface BilingualLineRow {
    badge?: string;
    en: string;
    zh: string;
  }

  function parseBilingualLineRows(term: string, meaningZh: string): BilingualLineRow[] | null {
    const enLines = String(term || '')
      .replace(/\r\n?/gu, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (enLines.length < 2) return null;
    const zhLines = String(meaningZh || '')
      .replace(/\r\n?/gu, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    // 优先按 A/B/C/D 选项标记对齐（即使流式只生成到一半也精准对应）
    const optRe = /^([A-D])[)）.\s]\s*(.+)$/u;
    const numRe = /^(\d+)[.、)）]\s*(.+)$/u;
    const zhByBadge = new Map<string, string>();
    for (const zl of zhLines) {
      const om = zl.match(optRe);
      if (om) zhByBadge.set(om[1].toUpperCase(), om[2].trim());
    }

    return enLines.map((line, idx) => {
      const om = line.match(optRe);
      if (om) {
        const key = om[1].toUpperCase();
        const matchedZh = zhByBadge.get(key)
          ?? (zhLines[idx] ? zhLines[idx].replace(/^[A-D][)）.]\s*/u, '').trim() : '');
        return { badge: key, en: om[2].trim(), zh: matchedZh };
      }
      const nm = line.match(numRe);
      if (nm) {
        const rawZh = zhLines[idx] ? zhLines[idx].replace(/^\d+[.、)）]\s*/u, '').trim() : '';
        return { badge: nm[1], en: nm[2].trim(), zh: rawZh };
      }
      return { en: line, zh: zhLines[idx] ?? '' };
    });
  }

  const root = el('article', 'ciyu-result-card');

  // Highlight #1：句内点任意英文词 0ms 离线二级微气泡（不打断当前句阅读）
  let inlinePeekEl: HTMLDivElement | null = null;
  let inlinePeekAnchor: HTMLElement | null = null;
  let inlinePeekCleanup: (() => void) | null = null;
  let inlinePeekSeq = 0;

  const closeInlinePeek = (): void => {
    inlinePeekSeq++;
    inlinePeekCleanup?.();
    inlinePeekCleanup = null;
    inlinePeekEl?.remove();
    inlinePeekEl = null;
    inlinePeekAnchor = null;
  };

  const appendPeekableText = (
    container: HTMLElement,
    text: string,
    highlightWord?: string
  ): void => {
    if (!callbacks.onPeekWord) {
      if (highlightWord) appendHighlightedText(container, text, highlightWord);
      else container.textContent = text;
      return;
    }
    const hlLow = highlightWord ? highlightWord.trim().toLowerCase() : '';
    const re = /([A-Za-z][A-Za-z'-]{2,})/gu;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) container.appendChild(document.createTextNode(text.slice(last, m.index)));
      const token = m[1];
      const isHl = Boolean(hlLow && token.toLowerCase() === hlLow);
      const span = el('span', isHl ? 'ciyu-peek-word ciyu-peek-word--hl' : 'ciyu-peek-word', token);
      span.dataset.peekWord = token;
      span.title = `点按速览「${token}」`;
      container.appendChild(span);
      last = m.index + token.length;
    }
    if (last < text.length) container.appendChild(document.createTextNode(text.slice(last)));
  };

  const openInlinePeek = async (
    anchor: HTMLElement,
    word: string,
    contextSentence: string
  ): Promise<void> => {
    if (!callbacks.onPeekWord) return;
    // 在任何 await 之前同步锁定点击词的屏幕坐标，防止异步期间卡片局部重绘导致 anchor 失联
    const initialRect = anchor.getBoundingClientRect();
    const seq = ++inlinePeekSeq;
    const fetched = await callbacks.onPeekWord(word).catch(() => null);
    if (seq !== inlinePeekSeq || !root.isConnected) return;
    const res = fetched ?? {
      word,
      phonetic: '',
      meaningZh: '离线词库暂未收录，点右上角 ↗ 深入查词',
      inVocabulary: false,
    };

    inlinePeekCleanup?.();
    inlinePeekEl?.remove();

    const doc = root.ownerDocument;
    const win = doc.defaultView ?? window;
    const bubble = el('div', 'ciyu-ui cyu ciyu-inline-peek-bubble');
    bubble.setAttribute('role', 'dialog');
    bubble.setAttribute('aria-modal', 'false');
    bubble.setAttribute('aria-label', `词条速览 ${res.word}`);
    const hostUiEl = root.closest<HTMLElement>('.ciyu-ui');
    const stopPeekPortalSync = observePortalAccessibility(bubble, hostUiEl);
    bubble.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    bubble.addEventListener('mousedown', (ev) => ev.stopPropagation());

    const topRow = el('div', 'ciyu-inline-peek-head');
    const titleWrap = el('div', 'ciyu-inline-peek-title');
    titleWrap.appendChild(el('strong', 'ciyu-inline-peek-word', res.word));
    if (res.phonetic) {
      const formattedPh = formatPhonetic(res.phonetic);
      if (formattedPh) titleWrap.appendChild(el('span', 'ciyu-inline-peek-ph', formattedPh));
    }
    const acts = el('div', 'ciyu-inline-peek-actions');
    if (callbacks.onSpeakWord) {
      const spk = el('button', 'ciyu-inline-peek-btn');
      spk.type = 'button';
      spk.title = `朗读 ${res.word}`;
      spk.setAttribute('aria-label', `朗读 ${res.word}`);
      spk.appendChild(createIcon('volume-2', 'sm'));
      spk.addEventListener('click', (ev) => {
        ev.stopPropagation();
        callbacks.onSpeakWord?.(res.word);
      });
      acts.appendChild(spk);
    }
    if (fetched && callbacks.onQuickCollectKeyword) {
      const lowKey = res.word.toLowerCase();
      let saved = Boolean(res.inVocabulary || collectedKeywordSet.has(lowKey));
      const addBtn = el(
        'button',
        saved ? 'ciyu-inline-peek-btn ciyu-inline-peek-btn--saved' : 'ciyu-inline-peek-btn'
      );
      addBtn.type = 'button';
      addBtn.disabled = saved;
      addBtn.title = saved ? '已在生词本' : `将「${res.word}」收入生词本`;
      addBtn.appendChild(createIcon(saved ? 'check' : 'plus', 'sm'));
      addBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (saved) return;
        saved = true;
        collectedKeywordSet.add(lowKey);
        addBtn.disabled = true;
        addBtn.classList.add('ciyu-inline-peek-btn--saved');
        addBtn.title = '已收入生词本';
        addBtn.replaceChildren(createIcon('check', 'sm'));
        callbacks.onQuickCollectKeyword?.(res.word, contextSentence);
      });
      acts.appendChild(addBtn);
    }
    const jumpFn = callbacks.onJumpWord ?? callbacks.onJumpMindMapWord;
    if (jumpFn) {
      const jmp = el('button', 'ciyu-inline-peek-btn');
      jmp.type = 'button';
      jmp.title = `深入查词「${res.word}」`;
      jmp.setAttribute('aria-label', `深入查词 ${res.word}`);
      jmp.appendChild(createIcon('arrow-up-right', 'sm'));
      jmp.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeInlinePeek();
        jumpFn(res.word);
      });
      acts.appendChild(jmp);
    }
    topRow.append(titleWrap, acts);
    bubble.append(topRow, el('p', 'ciyu-inline-peek-gloss', res.meaningZh));

    doc.body.appendChild(bubble);
    const aRect = anchor.isConnected ? anchor.getBoundingClientRect() : initialRect;
    const bRect = bubble.getBoundingClientRect();
    const bW = bRect.width || 248;
    const bH = bRect.height || 66;
    const left = Math.max(10, Math.min(win.innerWidth - bW - 10, aRect.left + aRect.width / 2 - bW / 2));
    const aboveTop = aRect.top - bH - 8;
    const top = aboveTop >= 10 ? aboveTop : Math.min(win.innerHeight - bH - 10, aRect.bottom + 8);
    applyCssProps(bubble, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });

    inlinePeekEl = bubble;
    inlinePeekAnchor = anchor;
    const openedAt = Date.now();
    const onOutsideDown = (ev: PointerEvent) => {
      const t = ev.target as Node | null;
      if (t && (bubble.contains(t) || anchor.contains(t))) return;
      closeInlinePeek();
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        closeInlinePeek();
      }
    };
    const onScroll = () => {
      if (Date.now() - openedAt < 180) return;
      closeInlinePeek();
    };
    doc.addEventListener('pointerdown', onOutsideDown, true);
    doc.addEventListener('keydown', onEsc, true);
    win.addEventListener('scroll', onScroll, true);
    inlinePeekCleanup = () => {
      stopPeekPortalSync();
      doc.removeEventListener('pointerdown', onOutsideDown, true);
      doc.removeEventListener('keydown', onEsc, true);
      win.removeEventListener('scroll', onScroll, true);
    };
  };

  let peekDownX = 0;
  let peekDownY = 0;
  root.addEventListener('pointerdown', (e) => {
    peekDownX = e.clientX;
    peekDownY = e.clientY;
  });

  root.addEventListener('click', (e) => {
    if (!callbacks.onPeekWord) return;
    const target = e.target as HTMLElement | null;
    const wordEl = target?.closest<HTMLElement>('.ciyu-peek-word[data-peek-word]');
    if (!wordEl) return;
    // 仅拦截用户真正拖动划选卡片内文字的手势；绝不被左侧 Obsidian 笔记里残留的划词选区误杀！
    const moved = Math.hypot(e.clientX - peekDownX, e.clientY - peekDownY);
    if (moved > 6) return;
    const sel = root.ownerDocument?.getSelection?.();
    if (sel && !sel.isCollapsed && sel.anchorNode && root.contains(sel.anchorNode)) return;
    const word = wordEl.dataset.peekWord || '';
    if (!word || word.toLowerCase() === props.entry.term.trim().toLowerCase()) return;
    e.stopPropagation();
    // 再次点击当前已打开微气泡的同一个词时，轻快收起
    if (inlinePeekEl && inlinePeekAnchor === wordEl) {
      closeInlinePeek();
      return;
    }
    const ctx = wordEl.closest('p, div, h3')?.textContent?.trim() || props.entry.term;
    void openInlinePeek(wordEl, word, ctx.slice(0, 420));
  });

  let archiveLayout: ResizeObserver | undefined;
  let archiveFrame: number | undefined;
  function stopArchiveLayout(): void {
    archiveLayout?.disconnect();
    archiveLayout = undefined;
    if (archiveFrame !== undefined) cancelFrame(root, archiveFrame);
    archiveFrame = undefined;
  }

  function render(): void {
    stopArchiveLayout();
    resultTabLensHandle?.destroy?.();
    resultTabLensHandle = null;
    root.replaceChildren();
    const { entry, targetNotePath, isSpeaking } = props;

    // 1. Apple Dictionary 风格无框纯阅读纸面（仅切入新词时触发一次轻柔入场，避免点击按钮时重复闪烁）
    const isFreshEntry = lastAnimatedEntryId !== entry.id;
    lastAnimatedEntryId = entry.id;
    const reading = el(
      'div',
      isFreshEntry
        ? 'ciyu-surface ciyu-result-reading ciyu-result-reading--apple-paper ciyu-result-reading--entering'
        : 'ciyu-surface ciyu-result-reading ciyu-result-reading--apple-paper'
    );
    const isSentenceCard = entry.kind === 'sentence';
    const fullMeaningZh = entry.senses.map((s) => s.meaningZh).filter(Boolean).join('\n');
    const bilingualRows =
      isSentenceCard && !editing ? parseBilingualLineRows(entry.term, fullMeaningZh) : null;

    // 头部：原词/双语对照标题、音标、词性 + 朗读/复制/编辑按钮
    const header = el('header', 'ciyu-word-header');
    const titleWrap = el('div', 'ciyu-word-title-wrap');

    const headwordRow = el('div', 'ciyu-headword-row');
    const headword = el(
      'h3',
      bilingualRows
        ? 'ciyu-headword ciyu-headword--bilingual-title'
        : isSentenceCard
        ? 'ciyu-headword ciyu-headword--sentence'
        : 'ciyu-headword'
    );
    const isMultiWordHead = /\s/u.test(entry.term.trim()) && /[A-Za-z]/u.test(entry.term);
    if (bilingualRows) {
      headword.textContent = `双语对照 · ${bilingualRows.length} 项`;
    } else if ((isSentenceCard || isMultiWordHead) && callbacks.onPeekWord) {
      appendPeekableText(headword, entry.term);
    } else {
      headword.textContent = entry.term;
    }
    headwordRow.appendChild(headword);
    if (!isSentenceCard && !bilingualRows && entry.nounCountability) {
      headwordRow.appendChild(
        buildCountabilityBadge(entry.nounCountability, () => openCountabilityPopover(), entry.term)
      );
    }
    titleWrap.appendChild(headwordRow);

    const metaRow = el('div', 'ciyu-phonetic-row');
    const speakBtn = speechButton(entry.term, Boolean(isSpeaking), () => callbacks.onSpeak?.(entry));
    liveSpeakBtn = speakBtn;
    metaRow.appendChild(speakBtn);
    const isMultiWordEn = entry.kind !== 'word' && /\s/u.test(entry.term.trim()) && /[A-Za-z]/u.test(entry.term);
    const sensesHavePos = entry.senses.some((s) => Boolean(s.partOfSpeech));
    const showHeaderPos = !sensesHavePos && entry.partsOfSpeech.length > 0;
    const hasPhonetics = !isMultiWordEn && Boolean(entry.phonetic || entry.phoneticUs || entry.phoneticUk);
    if (hasPhonetics || showHeaderPos) {
      const appendPhonetic = (raw: string, prefix = '') => {
        const formatted = formatPhonetic(raw);
        if (!formatted) return;
        const btn = el('button', 'ciyu-phonetic', prefix ? `${prefix} ${formatted}` : formatted);
        btn.type = 'button';
        btn.title = `点击朗读「${entry.term}」`;
        btn.setAttribute('aria-label', `朗读 ${entry.term}`);
        btn.addEventListener('click', () => callbacks.onSpeak?.(entry));
        metaRow.appendChild(btn);
      };
      if (!isMultiWordEn) {
        if (entry.phonetic) appendPhonetic(entry.phonetic);
        if (entry.phoneticUs) appendPhonetic(entry.phoneticUs, '美');
        if (entry.phoneticUk) appendPhonetic(entry.phoneticUk, '英');
      }
      if (showHeaderPos) {
        for (const pos of entry.partsOfSpeech) {
          metaRow.appendChild(el('span', 'ciyu-pos-tag', isMultiWordEn ? 'phr.' : pos));
        }
      }
    }

    const tools = el('div', 'ciyu-card-tools');
    tools.setAttribute('role', 'group');

    const selectedMorphemeIds = (entry.morphemeAssist?.items ?? [])
      .filter((item) => item.selected)
      .map((item) => `m:${item.id}`);
    const selectedCountabilityIds = (entry.nounCountability?.scenarios ?? [])
      .filter((s) => s.selected)
      .map((s) => `c:${s.id}`);
    const selectedAddonIds = [...selectedMorphemeIds, ...selectedCountabilityIds];
    const selectedAddonCount = selectedAddonIds.length;
    const currentAddonSig = selectedAddonIds.join(',');
    const archivedToday = Boolean(
      entry.savedToday || entry.archivedMatch?.isToday || optimisticArchivedId === entry.id
    );
    const effectiveSavedSig =
      optimisticArchivedId === entry.id
        ? (optimisticArchivedSig ?? '')
        : (entry.savedArchiveSig ?? '');
    const hasPendingUpdates =
      archivedToday &&
      selectedAddonCount > 0 &&
      effectiveSavedSig !== currentAddonSig;


    if (fullMeaningZh) {
      const copyBtn = el(
        'button',
        copiedFeedback ? 'ciyu-icon-btn ciyu-icon-btn--active ciyu-touch-secondary-btn' : 'ciyu-icon-btn ciyu-touch-secondary-btn'
      );
      copyBtn.type = 'button';
      const syncCopyBtnDom = (active: boolean) => {
        copyBtn.classList.toggle('ciyu-icon-btn--active', active);
        copyBtn.title = active ? '已复制译文' : '复制中文译文';
        copyBtn.setAttribute('aria-label', active ? '已复制译文' : '复制中文译文');
        copyBtn.replaceChildren(createIcon(active ? 'check' : 'copy', 'sm'));
      };
      syncCopyBtnDom(copiedFeedback);
      copyBtn.addEventListener('click', () => {
        try {
          void navigator.clipboard?.writeText(fullMeaningZh);
        } catch {
          // 忽略无剪贴板权限环境
        }
        copiedFeedback = true;
        // 方案 3：局部精准更新按钮图标，零整卡推倒重画
        syncCopyBtnDom(true);
        if (copiedTimer !== null) window.clearTimeout(copiedTimer);
        copiedTimer = window.setTimeout(() => {
          copiedFeedback = false;
          copiedTimer = null;
          syncCopyBtnDom(false);
        }, 1400);
      });
      tools.appendChild(copyBtn);
    }

    const moreBtn = el(
      'button',
      editing ? 'ciyu-icon-btn ciyu-icon-btn--active' : 'ciyu-icon-btn'
    );
    moreBtn.type = 'button';
    moreBtn.title = '更多词条操作（编辑 · AI 解析 · 外部词典）';
    moreBtn.setAttribute('aria-label', '更多词条操作');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.appendChild(createIcon('more-horizontal', 'sm'));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menuItems: AppleMenuItem[] = [];
      if (fullMeaningZh) {
        menuItems.push({
          label: '复制中文译文',
          subtitle: '将完整释义复制到剪贴板',
          icon: 'copy',
          onSelect: () => {
            try {
              void navigator.clipboard?.writeText(fullMeaningZh);
            } catch {
              // 忽略无剪贴板权限环境
            }
            showCiyuToast('已复制中文译文', { tone: 'success', duration: 1800 });
          },
        });
      }
      menuItems.push({
        label: editing ? '退出编辑模式' : '编辑释义与笔记',
        subtitle: isSentenceCard ? '自定义中文译文或批注' : '修改释义、词根词缀或派生词',
        icon: 'pencil',
        checked: editing,
        onSelect: () => {
          editing = !editing;
          render();
          root.querySelector<HTMLElement>(editing ? 'textarea' : '[aria-label="更多词条操作"]')?.focus();
        },
      });

      if (!isSentenceCard && callbacks.onEditEntry && !editing) {
        menuItems.push({
          label: '补充词根与派生词',
          subtitle: '手动记录词根拆解与同源词',
          icon: 'plus',
          onSelect: () => {
            editing = true;
            render();
            root.querySelector<HTMLInputElement>('input[placeholder*="词根"], input[placeholder*="re-"]')?.focus();
          },
        });
      }

      if (callbacks.onEnrich && entry.lookupProvider && entry.lookupProvider !== '本地 AI' && !entry.lookupProvider.includes('生成中')) {
        menuItems.push({
          label: 'AI 深度补充解析',
          subtitle: '调用当前模型生成语境释义、搭配与词根',
          icon: 'sparkles',
          onSelect: () => callbacks.onEnrich?.(entry),
        });
      }

      if (!isSentenceCard && entry.wordWiseActive && callbacks.onMarkWordWiseKnown) {
        menuItems.push({
          label: '我已认识 · 伴读不再标',
          subtitle: '立即移除阅读视图中的行间中文注释',
          icon: 'check',
          onSelect: () => callbacks.onMarkWordWiseKnown?.(entry.term),
        });
      }

      if (callbacks.onInsertToNote || callbacks.onOpenTargetNote || callbacks.onAddToVocabulary) {
        menuItems.push({ type: 'separator' });
        if (callbacks.onInsertToNote) {
          const targetDisplay = targetNotePath
            ? targetNotePath.split('/').pop()?.replace(/\.md$/i, '') || targetNotePath
            : '选择笔记';
          menuItems.push({
            label: targetNotePath ? `写入笔记 · ${targetDisplay}` : '写入到指定笔记',
            subtitle: targetNotePath || '选择要插入释义的 Obsidian 笔记',
            icon: 'file-plus',
            onSelect: () => callbacks.onInsertToNote?.(entry, targetNotePath),
          });
        }
        if (callbacks.onOpenTargetNote && targetNotePath) {
          menuItems.push({
            label: '更换插入目标笔记',
            subtitle: targetNotePath,
            icon: 'file-text',
            onSelect: () => callbacks.onOpenTargetNote?.(targetNotePath),
          });
        }
        if (callbacks.onAddToVocabulary) {
          menuItems.push({
            label: entry.inVocabulary ? '已在生词本中' : '仅加入生词本复习',
            subtitle: '不写入今日归档，单独加入 FSRS 间隔复习',
            icon: entry.inVocabulary ? 'bookmark-check' : 'bookmark',
            checked: Boolean(entry.inVocabulary),
            onSelect: () => {
              const entryId = entry.id;
              const seq = ++optimisticVocabSeq;
              optimisticVocabId = entryId;
              prevInVocabulary = true;
              render();
              playTactileTick('archive');
              const rollbackVocab = () => {
                if (seq !== optimisticVocabSeq) return;
                if (optimisticVocabId === entryId) optimisticVocabId = null;
                if (props.entry.id === entryId) {
                  prevInVocabulary = Boolean(props.entry.inVocabulary);
                  render();
                }
              };
              try {
                const res = callbacks.onAddToVocabulary?.(entry);
                if (res === false) {
                  rollbackVocab();
                } else if (res && typeof (res as Promise<unknown>).then === 'function') {
                  void Promise.resolve(res).then(
                    (ok) => {
                      if (ok === false) rollbackVocab();
                    },
                    () => rollbackVocab()
                  );
                }
              } catch {
                rollbackVocab();
              }
            },
          });
        }
      }

      if (callbacks.onNativeLookup) {
        menuItems.push({ type: 'separator' });
        const nativeList: Array<{ id: 'youdao' | 'easydict' | 'apple'; label: string; sub: string }> = [
          { id: 'youdao', label: '有道桌面', sub: '在有道词典中查该词' },
          { id: 'easydict', label: 'Easydict', sub: '在 Easydict 中查该词' },
          { id: 'apple', label: '系统词典', sub: '调用 macOS 原生词典' },
        ];
        for (const item of nativeList) {
          menuItems.push({
            label: item.label,
            subtitle: item.sub,
            icon: 'external-link',
            onSelect: () => callbacks.onNativeLookup?.(entry.term, item.id),
          });
        }
      }

      toggleAppleMenu(moreBtn, menuItems, { align: 'right', minWidth: 224, ariaLabel: '词条更多操作' });
    });
    const inVocabVisual = Boolean(entry.inVocabulary || optimisticVocabId === entry.id);
    const justVocabPop = !isFreshEntry && inVocabVisual && !prevInVocabulary;
    prevInVocabulary = inVocabVisual;

    const vocabIconBtn = el(
      'button',
      inVocabVisual
        ? justVocabPop
          ? 'ciyu-icon-btn ciyu-icon-btn--accent ciyu-motion-confirm-pop ciyu-touch-secondary-btn'
          : 'ciyu-icon-btn ciyu-icon-btn--accent ciyu-touch-secondary-btn'
        : 'ciyu-icon-btn ciyu-touch-secondary-btn'
    );
    vocabIconBtn.type = 'button';
    vocabIconBtn.disabled = inVocabVisual;
    vocabIconBtn.setAttribute('aria-pressed', String(inVocabVisual));
    vocabIconBtn.setAttribute('aria-label', inVocabVisual ? '已在生词本中' : '加入生词本');
    vocabIconBtn.title = inVocabVisual ? '已在生词本中（参与 FSRS 间隔复习）' : '单独加入生词本复习';
    vocabIconBtn.appendChild(createIcon(inVocabVisual ? 'bookmark-check' : 'bookmark', 'sm'));
    vocabIconBtn.addEventListener('click', () => {
      if (vocabIconBtn.disabled) return;
      const entryId = entry.id;
      const seq = ++optimisticVocabSeq;
      optimisticVocabId = entryId;
      prevInVocabulary = true;
      // 乐观原地微修补：0ms 立即点亮图标与微弹动效，零整卡推倒重画；若保存失败/返回 false 自动回滚
      vocabIconBtn.disabled = true;
      vocabIconBtn.className = 'ciyu-icon-btn ciyu-icon-btn--accent ciyu-motion-confirm-pop ciyu-touch-secondary-btn';
      vocabIconBtn.setAttribute('aria-pressed', 'true');
      vocabIconBtn.setAttribute('aria-label', '已在生词本中');
      vocabIconBtn.title = '已在生词本中（参与 FSRS 间隔复习）';
      vocabIconBtn.replaceChildren(createIcon('bookmark-check', 'sm'));
      playTactileTick('archive');
      const rollbackVocab = () => {
        if (seq !== optimisticVocabSeq) return;
        if (optimisticVocabId === entryId) optimisticVocabId = null;
        if (props.entry.id === entryId) {
          prevInVocabulary = Boolean(props.entry.inVocabulary);
          render();
        }
      };
      try {
        const res = callbacks.onAddToVocabulary?.(entry);
        if (res === false) {
          rollbackVocab();
        } else if (res && typeof (res as Promise<unknown>).then === 'function') {
          void Promise.resolve(res).then(
            (ok) => {
              if (ok === false) rollbackVocab();
            },
            () => rollbackVocab()
          );
        }
      } catch {
        rollbackVocab();
      }
    });

    const archivedDone = archivedToday && !hasPendingUpdates;
    const justArchivedPop = !isFreshEntry && archivedDone && !prevArchivedToday;
    prevArchivedToday = archivedDone;

    const archiveLabel = hasPendingUpdates
      ? `更新 +${selectedAddonCount}`
      : archivedDone
      ? '已归档'
      : selectedAddonCount > 0
      ? `归档 +${selectedAddonCount}`
      : '归档今日';
    const headArchiveBtn = el(
      'button',
      archivedDone
        ? justArchivedPop
          ? 'ciyu-head-archive-btn ciyu-head-archive-btn--saved ciyu-motion-confirm-pop'
          : 'ciyu-head-archive-btn ciyu-head-archive-btn--saved'
        : 'ciyu-head-archive-btn'
    );
    headArchiveBtn.type = 'button';
    headArchiveBtn.disabled = archivedDone;
    headArchiveBtn.setAttribute('aria-pressed', String(archivedDone));
    headArchiveBtn.title = archivedDone
      ? '已写入今日归档（勾选词根或可数性模块后可点击更新）'
      : '写入今日归档（默认同步加入生词本间隔复习）';
    headArchiveBtn.append(
      createIcon(archivedDone ? 'calendar-check' : 'calendar-plus', 'sm'),
      el('span', undefined, archiveLabel)
    );
    headArchiveBtn.addEventListener('click', () => {
      if (headArchiveBtn.disabled) return;
      const entryId = entry.id;
      const clickedSig = currentAddonSig;
      const seq = ++optimisticArchiveSeq;
      optimisticArchivedId = entryId;
      optimisticArchivedSig = clickedSig;
      prevArchivedToday = true;
      // 乐观原地微修补：0ms 立即反馈「已归档」；若保存失败/返回 false 自动回滚，且记录已提交扩展签名以便新勾选立即切「更新 +N」
      headArchiveBtn.disabled = true;
      headArchiveBtn.className = 'ciyu-head-archive-btn ciyu-head-archive-btn--saved ciyu-motion-confirm-pop';
      headArchiveBtn.setAttribute('aria-pressed', 'true');
      headArchiveBtn.title = '已写入今日归档（勾选词根或可数性模块后可点击更新）';
      headArchiveBtn.replaceChildren(createIcon('calendar-check', 'sm'), el('span', undefined, '已归档'));
      playTactileTick('archive');
      const rollbackArchive = () => {
        if (seq !== optimisticArchiveSeq) return;
        if (optimisticArchivedId === entryId) {
          optimisticArchivedId = null;
          optimisticArchivedSig = null;
        }
        if (props.entry.id === entryId) {
          prevArchivedToday = Boolean(props.entry.savedToday || props.entry.archivedMatch?.isToday);
          render();
        }
      };
      try {
        const res = callbacks.onSaveToToday?.(entry);
        if (res === false) {
          rollbackArchive();
        } else if (res && typeof (res as Promise<unknown>).then === 'function') {
          void Promise.resolve(res).then(
            (ok) => {
              if (ok === false) rollbackArchive();
            },
            () => rollbackArchive()
          );
        }
      } catch {
        rollbackArchive();
      }
    });

    tools.append(vocabIconBtn, moreBtn);

    metaRow.appendChild(tools);
    header.append(titleWrap, metaRow);
    reading.appendChild(header);
    // Keep word frequency independent of wrapped US/UK pronunciations.
    const wm = !isSentenceCard && !bilingualRows ? entry.wordMeta : null;
    const hasWordMeta = Boolean(wm && (wm.collinsStar > 0 || (wm.examTags && wm.examTags.length > 0)));
    if (hasWordMeta && wm) {
      const metaInline = el('span', 'ciyu-word-meta-strip ciyu-word-meta-strip--inline');
      if (wm.collinsStar > 0) {
        const stars = el(
          'span',
          'ciyu-word-meta-stars',
          '★'.repeat(wm.collinsStar) + '☆'.repeat(5 - wm.collinsStar)
        );
        stars.title = `柯林斯星级 ${wm.collinsStar} / 5${wm.freqRank ? ` · 词频第 ${wm.freqRank.toLocaleString('zh-CN')} 位` : ''}`;
        metaInline.appendChild(stars);
      }
      if (wm.examTags && wm.examTags.length > 0) {
        const tagsText = wm.examTags.slice(0, 4).join(' · ');
        metaInline.appendChild(el('span', 'ciyu-word-meta-exams', tagsText));
      }
      header.appendChild(metaInline);
    }
    if (entry.examSourceLabel) {
      const examTag = el('div', 'ciyu-exam-source-pill');
      examTag.append(createIcon('book-open', 'sm'), el('span', undefined, `真题原句 · ${entry.examSourceLabel}`));
      reading.appendChild(examTag);
    }

    // 「熟词遭遇战」跨场景个人记忆回响（曾收入生词本或跨笔记重复遇见时的温和锚点）
    if (!isSentenceCard && !bilingualRows && entry.memoryEcho) {
      const echo = entry.memoryEcho;
      const echoParts: string[] = [`第 ${echo.encounterCount} 次遇见`];
      if (typeof echo.lastReviewedDaysAgo === 'number') {
        echoParts.push(
          echo.lastReviewedDaysAgo === 0 ? '今日刚复习过' : `上次复习于 ${echo.lastReviewedDaysAgo} 天前`
        );
      } else if (echo.reviewReps && echo.reviewReps > 0) {
        echoParts.push(`已复习 ${echo.reviewReps} 次`);
      }
      if (echo.lastSource) echoParts.push(`曾见于 ${echo.lastSource}`);
      if (echo.lapses && echo.lapses > 0) echoParts.push(`曾遗忘 ${echo.lapses} 次`);
      const echoBar = el('div', 'ciyu-memory-echo-bar');
      echoBar.append(createIcon('sparkles', 'sm'), el('span', undefined, echoParts.join(' · ')));
      reading.appendChild(echoBar);
    }

    // 历史 / 今日归档查重提示条 + 一键跳转已有词块按钮
    if (entry.archivedMatch) {
      const match = entry.archivedMatch;
      const dupBanner = el(
        'div',
        match.isToday
          ? 'ciyu-archive-dup-banner ciyu-archive-dup-banner--today'
          : 'ciyu-archive-dup-banner'
      );
      const dupLeft = el('div', 'ciyu-archive-dup-text');
      dupLeft.append(
        createIcon(match.isToday ? 'calendar-check' : 'alert-circle', 'sm'),
        el(
          'span',
          undefined,
          match.isToday
            ? `今日归档中已有该词块（${match.date}）`
            : `此前已归档于 ${match.date}`
        )
      );
      const jumpBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
      jumpBtn.type = 'button';
      jumpBtn.title = `跳转到 ${match.notePath} 中的「${match.term}」词块`;
      jumpBtn.append(
        el('span', undefined, '跳转到已有词块'),
        createIcon('arrow-up-right', 'sm')
      );
      jumpBtn.addEventListener('click', () => callbacks.onOpenArchiveMatch?.(match));
      dupBanner.append(dupLeft, jumpBtn);
      reading.appendChild(dupBanner);
    }

    const openDerivativesEditor = () => {
      editing = true;
      render();
      const targetInput = root.querySelector<HTMLElement>('[data-ciyu-field="derivatives"]');
      targetInput?.focus();
      targetInput?.scrollIntoView?.({ block: 'nearest' });
    };

    let heroEncounterRenderedSource = false;

    // 内联编辑模式
    if (editing) {
      const form = el('form', 'ciyu-inline-editor');

      const meaningField = el('div', 'ciyu-field');
      const meaningLabel = el('label', undefined, '中文释义（每行一条）');
      const meaningInput = el('textarea', 'ciyu-textarea');
      meaningInput.rows = 3;
      meaningInput.required = true;
      meaningInput.value = entry.senses
        .map((s) => s.meaningZh)
        .join('\n');
      meaningField.append(meaningLabel, meaningInput);

      const rootsField = el('div', 'ciyu-field');
      const rootsLabel = el('label', undefined, '词根词缀 / 词尾（多项用分号分隔）');
      const rootsInput = el('input', 'ciyu-input');
      rootsInput.type = 'text';
      rootsInput.dataset.ciyuField = 'roots';
      rootsInput.placeholder = '例如：re-（回）+ sil-（跳）+ -ience（名词后缀）';
      rootsInput.value = entry.etymology?.explanation ?? '';
      rootsField.append(rootsLabel, rootsInput);

      const derivField = el('div', 'ciyu-field');
      const derivLabel = el('label', undefined, '派生词（多项用分号分隔）');
      const derivInput = el('input', 'ciyu-input');
      derivInput.type = 'text';
      derivInput.dataset.ciyuField = 'derivatives';
      derivInput.placeholder = '例如：articulation — 清晰发音；inarticulate — 口齿不清的';
      derivInput.value = entry.derivatives
        .map((d) => (d.meaningZh ? `${d.word} — ${d.meaningZh}` : d.word))
        .join('；');
      derivField.append(derivLabel, derivInput);

      const sourceField = el('div', 'ciyu-field');
      const sourceLabel = el('label', undefined, '来源句');
      const sourceInput = el('textarea', 'ciyu-textarea');
      sourceInput.rows = 2;
      sourceInput.value = entry.sourceSentence ?? '';
      sourceField.append(sourceLabel, sourceInput);

      const noteField = el('div', 'ciyu-field');
      const noteLabel = el('label', undefined, '个人备注');
      const noteInput = el('input', 'ciyu-input');
      noteInput.type = 'text';
      noteInput.placeholder = '例如：在设计文章中常与 materiality 并列出现';
      noteInput.value = entry.note ?? '';
      noteField.append(noteLabel, noteInput);

      const actions = el('div', 'ciyu-form-actions');
      const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        editing = false;
        render();
      });

      const saveBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '保存修改');
      saveBtn.type = 'submit';
      actions.append(cancelBtn, saveBtn);
      if (callbacks.onEditAll) {
        const allBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '编辑全部字段');
        allBtn.type = 'button';
        allBtn.addEventListener('click', () => callbacks.onEditAll?.(entry));
        actions.insertBefore(allBtn, saveBtn);
      }

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!meaningInput.value.trim()) return;
        editing = false;
        const splitList = (raw: string) =>
          raw
            .split(/[；;\n\r]+/u)
            .map((v) => v.trim())
            .filter(Boolean);
        const nextRoots = splitList(rootsInput.value);
        const nextDerivs = splitList(derivInput.value);
        callbacks.onEditEntry?.(entry.id, {
          meaningSummary: meaningInput.value.trim(),
          sourceSentence: sourceInput.value.trim(),
          note: noteInput.value.trim(),
          roots: nextRoots,
          derivatives: nextDerivs,
        });
        render();
      });

      form.append(meaningField, rootsField, derivField, sourceField, noteField, actions);
      reading.appendChild(form);
    } else if (bilingualRows) {
      // 多行选项 / 段落：逐行双语对照排版（英文在上、译文紧跟在下，无需上下回找）
      const pairList = el('div', 'ciyu-bilingual-lines');
      for (const row of bilingualRows) {
        const item = el('div', 'ciyu-bilingual-row');
        if (row.badge) {
          item.appendChild(el('span', 'ciyu-opt-badge', row.badge));
        }
        const body = el('div', 'ciyu-bilingual-body');
        const enLineEl = el('div', 'ciyu-bilingual-en');
        appendPeekableText(enLineEl, row.en);
        body.appendChild(enLineEl);
        body.appendChild(
          el(
            'div',
            row.zh ? 'ciyu-bilingual-zh' : 'ciyu-bilingual-zh ciyu-bilingual-zh--pending',
            row.zh || '翻译中…'
          )
        );
        item.appendChild(body);
        pairList.appendChild(item);
      }
      reading.appendChild(pairList);

      if (entry.note) {
        const noteBox = el('div', 'ciyu-etymology-box');
        noteBox.appendChild(el('span', 'ciyu-section-label', '备注 · '));
        noteBox.appendChild(document.createTextNode(entry.note));
        reading.appendChild(noteBox);
      }
    } else {
      // 中文释义列表
      const classifyPos = (rawPos: string): string => {
        const p = rawPos.trim().toLowerCase().replace(/\.$/, '');
        if (p === 'n' || p === 'noun' || p.startsWith('n/')) return 'noun';
        if (p === 'v' || p === 'vt' || p === 'vi' || p === 'verb' || p.startsWith('v/')) return 'verb';
        if (p === 'adj' || p === 'a' || p === 'adjective') return 'adj';
        if (p === 'adv' || p === 'adverb') return 'adv';
        if (p === 'prep' || p === 'conj' || p === 'pron' || p === 'art' || p === 'int' || p === 'num') return 'func';
        return 'other';
      };
      const stripLeadingPos = (meaning: string, pos?: string): string => {
        const text = (meaning ?? '').trim();
        if (!text || !pos) return text;
        const stripped = text.replace(
          /^(?:(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|phr|aux|modal|n|v|a)\.?\s*(?:[/&]\s*(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|phr|n|v|a)\.?)?\s+)+/iu,
          ''
        ).trim();
        return stripped || text;
      };
      const senseList = el('ul', 'ciyu-sense-list');
      for (const sense of entry.senses) {
        const li = el(
          'li',
          sense.isContextMatch
            ? 'ciyu-sense-item ciyu-sense-item--context'
            : 'ciyu-sense-item'
        );
        if (sense.isContextMatch) {
          const ctxTag = el('span', 'ciyu-context-sense-badge', '本句义');
          if (sense.contextReason) ctxTag.title = sense.contextReason;
          li.appendChild(ctxTag);
        }
        if (sense.partOfSpeech) {
          const posEl = el('span', 'ciyu-sense-pos', sense.partOfSpeech);
          posEl.dataset.pos = classifyPos(sense.partOfSpeech);
          li.appendChild(posEl);
        }
        const cleanMeaning = sense.partOfSpeech
          ? stripLeadingPos(sense.meaningZh, sense.partOfSpeech)
          : sense.meaningZh;
        const meaningSpan = el('span', 'ciyu-sense-meaning-text');
        // Only break explicitly tagged noun senses. Preserve ordinary punctuation and examples.
        const tagged = /[（(](?:un|cn)[）)]/iu;
        const parts = !isSentenceCard && tagged.test(cleanMeaning) ? cleanMeaning.split(/[；;]\s*/u) : [];
        if (parts.length > 1 && parts.every(part => tagged.test(part))) {
          parts.forEach((part, index) => {
            if (index) meaningSpan.appendChild(el('br'));
            for (const token of part.split(/([（(](?:un|cn)[）)])/iu)) {
              if (tagged.test(token)) meaningSpan.appendChild(el('i', undefined, token));
              else if (token) meaningSpan.append(token);
            }
          });
        } else {
          meaningSpan.textContent = cleanMeaning;
        }
        li.appendChild(meaningSpan);
        if (sense.isContextMatch && sense.contextReason) {
          li.appendChild(el('span', 'ciyu-context-sense-reason', sense.contextReason));
        }
        senseList.appendChild(li);
      }
      // 预测试盲猜磨砂条（Laufer & Hulstijn 2001 / Kornell & Bjork 2009）
      if (entry.pretestBlurGloss && pretestRevealedEntryId !== entry.id && !isSentenceCard) {
        const pretestWrap = el('div', 'ciyu-pretest-wrap');
        senseList.classList.add('ciyu-sense-list--veiled');
        const veilBtn = el('button', 'ciyu-pretest-veil');
        veilBtn.type = 'button';
        veilBtn.title = '先花 1 秒回想释义，点按或按 Space 立即揭晓';
        veilBtn.append(
          createIcon('eye', 'sm'),
          el('span', undefined, '先回想 1 秒 · 点按揭晓释义')
        );
        const revealPretest = () => {
          pretestRevealedEntryId = entry.id;
          render();
        };
        veilBtn.addEventListener('click', revealPretest);
        veilBtn.addEventListener('keydown', (ev) => {
          if (ev.code === 'Space' || ev.key === ' ' || ev.key === 'Enter') {
            ev.preventDefault();
            revealPretest();
          }
        });
        pretestWrap.append(senseList, veilBtn);
        reading.appendChild(pretestWrap);
      } else {
        reading.appendChild(senseList);
      }

      // Round 2 护城河：将「你的真实笔记 / 真题原句遭遇」升为一等公民，紧贴释义下方呈现并整合原声例句，彻底消灭下方重复来源句
      if (!isSentenceCard && !bilingualRows) {
        const encWithSentence = (entry.encounters ?? []).find((e) => Boolean(e.sentence && e.sentence.trim()));
        const heroSentence = (entry.sourceSentence || encWithSentence?.sentence || '').trim();
        const heroSourcePath = entry.sourceNotePath || encWithSentence?.source || (entry.encounters?.[0]?.source ?? '');
        const heroSourceTitle =
          entry.examSourceLabel ||
          encWithSentence?.noteTitle ||
          (heroSourcePath ? heroSourcePath.split('/').pop()?.replace(/\.md$/iu, '') || heroSourcePath : '');
        if (heroSentence) {
          if (entry.sourceSentence && heroSentence === entry.sourceSentence.trim()) {
            heroEncounterRenderedSource = true;
          }
          const heroEnc = el('section', 'ciyu-hero-encounter');
          const encHead = el('div', 'ciyu-hero-encounter-head');
          const encLabel = el('span', 'ciyu-hero-encounter-label');
          const totalEnc = (entry.encounters?.length ?? 0) + (entry.sourceSentence ? 1 : 0);
          if (heroSourceTitle) encLabel.title = heroSourceTitle;
          encLabel.append(
            createIcon('book-open', 'sm'),
            el(
              'span',
              undefined,
              heroSourceTitle
                ? `${studySourceLabel(heroSourceTitle)}${totalEnc > 1 ? ` · 共 ${totalEnc} 处` : ''}`
                : '你的真实语境原句'
            )
          );
          encHead.appendChild(encLabel);
          const encTools = el('div', 'ciyu-hero-encounter-tools');
          if (entry.audioClip && callbacks.onPlayAudioClip) {
            const clipBtn = el(
              'button',
              entry.isPlayingAudioClip
                ? 'ciyu-audio-clip-pill ciyu-audio-clip-pill--playing'
                : 'ciyu-audio-clip-pill'
            );
            clipBtn.type = 'button';
            clipBtn.title = entry.audioClip.paperTitle
              ? `播放真题原声片段 · ${entry.audioClip.paperTitle}`
              : '播放真题原声例句片段';
            clipBtn.append(
              createIcon(entry.isPlayingAudioClip ? 'volume-2' : 'play', 'sm'),
              el('span', undefined, entry.isPlayingAudioClip ? '原声中' : '原声')
            );
            clipBtn.addEventListener('click', () => callbacks.onPlayAudioClip?.(entry.audioClip!));
            encTools.appendChild(clipBtn);
          }
          if (heroSourcePath && callbacks.onOpenSourceNote) {
            const jumpNoteBtn = el('button', 'ciyu-hero-encounter-jump', '打开原笔记 ↗');
            jumpNoteBtn.type = 'button';
            jumpNoteBtn.title = `跳转到 ${heroSourcePath}`;
            jumpNoteBtn.addEventListener('click', () => callbacks.onOpenSourceNote?.(heroSourcePath));
            encTools.appendChild(jumpNoteBtn);
          }
          if (encTools.childElementCount > 0) encHead.appendChild(encTools);
          const quoteEl = el('p', 'ciyu-hero-encounter-quote');
          appendPeekableText(quoteEl, heroSentence, entry.term);
          heroEnc.append(encHead, quoteEl);
          reading.appendChild(heroEnc);
        }
      }

      // Highlight #4：高频易混词 3 秒辨析卡（100% 离线，四六级/考研精准避坑）
      if (!isSentenceCard && !bilingualRows && entry.confusableGroup && entry.confusableGroup.items.length >= 2) {
        const cg = entry.confusableGroup;
        const confBox = el('section', 'ciyu-confusable-card');
        const confHead = el('div', 'ciyu-confusable-head');
        confHead.append(
          createIcon('sparkles', 'sm'),
          el('strong', 'ciyu-confusable-title', `易混词 3 秒辨析 · ${cg.title}`)
        );
        confBox.appendChild(confHead);

        const confList = el('div', 'ciyu-confusable-list');
        const jumpHandler = callbacks.onJumpWord ?? callbacks.onJumpMindMapWord;
        for (const item of cg.items) {
          const isCurrent = item.word.toLowerCase() === cg.matchedWord.toLowerCase();
          const rowEl = el(
            isCurrent || !jumpHandler ? 'div' : 'button',
            isCurrent ? 'ciyu-confusable-row ciyu-confusable-row--current' : 'ciyu-confusable-row'
          );
          if (rowEl.tagName === 'BUTTON') {
            (rowEl as HTMLButtonElement).type = 'button';
            rowEl.title = `点击对比查词「${item.word}」`;
            rowEl.addEventListener('click', () => jumpHandler?.(item.word));
          }
          const left = el('div', 'ciyu-confusable-main');
          left.append(
            el('strong', 'ciyu-confusable-word', item.word),
            el('span', 'ciyu-confusable-pos', item.pos),
            el('span', 'ciyu-confusable-gloss', item.gloss)
          );
          rowEl.append(left, el('span', 'ciyu-confusable-clue', item.clue));
          confList.appendChild(rowEl);
        }
        confBox.append(confList, el('p', 'ciyu-confusable-tip', cg.tip));
        reading.appendChild(confBox);
      }

      // 个人备注（若有）
      if (entry.note) {
        const noteBox = el('div', 'ciyu-etymology-box');
        noteBox.appendChild(el('span', 'ciyu-section-label', '备注 · '));
        noteBox.appendChild(document.createTextNode(entry.note));
        reading.appendChild(noteBox);
      }
    }

    // 来源句（仅在整句/双语卡或上方未展示同一原句时渲染，彻底避免同屏双份来源句）
    if (entry.sourceSentence && !heroEncounterRenderedSource) {
      const sourceBox = el('section', 'ciyu-source-box');

      const sourceTop = el('div', 'ciyu-target-file');
      const label = el('span', 'ciyu-section-label');
      label.appendChild(createIcon('file-text', 'sm'));
      label.appendChild(document.createTextNode('来源句'));
      sourceTop.appendChild(label);

      if (entry.audioClip && callbacks.onPlayAudioClip) {
        const clipBtn = el(
          'button',
          entry.isPlayingAudioClip
            ? 'ciyu-audio-clip-pill ciyu-audio-clip-pill--playing'
            : 'ciyu-audio-clip-pill'
        );
        clipBtn.type = 'button';
        clipBtn.title = entry.audioClip.paperTitle
          ? `播放真题原声片段 · ${entry.audioClip.paperTitle}`
          : '播放真题原声例句片段';
        clipBtn.append(
          createIcon(entry.isPlayingAudioClip ? 'volume-2' : 'play', 'sm'),
          el('span', undefined, entry.isPlayingAudioClip ? '原声中' : '原声例句')
        );
        clipBtn.addEventListener('click', () => callbacks.onPlayAudioClip?.(entry.audioClip!));
        sourceTop.appendChild(clipBtn);
      }

      if (entry.sourceNotePath) {
        const srcBtn = el('button', 'ciyu-target-file-link');
        srcBtn.type = 'button';
        srcBtn.title = `打开来源笔记：${entry.sourceNotePath}`;
        const shortSrcName = entry.sourceNotePath
          .split('/')
          .pop()
          ?.replace(/\.md$/i, '') || entry.sourceNotePath;
        srcBtn.appendChild(el('span', 'ciyu-target-file-path', shortSrcName));
        srcBtn.appendChild(createIcon('external-link', 'sm'));
        srcBtn.addEventListener('click', () =>
          callbacks.onOpenSourceNote?.(entry.sourceNotePath!)
        );
        sourceTop.appendChild(srcBtn);
      }

      const quote = el('p', 'ciyu-source-quote');
      appendPeekableText(quote, entry.sourceSentence, entry.term);
      sourceBox.append(sourceTop, quote);
      reading.appendChild(sourceBox);
    }

    // 方案 4d：长难句一键拆解（仅英文长句卡片展示，标出主干 / 从句 / 核心生词一键收词）
    const enWordCount = isSentenceCard ? (entry.term.match(/[A-Za-z][A-Za-z'-]*/gu) || []).length : 0;
    if (isSentenceCard && !editing && enWordCount >= 6) {
      const bd = entry.sentenceBreakdown;
      const bdWrap = el('section', 'ciyu-sentence-breakdown');
      if (!bd || bd.status === 'idle') {
        if (callbacks.onAnalyzeSentenceBreakdown) {
          const triggerRow = el('div', 'ciyu-breakdown-trigger-row');
          const triggerBtn = el('button', 'ciyu-breakdown-trigger-btn');
          triggerBtn.type = 'button';
          triggerBtn.append(createIcon('sparkles', 'sm'), el('span', undefined, '拆解句子结构（主干 · 从句 · 核心生词）'));
          triggerBtn.addEventListener('click', () => callbacks.onAnalyzeSentenceBreakdown?.(entry));
          triggerRow.appendChild(triggerBtn);
          bdWrap.appendChild(triggerRow);
          reading.appendChild(bdWrap);
        }
      } else if (bd.status === 'loading') {
        const loadingBox = el('div', 'ciyu-breakdown-card ciyu-breakdown-card--loading');
        loadingBox.append(el('span', 'ciyu-spinner'), el('span', undefined, '正在拆解句子主干与从句结构…'));
        bdWrap.appendChild(loadingBox);
        reading.appendChild(bdWrap);
      } else if (bd.status === 'error') {
        const errBox = el('div', 'ciyu-breakdown-card');
        errBox.appendChild(el('p', 'ciyu-toggle-desc', bd.errorMessage || '句子拆解暂时失败，请重试。'));
        if (callbacks.onAnalyzeSentenceBreakdown) {
          const retryBtn = el('button', 'ciyu-mini-btn', '重新拆解');
          retryBtn.type = 'button';
          retryBtn.addEventListener('click', () => callbacks.onAnalyzeSentenceBreakdown?.(entry));
          errBox.appendChild(retryBtn);
        }
        bdWrap.appendChild(errBox);
        reading.appendChild(bdWrap);
      } else if (bd.status === 'ready') {
        const card = el('div', 'ciyu-breakdown-card');
        const head = el('div', 'ciyu-breakdown-head');
        const title = el('span', 'ciyu-section-label');
        title.append(
          createIcon('sparkles', 'sm'),
          document.createTextNode(bd.source === 'ai' ? 'AI 长难句拆解' : '离线长难句拆解')
        );
        head.appendChild(title);
        if (callbacks.onAnalyzeSentenceBreakdown) {
          const reBtn = el('button', 'ciyu-mini-btn', '重析');
          reBtn.type = 'button';
          reBtn.addEventListener('click', () => callbacks.onAnalyzeSentenceBreakdown?.(entry));
          head.appendChild(reBtn);
        }
        card.appendChild(head);

        if (bd.trunkEn) {
          const trunk = el('div', 'ciyu-breakdown-trunk');
          trunk.appendChild(el('span', 'ciyu-breakdown-role-pill ciyu-breakdown-role-pill--trunk', '主干'));
          const trunkBody = el('div', 'ciyu-breakdown-trunk-body');
          trunkBody.appendChild(el('div', 'ciyu-breakdown-trunk-en', bd.trunkEn));
          if (bd.trunkZh) trunkBody.appendChild(el('div', 'ciyu-breakdown-trunk-zh', bd.trunkZh));
          trunk.appendChild(trunkBody);
          card.appendChild(trunk);
        }

        if (bd.clauses.length > 0) {
          const clauseList = el('div', 'ciyu-breakdown-clauses');
          for (const seg of bd.clauses) {
            const row = el('div', 'ciyu-breakdown-clause-row');
            const isTrunk = seg.role.includes('主干');
            row.appendChild(
              el(
                'span',
                isTrunk
                  ? 'ciyu-breakdown-role-pill ciyu-breakdown-role-pill--trunk'
                  : 'ciyu-breakdown-role-pill',
                seg.role
              )
            );
            const segBody = el('div', 'ciyu-breakdown-clause-body');
            segBody.appendChild(el('div', 'ciyu-breakdown-clause-en', seg.text));
            if (seg.note) segBody.appendChild(el('div', 'ciyu-breakdown-clause-note', seg.note));
            row.appendChild(segBody);
            clauseList.appendChild(row);
          }
          card.appendChild(clauseList);
        }

        if (bd.keyWords.length > 0) {
          const kwSection = el('div', 'ciyu-breakdown-keywords');
          kwSection.appendChild(el('span', 'ciyu-section-label', '核心生词（点击一键收词）'));
          const kwRow = el('div', 'ciyu-breakdown-kw-list');
          for (const kw of bd.keyWords) {
            const keyLower = kw.word.toLowerCase();
            const isCollected = Boolean(kw.inVocabulary || collectedKeywordSet.has(keyLower));
            const kwBtn = el(
              'button',
              isCollected ? 'ciyu-breakdown-kw-chip ciyu-breakdown-kw-chip--saved' : 'ciyu-breakdown-kw-chip'
            );
            kwBtn.type = 'button';
            kwBtn.title = isCollected
              ? `「${kw.word}」已在生词本，点击查看释义`
              : `一键将「${kw.word}」连同本句收进生词本`;
            kwBtn.append(
              createIcon(isCollected ? 'check' : 'plus', 'sm'),
              el('strong', undefined, kw.word),
              el('span', 'ciyu-breakdown-kw-zh', kw.meaningZh)
            );
            kwBtn.addEventListener('click', () => {
              if (isCollected) {
                callbacks.onJumpWord?.(kw.word);
                return;
              }
              collectedKeywordSet.add(keyLower);
              kwBtn.classList.add('ciyu-breakdown-kw-chip--saved');
              kwBtn.replaceChildren(
                createIcon('check', 'sm'),
                el('strong', undefined, kw.word),
                el('span', 'ciyu-breakdown-kw-zh', kw.meaningZh)
              );
              if (callbacks.onQuickCollectKeyword) {
                callbacks.onQuickCollectKeyword(kw.word, entry.term);
              } else {
                callbacks.onJumpWord?.(kw.word);
              }
            });
            kwRow.appendChild(kwBtn);
          }
          kwSection.appendChild(kwRow);
          card.appendChild(kwSection);
        }

        if (bd.grammarTip) {
          card.appendChild(el('p', 'ciyu-breakdown-tip', bd.grammarTip));
        }

        bdWrap.appendChild(card);
        reading.appendChild(bdWrap);
      }
    }

    // 方案 2：次级深度学习模块收进极简 Apple 分段标签页（释义 | 搭配例句 | 词根词网），首屏 0.5 秒一眼看清
    const examplesPane = el('div', 'ciyu-result-subpane');
    const rootsPane = el('div', 'ciyu-result-subpane');
    let examplesBadgeCount = 0;
    let rootsBadgeCount = 0;

    // 跨笔记多语境遇词轨迹（收进「搭配例句」面板）
    if (!isSentenceCard && !bilingualRows && entry.encounters && entry.encounters.length > 0) {
      const encStrip = el('div', 'ciyu-encounter-strip');
      encStrip.appendChild(
        el('span', 'ciyu-encounter-label', `库内遇见 ${entry.encounters.length + 1} 处`)
      );
      const encList = el('div', 'ciyu-encounter-links');
      const seenNotes = new Set<string>();
      for (const enc of entry.encounters.slice(0, 4)) {
        if (!enc.source || seenNotes.has(enc.source)) continue;
        seenNotes.add(enc.source);
        const title = enc.noteTitle || enc.source.split('/').pop()?.replace(/\.md$/iu, '') || enc.source;
        const btn = el('button', 'ciyu-encounter-link', title);
        btn.type = 'button';
        btn.title = enc.sentence ? `${enc.source}\n「${enc.sentence}」` : enc.source;
        btn.addEventListener('click', () => callbacks.onOpenSourceNote?.(enc.source));
        encList.appendChild(btn);
      }
      if (encList.children.length > 0) {
        encStrip.appendChild(encList);
        examplesPane.appendChild(encStrip);
        examplesBadgeCount += encList.children.length;
      }
    }

    // 熟词串记（收进「词根词网」面板）
    if (!isSentenceCard && !bilingualRows && entry.knownAnchors && entry.knownAnchors.length > 0) {
      const anchorBar = el('div', 'ciyu-known-anchors');
      anchorBar.appendChild(el('span', 'ciyu-known-anchors-label', '熟词关联'));
      const anchorLinks = el('div', 'ciyu-known-anchors-list');
      for (const anchor of entry.knownAnchors.slice(0, 5)) {
        const aBtn = el('button', 'ciyu-known-anchor-btn', anchor.word);
        aBtn.type = 'button';
        aBtn.title = `${anchor.relation} · ${anchor.meaningZh || '点击查看该熟词'}`;
        aBtn.addEventListener('click', () => callbacks.onJumpWord?.(anchor.word));
        anchorLinks.appendChild(aBtn);
      }
      anchorBar.appendChild(anchorLinks);
      rootsPane.appendChild(anchorBar);
      rootsBadgeCount += entry.knownAnchors.length;
    }

    // 词源溯源与词素积木（Apple 编辑级去套娃排版：单层边界 + 角色色点 + 发丝分隔同源词 + 引文式演变记忆）
    const etymDetail = entry.morphemeAssist?.etymology;
    const isSingleEngWord = !isSentenceCard && !bilingualRows && /^[a-zA-Z][a-zA-Z'-]{1,39}$/.test(entry.term.trim());
    if (!isSentenceCard && !bilingualRows && etymDetail && (etymDetail.morphemes.length > 0 || etymDetail.chain.length > 0 || etymDetail.memoryHook)) {
      const etymCard = el('section', 'ciyu-etym-card');

      // 1. 极简安静页头：左「词源拆解」，右「绿点 + 语源」（完整校验信息放 tooltip）
      const etymHead = el('div', 'ciyu-etym-head');
      etymHead.appendChild(el('span', 'ciyu-etym-head-title', '词源拆解'));
      const headMeta = el('span', 'ciyu-etym-head-meta');
      headMeta.title = etymDetail.guardLabel || (etymDetail.verified ? '已通过词素与实词校验' : '参考词源');
      headMeta.append(
        el('span', etymDetail.verified ? 'ciyu-etym-dot ciyu-etym-dot--ok' : 'ciyu-etym-dot ciyu-etym-dot--warn'),
        document.createTextNode(etymDetail.originLang || '英语词源')
      );
      etymHead.appendChild(headMeta);
      etymCard.appendChild(etymHead);

      // 2. 克制单色词素卡片：纯净中性底 + 5px 角色色点，仅核心词根带微淡琥珀底与同色系描边
      if (etymDetail.morphemes.length > 0) {
        const roleLabels: Record<string, string> = {
          prefix: '前缀',
          root: '核心词根',
          suffix: '后缀',
          stem: '词干',
          compound: '复合',
        };
        const strip = el('div', 'ciyu-etym-strip');
        strip.dataset.cols = String(Math.min(etymDetail.morphemes.length, 3));
        const drawer = el('div', 'ciyu-etym-drawer');
        let activeIdx = etymDetail.morphemes.findIndex((m) => m.role === 'root' && (m.cognates?.length ?? 0) > 0);
        if (activeIdx < 0) activeIdx = etymDetail.morphemes.findIndex((m) => (m.cognates?.length ?? 0) > 0);

        const brickEls: HTMLButtonElement[] = [];
        const renderCognateDrawer = (idx: number) => {
          drawer.replaceChildren();
          const m = idx >= 0 ? etymDetail.morphemes[idx] : null;
          if (!m || !m.cognates || m.cognates.length === 0) {
            drawer.hidden = true;
            return;
          }
          drawer.hidden = false;
          const dHead = el('div', 'ciyu-etym-drawer-head');
          dHead.appendChild(el('span', 'ciyu-etym-drawer-title', `同源词 · ${m.form}`));
          const unsavedCogs = m.cognates.filter((c) => !c.inVocabulary);
          if (unsavedCogs.length > 1 && callbacks.onBatchCollectCognates) {
            const batchBtn = el('button', 'ciyu-etym-text-btn', `收齐剩余 (${unsavedCogs.length})`);
            batchBtn.type = 'button';
            batchBtn.title = `将尚未收录的 ${unsavedCogs.length} 个同源词一键收入生词本`;
            batchBtn.addEventListener('click', () =>
              callbacks.onBatchCollectCognates?.(
                unsavedCogs.map((c) => ({ word: c.word, meaningZh: c.meaningZh }))
              )
            );
            dHead.appendChild(batchBtn);
          } else {
            dHead.appendChild(el('span', 'ciyu-etym-drawer-sub', '点词跳查'));
          }
          const list = el('div', 'ciyu-etym-cognate-list');
          for (const cog of m.cognates) {
            const row = el('div', 'ciyu-etym-cognate-row');
            const jumpBtn = el('button', 'ciyu-etym-cognate-jump');
            jumpBtn.type = 'button';
            jumpBtn.title = `点击查词：${cog.word}`;
            const topLine = el('span', 'ciyu-etym-cognate-top');
            topLine.appendChild(el('span', 'ciyu-etym-cognate-word', cog.word));
            if (cog.tag) {
              topLine.appendChild(el('span', 'ciyu-etym-cognate-tag', cog.tag));
            }
            jumpBtn.append(topLine, el('span', 'ciyu-etym-cognate-gloss', cog.meaningZh));
            jumpBtn.addEventListener('click', () => callbacks.onJumpWord?.(cog.word));

            // 极简圆形「+ / ✓」就地收词按钮，已收时再次点击可撤销移出生词本
            const addBtn = el(
              'button',
              cog.inVocabulary ? 'ciyu-etym-cognate-add is-saved' : 'ciyu-etym-cognate-add',
              cog.inVocabulary ? '✓' : '+'
            );
            addBtn.type = 'button';
            addBtn.setAttribute('aria-label', cog.inVocabulary ? `将 ${cog.word} 移出生词本` : `将 ${cog.word} 收入生词本`);
            addBtn.title = cog.inVocabulary ? `已在生词本中 · 点击撤回移出` : `将 ${cog.word} 直接收入生词本`;
            addBtn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              if (cog.inVocabulary) {
                callbacks.onRemoveCognate?.(cog.word);
              } else {
                callbacks.onQuickCollectCognate?.(cog.word, cog.meaningZh);
              }
            });

            row.append(jumpBtn, addBtn);
            list.appendChild(row);
          }
          drawer.append(dHead, list);
        };

        etymDetail.morphemes.forEach((m, idx) => {
          const hasCogs = Boolean(m.cognates && m.cognates.length > 0);
          const brick = el(
            'button',
            `ciyu-etym-brick ciyu-etym-brick--${m.role}${idx === activeIdx ? ' is-selected' : ''}${hasCogs ? ' has-cognates' : ''}`
          );
          brick.type = 'button';
          brick.title = hasCogs
            ? `${m.meaningZh}${m.variants?.length ? `（变体：${m.variants.join(' / ')}）` : ''} · 点击展开同源词`
            : m.meaningZh;
          const roleRow = el('div', 'ciyu-etym-brick-role');
          const roleLead = el('span', 'ciyu-etym-brick-role-lead');
          roleLead.append(
            el('span', `ciyu-etym-role-dot ciyu-etym-role-dot--${m.role}`),
            document.createTextNode(roleLabels[m.role] || '词素')
          );
          roleRow.appendChild(roleLead);
          brick.append(
            roleRow,
            el('div', 'ciyu-etym-brick-form', m.form)
          );
          // iPad 触控端同样可见的极轻音变体副标
          if (m.variants && m.variants.length > 0) {
            brick.appendChild(
              el('div', 'ciyu-etym-brick-variants', `变体 ${m.variants.slice(0, 2).join(' / ')}`)
            );
          }
          brick.appendChild(el('div', 'ciyu-etym-brick-gloss', m.meaningZh));
          brick.addEventListener('click', () => {
            if (!hasCogs) return;
            activeIdx = activeIdx === idx ? -1 : idx;
            brickEls.forEach((b, bi) => b.classList.toggle('is-selected', bi === activeIdx));
            renderCognateDrawer(activeIdx);
          });
          brickEls.push(brick);
          strip.appendChild(brick);
        });

        etymCard.appendChild(strip);
        renderCognateDrawer(activeIdx);
        etymCard.appendChild(drawer);
        rootsBadgeCount += etymDetail.morphemes.length;
      }

      // 3. 无框编辑级引文区块：左侧 2px 琥珀细竖线引出演变链 + 记忆钩子
      if (etymDetail.chain.length > 0 || etymDetail.memoryHook) {
        const originBlock = el('div', 'ciyu-etym-origin-block');
        if (etymDetail.chain.length > 0) {
          const tl = el('div', 'ciyu-etym-timeline');
          etymDetail.chain.forEach((step, idx) => {
            if (idx > 0) tl.appendChild(el('span', 'ciyu-etym-arrow', '→'));
            const chip = el('span', idx === etymDetail.chain.length - 1 ? 'ciyu-etym-tl-chip is-current' : 'ciyu-etym-tl-chip');
            const prefix = step.lang && step.lang !== '现代英语' ? `${step.lang.replace(/语$/u, '')} ` : '';
            chip.appendChild(el('span', 'ciyu-etym-tl-term', `${prefix}${step.term}`));
            if (step.glossZh && step.glossZh !== step.term) {
              chip.appendChild(el('span', 'ciyu-etym-tl-gloss', `（${step.glossZh}）`));
            }
            tl.appendChild(chip);
          });
          originBlock.appendChild(tl);
        }
        if (etymDetail.memoryHook) {
          originBlock.appendChild(el('p', 'ciyu-etym-hook', etymDetail.memoryHook));
        }
        etymCard.appendChild(originBlock);
      }

      // 4. 极简发丝底栏：纯文字操作按钮 + Etymonline ↗
      const foot = el('div', 'ciyu-etym-foot');
      const saveBar = el('div', 'ciyu-etym-save-bar');
      if (callbacks.onSaveEtymologyToNote) {
        const noteDone = etymSavedFeedback?.entryId === entry.id && etymSavedFeedback.target === 'note';
        const archDone = etymSavedFeedback?.entryId === entry.id && etymSavedFeedback.target === 'archive';
        const flashEtymSaved = (target: 'note' | 'archive') => {
          etymSavedFeedback = { entryId: entry.id, target };
          if (etymSavedTimer !== null) window.clearTimeout(etymSavedTimer);
          etymSavedTimer = window.setTimeout(() => {
            etymSavedTimer = null;
            etymSavedFeedback = null;
            render();
          }, 1800);
          render();
        };
        const saveNoteBtn = el(
          'button',
          noteDone ? 'ciyu-etym-text-btn is-done' : 'ciyu-etym-text-btn',
          noteDone ? '✓ 已写入' : '写入笔记'
        );
        saveNoteBtn.type = 'button';
        saveNoteBtn.title = '将词素拆解、演变链与记忆钩子写入目标笔记';
        saveNoteBtn.addEventListener('click', () => {
          callbacks.onSaveEtymologyToNote?.(entry, 'note');
          if (props.targetNotePath) flashEtymSaved('note');
        });
        const saveArchBtn = el(
          'button',
          archDone ? 'ciyu-etym-text-btn is-done' : 'ciyu-etym-text-btn',
          archDone ? '✓ 已存入' : '存入归档'
        );
        saveArchBtn.type = 'button';
        saveArchBtn.title = '将词素拆解、演变链与记忆钩子存入今日归档';
        saveArchBtn.addEventListener('click', () => {
          callbacks.onSaveEtymologyToNote?.(entry, 'archive');
          flashEtymSaved('archive');
        });
        saveBar.append(saveNoteBtn, saveArchBtn);
      }
      const extLink = el('a', 'ciyu-etym-ext-link', 'Etymonline ↗');
      extLink.href = `https://www.etymonline.com/word/${encodeURIComponent(etymDetail.word || entry.term)}`;
      extLink.target = '_blank';
      extLink.rel = 'noopener noreferrer';
      extLink.title = '在权威英文词源词典 Etymonline 查看完整历史考据';
      foot.append(saveBar, extLink);
      etymCard.appendChild(foot);

      rootsPane.appendChild(etymCard);
    } else if (isSingleEngWord && (!entry.morphemeAssist || entry.morphemeAssist.status !== 'loading')) {
      // 实用 4：冷门词未命中离线词根时，保留极简 Etymonline 兜底入口
      const fallbackBar = el('div', 'ciyu-etym-fallback');
      fallbackBar.appendChild(el('span', 'ciyu-etym-fallback-text', '暂未收录离线词根'));
      const extLink = el('a', 'ciyu-etym-ext-link', '在 Etymonline 查原文 ↗');
      extLink.href = `https://www.etymonline.com/word/${encodeURIComponent(entry.term.trim())}`;
      extLink.target = '_blank';
      extLink.rel = 'noopener noreferrer';
      fallbackBar.appendChild(extLink);
      rootsPane.appendChild(fallbackBar);
    }

    // 本地模型自动解析：词根词尾与派生词可勾选模块（点击勾选后一键写入目标笔记或今日归档）
    if (entry.morphemeAssist && entry.morphemeAssist.status !== 'idle') {
      const assist = entry.morphemeAssist;
      const assistBox = el('section', 'ciyu-morpheme-assist');

      const assistHead = el('div', 'ciyu-morpheme-assist-head');
      const headTitle = el('span', 'ciyu-section-label');
      headTitle.append(
        createIcon('sparkles', 'sm'),
        document.createTextNode('词根词尾与派生词模块')
      );

      const headTools = el('div', 'ciyu-archive-block-actions');
      if (assist.modelName) {
        headTools.appendChild(el('span', 'ciyu-morpheme-model-tag', assist.modelName));
      }
      if (assist.status === 'ready' && assist.items.length > 0) {
        const allSelected = assist.items.every((item) => item.selected);
        const toggleAllBtn = el(
          'button',
          'ciyu-mini-btn',
          allSelected ? '清空勾选' : '全选'
        );
        toggleAllBtn.type = 'button';
        toggleAllBtn.addEventListener('click', () =>
          callbacks.onToggleAllMorphemeModules?.(entry.id, !allSelected)
        );
        headTools.appendChild(toggleAllBtn);
      }
      if (assist.status === 'ready' || assist.status === 'error') {
        const manualAddBtn = el('button', 'ciyu-mini-btn');
        manualAddBtn.type = 'button';
        manualAddBtn.title = '手动补充或编辑词根与派生词';
        manualAddBtn.append(createIcon('plus', 'sm'), el('span', undefined, '派生词'));
        manualAddBtn.addEventListener('click', openDerivativesEditor);
        headTools.appendChild(manualAddBtn);

        const retryBtn = el('button', 'ciyu-mini-btn');
        retryBtn.type = 'button';
        retryBtn.title = '重新调用本地模型解析词根词尾与派生词';
        retryBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重析'));
        retryBtn.addEventListener('click', () => callbacks.onRetryMorphemeAssist?.(entry));
        headTools.appendChild(retryBtn);
      }
      assistHead.append(headTitle, headTools);
      assistBox.appendChild(assistHead);

      if (assist.status === 'loading') {
        const loadingRow = el('div', 'ciyu-morpheme-loading');
        loadingRow.append(
          el('span', 'ciyu-spinner'),
          el('span', undefined, '正在分析词根词尾与派生词…')
        );
        assistBox.appendChild(loadingRow);
      } else if (assist.status === 'error') {
        assistBox.appendChild(
          el(
            'p',
            'ciyu-toggle-desc',
            assist.errorMessage || '本地模型暂未连接，可手动补充派生词，或启动 Ollama 后点击「重析」。'
          )
        );
        const emptyActions = el('div', 'ciyu-morpheme-actions');
        const addBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
        addBtn.type = 'button';
        addBtn.append(createIcon('plus', 'sm'), el('span', undefined, '手动添加派生词'));
        addBtn.addEventListener('click', openDerivativesEditor);
        emptyActions.appendChild(addBtn);
        assistBox.appendChild(emptyActions);
      } else if (assist.items.length === 0) {
        assistBox.appendChild(
          el('p', 'ciyu-toggle-desc', '暂未自动匹配到该词的词根或派生词，可手动添加或点击「重析」。')
        );
        const emptyActions = el('div', 'ciyu-morpheme-actions');
        const addBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
        addBtn.type = 'button';
        addBtn.append(createIcon('plus', 'sm'), el('span', undefined, '手动添加派生词'));
        addBtn.addEventListener('click', openDerivativesEditor);
        emptyActions.appendChild(addBtn);
        assistBox.appendChild(emptyActions);
      } else {
        const rootItems = assist.items.filter((item) => item.kind === 'root');
        const derivItems = assist.items.filter((item) => item.kind === 'derivative');

        const renderGroup = (title: string, items: typeof assist.items) => {
          if (!items.length) return;
          const grp = el('div', 'ciyu-morpheme-group');
          grp.appendChild(el('span', 'ciyu-archive-meta-label', title));
          const grid = el('div', 'ciyu-morpheme-grid');
          for (const item of items) {
            const modBtn = el(
              'button',
              item.selected
                ? 'ciyu-morpheme-module ciyu-morpheme-module--selected'
                : 'ciyu-morpheme-module'
            );
            modBtn.type = 'button';
            modBtn.setAttribute('aria-pressed', String(item.selected));
            modBtn.title = item.selected ? '点击取消勾选该模块' : '点击勾选添加到笔记';
            modBtn.appendChild(createIcon(item.selected ? 'check' : 'plus', 'sm'));
            modBtn.appendChild(el('span', 'ciyu-morpheme-module-label', item.label));
            if (item.meaningZh) {
              modBtn.appendChild(el('span', 'ciyu-morpheme-module-zh', item.meaningZh));
            }
            modBtn.addEventListener('click', () =>
              callbacks.onToggleMorphemeModule?.(entry.id, item.id)
            );
            grid.appendChild(modBtn);
          }
          grp.appendChild(grid);
          assistBox.appendChild(grp);
        };

        renderGroup('词根 / 前缀 / 词尾', rootItems);
        renderGroup('派生词', derivItems);

        const selectedCount = assist.items.filter((item) => item.selected).length;
        const actionRow = el('div', 'ciyu-morpheme-actions');
        const addToNoteBtn = el(
          'button',
          selectedCount > 0 ? 'ciyu-btn ciyu-btn--primary ciyu-btn--sm' : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm'
        );
        addToNoteBtn.type = 'button';
        addToNoteBtn.disabled = selectedCount === 0;
        addToNoteBtn.title = selectedCount > 0
          ? '将已勾选的词根词尾与派生词模块添加到目标笔记的该词条块中'
          : '请先点击勾选上方任意词根或派生词模块';
        addToNoteBtn.append(
          createIcon('file-plus', 'sm'),
          el('span', undefined, selectedCount > 0 ? `加入笔记（已选 ${selectedCount}）` : '勾选后加入笔记')
        );
        addToNoteBtn.addEventListener('click', () =>
          callbacks.onAddSelectedMorphemes?.(entry, 'note')
        );

        const addToArchiveBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
        addToArchiveBtn.type = 'button';
        addToArchiveBtn.disabled = selectedCount === 0;
        addToArchiveBtn.title = selectedCount > 0
          ? '将已勾选的词根词尾与派生词模块保存到今日归档词块中'
          : '请先点击勾选上方任意词根或派生词模块';
        addToArchiveBtn.append(
          createIcon('calendar-plus', 'sm'),
          el('span', undefined, selectedCount > 0 ? `加入今日归档（${selectedCount}）` : '加入今日归档')
        );
        addToArchiveBtn.addEventListener('click', () =>
          callbacks.onAddSelectedMorphemes?.(entry, 'archive')
        );

        actionRow.append(addToNoteBtn, addToArchiveBtn);
        assistBox.appendChild(actionRow);
      }

      // 美观 4：当上方已渲染结构化词源卡时，将下方旧「词根词尾与派生词模块」默认折叠去重，消除 60% 视觉重复
      if (etymDetail && assist.status === 'ready' && assist.items.length > 0) {
        const hasSelected = assist.items.some((it) => it.selected);
        const collapse = document.createElement('details');
        collapse.className = 'ciyu-etym-legacy-collapse';
        if (hasSelected) collapse.open = true;
        const summary = document.createElement('summary');
        summary.className = 'ciyu-etym-legacy-summary';
        summary.textContent = hasSelected
          ? `勾选词根与派生词写入笔记（已选 ${assist.items.filter((it) => it.selected).length} / ${assist.items.length}）`
          : `选择词根与派生词写入笔记（${assist.items.length} 项）`;
        collapse.append(summary, assistBox);
        rootsPane.appendChild(collapse);
      } else {
        rootsPane.appendChild(assistBox);
      }
      rootsBadgeCount += Math.max(1, assist.items.length);
    }

    // 搜词发散词网精简入口卡（收进「词根词网」面板）
    if (
      !props.compact &&
      !isSentenceCard &&
      !editing &&
      entry.wordMindMap &&
      entry.wordMindMap.status !== 'idle' &&
      entry.wordMindMap.nodes.length > 0
    ) {
      rootsPane.appendChild(
        buildWordMindMapCompactCard({
          entry,
          state: entry.wordMindMap,
          callbacks,
          activeNodeId: activeCompactMindMapNodeId,
          onSelectActiveNode: (nextId) => {
            activeCompactMindMapNodeId = nextId;
            render();
          },
          onOpenFullscreen: () => callbacks.onOpenMindMapFullscreen?.(),
        })
      );
      rootsBadgeCount += entry.wordMindMap.nodes.length;
    }

    // 派生词、词根词缀归入「词根词网」；常用搭配、双语例句归入「搭配例句」
    if (!editing && entry.derivatives.length > 0) {
      const block = el('section', 'ciyu-detail-block');
      block.appendChild(el('span', 'ciyu-section-label', '派生词'));
      const list = el('ul', 'ciyu-chip-list');
      const jumpHandler = callbacks.onJumpWord ?? callbacks.onJumpMindMapWord;
      for (const item of entry.derivatives) {
        const li = el('li', jumpHandler ? 'ciyu-chip ciyu-chip--clickable' : 'ciyu-chip');
        if (jumpHandler) {
          const btn = el('button', 'ciyu-chip-jump-btn');
          btn.type = 'button';
          btn.title = `点击直查「${item.word}」`;
          btn.appendChild(el('span', undefined, item.word));
          btn.appendChild(
            el(
              'span',
              'ciyu-chip-meta',
              item.meaningZh ? `${item.partOfSpeech} ${item.meaningZh}` : item.partOfSpeech
            )
          );
          btn.addEventListener('click', () => jumpHandler(item.word));
          li.appendChild(btn);
        } else {
          li.appendChild(el('span', undefined, item.word));
          li.appendChild(
            el(
              'span',
              'ciyu-chip-meta',
              item.meaningZh ? `${item.partOfSpeech} ${item.meaningZh}` : item.partOfSpeech
            )
          );
        }
        list.appendChild(li);
      }
      block.appendChild(list);
      rootsPane.appendChild(block);
      rootsBadgeCount += entry.derivatives.length;
    }

    if (!editing && entry.collocations.length > 0) {
      const block = el('section', 'ciyu-detail-block');
      block.appendChild(el('span', 'ciyu-section-label', '常用搭配'));
      const list = el('ul', 'ciyu-collocation-list');
      for (const item of entry.collocations) {
        const li = el('li', 'ciyu-collocation-item');
        li.appendChild(el('span', 'ciyu-collocation-phrase', item.phrase));
        li.appendChild(el('span', 'ciyu-collocation-zh', item.meaningZh));
        list.appendChild(li);
      }
      block.appendChild(list);
      examplesPane.appendChild(block);
      examplesBadgeCount += entry.collocations.length;
    }

    const etymAlreadyShown = Boolean(
      etymDetail
      && entry.etymology
      && (
        (entry.etymology.explanation || '').includes('词源演变：')
        || (etymDetail.morphemes[0]?.form && (entry.etymology.explanation || '').includes(etymDetail.morphemes[0].form))
      )
    );
    if (!editing && entry.etymology && !etymAlreadyShown) {
      const block = el('section', 'ciyu-detail-block');
      block.appendChild(el('span', 'ciyu-section-label', '词根词缀'));
      const box = el('div', 'ciyu-etymology-box');
      if (entry.etymology.morphemes.length > 0) {
        const parts = el('div', 'ciyu-etymology-parts');
        for (const morph of entry.etymology.morphemes) {
          parts.appendChild(el('span', 'ciyu-morpheme', morph));
        }
        box.appendChild(parts);
      }
      box.appendChild(el('span', undefined, entry.etymology.explanation));
      block.appendChild(box);
      rootsPane.appendChild(block);
      rootsBadgeCount += 1;
    }

    if (!editing && entry.examples.length > 0) {
      const block = el('section', 'ciyu-detail-block');
      block.appendChild(el('span', 'ciyu-section-label', '双语例句'));
      const list = el('ul', 'ciyu-example-list');
      for (const example of entry.examples) {
        const li = el('li', 'ciyu-example-item');
        const en = el('p', 'ciyu-example-en');
        appendPeekableText(en, example.en, example.highlight ?? entry.term);
        const zh = el('p', 'ciyu-example-zh', example.zh);
        li.append(en, zh);
        list.appendChild(li);
      }
      block.appendChild(list);
      examplesPane.appendChild(block);
      examplesBadgeCount += entry.examples.length;
    }

    if (!editing && entry.forms?.length) {
      const jumpHandler = callbacks.onJumpWord ?? callbacks.onJumpMindMapWord;
      const forms = el('div', 'ciyu-toggle-desc ciyu-apple-forms');
      forms.appendChild(el('span', 'ciyu-apple-forms-label', '词形：'));
      entry.forms.forEach((formItem, idx) => {
        if (idx > 0) forms.appendChild(document.createTextNode(' · '));
        const wordMatch = formItem.match(/[A-Za-z][A-Za-z'-]{1,}/u);
        if (jumpHandler && wordMatch) {
          const fBtn = el('button', 'ciyu-form-jump-btn', formItem);
          fBtn.type = 'button';
          fBtn.title = `点击直查「${wordMatch[0]}」`;
          fBtn.addEventListener('click', () => jumpHandler(wordMatch[0]));
          forms.appendChild(fBtn);
        } else {
          forms.appendChild(document.createTextNode(formItem));
        }
      });
      rootsPane.appendChild(forms);
      rootsBadgeCount += 1;
    }

    const hasExamplesPane = examplesPane.children.length > 0;
    const hasRootsPane = rootsPane.children.length > 0;
    if (!editing && !isSentenceCard && (hasExamplesPane || hasRootsPane)) {
      if (activeDetailTab === 'examples' && !hasExamplesPane) activeDetailTab = 'senses';
      if (activeDetailTab === 'roots' && !hasRootsPane) activeDetailTab = 'senses';

      const sensesPanelEl = reading.querySelector<HTMLElement>('.ciyu-sense-list');
      if (sensesPanelEl) {
        sensesPanelEl.id = `${tabPrefix}-panel-senses`;
        sensesPanelEl.setAttribute('role', 'tabpanel');
        sensesPanelEl.setAttribute('aria-labelledby', `${tabPrefix}-tab-senses`);
      }
      examplesPane.id = `${tabPrefix}-panel-examples`;
      examplesPane.setAttribute('role', 'tabpanel');
      examplesPane.setAttribute('aria-labelledby', `${tabPrefix}-tab-examples`);
      rootsPane.id = `${tabPrefix}-panel-roots`;
      rootsPane.setAttribute('role', 'tabpanel');
      rootsPane.setAttribute('aria-labelledby', `${tabPrefix}-tab-roots`);

      const tabBar = el('div', 'ciyu-result-tabbar');
      tabBar.setAttribute('role', 'tablist');
      tabBar.setAttribute('aria-label', '词条详情分页');
      const tabs: Array<{ id: 'senses' | 'examples' | 'roots'; label: string; shortLabel: string; count?: number }> = [
        { id: 'senses', label: '释义', shortLabel: '释义' },
      ];
      if (hasExamplesPane) {
        tabs.push({
          id: 'examples',
          label: '搭配例句',
          shortLabel: '例句',
          count: examplesBadgeCount > 0 ? examplesBadgeCount : undefined,
        });
      }
      if (hasRootsPane) {
        tabs.push({
          id: 'roots',
          label: '词根词网',
          shortLabel: '词根',
          count: rootsBadgeCount > 0 ? rootsBadgeCount : undefined,
        });
      }

      const tabButtons: Array<{ id: 'senses' | 'examples' | 'roots'; btn: HTMLButtonElement }> = [];
      const syncTabPanels = () => {
        examplesPane.hidden = activeDetailTab !== 'examples';
        rootsPane.hidden = activeDetailTab !== 'roots';
        for (const item of tabButtons) {
          const active = item.id === activeDetailTab;
          item.btn.classList.toggle('ciyu-result-tab-btn--active', active);
          item.btn.setAttribute('aria-selected', String(active));
          item.btn.tabIndex = active ? 0 : -1;
        }
      };

      const activateTabByIndex = (nextIdx: number, focusTarget = false) => {
        const clamped = ((nextIdx % tabButtons.length) + tabButtons.length) % tabButtons.length;
        const target = tabButtons[clamped];
        if (!target) return;
        activeDetailTab = target.id;
        callbacks.onToggleDetails?.(target.id !== 'senses');
        syncTabPanels();
        resultTabLensHandle?.setActive?.(clamped);
        if (focusTarget) target.btn.focus();
      };

      tabs.forEach((tab, idx) => {
        const btn = el('button', 'ciyu-result-tab-btn');
        btn.type = 'button';
        btn.id = `${tabPrefix}-tab-${tab.id}`;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-controls', `${tabPrefix}-panel-${tab.id}`);
        btn.setAttribute('aria-label', tab.count !== undefined ? `${tab.label}（${tab.count}）` : tab.label);
        btn.appendChild(el('span', 'ciyu-result-tab-label', tab.label));
        const shortSpan = el('span', 'ciyu-result-tab-short', tab.shortLabel);
        shortSpan.setAttribute('aria-hidden', 'true');
        btn.appendChild(shortSpan);
        if (tab.count !== undefined) {
          const countEl = el('span', 'ciyu-result-tab-count', String(tab.count));
          countEl.setAttribute('aria-hidden', 'true');
          btn.appendChild(countEl);
        }
        btn.addEventListener('keydown', (ev: KeyboardEvent) => {
          if (ev.key === 'ArrowRight') {
            ev.preventDefault();
            activateTabByIndex(idx + 1, true);
          } else if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            activateTabByIndex(idx - 1, true);
          } else if (ev.key === 'Home') {
            ev.preventDefault();
            activateTabByIndex(0, true);
          } else if (ev.key === 'End') {
            ev.preventDefault();
            activateTabByIndex(tabButtons.length - 1, true);
          }
        });
        tabButtons.push({ id: tab.id, btn });
        tabBar.appendChild(btn);
      });

      syncTabPanels();
      reading.appendChild(tabBar);
      resultTabLensHandle = attachLiquidLens({
        container: tabBar,
        buttons: tabButtons.map((t) => t.btn),
        activeIndex: Math.max(0, tabButtons.findIndex((t) => t.id === activeDetailTab)),
        cacheKey: 'ciyu-result-tabbar',
        onSelect: (idx) => {
          const target = tabButtons[idx];
          if (!target || target.id === activeDetailTab) return;
          activeDetailTab = target.id;
          callbacks.onToggleDetails?.(target.id !== 'senses');
          syncTabPanels();
        },
      });
      if (hasExamplesPane) reading.appendChild(examplesPane);
      if (hasRootsPane) reading.appendChild(rootsPane);
    }
    const showQuickDerivRow =
      !isSentenceCard &&
      !editing &&
      (!entry.morphemeAssist || entry.morphemeAssist.status === 'idle');
    // The archive action is also available on cards without provider or derivation controls.
    const metaFoot = el('div', 'ciyu-apple-provider-row');
    if (entry.lookupProvider) {
      reading.appendChild(el('span', 'ciyu-apple-provider-note', `来源 · ${entry.lookupProvider}`));
    }
    if (showQuickDerivRow) {
      const quickActions = el('div', 'ciyu-apple-provider-actions');
      if (callbacks.onRetryMorphemeAssist) {
        const analyzeBtn = el('button', 'ciyu-apple-text-btn', '解析派生词');
        analyzeBtn.type = 'button';
        analyzeBtn.addEventListener('click', () => {
          activeDetailTab = 'roots';
          callbacks.onRetryMorphemeAssist?.(entry);
        });
        quickActions.appendChild(analyzeBtn);
      }
      const addDerivBtn = el('button', 'ciyu-apple-text-btn', '+ 加入派生词');
      addDerivBtn.type = 'button';
      addDerivBtn.addEventListener('click', openDerivativesEditor);
      quickActions.appendChild(addDerivBtn);
      metaFoot.appendChild(quickActions);
    }
    metaFoot.appendChild(headArchiveBtn);
    reading.appendChild(metaFoot);
    root.appendChild(reading);

    // The floating navigation occupies the bottom of the actual Obsidian pane,
    // which can be shorter than the window. Move the same live button once per breakpoint.
    const Observer = root.ownerDocument?.defaultView?.ResizeObserver;
    if (Observer) {
      let pane: HTMLElement | null = null;
      const positionArchive = () => {
        archiveFrame = undefined;
        if (!reading.isConnected || observer !== archiveLayout) return;
        if (!pane) {
          pane = root.closest('.ciyu-sidebar-body')?.parentElement ?? null;
          observer.unobserve(reading);
          if (!pane) return;
          observer.observe(pane);
        }
        if (!pane.clientHeight) return;
        const destination = pane.clientHeight < 760 || (pane.clientWidth < 340 && pane.clientHeight < 840)
          ? tools : metaFoot;
        if (headArchiveBtn.parentElement === destination) return;
        const focused = headArchiveBtn.ownerDocument.activeElement === headArchiveBtn;
        destination.appendChild(headArchiveBtn);
        metaFoot.hidden = !metaFoot.childElementCount;
        if (focused) headArchiveBtn.focus({ preventScroll: true });
      };
      // Never observe an ancestor or move a child in a ResizeObserver delivery.
      const queueArchive = () => {
        if (archiveFrame === undefined && archiveLayout === observer) {
          archiveFrame = scheduleFrame(root, positionArchive);
        }
      };
      const observer = new Observer(queueArchive);
      archiveLayout = observer;
      observer.observe(reading);
      queueArchive();
    }
  }

  render();
  lastRenderedSig = resultCardContentSig(props);

  return {
    element: root,
    update(nextProps) {
      const sameEntry = nextProps.entry.id === props.entry.id;
      if (!sameEntry) {
        editing = false;
        activeDetailTab = 'senses';
        activeCompactMindMapNodeId = null;
        collectedKeywordSet = new Set();
        optimisticArchivedId = null;
        optimisticArchivedSig = null;
        optimisticVocabId = null;
        prevArchivedToday = Boolean(nextProps.entry.savedToday || nextProps.entry.archivedMatch?.isToday);
        prevInVocabulary = Boolean(nextProps.entry.inVocabulary);
        closeCountabilityPopover();
      } else {
        if (optimisticVocabId === nextProps.entry.id && nextProps.entry.inVocabulary) {
          optimisticVocabId = null;
        }
        if (
          optimisticArchivedId === nextProps.entry.id &&
          (nextProps.entry.savedToday || nextProps.entry.archivedMatch?.isToday) &&
          (nextProps.entry.savedArchiveSig ?? '') === (optimisticArchivedSig ?? '')
        ) {
          optimisticArchivedId = null;
          optimisticArchivedSig = null;
        }
      }

      // 方案 3：流式打字机出字时局部精准修补译文节点，零整卡推倒重画、120Hz 零闪烁
      if (
        sameEntry &&
        !editing &&
        nextProps.entry.isStreaming &&
        nextProps.entry.kind === 'sentence' &&
        props.entry.kind === 'sentence'
      ) {
        const nextMeaning = nextProps.entry.senses.map((s) => s.meaningZh).filter(Boolean).join('\n');
        const nextRows = parseBilingualLineRows(nextProps.entry.term, nextMeaning);
        if (nextRows) {
          const domZhList = root.querySelectorAll<HTMLElement>('.ciyu-bilingual-zh');
          if (domZhList.length === nextRows.length) {
            nextRows.forEach((r, idx) => {
              const elZh = domZhList[idx];
              if (!elZh) return;
              elZh.textContent = r.zh || '翻译中…';
              elZh.classList.toggle('ciyu-bilingual-zh--pending', !r.zh);
            });
            if (liveSpeakBtn && Boolean(nextProps.isSpeaking) !== Boolean(props.isSpeaking)) {
              updateSpeechButton(liveSpeakBtn, nextProps.entry.term, Boolean(nextProps.isSpeaking));
            }
            props = nextProps;
            lastRenderedSig = '';
            return;
          }
        } else {
          const domSenseText = root.querySelector<HTMLElement>('.ciyu-sense-meaning-text');
          if (domSenseText && nextProps.entry.senses.length === 1) {
            domSenseText.textContent = nextProps.entry.senses[0].meaningZh;
            const provEl = root.querySelector<HTMLElement>('.ciyu-apple-provider-note');
            if (provEl && nextProps.entry.lookupProvider) {
              provEl.textContent = `来源 · ${nextProps.entry.lookupProvider}`;
            }
            if (liveSpeakBtn && Boolean(nextProps.isSpeaking) !== Boolean(props.isSpeaking)) {
              updateSpeechButton(liveSpeakBtn, nextProps.entry.term, Boolean(nextProps.isSpeaking));
            }
            props = nextProps;
            lastRenderedSig = '';
            return;
          }
        }
      }

      const nextSig = resultCardContentSig(nextProps);
      const speakingChanged = Boolean(nextProps.isSpeaking) !== Boolean(props.isSpeaking);
      const redraw = !editing && nextSig !== lastRenderedSig;
      props = nextProps;
      if (redraw) {
        lastRenderedSig = nextSig;
        render();
        countabilityPopover?.update(props.entry, callbacks);
      } else if (speakingChanged && liveSpeakBtn) {
        // 仅朗读态变化：原地修补喇叭图标与态，保留用户划选文本与局部滚动条位置
        updateSpeechButton(liveSpeakBtn, nextProps.entry.term, Boolean(nextProps.isSpeaking));
      }
    },
    destroy() {
      stopArchiveLayout();
      if (copiedTimer !== null) {
        window.clearTimeout(copiedTimer);
        copiedTimer = null;
      }
      if (etymSavedTimer !== null) {
        window.clearTimeout(etymSavedTimer);
        etymSavedTimer = null;
      }
      closeInlinePeek();
      closeCountabilityPopover();
      resultTabLensHandle?.destroy?.();
      resultTabLensHandle = null;
      root.remove();
    },
  };
}
