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
  const doc = parseCet6PaperStructured(paper, response.text);
  plugin.cet6Controller?.cacheDocument(paper.id, doc);
  const markdown = formatCet6PaperFromDoc(paper, doc);
  return writeExamNote(plugin, folder, paper.title, markdown);
}

async function savedCet6Papers(plugin, primaryFolder) {
  const files = new Map();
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
            const patched = patchVerifiedListeningAnswersInMarkdown(text, paper.id);
            if (patched.changed) {
              try {
                if (typeof vault.process === 'function') {
                  await vault.process(file, latest => patchVerifiedListeningAnswersInMarkdown(latest, paper.id).content);
                } else if (typeof vault.modify === 'function') {
                  await vault.modify(file, patched.content);
                }
              } catch {}
            }
          }
        }
      } catch {}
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
    this._rafHighlightId = null;
    this.audioAlignmentState = new Map();
    this.audioBlobUrls = new Map();
    this._audioBlobFetching = new Set();

    this.highlightedQuestionBlockId = null;
    this.highlightedMistakeBlockId = null;
    this.mistakeSessionFilter = 'all';
    this.mistakeTypeFilter = 'all';
    this.mistakeStatusFilter = 'all';
    this.uncertainMap = new Map();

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
    this.modalState = null;
    this.deleteModalHandle = null;
    this.localImportRawFiles = new Map();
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

  cacheDocument(paperId, doc) {
    if (doc && typeof doc === 'object') {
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

  setActiveSection(section) {
    if (!section) return;
    this.activePaperSection = section;
    this.saveExamProgressDebounced();
    this.notify();
  }

  examProgressFilePath() {
    const dir = this.plugin?.manifest?.dir || `.obsidian/plugins/${this.plugin?.manifest?.id || 'ciyu-study'}`;
    return `${dir.replace(/\/+$/u, '')}/exam-progress.json`;
  }

  async loadExamProgress() {
    const adapter = this.plugin?.app?.vault?.adapter;
    if (!adapter?.exists || !adapter?.read) return;
    const p = this.examProgressFilePath();
    if (!(await adapter.exists(p))) return;
    const raw = await adapter.read(p);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    if (typeof parsed.activePaperId === 'string' && parsed.activePaperId) {
      this.activePaperId = parsed.activePaperId;
    }
    if (typeof parsed.activePaperSection === 'string' && parsed.activePaperSection) {
      this.activePaperSection = parsed.activePaperSection;
    }
    if (parsed.answers && typeof parsed.answers === 'object') {
      for (const [pid, obj] of Object.entries(parsed.answers)) {
        if (!obj || typeof obj !== 'object') continue;
        const map = this.userAnswers(pid);
        for (const [qStr, ansKey] of Object.entries(obj)) {
          const qNo = Number(qStr);
          if (Number.isInteger(qNo) && qNo > 0 && typeof ansKey === 'string' && ansKey) {
            map.set(qNo, ansKey);
          }
        }
      }
    }
    if (Array.isArray(parsed.gradedPapers)) {
      for (const pid of parsed.gradedPapers) {
        if (typeof pid === 'string' && pid) this.gradedPapers.add(pid);
      }
    }
    if (parsed.scoreHistory && typeof parsed.scoreHistory === 'object') {
      for (const [pid, arr] of Object.entries(parsed.scoreHistory)) {
        if (!Array.isArray(arr)) continue;
        const cleanArr = arr
          .filter(it => it && typeof it.score === 'number' && Number.isFinite(it.score))
          .slice(-10)
          .map(it => ({
            score: Number(it.score),
            correct: Number(it.correct || 0),
            total: Number(it.total || 55),
            at: Number(it.at || 0),
          }));
        if (cleanArr.length) this.paperScoreHistory.set(pid, cleanArr);
      }
    }
    this.plugin.refresh?.(['lookup', 'exams']);
  }

  saveExamProgressDebounced() {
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
    const adapter = this.plugin?.app?.vault?.adapter;
    if (!adapter?.write) return;
    const answers = {};
    let hasAny = false;
    for (const [pid, map] of this.userAnswersByPaper.entries()) {
      if (!(map instanceof Map) || map.size === 0) continue;
      const obj = {};
      for (const [qNo, k] of map.entries()) {
        if (k) obj[String(qNo)] = k;
      }
      if (Object.keys(obj).length > 0) {
        answers[pid] = obj;
        hasAny = true;
      }
    }
    const gradedPapers = [...this.gradedPapers];
    const scoreHistory = {};
    for (const [pid, arr] of this.paperScoreHistory.entries()) {
      if (Array.isArray(arr) && arr.length > 0) scoreHistory[pid] = arr.slice(-10);
    }
    if (!hasAny && gradedPapers.length === 0 && Object.keys(scoreHistory).length === 0) return;
    await adapter.write(
      this.examProgressFilePath(),
      JSON.stringify({
        v: 1,
        activePaperId: this.activePaperId,
        activePaperSection: this.activePaperSection,
        answers,
        gradedPapers,
        scoreHistory,
      })
    );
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
      const truth = String(q?.answer || '').trim().toUpperCase();
      if (!truth) return;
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
      let mistakeFixed = false;
      for (const item of this.plugin.data.mistakes) {
        const num = Number(item?.questionNumber);
        if (!item?.paperId || !Number.isInteger(num) || num < 1 || num > 25) continue;
        const verified = verifiedListeningAnswerFor(item.paperId, num);
        if (verified && item.correctAnswer !== verified) {
          item.correctAnswer = verified;
          mistakeFixed = true;
        }
      }
      if (mistakeFixed && typeof this.plugin.persist === 'function') {
        try { await this.plugin.persist(); } catch (err) { ciyuDiagLog('cet6Sync:persistMistakeFix', err); }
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

  audioCanonicalId(paper) {
    if (!paper) return '';
    const shared = sharedListeningSourceId(paper);
    return shared || paper.id;
  }

  audioPathFor(paper) {
    const folder = this.paths(examLevelOf(paper)).audioFolder;
    const direct = `${folder}/${paper.id}.mp3`;
    if (this.plugin.app.vault.getAbstractFileByPath(direct)) return direct;
    const canonical = this.audioCanonicalId(paper);
    if (canonical && canonical !== paper.id) {
      return `${folder}/${canonical}.mp3`;
    }
    return direct;
  }

  hasOfflineAudio(paper) {
    return Boolean(this.plugin.app.vault.getAbstractFileByPath(this.audioPathFor(paper)));
  }

  uniqueAudioPapers(level = this.examLevel) {
    // 第 3 套与第 1 套共享同一份官方听力音频；cet4-202606-2 官方题源暂无 MP3
    return this.activeCatalog(level).filter(p => p.set !== 3 && p.id !== 'cet4-202606-2');
  }

  offlineAudioStats(level = this.examLevel) {
    const catalog = this.activeCatalog(level);
    const uniquePapers = this.uniqueAudioPapers(level);
    const readyPapers = catalog.filter(p => this.hasOfflineAudio(p)).length;
    const uniqueFiles = uniquePapers.filter(p => this.hasOfflineAudio(p)).length;
    return {
      readyPapers,
      uniqueFiles,
      uniqueTotal: uniquePapers.length,
    };
  }

  async loadBundledTranscripts(level = 'cet6') {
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
          } catch {}
        }
        if (typeof adapter.read === 'function') {
          try {
            const text = await adapter.read(jsonPath);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch {}
        }
      } catch {}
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
          } catch {}
        }
        if (typeof adapter.read === 'function') {
          try {
            const text = await adapter.read(jsonPath);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch {}
        }
      } catch {}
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
    const label = examLevelLabel(targetLevel);
    if (this.readingTransBatchBusy) {
      new Notice('正在处理阅读译文对照库，请稍候…');
      return;
    }
    const p = this.paths(targetLevel);
    const folder = p.readingTransFolder || `${p.rootFolder}/${label}题库/阅读译文`;
    const { vault } = this.plugin.app;
    const filesToDelete = new Map();
    const dir = vault.getAbstractFileByPath(folder);
    if (dir instanceof TFolder && Array.isArray(dir.children)) {
      for (const child of dir.children) {
        if (child instanceof TFile && child.extension === 'md') {
          filesToDelete.set(child.path, child);
        }
      }
    }
    for (const paper of examCatalogFor(targetLevel)) {
      const targetPath = this.readingTransPathFor(paper);
      const f = vault.getAbstractFileByPath(targetPath);
      if (f instanceof TFile) filesToDelete.set(f.path, f);
    }
    if (filesToDelete.size === 0) {
      new Notice(`当前没有已下载的${label}阅读译文文件。`);
      return;
    }
    this.readingTransBatchBusy = 'uninstalling';
    this.readingTransBatchProgressText = `正在一键删除${label}阅读译文库（共 ${filesToDelete.size} 套）…`;
    this.notify();
    let removed = 0;
    try {
      for (const [filePath, file] of filesToDelete.entries()) {
        try {
          if (vault.delete) await vault.delete(file, true);
          else if (vault.trash) await vault.trash(file, true);
          else if (vault.adapter?.remove) await vault.adapter.remove(filePath);
          removed++;
        } catch {}
      }
      for (const paper of examCatalogFor(targetLevel)) {
        this.readingTransDocCache.delete(paper.id);
      }
      new Notice(`已一键删除${label}阅读译文对照库（共 ${removed} 套），随时可在宽屏右侧或题库菜单重新离线下载。`);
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
          } catch {}
        }
        if (typeof adapter.read === 'function') {
          try {
            const text = await adapter.read(jsonPath);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch {}
        }
      } catch {}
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
        } catch {}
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
            if (parsed.groupedSegments && parsed.groupedSegments.size > 0) {
              doc.listening.groups.forEach((grp, idx) => {
                const matchedSegs = parsed.groupedSegments.get(idx) || [];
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

      if (!this.listeningGroupId || !doc.listening.groups.some(g => g.id === this.listeningGroupId)) {
        const firstInSec = doc.listening.groups.find(g => g.section === this.listeningSection) || doc.listening.groups[0];
        if (firstInSec) {
          this.listeningSection = firstInSec.section;
          this.listeningGroupId = firstInSec.id;
        }
      }
      this.prepareAudioForPaper(paper, doc);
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

  activeListeningGroup(paperId = this.activePaperId) {
    const doc = this.docCache.get(paperId);
    if (!doc?.listening?.groups?.length) return null;
    const inSec = doc.listening.groups.filter(g => g.section === this.listeningSection);
    return inSec.find(g => g.id === this.listeningGroupId) || inSec[0] || doc.listening.groups[0];
  }

  activeClipRange(paperId = this.activePaperId) {
    if (this.fullListeningExamMode || this.subView === 'paper') return null;
    if (this.clipMode !== 'group') return null;
    const grp = this.activeListeningGroup(paperId);
    if (grp && typeof grp.startSec === 'number' && typeof grp.endSec === 'number' && grp.endSec > grp.startSec) {
      return { id: grp.id, startSec: grp.startSec, endSec: grp.endSec };
    }
    return null;
  }

  safePlayAudio(targetSec = null) {
    const paper = findExamPaper(this.activePaperId);
    const doc = this.docCache.get(this.activePaperId);
    if ((!this.audio || this.audio.error || this.audio.networkState === 3 || this.audioPaperId !== paper?.id) && paper && doc) {
      this.prepareAudioForPaper(paper, doc);
    }
    const audio = this.audio;
    if (!audio) return;
    this.audioError = '';
    this.audioStalled = false;
    if (this._audioStallTimer) {
      clearTimeout(this._audioStallTimer);
      this._audioStallTimer = null;
    }
    const seq = ++this._audioPlaySeq;
    const beforeTime = audio.currentTime || 0;

    if (typeof targetSec === 'number') {
      this._seekGraceUntil = Date.now() + 1200;
      this.audioCurrentTime = targetSec;
      this._lastTimeNotify = targetSec;
      const applySeek = () => {
        if (this.audio !== audio || this._audioPlaySeq !== seq) return;
        try { audio.currentTime = targetSec; } catch {}
      };
      if (audio.readyState >= 1) applySeek();
      else audio.addEventListener('loadedmetadata', applySeek, { once: true });
    }

    // 3.5 秒无响应看门狗：若点击播放后音频未启动或卡在加载中，自动弹出代理直连/离线下载提醒
    this._audioStallTimer = setTimeout(() => {
      this._audioStallTimer = null;
      if (this.audio !== audio || this._audioPlaySeq !== seq) return;
      const notMoving = audio.readyState < 2 || audio.paused || Math.abs((audio.currentTime || 0) - beforeTime) < 0.01;
      if (notMoving && !this.audioPlaying) {
        this.audioStalled = true;
        this.notify();
        new Notice('音频暂未响应：若开启了代理/VPN，请将 eol.nju.edu.cn 设为直连，或点击「?」下载离线音频。', 7000);
        if (paper && doc?.audioUrl && !this.audioBlobUrls.has(paper.id) && typeof requestUrl === 'function') {
          void this.fallbackAudioToBlob(paper, doc, true);
        }
      }
    }, 3500);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(err => {
        if (this.audio !== audio || this._audioPlaySeq !== seq) return;
        const msg = String(err?.message || '');
        // 切换题组、拖动或快速暂停导致的前序 play() 中断属于正常行为，不能当作音频错误锁死播放器
        if (err?.name === 'AbortError' || /interrupted by a call to pause|interrupted by a new load/iu.test(msg)) {
          this.audioPlaying = !audio.paused;
          this.notify();
          return;
        }
        if (err?.name === 'NotAllowedError') {
          this.audioPlaying = false;
          this.notify();
          new Notice('请再轻点一次播放按钮以启动音频。', 3500);
          return;
        }
        // 在线流直连失败时自动回退到 requestUrl 本地 Blob 播放
        if (paper && doc?.audioUrl && !this.audioBlobUrls.has(paper.id) && typeof requestUrl === 'function') {
          void this.fallbackAudioToBlob(paper, doc, true);
          return;
        }
        this.audioPlaying = false;
        this.audioError = msg || '音频播放未能启动，请重试。';
        this.notify();
      });
    }
  }

  syncAudioToActiveGroup(autoPlay = false) {
    this.audioError = '';
    const clip = this.activeClipRange();
    if (!clip) {
      if (autoPlay) this.safePlayAudio(null);
      return;
    }
    this._seekGraceUntil = Date.now() + 1200;
    this.audioCurrentTime = clip.startSec;
    this._lastTimeNotify = clip.startSec;
    if (autoPlay) {
      this.safePlayAudio(clip.startSec);
      return;
    }
    if (this.audio) {
      const audio = this.audio;
      const seekToken = (this._seekToken = (this._seekToken || 0) + 1);
      const targetSec = clip.startSec;
      const applySeek = () => {
        if (this.audio !== audio || this._seekToken !== seekToken) return;
        try { audio.currentTime = targetSec; } catch {}
      };
      if (audio.readyState >= 1) {
        if (typeof requestAnimationFrame === 'function') {
          setTimeout(applySeek, 0);
        } else {
          applySeek();
        }
      } else {
        audio.addEventListener('loadedmetadata', applySeek, { once: true });
      }
    }
  }

  prepareAudioForPaper(paper, doc) {
    if (typeof Audio === 'undefined') return;
    const offlinePath = this.audioPathFor(paper);
    const offlineFile = this.plugin.app.vault.getAbstractFileByPath(offlinePath);
    let src = '';
    if (offlineFile && this.plugin.app.vault.adapter.getResourcePath) {
      src = this.plugin.app.vault.adapter.getResourcePath(offlinePath);
    } else if (this.audioBlobUrls.has(paper.id)) {
      src = this.audioBlobUrls.get(paper.id);
    } else if (doc?.audioUrl) {
      src = doc.audioUrl;
    }
    if (!src) return;
    if (
      this.audio &&
      !this.audio.error &&
      this.audio.networkState !== 3 &&
      this.audioPaperId === paper.id &&
      this.audio.src === src
    ) return;

    this.stopAudio();
    const audio = new Audio(src);
    audio.preload = detectPlatform().isMobile ? 'metadata' : 'auto';
    audio.playsInline = true;
    audio.setAttribute?.('playsinline', '');
    audio.playbackRate = this.audioRate;
    this.audio = audio;
    this.audioPaperId = paper.id;
    this.audioError = '';
    const initClip = this.activeClipRange(paper.id);
    this.audioCurrentTime = initClip ? initClip.startSec : 0;
    this._lastTimeNotify = this.audioCurrentTime;

    audio.addEventListener('loadedmetadata', () => {
      if (this.audio !== audio) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        this.audioDuration = audio.duration;
      }
      if (typeof this._pendingSeekTarget === 'number') {
        const target = Math.max(0, Math.min(this.audioDuration || 1800, this._pendingSeekTarget));
        this._pendingSeekTarget = null;
        this._seekGraceUntil = Date.now() + 900;
        try { audio.currentTime = target; } catch {}
        this.audioCurrentTime = target;
      } else {
        const clip = this.activeClipRange(paper.id);
        if (clip && (audio.currentTime < clip.startSec - 0.5 || audio.currentTime >= clip.endSec)) {
          this._seekGraceUntil = Date.now() + 1000;
          try { audio.currentTime = clip.startSec; } catch {}
          this.audioCurrentTime = clip.startSec;
        }
      }
      if (this.fullListeningExamMode) {
        this.syncFullExamGroupToTime(this.audioCurrentTime);
      }
      this.notify();
    });
    audio.addEventListener('timeupdate', () => {
      if (this.audio !== audio) return;
      if (audio.seeking) return;
      const inGrace = Date.now() < (this._seekGraceUntil || 0);
      if (!inGrace && !audio.paused) {
        if (this.loopSentence && audio.currentTime >= this.loopSentence.endSec) {
          this._seekGraceUntil = Date.now() + 350;
          try { audio.currentTime = this.loopSentence.startSec; } catch {}
          this.audioCurrentTime = this.loopSentence.startSec;
          this._lastTimeNotify = this.loopSentence.startSec;
          return;
        }
        if (this.loopSegmentId) {
          const currentDoc = this.docCache.get(this.activePaperId);
          const seg = currentDoc?._segmentById
            ? currentDoc._segmentById.get(this.loopSegmentId)
            : currentDoc?.listening?.groups
                .flatMap(g => g.segments)
                .find(s => s.id === this.loopSegmentId);
          if (seg && typeof seg.startSec === 'number' && typeof seg.endSec === 'number' && audio.currentTime >= seg.endSec) {
            this._seekGraceUntil = Date.now() + 600;
            audio.currentTime = seg.startSec;
            this.audioCurrentTime = seg.startSec;
            this._lastTimeNotify = seg.startSec;
            this.notify();
            return;
          }
        }
        if (this.shadowingGapRatio > 0 && !this.loopSentence) {
          const currentDoc = this.docCache.get(this.activePaperId);
          const sortedSents = currentDoc?._sortedSentences;
          let curSent = null;
          const t = audio.currentTime;
          if (Array.isArray(sortedSents) && sortedSents.length > 0) {
            // 二分定位第一个 endSec >= t - 0.45 的句子，零数组分配
            let lo = 0;
            let hi = sortedSents.length;
            const minEnd = t - 0.45;
            while (lo < hi) {
              const mid = (lo + hi) >>> 1;
              if (sortedSents[mid].endSec < minEnd) lo = mid + 1;
              else hi = mid;
            }
            for (let i = lo; i < sortedSents.length; i++) {
              const s = sortedSents[i];
              if (s.endSec > t + 0.1) break;
              if (t >= s.endSec - 0.1 && t <= s.endSec + 0.45) {
                curSent = s;
                break;
              }
            }
          } else {
            const allSents = (currentDoc?.listening?.groups || [])
              .flatMap(g => g.segments || [])
              .flatMap(seg => seg.sentences || []);
            curSent = allSents.find(
              s => typeof s.startSec === 'number' && typeof s.endSec === 'number'
                && s.endSec > s.startSec
                && t >= s.endSec - 0.1
                && t <= s.endSec + 0.45
            );
          }
          if (curSent && this._lastShadowedSentenceId !== curSent.id) {
            this.triggerShadowingPause(curSent, audio);
            return;
          }
        }
        const clip = this.activeClipRange(this.activePaperId);
        if (clip && audio.currentTime >= clip.endSec) {
          if (this.loopSegmentId === clip.id) {
            this._seekGraceUntil = Date.now() + 600;
            audio.currentTime = clip.startSec;
            this.audioCurrentTime = clip.startSec;
            this._lastTimeNotify = clip.startSec;
            this.notify();
            return;
          }
          this._audioPlaySeq++;
          this._seekGraceUntil = Date.now() + 800;
          audio.pause();
          try { audio.currentTime = clip.startSec; } catch {}
          this.audioCurrentTime = clip.startSec;
          this._lastTimeNotify = clip.startSec;
          this.audioPlaying = false;
          this.notify();
          return;
        }
      }
      this.audioCurrentTime = audio.currentTime;
      if (this.fullListeningExamMode) {
        this.syncFullExamGroupToTime(audio.currentTime);
      } else if (this.followHighlight) {
        this.syncActiveSegmentToTime(audio.currentTime);
      }
      if (Math.abs(audio.currentTime - this._lastTimeNotify) >= 0.25) {
        this._lastTimeNotify = audio.currentTime;
        this.notify();
      }
    });
    audio.addEventListener('play', () => {
      if (this.audio !== audio) return;
      if (this._audioStallTimer) {
        clearTimeout(this._audioStallTimer);
        this._audioStallTimer = null;
      }
      this.audioError = '';
      this.audioStalled = false;
      this.audioPlaying = true;
      if (this.fullListeningExamMode) {
        this.fullListeningExamFinished = false;
        this.syncFullExamGroupToTime(audio.currentTime);
      } else if (this.followHighlight) {
        this.syncActiveSegmentToTime(audio.currentTime);
        this.startHighlightRaf();
      }
      this.notify();
    });
    audio.addEventListener('pause', () => {
      if (this.audio !== audio) return;
      this.audioPlaying = false;
      this.stopHighlightRaf();
      this.notify();
    });
    audio.addEventListener('ended', () => {
      if (this.audio !== audio) return;
      this.audioPlaying = false;
      this.stopHighlightRaf();
      if (this.fullListeningExamMode) {
        this.fullListeningExamFinished = true;
      }
      this.notify();
    });
    audio.addEventListener('error', () => {
      if (this.audio !== audio) return;
      const wasTryingToPlay = this.audioPlaying;
      this.audioPlaying = false;
      this.stopHighlightRaf();
      if (doc?.audioUrl && !this.audioBlobUrls.has(paper.id) && typeof requestUrl === 'function') {
        void this.fallbackAudioToBlob(paper, doc, wasTryingToPlay);
        return;
      }
      this.audioError = '在线听力音频暂无法加载，请点击重试或下载离线音频后播放。';
      this.notify();
    });

    // 后台自动执行 5ms 声学波形句级对齐（一次解码缓存，之后全程零算力毫秒高亮）
    void this.alignPaperAudioWaveform(paper, doc);
  }

  async fallbackAudioToBlob(paper, doc, autoPlay = false) {
    if (!paper?.id || !doc?.audioUrl || this._audioBlobFetching.has(paper.id)) return;
    this._audioBlobFetching.add(paper.id);
    this.audioError = '';
    this.notify();
    try {
      const res = await requestUrl({ url: doc.audioUrl, method: 'GET', throw: false });
      if (!res?.arrayBuffer || res.arrayBuffer.byteLength < 4096) {
        throw new Error(`HTTP ${res?.status || '网络异常'}`);
      }
      const blobUrl = URL.createObjectURL(new Blob([res.arrayBuffer], { type: 'audio/mpeg' }));
      const prevUrl = this.audioBlobUrls.get(paper.id);
      if (prevUrl) {
        try { URL.revokeObjectURL(prevUrl); } catch {}
        this.audioBlobUrls.delete(paper.id);
      }
      // 严格限制真题整卷音频 Blob 常驻上限（移动端仅保留当前 1 套、桌面端最多 2 套），避免 20–35MB MP3 堆积导致 iPadOS OOM
      const maxBlobAudios = (typeof detectPlatform === 'function' && detectPlatform().isMobile) ? 1 : 2;
      while (this.audioBlobUrls.size >= maxBlobAudios) {
        const oldestId = this.audioBlobUrls.keys().next().value;
        if (!oldestId) break;
        const oldestUrl = this.audioBlobUrls.get(oldestId);
        this.audioBlobUrls.delete(oldestId);
        if (oldestUrl) {
          try { URL.revokeObjectURL(oldestUrl); } catch {}
        }
      }
      this.audioBlobUrls.set(paper.id, blobUrl);
      if (this.activePaperId === paper.id) {
        const resumeSec = this.audioCurrentTime;
        this.prepareAudioForPaper(paper, doc);
        if (autoPlay) {
          this.safePlayAudio(resumeSec);
        } else {
          this.notify();
        }
      }
    } catch {
      if (this.activePaperId === paper.id) {
        this.audioError = '在线听力音频加载失败（如开启了代理/VPN，请将 eol.nju.edu.cn 设为直连后重试，或下载离线音频播放）。';
        this.notify();
      }
    } finally {
      this._audioBlobFetching.delete(paper.id);
    }
  }

  startHighlightRaf() {
    if (this._rafHighlightId != null) return;
    if (typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      this._rafHighlightId = null;
      if (!this.audio || this.audio.paused || !this.audioPlaying || !this.followHighlight) return;
      const t = this.audio.currentTime;
      if (Number.isFinite(t)) {
        if (this.loopSentence && t >= this.loopSentence.endSec) {
          this._seekGraceUntil = Date.now() + 350;
          try { this.audio.currentTime = this.loopSentence.startSec; } catch {}
          this.audioCurrentTime = this.loopSentence.startSec;
        } else {
          this.audioCurrentTime = t;
          if (this.syncActiveSegmentToTime(t)) {
            this.notify();
          }
        }
      }
      this._rafHighlightId = requestAnimationFrame(tick);
    };
    this._rafHighlightId = requestAnimationFrame(tick);
  }

  stopHighlightRaf() {
    if (this._rafHighlightId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafHighlightId);
    }
    this._rafHighlightId = null;
  }

  async alignPaperAudioWaveform(paper, doc) {
    if (!paper?.id || !doc?.listening?.groups?.length) return;
    const segGroups = doc.listening.groups.filter(g => Array.isArray(g.segments) && g.segments.length > 0);
    if (!segGroups.length) return;
    if (segGroups.every(g => g._whisperAligned)) {
      this.audioAlignmentState.set(paper.id, 'aligned');
      this.notify();
      return;
    }
    const curState = this.audioAlignmentState.get(paper.id);
    if (curState === 'aligning' || curState === 'aligned') return;

    const AudioCtx = typeof AudioContext !== 'undefined'
      ? AudioContext
      : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null);
    if (!AudioCtx) {
      this.audioAlignmentState.set(paper.id, 'fallback');
      return;
    }

    this.audioAlignmentState.set(paper.id, 'aligning');
    this.notify();

    let ctx = null;
    try {
      let arrayBuffer = null;
      const offlineFile = this.plugin.app.vault.getAbstractFileByPath(this.audioPathFor(paper));
      if (offlineFile instanceof TFile && this.plugin.app.vault.readBinary) {
        arrayBuffer = await this.plugin.app.vault.readBinary(offlineFile);
      } else if (doc.audioUrl && typeof requestUrl === 'function') {
        const res = await requestUrl({ url: doc.audioUrl, method: 'GET' });
        if (res?.arrayBuffer) arrayBuffer = res.arrayBuffer;
      }
      if (!arrayBuffer || arrayBuffer.byteLength < 4096) {
        this.audioAlignmentState.set(paper.id, 'fallback');
        this.notify();
        return;
      }

      ctx = new AudioCtx();
      const audioBuf = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const samples = audioBuf.getChannelData(0);
      const sampleRate = audioBuf.sampleRate;
      const duration = audioBuf.duration;

      let alignedGroups = 0;
      for (const grp of doc.listening.groups) {
        if (alignGroupSentencesWithPcm(grp, samples, sampleRate, duration)) {
          alignedGroups++;
        }
      }
      this.audioAlignmentState.set(paper.id, alignedGroups > 0 ? 'aligned' : 'fallback');
      if (this.followHighlight && this.activePaperId === paper.id) {
        this.syncActiveSegmentToTime(this.audioCurrentTime);
      }
    } catch {
      this.audioAlignmentState.set(paper.id, 'fallback');
    } finally {
      try { await ctx?.close?.(); } catch {}
    }
    this.notify();
  }

  clearShadowingPause(resetSentenceGuard = false) {
    if (this._shadowingTimer) {
      clearTimeout(this._shadowingTimer);
      this._shadowingTimer = null;
    }
    if (this._shadowingTick) {
      clearInterval(this._shadowingTick);
      this._shadowingTick = null;
    }
    this._shadowingAutoPaused = false;
    this.shadowingPauseUntil = 0;
    if (resetSentenceGuard) this._lastShadowedSentenceId = null;
  }

  triggerShadowingPause(sent, audio) {
    this.clearShadowingPause(false);
    this._lastShadowedSentenceId = sent.id;
    const sentDur = Math.max(0.8, (sent.endSec || 0) - (sent.startSec || 0));
    const ratio = Number(this.shadowingGapRatio) || 1.2;
    const gapMs = Math.max(1200, Math.min(12000, Math.round(sentDur * ratio * 1000)));
    this._shadowingAutoPaused = true;
    this.shadowingPauseUntil = Date.now() + gapMs;
    try { audio.pause(); } catch {}
    this.audioPlaying = false;
    this.notify();
    this._shadowingTick = setInterval(() => {
      if (!this._shadowingAutoPaused || this.shadowingPauseUntil <= Date.now()) {
        if (this._shadowingTick) {
          clearInterval(this._shadowingTick);
          this._shadowingTick = null;
        }
        return;
      }
      this.notify();
    }, 250);
    this._shadowingTimer = setTimeout(() => {
      const shouldResume = this._shadowingAutoPaused && this.audio === audio;
      this.clearShadowingPause(false);
      if (!shouldResume) return;
      const clip = this.activeClipRange(this.activePaperId);
      if (clip && audio.currentTime >= clip.endSec - 0.15) {
        this.notify();
        return;
      }
      this._seekGraceUntil = Date.now() + 300;
      try { audio.currentTime = Math.min(audio.duration || Infinity, (sent.endSec || audio.currentTime) + 0.04); } catch {}
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      this.notify();
    }, gapMs);
  }

  skipShadowingPause() {
    if (!this._shadowingAutoPaused) return;
    const audio = this.audio;
    this.clearShadowingPause(false);
    if (audio) {
      this._seekGraceUntil = Date.now() + 300;
      try { audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 0.12); } catch {}
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    this.notify();
  }

  stopAudioSlice() {
    this._slicePlaySeq = (this._slicePlaySeq || 0) + 1;
    const old = this._sliceAudio;
    this._sliceAudio = null;
    const wasPlaying = Boolean(this.playingAudioClipKey);
    this.playingAudioClipKey = '';
    if (old) {
      try {
        old.pause();
        old.removeAttribute?.('src');
        old.src = '';
      } catch {}
    }
    if (wasPlaying && !this.plugin.lifecycle?.signal.aborted) {
      this.plugin.refresh(['review', 'vocabulary', 'lookup']);
    }
  }

  async playAudioSlice(clip) {
    const normalized = normalizeAudioClip(clip);
    if (!normalized || typeof Audio === 'undefined') return;
    const key = `${normalized.paperId}:${normalized.startSec}:${normalized.endSec}`;
    if (this.playingAudioClipKey === key && this._sliceAudio && !this._sliceAudio.paused) {
      this.stopAudioSlice();
      return;
    }
    // 停止 TTS 与主听力播放器，避免音频叠音冲突
    this.plugin.stopSpeech?.();
    if (this.audio && !this.audio.paused) {
      try { this.audio.pause(); } catch {}
    }
    this.stopAudioSlice();
    const seq = (this._slicePlaySeq = (this._slicePlaySeq || 0) + 1);

    const paper = findExamPaper(normalized.paperId);
    let src = '';
    if (paper) {
      const offlinePath = this.audioPathFor(paper);
      const offlineFile = this.plugin.app.vault.getAbstractFileByPath(offlinePath);
      if (offlineFile && this.plugin.app.vault.adapter.getResourcePath) {
        src = this.plugin.app.vault.adapter.getResourcePath(offlinePath);
      } else if (this.audioBlobUrls.has(paper.id)) {
        src = this.audioBlobUrls.get(paper.id);
      } else {
        const doc = this.docCache.get(paper.id) || await this.ensurePaperLoaded(paper.id).catch(() => null);
        if (this._slicePlaySeq !== seq || this.plugin.lifecycle?.signal.aborted) return;
        if (doc?.audioUrl) src = doc.audioUrl;
      }
    }
    if (!src) {
      new Notice('暂未找到该原声例句对应的听力音频，可在题库中下载离线音频后重试。');
      return;
    }

    const audio = new Audio(src);
    audio.preload = 'auto';
    audio.playsInline = true;
    this._sliceAudio = audio;
    this.playingAudioClipKey = key;
    this.plugin.refresh(['review', 'vocabulary', 'lookup']);

    const startAt = Math.max(0, normalized.startSec - 0.08);
    const stopAt = normalized.endSec + 0.15;
    const finish = () => {
      if (this._sliceAudio !== audio) return;
      this.stopAudioSlice();
    };
    audio.addEventListener('timeupdate', () => {
      if (this._sliceAudio !== audio) return;
      if (audio.currentTime >= stopAt) finish();
    });
    audio.addEventListener('ended', finish);
    audio.addEventListener('error', () => {
      if (this._sliceAudio !== audio) return;
      this.stopAudioSlice();
      new Notice('原声片段加载失败，请检查网络或下载离线听力音频。');
    });

    const beginPlay = () => {
      if (this._sliceAudio !== audio || this._slicePlaySeq !== seq) return;
      try { audio.currentTime = startAt; } catch {}
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch(() => finish());
      }
    };
    if (audio.readyState >= 1) {
      beginPlay();
    } else {
      audio.addEventListener('loadedmetadata', beginPlay, { once: true });
      try { audio.load(); } catch {}
    }
  }

  stopAudio() {
    this.clearShadowingPause(true);
    if (this._audioStallTimer) {
      clearTimeout(this._audioStallTimer);
      this._audioStallTimer = null;
    }
    this.audioStalled = false;
    this.stopHighlightRaf();
    this._audioPlaySeq++;
    const old = this.audio;
    this.audio = null;
    this.audioPlaying = false;
    if (!old) return;
    try {
      old.pause();
      old.removeAttribute?.('src');
      old.src = '';
    } catch {}
  }

  toggleAudioPlay() {
    this.clearShadowingPause(false);
    const paper = findExamPaper(this.activePaperId);
    const doc = this.docCache.get(this.activePaperId);
    if ((!this.audio || this.audio.error || this.audio.networkState === 3 || this.audioPaperId !== paper?.id) && paper && doc) {
      this.prepareAudioForPaper(paper, doc);
    }
    if (!this.audio) return;
    if (this.audio.paused) {
      const clip = this.activeClipRange();
      const desired = Number.isFinite(this.audioCurrentTime) ? this.audioCurrentTime : this.audio.currentTime;
      let targetSec = null;
      if (clip && (desired < clip.startSec - 0.3 || desired >= clip.endSec - 0.25)) {
        targetSec = clip.startSec;
      } else if (Math.abs((this.audio.currentTime || 0) - desired) > 0.35) {
        targetSec = desired;
      }
      this.safePlayAudio(targetSec);
    } else {
      this._audioPlaySeq++;
      this.audio.pause();
    }
  }

  seekAudio(sec) {
    this.clearShadowingPause(true);
    const paper = findExamPaper(this.activePaperId);
    const doc = this.docCache.get(this.activePaperId);
    if ((!this.audio || this.audio.error || this.audio.networkState === 3 || this.audioPaperId !== paper?.id) && paper && doc) {
      this.prepareAudioForPaper(paper, doc);
    }
    const clip = this.activeClipRange();
    const minSec = clip ? clip.startSec : 0;
    const maxSec = clip ? clip.endSec : (this.audioDuration || 1800);
    const clamped = Math.max(minSec, Math.min(maxSec, Number(sec) || 0));
    this._seekGraceUntil = Date.now() + 900;
    this.audioCurrentTime = clamped;
    this._lastTimeNotify = clamped;
    if (this.fullListeningExamMode) {
      if (clamped < maxSec - 1) this.fullListeningExamFinished = false;
      this.syncFullExamGroupToTime(clamped);
    } else if (this.followHighlight) {
      this.syncActiveSegmentToTime(clamped);
    }
    if (this.audio) {
      const audio = this.audio;
      if (audio.readyState >= 1) {
        this._pendingSeekTarget = null;
        const canSeekNow = !audio.seekable || audio.seekable.length > 0;
        if (!canSeekNow && doc?.audioUrl && paper && !this.audioBlobUrls.has(paper.id) && typeof requestUrl === 'function') {
          void this.fallbackAudioToBlob(paper, doc, !audio.paused);
        } else {
          try { audio.currentTime = clamped; } catch {}
        }
      } else {
        this._pendingSeekTarget = clamped;
        try { if (audio.networkState === 0) audio.load(); } catch {}
      }
    }
    this.notify();
  }

  syncFullExamGroupToTime(timeSec) {
    const doc = this.docCache.get(this.activePaperId);
    const groups = doc?.listening?.groups || [];
    if (!groups.length || !Number.isFinite(timeSec)) return false;
    let matchedId = null;
    for (const grp of groups) {
      if (typeof grp.startSec === 'number' && typeof grp.endSec === 'number' && grp.endSec > grp.startSec) {
        if (timeSec >= grp.startSec - 1.5 && timeSec <= grp.endSec) {
          matchedId = grp.id;
          break;
        }
      }
    }
    if (!matchedId) {
      let lastStarted = null;
      for (const grp of groups) {
        if (typeof grp.startSec === 'number' && timeSec >= grp.startSec - 1.5) {
          lastStarted = grp;
        }
      }
      if (lastStarted) matchedId = lastStarted.id;
    }
    if (this.fullListeningActiveGroupId === matchedId) return false;
    this.fullListeningActiveGroupId = matchedId;
    return true;
  }

  async startFullListeningExam(paperId = this.activePaperId, options = {}) {
    const targetId = paperId || this.activePaperId || '202606-1';
    const resetAnswers = Boolean(options?.resetAnswers);
    this.activePaperId = targetId;
    this.subView = 'listening';
    const doc = await this.ensurePaperLoaded(targetId);
    if (!this.fullListeningExamMode) {
      this._preFullExamSnapshot = {
        clipMode: this.clipMode,
        transcriptMode: this.transcriptMode,
        audioRate: this.audioRate,
        shadowingGapRatio: this.shadowingGapRatio,
      };
    }
    this.clearShadowingPause(true);
    this.fullListeningExamMode = true;
    this.fullListeningExamFinished = false;
    this.fullListeningActiveGroupId = null;
    this.clipMode = 'full';
    this.transcriptMode = 'blind';
    this.loopSegmentId = null;
    this.loopSentence = null;
    this.shadowingGapRatio = 0;
    this.audioRate = 1;
    this.narrowPane = 'questions';

    const sc = this.selfCheckState(targetId);
    if (resetAnswers || sc.fullSubmitted) {
      this.selfCheckByPaper.set(targetId, { checkedGroupIds: [], fullSubmitted: false });
      const ans = this.userAnswers(targetId);
      for (let n = 1; n <= 25; n++) ans.delete(n);
    }

    const paper = findExamPaper(targetId);
    if (paper && doc) {
      this.prepareAudioForPaper(paper, doc);
    }
    if (this.audio) {
      try { this.audio.playbackRate = 1; } catch {}
    }
    this.audioCurrentTime = 0;
    this._lastTimeNotify = 0;
    this.syncFullExamGroupToTime(0);
    this.safePlayAudio(0);
    this.notify();
  }

  exitFullListeningExam(options = {}) {
    const reviewGroupId = options?.reviewGroupId || null;
    const snap = this._preFullExamSnapshot;
    this.fullListeningExamMode = false;
    this.fullListeningExamFinished = false;
    this.fullListeningActiveGroupId = null;
    this._preFullExamSnapshot = null;
    this._audioPlaySeq++;
    try { this.audio?.pause(); } catch {}
    this.audioPlaying = false;

    if (reviewGroupId) {
      const doc = this.docCache.get(this.activePaperId);
      const grp = doc?.listening?.groups?.find(g => g.id === reviewGroupId);
      if (grp) {
        this.listeningSection = grp.section;
        this.listeningGroupId = grp.id;
      }
      this.clipMode = 'group';
      this.transcriptMode = 'bilingual';
      this.audioRate = snap?.audioRate ?? 1;
      this.shadowingGapRatio = snap?.shadowingGapRatio ?? 0;
      if (this.audio) {
        try { this.audio.playbackRate = this.audioRate; } catch {}
      }
      this.syncAudioToActiveGroup(false);
    } else if (snap) {
      this.clipMode = snap.clipMode || 'group';
      this.transcriptMode = snap.transcriptMode || 'blind';
      this.audioRate = snap.audioRate || 1;
      this.shadowingGapRatio = snap.shadowingGapRatio || 0;
      if (this.audio) {
        try { this.audio.playbackRate = this.audioRate; } catch {}
      }
    }
    this.notify();
  }

  syncActiveSegmentToTime(timeSec) {
    const doc = this.docCache.get(this.activePaperId);
    const groups = doc?.listening?.groups || [];
    if (!groups.length || !Number.isFinite(timeSec)) return false;
    const activeGroup = groups.find(g => g.id === this.listeningGroupId)
      || groups.find(g => g.section === this.listeningSection)
      || groups[0];
    const searchGroups = this.clipMode === 'full' ? groups : (activeGroup ? [activeGroup] : []);
    let matchedSeg = null;
    let matchedSent = null;
    const offsetMs = typeof this.plugin.settings?.listeningHighlightOffsetMs === 'number'
      ? this.plugin.settings.listeningHighlightOffsetMs
      : 280;
    const effectiveTime = timeSec + offsetMs / 1000;

    for (const grp of searchGroups) {
      const segs = Array.isArray(grp.segments) ? grp.segments : [];
      if (!segs.length) continue;

      // 优先精确匹配到毫秒级单句（包含末尾原声读题单句；若相邻句存在微小重叠，优先切到已开始的下一句）
      const spokenSegId = `${grp.id}-spoken-questions`;
      const spokenQs = Array.isArray(grp.spokenQuestions) ? grp.spokenQuestions : [];
      for (const seg of segs) {
        const sents = Array.isArray(seg.sentences) ? seg.sentences : [];
        for (const s of sents) {
          if (typeof s.startSec !== 'number') continue;
          const sEnd = typeof s.endSec === 'number' ? s.endSec : Infinity;
          if (effectiveTime >= s.startSec && effectiveTime < sEnd) {
            matchedSeg = seg;
            matchedSent = s;
          }
        }
      }
      for (const sq of spokenQs) {
        if (typeof sq.startSec !== 'number') continue;
        const sEnd = typeof sq.endSec === 'number' ? sq.endSec : Infinity;
        if (effectiveTime >= sq.startSec && effectiveTime < sEnd) {
          matchedSeg = { id: spokenSegId };
          matchedSent = sq;
        }
      }

      // 句间静音间隙内保持上一句高亮，或回退到段落匹配
      if (!matchedSent) {
        let lastStartedSeg = null;
        let lastStartedSent = null;
        for (const seg of segs) {
          const sents = Array.isArray(seg.sentences) ? seg.sentences : [];
          for (const s of sents) {
            if (typeof s.startSec === 'number' && effectiveTime >= s.startSec) {
              lastStartedSeg = seg;
              lastStartedSent = s;
            }
          }
        }
        for (const sq of spokenQs) {
          if (typeof sq.startSec === 'number' && effectiveTime >= sq.startSec) {
            lastStartedSeg = { id: spokenSegId };
            lastStartedSent = sq;
          }
        }
        const holdWindow = lastStartedSeg?.id === spokenSegId ? 14 : 2.5;
        if (lastStartedSent && typeof lastStartedSent.endSec === 'number' && effectiveTime <= lastStartedSent.endSec + holdWindow) {
          matchedSeg = lastStartedSeg;
          matchedSent = lastStartedSent;
        }
      }

      if (!matchedSeg) {
        for (const seg of segs) {
          if (typeof seg.startSec !== 'number') continue;
          const endSec = typeof seg.endSec === 'number' ? seg.endSec : Infinity;
          if (effectiveTime >= seg.startSec && effectiveTime < endSec) {
            matchedSeg = seg;
            break;
          }
        }
      }
      if (matchedSeg) break;
    }

    if (!matchedSeg) return false;
    const nextSegId = matchedSeg.id;
    const nextSentId = matchedSent ? matchedSent.id : null;
    const changed = this.activeSegmentId !== nextSegId || this.activeSentenceId !== nextSentId;
    this.activeSegmentId = nextSegId;
    this.activeSentenceId = nextSentId;
    return changed;
  }

  selectSegment(segId, autoPlay = false) {
    this.activeSegmentId = segId;
    const doc = this.docCache.get(this.activePaperId);
    let targetSeg = null;
    if (doc?.listening?.groups) {
      for (const grp of doc.listening.groups) {
        const found = grp.segments?.find(s => s.id === segId);
        if (found) {
          if (typeof found.startSec !== 'number') estimateSegmentTimingsForGroup(grp);
          targetSeg = found;
          break;
        }
      }
    }
    if (targetSeg && typeof targetSeg.startSec === 'number') {
      // 无论当前正在播放还是暂停，都自动跳转音频进度到该段位置；原本暂停则保持暂停
      this.seekAudio(targetSeg.startSec);
    } else {
      this.notify();
    }
    if (autoPlay && this.audio?.paused) {
      this.toggleAudioPlay();
    }
  }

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

    CiyuUI.applyGlassPreferences(this.deleteModalHandle.element, appearance(this.plugin.settings));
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

  async downloadAudioOffline(paperId) {
    const paper = findExamPaper(paperId);
    if (!paper || this.audioDownloading) return;
    const doc = await this.ensurePaperLoaded(paper.id);
    if (!doc?.audioUrl) {
      new Notice('当前套卷没有可下载的在线音频链接。');
      return;
    }
    if (this.hasOfflineAudio(paper)) {
      new Notice('离线音频已保存在库内，可直接离线播放。');
      return;
    }

    this.audioDownloading = true;
    this.audioDownloadPercent = 25;
    this.notify();
    try {
      const p = this.paths(examLevelOf(paper));
      await this.plugin.ensureFolder(p.audioFolder);
      const response = await requestUrl({ url: doc.audioUrl, throw: false });
      if (response.status !== 200 || !response.arrayBuffer?.byteLength) {
        throw new Error(`离线音频下载失败（HTTP ${response.status || '连接中断'}）：如开启了代理/VPN，请先关闭代理或将 eol.nju.edu.cn 设为直连后再试。`);
      }
      this.audioDownloadPercent = 85;
      this.notify();
      const targetPath = this.audioPathFor(paper);
      if (this.plugin.app.vault.createBinary) {
        await this.plugin.app.vault.createBinary(targetPath, response.arrayBuffer);
      } else if (this.plugin.app.vault.adapter.writeBinary) {
        await this.plugin.app.vault.adapter.writeBinary(targetPath, response.arrayBuffer);
      }
      this.prepareAudioForPaper(paper, doc);
      new Notice(`离线听力音频已保存至「${targetPath}」`);
    } catch (err) {
      reportError(err);
    } finally {
      this.audioDownloading = false;
      this.audioDownloadPercent = 0;
      this.notify();
    }
  }

  async removeAudioOffline(paperId) {
    const paper = findExamPaper(paperId);
    if (!paper || this.audioDownloading || this.audioBatchBusy) return;
    const targetPath = this.audioPathFor(paper);
    const file = this.plugin.app.vault.getAbstractFileByPath(targetPath);
    if (!file) {
      new Notice('当前套卷没有已下载的离线音频。');
      return;
    }
    try {
      if (this.plugin.app.vault.delete) {
        await this.plugin.app.vault.delete(file, true);
      } else if (this.plugin.app.vault.trash) {
        await this.plugin.app.vault.trash(file, true);
      } else if (this.plugin.app.vault.adapter?.remove) {
        await this.plugin.app.vault.adapter.remove(targetPath);
      }
      const doc = this.docCache.get(paper.id);
      if (doc && this.activePaperId === paper.id) {
        this.prepareAudioForPaper(paper, doc);
      }
      new Notice(`已卸载「${paper.title}」离线音频，已自动切换为在线播放。`);
    } catch (err) {
      reportError(err);
    } finally {
      this.notify();
    }
  }

  async batchDownloadListeningAudio(level = this.examLevel) {
    const targetLevel = level === 'cet4' ? 'cet4' : 'cet6';
    const label = examLevelLabel(targetLevel);
    if (this.audioBatchBusy || this.audioDownloading) {
      new Notice('正在处理听力音频，请稍候…');
      return;
    }
    const uniquePapers = this.uniqueAudioPapers(targetLevel);
    const pending = uniquePapers.filter(p => !this.hasOfflineAudio(p));
    if (!pending.length) {
      new Notice(`${label}全部 ${uniquePapers.length} 套官方听力音频均已离线保存。`);
      return;
    }

    this.audioBatchBusy = 'downloading';
    this.audioBatchProgressText = `准备下载${label}离线听力（0 / ${pending.length}）…`;
    this.notify();

    let downloaded = 0;
    let skippedNoUrl = 0;
    let failed = 0;
    try {
      const p = this.paths(targetLevel);
      await this.plugin.ensureFolder(p.audioFolder);
      for (let i = 0; i < pending.length; i++) {
        const paper = pending[i];
        this.audioBatchProgressText = `正在下载${label}听力 ${i + 1} / ${pending.length}：${paper.session} 卷${paper.set}…`;
        this.notify();
        try {
          const doc = await this.ensurePaperLoaded(paper.id);
          if (!doc?.audioUrl) {
            skippedNoUrl++;
            continue;
          }
          const response = await requestUrl({ url: doc.audioUrl, throw: false });
          if (response.status !== 200 || !response.arrayBuffer?.byteLength) {
            failed++;
            continue;
          }
          const targetPath = this.audioPathFor(paper);
          if (this.plugin.app.vault.createBinary) {
            await this.plugin.app.vault.createBinary(targetPath, response.arrayBuffer);
          } else if (this.plugin.app.vault.adapter?.writeBinary) {
            await this.plugin.app.vault.adapter.writeBinary(targetPath, response.arrayBuffer);
          }
          downloaded++;
        } catch {
          failed++;
        }
      }
      const activePaper = findExamPaper(this.activePaperId);
      if (activePaper && examLevelOf(activePaper) === targetLevel) {
        const activeDoc = this.docCache.get(activePaper.id);
        if (activeDoc) this.prepareAudioForPaper(activePaper, activeDoc);
      }
      const parts = [`新增离线 ${downloaded} 套`];
      if (skippedNoUrl > 0) parts.push(`${skippedNoUrl} 套暂无官方音频`);
      if (failed > 0) parts.push(`${failed} 套下载失败可稍后重试`);
      new Notice(`${label}离线听力下载完成：${parts.join('，')}。`);
    } catch (err) {
      reportError(err);
    } finally {
      this.audioBatchBusy = null;
      this.audioBatchProgressText = '';
      this.notify();
    }
  }

  async batchUninstallListeningAudio(level = this.examLevel) {
    const targetLevel = level === 'cet4' ? 'cet4' : 'cet6';
    const label = examLevelLabel(targetLevel);
    if (this.audioBatchBusy || this.audioDownloading) {
      new Notice('正在处理听力音频，请稍候…');
      return;
    }
    const p = this.paths(targetLevel);
    const { vault } = this.plugin.app;
    const filesToDelete = new Map();

    // 收集该级别音频目录下的所有 MP3 文件以及当前目录表关联的本地音频
    const folder = vault.getAbstractFileByPath(p.audioFolder);
    if (folder instanceof TFolder && Array.isArray(folder.children)) {
      for (const child of folder.children) {
        if (child instanceof TFile && child.extension === 'mp3') {
          filesToDelete.set(child.path, child);
        }
      }
    }
    for (const paper of this.activeCatalog(targetLevel)) {
      for (const candidate of [`${p.audioFolder}/${paper.id}.mp3`, this.audioPathFor(paper)]) {
        const f = vault.getAbstractFileByPath(candidate);
        if (f && !(f instanceof TFolder)) filesToDelete.set(f.path || candidate, f);
      }
    }

    if (filesToDelete.size === 0) {
      new Notice(`当前没有已下载的${label}离线听力音频。`);
      return;
    }

    this.audioBatchBusy = 'uninstalling';
    this.audioBatchProgressText = `正在卸载${label}离线听力（共 ${filesToDelete.size} 个文件）…`;
    this.notify();

    let removed = 0;
    try {
      for (const [filePath, file] of filesToDelete.entries()) {
        try {
          if (vault.delete) {
            await vault.delete(file, true);
          } else if (vault.trash) {
            await vault.trash(file, true);
          } else if (vault.adapter?.remove) {
            await vault.adapter.remove(filePath);
          }
          removed++;
        } catch {}
      }
      const activePaper = findExamPaper(this.activePaperId);
      if (activePaper && examLevelOf(activePaper) === targetLevel) {
        const activeDoc = this.docCache.get(activePaper.id);
        if (activeDoc) this.prepareAudioForPaper(activePaper, activeDoc);
      }
      new Notice(`已一键卸载${label}离线听力音频（共 ${removed} 个文件），已释放空间；在线播放与内置双语原文不受影响。`);
    } catch (err) {
      reportError(err);
    } finally {
      this.audioBatchBusy = null;
      this.audioBatchProgressText = '';
      this.notify();
    }
  }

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

  async addMistakeEntry(payload) {
    const paper = findExamPaper(payload.paperId);
    const savedNote = this.savedFiles.get(payload.paperId);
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
    const now = Date.now();
    const entry = {
      id: `${payload.paperId}-q${payload.questionNumber}`,
      mistakeBlockId,
      questionBlockId,
      paperId: payload.paperId,
      paperTitle: paper?.title || payload.paperId,
      paperNotePath: savedNote?.path || `${this.paths().papersFolder}/${paper?.title || payload.paperId}.md`,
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
      retestDue: addLocalDays(now, 1),
      retestStep: 0,
      retestStreak: 0,
      note: '',
      status: 'reviewing',
      backToQuestionWikiLink: `[[${noteLinkTarget}#^${questionBlockId}|回到原题]]`,
      viewMistakeWikiLink: `[[${this.paths().mistakeIndexNote.slice(0, -3)}#^${mistakeBlockId}|查看错题记录]]`,
      createdAt: localDay(),
    };

    await this.plugin.commit(draft => {
      draft.mistakes ??= [];
      const idx = draft.mistakes.findIndex(m => m.id === entry.id);
      if (idx >= 0) {
        draft.mistakes[idx] = {
          ...draft.mistakes[idx],
          myAnswer: entry.myAnswer,
          ...(entry.options ? { options: entry.options } : {}),
          ...(entry.confidenceMismatch ? { confidenceMismatch: entry.confidenceMismatch } : {}),
          status: 'reviewing',
          retestDue: addLocalDays(now, 1),
        };
      } else {
        draft.mistakes.unshift(entry);
      }
    }, ['exams']);
    await this.saveMistakeIndex();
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
    const targetId = paperId || this.activePaperId || '202606-1';
    this.activePaperId = targetId;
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
    this.notify();
  }

  async openListeningSelfCheck(paperId, focusQuestionNo, options = {}) {
    const targetId = paperId || this.activePaperId || '202606-1';
    if (this.fullListeningExamMode) {
      this.fullListeningExamMode = false;
      this.fullListeningExamFinished = false;
      this.fullListeningActiveGroupId = null;
      this._preFullExamSnapshot = null;
    }
    this.activePaperId = targetId;
    this.subView = 'listening';
    if (
      !options?.skipAutoWide &&
      this.isAutoWideExamEnabled() &&
      !this.hasWideLeafOpen() &&
      typeof this.plugin?.openWideCet6Workspace === 'function'
    ) {
      if (focusQuestionNo) {
        const docPre = await this.ensurePaperLoaded(targetId);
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

  openExamModal(activeTab = 'batch_download') {
    this.modalState = {
      open: true,
      activeTab,
      targetFolder: this.paths().rootFolder,
      folderError: '',
      busy: Boolean(this.plugin.cet6ImportRunning),
      progressStatus: 'idle',
      progressLabel: '',
      progressPercent: undefined,
      failedPapers: [],
      directUrl: '',
      directUrlError: '',
      selectedLocalFiles: [],
      importError: '',
    };
    this.localImportRawFiles.clear();

    if (!this.modalHandle) {
      this.modalHandle = CiyuUI.createExamDownloadImportModal(
        this.buildExamModalProps(),
        this.examModalCallbacks()
      );
      document.body.appendChild(this.modalHandle.element);
    } else {
      this.modalHandle.update(this.buildExamModalProps());
    }
    CiyuUI.applyGlassPreferences(this.modalHandle.element, appearance(this.plugin.settings));
  }

  buildExamModalProps() {
    const s = this.modalState || { open: false, activeTab: 'batch_download', targetFolder: '词屿' };
    const officialPath = '词屿/六级题库/文字版/' + CET6_SAMPLE.basename + '.md';
    return {
      open: Boolean(s.open),
      activeTab: s.activeTab,
      vaultName: this.plugin.app.vault.getName?.() || '当前库',
      targetFolder: s.targetFolder,
      folderError: s.folderError,
      sessions: this.sessionsProps(),
      selectedPaperIds: this.selectedPaperIds,
      busy: Boolean(s.busy),
      progressStatus: s.progressStatus,
      progressLabel: s.progressLabel,
      progressPercent: s.progressPercent,
      failedPapers: s.failedPapers || [],
      officialSample: {
        installed: this.plugin.app.vault.getAbstractFileByPath(officialPath) instanceof TFile,
        ocrSupported: detectPlatform().isMacDesktop,
      },
      directUrl: s.directUrl || '',
      directUrlError: s.directUrlError,
      selectedLocalFiles: s.selectedLocalFiles || [],
      importError: s.importError,
    };
  }

  examModalCallbacks() {
    return {
      onClose: () => {
        if (!this.modalState || this.modalState.busy) return;
        this.modalState.open = false;
        this.modalHandle?.update(this.buildExamModalProps());
      },
      onTabChange: tab => {
        if (!this.modalState) return;
        this.modalState.activeTab = tab;
        this.modalState.importError = '';
        this.modalHandle?.update(this.buildExamModalProps());
      },
      onTargetFolderChange: val => {
        if (!this.modalState) return;
        this.modalState.targetFolder = val;
        this.modalState.folderError = '';
      },
      onPickTargetFolder: () => {
        new ExamFolderPicker(this.plugin.app, path => {
          if (this.modalState) {
            this.modalState.targetFolder = path || '词屿';
            this.modalHandle?.update(this.buildExamModalProps());
          }
        }).open();
      },
      onTogglePaper: (paperId, checked) => {
        const set = new Set(this.selectedPaperIds);
        if (checked) set.add(paperId);
        else set.delete(paperId);
        this.selectedPaperIds = [...set];
        this.notify();
      },
      onToggleSession: (sessionId, checked) => {
        const set = new Set(this.selectedPaperIds);
        for (const p of this.activeCatalog().filter(item => item.sessionId === sessionId)) {
          if (checked) set.add(p.id);
          else set.delete(p.id);
        }
        this.selectedPaperIds = [...set];
        this.notify();
      },
      onSelectAllPapers: () => {
        this.selectedPaperIds = this.activeCatalog().map(p => p.id);
        this.notify();
      },
      onSelectImportedPapers: () => {
        this.selectedPaperIds = [...this.savedFiles.keys()];
        this.notify();
      },
      onClearAllPapers: () => {
        this.selectedPaperIds = [];
        this.notify();
      },
      onStartBatchDownload: async (paperIds, rawFolder) => {
        try {
          const folder = examDestination(rawFolder);
          await this.downloadPapersBatch(paperIds, folder);
        } catch (err) {
          if (this.modalState) {
            this.modalState.folderError = err?.message || '目录路径无效。';
            this.modalHandle?.update(this.buildExamModalProps());
          }
        }
      },
      onRequestBatchDeletePapers: paperIds => {
        if (this.modalState) {
          this.modalState.open = false;
          this.modalHandle?.update(this.buildExamModalProps());
        }
        this.openDeleteConfirmModal(paperIds);
      },
      onRetryFailedPapers: (paperIds, rawFolder) => {
        const folder = examDestination(rawFolder);
        void this.downloadPapersBatch(paperIds, folder);
      },
      onImportOfficialSample: rawFolder => this.runModalImport(rawFolder, [async progress => {
        const local = this.plugin.app.vault.getAbstractFileByPath(CET6_SAMPLE.path);
        let bytes;
        if (local instanceof TFile) {
          bytes = examBytes(await this.plugin.app.vault.readBinary(local));
        } else {
          progress('正在下载官方六级笔试样卷…');
          ({ bytes } = await downloadExam(CET6_SAMPLE.url));
        }
        return { bytes, name: CET6_SAMPLE.basename, official: true };
      }]),
      onDirectUrlChange: url => {
        if (this.modalState) {
          this.modalState.directUrl = url;
          this.modalState.directUrlError = '';
        }
      },
      onImportFromUrl: (url, rawFolder) => this.runModalImport(rawFolder, [progress => {
        progress('正在下载试卷直链文件…');
        return downloadExam(url);
      }]),
      onChooseLocalFiles: fileList => {
        if (!this.modalState) return;
        for (const file of Array.from(fileList)) {
          const id = randomUUID();
          this.localImportRawFiles.set(id, file);
          this.modalState.selectedLocalFiles.push({
            id,
            name: file.name,
            sizeBytes: file.size,
            sizeLabel: formatBytes(file.size),
            tooLarge: file.size > EXAM_FILE_LIMIT,
            invalidExt: !/\.(pdf|txt|md)$/iu.test(file.name),
          });
        }
        this.modalHandle?.update(this.buildExamModalProps());
      },
      onRemoveLocalFile: fileId => {
        if (!this.modalState) return;
        this.localImportRawFiles.delete(fileId);
        this.modalState.selectedLocalFiles = this.modalState.selectedLocalFiles.filter(f => f.id !== fileId);
        this.modalHandle?.update(this.buildExamModalProps());
      },
      onImportLocalFiles: rawFolder => {
        const valid = (this.modalState?.selectedLocalFiles || []).filter(f => !f.tooLarge && !f.invalidExt);
        const sources = valid.map(item => async () => {
          const rawFile = this.localImportRawFiles.get(item.id);
          return { bytes: examBytes(await rawFile.arrayBuffer()), name: rawFile.name };
        });
        return this.runModalImport(rawFolder, sources);
      },
    };
  }

  async runModalImport(rawFolder, sources) {
    if (!this.modalState || this.modalState.busy) return;
    this.modalState.busy = true;
    this.modalState.importError = '';
    this.modalState.progressLabel = '准备导入试卷…';
    this.modalHandle?.update(this.buildExamModalProps());
    try {
      const baseFolder = examDestination(rawFolder);
      const targetFolder = baseFolder ? `${baseFolder}/文字版` : '词屿/六级题库/文字版';
      const imported = [];
      const errors = [];
      for (const [idx, source] of sources.entries()) {
        const progress = msg => {
          if (!this.modalState) return;
          this.modalState.progressLabel = sources.length > 1 ? `${idx + 1}/${sources.length} · ${msg}` : msg;
          this.modalHandle?.update(this.buildExamModalProps());
        };
        try {
          const input = await source(progress);
          imported.push(await importExam(this.plugin, targetFolder, input, progress));
        } catch (err) {
          errors.push(err?.message || '导入失败');
        }
      }
      if (imported.length) {
        const last = imported[imported.length - 1];
        await this.plugin.commit(draft => {
          draft.settings.examImportFolder = targetFolder;
          draft.settings.lastExamNote = last.path;
        }, ['exams']);
        await this.plugin.openSource(last.path);
        new Notice(`已导入 ${imported.length} 份试卷文字版。`);
        if (!errors.length) this.modalState.open = false;
      }
      if (errors.length) this.modalState.importError = errors.join('；');
    } catch (err) {
      this.modalState.importError = err?.message || '导入失败。';
    } finally {
      if (this.modalState) {
        this.modalState.busy = false;
        this.modalState.progressLabel = '';
        this.modalHandle?.update(this.buildExamModalProps());
      }
    }
  }

  examBankProps() {
    const p = this.paths();
    const catalog = this.activeCatalog();
    const audioStats = this.offlineAudioStats(this.examLevel);
    const readingTransStats = this.offlineReadingTransStats(this.examLevel);
    const indexExists = this.plugin.app.vault.getAbstractFileByPath(p.examIndexNote) instanceof TFile ||
      (this.examLevel === 'cet6' && this.plugin.settings.lastCet6Index && this.plugin.app.vault.getAbstractFileByPath(this.plugin.settings.lastCet6Index) instanceof TFile);
    return {
      examLevel: this.examLevel,
      vaultName: this.plugin.app.vault.getName?.() || '当前库',
      targetFolder: p.papersFolder,
      vaultPaths: p,
      overallStatus: this.overallStatus,
      sessions: this.sessionsProps(),
      selectedPaperIds: this.selectedPaperIds,
      downloadedCount: this.savedCountForLevel(),
      totalCount: catalog.length,
      indexNotePath: p.examIndexNote,
      indexAvailable: Boolean(indexExists),
      lastImportedPaperId: this.justImported?.primaryPaperId || this.activePaperId,
      justImported: this.justImported,
      duplicateClickNotice: this.duplicateClickNotice,
      justDeleted: this.justDeleted,
      progressText: this.progressText,
      progressPercent: this.progressPercent,
      errorMessage: this.errorMessage,
      mistakeCount: this.mistakes().length,
      offlineAudioCount: audioStats.readyPapers,
      offlineAudioUniqueCount: audioStats.uniqueFiles,
      offlineAudioUniqueTotal: audioStats.uniqueTotal,
      audioBatchBusy: this.audioBatchBusy,
      audioBatchProgressText: this.audioBatchProgressText,
      readingTransInstalledCount: readingTransStats.installedCount,
      readingTransTotalCount: readingTransStats.totalCount,
      readingTransBatchBusy: this.readingTransBatchBusy,
      readingTransBatchProgressText: this.readingTransBatchProgressText,
      autoWideExam: this.isAutoWideExamEnabled(),
    };
  }

  examBankCallbacks() {
    return {
      onSwitchExamLevel: level => void this.switchExamLevel(level),
      onToggleAutoWideExam: enabled => void this.setAutoWideExam(enabled),
      onTogglePaperSelect: (paperId, selected) => {
        const set = new Set(this.selectedPaperIds);
        if (selected) set.add(paperId);
        else set.delete(paperId);
        this.selectedPaperIds = [...set];
        this.notify();
      },
      onToggleSessionSelect: (sessionId, selected) => {
        const set = new Set(this.selectedPaperIds);
        for (const p of this.activeCatalog().filter(item => item.sessionId === sessionId)) {
          if (selected) set.add(p.id);
          else set.delete(p.id);
        }
        this.selectedPaperIds = [...set];
        this.notify();
      },
      onSelectAllPapers: () => {
        this.selectedPaperIds = this.activeCatalog().map(p => p.id);
        this.notify();
      },
      onSelectImportedPapers: () => {
        this.selectedPaperIds = this.activeCatalog().filter(p => this.savedFiles.has(p.id)).map(p => p.id);
        this.notify();
      },
      onClearSelection: () => {
        this.selectedPaperIds = [];
        this.notify();
      },
      onDownloadAndImportSelected: ids => void this.downloadPapersBatch(ids),
      onDownloadAllPapers: () => {
        const allIds = this.activeCatalog().map(p => p.id);
        this.selectedPaperIds = allIds;
        void this.downloadPapersBatch(allIds);
      },
      onBatchDownloadAudio: level => void this.batchDownloadListeningAudio(level || this.examLevel),
      onBatchUninstallAudio: level => void this.batchUninstallListeningAudio(level || this.examLevel),
      onBatchDownloadReadingTranslations: level => void this.batchDownloadReadingTranslations(level || this.examLevel),
      onBatchUninstallReadingTranslations: level => void this.batchUninstallReadingTranslations(level || this.examLevel),
      onDownloadSinglePaper: id => void this.handleSinglePaperDownload(id),
      onRequestBatchDeletePapers: ids => this.openDeleteConfirmModal(ids),
      onRequestDeleteSinglePaper: id => this.openDeleteConfirmModal([id]),
      onUndoLastDelete: () => void this.undoLastBatchDelete(),
      onDismissDeleteNotice: () => {
        this.justDeleted = null;
        this.notify();
      },
      onDismissDuplicateNotice: () => {
        this.duplicateClickNotice = null;
        this.notify();
      },
      onRetryFailedPapers: ids => void this.downloadPapersBatch(ids),
      onPickTargetFolder: () => {
        new ExamFolderPicker(this.plugin.app, async path => {
          await this.plugin.commit(draft => {
            draft.settings.cet6CatalogFolder = path || '词屿/六级题库/历年真题';
          }, ['exams']);
          await this.syncVaultFiles();
        }).open();
      },
      onOpenBatchDownloadModal: () => this.openExamModal('batch_download'),
      onOpenImportModal: () => this.openExamModal('import_exam'),
      onOpenCet6Index: () => {
        this.subView = 'index';
        this.workspaceMode = 'index';
        this.notify();
      },
      onOpenPaperReader: id => void this.openPaperReader(id),
      onOpenPaperListening: id => void this.openListeningSelfCheck(id),
      onOpenPaperNote: (_, notePath) => safeUi(() => this.plugin.openSource(notePath)),
      onOpenMistakeBook: () => {
        this.subView = 'mistakes';
        this.notify();
      },
    };
  }

  decoratedPaperDoc(paperId) {
    const raw = this.docCache.get(paperId);
    if (!raw) return null;
    const paper = findExamPaper(paperId);
    const saved = this.savedFiles.get(paperId);
    const ansMap = this.userAnswers(paperId);

    const decorateChoice = q => ({
      ...q,
      selectedKey: ansMap.get(q.number),
    });

    const vocabNormSet = new Set(
      (this.plugin.cards || []).map(c => dictionaryKey(c?.term || '')).filter(Boolean)
    );
    const wordMetaMap = this.bankedWordMetaCache?.get(paperId);
    if (!wordMetaMap && raw.bankedCloze?.wordBank?.length) {
      void this.hydrateBankedWordBankMeta(paperId, raw);
    }
    return {
      ...raw,
      notePath: saved?.path,
      transcriptNotePath: paper && this.hasSavedTranscript(paper) ? this.transcriptPathFor(paper) : undefined,
      audioFilePath: paper && this.hasOfflineAudio(paper) ? this.audioPathFor(paper) : undefined,
      listening: {
        ...raw.listening,
        playing: this.audioPaperId === paperId && this.audioPlaying,
        currentTimeSec: this.audioPaperId === paperId ? this.audioCurrentTime : 0,
        durationSec: this.audioPaperId === paperId ? this.audioDuration : 1500,
        playbackRate: this.audioRate,
        transcriptSaved: paper ? this.hasSavedTranscript(paper) : false,
        audioSaved: paper ? this.hasOfflineAudio(paper) : false,
        groups: raw.listening.groups.map(grp => ({
          ...grp,
          questions: grp.questions.map(decorateChoice),
        })),
      },
      bankedCloze: {
        ...raw.bankedCloze,
        wordBank: (raw.bankedCloze?.wordBank || []).map(wb => {
          const low = dictionaryKey(wb.word || '');
          const meta = wordMetaMap?.get(low);
          return {
            ...wb,
            phonetic: meta?.phonetic || undefined,
            posTags: meta?.posTags || extractWordBankPosTags('', wb.word),
            gloss: meta?.gloss || undefined,
            inVocabulary: vocabNormSet.has(low),
          };
        }),
        questions: raw.bankedCloze.questions.map(q => ({
          ...q,
          selectedKey: ansMap.get(q.number),
        })),
      },
      matching: {
        ...raw.matching,
        questions: raw.matching.questions.map(q => ({
          ...q,
          selectedKey: ansMap.get(q.number),
        })),
      },
      carefulReading: {
        ...raw.carefulReading,
        passages: raw.carefulReading.passages.map(psg => ({
          ...psg,
          questions: psg.questions.map(decorateChoice),
        })),
      },
    };
  }

  examWorkspaceProps(inWideLeaf = false) {
    const p = this.paths();
    const hasWide = Boolean(this.plugin.app?.workspace?.getLeavesOfType?.(CET6_WIDE_VIEW)?.length);
    const isWideOpen = Boolean(inWideLeaf || hasWide);
    const activePaper = findExamPaper(this.activePaperId);
    const level = activePaper ? examLevelOf(activePaper) : this.examLevel;
    const rtStats = this.offlineReadingTransStats(level);
    const rtInstalled = activePaper ? this.hasSavedReadingTrans(activePaper) : rtStats.installedCount > 0;
    if (rtInstalled && activePaper && !this.readingTransDocCache.has(activePaper.id)) {
      void this.ensureActiveReadingTranslationLoaded(activePaper.id);
    }
    const dualPaneRole =
      isWideOpen && this.workspaceMode === 'paper'
        ? (inWideLeaf ? 'passage' : 'companion')
        : 'standalone';
    return {
      mode: this.workspaceMode,
      examLevel: level,
      isWideOpen,
      autoWideExam: this.isAutoWideExamEnabled(),
      dualPaneRole,
      activeBankedNo: this.activeBankedNo,
      bankedStudyMode: this.bankedStudyMode,
      companionTab: this.paperCompanionTab,
      readingTranslation: rtInstalled && activePaper ? (this.readingTransDocCache.get(activePaper.id) || null) : null,
      readingTransInstalled: rtInstalled,
      readingTransInstalledCount: rtStats.installedCount,
      readingTransTotalCount: rtStats.totalCount,
      readingTransBatchBusy: this.readingTransBatchBusy,
      readingTransBatchProgressText: this.readingTransBatchProgressText,
      vaultName: this.plugin.app.vault.getName?.() || '当前库',
      targetFolder: p.papersFolder,
      indexNotePath: p.examIndexNote,
      filter: this.indexFilter,
      searchQuery: this.indexQuery,
      sessions: this.sessionsProps(),
      activePaper: this.decoratedPaperDoc(this.activePaperId),
      activeSection: this.activePaperSection,
      answersExpanded: this.paperAnswersExpanded,
      graded: this.gradedPapers.has(this.activePaperId),
      scoreHistory: this.paperScoreSummary(this.activePaperId),
      checkedSections: [...(this.checkedReadingSections.get(this.activePaperId) || [])],
      uncertainQuestions: [...this.uncertainQuestions(this.activePaperId)],
      mistakeByQuestion: this.mistakeMapForPaper(this.activePaperId),
      questionTranslations: this.questionTranslationMap(),
      bankedSentenceTranslations: this.bankedSentenceTranslationMap(),
      highlightedQuestionBlockId: this.highlightedQuestionBlockId,
      writingGrades: this.writingGradeMap(),
    };
  }

  activeExamContextLabel() {
    const paper = findExamPaper(this.activePaperId);
    if (!paper) return '';
    const secMap = {
      writing: '写作',
      listening: '听力',
      banked_cloze: '选词填空',
      matching: '段落匹配',
      careful_reading: '仔细阅读',
      translation: '翻译',
      answers: '参考答案',
    };
    const secLabel = this.subView === 'listening'
      ? '精听'
      : (secMap[this.activePaperSection] || '阅读');
    return `${paper.title} · ${secLabel}`;
  }

  writingGradeMap() {
    this.writingGrades ??= new Map();
    const out = {};
    for (const [k, v] of this.writingGrades.entries()) out[k] = v;
    return out;
  }

  async gradeExamWriting(paperId, kind, draftText, promptText, referenceText) {
    const key = `${paperId}:${kind}`;
    this.writingGrades ??= new Map();
    const cleanDraft = String(draftText || '').trim();
    if (!cleanDraft) {
      this.writingGrades.set(key, {
        status: 'error',
        kind,
        source: 'offline',
        issues: [],
        upgrades: [],
        expressions: [],
        errorMessage: '请先写下至少 1 句英文作答再点击批改。',
      });
      this.notify();
      return;
    }
    const settings = this.plugin.settings;
    const hasAi = Boolean(resolveCloudRoute(settings) || settings.inference || settings.model);
    const vocabSet = new Set(this.plugin.cards.map(c => dictionaryKey(c.term || '')));
    const markVocab = res => {
      if (Array.isArray(res?.expressions)) {
        res.expressions = res.expressions.map(e => ({
          ...e,
          inVocabulary: vocabSet.has(dictionaryKey(e.phrase || '')),
        }));
      }
      return res;
    };

    if (!hasAi) {
      this.writingGrades.set(
        key,
        markVocab(gradeExamWritingOffline({ kind, draftText: cleanDraft, promptText, referenceText }))
      );
      this.notify();
      return;
    }

    this.writingGrades.set(key, {
      status: 'loading',
      kind,
      source: 'ai',
      issues: [],
      upgrades: [],
      expressions: [],
    });
    this.notify();
    try {
      const graded = await gradeExamWritingWithModel(
        settings,
        { kind, draftText: cleanDraft, promptText, referenceText },
        this.plugin.lifecycle?.signal
      );
      this.writingGrades.set(key, markVocab(graded));
    } catch {
      // 模型未启动或异常时自动降级到 0ms 离线诊断，保证随时可用
      this.writingGrades.set(
        key,
        markVocab(gradeExamWritingOffline({ kind, draftText: cleanDraft, promptText, referenceText }))
      );
    }
    this.notify();
  }

  bankedSentenceTranslationMap() {
    this.bankedSentenceTranslations ??= new Map();
    const out = {};
    for (const [k, entry] of this.bankedSentenceTranslations.entries()) {
      out[k] = { ...entry };
    }
    // 补充本地持久化过的选词填空译文（默认折叠，点击「译」0ms 展开）
    const persisted = this.plugin.data?.questionTranslations || {};
    for (const [rawKey, val] of Object.entries(persisted)) {
      if (!rawKey.startsWith('bc:') || !val?.stemZh) continue;
      const sentKey = rawKey.slice(3);
      if (!out[sentKey]) {
        out[sentKey] = { status: 'ready', visible: false, zh: val.stemZh };
      }
    }
    return out;
  }

  async hydrateBankedWordBankMeta(paperId, rawDoc) {
    this.bankedWordMetaCache ??= new Map();
    if (this.bankedWordMetaCache.has(paperId)) return;
    const words = rawDoc?.bankedCloze?.wordBank || [];
    if (!words.length) return;
    const metaMap = new Map();
    this.bankedWordMetaCache.set(paperId, metaMap);
    for (const wb of words) {
      const low = dictionaryKey(wb.word || '');
      if (!low || metaMap.has(low)) continue;
      try {
        const hit = await this.plugin.dictionaries?.findAnyPack?.(wb.word, '');
        const rawTrans = hit?.entry?.translation || '';
        const firstLine = String(rawTrans).split(/\r?\n/u).map(s => s.trim()).filter(Boolean)[0] || '';
        metaMap.set(low, {
          phonetic: hit?.entry?.pronunciation ? String(hit.entry.pronunciation).replace(/^\/+|\/+$/gu, '') : '',
          posTags: extractWordBankPosTags(rawTrans, wb.word),
          gloss: firstLine.slice(0, 48),
        });
      } catch {
        metaMap.set(low, {
          phonetic: '',
          posTags: extractWordBankPosTags('', wb.word),
          gloss: '',
        });
      }
    }
    this.notify();
  }

  async toggleBankedSentenceTranslation(paperId, sentenceKey, englishSentence) {
    if (!sentenceKey || !englishSentence) return;
    this.bankedSentenceTranslations ??= new Map();
    const storeKey = `bc:${sentenceKey}`;
    let existing = this.bankedSentenceTranslations.get(sentenceKey);
    if (!existing) {
      const persisted = this.plugin.data?.questionTranslations?.[storeKey];
      if (persisted?.stemZh) {
        existing = { status: 'ready', visible: false, zh: persisted.stemZh };
        this.bankedSentenceTranslations.set(sentenceKey, existing);
      }
    }
    if (existing?.status === 'loading') return;
    if (existing?.status === 'ready') {
      this.bankedSentenceTranslations.set(sentenceKey, { ...existing, visible: !existing.visible });
      this.notify();
      return;
    }
    this.bankedSentenceTranslations.set(sentenceKey, { status: 'loading', visible: true });
    this.notify();
    try {
      const cleanEn = String(englishSentence)
        .replace(/〔(\d+)〕/gu, '____')
        .replace(/\s+/gu, ' ')
        .trim();
      const res = await translateWithModel(this.plugin.settings, cleanEn, '', undefined, false, true);
      const zh = clean(res?.translation || '', 600);
      if (!zh) throw new Error('模型未返回有效译文，请检查本地或云端 AI 配置。');
      const ready = { status: 'ready', visible: true, zh };
      this.bankedSentenceTranslations.set(sentenceKey, ready);
      void this.plugin.commit?.(draft => {
        if (!draft.questionTranslations || typeof draft.questionTranslations !== 'object') {
          draft.questionTranslations = {};
        }
        draft.questionTranslations[storeKey] = { stemZh: zh, optionsZh: {} };
      }, []).catch(() => {});
      this.notify();
    } catch (err) {
      const msg = err?.message || '请先在「设置」连接本地 Ollama 或云端 AI 模型后再逐句翻译。';
      this.bankedSentenceTranslations.set(sentenceKey, { status: 'error', visible: true, error: msg });
      this.notify();
    }
  }

  async batchAddBankedWordsToVocab(paperId, items) {
    if (!Array.isArray(items) || !items.length) return;
    const paper = findExamPaper(paperId);
    const sourcePath = paper ? this.paperPathFor(paper) : '';
    let added = 0;
    let skipped = 0;
    for (const item of items) {
      const word = clean(item?.word || '', 80);
      if (!word) continue;
      const context = clean(item?.sentence || '', 420);
      const res = await this.plugin.quickAddSelection?.({
        term: word,
        context,
        sourcePath,
      }).catch(() => 'error');
      if (res === 'added') added++;
      else if (res === 'duplicate') skipped++;
    }
    if (added > 0) {
      new Notice(`已将 ${added} 个选词填空生词收入生词本${skipped > 0 ? `（跳过 ${skipped} 个已收藏）` : ''}`);
    } else if (skipped > 0) {
      new Notice(`所选 ${skipped} 个词汇均已在生词本中`);
    }
    this.notify();
  }

  questionTranslationMap() {
    const out = {};
    for (const [blockId, entry] of this.questionTranslations.entries()) {
      out[blockId] = { ...entry, optionsZh: entry.optionsZh ? { ...entry.optionsZh } : undefined };
    }
    return out;
  }

  async toggleQuestionTranslation(question) {
    if (!question?.blockId) return;
    const key = question.blockId;
    let existing = this.questionTranslations.get(key);
    if (!existing) {
      const mPaper = String(key).match(/^cet6-(.+)-q(\d+)$/);
      const inferredPaperId = mPaper?.[1] || this.activePaperId;
      const qNum = Number(question.number || mPaper?.[2] || 0);
      if (qNum >= 1 && qNum <= 25 && inferredPaperId) {
        const builtIn = await this.getBundledListeningQuestionTranslation(inferredPaperId, qNum);
        if (builtIn) {
          existing = {
            status: 'ready',
            visible: false,
            builtIn: true,
            stemZh: builtIn.stemZh,
            optionsZh: builtIn.optionsZh,
          };
          this.questionTranslations.set(key, existing);
        }
      }
    }
    if (!existing) {
      const persisted = this.plugin.data?.questionTranslations?.[key];
      if (persisted && (persisted.stemZh || (persisted.optionsZh && Object.keys(persisted.optionsZh).length))) {
        existing = {
          status: 'ready',
          visible: false,
          stemZh: persisted.stemZh || undefined,
          optionsZh: persisted.optionsZh ? { ...persisted.optionsZh } : undefined,
        };
        this.questionTranslations.set(key, existing);
      }
    }
    if (existing?.status === 'loading') return;
    if (existing?.status === 'ready') {
      this.questionTranslations.set(key, { ...existing, visible: !existing.visible });
      this.notify();
      return;
    }
    this.questionTranslations.set(key, { status: 'loading', visible: true });
    this.notify();
    try {
      const translated = await translateQuestionWithModel(this.plugin.settings, question);
      const readyEntry = {
        status: 'ready',
        visible: true,
        stemZh: translated.stemZh || undefined,
        optionsZh: translated.optionsZh,
      };
      this.questionTranslations.set(key, readyEntry);
      // 持久化到本地插件数据，重载 Obsidian 后无需重新翻译
      void this.plugin.commit?.(draft => {
        if (!draft.questionTranslations || typeof draft.questionTranslations !== 'object') {
          draft.questionTranslations = {};
        }
        draft.questionTranslations[key] = {
          stemZh: readyEntry.stemZh || '',
          optionsZh: readyEntry.optionsZh || {},
        };
      }, []).catch(() => {});
    } catch (error) {
      this.questionTranslations.set(key, {
        status: 'error',
        visible: true,
        error: error?.message || '翻译失败，请确认本地模型服务已开启。',
      });
    }
    this.notify();
  }

  async toggleGroupTranslations(questions, show) {
    const list = Array.isArray(questions) ? questions.filter(q => q?.blockId) : [];
    if (!list.length) return;
    if (!show) {
      let changed = false;
      for (const q of list) {
        const existing = this.questionTranslations.get(q.blockId);
        if (existing && existing.visible) {
          this.questionTranslations.set(q.blockId, { ...existing, visible: false });
          changed = true;
        }
      }
      if (changed) this.notify();
      return;
    }
    const needFetch = [];
    let changed = false;
    for (const q of list) {
      const existing = this.questionTranslations.get(q.blockId);
      if (existing?.status === 'ready') {
        if (!existing.visible) {
          this.questionTranslations.set(q.blockId, { ...existing, visible: true });
          changed = true;
        }
      } else if (existing?.status !== 'loading') {
        needFetch.push(q);
      }
    }
    if (changed) this.notify();
    for (const q of needFetch) {
      await this.toggleQuestionTranslation(q);
    }
  }

  examWorkspaceCallbacks(inWideLeaf = false) {
    return {
      onBackToBank: () => {
        this.subView = 'bank';
        this.notify();
      },
      onOpenInWideWorkspace: (paperId, section) => safeUi(async () => {
        const hasWide = Boolean(this.plugin.app?.workspace?.getLeavesOfType?.(CET6_WIDE_VIEW)?.length);
        if (inWideLeaf || hasWide) {
          return this.plugin.closeWideCet6Workspace();
        }
        if (section) this.activePaperSection = section;
        return this.plugin.openWideCet6Workspace('paper', paperId || this.activePaperId);
      }),
      onToggleAutoWideExam: enabled => void this.setAutoWideExam(enabled),
      onChangeMode: mode => {
        this.workspaceMode = mode;
        this.subView = mode === 'paper' ? 'paper' : 'index';
        this.notify();
      },
      onFilterChange: filter => {
        this.indexFilter = filter;
        this.notify();
      },
      onSearchChange: query => {
        this.indexQuery = query;
        this.notify();
      },
      onOpenBatchDownloadModal: () => this.openExamModal('batch_download'),
      onOpenImportModal: () => this.openExamModal('import_exam'),
      onOpenIndexNote: path => safeUi(async () => {
        const file = this.plugin.app.vault.getAbstractFileByPath(path) ||
          await saveCet6Index(this.plugin, this.paths().examIndexNote, this.savedFiles, this.examLevel);
        await this.plugin.openSource(file.path);
      }),
      onOpenMistakeBook: () => {
        this.subView = 'mistakes';
        this.notify();
      },
      onSelectPaper: paperId => void this.openPaperReader(paperId),
      onOpenPaperListening: (paperId, groupId) => {
        if (groupId) this.listeningGroupId = groupId;
        void this.openListeningSelfCheck(paperId);
      },
      onOpenLocalNote: path => safeUi(() => this.plugin.openSource(path)),
      onJumpSection: sec => {
        this.activePaperSection = sec;
        this.notify();
      },
      onSelectBankedBlank: blankNo => {
        this.activeBankedNo = blankNo;
        this.notify();
      },
      onToggleBankedStudyMode: enabled => {
        this.bankedStudyMode = Boolean(enabled);
        this.notify();
      },
      onChangeCompanionTab: tab => {
        this.paperCompanionTab = tab === 'translation' ? 'translation' : 'questions';
        if (this.paperCompanionTab === 'translation') {
          void this.ensureActiveReadingTranslationLoaded(this.activePaperId);
        }
        this.notify();
      },
      onScrollLeftToParagraph: (section, anchorKey) => {
        if (section) this.activePaperSection = section;
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('ciyu:scroll-paper-anchor', { detail: { section, anchorKey } }));
        }
      },
      onBatchDownloadReadingTranslations: level => void this.batchDownloadReadingTranslations(level || this.examLevel),
      onBatchUninstallReadingTranslations: level => void this.batchUninstallReadingTranslations(level || this.examLevel),
      onEnterDualListening: () => {
        this.subView = 'listening';
        this.notify();
      },
      onToggleEmbeddedPlay: () => this.toggleAudioPlay(),
      onStepEmbeddedAudio: delta => this.seekAudio(this.audioCurrentTime + delta),
      onSeekEmbeddedAudio: sec => this.seekAudio(sec),
      onStartFullListeningExam: id => void this.startFullListeningExam(id || this.activePaperId),
      onDownloadTranscriptMarkdown: id => void this.downloadTranscriptMarkdown(id),
      onDownloadAudioOffline: id => void this.downloadAudioOffline(id),
      onRemoveAudioOffline: id => void this.removeAudioOffline(id),
      onAnswerObjective: (qNo, key) => {
        const ans = this.userAnswers(this.activePaperId);
        if (key) ans.set(qNo, key);
        else ans.delete(qNo);
        if (key && qNo >= 26 && qNo <= 35) {
          const doc = this.docCache.get(this.activePaperId);
          const bankedQs = doc?.bankedCloze?.questions || [];
          const nextBlank =
            bankedQs.find(q => q.number > qNo && !ans.get(q.number))
            || bankedQs.find(q => q.number !== qNo && !ans.get(q.number));
          if (nextBlank) {
            this.activeBankedNo = nextBlank.number;
          }
        }
        this.saveExamProgressDebounced();
        this.notify();
      },
      onToggleUncertainQuestion: qNo => {
        this.toggleUncertainQuestion(this.activePaperId, qNo);
      },
      onSubmitGrading: () => {
        this.recordPaperScoreAttempt(this.activePaperId);
        this.gradedPapers.add(this.activePaperId);
        this.saveExamProgressDebounced();
        this.notify();
      },
      onCheckReadingSection: section => {
        if (!['banked', 'matching', 'careful'].includes(section)) return;
        let set = this.checkedReadingSections.get(this.activePaperId);
        if (!set) {
          set = new Set();
          this.checkedReadingSections.set(this.activePaperId, set);
        }
        set.add(section);
        this.notify();
      },
      onResetReadingSection: section => {
        if (!['banked', 'matching', 'careful'].includes(section)) return;
        let set = this.checkedReadingSections.get(this.activePaperId);
        if (this.gradedPapers.has(this.activePaperId)) {
          // 整卷判分后仅重做某一阅读模块时，保留其余阅读模块的判分高亮，避免误清其他模块状态
          if (!set) {
            set = new Set();
            this.checkedReadingSections.set(this.activePaperId, set);
          }
          for (const other of ['banked', 'matching', 'careful']) {
            if (other !== section) set.add(other);
          }
          this.gradedPapers.delete(this.activePaperId);
        }
        set?.delete(section);
        const ans = this.userAnswers(this.activePaperId);
        const doc = this.docCache.get(this.activePaperId);
        if (section === 'banked') {
          for (const q of (doc?.bankedCloze?.questions || [])) ans.delete(q.number);
          for (let n = 26; n <= 35; n++) ans.delete(n);
          this.activeBankedNo = 26;
        } else if (section === 'matching') {
          for (const q of (doc?.matching?.questions || [])) ans.delete(q.number);
          for (let n = 36; n <= 45; n++) ans.delete(n);
        } else if (section === 'careful') {
          for (const p of (doc?.carefulReading?.passages || [])) {
            for (const q of (p.questions || [])) ans.delete(q.number);
          }
          for (let n = 46; n <= 55; n++) ans.delete(n);
        }
        this.saveExamProgressDebounced();
        this.notify();
      },
      onAddSectionWrongToMistakes: section => safeUi(async () => {
        const doc = this.decoratedPaperDoc(this.activePaperId);
        if (!doc) return;
        const collect = [];
        if (section === 'banked') {
          doc.bankedCloze.questions.forEach(q => {
            if (q.selectedKey !== q.answerKey) {
              collect.push({ q, type: 'banked_cloze', stem: `选词填空 〔${q.number}〕`, answer: `${q.answerKey} (${q.answerWord})` });
            }
          });
        } else if (section === 'matching') {
          doc.matching.questions.forEach(q => {
            if (q.selectedKey !== q.answerKey) {
              collect.push({ q, type: 'matching', stem: q.statement, answer: q.answerKey });
            }
          });
        } else if (section === 'careful') {
          doc.carefulReading.passages.forEach(p => p.questions.forEach(q => {
            if (q.selectedKey !== q.answerKey) {
              collect.push({ q, type: 'careful_reading', stem: q.stem, options: q.options, answer: q.answerKey });
            }
          }));
        }
        for (const item of collect) {
          await this.addMistakeEntry({
            paperId: this.activePaperId,
            questionNumber: item.q.number,
            blockId: item.q.blockId,
            questionType: item.type,
            stemPreview: item.stem,
            options: item.options,
            myAnswer: item.q.selectedKey || '未作答',
            correctAnswer: item.answer,
          });
        }
        new Notice(collect.length ? `已将该题型 ${collect.length} 道错题收入错题本。` : '本题型全部答对，没有错题！');
      }),
      onAddAllWrongToMistakes: () => safeUi(async () => {
        const doc = this.decoratedPaperDoc(this.activePaperId);
        if (!doc) return;
        const collect = [];
        doc.listening.groups.forEach(g => g.questions.forEach(q => {
          if (q.selectedKey !== q.answerKey) collect.push({ q, type: 'listening', stem: q.stem, options: q.options });
        }));
        doc.bankedCloze.questions.forEach(q => {
          if (q.selectedKey !== q.answerKey) collect.push({ q, type: 'banked_cloze', stem: `选词填空 〔${q.number}〕` });
        });
        doc.matching.questions.forEach(q => {
          if (q.selectedKey !== q.answerKey) collect.push({ q, type: 'matching', stem: q.statement });
        });
        doc.carefulReading.passages.forEach(p => p.questions.forEach(q => {
          if (q.selectedKey !== q.answerKey) collect.push({ q, type: 'careful_reading', stem: q.stem, options: q.options });
        }));
        for (const item of collect) {
          await this.addMistakeEntry({
            paperId: this.activePaperId,
            questionNumber: item.q.number,
            blockId: item.q.blockId,
            questionType: item.type,
            stemPreview: item.stem,
            options: item.options,
            myAnswer: item.q.selectedKey || '未作答',
            correctAnswer: item.q.answerKey,
          });
        }
        new Notice(`已将 ${collect.length} 道错题加入四六级错题本。`);
      }),
      onAddLuckyGuessesToMistakes: () => safeUi(async () => {
        const doc = this.decoratedPaperDoc(this.activePaperId);
        if (!doc) return;
        const uncertain = this.uncertainQuestions(this.activePaperId);
        const collect = [];
        const check = (q, type, stem, options) => {
          if (uncertain.has(q.number) && q.selectedKey && q.selectedKey === q.answerKey) {
            collect.push({ q, type, stem, options });
          }
        };
        doc.listening.groups.forEach(g => g.questions.forEach(q => check(q, 'listening', q.stem, q.options)));
        doc.bankedCloze.questions.forEach(q => check(q, 'banked_cloze', `选词填空 〔${q.number}〕`));
        doc.matching.questions.forEach(q => check(q, 'matching', q.statement));
        doc.carefulReading.passages.forEach(p => p.questions.forEach(q => check(q, 'careful_reading', q.stem, q.options)));
        for (const item of collect) {
          await this.addMistakeEntry({
            paperId: this.activePaperId,
            questionNumber: item.q.number,
            blockId: item.q.blockId,
            questionType: item.type,
            stemPreview: item.stem,
            options: item.options,
            myAnswer: item.q.selectedKey,
            correctAnswer: item.q.answerKey,
            confidenceMismatch: 'low_conf_lucky',
          });
        }
        new Notice(`已将 ${collect.length} 道「蒙对预警」题纳入错题本间隔重测。`);
      }),
      onAddQuestionToMistakes: payload => safeUi(async () => {
        await this.addMistakeEntry(payload);
        new Notice(`第 ${payload.questionNumber} 题已加入错题本。`);
      }),
      onViewMistakeRecord: ref => {
        this.highlightedMistakeBlockId = ref.mistakeBlockId;
        this.subView = 'mistakes';
        this.notify();
      },
      onToggleQuestionTranslation: q => void this.toggleQuestionTranslation(q),
      onToggleGroupTranslations: (questions, show) => void this.toggleGroupTranslations(questions, show),
      onToggleBankedSentenceTranslation: (paperId, sentenceKey, englishSentence) =>
        void this.toggleBankedSentenceTranslation(paperId, sentenceKey, englishSentence),
      onAddBankedWordsToVocab: (paperId, items) =>
        void this.batchAddBankedWordsToVocab(paperId, items),
      onSpeakWord: word => safeUi(() => this.plugin.speak(word)),
      onToggleAnswers: exp => {
        this.paperAnswersExpanded = exp;
        this.notify();
      },
      onLookupSelection: (term, contextSentence, rect, audioClip) => {
        this.plugin.showSelectionPillForProse?.(term, contextSentence, rect, audioClip, this.activeExamContextLabel());
      },
      onGradeExamWriting: (paperId, kind, draftText, promptText, referenceText) =>
        void this.gradeExamWriting(paperId, kind, draftText, promptText, referenceText),
      onQuickCollectExamPhrase: (phrase, meaningZh, contextSentence) => safeUi(async () => {
        const entry = entryFields({
          term: phrase,
          translation: meaningZh || '四六级高分表达',
          context: contextSentence || '',
          examSourceLabel: this.activeExamContextLabel(),
        });
        try {
          await this.plugin.addCard(entry, '');
          new Notice(`已将高分短语「${phrase}」加入生词本`);
        } catch {
          new Notice(`「${phrase}」已在生词本中`);
        }
      }),
    };
  }

  listeningProps(inWideLeaf = false) {
    const catalog = this.activeCatalog();
    const paper = findExamPaper(this.activePaperId) || catalog[0];
    const levelCatalog = examCatalogFor(examLevelOf(paper));
    const rawDoc = this.docCache.get(paper.id);
    const ansMap = rawDoc ? this.userAnswers(paper.id) : null;
    const groups = rawDoc
      ? rawDoc.listening.groups.map(grp => ({
          ...grp,
          questions: grp.questions.map(q => ({ ...q, selectedKey: ansMap.get(q.number) })),
        }))
      : [];
    const doc = rawDoc;
    const offlineAudio = this.hasOfflineAudio(paper);
    const savedTranscript = this.hasSavedTranscript(paper);

    // 同考次共用听力原文检测
    let sharedTranscriptInfo = null;
    if (!savedTranscript) {
      const siblingWithTranscript = levelCatalog.find(
        other => other.sessionId === paper.sessionId && other.id !== paper.id && this.hasSavedTranscript(other)
      );
      if (siblingWithTranscript) {
        sharedTranscriptInfo = {
          sourcePaperTitle: siblingWithTranscript.title,
          notePath: this.transcriptPathFor(siblingWithTranscript),
        };
      }
    }

    const hasWideLeaf = Boolean(this.plugin.app?.workspace?.getLeavesOfType?.(CET6_WIDE_VIEW)?.length);
    const hasSidebarLeaf = Boolean(this.plugin.app?.workspace?.getLeavesOfType?.(VIEW)?.length);
    const isWideOpen = Boolean(inWideLeaf || hasWideLeaf);
    const companionRole = isWideOpen
      ? (inWideLeaf ? (hasSidebarLeaf ? 'questions-only' : 'full') : 'transcript-only')
      : 'full';
    return {
      examLevel: this.examLevel,
      paperId: paper.id,
      paperTitle: paper.title,
      isWideOpen,
      autoWideExam: this.isAutoWideExamEnabled(),
      companionRole,
      notePath: this.savedFiles.get(paper.id)?.path,
      availablePapers: levelCatalog.map(item => ({
        id: item.id,
        title: item.title,
        session: item.session,
        imported: this.savedFiles.has(item.id),
        hasAudio: true,
      })),
      loadingPaper: this.loadingListeningPaper,
      loadError: this.listeningLoadError || undefined,
      activeSection: this.listeningSection,
      activeGroupId: this.listeningGroupId,
      groups,
      selfCheck: this.selfCheckState(paper.id),
      transcriptMode: this.transcriptMode,
      hideChineseInBilingual: this.hideChineseInBilingual,
      followHighlight: this.followHighlight,
      highlightOffsetMs: typeof this.plugin.settings?.listeningHighlightOffsetMs === 'number'
        ? this.plugin.settings.listeningHighlightOffsetMs
        : 280,
      loopSentenceId: this.loopSentence?.id ?? null,
      audioAlignmentStatus: this.audioAlignmentState.get(paper.id) || 'idle',
      narrowPane: this.narrowPane,
      audioState: this.audioError
        ? 'audio_error'
        : doc && !doc.audioUrl && !offlineAudio
        ? 'no_audio'
        : 'ready',
      audioErrorDetail: this.audioError || undefined,
      audioStalled: this.audioStalled,
      sourceAudioUrl: doc?.audioUrl,
      transcriptDownloadStatus: this.transcriptSaving
        ? 'saving'
        : savedTranscript
        ? 'saved'
        : 'idle',
      transcriptSavedPath: savedTranscript ? this.transcriptPathFor(paper) : undefined,
      sharedTranscriptInfo,
      audioDownloadStatus: this.audioDownloading
        ? 'downloading'
        : offlineAudio
        ? 'saved'
        : 'idle',
      audioDownloadPercent: this.audioDownloadPercent || undefined,
      audioSavedPath: offlineAudio ? this.audioPathFor(paper) : undefined,
      transcriptSourceLabel: savedTranscript
        ? '库内听力原文 Markdown'
        : '南京大学六级历年真题自测库',
      transcriptSourceUrl: paper.url,
      transcriptVerified: true,
      playing: this.audioPaperId === paper.id && this.audioPlaying,
      currentTimeSec: this.audioPaperId === paper.id ? this.audioCurrentTime : (this.activeClipRange(paper.id)?.startSec ?? 0),
      durationSec: this.audioPaperId === paper.id ? this.audioDuration : 1500,
      playbackRate: this.audioRate,
      shadowingGapRatio: this.shadowingGapRatio,
      shadowingPauseRemainingSec: this._shadowingAutoPaused && this.shadowingPauseUntil > Date.now()
        ? Number(((this.shadowingPauseUntil - Date.now()) / 1000).toFixed(1))
        : null,
      vocabHighlightWords: (this.plugin.cards || [])
        .map(c => clean(c.term || '', 48).toLowerCase())
        .filter(w => /^[a-z][a-z'-]{2,}$/u.test(w))
        .slice(0, 600),
      clipMode: this.clipMode,
      fullExamMode: this.fullListeningExamMode,
      fullExamFinished: this.fullListeningExamFinished,
      fullExamActiveGroupId: this.fullListeningActiveGroupId,
      loopSegmentId: this.loopSegmentId,
      activeSegmentId: this.activeSegmentId,
      activeSentenceId: this.activeSentenceId,
      highlightedQuestionBlockId: this.highlightedQuestionBlockId,
      mistakeByQuestion: this.mistakeMapForPaper(paper.id),
      questionTranslations: this.questionTranslationMap(),
      answersExpanded: this.listeningAnswersExpanded,
      _inWideLeaf: inWideLeaf,
    };
  }

  listeningCallbacks(inWideLeaf = false) {
    return {
      onSwitchExamLevel: level => void this.switchExamLevel(level),
      onBackToBank: () => {
        this.subView = 'bank';
        this.notify();
      },
      onSelectPaper: paperId => void this.openListeningSelfCheck(paperId),
      onRetryLoadPaper: paperId => {
        this.docCache.delete(paperId);
        void this.openListeningSelfCheck(paperId);
      },
      onOpenInWideWorkspace: paperId => safeUi(() => {
        const hasWide = Boolean(this.plugin.app.workspace.getLeavesOfType(CET6_WIDE_VIEW)?.length);
        if (inWideLeaf || hasWide) {
          return this.plugin.closeWideCet6Workspace();
        }
        if (this.transcriptMode === 'blind') {
          this.transcriptMode = 'bilingual';
        }
        return this.plugin.openWideCet6Workspace('listening', paperId);
      }),
      onToggleAutoWideExam: enabled => void this.setAutoWideExam(enabled),
      onOpenReader: paperId => void this.openPaperReader(paperId),
      onOpenLocalNote: path => safeUi(() => this.plugin.openSource(path)),
      onChangeSection: sec => {
        this.clearShadowingPause(true);
        this.listeningSection = sec;
        const doc = this.docCache.get(this.activePaperId);
        const first = doc?.listening.groups.find(g => g.section === sec);
        if (first) this.listeningGroupId = first.id;
        this._audioPlaySeq++;
        this.audioError = '';
        this.audioPlaying = false;
        try { this.audio?.pause(); } catch {}
        this.loopSegmentId = null;
        this.syncAudioToActiveGroup(false);
        this.notify();
      },
      onSelectGroup: groupId => {
        this.clearShadowingPause(true);
        this.listeningGroupId = groupId;
        this._audioPlaySeq++;
        this.audioError = '';
        this.audioPlaying = false;
        try { this.audio?.pause(); } catch {}
        this.loopSegmentId = null;
        this.syncAudioToActiveGroup(false);
        this.notify();
      },
      onToggleClipMode: mode => {
        this.clipMode = mode;
        if (mode === 'group') {
          const clip = this.activeClipRange();
          if (clip && (this.audioCurrentTime < clip.startSec || this.audioCurrentTime > clip.endSec)) {
            this.syncAudioToActiveGroup(false);
          }
        }
        this.notify();
      },
      onPlayGroupClip: groupId => {
        const doc = this.docCache.get(this.activePaperId);
        const grp = doc?.listening.groups.find(g => g.id === groupId);
        if (grp) {
          this.listeningSection = grp.section;
          this.listeningGroupId = grp.id;
        }
        this.syncAudioToActiveGroup(true);
        this.notify();
      },
      onStartFullListeningExam: options => void this.startFullListeningExam(this.activePaperId, options),
      onExitFullListeningExam: () => this.exitFullListeningExam(),
      onReviewGroupFromFullExam: groupId => this.exitFullListeningExam({ reviewGroupId: groupId }),
      onChangeTranscriptMode: mode => {
        this.transcriptMode = mode;
        this.notify();
      },
      onToggleHideChinese: hide => {
        this.hideChineseInBilingual = hide;
        this.notify();
      },
      onToggleFollowHighlight: enabled => {
        this.followHighlight = Boolean(enabled);
        if (this.followHighlight) {
          this.syncActiveSegmentToTime(this.audioCurrentTime);
          if (this.audioPlaying) this.startHighlightRaf();
        } else {
          this.stopHighlightRaf();
        }
        this.notify();
      },
      onAdjustHighlightOffset: nextMs => {
        const clamped = Math.max(-500, Math.min(800, Math.round(Number(nextMs) || 0)));
        this.plugin.settings.listeningHighlightOffsetMs = clamped;
        void this.plugin.commit?.(draft => {
          draft.settings.listeningHighlightOffsetMs = clamped;
        }, []).catch(() => {});
        if (this.followHighlight) {
          this.syncActiveSegmentToTime(this.audioCurrentTime);
        }
        this.notify();
      },
      onToggleLoopSentence: (segId, sentId, startSec, endSec) => {
        if (this.loopSentence?.id === sentId) {
          this.loopSentence = null;
          this.notify();
          return;
        }
        this.loopSegmentId = null;
        this.loopSentence = { id: sentId, segId, startSec, endSec };
        this.activeSegmentId = segId;
        this.activeSentenceId = sentId;
        this.seekAudio(startSec);
        if (this.audio?.paused) this.safePlayAudio(startSec);
        this.notify();
      },
      onChangeNarrowPane: pane => {
        this.narrowPane = pane;
        this.notify();
      },
      onTogglePlay: () => this.toggleAudioPlay(),
      onStepSkip: delta => this.seekAudio(this.audioCurrentTime + delta),
      onSeek: sec => this.seekAudio(sec),
      onChangeRate: rate => {
        this.audioRate = rate;
        if (this.audio) this.audio.playbackRate = rate;
        this.notify();
      },
      onChangeShadowingGap: ratio => {
        const valid = [0, 1, 1.2, 1.5].includes(Number(ratio)) ? Number(ratio) : 0;
        this.shadowingGapRatio = valid;
        if (valid === 0) this.clearShadowingPause(true);
        this.notify();
      },
      onSkipShadowingPause: () => this.skipShadowingPause(),
      onSelectSegment: (segId, autoPlay) => {
        this.selectSegment(segId, Boolean(autoPlay));
      },
      onSelectSentence: (segId, sentId, startSec) => {
        this.activeSegmentId = segId;
        this.activeSentenceId = sentId;
        if (typeof startSec === 'number') this.seekAudio(startSec);
        if (this.audio?.paused) this.toggleAudioPlay();
      },
      onReplaySegment: segId => {
        const doc = this.docCache.get(this.activePaperId);
        const grpMatch = doc?.listening.groups.find(g => g.id === segId);
        if (grpMatch && typeof grpMatch.startSec === 'number') {
          this.listeningSection = grpMatch.section;
          this.listeningGroupId = grpMatch.id;
          this.syncAudioToActiveGroup(true);
          this.notify();
          return;
        }
        const seg = doc?.listening.groups.flatMap(g => g.segments).find(s => s.id === segId);
        if (seg && typeof seg.startSec === 'number') this.seekAudio(seg.startSec);
        if (this.audio?.paused) this.toggleAudioPlay();
      },
      onToggleLoopSegment: segId => {
        this.loopSegmentId = this.loopSegmentId === segId ? null : segId;
        this.notify();
      },
      onDownloadTranscriptMarkdown: id => void this.downloadTranscriptMarkdown(id),
      onOpenSavedTranscriptNote: path => safeUi(() => this.plugin.openSource(path)),
      onDownloadAudioOffline: id => void this.downloadAudioOffline(id),
      onRemoveAudioOffline: id => void this.removeAudioOffline(id),
      onRetryLoadAudio: () => {
        const paper = findExamPaper(this.activePaperId);
        const doc = this.docCache.get(this.activePaperId);
        this.audioError = '';
        this.notify();
        if (paper && doc) {
          this.stopAudio();
          this.prepareAudioForPaper(paper, doc);
          this.toggleAudioPlay();
        }
      },
      onOpenSourceAudioLink: url => window.open(url, '_blank', 'noopener'),
      onSelectOption: (qNo, key) => {
        this.userAnswers(this.activePaperId).set(qNo, key);
        this.notify();
      },
      onSubmitGroupSelfCheck: groupId => {
        const state = this.selfCheckState(this.activePaperId);
        if (!state.checkedGroupIds.includes(groupId)) {
          state.checkedGroupIds = [...state.checkedGroupIds, groupId];
        }
        this.notify();
      },
      onResetGroupSelfCheck: groupId => {
        const state = this.selfCheckState(this.activePaperId);
        state.checkedGroupIds = state.checkedGroupIds.filter(id => id !== groupId);
        state.fullSubmitted = false;
        const doc = this.docCache.get(this.activePaperId);
        const grp = doc?.listening.groups.find(g => g.id === groupId);
        const ans = this.userAnswers(this.activePaperId);
        grp?.questions.forEach(q => ans.delete(q.number));
        this.notify();
      },
      onSubmitFullSelfCheck: () => {
        const state = this.selfCheckState(this.activePaperId);
        state.fullSubmitted = true;
        this.notify();
      },
      onResetFullSelfCheck: () => {
        this.selfCheckByPaper.set(this.activePaperId, { checkedGroupIds: [], fullSubmitted: false });
        const ans = this.userAnswers(this.activePaperId);
        for (let n = 1; n <= 25; n++) ans.delete(n);
        this.notify();
      },
      onAddWrongListeningToMistakes: questions => safeUi(async () => {
        for (const q of questions) {
          await this.addMistakeEntry({
            paperId: this.activePaperId,
            questionNumber: q.number,
            blockId: q.blockId,
            questionType: 'listening',
            stemPreview: q.stem || q.options.map(o => `${o.key}) ${o.text}`).join(' / '),
            myAnswer: q.selectedKey || '未作答',
            correctAnswer: q.answerKey,
          });
        }
        new Notice(`已将 ${questions.length} 道听力错题加入四六级错题本。`);
      }),
      onPasteTranscript: (paperId, rawText) => safeUi(() => this.savePastedTranscript(paperId, rawText)),
      onJumpToQuestion: (_, blockId) => {
        this.highlightedQuestionBlockId = blockId;
        this.narrowPane = 'questions';
        this.notify();
      },
      onJumpToSegment: segId => {
        this.activeSegmentId = segId;
        if (this.transcriptMode === 'blind') this.transcriptMode = 'en';
        this.narrowPane = 'en';
        this.notify();
      },
      onAddMistake: (q, type) => safeUi(async () => {
        await this.addMistakeEntry({
          paperId: this.activePaperId,
          questionNumber: q.number,
          blockId: q.blockId,
          questionType: type,
          stemPreview: q.stem || q.options.map(o => `${o.key}) ${o.text}`).join(' / '),
          myAnswer: q.selectedKey || '未作答',
          correctAnswer: q.answerKey,
        });
        new Notice(`第 ${q.number} 题已加入错题本。`);
      }),
      onToggleQuestionTranslation: q => void this.toggleQuestionTranslation(q),
      onToggleGroupTranslations: (questions, show) => void this.toggleGroupTranslations(questions, show),
      onViewMistakeRecord: ref => {
        this.highlightedMistakeBlockId = ref.mistakeBlockId;
        this.subView = 'mistakes';
        this.notify();
      },
      onToggleAnswers: exp => {
        this.listeningAnswersExpanded = exp;
        this.notify();
      },
      onLookupSelection: (term, contextSentence, rect, audioClip) => {
        this.plugin.showSelectionPillForProse?.(term, contextSentence, rect, audioClip, this.activeExamContextLabel());
      },
      onGradeExamWriting: (paperId, kind, draftText, promptText, referenceText) =>
        void this.gradeExamWriting(paperId, kind, draftText, promptText, referenceText),
      onQuickCollectExamPhrase: (phrase, meaningZh, contextSentence) => safeUi(async () => {
        const entry = entryFields({
          term: phrase,
          translation: meaningZh || '四六级高分表达',
          context: contextSentence || '',
          examSourceLabel: this.activeExamContextLabel(),
        });
        try {
          await this.plugin.addCard(entry, '');
          new Notice(`已将高分短语「${phrase}」加入生词本`);
        } catch {
          new Notice(`「${phrase}」已在生词本中`);
        }
      }),
    };
  }

  mistakesProps() {
    const list = this.mistakes().map(m => {
      if (Array.isArray(m.options) && m.options.length > 0) return m;
      const liveOpts = this.resolveQuestionOptionsFromCache(m.paperId, m.questionNumber);
      return liveOpts ? { ...m, options: liveOpts } : m;
    });
    const sessions = [...new Set(list.map(m => m.session).filter(Boolean))];
    return {
      indexNotePath: this.paths().mistakeIndexNote,
      items: list,
      sessionFilter: this.mistakeSessionFilter,
      typeFilter: this.mistakeTypeFilter,
      statusFilter: this.mistakeStatusFilter,
      availableSessions: sessions,
      highlightedMistakeBlockId: this.highlightedMistakeBlockId,
    };
  }

  mistakesCallbacks() {
    const MISTAKE_RETEST_DAYS = [1, 4, 12];
    return {
      onBackToBank: () => {
        this.subView = 'bank';
        this.notify();
      },
      onOpenMistakeIndexNote: () => safeUi(async () => {
        await this.saveMistakeIndex();
        await this.plugin.openSource(this.paths().mistakeIndexNote);
      }),
      onSessionFilterChange: s => {
        this.mistakeSessionFilter = s;
        this.notify();
      },
      onTypeFilterChange: t => {
        this.mistakeTypeFilter = t;
        this.notify();
      },
      onStatusFilterChange: st => {
        this.mistakeStatusFilter = st;
        this.notify();
      },
      onJumpToOriginalQuestion: item => safeUi(() => this.jumpToOriginalQuestion(item)),
      onPlayQuestionAudio: item => safeUi(async () => {
        if (!item?.paperId) return;
        const doc = await this.ensurePaperLoaded(item.paperId);
        const grp = doc?.listening?.groups?.find(g =>
          g.questions?.some(q => q.number === item.questionNumber)
        );
        if (!grp) {
          new Notice('暂未找到该错题对应的听力音频片段。');
          return;
        }
        this.activePaperId = item.paperId;
        this.listeningSection = grp.section;
        this.listeningGroupId = grp.id;
        this.syncAudioToActiveGroup(true);
      }),
      onToggleMistakeStatus: (id, nextStatus) => safeUi(async () => {
        await this.plugin.commit(draft => {
          const target = (draft.mistakes || []).find(m => m.id === id);
          if (target) {
            target.status = nextStatus;
            if (nextStatus === 'reviewing') {
              target.retestStep = 0;
              target.retestStreak = 0;
              target.retestDue = addLocalDays(Date.now(), 1);
            }
          }
        }, ['exams']);
        await this.saveMistakeIndex();
      }),
      onUpdateMistakeNote: (id, note) => safeUi(async () => {
        await this.plugin.commit(draft => {
          const target = (draft.mistakes || []).find(m => m.id === id);
          if (target) target.note = clean(note, 1000);
        }, ['exams']);
        await this.saveMistakeIndex();
      }),
      onToggleCauseTag: (id, tag) => safeUi(async () => {
        const cleanTag = clean(tag, 32);
        if (!cleanTag) return;
        await this.plugin.commit(draft => {
          const target = (draft.mistakes || []).find(m => m.id === id);
          if (!target) return;
          const prev = Array.isArray(target.causeTags) ? target.causeTags : [];
          target.causeTags = prev.includes(cleanTag)
            ? prev.filter(t => t !== cleanTag)
            : [...prev, cleanTag].slice(0, 6);
        }, ['exams']);
        await this.saveMistakeIndex();
      }),
      onRecordMistakeRetest: (id, correct, pickedKey) => safeUi(async () => {
        const now = Date.now();
        let promoted = false;
        let nextDays = 1;
        await this.plugin.commit(draft => {
          const target = (draft.mistakes || []).find(m => m.id === id);
          if (!target) return;
          target.lastRetestAt = now;
          if (correct) {
            const nextStreak = (Number(target.retestStreak) || 0) + 1;
            const nextStep = Math.min(MISTAKE_RETEST_DAYS.length - 1, (Number(target.retestStep) || 0) + 1);
            nextDays = MISTAKE_RETEST_DAYS[nextStep];
            target.retestStreak = nextStreak;
            target.retestStep = nextStep;
            target.retestDue = addLocalDays(now, nextDays);
            if (nextStreak >= 2) {
              target.status = 'mastered';
              promoted = true;
            }
          } else {
            target.myAnswer = clean(pickedKey || target.myAnswer, 12) || target.myAnswer;
            target.retestStreak = 0;
            target.retestStep = 0;
            nextDays = MISTAKE_RETEST_DAYS[0];
            target.retestDue = addLocalDays(now, nextDays);
            target.status = 'reviewing';
          }
        }, ['exams']);
        await this.saveMistakeIndex();
        if (promoted) {
          new Notice('连续 2 次间隔重测答对，该题已自动晋升「已掌握」！', 3200);
        }
      }),
      onRemoveMistake: id => safeUi(async () => {
        await this.plugin.commit(draft => {
          draft.mistakes = (draft.mistakes || []).filter(m => m.id !== id);
        }, ['exams']);
        await this.saveMistakeIndex();
      }),
    };
  }
}

class CiyuCet6WorkspaceView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return CET6_WIDE_VIEW; }
  getDisplayText() { return '词屿 · 四六级听力自查与真题'; }
  getIcon() { return 'headphones'; }

  getState() {
    const ctrl = this.plugin?.cet6Controller;
    return {
      subView: ctrl?.subView || 'bank',
      activePaperId: ctrl?.activePaperId || '202606-1',
      listeningSection: ctrl?.listeningSection || 'A',
      listeningGroupId: ctrl?.listeningGroupId || '',
    };
  }

  async setState(state, result) {
    const ctrl = this.plugin?.cet6Controller;
    if (ctrl && state && typeof state === 'object') {
      if (['bank', 'index', 'paper', 'listening', 'mistakes'].includes(state.subView)) {
        ctrl.subView = state.subView;
        if (state.subView === 'index' || state.subView === 'paper') {
          ctrl.workspaceMode = state.subView;
        }
      }
      if (state.examLevel === 'cet4' || state.examLevel === 'cet6') {
        ctrl.examLevel = state.examLevel;
      }
      if (typeof state.activePaperId === 'string' && ALL_EXAM_CATALOG.some(p => p.id === state.activePaperId)) {
        ctrl.activePaperId = state.activePaperId;
        ctrl.examLevel = examLevelOf(state.activePaperId);
      }
      if (['A', 'B', 'C'].includes(state.listeningSection)) {
        ctrl.listeningSection = state.listeningSection;
      }
      if (typeof state.listeningGroupId === 'string') {
        ctrl.listeningGroupId = state.listeningGroupId;
      }
      if (ctrl.subView === 'listening' || ctrl.subView === 'paper') {
        void ctrl.ensurePaperLoaded(ctrl.activePaperId);
      }
      ctrl.notify();
    }
    if (super.setState) await super.setState(state, result);
  }

  async onOpen() {
    this.contentEl.addClass('ciyu-view-host');
    this.shell = this.contentEl.createDiv({ cls: 'ciyu-ui ciyu-wide-study-shell' });
    this.detachProMotion = CiyuUI.attachAdaptiveProMotion?.(this.shell, () => {
      if (this.shell) CiyuUI.applyGlassPreferences(this.shell, appearance(this.plugin.settings));
    });
    this.header = this.shell.createDiv({ cls: 'ciyu-wide-study-header' });
    this.body = this.shell.createDiv({ cls: 'ciyu-wide-study-body' });
    await this.plugin.cet6Controller.syncVaultFiles();
    if (this.plugin.cet6Controller.subView === 'listening' || this.plugin.cet6Controller.subView === 'paper') {
      void this.plugin.cet6Controller.ensurePaperLoaded(this.plugin.cet6Controller.activePaperId);
    }
    this.render();
  }

  async onClose() {
    this._wideLensHandle?.destroy?.();
    this._wideLensHandle = null;
    this._wideTitleEl = null;
    this._wideNavHost = null;
    this._wideNavBtns = null;
    this.detachProMotion?.();
    this.detachProMotion = null;
    this.destroyHandles();
    setTimeout(() => {
      this.plugin.cet6Controller?.notify();
      this.plugin.refresh?.(['exams']);
    }, 50);
  }

  destroyHandles() {
    this._wideLensHandle?.destroy?.();
    this._wideLensHandle = null;
    this._wideTitleEl = null;
    this._wideNavHost = null;
    this._wideNavBtns = null;
    this.bankHandle?.destroy();
    this.workspaceHandle?.destroy();
    this.listeningHandle?.destroy();
    this.mistakesHandle?.destroy();
    this.bankHandle = null;
    this.workspaceHandle = null;
    this.listeningHandle = null;
    this.mistakesHandle = null;
    this._lastHeaderSig = '';
    this._lastAppearanceSig = '';
  }

  render() {
    if (!this.shell) return;
    const ctrl = this.plugin.cet6Controller;
    const appPrefs = appearance(this.plugin.settings);
    const appSig = JSON.stringify(appPrefs);
    if (this._lastAppearanceSig !== appSig) {
      this._lastAppearanceSig = appSig;
      CiyuUI.applyProMotionToRoot?.(this.shell);
      CiyuUI.applyGlassPreferences(this.shell, appPrefs);
    }

    const mistakeCount = ctrl.mistakes().length;
    const examLevel = ctrl.examLevel === 'cet4' ? '四级' : '六级';
    const tabs = [
      ['bank', '选卷'],
      ['paper', '原卷'],
      ['listening', '听力'],
      ['mistakes', mistakeCount ? `错题 ${mistakeCount}` : '错题'],
    ];
    const effectiveSubView = ctrl.subView === 'index' ? 'bank' : ctrl.subView;
    let activeIdx = tabs.findIndex(([id]) => effectiveSubView === id);
    if (activeIdx < 0) activeIdx = 0;

    const headerSig = `${effectiveSubView}::${mistakeCount}::${examLevel}`;
    if (!this._wideNavHost || !this._wideNavHost.isConnected) {
      this._lastHeaderSig = headerSig;
      this._wideLensHandle?.destroy?.();
      this._wideLensHandle = null;
      this.header.empty();

      const titleWrap = this.header.createDiv({ cls: 'ciyu-wide-title-group' });
      this._wideTitleEl = titleWrap.createEl('h1', {
        cls: 'ciyu-wide-large-title',
        text: `${examLevel}真题`,
      });

      const navHost = this.header.createDiv({
        cls: 'ciyu-wide-seg-nav ciyu-liquid-seg-host',
        attr: { role: 'tablist' },
      });
      const navBtns = [];
      tabs.forEach(([id, label], idx) => {
        const isActive = idx === activeIdx;
        const btn = navHost.createEl('button', {
          cls: isActive ? 'ciyu-wide-seg-btn ciyu-wide-seg-btn--active' : 'ciyu-wide-seg-btn',
          text: label,
          attr: { type: 'button', role: 'tab', 'aria-selected': String(isActive) },
        });
        navBtns.push(btn);
      });
      this._wideNavHost = navHost;
      this._wideNavBtns = navBtns;
      if (typeof CiyuUI !== 'undefined' && CiyuUI?.attachLiquidLens) {
        this._wideLensHandle = CiyuUI.attachLiquidLens({
          container: navHost,
          buttons: navBtns,
          activeIndex: activeIdx,
          cacheKey: 'cet6-wide-subnav',
          onSelect: (idx) => {
            const picked = tabs[idx]?.[0];
            if (!picked || picked === ctrl.subView) return;
            ctrl.subView = picked;
            if (picked === 'index') ctrl.workspaceMode = 'index';
            if (picked === 'paper') {
              ctrl.workspaceMode = 'paper';
              void ctrl.ensurePaperLoaded(ctrl.activePaperId);
            }
            if (picked === 'listening') void ctrl.ensurePaperLoaded(ctrl.activePaperId);
            ctrl.notify();
          },
        });
      }
    } else if (this._lastHeaderSig !== headerSig) {
      this._lastHeaderSig = headerSig;
      if (this._wideTitleEl) this._wideTitleEl.textContent = `${examLevel}真题`;
      let labelsChanged = false;
      (this._wideNavBtns || []).forEach((btn, idx) => {
        const nextLabel = tabs[idx]?.[1] || '';
        if (btn.textContent !== nextLabel) {
          btn.textContent = nextLabel;
          labelsChanged = true;
        }
        const isActive = idx === activeIdx;
        btn.classList.toggle('ciyu-wide-seg-btn--active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });
      if (labelsChanged) {
        this._wideLensHandle?.syncLabels?.();
      }
      this._wideLensHandle?.setActive?.(activeIdx);
    }

    const activeView = effectiveSubView;
    if (activeView === 'bank') {
      if (!this.bankHandle) {
        this.bankHandle = CiyuUI.createExamBankView(ctrl.examBankProps(), ctrl.examBankCallbacks());
        this.body.appendChild(this.bankHandle.element);
      } else {
        this.bankHandle.update(ctrl.examBankProps());
      }
    } else if (activeView === 'paper') {
      if (!this.workspaceHandle) {
        this.workspaceHandle = CiyuUI.createExamWorkspaceView(ctrl.examWorkspaceProps(true), ctrl.examWorkspaceCallbacks(true));
        this.body.appendChild(this.workspaceHandle.element);
      } else {
        this.workspaceHandle.update(ctrl.examWorkspaceProps(true));
      }
    } else if (activeView === 'listening') {
      if (!this.listeningHandle) {
        this.listeningHandle = CiyuUI.createListeningIntensiveView(ctrl.listeningProps(true), ctrl.listeningCallbacks(true));
        this.body.appendChild(this.listeningHandle.element);
      } else {
        this.listeningHandle.update(ctrl.listeningProps(true));
      }
    } else if (activeView === 'mistakes') {
      if (!this.mistakesHandle) {
        this.mistakesHandle = CiyuUI.createMistakeBookView(ctrl.mistakesProps(), ctrl.mistakesCallbacks());
        this.body.appendChild(this.mistakesHandle.element);
      } else {
        this.mistakesHandle.update(ctrl.mistakesProps());
      }
    }

    if (this.bankHandle) this.bankHandle.element.hidden = activeView !== 'bank';
    if (this.workspaceHandle) this.workspaceHandle.element.hidden = activeView !== 'paper';
    if (this.listeningHandle) this.listeningHandle.element.hidden = activeView !== 'listening';
    if (this.mistakesHandle) this.mistakesHandle.element.hidden = activeView !== 'mistakes';
  }
}
