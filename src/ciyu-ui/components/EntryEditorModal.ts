import { el, runAsync } from '../dom';
import { disposeGlassPreferences } from '../glass';
import { createIcon } from '../icons';
import { consumeEscapeEvent, isImeComposing, resolveTargetDocument } from '../keyboard';
import type {
  EntryEditorFieldValues,
  EntryEditorModalCallbacks,
  EntryEditorModalProps,
  UIComponentHandle,
} from '../types';

/**
 * 词条完整编辑 / 手动添加生词弹窗（重绘版 · Apple System Settings 分组表单）
 */
export function createEntryEditorModal(
  initialProps: EntryEditorModalProps,
  callbacks: EntryEditorModalCallbacks = {}
): UIComponentHandle<EntryEditorModalProps> {
  let props = initialProps;
  let draft: EntryEditorFieldValues = { ...initialProps.values };
  let initialSnapshot: EntryEditorFieldValues = { ...initialProps.values };
  let localError = '';
  let confirmingDiscard = false;
  let lastEdited: keyof EntryEditorFieldValues = 'term';
  let wasOpen = false;
  let lastTriggerEl: HTMLElement | null = null;

  const hasUnsavedChanges = (): boolean =>
    (Object.keys(draft) as Array<keyof EntryEditorFieldValues>).some(
      (k) => String(draft[k] ?? '') !== String(initialSnapshot[k] ?? '')
    );

  const submitDraft = runAsync(async () => {
    if (props.busy) return;
    if (!draft.term.trim() || !draft.translation.trim()) {
      localError = '请填写原词和中文释义。';
      render();
      focusField(draft.term.trim() ? 'translation' : 'term');
      return;
    }
    localError = '';
    confirmingDiscard = false;
    try {
      await callbacks.onSave?.({ ...draft });
    } catch (err) {
      localError = (err as Error)?.message || '保存失败，请重试。';
      render('retry');
    }
  });

  const backdrop = el('div', 'ciyu-ui ciyu-modal-backdrop');
  backdrop.hidden = !props.open;

  const dialog = el('div', 'ciyu-modal-dialog ciyu-entry-editor-dialog');
  dialog.tabIndex = -1;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const titleId = `ciyu-entry-modal-title-${Math.random().toString(36).slice(2, 8)}`;
  dialog.setAttribute('aria-labelledby', titleId);
  backdrop.appendChild(dialog);

  function focusField(key: keyof EntryEditorFieldValues): void {
    const field = dialog.querySelector<HTMLElement>(`[data-entry-field="${key}"]`);
    const group = field?.closest('details');
    if (group) group.open = true;
    field?.focus({ preventScroll: true });
    field?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }

  function continueEditing(): void {
    confirmingDiscard = false;
    render();
    focusField(lastEdited);
  }

  function closeModal(force = false): void {
    if (props.busy) return;
    if (!force && hasUnsavedChanges()) {
      if (!confirmingDiscard) {
        confirmingDiscard = true;
        render();
      }
      return;
    }
    confirmingDiscard = false;
    callbacks.onClose?.();
  }

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closeModal(false);
  });
  // 让输入法先处理 Esc，避免继续冒泡使 Obsidian 把焦点移回正文。
  dialog.addEventListener('keydown', (e) => {
    if (props.open && e.key === 'Escape' && isImeComposing(e)) e.stopPropagation();
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (!props.open || isImeComposing(e)) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void submitDraft();
      return;
    }
    if (e.key === 'Escape') {
      consumeEscapeEvent(e);
      if (confirmingDiscard) {
        continueEditing();
        return;
      }
      closeModal(false);
    }
  };
  let boundDoc = resolveTargetDocument(backdrop);
  // 仅在弹窗缩小时露出正在输入的字段。放大或手动滚动时保留阅读位置。
  function watchDialogSize() {
    const Observer = boundDoc.defaultView?.ResizeObserver;
    if (!Observer) return;
    let last: DOMRectReadOnly | undefined;
    const observer = new Observer(([{ contentRect: size }]) => {
      const prev = last;
      last = size;
      if (!props.open || !prev || (size.height >= prev.height && size.width >= prev.width)) return;
      const field = boundDoc.activeElement;
      if (field?.hasAttribute('data-entry-field') && dialog.contains(field)) {
        field.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      }
    });
    observer.observe(dialog);
    return observer;
  }
  let resize = watchDialogSize();
  const syncDocListener = () => {
    const nextDoc = resolveTargetDocument(backdrop);
    if (nextDoc !== boundDoc) {
      boundDoc.removeEventListener('keydown', onKeyDown, true);
      resize?.disconnect();
      boundDoc = nextDoc;
      resize = watchDialogSize();
      boundDoc.addEventListener('keydown', onKeyDown, true);
    }
  };
  boundDoc.addEventListener('keydown', onKeyDown, true);

  function makeField<K extends keyof EntryEditorFieldValues>(
    key: K,
    labelText: string,
    opts: {
      multiline?: boolean;
      rows?: number;
      placeholder?: string;
      required?: boolean;
      maxLength?: number;
    } = {}
  ): HTMLElement {
    const wrap = el('label', 'ciyu-field');
    wrap.appendChild(
      el('span', 'ciyu-field-label', opts.required ? `${labelText} *` : labelText)
    );
    if (opts.multiline) {
      const area = el('textarea', 'ciyu-textarea');
      area.rows = opts.rows ?? 2;
      area.maxLength = opts.maxLength ?? 2000;
      if (opts.placeholder) area.placeholder = opts.placeholder;
      area.value = draft[key] ?? '';
      area.disabled = Boolean(props.busy);
      area.dataset.entryField = key;
      area.addEventListener('input', () => {
        lastEdited = key;
        draft[key] = area.value;
      });
      wrap.appendChild(area);
    } else {
      const input = el('input', 'ciyu-input');
      input.type = 'text';
      input.maxLength = opts.maxLength ?? 1000;
      if (opts.placeholder) input.placeholder = opts.placeholder;
      if (opts.required) input.required = true;
      input.value = draft[key] ?? '';
      input.disabled = Boolean(props.busy);
      input.dataset.entryField = key;
      input.addEventListener('input', () => {
        lastEdited = key;
        draft[key] = input.value;
      });
      wrap.appendChild(input);
    }
    return wrap;
  }

  function render(focus?: 'retry'): void {
    backdrop.hidden = !props.open;
    if (!props.open) {
      if (wasOpen && lastTriggerEl?.isConnected) lastTriggerEl.focus();
      wasOpen = false;
      return;
    }
    if (!wasOpen) {
      lastTriggerEl = (backdrop.ownerDocument ?? document).activeElement as HTMLElement | null;
      lastEdited = 'term';
      draft = { ...props.values };
      initialSnapshot = { ...props.values };
      localError = '';
      confirmingDiscard = false;
    }

    dialog.replaceChildren();

    const header = el('header', 'ciyu-modal-header');
    const titleRow = el('div', 'ciyu-modal-title-row');
    const titleGroup = el('div', 'ciyu-paper-info');
    const iconBadge = el('span', 'ciyu-pack-icon ciyu-pack-icon--accent');
    iconBadge.appendChild(createIcon('pencil', 'sm'));
    const titleEl = el('h3', 'ciyu-modal-title', props.title);
    titleEl.id = titleId;
    titleGroup.append(iconBadge, titleEl);

    const closeBtn = el('button', 'ciyu-icon-btn');
    closeBtn.type = 'button';
    closeBtn.disabled = Boolean(props.busy);
    closeBtn.setAttribute('aria-label', '关闭编辑弹窗');
    closeBtn.appendChild(createIcon('x', 'sm'));
    closeBtn.addEventListener('click', () => closeModal(false));

    titleRow.append(titleGroup, closeBtn);
    header.appendChild(titleRow);
    dialog.appendChild(header);

    const form = el('form', 'ciyu-entry-editor-form');
    const body = el('div', 'ciyu-modal-body');

    if (confirmingDiscard) {
      const discardBar = el('div', 'ciyu-confirm-bar');
      discardBar.setAttribute('role', 'alertdialog');
      discardBar.appendChild(el('span', undefined, '当前词条有未保存的修改，确认放弃吗？'));
      const dActs = el('div', 'ciyu-form-actions');
      const keepBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '继续编辑');
      keepBtn.type = 'button';
      keepBtn.addEventListener('click', continueEditing);
      const dropBtn = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', '放弃更改');
      dropBtn.type = 'button';
      dropBtn.addEventListener('click', () => closeModal(true));
      dActs.append(keepBtn, dropBtn);
      discardBar.appendChild(dActs);
      body.appendChild(discardBar);
    }

    // 分组 1：核心词义（默认常驻，首屏直达必填项）
    const coreGroup = el('section', 'ciyu-surface ciyu-inset-group');
    coreGroup.appendChild(el('span', 'ciyu-section-label', '核心词义'));
    const twoCol = el('div', 'ciyu-form-two-col');
    twoCol.append(
      makeField('term', '原词 / 短语', {
        required: true,
        placeholder: '例如 resilience',
        maxLength: 1000,
      }),
      makeField('pronunciation', '音标', { placeholder: '/rɪˈzɪliəns/' })
    );
    const posRow = el('div', 'ciyu-form-two-col');
    posRow.append(
      makeField('partOfSpeech', '词性', { placeholder: 'n. / v. / adj.' }),
      makeField('forms', '词形变化', { placeholder: '复数、过去式等（每行或分号分隔）' })
    );
    coreGroup.append(
      twoCol,
      posRow,
      makeField('translation', '中文释义', {
        multiline: true,
        rows: 2,
        required: true,
        placeholder: '填写核心中文释义',
      })
    );
    body.appendChild(coreGroup);

    // 分组 2：补充义、搭配与词源拓展（有内容默认展开，空白时默认折叠减负）
    const hasLexContent = Boolean(
      (draft.otherMeanings || '').trim() ||
        (draft.countability || '').trim() ||
        (draft.phrases || '').trim() ||
        (draft.derivatives || '').trim() ||
        (draft.roots || '').trim()
    );
    const lexDetails = el('details', 'ciyu-surface ciyu-editor-fold');
    lexDetails.open = hasLexContent;
    lexDetails.appendChild(
      el('summary', 'ciyu-editor-fold-summary', '搭配、词根、可数性与补充义（选填）')
    );
    const lexBody = el('div', 'ciyu-inset-group ciyu-editor-fold-body');
    lexBody.append(
      makeField('otherMeanings', '其他常用义', {
        multiline: true,
        rows: 2,
        placeholder: '每行一条补充释义（可选）',
        maxLength: 6011,
      }),
      makeField('countability', '可数性（cn / un）', {
        multiline: true,
        rows: 2,
        placeholder: '每行一条，例如 un · 经验（抽象总称）或 cn · 经历（具体某次）',
        maxLength: 6011,
      }),
      makeField('phrases', '常用搭配', {
        multiline: true,
        rows: 2,
        placeholder: '每行一条，例如 build resilience — 增强韧性',
        maxLength: 6011,
      }),
      makeField('derivatives', '派生词', {
        multiline: true,
        rows: 2,
        placeholder: '每行一条，例如 resilient — 有韧性的',
        maxLength: 6011,
      }),
      makeField('roots', '词根词缀', {
        multiline: true,
        rows: 2,
        placeholder: '例如 re-（回）+ salire（跳）',
        maxLength: 6011,
      })
    );
    lexDetails.appendChild(lexBody);
    body.appendChild(lexDetails);

    // 分组 3：例句、来源与个人备注（有内容默认展开，空白时默认折叠）
    const hasCtxContent = Boolean(
      (draft.examples || '').trim() || (draft.context || '').trim() || (draft.note || '').trim()
    );
    const ctxDetails = el('details', 'ciyu-surface ciyu-editor-fold');
    ctxDetails.open = hasCtxContent;
    ctxDetails.appendChild(el('summary', 'ciyu-editor-fold-summary', '双语例句、来源原句与备注（选填）'));
    const ctxBody = el('div', 'ciyu-inset-group ciyu-editor-fold-body');
    ctxBody.append(
      makeField('examples', '双语例句', {
        multiline: true,
        rows: 2,
        placeholder: '英文例句 — 中文译文（每行一条）',
        maxLength: 6011,
      }),
      makeField('context', '来源原句', {
        multiline: true,
        rows: 2,
        placeholder: '摘自真题或阅读笔记的原句（可用于挖空复习）',
      }),
      makeField('note', '个人助记 / 备注', {
        multiline: true,
        rows: 2,
        placeholder: '记录易混辨析或记忆线索',
      })
    );
    ctxDetails.appendChild(ctxBody);
    body.appendChild(ctxDetails);

    const errText = localError || props.errorMessage;
    if (errText) {
      const errBanner = el('div', 'ciyu-banner ciyu-banner--error');
      errBanner.setAttribute('role', 'alert');
      errBanner.append(createIcon('alert-circle', 'sm'), el('span', undefined, errText));
      body.appendChild(errBanner);
      if (localError) form.addEventListener('input', () => {
        localError = '';
        errBanner.remove();
      }, { once: true });
    }

    const footer = el('footer', 'ciyu-modal-footer');
    footer.appendChild(
      el('span', 'ciyu-toggle-desc', '带 * 为必填项 · ⌘↵ / Ctrl+↵ 快捷保存 · Esc 取消')
    );
    const actions = el('div', 'ciyu-toolbar-actions');
    const cancelBtn = el('button', 'ciyu-btn ciyu-btn--secondary ciyu-btn--sm', '取消');
    cancelBtn.type = 'button';
    cancelBtn.disabled = Boolean(props.busy);
    cancelBtn.addEventListener('click', () => closeModal(false));

    const saveBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    saveBtn.type = 'submit';
    saveBtn.disabled = Boolean(props.busy);
    saveBtn.append(
      createIcon('check', 'sm'),
      el('span', undefined, props.busy ? '正在保存…' : '保存词条')
    );

    actions.append(cancelBtn, saveBtn);
    footer.appendChild(actions);

    form.append(body, footer);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void submitDraft();
    });

    dialog.appendChild(form);

    if (!wasOpen) {
      wasOpen = true;
      queueMicrotask(() => focusField('term'));
    } else if (props.busy) {
      dialog.focus({ preventScroll: true });
    } else if (confirmingDiscard) {
      dialog.querySelector<HTMLButtonElement>('[role="alertdialog"] button')?.focus();
    } else if (focus === 'retry') {
      // 重建表单会移除原保存按钮。失败时露出错误，并让用户能直接按回车重试。
      body.scrollTop = body.scrollHeight;
      saveBtn.focus({ preventScroll: true });
    }
  }

  render();

  return {
    element: backdrop,
    update(nextProps) {
      syncDocListener();
      const reopening = !props.open && nextProps.open;
      props = nextProps;
      if (reopening) {
        draft = { ...nextProps.values };
        initialSnapshot = { ...nextProps.values };
        localError = '';
        confirmingDiscard = false;
      }
      render();
    },
    destroy() {
      resize?.disconnect();
      boundDoc.removeEventListener('keydown', onKeyDown, true);
      disposeGlassPreferences(backdrop);
      backdrop.remove();
    },
  };
}
