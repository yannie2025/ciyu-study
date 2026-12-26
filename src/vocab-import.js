/**
 * 词屿批量导词控制器（VocabImportController + vocabularyDraft）
 * 由 scripts/build.cjs 紧随 selection-popup.js 拼接加载。
 */
function vocabularyDraft(draft, card = {}) {
  return entryFields({
    ...card, term: draft.word, pronunciation: draft.phonetic, partOfSpeech: draft.partOfSpeech,
    translation: draft.meaningZh, context: draft.sourceSentence,
  });
}

class VocabImportController {
  constructor(plugin) {
    this.plugin = plugin;
    this.handle = null;
    this.extractedByPath = new Map();
    /** @type {import('./ciyu-ui/types').VocabQuickImportModalProps} */
    this.state = {
      open: false,
      activeTab: 'paste_list',
      pasteText: '',
      uploadedFileName: '',
      candidates: [],
      noteSources: [],
      busy: false,
      aiAvailable: false,
      statusMessage: '',
      errorMessage: '',
    };
  }

  destroy() {
    this.handle?.destroy();
    this.handle = null;
  }

  existingWordKeys() {
    const keys = new Set();
    const terms = new Set();
    for (const card of this.plugin.cards) {
      keys.add(duplicateKey(card));
      terms.add(card.term.normalize('NFKC').toLowerCase().trim());
    }
    return { keys, terms };
  }

  async hydrateCandidates(rawItems) {
    const { keys, terms } = this.existingWordKeys();
    const seenBatch = new Set();
    const candidates = [];

    for (const raw of rawItems) {
      const word = clean(raw.word, 200);
      if (!word) continue;
      const lowerWord = word.normalize('NFKC').toLowerCase().trim();
      if (seenBatch.has(lowerWord)) continue;
      seenBatch.add(lowerWord);

      let phonetic = clean(raw.phonetic || '', 120);
      let partOfSpeech = clean(raw.partOfSpeech || '', 60);
      let meaningZh = clean(raw.meaningZh || '', 1000);
      let forms = raw.forms || [];
      let providerLabel = '';
      /** @type {'dict' | 'parsed' | 'missing' | 'duplicate'} */
      let matchStatus = meaningZh ? 'parsed' : 'missing';

      if (!meaningZh || !phonetic) {
        const dictHit = await this.plugin.dictionaries?.findAnyPack(word, raw.sourceSentence || '');
        if (dictHit) {
          if (!meaningZh) {
            meaningZh = dictHit.entry.translation.split(/\r?\n/u).filter(Boolean).join('；');
            matchStatus = 'dict';
            providerLabel = dictHit.source;
          }
          if (!phonetic && dictHit.entry.pronunciation) phonetic = dictHit.entry.pronunciation;
          if (!partOfSpeech && dictHit.entry.partOfSpeech) partOfSpeech = dictHit.entry.partOfSpeech;
          if (!forms.length && dictHit.entry.forms?.length) forms = dictHit.entry.forms;
        }
      }

      const probe = entryFields({ term: word, translation: meaningZh || ' ' });
      const isDup =
        (meaningZh && keys.has(duplicateKey(probe))) ||
        (!raw.meaningZh && terms.has(lowerWord));
      if (isDup) matchStatus = 'duplicate';

      candidates.push({
        id: randomUUID(),
        selected: matchStatus !== 'duplicate' && Boolean(meaningZh),
        word,
        phonetic,
        partOfSpeech,
        meaningZh,
        sourceSentence: raw.sourceSentence,
        sourceNotePath: raw.sourceNotePath,
        forms,
        derivatives: raw.derivatives,
        phrases: raw.phrases,
        roots: raw.roots,
        examples: raw.examples,
        matchStatus,
        providerLabel,
      });
    }
    return candidates;
  }

