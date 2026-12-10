import { el } from '../dom';
import { createIcon } from '../icons';
import type { ExamWorkspaceCallbacks, ExamWritingGradeResult } from '../types';

/** 跨重绘 + 跨重启持久保存写作/翻译练笔草稿（key: `${paperId}:${kind}`） */
const EXAM_DRAFT_CACHE = new Map<string, string>();
const COLLECTED_PHRASE_KEYS = new Set<string>();
const DRAFT_STORAGE_PREFIX = 'ciyu:exam-draft:';
const DRAFT_WRITE_TIMERS = new Map<string, ReturnType<typeof setTimeout>>();

function readPersistedDraft(cacheKey: string): string {
  if (EXAM_DRAFT_CACHE.has(cacheKey)) return EXAM_DRAFT_CACHE.get(cacheKey) ?? '';
  try {
    const saved = globalThis.localStorage?.getItem(DRAFT_STORAGE_PREFIX + cacheKey);
    if (typeof saved === 'string' && saved.length > 0) {
      EXAM_DRAFT_CACHE.set(cacheKey, saved);
      return saved;
    }
  } catch {
    // 忽略无 localStorage 环境
  }
  return '';
}

function writePersistedDraftDebounced(cacheKey: string, value: string): void {
  EXAM_DRAFT_CACHE.set(cacheKey, value);
  const prev = DRAFT_WRITE_TIMERS.get(cacheKey);
  if (prev !== undefined) globalThis.clearTimeout(prev);
  const timer = globalThis.setTimeout(() => {
    DRAFT_WRITE_TIMERS.delete(cacheKey);
    try {
      if (value) globalThis.localStorage?.setItem(DRAFT_STORAGE_PREFIX + cacheKey, value);
      else globalThis.localStorage?.removeItem(DRAFT_STORAGE_PREFIX + cacheKey);
    } catch {
      // 忽略存储空间受限
    }
  }, 350);
  DRAFT_WRITE_TIMERS.set(cacheKey, timer);
}

function clearPersistedDraft(cacheKey: string): void {
  EXAM_DRAFT_CACHE.delete(cacheKey);
  const prev = DRAFT_WRITE_TIMERS.get(cacheKey);
  if (prev !== undefined) {
    globalThis.clearTimeout(prev);
    DRAFT_WRITE_TIMERS.delete(cacheKey);
  }
  try {
    globalThis.localStorage?.removeItem(DRAFT_STORAGE_PREFIX + cacheKey);
  } catch {
    // 忽略无 localStorage 环境
  }
}

export interface ExamWritingGraderOptions {
  paperId: string;
  kind: 'writing' | 'translation';
  promptText: string;
  referenceText?: string;
  grade?: ExamWritingGradeResult | null;
  callbacks: Pick<ExamWorkspaceCallbacks, 'onGradeExamWriting' | 'onQuickCollectExamPhrase'>;
}

