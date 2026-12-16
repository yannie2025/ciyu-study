const WORD_PACKS = [
  { id: 'common', label: '常用英汉词库', count: 27466, sourceLabel: 'ECDICT 核心 24k · 内置' },
  { id: 'oxford3000', label: '牛津 3000 核心词', count: 3461, sourceLabel: 'ECDICT Oxford 3000 · 可下载' },
  { id: 'collins', label: '柯林斯星级核心词', count: 13607, sourceLabel: 'ECDICT Collins 1–5★ · 可下载' },
  { id: 'extended', label: '外刊原著进阶词库', count: 29497, sourceLabel: 'ECDICT 24k–60k 频段 · 可下载' },
  { id: 'zk', label: '中考英语', count: 1601, sourceLabel: 'ECDICT 中考大纲 · 可下载' },
  { id: 'gk', label: '高考英语', count: 3674, sourceLabel: 'ECDICT 高考大纲 · 可下载' },
  { id: 'cet4', label: '大学英语四级 CET-4', count: 3846, sourceLabel: 'ECDICT 四级核心 · 可下载' },
  { id: 'cet6', label: '大学英语六级 CET-6', count: 5406, sourceLabel: 'ECDICT 六级核心 · 内置' },
  { id: 'ky', label: '考研英语', count: 4801, sourceLabel: 'ECDICT 考研核心 · 可下载' },
  { id: 'sat', label: 'SAT 核心词库', count: 4448, sourceLabel: 'SAT 词表 × ECDICT · 可下载' },
  { id: 'ielts', label: '雅思 IELTS', count: 5040, sourceLabel: 'ECDICT 雅思核心 · 可下载' },
  { id: 'toefl', label: '托福 TOEFL', count: 6974, sourceLabel: 'ECDICT 托福核心 · 可下载' },
  { id: 'gre', label: 'GRE 核心词库', count: 7504, sourceLabel: 'ECDICT GRE 核心 · 可下载' },
  { id: 'cs', label: '计算机与编程英语', count: 7000, sourceLabel: 'ECDICT [计] 专业精选 · 可下载' },
  { id: 'econ', label: '经济与商务金融', count: 6500, sourceLabel: 'ECDICT [经/商] 专业精选 · 可下载' },
  { id: 'law', label: '法律与政经文献', count: 5500, sourceLabel: 'ECDICT [法] 专业精选 · 可下载' },
  { id: 'med', label: '医学与生命科学', count: 7500, sourceLabel: 'ECDICT [医/生] 专业精选 · 可下载' },
  { id: 'stem', label: '理工与化电工程', count: 7500, sourceLabel: 'ECDICT [化/电/物/数] 精选 · 可下载' },
];
const FORM_LABELS = {
  p: '过去式', d: '过去分词', i: '现在分词', 3: '第三人称',
  r: '比较级', t: '最高级', s: '复数', 0: '原形',
};

function dictionaryKey(value) {
  return value.normalize('NFKC').toLowerCase().trim()
    .replace(/[‘’]/gu, "'").replace(/^[("'“]+|[.!?,;:)"'”]+$/gu, '').replace(/\s+/gu, ' ');
}

async function gunzipBytesToUtf8(bin) {
  const bytes = bin instanceof Uint8Array ? bin : new Uint8Array(bin);
  if (typeof require === 'function' && typeof Buffer !== 'undefined') {
    try {
      const zlib = require('zlib');
      if (typeof zlib?.gunzipSync === 'function') {
        return zlib.gunzipSync(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)).toString('utf8');
      }
    } catch (err) {
      ciyuDiagLog('dict:gunzipNode', err);
    }
  }
  if (typeof DecompressionStream === 'function' && typeof Response === 'function' && typeof Blob === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }
  throw new Error('当前环境不支持 gzip 解压（iPadOS 需升级至 16.4 及以上版本）。');
}

async function gzipUtf8ToArrayBuffer(text) {
  if (typeof require === 'function' && typeof Buffer !== 'undefined') {
    try {
      const zlib = require('zlib');
      if (typeof zlib?.gzipSync === 'function') {
        const compressed = zlib.gzipSync(Buffer.from(text, 'utf8'), { level: 9 });
        return compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength);
      }
    } catch (err) {
      ciyuDiagLog('dict:gzipNode', err);
    }
  }
  if (typeof CompressionStream === 'function' && typeof Response === 'function' && typeof Blob === 'function') {
    const stream = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('gzip'));
    return await new Response(stream).arrayBuffer();
  }
  return null;
}

const WORD_PREFIX_RULES = [
  ['counter', 'counter-（前缀：反、对抗）'],
  ['inter', 'inter-（前缀：在……之间、相互）'],
  ['trans', 'trans-（前缀：跨越、转变）'],
  ['super', 'super-（前缀：超级、在……之上）'],
  ['under', 'under-（前缀：在……之下、不足）'],
  ['multi', 'multi-（前缀：多、多种）'],
  ['over', 'over-（前缀：过度、在……之上）'],
  ['anti', 'anti-（前缀：反、抗）'],
  ['auto', 'auto-（前缀：自动、自身）'],
  ['semi', 'semi-（前缀：半、部分）'],
  ['post', 'post-（前缀：在……之后）'],
  ['fore', 'fore-（前缀：预先、在前）'],
  ['pre', 'pre-（前缀：预先、在……之前）'],
  ['dis', 'dis-（前缀：否定、分离）'],
  ['mis', 'mis-（前缀：错误、不当）'],
  ['non', 'non-（前缀：非、不）'],
  ['out', 'out-（前缀：超过、向外）'],
  ['sub', 'sub-（前缀：次、在……之下）'],
  ['un', 'un-（前缀：不、否定、反向）'],
  ['in', 'in-（前缀：不、无；向内）'],
  ['im', 'im-（前缀：不、无；向内）'],
  ['re', 're-（前缀：再、重新、回）'],
  ['de', 'de-（前缀：去除、向下、反向）'],
  ['co', 'co-（前缀：共同、一起）'],
];

/** @type {Array<[string, string, (s: string) => string[]]>} */
const WORD_SUFFIX_RULES = [
  ['osity', '-osity（名词后缀，表性质、状态）', s => [s + 'ous', s + 'ose', s]],
  ['bility', '-bility（名词后缀，表能力、可能性）', s => [s + 'ble', s]],
  ['icity', '-icity（名词后缀，表性质、状态）', s => [s + 'ic', s + 'ical', s + 'e', s]],
  ['ation', '-ation（名词后缀，表行为、过程或结果）', s => [s + 'ate', s + 'e', s]],
  ['ition', '-ition（名词后缀，表行为、状态）', s => [s + 'ite', s + 'e', s]],
  ['ously', '-ously（副词后缀，表……地）', s => [s + 'ous', s + 'osity', s]],
  ['tion', '-tion（名词后缀，表行为、状态或结果）', s => [s + 'te', s + 't', s + 'ce', s + 'e', s]],
  ['sion', '-sion（名词后缀，表行为、状态）', s => [s + 'de', s + 'd', s + 'se', s + 's', s + 't', s]],
  ['ence', '-ence（名词后缀，表性质、状态）', s => [s + 'ent', s + 'e', s]],
  ['ance', '-ance（名词后缀，表性质、行为）', s => [s + 'ant', s + 'e', s]],
  ['ency', '-ency（名词后缀，表性质、状态）', s => [s + 'ent', s + 'ence', s]],
  ['ancy', '-ancy（名词后缀，表性质、状态）', s => [s + 'ant', s + 'ance', s]],
  ['ment', '-ment（名词后缀，表行为、结果）', s => [s, s + 'e']],
  ['ness', '-ness（名词后缀，表性质、状态）', s => (s.endsWith('i') ? [s.slice(0, -1) + 'y', s] : [s, s + 'e'])],
  ['ally', '-ally（副词后缀，表……地）', s => [s + 'al', s + 'ic', s]],
  ['ical', '-ical（形容词后缀，表……的）', s => [s + 'ic', s + 'y', s]],
  ['able', '-able（形容词后缀，表可……的、能够……的）', s => [s, s + 'e']],
  ['ible', '-ible（形容词后缀，表可……的）', s => [s, s + 'e']],
  ['tive', '-tive（形容词后缀，表有……倾向的）', s => [s + 'te', s + 't', s + 'ce', s]],
  ['sive', '-sive（形容词后缀，表有……性质的）', s => [s + 'de', s + 'se', s + 's', s]],
  ['ious', '-ious（形容词后缀，表充满……的）', s => [s + 'y', s + 'e', s + 'ion', s]],
  ['eous', '-eous（形容词后缀，表具有……性质的）', s => [s + 'e', s]],
  ['less', '-less（形容词后缀，表无……的）', s => (s.endsWith('i') ? [s.slice(0, -1) + 'y', s] : [s])],
  ['ship', '-ship（名词后缀，表身份、关系、技能）', s => [s]],
  ['hood', '-hood（名词后缀，表时期、身份、状态）', s => [s]],
  ['ily', '-ily（副词后缀，表……地）', s => [s + 'y', s]],
  ['ity', '-ity（名词后缀，表性质、状态）', s => [s, s + 'e', s + 'ous', s + 'al']],
  ['ous', '-ous（形容词后缀，表充满……的、具有……性质的）', s => [s, s + 'e', s + 'y', s + 'osity']],
  ['ful', '-ful（形容词后缀，表充满……的）', s => (s.endsWith('i') ? [s.slice(0, -1) + 'y', s] : [s])],
  ['ive', '-ive（形容词后缀，表有……倾向的）', s => [s, s + 'e']],
  ['ize', '-ize（动词后缀，表使……化）', s => [s, s + 'e', s + 'y']],
  ['ise', '-ise（动词后缀，表使……化）', s => [s, s + 'e', s + 'y']],
  ['ify', '-ify（动词后缀，表使成为……）', s => [s, s + 'e', s + 'y']],
  ['ate', '-ate（动词/形容词后缀，表使……、具有……的）', s => [s, s + 'e']],
  ['ism', '-ism（名词后缀，表主义、学说、现象）', s => [s, s + 'e']],
  ['ist', '-ist（名词后缀，表从事……的人）', s => [s, s + 'e', s + 'y']],
  ['ent', '-ent（形容词/名词后缀，表……的/人）', s => [s + 'ence', s + 'ency', s]],
  ['ant', '-ant（形容词/名词后缀，表……的/人）', s => [s + 'ance', s + 'ancy', s]],
  ['ic', '-ic（形容词后缀，表……的）', s => [s, s + 'y', s + 'e']],
  ['al', '-al（形容词/名词后缀，表……的）', s => [s, s + 'e', s + 'y']],
  ['ly', '-ly（副词/形容词后缀，表……地）', s => [s, s + 'le', s + 'e']],
  ['er', '-er（名词后缀，表人/物）', s => [s, s + 'e']],
  ['or', '-or（名词后缀，表人/物）', s => [s, s + 'e']],
];

function compactDictGloss(rawTranslation) {
  const firstLine = String(rawTranslation || '').split(/\r?\n/u)[0].trim();
  const normalized = firstLine
    .replace(/^a\.\s+/u, 'adj. ')
    .replace(/^ad\.\s+/u, 'adv. ')
    .replace(/\s+/gu, ' ')
    .trim();
  return normalized.length > 42 ? normalized.slice(0, 41).trimEnd() + '…' : normalized;
}

function expandFamilyCandidates(stem) {
  const out = new Set();
  if (!stem || stem.length < 3) return out;
  const noE = stem.endsWith('e') && stem.length > 3 ? stem.slice(0, -1) : stem;
  const yToI = stem.endsWith('y') && stem.length > 3 ? stem.slice(0, -1) + 'i' : '';
  const add = w => { if (w && w.length >= 3) out.add(w); };

  add(stem);
  const directSuffixes = [
    'ly', 'ness', 'ment', 'ful', 'less', 'able', 'ible', 'al', 'ic', 'ical',
    'ous', 'ious', 'ive', 'er', 'or', 'ist', 'ism', 'ity', 'ty', 'ship',
    'ize', 'ise', 'ify', 'ate', 'ion', 'tion', 'ation', 'sion', 'ence', 'ance', 'ent', 'ant',
    'ory', 'ary', 'ual', 'ian', 'ure', 'age', 'ed', 'ing',
  ];
  for (const sf of directSuffixes) {
    add(stem + sf);
    if (noE !== stem) add(noE + sf);
  }
  const familyPrefixes = [
    'un', 'in', 'im', 'il', 'ir', 'dis', 'non', 're', 'mis',
    'over', 'under', 'pre', 'co', 'sub', 'inter',
  ];
  if (stem.length >= 4) {
    for (const pf of familyPrefixes) {
      add(pf + stem);
    }
  }
  if (yToI) {
    for (const sf of ['ly', 'ness', 'ful', 'less', 'ous', 'al', 'cation', 'fy', 'ty']) add(yToI + sf);
  }
  if (stem.endsWith('ous') && stem.length > 5) {
    const core = stem.slice(0, -3);
    add(core + 'osity');
    add(core + 'ously');
    add(core + 'ousness');
  }
  if (stem.endsWith('ble') && stem.length > 4) {
    const core = stem.slice(0, -3);
    add(core + 'bility');
    add(core + 'bly');
  }
  if ((stem.endsWith('ent') || stem.endsWith('ant')) && stem.length > 4) {
    const core = stem.slice(0, -1);
    add(core + 'ce');
    add(core + 'cy');
    add(stem + 'ly');
  }
  if (stem.endsWith('ce') && stem.length > 4) {
    const core = stem.slice(0, -2);
    add(core + 'ct');
    add(core + 'ction');
    add(core + 'ctive');
    add(core + 'ctivity');
  }
  if (stem.endsWith('ct') && stem.length > 4) {
    add(stem + 'ion');
    add(stem + 'ive');
    add(stem + 'ively');
    add(stem + 'ivity');
    add(stem.slice(0, -2) + 'ce');
  }
  if (stem.endsWith('ate') && stem.length > 4) {
    const core = stem.slice(0, -1);
    add(core + 'ion');
    add(core + 'ional');
    add(core + 'ive');
    add(core + 'or');
    add(core + 'ed');
  }
  for (const pf of ['un', 'in', 'im', 'dis', 're', 'non']) {
    add(pf + stem);
  }
  return out;
}

const QWERTY_NEIGHBORS = {
  q: 'wa', w: 'qeas', e: 'wrds', r: 'etdf', t: 'ryfg', y: 'tugh', u: 'yihj', i: 'uojk', o: 'ipkl', p: 'ol',
  a: 'qwsz', s: 'qwedxz', d: 'erfcxs', f: 'rtgvcd', g: 'tyhbvf', h: 'yujnbg', j: 'uikmnh', k: 'iolmj', l: 'opk',
  z: 'asx', x: 'zsdc', c: 'xdfv', v: 'cfgb', b: 'vghn', n: 'bhjm', m: 'njk',
};
const VOWEL_CHARS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

function letterBitmask(word) {
  let mask = 0;
  for (let i = 0; i < word.length; i++) {
    const code = word.charCodeAt(i) - 97;
    if (code >= 0 && code < 26) mask |= (1 << code);
  }
  return mask;
}

function popcount32(x) {
  let v = x | 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function phoneticSkeleton(word) {
  let s = word.toLowerCase().replace(/[^a-z]/g, '');
  if (s.length <= 2) return s;
  s = s
    .replace(/^kn/, 'n')
    .replace(/^wr/, 'r')
    .replace(/^ps/, 's')
    .replace(/^wh/, 'w')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/(?:tion|sion|cion)/g, 'shn')
    .replace(/(?:tial|cial)/g, 'shl')
    .replace(/(?:ious|eous)/g, 'us')
    .replace(/(?:able|ible)/g, 'bl')
    .replace(/(?:ance|ence)/g, 'ns')
    .replace(/(?:ant|ent)/g, 'nt')
    .replace(/([a-z])\1+/g, '$1');
  if (s.length <= 3) return s;
  return s[0] + s.slice(1).replace(/[aeiouy]+/g, 'a');
}

const _edPrev2 = new Float64Array(48);
const _edPrev1 = new Float64Array(48);
const _edCurr = new Float64Array(48);

// 预计算 26×26 小写字母替换代价矩阵（消除内层 DP 循环里的 Set / includes 查表开销，与原代价数学等价）
const _SUB_COST = (() => {
  const tbl = new Float64Array(26 * 26);
  for (let i = 0; i < 26; i++) {
    const chA = String.fromCharCode(97 + i);
    const vowelA = VOWEL_CHARS.has(chA);
    const neighborsA = QWERTY_NEIGHBORS[chA] || '';
    for (let j = 0; j < 26; j++) {
      if (i === j) {
        tbl[i * 26 + j] = 0;
      } else {
        const chB = String.fromCharCode(97 + j);
        if (vowelA && VOWEL_CHARS.has(chB)) tbl[i * 26 + j] = 0.62;
        else if (neighborsA.includes(chB)) tbl[i * 26 + j] = 0.72;
        else tbl[i * 26 + j] = 1.0;
      }
    }
  }
  return tbl;
})();

function weightedEditDistance(a, b, maxCost) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) * 0.5 > maxCost || n >= 47) return maxCost + 1;
  let prev2 = _edPrev2;
  let prev1 = _edPrev1;
  let curr = _edCurr;
  prev1[0] = 0;
  for (let j = 1; j <= n; j++) {
    prev1[j] = prev1[j - 1] + (j > 1 && b.charCodeAt(j - 1) === b.charCodeAt(j - 2) ? 0.5 : 1.0);
  }
  for (let i = 1; i <= m; i++) {
    const ca = a.charCodeAt(i - 1);
    const caPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    const delCost = ca === caPrev ? 0.5 : 1.0;
    const caIdx = ca - 97;
    const caIsLower = caIdx >= 0 && caIdx < 26;
    const rowOff = caIdx * 26;
    curr[0] = prev1[0] + delCost;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cb = b.charCodeAt(j - 1);
      const cbPrev = j > 1 ? b.charCodeAt(j - 2) : -1;
      let subCost = 0;
      if (ca !== cb) {
        const cbIdx = cb - 97;
        subCost = (caIsLower && cbIdx >= 0 && cbIdx < 26) ? _SUB_COST[rowOff + cbIdx] : 1.0;
      }
      const insCost = cb === cbPrev ? 0.5 : 1.0;
      let best = prev1[j] + delCost;
      const ins = curr[j - 1] + insCost;
      if (ins < best) best = ins;
      const sub = prev1[j - 1] + subCost;
      if (sub < best) best = sub;
      if (i > 1 && j > 1 && ca === cbPrev && caPrev === cb) {
        const trans = prev2[j - 2] + 0.68;
        if (trans < best) best = trans;
      }
      curr[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > maxCost) return maxCost + 1;
    const tmp = prev2;
    prev2 = prev1;
    prev1 = curr;
    curr = tmp;
  }
  return prev1[n];
}

