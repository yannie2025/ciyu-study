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

const WORD_WISE_SKIP_TAGS = new Set([
  'CODE', 'PRE', 'A', 'KBD', 'SCRIPT', 'STYLE', 'BUTTON', 'INPUT', 'TEXTAREA',
  'SELECT', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'RUBY', 'RT', 'RP', 'SVG', 'MATH',
]);
const AUDIT_STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'are', 'was', 'were',
  'been', 'has', 'had', 'not', 'but', 'you', 'your', 'they', 'their', 'them', 'she',
  'her', 'his', 'him', 'its', 'our', 'who', 'what', 'when', 'where', 'which', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'into', 'about', 'over', 'after',
  'before', 'more', 'most', 'some', 'such', 'than', 'then', 'there', 'here', 'also',
  'only', 'just', 'very', 'much', 'many', 'make', 'made', 'like', 'time', 'well',
  'even', 'back', 'good', 'each', 'both', 'other', 'does', 'did', 'done', 'being',
]);

function compactWordWiseGloss(rawTranslation) {
  const first = String(rawTranslation || '')
    .split(/\r?\n/u)
    .map(s => s.trim())
    .find(Boolean) || '';
  if (!first) return '';
  const body = first
    .replace(/^(?:n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|art|num|int|aux|modal|pl|abbr)\.\s*/iu, '')
    .replace(/^\[[^\]]+\]\s*/u, '')
    .replace(/[（(][^）)]*[）)]/gu, '')
    .split(/[,，;；、]/u)[0]
    .trim();
  if (!body) return '';
  return body.length > 6 ? body.slice(0, 6) : body;
}

function shouldAnnotateWordWise(word, level, cardMap, metaMap, knownSet = null) {
  if (!level || level === 'off') return false;
  const low = String(word || '').toLowerCase();
  if (!/^[a-z]{4,24}$/u.test(low)) return false;
  if (knownSet && knownSet.has(low)) return false;
  const card = cardMap?.get(low);
  if (card) {
    const stability = Number(card.fsrs?.stability || 0);
    const dueSoon = Number(card.due || Infinity) <= Date.now() + 86_400_000;
    // 已稳定掌握（stability >= 21 天）且尚未临近到期的词不再标注；临近到期则保留以便偶遇复习
    if (stability >= 21 && !dueSoon) return false;
    return true;
  }
  if (level === 'vocab') return false;
  const rec = metaMap?.[low];
  if (!Array.isArray(rec) || rec.length < 3) return false;
  const [collinsStar, examMask, freqRank] = rec;
  if (collinsStar >= 5 || (freqRank > 0 && freqRank <= 1200) || (examMask & 1) !== 0) return false;
  if (level === 'cet6') {
    return (examMask & (8 | 16 | 32 | 64 | 128 | 256)) !== 0 && (examMask & (1 | 2 | 4)) === 0;
  }
  if (level === 'cet4') {
    return (examMask & (4 | 8 | 16 | 32 | 64 | 128 | 256)) !== 0;
  }
  return false;
}

