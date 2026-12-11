import { el } from '../../dom';
import { createIcon } from '../../icons';
import type {
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  MistakeQuestionType,
} from '../../types';

export type BankedPosFilter = 'all' | 'n.' | 'v.' | 'adj.' | 'adv.';
export type ReadingSectionTab = 'banked' | 'matching' | 'careful';
export type CompanionSectionTab =
  | 'writing'
  | 'listening'
  | 'banked'
  | 'matching'
  | 'careful'
  | 'translation';

export interface PendingSectionGrade {
  section: ReadingSectionTab;
  missingCount: number;
  firstMissingNo: number | null;
}

export interface CompanionBankedState {
  bankedPosFilter: BankedPosFilter;
  peekedBankWordKey: string | null;
  eliminatedBankWords: Set<string>;
  bankedCollectOpen: boolean;
  bankedCollectSelected: Set<string>;
  bankedRowsExpanded: boolean | null;
}

export interface CompanionAssistState {
  writingRefExpanded: boolean;
  translationRefExpanded: boolean;
  translationDisplayMode: 'zh' | 'bilingual';
}

export interface MistakeControlPayload {
  paperId: string;
  questionNumber: number;
  blockId: string;
  questionType: MistakeQuestionType;
  stemPreview: string;
  myAnswer: string;
  correctAnswer: string;
  options?: Array<{ key: string; text: string }>;
}

export function stripBankedDirections(paragraph: string): string {
  return String(paragraph || '')
    .replace(
      /^(?:Directions\s*:\s*)?(?:In this section[\s\S]*?)?select one word for each blank[\s\S]*?(?:more than once|only once)\.\s*/iu,
      ''
    )
    .trim();
}

export function splitBankedSentences(paragraph: string): string[] {
  const clean = String(paragraph || '').replace(/\s+/gu, ' ').trim();
  if (!clean) return [];
  const raw = clean.replace(/([.!?]["”’）)]?)\s+(?=[A-Z“"‘'〔])/gu, '$1\n').split('\n');
  const out: string[] = [];
  for (const part of raw) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (
      out.length > 0 &&
      /\b(?:U\.S|U\.K|Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|No)\.$/.test(out[out.length - 1])
    ) {
      out[out.length - 1] = `${out[out.length - 1]} ${trimmed}`;
    } else {
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : [clean];
}

export function inferPosFallback(word: string): Array<'n.' | 'v.' | 'adj.' | 'adv.'> {
  const w = String(word || '').trim().toLowerCase();
  const out = new Set<'n.' | 'v.' | 'adj.' | 'adv.'>();
  if (w.endsWith('ly') && w.length > 4) out.add('adv.');
  if (/(?:tion|sion|ment|ness|ity|ance|ence|ship|ism|ist|ure|dom|hood|logy)$/u.test(w)) out.add('n.');
  if (/(?:ous|ive|ful|less|able|ible|al|ic|ary|ory|ent|ant)$/u.test(w)) out.add('adj.');
  if (/(?:ize|ise|ify|ate|ed|ing)$/u.test(w)) out.add('v.');
  if (w.endsWith('ed') || w.endsWith('ing')) out.add('adj.');
  return [...out];
}

export function analyzeBlankCue(
  sentence: string,
  blankNo: number
): { targetPos: BankedPosFilter; label: string; reason: string } {
  const token = `〔${blankNo}〕`;
  const idx = sentence.indexOf(token);
  if (idx < 0) {
    return {
      targetPos: 'all',
      label: '语境判断',
      reason: '结合前后句主谓结构与逻辑关系选择词性与词义。',
    };
  }
  const before = sentence.slice(0, idx).trim();
  const after = sentence.slice(idx + token.length).trim();
  const prevWord = (before.match(/([A-Za-z'-]+)\s*$/u)?.[1] || '').toLowerCase();
  const nextWord = (after.match(/^([A-Za-z'-]+)/u)?.[1] || '').toLowerCase();

  if (/\b(?:to|will|would|shall|should|can|could|may|might|must|do|does|did)\s*$/iu.test(before)) {
    return { targetPos: 'v.', label: '动词原形 v.', reason: `空格前有「${prevWord}」，优先寻找动词原形。` };
  }
  if (/\b(?:is|are|was|were|be|been|being|become|became|seem|seems|remain|remains|feel|feels)\s*$/iu.test(before)) {
    return {
      targetPos: 'adj.',
      label: '形容词 / 分词',
      reason: `系动词「${prevWord}」后常接形容词、过去分词（被动）或现在分词。`,
    };
  }
  if (/\b(?:has|have|had)\s+(?:been\s+)?$/iu.test(before)) {
    return { targetPos: 'v.', label: '过去分词 v.-ed', reason: '完成时助动词 have/has/had 后需填动词过去分词。' };
  }
  if (
    /\b(?:a|an|the|this|that|these|those|my|your|his|her|its|our|their|some|any|many|few|several|no|every|each)\s*$/iu.test(
      before
    )
  ) {
    if (
      /^(?:(?:of|in|on|at|to|for|with|by|from|that|which|who|and|or|but|is|are|was|were)\b|[,.;:!?])/iu.test(after) ||
      !nextWord
    ) {
      return { targetPos: 'n.', label: '名词 n.', reason: `限定词「${prevWord}」后紧接介词或句尾，空格应填名词。` };
    }
    return {
      targetPos: 'adj.',
      label: '形容词 / 名词',
      reason: `限定词「${prevWord}」与「${nextWord}」之间，常填形容词作定语或复合名词。`,
    };
  }
  if (/\b(?:very|more|most|less|quite|rather|extremely|highly|deeply|increasingly|so|too)\s*$/iu.test(before)) {
    return { targetPos: 'adj.', label: '形容词 / 副词', reason: `程度副词「${prevWord}」后常修饰形容词或副词。` };
  }
  if (
    /\b(?:in|on|at|by|for|with|without|from|about|through|during|into|of|after|before|when|while)\s*$/iu.test(before)
  ) {
    const endsAfter =
      !nextWord ||
      /^(?:(?:of|in|on|at|to|for|with|by|from|that|which|who|and|or|but|is|are|was|were)\b|[,.;:!?])/iu.test(after);
    if (!endsAfter) {
      return {
        targetPos: 'adj.',
        label: '形容词 / 名词',
        reason: `介词「${prevWord}」与「${nextWord}」之间，常填形容词修饰后面名词。`,
      };
    }
    return { targetPos: 'n.', label: '名词 / 动名词', reason: `介词/连词「${prevWord}」后常接名词或 -ing 形式。` };
  }
  return {
    targetPos: 'all',
    label: '结合句意',
    reason: '先判断空缺成分（主/谓/宾/定/状），再用词性筛选缩小范围。',
  };
}

export function buildMistakeControl(
  props: ExamWorkspaceProps,
  callbacks: ExamWorkspaceCallbacks,
  payload: MistakeControlPayload
): HTMLElement {
  const existing = props.mistakeByQuestion[payload.questionNumber];
  if (existing) {
    const btn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
    btn.type = 'button';
    btn.append(createIcon('flag', 'sm'), el('span', undefined, '已收错题'));
    btn.addEventListener('click', () => callbacks.onViewMistakeRecord?.(existing));
    return btn;
  }
  const btn = el('button', 'ciyu-mini-btn');
  btn.type = 'button';
  btn.append(createIcon('plus', 'sm'), el('span', undefined, '错题'));
  btn.addEventListener('click', () => callbacks.onAddQuestionToMistakes?.(payload));
  return btn;
}
