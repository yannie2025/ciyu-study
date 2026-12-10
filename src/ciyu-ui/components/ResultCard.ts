import { appendHighlightedText, el } from '../dom';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { speechButton } from './LookupTools';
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

/**
 * 查词结果卡（同时用于「查词」侧栏与「划词」浮窗）
 * 采用 Apple Dictionary 无框纯纸面阅读排版 + 顶部精简图标 + 右上角 ••• UIMenu + 贴底轻操作条。
 */
export function createResultCard(
  initialProps: ResultCardProps,
  callbacks: ResultCardCallbacks = {}
): UIComponentHandle<ResultCardProps> {
  let props = initialProps;
  let editing = false;
  let detailsExpanded = initialProps.detailsExpanded ?? true;
  let activeDetailTab: 'senses' | 'examples' | 'roots' = 'senses';
  let copiedFeedback = false;
  let copiedTimer: number | null = null;
  let activeCompactMindMapNodeId: string | null = null;
  let countabilityPopover: CountabilityPopoverHandle | null = null;
  let lastRenderedSig = '';
  let lastAnimatedEntryId: string | null = null;
  let prevArchivedToday = Boolean(initialProps.entry.savedToday || initialProps.entry.archivedMatch?.isToday);
  let prevInVocabulary = Boolean(initialProps.entry.inVocabulary);
  let optimisticArchivedId: string | null = null;
  let optimisticVocabId: string | null = null;
  let pretestRevealedEntryId: string | null = null;
  let collectedKeywordSet = new Set<string>();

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
    countabilityPopover = createCountabilityPopover(props.entry, callbacks, () => {
      closeCountabilityPopover();
    });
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

  const detailsId = `ciyu-details-${Math.random().toString(36).slice(2, 8)}`;

  function render(): void {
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
        : 'ciyu-headword',
      bilingualRows ? `双语对照 · ${bilingualRows.length} 项` : entry.term
    );
    headwordRow.appendChild(headword);
    if (!isSentenceCard && !bilingualRows && entry.nounCountability) {
      headwordRow.appendChild(
        buildCountabilityBadge(entry.nounCountability, () => openCountabilityPopover(), entry.term)
      );
    }
    titleWrap.appendChild(headwordRow);

    let metaRow: HTMLElement | null = null;
    const isMultiWordEn = entry.kind !== 'word' && /\s/u.test(entry.term.trim()) && /[A-Za-z]/u.test(entry.term);
    const sensesHavePos = entry.senses.some((s) => Boolean(s.partOfSpeech));
    const showHeaderPos = !sensesHavePos && entry.partsOfSpeech.length > 0;
    const hasPhonetics = !isMultiWordEn && Boolean(entry.phonetic || entry.phoneticUs || entry.phoneticUk);
    if (hasPhonetics || showHeaderPos) {
      metaRow = el('div', 'ciyu-phonetic-row');
      const appendPhonetic = (raw: string, prefix = '') => {
        const cleanPh = raw.trim();
        if (!cleanPh) return;
        const formatted = /^[/[]/.test(cleanPh) ? cleanPh : `/${cleanPh}/`;
        const btn = el('button', 'ciyu-phonetic', prefix ? `${prefix} ${formatted}` : formatted);
        btn.type = 'button';
        btn.title = `点击朗读「${entry.term}」`;
        btn.setAttribute('aria-label', `朗读 ${entry.term}`);
        btn.addEventListener('click', () => callbacks.onSpeak?.(entry));
        metaRow!.appendChild(btn);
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
    const hasPendingUpdates =
      archivedToday &&
      optimisticArchivedId !== entry.id &&
      selectedAddonCount > 0 &&
      entry.savedArchiveSig !== currentAddonSig;

    const speakBtn = speechButton(entry.term, Boolean(isSpeaking), () => callbacks.onSpeak?.(entry));
    tools.appendChild(speakBtn);

    if (fullMeaningZh) {
      const copyBtn = el(
        'button',
        copiedFeedback ? 'ciyu-icon-btn ciyu-icon-btn--active' : 'ciyu-icon-btn'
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
      const menuItems: AppleMenuItem[] = [
        {
          label: editing ? '退出编辑模式' : '编辑释义与笔记',
          subtitle: isSentenceCard ? '自定义中文译文或批注' : '修改释义、词根词缀或派生词',
          icon: 'pencil',
          checked: editing,
          onSelect: () => {
            editing = !editing;
            render();
            root.querySelector<HTMLElement>(editing ? 'textarea' : '[aria-label="更多词条操作"]')?.focus();
          },
        },
      ];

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

      if (callbacks.onQuickCollect || callbacks.onSaveToToday || callbacks.onAddToVocabulary) {
        menuItems.push({ type: 'separator' });
        if (callbacks.onQuickCollect) {
          const collectedBoth = Boolean(entry.inVocabulary) && archivedToday;
          menuItems.push({
            label: collectedBoth ? '已双收（生词本 + 今日归档）' : '一键双收（生词本 + 归档今日）',
            subtitle: '同时加入间隔复习生词本并写入今日归档',
            icon: collectedBoth ? 'bookmark-check' : 'sparkles',
            checked: collectedBoth,
            onSelect: () => {
              optimisticVocabId = entry.id;
              optimisticArchivedId = entry.id;
              render();
              callbacks.onQuickCollect?.(entry);
            },
          });
        }
        if (callbacks.onAddToVocabulary) {
          menuItems.push({
            label: entry.inVocabulary ? '已在生词本中' : '加入生词本',
            subtitle: '单独加入间隔复习牌组',
            icon: entry.inVocabulary ? 'bookmark-check' : 'bookmark',
            checked: Boolean(entry.inVocabulary),
            onSelect: () => {
              optimisticVocabId = entry.id;
              render();
              callbacks.onAddToVocabulary?.(entry);
            },
          });
        }
        if (callbacks.onSaveToToday) {
          menuItems.push({
            label: archivedToday ? '更新今日归档词块' : '归档到今日',
            subtitle: '写入今日归档 Markdown 笔记',
            icon: archivedToday ? 'calendar-check' : 'calendar-plus',
            checked: archivedToday,
            onSelect: () => {
              optimisticArchivedId = entry.id;
              render();
              callbacks.onSaveToToday?.(entry);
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
      : '将当前词条一键写入今日归档';
    headArchiveBtn.append(
      createIcon(archivedDone ? 'calendar-check' : 'calendar-plus', 'sm'),
      el('span', undefined, archiveLabel)
    );
    headArchiveBtn.addEventListener('click', () => {
      optimisticArchivedId = entry.id;
      render();
      callbacks.onSaveToToday?.(entry);
    });

    tools.append(moreBtn, headArchiveBtn);

    header.append(titleWrap, tools);
    reading.appendChild(header);
    if (metaRow) reading.appendChild(metaRow);
    if (entry.examSourceLabel) {
      const examTag = el('div', 'ciyu-exam-source-pill');
      examTag.append(createIcon('book-open', 'sm'), el('span', undefined, `真题原句 · ${entry.examSourceLabel}`));
      reading.appendChild(examTag);
    }

    // 柯林斯词频星级 + 考纲信号（克制单行 Apple 排版，绝不堆砌彩色胶囊）
    if (!isSentenceCard && !bilingualRows && entry.wordMeta) {
      const wm = entry.wordMeta;
      if (wm.collinsStar > 0 || (wm.examTags && wm.examTags.length > 0)) {
        const metaStrip = el('div', 'ciyu-word-meta-strip');
        if (wm.collinsStar > 0) {
          const stars = el(
            'span',
            'ciyu-word-meta-stars',
            '★'.repeat(wm.collinsStar) + '☆'.repeat(5 - wm.collinsStar)
          );
          stars.title = `柯林斯星级 ${wm.collinsStar} / 5${wm.freqRank ? ` · 词频第 ${wm.freqRank.toLocaleString('zh-CN')} 位` : ''}`;
          metaStrip.appendChild(stars);
        }
        if (wm.examTags && wm.examTags.length > 0) {
          const tagsText = wm.examTags.slice(0, 5).join(' · ');
          metaStrip.appendChild(el('span', 'ciyu-word-meta-exams', tagsText));
        }
        reading.appendChild(metaStrip);
      }
    }

    // 「熟词遭遇战」跨场景个人记忆回响（曾收入生词本或跨笔记重复遇见时的温和锚点）
    if (!isSentenceCard && !bilingualRows && entry.memoryEcho) {
      const echo = entry.memoryEcho;
      const echoParts: string[] = [`第 ${echo.encounterCount} 次遇见它`];
      if (echo.lastSource) echoParts.push(`曾见于 ${echo.lastSource}`);
      if (echo.lapses && echo.lapses > 0) echoParts.push(`曾遗忘 ${echo.lapses} 次`);
      else if (echo.reviewReps && echo.reviewReps > 0) echoParts.push(`已复习 ${echo.reviewReps} 次`);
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
        if (nextRoots.length > 0 || nextDerivs.length > 0) {
          detailsExpanded = true;
        }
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
        body.appendChild(el('div', 'ciyu-bilingual-en', row.en));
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
          /^(?:(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|phr|aux|modal|n|v|a)\.?\s*(?:[\/&]\s*(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|phr|n|v|a)\.?)?\s+)+/iu,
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
        const meaningSpan = el('span', 'ciyu-sense-meaning-text', cleanMeaning);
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

      // 个人备注（若有）
      if (entry.note) {
        const noteBox = el('div', 'ciyu-etymology-box');
        noteBox.appendChild(el('span', 'ciyu-section-label', '备注 · '));
        noteBox.appendChild(document.createTextNode(entry.note));
        reading.appendChild(noteBox);
      }
    }

    // 来源句（带关键词高亮与来源跳转）
    if (entry.sourceSentence) {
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
      appendHighlightedText(quote, entry.sourceSentence, entry.term);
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

      rootsPane.appendChild(assistBox);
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

    if (!editing && entry.etymology) {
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
        appendHighlightedText(en, example.en, example.highlight ?? entry.term);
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

      const tabBar = el('div', 'ciyu-result-tabbar');
      tabBar.setAttribute('role', 'tablist');
      const tabs: Array<{ id: 'senses' | 'examples' | 'roots'; label: string; count?: number }> = [
        { id: 'senses', label: '释义' },
      ];
      if (hasExamplesPane) {
        tabs.push({
          id: 'examples',
          label: '搭配例句',
          count: examplesBadgeCount > 0 ? examplesBadgeCount : undefined,
        });
      }
      if (hasRootsPane) {
        tabs.push({
          id: 'roots',
          label: '词根词网',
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
        }
      };

      for (const tab of tabs) {
        const btn = el('button', 'ciyu-result-tab-btn');
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.appendChild(el('span', 'ciyu-result-tab-label', tab.label));
        if (tab.count !== undefined) {
          btn.appendChild(el('span', 'ciyu-result-tab-count', String(tab.count)));
        }
        btn.addEventListener('click', () => {
          activeDetailTab = tab.id;
          callbacks.onToggleDetails?.(tab.id !== 'senses');
          // 方案 3：切标签页零整卡重绘，直接切换子面板显隐
          syncTabPanels();
        });
        tabButtons.push({ id: tab.id, btn });
        tabBar.appendChild(btn);
      }

      syncTabPanels();
      reading.appendChild(tabBar);
      if (hasExamplesPane) reading.appendChild(examplesPane);
      if (hasRootsPane) reading.appendChild(rootsPane);
    }
    const showQuickDerivRow =
      !isSentenceCard &&
      !editing &&
      (!entry.morphemeAssist || entry.morphemeAssist.status === 'idle');
    if (entry.lookupProvider || showQuickDerivRow) {
      const metaFoot = el('div', 'ciyu-apple-provider-row');
      if (entry.lookupProvider) {
        metaFoot.appendChild(el('span', 'ciyu-apple-provider-note', `来源 · ${entry.lookupProvider}`));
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
      reading.appendChild(metaFoot);
    }
    root.appendChild(reading);

    // 2. 极简苹果底部常驻吸底操作条：显式「归档今日」主按钮 + 「生词本」+「写入笔记」
    const actionBar = el(
      'footer',
      props.compact
        ? 'ciyu-apple-result-footer ciyu-apple-result-footer--compact'
        : 'ciyu-apple-result-footer ciyu-apple-result-footer--sticky'
    );
    actionBar.setAttribute('role', 'toolbar');

    const targetRow = el('div', 'ciyu-target-file');
    const targetDisplay = targetNotePath
      ? targetNotePath.split('/').pop()?.replace(/\.md$/i, '') || targetNotePath
      : '选择笔记';
    const targetBtn = el('button', 'ciyu-target-file-link');
    targetBtn.type = 'button';
    targetBtn.title = targetNotePath
      ? `插入目标：${targetNotePath}（点击更换）`
      : '选择或更换插入笔记';
    targetBtn.setAttribute('aria-label', targetNotePath ? `更换插入笔记（当前：${targetDisplay}）` : '选择插入笔记');
    targetBtn.appendChild(createIcon('file-text', 'sm'));
    targetBtn.appendChild(el('span', 'ciyu-target-file-prefix', '写入'));
    targetBtn.appendChild(el('span', 'ciyu-target-file-path', targetDisplay));
    targetBtn.addEventListener('click', () =>
      callbacks.onOpenTargetNote?.(targetNotePath)
    );
    targetRow.appendChild(targetBtn);

    const actionRow = el('div', 'ciyu-action-row ciyu-apple-action-row');

    const inVocabVisual = Boolean(entry.inVocabulary || optimisticVocabId === entry.id);
    const justVocabPop = !isFreshEntry && inVocabVisual && !prevInVocabulary;
    prevInVocabulary = inVocabVisual;

    const vocabBtn = el(
      'button',
      inVocabVisual
        ? justVocabPop
          ? 'ciyu-btn ciyu-btn--glass ciyu-action-btn ciyu-action-btn--saved ciyu-motion-confirm-pop'
          : 'ciyu-btn ciyu-btn--glass ciyu-action-btn ciyu-action-btn--saved'
        : 'ciyu-btn ciyu-btn--glass ciyu-action-btn ciyu-action-btn--secondary-flex'
    );
    vocabBtn.type = 'button';
    vocabBtn.disabled = inVocabVisual;
    vocabBtn.setAttribute('aria-pressed', String(inVocabVisual));
    vocabBtn.title = inVocabVisual ? '已在生词本中' : '加入生词本（参与间隔复习）';
    vocabBtn.append(
      createIcon(inVocabVisual ? 'bookmark-check' : 'bookmark', 'sm'),
      el('span', undefined, inVocabVisual ? '已在生词本' : '加入生词本')
    );
    vocabBtn.addEventListener('click', () => {
      optimisticVocabId = entry.id;
      render();
      callbacks.onAddToVocabulary?.(entry);
    });

    const insertBtn = el('button', 'ciyu-apple-text-btn');
    insertBtn.type = 'button';
    insertBtn.appendChild(createIcon('file-plus', 'sm'));
    insertBtn.appendChild(el('span', undefined, targetNotePath ? '写入笔记' : '选择笔记'));
    insertBtn.addEventListener('click', () =>
      callbacks.onInsertToNote?.(entry, targetNotePath)
    );

    actionRow.append(vocabBtn, insertBtn);
    actionBar.append(targetRow, actionRow);
    root.appendChild(actionBar);
  }

  render();
  lastRenderedSig = JSON.stringify(props);

  return {
    element: root,
    update(nextProps) {
      const sameEntry = nextProps.entry.id === props.entry.id;
      if (!sameEntry) {
        editing = false;
        activeDetailTab = 'senses';
        activeCompactMindMapNodeId = null;
        collectedKeywordSet = new Set();
        prevArchivedToday = Boolean(nextProps.entry.savedToday || nextProps.entry.archivedMatch?.isToday);
        prevInVocabulary = Boolean(nextProps.entry.inVocabulary);
        closeCountabilityPopover();
      }
      if (nextProps.detailsExpanded !== undefined) {
        detailsExpanded = nextProps.detailsExpanded;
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
            props = nextProps;
            lastRenderedSig = '';
            return;
          }
        }
      }

      const nextSig = JSON.stringify(nextProps);
      const redraw = !editing && nextSig !== lastRenderedSig;
      props = nextProps;
      if (redraw) {
        lastRenderedSig = nextSig;
        render();
        countabilityPopover?.update(props.entry, callbacks);
      }
    },
    destroy() {
      if (copiedTimer !== null) {
        window.clearTimeout(copiedTimer);
        copiedTimer = null;
      }
      closeCountabilityPopover();
      root.remove();
    },
  };
}
