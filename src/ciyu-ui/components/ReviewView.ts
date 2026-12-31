import { appendClozeSentence, appendHighlightedText, applyCssProps, bindDocumentKeydown, cancelFrame, el, formatPhonetic, scheduleFrame } from '../dom';
import { parseCountabilityLine } from './CountabilityPopover';
import { speechButton, updateSpeechButton } from './LookupTools';
import { attachLiquidLens, syncStudyTabs, type LiquidLensHandle } from './LiquidSegmented';
import { createIcon } from '../icons';
import {
  hasBlockingOverlay,
  isEditableTarget,
  isFocusInScope,
  isVisiblePeerPresent,
  isImeComposing,
} from '../keyboard';
import { buildRetentionTrendCard } from './RetentionTrendCard';
import { playTactileTick } from '../tactile';
import type {
  ReviewForecastDay,
  ReviewMode,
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
  { key: 'easy', label: '轻松', className: 'ciyu-rate-btn ciyu-rate-btn--easy' },
  { key: 'good', label: '记得', className: 'ciyu-rate-btn ciyu-rate-btn--good' },
  { key: 'hard', label: '模糊', className: 'ciyu-rate-btn ciyu-rate-btn--hard' },
  { key: 'again', label: '忘记', className: 'ciyu-rate-btn ciyu-rate-btn--again' },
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

  scheduleFrame(arc, () => {
    scheduleFrame(arc, () => {
      arc.setAttribute('stroke-dashoffset', targetOffset.toFixed(2));
    });
  });
  return wrap;
}

function buildForecast7dChart(days?: ReviewForecastDay[]): HTMLElement | null {
  if (!Array.isArray(days) || days.length === 0) return null;
  const maxCount = Math.max(1, ...days.map((d) => d.count));
  const total7d = days.reduce((acc, d) => acc + d.count, 0);

  const box = el('div', 'ciyu-forecast-box');
  const head = el('div', 'ciyu-forecast-head');
  head.append(
    el('span', 'ciyu-section-label', '未来 7 天复习负荷'),
    el('span', 'ciyu-forecast-total', `共 ${total7d} 词`)
  );

  const grid = el('div', 'ciyu-forecast-grid');
  for (const day of days) {
    const col = el('div', 'ciyu-forecast-col');
    col.dataset.today = String(day.isToday);
    col.dataset.peak = String(day.isPeak);
    col.title = `${day.date}：预计 ${day.count} 词到期${day.isPeak ? '（高负荷波峰）' : ''}`;

    const countEl = el('span', 'ciyu-forecast-count', String(day.count));
    const track = el('div', 'ciyu-forecast-bar-track');
    const bar = el('div', 'ciyu-forecast-bar-fill');
    const pct = day.count > 0 ? Math.max(14, Math.round((day.count / maxCount) * 100)) : 0;
    bar.style.height = `${pct}%`;
    track.appendChild(bar);
    const labelEl = el('span', 'ciyu-forecast-label', day.label);

    col.append(countEl, track, labelEl);
    grid.appendChild(col);
  }
  box.append(head, grid);
  return box;
}

/**
 * 视图 4：「今日复习」卡片
 * 支持原词 / 挖空 / 听音 / 拼写四档主动回忆，揭晓后显示「忘记 / 模糊 / 记得 / 轻松」及下次复习间隔提示；
 * 完整补齐「无待复习」与「复习完成」状态与未来 7 天 FSRS 负荷预测。
 */
