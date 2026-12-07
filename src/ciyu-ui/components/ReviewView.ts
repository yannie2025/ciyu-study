import { appendClozeSentence, appendHighlightedText, el } from '../dom';
import { parseCountabilityLine } from './CountabilityPopover';
import { speechButton } from './LookupTools';
import { attachLiquidLens, type LiquidLensHandle } from './LiquidSegmented';
import { createIcon } from '../icons';
import type {
  ReviewRating,
  ReviewViewCallbacks,
  ReviewViewProps,
  UIComponentHandle,
} from '../types';

const RATING_CONFIG: ReadonlyArray<{
  key: ReviewRating;
  label: string;
  className: string;
}> = [
  { key: 'again', label: '忘记', className: 'ciyu-rate-btn ciyu-rate-btn--again' },
  { key: 'hard', label: '模糊', className: 'ciyu-rate-btn ciyu-rate-btn--hard' },
  { key: 'good', label: '记得', className: 'ciyu-rate-btn ciyu-rate-btn--good' },
  { key: 'easy', label: '轻松', className: 'ciyu-rate-btn ciyu-rate-btn--easy' },
];

const SVG_NS = 'http://www.w3.org/2000/svg';

function buildCompletionRing(masteryPct: number): HTMLElement {
  const clamped = Math.max(0, Math.min(100, Math.round(masteryPct)));
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - clamped / 100);
  const tone =
    clamped >= 80 ? 'ok' : clamped >= 55 ? 'accent' : clamped >= 30 ? 'warn' : 'danger';

  const wrap = el('div', `ciyu-review-ring ciyu-review-ring--${tone}`);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 88 88');
  svg.setAttribute('class', 'ciyu-review-ring-svg');
  svg.setAttribute('aria-hidden', 'true');

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('class', 'ciyu-review-ring-track');
  track.setAttribute('cx', '44');
  track.setAttribute('cy', '44');
  track.setAttribute('r', String(radius));

  const arc = document.createElementNS(SVG_NS, 'circle');
  arc.setAttribute('class', 'ciyu-review-ring-arc');
  arc.setAttribute('cx', '44');
  arc.setAttribute('cy', '44');
  arc.setAttribute('r', String(radius));
  arc.setAttribute('stroke-dasharray', circumference.toFixed(2));
  arc.setAttribute('stroke-dashoffset', circumference.toFixed(2));

  svg.append(track, arc);

  const center = el('div', 'ciyu-review-ring-center');
  center.append(
    el('span', 'ciyu-review-ring-pct', `${clamped}%`),
    el('span', 'ciyu-review-ring-label', '掌握率')
  );
  wrap.append(svg, center);

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      arc.setAttribute('stroke-dashoffset', targetOffset.toFixed(2));
    });
  });
  return wrap;
}

/**
 * 视图 4：「今日复习」卡片
 * 支持只看原词 / 原句挖空模式，揭晓后显示「忘记 / 模糊 / 记得 / 轻松」及下次复习间隔提示；
 * 完整补齐「无待复习」与「复习完成」状态。
 */
