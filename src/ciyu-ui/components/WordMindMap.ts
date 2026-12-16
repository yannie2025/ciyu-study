import { el } from '../dom';
import { createIcon } from '../icons';
import { consumeEscapeEvent, resolveTargetDocument } from '../keyboard';
import type {
  ResultCardCallbacks,
  WordEntry,
  WordMindMapGroup,
  WordMindMapInsertFormat,
  WordMindMapNode,
  WordMindMapState,
} from '../types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FS_W = 1160;
const FS_H = 640;
const FS_CX = FS_W / 2;
const FS_CY = FS_H / 2;

const GROUP_ORDER: ReadonlyArray<WordMindMapGroup> = ['syn', 'fam', 'ant', 'assoc'];

const GROUP_META: Record<
  WordMindMapGroup,
  { label: string; shortLabel: string; corner: 'tl' | 'tr' | 'bl' | 'br' }
> = {
  syn: { label: '近义辨析', shortLabel: '近义', corner: 'tl' },
  fam: { label: '同源词族', shortLabel: '词族', corner: 'tr' },
  ant: { label: '反义对照', shortLabel: '反义', corner: 'bl' },
  assoc: { label: '形近·联想', shortLabel: '联想', corner: 'br' },
};

let svgUidSeq = 0;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
  }
  return node;
}

function truncateText(text: string, maxLen: number): string {
  const s = String(text || '').trim();
  return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
}

/** 粗略估算混合中英文字符串渲染宽度，便于为 SVG 胶囊留出自然呼吸余量 */
function estimateTextWidth(text: string, charPx: number): number {
  let w = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    w += code > 255 ? charPx * 1.68 : charPx * 0.94;
  }
  return w;
}

/** 从词条释义提取极简一行中文（供中心星胶囊展示） */
function formatCenterSummary(entry: WordEntry, state: WordMindMapState): string {
  const firstSense = entry.senses?.[0];
  const pos = (firstSense?.partOfSpeech || '').trim();
  const zh = truncateText(
    (firstSense?.meaningZh || state.meaningCue || '').replace(/[；;]+/g, '，'),
    16
  );
  if (pos && zh) return `${pos} ${zh}`;
  return zh || pos;
}

/**
 * 精密排布的四象限两级星图预设锚点：
 * - Tier 1（index 0）：象限黄金位空心主环 + 磨砂胶囊
 * - Tier 2（index 1..4）：沿星轨优雅外扩的安静微点，与主环胶囊和四角图例完全零重叠
 */
interface StarAnchor {
  x: number;
  y: number;
  tier: 1 | 2;
  labelAlign: 'middle' | 'start' | 'end';
  labelDx: number;
  labelDy: number;
}

