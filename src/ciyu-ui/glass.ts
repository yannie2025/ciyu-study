/**
 * Liquid Glass 视觉材质与无障碍偏好控制器
 * 纯 CSS 光学高光、饱和磨砂与棱镜色散描边方案：
 * - 避免 Chromium/Electron 在 backdrop-filter: url(#svg-filter) 中因 feImage 尺寸不匹配或越界采样产生的坏图；
 * - 100% 适配任意宽高比容器（顶栏、侧边栏、分段器与卡片），在「降低透明度」模式自动安全退化。
 */

import { applyCssProps } from './dom';
import { getProMotionState } from './promotion';
import { applyColorTheme } from './themes';
import type { CiyuColorThemeId, CiyuCustomThemeColors } from './types';

const FILTER_SVG_ID = 'ciyu-liquid-glass-defs';

function isChromiumEngine(doc: Document = document): boolean {
  if (doc.body?.classList.contains('is-mobile') || doc.body?.classList.contains('is-ios')) {
    return false;
  }
  if (doc.body?.classList.contains('is-desktop')) return true;
  return typeof window !== 'undefined' && ('chrome' in window || 'process' in window);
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

  // iOS 26 水滴凸透镜真实弯曲折射 + RGB 棱镜色散滤镜
  // 中心 r < 0.52 零畸变（100% 清透），外圈 0.52..1.0 呈三次凸面弯曲，R/G/B 三通道采用不同折射率实现真实边缘色散
  const buildConvexLensMapUrl = (): string => {
    try {
      const size = 64;
      const canvas = doc.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      const img = ctx.createImageData(size, size);
      const data = img.data;
      const half = (size - 1) / 2;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const nx = (x - half) / half;
          const ny = (y - half) / half;
          const r = Math.sqrt(nx * nx + ny * ny);
          let dx = 0;
          let dy = 0;
          if (r > 0.45 && r <= 1.0) {
            const t = (r - 0.45) / 0.55;
            const curve = t * t * (3 - 2 * t) * (1 - 0.15 * t);
            dx = (nx / r) * curve;
            dy = (ny / r) * curve;
          }
          const idx = (y * size + x) * 4;
          data[idx] = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
          data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
          data[idx + 2] = 128;
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      return canvas.toDataURL('image/png');
    } catch {
      return '';
    }
  };

  const lensMapUrl = buildConvexLensMapUrl();
  const dropletFilter = makeSvg('filter', {
    id: 'ciyu-liquid-droplet',
    x: '0%',
    y: '0%',
    width: '100%',
    height: '100%',
    primitiveUnits: 'objectBoundingBox',
    'color-interpolation-filters': 'sRGB',
  });
  if (lensMapUrl) {
    const feImg = makeSvg('feImage', {
      href: lensMapUrl,
      x: '0',
      y: '0',
      width: '1',
      height: '1',
      preserveAspectRatio: 'none',
      result: 'lensMap',
    });
    dropletFilter.append(
      feImg,
      makeSvg('feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'lensMap',
        scale: '0.20',
        xChannelSelector: 'R',
        yChannelSelector: 'G',
        result: 'dispR',
      }),
      makeSvg('feColorMatrix', {
        in: 'dispR',
        type: 'matrix',
        values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
        result: 'dR',
      }),
      makeSvg('feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'lensMap',
        scale: '0.18',
        xChannelSelector: 'R',
        yChannelSelector: 'G',
        result: 'dispG',
      }),
      makeSvg('feColorMatrix', {
        in: 'dispG',
        type: 'matrix',
        values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
        result: 'dG',
      }),
      makeSvg('feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'lensMap',
        scale: '0.16',
        xChannelSelector: 'R',
        yChannelSelector: 'G',
        result: 'dispB',
      }),
      makeSvg('feColorMatrix', {
        in: 'dispB',
        type: 'matrix',
        values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
        result: 'dB',
      }),
      makeSvg('feComposite', {
        in: 'dR',
        in2: 'dG',
        operator: 'arithmetic',
        k1: '0',
        k2: '1',
        k3: '1',
        k4: '0',
        result: 'dRG',
      }),
      makeSvg('feComposite', {
        in: 'dRG',
        in2: 'dB',
        operator: 'arithmetic',
        k1: '0',
        k2: '1',
        k3: '1',
        k4: '0',
      })
    );
  } else {
    dropletFilter.append(
      makeSvg('feOffset', { in: 'SourceGraphic', dx: '-0.02', dy: '-0.008', result: 'dOffR' }),
      makeSvg('feColorMatrix', {
        in: 'dOffR',
        type: 'matrix',
        values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
        result: 'dR',
      }),
      makeSvg('feColorMatrix', {
        in: 'SourceGraphic',
        type: 'matrix',
        values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
        result: 'dG',
      }),
      makeSvg('feOffset', { in: 'SourceGraphic', dx: '0.02', dy: '0.008', result: 'dOffB' }),
      makeSvg('feColorMatrix', {
        in: 'dOffB',
        type: 'matrix',
        values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
        result: 'dB',
      }),
      makeSvg('feComposite', {
        in: 'dR',
        in2: 'dG',
        operator: 'arithmetic',
        k1: '0',
        k2: '1',
        k3: '1',
        k4: '0',
        result: 'dRG',
      }),
      makeSvg('feComposite', {
        in: 'dRG',
        in2: 'dB',
        operator: 'arithmetic',
        k1: '0',
        k2: '1',
        k3: '1',
        k4: '0',
      })
    );
  }
  defs.appendChild(dropletFilter);

  svg.appendChild(defs);
  (doc.body || doc.documentElement)?.appendChild(svg);
}