function analyzeEnglishNoteReadability(content, cards = [], metaMap = null, notePath = '', noteTitle = '') {
  const stripped = String(content || '')
    .replace(/^---[\s\S]*?---\r?\n/u, ' ')
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/`[^`]+`/gu, ' ')
    .replace(/https?:\/\/\S+/giu, ' ')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/gu, '$2')
    .replace(/\[\[([^\]]+)\]\]/gu, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, ' ');
  const tokens = stripped.match(/[A-Za-z][A-Za-z'-]{2,32}/gu) || [];
  if (tokens.length < 40) return null;

  const cardByNorm = new Map();
  const now = Date.now();
  for (const c of Array.isArray(cards) ? cards : []) {
    const k = dictionaryKey(c?.term || '');
    if (k) cardByNorm.set(k, c);
  }

  const unique = new Set();
  const dueInNote = new Set();
  const advancedNew = new Set();
  for (const raw of tokens) {
    const low = raw.toLowerCase().replace(/^'+|'+$/gu, '');
    if (!/^[a-z]{3,28}$/u.test(low)) continue;
    unique.add(low);
    if (AUDIT_STOP_WORDS.has(low)) continue;
    const card = cardByNorm.get(low);
    if (card) {
      const stability = Number(card.fsrs?.stability || 0);
      if (card.due <= now || stability < 14) dueInNote.add(low);
      continue;
    }
    if (metaMap && Array.isArray(metaMap[low])) {
      const [star, mask, rank] = metaMap[low];
      const isAdvExam = (mask & (8 | 16 | 32 | 64 | 128 | 256)) !== 0 && (mask & (1 | 2)) === 0;
      const isRare = (star > 0 && star <= 3) && (rank === 0 || rank > 3500);
      if (isAdvExam || isRare) advancedNew.add(low);
    }
  }
  return {
    notePath,
    noteTitle,
    wordCount: tokens.length,
    uniqueCount: unique.size,
    dueVocabCount: dueInNote.size,
    advancedNewCount: advancedNew.size,
  };
}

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

module.exports = class CiyuPlugin extends Plugin {
  async onload() {
    const initialRaw = await this.loadData();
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
      if (this.lifecycle.signal.aborted) return;
      const primary = WORD_PACKS.find(pack => pack.id === this.settings.dictionaryPacks[0]);
      if (primary) void this.dictionaries.load(primary.id).catch(err => ciyuDiagLog('init:dictLoad', err));
      void this.cet6Controller.syncVaultFiles().catch(err => ciyuDiagLog('init:cet6Sync', err));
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
    void this.cet6Controller?.loadExamProgress?.().catch(err => ciyuDiagLog('init:examProgressLoad', err));
    this.speechAudioCache = new Map();
    this.speechSeq = 0;
    this.speechAudio = null;
    this.macVoices = null;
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
        await this.vocabImporter.openModal('paste_list');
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
      this.cet6Controller.subView = 'bank';
      return this.showStudy('exams').catch(reportError);
    } });
    this.addCommand({ id: 'open-cet6-listening', name: '启动六级听力自查', callback: async () => {
      await this.cet6Controller.switchExamLevel('cet6');
      await this.showStudy('exams');
      await this.cet6Controller.openListeningSelfCheck();
    } });
    this.addCommand({ id: 'open-cet6-wide-listening', name: '在主阅读区打开六级听力自查（双栏宽屏）', callback: async () => {
      await this.cet6Controller.switchExamLevel('cet6');
      return this.openWideCet6Workspace('listening').catch(reportError);
    } });
    this.addCommand({ id: 'open-cet4-listening', name: '启动四级听力自查', callback: async () => {
      await this.cet6Controller.switchExamLevel('cet4');
      await this.showStudy('exams');
      await this.cet6Controller.openListeningSelfCheck();
    } });
    this.addCommand({ id: 'open-cet4-wide-listening', name: '在主阅读区打开四级听力自查（双栏宽屏）', callback: async () => {
      await this.cet6Controller.switchExamLevel('cet4');
      return this.openWideCet6Workspace('listening').catch(reportError);
    } });
    this.addCommand({ id: 'open-cet6-mistakes', name: '打开六级错题本', callback: async () => {
      this.cet6Controller.subView = 'mistakes';
      await this.showStudy('exams');
      this.cet6Controller.notify();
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
    this.registerDomEvent(document, 'contextmenu', event => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      if (!target.closest('.markdown-preview-view, .markdown-source-view')) return;
      if (!detectPlatform().isMacDesktop || typeof Menu === 'undefined') return;
      const menu = new Menu();
      menu.addItem(item => {
        item
          .setTitle('词屿：识别图片中的单词')
          .setIcon('search')
          .onClick(() => {
            void this.ocrImageElement(target).catch(reportError);
          });
      });
      menu.showAtMouseEvent(event);
    });
    const hasActiveTextSelection = () => {
      try {
        const sel = document.getSelection?.();
        return Boolean(sel && !sel.isCollapsed && sel.toString().trim());
      } catch {
        return true;
      }
    };
    this.registerDomEvent(document, 'mouseup', event => {
      if (!hasActiveTextSelection()) return;
      window.requestAnimationFrame(() => {
        if (!this.lifecycle.signal.aborted) this.showSelectionButton(event);
      });
    });
    this.registerDomEvent(document, 'dblclick', event => {
      if (!hasActiveTextSelection()) return;
      window.requestAnimationFrame(() => {
        if (!this.lifecycle.signal.aborted) this.showSelectionButton(event);
      });
    });
    this.registerDomEvent(document, 'mousedown', event => {
      if (!this.selectionButton?.contains(event.target)) this.removeReadingButton();
    });
    this.registerDomEvent(document, 'keydown', event => {
      if (event.key === 'Escape') this.removeReadingButton();
    });
    this.registerDomEvent(document, 'selectionchange', () => {
      if (!this.selectionButton) return;
      if (this.selectionView) {
        if (this.selectionView.getMode() === 'preview' && !this.selectionIn(this.selectionView)?.term) {
          this.removeReadingButton();
        }
      } else {
        const sel = document.getSelection();
        if (!sel || sel.isCollapsed || !sel.toString().trim()) {
          this.removeReadingButton();
        }
      }
    });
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

  onunload() {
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
      this._debouncedSaveTimer = null;
    }
    if (this._transCacheSaveTimer) {
      globalThis.clearTimeout(this._transCacheSaveTimer);
      this._transCacheSaveTimer = null;
    }
    void this.flushPendingSave().catch(err => ciyuDiagLog('unload:flushSave', err));
    void this.flushTranslationCache().catch(err => ciyuDiagLog('unload:flushTransCache', err));
    void this.cet6Controller?.flushExamProgress?.().catch(err => ciyuDiagLog('unload:flushExamProgress', err));
    this.lifecycle?.abort();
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

  async _saveWithConflictMerge(draft) {
    let finalToSave = draft;
    if (typeof this.loadData === 'function' && this._lastBaseData) {
      let diskRaw = null;
      try {
        diskRaw = await this.loadData();
      } catch (err) {
        ciyuDiagLog('sync:loadBeforeSave', err);
      }
      if (diskRaw && typeof diskRaw === 'object' && Number(diskRaw.version || 1) <= 1) {
        const diskSig = computeDataQuickSig(diskRaw);
        if (diskSig !== this._lastWrittenDiskSig && diskSig !== this._lastLoadedDiskSig) {
          finalToSave = mergePersistedData(this._lastBaseData, draft, initialData(diskRaw));
          ciyuDiagLog('sync:mergedExternalData', `cards=${finalToSave.cards.length}, mistakes=${finalToSave.mistakes.length}`);
        }
      }
    }
    await this.saveData(finalToSave);
    this._lastWrittenDiskSig = computeDataQuickSig(finalToSave);
    this._lastBaseData = structuredClone(finalToSave);
    return finalToSave;
  }

  commit(change, panels = ['vocabulary', 'review', 'lookup']) {
    const operation = this.pending.then(async () => {
      if (this._debouncedSaveTimer) {
        globalThis.clearTimeout(this._debouncedSaveTimer);
        this._debouncedSaveTimer = null;
      }
      const queuedCount = this._pendingDebouncedChanges?.length || 0;
      const draft = structuredClone(this.data);
      const result = change(draft);
      const saved = await this._saveWithConflictMerge(draft);
      // 并发保护：若写盘期间又有新 commitDebounced 到达，保留并重放到最新 saved，绝不冲掉新修改
      const arrivedWhileSaving = (this._pendingDebouncedChanges || []).slice(queuedCount);
      for (const fn of arrivedWhileSaving) {
        try { fn(saved); } catch (err) { ciyuDiagLog('commit:replayDebounced', err); }
      }
      this._pendingDebouncedChanges = arrivedWhileSaving;
      this._debouncedSaveDirty = arrivedWhileSaving.length > 0;
      this.data = saved;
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
    this._pendingDebouncedChanges ??= [];
    this._pendingDebouncedChanges.push(change);
    this._debouncedSaveDirty = true;
    this.refresh(panels);
    if (this._debouncedSaveTimer) {
      globalThis.clearTimeout(this._debouncedSaveTimer);
    }
    this._debouncedSaveTimer = globalThis.setTimeout(() => {
      this._debouncedSaveTimer = null;
      void this.flushPendingSave().catch(err => ciyuDiagLog('commitDebounced:flush', err));
    }, Math.max(80, delayMs));
    return result;
  }

  flushPendingSave() {
    if (!this._debouncedSaveDirty) return this.pending;
    this._debouncedSaveDirty = false;
    if (this._debouncedSaveTimer) {
      globalThis.clearTimeout(this._debouncedSaveTimer);
      this._debouncedSaveTimer = null;
    }
    const operation = this.pending.then(async () => {
      const batch = (this._pendingDebouncedChanges || []).splice(0);
      const snapshot = structuredClone(this.data);
      try {
        const saved = await this._saveWithConflictMerge(snapshot);
        if (saved !== snapshot) {
          this.data = saved;
          this.refresh(['vocabulary', 'review', 'exams']);
        }
      } catch (err) {
        this._pendingDebouncedChanges = [...batch, ...(this._pendingDebouncedChanges || [])];
        this._debouncedSaveDirty = this._pendingDebouncedChanges.length > 0;
        ciyuDiagLog('flushPendingSave:save', err);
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
        if (item?.k && item?.v) {
          const cachedTerm = item.v?.term || '';
          const cachedTrans = item.v?.translation || '';
          if (cachedTerm && cachedTrans && typeof isValidTranslationOutput === 'function') {
            const zhToEn = typeof isChineseSourceText === 'function' ? isChineseSourceText(cachedTerm) : false;
            const checkValidTranslation = /** @type {(term: string, translation: string, zhToEn?: boolean) => boolean} */ (/** @type {unknown} */ (isValidTranslationOutput));
            if (!checkValidTranslation(cachedTerm, cachedTrans, zhToEn)) continue;
          }
          this.modelCache.set(item.k, item.v);
        }
      }
    }
    if (parsed && Array.isArray(parsed.lines)) {
      this.sentenceLineCache ??= new Map();
      for (const item of parsed.lines.slice(-300)) {
        if (item?.k && typeof item?.v === 'string') {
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
    const entries = Array.from(this.modelCache.entries())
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
    this.cet6Controller.notify();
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

  mountSelectionPill(selected, point, view = null) {
    this.removeReadingButton();
    const button = document.body.createDiv({
      cls: 'ciyu-ui ciyu-selection-button',
    });
    button.setAttribute('role', 'group');
    button.setAttribute('aria-label', '词屿划词快捷栏');
    const lookupBtn = button.createEl('button', {
      cls: 'ciyu-selection-pill-action',
      attr: { type: 'button', title: '打开词屿释义浮窗（按住 ⌥/Alt 划词可直出）' },
    });
    lookupBtn.append(CiyuUI.createIcon('languages', 'sm'));
    lookupBtn.createSpan({ text: '翻译' });

    const quickArchiveBtn = button.createEl('button', {
      cls: 'ciyu-selection-pill-action ciyu-selection-pill-action--archive',
      attr: { type: 'button', title: '不打开浮窗，直接归档到今日笔记' },
    });
    quickArchiveBtn.append(CiyuUI.createIcon('calendar-plus', 'sm'));
    quickArchiveBtn.createSpan({ text: '归档' });

    const quickAddBtn = button.createEl('button', {
      cls: 'ciyu-selection-pill-action ciyu-selection-pill-action--add',
      attr: { type: 'button', title: '不打开浮窗，自动查词库并直接加入生词本' },
    });
    quickAddBtn.append(CiyuUI.createIcon('bookmark', 'sm'));
    quickAddBtn.createSpan({ text: '+ 生词' });

    const speakBtn = button.createEl('button', {
      cls: 'ciyu-selection-pill-action ciyu-selection-pill-action--icon',
      attr: { type: 'button', title: '朗读选中词句', 'aria-label': '朗读选中词句' },
    });
    speakBtn.append(CiyuUI.createIcon('volume-2', 'sm'));

    const pillEstW = 248;
    const pillEstH = 36;
    const hasRect = point && typeof point.top === 'number' && typeof point.bottom === 'number';
    const centerX = hasRect && typeof point.centerX === 'number'
      ? point.centerX - pillEstW / 2
      : (point?.x ?? 24);
    const x = Math.max(8, Math.min(window.innerWidth - pillEstW - 8, Math.round(centerX)));
    // 默认锚定在选区正上方 8px 避开下方阅读流，顶部空间不足时自动翻折到选区下方
    const preferTop = hasRect ? point.top - pillEstH - 8 : (point?.y ?? 64) - pillEstH - 12;
    const fallbackBottom = hasRect ? point.bottom + 8 : (point?.y ?? 24) + 10;
    const y = preferTop >= 10
      ? Math.round(preferTop)
      : Math.max(8, Math.min(window.innerHeight - pillEstH - 8, Math.round(fallbackBottom)));

    button.style.left = x + 'px';
    button.style.top = y + 'px';
    button.addEventListener('mousedown', mouse => mouse.preventDefault());
    button.addEventListener('mouseup', mouse => mouse.stopPropagation());
    lookupBtn.addEventListener('click', () => {
      this.removeReadingButton();
      this.lookup({ ...selected, point: { x, y: hasRect ? point.bottom + 6 : y + pillEstH + 6 } });
    });
    quickArchiveBtn.addEventListener('click', () => {
      this.removeReadingButton();
      void this.quickArchiveSelection(selected).catch(reportError);
    });
    quickAddBtn.addEventListener('click', () => {
      this.removeReadingButton();
      void this.quickAddSelection(selected).catch(reportError);
    });
    speakBtn.addEventListener('click', () => {
      void Promise.resolve(this.speak(selected.term)).catch(reportError);
    });
    this.selectionButton = button;
    this.selectionView = view;
  }

  showSelectionPillForProse(term, context, rect, audioClip = null, examSourceLabel = '') {
    if (this.selectionPopup) {
      this.removeReadingButton();
      return;
    }
    const cleaned = String(term || '').trim();
    if (!cleaned) return;
    const point = rect
      ? { x: rect.left, y: rect.bottom, top: rect.top, bottom: rect.bottom, centerX: rect.left + rect.width / 2 }
      : { x: window.innerWidth / 2 - 110, y: window.innerHeight / 3 };
    this._lastProsePillStamp = Date.now();
    this.mountSelectionPill({
      term: cleaned,
      context: context || cleaned,
      view: null,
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
    if (this.selectionPopup?.host?.contains(targetEl)) return;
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
    const rect = domSel && domSel.rangeCount > 0 && !domSel.isCollapsed
      ? domSel.getRangeAt(0).getBoundingClientRect()
      : null;
    const point = rect && rect.width
      ? { x: rect.left, y: rect.bottom, top: rect.top, bottom: rect.bottom, centerX: rect.left + rect.width / 2 }
      : { x: event.clientX, y: event.clientY };
    // 按住 Option/Alt 划词直出释义浮窗（零点击模式）
    if (event.altKey) {
      this.lookup({ ...selected, point: { x: point.x, y: point.y } });
      return;
    }
    this.mountSelectionPill(selected, point, view);
  }

  removeReadingButton() {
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
    modal.cleanup = () => this.entryModals.delete(modal);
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
        const fromPos = offsetToLineCh(before, merged.blockStart);
        const toPos = offsetToLineCh(before, merged.blockEnd);
        target.editor.replaceRange(merged.replacementBlock, fromPos, toPos);
        target.snapshot = target.editor.getValue();
        if (target.position && target.editor.posToOffset && target.editor.offsetToPos) {
          const curOffset = target.editor.posToOffset(target.position);
          if (curOffset >= merged.blockEnd) {
            const delta = merged.replacementBlock.length - (merged.blockEnd - merged.blockStart);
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
          merged.replacementBlock,
          offsetToLineCh(before, merged.blockStart),
          offsetToLineCh(before, merged.blockEnd)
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

  editCard(id, entry, source) {
    return this.commit(draft => {
      const index = draft.cards.findIndex(card => card.id === id);
      if (index < 0) throw new Error('这张生词卡已删除。');
      if (draft.cards.some(card => card.id !== id && duplicateKey(card) === duplicateKey(entry))) {
        throw new Error('生词本中已有同样的原词和释义。');
      }
      draft.cards[index] = { ...draft.cards[index], ...entry, updated: Date.now() };
      if (source !== undefined) draft.cards[index].source = source;
    });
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
    const snapshot = this.cards.find(card => card.id === id);
    const snapshotIndex = this.cards.findIndex(card => card.id === id);
    return this.commit(draft => {
      draft.cards = draft.cards.filter(card => card.id !== id);
    }).then(() => {
      if (snapshot) {
        const cloned = structuredClone(snapshot);
        new Notice(`已删除生词「${cloned.term}」`, {
          duration: 7000,
          action: {
            label: '撤销',
            onClick: () => void this.restoreCard(cloned, snapshotIndex).catch(reportError),
          },
        });
      }
    });
  }

  restoreCard(card, index = -1) {
    if (!card?.id) return Promise.resolve();
    return this.commit(draft => {
      if (draft.cards.some(item => item.id === card.id)) return;
      if (index >= 0 && index <= draft.cards.length) {
        draft.cards.splice(index, 0, card);
      } else {
        draft.cards.push(card);
      }
    }).then(() => {
      new Notice(`已恢复生词「${card.term}」`);
    });
  }

  removeCardsBatch(ids) {
    const idSet = new Set((ids || []).filter(Boolean));
    if (!idSet.size) return Promise.resolve();
    const snapshots = [];
    this.cards.forEach((card, index) => {
      if (idSet.has(card.id)) snapshots.push({ index, card: structuredClone(card) });
    });
    if (!snapshots.length) return Promise.resolve();
    return this.commit(draft => {
      draft.cards = draft.cards.filter(card => !idSet.has(card.id));
    }).then(() => {
      new Notice(`已批量删除 ${snapshots.length} 个生词`, {
        duration: 7000,
        action: {
          label: '撤销',
          onClick: () => void this.commit(draft => {
            const existingIds = new Set(draft.cards.map(item => item.id));
            for (const snap of snapshots) {
              if (existingIds.has(snap.card.id)) continue;
              if (snap.index >= 0 && snap.index <= draft.cards.length) {
                draft.cards.splice(snap.index, 0, snap.card);
              } else {
                draft.cards.push(snap.card);
              }
              existingIds.add(snap.card.id);
            }
          }).then(() => {
            new Notice(`已恢复 ${snapshots.length} 个生词`);
          }).catch(reportError),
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
    const makeBody = blockIndex => '\n' + renderMarkdownEntry(entry, link, 2, { archiveBlock: true, blockIndex });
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
            merged.replacementBlock,
            offsetToLineCh(before, merged.blockStart),
            offsetToLineCh(before, merged.blockEnd)
          );
          change.after = editor.getValue();
          this.noteChange(change);
        }
        return path;
      }
      change.before = before;
      const nextIndex = archiveEntries(before, path).length + 1;
      const line = editor.lastLine();
      editor.replaceRange('\n' + makeBody(nextIndex), { line, ch: editor.getLine(line).length });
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
        change.after = text.trimEnd() + '\n' + makeBody(nextIndex);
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
          merged.replacementBlock,
          offsetToLineCh(before, merged.blockStart),
          offsetToLineCh(before, merged.blockEnd)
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
    const removeArchiveBlock = /** @type {(content: string, term: string, blockId?: string) => { removed: boolean, content: string }} */ (/** @type {unknown} */ (removeMarkdownArchiveBlock));
    if (editor) {
      const before = editor.getValue();
      const res = removeArchiveBlock(before, term, blockId);
      if (!res.removed) throw new Error(`未在归档笔记中找到「${term}」词块。`);
      change.before = before;
      editor.setValue(res.content);
      change.after = editor.getValue();
    } else {
      let removed = false;
      await this.app.vault.process(file, text => {
        const res = removeArchiveBlock(text, term, blockId);
        if (!res.removed) return text;
        removed = true;
        change.before = text;
        change.after = res.content;
        return res.content;
      });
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
    await this.app.vault.adapter.write(path, ankiTsv(this.cards));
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
      this.speechAudioCache.delete(cacheKey);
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
      this.speechAudioCache.delete(cacheKey);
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

  async auditActiveNote(file) {
    if (!(file instanceof TFile) || file.extension !== 'md') return null;
    if (this.settings.archiveFolder && file.path.startsWith(this.settings.archiveFolder + '/')) return null;
    const mtime = Number(file.stat?.mtime || 0);
    const cache = this._noteAuditCache;
    if (cache && cache.path === file.path && cache.mtime === mtime && cache.cardCount === this.cards.length) {
      return cache.result;
    }
    let content = '';
    try {
      content = this.app.vault.cachedRead
        ? await this.app.vault.cachedRead(file)
        : await this.app.vault.read(file);
    } catch {
      return null;
    }
    const metaMap = await this.dictionaries?.loadWordMeta?.().catch(() => null);
    const result = analyzeEnglishNoteReadability(content, this.cards, metaMap, file.path, file.basename || file.name);
    this._noteAuditCache = { path: file.path, mtime, cardCount: this.cards.length, result };
    return result;
  }

  async markWordWiseKnown(term) {
    const low = dictionaryKey(String(term || ''));
    if (!low || !/^[a-z]{3,32}$/u.test(low)) return false;
    // 0ms 立即在所有已打开阅读视图（含独立 Popout 窗口）中拆除该词的 <ruby> 注释，无需等待整页重排
    try {
      /** @type {Set<Document>} */
      const openDocs = new Set();
      if (typeof document !== 'undefined') openDocs.add(document);
      this.app?.workspace?.iterateAllLeaves?.(leaf => {
        const d = leaf?.view?.containerEl?.ownerDocument;
        if (d) openDocs.add(d);
      });
      for (const doc of openDocs) {
        const rubies = doc.querySelectorAll('.ciyu-ww-ruby[data-ciyu-word]');
        for (const ruby of rubies) {
          if (!isDomElement(ruby)) continue;
          if (String(ruby.dataset?.ciyuWord || '').toLowerCase() === low) {
            const text = doc.createTextNode(ruby.dataset.ciyuWord || low);
            ruby.parentNode?.replaceChild(text, ruby);
          }
        }
      }
    } catch (err) { ciyuDiagLog('wordWise:removeRubyDom', err); }
    const existing = new Set((this.settings.wordWiseKnownWords || []).map(w => String(w).toLowerCase()));
    if (!existing.has(low)) {
      await this.commit(draft => {
        const cur = Array.isArray(draft.settings.wordWiseKnownWords) ? draft.settings.wordWiseKnownWords : [];
        if (!cur.includes(low)) draft.settings.wordWiseKnownWords = [...cur.slice(-1999), low];
      }, ['settings']);
    }
    new Notice(`已将「${low}」标为已掌握，伴读将不再标注`, 2800);
    return true;
  }

  async recordCardEncounter(term, sentence, sourcePath) {
    const norm = dictionaryKey(String(term || ''));
    const cleanSent = clean(sentence, 420);
    const cleanSrc = clean(sourcePath, 300);
    if (!norm || (!cleanSent && !cleanSrc)) return null;
    const match = this.cards.find(c => dictionaryKey(c.term) === norm);
    if (!match) return null;
    // 若与初遇来源完全相同且句首一致则无需重复记录
    const initSrc = clean(match.source, 300).toLowerCase();
    const initSent = clean(match.context, 420).toLowerCase().slice(0, 80);
    const newSrcLow = cleanSrc.toLowerCase();
    const newSentLow = cleanSent.toLowerCase().slice(0, 80);
    if (newSrcLow === initSrc && (!newSentLow || newSentLow === initSent)) return null;
    const existing = normalizeCardEncounters(match.encounters);
    const sig = `${newSrcLow}::${newSentLow}`;
    if (existing.some(e => `${e.source.toLowerCase()}::${e.sentence.toLowerCase().slice(0, 80)}` === sig)) {
      return null;
    }
    const nextEncounters = normalizeCardEncounters([
      { sentence: cleanSent, source: cleanSrc, at: Date.now() },
      ...existing,
    ]);
    await this.commit(draft => {
      const target = draft.cards.find(c => c.id === match.id);
      if (target) target.encounters = nextEncounters;
    }, ['vocabulary', 'review']);
    const totalCount = nextEncounters.length + 1;
    if (typeof CiyuUI !== 'undefined' && typeof CiyuUI.showCiyuToast === 'function') {
      CiyuUI.showCiyuToast(`第 ${totalCount} 次在库内遇见「${match.term}」· 已收录新语境`, {
        tone: 'info',
        duration: 2800,
      });
    }
    return totalCount;
  }

  refreshReadingViewsForWordWise() {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown') || []) {
      try {
        leaf.view?.previewMode?.rerender?.(true);
      } catch (err) { ciyuDiagLog('wordWise:rerender', err); }
    }
  }

  async applyWordWisePostProcess(el, ctx) {
    const level = this.settings?.wordWiseLevel || 'off';
    if (level === 'off' || !el || el.closest?.('.ciyu-ui')) return;
    const srcPath = String(ctx?.sourcePath || '');
    if (srcPath && this.settings.archiveFolder && srcPath.startsWith(this.settings.archiveFolder + '/')) return;

    const cardMap = new Map();
    for (const c of this.cards || []) {
      const k = dictionaryKey(c?.term || '');
      if (k) cardMap.set(k, c);
    }
    const metaMap = level === 'vocab' ? null : await this.dictionaries?.loadWordMeta?.().catch(() => null);
    if (this.lifecycle?.signal.aborted || !el.isConnected) return;

    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue || '';
      if (!/[A-Za-z]{4,}/u.test(val)) continue;
      let parent = node.parentElement;
      let skip = false;
      while (parent && parent !== el) {
        if (
          WORD_WISE_SKIP_TAGS.has(parent.tagName)
          || parent.classList?.contains('math')
          || parent.classList?.contains('MathJax')
          || parent.classList?.contains('ciyu-ui')
          || parent.classList?.contains('ciyu-ww-ruby')
        ) {
          skip = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (!skip) textNodes.push(node);
    }
    if (!textNodes.length) return;

    const seenInBlock = new Set();
    let annotatedCount = 0;
    const MAX_PER_BLOCK = 40;
    const knownSet = new Set(
      (this.settings?.wordWiseKnownWords || []).map(w => String(w || '').toLowerCase())
    );
    const candidateWords = new Set();
    for (const tn of textNodes) {
      const matches = (tn.nodeValue || '').match(/\b[A-Za-z]{4,24}\b/gu) || [];
      for (const w of matches) {
        const low = w.toLowerCase();
        if (shouldAnnotateWordWise(low, level, cardMap, metaMap, knownSet)) candidateWords.add(low);
      }
    }
    if (!candidateWords.size) return;

    const glossByWord = new Map();
    for (const low of candidateWords) {
      const card = cardMap.get(low);
      if (card?.translation) {
        const g = compactWordWiseGloss(card.translation);
        if (g) { glossByWord.set(low, g); continue; }
      }
      const hit = await this.dictionaries?.findAnyPack?.(low, '').catch(() => null);
      if (this.lifecycle?.signal.aborted || !el.isConnected) return;
      const g = compactWordWiseGloss(hit?.entry?.translation || '');
      if (g) glossByWord.set(low, g);
    }
    if (!glossByWord.size) return;

    for (const tn of textNodes) {
      if (annotatedCount >= MAX_PER_BLOCK) break;
      if (!tn.parentNode) continue;
      const text = tn.nodeValue || '';
      const re = /\b([A-Za-z]{4,24})\b/gu;
      let lastIndex = 0;
      let m;
      let replaced = false;
      const frag = document.createDocumentFragment();
      while ((m = re.exec(text)) !== null) {
        const word = m[1];
        const low = word.toLowerCase();
        const gloss = glossByWord.get(low);
        if (!gloss || seenInBlock.has(low) || annotatedCount >= MAX_PER_BLOCK) continue;
        if (m.index > lastIndex) frag.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
        const card = cardMap.get(low);
        const nowTs = Date.now();
        const cardMetrics = card && typeof cardMemoryMetrics === 'function' ? cardMemoryMetrics(card, nowTs) : null;
        const isIncidentalDue = Boolean(
          card && (
            Number(card.due || 0) <= nowTs + 86_400_000
            || (cardMetrics?.retrievability !== null && cardMetrics?.retrievability !== undefined && cardMetrics.retrievability < 0.82)
          )
        );
        const ruby = document.createElement('ruby');
        ruby.className = isIncidentalDue ? 'ciyu-ww-ruby ciyu-ww-ruby--incidental' : 'ciyu-ww-ruby';
        ruby.dataset.ciyuWord = word;
        if (isIncidentalDue && card) {
          ruby.dataset.ciyuCardId = card.id;
          ruby.title = '偶遇复习 · 点击直接确认记住或模糊，推进 FSRS 记忆曲线';
        }
        const base = document.createElement('span');
        base.className = 'ciyu-ww-base';
        base.textContent = word;
        const rt = document.createElement('rt');
        rt.className = 'ciyu-ww-rt';
        rt.textContent = gloss;
        ruby.append(base, rt);
        ruby.addEventListener('click', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          const rect = ruby.getBoundingClientRect();
          const sentence = ruby.closest('p, li, blockquote, td')?.textContent?.trim() || word;
          if (ruby.classList.contains('ciyu-ww-ruby--incidental') && card) {
            this.openIncidentalReviewPopover(ruby, card, word, sentence.slice(0, 420));
            return;
          }
          this.lookup({ term: word, context: sentence.slice(0, 420), view: this.noteView(), point: { x: rect.left, y: rect.bottom + 6 } });
        });
        frag.appendChild(ruby);
        seenInBlock.add(low);
        annotatedCount++;
        lastIndex = m.index + word.length;
        replaced = true;
      }
      if (replaced) {
        if (lastIndex < text.length) frag.appendChild(document.createTextNode(text.slice(lastIndex)));
        tn.parentNode.replaceChild(frag, tn);
      }
    }
  }

  closeIncidentalReviewPopover() {
    this._incidentalCleanup?.();
    this._incidentalCleanup = null;
    this._incidentalPopoverEl?.remove();
    this._incidentalPopoverEl = null;
  }

  openIncidentalReviewPopover(anchorEl, card, word, sentence) {
    this.closeIncidentalReviewPopover();
    const doc = anchorEl?.ownerDocument || document;
    const win = doc.defaultView || window;
    const now = Date.now();
    const liveCard = this.cards.find(c => c.id === card.id) || card;
    const metrics = typeof cardMemoryMetrics === 'function' ? cardMemoryMetrics(liveCard, now) : null;
    const retPct = metrics?.retrievability != null ? Math.round(metrics.retrievability * 100) : null;

    const pop = doc.createElement('div');
    pop.className = 'ciyu-ui ciyu-incidental-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `偶遇复习 ${word}`);
    const themeCarrier = doc.querySelector('.ciyu-ui[data-theme]');
    if (themeCarrier?.dataset?.theme) pop.dataset.theme = themeCarrier.dataset.theme;
    pop.addEventListener('pointerdown', ev => ev.stopPropagation());

    const head = doc.createElement('div');
    head.className = 'ciyu-incidental-head';
    const wordStrong = doc.createElement('strong');
    wordStrong.className = 'ciyu-incidental-word';
    wordStrong.textContent = liveCard.term || word;
    const badge = doc.createElement('span');
    badge.className = 'ciyu-incidental-badge';
    badge.textContent = retPct !== null ? `偶遇复习 · 回忆度 ${retPct}%` : '偶遇复习';
    head.append(wordStrong, badge);

    const gloss = doc.createElement('p');
    gloss.className = 'ciyu-incidental-gloss';
    const firstGloss = typeof compactWordWiseGloss === 'function'
      ? compactWordWiseGloss(liveCard.translation || '')
      : String(liveCard.translation || '').split(/\r?\n/u)[0];
    gloss.textContent = String(liveCard.translation || firstGloss || '').split(/\r?\n/u)[0].slice(0, 72);

    const actions = doc.createElement('div');
    actions.className = 'ciyu-incidental-actions';

    const commitIncidentalGrade = async grade => {
      this.closeIncidentalReviewPopover();
      try {
        const latest = this.cards.find(c => c.id === liveCard.id) || liveCard;
        const updated = await this.rateCard(latest.id, latest.due, grade, { allowRelearn: true });
        if (updated) {
          for (const node of doc.querySelectorAll(`.ciyu-ww-ruby--incidental[data-ciyu-card-id="${latest.id}"]`)) {
            node.classList.remove('ciyu-ww-ruby--incidental');
          }
          const delayLabel = typeof reviewDelay === 'function' ? reviewDelay(Date.now(), updated.due) : '';
          this.updateStatusBar?.();
          if (typeof CiyuUI !== 'undefined' && typeof CiyuUI.showCiyuToast === 'function') {
            CiyuUI.showCiyuToast(
              `偶遇复习完成：「${latest.term}」${delayLabel ? ` · 下次 ${delayLabel}` : ''}`,
              { tone: 'success', duration: 2600 }
            );
          } else {
            new Notice(`偶遇复习完成：「${latest.term}」`);
          }
        }
      } catch (err) {
        ciyuDiagLog('incidentalReview:rate', err);
      }
    };

    const goodBtn = doc.createElement('button');
    goodBtn.type = 'button';
    goodBtn.className = 'ciyu-incidental-btn ciyu-incidental-btn--good';
    goodBtn.textContent = '记得 ✓';
    goodBtn.addEventListener('click', ev => { ev.stopPropagation(); void commitIncidentalGrade('good'); });

    const hardBtn = doc.createElement('button');
    hardBtn.type = 'button';
    hardBtn.className = 'ciyu-incidental-btn ciyu-incidental-btn--hard';
    hardBtn.textContent = '模糊';
    hardBtn.addEventListener('click', ev => { ev.stopPropagation(); void commitIncidentalGrade('hard'); });

    const lookupBtn = doc.createElement('button');
    lookupBtn.type = 'button';
    lookupBtn.className = 'ciyu-incidental-btn';
    lookupBtn.textContent = '详查';
    lookupBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      const rect = anchorEl.getBoundingClientRect();
      this.closeIncidentalReviewPopover();
      this.lookup({ term: word, context: sentence, view: this.noteView(), point: { x: rect.left, y: rect.bottom + 6 } });
    });

    actions.append(goodBtn, hardBtn, lookupBtn);
    pop.append(head, gloss, actions);
    doc.body.appendChild(pop);

    const aRect = anchorEl.getBoundingClientRect();
    const pRect = pop.getBoundingClientRect();
    const pW = pRect.width || 246;
    const pH = pRect.height || 92;
    const left = Math.max(10, Math.min(win.innerWidth - pW - 10, aRect.left + aRect.width / 2 - pW / 2));
    const aboveTop = aRect.top - pH - 8;
    const top = aboveTop >= 10 ? aboveTop : Math.min(win.innerHeight - pH - 10, aRect.bottom + 8);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    this._incidentalPopoverEl = pop;
    const openedAt = Date.now();
    const onDown = ev => {
      if (pop.contains(ev.target) || anchorEl.contains(ev.target)) return;
      this.closeIncidentalReviewPopover();
    };
    const onKey = ev => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        this.closeIncidentalReviewPopover();
      }
    };
    const onScroll = () => {
      if (Date.now() - openedAt < 180) return;
      this.closeIncidentalReviewPopover();
    };
    doc.addEventListener('pointerdown', onDown, true);
    doc.addEventListener('keydown', onKey, true);
    win.addEventListener('scroll', onScroll, true);
    this._incidentalCleanup = () => {
      doc.removeEventListener('pointerdown', onDown, true);
      doc.removeEventListener('keydown', onKey, true);
      win.removeEventListener('scroll', onScroll, true);
    };
  }

  async writeInPlaceTranslate(editor) {
    if (!editor?.getSelection || !editor?.replaceRange) {
      new Notice('请在 Markdown 编辑模式下选中文本后再使用原地译文替换。');
      return false;
    }
    const raw = String(editor.getSelection() || '').trim();
    if (!raw) {
      new Notice('请先选中需要替换的中文或英文词句。');
      return false;
    }
    const from = editor.getCursor('from');
    const to = editor.getCursor('to');
    const hasZh = /[\u4e00-\u9fff]/u.test(raw);
    const hasAi = Boolean(resolveCloudRoute(this.settings) || this.settings.inference || this.settings.model);

    let replacement = '';
    if (hasAi) {
      new Notice(hasZh ? '正在生成地道英文原地替换…' : '正在生成中文译文原地替换…', 1800);
      try {
        const res = await translateWithModel(this.settings, raw, '', this.lifecycle?.signal, false, true);
        replacement = clean(String(res?.translation || '').split(/\r?\n/u).map(s => s.trim()).filter(Boolean).join(' '), 1200);
      } catch (err) {
        ciyuDiagLog('writeInPlace:model', err);
      }
    }

    // 离线零配置降级：短词/短语直接走内置离线正反查词典
    if (!replacement) {
      if (hasZh && raw.length <= 16) {
        try {
          const rev = await this.dictionaries?.searchByChinese?.(raw, { limit: 1 });
          if (rev?.items?.[0]?.word) replacement = rev.items[0].word;
        } catch (err) {
          ciyuDiagLog('writeInPlace:offlineZh', err);
        }
      } else if (!hasZh && !/\s/u.test(raw)) {
        try {
          const hit = await this.dictionaries?.findAnyPack?.(raw, '');
          const gloss = hit?.entry?.translation ? String(hit.entry.translation).split(/\r?\n/u)[0].trim() : '';
          if (gloss) replacement = gloss;
        } catch (err) {
          ciyuDiagLog('writeInPlace:offlineEn', err);
        }
      }
    }

    if (!replacement || replacement.toLowerCase() === raw.toLowerCase()) {
      new Notice(hasAi ? '未获取到有效译文，请稍后重试。' : '长句原地替换需先在「设置」连接本地 Ollama 或云端 AI 模型。');
      return false;
    }

    // 防并发写脏：确认选区文本未被修改后再精确原地替换（天然支持 ⌘Z 一键撤销）
    const currentRangeText = typeof editor.getRange === 'function' ? String(editor.getRange(from, to) || '').trim() : raw;
    if (currentRangeText !== raw) {
      new Notice('原选区文本已变动，已取消替换以防覆盖你的编辑。');
      return false;
    }
    editor.replaceRange(replacement, from, to);
    if (typeof CiyuUI !== 'undefined' && typeof CiyuUI.showCiyuToast === 'function') {
      CiyuUI.showCiyuToast('已原地替换为译文（⌘Z 可一键撤销）', { tone: 'success', duration: 2400 });
    } else {
      new Notice('已原地替换为译文（⌘Z 可一键撤销）');
    }
    return true;
  }

  extractWordAtClientPoint(x, y) {
    let textNode = null;
    let offset = 0;
    if (typeof document.caretRangeFromPoint === 'function') {
      const range = document.caretRangeFromPoint(x, y);
      if (range?.startContainer?.nodeType === 3) {
        textNode = range.startContainer;
        offset = range.startOffset;
      }
    } else if (typeof document.caretPositionFromPoint === 'function') {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos?.offsetNode?.nodeType === 3) {
        textNode = pos.offsetNode;
        offset = pos.offset;
      }
    }
    if (!textNode) return null;
    const text = textNode.nodeValue || '';
    if (!text || offset < 0 || offset > text.length) return null;
    const isWordChar = ch => /[A-Za-z'-]/u.test(ch);
    let idx = offset;
    if (idx === text.length || !isWordChar(text[idx])) {
      if (idx > 0 && isWordChar(text[idx - 1])) idx--;
      else return null;
    }
    let start = idx;
    let end = idx + 1;
    while (start > 0 && isWordChar(text[start - 1])) start--;
    while (end < text.length && isWordChar(text[end])) end++;
    const word = text.slice(start, end).replace(/^['-]+|['-]+$/gu, '');
    if (!/^[A-Za-z][A-Za-z'-]{1,36}$/u.test(word)) return null;
    const parentEl = textNode.parentElement;
    const context = parentEl?.closest?.('p, li, blockquote, td, .cm-line')?.textContent?.trim() || '';
    return { word, context: context.slice(0, 420) };
  }

  hideDesktopAltHoverPeek() {
    if (this._altPeekTimer) {
      window.clearTimeout(this._altPeekTimer);
      this._altPeekTimer = null;
    }
    this._altPeekSeq = (this._altPeekSeq || 0) + 1;
    this._altPeekLastWord = '';
    this._altPeekCard?.remove();
    this._altPeekCard = null;
  }

  mountDesktopAltHoverPeek() {
    this._altPeekCard = null;
    this._altPeekTimer = null;
    this._altPeekSeq = 0;
    this._altPeekLastWord = '';
    this._altPeekPointerInCard = false;

    this.registerDomEvent(document, 'mousemove', event => {
      if (this.settings.desktopAltHoverPeek === false) return;
      if (this.selectionPopup) {
        if (this._altPeekCard) this.hideDesktopAltHoverPeek();
        return;
      }
      const target = isDomElement(event.target) ? event.target : null;
      if (target && this._altPeekCard?.contains(target)) {
        this._altPeekPointerInCard = true;
        return;
      }
      this._altPeekPointerInCard = false;
      // 非 Alt 态或正按住鼠标拖拽（如 Alt+划词），立即取消悬停速览避免冲突
      if (!event.altKey || event.buttons !== 0) {
        if (this._altPeekTimer) {
          window.clearTimeout(this._altPeekTimer);
          this._altPeekTimer = null;
        }
        return;
      }
      if (!target || !target.closest('.markdown-preview-view, .markdown-source-view')) return;
      if (target.closest('.ciyu-ui, input, textarea, select, code, pre, .view-header, .metadata-container')) return;

      const hit = this.extractWordAtClientPoint(event.clientX, event.clientY);
      if (!hit) return;
      const norm = hit.word.toLowerCase();
      if (norm === this._altPeekLastWord && this._altPeekCard) return;

      if (this._altPeekTimer) window.clearTimeout(this._altPeekTimer);
      const cx = event.clientX;
      const cy = event.clientY;
      const seq = ++this._altPeekSeq;
      this._altPeekTimer = window.setTimeout(async () => {
        this._altPeekTimer = null;
        if (seq !== this._altPeekSeq || this.lifecycle?.signal.aborted || this.selectionPopup) return;
        const match = await this.dictionaries?.findAnyPack?.(hit.word, hit.context).catch(() => null);
        if (seq !== this._altPeekSeq || !match?.entry || this.selectionPopup) return;
        const meta = this.dictionaries?.getWordMetaSync?.(hit.word) || null;
        this._altPeekLastWord = norm;
        this.renderDesktopAltHoverPeek(match.entry, meta, cx, cy);
      }, 160);
    }, { passive: true });

    this.registerDomEvent(document, 'keyup', event => {
      if (event.key === 'Alt' && !this._altPeekPointerInCard) {
        this.hideDesktopAltHoverPeek();
      }
    });
    this.registerDomEvent(document, 'mousedown', event => {
      const target = isDomElement(event.target) ? event.target : null;
      if (!target || !this._altPeekCard?.contains(target)) {
        this.hideDesktopAltHoverPeek();
      }
    });
    this.registerDomEvent(document, 'keydown', event => {
      if (event.key === 'Escape' && this._altPeekCard) {
        CiyuUI.consumeEscapeEvent(event);
        this.hideDesktopAltHoverPeek();
      }
    }, { capture: true });
    this.registerDomEvent(document, 'scroll', () => {
      if (this._altPeekCard) this.hideDesktopAltHoverPeek();
    }, { capture: true, passive: true });
  }

  renderDesktopAltHoverPeek(entry, meta, cx, cy) {
    this._altPeekCard?.remove();
    const card = document.body.createDiv({
      cls: 'ciyu-ui ciyu-alt-peek-card',
    });
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', `快速预览 ${entry.term}`);
    const top = card.createDiv({ cls: 'ciyu-alt-peek-head' });
    top.createSpan({ cls: 'ciyu-alt-peek-word', text: entry.term });
    if (entry.pronunciation) {
      const cleanIpa = String(entry.pronunciation).trim().replace(/^\/+|\/+$/gu, '');
      if (cleanIpa) top.createSpan({ cls: 'ciyu-alt-peek-ipa', text: `/${cleanIpa}/` });
    }
    if (meta?.collinsStar > 0) {
      top.createSpan({
        cls: 'ciyu-alt-peek-stars',
        text: '★'.repeat(meta.collinsStar) + '☆'.repeat(5 - meta.collinsStar),
      });
    }
    const gloss = String(entry.translation || '').split(/\r?\n/u).slice(0, 2).join(' · ');
    card.createDiv({ cls: 'ciyu-alt-peek-meaning', text: gloss });

    const actions = card.createDiv({ cls: 'ciyu-alt-peek-actions' });
    const makeBtn = (label, primary, onClick) => {
      const btn = actions.createEl('button', {
        cls: primary ? 'ciyu-alt-peek-btn ciyu-alt-peek-btn--primary' : 'ciyu-alt-peek-btn',
        text: label,
        attr: { type: 'button' },
      });
      btn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        onClick();
      });
      return btn;
    };
    const view = this.noteView();
    const normTerm = dictionaryKey(String(entry.term || ''));
    const inVocab = Boolean(normTerm && this.cards?.some(c => dictionaryKey(c.term) === normTerm));
    let archLocked = false;
    const archBtn = makeBtn('归档', false, () => {
      if (archLocked) return;
      archLocked = true;
      archBtn.disabled = true;
      archBtn.textContent = '已归档 ✓';
      this.hideDesktopAltHoverPeek();
      void this.quickArchiveSelection({ term: entry.term, context: entry.context, view }).catch(reportError);
    });
    let addLocked = inVocab;
    const addBtn = makeBtn(inVocab ? '已在生词本 ✓' : '+ 生词', false, () => {
      if (addLocked) return;
      addLocked = true;
      addBtn.disabled = true;
      addBtn.textContent = '已在生词本 ✓';
      this.hideDesktopAltHoverPeek();
      void this.quickAddSelection({ term: entry.term, context: entry.context, view }).catch(reportError);
    });
    if (inVocab) {
      addBtn.disabled = true;
      addBtn.setAttribute('aria-disabled', 'true');
    }
    if ((this.settings?.wordWiseLevel || 'off') !== 'off') {
      makeBtn('已认识', false, () => {
        this.hideDesktopAltHoverPeek();
        void this.markWordWiseKnown(entry.term).catch(reportError);
      });
    }
    makeBtn('详解', true, () => {
      const rect = card.getBoundingClientRect();
      this.hideDesktopAltHoverPeek();
      this.lookup({ term: entry.term, context: entry.context, view, point: { x: rect.left, y: rect.top } });
    });

    card.addEventListener('mouseleave', () => {
      this._altPeekPointerInCard = false;
      this.hideDesktopAltHoverPeek();
    });

    const estW = 280;
    const estH = 112;
    const hostWin = card.ownerDocument?.defaultView || window;
    const left = Math.max(12, Math.min(hostWin.innerWidth - estW - 12, Math.round(cx - estW / 2)));
    const preferTop = cy - estH - 14;
    const topPos = preferTop >= 12 ? Math.round(preferTop) : Math.min(hostWin.innerHeight - estH - 12, Math.round(cy + 16));
    card.style.left = left + 'px';
    card.style.top = topPos + 'px';
    this._altPeekCard = card;
  }

};

function editorContext(editor) {
  const from = editor.getCursor('from').line;
  const to = editor.getCursor('to').line;
  return editor.getRange({ line: from, ch: 0 }, {
    line: Math.min(from + 4, to), ch: editor.getLine(Math.min(from + 4, to)).length,
  });
}

function reportError(error) {
  if (error?.name !== 'AbortError') new Notice(error?.message || '操作失败，请重试。');
}
