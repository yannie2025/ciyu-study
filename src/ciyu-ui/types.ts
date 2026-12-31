/**
 * 词屿 (Ciyu) Obsidian 插件 UI — 数据结构、Props 与事件回调契约
 * 供业务逻辑层（Codex）直接对接，不依赖预览环境。
 */

export type CiyuTabId = 'lookup' | 'vocabulary' | 'review' | 'archive' | 'dictionaries' | 'exams' | 'settings';

export type LookupStatus = 'empty' | 'loading' | 'miss' | 'error' | 'success' | 'reverse';
export type LookupQueryKind = 'word' | 'phrase' | 'sentence';

export interface WordSense {
  partOfSpeech: string;
  meaningZh: string;
  /** 结合当前上下文智能命中的本句最贴切义项 */
  isContextMatch?: boolean;
  /** 本句义判断依据（如「本句作动词」「搭配 address issue」） */
  contextReason?: string;
}

export interface SentenceClauseSegment {
  role: string;
  text: string;
  note: string;
}

export interface SentenceBreakdownKeyword {
  word: string;
  phonetic?: string;
  meaningZh: string;
  inVocabulary?: boolean;
}

export interface SentenceBreakdownState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  source: 'ai' | 'offline';
  trunkEn?: string;
  trunkZh?: string;
  clauses: SentenceClauseSegment[];
  keyWords: SentenceBreakdownKeyword[];
  grammarTip?: string;
  errorMessage?: string;
}

export interface TodayHubData {
  /** 今日学习环进度（0-100） */
  ringPct: number;
  todayCollectedCount: number;
  todayReviewedCount: number;
  dailyGoalWords: number;
  dueVocabCount: number;
  dueVocabEtaMin: number;
  dueMistakeCount: number;
  streakDays: number;
  /** 连续打卡 >= 2 天且今日尚未行动时为 true */
  streakAtRisk?: boolean;
  /** 若已设置目标考期且未过期，距考试剩余天数 */
  examDaysLeft?: number;
  resumeExam?: {
    paperId: string;
    paperTitle: string;
    answeredCount: number;
    totalCount: number;
    lastSection?: ExamPaperSectionId;
  } | null;
}

export interface ExamWritingGradeResult {
  status: 'idle' | 'loading' | 'ready' | 'error';
  kind: 'writing' | 'translation';
  source: 'ai' | 'offline';
  score?: number;
  maxScore?: number;
  bandLabel?: string;
  summary?: string;
  issues: Array<{ original: string; fix: string; reason: string }>;
  upgrades: Array<{ original: string; upgraded: string; note?: string }>;
  expressions: Array<{ phrase: string; meaningZh: string; inVocabulary?: boolean }>;
  wordCount?: number;
  errorMessage?: string;
}

export interface VocabMilestoneData {
  masteredCount: number;
  totalCount: number;
  currentTier: number;
  nextTier: number;
  pct: number;
}

export interface ExamPaperScoreSummary {
  latestScore: number;
  bestScore: number;
  prevScore?: number;
  deltaFromPrev?: number;
  attemptCount: number;
  isNewBest?: boolean;
}

export interface RetentionTrendPoint {
  date: string;
  label: string;
  reviewed: number;
  passed: number;
  retentionPct: number | null;
}

export interface RetentionTrendSummary {
  windowDays: number;
  points: RetentionTrendPoint[];
  avgRetentionPct: number;
  activeDaysCount: number;
  totalReviews: number;
  currentMastered: number;
}

export interface WeeklyInsightReport {
  weekRangeLabel: string;
  newWordsCount: number;
  reviewedCount: number;
  masteryRatePct: number;
  streakDays: number;
  examAttemptsCount: number;
  milestone?: VocabMilestoneData;
  trend30d?: RetentionTrendSummary | null;
  weakestSection?: {
    label: string;
    wrongCount: number;
    tip: string;
  } | null;
  stubbornWords: Array<{
    id: string;
    word: string;
    meaningZh: string;
    lapses: number;
    lookupCount: number;
  }>;
}

export interface WordDerivative {
  word: string;
  partOfSpeech: string;
  meaningZh?: string;
}

export interface WordCollocation {
  phrase: string;
  meaningZh: string;
}

export interface WordEtymology {
  morphemes: string[];
  explanation: string;
}

export interface BilingualExample {
  en: string;
  zh: string;
  highlight?: string;
}

export interface ArchiveMatchRef {
  date: string;
  notePath: string;
  term: string;
  blockId?: string;
  line?: number;
  isToday?: boolean;
}

export interface WordMorphemeModuleItem {
  id: string;
  kind: 'root' | 'derivative';
  label: string;
  meaningZh?: string;
  rawText: string;
  selected: boolean;
}

export interface WordEtymologyCognate {
  word: string;
  meaningZh: string;
  tag?: string;
  inVocabulary?: boolean;
}

export interface WordEtymologyMorpheme {
  role: 'prefix' | 'root' | 'suffix' | 'stem' | 'compound';
  form: string;
  variants?: string[];
  meaningZh: string;
  cognates?: WordEtymologyCognate[];
}

export interface WordEtymologyChainStep {
  lang: string;
  term: string;
  glossZh: string;
}

export interface WordEtymologyDetail {
  word: string;
  etymologyType: 'affixed' | 'compound' | 'single_root' | 'proper_noun' | 'onomatopoeia' | 'unknown';
  originLang: string;
  confidence: 'high' | 'medium' | 'low';
  source: 'offline-curated' | 'offline-root' | 'ai-grounded' | 'ai-unverified';
  verified: boolean;
  guardLabel?: string;
  morphemes: WordEtymologyMorpheme[];
  chain: WordEtymologyChainStep[];
  memoryHook?: string;
}

export interface WordMorphemeAssistState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  modelName?: string;
  errorMessage?: string;
  items: WordMorphemeModuleItem[];
  etymology?: WordEtymologyDetail | null;
}

export type WordMindMapGroup = 'syn' | 'ant' | 'fam' | 'assoc';
export type WordMindMapInsertFormat = 'list' | 'mermaid';

export interface WordMindMapNode {
  id: string;
  group: WordMindMapGroup;
  word: string;
  phonetic?: string;
  cue: string;
  tag?: string;
  selected: boolean;
  inVocabulary?: boolean;
  inDerivatives?: boolean;
}

export interface WordMindMapState {
  status: 'idle' | 'ready' | 'loading-ai';
  word: string;
  meaningCue?: string;
  source?: string;
  aiEnhanced?: boolean;
  trail: string[];
  nodes: WordMindMapNode[];
}

export type NounCountabilityTag = 'cn' | 'un';
export type NounCountabilityBadge = 'cn' | 'un' | 'cn/un';

export interface NounCountabilityScenario {
  id: string;
  tag: NounCountabilityTag;
  meaningZh: string;
  usage?: string;
  example?: string;
  selected: boolean;
}

export interface NounCountabilityState {
  badge: NounCountabilityBadge;
  pluralForm?: string;
  contextHint?: {
    tag: NounCountabilityTag;
    reason: string;
  } | null;
  source: 'curated' | 'dict' | 'ai';
  aiLoading?: boolean;
  aiEnhanced?: boolean;
  scenarios: NounCountabilityScenario[];
}

export interface AudioClipRef {
  paperId: string;
  paperTitle?: string;
  startSec: number;
  endSec: number;
  sentenceEn?: string;
}

export interface WordMetaInfo {
  collinsStar: number;
  examTags: string[];
  freqRank: number;
  examMask?: number;
}

export interface KnownWordAnchor {
  word: string;
  meaningZh: string;
  relation: string;
}

export interface CardEncounterRef {
  sentence: string;
  source: string;
  noteTitle?: string;
  at: number;
}

export interface WordOfDayItem {
  date: string;
  term: string;
  phonetic?: string;
  partOfSpeech?: string;
  meaningZh: string;
  collinsStar?: number;
  examTags?: string[];
}

export interface NoteAuditSummary {
  notePath: string;
  noteTitle: string;
  wordCount: number;
  uniqueCount: number;
  dueVocabCount: number;
  advancedNewCount: number;
}

export interface ReviewForecastDay {
  date: string;
  label: string;
  count: number;
  isToday: boolean;
  isPeak: boolean;
}

export type WordWiseLevel = 'off' | 'vocab' | 'cet6' | 'cet4';

export interface ConfusableWordItem {
  word: string;
  pos: string;
  gloss: string;
  clue: string;
}

export interface ConfusableWordGroup {
  title: string;
  tip: string;
  matchedWord: string;
  items: ConfusableWordItem[];
}

export interface InlinePeekWordResult {
  word: string;
  phonetic?: string;
  meaningZh: string;
  inVocabulary?: boolean;
}

export interface WordEntry {
  id: string;
  term: string;
  kind: LookupQueryKind;
  phonetic?: string;
  phoneticUs?: string;
  phoneticUk?: string;
  partsOfSpeech: string[];
  senses: WordSense[];
  derivatives: WordDerivative[];
  collocations: WordCollocation[];
  etymology?: WordEtymology;
  examples: BilingualExample[];
  sourceSentence?: string;
  sourceNotePath?: string;
  note?: string;
  lookupProvider?: string;
  forms?: string[];
  audioClip?: AudioClipRef;
  isPlayingAudioClip?: boolean;
  wordMeta?: WordMetaInfo | null;
  knownAnchors?: KnownWordAnchor[];
  /** 跨笔记多语境遇词轨迹（Adelman et al. 2006 语境多样性） */
  encounters?: CardEncounterRef[];
  /** 「熟词遭遇战」跨场景记忆回响（曾查/收藏/错过的温和私人记忆锚点） */
  memoryEcho?: {
    encounterCount: number;
    lastSource?: string;
    reviewReps?: number;
    lapses?: number;
    lastReviewedDaysAgo?: number;
  } | null;
  /** 预测试盲猜磨砂遮罩（Laufer & Hulstijn 2001 / Kornell & Bjork 2009） */
  pretestBlurGloss?: boolean;
  /** 当前是否开启行间伴读（用于展示「已认识 · 不再标」快捷项） */
  wordWiseActive?: boolean;
  inVocabulary?: boolean;
  savedToday?: boolean;
  savedArchiveSig?: string;
  archivedMatch?: ArchiveMatchRef | null;
  morphemeAssist?: WordMorphemeAssistState | null;
  wordMindMap?: WordMindMapState | null;
  nounCountability?: NounCountabilityState | null;
  /** 是否正在流式输出译文（供 ResultCard 局部精准更新文本节点、零整卡闪烁） */
  isStreaming?: boolean;
  /** 长难句结构拆解（主干/从句/核心生词） */
  sentenceBreakdown?: SentenceBreakdownState | null;
  /** 若来自真题划词，标记精确来源（如「2026-06 六级卷一 · 阅读」） */
  examSourceLabel?: string;
  /** 离线易混词 3 秒辨析卡（四六级/考研高频陷阱词） */
  confusableGroup?: ConfusableWordGroup | null;
}

