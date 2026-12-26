/**
 * 词屿四六级真题与精听 UI Props / Callbacks 与交互动作桥接层
 * 由 scripts/build.cjs 紧随 cet6-catalog.js 拼接加载，由 Cet6StudyController 同名薄转发方法调用。
 */
const CET6_PROPS_METHODS = {
  /**
   * @param {import('./ciyu-ui/types').ExamModalTab} [activeTab]
   * @this {Cet6StudyController}
   */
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
    CiyuUI.applyGlassPreferences(this.modalHandle.element, appearance(this.plugin.settings, this.plugin));
  },

  /**
   * @returns {import('./ciyu-ui/types').ExamModalProps}
   * @this {Cet6StudyController}
   */
  buildExamModalProps() {
    /** @type {NonNullable<typeof this.modalState>} */
    const fallbackState = {
      open: false,
      activeTab: 'batch_download',
      targetFolder: '词屿',
      folderError: '',
      busy: false,
      progressStatus: undefined,
      progressLabel: '',
      progressPercent: undefined,
      failedPapers: [],
      directUrl: '',
      directUrlError: '',
      selectedLocalFiles: [],
      importError: '',
    };
    const s = this.modalState || fallbackState;
    const officialPath = '词屿/六级题库/文字版/' + CET6_SAMPLE.basename + '.md';
    return {
      open: Boolean(s.open),
      activeTab: s.activeTab,
      vaultName: this.plugin.app.vault.getName?.() || '当前库',
      targetFolder: s.targetFolder,
      folderError: s.folderError || undefined,
      sessions: this.sessionsProps(),
      selectedPaperIds: this.selectedPaperIds,
      busy: Boolean(s.busy),
      progressStatus: s.progressStatus,
      progressLabel: s.progressLabel || undefined,
      progressPercent: s.progressPercent,
      failedPapers: s.failedPapers || [],
      officialSample: {
        installed: this.plugin.app.vault.getAbstractFileByPath(officialPath) instanceof TFile,
        ocrSupported: detectPlatform().isMacDesktop,
      },
      directUrl: s.directUrl || '',
      directUrlError: s.directUrlError || undefined,
      selectedLocalFiles: s.selectedLocalFiles || [],
      importError: s.importError || undefined,
    };
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
          imported.push(await /** @type {any} */ (importExam)(this.plugin, targetFolder, input, progress));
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
    const sessions = this.sessionsProps();
    const activeEntry = activePaper
      ? sessions.flatMap(s => s.papers).find(x => x.id === activePaper.id)
      : null;
    let lastPractice = null;
    if (activePaper && activeEntry?.status === 'downloaded') {
      const ansMap = this.userAnswersByPaper.get(activePaper.id);
      const answeredCount = ansMap ? ansMap.size : 0;
      const isListen = this.subView === 'listening' || this.activePaperSection === 'listening';
      const secNames = {
        writing: '写作',
        listening: '精听 Section ' + (this.listeningSection || 'A'),
        banked_cloze: '选词填空',
        matching: '段落匹配',
        careful_reading: '仔细阅读',
        translation: '翻译',
      };
      lastPractice = {
        paperId: activePaper.id,
        paperTitle: activePaper.title,
        mode: isListen ? 'listening' : 'paper',
        sectionLabel: isListen
          ? `精听 Section ${this.listeningSection || 'A'}`
          : secNames[this.activePaperSection] || '原卷练习',
        answeredCount,
        totalCount: isListen ? 25 : 55,
      };
    }
    return {
      mode: this.workspaceMode,
      examLevel: level,
      lastPractice,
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
      sessions,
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
  writingGradeMap() {
    this.writingGrades ??= new Map();
    const out = {};
    for (const [k, v] of this.writingGrades.entries()) out[k] = v;
    return out;
  },

  /** @this {Cet6StudyController} */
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
        markVocab(/** @type {any} */ (gradeExamWritingOffline)({ kind, draftText: cleanDraft, promptText, referenceText }))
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
      const graded = await /** @type {any} */ (gradeExamWritingWithModel)(
        settings,
        { kind, draftText: cleanDraft, promptText, referenceText },
        this.plugin.lifecycle?.signal
      );
      this.writingGrades.set(key, markVocab(graded));
    } catch {
      // 模型未启动或异常时自动降级到 0ms 离线诊断，保证随时可用
      this.writingGrades.set(
        key,
        markVocab(/** @type {any} */ (gradeExamWritingOffline)({ kind, draftText: cleanDraft, promptText, referenceText }))
      );
    }
    this.notify();
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
  questionTranslationMap() {
    const out = {};
    for (const [blockId, entry] of this.questionTranslations.entries()) {
      out[blockId] = { ...entry, optionsZh: entry.optionsZh ? { ...entry.optionsZh } : undefined };
    }
    return out;
  },

  /** @this {Cet6StudyController} */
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
      const translated = await translateQuestionWithModel(this.plugin.settings, question, this.plugin.lifecycle?.signal);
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
        const targetPaperId = this.activePaperId;
        const ans = this.userAnswers(targetPaperId);
        if (key) ans.set(qNo, key);
        else ans.delete(qNo);
        if (key && qNo >= 26 && qNo <= 35) {
          const doc = this.docCache.get(targetPaperId);
          const bankedQs = doc?.bankedCloze?.questions || [];
          const nextBlank =
            bankedQs.find(q => q.number > qNo && !ans.get(q.number))
            || bankedQs.find(q => q.number !== qNo && !ans.get(q.number));
          if (nextBlank) {
            this.activeBankedNo = nextBlank.number;
          }
        }
        this.markExamProgressTouched(targetPaperId);
        this.saveExamProgressDebounced();
        this.notify();
      },
      onToggleUncertainQuestion: qNo => {
        this.toggleUncertainQuestion(this.activePaperId, qNo);
      },
      onSubmitGrading: () => {
        const targetPaperId = this.activePaperId;
        this.recordPaperScoreAttempt(targetPaperId);
        this.gradedPapers.add(targetPaperId);
        this.markExamProgressTouched(targetPaperId);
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
        const targetPaperId = this.activePaperId;
        let set = this.checkedReadingSections.get(targetPaperId);
        if (this.gradedPapers.has(targetPaperId)) {
          // 整卷判分后仅重做某一阅读模块时，保留其余阅读模块的判分高亮，避免误清其他模块状态
          if (!set) {
            set = new Set();
            this.checkedReadingSections.set(targetPaperId, set);
          }
          for (const other of ['banked', 'matching', 'careful']) {
            if (other !== section) set.add(other);
          }
          this.gradedPapers.delete(targetPaperId);
        }
        set?.delete(section);
        const ans = this.userAnswers(targetPaperId);
        const doc = this.docCache.get(targetPaperId);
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
        this.markExamProgressTouched(targetPaperId);
        this.saveExamProgressDebounced();
        this.notify();
      },
      onAddSectionWrongToMistakes: section => safeUi(async () => {
        const targetPaperId = this.activePaperId;
        const doc = this.decoratedPaperDoc(targetPaperId);
        if (!doc) return;
        const collect = [];
        if (section === 'banked') {
          doc.bankedCloze.questions.forEach(q => {
            if (q.answerKey && q.selectedKey !== q.answerKey) {
              collect.push({ q, type: 'banked_cloze', stem: `选词填空 〔${q.number}〕`, answer: `${q.answerKey} (${q.answerWord})` });
            }
          });
        } else if (section === 'matching') {
          doc.matching.questions.forEach(q => {
            if (q.answerKey && q.selectedKey !== q.answerKey) {
              collect.push({ q, type: 'matching', stem: q.statement, answer: q.answerKey });
            }
          });
        } else if (section === 'careful') {
          doc.carefulReading.passages.forEach(p => p.questions.forEach(q => {
            if (q.answerKey && q.selectedKey !== q.answerKey) {
              collect.push({ q, type: 'careful_reading', stem: q.stem, options: q.options, answer: q.answerKey });
            }
          }));
        }
        await this.addMistakeEntriesBatch(collect.map(item => ({
          paperId: targetPaperId,
          questionNumber: item.q.number,
          blockId: item.q.blockId,
          questionType: item.type,
          stemPreview: item.stem,
          options: item.options,
          myAnswer: item.q.selectedKey || '未作答',
          correctAnswer: item.answer,
        })));
        new Notice(collect.length ? `已将该题型 ${collect.length} 道错题收入错题本。` : '本题型全部答对，没有错题！');
      }),
      onAddAllWrongToMistakes: () => safeUi(async () => {
        const targetPaperId = this.activePaperId;
        const doc = this.decoratedPaperDoc(targetPaperId);
        if (!doc) return;
        const collect = [];
        doc.listening.groups.forEach(g => g.questions.forEach(q => {
          if (q.answerKey && q.selectedKey !== q.answerKey) collect.push({ q, type: 'listening', stem: q.stem, options: q.options });
        }));
        doc.bankedCloze.questions.forEach(q => {
          if (q.answerKey && q.selectedKey !== q.answerKey) collect.push({ q, type: 'banked_cloze', stem: `选词填空 〔${q.number}〕` });
        });
        doc.matching.questions.forEach(q => {
          if (q.answerKey && q.selectedKey !== q.answerKey) collect.push({ q, type: 'matching', stem: q.statement });
        });
        doc.carefulReading.passages.forEach(p => p.questions.forEach(q => {
          if (q.answerKey && q.selectedKey !== q.answerKey) collect.push({ q, type: 'careful_reading', stem: q.stem, options: q.options });
        }));
        await this.addMistakeEntriesBatch(collect.map(item => ({
          paperId: targetPaperId,
          questionNumber: item.q.number,
          blockId: item.q.blockId,
          questionType: item.type,
          stemPreview: item.stem,
          options: item.options,
          myAnswer: item.q.selectedKey || '未作答',
          correctAnswer: item.q.answerKey,
        })));
        new Notice(`已将 ${collect.length} 道错题加入四六级错题本。`);
      }),
      onAddLuckyGuessesToMistakes: () => safeUi(async () => {
        const targetPaperId = this.activePaperId;
        const doc = this.decoratedPaperDoc(targetPaperId);
        if (!doc) return;
        const uncertain = this.uncertainQuestions(targetPaperId);
        const collect = [];
        const check = (q, type, stem, options) => {
          if (q.answerKey && uncertain.has(q.number) && q.selectedKey && q.selectedKey === q.answerKey) {
            collect.push({ q, type, stem, options });
          }
        };
        doc.listening.groups.forEach(g => g.questions.forEach(q => check(q, 'listening', q.stem, q.options)));
        doc.bankedCloze.questions.forEach(q => check(q, 'banked_cloze', `选词填空 〔${q.number}〕`));
        doc.matching.questions.forEach(q => check(q, 'matching', q.statement));
        doc.carefulReading.passages.forEach(p => p.questions.forEach(q => check(q, 'careful_reading', q.stem, q.options)));
        await this.addMistakeEntriesBatch(collect.map(item => ({
          paperId: targetPaperId,
          questionNumber: item.q.number,
          blockId: item.q.blockId,
          questionType: item.type,
          stemPreview: item.stem,
          options: item.options,
          myAnswer: item.q.selectedKey,
          correctAnswer: item.q.answerKey,
          confidenceMismatch: 'low_conf_lucky',
        })));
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
  },

  /** @this {Cet6StudyController} */
  async saveSoundCard(payload) {
    const sentenceEn = clean(String(payload?.sentenceEn || ''), 400);
    const translationZh = clean(String(payload?.translationZh || ''), 600) || '（听力原声句）';
    const audioClip = normalizeAudioClip({
      paperId: payload?.paperId,
      paperTitle: payload?.paperTitle,
      startSec: payload?.startSec,
      endSec: payload?.endSec,
      sentenceEn,
    });
    if (!sentenceEn || !audioClip) {
      throw new Error('当前句子缺少可定位的原声起止时间戳，无法创建原声声音卡。');
    }
    const soundMeta = normalizeSoundCardMeta({
      enabled: true,
      sentenceId: payload?.sentenceId,
      misheard: payload?.misheard,
      causes: payload?.causes,
      phoneticTips: payload?.phoneticTips,
    });
    const entry = entryFields({
      term: sentenceEn,
      translation: translationZh,
      context: sentenceEn,
      audioClip,
      examSourceLabel: clean(String(payload?.paperTitle || ''), 80),
      soundCard: soundMeta,
    });
    let created = false;
    let cardId = '';
    await this.plugin.commit(draft => {
      const now = Date.now();
      const clipKey = `${audioClip.paperId}:${audioClip.startSec}:${audioClip.endSec}`;
      const sentId = soundMeta?.sentenceId || '';
      const dupKey = duplicateKey(entry);
      const existing = draft.cards.find(c => {
        if (c.soundCard && sentId && c.soundCard.sentenceId === sentId && c.audioClip?.paperId === audioClip.paperId) return true;
        if (c.soundCard && c.audioClip && `${c.audioClip.paperId}:${c.audioClip.startSec}:${c.audioClip.endSec}` === clipKey) return true;
        return duplicateKey(c) === dupKey;
      });
      if (existing) {
        const mergedMeta = normalizeSoundCardMeta({
          enabled: true,
          sentenceId: sentId || existing.soundCard?.sentenceId,
          misheard: payload?.misheard !== undefined ? payload.misheard : existing.soundCard?.misheard,
          causes: payload?.causes !== undefined ? payload.causes : existing.soundCard?.causes,
          phoneticTips: (soundMeta?.phoneticTips?.length ? soundMeta.phoneticTips : existing.soundCard?.phoneticTips) || [],
        });
        existing.audioClip = audioClip;
        existing.soundCard = mergedMeta || undefined;
        if (translationZh && translationZh !== '（听力原声句）') existing.translation = translationZh;
        if (entry.examSourceLabel) existing.examSourceLabel = entry.examSourceLabel;
        existing.updated = now;
        cardId = existing.id;
        created = false;
        return;
      }
      cardId = randomUUID();
      draft.cards.push({
        ...entry,
        id: cardId,
        source: clean(String(payload?.paperTitle || ''), 120),
        created: now,
        updated: now,
        due: now,
        step: -1,
        reviews: [],
      });
      created = true;
    }, ['review', 'vocabulary', 'exams']);
    return { created, cardId };
  },

  /** @this {Cet6StudyController} */
  soundCardMapForPaper(paperId) {
    /** @type {Record<string, import('./ciyu-ui/types').SoundCardMeta>} */
    const out = {};
    for (const card of this.plugin.cards || []) {
      if (!card?.soundCard || !card.audioClip || card.audioClip.paperId !== paperId) continue;
      const sid = card.soundCard.sentenceId || `${card.audioClip.startSec}:${card.audioClip.endSec}`;
      out[sid] = card.soundCard;
    }
    return out;
  },

  /** @this {Cet6StudyController} */
  phoneticBreakdownMapForPaper(paperId) {
    /** @type {Record<string, import('./ciyu-ui/types').SentencePhoneticBreakdownState>} */
    const out = {};
    const prefix = `${paperId}::`;
    for (const [k, v] of (this.phoneticBreakdowns || new Map()).entries()) {
      if (k.startsWith(prefix)) {
        out[k.slice(prefix.length)] = v;
      }
    }
    return out;
  },

  /** @this {Cet6StudyController} */
  async analyzeSentencePhonetics(sentenceId, sentenceEn) {
    const paperId = this.activePaperId;
    const cleanId = clean(String(sentenceId || ''), 96);
    const cleanText = clean(String(sentenceEn || ''), 500);
    if (!paperId || !cleanId || !cleanText) return;
    if (!this.phoneticBreakdowns) this.phoneticBreakdowns = new Map();
    const key = `${paperId}::${cleanId}`;
    const existing = this.phoneticBreakdowns.get(key);
    if (existing?.status === 'loading' || existing?.status === 'ready') return;

    this.phoneticBreakdowns.set(key, { status: 'loading', items: [] });
    this.notify();
    try {
      const res = await analyzeListeningPhoneticsWithModel(
        this.plugin.settings,
        cleanText,
        this.plugin.lifecycle?.signal
      );
      const items = Array.isArray(res?.items) ? res.items : [];
      this.phoneticBreakdowns.set(key, {
        status: 'ready',
        source: res?.source === 'ai' ? 'ai' : 'offline',
        items,
      });
      // 若该句此前已收为声音卡，自动将语音拆解补写进声音卡，次日复习直接可见
      if (items.length > 0) {
        const matched = (this.plugin.cards || []).find(
          c => c?.soundCard && c.audioClip?.paperId === paperId && c.soundCard.sentenceId === cleanId
        );
        if (matched && !(matched.soundCard?.phoneticTips?.length)) {
          void this.plugin.commit?.(draft => {
            const target = draft.cards.find(c => c.id === matched.id);
            if (target?.soundCard) {
              target.soundCard = normalizeSoundCardMeta({ ...target.soundCard, phoneticTips: items }) || target.soundCard;
              target.updated = Date.now();
            }
          }, ['review', 'vocabulary']).catch(() => {});
        }
      }
    } catch (err) {
      if (this.plugin.lifecycle?.signal?.aborted || err?.name === 'AbortError') {
        this.phoneticBreakdowns.delete(key);
        return;
      }
      const fallback = analyzeListeningPhoneticsOffline(cleanText);
      this.phoneticBreakdowns.set(key, fallback.length > 0
        ? { status: 'ready', source: 'offline', items: fallback }
        : { status: 'error', error: err?.message || '语音拆解暂时不可用' });
    }
    this.notify();
  },

  /** @this {Cet6StudyController} */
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
      savedSoundCardBySentence: this.soundCardMapForPaper(paper.id),
      phoneticBreakdowns: this.phoneticBreakdownMapForPaper(paper.id),
      answersExpanded: this.listeningAnswersExpanded,
      _inWideLeaf: inWideLeaf,
    };
  },

  /** @this {Cet6StudyController} */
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
        this.loopSentence = null;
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
        this.loopSentence = null;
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
        this.loopSegmentId = null;
        this.loopSentence = null;
        this.syncAudioToActiveGroup(true);
        this.notify();
      },
      onStartFullListeningExam: options => void this.startFullListeningExam(this.activePaperId, options),
      onExitFullListeningExam: () => this.exitFullListeningExam(),
      onReviewGroupFromFullExam: groupId => this.exitFullListeningExam({ reviewGroupId: groupId }),
      onChangeTranscriptMode: mode => {
        const pane = mode === 'blind' ? 'questions' : mode;
        if (this.transcriptMode === mode && this.narrowPane === pane) return;
        this.transcriptMode = mode;
        this.narrowPane = pane;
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
      onBatchSaveWords: async items => {
        if (!Array.isArray(items) || !items.length) return;
        let savedCount = 0;
        for (const it of items) {
          const word = String(it?.word || '').trim();
          if (!word) continue;
          try {
            await this.plugin.quickAddSelection?.({ term: word, context: it?.context || '', batchSilent: true });
            savedCount += 1;
          } catch (err) {
            ciyuDiagLog('listening:batchSaveWord', err);
          }
        }
        if (savedCount > 0) {
          new Notice(`已批量收入 ${savedCount} 个高频词到生词本`);
          this.notify();
        }
      },
      onToggleLoopSentence: (segId, sentId, startSec, endSec) => {
        if (this.loopSentence?.id === sentId) {
          this.loopSentence = null;
          this.notify();
          return;
        }
        this.loopSegmentId = null;
        this.loopSentence = {
          id: sentId,
          segId,
          startSec,
          endSec,
          paperId: this.activePaperId,
          groupId: this.listeningGroupId,
        };
        this.activeSegmentId = segId;
        this.activeSentenceId = sentId;
        this.seekAudio(startSec);
        if (this.audio?.paused) this.safePlayAudio(startSec);
        this.notify();
      },
      onChangeNarrowPane: pane => {
        this.narrowPane = pane;
        if (pane !== 'questions') this.transcriptMode = pane;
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
      onSaveSoundCard: async payload => {
        if (!payload) return;
        const cacheKey = `${payload.paperId || this.activePaperId}::${payload.sentenceId || ''}`;
        const cachedPhon = this.phoneticBreakdowns?.get(cacheKey);
        const tips = payload.phoneticTips?.length
          ? payload.phoneticTips
          : (cachedPhon?.status === 'ready' && cachedPhon.items?.length
            ? cachedPhon.items
            : analyzeListeningPhoneticsOffline(payload.sentenceEn || ''));
        const res = await this.saveSoundCard({ ...payload, phoneticTips: tips });
        new Notice(res?.created ? '已收入 FSRS 原声声音卡，明天复习可直接盲听回放' : '已更新该句原声声音卡记录');
        this.notify();
      },
      onAnalyzeSentencePhonetics: (sentenceId, sentenceEn) =>
        void this.analyzeSentencePhonetics(sentenceId, sentenceEn),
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
        this.loopSentence = null;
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
        const targetPaperId = this.activePaperId;
        const ans = this.userAnswers(targetPaperId);
        if (key) ans.set(qNo, key);
        else ans.delete(qNo);
        this.markExamProgressTouched(targetPaperId);
        this.saveExamProgressDebounced();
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
        const targetPaperId = this.activePaperId;
        const state = this.selfCheckState(targetPaperId);
        state.checkedGroupIds = state.checkedGroupIds.filter(id => id !== groupId);
        state.fullSubmitted = false;
        const doc = this.docCache.get(targetPaperId);
        const grp = doc?.listening.groups.find(g => g.id === groupId);
        const ans = this.userAnswers(targetPaperId);
        grp?.questions.forEach(q => ans.delete(q.number));
        this.markExamProgressTouched(targetPaperId);
        this.saveExamProgressDebounced();
        this.notify();
      },
      onSubmitFullSelfCheck: () => {
        const state = this.selfCheckState(this.activePaperId);
        state.fullSubmitted = true;
        this.notify();
      },
      onResetFullSelfCheck: () => {
        const targetPaperId = this.activePaperId;
        this.selfCheckByPaper.set(targetPaperId, { checkedGroupIds: [], fullSubmitted: false });
        const ans = this.userAnswers(targetPaperId);
        for (let n = 1; n <= 25; n++) ans.delete(n);
        this.markExamProgressTouched(targetPaperId);
        this.saveExamProgressDebounced();
        this.notify();
      },
      onAddWrongListeningToMistakes: questions => safeUi(async () => {
        const targetPaperId = this.activePaperId;
        const validQs = (questions || []).filter(q => q && q.answerKey);
        await this.addMistakeEntriesBatch(validQs.map(q => ({
          paperId: targetPaperId,
          questionNumber: q.number,
          blockId: q.blockId,
          questionType: 'listening',
          stemPreview: q.stem || q.options.map(o => `${o.key}) ${o.text}`).join(' / '),
          myAnswer: q.selectedKey || '未作答',
          correctAnswer: q.answerKey,
        })));
        new Notice(`已将 ${validQs.length} 道听力错题加入四六级错题本。`);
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
        this.narrowPane = this.transcriptMode;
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
              target.retestDue = addMistakeRetestDays(Date.now(), 1);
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
            target.retestDue = addMistakeRetestDays(now, nextDays);
            if (nextStreak >= 2) {
              target.status = 'mastered';
              promoted = true;
            }
          } else {
            target.myAnswer = clean(pickedKey || target.myAnswer, 12) || target.myAnswer;
            target.retestStreak = 0;
            target.retestStep = 0;
            nextDays = MISTAKE_RETEST_DAYS[0];
            target.retestDue = addMistakeRetestDays(now, nextDays);
            target.status = 'reviewing';
          }
        }, ['exams']);
        await this.saveMistakeIndex();
        if (promoted) {
          new Notice('连续 2 次间隔重测答对，该题已自动晋升「已掌握」！', 3200);
        }
      }),
      onRemoveMistake: id => safeUi(async () => {
        /** @type {any} */
        let snapshot = null;
        let snapshotIndex = -1;
        await this.plugin.commit(draft => {
          const list = Array.isArray(draft.mistakes) ? draft.mistakes : [];
          snapshotIndex = list.findIndex(m => m.id === id);
          if (snapshotIndex >= 0) {
            snapshot = structuredClone(list[snapshotIndex]);
            list.splice(snapshotIndex, 1);
          }
          draft.mistakes = list;
        }, ['exams']);
        await this.saveMistakeIndex().catch(err => ciyuDiagLog('cet6:saveMistakeIndexAfterRemove', err));
        if (snapshot) {
          const captured = structuredClone(snapshot);
          const restoreIdx = snapshotIndex;
          const label = `${captured.session || ''} 第 ${captured.questionNumber || ''} 题`.trim();
          new Notice(`已移除错题「${label}」`, {
            duration: 7000,
            action: {
              label: '撤销',
              onClick: () => safeUi(async () => {
                let restored = false;
                await this.plugin.commit(draft => {
                  const list = Array.isArray(draft.mistakes) ? draft.mistakes : [];
                  if (list.some(m => m.id === captured.id)) return;
                  if (restoreIdx >= 0 && restoreIdx <= list.length) {
                    list.splice(restoreIdx, 0, structuredClone(captured));
                  } else {
                    list.push(structuredClone(captured));
                  }
                  draft.mistakes = list;
                  restored = true;
                }, ['exams']);
                await this.saveMistakeIndex().catch(err => ciyuDiagLog('cet6:saveMistakeIndexAfterRestore', err));
                new Notice(restored ? `已恢复错题「${label}」` : `错题「${label}」已存在，已跳过重复恢复。`);
              }),
            },
          });
        }
      }),
    };
  },

};
