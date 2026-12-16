import { el, svgEl } from '../dom';
import type { RetentionTrendSummary } from '../types';

/**
 * 方案 6：Apple Health 风格近 14/30 天记忆保持率 & 词汇增长迷你趋势卡
 * 纯 SVG 矢量化绘制，零外部图表库、零额外存储负担，支持无障碍语义朗读。
 */
export function buildRetentionTrendCard(
  trend: RetentionTrendSummary,
  compact = false
): HTMLElement {
  const box = el(
    'div',
    compact ? 'ciyu-trend-card ciyu-trend-card--compact' : 'ciyu-trend-card'
  );
  const points = trend.points || [];
  const head = el('div', 'ciyu-trend-head');
  const title = el('span', 'ciyu-trend-title', `近 ${trend.windowDays} 天记忆保持率走势`);
  const summaryText =
    trend.totalReviews > 0
      ? `均保持率 ${trend.avgRetentionPct}% · 稳固 ${trend.currentMastered} 词`
      : `稳固 ${trend.currentMastered} 词 · 累计活跃 ${trend.activeDaysCount} 天`;
  const badge = el('span', 'ciyu-trend-badge', summaryText);
  head.append(title, badge);
  box.appendChild(head);

  const hasActivity =
    trend.totalReviews > 0 ||
    points.some((p) => p.reviewed > 0 || typeof p.retentionPct === 'number');
  if (!hasActivity) {
    box.appendChild(
      el(
        'p',
        'ciyu-toggle-desc',
        '完成首轮复习后，这里将自动绘制你的专属记忆保持率曲线。'
      )
    );
    const foot = el('div', 'ciyu-trend-foot');
    foot.append(
      el('span', undefined, `活跃 0 / ${trend.windowDays} 天 · 稳固 ${trend.currentMastered} 词`)
    );
    box.appendChild(foot);
    return box;
  }

  const W = 280;
  const H = compact ? 64 : 76;
  const padL = 8;
  const padR = 8;
  const padT = 10;
  const padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const svg = svgEl('svg', {
    class: 'ciyu-trend-svg',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': `近 ${trend.windowDays} 天学习走势：共复习 ${trend.totalReviews} 次，平均保持率 ${trend.avgRetentionPct}%，累计稳固掌握 ${trend.currentMastered} 词`,
  });

  // 水平基准参考线（80% 目标记忆保持线）
  const guideY = padT + plotH * 0.2;
  svg.appendChild(
    svgEl('line', {
      class: 'ciyu-trend-guide',
      x1: String(padL),
      x2: String(W - padR),
      y1: guideY.toFixed(1),
      y2: guideY.toFixed(1),
    })
  );

  const count = Math.max(1, points.length);
  const maxRev = Math.max(4, ...points.map((p) => p.reviewed));
  const stepX = count > 1 ? plotW / (count - 1) : plotW;
  const barW = Math.max(4, Math.min(10, (plotW / count) * 0.45));

  const lineCoords: string[] = [];
  const dots: Array<{ x: number; y: number; title: string }> = [];

  points.forEach((pt, idx) => {
    const x = count > 1 ? padL + idx * stepX : padL + plotW / 2;
    if (pt.reviewed > 0) {
      const barH = Math.max(4, (pt.reviewed / maxRev) * (plotH * 0.72));
      svg.appendChild(
        svgEl('rect', {
          class: 'ciyu-trend-bar',
          x: (x - barW / 2).toFixed(1),
          y: (padT + plotH - barH).toFixed(1),
          width: barW.toFixed(1),
          height: barH.toFixed(1),
          rx: '2',
        })
      );
    }
    if (typeof pt.retentionPct === 'number') {
      const clampedPct = Math.max(0, Math.min(100, pt.retentionPct));
      const y = padT + plotH * (1 - clampedPct / 100);
      lineCoords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      dots.push({
        x,
        y,
        title: `${pt.label}：复习 ${pt.reviewed} 次 · 保持率 ${clampedPct}%`,
      });
    }
  });

  if (lineCoords.length >= 2) {
    svg.appendChild(
      svgEl('polyline', {
        class: 'ciyu-trend-line',
        points: lineCoords.join(' '),
      })
    );
  }
  for (const d of dots) {
    const c = svgEl('circle', {
      class: 'ciyu-trend-dot',
      cx: d.x.toFixed(1),
      cy: d.y.toFixed(1),
      r: '2.4',
    });
    const t = svgEl('title');
    t.textContent = d.title;
    c.appendChild(t);
    svg.appendChild(c);
  }

  // 首/中/末日期刻度
  const tickIndices =
    points.length >= 3
      ? [0, Math.floor((points.length - 1) / 2), points.length - 1]
      : points.map((_, idx) => idx);
  for (const ti of tickIndices) {
    const pt = points[ti];
    if (!pt) continue;
    const x = count > 1 ? padL + ti * stepX : padL + plotW / 2;
    const lbl = svgEl('text', {
      class: 'ciyu-trend-axis-label',
      x: x.toFixed(1),
      y: String(H - 2),
      'text-anchor': ti === 0 ? 'start' : ti === points.length - 1 ? 'end' : 'middle',
    });
    lbl.textContent = pt.label;
    svg.appendChild(lbl);
  }

  box.appendChild(svg);

  const foot = el('div', 'ciyu-trend-foot');
  foot.append(
    el(
      'span',
      undefined,
      `活跃 ${trend.activeDaysCount} / ${trend.windowDays} 天 · 共复习 ${trend.totalReviews} 次`
    ),
    el('span', 'ciyu-trend-legend', '柱＝复习量 · 线＝保持率（虚线 80%）')
  );
  box.appendChild(foot);
  return box;
}
