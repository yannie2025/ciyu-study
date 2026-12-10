import { el } from '../../dom';
import type {
  ListeningIntensiveProps,
  ListeningPlaybackRate,
  ListeningQuestionGroup,
  ListeningSectionId,
} from '../../types';

export const OPTION_STOP_WORDS = new Set([
  'about', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already', 'always', 'among',
  'another', 'around', 'because', 'before', 'behind', 'being', 'below', 'between', 'both', 'bring',
  'cannot', 'could', 'doing', 'during', 'either', 'enough', 'every', 'first', 'found', 'further',
  'going', 'great', 'having', 'hence', 'however', 'inside', 'instead', 'itself', 'large', 'later',
  'least', 'little', 'making', 'maybe', 'might', 'moreover', 'never', 'nothing', 'often', 'other',
  'others', 'ought', 'people', 'perhaps', 'place', 'point', 'quite', 'rather', 'really', 'right',
  'several', 'shall', 'should', 'since', 'small', 'someone', 'something', 'sometimes', 'still',
  'taking', 'their', 'there', 'these', 'thing', 'things', 'think', 'those', 'though', 'three',
  'through', 'today', 'together', 'toward', 'under', 'until', 'using', 'usually', 'where', 'whether',
  'which', 'while', 'within', 'without', 'woman', 'women', 'would', 'years', 'young',
]);

export function extractOptionKeywords(group: ListeningQuestionGroup | undefined): Set<string> {
  const out = new Set<string>();
  if (!group) return out;
  for (const q of group.questions) {
    for (const opt of q.options) {
      const words = opt.text.toLowerCase().match(/[a-z]{5,}/g) ?? [];
      for (const w of words) {
        if (!OPTION_STOP_WORDS.has(w)) out.add(w);
      }
    }
  }
  return out;
}

export function appendDecoratedEnglishText(
  container: HTMLElement,
  text: string,
  vocabSet: Set<string>,
  optionKwSet: Set<string>,
  highlightOn: boolean,
  clozeOn: boolean,
  revealedSet: Set<string>,
  keyPrefix: string,
  onToggleReveal: (key: string) => void
): void {
  if (!highlightOn && !clozeOn) {
    container.textContent = text;
    return;
  }
  const tokens = text.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/g);
  let clozeBudget = 3;
  let tokenIdx = 0;

  for (const tok of tokens) {
    if (!tok) continue;
    const isWord = /^[A-Za-z]/.test(tok);
    if (!isWord) {
      container.appendChild(document.createTextNode(tok));
      continue;
    }
    const lower = tok.toLowerCase();
    const stem = lower.replace(/(?:ing|ed|es|s)$/u, '');
    const inVocab = vocabSet.has(lower) || (stem.length >= 4 && vocabSet.has(stem));
    const inOption = optionKwSet.has(lower) || (stem.length >= 5 && optionKwSet.has(stem));
    const isLongContent = lower.length >= 7 && !OPTION_STOP_WORDS.has(lower);

    if (clozeOn && clozeBudget > 0 && (inVocab || inOption || isLongContent)) {
      clozeBudget -= 1;
      const key = `${keyPrefix}:${tokenIdx}`;
      const isRevealed = revealedSet.has(key);
      const blank = el(
        'span',
        isRevealed ? 'ciyu-kw-cloze ciyu-kw-cloze--revealed' : 'ciyu-kw-cloze',
        tok
      );
      blank.title = isRevealed ? '点击重新遮蔽该词' : '点击揭晓该核心实词';
      blank.addEventListener('click', (e) => {
        const sel = container.ownerDocument.getSelection();
        if (sel && !sel.isCollapsed) return;
        e.stopPropagation();
        onToggleReveal(key);
      });
      container.appendChild(blank);
      tokenIdx += 1;
      continue;
    }

    if (highlightOn && inVocab) {
      const span = el('span', 'ciyu-kw-vocab', tok);
      span.title = '生词本已收录词汇';
      container.appendChild(span);
    } else if (highlightOn && inOption) {
      const span = el('span', 'ciyu-kw-option', tok);
      span.title = '本题组选项高频关键词（Montero Perez 关键词字幕高亮）';
      container.appendChild(span);
    } else {
      container.appendChild(document.createTextNode(tok));
    }
    tokenIdx += 1;
  }
}

