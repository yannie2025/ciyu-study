import { applyCssProps, el } from '../../dom';
import { createIcon } from '../../icons';
import { getProMotionState, probeDisplayRefreshRate } from '../../promotion';
import {
  auditCustomThemeContrast,
  CIYU_COLOR_THEMES,
  DEFAULT_CUSTOM_THEME,
  normalizeHexColor,
} from '../../themes';
import { showCiyuToast } from '../../toast';
import type {
  CiyuCustomThemeColors,
  SettingsViewCallbacks,
  SettingsViewProps,
} from '../../types';
import {
  createAppleGroup,
  createAppleSegmented,
  createSquircleIcon,
  createToggleRow,
} from './settings-primitives';

export interface AppearancePaneOptions {
  props: SettingsViewProps;
  callbacks: SettingsViewCallbacks;
  root: HTMLElement;
  isSearching: () => boolean;
  advancedAppearanceExpanded: boolean;
  onAdvancedAppearanceExpandedChange: (open: boolean) => void;
}

export interface AppearancePaneResult {
  pane: HTMLElement;
  proMotionBadgeEl: HTMLSpanElement;
}

/**
 * 分类 A：外观与配色
 */
export function buildAppearancePane(options: AppearancePaneOptions): AppearancePaneResult {
  const {
    props,
    callbacks,
    root,
    isSearching,
    advancedAppearanceExpanded,
    onAdvancedAppearanceExpandedChange,
  } = options;

  const appearancePane = el('div', 'ciyu-apple-pane');
  appearancePane.dataset.applePane = 'appearance';
  appearancePane.appendChild(el('h3', 'ciyu-apple-pane-title', '外观与配色'));

  const activeThemeId = props.preferences.colorTheme ?? 'system';
  const currentCustom: CiyuCustomThemeColors = {
    ...DEFAULT_CUSTOM_THEME,
    ...(props.preferences.customTheme || {}),
  };

  // 迷你 macOS 窗口色板行
  const paletteRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
  const themeGrid = el('div', 'ciyu-theme-grid ciyu-apple-theme-grid');

  // 首位：Apple 黑白玻璃专属交互卡（鼠标悬停自动浮出「浅白 / 深黑 / 自动」切换）
  const isAppleActive =
    activeThemeId === 'system' ||
    activeThemeId === 'apple-light' ||
    activeThemeId === 'apple-dark';
  const appleCard = el(
    'div',
    isAppleActive
      ? 'ciyu-apple-theme-card ciyu-apple-theme-card--split ciyu-apple-theme-card--active'
      : 'ciyu-apple-theme-card ciyu-apple-theme-card--split'
  );
  appleCard.setAttribute('role', 'group');
  appleCard.dataset.cardStyle = 'apple';

  const appleWin = el('div', 'ciyu-mini-win');
  const appleWinBody = el('div', 'ciyu-mini-win-body');
  const appleWinCard = el('div', 'ciyu-mini-win-card');
  const appleWinBar = el('span', 'ciyu-mini-win-accent');
  const appleWinLine = el('span', 'ciyu-mini-win-line');
  appleWinCard.append(appleWinBar, appleWinLine);
  appleWinBody.appendChild(appleWinCard);

  const applyApplePreview = (mode: 'system' | 'apple-light' | 'apple-dark') => {
    if (mode === 'apple-dark') {
      applyCssProps(appleWin, { background: '#1c1c1e' });
      applyCssProps(appleWinCard, { background: '#2c2c2e' });
      applyCssProps(appleWinBar, { background: '#4d8ef7' });
      applyCssProps(appleWinLine, { background: '#f5f5f7' });
    } else if (mode === 'apple-light') {
      applyCssProps(appleWin, { background: '#f2f2f7' });
      applyCssProps(appleWinCard, { background: '#ffffff' });
      applyCssProps(appleWinBar, { background: '#007aff' });
      applyCssProps(appleWinLine, { background: '#1d1d1f' });
    } else {
      applyCssProps(appleWin, { background: 'linear-gradient(135deg, #f2f2f7 50%, #1c1c1e 50%)' });
      applyCssProps(appleWinCard, { background: '#ffffff' });
      applyCssProps(appleWinBar, { background: '#007aff' });
      applyCssProps(appleWinLine, { background: '#1d1d1f' });
    }
  };
  const currentAppleMode: 'system' | 'apple-light' | 'apple-dark' =
    activeThemeId === 'apple-dark'
      ? 'apple-dark'
      : activeThemeId === 'apple-light'
        ? 'apple-light'
        : 'system';
  applyApplePreview(currentAppleMode);

  const splitPicker = el('div', 'ciyu-apple-split-picker');
  const appleChoices: Array<{
    id: 'apple-light' | 'apple-dark' | 'system';
    label: string;
    tip: string;
  }> = [
    { id: 'apple-light', label: '浅白', tip: 'Apple 玻璃 · 固定浅白模式' },
    { id: 'apple-dark', label: '深黑', tip: 'Apple 玻璃 · 固定深黑模式' },
    { id: 'system', label: '自动', tip: 'Apple 玻璃 · 跟随 Obsidian 浅/深色' },
  ];
  for (const ch of appleChoices) {
    const chBtn = el(
      'button',
      activeThemeId === ch.id
        ? 'ciyu-apple-split-pill ciyu-apple-split-pill--active'
        : 'ciyu-apple-split-pill',
      ch.label
    );
    chBtn.type = 'button';
    chBtn.dataset.mode = ch.id;
    chBtn.title = ch.tip;
    chBtn.setAttribute('aria-pressed', String(activeThemeId === ch.id));
    chBtn.addEventListener('pointerenter', () => applyApplePreview(ch.id));
    chBtn.addEventListener('focus', () => applyApplePreview(ch.id));
    chBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onSelectColorTheme?.(ch.id);
    });
    splitPicker.appendChild(chBtn);
  }
  appleCard.addEventListener('pointerleave', () => applyApplePreview(currentAppleMode));

  appleWin.append(appleWinBody, splitPicker);

  const appleMeta = el('div', 'ciyu-theme-meta');
  const appleModeTag =
    activeThemeId === 'apple-light'
      ? '浅白模式 · 悬停切换'
      : activeThemeId === 'apple-dark'
        ? '深黑模式 · 悬停切换'
        : activeThemeId === 'system'
          ? '跟随系统 · 悬停选黑白'
          : 'Apple 风格 · 悬停选黑白';
  appleMeta.append(
    el('span', 'ciyu-theme-name', 'Apple 黑白玻璃'),
    el('span', 'ciyu-theme-tag', appleModeTag)
  );
  appleCard.append(appleWin, appleMeta);
  appleCard.addEventListener('click', () => {
    const next =
      activeThemeId === 'apple-light'
        ? 'apple-dark'
        : activeThemeId === 'apple-dark'
          ? 'apple-light'
          : 'system';
    callbacks.onSelectColorTheme?.(next);
  });
  themeGrid.appendChild(appleCard);

  const coreThemes = CIYU_COLOR_THEMES.filter(
    (p) => p.id !== 'system' && p.id !== 'apple-light' && p.id !== 'apple-dark'
  );

  const createThemeSwatchButton = (preset: (typeof CIYU_COLOR_THEMES)[number]): HTMLButtonElement => {
    const isSelected = activeThemeId === preset.id;
    const swatchBtn = el(
      'button',
      isSelected ? 'ciyu-apple-theme-card ciyu-apple-theme-card--active' : 'ciyu-apple-theme-card'
    );
    swatchBtn.type = 'button';
    swatchBtn.dataset.cardStyle = preset.uiStyle ?? 'apple';
    swatchBtn.setAttribute('aria-pressed', String(isSelected));
    swatchBtn.title = preset.source ? `${preset.name}（${preset.source}）` : preset.name;

    const isObsidianNative = preset.id === 'obsidian';
    const canvasHex = isObsidianNative
      ? 'var(--background-secondary, #f2f2f7)'
      : preset.id === 'custom'
        ? currentCustom.canvasBg
        : preset.colors!.canvasBg;
    const surfHex = isObsidianNative
      ? 'var(--background-primary, #ffffff)'
      : preset.id === 'custom'
        ? currentCustom.surfaceBg
        : preset.colors!.surfaceBg;
    const accentHex = isObsidianNative
      ? 'var(--interactive-accent, #7c3aed)'
      : preset.id === 'custom'
        ? currentCustom.accent
        : preset.colors!.accent;
    const textHex = isObsidianNative
      ? 'var(--text-normal, #1c1c1e)'
      : preset.id === 'custom'
        ? currentCustom.textPrimary
        : preset.colors!.textPrimary;

    const winPreview = el('div', 'ciyu-mini-win');
    applyCssProps(winPreview, { background: canvasHex });
    const winBody = el('div', 'ciyu-mini-win-body');
    const winCard = el('div', 'ciyu-mini-win-card');
    applyCssProps(winCard, { background: surfHex });
    const winBar = el('span', 'ciyu-mini-win-accent');
    applyCssProps(winBar, { background: accentHex });
    const winLine = el('span', 'ciyu-mini-win-line');
    applyCssProps(winLine, { background: textHex });
    winCard.append(winBar, winLine);
    winBody.appendChild(winCard);
    winPreview.appendChild(winBody);

    const meta = el('div', 'ciyu-theme-meta');
    meta.append(
      el('span', 'ciyu-theme-name', preset.name),
      el('span', 'ciyu-theme-tag', preset.tag)
    );

    swatchBtn.append(winPreview, meta);
    swatchBtn.addEventListener('click', () => callbacks.onSelectColorTheme?.(preset.id));
    return swatchBtn;
  };

  for (const preset of coreThemes) {
    themeGrid.appendChild(createThemeSwatchButton(preset));
  }
  paletteRow.appendChild(themeGrid);

  const themeRows: HTMLElement[] = [paletteRow];
  const activePreset = CIYU_COLOR_THEMES.find((t) => t.id === activeThemeId);
  if (activePreset?.colors && activeThemeId !== 'custom') {
    const forkRow = el('div', 'ciyu-apple-row');
    forkRow.append(
      el('span', 'ciyu-toggle-desc', `当前使用「${activePreset.name}」`),
      (() => {
        const actions = el('div', 'ciyu-theme-actions');
        const forkBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '以此为基础微调');
        forkBtn.type = 'button';
        forkBtn.addEventListener('click', () =>
          callbacks.onCustomThemeChange?.({ ...activePreset.colors! })
        );
        const resetSysBtn = el('button', 'ciyu-mini-btn', '恢复默认');
        resetSysBtn.type = 'button';
        resetSysBtn.addEventListener('click', () => callbacks.onSelectColorTheme?.('system'));
        actions.append(forkBtn, resetSysBtn);
        return actions;
      })()
    );
    themeRows.push(forkRow);
  }

  if (activeThemeId === 'custom') {
    const fields: Array<{ key: keyof CiyuCustomThemeColors; label: string; desc: string }> = [
      { key: 'accent', label: '主题强调色', desc: '按钮、进度条与选中高亮' },
      { key: 'canvasBg', label: '画布背景色', desc: '主面板与工作区底色' },
      { key: 'surfaceBg', label: '卡片表面色', desc: '分组卡片、浮窗与输入框底色' },
      { key: 'textPrimary', label: '正文文字色', desc: '主文字颜色（次级文字自动推算）' },
    ];
    for (const f of fields) {
      const row = el('div', 'ciyu-apple-row');
      const info = el('div', 'ciyu-toggle-text');
      info.append(
        el('span', 'ciyu-toggle-title', f.label),
        el('span', 'ciyu-toggle-desc', f.desc)
      );
      const controls = el('div', 'ciyu-color-picker-controls');
      const currentVal = normalizeHexColor(currentCustom[f.key], DEFAULT_CUSTOM_THEME[f.key]);

      const colorInput = el('input', 'ciyu-color-input');
      colorInput.type = 'color';
      colorInput.value = currentVal;
      colorInput.setAttribute('aria-label', `${f.label}取色器`);

      const hexInput = el('input', 'ciyu-input ciyu-hex-input');
      hexInput.type = 'text';
      hexInput.defaultValue = currentVal;
      hexInput.value = currentVal;
      hexInput.maxLength = 7;

      const commitColor = (nextHex: string) => {
        const safe = normalizeHexColor(nextHex, currentVal);
        if (safe === currentVal) return;
        callbacks.onCustomThemeChange?.({ ...currentCustom, [f.key]: safe });
      };

      colorInput.addEventListener('input', () => {
        hexInput.value = colorInput.value;
        updateAudit({ ...currentCustom, [f.key]: colorInput.value });
      });
      hexInput.addEventListener('input', () => {
        const value = hexInput.value.trim().replace(/^#/, '');
        updateAudit(/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
          ? { ...currentCustom, [f.key]: normalizeHexColor('#' + value, currentVal) } : currentCustom);
      });
      colorInput.addEventListener('change', () => {
        hexInput.value = colorInput.value;
        commitColor(colorInput.value);
      });
      hexInput.addEventListener('change', () => {
        const val = hexInput.value.trim();
        if (/^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(val)) {
          const normalized = normalizeHexColor(val.startsWith('#') ? val : `#${val}`, currentVal);
          hexInput.value = normalized;
          colorInput.value = normalized;
          commitColor(normalized);
        } else {
          hexInput.value = currentVal;
        }
      });

      controls.append(colorInput, hexInput);
      row.append(info, controls);
      themeRows.push(row);
    }

    const auditRow = el('div', 'ciyu-apple-row ciyu-contrast-audit-row');
    auditRow.setAttribute('role', 'status');
    const auditText = el('div', 'ciyu-toggle-text');
    const title = el('span', 'ciyu-toggle-title');
    const detail = el('span', 'ciyu-toggle-desc');
    auditText.append(title, detail);
    auditRow.appendChild(auditText);
    const updateAudit = (colors: CiyuCustomThemeColors) => {
      const audit = auditCustomThemeContrast(colors);
      auditRow.classList.toggle('ciyu-contrast-audit-row--warn', !audit.ok);
      title.textContent = audit.ok ? '正文与主按钮对比度通过' : '对比度偏低预警（不修改已保存配色）';
      detail.textContent = audit.ok
        ? `卡片正文 ${audit.textOnSurface.toFixed(1)}:1 · 主按钮 ${audit.buttonWorstCase.toFixed(1)}:1`
        : audit.warnings.join('；');
    };
    updateAudit(currentCustom);
    themeRows.push(auditRow);

    const resetRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const actionsHead = el('div', 'ciyu-slider-head');
    const actions = el('div', 'ciyu-theme-actions');

    const copyThemeBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '复制配色');
    copyThemeBtn.type = 'button';
    copyThemeBtn.addEventListener('click', () => {
      const payload = JSON.stringify(currentCustom);
      const done = () => showCiyuToast('已复制 4 色配色代码，可直接备份或分享', { tone: 'success' });
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(payload).then(done).catch(() => {
          showCiyuToast('复制失败，请手动复制配色代码', { tone: 'error' });
        });
      } else {
        done();
      }
    });

    const importForm = el('form', 'ciyu-endpoint-row');
    importForm.hidden = true;
    const importInput = el('input', 'ciyu-input');
    importInput.type = 'text';
    importInput.placeholder = '粘贴配色 JSON 或 4 个 #hex 色值…';
    const applyImportBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '应用');
    applyImportBtn.type = 'submit';
    importForm.append(importInput, applyImportBtn);
    importForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = importInput.value.trim();
      if (!raw) return;
      let parsed: Partial<CiyuCustomThemeColors> | null = null;
      try {
        const obj: unknown = JSON.parse(raw);
        if (obj && typeof obj === 'object') {
          const next: Partial<CiyuCustomThemeColors> = {};
          for (const [k, v] of Object.entries(obj)) {
            if (typeof v !== 'string') continue;
            if (k === 'accent') next.accent = v;
            else if (k === 'canvasBg') next.canvasBg = v;
            else if (k === 'surfaceBg') next.surfaceBg = v;
            else if (k === 'textPrimary') next.textPrimary = v;
          }
          if (Object.keys(next).length > 0) parsed = next;
        }
      } catch {
        const hexes = raw.match(/#[0-9a-fA-F]{3,6}\b/g);
        if (hexes && hexes.length >= 4) {
          parsed = {
            accent: hexes[0],
            canvasBg: hexes[1],
            surfaceBg: hexes[2],
            textPrimary: hexes[3],
          };
        }
      }
      if (!parsed) {
        showCiyuToast('未识别到有效配色代码，请粘贴 JSON 或 4 个 #hex 色值', { tone: 'warning' });
        return;
      }
      const next: CiyuCustomThemeColors = {
        accent: normalizeHexColor(parsed.accent, currentCustom.accent),
        canvasBg: normalizeHexColor(parsed.canvasBg, currentCustom.canvasBg),
        surfaceBg: normalizeHexColor(parsed.surfaceBg, currentCustom.surfaceBg),
        textPrimary: normalizeHexColor(parsed.textPrimary, currentCustom.textPrimary),
      };
      importForm.hidden = true;
      importInput.value = '';
      callbacks.onCustomThemeChange?.(next);
      showCiyuToast('已导入并应用自定义配色', { tone: 'success' });
    });

    const importToggleBtn = el('button', 'ciyu-mini-btn', '导入配色');
    importToggleBtn.type = 'button';
    importToggleBtn.addEventListener('click', () => {
      importForm.hidden = !importForm.hidden;
      if (!importForm.hidden) importInput.focus();
    });

    const resetCustomBtn = el('button', 'ciyu-mini-btn', '重置色值');
    resetCustomBtn.type = 'button';
    resetCustomBtn.addEventListener('click', () =>
      callbacks.onCustomThemeChange?.({ ...DEFAULT_CUSTOM_THEME })
    );
    const backSysBtn = el('button', 'ciyu-mini-btn', '切回默认');
    backSysBtn.type = 'button';
    backSysBtn.addEventListener('click', () => callbacks.onSelectColorTheme?.('system'));

    actions.append(copyThemeBtn, importToggleBtn, resetCustomBtn, backSysBtn);
    actionsHead.append(el('span', 'ciyu-toggle-desc', '分享与重置'), actions);
    resetRow.append(actionsHead, importForm);
    themeRows.push(resetRow);
  }

  appearancePane.appendChild(
    createAppleGroup(
      '主题配色',
      themeRows,
      '纯净 Apple 液态玻璃（浅白 / 深黑 / 自动）、跟随 Obsidian 原生主题与 4 色自由调色。'
    )
  );

  // iOS 27 Liquid Glass 与无障碍分组
  const glassActive =
    props.preferences.liquidGlass && !props.preferences.reducedTransparency;
  const glassOpacity =
    typeof props.preferences.glassOpacity === 'number'
      ? Math.max(10, Math.min(100, Math.round(props.preferences.glassOpacity)))
      : 42;

  const opacityRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
  if (!glassActive) opacityRow.classList.add('ciyu-slider-row--disabled');
  const opacityHead = el('div', 'ciyu-slider-head');
  const opacityLead = el('div', 'ciyu-apple-row-lead');
  opacityLead.append(
    createSquircleIcon('sliders', 'cyan'),
    (() => {
      const t = el('div', 'ciyu-toggle-text');
      t.append(
        el('span', 'ciyu-toggle-title', '玻璃不透明度'),
        el('span', 'ciyu-toggle-desc', 'iOS 27 水晶通透曲线，数值越低越晶莹透底')
      );
      return t;
    })()
  );
  const opacityValueBadge = el('span', 'ciyu-apple-value', `${glassOpacity}%`);
  opacityHead.append(opacityLead, opacityValueBadge);

  const opacitySliderWrap = el('div', 'ciyu-opacity-slider-wrap');
  const opacitySlider = el('input', 'ciyu-opacity-slider');
  opacitySlider.type = 'range';
  opacitySlider.min = '10';
  opacitySlider.max = '100';
  opacitySlider.step = '2';
  opacitySlider.defaultValue = String(glassOpacity);
  opacitySlider.value = String(glassOpacity);
  opacitySlider.disabled = !glassActive;
  opacitySlider.setAttribute('aria-label', '玻璃不透明度');
  const updateSliderFill = (pct: number) => {
    const ratio = Math.max(0, Math.min(100, ((pct - 10) / 90) * 100));
    applyCssProps(opacitySlider, { '--ciyu-slider-pct': `${ratio}%` });
  };
  updateSliderFill(glassOpacity);
  opacitySliderWrap.appendChild(opacitySlider);

  const applyLivePreview = (pct: number) => {
    opacityValueBadge.textContent = `${pct}%`;
    updateSliderFill(pct);
    const host = root.closest<HTMLElement>('.ciyu-ui');
    if (host && glassActive) {
      const glassPct = Math.max(10, Math.min(96, Math.round(pct * 0.62)));
      const elevatedPct = Math.max(16, Math.min(96, Math.round(pct * 0.78)));
      const readingPct = Math.max(14, Math.min(96, Math.round(pct * 0.74)));
      const stickyPct = Math.min(94, Math.max(46, Math.round(pct * 0.86)));
      const blurPx = Math.round(8 + ((100 - pct) / 90) * 6);
      const blurHeavyPx = Math.round(11 + ((100 - pct) / 90) * 7);
      applyCssProps(host, {
        '--ciyu-glass-bg': `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${glassPct}%, transparent)`,
        '--ciyu-glass-bg-elevated': `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${elevatedPct}%, transparent)`,
        '--ciyu-reading-bg': `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${readingPct}%, transparent)`,
        '--ciyu-sticky-bg': `color-mix(in srgb, var(--ciyu-reading-bg-solid) ${stickyPct}%, transparent)`,
        '--ciyu-glass-blur': `${blurPx}px`,
        '--ciyu-glass-blur-heavy': `${blurHeavyPx}px`,
      });
    }
  };

  opacitySlider.addEventListener('input', () => applyLivePreview(Number(opacitySlider.value)));
  opacitySlider.addEventListener('change', () =>
    callbacks.onGlassOpacityChange?.(Number(opacitySlider.value))
  );

  const quickRow = el('div', 'ciyu-opacity-presets-row');
  for (const p of [
    { label: '极透', val: 24 },
    { label: '清透', val: 42 },
    { label: '默认', val: 58 },
    { label: '柔和', val: 76 },
    { label: '实色', val: 94 },
  ]) {
    const qBtn = el(
      'button',
      glassOpacity === p.val ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      p.label
    );
    qBtn.type = 'button';
    qBtn.disabled = !glassActive;
    qBtn.addEventListener('click', () => {
      opacitySlider.value = String(p.val);
      updateSliderFill(p.val);
      applyLivePreview(p.val);
      callbacks.onGlassOpacityChange?.(p.val);
    });
    quickRow.appendChild(qBtn);
  }
  opacityRow.append(opacityHead, opacitySliderWrap, quickRow);

  const pmState = getProMotionState();
  const proMotionRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
  const pmLead = el('div', 'ciyu-apple-row-lead');
  pmLead.appendChild(createSquircleIcon('sparkles', 'green'));
  const pmText = el('div', 'ciyu-toggle-text');
  pmText.append(
    el('span', 'ciyu-toggle-title', '自适应 ProMotion 刷新率'),
    el('span', 'ciyu-toggle-desc', '自动探测屏幕 60Hz / 90Hz / 120Hz，动态调节弹簧时长与模糊预算，静止 0 消耗')
  );
  pmLead.appendChild(pmText);

  const pmRight = el('div', 'ciyu-toolbar-actions');
  const pmBadge = el(
    'span',
    pmState.tier === 'promotion'
      ? 'ciyu-badge ciyu-badge--ok'
      : pmState.tier === 'high'
        ? 'ciyu-badge ciyu-badge--accent'
        : 'ciyu-badge ciyu-badge--neutral',
    pmState.label
  );
  const pmReprobeBtn = el('button', 'ciyu-mini-btn', '重测');
  pmReprobeBtn.type = 'button';
  pmReprobeBtn.title = '重新采样当前显示器刷新率（跨屏或切换省电模式后可手动刷新）';
  pmReprobeBtn.addEventListener('click', () => {
    probeDisplayRefreshRate(true, (state) => {
      showCiyuToast(`当前屏幕刷新率：${state.label}`, { tone: 'success' });
    });
  });
  pmRight.append(pmBadge, pmReprobeBtn);
  proMotionRow.append(pmLead, pmRight);

  const serifRow = createToggleRow({
    title: '六级考卷英文字体（Times New Roman）',
    description: '全插件英文词头、例句、生词、归档与真题默认使用六级标准 Times New Roman（中文、音标与控件保持清晰黑体/等宽，零联网下载）',
    icon: 'book-open',
    tone: 'indigo',
    checked: props.preferences.englishSerif !== false,
    onChange: (next) => callbacks.onToggleEnglishSerif?.(next),
  });
  const serifSpecimen = el('div', 'ciyu-serif-specimen');
  serifSpecimen.append(
    el('span', 'ciyu-serif-specimen-en', 'Resilience · It has long been criticized as unclear.'),
    el('span', 'ciyu-serif-specimen-zh', '韧性 · 中文释义、音标与按钮保持系统黑体')
  );
  serifRow.querySelector('.ciyu-toggle-text')?.appendChild(serifSpecimen);

  appearancePane.appendChild(
    createAppleGroup(
      'Liquid Glass 材质',
      [
        createToggleRow({
          title: 'Liquid Glass 清透材质',
          description: '液态玻璃、磨砂透底与高光边缘',
          icon: 'sparkles',
          tone: 'cyan',
          checked: glassActive,
          onChange: (next) => callbacks.onToggleLiquidGlass?.(next),
        }),
        serifRow,
        opacityRow,
      ]
    )
  );

  // 高级视觉与无障碍（默认折叠，仅在用户开启无障碍覆写时自动展开）
  const hasCustomOpticalOverride =
    Boolean(props.preferences.reducedTransparency) ||
    Boolean(props.preferences.reducedMotion) ||
    (glassActive && !props.preferences.edgeRefraction);
  const shouldOpenAdvanced = advancedAppearanceExpanded || hasCustomOpticalOverride;

  const advDetails = el('details', 'ciyu-apple-disclosure');
  advDetails.open = shouldOpenAdvanced;
  advDetails.dataset.defaultOpen = String(shouldOpenAdvanced);

  const advSummary = el('summary', 'ciyu-surface ciyu-apple-disclosure-summary');
  const advLead = el('div', 'ciyu-apple-row-lead');
  advLead.append(
    createSquircleIcon('sliders', 'gray'),
    (() => {
      const t = el('div', 'ciyu-toggle-text');
      t.append(
        el('span', 'ciyu-toggle-title', '高级视觉与无障碍'),
        el('span', 'ciyu-toggle-desc', 'ProMotion 刷新率、边缘微折射、纯色模式与减少动态效果')
      );
      return t;
    })()
  );
  const advChevron = el('span', 'ciyu-apple-disclosure-chevron');
  advChevron.setAttribute('aria-hidden', 'true');
  advChevron.appendChild(createIcon('chevron-down', 'sm'));
  advSummary.append(advLead, advChevron);

  const advBody = el('div', 'ciyu-apple-disclosure-body');

  advBody.appendChild(
    createAppleGroup(
      '光学微调、刷新率与无障碍',
      [
        proMotionRow,
        createToggleRow({
          title: '边缘微折射效果',
          description: '在玻璃壳层边缘叠加低幅度光学折射',
          icon: 'layers',
          tone: 'blue',
          checked: props.preferences.edgeRefraction && glassActive,
          disabled: !glassActive,
          onChange: (next) => callbacks.onToggleEdgeRefraction?.(next),
        }),
        createToggleRow({
          title: '降低透明度（纯色模式）',
          description: '关闭半透明与折射，切换高对比纯色表面',
          icon: 'sliders',
          tone: 'gray',
          checked: props.preferences.reducedTransparency || !props.preferences.liquidGlass,
          onChange: (next) => callbacks.onToggleReducedTransparency?.(next),
        }),
        createToggleRow({
          title: '减少动态效果',
          description: '关闭弹簧滑移与微交互过渡，适配系统无障碍偏好',
          icon: 'refresh-cw',
          tone: 'blue',
          checked: props.preferences.reducedMotion,
          onChange: (next) => callbacks.onToggleReducedMotion?.(next),
        }),
      ]
    )
  );

  advDetails.addEventListener('toggle', () => {
    if (!isSearching()) {
      onAdvancedAppearanceExpandedChange(advDetails.open);
      advDetails.dataset.defaultOpen = String(advDetails.open);
    }
  });
  advDetails.append(advSummary, advBody);
  appearancePane.appendChild(advDetails);

  return { pane: appearancePane, proMotionBadgeEl: pmBadge };
}