const CORE_EXAM_PACKS = new Set(['cet4', 'cet6', 'ky', 'ielts', 'toefl', 'gk']);
const ZH_POS_PREFIX_RE = /^(n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|art|num|int|aux|modal|pl|abbr)\.\s*/iu;
const ZH_DOMAIN_PREFIX_RE = /^\[[^\]]+\]\s*/u;
const ZH_ABBR_PREFIX_RE = /^abbr\./iu;
const ZH_PAREN_NOTE_RE = /[（(][^）)]*[）)]/gu;
const ZH_LINE_SPLIT_RE = /\r?\n/u;
const ZH_SEG_SPLIT_RE = /[,，;；、]+/u;
const ZH_A_PREFIX_RE = /^a\.\s+/u;
const ZH_AD_PREFIX_RE = /^ad\.\s+/u;
const ZH_SPACE_RE = /\s+/gu;
const ZH_TRAILING_DE_RE = /[的地]$/u;
const ZH_HAN_RE = /\p{Script=Han}/u;
const SUGGEST_WORD_RE = /^[a-z][a-z'-]{0,38}$/u;
const ZH_WORD_RE = /^[a-z][a-z' -]{0,44}$/u;
const ASCII_ALPHA_RE = /^[a-z]+$/;

function normalizeZhLookupQuery(value) {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .replace(/^[，。！？、；：“”"'‘’（）()【】\[\]\s]+|[，。！？、；：“”"'‘’（）()【】\[\]\s]+$/gu, '')
    .replace(/\s+/gu, ' ');
}

function isChineseLookupQuery(value) {
  const cleaned = normalizeZhLookupQuery(value);
  if (!cleaned || cleaned.length > 24) return false;
  const hanMatches = cleaned.match(/\p{Script=Han}/gu);
  if (!hanMatches || hanMatches.length === 0) return false;
  if (/[a-zA-Z]{2,}/u.test(cleaned)) return false;
  if (/[。！？!?].*\p{Script=Han}/u.test(cleaned)) return false;
  // 与 isSentenceQuery 对齐：>= 7 汉字或 >= 4 汉字且含标点直接判定为汉译英整句，避免落入词典反查死角
  if (hanMatches.length >= 7) return false;
  if (hanMatches.length >= 4 && /[，。！？、；：,.;!?\n\r]/u.test(cleaned)) return false;
  return true;
}

function normalizePosTag(rawPos) {
  const low = String(rawPos || '').toLowerCase();
  if (low === 'a.') return 'adj.';
  if (low === 'ad.') return 'adv.';
  return low;
}

function posToBucket(normPos) {
  if (normPos === 'n.' || normPos === 'pl.') return 'n.';
  if (normPos === 'v.' || normPos === 'vt.' || normPos === 'vi.' || normPos === 'aux.' || normPos === 'modal.') return 'v.';
  if (normPos === 'adj.') return 'adj.';
  if (normPos === 'adv.') return 'adv.';
  return 'other';
}

function parseZhTranslationLines(rawTranslation) {
  const rawStr = String(rawTranslation || '');
  if (!rawStr) return [];
  const rawLines = rawStr.split(ZH_LINE_SPLIT_RE);
  const parsed = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;
    const isDomain = ZH_DOMAIN_PREFIX_RE.test(line) || ZH_ABBR_PREFIX_RE.test(line);
    const posMatch = ZH_POS_PREFIX_RE.exec(line);
    const pos = posMatch ? normalizePosTag(posMatch[1] + '.') : '';
    const posBucket = posToBucket(pos);
    const normalizedLine = line
      .replace(ZH_A_PREFIX_RE, 'adj. ')
      .replace(ZH_AD_PREFIX_RE, 'adv. ')
      .replace(ZH_SPACE_RE, ' ')
      .trim();
    const body = (posMatch ? line.slice(posMatch[0].length) : line).replace(ZH_DOMAIN_PREFIX_RE, '').trim();
    const rawSegs = body.split(ZH_SEG_SPLIT_RE);
    const segs = [];
    for (let j = 0; j < rawSegs.length; j++) {
      const seg = rawSegs[j].trim();
      if (!seg) continue;
      const hasParen = seg.includes('(') || seg.includes('（');
      const clean = hasParen ? (seg.replace(ZH_PAREN_NOTE_RE, '').trim() || seg) : seg;
      const lastCode = clean.length >= 2 ? clean.charCodeAt(clean.length - 1) : 0;
      const cleanNoDe = (lastCode === 0x7684 || lastCode === 0x5730) ? clean.slice(0, -1) : clean;
      segs.push({ raw: seg, clean, cleanNoDe });
    }
    parsed.push({ line: normalizedLine, pos, posBucket, isDomain, segs });
  }
  return parsed;
}

function getZhItemLines(it) {
  if (!it.lines) it.lines = parseZhTranslationLines(it.raw);
  return it.lines;
}

const PINYIN_SYLLABLES = new Set((
  'a ai an ang ao ' +
  'ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ' +
  'ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo ' +
  'da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo ' +
  'e ei en eng er ' +
  'fa fan fang fei fen feng fo fou fu ' +
  'ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo ' +
  'ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ' +
  'ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun ' +
  'ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo ' +
  'la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lue lun luo lv lve ' +
  'ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu ' +
  'na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nue nun nuo nv nve ' +
  'o ou ' +
  'pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu ' +
  'qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ' +
  'ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo ' +
  'sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo ' +
  'ta tai tan tang tao te tei teng ti tian tiao tie ting tong tou tu tuan tui tun tuo ' +
  'wa wai wan wang wei wen weng wo wu ' +
  'xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun ' +
  'ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun ' +
  'za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo'
).split(' '));

function normalizePinyinInput(raw) {
  const cleaned = String(raw || '').normalize('NFKC').trim().toLowerCase().replace(/[‘’]/gu, "'");
  if (!cleaned || cleaned.length > 36) return null;
  if (!/^[a-z][a-z' ]*[a-z]$/u.test(cleaned)) return null;
  const parts = cleaned.split(/['\s]+/u).filter(Boolean);
  if (!parts.length || parts.length > 8) return null;
  const compact = parts.join('');
  if (compact.length < 3 || compact.length > 28) return null;
  return {
    raw: cleaned,
    compact,
    parts,
    hasExplicitSep: parts.length > 1,
  };
}

function segmentContinuousPinyin(str) {
  const n = str.length;
  if (!n || n > 28) return null;
  // DP: minimize syllable count; break ties by preferring longer earlier syllables (e.g. xian > xi+an)
  const dp = new Array(n + 1).fill(null);
  dp[0] = [];
  for (let i = 0; i < n; i++) {
    if (!dp[i]) continue;
    const maxLen = Math.min(6, n - i);
    for (let len = maxLen; len >= 1; len--) {
      const syl = str.slice(i, i + len);
      if (!PINYIN_SYLLABLES.has(syl)) continue;
      const next = dp[i].concat(syl);
      const cur = dp[i + len];
      if (!cur || next.length < cur.length) {
        dp[i + len] = next;
      }
    }
  }
  return dp[n];
}

function segmentPinyinSyllables(raw) {
  const norm = typeof raw === 'string' ? normalizePinyinInput(raw) : raw;
  if (!norm) return null;
  const syllables = [];
  for (const part of norm.parts) {
    const segs = segmentContinuousPinyin(part);
    if (!segs || !segs.length) return null;
    syllables.push(...segs);
  }
  return syllables.length ? syllables : null;
}

function formatPinyinDisplay(py) {
  const clean = String(py || '').toLowerCase().replace(/[^a-z]/gu, '');
  if (!clean) return '';
  const segs = segmentContinuousPinyin(clean);
  if (!segs || segs.length <= 1) return clean;
  return segs.join("'");
}

function dictEntryTierPenalty(rawTranslation, inExamPack) {
  const firstLine = String(rawTranslation || '').split(/\r?\n/u)[0].trim();
  const isObscure = /^(?:abbr\.|\[(?:军|人名|地名|化|医|建|电|机|法|计)\])/u.test(firstLine)
    || /（人名）|（男子名）|（女子名）|（姓氏）/u.test(firstLine);
  if (isObscure) return 0.85;
  const isStandardPos = /^(?:n\.|v\.|vt\.|vi\.|a\.|adj\.|ad\.|adv\.|prep\.|conj\.|pron\.|art\.|num\.|int\.)/iu.test(firstLine);
  if (inExamPack) return isStandardPos ? -0.35 : -0.15;
  return isStandardPos ? 0 : 0.25;
}

/** @type {Array<[number, string]>} */
const WORD_META_EXAM_BITS = [
  [512, '牛津3000'],
  [1, '中考'],
  [2, '高考'],
  [4, '四级'],
  [8, '六级'],
  [16, '考研'],
  [32, '雅思'],
  [64, '托福'],
  [128, 'GRE'],
  [256, 'SAT'],
];

function decodeWordMetaRecord(record) {
  if (!Array.isArray(record) || record.length < 3) return null;
  const collinsStar = Math.max(0, Math.min(5, Number(record[0]) || 0));
  const examMask = Number(record[1]) || 0;
  const freqRank = Number(record[2]) || 0;
  const examTags = [];
  for (const [bit, label] of WORD_META_EXAM_BITS) {
    if ((examMask & bit) !== 0) examTags.push(label);
  }
  if (!collinsStar && !examTags.length && !freqRank) return null;
  return { collinsStar, examMask, examTags, freqRank };
}

class Dictionaries {
  constructor(plugin) {
    this.plugin = plugin;
    this.loaded = new Map();
    this.aliases = new Map();
    this.downloading = new Set();
    this._suggestIndex = null;
    this._zhIndex = null;
    this._pinyinMapPromise = null;
    this._pinyinIndex = null;
    this._wordNetCorePromise = null;
    this._rootsCorePromise = null;
    this._wordMetaPromise = null;
    this._wordMetaData = null;
    this._wordOfDayCache = null;
    this._mindMapCache = new Map();
    this._etymologyCache = new Map();
  }

  allPacks() {
    const custom = Array.isArray(this.plugin.settings?.customDictionaryPacks)
      ? this.plugin.settings.customDictionaryPacks
          .filter(p => p && typeof p.id === 'string' && p.id.startsWith('custom-'))
          .map(p => ({ ...p, isCustom: true }))
      : [];
    return [...WORD_PACKS, ...custom];
  }

  async loadWordMeta() {
    if (this._wordMetaData) return this._wordMetaData;
    if (this._wordMetaPromise) return this._wordMetaPromise;
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app?.vault?.adapter;
    const loadRaw = async () => {
      if (!adapter) return null;
      const gzPath = root + '/dictionaries/word-meta.json.gz';
      const jsonPath = root + '/dictionaries/word-meta.json';
      if (typeof adapter.readBinary === 'function') {
        try {
          const bin = await adapter.readBinary(gzPath);
          if (bin && bin.byteLength > 0) {
            return JSON.parse(await gunzipBytesToUtf8(bin));
          }
        } catch (err) {
          ciyuDiagLog('dict:wordMetaGz', err);
        }
      }
      if (typeof adapter.read === 'function') {
        try {
          return JSON.parse(await adapter.read(jsonPath));
        } catch (err) {
          ciyuDiagLog('dict:wordMetaJson', err);
        }
      }
      return null;
    };
    this._wordMetaPromise = loadRaw()
      .then(data => {
        if (data && typeof data === 'object') {
          this._wordMetaData = data;
          return data;
        }
        return null;
      })
      .catch(err => {
        ciyuDiagLog('dict:wordMetaLoad', err);
        this._wordMetaPromise = null;
        return null;
      });
    return this._wordMetaPromise;
  }

  getWordMetaSync(term) {
    if (!this._wordMetaData) return null;
    const key = dictionaryKey(String(term || ''));
    if (!key) return null;
    return decodeWordMetaRecord(this._wordMetaData[key]);
  }

  async getWordMeta(term) {
    const key = dictionaryKey(String(term || ''));
    if (!key || !/^[a-z][a-z '-]{0,64}$/u.test(key)) return null;
    const data = await this.loadWordMeta();
    if (!data) return null;
    const direct = decodeWordMetaRecord(data[key]);
    if (direct) return direct;
    // 若是屈折形态，尝试通过已加载词典还原原形后再查考纲标签
    for (const [packId, loading] of this.loaded.entries()) {
      try {
        const entries = await loading;
        if (!entries || typeof entries !== 'object') continue;
        const rec = Object.hasOwn(entries, key) ? entries[key] : null;
        const base = rec?.[2]?.['0']
          ? dictionaryKey(rec[2]['0'])
          : this.formAliases(packId, entries).get(key);
        if (base && data[base]) return decodeWordMetaRecord(data[base]);
      } catch (err) {
        ciyuDiagLog(`dict:wordMetaInflection:${packId}`, err);
      }
    }
    return null;
  }

  async getWordOfDay(dateStr = localDay()) {
    if (this._wordOfDayCache && this._wordOfDayCache.date === dateStr) {
      return this._wordOfDayCache;
    }
    const cet6 = await this.loadLocalOnly('cet6');
    const poolDict = cet6 && Object.keys(cet6).length > 200 ? cet6 : await this.loadLocalOnly('common');
    if (!poolDict) return null;
    const metaMap = await this.loadWordMeta();
    const candidates = [];
    for (const [word, rec] of Object.entries(poolDict)) {
      if (!/^[a-z]{5,14}$/u.test(word)) continue;
      if (!Array.isArray(rec) || !rec[0] || !rec[1]) continue;
      const firstLine = String(rec[1]).split(/\r?\n/u)[0].trim();
      if (!firstLine || firstLine.length < 4 || /^\[(?:人名|地名|abbr)/u.test(firstLine)) continue;
      if (metaMap) {
        const m = metaMap[word];
        if (!m || (m[0] < 2 && (m[1] & (8 | 16 | 32 | 64)) === 0)) continue;
      }
      candidates.push(word);
    }
    if (!candidates.length) return null;
    // 基于本地日期确定性哈希，同一自然日稳定展示同一个精选词
    let hash = 2166136261;
    for (let i = 0; i < dateStr.length; i++) {
      hash ^= dateStr.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const pickedWord = candidates[(hash >>> 0) % candidates.length];
    const rec = poolDict[pickedWord];
    const rawTrans = String(rec[1] || '');
    const posMatch = /^(?:([a-z]{1,6}\.)\s+)/iu.exec(rawTrans.trim());
    const meta = metaMap ? decodeWordMetaRecord(metaMap[pickedWord]) : null;
    const item = {
      date: dateStr,
      term: pickedWord,
      phonetic: rec[0] || '',
      partOfSpeech: posMatch ? posMatch[1] : '',
      meaningZh: compactDictGloss(rawTrans),
      collinsStar: meta?.collinsStar || 0,
      examTags: (meta?.examTags || []).slice(0, 4),
    };
    this._wordOfDayCache = item;
    return item;
  }

  async importCustomPack(fileName, rawText) {
    const parsed = parseCustomDictionaryText(rawText);
    const baseName = clean(String(fileName || '自定义词库').replace(/\.[^.]+$/u, ''), 48) || '自定义词库';
    const asciiSlug = baseName.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 20);
    const id = `custom-${asciiSlug || 'dict'}-${Date.now().toString(36).slice(-5)}`;
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app?.vault?.adapter;
    if (!adapter) throw new Error('当前环境不支持写入本地词库文件。');
    const jsonText = JSON.stringify(parsed.entries);
    const gzPath = `${root}/dictionaries/${id}.json.gz`;
    const jsonPath = `${root}/dictionaries/${id}.json`;
    if (typeof adapter.mkdir === 'function') {
      try { await adapter.mkdir(`${root}/dictionaries`); } catch { /* ignore existing dir */ }
    }
    let savedGz = false;
    if (typeof adapter.writeBinary === 'function') {
      const compressed = await gzipUtf8ToArrayBuffer(jsonText);
      if (compressed) {
        await adapter.writeBinary(gzPath, compressed);
        savedGz = true;
      }
    }
    if (!savedGz) {
      if (typeof adapter.write !== 'function') throw new Error('无法保存自定义词库文件。');
      await adapter.write(jsonPath, jsonText);
    }
    const fmtLabel = parsed.format === 'mdx-txt' ? 'MDX 文本' : parsed.format === 'json' ? 'JSON 词库' : 'TSV/TXT';
    const meta = {
      id,
      label: baseName,
      count: parsed.count,
      sourceLabel: `自定义导入 · ${fmtLabel}`,
      isCustom: true,
    };
    this.loaded.set(id, Promise.resolve(parsed.entries));
    await this.plugin.commit(draft => {
      draft.settings.customDictionaryPacks = [
        ...(Array.isArray(draft.settings.customDictionaryPacks) ? draft.settings.customDictionaryPacks : []),
        meta,
      ];
      const cur = Array.isArray(draft.settings.dictionaryPacks) ? draft.settings.dictionaryPacks : ['common'];
      if (!cur.includes(id)) draft.settings.dictionaryPacks = [...cur, id];
    }, ['dictionaries', 'lookup']);
    this._suggestIndex = null;
    this._zhIndex = null;
    this._pinyinIndex = null;
    this._mindMapCache?.clear();
    this._etymologyCache?.clear();
    return meta;
  }

  async deleteCustomPack(id) {
    if (!id || !String(id).startsWith('custom-')) return null;
    const customList = Array.isArray(this.plugin.settings?.customDictionaryPacks)
      ? this.plugin.settings.customDictionaryPacks
      : [];
    const target = customList.find(p => p.id === id);
    if (!target) return null;
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app?.vault?.adapter;
    if (typeof adapter?.remove === 'function') {
      try { await adapter.remove(`${root}/dictionaries/${id}.json.gz`); } catch { /* ignore missing file */ }
      try { await adapter.remove(`${root}/dictionaries/${id}.json`); } catch { /* ignore missing file */ }
    }
    this.loaded.delete(id);
    this.aliases.delete(id);
    await this.plugin.commit(draft => {
      draft.settings.customDictionaryPacks = (draft.settings.customDictionaryPacks || []).filter(p => p.id !== id);
      draft.settings.dictionaryPacks = (draft.settings.dictionaryPacks || []).filter(v => v !== id);
    }, ['dictionaries', 'lookup']);
    this._suggestIndex = null;
    this._zhIndex = null;
    this._pinyinIndex = null;
    this._mindMapCache?.clear();
    this._etymologyCache?.clear();
    return target;
  }

  async loadLocalOnly(id) {
    if (this.loaded.has(id)) {
      try {
        return await this.loaded.get(id);
      } catch (err) {
        ciyuDiagLog(`dict:loadLocalCached:${id}`, err);
        return null;
      }
    }
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app.vault.adapter;
    const gzPath = root + '/dictionaries/' + id + '.json.gz';
    const jsonPath = root + '/dictionaries/' + id + '.json';
    if (typeof adapter.readBinary === 'function') {
      try {
        const bin = await adapter.readBinary(gzPath);
        if (bin && bin.byteLength > 0) {
          const parsed = JSON.parse(await gunzipBytesToUtf8(bin));
          if (parsed && typeof parsed === 'object') {
            this.loaded.set(id, Promise.resolve(parsed));
            return parsed;
          }
        }
      } catch (err) {
        ciyuDiagLog(`dict:loadLocalGz:${id}`, err);
      }
    }
    try {
      const text = await adapter.read(jsonPath);
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        this.loaded.set(id, Promise.resolve(parsed));
        return parsed;
      }
    } catch (err) {
      ciyuDiagLog(`dict:loadLocalJson:${id}`, err);
    }
    return null;
  }

  load(id) {
    if (this.loaded.has(id)) {
      const existing = this.loaded.get(id);
      // 刷新 LRU 访问序
      this.loaded.delete(id);
      this.loaded.set(id, existing);
      return existing;
    }
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app.vault.adapter;
    const gzPath = root + '/dictionaries/' + id + '.json.gz';
    const jsonPath = root + '/dictionaries/' + id + '.json';

    const readLocal = async () => {
      if (typeof adapter.readBinary === 'function') {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const bin = await adapter.readBinary(gzPath);
            if (bin && bin.byteLength > 0) {
              const text = await gunzipBytesToUtf8(bin);
              return JSON.parse(text);
            }
          } catch (err) {
            ciyuDiagLog(`dict:readLocalGz:${id}`, err);
          }
          // iCloud 占位文件刚触发同步时可能短暂不可读：若文件确实存在则退避 350ms 重试一次，避免误判缺失触发重下
          if (attempt === 0 && typeof adapter.exists === 'function') {
            const stillExists = await adapter.exists(gzPath).catch(() => false);
            if (stillExists) {
              await new Promise(resolve => setTimeout(resolve, 350));
              continue;
            }
          }
          break;
        }
      }
      try {
        const text = await adapter.read(jsonPath);
        return JSON.parse(text);
      } catch (err) {
        ciyuDiagLog(`dict:readLocalJson:${id}`, err);
      }

      // 自定义导入词库仅存在本地，绝不尝试从 GitHub 下载
      if (String(id).startsWith('custom-')) {
        throw new Error(`本地未找到自定义词库 ${id}，请重新导入。`);
      }

      // 按需从镜像 / GitHub 仓库拉取可选词库并本地 gzip 缓存
      if (typeof requestUrl !== 'function') {
        throw new Error(`本地未找到词库 ${id}，且当前环境不支持在线下载。`);
      }
      const fallbackRepo = (typeof DEFAULT_SETTINGS !== 'undefined' && DEFAULT_SETTINGS?.githubRepo) || 'yannie2025/ciyu-study';
      const repo = normalizeGithubRepo(this.plugin.settings?.githubRepo || fallbackRepo) || fallbackRepo;
      const packInfo = this.allPacks().find(p => p.id === id);
      const packLabel = packInfo?.label || id;
      const candidates = [
        `https://fastly.jsdelivr.net/gh/${repo}@main/dictionaries/${id}.json`,
        `https://cdn.jsdelivr.net/gh/${repo}@main/dictionaries/${id}.json`,
        `https://raw.githubusercontent.com/${repo}/main/dictionaries/${id}.json`,
        `https://ghfast.top/https://raw.githubusercontent.com/${repo}/main/dictionaries/${id}.json`,
        `https://gh-proxy.com/https://raw.githubusercontent.com/${repo}/main/dictionaries/${id}.json`,
      ];
      this.downloading.add(id);
      this.plugin.refresh?.(['dictionaries']);
      const progressNotice = typeof Notice === 'function'
        ? new Notice(`正在下载离线词库「${packLabel}」…`, 0)
        : null;
      let text = '';
      let lastErr = null;
      try {
        for (const url of candidates) {
          try {
            let timerId = null;
            const res = await Promise.race([
              requestUrl({ url, method: 'GET', throw: false }),
              new Promise((_, reject) => {
                timerId = setTimeout(() => reject(new Error('镜像响应超时')), 12000);
              }),
            ]).finally(() => {
              if (timerId !== null) clearTimeout(timerId);
            });
            if (res?.status >= 200 && res?.status < 300 && typeof res.text === 'string' && res.text.length > 1000) {
              const trimmed = res.text.trimStart();
              if (trimmed.startsWith('{')) {
                text = res.text;
                break;
              }
            }
          } catch (err) {
            lastErr = err;
            ciyuDiagLog(`dict:downloadMirror:${id}`, err);
          }
        }
        if (!text) {
          throw new Error(lastErr?.message || `词库「${packLabel}」下载失败，请检查网络连接后重试。`);
        }
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length < 100) {
          throw new Error(`下载的词库「${packLabel}」内容无效。`);
        }
        try {
          if (typeof adapter.mkdir === 'function') await adapter.mkdir(root + '/dictionaries');
          let savedGz = false;
          if (typeof adapter.writeBinary === 'function') {
            const compressedBuf = await gzipUtf8ToArrayBuffer(text);
            if (compressedBuf) {
              await adapter.writeBinary(gzPath, compressedBuf);
              savedGz = true;
            }
          }
          if (!savedGz && typeof adapter.write === 'function') {
            await adapter.write(jsonPath, text);
          }
        } catch (err) { ciyuDiagLog(`dict:saveDownloaded:${id}`, err); }
        progressNotice?.hide?.();
        if (typeof Notice === 'function') {
          new Notice(`已下载并启用离线词库「${packLabel}」（${Object.keys(parsed).length.toLocaleString('zh-CN')} 词）`, 3500);
        }
        return parsed;
      } catch (err) {
        progressNotice?.hide?.();
        throw err;
      } finally {
        this.downloading.delete(id);
        this.plugin.refresh?.(['dictionaries']);
      }
    };

    const loading = readLocal().catch(error => {
      if (this.loaded.get(id) === loading) this.loaded.delete(id);
      throw error;
    });
    this.loaded.set(id, loading);
    // 移动端（iPadOS / iOS WebKit）对非核心可选词包做 LRU 内存上限（最多常驻 3 个），防止多词包叠加触发 OOM
    if (typeof detectPlatform === 'function' && detectPlatform().isMobile) {
      const CORE_RESIDENT = new Set(['common', 'cet6', 'pinyin-map', 'wordnet-core']);
      const optionalIds = [...this.loaded.keys()].filter(k => !CORE_RESIDENT.has(k));
      while (optionalIds.length > 3) {
        const oldest = optionalIds.shift();
        if (oldest && oldest !== id) this.loaded.delete(oldest);
      }
    }
    return loading;
  }

  async find(term, context) {
    const key = dictionaryKey(term);
    if (!/^[a-z][a-z '-]{0,64}$/u.test(key)) return null;
    const packs = [];
    const availablePacks = this.allPacks();
    for (const id of this.plugin.settings.dictionaryPacks || []) {
      const pack = availablePacks.find(item => item.id === id);
      if (!pack) continue;
      try {
        // 查词热路径仅读本地已缓存词库，避免单个可选词包缺文件时阻塞查词 12 秒
        const entries = await this.loadLocalOnly(id);
        if (!entries) continue;
        if (Object.hasOwn(entries, key)) return this.lookupResult(pack, entries[key], term, context);
        packs.push({ pack, entries });
      } catch (err) {
        // A missing pack should not disable the other dictionaries.
        ciyuDiagLog(`dict:find:${id}`, err);
      }
    }
    for (const { pack, entries } of packs) {
      const base = /^[a-z'-]+$/u.test(key) && this.formAliases(pack.id, entries).get(key);
      if (base) return this.lookupResult(pack, entries[base], term, context, base);
    }
    return null;
  }

  lookupResult(pack, record, term, context, base) {
    const [pronunciation, translation, forms] = record;
    const posMatch = /^(?:([a-z]{1,6}\.)\s+)/iu.exec((translation || '').trim());
    const variants = Object.entries(forms).map(([label, form]) => FORM_LABELS[label] + '：' + form);
    return {
      entry: entryFields({
        term,
        pronunciation: base ? '' : pronunciation,
        partOfSpeech: posMatch ? posMatch[1] : '',
        translation,
        context,
        forms: base ? ['原形：' + base, ...variants] : variants,
      }),
      source: pack.label,
    };
  }

  async findAnyPack(term, context = '') {
    const direct = await this.find(term, context);
    if (direct) return direct;
    const key = dictionaryKey(term);
    if (!/^[a-z][a-z '-]{0,64}$/u.test(key)) return null;
    const enabled = new Set(this.plugin.settings.dictionaryPacks || []);
    const fallbackPacks = [];
    for (const pack of this.allPacks()) {
      if (enabled.has(pack.id)) continue;
      try {
        const entries = await this.loadLocalOnly(pack.id);
        if (!entries || typeof entries !== 'object') continue;
        if (Object.hasOwn(entries, key)) return this.lookupResult(pack, entries[key], term, context);
        fallbackPacks.push({ pack, entries });
      } catch (err) { ciyuDiagLog(`dict:findAnyPack:${pack.id}`, err); }
    }
    for (const { pack, entries } of fallbackPacks) {
      const base = /^[a-z'-]+$/u.test(key) && this.formAliases(pack.id, entries).get(key);
      if (base) return this.lookupResult(pack, entries[base], term, context, base);
    }
    return null;
  }

  formAliases(id, entries) {
    if (this.aliases.has(id)) return this.aliases.get(id);
    const aliases = new Map();
    for (const [base, [, , forms]] of Object.entries(entries)) {
      for (const [label, inflection] of Object.entries(forms)) {
        if (label === '0' || Object.hasOwn(entries, inflection)) continue;
        if (!aliases.has(inflection)) aliases.set(inflection, base);
        else if (aliases.get(inflection) !== base) aliases.set(inflection, null);
      }
    }
    this.aliases.set(id, aliases);
    return aliases;
  }

  async analyzeWordFamily(term) {
    const key = dictionaryKey(term);
    if (!/^[a-z]{3,40}$/u.test(key)) return { roots: [], derivatives: [] };

    const loadedPacks = [];
    for (const pack of this.allPacks()) {
      try {
        const entries = await this.loadLocalOnly(pack.id);
        if (entries && typeof entries === 'object') loadedPacks.push({ id: pack.id, entries });
      } catch (err) { ciyuDiagLog(`dict:loadLocalPacks:${pack.id}`, err); }
    }
    if (!loadedPacks.length) return { roots: [], derivatives: [] };

    const lookupDict = word => {
      for (const { entries } of loadedPacks) {
        if (Object.hasOwn(entries, word)) return entries[word];
      }
      return null;
    };

    const roots = [];
    const seenRoots = new Set();
    const pushRoot = label => {
      if (!label || seenRoots.has(label)) return;
      seenRoots.add(label);
      roots.push(label);
    };

    // 0. 还原屈折词形到原形（例如 articulated / articulates / articulating -> articulate）
    const seedWords = [key];
    const addSeed = w => {
      if (w && /^[a-z]{3,40}$/u.test(w) && !seedWords.includes(w)) seedWords.push(w);
    };
    const directRec = lookupDict(key);
    if (directRec?.[2]?.['0']) addSeed(dictionaryKey(directRec[2]['0']));
    for (const { id, entries } of loadedPacks) {
      const aliasBase = this.formAliases(id, entries).get(key);
      if (aliasBase) addSeed(aliasBase);
    }
    const inflectionGuesses = [];
    if (key.endsWith('ies') && key.length > 5) inflectionGuesses.push(key.slice(0, -3) + 'y');
    if (key.endsWith('ied') && key.length > 5) inflectionGuesses.push(key.slice(0, -3) + 'y');
    if (key.endsWith('ing') && key.length > 5) {
      const base = key.slice(0, -3);
      inflectionGuesses.push(base, base + 'e');
      if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) inflectionGuesses.push(base.slice(0, -1));
    }
    if (key.endsWith('ed') && key.length > 4) {
      const base = key.slice(0, -2);
      inflectionGuesses.push(base, base + 'e');
      if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) inflectionGuesses.push(base.slice(0, -1));
    }
    if (key.endsWith('es') && key.length > 4) inflectionGuesses.push(key.slice(0, -2), key.slice(0, -1));
    if (key.endsWith('s') && !key.endsWith('ss') && key.length > 4) inflectionGuesses.push(key.slice(0, -1));
    for (const guess of inflectionGuesses) {
      if (lookupDict(guess)) addSeed(guess);
    }

    const stems = new Set(seedWords);

    // 1. 对原词与还原原形检测前缀（仅当去前缀后的词干存在于词库中时记录）
    for (const word of seedWords) {
      for (const [pf, label] of WORD_PREFIX_RULES) {
        if (word.startsWith(pf) && word.length - pf.length >= 4) {
          const rest = word.slice(pf.length);
          if (lookupDict(rest)) {
            pushRoot(label);
            stems.add(rest);
            break;
          }
        }
      }
    }

    // 2. 对原词与还原原形检测后缀并还原基础词干（例如 articulated -> articulate -> -ate -> articul -> articulation）
    for (const word of seedWords) {
      for (const [sf, label, recover] of WORD_SUFFIX_RULES) {
        if (word.endsWith(sf) && word.length - sf.length >= 3) {
          const rawStem = word.slice(0, -sf.length);
          const recovered = recover(rawStem).filter(s => s && s.length >= 3);
          const hasRealHit = recovered.some(s => Boolean(lookupDict(s)));
          if (hasRealHit || sf.length >= 4 || rawStem.length >= 4) {
            pushRoot(label);
            for (const s of recovered) {
              if (lookupDict(s) || s.length >= 4) stems.add(s);
            }
            break;
          }
        }
      }
    }

    // 3. 从所有候选词干展开标准构词派生形式，并严格用内置 ECDICT 词库校验真实词条与词性释义
    const candidateWords = new Set();
    for (const w of seedWords) {
      if (w !== key) candidateWords.add(w);
    }
    for (const stem of stems) {
      for (const c of expandFamilyCandidates(stem)) {
        if (c !== key) candidateWords.add(c);
      }
    }

    const hits = [];
    const seenWords = new Set([key]);
    for (const cand of candidateWords) {
      if (seenWords.has(cand)) continue;
      const rec = lookupDict(cand);
      if (!rec || !rec[1]) continue;
      seenWords.add(cand);
      const gloss = compactDictGloss(rec[1]);
      if (!gloss) continue;
      // 优先展示核心词性（adj. / adv. / v. / n.）与真正派生词，纯屈折变化排后
      const posRank = /^(?:adj\.|adv\.|vt?\.|vi?\.|n\.)/u.test(gloss) ? 0 : 1;
      const isSimpleInflection =
        cand === key + 'ed' || cand === key + 'd' || cand === key + 'ing' ||
        (key.endsWith('e') && cand === key.slice(0, -1) + 'ing');
      const inflectionPenalty = isSimpleInflection ? 12 : 0;
      const lenDiff = Math.abs(cand.length - key.length);
      hits.push({ word: cand, text: `${cand} — ${gloss}`, score: posRank * 20 + inflectionPenalty + lenDiff });
    }

    hits.sort((a, b) => a.score - b.score || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
    const derivatives = hits.slice(0, 6).map(h => h.text);

    return {
      roots: roots.slice(0, 4),
      derivatives,
    };
  }

  async ensureSuggestIndex() {
    const knownIds = new Set(this.allPacks().map(p => p.id));
    const packIds = (this.plugin.settings.dictionaryPacks || []).filter(id => knownIds.has(id));
    const cacheKey = packIds.join(',');
    if (this._suggestIndex && this._suggestIndex.cacheKey === cacheKey) {
      return this._suggestIndex;
    }
    const items = [];
    const byWord = new Map();
    const byLen = new Map();
    const bySkel = new Map();
    const examWords = new Set();

    // 仅使用已启用且本地已缓存的离线词库（并行读取且绝不触发网络下载），保证毫秒级全离线体验
    const loadedEntries = [];
    const packResults = await Promise.all(
      packIds.map(id => this.loadLocalOnly(id).catch(err => {
        ciyuDiagLog(`dict:suggestIndex:${id}`, err);
        return null;
      }))
    );
    for (let p = 0; p < packIds.length; p++) {
      const id = packIds[p];
      const entries = packResults[p];
      if (entries && typeof entries === 'object') {
        loadedEntries.push({ id, entries });
        if (CORE_EXAM_PACKS.has(id)) {
          for (const w in entries) {
            if (Object.hasOwn(entries, w)) examWords.add(w);
          }
        }
      }
    }

    for (let p = 0; p < loadedEntries.length; p++) {
      const entries = loadedEntries[p].entries;
      for (const word in entries) {
        if (!Object.hasOwn(entries, word) || !SUGGEST_WORD_RE.test(word) || byWord.has(word)) continue;
        const rec = entries[word];
        const rawTrans = rec?.[1];
        if (!rawTrans || typeof rawTrans !== 'string') continue;
        const tierPenalty = dictEntryTierPenalty(rawTrans, examWords.has(word));
        const skel = phoneticSkeleton(word);
        // 紧凑索引：仅持有原词典 tuple 引用，不预先复制数万份 gloss/phonetic 字符串，命中 Top-K 时再按需提取
        const item = {
          word,
          len: word.length,
          mask: letterBitmask(word),
          skel,
          rec,
          tierPenalty,
        };
        byWord.set(word, item);
        items.push(item);
        let lenBucket = byLen.get(item.len);
        if (!lenBucket) {
          lenBucket = [];
          byLen.set(item.len, lenBucket);
        }
        lenBucket.push(item);
        if (skel.length >= 2) {
          let skelBucket = bySkel.get(skel);
          if (!skelBucket) {
            skelBucket = [];
            bySkel.set(skel, skelBucket);
          }
          skelBucket.push(item);
        }
      }
    }

    // 纯码点序排序：比 localeCompare 快 15–40×，且与二分查找的 `<` 比较完全一致
    items.sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
    this._suggestIndex = { cacheKey, items, byWord, byLen, bySkel };
    return this._suggestIndex;
  }

  /**
   * 离线模糊拼写纠错 + 前缀联想（「猜你可能想搜」）
   * @param {string} term
   * @param {{ mode?: 'live' | 'correction', limit?: number }} options
   * @returns {Promise<{ kind: 'prefix' | 'correction', bestDist?: number, items: Array<{ word: string, phonetic?: string, meaningZh?: string, matchKind: 'exact' | 'prefix' | 'correction' }> }>}
   */
  async suggest(term, options = {}) {
    const mode = options.mode || 'correction';
    const limit = Math.max(1, Math.min(10, options.limit || 6));
    const key = dictionaryKey(term);
    if (!key || key.length < 2 || key.length > 40 || !/^[a-z][a-z' -]*$/u.test(key)) {
      return { kind: mode === 'live' ? 'prefix' : 'correction', items: [] };
    }

    const index = await this.ensureSuggestIndex();
    if (!index.items.length) return { kind: 'correction', items: [] };

    const resolveGloss = item => (item.gloss !== undefined ? item.gloss : compactDictGloss(item.rec?.[1]));
    const resolvePhonetic = item => (item.phonetic !== undefined ? item.phonetic : (item.rec?.[0] || ''));

    // 1. 实时输入模式：先做二分前缀联想（毫秒级）
    if (mode === 'live' && !key.includes(' ')) {
      /** @type {Array<{ item: any, matchKind: 'exact' | 'prefix', score: number }>} */
      const prefixHits = [];
      let lo = 0;
      let hi = index.items.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (index.items[mid].word < key) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < index.items.length && prefixHits.length < 40; i++) {
        const it = index.items[i];
        if (!it.word.startsWith(key)) break;
        const exactBonus = it.word === key ? -10 : 0;
        const lenPenalty = (it.len - key.length) * 0.12;
        prefixHits.push({
          item: it,
          matchKind: it.word === key ? 'exact' : 'prefix',
          score: exactBonus + it.tierPenalty + lenPenalty,
        });
      }
      if (prefixHits.length >= 2 || (prefixHits.length === 1 && prefixHits[0].matchKind === 'exact')) {
        prefixHits.sort((a, b) => a.score - b.score || a.item.len - b.item.len || (a.item.word < b.item.word ? -1 : a.item.word > b.item.word ? 1 : 0));
        return {
          kind: 'prefix',
          items: prefixHits.slice(0, limit).map(h => ({
            word: h.item.word,
            phonetic: resolvePhonetic(h.item) || undefined,
            meaningZh: resolveGloss(h.item),
            matchKind: h.matchKind,
          })),
        };
      }
      if (key.length < 3) {
        return {
          kind: 'prefix',
          items: prefixHits.slice(0, limit).map(h => ({
            word: h.item.word,
            phonetic: resolvePhonetic(h.item) || undefined,
            meaningZh: resolveGloss(h.item),
            matchKind: h.matchKind,
          })),
        };
      }
      // 实时输入但无前缀命中（已经打错字母），顺滑切入拼写纠错模式！
    }

    // 2. 拼写纠错模式（加权 Damerau-Levenshtein + 键盘邻键 + 读音骨架 + 常见度加权）
    const cleanWord = key.replace(/\s+/gu, '');
    if (cleanWord.length < 2 || !/^[a-z'-]+$/u.test(cleanWord)) {
      return { kind: 'correction', items: [] };
    }

    const qLen = cleanWord.length;
    const maxEdit = qLen <= 3 ? 1.15 : qLen <= 5 ? 1.85 : qLen <= 8 ? 2.45 : 3.05;
    const maxLenDiff = Math.min(3, Math.ceil(maxEdit) + (qLen >= 6 ? 1 : 0));
    const maxBitDiff = Math.ceil(maxEdit * 2.5) + 1;
    const qMask = letterBitmask(cleanWord);
    const qSkel = phoneticSkeleton(cleanWord);
    const qFirst = cleanWord[0];

    const candidates = new Map();
    const consider = (item, phoneticHit = false) => {
      if (item.word === key) return;
      const dist = weightedEditDistance(cleanWord, item.word, maxEdit + (phoneticHit ? 0.65 : 0));
      if (dist > maxEdit + (phoneticHit ? 0.65 : 0)) return;
      // 限制极端不相关词：编辑距离不得超过较短词长的一半（3 字母词最多 1 处邻键/易位）
      const minL = Math.min(qLen, item.len);
      if (minL <= 3 && dist > 1.1) return;
      if (minL >= 4 && dist > minL * 0.45) return;

      const skelExact = qSkel.length >= 3 && item.skel === qSkel;
      const firstMatchBonus = item.word[0] === qFirst ? -0.25 : 0.15;
      const phoneticBonus = skelExact ? -0.65 : 0;
      const prefixBonus = item.word.startsWith(cleanWord.slice(0, Math.min(3, qLen))) ? -0.15 : 0;
      const score = dist + firstMatchBonus + phoneticBonus + prefixBonus + item.tierPenalty;
      const prev = candidates.get(item.word);
      if (!prev || score < prev.score) {
        candidates.set(item.word, { item, score, dist });
      }
    };

    // 2a. 读音骨架精确召回（优先捕获 fysiology -> physiology、knolege -> knowledge 等首字母/读音偏差）
    if (qSkel.length >= 2 && index.bySkel.has(qSkel)) {
      for (const item of index.bySkel.get(qSkel)) {
        consider(item, true);
      }
    }

    // 2b. 长度分桶 + 26 位字母掩码极速裁剪扫描
    const minBucket = Math.max(2, qLen - maxLenDiff);
    const maxBucket = qLen + maxLenDiff;
    for (let len = minBucket; len <= maxBucket; len++) {
      const bucket = index.byLen.get(len);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const item = bucket[i];
        if (popcount32(qMask ^ item.mask) > maxBitDiff) continue;
        consider(item, false);
      }
    }

    // 2b+. 实时输入模糊前缀纠错（用户打到一半就拼错时，例如 accomod -> accommodate、reciev -> receive）
    if (mode === 'live' && qLen >= 4) {
      const prefMax = qLen <= 5 ? 1.15 : 1.55;
      const firstTwo = cleanWord.slice(0, 2);
      const maxPrefLen = Math.min(22, qLen + 7);
      for (let len = qLen + 1; len <= maxPrefLen; len++) {
        const bucket = index.byLen.get(len);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (item.word[0] !== qFirst) continue;
          if (item.word[1] !== firstTwo[1] && !VOWEL_CHARS.has(firstTwo[1])) continue;
          // 比对候选词前 qLen 与 qLen+1 位，捕获漏双写字母与邻位易位
          const p0 = item.word.slice(0, qLen);
          const p1 = item.word.slice(0, Math.min(item.len, qLen + 1));
          let d = weightedEditDistance(cleanWord, p0, prefMax);
          const d1 = weightedEditDistance(cleanWord, p1, prefMax);
          if (d1 < d) d = d1;
          if (d > prefMax) continue;
          const score = d - 0.35 + (item.len - qLen) * 0.08 + item.tierPenalty;
          const prev = candidates.get(item.word);
          if (!prev || score < prev.score) {
            candidates.set(item.word, { item, score, dist: d });
          }
        }
      }
    }

    // 2c. 漏打空格拆分检查（例如 alot -> a lot、infront -> in front）
    if (!key.includes(' ') && qLen >= 4 && qLen <= 18) {
      for (let cut = 1; cut < qLen; cut++) {
        const left = cleanWord.slice(0, cut);
        const right = cleanWord.slice(cut);
        if ((left.length === 1 && left !== 'a' && left !== 'i') || right.length < 2) continue;
        const leftItem = index.byWord.get(left);
        const rightItem = index.byWord.get(right);
        if (leftItem && rightItem && leftItem.tierPenalty <= 0.25 && rightItem.tierPenalty <= 0.25) {
          const phrase = `${left} ${right}`;
          if (!candidates.has(phrase)) {
            candidates.set(phrase, {
              item: {
                word: phrase,
                phonetic: '',
                gloss: `${resolveGloss(leftItem).split(/[;；,，]/u)[0]} · ${resolveGloss(rightItem).split(/[;；,，]/u)[0]}`,
              },
              score: 0.95 + leftItem.tierPenalty * 0.3 + rightItem.tierPenalty * 0.3,
              dist: 1.0,
            });
          }
        }
      }
    }

    const ranked = Array.from(candidates.values())
      .filter(c => c.score <= maxEdit + 0.35)
      .sort((a, b) => a.score - b.score || a.dist - b.dist || (a.item.word < b.item.word ? -1 : a.item.word > b.item.word ? 1 : 0));

    // 若最高分候选非常精准（dist <= 1.2），过滤掉远高于最佳分 +1.45 的噪音候选
    const bestScore = ranked.length ? ranked[0].score : Infinity;
    const filtered = ranked.filter((c, idx) => idx === 0 || c.score <= bestScore + 1.45);

    return {
      kind: 'correction',
      bestDist: ranked.length ? ranked[0].dist : Infinity,
      items: filtered.slice(0, limit).map(c => ({
        word: c.item.word,
        phonetic: resolvePhonetic(c.item) || undefined,
        meaningZh: resolveGloss(c.item),
        matchKind: 'correction',
      })),
    };
  }

  async ensureZhReverseIndex() {
    const enabled = (this.plugin.settings.dictionaryPacks || []).filter(id => WORD_PACKS.some(p => p.id === id));
    const orderedIds = [...enabled, ...WORD_PACKS.map(p => p.id).filter(id => !enabled.includes(id))];
    const cacheKey = enabled.join(',');
    if (this._zhIndex && this._zhIndex.cacheKey === cacheKey) {
      return this._zhIndex;
    }

    const loadedPacks = [];
    const examWords = new Set();
    const packResults = await Promise.all(orderedIds.map(id => this.loadLocalOnly(id)));
    for (let p = 0; p < orderedIds.length; p++) {
      const id = orderedIds[p];
      const entries = packResults[p];
      if (!entries || typeof entries !== 'object') continue;
      loadedPacks.push({ id, entries });
      if (CORE_EXAM_PACKS.has(id)) {
        for (const w in entries) {
          if (Object.hasOwn(entries, w)) examWords.add(w);
        }
      }
    }

    const items = [];
    const seenWords = new Set();
    for (let p = 0; p < loadedPacks.length; p++) {
      const entries = loadedPacks[p].entries;
      for (const word in entries) {
        if (!Object.hasOwn(entries, word) || !ZH_WORD_RE.test(word) || seenWords.has(word)) continue;
        const rec = entries[word];
        const raw = String(rec?.[1] || '').trim();
        if (!raw || !ZH_HAN_RE.test(raw)) continue;
        seenWords.add(word);
        const inCoreExam = examWords.has(word);
        // 懒解析：仅在命中中文反查或构建拼音索引时再解析行/释义片段，冷启动速度提升 ~5–6× 且大幅降低堆内存
        items.push({
          word,
          len: word.length,
          phonetic: rec?.[0] || '',
          raw,
          lines: null,
          inCoreExam,
          tierPenalty: dictEntryTierPenalty(raw, inCoreExam),
        });
      }
    }

    this._zhIndex = { cacheKey, items, packCount: loadedPacks.length };
    return this._zhIndex;
  }

  /**
   * 离线中文反查全部对应英文单词（全量覆盖本地已装/内置词库，毫秒级精准分级排序）
   * @param {string} query
   * @param {{ limit?: number }} options
   */
  async searchByChinese(query, options = {}) {
    const cleaned = normalizeZhLookupQuery(query);
    const limit = typeof options.limit === 'number' && options.limit > 0 ? options.limit : 0;
    if (!cleaned || !/\p{Script=Han}/u.test(cleaned)) {
      return { query: cleaned, tokens: [], totalCount: 0, exactCount: 0, items: [] };
    }

    const tokens = cleaned.split(/\s+/u).filter(Boolean);
    const tokenPairs = tokens.map(t => ({
      raw: t,
      stem: t.length >= 2 ? t.replace(/[的地]$/u, '') : t,
    }));
    const index = await this.ensureZhReverseIndex();
    if (!index.items.length) {
      return { query: cleaned, tokens, totalCount: 0, exactCount: 0, items: [] };
    }

    const matches = [];
    for (let i = 0; i < index.items.length; i++) {
      const it = index.items[i];
      const raw = it.raw;
      let allPresent = true;
      for (let t = 0; t < tokenPairs.length; t++) {
        const tp = tokenPairs[t];
        if (!raw.includes(tp.raw) && (tp.stem === tp.raw || !raw.includes(tp.stem))) {
          allPresent = false;
          break;
        }
      }
      if (!allPresent) continue;

      const itLines = getZhItemLines(it);
      let best = null;
      const primaryToken = tokenPairs[0];
      for (let li = 0; li < itLines.length; li++) {
        const ln = itLines[li];
        for (let si = 0; si < ln.segs.length; si++) {
          const seg = ln.segs[si];
          const hitRaw = seg.raw.includes(primaryToken.raw) || seg.clean.includes(primaryToken.raw);
          const hitStem = primaryToken.stem !== primaryToken.raw
            && (seg.raw.includes(primaryToken.stem) || seg.clean.includes(primaryToken.stem));
          if (!hitRaw && !hitStem) continue;

          const exactMatch =
            seg.clean === primaryToken.raw
            || seg.cleanNoDe === primaryToken.stem
            || seg.clean === '使' + primaryToken.stem
            || seg.clean === '的' + primaryToken.stem;
          let tier = 3;
          if (!ln.isDomain) {
            if (exactMatch) tier = 0;
            else if (hitRaw && seg.clean.length <= primaryToken.raw.length + 2) tier = 1;
            else tier = 2;
          }
          const scoreTuple = {
            tier,
            exactFlag: hitRaw ? 0 : 1,
            lineIndex: li,
            segIndex: si,
            segLen: seg.clean.length,
            matchedPos: ln.pos,
            posBucket: ln.posBucket,
            matchedSegment: seg.raw,
          };
          if (
            !best
            || scoreTuple.tier < best.tier
            || (scoreTuple.tier === best.tier && scoreTuple.exactFlag < best.exactFlag)
            || (scoreTuple.tier === best.tier && scoreTuple.exactFlag === best.exactFlag && scoreTuple.lineIndex < best.lineIndex)
            || (scoreTuple.tier === best.tier && scoreTuple.exactFlag === best.exactFlag && scoreTuple.lineIndex === best.lineIndex && scoreTuple.segIndex < best.segIndex)
            || (scoreTuple.tier === best.tier && scoreTuple.exactFlag === best.exactFlag && scoreTuple.lineIndex === best.lineIndex && scoreTuple.segIndex === best.segIndex && scoreTuple.segLen < best.segLen)
          ) {
            best = scoreTuple;
          }
        }
      }

      if (!best) {
        best = {
          tier: 3,
          exactFlag: 1,
          lineIndex: 0,
          segIndex: 0,
          segLen: raw.length,
          matchedPos: itLines[0]?.pos || '',
          posBucket: itLines[0]?.posBucket || 'other',
          matchedSegment: primaryToken.raw,
        };
      }

      // 将命中行置于最前，确保用户在列表里第一眼就看到对应中文释义
      const orderedLines = [];
      if (itLines[best.lineIndex]) orderedLines.push(itLines[best.lineIndex].line);
      for (let li = 0; li < itLines.length && orderedLines.length < 3; li++) {
        if (li === best.lineIndex) continue;
        if (itLines[li].isDomain && orderedLines.length >= 2) continue;
        orderedLines.push(itLines[li].line);
      }
      const displayGloss = orderedLines.join('；');

      matches.push({
        item: it,
        best,
        displayGloss,
        matchTier: best.tier === 0 ? 'exact' : best.tier === 1 ? 'core' : best.tier === 2 ? 'related' : 'domain',
      });
    }

    matches.sort((a, b) =>
      a.best.tier - b.best.tier
      || a.best.exactFlag - b.best.exactFlag
      || a.best.lineIndex - b.best.lineIndex
      || a.best.segIndex - b.best.segIndex
      || a.best.segLen - b.best.segLen
      || a.item.tierPenalty - b.item.tierPenalty
      || a.item.len - b.item.len
      || (a.item.word < b.item.word ? -1 : a.item.word > b.item.word ? 1 : 0)
    );

    const exactCount = matches.reduce((acc, m) => acc + (m.best.tier === 0 ? 1 : 0), 0);
    const sliced = limit > 0 ? matches.slice(0, limit) : matches;

    return {
      query: cleaned,
      tokens,
      totalCount: matches.length,
      exactCount,
      items: sliced.map(m => ({
        word: m.item.word,
        phonetic: m.item.phonetic || undefined,
        pos: m.best.matchedPos || undefined,
        posBucket: m.best.posBucket,
        meaningZh: m.displayGloss,
        matchedSegment: m.best.matchedSegment,
        matchTier: m.matchTier,
        inExamPack: m.item.inCoreExam,
      })),
    };
  }

  async loadPinyinMap() {
    if (this._pinyinMapPromise) return this._pinyinMapPromise;
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app.vault.adapter;
    const gzPath = root + '/dictionaries/pinyin-map.json.gz';
    const jsonPath = root + '/dictionaries/pinyin-map.json';
    const loadRaw = async () => {
      if (typeof adapter.readBinary === 'function') {
        try {
          const bin = await adapter.readBinary(gzPath);
          if (bin && bin.byteLength > 0) {
            const text = await gunzipBytesToUtf8(bin);
            return JSON.parse(text);
          }
        } catch (err) {
          ciyuDiagLog('dict:pinyinMapGz', err);
        }
      }
      try {
        const text = await adapter.read(jsonPath);
        return JSON.parse(text);
      } catch (err) {
        ciyuDiagLog('dict:pinyinMapJson', err);
      }
      return null;
    };
    this._pinyinMapPromise = loadRaw().then(data => {
      if (!data || typeof data !== 'object' || !data.s) return null;
      const charToPinyin = new Map();
      for (const [py, chars] of Object.entries(data.s)) {
        for (const ch of chars) {
          if (!charToPinyin.has(ch)) charToPinyin.set(ch, py);
        }
      }
      return {
        charToPinyin,
        overrides: data.p && typeof data.p === 'object' ? data.p : {},
      };
    }).catch(err => {
      ciyuDiagLog('dict:pinyinMapLoad', err);
      this._pinyinMapPromise = null;
      return null;
    });
    return this._pinyinMapPromise;
  }

  async ensurePinyinReverseIndex() {
    const zhIndex = await this.ensureZhReverseIndex();
    if (this._pinyinIndex && this._pinyinIndex.cacheKey === zhIndex.cacheKey) {
      return this._pinyinIndex;
    }
    const pyMap = await this.loadPinyinMap();
    if (!pyMap || !zhIndex.items.length) {
      return { cacheKey: zhIndex.cacheKey, byPinyin: new Map(), prefixEntries: [], zhIndex };
    }

    const { charToPinyin, overrides } = pyMap;
    const toPinyinVariants = zh => {
      let base = Object.hasOwn(overrides, zh) ? overrides[zh] : '';
      if (!base) {
        for (const ch of zh) {
          const p = charToPinyin.get(ch);
          if (!p) return [];
          base += p;
        }
      }
      const variants = [base];
      if (base.includes('v')) variants.push(base.replace(/v/g, 'u'));
      return variants;
    };

    const isHan1To6 = s => {
      const len = s.length;
      if (len === 0 || len > 6) return false;
      for (let i = 0; i < len; i++) {
        const c = s.charCodeAt(i);
        if (c < 0x4e00 || c > 0x9fff) return false;
      }
      return true;
    };

    const stats = new Map();
    for (let idx = 0; idx < zhIndex.items.length; idx++) {
      const it = zhIndex.items[idx];
      const itLines = getZhItemLines(it);
      let nonDomainLi = 0;
      const seenForWord = new Set();
      const isSimpleAscii = it.len <= 7 && ASCII_ALPHA_RE.test(it.word);
      for (let li = 0; li < itLines.length; li++) {
        const ln = itLines[li];
        const effLi = ln.isDomain ? 99 : nonDomainLi++;
        for (let si = 0; si < ln.segs.length; si++) {
          let rawClean = ln.segs[si].clean;
          if (rawClean.charCodeAt(0) === 0x4f7f) rawClean = rawClean.slice(1).trim();
          if (!isHan1To6(rawClean)) continue;
          const lastChar = rawClean.charCodeAt(rawClean.length - 1);
          const hasDe = rawClean.length >= 3 && (lastChar === 0x7684 || lastChar === 0x5730);
          const formCount = hasDe ? 2 : 1;
          for (let fi = 0; fi < formCount; fi++) {
            const zh = fi === 0 ? rawClean : rawClean.slice(0, -1);
            if (seenForWord.has(zh)) continue;
            seenForWord.add(zh);
            let st = stats.get(zh);
            if (!st) {
              st = { primaryShort: 0, primary: 0, exact: 0, examExact: 0, total: 0 };
              stats.set(zh, st);
            }
            st.total++;
            if (!ln.isDomain) {
              st.exact++;
              if (it.inCoreExam) st.examExact++;
              if (effLi === 0 && si <= 1) {
                st.primary++;
                if (isSimpleAscii) st.primaryShort++;
              }
            }
          }
        }
      }
    }

    const byPinyin = new Map();
    for (const [zh, st] of stats.entries()) {
      if (zh.length === 1 && st.primary === 0 && st.exact < 2) continue;
      const baseScore =
        Math.min(st.primaryShort, 3) * 6
        + st.primary * 6
        + st.exact * 2.5
        + st.examExact * 1.2
        + (zh.length === 2 ? 3 : 0);
      const variants = toPinyinVariants(zh);
      for (const py of variants) {
        if (!byPinyin.has(py)) byPinyin.set(py, []);
        byPinyin.get(py).push({ zh, py, baseScore });
      }
    }

    const prefixEntries = [];
    for (const [key, list] of byPinyin.entries()) {
      list.sort((a, b) => b.baseScore - a.baseScore || a.zh.length - b.zh.length || (a.zh < b.zh ? -1 : a.zh > b.zh ? 1 : 0));
      if (key.length >= 4 && list[0] && list[0].baseScore >= 10) {
        prefixEntries.push({
          key,
          topZh: list[0].zh,
          topBaseScore: list[0].baseScore,
        });
      }
    }
    prefixEntries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

    this._pinyinIndex = { cacheKey: zhIndex.cacheKey, byPinyin, prefixEntries, zhIndex, zhHitCountCache: new Map() };
    return this._pinyinIndex;
  }

  /**
   * 离线拼音反查英语（「猜你想搜」：如 zeren -> 责任 -> responsibility / duty）
   * @param {string} rawQuery
   * @param {{ limit?: number, allowPrefix?: boolean, preferredZh?: string }} options
   */
  async searchByPinyin(rawQuery, options = {}) {
    const norm = normalizePinyinInput(rawQuery);
    if (!norm) return null;
    const limit = typeof options.limit === 'number' ? options.limit : 8;
    const allowPrefix = options.allowPrefix !== false;
    const preferredZh = String(options.preferredZh || '').trim();

    // 若用户输入了空格或撇号（如 ze'ren / ze ren / good luck），必须每一段都是合法拼音音节，
    // 这样英文短语（如 good luck / in front）会在 0.01ms 内直接排除，绝不误触发拼音联想
    if (norm.hasExplicitSep && !segmentPinyinSyllables(norm)) {
      return null;
    }

    const index = await this.ensurePinyinReverseIndex();
    if (!index.byPinyin.size) return null;

    let matchMode = 'exact';
    let rawCandidates = [];

    const exactList = index.byPinyin.get(norm.compact);
    if (exactList && exactList.length > 0) {
      rawCandidates = exactList.slice(0, 8);
    } else if (allowPrefix && !norm.hasExplicitSep && norm.compact.length >= 4) {
      matchMode = 'prefix';
      const arr = index.prefixEntries;
      let lo = 0;
      let hi = arr.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (arr[mid].key < norm.compact) lo = mid + 1;
        else hi = mid;
      }
      const prefixHits = [];
      for (let i = lo; i < arr.length && prefixHits.length < 40; i++) {
        const entry = arr[i];
        if (!entry.key.startsWith(norm.compact)) break;
        const extraLen = entry.key.length - norm.compact.length;
        if (extraLen > 5) continue;
        prefixHits.push({
          zh: entry.topZh,
          py: entry.key,
          baseScore: entry.topBaseScore - extraLen * 6,
        });
      }
      if (!prefixHits.length) return null;
      prefixHits.sort((a, b) => b.baseScore - a.baseScore || a.py.length - b.py.length);
      const seenZh = new Set();
      for (const h of prefixHits) {
        if (seenZh.has(h.zh)) continue;
        seenZh.add(h.zh);
        rawCandidates.push(h);
        if (rawCandidates.length >= 6) break;
      }
    } else {
      return null;
    }

    if (!rawCandidates.length) return null;

    // 统计每个候选中文词在离线词库中的真实英文命中数：单趟扫描所有未命中缓存的候选 + 索引级缓存，消除 8×全量重复遍历
    const zhItems = index.zhIndex.items;
    const hitCache = index.zhHitCountCache || (index.zhHitCountCache = new Map());
    const uncachedZhs = [];
    for (let k = 0; k < rawCandidates.length; k++) {
      const zh = rawCandidates[k].zh;
      if (!hitCache.has(zh)) uncachedZhs.push(zh);
    }
    if (uncachedZhs.length > 0) {
      const counts = new Int32Array(uncachedZhs.length);
      for (let i = 0; i < zhItems.length; i++) {
        const raw = zhItems[i].raw;
        for (let k = 0; k < uncachedZhs.length; k++) {
          if (raw.includes(uncachedZhs[k])) counts[k]++;
        }
      }
      for (let k = 0; k < uncachedZhs.length; k++) {
        hitCache.set(uncachedZhs[k], counts[k]);
      }
    }
    const ranked = rawCandidates.map(c => {
      const hitCount = hitCache.get(c.zh) || 0;
      const finalScore = c.baseScore + Math.sqrt(hitCount) * 12;
      return {
        zh: c.zh,
        pinyin: c.py,
        formattedPinyin: formatPinyinDisplay(c.py),
        hitCount,
        finalScore,
      };
    }).filter(c => c.hitCount > 0);

    if (!ranked.length) return null;
    ranked.sort((a, b) => b.finalScore - a.finalScore || b.hitCount - a.hitCount || a.zh.length - b.zh.length);

    const candidates = ranked.slice(0, 6).map(({ zh, pinyin, formattedPinyin, hitCount }) => ({
      zh,
      pinyin,
      formattedPinyin,
      hitCount,
    }));

    const selected = (preferredZh && candidates.find(c => c.zh === preferredZh)) || candidates[0];
    const reverseResult = await this.searchByChinese(selected.zh, { limit });
    if (!reverseResult || !reverseResult.items.length) return null;

    reverseResult.pinyinSourceQuery = String(rawQuery || '').trim();
    reverseResult.pinyinFormatted = selected.formattedPinyin || selected.pinyin;
    reverseResult.pinyinCandidates = candidates;

    return {
      query: String(rawQuery || '').trim(),
      compact: norm.compact,
      matchMode,
      formattedPinyin: selected.formattedPinyin || selected.pinyin,
      selectedZh: selected.zh,
      candidates,
      reverseResult,
    };
  }

  async loadWordNetCore() {
    if (this._wordNetCorePromise) return this._wordNetCorePromise;
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app.vault.adapter;
    const gzPath = root + '/dictionaries/wordnet-core.json.gz';
    const jsonPath = root + '/dictionaries/wordnet-core.json';
    const loadRaw = async () => {
      if (typeof adapter.readBinary === 'function') {
        try {
          const bin = await adapter.readBinary(gzPath);
          if (bin && bin.byteLength > 0) {
            const text = await gunzipBytesToUtf8(bin);
            return JSON.parse(text);
          }
        } catch (err) {
          ciyuDiagLog('dict:wordNetCoreGz', err);
        }
      }
      try {
        const text = await adapter.read(jsonPath);
        return JSON.parse(text);
      } catch (err) {
        ciyuDiagLog('dict:wordNetCoreJson', err);
      }
      return null;
    };
    this._wordNetCorePromise = loadRaw().then(data => {
      return data && typeof data === 'object' ? data : null;
    }).catch(err => {
      ciyuDiagLog('dict:wordNetCoreLoad', err);
      this._wordNetCorePromise = null;
      return null;
    });
    return this._wordNetCorePromise;
  }

  async loadRootsCore() {
    if (this._rootsCorePromise) return this._rootsCorePromise;
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app.vault.adapter;
    const gzPath = root + '/dictionaries/roots-core.json.gz';
    const jsonPath = root + '/dictionaries/roots-core.json';
    const loadRaw = async () => {
      if (typeof adapter.readBinary === 'function') {
        try {
          const bin = await adapter.readBinary(gzPath);
          if (bin && bin.byteLength > 0) {
            const text = await gunzipBytesToUtf8(bin);
            return JSON.parse(text);
          }
        } catch (err) {
          ciyuDiagLog('dict:rootsCoreGz', err);
        }
      }
      try {
        const text = await adapter.read(jsonPath);
        return JSON.parse(text);
      } catch (err) {
        ciyuDiagLog('dict:rootsCoreJson', err);
      }
      return null;
    };
    this._rootsCorePromise = loadRaw().then(data => {
      if (!data || typeof data !== 'object') return null;
      const specials = data.specials && typeof data.specials === 'object' ? data.specials : {};
      const roots = Array.isArray(data.roots) ? data.roots : [];
      const rootById = new Map();
      const wordToRoot = new Map();
      for (let i = 0; i < roots.length; i++) {
        const r = roots[i];
        if (!r?.id) continue;
        rootById.set(r.id, r);
        const cogs = Array.isArray(r.cognates) ? r.cognates : [];
        for (let j = 0; j < cogs.length; j++) {
          const w = String(cogs[j] || '').toLowerCase().trim();
          if (w && !wordToRoot.has(w)) wordToRoot.set(w, r);
        }
      }
      return { specials, roots, rootById, wordToRoot };
    }).catch(err => {
      ciyuDiagLog('dict:rootsCoreLoad', err);
      this._rootsCorePromise = null;
      return null;
    });
    return this._rootsCorePromise;
  }

  /**
   * 离线 0ms 词源与词素积木引擎（内置 roots-core.json.gz + ECDICT 同源词实词校验）
   * @param {string} term
   */
  async analyzeWordEtymologyOffline(term) {
    const key = dictionaryKey(term);
    if (!/^[a-z]{3,40}$/u.test(key)) return null;

    const vocabSet = new Set(
      (Array.isArray(this.plugin.cards) ? this.plugin.cards : [])
        .map(c => dictionaryKey(c?.term || ''))
        .filter(Boolean)
    );
    const orderedIds = [
      ...(this.plugin.settings.dictionaryPacks || []),
      ...WORD_PACKS.map(p => p.id),
    ].filter((id, idx, arr) => WORD_PACKS.some(p => p.id === id) && arr.indexOf(id) === idx);
    const cacheKey = `${orderedIds.join(',')}|${key}`;

    // LRU-128 缓存：同源词互跳 0.01ms 秒回，并实时刷新每个同源词的 inVocabulary 状态
    if (this._etymologyCache?.has(cacheKey)) {
      const hit = this._etymologyCache.get(cacheKey);
      this._etymologyCache.delete(cacheKey);
      this._etymologyCache.set(cacheKey, hit);
      if (!hit) return null;
      return {
        ...hit,
        morphemes: hit.morphemes.map(m => ({
          ...m,
          cognates: m.cognates?.map(c => ({ ...c, inVocabulary: vocabSet.has(c.word) })),
        })),
      };
    }

    const core = await this.loadRootsCore();
    if (!core) return null;

    const loadedPacks = [];
    const packResults = await Promise.all(orderedIds.map(id => this.loadLocalOnly(id)));
    for (let p = 0; p < orderedIds.length; p++) {
      const entries = packResults[p];
      if (entries && typeof entries === 'object') loadedPacks.push({ id: orderedIds[p], entries });
    }
    const lookupRaw = w => {
      for (let p = 0; p < loadedPacks.length; p++) {
        if (Object.hasOwn(loadedPacks[p].entries, w)) return loadedPacks[p].entries[w];
      }
      return null;
    };
    const metaData = await this.loadWordMeta?.().catch(() => null);
    const getExamTag = w => {
      if (!metaData || !Object.hasOwn(metaData, w)) return '';
      const info = decodeWordMetaRecord(metaData[w]);
      if (info?.examTags?.length) return info.examTags[0];
      return '';
    };

    const saveCache = val => {
      if (!this._etymologyCache) return val;
      if (this._etymologyCache.size >= 128) {
        const oldest = this._etymologyCache.keys().next().value;
        if (oldest !== undefined) this._etymologyCache.delete(oldest);
      }
      this._etymologyCache.set(cacheKey, val);
      return val;
    };

    const stripParenOrigin = s => String(s || '').replace(/[（(](?:拉丁|古希腊|希腊|古诺斯|古法语|古英语|意大利语|捷克语)[^）)]*[）)]/gu, '').trim() || String(s || '').trim();

    const hydrateCognates = (rawList, excludeWord, maxCount = 6) => {
      const out = [];
      const seen = new Set([excludeWord]);
      for (let i = 0; i < (rawList || []).length; i++) {
        const w = String(rawList[i] || '').toLowerCase().trim();
        if (!w || seen.has(w)) continue;
        seen.add(w);
        const rec = lookupRaw(w);
        if (!rec?.[1]) continue;
        out.push({
          word: w,
          meaningZh: compactDictGloss(rec[1]),
          tag: getExamTag(w) || undefined,
          inVocabulary: vocabSet.has(w),
        });
        if (out.length >= maxCount) break;
      }
      return out;
    };

    const preHintMap = {
      ad: '朝向、加强', ab: '离开、偏离', con: '共同、完全', com: '共同、完全', col: '共同', cor: '共同',
      ex: '向外、出', e: '向外、出', en: '使……进入', em: '使……', ob: '朝向、对抗', op: '对抗',
      per: '贯穿、彻底', pro: '向前、支持', se: '分离', syn: '共同、一起', sym: '共同、一起',
      tele: '远程', anti: '反、抗', auto: '自我', bi: '二、双', tri: '三', mono: '单一',
      epi: '在……之上', pan: '全部、广泛', hypo: '在……之下', hyper: '过度、超级',
      extra: '超出', infra: '在……之下', retro: '向后', circum: '环绕', bene: '好、善', mal: '坏、恶',
      il: '否定、向内', ir: '否定、向内', a: '无、加强', an: '无、非', di: '二、分离',
      contra: '反对、相反', contro: '反对、相反', sus: '在……之下',
      uni: '一、统一', disap: '否定、偏离', uncom: '否定、共同', incon: '否定、共同',
    };

    const buildRootResult = (matchedRoot, matchedForm, matchIdx, sourceTag, guardText) => {
      const formsSorted = [...(matchedRoot.forms || [])].sort((a, b) => b.length - a.length);
      const morphemes = [];
      if (matchIdx > 0) {
        const pre = key.slice(0, matchIdx);
        const preRule = WORD_PREFIX_RULES.find(([pf]) => pf === pre);
        const preMeaning = preRule
          ? preRule[1].replace(/^[^（]+（前缀：|）$/gu, '')
          : (preHintMap[pre] || '前缀');
        morphemes.push({
          role: 'prefix',
          form: `${pre}-`,
          meaningZh: preMeaning,
        });
      }

      const rootDisplayForm = matchedForm || formsSorted[0] || matchedRoot.id;
      const otherVariants = (matchedRoot.forms || []).filter(f => f !== rootDisplayForm).map(f => `${f}-`);
      morphemes.push({
        role: 'root',
        form: matchIdx >= 0 ? rootDisplayForm : `${rootDisplayForm}-`,
        variants: otherVariants.length ? otherVariants : undefined,
        meaningZh: matchedRoot.meaningZh,
        cognates: hydrateCognates(matchedRoot.cognates || [], key, 6),
      });

      if (matchIdx >= 0 && matchIdx + matchedForm.length < key.length) {
        const suf = key.slice(matchIdx + matchedForm.length);
        if (suf.length >= 1) {
          const sufRule = WORD_SUFFIX_RULES.find(([sf]) => suf === sf || suf.endsWith(sf));
          const sufMeaning = sufRule
            ? sufRule[1].replace(/^[^（]+（|）$/gu, '')
            : '词尾变化';
          morphemes.push({
            role: 'suffix',
            form: `-${suf}`,
            meaningZh: sufMeaning,
          });
        }
      }

      const modernGloss = directRec?.[1] ? compactDictGloss(directRec[1]) : '';
      const formulaParts = morphemes.map(m => {
        const shortM = String(m.meaningZh || '').split(/[、，,；;]/u)[0].trim();
        return shortM ? `${m.form}（${shortM}）` : m.form;
      });
      const chain = [
        { lang: matchedRoot.lang, term: matchedRoot.etymon, glossZh: matchedRoot.meaningZh },
        { lang: '现代英语', term: key, glossZh: modernGloss || key },
      ];
      return saveCache({
        word: key,
        etymologyType: morphemes.length > 1 ? 'affixed' : 'single_root',
        originLang: `${matchedRoot.lang}词源`,
        confidence: 'high',
        source: sourceTag,
        verified: true,
        guardLabel: guardText,
        morphemes,
        chain,
        memoryHook: modernGloss
          ? `${formulaParts.join(' + ')} → ${modernGloss}`
          : `${formulaParts.join(' + ')}（源自${matchedRoot.lang} ${matchedRoot.etymon}）`,
      });
    };

    // 还原词形原形（如 resilient -> resilient, disasters -> disaster）
    let baseWord = key;
    const directRec = lookupRaw(key);
    if (directRec?.[2]?.['0']) {
      const b = dictionaryKey(directRec[2]['0']);
      if (b && /^[a-z]{3,40}$/u.test(b)) baseWord = b;
    }

    // 1. 优先命中精选典故 / 防强拆特例表
    const special = core.specials[key] || (baseWord !== key ? core.specials[baseWord] : null);
    if (special) {
      const morphemes = (special.morphemes || []).map(m => {
        const rootDef = m.rootId ? core.rootById.get(m.rootId) : null;
        const rawCogs = Array.isArray(m.cognates) && m.cognates.length > 0
          ? m.cognates
          : (rootDef?.cognates || []);
        const cognates = hydrateCognates(rawCogs, key, 6);
        return {
          role: m.role || 'root',
          form: m.form,
          variants: Array.isArray(m.variants) && m.variants.length ? m.variants : undefined,
          meaningZh: stripParenOrigin(m.meaningZh),
          cognates: cognates.length ? cognates : undefined,
        };
      });
      return saveCache({
        word: key,
        etymologyType: special.etymologyType || 'affixed',
        originLang: special.originLang || '拉丁语借词',
        confidence: 'high',
        source: 'offline-curated',
        verified: true,
        guardLabel: special.etymologyType === 'compound' || special.etymologyType === 'proper_noun'
          ? '离线词源 · 防强拆校验'
          : '离线权威词源 · ECDICT 校验',
        morphemes,
        chain: Array.isArray(special.chain) ? special.chain : [],
        memoryHook: special.memoryHook || '',
      });
    }

    // 2. 命中核心拉丁/希腊词根同源表（wordToRoot）
    const matchedRoot = core.wordToRoot.get(key) || (baseWord !== key ? core.wordToRoot.get(baseWord) : null);
    if (matchedRoot) {
      const formsSorted = [...(matchedRoot.forms || [])].sort((a, b) => b.length - a.length);
      let matchedForm = '';
      let matchIdx = -1;
      for (let i = 0; i < formsSorted.length; i++) {
        const idx = key.indexOf(formsSorted[i]);
        if (idx >= 0) {
          matchedForm = formsSorted[i];
          matchIdx = idx;
          break;
        }
      }
      return buildRootResult(matchedRoot, matchedForm, matchIdx, 'offline-root', '离线词根库 · ECDICT 校验');
    }

    // 2.5 词干归并 + 长词根（≥4 字母高区分度）安全扫描，覆盖 4,000–5,000+ 考纲派生词且零包体增量
    if (key.length >= 6) {
      // 2.5a 先试剥离常见后缀还原同根词（如 controversial -> controversy -> vert/vers, constructive -> construct -> struct）
      for (let i = 0; i < WORD_SUFFIX_RULES.length; i++) {
        const [sf, , recover] = WORD_SUFFIX_RULES[i];
        if (!key.endsWith(sf) || key.length - sf.length < 4) continue;
        const cands = recover(key.slice(0, -sf.length));
        for (let ci = 0; ci < cands.length; ci++) {
          const hit = core.wordToRoot.get(cands[ci]);
          if (hit) {
            const formsSorted = [...(hit.forms || [])].sort((a, b) => b.length - a.length);
            for (let fi = 0; fi < formsSorted.length; fi++) {
              const idx = key.indexOf(formsSorted[fi]);
              if (idx >= 0) {
                return buildRootResult(hit, formsSorted[fi], idx, 'offline-root', '离线词根归并 · ECDICT 校验');
              }
            }
          }
        }
      }
      // 2.5b 安全长词根扫描：仅匹配 >= 4 字母的高区分度词根，且前/后缀必须为空或合法已知词缀
      const validPrefixes = new Set([
        ...WORD_PREFIX_RULES.map(([pf]) => pf),
        ...Object.keys(preHintMap),
      ]);
      const validSuffixes = new Set([
        ...WORD_SUFFIX_RULES.map(([sf]) => sf),
        'e', 'ed', 'es', 'ing', 'ion', 'ive', 'al', 'ial', 'ic', 'ical', 'y', 's', 'ory', 'ary', 'ure', 'ance', 'ence',
        'able', 'ible', 'ation', 'ition', 'ative', 'itive', 'ality', 'ility', 'ism', 'ist', 'ize', 'ise',
      ]);
      let bestHit = null;
      for (let i = 0; i < core.roots.length; i++) {
        const r = core.roots[i];
        const forms = r.forms || [];
        for (let fi = 0; fi < forms.length; fi++) {
          const form = forms[fi];
          if (form.length < 4) continue;
          const idx = key.indexOf(form);
          if (idx < 0) continue;
          const pre = key.slice(0, idx);
          const suf = key.slice(idx + form.length);
          const preOk = !pre || validPrefixes.has(pre);
          const sufOk = !suf || validSuffixes.has(suf);
          if (!preOk || !sufOk) continue;
          if (!bestHit || form.length > bestHit.form.length) {
            bestHit = { root: r, form, idx };
          }
        }
      }
      if (bestHit) {
        return buildRootResult(bestHit.root, bestHit.form, bestHit.idx, 'offline-root', '离线长词根匹配 · ECDICT 校验');
      }
    }

    return saveCache(null);
  }

  /**
   * 离线构建四象限发散词网（近义辨析 / 反义对照 / 同源词族 / 形近·联想）：
   * Tier 1: 内置四六级+考研高频近反义词网（wordnet-core.json.gz，0ms 秒弹）
   * Tier 2: 未收录词自动走 ECDICT 中文反查近义 + 构词否定反义 + 词族 + 形近易混词
   * @param {string} term
   * @param {any} [entry]
   */
  async buildWordMindMap(term, entry = null) {
    const key = dictionaryKey(term);
    if (!/^[a-z][a-z'-]{1,36}$/u.test(key) || key.includes(' ')) return null;

    const orderedIds = [
      ...(this.plugin.settings.dictionaryPacks || []),
      ...WORD_PACKS.map(p => p.id),
    ].filter((id, idx, arr) => WORD_PACKS.some(p => p.id === id) && arr.indexOf(id) === idx);
    const mindMapCacheKey = `${orderedIds.join(',')}|${key}|${entry?.translation || ''}|${Array.isArray(entry?.derivatives) ? entry.derivatives.join(',') : ''}`;
    if (this._mindMapCache?.has(mindMapCacheKey)) {
      const hit = this._mindMapCache.get(mindMapCacheKey);
      // LRU refresh + 返回浅拷贝，避免 UI 选中态修改污染缓存
      this._mindMapCache.delete(mindMapCacheKey);
      this._mindMapCache.set(mindMapCacheKey, hit);
      return hit ? { ...hit, nodes: hit.nodes.map(n => ({ ...n })) } : null;
    }

    const loadedPacks = [];
    const packResults = await Promise.all(orderedIds.map(id => this.loadLocalOnly(id)));
    for (let p = 0; p < orderedIds.length; p++) {
      const entries = packResults[p];
      if (entries && typeof entries === 'object') loadedPacks.push({ id: orderedIds[p], entries });
    }
    if (!loadedPacks.length) return null;

    const lookupRaw = w => {
      for (const { entries } of loadedPacks) {
        if (Object.hasOwn(entries, w)) return entries[w];
      }
      return null;
    };
    const shortCue = (rawTrans, maxLen = 18) => {
      const parsed = parseZhTranslationLines(rawTrans || '');
      const pieces = [];
      for (const ln of parsed) {
        if (ln.isDomain) continue;
        for (const seg of ln.segs) {
          const t = seg.clean.trim();
          if (!t || pieces.includes(t)) continue;
          pieces.push(t);
          if (pieces.length >= 2) break;
        }
        if (pieces.length >= 2) break;
      }
      const joined = pieces.join('；') || compactDictGloss(rawTrans || '');
      return joined.length > maxLen ? joined.slice(0, maxLen - 1) + '…' : joined;
    };

    // 还原词形原形（如 persisted -> persist），以便命中核心词网
    const directRec = lookupRaw(key);
    let baseWord = key;
    if (directRec?.[2]?.['0']) {
      const b = dictionaryKey(directRec[2]['0']);
      if (b && /^[a-z][a-z'-]{1,36}$/u.test(b)) baseWord = b;
    } else {
      for (const { id, entries } of loadedPacks) {
        const alias = this.formAliases(id, entries).get(key);
        if (alias) { baseWord = alias; break; }
      }
    }

    const coreMap = await this.loadWordNetCore();
    const coreRec = (coreMap && (coreMap[key] || (baseWord !== key ? coreMap[baseWord] : null))) || null;
    const usedWords = new Set([key]);
    const nodes = [];

    const pushNode = (group, word, cue, tag, phonetic = '') => {
      const norm = String(word || '').trim();
      const low = norm.toLowerCase();
      if (!norm || usedWords.has(low)) return false;
      usedWords.add(low);
      nodes.push({
        id: `${group}-${low.replace(/[^a-z0-9]+/gu, '-')}`,
        group,
        word: norm,
        phonetic: phonetic || undefined,
        cue: cue || '',
        tag,
        selected: false,
      });
      return true;
    };

    // 1. 近义辨析 (syn): Tier 1 优先 -> Tier 2 中文反查补足
    let synCount = 0;
    const coreSyns = Array.isArray(coreRec?.[0]) ? coreRec[0] : [];
    for (const w of coreSyns) {
      if (synCount >= 4) break;
      const rec = lookupRaw(w);
      if (!rec) continue;
      if (pushNode('syn', w, shortCue(rec[1]), '近义', rec[0] || '')) synCount++;
    }

    const selfTrans = directRec?.[1] || entry?.translation || '';
    const selfParsed = parseZhTranslationLines(selfTrans);
    const selfPosBuckets = new Set(selfParsed.filter(l => !l.isDomain && l.posBucket !== 'other').map(l => l.posBucket));

    if (synCount < 3 && selfParsed.length > 0) {
      const seedGlosses = [];
      for (const ln of selfParsed) {
        if (ln.isDomain) continue;
        for (const seg of ln.segs) {
          const g = seg.clean.replace(/^使/u, '').trim();
          if (/^\p{Script=Han}{2,4}$/u.test(g) && !seedGlosses.includes(g)) {
            seedGlosses.push(g);
            if (seedGlosses.length >= 2) break;
          }
        }
        if (seedGlosses.length >= 2) break;
      }
      for (const g of seedGlosses) {
        if (synCount >= 3) break;
        const rev = await this.searchByChinese(g, { limit: 12 });
        for (const item of rev?.items || []) {
          if (synCount >= 3) break;
          const w = item.word.toLowerCase();
          if (usedWords.has(w) || w.includes(' ')) continue;
          if (selfPosBuckets.size > 0 && item.posBucket !== 'other' && !selfPosBuckets.has(item.posBucket)) continue;
          // 跳过同词根派生（留给词族分枝）
          if (w.length >= 4 && key.length >= 4 && (w.startsWith(key.slice(0, 4)) || key.startsWith(w.slice(0, 4)))) continue;
          if (item.matchTier !== 'exact' && item.matchTier !== 'core') continue;
          const rec = lookupRaw(w);
          if (pushNode('syn', w, shortCue(rec?.[1] || item.meaningZh), '近义', rec?.[0] || item.phonetic || '')) {
            synCount++;
          }
        }
      }
    }

    // 2. 反义对照 (ant): Tier 1 优先 -> Tier 2 构词否定兜底
    let antCount = 0;
    const coreAnts = Array.isArray(coreRec?.[1]) ? coreRec[1] : [];
    for (const w of coreAnts) {
      if (antCount >= 4) break;
      const rec = lookupRaw(w);
      if (!rec) continue;
      if (pushNode('ant', w, shortCue(rec[1]), '反义', rec[0] || '')) antCount++;
    }
    if (antCount < 2) {
      const morphCandidates = [];
      for (const pf of ['un', 'in', 'im', 'il', 'ir', 'dis', 'non']) {
        morphCandidates.push(pf + key);
        if (key.startsWith(pf) && key.length - pf.length >= 4) {
          morphCandidates.push(key.slice(pf.length));
        }
      }
      if (key.endsWith('ful') && key.length >= 6) morphCandidates.push(key.slice(0, -3) + 'less');
      if (key.endsWith('less') && key.length >= 7) morphCandidates.push(key.slice(0, -4) + 'ful');
      if (key.startsWith('over') && key.length >= 7) morphCandidates.push('under' + key.slice(4));
      if (key.startsWith('under') && key.length >= 8) morphCandidates.push('over' + key.slice(5));
      for (const cand of morphCandidates) {
        if (antCount >= 3) break;
        const rec = lookupRaw(cand);
        if (!rec) continue;
        const hasNeg = /[不无非未失缺反难绝]|缺乏|没有|取消|解除|反对/u.test(rec[1] || '')
          || /[不无非未失缺反难绝]|缺乏|没有|取消|解除|反对/u.test(selfTrans);
        if (!hasNeg) continue;
        if (pushNode('ant', cand, shortCue(rec[1]), '反义', rec[0] || '')) antCount++;
      }
    }

    // 3. 同源词族 (fam): 复用离线 ECDICT 构词分析 + 条目已有派生词
    let famCount = 0;
    const family = await this.analyzeWordFamily(key).catch(err => {
      ciyuDiagLog(`dict:mindMapWordFamily:${key}`, err);
      return { roots: [], derivatives: [] };
    });
    const famRawList = [
      ...(Array.isArray(entry?.derivatives) ? entry.derivatives : []),
      ...(family?.derivatives || []),
    ];
    for (const raw of famRawList) {
      if (famCount >= 4) break;
      const [wPart, zhPart] = String(raw || '').split(/\s+(?:—|–|\|)\s+/u);
      const w = (wPart || '').trim().toLowerCase();
      if (!w || !/^[a-z][a-z'-]{1,36}$/u.test(w)) continue;
      const rec = lookupRaw(w);
      const cue = zhPart ? zhPart.trim().slice(0, 18) : (rec ? shortCue(rec[1]) : '');
      if (pushNode('fam', w, cue, '词族', rec?.[0] || '')) famCount++;
    }
    if (famCount < 2 && baseWord !== key) {
      const rec = lookupRaw(baseWord);
      if (rec && pushNode('fam', baseWord, shortCue(rec[1]), '原形', rec[0] || '')) famCount++;
    }

    // 4. 形近·联想 (assoc): 优先捕获真题形近易混词（如 curious <-> furious, adapt <-> adopt）+ 搭配
    let assocCount = 0;
    if (key.length >= 4) {
      try {
        const sugIdx = await this.ensureSuggestIndex();
        const confusables = [];
        const qMask = letterBitmask(key);
        for (let len = Math.max(4, key.length - 1); len <= key.length + 1; len++) {
          const bucket = sugIdx.byLen.get(len);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const it = bucket[i];
            if (usedWords.has(it.word) || it.tierPenalty > 0.05) continue;
            // 排除同词干变形（如 curious -> curiosity 已在词族中）
            if (it.word.startsWith(key.slice(0, 4)) && Math.abs(it.len - key.length) <= 2) {
              // 仅保留替换核心字母的典型形近词（如 adapt/adopt, affect/effect, complement/compliment）
              if (it.word.startsWith(key) || key.startsWith(it.word)) continue;
            }
            if (popcount32(qMask ^ it.mask) > 3) continue;
            const dist = weightedEditDistance(key, it.word, 1.15);
            if (dist <= 1.15) {
              confusables.push({ item: it, score: dist + it.tierPenalty * 0.5 });
            }
          }
        }
        confusables.sort((a, b) => a.score - b.score || (a.item.word < b.item.word ? -1 : a.item.word > b.item.word ? 1 : 0));
        for (const c of confusables) {
          if (assocCount >= 2) break;
          const rec = lookupRaw(c.item.word);
          const cue = shortCue(rec?.[1] || c.item.gloss, 14);
          if (pushNode('assoc', c.item.word, cue ? `形近 · ${cue}` : '形近易混', '形近', rec?.[0] || c.item.phonetic || '')) {
            assocCount++;
          }
        }
      } catch (err) {
        ciyuDiagLog(`dict:mindMapConfusables:${key}`, err);
      }
    }

    // 补充高频搭配或外围近义延伸
    if (assocCount < 3 && Array.isArray(entry?.phrases)) {
      for (const rawPhrase of entry.phrases) {
        if (assocCount >= 3) break;
        const [ph, zh] = String(rawPhrase || '').split(/\s+(?:—|–|\|)\s+/u);
        const cleanPh = (ph || '').trim();
        if (!cleanPh || cleanPh.length > 28) continue;
        if (pushNode('assoc', cleanPh, (zh || '常用搭配').trim().slice(0, 16), '搭配')) assocCount++;
      }
    }
    if (assocCount < 3 && coreSyns.length > synCount) {
      for (const w of coreSyns.slice(synCount)) {
        if (assocCount >= 3) break;
        const rec = lookupRaw(w);
        if (!rec) continue;
        if (pushNode('assoc', w, shortCue(rec[1]), '延伸', rec[0] || '')) assocCount++;
      }
    }

    if (!nodes.length) return null;

    const result = {
      word: clean(term, 80) || key,
      meaningCue: shortCue(selfTrans, 22),
      source: coreRec ? '离线四六级/考研词网' : '离线词库发散',
      aiEnhanced: false,
      nodes,
    };
    if (this._mindMapCache) {
      if (this._mindMapCache.size >= 64) {
        const oldestKey = this._mindMapCache.keys().next().value;
        if (oldestKey !== undefined) this._mindMapCache.delete(oldestKey);
      }
      this._mindMapCache.set(mindMapCacheKey, { ...result, nodes: result.nodes.map(n => ({ ...n })) });
    }
    return result;
  }

  async analyzeNounCountability(entry, sourceSentence = '') {
    return analyzeNounCountabilityOffline(this, entry, sourceSentence);
  }

  async change(id, operation) {
    if (!this.allPacks().some(pack => pack.id === id)) return;
    if (operation !== 'remove') await this.load(id);
    await this.plugin.commit(draft => {
      const current = draft.settings.dictionaryPacks;
      const others = current.filter(value => value !== id);
      draft.settings.dictionaryPacks = operation === 'remove' ? others
        : operation === 'primary' ? [id, ...others] : [...others, id];
    }, ['dictionaries', 'lookup']);
    if (operation === 'remove') {
      this.loaded.delete(id);
      this.aliases.delete(id);
    }
    this._suggestIndex = null;
    this._zhIndex = null;
    this._pinyinIndex = null;
    this._mindMapCache?.clear();
    this._etymologyCache?.clear();
  }
}


// ==================== 离线名词可数性（cn / un）情景知识库与判定引擎 ====================
// 格式：
// - 双性/情景切换词：[badge, pluralForm, [[tag, meaningZh, usage, example], ...]]
// - 经典纯不可数词：统一在 UNCOUNTABLE_CORE 中定义，附常见量词与避坑提示
const CURATED_NOUN_COUNTABILITY = {
  experience: ['cn/un', 'experiences', [
    ['un', '经验（抽象积累）', '不可加 a/an 或 -s；搭配 rich / practical experience', 'She has rich experience in teaching.'],
    ['cn', '一次经历、体验（具体事件）', '可加 a/an 或复数 experiences', 'It was an unforgettable experience.'],
  ]],
  paper: ['cn/un', 'papers', [
    ['un', '纸、纸张（材料）', '论张用 a piece / sheet of paper', 'I need a sheet of paper to take notes.'],
    ['cn', '论文；试卷；报纸；文件', '常用复数 papers 或 a research paper', 'He published three academic papers this year.'],
  ]],
  work: ['cn/un', 'works', [
    ['un', '工作、劳动（日常事务）', '不可说 a work；用 a piece of work / much work', 'I have a lot of work to finish today.'],
    ['cn', '作品、著作；工程', '文学/艺术作品可数：a work of art / works', 'Shakespeare wrote many famous works.'],
  ]],
  time: ['cn/un', 'times', [
    ['un', '时间（抽象概念）', '搭配 spend time / run out of time', 'Time flies when you are focused.'],
    ['cn', '次数；时代；一段时光', 'three times / have a good time / modern times', 'I have visited Beijing three times.'],
  ]],
  room: ['cn/un', 'rooms', [
    ['cn', '房间、室', '具体空间可数：two rooms / a meeting room', 'The apartment has three bright rooms.'],
    ['un', '空间、余地', '搭配 make room for / room for improvement', 'There is plenty of room for improvement.'],
  ]],
  glass: ['cn/un', 'glasses', [
    ['un', '玻璃（材质）', '指材料不可数：made of glass', 'The window is made of thick glass.'],
    ['cn', '玻璃杯；眼镜（复数 glasses）', 'a glass of water / a pair of glasses', 'Could you pass me a glass of water?'],
  ]],
  light: ['cn/un', 'lights', [
    ['un', '光、光线（自然物理现象）', 'natural light / in the light of', 'Plants need sunlight and water to grow.'],
    ['cn', '灯、光源；信号灯', 'turn off the lights / traffic lights', 'Please turn off the lights before leaving.'],
  ]],
  chicken: ['cn/un', 'chickens', [
    ['un', '鸡肉（食物材料）', '指食材/菜肴不可数', 'We had roast chicken for dinner.'],
    ['cn', '小鸡、活鸡（动物个体）', '指活体动物可数', 'My grandmother raises ten chickens.'],
  ]],
  fish: ['cn/un', 'fish / fishes', [
    ['un', '鱼肉（食材）', '指食物不可数：eat fish', 'Fresh fish is rich in protein.'],
    ['cn', '鱼（个体单复同形；多种鱼用 fishes）', 'two fish（两条鱼）/ tropical fishes（多种鱼）', 'He caught three big fish in the lake.'],
  ]],
  exercise: ['cn/un', 'exercises', [
    ['un', '体育锻炼、运动（泛指）', '搭配 take / do regular exercise', 'Regular exercise keeps you energetic.'],
    ['cn', '练习题；一套操', 'do grammar exercises / morning exercises', 'Finish the three exercises on page 20.'],
  ]],
  hair: ['cn/un', 'hairs', [
    ['un', '头发（整体统称）', '不可说 a hair；用 long hair / cut one’s hair', 'She has long black hair.'],
    ['cn', '一根头发、几根白发', '特指单根毛发时可数', 'I found a grey hair this morning.'],
  ]],
  coffee: ['cn/un', 'coffees', [
    ['un', '咖啡（饮品/原料）', 'drink coffee / a cup of coffee', 'Too much coffee can affect your sleep.'],
    ['cn', '一份/一杯咖啡（点单口语）', '点单场景可直接说 two coffees', 'Two black coffees, please.'],
  ]],
  tea: ['cn/un', 'teas', [
    ['un', '茶、茶叶（饮品/原料）', 'green tea / a cup of tea', 'Would you like some green tea?'],
    ['cn', '一杯茶；茶的种类', '点单或指各类茶品时可数', 'China produces many famous teas.'],
  ]],
  water: ['cn/un', 'waters', [
    ['un', '水（普通液体）', 'drink water / a bottle of water', 'Clean drinking water is essential.'],
    ['cn', '海域、水域（常用复数 waters）', 'international waters / coastal waters', 'The ship entered international waters.'],
  ]],
  food: ['cn/un', 'foods', [
    ['un', '食物（总称）', 'healthy food / fast food', 'We should avoid wasting food.'],
    ['cn', '某类食品、多种食物', 'processed foods / local foods', 'Processed foods often contain excess sugar.'],
  ]],
  fruit: ['cn/un', 'fruits', [
    ['un', '水果（统称）', 'eat fresh fruit', 'Eat plenty of fresh fruit every day.'],
    ['cn', '多种水果；成果', 'tropical fruits / the fruits of one’s labor', 'The market sells a variety of tropical fruits.'],
  ]],
  cake: ['cn/un', 'cakes', [
    ['un', '蛋糕（切块后的食物物质）', 'have some cake / a piece of cake', 'Would you like a piece of cake?'],
    ['cn', '整个蛋糕、小甜饼', 'bake a birthday cake / cupcakes', 'She baked a chocolate cake for his birthday.'],
  ]],
  chocolate: ['cn/un', 'chocolates', [
    ['un', '巧克力（食材/整块物质）', 'dark chocolate / a bar of chocolate', 'Dark chocolate has a slightly bitter taste.'],
    ['cn', '一颗颗独立包装的巧克力糖', 'a box of chocolates', 'He brought her a box of chocolates.'],
  ]],
  iron: ['cn/un', 'irons', [
    ['un', '铁（金属元素/材料）', 'rich in iron / made of iron', 'Spinach is rich in iron.'],
    ['cn', '熨斗（具体器具）', 'an electric iron', 'She bought a new steam iron.'],
  ]],
  wood: ['cn/un', 'woods', [
    ['un', '木头、木材（材料）', 'made of wood / firewood', 'The table is made of solid wood.'],
    ['cn', '树林（常用复数 woods）', 'walk in the woods', 'We went for a hike in the woods.'],
  ]],
  stone: ['cn/un', 'stones', [
    ['un', '石头、石料（建筑材料）', 'built of stone', 'The old bridge is built of stone.'],
    ['cn', '一块石头、石子；果核', 'throw a stone / precious stones', 'The child skipped a flat stone across the pond.'],
  ]],
  fire: ['cn/un', 'fires', [
    ['un', '火（自然现象/物质）', 'catch fire / on fire / play with fire', 'Humans learned to make fire long ago.'],
    ['cn', '一场火灾；一堆篝火/炉火', 'a forest fire / build a fire', 'Several forest fires broke out this summer.'],
  ]],
  noise: ['cn/un', 'noises', [
    ['un', '噪音、喧闹声（统称）', 'traffic noise / make too much noise', 'Traffic noise kept me awake all night.'],
    ['cn', '某种具体的响声', 'a strange noise', 'I heard a strange noise outside the door.'],
  ]],
  sound: ['cn/un', 'sounds', [
    ['un', '声音（物理介质/概念）', 'the speed of sound', 'Sound travels slower than light.'],
    ['cn', '某种具体的声响、语音', 'vowel sounds / make a sound', 'She didn’t make a single sound.'],
  ]],
  space: ['cn/un', 'spaces', [
    ['un', '空间、太空（广义）', 'outer space / take up space', 'This desk takes up too much space.'],
    ['cn', '一个空位、空白处', 'a parking space / green spaces', 'It is hard to find a parking space downtown.'],
  ]],
  youth: ['cn/un', 'youths', [
    ['un', '青春、青年时期', 'in one’s youth', 'He traveled widely in his youth.'],
    ['cn', '男青年、小伙子（具体的人）', 'a group of youths', 'A group of local youths volunteered to help.'],
  ]],
  beauty: ['cn/un', 'beauties', [
    ['un', '美、美丽（抽象品质）', 'natural beauty / inner beauty', 'The valley is famous for its natural beauty.'],
    ['cn', '美人；美的事物/亮点', 'a classic beauty / the beauty of it', 'One of the beauties of the plan is its simplicity.'],
  ]],
  failure: ['cn/un', 'failures', [
    ['un', '失败（抽象概念/状态）', 'fear of failure / end in failure', 'Failure is often the mother of success.'],
    ['cn', '一次失败的事或失败的人', 'a complete failure / past failures', 'The experiment was not a total failure.'],
  ]],
  success: ['cn/un', 'successes', [
    ['un', '成功（抽象概念）', 'the key to success / achieve success', 'Persistence is the key to success.'],
    ['cn', '成功的人或一次成功的事件', 'a huge success', 'The charity concert was a huge success.'],
  ]],
  surprise: ['cn/un', 'surprises', [
    ['un', '惊讶、吃惊（情绪）', 'in surprise / to my surprise', 'To my surprise, he agreed immediately.'],
    ['cn', '令人惊喜的事、意外礼物', 'a pleasant surprise', 'What a pleasant surprise to see you here!'],
  ]],
  pleasure: ['cn/un', 'pleasures', [
    ['un', '快乐、愉悦（情绪）', 'with pleasure / take pleasure in', 'Reading brings me great pleasure.'],
    ['cn', '一件乐事、令人愉快的事', 'a pleasure to meet you / simple pleasures', 'It’s a pleasure working with you.'],
  ]],
  danger: ['cn/un', 'dangers', [
    ['un', '危险（抽象状态）', 'in danger / out of danger', 'The hikers were finally out of danger.'],
    ['cn', '具体的危险因素、隐患', 'the dangers of smoking / a danger to', 'He warned us of the hidden dangers.'],
  ]],
  difficulty: ['cn/un', 'difficulties', [
    ['un', '困难、费力（状态）', 'have difficulty (in) doing sth.', 'She had little difficulty solving the puzzle.'],
    ['cn', '具体的难题、困境', 'overcome difficulties / financial difficulties', 'The company is facing financial difficulties.'],
  ]],
  trouble: ['cn/un', 'troubles', [
    ['un', '麻烦、烦恼（泛指）', 'in trouble / have trouble doing sth.', 'We had no trouble finding the station.'],
    ['cn', '具体的烦恼事、动乱（常用复数）', 'share one’s troubles / heart trouble', 'Talking with friends helped ease his troubles.'],
  ]],
  memory: ['cn/un', 'memories', [
    ['un', '记忆力、记性；计算机内存', 'have a good memory / short-term memory', 'Lack of sleep harms short-term memory.'],
    ['cn', '一段回忆、往事', 'childhood memories / a fond memory', 'Those photos brought back fond memories.'],
  ]],
  thought: ['cn/un', 'thoughts', [
    ['un', '思考、思维（过程/能力）', 'deep in thought / food for thought', 'She sat quietly, deep in thought.'],
    ['cn', '一个想法、念头', 'have a thought / share your thoughts', 'Let me know your thoughts on this draft.'],
  ]],
  speech: ['cn/un', 'speeches', [
    ['un', '说话能力、言语（抽象）', 'freedom of speech', 'Freedom of speech is widely discussed.'],
    ['cn', '一场演讲、发言', 'deliver / give a speech', 'The principal gave an inspiring speech.'],
  ]],
  language: ['cn/un', 'languages', [
    ['un', '语言（人类交际系统总称）', 'body language / spoken language', 'Language shapes the way we think.'],
    ['cn', '某一门具体语种', 'speak three foreign languages', 'She can speak three foreign languages.'],
  ]],
  business: ['cn/un', 'businesses', [
    ['un', '商业、生意、事务（泛指）', 'do business / mind your own business', 'Doing business requires mutual trust.'],
    ['cn', '一家企业、公司、商店', 'run a small business / local businesses', 'He started a small tech business after graduation.'],
  ]],
  company: ['cn/un', 'companies', [
    ['cn', '公司、企业', 'a tech company / multinational companies', 'She works for a software company.'],
    ['un', '陪伴、做伴', 'keep sb. company / in good company', 'Thank you for keeping me company.'],
  ]],
  service: ['cn/un', 'services', [
    ['un', '服务（质量/行为统称）', 'customer service / at your service', 'The hotel is known for its warm service.'],
    ['cn', '某项具体服务、公共事业', 'public services / delivery services', 'Public services have improved greatly.'],
  ]],
  interest: ['cn/un', 'interests', [
    ['un', '兴趣；利息（抽象/金融）', 'show interest in / high interest rate', 'He showed great interest in astronomy.'],
    ['cn', '个人爱好；切身利益（常用复数）', 'protect public interests / shared interests', 'Reading and hiking are my main interests.'],
  ]],
  change: ['cn/un', 'changes', [
    ['un', '零钱；泛指变化趋势', 'keep the change / climate change', 'Do you have small change for the bus?'],
    ['cn', '一次具体的改变、变动', 'make a change / major changes', 'The policy brought several positive changes.'],
  ]],
  damage: ['cn/un', 'damages', [
    ['un', '损害、破坏（不可加 s！）', 'cause serious damage to（极高频考点）', 'The storm caused severe damage to the crops.'],
    ['cn', '赔偿金（仅复数 damages，法律用语）', 'claim / pay damages', 'The court ordered the firm to pay damages.'],
  ]],
  power: ['cn/un', 'powers', [
    ['un', '权力；电力；力量（抽象）', 'solar power / come into power', 'Solar power is becoming more affordable.'],
    ['cn', '大国；某项具体能力/职权', 'major powers / legal powers', 'Several major powers attended the summit.'],
  ]],
  energy: ['cn/un', 'energies', [
    ['un', '能源；精力（常用不可数）', 'renewable energy / full of energy', 'Renewable energy reduces carbon emissions.'],
    ['cn', '多方面精力（复数 energies）', 'devote one’s energies to', 'She devoted all her energies to research.'],
  ]],
  life: ['cn/un', 'lives', [
    ['un', '生命、生活（泛指）', 'daily life / signs of life', 'Modern technology has changed daily life.'],
    ['cn', '一条生命；某种特定人生', 'save a life / live a happy life', 'Seatbelts save thousands of lives every year.'],
  ]],
  death: ['cn/un', 'deaths', [
    ['un', '死亡（抽象概念）', 'life and death / starve to death', 'The novel explores themes of love and death.'],
    ['cn', '一起死亡事件/病例', 'preventable deaths / a sudden death', 'Better vaccines reduced annual deaths sharply.'],
  ]],
  culture: ['cn/un', 'cultures', [
    ['un', '文化（泛指修养/社会现象）', 'pop culture / corporate culture', 'Language is closely tied to culture.'],
    ['cn', '某一种特定文明或文化', 'different cultures / ancient cultures', 'Travel lets us experience diverse cultures.'],
  ]],
  history: ['cn/un', 'histories', [
    ['un', '历史（学科/过去的总和）', 'world history / make history', 'She majored in modern history.'],
    ['cn', '一段具体历史、病史', 'a long history of / medical history', 'The town has a rich history of silk weaving.'],
  ]],
  art: ['cn/un', 'arts', [
    ['un', '艺术、美术（统称）', 'modern art / a work of art', 'She has a deep appreciation for modern art.'],
    ['cn', '人文学科；技艺（常用复数 arts）', 'liberal arts / martial arts', 'He studied liberal arts at university.'],
  ]],
  science: ['cn/un', 'sciences', [
    ['un', '科学（总称）', 'computer science / modern science', 'Science relies on reproducible evidence.'],
    ['cn', '某一门具体学科', 'social sciences / natural sciences', 'Physics is one of the natural sciences.'],
  ]],
  medicine: ['cn/un', 'medicines', [
    ['un', '医学（学科）；药（泛指）', 'study medicine / take medicine', 'She decided to study internal medicine.'],
    ['cn', '某一种具体药物', 'herbal medicines / a new medicine', 'Traditional herbal medicines are still widely used.'],
  ]],
  law: ['cn/un', 'laws', [
    ['un', '法律（体系/学科）', 'study law / obey the law', 'No one is above the law.'],
    ['cn', '某一条具体法规、定律', 'pass a law / Newton’s laws of motion', 'The city passed a new law on recycling.'],
  ]],
  education: ['cn/un', 'educations', [
    ['un', '教育（事业/概念，通常不可数）', 'higher education / online education', 'Education opens doors to new opportunities.'],
    ['cn', '一段具体的教育经历（加修饰语+a/an）', 'receive a good education', 'Every child deserves a good education.'],
  ]],
  knowledge: ['cn/un', '', [
    ['un', '知识、学问（不可加 -s！）', 'gain knowledge / common knowledge', 'Knowledge grows when it is shared.'],
    ['cn', '对某一领域的了解（仅配 a/an + 修饰语，无复数）', 'a good knowledge of English', 'She has a thorough knowledge of statistics.'],
  ]],
  research: ['cn/un', '', [
    ['un', '研究、调研（不可说 a research / researches！）', 'do / conduct research；一项研究用 a piece of research / a study', 'They conducted extensive research on sleep.'],
  ]],
  effort: ['cn/un', 'efforts', [
    ['un', '精力、费力（抽象）', 'take effort / without effort', 'Learning a language takes consistent effort.'],
    ['cn', '一次具体的努力/尝试', 'make an effort to / joint efforts', 'We should make an effort to protect wetlands.'],
  ]],
  practice: ['cn/un', 'practices', [
    ['un', '练习、实践（泛指）', 'put into practice / practice makes perfect', 'Speaking fluently requires daily practice.'],
    ['cn', '某种具体做法、惯例；诊所', 'common practices / sustainable practices', 'Sustainable farming practices protect soil health.'],
  ]],
  manner: ['cn/un', 'manners', [
    ['cn', '方式、举止（单数）', 'in a polite manner', 'He spoke in a calm and polite manner.'],
    ['cn', '礼貌、礼仪（必用复数 manners）', 'good / bad manners / table manners', 'Good manners leave a lasting impression.'],
  ]],
  custom: ['cn/un', 'customs', [
    ['cn', '风俗、习俗', 'local customs / a traditional custom', 'Respecting local customs is important when traveling.'],
    ['cn', '海关、关税（必用复数 customs）', 'go through customs', 'We cleared customs in ten minutes.'],
  ]],
  character: ['cn/un', 'characters', [
    ['un', '性格、品格（抽象）', 'build character / a person of good character', 'Hardship can build strong character.'],
    ['cn', '角色、人物；汉字/字符', 'main characters / Chinese characters', 'The novel features memorable characters.'],
  ]],
  quality: ['cn/un', 'qualities', [
    ['un', '质量、品质（高低好坏）', 'high quality / quality of life', 'We focus on quality rather than quantity.'],
    ['cn', '某种具体特质、优秀品德', 'leadership qualities / a rare quality', 'Patience is an essential quality for a teacher.'],
  ]],
  detail: ['cn/un', 'details', [
    ['un', '详尽程度（固定短语）', 'in detail（详细地）', 'She explained the procedure in detail.'],
    ['cn', '具体细节、细目', 'attention to detail / minor details', 'Don’t overlook the small details in the contract.'],
  ]],
  concern: ['cn/un', 'concerns', [
    ['un', '关心、忧虑（情绪）', 'show concern for / cause for concern', 'Doctors expressed deep concern for his recovery.'],
    ['cn', '一件令人担忧的事、关注点', 'safety concerns / a major concern', 'Data privacy has become a major concern.'],
  ]],
  value: ['cn/un', 'values', [
    ['un', '价值、重要性', 'of great value / market value', 'This archive is of great historical value.'],
    ['cn', '价值观（常用复数 values）；数值', 'core values / cultural values', 'Shared values hold a community together.'],
  ]],
  cost: ['cn/un', 'costs', [
    ['un', '成本、代价（泛指）', 'at all costs / at the cost of', 'We must cut production cost without losing quality.'],
    ['cn', '各项具体费用、开支', 'living costs / medical costs', 'Rising living costs affect young graduates.'],
  ]],
  stress: ['cn/un', 'stresses', [
    ['un', '精神压力、紧张（常用不可数）', 'under stress / relieve stress', 'Regular walks help relieve daily stress.'],
    ['cn', '重音；具体压力源', 'word stress / the stresses of modern life', 'Pay attention to word stress when speaking.'],
  ]],
  pressure: ['cn/un', 'pressures', [
    ['un', '压力、压强（物理/心理）', 'blood pressure / peer pressure', 'She stays calm even under heavy pressure.'],
    ['cn', '来自各方的具体压力', 'financial pressures / social pressures', 'Many families face growing financial pressures.'],
  ]],
  attention: ['cn/un', '', [
    ['un', '注意力、关注（通常不可数）', 'pay attention to / attract attention', 'Please pay close attention to the instructions.'],
  ]],
  behavior: ['cn/un', 'behaviors', [
    ['un', '行为、举止（日常极常作不可数）', 'good behavior / human behavior', 'Good behavior should be positively reinforced.'],
    ['cn', '具体行为模式（学术/心理学可数）', 'consumer behaviors / addictive behaviors', 'The study tracked online consumer behaviors.'],
  ]],
  behaviour: ['cn/un', 'behaviours', [
    ['un', '行为、举止（英式拼写，日常多不可数）', 'human behaviour / social behaviour', 'Social behaviour varies across cultures.'],
    ['cn', '具体行为模式（学术语境可数）', 'risky behaviours', 'Researchers observed several distinct behaviours.'],
  ]],
  emotion: ['cn/un', 'emotions', [
    ['un', '情感（抽象概念）', 'speak with emotion', 'Her voice was filled with emotion.'],
    ['cn', '某种具体情绪（喜怒哀乐）', 'mixed emotions / positive emotions', 'Music can evoke powerful emotions.'],
  ]],
  fear: ['cn/un', 'fears', [
    ['un', '恐惧、害怕（情绪）', 'in fear / overcome fear', 'She spoke without any trace of fear.'],
    ['cn', '具体的担忧、顾虑', 'raise fears of / ease fears', 'The report eased fears of an economic slowdown.'],
  ]],
  hope: ['cn/un', 'hopes', [
    ['un', '希望（抽象信念）', 'give up hope / full of hope', 'Never lose hope during difficult times.'],
    ['cn', '具体的期望、愿望', 'high hopes for / a slim hope', 'They have high hopes for the new project.'],
  ]],
  love: ['cn/un', 'loves', [
    ['un', '爱、热爱（情感）', 'fall in love / a love of reading', 'Parents’ love is unconditional.'],
    ['cn', '心爱的人或事物', 'his first love / the loves of her life', 'Classical music has always been her greatest love.'],
  ]],
  confidence: ['cn/un', 'confidences', [
    ['un', '自信、信任（常用不可数）', 'build confidence / have confidence in', 'Practice builds confidence before an exam.'],
    ['cn', '私密的话、秘密（较少用，复数）', 'exchange confidences', 'The two friends shared their deepest confidences.'],
  ]],
  opportunity: ['cn/un', 'opportunities', [
    ['cn', '一次具体机会（最常用可数）', 'seize an opportunity / equal opportunities', 'The internship is a valuable opportunity.'],
    ['un', '机遇（泛指抽象概念）', 'a land of opportunity / lack of opportunity', 'Education creates opportunity for everyone.'],
  ]],
  chance: ['cn/un', 'chances', [
    ['cn', '机会、可能性', 'take a chance / a second chance', 'Give yourself a chance to try again.'],
    ['un', '偶然、运气', 'by chance（偶然地）', 'We met completely by chance at the library.'],
  ]],
  risk: ['cn/un', 'risks', [
    ['un', '风险（泛指状态）', 'at risk / reduce risk', 'Poor sleep puts your health at risk.'],
    ['cn', '某项具体风险、冒险举动', 'take a risk / health risks', 'Investing without research carries high risks.'],
  ]],
  talent: ['cn/un', 'talents', [
    ['un', '天赋、人才（总称）', 'attract global talent / natural talent', 'The city aims to attract young talent.'],
    ['cn', '某一项具体才能/特长', 'a talent for music / hidden talents', 'She has a remarkable talent for languages.'],
  ]],
  skill: ['cn/un', 'skills', [
    ['un', '技巧、熟练度（抽象）', 'require great skill', 'Wood carving requires patience and skill.'],
    ['cn', '某项具体技能', 'communication skills / practical skills', 'Critical thinking is a vital academic skill.'],
  ]],
  ability: ['cn/un', 'abilities', [
    ['un', '能力（泛指水平）', 'to the best of one’s ability', 'Students of varying ability learn together.'],
    ['cn', '某项具体本领/才能', 'the ability to adapt / cognitive abilities', 'She has the ability to explain complex ideas clearly.'],
  ]],
  capacity: ['cn/un', 'capacities', [
    ['un', '容量、生产力；能力（常不可数/单数）', 'at full capacity / capacity for learning', 'The auditorium was filled to full capacity.'],
    ['cn', '身份、职务；各项能力', 'in an official capacity / mental capacities', 'He attended the forum in an advisory capacity.'],
  ]],
  competition: ['cn/un', 'competitions', [
    ['un', '竞争（市场/社会现象）', 'fierce competition / in competition with', 'Fierce competition drives innovation.'],
    ['cn', '一场具体比赛、竞赛', 'win a speech competition', 'She won first prize in the writing competition.'],
  ]],
  discussion: ['cn/un', 'discussions', [
    ['un', '讨论（过程/状态）', 'under discussion / open to discussion', 'The proposal is still under discussion.'],
    ['cn', '一次具体的讨论/研讨', 'have a lively discussion', 'We had a fruitful discussion after class.'],
  ]],
  conversation: ['cn/un', 'conversations', [
    ['un', '谈话、交谈（活动统称）', 'make conversation / in conversation', 'Good listeners make conversation effortless.'],
    ['cn', '一次具体的对话', 'have a conversation with', 'I had a long conversation with my advisor.'],
  ]],
  agreement: ['cn/un', 'agreements', [
    ['un', '一致、同意（状态）', 'in agreement with / reach agreement', 'We are in full agreement on the schedule.'],
    ['cn', '一份具体协议、合同', 'sign an agreement / trade agreements', 'Both sides signed a cooperation agreement.'],
  ]],
  decision: ['cn/un', 'decisions', [
    ['cn', '一个具体决定（最常用可数）', 'make a decision / tough decisions', 'Choosing a major is an important decision.'],
    ['un', '果断、决断力（较少用抽象义）', 'act with decision', 'A leader must act with clarity and decision.'],
  ]],
  nature: ['cn/un', 'natures', [
    ['un', '大自然；本质（泛指，不加 the）', 'return to nature / human nature', 'Spending time in nature reduces anxiety.'],
    ['cn', '人的天性、性格类型（加修饰语）', 'a gentle nature', 'He has a calm and generous nature.'],
  ]],
  environment: ['cn/un', 'environments', [
    ['un', '自然环境（特指常加 the：the environment）', 'protect the environment', 'Everyone can help protect the environment.'],
    ['cn', '某种具体氛围/成长环境', 'a supportive learning environment', 'A positive learning environment boosts motivation.'],
  ]],
  climate: ['cn/un', 'climates', [
    ['un', '气候（泛指现象）', 'climate change', 'Climate change affects global food security.'],
    ['cn', '某地气候类型；社会风气', 'a mild climate / economic climate', 'Mediterranean regions enjoy a mild climate.'],
  ]],
  society: ['cn/un', 'societies', [
    ['un', '社会（泛指人类社会，不加 the）', 'modern society / contribute to society', 'Technology is reshaping modern society.'],
    ['cn', '某一特定社群；协会、社团', 'ancient societies / a literary society', 'She joined the campus debate society.'],
  ]],
  technology: ['cn/un', 'technologies', [
    ['un', '科技、技术（总称）', 'information technology / modern technology', 'Technology makes knowledge more accessible.'],
    ['cn', '某项具体技术、多种技术方案', 'emerging technologies / green technologies', 'Emerging green technologies are lowering costs.'],
  ]],
  media: ['cn/un', 'media', [
    ['un', '新闻媒体、大众传媒（集合用法可配单/复数动词）', 'social media / mass media', 'Social media spreads news within seconds.'],
    ['cn', '媒介（medium 的复数形式）', 'visual media / different media', 'Artists work across many different media.'],
  ]],
  data: ['cn/un', 'data', [
    ['un', '数据、资料（日常与科技写作多作不可数，配单数动词）', 'collect data / much data', 'This data shows a clear upward trend.'],
    ['cn', '数据项（datum 的复数，学术严谨写作可配复数动词）', 'these data suggest...', 'The experimental data support our hypothesis.'],
  ]],
  economy: ['cn/un', 'economies', [
    ['cn', '一个国家/地区的经济体', 'a growing economy / emerging economies', 'Emerging economies are investing in clean energy.'],
    ['un', '节约、节省', 'practice economy / fuel economy', 'Fuel economy is a key factor when buying a car.'],
  ]],
  industry: ['cn/un', 'industries', [
    ['un', '工业（总称）；勤奋', 'heavy industry / light industry', 'Heavy industry requires significant energy input.'],
    ['cn', '某一具体行业、产业', 'the tourism industry / tech industries', 'The renewable energy industry is booming.'],
  ]],
  trade: ['cn/un', 'trades', [
    ['un', '贸易、商业往来', 'international trade / free trade', 'International trade connects global supply chains.'],
    ['cn', '某一种具体行业、手艺', 'learn a trade / skilled trades', 'Carpentry is a respected skilled trade.'],
  ]],
  charity: ['cn/un', 'charities', [
    ['un', '慈善、施舍（抽象概念）', 'raise money for charity', 'They organized a concert to raise money for charity.'],
    ['cn', '一家具体慈善机构', 'donate to a local charity', 'Several local charities supported the shelter.'],
  ]],
  crime: ['cn/un', 'crimes', [
    ['un', '犯罪现象（总称）', 'fight crime / crime rate', 'Better street lighting helped reduce crime.'],
    ['cn', '一起具体罪行', 'commit a crime / cyber crimes', 'Fraud is a serious financial crime.'],
  ]],
  war: ['cn/un', 'wars', [
    ['un', '战争状态（抽象）', 'at war / declare war on', 'The two nations were at war for years.'],
    ['cn', '某一场具体战争', 'a civil war / world wars', 'History books record the lessons of past wars.'],
  ]],
  peace: ['cn/un', '', [
    ['un', '和平；宁静（不可数）', 'world peace / peace of mind', 'Everyone longs for lasting world peace.'],
  ]],
  freedom: ['cn/un', 'freedoms', [
    ['un', '自由（抽象状态）', 'freedom of choice / personal freedom', 'Academic freedom encourages original inquiry.'],
    ['cn', '某项具体自由权利', 'basic freedoms / civil freedoms', 'The charter protects fundamental civil freedoms.'],
  ]],
  justice: ['cn/un', 'justices', [
    ['un', '正义、公正、司法（常用不可数）', 'social justice / bring to justice', 'Fair laws are the foundation of social justice.'],
    ['cn', '大法官（头衔，可数）', 'Supreme Court justices', 'Nine justices serve on the court.'],
  ]],
  truth: ['cn/un', 'truths', [
    ['un', '真相、事实（常用 the truth）', 'tell the truth / in truth', 'It takes courage to tell the truth.'],
    ['cn', '一条具体真理、客观规律', 'universal truths / a simple truth', 'Proverbs often capture simple human truths.'],
  ]],
  reality: ['cn/un', 'realities', [
    ['un', '现实（抽象概念，不加 the）', 'in reality / virtual reality', 'Virtual reality is now used in medical training.'],
    ['cn', '具体现实情况、成为现实的事', 'a harsh reality / become a reality', 'Her dream of studying abroad became a reality.'],
  ]],
  habit: ['cn/un', 'habits', [
    ['cn', '一种具体习惯（最常用可数）', 'form a good habit / reading habits', 'Reviewing notes daily is a helpful habit.'],
    ['un', '习惯成自然（固定搭配）', 'out of habit（出于习惯）', 'He checked his watch out of habit.'],
  ]],
  tradition: ['cn/un', 'traditions', [
    ['un', '传统（泛指观念）', 'by tradition / break with tradition', 'By tradition, families gather on New Year’s Eve.'],
    ['cn', '某一项具体传统习俗', 'a long-standing tradition / cultural traditions', 'Dragon boat racing is a cherished tradition.'],
  ]],
  fashion: ['cn/un', 'fashions', [
    ['un', '时尚、流行（抽象状态）', 'in fashion / out of fashion', 'Minimalist design is back in fashion.'],
    ['cn', '某种具体款式/方式', 'in a timely fashion / summer fashions', 'Please submit the form in a timely fashion.'],
  ]],
  style: ['cn/un', 'styles', [
    ['un', '风格品味、格调（泛指）', 'in style / sense of style', 'She has a natural sense of style.'],
    ['cn', '某一种具体样式、文体', 'learning styles / architectural styles', 'Everyone develops their own writing style.'],
  ]],
};

// 经典四六级 / 考研高频「纯不可数名词 (un)」避坑词库：[中文核心义, 量词/易错避坑提示, 地道例句]
const CURATED_UNCOUNTABLE_NOUNS = {
  information: ['信息、资料', '不可加 a/an 或 -s！量词用 a piece of information', 'Could you give me some information about the course?'],
  advice: ['建议、忠告', '不可说 an advice / advices！量词用 a piece of advice', 'Let me give you a useful piece of advice.'],
  news: ['新闻、消息', '以 -s 结尾但恒为不可数，配单数动词！量词用 a piece of news', 'No news is good news.'],
  evidence: ['证据、迹象', '不可加 -s！量词用 a piece of evidence', 'There is clear evidence supporting this theory.'],
  equipment: ['设备、装备', '集合不可数，不可加 -s！量词用 a piece of equipment', 'The lab purchased new testing equipment.'],
  furniture: ['家具（总称）', '不可加 -s！一件家具用 a piece of furniture', 'We need to buy some furniture for the studio.'],
  luggage: ['行李（总称，英式）', '不可加 -s！一件行李用 a piece of luggage', 'Please keep an eye on your luggage.'],
  baggage: ['行李（总称，美式）', '不可加 -s！搭配 carry-on baggage', 'Excess baggage incurs an extra fee.'],
  progress: ['进步、进展', '不可说 a progress！搭配 make great progress', 'She has made remarkable progress in listening.'],
  feedback: ['反馈意见', '不可加 -s！搭配 constructive feedback', 'Constructive feedback helps writers improve quickly.'],
  homework: ['家庭作业', '不可加 -s！搭配 do one’s homework', 'Have you finished your English homework?'],
  housework: ['家务劳动', '不可加 -s！搭配 share the housework', 'They share the housework equally.'],
  weather: ['天气', '不可说 a good weather！直接说 What lovely weather!', 'What lovely weather we are having today!'],
  traffic: ['交通、车流量', '不可加 -s！搭配 heavy traffic', 'Heavy traffic delayed our arrival by twenty minutes.'],
  scenery: ['风景、景色（总称）', '不可加 -s！指具体景点请用 sights / views', 'The mountain scenery took our breath away.'],
  machinery: ['机械（总称）', '集合不可数，不可加 -s', 'Modern agricultural machinery boosts productivity.'],
  jewelry: ['珠宝、首饰（美式总称）', '不可加 -s！一件首饰用 a piece of jewelry', 'She rarely wears expensive jewelry.'],
  jewellery: ['珠宝、首饰（英式总称）', '不可加 -s！一件首饰用 a piece of jewellery', 'The museum displays ancient gold jewellery.'],
  clothing: ['服装、衣物（总称）', '集合不可数！一件衣服用 an article / item of clothing', 'Warm clothing is necessary in winter.'],
  stationery: ['文具（总称）', '不可加 -s！注意区分 stationary（静止的）', 'The shop sells notebooks and office stationery.'],
  poetry: ['诗歌（文学体裁总称）', '体裁不可数；一首诗请用 a poem（cn）', 'She has loved classical poetry since childhood.'],
  software: ['软件（总称）', '不可加 -s！一个软件程序可用 a piece of software / an app', 'This software runs smoothly offline.'],
  hardware: ['硬件（总称）', '不可加 -s！搭配 computer hardware', 'Upgrading the hardware doubled processing speed.'],
  accommodation: ['住宿、住处（英式常不可数）', '英式不可数（美式偶用 accommodations）', 'The university provides on-campus accommodation.'],
  transport: ['交通运输（英式）', '常用不可数：public transport', 'Public transport is clean and punctual here.'],
  transportation: ['交通运输（美式）', '不可数：public transportation', 'Reliable public transportation reduces emissions.'],
  fun: ['乐趣、娱乐', '不可说 a fun！搭配 have fun / for fun', 'Learning with friends is much more fun.'],
  luck: ['运气', '不可说 a good luck！搭配 good luck / a stroke of luck', 'Good luck with your upcoming exam!'],
  wealth: ['财富', '抽象不可数；搭配 a wealth of（丰富的）', 'Health is more precious than wealth.'],
  health: ['健康', '抽象不可数；搭配 in good health', 'Balanced nutrition is vital to good health.'],
  poverty: ['贫困、贫穷', '抽象不可数；搭配 lift people out of poverty', 'Education helps break the cycle of poverty.'],
  music: ['音乐', '不可说 a music！一首乐曲用 a piece of music', 'Soft music helps me concentrate while reading.'],
  bread: ['面包（食物）', '不可说 a bread！量词用 a loaf / slice of bread', 'I had two slices of whole-wheat bread.'],
  butter: ['黄油', '不可数；量词用 a pat / stick of butter', 'Spread a little butter on the toast.'],
  rice: ['大米、米饭', '不可数；量词用 a bowl / grain of rice', 'Rice is a staple food across Asia.'],
  milk: ['牛奶', '不可数；量词用 a glass / carton of milk', 'She pours a little milk into her tea.'],
  sugar: ['糖', '不可数；量词用 a spoonful / cube of sugar', 'Cutting down on added sugar improves health.'],
  salt: ['盐', '不可数；量词用 a pinch of salt', 'Add a pinch of salt to the soup.'],
  meat: ['肉类', '不可数（表多种肉类偶用 meats）', 'Many people are reducing their intake of red meat.'],
  beef: ['牛肉', '不可数食材', 'The stew is made with tender beef and carrots.'],
  pork: ['猪肉', '不可数食材', 'Pork should always be cooked thoroughly.'],
  money: ['钱、货币', '不可加 -s！配单数动词（much money）', 'Time is often more valuable than money.'],
  cash: ['现金', '不可数；搭配 pay in cash', 'Do you accept cards or only cash?'],
  pollution: ['污染', '不可数；搭配 air / plastic pollution', 'Strict rules helped cut urban air pollution.'],
  waste: ['废弃物、浪费', '废弃物不可数；搭配 food waste / a waste of time', 'Sorting household waste makes recycling easier.'],
  garbage: ['垃圾（美式）', '不可数', 'Please take out the garbage before nightfall.'],
  rubbish: ['垃圾、废话（英式）', '不可数', 'Do not leave rubbish on the hiking trail.'],
  trash: ['垃圾（美式）', '不可数', 'Recycling bins keep paper out of the trash.'],
  electricity: ['电、电力', '不可数', 'Wind turbines generate clean electricity.'],
  air: ['空气', '不可数（表“神态/装腔”时可用 airs）', 'Open the window to let in some fresh air.'],
  sunshine: ['阳光', '不可数', 'Morning sunshine makes the room feel warm.'],
  rain: ['雨、雨水', '常不可数（表“一场雨”可加修饰语 a heavy rain）', 'The crops badly needed rain.'],
  snow: ['雪', '常不可数（表“一场大雪”可说 a heavy snow）', 'Fresh snow covered the rooftops overnight.'],
  courage: ['勇气', '抽象不可数；搭配 have the courage to do', 'It takes courage to admit a mistake.'],
  patience: ['耐心', '抽象不可数；搭配 run out of patience', 'Teaching young children requires great patience.'],
  wisdom: ['智慧', '抽象不可数', 'Wisdom often comes from reflecting on mistakes.'],
  curiosity: ['好奇心', '通常作不可数（指“奇珍异宝”时偶作可数 curiosities）', 'Curiosity is the spark behind scientific discovery.'],
  honesty: ['诚实、正直', '抽象不可数', 'Honesty is the cornerstone of any partnership.'],
  silence: ['沉默、寂静', '常不可数（指“一阵沉默”可用 a long silence）', 'The library was filled with peaceful silence.'],
  darkness: ['黑暗', '抽象不可数', 'The stars shone brightly in the darkness.'],
  warmth: ['温暖、热情', '抽象不可数', 'We felt the warmth of their hospitality.'],
  staff: ['全体员工（集合名词）', '不可说 a staff！一名员工请用 a member of staff / a staff member', 'The hotel staff are always helpful.'],
  police: ['警方（集合复数概念）', '不可说 a police！一名警察用 a police officer，常配复数动词', 'The police are investigating the incident.'],
  permission: ['允许、许可', '不可说 a permission！搭配 ask for / get permission', 'You need written permission to enter the archive.'],
  consent: ['同意、准许', '不可数；搭配 informed consent', 'Personal data cannot be shared without consent.'],
  assistance: ['协助、援助', '不可数；搭配 financial / technical assistance', 'Thank you for your prompt assistance.'],
  guidance: ['指导、引导', '不可数；搭配 under the guidance of', 'She finished the paper under her mentor’s guidance.'],
  insurance: ['保险', '不可数；搭配 health / travel insurance', 'Travel insurance covers unexpected delays.'],
  vocabulary: ['词汇（总称）；词汇量', '泛指词汇常不可数；指“某人的词汇表/词汇量”可加修饰语 a rich vocabulary', 'Reading widely is the best way to expand your vocabulary.'],
  grammar: ['语法', '学科/体系不可数', 'Clear grammar makes writing easier to follow.'],
  pronunciation: ['发音', '泛指发音不可数（指具体某种读音可数 pronunciations）', 'Shadowing audio improves your pronunciation.'],
  chaos: ['混乱、无序', '不可数；搭配 in chaos', 'The sudden storm threw flight schedules into chaos.'],
  proof: ['证据、证明', '常不可数（指“校样/证明过程”可数 proofs）', 'Do you have solid proof of this claim?'],
  content: ['内容、含量', '指主题内容常不可数；指“目录/所含物件”必用复数 contents', 'Quality content matters more than clickbait.'],
  stuff: ['东西、物品（口语总称）', '恒不可数，不可加 -s！', 'Where did I put all my camping stuff?'],
};

function entryHasNounPos(entry, rawTrans = '') {
  const posList = Array.isArray(entry?.partsOfSpeech)
    ? entry.partsOfSpeech
    : String(entry?.partOfSpeech || '').split(/[\s,;/、]+/u).filter(Boolean);
  if (posList.some(p => /^n\.?$/iu.test(String(p || '').trim()) || /^noun$/iu.test(String(p || '').trim()))) {
    return true;
  }
  const combined = [
    rawTrans || '',
    String(entry?.translation || ''),
    ...(Array.isArray(entry?.otherMeanings) ? entry.otherMeanings : []),
  ].join('\n');
  return /(?:^|[\n；;])\s*n\.\s*/mu.test(combined);
}

function extractNounMeaningFromText(text) {
  const lines = String(text || '').split(/\r?\n/u).map(s => s.trim()).filter(Boolean);
  for (const line of lines) {
    const m = /^n\.\s*(.+)$/iu.exec(line);
    if (m && m[1]) return m[1].replace(/[；;]+/gu, '，').slice(0, 36).trim();
  }
  const first = (lines[0] || '').replace(/^[a-z]+\.\s*/iu, '').replace(/[；;]+/gu, '，').slice(0, 32).trim();
  return first || '名词释义';
}

// 高频不规则、单复同形、-f/fe 变 -ves、-o 加 -es 与学术外来词复数表（离线兜底）
const EXACT_NOUN_PLURALS = {
  // 单复同形
  sheep: 'sheep',
  deer: 'deer',
  species: 'species',
  series: 'series',
  means: 'means',
  aircraft: 'aircraft',
  spacecraft: 'spacecraft',
  headquarters: 'headquarters',
  crossroads: 'crossroads',
  offspring: 'offspring',
  salmon: 'salmon',
  trout: 'trout',
  bison: 'bison',
  moose: 'moose',
  swine: 'swine',
  chinese: 'Chinese',
  japanese: 'Japanese',
  swiss: 'Swiss',
  // 经典不规则变形
  man: 'men',
  woman: 'women',
  child: 'children',
  foot: 'feet',
  tooth: 'teeth',
  goose: 'geese',
  mouse: 'mice',
  louse: 'lice',
  ox: 'oxen',
  person: 'people',
  die: 'dice',
  // 学术拉丁/希腊词尾
  analysis: 'analyses',
  basis: 'bases',
  crisis: 'crises',
  diagnosis: 'diagnoses',
  emphasis: 'emphases',
  hypothesis: 'hypotheses',
  oasis: 'oases',
  parenthesis: 'parentheses',
  synopsis: 'synopses',
  synthesis: 'syntheses',
  thesis: 'theses',
  axis: 'axes',
  criterion: 'criteria',
  phenomenon: 'phenomena',
  datum: 'data',
  medium: 'media',
  bacterium: 'bacteria',
  curriculum: 'curricula',
  memorandum: 'memoranda',
  stratum: 'strata',
  stimulus: 'stimuli',
  alumnus: 'alumni',
  fungus: 'fungi',
  nucleus: 'nuclei',
  radius: 'radii',
  syllabus: 'syllabi',
  focus: 'focuses / foci',
  index: 'indexes / indices',
  appendix: 'appendices',
  matrix: 'matrices',
  formula: 'formulas / formulae',
  // -f / -fe 变 -ves
  calf: 'calves',
  elf: 'elves',
  half: 'halves',
  knife: 'knives',
  leaf: 'leaves',
  life: 'lives',
  loaf: 'loaves',
  self: 'selves',
  sheaf: 'sheaves',
  shelf: 'shelves',
  thief: 'thieves',
  wife: 'wives',
  wolf: 'wolves',
  // -o 加 -es（常见词）
  hero: 'heroes',
  potato: 'potatoes',
  tomato: 'tomatoes',
  echo: 'echoes',
  veto: 'vetoes',
  torpedo: 'torpedoes',
  embargo: 'embargoes',
  volcano: 'volcanoes',
  mosquito: 'mosquitoes',
  cargo: 'cargoes',
  domino: 'dominoes',
  buffalo: 'buffaloes',
  // 双写 z 加 -es 与 -ch 发 /k/ 音直接加 -s
  quiz: 'quizzes',
  fez: 'fezzes',
  stomach: 'stomachs',
  monarch: 'monarchs',
  epoch: 'epochs',
};

function inferEnglishNounPlural(word) {
  const key = String(word || '').trim().toLowerCase();
  if (!key) return '';
  if (Object.prototype.hasOwnProperty.call(EXACT_NOUN_PLURALS, key)) {
    return EXACT_NOUN_PLURALS[key];
  }
  // 辅音字母 + y 结尾 -> 去 y 改 i 加 -es（如 city -> cities, policy -> policies）
  if (key.length > 2 && /[bcdfghjklmnpqrstvwxyz]y$/u.test(key)) {
    return `${key.slice(0, -1)}ies`;
  }
  // 以 s / x / ch / sh / z 结尾 -> 直接加 -es（如 box -> boxes, watch -> watches）
  if (/(?:s|x|ch|sh|z)$/u.test(key)) {
    return `${key}es`;
  }
  return `${key}s`;
}

function describePluralUsageSuffix(baseWord, pluralForm) {
  const b = String(baseWord || '').trim().toLowerCase();
  const primary = String(pluralForm || '').split(/\s*\/\s*/u)[0]?.trim().toLowerCase() || '';
  if (!b || !primary) return '';
  if (primary === b) return `单复同形（${pluralForm}）`;
  if (b.endsWith('y') && !/[aeiou]y$/u.test(b) && primary === `${b.slice(0, -1)}ies`) {
    return `去 y 变 -ies：${pluralForm}`;
  }
  if ((b.endsWith('fe') && primary === `${b.slice(0, -2)}ves`) || (b.endsWith('f') && primary === `${b.slice(0, -1)}ves`)) {
    return `变 f/fe 为 -ves：${pluralForm}`;
  }
  if (b.endsWith('is') && primary === `${b.slice(0, -2)}es`) {
    return `词尾 -is 变 -es：${pluralForm}`;
  }
  if (primary === `${b}es` || (b.endsWith('z') && primary === `${b}zes`)) {
    return `词尾加 -es：${pluralForm}`;
  }
  if (primary === `${b}s`) {
    return `直接加 -s：${pluralForm}`;
  }
  return `不规则复数：${pluralForm}`;
}

function inferContextCountabilityHint(baseWord, pluralForm, sourceSentence) {
  const sentence = clean(sourceSentence || '', 400);
  if (!sentence || !baseWord) return null;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const baseRe = esc(baseWord);
  const pluralCandidates = String(pluralForm || '')
    .split(/\s*\/\s*/u)
    .map(s => s.trim().toLowerCase())
    .filter(s => s && s !== baseWord);

  // 1. 复数形态直接出现 → 明确倾向 cn
  for (const pl of pluralCandidates) {
    if (new RegExp(`\\b${esc(pl)}\\b`, 'iu').test(sentence)) {
      return { tag: 'cn', reason: `来源句使用了复数形式「${pl}」` };
    }
  }
  // 2. 不定冠词 / 数词 / 可数限定词 + 原词（允许中间隔 0–2 个形容词）
  if (new RegExp(`\\b(?:a|an|one|each|every|another|single)\\s+(?:[a-z-]+\\s+){0,2}${baseRe}\\b`, 'iu').test(sentence)) {
    return { tag: 'cn', reason: '来源句前有不定冠词/单数可数限定词（a/an/each…）' };
  }
  if (new RegExp(`\\b(?:many|several|few|numerous|various|multiple|two|three|four|five|six|seven|eight|nine|ten)\\s+(?:[a-z-]+\\s+){0,2}${baseRe}s?\\b`, 'iu').test(sentence)) {
    return { tag: 'cn', reason: '来源句前有可数数量限定词（many/several/数词…）' };
  }
  // 3. 典型不可数限定词 + 单数原词
  if (new RegExp(`\\b(?:much|little|less|a\\s+piece\\s+of|a\\s+bit\\s+of|a\\s+sheet\\s+of|a\\s+great\\s+deal\\s+of|plenty\\s+of|amount\\s+of)\\s+(?:[a-z-]+\\s+){0,2}${baseRe}\\b`, 'iu').test(sentence)) {
    return { tag: 'un', reason: '来源句前有不可数限定词或量词搭配（much/little/a piece of…）' };
  }
  return null;
}

async function analyzeNounCountabilityOffline(store, entry, sourceSentence = '') {
  const term = clean(entry?.term || '', 80);
  if (!isSingleEnglishWord(term)) return null;
  const key = term.toLowerCase();

  // 先尝试从本地已加载词典查原词形态（获取复数 s 标记与完整词性）
  let dictRaw = null;
  let dictPlural = '';
  try {
    const packs = await store?.activePacks?.() || [];
    for (const pack of packs) {
      if (pack?.entries && Object.prototype.hasOwnProperty.call(pack.entries, key)) {
        dictRaw = pack.entries[key];
        break;
      }
    }
  } catch (err) {
    ciyuDiagLog(`dict:countabilityPacks:${key}`, err);
  }

  const rawTrans = Array.isArray(dictRaw) ? String(dictRaw[1] || '') : '';
  const rawExchange = Array.isArray(dictRaw) && dictRaw[2] && typeof dictRaw[2] === 'object' ? dictRaw[2] : null;
  if (rawExchange && typeof rawExchange.s === 'string' && rawExchange.s.trim()) {
    dictPlural = rawExchange.s.trim();
  }

  // 非名词词性不展示 cn / un 徽标
  const hasCurated = Object.prototype.hasOwnProperty.call(CURATED_NOUN_COUNTABILITY, key)
    || Object.prototype.hasOwnProperty.call(CURATED_UNCOUNTABLE_NOUNS, key);
  if (!entryHasNounPos(entry, rawTrans) && !hasCurated) return null;
  // 若词条本身明确只有非名词词性（如查到形容词且释义无 n.），即便词形重合也不误标
  if (!entryHasNounPos(entry, rawTrans)) return null;

  const ctxText = sourceSentence || entry?.context || '';

  // 1. 优先命中精选情景双性/多情景库
  if (Object.prototype.hasOwnProperty.call(CURATED_NOUN_COUNTABILITY, key)) {
    const [badge, pluralForm, rawScenarios] = CURATED_NOUN_COUNTABILITY[key];
    const resolvedPlural = pluralForm || dictPlural || undefined;
    const contextHint = inferContextCountabilityHint(key, resolvedPlural, ctxText);
    return {
      badge,
      pluralForm: resolvedPlural,
      contextHint,
      source: 'curated',
      aiEnhanced: false,
      scenarios: rawScenarios.map((sc, idx) => ({
        id: `cn-${key}-${idx}`,
        tag: sc[0],
        meaningZh: sc[1],
        usage: sc[2] || undefined,
        example: sc[3] || undefined,
        selected: false,
      })),
    };
  }

  // 2. 命中高频纯不可数避坑库
  if (Object.prototype.hasOwnProperty.call(CURATED_UNCOUNTABLE_NOUNS, key)) {
    const [meaningZh, usage, example] = CURATED_UNCOUNTABLE_NOUNS[key];
    const contextHint = inferContextCountabilityHint(key, '', ctxText);
    return {
      badge: 'un',
      pluralForm: undefined,
      contextHint,
      source: 'curated',
      aiEnhanced: false,
      scenarios: [{
        id: `cn-${key}-0`,
        tag: 'un',
        meaningZh,
        usage,
        example,
        selected: false,
      }],
    };
  }

  // 3. 普通名词：基于离线 ECDICT 复数形态 + 构词特征做克制判定（不乱编）
  const nounMeaning = extractNounMeaningFromText(rawTrans || entry?.translation || '');
  const looksAbstractUncountable = !dictPlural && /(?:ness|ism|ship|hood|dom|ity|ment|tion|sion|ance|ence|ology|graphy|ics)$/iu.test(key);
  const tag = dictPlural ? 'cn' : (looksAbstractUncountable ? 'un' : 'cn');
  const pluralForm = tag === 'cn'
    ? (dictPlural || inferEnglishNounPlural(key))
    : undefined;
  const pluralRuleNote = pluralForm ? describePluralUsageSuffix(key, pluralForm) : '';
  const usage = tag === 'cn'
    ? (pluralRuleNote ? `常规可数名词，复数${pluralRuleNote}` : '常规可数名词，可搭配 a/an 或复数形式')
    : '词典未收录复数形态，多作抽象不可数名词使用（特殊情景可点下方 AI 补充辨析）';
  const contextHint = inferContextCountabilityHint(key, pluralForm, ctxText);

  return {
    badge: tag,
    pluralForm,
    contextHint,
    source: 'dict',
    aiEnhanced: false,
    scenarios: [{
      id: `cn-${key}-0`,
      tag,
      meaningZh: nounMeaning,
      usage,
      selected: false,
    }],
  };
}
