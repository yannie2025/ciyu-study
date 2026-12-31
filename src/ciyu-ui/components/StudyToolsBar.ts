import { showCiyuToast } from '../toast';
import { el, runAsync } from '../dom';
import { consumeEscapeEvent, hasBlockingOverlay, isImeComposing } from '../keyboard';
import { createIcon } from '../icons';
import { attachLiquidLens } from './LiquidSegmented';
import type {
  StudyDocFormat,
  StudyTypographyPresetId,
  StudyTypographySettings,
} from '../types';

export interface StudyTypographyPresetMeta {
  id: StudyTypographyPresetId;
  label: string;
  hint: string;
  termFont: string;
  bodyFont: string;
  termSize: number;
  bodySize: number;
  lineHeight: number;
}

export const UI_STUDY_TYPOGRAPHY_PRESETS: ReadonlyArray<StudyTypographyPresetMeta> = [
  {
    id: 'memory-editorial',
    label: '六级考卷',
    hint: '推荐 · Times New Roman 词头、中文清晰黑体',
    termFont: '"SF Pro Display", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    bodyFont: '"SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    termSize: 16,
    bodySize: 14,
    lineHeight: 1.65,
  },
  {
    id: 'apple-clean',
    label: '紧凑考卷',
    hint: '紧凑高密度行距，英文随六级考卷体',
    termFont: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    bodyFont: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    termSize: 15,
    bodySize: 13.5,
    lineHeight: 1.55,
  },
  {
    id: 'book-serif',
    label: '纸质真题',
    hint: 'Times New Roman + 宋体书刊排印',
    termFont: '"Times New Roman", Times, "Liberation Serif", "PingFang SC", "Microsoft YaHei", serif',
    bodyFont: '"Times New Roman", "Songti SC", "Noto Serif CJK SC", "SimSun", serif',
    termSize: 16.5,
    bodySize: 14,
    lineHeight: 1.72,
  },
  {
    id: 'mono-focus',
    label: '等宽拼写',
    hint: '等宽词头防看混字母',
    termFont: '"SF Mono", ui-monospace, Menlo, Consolas, monospace',
    bodyFont: '"SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif',
    termSize: 15.5,
    bodySize: 13.5,
    lineHeight: 1.62,
  },
];

export const DEFAULT_UI_TYPOGRAPHY: StudyTypographySettings = {
  preset: 'memory-editorial',
  termSize: 16,
  bodySize: 14,
  lineHeight: 1.65,
};

export function resolveUiTypography(raw?: StudyTypographySettings): StudyTypographySettings {
  const preset =
    UI_STUDY_TYPOGRAPHY_PRESETS.find((p) => p.id === raw?.preset) ??
    UI_STUDY_TYPOGRAPHY_PRESETS[0];
  return {
    preset: preset.id,
    termSize:
      typeof raw?.termSize === 'number' && Number.isFinite(raw.termSize)
        ? Math.max(13, Math.min(22, raw.termSize))
        : preset.termSize,
    bodySize:
      typeof raw?.bodySize === 'number' && Number.isFinite(raw.bodySize)
        ? Math.max(12, Math.min(18, raw.bodySize))
        : preset.bodySize,
    lineHeight:
      typeof raw?.lineHeight === 'number' && Number.isFinite(raw.lineHeight)
        ? Math.max(1.35, Math.min(2.0, raw.lineHeight))
        : preset.lineHeight,
  };
}

export function applyStudyTypographyVars(
  target: HTMLElement,
  raw?: StudyTypographySettings
): void {
  const t = resolveUiTypography(raw);
  const preset =
    UI_STUDY_TYPOGRAPHY_PRESETS.find((p) => p.id === t.preset) ??
    UI_STUDY_TYPOGRAPHY_PRESETS[0];
  target.dataset.studyPreset = preset.id;
  target.style.setProperty('--ciyu-study-term-font', preset.termFont);
  target.style.setProperty('--ciyu-study-body-font', preset.bodyFont);
  target.style.setProperty('--ciyu-study-term-size', `${t.termSize}px`);
  target.style.setProperty('--ciyu-study-body-size', `${t.bodySize}px`);
  target.style.setProperty('--ciyu-study-line-height', String(t.lineHeight));
}

