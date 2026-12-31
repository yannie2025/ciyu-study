/**
 * 词屿核心业务脚本（src/*.js，由 scripts/build.cjs 拼接为单一脚本作用域）的全局类型契约。
 * 供 tsconfig.core.json（checkJs）在编译期静态校验全部 17 个核心 JS 文件，
 * 并直接链接 src/ciyu-ui/index.ts 的真实组件签名与 Props 契约。
 */

declare const CiyuUI: typeof import('./ciyu-ui/index');

declare const module: { exports: any };
declare const exports: any;
declare function require(id: 'obsidian'): typeof import('obsidian');
declare function require(id: string): any;
declare const process: {
  platform: string;
  env: Record<string, string | undefined>;
  versions?: Record<string, string>;
  cwd?: () => string;
};
declare const Buffer: {
  from(input: any, encodingOrOffset?: any, length?: number): Uint8Array & { toString(encoding?: string): string };
  isBuffer(obj: any): boolean;
  concat(list: Uint8Array[], totalLength?: number): Uint8Array;
  alloc(size: number): Uint8Array;
};

declare const DecompressionStream: {
  new (format: 'gzip' | 'deflate' | 'deflate-raw'): TransformStream<Uint8Array, Uint8Array>;
};
declare const CompressionStream: {
  new (format: 'gzip' | 'deflate' | 'deflate-raw'): TransformStream<Uint8Array, Uint8Array>;
};
declare const webkitAudioContext: typeof AudioContext;

interface HTMLMediaElement {
  playsInline?: boolean;
}
interface HTMLAudioElement {
  playsInline?: boolean;
}
interface HTMLElement {
  empty(): void;
  addClass(...classes: string[]): void;
  removeClass(...classes: string[]): void;
  setText(text: string): void;
  setCssProps(props: Record<string, string>): void;
  setCssStyles(styles: Partial<CSSStyleDeclaration>): void;
  createEl<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    o?: { cls?: string; text?: string; type?: string; href?: string; placeholder?: string; value?: string; attr?: Record<string, string | number | boolean> } | string
  ): HTMLElementTagNameMap[K];
  createDiv(o?: { cls?: string; text?: string } | string): HTMLDivElement;
  createSpan(o?: { cls?: string; text?: string } | string): HTMLSpanElement;
}
interface GlobalThisDiagnostics {
  __ciyuDiagnostics?: Array<{ ts: string; scope: string; message: string }>;
}
declare var __ciyuDiagnostics: GlobalThisDiagnostics['__ciyuDiagnostics'];