  async scanVaultNoteSources() {
    this.extractedByPath.clear();
    const mdFiles = this.plugin.app.vault.getMarkdownFiles?.() || [];
    const { keys, terms } = this.existingWordKeys();
    const sources = [];

    for (const file of mdFiles) {
      if (
        file.path.startsWith(STUDY_TRASH + '/') ||
        file.path.endsWith('真题索引.md') ||
        file.path.endsWith('六级真题下载索引.md') ||
        file.path.endsWith('六级错题索引.md')
      ) {
        continue;
      }
      let content = '';
      try {
        content = this.plugin.app.vault.cachedRead
          ? await this.plugin.app.vault.cachedRead(file)
          : await this.plugin.app.vault.read(file);
      } catch {
        continue;
      }
      const extracted = extractMarkdownVocabEntries(content, file.path);
      if (!extracted.length) continue;

      const freshEntries = extracted.filter(
        entry =>
          !keys.has(duplicateKey(entry)) &&
          !terms.has(entry.term.normalize('NFKC').toLowerCase().trim())
      );
      this.extractedByPath.set(file.path, freshEntries);

      /** @type {'archive' | 'study' | 'note'} */
      const category = file.path.startsWith(this.plugin.settings.archiveFolder + '/')
        ? 'archive'
        : file.path.startsWith(STUDY_NOTES + '/')
        ? 'study'
        : 'note';

      sources.push({
        path: file.path,
        title: file.basename,
        category,
        totalEntries: extracted.length,
        newEntries: freshEntries.length,
        selected: freshEntries.length > 0,
      });
    }

    sources.sort((a, b) => b.newEntries - a.newEntries || a.path.localeCompare(b.path));
    this.state.noteSources = sources;
  }

  /** @param {import('./ciyu-ui/types').VocabImportTab} [tab] */
  async openModal(tab = 'paste_list') {
    this.state = {
      ...this.state,
      open: true,
      activeTab: tab,
      busy: false,
      aiAvailable:
        this.plugin.modelUi?.connectionStatus === 'connected' ||
        Boolean(this.plugin.settings.inference),
      statusMessage: '',
      errorMessage: '',
    };
    if (tab === 'from_notes') {
      await this.scanVaultNoteSources();
    }
    this.render();
  }

  render() {
    if (!this.handle) {
      this.handle = CiyuUI.createVocabularyQuickImportModal(this.state, this.callbacks());
      document.body.appendChild(this.handle.element);
    } else {
      this.handle.update({ ...this.state });
    }
    if (this.state.open) {
      CiyuUI.applyGlassPreferences(this.handle.element, appearance(this.plugin.settings, this.plugin));
    }
  }

