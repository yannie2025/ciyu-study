import type {
  Cet6AudioAvailability,
  Cet6PaperStatus,
  ExamPaperSectionId,
} from '../../types';

export function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function statusTag(status: Cet6PaperStatus): { label: string; cls: string } {
  switch (status) {
    case 'downloaded':
      return { label: '已导入', cls: 'ciyu-badge ciyu-badge--ok' };
    case 'downloading':
      return { label: '导入中…', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'error':
      return { label: '下载失败', cls: 'ciyu-badge ciyu-badge--error' };
    case 'not_downloaded':
    default:
      return { label: '未导入', cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

export function audioTag(audio: Cet6AudioAvailability): { label: string; cls: string } {
  switch (audio) {
    case 'local_ready':
      return { label: '听力就绪', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'link_only':
      return { label: '在线音频', cls: 'ciyu-badge ciyu-badge--neutral' };
    case 'unverified_transcript':
      return { label: '原文待核对', cls: 'ciyu-badge ciyu-badge--warn' };
    case 'audio_error':
      return { label: '音频异常', cls: 'ciyu-badge ciyu-badge--error' };
    case 'no_audio':
    default:
      return { label: '无听力音频', cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

export const TOC_ITEMS: ReadonlyArray<{ id: ExamPaperSectionId; label: string }> = [
  { id: 'writing', label: '写作' },
  { id: 'listening', label: '听力' },
  { id: 'banked', label: '选词填空' },
  { id: 'matching', label: '段落匹配' },
  { id: 'careful', label: '仔细阅读' },
  { id: 'translation', label: '翻译' },
  { id: 'answers', label: '参考答案' },
];

export type BankedPosTag = 'n.' | 'v.' | 'adj.' | 'adv.';
export type BankedPosFilter = 'all' | BankedPosTag;

export interface BankedBlankCue {
  targetPos: BankedPosFilter;
  label: string;
  reason: string;
}

export function stripBankedDirectionsBoilerplate(paragraph: string): string {
  const raw = String(paragraph || '').trim();
  if (!raw) return '';
  // 清洗上游试卷解析时偶发混入第一段开头的 Directions 模板句
  const cleaned = raw.replace(
    /^(?:directions\s*:\s*)?(?:in this section[\s\S]{0,260}?)?select one word for each blank[\s\S]{0,520}?(?:more than once|only once)\.\s*/iu,
    ''
  );
  return cleaned.trim() || raw;
}

export function splitBankedSentences(paragraph: string): string[] {
  const raw = String(paragraph || '').trim();
  if (!raw) return [];
  const ABBR = /(?:Mr|Mrs|Ms|Dr|Prof|Jr|Sr|St|vs|etc|e\.g|i\.e|U\.S|U\.K|No|Fig|Vol)\.$/u;
  const out: string[] = [];
  let buf = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    buf += ch;
    if ((ch === '.' || ch === '!' || ch === '?') && i + 1 < raw.length) {
      let nextIdx = i + 1;
      while (nextIdx < raw.length && /["”'’)\]]/u.test(raw[nextIdx])) {
        buf += raw[nextIdx];
        i = nextIdx;
        nextIdx++;
      }
      if (nextIdx < raw.length && /\s/u.test(raw[nextIdx])) {
        const trimmed = buf.trim();
        if (ch === '.' && (ABBR.test(trimmed) || /\b[A-Z]\.$/u.test(trimmed))) continue;
        out.push(trimmed);
        buf = '';
      }
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.length ? out : [raw];
}

export function inferBankedPosFallback(word: string): BankedPosTag[] {
  const w = String(word || '').trim().toLowerCase();
  if (!/^[a-z-]+$/u.test(w)) return [];
  if (w.endsWith('ly') && w.length > 4) return ['adv.'];
  if (/(?:tion|sion|ment|ness|ity|ship|ance|ence|ism|ist)$/u.test(w)) return ['n.'];
  if (/(?:ous|ive|ful|less|able|ible|al|ic)$/u.test(w)) return ['adj.'];
  if (/(?:ize|ise|ify|ate)$/u.test(w)) return ['v.'];
  if (/(?:ed|ing)$/u.test(w)) return ['v.', 'adj.'];
  return [];
}

export function analyzeBlankCueLocal(sentenceWithBlank: string, blankNumber: number): BankedBlankCue {
  const text = String(sentenceWithBlank || '');
  const markerRe = new RegExp(`(?:〔${blankNumber}〕|\\(${blankNumber}\\)|__${blankNumber}__)`, 'u');
  const m = markerRe.exec(text);
  if (!m) {
    return {
      targetPos: 'all',
      label: '结合主谓结构判断词性',
      reason: '先找本句主语和谓语动词，再看空格充当的语法成分。',
    };
  }
  const before = text.slice(0, m.index).trim();
  const after = text.slice(m.index + m[0].length).trim();
  const prevWords = (before.match(/[A-Za-z'’-]+/gu) || []).map((w) => w.toLowerCase());
  const nextWords = (after.match(/[A-Za-z'’-]+/gu) || []).map((w) => w.toLowerCase());
  const prev1 = prevWords[prevWords.length - 1] || '';
  const prev2 = prevWords[prevWords.length - 2] || '';
  const next1 = nextWords[0] || '';
  const nextChar = after.charAt(0);
  const atStart = prevWords.length === 0;

  const MODALS = new Set(['can', 'could', 'may', 'might', 'must', 'shall', 'should', 'will', 'would', 'do', 'does', 'did', 'cannot', "don't", "doesn't", "didn't", "won't", "can't", "shouldn't"]);
  const DETS = new Set(['a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'some', 'any', 'each', 'every', 'many', 'much', 'several', 'such', 'no']);
  const BE_VERBS = new Set(['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being']);
  const LINK_VERBS = new Set(['become', 'becomes', 'became', 'remain', 'remains', 'remained', 'seem', 'seems', 'seemed', 'appear', 'appears', 'feel', 'feels', 'felt', 'look', 'looks', 'grow', 'grew', 'stay', 'stays']);
  const DEGREE_ADVS = new Set(['very', 'so', 'quite', 'rather', 'more', 'most', 'less', 'least', 'extremely', 'highly', 'increasingly', 'particularly', 'especially', 'too', 'fairly', 'remarkably']);
  const PREPS = new Set(['of', 'in', 'on', 'at', 'for', 'with', 'without', 'by', 'from', 'about', 'into', 'onto', 'through', 'during', 'between', 'among', 'under', 'over', 'against', 'toward', 'towards', 'as']);
  const HAVE_VERBS = new Set(['have', 'has', 'had', 'having']);

  if (atStart && nextChar === ',') {
    return { targetPos: 'adv.', label: '大概率缺副词 (adv.)', reason: '句首紧跟逗号，多为修饰整句的副词。' };
  }
  if (prev1 === 'to' && !PREPS.has(next1) && next1 && !DETS.has(next1)) {
    return { targetPos: 'v.', label: '大概率缺动词原形 (v.)', reason: 'to 不定式后常接动词原形（若后接介词短语也可能为名词）。' };
  }
  if (MODALS.has(prev1) || (prev1 === 'not' && MODALS.has(prev2))) {
    return { targetPos: 'v.', label: '大概率缺动词原形 (v.)', reason: `情态/助动词「${MODALS.has(prev1) ? prev1 : prev2}」后优先填动词原形。` };
  }
  if (HAVE_VERBS.has(prev1) || (prev1 === 'not' && HAVE_VERBS.has(prev2))) {
    return { targetPos: 'v.', label: '大概率缺过去分词 (v.-ed)', reason: 'have/has/had 后常接过去分词构成完成时。' };
  }
  if (BE_VERBS.has(prev1) && ['by', 'to', 'with', 'in', 'as', 'from'].includes(next1)) {
    return { targetPos: 'v.', label: '大概率缺过去分词 / 形容词', reason: `「${prev1} + 空 + ${next1}」常见被动语态或系表固定搭配。` };
  }
  if (DEGREE_ADVS.has(prev1) || LINK_VERBS.has(prev1) || BE_VERBS.has(prev1)) {
    return { targetPos: 'adj.', label: '大概率缺形容词 (adj.)', reason: `「${prev1}」后常接形容词作表语或定语（若后已有形容词则选副词）。` };
  }
  if (DETS.has(prev1)) {
    const ends = !next1 || PREPS.has(next1) || ['and', 'or', 'but', 'that', 'which', 'who', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'can', 'will', 'would'].includes(next1) || /[,.;:!?]/u.test(nextChar);
    if (ends) {
      return { targetPos: 'n.', label: '大概率缺名词 (n.)', reason: `限定词「${prev1}」后且紧跟介词/谓语/标点，必为中心名词。` };
    }
    return { targetPos: 'adj.', label: '缺形容词 (adj.) 或名词 (n.)', reason: `位于「${prev1}」与「${next1}」之间：若后词是名词则填形容词修饰它。` };
  }
  if (PREPS.has(prev1)) {
    const endsAfter =
      !next1 ||
      PREPS.has(next1) ||
      ['and', 'or', 'but', 'that', 'which', 'who', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'can', 'will', 'would'].includes(next1) ||
      /[,.;:!?]/u.test(nextChar);
    if (!endsAfter) {
      return {
        targetPos: 'adj.',
        label: '大概率缺形容词 (adj.) 或名词',
        reason: `介词「${prev1}」与「${next1}」之间，常填形容词修饰后面名词（如 into active inquiry）。`,
      };
    }
    return { targetPos: 'n.', label: '大概率缺名词 (n.) 或动名词', reason: `介词「${prev1}」后需接名词性成分或 -ing 动名词作宾语。` };
  }
  if (prev1 && /(?:ed|ing)$/u.test(next1) && !DETS.has(prev1)) {
    return { targetPos: 'adv.', label: '大概率缺副词 (adv.)', reason: `位于动词/分词「${next1}」前，常填副词修饰动作或状态。` };
  }
  return {
    targetPos: 'all',
    label: '先判主谓结构定词性',
    reason: `前词「${prev1 || '句首'}」· 后词「${next1 || '句末'}」：先找本句谓语动词，再定空缺成分。`,
  };
}
