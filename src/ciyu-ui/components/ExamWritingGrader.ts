import { el, readVaultStorage, writeVaultStorage } from '../dom';
import { createIcon } from '../icons';
import type { ExamWorkspaceCallbacks, ExamWritingGradeResult } from '../types';

/** 跨重绘 + 跨重启持久保存写作/翻译练笔草稿（key: `${paperId}:${kind}`） */
const EXAM_DRAFT_CACHE = new Map<string, string>();
const COLLECTED_PHRASE_KEYS = new Set<string>();
const DRAFT_STORAGE_PREFIX = 'ciyu:exam-draft:';
const DRAFT_WRITE_TIMERS = new Map<string, number>();

function readPersistedDraft(cacheKey: string): string {
  if (EXAM_DRAFT_CACHE.has(cacheKey)) return EXAM_DRAFT_CACHE.get(cacheKey) ?? '';
  const saved = readVaultStorage(DRAFT_STORAGE_PREFIX + cacheKey);
  if (typeof saved === 'string' && saved.length > 0) {
    EXAM_DRAFT_CACHE.set(cacheKey, saved);
    return saved;
  }
  return '';
}

function writePersistedDraftDebounced(cacheKey: string, value: string): void {
  EXAM_DRAFT_CACHE.set(cacheKey, value);
  const prev = DRAFT_WRITE_TIMERS.get(cacheKey);
  if (prev !== undefined) window.clearTimeout(prev);
  const timer = window.setTimeout(() => {
    DRAFT_WRITE_TIMERS.delete(cacheKey);
    writeVaultStorage(DRAFT_STORAGE_PREFIX + cacheKey, value || null);
  }, 350);
  DRAFT_WRITE_TIMERS.set(cacheKey, timer);
}

function clearPersistedDraft(cacheKey: string): void {
  EXAM_DRAFT_CACHE.delete(cacheKey);
  const prev = DRAFT_WRITE_TIMERS.get(cacheKey);
  if (prev !== undefined) {
    window.clearTimeout(prev);
    DRAFT_WRITE_TIMERS.delete(cacheKey);
  }
  writeVaultStorage(DRAFT_STORAGE_PREFIX + cacheKey, null);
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
  const clearGuardSlot = el('div', 'ciyu-examiner-guard-slot');
  clearGuardSlot.hidden = true;
  let clearUndoTimer: number | null = null;
  let clearUndoSnapshot = '';

  const updateWordCountBadge = (text: string) => {
    const wc = countEnglishWords(text);
    wcBadge.textContent = `${wc} 词${isWriting ? ' / 建议 150–200 词' : ''}`;
  };

  const hideClearGuard = () => {
    if (clearUndoTimer !== null) {
      window.clearTimeout(clearUndoTimer);
      clearUndoTimer = null;
    }
    clearGuardSlot.replaceChildren();
    clearGuardSlot.hidden = true;
  };

  const clearBtn = el('button', 'ciyu-mini-btn', '清空草稿');
  clearBtn.type = 'button';
  clearBtn.hidden = initialDraft.trim().length === 0;

  textarea.addEventListener('input', () => {
    writePersistedDraftDebounced(cacheKey, textarea.value);
    updateWordCountBadge(textarea.value);
    clearBtn.hidden = textarea.value.trim().length === 0;
    if (!clearGuardSlot.hidden) hideClearGuard();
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

  clearBtn.addEventListener('click', () => {
    if (textarea.value.trim().length === 0) return;
    hideClearGuard();
    const wc = countEnglishWords(textarea.value);
    const bar = el('div', 'ciyu-confirm-bar');
    bar.setAttribute('role', 'alertdialog');
    bar.appendChild(el('span', undefined, `确认清空当前 ${wc} 词草稿？（清空后 6 秒内可撤销）`));
    const acts = el('div', 'ciyu-form-actions');
    const cancelClearBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
    cancelClearBtn.type = 'button';
    cancelClearBtn.addEventListener('click', () => hideClearGuard());
    const confirmClearBtn = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', '确认清空');
    confirmClearBtn.type = 'button';
    confirmClearBtn.addEventListener('click', () => {
      clearUndoSnapshot = textarea.value;
      clearPersistedDraft(cacheKey);
      textarea.value = '';
      updateWordCountBadge('');
      clearBtn.hidden = true;
      const undoBar = el('div', 'ciyu-confirm-bar');
      undoBar.setAttribute('role', 'status');
      undoBar.appendChild(el('span', undefined, '已清空草稿（6 秒内可一键撤销恢复）'));
      const undoBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '撤销恢复');
      undoBtn.type = 'button';
      undoBtn.addEventListener('click', () => {
        textarea.value = clearUndoSnapshot;
        writePersistedDraftDebounced(cacheKey, clearUndoSnapshot);
        updateWordCountBadge(clearUndoSnapshot);
        clearBtn.hidden = clearUndoSnapshot.trim().length === 0;
        clearUndoSnapshot = '';
        hideClearGuard();
        textarea.focus();
      });
      undoBar.appendChild(undoBtn);
      clearGuardSlot.replaceChildren(undoBar);
      clearGuardSlot.hidden = false;
      clearUndoTimer = window.setTimeout(() => {
        clearUndoSnapshot = '';
        hideClearGuard();
      }, 6000);
    });
    acts.append(cancelClearBtn, confirmClearBtn);
    bar.appendChild(acts);
    clearGuardSlot.replaceChildren(bar);
    clearGuardSlot.hidden = false;
  });
  actionRow.appendChild(clearBtn);
  box.append(clearGuardSlot, actionRow);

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
        let isSaved = Boolean(exp.inVocabulary || COLLECTED_PHRASE_KEYS.has(keyLower));
        const btn = el(
          'button',
          isSaved ? 'ciyu-breakdown-kw-chip ciyu-breakdown-kw-chip--saved' : 'ciyu-breakdown-kw-chip'
        );
        btn.type = 'button';
        btn.disabled = isSaved;
        btn.setAttribute('aria-pressed', String(isSaved));
        btn.title = isSaved ? `「${exp.phrase}」已收词` : `一键收进生词本：${exp.phrase}`;
        btn.append(
          createIcon(isSaved ? 'check' : 'plus', 'sm'),
          el('strong', undefined, exp.phrase),
          el('span', 'ciyu-breakdown-kw-zh', exp.meaningZh)
        );
        btn.addEventListener('click', () => {
          if (isSaved || COLLECTED_PHRASE_KEYS.has(keyLower)) return;
          isSaved = true;
          COLLECTED_PHRASE_KEYS.add(keyLower);
          btn.disabled = true;
          btn.classList.add('ciyu-breakdown-kw-chip--saved');
          btn.setAttribute('aria-pressed', 'true');
          btn.title = `「${exp.phrase}」已收词`;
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