// ==================== Obsidian Runtime Globals ====================
declare class Plugin {
  app: any;
  manifest: { id: string; version: string; dir?: string; minAppVersion?: string; name?: string };
  loadData(): Promise<any>;
  saveData(data: any): Promise<void>;
  registerView(type: string, creator: (leaf: any) => any): void;
  addCommand(cmd: any): any;
  addRibbonIcon(icon: string, title: string, cb: (evt: MouseEvent) => any): HTMLElement;
  addStatusBarItem(): HTMLElement;
  addSettingTab(tab: any): void;
  registerEvent(eventRef: any): void;
  registerDomEvent(el: any, type: string, cb: any, opts?: any): void;
  registerInterval(id: number): number;
  registerMarkdownPostProcessor(cb: (el: HTMLElement, ctx: any) => any, sortOrder?: number): any;
}
declare class ItemView {
  app: any;
  leaf: any;
  containerEl: HTMLElement;
  contentEl: HTMLElement;
  constructor(leaf: any);
  getViewType(): string;
  getDisplayText(): string;
  getIcon?(): string;
  onOpen(): Promise<void> | void;
  onClose(): Promise<void> | void;
}
declare class Modal {
  app: any;
  containerEl: HTMLElement;
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  contentEl: HTMLElement;
  constructor(app: any);
  open(): void;
  close(): void;
  onOpen(): void;
  onClose(): void;
}
declare class FuzzySuggestModal<T = any> extends Modal {
  setPlaceholder(placeholder: string): void;
  getItems(): T[];
  getItemText(item: T): string;
  onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;
}
declare class PluginSettingTab {
  app: any;
  plugin: any;
  containerEl: HTMLElement;
  constructor(app: any, plugin: any);
  display(): void;
  hide(): void;
}
declare class Notice {
  noticeEl: HTMLElement;
  constructor(message: string | DocumentFragment, durationOrOpts?: number | Record<string, any>);
  setMessage(message: string | DocumentFragment): this;
  hide(): void;
}
declare class Menu {
  addItem(cb: (item: any) => any): this;
  addSeparator(): this;
  showAtMouseEvent(evt: MouseEvent): this;
  showAtPosition(pos: { x: number; y: number }): this;
}
declare class TFile {
  path: string;
  name: string;
  basename: string;
  extension: string;
  parent: TFolder | null;
  stat: { ctime: number; mtime: number; size: number };
}
declare class TFolder {
  path: string;
  name: string;
  children: Array<TFile | TFolder>;
  parent: TFolder | null;
}
declare class MarkdownView {
  file: TFile | null;
  editor: any;
  containerEl: HTMLElement;
  contentEl: HTMLElement;
  getMode(): 'source' | 'preview';
  getViewType(): string;
  previewMode?: any;
}
declare const Platform: {
  isDesktop?: boolean;
  isDesktopApp?: boolean;
  isMobile?: boolean;
  isMobileApp?: boolean;
  isIosApp?: boolean;
  isAndroidApp?: boolean;
  isMacOS?: boolean;
  isWin?: boolean;
  isLinux?: boolean;
  isTablet?: boolean;
  isPhone?: boolean;
};
declare function normalizePath(path: string): string;
declare function addIcon(iconId: string, svgContent: string): void;
declare function loadPdfJs(plugin?: any): Promise<any>;
declare function requestUrl(req: string | {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: any;
  contentType?: string;
  throw?: boolean;
}): Promise<{
  status: number;
  headers: Record<string, string>;
  text: string;
  json: any;
  arrayBuffer: ArrayBuffer;
}>;

// ==================== 词屿跨文件核心业务契约（17 文件拼接共享作用域） ====================
declare const VIEW: string;
declare const MAX_SELECTION: number;
declare const FIELD_LABELS: Record<string, string>;
declare const LIST_FIELDS: Set<string>;
declare const FSRS_DEFAULT_RETENTION: number;
declare const DEFAULT_SETTINGS: Record<string, any>;
declare const WORD_PACKS: Array<{ id: string; label: string; count: number; sourceLabel?: string; isCustom?: boolean; url?: string }>;
declare const CET6_SAMPLE: { basename: string; path: string; url: string; first: number; last: number };
declare const EXAM_FILE_LIMIT: number;
declare const OCR_STOP_WORDS: Set<string>;