  callbacks() {
    return {
      onClose: () => {
        if (this.state.busy) return;
        this.state.open = false;
        this.render();
      },
      onTabChange: async tab => {
        this.state.activeTab = tab;
        this.state.statusMessage = '';
        this.state.errorMessage = '';
        if (tab === 'from_notes') {
          this.state.busy = true;
          this.render();
          await this.scanVaultNoteSources();
          this.state.busy = false;
        }
        this.render();
      },
      onPasteTextChange: text => {
        this.state.pasteText = text;
      },
      onParsePasteList: async rawText => {
        if (!rawText.trim()) {
          this.state.errorMessage = '请先粘贴至少一个英文单词或词条。';
          this.render();
          return;
        }
        this.state.busy = true;
        this.state.errorMessage = '';
        this.state.statusMessage = '';
        this.render();
        try {
          const parsed = parseVocabImportText(rawText, '');
          this.state.candidates = await this.hydrateCandidates(parsed);
          if (!this.state.candidates.length) {
            this.state.errorMessage = '未识别到有效单词，请每行输入一个单词或词条。';
          }
        } catch (err) {
          this.state.errorMessage = err?.message || '解析词单失败。';
        } finally {
          this.state.busy = false;
          this.render();
        }
      },
      onUploadFiles: async fileList => {
        this.state.busy = true;
        this.state.errorMessage = '';
        this.state.statusMessage = '';
        this.render();
        try {
          const rawAll = [];
          const names = [];
          for (const file of Array.from(fileList)) {
            if (file.size > 16 * 1024 * 1024) throw new Error(`${file.name} 超过 16 MB 上限。`);
            names.push(file.name);
            const text = await file.text();
            rawAll.push(...parseVocabImportText(text, file.name));
          }
          this.state.uploadedFileName = names.join('、');
          this.state.candidates = await this.hydrateCandidates(rawAll);
          if (!this.state.candidates.length) {
            this.state.errorMessage = '所选文件中未解析出可导入词条。';
          }
        } catch (err) {
          this.state.errorMessage = err?.message || '读取词表文件失败。';
        } finally {
          this.state.busy = false;
          this.render();
        }
      },
      onToggleCandidate: (id, selected) => {
        this.state.candidates = this.state.candidates.map(c =>
          c.id === id ? { ...c, selected } : c
        );
        this.render();
      },
      onSelectAllValidCandidates: selected => {
        this.state.candidates = this.state.candidates.map(c =>
          c.matchStatus !== 'duplicate' && c.meaningZh.trim() ? { ...c, selected } : c
        );
        this.render();
      },
      onUpdateCandidateMeaning: (id, meaningZh) => {
        const trimmed = meaningZh.trim();
        this.state.candidates = this.state.candidates.map(c =>
          c.id === id
            ? {
                ...c,
                meaningZh: trimmed,
                selected: Boolean(trimmed),
                matchStatus: trimmed ? (c.matchStatus === 'missing' ? 'parsed' : c.matchStatus) : 'missing',
              }
            : c
        );
        this.render();
      },
      onAiFillMissing: async () => {
        const missing = this.state.candidates.filter(c => c.matchStatus === 'missing');
        if (!missing.length || this.state.busy) return;
        this.state.busy = true;
        this.state.errorMessage = '';
        this.render();
        try {
          for (const item of missing) {
            const res = await translateWithModel(
              this.plugin.settings,
              item.word,
              item.sourceSentence || '',
              undefined,
              false,
              isSentenceQuery(item.word)
            );
            item.meaningZh = res.translation;
            if (!item.phonetic && res.pronunciation) item.phonetic = res.pronunciation;
            if (!item.partOfSpeech && res.partOfSpeech) item.partOfSpeech = res.partOfSpeech;
            item.matchStatus = 'dict';
            item.providerLabel = '本地 AI 补全';
            item.selected = Boolean(item.meaningZh);
            this.render();
          }
        } catch (err) {
          this.state.errorMessage = err?.message || '本地 AI 补全中断，可手工补充剩余释义。';
        } finally {
          this.state.busy = false;
          this.render();
        }
      },
      onConfirmImportCandidates: async () => {
        const chosen = this.state.candidates.filter(
          c => c.selected && c.meaningZh.trim() && c.matchStatus !== 'duplicate'
        );
        if (!chosen.length || this.state.busy) return;
        this.state.busy = true;
        this.render();
        try {
          const payload = chosen.map(c => ({
            source: c.sourceNotePath || '',
            entry: {
              term: c.word,
              pronunciation: c.phonetic,
              partOfSpeech: c.partOfSpeech,
              translation: c.meaningZh,
              context: c.sourceSentence || '',
              forms: c.forms || [],
              derivatives: c.derivatives || [],
              phrases: c.phrases || [],
              roots: c.roots || [],
              examples: c.examples || [],
            },
          }));
          const { added, skipped } = await this.plugin.addCardsBatch(payload);
          new Notice(`成功导入 ${added} 个生词${skipped ? `（跳过重复 ${skipped} 个）` : ''}！`);
          this.state.open = false;
          this.state.candidates = [];
          this.state.pasteText = '';
          this.state.uploadedFileName = '';
        } catch (err) {
          this.state.errorMessage = err?.message || '批量写入生词本失败。';
        } finally {
          this.state.busy = false;
          this.render();
        }
      },
      onToggleNoteSource: (path, selected) => {
        this.state.noteSources = this.state.noteSources.map(n =>
          n.path === path ? { ...n, selected } : n
        );
        this.render();
      },
      onSelectAllNoteSources: selected => {
        this.state.noteSources = this.state.noteSources.map(n =>
          n.newEntries > 0 ? { ...n, selected } : n
        );
        this.render();
      },
      onRefreshNoteSources: async () => {
        this.state.busy = true;
        this.render();
        await this.scanVaultNoteSources();
        this.state.busy = false;
        this.render();
      },
      onConfirmImportFromNotes: async () => {
        const selectedNotes = this.state.noteSources.filter(n => n.selected && n.newEntries > 0);
        if (!selectedNotes.length || this.state.busy) return;
        this.state.busy = true;
        this.render();
        try {
          const batch = [];
          for (const src of selectedNotes) {
            const entries = this.extractedByPath.get(src.path) || [];
            for (const entry of entries) {
              batch.push({ entry, source: src.path });
            }
          }
          const { added, skipped } = await this.plugin.addCardsBatch(batch);
          new Notice(`已从 ${selectedNotes.length} 份笔记提取导入 ${added} 个新词${skipped ? `（跳过重复 ${skipped} 个）` : ''}！`);
          this.state.open = false;
        } catch (err) {
          this.state.errorMessage = err?.message || '从笔记提取生词失败。';
        } finally {
          this.state.busy = false;
          this.render();
        }
      },
    };
  }
}
