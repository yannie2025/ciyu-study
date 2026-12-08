const FIELD_LABELS = {
  term: '原词', translation: '中文释义', pronunciation: '音标', partOfSpeech: '词性',
  countability: '可数性',
  otherMeanings: '其他常用义', derivatives: '派生词', synonyms: '近义辨析', antonyms: '反义对照',
  associations: '形近·联想', phrases: '常用搭配',
  roots: '词根词缀', examples: '双语例句', forms: '词形变化', context: '来源句', note: '个人备注',
};

function detectPlatform() {
  const obsidianPlatform = typeof Platform !== 'undefined' && Platform ? Platform : null;
  const nodePlatform = typeof process !== 'undefined' && process && typeof process.platform === 'string'
    ? process.platform : '';
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
  const navPlatform = typeof navigator !== 'undefined' ? (navigator.platform || '') : '';
  const maxTouch = typeof navigator !== 'undefined' ? (navigator.maxTouchPoints || 0) : 0;

  const isIosApp = Boolean(obsidianPlatform?.isIosApp)
    || (!nodePlatform && (/iPad|iPhone|iPod/i.test(ua) || (/Mac/i.test(navPlatform) && maxTouch > 1)));
  const isAndroidApp = Boolean(obsidianPlatform?.isAndroidApp) || (!nodePlatform && /Android/i.test(ua));
  const isMobile = Boolean(obsidianPlatform?.isMobile) || isIosApp || isAndroidApp;
  const isMacDesktop = !isMobile && (nodePlatform === 'darwin' || Boolean(obsidianPlatform?.isMacOS && obsidianPlatform?.isDesktopApp));
  const isAppleKeyboard = isMacDesktop || isIosApp || /Mac|iPad|iPhone/i.test(navPlatform || ua);

  return {
    isMobile,
    isIosApp,
    isAndroidApp,
    isDesktop: !isMobile,
    isMacDesktop,
    isAppleKeyboard,
    supportsNativeMacTools: isMacDesktop,
    supportsNodeHttp: !isMobile && typeof require === 'function',
  };
}

function createUuid() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  try {
    if (typeof require === 'function') {
      const { randomUUID: nodeUuid } = require('crypto');
      if (typeof nodeUuid === 'function') return nodeUuid();
    }
  } catch {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
const LIST_FIELDS = new Set(['countability', 'otherMeanings', 'derivatives', 'synonyms', 'antonyms', 'associations', 'phrases', 'roots', 'examples', 'forms']);
const SUB_BULLET_FIELD_KEYS = new Set(['countability', 'derivatives', 'synonyms', 'antonyms', 'associations']);
const REVIEW_DAYS = [1, 2, 4, 7, 15, 30, 60, 120];
const FSRS6_DEFAULT_WEIGHTS = [
  0.212, 1.2931, 2.3065, 8.2956,
  6.4133, 0.8334, 3.0194, 0.001,
  1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483,
  0.6014, 1.8729,
  0.5425, 0.0912, 0.0658,
  0.1542,
];
const FSRS_GRADES = { again: 1, hard: 2, good: 3, easy: 4 };
const FSRS_DEFAULT_RETENTION = 0.9;
const DEFAULT_SETTINGS = {
  dictionaryPacks: ['common'], customDictionaryPacks: [], inference: null,
  model: 'qwen2.5:1.5b', port: 11434, baseUrl: '', archiveFolder: '词屿/每日词汇',
  examImportFolder: '词屿/六级题库/文字版', lastExamNote: '',
  cet6CatalogFolder: '词屿/六级题库/文字版/历年真题', lastCet6Index: '',
  speechEngine: 'human', speechAccent: 'us',
  reviewScheduler: 'fsrs',
  fsrsDesiredRetention: 0.9,
  examTargetDate: '',
  wordWiseLevel: 'off',
  wordWiseKnownWords: [],
  desktopAltHoverPeek: true,
  pretestBlurVocabGloss: false,
  colorTheme: 'system',
  customTheme: { accent: '#007aff', canvasBg: '#f2f2f7', surfaceBg: '#ffffff', textPrimary: '#1c1c1e' },
  studyTypography: { preset: 'memory-editorial', termSize: 16, bodySize: 14, lineHeight: 1.65 },
  ipadReadingLock: null,
  ipadPenOnlyLock: false,
  cloudApi: {
    enabled: false,
    preset: 'siliconflow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    apiKey: '',
  },
  sidebarWidthPx: 0,
  githubRepo: 'yannie2025/ciyu-study',
  autoCheckUpdates: true,
  useContext: true, reduceTransparency: false, liquidGlass: true, glassOpacity: 68, reducedMotion: false, edgeRefraction: true,
};

function speechAudioCandidates(term, accent = 'us') {
  const normalized = clean(term, 300).replace(/\s+/gu, ' ');
  if (!normalized || /[\p{Script=Han}]/u.test(normalized) || !/[A-Za-z]/u.test(normalized)) return [];
  const safeAccent = accent === 'uk' ? 'uk' : 'us';
  const words = normalized.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/gu) || [];
  const isWordOrShortPhrase = words.length >= 1 && words.length <= 3
    && normalized.length <= 40
    && !/[.!?;\n\r]/u.test(normalized);
  const encoded = encodeURIComponent(normalized);
  const baiduUrl = `https://fanyi.baidu.com/gettts?lan=${safeAccent === 'uk' ? 'uk' : 'en'}&text=${encoded}&spd=3&source=web`;
  if (isWordOrShortPhrase) {
    const youdaoUrl = `https://dict.youdao.com/dictvoice?audio=${encoded}&type=${safeAccent === 'uk' ? '1' : '2'}`;
    return [
      { provider: 'youdao', url: youdaoUrl },
      { provider: 'baidu', url: baiduUrl },
    ];
  }
  if (normalized.length <= 260) {
    return [{ provider: 'baidu', url: baiduUrl }];
  }
  return [];
}

function clean(value, limit = 20000) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function normalizeStructuredSelection(value, limit = 2000) {
  let text = clean(value, limit).replace(/\r\n?/gu, '\n');
  if (!text) return '';
  // 当选区包含连续多选选项（如 A) ... B) ... C) ... D) ...）但浏览器 getSelection 压成单行时，还原逐行格式
  if (/(?:^|\s)A[)）.]\s+/u.test(text) && /(?:^|\s)B[)）.]\s+/u.test(text)) {
    text = text.replace(/\s+(?=[B-D][)）.]\s+)/gu, '\n');
  }
  return text.replace(/[ \t]+\n/gu, '\n').replace(/\n[ \t]+/gu, '\n').trim();
}

function normalizeAudioClip(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const paperId = clean(String(raw.paperId || ''), 80);
  const startSec = Number(raw.startSec);
  const endSec = Number(raw.endSec);
  if (!paperId || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec || startSec < 0) {
    return null;
  }
  const clip = {
    paperId,
    paperTitle: clean(String(raw.paperTitle || ''), 120) || undefined,
    startSec: Number(startSec.toFixed(2)),
    endSec: Number(endSec.toFixed(2)),
    sentenceEn: clean(String(raw.sentenceEn || ''), 400) || undefined,
  };
  return clip;
}

function entryFields(raw = {}) {
  const result = {};
  for (const field of Object.keys(FIELD_LABELS)) {
    if (LIST_FIELDS.has(field)) {
      const values = Array.isArray(raw[field]) ? raw[field] : clean(raw[field]).split(/\r?\n/);
      result[field] = values.map(value => clean(value, 500)).filter(Boolean).slice(0, 12);
    } else {
      result[field] = clean(raw[field], field === 'term' || field === 'translation' ? 20000 : 2000);
    }
  }
  if (typeof raw.mindmapMermaid === 'string' && raw.mindmapMermaid.trim()) {
    result.mindmapMermaid = raw.mindmapMermaid.trim().slice(0, 4000);
  }
  const audioClip = normalizeAudioClip(raw.audioClip);
  if (audioClip) result.audioClip = audioClip;
  return result;
}

