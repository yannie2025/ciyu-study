/**
 * Liquid Glass 视觉材质与无障碍偏好控制器
 * 纯 CSS 光学高光、饱和磨砂与棱镜色散描边方案：
 * - 避免 Chromium/Electron 在 backdrop-filter: url(#svg-filter) 中因 feImage 尺寸不匹配或越界采样产生的坏图；
 * - 100% 适配任意宽高比容器（顶栏、侧边栏、分段器与卡片），在「降低透明度」模式自动安全退化。
 */

import { applyCssProps } from './dom';
import { getProMotionState } from './promotion';
import { applyColorTheme, syncHostButtons } from './themes';
import type { CiyuColorThemeId, CiyuCustomThemeColors } from './types';

const FILTER_SVG_ID = 'ciyu-liquid-glass-defs';

function isChromiumEngine(doc: Document = document): boolean {
  if (doc.body?.classList.contains('is-mobile') || doc.body?.classList.contains('is-ios')) {
    return false;
  }
  if (doc.body?.classList.contains('is-desktop')) return true;
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  return Boolean(win && ('chrome' in win || 'process' in win));
}

export function ensureLiquidGlassFilter(doc: Document = document): void {
  if (!isChromiumEngine(doc)) {
    const existing = doc.getElementById(FILTER_SVG_ID);
    if (existing) existing.remove();
    return;
  }
  if (doc.getElementById(FILTER_SVG_ID)) return;
  const svgNS = 'http://www.w3.org/2000/svg';
  const makeSvg = (tag: string, attrs: Record<string, string>) => {
    const node = doc.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const svg = makeSvg('svg', { id: FILTER_SVG_ID, 'aria-hidden': 'true' });
  applyCssProps(svg, {
    position: 'fixed',
    width: '0',
    height: '0',
    overflow: 'hidden',
    'pointer-events': 'none',
  });

  // 纯 DOM 构建 feOffset + feColorMatrix RGB 亚像素色散（零 innerHTML / 零 feImage / 零 WebGL 内存开销）
  const defs = doc.createElementNS(svgNS, 'defs');
  const filter = makeSvg('filter', {
    id: 'ciyu-liquid-dispersion',
    x: '0%',
    y: '0%',
    width: '100%',
    height: '100%',
    'color-interpolation-filters': 'sRGB',
  });
  filter.append(
    makeSvg('feOffset', { in: 'SourceGraphic', dx: '-0.85', dy: '-0.35', result: 'offR' }),
    makeSvg('feColorMatrix', {
      in: 'offR',
      type: 'matrix',
      values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
      result: 'R',
    }),
    makeSvg('feColorMatrix', {
      in: 'SourceGraphic',
      type: 'matrix',
      values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
      result: 'G',
    }),
    makeSvg('feOffset', { in: 'SourceGraphic', dx: '0.85', dy: '0.35', result: 'offB' }),
    makeSvg('feColorMatrix', {
      in: 'offB',
      type: 'matrix',
      values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
      result: 'B',
    }),
    makeSvg('feComposite', {
      in: 'R',
      in2: 'G',
      operator: 'arithmetic',
      k1: '0',
      k2: '1',
      k3: '1',
      k4: '0',
      result: 'RG',
    }),
    makeSvg('feComposite', {
      in: 'RG',
      in2: 'B',
      operator: 'arithmetic',
      k1: '0',
      k2: '1',
      k3: '1',
      k4: '0',
    })
  );
  defs.appendChild(filter);
  svg.appendChild(defs);
  (doc.body || doc.documentElement)?.appendChild(svg);
}

type GlassPrefOptions = {
  liquidGlass?: boolean;
  reducedTransparency: boolean;
  reducedMotion: boolean;
  edgeRefraction: boolean;
  glassOpacity?: number;
  colorTheme?: CiyuColorThemeId;
  customTheme?: CiyuCustomThemeColors;
  englishSerif?: boolean;
};

interface GlassMqlBinding {
  rootRef: WeakRef<HTMLElement> | null;
  rootFallback: HTMLElement | null;
  win: Window;
  options: GlassPrefOptions;
  wasConnected: boolean;
  cleanup: () => void;
}

const glassMqlBindings = new WeakMap<HTMLElement, GlassMqlBinding>();
const activeGlassBindings = new Set<GlassMqlBinding>();
const lastAppliedDoc = new WeakMap<HTMLElement, Document>();

function getBindingRoot(rec: GlassMqlBinding): HTMLElement | null {
  return rec.rootRef ? rec.rootRef.deref() ?? null : rec.rootFallback;
}

function sweepStaleGlassBindings(): void {
  for (const rec of activeGlassBindings) {
    const el = getBindingRoot(rec);
    if (!el) {
      rec.cleanup();
      activeGlassBindings.delete(rec);
      continue;
    }
    if (el.isConnected) {
      rec.wasConnected = true;
    } else if (rec.wasConnected) {
      rec.cleanup();
      glassMqlBindings.delete(el);
      lastAppliedDoc.delete(el);
      activeGlassBindings.delete(rec);
    }
  }
}

/**
 * 对称、幂等解绑指定 .ciyu-ui 根节点的系统玻璃/降透/减弱动态 MediaQueryList 监听器（R05）
 */
export function disposeGlassPreferences(root?: HTMLElement | null): void {
  if (!root) return;
  const existing = glassMqlBindings.get(root);
  if (existing) {
    existing.cleanup();
    glassMqlBindings.delete(root);
    activeGlassBindings.delete(existing);
  }
  lastAppliedDoc.delete(root);
}

function bindSystemGlassListeners(root: HTMLElement, win: Window, options: GlassPrefOptions): void {
  sweepStaleGlassBindings();
  const existing = glassMqlBindings.get(root);
  if (existing && existing.win === win &&
      (existing.options.colorTheme === 'obsidian') === (options.colorTheme === 'obsidian')) {
    existing.options = options;
    if (root.isConnected) existing.wasConnected = true;
    return;
  }
  if (existing) {
    existing.cleanup();
    activeGlassBindings.delete(existing);
    glassMqlBindings.delete(root);
  }
  if (typeof win.matchMedia !== 'function') return;
  const mqlRT = win.matchMedia('(prefers-reduced-transparency: reduce)');
  const mqlRM = win.matchMedia('(prefers-reduced-motion: reduce)');
  const onChange = () => {
    const rec = glassMqlBindings.get(root);
    if (!rec) return;
    if (!root.isConnected) {
      disposeGlassPreferences(root);
      return;
    }
    rec.wasConnected = true;
    applyGlassPreferences(root, rec.options);
  };
  const doc = root.ownerDocument;
  const Observer = doc?.defaultView?.MutationObserver;
  const hostObserver = options.colorTheme === 'obsidian' && Observer ? new Observer(() => {
    if (root.isConnected && root.ownerDocument === doc) syncHostButtons(root);
  }) : null;
  if (hostObserver) {
    for (const node of [doc.documentElement, doc.body, root]) {
      if (node) hostObserver.observe(node, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    if (doc.head) hostObserver.observe(doc.head, { childList: true, subtree: true, characterData: true });
  }
  let disposed = false;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    hostObserver?.disconnect();
    try { mqlRT?.removeEventListener?.('change', onChange); } catch {}
    try { mqlRM?.removeEventListener?.('change', onChange); } catch {}
  };
  try { mqlRT?.addEventListener?.('change', onChange); } catch {}
  try { mqlRM?.addEventListener?.('change', onChange); } catch {}
  const rec: GlassMqlBinding = {
    rootRef: typeof WeakRef === 'function' ? new WeakRef(root) : null,
    rootFallback: typeof WeakRef === 'function' ? null : root,
    win,
    options,
    wasConnected: Boolean(root.isConnected),
    cleanup,
  };
  glassMqlBindings.set(root, rec);
  activeGlassBindings.add(rec);
}

/**
 * 将无障碍与材质偏好应用到指定 .ciyu-ui 根节点
 */
export function applyGlassPreferences(
  root: HTMLElement,
  options: GlassPrefOptions
): void {
  if (root.classList?.contains('ciyu-ui')) {
    root.classList.add('cyu');
  }
  const hostDoc = root.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const hostWin = hostDoc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  if (hostWin) {
    bindSystemGlassListeners(root, hostWin, options);
  }
  const sysReducedTransparency = Boolean(
    hostWin?.matchMedia?.('(prefers-reduced-transparency: reduce)')?.matches
  );
  const sysReducedMotion = Boolean(
    hostWin?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  );
  const effectiveReducedTransparency = Boolean(options.reducedTransparency || sysReducedTransparency);
  const effectiveReducedMotion = Boolean(options.reducedMotion || sysReducedMotion);
  const glassEnabled =
    (options.liquidGlass ?? !effectiveReducedTransparency) && !effectiveReducedTransparency;
  const solidMode = !glassEnabled;

  const enableRefraction = glassEnabled && options.edgeRefraction;
  const rawOpacity = typeof options.glassOpacity === 'number' && Number.isFinite(options.glassOpacity)
    ? Math.max(10, Math.min(100, Math.round(options.glassOpacity)))
    : 42;

  const proMotion = getProMotionState();
  const ct = options.customTheme;
  const ctSig = ct
    ? `${ct.accent}|${ct.canvasBg}|${ct.surfaceBg}|${ct.textPrimary}`
    : '';
  const serifFlag = options.englishSerif === false ? '0' : '1';
  const sig = `${glassEnabled ? 1 : 0}|${effectiveReducedMotion ? 1 : 0}|${enableRefraction ? 1 : 0}|${rawOpacity}|${proMotion.tier}|${options.colorTheme ?? 'system'}|${ctSig}|${serifFlag}`;
  const docChanged = Boolean(hostDoc && lastAppliedDoc.get(root) !== hostDoc);
  if (root.dataset.ciyuGlassSig === sig && !docChanged) return;
  root.dataset.ciyuGlassSig = sig;
  if (hostDoc) lastAppliedDoc.set(root, hostDoc);

  root.setAttribute('data-ciyu-serif', options.englishSerif === false ? 'false' : 'true');

  root.classList.toggle('ciyu-reduced-transparency', solidMode);
  root.setAttribute('data-reduced-transparency', solidMode ? 'true' : 'false');
  root.setAttribute('data-liquid-glass', glassEnabled ? 'true' : 'false');

  root.classList.toggle('ciyu-reduced-motion', effectiveReducedMotion);
  root.setAttribute('data-reduced-motion', effectiveReducedMotion ? 'true' : 'false');

  root.classList.toggle('ciyu-refraction-enabled', enableRefraction);
  root.setAttribute(
    'data-dispersion',
    enableRefraction ? (isChromiumEngine(hostDoc ?? undefined) ? 'svg' : 'prism') : 'off'
  );
  if (enableRefraction && hostDoc) {
    ensureLiquidGlassFilter(hostDoc);
  }

  applyColorTheme(root, options.colorTheme, options.customTheme, { solidMode });

  // iOS 27 高通透 Liquid Glass + 自适应 ProMotion 模糊预算（桌面 12–16px / iPad 触屏 8–12px / 降透 0px，R10 / B9）
  if (glassEnabled) {
    const isCoarseTouch = Boolean(hostWin?.matchMedia?.('(pointer: coarse)')?.matches);
    const glassPct = Math.max(10, Math.min(96, Math.round(rawOpacity * 0.62)));
    const elevatedPct = Math.max(16, Math.min(96, Math.round(rawOpacity * 0.78)));
    const readingPct = Math.max(14, Math.min(96, Math.round(rawOpacity * 0.74)));
    const stickyPct = Math.min(94, Math.max(46, Math.round(rawOpacity * 0.86)));
    const blurMin = isCoarseTouch ? 6 : 8;
    const blurMax = isCoarseTouch ? 10 : 12;
    const heavyMin = isCoarseTouch ? 8 : 12;
    const heavyMax = isCoarseTouch ? 12 : 16;
    const blurPx = Math.min(blurMax, Math.max(blurMin, Math.round((blurMin + ((100 - rawOpacity) / 90) * 4) * proMotion.blurScale)));
    const blurHeavyPx = Math.min(heavyMax, Math.max(heavyMin, Math.round((heavyMin + ((100 - rawOpacity) / 90) * 4) * proMotion.blurScale)));
    root.style.setProperty('--ciyu-glass-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${glassPct}%, transparent)`);
    root.style.setProperty('--ciyu-glass-bg-elevated', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${elevatedPct}%, transparent)`);
    root.style.setProperty('--ciyu-reading-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${readingPct}%, transparent)`);
    root.style.setProperty('--ciyu-sticky-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${stickyPct}%, transparent)`);
    root.style.setProperty('--ciyu-glass-blur', `${blurPx}px`);
    root.style.setProperty('--ciyu-glass-blur-heavy', `${blurHeavyPx}px`);
  } else {
    root.style.removeProperty('--ciyu-glass-blur');
    root.style.removeProperty('--ciyu-glass-blur-heavy');
    if (!options.colorTheme || options.colorTheme === 'system' || options.colorTheme === 'obsidian') {
      root.style.removeProperty('--ciyu-glass-bg');
      root.style.removeProperty('--ciyu-glass-bg-elevated');
      root.style.removeProperty('--ciyu-reading-bg');
      root.style.removeProperty('--ciyu-sticky-bg');
    }
  }
}
