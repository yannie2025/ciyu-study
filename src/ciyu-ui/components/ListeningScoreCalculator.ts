import { el, scheduleFrame } from '../dom';
import { createIcon } from '../icons';
import { showCiyuToast } from '../toast';
import { attachLiquidLens } from './LiquidSegmented';
import { openListeningRingsModal } from './ListeningRingsModal';

export type ListeningExamLevel = 'cet6' | 'cet4';

export interface ListeningSectionBlueprint {
  code: 'A' | 'B' | 'C';
  title: string;
  weight: number;
  groups: ReadonlyArray<{ label: string; numbers: number[] }>;
}

const BLUEPRINTS: Record<ListeningExamLevel, ReadonlyArray<ListeningSectionBlueprint>> = {
  cet6: [
    {
      code: 'A',
      title: 'Section A · 长对话',
      weight: 7.1,
      groups: [
        { label: '对话 1', numbers: [1, 2, 3, 4] },
        { label: '对话 2', numbers: [5, 6, 7, 8] },
      ],
    },
    {
      code: 'B',
      title: 'Section B · 短文理解',
      weight: 7.1,
      groups: [
        { label: '短文 1', numbers: [9, 10, 11] },
        { label: '短文 2', numbers: [12, 13, 14, 15] },
      ],
    },
    {
      code: 'C',
      title: 'Section C · 讲座或讲话（双倍权重）',
      weight: 14.2,
      groups: [
        { label: '讲座 1', numbers: [16, 17, 18] },
        { label: '讲座 2', numbers: [19, 20, 21] },
        { label: '讲座 3', numbers: [22, 23, 24, 25] },
      ],
    },
  ],
  cet4: [
    {
      code: 'A',
      title: 'Section A · 短篇新闻',
      weight: 7.1,
      groups: [
        { label: '新闻 1', numbers: [1, 2] },
        { label: '新闻 2', numbers: [3, 4] },
        { label: '新闻 3', numbers: [5, 6, 7] },
      ],
    },
    {
      code: 'B',
      title: 'Section B · 长对话',
      weight: 7.1,
      groups: [
        { label: '对话 1', numbers: [8, 9, 10, 11] },
        { label: '对话 2', numbers: [12, 13, 14, 15] },
      ],
    },
    {
      code: 'C',
      title: 'Section C · 听力篇章（双倍权重）',
      weight: 14.2,
      groups: [
        { label: '篇章 1', numbers: [16, 17, 18] },
        { label: '篇章 2', numbers: [19, 20, 21] },
        { label: '篇章 3', numbers: [22, 23, 24, 25] },
      ],
    },
  ],
};

export interface ListeningScoreCalcOptions {
  paperTitle?: string;
  initialLevel?: ListeningExamLevel;
  wrongSet: Set<number>;
  uncertainSet?: Set<number>;
  getOnlineWrongNumbers?: () => number[];
  onClose?: () => void;
  registerCleanup?: (fn: () => void) => void;
}

export interface ListeningSectionScoreSummary {
  code: 'A' | 'B' | 'C';
  earned: number;
  max: number;
  wrongCount: number;
  totalCount: number;
}

export interface ListeningScoreSummary {
  roundedEarned: number;
  roundedMax: number;
  pct: number;
  grade: {
    label: string;
    tone: 'ok' | 'accent' | 'warn' | 'danger';
    cls: string;
  };
  perSection: ListeningSectionScoreSummary[];
}

export function getListeningBlueprint(level: ListeningExamLevel): ReadonlyArray<ListeningSectionBlueprint> {
  return BLUEPRINTS[level];
}

