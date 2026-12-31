const FIELD_LABELS = {
  term: '原词', translation: '中文释义', pronunciation: '音标', partOfSpeech: '词性',
  countability: '可数性',
  otherMeanings: '其他常用义', derivatives: '派生词', synonyms: '近义辨析', antonyms: '反义对照',
  associations: '形近·联想', phrases: '常用搭配',
  roots: '词根词缀', examples: '双语例句', forms: '词形变化', context: '来源句', note: '个人备注',
};

// 轻量诊断环形日志缓冲区（替代高风险静默空 catch，最多保留最近 40 条，零运行时污染）
const CIYU_DIAG_RING = [];
function ciyuDiagLog(scope, error) {
  const message = error instanceof Error ? error.message : String(error || 'unknown error');
  CIYU_DIAG_RING.push({
    ts: new Date().toISOString(),
    scope: String(scope || 'general'),
    message: message.slice(0, 240),
  });
  if (CIYU_DIAG_RING.length > 40) CIYU_DIAG_RING.shift();
  try {
    if (typeof globalThis !== 'undefined') globalThis.__ciyuDiagnostics = CIYU_DIAG_RING;
  } catch { /* ignore readonly globalThis */ }
}
function getCiyuDiagnostics() {
  return [...CIYU_DIAG_RING];
}

/**
 * 跨 Realm（Obsidian 独立 Popout 窗口）安全的 DOM Node 判定，避免 instanceof Node 跨窗失效
 * @param {unknown} value
 * @returns {value is Node}
 */
function isDomNode(value) {
  return Boolean(value && typeof value === 'object' && typeof (/** @type {any} */ (value)).nodeType === 'number');
}

/**
 * 跨 Realm（Obsidian 独立 Popout 窗口）安全的 DOM Element / HTMLElement 判定
 * @param {unknown} value
 * @returns {value is HTMLElement}
 */
function isDomElement(value) {
  return Boolean(value && typeof value === 'object' && (/** @type {any} */ (value)).nodeType === 1);
}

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
  } catch { /* browser/mobile fallback without node crypto */ }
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
  speechEngine: 'human', speechAccent: 'us', autoSpeakOnLookup: false,
  reviewScheduler: 'fsrs',
  fsrsDesiredRetention: 0.9,
  examTargetDate: '',
  wordWiseLevel: 'off',
  wordWiseKnownWords: [],
  desktopAltHoverPeek: true,
  pretestBlurVocabGloss: false,
  autoWideExam: false,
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
  allowPublicFallbackTranslate: false,
  sidebarWidthPx: 0,
  githubRepo: 'yannie2025/ciyu-study',
  autoCheckUpdates: true,
  archiveAutoAddVocab: true,
  dailyGoalWords: 10,
  showStatusBarReminder: true,
  hideExamTab: false,
  tactileSoundEnabled: true,
  onboardingDone: false,
  useContext: true, reduceTransparency: false, liquidGlass: true, glassOpacity: 68, reducedMotion: false, edgeRefraction: true, englishSerif: true,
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

function formatPhoneticDisplay(raw) {
  const text = clean(String(raw ?? ''), 120);
  if (!text) return '';
  if (/^\/.*\/$/u.test(text)) {
    const inner = text.replace(/^\/+|\/+$/gu, '').trim();
    return inner ? `/${inner}/` : '';
  }
  if (/^\[.*\]$/u.test(text) || /\/[^/]+\//u.test(text) || /\[[^\]]+\]/u.test(text)) {
    return text;
  }
  const inner = text.replace(/^\/+|\/+$/gu, '').trim();
  return inner ? `/${inner}/` : '';
}

function extractJsonObject(raw) {
  const text = String(raw ?? '').trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/giu, '').trim();
  if (!text) return null;
  try {
    const direct = JSON.parse(text);
    if (direct && typeof direct === 'object') return direct;
  } catch {}
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const sliced = JSON.parse(text.slice(start, end + 1));
      if (sliced && typeof sliced === 'object') return sliced;
    } catch {}
  }
  return null;
}

function isPlainJsonObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function validateCountabilityRulesPayload(data) {
  return isPlainJsonObject(data)
    && isPlainJsonObject(data.curated) && Object.keys(data.curated).length > 0
    && isPlainJsonObject(data.uncountable) && Object.keys(data.uncountable).length > 0
    && isPlainJsonObject(data.exactPlurals) && Object.keys(data.exactPlurals).length > 0;
}

function validateRootsCorePayload(data) {
  return isPlainJsonObject(data)
    && isPlainJsonObject(data.specials)
    && Array.isArray(data.roots) && data.roots.length > 0
    && data.roots.some(r => isPlainJsonObject(r) && typeof r.id === 'string' && r.id.trim().length > 0);
}

function validateCetTimingsPayload(data) {
  return isPlainJsonObject(data)
    && isPlainJsonObject(data.sentenceTimings) && Object.keys(data.sentenceTimings).length > 0
    && isPlainJsonObject(data.questionTimings) && Object.keys(data.questionTimings).length > 0;
}

function validateCetOverridesPayload(data) {
  return isPlainJsonObject(data)
    && isPlainJsonObject(data.referenceFallbacks) && Object.keys(data.referenceFallbacks).length > 0
    && isPlainJsonObject(data.bankedClozeOverrides)
    && isPlainJsonObject(data.matchingOverrides)
    && isPlainJsonObject(data.carefulOverrides)
    && isPlainJsonObject(data.carefulPassageOverrides);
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

function normalizePhoneticTips(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const chunk = clean(String(item.chunk || ''), 64);
    const tip = clean(String(item.tip || ''), 90);
    if (!chunk || !tip) continue;
    const key = chunk.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const ipa = clean(String(item.ipa || ''), 48) || undefined;
    const type = clean(String(item.type || ''), 24) || undefined;
    out.push({ chunk, ...(ipa ? { ipa } : {}), ...(type ? { type } : {}), tip });
    if (out.length >= 6) break;
  }
  return out;
}

function normalizeSoundCardMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const misheard = clean(String(raw.misheard || ''), 160) || undefined;
  const causes = Array.isArray(raw.causes)
    ? [...new Set(raw.causes.map(c => clean(String(c || ''), 24)).filter(Boolean))].slice(0, 4)
    : [];
  const phoneticTips = normalizePhoneticTips(raw.phoneticTips);
  const sentenceId = clean(String(raw.sentenceId || ''), 96) || undefined;
  if (!misheard && !causes.length && !phoneticTips.length && !sentenceId && raw.enabled !== true) {
    return null;
  }
  return {
    ...(misheard ? { misheard } : {}),
    ...(causes.length ? { causes } : {}),
    ...(phoneticTips.length ? { phoneticTips } : {}),
    ...(sentenceId ? { sentenceId } : {}),
  };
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
  const soundCard = normalizeSoundCardMeta(raw.soundCard);
  if (soundCard) result.soundCard = soundCard;
  if (typeof raw.examSourceLabel === 'string' && raw.examSourceLabel.trim()) {
    result.examSourceLabel = clean(raw.examSourceLabel, 80);
  }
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
  if (typeof settings.autoWideExam !== 'boolean') settings.autoWideExam = false;
  if (typeof settings.miniPeekBar !== 'boolean') settings.miniPeekBar = true;
  if (typeof settings.hideExamTab !== 'boolean') settings.hideExamTab = false;
  if (typeof settings.tactileSoundEnabled !== 'boolean') settings.tactileSoundEnabled = true;
  settings.allowPublicFallbackTranslate = data.settings?.allowPublicFallbackTranslate === true;
  return {
    ...data,
    version: 1,
    settings,
    cards: Array.isArray(data.cards) ? data.cards : [],
    mistakes: Array.isArray(data.mistakes) ? data.mistakes : [],
    questionTranslations: data.questionTranslations && typeof data.questionTranslations === 'object'
      ? { ...data.questionTranslations }
      : {},
  };
}

function parseSyncTimestampMs(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) return num;
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function canonicalStableValue(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(canonicalStableValue);
  const out = {};
  for (const k of Object.keys(val).sort()) {
    if (val[k] !== undefined) out[k] = canonicalStableValue(val[k]);
  }
  return out;
}

function canonicalStableString(val) {
  return JSON.stringify(canonicalStableValue(val));
}

function computeDataQuickSig(raw) {
  if (!raw || typeof raw !== 'object') return 'empty';
  let h = 0x811c9dc5;
  const feedStr = s => {
    const str = String(s ?? '');
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193);
  };
  const feedVal = v => {
    if (v === null) { feedStr('null'); return; }
    if (v === undefined) { feedStr('undef'); return; }
    const t = typeof v;
    if (t !== 'object') { feedStr(`${t}:${v}`); return; }
    if (Array.isArray(v)) {
      feedStr(`[${v.length}`);
      for (let i = 0; i < v.length; i++) feedVal(v[i]);
      feedStr(']');
      return;
    }
    const keys = Object.keys(v).sort();
    feedStr(`{${keys.length}`);
    for (const k of keys) {
      if (v[k] === undefined) continue;
      feedStr(k);
      feedVal(v[k]);
    }
    feedStr('}');
  };
  const cards = Array.isArray(raw.cards) ? raw.cards : [];
  const mistakes = Array.isArray(raw.mistakes) ? raw.mistakes : [];
  const qt = raw.questionTranslations && typeof raw.questionTranslations === 'object' ? raw.questionTranslations : {};
  const qtKeys = Object.keys(qt).sort();
  feedVal(raw);
  return `${cards.length}:${mistakes.length}:${qtKeys.length}:${(h >>> 0).toString(36)}`;
}

function reviewLog(card) {
  return Array.isArray(card?.reviews) ? card.reviews : [];
}

function cardLastReviewAt(card) {
  let latest = parseSyncTimestampMs(card?.fsrs?.lastReview);
  for (const r of reviewLog(card)) {
    const at = parseSyncTimestampMs(r?.at);
    if (at > latest) latest = at;
  }
  latest = Math.max(latest, parseSyncTimestampMs(card?.lastReviewedAt));
  return latest;
}

