const {
  Plugin, ItemView, Modal, Notice: ObsidianNotice, PluginSettingTab, Setting, FuzzySuggestModal,
  MarkdownView, TFile, TFolder, normalizePath, loadPdfJs, requestUrl, addIcon, Platform,
} = require('obsidian');
const randomUUID = createUuid;

class Notice {
  constructor(message, durationOrOpts) {
    const ui = typeof CiyuUI !== 'undefined' ? CiyuUI : null;
    const opts =
      durationOrOpts && typeof durationOrOpts === 'object'
        ? durationOrOpts
        : { duration: durationOrOpts };
    if (typeof document !== 'undefined' && document.body && ui?.showCiyuToast) {
      const handle = ui.showCiyuToast(String(message ?? ''), opts);
      if (handle) {
        this._handle = handle;
        return;
      }
    }
    this._fallback = new ObsidianNotice(
      message,
      typeof opts.duration === 'number' ? opts.duration : undefined
    );
  }
  hide() {
    this._handle?.hide();
    this._fallback?.hide?.();
  }
  setMessage(message) {
    this._handle?.setMessage(String(message ?? ''));
    this._fallback?.setMessage?.(message);
    return this;
  }
}

const VIEW = 'ciyu-study';
const MAX_SELECTION = 20000;

function extractAudioClipFromElement(el) {
  const host = el?.closest?.('[data-ciyu-paper-id][data-start-sec][data-end-sec]');
  if (!host) return null;
  return normalizeAudioClip({
    paperId: host.getAttribute('data-ciyu-paper-id'),
    paperTitle: host.getAttribute('data-ciyu-paper-title') || '',
    startSec: Number(host.getAttribute('data-start-sec')),
    endSec: Number(host.getAttribute('data-end-sec')),
    sentenceEn: host.getAttribute('data-sentence-en') || host.textContent?.trim() || '',
  });
}

// Separate instances attached to the same Vault must not both read the old
// revision and then race their writes. Instance-level pending queues still
// serialize UI operations and debounced changes.
const studySaveQueues = new WeakMap();