export interface WordEntryEditPatch {
  meaningSummary: string;
  sourceSentence: string;
  note: string;
  roots?: string[];
  derivatives?: string[];
}

/* ==================== 结果卡（查词 & 划词复用） ==================== */

export interface ResultCardProps {
  entry: WordEntry;
  targetNotePath: string;
  detailsExpanded?: boolean;
  isSpeaking?: boolean;
  compact?: boolean;
}

export type NativeDictionary = 'youdao' | 'easydict' | 'apple';

export interface ResultCardCallbacks {
  onSpeak?: (entry: WordEntry) => void;
  onPlayAudioClip?: (clip: AudioClipRef) => void;
  onNativeLookup?: (term: string, provider: NativeDictionary) => void;
  onEnrich?: (entry: WordEntry) => void;
  onToggleDetails?: (expanded: boolean) => void;
  onEditAll?: (entry: WordEntry) => void;
  onEditEntry?: (entryId: string, patch: WordEntryEditPatch) => void;
  onInsertToNote?: (entry: WordEntry, targetNotePath: string) => void;
  onAddToVocabulary?: (entry: WordEntry) => void | boolean | Promise<void | boolean>;
  onSaveToToday?: (entry: WordEntry) => void | boolean | Promise<void | boolean>;
  /** 一键收词（同步加入生词本 + 记入今日归档，消除保存路径犹豫） */
  onQuickCollect?: (entry: WordEntry) => void | boolean | Promise<void | boolean>;
  /** 拆解长难句（主干 / 从句 / 核心生词） */
  onAnalyzeSentenceBreakdown?: (entry: WordEntry) => void;
  /** 将长难句拆解出的核心生词一键收入生词本（绑定当前来源句） */
  onQuickCollectKeyword?: (word: string, sourceSentence?: string) => void;
  onOpenArchiveMatch?: (match: ArchiveMatchRef) => void;
  onToggleMorphemeModule?: (entryId: string, itemId: string) => void;
  onToggleAllMorphemeModules?: (entryId: string, selected: boolean) => void;
  onRetryMorphemeAssist?: (entry: WordEntry) => void;
  onAddSelectedMorphemes?: (entry: WordEntry, target: 'note' | 'archive') => void;
  onQuickCollectCognate?: (word: string, meaningZh?: string) => void;
  onRemoveCognate?: (word: string) => void;
  onBatchCollectCognates?: (cognates: Array<{ word: string; meaningZh?: string }>) => void;
  onSaveEtymologyToNote?: (entry: WordEntry, target: 'note' | 'archive') => void;
  onJumpWord?: (word: string) => void;
  onJumpMindMapWord?: (word: string) => void;
  onToggleMindMapNode?: (entryId: string, nodeId: string) => void;
  onToggleMindMapDerivative?: (entryId: string, nodeId: string) => void;
  onToggleAllMindMapNodes?: (entryId: string, selected: boolean, groups?: WordMindMapGroup[]) => void;
  onInsertSelectedMindMap?: (
    entry: WordEntry,
    target: 'note' | 'archive',
    format: WordMindMapInsertFormat,
    visibleGroups?: WordMindMapGroup[]
  ) => void;
  onQuickAddMindMapWord?: (word: string) => void;
  onDivergeMindMapAi?: (entry: WordEntry) => void;
  onOpenMindMapFullscreen?: () => void;
  onToggleCountabilityScenario?: (entryId: string, scenarioId: string) => void;
  onToggleAllCountabilityScenarios?: (entryId: string, selected: boolean) => void;
  onInsertSelectedCountability?: (entry: WordEntry, target: 'note' | 'archive') => void;
  onAnalyzeCountabilityAi?: (entry: WordEntry) => void;
  onOpenTargetNote?: (notePath: string) => void;
  /** 译文/例句内点任意英文词 0ms 离线微气泡速览 */
  onPeekWord?: (word: string) => Promise<InlinePeekWordResult | null>;
  /** 朗读指定单词（供内嵌微气泡调用） */
  onSpeakWord?: (word: string) => void;
  onOpenSourceNote?: (notePath: string) => void;
  onMarkWordWiseKnown?: (term: string) => void;
}

/* ==================== 1. 查词侧栏 ==================== */

export interface LookupOcrResult {
  text: string;
  words: string[];
  sourceLabel?: string;
}

export type ReversePosBucket = 'n.' | 'v.' | 'adj.' | 'adv.' | 'other';

export interface ReverseLookupItem {
  word: string;
  phonetic?: string;
  pos?: string;
  posBucket: ReversePosBucket;
  meaningZh: string;
  matchedSegment?: string;
  matchTier: 'exact' | 'core' | 'related' | 'domain';
  inExamPack?: boolean;
  inVocabulary?: boolean;
}

export interface PinyinCandidate {
  zh: string;
  pinyin: string;
  formattedPinyin?: string;
  hitCount: number;
}

export interface ReverseLookupResult {
  query: string;
  tokens: string[];
  totalCount: number;
  exactCount: number;
  items: ReverseLookupItem[];
  pinyinSourceQuery?: string;
  pinyinFormatted?: string;
  pinyinCandidates?: PinyinCandidate[];
}

export interface LookupSuggestion {
  word: string;
  phonetic?: string;
  meaningZh?: string;
  matchKind?: 'exact' | 'prefix' | 'correction' | 'reverse' | 'pinyin';
  pinyinZh?: string;
}

export interface LookupViewProps {
  query: string;
  status: LookupStatus;
  result?: WordEntry | null;
  reverseResult?: ReverseLookupResult | null;
  reverseBackQuery?: string | null;
  reverseBackCount?: number;
  mindMapBackWord?: string | null;
  mindMapRootWord?: string | null;
  lookupBackWord?: string | null;
  errorMessage?: string;
  errorDetail?: string;
  checkingDictionary?: boolean;
  sentenceTranslation?: boolean;
  nativeError?: string;
  recentQueries: string[];
  suggestions?: LookupSuggestion[];
  suggestionsKind?: 'prefix' | 'correction' | 'reverse' | 'pinyin';
  suggestionsTotalCount?: number;
  suggestionsPinyinZh?: string;
  suggestionsPinyinFormatted?: string;
  suggestionsPinyinCandidates?: PinyinCandidate[];
  targetNotePath: string;
  detailsExpanded?: boolean;
  isSpeaking?: boolean;
  activeModelName?: string;
  ocrBusy?: boolean;
  ocrResult?: LookupOcrResult | null;
  wordOfDay?: WordOfDayItem | null;
  noteAudit?: NoteAuditSummary | null;
  /** 今日摘要数据（到期复习 / 上次真题 / 到期错题 / 今日完成度环） */
  todayHub?: TodayHubData | null;
  /** 新用户 30 秒极速开箱卡（仅零词条且未完成开箱时展示） */
  showOnboarding?: boolean;
  onboardingExamGoal?: 'cet6' | 'cet4' | 'general';
  onboardingDailyGoal?: number;
}

export interface LookupViewCallbacks extends ResultCardCallbacks {
  onQueryChange?: (query: string) => void;
  onSearch?: (query: string) => void;
  onPickPinyinCandidate?: (zh: string, openFull?: boolean) => void;
  onInspectReverseWord?: (word: string) => void;
  onReturnToReverse?: () => void;
  onReturnToPreviousWord?: () => void;
  onQuickAddReverseWord?: (word: string) => void;
  onQuickAddReverseWordsBatch?: (words: string[]) => void | Promise<void>;
  onClearQuery?: () => void;
  onRemoveRecentQuery?: (query: string) => void;
  onClearRecentQueries?: () => void;
  onCancelSearch?: () => void;
  onRetrySearch?: (query: string) => void;
  onQuickTranslate?: (query: string) => void;
  onTranslateSentence?: (query: string) => void;
  onSpeakQuery?: (query: string) => void;
  onOpenSettings?: () => void;
  onManualEntry?: () => void;
  onCaptureImageOcr?: () => void;
  onPasteImageOcr?: (bytes: Uint8Array) => void;
  onDismissOcrResult?: () => void;
  onArchiveWordOfDay?: (item: WordOfDayItem) => void;
  onOpenNoteAuditImport?: () => void;
  onHubStartReview?: () => void;
  onHubResumeExam?: (paperId: string, section?: ExamPaperSectionId) => void;
  onHubStartDueMistakes?: () => void;
  onCompleteOnboarding?: (opts: { examGoal: 'cet6' | 'cet4' | 'general'; dailyGoalWords: number }) => void;
  onDismissOnboarding?: () => void;
}

/* ==================== 2. 划词浮窗 ==================== */

export interface SelectionPopoverProps extends ResultCardProps {
  visible: boolean;
  selectionLabel?: string;
  /** 是否默认以 2 行极轻随读微浮条展开，不遮挡文章正文 */
  miniBarMode?: boolean;
}

export interface SelectionPopoverCallbacks extends ResultCardCallbacks {
  onClose?: () => void;
  onPinToSidebar?: (entry: WordEntry) => void;
  onDragMove?: (position: { x: number; y: number }) => void;
  onToggleMiniBarMode?: (miniBar: boolean) => void;
}

/* ==================== 3. 生词本列表 ==================== */

export interface PhoneticBreakdownItem {
  chunk: string;
  ipa?: string;
  type?: string;
  tip: string;
}

export interface SoundCardMeta {
  misheard?: string;
  causes?: string[];
  phoneticTips?: PhoneticBreakdownItem[];
  sentenceId?: string;
}

export interface SentencePhoneticBreakdownState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  source?: 'ai' | 'offline';
  items?: PhoneticBreakdownItem[];
  error?: string;
}

export interface SaveSoundCardPayload {
  paperId: string;
  paperTitle: string;
  sentenceId: string;
  sentenceEn: string;
  translationZh: string;
  startSec: number;
  endSec: number;
  misheard?: string;
  causes?: string[];
  phoneticTips?: PhoneticBreakdownItem[];
}

export interface VocabularyItem {
  id: string;
  word: string;
  phonetic?: string;
  partOfSpeech: string;
  meaningZh: string;
  countability?: string[];
  sourceSentence?: string;
  sourceNotePath?: string;
  sourceNoteTitle?: string;
  searchableDetails?: string[];
  audioClip?: AudioClipRef;
  soundCard?: SoundCardMeta;
  isPlayingAudioClip?: boolean;
  isSpeaking?: boolean;
  nextReviewLabel: string;
  dueToday: boolean;
  createdAt: string;
}