function cardProgressRank(card) {
  if (!card || typeof card !== 'object') return { ts: 0, reps: 0 };
  const ts = Math.max(
    parseSyncTimestampMs(card.updated),
    cardLastReviewAt(card),
    parseSyncTimestampMs(card.created),
    parseSyncTimestampMs(card.updatedAt),
    parseSyncTimestampMs(card.createdAt)
  );
  const reps = Math.max(
    Array.isArray(card.reviews) ? card.reviews.length : 0,
    Number(card.fsrs?.reps) || 0,
    Number(card.repetitions) || 0,
    Number(card.reviewCount) || 0
  );
  return { ts, reps };
}

function mergeConflictTextField(newerVal, olderVal) {
  const a = String(newerVal ?? '').trim();
  const b = String(olderVal ?? '').trim();
  if (!a) return b;
  if (!b || a === b) return a;
  if (a.includes(b)) return a;
  if (b.includes(a)) return b;
  return `${a}\n[冲突保留] ${b}`;
}

function unionUniqueItems(primaryArr, secondaryArr, maxLen = 64) {
  const out = [];
  const seen = new Set();
  for (const item of [...(Array.isArray(primaryArr) ? primaryArr : []), ...(Array.isArray(secondaryArr) ? secondaryArr : [])]) {
    const key = typeof item === 'string' ? item.trim() : canonicalStableString(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(structuredClone(item));
    if (out.length >= maxLen) break;
  }
  return out;
}

function mergeTwoCards(localCard, diskCard, baseCard = null) {
  const SCHEDULE_KEYS = new Set(['due', 'step', 'fsrs', 'reviews', 'dueDate', 'repetitions', 'reviewCount', 'lastReviewedAt']);
  const MERGE_TEXT_KEYS = new Set(['translation', 'note', 'context']);
  const MERGE_ARRAY_KEYS = new Set(['examples', 'forms', 'derivatives', 'phrases', 'roots', 'collocations', 'encounters']);

  const lr = cardProgressRank(localCard);
  const dr = cardProgressRank(diskCard);
  const localContentTs = Math.max(parseSyncTimestampMs(localCard.updated), parseSyncTimestampMs(localCard.updatedAt), parseSyncTimestampMs(localCard.created), parseSyncTimestampMs(localCard.createdAt));
  const diskContentTs = Math.max(parseSyncTimestampMs(diskCard.updated), parseSyncTimestampMs(diskCard.updatedAt), parseSyncTimestampMs(diskCard.created), parseSyncTimestampMs(diskCard.createdAt));
  const diskContentNewer = diskContentTs > localContentTs;

  const baseObj = baseCard && typeof baseCard === 'object' ? baseCard : null;
  const merged = structuredClone(diskContentNewer ? diskCard : localCard);

  // 1. Content & unknown fields: 3-way per-field merge against baseCard
  const allKeys = new Set([
    ...Object.keys(baseObj || {}),
    ...Object.keys(localCard || {}),
    ...Object.keys(diskCard || {}),
  ]);
  for (const key of allKeys) {
    if (SCHEDULE_KEYS.has(key) || key === 'id' || key === 'created' || key === 'updated' || key === 'updatedAt') continue;
    const lv = localCard[key];
    const dv = diskCard[key];
    const bv = baseObj ? baseObj[key] : undefined;
    const ls = canonicalStableString(lv);
    const ds = canonicalStableString(dv);
    if (ls === ds) {
      if (lv !== undefined) merged[key] = structuredClone(lv);
      else delete merged[key];
      continue;
    }
    if (baseObj) {
      const bs = canonicalStableString(bv);
      const lChanged = ls !== bs;
      const dChanged = ds !== bs;
      if (lChanged && !dChanged) {
        if (lv !== undefined) merged[key] = structuredClone(lv);
        else delete merged[key];
        continue;
      }
      if (dChanged && !lChanged) {
        if (dv !== undefined) merged[key] = structuredClone(dv);
        else delete merged[key];
        continue;
      }
    }
    // Both sides changed (or no baseCard): resolve without silent data loss
    if (MERGE_TEXT_KEYS.has(key)) {
      const primary = diskContentNewer ? dv : lv;
      const secondary = diskContentNewer ? lv : dv;
      merged[key] = mergeConflictTextField(primary, secondary);
    } else if (MERGE_ARRAY_KEYS.has(key)) {
      const primary = diskContentNewer ? dv : lv;
      const secondary = diskContentNewer ? lv : dv;
      merged[key] = unionUniqueItems(primary, secondary, key === 'encounters' ? 12 : 64);
    } else if (key === 'audioClip') {
      merged[key] = structuredClone(diskContentNewer ? (dv || lv) : (lv || dv));
    } else if (key === 'soundCard') {
      const pri = diskContentNewer ? (dv || lv) : (lv || dv);
      const sec = diskContentNewer ? (lv || dv) : (dv || lv);
      const combined = normalizeSoundCardMeta({
        sentenceId: pri?.sentenceId || sec?.sentenceId,
        misheard: pri?.misheard || sec?.misheard,
        causes: [...(pri?.causes || []), ...(sec?.causes || [])],
        phoneticTips: (pri?.phoneticTips?.length ? pri.phoneticTips : sec?.phoneticTips) || [],
      });
      if (combined) merged[key] = combined;
    } else {
      const chosen = diskContentNewer ? (dv !== undefined ? dv : lv) : (lv !== undefined ? lv : dv);
      if (chosen !== undefined) merged[key] = structuredClone(chosen);
    }
  }

  // 2. Schedule & review history domain: merged independently from content edits
  const pickScheduleChanged = side => {
    if (!baseObj) return true;
    for (const k of SCHEDULE_KEYS) {
      if (canonicalStableString(side[k]) !== canonicalStableString(baseObj[k])) return true;
    }
    return false;
  };
  const lSchedChanged = pickScheduleChanged(localCard);
  const dSchedChanged = pickScheduleChanged(diskCard);
  let schedWinner = localCard;
  if (dSchedChanged && !lSchedChanged) {
    schedWinner = diskCard;
  } else if (lSchedChanged && !dSchedChanged) {
    schedWinner = localCard;
  } else {
    const lRevAt = cardLastReviewAt(localCard);
    const dRevAt = cardLastReviewAt(diskCard);
    if (dRevAt > lRevAt || (dRevAt === lRevAt && dr.reps > lr.reps) || (dRevAt === lRevAt && dr.reps === lr.reps && dr.ts > lr.ts)) {
      schedWinner = diskCard;
    } else {
      schedWinner = localCard;
    }
  }
  for (const k of SCHEDULE_KEYS) {
    if (k === 'reviews') continue;
    if (schedWinner[k] !== undefined) merged[k] = structuredClone(schedWinner[k]);
    else if (localCard[k] === undefined && diskCard[k] === undefined) delete merged[k];
  }
  // Union review logs chronologically without duplicates
  const revA = Array.isArray(localCard.reviews) ? localCard.reviews : [];
  const revB = Array.isArray(diskCard.reviews) ? diskCard.reviews : [];
  if (revA.length || revB.length || Array.isArray(merged.reviews)) {
    const revSeen = new Set();
    const revOut = [];
    for (const r of [...revA, ...revB]) {
      if (!r || typeof r !== 'object') continue;
      const rk = `${r.at ?? ''}|${r.grade ?? ''}|${r.due ?? ''}`;
      if (revSeen.has(rk)) continue;
      revSeen.add(rk);
      revOut.push(structuredClone(r));
    }
    revOut.sort((a, b) => parseSyncTimestampMs(a.at) - parseSyncTimestampMs(b.at));
    merged.reviews = revOut;
  }

  // 3. Preserve earliest created & latest updated timestamps
  const cA = parseSyncTimestampMs(localCard.created);
  const cB = parseSyncTimestampMs(diskCard.created);
  if (cA || cB) merged.created = (cA && cB) ? Math.min(cA, cB) : (cA || cB);
  const uA = parseSyncTimestampMs(localCard.updated);
  const uB = parseSyncTimestampMs(diskCard.updated);
  if (uA || uB) merged.updated = Math.max(uA, uB);
  if (localCard.updatedAt || diskCard.updatedAt) {
    const ua = parseSyncTimestampMs(localCard.updatedAt);
    const ub = parseSyncTimestampMs(diskCard.updatedAt);
    merged.updatedAt = ub > ua ? diskCard.updatedAt : (localCard.updatedAt || diskCard.updatedAt);
  }

  return merged;
}

function mergeTwoMistakes(localM, diskM, baseM = null) {
  const lTs = Math.max(parseSyncTimestampMs(localM.updated), parseSyncTimestampMs(localM.updatedAt), parseSyncTimestampMs(localM.createdAt));
  const dTs = Math.max(parseSyncTimestampMs(diskM.updated), parseSyncTimestampMs(diskM.updatedAt), parseSyncTimestampMs(diskM.createdAt));
  const diskNewer = dTs > lTs;
  const baseObj = baseM && typeof baseM === 'object' ? baseM : null;
  const merged = structuredClone(diskNewer ? diskM : localM);

  const allKeys = new Set([
    ...Object.keys(baseObj || {}),
    ...Object.keys(localM || {}),
    ...Object.keys(diskM || {}),
  ]);
  for (const key of allKeys) {
    if (key === 'id') continue;
    const lv = localM[key];
    const dv = diskM[key];
    const bv = baseObj ? baseObj[key] : undefined;
    const ls = canonicalStableString(lv);
    const ds = canonicalStableString(dv);
    if (ls === ds) {
      if (lv !== undefined) merged[key] = structuredClone(lv);
      else delete merged[key];
      continue;
    }
    if (baseObj) {
      const bs = canonicalStableString(bv);
      const lChanged = ls !== bs;
      const dChanged = ds !== bs;
      if (lChanged && !dChanged) {
        if (lv !== undefined) merged[key] = structuredClone(lv);
        else delete merged[key];
        continue;
      }
      if (dChanged && !lChanged) {
        if (dv !== undefined) merged[key] = structuredClone(dv);
        else delete merged[key];
        continue;
      }
    }
    // Both sides changed (or no baseM)
    if (key === 'note') {
      merged.note = mergeConflictTextField(diskNewer ? dv : lv, diskNewer ? lv : dv);
    } else if (key === 'causeTags') {
      merged.causeTags = unionUniqueItems(diskNewer ? dv : lv, diskNewer ? lv : dv, 12);
    } else if (key === 'wrongCount') {
      if (typeof lv === 'number' || typeof dv === 'number') {
        merged.wrongCount = Math.max(Number(lv) || 0, Number(dv) || 0);
      }
    } else if (key === 'retestStep' || key === 'retestStreak' || key === 'retestDue') {
      merged[key] = Math.max(Number(lv) || 0, Number(dv) || 0);
    } else {
      const chosen = diskNewer ? (dv !== undefined ? dv : lv) : (lv !== undefined ? lv : dv);
      if (chosen !== undefined) merged[key] = structuredClone(chosen);
    }
  }
  return merged;
}

/**
 * 方案 2：Mac + iPad 多端 iCloud data.json 三方字段级智能冲突合并
 * - 保留两端各自新增的生词与错题
 * - 尊重单端明确删除（基线存在、一端删除、对端未改）；编辑与删除冲突优先保留编辑方
 * - 同一词条内容域与 FSRS 调度域分域合并，合并复习历史，双端同字段文本冲突无损保留双方内容
 * - 错题与设置项逐字段对比基线，保留两端各自改过的不同字段与未知字段
 */
function mergePersistedData(baseData, localDraft, diskData) {
  const base = initialData(baseData || {});
  const local = initialData(localDraft || {});
  const disk = initialData(diskData || {});

  // 1. Settings 3-way merge
  const mergedSettings = { ...disk.settings };
  const allSettingKeys = new Set([
    ...Object.keys(base.settings || {}),
    ...Object.keys(local.settings || {}),
    ...Object.keys(disk.settings || {}),
  ]);
  for (const key of allSettingKeys) {
    const baseStr = canonicalStableString(base.settings?.[key]);
    const localStr = canonicalStableString(local.settings?.[key]);
    const diskStr = canonicalStableString(disk.settings?.[key]);
    if (localStr !== baseStr) {
      mergedSettings[key] = structuredClone(local.settings[key]);
    } else if (diskStr !== baseStr) {
      mergedSettings[key] = structuredClone(disk.settings[key]);
    }
  }

  // 2. Cards 3-way merge by id (with duplicate term/translation dedup for concurrent adds)
  const baseCards = new Map(base.cards.map(c => [c.id, c]));
  const localCards = new Map(local.cards.map(c => [c.id, c]));
  const diskCards = new Map(disk.cards.map(c => [c.id, c]));
  const mergedCardList = [];
  const seenCardIds = new Set();
  const seenDupKeys = new Map();

  const pushMergedCard = card => {
    if (!card || !card.id || seenCardIds.has(card.id)) return;
    const dk = duplicateKey(card);
    if (seenDupKeys.has(dk)) {
      const idx = seenDupKeys.get(dk);
      mergedCardList[idx] = mergeTwoCards(mergedCardList[idx], card, baseCards.get(card.id) || null);
      seenCardIds.add(card.id);
      return;
    }
    seenDupKeys.set(dk, mergedCardList.length);
    seenCardIds.add(card.id);
    mergedCardList.push(structuredClone(card));
  };

  for (const lc of local.cards) {
    const dc = diskCards.get(lc.id);
    const bc = baseCards.get(lc.id);
    if (dc) {
      const lChanged = !bc || canonicalStableString(lc) !== canonicalStableString(bc);
      const dChanged = !bc || canonicalStableString(dc) !== canonicalStableString(bc);
      if (lChanged && dChanged) pushMergedCard(mergeTwoCards(lc, dc, bc || null));
      else if (dChanged) pushMergedCard(dc);
      else pushMergedCard(lc);
    } else if (bc) {
      // Existed in base, removed on disk: keep only if modified locally
      if (canonicalStableString(lc) !== canonicalStableString(bc)) pushMergedCard(lc);
    } else {
      pushMergedCard(lc);
    }
  }
  for (const dc of disk.cards) {
    if (seenCardIds.has(dc.id) || localCards.has(dc.id)) continue;
    const bc = baseCards.get(dc.id);
    if (bc) {
      // Existed in base, deleted locally: honor deletion unless modified on disk
      if (canonicalStableString(dc) !== canonicalStableString(bc)) pushMergedCard(dc);
    } else {
      // Newly added on other device
      pushMergedCard(dc);
    }
  }

  // 3. Mistakes 3-way merge by id
  const baseMistakes = new Map(base.mistakes.map(m => [m.id, m]));
  const localMistakes = new Map(local.mistakes.map(m => [m.id, m]));
  const diskMistakes = new Map(disk.mistakes.map(m => [m.id, m]));
  const mergedMistakes = [];
  const seenMistakeIds = new Set();

  for (const lm of local.mistakes) {
    const dm = diskMistakes.get(lm.id);
    const bm = baseMistakes.get(lm.id);
    if (dm) {
      const lChanged = !bm || canonicalStableString(lm) !== canonicalStableString(bm);
      const dChanged = !bm || canonicalStableString(dm) !== canonicalStableString(bm);
      if (lChanged && dChanged) mergedMistakes.push(mergeTwoMistakes(lm, dm, bm || null));
      else if (dChanged) mergedMistakes.push(structuredClone(dm));
      else mergedMistakes.push(structuredClone(lm));
      seenMistakeIds.add(lm.id);
    } else if (!bm || canonicalStableString(lm) !== canonicalStableString(bm)) {
      mergedMistakes.push(structuredClone(lm));
      seenMistakeIds.add(lm.id);
    }
  }
  for (const dm of disk.mistakes) {
    if (seenMistakeIds.has(dm.id) || localMistakes.has(dm.id)) continue;
    const bm = baseMistakes.get(dm.id);
    if (!bm || canonicalStableString(dm) !== canonicalStableString(bm)) {
      mergedMistakes.push(structuredClone(dm));
      seenMistakeIds.add(dm.id);
    }
  }

  // 4. Question translations union (3-way preserving remote edits)
  const mergedQt = { ...(disk.questionTranslations || {}) };
  const allQtKeys = new Set([
    ...Object.keys(base.questionTranslations || {}),
    ...Object.keys(local.questionTranslations || {}),
    ...Object.keys(disk.questionTranslations || {}),
  ]);
  for (const k of allQtKeys) {
    const bStr = canonicalStableString(base.questionTranslations?.[k]);
    const lStr = canonicalStableString(local.questionTranslations?.[k]);
    const dStr = canonicalStableString(disk.questionTranslations?.[k]);
    if (lStr !== bStr) {
      if (local.questionTranslations?.[k] !== undefined) mergedQt[k] = structuredClone(local.questionTranslations[k]);
      else delete mergedQt[k];
    } else if (dStr !== bStr) {
      if (disk.questionTranslations?.[k] !== undefined) mergedQt[k] = structuredClone(disk.questionTranslations[k]);
      else delete mergedQt[k];
    }
  }

  return initialData({
    ...disk,
    ...local,
    version: 1,
    settings: mergedSettings,
    cards: mergedCardList,
    mistakes: mergedMistakes,
    questionTranslations: mergedQt,
  });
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

const FSRS_DEFAULT_FACTOR = fsrsFactor();

function fsrsForgettingCurve(elapsedDays, stability, w = FSRS6_DEFAULT_WEIGHTS) {
  if (!Number.isFinite(stability) || stability <= 0) return 0;
  const t = Math.max(0, Number(elapsedDays) || 0);
  const decay = w[20];
  const factor = w === FSRS6_DEFAULT_WEIGHTS ? FSRS_DEFAULT_FACTOR : fsrsFactor(w);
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
  const reviews = reviewLog(card);
  const step = Number(card?.step ?? -1);
  if (reviews.length === 0 && step < 0) return null;
  const clampedStep = Math.max(0, Math.min(REVIEW_DAYS.length - 1, step >= 0 ? step : 0));
  const lastAt = parseSyncTimestampMs(reviews.length > 0 ? reviews[reviews.length - 1]?.at : card?.created);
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
      reviews: [...reviewLog(card), { at: now, grade, due }],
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
    reviews: [...reviewLog(card), { at: now, grade, due }],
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
  const scored = new Array(dueCards.length);
  const isFiniteNumber = Number.isFinite;
  const fromCharCode = String.fromCharCode;
  for (let idx = 0; idx < dueCards.length; idx++) {
    const card = dueCards[idx];
    const ex = card?.fsrs;
    const state = ex && isFiniteNumber(ex.stability) && isFiniteNumber(ex.difficulty)
      ? ex : migrateLegacyFsrsState(card);
    let r = 0.62;
    if (state) {
      const lastRev = isFiniteNumber(state.lastReview) ? state.lastReview : 0;
      const elapsedDays = lastRev > 0 ? (now - lastRev) / 86_400_000 : 0;
      // 默认遗忘曲线已将负天数视为 0，返回值在 0 到 1 之间。
      r = fsrsForgettingCurve(elapsedDays, Math.max(0.1, state.stability));
    }
    const src = card?.source ? String(card.source).toLowerCase() : '';
    const rawTerm = card?.term ? String(card.term) : '';
    let stem = '';
    for (let k = 0; k < rawTerm.length && stem.length < 4; k++) {
      let cc = rawTerm.charCodeAt(k);
      if (cc >= 65 && cc <= 90) cc += 32;
      if (cc >= 97 && cc <= 122) stem += fromCharCode(cc);
    }
    scored[idx] = { card, r, src, stem };
  }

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

  // 中段贪心交错（NEW-291-08）：常规分布走双向链表 O(1) 摘除 + 单调下界早停；
  // 一旦命中极端长前缀扫描（pos > 64），惰性切换至零分配 Int32Array 线段树 O(log N) 跳转，
  // 兼顾常规分布极致速度与极端分布 O(N log N) 上界，且与全量扫描 100% 数学逐位等价。
  const n = scored.length;
  const middle = [];
  if (n > 0) {
    const prevLink = new Int32Array(n);
    const nextLink = new Int32Array(n);
    const srcCounts = new Map();
    const stemCounts = new Map();
    for (let i = 0; i < n; i++) {
      prevLink[i] = i - 1;
      nextLink[i] = i + 1 < n ? i + 1 : -1;
      const item = scored[i];
      if (item.src) srcCounts.set(item.src, (srcCounts.get(item.src) || 0) + 1);
      if (item.stem.length >= 4) stemCounts.set(item.stem, (stemCounts.get(item.stem) || 0) + 1);
    }
    let head = 0;
    let remaining = n;
    let prev = warmup;
    let switchToSegTree = false;

    while (remaining > 0) {
      let minBase = 0;
      if (prev.src && srcCounts.get(prev.src) === remaining) minBase += 2;
      if (prev.stem.length >= 4 && stemCounts.get(prev.stem) === remaining) minBase += 3;
      let bestNode = head;
      let bestPenalty = Infinity;
      let pos = 0;
      for (let u = head; u !== -1; u = nextLink[u], pos++) {
        if (bestPenalty <= minBase + pos * 0.001) break;
        if (pos === 64 && remaining > 128) {
          switchToSegTree = true;
          break;
        }
        const cand = scored[u];
        let penalty = 0;
        if (prev.src && cand.src && prev.src === cand.src) penalty += 2;
        if (prev.stem.length >= 4 && cand.stem === prev.stem) penalty += 3;
        penalty += pos * 0.001;
        if (penalty < bestPenalty) {
          bestPenalty = penalty;
          bestNode = u;
        }
      }
      if (switchToSegTree) break;
      const pLink = prevLink[bestNode];
      const nLink = nextLink[bestNode];
      if (pLink === -1) head = nLink;
      else nextLink[pLink] = nLink;
      if (nLink !== -1) prevLink[nLink] = pLink;
      remaining--;
      const picked = scored[bestNode];
      if (picked.src) srcCounts.set(picked.src, (srcCounts.get(picked.src) || 1) - 1);
      if (picked.stem.length >= 4) stemCounts.set(picked.stem, (stemCounts.get(picked.stem) || 1) - 1);
      middle.push(picked);
      prev = picked;
    }

    if (remaining > 0) {
      const rem = [];
      for (let u = head; u !== -1; u = nextLink[u]) rem.push(scored[u]);
      const m = rem.length;
      const srcToId = new Map();
      const stemToId = new Map();
      const srcIds = new Int32Array(m);
      const stemIds = new Int32Array(m);
      let nextSrcId = 1;
      let nextStemId = 1;
      for (let i = 0; i < m; i++) {
        const item = rem[i];
        if (item.src) {
          let sid = srcToId.get(item.src);
          if (!sid) {
            sid = nextSrcId++;
            srcToId.set(item.src, sid);
          }
          srcIds[i] = sid;
        }
        if (item.stem.length >= 4) {
          let tid = stemToId.get(item.stem);
          if (!tid) {
            tid = nextStemId++;
            stemToId.set(item.stem, tid);
          }
          stemIds[i] = tid;
        }
      }

      let size = 1;
      while (size < m) size <<= 1;
      const cnt = new Int32Array(size << 1);
      const uSrc = new Int32Array(size << 1);
      const uStem = new Int32Array(size << 1);
      const stackNode = new Int32Array(64);
      const stackPos = new Int32Array(64);
      const MIXED = -1;
      const EMPTY = -2;
      uSrc.fill(EMPTY);
      uStem.fill(EMPTY);

      for (let i = 0; i < m; i++) {
        const idx = size + i;
        cnt[idx] = 1;
        uSrc[idx] = srcIds[i];
        uStem[idx] = stemIds[i];
      }
      for (let p = size - 1; p >= 1; p--) {
        const l = p << 1;
        const r = l | 1;
        const cl = cnt[l];
        const cr = cnt[r];
        cnt[p] = cl + cr;
        if (cl === 0 && cr === 0) continue;
        if (cl === 0) {
          uSrc[p] = uSrc[r];
          uStem[p] = uStem[r];
        } else if (cr === 0) {
          uSrc[p] = uSrc[l];
          uStem[p] = uStem[l];
        } else {
          uSrc[p] = uSrc[l] === uSrc[r] ? uSrc[l] : MIXED;
          uStem[p] = uStem[l] === uStem[r] ? uStem[l] : MIXED;
        }
      }

      const findFirstAlive = () => {
        let p = 1;
        while (p < size) {
          const l = p << 1;
          p = cnt[l] > 0 ? l : (l | 1);
        }
        return p - size;
      };
      const findFirstDiff = (arr, forbid, maxPosExcl) => {
        if (cnt[1] === 0 || arr[1] === forbid) return -1;
        let p = 1;
        let pos = 0;
        while (p < size) {
          const l = p << 1;
          const r = l | 1;
          if (cnt[l] > 0 && arr[l] !== forbid) {
            p = l;
          } else {
            pos += cnt[l];
            if (pos >= maxPosExcl) return -1;
            p = r;
          }
        }
        return ((p - size) * 65536) + pos;
      };
      const findFirstDiffBoth = (forbidSrc, forbidStem, maxPosExcl) => {
        let top = 0;
        stackNode[top] = 1;
        stackPos[top] = 0;
        top++;
        while (top > 0) {
          top--;
          const p = stackNode[top];
          const pos = stackPos[top];
          if (cnt[p] === 0 || pos >= maxPosExcl) continue;
          if (uSrc[p] === forbidSrc || uStem[p] === forbidStem) continue;
          if (p >= size) return ((p - size) * 65536) + pos;
          const l = p << 1;
          const r = l | 1;
          const rightPos = pos + cnt[l];
          if (cnt[r] > 0 && rightPos < maxPosExcl && uSrc[r] !== forbidSrc && uStem[r] !== forbidStem) {
            stackNode[top] = r;
            stackPos[top] = rightPos;
            top++;
          }
          if (cnt[l] > 0 && uSrc[l] !== forbidSrc && uStem[l] !== forbidStem) {
            stackNode[top] = l;
            stackPos[top] = pos;
            top++;
          }
        }
        return -1;
      };
      const removeIdx = (leafIdx) => {
        let p = size + leafIdx;
        cnt[p] = 0;
        uSrc[p] = EMPTY;
        uStem[p] = EMPTY;
        for (p >>= 1; p >= 1; p >>= 1) {
          const l = p << 1;
          const r = l | 1;
          const cl = cnt[l];
          const cr = cnt[r];
          cnt[p] = cl + cr;
          if (cl === 0 && cr === 0) {
            uSrc[p] = EMPTY;
            uStem[p] = EMPTY;
          } else if (cl === 0) {
            uSrc[p] = uSrc[r];
            uStem[p] = uStem[r];
          } else if (cr === 0) {
            uSrc[p] = uSrc[l];
            uStem[p] = uStem[l];
          } else {
            uSrc[p] = uSrc[l] === uSrc[r] ? uSrc[l] : MIXED;
            uStem[p] = uStem[l] === uStem[r] ? uStem[l] : MIXED;
          }
        }
      };

      let prevSrcId = prev.src ? (srcToId.get(prev.src) || 0) : 0;
      let prevStemId = prev.stem.length >= 4 ? (stemToId.get(prev.stem) || 0) : 0;
      const evalCand = (idx, pos) => {
        let penalty = 0;
        if (prevSrcId !== 0 && srcIds[idx] === prevSrcId) penalty += 2;
        if (prevStemId !== 0 && stemIds[idx] === prevStemId) penalty += 3;
        return penalty + pos * 0.001;
      };

      for (let step = 0; step < m; step++) {
        const headIdx = findFirstAlive();
        let bestNode = headIdx;
        let bestPos = 0;
        let bestPenalty = evalCand(headIdx, 0);

        const considerPacked = (packed) => {
          if (packed < 0) return;
          const pos = packed % 65536;
          const idx = (packed - pos) / 65536;
          const pen = evalCand(idx, pos);
          if (pen < bestPenalty || (pen === bestPenalty && pos < bestPos)) {
            bestPenalty = pen;
            bestNode = idx;
            bestPos = pos;
          }
        };

        if (bestPenalty > 0) {
          if (prevSrcId !== 0) considerPacked(findFirstDiff(uSrc, prevSrcId, Math.ceil(bestPenalty * 1000)));
          if (bestPenalty > 0 && prevStemId !== 0) considerPacked(findFirstDiff(uStem, prevStemId, Math.ceil(bestPenalty * 1000)));
          if (bestPenalty > 0 && prevSrcId !== 0 && prevStemId !== 0) considerPacked(findFirstDiffBoth(prevSrcId, prevStemId, Math.ceil(bestPenalty * 1000)));
        }

        removeIdx(bestNode);
        middle.push(rem[bestNode]);
        prevSrcId = srcIds[bestNode];
        prevStemId = stemIds[bestNode];
      }
    }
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
    } catch (err) {
      ciyuDiagLog('core:parseCustomDictJson', err);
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
  const needsLeft = /^[\p{Script=Latin}\d]/u.test(term);
  const right = /[\p{Script=Latin}\d]$/u.test(term) ? '(?![\\p{Script=Latin}\\d])' : '';
  const pattern = new RegExp(escaped + right, 'giu');

  const candidates = [];
  const seen = new Set();
  const pushCandidate = (rawLine, sourceLabel, isAnchor = false) => {
    const sentence = clean(rawLine).split(/\s+(?:—|–|\|)\s+|\n/u)[0];
    if (!sentence) return;
    const key = sentence.toLowerCase().replace(/\s+/gu, ' ').trim();
    if (seen.has(key)) return;
    const masked = sentence.replace(pattern, (match, offset) => {
      if (needsLeft && offset > 0 && /[\p{Script=Latin}\d]/u.test(sentence[offset - 1])) {
        return match;
      }
      return '_____';
    });
    if (masked !== sentence) {
      seen.add(key);
      candidates.push({ sentence, masked, sourceLabel, isAnchor });
    }
  };

  pushCandidate(card?.context, '初遇原句', true);
  // 跨笔记多语境遇词轨迹（Adelman et al. 2006 语境多样性效应）：优先轮换用户在 Vault 多篇真实笔记里遇见的原句
  for (const enc of normalizeCardEncounters(card?.encounters)) {
    const noteTitle = enc.source ? (enc.source.split('/').pop() || '').replace(/\.md$/iu, '') : '';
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

/**
 * @param {string} term
 * @param {Set<string> | string[] | null} [existingIds]
 */
function wordBlockId(term, existingIds = null) {
  const normalized = normalizeWordHeadingKey(term);
  const base = normalized
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 42);
  let hash = 0x811c9dc5;
  const hashInput = normalized || String(term || '');
  for (let i = 0; i < hashInput.length; i++) {
    hash ^= hashInput.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hashTag = (hash >>> 0).toString(36).slice(0, 6);
  const candidate = base ? `ciyu-${base}` : `ciyu-w${hashTag}`;
  const used = existingIds instanceof Set
    ? existingIds
    : Array.isArray(existingIds)
    ? new Set(existingIds)
    : null;
  if (!used || !used.has(candidate)) return candidate;
  const suffixed = `${candidate}-${hashTag}`;
  if (!used.has(suffixed)) return suffixed;
  let seq = 2;
  while (used.has(`${suffixed}-${seq}`)) seq++;
  return `${suffixed}-${seq}`;
}

// 反引号围栏的说明文字里不能再有反引号，否则行首的行内代码会吞掉后面的标题。
function markdownFenceMarker(line) {
  const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(line);
  if (marker?.[1][0] === '\x60' && marker[2].includes('\x60')) return null;
  return marker;
}

function collectArchiveBlockIds(content) {
  const ids = new Set();
  let fence = null;
  for (const rawLine of String(content || '').split('\n')) {
    const trimmed = rawLine.replace(/\r$/u, '').trim();
    const marker = markdownFenceMarker(trimmed);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const m = /^\^([A-Za-z0-9-]+)$/u.exec(trimmed);
    if (m) ids.add(m[1]);
  }
  return ids;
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
    const formattedValue = field === 'pronunciation' ? formatPhoneticDisplay(value || '') : value;
    const text = Array.isArray(formattedValue)
      ? formattedValue.map(markdownInline).filter(Boolean).join('；')
      : markdownInline(formattedValue || '');
    if (text || alwaysShow.has(field)) {
      lines.push(`- **${label}**：${text}`);
    }
  }
  if (sourceLink) lines.push(`- **来源笔记**：${sourceLink}`);
  if (entry.mindmapMermaid) lines.push('', entry.mindmapMermaid);
  if (archiveBlock) lines.push('', `^${wordBlockId(entry.term, options.existingBlockIds || null)}`);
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

// 合并和删除共用词块边界。普通笔记只按标题和分隔线分段，归档还要保护锚点后的手写内容。
function wordSectionBounds(lines, start, archiveBlock) {
  const inlineId = archiveBlock ? /\s+\^([A-Za-z0-9-]+)$/u.exec(lines[start].trim())?.[1] || '' : '';
  let blockId = inlineId;
  let endLine = lines.length - 1;
  let anchorLine = -1;
  let fence = null;
  for (let i = start + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const marker = markdownFenceMarker(trimmed);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    if (/^#{1,6}\s+/u.test(trimmed) || /^-{3,}$/u.test(trimmed)) {
      endLine = i - 1;
      break;
    }
    if (!archiveBlock) continue;
    const id = /^\^([A-Za-z0-9-]+)$/u.exec(trimmed)?.[1];
    if (!id) continue;
    // 旧版可用自定义锚点。出现第二个标记或跨越多个手写段落时，不猜哪段属于词条。
    const custom = !id.startsWith('ciyu-');
    if (anchorLine >= 0 || (inlineId && inlineId !== id) ||
        (custom && !inlineId && /\n\s*\n/u.test(lines.slice(start + 1, i).join('\n').trim()))) {
      return { blockId: blockId || id, endLine: i, conflict: true };
    }
    blockId = id;
    anchorLine = i;
    if (!custom) break;
  }
  return { blockId, endLine: anchorLine >= 0 ? anchorLine : endLine, conflict: Boolean(fence) };
}

/**
 * 在已有 Markdown 文本中查找同一原词的词条区块（忽略代码块），若存在则归类合并释义、搭配、例句、词根词缀与派生词，避免重复插入同名标题。
 */
function mergeMarkdownWordEntry(content, entry, sourceLink = '', defaultHeading = 3, options = {}) {
  const targetKey = normalizeWordHeadingKey(markdownInline(entry.term));
  if (!targetKey || !content) return { matched: false };
  const archiveBlock = Boolean(options.archiveBlock);
  const replaceFields = new Set(options.replaceFields || []);

  const lines = content.split('\n');
  const lineRecords = [];
  let cursor = 0;
  for (const rawLine of lines) {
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
    const marker = markdownFenceMarker(trimmed);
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

  const bounds = wordSectionBounds(lines, matchIndex, archiveBlock);
  if (bounds.conflict) throw new Error('锚点归属不明或代码块未闭合，已停止合并。请检查原笔记。');
  let endLineIndex = bounds.endLine;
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
    const fenceMarker = markdownFenceMarker(trimmed);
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
    const formattedValue = field === 'pronunciation' ? formatPhoneticDisplay(value || '') : value;
    const incomingText = Array.isArray(formattedValue)
      ? formattedValue.map(markdownInline).filter(Boolean).join('；')
      : markdownInline(formattedValue || '');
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
  const finalBlockId = existingBlockId || bounds.blockId || (archiveBlock ? wordBlockId(entry.term) : '');
  if (finalBlockId && (existingBlockId || !bounds.blockId)) rebuilt.push('', `^${finalBlockId}`);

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

  // 只在匹配时 trim，保留其他词块原有的 CRLF、空行和 Markdown 行尾空格。
  const lines = content.split('\n');
  const blocks = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const marker = markdownFenceMarker(trimmed);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const h = /^##\s+(.+)$/u.exec(trimmed);
    if (h) {
      const bounds = wordSectionBounds(lines, i, true);
      blocks.push({ headingLine: i, rawHeading: h[1].trim(), ...bounds });
    }
  }

  const keyMatches = targetKey
    ? blocks.map((b, idx) => ({ b, idx })).filter(({ b }) => normalizeWordHeadingKey(b.rawHeading) === targetKey)
    : [];
  const idMatches = targetBlockId
    ? blocks.map((b, idx) => ({ b, idx })).filter(({ b }) => b.blockId === targetBlockId)
    : [];

  let targetIdx = -1;
  if (targetKey && targetBlockId) {
    // 列表渲染后笔记可能已变更，旧锚点不能回退到只按词名删除。
    const exactMatches = keyMatches.filter(({ b }) => b.blockId === targetBlockId);
    if (exactMatches.length === 1) {
      targetIdx = exactMatches[0].idx;
    } else if (exactMatches.length > 1) {
      return { removed: false, ambiguous: true, matchCount: exactMatches.length, content };
    } else if (keyMatches.length > 1) {
      return { removed: false, ambiguous: true, matchCount: keyMatches.length, content };
    }
  } else if (targetKey) {
    if (keyMatches.length === 1) targetIdx = keyMatches[0].idx;
    else if (keyMatches.length > 1) return { removed: false, ambiguous: true, matchCount: keyMatches.length, content };
  } else if (targetBlockId) {
    if (idMatches.length === 1) targetIdx = idMatches[0].idx;
    else if (idMatches.length > 1) return { removed: false, ambiguous: true, matchCount: idMatches.length, content };
  }
  if (targetIdx < 0) return { removed: false, content };

  const victim = blocks[targetIdx];
  if (victim.conflict) return { removed: false, ambiguous: true, content };
  let cutStart = victim.headingLine;
  // 向上吞掉紧邻的空行与该词块前置的 --- 分隔线
  let probe = cutStart - 1;
  while (probe >= 0 && !lines[probe].trim()) probe--;
  const propertiesEnd = targetIdx === 0 && lines[0].trim() === '---'
    ? lines.findIndex((line, i) => i > 0 && line.trim() === '---') : -1;
  if (probe >= 0 && probe !== propertiesEnd && /^-{3,}$/u.test(lines[probe].trim())) {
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
    const marker = markdownFenceMarker(trimmed);
    if (marker) {
      if (!reFence) reFence = marker[1];
      else if (marker[1][0] === reFence[0] && marker[1].length >= reFence.length && !marker[2].trim()) reFence = null;
      continue;
    }
    if (reFence) continue;
    const h = /^(##\s+)\d+(\.\s+.+\r?)$/u.exec(remaining[i]);
    if (h) {
      seq += 1;
      remaining[i] = `${h[1]}${seq}${h[2]}`;
    }
  }

  if (cutEnd === lines.length - 1 && remaining.length) remaining.push('');
  const nextContent = remaining.join('\n');

  return { removed: true, content: nextContent, remainingCount: seq };
}

function ankiTsv(cards) {
  const column = value => '"' + value.replaceAll('"', '""') + '"';
  const html = value => escapeHtml(value).replace(/\r?\n/g, '<br>');
  const rows = cards.map(card => {
    const details = [html(card.translation)];
    for (const [field, label] of Object.entries(FIELD_LABELS)) {
      if (field === 'term' || field === 'translation') continue;
      const value = field === 'pronunciation' ? formatPhoneticDisplay(card[field]) : card[field];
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

/**
 * @param {unknown} rawBack
 * @returns {Record<string, any> & { meaningZh: string }}
 */
function parseAnkiBackDetails(rawBack) {
  const rawLines = String(rawBack || '')
    .replace(/<br\s*\/?>/giu, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const labelToField = Object.fromEntries(Object.entries(FIELD_LABELS).map(([k, v]) => [v, k]));
  /** @type {Record<string, any>} */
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
    const marker = markdownFenceMarker(trimmed);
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
        current = {
          term,
          meaningZh: '',
          details: /** @type {Record<string, any>} */ ({}),
          hasMeta: false,
          lastListField: '',
        };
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

/**
 * 方案 4c：语境智能标亮「本句义」（0ms 纯离线语法帧 + 高频四六级多义搭配推断）
 * 传入单词、释义数组（{ partOfSpeech, meaningZh }[]）与来源句，自动将最贴合本句语境的义项置顶并标亮。
 */
const CONTEXT_COLLOCATION_RULES = [
  { word: 'address', pattern: /\b(issue|problem|concern|challenge|crisis|need|gap|shortage|inequality|matter|question|threat|risk)s?\b/iu, zhRe: /处理|解决|应对|着手/u, reason: '搭配宾语：处理/解决' },
  { word: 'address', pattern: /\b(audience|crowd|meeting|conference|public|nation|parliament|gathering|class)\b/iu, zhRe: /演讲|致辞|讲话|向.+发表/u, reason: '搭配听众：发表演说' },
  { word: 'run', pattern: /\b(company|business|shop|store|school|program|campaign|system|factory|restaurant|hotel|service)s?\b/iu, zhRe: /经营|管理|运行|开办/u, reason: '搭配机构/系统：经营/运行' },
  { word: 'charge', pattern: /\b(fee|price|money|dollar|yuan|extra|rent|rate|cost|interest)s?\b/iu, zhRe: /收费|要价|索价/u, reason: '搭配费用：收费/要价' },
  { word: 'charge', pattern: /\b(battery|phone|device|car|vehicle|laptop)s?\b/iu, zhRe: /充电/u, reason: '搭配设备：充电' },
  { word: 'charge', pattern: /\b(with|crime|murder|fraud|theft|offense|court|police|suspect)\b/iu, zhRe: /指控|控告|起诉/u, reason: '搭配法律语境：指控' },
  { word: 'bank', pattern: /\b(river|stream|lake|canal|water|muddy|steep|opposite)\b/iu, zhRe: /岸|河岸|堤/u, reason: '搭配水域：河岸/堤岸' },
  { word: 'subject', pattern: /\bto\b/iu, zhRe: /易受|受制|服从|使遭受|取决于/u, reason: '固定搭配 subject to' },
  { word: 'present', pattern: /\b(evidence|data|report|idea|challenge|problem|opportunity|view|argument|case|findings)\b/iu, zhRe: /呈现|提出|展现|带来/u, reason: '搭配抽象宾语：呈现/提出' },
  { word: 'conduct', pattern: /\b(research|survey|study|experiment|interview|investigation|test|analysis|business)e?s?\b/iu, zhRe: /进行|实施|开展/u, reason: '搭配研究/调查：进行/实施' },
  { word: 'account', pattern: /\bfor\b/iu, zhRe: /占|解释|说明|导致/u, reason: '固定搭配 account for' },
  { word: 'observe', pattern: /\b(rule|law|tradition|custom|holiday|festival|regulation|silence)s?\b/iu, zhRe: /遵守|奉行|庆祝/u, reason: '搭配规则/传统：遵守' },
  { word: 'maintain', pattern: /\bthat\b/iu, zhRe: /主张|坚持认为|声称/u, reason: '后接 that 从句：主张/坚持认为' },
  { word: 'appreciate', pattern: /\b(value|importance|significance|complexity|that|how|what)\b/iu, zhRe: /理解|意识到|体会|领会/u, reason: '搭配认知语境：意识到/理解' },
  { word: 'compromise', pattern: /\b(safety|quality|health|security|integrity|privacy|standard)s?\b/iu, zhRe: /损害|危及|降低/u, reason: '搭配安全/质量：危及/损害' },
  { word: 'discipline', pattern: /\b(academic|scientific|field|branch|subject|cross|inter|various|different)\b/iu, zhRe: /学科|科目/u, reason: '学术语境：学科' },
  { word: 'consume', pattern: /\b(energy|time|resource|power|fuel|electricity|water)s?\b/iu, zhRe: /消耗|耗费/u, reason: '搭配资源/能源：消耗' },
  { word: 'project', pattern: /\b(growth|increase|decline|rise|fall|rate|figure|sales|future|by \d{4})\b/iu, zhRe: /预测|预计|规划/u, reason: '数据趋势语境：预测/预计' },
  { word: 'yield', pattern: /\b(result|profit|crop|data|benefit|return|insight|outcome|fruit)s?\b/iu, zhRe: /产生|带来|出产/u, reason: '搭配结果/收益：产生/带来' },
  { word: 'harbor', pattern: /\b(doubt|hope|fear|resentment|suspicion|grudge|ambition|feeling)s?\b/iu, zhRe: /怀有|心怀|抱有/u, reason: '搭配情绪：怀有/抱有' },
  { word: 'arrest', pattern: /\b(growth|spread|development|decline|process|disease)\b/iu, zhRe: /阻止|抑制|延缓/u, reason: '搭配进程/扩散：阻止/抑制' },
  { word: 'digest', pattern: /\b(information|news|fact|idea|report|knowledge|data|concept)s?\b/iu, zhRe: /理解|消化|领会/u, reason: '搭配信息：理解/消化' },
  { word: 'champion', pattern: /\b(cause|right|reform|policy|idea|equality|freedom|movement)s?\b/iu, zhRe: /拥护|倡导|捍卫|支持/u, reason: '搭配事业/权利：倡导/捍卫' },
  { word: 'coin', pattern: /\b(term|phrase|word|expression|slogan|name)s?\b/iu, zhRe: /创造|杜撰|铸造/u, reason: '搭配词语：创造(新词)' },
];

function inferContextPosForWord(term, context) {
  const cleanTerm = String(term || '').trim().toLowerCase();
  const ctx = String(context || '').trim();
  if (!cleanTerm || !ctx || /\s/u.test(cleanTerm) || cleanTerm.length < 2) return null;
  const escaped = cleanTerm.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const wordRe = new RegExp(`\\b(${escaped}(?:s|es|ed|d|ing|er|est|ly)?)\\b`, 'iu');
  const m = wordRe.exec(ctx);
  if (!m) return null;
  const matchedForm = m[1].toLowerCase();
  const before = ctx.slice(Math.max(0, m.index - 42), m.index).trim();
  const after = ctx.slice(m.index + matchedForm.length, Math.min(ctx.length, m.index + matchedForm.length + 42)).trim();
  const prevWord = (before.match(/([A-Za-z']+)$/u)?.[1] || '').toLowerCase();
  const nextWord = (after.match(/^([A-Za-z']+)/u)?.[1] || '').toLowerCase();

  // 显式动词不定式 / 情态动词 / 助动词前导
  if (['to', 'will', 'would', 'can', 'could', 'shall', 'should', 'may', 'might', 'must', 'do', 'does', 'did', "don't", "doesn't", "didn't", "won't", "can't"].includes(prevWord)) {
    if (prevWord !== 'to' || !/^(?:the|a|an|this|that|my|your|his|her|its|our|their)$/u.test(nextWord) || nextWord) {
      return { pos: 'v', reason: `本句作动词（${prevWord} ${matchedForm}）` };
    }
  }
  // 动词过去分词 / 进行时 / 后面紧跟限定词宾语
  if (['has', 'have', 'had'].includes(prevWord) && /(?:ed|en)$/u.test(matchedForm)) {
    return { pos: 'v', reason: `本句作动词（${prevWord} ${matchedForm}）` };
  }
  if (/^(?:the|a|an|this|that|these|those|my|your|his|her|its|our|their|some|any|such)$/u.test(nextWord) &&
      !['a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'of', 'in', 'on', 'at', 'with', 'for', 'by', 'from'].includes(prevWord)) {
    return { pos: 'v', reason: `本句作及物动词（${matchedForm} ${nextWord}…）` };
  }
  // 副词前导 + 形容词
  if (['very', 'quite', 'rather', 'extremely', 'highly', 'more', 'most', 'so', 'too', 'remarkably', 'particularly', 'especially', 'relatively'].includes(prevWord)) {
    return { pos: 'adj', reason: `本句作形容词（${prevWord} ${matchedForm}）` };
  }
  // 冠词 / 介词 / 数量词前导 -> 名词（除非后面紧跟名词作定语形容词）
  if (['a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'every', 'each', 'many', 'several', 'few', 'various'].includes(prevWord)) {
    if (/^(?:of|in|on|at|to|for|with|from|by|is|are|was|were|has|have|had|that|which|who|and|or|,|\.|$)/iu.test(after.replace(/^\s+/u, ''))) {
      return { pos: 'n', reason: `本句作名词（${prevWord} ${matchedForm}）` };
    }
  }
  return null;
}

function normalizePosBucketShort(rawPos) {
  const p = String(rawPos || '').trim().toLowerCase().replace(/\.$/u, '');
  if (!p) return '';
  if (p === 'n' || p === 'noun' || p.startsWith('n/')) return 'n';
  if (p === 'v' || p === 'vt' || p === 'vi' || p === 'verb' || p.startsWith('v/')) return 'v';
  if (p === 'adj' || p === 'a' || p === 'adjective') return 'adj';
  if (p === 'adv' || p === 'adverb') return 'adv';
  return p;
}

function rankSensesByContext(term, senses, context) {
  if (!Array.isArray(senses) || senses.length < 2) return senses || [];
  const cleanTerm = String(term || '').trim().toLowerCase();
  const ctx = String(context || '').trim();
  if (!cleanTerm || !ctx || ctx.length < 10) return senses;

  // 1. 优先检查高频真题多义搭配规则
  let matchIdx = -1;
  let matchReason = '';
  for (const rule of CONTEXT_COLLOCATION_RULES) {
    if (rule.word !== cleanTerm) continue;
    if (!rule.pattern.test(ctx)) continue;
    const foundIdx = senses.findIndex(s => rule.zhRe.test(String(s.meaningZh || '')));
    if (foundIdx >= 0) {
      matchIdx = foundIdx;
      matchReason = rule.reason;
      break;
    }
  }

  // 2. 退回语法帧词性推断（v. / n. / adj.）
  if (matchIdx < 0) {
    const inferred = inferContextPosForWord(cleanTerm, ctx);
    if (inferred) {
      const targetPos = inferred.pos;
      const foundIdx = senses.findIndex(s => {
        const explicitPos = normalizePosBucketShort(s.partOfSpeech);
        if (explicitPos === targetPos) return true;
        const prefixMatch = String(s.meaningZh || '').match(/^\s*([a-z]{1,4})\.\s*/iu);
        if (prefixMatch && normalizePosBucketShort(prefixMatch[1]) === targetPos) return true;
        return false;
      });
      if (foundIdx >= 0) {
        matchIdx = foundIdx;
        matchReason = inferred.reason;
      }
    }
  }

  if (matchIdx < 0) return senses;
  const best = {
    ...senses[matchIdx],
    isContextMatch: true,
    contextReason: matchReason || '本句语境义',
  };
  return [
    best,
    ...senses.filter((_, i) => i !== matchIdx),
  ];
}

/**
 * 方案 4d：0ms 离线长难句结构拆解（无 AI 模型时也可即时标出从句结构与核心考纲词）
 */
const CLAUSE_MARKER_DEFS = [
  { re: /\b(although|though|even though|whereas|while)\b/iu, role: '让步 / 对比状语从句', note: '引导转折或对比关系，先读主句核心结论' },
  { re: /\b(because|since|as long as|given that|now that)\b/iu, role: '原因 / 条件状语从句', note: '说明主句发生的原因或前提条件' },
  { re: /\b(unless|if|provided that|in case)\b/iu, role: '条件状语从句', note: '限定主句成立的前提条件' },
  { re: /\b(when|whenever|before|after|until|once)\b/iu, role: '时间状语从句', note: '交代动作发生的时间背景' },
  { re: /\b(which|who|whom|whose|where)\b/iu, role: '定语从句（修饰先行词）', note: '补充说明前面名词的特征，阅读时可先跳过找主句谓语' },
  { re: /\b(that)\b/iu, role: '宾语 / 定语 / 同位语从句', note: '紧跟动词多为宾语从句，紧跟名词多为修饰或解释内容' },
];

const BREAKDOWN_STOPWORDS = new Set([
  'the','and','that','this','with','from','have','were','been','will','would','could','should','about','there','their','which','while','where','when','what','they','them','these','those','into','over','after','before','under','between','through','during','without','within','against','because','although','though','since','until','unless','however','therefore','moreover','furthermore','people','other','more','most','some','many','much','very','also','just','only','even','still','than','then','such','both','each','every','does','doing','done','make','made','take','took','give','gave','find','found','come','came','know','knew','think','thought','become','became','being','having','using','often','always','never','sometimes','around','about','above','below','across','along','among','around','behind','beside','beyond','toward','towards','whether','rather','quite','really','actually','simply','already','almost','enough','either','neither','whose','whom','itself','himself','herself','themselves','ourselves','yourself',
]);

/**
 * @param {string} sentence
 * @param {((word: string) => any) | null} [lookupWordSyncFn]
 */
function analyzeSentenceBreakdownOffline(sentence, lookupWordSyncFn = null) {
  const text = clean(sentence, 1200);
  if (!text) {
    return { status: 'error', source: 'offline', clauses: [], keyWords: [], errorMessage: '暂无可拆解的英文句子。' };
  }
  // 按逗号/分号/从句引导词切分可读意群
  const rawChunks = text
    .split(/(?=[,;:])|\s+(?=(?:although|though|even though|whereas|while|because|since|unless|which|who|whom|whose|where|when|however|therefore)\b)/iu)
    .map(c => c.replace(/^[,;:]\s*/u, '').trim())
    .filter(c => c.length >= 4);

  const clauses = [];
  let trunkEn = '';
  for (const chunk of rawChunks) {
    let matchedDef = null;
    for (const def of CLAUSE_MARKER_DEFS) {
      if (new RegExp(`^${def.re.source}`, 'iu').test(chunk)) {
        matchedDef = def;
        break;
      }
    }
    if (!matchedDef && !trunkEn && chunk.split(/\s+/u).length >= 3) {
      trunkEn = chunk;
      clauses.push({ role: '句子主干', text: chunk, note: '承载核心主谓宾信息，优先抓住这里' });
    } else if (matchedDef) {
      clauses.push({ role: matchedDef.role, text: chunk, note: matchedDef.note });
    } else {
      clauses.push({ role: '补充意群 / 修饰成分', text: chunk, note: '补充细节、状语或并列延续内容' });
    }
  }
  if (!trunkEn && rawChunks.length > 0) {
    trunkEn = rawChunks[0];
  }

  // 提取核心生词（去停用词，按词长与词典命中优先）
  const tokens = Array.from(new Set(
    (text.match(/[A-Za-z][A-Za-z'-]{4,}/gu) || [])
      .map(w => w.replace(/^'+|'+$/gu, ''))
      .filter(w => w.length >= 5 && !BREAKDOWN_STOPWORDS.has(w.toLowerCase()))
  ));
  const keyWords = [];
  if (typeof lookupWordSyncFn === 'function') {
    const scored = [];
    for (const w of tokens) {
      const info = lookupWordSyncFn(w);
      if (info && info.meaningZh) {
        scored.push({
          word: info.word || w,
          phonetic: info.phonetic || undefined,
          meaningZh: info.meaningZh,
          inVocabulary: Boolean(info.inVocabulary),
          score: (info.examBoost || 0) + Math.min(w.length, 14),
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    for (const item of scored.slice(0, 5)) {
      keyWords.push({
        word: item.word,
        phonetic: item.phonetic,
        meaningZh: item.meaningZh,
        inVocabulary: item.inVocabulary,
      });
    }
  }

  const subCount = clauses.filter(c => c.role.includes('从句')).length;
  const grammarTip = subCount > 0
    ? `本句包含 ${subCount} 处从句/修饰结构：阅读时先抓「句子主干」，再把从句当作修饰块顺译。配置云端或本地 AI 模型后可获得更精准的逐词主谓宾精解。`
    : '本句以并列/意群推进为主，按意群顺序直译即可。配置 AI 模型后可进一步精析语法细节。';

  return {
    status: 'ready',
    source: 'offline',
    trunkEn: trunkEn || text,
    trunkZh: '',
    clauses: clauses.slice(0, 6),
    keyWords,
    grammarTip,
  };
}

/**
 * 方案 8：0ms 离线写作/翻译自检诊断（无 AI 模型时也可即时给出字数、句式、连接词、基础语法建议）
 */
function gradeExamWritingOffline({ kind = 'writing', draftText = '', referenceText = '' } = {}) {
  const text = String(draftText || '').trim();
  const words = text.match(/[A-Za-z0-9'-]+/gu) || [];
  const wordCount = words.length;
  const sentences = text.split(/[.!?]+/u).map(s => s.trim()).filter(Boolean);
  const avgLen = sentences.length ? Math.round(wordCount / sentences.length) : 0;

  if (wordCount < 5) {
    return {
      status: 'error',
      kind,
      source: 'offline',
      issues: [],
      upgrades: [],
      expressions: [],
      wordCount,
      errorMessage: '请先输入至少 1 句英文作答再启动批改。',
    };
  }

  const issues = [];
  const upgrades = [];
  const connectors = ['however', 'moreover', 'furthermore', 'therefore', 'consequently', 'nevertheless', 'meanwhile', 'although', 'whereas', 'not only', 'in addition', 'as a result', 'on the other hand', 'in conclusion', 'ultimately'];
  const lower = text.toLowerCase();
  const usedConnectors = connectors.filter(c => lower.includes(c));

  if (kind === 'writing' && wordCount < 120) {
    issues.push({
      original: `当前字数 ${wordCount} 词`,
      fix: '建议扩充至 150–200 词（六级要求至少 150 词 / 四级 120 词）',
      reason: '字数不足会触发阅卷档位扣分',
    });
  }
  if (/\bi\s+/u.test(text)) {
    issues.push({ original: '小写孤立 i', fix: '改为大写 I', reason: '第一人称主格代词必须大写' });
  }
  const weakPhraseMatch = text.match(/\b(very good|very bad|very important|a lot of|more and more)\b/iu);
  if (weakPhraseMatch) {
    const map = {
      'very good': 'remarkable / beneficial / compelling',
      'very bad': 'detrimental / adverse / counterproductive',
      'very important': 'crucial / indispensable / paramount',
      'a lot of': 'a host of / a multitude of / abundant',
      'more and more': 'an increasing number of / increasingly',
    };
    const key = weakPhraseMatch[1].toLowerCase();
    upgrades.push({
      original: weakPhraseMatch[1],
      upgraded: map[key] || '更正式的学术表达',
      note: '替换口语化高频词，立刻提升词汇档位',
    });
  }
  if (usedConnectors.length < 2 && kind === 'writing') {
    issues.push({
      original: `仅检测到 ${usedConnectors.length} 个逻辑连接词`,
      fix: '适当加入 However / Furthermore / Consequently / In contrast 等衔接词',
      reason: '段落逻辑衔接清晰度是 11 分与 14 分的核心分水岭',
    });
  }
  if (avgLen > 0 && avgLen < 11 && sentences.length >= 3) {
    issues.push({
      original: `平均句长 ${avgLen} 词（偏短碎）`,
      fix: '尝试把相邻两句短句合并为 which / although /分词作状语 复合句',
      reason: '长短句交替能显著提升句式丰富度',
    });
  }

  let score = kind === 'writing' ? 9.5 : 9.5;
  if (kind === 'writing') {
    if (wordCount >= 150) score += 1.5;
    else if (wordCount < 100) score -= 2.5;
  } else {
    if (wordCount >= 45) score += 1.0;
  }
  score += Math.min(1.5, usedConnectors.length * 0.5);
  if (avgLen >= 13 && avgLen <= 26) score += 1.0;
  score -= Math.min(2.5, issues.length * 0.6);
  score = Math.max(4, Math.min(14, Math.round(score * 2) / 2));

  const bandLabel = score >= 12 ? '高分档（12–15 分）' : score >= 9 ? '稳过档（9–11 分）' : '待强化档（6–8 分）';
  const refPhrases = [];
  if (referenceText) {
    const candPhrases = referenceText.match(/\b(?:play a [a-z]+ role|contribute to|in terms of|with the rapid development of|be committed to|pave the way for|striking a balance|take [a-z]+ into account|it is widely acknowledged that)\b/giu) || [];
    for (const p of Array.from(new Set(candPhrases)).slice(0, 4)) {
      refPhrases.push({ phrase: p, meaningZh: '参考范文高分表达' });
    }
  }
  if (refPhrases.length === 0) {
    refPhrases.push(
      { phrase: 'be indispensable to', meaningZh: '对…不可或缺' },
      { phrase: 'exert a profound impact on', meaningZh: '对…产生深远影响' },
      { phrase: 'strike a balance between', meaningZh: '在…之间取得平衡' }
    );
  }

  return {
    status: 'ready',
    kind,
    source: 'offline',
    score,
    maxScore: 15,
    bandLabel,
    summary: `离线快速诊断：共 ${wordCount} 词、${sentences.length} 句（均句长 ${avgLen} 词），检测到 ${usedConnectors.length} 处逻辑衔接词。配置 AI 模型后可获得逐句语法纠错与 14 分级重写示范。`,
    issues,
    upgrades,
    expressions: refPhrases,
    wordCount,
  };
}

/**
 * 方案 Cut 3：计算掌握词汇里程碑进度（10 → 30 → 50 → 100 → 200 → 500 → 1000 → 2000）
 */
function computeVocabMilestone(cards = []) {
  const list = Array.isArray(cards) ? cards : [];
  let masteredCount = 0;
  for (const c of list) {
    const stab = Number(c?.fsrs?.stability || 0);
    const step = Number(c?.step ?? -1);
    const passReviews = Array.isArray(c?.reviews)
      ? c.reviews.filter(r => r?.grade === 'good' || r?.grade === 'easy').length
      : 0;
    if (stab >= 7 || step >= 2 || passReviews >= 2) {
      masteredCount++;
    }
  }
  const tiers = [10, 30, 50, 100, 200, 500, 1000, 2000];
  let currentTier = 0;
  let nextTier = tiers[tiers.length - 1];
  for (const t of tiers) {
    if (masteredCount >= t) {
      currentTier = t;
    } else {
      nextTier = t;
      break;
    }
  }
  if (masteredCount >= tiers[tiers.length - 1]) {
    nextTier = Math.ceil((masteredCount + 500) / 500) * 500;
  }
  const span = Math.max(1, nextTier - currentTier);
  const pct = Math.min(100, Math.max(0, Math.round(((masteredCount - currentTier) / span) * 100)));
  return {
    masteredCount,
    totalCount: list.length,
    currentTier,
    nextTier,
    pct,
  };
}

function computeRetentionTrend30d(cards, windowDays = 14) {
  const safeDays = Math.max(7, Math.min(30, Number(windowDays) || 14));
  const list = Array.isArray(cards) ? cards : [];
  const todayMid = new Date();
  todayMid.setHours(12, 0, 0, 0);
  const start = new Date(todayMid);
  start.setDate(start.getDate() - safeDays + 1);
  const startMs = start.setHours(0, 0, 0, 0);
  const endMs = new Date(todayMid).setHours(24, 0, 0, 0);

  const buckets = new Map();
  const points = [];
  for (let i = safeDays - 1; i >= 0; i--) {
    const d = new Date(todayMid.getTime() - i * 86_400_000);
    const iso = localDay(d);
    const pt = {
      date: iso,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      reviewed: 0,
      passed: 0,
      retentionPct: /** @type {number | null} */ (null),
    };
    buckets.set(iso, pt);
    points.push(pt);
  }

  let totalReviews = 0;
  let totalPassed = 0;
  let currentMastered = 0;
  for (const card of list) {
    const interval = Number(card?.intervalDays || 0);
    const stability = Number(card?.fsrs?.stability || 0);
    if (interval >= 7 || stability >= 7 || Number(card?.repetitions || 0) >= 3) {
      currentMastered++;
    }
    for (const r of reviewLog(card)) {
      const at = parseSyncTimestampMs(r?.at);
      if (at < startMs || at >= endMs) continue;
      const iso = localDay(new Date(at));
      const pt = buckets.get(iso);
      if (!pt) continue;
      pt.reviewed++;
      totalReviews++;
      if (r.grade === 'good' || r.grade === 'easy') {
        pt.passed++;
        totalPassed++;
      }
    }
  }

  let activeDaysCount = 0;
  for (const pt of points) {
    if (pt.reviewed > 0) {
      activeDaysCount++;
      pt.retentionPct = Math.round((pt.passed / pt.reviewed) * 100);
    }
  }

  return {
    windowDays: safeDays,
    points,
    avgRetentionPct: totalReviews > 0 ? Math.round((totalPassed / totalReviews) * 100) : 0,
    activeDaysCount,
    totalReviews,
    currentMastered,
  };
}

/**
 * 方案 10：计算「本周词屿简报」+ 顽固词 Top 5 + 最薄弱真题题型诊断
 */
function computeWeeklyInsightReport(data) {
  const now = Date.now();
  const weekMs = 7 * 86_400_000;
  const weekAgo = now - weekMs;
  const cards = Array.isArray(data?.cards) ? data.cards : [];
  const mistakes = Array.isArray(data?.mistakes)
    ? data.mistakes
    : Array.isArray(data?.cet6Mistakes)
      ? data.cet6Mistakes
      : [];
  const examStates = data?.cet6State?.papers || {};

  const startDate = new Date(weekAgo);
  const endDate = new Date(now);
  const fmtMd = d => `${d.getMonth() + 1}/${d.getDate()}`;
  const weekRangeLabel = `${fmtMd(startDate)} – ${fmtMd(endDate)}`;

  let newWordsCount = 0;
  let reviewedCount = 0;
  let goodOrEasyCount = 0;
  const activeDays = new Set();

  for (const card of cards) {
    const createdTs = Number(card.created || card.createdAt || 0);
    if (createdTs && createdTs >= weekAgo) {
      newWordsCount++;
      activeDays.add(localDay(new Date(createdTs)));
    }
    for (const r of reviewLog(card)) {
      const at = parseSyncTimestampMs(r?.at);
      if (at >= weekAgo && at <= now) {
        reviewedCount++;
        if (r.grade === 'good' || r.grade === 'easy') goodOrEasyCount++;
        activeDays.add(localDay(new Date(at)));
      }
    }
  }

  // 计算连续学习天数（卡片创建/复习）
  const allDays = new Set();
  for (const card of cards) {
    const createdTs = Number(card.created || card.createdAt || 0);
    if (createdTs) allDays.add(localDay(new Date(createdTs)));
    for (const r of reviewLog(card)) {
      const at = parseSyncTimestampMs(r?.at);
      if (at) allDays.add(localDay(new Date(at)));
    }
  }
  let streakDays = 0;
  const baseDay = new Date();
  baseDay.setHours(12, 0, 0, 0);
  for (let offset = 0; offset < 365; offset++) {
    const iso = localDay(new Date(baseDay.getTime() - offset * 86_400_000));
    if (allDays.has(iso)) streakDays++;
    else if (offset === 0) continue;
    else break;
  }

  const masteryRatePct = reviewedCount > 0 ? Math.round((goodOrEasyCount / reviewedCount) * 100) : 0;

  // 统计真题练习套数与最薄弱题型
  let examAttemptsCount = 0;
  for (const st of Object.values(examStates)) {
    const answered = Object.keys(st?.answers || {}).length;
    if (answered >= 5) examAttemptsCount++;
  }

  const typeCounts = new Map();
  const typeMeta = {
    listening: { label: '听力理解', tip: '建议打开精听盲听模式，针对错题所在 Section 做单句跟读复盘。' },
    banked_cloze: { label: '选词填空', tip: '做题前先开启「词性提示」，按空格词性把 15 词分成名/动/形/副 4 桶。' },
    matching: { label: '段落信息匹配', tip: '优先抓题干里的专有名词、数字与同义改写，用键盘 A–P 提速。' },
    careful_reading: { label: '仔细阅读', tip: '警惕“过度推断”和“偷换范围”干扰项，先回定位句核对主干。' },
    writing_translation: { label: '写作与翻译', tip: '提交后使用「AI 考官精批」把常见中式表达替换成地道高分句型。' },
  };
  for (const m of mistakes) {
    if (m.status === 'mastered') continue;
    const t = m.questionType || 'listening';
    typeCounts.set(t, (typeCounts.get(t) || 0) + 1);
  }
  let weakestSection = null;
  let maxWrong = 0;
  for (const [t, count] of typeCounts.entries()) {
    if (count > maxWrong) {
      maxWrong = count;
      const meta = typeMeta[t] || { label: t, tip: '建议进入错题本优先清掉该模块到期错题。' };
      weakestSection = { label: meta.label, wrongCount: count, tip: meta.tip };
    }
  }

  // 顽固词 Top 5（遗忘次数最多 / hard+again 最多 / 查过多次）
  const stubbornCandidates = cards
    .map(c => {
      const lapses = Number(c.lapses || 0);
      const hardCount = reviewLog(c).filter(r => r?.grade === 'again' || r?.grade === 'hard').length;
      const lookupCount = Number(c.lookupCount || 1) + (Array.isArray(c.encounters) ? c.encounters.length : 0);
      const score = lapses * 4 + hardCount * 2 + (lookupCount >= 3 ? lookupCount : 0);
      return {
        id: c.id,
        word: c.term,
        meaningZh: clean(String(c.translation || '').split(/\r?\n/u)[0] || '', 48),
        lapses: lapses || hardCount,
        lookupCount,
        score,
      };
    })
    .filter(x => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ score: _s, ...rest }) => rest);

  return {
    weekRangeLabel,
    newWordsCount,
    reviewedCount,
    masteryRatePct,
    streakDays,
    examAttemptsCount,
    milestone: computeVocabMilestone(cards),
    trend30d: computeRetentionTrend30d(cards, 14),
    weakestSection,
    stubbornWords: stubbornCandidates,
  };
}
