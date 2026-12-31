const CET6_ORIGIN = 'https://eol.nju.edu.cn/cet6/';
const CET4_ORIGIN = 'https://eol.nju.edu.cn/cet4/';
const CET6_2023_ORIGIN = 'https://catteacher0515.github.io/cet6-download/';
const CET4_2023_ORIGIN = 'https://catteacher0515.github.io/cet4-download/';
const CET6_WIDE_VIEW = 'ciyu-cet6-workspace';
const CET6_CATALOG = ['202606', '202512', '202506', '202412', '202406', '202312', '202306'].flatMap(date =>
  [1, 2, 3].map(set => {
    const id = date + '-' + set;
    const year = date.slice(0, 4);
    const monthNum = Number(date.slice(4));
    const session = year + ' 年 ' + monthNum + ' 月';
    const isBundledOnly = year === '2023';
    return {
      id,
      examLevel: 'cet6',
      sessionId: date,
      year,
      month: monthNum + ' 月',
      session,
      set,
      bundled: isBundledOnly,
      title: session + '六级真题 · 第 ' + set + ' 套',
      url: isBundledOnly
        ? `${CET6_2023_ORIGIN}papers/${year}/${monthNum}/${set}/`
        : new URL('papers/' + id + '.html', CET6_ORIGIN).href,
    };
  }));
const CET4_CATALOG = ['202606', '202512', '202506', '202412', '202406', '202312', '202306'].flatMap(date =>
  [1, 2, 3].map(set => {
    const slug = date + '-' + set;
    const id = 'cet4-' + slug;
    const year = date.slice(0, 4);
    const monthNum = Number(date.slice(4));
    const session = year + ' 年 ' + monthNum + ' 月';
    const isBundledOnly = date === '202306';
    return {
      id,
      examLevel: 'cet4',
      sessionId: date,
      year,
      month: monthNum + ' 月',
      session,
      set,
      bundled: isBundledOnly,
      title: session + '四级真题 · 第 ' + set + ' 套',
      url: isBundledOnly
        ? `${CET4_2023_ORIGIN}papers/${year}/${monthNum}/${set}/`
        : new URL('papers/' + slug + '.html', CET4_ORIGIN).href,
    };
  }));
const ALL_EXAM_CATALOG = [...CET6_CATALOG, ...CET4_CATALOG];

// 权威第 3 套共享听力映射表（唯一真相源：消除硬编码 -1 / -2 导致的音题错位）
// 六级 2025-12 卷三、四级 2024-12 卷三与 2025-12 卷三共享第 2 套听力；其余卷三均共享同考次第 1 套听力
const EXAM_SHARED_LISTENING_SOURCE = {
  '202606-3': '202606-1',
  '202512-3': '202512-2',
  '202506-3': '202506-1',
  '202412-3': '202412-1',
  '202406-3': '202406-1',
  '202312-3': '202312-1',
  '202306-3': '202306-1',
  'cet4-202606-3': 'cet4-202606-1',
  'cet4-202512-3': 'cet4-202512-2',
  'cet4-202506-3': 'cet4-202506-1',
  'cet4-202412-3': 'cet4-202412-2',
  'cet4-202406-3': 'cet4-202406-1',
  'cet4-202312-3': 'cet4-202312-1',
  'cet4-202306-3': 'cet4-202306-1',
};

// 官方高清广播原声音频覆盖表（替换原题源中劣质录屏/低码率 MP3）
const EXAM_AUDIO_URL_OVERRIDES = {
  '202412-2': 'https://catteacher0515.github.io/cet6-download/audio/2024/12/cet6-2024-12-set-02.mp3',
};

function sharedListeningSourceId(paperOrId) {
  const id = typeof paperOrId === 'string' ? paperOrId : paperOrId?.id;
  if (!id) return '';
  if (EXAM_SHARED_LISTENING_SOURCE[id]) return EXAM_SHARED_LISTENING_SOURCE[id];
  const paper = typeof paperOrId === 'object' ? paperOrId : findExamPaper(id);
  if (paper?.set === 3) {
    const level = examLevelOf(paper);
    return level === 'cet4' ? `cet4-${paper.sessionId}-1` : `${paper.sessionId}-1`;
  }
  return '';
}
function examCatalogFor(level = 'cet6') {
  return level === 'cet4' ? CET4_CATALOG : CET6_CATALOG;
}
function findExamPaper(paperId) {
  return ALL_EXAM_CATALOG.find(item => item.id === paperId) || null;
}
function examLevelOf(paperOrId) {
  if (!paperOrId) return 'cet6';
  if (typeof paperOrId === 'string') return paperOrId.startsWith('cet4-') ? 'cet4' : 'cet6';
  return paperOrId.examLevel === 'cet4' || String(paperOrId.id || '').startsWith('cet4-') ? 'cet4' : 'cet6';
}
function examLevelLabel(level = 'cet6') {
  return level === 'cet4' ? '四级' : '六级';
}
const CET6_INDEX_NAME = '真题索引';
const CET6_LEGACY_INDEX_NAME = '六级真题下载索引';
const CET6_INDEX_MARKER = '<!-- ciyu:cet6-index -->';
const CET6_INDEX_END = '<!-- /ciyu:cet6-index -->';

// 经实测音频静音波形校准的题组精确区间（修复 2026-06 第1/3套在线源错切与第2套缺失区间）
// 每项：[startSec, endSec, speechStartSec, speechEndSec]
const CET6_GROUP_CLIP_OVERRIDES = {
  '202606-1': [
    [33.6, 165.7, 35.5, 138.5],
    [165.7, 318.0, 167.7, 277.5],
    [318.0, 486.3, 356.4, 456.0],
    [486.3, 628.0, 488.3, 592.0],
    [628.0, 864.5, 665.0, 834.2],
    [864.5, 1049.9, 866.5, 1016.4],
    [1049.9, 1264.0, 1052.0, 1215.2],
  ],
  '202606-3': [
    [33.6, 165.7, 35.5, 138.5],
    [165.7, 318.0, 167.7, 277.5],
    [318.0, 486.3, 356.4, 456.0],
    [486.3, 628.0, 488.3, 592.0],
    [628.0, 864.5, 665.0, 834.2],
    [864.5, 1049.9, 866.5, 1016.4],
    [1049.9, 1264.0, 1052.0, 1215.2],
  ],
  '202606-2': [
    [0.0, 219.8, 36.0, 141.0],
    [219.8, 416.8, 222.5, 336.5],
    [416.8, 632.7, 441.0, 564.1],
    [632.7, 825.6, 635.5, 742.5],
    [825.6, 1076.7, 855.1, 1011.0],
    [1076.7, 1322.1, 1079.5, 1259.5],
    [1322.1, 1568.8, 1324.3, 1479.0],
  ],
  '202306-1': [[0, 233.3, 33, 154.6], [233.3, 445.5, 235.3, 367.3], [445.5, 652.7, 447.5, 592.2], [652.7, 884.7, 654.7, 801.3], [884.7, 1148.5, 886.7, 1089.1], [1148.5, 1392.1, 1150.5, 1331], [1392.1, 1652.7, 1394.1, 1566.2]],
  '202306-2': [[0, 231.1, 33, 151.3], [231.1, 427.5, 233.1, 352.3], [427.5, 631.9, 429.5, 570.2], [631.9, 845.3, 633.9, 763.1], [845.3, 1137, 847.3, 1076.2], [1137, 1383.6, 1139, 1322.2], [1383.6, 1652.8, 1385.6, 1569]],
  '202306-3': [[0, 233.3, 33, 154.6], [233.3, 445.5, 235.3, 367.3], [445.5, 652.7, 447.5, 592.2], [652.7, 884.7, 654.7, 801.3], [884.7, 1148.5, 886.7, 1089.1], [1148.5, 1392.1, 1150.5, 1331], [1392.1, 1652.7, 1394.1, 1566.2]],
  '202312-1': [[0, 226, 33, 148.5], [226, 425.9, 228, 348.2], [425.9, 630.2, 427.9, 571.5], [630.2, 826, 632.2, 745.1], [826, 1091, 828, 1033], [1091, 1314, 1093, 1253.9], [1314, 1593.5, 1316, 1482.5]],
  '202312-2': [[0, 229.9, 33, 153.9], [229.9, 411.4, 231.9, 335], [411.4, 618.5, 413.4, 559.7], [618.5, 812.5, 620.5, 730], [812.5, 1067, 814.5, 1003], [1067, 1297.7, 1069, 1237.4], [1297.7, 1574.8, 1299.7, 1481]],
  '202312-3': [[0, 226, 33, 148.5], [226, 425.9, 228, 348.2], [425.9, 630.2, 427.9, 571.5], [630.2, 826, 632.2, 745.1], [826, 1091, 828, 1033], [1091, 1314, 1093, 1253.9], [1314, 1593.5, 1316, 1482.5]],
  'cet4-202306-1': [[0, 142.6, 33, 98.1], [142.6, 284.7, 144.6, 241.9], [284.7, 434.4, 286.7, 371.5], [434.4, 647, 436.4, 565.6], [647, 841.1, 649, 755.8], [841.1, 1057.6, 843.1, 992.2], [1057.6, 1244.6, 1059.6, 1180.6], [1244.6, 1432.1, 1246.6, 1343.4]],
  'cet4-202306-2': [[0, 131.2, 33, 88.2], [131.2, 250.7, 133.2, 206.8], [250.7, 395.9, 252.7, 328.6], [395.9, 632.8, 397.9, 545.1], [632.8, 829.7, 634.8, 740.9], [829.7, 1036.9, 831.7, 969.2], [1036.9, 1214.2, 1038.9, 1148.8], [1214.2, 1426.6, 1216.2, 1332.1]],
  'cet4-202306-3': [[0, 142.6, 33, 98.1], [142.6, 284.7, 144.6, 241.9], [284.7, 434.4, 286.7, 371.5], [434.4, 647, 436.4, 565.6], [647, 841.1, 649, 755.8], [841.1, 1057.6, 843.1, 992.2], [1057.6, 1244.6, 1059.6, 1180.6], [1244.6, 1432.1, 1246.6, 1343.4]],
};

function cet6VaultPaths(rootFolder = '词屿', examLevel = 'cet6') {
  const root = clean(rootFolder, 120).replace(/\/+$/u, '') || '词屿';
  const label = examLevelLabel(examLevel);
  return {
    rootFolder: root,
    examIndexNote: `${root}/${label}题库/${CET6_INDEX_NAME}.md`,
    papersFolder: `${root}/${label}题库/历年真题`,
    transcriptsFolder: `${root}/${label}题库/听力原文`,
    audioFolder: `${root}/${label}题库/听力音频`,
    readingTransFolder: `${root}/${label}题库/阅读译文`,
    mistakeIndexNote: `${root}/错题本/${label}错题索引.md`,
  };
}

function cet6IndexBody(plugin, files, examLevel = 'cet6') {
  const { vault } = plugin.app;
  const catalog = examCatalogFor(examLevel);
  const label = examLevelLabel(examLevel);
  const levelFilesCount = catalog.filter(p => files.has(p.id)).length;
  const examRows = catalog.map(paper => {
    const file = files.get(paper.id);
    const local = file instanceof TFile && vault.getAbstractFileByPath(file.path) === file
      ? `[[${file.path.slice(0, -3)}\\|打开试卷]]` : '待导入';
    return `| ${paper.session} | 第 ${paper.set} 套 | ${local} | [在线自测与音频](<${paper.url}>) |`;
  });
  const official = '词屿/六级题库/文字版/' + CET6_SAMPLE.basename;
  const reference = examLevel === 'cet6' && vault.getAbstractFileByPath(official + '.md') instanceof TFile
    ? '\n\n' + `[[${official}|官方六级笔试样卷（文字版）]]` : '';
  return [CET6_INDEX_MARKER, '', `当前库已导入 **${levelFilesCount} / ${catalog.length}** 套${label}真题。可在词屿侧栏「题库」一键下载、批量管理或直接启动听力自查。`, '',
    '| 考次 | 套卷 | 本地文字版 | 在线题源与音频 |', '| --- | --- | --- | --- |', ...examRows, reference.trim(), '',
    CET6_INDEX_END].filter((line, index, lines) => line || lines[index - 1] !== '').join('\n');
}

async function downloadCet6Paper(plugin, folder, paper) {
  const bundledDoc = await plugin.cet6Controller?.getBundledOfficialPaperDoc?.(paper);
  if (bundledDoc) {
    plugin.cet6Controller?.cacheDocument(paper.id, bundledDoc);
    const markdown = formatCet6PaperFromDoc(paper, bundledDoc);
    return writeExamNote(plugin, folder, paper.title, markdown);
  }
  const response = await requestUrl({ url: paper.url, throw: false });
  if (response.status !== 200 || !response.text || response.text.length > 2_000_000) {
    throw new Error(`来源暂不可读（HTTP ${response.status}）。`);
  }
  await ensureCetOverridesLoaded(plugin);
  const doc = parseCet6PaperStructured(paper, response.text);
  plugin.cet6Controller?.cacheDocument(paper.id, doc);
  const markdown = formatCet6PaperFromDoc(paper, doc);
  return writeExamNote(plugin, folder, paper.title, markdown);
}