export interface VocabularyDraft {
  word: string;
  phonetic: string;
  partOfSpeech: string;
  meaningZh: string;
  sourceNotePath: string;
  sourceSentence: string;
}

export type StudyTypographyPresetId =
  | 'memory-editorial'
  | 'apple-clean'
  | 'book-serif'
  | 'mono-focus';

export interface StudyTypographySettings {
  preset: StudyTypographyPresetId;
  termSize: number;
  bodySize: number;
  lineHeight: number;
}

export type StudyDocFormat = 'pdf' | 'docx' | 'ppt-images' | 'pptx';

export interface VocabularyViewProps {
  items: VocabularyItem[];
  searchQuery: string;
  dueTodayCount: number;
  typography?: StudyTypographySettings;
}

export interface VocabularyViewCallbacks {
  onSpeak?: (term: string) => void;
  onPlayAudioClip?: (clip: AudioClipRef) => void;
  onSearchChange?: (query: string) => void;
  onAddItem?: (draft: VocabularyDraft) => void | Promise<void>;
  onAutoFillDraft?: (word: string) => Promise<Partial<VocabularyDraft> | null>;
  onOpenQuickImport?: () => void;
  onEditItem?: (id: string, draft: VocabularyDraft, opened?: VocabularyDraft) => void | Promise<void>;
  onEditItemDetails?: (id: string, draft: VocabularyDraft, opened: VocabularyDraft, onSaved: () => void) => void;
  onDeleteItem?: (id: string) => void;
  onDeleteItemsBatch?: (ids: string[]) => void | Promise<void>;
  onPromoteItemsDue?: (ids: string[]) => void | Promise<void>;
  onStartWarmupReview?: () => void;
  onOpenSourceNote?: (notePath: string) => void;
  onStartReview?: () => void;
  onExportAnki?: () => void;
  onInspectWord?: (word: string, id: string) => void;
  onChangeTypography?: (next: StudyTypographySettings) => void;
  exportOwner?: object;
  onExportDocument?: (format: StudyDocFormat, signal?: AbortSignal) => void | Promise<void>;
  onImportDocument?: (fileName: string, bytes: Uint8Array) => void | Promise<void>;
}

/* ---------- 生词本三合一快捷批量导入弹窗 ---------- */

export type VocabImportTab = 'paste_list' | 'import_file' | 'from_notes';

export interface VocabImportCandidate {
  id: string;
  selected: boolean;
  word: string;
  phonetic: string;
  partOfSpeech: string;
  meaningZh: string;
  sourceSentence?: string;
  sourceNotePath?: string;
  forms?: string[];
  derivatives?: string[];
  phrases?: string[];
  roots?: string[];
  examples?: string[];
  /** 'dict': 离线词库自动补全；'parsed': 文件/文本自带释义；'missing': 待补全释义；'duplicate': 已在生词本 */
  matchStatus: 'dict' | 'parsed' | 'missing' | 'duplicate';
  providerLabel?: string;
}

export interface VocabVaultNoteSource {
  path: string;
  title: string;
  category: 'archive' | 'study' | 'note';
  totalEntries: number;
  newEntries: number;
  selected: boolean;
}

export interface VocabQuickImportModalProps {
  open: boolean;
  activeTab: VocabImportTab;
  pasteText: string;
  uploadedFileName?: string;
  candidates: VocabImportCandidate[];
  noteSources: VocabVaultNoteSource[];
  busy?: boolean;
  aiAvailable?: boolean;
  statusMessage?: string;
  errorMessage?: string;
}

export interface VocabQuickImportModalCallbacks {
  onClose?: () => void;
  onTabChange?: (tab: VocabImportTab) => void;
  onPasteTextChange?: (text: string) => void;
  onParsePasteList?: (rawText: string) => void;
  onUploadFiles?: (files: FileList) => void;
  onToggleCandidate?: (id: string, selected: boolean) => void;
  onSelectAllValidCandidates?: (selected: boolean) => void;
  onUpdateCandidateMeaning?: (id: string, meaningZh: string) => void;
  onAiFillMissing?: () => void;
  onConfirmImportCandidates?: () => void;
  onToggleNoteSource?: (path: string, selected: boolean) => void;
  onSelectAllNoteSources?: (selected: boolean) => void;
  onRefreshNoteSources?: () => void;
  onConfirmImportFromNotes?: () => void;
}

/* ==================== 4. 今日复习 ==================== */

export type ReviewMode = 'word' | 'cloze' | 'listen' | 'spell';
export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';
export type ReviewSessionStatus = 'active' | 'empty' | 'completed';
export type ReviewSchedulerMode = 'fsrs' | 'classic';

export interface ReviewIntervalHints {
  again: string;
  hard: string;
  good: string;
  easy: string;
}

export interface ReviewCardItem {
  id: string;
  word: string;
  phonetic?: string;
  partOfSpeech: string;
  meaningZh: string;
  countability?: string[];
  sourceSentence: string;
  maskedSentence?: string;
  sourceNotePath?: string;
  sourceNoteTitle?: string;
  audioClip?: AudioClipRef;
  soundCard?: SoundCardMeta;
  intervals: ReviewIntervalHints;
  /** FSRS-6 当前可提取性百分比（0–100），新词为 null */
  retrievabilityPct?: number | null;
  /** FSRS-6 当前记忆稳定度（天） */
  stabilityDays?: number;
  /** 是否属于本轮遗忘回炉卡（Successive Relearning） */
  isRelearn?: boolean;
  /** 是否刚跨过初学/巩固睡眠边界（Mazza et al. 2016） */
  overnightConsolidated?: boolean;
  /** 两阶段语境策略：'anchor'（早期锚定初遇句）或 'variation'（后期多语境/真题轮换） */
  contextStage?: 'anchor' | 'variation';
  /** 当前挖空句来源说明（如「初遇原句」「真题语境 · 2025年6月 六级」） */
  contextSourceLabel?: string;
}

export interface ReviewSessionSummary {
  totalReviewed: number;
  againCount: number;
  hardCount: number;
  goodCount: number;
  easyCount: number;
}

export interface ReviewViewProps {
  status: ReviewSessionStatus;
  mode: ReviewMode;
  revealed: boolean;
  currentIndex: number;
  totalCount: number;
  currentCard?: ReviewCardItem | null;
  /** 10 词微冲刺进度（Goal-Gradient Hypothesis · Kivetz et al. 2006） */
  sprintSize?: number;
  sprintCurrent?: number;
  summary?: ReviewSessionSummary;
  nextUpcomingHint?: string;
  isSpeaking?: boolean;
  isPlayingAudioClip?: boolean;
  forecast7d?: ReviewForecastDay[];
  /** 本轮仍待回炉巩固的遗忘卡数量 */
  relearnPendingCount?: number;
  /** S2D2 正向努力反馈（如回炉成功/克服模糊后的记忆稳定度增幅） */
  effortFeedback?: string;
  /** 跨夜睡眠巩固提示（今日新学/首轮巩固提示） */
  sleepConsolidationHint?: string;
  /** 可选目标考期收敛提示（如「距考期 42 天 · 间隔已自动收敛」） */
  examCountdownLabel?: string;
  /** 连续打卡天数（完成页 / 空态激励） */
  streakDays?: number;
  /** 今日学习环进度（0-100） */
  todayRingPct?: number;
  /** 生词本总词数（用于决定是否可开启「抢先热身 5 词」） */
  totalVocabCount?: number;
  /** 到期错题数（完成页 / 空态顺手接力） */
  dueMistakeCount?: number;
  /** 进行中的未交卷真题标题（完成页顺手接力） */
  resumeExamTitle?: string;
  /** 稳固词汇里程碑进度（50 -> 100 -> 200 -> 500 -> 1000） */
  vocabMilestone?: VocabMilestoneData | null;
  /** 近 14/30 天记忆保持率走势（方案 6） */
  trend30d?: RetentionTrendSummary | null;
  /** 是否允许撤销上一张卡片的评分 */
  canUndoLastRating?: boolean;
}

export interface ReviewViewCallbacks {
  onChangeMode?: (mode: ReviewMode) => void;
  onReveal?: () => void;
  onRate?: (cardId: string, rating: ReviewRating) => void;
  onUndoLastRating?: () => void;
  onEditCard?: (cardId: string) => void;
  onSpeak?: (word: string) => void;
  onPlayAudioClip?: (clip: AudioClipRef, rate?: number) => void;
  onOpenSourceNote?: (notePath: string) => void;
  onRestartPractice?: () => void;
  onStartWarmupReview?: () => void;
  onGoToDueMistakes?: () => void;
  onResumeExam?: () => void;
  onGoToVocabulary?: () => void;
}

/* ==================== 5. 每日归档 ==================== */

export interface DailyArchiveItem {
  id: string;
  term: string;
  meaningZh: string;
  phonetic?: string;
  partOfSpeech?: string;
  roots?: string[];
  derivatives?: string[];
  blockId?: string;
  line?: number;
  timeLabel: string;
  inVocabulary?: boolean;
}

export interface DailyArchiveGroup {
  date: string;
  displayLabel: string;
  notePath: string;
  entries: DailyArchiveItem[];
}

export interface ArchiveViewProps {
  groups: DailyArchiveGroup[];
  typography?: StudyTypographySettings;
  /** 点完「定位词块」后记录的跳转前原笔记，支持一键返回 */
  returnTarget?: {
    path: string;
    title: string;
    jumpedEntryId?: string;
  } | null;
  /** 本周词屿简报（Apple Health 风格周报 + 顽固词一键狙击） */
  weeklyReport?: WeeklyInsightReport | null;
}

export interface ArchiveMorphemeSuggestionResult {
  roots: string[];
  derivatives: string[];
  sourceLabel?: string;
}

export interface ArchiveViewCallbacks {
  onOpenArchiveNote?: (date: string, notePath: string) => void;
  onSelectEntry?: (term: string, notePath: string, entryId: string) => void;
  onSpeak?: (term: string) => void;
  onAddToVocabulary?: (item: DailyArchiveItem, notePath: string) => Promise<void> | void;
  onJumpToEntryBlock?: (item: DailyArchiveItem, notePath: string) => void;
  onReturnToOriginNote?: () => void;
  onDeleteEntryBlock?: (item: DailyArchiveItem, notePath: string) => Promise<void> | void;
  onUpdateEntryMeta?: (
    notePath: string,
    term: string,
    patch: { roots: string[]; derivatives: string[] }
  ) => Promise<void> | void;
  onSuggestEntryMorphemes?: (
    term: string,
    options?: {
      forceRefresh?: boolean;
      signal?: AbortSignal;
      onPartial?: (partial: ArchiveMorphemeSuggestionResult) => void;
    }
  ) => Promise<ArchiveMorphemeSuggestionResult>;
  onChangeTypography?: (next: StudyTypographySettings) => void;
  exportOwner?: object;
  onExportDocument?: (format: StudyDocFormat, signal?: AbortSignal) => void | Promise<void>;
  onImportDocument?: (fileName: string, bytes: Uint8Array) => void | Promise<void>;
  onStartStubbornReview?: (cardIds: string[]) => void;
}

