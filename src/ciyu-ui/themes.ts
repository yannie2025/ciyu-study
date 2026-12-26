/**
 * 词屿 (Ciyu) — Apple Liquid Glass 主题与自定义配色引擎
 * 收敛为三套高质感主视觉：Apple 黑白玻璃（自动 / 浅白 / 深黑）、跟随 Obsidian 原生主题、4 色自由调色。
 * 历史已下线的实验皮肤 ID 自动平滑回落至 Apple 浅白 / 深黑，零报错零白屏。
 */

import { applyCssProps } from './dom';
import type { CiyuColorThemeId, CiyuCustomThemeColors } from './types';

export type CiyuUiStyleId = 'apple';

export interface CiyuColorThemePreset {
  id: CiyuColorThemeId;
  name: string;
  tag: string;
  source?: string;
  uiStyle?: CiyuUiStyleId;
  isDark?: boolean;
  colors?: CiyuCustomThemeColors;
}

export const DEFAULT_CUSTOM_THEME: CiyuCustomThemeColors = {
  accent: '#007aff',
  canvasBg: '#f2f2f7',
  surfaceBg: '#ffffff',
  textPrimary: '#1c1c1e',
};

const RETIRED_DARK_THEME_IDS = new Set([
  'pure-black',
  'oyaishi-ink',
  'powershell-classic',
  'powershell-7',
  'powershell-campbell',
  'powershell-onehalf',
  'primer-dark',
]);

const RETIRED_LIGHT_THEME_IDS = new Set([
  'pure-white',
  'oyaishi-silk',
  'powershell-ise',
  'primer-light',
]);

export const CIYU_COLOR_THEMES: ReadonlyArray<CiyuColorThemePreset> = [
  {
    id: 'system',
    name: 'Apple 玻璃（跟随系统）',
    tag: 'Apple 风格 · 自动',
    source: 'Apple System',
    uiStyle: 'apple',
  },
  {
    id: 'obsidian',
    name: '跟随 Obsidian 主题',
    tag: '原生融合 · 自动',
    source: 'Obsidian Vault',
    uiStyle: 'apple',
  },
  {
    id: 'apple-light',
    name: 'Apple 玻璃 · 浅白',
    tag: 'Apple 浅色',
    source: 'Apple Light',
    uiStyle: 'apple',
    isDark: false,
    colors: {
      accent: '#007aff',
      canvasBg: '#f2f2f7',
      surfaceBg: '#ffffff',
      textPrimary: '#1d1d1f',
    },
  },
  {
    id: 'apple-dark',
    name: 'Apple 玻璃 · 深黑',
    tag: 'Apple 深色',
    source: 'Apple Dark',
    uiStyle: 'apple',
    isDark: true,
    colors: {
      accent: '#4d8ef7',
      canvasBg: '#16171a',
      surfaceBg: '#1f2125',
      textPrimary: '#e4e6eb',
    },
  },
  {
    id: 'custom',
    name: '自定义配色',
    tag: '自由调色',
    source: 'Custom',
    uiStyle: 'apple',
  },
];

const MANAGED_CSS_VARS = [
  '--ciyu-accent',
  '--ciyu-accent-hover',
  '--ciyu-accent-active',
  '--ciyu-accent-soft',
  '--ciyu-accent-soft-strong',
  '--ciyu-accent-border',
  '--ciyu-accent-text',
  '--ciyu-on-accent',
  '--ciyu-cta-bg',
  '--ciyu-cta-bg-hover',
  '--ciyu-mini-tint',
  '--ciyu-canvas-bg',
  '--ciyu-reading-bg',
  '--ciyu-reading-bg-solid',
  '--ciyu-reading-subtle',
  '--ciyu-input-bg',
  '--ciyu-glass-bg',
  '--ciyu-glass-bg-elevated',
  '--ciyu-glass-bg-popover',
  '--ciyu-glass-thumb-bg',
  '--ciyu-glass-pill-bg',
  '--ciyu-glass-pill-hover',
  '--ciyu-sticky-bg',
  '--ciyu-text-primary',
  '--ciyu-text-secondary',
  '--ciyu-text-tertiary',
  '--ciyu-text-meta',
  '--ciyu-border-subtle',
  '--ciyu-border-outer',
  '--ciyu-border-glass',
  '--ciyu-focus-ring',
] as const;

