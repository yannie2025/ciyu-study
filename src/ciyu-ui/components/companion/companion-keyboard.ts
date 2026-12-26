import { scheduleFrame, scrollBehaviorFor } from '../../dom';
import {
  hasBlockingOverlay,
  isEditableTarget,
  isFocusInScope,
  isImeComposing,
} from '../../keyboard';
import type {
  CompanionBankedState,
  CompanionSectionTab,
} from './companion-helpers';
import type {
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
} from '../../types';

export interface CompanionKeyboardContext {
  root: HTMLElement;
  bodyHost: HTMLElement;
  getProps: () => ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  bankedState: CompanionBankedState;
  getActiveCompanionSection: () => CompanionSectionTab;
  getFocusedMatchNo: () => number | null;
  setFocusedMatchNo: (no: number | null) => void;
  getFocusedCarefulNo: () => number | null;
  setFocusedCarefulNo: (no: number | null) => void;
  render: () => void;
}

/**
 * 全阅读模块键盘流：
 * 选词填空 A–O / ←→ · 段落匹配 A–P / ↑↓ · 仔细阅读 A–D(1–4) / ↑↓
 * 仅焦点在词屿内响应，绝不劫持外部窗格。
 */
export function createCompanionKeydownHandler(
  ctx: CompanionKeyboardContext
): (e: KeyboardEvent) => void {
  const {
    root,
    bodyHost,
    getProps,
    callbacks,
    bankedState,
    getActiveCompanionSection,
    getFocusedMatchNo,
    setFocusedMatchNo,
    getFocusedCarefulNo,
    setFocusedCarefulNo,
    render,
  } = ctx;

  return (e: KeyboardEvent) => {
    if (isImeComposing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!root.isConnected || root.hidden) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const doc = root.ownerDocument;
    if (hasBlockingOverlay(doc)) return;

    const props = getProps();
    const paper = props.activePaper;
    const activeCompanionSection = getActiveCompanionSection();
    if (
      !paper ||
      (props.companionTab ?? 'questions') !== 'questions' ||
      (activeCompanionSection !== 'banked' &&
        activeCompanionSection !== 'matching' &&
        activeCompanionSection !== 'careful')
    ) {
      return;
    }
    const activeEl = doc?.activeElement as HTMLElement | null;
    if (isEditableTarget(activeEl)) return;
    // 严格防止劫持 Obsidian 其他编辑器/面板中的焦点（仅在焦点位于词屿 UI 或 body 时响应）
    if (!isFocusInScope(root, activeEl, { allowBodyFallback: true, allowPeerCiyu: true })) return;

    if (activeCompanionSection === 'matching') {
      const matchQs = paper.matching.questions;
      if (!matchQs.length) return;
      const focusedMatchNo = getFocusedMatchNo();
      const curNo =
        focusedMatchNo && matchQs.some((q) => q.number === focusedMatchNo)
          ? focusedMatchNo
          : matchQs.find((q) => !q.selectedKey)?.number ?? matchQs[0].number;
      const curIdx = matchQs.findIndex((q) => q.number === curNo);

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const nextIdx = e.key === 'ArrowUp' ? curIdx - 1 : curIdx + 1;
        if (nextIdx >= 0 && nextIdx < matchQs.length) {
          e.preventDefault();
          e.stopPropagation();
          setFocusedMatchNo(matchQs[nextIdx].number);
          render();
          scheduleFrame(bodyHost, () => {
            bodyHost
              .querySelector<HTMLElement>(`[data-q-no="${getFocusedMatchNo()}"]`)
              ?.scrollIntoView({ behavior: scrollBehaviorFor(bodyHost), block: 'nearest' });
          });
        }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (matchQs[curIdx]?.selectedKey) {
          e.preventDefault();
          e.stopPropagation();
          callbacks.onAnswerObjective?.(curNo, '');
        }
        return;
      }
      if (e.key === 'Enter') {
        const graded = props.graded || (props.checkedSections?.includes('matching') ?? false);
        if (!graded && matchQs.every((q) => Boolean(q.selectedKey))) {
          e.preventDefault();
          e.stopPropagation();
          if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection('matching');
          else callbacks.onSubmitGrading?.();
        }
        return;
      }
      if (/^[a-zA-Z]$/u.test(e.key)) {
        const letter = e.key.toUpperCase();
        if (!paper.matching.paragraphs.some((p) => p.letter === letter)) return;
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          matchQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (curIdx + 1 < matchQs.length ? matchQs[curIdx + 1] : null);
        if (nextEmpty) setFocusedMatchNo(nextEmpty.number);
        callbacks.onAnswerObjective?.(curNo, letter);
        scheduleFrame(bodyHost, () => {
          bodyHost
            .querySelector<HTMLElement>(`[data-q-no="${getFocusedMatchNo()}"]`)
            ?.scrollIntoView({ behavior: scrollBehaviorFor(bodyHost), block: 'nearest' });
        });
      }
      return;
    }

    if (activeCompanionSection === 'careful') {
      const carefulQs = paper.carefulReading.passages.flatMap((p) => p.questions);
      if (!carefulQs.length) return;
      const focusedCarefulNo = getFocusedCarefulNo();
      const curNo =
        focusedCarefulNo && carefulQs.some((q) => q.number === focusedCarefulNo)
          ? focusedCarefulNo
          : carefulQs.find((q) => !q.selectedKey)?.number ?? carefulQs[0].number;
      const curIdx = carefulQs.findIndex((q) => q.number === curNo);

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const nextIdx = e.key === 'ArrowUp' ? curIdx - 1 : curIdx + 1;
        if (nextIdx >= 0 && nextIdx < carefulQs.length) {
          e.preventDefault();
          e.stopPropagation();
          setFocusedCarefulNo(carefulQs[nextIdx].number);
          render();
          scheduleFrame(bodyHost, () => {
            bodyHost
              .querySelector<HTMLElement>(`[data-q-no="${getFocusedCarefulNo()}"]`)
              ?.scrollIntoView({ behavior: scrollBehaviorFor(bodyHost), block: 'nearest' });
          });
        }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (carefulQs[curIdx]?.selectedKey) {
          e.preventDefault();
          e.stopPropagation();
          callbacks.onAnswerObjective?.(curNo, '');
        }
        return;
      }
      if (e.key === 'Enter') {
        const graded = props.graded || (props.checkedSections?.includes('careful') ?? false);
        if (!graded && carefulQs.every((q) => Boolean(q.selectedKey))) {
          e.preventDefault();
          e.stopPropagation();
          if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection('careful');
          else callbacks.onSubmitGrading?.();
        }
        return;
      }
      const keyMap: Record<string, string> = {
        a: 'A', b: 'B', c: 'C', d: 'D',
        '1': 'A', '2': 'B', '3': 'C', '4': 'D',
      };
      const picked = keyMap[e.key.toLowerCase()];
      if (picked) {
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          carefulQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (curIdx + 1 < carefulQs.length ? carefulQs[curIdx + 1] : null);
        if (nextEmpty) setFocusedCarefulNo(nextEmpty.number);
        callbacks.onAnswerObjective?.(curNo, picked);
        scheduleFrame(bodyHost, () => {
          bodyHost
            .querySelector<HTMLElement>(`[data-q-no="${getFocusedCarefulNo()}"]`)
            ?.scrollIntoView({ behavior: scrollBehaviorFor(bodyHost), block: 'nearest' });
        });
      }
      return;
    }

    const bankedQs = paper.bankedCloze.questions;
    if (!bankedQs.length) return;
    const curNo =
      props.activeBankedNo && bankedQs.some((q) => q.number === props.activeBankedNo)
        ? props.activeBankedNo
        : bankedQs.find((q) => !q.selectedKey)?.number ?? bankedQs[0].number;
    const curIdx = bankedQs.findIndex((q) => q.number === curNo);

    if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      if (curIdx > 0) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSelectBankedBlank?.(bankedQs[curIdx - 1].number);
      }
      return;
    }
    if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      if (curIdx >= 0 && curIdx < bankedQs.length - 1) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSelectBankedBlank?.(bankedQs[curIdx + 1].number);
      }
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      const curQ = bankedQs[curIdx];
      if (curQ?.selectedKey) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onAnswerObjective?.(curQ.number, '');
      }
      return;
    }
    if (e.code === 'Space' || e.key === ' ') {
      const curQ = bankedQs[curIdx];
      const wb = curQ?.selectedKey
        ? paper.bankedCloze.wordBank.find((w) => w.key === curQ.selectedKey)
        : undefined;
      if (wb && callbacks.onSpeakWord) {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSpeakWord(wb.word);
      }
      return;
    }
    if (e.key === 'Enter') {
      const bankedGraded = props.graded || (props.checkedSections?.includes('banked') ?? false);
      const allFilled = bankedQs.every((q) => Boolean(q.selectedKey));
      if (!bankedGraded && allFilled) {
        e.preventDefault();
        e.stopPropagation();
        if (callbacks.onCheckReadingSection) callbacks.onCheckReadingSection('banked');
        else callbacks.onSubmitGrading?.();
      }
      return;
    }
    if (/^[a-oA-O]$/u.test(e.key)) {
      const letter = e.key.toUpperCase();
      const exists = paper.bankedCloze.wordBank.some((w) => w.key === letter);
      if (!exists) return;
      e.preventDefault();
      e.stopPropagation();
      const nextEmpty =
        bankedQs.find((q) => q.number > curNo && !q.selectedKey) ??
        bankedQs.find((q) => q.number !== curNo && !q.selectedKey);
      if (nextEmpty) {
        bankedState.bankedPosFilter = 'all';
        callbacks.onSelectBankedBlank?.(nextEmpty.number);
      }
      callbacks.onAnswerObjective?.(curNo, letter);
    }
  };
}
