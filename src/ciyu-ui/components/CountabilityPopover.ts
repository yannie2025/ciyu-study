import { el, observePortalAccessibility } from '../dom';
import { createIcon } from '../icons';
import { consumeEscapeEvent, resolveTargetDocument } from '../keyboard';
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

export type PluralRuleKind =
  | 's'
  | 'es'
  | 'ies'
  | 'ves'
  | 'is_es'
  | 'irregular'
  | 'same'
  | 'none';

export interface NounPluralRuleInfo {
  kind: PluralRuleKind;
  /** 单词旁 cn/un 徽标上的极简复数变形标签（如 +s / +es / -ies / -ves / 不规则 / 同形） */
  shortTag: string;
  /** 卡片内醒目规则标签（如 词尾 +s / 词尾 +es / 去 y 变 -ies / 变 f/fe 为 -ves） */
  ruleLabel: string;
  /** 一句话变形规则与避坑说明 */
  explanation: string;
  /** 原词规范小写形式 */
  singular: string;
  /** 复数词干（不变部分） */
  stem: string;
  /** 复数变形高亮尾缀（如 s / es / ies / ves / ren） */
  ending: string;
  /** 主复数完整拼写 */
  primaryPlural: string;
  /** 其余常见合法复数写法（如 fish / fishes 中的 fishes） */
  altPlurals: string[];
}

/**
 * 离线解析英语名词复数变形规律（+s / +es / 去 y 变 -ies / 变 f/fe 为 -ves / -is 变 -es / 不规则 / 单复同形）
 */