export function normalizeHexColor(value: string | undefined, fallback: string): string {
  const raw = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return (
      '#' +
      raw[1] +
      raw[1] +
      raw[2] +
      raw[2] +
      raw[3] +
      raw[3]
    ).toLowerCase();
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex, '#000000').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function relativeLuminance(hex: string): number {
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

/** Alpha 合成：将半透明前景色（hex + alpha）合成至实体背景色上，供 WCAG 2.1 真实对比度计算（R03 / R04） */
export function compositeOverHex(fgHex: string, alpha: number, bgHex: string): string {
  const a = Math.max(0, Math.min(1, alpha));
  const [fr, fg, fb] = hexToRgb(fgHex);
  const [br, bg, bb] = hexToRgb(bgHex);
  return rgbToHex(
    fr * a + br * (1 - a),
    fg * a + bg * (1 - a),
    fb * a + bb * (1 - a)
  );
}

/** 计算两个颜色之间的 WCAG 2.1 相对亮度对比度（1.0 – 21.0） */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * 真实对比度前景色选择（替代脆弱的 accentLum > 0.45 单阈值，同时校验按钮渐变两端的最低对比度）
 */
export function pickAccessibleForeground(bgHex: string, gradientAltHex?: string): '#ffffff' | '#1c1c1e' {
  const whiteMin = gradientAltHex
    ? Math.min(contrastRatio('#ffffff', bgHex), contrastRatio('#ffffff', gradientAltHex))
    : contrastRatio('#ffffff', bgHex);
  const darkMin = gradientAltHex
    ? Math.min(contrastRatio('#1c1c1e', bgHex), contrastRatio('#1c1c1e', gradientAltHex))
    : contrastRatio('#1c1c1e', bgHex);
  return darkMin > whiteMin ? '#1c1c1e' : '#ffffff';
}

// Keep the chosen accent intact. If a gradient crosses the contrast threshold,
// move only its derived hover stop toward the readable side.
function buttonPalette(accent: string, hover: string) {
  const preferred = pickAccessibleForeground(accent, hover);
  const onAccent: CustomThemeContrastAudit['onAccent'] = contrastRatio(preferred, accent) >= 4.5
    ? preferred
    : contrastRatio('#ffffff', accent) >= 4.5 ? '#ffffff' : '#000000';
  const buttonHover = contrastRatio(onAccent, hover) >= 4.5 ? hover
    : mixHex(accent, onAccent === '#ffffff' ? '#000000' : '#ffffff', 0.08);
  return { onAccent, buttonHover };
}

export interface CustomThemeContrastAudit {
  textOnSurface: number;
  textOnCanvas: number;
  buttonWorstCase: number;
  onAccent: '#ffffff' | '#1c1c1e' | '#000000';
  warnings: string[];
  ok: boolean;
}

/** 实时评估自定义 4 色主题的可读性对比度（只给出预警，不静默覆写用户已保存的配色） */
export function auditCustomThemeContrast(customColors: Partial<CiyuCustomThemeColors>): CustomThemeContrastAudit {
  const accent = normalizeHexColor(customColors.accent, DEFAULT_CUSTOM_THEME.accent);
  const canvasBg = normalizeHexColor(customColors.canvasBg, DEFAULT_CUSTOM_THEME.canvasBg);
  const surfaceBg = normalizeHexColor(customColors.surfaceBg, DEFAULT_CUSTOM_THEME.surfaceBg);
  const textPrimary = normalizeHexColor(customColors.textPrimary, DEFAULT_CUSTOM_THEME.textPrimary);
  const isDark = relativeLuminance(canvasBg) < 0.34;
  const accentHover = isDark ? mixHex(accent, '#ffffff', 0.14) : mixHex(accent, '#000000', 0.12);
  const { onAccent, buttonHover } = buttonPalette(accent, accentHover);
  const textOnSurface = contrastRatio(textPrimary, surfaceBg);
  const textOnCanvas = contrastRatio(textPrimary, canvasBg);
  const buttonWorstCase = Math.min(
    contrastRatio(onAccent, accent),
    contrastRatio(onAccent, buttonHover)
  );
  const warnings: string[] = [];
  if (textOnSurface < 4.5) {
    warnings.push(`卡片正文对比度偏低（${textOnSurface.toFixed(2)}:1，建议 ≥ 4.5:1）`);
  }
  if (textOnCanvas < 4.5) {
    warnings.push(`画布正文对比度偏低（${textOnCanvas.toFixed(2)}:1，建议 ≥ 4.5:1）`);
  }
  if (buttonWorstCase < 4.5) {
    warnings.push(`主按钮文字对比度偏低（${buttonWorstCase.toFixed(2)}:1，建议微调强调色明度）`);
  }
  return {
    textOnSurface,
    textOnCanvas,
    buttonWorstCase,
    onAccent,
    warnings,
    ok: warnings.length === 0,
  };
}

export function resolveThemeColors(
  themeId: string | undefined,
  customColors?: Partial<CiyuCustomThemeColors>
): { isDark: boolean; colors: CiyuCustomThemeColors } | null {
  const rawId = themeId || 'system';
  const id = RETIRED_DARK_THEME_IDS.has(rawId)
    ? 'apple-dark'
    : RETIRED_LIGHT_THEME_IDS.has(rawId)
      ? 'apple-light'
      : rawId;
  if (id === 'system') return null;
  if (id === 'custom') {
    const colors: CiyuCustomThemeColors = {
      accent: normalizeHexColor(customColors?.accent, DEFAULT_CUSTOM_THEME.accent),
      canvasBg: normalizeHexColor(customColors?.canvasBg, DEFAULT_CUSTOM_THEME.canvasBg),
      surfaceBg: normalizeHexColor(customColors?.surfaceBg, DEFAULT_CUSTOM_THEME.surfaceBg),
      textPrimary: normalizeHexColor(customColors?.textPrimary, DEFAULT_CUSTOM_THEME.textPrimary),
    };
    return {
      isDark: relativeLuminance(colors.canvasBg) < 0.34,
      colors,
    };
  }
  const preset = CIYU_COLOR_THEMES.find((t) => t.id === id);
  if (!preset?.colors) return null;
  return {
    isDark: Boolean(preset.isDark),
    colors: preset.colors,
  };
}

// A per-document sRGB canvas resolves CSS Color 4 without crossing window realms.
const colorSamplers = new WeakMap<Document, CanvasRenderingContext2D>();
function hostColor(doc: Document, value: string, fallback: string, backdrop: string): string {
  if (!value) return fallback;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
  if (rgb) {
    const hex = rgbToHex(+rgb[1], +rgb[2], +rgb[3]);
    return rgb[4] ? compositeOverHex(hex, Number(rgb[4]), backdrop) : hex;
  }
  try {
    let ctx = colorSamplers.get(doc);
    if (!ctx) {
      const canvas = doc.createElement('canvas');
      canvas.width = canvas.height = 1;
      ctx = canvas.getContext('2d', { willReadFrequently: true }) ?? undefined;
      if (!ctx) return fallback;
      colorSamplers.set(doc, ctx);
    }
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = fallback;
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return compositeOverHex(rgbToHex(r, g, b), a / 255, backdrop);
  } catch {
    return fallback;
  }
}

export function syncHostButtons(root: HTMLElement): void {
  const doc = root.ownerDocument;
  const win = doc?.defaultView;
  if (!win?.getComputedStyle || root.getAttribute('data-color-theme') !== 'obsidian') return;
  const probe = doc.createElement('span');
  probe.style.cssText = 'display:none;color:var(--interactive-accent,#0a62cc);background:var(--interactive-accent-hover,var(--interactive-accent,#0854b3));border-top-color:var(--text-on-accent,#fff);border-left-color:var(--ciyu-reading-bg-solid,var(--background-primary,#fff));border-right-color:var(--text-accent,var(--interactive-accent,#0066d6))';
  (root.isConnected ? root : doc.body).appendChild(probe);
  try {
    const style = win.getComputedStyle(probe);
    const surface = hostColor(doc, style.borderLeftColor, '#ffffff', '#ffffff');
    const accent = hostColor(doc, style.color, '#0a62cc', surface);
    let hover = hostColor(doc, style.backgroundColor, accent, surface);
    if (hover === accent) {
      hover = mixHex(accent, relativeLuminance(accent) > 0.5 ? '#000000' : '#ffffff', 0.09);
    }
    const fg = hostColor(doc, style.borderTopColor, '#ffffff', accent);
    const palette = buttonPalette(accent, hover);
    const useHost = contrastRatio(fg, accent) >= 4.5 && contrastRatio(fg, hover) >= 4.5;
    const soft = compositeOverHex(accent, 0.12, surface);
    const strong = compositeOverHex(accent, 0.18, surface);
    const text = hostColor(doc, style.borderRightColor, accent, surface);
    const target = buttonPalette(surface, surface).onAccent;
    let readable = text;
    for (const weight of [0.22, 0.36, 0.5, 0.65, 0.8, 1]) {
      if ([surface, soft, strong].every(bg => contrastRatio(readable, bg) >= 4.6)) break;
      readable = mixHex(text, target, weight);
    }
    // With a mid-tone host, even pure black/white may fail on the tinted
    // button. Fade only its tint toward the paper, keeping the CTA unchanged.
    let tint = accent;
    if (![surface, soft, strong].every(bg => contrastRatio(readable, bg) >= 4.55)) {
      readable = contrastRatio('#000000', surface) > contrastRatio('#ffffff', surface) ? '#000000' : '#ffffff';
      for (const amount of [0.25, 0.5, 0.75, 0.9, 1]) {
        tint = mixHex(accent, surface, amount);
        if ([0.12, 0.18].every(alpha =>
          contrastRatio(readable, compositeOverHex(tint, alpha, surface)) >= 4.6)) break;
      }
    }
    const props: Record<string, string> = {
      '--ciyu-mini-tint': tint,
      '--ciyu-cta-bg': accent,
      '--ciyu-cta-bg-hover': useHost ? hover : palette.buttonHover,
      '--ciyu-on-accent': useHost ? fg : palette.onAccent,
      '--ciyu-accent-text': readable,
    };
    // MutationObserver runs asynchronously. Do not write the same palette back.
    for (const key of Object.keys(props)) {
      if (root.style.getPropertyValue(key).trim() === props[key]) delete props[key];
    }
    if (Object.keys(props).length) applyCssProps(root, props);
  } finally {
    probe.remove();
  }
}

export function applyColorTheme(
  root: HTMLElement,
  themeId?: string,
  customColors?: Partial<CiyuCustomThemeColors>,
  options?: { solidMode?: boolean }
): void {
  const id = themeId || 'system';
  const solidMode =
    options?.solidMode !== undefined
      ? Boolean(options.solidMode)
      : root.classList.contains('ciyu-reduced-transparency') ||
        root.getAttribute('data-reduced-transparency') === 'true';
  root.setAttribute('data-ui-style', 'apple');

  // 原生融合 Obsidian 主题：自动继承当前库的强调色、文字与画布变量（Minimal / Things / Catppuccin 等零违和）
  if (id === 'obsidian') {
    root.setAttribute('data-color-theme', 'obsidian');
    root.removeAttribute('data-theme');
    const clearProps: Record<string, string> = {};
    for (const v of MANAGED_CSS_VARS) {
      clearProps[v] = '';
    }
    applyCssProps(root, {
      ...clearProps,
      '--ciyu-accent': 'var(--interactive-accent, #007aff)',
      '--ciyu-accent-hover': 'var(--interactive-accent-hover, #0066d6)',
      '--ciyu-accent-active': 'color-mix(in srgb, var(--interactive-accent, #007aff) 84%, #000000)',
      '--ciyu-accent-soft': 'color-mix(in srgb, var(--interactive-accent, #007aff) 12%, transparent)',
      '--ciyu-accent-soft-strong': 'color-mix(in srgb, var(--interactive-accent, #007aff) 20%, transparent)',
      '--ciyu-accent-border': 'color-mix(in srgb, var(--interactive-accent, #007aff) 30%, transparent)',
      '--ciyu-accent-text': 'var(--text-accent, var(--interactive-accent, #0066d6))',
      '--ciyu-on-accent': 'var(--text-on-accent, #ffffff)',
      '--ciyu-cta-bg': 'var(--interactive-accent, #0a62cc)',
      '--ciyu-cta-bg-hover': 'var(--interactive-accent-hover, #0854b3)',
      '--ciyu-focus-ring':
        '0 0 0 2px var(--background-primary, #ffffff), 0 0 0 4px color-mix(in srgb, var(--interactive-accent, #007aff) 44%, transparent)',
    });
    syncHostButtons(root);
    return;
  }

  const resolved = resolveThemeColors(id, customColors);

  if (!resolved) {
    root.removeAttribute('data-color-theme');
    root.removeAttribute('data-theme');
    for (const v of MANAGED_CSS_VARS) {
      root.style.removeProperty(v);
    }
    return;
  }

  const { isDark, colors } = resolved;
  const { accent, canvasBg, surfaceBg, textPrimary } = colors;
  const accentHover = isDark ? mixHex(accent, '#ffffff', 0.14) : mixHex(accent, '#000000', 0.12);
  const accentActive = isDark ? mixHex(accent, '#000000', 0.14) : mixHex(accent, '#000000', 0.22);
  const { onAccent, buttonHover } = buttonPalette(accent, accentHover);
  let accentText = accent;
  if (contrastRatio(accentText, surfaceBg) < 4.5) {
    const targetEnd = isDark ? '#ffffff' : '#1c1c1e';
    for (const ratio of [0.22, 0.36, 0.5, 0.65]) {
      const candidate = mixHex(accent, targetEnd, ratio);
      accentText = candidate;
      if (contrastRatio(candidate, surfaceBg) >= 4.5) break;
    }
  }

  const pickReadableSubtle = (startRatio: number, minRatio: number): string => {
    let ratio = startRatio;
    let candidate = mixHex(textPrimary, surfaceBg, ratio);
    while (ratio > 0.08 && contrastRatio(candidate, surfaceBg) < minRatio) {
      ratio = Math.max(0.08, ratio - 0.08);
      candidate = mixHex(textPrimary, surfaceBg, ratio);
    }
    return candidate;
  };
  const textSecondary = pickReadableSubtle(0.32, 5.2);
  const textTertiary = pickReadableSubtle(0.46, 4.5);
  const textMeta = contrastRatio(textTertiary, surfaceBg) >= 4.5
    ? textTertiary : buttonPalette(surfaceBg, surfaceBg).onAccent;
  const readingSubtle = mixHex(surfaceBg, textPrimary, isDark ? 0.055 : 0.05);
  const solidPillBg = mixHex(surfaceBg, textPrimary, isDark ? 0.12 : 0.07);
  const solidPillHover = mixHex(surfaceBg, textPrimary, isDark ? 0.18 : 0.12);

  root.setAttribute('data-color-theme', themeId || 'custom');
  root.setAttribute('data-theme', isDark ? 'dark' : 'light');

  const vars: Record<(typeof MANAGED_CSS_VARS)[number], string> = {
    '--ciyu-accent': accent,
    '--ciyu-accent-hover': accentHover,
    '--ciyu-accent-active': accentActive,
    '--ciyu-accent-soft': rgba(accent, isDark ? 0.13 : 0.12),
    '--ciyu-accent-soft-strong': rgba(accent, isDark ? 0.2 : 0.2),
    '--ciyu-accent-border': rgba(accent, isDark ? 0.28 : 0.3),
    '--ciyu-accent-text': accentText,
    '--ciyu-on-accent': onAccent,
    '--ciyu-cta-bg': accent,
    '--ciyu-cta-bg-hover': buttonHover,
    '--ciyu-mini-tint': accent,
    '--ciyu-canvas-bg': canvasBg,
    '--ciyu-reading-bg': solidMode ? surfaceBg : rgba(surfaceBg, isDark ? 0.92 : 0.86),
    '--ciyu-reading-bg-solid': surfaceBg,
    '--ciyu-reading-subtle': readingSubtle,
    '--ciyu-input-bg': solidMode ? surfaceBg : rgba(surfaceBg, isDark ? 0.78 : 0.78),
    '--ciyu-glass-bg': solidMode ? surfaceBg : rgba(surfaceBg, isDark ? 0.72 : 0.64),
    '--ciyu-glass-bg-elevated': solidMode ? surfaceBg : rgba(surfaceBg, isDark ? 0.86 : 0.78),
    '--ciyu-glass-bg-popover': solidMode ? surfaceBg : rgba(surfaceBg, isDark ? 0.96 : 0.94),
    '--ciyu-glass-thumb-bg': isDark ? mixHex(surfaceBg, '#ffffff', 0.09) : surfaceBg,
    '--ciyu-glass-pill-bg': solidMode ? solidPillBg : rgba(textPrimary, isDark ? 0.07 : 0.07),
    '--ciyu-glass-pill-hover': solidMode ? solidPillHover : rgba(textPrimary, isDark ? 0.12 : 0.12),
    '--ciyu-sticky-bg': solidMode ? surfaceBg : rgba(surfaceBg, 0.96),
    '--ciyu-text-primary': textPrimary,
    '--ciyu-text-secondary': textSecondary,
    '--ciyu-text-tertiary': textTertiary,
    '--ciyu-text-meta': textMeta,
    '--ciyu-border-subtle': isDark ? 'rgba(255, 255, 255, 0.07)' : rgba(textPrimary, 0.12),
    '--ciyu-border-outer': isDark ? 'rgba(255, 255, 255, 0.1)' : rgba(textPrimary, 0.15),
    '--ciyu-border-glass': isDark ? 'rgba(255, 255, 255, 0.09)' : rgba('#ffffff', 0.78),
    '--ciyu-focus-ring': `0 0 0 2px ${rgba(surfaceBg, 0.92)}, 0 0 0 4px ${rgba(accent, 0.46)}`,
  };

  for (const [k, v] of Object.entries(vars)) {
    root.style.setProperty(k, v);
  }
}