export function buildTypographyPanel(
  current: StudyTypographySettings,
  onChange: (next: StudyTypographySettings) => void,
  registerCleanup?: (fn: () => void) => void
): HTMLElement {
  const panel = el('div', 'ciyu-surface ciyu-study-tool-drawer');

  const presetRow = el('div', 'ciyu-study-tool-row');
  const presetHead = el('div', 'ciyu-apple-subbar');
  presetHead.appendChild(el('span', 'ciyu-study-tool-label', '排版预设'));
  const resetBtn = el('button', 'ciyu-apple-text-btn', '恢复默认');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => onChange({ ...DEFAULT_UI_TYPOGRAPHY }));
  presetHead.appendChild(resetBtn);
  presetRow.appendChild(presetHead);

  const presetSeg = el('div', 'ciyu-apple-segmented ciyu-study-seg');
  presetSeg.setAttribute('role', 'radiogroup');
  const presetBtns: HTMLButtonElement[] = [];
  for (const p of UI_STUDY_TYPOGRAPHY_PRESETS) {
    const active = current.preset === p.id;
    const btn = el(
      'button',
      active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      p.label
    );
    btn.type = 'button';
    btn.title = p.hint;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(active));
    presetSeg.appendChild(btn);
    presetBtns.push(btn);
  }
  const activePresetIdx = Math.max(
    0,
    UI_STUDY_TYPOGRAPHY_PRESETS.findIndex((p) => p.id === current.preset)
  );
  const presetLens = attachLiquidLens({
    container: presetSeg,
    buttons: presetBtns,
    activeIndex: activePresetIdx,
    cacheKey: 'ciyu-study-typo-preset',
    onSelect: (idx) => {
      const p = UI_STUDY_TYPOGRAPHY_PRESETS[idx];
      if (!p) return;
      onChange({
        preset: p.id,
        termSize: p.termSize,
        bodySize: p.bodySize,
        lineHeight: p.lineHeight,
      });
    },
  });
  presetRow.appendChild(presetSeg);

  const sizeRow = el('div', 'ciyu-study-tool-row');
  sizeRow.appendChild(el('span', 'ciyu-study-tool-label', '字号微调'));
  const steppers = el('div', 'ciyu-study-tool-pills');

  const makeStepper = (
    label: string,
    val: number,
    min: number,
    max: number,
    step: number,
    apply: (v: number) => void
  ) => {
    const wrap = el('span', 'ciyu-study-stepper');
    const minus = el('button', 'ciyu-mini-btn', '−');
    minus.type = 'button';
    minus.disabled = val <= min;
    minus.addEventListener('click', () => apply(Math.max(min, Math.round((val - step) * 2) / 2)));

    const read = el('span', 'ciyu-study-stepper-val', `${label} ${val}px`);

    const plus = el('button', 'ciyu-mini-btn', '+');
    plus.type = 'button';
    plus.disabled = val >= max;
    plus.addEventListener('click', () => apply(Math.min(max, Math.round((val + step) * 2) / 2)));

    wrap.append(minus, read, plus);
    return wrap;
  };

  steppers.append(
    makeStepper('词头', current.termSize, 13, 22, 0.5, (v) =>
      onChange({ ...current, termSize: v })
    ),
    makeStepper('释义', current.bodySize, 12, 18, 0.5, (v) =>
      onChange({ ...current, bodySize: v })
    )
  );
  sizeRow.appendChild(steppers);

  const lhRow = el('div', 'ciyu-study-tool-row');
  lhRow.appendChild(el('span', 'ciyu-study-tool-label', '行距密度'));
  const lhOpts = [
    { label: '紧凑', value: 1.45 },
    { label: '舒适', value: 1.65 },
    { label: '宽松', value: 1.85 },
  ];
  const lhSeg = el('div', 'ciyu-apple-segmented ciyu-study-seg');
  lhSeg.setAttribute('role', 'radiogroup');
  const lhBtns: HTMLButtonElement[] = [];
  let activeLhIdx = 1;
  lhOpts.forEach((opt, idx) => {
    const active = Math.abs(current.lineHeight - opt.value) < 0.08;
    if (active) activeLhIdx = idx;
    const btn = el(
      'button',
      active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      opt.label
    );
    btn.type = 'button';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(active));
    lhSeg.appendChild(btn);
    lhBtns.push(btn);
  });
  const lhLens = attachLiquidLens({
    container: lhSeg,
    buttons: lhBtns,
    activeIndex: activeLhIdx,
    cacheKey: 'ciyu-study-typo-lh',
    onSelect: (idx) => {
      const opt = lhOpts[idx];
      if (opt) onChange({ ...current, lineHeight: opt.value });
    },
  });
  registerCleanup?.(() => {
    presetLens.destroy?.();
    lhLens.destroy?.();
  });
  lhRow.appendChild(lhSeg);

  panel.append(presetRow, sizeRow, lhRow);
  return panel;
}