class CiyuPlugin extends Plugin {
  async onload() {
    const initialRaw = await this.loadData();
    this._hasPersistedBaseline = Boolean(initialRaw && typeof initialRaw === 'object' && !Array.isArray(initialRaw));
    this._validateSaveSource(initialRaw, false);
    this._persistedFields = new Set(Object.keys(initialRaw || {}));
    this.data = initialData(initialRaw);
    this._lastLoadedDiskSig = computeDataQuickSig(initialRaw);
    this._lastWrittenDiskSig = this._lastLoadedDiskSig;
    this._lastBaseData = structuredClone(this.data);
    this.pending = Promise.resolve();
    this.lifecycle = new AbortController();
    this.modelUi = new ModelSettings(this);
    this.dictionaries = new Dictionaries(this);
    this.cet6Controller = new Cet6StudyController(this);
    this.vocabImporter = new VocabImportController(this);
    this.app.workspace.onLayoutReady?.(() => {
      if (this.lifecycle?.signal.aborted) return;
      const primary = WORD_PACKS.find(pack => pack.id === this.settings.dictionaryPacks[0]);
      if (primary) void this.dictionaries?.load(primary.id).catch(err => ciyuDiagLog('init:dictLoad', err));
      void this.cet6Controller?.syncVaultFiles().catch(err => ciyuDiagLog('init:cet6Sync', err));
      void this.verifyStylePair({ notify: true }).catch(err => ciyuDiagLog('init:stylePair', err));
    });
    this.noteUndo = [];
    /** @type {Set<EntryModal>} */
    this.entryModals = new Set();
    this.modelCache = new Map();
    this.sentenceLineCache = new Map();
    this._debouncedSaveTimer = null;
    this._debouncedSaveDirty = false;
    this._pendingDebouncedChanges = [];
    this._transCacheSaveTimer = null;
    this._stubbornReviewIds = null;
    this.recentQueries = [];
    void this.loadPersistentTranslationCache().catch(err => ciyuDiagLog('init:transCacheLoad', err));
    void this.cet6Controller.loadExamProgress().catch(err => {
      ciyuDiagLog('init:examProgressLoad', err);
      if (!this.lifecycle?.signal.aborted) new Notice('试卷进度读取失败，已暂停保存答题记录。请检查同步文件后重新加载词屿。');
    });
    this.speechAudioCache = new Map();
    this.speechSeq = 0;
    this.speechAudio = null;
    this.macVoices = null;
    /** @type {any} */
    this._noteAuditCache = null;
    /** @type {(() => void) | null} */
    this._incidentalCleanup = null;
    /** @type {HTMLElement | null} */
    this._incidentalPopoverEl = null;
    /** @type {any} */
    this._altPeekTimer = null;
    this._altPeekSeq = 0;
    this._altPeekLastWord = '';
    /** @type {HTMLElement | null} */
    this._altPeekCard = null;
    this._altPeekPointerInCard = false;
    this.registerView(VIEW, leaf => new StudyView(leaf, this));
    this.registerView(CET6_WIDE_VIEW, leaf => new CiyuCet6WorkspaceView(leaf, this));
    this.registerEvent(this.app.workspace.on('editor-menu', (menu, editor, view) => {
      const term = editor.getSelection().trim();
      if (!term) return;
      const context = editorContext(editor);
      menu.addItem(item => item.setTitle('词屿：翻译选中文字').setIcon('languages')
        .onClick(() => this.lookup({ term, context, view })));
      menu.addItem(item => item.setTitle('词屿：原地译文替换').setIcon('replace')
        .onClick(() => this.writeInPlaceTranslate(editor).catch(reportError)));
      menu.addItem(item => item.setTitle('词屿：一键加入生词本').setIcon('bookmark')
        .onClick(() => this.quickAddSelection({ term, context, view }).catch(reportError)));
    }));
    this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => {
      if (leaf?.view instanceof MarkdownView) this.lastNoteView = leaf.view;
      this.refresh(['lookup']);
    }));
    for (const event of ['create', 'modify', 'delete']) {
      this.registerEvent(this.app.vault.on(event, file => {
        if (file.path.startsWith(this.settings.archiveFolder + '/') || file.path.startsWith(STUDY_NOTES + '/')) this.refresh(['archive']);
        if (file.path.startsWith('词屿/') || (this.settings.cet6CatalogFolder && file.path.startsWith(this.settings.cet6CatalogFolder))) {
          void this.cet6Controller?.syncVaultFiles().catch(err => ciyuDiagLog('vault:cet6Sync', err));
        }
      }));
    }
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      const prefix = this.settings.archiveFolder + '/';
      if ([file.path, oldPath].some(path => path.startsWith(prefix) || path.startsWith(STUDY_NOTES + '/'))) this.refresh(['archive']);
      if (!this.data.cards.some(card => card.source === oldPath || card.source?.startsWith(oldPath + '/'))) return;
      this.commit(draft => {
        for (const card of draft.cards) {
          if (card.source === oldPath || card.source?.startsWith(oldPath + '/')) {
            card.source = file.path + card.source.slice(oldPath.length);
          }
        }
      }).catch(error => reportError(error));
    }));
    if (typeof addIcon === 'function' && typeof CiyuUI !== 'undefined' && CiyuUI?.CIYU_BRAND_ICON_INNER) {
      addIcon(
        'ciyu-island',
        `<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${CiyuUI.CIYU_BRAND_ICON_INNER}</g>`
      );
    }
    this.addRibbonIcon(
      typeof addIcon === 'function' ? 'ciyu-island' : 'languages',
      '打开词屿',
      () => this.showStudy('lookup').catch(reportError)
    );
    if (!detectPlatform().isMobile && typeof this.addStatusBarItem === 'function') {
      const sb = this.addStatusBarItem();
      sb.classList.add('ciyu-status-bar-item', 'mod-clickable');
      sb.setAttribute('role', 'button');
      sb.setAttribute('tabindex', '0');
      const openFromStatusBar = () => {
        const hub = this.computeTodayHub();
        if (hub.dueVocabCount > 0 || hub.streakAtRisk) {
          this.showStudy('review').catch(reportError);
        } else if (hub.dueMistakeCount > 0 && this.cet6Controller) {
          this.cet6Controller.subView = 'mistakes';
          this.showStudy('exams').catch(reportError);
        } else {
          this.showStudy('lookup').catch(reportError);
        }
      };
      sb.addEventListener('click', openFromStatusBar);
      sb.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openFromStatusBar();
        }
      });
      this.statusBarEl = sb;
      this.updateStatusBar();
      if (typeof this.registerInterval === 'function') {
        this.registerInterval(window.setInterval(() => this.updateStatusBar(), 5 * 60 * 1000));
      }
    }
    this.addCommand({
      id: 'lookup', name: '搜词翻译', callback: () => this.lookup({ view: this.noteView() }),
    });
    this.addCommand({
      id: 'translate-selection', name: '翻译选中文字',
      checkCallback: checking => {
        const selected = this.selectionIn(this.noteView());
        if (!selected?.term) return false;
        if (!checking) this.lookup(selected);
        return true;
      },
    });
    this.addCommand({
      id: 'quick-add-selection', name: '快速加入生词本（选中词即收）',
      checkCallback: checking => {
        const selected = this.selectionIn(this.noteView());
        if (!selected?.term) return false;
        if (!checking) void this.quickAddSelection(selected).catch(reportError);
        return true;
      },
    });
    this.addCommand({
      id: 'study', name: '打开生词本', callback: () => this.showStudy('vocabulary').catch(reportError),
    });
    this.addCommand({
      id: 'import-vocabulary', name: '批量导入生词本', callback: async () => {
        await this.showStudy('vocabulary');
        await this.vocabImporter?.openModal('paste_list');
      },
    });
    this.addCommand({
      id: 'review', name: '开始今日复习', callback: () => this.showStudy('review').catch(reportError),
    });
    this.addCommand({
      id: 'archive', name: '打开每日归档', callback: () => this.showStudy('archive').catch(reportError),
    });
    this.addCommand({ id: 'undo-note', name: '撤销最近的词屿笔记操作', callback: () => this.undoNote().catch(reportError) });
    this.addCommand({ id: 'empty-trash', name: '清空词屿回收站', callback: () => this.emptyStudyTrash().catch(reportError) });
    this.addCommand({ id: 'open-exams', name: '打开六级题库', callback: () => {
      if (this.cet6Controller) this.cet6Controller.subView = 'bank';
      return this.showStudy('exams').catch(reportError);
    } });
    this.addCommand({ id: 'open-cet6-listening', name: '启动六级听力自查', callback: async () => {
      await this.cet6Controller?.switchExamLevel('cet6');
      await this.showStudy('exams');
      await this.cet6Controller?.openListeningSelfCheck();
    } });
    this.addCommand({ id: 'open-cet6-wide-listening', name: '在主阅读区打开六级听力自查（双栏宽屏）', callback: async () => {
      await this.cet6Controller?.switchExamLevel('cet6');
      return this.openWideCet6Workspace('listening').catch(reportError);
    } });
    this.addCommand({ id: 'open-cet4-listening', name: '启动四级听力自查', callback: async () => {
      await this.cet6Controller?.switchExamLevel('cet4');
      await this.showStudy('exams');
      await this.cet6Controller?.openListeningSelfCheck();
    } });
    this.addCommand({ id: 'open-cet4-wide-listening', name: '在主阅读区打开四级听力自查（双栏宽屏）', callback: async () => {
      await this.cet6Controller?.switchExamLevel('cet4');
      return this.openWideCet6Workspace('listening').catch(reportError);
    } });
    this.addCommand({ id: 'open-cet6-mistakes', name: '打开六级错题本', callback: async () => {
      if (this.cet6Controller) this.cet6Controller.subView = 'mistakes';
      await this.showStudy('exams');
      this.cet6Controller?.notify();
    } });
    this.addCommand({ id: 'open-dictionaries', name: '打开词库', callback: () => this.showStudy('dictionaries').catch(reportError) });
    this.addCommand({
      id: 'write-in-place-translate',
      name: '原地译文替换选中文本（中译英 / 英译中）',
      editorCallback: (editor) => {
        void this.writeInPlaceTranslate(editor).catch(reportError);
      },
    });
    this.addCommand({
      id: 'toggle-word-wise',
      name: '切换行间伴读（Word Wise）',
      callback: async () => {
        const order = ['off', 'vocab', 'cet6', 'cet4'];
        const labels = { off: '已关闭', vocab: '生词本未掌握词', cet6: '六级及进阶词', cet4: '四级及以上' };
        const cur = this.settings.wordWiseLevel || 'off';
        const next = order[(order.indexOf(cur) + 1) % order.length];
        await this.commit(draft => { draft.settings.wordWiseLevel = next; }, ['settings']);
        this.refreshReadingViewsForWordWise();
        new Notice(`行间伴读（Word Wise）：${labels[next]}`);
      },
    });
    if (typeof this.registerMarkdownPostProcessor === 'function') {
      this.registerMarkdownPostProcessor((el, ctx) => this.applyWordWisePostProcess(el, ctx));
    }
    if (detectPlatform().isMacDesktop) {
      this.addCommand({
        id: 'capture-image-ocr',
        name: '截图识别图片中的单词',
        callback: () => this.captureImageOcr().catch(reportError),
      });
    }
    this.addSettingTab(new CiyuSettings(this.app, this));
    this._selectionDocCleanups = new Map();
    this.bindSelectionDocument(document);
    const syncStudyViewDocs = () => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
        /** @type {any} */ (leaf.view)?.handle?.syncDocument?.();
      }
    };
    this.registerEvent(this.app.workspace.on('window-open', (win, windowObj) => {
      const popDoc = windowObj?.document || win?.doc || null;
      if (popDoc) this.bindSelectionDocument(popDoc);
      syncStudyViewDocs();
    }));
    this.registerEvent(this.app.workspace.on('window-close', (win, windowObj) => {
      const popDoc = windowObj?.document || win?.doc || null;
      if (popDoc) this.unbindSelectionDocument(popDoc);
      syncStudyViewDocs();
    }));
    this.registerEvent(this.app.workspace.on('layout-change', syncStudyViewDocs));
    const dueRefreshSignature = () => {
      const due = this.dueCards();
      return `${localDay()}|${due.length}|${due.map(c => `${c.id}:${c.due}`).join(',')}`;
    };
    this._lastDueRefreshSig = dueRefreshSignature();
    this.registerInterval(window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const nextSig = dueRefreshSignature();
      if (nextSig === this._lastDueRefreshSig) return;
      this._lastDueRefreshSig = nextSig;
      this.refresh(['vocabulary', 'review', 'lookup']);
    }, 30_000));
    if (typeof IpadPencilController === 'function') {
      this.ipadPencil = new IpadPencilController(this);
      this.ipadPencil.mount();
      this.addCommand({
        id: 'toggle-reading-lock',
        name: '切换词屿笔尖精读锁（防误触编辑与弹键盘）',
        callback: () => void this.ipadPencil?.setReadingLock(!this.ipadPencil.readingLock),
      });
    }
    if (!detectPlatform().isMobile) {
      this.mountDesktopAltHoverPeek();
    }
    void this.modelUi?.check?.();
    if (this.settings.autoCheckUpdates !== false && (this.settings.githubRepo || DEFAULT_SETTINGS.githubRepo)) {
      this.updateCheckTimer = window.setTimeout(() => {
        this.updateCheckTimer = null;
        void this.modelUi?.checkForUpdates({ silent: true });
      }, 6000);
    }
    // 桌面端启动 2.5s 后在浏览器空闲片后台预热联想索引，确保首键即 0.12ms 零首帧卡顿（移动端跳过以节省内存）
    if (typeof detectPlatform === 'function' && !detectPlatform().isMobile) {
      this.suggestWarmTimer = window.setTimeout(() => {
        this.suggestWarmTimer = null;
        if (this.lifecycle?.signal.aborted) return;
        const warm = () => {
          if (!this.lifecycle?.signal.aborted) void this.dictionaries?.ensureSuggestIndex?.().catch(err => ciyuDiagLog('idle:suggestWarm', err));
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(warm, { timeout: 3000 });
        } else {
          warm();
        }
      }, 2500);
    }
  }

  verifyStylePair(options = {}) {
    return verifyPluginStylePair(this, options);
  }

  onunload() {
    this._stylePairPromise = null;
    this._stylePairWarned = false;
    this.closeIncidentalReviewPopover?.();
    if (this.updateCheckTimer) {
      window.clearTimeout(this.updateCheckTimer);
      this.updateCheckTimer = null;
    }
    if (this.suggestWarmTimer) {
      window.clearTimeout(this.suggestWarmTimer);
      this.suggestWarmTimer = null;
    }
    if (this._debouncedSaveTimer) {
      globalThis.clearTimeout(this._debouncedSaveTimer);
      // 只提前保存仍在等待的设置，不重放已经尝试过的写入。
      void this.flushPendingSave(this._debouncedSaveTimer).catch(err => ciyuDiagLog('unload:flushSave', err));
    }
    if (this._transCacheSaveTimer) {
      globalThis.clearTimeout(this._transCacheSaveTimer);
      this._transCacheSaveTimer = null;
    }
    void this.flushTranslationCache().catch(err => ciyuDiagLog('unload:flushTransCache', err));
    void this.cet6Controller?.flushExamProgress?.().catch(err => ciyuDiagLog('unload:flushExamProgress', err));
    this.lifecycle?.abort();
    if (this._selectionDocCleanups) {
      for (const cleanup of [...this._selectionDocCleanups.values()]) {
        try { cleanup(); } catch {}
      }
      this._selectionDocCleanups.clear();
    }
    this.removeReadingButton();
    this.hideDesktopAltHoverPeek();
    this.closeSelection();
    this.modelUi?.destroy();
    this.cet6Controller?.destroy();
    this.vocabImporter?.destroy();
    this.ipadPencil?.destroy();
    this.ipadPencil = null;
    for (const modal of this.entryModals || []) modal.close();
    if (typeof CiyuUI !== 'undefined') CiyuUI?.destroyCiyuToasts?.();
    document.getElementById('ciyu-liquid-glass-defs')?.remove();
    this.app.workspace.detachLeavesOfType(VIEW);
    this.app.workspace.detachLeavesOfType(CET6_WIDE_VIEW);
    this.stopSpeech();
    if (this.speechAudioCache) {
      for (const objectUrl of this.speechAudioCache.values()) {
        try { URL.revokeObjectURL(objectUrl); } catch {}
      }
      this.speechAudioCache.clear();
    }
  }

  get settings() { return this.data.settings; }
  get cards() { return this.data.cards; }

  // Missing collections in a previously complete snapshot are not deletions.
  // Legacy stores can omit fields until their first successful upgrade.
  _validateSaveSource(raw, existing) {
    if (raw == null) {
      if (existing) throw new Error('保存前读取为空，已暂停写入。请等待同步完成后重试。');
      return;
    }
    const invalid = () => { throw new Error('本地学习数据不完整或格式异常，已暂停写入。请先检查同步副本。'); };
    if (typeof raw !== 'object' || Array.isArray(raw)) invalid();
    if (Number(raw.version || 1) > 1) {
      throw new Error('生词本来自更新版本，已暂停写入以保护数据，请先更新词屿。');
    }
    if (raw.version != null && ![0, 1].includes(Number(raw.version))) invalid();
    const baseline = this._lastBaseData;
    for (const key of ['cards', 'mistakes', 'settings', 'questionTranslations']) {
      const value = raw[key];
      if (value === undefined) {
        if (existing && (this._persistedFields?.has(key) ||
          (Array.isArray(baseline?.[key]) && baseline[key].length > 0))) invalid();
        continue;
      }
      if (key === 'cards' || key === 'mistakes') {
        if (!Array.isArray(value)) invalid();
        const ids = new Set();
        for (const item of value) {
          const id = item?.id;
          if (typeof id !== 'string' || !id.trim() || ids.has(id)) invalid();
          if (key === 'cards' && (typeof item.term !== 'string' || typeof item.translation !== 'string')) invalid();
          ids.add(id);
        }
      } else if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
    }
  }

  /** @param {((raw: any) => void) | null} [checkDisk] */
  async _saveWithConflictMerge(draft, checkDisk = null) {
    const pendingTimer = this._debouncedSaveTimer;
    const vault = this.app?.vault;
    const keys = [vault ?? this];
    if (vault?.adapter && typeof vault.adapter === 'object') keys.push(vault.adapter);
    const operation = Promise.all(keys.map(key => studySaveQueues.get(key))).then(async () => {
      // A single origin-wide lock also coordinates cooperating popout realms.
      // No paths or plugin data are exposed in the lock name.
      const save = () => this._writeStableSnapshot(draft, checkDisk, pendingTimer);
      let entered = false;
      try {
        const locks = globalThis.navigator?.locks;
        if (locks?.request) return await locks.request('ciyu-study:save', () => {
          entered = true;
          return save();
        });
      } catch (err) {
        if (entered) throw err; // never retry an uncertain write
        ciyuDiagLog('sync:lockUnavailable', err);
      }
      return save();
    });
    const tail = operation.catch(() => {});
    for (const key of keys) studySaveQueues.set(key, tail);
    try {
      return await operation;
    } finally {
      for (const key of keys) if (studySaveQueues.get(key) === tail) studySaveQueues.delete(key);
    }
  }

  // The host calls this when another window or sync provider changes the store.
  // Never write from this hook or replace a locally edited snapshot.
  async onExternalSettingsChange() {
    if (!this._lastBaseData || this.lifecycle?.signal.aborted) return;
    const operation = this.pending.then(async () => {
      const busy = () => this.lifecycle?.signal.aborted || this._debouncedSaveDirty ||
        this._pendingDebouncedChanges?.length;
      if (busy()) return;
      const raw = await this.loadData();
      if (busy()) return;
      this._validateSaveSource(raw, this._hasPersistedBaseline);
      const sig = computeDataQuickSig(raw);
      if (!raw || sig === this._lastWrittenDiskSig) return;
      // Avoid discarding local changes made outside the queued commit path.
      if (canonicalStableString(this.data) !== canonicalStableString(this._lastBaseData)) return;
      const data = initialData(raw);
      this._persistedFields = new Set(Object.keys(raw));
      this._hasPersistedBaseline = true;
      this._lastWrittenDiskSig = sig;
      this._lastBaseData = structuredClone(data);
      this.data = data;
      this._cardsVersion = (this._cardsVersion || 0) + 1;
      this.refresh(['vocabulary', 'review', 'lookup', 'settings', 'exams', 'archive', 'dictionaries']);
    });
    this.pending = operation.catch(err => {
      ciyuDiagLog('sync:externalChange', err);
      if (!this.lifecycle?.signal.aborted) new Notice('外部数据尚未同步，请检查同步状态后重试。');
    });
    return this.pending;
  }

  /**
   * @param {((raw: any) => void) | null} [checkDisk]
   * @param {ReturnType<typeof globalThis.setTimeout> | null} [pendingTimer]
   */
  async _writeStableSnapshot(draft, checkDisk = null, pendingTimer = null) {
    let finalToSave = draft;
    const existing = this._hasPersistedBaseline ?? Boolean(this._lastBaseData &&
      [this._lastWrittenDiskSig, this._lastLoadedDiskSig].some(sig => sig && sig !== 'empty'));
    const canRead = typeof this.loadData === 'function' && Boolean(this._lastBaseData || existing);
    if (canRead) {
      const read = async () => {
        let raw;
        try { raw = await this.loadData(); }
        catch (err) {
          ciyuDiagLog('sync:loadBeforeSave', err);
          throw new Error('保存前读取本地数据失败，已取消本次写入以保护生词本。');
        }
        this._validateSaveSource(raw, existing);
        return { raw, sig: computeDataQuickSig(raw) };
      };
      // Rebase from the original intent on every retry. A final read narrows
      // the race with a sync provider but cannot implement atomic CAS.
      let current = await read();
      for (let attempt = 0; ; attempt++) {
        const { raw, sig } = current;
        const changed = raw && this._lastBaseData &&
          sig !== (this._lastWrittenDiskSig || this._lastLoadedDiskSig);
        if (changed && checkDisk) checkDisk(raw);
        finalToSave = changed ? mergePersistedData(this._lastBaseData, draft, initialData(raw)) : draft;
        const check = await read();
        if (check.sig === sig) {
          if (changed) ciyuDiagLog('sync:mergedExternalData', '外部更改已合并');
          break;
        }
        // A field observed in the first read must not silently disappear
        // during an upgrade or a very first save either.
        if (current.raw && (!check.raw || ['cards','mistakes','settings','questionTranslations']
          .some(key => current.raw[key] !== undefined && check.raw[key] === undefined))) {
          throw new Error('读取期间学习数据不完整，已暂停写入。请同步后重试。');
        }
        if (attempt >= 2) throw new Error('其他窗口或设备正在连续更新学习数据，已暂停写入。请同步后重试。');
        current = check;
      }
    }
    // 校验失败时保留设置的定时保存。开始写盘后结果可能不确定，不能由旧定时器自动重写。
    if (pendingTimer && this._debouncedSaveTimer === pendingTimer) {
      globalThis.clearTimeout(pendingTimer);
      this._debouncedSaveTimer = null;
    }
    await this.saveData(finalToSave);
    this._persistedFields = new Set(Object.keys(finalToSave));
    this._hasPersistedBaseline = true;
    // Reads cannot provide remote CAS. Detect replacement after the host resolves
    // the write. A conflicting/unknown snapshot must never trigger a second write.
    let persisted = finalToSave;
    // Only a session opened through onload has an independent disk baseline.
    // Memory-only consumers can expose loadData as a view of this.data.
    if (canRead && this._lastLoadedDiskSig != null) {
      try {
        persisted = await this.loadData();
        this._validateSaveSource(persisted, true);
        if (JSON.stringify(persisted) !== JSON.stringify(finalToSave) &&
            canonicalStableString(persisted) !== canonicalStableString(finalToSave)) {
          throw new Error('保存后检测到其他更新，请核对同步内容。');
        }
      } catch (err) {
        ciyuDiagLog('sync:verifySave', err);
        throw new Error('写入后未能确认保存结果。已停止写入，请先核对同步内容，避免重复操作。');
      }
    }
    this._lastWrittenDiskSig = computeDataQuickSig(persisted);
    this._lastBaseData = structuredClone(finalToSave);
    return finalToSave;
  }

  /** @param {((raw: any) => void) | null} [checkDisk] */
  commit(change, panels = ['vocabulary', 'review', 'lookup'], checkDisk = null) {
    const operation = this.pending.then(async () => {
      const queuedCount = this._pendingDebouncedChanges?.length || 0;
      const draft = structuredClone(this.data);
      const result = change(draft);
      const saved = await this._saveWithConflictMerge(draft, checkDisk);
      // 并发保护：若写盘期间又有新 commitDebounced 到达，保留并重放到最新 saved，绝不冲掉新修改
      const arrivedWhileSaving = (this._pendingDebouncedChanges || []).slice(queuedCount);
      for (const fn of arrivedWhileSaving) {
        try { fn(saved); } catch (err) { ciyuDiagLog('commit:replayDebounced', err); }
      }
      this._pendingDebouncedChanges = arrivedWhileSaving;
      this._debouncedSaveDirty = arrivedWhileSaving.length > 0;
      this.data = saved;
      this._cardsVersion = (this._cardsVersion || 0) + 1;
      this.refresh(panels);
      return result;
    });
    this.pending = operation.catch(() => {});
    return operation;
  }

  /**
   * 方案 3（已修复并发竞态）：防抖合并存盘
   * 内存状态与 UI 0ms 即时刷新，450ms 内多次操作合并为 1 次磁盘写入，且与 commit() 共享变更队列不丢写。
   */
  commitDebounced(change, panels = ['exams'], delayMs = 450) {
    const result = change(this.data);
    this._cardsVersion = (this._cardsVersion || 0) + 1;
    this._pendingDebouncedChanges ??= [];
    this._pendingDebouncedChanges.push(change);
    this._debouncedSaveDirty = true;
    this.refresh(panels);
    this._scheduleDebouncedSave(Math.max(80, delayMs));
    return result;
  }

  _scheduleDebouncedSave(delayMs) {
    if (this._debouncedSaveTimer) globalThis.clearTimeout(this._debouncedSaveTimer);
    const timer = globalThis.setTimeout(async () => {
      await this.pending;
      return this.flushPendingSave(timer).catch(err => ciyuDiagLog('commitDebounced:flush', err));
    }, delayMs);
    this._debouncedSaveTimer = timer;
  }

  /** @param {ReturnType<typeof globalThis.setTimeout> | null} [timer] */
  flushPendingSave(timer = null) {
    if (!this._debouncedSaveDirty) return this.pending;
    const operation = this.pending.then(async () => {
      // 等待期间可能又排入了一次提交。轮到写入时再检查定时器是否仍有效。
      if (timer && this._debouncedSaveTimer !== timer) return;
      this._debouncedSaveDirty = false;
      if (this._debouncedSaveTimer) globalThis.clearTimeout(this._debouncedSaveTimer);
      this._debouncedSaveTimer = null;
      const batch = (this._pendingDebouncedChanges || []).splice(0);
      if (!batch.length) return;
      const snapshot = structuredClone(this.data);
      try {
        const saved = await this._saveWithConflictMerge(snapshot);
        const arrivedWhileSaving = (this._pendingDebouncedChanges || []).slice();
        if (saved !== snapshot) {
          for (const fn of arrivedWhileSaving) {
            try { fn(saved); } catch (err) { ciyuDiagLog('flushPendingSave:replayDebounced', err); }
          }
          this.data = saved;
          this.refresh(['vocabulary', 'review', 'exams']);
        }
        if (arrivedWhileSaving.length > 0) {
          this._debouncedSaveDirty = true;
          if (!this._debouncedSaveTimer) this._scheduleDebouncedSave(80);
        }
      } catch (err) {
        this._pendingDebouncedChanges = [...batch, ...(this._pendingDebouncedChanges || [])];
        this._debouncedSaveDirty = this._pendingDebouncedChanges.length > 0;
        ciyuDiagLog('flushPendingSave:save', err);
        if (!this.lifecycle?.signal.aborted) new Notice('有更改尚未保存，请检查同步或磁盘空间后重试。');
        throw err;
      }
    });
    this.pending = operation.catch(() => {});
    return operation;
  }

  /**
   * 方案 4a：离线持久化翻译缓存（独立轻量 JSON 文件，不膨胀 data.json，重启 Obsidian 仍 0ms 秒出）
   */
  translationCacheFilePath() {
    const dir = this.manifest?.dir || `.obsidian/plugins/${this.manifest?.id || 'ciyu-study'}`;
    return `${dir.replace(/\/+$/u, '')}/translation-cache.json`;
  }

  async loadPersistentTranslationCache() {
    const adapter = this.app?.vault?.adapter;
    if (!adapter?.read || !adapter?.exists) return;
    const p = this.translationCacheFilePath();
    if (!(await adapter.exists(p))) return;
    const raw = await adapter.read(p);
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.entries)) {
      for (const item of parsed.entries.slice(-300)) {
        if (item?.k && item?.v && !item.v._fallbackTruncated) {
          const cachedTerm = item.v?.term || '';
          const cachedTrans = item.v?.translation || '';
          if (cachedTerm && cachedTrans && typeof isValidTranslationOutput === 'function') {
            const zhToEn = typeof isChineseSourceText === 'function' ? isChineseSourceText(cachedTerm) : false;
            const checkValidTranslation = /** @type {(term: string, translation: string, zhToEn?: boolean) => boolean} */ (/** @type {unknown} */ (isValidTranslationOutput));
            if (!checkValidTranslation(cachedTerm, cachedTrans, zhToEn)) continue;
          }
          this.modelCache ??= new Map();
          this.modelCache.set(item.k, item.v);
        }
      }
    }
    if (parsed && Array.isArray(parsed.lines)) {
      this.sentenceLineCache ??= new Map();
      for (const item of parsed.lines.slice(-300)) {
        if (item?.k && (typeof item?.v === 'string' || (item?.v && typeof item.v === 'object' && typeof item.v.text === 'string'))) {
          this.sentenceLineCache.set(item.k, item.v);
        }
      }
    }
  }

  savePersistentTranslationCacheDebounced() {
    if (this._transCacheSaveTimer) globalThis.clearTimeout(this._transCacheSaveTimer);
    this._transCacheSaveTimer = globalThis.setTimeout(() => {
      this._transCacheSaveTimer = null;
      void this.flushTranslationCache().catch(err => ciyuDiagLog('transCache:flush', err));
    }, 900);
  }

  async flushTranslationCache() {
    const adapter = this.app?.vault?.adapter;
    if (!adapter?.write) return;
    const entries = Array.from((this.modelCache || new Map()).entries())
      .slice(-260)
      .map(([k, v]) => ({ k, v }));
    const lines = Array.from((this.sentenceLineCache || new Map()).entries())
      .slice(-260)
      .map(([k, v]) => ({ k, v }));
    if (!entries.length && !lines.length) return;
    await adapter.write(
      this.translationCacheFilePath(),
      JSON.stringify({ v: 1, entries, lines })
    );
  }

  /**
   * 方案 5：构建「今日摘要」轻数据，驱动首页 3 秒一键开练
   */
  computeTodayHub() {
    const now = Date.now();
    const todayStr = localDay();
    const cards = Array.isArray(this.cards) ? this.cards : [];
    const dueVocabCount = this.dueCards().length;
    const dueVocabEtaMin = dueVocabCount > 0 ? Math.max(1, Math.ceil(dueVocabCount * 0.2)) : 0;

    let todayCollectedCount = 0;
    let todayReviewedCount = 0;
    let streakDays = 0;
    let totalReviews = 0;
    let latestActivityTs = 0;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const ct = Number(c.created || c.createdAt || 0);
      if (ct > latestActivityTs) latestActivityTs = ct;
      const revs = c.reviews;
      if (Array.isArray(revs) && revs.length) {
        totalReviews += revs.length;
        const lastRevAt = Number(revs[revs.length - 1]?.at || 0);
        if (lastRevAt > latestActivityTs) latestActivityTs = lastRevAt;
      }
    }
    const histKey = `${todayStr}|${cards.length}|${totalReviews}|${latestActivityTs}`;
    const histCache = this._todayHubHistoryCache;
    if (histCache && histCache.key === histKey) {
      todayCollectedCount = histCache.todayCollectedCount;
      todayReviewedCount = histCache.todayReviewedCount;
      streakDays = histCache.streakDays;
    } else {
      const activeDaySet = new Set();
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        const createdTs = Number(c.created || c.createdAt || 0);
        if (createdTs) {
          const d = localDay(new Date(createdTs));
          activeDaySet.add(d);
          if (d === todayStr) todayCollectedCount++;
        }
        const revs = c.reviews;
        if (Array.isArray(revs)) {
          for (let j = 0; j < revs.length; j++) {
            const at = revs[j]?.at;
            if (at) {
              const d = localDay(new Date(at));
              activeDaySet.add(d);
              if (d === todayStr) todayReviewedCount++;
            }
          }
        }
      }
      const base = new Date();
      base.setHours(12, 0, 0, 0);
      const baseMs = base.getTime();
      for (let offset = 0; offset < 365; offset++) {
        const iso = localDay(new Date(baseMs - offset * 86_400_000));
        if (activeDaySet.has(iso)) streakDays++;
        else if (offset === 0) continue;
        else break;
      }
      this._todayHubHistoryCache = { key: histKey, todayCollectedCount, todayReviewedCount, streakDays };
    }

    const mistakes = Array.isArray(this.data?.mistakes) ? this.data.mistakes : [];
    const dueMistakeCount = mistakes.filter(
      m => m.status !== 'mastered' && (typeof m.retestDue !== 'number' || m.retestDue <= now)
    ).length;

    // 找出最近做到一半（未交卷且有作答记录）的真题，支持一键原地接着做
    let resumeExam = null;
    const ctrl = this.cet6Controller;
    const ansByPaper = ctrl?.userAnswersByPaper;
    const gradedSet = ctrl?.gradedPapers;
    if (ansByPaper instanceof Map && ansByPaper.size > 0) {
      const activePid = ctrl?.activePaperId;
      const candidateIds = activePid && ansByPaper.has(activePid)
        ? [activePid, ...Array.from(ansByPaper.keys()).filter(id => id !== activePid)]
        : Array.from(ansByPaper.keys());
      for (const pid of candidateIds) {
        const ansMap = ansByPaper.get(pid);
        const ansCount = ansMap instanceof Map ? ansMap.size : 0;
        if (ansCount > 0 && ansCount < 55 && !gradedSet?.has(pid)) {
          const paperMeta = typeof findExamPaper === 'function' ? findExamPaper(pid) : null;
          resumeExam = {
            paperId: pid,
            paperTitle: paperMeta?.title || pid,
            answeredCount: ansCount,
            totalCount: 55,
            lastSection: ctrl?.activePaperSection || undefined,
          };
          break;
        }
      }
    }

    const dailyGoalWords = Math.max(5, Math.min(100, Number(this.settings?.dailyGoalWords) || 10));
    const todayActivity = todayCollectedCount + todayReviewedCount;
    const vocabProgress = Math.min(1, todayActivity / dailyGoalWords);
    const ringPct = Math.round(vocabProgress * 100);
    const streakAtRisk = streakDays >= 2 && todayActivity === 0;

    let examDaysLeft;
    const targetDateStr = clean(this.settings?.examTargetDate || '', 20);
    if (targetDateStr) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(targetDateStr);
      if (m) {
        const daysLeft = Math.ceil((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() - now) / 86_400_000);
        if (daysLeft > 0) examDaysLeft = daysLeft;
      }
    }

    return {
      ringPct,
      todayCollectedCount,
      todayReviewedCount,
      dailyGoalWords,
      dueVocabCount,
      dueVocabEtaMin,
      dueMistakeCount,
      streakDays,
      streakAtRisk,
      examDaysLeft,
      resumeExam,
    };
  }

  /**
   * 桌面端 Obsidian 底部状态栏静音脉搏（待复习 / 保连胜 / 今日已清）
   */
  updateStatusBar() {
    const sb = this.statusBarEl;
    if (!sb) return;
    if (this.settings?.showStatusBarReminder === false) {
      sb.hidden = true;
      return;
    }
    sb.hidden = false;
    const hub = this.computeTodayHub();
    const todayDone = hub.todayCollectedCount + hub.todayReviewedCount;
    let label = '词屿';
    let state = 'idle';
    if (hub.streakAtRisk && hub.dueVocabCount > 0) {
      label = `词屿 · 待复习 ${hub.dueVocabCount} · 保 ${hub.streakDays} 天连胜`;
      state = 'streak';
    } else if (hub.dueVocabCount > 0) {
      label = `词屿 · 待复习 ${hub.dueVocabCount}`;
      state = 'due';
    } else if (hub.streakAtRisk) {
      label = `词屿 · 刷 1 词保 ${hub.streakDays} 天连胜`;
      state = 'streak';
    } else if (hub.dueMistakeCount > 0) {
      label = `词屿 · 错题 ${hub.dueMistakeCount}`;
      state = 'due';
    } else if (todayDone > 0) {
      label = `词屿 ✓ 今日 ${todayDone}/${hub.dailyGoalWords}${hub.streakDays > 0 ? ` · ${hub.streakDays}天` : ''}`;
      state = 'clear';
    }
    sb.textContent = label;
    sb.dataset.state = state;
    const tipParts = [
      `今日收词 ${hub.todayCollectedCount} · 复习 ${hub.todayReviewedCount}（目标 ${hub.dailyGoalWords}）`,
    ];
    if (hub.streakDays > 0) tipParts.push(`连续 ${hub.streakDays} 天`);
    if (hub.examDaysLeft) tipParts.push(`距考期 ${hub.examDaysLeft} 天`);
    tipParts.push(hub.dueVocabCount > 0 ? '点击直达今日复习' : '点击打开词屿');
    sb.setAttribute('aria-label', tipParts.join(' · '));
    sb.title = tipParts.join(' · ');
  }

  /**
   * 每日首次闭合学习环（达到 dailyGoalWords）时触发一次轻庆祝提示，绝不重复打扰
   */
  maybeCelebrateDailyGoal() {
    const hub = this.computeTodayHub();
    const todayDone = hub.todayCollectedCount + hub.todayReviewedCount;
    if (todayDone < hub.dailyGoalWords) return false;
    const todayStr = localDay();
    let celebratedDay = this._lastGoalCelebratedDay || '';
    if (!celebratedDay) {
      try {
        const stored = this.app?.loadLocalStorage?.('ciyu-goal-celebrated-day');
        if (typeof stored === 'string') celebratedDay = stored;
      } catch (err) {
        ciyuDiagLog('goal:loadCelebrated', err);
      }
    }
    if (celebratedDay === todayStr) return false;
    this._lastGoalCelebratedDay = todayStr;
    try {
      this.app?.saveLocalStorage?.('ciyu-goal-celebrated-day', todayStr);
    } catch (err) {
      ciyuDiagLog('goal:saveCelebrated', err);
    }
    const streakText = hub.streakDays > 0 ? ` · 连续第 ${hub.streakDays} 天打卡` : '';
    const msg = `今日学习环已闭合（${todayDone}/${hub.dailyGoalWords}）${streakText}！`;
    if (typeof document !== 'undefined' && typeof CiyuUI?.showCiyuToast === 'function') {
      CiyuUI.showCiyuToast(msg, { tone: 'success', duration: 3600 });
    } else {
      new Notice(msg, 3600);
    }
    return true;
  }

  /**
   * 抢先热身：按 FSRS 遗忘风险（低可提取性 / 最快到期 / 低稳定度）挑出最多 limit 词，无到期词也能随时开刷
   */
  pickWarmupCards(limit = 5) {
    const now = Date.now();
    const list = Array.isArray(this.cards) ? this.cards : [];
    if (!list.length) return [];
    const scored = list.map(card => {
      const metrics = typeof cardMemoryMetrics === 'function' ? cardMemoryMetrics(card, now) : { retrievability: null, stability: 1 };
      const retr = metrics.retrievability === null ? 0.85 : metrics.retrievability;
      const stab = Number(metrics.stability || 0);
      const dueDelta = Number(card.due || now) - now;
      return { card, retr, stab, dueDelta };
    });
    scored.sort((a, b) => {
      if (Math.abs(a.retr - b.retr) > 0.03) return a.retr - b.retr;
      if (a.dueDelta !== b.dueDelta) return a.dueDelta - b.dueDelta;
      return a.stab - b.stab;
    });
    return scored.slice(0, Math.max(1, limit)).map(item => item.card);
  }

  /**
   * 方案 10：一键拉起顽固词专项狙击复习会话
   */
  async startStubbornReviewSession(cardIds = []) {
    const idSet = new Set(Array.isArray(cardIds) ? cardIds : []);
    if (!idSet.size) return;
    const picked = this.cards.filter(c => idSet.has(c.id));
    if (!picked.length) return;
    this._stubbornReviewIds = picked.map(c => c.id);
    const view = await this.showStudy('review');
    view?.startCustomReviewQueue?.(picked);
  }

  refresh(panels) {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
      leaf.view.refresh?.(panels);
    }
    if (panels.includes('settings')) this.refreshWideCet6Views();
    if (panels.includes('dictionaries')) this.modelUi?.notify?.();
    if (panels.includes('lookup') || panels.includes('settings')) this.selectionPopup?.render();
    this.updateStatusBar();
  }

  refreshWideCet6Views() {
    for (const leaf of this.app.workspace.getLeavesOfType(CET6_WIDE_VIEW) || []) {
      try {
        leaf.view.render?.();
      } catch (err) {
        console.error('[ciyu-study] wide view render failed:', err);
      }
    }
  }

  async openWideCet6Workspace(subView = 'listening', paperId) {
    const ctrl = this.cet6Controller;
    if (!ctrl) return null;
    if (paperId) ctrl.activePaperId = paperId;
    ctrl.subView = subView;
    if (subView === 'index') ctrl.workspaceMode = 'index';
    if (subView === 'paper') ctrl.workspaceMode = 'paper';

    let leaf = this.app.workspace.getLeavesOfType(CET6_WIDE_VIEW)?.[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: CET6_WIDE_VIEW, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    if (subView === 'listening') {
      if (ctrl.transcriptMode === 'blind') ctrl.transcriptMode = 'bilingual';
      await ctrl.openListeningSelfCheck(ctrl.activePaperId, undefined, { skipAutoWide: true });
    } else if (subView === 'paper') {
      await ctrl.openPaperReader(ctrl.activePaperId, { skipAutoWide: true });
    } else {
      ctrl.notify();
    }
    this.refresh(['exams']);
    return leaf.view;
  }

  async closeWideCet6Workspace() {
    this.app.workspace.detachLeavesOfType(CET6_WIDE_VIEW);
    await this.showStudy('exams');
    this.cet6Controller?.notify();
    this.refresh(['exams']);
  }

  async showStudy(panel, session) {
    this.lastNoteView = this.noteView();
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false) || this.app.workspace.getLeaf(true);
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.loadIfDeferred) await leaf.loadIfDeferred();
    if (typeof pinRightSidebarOnIpad === 'function') pinRightSidebarOnIpad(this);
    leaf.view.show?.(panel, session);
    if (!detectPlatform().isMobile && panel === 'lookup' && (!session || session.status === 'empty')) {
      leaf.view.handle?.element.querySelector('.ciyu-search-input')?.focus();
    }
    return leaf.view;
  }

  /** @param {any} [extra] */
  async lookupFromSelection(term, sentence = '', extra = null) {
    const cleanTerm = normalizeStructuredSelection(term, MAX_SELECTION);
    if (!cleanTerm) return;
    this.ipadPencil?.clearOverlaysOnLookup?.();
    const session = new LookupSession(this, {
      term: cleanTerm,
      context: clean(sentence, 420),
      view: this.noteView(),
      audioClip: extra?.audioClip || null,
      examSourceLabel: extra?.examSourceLabel || '',
    });
    await this.showStudy('lookup', session);
    await session.search(cleanTerm, false, false, isSentenceQuery(cleanTerm));
  }

  async captureImageOcr() {
    const view = await this.showStudy('lookup');
    await view?.lookupSession?.captureImageOcr();
  }

  async ocrImageElement(imgEl) {
    let bytes = null;
    try {
      const w = imgEl.naturalWidth || imgEl.width;
      const h = imgEl.naturalHeight || imgEl.height;
      if (w > 0 && h > 0) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(imgEl, 0, 0, w, h);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (blob) bytes = new Uint8Array(await blob.arrayBuffer());
      }
    } catch (err) { ciyuDiagLog('ocr:canvasToPng', err); }

    if (!bytes && imgEl.src) {
      const res = await fetch(imgEl.src);
      if (res.ok) bytes = new Uint8Array(await res.arrayBuffer());
    }
    if (!bytes?.byteLength) {
      throw new Error('无法读取该图片内容，可改用「截图识词」框选识别。');
    }
    const view = await this.showStudy('lookup');
    await view?.lookupSession?.runImageOcr(bytes, '笔记图片识词');
  }

  noteView() {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active?.file) return active;
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    const recent = this.lastNoteView;
    if (recent?.file && leaves.some(leaf => leaf.view === recent)) return recent;
    const file = this.app.workspace.getActiveFile?.();
    const matching = file && leaves.find(leaf => leaf.view.file === file)?.view;
    return matching || (leaves.length === 1 ? leaves[0].view : null);
  }

  selectionIn(view) {
    if (!view?.file) return null;
    if (view.getMode() === 'source') {
      const editorTerm = view.editor?.getSelection?.().trim() || '';
      if (editorTerm) {
        return { term: editorTerm, context: editorContext(view.editor), view };
      }
      // 实时预览（Live Preview）中选中 Callout、表格、数学块等渲染元素时，editor.getSelection() 可能为空，需回退到 DOM 选区
    }
    const selection = view.containerEl.ownerDocument.getSelection();
    const node = selection?.anchorNode;
    if (!selection || selection.isCollapsed || !node || !view.containerEl.contains(node) || !view.containerEl.contains(selection.focusNode)) {
      return null;
    }
    const term = selection.toString().trim();
    if (!term) return null;
    const container = node.nodeType === 1 ? node : node.parentElement;
    const context = container?.closest('p, li, td, th, blockquote, .callout-content, h1, h2, h3, h4, .cm-line')?.textContent || '';
    return { term, context, view };
  }

  bindSelectionDocument(doc) {
    attachPluginSelectionDocument(this, doc);
  }

  unbindSelectionDocument(doc) {
    detachPluginSelectionDocument(this, doc);
  }

  /**
   * @param {any} selected
   * @param {any} point
   * @param {any} [view]
   */
  mountSelectionPill(selected, point, view = null) {
    mountPluginSelectionPill(this, selected, point, view);
  }

  showSelectionPillForProse(term, context, rect, audioClip = null, examSourceLabel = '', ownerDoc = null) {
    if (this.selectionPopup) {
      this.removeReadingButton();
      return;
    }
    const cleaned = String(term || '').trim();
    if (!cleaned) return;
    const targetDoc = ownerDoc || document;
    const targetWin = targetDoc.defaultView || window;
    const point = rect
      ? { x: rect.left, y: rect.bottom, top: rect.top, bottom: rect.bottom, centerX: rect.left + rect.width / 2 }
      : { x: (targetWin?.innerWidth || 1024) / 2 - 110, y: (targetWin?.innerHeight || 768) / 3 };
    this._lastProsePillStamp = Date.now();
    this.mountSelectionPill({
      term: cleaned,
      context: context || cleaned,
      view: null,
      ownerDocument: targetDoc,
      audioClip: normalizeAudioClip(audioClip),
      examSourceLabel: examSourceLabel || this.cet6Controller?.activeExamContextLabel?.() || '',
    }, point, null);
  }

  showSelectionButton(event) {
    if (event.button !== 0) return;
    if (this.selectionPopup) {
      this.removeReadingButton();
      return;
    }
    const rawTarget = /** @type {any} */ (event.target);
    const targetEl = isDomElement(rawTarget) ? rawTarget : (isDomElement(rawTarget?.parentElement) ? rawTarget.parentElement : null);
    if (!targetEl || !targetEl.isConnected) return;
    if (this.selectionButton?.contains(targetEl)) return;
    if (targetEl.closest('input, textarea, select')) return;

    const doc = targetEl.ownerDocument || document;
    const domSel = doc.getSelection();
    const anchorEl = domSel?.anchorNode
      ? (domSel.anchorNode.nodeType === 1 ? domSel.anchorNode : domSel.anchorNode.parentElement)
      : null;

    // 1. 插件内置听力自查 / 真题阅读区（.ciyu-selectable-prose）划词
    const proseHost = targetEl.closest('.ciyu-selectable-prose') || anchorEl?.closest?.('.ciyu-selectable-prose');
    if (proseHost) {
      const term = domSel && !domSel.isCollapsed ? domSel.toString().trim() : '';
      if (!term || term.length > MAX_SELECTION) {
        this.removeReadingButton();
        return;
      }
      const rect = domSel.rangeCount > 0 ? domSel.getRangeAt(0).getBoundingClientRect() : null;
      const point = rect && rect.width
        ? { x: rect.left, y: rect.bottom, top: rect.top, bottom: rect.bottom, centerX: rect.left + rect.width / 2 }
        : { x: event.clientX, y: event.clientY };
      const audioClip = extractAudioClipFromElement(anchorEl || targetEl);
      const selectedPayload = {
        term,
        context: proseHost.textContent?.trim() || term,
        view: null,
        ownerDocument: doc,
        audioClip,
        examSourceLabel: this.cet6Controller?.activeExamContextLabel?.() || '',
      };
      if (event.altKey) {
        this.lookup({ ...selectedPayload, point: { x: point.x, y: point.y } });
        return;
      }
      this.mountSelectionPill(selectedPayload, point, null);
      return;
    }

    // 若刚由组件内 mouseup 弹出了 prose 胶囊（例如拖选结束于元素边缘），不要在紧接着的 rAF 里误清
    if (this.selectionButton && !this.selectionView && Date.now() - (this._lastProsePillStamp || 0) < 120) {
      return;
    }

    this.removeReadingButton();

    // 2. 支持任意 Markdown 视图（含非焦点分屏、实时预览 Callout/表格、源码模式与阅读模式）
    const mdLeaves = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view).filter(Boolean);
    let view = mdLeaves.find(v => v.containerEl?.contains(targetEl))
      || (anchorEl ? mdLeaves.find(v => v.containerEl?.contains(anchorEl)) : null)
      || null;
    if (!view) {
      const active = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (active?.containerEl?.contains(targetEl) || (anchorEl && active?.containerEl?.contains(anchorEl))) {
        view = active;
      }
    }
    if (!view) return;
    if (targetEl.closest('.view-header, .metadata-container, .inline-title')) return;
    const selected = this.selectionIn(view);
    if (!selected?.term) return;
    const selectedWithDoc = { ...selected, ownerDocument: doc };
    const rect = domSel && domSel.rangeCount > 0 && !domSel.isCollapsed
      ? domSel.getRangeAt(0).getBoundingClientRect()
      : null;
    const point = rect && rect.width
      ? { x: rect.left, y: rect.bottom, top: rect.top, bottom: rect.bottom, centerX: rect.left + rect.width / 2 }
      : { x: event.clientX, y: event.clientY };
    // 按住 Option/Alt 划词直出释义浮窗（零点击模式）
    if (event.altKey) {
      this.lookup({ ...selectedWithDoc, point: { x: point.x, y: point.y } });
      return;
    }
    this.mountSelectionPill(selectedWithDoc, point, view);
  }

  removeReadingButton() {
    CiyuUI.disposeGlassPreferences?.(this.selectionButton);
    this.selectionButton?.remove();
    this.selectionButton = null;
    this.selectionView = null;
  }

  lookup(options) {
    this.removeReadingButton();
    if (!options.term) {
      this.showStudy('lookup').catch(reportError);
      return;
    }
    if (options.term.length > MAX_SELECTION) return new Notice('请选取 1000 字符以内的词句。');
    this.closeSelection(false);
    this.selectionPopup = new SelectionPopup(this, options);
    this.selectionPopup.open();
  }

  closeSelection(restoreFocus = true, keepSession = false) {
    const popup = this.selectionPopup;
    this.selectionPopup = null;
    popup?.close(restoreFocus, keepSession);
  }

  editEntry(entry, onSave) {
    const modal = new EntryModal(this.app, entry, onSave, this);
    this.entryModals ??= new Set();
    this.entryModals.add(modal);
    modal.cleanup = () => this.entryModals?.delete(modal);
    modal.open();
  }

  targetFor(view) {
    if (!view?.file) return null;
    const file = view.file;
    const editor = view.getMode?.() === 'source' ? view.editor : null;
    return {
      file, view, editor,
      position: editor?.getCursor('to'),
      snapshot: editor?.getValue(),
      source: file.path,
    };
  }

  chooseFile(onChoose) {
    new FilePicker(this.app, onChoose).open();
  }

  async insert(entry, target) {
    const file = target.file;
    if (!(this.app.vault.getAbstractFileByPath(file.path) === file)) {
      throw new Error('目标笔记已移动或删除，请重新选择。');
    }
    const mergeEntry = /** @type {(content: string, entry: any, sourceLink?: string, defaultHeading?: number, options?: any) => { matched: boolean, changed?: boolean, content?: string, blockStart?: number, blockEnd?: number, replacementBlock?: string }} */ (/** @type {unknown} */ (mergeMarkdownWordEntry));
    const body = '\n\n' + markdownEntry(entry) + '\n';
    const openViews = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view);
    if (target.editor && target.view?.file === file && target.view.getMode() === 'source'
      && target.view.editor === target.editor && openViews.includes(target.view)) {
      const currentVal = target.editor.getValue();
      const snapshotMatches = currentVal === target.snapshot;
      if (!snapshotMatches && !target.pinned) {
        throw new Error('原笔记内容已变化。请重新选择插入笔记以使用当前光标位置。');
      }
      const merged = mergeEntry(currentVal, entry, '', 3);
      if (merged.matched) {
        if (!merged.changed) {
          target.snapshot = currentVal;
          return 'unchanged';
        }
        const before = currentVal;
        const initialPosition = target.position;
        const blockStart = merged.blockStart ?? 0;
        const blockEnd = merged.blockEnd ?? blockStart;
        const replacementBlock = merged.replacementBlock ?? '';
        const fromPos = offsetToLineCh(before, blockStart);
        const toPos = offsetToLineCh(before, blockEnd);
        target.editor.replaceRange(replacementBlock, fromPos, toPos);
        target.snapshot = target.editor.getValue();
        if (target.position && target.editor.posToOffset && target.editor.offsetToPos) {
          const curOffset = target.editor.posToOffset(target.position);
          if (curOffset >= blockEnd) {
            const delta = replacementBlock.length - (blockEnd - blockStart);
            target.position = target.editor.offsetToPos(Math.max(0, curOffset + delta));
          }
        }
        this.noteChange({ file, before, after: target.snapshot, target, initialPosition });
        return 'merged';
      }
      if (!snapshotMatches) {
        // 固定到侧栏后原笔记曾被编辑且尚无该词条：安全追加到文末并刷新快照
        const before = currentVal;
        const last = target.editor.lastLine();
        target.editor.replaceRange(body, { line: last, ch: target.editor.getLine(last).length });
        target.snapshot = target.editor.getValue();
        this.noteChange({ file, before, after: target.snapshot });
        return 'inserted';
      }
      const before = target.snapshot;
      const initialPosition = target.position;
      target.editor.replaceRange(body, target.position);
      target.snapshot = target.editor.getValue();
      this.noteChange({ file, before, after: target.snapshot, target, initialPosition });
      target.position = target.editor.offsetToPos(target.editor.posToOffset(target.position) + body.length);
      return 'inserted';
    }
    const openEditor = openViews.find(view => view.file === file && view.getMode() === 'source')?.editor;
    if (openEditor) {
      const before = openEditor.getValue();
      const merged = mergeEntry(before, entry, '', 3);
      if (merged.matched) {
        if (!merged.changed) return 'unchanged';
        openEditor.replaceRange(
          merged.replacementBlock ?? '',
          offsetToLineCh(before, merged.blockStart ?? 0),
          offsetToLineCh(before, merged.blockEnd ?? 0)
        );
        this.noteChange({ file, before, after: openEditor.getValue() });
        return 'merged';
      }
      const last = openEditor.lastLine();
      openEditor.replaceRange(body, { line: last, ch: openEditor.getLine(last).length });
      this.noteChange({ file, before, after: openEditor.getValue() });
      return 'inserted';
    } else {
      const change = { file };
      let status = 'inserted';
      await this.app.vault.process(file, current => {
        const merged = mergeEntry(current, entry, '', 3);
        if (merged.matched) {
          if (!merged.changed) {
            status = 'unchanged';
            return current;
          }
          status = 'merged';
          change.before = current;
          change.after = merged.content;
          return merged.content;
        }
        change.before = current;
        change.after = current.trimEnd() + body;
        return change.after;
      });
      if (status !== 'unchanged') this.noteChange(change);
      return status;
    }
  }

  noteChange(change) {
    this.noteUndo ??= [];
    this.noteUndo.push(change);
    if (this.noteUndo.length > 15) this.noteUndo.shift();
    this.refresh(['archive']);
  }

  studyFiles() {
    const folder = this.app.vault.getAbstractFileByPath(STUDY_NOTES);
    return folder instanceof TFolder ? folder.children.filter(file => file instanceof TFile && file.extension === 'md') : [];
  }

  async createStudyNote(value) {
    const name = clean(value, 120).replace(/\.md$/iu, '');
    if (!name || name === '.' || name === '..' || /[\\/:*?"<>|#\[\]\p{Cc}]/u.test(name)) {
      throw new Error('请输入有效的笔记名称。');
    }
    await this.ensureFolder(STUDY_NOTES);
    const file = await this.app.vault.create(STUDY_NOTES + '/' + name + '.md', '');
    this.noteChange({ file, created: true, after: '' });
    await this.openSource(file.path);
  }

  async moveStudyNoteToTrash(file) {
    await this.ensureFolder(STUDY_TRASH);
    const target = STUDY_TRASH + '/' + randomUUID().slice(0, 8) + ' ' + file.name;
    await this.app.vault.rename(file, target);
  }

  trashFiles() {
    const folder = this.app.vault.getAbstractFileByPath(STUDY_TRASH);
    if (!(folder instanceof TFolder)) return [];
    const out = [];
    const walk = dir => {
      for (const child of dir.children || []) {
        if (child instanceof TFile) out.push(child);
        else if (child instanceof TFolder) walk(child);
      }
    };
    walk(folder);
    return out;
  }

  async emptyStudyTrash() {
    const folder = this.app.vault.getAbstractFileByPath(STUDY_TRASH);
    if (!(folder instanceof TFolder)) {
      new Notice('词屿回收站已经是空的。');
      return 0;
    }
    const files = [];
    const subFolders = [];
    const walk = dir => {
      for (const child of [...(dir.children || [])]) {
        if (child instanceof TFile) files.push(child);
        else if (child instanceof TFolder) {
          walk(child);
          subFolders.push(child);
        }
      }
    };
    walk(folder);
    if (!files.length && !subFolders.length) {
      new Notice('词屿回收站已经是空的。');
      return 0;
    }
    for (const file of files) {
      await this.app.vault.delete(file, true);
    }
    for (const sub of subFolders) {
      try { await this.app.vault.delete(sub, true); } catch {}
    }
    if (Array.isArray(this.noteUndo)) {
      this.noteUndo = this.noteUndo.filter(a => !a?.file?.path?.startsWith(STUDY_TRASH + '/'));
    }
    this.refresh(['archive', 'exams']);
    new Notice(`已清空词屿回收站（共清理 ${files.length} 个文件）。`);
    return files.length;
  }

  async removeStudyNote(file) {
    const original = file.path;
    if (!this.studyFiles().includes(file) && !this.archiveFiles().includes(file)) throw new Error('该笔记不属于词屿管理。');
    await this.moveStudyNoteToTrash(file);
    this.noteChange({ file, restorePath: original });
    new Notice('已移到词屿回收站', {
      action: { label: '撤销', onClick: () => void this.undoNote().catch(reportError) },
    });
  }

  async undoNote() {
    const action = this.noteUndo?.at(-1);
    if (!action) throw new Error('当前没有可撤销的词屿笔记操作。');
    if (this.undoInProgress) return;
    this.undoInProgress = true;
    try {
      const { file } = action;
      if (this.app.vault.getAbstractFileByPath(file.path) !== file) throw new Error('笔记已移除。');
      if (action.restorePath) {
        if (this.app.vault.getAbstractFileByPath(action.restorePath)) throw new Error('原路径已有同名笔记，请先在回收站手动恢复。');
        await this.app.vault.rename(file, action.restorePath);
      } else {
        const editor = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
          .find(view => view.file === file && view.getMode() === 'source')?.editor;
        const verify = current => {
          if (current !== action.after) throw new Error('笔记之后又被编辑过，请使用 Obsidian 的编辑撤销或手动修改。');
        };
        if (action.created) {
          verify(editor ? editor.getValue() : await this.app.vault.read(file));
          await this.moveStudyNoteToTrash(file);
        } else if (editor) {
          verify(editor.getValue());
          editor.replaceRange(action.before, { line: 0, ch: 0 }, editor.offsetToPos(action.after.length));
        } else {
          await this.app.vault.process(file, current => {
            verify(current);
            return action.before;
          });
        }
      }
      if (action.target && action.target.snapshot === action.after) {
        action.target.snapshot = action.before;
        action.target.position = action.initialPosition;
      }
      this.noteUndo.splice(this.noteUndo.indexOf(action), 1);
      this.refresh(['archive', 'lookup']);
      new Notice('已撤销词屿笔记操作。');
    } finally {
      this.undoInProgress = false;
    }
  }

  addCard(entry, source) {
    return this.commit(draft => {
      const key = duplicateKey(entry);
      if (draft.cards.some(card => duplicateKey(card) === key)) {
        throw new Error('生词本中已有同样的原词和释义。');
      }
      const now = Date.now();
      draft.cards.push({
        ...entry, id: randomUUID(), source: source || '', created: now, updated: now,
        due: now, step: -1, reviews: [],
      });
    });
  }

  addCardsBatch(items) {
    return this.commit(draft => {
      const seen = new Set(draft.cards.map(card => duplicateKey(card)));
      let added = 0;
      let skipped = 0;
      const now = Date.now();
      for (const [idx, item] of items.entries()) {
        const entry = entryFields(item.entry || item);
        const source = item.source || '';
        if (!entry.term || !entry.translation) {
          skipped++;
          continue;
        }
        const key = duplicateKey(entry);
        if (seen.has(key)) {
          skipped++;
          continue;
        }
        seen.add(key);
        draft.cards.push({
          ...entry,
          id: randomUUID(),
          source,
          created: now + idx,
          updated: now + idx,
          due: now,
          step: -1,
          reviews: [],
        });
        added++;
      }
      return { added, skipped };
    });
  }

  async quickAddSelection(options) {
    const rawTerm = clean(options?.term || '', MAX_SELECTION);
    if (!rawTerm) throw new Error('请先选中要加入生词本的单词或短语。');
    const context = this.settings.useContext ? clean(options?.context || '', 1200) : '';
    const source = options?.view?.file?.path || this.noteView()?.file?.path || '';

    let entry = null;
    const dictMatch = !isSentenceQuery(rawTerm) ? await this.dictionaries?.findAnyPack(rawTerm, context) : null;
    if (dictMatch) {
      entry = dictMatch.entry;
    } else {
      try {
        const translated = await translateWithModel(
          this.settings,
          rawTerm,
          context,
          undefined,
          false,
          isSentenceQuery(rawTerm)
        );
        entry = entryFields({ ...translated, term: rawTerm, context });
      } catch {
        // 批量收词模式下绝不连环弹窗打断心流：静默按原词与听力原句建卡待补释义
        if (options?.batchSilent) {
          await this.addCard(entryFields({ term: rawTerm, context, translation: '（待补充释义）' }), source);
          return 'saved-fallback';
        }
        // 离线未收录且本机 AI 未开启时，直接弹出预填原词与原句语境的编辑框供补充释义
        this.editEntry(entryFields({ term: rawTerm, context }), saved => this.addCard(saved, source));
        return 'manual';
      }
    }

    const key = duplicateKey(entry);
    if (this.cards.some(card => duplicateKey(card) === key)) {
      new Notice(`「${entry.term}」已在生词本中`);
      return 'duplicate';
    }
    const clip = normalizeAudioClip(options?.audioClip);
    if (clip && !entry.audioClip) entry = entryFields({ ...entry, audioClip: clip });
    await this.addCard(entry, source);
    const shortMeaning = entry.translation.split(/\r?\n/u)[0].slice(0, 36);
    new Notice(`✓ 已加入生词本：${entry.term} — ${shortMeaning}`);
    return 'added';
  }

  editCard(id, entry, source, original = null) {
    const patch = source === undefined ? { ...entry } : { ...entry, source };
    const equal = (a, b) => canonicalStableString(a ?? '') === canonicalStableString(b ?? '');
    if (original) {
      for (const key of Object.keys(patch)) {
        if (equal(patch[key], original[key])) delete patch[key];
      }
    }
    const check = data => {
      const card = data.cards?.find(item => item.id === id);
      if (!card) throw new Error('这张生词卡已删除。');
      if (original && Object.keys(patch).some(key =>
        !equal(card[key], original[key]) && !equal(card[key], patch[key]))) {
        throw new Error('其他窗口已更改相同字段。请复制本次修改并重新打开词条。');
      }
      return card;
    };
    return this.commit(draft => {
      const card = check(draft);
      if (!Object.keys(patch).length) return;
      const next = { ...card, ...patch, updated: Date.now() };
      if (draft.cards.some(other => other.id !== id && duplicateKey(other) === duplicateKey(next))) {
        throw new Error('生词本中已有同样的原词和释义。');
      }
      draft.cards[draft.cards.indexOf(card)] = next;
    }, undefined, original ? check : null);
  }

  async quickArchiveSelection(options) {
    const rawTerm = clean(options?.term || '', MAX_SELECTION);
    if (!rawTerm) throw new Error('请先选中要归档到今日的单词或短语。');
    const context = this.settings.useContext ? clean(options?.context || '', 1200) : '';
    const source = options?.view?.file?.path || this.noteView()?.file?.path || '';

    let entry = null;
    const dictMatch = !isSentenceQuery(rawTerm) ? await this.dictionaries?.findAnyPack(rawTerm, context) : null;
    if (dictMatch) {
      entry = dictMatch.entry;
    } else {
      try {
        const translated = await translateWithModel(
          this.settings,
          rawTerm,
          context,
          undefined,
          false,
          isSentenceQuery(rawTerm)
        );
        entry = entryFields({ ...translated, term: rawTerm, context });
      } catch {
        this.editEntry(entryFields({ term: rawTerm, context }), saved => this.archive(saved, source));
        return 'manual';
      }
    }

    const existingBefore = await this.findArchivedWord?.(entry.term);
    const clip = normalizeAudioClip(options?.audioClip);
    if (clip && !entry.audioClip) entry = entryFields({ ...entry, audioClip: clip });
    await this.archive(entry, source);
    const currentHit = await this.findArchivedWord?.(entry.term);
    if (existingBefore?.isToday) {
      this.notifyArchiveWithJump(`「${entry.term}」已在今日归档中，已合并更新。`, currentHit || existingBefore);
    } else {
      this.notifyArchiveWithJump(`✓ 已归档到今日：${entry.term}`, currentHit);
    }
    return 'archived';
  }

  removeCard(id) {
    let snapshot = null;
    let snapshotIndex = -1;
    return this.commit(draft => {
      snapshotIndex = draft.cards.findIndex(card => card.id === id);
      if (snapshotIndex >= 0) {
        snapshot = structuredClone(draft.cards[snapshotIndex]);
        draft.cards.splice(snapshotIndex, 1);
      }
    }).then(() => {
      if (snapshot) {
        const cloned = structuredClone(snapshot);
        const restoreIdx = snapshotIndex;
        new Notice(`已删除生词「${cloned.term}」`, {
          duration: 7000,
          action: {
            label: '撤销',
            onClick: () => void this.restoreCard(cloned, restoreIdx).catch(reportError),
          },
        });
      }
    });
  }

  restoreCard(card, index = -1) {
    if (!card?.id) return Promise.resolve();
    let restored = false;
    return this.commit(draft => {
      const targetKey = duplicateKey(card);
      if (draft.cards.some(item => item.id === card.id || (targetKey && duplicateKey(item) === targetKey))) return;
      if (index >= 0 && index <= draft.cards.length) draft.cards.splice(index, 0, card);
      else draft.cards.push(card);
      restored = true;
    }).then(() => {
      new Notice(restored ? `已恢复生词「${card.term}」` : `生词本中已存在相同的「${card.term}」，已跳过重复恢复。`);
    });
  }

  removeCardsBatch(ids) {
    const idSet = new Set((ids || []).filter(Boolean));
    if (!idSet.size) return Promise.resolve();
    /** @type {Array<{ index: number; card: any }>} */
    const snapshots = [];
    return this.commit(draft => {
      snapshots.length = 0;
      draft.cards.forEach((card, index) => {
        if (idSet.has(card.id)) snapshots.push({ index, card: structuredClone(card) });
      });
      if (!snapshots.length) return;
      draft.cards = draft.cards.filter(card => !idSet.has(card.id));
    }).then(() => {
      if (!snapshots.length) return;
      const captured = snapshots.map(s => ({ index: s.index, card: structuredClone(s.card) }));
      new Notice(`已批量删除 ${captured.length} 个生词`, {
        duration: 7000,
        action: {
          label: '撤销',
          onClick: () => {
            let restoredCount = 0;
            void this.commit(draft => {
              const existingIds = new Set(draft.cards.map(item => item.id));
              const existingKeys = new Set(draft.cards.map(item => duplicateKey(item)).filter(Boolean));
              for (const snap of captured) {
                const key = duplicateKey(snap.card);
                if (existingIds.has(snap.card.id) || (key && existingKeys.has(key))) continue;
                if (snap.index >= 0 && snap.index <= draft.cards.length) draft.cards.splice(snap.index, 0, snap.card);
                else draft.cards.push(snap.card);
                existingIds.add(snap.card.id);
                if (key) existingKeys.add(key);
                restoredCount++;
              }
            }).then(() => {
              new Notice(restoredCount > 0 ? `已恢复 ${restoredCount} 个生词` : '相关生词已在生词本中存在，已跳过重复恢复。');
            }).catch(reportError);
          },
        },
      });
    });
  }

  promoteCardsDueBatch(ids) {
    const idSet = new Set((ids || []).filter(Boolean));
    if (!idSet.size) return Promise.resolve();
    let promoted = 0;
    const now = Date.now();
    return this.commit(draft => {
      for (const card of draft.cards) {
        if (!idSet.has(card.id)) continue;
        card.due = now;
        card.updated = now;
        promoted++;
      }
    }).then(() => {
      if (promoted > 0) {
        new Notice(`已将 ${promoted} 个生词提前送入今日复习队列`);
      }
    });
  }

  reviewScheduleOptions() {
    return {
      scheduler: this.settings.reviewScheduler === 'classic' ? 'classic' : 'fsrs',
      desiredRetention: Number(this.settings.fsrsDesiredRetention) || FSRS_DEFAULT_RETENTION,
      examTargetDate: clean(this.settings.examTargetDate || '', 20),
    };
  }

  rateCard(id, previousDue, grade, options = {}) {
    let updatedCard = null;
    return this.commit(draft => {
      const index = draft.cards.findIndex(card => card.id === id);
      const card = draft.cards[index];
      if (!card || card.due !== previousDue || (!options?.allowRelearn && card.due > Date.now())) {
        throw new Error('这张卡片的复习状态已变化。');
      }
      if (card.reviews != null && !Array.isArray(card.reviews)) {
        throw new Error('这张卡片的复习记录格式异常，已取消评分并保留原数据。');
      }
      updatedCard = scheduleReview(card, grade, Date.now(), this.reviewScheduleOptions());
      draft.cards[index] = updatedCard;
    }).then(() => updatedCard);
  }

  dueCards() {
    const now = Date.now();
    return this.cards.filter(card => card.due <= now).sort((a, b) => a.due - b.due);
  }

  async ensureFolder(path) {
    const parts = path.split('/');
    for (let index = 1; index <= parts.length; index++) {
      const location = parts.slice(0, index).join('/');
      const existing = this.app.vault.getAbstractFileByPath(location);
      if (existing instanceof TFolder) continue;
      if (existing) throw new Error(`归档路径被文件占用：${location}`);
      try {
        await this.app.vault.createFolder(location);
      } catch (error) {
        if (!(this.app.vault.getAbstractFileByPath(location) instanceof TFolder)) throw error;
      }
    }
  }

  async archive(entry, source) {
    const folder = this.settings.archiveFolder;
    const date = localDay();
    const path = `${folder}/${date}.md`;
    const sourceFile = source ? this.app.vault.getAbstractFileByPath(source) : null;
    const link = sourceFile instanceof TFile && sourceFile.path !== path
      ? this.app.fileManager.generateMarkdownLink(sourceFile, path) : '';
    const renderMarkdownEntry = /** @type {(entry: any, sourceLink?: string, heading?: number, options?: any) => string} */ (/** @type {unknown} */ (markdownEntry));
    const mergeEntry = /** @type {(content: string, entry: any, sourceLink?: string, defaultHeading?: number, options?: any) => { matched: boolean, changed?: boolean, content?: string, blockStart?: number, blockEnd?: number, replacementBlock?: string }} */ (/** @type {unknown} */ (mergeMarkdownWordEntry));
    const makeBody = (/** @type {number} */ blockIndex, /** @type {Set<string> | null} */ existingBlockIds = null) => '\n' + renderMarkdownEntry(entry, link, 2, { archiveBlock: true, blockIndex, existingBlockIds });
    await this.ensureFolder(folder);
    let file = this.app.vault.getAbstractFileByPath(path);
    if (!file) {
      try {
        const createdText = '# ' + date + ' 词汇\n' + makeBody(1);
        file = await this.app.vault.create(path, createdText);
        this.noteChange({ file, created: true, after: createdText });
        return path;
      } catch (error) {
        file = this.app.vault.getAbstractFileByPath(path);
        if (!file) throw error;
      }
    }
    if (!(file instanceof TFile)) throw new Error('归档路径不是 Markdown 文件。');
    const editor = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
      .find(view => view.file === file && view.getMode() === 'source')?.editor;
    const change = { file };
    if (editor) {
      const before = editor.getValue();
      const merged = mergeEntry(before, entry, link, 2, { archiveBlock: true });
      if (merged.matched) {
        if (merged.changed) {
          change.before = before;
          editor.replaceRange(
            merged.replacementBlock ?? '',
            offsetToLineCh(before, merged.blockStart ?? 0),
            offsetToLineCh(before, merged.blockEnd ?? 0)
          );
          change.after = editor.getValue();
          this.noteChange(change);
        }
        return path;
      }
      change.before = before;
      const nextIndex = archiveEntries(before, path).length + 1;
      const existingBlockIds = typeof collectArchiveBlockIds === 'function' ? collectArchiveBlockIds(before) : null;
      const line = editor.lastLine();
      editor.replaceRange('\n' + makeBody(nextIndex, existingBlockIds), { line, ch: editor.getLine(line).length });
      change.after = editor.getValue();
    } else {
      let changed = true;
      await this.app.vault.process(file, text => {
        const merged = mergeEntry(text, entry, link, 2, { archiveBlock: true });
        if (merged.matched) {
          if (!merged.changed) {
            changed = false;
            return text;
          }
          change.before = text;
          change.after = merged.content;
          return merged.content;
        }
        change.before = text;
        const nextIndex = archiveEntries(text, path).length + 1;
        const existingBlockIds = typeof collectArchiveBlockIds === 'function' ? collectArchiveBlockIds(text) : null;
        change.after = text.trimEnd() + '\n' + makeBody(nextIndex, existingBlockIds);
        return change.after;
      });
      if (!changed) return path;
    }
    this.noteChange(change);
    return path;
  }

  async findArchivedWord(term) {
    const targetKey = normalizeWordHeadingKey(term);
    if (!targetKey) return null;
    const files = this.archiveFiles();
    const markdownLeaves = this.app.workspace.getLeavesOfType('markdown') || [];
    const openEditorByPath = new Map();
    for (const leaf of markdownLeaves) {
      const view = leaf?.view;
      if (view?.file?.path && view.getMode?.() === 'source' && view.editor) {
        openEditorByPath.set(view.file.path, view.editor);
      }
    }
    const cache = this._archiveWordIndex || (this._archiveWordIndex = new Map());
    const livePaths = new Set();
    const today = localDay();

    for (const file of files) {
      livePaths.add(file.path);
      const editor = openEditorByPath.get(file.path);
      let entryMap = null;
      if (editor) {
        // 正在编辑中的打开笔记实时解析，不跳过未落盘修改
        try {
          const parsed = archiveEntries(editor.getValue(), file.path);
          entryMap = new Map();
          for (const item of parsed) {
            const k = normalizeWordHeadingKey(item.term);
            if (k && !entryMap.has(k)) entryMap.set(k, item);
          }
        } catch {
          continue;
        }
      } else {
        const mtime = Number(file.stat?.mtime || 0);
        const size = Number(file.stat?.size || 0);
        const cached = cache.get(file.path);
        if (cached && cached.mtime === mtime && cached.size === size && (mtime > 0 || size > 0)) {
          entryMap = cached.byKey;
        } else {
          let content = '';
          try {
            content = this.app.vault.cachedRead
              ? await this.app.vault.cachedRead(file)
              : await this.app.vault.read(file);
          } catch {
            continue;
          }
          const parsed = archiveEntries(content, file.path);
          entryMap = new Map();
          for (const item of parsed) {
            const k = normalizeWordHeadingKey(item.term);
            if (k && !entryMap.has(k)) entryMap.set(k, item);
          }
          if (mtime > 0 || size > 0) {
            cache.set(file.path, { mtime, size, byKey: entryMap });
          }
        }
      }

      const hit = entryMap?.get(targetKey);
      if (hit) {
        return {
          term: hit.term,
          date: file.basename,
          notePath: file.path,
          blockId: hit.blockId || '',
          line: hit.line ?? 0,
          isToday: file.basename === today,
          meaningZh: hit.meaningZh,
          details: hit.details || {},
        };
      }
    }

    // 清理已被删除的归档文件缓存条目
    for (const path of cache.keys()) {
      if (!livePaths.has(path)) cache.delete(path);
    }
    return null;
  }

  async updateArchiveWordMeta(notePath, term, patch = {}) {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!(file instanceof TFile)) throw new Error('找不到对应的每日归档笔记。');
    const roots = Array.isArray(patch.roots)
      ? patch.roots.map(v => clean(v, 300)).filter(Boolean)
      : clean(patch.roots || '', 1200).split(/[；;\n\r]+/u).map(v => v.trim()).filter(Boolean);
    const derivatives = Array.isArray(patch.derivatives)
      ? patch.derivatives.map(v => clean(v, 300)).filter(Boolean)
      : clean(patch.derivatives || '', 1200).split(/[；;\n\r]+/u).map(v => v.trim()).filter(Boolean);
    const updatePayload = { term, roots, derivatives };
    const options = { archiveBlock: true, replaceFields: ['roots', 'derivatives'] };
    const mergeEntry = /** @type {(content: string, entry: any, sourceLink?: string, defaultHeading?: number, options?: any) => { matched: boolean, changed?: boolean, content?: string, blockStart?: number, blockEnd?: number, replacementBlock?: string }} */ (/** @type {unknown} */ (mergeMarkdownWordEntry));
    const editor = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
      .find(view => view.file === file && view.getMode() === 'source')?.editor;
    const change = { file };
    if (editor) {
      const before = editor.getValue();
      const merged = mergeEntry(before, updatePayload, '', 2, options);
      if (!merged.matched) throw new Error(`归档笔记中未找到「${term}」词块。`);
      if (merged.changed) {
        change.before = before;
        editor.replaceRange(
          merged.replacementBlock ?? '',
          offsetToLineCh(before, merged.blockStart ?? 0),
          offsetToLineCh(before, merged.blockEnd ?? 0)
        );
        change.after = editor.getValue();
        this.noteChange(change);
      }
    } else {
      let matched = false;
      let changed = false;
      await this.app.vault.process(file, text => {
        const merged = mergeEntry(text, updatePayload, '', 2, options);
        if (!merged.matched) return text;
        matched = true;
        if (!merged.changed) return text;
        changed = true;
        change.before = text;
        change.after = merged.content;
        return merged.content;
      });
      if (!matched) throw new Error(`归档笔记中未找到「${term}」词块。`);
      if (changed) this.noteChange(change);
    }

    // 同步更新生词本中的同名词条（若有）
    const targetKey = normalizeWordHeadingKey(term);
    if (this.cards.some(card => normalizeWordHeadingKey(card.term) === targetKey)) {
      await this.commit(draft => {
        for (const card of draft.cards) {
          if (normalizeWordHeadingKey(card.term) === targetKey) {
            card.roots = roots;
            card.derivatives = derivatives;
            card.updated = Date.now();
          }
        }
      }, ['vocabulary', 'lookup']);
    }
    this.refresh(['archive', 'lookup']);
    return { roots, derivatives };
  }

  async removeArchiveWordBlock(notePath, term, blockId = '') {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!(file instanceof TFile)) throw new Error('找不到对应的每日归档笔记。');
    const editor = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
      .find(view => view.file === file && view.getMode() === 'source')?.editor;
    const change = { file };
    const conflictMessage = `无法确定「${term}」词块的范围，已停止删除。请检查归档笔记中的同名词条、锚点和代码块。`;
    if (editor) {
      const before = editor.getValue();
      const res = removeMarkdownArchiveBlock(before, term, blockId);
      if (res.ambiguous) throw new Error(conflictMessage);
      if (!res.removed) throw new Error(`未在归档笔记中找到「${term}」词块。`);
      change.before = before;
      editor.setValue(res.content);
      change.after = editor.getValue();
    } else {
      let removed = false;
      let ambiguous = false;
      await this.app.vault.process(file, text => {
        const res = removeMarkdownArchiveBlock(text, term, blockId);
        if (res.ambiguous) {
          ambiguous = true;
          return text;
        }
        if (!res.removed) return text;
        removed = true;
        change.before = text;
        change.after = res.content;
        return res.content;
      });
      if (ambiguous) throw new Error(conflictMessage);
      if (!removed) throw new Error(`未在归档笔记中找到「${term}」词块。`);
    }
    this.noteChange(change);
    if (this.archiveReturnTarget?.path === file.path) {
      this.archiveReturnTarget = null;
    }
    this.refresh(['archive', 'lookup']);
    return true;
  }

  async openArchiveEntry(notePath, term, blockId = '', line = 0, jumpedEntryId = '') {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!(file instanceof TFile)) throw new Error('该每日归档笔记已删除或不在此库中。');

    // 记录跳转前正在阅读的原笔记、视图模式、精确滚动位置与光标行号，方便点完「定位词块」后一键回到原位置
    const prevView = this.app.workspace?.getActiveViewOfType ? this.noteView() : null;
    if (prevView?.file && prevView.file.path !== file.path) {
      const cursor = prevView.editor?.getCursor?.();
      const scrollVal = prevView.currentMode?.getScroll?.();
      const scrollInfo = prevView.editor?.getScrollInfo?.();
      this.archiveReturnTarget = {
        path: prevView.file.path,
        title: prevView.file.basename || prevView.file.name,
        mode: prevView.getMode?.() || 'source',
        scroll: typeof scrollVal === 'number' && Number.isFinite(scrollVal) ? scrollVal : undefined,
        scrollLeft: typeof scrollInfo?.left === 'number' ? scrollInfo.left : undefined,
        scrollTop: typeof scrollInfo?.top === 'number' ? scrollInfo.top : undefined,
        line: Number.isInteger(cursor?.line) ? cursor.line : 0,
        ch: Number.isInteger(cursor?.ch) ? cursor.ch : 0,
        leaf: prevView.leaf || null,
        jumpedEntryId: jumpedEntryId || `${notePath}:${line}`,
      };
    } else if (this.archiveReturnTarget && jumpedEntryId) {
      this.archiveReturnTarget = {
        ...this.archiveReturnTarget,
        jumpedEntryId,
      };
    }

    const baseTarget = file.path.replace(/\.md$/iu, '');
    if (this.app.workspace.openLinkText && (blockId || term)) {
      const anchor = blockId ? `#^${blockId}` : `#${term}`;
      await this.app.workspace.openLinkText(`${baseTarget}${anchor}`, '', false);
    } else {
      await this.app.workspace.getLeaf(false).openFile(file);
    }
    // 若编辑器已打开，精准将光标滚动到该词条块标题行
    const view = (this.app.workspace.getLeavesOfType('markdown') || [])
      .map(leaf => leaf.view)
      .find(v => v?.file === file && v.getMode?.() === 'source');
    if (view?.editor) {
      let targetLine = Number.isInteger(line) && line >= 0 ? line : 0;
      const content = view.editor.getValue?.() || '';
      const hit = archiveEntries(content, file.path)
        .find(item => normalizeWordHeadingKey(item.term) === normalizeWordHeadingKey(term));
      if (hit && Number.isInteger(hit.line)) targetLine = hit.line;
      const safeLine = Math.max(0, Math.min(view.editor.lastLine?.() ?? targetLine, targetLine));
      view.editor.setCursor?.({ line: safeLine, ch: 0 });
      view.editor.scrollIntoView?.({ from: { line: safeLine, ch: 0 }, to: { line: safeLine + 5, ch: 0 } }, true);
    }
    this.refresh(['archive']);
  }

  async returnToArchiveOrigin() {
    const target = this.archiveReturnTarget;
    if (!target?.path) return;
    this.archiveReturnTarget = null;
    const file = this.app.vault.getAbstractFileByPath(target.path);
    if (!(file instanceof TFile)) {
      this.refresh(['archive']);
      throw new Error('原笔记已移动或删除，无法返回。');
    }
    const eState = {};
    if (typeof target.scroll === 'number') eState.scroll = target.scroll;
    if (Number.isInteger(target.line)) eState.line = target.line;

    const reusableLeaf = target.leaf && target.leaf.parent ? target.leaf : null;
    if (reusableLeaf?.openFile) {
      await reusableLeaf.openFile(file, {
        active: true,
        state: target.mode ? { mode: target.mode } : undefined,
        eState,
      });
      this.app.workspace.revealLeaf?.(reusableLeaf);
    } else {
      await this.openSource(target.path);
    }

    const restorePosition = () => {
      const leafView = reusableLeaf?.view?.file === file ? reusableLeaf.view : null;
      const view = leafView
        || (this.app.workspace.getLeavesOfType('markdown') || [])
          .map(leaf => leaf.view)
          .find(v => v?.file === file);
      if (!view) return;
      if (view.editor && Number.isInteger(target.line)) {
        const safeLine = Math.max(0, Math.min(view.editor.lastLine?.() ?? target.line, target.line));
        const pos = { line: safeLine, ch: Number.isInteger(target.ch) ? target.ch : 0 };
        view.editor.setCursor?.(pos);
        if (typeof target.scrollTop === 'number') {
          view.editor.scrollTo?.(target.scrollLeft ?? 0, target.scrollTop);
        } else {
          view.editor.scrollIntoView?.({ from: pos, to: { line: safeLine + 3, ch: 0 } }, true);
        }
      }
      if (typeof target.scroll === 'number') {
        view.currentMode?.applyScroll?.(target.scroll);
      }
    };

    restorePosition();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => restorePosition());
    }
    setTimeout(() => restorePosition(), 60);
    this.refresh(['archive']);
  }

  notifyArchiveWithJump(message, hit) {
    if (typeof document === 'undefined' || !hit?.notePath) {
      new Notice(message, 6000);
      return;
    }
    const frag = document.createDocumentFragment();
    const wrap = document.createElement('div');
    wrap.className = 'ciyu-notice-jump-wrap';
    const textEl = document.createElement('span');
    textEl.textContent = message;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ciyu-notice-jump-btn';
    btn.textContent = `跳转到 ${hit.date} 词块 ↗`;
    let notice;
    btn.addEventListener('click', () => {
      notice?.hide?.();
      void this.openArchiveEntry(hit.notePath, hit.term, hit.blockId, hit.line).catch(reportError);
    });
    wrap.append(textEl, btn);
    frag.appendChild(wrap);
    notice = new Notice(frag, 9000);
  }

  /** @returns {TFile[]} */
  archiveFiles() {
    const folder = this.app.vault.getAbstractFileByPath(this.settings.archiveFolder);
    if (!(folder instanceof TFolder)) return [];
    return folder.children
      .filter(/** @returns {file is TFile} */ file => file instanceof TFile && /^\d{4}-\d{2}-\d{2}\.md$/.test(file.name))
      .sort((a, b) => b.basename.localeCompare(a.basename));
  }

  openSource(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error('来源笔记已删除或不在此库中。');
    return this.app.workspace.getLeaf(false).openFile(file);
  }

  async exportAnki() {
    if (!this.cards.length) throw new Error('生词本为空。');
    const folder = '词屿/导出';
    await this.ensureFolder(folder);
    const now = new Date();
    const clock = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map(value => String(value).padStart(2, '0')).join('');
    const path = `${folder}/生词本-${localDay(now)}-${clock}-${randomUUID().slice(0, 6)}.tsv`;
    await this.app.vault.create(path, ankiTsv(this.cards));
    return path;
  }

  setSpeaking(term) {
    this.spokenTerm = term;
    if (!this.lifecycle?.signal.aborted) this.refresh(['lookup', 'review']);
  }

  stopSpeech() {
    this.cet6Controller?.stopAudioSlice?.();
    this.speechSeq = (this.speechSeq || 0) + 1;
    const oldAudio = this.speechAudio;
    this.speechAudio = null;
    if (oldAudio) {
      try {
        oldAudio.pause();
        oldAudio.src = '';
      } catch {}
    }
    const oldProc = this.speechProcess;
    this.speechProcess = null;
    oldProc?.kill();
    this.currentUtterance = null;
    if (this.webSpeechUsed) window.speechSynthesis?.cancel();
  }

  speak(value, options = {}) {
    const term = clean(value, MAX_SELECTION);
    if (!term) throw new Error('请先输入或选中要朗读的内容。');
    const stop = this.spokenTerm === term && !options.force;
    this.stopSpeech();
    if (stop) {
      this.setSpeaking('');
      return;
    }
    const seq = this.speechSeq;
    const accent = (options.accent || this.settings?.speechAccent) === 'uk' ? 'uk' : 'us';
    const engine = options.engine || this.settings?.speechEngine || 'human';
    const candidates = engine === 'human' ? speechAudioCandidates(term, accent) : [];

    if (candidates.length > 0 && typeof Audio !== 'undefined' && typeof requestUrl === 'function' && typeof Blob !== 'undefined') {
      this.setSpeaking(term);
      void this.speakHumanAudio(term, accent, candidates, seq);
      return;
    }
    this.speakSystem(term, accent, seq);
  }

  async speakHumanAudio(term, accent, candidates, seq) {
    const cacheKey = `${accent}:${term.toLowerCase()}`;
    this.speechAudioCache ??= new Map();
    let objectUrl = this.speechAudioCache.get(cacheKey) || '';
    if (objectUrl) {
      // 真 LRU：命中缓存时将键刷新至 Map 尾部，避免高频词被误淘汰
      this.speechAudioCache?.delete(cacheKey);
      this.speechAudioCache.set(cacheKey, objectUrl);
    }

    if (!objectUrl) {
      for (const candidate of candidates) {
        if (this.speechSeq !== seq || this.lifecycle?.signal.aborted) return;
        let timeoutId = null;
        try {
          const response = await Promise.race([
            requestUrl({ url: candidate.url, method: 'GET', throw: false }),
            new Promise((_, reject) => {
              timeoutId = setTimeout(() => reject(new Error('timeout')), 4500);
            }),
          ]);
          if (this.speechSeq !== seq || this.lifecycle?.signal.aborted) return;
          const headers = response?.headers || {};
          const ctKey = Object.keys(headers).find(k => k.toLowerCase() === 'content-type');
          const contentType = String(ctKey ? headers[ctKey] : '').toLowerCase();
          const buf = response?.arrayBuffer;
          if (response?.status === 200 && buf && buf.byteLength > 256
              && !contentType.includes('json') && !contentType.includes('html') && !contentType.includes('text/')) {
            const blob = new Blob([buf], { type: contentType.includes('audio') ? contentType : 'audio/mpeg' });
            objectUrl = URL.createObjectURL(blob);
            if (this.speechAudioCache.size >= 120) {
              const activeSrc = this.speechAudio?.src || '';
              for (const [oldKey, oldUrl] of this.speechAudioCache.entries()) {
                if (oldUrl && oldUrl === activeSrc) continue;
                this.speechAudioCache.delete(oldKey);
                try { URL.revokeObjectURL(oldUrl); } catch { /* ignore revokeObjectURL error */ }
                break;
              }
            }
            this.speechAudioCache.set(cacheKey, objectUrl);
            break;
          }
        } catch (err) {
          ciyuDiagLog('speech:fetchHumanAudio', err);
        } finally {
          if (timeoutId !== null) clearTimeout(timeoutId);
        }
      }
    }

    if (this.speechSeq !== seq || this.lifecycle?.signal.aborted) return;
    if (!objectUrl) {
      this.speakSystem(term, accent, seq);
      return;
    }

    const audio = new Audio(objectUrl);
    audio.playsInline = true;
    audio.setAttribute?.('playsinline', '');
    this.speechAudio = audio;
    const finish = () => {
      if (this.speechAudio !== audio) return;
      this.speechAudio = null;
      if (this.speechSeq === seq) this.setSpeaking('');
    };
    audio.addEventListener('ended', finish, { once: true });
    audio.addEventListener('error', () => {
      if (this.speechAudio !== audio) return;
      this.speechAudio = null;
      this.speechAudioCache?.delete(cacheKey);
      try { URL.revokeObjectURL(objectUrl); } catch {}
      if (this.speechSeq === seq) this.speakSystem(term, accent, seq);
    }, { once: true });

    try {
      await audio.play();
    } catch (err) {
      if (this.speechAudio !== audio || this.speechSeq !== seq) return;
      const msg = String(err?.message || '');
      if (err?.name === 'AbortError' || /interrupted by a call to pause/iu.test(msg)) {
        finish();
        return;
      }
      this.speechAudio = null;
      this.speakSystem(term, accent, seq);
    }
  }

  availableMacVoices() {
    if (this.macVoices) return this.macVoices;
    try {
      const { execFileSync } = require('child_process');
      const out = execFileSync('/usr/bin/say', ['-v', '?'], { encoding: 'utf8', timeout: 1500 });
      this.macVoices = out.split(/\r?\n/u)
        .map(line => line.match(/^(.+?)\s+[a-z]{2}_[A-Z]{2}\b/u)?.[1]?.trim())
        .filter(Boolean);
    } catch {
      this.macVoices = [];
    }
    return this.macVoices;
  }

  pickMacVoice(term, accent = 'us') {
    const installed = this.availableMacVoices();
    const isHan = /[\p{Script=Han}]/u.test(term);
    const preferred = isHan
      ? ['Tingting (Enhanced)', 'Tingting']
      : accent === 'uk'
      ? ['Jamie (Premium)', 'Serena (Premium)', 'Daniel (Enhanced)', 'Kate (Enhanced)', 'Jamie', 'Serena', 'Daniel']
      : ['Zoe (Premium)', 'Ava (Premium)', 'Allison (Enhanced)', 'Samantha (Enhanced)', 'Nicky', 'Samantha'];
    if (installed.length) {
      const match = preferred.find(name => installed.includes(name));
      if (match) return match;
    }
    return isHan ? 'Tingting' : accent === 'uk' ? 'Daniel' : 'Samantha';
  }

  speakSystem(term, accent = 'us', seq = this.speechSeq) {
    if (this.speechSeq !== seq) return;
    if (detectPlatform().isMacDesktop) {
      const voice = this.pickMacVoice(term, accent);
      this.speakOnMac(term, voice);
      return;
    }
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) {
      this.setSpeaking('');
      throw new Error('此设备没有可用的系统朗读。');
    }
    const utterance = new SpeechSynthesisUtterance(term);
    utterance.lang = /[\p{Script=Han}]/u.test(term) ? 'zh-CN' : accent === 'uk' ? 'en-GB' : 'en-US';
    const finish = () => {
      if (this.currentUtterance !== utterance) return;
      this.currentUtterance = null;
      this.setSpeaking('');
    };
    utterance.onend = finish;
    utterance.onerror = ({ error }) => {
      finish();
      if (!['interrupted', 'canceled'].includes(error)) new Notice('系统朗读失败，请检查系统语音设置。');
    };
    this.currentUtterance = utterance;
    this.webSpeechUsed = true;
    synth.cancel();
    this.setSpeaking(term);
    synth.speak(utterance);
  }

  speakOnMac(term, voice) {
    const { spawn } = require('child_process');
    const args = voice ? ['-v', voice, '-f', '-'] : ['-f', '-'];
    const child = spawn('/usr/bin/say', args, { stdio: ['pipe', 'ignore', 'ignore'] });
    this.speechProcess = child;
    this.setSpeaking(term);
    child.once('error', () => {
      if (this.speechProcess !== child) return;
      this.speechProcess = null;
      this.setSpeaking('');
      new Notice('无法使用 macOS 系统朗读。');
    });
    child.once('close', code => {
      if (this.speechProcess !== child) return;
      this.speechProcess = null;
      if (code && voice) {
        this.speakOnMac(term);
        return;
      }
      this.setSpeaking('');
      if (code) new Notice('系统朗读失败。');
    });
    child.stdin.on('error', () => {});
    child.stdin.end(term + '\n', 'utf8');
  }

  // ==================== 智能伴读 / 原地译文 / 悬停速览委托（实现见 src/word-wise-engine.js） ====================
  auditActiveNote(file) { return CIYU_WORD_WISE_METHODS.auditActiveNote.call(this, file); }
  markWordWiseKnown(term) { return CIYU_WORD_WISE_METHODS.markWordWiseKnown.call(this, term); }
  recordCardEncounter(term, sentence, sourcePath) { return CIYU_WORD_WISE_METHODS.recordCardEncounter.call(this, term, sentence, sourcePath); }
  refreshReadingViewsForWordWise() { return CIYU_WORD_WISE_METHODS.refreshReadingViewsForWordWise.call(this); }
  applyWordWisePostProcess(el, ctx) { return CIYU_WORD_WISE_METHODS.applyWordWisePostProcess.call(this, el, ctx); }
  closeIncidentalReviewPopover() { return CIYU_WORD_WISE_METHODS.closeIncidentalReviewPopover.call(this); }
  openIncidentalReviewPopover(anchorEl, card, word, sentence) { return CIYU_WORD_WISE_METHODS.openIncidentalReviewPopover.call(this, anchorEl, card, word, sentence); }
  writeInPlaceTranslate(editor) { return CIYU_WORD_WISE_METHODS.writeInPlaceTranslate.call(this, editor); }
  extractWordAtClientPoint(x, y) { return CIYU_WORD_WISE_METHODS.extractWordAtClientPoint.call(this, x, y); }
  hideDesktopAltHoverPeek() { return CIYU_WORD_WISE_METHODS.hideDesktopAltHoverPeek.call(this); }
  mountDesktopAltHoverPeek() { return CIYU_WORD_WISE_METHODS.mountDesktopAltHoverPeek.call(this); }
  renderDesktopAltHoverPeek(entry, meta, cx, cy) { return CIYU_WORD_WISE_METHODS.renderDesktopAltHoverPeek.call(this, entry, meta, cx, cy); }
}
module.exports = CiyuPlugin;

function editorContext(editor) {
  const from = editor.getCursor('from').line;
  const to = editor.getCursor('to').line;
  return editor.getRange({ line: from, ch: 0 }, {
    line: Math.min(from + 4, to), ch: editor.getLine(Math.min(from + 4, to)).length,
  });
}

function reportError(error) {
  if (error?.retainedPaths?.length) { new Notice(error.message, 15000); return; }
  if (error?.name !== 'AbortError') new Notice(error?.message || '操作失败，请重试。');
}