/**
 * 将无障碍与材质偏好应用到指定 .ciyu-ui 根节点
 */
export function applyGlassPreferences(
  root: HTMLElement,
  options: {
    liquidGlass?: boolean;
    reducedTransparency: boolean;
    reducedMotion: boolean;
    edgeRefraction: boolean;
    glassOpacity?: number;
    colorTheme?: CiyuColorThemeId;
    customTheme?: CiyuCustomThemeColors;
  }
): void {
  const glassEnabled =
    (options.liquidGlass ?? !options.reducedTransparency) && !options.reducedTransparency;
  const solidMode = !glassEnabled;

  const enableRefraction = glassEnabled && options.edgeRefraction;
  const rawOpacity = typeof options.glassOpacity === 'number' && Number.isFinite(options.glassOpacity)
    ? Math.max(10, Math.min(100, Math.round(options.glassOpacity)))
    : 42;

  const proMotion = getProMotionState();
  const sig = JSON.stringify([
    glassEnabled,
    options.reducedMotion,
    enableRefraction,
    rawOpacity,
    proMotion.tier,
    options.colorTheme ?? 'system',
    options.customTheme ?? null,
  ]);
  if (root.dataset.ciyuGlassSig === sig) return;
  root.dataset.ciyuGlassSig = sig;

  root.classList.toggle('ciyu-reduced-transparency', solidMode);
  root.setAttribute('data-reduced-transparency', solidMode ? 'true' : 'false');
  root.setAttribute('data-liquid-glass', glassEnabled ? 'true' : 'false');

  root.classList.toggle('ciyu-reduced-motion', options.reducedMotion);
  root.setAttribute('data-reduced-motion', options.reducedMotion ? 'true' : 'false');

  root.classList.toggle('ciyu-refraction-enabled', enableRefraction);
  root.setAttribute(
    'data-dispersion',
    enableRefraction ? (isChromiumEngine() ? 'svg' : 'prism') : 'off'
  );
  if (enableRefraction && root.ownerDocument) {
    ensureLiquidGlassFilter(root.ownerDocument);
  }

  applyColorTheme(root, options.colorTheme, options.customTheme);

  // iOS 27 高通透 Liquid Glass + 自适应 ProMotion 模糊预算（120Hz 全效 / 60Hz 轻载节能 / iPad 触屏控内存）
  if (glassEnabled) {
    const isCoarseTouch =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    const glassPct = Math.max(10, Math.min(96, Math.round(rawOpacity * 0.62)));
    const elevatedPct = Math.max(16, Math.min(96, Math.round(rawOpacity * 0.78)));
    const readingPct = Math.max(14, Math.min(96, Math.round(rawOpacity * 0.74)));
    const stickyPct = Math.min(94, Math.max(46, Math.round(rawOpacity * 0.86)));
    const maxBlur = isCoarseTouch ? 8 : 14;
    const blurPx = Math.min(maxBlur, Math.max(4, Math.round((6 + ((100 - rawOpacity) / 90) * 4) * proMotion.blurScale)));
    const blurHeavyPx = Math.min(maxBlur + 2, Math.max(6, Math.round((8 + ((100 - rawOpacity) / 90) * 4) * proMotion.blurScale)));
    root.style.setProperty('--ciyu-glass-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${glassPct}%, transparent)`);
    root.style.setProperty('--ciyu-glass-bg-elevated', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${elevatedPct}%, transparent)`);
    root.style.setProperty('--ciyu-reading-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${readingPct}%, transparent)`);
    root.style.setProperty('--ciyu-sticky-bg', `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${stickyPct}%, transparent)`);
    root.style.setProperty('--ciyu-glass-blur', `${blurPx}px`);
    root.style.setProperty('--ciyu-glass-blur-heavy', `${blurHeavyPx}px`);
  } else {
    root.style.removeProperty('--ciyu-glass-blur');
    root.style.removeProperty('--ciyu-glass-blur-heavy');
    if (!options.colorTheme || options.colorTheme === 'system') {
      root.style.removeProperty('--ciyu-glass-bg');
      root.style.removeProperty('--ciyu-glass-bg-elevated');
      root.style.removeProperty('--ciyu-reading-bg');
      root.style.removeProperty('--ciyu-sticky-bg');
    }
  }
}