export function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function computeListeningWeightedScore(groups: ReadonlyArray<ListeningQuestionGroup>): {
  correct: number;
  total: number;
  score: number;
  maxScore: number;
} {
  let correct = 0;
  let total = 0;
  let score = 0;
  let maxScore = 0;
  for (const grp of groups) {
    for (const q of grp.questions) {
      const weight = q.number >= 16 ? 14.2 : 7.1;
      total += 1;
      maxScore += weight;
      if (q.selectedKey && q.answerKey && q.selectedKey === q.answerKey) {
        correct += 1;
        score += weight;
      }
    }
  }
  return {
    correct,
    total,
    score: Math.round(score * 10) / 10,
    maxScore: Math.round(maxScore * 10) / 10,
  };
}

export const SECTION_META_CET6: ReadonlyArray<{
  id: ListeningSectionId;
  title: string;
  subtitle: string;
}> = [
  { id: 'A', title: 'Section A', subtitle: '长对话' },
  { id: 'B', title: 'Section B', subtitle: '短文理解' },
  { id: 'C', title: 'Section C', subtitle: '讲座或讲话' },
];

export const SECTION_META_CET4: ReadonlyArray<{
  id: ListeningSectionId;
  title: string;
  subtitle: string;
}> = [
  { id: 'A', title: 'Section A', subtitle: '新闻报道' },
  { id: 'B', title: 'Section B', subtitle: '长对话' },
  { id: 'C', title: 'Section C', subtitle: '短文理解' },
];

export function getSectionMeta(level?: 'cet6' | 'cet4') {
  return level === 'cet4' ? SECTION_META_CET4 : SECTION_META_CET6;
}

export const RATES: ReadonlyArray<ListeningPlaybackRate> = [0.75, 0.85, 1, 1.1, 1.25, 1.5];

export function resolveActiveGroup(p: ListeningIntensiveProps): ListeningQuestionGroup | undefined {
  const sectionGroups = p.groups.filter((g) => g.section === p.activeSection);
  return (
    sectionGroups.find((g) => g.id === p.activeGroupId) ??
    sectionGroups[0] ??
    p.groups[0]
  );
}

export function computeClipWindow(p: ListeningIntensiveProps, grp?: ListeningQuestionGroup) {
  if (p.fullExamMode) {
    const duration = Math.max(1, p.durationSec || 1);
    return { hasGroupClip: false, clipActive: false, startSec: 0, endSec: duration, duration };
  }
  const grpStart = grp?.startSec;
  const grpEnd = grp?.endSec;
  const hasGroupClip =
    typeof grpStart === 'number' &&
    typeof grpEnd === 'number' &&
    grpEnd > grpStart;
  const clipActive = hasGroupClip && (p.clipMode ?? 'group') === 'group';
  const startSec = clipActive ? grpStart : 0;
  const endSec = clipActive ? grpEnd : Math.max(1, p.durationSec || 1);
  const duration = Math.max(1, endSec - startSec);
  return { hasGroupClip, clipActive, startSec, endSec, duration };
}

export function resolveFullExamPhaseText(p: ListeningIntensiveProps): {
  label: string;
  group: ListeningQuestionGroup | null;
  firstStartSec: number | null;
} {
  const firstGrp = p.groups.find((g) => typeof g.startSec === 'number') ?? null;
  const firstStartSec = typeof firstGrp?.startSec === 'number' ? firstGrp.startSec : null;
  const liveGrp =
    p.groups.find((g) => g.id === p.fullExamActiveGroupId) ?? null;
  if (p.fullExamFinished) {
    return { label: '整套听力播放完毕', group: null, firstStartSec };
  }
  if (liveGrp) {
    return {
      label: `Section ${liveGrp.section} · ${liveGrp.title}（${liveGrp.questionRange}）`,
      group: liveGrp,
      firstStartSec,
    };
  }
  if (firstStartSec !== null && p.currentTimeSec < firstStartSec - 1.5) {
    return {
      label: `开头试音与读题说明（第 1 题约 ${formatTime(firstStartSec)} 开始）`,
      group: null,
      firstStartSec,
    };
  }
  return { label: '整套听力连播中', group: null, firstStartSec };
}
