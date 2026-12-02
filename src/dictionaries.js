const WORD_PACKS = [
  { id: 'common', label: '常用英汉词库', count: 27466 },
  { id: 'cet4', label: '大学英语四级 CET-4', count: 3846 },
  { id: 'cet6', label: '大学英语六级 CET-6', count: 5406 },
  { id: 'ky', label: '考研英语', count: 4801 },
  { id: 'ielts', label: '雅思 IELTS', count: 5040 },
  { id: 'toefl', label: '托福 TOEFL', count: 6974 },
  { id: 'gre', label: 'GRE 核心词库', count: 7504 },
  { id: 'gk', label: '高考英语', count: 3674 },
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
    } catch {}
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
    } catch {}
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

function weightedEditDistance(a, b, maxCost) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) * 0.5 > maxCost || n >= 47) return maxCost + 1;
  let prev2 = _edPrev2;
  let prev1 = _edPrev1;
  let curr = _edCurr;
  prev1[0] = 0;
  for (let j = 1; j <= n; j++) {
    prev1[j] = prev1[j - 1] + (j > 1 && b[j - 1] === b[j - 2] ? 0.5 : 1.0);
  }
  for (let i = 1; i <= m; i++) {
    const ai = a[i - 1];
    const delCost = i > 1 && ai === a[i - 2] ? 0.5 : 1.0;
    curr[0] = prev1[0] + delCost;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const bj = b[j - 1];
      let subCost = 0;
      if (ai !== bj) {
        if (VOWEL_CHARS.has(ai) && VOWEL_CHARS.has(bj)) subCost = 0.62;
        else if (QWERTY_NEIGHBORS[ai]?.includes(bj)) subCost = 0.72;
        else subCost = 1.0;
      }
      const insCost = j > 1 && bj === b[j - 2] ? 0.5 : 1.0;
      let best = prev1[j] + delCost;
      const ins = curr[j - 1] + insCost;
      if (ins < best) best = ins;
      const sub = prev1[j - 1] + subCost;
      if (sub < best) best = sub;
      if (i > 1 && j > 1 && ai === b[j - 2] && a[i - 2] === bj) {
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
const ZH_PAREN_NOTE_RE = /[（(][^）)]*[）)]/gu;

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
  if (hanMatches.length > 14 && /[，、；,;]/u.test(cleaned)) return false;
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
  const lines = String(rawTranslation || '').split(/\r?\n/u).map(s => s.trim()).filter(Boolean);
  const parsed = [];
  for (const line of lines) {
    const isDomain = ZH_DOMAIN_PREFIX_RE.test(line) || /^abbr\./iu.test(line);
    const posMatch = ZH_POS_PREFIX_RE.exec(line);
    const pos = posMatch ? normalizePosTag(posMatch[1] + '.') : '';
    const posBucket = posToBucket(pos);
    const normalizedLine = line
      .replace(/^a\.\s+/u, 'adj. ')
      .replace(/^ad\.\s+/u, 'adv. ')
      .replace(/\s+/gu, ' ')
      .trim();
    const body = line.replace(ZH_POS_PREFIX_RE, '').replace(ZH_DOMAIN_PREFIX_RE, '').trim();
    const rawSegs = body.split(/[,，;；、]+/u).map(s => s.trim()).filter(Boolean);
    const segs = rawSegs.map(seg => {
      const clean = seg.replace(ZH_PAREN_NOTE_RE, '').trim() || seg;
      const cleanNoDe = clean.length >= 2 ? clean.replace(/[的地]$/u, '') : clean;
      return { raw: seg, clean, cleanNoDe };
    });
    parsed.push({ line: normalizedLine, pos, posBucket, isDomain, segs });
  }
  return parsed;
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

class Dictionaries {
  constructor(plugin) {
    this.plugin = plugin;
    this.loaded = new Map();
    this.aliases = new Map();
    this.downloading = new Set();
    this._suggestIndex = null;
    this._zhIndex = null;
  }

  async loadLocalOnly(id) {
    if (this.loaded.has(id)) {
      try {
        return await this.loaded.get(id);
      } catch {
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
      } catch {}
    }
    try {
      const text = await adapter.read(jsonPath);
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        this.loaded.set(id, Promise.resolve(parsed));
        return parsed;
      }
    } catch {}
    return null;
  }

  load(id) {
    if (this.loaded.has(id)) return this.loaded.get(id);
    const root = pluginDirectory(this.plugin);
    const adapter = this.plugin.app.vault.adapter;
    const gzPath = root + '/dictionaries/' + id + '.json.gz';
    const jsonPath = root + '/dictionaries/' + id + '.json';

    const readLocal = async () => {
      if (typeof adapter.readBinary === 'function') {
        try {
          const bin = await adapter.readBinary(gzPath);
          if (bin && bin.byteLength > 0) {
            const text = await gunzipBytesToUtf8(bin);
            return JSON.parse(text);
          }
        } catch {}
      }
      try {
        const text = await adapter.read(jsonPath);
        return JSON.parse(text);
      } catch {}

      // 按需从镜像 / GitHub 仓库拉取可选词库并本地 gzip 缓存
      if (typeof requestUrl !== 'function') {
        throw new Error(`本地未找到词库 ${id}，且当前环境不支持在线下载。`);
      }
      const repo = normalizeGithubRepo(this.plugin.settings?.githubRepo || DEFAULT_GITHUB_REPO) || DEFAULT_GITHUB_REPO;
      const candidates = [
        `https://cdn.jsdelivr.net/gh/${repo}@main/dictionaries/${id}.json`,
        `https://raw.githubusercontent.com/${repo}/main/dictionaries/${id}.json`,
        `https://gh-proxy.com/https://raw.githubusercontent.com/${repo}/main/dictionaries/${id}.json`,
      ];
      this.downloading.add(id);
      this.plugin.refresh?.(['dictionaries']);
      let text = '';
      let lastErr = null;
      try {
        for (const url of candidates) {
          try {
            const res = await requestUrl({ url, method: 'GET', throw: false });
            if (res?.status >= 200 && res?.status < 300 && typeof res.text === 'string' && res.text.length > 1000) {
              text = res.text;
              break;
            }
          } catch (err) {
            lastErr = err;
          }
        }
        if (!text) {
          throw new Error(lastErr?.message || `词库 ${id} 下载失败，请检查网络后重试。`);
        }
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length < 100) {
          throw new Error(`下载的词库 ${id} 内容无效。`);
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
        } catch {}
        return parsed;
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
    return loading;
  }

  async find(term, context) {
    const key = dictionaryKey(term);
    if (!/^[a-z][a-z '-]{0,64}$/u.test(key)) return null;
    const packs = [];
    for (const id of this.plugin.settings.dictionaryPacks || []) {
      const pack = WORD_PACKS.find(item => item.id === id);
      if (!pack) continue;
      try {
        const entries = await this.load(id);
        if (Object.hasOwn(entries, key)) return this.lookupResult(pack, entries[key], term, context);
        packs.push({ pack, entries });
      } catch {
        // A missing pack should not disable the other dictionaries.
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
    for (const pack of WORD_PACKS) {
      if (enabled.has(pack.id)) continue;
      try {
        const entries = await this.load(pack.id);
        if (Object.hasOwn(entries, key)) return this.lookupResult(pack, entries[key], term, context);
        fallbackPacks.push({ pack, entries });
      } catch {}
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
    for (const pack of WORD_PACKS) {
      try {
        const entries = await this.load(pack.id);
        if (entries && typeof entries === 'object') loadedPacks.push({ id: pack.id, entries });
      } catch {}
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

    hits.sort((a, b) => a.score - b.score || a.word.localeCompare(b.word));
    const derivatives = hits.slice(0, 6).map(h => h.text);

    return {
      roots: roots.slice(0, 4),
      derivatives,
    };
  }

  async ensureSuggestIndex() {
    const packIds = (this.plugin.settings.dictionaryPacks || []).filter(id => WORD_PACKS.some(p => p.id === id));
    const cacheKey = packIds.join(',');
    if (this._suggestIndex && this._suggestIndex.cacheKey === cacheKey) {
      return this._suggestIndex;
    }
    const items = [];
    const byWord = new Map();
    const byLen = new Map();
    const bySkel = new Map();
    const examWords = new Set();

    // 仅使用已启用离线词库（绝不触发网络下载），保证毫秒级全离线体验
    const loadedEntries = [];
    for (const id of packIds) {
      try {
        const entries = await this.load(id);
        if (entries && typeof entries === 'object') {
          loadedEntries.push({ id, entries });
          if (CORE_EXAM_PACKS.has(id)) {
            for (const w of Object.keys(entries)) examWords.add(w);
          }
        }
      } catch {}
    }

    for (const { entries } of loadedEntries) {
      for (const [word, rec] of Object.entries(entries)) {
        if (!/^[a-z][a-z'-]{0,38}$/u.test(word) || byWord.has(word)) continue;
        const gloss = compactDictGloss(rec?.[1]);
        if (!gloss) continue;
        const phonetic = rec?.[0] || '';
        const tierPenalty = dictEntryTierPenalty(rec?.[1], examWords.has(word));
        const skel = phoneticSkeleton(word);
        const item = {
          word,
          len: word.length,
          mask: letterBitmask(word),
          skel,
          phonetic,
          gloss,
          tierPenalty,
        };
        byWord.set(word, item);
        items.push(item);
        if (!byLen.has(item.len)) byLen.set(item.len, []);
        byLen.get(item.len).push(item);
        if (skel.length >= 2) {
          if (!bySkel.has(skel)) bySkel.set(skel, []);
          bySkel.get(skel).push(item);
        }
      }
    }

    items.sort((a, b) => a.word.localeCompare(b.word));
    this._suggestIndex = { cacheKey, items, byWord, byLen, bySkel };
    return this._suggestIndex;
  }

  /**
   * 离线模糊拼写纠错 + 前缀联想（「猜你可能想搜」）
   * @param {string} term
   * @param {{ mode?: 'live' | 'correction', limit?: number }} options
   * @returns {Promise<{ kind: 'prefix' | 'correction', items: Array<{ word: string, phonetic?: string, meaningZh?: string, matchKind: 'exact' | 'prefix' | 'correction' }> }>}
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

    // 1. 实时输入模式：先做二分前缀联想（毫秒级）
    if (mode === 'live' && !key.includes(' ')) {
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
        prefixHits.sort((a, b) => a.score - b.score || a.item.len - b.item.len || a.item.word.localeCompare(b.item.word));
        return {
          kind: 'prefix',
          items: prefixHits.slice(0, limit).map(h => ({
            word: h.item.word,
            phonetic: h.item.phonetic || undefined,
            meaningZh: h.item.gloss,
            matchKind: h.matchKind,
          })),
        };
      }
      if (key.length < 3) {
        return {
          kind: 'prefix',
          items: prefixHits.slice(0, limit).map(h => ({
            word: h.item.word,
            phonetic: h.item.phonetic || undefined,
            meaningZh: h.item.gloss,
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
                gloss: `${leftItem.gloss.split(/[;；,，]/u)[0]} · ${rightItem.gloss.split(/[;；,，]/u)[0]}`,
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
      .sort((a, b) => a.score - b.score || a.dist - b.dist || a.item.word.localeCompare(b.item.word));

    // 若最高分候选非常精准（dist <= 1.2），过滤掉远高于最佳分 +1.45 的噪音候选
    const bestScore = ranked.length ? ranked[0].score : Infinity;
    const filtered = ranked.filter((c, idx) => idx === 0 || c.score <= bestScore + 1.45);

    return {
      kind: 'correction',
      items: filtered.slice(0, limit).map(c => ({
        word: c.item.word,
        phonetic: c.item.phonetic || undefined,
        meaningZh: c.item.gloss,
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
    for (const id of orderedIds) {
      const entries = await this.loadLocalOnly(id);
      if (!entries || typeof entries !== 'object') continue;
      loadedPacks.push({ id, entries });
      if (CORE_EXAM_PACKS.has(id)) {
        for (const w of Object.keys(entries)) examWords.add(w);
      }
    }

    const items = [];
    const seenWords = new Set();
    for (const { entries } of loadedPacks) {
      for (const [word, rec] of Object.entries(entries)) {
        if (!/^[a-z][a-z' -]{0,44}$/u.test(word) || seenWords.has(word)) continue;
        const raw = String(rec?.[1] || '').trim();
        if (!raw || !/\p{Script=Han}/u.test(raw)) continue;
        seenWords.add(word);
        const inCoreExam = examWords.has(word);
        const parsedLines = parseZhTranslationLines(raw);
        if (!parsedLines.length) continue;
        items.push({
          word,
          len: word.length,
          phonetic: rec?.[0] || '',
          raw,
          lines: parsedLines,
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

      let best = null;
      const primaryToken = tokenPairs[0];
      for (let li = 0; li < it.lines.length; li++) {
        const ln = it.lines[li];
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
          matchedPos: it.lines[0]?.pos || '',
          posBucket: it.lines[0]?.posBucket || 'other',
          matchedSegment: primaryToken.raw,
        };
      }

      // 将命中行置于最前，确保用户在列表里第一眼就看到对应中文释义
      const orderedLines = [];
      if (it.lines[best.lineIndex]) orderedLines.push(it.lines[best.lineIndex].line);
      for (let li = 0; li < it.lines.length && orderedLines.length < 3; li++) {
        if (li === best.lineIndex) continue;
        if (it.lines[li].isDomain && orderedLines.length >= 2) continue;
        orderedLines.push(it.lines[li].line);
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
      || a.item.word.localeCompare(b.item.word)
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

  async change(id, operation) {
    if (!WORD_PACKS.some(pack => pack.id === id)) return;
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
  }
}