async function savedCet6Papers(plugin, primaryFolder) {
  const files = new Map();
  let overridesEnsured = false;
  const { vault } = plugin.app;
  const candidateFolders = [...new Set([
    primaryFolder,
    plugin.settings.cet6CatalogFolder,
    cet6VaultPaths(plugin.cet6RootFolder || '词屿', 'cet6').papersFolder,
    cet6VaultPaths(plugin.cet6RootFolder || '词屿', 'cet4').papersFolder,
    '词屿/六级题库/文字版/历年真题',
    '词屿/四级题库/文字版/历年真题',
  ].filter(f => typeof f === 'string'))];

  for (const folder of candidateFolders) {
    const directory = folder ? vault.getAbstractFileByPath(folder) : vault.getRoot?.();
    if (!(directory instanceof TFolder)) continue;
    for (const file of directory.children) {
      if (!(file instanceof TFile) || file.extension !== 'md') continue;
      const paper = ALL_EXAM_CATALOG.find(item => file.basename === item.title || file.basename.startsWith(item.title + ' ('));
      if (!paper || files.has(paper.id)) continue;
      try {
        const text = await vault.cachedRead ? await vault.cachedRead(file) : await vault.read(file);
        if (text.includes(paper.url) || text.includes(`# ${paper.title}`)) {
          files.set(paper.id, file);
          if (typeof patchVerifiedListeningAnswersInMarkdown === 'function') {
            if (!overridesEnsured) {
              overridesEnsured = true;
              await ensureCetOverridesLoaded(plugin);
            }
            const patched = patchVerifiedListeningAnswersInMarkdown(text, paper.id);
            if (patched.changed) {
              try {
                if (typeof vault.process === 'function') {
                  await vault.process(file, latest => patchVerifiedListeningAnswersInMarkdown(latest, paper.id).content);
                } else if (typeof vault.modify === 'function') {
                  await vault.modify(file, patched.content);
                }
              } catch (err) {
                ciyuDiagLog('cet6:patchLegacyPaper', err);
              }
            }
          }
        }
      } catch (err) {
        ciyuDiagLog('cet6:patchLegacyFolder', err);
      }
    }
  }
  return files;
}

async function saveCet6Index(plugin, indexFilePath, files, examLevel = 'cet6') {
  const { vault } = plugin.app;
  const folder = indexFilePath.includes('/') ? indexFilePath.split('/').slice(0, -1).join('/') : '';
  const basename = indexFilePath.split('/').pop().replace(/\.md$/iu, '');
  const body = cet6IndexBody(plugin, files, examLevel);
  const candidates = new Set([
    vault.getAbstractFileByPath(indexFilePath),
    examLevel === 'cet6' && plugin.settings.lastCet6Index ? vault.getAbstractFileByPath(plugin.settings.lastCet6Index) : null,
  ]);

  for (const file of candidates) {
    if (!(file instanceof TFile)) continue;
    const region = new RegExp(CET6_INDEX_MARKER + '[\\s\\S]*?' + CET6_INDEX_END);
    if (!region.test(await vault.read(file))) continue;
    let updated = false;
    await vault.process(file, content => {
      updated = region.test(content);
      return updated ? content.replace(region, () => body) : content;
    });
    if (updated) return file;
  }
  const label = examLevelLabel(examLevel);
  return writeExamNote(plugin, folder, basename, `# ${label}真题索引\n\n${body}\n`);
}

/**
 * 兼容 core-globals.d.ts 中旧签名声明；运行时 addLocalDays(now: number, days: number) 返回毫秒时间戳。
 * @param {number} now
 * @param {number} days
 * @returns {number}
 */
function addMistakeRetestDays(now, days) {
  return /** @type {any} */ (addLocalDays)(now, days);
}

// 先检查整份进度，再恢复到界面。跳过坏字段会导致下一次保存时把它们永久删掉。
function isValidExamProgress(data) {
  if (!isPlainJsonObject(data) || (data.v !== undefined && data.v !== 1)) return false;
  const { answers, gradedPapers = [], scoreHistory = {} } = data;
  if (data.activePaperId !== undefined && typeof data.activePaperId !== 'string') return false;
  if (data.activePaperSection !== undefined && typeof data.activePaperSection !== 'string') return false;
  if (!isPlainJsonObject(answers) || !isPlainJsonObject(scoreHistory)) return false;
  if (!Array.isArray(gradedPapers) || gradedPapers.some(id => typeof id !== 'string' || !id)) return false;
  for (const paper of Object.values(answers)) {
    if (!isPlainJsonObject(paper)) return false;
    for (const [q, key] of Object.entries(paper)) {
      if (!/^[1-9]\d*$/u.test(q) || !Number.isSafeInteger(Number(q)) || typeof key !== 'string' || !key) return false;
    }
  }
  for (const list of Object.values(scoreHistory)) {
    if (!Array.isArray(list)) return false;
    for (const item of list) {
      if (!Number.isFinite(item?.score)) return false;
      if (['correct', 'total', 'at'].some(k => item[k] !== undefined && !Number.isFinite(item[k]))) return false;
    }
  }
  return true;
}

/**
 * 六级闭环学习控制器（题库下载 / 批量删除与回收站撤销 / 扩展内听力自查与播放器 / 忠实原卷做题 / 错题双向块跳转）
 */
class Cet6StudyController {
  constructor(plugin) {
    this.plugin = plugin;
    this.examLevel = 'cet6';
    this.lastPaperByLevel = { cet6: '202606-1', cet4: 'cet4-202606-1' };
    this.subView = 'bank';
    this.workspaceMode = 'index';
    this.indexFilter = 'all';
    this.indexQuery = '';
    this.selectedPaperIds = ['202606-1', '202606-2', '202606-3'];
    this.savedFiles = new Map();
    this.failedByPaper = new Map();
    this.docCache = new Map();
    this.destroyed = false;
    this._alignGen = 0;
    /** @type {string | null} */
    this._activeDecodePaperId = null;
    this.bundledOfficialPapersCache = new Map();
    this.bundledTranscriptsCache = new Map();
    this.bundledQTransCache = new Map();
    this.userAnswersByPaper = new Map();
    this.gradedPapers = new Set();
    this.paperScoreHistory = new Map();
    this.selfCheckByPaper = new Map();
    this.questionTranslations = new Map();

    this.activePaperId = '202606-1';
    this.activePaperSection = 'writing';
    this.paperAnswersExpanded = false;
    this._localActivePaperTouched = false;
    this._localActiveSectionTouched = false;
    this._localTouchedPapers = new Set();
    this._savedPaperId = this.activePaperId;
    this._examProgressWrite = Promise.resolve();
    this._examProgressDirty = false;
    this._examSaveWarned = false;
    this._paperNavSeq = 0;

    this.listeningSection = 'A';
    this.listeningGroupId = '';
    this.transcriptMode = 'blind';
    this.hideChineseInBilingual = false;
    this.followHighlight = true;
    this.narrowPane = 'questions';
    this.listeningAnswersExpanded = false;
    this.loadingListeningPaper = false;
    this.listeningLoadError = '';
    this._paperLoadPromises = new Map();
    this.transcriptSaving = false;
    this.audioDownloading = false;
    this.audioDownloadPercent = 0;

    this.audio = null;
    this.audioPaperId = '';
    this.audioPlaying = false;
    this.audioCurrentTime = 0;
    this.audioDuration = 1500;
    this.audioRate = 1;
    this.audioError = '';
    this.audioStalled = false;
    this._audioStallTimer = null;
    this.clipMode = 'group';
    this.fullListeningExamMode = false;
    this.fullListeningExamFinished = false;
    this.fullListeningActiveGroupId = null;
    this._preFullExamSnapshot = null;
    this._pendingSeekTarget = null;
    this.shadowingGapRatio = 0;
    this.shadowingPauseUntil = 0;
    this._shadowingTimer = null;
    this._shadowingTick = null;
    this._shadowingAutoPaused = false;
    this._lastShadowedSentenceId = null;
    this.loopSegmentId = null;
    this.loopSentence = null;
    this.activeSegmentId = null;
    this.activeSentenceId = null;
    this._lastTimeNotify = -1;
    this._audioPlaySeq = 0;
    this._seekGraceUntil = 0;
    this._seekToken = 0;
    this._rafHighlightId = null;
    this._sliceAudio = null;
    this._slicePlaySeq = 0;
    this.playingAudioClipKey = '';
    this.audioAlignmentState = new Map();
    this.audioBlobUrls = new Map();
    this._audioBlobFetching = new Set();

    this.highlightedQuestionBlockId = null;
    this.highlightedMistakeBlockId = null;
    this.mistakeSessionFilter = 'all';
    this.mistakeTypeFilter = 'all';
    this.mistakeStatusFilter = 'all';
    this.uncertainMap = new Map();
    this.phoneticBreakdowns = new Map();

    this.overallStatus = 'not_downloaded';
    this.progressText = '';
    this.progressPercent = undefined;
    this.errorMessage = '';
    this.audioBatchBusy = null;
    this.audioBatchProgressText = '';
    this.bundledReadingTransCache = new Map();
    this.readingTransDocCache = new Map();
    this.readingTransBatchBusy = null;
    this.readingTransBatchProgressText = '';
    this.activeBankedNo = null;
    this.bankedStudyMode = false;
    this.paperCompanionTab = 'questions';
    this.checkedReadingSections = new Map();
    this.justImported = null;
    this.duplicateClickNotice = null;
    this.justDeleted = null;
    this.lastDeleteBatch = null;

    this.modalHandle = null;
    /**
     * @type {{
     *   open: boolean,
     *   activeTab: import('./ciyu-ui/types').ExamModalTab,
     *   targetFolder: string,
     *   folderError: string,
     *   busy: boolean,
     *   progressStatus: import('./ciyu-ui/types').ExamModalProps['progressStatus'],
     *   progressLabel: string,
     *   progressPercent: number | undefined,
     *   failedPapers: import('./ciyu-ui/types').FailedPaperRecord[],
     *   directUrl: string,
     *   directUrlError: string,
     *   selectedLocalFiles: import('./ciyu-ui/types').LocalImportFileItem[],
     *   importError: string,
     * } | null}
     */
    this.modalState = null;
    this.deleteModalHandle = null;
    this.localImportRawFiles = new Map();
    this._paperSearchKeywords = new Map();
    this._paperSearchKeywordsWarmed = new Set();
    this.bankedWordMetaCache = new Map();
    this.writingGrades = new Map();
    this.bankedSentenceTranslations = new Map();
  }

  activeCatalog(level = this.examLevel) {
    return examCatalogFor(level);
  }

  savedCountForLevel(level = this.examLevel) {
    return this.activeCatalog(level).filter(p => this.savedFiles.has(p.id)).length;
  }

  recomputeOverallStatus() {
    if (this.overallStatus === 'downloading') return;
    const catalog = this.activeCatalog();
    const count = this.savedCountForLevel();
    const failedCount = catalog.filter(p => this.failedByPaper.has(p.id)).length;
    if (failedCount > 0 && count > 0) this.overallStatus = 'partial';
    else if (failedCount > 0 && count === 0) this.overallStatus = 'error';
    else if (count >= catalog.length) this.overallStatus = 'downloaded';
    else if (count > 0) this.overallStatus = 'partial';
    else this.overallStatus = 'not_downloaded';
  }

  async switchExamLevel(level) {
    const next = level === 'cet4' ? 'cet4' : 'cet6';
    if (this.examLevel === next) return;
    this.lastPaperByLevel[this.examLevel] = this.activePaperId;
    this.examLevel = next;
    const catalog = this.activeCatalog(next);
    const preferred = this.lastPaperByLevel[next];
    this.activePaperId = catalog.some(p => p.id === preferred) ? preferred : catalog[0].id;
    this._localActivePaperTouched = true;
    this.selectedPaperIds = catalog.slice(0, 3).map(p => p.id);
    this.listeningSection = 'A';
    this.listeningGroupId = '';
    this.listeningLoadError = '';
    this.justImported = null;
    this.duplicateClickNotice = null;
    if (this.audioPaperId && examLevelOf(this.audioPaperId) !== next) {
      this.stopAudio();
    }
    this.recomputeOverallStatus();
    this.notify();
    if (this.subView === 'listening' || this.workspaceMode === 'listening') {
      await this.ensurePaperLoaded(this.activePaperId);
    }
  }

  paths(level = this.examLevel) {
    const targetLevel = level === 'cet4' ? 'cet4' : 'cet6';
    if (targetLevel === 'cet4') {
      return cet6VaultPaths('词屿', 'cet4');
    }
    const customFolder = clean(this.plugin.settings.cet6CatalogFolder || '', 200);
    if (customFolder && !customFolder.startsWith('词屿/六级题库')) {
      return {
        rootFolder: customFolder,
        examIndexNote: `${customFolder}/${CET6_INDEX_NAME}.md`,
        papersFolder: customFolder,
        transcriptsFolder: `${customFolder}/听力原文`,
        audioFolder: `${customFolder}/听力音频`,
        readingTransFolder: `${customFolder}/阅读译文`,
        mistakeIndexNote: `词屿/错题本/六级错题索引.md`,
      };
    }
    return cet6VaultPaths('词屿', 'cet6');
  }

  rebuildListeningDocIndexes(doc) {
    if (!doc || typeof doc !== 'object') return;
    const segById = new Map();
    const sortedSents = [];
    for (const g of doc.listening?.groups || []) {
      for (const seg of g.segments || []) {
        if (seg?.id) segById.set(seg.id, seg);
        for (const s of seg?.sentences || []) {
          if (typeof s?.startSec === 'number' && typeof s?.endSec === 'number' && s.endSec > s.startSec) {
            sortedSents.push(s);
          }
        }
      }
    }
    sortedSents.sort((a, b) => a.endSec - b.endSec);
    doc._segmentById = segById;
    doc._sortedSentences = sortedSents;
  }

  cacheDocument(paperId, doc) {
    this.rebuildListeningDocIndexes(doc);
    if (doc && EXAM_AUDIO_URL_OVERRIDES[paperId]) {
      doc.audioUrl = EXAM_AUDIO_URL_OVERRIDES[paperId];
      if (!doc.audioStatus || doc.audioStatus === 'no_audio') doc.audioStatus = 'link_only';
    }
    this.docCache.set(paperId, doc);
  }

  notify() {
    if (this.plugin.lifecycle?.signal.aborted) return;
    try { this.plugin.refresh(['exams']); } catch (err) { console.error('[ciyu-study] exams refresh failed:', err); }
    try { this.plugin.refreshWideCet6Views?.(); } catch (err) { console.error('[ciyu-study] wide refresh failed:', err); }
    if (this.modalHandle && this.modalState?.open) {
      try { this.modalHandle.update(this.buildExamModalProps()); } catch (err) { console.error('[ciyu-study] modal update failed:', err); }
    }
  }

