import { el } from '../dom';
import { createIcon } from '../icons';
import type {
  NounCountabilityState,
  ResultCardCallbacks,
  WordEntry,
} from '../types';

export interface CountabilityPopoverHandle {
  update(entry: WordEntry, callbacks: ResultCardCallbacks): void;
  destroy(): void;
}

export interface ParsedCountabilityLine {
  tag: 'cn' | 'un' | null;
  text: string;
}

/**
 * 解析已保存到笔记/卡片中的单条可数性文本（如 "un · 经验（抽象总称）" 或 "[cn] 经历"）
 */
export function parseCountabilityLine(raw: string): ParsedCountabilityLine {
  const s = String(raw || '').trim();
  const m = /^(?:\[|\()?(\bcn\b|\bun\b)(?:\]|\))?\s*(?:[·:：\-—]\s*)?(.*)$/i.exec(s);
  if (m) {
    const tag = m[1].toLowerCase() === 'cn' ? 'cn' : 'un';
    return { tag, text: (m[2] || '').trim() || s };
  }
  return { tag: null, text: s };
}

/**
 * 从卡片已保存的 countability 行列表推断精简徽标（cn / un / cn/un）
 */
export function inferCountabilityBadgeFromLines(
  lines?: ReadonlyArray<string>
): 'cn' | 'un' | 'cn/un' | null {
  if (!lines || lines.length === 0) return null;
  let hasCn = false;
  let hasUn = false;
  for (const line of lines) {
    const parsed = parseCountabilityLine(line);
    if (parsed.tag === 'cn') hasCn = true;
    else if (parsed.tag === 'un') hasUn = true;
  }
  if (hasCn && hasUn) return 'cn/un';
  if (hasCn) return 'cn';
  if (hasUn) return 'un';
  return null;
}

/**
 * 渲染单词旁精致的 cn / un / cn/un 小徽标按钮
 */
export function buildCountabilityBadge(
  state: NounCountabilityState,
  onClick: () => void
): HTMLButtonElement {
  const pickedCount = state.scenarios.filter((s) => s.selected).length;
  const cls = [
    'ciyu-cn-badge',
    state.badge === 'cn'
      ? 'ciyu-cn-badge--cn'
      : state.badge === 'un'
      ? 'ciyu-cn-badge--un'
      : 'ciyu-cn-badge--both',
    pickedCount > 0 ? 'ciyu-cn-badge--picked' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const btn = el('button', cls);
  btn.type = 'button';
  btn.setAttribute('aria-haspopup', 'dialog');
  const pickedHint =
    pickedCount > 0 ? ` · 已勾选 ${pickedCount} 条（插入笔记/加入生词本时自动写入）` : '';
  btn.title =
    (state.badge === 'cn/un'
      ? '名词既可数又不可数（按情景区分）· 点击查看并勾选加入笔记'
      : state.badge === 'un'
      ? '不可数名词（un）· 点击查看用法避坑并勾选加入笔记'
      : '可数名词（cn）· 点击查看情景用法并勾选加入笔记') + pickedHint;

  if (state.badge === 'cn/un') {
    btn.append(
      el('span', 'ciyu-cn-tok ciyu-cn-tok--cn', 'cn'),
      el('span', 'ciyu-cn-slash', '/'),
      el('span', 'ciyu-cn-tok ciyu-cn-tok--un', 'un')
    );
  } else {
    btn.appendChild(
      el(
        'span',
        state.badge === 'cn' ? 'ciyu-cn-tok ciyu-cn-tok--cn' : 'ciyu-cn-tok ciyu-cn-tok--un',
        state.badge
      )
    );
  }

  if (pickedCount > 0) {
    btn.appendChild(el('span', 'ciyu-cn-picked-count', String(pickedCount)));
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });

  return btn;
}

/**
 * 点击单词旁 cn/un 徽标后弹出的「情景可数 / 不可数」悬浮框
 * - 按具体中文翻译/情景列出 cn 与 un，附用法提醒与地道例句
 * - 支持逐条勾选，默认仅将勾选的情景写入笔记或今日归档
 * - 支持按需调用 AI 补充更细粒度的情景辨析
 */