export function createReviewView(
  initialProps: ReviewViewProps,
  callbacks: ReviewViewCallbacks = {}
): UIComponentHandle<ReviewViewProps> {
  let props = initialProps;
  let modeLensHandle: LiquidLensHandle | null = null;
  let lastCardId: string | null = null;
  let lastRevealed = false;
  let lastMode: ReviewMode | null = null;
  let lastAutoSpokenKey: string | null = null;
  let spellCardId: string | null = null;
  let spellCursor = 0;
  let spellMistakes = 0;
  let spellPeeks = 0;
  let spellShakeTimer: number | null = null;
  let copiedSummaryTimer: number | null = null;
  let swipeCommitTimer: number | null = null;
  // 隐形提取耗时元记忆校准（Benjamin, Bjork & Schwartz 1998）+ 单手空格流防连按时间戳
  let latencyCardId: string | null = null;
  let cardShownAt = 0;
  let lastLatencySec: number | null = null;
  let revealedAt = 0;

  const isSpellAlpha = (ch: string): boolean => /[A-Za-z]/u.test(ch);
  const advanceSpellNonAlpha = (word: string, pos: number): number => {
    let idx = pos;
    while (idx < word.length && !isSpellAlpha(word[idx])) idx++;
    return idx;
  };

  const root = el('section', 'ciyu-review-view');
  // 触屏合成的 click 可能被浏览器移到附近按钮。比较实际按下点，只挡同一张卡的原地短连击。
  type Press = Pick<PointerEvent, 'timeStamp' | 'clientX' | 'clientY' | 'pointerType'>;
  let lastPress: Press | null = null;
  let revealPress: Press | null = null;
  root.addEventListener('pointerdown', ({ timeStamp, clientX, clientY, pointerType }) => {
    lastPress = { timeStamp, clientX, clientY, pointerType };
  }, true);
  function revealByClick(e: MouseEvent): void {
    revealPress = e.detail > 0 ? lastPress : null;
    lastPress = null;
    playTactileTick('flip');
    callbacks.onReveal?.();
  }

  function repeatedReveal(e: MouseEvent): boolean {
    if (!e.detail || !revealPress || !lastPress || lastPress.pointerType !== revealPress.pointerType) return false;
    const elapsed = lastPress.timeStamp - revealPress.timeStamp;
    const distance = Math.hypot(lastPress.clientX - revealPress.clientX, lastPress.clientY - revealPress.clientY);
    return elapsed >= 0 && distance <= 16 && (elapsed <= 250 || (e.detail > 1 && elapsed <= 550));
  }

  // 持久顶栏与 LiquidSegmented 外壳（切模式 / 翻卡 / 评分时不再销毁重建透镜与 ResizeObserver，120Hz 零闪跳）
  const reviewModes: ReadonlyArray<{ id: ReviewMode; label: string }> = [
    { id: 'word', label: '原词' },
    { id: 'cloze', label: '挖空' },
    { id: 'listen', label: '听音' },
    { id: 'spell', label: '拼写' },
  ];
  const persistentTopbar = el('div', 'ciyu-review-topbar');
  const persistentModeSwitch = el('div', 'ciyu-apple-segmented ciyu-review-mode-seg');
  persistentModeSwitch.setAttribute('role', 'tablist');
  // Arrow navigation stays in the tablist. A pointer pick still opens spell input.
  let navigatingModes = false;
  persistentModeSwitch.addEventListener('keydown', (event) => {
    navigatingModes = ['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key);
  });
  persistentModeSwitch.addEventListener('pointerdown', () => { navigatingModes = false; });
  const persistentModeBtns: HTMLButtonElement[] = reviewModes.map((m) => {
    const isAct = props.mode === m.id;
    const btn = el(
      'button',
      isAct ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      m.label
    );
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isAct));
    persistentModeSwitch.appendChild(btn);
    return btn;
  });
  modeLensHandle = attachLiquidLens({
    container: persistentModeSwitch,
    buttons: persistentModeBtns,
    activeIndex: Math.max(0, reviewModes.findIndex((m) => m.id === props.mode)),
    cacheKey: 'ciyu-review-mode',
    onSelect: (idx) => {
      const picked = reviewModes[idx]?.id;
      if (picked && picked !== props.mode) callbacks.onChangeMode?.(picked);
    },
  });
  const persistentProgressWrap = el('div', 'ciyu-review-progress-meta');
  persistentTopbar.append(persistentModeSwitch, persistentProgressWrap);

  const persistentProgressTrack = el('div', 'ciyu-progress-track ciyu-progress-track--hairline');
  persistentProgressTrack.setAttribute('role', 'progressbar');
  persistentProgressTrack.setAttribute('aria-valuemin', '0');
  const persistentProgressFill = el('div', 'ciyu-progress-fill');
  persistentProgressTrack.appendChild(persistentProgressFill);

  const bodyHost = el('div', 'ciyu-review-body-host');
  root.append(persistentTopbar, persistentProgressTrack, bodyHost);

  // 原地音频状态句柄：切朗读/原声播放态时不销毁重建整张复习卡片
  let activeSpeakBtns: HTMLButtonElement[] = [];
  let activeListenDisc: HTMLButtonElement | null = null;
  let activeListenHint: HTMLElement | null = null;
  let activeClipBtn: HTMLButtonElement | null = null;
  let completionAnalyticsOpen = false;
  let soundClipRate = 1;
  const SOUND_CLIP_RATES: ReadonlyArray<number> = [1, 0.8, 1.2];

  const formatClipTime = (sec: number): string => {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };

  const appendHighlightedSoundSentence = (
    container: HTMLElement,
    sentence: string,
    tips?: ReadonlyArray<{ chunk: string }>
  ): void => {
    const doc = container.ownerDocument;
    if (!tips?.length) {
      container.textContent = sentence;
      return;
    }
    const ranges: Array<[number, number]> = [];
    const lower = sentence.toLowerCase();
    for (const t of tips) {
      const phrase = String(t.chunk || '').replace(/‿/gu, ' ').trim().toLowerCase();
      if (phrase.length < 2) continue;
      const idx = lower.indexOf(phrase);
      if (idx >= 0) ranges.push([idx, idx + phrase.length]);
    }
    if (!ranges.length) {
      container.textContent = sentence;
      return;
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const [s, e] of ranges) {
      if (!merged.length || s > merged[merged.length - 1][1]) merged.push([s, e]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }
    let pos = 0;
    for (const [s, e] of merged) {
      if (s > pos) container.appendChild(doc.createTextNode(sentence.slice(pos, s)));
      container.appendChild(el('mark', 'ciyu-sound-link-mark', sentence.slice(s, e)));
      pos = e;
    }
    if (pos < sentence.length) container.appendChild(doc.createTextNode(sentence.slice(pos)));
  };

  // Only watch the owning window while a rating button has native focus.
  let focusGuard: MutationObserver | undefined;
  function stopFocusGuard(): void {
    focusGuard?.disconnect();
    focusGuard = undefined;
  }
  function guardRatingFocus(btn: HTMLButtonElement): void {
    stopFocusGuard();
    const doc = btn.ownerDocument;
    const Observer = doc.defaultView?.MutationObserver;
    const check = () => {
      if (!btn.isConnected || btn.ownerDocument !== doc || doc.activeElement !== btn) stopFocusGuard();
      else if (hasBlockingOverlay(doc)) {
        stopFocusGuard();
        btn.blur();
      }
    };
    if (Observer && doc.body) {
      focusGuard = new Observer(check);
      focusGuard.observe(doc.body, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ['hidden', 'class', 'role', 'aria-modal'],
      });
    }
    check();
  }

  // A sticky rating group can cover the answer even after native focus succeeds.
  // Move only the local scrollport, and only on reveal or a genuine resize.
  let answerResize: ResizeObserver | undefined;
  let answerFrame: number | undefined;
  function stopAnswerLayout(): void {
    answerResize?.disconnect();
    answerResize = undefined;
    if (answerFrame !== undefined) cancelFrame(root, answerFrame);
    answerFrame = undefined;
  }
  function watchAnswer(answer: HTMLElement, ratings: HTMLElement): void {
    let observedScroller: HTMLElement | null = null;
    const target = answer.querySelector<HTMLElement>('.ciyu-vocab-meaning') ?? answer;
    const fit = () => {
      if (answerFrame !== undefined) return;
      answerFrame = scheduleFrame(root, () => {
        answerFrame = undefined;
        if (!ratings.isConnected || !root.contains(ratings) || !props.revealed) return;
        const scroller = root.closest?.<HTMLElement>('.ciyu-sidebar-body, .ciyu-wide-study-body');
        if (!scroller) return;
        if (scroller !== observedScroller) {
          if (observedScroller) answerResize?.unobserve(observedScroller);
          observedScroller = scroller;
          answerResize?.observe(scroller);
        }
        const frame = scroller.getBoundingClientRect();
        const bar = ratings.getBoundingClientRect();
        const text = target.getBoundingClientRect();
        if (!bar.height || !text.height || !frame.height) return;
        const limit = Math.min(bar.top, frame.bottom) - 12;
        const excess = Math.ceil(text.bottom - limit);
        const room = Math.floor(text.top - frame.top - 10);
        if (excess > 0 && room > 0) scroller.scrollTop += Math.min(excess, room);
      });
    };
    const Observer = root.ownerDocument?.defaultView?.ResizeObserver;
    if (Observer) {
      answerResize = new Observer(fit);
      answerResize.observe(ratings);
      answerResize.observe(answer.parentElement ?? answer);
    }
    fit();
  }

  function render(): void {
    stopAnswerLayout();
    stopFocusGuard();
    activeSpeakBtns = [];
    activeListenDisc = null;
    activeListenHint = null;
    activeClipBtn = null;
    bodyHost.replaceChildren();

    // 1. 无待复习状态
    if (props.status === 'empty') {
      persistentTopbar.hidden = true;
      persistentProgressTrack.hidden = true;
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

      const emptyForecast = buildForecast7dChart(props.forecast7d);
      if (emptyForecast) card.appendChild(emptyForecast);

      // 今日冲刺包：单词复习通关后顺手接力到期错题（单屏唯一主 CTA，不再在下方重复放「清错题」）
      const hasEmptyRelay = Boolean((props.dueMistakeCount ?? 0) > 0 && callbacks.onGoToDueMistakes);
      if (hasEmptyRelay) {
        const sprintCount = Math.min(props.dueMistakeCount!, 3);
        const relayCard = el('div', 'ciyu-sprint-relay-card');
        const relayHead = el('div', 'ciyu-sprint-relay-head');
        relayHead.append(
          el('span', 'ciyu-sprint-relay-kicker', '⚡ 顺手冲刺 · 今日错题热身'),
          el('span', 'ciyu-sprint-relay-eta', '约 2 分钟')
        );
        relayCard.append(
          relayHead,
          el(
            'p',
            'ciyu-sprint-relay-desc',
            `你有 ${props.dueMistakeCount} 道近期高频错题到达遗忘临界点，趁热秒杀 ${sprintCount} 题？`
          )
        );
        const relayBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', `开始 ${sprintCount} 题重测`);
        relayBtn.type = 'button';
        relayBtn.addEventListener('click', () => callbacks.onGoToDueMistakes?.());
        relayCard.appendChild(relayBtn);
        card.appendChild(relayCard);
      }

      const actions = el('div', 'ciyu-quick-picks');
      if ((props.totalVocabCount ?? 0) > 0 && callbacks.onStartWarmupReview) {
        const warmupBtn = el(
          'button',
          hasEmptyRelay ? 'ciyu-btn ciyu-btn--glass ciyu-btn--sm' : 'ciyu-btn ciyu-btn--primary ciyu-btn--sm'
        );
        warmupBtn.type = 'button';
        warmupBtn.title = '按 FSRS 遗忘风险精选 5 个词提前热身，不影响原定计划';
        warmupBtn.append(createIcon('sparkles', 'sm'), el('span', undefined, '抢先热身 5 词'));
        warmupBtn.addEventListener('click', () => callbacks.onStartWarmupReview?.());
        actions.appendChild(warmupBtn);
      }
      const vocabBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
      vocabBtn.type = 'button';
      vocabBtn.append(createIcon('book-open', 'sm'), el('span', undefined, '浏览生词本'));
      vocabBtn.addEventListener('click', () => callbacks.onGoToVocabulary?.());
      actions.appendChild(vocabBtn);
      card.appendChild(actions);

      bodyHost.appendChild(card);
      return;
    }

    // 2. 复习完成状态（Apple Fitness 极简环 + 连续打卡/考期里程碑 + 顺手接力）
    if (props.status === 'completed') {
      persistentTopbar.hidden = true;
      persistentProgressTrack.hidden = true;
      if (lastCardId !== null) {
        playTactileTick('complete');
      }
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
          `今日清空 ${summary.totalReviewed} 词 · 稳固掌握 ${masteredCount} 词（${masteryPct}%），间隔重复曲线已同步更新。`
        )
      );

      // Things 3 级克制认知回报卡（3 项真实记忆收益，零廉价游戏化）
      const estStabilityGain = Math.max(
        1,
        Math.round(summary.easyCount * 6 + summary.goodCount * 3.5 + summary.hardCount * 1.2)
      );
      const stubbornCount = summary.againCount + summary.hardCount;
      const payoffStrip = el('div', 'ciyu-closure-payoff');
      const payoffItems: Array<{ value: string; label: string }> = [
        {
          value: `+${estStabilityGain} 天`,
          label: '预计总记忆稳固度',
        },
        {
          value: stubbornCount > 0 ? `${stubbornCount} 词` : '零失误',
          label: stubbornCount > 0 ? '今日重点攻坚' : '全组一次通关',
        },
        {
          value: (props.streakDays ?? 0) > 0 ? `${props.streakDays} 天` : `${summary.totalReviewed} 词`,
          label: (props.streakDays ?? 0) > 0 ? '连续心流保持' : '本轮清空词数',
        },
      ];
      for (const pItem of payoffItems) {
        const cell = el('div', 'ciyu-closure-payoff-cell');
        cell.append(
          el('span', 'ciyu-closure-payoff-val', pItem.value),
          el('span', 'ciyu-closure-payoff-lbl', pItem.label)
        );
        payoffStrip.appendChild(cell);
      }
      card.appendChild(payoffStrip);

      // 今日冲刺包：首屏紧跟核心收益呈现唯一主 CTA，不再在底部重复渲染第二个错题按钮
      const hasCompletedRelay = Boolean((props.dueMistakeCount ?? 0) > 0 && callbacks.onGoToDueMistakes);
      if (hasCompletedRelay) {
        const sprintCount = Math.min(props.dueMistakeCount!, 3);
        const relayCard = el('div', 'ciyu-sprint-relay-card');
        const relayHead = el('div', 'ciyu-sprint-relay-head');
        relayHead.append(
          el('span', 'ciyu-sprint-relay-kicker', '⚡ 顺手冲刺 · 今日错题热身'),
          el('span', 'ciyu-sprint-relay-eta', '约 2 分钟')
        );
        relayCard.append(
          relayHead,
          el(
            'p',
            'ciyu-sprint-relay-desc',
            `你有 ${props.dueMistakeCount} 道近期高频错题到达遗忘临界点，趁热秒杀 ${sprintCount} 题？`
          )
        );
        const relayBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', `开始 ${sprintCount} 题重测`);
        relayBtn.type = 'button';
        relayBtn.addEventListener('click', () => callbacks.onGoToDueMistakes?.());
        relayCard.appendChild(relayBtn);
        card.appendChild(relayCard);
      }

      // 渐进式披露：将 4 档详情、里程碑进度条、30 天留存曲线与 7 天预报收纳进可展开抽屉，告别完成态三屏滚到底
      const analyticsDrawer = el('div', 'ciyu-review-fold-wrap');
      const foldTrigger = el(
        'button',
        completionAnalyticsOpen ? 'ciyu-review-fold-trigger is-open' : 'ciyu-review-fold-trigger'
      );
      foldTrigger.type = 'button';
      foldTrigger.setAttribute('aria-expanded', String(completionAnalyticsOpen));
      const foldSummary = el(
        'span',
        'ciyu-review-fold-label',
        `评分详情 · 曲线与 7 天预报（轻松 ${summary.easyCount} · 记得 ${summary.goodCount} · 模糊 ${summary.hardCount} · 忘记 ${summary.againCount}）`
      );
      const foldArrow = el('span', 'ciyu-review-fold-arrow', completionAnalyticsOpen ? '收起 ▴' : '展开 ▾');
      foldTrigger.append(foldSummary, foldArrow);

      const analyticsBody = el('div', 'ciyu-review-fold-body');
      analyticsBody.hidden = !completionAnalyticsOpen;

      const milestonePills: string[] = [];
      if ((props.streakDays ?? 0) > 0) milestonePills.push(`连续打卡 ${props.streakDays} 天`);
      if (typeof props.todayRingPct === 'number') {
        milestonePills.push(
          props.todayRingPct >= 100 ? '今日学习环已闭合 ✓' : `今日学习环 ${props.todayRingPct}%`
        );
      }
      if (props.examCountdownLabel) milestonePills.push(props.examCountdownLabel);
      if (milestonePills.length > 0) {
        const milestoneBar = el('div', 'ciyu-review-milestones');
        for (const text of milestonePills) {
          milestoneBar.appendChild(el('span', 'ciyu-review-milestone-pill', text));
        }
        analyticsBody.appendChild(milestoneBar);
      }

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
      analyticsBody.appendChild(stats);

      if (props.vocabMilestone && props.vocabMilestone.totalCount > 0) {
        const ms = props.vocabMilestone;
        const msBox = el('div', 'ciyu-milestone-bar-box ciyu-milestone-bar-box--review');
        const msHead = el('div', 'ciyu-milestone-bar-head');
        msHead.append(
          el('span', 'ciyu-milestone-bar-title', `累计稳固掌握 · ${ms.masteredCount} / ${ms.nextTier} 词`),
          el('span', 'ciyu-milestone-bar-pct', `${ms.pct}%`)
        );
        const msTrack = el('div', 'ciyu-milestone-track');
        msTrack.setAttribute('role', 'progressbar');
        msTrack.setAttribute('aria-valuemin', '0');
        msTrack.setAttribute('aria-valuemax', '100');
        msTrack.setAttribute('aria-valuenow', String(ms.pct));
        const msFill = el('div', 'ciyu-milestone-fill');
        applyCssProps(msFill, { width: `${ms.pct}%` });
        msTrack.appendChild(msFill);
        const remain = Math.max(0, ms.nextTier - ms.masteredCount);
        msBox.append(
          msHead,
          msTrack,
          el(
            'span',
            'ciyu-milestone-bar-sub',
            ms.currentTier > 0
              ? `已突破 ${ms.currentTier} 词大关 · 距下一里程碑还差 ${remain} 词`
              : `再稳固 ${remain} 词即可解锁 ${ms.nextTier} 词里程碑`
          )
        );
        analyticsBody.appendChild(msBox);
      }

      if (props.trend30d && props.trend30d.totalReviews > 0) {
        analyticsBody.appendChild(buildRetentionTrendCard(props.trend30d, true));
      }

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
        analyticsBody.appendChild(distBar);
      }

      if (props.sleepConsolidationHint) {
        const sleepBox = el('div', 'ciyu-sleep-hint');
        sleepBox.append(createIcon('sparkles', 'sm'), el('span', undefined, props.sleepConsolidationHint));
        analyticsBody.appendChild(sleepBox);
      }

      const emptyForecast = buildForecast7dChart(props.forecast7d);
      if (emptyForecast) analyticsBody.appendChild(emptyForecast);

      foldTrigger.addEventListener('click', () => {
        completionAnalyticsOpen = !completionAnalyticsOpen;
        analyticsBody.hidden = !completionAnalyticsOpen;
        foldTrigger.classList.toggle('is-open', completionAnalyticsOpen);
        foldTrigger.setAttribute('aria-expanded', String(completionAnalyticsOpen));
        foldArrow.textContent = completionAnalyticsOpen ? '收起 ▴' : '展开 ▾';
      });
      analyticsDrawer.append(foldTrigger, analyticsBody);
      card.appendChild(analyticsDrawer);

      const actions = el('div', 'ciyu-quick-picks');
      const copySummaryBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
      copySummaryBtn.type = 'button';
      copySummaryBtn.append(createIcon('copy', 'sm'), el('span', undefined, '复制今日复盘'));
      copySummaryBtn.addEventListener('click', () => {
        const today = new Date();
        const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        const md = `- **词屿今日复习收口（${iso}）**：清空 ${summary.totalReviewed} 词 · 掌握率 ${masteryPct}%（轻松 ${summary.easyCount} · 记得 ${summary.goodCount} · 模糊 ${summary.hardCount} · 忘记 ${summary.againCount}）`;
        try {
          void navigator.clipboard?.writeText(md);
        } catch {
          // 忽略剪贴板受限
        }
        copySummaryBtn.textContent = '已复制 Markdown 摘要 ✓';
        if (copiedSummaryTimer !== null) window.clearTimeout(copiedSummaryTimer);
        copiedSummaryTimer = window.setTimeout(() => {
          copiedSummaryTimer = null;
          copySummaryBtn.replaceChildren(createIcon('copy', 'sm'), el('span', undefined, '复制今日复盘'));
        }, 1800);
      });

      if (!hasCompletedRelay && props.resumeExamTitle && callbacks.onResumeExam) {
        const examBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '继续真题');
        examBtn.type = 'button';
        examBtn.title = props.resumeExamTitle;
        examBtn.addEventListener('click', () => callbacks.onResumeExam?.());
        actions.appendChild(examBtn);
      }

      if ((props.totalVocabCount ?? 0) > 0 && callbacks.onStartWarmupReview) {
        const warmupMoreBtn = el(
          'button',
          !hasCompletedRelay && actions.children.length === 0
            ? 'ciyu-btn ciyu-btn--primary ciyu-btn--sm'
            : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm'
        );
        warmupMoreBtn.type = 'button';
        warmupMoreBtn.append(createIcon('sparkles', 'sm'), el('span', undefined, '抢先热身 5 词'));
        warmupMoreBtn.addEventListener('click', () => callbacks.onStartWarmupReview?.());
        actions.appendChild(warmupMoreBtn);
      }

      const vocabBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '返回生词本');
      vocabBtn.type = 'button';
      vocabBtn.addEventListener('click', () => callbacks.onGoToVocabulary?.());

      actions.append(copySummaryBtn, vocabBtn);
      if (props.canUndoLastRating && callbacks.onUndoLastRating) {
        const undoDoneBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '撤销上次评分 (Z)');
        undoDoneBtn.type = 'button';
        undoDoneBtn.addEventListener('click', () => callbacks.onUndoLastRating?.());
        actions.appendChild(undoDoneBtn);
      }
      card.appendChild(actions);
      bodyHost.appendChild(card);
      return;
    }

    // 3. 活跃复习态
    const cardData = props.currentCard;
    if (!cardData) return;
    persistentTopbar.hidden = false;
    persistentProgressTrack.hidden = false;
    const justRevealed = Boolean(
      props.revealed && lastCardId === cardData.id && !lastRevealed
    );
    const isNewCardSlide = Boolean(lastCardId !== null && lastCardId !== cardData.id);
    const reopenedSameCard = Boolean(
      !props.revealed && lastCardId === cardData.id && (lastRevealed || lastMode !== props.mode)
    );
    if (lastCardId !== cardData.id || reopenedSameCard) revealPress = null;
    lastCardId = cardData.id;
    lastRevealed = Boolean(props.revealed);
    lastMode = props.mode;

    if (!props.revealed) {
      const isVisibleNow = Boolean(root.isConnected && !root.hidden && root.getBoundingClientRect().width > 0);
      if (latencyCardId !== cardData.id || reopenedSameCard || (cardShownAt === 0 && isVisibleNow)) {
        latencyCardId = cardData.id;
        cardShownAt = isVisibleNow ? (typeof performance !== 'undefined' ? performance.now() : Date.now()) : 0;
        lastLatencySec = null;
      }
    } else if (justRevealed || (latencyCardId === cardData.id && lastLatencySec === null && cardShownAt > 0)) {
      if (justRevealed) revealedAt = Date.now();
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      lastLatencySec = cardShownAt > 0 ? Math.max(0.1, (nowMs - cardShownAt) / 1000) : null;
    }

    // 同步持久顶栏与极细进度条（零销毁重建 LiquidSegmented）
    const activeModeIdx = Math.max(0, reviewModes.findIndex((m) => m.id === props.mode));
    persistentModeBtns.forEach((b, idx) => {
      const isAct = idx === activeModeIdx;
      b.classList.toggle('ciyu-apple-seg-btn--active', isAct);
      b.setAttribute('aria-selected', String(isAct));
    });
    syncStudyTabs(persistentModeSwitch, bodyHost, activeModeIdx, '复习模式');
    modeLensHandle?.setActive(activeModeIdx);

    persistentProgressWrap.replaceChildren();
    persistentProgressWrap.appendChild(
      el(
        'span',
        'ciyu-progress-label',
        `${Math.min(props.currentIndex + 1, props.totalCount)} / ${props.totalCount}`
      )
    );
    if (props.sprintSize && props.totalCount > props.sprintSize) {
      const spCur = Math.min(props.sprintSize, Math.max(1, props.sprintCurrent ?? 1));
      persistentProgressWrap.appendChild(
        el('span', 'ciyu-review-pill ciyu-sprint-pill', `本组 ${spCur}/${props.sprintSize}`)
      );
    }
    if (props.relearnPendingCount && props.relearnPendingCount > 0) {
      persistentProgressWrap.appendChild(
        el('span', 'ciyu-review-pill ciyu-review-pill--relearn', `回炉 ${props.relearnPendingCount}`)
      );
    }

    persistentProgressTrack.setAttribute('aria-valuemax', String(props.totalCount));
    persistentProgressTrack.setAttribute('aria-valuenow', String(props.currentIndex + 1));
    const ratio = props.totalCount > 0 ? ((props.currentIndex + 1) / props.totalCount) * 100 : 0;
    persistentProgressFill.style.width = `${Math.min(100, Math.max(6, ratio))}%`;

    // 卡片主体（高对比稳定阅读层；未揭晓时轻点卡片任意空白区即可直接翻面；切卡时丝滑横移入场）
    const flashcardCls = [
      'ciyu-surface',
      'ciyu-flashcard',
      !props.revealed ? 'ciyu-flashcard--tappable' : '',
      isNewCardSlide ? 'ciyu-flashcard--entering' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const flashcard = el('article', flashcardCls);
    const isSoundCard = Boolean(cardData.soundCard && cardData.audioClip);
    flashcard.setAttribute(
      'aria-label',
      props.revealed ? `复习卡片：${cardData.word}，已揭晓释义`
        : isSoundCard ? '原声声音卡，先听原声再按空格或点击揭晓原文'
        : props.mode === 'word' ? `复习卡片：${cardData.word}，按空格或点击揭晓释义`
        : props.mode === 'spell' ? '拼写复习卡，请输入单词'
        : `${reviewModes[activeModeIdx].label}复习卡，按空格或点击揭晓释义`
    );
    if (!props.revealed && (isSoundCard || props.mode !== 'spell')) {
      flashcard.addEventListener('click', (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a, input, textarea, select')) return;
        const sel = root.ownerDocument?.getSelection?.();
        if (sel && !sel.isCollapsed) return;
        revealByClick(e);
      });
    }

    // 揭晓后：iPad / 触控板 / 鼠标物理跟手左滑（忘记）与右滑（记得）手势（纵向滚动零抢占）
    if (props.revealed && callbacks.onRate) {
      const swipeLeftStamp = el('span', 'ciyu-swipe-stamp ciyu-swipe-stamp--again', '← 忘记');
      const swipeRightStamp = el('span', 'ciyu-swipe-stamp ciyu-swipe-stamp--good', '记得 →');
      swipeLeftStamp.setAttribute('aria-hidden', 'true');
      swipeRightStamp.setAttribute('aria-hidden', 'true');
      flashcard.append(swipeLeftStamp, swipeRightStamp);

      const SWIPE_THRESHOLD = 84;
      let swipe: {
        pointerId: number;
        startX: number;
        startY: number;
        dx: number;
        locked: 'none' | 'x' | 'y';
        rafId: number | null;
      } | null = null;

      const applySwipeFrame = () => {
        if (!swipe) return;
        swipe.rafId = null;
        const dx = swipe.dx;
        const clampedDx = Math.max(-150, Math.min(150, dx));
        const rot = clampedDx * 0.032;
        applyCssProps(flashcard, {
          transform: `translate3d(${clampedDx.toFixed(1)}px, 0, 0) rotate(${rot.toFixed(2)}deg)`,
        });
        const progress = Math.min(1, Math.abs(clampedDx) / SWIPE_THRESHOLD);
        applyCssProps(swipeLeftStamp, { opacity: clampedDx < -12 ? progress.toFixed(2) : '0' });
        applyCssProps(swipeRightStamp, { opacity: clampedDx > 12 ? progress.toFixed(2) : '0' });
      };

      flashcard.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a, input, textarea, select, kbd')) return;
        const sel = root.ownerDocument?.getSelection?.();
        if (sel && !sel.isCollapsed) return;
        swipe = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          dx: 0,
          locked: 'none',
          rafId: null,
        };
      });

      flashcard.addEventListener('pointermove', (e) => {
        if (!swipe || e.pointerId !== swipe.pointerId) return;
        const dx = e.clientX - swipe.startX;
        const dy = e.clientY - swipe.startY;
        if (swipe.locked === 'none') {
          if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
            swipe.locked = 'y';
            return;
          }
          if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
            swipe.locked = 'x';
            flashcard.classList.remove('ciyu-flashcard--spring-back');
            flashcard.classList.add('ciyu-flashcard--swiping');
            flashcard.setPointerCapture?.(e.pointerId);
          } else {
            return;
          }
        }
        if (swipe.locked !== 'x') return;
        swipe.dx = dx;
        if (swipe.rafId === null) {
          swipe.rafId = scheduleFrame(root, applySwipeFrame);
        }
      });

      const finishSwipe = (e: PointerEvent, cancelled = false) => {
        if (!swipe || e.pointerId !== swipe.pointerId) return;
        if (swipe.rafId !== null) {
          cancelFrame(root, swipe.rafId);
          swipe.rafId = null;
        }
        const wasHorizontal = swipe.locked === 'x';
        const finalDx = swipe.dx;
        swipe = null;
        if (flashcard.hasPointerCapture?.(e.pointerId)) {
          flashcard.releasePointerCapture(e.pointerId);
        }
        if (!wasHorizontal) return;
        flashcard.classList.remove('ciyu-flashcard--swiping');

        if (!cancelled && Math.abs(finalDx) >= SWIPE_THRESHOLD) {
          const rating: ReviewRating = finalDx > 0 ? 'good' : 'again';
          const flyX = finalDx > 0 ? 156 : -156;
          const flyRot = finalDx > 0 ? 5.5 : -5.5;
          flashcard.classList.add('ciyu-flashcard--fly-out');
          applyCssProps(flashcard, {
            transform: `translate3d(${flyX}px, 0, 0) rotate(${flyRot}deg)`,
            opacity: '0',
          });
          if (swipeCommitTimer !== null) window.clearTimeout(swipeCommitTimer);
          swipeCommitTimer = window.setTimeout(() => {
            swipeCommitTimer = null;
            if (root.isConnected) {
              playTactileTick(rating === 'good' ? 'rate-good' : 'rate-hard');
              callbacks.onRate?.(cardData.id, rating);
            }
          }, 135);
          return;
        }

        // 未越阈值：临界阻尼弹性回中，回正后清空 transform 释放合成层
        flashcard.classList.add('ciyu-flashcard--spring-back');
        applyCssProps(flashcard, { transform: 'translate3d(0, 0, 0)' });
        applyCssProps(swipeLeftStamp, { opacity: '0' });
        applyCssProps(swipeRightStamp, { opacity: '0' });
        if (swipeCommitTimer !== null) window.clearTimeout(swipeCommitTimer);
        swipeCommitTimer = window.setTimeout(() => {
          swipeCommitTimer = null;
          if (!flashcard.isConnected) return;
          flashcard.classList.remove('ciyu-flashcard--spring-back');
          applyCssProps(flashcard, { transform: '' });
        }, 230);
      };

      flashcard.addEventListener('pointerup', (e) => finishSwipe(e, false));
      flashcard.addEventListener('pointercancel', (e) => finishSwipe(e, true));
    }

    // FSRS-6 透明元认知状态条（当前可提取性 / 本轮回炉 / 跨夜巩固 / 考期收敛）
    const metaRow = el('div', 'ciyu-review-meta-row');
    const metaLeft = el('div', 'ciyu-review-meta-group');
    if (isSoundCard) {
      metaLeft.appendChild(el('span', 'ciyu-review-pill ciyu-review-pill--accent', '原声声音卡'));
      for (const cTag of (cardData.soundCard?.causes ?? []).slice(0, 2)) {
        metaLeft.appendChild(el('span', 'ciyu-review-pill ciyu-review-pill--warn', cTag));
      }
    }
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
      metaLeft.appendChild(el('span', 'ciyu-review-pill ciyu-due', '新词初学'));
    }
    if (props.examCountdownLabel) {
      metaRight.appendChild(el('span', 'ciyu-review-pill ciyu-review-pill--accent', props.examCountdownLabel));
    }
    if (props.canUndoLastRating && callbacks.onUndoLastRating) {
      const undoBtn = el('button', 'ciyu-icon-btn ciyu-review-quick-btn');
      undoBtn.type = 'button';
      undoBtn.title = '撤销上一张卡片评分（快捷键 Z / ⌘Z）';
      undoBtn.setAttribute('aria-label', '撤销上一张评分');
      undoBtn.appendChild(createIcon('undo-2', 'sm'));
      undoBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onUndoLastRating?.();
      });
      metaRight.appendChild(undoBtn);
    }
    if (callbacks.onEditCard) {
      const editBtn = el('button', 'ciyu-icon-btn ciyu-review-quick-btn');
      editBtn.type = 'button';
      editBtn.title = '原地编辑当前生词卡（快捷键 E）';
      editBtn.setAttribute('aria-label', '编辑当前生词卡');
      editBtn.appendChild(createIcon('pencil', 'sm'));
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onEditCard?.(cardData.id);
      });
      metaRight.appendChild(editBtn);
    }
    metaRow.append(metaLeft, metaRight);
    flashcard.appendChild(metaRow);

    const front = el('div', 'ciyu-flashcard-front');
    if (isSoundCard && cardData.audioClip) {
      const clip = cardData.audioClip;
      const clipDur = Math.max(0.1, clip.endSec - clip.startSec);
      front.appendChild(
        el(
          'span',
          'ciyu-section-label',
          props.revealed ? '对照文本再听原声，巩固连读与弱读' : '先盲听真题原声片段，在脑中还原句子'
        )
      );
      const listenStage = el('div', 'ciyu-listen-stage');
      const clipPlaying = Boolean(props.isPlayingAudioClip);
      const playDisc = el(
        'button',
        clipPlaying
          ? 'ciyu-listen-play-disc ciyu-listen-play-disc--playing'
          : 'ciyu-listen-play-disc'
      );
      playDisc.type = 'button';
      playDisc.setAttribute('aria-label', clipPlaying ? '停止播放原声片段' : '播放原声片段');
      playDisc.title = '播放/暂停真题原声片段（快捷键 R）';
      playDisc.appendChild(createIcon(clipPlaying ? 'volume-2' : 'play-solid', 'lg'));
      playDisc.addEventListener('click', (ev) => {
        ev.stopPropagation();
        callbacks.onPlayAudioClip?.(clip, soundClipRate);
      });
      activeListenDisc = playDisc;
      listenStage.appendChild(playDisc);

      const hintRow = el('div', 'ciyu-phonetic-row');
      const listenHintEl = el(
        'span',
        'ciyu-toggle-desc',
        clipPlaying ? '正在播放真题原声…' : '点按圆盘或按 R 重听'
      );
      activeListenHint = listenHintEl;
      const rangeSpan = el(
        'span',
        'ciyu-review-clip-src',
        `${formatClipTime(clip.startSec)}–${formatClipTime(clip.endSec)} · ${clipDur.toFixed(1)}s`
      );
      const rateBtn = el('button', 'ciyu-mini-btn ciyu-sound-rate-btn', `${soundClipRate.toFixed(1)}×`);
      rateBtn.type = 'button';
      rateBtn.setAttribute('aria-label', '切换原声播放倍速');
      rateBtn.title = '切换声音卡原声播放倍速（1.0× / 0.8× / 1.2×）';
      rateBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const curIdx = SOUND_CLIP_RATES.indexOf(soundClipRate);
        soundClipRate = SOUND_CLIP_RATES[(curIdx + 1) % SOUND_CLIP_RATES.length] ?? 1;
        rateBtn.textContent = `${soundClipRate.toFixed(1)}×`;
        if (props.isPlayingAudioClip) {
          callbacks.onPlayAudioClip?.(clip, soundClipRate);
        }
      });
      hintRow.append(listenHintEl, rangeSpan, rateBtn);
      listenStage.appendChild(hintRow);
      front.appendChild(listenStage);

      const soundAutoKey = `sound:${cardData.id}:${props.currentIndex}`;
      if (!props.revealed && lastAutoSpokenKey !== soundAutoKey && callbacks.onPlayAudioClip) {
        lastAutoSpokenKey = soundAutoKey;
        scheduleFrame(root, () => {
          if (!playDisc.isConnected || root.hidden || props.revealed) return;
          const rect = root.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          callbacks.onPlayAudioClip?.(clip, soundClipRate);
        });
      }
    } else if (props.mode === 'word') {
      front.appendChild(el('h3', 'ciyu-flashcard-word', cardData.word));
      const meta = el('div', 'ciyu-phonetic-row');
      if (cardData.partOfSpeech) {
        meta.appendChild(el('span', 'ciyu-pos-tag', cardData.partOfSpeech));
      }
      if (cardData.phonetic) {
        const formattedPh = formatPhonetic(cardData.phonetic);
        if (formattedPh) meta.appendChild(el('span', 'ciyu-phonetic', formattedPh));
      }

      const speakBtn = speechButton(cardData.word, Boolean(props.isSpeaking), () => callbacks.onSpeak?.(cardData.word));
      activeSpeakBtns.push(speakBtn);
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
      activeListenDisc = playDisc;
      listenStage.appendChild(playDisc);

      const hintRow = el('div', 'ciyu-phonetic-row');
      if (cardData.partOfSpeech) {
        hintRow.appendChild(el('span', 'ciyu-pos-tag', cardData.partOfSpeech));
      }
      const listenHintEl = el(
        'span',
        'ciyu-toggle-desc',
        props.isSpeaking ? '正在朗读…' : '点按圆盘或按 R 重听'
      );
      activeListenHint = listenHintEl;
      hintRow.appendChild(listenHintEl);
      listenStage.appendChild(hintRow);
      front.appendChild(listenStage);

      // 首次切入该卡且未揭晓时，若视图可见则自动播音一次
      const speakKey = `${cardData.id}:${props.currentIndex}:${props.mode}`;
      if (!props.revealed && lastAutoSpokenKey !== speakKey) {
        lastAutoSpokenKey = speakKey;
        scheduleFrame(root, () => {
          if (!playDisc.isConnected || root.hidden || props.mode !== 'listen' || props.revealed) return;
          const rect = root.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          callbacks.onSpeak?.(cardData.word);
        });
      }
    } else if (props.mode === 'spell') {
      const targetWord = cardData.word.trim();
      const alphaCount = targetWord.replace(/[^A-Za-z]/gu, '').length;
      if (spellCardId !== cardData.id || reopenedSameCard) {
        spellCardId = cardData.id;
        spellCursor = advanceSpellNonAlpha(targetWord, 0);
        spellMistakes = 0;
        spellPeeks = 0;
      }
      const promptGloss = cardData.meaningZh
        .split(/\r?\n/u)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(' · ');

      const spellHead = el('div', 'ciyu-spell-prompt-head');
      if (cardData.partOfSpeech) {
        spellHead.appendChild(el('span', 'ciyu-pos-tag', cardData.partOfSpeech));
      }
      spellHead.appendChild(el('span', 'ciyu-spell-prompt-zh', promptGloss));
      const speakSpellBtn = speechButton(props.revealed ? cardData.word : '', Boolean(props.isSpeaking), () =>
        callbacks.onSpeak?.(cardData.word)
      );
      activeSpeakBtns.push(speakSpellBtn);
      spellHead.appendChild(speakSpellBtn);
      front.appendChild(spellHead);

      if (alphaCount === 0) {
        front.appendChild(
          el('span', 'ciyu-toggle-desc', '该词条不含英文字母，请直接点击下方「揭晓释义」复习。')
        );
      } else {
      const slotsWrap = el('div', 'ciyu-spell-slots');
      slotsWrap.setAttribute('aria-label', '拼写输入槽位');
      if (targetWord.length >= 9) slotsWrap.dataset.len = 'long';

      const renderSlots = (): void => {
        slotsWrap.replaceChildren();
        for (let i = 0; i < targetWord.length; i++) {
          const ch = targetWord[i];
          const isAlpha = isSpellAlpha(ch);
          const filled = props.revealed || !isAlpha || i < spellCursor;
          const isCurrent = !props.revealed && i === spellCursor;
          const slotCls = [
            'ciyu-spell-slot',
            !isAlpha ? 'ciyu-spell-slot--punct' : '',
            filled && isAlpha ? 'ciyu-spell-slot--filled' : '',
            isCurrent ? 'ciyu-spell-slot--active' : '',
          ]
            .filter(Boolean)
            .join(' ');
          slotsWrap.appendChild(el('span', slotCls, filled ? ch : ''));
        }
      };
      renderSlots();
      front.appendChild(slotsWrap);

      if (!props.revealed) {
        // 沉浸无框字母槽焦点捕获器：告别字母槽下方的多余丑输入框，点任意字母槽即刻盲打
        const spellInput = el('input', 'ciyu-spell-hidden-input');
        spellInput.type = 'text';
        spellInput.autocomplete = 'off';
        spellInput.autocapitalize = 'none';
        spellInput.spellcheck = false;
        spellInput.setAttribute('aria-label', '直接键入拼写（Tab 提示 1 字母）');

        const formatSpellStat = (): string =>
          spellMistakes > 0 || spellPeeks > 0
            ? `错 ${spellMistakes} · 提示 ${spellPeeks}`
            : `直接键入 · ${alphaCount} 字母`;
        const spellMetaEl = el('span', 'ciyu-spell-meta', formatSpellStat());

        const triggerShake = (): void => {
          const activeSlot = slotsWrap.querySelector<HTMLElement>('.ciyu-spell-slot--active');
          const shakeTarget = activeSlot ?? slotsWrap;
          shakeTarget.classList.remove('ciyu-spell-slots--shake');
          void shakeTarget.offsetWidth;
          shakeTarget.classList.add('ciyu-spell-slots--shake');
          if (spellShakeTimer !== null) window.clearTimeout(spellShakeTimer);
          spellShakeTimer = window.setTimeout(() => {
            shakeTarget.classList.remove('ciyu-spell-slots--shake');
            spellShakeTimer = null;
          }, 260);
        };

        const handleTypedChar = (rawChar: string): void => {
          if (props.revealed || spellCursor >= targetWord.length) return;
          const ch = rawChar.slice(-1);
          if (!isSpellAlpha(ch)) return;
          const expected = targetWord[spellCursor];
          if (ch.toLowerCase() === expected.toLowerCase()) {
            spellCursor = advanceSpellNonAlpha(targetWord, spellCursor + 1);
            renderSlots();
            if (spellCursor >= targetWord.length) {
              callbacks.onSpeak?.(cardData.word);
              callbacks.onReveal?.();
            }
          } else {
            spellMistakes++;
            spellMetaEl.textContent = formatSpellStat();
            triggerShake();
          }
        };

        const peekOneLetter = (): void => {
          if (props.revealed || spellCursor >= targetWord.length) return;
          spellPeeks++;
          spellMetaEl.textContent = formatSpellStat();
          spellCursor = advanceSpellNonAlpha(targetWord, spellCursor + 1);
          renderSlots();
          if (spellCursor >= targetWord.length) {
            callbacks.onSpeak?.(cardData.word);
            callbacks.onReveal?.();
          }
        };

        spellInput.addEventListener('keydown', (e: KeyboardEvent) => {
          if (e.metaKey || e.ctrlKey || e.altKey || isImeComposing(e)) return;
          if (e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            peekOneLetter();
            return;
          }
          if (e.key === 'Backspace') {
            e.preventDefault();
            e.stopPropagation();
            if (spellCursor > 0) {
              let prev = spellCursor - 1;
              while (prev > 0 && !isSpellAlpha(targetWord[prev])) prev--;
              spellCursor = prev;
              renderSlots();
            }
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) callbacks.onReveal?.();
            return;
          }
          if (e.key.length === 1 && isSpellAlpha(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            handleTypedChar(e.key);
          }
        });
        // 兼容移动端 / 输入法合成输入
        spellInput.addEventListener('input', () => {
          const val = spellInput.value;
          spellInput.value = '';
          for (const ch of val) {
            if (isSpellAlpha(ch)) handleTypedChar(ch);
          }
        });

        slotsWrap.addEventListener('click', () => spellInput.focus());

        const spellControls = el('div', 'ciyu-spell-controls');
        const peekBtn = el('button', 'ciyu-mini-btn', '提示 1 字母 (Tab)');
        peekBtn.type = 'button';
        peekBtn.addEventListener('click', () => {
          peekOneLetter();
          spellInput.focus();
        });
        spellControls.append(peekBtn, spellMetaEl);

        front.append(spellInput, spellControls);

        scheduleFrame(root, () => {
          if (!spellInput.isConnected || root.hidden || (navigatingModes && persistentModeSwitch.contains(root.ownerDocument.activeElement))) return;
          const r = root.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) spellInput.focus();
        });
      }
      }
    } else {
      front.classList.add('ciyu-recall');
      if (props.revealed) front.classList.add('ciyu-recall--open');
      front.appendChild(el('span', 'ciyu-section-label', '根据语境，回忆缺失的单词'));
      const clozeP = el('p', 'ciyu-cloze-sentence');
      if (cardData.maskedSentence === undefined) {
        appendClozeSentence(clozeP, cardData.sourceSentence, cardData.word, props.revealed);
      } else if (!cardData.maskedSentence) {
        clozeP.textContent = props.revealed ? cardData.word : '_____';
        front.appendChild(el('span', 'ciyu-toggle-desc', '这张卡没有可挖空的原句或例句。'));
      } else if (props.revealed) {
        appendHighlightedText(clozeP, cardData.sourceSentence, cardData.word);
      } else {
        const parts = cardData.maskedSentence.split('_____');
        parts.forEach((part, index) => {
          if (index === 0) {
            if (part) clozeP.append(part);
            return;
          }
          // 将挖空槽与紧随其后的标点（如句尾句号 .）绑定在同一 nowrap 单元，彻底消灭句号孤立换行
          const punctMatch = /^([.,!?;:）)"”’]+)/u.exec(part);
          const leadingPunct = punctMatch ? punctMatch[1] : '';
          const rest = leadingPunct ? part.slice(leadingPunct.length) : part;
          const unit = el('span', 'ciyu-cloze-unit');
          const blank = el('span', 'ciyu-cloze-blank', '______');
          blank.setAttribute('aria-label', '待回忆词汇');
          unit.append(blank);
          if (leadingPunct) unit.append(document.createTextNode(leadingPunct));
          clozeP.appendChild(unit);
          if (rest) clozeP.append(rest);
        });
      }
      front.appendChild(clozeP);

      const hintRow = el('div', 'ciyu-phonetic-row');
      if (cardData.partOfSpeech) {
        hintRow.appendChild(el('span', 'ciyu-pos-tag', cardData.partOfSpeech));
      }
      if (hintRow.childElementCount > 0) {
        front.appendChild(hintRow);
      }
    }

    flashcard.appendChild(front);

    if (!props.revealed) {
      const revealWrap = el('div', 'ciyu-quick-picks');
      const revealBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-review-reveal-btn');
      revealBtn.type = 'button';
      revealBtn.append(
        createIcon('eye', 'sm'),
        el('span', undefined, isSoundCard ? '揭晓原文与误听对照' : '揭晓释义'),
        el('kbd', 'ciyu-kbd', !isSoundCard && props.mode === 'spell' ? 'Enter' : 'Space')
      );
      revealBtn.addEventListener('click', revealByClick);
      revealWrap.appendChild(revealBtn);
      flashcard.appendChild(revealWrap);
    } else {
      const answer = el(
        'div',
        justRevealed
          ? 'ciyu-flashcard-answer ciyu-flashcard-answer--entering'
          : 'ciyu-flashcard-answer'
      );
      if (isSoundCard) {
        const sentP = el('p', 'ciyu-segment-en ciyu-sound-review-en');
        appendHighlightedSoundSentence(sentP, cardData.word, cardData.soundCard?.phoneticTips);
        answer.appendChild(sentP);
        if (cardData.meaningZh) {
          answer.appendChild(el('p', 'ciyu-vocab-meaning', cardData.meaningZh));
        }
        const misheard = cardData.soundCard?.misheard?.trim();
        const phonTips = cardData.soundCard?.phoneticTips ?? [];
        if (misheard || phonTips.length > 0) {
          const cmp = el('div', 'ciyu-answer-box');
          if (misheard) {
            const mRow = el('div', 'ciyu-phonetic-row');
            mRow.append(
              el('span', 'ciyu-section-label', '上次误听'),
              el('span', 'ciyu-sound-misheard', misheard)
            );
            cmp.appendChild(mRow);
          }
          if (phonTips.length > 0) {
            const pList = el('div', 'ciyu-delete-target-box');
            for (const tipItem of phonTips.slice(0, 4)) {
              const pRow = el('div', 'ciyu-phonetic-row');
              pRow.appendChild(el('strong', 'ciyu-segment-en', tipItem.chunk));
              if (tipItem.ipa) pRow.appendChild(el('span', 'ciyu-phonetic', tipItem.ipa));
              pRow.appendChild(el('span', 'ciyu-toggle-desc', tipItem.tip));
              pList.appendChild(pRow);
            }
            cmp.appendChild(pList);
          }
          answer.appendChild(cmp);
        }
        if (cardData.audioClip?.paperTitle) {
          answer.appendChild(el('div', 'ciyu-review-clip-src', `真题原声 · ${cardData.audioClip.paperTitle}`));
        }
      } else {
        if (props.mode === 'cloze' || props.mode === 'listen' || props.mode === 'spell') {
          const wordRow = el('div', 'ciyu-phonetic-row ciyu-answer-word');
          wordRow.appendChild(el('strong', 'ciyu-vocab-word', cardData.word));
          if (cardData.phonetic) {
            const formattedPh = formatPhonetic(cardData.phonetic);
            if (formattedPh) wordRow.appendChild(el('span', 'ciyu-phonetic', formattedPh));
          }
          if (props.mode !== 'spell') {
            const speakBtn = speechButton(cardData.word, Boolean(props.isSpeaking), () => callbacks.onSpeak?.(cardData.word));
            activeSpeakBtns.push(speakBtn);
            wordRow.appendChild(speakBtn);
          }
          answer.appendChild(wordRow);
        }

        if (props.mode !== 'spell') {
          answer.appendChild(el('p', 'ciyu-vocab-meaning', cardData.meaningZh));
        }

        if (cardData.audioClip && callbacks.onPlayAudioClip) {
          const clipRow = el('div', 'ciyu-review-clip-row');
          const clipBtn = el(
            'button',
            props.isPlayingAudioClip
              ? 'ciyu-audio-clip-pill ciyu-audio-clip-pill--playing'
              : 'ciyu-audio-clip-pill'
          );
          clipBtn.type = 'button';
          clipBtn.title = `播放原声例句切片（快捷键 Shift+R）${cardData.audioClip.paperTitle ? ` · ${cardData.audioClip.paperTitle}` : ''}`;
          clipBtn.append(
            createIcon(props.isPlayingAudioClip ? 'volume-2' : 'play', 'sm'),
            el('span', undefined, props.isPlayingAudioClip ? '原声例句播放中…' : '原声例句'),
            el('kbd', 'ciyu-kbd', '⇧R')
          );
          clipBtn.addEventListener('click', () => {
            const current = props.currentCard;
            if (current?.id === cardData.id && current.audioClip && activeClipBtn === clipBtn) {
              callbacks.onPlayAudioClip?.(current.audioClip);
            }
          });
          activeClipBtn = clipBtn;
          clipRow.appendChild(clipBtn);
          if (cardData.audioClip.paperTitle) {
            clipRow.appendChild(el('span', 'ciyu-review-clip-src', cardData.audioClip.paperTitle));
          }
          answer.appendChild(clipRow);
        }
      }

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

      if (!isSoundCard && (props.mode === 'word' || props.mode === 'listen' || props.mode === 'spell') && (cardData.sourceSentence || cardData.sourceNotePath)) {
        const rawLabel = cardData.sourceNotePath
          ? (cardData.sourceNoteTitle ?? cardData.sourceNotePath)
              .split('/')
              .pop()
              ?.replace(/\.md$/iu, '') || cardData.sourceNotePath
          : '';
        const dupWithAudio =
          Boolean(cardData.audioClip?.paperTitle) &&
          rawLabel.trim() === cardData.audioClip!.paperTitle!.trim();
        const heroEnc = el('section', 'ciyu-hero-encounter ciyu-hero-encounter--review');
        const encHead = el('div', 'ciyu-hero-encounter-head');
        const encLabel = el('span', 'ciyu-hero-encounter-label');
        encLabel.append(
          createIcon('book-open', 'sm'),
          el('span', undefined, rawLabel && !dupWithAudio ? `曾在「${rawLabel}」遇见` : '原句语境')
        );
        encHead.appendChild(encLabel);
        if (cardData.sourceNotePath && callbacks.onOpenSourceNote) {
          const noteBtn = el('button', 'ciyu-hero-encounter-jump', '打开原笔记 ↗');
          noteBtn.type = 'button';
          noteBtn.title = `打开来源笔记：${cardData.sourceNotePath}`;
          noteBtn.addEventListener('click', () =>
            callbacks.onOpenSourceNote?.(cardData.sourceNotePath!)
          );
          encHead.appendChild(noteBtn);
        }
        heroEnc.appendChild(encHead);
        if (cardData.sourceSentence) {
          const quote = el('p', 'ciyu-hero-encounter-quote');
          appendHighlightedText(quote, cardData.sourceSentence, cardData.word);
          heroEnc.appendChild(quote);
        }
        answer.appendChild(heroEnc);
      } else if (cardData.sourceNotePath) {
        const rawLabel = (cardData.sourceNoteTitle ?? cardData.sourceNotePath)
          .split('/')
          .pop()
          ?.replace(/\.md$/iu, '') || cardData.sourceNotePath;
        const dupWithAudio =
          Boolean(cardData.audioClip?.paperTitle) &&
          rawLabel.trim() === cardData.audioClip!.paperTitle!.trim();
        const noteBtn = el('button', 'ciyu-note-link ciyu-note-link--start');
        noteBtn.type = 'button';
        noteBtn.title = `打开来源笔记：${cardData.sourceNotePath}`;
        noteBtn.append(
          createIcon('file-text', 'sm'),
          el('span', undefined, dupWithAudio ? '打开来源笔记' : rawLabel)
        );
        noteBtn.addEventListener('click', () =>
          callbacks.onOpenSourceNote?.(cardData.sourceNotePath!)
        );
        answer.appendChild(noteBtn);
      }

      flashcard.appendChild(answer);
    }

    if (props.effortFeedback) {
      const fb = el('div', 'ciyu-effort-feedback');
      fb.append(createIcon('sparkles', 'sm'), el('span', undefined, props.effortFeedback));
      bodyHost.appendChild(fb);
    }
    bodyHost.appendChild(flashcard);

    // 揭晓后：中性提取耗时客观记录 + 四档严格等权评分栏（C6 禁止视觉或文案诱导特定评分）
    if (props.revealed) {
      let latencyHintText = '';
      if (props.mode === 'spell' && (spellMistakes > 0 || spellPeeks > 0)) {
        latencyHintText = `拼写记录：错 ${spellMistakes} · 提示 ${spellPeeks}`;
      } else if (lastLatencySec !== null && lastLatencySec >= 7.0) {
        latencyHintText = `本次思考 ${lastLatencySec.toFixed(1)}s`;
      } else if (lastLatencySec !== null && lastLatencySec <= 2.5) {
        latencyHintText = `本次作答 ${lastLatencySec.toFixed(1)}s`;
      }
      const ratingBar = el(
        'footer',
        justRevealed
          ? 'ciyu-glass ciyu-glass-refract ciyu-rating-grid ciyu-rating-grid--dock-takeover ciyu-rating-grid--entering'
          : 'ciyu-glass ciyu-glass-refract ciyu-rating-grid ciyu-rating-grid--dock-takeover'
      );
      ratingBar.setAttribute('role', 'toolbar');
      ratingBar.tabIndex = -1;
      ratingBar.setAttribute('aria-label', '复习评分');

      if (latencyHintText) {
        const hintEl = el('div', 'ciyu-latency-hint');
        hintEl.append(createIcon('sparkles', 'sm'), el('span', undefined, latencyHintText));
        ratingBar.appendChild(hintEl);
      }

      RATING_CONFIG.forEach((cfg, idx) => {
        const btn = el('button', cfg.className);
        btn.type = 'button';
        const top = el('span', 'ciyu-rate-head');
        const dot = el('span', 'ciyu-rate-dot');
        dot.setAttribute('aria-hidden', 'true');
        top.append(dot, el('span', 'ciyu-rate-label', cfg.label), el('kbd', 'ciyu-kbd', String(idx + 1)));
        btn.append(top, el('span', 'ciyu-rate-hint', cardData.intervals[cfg.key]));
        btn.addEventListener('focus', () => guardRatingFocus(btn));
        btn.addEventListener('blur', stopFocusGuard);
        btn.addEventListener('click', (e) => {
          if (repeatedReveal(e) || hasBlockingOverlay(root.ownerDocument)) return;
          playTactileTick(cfg.key === 'easy' || cfg.key === 'good' ? 'rate-good' : 'rate-hard');
          callbacks.onRate?.(cardData.id, cfg.key);
        });
        ratingBar.appendChild(btn);
      });

      const kbdFoot = el('div', 'ciyu-review-kbd-hint');
      kbdFoot.append(
        el('kbd', 'ciyu-kbd', 'Space'),
        el('span', undefined, '记得'),
        el('kbd', 'ciyu-kbd', '1–4'),
        el('span', undefined, '轻/记/模/忘'),
        el('kbd', 'ciyu-kbd', 'R'),
        el('span', undefined, '朗读'),
        el('kbd', 'ciyu-kbd', 'E'),
        el('span', undefined, '编辑'),
        el('kbd', 'ciyu-kbd', 'Z'),
        el('span', undefined, '撤销')
      );
      ratingBar.appendChild(kbdFoot);

      bodyHost.appendChild(ratingBar);
      const revealedAnswer = flashcard.querySelector<HTMLElement>('.ciyu-flashcard-answer');
      if (revealedAnswer) watchAnswer(revealedAnswer, ratingBar);
    }
  }

  // 键盘快捷复习：Space/Enter 揭晓释义，1–4 快速评分，R 重听发音，E 原地编辑，Z/⌘Z 撤销上次评分
  const onReviewKeydown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || isImeComposing(e) || e.altKey) return;
    if (!root.isConnected || root.hidden) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const doc = root.ownerDocument;
    const activeEl = doc?.activeElement as HTMLElement | null;
    if (hasBlockingOverlay(doc)) {
      // Native activation would otherwise still fire even if we skip shortcuts.
      if (activeEl && root.contains(activeEl) && activeEl.closest?.('.ciyu-rating-grid') &&
          (e.key === 'Enter' || e.key === ' ' || e.code === 'Space')) {
        e.preventDefault();
        activeEl.blur();
      }
      return;
    }
    if (isEditableTarget(activeEl)) return;
    const inReviewSelf = Boolean(activeEl && root.contains(activeEl));
    // The owning sidebar itself receives focus after a palette closes.
    const inOwnShell = activeEl && activeEl === root.closest('.ciyu-sidebar');
    if (!inOwnShell && !isFocusInScope(root, activeEl, { allowBodyFallback: true })) return;
    if (!inReviewSelf && !inOwnShell && isVisiblePeerPresent(doc, root, '.ciyu-review-view')) return;
    // Preserve native Enter/Space activation, including keyup for Space.
    if ((e.code === 'Space' || e.key === ' ' || e.key === 'Enter') &&
        activeEl?.closest?.('button,a[href],input,select,textarea,summary,[role="button"],[role="tab"],[role="slider"],[role="listbox"],[role="menu"],[role="radiogroup"]')) {
      if (e.repeat && e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.repeat) {
      if (
        e.code === 'Space' || e.key === ' ' || e.key === 'Enter' ||
        ['1', '2', '3', '4', 'z', 'Z', 'e', 'E', 'r', 'R'].includes(e.key)
      ) {
        if (!(props.mode === 'spell' && !props.revealed && !e.shiftKey)) e.preventDefault();
      }
      return;
    }
    if (
      (e.key === 'z' || e.key === 'Z') &&
      !e.shiftKey &&
      props.canUndoLastRating &&
      callbacks.onUndoLastRating
    ) {
      // ⌘Z / Ctrl+Z 仅当焦点确实在复习视图内才拦截，避免劫持左侧 Obsidian 笔记/PDF 的撤销
      if ((e.metaKey || e.ctrlKey) && !inReviewSelf) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      callbacks.onUndoLastRating();
      return;
    }
    if (e.metaKey || e.ctrlKey) return;
    if (props.status !== 'active' || !props.currentCard) return;
    const curIsSound = Boolean(props.currentCard.soundCard && props.currentCard.audioClip);
    // 拼写盲打模式未揭晓时，让渡全部字母/空白按键给拼写槽位，杜绝快捷键冲突
    if (!curIsSound && props.mode === 'spell' && !props.revealed && !e.shiftKey) {
      return;
    }
    if ((e.key === 'e' || e.key === 'E') && callbacks.onEditCard) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      callbacks.onEditCard(props.currentCard.id);
      return;
    }
    if ((e.key === 'r' || e.key === 'R') && (e.shiftKey || curIsSound) && props.currentCard.audioClip && callbacks.onPlayAudioClip) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      callbacks.onPlayAudioClip(props.currentCard.audioClip, curIsSound ? soundClipRate : undefined);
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
      revealedAt = Date.now();
      playTactileTick('flip');
      callbacks.onReveal?.();
      return;
    }
    if (props.revealed && (e.code === 'Space' || e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      // 220ms 防连按误触保护：揭晓后再按一次 Space/Enter 单手直接评为「记得」
      if (Date.now() - revealedAt >= 220) {
        playTactileTick('rate-good');
        callbacks.onRate?.(props.currentCard.id, 'good');
      }
      return;
    }
    if (props.revealed && ['1', '2', '3', '4'].includes(e.key)) {
      const cfg = RATING_CONFIG[Number(e.key) - 1];
      if (cfg) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        playTactileTick(cfg.key === 'easy' || cfg.key === 'good' ? 'rate-good' : 'rate-hard');
        callbacks.onRate?.(props.currentCard.id, cfg.key);
      }
    }
  };
  const reviewKeyBinding = bindDocumentKeydown(root, onReviewKeydown, true);
  const syncReviewKeyDoc = () => reviewKeyBinding.sync();
  root.addEventListener('focusin', syncReviewKeyDoc, true);
  root.addEventListener('pointerdown', syncReviewKeyDoc, true);

  function computeReviewSig(p: ReviewViewProps): string {
    // The active card is bounded. Do not traverse trend/forecast data on speech ticks.
    const c = p.currentCard;
    return JSON.stringify([
      p.status, p.mode, p.currentIndex, p.totalCount, p.revealed, p.canUndoLastRating,
      p.sprintSize, p.sprintCurrent, p.relearnPendingCount, p.dueMistakeCount,
      p.totalVocabCount, p.effortFeedback, p.examCountdownLabel, p.nextUpcomingHint,
      p.sleepConsolidationHint, p.streakDays, p.todayRingPct, p.resumeExamTitle,
      c && [c.id, c.word, c.phonetic, c.partOfSpeech, c.meaningZh, c.sourceSentence,
        c.maskedSentence, c.countability, c.intervals, c.audioClip, c.soundCard, c.sourceNotePath,
        c.sourceNoteTitle, c.isRelearn, c.retrievabilityPct, c.stabilityDays,
        c.contextSourceLabel, c.contextStage, c.overnightConsolidated],
      p.status === 'active' ? null : [p.summary, p.forecast7d, p.vocabMilestone, p.trend30d],
    ]);
  }

  function patchActiveAudioInPlace(nextProps: ReviewViewProps): void {
    const card = nextProps.currentCard;
    if (!card) return;
    const speaking = Boolean(nextProps.isSpeaking);
    for (const btn of activeSpeakBtns) {
      updateSpeechButton(btn, nextProps.mode === 'spell' && !nextProps.revealed ? '' : card.word, speaking);
    }
    const isSound = Boolean(card.soundCard && card.audioClip);
    const discActive = isSound ? Boolean(nextProps.isPlayingAudioClip) : speaking;
    if (activeListenDisc) {
      activeListenDisc.classList.toggle('ciyu-listen-play-disc--playing', discActive);
      activeListenDisc.replaceChildren(createIcon(discActive ? 'volume-2' : 'play-solid', 'lg'));
    }
    if (activeListenHint) {
      activeListenHint.textContent = isSound
        ? (discActive ? '正在播放真题原声…' : '点按圆盘或按 R 重听')
        : (discActive ? '正在朗读…' : '点按圆盘或按 R 重听');
    }
    if (activeClipBtn) {
      const clipPlaying = Boolean(nextProps.isPlayingAudioClip);
      activeClipBtn.classList.toggle('ciyu-audio-clip-pill--playing', clipPlaying);
      activeClipBtn.replaceChildren(
        createIcon(clipPlaying ? 'volume-2' : 'play', 'sm'),
        el('span', undefined, clipPlaying ? '原声例句播放中…' : '原声例句'),
        el('kbd', 'ciyu-kbd', '⇧R')
      );
    }
  }

  let lastReviewSig = computeReviewSig(props);
  render();

  return {
    element: root,
    syncDocument() {
      syncReviewKeyDoc();
    },
    update(nextProps) {
      syncReviewKeyDoc();
      const nextSig = computeReviewSig(nextProps);
      const prevStatus = props.status;
      props = nextProps;
      if (nextSig === lastReviewSig) {
        if (prevStatus === 'active' && nextProps.status === 'active') {
          patchActiveAudioInPlace(nextProps);
        }
        return;
      }
      lastReviewSig = nextSig;
      render();
    },
    destroy() {
      if (spellShakeTimer !== null) {
        window.clearTimeout(spellShakeTimer);
        spellShakeTimer = null;
      }
      if (copiedSummaryTimer !== null) {
        window.clearTimeout(copiedSummaryTimer);
        copiedSummaryTimer = null;
      }
      if (swipeCommitTimer !== null) {
        window.clearTimeout(swipeCommitTimer);
        swipeCommitTimer = null;
      }
      modeLensHandle?.destroy?.();
      modeLensHandle = null;
      root.removeEventListener('focusin', syncReviewKeyDoc, true);
      root.removeEventListener('pointerdown', syncReviewKeyDoc, true);
      stopFocusGuard();
      stopAnswerLayout();
      reviewKeyBinding.destroy();
      root.remove();
    },
  };
}
