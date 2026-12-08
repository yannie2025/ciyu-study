/**
 * 词屿 (Ciyu) — 开源配色方案与自定义配色引擎
 * 收录多套经典 MIT / 开源社区配色方案：
 * - Catppuccin (Latte / Mocha) — github.com/catppuccin/catppuccin (MIT)
 * - Nord — github.com/nordtheme/nord (MIT)
 * - Rosé Pine (Dawn / Main) — github.com/rose-pine/rose-pine (MIT)
 * - Everforest (Light / Dark) — github.com/sainnhe/everforest (MIT)
 * - Solarized Light — github.com/altercation/solarized (MIT)
 * 并支持用户任意自定义 4 项核心色值（强调色 / 背景色 / 卡片色 / 正文色），自动推算可读对比度与玻璃质感派生变量。
 */

import type { CiyuColorThemeId, CiyuCustomThemeColors } from './types';

export type CiyuUiStyleId = 'apple' | 'geist' | 'editorial' | 'powershell' | 'primer';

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
    id: 'pure-white',
    name: 'Geist 极简纯白',
    tag: 'Vercel 黑白',
    source: 'Geist / shadcn',
    uiStyle: 'geist',
    isDark: false,
    colors: {
      accent: '#111111',
      canvasBg: '#fafafa',
      surfaceBg: '#ffffff',
      textPrimary: '#0a0a0a',
    },
  },
  {
    id: 'pure-black',
    name: 'Linear 极简纯黑',
    tag: 'Linear 黑白',
    source: 'Linear / Geist',
    uiStyle: 'geist',
    isDark: true,
    colors: {
      accent: '#fafafa',
      canvasBg: '#09090b',
      surfaceBg: '#121215',
      textPrimary: '#f4f4f5',
    },
  },
  {
    id: 'oyaishi-silk',
    name: 'Oyaishi 墨韵浅纸',
    tag: '纸墨排版',
    source: 'Oyaishi / Baseline',
    uiStyle: 'editorial',
    isDark: false,
    colors: {
      accent: '#2d2a26',
      canvasBg: '#f6f4ef',
      surfaceBg: '#fffefb',
      textPrimary: '#24211e',
    },
  },
  {
    id: 'oyaishi-ink',
    name: 'Oyaishi 墨夜深灰',
    tag: '纸墨深色',
    source: 'Oyaishi / Baseline',
    uiStyle: 'editorial',
    isDark: true,
    colors: {
      accent: '#d6cab6',
      canvasBg: '#1b1a18',
      surfaceBg: '#242220',
      textPrimary: '#ebe6dc',
    },
  },
  {
    id: 'powershell-classic',
    name: 'PowerShell 经典蓝',
    tag: 'Fluent 2 终端',
    source: 'Windows Terminal',
    uiStyle: 'powershell',
    isDark: true,
    colors: {
      accent: '#61d6d6',
      canvasBg: '#012456',
      surfaceBg: '#07326e',
      textPrimary: '#eeedf0',
    },
  },
  {
    id: 'powershell-7',
    name: 'PowerShell 7 现代黑',
    tag: 'Fluent 2 终端',
    source: 'PowerShell 7',
    uiStyle: 'powershell',
    isDark: true,
    colors: {
      accent: '#3b78ff',
      canvasBg: '#0c0c0c',
      surfaceBg: '#171923',
      textPrimary: '#d8dee9',
    },
  },
  {
    id: 'powershell-ise',
    name: 'PowerShell ISE 浅蓝',
    tag: 'ISE 浅终端',
    source: 'PowerShell ISE',
    uiStyle: 'powershell',
    isDark: false,
    colors: {
      accent: '#012456',
      canvasBg: '#f2f5fa',
      surfaceBg: '#ffffff',
      textPrimary: '#10203a',
    },
  },
  {
    id: 'powershell-campbell',
    name: 'Campbell 终端绿',
    tag: 'Win Terminal',
    source: 'Campbell',
    uiStyle: 'powershell',
    isDark: true,
    colors: {
      accent: '#16c60c',
      canvasBg: '#0c0c0c',
      surfaceBg: '#181818',
      textPrimary: '#f2f2f2',
    },
  },
  {
    id: 'powershell-onehalf',
    name: 'One Half 终端灰',
    tag: 'Win Terminal',
    source: 'One Half Dark',
    uiStyle: 'powershell',
    isDark: true,
    colors: {
      accent: '#61afef',
      canvasBg: '#282c34',
      surfaceBg: '#313640',
      textPrimary: '#dcdfe4',
    },
  },
  {
    id: 'primer-light',
    name: 'GitHub Primer 浅色',
    tag: '工作台浅色',
    source: 'Primer / Radix',
    uiStyle: 'primer',
    isDark: false,
    colors: {
      accent: '#0969da',
      canvasBg: '#f6f8fa',
      surfaceBg: '#ffffff',
      textPrimary: '#1f2328',
    },
  },
  {
    id: 'primer-dark',
    name: 'GitHub Primer 深色',
    tag: '工作台深色',
    source: 'Primer / Radix',
    uiStyle: 'primer',
    isDark: true,
    colors: {
      accent: '#58a6ff',
      canvasBg: '#0d1117',
      surfaceBg: '#161b22',
      textPrimary: '#e6edf3',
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

export function resolveThemeColors(
  themeId: CiyuColorThemeId | undefined,
  customColors?: Partial<CiyuCustomThemeColors>
): { isDark: boolean; colors: CiyuCustomThemeColors } | null {
  const id = themeId || 'system';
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

export function applyColorTheme(
  root: HTMLElement,
  themeId?: CiyuColorThemeId,
  customColors?: Partial<CiyuCustomThemeColors>
): void {
  const id = themeId || 'system';
  const matchedPreset = CIYU_COLOR_THEMES.find((t) => t.id === id);
  root.setAttribute('data-ui-style', matchedPreset?.uiStyle ?? 'apple');

  // 原生融合 Obsidian 主题：自动继承当前库的强调色、文字与画布变量（Minimal / Things / Catppuccin 等零违和）
  if (id === 'obsidian') {
    root.setAttribute('data-color-theme', 'obsidian');
    root.removeAttribute('data-theme');
    for (const v of MANAGED_CSS_VARS) {
      root.style.removeProperty(v);
    }
    root.style.setProperty('--ciyu-accent', 'var(--interactive-accent, #007aff)');
    root.style.setProperty('--ciyu-accent-hover', 'var(--interactive-accent-hover, #0066d6)');
    root.style.setProperty(
      '--ciyu-accent-active',
      'color-mix(in srgb, var(--interactive-accent, #007aff) 84%, #000000)'
    );
    root.style.setProperty(
      '--ciyu-accent-soft',
      'color-mix(in srgb, var(--interactive-accent, #007aff) 12%, transparent)'
    );
    root.style.setProperty(
      '--ciyu-accent-soft-strong',
      'color-mix(in srgb, var(--interactive-accent, #007aff) 20%, transparent)'
    );
    root.style.setProperty(
      '--ciyu-accent-border',
      'color-mix(in srgb, var(--interactive-accent, #007aff) 30%, transparent)'
    );
    root.style.setProperty('--ciyu-accent-text', 'var(--text-accent, var(--interactive-accent, #0066d6))');
    root.style.setProperty('--ciyu-on-accent', 'var(--text-on-accent, #ffffff)');
    root.style.setProperty(
      '--ciyu-focus-ring',
      '0 0 0 2px var(--background-primary, #ffffff), 0 0 0 4px color-mix(in srgb, var(--interactive-accent, #007aff) 44%, transparent)'
    );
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
  const accentLum = relativeLuminance(accent);
  const onAccent = accentLum > 0.45 ? '#1c1c1e' : '#ffffff';
  const accentHover = isDark ? mixHex(accent, '#ffffff', 0.14) : mixHex(accent, '#000000', 0.12);
  const accentActive = isDark ? mixHex(accent, '#000000', 0.14) : mixHex(accent, '#000000', 0.22);
  const accentText = isDark
    ? mixHex(accent, '#ffffff', 0.24)
    : accentLum > 0.45
      ? mixHex(accent, '#000000', 0.28)
      : accent;

  const textSecondary = mixHex(textPrimary, surfaceBg, isDark ? 0.34 : 0.34);
  const textTertiary = mixHex(textPrimary, surfaceBg, isDark ? 0.56 : 0.54);
  const readingSubtle = mixHex(surfaceBg, textPrimary, isDark ? 0.055 : 0.05);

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
    '--ciyu-canvas-bg': canvasBg,
    '--ciyu-reading-bg': rgba(surfaceBg, isDark ? 0.92 : 0.86),
    '--ciyu-reading-bg-solid': surfaceBg,
    '--ciyu-reading-subtle': readingSubtle,
    '--ciyu-input-bg': rgba(surfaceBg, isDark ? 0.78 : 0.78),
    '--ciyu-glass-bg': rgba(surfaceBg, isDark ? 0.72 : 0.64),
    '--ciyu-glass-bg-elevated': rgba(surfaceBg, isDark ? 0.86 : 0.78),
    '--ciyu-glass-bg-popover': rgba(surfaceBg, isDark ? 0.96 : 0.94),
    '--ciyu-glass-thumb-bg': isDark ? mixHex(surfaceBg, '#ffffff', 0.09) : surfaceBg,
    '--ciyu-glass-pill-bg': rgba(textPrimary, isDark ? 0.07 : 0.07),
    '--ciyu-glass-pill-hover': rgba(textPrimary, isDark ? 0.12 : 0.12),
    '--ciyu-sticky-bg': rgba(surfaceBg, 0.96),
    '--ciyu-text-primary': textPrimary,
    '--ciyu-text-secondary': textSecondary,
    '--ciyu-text-tertiary': textTertiary,
    '--ciyu-border-subtle': isDark ? 'rgba(255, 255, 255, 0.07)' : rgba(textPrimary, 0.12),
    '--ciyu-border-outer': isDark ? 'rgba(255, 255, 255, 0.1)' : rgba(textPrimary, 0.15),
    '--ciyu-border-glass': isDark ? 'rgba(255, 255, 255, 0.09)' : rgba('#ffffff', 0.78),
    '--ciyu-focus-ring': `0 0 0 2px ${rgba(surfaceBg, 0.92)}, 0 0 0 4px ${rgba(accent, 0.46)}`,
  };

  for (const [k, v] of Object.entries(vars)) {
    root.style.setProperty(k, v);
  }
}