/* ==================== 6. 模型设置 ==================== */

export type OllamaConnectionStatus = 'connected' | 'checking' | 'disconnected' | 'error';

export interface OllamaModelOption {
  id: string;
  name: string;
  sizeLabel: string;
  recommendation: string;
  installed: boolean;
}

export interface ModelDownloadState {
  status: 'idle' | 'downloading' | 'completed' | 'error';
  modelId?: string;
  progressPercent: number;
  downloadedLabel?: string;
  speedLabel?: string;
  errorMessage?: string;
}

export interface TranslationTestState {
  status: 'idle' | 'running' | 'success' | 'error';
  sampleText: string;
  outputText?: string;
  latencyMs?: number;
  errorMessage?: string;
}

export type CiyuColorThemeId =
  | 'system'
  | 'obsidian'
  | 'apple-light'
  | 'apple-dark'
  | 'custom';

export interface CiyuCustomThemeColors {
  accent: string;
  canvasBg: string;
  surfaceBg: string;
  textPrimary: string;
}

export interface CiyuUiPreferences {
  liquidGlass: boolean;
  reducedTransparency: boolean;
  reducedMotion: boolean;
  edgeRefraction: boolean;
  /** Liquid Glass 不透明度百分比（20–100，默认 68） */
  glassOpacity?: number;
  colorTheme?: CiyuColorThemeId;
  customTheme?: CiyuCustomThemeColors;
  /** 可选英文辞书衬线排版（默认关闭，仅用于英文词头/例句/长文） */
  englishSerif?: boolean;
}

export interface DiscoveredModel {
  provider: 'ollama' | 'openai';
  port: number;
  model: string;
  label: string;
}

export type SpeechEngineMode = 'human' | 'system';
export type SpeechAccent = 'us' | 'uk';

export type SettingsCategoryId =
  | 'hotkeys'
  | 'appearance'
  | 'dictionaries'
  | 'speech'
  | 'model'
  | 'vault'
  | 'about';

export interface HotkeyBindingItem {
  commandId: string;
  name: string;
  description?: string;
  hotkeys: Array<{ modifiers: string[]; key: string }>;
}

export interface PluginUpdateState {
  repo: string;
  autoCheck: boolean;
  status: 'idle' | 'checking' | 'up-to-date' | 'available' | 'updating' | 'updated' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  message?: string;
  lastCheckedAt?: string;
}

export type CloudApiPresetId = 'siliconflow' | 'zhipu' | 'deepseek' | 'custom';

