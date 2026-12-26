import { el, observePortalAccessibility } from '../dom';
import { createIcon } from '../icons';
import { consumeEscapeEvent, resolveTargetDocument } from '../keyboard';
import { showCiyuToast } from '../toast';
import {
  computeListeningScoreSummary,
  getListeningBlueprint,
  type ListeningExamLevel,
} from './ListeningScoreCalculator';

export interface ListeningRingsModalOptions {
  paperTitle?: string;
  initialLevel?: ListeningExamLevel;
  wrongSet: Set<number>;
  uncertainSet?: Set<number>;
  /** 点击 25 根加权柱交互改错或切换四六级后回传，保持底层纸质算分器同步 */
  onChange?: (nextLevel: ListeningExamLevel) => void;
  onClose?: () => void;
}

interface RingSpec {
  r: number;
  w: number;
  prog: number;
  track: string;
  glow: string;
  stops: ReadonlyArray<readonly [number, string]>;
  startCol: string;
  endCol: string;
}

const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutExpo = (t: number): number => {
  const x = clamp(t);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
};
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t), 3);

function prefersReducedMotion(doc?: Document): boolean {
  const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  if (win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  const target = doc ?? (typeof document !== 'undefined' ? document : null);
  return Boolean(target?.querySelector('.ciyu-ui.ciyu-reduced-motion, .ciyu-ui[data-reduced-motion="true"]'));
}

function drawChronometerRings(
  canvas: HTMLCanvasElement,
  progC: number,
  progA: number,
  progB: number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const size = canvas.width; // physical pixel size (e.g. 760)
  const scale = size / 820;
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(scale, scale);

  const lcx = 410;
  const lcy = 410;

  // 1. 120-Tick Apple Watch Ultra Precision Outer Chronometer Bezel
  ctx.save();
  for (let i = 0; i < 120; i++) {
    const ang = -Math.PI / 2 + (i / 120) * Math.PI * 2;
    const isMajor = i % 10 === 0;
    const isMed = i % 5 === 0 && !isMajor;
    const rOut = 390;
    const rIn = isMajor ? 368 : isMed ? 374 : 379;
    ctx.beginPath();
    ctx.moveTo(lcx + Math.cos(ang) * rIn, lcy + Math.sin(ang) * rIn);
    ctx.lineTo(lcx + Math.cos(ang) * rOut, lcy + Math.sin(ang) * rOut);
    ctx.strokeStyle = isMajor
      ? 'rgba(255, 255, 255, 0.36)'
      : isMed
        ? 'rgba(255, 255, 255, 0.19)'
        : 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = isMajor ? 2.4 : 1.4;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();

  const rings: RingSpec[] = [
    // Outer: Section C (14.2pt double-weight) — Luminous Apple Sapphire OLED
    {
      r: 322,
      w: 34,
      prog: progC,
      track: 'rgba(10, 132, 255, 0.14)',
      glow: 'rgba(10, 132, 255, 0.34)',
      stops: [
        [0, '#004ec2'],
        [0.42, '#0a84ff'],
        [0.78, '#38bdf8'],
        [1, '#7dd3fc'],
      ],
      startCol: '#004ec2',
      endCol: '#7dd3fc',
    },
    // Middle: Section A (7.1pt) — Authentic Apple Watch Emerald OLED
    {
      r: 266,
      w: 34,
      prog: progA,
      track: 'rgba(48, 209, 88, 0.14)',
      glow: 'rgba(48, 209, 88, 0.30)',
      stops: [
        [0, '#128a3c'],
        [0.44, '#30d158'],
        [0.8, '#5ce67e'],
        [1, '#98f5ae'],
      ],
      startCol: '#128a3c',
      endCol: '#98f5ae',
    },
    // Inner: Section B (7.1pt) — Refined Apple Titanium Gold / Amber OLED
    {
      r: 210,
      w: 34,
      prog: progB,
      track: 'rgba(255, 159, 10, 0.14)',
      glow: 'rgba(255, 159, 10, 0.28)',
      stops: [
        [0, '#c85a00'],
        [0.46, '#ff9f0a'],
        [0.82, '#ffc43d'],
        [1, '#ffe07d'],
      ],
      startCol: '#c85a00',
      endCol: '#ffe07d',
    },
  ];

  const startAng = -Math.PI / 2;

  for (const rg of rings) {
    const rawP = clamp(rg.prog, 0, 1);
    const capR = rg.w / 2;

    // Deep recessed OLED track
    ctx.save();
    ctx.beginPath();
    ctx.arc(lcx, lcy, rg.r, 0, Math.PI * 2);
    ctx.strokeStyle = rg.track;
    ctx.lineWidth = rg.w;
    ctx.stroke();
    ctx.restore();

    if (rawP > 0.002) {
      const p = Math.min(rawP, 0.9992);
      const endAng = startAng + p * Math.PI * 2;

      // True angular conic gradient along clockwise travel
      let strokeStyle: string | CanvasGradient = rg.endCol;
      if (typeof ctx.createConicGradient === 'function') {
        const grad = ctx.createConicGradient(startAng, lcx, lcy);
        for (const [pos, col] of rg.stops) {
          grad.addColorStop(clamp(pos * p, 0, 1), col);
        }
        grad.addColorStop(1, rg.endCol);
        strokeStyle = grad;
      }

      ctx.save();
      ctx.shadowColor = rg.glow;
      ctx.shadowBlur = 22;

      // Origin rounded cap at 12 o'clock
      ctx.beginPath();
      ctx.arc(lcx, lcy - rg.r, capR, 0, Math.PI * 2);
      ctx.fillStyle = rg.startCol;
      ctx.fill();

      // Main swept arc body
      ctx.beginPath();
      ctx.arc(lcx, lcy, rg.r, startAng, endAng, false);
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = rg.w;
      ctx.lineCap = 'butt';
      ctx.stroke();
      ctx.restore();

      // Authentic Apple Watch leading-tip cast drop shadow clipped strictly inside the ring channel
      const ex = lcx + Math.cos(endAng) * rg.r;
      const ey = lcy + Math.sin(endAng) * rg.r;
      const tx = -Math.sin(endAng);
      const ty = Math.cos(endAng);

      ctx.save();
      ctx.beginPath();
      ctx.arc(lcx, lcy, rg.r + capR, 0, Math.PI * 2, false);
      ctx.arc(lcx, lcy, rg.r - capR, 0, Math.PI * 2, true);
      ctx.clip();

      ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetX = tx * 8;
      ctx.shadowOffsetY = ty * 8;
      ctx.beginPath();
      ctx.arc(ex, ey, capR - 0.5, 0, Math.PI * 2);
      ctx.fillStyle = rg.endCol;
      ctx.fill();
      ctx.restore();

      // Pure seamless glowing leading circular cap
      ctx.save();
      ctx.beginPath();
      ctx.arc(ex, ey, capR, 0, Math.PI * 2);
      ctx.fillStyle = rg.endCol;
      ctx.fill();
      ctx.restore();
    }

    // Delicate 12-o'clock Apple Watch directional micro-chevron
    ctx.save();
    ctx.strokeStyle = rawP > 0.02 ? 'rgba(255, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const my = lcy - rg.r;
    ctx.beginPath();
    ctx.moveTo(lcx - 3.5, my - 5.5);
    ctx.lineTo(lcx + 3.5, my);
    ctx.lineTo(lcx - 3.5, my + 5.5);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
  void cx;
  void cy;
}

/**
 * 打开 Apple Watch Ultra × visionOS 风格「三环精密听力算分仪」弹层
 * - 外圈 120 刻度精密表盘 + 3 道 OLED 锥形自发光同心环（Section C / A / B）
 * - 60fps 错峰扫圆、数字顺滑递增、25 根按官方权重区分高低的交互声谱柱（支持点击直接标错并实时重扫三环）
 */
let activeRingsModalClose: (() => void) | null = null;

export function openListeningRingsModal(options: ListeningRingsModalOptions): () => void {
  let level: ListeningExamLevel = options.initialLevel ?? 'cet6';
  const wrongSet = options.wrongSet;
  const uncertainSet = options.uncertainSet ?? new Set<number>();
  const targetDoc = resolveTargetDocument();
  const targetWin = targetDoc.defaultView ?? window;
  const lastTriggerEl = targetDoc.activeElement as HTMLElement | null;

  // 防止重复叠开多个三环弹层：先通过旧实例的 closeModal 完整注销 keydown 与 rAF，零泄漏
  activeRingsModalClose?.();
  activeRingsModalClose = null;
  targetDoc.querySelectorAll('.ciyu-rings-modal-backdrop').forEach((n) => n.remove());

  const backdrop = el('div', 'ciyu-ui ciyu-rings-modal-backdrop');
  const stopPortalSync = observePortalAccessibility(
    backdrop,
    typeof targetDoc.querySelector === 'function'
      ? targetDoc.querySelector<HTMLElement>('.ciyu-ui.ciyu-sidebar, .ciyu-ui.ciyu-wide-study-shell, .ciyu-ui.ciyu-root, .ciyu-ui[data-reduced-transparency]')
      : null
  );
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', '听力三环精密算分仪');

  const card = el('section', 'ciyu-rings-modal-card');
  backdrop.appendChild(card);

  // 1. 顶栏：品牌徽章 + 四六级快切 + 重播动画 + 关闭
  const topBar = el('header', 'ciyu-rm-top');
  const brand = el('div', 'ciyu-rm-brand');
  const sq = el('span', 'ciyu-rm-sq', '屿');
  const titleBox = el('div', 'ciyu-rm-title-box');
  const titleMain = el('strong', 'ciyu-rm-title');
  const titleSub = el('span', 'ciyu-rm-sub');
  titleBox.append(titleMain, titleSub);
  brand.append(sq, titleBox);

  const topActions = el('div', 'ciyu-rm-actions');
  const levelSeg = el('div', 'ciyu-rm-seg');
  const seg6 = el('button', 'ciyu-rm-seg-btn', '六级');
  seg6.type = 'button';
  const seg4 = el('button', 'ciyu-rm-seg-btn', '四级');
  seg4.type = 'button';
  levelSeg.append(seg6, seg4);

  const replayBtn = el('button', 'ciyu-rm-icon-btn');
  replayBtn.type = 'button';
  replayBtn.title = '重播 Apple 三环动画';
  replayBtn.setAttribute('aria-label', '重播三环动画');
  replayBtn.appendChild(createIcon('rotate-ccw', 'sm'));

  const copyBtn = el('button', 'ciyu-rm-icon-btn');
  copyBtn.type = 'button';
  copyBtn.title = '复制成绩摘要';
  copyBtn.setAttribute('aria-label', '复制成绩摘要');
  copyBtn.appendChild(createIcon('copy', 'sm'));

  const closeBtn = el('button', 'ciyu-rm-icon-btn ciyu-rm-close-btn');
  closeBtn.type = 'button';
  closeBtn.title = '关闭（Esc）';
  closeBtn.setAttribute('aria-label', '关闭听力三环算分仪');
  closeBtn.appendChild(createIcon('x', 'sm'));

  topActions.append(levelSeg, replayBtn, copyBtn, closeBtn);
  topBar.append(brand, topActions);

  // 2. 中部双栏主体：左侧 120 刻度三同心圆环 + 右侧苹果巨字排版与无框细线明细
  const split = el('div', 'ciyu-rm-split');

  const ringsVisual = el('div', 'ciyu-rm-rings-visual');
  const canvas = el('canvas', 'ciyu-rm-canvas');
  const dpr = Math.min(targetWin.devicePixelRatio || 2, 3);
  const logicalSize = 360;
  canvas.width = Math.round(logicalSize * dpr);
  canvas.height = Math.round(logicalSize * dpr);
  const hub = el('div', 'ciyu-rm-hub');
  const hubPctNum = el('span', 'ciyu-rm-pct-num', '0.0');
  const hubPctUnit = el('span', 'ciyu-rm-pct-unit', '%');
  const hubPctWrap = el('b', 'ciyu-rm-pct');
  hubPctWrap.append(hubPctNum, hubPctUnit);
  const hubLbl = el('span', 'ciyu-rm-hub-lbl', '得分率');
  hub.append(hubPctWrap, hubLbl);
  ringsVisual.append(canvas, hub);

  const rightCol = el('div', 'ciyu-rm-right');
  const heroBlock = el('div', 'ciyu-rm-hero');
  const heroKicker = el('span', 'ciyu-rm-kicker', 'LISTENING SCORE');
  const numRow = el('div', 'ciyu-rm-num-row');
  const scoreValEl = el('div', 'ciyu-rm-score-val', '0.0');
  const scoreDenomEl = el('div', 'ciyu-rm-score-denom', '/ 248.5');
  numRow.append(scoreValEl, scoreDenomEl);
  const gradePill = el('span', 'ciyu-rm-grade-pill');
  heroBlock.append(heroKicker, numRow, gradePill);

  const secLinesEl = el('div', 'ciyu-rm-sec-lines');
  rightCol.append(heroBlock, secLinesEl);
  split.append(ringsVisual, rightCol);

  // 3. 底部：25 根按官方分值权重区分高低的交互声谱柱（支持点击直接标错/恢复！）
  const foot = el('div', 'ciyu-rm-foot');
  const barRow = el('div', 'ciyu-rm-wbar-row');
  const metaRow = el('div', 'ciyu-rm-meta-row');
  foot.append(barRow, metaRow);

  card.append(topBar, split, foot);
  targetDoc.body.appendChild(backdrop);

  // 动画状态与光柱复用缓存
  let builtBarsLevel: ListeningExamLevel | null = null;
  const barBtnMap = new Map<
    number,
    { btn: HTMLButtonElement; secCode: string; weight: number; isDouble: boolean; hasGap: boolean }
  >();
  let rafId = 0;
  let closed = false;
  let curC = 0;
  let curA = 0;
  let curB = 0;
  let curScore = 0;
  let curPct = 0;

  function getTargets() {
    const summary = computeListeningScoreSummary(level, wrongSet);
    const byCode = new Map(summary.perSection.map((s) => [s.code, s]));
    const secC = byCode.get('C');
    const secA = byCode.get('A');
    const secB = byCode.get('B');
    return {
      summary,
      tC: secC && secC.max > 0 ? secC.earned / secC.max : 0,
      tA: secA && secA.max > 0 ? secA.earned / secA.max : 0,
      tB: secB && secB.max > 0 ? secB.earned / secB.max : 0,
      tScore: summary.roundedEarned,
      tPct: summary.roundedMax > 0 ? (summary.roundedEarned / summary.roundedMax) * 100 : 0,
    };
  }

  function renderStaticParts(animateWave: boolean): void {
    const { summary } = getTargets();
    const { roundedEarned, roundedMax, grade, perSection } = summary;
    const examTag = level === 'cet6' ? 'CET-6' : 'CET-4';
    const scale710 = roundedMax > 0 ? Math.round((roundedEarned / roundedMax) * 710) : 0;

    titleMain.textContent = `${examTag} · 纸质版听力算分器`;
    titleSub.textContent = options.paperTitle
      ? `${options.paperTitle} · 710 分制加权核算`
      : '710 分制 · 官方加权核算';

    seg6.classList.toggle('is-active', level === 'cet6');
    seg4.classList.toggle('is-active', level === 'cet4');

    scoreDenomEl.textContent = `/ ${roundedMax.toFixed(1)}`;
    gradePill.className = `ciyu-rm-grade-pill is-${grade.tone}`;
    gradePill.textContent = `${grade.label} · 折合 710 满分 ≈ ${scale710}`;

    // Section C -> A -> B 顺序与外/中/内三环完全一一对应
    const order: Array<{ code: 'C' | 'A' | 'B'; dotCls: string; desc: string }> =
      level === 'cet6'
        ? [
            { code: 'C', dotCls: 'is-blue', desc: '讲座 · 14.2分' },
            { code: 'A', dotCls: 'is-green', desc: '长对话 · 7.1分' },
            { code: 'B', dotCls: 'is-amber', desc: '短文 · 7.1分' },
          ]
        : [
            { code: 'C', dotCls: 'is-blue', desc: '听力篇章 · 14.2分' },
            { code: 'A', dotCls: 'is-green', desc: '短篇新闻 · 7.1分' },
            { code: 'B', dotCls: 'is-amber', desc: '长对话 · 7.1分' },
          ];

    const byCode = new Map(perSection.map((s) => [s.code, s]));
    secLinesEl.replaceChildren();
    for (const item of order) {
      const ps = byCode.get(item.code);
      if (!ps) continue;
      const row = el('div', 'ciyu-rm-sec-line');
      const dot = el('i', `ciyu-rm-dot ${item.dotCls}`);
      const codeEl = el('span', 'ciyu-rm-sl-code', `Section ${item.code}`);
      const descEl = el('span', 'ciyu-rm-sl-desc', item.desc);
      const valBox = el('span', 'ciyu-rm-sl-val');
      valBox.append(
        el('b', undefined, ps.earned.toFixed(1)),
        el('em', undefined, `/ ${ps.max.toFixed(1)}`)
      );
      row.append(dot, codeEl, descEl, valBox);
      secLinesEl.appendChild(row);
    }

    // 25 根交互加权声谱柱：仅在首次渲染、切换四/六级或重播入场波浪时重建；点击单根光柱原地更新状态，保留键盘焦点
    const blueprint = getListeningBlueprint(level);
    const secStartNums = new Set<number>();
    for (let si = 1; si < blueprint.length; si++) {
      const firstNum = blueprint[si].groups[0]?.numbers[0];
      if (firstNum !== undefined) secStartNums.add(firstNum);
    }

    const needRebuildBars = animateWave || builtBarsLevel !== level || barBtnMap.size === 0;
    if (needRebuildBars) {
      builtBarsLevel = level;
      barBtnMap.clear();
      barRow.replaceChildren();
      let idx = 0;
      for (const sec of blueprint) {
        const isDouble = sec.weight >= 14;
        for (const grp of sec.groups) {
          for (const num of grp.numbers) {
            const btn = el('button', 'ciyu-rm-wbar');
            btn.type = 'button';
            if (animateWave) {
              btn.style.setProperty('--ciyu-bar-delay', `${idx * 22}ms`);
            }
            const numLbl = el('span', 'ciyu-rm-wbar-num', String(num));
            const barSlot = el('span', 'ciyu-rm-wbar-bar');
            barSlot.appendChild(el('i'));
            btn.append(numLbl, barSlot);
            const meta = { btn, secCode: sec.code, weight: sec.weight, isDouble, hasGap: secStartNums.has(num) };
            barBtnMap.set(num, meta);
            btn.addEventListener('click', () => {
              if (wrongSet.has(num)) wrongSet.delete(num);
              else wrongSet.add(num);
              options.onChange?.(level);
              renderStaticParts(false);
              animateRings({ fromZero: false });
            });
            barRow.appendChild(btn);
            idx += 1;
          }
        }
      }
    }

    for (const [num, meta] of barBtnMap.entries()) {
      const isWrong = wrongSet.has(num);
      const isUncertain = !isWrong && uncertainSet.has(num);
      meta.btn.className = [
        'ciyu-rm-wbar',
        meta.isDouble ? 'is-2x' : 'is-1x',
        meta.hasGap ? 'has-gap' : '',
        isWrong ? 'is-wrong' : isUncertain ? 'is-uncertain' : 'is-ok',
        animateWave ? 'is-wave-in' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const stateText = isWrong ? '已标错（点击恢复正确）' : isUncertain ? '拿不准预警（点击标错）' : '正确（点击标错）';
      meta.btn.title = `第 ${num} 题 · Section ${meta.secCode}（${meta.weight.toFixed(1)} 分）· ${stateText}`;
      meta.btn.setAttribute('aria-label', meta.btn.title);
      meta.btn.setAttribute('aria-pressed', String(isWrong));
    }

    // 底部汇总元信息
    const wrongSorted = Array.from(wrongSet).sort((a, b) => a - b);
    const uncSorted = Array.from(uncertainSet)
      .filter((n) => !wrongSet.has(n))
      .sort((a, b) => a - b);
    const okCount = Math.max(0, 25 - wrongSorted.length);

    metaRow.replaceChildren();
    const okSpan = el('span');
    okSpan.append(el('b', undefined, `${okCount} / 25`), document.createTextNode(' 题正确'));
    metaRow.appendChild(okSpan);

    if (uncSorted.length > 0) {
      metaRow.appendChild(el('i'));
      metaRow.appendChild(
        el('span', 'is-amber', `Q${uncSorted.join(' · Q')} 拿不准预警`)
      );
    }

    metaRow.appendChild(el('i'));
    if (wrongSorted.length > 0) {
      metaRow.appendChild(
        el('span', 'is-red', `错题 Q${wrongSorted.join(' · Q')}`)
      );
    } else {
      metaRow.appendChild(el('span', 'is-ok-txt', '25 题全对满分'));
    }

    metaRow.appendChild(el('i'));
    metaRow.appendChild(el('span', 'ciyu-rm-hint', '点击光柱可实时标错调分'));
  }

  function animateRings(opts: { fromZero: boolean }): void {
    const raf = targetWin.requestAnimationFrame?.bind(targetWin) ?? window.requestAnimationFrame.bind(window);
    const caf = targetWin.cancelAnimationFrame?.bind(targetWin) ?? window.cancelAnimationFrame.bind(window);
    if (rafId) {
      caf(rafId);
      rafId = 0;
    }
    const { tC, tA, tB, tScore, tPct } = getTargets();

    if (prefersReducedMotion(targetDoc)) {
      curC = tC;
      curA = tA;
      curB = tB;
      curScore = tScore;
      curPct = tPct;
      drawChronometerRings(canvas, curC, curA, curB);
      scoreValEl.textContent = curScore.toFixed(1);
      hubPctNum.textContent = curPct.toFixed(1);
      gradePill.classList.add('is-revealed');
      return;
    }

    const sC = opts.fromZero ? 0 : curC;
    const sA = opts.fromZero ? 0 : curA;
    const sB = opts.fromZero ? 0 : curB;
    const sScore = opts.fromZero ? 0 : curScore;
    const sPct = opts.fromZero ? 0 : curPct;

    if (opts.fromZero) {
      gradePill.classList.remove('is-revealed');
    }

    const t0 = (targetWin.performance ?? performance).now();
    const dur = opts.fromZero ? 1120 : 620;
    const delayC = opts.fromZero ? 90 : 0;
    const delayA = opts.fromZero ? 190 : 40;
    const delayB = opts.fromZero ? 290 : 80;
    const totalMs = dur + delayB + 60;

    const tick = (now: number) => {
      if (closed) return;
      const elapsed = now - t0;

      const uC = easeOutExpo(clamp((elapsed - delayC) / dur));
      const uA = easeOutExpo(clamp((elapsed - delayA) / dur));
      const uB = easeOutExpo(clamp((elapsed - delayB) / dur));
      const uNum = easeOutCubic(clamp((elapsed - (opts.fromZero ? 60 : 0)) / (opts.fromZero ? 920 : 480)));

      curC = lerp(sC, tC, uC);
      curA = lerp(sA, tA, uA);
      curB = lerp(sB, tB, uB);
      curScore = lerp(sScore, tScore, uNum);
      curPct = lerp(sPct, tPct, uNum);

      drawChronometerRings(canvas, curC, curA, curB);
      scoreValEl.textContent = curScore.toFixed(1);
      hubPctNum.textContent = curPct.toFixed(1);

      if (opts.fromZero && elapsed >= 680) {
        gradePill.classList.add('is-revealed');
      }

      if (elapsed < totalMs) {
        rafId = raf(tick);
      } else {
        curC = tC;
        curA = tA;
        curB = tB;
        curScore = tScore;
        curPct = tPct;
        drawChronometerRings(canvas, curC, curA, curB);
        scoreValEl.textContent = curScore.toFixed(1);
        hubPctNum.textContent = curPct.toFixed(1);
        gradePill.classList.add('is-revealed');
        rafId = 0;
      }
    };

    rafId = raf(tick);
  }

  function closeModal(): void {
    if (closed) return;
    closed = true;
    if (activeRingsModalClose === closeModal) activeRingsModalClose = null;
    if (rafId) {
      const caf = targetWin.cancelAnimationFrame?.bind(targetWin) ?? window.cancelAnimationFrame.bind(window);
      caf(rafId);
      rafId = 0;
    }
    stopPortalSync();
    targetDoc.removeEventListener('keydown', onKeyDown, true);
    backdrop.classList.remove('is-open');
    backdrop.classList.add('is-closing');
    const setT = targetWin.setTimeout?.bind(targetWin) ?? window.setTimeout.bind(window);
    setT(() => {
      backdrop.remove();
    }, 220);
    if (lastTriggerEl?.isConnected) {
      lastTriggerEl.focus();
    }
    options.onClose?.();
  }
  activeRingsModalClose = closeModal;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      consumeEscapeEvent(e);
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = Array.from(
        card.querySelectorAll<HTMLElement>('button, [tabindex]')
      ).filter(
        (node) =>
          !(node as HTMLButtonElement).disabled &&
          node.getAttribute('tabindex') !== '-1' &&
          !node.closest('[hidden]')
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeEl = targetDoc.activeElement;
      if (!card.contains(activeEl)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && activeEl === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && activeEl === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  targetDoc.addEventListener('keydown', onKeyDown, true);

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closeModal();
  });
  closeBtn.addEventListener('click', () => closeModal());

  seg6.addEventListener('click', () => {
    if (level === 'cet6') return;
    level = 'cet6';
    options.onChange?.(level);
    renderStaticParts(false);
    animateRings({ fromZero: false });
  });
  seg4.addEventListener('click', () => {
    if (level === 'cet4') return;
    level = 'cet4';
    options.onChange?.(level);
    renderStaticParts(false);
    animateRings({ fromZero: false });
  });

  replayBtn.addEventListener('click', () => {
    renderStaticParts(true);
    animateRings({ fromZero: true });
  });

  copyBtn.addEventListener('click', () => {
    const { summary } = getTargets();
    const { roundedEarned, roundedMax, pct, grade, perSection } = summary;
    const label = level === 'cet6' ? '六级' : '四级';
    const titlePrefix = options.paperTitle ? `${options.paperTitle} · ` : '';
    const secStr = perSection
      .map((s) => `Sec ${s.code} ${s.earned.toFixed(1)}/${s.max.toFixed(1)}`)
      .join(' | ');
    const wrongSorted = Array.from(wrongSet).sort((a, b) => a - b);
    const wrongStr = wrongSorted.length > 0 ? `错题：Q${wrongSorted.join(', Q')}` : '全对';
    const text = `${titlePrefix}${label}听力得分：${roundedEarned.toFixed(1)} / ${roundedMax.toFixed(1)}（${grade.label} ${pct}%）｜${secStr}｜${wrongStr}`;
    const done = () => showCiyuToast('已复制听力三环成绩摘要', { tone: 'success' });
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(done).catch(() => {
        showCiyuToast('复制失败，请手动复制成绩摘要', { tone: 'error' });
      });
    } else {
      done();
    }
  });

  renderStaticParts(true);
  drawChronometerRings(canvas, 0, 0, 0);

  // 触发 Apple Spring 弹入、自动聚焦关闭按钮与三环错峰扫圆
  queueMicrotask(() => {
    if (!closed) closeBtn.focus();
  });
  const rafOpen = targetWin.requestAnimationFrame?.bind(targetWin) ?? window.requestAnimationFrame.bind(window);
  rafOpen(() => {
    if (closed) return;
    backdrop.classList.add('is-open');
    animateRings({ fromZero: true });
  });

  return closeModal;
}