export function createCountabilityPopover(
  initialEntry: WordEntry,
  initialCallbacks: ResultCardCallbacks,
  onClose: () => void
): CountabilityPopoverHandle {
  let entry = initialEntry;
  let callbacks = initialCallbacks;

  const backdrop = el('div', 'ciyu-ui ciyu-cn-popover-backdrop');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `${entry.term} 名词可数性情景说明`);

  const card = el('section', 'ciyu-cn-popover');
  backdrop.appendChild(card);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) onClose();
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      onClose();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);

  function render(): void {
    card.replaceChildren();
    const state = entry.nounCountability;
    if (!state) return;

    const pickedCount = state.scenarios.filter((s) => s.selected).length;
    const allPicked =
      state.scenarios.length > 0 && pickedCount === state.scenarios.length;

    // 1. 顶部：原词 + cn/un 徽标 + 复数形态 + AI 补充 + 关闭
    const head = el('header', 'ciyu-cn-pop-head');
    const headLeft = el('div', 'ciyu-cn-pop-title-wrap');
    headLeft.appendChild(el('strong', 'ciyu-cn-pop-word', entry.term));

    const badgePill = el(
      'span',
      state.badge === 'cn'
        ? 'ciyu-cn-pill ciyu-cn-pill--cn'
        : state.badge === 'un'
        ? 'ciyu-cn-pill ciyu-cn-pill--un'
        : 'ciyu-cn-pill ciyu-cn-pill--both',
      state.badge === 'cn/un' ? 'cn / un' : state.badge
    );
    headLeft.appendChild(badgePill);

    if (state.pluralForm) {
      headLeft.appendChild(
        el('span', 'ciyu-cn-pop-plural', `复数 ${state.pluralForm}`)
      );
    }

    const headRight = el('div', 'ciyu-cn-pop-head-actions');
    if (callbacks.onAnalyzeCountabilityAi) {
      const aiBtn = el('button', 'ciyu-cn-pop-ai-btn');
      aiBtn.type = 'button';
      aiBtn.disabled = Boolean(state.aiLoading);
      aiBtn.title = state.aiEnhanced
        ? '重新调用 AI 生成情景辨析'
        : '调用 AI 结合语境补充更细致的可数/不可数情景';
      aiBtn.append(
        createIcon('sparkles', 'sm'),
        el(
          'span',
          undefined,
          state.aiLoading
            ? 'AI 辨析中…'
            : state.aiEnhanced
            ? '重析情景'
            : 'AI 补充情景'
        )
      );
      aiBtn.addEventListener('click', () => {
        callbacks.onAnalyzeCountabilityAi?.(entry);
      });
      headRight.appendChild(aiBtn);
    }

    const closeBtn = el('button', 'ciyu-cn-pop-close');
    closeBtn.type = 'button';
    closeBtn.title = '关闭（Esc）';
    closeBtn.setAttribute('aria-label', '关闭可数性弹框');
    closeBtn.appendChild(createIcon('x', 'sm'));
    closeBtn.addEventListener('click', () => onClose());
    headRight.appendChild(closeBtn);

    head.append(headLeft, headRight);
    card.appendChild(head);

    // 2. 来源与当前语境提示
    const subRow = el('div', 'ciyu-cn-pop-sub');
    const sourceText =
      state.source === 'ai'
        ? 'AI 语境辨析 · 勾选情景即可写入笔记'
        : state.source === 'curated'
        ? '精选情景对照 · 勾选需要记入笔记的情景'
        : '词典形态识别 · 可勾选写入或点击 AI 补充多情景';
    subRow.appendChild(el('span', 'ciyu-cn-pop-source', sourceText));
    card.appendChild(subRow);

    if (state.contextHint) {
      const hintBar = el('div', 'ciyu-cn-context-hint');
      hintBar.append(
        el('span', 'ciyu-cn-context-lbl', '当前句语境倾向'),
        el(
          'span',
          state.contextHint.tag === 'cn'
            ? 'ciyu-cn-pill ciyu-cn-pill--cn'
            : 'ciyu-cn-pill ciyu-cn-pill--un',
          state.contextHint.tag
        ),
        el('span', 'ciyu-cn-context-reason', state.contextHint.reason)
      );
      card.appendChild(hintBar);
    }

    // 3. 情景勾选清单（整行可点选）
    const list = el('div', 'ciyu-cn-scenario-list');
    for (const sc of state.scenarios) {
      const row = el(
        'button',
        sc.selected
          ? 'ciyu-cn-scenario ciyu-cn-scenario--selected'
          : 'ciyu-cn-scenario'
      );
      row.type = 'button';
      row.setAttribute('aria-pressed', String(sc.selected));

      const checkBox = el(
        'span',
        sc.selected ? 'ciyu-cn-check ciyu-cn-check--on' : 'ciyu-cn-check'
      );
      if (sc.selected) {
        checkBox.appendChild(createIcon('check', 'sm'));
      }

      const body = el('div', 'ciyu-cn-scenario-body');
      const top = el('div', 'ciyu-cn-scenario-top');
      top.append(
        el(
          'span',
          sc.tag === 'cn'
            ? 'ciyu-cn-pill ciyu-cn-pill--cn'
            : 'ciyu-cn-pill ciyu-cn-pill--un',
          sc.tag
        ),
        el('span', 'ciyu-cn-scenario-zh', sc.meaningZh)
      );
      body.appendChild(top);

      if (sc.usage) {
        body.appendChild(el('div', 'ciyu-cn-scenario-usage', sc.usage));
      }
      if (sc.example) {
        body.appendChild(el('div', 'ciyu-cn-scenario-ex', sc.example));
      }

      row.append(checkBox, body);
      row.addEventListener('click', () => {
        callbacks.onToggleCountabilityScenario?.(entry.id, sc.id);
      });
      list.appendChild(row);
    }
    card.appendChild(list);

    // 4. 底部操作条（默认只写入勾选的情景）
    const foot = el('footer', 'ciyu-cn-pop-foot');
    const footLeft = el('div', 'ciyu-cn-pop-foot-left');
    if (state.scenarios.length > 1 && callbacks.onToggleAllCountabilityScenarios) {
      const toggleAll = el(
        'button',
        'ciyu-cn-pop-link-btn',
        allPicked ? '清空' : '全选'
      );
      toggleAll.type = 'button';
      toggleAll.addEventListener('click', () => {
        callbacks.onToggleAllCountabilityScenarios?.(entry.id, !allPicked);
      });
      footLeft.appendChild(toggleAll);
    }
    footLeft.appendChild(
      el(
        'span',
        'ciyu-cn-pop-status',
        pickedCount > 0 ? `已选 ${pickedCount} 项` : '先勾选情景'
      )
    );

    const footRight = el('div', 'ciyu-cn-pop-foot-right');
    if (callbacks.onInsertSelectedCountability) {
      const archiveBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
      archiveBtn.type = 'button';
      archiveBtn.disabled = pickedCount === 0;
      archiveBtn.title =
        pickedCount > 0
          ? `将已勾选的 ${pickedCount} 条可数性情景写入今日归档`
          : '请先勾选至少一条情景';
      archiveBtn.append(
        createIcon('calendar-plus', 'sm'),
        el('span', undefined, '存今日')
      );
      archiveBtn.addEventListener('click', () => {
        callbacks.onInsertSelectedCountability?.(entry, 'archive');
      });

      const noteBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      noteBtn.type = 'button';
      noteBtn.disabled = pickedCount === 0;
      noteBtn.title =
        pickedCount > 0
          ? `将已勾选的 ${pickedCount} 条可数性情景写入当前笔记`
          : '请先勾选至少一条情景';
      noteBtn.append(
        createIcon('file-plus', 'sm'),
        el(
          'span',
          undefined,
          pickedCount > 0 ? `写入笔记（${pickedCount}）` : '写入笔记'
        )
      );
      noteBtn.addEventListener('click', () => {
        callbacks.onInsertSelectedCountability?.(entry, 'note');
      });

      footRight.append(archiveBtn, noteBtn);
    }

    foot.append(footLeft, footRight);
    card.appendChild(foot);
  }

  render();
  document.body?.appendChild(backdrop);

  return {
    update(nextEntry, nextCallbacks) {
      entry = nextEntry;
      callbacks = nextCallbacks;
      if (!entry.nounCountability) {
        onClose();
        return;
      }
      render();
    },
    destroy() {
      document.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
    },
  };
}