  setSubView(subView) {
    if (!subView) return;
    this.subView = subView;
    if (subView === 'index') this.workspaceMode = 'index';
    if (subView === 'paper') this.workspaceMode = 'paper';
    this.notify();
  }

  setActiveSection(section, notify = true) {
    if (!section) return;
    this.activePaperSection = section;
    this._localActiveSectionTouched = true;
    this.saveExamProgressDebounced();
    if (notify) this.notify();
  }

  markExamProgressTouched(paperId) {
    this._examProgressDirty = true;
    if (paperId) {
      this._localTouchedPapers ??= new Set();
      this._localTouchedPapers.add(paperId);
    }
  }

  examProgressFilePath() {
    const dir = this.plugin?.manifest?.dir || `.obsidian/plugins/${this.plugin?.manifest?.id || 'ciyu-study'}`;
    return `${dir.replace(/\/+$/u, '')}/exam-progress.json`;
  }

  setUserAnswer(paperId, qNo, key = '') {
    const answers = this.userAnswers(paperId);
    if (key) answers.set(qNo, key);
    else answers.delete(qNo);
    // 首次读取可能慢于点击。清空也算修改，不能被磁盘旧答案填回。
    this._pendingAnswerEdits?.add(paperId + ':' + qNo);
    return answers;
  }

  loadExamProgress() {
    const edits = new Set();
    this._pendingAnswerEdits = edits;
    this._examProgressLoad = this._readExamProgress(edits).finally(() => {
      if (this._pendingAnswerEdits === edits) this._pendingAnswerEdits = null;
    });
    return this._examProgressLoad;
  }

  _hasPendingExamProgress() {
    return this._examProgressDirty || this.activePaperId !== this._savedPaperId;
  }

  async _readExamProgress(edits) {
    const adapter = this.plugin?.app?.vault?.adapter;
    if (!adapter?.exists || !adapter?.read) return;
    const p = this.examProgressFilePath();
    if (!(await adapter.exists(p))) return;
    // 卸载前已排队的保存仍须读完整份旧档，包括只切换过试卷的情况。
    if (this.plugin?.lifecycle?.signal?.aborted && !this._hasPendingExamProgress()) return;
    const parsed = JSON.parse(await adapter.read(p));
    if (this._pendingAnswerEdits !== edits) return;
    if (this.plugin?.lifecycle?.signal?.aborted && !this._hasPendingExamProgress()) return;
    if (!isValidExamProgress(parsed)) throw new Error('无法识别试卷进度文件。');
    const { activePaperId, activePaperSection, answers, gradedPapers = [], scoreHistory = {}, ...extra } = parsed;
    this._examProgressExtra = extra;
    // 已在当前卷作答或切换分区时，迟到的读档不能让下一题写进另一张卷。
    const keepPaper = this._localActivePaperTouched || this._hasPendingExamProgress();
    this._savedPaperId = activePaperId || this._savedPaperId;
    const touchedPapers = this._localTouchedPapers || new Set();
    if (!keepPaper && activePaperId) this.activePaperId = activePaperId;
    if (!this._localActiveSectionTouched && activePaperSection && (!activePaperId || activePaperId === this.activePaperId)) {
      this.activePaperSection = activePaperSection;
    }
    for (const [pid, obj] of Object.entries(answers)) {
      const map = this.userAnswers(pid);
      for (const [qStr, ansKey] of Object.entries(obj)) {
        const qNo = Number(qStr);
        if (!edits.has(pid + ':' + qNo)) map.set(qNo, ansKey);
      }
    }
    for (const pid of gradedPapers) {
      if (!touchedPapers.has(pid)) this.gradedPapers.add(pid);
    }
    for (const [pid, arr] of Object.entries(scoreHistory)) {
      if (!arr.length) continue;
      // 启动时可能已经交卷。保留新成绩，重复读取时不重复添加同一次记录。
      const local = this.paperScoreHistory.get(pid) || [];
      const history = arr.slice(-10).map(it => ({ correct: 0, total: 55, at: 0, ...it }));
      const earlier = history.filter(old => !local.some(item =>
        item.at === old.at && item.score === old.score && item.correct === old.correct));
      this.paperScoreHistory.set(pid, [...earlier, ...local].slice(-10));
    }
    if (!this.plugin?.lifecycle?.signal?.aborted) this.plugin.refresh?.(['lookup', 'exams']);
  }

  saveExamProgressDebounced() {
    this._examProgressDirty = true;
    if (this._examProgressSaveTimer) globalThis.clearTimeout(this._examProgressSaveTimer);
    this._examProgressSaveTimer = globalThis.setTimeout(() => {
      this._examProgressSaveTimer = null;
      void this.flushExamProgress().catch(err => ciyuDiagLog('examProgress:debouncedFlush', err));
    }, 500);
  }

  async flushExamProgress() {
    if (this._examProgressSaveTimer) {
      globalThis.clearTimeout(this._examProgressSaveTimer);
      this._examProgressSaveTimer = null;
    }
    if (this.plugin?.lifecycle?.signal?.aborted) return;
    const adapter = this.plugin?.app?.vault?.adapter;
    if (!adapter?.write) return;
    // 先等启动读取，再串行写。读失败时保留原文件，写失败后允许下一次保存。
    const write = this._examProgressWrite.then(async () => {
      await this._examProgressLoad;
      if (!this._hasPendingExamProgress()) return;
      try {
        await this._writeExamProgress(adapter);
        this._examSaveWarned = false;
      } catch (err) {
        // 连续失败只提醒一次，读档失败由启动流程单独提示。
        if (!this._examSaveWarned && !this.destroyed && !this.plugin?.lifecycle?.signal?.aborted) {
          this._examSaveWarned = true;
          new Notice('试卷进度保存失败，最近的作答可能尚未保存。请先不要退出，检查磁盘空间和同步状态。');
        }
        throw err;
      }
    });
    this._examProgressWrite = write.catch(() => { this._examProgressDirty = true; });
    return write;
  }

  async _writeExamProgress(adapter) {
    const answers = Object.create(null);
    for (const [pid, map] of this.userAnswersByPaper.entries()) {
      if (!(map instanceof Map) || map.size === 0) continue;
      const obj = {};
      for (const [qNo, k] of map.entries()) {
        if (k) obj[String(qNo)] = k;
      }
      if (Object.keys(obj).length > 0) answers[pid] = obj;
    }
    const gradedPapers = [...this.gradedPapers];
    const scoreHistory = Object.create(null);
    for (const [pid, arr] of this.paperScoreHistory.entries()) {
      if (Array.isArray(arr) && arr.length > 0) scoreHistory[pid] = arr.slice(-10);
    }
    const activePaperId = this.activePaperId;
    // 等待写入时仍可能有新作答，不能等写完才清除标记。
    this._examProgressDirty = false;
    await adapter.write(
      this.examProgressFilePath(),
      JSON.stringify({
        ...this._examProgressExtra,
        v: 1,
        activePaperId,
        activePaperSection: this.activePaperSection,
        answers,
        gradedPapers,
        scoreHistory,
      })
    );
    this._savedPaperId = activePaperId;
  }

  computeObjectiveScore497(paperId) {
    const doc = this.docCache.get(paperId);
    if (!doc) return { score: 0, correct: 0, total: 0, answered: 0 };
    const ansMap = this.userAnswers(paperId);
    let scoreHundredths = 0;
    let correct = 0;
    let total = 0;
    let answered = 0;
    const scoreQuestion = (q, weightHundredths) => {
      const fromDocAnswers = doc.answers instanceof Map
        ? doc.answers.get(q?.number)
        : (doc.answers && typeof doc.answers === 'object' ? doc.answers[q?.number] : '');
      const rawTruth = q?.answerKey || q?.answer || fromDocAnswers || '';
      const truth = String(rawTruth).trim().toUpperCase();
      if (!/^[A-Z]$/u.test(truth)) return;
      total++;
      const picked = String(ansMap.get(q.number) || '').trim().toUpperCase();
      if (!picked) return;
      answered++;
      if (picked === truth) {
        correct++;
        scoreHundredths += weightHundredths;
      }
    };
    for (const grp of (doc.listening?.groups || [])) {
      for (const q of (grp?.questions || [])) {
        scoreQuestion(q, Number(q.number) <= 15 ? 710 : 1420);
      }
    }
    for (const q of (doc.bankedCloze?.questions || [])) {
      scoreQuestion(q, 355);
    }
    for (const q of (doc.matching?.questions || [])) {
      scoreQuestion(q, 710);
    }
    for (const psg of (doc.carefulReading?.passages || [])) {
      for (const q of (psg?.questions || [])) {
        scoreQuestion(q, 1420);
      }
    }
    return {
      score: Math.round(scoreHundredths / 10) / 10,
      correct,
      total,
      answered,
    };
  }

  recordPaperScoreAttempt(paperId) {
    if (!paperId) return null;
    const { score, correct, total, answered } = this.computeObjectiveScore497(paperId);
    if (total === 0 || answered === 0) return null;
    const now = Date.now();
    const list = this.paperScoreHistory.get(paperId) || [];
    const last = list.length ? list[list.length - 1] : null;
    // 防抖：2.5 秒内重复点击「交卷/重判」且分数完全相同不重复计次
    if (last && now - last.at < 2500 && last.score === score && last.correct === correct) {
      return this.paperScoreSummary(paperId);
    }
    const next = [...list, { score, correct, total, at: now }].slice(-10);
    this.paperScoreHistory.set(paperId, next);
    return this.paperScoreSummary(paperId);
  }

  paperScoreSummary(paperId) {
    const arr = this.paperScoreHistory.get(paperId);
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const latest = arr[arr.length - 1];
    const prev = arr.length >= 2 ? arr[arr.length - 2] : null;
    const bestScore = arr.reduce((mx, item) => Math.max(mx, Number(item.score || 0)), 0);
    const prevBest = arr.length >= 2
      ? arr.slice(0, -1).reduce((mx, item) => Math.max(mx, Number(item.score || 0)), 0)
      : -1;
    return {
      latestScore: Number(latest.score || 0),
      bestScore: Number(bestScore.toFixed(1)),
      prevScore: prev ? Number(prev.score || 0) : undefined,
      deltaFromPrev: prev ? Number((Number(latest.score || 0) - Number(prev.score || 0)).toFixed(1)) : undefined,
      attemptCount: arr.length,
      isNewBest: arr.length >= 2 && Number(latest.score || 0) > prevBest,
    };
  }

  destroy() {
    this.destroyed = true;
    this._alignGen = (this._alignGen || 0) + 1;
    void this.flushExamProgress().catch(err => ciyuDiagLog('examProgress:destroyFlush', err));
    this.stopAudio();
    this.stopAudioSlice();
    for (const url of this.audioBlobUrls.values()) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    this.audioBlobUrls.clear();
    this.modalHandle?.destroy();
    this.modalHandle = null;
    this.deleteModalHandle?.destroy();
    this.deleteModalHandle = null;
  }

  async syncVaultFiles() {
    const p = this.paths();
    this.savedFiles = await savedCet6Papers(this.plugin, p.papersFolder);
    // 若历史错题记录中包含受上游盲猜影响而写错的听力标准答案，自动校准其 correctAnswer（保留用户作答）
    if (typeof verifiedListeningAnswerFor === 'function' && Array.isArray(this.plugin.data?.mistakes)) {
      const patches = [];
      for (const item of this.plugin.data.mistakes) {
        const num = Number(item?.questionNumber);
        if (!item?.paperId || !Number.isInteger(num) || num < 1 || num > 25) continue;
        const verified = verifiedListeningAnswerFor(item.paperId, num);
        if (verified && item.correctAnswer !== verified) {
          item.correctAnswer = verified;
          patches.push({ paperId: item.paperId, questionNumber: num, verified });
        }
      }
      if (patches.length > 0 && typeof this.plugin.commit === 'function') {
        try {
          await this.plugin.commit(draft => {
            if (!Array.isArray(draft.mistakes)) return;
            for (const m of draft.mistakes) {
              const p = patches.find(x => x.paperId === m?.paperId && Number(m?.questionNumber) === x.questionNumber);
              if (p) m.correctAnswer = p.verified;
            }
          }, ['exam']);
        } catch (err) { ciyuDiagLog('cet6Sync:persistMistakeFix', err); }
      }
    }
    this.recomputeOverallStatus();
    this.notify();
  }

  transcriptCandidateFolders(level = this.examLevel) {
    const p = this.paths(level);
    if (level === 'cet4') {
      return [...new Set([
        p.transcriptsFolder,
        '词屿/四级题库/文字版/历年真题/听力原文',
        `${p.papersFolder}/听力原文`,
      ].filter(Boolean))];
    }
    const customFolder = clean(this.plugin.settings.cet6CatalogFolder || '', 200).replace(/\/+$/u, '');
    return [...new Set([
      customFolder ? `${customFolder}/听力原文` : '',
      p.transcriptsFolder,
      '词屿/六级题库/文字版/历年真题/听力原文',
      `${p.papersFolder}/听力原文`,
    ].filter(Boolean))];
  }

  resolveTranscriptFile(paper, allowSibling = true) {
    if (!paper) return null;
    const { vault } = this.plugin.app;
    const level = examLevelOf(paper);
    const candidates = [paper];
    if (allowSibling) {
      const srcId = sharedListeningSourceId(paper);
      const sibling = srcId ? findExamPaper(srcId) : null;
      if (sibling && sibling.id !== paper.id) candidates.push(sibling);
    }
    for (const target of candidates) {
      const filename = `${target.title} · 听力原文.md`;
      for (const folder of this.transcriptCandidateFolders(level)) {
        const file = vault.getAbstractFileByPath(`${folder}/${filename}`);
        if (file instanceof TFile) return file;
      }
    }
    return null;
  }

  paperPathFor(paper) {
    if (!paper) return '';
    const saved = this.savedFiles.get(paper.id);
    if (saved?.path) return saved.path;
    const folder = this.paths(examLevelOf(paper)).papersFolder;
    return `${folder}/${paper.title}.md`;
  }