/**
 * 分类 B：朗读与发音
 */
export function buildSpeechPane(
  props: SettingsViewProps,
  callbacks: SettingsViewCallbacks,
  registerCleanup?: (fn: () => void) => void
): HTMLElement {
  const speechPane = el('div', 'ciyu-apple-pane');
  speechPane.dataset.applePane = 'speech';
  speechPane.appendChild(el('h3', 'ciyu-apple-pane-title', '朗读与发音'));

  const speechEngine = props.speechEngine ?? 'human';
  const speechAccent = props.speechAccent ?? 'us';

  const engineRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
  const engineLead = el('div', 'ciyu-apple-row-lead');
  engineLead.append(
    createSquircleIcon('volume-2', 'pink'),
    (() => {
      const t = el('div', 'ciyu-toggle-text');
      t.append(
        el('span', 'ciyu-toggle-title', '发音来源'),
        el('span', 'ciyu-toggle-desc', speechEngine === 'human' ? '真人播音优先，离线回退' : '仅使用系统离线语音')
      );
      return t;
    })()
  );
  engineRow.append(
    engineLead,
    createAppleSegmented(
      [
        { id: 'human' as const, label: '真人优先' },
        { id: 'system' as const, label: '系统离线' },
      ],
      speechEngine,
      (id) => callbacks.onSpeechEngineChange?.(id),
      '朗读发音来源',
      registerCleanup
    )
  );

  const accentRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
  const accentLead = el('div', 'ciyu-apple-row-lead');
  accentLead.append(
    createSquircleIcon('headphones', 'pink'),
    (() => {
      const t = el('div', 'ciyu-toggle-text');
      t.append(
        el('span', 'ciyu-toggle-title', '英语口音'),
        el('span', 'ciyu-toggle-desc', '适用于单词与整句朗读')
      );
      return t;
    })()
  );
  accentRow.append(
    accentLead,
    createAppleSegmented(
      [
        { id: 'us' as const, label: '美音 US' },
        { id: 'uk' as const, label: '英音 UK' },
      ],
      speechAccent,
      (id) => callbacks.onSpeechAccentChange?.(id),
      '英语口音偏好',
      registerCleanup
    )
  );

  const autoSpeakRow = createToggleRow({
    title: '查词自动朗读',
    description: '查到英文单词或短语时自动播报一次发音（整句翻译保持静音）',
    icon: 'volume-2',
    tone: 'pink',
    checked: Boolean(props.autoSpeakOnLookup),
    onChange: (next) => callbacks.onAutoSpeakOnLookupChange?.(next),
  });

  const previewRow = el('div', 'ciyu-apple-row');
  previewRow.append(
    el('span', 'ciyu-toggle-title', '试听效果'),
    (() => {
      const btns = el('div', 'ciyu-theme-actions');
      const previewWordBtn = el('button', 'ciyu-mini-btn');
      previewWordBtn.type = 'button';
      previewWordBtn.append(createIcon('volume-2', 'sm'), el('span', undefined, 'resilience'));
      previewWordBtn.addEventListener('click', () => callbacks.onPreviewSpeech?.('resilience'));
      const previewSentBtn = el('button', 'ciyu-mini-btn');
      previewSentBtn.type = 'button';
      previewSentBtn.append(createIcon('volume-2', 'sm'), el('span', undefined, '英文整句'));
      previewSentBtn.addEventListener('click', () =>
        callbacks.onPreviewSpeech?.('They have helped boost the local economy.')
      );
      btns.append(previewWordBtn, previewSentBtn);
      return btns;
    })()
  );

  speechPane.appendChild(
    createAppleGroup(
      '英语真人发音',
      [engineRow, accentRow, autoSpeakRow, previewRow],
      '单词与短语优先使用有道真人录音并自动本地缓存，整句优先自然语音，离线自动优选系统原生自然音色。'
    )
  );

  if (props.nativeDictionaries) {
    const dictRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const dLead = el('div', 'ciyu-apple-row-lead');
    dLead.append(
      createSquircleIcon('book-open', 'green'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', 'macOS 桌面词典联动'),
          el('span', 'ciyu-toggle-desc', '可交给系统词典、有道桌面或 Easydict')
        );
        return t;
      })()
    );
    const link = el('a', 'ciyu-mini-btn', 'Easydict 发布页');
    link.href = 'https://github.com/tisfeng/Easydict/releases';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    dictRow.append(dLead, link);
    speechPane.appendChild(createAppleGroup('桌面词典', [dictRow]));
  }

  return speechPane;
}