function countEnglishWords(text: string): number {
  return (text.match(/[A-Za-z0-9'-]+/gu) || []).length;
}

/**
 * 方案 8：写作 & 翻译练笔框 + AI 考官精批结果卡（四六级 15 分制打分 · 硬伤标注 · 原句升级 · 一键收词）
 */
export function buildExamWritingGraderCard(opts: ExamWritingGraderOptions): HTMLElement {
  const { paperId, kind, promptText, referenceText, grade, callbacks } = opts;
  const cacheKey = `${paperId}:${kind}`;
  const isWriting = kind === 'writing';

  const box = el('div', 'ciyu-examiner-box');
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', isWriting ? '写作练笔与 AI 考官精批' : '汉译英练笔与 AI 考官精批');

  const topRow = el('div', 'ciyu-examiner-head');
  const title = el('span', 'ciyu-section-label');
  title.append(
    createIcon('sparkles', 'sm'),
    document.createTextNode(isWriting ? '练笔作答 · AI 考官精批' : '汉译英练笔 · AI 考官精批')
  );
  const initialDraft = readPersistedDraft(cacheKey);
  const wcBadge = el(
    'span',
    'ciyu-examiner-wc',
    `${countEnglishWords(initialDraft)} 词${isWriting ? ' / 建议 150–200 词' : ''}`
  );
  wcBadge.setAttribute('aria-live', 'polite');
  topRow.append(title, wcBadge);
  box.appendChild(topRow);

  const textarea = el('textarea', 'ciyu-textarea ciyu-examiner-textarea');
  textarea.rows = isWriting ? 6 : 4;
  textarea.setAttribute('aria-label', isWriting ? '英文作文草稿输入框' : '英文翻译草稿输入框');
  textarea.placeholder = isWriting
    ? '在这里写下你的英文作文草稿，写完点「AI 考官批改」获取 15 分制评分、硬伤纠错与高分升级句…'
    : '在这里输入你的英文翻译草稿，点「AI 考官批改」逐句对照纠错并提取高分短语…';
  textarea.value = initialDraft;
  textarea.addEventListener('input', () => {
    writePersistedDraftDebounced(cacheKey, textarea.value);
    const wc = countEnglishWords(textarea.value);
    wcBadge.textContent = `${wc} 词${isWriting ? ' / 建议 150–200 词' : ''}`;
  });
  box.appendChild(textarea);

  const actionRow = el('div', 'ciyu-examiner-actions');
  const isLoading = grade?.status === 'loading';
  const gradeBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
  gradeBtn.type = 'button';
  gradeBtn.disabled = isLoading;
  gradeBtn.setAttribute('aria-busy', String(isLoading));
  gradeBtn.setAttribute('aria-label', isLoading ? '考官批改中' : '提交 AI 考官批改');
  gradeBtn.append(
    isLoading ? el('span', 'ciyu-spinner') : createIcon('sparkles', 'sm'),
    el('span', undefined, isLoading ? '考官批改中…' : grade?.status === 'ready' ? '重新批改' : 'AI 考官批改')
  );
  gradeBtn.addEventListener('click', () => {
    const draftText = textarea.value.trim();
    writePersistedDraftDebounced(cacheKey, textarea.value);
    callbacks.onGradeExamWriting?.(paperId, kind, draftText, promptText, referenceText);
  });
  actionRow.appendChild(gradeBtn);

  if (initialDraft.trim().length > 0) {
    const clearBtn = el('button', 'ciyu-mini-btn', '清空草稿');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => {
      clearPersistedDraft(cacheKey);
      textarea.value = '';
      wcBadge.textContent = `0 词${isWriting ? ' / 建议 150–200 词' : ''}`;
    });
    actionRow.appendChild(clearBtn);
  }
  box.appendChild(actionRow);

  if (grade?.status === 'error') {
    box.appendChild(
      el('p', 'ciyu-examiner-error', grade.errorMessage || '批改暂时失败，请稍后重试。')
    );
  } else if (grade?.status === 'ready') {
    const resultCard = el('div', 'ciyu-examiner-result');
    resultCard.setAttribute('aria-live', 'polite');

    // 1. 分数与档位总评
    const scoreHead = el('div', 'ciyu-examiner-score-row');
    const scoreNum = el('div', 'ciyu-examiner-score-badge');
    scoreNum.append(
      el('strong', 'ciyu-examiner-score-val', String(grade.score ?? '—')),
      el('span', 'ciyu-examiner-score-max', `/ ${grade.maxScore ?? 15}`)
    );
    const metaCol = el('div', 'ciyu-examiner-score-meta');
    metaCol.append(
      el(
        'div',
        'ciyu-examiner-band',
        `${grade.bandLabel || '四六级预估档位'} · ${grade.source === 'ai' ? 'AI 考官精批' : '离线快速诊断'}`
      ),
      ...(grade.summary ? [el('p', 'ciyu-examiner-summary', grade.summary)] : [])
    );
    scoreHead.append(scoreNum, metaCol);
    resultCard.appendChild(scoreHead);

    // 2. 语法与中式表达硬伤
    if (grade.issues.length > 0) {
      const issueSec = el('div', 'ciyu-examiner-subsec');
      issueSec.appendChild(el('span', 'ciyu-section-label', '硬伤与纠错'));
      for (const issue of grade.issues) {
        const row = el('div', 'ciyu-examiner-issue-row');
        row.append(
          el('div', 'ciyu-examiner-issue-orig', `原：${issue.original}`),
          el('div', 'ciyu-examiner-issue-fix', `改：${issue.fix}`),
          ...(issue.reason ? [el('div', 'ciyu-examiner-issue-reason', issue.reason)] : [])
        );
        issueSec.appendChild(row);
      }
      resultCard.appendChild(issueSec);
    }

    // 3. 高分升级句对照
    if (grade.upgrades.length > 0) {
      const upSec = el('div', 'ciyu-examiner-subsec');
      upSec.appendChild(el('span', 'ciyu-section-label', '高分升级对照'));
      for (const up of grade.upgrades) {
        const row = el('div', 'ciyu-examiner-upgrade-row');
        if (up.original) row.appendChild(el('div', 'ciyu-examiner-up-orig', `原句：${up.original}`));
        row.appendChild(el('div', 'ciyu-examiner-up-new', `升级：${up.upgraded}`));
        if (up.note) row.appendChild(el('div', 'ciyu-examiner-issue-reason', up.note));
        upSec.appendChild(row);
      }
      resultCard.appendChild(upSec);
    }

    // 4. 高分地道表达一键收词
    if (grade.expressions.length > 0) {
      const expSec = el('div', 'ciyu-examiner-subsec');
      expSec.appendChild(el('span', 'ciyu-section-label', '高分地道短语（点击一键收词）'));
      const chipList = el('div', 'ciyu-breakdown-kw-list');
      for (const exp of grade.expressions) {
        const keyLower = exp.phrase.toLowerCase();
        const saved = Boolean(exp.inVocabulary || COLLECTED_PHRASE_KEYS.has(keyLower));
        const btn = el(
          'button',
          saved ? 'ciyu-breakdown-kw-chip ciyu-breakdown-kw-chip--saved' : 'ciyu-breakdown-kw-chip'
        );
        btn.type = 'button';
        btn.setAttribute('aria-pressed', String(saved));
        btn.title = saved ? `「${exp.phrase}」已收词` : `一键收进生词本：${exp.phrase}`;
        btn.append(
          createIcon(saved ? 'check' : 'plus', 'sm'),
          el('strong', undefined, exp.phrase),
          el('span', 'ciyu-breakdown-kw-zh', exp.meaningZh)
        );
        btn.addEventListener('click', () => {
          if (saved) return;
          COLLECTED_PHRASE_KEYS.add(keyLower);
          btn.classList.add('ciyu-breakdown-kw-chip--saved');
          btn.setAttribute('aria-pressed', 'true');
          btn.replaceChildren(
            createIcon('check', 'sm'),
            el('strong', undefined, exp.phrase),
            el('span', 'ciyu-breakdown-kw-zh', exp.meaningZh)
          );
          callbacks.onQuickCollectExamPhrase?.(exp.phrase, exp.meaningZh, textarea.value.trim().slice(0, 260));
        });
        chipList.appendChild(btn);
      }
      expSec.appendChild(chipList);
      resultCard.appendChild(expSec);
    }

    box.appendChild(resultCard);
  }

  return box;
}