export function analyzeNounPluralRule(
  term: string,
  pluralForm?: string,
  badge?: NounCountabilityState['badge']
): NounPluralRuleInfo | null {
  const singularRaw = String(term || '').trim();
  const b = singularRaw.toLowerCase();
  const parts = String(pluralForm || '')
    .split(/\s*[/／、,，]\s*/u)
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    if (badge === 'un') {
      return {
        kind: 'none',
        shortTag: '',
        ruleLabel: '无复数',
        explanation: '不可数名词不可直接加 -s / -es，计量需搭配量词（如 a piece of）',
        singular: singularRaw,
        stem: '',
        ending: '',
        primaryPlural: '',
        altPlurals: [],
      };
    }
    return null;
  }

  const primaryRaw = parts[0];
  const p = primaryRaw.toLowerCase();
  const altPlurals = parts.slice(1);

  if (!b) {
    return {
      kind: 's',
      shortTag: '复数',
      ruleLabel: '复数形式',
      explanation: `常见复数拼写：${primaryRaw}`,
      singular: '',
      stem: primaryRaw,
      ending: '',
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 1. 单复同形（如 sheep -> sheep, fish -> fish / fishes）
  if (p === b) {
    return {
      kind: 'same',
      shortTag: '同形',
      ruleLabel: '单复同形',
      explanation:
        altPlurals.length > 0
          ? `常规单复同形不加 -s（指不同种类时可用 ${altPlurals.join(' / ')}）`
          : '单数与复数同形，不加 -s / -es',
      singular: singularRaw,
      stem: primaryRaw,
      ending: '',
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 2. 辅音 + y -> 去 y 改 i 加 -es（如 city -> cities, policy -> policies, difficulty -> difficulties）
  if (b.endsWith('y') && !/[aeiou]y$/u.test(b) && p === `${b.slice(0, -1)}ies`) {
    return {
      kind: 'ies',
      shortTag: '-ies',
      ruleLabel: '去 y 变 -ies',
      explanation: '辅音字母 + y 结尾，去掉 y 改为 i 再加 -es',
      singular: singularRaw,
      stem: primaryRaw.slice(0, -3),
      ending: primaryRaw.slice(-3),
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 3. 以 f / fe 结尾 -> 改 f / fe 为 v 再加 -es（如 life -> lives, leaf -> leaves, knife -> knives）
  if (
    (b.endsWith('fe') && p === `${b.slice(0, -2)}ves`) ||
    (b.endsWith('f') && p === `${b.slice(0, -1)}ves`)
  ) {
    return {
      kind: 'ves',
      shortTag: '-ves',
      ruleLabel: 'f/fe 变 -ves',
      explanation: '以 f / fe 结尾，改 f / fe 为 v 再加 -es',
      singular: singularRaw,
      stem: primaryRaw.slice(0, -3),
      ending: primaryRaw.slice(-3),
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 4. 学术外来词 -is 变 -es（如 crisis -> crises, analysis -> analyses, basis -> bases）
  if (b.length > 3 && b.endsWith('is') && p === `${b.slice(0, -2)}es`) {
    return {
      kind: 'is_es',
      shortTag: '-es',
      ruleLabel: '-is 变 -es',
      explanation: '希腊 / 拉丁学术词尾，将 -is 改为 -es',
      singular: singularRaw,
      stem: primaryRaw.slice(0, -2),
      ending: primaryRaw.slice(-2),
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 5. 双写 z 加 -es（如 quiz -> quizzes）
  if (b.endsWith('z') && p === `${b}zes`) {
    return {
      kind: 'es',
      shortTag: '+es',
      ruleLabel: '双写 z 加 -es',
      explanation: '短元音 + z 结尾，双写 z 再加 -es',
      singular: singularRaw,
      stem: primaryRaw.slice(0, -3),
      ending: primaryRaw.slice(-3),
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 6. 词尾加 -es（如 box -> boxes, glass -> glasses, speech -> speeches, tomato -> tomatoes）
  if (p === `${b}es`) {
    let explanation = '词尾直接加 -es';
    if (/(?:s|x|ch|sh|z)$/u.test(b)) {
      explanation = '以 s / x / ch / sh / z 结尾，词尾加 -es';
    } else if (b.endsWith('o')) {
      explanation = '以辅音 + o 结尾的常用词，复数加 -es';
    }
    return {
      kind: 'es',
      shortTag: '+es',
      ruleLabel: '词尾 +es',
      explanation,
      singular: singularRaw,
      stem: primaryRaw.slice(0, -2),
      ending: primaryRaw.slice(-2),
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 7. 词尾直接加 -s（含元音+y / 部分 f/fe / 外来 -o 避坑提示）
  if (p === `${b}s`) {
    let explanation = '常规规则名词，词尾直接加 -s';
    if (/[aeiou]y$/u.test(b)) {
      explanation = '元音字母 + y 结尾，直接加 -s（不要变 -ies）';
    } else if (/(?:f|fe)$/u.test(b)) {
      explanation = '虽以 f / fe 结尾，但直接加 -s（不变 -ves）';
    } else if (b.endsWith('o')) {
      explanation = '以 o 结尾的常见词 / 外来词，直接加 -s（不加 -es）';
    } else if (b.endsWith('ch')) {
      explanation = '词尾 ch 发 /k/ 音，直接加 -s（不加 -es）';
    }
    return {
      kind: 's',
      shortTag: '+s',
      ruleLabel: '词尾 +s',
      explanation,
      singular: singularRaw,
      stem: primaryRaw.slice(0, -1),
      ending: primaryRaw.slice(-1),
      primaryPlural: primaryRaw,
      altPlurals,
    };
  }

  // 8. 其他不规则 / 学术拉丁复数变形（求最长公共前缀高亮变形尾缀）
  let prefixLen = 0;
  const minLen = Math.min(b.length, p.length);
  while (prefixLen < minLen && b[prefixLen] === p[prefixLen]) {
    prefixLen += 1;
  }
  const stem = prefixLen >= 2 ? primaryRaw.slice(0, prefixLen) : '';
  const ending = prefixLen >= 2 ? primaryRaw.slice(prefixLen) : primaryRaw;

  let explanation = '不规则复数变形，需单独记忆';
  if ((b.endsWith('on') || b.endsWith('um')) && p.endsWith('a')) {
    explanation = '学术外来词复数变形（-on / -um → -a）';
  } else if (b.endsWith('us') && p.endsWith('i')) {
    explanation = '拉丁词源复数变形（-us → -i）';
  } else if ((b.endsWith('ix') || b.endsWith('ex')) && p.endsWith('ices')) {
    explanation = '学术词尾变形（-ix / -ex → -ices）';
  } else if (prefixLen < 2) {
    explanation = '内部元音或词形整体变化，需单独记忆';
  }

  return {
    kind: 'irregular',
    shortTag: '不规则',
    ruleLabel: '不规则变形',
    explanation,
    singular: singularRaw,
    stem,
    ending: ending || primaryRaw,
    primaryPlural: primaryRaw,
    altPlurals,
  };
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
 * 渲染单词旁精致的 cn / un / cn/un 小徽标按钮（附精简复数变形提示如 +s / +es / -ies）
 */
export function buildCountabilityBadge(
  state: NounCountabilityState,
  onClick: () => void,
  term?: string
): HTMLButtonElement {
  const pickedCount = state.scenarios.filter((s) => s.selected).length;
  const pluralRule = state.pluralForm
    ? analyzeNounPluralRule(term || '', state.pluralForm, state.badge)
    : null;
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
  const pluralHint = pluralRule?.primaryPlural
    ? ` · 复数 ${pluralRule.primaryPlural}（${pluralRule.ruleLabel}）`
    : state.pluralForm
    ? ` · 复数 ${state.pluralForm}`
    : '';
  const pickedHint =
    pickedCount > 0 ? ` · 已勾选 ${pickedCount} 条（插入笔记/加入生词本时自动写入）` : '';
  btn.title =
    (state.badge === 'cn/un'
      ? '名词既可数又不可数（按情景区分）· 点击查看并勾选加入笔记'
      : state.badge === 'un'
      ? '不可数名词（un）· 点击查看用法避坑并勾选加入笔记'
      : '可数名词（cn）· 点击查看情景用法并勾选加入笔记') +
    pluralHint +
    pickedHint;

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

  if (pluralRule && pluralRule.shortTag) {
    btn.appendChild(
      el(
        'span',
        `ciyu-cn-plural-tag ciyu-cn-plural-tag--${pluralRule.kind}`,
        pluralRule.shortTag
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
  onClose: () => void,
  hostEl?: HTMLElement | null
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

  const targetDoc = resolveTargetDocument(hostEl ?? undefined);
  const hostRoot = (hostEl?.closest?.('.ciyu-ui') as HTMLElement | null)
    || (typeof targetDoc.querySelector === 'function'
      ? targetDoc.querySelector<HTMLElement>('.ciyu-ui.ciyu-sidebar, .ciyu-ui.ciyu-wide-study-shell, .ciyu-ui.ciyu-root, .ciyu-ui[data-reduced-transparency]')
      : null);
  const stopPortalSync = observePortalAccessibility(backdrop, hostRoot);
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
        card.querySelectorAll<HTMLElement>('button, [tabindex]')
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
      if (!card.contains(activeEl)) {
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

  function render(): void {
    const prevList = card.querySelector<HTMLElement>('.ciyu-cn-scenario-list');
    const savedListScrollTop = prevList ? prevList.scrollTop : 0;
    const activeEl = targetDoc.activeElement as HTMLElement | null;
    const prevFocusScenarioId =
      activeEl && card.contains(activeEl) ? activeEl.dataset?.scenarioId : undefined;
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

    // 2.5 复数变形规律卡片（直观标出 +s / +es / 去 y 变 -ies / f/fe 变 -ves / 不规则 / 单复同形 / 无复数）
    const pluralRule = analyzeNounPluralRule(entry.term, state.pluralForm, state.badge);
    if (pluralRule) {
      const pluralCard = el(
        'div',
        `ciyu-cn-plural-card ciyu-cn-plural-card--${pluralRule.kind}`
      );
      const topLine = el('div', 'ciyu-cn-plural-top');
      topLine.appendChild(
        el(
          'span',
          `ciyu-cn-plural-rule-pill ciyu-cn-plural-rule-pill--${pluralRule.kind}`,
          pluralRule.ruleLabel
        )
      );

      if (pluralRule.primaryPlural) {
        const morph = el('span', 'ciyu-cn-plural-morph');
        if (pluralRule.singular) {
          morph.append(
            el('span', 'ciyu-cn-plural-base', pluralRule.singular),
            el('span', 'ciyu-cn-plural-arrow', '→')
          );
        }
        const formed = el('span', 'ciyu-cn-plural-formed');
        if (pluralRule.stem) {
          formed.appendChild(el('span', 'ciyu-cn-plural-stem', pluralRule.stem));
        }
        if (pluralRule.ending) {
          formed.appendChild(
            el(
              'span',
              `ciyu-cn-plural-ending ciyu-cn-plural-ending--${pluralRule.kind}`,
              pluralRule.ending
            )
          );
        }
        morph.appendChild(formed);
        if (pluralRule.altPlurals.length > 0) {
          morph.appendChild(
            el(
              'span',
              'ciyu-cn-plural-alt',
              `（另：${pluralRule.altPlurals.join(' / ')}）`
            )
          );
        }
        topLine.appendChild(morph);
      }
      pluralCard.appendChild(topLine);
      pluralCard.appendChild(el('div', 'ciyu-cn-plural-explain', pluralRule.explanation));
      card.appendChild(pluralCard);
    }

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
      row.dataset.scenarioId = sc.id;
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
    if (savedListScrollTop > 0) {
      list.scrollTop = savedListScrollTop;
    }
    if (!hasInitialFocused) {
      hasInitialFocused = true;
      queueMicrotask(() => {
        if (backdrop.isConnected) closeBtn.focus();
      });
    } else if (prevFocusScenarioId) {
      card.querySelector<HTMLElement>(`[data-scenario-id="${prevFocusScenarioId}"]`)?.focus();
    }
  }

  render();
  if (backdrop.ownerDocument !== targetDoc && typeof targetDoc.adoptNode === 'function') {
    targetDoc.adoptNode(backdrop);
  }
  targetDoc.body?.appendChild(backdrop);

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
      stopPortalSync();
      targetDoc.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      if (lastTriggerEl?.isConnected) {
        lastTriggerEl.focus();
      }
    },
  };
}