// The plugin lifecycle owns the task. Drawers are short-lived subscribers.
interface ExportChannel {
  task: { format: StudyDocFormat; controller: AbortController } | null;
  imports: number;
  subscribers: Set<() => void>;
}
const exportChannels = new WeakMap<object, Map<string, ExportChannel>>();
function exportChannel(owner: object, scope: string): ExportChannel {
  let channels = exportChannels.get(owner);
  if (!channels) exportChannels.set(owner, channels = new Map());
  let channel = channels.get(scope);
  if (!channel) channels.set(scope, channel = { task: null, imports: 0, subscribers: new Set() });
  return channel;
}

export function buildDocExchangePanel(options: {
  owner: object;
  scope: 'vocabulary' | 'archive';
  onCleanup: (dispose: () => void) => void;
  onClose: () => void;
  scopeLabel: string;
  hasRecords: boolean;
  onExport?: (format: StudyDocFormat, signal?: AbortSignal) => void | Promise<void>;
  onImport?: (fileName: string, bytes: Uint8Array) => void | Promise<void>;
}): HTMLElement {
  const panel = el('div', 'ciyu-surface ciyu-study-tool-drawer');
  panel.tabIndex = -1;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', '文档互导');

  const exportRow = el('div', 'ciyu-study-tool-row');
  const close = el('button', 'ciyu-apple-text-action', '收起');
  close.type = 'button';
  close.setAttribute('aria-label', '收起文档互导');
  close.addEventListener('click', () => {
    if (!close.disabled) options.onClose();
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented ||
      isImeComposing(e) || hasBlockingOverlay(panel.ownerDocument)) return;
    consumeEscapeEvent(e);
    if (!close.disabled) options.onClose();
  });
  exportRow.append(el('span', 'ciyu-study-tool-label', `一键导出${options.scopeLabel}`), close);
  const exportPills = el('div', 'ciyu-study-tool-pills');
  const formats: Array<{ id: StudyDocFormat; label: string; tip: string }> = [
    { id: 'pdf', label: 'PDF 文档', tip: '按当前字体排版生成高清 A4 PDF（存入 词屿/导出/）' },
    { id: 'docx', label: 'Word (.docx)', tip: '导出标准 Word 文档，可直接编辑打印' },
    { id: 'ppt-images', label: 'PPT 照片集', tip: '生成 16:9 高清卡片照片（.png）+ 相册索引' },
    { id: 'pptx', label: 'PPTX 演示稿', tip: '同时导出标准 .pptx 与 16:9 照片集' },
  ];
  const channel = exportChannel(options.owner, options.scope);
  const publish = () => channel.subscribers.forEach(sync => sync());
  const cancel = el('button', 'ciyu-mini-btn', '取消导出');
  cancel.type = 'button';
  cancel.hidden = true;
  cancel.addEventListener('click', () => {
    channel.task?.controller.abort();
    publish();
  });
  const exportBtns: Array<{ id: StudyDocFormat; label: string; btn: HTMLButtonElement }> = [];
  const syncExportButtons = () => {
    const exportingFormat = channel.task?.format ?? null;
    const busy = Boolean(channel.task || channel.imports);
    // 按钮被禁用或隐藏时浏览器会把焦点退回正文，任务结束后 Esc 就找不到抽屉了。
    const focused = panel.ownerDocument.activeElement;
    const cancelUnavailable = !channel.task || channel.task.controller.signal.aborted;
    if ((focused === cancel && cancelUnavailable) || (busy && focused === close) ||
      (channel.task && exportBtns.some(item => item.btn === focused))) {
      panel.focus({ preventScroll: true });
    }
    panel.setAttribute('aria-busy', String(busy));
    close.disabled = busy;
    cancel.hidden = !channel.task;
    cancel.disabled = Boolean(channel.task?.controller.signal.aborted);
    for (const item of exportBtns) {
      const isThisBusy = exportingFormat === item.id;
      item.btn.disabled = !options.hasRecords || exportingFormat !== null;
      item.btn.setAttribute('aria-busy', String(isThisBusy));
      item.btn.textContent = isThisBusy ? '导出中…' : item.label;
    }
  };
  for (const f of formats) {
    const btn = el('button', 'ciyu-mini-btn', f.label);
    btn.type = 'button';
    btn.title = f.tip;
    btn.disabled = !options.hasRecords;
    btn.addEventListener(
      'click',
      runAsync(async () => {
        if (channel.task || !options.onExport) return;
        const controller = new AbortController();
        channel.task = { format: f.id, controller };
        try {
          publish();
          await options.onExport(f.id, controller.signal);
        } catch (error) {
          // Direct consumers may not use the plugin's safeUi wrapper.
          const failure = error as { name?: string; retainedPaths?: string[]; message?: string } | null;
          if (failure?.name !== 'AbortError' || failure.retainedPaths?.length) {
            showCiyuToast(failure?.message || '导出失败，请重试。', { tone: 'error' });
          }
        } finally {
          channel.task = null;
          publish();
        }
      })
    );
    exportBtns.push({ id: f.id, label: f.label, btn });
    exportPills.appendChild(btn);
  }
  channel.subscribers.add(syncExportButtons);
  options.onCleanup(() => channel.subscribers.delete(syncExportButtons));
  syncExportButtons();
  exportPills.appendChild(cancel);

  const importRow = el('div', 'ciyu-study-tool-row');
  importRow.appendChild(el('span', 'ciyu-study-tool-label', `一键导入${options.scopeLabel}`));
  const importPills = el('div', 'ciyu-study-tool-pills');

  const fileInput = el('input');
  fileInput.type = 'file';
  fileInput.accept = '.pdf,.docx,.pptx,.txt,.md,.csv,.tsv';
  fileInput.hidden = true;
  fileInput.addEventListener('change', runAsync(async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    channel.imports++;
    try {
      publish();
      const buf = await file.arrayBuffer();
      await options.onImport?.(file.name, new Uint8Array(buf));
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== 'AbortError') {
        showCiyuToast('无法导入「' + file.name + '」，请确认文件已下载且可读取后重试。', { tone: 'error' });
      }
    } finally {
      channel.imports--;
      publish();
    }
  }));

  const importBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
  importBtn.type = 'button';
  importBtn.title = '支持 PDF / Word (.docx) / PPT (.pptx，含内嵌图片转照片) / TXT / MD';
  importBtn.append(
    createIcon('upload', 'sm'),
    el('span', undefined, '选择 PDF / Word / PPT 导入')
  );
  importBtn.addEventListener('click', () => fileInput.click());

  const hint = el(
    'span',
    'ciyu-toggle-desc',
    '支持 PDF、Word(.docx)、PPT(.pptx 自动转照片提取)；缺失释义自动离线补全。'
  );
  importPills.append(importBtn, fileInput);
  importRow.append(importPills);

  panel.append(exportRow, exportPills, importRow, hint);
  return panel;
}