const QUADRANT_ANCHORS: Record<WordMindMapGroup, ReadonlyArray<StarAnchor>> = {
  // 左上：近义辨析
  syn: [
    { x: 356, y: 214, tier: 1, labelAlign: 'middle', labelDx: 0, labelDy: 29 },
    { x: 220, y: 264, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 19 },
    { x: 312, y: 142, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
    { x: 176, y: 196, tier: 2, labelAlign: 'end', labelDx: -10, labelDy: 4 },
    { x: 458, y: 148, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: -12 },
  ],
  // 右上：同源词族
  fam: [
    { x: 804, y: 214, tier: 1, labelAlign: 'middle', labelDx: 0, labelDy: 29 },
    { x: 940, y: 264, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 19 },
    { x: 848, y: 142, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
    { x: 984, y: 196, tier: 2, labelAlign: 'start', labelDx: 10, labelDy: 4 },
    { x: 702, y: 148, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: -12 },
  ],
  // 左下：反义对照
  ant: [
    { x: 356, y: 426, tier: 1, labelAlign: 'middle', labelDx: 0, labelDy: 29 },
    { x: 220, y: 382, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
    { x: 312, y: 500, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
    { x: 176, y: 446, tier: 2, labelAlign: 'end', labelDx: -10, labelDy: 4 },
    { x: 458, y: 490, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
  ],
  // 右下：形近·联想
  assoc: [
    { x: 804, y: 426, tier: 1, labelAlign: 'middle', labelDx: 0, labelDy: 29 },
    { x: 940, y: 382, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
    { x: 848, y: 500, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
    { x: 984, y: 446, tier: 2, labelAlign: 'start', labelDx: 10, labelDy: 4 },
    { x: 702, y: 490, tier: 2, labelAlign: 'middle', labelDx: 0, labelDy: 18 },
  ],
};

interface LayoutNode {
  node: WordMindMapNode;
  tier: 1 | 2;
  x: number;
  y: number;
  parentPrimaryId: string | null;
  labelAlign: 'middle' | 'start' | 'end';
  labelDx: number;
  labelDy: number;
}

function computeConstellationLayout(
  nodes: WordMindMapNode[],
  activeGroups: Set<WordMindMapGroup>
): LayoutNode[] {
  const result: LayoutNode[] = [];
  for (const grp of GROUP_ORDER) {
    if (!activeGroups.has(grp)) continue;
    const list = nodes.filter((n) => n.group === grp).slice(0, 5);
    if (list.length === 0) continue;
    const anchors = QUADRANT_ANCHORS[grp];
    const primaryId = list[0]?.id ?? null;

    list.forEach((node, idx) => {
      const anchor = anchors[idx] ?? anchors[anchors.length - 1];
      result.push({
        node,
        tier: idx === 0 ? 1 : 2,
        x: anchor.x,
        y: anchor.y,
        parentPrimaryId: idx === 0 ? null : primaryId,
        labelAlign: anchor.labelAlign,
        labelDx: anchor.labelDx,
        labelDy: anchor.labelDy,
      });
    });
  }
  return result;
}

/**
 * 侧栏精简「发散词网」卡片：
 * - 缩略图与全屏星图共享同一套「Obsidian Graph × Apple 极简星空」语言：
 *   柔和同心星轨 + 发光蓝星中心 + 4 象限空心彩环主节点 + 外围微点 + 极细直线星轨
 * - 单击缩略图直接全屏展开；下方四维词条支持就地选「添加到派生词 / 跳转到此词(组)」
 * - 跳转离开原词网后顶部常驻「← 返回原词词网」与「回起点」
 */
export interface WordMindMapCompactOptions {
  entry: WordEntry;
  state: WordMindMapState;
  callbacks: ResultCardCallbacks;
  activeNodeId: string | null;
  onSelectActiveNode: (nodeId: string | null) => void;
  onOpenFullscreen: () => void;
}

export function buildWordMindMapCompactCard(opts: WordMindMapCompactOptions): HTMLElement {
  const { entry, state, callbacks, activeNodeId, onSelectActiveNode, onOpenFullscreen } = opts;
  const uid = ++svgUidSeq;

  const section = el('section', 'ciyu-mm-compact-card');
  section.setAttribute('aria-label', '发散词网星图');

  // 1. 返回原词网导航条
  if (state.trail && state.trail.length > 1) {
    const prevWord = state.trail[state.trail.length - 2];
    const rootWord = state.trail[0];
    const backBar = el('div', 'ciyu-mm-back-bar');

    const backBtn = el('button', 'ciyu-mm-back-btn');
    backBtn.type = 'button';
    backBtn.title = `返回「${prevWord}」的发散词网`;
    backBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, `返回「${prevWord}」词网`));
    backBtn.addEventListener('click', () => callbacks.onJumpMindMapWord?.(prevWord));
    backBar.appendChild(backBtn);

    if (rootWord && rootWord.toLowerCase() !== prevWord.toLowerCase()) {
      const rootBtn = el('button', 'ciyu-mm-back-root-btn', `回起点 ${rootWord}`);
      rootBtn.type = 'button';
      rootBtn.addEventListener('click', () => callbacks.onJumpMindMapWord?.(rootWord));
      backBar.appendChild(rootBtn);
    }
    section.appendChild(backBar);
  }

  // 2. 顶栏
  const head = el('div', 'ciyu-mm-head');
  const titleWrap = el('div', 'ciyu-mm-title-wrap');
  const headIcon = createIcon('network', 'sm');
  headIcon.classList.add('ciyu-suggest-head-icon');
  titleWrap.append(
    headIcon,
    el('span', 'ciyu-section-label', '发散词网'),
    el('span', 'ciyu-mm-source-tag', `${state.nodes.length} 词`)
  );

  const openFsBtn = el('button', 'ciyu-mm-fs-trigger');
  openFsBtn.type = 'button';
  openFsBtn.title = '全屏展开交互式发散星图';
  openFsBtn.append(createIcon('maximize-2', 'sm'), el('span', undefined, '全屏星图'));
  openFsBtn.addEventListener('click', () => onOpenFullscreen());

  head.append(titleWrap, openFsBtn);
  section.appendChild(head);

  // 3. Obsidian Graph × Apple 极简星空微缩预览窗（与全屏同源同魂，点击直达全屏）
  const previewBtn = el('button', 'ciyu-og-mini-canvas');
  previewBtn.type = 'button';
  previewBtn.title = '点击展开全屏发散星图';
  previewBtn.addEventListener('click', () => onOpenFullscreen());

  const miniSvg = svgEl('svg', {
    class: 'ciyu-og-mini-svg',
    viewBox: '0 -12 360 180',
    'aria-hidden': 'true',
  });

  const miniDefs = svgEl('defs');
  const miniGlowId = `ciyu-og-mini-glow-${uid}`;
  const miniGrad = svgEl('radialGradient', { id: miniGlowId, cx: '50%', cy: '50%', r: '50%' });
  miniGrad.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#38a1ff', 'stop-opacity': '0.46' }),
    svgEl('stop', { offset: '50%', 'stop-color': '#007aff', 'stop-opacity': '0.14' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#007aff', 'stop-opacity': '0' })
  );
  miniDefs.appendChild(miniGrad);
  miniSvg.appendChild(miniDefs);

  const mCx = 180;
  const mCy = 74;

  // 同心淡星轨
  miniSvg.append(
    svgEl('circle', { class: 'ciyu-og-orbit', cx: mCx, cy: mCy, r: 30 }),
    svgEl('circle', { class: 'ciyu-og-orbit ciyu-og-orbit--outer', cx: mCx, cy: mCy, r: 62 }),
    svgEl('circle', { class: 'ciyu-og-orbit ciyu-og-orbit--outer', cx: mCx, cy: mCy, r: 102 })
  );

  // 四象限微缩主环 + 外围微点坐标
  const miniSlots: ReadonlyArray<{
    grp: WordMindMapGroup;
    px: number;
    py: number;
    s1x: number;
    s1y: number;
    s2x: number;
    s2y: number;
    pillDy: number;
  }> = [
    { grp: 'syn', px: 96, py: 42, s1x: 42, s1y: 56, s2x: 78, s2y: 19, pillDy: 16 },
    { grp: 'fam', px: 264, py: 42, s1x: 318, s1y: 56, s2x: 282, s2y: 19, pillDy: 16 },
    { grp: 'ant', px: 96, py: 112, s1x: 42, s1y: 98, s2x: 76, s2y: 136, pillDy: 16 },
    { grp: 'assoc', px: 264, py: 112, s1x: 318, s1y: 98, s2x: 284, s2y: 136, pillDy: 16 },
  ];

  const miniRays = svgEl('g');
  const miniDots = svgEl('g');

  for (const slot of miniSlots) {
    const list = state.nodes.filter((n) => n.group === slot.grp);
    if (list.length === 0) continue;
    const primary = list[0];
    const sec1 = list[1];
    const sec2 = list[2];

    // 中心 -> 主环极细直线
    miniRays.appendChild(
      svgEl('line', {
        class: `ciyu-og-ray ciyu-og-ray--primary ciyu-og-ray--${slot.grp}`,
        x1: mCx,
        y1: mCy,
        x2: slot.px,
        y2: slot.py,
      })
    );

    if (sec1) {
      miniRays.append(
        svgEl('line', {
          class: `ciyu-og-ray ciyu-og-ray--secondary ciyu-og-ray--${slot.grp}`,
          x1: mCx,
          y1: mCy,
          x2: slot.s1x,
          y2: slot.s1y,
        }),
        svgEl('line', {
          class: `ciyu-og-ray ciyu-og-ray--secondary ciyu-og-ray--${slot.grp}`,
          x1: slot.px,
          y1: slot.py,
          x2: slot.s1x,
          y2: slot.s1y,
        })
      );
      miniDots.appendChild(
        svgEl('circle', {
          class: `ciyu-og-t2-dot ciyu-og-t2-dot--${slot.grp}`,
          cx: slot.s1x,
          cy: slot.s1y,
          r: 2.1,
        })
      );
    }

    if (sec2) {
      miniRays.appendChild(
        svgEl('line', {
          class: `ciyu-og-ray ciyu-og-ray--secondary ciyu-og-ray--${slot.grp}`,
          x1: slot.px,
          y1: slot.py,
          x2: slot.s2x,
          y2: slot.s2y,
        })
      );
      miniDots.appendChild(
        svgEl('circle', {
          class: `ciyu-og-t2-dot ciyu-og-t2-dot--${slot.grp}`,
          cx: slot.s2x,
          cy: slot.s2y,
          r: 1.8,
        })
      );
    }

    // 主节点：标志性空心彩色圆环
    miniDots.appendChild(
      svgEl('circle', {
        class: `ciyu-og-t1-ring ciyu-og-t1-ring--${slot.grp}${primary.selected ? ' ciyu-og-t1-ring--selected' : ''}`,
        cx: slot.px,
        cy: slot.py,
        r: 4.8,
      })
    );
    if (primary.selected) {
      miniDots.appendChild(
        svgEl('circle', {
          class: 'ciyu-og-t1-selected-core',
          cx: slot.px,
          cy: slot.py,
          r: 2.1,
        })
      );
    }

    // 主环下方迷你毛玻璃词胶囊
    const miniWord = truncateText(primary.word, 12);
    const pillW = Math.min(98, Math.max(46, Math.round(estimateTextWidth(miniWord, 6.2) + 16)));
    const pillY = slot.py + slot.pillDy - 8;
    miniDots.appendChild(
      svgEl('rect', {
        class: 'ciyu-og-mini-pill-bg',
        x: slot.px - pillW / 2,
        y: pillY,
        width: pillW,
        height: 16,
        rx: 8,
      })
    );
    const lbl = svgEl('text', {
      class: 'ciyu-og-mini-pill-text',
      x: slot.px,
      y: pillY + 11.2,
      'text-anchor': 'middle',
    });
    lbl.textContent = miniWord;
    miniDots.appendChild(lbl);
  }

  miniSvg.append(miniRays, miniDots);

  // 中心发光主星 + 下方单行胶囊
  const centerG = svgEl('g');
  centerG.append(
    svgEl('circle', { cx: mCx, cy: mCy, r: 22, fill: `url(#${miniGlowId})` }),
    svgEl('circle', { class: 'ciyu-og-center-aura', cx: mCx, cy: mCy, r: 10.5 }),
    svgEl('circle', { class: 'ciyu-og-center-core', cx: mCx, cy: mCy, r: 6.4 })
  );

  const centerWord = truncateText(state.word, 14);
  const centerPillW = Math.min(126, Math.max(58, Math.round(estimateTextWidth(centerWord, 7) + 20)));
  centerG.appendChild(
    svgEl('rect', {
      class: 'ciyu-og-center-pill-bg',
      x: mCx - centerPillW / 2,
      y: mCy + 13,
      width: centerPillW,
      height: 20,
      rx: 10,
    })
  );
  const centerLbl = svgEl('text', {
    class: 'ciyu-og-mini-center-text',
    x: mCx,
    y: mCy + 26.5,
    'text-anchor': 'middle',
  });
  centerLbl.textContent = centerWord;
  centerG.appendChild(centerLbl);
  miniSvg.appendChild(centerG);

  previewBtn.appendChild(miniSvg);

  // 微缩画布左上/右上极简色点图例提示 + 右下全屏展开胶囊
  const miniLegend = el('div', 'ciyu-og-mini-legend');
  for (const grp of GROUP_ORDER) {
    if (!state.nodes.some((n) => n.group === grp)) continue;
    const item = el('span', 'ciyu-og-mini-legend-item');
    item.append(
      el('span', `ciyu-mm-dot ciyu-mm-dot--${grp}`),
      el('span', undefined, GROUP_META[grp].shortLabel)
    );
    miniLegend.appendChild(item);
  }

  previewBtn.appendChild(miniLegend);
  section.appendChild(previewBtn);

  // 4. 侧栏四维精简词胶囊（单击词条原地展开操作条：添加到派生词 / 跳转到此词）
  const derivSet = new Set(
    (entry.derivatives || []).map((d) => String(d.word || '').trim().toLowerCase()).filter(Boolean)
  );
  const groupsWrap = el('div', 'ciyu-mm-preview-groups');
  for (const grp of GROUP_ORDER) {
    const list = state.nodes.filter((n) => n.group === grp);
    if (list.length === 0) continue;

    const row = el('div', 'ciyu-mm-preview-row');
    const tag = el('span', 'ciyu-mm-preview-tag');
    tag.append(
      el('span', `ciyu-mm-dot ciyu-mm-dot--${grp}`),
      el('span', undefined, GROUP_META[grp].shortLabel)
    );
    row.appendChild(tag);

    const pills = el('div', 'ciyu-mm-preview-pills');
    for (const node of list.slice(0, 4)) {
      const isFocused = activeNodeId === node.id;
      const isDeriv = derivSet.has(node.word.toLowerCase());
      const chip = el('span', 'ciyu-mm-chip');
      if (node.selected) chip.classList.add('ciyu-mm-chip--selected');
      if (isFocused) chip.classList.add('ciyu-mm-chip--focused');

      const dotBtn = el(
        'button',
        node.selected ? 'ciyu-mm-chip-dot ciyu-mm-chip-dot--on' : 'ciyu-mm-chip-dot'
      );
      dotBtn.type = 'button';
      dotBtn.title = node.selected ? '取消蓝点勾选' : '蓝点勾选（写入星图/笔记）';
      dotBtn.setAttribute('aria-pressed', String(node.selected));
      dotBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onToggleMindMapNode?.(entry.id, node.id);
      });

      const wordBtn = el('button', 'ciyu-mm-chip-word', node.word);
      wordBtn.type = 'button';
      wordBtn.title = `${node.word}${node.cue ? ` · ${node.cue}` : ''}（单击选择添加到派生词或跳转）`;
      wordBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectActiveNode(isFocused ? null : node.id);
      });

      chip.append(dotBtn, wordBtn);
      if (isDeriv) {
        chip.appendChild(el('span', 'ciyu-mm-chip-deriv-mark', '派'));
      }
      pills.appendChild(chip);
    }

    row.appendChild(pills);
    groupsWrap.appendChild(row);
  }
  section.appendChild(groupsWrap);

  // 4.5 侧栏原地操作条（单击任意词胶囊后浮现：添加到派生词 / 跳转到此词组）
  const activeNode = activeNodeId
    ? state.nodes.find((n) => n.id === activeNodeId) ?? null
    : null;
  if (activeNode) {
    const isDeriv = derivSet.has(activeNode.word.toLowerCase());
    const isPhrase = /\s/.test(activeNode.word.trim());
    const actionBar = el('div', 'ciyu-mm-inline-action');

    const info = el('div', 'ciyu-mm-inline-info');
    const infoTop = el('div', 'ciyu-mm-inline-top');
    infoTop.append(
      el('span', `ciyu-mm-dot ciyu-mm-dot--${activeNode.group}`),
      el('span', 'ciyu-mm-inline-word', activeNode.word),
      el('span', 'ciyu-badge ciyu-badge--subtle', GROUP_META[activeNode.group].shortLabel)
    );
    info.appendChild(infoTop);
    if (activeNode.cue) {
      info.appendChild(el('span', 'ciyu-mm-inline-cue', activeNode.cue));
    }

    const btns = el('div', 'ciyu-mm-inline-btns');
    if (callbacks.onToggleMindMapDerivative) {
      const derivBtn = el(
        'button',
        isDeriv ? 'ciyu-btn ciyu-btn--primary ciyu-btn--sm' : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm'
      );
      derivBtn.type = 'button';
      derivBtn.title = isDeriv
        ? '已加入本词派生词，点击「插入笔记」将一并写入'
        : '添加到当前单词的派生词，写入笔记时自动带上';
      derivBtn.append(
        createIcon(isDeriv ? 'check' : 'plus', 'sm'),
        el('span', undefined, isDeriv ? '已加派生词' : '添加到派生词')
      );
      derivBtn.addEventListener('click', () => {
        callbacks.onToggleMindMapDerivative?.(entry.id, activeNode.id);
      });
      btns.appendChild(derivBtn);
    }

    if (callbacks.onJumpMindMapWord) {
      const jumpBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
      jumpBtn.type = 'button';
      jumpBtn.title = `跳转到「${activeNode.word}」，顶部保留返回原词网按钮`;
      jumpBtn.append(
        el('span', undefined, isPhrase ? '跳转到此词组' : '跳转到此词'),
        createIcon('arrow-up-right', 'sm')
      );
      jumpBtn.addEventListener('click', () => {
        onSelectActiveNode(null);
        callbacks.onJumpMindMapWord?.(activeNode.word);
      });
      btns.appendChild(jumpBtn);
    }

    actionBar.append(info, btns);
    section.appendChild(actionBar);
  }

  // 5. 极简底部操作条
  const selectedCount = state.nodes.filter((n) => n.selected).length;
  const addedDerivCount = state.nodes.filter((n) => derivSet.has(n.word.toLowerCase())).length;
  const foot = el('div', 'ciyu-mm-compact-foot');
  const summaryText =
    addedDerivCount > 0 && selectedCount > 0
      ? `已加 ${addedDerivCount} 派生 · 勾选 ${selectedCount}`
      : addedDerivCount > 0
        ? `已加 ${addedDerivCount} 派生词`
        : selectedCount > 0
          ? `已蓝点勾选 ${selectedCount} 词`
          : '点星图全屏 · 点词加派生或跳转';
  foot.appendChild(el('span', 'ciyu-mm-selection-hint', summaryText));

  const footActions = el('div', 'ciyu-mm-compact-actions');
  if (callbacks.onInsertToNote && addedDerivCount > 0) {
    const writeNoteBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    writeNoteBtn.type = 'button';
    writeNoteBtn.title = '把当前词条及已添加的派生词一并写入当前笔记';
    writeNoteBtn.append(createIcon('file-plus', 'sm'), el('span', undefined, '写入笔记'));
    writeNoteBtn.addEventListener('click', () => {
      callbacks.onInsertToNote?.(entry, '');
    });
    footActions.appendChild(writeNoteBtn);
  }
  if (callbacks.onInsertSelectedMindMap) {
    const quickMermaid = el(
      'button',
      addedDerivCount > 0 ? 'ciyu-btn ciyu-btn--glass ciyu-btn--sm' : 'ciyu-btn ciyu-btn--primary ciyu-btn--sm'
    );
    quickMermaid.type = 'button';
    quickMermaid.title =
      selectedCount > 0
        ? `插入已蓝点勾选的 ${selectedCount} 个词为 Mermaid 思维导图`
        : '一键插入全部发散词为 Mermaid 思维导图';
    quickMermaid.append(
      createIcon('network', 'sm'),
      el('span', undefined, selectedCount > 0 ? `插导图（${selectedCount}）` : '一键插 Mermaid')
    );
    quickMermaid.addEventListener('click', () => {
      callbacks.onInsertSelectedMindMap?.(entry, 'note', 'mermaid');
    });
    footActions.appendChild(quickMermaid);
  }

  foot.appendChild(footActions);
  section.appendChild(foot);

  return section;
}

/**
 * 全屏沉浸式发散词网星图浮层（100vw × 100vh）：
 * - 严格还原 Obsidian Graph × Apple 空间极简视觉：
 *   * 居中微距副标 + 「发散词网」主标题
 *   * 四角漂浮极简分类图例胶囊（支持点击开关象限、悬停联动高亮）
 *   * 发光蓝星中心 + 精致白环 + 下方毛玻璃释义胶囊
 *   * Tier 1 四象限空心彩环主节点 + 单行半透明胶囊
 *   * Tier 2 外围安静微光星点 + 极细直线星轨
 *   * 底部居中悬浮单胶囊控制坞：`已选 N 节点 | [结构化列表 | Mermaid 导图] | [插入 Mermaid 思维导图]`
 * - 支持滚轮缩放、画布拖拽平移、节点单独拖拽、悬停聚焦淡化、单击原地选「添加到派生词 / 跳转」与「← 返回原词」
 */
export interface WordMindMapFullscreenHandle {
  update(entry: WordEntry, state: WordMindMapState, callbacks: ResultCardCallbacks): void;
  destroy(): void;
}

export type FullscreenStarfieldHandle = WordMindMapFullscreenHandle;

export function createWordMindMapFullscreenOverlay(
  initialEntry: WordEntry,
  initialState: WordMindMapState,
  initialCallbacks: ResultCardCallbacks,
  onClose: () => void
): WordMindMapFullscreenHandle {
  let entry = initialEntry;
  let state = initialState;
  let callbacks = initialCallbacks;
  let activeGroups = new Set<WordMindMapGroup>(['syn', 'fam', 'ant', 'assoc']);
  let inspectedNodeId: string | null = null;
  let drawerOpen = false;
  let insertFormat: WordMindMapInsertFormat = 'mermaid';
  const uid = ++svgUidSeq;

  // 相机视口（支持滚轮缩放与拖拽平移）
  let camScale = 1;
  let camX = 0;
  let camY = 0;

  // 节点自由拖拽位置记忆（切词时重置）
  const customPositions = new Map<string, { x: number; y: number }>();

  const backdrop = el('div', 'ciyu-ui ciyu-og-fs-backdrop');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', '全屏发散词网星图');

  const shell = el('div', 'ciyu-og-fs-shell');
  backdrop.appendChild(shell);

  const targetDoc = resolveTargetDocument();
  const srcUiRoot =
    typeof targetDoc?.querySelector === 'function'
      ? targetDoc.querySelector<HTMLElement>('.ciyu-ui.ciyu-sidebar, .ciyu-ui')
      : null;
  if (srcUiRoot) {
    if (srcUiRoot.dataset?.reducedTransparency === 'true' || srcUiRoot.classList?.contains?.('ciyu-reduced-transparency')) {
      backdrop.dataset.reducedTransparency = 'true';
      backdrop.classList.add('ciyu-reduced-transparency');
    }
    if (srcUiRoot.dataset?.reducedMotion === 'true' || srcUiRoot.classList?.contains?.('ciyu-reduced-motion')) {
      backdrop.dataset.reducedMotion = 'true';
      backdrop.classList.add('ciyu-reduced-motion');
    }
  }
  const lastTriggerEl = targetDoc.activeElement as HTMLElement | null;
  let hasInitialFocused = false;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      consumeEscapeEvent(e);
      onClose();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = Array.from(
        shell.querySelectorAll<HTMLElement>('button, [tabindex]')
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
      if (!shell.contains(activeEl)) {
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

  function resetCamera(): void {
    camScale = 1;
    camX = 0;
    camY = 0;
    customPositions.clear();
  }

  function buildSourceEyebrow(): string {
    if (state.aiEnhanced) {
      return `OBSIDIAN GRAPH  ·  AI 深度发散词网  ·  ${state.nodes.length} 词`;
    }
    if (state.source) {
      return `OBSIDIAN GRAPH  ·  ${state.source}  ·  ${state.nodes.length} 词`;
    }
    return 'OBSIDIAN GRAPH  ·  4,976 词高频词网  ·  0ms 秒弹';
  }

  function render(): void {
    const prevDrawer = shell.querySelector<HTMLElement>('.ciyu-og-drawer');
    const savedDrawerScrollTop = prevDrawer ? prevDrawer.scrollTop : 0;
    shell.textContent = '';

    const visibleGroupsList = GROUP_ORDER.filter((g) => activeGroups.has(g));
    const visibleNodes = state.nodes.filter((n) => activeGroups.has(n.group));
    const selectedVisible = visibleNodes.filter((n) => n.selected);
    const selectedCount = selectedVisible.length;
    const allSelected = visibleNodes.length > 0 && selectedCount === visibleNodes.length;
    const derivSet = new Set(
      (entry.derivatives || []).map((d) => String(d.word || '').trim().toLowerCase()).filter(Boolean)
    );
    const derivCount = state.nodes.filter((n) => derivSet.has(n.word.toLowerCase())).length;

    // 1. 全屏主体星图舞台（占满整个视口，顶部标题、四角图例、底部胶囊均优雅悬浮于画布之上）
    const stage = el('div', 'ciyu-og-fs-stage');

    // 1.1 顶部悬浮层：左返回面包屑 | 中央极简标题 | 右轻量工具栏
    const header = el('div', 'ciyu-og-fs-header');

    const headerLeft = el('div', 'ciyu-og-fs-header-left');
    if (state.trail && state.trail.length > 1) {
      const prevWord = state.trail[state.trail.length - 2];
      const backBtn = el('button', 'ciyu-og-pill-btn ciyu-og-pill-btn--accent');
      backBtn.type = 'button';
      backBtn.title = `返回「${prevWord}」的发散词网`;
      backBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, `返回 ${prevWord}`));
      backBtn.addEventListener('click', () => callbacks.onJumpMindMapWord?.(prevWord));
      headerLeft.appendChild(backBtn);

      const crumbs = el('div', 'ciyu-og-fs-crumbs');
      state.trail.slice(-3).forEach((w, idx, arr) => {
        const isCurrent = idx === arr.length - 1;
        const cBtn = el(
          'button',
          isCurrent ? 'ciyu-og-fs-crumb ciyu-og-fs-crumb--current' : 'ciyu-og-fs-crumb',
          w
        );
        cBtn.type = 'button';
        cBtn.disabled = isCurrent;
        if (!isCurrent) {
          cBtn.addEventListener('click', () => callbacks.onJumpMindMapWord?.(w));
        }
        crumbs.appendChild(cBtn);
        if (!isCurrent) {
          crumbs.appendChild(el('span', 'ciyu-og-fs-crumb-sep', '/'));
        }
      });
      headerLeft.appendChild(crumbs);
    }

    const headerCenter = el('div', 'ciyu-og-fs-header-center');
    headerCenter.append(
      el('div', 'ciyu-og-fs-eyebrow', buildSourceEyebrow()),
      el('div', 'ciyu-og-fs-title', '发散词网')
    );

    const headerRight = el('div', 'ciyu-og-fs-header-right');

    if (callbacks.onDivergeMindMapAi && !state.aiEnhanced) {
      const aiLoading = state.status === 'loading-ai';
      const aiBtn = el('button', 'ciyu-og-pill-btn');
      aiBtn.type = 'button';
      aiBtn.disabled = aiLoading;
      aiBtn.title = '调用 AI 补充更深层的语境近义辨析与词族联想';
      aiBtn.append(
        createIcon('sparkles', 'sm'),
        el('span', undefined, aiLoading ? 'AI 发散中…' : 'AI 发散')
      );
      aiBtn.addEventListener('click', () => callbacks.onDivergeMindMapAi?.(entry));
      headerRight.appendChild(aiBtn);
    }

    const drawerBtn = el(
      'button',
      drawerOpen ? 'ciyu-og-pill-btn ciyu-og-pill-btn--accent' : 'ciyu-og-pill-btn'
    );
    drawerBtn.type = 'button';
    drawerBtn.title = '打开/收起右侧勾选清单抽屉';
    drawerBtn.append(createIcon('list', 'sm'), el('span', undefined, '清单'));
    drawerBtn.addEventListener('click', () => {
      drawerOpen = !drawerOpen;
      render();
    });
    headerRight.appendChild(drawerBtn);

    const resetBtn = el('button', 'ciyu-og-pill-btn', '重置视角');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', () => {
      resetCamera();
      render();
    });
    headerRight.appendChild(resetBtn);

    const closeBtn = el('button', 'ciyu-og-close-btn');
    closeBtn.type = 'button';
    closeBtn.title = '关闭全屏星图（Esc）';
    closeBtn.setAttribute('aria-label', '关闭全屏星图');
    closeBtn.appendChild(createIcon('x', 'sm'));
    closeBtn.addEventListener('click', () => onClose());
    headerRight.appendChild(closeBtn);

    header.append(headerLeft, headerCenter, headerRight);

    // 1.2 SVG 星图主画布
    const svg = svgEl('svg', {
      class: 'ciyu-og-fs-svg',
      viewBox: `0 0 ${FS_W} ${FS_H}`,
      role: 'img',
      'aria-label': `${state.word} 全屏发散词网星图`,
    });

    const defs = svgEl('defs');
    const centerGlowId = `ciyu-og-fs-glow-${uid}`;
    const centerGrad = svgEl('radialGradient', { id: centerGlowId, cx: '50%', cy: '50%', r: '50%' });
    centerGrad.append(
      svgEl('stop', { offset: '0%', 'stop-color': '#38a1ff', 'stop-opacity': '0.52' }),
      svgEl('stop', { offset: '42%', 'stop-color': '#007aff', 'stop-opacity': '0.18' }),
      svgEl('stop', { offset: '100%', 'stop-color': '#007aff', 'stop-opacity': '0' })
    );
    defs.appendChild(centerGrad);
    svg.appendChild(defs);

    const viewportG = svgEl('g', { class: 'ciyu-og-viewport' });
    const applyCameraTransform = () => {
      const tx = FS_CX * (1 - camScale) + camX;
      const ty = FS_CY * (1 - camScale) + camY;
      viewportG.setAttribute('transform', `translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${camScale.toFixed(3)})`);
    };
    applyCameraTransform();

    // 同心轨道圆（克制通透，呼应参考图空间坐标感）
    const orbitG = svgEl('g', { class: 'ciyu-og-orbits' });
    orbitG.append(
      svgEl('circle', { class: 'ciyu-og-orbit', cx: FS_CX, cy: FS_CY, r: 108 }),
      svgEl('circle', { class: 'ciyu-og-orbit ciyu-og-orbit--mid', cx: FS_CX, cy: FS_CY, r: 224 }),
      svgEl('circle', { class: 'ciyu-og-orbit ciyu-og-orbit--outer', cx: FS_CX, cy: FS_CY, r: 342 })
    );
    viewportG.appendChild(orbitG);

    const layoutNodes = computeConstellationLayout(state.nodes, activeGroups);
    const posMap = new Map<string, { x: number; y: number }>();
    for (const ln of layoutNodes) {
      const custom = customPositions.get(ln.node.id);
      posMap.set(ln.node.id, custom ? { x: custom.x, y: custom.y } : { x: ln.x, y: ln.y });
    }

    const rayLayer = svgEl('g', { class: 'ciyu-og-ray-layer' });
    const nodeLayer = svgEl('g', { class: 'ciyu-og-node-layer' });
    viewportG.append(rayLayer, nodeLayer);

    // 追踪所有射线，支持拖拽节点实时联动与悬停聚焦高亮
    interface RayRef {
      el: SVGLineElement;
      fromNodeId: string | null; // null 表示中心主星
      toNodeId: string;
      group: WordMindMapGroup;
    }
    const rayRefs: RayRef[] = [];
    const nodeElems = new Map<string, { el: SVGGElement; group: WordMindMapGroup }>();

    const updateAllRays = () => {
      for (const r of rayRefs) {
        const fromPos = r.fromNodeId ? posMap.get(r.fromNodeId) : { x: FS_CX, y: FS_CY };
        const toPos = posMap.get(r.toNodeId);
        if (!fromPos || !toPos) continue;
        r.el.setAttribute('x1', fromPos.x.toFixed(1));
        r.el.setAttribute('y1', fromPos.y.toFixed(1));
        r.el.setAttribute('x2', toPos.x.toFixed(1));
        r.el.setAttribute('y2', toPos.y.toFixed(1));
      }
    };

    const setFocusNode = (focusId: string | null, focusGroup: WordMindMapGroup | null = null) => {
      if (!focusId && !focusGroup) {
        svg.classList.remove('ciyu-og-svg--focusing');
        for (const r of rayRefs) r.el.classList.remove('ciyu-og-active');
        for (const n of nodeElems.values()) n.el.classList.remove('ciyu-og-active');
        return;
      }

      svg.classList.add('ciyu-og-svg--focusing');
      const linkedNodeIds = new Set<string>();
      if (focusId) linkedNodeIds.add(focusId);

      for (const r of rayRefs) {
        const hit = focusId
          ? r.toNodeId === focusId || r.fromNodeId === focusId
          : r.group === focusGroup;
        if (hit) {
          r.el.classList.add('ciyu-og-active');
          linkedNodeIds.add(r.toNodeId);
          if (r.fromNodeId) linkedNodeIds.add(r.fromNodeId);
        } else {
          r.el.classList.remove('ciyu-og-active');
        }
      }

      for (const [id, item] of nodeElems.entries()) {
        const hit = focusId ? linkedNodeIds.has(id) : item.group === focusGroup;
        if (hit) item.el.classList.add('ciyu-og-active');
        else item.el.classList.remove('ciyu-og-active');
      }
    };

    // 绘制极细直线星座射线
    for (const ln of layoutNodes) {
      const pos = posMap.get(ln.node.id)!;

      // 中心 -> 节点射线
      const rayFromCenter = svgEl('line', {
        class: `ciyu-og-ray ${ln.tier === 1 ? 'ciyu-og-ray--primary' : 'ciyu-og-ray--secondary'} ciyu-og-ray--${ln.node.group}${ln.node.selected ? ' ciyu-og-ray--selected' : ''}`,
        x1: FS_CX,
        y1: FS_CY,
        x2: pos.x.toFixed(1),
        y2: pos.y.toFixed(1),
      });
      rayLayer.appendChild(rayFromCenter);
      rayRefs.push({ el: rayFromCenter, fromNodeId: null, toNodeId: ln.node.id, group: ln.node.group });

      // 二级外围微点额外连接至同象限一级主环，形成参考图里轻盈的几何星翼
      if (ln.tier === 2 && ln.parentPrimaryId) {
        const pPos = posMap.get(ln.parentPrimaryId);
        if (pPos) {
          const wingRay = svgEl('line', {
            class: `ciyu-og-ray ciyu-og-ray--wing ciyu-og-ray--${ln.node.group}${ln.node.selected ? ' ciyu-og-ray--selected' : ''}`,
            x1: pPos.x.toFixed(1),
            y1: pPos.y.toFixed(1),
            x2: pos.x.toFixed(1),
            y2: pos.y.toFixed(1),
          });
          rayLayer.appendChild(wingRay);
          rayRefs.push({
            el: wingRay,
            fromNodeId: ln.parentPrimaryId,
            toNodeId: ln.node.id,
            group: ln.node.group,
          });
        }
      }
    }

    // 绘制 Tier 1 空心彩环主节点 & Tier 2 外围静谧微点
    for (const ln of layoutNodes) {
      const { node, tier } = ln;
      const pos = posMap.get(node.id)!;
      const isInspected = inspectedNodeId === node.id;
      const isDeriv = derivSet.has(node.word.toLowerCase());

      const g = svgEl('g', {
        class: `ciyu-og-node ciyu-og-node--t${tier} ciyu-og-node--${node.group}${node.selected ? ' ciyu-og-node--selected' : ''}${isInspected ? ' ciyu-og-node--inspected' : ''}`,
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        role: 'button',
        tabindex: '0',
        'aria-label': `${node.word}（${GROUP_META[node.group].label}${node.cue ? `：${node.cue}` : ''}）`,
      });

      if (tier === 1) {
        // Tier 1：标志性空心彩色圆环 + 下方毛玻璃单行词胶囊
        g.appendChild(svgEl('circle', { class: 'ciyu-og-hit', cx: 0, cy: 0, r: 22 }));
        g.appendChild(
          svgEl('circle', {
            class: `ciyu-og-t1-halo ciyu-og-t1-halo--${node.group}`,
            cx: 0,
            cy: 0,
            r: isInspected || node.selected ? 16 : 13,
          })
        );
        g.appendChild(
          svgEl('circle', {
            class: `ciyu-og-t1-ring ciyu-og-t1-ring--${node.group}${node.selected ? ' ciyu-og-t1-ring--selected' : ''}`,
            cx: 0,
            cy: 0,
            r: 8.5,
          })
        );
        if (node.selected) {
          g.appendChild(svgEl('circle', { class: 'ciyu-og-t1-selected-core', cx: 0, cy: 0, r: 3.6 }));
        }

        const wordText = truncateText(node.word, 18);
        const cueText = node.cue ? truncateText(node.cue.replace(/[；;]+/g, ' '), 8) : '';
        const wordW = estimateTextWidth(wordText, 8.6);
        const cueW = cueText ? estimateTextWidth(cueText, 6.8) + 8 : 0;
        const derivW = isDeriv ? 22 : 0;
        const pillW = Math.min(248, Math.max(94, Math.round(wordW + cueW + derivW + 30)));
        const pillH = 30;
        const pillY = 17;

        g.appendChild(
          svgEl('rect', {
            class: `ciyu-og-t1-pill-bg${isInspected ? ' ciyu-og-t1-pill-bg--inspected' : ''}${node.selected ? ' ciyu-og-t1-pill-bg--selected' : ''}`,
            x: (-pillW / 2).toFixed(1),
            y: pillY,
            width: pillW,
            height: pillH,
            rx: 15,
          })
        );

        const textEl = svgEl('text', {
          class: 'ciyu-og-t1-pill-text',
          x: isDeriv ? -9 : 0,
          y: pillY + 19.5,
          'text-anchor': 'middle',
        });
        const wordSpan = svgEl('tspan', { class: 'ciyu-og-t1-word' });
        wordSpan.textContent = wordText;
        textEl.appendChild(wordSpan);
        if (cueText) {
          const cueSpan = svgEl('tspan', { class: 'ciyu-og-t1-cue', dx: 6 });
          cueSpan.textContent = cueText;
          textEl.appendChild(cueSpan);
        }
        g.appendChild(textEl);

        if (isDeriv) {
          const badgeX = pillW / 2 - 22;
          g.appendChild(
            svgEl('rect', {
              class: 'ciyu-og-deriv-tag-bg',
              x: badgeX.toFixed(1),
              y: pillY + 7,
              width: 16,
              height: 16,
              rx: 8,
            })
          );
          const dTxt = svgEl('text', {
            class: 'ciyu-og-deriv-tag-text',
            x: (badgeX + 8).toFixed(1),
            y: pillY + 18.2,
            'text-anchor': 'middle',
          });
          dTxt.textContent = '派';
          g.appendChild(dTxt);
        }
      } else {
        // Tier 2：外围静谧微光小点 + 柔和浅色字标（悬停/选中时清晰亮起）
        g.appendChild(svgEl('circle', { class: 'ciyu-og-hit', cx: 0, cy: 0, r: 16 }));
        if (node.selected || isInspected) {
          g.appendChild(
            svgEl('circle', {
              class: `ciyu-og-t2-ring ciyu-og-t2-ring--${node.group}`,
              cx: 0,
              cy: 0,
              r: 7.5,
            })
          );
        }
        g.appendChild(
          svgEl('circle', {
            class: `ciyu-og-t2-dot ciyu-og-t2-dot--${node.group}${node.selected ? ' ciyu-og-t2-dot--selected' : ''}`,
            cx: 0,
            cy: 0,
            r: node.selected || isInspected ? 4.4 : 3.2,
          })
        );

        const wordText = truncateText(node.word, 16);
        const cueText = node.cue ? truncateText(node.cue.replace(/[；;]+/g, ' '), 6) : '';
        const textEl = svgEl('text', {
          class: 'ciyu-og-t2-label',
          x: ln.labelDx,
          y: ln.labelDy,
          'text-anchor': ln.labelAlign,
        });
        const wordSpan = svgEl('tspan', { class: 'ciyu-og-t2-word' });
        wordSpan.textContent = isDeriv ? `${wordText} ·派` : wordText;
        textEl.appendChild(wordSpan);
        if (cueText) {
          const cueSpan = svgEl('tspan', { class: 'ciyu-og-t2-cue', dx: 5 });
          cueSpan.textContent = cueText;
          textEl.appendChild(cueSpan);
        }
        g.appendChild(textEl);
      }

      // 悬停聚焦
      g.addEventListener('pointerenter', () => setFocusNode(node.id));
      g.addEventListener('pointerleave', () => setFocusNode(null));

      // 单节点拖拽 + 单击原地打开检验卡（不跳走）+ 双击直接跳转
      let dragging = false;
      let moved = false;
      let startClientX = 0;
      let startClientY = 0;
      let startNodeX = pos.x;
      let startNodeY = pos.y;

      g.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        dragging = true;
        moved = false;
        startClientX = e.clientX;
        startClientY = e.clientY;
        const cur = posMap.get(node.id)!;
        startNodeX = cur.x;
        startNodeY = cur.y;
        try {
          (g as unknown as Element).setPointerCapture?.(e.pointerId);
        } catch {
          // 忽略测试环境无 pointer capture
        }
      });

      g.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const dxScreen = e.clientX - startClientX;
        const dyScreen = e.clientY - startClientY;
        if (Math.hypot(dxScreen, dyScreen) > 4) moved = true;
        if (!moved) return;

        const scaleX = FS_W / rect.width / camScale;
        const scaleY = FS_H / rect.height / camScale;
        const nx = Math.max(70, Math.min(FS_W - 70, startNodeX + dxScreen * scaleX));
        const ny = Math.max(72, Math.min(FS_H - 96, startNodeY + dyScreen * scaleY));
        posMap.set(node.id, { x: nx, y: ny });
        customPositions.set(node.id, { x: nx, y: ny });
        g.setAttribute('transform', `translate(${nx.toFixed(1)}, ${ny.toFixed(1)})`);
        updateAllRays();
      });

      g.addEventListener('pointerup', (e) => {
        if (!dragging) return;
        dragging = false;
        try {
          (g as unknown as Element).releasePointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
        if (!moved) {
          inspectedNodeId = inspectedNodeId === node.id ? null : node.id;
          render();
        }
      });

      g.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        callbacks.onJumpMindMapWord?.(node.word);
      });

      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inspectedNodeId = inspectedNodeId === node.id ? null : node.id;
          render();
        }
      });

      nodeLayer.appendChild(g);
      nodeElems.set(node.id, { el: g, group: node.group });
    }

    // 中心发光主星 + 下方极简毛玻璃主词胶囊（与参考图 `perspective n. 视角，洞察力` 同构）
    const centerG = svgEl('g', {
      class: 'ciyu-og-center',
      transform: `translate(${FS_CX}, ${FS_CY})`,
    });
    centerG.append(
      svgEl('circle', { cx: 0, cy: 0, r: 58, fill: `url(#${centerGlowId})` }),
      svgEl('circle', { class: 'ciyu-og-center-aura', cx: 0, cy: 0, r: 22 }),
      svgEl('circle', { class: 'ciyu-og-center-core', cx: 0, cy: 0, r: 13.5 })
    );

    const centerWord = truncateText(state.word, 22);
    const centerSummary = formatCenterSummary(entry, state);
    const centerWordW = estimateTextWidth(centerWord, 10.2);
    const centerSumW = centerSummary ? estimateTextWidth(centerSummary, 7.6) + 12 : 0;
    const centerPillW = Math.min(340, Math.max(138, Math.round(centerWordW + centerSumW + 40)));
    const centerPillH = 42;
    const centerPillY = 30;

    centerG.appendChild(
      svgEl('rect', {
        class: 'ciyu-og-center-pill-bg',
        x: (-centerPillW / 2).toFixed(1),
        y: centerPillY,
        width: centerPillW,
        height: centerPillH,
        rx: 21,
      })
    );

    const centerText = svgEl('text', {
      class: 'ciyu-og-center-pill-text',
      x: 0,
      y: centerPillY + 26.5,
      'text-anchor': 'middle',
    });
    const cwSpan = svgEl('tspan', { class: 'ciyu-og-center-word' });
    cwSpan.textContent = centerWord;
    centerText.appendChild(cwSpan);
    if (centerSummary) {
      const csSpan = svgEl('tspan', { class: 'ciyu-og-center-cue', dx: 10 });
      csSpan.textContent = centerSummary;
      centerText.appendChild(csSpan);
    }
    centerG.appendChild(centerText);
    nodeLayer.appendChild(centerG);

    svg.appendChild(viewportG);

    // 画布平移 & 滚轮缩放
    let panning = false;
    let panMoved = false;
    let panStartX = 0;
    let panStartY = 0;
    let camStartX = 0;
    let camStartY = 0;

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      panning = true;
      panMoved = false;
      panStartX = e.clientX;
      panStartY = e.clientY;
      camStartX = camX;
      camStartY = camY;
      try {
        (svg as unknown as Element).setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    });

    svg.addEventListener('pointermove', (e) => {
      if (!panning) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxScreen = e.clientX - panStartX;
      const dyScreen = e.clientY - panStartY;
      if (Math.hypot(dxScreen, dyScreen) > 4) panMoved = true;
      camX = camStartX + (dxScreen / rect.width) * FS_W;
      camY = camStartY + (dyScreen / rect.height) * FS_H;
      applyCameraTransform();
    });

    svg.addEventListener('pointerup', (e) => {
      if (!panning) return;
      panning = false;
      try {
        (svg as unknown as Element).releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      if (!panMoved && inspectedNodeId) {
        inspectedNodeId = null;
        render();
      }
    });

    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        camScale = Math.max(0.62, Math.min(2.2, camScale * factor));
        applyCameraTransform();
      },
      { passive: false }
    );

    stage.append(svg, header);

    // 1.3 四角漂浮极简分类图例胶囊（支持点击开关象限，悬停联动高亮该象限星点）
    for (const grp of GROUP_ORDER) {
      const grpCount = state.nodes.filter((n) => n.group === grp).length;
      if (grpCount === 0) continue;
      const isOn = activeGroups.has(grp);
      const pill = el(
        'button',
        `ciyu-og-corner-pill ciyu-og-corner-pill--${GROUP_META[grp].corner}${isOn ? '' : ' ciyu-og-corner-pill--off'}`
      );
      pill.type = 'button';
      pill.setAttribute('aria-pressed', String(isOn));
      pill.title = isOn ? `隐藏「${GROUP_META[grp].label}」象限` : `显示「${GROUP_META[grp].label}」象限`;
      pill.append(
        el('span', `ciyu-mm-dot ciyu-mm-dot--${grp}`),
        el('span', 'ciyu-og-corner-pill-label', GROUP_META[grp].label)
      );
      pill.addEventListener('pointerenter', () => {
        if (isOn) setFocusNode(null, grp);
      });
      pill.addEventListener('pointerleave', () => setFocusNode(null));
      pill.addEventListener('click', () => {
        if (activeGroups.has(grp) && activeGroups.size > 1) {
          activeGroups.delete(grp);
        } else {
          activeGroups.add(grp);
        }
        render();
      });
      stage.appendChild(pill);
    }

    // 1.4 底部浮层检验卡（单击任意星点时浮现在底部操作坞正上方：加派生词 / 蓝点勾选 / 收生词 / 跳转）
    const inspectedNode = inspectedNodeId
      ? state.nodes.find((n) => n.id === inspectedNodeId) ?? null
      : null;
    if (inspectedNode) {
      const inspectorHost = el('div', 'ciyu-og-inspector-host');
      const card = el('div', 'ciyu-og-inspector');
      const isDeriv = derivSet.has(inspectedNode.word.toLowerCase());
      const isPhrase = /\s/.test(inspectedNode.word.trim());

      const info = el('div', 'ciyu-og-inspector-info');
      const infoTop = el('div', 'ciyu-og-inspector-top');
      infoTop.append(
        el('span', `ciyu-mm-dot ciyu-mm-dot--${inspectedNode.group}`),
        el('span', 'ciyu-og-inspector-word', inspectedNode.word),
        el('span', 'ciyu-og-inspector-tag', GROUP_META[inspectedNode.group].label)
      );
      info.appendChild(infoTop);
      if (inspectedNode.cue) {
        info.appendChild(el('span', 'ciyu-og-inspector-cue', inspectedNode.cue));
      }

      const actions = el('div', 'ciyu-og-inspector-actions');

      if (callbacks.onToggleMindMapDerivative) {
        const derivBtn = el(
          'button',
          isDeriv ? 'ciyu-og-act-btn ciyu-og-act-btn--primary' : 'ciyu-og-act-btn'
        );
        derivBtn.type = 'button';
        derivBtn.title = isDeriv
          ? '已添加到当前单词的派生词，写入笔记时自动带上'
          : '添加到当前单词的派生词，写入笔记时自动带上';
        derivBtn.append(
          createIcon(isDeriv ? 'check' : 'plus', 'sm'),
          el('span', undefined, isDeriv ? '已加派生词' : '添加到派生词')
        );
        derivBtn.addEventListener('click', () => {
          callbacks.onToggleMindMapDerivative?.(entry.id, inspectedNode.id);
        });
        actions.appendChild(derivBtn);
      }

      const pickBtn = el(
        'button',
        inspectedNode.selected ? 'ciyu-og-act-btn ciyu-og-act-btn--primary' : 'ciyu-og-act-btn'
      );
      pickBtn.type = 'button';
      pickBtn.append(
        createIcon(inspectedNode.selected ? 'check' : 'plus', 'sm'),
        el('span', undefined, inspectedNode.selected ? '已蓝点勾选' : '蓝点勾选')
      );
      pickBtn.addEventListener('click', () => {
        callbacks.onToggleMindMapNode?.(entry.id, inspectedNode.id);
      });
      actions.appendChild(pickBtn);

      if (callbacks.onQuickAddMindMapWord) {
        let isSaved = Boolean(inspectedNode.inVocabulary);
        const saveBtn = el('button', 'ciyu-og-act-btn');
        saveBtn.type = 'button';
        saveBtn.disabled = isSaved;
        saveBtn.setAttribute('aria-pressed', String(isSaved));
        saveBtn.append(
          createIcon(isSaved ? 'bookmark-check' : 'bookmark', 'sm'),
          el('span', undefined, isSaved ? '已收生词' : '收生词')
        );
        saveBtn.addEventListener('click', () => {
          if (isSaved) return;
          isSaved = true;
          saveBtn.disabled = true;
          saveBtn.setAttribute('aria-pressed', 'true');
          saveBtn.replaceChildren(
            createIcon('bookmark-check', 'sm'),
            el('span', undefined, '已收生词')
          );
          callbacks.onQuickAddMindMapWord?.(inspectedNode.word);
        });
        actions.appendChild(saveBtn);
      }

      if (callbacks.onJumpMindMapWord) {
        const jumpBtn = el('button', 'ciyu-og-act-btn ciyu-og-act-btn--jump');
        jumpBtn.type = 'button';
        jumpBtn.title = `跳转到「${inspectedNode.word}」，左上角始终可一键返回当前词网`;
        jumpBtn.append(
          el('span', undefined, isPhrase ? '跳转到此词组' : '跳转到此词'),
          createIcon('arrow-up-right', 'sm')
        );
        jumpBtn.addEventListener('click', () => {
          callbacks.onJumpMindMapWord?.(inspectedNode.word);
        });
        actions.appendChild(jumpBtn);
      }

      card.append(info, actions);
      inspectorHost.appendChild(card);
      stage.appendChild(inspectorHost);
    }

    // 1.5 可滑出右侧勾选清单抽屉
    if (drawerOpen) {
      const drawer = el('aside', 'ciyu-og-drawer');
      const drawerHead = el('div', 'ciyu-og-drawer-head');
      drawerHead.appendChild(el('span', 'ciyu-og-drawer-title', '四维词汇勾选清单'));
      const toggleAllBtn = el('button', 'ciyu-og-drawer-all', allSelected ? '清空' : '全选');
      toggleAllBtn.type = 'button';
      toggleAllBtn.addEventListener('click', () => {
        callbacks.onToggleAllMindMapNodes?.(entry.id, !allSelected, visibleGroupsList);
      });
      drawerHead.appendChild(toggleAllBtn);
      drawer.appendChild(drawerHead);

      for (const grp of GROUP_ORDER) {
        if (!activeGroups.has(grp)) continue;
        const list = state.nodes.filter((n) => n.group === grp);
        if (list.length === 0) continue;
        const block = el('div', 'ciyu-mm-branch');
        const bHead = el('div', 'ciyu-mm-branch-head');
        const bTitle = el('span', 'ciyu-mm-branch-title');
        bTitle.append(
          el('span', `ciyu-mm-dot ciyu-mm-dot--${grp}`),
          el('span', `ciyu-mm-branch-label ciyu-mm-branch-label--${grp}`, GROUP_META[grp].label)
        );
        bHead.appendChild(bTitle);
        block.appendChild(bHead);

        const ul = el('ul', 'ciyu-mm-branch-list');
        for (const node of list) {
          const li = el('li', node.selected ? 'ciyu-mm-row ciyu-mm-row--selected' : 'ciyu-mm-row');
          const chk = el(
            'button',
            node.selected
              ? 'ciyu-mm-check ciyu-mm-check--on ciyu-mm-check--blue'
              : 'ciyu-mm-check ciyu-mm-check--blue'
          );
          chk.type = 'button';
          if (node.selected) chk.appendChild(createIcon('check', 'sm'));
          chk.addEventListener('click', () => callbacks.onToggleMindMapNode?.(entry.id, node.id));

          const mainBtn = el('button', 'ciyu-mm-row-main');
          mainBtn.type = 'button';
          mainBtn.appendChild(el('span', 'ciyu-mm-row-word', node.word));
          if (node.cue) mainBtn.appendChild(el('span', 'ciyu-mm-row-cue', node.cue));
          mainBtn.addEventListener('click', () => {
            inspectedNodeId = node.id;
            render();
          });

          li.append(chk, mainBtn);
          ul.appendChild(li);
        }
        block.appendChild(ul);
        drawer.appendChild(block);
      }
      stage.appendChild(drawer);
    }

    // 1.6 底部居中悬浮毛玻璃胶囊操作坞（复刻参考图底部单条胶囊构图）
    const dockHost = el('div', 'ciyu-og-dock-host');
    const dock = el('div', 'ciyu-og-dock');

    // 左侧计数（点击可快速全选/清空）
    const countBtn = el('button', 'ciyu-og-dock-count');
    countBtn.type = 'button';
    countBtn.title = allSelected ? '点击清空蓝点勾选' : '点击全选当前可见星点';
    const countLabel =
      derivCount > 0
        ? `已选 ${selectedCount} 节点 · ${derivCount} 派生`
        : `已选 ${selectedCount} 节点`;
    countBtn.appendChild(el('span', undefined, countLabel));
    countBtn.addEventListener('click', () => {
      callbacks.onToggleAllMindMapNodes?.(entry.id, !allSelected, visibleGroupsList);
    });
    dock.appendChild(countBtn);

    // 中间分段切换：[结构化列表 | Mermaid 导图]
    const seg = el('div', 'ciyu-og-dock-seg');
    const listTab = el(
      'button',
      insertFormat === 'list' ? 'ciyu-og-seg-btn ciyu-og-seg-btn--active' : 'ciyu-og-seg-btn',
      '结构化列表'
    );
    listTab.type = 'button';
    listTab.setAttribute('aria-pressed', String(insertFormat === 'list'));
    listTab.addEventListener('click', () => {
      if (insertFormat !== 'list') {
        insertFormat = 'list';
        render();
      }
    });

    const mermaidTab = el(
      'button',
      insertFormat === 'mermaid' ? 'ciyu-og-seg-btn ciyu-og-seg-btn--active' : 'ciyu-og-seg-btn',
      'Mermaid 导图'
    );
    mermaidTab.type = 'button';
    mermaidTab.setAttribute('aria-pressed', String(insertFormat === 'mermaid'));
    mermaidTab.addEventListener('click', () => {
      if (insertFormat !== 'mermaid') {
        insertFormat = 'mermaid';
        render();
      }
    });
    seg.append(listTab, mermaidTab);
    dock.appendChild(seg);

    // 若用户已从星图添加了派生词，呈现快捷「写入笔记（含派生词）」按钮
    if (callbacks.onInsertToNote && derivCount > 0) {
      const writeDerivBtn = el('button', 'ciyu-og-dock-secondary');
      writeDerivBtn.type = 'button';
      writeDerivBtn.title = `将「${state.word}」及已添加的 ${derivCount} 个派生词写入当前笔记`;
      writeDerivBtn.append(
        createIcon('file-plus', 'sm'),
        el('span', undefined, `写入笔记（含 ${derivCount} 派生）`)
      );
      writeDerivBtn.addEventListener('click', () => {
        callbacks.onInsertToNote?.(entry, '');
      });
      dock.appendChild(writeDerivBtn);
    }

    // 主行动蓝胶囊：插入 Mermaid 思维导图 / 插入结构化列表
    if (callbacks.onInsertSelectedMindMap) {
      const primaryInsertBtn = el('button', 'ciyu-og-dock-primary');
      primaryInsertBtn.type = 'button';
      const primaryText =
        insertFormat === 'mermaid'
          ? selectedCount > 0
            ? `插入 Mermaid 思维导图（${selectedCount}）`
            : '插入 Mermaid 思维导图'
          : selectedCount > 0
            ? `插入结构化列表（${selectedCount}）`
            : '插入结构化列表';
      primaryInsertBtn.textContent = primaryText;
      primaryInsertBtn.addEventListener('click', () => {
        callbacks.onInsertSelectedMindMap?.(entry, 'note', insertFormat, visibleGroupsList);
      });
      dock.appendChild(primaryInsertBtn);

      const archiveBtn = el('button', 'ciyu-og-dock-secondary');
      archiveBtn.type = 'button';
      archiveBtn.title = '存入今日词单归档';
      archiveBtn.append(
        createIcon('calendar-plus', 'sm'),
        el('span', undefined, '存今日')
      );
      archiveBtn.addEventListener('click', () => {
        callbacks.onInsertSelectedMindMap?.(entry, 'archive', insertFormat, visibleGroupsList);
      });
      dock.appendChild(archiveBtn);
    }

    dockHost.appendChild(dock);
    stage.appendChild(dockHost);

    shell.appendChild(stage);
    if (savedDrawerScrollTop > 0) {
      const nextDrawer = shell.querySelector<HTMLElement>('.ciyu-og-drawer');
      if (nextDrawer) nextDrawer.scrollTop = savedDrawerScrollTop;
    }
    if (!hasInitialFocused) {
      hasInitialFocused = true;
      queueMicrotask(() => {
        if (!backdrop.isConnected) return;
        const closeOrFirst =
          shell.querySelector<HTMLElement>('.ciyu-og-close-btn') ??
          Array.from(shell.querySelectorAll<HTMLButtonElement>('button')).find((b) => !b.disabled);
        closeOrFirst?.focus();
      });
    }
  }

  render();
  targetDoc.body?.appendChild(backdrop);

  return {
    update(nextEntry, nextState, nextCallbacks) {
      const wordChanged = nextState.word !== state.word;
      entry = nextEntry;
      state = nextState;
      callbacks = nextCallbacks;
      if (wordChanged) {
        inspectedNodeId = null;
        activeGroups = new Set<WordMindMapGroup>(['syn', 'fam', 'ant', 'assoc']);
        resetCamera();
      }
      render();
    },
    destroy() {
      targetDoc.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      if (lastTriggerEl?.isConnected) {
        lastTriggerEl.focus();
      }
    },
  };
}