export function createReviewView(
  initialProps: ReviewViewProps,
  callbacks: ReviewViewCallbacks = {}
): UIComponentHandle<ReviewViewProps> {
  let props = initialProps;
  let modeLensHandle: LiquidLensHandle | null = null;
  let lastCardId: string | null = null;
  let lastRevealed = false;
  let lastAutoSpokenKey: string | null = null;

  const root = el('section', 'ciyu-review-view');

  function render(): void {
    modeLensHandle?.destroy?.();
    modeLensHandle = null;
    root.replaceChildren();

    // 1. 无待复习状态
    if (props.status === 'empty') {
      lastCardId = null;
      lastRevealed = false;
      const card = el('div', 'ciyu-surface ciyu-state-card');
      const icon = el('div', 'ciyu-state-icon ciyu-state-icon--success');
      icon.appendChild(createIcon('check', 'lg'));

      card.append(
        icon,
        el('h3', 'ciyu-state-title', '今日暂无待复习词条'),
        el(
          'p',
          'ciyu-state-desc',
          props.nextUpcomingHint ??
            '当前记忆曲线都很稳固，下一批词条将在明天 09:00 提醒复习。'
        )
      );

      if (props.sleepConsolidationHint) {
        const sleepBox = el('div', 'ciyu-sleep-hint');
        sleepBox.append(createIcon('sparkles', 'sm'), el('span', undefined, props.sleepConsolidationHint));
        card.appendChild(sleepBox);
      }

      const actions = el('div', 'ciyu-quick-picks');
      const vocabBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
      vocabBtn.type = 'button';
      vocabBtn.append(createIcon('book-open', 'sm'), el('span', undefined, '浏览生词本'));
      vocabBtn.addEventListener('click', () => callbacks.onGoToVocabulary?.());
      actions.appendChild(vocabBtn);
      card.appendChild(actions);

      root.appendChild(card);
      return;
    }

    // 2. 复习完成状态
    if (props.status === 'completed') {
      lastCardId = null;
      lastRevealed = false;
      const card = el('div', 'ciyu-surface ciyu-state-card ciyu-review-celebrate');

      const summary = props.summary ?? {
        totalReviewed: 0,
        againCount: 0,
        hardCount: 0,
        goodCount: 0,
        easyCount: 0,
      };
      const items = [
        { key: 'again', label: '忘记', count: summary.againCount },
        { key: 'hard', label: '模糊', count: summary.hardCount },
        { key: 'good', label: '记得', count: summary.goodCount },
        { key: 'easy', label: '轻松', count: summary.easyCount },
      ];
      const distTotal = items.reduce((sum, it) => sum + it.count, 0);
      const masteredCount = summary.goodCount + summary.easyCount;
      const masteryPct = distTotal > 0 ? Math.round((masteredCount / distTotal) * 100) : 100;

      card.append(
        buildCompletionRing(masteryPct),
        el('h3', 'ciyu-state-title', '今日复习已全部完成'),
        el(
          'p',
          'ciyu-state-desc',
          `本次共完成 ${summary.totalReviewed} 张卡片，间隔重复计划已同步更新。`
        )
      );

      const stats = el('div', 'ciyu-review-stats');
      for (const item of items) {
        const box = el('div', 'ciyu-stat-box');
        box.dataset.grade = item.key;
        box.append(
          el('span', 'ciyu-stat-num', String(item.count)),
          el('span', 'ciyu-stat-name', item.label)
        );
        stats.appendChild(box);
      }
      card.appendChild(stats);

      if (distTotal > 0) {
        const distBar = el('div', 'ciyu-rating-dist-bar');
        for (const item of items) {
          if (item.count <= 0) continue;
          const seg = el('span', 'ciyu-rating-dist-seg');
          seg.dataset.grade = item.key;
          seg.style.flexGrow = String(item.count);
          seg.title = `${item.label}：${item.count} 张（${Math.round((item.count / distTotal) * 100)}%）`;
          distBar.appendChild(seg);
        }
        card.appendChild(distBar);
      }

      if (props.sleepConsolidationHint) {
        const sleepBox = el('div', 'ciyu-sleep-hint');
        sleepBox.append(createIcon('sparkles', 'sm'), el('span', undefined, props.sleepConsolidationHint));
        card.appendChild(sleepBox);
      }

      const actions = el('div', 'ciyu-quick-picks');
      const restartBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      restartBtn.type = 'button';
      restartBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '检查待复习'));
      restartBtn.addEventListener('click', () => callbacks.onRestartPractice?.());

      const vocabBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '返回生词本');
      vocabBtn.type = 'button';
      vocabBtn.addEventListener('click', () => callbacks.onGoToVocabulary?.());

      actions.append(restartBtn, vocabBtn);
      card.appendChild(actions);
      root.appendChild(card);
      return;
    }

    // 3. 活跃复习态
    const cardData = props.currentCard;
    if (!cardData) return;
    const justRevealed = Boolean(
      props.revealed && lastCardId === cardData.id && !lastRevealed
    );
    lastCardId = cardData.id;
    lastRevealed = Boolean(props.revealed);

    // 顶部栏：三档模式切换（只看原词 / 原句挖空 / 听音辨词）+ 进度
    const topbar = el('div', 'ciyu-review-topbar');

    const modeSwitch = el('div', 'ciyu-apple-segmented ciyu-review-mode-seg');
    modeSwitch.setAttribute('role', 'tablist');

    const reviewModes: ReadonlyArray<{ id: 'word' | 'cloze' | 'listen'; label: string }> = [
      { id: 'word', label: '只看原词' },
      { id: 'cloze', label: '原句挖空' },
      { id: 'listen', label: '听音辨词' },
    ];
    const modeBtns: HTMLButtonElement[] = [];
    let activeModeIdx = 0;
    reviewModes.forEach((m, idx) => {
      const isCurrent = props.mode === m.id;
      if (isCurrent) activeModeIdx = idx;
      const btn = el(
        'button',
        isCurrent
          ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active'
          : 'ciyu-apple-seg-btn',
        m.label
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isCurrent));
      modeBtns.push(btn);
      modeSwitch.appendChild(btn);
    });

    modeLensHandle = attachLiquidLens({
      container: modeSwitch,
      buttons: modeBtns,
      activeIndex: activeModeIdx,
      cacheKey: 'ciyu-review-mode',
      onSelect: (idx) => {
        const picked = reviewModes[idx]?.id;
        if (picked && picked !== props.mode) callbacks.onChangeMode?.(picked);
      },
    });

    const progressWrap = el('div', 'ciyu-review-progress-meta');
    const progressLabel = el(
      'span',
      'ciyu-progress-label',
      `${Math.min(props.currentIndex + 1, props.totalCount)} / ${props.totalCount}`
    );
    progressWrap.appendChild(progressLabel);
    if (props.relearnPendingCount && props.relearnPendingCount > 0) {
      progressWrap.appendChild(
        el('span', 'ciyu-review-pill ciyu-review-pill--relearn', `回炉 ${props.relearnPendingCount}`)
      );
    }
    topbar.append(modeSwitch, progressWrap);

    const progressTrack = el('div', 'ciyu-progress-track');
    progressTrack.setAttribute('role', 'progressbar');
    progressTrack.setAttribute('aria-valuemin', '0');
    progressTrack.setAttribute('aria-valuemax', String(props.totalCount));
    progressTrack.setAttribute('aria-valuenow', String(props.currentIndex + 1));
    const fill = el('div', 'ciyu-progress-fill');
    const ratio = props.totalCount > 0 ? ((props.currentIndex + 1) / props.totalCount) * 100 : 0;
    fill.style.width = `${Math.min(100, Math.max(8, ratio))}%`;
    progressTrack.appendChild(fill);

    // 卡片主体（高对比稳定阅读层）
    const flashcard = el('article', 'ciyu-surface ciyu-flashcard');

    // FSRS-6 透明元认知状态条（当前可提取性 / 本轮回炉 / 跨夜巩固 / 考期收敛）
    const metaRow = el('div', 'ciyu-review-meta-row');
    const metaLeft = el('div', 'ciyu-review-meta-group');
    if (cardData.isRelearn) {
      metaLeft.appendChild(
        el('span', 'ciyu-review-pill ciyu-review-pill--relearn', '本轮回炉 · 再提取 1 次')
      );
    } else if (cardData.overnightConsolidated) {
      metaLeft.appendChild(
        el('span', 'ciyu-review-pill ciyu-review-pill--sleep', '跨夜巩固期')
      );
    }
    if (props.mode === 'cloze' && cardData.contextSourceLabel) {
      const ctxTone =
        cardData.contextStage === 'variation'
          ? 'ciyu-review-pill ciyu-review-pill--accent'
          : 'ciyu-review-pill';
      metaLeft.appendChild(
        el(
          'span',
          ctxTone,
          cardData.contextStage === 'variation'
            ? `多语境轮换 · ${cardData.contextSourceLabel}`
            : `初遇锚定 · ${cardData.contextSourceLabel}`
        )
      );
    }

    const metaRight = el('div', 'ciyu-review-meta-group');
    if (typeof cardData.retrievabilityPct === 'number') {
      const rPct = Math.max(0, Math.min(100, Math.round(cardData.retrievabilityPct)));
      const rTone =
        rPct >= 85
          ? 'ciyu-review-pill ciyu-review-pill--ok'
          : rPct >= 65
          ? 'ciyu-review-pill'
          : 'ciyu-review-pill ciyu-review-pill--warn';
      const rPill = el('span', rTone, `回忆度 ${rPct}%`);
      if (typeof cardData.stabilityDays === 'number' && cardData.stabilityDays > 0) {
        rPill.title = `FSRS-6 当前记忆稳定度约 ${cardData.stabilityDays.toFixed(1)} 天`;
      }
      metaRight.appendChild(rPill);
    } else {
      metaRight.appendChild(el('span', 'ciyu-review-pill', '新词初学'));
    }
    if (props.examCountdownLabel) {
      metaRight.appendChild(el('span', 'ciyu-review-pill ciyu-review-pill--accent', props.examCountdownLabel));
    }
    metaRow.append(metaLeft, metaRight);
    flashcard.appendChild(metaRow);

    const front = el('div', 'ciyu-flashcard-front');
    if (props.mode === 'word') {
      front.appendChild(el('h3', 'ciyu-flashcard-word', cardData.word));
      const meta = el('div', 'ciyu-phonetic-row');
      if (cardData.partOfSpeech) {
        meta.appendChild(el('span', 'ciyu-pos-tag', cardData.partOfSpeech));
      }
      if (cardData.phonetic) {
        meta.appendChild(el('span', 'ciyu-phonetic', cardData.phonetic));
      }

      const speakBtn = speechButton(cardData.word, Boolean(props.isSpeaking), () => callbacks.onSpeak?.(cardData.word));
      meta.appendChild(speakBtn);

      front.appendChild(meta);
    } else if (props.mode === 'listen') {
      front.appendChild(el('span', 'ciyu-section-label', '先听发音，在脑中回忆词形与释义'));
      const listenStage = el('div', 'ciyu-listen-stage');
      const playDisc = el(
        'button',
        props.isSpeaking
          ? 'ciyu-listen-play-disc ciyu-listen-play-disc--playing'
          : 'ciyu-listen-play-disc'
      );
      playDisc.type = 'button';
      playDisc.title = '播放发音（快捷键 R）';
      playDisc.appendChild(createIcon(props.isSpeaking ? 'volume-2' : 'play-solid', 'lg'));
      playDisc.addEventListener('click', () => callbacks.onSpeak?.(cardData.word));
      listenStage.appendChild(playDisc);

      const hintRow = el('div', 'ciyu-phonetic-row');
      if (cardData.partOfSpeech) {
        hintRow.appendChild(el('span', 'ciyu-pos-tag', cardData.partOfSpeech));
      }
      hintRow.appendChild(
        el(
          'span',
          'ciyu-toggle-desc',
          props.isSpeaking ? '正在朗读…' : '点按圆盘或按 R 重听'
        )
      );
      listenStage.appendChild(hintRow);
      front.appendChild(listenStage);

      // 首次切入该卡且未揭晓时，若视图可见则自动播音一次
      const speakKey = `${cardData.id}:${props.currentIndex}:${props.mode}`;
      if (!props.revealed && lastAutoSpokenKey !== speakKey) {
        lastAutoSpokenKey = speakKey;
        window.requestAnimationFrame(() => {
          if (!root.isConnected || root.hidden) return;
          const rect = root.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          callbacks.onSpeak?.(cardData.word);
        });
      }
    } else {
      front.appendChild(el('span', 'ciyu-section-label', '根据上下文回忆挖空词汇'));
      const clozeP = el('p', 'ciyu-cloze-sentence');
      if (cardData.maskedSentence === undefined) {
        appendClozeSentence(clozeP, cardData.sourceSentence, cardData.word, props.revealed);
      } else if (!cardData.maskedSentence) {
        clozeP.textContent = cardData.word;
        front.appendChild(el('span', 'ciyu-toggle-desc', '这张卡没有可挖空的原句或例句。'));
      } else if (props.revealed) {
        appendHighlightedText(clozeP, cardData.sourceSentence, cardData.word);
      } else {
        const parts = cardData.maskedSentence.split('_____');
        parts.forEach((part, index) => {
          if (index > 0) {
            const blank = el('span', 'ciyu-cloze-blank', '______');
            blank.setAttribute('aria-label', '待回忆词汇');
            clozeP.appendChild(blank);
          }
          clozeP.append(part);
        });
      }
      front.appendChild(clozeP);

      const hintRow = el('div', 'ciyu-phonetic-row');
      if (cardData.partOfSpeech) {
        hintRow.appendChild(el('span', 'ciyu-pos-tag', cardData.partOfSpeech));
      }
      if (cardData.phonetic && props.revealed) {
        hintRow.appendChild(el('span', 'ciyu-phonetic', cardData.phonetic));
      }
      front.appendChild(hintRow);
    }

    flashcard.appendChild(front);

    if (!props.revealed) {
      const revealWrap = el('div', 'ciyu-quick-picks');
      const revealBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-review-reveal-btn');
      revealBtn.type = 'button';
      revealBtn.append(
        createIcon('eye', 'sm'),
        el('span', undefined, '揭晓释义'),
        el('kbd', 'ciyu-kbd', 'Space')
      );
      revealBtn.addEventListener('click', () => callbacks.onReveal?.());
      revealWrap.appendChild(revealBtn);
      flashcard.appendChild(revealWrap);
    } else {
      const answer = el(
        'div',
        justRevealed
          ? 'ciyu-flashcard-answer ciyu-flashcard-answer--entering'
          : 'ciyu-flashcard-answer'
      );
      if (props.mode === 'cloze' || props.mode === 'listen') {
        const wordRow = el('div', 'ciyu-word-header');
        wordRow.appendChild(el('strong', 'ciyu-vocab-word', cardData.word));
        if (cardData.phonetic) {
          wordRow.appendChild(el('span', 'ciyu-phonetic', cardData.phonetic));
        }
        const speakBtn = speechButton(cardData.word, Boolean(props.isSpeaking), () => callbacks.onSpeak?.(cardData.word));
        wordRow.appendChild(speakBtn);
        answer.appendChild(wordRow);
      }

      answer.appendChild(el('p', 'ciyu-vocab-meaning', cardData.meaningZh));

      if (cardData.countability && cardData.countability.length > 0) {
        const cnBox = el('div', 'ciyu-review-cn-box');
        cnBox.appendChild(el('span', 'ciyu-section-label', '可数性（cn / un）'));
        const cnRows = el('div', 'ciyu-review-cn-rows');
        for (const line of cardData.countability) {
          const parsed = parseCountabilityLine(line);
          const row = el('div', 'ciyu-review-cn-item');
          if (parsed.tag) {
            row.appendChild(
              el(
                'span',
                parsed.tag === 'cn'
                  ? 'ciyu-cn-inline-pill ciyu-cn-inline-pill--cn'
                  : 'ciyu-cn-inline-pill ciyu-cn-inline-pill--un',
                parsed.tag
              )
            );
          }
          row.appendChild(el('span', 'ciyu-review-cn-text', parsed.text));
          cnRows.appendChild(row);
        }
        cnBox.appendChild(cnRows);
        answer.appendChild(cnBox);
      }

      if ((props.mode === 'word' || props.mode === 'listen') && cardData.sourceSentence) {
        const srcBox = el('div', 'ciyu-source-box');
        srcBox.appendChild(el('span', 'ciyu-section-label', '原句语境'));
        const quote = el('p', 'ciyu-source-quote');
        appendHighlightedText(quote, cardData.sourceSentence, cardData.word);
        srcBox.appendChild(quote);
        answer.appendChild(srcBox);
      }

      if (cardData.sourceNotePath) {
        const noteBtn = el('button', 'ciyu-note-link ciyu-note-link--start');
        noteBtn.type = 'button';
        noteBtn.append(
          createIcon('file-text', 'sm'),
          el('span', undefined, cardData.sourceNoteTitle ?? cardData.sourceNotePath)
        );
        noteBtn.addEventListener('click', () =>
          callbacks.onOpenSourceNote?.(cardData.sourceNotePath!)
        );
        answer.appendChild(noteBtn);
      }

      flashcard.appendChild(answer);
    }

    root.append(topbar, progressTrack);
    if (props.effortFeedback) {
      const fb = el('div', 'ciyu-effort-feedback');
      fb.append(createIcon('sparkles', 'sm'), el('span', undefined, props.effortFeedback));
      root.appendChild(fb);
    }
    root.appendChild(flashcard);

    // 揭晓后：悬浮液态玻璃反馈评分条
    if (props.revealed) {
      const ratingBar = el(
        'footer',
        justRevealed
          ? 'ciyu-glass ciyu-glass-refract ciyu-rating-grid ciyu-rating-grid--entering'
          : 'ciyu-glass ciyu-glass-refract ciyu-rating-grid'
      );
      ratingBar.setAttribute('role', 'toolbar');

      RATING_CONFIG.forEach((cfg, idx) => {
        const btn = el('button', cfg.className);
        btn.type = 'button';
        const top = el('span', 'ciyu-rate-head');
        const dot = el('span', 'ciyu-rate-dot');
        dot.setAttribute('aria-hidden', 'true');
        top.append(dot, el('span', 'ciyu-rate-label', cfg.label), el('kbd', 'ciyu-kbd', String(idx + 1)));
        btn.append(top, el('span', 'ciyu-rate-hint', cardData.intervals[cfg.key]));
        btn.addEventListener('click', () => callbacks.onRate?.(cardData.id, cfg.key));
        ratingBar.appendChild(btn);
      });

      root.appendChild(ratingBar);
    }
  }

  // 键盘快捷复习：Space/Enter 揭晓释义，1–4 快速评分，R 重听发音（捕获阶段监听，避免被页面滚动或后台听力视图截断）
  const onReviewKeydown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!root.isConnected || root.hidden) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (props.status !== 'active' || !props.currentCard) return;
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
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      callbacks.onSpeak?.(props.currentCard.word);
      return;
    }
    if (!props.revealed && (e.code === 'Space' || e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (activeEl && activeEl.tagName === 'BUTTON' && root.contains(activeEl)) {
        activeEl.blur();
      }
      callbacks.onReveal?.();
      return;
    }
    if (props.revealed && ['1', '2', '3', '4'].includes(e.key)) {
      const cfg = RATING_CONFIG[Number(e.key) - 1];
      if (cfg) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        callbacks.onRate?.(props.currentCard.id, cfg.key);
      }
    }
  };
  const keyDoc = root.ownerDocument;
  if (keyDoc) {
    keyDoc.addEventListener('keydown', onReviewKeydown, true);
  }

  render();

  return {
    element: root,
    update(nextProps) {
      props = nextProps;
      render();
    },
    destroy() {
      modeLensHandle?.destroy?.();
      modeLensHandle = null;
      if (keyDoc) {
        keyDoc.removeEventListener('keydown', onReviewKeydown, true);
      }
      root.remove();
    },
  };
}