function isSentenceQuery(term) {
  const text = clean(term || '', 20000);
  if (!text) return false;
  // 中文整句 / 长短语判定：含 >= 7 个汉字，或含 >= 4 个汉字且带中英文标点/换行，直接走汉译英整句通道
  const hanCount = (text.match(/\p{Script=Han}/gu) || []).length;
  const latinCount = (text.match(/[A-Za-z]/gu) || []).length;
  if (hanCount > 0 && hanCount * 2 >= latinCount) {
    if (hanCount >= 7) return true;
    if (hanCount >= 4 && /[，。！？、；：,.;!?\n\r]/u.test(text)) return true;
    return false;
  }
  const words = text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || [];
  if (words.length >= 4) return true;
  if (words.length >= 2 && /[!?]$|[\n\r]/u.test(text)) return true;
  if (words.length >= 3 && /\.$/u.test(text) && !/^(?:[A-Za-z]\.)+$/u.test(text)) return true;
  return words.length >= 2 && /^(?:go|stop|keep|please|come|look|take|give|let|do|try|wait|turn|stay|be|don['’]t)\b/iu.test(text);
}

function initialData(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  if (Number(data.version) > 1) throw new Error('生词本来自更新版本，请先更新词屿。');
  const settings = { ...DEFAULT_SETTINGS, ...data.settings };
  settings.customTheme = { ...DEFAULT_SETTINGS.customTheme, ...(data.settings?.customTheme || {}) };
  if (!Array.isArray(settings.dictionaryPacks)) settings.dictionaryPacks = ['common'];
  if (!Array.isArray(settings.customDictionaryPacks)) settings.customDictionaryPacks = [];
  if (!['off', 'vocab', 'cet6', 'cet4'].includes(settings.wordWiseLevel)) settings.wordWiseLevel = 'off';
  if (!Array.isArray(settings.wordWiseKnownWords)) settings.wordWiseKnownWords = [];
  if (typeof settings.desktopAltHoverPeek !== 'boolean') settings.desktopAltHoverPeek = true;
  if (typeof settings.pretestBlurVocabGloss !== 'boolean') settings.pretestBlurVocabGloss = false;
  return {
    version: 1,
    settings,
    cards: Array.isArray(data.cards) ? data.cards : [],
    mistakes: Array.isArray(data.mistakes) ? data.mistakes : [],
    questionTranslations: data.questionTranslations && typeof data.questionTranslations === 'object'
      ? { ...data.questionTranslations }
      : {},
  };
}

function duplicateKey(card) {
  const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
  return JSON.stringify([normalize(card.term), normalize(card.translation)]);
}

function localDay(date = new Date()) {
  const two = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function clampFsrsNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function fsrsFactor(w = FSRS6_DEFAULT_WEIGHTS) {
  const decay = w[20];
  return Math.pow(0.9, -1 / decay) - 1;
}

function fsrsForgettingCurve(elapsedDays, stability, w = FSRS6_DEFAULT_WEIGHTS) {
  if (!Number.isFinite(stability) || stability <= 0) return 0;
  const t = Math.max(0, Number(elapsedDays) || 0);
  const decay = w[20];
  const factor = fsrsFactor(w);
  return Math.pow(1 + (factor * t) / stability, -decay);
}

function fsrsInitialDifficulty(gradeNum, w = FSRS6_DEFAULT_WEIGHTS) {
  return clampFsrsNumber(w[4] - Math.exp(w[5] * (gradeNum - 1)) + 1, 1, 10);
}

function fsrsNextDifficulty(d, gradeNum, w = FSRS6_DEFAULT_WEIGHTS) {
  const delta = -w[6] * (gradeNum - 3);
  const linear = d + (delta * (10 - d)) / 9;
  const target = fsrsInitialDifficulty(4, w);
  return clampFsrsNumber(w[7] * target + (1 - w[7]) * linear, 1, 10);
}

function fsrsNextInterval(stability, desiredRetention = FSRS_DEFAULT_RETENTION, maxIntervalDays = 36500, w = FSRS6_DEFAULT_WEIGHTS) {
  const r = clampFsrsNumber(Number(desiredRetention) || FSRS_DEFAULT_RETENTION, 0.75, 0.97);
  const decay = w[20];
  const factor = fsrsFactor(w);
  const raw = (Math.max(0.1, stability) / factor) * (Math.pow(r, -1 / decay) - 1);
  return Math.max(1, Math.min(Math.max(1, Math.floor(maxIntervalDays)), Math.round(raw)));
}

function resolveExamMaxIntervalDays(examTargetDate, now = Date.now()) {
  const raw = clean(examTargetDate || '', 20);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(raw);
  if (!match) return 36500;
  const targetMs = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0).getTime();
  if (!Number.isFinite(targetMs)) return 36500;
  const daysLeft = Math.ceil((targetMs - now) / 86_400_000);
  if (daysLeft <= 0) return 36500;
  // 依据 Cepeda et al. (2008) 最优间隔时间山脊线，将单次最大间隔收敛到考前可复测窗口
  if (daysLeft <= 7) return Math.max(1, Math.min(2, daysLeft));
  if (daysLeft <= 30) return Math.max(2, Math.round(daysLeft * 0.35));
  if (daysLeft <= 120) return Math.max(7, Math.round(daysLeft * 0.25));
  return Math.max(14, Math.min(180, Math.round(daysLeft * 0.2)));
}

function migrateLegacyFsrsState(card) {
  const existing = card?.fsrs;
  if (existing && typeof existing === 'object' && Number.isFinite(existing.stability) && Number.isFinite(existing.difficulty)) {
    return {
      stability: Math.max(0.1, Number(existing.stability)),
      difficulty: clampFsrsNumber(Number(existing.difficulty), 1, 10),
      reps: Math.max(0, Math.floor(Number(existing.reps) || 0)),
      lapses: Math.max(0, Math.floor(Number(existing.lapses) || 0)),
      lastReview: Number.isFinite(existing.lastReview) ? Number(existing.lastReview) : 0,
      lastDeltaStability: Number.isFinite(existing.lastDeltaStability) ? Number(existing.lastDeltaStability) : 0,
    };
  }
  const reviews = Array.isArray(card?.reviews) ? card.reviews : [];
  const step = Number(card?.step ?? -1);
  if (reviews.length === 0 && step < 0) return null;
  const clampedStep = Math.max(0, Math.min(REVIEW_DAYS.length - 1, step >= 0 ? step : 0));
  const lastAt = reviews.length > 0 ? Number(reviews[reviews.length - 1]?.at || 0) : Number(card?.created || 0);
  const lapses = reviews.filter(r => r?.grade === 'again').length;
  return {
    stability: Math.max(0.5, REVIEW_DAYS[clampedStep]),
    difficulty: clampFsrsNumber(5.2 + lapses * 0.45, 1, 10),
    reps: Math.max(reviews.length, step + 1),
    lapses,
    lastReview: Number.isFinite(lastAt) ? lastAt : 0,
    lastDeltaStability: 0,
  };
}

function isOvernightConsolidated(card, now = Date.now()) {
  const state = migrateLegacyFsrsState(card);
  const anchorTime = state?.lastReview || Number(card?.created || 0);
  if (!anchorTime || now <= anchorTime) return false;
  const hours = (now - anchorTime) / 3_600_000;
  // 依据 Mazza et al. (2016) & Bell et al. (2014)：跨过至少一个自然夜且处于初学前两轮的记忆巩固窗口
  return hours >= 8 && hours <= 48 && localDay(new Date(anchorTime)) !== localDay(new Date(now)) && (!state || state.reps <= 2);
}

function cardMemoryMetrics(card, now = Date.now()) {
  const state = migrateLegacyFsrsState(card);
  if (!state) {
    return {
      isNew: true,
      retrievability: null,
      stability: 0,
      difficulty: 0,
      reps: 0,
      lapses: 0,
      overnightConsolidated: isOvernightConsolidated(card, now),
      lastDeltaStability: 0,
    };
  }
  const elapsedDays = state.lastReview > 0 ? Math.max(0, (now - state.lastReview) / 86_400_000) : 0;
  const r = fsrsForgettingCurve(elapsedDays, state.stability);
  return {
    isNew: false,
    retrievability: clampFsrsNumber(r, 0, 1),
    stability: state.stability,
    difficulty: state.difficulty,
    reps: state.reps,
    lapses: state.lapses,
    overnightConsolidated: isOvernightConsolidated(card, now),
    lastDeltaStability: state.lastDeltaStability || 0,
  };
}

function stepMirrorFromDays(days) {
  for (let i = REVIEW_DAYS.length - 1; i >= 0; i--) {
    if (days >= REVIEW_DAYS[i]) return i;
  }
  return 0;
}

function scheduleReview(card, grade, now = Date.now(), options = {}) {
  if (!Object.prototype.hasOwnProperty.call(FSRS_GRADES, grade)) {
    throw new Error('请选择一个复习评分。');
  }
  const scheduler = options?.scheduler === 'classic' ? 'classic' : 'fsrs';
  if (scheduler === 'classic') {
    const step = Math.max(-1, Math.min(REVIEW_DAYS.length - 1, Number(card.step ?? -1)));
    let nextStep = step;
    let due;
    switch (grade) {
      case 'again':
        nextStep = -1;
        due = now + 10 * 60_000;
        break;
      case 'hard':
        nextStep = Math.max(0, step - 1);
        due = addLocalDays(now, Math.max(1, Math.floor(REVIEW_DAYS[nextStep] / 2)));
        break;
      case 'good':
      case 'easy':
        nextStep = Math.min(REVIEW_DAYS.length - 1, step + (grade === 'easy' ? 2 : 1));
        due = addLocalDays(now, REVIEW_DAYS[nextStep]);
        break;
    }
    return {
      ...card, step: nextStep, due,
      reviews: [...(card.reviews || []), { at: now, grade, due }],
    };
  }

  const w = FSRS6_DEFAULT_WEIGHTS;
  const g = FSRS_GRADES[grade];
  const desiredRetention = clampFsrsNumber(
    Number(options?.desiredRetention) || FSRS_DEFAULT_RETENTION,
    0.75,
    0.97
  );
  const maxIntervalDays = resolveExamMaxIntervalDays(options?.examTargetDate || '', now);
  const prev = migrateLegacyFsrsState(card);

  let stability;
  let difficulty;
  let reps;
  let lapses;
  const prevStability = prev ? prev.stability : 0;

  if (!prev) {
    stability = Math.max(0.1, w[g - 1]);
    difficulty = fsrsInitialDifficulty(g, w);
    reps = 1;
    lapses = g === 1 ? 1 : 0;
  } else {
    const elapsedDays = prev.lastReview > 0 ? Math.max(0, (now - prev.lastReview) / 86_400_000) : 1;
    const sameDay = elapsedDays < 1 || localDay(new Date(prev.lastReview)) === localDay(new Date(now));
    difficulty = fsrsNextDifficulty(prev.difficulty, g, w);
    reps = prev.reps + 1;
    lapses = prev.lapses + (g === 1 ? 1 : 0);

    if (sameDay) {
      // FSRS-5/6 同日短时复习公式 (w17–w19)
      const shortS = prev.stability * Math.exp(w[17] * (g - 3 + w[18])) * Math.pow(prev.stability, -w[19]);
      stability = g >= 3 ? Math.max(prev.stability, shortS) : Math.max(0.1, Math.min(prev.stability, shortS));
    } else {
      const r = fsrsForgettingCurve(elapsedDays, prev.stability, w);
      if (g === 1) {
        const sFail = w[11]
          * Math.pow(difficulty, -w[12])
          * (Math.pow(prev.stability + 1, w[13]) - 1)
          * Math.exp(w[14] * (1 - r));
        stability = Math.max(0.1, Math.min(prev.stability, sFail));
      } else {
        const hardPenalty = g === 2 ? w[15] : 1;
        const easyBonus = g === 4 ? w[16] : 1;
        const inc = Math.exp(w[8])
          * (11 - difficulty)
          * Math.pow(prev.stability, -w[9])
          * (Math.exp(w[10] * (1 - r)) - 1)
          * hardPenalty
          * easyBonus;
        stability = Math.max(prev.stability + 0.1, prev.stability * (1 + inc));
      }
    }
  }

  let due;
  let nextStep;
  if (grade === 'again') {
    due = now + 10 * 60_000;
    nextStep = -1;
  } else {
    let intervalDays = fsrsNextInterval(stability, desiredRetention, maxIntervalDays, w);
    // 保证同档序关系清晰：hard <= good <= easy，避免四舍五入后出现按钮间隔倒挂
    if (grade === 'easy') {
      const goodCheck = !prev
        ? fsrsNextInterval(Math.max(0.1, w[2]), desiredRetention, maxIntervalDays, w)
        : intervalDays;
      intervalDays = Math.min(maxIntervalDays, Math.max(intervalDays, goodCheck + 1));
    }
    due = addLocalDays(now, intervalDays);
    nextStep = stepMirrorFromDays(intervalDays);
  }

  const lastDeltaStability = Number((stability - prevStability).toFixed(2));
  return {
    ...card,
    step: nextStep,
    due,
    fsrs: {
      stability: Number(stability.toFixed(4)),
      difficulty: Number(difficulty.toFixed(4)),
      reps,
      lapses,
      lastReview: now,
      lastDeltaStability,
    },
    reviews: [...(card.reviews || []), { at: now, grade, due }],
  };
}

function addLocalDays(now, days) {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function reviewDelay(now, due) {
  if (due - now < 86_400_000 && localDay(new Date(now)) === localDay(new Date(due))) return '10 分钟';
  const start = new Date(now);
  const end = new Date(due);
  const days = (Date.UTC(end.getFullYear(), end.getMonth(), end.getDate())
    - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86_400_000;
  return `${Math.max(1, days)} 天`;
}

/**
 * 六级/四级选词填空（Banked Cloze）0ms 离线词性提取器：
 * 从词典多行释义中提取核心词性（n. / v. / adj. / adv.），无命中时按常见构词后缀兜底
 */
function extractWordBankPosTags(rawTranslation, word = '') {
  const tags = [];
  const push = tag => {
    if (tag && !tags.includes(tag)) tags.push(tag);
  };
  const lines = String(rawTranslation || '').split(/\r?\n/u);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = /^(n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|pl)\.\s*/iu.exec(line);
    if (!m) continue;
    const tok = m[1].toLowerCase();
    if (tok === 'n' || tok === 'pl') push('n.');
    else if (tok === 'v' || tok === 'vt' || tok === 'vi') push('v.');
    else if (tok === 'a' || tok === 'adj') push('adj.');
    else if (tok === 'ad' || tok === 'adv') push('adv.');
  }
  const w = String(word || '').trim().toLowerCase();
  if (tags.length === 0 && /^[a-z-]+$/u.test(w)) {
    if (w.endsWith('ly') && w.length > 4) push('adv.');
    else if (/(?:tion|sion|ment|ness|ity|ship|ance|ence|ism|ist)$/u.test(w)) push('n.');
    else if (/(?:ous|ive|ful|less|able|ible|al|ic)$/u.test(w)) push('adj.');
    else if (/(?:ize|ise|ify|ate)$/u.test(w)) push('v.');
    else if (/(?:ed|ing)$/u.test(w)) { push('v.'); push('adj.'); }
  }
  return tags.slice(0, 2);
}

/**
 * 六级/四级选词填空 0ms 本地语法信号分析器（析）：
 * 依据空格前后 2–3 词的句法结构，给出目标词性建议与考场判断思路
 */
function analyzeBankedBlankCue(sentenceWithBlank, blankNumber) {
  const text = String(sentenceWithBlank || '');
  const markerRe = new RegExp(`(?:〔${blankNumber}〕|\\(${blankNumber}\\)|__${blankNumber}__|\\b${blankNumber}\\b)`, 'u');
  const m = markerRe.exec(text);
  if (!m) {
    return {
      targetPos: 'all',
      label: '结合主谓结构判断词性',
      reason: '先找本句主语和谓语动词，再看该空充当的语法成分。',
    };
  }
  const before = text.slice(0, m.index).trim();
  const after = text.slice(m.index + m[0].length).trim();
  const prevWords = (before.match(/[A-Za-z'’-]+/gu) || []).map(w => w.toLowerCase());
  const nextWords = (after.match(/[A-Za-z'’-]+/gu) || []).map(w => w.toLowerCase());
  const prev1 = prevWords[prevWords.length - 1] || '';
  const prev2 = prevWords[prevWords.length - 2] || '';
  const next1 = nextWords[0] || '';
  const nextChar = after.charAt(0);
  const atSentenceStart = prevWords.length === 0;

  const MODALS = new Set(['can', 'could', 'may', 'might', 'must', 'shall', 'should', 'will', 'would', 'do', 'does', 'did', 'cannot', "don't", "doesn't", "didn't", "won't", "can't", "shouldn't"]);
  const DETS = new Set(['a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'some', 'any', 'each', 'every', 'many', 'much', 'several', 'such', 'no']);
  const BE_VERBS = new Set(['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being']);
  const LINK_VERBS = new Set(['become', 'becomes', 'became', 'remain', 'remains', 'remained', 'seem', 'seems', 'seemed', 'appear', 'appears', 'feel', 'feels', 'felt', 'look', 'looks', 'grow', 'grew', 'stay', 'stays']);
  const DEGREE_ADVS = new Set(['very', 'so', 'quite', 'rather', 'more', 'most', 'less', 'least', 'extremely', 'highly', 'increasingly', 'particularly', 'especially', 'too', 'fairly', 'remarkably']);
  const PREPS = new Set(['of', 'in', 'on', 'at', 'for', 'with', 'without', 'by', 'from', 'about', 'into', 'onto', 'through', 'during', 'between', 'among', 'under', 'over', 'against', 'toward', 'towards', 'as']);
  const HAVE_VERBS = new Set(['have', 'has', 'had', 'having']);

  if (atSentenceStart && nextChar === ',') {
    return {
      targetPos: 'adv.',
      label: '大概率缺副词 (adv.)',
      reason: '位于句首且紧跟逗号，通常是修饰全句的副词（如 However / Fortunately / Increasingly）。',
    };
  }
  if (prev1 === 'to' && !PREPS.has(next1) && next1 && !DETS.has(next1)) {
    return {
      targetPos: 'v.',
      label: '大概率缺动词原形 (v.)',
      reason: 'to 后紧跟宾语或副词成分，常见为动词不定式 to + 动词原形（若后接介词短语也可能是名词）。',
    };
  }
  if (MODALS.has(prev1) || (prev1 === 'not' && MODALS.has(prev2))) {
    return {
      targetPos: 'v.',
      label: '大概率缺动词原形 (v.)',
      reason: `情态/助动词「${MODALS.has(prev1) ? prev1 : prev2}」后优先填动词原形（若其后已有动词原形则填副词）。`,
    };
  }
  if (HAVE_VERBS.has(prev1) || (prev1 === 'not' && HAVE_VERBS.has(prev2))) {
    return {
      targetPos: 'v.',
      label: '大概率缺过去分词 (v.-ed) 或名词',
      reason: 'have/has/had 后常接过去分词构成完成时；若该空作宾语且后面无动词，则考虑名词。',
    };
  }
  if (BE_VERBS.has(prev1) && (next1 === 'by' || next1 === 'to' || next1 === 'with' || next1 === 'in' || next1 === 'as' || next1 === 'from')) {
    return {
      targetPos: 'v.',
      label: '大概率缺过去分词 / 形容词',
      reason: `「${prev1} + 空 + ${next1}」是经典被动语态或固定系表搭配，优先找 -ed 分词或形容词。`,
    };
  }
  if (DEGREE_ADVS.has(prev1) || LINK_VERBS.has(prev1) || BE_VERBS.has(prev1)) {
    return {
      targetPos: 'adj.',
      label: '大概率缺形容词 (adj.)',
      reason: `「${prev1}」后常接形容词作表语或定语；若后面已有形容词/分词，则改找副词修饰它。`,
    };
  }
  if (DETS.has(prev1)) {
    const afterEndsClause = !next1 || PREPS.has(next1) || ['and', 'or', 'but', 'that', 'which', 'who', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'can', 'will', 'would'].includes(next1) || /[,.;:!?]/u.test(nextChar);
    if (afterEndsClause) {
      return {
        targetPos: 'n.',
        label: '大概率缺名词 (n.)',
        reason: `限定词「${prev1}」后且紧接介词/谓语/标点，此处必为名词中心词。`,
      };
    }
    return {
      targetPos: 'adj.',
      label: '缺形容词 (adj.) 或名词 (n.)',
      reason: `限定词「${prev1}」与后方词「${next1}」之间，若「${next1}」是名词则填形容词修饰它，否则填名词。`,
    };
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
    return {
      targetPos: 'n.',
      label: '大概率缺名词 (n.) 或动名词 (-ing)',
      reason: `介词「${prev1}」后需接名词性成分（名词或 -ing 动名词）作宾语。`,
    };
  }
  if (prev1 && /(?:ed|ing)$/u.test(next1) && !DETS.has(prev1)) {
    return {
      targetPos: 'adv.',
      label: '大概率缺副词 (adv.)',
      reason: `位于动词/分词「${next1}」之前，优先考虑副词修饰动作或状态。`,
    };
  }
  return {
    targetPos: 'all',
    label: '先判空前后主谓关系',
    reason: `前词「${prev1 || '句首'}」、后词「${next1 || '句末'}」：先划出本句谓语动词，再看空格缺主宾（名词）、谓语（动词）还是修饰语（形/副）。`,
  };
}

/**
 * 将选词填空自然段切分为可读句子数组（保留 〔26〕 空格标记并避开常见缩写误切）
 */
function splitBankedParagraphSentences(paragraph) {
  const raw = String(paragraph || '').trim();
  if (!raw) return [];
  const ABBR = /(?:Mr|Mrs|Ms|Dr|Prof|Jr|Sr|St|vs|etc|e\.g|i\.e|U\.S|U\.K|No|Fig|Vol)\.$/u;
  const out = [];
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
        if (ch === '.' && ABBR.test(trimmed)) continue;
        // 避免把单字母缩写（如 A. B.）误切
        if (ch === '.' && /\b[A-Z]\.$/u.test(trimmed)) continue;
        out.push(trimmed);
        buf = '';
      }
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.length ? out : [raw];
}

function normalizeCardEncounters(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const sentence = clean(item.sentence, 420);
    const source = clean(item.source, 300);
    if (!sentence && !source) continue;
    const sig = `${source.toLowerCase()}::${sentence.toLowerCase().slice(0, 80)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({
      sentence,
      source,
      at: Number(item.at) || Date.now(),
    });
    if (out.length >= 5) break;
  }
  return out;
}

/**
 * 心流波浪复习排卡器（Flow Queue Shaping）：
 * - 开场热身（Endowed Progress · Kivetz et al. 2006）：首卡优先抽 1 张高可提取性顺手词，3 秒建立胜任感
 * - 峰终收官（Peak-End Rule · Kahneman 1993）：末卡预留 1 张高把握词收尾，保护次日复习正反馈
 * - 中段交错（Interleaving · Kornell & Bjork 2008）：打散同来源笔记与同 4 字母词干，制造合意辨析难度
 */
function shapeFlowReviewQueue(dueCards = [], now = Date.now()) {
  if (!Array.isArray(dueCards) || dueCards.length <= 2) {
    return Array.isArray(dueCards) ? [...dueCards] : [];
  }
  const scored = dueCards.map((card, idx) => {
    const metrics = cardMemoryMetrics(card, now);
    const r = metrics.retrievability === null ? 0.62 : metrics.retrievability;
    const src = String(card?.source || '').toLowerCase();
    const stem = String(card?.term || '').toLowerCase().replace(/[^a-z]/gu, '').slice(0, 4);
    return { card, idx, r, src, stem };
  });

  // 选 1 张最适合开场热身的顺手词（R 最高但未完全过期溢出，优先 0.65–0.95）
  let warmupIdx = 0;
  let bestWarmupScore = -Infinity;
  for (let i = 0; i < scored.length; i++) {
    const { r } = scored[i];
    const score = r <= 0.96 ? r : 0.96 - (r - 0.96);
    if (score > bestWarmupScore) {
      bestWarmupScore = score;
      warmupIdx = i;
    }
  }
  const [warmup] = scored.splice(warmupIdx, 1);

  // 选 1 张高把握词作峰终收官（若总卡数 >= 4）
  let closer = null;
  if (scored.length >= 3) {
    let closerIdx = 0;
    let bestCloser = -Infinity;
    for (let i = 0; i < scored.length; i++) {
      if (scored[i].r > bestCloser) {
        bestCloser = scored[i].r;
        closerIdx = i;
      }
    }
    [closer] = scored.splice(closerIdx, 1);
  }

  // 中段贪心交错：尽量避免连续两卡来自同一篇笔记或相同前 4 字母词干
  const middle = [];
  let prev = warmup;
  while (scored.length > 0) {
    let pickIdx = 0;
    let bestPenalty = Infinity;
    for (let i = 0; i < scored.length; i++) {
      const cand = scored[i];
      let penalty = 0;
      if (prev.src && cand.src && prev.src === cand.src) penalty += 2;
      if (prev.stem.length >= 4 && cand.stem === prev.stem) penalty += 3;
      // 保留原始到期先后作为轻微决胜序
      penalty += i * 0.001;
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        pickIdx = i;
      }
    }
    const [picked] = scored.splice(pickIdx, 1);
    middle.push(picked);
    prev = picked;
  }

  const ordered = [warmup, ...middle];
  if (closer) ordered.push(closer);
  return ordered.map(item => item.card);
}

function computeReviewForecast7d(cards = [], now = Date.now()) {
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const baseMs = startOfToday.getTime();
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseMs);
    d.setDate(d.getDate() + i);
    const startMs = d.getTime();
    const nextD = new Date(d);
    nextD.setDate(nextD.getDate() + 1);
    const endMs = nextD.getTime();
    days.push({
      date: localDay(d),
      label: i === 0 ? '今' : i === 1 ? '明' : `周${weekdays[d.getDay()]}`,
      count: 0,
      isToday: i === 0,
      isPeak: false,
      _startMs: startMs,
      _endMs: endMs,
    });
  }
  const day0End = days[0]._endMs;
  const day6End = days[6]._endMs;
  for (const card of Array.isArray(cards) ? cards : []) {
    const due = Number(card?.due);
    if (!Number.isFinite(due)) continue;
    if (due < day0End) {
      days[0].count++;
    } else if (due < day6End) {
      for (let i = 1; i < 7; i++) {
        if (due >= days[i]._startMs && due < days[i]._endMs) {
          days[i].count++;
          break;
        }
      }
    }
  }
  return days.map(({ date, label, count, isToday }) => ({
    date,
    label,
    count,
    isToday,
    isPeak: count > 30,
  }));
}

function stripSimpleHtml(raw) {
  return String(raw || '')
    .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/giu, ' ')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/giu, '\n')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;/giu, "'")
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .replace(/[ \t]{2,}/gu, ' ')
    .trim();
}

function parseCustomDictionaryText(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/u, '').trim();
  if (!text) throw new Error('词库文件内容为空。');
  const entries = {};
  let count = 0;
  let format = 'tsv';

  const putEntry = (rawWord, rawPhonetic, rawMeaning, rawForms) => {
    const key = String(rawWord || '').normalize('NFKC').toLowerCase().trim()
      .replace(/[‘’]/gu, "'").replace(/^[("'“]+|[.!?,;:)"'”]+$/gu, '').replace(/\s+/gu, ' ');
    if (!key || key.length > 64 || !/^[a-z][a-z '-]{0,63}$/u.test(key)) return;
    const meaning = clean(stripSimpleHtml(rawMeaning), 600);
    if (!meaning) return;
    const phonetic = clean(String(rawPhonetic || ''), 60).replace(/^\/+|\/+$/gu, '');
    const forms = rawForms && typeof rawForms === 'object' && !Array.isArray(rawForms) ? rawForms : {};
    if (!Object.hasOwn(entries, key)) count++;
    entries[key] = [phonetic, meaning, forms];
  };

  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      format = 'json';
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const word = item.word || item.term || item.headword || item.name || '';
          const phonetic = item.phonetic || item.ipa || item.usphone || item.ukphone || item.pronunciation || '';
          const meaning = item.translation || item.meaning || item.meaningZh || item.definition || item.trans || '';
          putEntry(word, phonetic, Array.isArray(meaning) ? meaning.join('\n') : meaning, item.forms);
        }
      } else if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (Array.isArray(v)) {
            putEntry(k, v[0] || '', v[1] || '', v[2]);
          } else if (typeof v === 'string') {
            putEntry(k, '', v, {});
          } else if (v && typeof v === 'object') {
            const meaning = v.translation || v.meaning || v.meaningZh || v.definition || '';
            putEntry(k, v.phonetic || v.ipa || v.pronunciation || '', Array.isArray(meaning) ? meaning.join('\n') : meaning, v.forms);
          }
        }
      }
      if (count > 0) return { entries, count, format };
    } catch {
      // Fallback to text parsers below
    }
  }

  // MDX / Mdict / 欧路导出文本格式：词头\n释义\n</>
  if (/(?:^|\r?\n)<\/>(?:\r?\n|$)/u.test(text)) {
    format = 'mdx-txt';
    const blocks = text.split(/\r?\n<\/>(?:\r?\n|$)/u);
    for (const block of blocks) {
      const trimmed = block.trim();
      if (!trimmed) continue;
      const nlIdx = trimmed.indexOf('\n');
      if (nlIdx < 1) continue;
      const headword = trimmed.slice(0, nlIdx).trim();
      const plainBody = stripSimpleHtml(trimmed.slice(nlIdx + 1));
      let phonetic = '';
      const ipaMatch = /\/([^/\n]{1,40})\//u.exec(plainBody);
      if (ipaMatch) phonetic = ipaMatch[1].trim();
      putEntry(headword, phonetic, plainBody, {});
    }
    if (count > 0) return { entries, count, format };
  }

  // TSV / 管道 / 制表符文本格式：word \t meaning 或 word \t phonetic \t meaning
  format = 'tsv';
  const lines = text.split(/\r?\n/u);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const cols = line.includes('\t')
      ? line.split('\t').map(s => s.trim())
      : line.split(/\s*(?:\||::)\s*/u).map(s => s.trim());
    if (cols.length >= 3) {
      putEntry(cols[0], cols[1], cols.slice(2).join('\n'), {});
    } else if (cols.length === 2) {
      putEntry(cols[0], '', cols[1], {});
    }
  }
  if (count === 0) {
    throw new Error('未识别到有效英文词条（支持 JSON、TSV/TXT 或 MDX 导出的 </> 文本词典）。');
  }
  return { entries, count, format };
}

function clozeSentence(card, options = {}) {
  const term = clean(card?.term);
  if (!term) return null;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s+');
  const left = /^[\p{Script=Latin}\d]/u.test(term) ? '(?<![\\p{Script=Latin}\\d])' : '';
  const right = /[\p{Script=Latin}\d]$/u.test(term) ? '(?![\\p{Script=Latin}\\d])' : '';
  const pattern = new RegExp(left + escaped + right, 'giu');

  const candidates = [];
  const seen = new Set();
  const pushCandidate = (rawLine, sourceLabel, isAnchor = false) => {
    const sentence = clean(rawLine).split(/\s+(?:—|–|\|)\s+|\n/u)[0];
    if (!sentence) return;
    const key = sentence.toLowerCase().replace(/\s+/gu, ' ').trim();
    if (seen.has(key)) return;
    const masked = sentence.replace(pattern, '_____');
    if (masked !== sentence) {
      seen.add(key);
      candidates.push({ sentence, masked, sourceLabel, isAnchor });
    }
  };

  pushCandidate(card?.context, '初遇原句', true);
  // 跨笔记多语境遇词轨迹（Adelman et al. 2006 语境多样性效应）：优先轮换用户在 Vault 多篇真实笔记里遇见的原句
  for (const enc of normalizeCardEncounters(card?.encounters)) {
    const noteTitle = enc.source ? enc.source.split('/').pop().replace(/\.md$/iu, '') : '';
    pushCandidate(enc.sentence, noteTitle ? `笔记 · ${noteTitle}` : '库内新语境', false);
  }
  for (const line of (card?.examples || [])) {
    pushCandidate(line, '拓展例句', false);
  }
  const extras = Array.isArray(options?.extraSentences) ? options.extraSentences : [];
  for (const item of extras) {
    if (typeof item === 'string') {
      pushCandidate(item, '真题语境', false);
    } else if (item && typeof item.sentence === 'string') {
      pushCandidate(item.sentence, item.sourceLabel || '真题语境', false);
    }
  }
  if (candidates.length === 0) return null;

  // 依据 Mak, Hsiao & Nation (2021) 两阶段词义习得模型：
  // 阶段一（reps <= 1 或稳定度 < 3 天）锚定初遇来源句；阶段二起在多条不同真实语境间轮换
  const state = migrateLegacyFsrsState(card);
  const preferVariation = typeof options?.preferVariation === 'boolean'
    ? options.preferVariation
    : Boolean(state && state.reps >= 2 && state.stability >= 3);

  if (!preferVariation || candidates.length === 1) {
    const pick = candidates[0];
    return {
      sentence: pick.sentence,
      masked: pick.masked,
      stage: 'anchor',
      sourceLabel: pick.sourceLabel,
    };
  }

  const variationPool = candidates.slice(1);
  const idxRaw = Number.isFinite(options?.variationIndex)
    ? Math.max(0, Math.floor(options.variationIndex))
    : Math.max(0, (state?.reps || 2) - 2);
  const pick = variationPool[idxRaw % variationPool.length];
  return {
    sentence: pick.sentence,
    masked: pick.masked,
    stage: 'variation',
    sourceLabel: pick.sourceLabel,
  };
}

function escapeHtml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, char => entities[char]);
}

function markdownInline(text) {
  return text.replace(/\s+/gu, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\*`_~\[\]{}#|^$!=:@]/g, '\\$&');
}

function wordBlockId(term) {
  const base = normalizeWordHeadingKey(term)
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 42);
  if (base) return `ciyu-${base}`;
  let hash = 0;
  for (const ch of String(term || '')) hash = ((hash << 5) - hash + ch.codePointAt(0)) | 0;
  return `ciyu-w${Math.abs(hash).toString(36)}`;
}

function formatDerivativeBullet(rawItem) {
  const cleaned = String(rawItem || '').trim().replace(/^\*\*([^*]+)\*\*/u, '$1');
  const match = /^([A-Za-z][A-Za-z\s'-]*?)\s*(?:[—–-]{1,2}|[:：])\s*(.+)$/u.exec(cleaned);
  if (match) {
    return `  - **${markdownInline(match[1].trim())}** — ${markdownInline(match[2].trim())}`;
  }
  return `  - ${markdownInline(cleaned)}`;
}

function sanitizeMermaidMindmapText(raw) {
  return String(raw || '')
    .replace(/[\r\n]+/gu, ' ')
    .replace(/[()（）\[\]{}<>"'`#;]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function buildMindMapMermaidBlock(term, selectedNodes = []) {
  const nodes = Array.isArray(selectedNodes) ? selectedNodes : [];
  if (!nodes.length) return '';
  const rootLabel = sanitizeMermaidMindmapText(term) || 'word';
  const groupOrder = [
    ['syn', '近义辨析'],
    ['ant', '反义对照'],
    ['fam', '同源词族'],
    ['assoc', '形近联想'],
  ];
  const lines = ['```mermaid', 'mindmap', `  root((${rootLabel}))`];
  let added = 0;
  for (const [gid, label] of groupOrder) {
    const grpItems = nodes.filter(n => n && n.group === gid && n.word);
    if (!grpItems.length) continue;
    lines.push(`    ${label}`);
    for (const item of grpItems) {
      const w = sanitizeMermaidMindmapText(item.word);
      const cue = sanitizeMermaidMindmapText(item.cue);
      if (!w) continue;
      lines.push(`      ${cue ? `${w} · ${cue}` : w}`);
      added++;
    }
  }
  if (!added) return '';
  lines.push('```');
  return lines.join('\n');
}

function stripExistingMindmapMermaid(lines = []) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const t = String(lines[i] || '').trim();
    if (/^```mermaid\s*$/iu.test(t) && /^\s*mindmap\s*$/iu.test(String(lines[i + 1] || ''))) {
      let end = i + 2;
      while (end < lines.length && !/^```\s*$/u.test(String(lines[end] || '').trim())) end++;
      i = end;
      continue;
    }
    out.push(lines[i]);
  }
  return out;
}

function markdownEntry(entry, sourceLink = '', heading = 3, options = {}) {
  const archiveBlock = Boolean(options.archiveBlock);
  const blockIndex = typeof options.blockIndex === 'number' && options.blockIndex > 0
    ? Math.floor(options.blockIndex)
    : 0;
  const lines = [];
  if (archiveBlock) lines.push('---', '');
  const headingTitle = blockIndex > 0
    ? `${blockIndex}. ${markdownInline(entry.term)}`
    : markdownInline(entry.term);
  lines.push(`${'#'.repeat(heading)} ${headingTitle}`, '', markdownInline(entry.translation), '');
  const alwaysShow = archiveBlock ? new Set(['roots', 'derivatives']) : new Set();
  for (const [field, label] of Object.entries(FIELD_LABELS)) {
    if (field === 'term' || field === 'translation') continue;
    const value = entry[field];
    if (SUB_BULLET_FIELD_KEYS.has(field)) {
      const items = (Array.isArray(value) ? value : String(value || '').split(/\s*；\s*/u))
        .map(s => String(s || '').trim())
        .filter(Boolean);
      if (items.length > 0) {
        lines.push(`- **${label}**：`);
        for (const item of items) lines.push(formatDerivativeBullet(item));
      } else if (alwaysShow.has(field)) {
        lines.push(`- **${label}**：`);
      }
      continue;
    }
    const text = Array.isArray(value)
      ? value.map(markdownInline).filter(Boolean).join('；')
      : markdownInline(value || '');
    if (text || alwaysShow.has(field)) {
      lines.push(`- **${label}**：${text}`);
    }
  }
  if (sourceLink) lines.push(`- **来源笔记**：${sourceLink}`);
  if (entry.mindmapMermaid) lines.push('', entry.mindmapMermaid);
  if (archiveBlock) lines.push('', `^${wordBlockId(entry.term)}`);
  return lines.join('\n').trimEnd() + '\n';
}

function unescapeMarkdownInline(text) {
  return (text || '')
    .replace(/\\([\\*`_~\[\]{}#|^$!=:@])/gu, '$1')
    .replace(/&(lt|gt|amp);/gu, (_, entity) => ({ lt: '<', gt: '>', amp: '&' })[entity]);
}

function normalizeWordHeadingKey(text) {
  return unescapeMarkdownInline(text)
    .replace(/^\d+\.\s+/u, '')
    .replace(/\s+\^[A-Za-z0-9-]+$/u, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

function mergeDelimitedValues(existingRaw, incomingRaw) {
  const splitItems = raw =>
    (Array.isArray(raw) ? raw : String(raw || '').split(/\s*；\s*/u))
      .map(item => item.trim())
      .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const item of [...splitItems(existingRaw), ...splitItems(incomingRaw)]) {
    const key = normalizeWordHeadingKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.join('；');
}

function offsetToLineCh(text, offset) {
  const clamped = Math.max(0, Math.min(text.length, offset));
  const head = text.slice(0, clamped).split('\n');
  return { line: head.length - 1, ch: head[head.length - 1].length };
}

/**
 * 在已有 Markdown 文本中查找同一原词的词条区块（忽略代码块），若存在则归类合并释义、搭配、例句、词根词缀与派生词，避免重复插入同名标题。
 */
function mergeMarkdownWordEntry(content, entry, sourceLink = '', defaultHeading = 3, options = {}) {
  const targetKey = normalizeWordHeadingKey(markdownInline(entry.term));
  if (!targetKey || !content) return { matched: false };
  const archiveBlock = Boolean(options.archiveBlock);
  const replaceFields = new Set(options.replaceFields || []);

  const lineRecords = [];
  let cursor = 0;
  for (const rawLine of content.split('\n')) {
    const start = cursor;
    const end = cursor + rawLine.length;
    lineRecords.push({ raw: rawLine.replace(/\r$/u, ''), start, end });
    cursor = end + 1;
  }

  let fence = null;
  let matchIndex = -1;
  let matchHashes = '#'.repeat(defaultHeading);
  let headingText = markdownInline(entry.term);

  for (let i = 0; i < lineRecords.length; i++) {
    const trimmed = lineRecords[i].raw.trim();
    const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;

    const headingMatch = /^(#{2,6})\s+(.+)$/u.exec(trimmed);
    if (headingMatch && normalizeWordHeadingKey(headingMatch[2]) === targetKey) {
      matchIndex = i;
      matchHashes = headingMatch[1];
      headingText = headingMatch[2].trim();
      break;
    }
  }

  if (matchIndex < 0) return { matched: false };

  // 查找该词条小节的结束行（下一个任意级别 Markdown 标题或块分隔线 --- 之前，忽略代码块）
  fence = null;
  let endLineIndex = lineRecords.length - 1;
  for (let i = matchIndex + 1; i < lineRecords.length; i++) {
    const trimmed = lineRecords[i].raw.trim();
    const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    if (/^#{1,6}\s+/u.test(trimmed) || /^-{3,}$/u.test(trimmed)) {
      endLineIndex = i - 1;
      break;
    }
  }
  while (endLineIndex > matchIndex && !lineRecords[endLineIndex].raw.trim()) {
    endLineIndex--;
  }

  const blockStart = lineRecords[matchIndex].start;
  const blockEnd = lineRecords[endLineIndex].end;
  const headingLine = lineRecords[matchIndex].raw;

  const knownLabels = new Set([...Object.values(FIELD_LABELS), '来源笔记']);
  const existingFields = new Map();
  const meaningParts = [];
  const customLines = [];
  let existingBlockId = '';
  let lastMetaLabel = '';
  let inCustomFence = null;

  for (let i = matchIndex + 1; i <= endLineIndex; i++) {
    const raw = lineRecords[i].raw;
    const trimmed = raw.trim();
    const fenceMarker = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (fenceMarker) {
      if (!inCustomFence) inCustomFence = fenceMarker[1];
      else if (fenceMarker[1][0] === inCustomFence[0] && fenceMarker[1].length >= inCustomFence.length && !fenceMarker[2].trim()) inCustomFence = null;
      lastMetaLabel = '';
      customLines.push(raw);
      continue;
    }
    if (inCustomFence) {
      customLines.push(raw);
      continue;
    }
    if (!trimmed) {
      lastMetaLabel = '';
      continue;
    }
    const blockIdMatch = /^\^([A-Za-z0-9-]+)$/u.exec(trimmed);
    if (blockIdMatch) {
      existingBlockId = blockIdMatch[1];
      lastMetaLabel = '';
      continue;
    }
    const subBullet = /^\s{2,}-\s+(.+)$/u.exec(raw);
    if (subBullet && lastMetaLabel) {
      const cleanedSub = subBullet[1].trim().replace(/^\*\*([^*]+)\*\*/u, '$1');
      if (cleanedSub) {
        const prev = existingFields.get(lastMetaLabel);
        existingFields.set(lastMetaLabel, prev ? mergeDelimitedValues(prev, cleanedSub) : cleanedSub);
      }
      continue;
    }
    const meta = /^-\s+\*\*([^*]+)\*\*[:：]\s*(.*)$/u.exec(trimmed);
    if (meta && knownLabels.has(meta[1])) {
      lastMetaLabel = meta[1];
      const val = meta[2].trim();
      if (val) {
        const prev = existingFields.get(meta[1]);
        existingFields.set(meta[1], prev ? mergeDelimitedValues(prev, val) : val);
      } else if (!existingFields.has(meta[1])) {
        existingFields.set(meta[1], '');
      }
    } else if (!existingFields.size && customLines.length === 0 && !/^[-*>#`~]/u.test(trimmed)) {
      lastMetaLabel = '';
      meaningParts.push(trimmed);
    } else {
      lastMetaLabel = '';
      customLines.push(raw);
    }
  }

  const incomingTranslation = markdownInline(entry.translation || '');
  const mergedMeaning = incomingTranslation
    ? mergeDelimitedValues(meaningParts.join('；'), incomingTranslation)
    : meaningParts.join('；');

  for (const [field, label] of Object.entries(FIELD_LABELS)) {
    if (field === 'term' || field === 'translation') continue;
    const value = entry[field];
    const hasIncoming = value !== undefined;
    const incomingText = Array.isArray(value)
      ? value.map(markdownInline).filter(Boolean).join('；')
      : markdownInline(value || '');
    if (replaceFields.has(field) && hasIncoming) {
      existingFields.set(label, incomingText);
      continue;
    }
    if (!incomingText) continue;
    const prev = existingFields.get(label);
    if (!prev) {
      existingFields.set(label, incomingText);
    } else if (field === 'pronunciation') {
      continue;
    } else {
      existingFields.set(label, mergeDelimitedValues(prev, incomingText));
    }
  }

  if (sourceLink) {
    const prevLink = existingFields.get('来源笔记');
    existingFields.set('来源笔记', prevLink ? mergeDelimitedValues(prevLink, sourceLink) : sourceLink);
  }

  const rebuilt = [headingLine || `${matchHashes} ${markdownInline(entry.term)}`];
  if (mergedMeaning) rebuilt.push('', mergedMeaning);

  const alwaysShowLabels = archiveBlock ? new Set([FIELD_LABELS.roots, FIELD_LABELS.derivatives]) : new Set();
  const subBulletLabels = new Set([...SUB_BULLET_FIELD_KEYS].map(k => FIELD_LABELS[k]));
  const orderedLabels = [...Object.entries(FIELD_LABELS).filter(([k]) => k !== 'term' && k !== 'translation').map(([, l]) => l), '来源笔记'];
  const metaLines = [];
  for (const label of orderedLabels) {
    const val = existingFields.get(label);
    if (subBulletLabels.has(label)) {
      const items = String(val || '').split(/\s*；\s*/u).map(s => unescapeMarkdownInline(s).trim()).filter(Boolean);
      if (items.length > 0) {
        metaLines.push(`- **${label}**：`);
        for (const item of items) metaLines.push(formatDerivativeBullet(item));
      } else if (alwaysShowLabels.has(label) && (val !== undefined || archiveBlock)) {
        metaLines.push(`- **${label}**：`);
      }
      continue;
    }
    if (val || (alwaysShowLabels.has(label) && (val !== undefined || archiveBlock))) {
      metaLines.push(`- **${label}**：${val || ''}`);
    }
  }
  if (metaLines.length) rebuilt.push('', ...metaLines);
  const finalCustomLines = entry.mindmapMermaid
    ? [...stripExistingMindmapMermaid(customLines), ...(customLines.length ? [''] : []), ...entry.mindmapMermaid.split('\n')]
    : customLines;
  while (finalCustomLines.length && !String(finalCustomLines[0]).trim()) finalCustomLines.shift();
  if (finalCustomLines.length) rebuilt.push('', ...finalCustomLines);
  const finalBlockId = existingBlockId || (archiveBlock ? wordBlockId(entry.term) : '');
  if (finalBlockId) rebuilt.push('', `^${finalBlockId}`);

  const replacementBlock = rebuilt.join('\n').trimEnd();
  const existingBlock = content.slice(blockStart, blockEnd);
  const changed = replacementBlock !== existingBlock;
  const nextContent = changed
    ? content.slice(0, blockStart) + replacementBlock + content.slice(blockEnd)
    : content;

  return {
    matched: true,
    changed,
    content: nextContent,
    blockStart,
    blockEnd,
    replacementBlock,
    headingText,
    blockId: finalBlockId,
    line: matchIndex,
  };
}

/**
 * 从每日归档 Markdown 中删除指定词块（含前置 --- 分隔线与 ^ciyu-* 锚点），
 * 并自动重排后续所有带序号词块标题（## 1. / ## 2. / ## 3. ...）。
 */
function removeMarkdownArchiveBlock(content, term, blockId = '') {
  const targetKey = normalizeWordHeadingKey(markdownInline(term || ''));
  const targetBlockId = String(blockId || '').replace(/^\^/u, '').trim();
  if (!content || (!targetKey && !targetBlockId)) return { removed: false, content };

  const lines = content.split('\n').map(l => l.replace(/\r$/u, ''));
  const blocks = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const h = /^##\s+(.+)$/u.exec(trimmed);
    if (h) {
      blocks.push({ headingLine: i, rawHeading: h[1].trim(), endLine: lines.length - 1, blockId: '' });
    }
  }

  for (let b = 0; b < blocks.length; b++) {
    const start = blocks[b].headingLine;
    let end = b + 1 < blocks.length ? blocks[b + 1].headingLine - 1 : lines.length - 1;
    // 若下一个词块前有 --- 分隔线，把当前词块结尾收在 --- 之前
    let scanFence = null;
    for (let i = start + 1; i <= end; i++) {
      const trimmed = lines[i].trim();
      const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
      if (marker) {
        if (!scanFence) scanFence = marker[1];
        else if (marker[1][0] === scanFence[0] && marker[1].length >= scanFence.length && !marker[2].trim()) scanFence = null;
        continue;
      }
      if (scanFence) continue;
      if (/^#\s+/u.test(trimmed) || /^-{3,}$/u.test(trimmed)) {
        end = i - 1;
        break;
      }
      const idMatch = /^\^([A-Za-z0-9-]+)$/u.exec(trimmed);
      if (idMatch) blocks[b].blockId = idMatch[1];
    }
    blocks[b].endLine = end;
  }

  const targetIdx = blocks.findIndex(b => {
    if (targetBlockId && b.blockId === targetBlockId) return true;
    return targetKey && normalizeWordHeadingKey(b.rawHeading) === targetKey;
  });
  if (targetIdx < 0) return { removed: false, content };

  const victim = blocks[targetIdx];
  let cutStart = victim.headingLine;
  // 向上吞掉紧邻的空行与该词块前置的 --- 分隔线
  let probe = cutStart - 1;
  while (probe >= 0 && !lines[probe].trim()) probe--;
  if (probe >= 0 && /^-{3,}$/u.test(lines[probe].trim())) {
    cutStart = probe;
    while (cutStart > 0 && !lines[cutStart - 1].trim()) cutStart--;
  }
  let cutEnd = victim.endLine;
  while (cutEnd + 1 < lines.length && !lines[cutEnd + 1].trim()) cutEnd++;

  const remaining = [...lines.slice(0, cutStart), ...lines.slice(cutEnd + 1)];

  // 自动顺序重排剩余带序号的词块标题（## 1. xxx / ## 2. xxx）
  let seq = 0;
  let reFence = null;
  for (let i = 0; i < remaining.length; i++) {
    const trimmed = remaining[i].trim();
    const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (marker) {
      if (!reFence) reFence = marker[1];
      else if (marker[1][0] === reFence[0] && marker[1].length >= reFence.length && !marker[2].trim()) reFence = null;
      continue;
    }
    if (reFence) continue;
    const h = /^(##\s+)(\d+\.\s+)(.+)$/u.exec(remaining[i]);
    if (h) {
      seq += 1;
      remaining[i] = `${h[1]}${seq}. ${h[3]}`;
    }
  }

  const nextContent = remaining
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trimEnd() + '\n';

  return { removed: true, content: nextContent, remainingCount: seq };
}

function ankiTsv(cards) {
  const column = value => '"' + value.replaceAll('"', '""') + '"';
  const html = value => escapeHtml(value).replace(/\r?\n/g, '<br>');
  const rows = cards.map(card => {
    const details = [html(card.translation)];
    for (const [field, label] of Object.entries(FIELD_LABELS)) {
      if (field === 'term' || field === 'translation') continue;
      const value = card[field];
      if (!value?.length) continue;
      details.push(`<b>${label}</b>：${(Array.isArray(value) ? value : [value]).map(html).join('；')}`);
    }
    return [column(html(card.term)), column(details.join('<br>'))].join('\t');
  });
  return ['#separator:tab', '#html:true', '#columns:Front\tBack', ...rows, ''].join('\n');
}

function unescapeHtmlEntities(text) {
  return String(text || '')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/p>/giu, '\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/&(quot|amp|lt|gt|#39|nbsp);/giu, (_, ent) => {
      const map = { quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'", nbsp: ' ' };
      return map[ent.toLowerCase()] ?? '';
    });
}

function splitDelimitedRow(line, delimiter) {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function splitPhysicalRecords(rawText) {
  const rows = [];
  let cur = '';
  let inQuotes = false;
  const normalized = String(rawText || '').replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '"') {
      if (inQuotes && normalized[i + 1] === '"') {
        cur += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
        cur += ch;
      }
    } else if (ch === '\n' && !inQuotes) {
      rows.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur) rows.push(cur);
  return rows;
}

function parseAnkiBackDetails(rawBack) {
  const rawLines = String(rawBack || '')
    .replace(/<br\s*\/?>/giu, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const labelToField = Object.fromEntries(Object.entries(FIELD_LABELS).map(([k, v]) => [v, k]));
  const extra = {};
  const meaningLines = [];

  for (const line of rawLines) {
    const boldMeta = /^<b>([^<]+)<\/b>[:：]\s*(.+)$/iu.exec(line);
    const plain = unescapeHtmlEntities(boldMeta ? boldMeta[2] : line).trim();
    if (boldMeta && Object.hasOwn(labelToField, boldMeta[1].trim())) {
      const f = labelToField[boldMeta[1].trim()];
      extra[f] = LIST_FIELDS.has(f) ? plain.split(/\s*；\s*/u).filter(Boolean) : plain;
    } else if (plain) {
      meaningLines.push(plain);
    }
  }
  return {
    meaningZh: meaningLines.join('；'),
    ...extra,
  };
}

function parseSingleVocabLine(rawLine) {
  let line = rawLine.trim().replace(/^(?:\d+[.)、]\s*|\(\d+\)\s*|[-*•]\s+)/u, '').trim();
  if (!line) return [];

  // 若单行是用逗号或分号分隔的多个纯英文单词（如 sustainable, resilience, alleviate）
  if (!/[\p{Script=Han}\t]/u.test(line) && /[,;，；]/u.test(line)) {
    const parts = line.split(/[,;，；]+/u).map(s => s.trim()).filter(Boolean);
    if (parts.length > 1 && parts.every(p => /^[A-Za-z][A-Za-z0-9' -]{0,48}$/u.test(p))) {
      return parts.map(word => ({ word, phonetic: '', partOfSpeech: '', meaningZh: '' }));
    }
  }

  let phonetic = '';
  const phoMatch = line.match(/\s+(\/[^/\n]{1,40}\/|\[[^\]\n]{1,40}\])\s*/u);
  if (phoMatch) {
    phonetic = phoMatch[1];
    line = (line.slice(0, phoMatch.index) + ' ' + line.slice(phoMatch.index + phoMatch[0].length)).trim();
  }

  // 显式分隔符：Tab、破折号、竖线、冒号
  const sepMatch = /^(.*?)(?:\t+|\s+(?:—|–|--|\|)\s+|\s*[:：]\s+)(.+)$/u.exec(line);
  if (sepMatch && sepMatch[1].trim()) {
    const word = sepMatch[1].trim();
    let rest = sepMatch[2].trim();
    let partOfSpeech = '';
    const pos = /^([a-z]{1,6}\.)\s+(.+)$/iu.exec(rest);
    if (pos) {
      partOfSpeech = pos[1];
      rest = pos[2].trim();
    }
    return [{ word, phonetic, partOfSpeech, meaningZh: rest }];
  }

  // 英文词组后跟词性或中文释义（如 "resilience n. 韧性；恢复力" 或 "resilience 韧性"）
  const enZhMatch = /^([A-Za-z][A-Za-z0-9' -]{0,56}?)\s+((?:[a-z]{1,6}\.\s*)?[\p{Script=Han}].*)$/u.exec(line);
  if (enZhMatch) {
    const word = enZhMatch[1].trim();
    let rest = enZhMatch[2].trim();
    let partOfSpeech = '';
    const pos = /^([a-z]{1,6}\.)\s*(.+)$/iu.exec(rest);
    if (pos) {
      partOfSpeech = pos[1];
      rest = pos[2].trim();
    }
    return [{ word, phonetic, partOfSpeech, meaningZh: rest }];
  }

  // 纯英文单词或短语（留待离线词库自动补全）
  return [{ word: line, phonetic, partOfSpeech: '', meaningZh: '' }];
}

/**
 * 解析批量粘贴文本或 TXT / CSV / TSV / Anki 词表文件内容为标准待导入词条数组
 */
function parseVocabImportText(rawText, filename = '') {
  const records = splitPhysicalRecords(rawText);
  if (!records.length) return [];

  const isAnkiHeader = records.some(r => /^#(separator|html|columns):/iu.test(r.trim()));
  const ext = filename.toLowerCase();
  const nonComment = records.filter(r => r.trim() && !r.trim().startsWith('#'));
  if (!nonComment.length) return [];

  const tabLines = nonComment.filter(r => r.includes('\t')).length;
  const isTsv = isAnkiHeader || ext.endsWith('.tsv') || (tabLines >= Math.ceil(nonComment.length * 0.6) && tabLines >= 1);
  const isCsv = !isTsv && (ext.endsWith('.csv') || (nonComment.length >= 2 && nonComment.every(r => r.includes(',')) && /["\p{Script=Han}]/u.test(rawText)));

  if (isTsv || isCsv) {
    const delimiter = isTsv ? '\t' : ',';
    const parsedRows = nonComment.map(r => splitDelimitedRow(r, delimiter));
    let wordCol = 0;
    let meaningCol = 1;
    let phoneticCol = -1;
    let posCol = -1;
    let contextCol = -1;
    let startRow = 0;

    const firstLower = parsedRows[0].map(c => unescapeHtmlEntities(c).toLowerCase().trim());
    const headerKeywords = ['word', 'term', 'front', 'vocabulary', '单词', '原词', '生词', '英文'];
    if (firstLower.some(c => headerKeywords.includes(c))) {
      startRow = 1;
      wordCol = Math.max(0, firstLower.findIndex(c => headerKeywords.includes(c)));
      meaningCol = firstLower.findIndex(c => ['meaning', 'translation', 'back', 'definition', '释义', '中文', '中文释义', '翻译'].includes(c));
      if (meaningCol < 0) meaningCol = wordCol === 0 ? 1 : 0;
      phoneticCol = firstLower.findIndex(c => ['phonetic', 'pronunciation', '音标'].includes(c));
      posCol = firstLower.findIndex(c => ['pos', 'partofspeech', '词性'].includes(c));
      contextCol = firstLower.findIndex(c => ['context', 'sentence', 'example', '例句', '来源句'].includes(c));
    }

    const out = [];
    for (let i = startRow; i < parsedRows.length; i++) {
      const cols = parsedRows[i];
      const rawWord = unescapeHtmlEntities(cols[wordCol] || '').trim();
      if (!rawWord) continue;
      if (isAnkiHeader || /<br|<b>/iu.test(cols[meaningCol] || '')) {
        const details = parseAnkiBackDetails(cols[meaningCol] || '');
        out.push({
          word: rawWord,
          phonetic: details.pronunciation || (phoneticCol >= 0 ? unescapeHtmlEntities(cols[phoneticCol]) : ''),
          partOfSpeech: details.partOfSpeech || (posCol >= 0 ? unescapeHtmlEntities(cols[posCol]) : ''),
          meaningZh: details.meaningZh,
          sourceSentence: details.context || (contextCol >= 0 ? unescapeHtmlEntities(cols[contextCol]) : ''),
          derivatives: details.derivatives,
          phrases: details.phrases,
          roots: details.roots,
          examples: details.examples,
          forms: details.forms,
        });
      } else {
        out.push({
          word: rawWord,
          phonetic: phoneticCol >= 0 ? unescapeHtmlEntities(cols[phoneticCol] || '').trim() : '',
          partOfSpeech: posCol >= 0 ? unescapeHtmlEntities(cols[posCol] || '').trim() : '',
          meaningZh: meaningCol >= 0 ? unescapeHtmlEntities(cols[meaningCol] || '').trim() : '',
          sourceSentence: contextCol >= 0 ? unescapeHtmlEntities(cols[contextCol] || '').trim() : '',
        });
      }
    }
    return out;
  }

  const results = [];
  for (const line of nonComment) {
    results.push(...parseSingleVocabLine(line));
  }
  return results;
}

const NON_VOCAB_HEADING_RE = /^(?:Part\s+[IVX]+|Section\s+[A-Z]|Passage\s+\d+|Questions?\s+\d+|PDF\s*第\s*\d+\s*页|参考答案|听力材料|备选词|中文原文|写作参考|翻译参考|对应自查题目)/iu;

/**
 * 从库内 Markdown 笔记（每日归档、词屿笔记、真题阅读笔记）提取词条区块
 */
function extractMarkdownVocabEntries(content, filePath = '') {
  const lines = String(content || '').split(/\r?\n/u);
  const fields = Object.fromEntries(Object.entries(FIELD_LABELS).map(([field, label]) => [label, field]));
  let fence = null;
  let current = null;
  const rawCandidates = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;

    const h = /^(#{2,3})\s+(.+)$/u.exec(trimmed);
    if (h) {
      const term = unescapeMarkdownInline(h[2]).replace(/^\d+\.\s+/u, '').replace(/\s+\^[A-Za-z0-9-]+$/u, '').trim();
      if (
        term &&
        term.length <= 120 &&
        /[A-Za-z]/u.test(term) &&
        !NON_VOCAB_HEADING_RE.test(term) &&
        !term.includes('·')
      ) {
        current = { term, meaningZh: '', details: {}, hasMeta: false };
        rawCandidates.push(current);
      } else {
        current = null;
      }
      continue;
    }
    if (/^#\s+/u.test(trimmed) || /^#{4,6}\s+/u.test(trimmed)) {
      current = null;
      continue;
    }
    if (!current || !trimmed) continue;

    const subBullet = /^\s{2,}-\s+(.+)$/u.exec(lines[i]);
    if (subBullet && current.lastListField) {
      const val = unescapeMarkdownInline(subBullet[1].trim().replace(/^\*\*([^*]+)\*\*/u, '$1'));
      if (val) {
        current.details[current.lastListField] = [...(current.details[current.lastListField] || []), val];
        current.hasMeta = true;
      }
      continue;
    }
    const meta = /^-\s+\*\*([^*]+)\*\*[:：]\s*(.*)$/u.exec(trimmed);
    if (meta && Object.hasOwn(fields, meta[1])) {
      const f = fields[meta[1]];
      const val = unescapeMarkdownInline(meta[2]).trim();
      current.lastListField = LIST_FIELDS.has(f) ? f : '';
      if (val) {
        current.details[f] = LIST_FIELDS.has(f) ? val.split(/\s*；\s*/u).filter(Boolean) : val;
        current.hasMeta = true;
      }
    } else if (!current.meaningZh && !/^[-*>#|]/u.test(trimmed) && trimmed.length <= 300) {
      current.lastListField = '';
      current.meaningZh = unescapeMarkdownInline(trimmed);
    } else {
      current.lastListField = '';
    }
  }

  const isDedicatedVocabNote =
    filePath.includes('每日词汇/') || filePath.startsWith('词屿/笔记/');

  return rawCandidates
    .filter(item => item.meaningZh && (isDedicatedVocabNote || item.hasMeta))
    .map(item => entryFields({
      ...item.details,
      term: item.term,
      translation: item.meaningZh,
    }));
}