declare function ciyuDiagLog(scope: string, error: unknown): void;
declare function getCiyuDiagnostics(): Array<{ ts: string; scope: string; message: string }>;
declare function detectPlatform(): {
  isMobile: boolean;
  isDesktop: boolean;
  isMacDesktop: boolean;
  isIosApp: boolean;
  isIpad: boolean;
  isAppleKeyboard: boolean;
  isWindows: boolean;
  isLinux: boolean;
};
declare function clean(value: unknown, limit?: number): string;
declare function isPlainJsonObject(value: unknown): boolean;
declare function formatPhoneticDisplay(raw: unknown): string;
declare function normalizeStructuredSelection(value: unknown, limit?: number): string;
declare function normalizeAudioClip(raw: any): any;
declare function entryFields(raw?: any): any;
declare function isSentenceQuery(term: string): boolean;
declare function isSingleEnglishWord(term: string): boolean;
declare function isChineseLookupQuery(term: string): boolean;
declare function isChineseSourceText(term: string): boolean;
declare function initialData(raw: any): any;
declare function canonicalStableString(val: any): string;
declare function computeDataQuickSig(raw: any): string;
declare function mergePersistedData(baseData: any, localDraft: any, diskData: any): any;
declare function duplicateKey(card: any): string;
declare function dictionaryKey(term: string): string;
declare function normalizeWordHeadingKey(text: string): string;
declare function localDay(date?: Date): string;
declare function addLocalDays(iso: string, delta: number): string;
declare function createUuid(): string;
declare function randomUUID(): string;
declare function pluginDirectory(plugin: any): string;
declare const CIYU_STYLE_PAIR_TOKEN: string;
declare function parseStylePairToken(source: unknown): { status: 'valid' | 'legacy' | 'invalid'; digest: string | null; reason?: string };
declare function sha256Utf8Hex(text: string): Promise<string | null>;
declare function verifyPluginStylePair(plugin: any, options?: any): Promise<{ status: 'matched' | 'mismatch' | 'unavailable' | 'legacy'; expected?: string; actual?: string; reason?: string }>;
declare function speechAudioCandidates(term: string, accent?: string): Array<{ provider: string; url: string }>;
declare function scheduleReview(card: any, grade: string, now?: number, opts?: any): any;
declare function reviewDelay(now: number, due: number): string;
declare function cardMemoryMetrics(card: any, now?: number, opts?: any): any;
declare function cardLastReviewAt(card: any): number;
declare function computeReviewForecast7d(cards: any[], now?: number): any[];
declare function computeVocabMilestone(cards: any[]): any;
declare function computeRetentionTrend30d(cards: any[], windowDays?: number): any;
declare function computeWeeklyInsightReport(data: any): any;
declare function shapeFlowReviewQueue(cards: any[], now?: number, opts?: any): any[];
declare function normalizeCardEncounters(encounters: any): any[];
declare function normalizeStudyTypography(raw: any): any;
declare function normalizePinyinInput(raw: string): any;
declare function segmentPinyinSyllables(norm: any): any;
declare function extractWordBankPosTags(word: string, gloss?: string): any[];
declare function rankSensesByContext(term: string, senses: any[], context: string): any[];
declare function compactDictGloss(raw: string, maxLen?: number): string;
declare function sanitizeTranslationOutput(raw: string, source?: string): string;
declare function isValidTranslationOutput(text: string, source?: string): boolean;
declare function extractJsonObject(raw: string): any;
declare function clozeSentence(card: any, opts?: any): any;
declare function ankiTsv(cards: any[]): string;
declare function markdownEntry(entry: any, source?: string, heading?: number, options?: any): string;
declare function markdownFenceMarker(line: string): RegExpExecArray | null;
declare function mergeMarkdownWordEntry(existing: string, incoming: any, sourceLink?: string, defaultHeading?: number, options?: any): { matched?: boolean; content: string; changed: boolean; blockStart?: number; blockEnd?: number; replacementBlock?: string };
declare function removeMarkdownArchiveBlock(content: string, termOrHeading: string, blockId?: string): { removed: boolean; ambiguous?: boolean; matchCount?: number; content: string };
declare function collectArchiveBlockIds(content: string): Set<string>;
declare function offsetToLineCh(content: string, offset: number): { line: number; ch: number };
declare function buildMindMapMermaidBlock(term: string, nodes: any[]): string;
declare function extractMarkdownVocabEntries(content: string, path?: string): any[];
declare function parseVocabImportText(text: string, opts?: any): any[];
declare function parseCustomDictionaryText(text: string, name?: string): any;
declare function gunzipBytesToUtf8(bytes: ArrayBuffer | Uint8Array): Promise<string>;
declare function formatBytes(size: number): string;
declare function normalizeGithubRepo(raw: string): string;
declare function appearance(settings: any, owner?: any): any;
declare const pinRightSidebarOnIpad: ((app: any, leaf?: any) => void) | undefined;
declare function ensureCetTimingsLoaded(plugin?: any): Promise<boolean>;
declare function ensureCetOverridesLoaded(plugin?: any): Promise<boolean>;
declare function ensureNounCountabilityRulesLoaded(plugin?: any): Promise<boolean>;
declare function validateCountabilityRulesPayload(data: unknown): boolean;
declare function validateRootsCorePayload(data: unknown): boolean;
declare function validateCetTimingsPayload(data: unknown): boolean;
declare function validateCetOverridesPayload(data: unknown): boolean;
declare function isDomNode(value: unknown): value is Node;
declare function isDomElement(value: unknown): value is HTMLElement;
interface CiyuPluginHost extends Plugin {
  data: any;
  settings: Record<string, any>;
  cards: any[];
  dictionaries: any;
  cet6Controller: any;
  _noteAuditCache: any;
  _incidentalCleanup: (() => void) | null;
  _incidentalPopoverEl: HTMLElement | null;
  _altPeekTimer: any;
  _altPeekSeq: number;
  _altPeekLastWord: string;
  _altPeekCard: HTMLElement | null;
  _altPeekPointerInCard: boolean;
  [key: string]: any;
}

