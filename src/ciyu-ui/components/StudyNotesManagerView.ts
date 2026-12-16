import { el, applyCssProps, runAsync } from '../dom';
import { createIcon } from '../icons';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import type {
  StudyNotesManagerCallbacks,
  StudyNotesManagerProps,
  UIComponentHandle,
} from '../types';

/**
 * 词屿笔记管理组件（Apple System Settings Inset Grouped 风格）
 * 极简单行副顶栏 + 「新建」轻胶囊 + 「•••」UIMenu（撤销 / 清空回收站），删除均安全移入词屿回收站。
 */
export function createStudyNotesManagerView(
  initialProps: StudyNotesManagerProps,
  callbacks: StudyNotesManagerCallbacks = {}
): UIComponentHandle<StudyNotesManagerProps> {
  let props = initialProps;
  let creating = false;
  let submittingCreate = false;
  let draftName = '';
  let createError = '';
  let confirmingPath: string | null = null;
  let confirmingEmptyTrash = false;
  let emptyingTrash = false;

  const notesPropsSig = (p: StudyNotesManagerProps): string =>
    `${p.trashCount ?? 0}|${p.canUndo ? 1 : 0}|${p.undoHint ?? ''}|${p.notes
      .map((n) => `${n.path}:${n.basename}:${n.group}`)
      .join(';')}`;
  let lastNotesSig = notesPropsSig(props);

  const root = el('section', 'ciyu-surface ciyu-inset-group ciyu-notes-manager-card');

  function render(): void {
    root.replaceChildren();

    const trashCount = Math.max(0, props.trashCount ?? 0);
    const head = el('div', 'ciyu-apple-subbar');
    const leftMeta = el('div', 'ciyu-apple-subbar-left');
    leftMeta.append(
      el('strong', 'ciyu-session-title', '词屿笔记'),
      el('span', 'ciyu-apple-subbar-dot', '·'),
      el('span', 'ciyu-apple-subbar-meta', `${props.notes.length} 篇`)
    );

    const tools = el('div', 'ciyu-apple-subbar-right');

    const newBtn = el(
      'button',
      creating ? 'ciyu-apple-wide-pill' : 'ciyu-apple-bank-cta'
    );
    newBtn.type = 'button';
    newBtn.setAttribute('aria-expanded', String(creating));
    newBtn.append(
      createIcon(creating ? 'x' : 'plus', 'sm'),
      el('span', undefined, creating ? '收起' : '新建笔记')
    );
    newBtn.addEventListener('click', () => {
      creating = !creating;
      if (creating) confirmingEmptyTrash = false;
      createError = '';
      render();
    });

    const moreBtn = el('button', 'ciyu-apple-circle-btn');
    moreBtn.type = 'button';
    moreBtn.title = '更多笔记操作（撤销 · 回收站）';
    moreBtn.setAttribute('aria-label', '更多笔记操作');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.appendChild(createIcon('more-horizontal', 'sm'));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const items: AppleMenuItem[] = [
        {
          label: '撤销最近一次操作',
          subtitle: props.canUndo
            ? (props.undoHint ?? '恢复上次笔记写入、新建或删除')
            : '当前会话暂无可撤销记录',
          icon: 'undo-2',
          disabled: !props.canUndo,
          onSelect: () => callbacks.onUndoLastAction?.(),
        },
      ];
      if (callbacks.onEmptyTrash) {
        items.push({ type: 'separator' });
        items.push({
          label: trashCount > 0 ? `清空词屿回收站 (${trashCount})` : '词屿回收站已空',
          subtitle:
            trashCount > 0
              ? '彻底删除「词屿/回收站」内的已移除笔记'
              : '删除笔记时会先移入词屿回收站以便恢复',
          icon: 'trash-2',
          destructive: trashCount > 0,
          disabled: trashCount === 0 || emptyingTrash,
          onSelect: () => {
            confirmingEmptyTrash = true;
            creating = false;
            render();
          },
        });
      }
      toggleAppleMenu(moreBtn, items, { align: 'right', minWidth: 232 });
    });

    tools.append(newBtn, moreBtn);
    head.append(leftMeta, tools);
    root.appendChild(head);

    if (confirmingEmptyTrash && trashCount > 0) {
      const warnBar = el('div', 'ciyu-confirm-bar');
      warnBar.appendChild(
        el(
          'span',
          'ciyu-confirm-text',
          `确认彻底清空「词屿/回收站」中的 ${trashCount} 个文件？此操作不可撤销。`
        )
      );
      const barActions = el('div', 'ciyu-toolbar-actions');
      const cancelBtn = el('button', 'ciyu-mini-btn', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        confirmingEmptyTrash = false;
        render();
      });
      const okBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--danger', '确认清空');
      okBtn.type = 'button';
      okBtn.disabled = emptyingTrash;
      okBtn.addEventListener('click', runAsync(async () => {
        emptyingTrash = true;
        render();
        try {
          await callbacks.onEmptyTrash?.();
        } finally {
          emptyingTrash = false;
          confirmingEmptyTrash = false;
          render();
        }
      }));
      barActions.append(cancelBtn, okBtn);
      warnBar.appendChild(barActions);
      root.appendChild(warnBar);
    }

    if (creating) {
      const form = el('form', 'ciyu-inline-create-bar');
      const input = el('input', 'ciyu-input');
      input.type = 'text';
      input.maxLength = 120;
      input.placeholder = '输入笔记名称…';
      input.title = '自动保存至 词屿/笔记/';
      input.value = draftName;
      input.addEventListener('input', () => {
        draftName = input.value;
        if (createError) createError = '';
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          creating = false;
          createError = '';
          render();
        }
      });

      const submitBtn = el(
        'button',
        'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
        submittingCreate ? '创建中…' : '创建'
      );
      submitBtn.type = 'submit';
      submitBtn.disabled = submittingCreate;

      form.append(input, submitBtn);
      form.addEventListener('submit', runAsync(async (e) => {
        e.preventDefault();
        if (submittingCreate) return;
        const trimmed = draftName.trim();
        if (!trimmed) {
          createError = '请输入有效的笔记名称。';
          render();
          return;
        }
        submittingCreate = true;
        submitBtn.disabled = true;
        submitBtn.textContent = '创建中…';
        try {
          await callbacks.onCreateNote?.(trimmed);
          draftName = '';
          createError = '';
          creating = false;
        } catch (err) {
          createError = (err as Error)?.message || '创建失败，请检查名称。';
        } finally {
          submittingCreate = false;
          render();
        }
      }));
      root.appendChild(form);

      if (createError) {
        const errEl = el('span', 'ciyu-toggle-desc', createError);
        applyCssProps(errEl, { 'color': 'var(--ciyu-danger)' });
        root.appendChild(errEl);
      }

      queueMicrotask(() => input.focus());
    }

    if (props.notes.length === 0) {
      root.appendChild(
        el(
          'p',
          'ciyu-toggle-desc',
          '暂无词屿新建笔记。点击右上角「新建笔记」或在查词结果中点击「保存到今日」即可生成。'
        )
      );
      return;
    }

    const list = el('ul', 'ciyu-inset-list');
    for (const note of props.notes) {
      const row = el('li', 'ciyu-inset-row');
      const isConfirming = confirmingPath === note.path;

      const openRowBtn = el('button', 'ciyu-note-row-trigger');
      openRowBtn.type = 'button';
      openRowBtn.title = `打开 ${note.path}`;
      openRowBtn.append(
        createIcon(note.group === 'archive' ? 'calendar-days' : 'file-text', 'sm'),
        el('span', 'ciyu-note-row-title', note.basename),
        el(
          'span',
          'ciyu-badge ciyu-badge--neutral',
          note.group === 'archive' ? '归档' : '笔记'
        )
      );
      openRowBtn.addEventListener('click', () => callbacks.onOpenNote?.(note.path));

      const right = el('div', 'ciyu-toolbar-actions');
      if (isConfirming) {
        const cancelBtn = el('button', 'ciyu-mini-btn', '取消');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => {
          confirmingPath = null;
          render();
        });
        const confirmTrashBtn = el(
          'button',
          'ciyu-btn ciyu-btn--danger ciyu-btn--sm',
          '移到回收站'
        );
        confirmTrashBtn.type = 'button';
        confirmTrashBtn.addEventListener('click', () => {
          confirmingPath = null;
          callbacks.onTrashNote?.(note);
        });
        right.append(cancelBtn, confirmTrashBtn);
      } else {
        const delIconBtn = el('button', 'ciyu-icon-btn ciyu-icon-btn--danger-hover');
        delIconBtn.type = 'button';
        delIconBtn.title = '移入词屿回收站（可撤销）';
        delIconBtn.setAttribute('aria-label', `删除 ${note.basename}`);
        delIconBtn.appendChild(createIcon('trash-2', 'sm'));
        delIconBtn.addEventListener('click', () => {
          confirmingPath = note.path;
          render();
        });
        right.appendChild(delIconBtn);
      }

      row.append(openRowBtn, right);
      list.appendChild(row);
    }
    root.appendChild(list);
  }

  render();

  return {
    element: root,
    update(nextProps) {
      const nextSig = notesPropsSig(nextProps);
      props = nextProps;
      if (nextSig === lastNotesSig) return;
      lastNotesSig = nextSig;
      // 正在输入新笔记名或等待确认时，避免后台同步瞬间重置输入框失焦
      if (creating && !submittingCreate) return;
      render();
    },
    destroy() {
      root.remove();
    },
  };
}