export interface CloudApiConfig {
  enabled: boolean;
  preset: CloudApiPresetId;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface SettingsViewProps {
  isMobile?: boolean;
  nativeDictionaries?: boolean;
  cloudApi?: CloudApiConfig;
  /** 显式授权：仅在本机模型不可用且未启用云端 API 时，允许将选文（最多 500 字）发送至第三方公开翻译接口（默认关闭） */
  allowPublicFallbackTranslate?: boolean;
  discovery?: { status: 'idle' | 'finding' | 'ready'; models: DiscoveredModel[] };
  inference?: Pick<DiscoveredModel, 'provider' | 'port' | 'model'> | null;
  endpoint: string;
  archiveFolder?: string;
  archiveAutoAddVocab?: boolean;
  dailyGoalWords?: number;
  showStatusBarReminder?: boolean;
  useContext?: boolean;
  ipadReadingLock?: boolean;
  ipadPenOnlyLock?: boolean;
  speechEngine?: SpeechEngineMode;
  speechAccent?: SpeechAccent;
  /** 查到英文单词或短语时自动朗读一次（长句不触发） */
  autoSpeakOnLookup?: boolean;
  /** 极简词典模式：隐藏底部栏「题库」入口，仅保留 4 个核心词典/复习页签 */
  hideExamTab?: boolean;
  /** 轻触感微音效：翻卡、评分与归档时播放极轻的 WebAudio 触感提示音 */
  tactileSoundEnabled?: boolean;
  /** 诊断环形缓冲区当前条数 */
  diagLogCount?: number;
  reviewScheduler?: ReviewSchedulerMode;
  fsrsDesiredRetention?: number;
  examTargetDate?: string;
  wordWiseLevel?: WordWiseLevel;
  wordWiseKnownCount?: number;
  desktopAltHoverPeek?: boolean;
  pretestBlurVocabGloss?: boolean;
  connectionStatus: OllamaConnectionStatus;
  connectionDetail?: string;
  models: OllamaModelOption[];
  selectedModelId: string;
  download: ModelDownloadState;
  deletingModelId?: string;
  translationTest: TranslationTestState;
  preferences: CiyuUiPreferences;
  hotkeys?: HotkeyBindingItem[];
  pluginUpdate?: PluginUpdateState;
  requestedCategory?: SettingsCategoryId;
  dictionarySlot?: HTMLElement;
}

export interface SettingsViewCallbacks {
  onCustomModel?: (name: string) => void;
  onArchiveFolderChange?: (path: string) => void;
  onArchiveAutoAddVocabChange?: (enabled: boolean) => void;
  onDailyGoalWordsChange?: (goal: number) => void;
  onToggleStatusBarReminder?: (enabled: boolean) => void;
  onSetHotkey?: (commandId: string, binding: { modifiers: string[]; key: string }) => void;
  onClearHotkey?: (commandId: string) => void;
  onOpenObsidianHotkeys?: () => void;
  onGithubRepoChange?: (repo: string) => void;
  onToggleAutoCheckUpdates?: (enabled: boolean) => void;
  onCheckPluginUpdate?: () => void;
  onInstallPluginUpdate?: () => void;
  onReloadPlugin?: () => void;
  onContextChange?: (enabled: boolean) => void;
  onSpeechEngineChange?: (engine: SpeechEngineMode) => void;
  onSpeechAccentChange?: (accent: SpeechAccent) => void;
  onAutoSpeakOnLookupChange?: (enabled: boolean) => void;
  onHideExamTabChange?: (hidden: boolean) => void;
  onTactileSoundChange?: (enabled: boolean) => void;
  onCopyDiagLog?: () => void;
  onReviewSchedulerChange?: (mode: ReviewSchedulerMode) => void;
  onFsrsRetentionChange?: (retention: number) => void;
  onExamTargetDateChange?: (dateStr: string) => void;
  onWordWiseLevelChange?: (level: WordWiseLevel) => void;
  onResetWordWiseKnown?: () => void;
  onToggleDesktopAltHoverPeek?: (enabled: boolean) => void;
  onTogglePretestBlurVocabGloss?: (enabled: boolean) => void;
  onPreviewSpeech?: (sample: string) => void;
  onEndpointChange?: (endpoint: string) => void;
  onInstallOllama?: () => void;
  onCloudApiChange?: (patch: Partial<CloudApiConfig>) => void;
  onTogglePublicFallbackTranslate?: (enabled: boolean) => void;
  onTestCloudApi?: () => void;
  onCheckConnection?: () => void;
  onSelectModel?: (modelId: string) => void;
  onStartDownload?: (modelId: string) => void;
  onCancelDownload?: () => void;
  onDeleteModel?: (modelId: string) => void;
  onDiscoverModels?: () => void;
  onUseDiscovered?: (model: DiscoveredModel) => void;
  onRetryDownload?: (modelId: string) => void;
  onRunTranslationTest?: () => void;
  onRetryTranslationTest?: () => void;
  onToggleLiquidGlass?: (enabled: boolean) => void;
  onToggleReadingLock?: (enabled: boolean) => void;
  onTogglePenOnlyLock?: (enabled: boolean) => void;
  onOpenModelSettings?: () => void;
  onResizeSidebarWidth?: (widthPx: number) => void;
  onReloadApp?: () => void;
  onToggleReducedTransparency?: (enabled: boolean) => void;
  onToggleReducedMotion?: (enabled: boolean) => void;
  onToggleEdgeRefraction?: (enabled: boolean) => void;
  onGlassOpacityChange?: (opacityPercent: number) => void;
  onSelectColorTheme?: (themeId: CiyuColorThemeId) => void;
  onCustomThemeChange?: (colors: CiyuCustomThemeColors) => void;
  onToggleEnglishSerif?: (enabled: boolean) => void;
  /** 按需从插件目录异步读取完整 CHANGELOG.md，避免冷启动解析全部历史日志 */
  onLoadFullChangelog?: () => Promise<string | null>;
}

/* ==================== 7. 六级闭环学习（题库一键下载 / 忠实原卷 / 听力三模对照精听 / 错题双向块跳转） ==================== */

export type Cet6OverallStatus =
  | 'not_downloaded'
  | 'downloading'
  | 'partial'
  | 'downloaded'
  | 'error';

export type Cet6PaperStatus =
  | 'not_downloaded'
  | 'downloading'
  | 'downloaded'
  | 'error';

export type Cet6AudioAvailability =
  | 'local_ready'
  | 'link_only'
  | 'unverified_transcript'
  | 'no_audio'
  | 'audio_error';

export interface Cet6VaultPaths {
  rootFolder: string;
  examIndexNote: string;
  papersFolder: string;
  transcriptsFolder: string;
  audioFolder: string;
  readingTransFolder?: string;
  mistakeIndexNote: string;
}

export interface Cet6PaperSummary {
  id: string;
  year: string;
  month: string;
  session: string;
  setNumber: 1 | 2 | 3;
  title: string;
  status: Cet6PaperStatus;
  audioStatus: Cet6AudioAvailability;
  notePath?: string;
  transcriptNotePath?: string;
  audioFilePath?: string;
  sharedListeningWithId?: string;
  sourceUrl?: string;
  searchKeywords?: string;
  errorMessage?: string;
}

export interface Cet6SessionGroup {
  sessionId: string;
  year: string;
  month: string;
  sessionLabel: string;
  papers: Cet6PaperSummary[];
}

export type ExamLevel = 'cet6' | 'cet4';

export interface ExamBankViewProps {
  examLevel?: ExamLevel;
  vaultName: string;
  targetFolder: string;
  vaultPaths: Cet6VaultPaths;
  overallStatus: Cet6OverallStatus;
  sessions: Cet6SessionGroup[];
  selectedPaperIds: string[];
  downloadedCount: number;
  totalCount: number;
  indexNotePath?: string;
  indexAvailable: boolean;
  officialSampleAvailable?: boolean;
  officialSamplePath?: string;
  lastImportedPaperId?: string;
  lastImportedPath?: string;
  /** 刚刚完成导入时高亮展示「打开试卷」与「打开索引」 */
  justImported?: {
    count: number;
    primaryPaperId: string;
    primaryPaperTitle: string;
    indexNotePath: string;
  } | null;
  /** 重复点击已导入试卷时的防覆盖提示 */
  duplicateClickNotice?: {
    paperId: string;
    title: string;
    notePath: string;
  } | null;
  /** 最近一次批量/单套删除后的反馈与回收站撤销提示 */
  justDeleted?: {
    count: number;
    mode: 'trash' | 'permanent';
    canUndo?: boolean;
  } | null;
  progressText?: string;
  progressPercent?: number;
  errorMessage?: string;
  mistakeCount?: number;
  /** 当前级别（四级/六级）已离线下载的听力套卷数 */
  offlineAudioCount?: number;
  /** 当前级别实际存储在库内的唯一音频文件数 */
  offlineAudioUniqueCount?: number;
  /** 当前级别唯一官方音频总数（四级 11 / 六级 10） */
  offlineAudioUniqueTotal?: number;
  /** 批量下载/卸载离线听力状态 */
  audioBatchBusy?: 'downloading' | 'uninstalling' | null;
  audioBatchProgressText?: string;
  /** 当前级别已下载到库的完整阅读翻译对照套卷数 */
  readingTransInstalledCount?: number;
  /** 当前级别内置可供下载的完整阅读翻译对照总套数 */
  readingTransTotalCount?: number;
  /** 批量下载/删除阅读译文库状态 */
  readingTransBatchBusy?: 'downloading' | 'uninstalling' | null;
  readingTransBatchProgressText?: string;
  /** 进入原卷做题或听力精听时自动在 Obsidian 主阅读区以宽屏打开 */
  autoWideExam?: boolean;
}

export interface ExamBankViewCallbacks {
  onSwitchExamLevel?: (level: ExamLevel) => void;
  onTogglePaperSelect?: (paperId: string, selected: boolean) => void;
  onToggleSessionSelect?: (sessionId: string, selected: boolean) => void;
  onSelectAllPapers?: () => void;
  onSelectImportedPapers?: () => void;
  onClearSelection?: () => void;
  /** 主按钮：下载并导入文字版（自动建目录并生成索引） */
  onDownloadAndImportSelected?: (paperIds: string[]) => void;
  /** 一键下载全部 15 套 */
  onDownloadAllPapers?: () => void;
  /** 单套下载（若已导入则触发防覆盖提示并提供打开入口） */
  onDownloadSinglePaper?: (paperId: string) => void;
  /** 批量删除所选已导入真题（打开确认删除选项弹窗） */
  onRequestBatchDeletePapers?: (paperIds: string[]) => void;
  /** 单套删除已导入真题（打开确认删除选项弹窗） */
  onRequestDeleteSinglePaper?: (paperId: string) => void;
  /** 撤销移入回收站的操作 */
  onUndoLastDelete?: () => void;
  onDismissDeleteNotice?: () => void;
  onDismissDuplicateNotice?: () => void;
  onRetryFailedPapers?: (paperIds: string[]) => void;
  onPickTargetFolder?: () => void;
  onOpenBatchDownloadModal?: () => void;
  onOpenImportModal?: () => void;
  onOpenCet6Index?: () => void;
  onOpenPaperReader?: (paperId: string) => void;
  onOpenPaperListening?: (paperId: string) => void;
  onOpenPaperNote?: (paperId: string, notePath: string) => void;
  onOpenMistakeBook?: () => void;
  onOpenOfficialSample?: () => void;
  onOpenLastImported?: () => void;
  /** 一键下载当前级别（四级/六级）全部离线听力音频 */
  onBatchDownloadAudio?: (level: ExamLevel) => void;
  /** 一键卸载当前级别（四级/六级）全部离线听力音频以释放空间 */
  onBatchUninstallAudio?: (level: ExamLevel) => void;
  /** 一键下载当前级别（四级/六级）完整阅读文章翻译对照库 */
  onBatchDownloadReadingTranslations?: (level: ExamLevel) => void;
  /** 一键删除当前级别（四级/六级）完整阅读文章翻译对照库 */
  onBatchUninstallReadingTranslations?: (level: ExamLevel) => void;
  /** 在 Obsidian 主阅读区独立宽窗口中打开听力自查或试卷 */
  onOpenInWideWorkspace?: (target: 'listening' | 'paper' | 'index' | 'mistakes', paperId?: string) => void;
  /** 开关：写题库（进入原卷/精听）时自动切到主阅读区宽屏 */
  onToggleAutoWideExam?: (enabled: boolean) => void;
}

/* ---------- 批量删除真题与确定删除选项弹窗 ---------- */

export type ExamDeleteMode = 'trash' | 'permanent';

export interface ExamDeleteOptions {
  /** 'trash': 移入「词屿/回收站」安全可恢复；'permanent': 彻底从库中移除 */
  mode: ExamDeleteMode;
  /** 同步更新 真题索引.md（将对应套卷恢复为「待导入」） */
  updateIndexNote: boolean;
  /** 同时删除关联的独立听力原文与离线音频（自动保护仍被共用引用的听力） */
  deleteAssociatedMedia: boolean;
  /** 同时清理所选套卷在错题本中的记录 */
  deleteAssociatedMistakes: boolean;
  /** 彻底删除模式下的不可恢复确认勾选 */
  acknowledgePermanent: boolean;
}

export interface ExamDeleteTargetItem {
  paperId: string;
  title: string;
  session: string;
  notePath: string;
  hasTranscript?: boolean;
  hasOfflineAudio?: boolean;
  mistakeCount?: number;
}

export interface ExamDeleteConfirmModalProps {
  open: boolean;
  targets: ExamDeleteTargetItem[];
  options: ExamDeleteOptions;
  busy?: boolean;
  trashFolderLabel?: string;
  errorMessage?: string;
}

export interface ExamDeleteConfirmModalCallbacks {
  onClose?: () => void;
  onOptionsChange?: (nextOptions: ExamDeleteOptions) => void;
  onConfirmDelete?: (paperIds: string[], options: ExamDeleteOptions) => void;
}

/* ---------- 下载与高级导入弹窗 ---------- */

export type ExamModalTab = 'batch_download' | 'import_exam';

export interface LocalImportFileItem {
  id: string;
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  tooLarge?: boolean;
  invalidExt?: boolean;
}

export interface FailedPaperRecord {
  paperId: string;
  title: string;
  reason: string;
}

export interface ExamModalProps {
  open: boolean;
  activeTab: ExamModalTab;
  vaultName: string;
  targetFolder: string;
  folderError?: string;
  sessions: Cet6SessionGroup[];
  selectedPaperIds: string[];
  busy: boolean;
  progressStatus?: 'idle' | 'running' | 'partial_error' | 'error' | 'completed';
  progressLabel?: string;
  progressPercent?: number;
  failedPapers: FailedPaperRecord[];
  officialSample: {
    installed: boolean;
    ocrSupported: boolean;
    statusText?: string;
  };
  directUrl: string;
  directUrlError?: string;
  selectedLocalFiles: LocalImportFileItem[];
  importError?: string;
}

export interface ExamModalCallbacks {
  onClose?: () => void;
  onTabChange?: (tab: ExamModalTab) => void;
  onTargetFolderChange?: (folder: string) => void;
  onPickTargetFolder?: () => void;
  onTogglePaper?: (paperId: string, checked: boolean) => void;
  onToggleSession?: (sessionId: string, checked: boolean) => void;
  onSelectAllPapers?: () => void;
  onSelectImportedPapers?: () => void;
  onClearAllPapers?: () => void;
  onStartBatchDownload?: (paperIds: string[], targetFolder: string) => void;
  onRequestBatchDeletePapers?: (paperIds: string[]) => void;
  onRetryFailedPapers?: (paperIds: string[], targetFolder: string) => void;
  onImportOfficialSample?: (targetFolder: string) => void;
  onDirectUrlChange?: (url: string) => void;
  onImportFromUrl?: (url: string, targetFolder: string) => void;
  onChooseLocalFiles?: (files: FileList) => void;
  onRemoveLocalFile?: (fileId: string) => void;
  onImportLocalFiles?: (targetFolder: string) => void;
}

/* ---------- 听力播放与三模对照逐段精听 ---------- */

export type ListeningSectionId = 'A' | 'B' | 'C';
export type ListeningPlaybackRate = 0.75 | 0.85 | 1 | 1.1 | 1.25 | 1.5;
export type ListeningAudioState =
  | 'ready'
  | 'audio_error'
  | 'link_only'
  | 'no_audio'
  | 'unverified_transcript';

/** 听力原文对照三模式：盲听 / 英文对照 / 中英对照 */
export type ListeningTranscriptMode = 'blind' | 'en' | 'bilingual';
/** 窄侧栏三视图切换：题目 / 原文 / 中英（切换保留播放进度与当前段落） */
export type ListeningNarrowPane = 'questions' | 'en' | 'bilingual';
/** 时间戳粒度：句级 / 段落级 / 无时间戳 */
export type ListeningTimestampLevel = 'sentence' | 'paragraph' | 'none';

export interface ListeningSentenceUnit {
  id: string;
  startSec?: number;
  endSec?: number;
  timeLabel?: string;
  en: string;
  zh?: string;
}

export interface ListeningTranscriptSegment {
  id: string;
  speaker: string;
  speakerRole?: 'a' | 'b' | 'narrator';
  startSec?: number;
  endSec?: number;
  timeLabel?: string;
  textEn: string;
  translationZh?: string;
  /** 句级时间戳精细拆句（可选：无句级时间戳时按整段渲染） */
  sentences?: ListeningSentenceUnit[];
  /** 关联题号（用于原文跳到对应题组） */
  questionNumbers?: number[];
}

export interface ExamChoiceQuestion {
  number: number;
  /** 稳定的 Obsidian 原题块 ID，例如 cet6-202606-1-q1 */
  blockId: string;
  stem: string;
  options: ReadonlyArray<{ key: 'A' | 'B' | 'C' | 'D'; text: string }>;
  selectedKey?: 'A' | 'B' | 'C' | 'D';
  answerKey: 'A' | 'B' | 'C' | 'D';
  explanation?: string;
  /** 关联听力精听段落 ID（用于从题目定位回听力原文段落） */
  segmentId?: string;
}

export type ListeningQuestionItem = ExamChoiceQuestion;

export interface ListeningSpokenQuestion {
  id: string;
  number: number;
  en: string;
  zh?: string;
  startSec?: number;
  endSec?: number;
  timeLabel?: string;
}

export interface ListeningQuestionGroup {
  id: string;
  section: ListeningSectionId;
  title: string;
  questionRange: string;
  directions?: string;
  /** 本题组在整轨听力 MP3 中的起止秒数（如 Section A Questions 1-4: 33.6s – 165.7s） */
  startSec?: number;
  endSec?: number;
  /** 本题组正文对白/短文/讲座的起止秒数（剔除 Directions 与末尾读题） */
  speechStartSec?: number;
  speechEndSec?: number;
  /** 本题组末尾原声读题起始秒数（Questions X to Y are based on...） */
  questionsAudioStartSec?: number;
  timeRangeLabel?: string;
  timestampLevel: ListeningTimestampLevel;
  hasTimestamps: boolean;
  segments: ListeningTranscriptSegment[];
  /** 本题组末尾原声读题的英文题干与同步中文译文（含毫秒级时间戳） */
  spokenQuestions?: ListeningSpokenQuestion[];
  questions: ExamChoiceQuestion[];
}

export interface MistakeLinkRef {
  mistakeId: string;
  mistakeBlockId: string;
  mistakeWikiLink: string;
}

export interface QuestionTranslationState {
  status: 'loading' | 'ready' | 'error';
  visible: boolean;
  /** 是否来自插件内置离线题库译文（0ms 秒开，无需 AI） */
  builtIn?: boolean;
  stemZh?: string;
  optionsZh?: Partial<Record<'A' | 'B' | 'C' | 'D', string>>;
  error?: string;
}

export interface ListeningPaperChoice {
  id: string;
  title: string;
  session: string;
  imported: boolean;
  hasAudio: boolean;
}

export interface ListeningSelfCheckState {
  /** 已经提交判分自查的题组 ID 列表 */
  checkedGroupIds: string[];
  /** 是否已提交整套听力（1–25 题）自查 */
  fullSubmitted: boolean;
}

export type ShadowingGapRatio = 0 | 1 | 1.2 | 1.5;

export interface ListeningIntensiveProps {
  examLevel?: ExamLevel;
  paperId: string;
  paperTitle: string;
  isWideOpen?: boolean;
  /** 进入原卷做题或听力精听时自动在主阅读区以宽屏打开 */
  autoWideExam?: boolean;
  /** 双屏协作角色：full（默认完整单视图）、questions-only（左侧宽屏专注听音做题）、transcript-only（右侧边栏纯原文与翻译伴读） */
  companionRole?: 'full' | 'questions-only' | 'transcript-only';
  notePath?: string;
  /** 可直接切换进入听力自查的历年套卷列表 */
  availablePapers?: ListeningPaperChoice[];
  /** 正在拉取在线/本地试卷听力题目时的加载状态 */
  loadingPaper?: boolean;
  loadError?: string;
  activeSection: ListeningSectionId;
  activeGroupId: string;
  groups: ListeningQuestionGroup[];
  /** 听力自查判分状态（支持按题组即做即查或整套提交核对） */
  selfCheck?: ListeningSelfCheckState;
  /** 核心三模式：blind（盲听） / en（英文对照） / bilingual（中英对照） */
  transcriptMode: ListeningTranscriptMode;
  /** 中英对照模式下允许单独隐藏中文译文 */
  hideChineseInBilingual: boolean;
  /** 播放音频时是否实时高亮右侧对应段落并自动滚动 */
  followHighlight?: boolean;
  /** 逐句高亮提前量（毫秒，默认 280ms，支持蓝牙耳机微调） */
  highlightOffsetMs?: number;
  /** 当前正在单句循环复读的句子 ID */
  loopSentenceId?: string | null;
  /** 音频波形毫秒级句对齐状态 */
  audioAlignmentStatus?: 'idle' | 'aligning' | 'aligned' | 'fallback';
  /** 窄侧栏当前页签：题目 / 原文 / 中英 */
  narrowPane: ListeningNarrowPane;
  audioState: ListeningAudioState;
  audioErrorDetail?: string;
  /** 点击播放后长时间未响应，自动展开代理/离线下载提醒 */
  audioStalled?: boolean;
  sourceAudioUrl?: string;
  /** 独立下载状态 1：下载全文为 Markdown */
  transcriptDownloadStatus: 'idle' | 'saving' | 'saved';
  transcriptSavedPath?: string;
  /** 共用听力的套卷可链接到同一份原文 */
  sharedTranscriptInfo?: {
    sourcePaperTitle: string;
    notePath: string;
  } | null;
  /** 独立下载状态 2：下载音频供离线播放 */
  audioDownloadStatus: 'idle' | 'downloading' | 'saved';
  audioDownloadPercent?: number;
  audioSavedPath?: string;
  transcriptSourceLabel: string;
  transcriptSourceUrl?: string;
  transcriptVerified: boolean;
  playing: boolean;
  currentTimeSec: number;
  durationSec: number;
  /** 'group': 仅截取播放当前题组片段（如 Section A 1-4 题）；'full': 播放整套音频 */
  clipMode?: 'group' | 'full';
  /** 是否处于「完整听一遍（考场模考）」模式（从 00:00 连续播完 25 题，自动遮蔽剧透原文与译文） */
  fullExamMode?: boolean;
  /** 完整听一遍模式整轨播放完毕标志（提示交卷判分与三环算分仪） */
  fullExamFinished?: boolean;
  /** 完整听一遍模式下当前音频时间实时对应的题组 ID */
  fullExamActiveGroupId?: string | null;
  playbackRate: ListeningPlaybackRate;
  /** 句级跟读留白倍率（0=关闭，1 / 1.2 / 1.5=播完一句自动暂停等价时长供开口复述） */
  shadowingGapRatio?: ShadowingGapRatio;
  /** 当前正处于句级跟读留白时的剩余倒计时（秒） */
  shadowingPauseRemainingSec?: number | null;
  /** 生词本已收录英文词条（用于英文对照模式下自动轻亮关键词） */
  vocabHighlightWords?: string[];
  loopSegmentId?: string | null;
  activeSegmentId?: string | null;
  activeSentenceId?: string | null;
  highlightedQuestionBlockId?: string | null;
  mistakeByQuestion: Record<number, MistakeLinkRef>;
  /** 原题块 ID -> 题目与选项中文翻译状态 */
  questionTranslations?: Record<string, QuestionTranslationState>;
  /** 句子 ID -> 已收入 FSRS 的原声声音卡元信息 */
  savedSoundCardBySentence?: Record<string, SoundCardMeta>;
  /** 句子 ID -> 按需单句连读/弱读语音拆解状态 */
  phoneticBreakdowns?: Record<string, SentencePhoneticBreakdownState>;
  answersExpanded: boolean;
}

export interface ListeningIntensiveCallbacks {
  onSwitchExamLevel?: (level: ExamLevel) => void;
  onBackToBank?: () => void;
  onSelectPaper?: (paperId: string) => void;
  onRetryLoadPaper?: (paperId: string) => void;
  onOpenInWideWorkspace?: (paperId: string) => void;
  onToggleAutoWideExam?: (enabled: boolean) => void;
  onOpenReader?: (paperId: string) => void;
  onOpenLocalNote?: (notePath: string) => void;
  onChangeSection?: (section: ListeningSectionId) => void;
  onSelectGroup?: (groupId: string) => void;
  onChangeTranscriptMode?: (mode: ListeningTranscriptMode) => void;
  onToggleHideChinese?: (hide: boolean) => void;
  onToggleFollowHighlight?: (enabled: boolean) => void;
  onAdjustHighlightOffset?: (nextOffsetMs: number) => void;
  /** 精听核对本组后：点选挑词批量收入生词本（保留本段听力原句） */
  onBatchSaveWords?: (items: Array<{ word: string; context?: string }>) => void | Promise<void>;
  onToggleLoopSentence?: (segmentId: string, sentenceId: string, startSec: number, endSec: number) => void;
  onChangeNarrowPane?: (pane: ListeningNarrowPane) => void;
  onTogglePlay?: () => void;
  onStepSkip?: (deltaSec: number) => void;
  onSeek?: (timeSec: number) => void;
  onToggleClipMode?: (mode: 'group' | 'full') => void;
  onPlayGroupClip?: (groupId: string) => void;
  /** 一键开启「完整听一遍」考场模考（00:00 起连续播放整套 25 题、自动盲听并追踪题组） */
  onStartFullListeningExam?: (options?: { resetAnswers?: boolean }) => void;
  /** 退出「完整听一遍」模式，恢复逐段精听设置 */
  onExitFullListeningExam?: () => void;
  /** 模考判分后一键跳入指定题组的逐段精听复盘 */
  onReviewGroupFromFullExam?: (groupId: string) => void;
  onChangeRate?: (rate: ListeningPlaybackRate) => void;
  onChangeShadowingGap?: (ratio: ShadowingGapRatio) => void;
  onSkipShadowingPause?: () => void;
  onSelectSegment?: (segmentId: string, autoPlay?: boolean) => void;
  onSelectSentence?: (segmentId: string, sentenceId: string, startSec?: number) => void;
  /** 单句一键收入/更新 FSRS 原声听辨声音卡 */
  onSaveSoundCard?: (payload: SaveSoundCardPayload) => void | Promise<void>;
  /** 单句按需触发连读/弱读语音拆解（离线规则 + 可选 AI 增强） */
  onAnalyzeSentencePhonetics?: (sentenceId: string, sentenceEn: string) => void | Promise<void>;
  onReplaySegment?: (segmentId: string) => void;
  onToggleLoopSegment?: (segmentId: string) => void;
  /** 独立操作 1：把完整英文、对照译文、题组范围与来源保存为 Markdown 并链接到试卷 */
  onDownloadTranscriptMarkdown?: (paperId: string) => void;
  onOpenSavedTranscriptNote?: (notePath: string) => void;
  /** 独立操作 2：保存离线听力音频 */
  onDownloadAudioOffline?: (paperId: string) => void;
  /** 卸载单套离线听力音频（自动回退为在线播放） */
  onRemoveAudioOffline?: (paperId: string) => void;
  onRetryLoadAudio?: () => void;
  onOpenSourceAudioLink?: (url: string) => void;
  onAttachLocalAudio?: (paperId: string) => void;
  onSelectOption?: (questionNumber: number, key: 'A' | 'B' | 'C' | 'D') => void;
  /** 听力自查：核对当前题组答案并展示得分与错题入口 */
  onSubmitGroupSelfCheck?: (groupId: string) => void;
  /** 听力自查：清空并重做当前题组 */
  onResetGroupSelfCheck?: (groupId: string) => void;
  /** 听力自查：提交整套听力（全部题组）判分 */
  onSubmitFullSelfCheck?: () => void;
  /** 听力自查：重置整套听力自查作答 */
  onResetFullSelfCheck?: () => void;
  /** 一键将当前已查出的听力错题批量加入错题本 */
  onAddWrongListeningToMistakes?: (questions: ExamChoiceQuestion[]) => void;
  /** 当来源未附带独立原文时，支持粘贴或导入英文/双语听力原文 */
  onPasteTranscript?: (paperId: string, rawTranscript: string) => void;
  onJumpToQuestion?: (questionNumber: number, blockId: string) => void;
  onJumpToSegment?: (segmentId: string) => void;
  onAddMistake?: (question: ExamChoiceQuestion, questionType: MistakeQuestionType) => void;
  onViewMistakeRecord?: (mistakeRef: MistakeLinkRef) => void;
  onToggleQuestionTranslation?: (question: ExamChoiceQuestion) => void;
  onToggleGroupTranslations?: (questions: ExamChoiceQuestion[], show: boolean) => void;
  onToggleBankedSentenceTranslation?: (
    paperId: string,
    sentenceKey: string,
    englishSentence: string
  ) => void;
  onAddBankedWordsToVocab?: (
    paperId: string,
    items: Array<{ word: string; sentence?: string }>
  ) => void;
  onSpeakWord?: (word: string) => void;
  onToggleAnswers?: (expanded: boolean) => void;
  onLookupSelection?: (term: string, contextSentence: string, rect?: DOMRect, audioClip?: AudioClipRef) => void;
}

/* ---------- 忠实原卷单卷阅读与真题索引 ---------- */

export type ExamWorkspaceMode = 'index' | 'paper';
export type ExamPaperSectionId =
  | 'writing'
  | 'listening'
  | 'banked'
  | 'matching'
  | 'careful'
  | 'translation'
  | 'answers';
export type ExamIndexFilter = 'all' | 'downloaded' | 'with_audio' | 'pending';

export interface BankedClozeQuestion {
  number: number;
  blockId: string;
  selectedKey?: string;
  answerKey: string;
  answerWord: string;
  explanation?: string;
}

export interface MatchingQuestion {
  number: number;
  blockId: string;
  statement: string;
  selectedKey?: string;
  answerKey: string;
  explanation?: string;
}

export interface ExamPaperDocument {
  paperId: string;
  title: string;
  session: string;
  setLabel: string;
  notePath?: string;
  transcriptNotePath?: string;
  audioFilePath?: string;
  sharedListeningNotePath?: string;
  sourceLabel: string;
  sourceUrl?: string;
  audioStatus: Cet6AudioAvailability;
  writing: {
    directions: string;
    prompt: string;
    blockId: string;
    sampleEssay?: string;
  };
  listening: {
    directions: string;
    summary: string;
    playing?: boolean;
    currentTimeSec?: number;
    durationSec?: number;
    playbackRate?: ListeningPlaybackRate;
    transcriptSaved?: boolean;
    audioSaved?: boolean;
    groups: Array<{
      id: string;
      sectionLabel: string;
      title: string;
      questionRange: string;
      directions?: string;
      questions: ExamChoiceQuestion[];
    }>;
  };
  bankedCloze: {
    directions: string;
    paragraphsWithBlanks: string[];
    wordBank: ReadonlyArray<{
      key: string;
      word: string;
      phonetic?: string;
      posTags?: ReadonlyArray<'n.' | 'v.' | 'adj.' | 'adv.'>;
      gloss?: string;
      inVocabulary?: boolean;
    }>;
    questions: BankedClozeQuestion[];
  };
  matching: {
    directions: string;
    paragraphs: ReadonlyArray<{ letter: string; text: string }>;
    questions: MatchingQuestion[];
  };
  carefulReading: {
    directions: string;
    passages: Array<{
      id: string;
      title: string;
      paragraphs: string[];
      questions: ExamChoiceQuestion[];
    }>;
  };
  translation: {
    directions: string;
    blockId: string;
    sourceZh: string;
    referenceEn?: string;
  };
  answerSummaryRows: Array<{
    sectionLabel: string;
    rangeLabel: string;
    answersText: string;
  }>;
}

export interface PaperReadingTranslationDoc {
  paperId: string;
  /** 选词填空各段完整中文译文（与原文段落一一对应，保留 〔26〕–〔35〕 空号） */
  banked: string[];
  /** 长篇段落匹配 A–N 各段完整中文译文 */
  matching: Array<{ letter: string; zh: string }>;
  /** 仔细阅读 Passage 1 & Passage 2 完整中文译文 */
  careful: Array<{ title: string; paragraphs: string[] }>;
  /** 本地已写入的阅读译文笔记路径 */
  notePath?: string;
}

export type ExamPaperDualRole = 'standalone' | 'passage' | 'companion';
export type PaperCompanionTab = 'questions' | 'translation';

export interface ExamWorkspaceProps {
  mode: ExamWorkspaceMode;
  examLevel?: ExamLevel;
  vaultName: string;
  targetFolder: string;
  indexNotePath?: string;
  filter: ExamIndexFilter;
  searchQuery: string;
  sessions: Cet6SessionGroup[];
  officialSample?: {
    id: string;
    title: string;
    status: Cet6PaperStatus;
    notePath?: string;
    audioStatus: Cet6AudioAvailability;
  };
  activePaper?: ExamPaperDocument | null;
  activeSection: ExamPaperSectionId;
  answersExpanded: boolean;
  /** 交卷自动判分状态 */
  graded: boolean;
  /** 多次刷卷客观题得分记录与较上次提分对比 */
  scoreHistory?: ExamPaperScoreSummary | null;
  /** 单题型独立核对答案状态（如仅核对选词填空 / 段落匹配 / 仔细阅读，无需整卷交卷） */
  checkedSections?: Array<'banked' | 'matching' | 'careful'>;
  /** 用户作答时顺手标记为「拿不准 / 蒙的」的题号列表（元认知校准） */
  uncertainQuestions?: number[];
  /** 原题题号 -> 已加入的错题记录引用（用于渲染「查看错题记录」） */
  mistakeByQuestion: Record<number, MistakeLinkRef>;
  /** 原题块 ID -> 题目与选项中文翻译状态 */
  questionTranslations?: Record<string, QuestionTranslationState>;
  /** 选词填空逐句中文译文状态（key: `${paperId}:${pIdx}:${sIdx}`） */
  bankedSentenceTranslations?: Record<
    string,
    { status: 'loading' | 'ready' | 'error'; visible: boolean; zh?: string; error?: string }
  >;
  /** 真题索引顶部「继续上次练习」主焦点卡数据 */
  lastPractice?: {
    paperId: string;
    paperTitle: string;
    mode: 'listening' | 'paper';
    sectionLabel?: string;
    answeredCount?: number;
    totalCount?: number;
  } | null;
  /** 是否已在 Obsidian 主阅读区独立宽窗口打开 */
  isWideOpen?: boolean;
  /** 进入原卷做题或听力精听时自动在主阅读区以宽屏打开 */
  autoWideExam?: boolean;
  /** 双屏阅读角色：standalone（单栏完整） / passage（左屏原文） / companion（右屏题目与译文对照） */
  dualPaneRole?: ExamPaperDualRole;
  /** 双屏同步：选词填空当前激活空号（26–35） */
  activeBankedNo?: number | null;
  /** 双屏同步：选词填空是否开启「精学辅助」 */
  bankedStudyMode?: boolean;
  /** 右屏伴侣当前标签：做题（右题目） / 译文对照（完整文章） */
  companionTab?: PaperCompanionTab;
  /** 当前试卷的完整阅读文章翻译对照数据（安装阅读译文库后 0ms 秒开） */
  readingTranslation?: PaperReadingTranslationDoc | null;
  /** 当前级别阅读译文对照库是否已下载安装 */
  readingTransInstalled?: boolean;
  readingTransInstalledCount?: number;
  readingTransTotalCount?: number;
  readingTransBatchBusy?: 'downloading' | 'uninstalling' | null;
  readingTransBatchProgressText?: string;
  /** 从错题本点击「回到原题」跳回时高亮定位的原题块 ID */
  highlightedQuestionBlockId?: string | null;
  /** 写作 / 翻译 AI 考官精批状态（key: `${paperId}:writing` | `${paperId}:translation`） */
  writingGrades?: Record<string, ExamWritingGradeResult>;
}

export interface ExamWorkspaceCallbacks {
  onBackToBank?: () => void;
  onChangeMode?: (mode: ExamWorkspaceMode) => void;
  onFilterChange?: (filter: ExamIndexFilter) => void;
  onSearchChange?: (query: string) => void;
  onOpenBatchDownloadModal?: () => void;
  onOpenImportModal?: () => void;
  onOpenIndexNote?: (notePath: string) => void;
  onOpenMistakeBook?: () => void;
  onSelectPaper?: (paperId: string) => void;
  onOpenInWideWorkspace?: (paperId: string, section?: ExamPaperSectionId) => void;
  onToggleAutoWideExam?: (enabled: boolean) => void;
  onOpenPaperListening?: (paperId: string, groupId?: string) => void;
  onOpenLocalNote?: (notePath: string) => void;
  onJumpSection?: (section: ExamPaperSectionId) => void;
  onSelectBankedBlank?: (blankNo: number) => void;
  onToggleBankedStudyMode?: (enabled: boolean) => void;
  onChangeCompanionTab?: (tab: PaperCompanionTab) => void;
  onScrollLeftToParagraph?: (section: 'banked' | 'matching' | 'careful', anchorKey?: string) => void;
  onBatchDownloadReadingTranslations?: (level?: ExamLevel) => void;
  onBatchUninstallReadingTranslations?: (level?: ExamLevel) => void;
  onEnterDualListening?: () => void;
  onToggleEmbeddedPlay?: () => void;
  onStepEmbeddedAudio?: (deltaSec: number) => void;
  onSeekEmbeddedAudio?: (timeSec: number) => void;
  onStartFullListeningExam?: (paperId: string) => void;
  onDownloadTranscriptMarkdown?: (paperId: string) => void;
  onDownloadAudioOffline?: (paperId: string) => void;
  onAnswerObjective?: (questionNumber: number, answerKey: string) => void;
  onToggleUncertainQuestion?: (questionNumber: number) => void;
  onSubmitGrading?: () => void;
  /** 单题型独立核对答案（如选词填空核对答案） */
  onCheckReadingSection?: (section: 'banked' | 'matching' | 'careful') => void;
  /** 重做单个阅读题型（清空本题型作答并恢复未核对状态） */
  onResetReadingSection?: (section: 'banked' | 'matching' | 'careful') => void;
  /** 将单个阅读题型的错题一键收入错题本 */
  onAddSectionWrongToMistakes?: (section: 'banked' | 'matching' | 'careful') => void;
  onAddAllWrongToMistakes?: () => void;
  onAddLuckyGuessesToMistakes?: () => void;
  onAddQuestionToMistakes?: (payload: {
    paperId: string;
    questionNumber: number;
    blockId: string;
    questionType: MistakeQuestionType;
    stemPreview: string;
    myAnswer: string;
    correctAnswer: string;
    options?: Array<{ key: string; text: string }>;
    confidenceMismatch?: MistakeConfidenceMismatch;
  }) => void;
  onViewMistakeRecord?: (mistakeRef: MistakeLinkRef) => void;
  onToggleQuestionTranslation?: (question: ExamChoiceQuestion) => void;
  onToggleGroupTranslations?: (questions: ExamChoiceQuestion[], show: boolean) => void;
  onToggleBankedSentenceTranslation?: (
    paperId: string,
    sentenceKey: string,
    englishSentence: string
  ) => void;
  onAddBankedWordsToVocab?: (
    paperId: string,
    items: Array<{ word: string; sentence?: string }>
  ) => void;
  onSpeakWord?: (word: string) => void;
  onToggleAnswers?: (expanded: boolean) => void;
  onLookupSelection?: (term: string, contextSentence: string, rect?: DOMRect) => void;
  /** 写作 / 翻译提交 AI 考官精批 */
  onGradeExamWriting?: (
    paperId: string,
    kind: 'writing' | 'translation',
    draftText: string,
    promptText: string,
    referenceText?: string
  ) => void;
  /** 将考官精批中的高分地道短语一键收入生词本 */
  onQuickCollectExamPhrase?: (phrase: string, meaningZh: string, contextSentence?: string) => void;
}

/* ---------- 错题本与双向 Obsidian 块跳转 ---------- */

export type MistakeQuestionType =
  | 'listening'
  | 'banked_cloze'
  | 'matching'
  | 'careful_reading'
  | 'writing_translation';

export type MistakeReviewStatus = 'reviewing' | 'mastered';
export type MistakeConfidenceMismatch = 'high_conf_wrong' | 'low_conf_lucky' | 'low_conf_wrong';

export interface MistakeEntryItem {
  id: string;
  /** 稳定的错题条目块 ID，如 mistake-202606-1-q46 */
  mistakeBlockId: string;
  /** 稳定的原题段落块 ID，如 cet6-202606-1-q46 */
  questionBlockId: string;
  paperId: string;
  paperTitle: string;
  paperNotePath: string;
  session: string;
  setLabel: string;
  questionNumber: number;
  questionType: MistakeQuestionType;
  questionTypeLabel: string;
  stemPreview: string;
  /** 可选原题选项（用于错题本遮答案主动重测） */
  options?: Array<{ key: string; text: string }>;
  myAnswer: string;
  correctAnswer: string;
  /** 双重元记忆失配类型：高信心误判（超矫正优先）/ 低信心蒙对（假会预警）/ 低信心答错 */
  confidenceMismatch?: MistakeConfidenceMismatch;
  /** 1-tap 结构化认知错因标签 */
  causeTags?: string[];
  /** 间隔重测下次到期时间戳（ms） */
  retestDue?: number;
  /** 间隔重测阶梯（0 -> 1天，1 -> 4天，2 -> 12天） */
  retestStep?: number;
  /** 连续重测答对次数（达到 2 次自动晋升已掌握） */
  retestStreak?: number;
  lastRetestAt?: number;
  note: string;
  status: MistakeReviewStatus;
  /** 精确指向原题段落的 Obsidian 双链，如 [[2026 年 6 月六级真题 · 第 1 套#^cet6-202606-1-q46|回到原题]] */
  backToQuestionWikiLink: string;
  /** 原题指向本错题条目的双链，如 [[六级错题索引#^mistake-202606-1-q46|查看错题记录]] */
  viewMistakeWikiLink: string;
  createdAt: string;
}

export interface MistakeBookProps {
  indexNotePath: string;
  items: MistakeEntryItem[];
  sessionFilter: string;
  typeFilter: 'all' | MistakeQuestionType;
  statusFilter: 'all' | MistakeReviewStatus;
  availableSessions: string[];
  highlightedMistakeBlockId?: string | null;
}

export interface MistakeBookCallbacks {
  onBackToBank?: () => void;
  onOpenMistakeIndexNote?: (notePath: string) => void;
  onSessionFilterChange?: (session: string) => void;
  onTypeFilterChange?: (type: 'all' | MistakeQuestionType) => void;
  onStatusFilterChange?: (status: 'all' | MistakeReviewStatus) => void;
  /** 点击「回到原题」直接定位到对应试卷的 #^questionBlockId 段落 */
  onJumpToOriginalQuestion?: (item: MistakeEntryItem) => void;
  onToggleMistakeStatus?: (id: string, nextStatus: MistakeReviewStatus) => void;
  onUpdateMistakeNote?: (id: string, note: string) => void;
  onToggleCauseTag?: (id: string, tag: string) => void;
  onRecordMistakeRetest?: (id: string, correct: boolean, pickedKey: string) => void;
  onPlayQuestionAudio?: (item: MistakeEntryItem) => void;
  onRemoveMistake?: (id: string) => void;
}

/* ==================== 8. 统一重绘组件（离线词库 / 词屿笔记管理 / 词条编辑与确认弹窗） ==================== */

export interface DictionaryPackItem {
  id: string;
  label: string;
  count: number;
  sourceLabel?: string;
  enabled: boolean;
  isPrimary: boolean;
  isCustom?: boolean;
  downloading?: boolean;
}

export interface DictionaryPacksViewProps {
  packs: DictionaryPackItem[];
}

export interface DictionaryPacksViewCallbacks {
  onSetPrimary?: (packId: string) => void;
  onAddPack?: (packId: string) => void;
  onRemovePack?: (packId: string) => void;
  onImportCustomPack?: (fileName: string, content: string) => void | Promise<void>;
  onDeleteCustomPack?: (packId: string) => void | Promise<void>;
}

export interface StudyNoteFileItem {
  path: string;
  basename: string;
  group: 'study' | 'archive' | 'cet6';
  subtitle?: string;
}

export interface StudyNotesManagerProps {
  notes: StudyNoteFileItem[];
  canUndo: boolean;
  undoHint?: string;
  /** 词屿回收站中的文件数量 */
  trashCount?: number;
}

export interface StudyNotesManagerCallbacks {
  onCreateNote?: (title: string) => Promise<void> | void;
  onUndoLastAction?: () => void;
  onEmptyTrash?: () => Promise<void> | void;
  onOpenNote?: (path: string) => void;
  onTrashNote?: (item: StudyNoteFileItem) => void;
}

export interface EntryEditorFieldValues {
  term: string;
  translation: string;
  pronunciation: string;
  partOfSpeech: string;
  countability?: string;
  otherMeanings: string;
  derivatives: string;
  phrases: string;
  roots: string;
  examples: string;
  forms: string;
  context: string;
  note: string;
}

export interface EntryEditorModalProps {
  open: boolean;
  title: string;
  values: EntryEditorFieldValues;
  busy?: boolean;
  errorMessage?: string;
}

export interface EntryEditorModalCallbacks {
  onClose?: () => void;
  onSave?: (values: EntryEditorFieldValues) => Promise<void> | void;
}

/* ==================== 侧栏总装配 ==================== */

export type ExamSubViewId = 'bank' | 'index' | 'paper' | 'listening' | 'mistakes';

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export interface CiyuSidebarProps {
  activeTab: CiyuTabId;
  isMobile?: boolean;
  hideExamTab?: boolean;
  tactileSoundEnabled?: boolean;
  streakDays?: number;
  streakAtRisk?: boolean;
  appVersion?: string;
  readingLock?: boolean;
  changelog?: ReadonlyArray<ChangelogEntry>;
  notesKey?: string;
  examsAvailable?: boolean;
  lastExamAvailable?: boolean;
  cet6IndexAvailable?: boolean;
  dictionaryKey?: string;
  dueTodayCount: number;
  connectionStatus: OllamaConnectionStatus;
  activeModelName: string;
  preferences: CiyuUiPreferences;
  lookup: LookupViewProps;
  vocabulary: VocabularyViewProps;
  review: ReviewViewProps;
  archive: ArchiveViewProps;
  settings: SettingsViewProps;
  /** v0.5 六级闭环学习扩展（可选：未传入时自动回退到兼容按钮卡片） */
  examSubView?: ExamSubViewId;
  examBank?: ExamBankViewProps;
  examWorkspace?: ExamWorkspaceProps;
  listening?: ListeningIntensiveProps;
  mistakes?: MistakeBookProps;
}

export interface CiyuSidebarCallbacks {
  onTabChange?: (tab: CiyuTabId) => void;
  renderDictionaries?: (root: HTMLElement) => void;
  renderNotes?: (root: HTMLElement) => void;
  onOpenExamBank?: () => void;
  onDownloadCet6?: () => void;
  onOpenCet6Index?: () => void;
  onImportExams?: () => void;
  onOpenLastExam?: () => void;
  onToggleLiquidGlass?: (enabled: boolean) => void;
  onToggleReadingLock?: (enabled: boolean) => void;
  onTogglePenOnlyLock?: (enabled: boolean) => void;
  onOpenModelSettings?: () => void;
  onResizeSidebarWidth?: (widthPx: number) => void;
  onCollapseSidebar?: () => void;
  onReloadApp?: () => void;
  lookup: LookupViewCallbacks;
  vocabulary: VocabularyViewCallbacks;
  review: ReviewViewCallbacks;
  archive: ArchiveViewCallbacks;
  settings: SettingsViewCallbacks;
  /** v0.5 六级闭环学习回调 */
  onExamSubViewChange?: (subView: ExamSubViewId) => void;
  examBank?: ExamBankViewCallbacks;
  examWorkspace?: ExamWorkspaceCallbacks;
  listening?: ListeningIntensiveCallbacks;
  mistakes?: MistakeBookCallbacks;
}

export interface UIComponentHandle<P> {
  readonly element: HTMLElement;
  update(nextProps: P): void;
  /** 挂载到目标 Document 或在主窗/Popout 间迁移后同步文档级监听 */
  syncDocument?(): void;
  destroy(): void;
}