// Model / AI / System lookup / OCR / Exam / Doc exchange
declare function resolveCloudRoute(settings: any): any;
declare function translateWithModel(settings: any, term: string, context?: string, signal?: AbortSignal, detailed?: boolean, sentence?: boolean): Promise<any>;
declare function isPublicFallbackTranslateAuthorized(settings: any): boolean;
declare function freeKeylessTranslateEnToZh(term: string, context?: string, options?: any): Promise<any>;
declare function verifyMorphemeCoverage(word: string, morphemes: Array<{ form?: string }>): boolean;
declare function fetchWordMorphemesWithModel(settings: any, term: string, signal?: AbortSignal, groundContext?: any): Promise<any>;
declare function fetchWordMindMapWithModel(settings: any, term: string, translation?: string, signal?: AbortSignal): Promise<any>;
declare function fetchNounCountabilityWithModel(settings: any, term: string, context?: string, signal?: AbortSignal): Promise<any>;
declare function analyzeSentenceBreakdownOffline(sentence: string, dictionaries?: any): Promise<any>;
declare function analyzeSentenceBreakdownWithModel(settings: any, sentence: string, translation?: string, signal?: AbortSignal): Promise<any>;
declare function gradeExamWritingOffline(prompt: string, essay: string, mode?: string): any;
declare function gradeExamWritingWithModel(settings: any, prompt: string, essay: string, mode?: string, signal?: AbortSignal): Promise<any>;
declare function translateQuestionWithModel(settings: any, question: any, signal?: AbortSignal): Promise<any>;
declare function analyzeListeningPhoneticsOffline(sentence: string): Array<{ chunk: string; ipa?: string; type?: string; tip: string }>;
declare function analyzeListeningPhoneticsWithModel(settings: any, sentence: string, signal?: AbortSignal): Promise<{ source: 'ai' | 'offline'; items: Array<{ chunk: string; ipa?: string; type?: string; tip: string }> }>;
declare function normalizePhoneticTips(raw: any): Array<{ chunk: string; ipa?: string; type?: string; tip: string }>;
declare function normalizeSoundCardMeta(raw: any): any;
declare function discoverLocalModels(settings: any, signal?: AbortSignal): Promise<any[]>;
declare function modelInventory(settings: any, signal?: AbortSignal): Promise<any>;
declare function pullModel(...args: any[]): Promise<any>;
declare function removeLocalModel(settings: any, modelId: string, signal?: AbortSignal): Promise<any>;
declare function nativeQuery(app: any, term: string, target: string): Promise<any>;
declare function captureScreenImageBytes(plugin?: any): Promise<Uint8Array | null>;
declare function recognizeImageBytes(plugin: any, bytes: Uint8Array): Promise<{ lines: string[]; text: string; words: string[] }>;
declare function readPdfExam(bytes: Uint8Array, progress?: (msg: string) => void): Promise<string[]>;
declare function examDestination(raw: string): string;
declare function examBytes(buf: ArrayBuffer | Uint8Array): Uint8Array;
declare function downloadExam(url: string): Promise<{ bytes: Uint8Array; name: string }>;
declare function importExam(plugin: any, input: any, folder?: string): Promise<any>;
declare function writeExamNote(plugin: any, path: string, content: string, overwrite?: any): Promise<any>;
declare function exportStudyDocument(...args: any[]): Promise<any>;
declare function importStudyDocument(...args: any[]): Promise<any>;

declare class Dictionaries {
  constructor(plugin: any);
  [key: string]: any;
}
declare class ModelSettings {
  constructor(plugin: any);
  [key: string]: any;
}
declare class CiyuSettings extends PluginSettingTab {
  constructor(app: any, plugin: any);
  [key: string]: any;
}
declare class ExamFolderPicker extends FuzzySuggestModal<string> {
  constructor(app: any, onChoose: (folder: string) => void);
}