  transcriptPathFor(paper) {
    const existing = this.resolveTranscriptFile(paper, false);
    if (existing) return existing.path;
    const level = examLevelOf(paper);
    if (level === 'cet6') {
      const customFolder = clean(this.plugin.settings.cet6CatalogFolder || '', 200).replace(/\/+$/u, '');
      if (customFolder) return `${customFolder}/听力原文/${paper.title} · 听力原文.md`;
    }
    return `${this.paths(level).transcriptsFolder}/${paper.title} · 听力原文.md`;
  }

  // 音频引擎方法已拆出至 src/cet6-audio.js，由 installCet6AudioMethods(Cet6StudyController) 直接挂载到原型；
  // 此处保留精简委托声明供 TypeScript checkJs 跨文件校验完整方法签名。
  audioCanonicalId(paper) { return CET6_AUDIO_METHODS.audioCanonicalId.call(this, paper); }
  audioPathFor(paper) { return CET6_AUDIO_METHODS.audioPathFor.call(this, paper); }
  hasOfflineAudio(paper) { return CET6_AUDIO_METHODS.hasOfflineAudio.call(this, paper); }
  uniqueAudioPapers(level = this.examLevel) { return CET6_AUDIO_METHODS.uniqueAudioPapers.call(this, level); }
  offlineAudioStats(level = this.examLevel) { return CET6_AUDIO_METHODS.offlineAudioStats.call(this, level); }
  activeListeningGroup(paperId = this.activePaperId) { return CET6_AUDIO_METHODS.activeListeningGroup.call(this, paperId); }
  activeClipRange(paperId = this.activePaperId) { return CET6_AUDIO_METHODS.activeClipRange.call(this, paperId); }
  /** @param {number | null} [targetSec] */
  safePlayAudio(targetSec = null) { return CET6_AUDIO_METHODS.safePlayAudio.call(this, targetSec); }
  syncAudioToActiveGroup(autoPlay = false) { return CET6_AUDIO_METHODS.syncAudioToActiveGroup.call(this, autoPlay); }
  prepareAudioForPaper(paper, doc) { return CET6_AUDIO_METHODS.prepareAudioForPaper.call(this, paper, doc); }
  fallbackAudioToBlob(paper, doc, autoPlay = false) { return CET6_AUDIO_METHODS.fallbackAudioToBlob.call(this, paper, doc, autoPlay); }
  startHighlightRaf() { return CET6_AUDIO_METHODS.startHighlightRaf.call(this); }
  stopHighlightRaf() { return CET6_AUDIO_METHODS.stopHighlightRaf.call(this); }
  alignPaperAudioWaveform(paper, doc) { return CET6_AUDIO_METHODS.alignPaperAudioWaveform.call(this, paper, doc); }
  clearShadowingPause(resetSentenceGuard = false) { return CET6_AUDIO_METHODS.clearShadowingPause.call(this, resetSentenceGuard); }
  triggerShadowingPause(sent, audio) { return CET6_AUDIO_METHODS.triggerShadowingPause.call(this, sent, audio); }
  skipShadowingPause() { return CET6_AUDIO_METHODS.skipShadowingPause.call(this); }
  stopAudioSlice() { return CET6_AUDIO_METHODS.stopAudioSlice.call(this); }
  playAudioSlice(clip, rateOrOptions) { return CET6_AUDIO_METHODS.playAudioSlice.call(this, clip, rateOrOptions); }
  stopAudio() { return CET6_AUDIO_METHODS.stopAudio.call(this); }
  toggleAudioPlay() { return CET6_AUDIO_METHODS.toggleAudioPlay.call(this); }
  seekAudio(sec) { return CET6_AUDIO_METHODS.seekAudio.call(this, sec); }
  syncFullExamGroupToTime(timeSec) { return CET6_AUDIO_METHODS.syncFullExamGroupToTime.call(this, timeSec); }
  startFullListeningExam(paperId = this.activePaperId, options = {}) { return CET6_AUDIO_METHODS.startFullListeningExam.call(this, paperId, options); }
  exitFullListeningExam(options = {}) { return CET6_AUDIO_METHODS.exitFullListeningExam.call(this, options); }
  syncActiveSegmentToTime(timeSec) { return CET6_AUDIO_METHODS.syncActiveSegmentToTime.call(this, timeSec); }
  selectSegment(segId, autoPlay = false) { return CET6_AUDIO_METHODS.selectSegment.call(this, segId, autoPlay); }
  downloadAudioOffline(paperId) { return CET6_AUDIO_METHODS.downloadAudioOffline.call(this, paperId); }
  removeAudioOffline(paperId) { return CET6_AUDIO_METHODS.removeAudioOffline.call(this, paperId); }
  batchDownloadListeningAudio(level = this.examLevel) { return CET6_AUDIO_METHODS.batchDownloadListeningAudio.call(this, level); }
  batchUninstallListeningAudio(level = this.examLevel) { return CET6_AUDIO_METHODS.batchUninstallListeningAudio.call(this, level); }

  async loadBundledTranscripts(level = 'cet6') {
    await ensureCetTimingsLoaded(this.plugin);
    const key = level === 'cet4' ? 'cet4' : 'cet6';
    if (this.bundledTranscriptsCache.has(key)) return this.bundledTranscriptsCache.get(key);
    const loading = (async () => {
      try {
        const root = pluginDirectory(this.plugin);
        const adapter = this.plugin.app?.vault?.adapter;
        if (!adapter) return {};
        const gzPath = `${root}/transcripts/${key}.json.gz`;
        const jsonPath = `${root}/transcripts/${key}.json`;
        if (typeof adapter.readBinary === 'function') {
          try {
            const bin = await adapter.readBinary(gzPath);
            if (bin && bin.byteLength > 0) {
              const text = await gunzipBytesToUtf8(bin);
              const parsed = JSON.parse(text);
              if (parsed && typeof parsed === 'object') return parsed;
            }
          } catch (err) { ciyuDiagLog(`transcript:gz:${key}`, err); }
        }
        if (typeof adapter.read === 'function') {
          try {
            const text = await adapter.read(jsonPath);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch (err) { ciyuDiagLog(`transcript:json:${key}`, err); }
        }
      } catch (err) { ciyuDiagLog(`transcript:load:${key}`, err); }
      return {};
    })();
    this.bundledTranscriptsCache.set(key, loading);
    return loading;
  }

  indexPaperSearchKeywords(papersMap) {
    if (!papersMap || typeof papersMap !== 'object') return;
    this._paperSearchKeywords ??= new Map();
    for (const [id, raw] of Object.entries(papersMap)) {
      if (!raw || typeof raw !== 'object') continue;
      const parts = [
        raw.writing?.prompt?.slice(0, 180) || '',
        raw.bankedCloze?.paragraphsWithBlanks?.[0]?.slice(0, 140) || '',
        raw.matching?.title || '',
        raw.matching?.paragraphs?.[0]?.text?.slice(0, 120) || '',
        raw.carefulReading?.passages?.[0]?.paragraphs?.[0]?.slice(0, 100) || '',
        raw.carefulReading?.passages?.[1]?.paragraphs?.[0]?.slice(0, 100) || '',
        raw.translation?.sourceZh?.slice(0, 90) || '',
      ];
      const text = parts.filter(Boolean).join(' ').replace(/\s+/gu, ' ').trim();
      if (text) this._paperSearchKeywords.set(id, text);
    }
  }

  paperSearchKeywordsFor(paperId) {
    const cached = this._paperSearchKeywords?.get(paperId);
    if (cached) return cached;
    const doc = this.docCache?.get(paperId);
    if (doc) {
      this.indexPaperSearchKeywords({ [paperId]: doc });
      return this._paperSearchKeywords?.get(paperId) || '';
    }
    return '';
  }

  async loadBundledOfficialPapers(level = 'cet6') {
    const key = level === 'cet4' ? 'cet4' : 'cet6';
    if (this.bundledOfficialPapersCache.has(key)) return this.bundledOfficialPapersCache.get(key);
    const loading = (async () => {
      try {
        const root = pluginDirectory(this.plugin);
        const adapter = this.plugin.app?.vault?.adapter;
        if (!adapter) return {};
        const gzPath = `${root}/transcripts/${key}-official-papers.json.gz`;
        const jsonPath = `${root}/transcripts/${key}-official-papers.json`;
        if (typeof adapter.readBinary === 'function') {
          try {
            const bin = await adapter.readBinary(gzPath);
            if (bin && bin.byteLength > 0) {
              const text = await gunzipBytesToUtf8(bin);
              const parsed = JSON.parse(text);
              if (parsed && typeof parsed === 'object') {
                const papersMap = parsed.papers || parsed;
                this.indexPaperSearchKeywords(papersMap);
                return papersMap;
              }
            }
          } catch (err) {
            ciyuDiagLog(`officialPapers:gz:${key}`, err);
          }
        }
        if (typeof adapter.read === 'function') {
          try {
            const text = await adapter.read(jsonPath);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') {
              const papersMap = parsed.papers || parsed;
              this.indexPaperSearchKeywords(papersMap);
              return papersMap;
            }
          } catch (err) {
            ciyuDiagLog(`officialPapers:json:${key}`, err);
          }
        }
      } catch (err) {
        ciyuDiagLog(`officialPapers:load:${key}`, err);
      }
      return {};
    })();
    this.bundledOfficialPapersCache.set(key, loading);
    return loading;
  }

  async getBundledOfficialPaperDoc(paper) {
    if (!paper) return null;
    const level = examLevelOf(paper);
    const map = await this.loadBundledOfficialPapers(level);
    const raw = map?.[paper.id];
    if (!raw || typeof raw !== 'object') return null;
    return hydrateBundledOfficialDoc(paper, raw);
  }

  async getBundledTranscriptMarkdown(paper) {
    if (!paper) return '';
    const level = examLevelOf(paper);
    const map = await this.loadBundledTranscripts(level);
    if (!map || typeof map !== 'object') return '';
    if (typeof map[paper.id] === 'string' && map[paper.id].trim()) return map[paper.id];
    const siblingId = sharedListeningSourceId(paper);
    if (siblingId && typeof map[siblingId] === 'string' && map[siblingId].trim()) return map[siblingId];
    return '';
  }

  // ==================== 内置完整阅读文章翻译对照库（一键下载 / 一键删除） ====================

  readingTransPathFor(paper) {
    const level = examLevelOf(paper);
    const p = this.paths(level);
    const folder = p.readingTransFolder || `${p.rootFolder}/${examLevelLabel(level)}题库/阅读译文`;
    return `${folder}/${paper.title} · 阅读译文.md`;
  }

  hasSavedReadingTrans(paper) {
    if (!paper) return false;
    const target = this.readingTransPathFor(paper);
    return this.plugin.app?.vault?.getAbstractFileByPath?.(target) instanceof TFile;
  }

  offlineReadingTransStats(level = this.examLevel) {
    const targetLevel = level === 'cet4' ? 'cet4' : 'cet6';
    const catalog = examCatalogFor(targetLevel);
    let installed = 0;
    for (const paper of catalog) {
      if (this.hasSavedReadingTrans(paper)) installed++;
    }
    return {
      installedCount: installed,
      totalCount: catalog.length,
    };
  }