export function computeListeningScoreSummary(
  level: ListeningExamLevel,
  wrongSet: ReadonlySet<number>
): ListeningScoreSummary {
  const sections = BLUEPRINTS[level];
  let totalMax = 0;
  let totalEarned = 0;
  const perSection: ListeningSectionScoreSummary[] = [];

  for (const sec of sections) {
    const nums = sec.groups.flatMap((g) => g.numbers);
    const wrongCount = nums.filter((n) => wrongSet.has(n)).length;
    const max = nums.length * sec.weight;
    const earned = (nums.length - wrongCount) * sec.weight;
    totalMax += max;
    totalEarned += earned;
    perSection.push({
      code: sec.code,
      earned,
      max,
      wrongCount,
      totalCount: nums.length,
    });
  }

  const roundedEarned = Math.round(totalEarned * 10) / 10;
  const roundedMax = Math.round(totalMax * 10) / 10;
  const pct = totalMax > 0 ? Math.round((totalEarned / totalMax) * 100) : 0;
  const grade =
    roundedEarned >= 210
      ? { label: '优秀', tone: 'ok' as const, cls: 'ciyu-badge ciyu-badge--ok' }
      : roundedEarned >= 180
        ? { label: '良好', tone: 'accent' as const, cls: 'ciyu-badge ciyu-badge--accent' }
        : roundedEarned >= 149.1
          ? { label: '及格', tone: 'warn' as const, cls: 'ciyu-badge ciyu-badge--warn' }
          : { label: '待加强', tone: 'danger' as const, cls: 'ciyu-badge ciyu-badge--danger' };

  return { roundedEarned, roundedMax, pct, grade, perSection };
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SCORE_RING_RADIUS = 30;
const SCORE_RING_CIRCUMFERENCE = 2 * Math.PI * SCORE_RING_RADIUS;

export function createListeningScoreCalculator(options: ListeningScoreCalcOptions): HTMLElement {
  let level: ListeningExamLevel = options.initialLevel ?? 'cet6';
  const wrongSet = options.wrongSet;
  let closeRingsModal: (() => void) | null = null;
  const card = el('section', 'ciyu-surface ciyu-score-calc-card');

  function computeSummary(): ListeningScoreSummary {
    return computeListeningScoreSummary(level, wrongSet);
  }

  // 1. 持久顶栏：保留 Liquid Glass 分段胶囊实例，切换六级/四级时不销毁透镜以保证丝滑弹簧滑移与拖动折射
  const head = el('div', 'ciyu-score-calc-head');
  const titleWrap = el('div', 'ciyu-paper-info');
  titleWrap.append(
    el('strong', 'ciyu-settings-title', '纸质版听力算分器'),
    el('span', 'ciyu-toggle-desc', '点击做错的题号自动按官方权重扣分')
  );

  const headRight = el('div', 'ciyu-toolbar-actions');
  const levelSwitch = el('div', 'ciyu-apple-segmented ciyu-score-level-seg');
  levelSwitch.setAttribute('role', 'tablist');
  const btn6 = el(
    'button',
    level === 'cet6' ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
    '六级'
  );
  btn6.type = 'button';
  btn6.setAttribute('role', 'tab');
  btn6.setAttribute('aria-selected', String(level === 'cet6'));
  const btn4 = el(
    'button',
    level === 'cet4' ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
    '四级'
  );
  btn4.type = 'button';
  btn4.setAttribute('role', 'tab');
  btn4.setAttribute('aria-selected', String(level === 'cet4'));
  levelSwitch.append(btn6, btn4);

  const syncLevelButtons = () => {
    const isCet6 = level === 'cet6';
    btn6.classList.toggle('ciyu-apple-seg-btn--active', isCet6);
    btn6.setAttribute('aria-selected', String(isCet6));
    btn4.classList.toggle('ciyu-apple-seg-btn--active', !isCet6);
    btn4.setAttribute('aria-selected', String(!isCet6));
  };

  const levelLens = attachLiquidLens({
    container: levelSwitch,
    buttons: [btn6, btn4],
    activeIndex: level === 'cet4' ? 1 : 0,
    cacheKey: 'ciyu-listening-score-level',
    onSelect: (idx) => {
      const next: ListeningExamLevel = idx === 1 ? 'cet4' : 'cet6';
      if (next !== level) {
        level = next;
        syncLevelButtons();
        renderBody();
      }
    },
  });
  options.registerCleanup?.(() => {
    levelLens.destroy?.();
    closeRingsModal?.();
    closeRingsModal = null;
  });

  function launchRingsModal(): void {
    closeRingsModal?.();
    closeRingsModal = openListeningRingsModal({
      paperTitle: options.paperTitle,
      initialLevel: level,
      wrongSet,
      uncertainSet: options.uncertainSet,
      onChange: (nextLevel) => {
        if (nextLevel !== level) {
          level = nextLevel;
          syncLevelButtons();
        }
        renderBody();
      },
      onClose: () => {
        closeRingsModal = null;
      },
    });
  }

  const ringsTopBtn = el('button', 'ciyu-mini-btn ciyu-rings-trigger-btn');
  ringsTopBtn.type = 'button';
  ringsTopBtn.title = '展开 Apple 三环精密算分仪（60fps 动效）';
  ringsTopBtn.append(createIcon('activity-rings', 'sm'), el('span', undefined, '三环仪'));
  ringsTopBtn.addEventListener('click', () => launchRingsModal());
  headRight.append(ringsTopBtn, levelSwitch);

  if (options.onClose) {
    const closeBtn = el('button', 'ciyu-icon-btn');
    closeBtn.type = 'button';
    closeBtn.title = '收起算分器';
    closeBtn.setAttribute('aria-label', '收起算分器');
    closeBtn.appendChild(createIcon('x', 'sm'));
    closeBtn.addEventListener('click', () => {
      levelLens.destroy?.();
      closeRingsModal?.();
      closeRingsModal = null;
      options.onClose?.();
    });
    headRight.appendChild(closeBtn);
  }

  head.append(titleWrap, headRight);

  // 2. 持久分数总览条 + Apple Fitness 风格 SVG 分数环（点击小环也可一键唤出全屏三环算分仪）
  const hero = el('div', 'ciyu-score-calc-hero');
  const heroLead = el('div', 'ciyu-score-hero-lead');

  const ringWrap = el('button', 'ciyu-score-ring ciyu-score-ring--ok ciyu-score-ring--interactive');
  ringWrap.type = 'button';
  ringWrap.title = '点击展开 Apple 三环精密算分仪';
  ringWrap.addEventListener('click', () => launchRingsModal());
  const ringSvg = document.createElementNS(SVG_NS, 'svg');
  ringSvg.setAttribute('viewBox', '0 0 72 72');
  ringSvg.setAttribute('class', 'ciyu-score-ring-svg');
  ringSvg.setAttribute('aria-hidden', 'true');

  const ringTrack = document.createElementNS(SVG_NS, 'circle');
  ringTrack.setAttribute('class', 'ciyu-score-ring-track');
  ringTrack.setAttribute('cx', '36');
  ringTrack.setAttribute('cy', '36');
  ringTrack.setAttribute('r', String(SCORE_RING_RADIUS));

  const ringArc = document.createElementNS(SVG_NS, 'circle');
  ringArc.setAttribute('class', 'ciyu-score-ring-arc');
  ringArc.setAttribute('cx', '36');
  ringArc.setAttribute('cy', '36');
  ringArc.setAttribute('r', String(SCORE_RING_RADIUS));
  ringArc.setAttribute('stroke-dasharray', SCORE_RING_CIRCUMFERENCE.toFixed(2));
  ringArc.setAttribute('stroke-dashoffset', SCORE_RING_CIRCUMFERENCE.toFixed(2));

  ringSvg.append(ringTrack, ringArc);
  const ringPctEl = el('span', 'ciyu-score-ring-pct', '100%');
  ringWrap.append(ringSvg, ringPctEl);

  const scoreMain = el('div', 'ciyu-score-calc-big');
  const scoreNumEl = el('span', 'ciyu-score-num', '248.5');
  const scoreDenomEl = el('span', 'ciyu-score-denom', '/ 248.5');
  const gradeBadgeEl = el('span', 'ciyu-badge ciyu-badge--ok', '优秀');
  scoreMain.append(scoreNumEl, scoreDenomEl, gradeBadgeEl);

  heroLead.append(ringWrap, scoreMain);
  const breakdownEl = el('div', 'ciyu-score-breakdown');
  hero.append(heroLead, breakdownEl);

  const bodyWrap = el('div', 'ciyu-score-calc-body');
  card.append(head, hero, bodyWrap);

  let ringInitialized = false;

  function updateHero(summary: ReturnType<typeof computeSummary>): void {
    const { roundedEarned, roundedMax, pct, grade, perSection } = summary;
    const clampedPct = Math.max(0, Math.min(100, pct));
    const nextOffset = SCORE_RING_CIRCUMFERENCE * (1 - clampedPct / 100);

    ringWrap.className = `ciyu-score-ring ciyu-score-ring--${grade.tone} ciyu-score-ring--interactive`;
    ringPctEl.textContent = `${clampedPct}%`;
    if (!ringInitialized) {
      ringInitialized = true;
      scheduleFrame(ringArc, () => {
        scheduleFrame(ringArc, () => {
          ringArc.setAttribute('stroke-dashoffset', nextOffset.toFixed(2));
        });
      });
    } else {
      ringArc.setAttribute('stroke-dashoffset', nextOffset.toFixed(2));
    }

    scoreNumEl.textContent = roundedEarned.toFixed(1);
    scoreDenomEl.textContent = `/ ${roundedMax.toFixed(1)}`;
    gradeBadgeEl.className = grade.cls;
    gradeBadgeEl.textContent = grade.label;

    breakdownEl.replaceChildren();
    for (const ps of perSection) {
      const chip = el('span', 'ciyu-score-sec-chip');
      chip.textContent = `Sec ${ps.code}: ${ps.earned.toFixed(1)}/${ps.max.toFixed(1)}${ps.wrongCount > 0 ? ` (错${ps.wrongCount})` : ''}`;
      breakdownEl.appendChild(chip);
    }
  }

  let builtGridLevel: ListeningExamLevel | null = null;
  const qButtonRefs = new Map<number, { btn: HTMLButtonElement; weight: number }>();
  let wrongSummaryEl: HTMLSpanElement | null = null;
  let resetBtnEl: HTMLButtonElement | null = null;

  function applyQuestionBtnState(num: number): void {
    const ref = qButtonRefs.get(num);
    if (!ref) return;
    const isWrong = wrongSet.has(num);
    const isUncertain = Boolean(options.uncertainSet?.has(num));
    ref.btn.className = [
      'ciyu-score-q-btn',
      isWrong ? 'ciyu-score-q-btn--wrong' : '',
      isUncertain
        ? isWrong
          ? 'ciyu-score-q-btn--wrong-uncertain'
          : 'ciyu-score-q-btn--uncertain'
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    ref.btn.setAttribute('aria-pressed', String(isWrong));
    const uncertainNote = isUncertain ? ' · 已标不确定' : '';
    ref.btn.title = isWrong
      ? `第 ${num} 题（已标错 -${ref.weight} 分${uncertainNote}，点击恢复为正确）`
      : `第 ${num} 题（当前正确${uncertainNote}，点击标为做错 -${ref.weight} 分）`;
  }

  function syncDynamicStateInPlace(): void {
    const summary = computeSummary();
    updateHero(summary);
    for (const num of qButtonRefs.keys()) {
      applyQuestionBtnState(num);
    }
    const wrongSorted = Array.from(wrongSet).sort((a, b) => a - b);
    if (wrongSummaryEl) {
      wrongSummaryEl.textContent =
        wrongSorted.length > 0
          ? `已标错 ${wrongSorted.length} 题：Q${wrongSorted.join(', Q')}`
          : '当前 25 题全对（满分 248.5）';
    }
    if (resetBtnEl) {
      resetBtnEl.disabled = wrongSet.size === 0;
    }
  }

  function renderBody(): void {
    if (builtGridLevel === level && qButtonRefs.size > 0) {
      syncDynamicStateInPlace();
      return;
    }
    builtGridLevel = level;
    qButtonRefs.clear();
    bodyWrap.replaceChildren();
    const summary = computeSummary();
    updateHero(summary);
    const sections = BLUEPRINTS[level];

    // 3. 分篇分题交互网格（仅切换四/六级时建树；单题勾选原地更新，零重建且保留键盘焦点）
    const gridWrap = el('div', 'ciyu-score-sections');
    for (const sec of sections) {
      const secBox = el('div', 'ciyu-score-sec-box');
      const secHead = el('div', 'ciyu-score-sec-head');
      secHead.append(
        el('span', 'ciyu-score-sec-title', sec.title),
        el('span', 'ciyu-score-sec-weight', `每题 ${sec.weight.toFixed(1)} 分`)
      );
      secBox.appendChild(secHead);

      const groupsRow = el('div', 'ciyu-score-groups');
      for (const grp of sec.groups) {
        const grpBox = el('div', 'ciyu-score-grp');
        grpBox.appendChild(el('span', 'ciyu-score-grp-label', grp.label));
        const numRow = el('div', 'ciyu-score-nums');
        for (const num of grp.numbers) {
          const nBtn = el('button', 'ciyu-score-q-btn', String(num));
          nBtn.type = 'button';
          qButtonRefs.set(num, { btn: nBtn, weight: sec.weight });
          applyQuestionBtnState(num);
          nBtn.addEventListener('click', () => {
            if (wrongSet.has(num)) wrongSet.delete(num);
            else wrongSet.add(num);
            syncDynamicStateInPlace();
          });
          numRow.appendChild(nBtn);
        }
        grpBox.appendChild(numRow);
        groupsRow.appendChild(grpBox);
      }
      secBox.appendChild(groupsRow);
      gridWrap.appendChild(secBox);
    }
    bodyWrap.appendChild(gridWrap);

    // 4. 底部操作栏：同步线上错题 / 复制成绩 / 重置全对
    const foot = el('div', 'ciyu-score-calc-foot');
    wrongSummaryEl = el('span', 'ciyu-toggle-desc', '');
    foot.appendChild(wrongSummaryEl);

    const footActions = el('div', 'ciyu-toolbar-actions');
    if (options.getOnlineWrongNumbers) {
      const syncBtn = el('button', 'ciyu-mini-btn', '同步本卷错题');
      syncBtn.type = 'button';
      syncBtn.addEventListener('click', () => {
        const onlineWrongs = options.getOnlineWrongNumbers?.() ?? [];
        if (onlineWrongs.length === 0) {
          showCiyuToast('当前线上作答暂无判错题目，可手动点选题号算分', { tone: 'info' });
          return;
        }
        wrongSet.clear();
        for (const n of onlineWrongs) wrongSet.add(n);
        syncDynamicStateInPlace();
        showCiyuToast(`已同步本卷 ${onlineWrongs.length} 道错题并重新算分`, { tone: 'success' });
      });
      footActions.appendChild(syncBtn);
    }

    const copyBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '复制成绩');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', () => {
      const cur = computeSummary();
      const label = level === 'cet6' ? '六级' : '四级';
      const titlePrefix = options.paperTitle ? `${options.paperTitle} · ` : '';
      const secStr = cur.perSection
        .map((s) => `Sec ${s.code} ${s.earned.toFixed(1)}/${s.max.toFixed(1)}`)
        .join(' | ');
      const wrongSorted = Array.from(wrongSet).sort((a, b) => a - b);
      const wrongStr = wrongSorted.length > 0 ? `错题：Q${wrongSorted.join(', Q')}` : '全对';
      const text = `${titlePrefix}${label}听力得分：${cur.roundedEarned.toFixed(1)} / ${cur.roundedMax.toFixed(1)}（${cur.grade.label} ${cur.pct}%）｜${secStr}｜${wrongStr}`;
      const done = () => showCiyuToast('已复制听力成绩摘要，可直接粘贴到复盘笔记', { tone: 'success' });
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).then(done).catch(() => {
          showCiyuToast('复制失败，请手动复制成绩摘要', { tone: 'error' });
        });
      } else {
        done();
      }
    });

    resetBtnEl = el('button', 'ciyu-mini-btn', '重置全对');
    resetBtnEl.type = 'button';
    resetBtnEl.addEventListener('click', () => {
      wrongSet.clear();
      syncDynamicStateInPlace();
    });

    const ringsFootBtn = el('button', 'ciyu-mini-btn ciyu-rings-trigger-btn');
    ringsFootBtn.type = 'button';
    ringsFootBtn.title = '以 Apple 深空三环精密仪表盘展示本次听力得分';
    ringsFootBtn.append(createIcon('activity-rings', 'sm'), el('span', undefined, '三环算分仪'));
    ringsFootBtn.addEventListener('click', () => launchRingsModal());

    footActions.append(ringsFootBtn, copyBtn, resetBtnEl);
    foot.appendChild(footActions);
    bodyWrap.appendChild(foot);
    syncDynamicStateInPlace();
  }

  renderBody();
  return card;
}