  async loadBundledReadingTranslations(level = 'cet6') {
    const key = level === 'cet4' ? 'cet4' : 'cet6';
    if (this.bundledReadingTransCache.has(key)) return this.bundledReadingTransCache.get(key);
    const loading = (async () => {
      try {
        const root = pluginDirectory(this.plugin);
        const adapter = this.plugin.app?.vault?.adapter;
        if (!adapter) return null;
        const gzPath = `${root}/transcripts/${key}-reading-trans.json.gz`;
        const jsonPath = `${root}/transcripts/${key}-reading-trans.json`;
        if (typeof adapter.readBinary === 'function') {
          try {
            const bin = await adapter.readBinary(gzPath);
            if (bin && bin.byteLength > 0) {
              const text = await gunzipBytesToUtf8(bin);
              const parsed = JSON.parse(text);
              if (parsed && typeof parsed === 'object') return parsed;
            }
          } catch (err) { ciyuDiagLog(`transcript:gz:${key}`, err); }
        }
        if (typeof adapter.read === 'function') {
          try {
            const text = await adapter.read(jsonPath);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch (err) { ciyuDiagLog(`transcript:json:${key}`, err); }
        }
      } catch (err) { ciyuDiagLog(`transcript:load:${key}`, err); }
      return null;
    })();
    this.bundledReadingTransCache.set(key, loading);
    return loading;
  }

  async ensureActiveReadingTranslationLoaded(paperId = this.activePaperId) {
    const paper = findExamPaper(paperId);
    if (!paper) return null;
    if (!this.hasSavedReadingTrans(paper)) {
      this.readingTransDocCache.delete(paper.id);
      return null;
    }
    if (this.readingTransDocCache.has(paper.id)) {
      return this.readingTransDocCache.get(paper.id);
    }
    const level = examLevelOf(paper);
    const bundle = await this.loadBundledReadingTranslations(level);
    const raw = bundle?.papers?.[paper.id];
    if (!raw) return null;
    const doc = {
      paperId: paper.id,
      banked: Array.isArray(raw.banked) ? raw.banked : [],
      matching: Array.isArray(raw.matching) ? raw.matching : [],
      careful: Array.isArray(raw.careful) ? raw.careful : [],
      notePath: this.readingTransPathFor(paper),
    };
    this.readingTransDocCache.set(paper.id, doc);
    this.notify();
    return doc;
  }

  formatReadingTranslationMarkdown(paper, raw) {
    const lines = [
      `# ${paper.title} · 阅读完整译文对照`,
      '',
      `> 来源：词屿内置离线阅读译文对照库（支持宽屏右侧对照与一键删除）`,
      '',
      '## Part III · Section A（选词填空 · 全文译文）',
      '',
    ];
    for (const [idx, p] of (raw.banked || []).entries()) {
      lines.push(`**第 ${idx + 1} 段**：${p}`, '');
    }
    lines.push('## Part III · Section B（段落匹配 · A–N 全文译文）', '');
    for (const item of (raw.matching || [])) {
      lines.push(`**${item.letter})** ${item.zh}`, '');
    }
    lines.push('## Part III · Section C（仔细阅读 · 全文译文）', '');
    for (const psg of (raw.careful || [])) {
      lines.push(`### ${psg.title || 'Passage'}`, '');
      for (const para of (psg.paragraphs || [])) {
        lines.push(para, '');
      }
    }
    return lines.join('\n').trimEnd() + '\n';
  }

  async batchDownloadReadingTranslations(level = this.examLevel) {
    const targetLevel = level === 'cet4' ? 'cet4' : 'cet6';
    const label = examLevelLabel(targetLevel);
    if (this.readingTransBatchBusy) {
      new Notice('正在处理阅读译文对照库，请稍候…');
      return;
    }
    this.readingTransBatchBusy = 'downloading';
    this.readingTransBatchProgressText = `正在加载内置${label}完整阅读译文库…`;
    this.notify();
    try {
      const bundle = await this.loadBundledReadingTranslations(targetLevel);
      const papersMap = bundle?.papers && typeof bundle.papers === 'object' ? bundle.papers : null;
      if (!papersMap) {
        new Notice(`未找到内置${label}阅读译文包，请确认插件文件完整。`);
        return;
      }
      const catalog = examCatalogFor(targetLevel);
      const p = this.paths(targetLevel);
      const folder = p.readingTransFolder || `${p.rootFolder}/${label}题库/阅读译文`;
      await this.plugin.ensureFolder(folder);
      const { vault } = this.plugin.app;
      let created = 0;
      let skipped = 0;
      for (let i = 0; i < catalog.length; i++) {
        const paper = catalog[i];
        const raw = papersMap[paper.id];
        if (!raw) continue;
        this.readingTransBatchProgressText = `正在导入${label}阅读译文 ${i + 1} / ${catalog.length}：${paper.session} 卷${paper.set}…`;
        const targetPath = this.readingTransPathFor(paper);
        if (vault.getAbstractFileByPath(targetPath) instanceof TFile) {
          skipped++;
        } else {
          const md = this.formatReadingTranslationMarkdown(paper, raw);
          await vault.create(targetPath, md);
          created++;
        }
        this.readingTransDocCache.set(paper.id, {
          paperId: paper.id,
          banked: Array.isArray(raw.banked) ? raw.banked : [],
          matching: Array.isArray(raw.matching) ? raw.matching : [],
          careful: Array.isArray(raw.careful) ? raw.careful : [],
          notePath: targetPath,
        });
      }
      new Notice(
        `${label}完整阅读译文库已就绪：新增 ${created} 套${skipped > 0 ? `（保留已有 ${skipped} 套）` : ''}，宽屏右侧可立即对照。`
      );
    } catch (err) {
      reportError(err);
    } finally {
      this.readingTransBatchBusy = null;
      this.readingTransBatchProgressText = '';
      this.notify();
    }
  }

  async batchUninstallReadingTranslations(level = this.examLevel) {
    const targetLevel = level === 'cet4' ? 'cet4' : 'cet6';
    const otherLevel = targetLevel === 'cet4' ? 'cet6' : 'cet4';
    const label = examLevelLabel(targetLevel);
    if (this.readingTransBatchBusy) {
      new Notice('正在处理阅读译文对照库，请稍候…');
      return;
    }
    const { vault } = this.plugin.app;
    const otherPaths = new Set(examCatalogFor(otherLevel).map(p => this.readingTransPathFor(p)));
    const bundle = await this.loadBundledReadingTranslations(targetLevel).catch(() => null);
    const papersMap = bundle?.papers && typeof bundle.papers === 'object' ? bundle.papers : null;

    // 仅枚举当前级别官方目录精确路径，绝不扫文件夹删除用户个人笔记；同时跳过用户修改过的官方译文
    const filesToDelete = new Map();
    let skippedModified = 0;
    for (const paper of examCatalogFor(targetLevel)) {
      const targetPath = this.readingTransPathFor(paper);
      if (otherPaths.has(targetPath)) continue;
      const f = vault.getAbstractFileByPath(targetPath);
      if (!(f instanceof TFile)) continue;
      const reader = typeof vault.cachedRead === 'function'
        ? () => vault.cachedRead(f)
        : typeof vault.read === 'function'
        ? () => vault.read(f)
        : null;
      if (reader) {
        let content = '';
        try {
          content = String(await reader());
        } catch (err) {
          ciyuDiagLog('cet6:verifyReadingTransRead', err);
          skippedModified++;
          continue;
        }
        const normalized = content.replace(/\r\n/g, '\n').trim();
        const hasPluginHeader = normalized.startsWith(`# ${paper.title} · 阅读完整译文对照`)
          && normalized.includes('> 来源：词屿内置离线阅读译文对照库');
        if (!hasPluginHeader) {
          skippedModified++;
          continue;
        }
        const raw = papersMap?.[paper.id];
        if (raw) {
          const officialMd = this.formatReadingTranslationMarkdown(paper, raw).replace(/\r\n/g, '\n').trim();
          if (normalized !== officialMd) {
            skippedModified++;
            continue;
          }
        }
      }
      filesToDelete.set(f.path, f);
    }
    if (filesToDelete.size === 0) {
      new Notice(
        skippedModified > 0
          ? `未删除任何文件：已保留 ${skippedModified} 份经过个人修改或非官方生成的阅读译文。`
          : `当前没有可卸载的${label}官方阅读译文文件。`
      );
      return;
    }
    this.readingTransBatchBusy = 'uninstalling';
    this.readingTransBatchProgressText = `正在移至回收站清理${label}阅读译文库（共 ${filesToDelete.size} 套）…`;
    this.notify();
    let removed = 0;
    try {
      for (const [filePath, file] of filesToDelete.entries()) {
        try {
          if (typeof vault.trash === 'function') await vault.trash(file, true);
          else if (typeof vault.delete === 'function') await vault.delete(file, true);
          else if (vault.adapter?.remove) await vault.adapter.remove(filePath);
          removed++;
        } catch (err) {
          ciyuDiagLog('cet6:removeOfflinePaper', err);
        }
      }
      for (const paper of examCatalogFor(targetLevel)) {
        this.readingTransDocCache.delete(paper.id);
      }
      new Notice(
        `已清理${label}官方阅读译文（共 ${removed} 套，已优先移入回收站）` +
        `${skippedModified > 0 ? `；已保留 ${skippedModified} 份个人修改文件` : ''}。`
      );
    } catch (err) {
      reportError(err);
    } finally {
      this.readingTransBatchBusy = null;
      this.readingTransBatchProgressText = '';
      this.notify();
    }
  }

  /**
   * 懒加载并缓存内置 33 套四六级听力原文的干净英文句子库（用于两阶段语境多样性轮换挖空）
   */
  async ensureExamSentenceCorpus() {
    if (Array.isArray(this._examSentenceCorpus)) return this._examSentenceCorpus;
    if (this._examSentenceCorpusPromise) return this._examSentenceCorpusPromise;
    this._examSentenceCorpusPromise = (async () => {
      const list = [];
      const seen = new Set();
      const formatLabel = (paperId, level) => {
        const m = /(\d{4})(\d{2})/.exec(String(paperId || ''));
        const lv = level === 'cet4' ? '四级' : '六级';
        return m ? `真题语境 · ${m[1]}年${Number(m[2])}月 ${lv}` : `真题语境 · ${lv}`;
      };
      for (const level of ['cet6', 'cet4']) {
        let map = null;
        try { map = await this.loadBundledTranscripts(level); } catch (err) { ciyuDiagLog(`examCorpus:loadTranscripts:${level}`, err); }
        if (!map || typeof map !== 'object') continue;
        for (const [paperId, md] of Object.entries(map)) {
          if (typeof md !== 'string' || !md.trim()) continue;
          const label = formatLabel(paperId, level);
          for (const rawLine of md.split(/\r?\n/u)) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#') || line.startsWith('>') || line.startsWith('---')) continue;
            // 剥离说话人前缀（如 **Man:** / W: / Question 1:）
            const cleaned = line
              .replace(/^\*{0,2}(?:Man|Woman|M|W|Speaker\s*\d*|Host|Interviewer|Professor)\s*[:：]\*{0,2}\s*/iu, '')
              .replace(/^Question\s*\d+\s*[:：.]\s*/iu, '')
              .replace(/[*_`]/gu, '')
              .replace(/\s+/gu, ' ')
              .trim();
            if (cleaned.length < 32 || cleaned.length > 220) continue;
            if (/[\p{Script=Han}]/u.test(cleaned)) continue;
            if (!/[A-Za-z]{4,}/u.test(cleaned)) continue;
            const norm = cleaned.toLowerCase();
            if (seen.has(norm)) continue;
            seen.add(norm);
            list.push({ sentence: cleaned, lower: norm, sourceLabel: label });
          }
        }
      }
      this._examSentenceCorpus = list;
      return list;
    })();
    return this._examSentenceCorpusPromise;
  }

  findAuthenticExamSentences(term, limit = 5) {
    const corpus = this._examSentenceCorpus;
    if (!Array.isArray(corpus) || corpus.length === 0) return [];
    const target = clean(term || '', 80);
    if (!target || /[\p{Script=Han}]/u.test(target)) return [];
    const lowerTarget = target.toLowerCase();
    const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s+');
    const needsLeft = /^[\p{Script=Latin}\d]/u.test(target);
    const right = /[\p{Script=Latin}\d]$/u.test(target) ? '(?![\\p{Script=Latin}\\d])' : '';
    const re = new RegExp(escaped + right, 'giu');
    const matchesSentence = s => {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(s)) !== null) {
        if (!needsLeft || m.index === 0 || !/[\p{Script=Latin}\d]/u.test(s[m.index - 1])) return true;
      }
      return false;
    };
    const hits = [];
    for (let i = 0; i < corpus.length && hits.length < limit; i++) {
      const item = corpus[i];
      if (!item.lower.includes(lowerTarget)) continue;
      if (matchesSentence(item.sentence)) {
        hits.push({ sentence: item.sentence, sourceLabel: item.sourceLabel });
      }
    }
    return hits;
  }

  async loadBundledListeningTranslations(level = 'cet6') {
    const key = level === 'cet4' ? 'cet4' : 'cet6';
    if (this.bundledQTransCache.has(key)) return this.bundledQTransCache.get(key);
    const loading = (async () => {
      try {
        const root = pluginDirectory(this.plugin);
        const adapter = this.plugin.app?.vault?.adapter;
        if (!adapter) return null;
        const gzPath = `${root}/transcripts/${key}-qtrans.json.gz`;
        const jsonPath = `${root}/transcripts/${key}-qtrans.json`;
        if (typeof adapter.readBinary === 'function') {
          try {
            const bin = await adapter.readBinary(gzPath);
            if (bin && bin.byteLength > 0) {
              const text = await gunzipBytesToUtf8(bin);
              const parsed = JSON.parse(text);
              if (parsed && typeof parsed === 'object') return parsed;
            }
          } catch (err) { ciyuDiagLog(`transcript:gz:${key}`, err); }
        }
        if (typeof adapter.read === 'function') {
          try {
            const text = await adapter.read(jsonPath);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch (err) { ciyuDiagLog(`transcript:json:${key}`, err); }
        }
      } catch (err) { ciyuDiagLog(`transcript:load:${key}`, err); }
      return null;
    })();
    this.bundledQTransCache.set(key, loading);
    return loading;
  }

  async getBundledListeningQuestionTranslation(paperId, questionNumber) {
    if (!paperId || !Number.isFinite(Number(questionNumber))) return null;
    const num = Number(questionNumber);
    if (num < 1 || num > 25) return null;
    const level = examLevelOf(paperId);
    const bundle = await this.loadBundledListeningTranslations(level);
    if (!bundle || typeof bundle !== 'object') return null;
    const papers = bundle.papers && typeof bundle.papers === 'object' ? bundle.papers : bundle;
    const aliases = bundle.aliases && typeof bundle.aliases === 'object' ? bundle.aliases : {};
    let canonId = aliases[paperId] || paperId;
    let paperMap = papers[canonId];
    if (!paperMap) {
      const fallbackId = sharedListeningSourceId(paperId);
      if (fallbackId) paperMap = papers[fallbackId];
    }
    const raw = paperMap?.[String(num)];
    if (!raw || typeof raw !== 'object') return null;
    const optionsZh = {};
    for (const k of ['A', 'B', 'C', 'D']) {
      if (typeof raw[k] === 'string' && raw[k].trim()) optionsZh[k] = raw[k].trim();
    }
    const stemZh = typeof raw.stemZh === 'string' && raw.stemZh.trim() ? raw.stemZh.trim() : undefined;
    if (!stemZh && Object.keys(optionsZh).length === 0) return null;
    return { stemZh, optionsZh };
  }

  async hydrateBuiltInListeningTranslations(paper, doc) {
    if (!paper?.id || !doc?.listening?.groups?.length) return;
    const allQs = doc.listening.groups.flatMap(g => g.questions || []);
    if (!allQs.length) return;
    let hydrated = false;
    for (const q of allQs) {
      if (!q?.blockId) continue;
      if (this.questionTranslations.has(q.blockId)) continue;
      const builtIn = await this.getBundledListeningQuestionTranslation(paper.id, q.number);
      if (!builtIn) continue;
      this.questionTranslations.set(q.blockId, {
        status: 'ready',
        visible: false,
        builtIn: true,
        stemZh: builtIn.stemZh,
        optionsZh: builtIn.optionsZh,
      });
      hydrated = true;
    }
    if (hydrated) this.notify();
  }

  hasSavedTranscript(paper) {
    return this.resolveTranscriptFile(paper, true) instanceof TFile;
  }

  sessionsProps() {
    this._paperSearchKeywordsWarmed ??= new Set();
    if (!this._paperSearchKeywordsWarmed.has(this.examLevel)) {
      this._paperSearchKeywordsWarmed.add(this.examLevel);
      void this.loadBundledOfficialPapers(this.examLevel)
        .then(map => {
          if (map && Object.keys(map).length > 0 && !this.plugin.lifecycle?.signal?.aborted) {
            this.notify();
          }
        })
        .catch(err => ciyuDiagLog('bank:warmSearchKeywords', err));
    }
    const grouped = new Map();
    for (const paper of this.activeCatalog()) {
      if (!grouped.has(paper.sessionId)) {
        grouped.set(paper.sessionId, {
          sessionId: paper.sessionId,
          year: paper.year,
          month: paper.month,
          sessionLabel: paper.session,
          papers: [],
        });
      }
      const savedFile = this.savedFiles.get(paper.id);
      const err = this.failedByPaper.get(paper.id);
      const offlineAudio = this.hasOfflineAudio(paper);
      const savedTranscript = this.hasSavedTranscript(paper);
      grouped.get(paper.sessionId).papers.push({
        id: paper.id,
        year: paper.year,
        month: paper.month,
        session: paper.session,
        setNumber: paper.set,
        title: paper.title,
        status: this.downloadingIds?.has(paper.id)
          ? 'downloading'
          : err
          ? 'error'
          : savedFile
          ? 'downloaded'
          : 'not_downloaded',
        audioStatus: offlineAudio ? 'local_ready' : 'link_only',
        notePath: savedFile?.path,
        transcriptNotePath: savedTranscript ? this.transcriptPathFor(paper) : undefined,
        audioFilePath: offlineAudio ? this.audioPathFor(paper) : undefined,
        sharedListeningWithId: sharedListeningSourceId(paper) || undefined,
        sourceUrl: paper.url,
        searchKeywords: this.paperSearchKeywordsFor(paper.id) || undefined,
        errorMessage: err,
      });
    }
    return [...grouped.values()];
  }

  userAnswers(paperId) {
    if (!this.userAnswersByPaper.has(paperId)) {
      this.userAnswersByPaper.set(paperId, new Map());
    }
    return this.userAnswersByPaper.get(paperId);
  }

  selfCheckState(paperId) {
    if (!this.selfCheckByPaper.has(paperId)) {
      this.selfCheckByPaper.set(paperId, { checkedGroupIds: [], fullSubmitted: false });
    }
    return this.selfCheckByPaper.get(paperId);
  }

  mistakes() {
    return Array.isArray(this.plugin.data.mistakes) ? this.plugin.data.mistakes : [];
  }

  mistakeMapForPaper(paperId) {
    const out = {};
    for (const item of this.mistakes()) {
      if (item.paperId === paperId) {
        out[item.questionNumber] = {
          mistakeId: item.id,
          mistakeBlockId: item.mistakeBlockId,
          mistakeWikiLink: item.viewMistakeWikiLink,
        };
      }
    }
    return out;
  }

  async ensurePaperLoaded(paperId) {
    const paper = findExamPaper(paperId) || this.activeCatalog()[0];
    if (!paper) return null;

    if (this._paperLoadPromises?.has(paper.id)) {
      return this._paperLoadPromises.get(paper.id);
    }

    const task = (async () => {
      let doc = this.docCache.get(paper.id);
      if (!doc) {
        this.loadingListeningPaper = true;
        this.listeningLoadError = '';
        try {
          this.notify();
          const bundledDoc = await this.getBundledOfficialPaperDoc(paper);
          if (bundledDoc) {
            doc = bundledDoc;
            this.cacheDocument(paper.id, doc);
          } else {
            let timeoutId = null;
            const timeoutPromise = new Promise((_, reject) => {
              timeoutId = setTimeout(
                () => reject(new Error('连接在线题源超时（12 秒），请检查网络或点击重试。')),
                12000
              );
            });
            let response;
            try {
              response = await Promise.race([
                requestUrl({ url: paper.url, throw: false }),
                timeoutPromise,
              ]);
            } finally {
              if (timeoutId) clearTimeout(timeoutId);
            }
            if (!response || response.status !== 200 || !response.text) {
              throw new Error(`无法连接在线题源（HTTP ${response?.status || '网络未就绪'}），请检查网络连接后重试。`);
            }
            await ensureCetOverridesLoaded(this.plugin);
            doc = parseCet6PaperStructured(paper, response.text);
            this.cacheDocument(paper.id, doc);
          }
        } catch (err) {
          this.listeningLoadError = err?.message || '加载听力题组失败。';
          return null;
        } finally {
          this.loadingListeningPaper = false;
        }
      }

      // 优先读取用户库内已保存的独立听力原文；若库内尚未保存，则自动回退读取插件内置双语听力原文（开箱即用）
      let rawTranscriptText = '';
      const transcriptFile = this.resolveTranscriptFile(paper, true);
      if (transcriptFile instanceof TFile) {
        try {
          rawTranscriptText = await this.plugin.app.vault.read(transcriptFile);
        } catch (err) {
          ciyuDiagLog('cet6:readTranscriptNote', err);
        }
      }
      if (!rawTranscriptText) {
        try {
          rawTranscriptText = await this.getBundledTranscriptMarkdown(paper);
        } catch {}
      }
      if (rawTranscriptText) {
        try {
          const parsed = parseTranscriptMarkdownIntoSegments(rawTranscriptText, paper.id);
          // 若库内用户旧版听力原文尚无原声题目，则自动从内置最新原文包补入本卷原声题目与同步译文
          let fallbackGroupedQuestions = null;
          if (!parsed.spokenQuestions?.length && transcriptFile instanceof TFile) {
            try {
              const bundledMd = await this.getBundledTranscriptMarkdown(paper);
              if (bundledMd) {
                const bundledParsed = parseTranscriptMarkdownIntoSegments(bundledMd, paper.id);
                if (bundledParsed.groupedQuestions?.size) {
                  fallbackGroupedQuestions = bundledParsed.groupedQuestions;
                }
              }
            } catch {}
          }
          if (parsed.segments.length > 0 && doc.listening.groups.length > 0) {
            const groupedSegs = parsed.groupedSegments;
            if (groupedSegs && groupedSegs.size > 0) {
              doc.listening.groups.forEach((grp, idx) => {
                const matchedSegs = groupedSegs.get(idx) || [];
                grp.segments = matchedSegs;
                const matchedQs = parsed.groupedQuestions?.get(idx) || fallbackGroupedQuestions?.get(idx) || [];
                grp.spokenQuestions = matchedQs;
                estimateSegmentTimingsForGroup(grp, idx);
                ensureGroupSentenceUnits(grp);
                applyExactSentenceTimingsForGroup(paper.id, grp, idx);
                applySpokenQuestionTimingsForGroup(paper.id, grp);
                grp.timestampLevel = grp.timestampLevel === 'sentence'
                  ? 'sentence'
                  : parsed.timestampLevel !== 'none'
                  ? parsed.timestampLevel
                  : (grp.timeRangeLabel ? 'paragraph' : 'none');
                grp.hasTimestamps = grp.timestampLevel !== 'none' || Boolean(grp.timeRangeLabel);
              });
            } else {
              const perGroup = Math.max(1, Math.ceil(parsed.segments.length / doc.listening.groups.length));
              doc.listening.groups.forEach((grp, idx) => {
                const slice = parsed.segments.slice(idx * perGroup, (idx + 1) * perGroup);
                grp.segments = slice.length ? slice : idx === 0 ? parsed.segments : [];
                const matchedQs = parsed.groupedQuestions?.get(idx) || fallbackGroupedQuestions?.get(idx) || [];
                grp.spokenQuestions = matchedQs;
                estimateSegmentTimingsForGroup(grp, idx);
                ensureGroupSentenceUnits(grp);
                applyExactSentenceTimingsForGroup(paper.id, grp, idx);
                applySpokenQuestionTimingsForGroup(paper.id, grp);
                grp.timestampLevel = grp.timestampLevel === 'sentence'
                  ? 'sentence'
                  : parsed.timestampLevel !== 'none'
                  ? parsed.timestampLevel
                  : (grp.timeRangeLabel ? 'paragraph' : 'none');
                grp.hasTimestamps = grp.timestampLevel !== 'none' || Boolean(grp.timeRangeLabel);
              });
            }
          }
        } catch {}
      }

      try {
        await this.hydrateBuiltInListeningTranslations(paper, doc);
      } catch {}

      this.rebuildListeningDocIndexes(doc);

      if (paper.id === this.activePaperId) {
        if (!this.listeningGroupId || !doc.listening.groups.some(g => g.id === this.listeningGroupId)) {
          const firstInSec = doc.listening.groups.find(g => g.section === this.listeningSection) || doc.listening.groups[0];
          if (firstInSec) {
            this.listeningSection = firstInSec.section;
            this.listeningGroupId = firstInSec.id;
          }
        }
        this.prepareAudioForPaper(paper, doc);
      }
      return doc;
    })();

    this._paperLoadPromises.set(paper.id, task);
    try {
      return await task;
    } finally {
      if (this._paperLoadPromises.get(paper.id) === task) {
        this._paperLoadPromises.delete(paper.id);
      }
      this.notify();
    }
  }

  // 听力播放、进度控制、跟读停顿、声学波形对齐、原声例句切片与整卷模考音频同步已拆出至 src/cet6-audio.js

  async downloadPapersBatch(paperIds, customRootFolder) {
    if (this.plugin.cet6ImportRunning) {
      new Notice('已有真题下载正在进行中。');
      return;
    }
    const targetPapers = ALL_EXAM_CATALOG.filter(p => paperIds.includes(p.id));
    if (!targetPapers.length) {
      new Notice('请先勾选至少一套真题。');
      return;
    }

    const p = customRootFolder !== undefined
      ? (customRootFolder
          ? {
              rootFolder: customRootFolder,
              examIndexNote: `${customRootFolder}/${CET6_INDEX_NAME}.md`,
              papersFolder: `${customRootFolder}/历年真题`,
              transcriptsFolder: `${customRootFolder}/听力原文`,
              audioFolder: `${customRootFolder}/听力音频`,
              mistakeIndexNote: `词屿/错题本/六级错题索引.md`,
            }
          : cet6VaultPaths('词屿'))
      : this.paths();

    this.plugin.cet6ImportRunning = true;
    this.overallStatus = 'downloading';
    this.justImported = null;
    this.justDeleted = null;
    this.duplicateClickNotice = null;
    this.downloadingIds = new Set(targetPapers.map(item => item.id));
    this.progressPercent = 5;
    this.progressText = '正在初始化「词屿」题库与错题目录…';
    if (this.modalState) {
      this.modalState.busy = true;
      this.modalState.progressStatus = 'running';
      this.modalState.progressPercent = 5;
      this.modalState.progressLabel = this.progressText;
      this.modalState.failedPapers = [];
    }
    this.notify();

    try {
      for (const dir of [p.papersFolder, p.transcriptsFolder, p.audioFolder, '词屿/错题本']) {
        if (dir) await this.plugin.ensureFolder(dir);
      }

      const files = await savedCet6Papers(this.plugin, p.papersFolder);
      let newlyImportedCount = 0;
      let primaryImported = null;
      const failedList = [];

      for (const [idx, paper] of targetPapers.entries()) {
        const pct = Math.round(((idx + 1) * 90) / targetPapers.length);
        this.progressPercent = pct;
        this.progressText = `正在下载并排版 (${idx + 1}/${targetPapers.length})：${paper.title}`;
        if (this.modalState) {
          this.modalState.progressPercent = pct;
          this.modalState.progressLabel = this.progressText;
        }
        this.notify();

        if (files.has(paper.id)) {
          this.downloadingIds.delete(paper.id);
          if (!primaryImported) primaryImported = paper;
          continue;
        }

        try {
          const created = await downloadCet6Paper(this.plugin, p.papersFolder, paper);
          files.set(paper.id, created);
          this.failedByPaper.delete(paper.id);
          newlyImportedCount++;
          if (!primaryImported) primaryImported = paper;
        } catch (err) {
          const reason = err?.message || '下载失败';
          this.failedByPaper.set(paper.id, reason);
          failedList.push({ paperId: paper.id, title: paper.title, reason });
        } finally {
          this.downloadingIds.delete(paper.id);
        }
      }

      this.savedFiles = files;
      const indexFile = await saveCet6Index(this.plugin, p.examIndexNote, files, this.examLevel);
      await this.ensureMistakeIndexExists();

      await this.plugin.commit(draft => {
        draft.settings.cet6CatalogFolder = p.papersFolder === '词屿/六级题库/历年真题'
          ? '词屿/六级题库/历年真题'
          : p.rootFolder;
        draft.settings.lastCet6Index = indexFile.path;
        if (primaryImported && files.get(primaryImported.id)) {
          draft.settings.lastExamNote = files.get(primaryImported.id).path;
        }
      }, ['exams']);

      this.progressPercent = 100;
      if (primaryImported) {
        this.activePaperId = primaryImported.id;
        this.justImported = {
          count: newlyImportedCount || targetPapers.length,
          primaryPaperId: primaryImported.id,
          primaryPaperTitle: primaryImported.title,
          indexNotePath: indexFile.path,
        };
      }

      if (this.modalState) {
        this.modalState.busy = false;
        this.modalState.failedPapers = failedList;
        this.modalState.progressPercent = 100;
        if (failedList.length === 0) {
          this.modalState.progressStatus = 'completed';
          this.modalState.open = false;
        } else {
          this.modalState.progressStatus = files.size > 0 ? 'partial_error' : 'error';
          this.modalState.progressLabel = `已完成 ${targetPapers.length - failedList.length} 套，${failedList.length} 套需重试。`;
        }
      }

      new Notice(
        failedList.length
          ? `已导入 ${files.size} 套真题，${failedList.length} 套失败可重试。`
          : `成功导入${examLevelLabel(this.examLevel)}真题并更新索引（共收录 ${this.savedCountForLevel()} 套）。`
      );
    } finally {
      this.plugin.cet6ImportRunning = false;
      this.downloadingIds = new Set();
      if (this.modalState) this.modalState.busy = false;
      await this.syncVaultFiles();
    }
  }

  async handleSinglePaperDownload(paperId) {
    await this.syncVaultFiles();
    const existing = this.savedFiles.get(paperId);
    const paper = findExamPaper(paperId);
    if (!paper) return;
    if (existing instanceof TFile) {
      this.duplicateClickNotice = {
        paperId: paper.id,
        title: paper.title,
        notePath: existing.path,
      };
      this.notify();
      return;
    }
    await this.downloadPapersBatch([paperId]);
  }

  openDeleteConfirmModal(paperIds) {
    const validIds = paperIds.filter(id => this.savedFiles.has(id));
    if (!validIds.length) {
      new Notice('当前所选套卷尚未导入本地库，无需删除。');
      return;
    }

    const targets = validIds.map(id => {
      const paper = findExamPaper(id);
      const file = this.savedFiles.get(id);
      const mCount = this.mistakes().filter(m => m.paperId === id).length;
      return {
        paperId: id,
        title: paper?.title || id,
        session: paper?.session || '',
        notePath: file?.path || '',
        hasTranscript: paper ? this.hasSavedTranscript(paper) : false,
        hasOfflineAudio: paper ? this.hasOfflineAudio(paper) : false,
        mistakeCount: mCount,
      };
    });

    /** @type {import('./ciyu-ui/types').ExamDeleteConfirmModalProps} */
    let modalProps = {
      open: true,
      targets,
      busy: false,
      trashFolderLabel: STUDY_TRASH,
      options: {
        mode: 'trash',
        updateIndexNote: true,
        deleteAssociatedMedia: false,
        deleteAssociatedMistakes: false,
        acknowledgePermanent: false,
      },
    };

    this.deleteModalHandle?.destroy();
    this.deleteModalHandle = CiyuUI.createExamDeleteConfirmModal(modalProps, {
      onClose: () => {
        modalProps = { ...modalProps, open: false };
        this.deleteModalHandle?.update(modalProps);
        this.deleteModalHandle?.destroy();
        this.deleteModalHandle = null;
      },
      onOptionsChange: nextOptions => {
        modalProps = { ...modalProps, options: nextOptions, errorMessage: undefined };
      },
      onConfirmDelete: async (ids, options) => {
        modalProps = { ...modalProps, busy: true, errorMessage: undefined };
        this.deleteModalHandle?.update(modalProps);
        try {
          await this.executeBatchDelete(ids, options);
          modalProps = { ...modalProps, open: false, busy: false };
          this.deleteModalHandle?.update(modalProps);
          this.deleteModalHandle?.destroy();
          this.deleteModalHandle = null;
        } catch (err) {
          modalProps = {
            ...modalProps,
            busy: false,
            errorMessage: err?.message || '删除失败，请重试。',
          };
          this.deleteModalHandle?.update(modalProps);
        }
      },
    });

    CiyuUI.applyGlassPreferences(this.deleteModalHandle.element, appearance(this.plugin.settings, this.plugin));
    document.body.appendChild(this.deleteModalHandle.element);
  }

  async removeOrTrashVaultFile(file, mode, restoreRecords) {
    if (!file) return;
    if (mode === 'trash') {
      await this.plugin.ensureFolder(STUDY_TRASH);
      const originalPath = file.path;
      const targetPath = `${STUDY_TRASH}/${randomUUID().slice(0, 8)} ${file.name}`;
      await this.plugin.app.vault.rename(file, targetPath);
      restoreRecords.push({ file, originalPath });
    } else {
      if (this.plugin.app.vault.delete) {
        await this.plugin.app.vault.delete(file, true);
      } else if (this.plugin.app.fileManager?.trashFile) {
        await this.plugin.app.fileManager.trashFile(file);
      }
    }
  }

  async executeBatchDelete(paperIds, options) {
    if (options.mode === 'permanent' && !options.acknowledgePermanent) {
      throw new Error('请先勾选永久删除确认选项。');
    }

    await this.syncVaultFiles();
    const restoreRecords = [];
    const deletingSet = new Set(paperIds);
    let deletedCount = 0;

    for (const id of paperIds) {
      const file = this.savedFiles.get(id);
      if (!(file instanceof TFile)) continue;
      if (this.audioPaperId === id) this.stopAudio();
      await this.removeOrTrashVaultFile(file, options.mode, restoreRecords);
      this.savedFiles.delete(id);
      deletedCount++;

      if (options.deleteAssociatedMedia) {
        const paper = findExamPaper(id);
        if (paper) {
          // 若同考次其他仍保留的套卷共用听力，保护共用资源不误删
          const siblingStillImported = examCatalogFor(examLevelOf(paper)).some(
            other =>
              other.sessionId === paper.sessionId &&
              !deletingSet.has(other.id) &&
              this.savedFiles.has(other.id)
          );
          if (!siblingStillImported) {
            const trFile = this.plugin.app.vault.getAbstractFileByPath(this.transcriptPathFor(paper));
            if (trFile) await this.removeOrTrashVaultFile(trFile, options.mode, restoreRecords);
            const auFile = this.plugin.app.vault.getAbstractFileByPath(this.audioPathFor(paper));
            if (auFile) await this.removeOrTrashVaultFile(auFile, options.mode, restoreRecords);
          }
        }
      }
    }

    if (options.deleteAssociatedMistakes) {
      await this.plugin.commit(draft => {
        draft.mistakes = (draft.mistakes || []).filter(m => !deletingSet.has(m.paperId));
      }, ['exams']);
      await this.saveMistakeIndex();
    }

    if (options.updateIndexNote) {
      const p = this.paths();
      const idxFile = this.plugin.app.vault.getAbstractFileByPath(p.examIndexNote);
      if (idxFile instanceof TFile || this.savedFiles.size > 0) {
        await saveCet6Index(this.plugin, p.examIndexNote, this.savedFiles, this.examLevel);
      }
    }

    this.selectedPaperIds = this.selectedPaperIds.filter(id => !deletingSet.has(id));
    this.justImported = null;
    this.lastDeleteBatch = options.mode === 'trash' && restoreRecords.length ? restoreRecords : null;
    this.justDeleted = {
      count: deletedCount,
      mode: options.mode,
      canUndo: Boolean(this.lastDeleteBatch),
    };

    await this.syncVaultFiles();
    new Notice(
      options.mode === 'trash'
        ? `已将 ${deletedCount} 套真题移入「${STUDY_TRASH}」，可随时撤销恢复。`
        : `已彻底删除 ${deletedCount} 套真题。`
    );
  }

  async undoLastBatchDelete() {
    if (!this.lastDeleteBatch?.length) return;
    const records = this.lastDeleteBatch;
    this.lastDeleteBatch = null;
    let restored = 0;
    for (const { file, originalPath } of records) {
      if (this.plugin.app.vault.getAbstractFileByPath(file.path) !== file) continue;
      if (this.plugin.app.vault.getAbstractFileByPath(originalPath)) continue;
      const parentDir = originalPath.split('/').slice(0, -1).join('/');
      if (parentDir) await this.plugin.ensureFolder(parentDir);
      await this.plugin.app.vault.rename(file, originalPath);
      restored++;
    }
    this.justDeleted = null;
    await this.syncVaultFiles();
    const p = this.paths();
    if (this.plugin.app.vault.getAbstractFileByPath(p.examIndexNote) instanceof TFile) {
      await saveCet6Index(this.plugin, p.examIndexNote, this.savedFiles, this.examLevel);
    }
    new Notice(`已从回收站恢复 ${restored} 个真题文件。`);
  }

  async downloadTranscriptMarkdown(paperId) {
    const paper = findExamPaper(paperId);
    if (!paper || this.transcriptSaving) return;
    const existingTranscript = this.resolveTranscriptFile(paper, false);
    if (existingTranscript instanceof TFile) {
      new Notice(`库内已有完整听力原文「${existingTranscript.path}」`);
      await this.plugin.app.workspace.openLinkText(existingTranscript.path, '', false);
      return;
    }
    const doc = await this.ensurePaperLoaded(paper.id);
    if (!doc) return;

    this.transcriptSaving = true;
    this.notify();
    try {
      const fullPath = this.transcriptPathFor(paper);
      const targetFolder = fullPath.includes('/') ? fullPath.slice(0, fullPath.lastIndexOf('/')) : this.paths().transcriptsFolder;
      await this.plugin.ensureFolder(targetFolder);
      const out = [
        `# ${paper.title} · 听力原文与自查对照`,
        `> [!info]- 来源说明\n> 题源：[${paper.title}](<${paper.url}>)${doc.audioUrl ? ` · [听力音频 MP3](<${doc.audioUrl}>)` : ''}`,
      ];
      for (const grp of doc.listening.groups) {
        out.push(`## ${grp.sectionLabel} · ${grp.title}（${grp.questionRange}）`);
        if (grp.segments.length > 0) {
          for (const seg of grp.segments) {
            out.push(`**${seg.speaker}**${seg.timeLabel ? ` \`[${seg.timeLabel}]\`` : ''}\n${seg.textEn}`);
            if (seg.translationZh) out.push(`> ${seg.translationZh}`);
          }
        } else {
          out.push('_（当前在线题源未内置独立听力文字稿，你可以在此文件中补充英文/双语原文，词屿会自动识别并用于精听对照。）_');
        }
        if (Array.isArray(grp.spokenQuestions) && grp.spokenQuestions.length > 0) {
          out.push('### 原声提问');
          for (const sq of grp.spokenQuestions) {
            out.push(`**Question ${sq.number}：** ${sq.en}${sq.zh ? `\n> 译文：${sq.zh}` : ''}`);
          }
        }
        out.push(
          '### 对应自查题目',
          ...grp.questions.map(
            q =>
              `**${q.number}.** ${q.stem || ''}\n` +
              q.options.map(o => `- **${o.key})** ${o.text}`).join('\n') +
              `\n> [!check]- 答案与解析\n> **正确答案：${q.answerKey}**${q.explanation ? ` — ${q.explanation}` : ''}`
          )
        );
      }

      const fullPath2 = this.transcriptPathFor(paper);
      const existing = this.plugin.app.vault.getAbstractFileByPath(fullPath2);
      const markdown = out.join('\n\n') + '\n';
      if (existing instanceof TFile) {
        await this.plugin.app.vault.process(existing, () => markdown);
      } else {
        await this.plugin.app.vault.create(fullPath2, markdown);
      }

      // 在已导入的原卷笔记中补入可跳转双链
      const paperFile = this.savedFiles.get(paper.id);
      if (paperFile instanceof TFile) {
        const linkLine = `[[${fullPath2.slice(0, -3)}|打开配套听力原文与自查对照笔记]]`;
        await this.plugin.app.vault.process(paperFile, text =>
          text.includes(linkLine) ? text : text.replace('## 听力材料\n\n', `## 听力材料\n\n${linkLine}\n\n`)
        );
      }

      new Notice(`已保存听力全文至「${fullPath2}」`);
    } finally {
      this.transcriptSaving = false;
      this.notify();
    }
  }

  async savePastedTranscript(paperId, rawText) {
    const paper = findExamPaper(paperId);
    if (!paper || !rawText.trim()) return;
    const fullPath = this.transcriptPathFor(paper);
    const targetFolder = fullPath.includes('/') ? fullPath.slice(0, fullPath.lastIndexOf('/')) : this.paths().transcriptsFolder;
    await this.plugin.ensureFolder(targetFolder);
    const content = `# ${paper.title} · 听力原文\n\n${rawText.trim()}\n`;
    const existing = this.plugin.app.vault.getAbstractFileByPath(fullPath);
    if (existing instanceof TFile) {
      await this.plugin.app.vault.process(existing, () => content);
    } else {
      await this.plugin.app.vault.create(fullPath, content);
    }
    await this.ensurePaperLoaded(paperId);
    if (this.transcriptMode === 'blind') this.transcriptMode = 'en';
    this.notify();
    new Notice('已保存并启用本套听力原文对照！');
  }

  // 离线 MP3 下载/卸载与批量音频管理方法已拆出至 src/cet6-audio.js

  async ensureMistakeIndexExists() {
    const path = this.paths().mistakeIndexNote;
    if (this.plugin.app.vault.getAbstractFileByPath(path) instanceof TFile) return;
    await this.saveMistakeIndex();
  }

  async saveMistakeIndex() {
    const p = this.paths();
    const dir = p.mistakeIndexNote.split('/').slice(0, -1).join('/');
    if (dir) await this.plugin.ensureFolder(dir);
    const list = this.mistakes();
    const lines = [
      '# 六级错题索引',
      '',
      `共收录 **${list.length}** 道错题（待复习 ${list.filter(m => m.status === 'reviewing').length} 道 · 已掌握 ${list.filter(m => m.status === 'mastered').length} 道）。`,
      '',
    ];
    for (const item of list) {
      lines.push(
        `## ${item.paperTitle} · 第 ${item.questionNumber} 题（${item.questionTypeLabel}）`,
        `- **状态**：${item.status === 'mastered' ? '已掌握' : '待复习'} · **我的答案**：\`${item.myAnswer || '未作答'}\` · **正确答案**：\`${item.correctAnswer}\``,
        item.stemPreview ? `- **题干摘要**：${cet6Text(item.stemPreview)}` : '',
        item.note ? `- **复盘备注**：${cet6Text(item.note)}` : '',
        `- **定位跳转**：${item.backToQuestionWikiLink} ^${item.mistakeBlockId}`,
        ''
      );
    }
    const markdown = lines.filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n') + '\n';
    const existing = this.plugin.app.vault.getAbstractFileByPath(p.mistakeIndexNote);
    if (existing instanceof TFile) {
      await this.plugin.app.vault.process(existing, () => markdown);
    } else {
      await this.plugin.app.vault.create(p.mistakeIndexNote, markdown);
    }
  }

  uncertainQuestions(paperId) {
    if (!this.uncertainMap.has(paperId)) this.uncertainMap.set(paperId, new Set());
    return this.uncertainMap.get(paperId);
  }

  toggleUncertainQuestion(paperId, questionNumber) {
    const set = this.uncertainQuestions(paperId);
    if (set.has(questionNumber)) set.delete(questionNumber);
    else set.add(questionNumber);
    this.notify();
  }

  resolveQuestionOptionsFromCache(paperId, questionNumber) {
    const doc = this.docCache.get(paperId);
    if (!doc) return undefined;
    for (const grp of (doc.listening?.groups || [])) {
      const hit = grp.questions?.find(q => q.number === questionNumber);
      if (hit?.options?.length) return hit.options.map(o => ({ key: o.key, text: o.text }));
    }
    for (const p of (doc.carefulReading?.passages || [])) {
      const hit = p.questions?.find(q => q.number === questionNumber);
      if (hit?.options?.length) return hit.options.map(o => ({ key: o.key, text: o.text }));
    }
    return undefined;
  }

  buildMistakeEntry(payload, now = Date.now()) {
    const paper = findExamPaper(payload.paperId);
    const savedNote = this.savedFiles.get(payload.paperId);
    const levelPaths = this.paths(paper ? examLevelOf(paper) : this.examLevel);
    const noteLinkTarget = savedNote ? savedNote.path.slice(0, -3) : (paper?.title || payload.paperId);
    const questionBlockId = payload.blockId || `cet6-${payload.paperId}-q${payload.questionNumber}`;
    const mistakeBlockId = `mistake-${payload.paperId}-q${payload.questionNumber}`;
    const typeLabels = {
      listening: '听力',
      banked_cloze: '选词填空',
      matching: '段落匹配',
      careful_reading: '仔细阅读',
      writing_translation: '写作/翻译',
    };
    const isUncertain = this.uncertainQuestions(payload.paperId).has(payload.questionNumber);
    const myAns = payload.myAnswer || '未作答';
    const inferredMismatch = payload.confidenceMismatch || (
      myAns === payload.correctAnswer
        ? (isUncertain ? 'low_conf_lucky' : undefined)
        : (myAns !== '未作答' && !isUncertain ? 'high_conf_wrong' : 'low_conf_wrong')
    );
    const resolvedOptions = Array.isArray(payload.options) && payload.options.length > 0
      ? payload.options.map(o => ({ key: o.key, text: o.text }))
      : this.resolveQuestionOptionsFromCache(payload.paperId, payload.questionNumber);
    return {
      id: `${payload.paperId}-q${payload.questionNumber}`,
      mistakeBlockId,
      questionBlockId,
      paperId: payload.paperId,
      paperTitle: paper?.title || payload.paperId,
      paperNotePath: savedNote?.path || `${levelPaths.papersFolder}/${paper?.title || payload.paperId}.md`,
      session: paper?.session || '',
      setLabel: paper ? `第 ${paper.set} 套` : '',
      questionNumber: payload.questionNumber,
      questionType: payload.questionType,
      questionTypeLabel: typeLabels[payload.questionType] || '客观题',
      stemPreview: payload.stemPreview || '',
      ...(resolvedOptions ? { options: resolvedOptions } : {}),
      myAnswer: myAns,
      correctAnswer: payload.correctAnswer,
      ...(inferredMismatch ? { confidenceMismatch: inferredMismatch } : {}),
      causeTags: Array.isArray(payload.causeTags) ? payload.causeTags.slice(0, 6) : [],
      retestDue: addMistakeRetestDays(now, 1),
      retestStep: 0,
      retestStreak: 0,
      note: '',
      status: 'reviewing',
      backToQuestionWikiLink: `[[${noteLinkTarget}#^${questionBlockId}|回到原题]]`,
      viewMistakeWikiLink: `[[${levelPaths.mistakeIndexNote.slice(0, -3)}#^${mistakeBlockId}|查看错题记录]]`,
      createdAt: localDay(),
    };
  }

  async addMistakeEntriesBatch(payloads) {
    const list = Array.isArray(payloads) ? payloads.filter(p => p && p.paperId && p.questionNumber) : [];
    if (!list.length) return;
    const now = Date.now();
    const entries = list.map(p => this.buildMistakeEntry(p, now));
    await this.plugin.commit(draft => {
      draft.mistakes ??= [];
      for (const entry of entries) {
        const idx = draft.mistakes.findIndex(m => m.id === entry.id);
        if (idx >= 0) {
          draft.mistakes[idx] = {
            ...draft.mistakes[idx],
            myAnswer: entry.myAnswer,
            ...(entry.options ? { options: entry.options } : {}),
            ...(entry.confidenceMismatch ? { confidenceMismatch: entry.confidenceMismatch } : {}),
            status: 'reviewing',
            retestDue: addMistakeRetestDays(now, 1),
          };
        } else {
          draft.mistakes.unshift(entry);
        }
      }
    }, ['exams']);
    await this.saveMistakeIndex();
  }

  async addMistakeEntry(payload) {
    await this.addMistakeEntriesBatch([payload]);
  }

  async jumpToOriginalQuestion(item) {
    this.activePaperId = item.paperId;
    this.highlightedQuestionBlockId = item.questionBlockId;

    // 若原卷 Markdown 已在库内，也在 Obsidian 主窗口打开并定位到对应 #^blockId
    const savedFile = this.savedFiles.get(item.paperId) ||
      this.plugin.app.vault.getAbstractFileByPath(item.paperNotePath);
    if (savedFile instanceof TFile && this.plugin.app.workspace.openLinkText) {
      await this.plugin.app.workspace.openLinkText(
        `${savedFile.path.slice(0, -3)}#^${item.questionBlockId}`,
        this.paths().mistakeIndexNote,
        false
      );
    }

    if (item.questionType === 'listening') {
      await this.openListeningSelfCheck(item.paperId, item.questionNumber);
    } else {
      await this.openPaperReader(item.paperId);
    }
  }

  isAutoWideExamEnabled() {
    return Boolean(this.plugin?.settings?.autoWideExam);
  }

  hasWideLeafOpen() {
    return Boolean(this.plugin?.app?.workspace?.getLeavesOfType?.(CET6_WIDE_VIEW)?.length);
  }

  async setAutoWideExam(enabled) {
    const next = Boolean(enabled);
    if (typeof this.plugin?.commit === 'function') {
      await this.plugin.commit(draft => {
        if (!draft.settings) draft.settings = {};
        draft.settings.autoWideExam = next;
      }, ['exams']);
    } else if (this.plugin?.settings) {
      this.plugin.settings.autoWideExam = next;
    }
    this.notify();
    if (next && !this.hasWideLeafOpen() && typeof this.plugin?.openWideCet6Workspace === 'function') {
      if (this.subView === 'paper' || this.subView === 'listening') {
        await this.plugin.openWideCet6Workspace(this.subView, this.activePaperId);
      }
    }
    if (typeof Notice === 'function') {
      new Notice(next ? '已开启「做题自动宽屏」：进入原卷或精听将自动在主区双栏展开' : '已关闭「做题自动宽屏」');
    }
  }

  async openPaperReader(paperId, options = {}) {
    const navSeq = (this._paperNavSeq = (this._paperNavSeq || 0) + 1);
    await ensureCetTimingsLoaded(this.plugin);
    if (this._paperNavSeq !== navSeq) return;
    const targetId = paperId || this.activePaperId || '202606-1';
    if (targetId !== this.activePaperId) {
      this.listeningSection = 'A';
      this.listeningGroupId = '';
      this.loopSegmentId = null;
      this.loopSentence = null;
    }
    this.activePaperId = targetId;
    this._localActivePaperTouched = true;
    this.subView = 'paper';
    this.workspaceMode = 'paper';
    if (
      !options?.skipAutoWide &&
      this.isAutoWideExamEnabled() &&
      !this.hasWideLeafOpen() &&
      typeof this.plugin?.openWideCet6Workspace === 'function'
    ) {
      await this.plugin.openWideCet6Workspace('paper', targetId);
      return;
    }
    await this.ensurePaperLoaded(targetId);
    if (this._paperNavSeq !== navSeq || this.activePaperId !== targetId) return;
    this.notify();
  }

  async openListeningSelfCheck(paperId, focusQuestionNo, options = {}) {
    const navSeq = (this._paperNavSeq = (this._paperNavSeq || 0) + 1);
    await ensureCetTimingsLoaded(this.plugin);
    if (this._paperNavSeq !== navSeq) return;
    const targetId = paperId || this.activePaperId || '202606-1';
    const switchingPaper = targetId !== this.activePaperId;
    if (this.fullListeningExamMode) {
      this.fullListeningExamMode = false;
      this.fullListeningExamFinished = false;
      this.fullListeningActiveGroupId = null;
      this._preFullExamSnapshot = null;
    }
    if (switchingPaper) {
      this.loopSegmentId = null;
      this.loopSentence = null;
      if (!focusQuestionNo) {
        this.listeningSection = 'A';
        this.listeningGroupId = '';
      }
    }
    this.activePaperId = targetId;
    this._localActivePaperTouched = true;
    this.subView = 'listening';
    if (
      !options?.skipAutoWide &&
      this.isAutoWideExamEnabled() &&
      !this.hasWideLeafOpen() &&
      typeof this.plugin?.openWideCet6Workspace === 'function'
    ) {
      if (focusQuestionNo) {
        const docPre = await this.ensurePaperLoaded(targetId);
        if (this._paperNavSeq !== navSeq || this.activePaperId !== targetId) return;
        const grpPre = docPre?.listening?.groups?.find(g => g.questions.some(q => q.number === focusQuestionNo));
        if (grpPre) {
          this.listeningSection = grpPre.section;
          this.listeningGroupId = grpPre.id;
        }
      }
      await this.plugin.openWideCet6Workspace('listening', targetId);
      return;
    }
    const doc = await this.ensurePaperLoaded(targetId);
    if (this._paperNavSeq !== navSeq || this.activePaperId !== targetId) return;
    if (doc && focusQuestionNo) {
      const grp = doc.listening.groups.find(g => g.questions.some(q => q.number === focusQuestionNo));
      if (grp) {
        this.listeningSection = grp.section;
        this.listeningGroupId = grp.id;
      }
    }
    this.syncAudioToActiveGroup(false);
    this.notify();
  }

  // ==================== UI Props / Callbacks 委托（实现见 src/cet6-props.js） ====================
  /**
   * @param {import('./ciyu-ui/types').ExamModalTab} [activeTab]
   */
  openExamModal(activeTab = 'batch_download') { return CET6_PROPS_METHODS.openExamModal.call(this, activeTab); }
  /**
   * @returns {import('./ciyu-ui/types').ExamModalProps}
   */
  buildExamModalProps() { return CET6_PROPS_METHODS.buildExamModalProps.call(this); }
  examModalCallbacks() { return CET6_PROPS_METHODS.examModalCallbacks.call(this); }
  runModalImport(rawFolder, sources) { return CET6_PROPS_METHODS.runModalImport.call(this, rawFolder, sources); }
  examBankProps() { return CET6_PROPS_METHODS.examBankProps.call(this); }
  examBankCallbacks() { return CET6_PROPS_METHODS.examBankCallbacks.call(this); }
  decoratedPaperDoc(paperId) { return CET6_PROPS_METHODS.decoratedPaperDoc.call(this, paperId); }
  examWorkspaceProps(inWideLeaf = false) { return CET6_PROPS_METHODS.examWorkspaceProps.call(this, inWideLeaf); }
  activeExamContextLabel() { return CET6_PROPS_METHODS.activeExamContextLabel.call(this); }
  writingGradeMap() { return CET6_PROPS_METHODS.writingGradeMap.call(this); }
  gradeExamWriting(paperId, kind, draftText, promptText, referenceText) { return CET6_PROPS_METHODS.gradeExamWriting.call(this, paperId, kind, draftText, promptText, referenceText); }
  bankedSentenceTranslationMap() { return CET6_PROPS_METHODS.bankedSentenceTranslationMap.call(this); }
  hydrateBankedWordBankMeta(paperId, rawDoc) { return CET6_PROPS_METHODS.hydrateBankedWordBankMeta.call(this, paperId, rawDoc); }
  toggleBankedSentenceTranslation(paperId, sentenceKey, englishSentence) { return CET6_PROPS_METHODS.toggleBankedSentenceTranslation.call(this, paperId, sentenceKey, englishSentence); }
  batchAddBankedWordsToVocab(paperId, items) { return CET6_PROPS_METHODS.batchAddBankedWordsToVocab.call(this, paperId, items); }
  questionTranslationMap() { return CET6_PROPS_METHODS.questionTranslationMap.call(this); }
  soundCardMapForPaper(paperId) { return CET6_PROPS_METHODS.soundCardMapForPaper.call(this, paperId); }
  saveSoundCard(payload) { return CET6_PROPS_METHODS.saveSoundCard.call(this, payload); }
  phoneticBreakdownMapForPaper(paperId) { return CET6_PROPS_METHODS.phoneticBreakdownMapForPaper.call(this, paperId); }
  analyzeSentencePhonetics(sentenceId, sentenceEn) { return CET6_PROPS_METHODS.analyzeSentencePhonetics.call(this, sentenceId, sentenceEn); }
  toggleQuestionTranslation(question) { return CET6_PROPS_METHODS.toggleQuestionTranslation.call(this, question); }
  toggleGroupTranslations(questions, show) { return CET6_PROPS_METHODS.toggleGroupTranslations.call(this, questions, show); }
  examWorkspaceCallbacks(inWideLeaf = false) { return CET6_PROPS_METHODS.examWorkspaceCallbacks.call(this, inWideLeaf); }
  listeningProps(inWideLeaf = false) { return CET6_PROPS_METHODS.listeningProps.call(this, inWideLeaf); }
  listeningCallbacks(inWideLeaf = false) { return CET6_PROPS_METHODS.listeningCallbacks.call(this, inWideLeaf); }
  mistakesProps() { return CET6_PROPS_METHODS.mistakesProps.call(this); }
  mistakesCallbacks() { return CET6_PROPS_METHODS.mistakesCallbacks.call(this); }
}
