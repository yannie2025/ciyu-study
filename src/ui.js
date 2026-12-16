function splitBilingual(text) {
  const separator = /\s+(?:—|–|\|)\s+/u.exec(text);
  return !separator ? [text, ''] : [text.slice(0, separator.index), text.slice(separator.index + separator[0].length)];
}

function displayWord(entry, id, source, state) {
  const senses = entry.translation.split(/\r?\n/u).filter(Boolean);
  const kind = isSentenceQuery(entry.term)
    ? 'sentence' : /\s/u.test(entry.term) ? 'phrase' : 'word';
  const rawSenses = [...senses, ...(entry.otherMeanings || [])].map((meaningZh, index) => ({
    meaningZh, partOfSpeech: index === 0 ? entry.partOfSpeech : '',
  }));
  const rankedSenses = kind === 'word' && entry.context && typeof rankSensesByContext === 'function'
    ? rankSensesByContext(entry.term, rawSenses, entry.context)
    : rawSenses;
  return {
    id, term: entry.term,
    kind,
    phonetic: entry.pronunciation,
    partsOfSpeech: entry.partOfSpeech ? [entry.partOfSpeech] : [],
    senses: rankedSenses,
    derivatives: (entry.derivatives || []).map(text => {
      const [word, meaningZh] = splitBilingual(text);
      return { word, partOfSpeech: '', meaningZh };
    }),
    collocations: (entry.phrases || []).map(text => {
      const [phrase, meaningZh] = splitBilingual(text);
      return { phrase, meaningZh };
    }),
    etymology: entry.roots?.length ? { morphemes: [], explanation: entry.roots.join('；') } : undefined,
    examples: (entry.examples || []).map(text => {
      const [en, zh] = splitBilingual(text);
      return { en, zh };
    }),
    forms: entry.forms || [], sourceSentence: entry.context, sourceNotePath: source || undefined, note: entry.note,
    audioClip: entry.audioClip || undefined,
    examSourceLabel: entry.examSourceLabel || undefined,
    ...state,
  };
}

function fileTarget(plugin, file) {
  const note = plugin.noteView();
  if (note?.file === file) return plugin.targetFor(note);
  const open = plugin.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
    .find(view => view.file === file && view.getMode() === 'source');
  return open ? plugin.targetFor(open) : { file };
}

class LookupSession {
  constructor(plugin, options = {}) {
    this.plugin = plugin;
    this.initialTerm = options.term || '';
    this.query = this.initialTerm;
    this.initialTarget = plugin.targetFor(options.view);
    this.target = this.initialTarget;
    this.source = this.initialTarget?.source || '';
    this.context = clean(options.context, 1200);
    this.audioClip = normalizeAudioClip(options.audioClip);
    this.examSourceLabel = clean(options.examSourceLabel || '', 80);
    this.isStreaming = false;
    this.sentenceBreakdown = null;
    this.breakdownRequest = null;
    /** @type {import('./ciyu-ui/types').LookupStatus} */
    this.status = 'empty';
    this.expanded = true;
    this.lastActivityDay = localDay();
    this.runningActions = new Set();
    this.suggestions = [];
    /** @type {'prefix' | 'correction' | 'reverse' | 'pinyin'} */
    this.suggestionsKind = 'prefix';
    this.suggestionsTotalCount = 0;
    this.suggestionsPinyinZh = '';
    this.suggestionsPinyinFormatted = '';
    this.suggestionsPinyinCandidates = [];
    this.reverseResult = null;
    this.lastReverseResult = null;
    this.wordMindMap = null;
    this.mindMapRequest = null;
    this.mindMapTrail = [];
    this.lookupTrail = [];
    this.nounCountability = null;
    this.countabilityRequest = null;
    this.wordMeta = null;
    this._suggestSeq = 0;
    this._suggestTimer = null;
    this._lastAutoSpokenTerm = '';
    /** @type {(() => void) | null} */
    this.onUpdate = null;
  }

  update() {
    this.onUpdate?.();
  }

  clearPendingSuggestions() {
    if (this._suggestTimer) {
      clearTimeout(this._suggestTimer);
      this._suggestTimer = null;
    }
    this._suggestSeq++;
  }

  resetPinyinSuggestions() {
    this.suggestionsPinyinZh = '';
    this.suggestionsPinyinFormatted = '';
    this.suggestionsPinyinCandidates = [];
  }

  applyPinyinSuggestions(pyRes) {
    this.suggestions = (pyRes?.reverseResult?.items || []).map(it => ({
      word: it.word,
      phonetic: it.phonetic || undefined,
      meaningZh: it.meaningZh,
      matchKind: 'pinyin',
      pinyinZh: pyRes.selectedZh,
    }));
    this.suggestionsKind = 'pinyin';
    this.suggestionsTotalCount = pyRes?.reverseResult?.totalCount || 0;
    this.suggestionsPinyinZh = pyRes?.selectedZh || '';
    this.suggestionsPinyinFormatted = pyRes?.formattedPinyin || '';
    this.suggestionsPinyinCandidates = pyRes?.candidates || [];
  }

  shouldPreferPinyinOverCorrection(pyRes, enRes, compactLen) {
    if (!pyRes || !pyRes.reverseResult?.items?.length) return false;
    if (pyRes.matchMode === 'exact') return true;
    const enItems = enRes?.items || [];
    const bestDist = typeof enRes?.bestDist === 'number' ? enRes.bestDist : Infinity;
    if (enItems.length === 0) return true;
    if (bestDist >= 1.15) return true;
    const topHitCount = pyRes.candidates?.[0]?.hitCount || 0;
    return compactLen >= 4 && topHitCount >= 10 && bestDist >= 0.95;
  }

  scheduleLiveSuggestions(rawQuery) {
    this.clearPendingSuggestions();
    const trimmed = String(rawQuery || '').trim();
    const isZh = typeof isChineseLookupQuery === 'function' && isChineseLookupQuery(trimmed);
    const isEn = trimmed.length >= 2 && trimmed.length <= 40 && /^[a-zA-Z][a-zA-Z'-]*$/u.test(trimmed);
    const pyNorm = !isZh && typeof normalizePinyinInput === 'function' ? normalizePinyinInput(trimmed) : null;
    const isPinyinCand = Boolean(pyNorm);
    if (!isZh && !isEn && !isPinyinCand) {
      if (this.suggestions.length || this.suggestionsTotalCount || this.suggestionsPinyinZh) {
        this.suggestions = [];
        this.suggestionsKind = 'prefix';
        this.suggestionsTotalCount = 0;
        this.resetPinyinSuggestions();
      }
      return;
    }
    const seq = this._suggestSeq;
    this._suggestTimer = setTimeout(async () => {
      this._suggestTimer = null;
      if (seq !== this._suggestSeq || this.status !== 'empty' || this.plugin.lifecycle?.signal?.aborted) return;
      try {
        if (isZh) {
          const res = await this.plugin.dictionaries?.searchByChinese(trimmed, { limit: 8 });
          if (seq !== this._suggestSeq || this.status !== 'empty' || this.plugin.lifecycle?.signal?.aborted) return;
          this.resetPinyinSuggestions();
          this.suggestions = (res?.items || []).map(it => ({
            word: it.word,
            phonetic: it.phonetic || undefined,
            meaningZh: it.meaningZh,
            matchKind: 'reverse',
          }));
          this.suggestionsKind = 'reverse';
          this.suggestionsTotalCount = res?.totalCount || 0;
          this.update();
          return;
        }
        // 用户显式输入分隔拼音（如 ze'ren / ze ren）且每段均为合法拼音音节时，优先走拼音联想
        if (pyNorm?.hasExplicitSep && typeof segmentPinyinSyllables === 'function' && segmentPinyinSyllables(pyNorm)) {
          const pyRes = await this.plugin.dictionaries?.searchByPinyin(trimmed, { limit: 6, allowPrefix: false });
          if (seq !== this._suggestSeq || this.status !== 'empty' || this.plugin.lifecycle?.signal?.aborted) return;
          if (pyRes && pyRes.reverseResult?.items?.length) {
            this.applyPinyinSuggestions(pyRes);
            this.update();
            return;
          }
        }
        const enRes = isEn
          ? await this.plugin.dictionaries?.suggest(trimmed, { mode: 'live', limit: 6 })
          : { kind: 'correction', bestDist: Infinity, items: [] };
        if (seq !== this._suggestSeq || this.status !== 'empty' || this.plugin.lifecycle?.signal?.aborted) return;
        // 真实英文前缀/精确匹配（如 long / can / res）绝不被拼音抢占
        if (enRes?.kind === 'prefix' && enRes.items?.length) {
          this.resetPinyinSuggestions();
          this.suggestions = enRes.items;
          this.suggestionsKind = 'prefix';
          this.suggestionsTotalCount = 0;
          this.update();
          return;
        }
        if (isPinyinCand) {
          const pyRes = await this.plugin.dictionaries?.searchByPinyin(trimmed, { limit: 6, allowPrefix: true });
          if (seq !== this._suggestSeq || this.status !== 'empty' || this.plugin.lifecycle?.signal?.aborted) return;
          if (this.shouldPreferPinyinOverCorrection(pyRes, enRes, pyNorm.compact.length)) {
            this.applyPinyinSuggestions(pyRes);
            this.update();
            return;
          }
        }
        this.resetPinyinSuggestions();
        this.suggestions = enRes?.items || [];
        this.suggestionsKind = enRes?.kind || 'prefix';
        this.suggestionsTotalCount = 0;
        this.update();
      } catch (err) {
        ciyuDiagLog('lookup:suggest', err);
      }
    }, isZh ? 60 : 75);
  }

  setQuery(query) {
    if (this.query === query) return;
    if (
      ((this.status === 'success' && this.entry) || (this.status === 'reverse' && this.reverseResult))
      && query.trim() === this.query.trim()
    ) {
      this.query = query;
      return;
    }
    this.request?.abort();
    this.morphemeRequest?.abort();
    this.mindMapRequest?.abort();
    this.countabilityRequest?.abort();
    this.query = query;
    this.status = 'empty';
    this.entry = null;
    this.reverseResult = null;
    this.lastReverseResult = null;
    this.enrichment = null;
    this.morphemeAssist = null;
    this.wordMindMap = null;
    this.nounCountability = null;
    this.mindMapTrail = [];
    this.lookupTrail = [];
    this.archivedMatch = null;
    this.nativeError = '';
    this.error = '';
    this.suggestions = [];
    this.suggestionsKind = 'prefix';
    this.suggestionsTotalCount = 0;
    this.resetPinyinSuggestions();
    this._lastAutoSpokenTerm = '';
    this.scheduleLiveSuggestions(query);
    this.update();
  }

  cancel() {
    this.request?.abort();
    this.breakdownRequest?.abort();
    if (this.status !== 'loading') return;
    if (this.enrichment) {
      const { previous, provider } = this.enrichment;
      this.enrichment = null;
      this.resultProvider = provider;
      this.setEntry(previous);
      return;
    }
    this.status = 'empty';
    this.update();
  }

  async search(value, detailed = false, forceModel = false, forceSentence = false, keepReverseBack = false, keepMindMapTrail = false, keepLookupTrail = false) {
    let term = normalizeStructuredSelection(value, MAX_SELECTION);
    if (!term) return;
    // 大写锁定或全大写英文标题自动转小写查词与翻译（保留常见专有缩写）
    const _acr = new Set(['AI', 'API', 'CEO', 'CFO', 'CTO', 'CET', 'CPU', 'DNA', 'GDP', 'GPA', 'GPS', 'GRE', 'IELTS', 'MBA', 'NGO', 'PDF', 'PHD', 'SAT', 'TOEFL', 'UI', 'UK', 'UN', 'US', 'USA', 'VIP']);
    if (!/[\p{Script=Han}a-z]/u.test(term) && (term.match(/[A-Z]/gu) || []).length >= 2 && !_acr.has(term.trim())) {
      term = term.toLowerCase();
    }
    this.clearPendingSuggestions();
    this.suggestions = [];
    this.suggestionsKind = 'prefix';
    this.suggestionsTotalCount = 0;
    this.resetPinyinSuggestions();
    this._lastAutoSpokenTerm = '';
    this.reverseResult = null;
    if (!keepReverseBack && !detailed) {
      this.lastReverseResult = null;
    }
    if (!keepMindMapTrail && !detailed) {
      this.mindMapTrail = [];
    }
    if (!keepLookupTrail && !detailed) {
      this.lookupTrail = [];
    }
    this.request?.abort();
    this.breakdownRequest?.abort();
    this.sentenceBreakdown = null;
    const request = new AbortController();
    this.request = request;
    this.query = term;
    this.status = 'loading';
    const isZhReverse = !detailed && !forceModel && !forceSentence
      && typeof isChineseLookupQuery === 'function' && isChineseLookupQuery(term);
    let sentence = forceSentence || (!isZhReverse && isSentenceQuery(term));
    this.sentenceTranslation = sentence && !detailed;
    this.checkingDictionary = !detailed && !forceModel && !forceSentence;
    this.nativeError = '';
    const previous = detailed ? this.entry : null;
    const previousProvider = detailed ? this.resultProvider : undefined;
    this.enrichment = previous ? { previous, provider: previousProvider } : null;
    this.entry = null;
    this.resultProvider = undefined;
    this.expanded = true;
    this.lastActivityDay = localDay();
    if (!detailed || !this.target) {
      this.target = this.initialTarget || this.plugin.targetFor(this.plugin.noteView());
      this.source = this.target?.source || '';
    }
    const context = term === this.initialTerm && this.plugin.settings.useContext ? this.context : '';
    this.update();
    try {
      if (isZhReverse) {
        const rev = await this.plugin.dictionaries?.searchByChinese(term);
        if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
        this.checkingDictionary = false;
        if (rev && rev.items.length > 0) {
          this.reverseResult = rev;
          this.lastReverseResult = rev;
          this.status = 'reverse';
          this.plugin.recentQueries = [term, ...(this.plugin.recentQueries || []).filter(v => v !== term)].slice(0, 10);
          this.update();
          this.plugin.refresh(['lookup']);
          return;
        }
        // 4–6 字中文短语/成语若离线词典反查无结果，自动转入汉译英整句翻译，避免空白无响应
        const hanLen = (term.match(/\p{Script=Han}/gu) || []).length;
        if (hanLen >= 4) {
          sentence = true;
          this.sentenceTranslation = true;
        } else {
          this.suggestions = [];
          this.suggestionsKind = 'reverse';
          this.status = 'miss';
          this.update();
          return;
        }
      }

      const match = this.checkingDictionary ? await this.plugin.dictionaries?.find(term, context) : null;
      if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
      if (match) {
        this.resultProvider = match.source;
        this.setEntry(match.entry);
      } else if (this.checkingDictionary && !sentence) {
        // 离线英文词库未命中时，先检测是否为完整拼音（如 zeren -> 责任、shijian -> 时间/事件/实践）
        const pyNorm = typeof normalizePinyinInput === 'function' ? normalizePinyinInput(term) : null;
        if (pyNorm && typeof this.plugin.dictionaries?.searchByPinyin === 'function') {
          try {
            const exactPy = await this.plugin.dictionaries.searchByPinyin(term, { limit: 0, allowPrefix: false });
            if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
            if (exactPy && exactPy.reverseResult?.items?.length) {
              this.checkingDictionary = false;
              this.reverseResult = exactPy.reverseResult;
              this.lastReverseResult = exactPy.reverseResult;
              this.status = 'reverse';
              this.plugin.recentQueries = [term, ...(this.plugin.recentQueries || []).filter(v => v !== term)].slice(0, 10);
              this.update();
              this.plugin.refresh(['lookup']);
              return;
            }
          } catch {}
        }
        try {
          const sug = await this.plugin.dictionaries?.suggest(term, { mode: 'correction', limit: 6 });
          if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
          let usedPinyinMiss = false;
          if (pyNorm && typeof this.plugin.dictionaries?.searchByPinyin === 'function') {
            try {
              const pyPrefix = await this.plugin.dictionaries.searchByPinyin(term, { limit: 6, allowPrefix: true });
              if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
              if (this.shouldPreferPinyinOverCorrection(pyPrefix, sug, pyNorm.compact.length)) {
                this.applyPinyinSuggestions(pyPrefix);
                usedPinyinMiss = true;
              }
            } catch {}
          }
          if (!usedPinyinMiss) {
            this.resetPinyinSuggestions();
            this.suggestions = sug?.items || [];
            this.suggestionsKind = 'correction';
          }
        } catch {
          this.resetPinyinSuggestions();
          this.suggestions = [];
          this.suggestionsKind = 'correction';
        }
        this.status = 'miss';
        this.update();
        return;
      } else {
        if (this.checkingDictionary) {
          this.checkingDictionary = false;
          this.update();
        }
        const settings = this.plugin.settings;
        const sentenceOnly = sentence && !detailed;
        const cloudActive = Boolean(resolveCloudRoute(settings));
        const key = JSON.stringify([settings.port, settings.model, settings.inference, settings.cloudApi?.enabled ? settings.cloudApi.model : '', term, context, detailed, sentenceOnly]);
        const cache = this.plugin.modelCache;
        const lineCache = this.plugin.sentenceLineCache || (this.plugin.sentenceLineCache = new Map());
        const lineModelScope = `${settings.model || ''}|${settings.cloudApi?.enabled ? settings.cloudApi.model : ''}`;
        let entry = cache?.get(key);
        if (entry?.translation && typeof sanitizeTranslationOutput === 'function') {
          const zhToEnCache = typeof isChineseSourceText === 'function' && isChineseSourceText(term);
          const sanitizeTrans = /** @type {(term: string, translation: string, zhToEn?: boolean) => string} */ (/** @type {unknown} */ (sanitizeTranslationOutput));
          const checkValidTrans = /** @type {(term: string, translation: string, zhToEn?: boolean) => boolean} */ (/** @type {unknown} */ (isValidTranslationOutput));
          const cleanedCached = sanitizeTrans(term, entry.translation, zhToEnCache);
          if (typeof isValidTranslationOutput === 'function' && !checkValidTrans(term, cleanedCached, zhToEnCache)) {
            cache?.delete(key);
            entry = null;
          } else if (cleanedCached !== entry.translation) {
            entry = { ...entry, translation: cleanedCached };
          }
        }
        let usedKeylessFallback = false;

        // 按行缓存秒出：多行选项/句子若全部命中历史单行译文，0ms 直接返回
        if (!entry && sentenceOnly) {
          const srcLines = term.split('\n').map(l => l.trim()).filter(Boolean);
          if (srcLines.length >= 2 && srcLines.every(l => lineCache.has(`${lineModelScope}|${l}`))) {
            const cachedZh = srcLines.map(l => lineCache.get(`${lineModelScope}|${l}`)).join('\n');
            entry = entryFields({ term, translation: cachedZh, context });
          }
        }

        if (!entry) {
          try {
            const onPartial = sentenceOnly
              ? partialZh => {
                if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
                this.isStreaming = true;
                this.resultProvider = cloudActive ? '云端流式翻译 · 生成中…' : '本地流式翻译 · 生成中…';
                this.entry = entryFields({ term, translation: partialZh, context });
                this.status = 'success';
                this.update();
              }
              : null;
            const callTranslateModel = /** @type {(settings: any, term: string, context?: string, signal?: AbortSignal, detailed?: boolean, sentence?: boolean, onPartial?: ((partialZh: string) => void) | null) => Promise<any>} */ (/** @type {unknown} */ (translateWithModel));
            entry = await callTranslateModel(settings, term, context, request.signal, detailed, sentenceOnly, onPartial);
          } catch (modelErr) {
            if (
              !request.signal.aborted
              && !cloudActive
              && !detailed
              && typeof window !== 'undefined'
              && typeof freeKeylessTranslateEnToZh === 'function'
            ) {
              try {
                const callKeylessTranslate = /** @type {(term: string, context?: string) => Promise<any>} */ (/** @type {unknown} */ (freeKeylessTranslateEnToZh));
                entry = await callKeylessTranslate(term, context);
                usedKeylessFallback = true;
              } catch {
                throw modelErr;
              }
            } else {
              throw modelErr;
            }
          }
        }
        this.isStreaming = false;
        this.sentenceBreakdown = null;
        if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
        cache?.set(key, entry);
        if (cache?.size > 260) cache.delete(cache.keys().next().value);
        if (sentenceOnly && entry?.translation) {
          const srcLines = term.split('\n').map(l => l.trim()).filter(Boolean);
          const zhLines = entry.translation.split('\n').map(l => l.trim()).filter(Boolean);
          if (srcLines.length >= 1 && srcLines.length === zhLines.length) {
            srcLines.forEach((l, i) => lineCache.set(`${lineModelScope}|${l}`, zhLines[i]));
            while (lineCache.size > 300) lineCache.delete(lineCache.keys().next().value);
          }
        }
        this.plugin.savePersistentTranslationCacheDebounced?.();
        this.resultProvider = usedKeylessFallback
          ? '免 Key 在线整句翻译'
          : cloudActive
          ? (detailed ? '云端 AI' : sentenceOnly ? '云端整句翻译' : '云端快速翻译')
          : (detailed ? '本地 AI' : sentenceOnly ? '本地整句翻译' : '本地快速翻译');
        this.setEntry(previous ? { ...entry, forms: previous.forms, pronunciation: previous.pronunciation || entry.pronunciation } : entry);
      }
      this.plugin.recentQueries = [term, ...(this.plugin.recentQueries || []).filter(value => value !== term)].slice(0, 10);
      this.plugin.refresh(['lookup']);
    } catch (error) {
      if (request.signal.aborted || this.plugin.lifecycle.signal.aborted) return;
      this.enrichment = null;
      if (previous) {
        this.resultProvider = previousProvider;
        this.setEntry(previous);
        reportError(error);
        return;
      }
      this.status = 'error';
      this.error = error.message || '查询未完成。';
      this.update();
    }
  }

  setEntry(entry, source = this.source, options = {}) {
    this.enrichment = null;
    const mergedEntry = (!entry.audioClip && this.audioClip && entry.term && this.initialTerm
      && dictionaryKey(entry.term) === dictionaryKey(this.initialTerm))
      ? { ...entry, audioClip: this.audioClip }
      : entry;
    this.entry = entryFields(mergedEntry);
    this.id = randomUUID();
    this.source = source;
    this.status = 'success';
    this.archivedMatch = null;
    if (!options.keepMorphemeAssist) {
      this.morphemeRequest?.abort();
      this.morphemeAssist = null;
      this.mindMapRequest?.abort();
      this.wordMindMap = null;
      this.countabilityRequest?.abort();
      this.nounCountability = null;
      this.wordMeta = this.plugin.dictionaries?.getWordMetaSync?.(this.entry.term) || null;
    }
    this.update();
    if (
      !options.keepMorphemeAssist
      && !this.sentenceTranslation
      && this.plugin.settings?.autoSpeakOnLookup
      && this.entry?.term
      && /[A-Za-z]/u.test(this.entry.term)
      && !isSentenceQuery(this.entry.term)
      && this.entry.term.length <= 48
      && this._lastAutoSpokenTerm !== this.entry.term
    ) {
      this._lastAutoSpokenTerm = this.entry.term;
      void Promise.resolve(this.plugin.speak?.(this.entry.term)).catch(() => {});
    }
    void this.checkArchiveMatch(this.entry.term, this.id);
    if (!options.keepMorphemeAssist && isSingleEnglishWord(this.entry.term) && (this.entry.context || this.context || source)) {
      void this.plugin.recordCardEncounter?.(this.entry.term, this.entry.context || this.context, source).catch(() => {});
    }
    if (!options.keepMorphemeAssist && isSingleEnglishWord(this.entry.term)) {
      const termClean = this.entry.term.trim();
      const idx = this.mindMapTrail.findIndex(w => w.toLowerCase() === termClean.toLowerCase());
      if (idx >= 0) {
        this.mindMapTrail = this.mindMapTrail.slice(0, idx + 1);
      } else {
        this.mindMapTrail = [...this.mindMapTrail.slice(-4), termClean];
      }
      void this.loadWordMetaFor(this.entry.term, this.id);
      void this.loadNounCountability(this.entry, this.id);
      void this.loadWordMindMap(this.entry.term, this.id);
      void this.loadMorphemeAssist(this.entry.term, this.id, false);
    }
  }

  async loadWordMetaFor(term, entryId) {
    if (!isSingleEnglishWord(term) || typeof this.plugin.dictionaries?.getWordMeta !== 'function') return;
    try {
      const meta = await this.plugin.dictionaries.getWordMeta(term);
      if (this.id !== entryId || this.plugin.lifecycle?.signal?.aborted) return;
      if (JSON.stringify(meta) !== JSON.stringify(this.wordMeta)) {
        this.wordMeta = meta || null;
        this.update();
      }
    } catch (err) {
      ciyuDiagLog('lookup:wordFamily', err);
    }
  }

  async loadNounCountability(entry, entryId) {
    if (!entry || !isSingleEnglishWord(entry.term) || typeof this.plugin.dictionaries?.analyzeNounCountability !== 'function') {
      return;
    }
    try {
      const info = await this.plugin.dictionaries.analyzeNounCountability(entry, entry.context || this.context || '');
      if (this.id !== entryId || this.plugin.lifecycle?.signal?.aborted) return;
      this.nounCountability = info || null;
      this.update();
    } catch (err) {
      ciyuDiagLog('lookup:countability', err);
    }
  }

  async analyzeCountabilityAi(displayed) {
    if (!this.nounCountability || !displayed || displayed.id !== this.id || !this.entry) return;
    const settings = this.plugin.settings;
    const provider = settings.inference?.provider || 'ollama';
    const cloudActive = Boolean(resolveCloudRoute(settings));
    if (detectPlatform().isMobile && !cloudActive && provider === 'ollama') {
      new Notice('移动端未配置云端 AI，当前已展示离线可数性情景。');
      return;
    }
    this.countabilityRequest?.abort();
    const req = new AbortController();
    this.countabilityRequest = req;
    this.nounCountability = { ...this.nounCountability, aiLoading: true };
    this.update();
    try {
      const ai = await fetchNounCountabilityWithModel(
        settings,
        this.entry.term,
        this.entry.context || this.context || '',
        req.signal
      );
      if (this.id !== displayed.id || req.signal.aborted || this.plugin.lifecycle?.signal?.aborted) return;
      this.nounCountability = {
        ...ai,
        aiLoading: false,
        aiEnhanced: true,
      };
      this.update();
      new Notice(`已用 AI 补充「${this.entry.term}」的 ${ai.scenarios.length} 条可数性情景。`);
    } catch (err) {
      if (this.id !== displayed.id || req.signal.aborted || this.plugin.lifecycle?.signal?.aborted) return;
      this.nounCountability = { ...this.nounCountability, aiLoading: false };
      this.update();
      new Notice(err?.message || 'AI 情景辨析暂未连接，已保留离线可数性说明。');
    }
  }

  entryWithSelectedCountability(baseEntry) {
    const picked = (this.nounCountability?.scenarios || []).filter(s => s.selected);
    if (!picked.length) return baseEntry;
    const formatted = picked.map(s => {
      const parts = [s.meaningZh];
      if (s.usage) parts.push(s.usage);
      if (s.example) parts.push(`例：${s.example}`);
      return `${s.tag} — ${parts.join(' · ')}`;
    });
    const out = [];
    const seen = new Set();
    for (const item of [...(baseEntry.countability || []), ...formatted]) {
      const k = normalizeWordHeadingKey(item);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(item);
    }
    return { ...baseEntry, countability: out };
  }

  async loadWordMindMap(term, entryId) {
    if (!isSingleEnglishWord(term) || typeof this.plugin.dictionaries?.buildWordMindMap !== 'function') return;
    try {
      const graph = await this.plugin.dictionaries.buildWordMindMap(term, this.entry);
      if (this.id !== entryId || this.plugin.lifecycle?.signal?.aborted) return;
      if (!graph || !graph.nodes?.length) {
        this.wordMindMap = null;
        this.update();
        return;
      }
      this.wordMindMap = {
        status: 'ready',
        word: graph.word,
        meaningCue: graph.meaningCue || '',
        source: graph.source || '离线词网',
        aiEnhanced: false,
        trail: this.mindMapTrail.length ? [...this.mindMapTrail] : [graph.word],
        nodes: graph.nodes,
      };
      this.update();
    } catch (err) {
      ciyuDiagLog('lookup:mindMap', err);
    }
  }

  async divergeMindMapAi(entry) {
    if (!this.wordMindMap || !entry || entry.id !== this.id) return;
    const settings = this.plugin.settings;
    const provider = settings.inference?.provider || 'ollama';
    const cloudActive = Boolean(resolveCloudRoute(settings));
    if (detectPlatform().isMobile && !cloudActive && provider === 'ollama') {
      new Notice('移动端未配置云端 AI，当前已展示完整离线词网。');
      return;
    }
    this.mindMapRequest?.abort();
    const req = new AbortController();
    this.mindMapRequest = req;
    this.wordMindMap = { ...this.wordMindMap, status: 'loading-ai' };
    this.update();
    try {
      const ai = await fetchWordMindMapWithModel(settings, this.entry.term, this.entry.translation, req.signal);
      if (this.id !== entry.id || req.signal.aborted || this.plugin.lifecycle?.signal?.aborted) return;
      const existingByWord = new Set((this.wordMindMap.nodes || []).map(n => n.word.toLowerCase()));
      const mergedNodes = [...(this.wordMindMap.nodes || [])];
      const tagMap = { syn: 'AI 近义', ant: 'AI 反义', fam: 'AI 词族', assoc: 'AI 联想' };
      for (const grp of ['syn', 'ant', 'fam', 'assoc']) {
        const list = Array.isArray(ai?.[grp]) ? ai[grp] : [];
        let grpCount = mergedNodes.filter(n => n.group === grp).length;
        for (const item of list) {
          if (grpCount >= 5) break;
          const low = String(item.word || '').trim().toLowerCase();
          if (!low || existingByWord.has(low)) continue;
          existingByWord.add(low);
          mergedNodes.push({
            id: `${grp}-ai-${low.replace(/[^a-z0-9]+/gu, '-')}`,
            group: grp,
            word: item.word,
            cue: item.cue || '',
            tag: tagMap[grp],
            selected: false,
          });
          grpCount++;
        }
      }
      this.wordMindMap = {
        ...this.wordMindMap,
        status: 'ready',
        source: '离线词网 + AI 发散',
        aiEnhanced: true,
        nodes: mergedNodes,
      };
      this.update();
    } catch (err) {
      if (this.id !== entry.id || req.signal.aborted || this.plugin.lifecycle?.signal?.aborted) return;
      this.wordMindMap = { ...this.wordMindMap, status: 'ready' };
      this.update();
      new Notice(err?.message || 'AI 发散暂未连接，已保留离线词网。');
    }
  }

  jumpMindMapWord(word) {
    const cleanWord = clean(word, 80);
    if (!cleanWord) return;
    void this.search(cleanWord, false, false, false, false, true);
  }

  entryWithSelectedMindMap(baseEntry, format = 'list', options = {}) {
    const allNodes = this.wordMindMap?.nodes || [];
    const checked = allNodes.filter(n => n.selected);
    const groupSet = Array.isArray(options.visibleGroups) && options.visibleGroups.length
      ? new Set(options.visibleGroups)
      : null;
    const nodes = checked.length > 0
      ? checked
      : (options.fallbackVisible ? allNodes.filter(n => !groupSet || groupSet.has(n.group)) : []);
    if (!nodes.length) return baseEntry;
    if (format === 'mermaid') {
      const mermaidBlock = buildMindMapMermaidBlock(baseEntry.term, nodes);
      return mermaidBlock ? { ...baseEntry, mindmapMermaid: mermaidBlock } : baseEntry;
    }
    const formatNode = n => (n.cue ? `${n.word} — ${n.cue}` : n.word);
    const dedup = list => {
      const out = [];
      const seen = new Set();
      for (const item of list) {
        const k = normalizeWordHeadingKey(item);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        out.push(item);
      }
      return out;
    };
    const existingDerivKeys = new Set(
      (baseEntry.derivatives || []).map(raw => {
        const [w] = splitBilingual(String(raw || ''));
        return normalizeWordHeadingKey(w || raw);
      })
    );
    const notInDeriv = n => !existingDerivKeys.has(normalizeWordHeadingKey(n.word));
    const syns = nodes.filter(n => n.group === 'syn' && notInDeriv(n)).map(formatNode);
    const ants = nodes.filter(n => n.group === 'ant' && notInDeriv(n)).map(formatNode);
    const fams = nodes.filter(n => n.group === 'fam').map(formatNode);
    const assocs = nodes.filter(n => n.group === 'assoc' && notInDeriv(n)).map(formatNode);
    return {
      ...baseEntry,
      ...(syns.length ? { synonyms: dedup([...(baseEntry.synonyms || []), ...syns]) } : {}),
      ...(ants.length ? { antonyms: dedup([...(baseEntry.antonyms || []), ...ants]) } : {}),
      ...(fams.length ? { derivatives: dedup([...(baseEntry.derivatives || []), ...fams]) } : {}),
      ...(assocs.length ? { associations: dedup([...(baseEntry.associations || []), ...assocs]) } : {}),
    };
  }

  buildMorphemeItems(roots = [], derivatives = []) {
    const items = [];
    const existingRoots = new Set((this.entry?.roots || []).map(v => normalizeWordHeadingKey(v)));
    const existingDerivs = new Set((this.entry?.derivatives || []).map(v => normalizeWordHeadingKey(v)));

    roots.forEach((raw, idx) => {
      const m = /^([^（(]+?)\s*[（(](.+)[）)]$/u.exec(raw);
      items.push({
        id: `root-${idx}-${raw}`,
        kind: 'root',
        label: m ? m[1].trim() : raw,
        meaningZh: m ? m[2].trim() : undefined,
        rawText: raw,
        selected: existingRoots.has(normalizeWordHeadingKey(raw)),
      });
    });

    derivatives.forEach((raw, idx) => {
      const [word, zh] = splitBilingual(raw);
      items.push({
        id: `deriv-${idx}-${raw}`,
        kind: 'derivative',
        label: word.trim() || raw,
        meaningZh: zh.trim() || undefined,
        rawText: raw,
        selected: existingDerivs.has(normalizeWordHeadingKey(raw)),
      });
    });

    return items;
  }

  async loadMorphemeAssist(term, entryId, forceRefresh = false) {
    if (!isSingleEnglishWord(term)) return;
    this.morphemeRequest?.abort();
    const req = new AbortController();
    this.morphemeRequest = req;

    const settings = this.plugin.settings;
    const modelName = settings.inference?.model || settings.model || '本地模型';
    const cacheKey = JSON.stringify([settings.port, settings.model, settings.inference, term.toLowerCase()]);
    this.plugin.morphemeCache ??= new Map();

    // 0ms 离线核心词根库（roots-core.json.gz）优先查出结构化词素积木、演变链与同源词
    const offlineEtymology = await this.plugin.dictionaries?.analyzeWordEtymologyOffline?.(term).catch(() => null) || null;
    if (this.id !== entryId || req.signal.aborted || this.plugin.lifecycle?.signal.aborted) return;

    if (!forceRefresh && this.entry?.roots?.length > 0 && this.entry?.derivatives?.length > 0) {
      this.morphemeAssist = {
        status: 'ready',
        modelName: offlineEtymology ? '离线核心词根库' : modelName,
        items: this.buildMorphemeItems(this.entry.roots, this.entry.derivatives),
        etymology: offlineEtymology,
      };
      this.update();
      return;
    }

    if (!forceRefresh && this.plugin.morphemeCache.has(cacheKey)) {
      const cached = this.plugin.morphemeCache.get(cacheKey);
      if (this.id !== entryId || req.signal.aborted) return;
      this.morphemeAssist = {
        status: 'ready',
        modelName,
        items: this.buildMorphemeItems(cached.roots, cached.derivatives),
        etymology: cached.etymology || offlineEtymology,
      };
      this.update();
      return;
    }

    // 0ms 立即挂载离线词源卡片，同时保持 AI 模块处于 loading 态直到模型返回或回退
    this.morphemeAssist = {
      status: 'loading',
      modelName,
      items: [],
      etymology: offlineEtymology,
    };
    this.update();

    const offline = await this.plugin.dictionaries?.analyzeWordFamily?.(term).catch(() => ({ roots: [], derivatives: [] }))
      || { roots: [], derivatives: [] };
    if (this.id !== entryId || req.signal.aborted || this.plugin.lifecycle?.signal.aborted) return;

    const offlineRootsCombined = offlineEtymology
      ? offlineEtymology.morphemes.map(m => `${m.form}（${m.meaningZh}）`)
      : offline.roots;
    const offlineDerivsCombined = offline.derivatives.length > 0
      ? offline.derivatives
      : (offlineEtymology?.morphemes.flatMap(m => m.cognates || []) || []).slice(0, 6).map(c => `${c.word} — ${c.meaningZh}`);

    // 移动端（iOS / iPadOS）若当前为本机回环 Ollama，跳过必定不可达的 127.0.0.1 请求，0ms 立即展示离线词库构词分析
    const provider = settings.inference?.provider || 'ollama';
    if (detectPlatform().isMobile && provider === 'ollama') {
      const mobilePack = { roots: offlineRootsCombined, derivatives: offlineDerivsCombined, etymology: offlineEtymology };
      this.plugin.morphemeCache.set(cacheKey, mobilePack);
      this.morphemeAssist = {
        status: 'ready',
        modelName: offlineEtymology ? '离线核心词根库' : '离线词库构词分析',
        items: this.buildMorphemeItems(mobilePack.roots, mobilePack.derivatives),
        etymology: offlineEtymology,
      };
      this.update();
      return;
    }

    const mergeUnique = (primary = [], fallback = [], maxCount = 6) => {
      const seen = new Set();
      const out = [];
      for (const raw of [...primary, ...fallback]) {
        const text = String(raw || '').trim();
        if (!text) continue;
        const head = text.split(/\s+(?:—|–|\||-)\s+|[（(]/u)[0].trim().toLowerCase();
        const k = head || text.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(text);
        if (out.length >= maxCount) break;
      }
      return out;
    };

    try {
      // 构建离线事实锚定上下文（Grounding Payload），供 AI 防幻觉引擎与客户端 4 道硬校验使用
      const dictLoaded = this.plugin.dictionaries?.loaded;
      const lookupWord = w => {
        if (!dictLoaded) return null;
        for (const maybePromise of dictLoaded.values()) {
          if (maybePromise && typeof maybePromise.then !== 'function' && Object.hasOwn(maybePromise, w)) {
            const rec = maybePromise[w];
            if (rec?.[1]) return { meaningZh: compactDictGloss(rec[1]) };
          }
        }
        return null;
      };
      const groundContext = {
        dictGloss: this.entry?.translation || '',
        offlineDetail: offlineEtymology,
        offlineRootHint: offlineEtymology?.morphemes?.find(m => m.role === 'root') || null,
        knownFamily: offline.derivatives.map(d => d.split(/\s+(?:—|–|\||-)\s+/u)[0].trim()).filter(Boolean),
        lookupWord: dictLoaded && dictLoaded.size > 0 ? lookupWord : null,
      };
      const fetchMorphemes = /** @type {(settings: any, term: string, signal?: AbortSignal, groundContext?: any) => Promise<any>} */ (/** @type {unknown} */ (fetchWordMorphemesWithModel));
      const data = await fetchMorphemes(settings, term, req.signal, groundContext);
      if (this.id !== entryId || req.signal.aborted || this.plugin.lifecycle?.signal.aborted) return;
      const merged = {
        roots: data.roots.length > 0 ? data.roots : offlineRootsCombined,
        derivatives: data.derivatives.length > 0
          ? (data.derivatives.length < 2 && offlineDerivsCombined.length > 0
            ? mergeUnique(data.derivatives, offlineDerivsCombined, 6)
            : data.derivatives)
          : offlineDerivsCombined,
        etymology: data.etymology || offlineEtymology,
      };
      this.plugin.morphemeCache.set(cacheKey, merged);
      if (this.plugin.morphemeCache.size > 128) {
        this.plugin.morphemeCache.delete(this.plugin.morphemeCache.keys().next().value);
      }
      this.morphemeAssist = {
        status: 'ready',
        modelName: data.roots.length === 0 && data.derivatives.length === 0 && (offlineRootsCombined.length > 0 || offlineDerivsCombined.length > 0)
          ? (offlineEtymology ? '离线核心词根库' : '离线词库构词分析')
          : modelName,
        items: this.buildMorphemeItems(merged.roots, merged.derivatives),
        etymology: merged.etymology,
      };
      this.update();
    } catch (err) {
      if (this.id !== entryId || req.signal.aborted || this.plugin.lifecycle?.signal.aborted) return;
      if (offlineRootsCombined.length > 0 || offlineDerivsCombined.length > 0 || offlineEtymology) {
        this.morphemeAssist = {
          status: 'ready',
          modelName: offlineEtymology ? '离线核心词根库' : '离线词库构词分析',
          items: this.buildMorphemeItems(offlineRootsCombined, offlineDerivsCombined),
          etymology: offlineEtymology,
        };
        this.update();
        return;
      }
      this.morphemeAssist = {
        status: 'error',
        modelName,
        errorMessage: err?.message || '本地模型暂未连接，启动 Ollama 后可点击「重析」。',
        items: [],
        etymology: null,
      };
      this.update();
    }
  }

  entryWithSelectedMorphemes(baseEntry) {
    const items = this.morphemeAssist?.items || [];
    const pickedRoots = items.filter(i => i.selected && i.kind === 'root').map(i => i.rawText);
    const pickedDerivs = items.filter(i => i.selected && i.kind === 'derivative').map(i => i.rawText);
    if (!pickedRoots.length && !pickedDerivs.length) return baseEntry;
    const dedup = list => {
      const out = [];
      const seen = new Set();
      for (const item of list) {
        const k = normalizeWordHeadingKey(item);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        out.push(item);
      }
      return out;
    };
    return {
      ...baseEntry,
      roots: dedup([...(baseEntry.roots || []), ...pickedRoots]),
      derivatives: dedup([...(baseEntry.derivatives || []), ...pickedDerivs]),
    };
  }

  async checkArchiveMatch(term, entryId) {
    if (!this.plugin.findArchivedWord || !term) return;
    try {
      const hit = await this.plugin.findArchivedWord(term);
      if (this.id !== entryId || this.plugin.lifecycle?.signal.aborted) return;
      this.archivedMatch = hit
        ? {
            date: hit.date,
            notePath: hit.notePath,
            term: hit.term,
            blockId: hit.blockId,
            line: hit.line,
            isToday: hit.isToday,
          }
        : null;
      this.update();
    } catch (err) {
      ciyuDiagLog('lookup:wordMeta', err);
    }
  }

  inspectReverseWord(word) {
    if (!word) return;
    void this.search(word, false, false, false, true);
  }

  async pickPinyinCandidate(zh, openFull = false) {
    const cleanZh = String(zh || '').trim();
    if (!cleanZh) return;
    const activeCandidates = this.status === 'reverse'
      ? (this.reverseResult?.pinyinCandidates || [])
      : (this.suggestionsPinyinCandidates || []);
    const activeSource = this.status === 'reverse'
      ? (this.reverseResult?.pinyinSourceQuery || this.query)
      : this.query.trim();
    const matchedCand = activeCandidates.find(c => c.zh === cleanZh);
    const formatted = matchedCand?.formattedPinyin || matchedCand?.pinyin
      || (this.status === 'reverse' ? this.reverseResult?.pinyinFormatted : this.suggestionsPinyinFormatted)
      || '';

    if (this.status === 'empty' && !openFull) {
      const seq = ++this._suggestSeq;
      try {
        const rev = await this.plugin.dictionaries?.searchByChinese(cleanZh, { limit: 6 });
        if (seq !== this._suggestSeq || this.status !== 'empty' || this.plugin.lifecycle?.signal?.aborted) return;
        if (!rev || !rev.items.length) return;
        this.suggestions = rev.items.map(it => ({
          word: it.word,
          phonetic: it.phonetic || undefined,
          meaningZh: it.meaningZh,
          matchKind: 'pinyin',
          pinyinZh: cleanZh,
        }));
        this.suggestionsKind = 'pinyin';
        this.suggestionsTotalCount = rev.totalCount || 0;
        this.suggestionsPinyinZh = cleanZh;
        this.suggestionsPinyinFormatted = formatted;
        this.suggestionsPinyinCandidates = activeCandidates;
        this.update();
      } catch {}
      return;
    }

    this.clearPendingSuggestions();
    this.request?.abort();
    this.breakdownRequest?.abort();
    this.sentenceBreakdown = null;
    const request = new AbortController();
    this.request = request;
    this.checkingDictionary = true;
    this.status = 'loading';
    this.update();
    try {
      const rev = await this.plugin.dictionaries?.searchByChinese(cleanZh);
      if (request.signal.aborted || this.plugin.lifecycle?.signal?.aborted) return;
      this.checkingDictionary = false;
      if (rev && rev.items.length) {
        if (activeSource) rev.pinyinSourceQuery = activeSource;
        if (formatted) rev.pinyinFormatted = formatted;
        if (activeCandidates.length) rev.pinyinCandidates = activeCandidates;
        this.reverseResult = rev;
        this.lastReverseResult = rev;
        this.status = 'reverse';
        this.plugin.recentQueries = [cleanZh, ...(this.plugin.recentQueries || []).filter(v => v !== cleanZh)].slice(0, 10);
        this.update();
        this.plugin.refresh(['lookup']);
        return;
      }
      this.status = 'miss';
      this.update();
    } catch {
      if (request.signal.aborted || this.plugin.lifecycle?.signal?.aborted) return;
      this.status = 'miss';
      this.update();
    }
  }

  returnToReverse() {
    if (!this.lastReverseResult) return;
    this.request?.abort();
    this.morphemeRequest?.abort();
    this.entry = null;
    this.enrichment = null;
    this.morphemeAssist = null;
    this.archivedMatch = null;
    this.reverseResult = this.lastReverseResult;
    this.query = this.lastReverseResult.query;
    this.status = 'reverse';
    this.update();
  }

  async quickAddReverseWord(word) {
    const term = clean(word, 120);
    if (!term) return;
    const normTerm = dictionaryKey(term);
    if (this.plugin.cards.some(card => dictionaryKey(card.term || '') === normTerm)) {
      new Notice(`「${term}」已在生词本中。`);
      return;
    }
    const match = await this.plugin.dictionaries?.findAnyPack(term, '');
    let payload = match?.entry;
    if (!payload) {
      const revHit = this.reverseResult?.items?.find(it => it.word.toLowerCase() === term.toLowerCase());
      const mmHit = !revHit ? this.wordMindMap?.nodes?.find(n => n.word.toLowerCase() === term.toLowerCase()) : null;
      if (!revHit && !mmHit) return;
      payload = entryFields({
        term: revHit?.word || mmHit.word,
        pronunciation: revHit?.phonetic || mmHit?.phonetic || '',
        partOfSpeech: revHit?.pos || '',
        translation: revHit?.meaningZh || mmHit?.cue || '',
      });
    }
    await this.plugin.addCard(payload, this.source);
    this.update();
    new Notice(`已将「${payload.term}」加入生词本。`);
  }

  async quickAddReverseWordsBatch(words) {
    const list = Array.isArray(words) ? words.map(w => clean(w, 120)).filter(Boolean) : [];
    if (!list.length) return;
    const existingKeys = new Set(this.plugin.cards.map(card => dictionaryKey(card.term || '')));
    const batchItems = [];
    for (const term of list) {
      const norm = dictionaryKey(term);
      if (existingKeys.has(norm)) continue;
      existingKeys.add(norm);
      const match = await this.plugin.dictionaries?.findAnyPack(term, '');
      let payload = match?.entry;
      if (!payload) {
        const revHit = this.reverseResult?.items?.find(it => it.word.toLowerCase() === term.toLowerCase());
        if (!revHit) continue;
        payload = entryFields({
          term: revHit.word,
          pronunciation: revHit.phonetic || '',
          partOfSpeech: revHit.pos || '',
          translation: revHit.meaningZh || '',
        });
      }
      batchItems.push({ entry: payload, source: this.source });
    }
    if (!batchItems.length) {
      new Notice('所选词条均已在生词本中。');
      return;
    }
    const res = await this.plugin.addCardsBatch(batchItems);
    this.update();
    if (res?.added > 0) {
      new Notice(`已批量收入 ${res.added} 个反查生词至生词本`);
    }
  }

  currentArchiveAddonSig() {
    const morphIds = (this.morphemeAssist?.items || []).filter(i => i.selected).map(i => `m:${i.id}`);
    const cnIds = (this.nounCountability?.scenarios || []).filter(s => s.selected).map(s => `c:${s.id}`);
    return [...morphIds, ...cnIds].join(',');
  }

  jumpToWord(word) {
    const next = clean(word, 120);
    if (!next) return;
    const prev = clean(this.entry?.term || this.query || '', 120);
    if (prev && prev.toLowerCase() !== next.toLowerCase()) {
      this.lookupTrail = [...(this.lookupTrail || []).filter(w => w.toLowerCase() !== prev.toLowerCase()), prev].slice(-20);
    }
    void this.search(next, false, false, false, false, false, true);
  }

  returnToPreviousWord() {
    if (!this.lookupTrail?.length) return;
    const prev = this.lookupTrail.pop();
    if (!prev) return;
    void this.search(prev, false, false, false, false, false, true);
  }

  /** @returns {import('./ciyu-ui/types').LookupViewProps} */
  props() {
    const key = this.entry ? duplicateKey(this.entry) : '';
    const vocabCardByNorm = (this.reverseResult || this.wordMindMap || this.entry)
      ? new Map(this.plugin.cards.map(card => [dictionaryKey(card.term || ''), card]))
      : null;
    const vocabTerms = vocabCardByNorm ? new Set(vocabCardByNorm.keys()) : null;
    let reverseResult = null;
    if (this.reverseResult) {
      reverseResult = {
        ...this.reverseResult,
        items: this.reverseResult.items.map(it => ({
          ...it,
          inVocabulary: vocabTerms.has(dictionaryKey(it.word)),
        })),
      };
    }
    let wordMindMap = null;
    if (this.wordMindMap) {
      const derivHeads = new Set(
        (this.entry?.derivatives || []).map(raw => {
          const [w] = splitBilingual(String(raw || ''));
          return normalizeWordHeadingKey(w || raw);
        })
      );
      wordMindMap = {
        ...this.wordMindMap,
        nodes: (this.wordMindMap.nodes || []).map(n => ({
          ...n,
          inVocabulary: vocabTerms.has(dictionaryKey(n.word)),
          inDerivatives: derivHeads.has(normalizeWordHeadingKey(n.word)),
        })),
      };
    }
    // 熟词串记：当同源派生词或离线词网中存在用户生词本已收熟词时，提取最多 5 个作为轻关联锚点
    const knownAnchors = [];
    if (this.entry && vocabCardByNorm && vocabCardByNorm.size > 0) {
      const selfNorm = dictionaryKey(this.entry.term || '');
      const seenAnchor = new Set([selfNorm]);
      const tryPushAnchor = (rawWord, relation) => {
        if (knownAnchors.length >= 5) return;
        const norm = dictionaryKey(String(rawWord || ''));
        if (!norm || seenAnchor.has(norm)) return;
        const card = vocabCardByNorm.get(norm);
        if (!card) return;
        seenAnchor.add(norm);
        knownAnchors.push({
          word: card.term,
          meaningZh: String(card.translation || '').split(/\r?\n/u)[0].slice(0, 20),
          relation,
        });
      };
      for (const raw of this.entry.derivatives || []) {
        const [w] = splitBilingual(String(raw || ''));
        tryPushAnchor(w || raw, '同源');
      }
      for (const node of this.wordMindMap?.nodes || []) {
        const rel = node.group === 'fam' ? '同源' : node.group === 'syn' ? '近义' : node.group === 'ant' ? '反义' : '形近';
        tryPushAnchor(node.word, rel);
      }
    }
    const clip = this.entry?.audioClip;
    const playingClipKey = this.plugin.cet6Controller?.playingAudioClipKey || '';
    const isPlayingAudioClip = Boolean(clip && playingClipKey === `${clip.paperId}:${clip.startSec}:${clip.endSec}`);
    const matchedVocabCard = this.entry ? vocabCardByNorm.get(dictionaryKey(this.entry.term || '')) : null;
    const isUnmasteredVocab = Boolean(matchedVocabCard && Number(matchedVocabCard.fsrs?.stability || 0) < 21);
    const pretestBlurGloss = Boolean(this.plugin.settings?.pretestBlurVocabGloss && isUnmasteredVocab);
    const cardEncounters = matchedVocabCard
      ? normalizeCardEncounters(matchedVocabCard.encounters).map(e => ({
          ...e,
          noteTitle: e.source ? e.source.split('/').pop().replace(/\.md$/iu, '') : '',
        }))
      : [];
    const wordWiseActive = (this.plugin.settings?.wordWiseLevel || 'off') !== 'off';
    return {
      query: this.query, status: this.status, errorDetail: this.error, nativeError: this.nativeError, checkingDictionary: this.checkingDictionary, sentenceTranslation: this.sentenceTranslation,
      detailsExpanded: this.expanded,
      recentQueries: this.plugin.recentQueries || [],
      suggestions: this.suggestions || [],
      suggestionsKind: this.suggestionsKind || 'prefix',
      suggestionsTotalCount: this.suggestionsTotalCount || 0,
      suggestionsPinyinZh: this.suggestionsPinyinZh || undefined,
      suggestionsPinyinFormatted: this.suggestionsPinyinFormatted || undefined,
      suggestionsPinyinCandidates: this.suggestionsPinyinCandidates?.length ? this.suggestionsPinyinCandidates : undefined,
      reverseResult,
      reverseBackQuery: this.status === 'success' && this.lastReverseResult ? this.lastReverseResult.query : null,
      reverseBackCount: this.status === 'success' && this.lastReverseResult ? this.lastReverseResult.totalCount : 0,
      mindMapBackWord: this.status === 'success' && this.mindMapTrail.length > 1
        ? this.mindMapTrail[this.mindMapTrail.length - 2]
        : null,
      mindMapRootWord: this.status === 'success' && this.mindMapTrail.length > 1
        ? this.mindMapTrail[0]
        : null,
      lookupBackWord: this.status === 'success' && this.lookupTrail?.length > 0
        ? this.lookupTrail[this.lookupTrail.length - 1]
        : null,
      activeModelName: this.plugin.settings.inference?.model || this.plugin.settings.model,
      targetNotePath: this.target?.file.path || '',
      isSpeaking: this.plugin.spokenTerm === (this.entry?.term || this.query) && Boolean(this.plugin.spokenTerm),
      ocrBusy: Boolean(this.ocrBusy),
      ocrResult: this.ocrResult || null,
      result: this.entry && (() => {
        const matchedCard = this.plugin.cards.find(card => duplicateKey(card) === key);
        const encCount = Math.max(
          matchedCard ? 1 : 0,
          (matchedCard?.encounters?.length || 0) + (matchedCard ? 1 : 0),
          cardEncounters.length
        );
        const rawLastSrc = matchedCard?.encounters?.[matchedCard.encounters.length - 1]?.source || matchedCard?.source || '';
        const cleanLastSrc = rawLastSrc ? String(rawLastSrc).split('/').pop().replace(/\.md$/iu, '') : '';
        const rawLastReview = matchedCard?.lastReviewedAt || matchedCard?.fsrs?.lastReview || '';
        const lastReviewTs = rawLastReview ? Date.parse(String(rawLastReview)) : NaN;
        const lastReviewedDaysAgo = Number.isFinite(lastReviewTs)
          ? Math.max(0, Math.floor((Date.now() - lastReviewTs) / 86400000))
          : undefined;
        const memoryEcho = matchedCard
          ? {
              encounterCount: Math.max(2, encCount),
              lastSource: cleanLastSrc || undefined,
              reviewReps: Number(matchedCard.fsrs?.reps ?? matchedCard.reviews ?? 0),
              lapses: Number(matchedCard.fsrs?.lapses ?? 0),
              lastReviewedDaysAgo,
            }
          : null;
        return displayWord(this.entry, this.id, this.source || matchedCard?.source || '', {
          lookupProvider: this.resultProvider,
          ...(String(this.resultProvider || '').includes('整句翻译') ? { kind: 'sentence' } : {}),
          ...(!this.entry?.context && matchedCard?.context ? { sourceSentence: matchedCard.context } : {}),
          inVocabulary: Boolean(matchedCard),
          savedToday: (this.saved?.id === this.id && this.saved?.date === localDay()
            && this.saved?.folder === this.plugin.settings.archiveFolder)
            || Boolean(this.archivedMatch?.isToday),
          savedArchiveSig: this.saved?.id === this.id ? (this.saved?.sig ?? '') : '',
          archivedMatch: this.archivedMatch || null,
          morphemeAssist: this.morphemeAssist || null,
          wordMindMap,
          nounCountability: this.nounCountability || null,
          wordMeta: this.wordMeta || null,
          knownAnchors: knownAnchors.length ? knownAnchors : undefined,
          encounters: cardEncounters.length ? cardEncounters : undefined,
          memoryEcho,
          pretestBlurGloss,
          wordWiseActive,
          isPlayingAudioClip,
          isStreaming: Boolean(this.isStreaming),
          sentenceBreakdown: this.sentenceBreakdown || null,
          examSourceLabel: this.examSourceLabel || this.entry?.examSourceLabel || undefined,
          confusableGroup: !this.sentenceTranslation && typeof findConfusableGroup === 'function'
            ? findConfusableGroup(this.entry?.term)
            : null,
        });
      })(),
      todayHub: this.status === 'empty' && typeof this.plugin.computeTodayHub === 'function'
        ? this.plugin.computeTodayHub()
        : null,
      showOnboarding: !this.plugin.settings.onboardingDone
        && (this.plugin.cards?.length || 0) === 0
        && (this.plugin.recentQueries?.length || 0) === 0,
      onboardingExamGoal: /** @type {'cet6' | 'cet4' | 'general'} */ (this.plugin.cet6Controller?.examLevel === 'cet4' ? 'cet4' : 'cet6'),
      onboardingDailyGoal: Math.max(5, Math.min(100, Number(this.plugin.settings.dailyGoalWords) || 10)),
    };
  }

  /**
   * 方案 4d：长难句一键拆解（优先云端/本地 AI 精析，未连接模型时无缝 0ms 离线拆解）
   */
  async analyzeSentenceBreakdown() {
    const sentence = clean(this.entry?.term || '', 1200);
    if (!sentence) return;
    this.breakdownRequest?.abort();
    const req = new AbortController();
    this.breakdownRequest = req;
    const settings = this.plugin.settings;
    const hasAi = Boolean(resolveCloudRoute(settings) || settings.inference || settings.model);
    const vocabSet = new Set(this.plugin.cards.map(c => dictionaryKey(c.term || '')));

    const runOffline = async () => {
      let dictMap = null;
      try {
        const primaryPack = this.plugin.settings.dictionaryPacks?.[0] || 'common';
        dictMap = await this.plugin.dictionaries?.load?.(primaryPack);
      } catch {}
      const syncLookup = word => {
        const k = dictionaryKey(word);
        const raw = dictMap instanceof Map ? dictMap.get(k) : dictMap?.[k];
        if (!raw) return null;
        const meaningZh = typeof compactDictGloss === 'function'
          ? compactDictGloss(raw.t || raw.translation || '')
          : String(raw.t || raw.translation || '').split(/\r?\n/u)[0];
        if (!meaningZh) return null;
        return {
          word: raw.w || word,
          phonetic: raw.p || raw.phonetic || '',
          meaningZh,
          inVocabulary: vocabSet.has(k),
          examBoost: raw.tag ? 10 : 0,
        };
      };
      return analyzeSentenceBreakdownOffline(sentence, syncLookup);
    };

    if (!hasAi) {
      this.sentenceBreakdown = await runOffline();
      this.update();
      return;
    }
    this.sentenceBreakdown = { status: 'loading', source: 'ai', clauses: [], keyWords: [] };
    this.update();
    try {
      const analyzeBreakdown = /** @type {(settings: any, sentence: string, signal?: AbortSignal) => Promise<any>} */ (/** @type {unknown} */ (analyzeSentenceBreakdownWithModel));
      const res = await analyzeBreakdown(settings, sentence, req.signal);
      if (req.signal.aborted || this.plugin.lifecycle.signal.aborted || clean(this.entry?.term || '', 1200) !== sentence) return;
      res.keyWords = (res.keyWords || []).map(kw => ({
        ...kw,
        inVocabulary: vocabSet.has(dictionaryKey(kw.word || '')),
      }));
      this.sentenceBreakdown = res;
      this.update();
    } catch (err) {
      if (req.signal.aborted || clean(this.entry?.term || '', 1200) !== sentence) return;
      // 模型暂不可用时自动降级到 0ms 离线拆解，绝不卡死用户
      this.sentenceBreakdown = await runOffline();
      this.update();
    }
  }

  chooseTarget() {
    this.plugin.chooseFile(file => {
      this.target = fileTarget(this.plugin, file);
      this.update();
    });
  }

  async runAction(name, displayedEntry, execute) {
    if (displayedEntry.id !== this.id || this.runningActions.has(name)) return;
    this.runningActions.add(name);
    try { await execute(this.entry, displayedEntry.id); }
    catch (error) { reportError(error); }
    finally { this.runningActions.delete(name); }
  }

  async openNative(term, provider) {
    if (this.nativePending) return;
    this.nativePending = true;
    if (this.nativeError) {
      this.nativeError = '';
      this.update();
    }
    try {
      await nativeQuery(term, provider, this.plugin);
    } catch (error) {
      if (term === this.query || term === this.entry?.term) {
        this.nativeError = error.message;
        this.update();
      }
      reportError(error);
    } finally {
      this.nativePending = false;
    }
  }

  async runImageOcr(bytes, sourceLabel = '图片识词') {
    if (this.ocrBusy) return;
    this.ocrBusy = true;
    this.update();
    try {
      const runRecognizeImage = /** @type {(plugin: any, bytes: Uint8Array) => Promise<{ lines: string[], text: string, words: string[] }>} */ (/** @type {unknown} */ (recognizeImageBytes));
      const res = await runRecognizeImage(this.plugin, bytes);
      const text = (res?.text || '').trim();
      const words = Array.isArray(res?.words) ? res.words : [];
      if (!text && words.length === 0) {
        this.ocrResult = null;
        this.update();
        new Notice('未在图片中识别到清晰的英文内容，请尝试框选更清晰的区域。');
        return;
      }
      const singleLine = text.replace(/\s+/gu, ' ').trim();
      if (words.length === 1 && singleLine.length <= 40) {
        this.ocrResult = null;
        this.update();
        await this.search(words[0]);
        return;
      }
      this.ocrResult = { text, words, sourceLabel };
      this.update();
      if (words.length > 0) {
        new Notice(`已从图片识别出 ${words.length} 个英文单词，点击任意词条即可查询。`);
      } else {
        new Notice('已识别图片文字，可点击「整段翻译」查看译文。');
      }
    } catch (error) {
      reportError(error);
    } finally {
      this.ocrBusy = false;
      this.update();
    }
  }

  async captureImageOcr() {
    if (this.ocrBusy) return;
    try {
      const bytes = await captureScreenImageBytes();
      if (!bytes) return;
      await this.runImageOcr(bytes, '截图识词');
    } catch (error) {
      reportError(error);
    }
  }

  callbacks(openSettings) {
    return {
      onQueryChange: query => this.setQuery(query),
      onClearQuery: () => this.setQuery(''),
      onCaptureImageOcr: detectPlatform().isMacDesktop ? () => void this.captureImageOcr() : undefined,
      onPasteImageOcr: detectPlatform().isMacDesktop ? bytes => void this.runImageOcr(bytes, '粘贴图片识词') : undefined,
      onDismissOcrResult: () => {
        this.ocrResult = null;
        this.update();
      },
      onRemoveRecentQuery: query => {
        this.plugin.recentQueries = (this.plugin.recentQueries || []).filter(value => value !== query);
        this.plugin.refresh(['lookup']);
        this.update();
      },
      onClearRecentQueries: () => {
        this.plugin.recentQueries = [];
        this.plugin.refresh(['lookup']);
        this.update();
        new Notice('已清空全部搜索记录');
      },
      onSearch: query => this.search(query),
      onPickPinyinCandidate: (zh, openFull) => void this.pickPinyinCandidate(zh, openFull),
      onInspectReverseWord: word => this.inspectReverseWord(word),
      onReturnToReverse: () => this.returnToReverse(),
      onJumpWord: word => this.jumpToWord(word),
      onReturnToPreviousWord: () => this.returnToPreviousWord(),
      onQuickAddReverseWord: word => safeUi(() => this.quickAddReverseWord(word)),
      onQuickAddReverseWordsBatch: words => safeUi(() => this.quickAddReverseWordsBatch(words)),
      onCancelSearch: () => this.cancel(),
      onRetrySearch: query => this.search(query, false, true),
      onQuickTranslate: query => this.search(query, false, true),
      onTranslateSentence: query => this.search(query, false, true, true),
      onOpenSettings: openSettings,
      onCompleteOnboarding: payload => safeUi(async () => {
        const goal = Math.max(5, Math.min(100, Math.round(Number(payload?.dailyGoalWords) || 10)));
        await this.plugin.commit(draft => {
          draft.settings.onboardingDone = true;
          draft.settings.dailyGoalWords = goal;
        }, ['lookup', 'review', 'settings']);
        if (
          (payload?.examGoal === 'cet4' || payload?.examGoal === 'cet6') &&
          typeof this.plugin.cet6Controller?.switchExamLevel === 'function'
        ) {
          await this.plugin.cet6Controller.switchExamLevel(payload.examGoal);
        }
        this.plugin.updateStatusBar?.();
        new Notice(`词屿已就绪：每日目标 ${goal} 词 · 离线词库随时可用`);
        this.update();
      }),
      onDismissOnboarding: () => safeUi(async () => {
        await this.plugin.commit(draft => {
          draft.settings.onboardingDone = true;
        }, ['lookup', 'settings']);
        this.update();
      }),
      onManualEntry: () => {
        const context = this.query === this.initialTerm && this.plugin.settings.useContext ? this.context : '';
        this.plugin.editEntry(entryFields({ term: this.query, context }), entry => this.setEntry(entry));
      },
      onNativeLookup: detectPlatform().isMacDesktop
        ? (term, provider) => this.openNative(term, provider) : undefined,
      onSpeakQuery: term => safeUi(() => this.plugin.speak(term)),
      onEnrich: displayed => {
        if (displayed.id === this.id) void this.search(this.entry.term, true);
      },
      onSpeak: entry => safeUi(() => this.plugin.speak(entry.term)),
      onSpeakWord: word => safeUi(() => this.plugin.speak(word)),
      onPeekWord: async rawWord => {
        const cleanW = String(rawWord || '').trim().replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/gu, '');
        if (!cleanW || cleanW.length < 2) return null;
        const candidates = [cleanW];
        // 兼容名词所有格（如 women's / today's）与尾部单引号
        const noPoss = cleanW.replace(/(?:'s|'|\u2019s|\u2019)$/iu, '');
        if (noPoss && noPoss.length >= 2 && noPoss !== cleanW) candidates.push(noPoss);
        try {
          for (const cand of candidates) {
            const key = dictionaryKey(cand);
            const savedCard = this.plugin.cards.find(c => dictionaryKey(c.term || '') === key);
            if (savedCard?.translation) {
              const firstLine = typeof compactDictGloss === 'function'
                ? compactDictGloss(savedCard.translation)
                : String(savedCard.translation).split(/\r?\n/u)[0].trim();
              return {
                word: savedCard.term || cand,
                phonetic: savedCard.pronunciation ? String(savedCard.pronunciation).replace(/^\/+|\/+$/gu, '') : '',
                meaningZh: firstLine || String(savedCard.translation).slice(0, 80),
                inVocabulary: true,
              };
            }
            const hit = await this.plugin.dictionaries?.findAnyPack?.(cand, '');
            const entry = hit?.entry;
            if (entry?.translation) {
              const firstLine = typeof compactDictGloss === 'function'
                ? compactDictGloss(entry.translation)
                : String(entry.translation).split(/\r?\n/u)[0].trim();
              const hitKey = dictionaryKey(entry.term || cand);
              const inVocab = this.plugin.cards.some(c => dictionaryKey(c.term || '') === hitKey);
              return {
                word: entry.term || cand,
                phonetic: entry.pronunciation ? String(entry.pronunciation).replace(/^\/+|\/+$/gu, '') : '',
                meaningZh: firstLine || String(entry.translation).slice(0, 80),
                inVocabulary: inVocab,
              };
            }
          }
          return null;
        } catch (err) {
          ciyuDiagLog('lookup:onPeekWord', err);
          return null;
        }
      },
      onPlayAudioClip: clip => safeUi(() => this.plugin.cet6Controller?.playAudioSlice?.(clip)),
      onToggleDetails: expanded => { this.expanded = expanded; this.update(); },
      onEditEntry: (id, patch) => {
        if (id !== this.id) return;
        const [translation, ...otherMeanings] = patch.meaningSummary.split(/\r?\n/u).map(value => value.trim()).filter(Boolean);
        if (!translation) return;
        this.setEntry({
          ...this.entry,
          translation,
          otherMeanings,
          context: patch.sourceSentence,
          note: patch.note,
          ...(Array.isArray(patch.roots) ? { roots: patch.roots } : {}),
          ...(Array.isArray(patch.derivatives) ? { derivatives: patch.derivatives } : {}),
        });
      },
      onEditAll: displayed => {
        if (displayed.id === this.id) this.plugin.editEntry(this.entry, entry => this.setEntry(entry));
      },
      onOpenTargetNote: () => this.chooseTarget(),
      onOpenSourceNote: path => safeUi(() => this.plugin.openSource(path)),
      onOpenArchiveMatch: match => safeUi(() =>
        this.plugin.openArchiveEntry(match.notePath, match.term, match.blockId, match.line)
      ),
      onToggleMorphemeModule: (entryId, itemId) => {
        if (entryId !== this.id || !this.morphemeAssist) return;
        this.morphemeAssist = {
          ...this.morphemeAssist,
          items: this.morphemeAssist.items.map(item =>
            item.id === itemId ? { ...item, selected: !item.selected } : item
          ),
        };
        this.update();
      },
      onToggleAllMorphemeModules: (entryId, selected) => {
        if (entryId !== this.id || !this.morphemeAssist) return;
        this.morphemeAssist = {
          ...this.morphemeAssist,
          items: this.morphemeAssist.items.map(item => ({ ...item, selected })),
        };
        this.update();
      },
      onRetryMorphemeAssist: displayed => {
        if (displayed.id === this.id && this.entry) {
          void this.loadMorphemeAssist(this.entry.term, this.id, true);
        }
      },
      onAddSelectedMorphemes: (displayed, targetKind) => this.runAction('morpheme-' + targetKind, displayed, async (entry, id) => {
        const pickedCount = (this.morphemeAssist?.items || []).filter(i => i.selected).length;
        if (!pickedCount) {
          new Notice('请先点击勾选要添加的词根词尾或派生词模块。');
          return;
        }
        const enriched = this.entryWithSelectedMorphemes(entry);
        this.entry = entryFields(enriched);
        if (targetKind === 'archive') {
          const date = localDay();
          const folder = this.plugin.settings.archiveFolder;
          const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
          await this.plugin.archive(enriched, this.source);
          const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
          this.saved = { id, date, folder };
          if (currentHit) {
            this.archivedMatch = {
              date: currentHit.date,
              notePath: currentHit.notePath,
              term: currentHit.term,
              blockId: currentHit.blockId,
              line: currentHit.line,
              isToday: currentHit.isToday,
            };
          }
          this.update();
          this.plugin.notifyArchiveWithJump(
            existingBefore
              ? `已将选中的 ${pickedCount} 个词根/派生词模块归类写入「${enriched.term}」词块。`
              : `已保存「${enriched.term}」及选中的 ${pickedCount} 个模块到今日归档。`,
            currentHit || existingBefore
          );
          return;
        }
        if (!this.target) {
          this.chooseTarget();
          return;
        }
        const target = this.target;
        const outcome = await this.plugin.insert(enriched, target);
        this.update();
        if (outcome === 'unchanged') {
          new Notice(`选中的模块已存在于 ${target.file.name} 的「${enriched.term}」词条中`);
        } else if (outcome === 'merged') {
          new Notice(`已将选中的 ${pickedCount} 个词根/派生词模块合并至 ${target.file.name} 的「${enriched.term}」词条`);
        } else {
          new Notice(`已将「${enriched.term}」及选中的 ${pickedCount} 个模块插入 ${target.file.name}`);
        }
      }),
      onQuickCollectCognate: (word, meaningZh) => safeUi(async () => {
        const cleanWord = String(word || '').trim();
        if (!cleanWord) return;
        const key = dictionaryKey(cleanWord);
        if (this.plugin.cards.some(c => dictionaryKey(c.term || '') === key)) {
          new Notice(`「${cleanWord}」已在生词本中`);
          return;
        }
        const hit = await this.plugin.dictionaries?.findAnyPack?.(cleanWord, '');
        const entry = hit?.entry
          ? entryFields({ ...hit.entry, term: cleanWord })
          : entryFields({ term: cleanWord, translation: String(meaningZh || cleanWord) });
        await this.plugin.addCard(entry, this.source);
        // 同步更新同源词抽屉里的「✓ 已收」状态
        if (this.morphemeAssist?.etymology?.morphemes) {
          this.morphemeAssist = {
            ...this.morphemeAssist,
            etymology: {
              ...this.morphemeAssist.etymology,
              morphemes: this.morphemeAssist.etymology.morphemes.map(m => ({
                ...m,
                cognates: m.cognates?.map(c =>
                  dictionaryKey(c.word) === key ? { ...c, inVocabulary: true } : c
                ),
              })),
            },
          };
        }
        this.update();
        new Notice(`已将同源词「${cleanWord}」收入生词本`);
      }),
      onRemoveCognate: word => safeUi(async () => {
        const cleanWord = String(word || '').trim();
        if (!cleanWord) return;
        const key = dictionaryKey(cleanWord);
        const targetCard = this.plugin.cards.find(c => dictionaryKey(c.term || '') === key);
        if (!targetCard) return;
        // 熟词防误删保护：已有复习历史（reviews / reps / step >= 0）的卡片拒绝静默删除，保护长期 FSRS 记忆曲线
        const hasReviewHistory =
          (Array.isArray(targetCard.reviews) && targetCard.reviews.length > 0)
          || Number(targetCard.reps || 0) > 0
          || (typeof targetCard.step === 'number' && targetCard.step >= 0);
        if (hasReviewHistory) {
          new Notice(`「${cleanWord}」已有复习记录，请前往生词本管理，避免误删记忆曲线。`, 4500);
          return;
        }
        const removedSnapshot = { ...targetCard };
        await this.plugin.commit(draft => {
          draft.cards = draft.cards.filter(c => c.id !== targetCard.id);
        }, ['vocabulary', 'review', 'lookup']);
        const syncCognateState = saved => {
          if (this.morphemeAssist?.etymology?.morphemes) {
            this.morphemeAssist = {
              ...this.morphemeAssist,
              etymology: {
                ...this.morphemeAssist.etymology,
                morphemes: this.morphemeAssist.etymology.morphemes.map(m => ({
                  ...m,
                  cognates: m.cognates?.map(c =>
                    dictionaryKey(c.word) === key ? { ...c, inVocabulary: saved } : c
                  ),
                })),
              },
            };
          }
          this.update();
        };
        syncCognateState(false);
        if (typeof document === 'undefined') {
          new Notice(`已移出新收词「${cleanWord}」`);
          return;
        }
        const frag = document.createDocumentFragment();
        const wrap = document.createElement('div');
        wrap.className = 'ciyu-notice-jump-wrap';
        const textEl = document.createElement('span');
        textEl.textContent = `已移出新收词「${cleanWord}」`;
        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'ciyu-notice-jump-btn';
        undoBtn.textContent = '撤销';
        let notice;
        undoBtn.addEventListener('click', () => {
          notice?.hide?.();
          void safeUi(async () => {
            await this.plugin.commit(draft => {
              if (!draft.cards.some(c => c.id === removedSnapshot.id || dictionaryKey(c.term || '') === key)) {
                draft.cards.push(removedSnapshot);
              }
            }, ['vocabulary', 'review', 'lookup']);
            syncCognateState(true);
            new Notice(`已撤销，恢复「${cleanWord}」到生词本`);
          });
        });
        wrap.append(textEl, undoBtn);
        frag.appendChild(wrap);
        notice = new Notice(frag, 6000);
      }),
      onBatchCollectCognates: cognates => safeUi(async () => {
        const list = Array.isArray(cognates) ? cognates : [];
        const existingKeys = new Set(this.plugin.cards.map(c => dictionaryKey(c.term || '')));
        const toAdd = [];
        for (const item of list) {
          const w = String(item?.word || '').trim();
          const k = dictionaryKey(w);
          if (!w || !k || existingKeys.has(k)) continue;
          existingKeys.add(k);
          toAdd.push({ word: w, key: k, meaningZh: String(item?.meaningZh || '') });
        }
        if (!toAdd.length) {
          new Notice('当前同源词均已在生词本中');
          return;
        }
        const batch = await Promise.all(toAdd.map(async item => {
          const hit = await this.plugin.dictionaries?.findAnyPack?.(item.word, '');
          const entry = hit?.entry
            ? entryFields({ ...hit.entry, term: item.word })
            : entryFields({ term: item.word, translation: item.meaningZh || item.word });
          return { entry, source: this.source };
        }));
        const res = await this.plugin.addCardsBatch(batch);
        const addedCount = Number(res?.added ?? batch.length);
        const addedKeys = new Set(toAdd.map(item => item.key));
        if (this.morphemeAssist?.etymology?.morphemes) {
          this.morphemeAssist = {
            ...this.morphemeAssist,
            etymology: {
              ...this.morphemeAssist.etymology,
              morphemes: this.morphemeAssist.etymology.morphemes.map(m => ({
                ...m,
                cognates: m.cognates?.map(c =>
                  addedKeys.has(dictionaryKey(c.word)) ? { ...c, inVocabulary: true } : c
                ),
              })),
            },
          };
        }
        this.update();
        new Notice(addedCount > 0 ? `已批量收入 ${addedCount} 个同源词到生词本` : '当前同源词均已在生词本中');
      }),
      onSaveEtymologyToNote: (displayed, targetKind) => this.runAction('etym-' + targetKind, displayed, async (entry, id) => {
        const etym = this.morphemeAssist?.etymology;
        if (!etym) return;
        const morphLine = (etym.morphemes || []).map(m => `${m.form}（${m.meaningZh}）`).join(' + ');
        const chainLine = (etym.chain || []).length > 0
          ? `词源演变：${etym.chain.map(s => `${s.lang} ${s.term}${s.glossZh ? `（${s.glossZh}）` : ''}`).join(' → ')}`
          : '';
        const hookLine = etym.memoryHook ? `词源记忆：${etym.memoryHook}` : '';
        const nextRoots = [...(Array.isArray(entry.roots) ? entry.roots : [])];
        if (morphLine && !nextRoots.includes(morphLine)) nextRoots.push(morphLine);
        if (chainLine && !nextRoots.includes(chainLine)) nextRoots.push(chainLine);
        const existingNote = String(entry.note || '').trim();
        const nextNote = hookLine && !existingNote.includes(hookLine)
          ? (existingNote ? `${existingNote}\n${hookLine}` : hookLine)
          : existingNote;
        const enriched = entryFields({ ...entry, roots: nextRoots, note: nextNote });
        this.entry = enriched;
        if (targetKind === 'archive') {
          const date = localDay();
          const folder = this.plugin.settings.archiveFolder;
          const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
          await this.plugin.archive(enriched, this.source);
          const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
          this.saved = { id, date, folder };
          if (currentHit) {
            this.archivedMatch = {
              date: currentHit.date,
              notePath: currentHit.notePath,
              term: currentHit.term,
              blockId: currentHit.blockId,
              line: currentHit.line,
              isToday: currentHit.isToday,
            };
          }
          this.update();
          this.plugin.notifyArchiveWithJump(
            existingBefore
              ? `已将「${enriched.term}」的词源演变与记忆钩子合并写入归档。`
              : `已将「${enriched.term}」的词源与记忆钩子写入今日归档。`,
            currentHit || existingBefore
          );
          return;
        }
        if (!this.target) {
          this.chooseTarget();
          return;
        }
        const target = this.target;
        await this.plugin.insert(enriched, target);
        this.update();
        new Notice(`已将「${enriched.term}」的词源拆解与记忆钩子写入 ${target.file.name}`);
      }),
      onJumpMindMapWord: word => this.jumpMindMapWord(word),
      onToggleMindMapDerivative: (entryId, nodeId) => {
        if (entryId !== this.id || !this.entry || !this.wordMindMap) return;
        const node = (this.wordMindMap.nodes || []).find(n => n.id === nodeId);
        if (!node) return;
        const targetKey = normalizeWordHeadingKey(node.word);
        const currentDerivs = Array.isArray(this.entry.derivatives) ? [...this.entry.derivatives] : [];
        const existingIdx = currentDerivs.findIndex(raw => {
          const [w] = splitBilingual(String(raw || ''));
          return normalizeWordHeadingKey(w || raw) === targetKey;
        });
        let added = false;
        if (existingIdx >= 0) {
          currentDerivs.splice(existingIdx, 1);
        } else {
          const groupTag = { syn: '近义', ant: '反义', fam: '词族', assoc: '联想' }[node.group] || '';
          const cueText = node.cue
            ? (node.group === 'fam' || /^(?:近义|反义|形近|搭配)/u.test(node.cue) ? node.cue : `${groupTag}·${node.cue}`)
            : groupTag;
          currentDerivs.push(cueText ? `${node.word} — ${cueText}` : node.word);
          added = true;
        }
        this.entry = entryFields({ ...this.entry, derivatives: currentDerivs });
        // 同步更新蓝点勾选状态，方便顺手插 Mermaid 或直接点「插入笔记」
        this.wordMindMap = {
          ...this.wordMindMap,
          nodes: this.wordMindMap.nodes.map(n =>
            n.id === nodeId ? { ...n, selected: added } : n
          ),
        };
        this.update();
        new Notice(
          added
            ? `已将「${node.word}」加入派生词，点击「插入笔记」即可一并写入。`
            : `已从派生词移除「${node.word}」。`
        );
      },
      onToggleMindMapNode: (entryId, nodeId) => {
        if (entryId !== this.id || !this.wordMindMap) return;
        this.wordMindMap = {
          ...this.wordMindMap,
          nodes: this.wordMindMap.nodes.map(n =>
            n.id === nodeId ? { ...n, selected: !n.selected } : n
          ),
        };
        this.update();
      },
      onToggleAllMindMapNodes: (entryId, selected, groups) => {
        if (entryId !== this.id || !this.wordMindMap) return;
        const groupSet = Array.isArray(groups) && groups.length ? new Set(groups) : null;
        this.wordMindMap = {
          ...this.wordMindMap,
          nodes: this.wordMindMap.nodes.map(n =>
            !groupSet || groupSet.has(n.group) ? { ...n, selected } : n
          ),
        };
        this.update();
      },
      onQuickAddMindMapWord: word => safeUi(() => this.quickAddReverseWord(word)),
      onDivergeMindMapAi: displayed => safeUi(() => this.divergeMindMapAi(displayed)),
      onInsertSelectedMindMap: (displayed, targetKind, format = 'mermaid', visibleGroups) =>
        this.runAction(`mindmap-${targetKind}`, displayed, async (entry, id) => {
          const allNodes = this.wordMindMap?.nodes || [];
          const checkedCount = allNodes.filter(n => n.selected).length;
          const groupSet = Array.isArray(visibleGroups) && visibleGroups.length ? new Set(visibleGroups) : null;
          const effectiveCount = checkedCount > 0
            ? checkedCount
            : allNodes.filter(n => !groupSet || groupSet.has(n.group)).length;
          if (!effectiveCount) {
            new Notice('当前星图暂无可插入节点。');
            return;
          }
          const withMorph = this.entryWithSelectedMorphemes(entry);
          const enriched = this.entryWithSelectedMindMap(withMorph, format, {
            fallbackVisible: true,
            visibleGroups,
          });
          this.entry = entryFields(enriched);
          const fmtLabel = format === 'mermaid' ? 'Mermaid 星图' : '词网列表';
          const scopeLabel = checkedCount > 0 ? `蓝点勾选的 ${effectiveCount} 个星点` : `当前星图 ${effectiveCount} 个星点`;
          if (targetKind === 'archive') {
            const date = localDay();
            const folder = this.plugin.settings.archiveFolder;
            const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
            await this.plugin.archive(enriched, this.source);
            const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
            this.saved = { id, date, folder };
            if (currentHit) {
              this.archivedMatch = {
                date: currentHit.date,
                notePath: currentHit.notePath,
                term: currentHit.term,
                blockId: currentHit.blockId,
                line: currentHit.line,
                isToday: currentHit.isToday,
              };
            }
            this.update();
            this.plugin.notifyArchiveWithJump(
              existingBefore
                ? `已将${scopeLabel}（${fmtLabel}）归类写入「${enriched.term}」词块。`
                : `已保存「${enriched.term}」及${scopeLabel}到今日归档。`,
              currentHit || existingBefore
            );
            return;
          }
          if (!this.target) {
            this.chooseTarget();
            return;
          }
          const target = this.target;
          const outcome = await this.plugin.insert(enriched, target);
          this.update();
          if (outcome === 'unchanged') {
            new Notice(`所选星图内容已存在于 ${target.file.name} 的「${enriched.term}」词条中`);
          } else if (outcome === 'merged') {
            new Notice(`已将${scopeLabel}（${fmtLabel}）合并至 ${target.file.name} 的「${enriched.term}」词条`);
          } else {
            new Notice(`已将「${enriched.term}」及${scopeLabel}（${fmtLabel}）插入 ${target.file.name}`);
          }
        }),
      onToggleCountabilityScenario: (entryId, scenarioId) => {
        if (entryId !== this.id || !this.nounCountability) return;
        this.nounCountability = {
          ...this.nounCountability,
          scenarios: this.nounCountability.scenarios.map(s =>
            s.id === scenarioId ? { ...s, selected: !s.selected } : s
          ),
        };
        this.update();
      },
      onToggleAllCountabilityScenarios: (entryId, selected) => {
        if (entryId !== this.id || !this.nounCountability) return;
        this.nounCountability = {
          ...this.nounCountability,
          scenarios: this.nounCountability.scenarios.map(s => ({ ...s, selected })),
        };
        this.update();
      },
      onAnalyzeCountabilityAi: displayed => {
        if (displayed.id === this.id) void this.analyzeCountabilityAi(displayed);
      },
      onInsertSelectedCountability: (displayed, targetKind) =>
        this.runAction('countability-' + targetKind, displayed, async (entry, id) => {
          const pickedCount = (this.nounCountability?.scenarios || []).filter(s => s.selected).length;
          if (!pickedCount) {
            new Notice('请先勾选需要加入笔记的可数性情景。');
            return;
          }
          const enriched = this.entryWithSelectedCountability(entry);
          this.entry = entryFields(enriched);
          if (targetKind === 'archive') {
            const date = localDay();
            const folder = this.plugin.settings.archiveFolder;
            const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
            await this.plugin.archive(enriched, this.source);
            const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
            this.saved = { id, date, folder };
            if (currentHit) {
              this.archivedMatch = {
                date: currentHit.date,
                notePath: currentHit.notePath,
                term: currentHit.term,
                blockId: currentHit.blockId,
                line: currentHit.line,
                isToday: currentHit.isToday,
              };
            }
            this.update();
            this.plugin.notifyArchiveWithJump(
              existingBefore
                ? `已将选中的 ${pickedCount} 条可数性情景合并写入「${enriched.term}」词块。`
                : `已保存「${enriched.term}」及选中的 ${pickedCount} 条可数性情景到今日归档。`,
              currentHit || existingBefore
            );
            return;
          }
          if (!this.target) {
            this.chooseTarget();
            return;
          }
          const target = this.target;
          const outcome = await this.plugin.insert(enriched, target);
          this.update();
          if (outcome === 'unchanged') {
            new Notice(`所选可数性情景已存在于 ${target.file.name} 的「${enriched.term}」词条中`);
          } else if (outcome === 'merged') {
            new Notice(`已将选中的 ${pickedCount} 条可数性情景合并至 ${target.file.name} 的「${enriched.term}」词条`);
          } else {
            new Notice(`已将「${enriched.term}」及选中的 ${pickedCount} 条可数性情景插入 ${target.file.name}`);
          }
        }),
      onInsertToNote: displayed => this.runAction('insert', displayed, async entry => {
        if (!this.target) { this.chooseTarget(); return; }
        const target = this.target;
        const payload = this.entryWithSelectedCountability(
          this.entryWithSelectedMindMap(this.entryWithSelectedMorphemes(entry), 'list')
        );
        const outcome = await this.plugin.insert(payload, target);
        const undoAction = { action: { label: '撤销', onClick: () => void this.plugin.undoNote().catch(reportError) } };
        if (outcome === 'unchanged') {
          new Notice(`「${payload.term}」已在 ${target.file.name} 中，无需重复插入`);
        } else if (outcome === 'merged') {
          new Notice(`已归类合并至 ${target.file.name} 的「${payload.term}」词条`, undoAction);
        } else {
          new Notice('已插入 ' + target.file.name, undoAction);
        }
      }),
      onQuickCollect: displayed => this.runAction('quick_collect', displayed, async (entry, id) => {
        const date = localDay();
        const folder = this.plugin.settings.archiveFolder;
        const payload = this.entryWithSelectedCountability(
          this.entryWithSelectedMindMap(this.entryWithSelectedMorphemes(entry), 'list')
        );
        if (this.examSourceLabel && !payload.examSourceLabel) {
          payload.examSourceLabel = this.examSourceLabel;
        }
        const key = duplicateKey(payload);
        const alreadyInVocab = this.plugin.cards.some(c => duplicateKey(c) === key);
        if (!alreadyInVocab) {
          try { await this.plugin.addCard(payload, this.source); } catch (err) { ciyuDiagLog('quickCollect:addCard', err); }
        }
        await this.plugin.archive(payload, this.source);
        const currentHit = await this.plugin.findArchivedWord?.(payload.term);
        this.saved = { id, date, folder, sig: this.currentArchiveAddonSig() };
        if (currentHit) {
          this.archivedMatch = {
            date: currentHit.date,
            notePath: currentHit.notePath,
            term: currentHit.term,
            blockId: currentHit.blockId,
            line: currentHit.line,
            isToday: currentHit.isToday,
          };
        }
        this.update();
        new Notice(
          alreadyInVocab
            ? `已更新「${payload.term}」至今日归档（生词本已有记录）`
            : `已收词「${payload.term}」（生词本 + 今日归档）`
        );
      }),
      onAnalyzeSentenceBreakdown: () => safeUi(() => this.analyzeSentenceBreakdown()),
      onQuickCollectKeyword: (word, sourceSentence) => safeUi(async () => {
        await this.plugin.quickAddSelection({
          term: word,
          context: sourceSentence || this.entry?.term || '',
          view: this.plugin.noteView(),
        });
        this.update();
      }),
      onHubStartReview: () => safeUi(() => this.plugin.showStudy('review')),
      onHubResumeExam: (paperId, section) => safeUi(async () => {
        const ctrl = this.plugin.cet6Controller;
        if (!ctrl) return;
        await this.plugin.showStudy('exams');
        await ctrl.openPaperReader(paperId);
        if (section) ctrl.setActiveSection?.(section);
      }),
      onHubStartDueMistakes: () => safeUi(async () => {
        const ctrl = this.plugin.cet6Controller;
        if (!ctrl) return;
        ctrl.setSubView?.('mistakes');
        await this.plugin.showStudy('exams');
      }),
      onAddToVocabulary: displayed => this.runAction('vocabulary', displayed, async entry => {
        const payload = this.entryWithSelectedCountability(this.entryWithSelectedMorphemes(entry));
        if (this.examSourceLabel && !payload.examSourceLabel) {
          payload.examSourceLabel = this.examSourceLabel;
        }
        const key = duplicateKey(payload);
        const existing = this.plugin.cards.find(c => duplicateKey(c) === key);
        if (existing && ((!existing.context && payload.context) || (!existing.source && this.source))) {
          await this.plugin.commit(draft => {
            const target = draft.cards.find(c => duplicateKey(c) === key);
            if (!target) return;
            if (!target.context && payload.context) target.context = payload.context;
            if (!target.source && this.source) target.source = this.source;
            target.updated = Date.now();
          });
          this.update();
          new Notice('已补充生词本原句上下文。');
          return;
        }
        await this.plugin.addCard(payload, this.source);
        this.lastActivityDay = localDay();
        this.update();
        const hubAfterVocab = this.plugin.computeTodayHub?.();
        const progressTag = hubAfterVocab
          ? `（今日 ${hubAfterVocab.todayCollectedCount + hubAfterVocab.todayReviewedCount}/${hubAfterVocab.dailyGoalWords}）`
          : '';
        new Notice(`已加入生词本${progressTag}。`);
        this.plugin.maybeCelebrateDailyGoal?.();
      }),
      onSaveToToday: displayed => this.runAction('archive', displayed, async (entry, id) => {
        const date = localDay();
        const folder = this.plugin.settings.archiveFolder;
        const payload = this.entryWithSelectedCountability(
          this.entryWithSelectedMindMap(this.entryWithSelectedMorphemes(entry), 'list')
        );
        if (this.examSourceLabel && !payload.examSourceLabel) {
          payload.examSourceLabel = this.examSourceLabel;
        }
        const autoVocab = this.plugin.settings.archiveAutoAddVocab !== false;
        let addedToVocab = false;
        if (autoVocab) {
          const key = duplicateKey(payload);
          const existingVocab = this.plugin.cards.find(c => duplicateKey(c) === key);
          if (!existingVocab) {
            try {
              await this.plugin.addCard(payload, this.source);
              addedToVocab = true;
            } catch (err) {
              ciyuDiagLog('archive:autoAddVocab', err);
            }
          } else if ((!existingVocab.context && payload.context) || (!existingVocab.source && this.source)) {
            try {
              await this.plugin.commit(draft => {
                const target = draft.cards.find(c => duplicateKey(c) === key);
                if (!target) return;
                if (!target.context && payload.context) target.context = payload.context;
                if (!target.source && this.source) target.source = this.source;
                target.updated = Date.now();
              });
            } catch (err) {
              ciyuDiagLog('archive:enrichVocabContext', err);
            }
          }
        }
        const existingBefore = await this.plugin.findArchivedWord?.(payload.term);
        await this.plugin.archive(payload, this.source);
        const currentHit = await this.plugin.findArchivedWord?.(payload.term);
        this.saved = { id, date, folder, sig: this.currentArchiveAddonSig() };
        if (currentHit) {
          this.archivedMatch = {
            date: currentHit.date,
            notePath: currentHit.notePath,
            term: currentHit.term,
            blockId: currentHit.blockId,
            line: currentHit.line,
            isToday: currentHit.isToday,
          };
        }
        this.lastActivityDay = localDay();
        this.update();
        const hubAfterSave = this.plugin.computeTodayHub?.();
        const progressTag = hubAfterSave
          ? `（今日 ${hubAfterSave.todayCollectedCount + hubAfterSave.todayReviewedCount}/${hubAfterSave.dailyGoalWords}）`
          : '';
        if (existingBefore?.isToday) {
          this.plugin.notifyArchiveWithJump(
            addedToVocab
              ? `「${payload.term}」已更新今日归档并加入生词本${progressTag}`
              : `「${payload.term}」已在今日归档中，已合并更新到该词块。`,
            currentHit || existingBefore
          );
        } else if (existingBefore) {
          this.plugin.notifyArchiveWithJump(
            addedToVocab
              ? `提示：「${payload.term}」此前已在 ${existingBefore.date} 归档过，本次已写入今日归档并加入复习${progressTag}`
              : `提示：「${payload.term}」此前已在 ${existingBefore.date} 归档过，本次已同步保存到今日归档。`,
            existingBefore
          );
        } else {
          this.plugin.notifyArchiveWithJump(
            addedToVocab
              ? `已归档「${payload.term}」并加入生词本${progressTag}`
              : `已保存「${payload.term}」到今日独立词块${progressTag}`,
            currentHit
          );
        }
        this.plugin.maybeCelebrateDailyGoal?.();
      }),
    };
  }
}

function safeUi(action) {
  return Promise.resolve().then(action).catch(reportError);
}

class SelectionPopup {
  constructor(plugin, options) {
    this.plugin = plugin;
    this.session = new LookupSession(plugin, options);
    this.document = options.view?.containerEl?.ownerDocument || document;
    this.window = this.document.defaultView;
    this.previousFocus = this.document.activeElement;
    const selection = this.document.getSelection();
    const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).getBoundingClientRect() : null;
    const editorSelection = options.view?.containerEl?.querySelector('.cm-selectionBackground')?.getBoundingClientRect();
    const anchor = range?.width ? range : editorSelection;
    this.point = options.point || (anchor?.width
      ? { x: anchor.left, y: anchor.bottom } : { x: this.window.innerWidth / 2 - 170, y: this.window.innerHeight / 4 });
    /** @type {number | null} */
    this.placeRafId = null;
    this.session.onUpdate = () => this.render();
  }

  open() {
    this.listening = new AbortController();
    const signal = this.listening.signal;
    this.document.addEventListener('keydown', event => {
      if (!this.host?.isConnected) return;
      if (CiyuUI.isImeComposing(event)) return;
      // 有更上层弹窗/菜单/命令面板/微气泡时交由上层先响应 Esc 与快捷键
      const hasUpperOverlay = CiyuUI.hasBlockingOverlay(
        this.document,
        this.host,
        CiyuUI.CIYU_UPPER_POPOVER_OVERLAY_SELECTOR
      );
      if (event.key === 'Escape') {
        if (hasUpperOverlay) return;
        CiyuUI.consumeEscapeEvent(event);
        this.plugin.closeSelection();
        return;
      }
      if (hasUpperOverlay || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (this.session.status !== 'success' || !this.session.entry) return;
      const activeEl = this.document.activeElement;
      const inEditable = CiyuUI.isEditableTarget(activeEl);
      // 编辑器聚焦时仅通过 Alt/Option+键 触发快捷操作（兼容 macOS Option 死键），非编辑态/浮窗内直接支持单键 A/S/I/R/P
      const allowBareKey =
        !inEditable ||
        (this.host.contains(activeEl) && !['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl?.tagName || ''));
      if (!allowBareKey && !event.altKey) return;
      const k = CiyuUI.resolveShortcutLetter(event);
      const displayed = this.session.props().result;
      if (!displayed) return;
      const cbs = this.session.callbacks(() => {
        this.plugin.closeSelection(false);
        return safeUi(() => this.plugin.showStudy('settings'));
      });
      if (k === 'a') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onSaveToToday?.(displayed);
      } else if (k === 's') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onAddToVocabulary?.(displayed);
      } else if (k === 'i') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onInsertToNote?.(displayed);
      } else if (k === 'r') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onSpeak?.(displayed);
      } else if (k === 'p') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        void this.pinToSidebar();
      }
    }, { capture: true, signal });
    this.document.addEventListener('pointerdown', event => {
      if (
        !this.host?.contains(event.target) &&
        !event.target.closest?.('.modal-container, .ciyu-inline-peek-bubble, .ciyu-incidental-popover')
      ) {
        this.plugin.closeSelection(false);
      }
    }, { signal });
    this.window.addEventListener('resize', () => this.place(), { signal });
    void this.session.search(this.session.initialTerm);
  }

  close(restoreFocus, keepSession = false) {
    this.listening.abort();
    if (!keepSession) {
      this.session.request?.abort();
      this.session.morphemeRequest?.abort();
      this.session.breakdownRequest?.abort();
    }
    this.session.onUpdate = null;
    this.cancelPlaceRaf();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.handle?.destroy();
    this.host?.remove();
    if (restoreFocus && this.previousFocus?.isConnected) this.previousFocus.focus();
  }

  pinToSidebar() {
    return safeUi(async () => {
      const pinned = this.session;
      if (pinned.target) pinned.target.pinned = true;
      pinned.initialTarget = null;
      pinned.initialTerm = '';
      this.plugin.closeSelection(false, true);
      await this.plugin.showStudy('lookup', pinned);
    });
  }

  bindPendingHeaderDrag(header) {
    let drag = null;
    const commit = () => {
      if (!drag || !this.host) return;
      drag.rafId = null;
      const dx = drag.lastX - drag.baseLeft;
      const dy = drag.lastY - drag.baseTop;
      this.host.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    };
    header.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest?.('button, a, input, textarea, select') || !this.host) return;
      const rect = this.host.getBoundingClientRect();
      const width = rect.width || 360;
      const height = rect.height || 220;
      const baseLeft = Math.max(8, Math.min(rect.left, this.window.innerWidth - width - 8));
      const baseTop = Math.max(8, Math.min(rect.top, this.window.innerHeight - height - 8));
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        baseLeft,
        baseTop,
        width,
        height,
        lastX: baseLeft,
        lastY: baseTop,
        rafId: null,
      };
      this.host.dataset.dragging = 'true';
      this.host.style.left = baseLeft + 'px';
      this.host.style.top = baseTop + 'px';
      this.host.style.transform = 'translate3d(0, 0, 0)';
      header.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });
    header.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id || !this.host) return;
      const rawX = drag.baseLeft + (event.clientX - drag.startX);
      const rawY = drag.baseTop + (event.clientY - drag.startY);
      drag.lastX = Math.max(8, Math.min(this.window.innerWidth - drag.width - 8, rawX));
      drag.lastY = Math.max(8, Math.min(this.window.innerHeight - drag.height - 8, rawY));
      if (drag.rafId === null) {
        drag.rafId = this.window.requestAnimationFrame(commit);
      }
    });
    const stop = event => {
      if (!drag || event.pointerId !== drag.id) return;
      if (drag.rafId !== null) {
        this.window.cancelAnimationFrame(drag.rafId);
        drag.rafId = null;
      }
      if (header.hasPointerCapture?.(event.pointerId)) header.releasePointerCapture(event.pointerId);
      const finalX = Math.round(drag.lastX);
      const finalY = Math.round(drag.lastY);
      this.draggedPos = { x: finalX, y: finalY };
      if (this.host) {
        this.host.style.transform = '';
        this.host.style.left = finalX + 'px';
        this.host.style.top = finalY + 'px';
        delete this.host.dataset.dragging;
      }
      drag = null;
    };
    header.addEventListener('pointerup', stop);
    header.addEventListener('pointercancel', stop);
  }

  cancelPlaceRaf() {
    if (this.placeRafId !== null) {
      this.window?.cancelAnimationFrame?.(this.placeRafId);
      this.placeRafId = null;
    }
  }

  schedulePlaceRaf() {
    if (this.placeRafId !== null || typeof this.window?.requestAnimationFrame !== 'function') return;
    this.placeRafId = this.window.requestAnimationFrame(() => {
      this.placeRafId = null;
      this.place();
    });
  }

  observeHostSize() {
    this.cancelPlaceRaf();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (!this.host || typeof ResizeObserver !== 'function') return;
    this.resizeObserver = new ResizeObserver(() => {
      if (this.host?.dataset?.dragging === 'true') return;
      this.schedulePlaceRaf();
    });
    this.resizeObserver.observe(this.host);
  }

  render() {
    if (this.listening?.signal.aborted) return;
    const props = this.session.props();
    const success = props.status === 'success';
    let prevHandle = null;
    let prevHost = null;
    if (this.handle && this.success !== success) {
      // 无缝交接：先记录旧浮窗坐标并延迟销毁，等新浮窗挂载落位后再移除，彻底消除 1 帧白闪与跳位
      if (!this.draggedPos && this.host?.isConnected) {
        const prevRect = this.host.getBoundingClientRect();
        if (prevRect.width > 0 && prevRect.height > 0) {
          this.draggedPos = { x: Math.round(prevRect.left), y: Math.round(prevRect.top) };
        }
      }
      prevHandle = this.handle;
      prevHost = this.host;
      this.handle = null;
    }
    const callbacks = this.session.callbacks(() => {
      this.plugin.closeSelection(false);
      return safeUi(() => this.plugin.showStudy('settings'));
    });
    const miniBarActive = this.miniBarMode !== undefined
      ? this.miniBarMode
      : Boolean(this.plugin.settings.miniPeekBar);
    const cardProps = { ...props, entry: props.result, visible: true, miniBarMode: miniBarActive };
    const mount = !this.handle;
    if (mount) {
      this.success = success;
      if (success) {
        this.handle = CiyuUI.createSelectionPopover(cardProps, {
          ...callbacks,
          onClose: () => this.plugin.closeSelection(),
          onPinToSidebar: () => this.pinToSidebar(),
          onDragMove: pos => { this.draggedPos = pos; },
          onToggleMiniBarMode: nextMini => {
            this.miniBarMode = Boolean(nextMini);
            this.plugin.commitDebounced?.(draft => {
              draft.settings.miniPeekBar = Boolean(nextMini);
            }, [], 350);
            this.place();
            this.schedulePlaceRaf();
          },
        });
        this.host = this.handle.element;
      } else {
        this.host = this.document.body.createDiv({ cls: 'ciyu-ui ciyu-reduced-transparency ciyu-popover-shell ciyu-pending-popup' });
        this.host.dataset.reducedTransparency = 'true';
        this.host.setAttribute('role', 'dialog');
        const header = this.host.createDiv({ cls: 'ciyu-popover-header', attr: { title: '按住顶栏可拖动浮窗位置' } });
        const pill = header.createSpan({ cls: 'ciyu-popover-pill' });
        pill.appendChild(CiyuUI.createIcon('languages', 'sm'));
        pill.createSpan({ text: '划词翻译' });
        header.createSpan({ cls: 'ciyu-popover-drag-grip', attr: { 'aria-hidden': 'true' } });
        const controls = header.createDiv({ cls: 'ciyu-card-tools' });
        const pin = controls.createEl('button', { cls: 'ciyu-icon-btn', attr: { type: 'button', title: '固定到右侧查词栏', 'aria-label': '固定到右侧查词栏' } });
        pin.appendChild(CiyuUI.createIcon('pin', 'sm'));
        pin.addEventListener('click', () => this.pinToSidebar());
        const close = controls.createEl('button', { cls: 'ciyu-icon-btn', attr: { type: 'button', 'aria-label': '关闭划词浮窗' } });
        close.appendChild(CiyuUI.createIcon('x', 'sm'));
        close.addEventListener('click', () => this.plugin.closeSelection());
        this.bindPendingHeaderDrag(header);
        this.handle = CiyuUI.createLookupView(props, {
          ...callbacks, onCancelSearch: () => this.plugin.closeSelection(),
        });
        this.host.createDiv({ cls: 'ciyu-popover-body' }).appendChild(this.handle.element);
      }
      this.host.addClass('ciyu-selection-host');
      this.document.body.appendChild(this.host);
      this.observeHostSize();
    } else if (success) {
      /** @type {ReturnType<typeof CiyuUI.createSelectionPopover>} */ (this.handle).update(cardProps);
    } else {
      /** @type {ReturnType<typeof CiyuUI.createLookupView>} */ (this.handle).update(props);
    }
    CiyuUI.applyGlassPreferences(this.host, {
      ...appearance(this.plugin.settings),
      liquidGlass: false,
      reducedTransparency: true,
      edgeRefraction: false,
    });
    this.place();
    if (prevHandle) {
      prevHandle.destroy();
      prevHost?.remove();
    }
    if (mount && !prevHandle) {
      this.host.querySelector('[aria-label="关闭划词浮窗"]')?.focus({ preventScroll: true });
    }
  }

  place() {
    if (!this.host?.isConnected) return;
    const width = this.host.offsetWidth;
    const height = this.host.offsetHeight;
    const baseX = this.draggedPos ? this.draggedPos.x : this.point.x;
    const baseY = this.draggedPos ? this.draggedPos.y : this.point.y + 8;
    this.host.style.left = Math.max(8, Math.min(baseX, this.window.innerWidth - width - 8)) + 'px';
    this.host.style.top = Math.max(8, Math.min(baseY, this.window.innerHeight - height - 8)) + 'px';
  }
}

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
      CiyuUI.applyGlassPreferences(this.handle.element, appearance(this.plugin.settings));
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

function reviewTimestamp(timestamp) {
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function archiveEntries(content, filePath) {
  const lines = content.split(/\r?\n/u);
  let current = null;
  let fence = null;
  const entries = [];
  const fields = Object.fromEntries(Object.entries(FIELD_LABELS).map(([field, label]) => [label, field]));
  const plain = text => text.replace(/\\([\\*\x60_~[\]{}#|^$!=:@])/gu, '$1')
    .replace(/&(lt|gt|amp);/gu, (_, entity) => ({ lt: '<', gt: '>', amp: '&' })[entity]);
  let lastListField = '';
  for (let line = 0; line < lines.length; line++) {
    const rawLine = lines[line];
    const text = rawLine.trim();
    const marker = /^(~{3,}|\x60{3,})(.*)$/u.exec(text);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^##\s+(.+)$/u.exec(text);
    if (heading) {
      lastListField = '';
      const rawHeading = heading[1].trim();
      const inlineBlock = /\s+\^([A-Za-z0-9-]+)$/u.exec(rawHeading);
      const cleanTerm = plain(inlineBlock ? rawHeading.slice(0, inlineBlock.index) : rawHeading)
        .replace(/^\d+\.\s+/u, '')
        .trim();
      current = {
        id: filePath + ':' + line,
        term: cleanTerm,
        meaningZh: '',
        phonetic: '',
        partOfSpeech: '',
        roots: [],
        derivatives: [],
        blockId: inlineBlock?.[1] || '',
        line,
        timeLabel: '',
        details: {},
      };
      entries.push(current);
    } else if (current && (/^#\s+/u.test(text) || /^-{3,}$/u.test(text))) {
      current = null;
      lastListField = '';
    } else if (current && text) {
      const blockAnchor = /^\^([A-Za-z0-9-]+)$/u.exec(text);
      if (blockAnchor) {
        current.blockId = blockAnchor[1];
        lastListField = '';
        continue;
      }
      const subBullet = /^\s{2,}-\s+(.+)$/u.exec(rawLine);
      if (subBullet && lastListField) {
        const val = plain(subBullet[1].trim().replace(/^\*\*([^*]+)\*\*/u, '$1')).trim();
        if (val) {
          const nextList = [...(current.details[lastListField] || []), val];
          current.details[lastListField] = nextList;
          if (lastListField === 'roots') current.roots = nextList;
          if (lastListField === 'derivatives') current.derivatives = nextList;
        }
        continue;
      }
      const metadata = /^-\s+\*\*([^*]+)\*\*[:：]\s*(.*)$/u.exec(text);
      if (metadata && Object.hasOwn(fields, metadata[1])) {
        const field = fields[metadata[1]];
        lastListField = LIST_FIELDS.has(field) ? field : '';
        const val = plain(metadata[2]).trim();
        if (!val) continue;
        if (LIST_FIELDS.has(field)) {
          const items = val.split(/\s*；\s*/u).map(s => s.trim()).filter(Boolean);
          current.details[field] = items;
          if (field === 'roots') current.roots = items;
          if (field === 'derivatives') current.derivatives = items;
        } else {
          current.details[field] = val;
          if (field === 'pronunciation') current.phonetic = val;
          if (field === 'partOfSpeech') current.partOfSpeech = val;
        }
      } else if (!current.meaningZh && !/^[-*>#]/u.test(text)) {
        lastListField = '';
        current.meaningZh = plain(text);
      } else {
        lastListField = '';
      }
    }
  }
  return entries;
}

class StudyView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    /** @type {import('./ciyu-ui/types').CiyuTabId} */
    this.tab = 'lookup';
    this.lookupSession = new LookupSession(plugin);
    this.lookupSession.onUpdate = () => this.refresh();
    this.groups = [];
    this.vocabularyQuery = '';
    /** @type {import('./ciyu-ui/types').ReviewMode} */
    this.reviewMode = 'word';
    this.ratings = [];
    this.relearnQueue = [];
    this.effortFeedback = '';
    this.wordOfDay = null;
    this.noteAudit = null;
  }

  ensureWordOfDay() {
    const today = localDay();
    if (this.wordOfDay?.date === today || this._wordOfDayLoading === today) return;
    this._wordOfDayLoading = today;
    void this.plugin.dictionaries?.getWordOfDay?.(today).then(item => {
      if (this._wordOfDayLoading === today) this._wordOfDayLoading = '';
      if (item && this.wordOfDay?.term !== item.term) {
        this.wordOfDay = item;
        if (this.tab === 'lookup' && this.lookupSession.status === 'empty') this.refresh();
      }
    }).catch(() => {
      if (this._wordOfDayLoading === today) this._wordOfDayLoading = '';
    });
  }

  ensureActiveNoteAudit() {
    if (typeof this.plugin.auditActiveNote !== 'function') return;
    const file = this.plugin.noteView?.()?.file;
    if (!file) {
      if (this.noteAudit) this.noteAudit = null;
      return;
    }
    const sig = `${file.path}|${file.stat?.mtime || 0}|${this.plugin.cards.length}`;
    if (this._noteAuditSig === sig) return;
    this._noteAuditSig = sig;
    void this.plugin.auditActiveNote(file).then(audit => {
      if (this._noteAuditSig !== sig) return;
      if (JSON.stringify(audit) !== JSON.stringify(this.noteAudit)) {
        this.noteAudit = audit || null;
        if (this.tab === 'lookup' && this.lookupSession.status === 'empty') this.refresh();
      }
    }).catch(() => {});
  }

  getViewType() { return VIEW; }
  getDisplayText() { return '词屿'; }
  getIcon() { return typeof addIcon === 'function' ? 'ciyu-island' : 'languages'; }

  /**
   * 跨天首次打开词屿侧栏时，若仍停留在昨天的旧查词结果，自动回到干净的「今日摘要」起跑线
   * （不会清空历史搜索记录，点搜索框依然可以一键找回）
   */
  resetIfStaleDay(todayStr = localDay()) {
    if (
      this.lookupSession &&
      this.lookupSession.status !== 'empty' &&
      this.lookupSession.lastActivityDay &&
      this.lookupSession.lastActivityDay !== todayStr
    ) {
      this.lookupSession.request?.abort();
      this.lookupSession.breakdownRequest?.abort();
      this.lookupSession.onUpdate = null;
      this.lookupSession = new LookupSession(this.plugin);
      this.lookupSession.onUpdate = () => this.refresh();
      return true;
    }
    return false;
  }

  async onOpen() {
    this.resetIfStaleDay();
    this.contentEl.addClass('ciyu-view-host');
    this.handle = CiyuUI.createCiyuSidebar(this.props(), this.callbacks());
    this.contentEl.appendChild(this.handle.element);
    if (typeof pinRightSidebarOnIpad === 'function') {
      requestAnimationFrame(() => pinRightSidebarOnIpad(this.plugin));
    }
    if (this.plugin.modelUi.connectionStatus === 'disconnected') void this.plugin.modelUi.check();
    void this.plugin.cet6Controller?.syncVaultFiles().catch(() => {});
  }

  async onClose() {
    this.lookupSession.request?.abort();
    this.lookupSession.breakdownRequest?.abort();
    this.lookupSession.onUpdate = null;
    this.handle?.destroy();
    this.handle = null;
    setTimeout(() => this.plugin.cet6Controller?.notify(), 50);
  }

  show(tab, session) {
    if (session && session !== this.lookupSession) {
      this.lookupSession.request?.abort();
      this.lookupSession.onUpdate = null;
      this.lookupSession = session;
      this.lookupSession.onUpdate = () => this.refresh();
    } else if (tab === 'lookup' && !session) {
      this.resetIfStaleDay();
    }
    if (tab === 'review' && this.tab !== 'review') {
      this.reviewCard = null;
      this.revealed = false;
      this.ratings = [];
      this.relearnQueue = [];
      this.effortFeedback = '';
      void this.plugin.cet6Controller?.ensureExamSentenceCorpus?.().then(() => {
        if (this.tab === 'review') this.refresh();
      }).catch(() => {});
    }
    this.tab = tab;
    if (tab === 'exams') void this.plugin.cet6Controller?.syncVaultFiles().catch(() => {});
    this.refresh(tab === 'archive' ? ['archive'] : []);
  }

  /**
   * 方案 10：将顽固词 Top 5 直接拉入专项狙击复习队列（即使尚未到期也可立刻回炉重测）
   */
  startCustomReviewQueue(cards = [], feedbackText) {
    if (!Array.isArray(cards) || !cards.length) return;
    this.tab = 'review';
    this.reviewCard = null;
    this.revealed = false;
    this.ratings = [];
    this.relearnQueue = cards.map(c => ({ id: c.id, afterCount: 0 }));
    this.effortFeedback = feedbackText || `已开启顽固词专项狙击（共 ${cards.length} 词），逐个攻克！`;
    this.refresh();
  }

  refresh(panels = []) {
    if (!this.handle) return;
    const wideOpen = Boolean(this.plugin.isWideCet6Open?.());
    if (Array.isArray(panels) && panels.length > 0) {
      const affectsCurrent = panels.includes(this.tab)
        || panels.includes('settings')
        || panels.includes('vocabulary')
        || panels.includes('review')
        || (panels.includes('dictionaries') && (this.tab === 'settings' || this.tab === 'dictionaries'));
      if (!affectsCurrent) return;
      if (panels.length === 1 && panels[0] === 'exams' && this.tab === 'exams' && wideOpen && this._lastWideGuardOpen) {
        return;
      }
    }
    this._lastWideGuardOpen = this.tab === 'exams' && wideOpen;
    if (panels.includes('archive') && this.tab === 'archive') void this.loadArchive().catch(reportError);
    this.handle.update(this.props());
  }

  async loadArchive() {
    const reading = {};
    this.archiveReading = reading;
    const markdownLeaves = this.app.workspace.getLeavesOfType('markdown');
    const groups = await Promise.all(this.plugin.archiveFiles().map(async file => {
      const editor = markdownLeaves.map(leaf => leaf.view)
        .find(view => view.file === file && view.getMode() === 'source')?.editor;
      let content;
      try {
        content = editor ? editor.getValue() : await this.app.vault.cachedRead(file);
      } catch {
        return null;
      }
      return {
        date: file.basename, displayLabel: file.basename === localDay() ? '今天 · ' + file.basename : file.basename,
        notePath: file.path, entries: archiveEntries(content, file.path),
      };
    }));
    if (this.archiveReading !== reading || !this.handle) return;
    this.groups = groups.filter(Boolean);
    this.refresh();
  }

  reviewProps(due) {
    const now = Date.now();
    // 清理已被删除的回炉卡引用
    const cardMap = new Map(this.plugin.cards.map(c => [c.id, c]));
    this.relearnQueue = (this.relearnQueue || []).filter(entry => cardMap.has(entry.id));

    const totalReviewed = this.ratings.length;
    const readyRelearn = this.relearnQueue.find(entry => entry.afterCount <= totalReviewed)
      || (due.length === 0 ? this.relearnQueue[0] : null);

    const shapedDue = shapeFlowReviewQueue(due, now);
    const previous = this.reviewCard;
    let card = null;
    let isRelearn = false;
    if (previous) {
      const sameInDue = shapedDue.find(item => item.id === previous.id && item.due === previous.due);
      const sameInRelearn = !sameInDue && this.relearnQueue.some(e => e.id === previous.id)
        ? cardMap.get(previous.id)
        : null;
      if (sameInDue) {
        card = sameInDue;
      } else if (sameInRelearn && sameInRelearn.due === previous.due) {
        card = sameInRelearn;
        isRelearn = true;
      }
    }
    if (!card) {
      if (readyRelearn) {
        card = cardMap.get(readyRelearn.id) || null;
        isRelearn = Boolean(card);
      } else {
        card = shapedDue[0] || null;
      }
    }
    this.reviewCard = card;
    this.reviewCardIsRelearn = isRelearn;
    if (previous?.id !== card?.id || previous?.due !== card?.due) {
      this.revealed = false;
      this.plugin.cet6Controller?.stopAudioSlice?.();
    }

    const summary = { totalReviewed, againCount: 0, hardCount: 0, goodCount: 0, easyCount: 0 };
    for (const grade of this.ratings) summary[grade + 'Count']++;
    const next = !card ? this.plugin.cards.reduce((min, item) => Math.min(min, item.due), Infinity) : Infinity;

    const scheduleOpts = this.plugin.reviewScheduleOptions();
    const pendingDueIds = new Set(due.map(c => c.id));
    for (const r of this.relearnQueue) pendingDueIds.add(r.id);

    // 跨夜睡眠巩固提示（Mazza et al. 2016：睡前学 + 睡眠 + 次日重学可省约 50% 重复练习）
    const todayStr = localDay(new Date(now));
    const learnedTodayCount = this.plugin.cards.filter(c => {
      const createdToday = localDay(new Date(c.created || 0)) === todayStr;
      const reviewedToday = Array.isArray(c.reviews) && c.reviews.length > 0
        && localDay(new Date(c.reviews[c.reviews.length - 1].at || 0)) === todayStr;
      return (createdToday || reviewedToday) && c.due > now;
    }).length;
    const sleepConsolidationHint = !card && learnedTodayCount > 0
      ? `今日巩固了 ${learnedTodayCount} 个词条，跨夜睡眠巩固后明晨复习效率最高（研究显示可减少约一半重学次数）。`
      : '';

    let examCountdownLabel = '';
    if (scheduleOpts.examTargetDate) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(scheduleOpts.examTargetDate);
      if (m) {
        const daysLeft = Math.ceil((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() - now) / 86_400_000);
        if (daysLeft > 0) examCountdownLabel = `距考期 ${daysLeft} 天`;
      }
    }

    const forecast7d = computeReviewForecast7d(this.plugin.cards, now);
    const playingClipKey = this.plugin.cet6Controller?.playingAudioClipKey || '';
    const cardClip = card?.audioClip || null;
    const isPlayingAudioClip = Boolean(cardClip && playingClipKey === `${cardClip.paperId}:${cardClip.startSec}:${cardClip.endSec}`);

    const totalCountAll = totalReviewed + pendingDueIds.size;
    const sprintSize = totalCountAll > 10 ? 10 : undefined;
    const sprintCurrent = sprintSize ? (totalReviewed % sprintSize) + 1 : undefined;
    const hub = typeof this.plugin.computeTodayHub === 'function' ? this.plugin.computeTodayHub() : null;

    return {
      status: /** @type {import('./ciyu-ui/types').ReviewSessionStatus} */ (card ? 'active' : totalReviewed ? 'completed' : 'empty'),
      mode: this.reviewMode, revealed: this.revealed,
      currentIndex: totalReviewed, totalCount: totalCountAll,
      sprintSize,
      sprintCurrent,
      relearnPendingCount: this.relearnQueue.length,
      effortFeedback: card ? this.effortFeedback : '',
      sleepConsolidationHint,
      examCountdownLabel,
      streakDays: hub?.streakDays ?? 0,
      todayRingPct: hub?.ringPct ?? 0,
      totalVocabCount: this.plugin.cards.length,
      dueMistakeCount: hub?.dueMistakeCount ?? 0,
      resumeExamTitle: hub?.resumeExam?.paperTitle || '',
      vocabMilestone: typeof computeVocabMilestone === 'function'
        ? computeVocabMilestone(this.plugin.cards)
        : null,
      forecast7d,
      summary, nextUpcomingHint: Number.isFinite(next) ? '下次复习：' + reviewTimestamp(next) : '',
      currentCard: card ? (() => {
        const metrics = cardMemoryMetrics(card, now);
        const examExtras = this.reviewMode === 'cloze'
          ? (this.plugin.cet6Controller?.findAuthenticExamSentences?.(card.term, 5) || [])
          : [];
        const sentence = clozeSentence(card, { extraSentences: examExtras });
        return {
          id: card.id, word: card.term, phonetic: card.pronunciation, partOfSpeech: card.partOfSpeech,
          meaningZh: card.translation,
          countability: Array.isArray(card.countability) && card.countability.length ? card.countability : undefined,
          sourceSentence: this.reviewMode === 'cloze' ? sentence?.sentence || '' : card.context || '',
          maskedSentence: sentence?.masked || '',
          contextStage: sentence?.stage || 'anchor',
          contextSourceLabel: card.examSourceLabel
            ? `真题原句 · ${card.examSourceLabel}`
            : (sentence?.sourceLabel || ''),
          sourceNotePath: card.source,
          sourceNoteTitle: card.source?.split('/').pop(),
          audioClip: cardClip || undefined,
          retrievabilityPct: metrics.retrievability === null ? null : Math.round(metrics.retrievability * 100),
          stabilityDays: metrics.stability,
          isRelearn,
          overnightConsolidated: metrics.overnightConsolidated,
          intervals: {
            again: '本轮回炉',
            hard: reviewDelay(now, scheduleReview(card, 'hard', now, scheduleOpts).due),
            good: reviewDelay(now, scheduleReview(card, 'good', now, scheduleOpts).due),
            easy: reviewDelay(now, scheduleReview(card, 'easy', now, scheduleOpts).due),
          },
        };
      })() : null,
      isSpeaking: this.plugin.spokenTerm === card?.term && Boolean(this.plugin.spokenTerm),
      isPlayingAudioClip,
      trend30d: typeof computeRetentionTrend30d === 'function' ? computeRetentionTrend30d(this.plugin.cards, 14) : null,
      canUndoLastRating: Boolean(this.lastReviewUndo),
    };
  }

  props() {
    const due = this.plugin.dueCards();
    const settings = this.plugin.modelUi.props();
    const nowDay = localDay();
    const playingClipKey = this.plugin.cet6Controller?.playingAudioClipKey || '';
    const vocabCacheKey = `${this.plugin.cards.length}|${due.length}|${this.plugin.spokenTerm || ''}|${playingClipKey}|${nowDay}`;
    let items;
    if (
      this._cachedVocabItems &&
      (this.tab !== 'vocabulary' || (this._cachedVocabCardsRef === this.plugin.cards && this._cachedVocabKey === vocabCacheKey))
    ) {
      items = this._cachedVocabItems;
    } else {
      const nowMs = Date.now();
      items = [...this.plugin.cards].sort((a, b) => b.created - a.created).map(card => ({
        id: card.id, word: card.term, phonetic: card.pronunciation, partOfSpeech: card.partOfSpeech,
        meaningZh: card.translation,
        countability: Array.isArray(card.countability) && card.countability.length ? card.countability : undefined,
        sourceSentence: card.context, sourceNotePath: card.source,
        sourceNoteTitle: card.source?.split('/').pop(), nextReviewLabel: '下次 ' + reviewTimestamp(card.due),
        dueToday: card.due <= nowMs, createdAt: new Date(card.created).toISOString(),
        searchableDetails: [...(card.countability || []), ...(card.derivatives || []), ...(card.phrases || [])],
        audioClip: card.audioClip || undefined,
        isPlayingAudioClip: Boolean(card.audioClip && playingClipKey === `${card.audioClip.paperId}:${card.audioClip.startSec}:${card.audioClip.endSec}`),
        isSpeaking: this.plugin.spokenTerm === card.term,
      }));
      this._cachedVocabCardsRef = this.plugin.cards;
      this._cachedVocabKey = vocabCacheKey;
      this._cachedVocabItems = items;
    }
    const review = (this.tab === 'review' || !this._cachedReviewProps)
      ? (this._cachedReviewProps = this.reviewProps(due))
      : this._cachedReviewProps;
    let examSlice = {};
    if (this.plugin.cet6Controller) {
      if (this.tab === 'exams' || !this._cachedExamSlice) {
        this._cachedExamSlice = {
          examSubView: this.plugin.cet6Controller.subView,
          examBank: this.plugin.cet6Controller.examBankProps(),
          examWorkspace: this.plugin.cet6Controller.examWorkspaceProps(),
          listening: this.plugin.cet6Controller.listeningProps(false),
          mistakes: this.plugin.cet6Controller.mistakesProps(),
        };
      }
      examSlice = this._cachedExamSlice;
    }
    if (this.tab === 'lookup' && this.lookupSession.status === 'empty') {
      this.ensureWordOfDay();
      this.ensureActiveNoteAudit();
    }
    const lookupProps = this.lookupSession.props();
    if (lookupProps.status === 'empty') {
      lookupProps.wordOfDay = this.wordOfDay || null;
      lookupProps.noteAudit = this.noteAudit || null;
    }
    const hubForSidebar = typeof this.plugin.computeTodayHub === 'function'
      ? this.plugin.computeTodayHub()
      : null;
    const hideExamTab = Boolean(this.plugin.settings.hideExamTab);
    if (hideExamTab && this.tab === 'exams') {
      this.tab = 'lookup';
    }
    return {
      activeTab: this.tab,
      hideExamTab,
      tactileSoundEnabled: this.plugin.settings.tactileSoundEnabled !== false,
      appVersion: this.plugin.manifest?.version || CiyuUI.CIYU_VERSION,
      readingLock: Boolean(this.plugin.ipadPencil?.readingLock ?? this.plugin.settings.ipadReadingLock),
      isMobile: Boolean(detectPlatform().isMobile),
      streakDays: hubForSidebar?.streakDays ?? 0,
      streakAtRisk: Boolean(hubForSidebar?.streakAtRisk),
      dueTodayCount: due.length, connectionStatus: settings.connectionStatus,
      activeModelName: this.plugin.settings.inference?.model || settings.selectedModelId, preferences: settings.preferences,
      lookup: lookupProps,
      vocabulary: {
        items,
        searchQuery: this.vocabularyQuery,
        dueTodayCount: due.length,
        typography: normalizeStudyTypography(this.plugin.settings.studyTypography),
      },
      review,
      archive: {
        groups: (() => {
          if (this.tab !== 'archive' && this._cachedArchiveGroups) {
            return this._cachedArchiveGroups;
          }
          const archiveSig = `${this.groups.length}|${this.plugin.cards.length}`;
          if (
            this._cachedArchiveGroups &&
            this._cachedArchiveGroupsRef === this.groups &&
            this._cachedArchiveCardsRef === this.plugin.cards &&
            this._cachedArchiveSig === archiveSig
          ) {
            return this._cachedArchiveGroups;
          }
          const vocabSet = new Set(this.plugin.cards.map(card => dictionaryKey(card.term || '')));
          const mapped = this.groups.map(group => ({
            ...group,
            entries: group.entries.map(entry => ({
              ...entry,
              inVocabulary: vocabSet.has(dictionaryKey(entry.term || '')),
            })),
          }));
          this._cachedArchiveGroupsRef = this.groups;
          this._cachedArchiveCardsRef = this.plugin.cards;
          this._cachedArchiveSig = archiveSig;
          this._cachedArchiveGroups = mapped;
          return mapped;
        })(),
        typography: normalizeStudyTypography(this.plugin.settings.studyTypography),
        returnTarget: this.plugin.archiveReturnTarget
          ? {
              path: this.plugin.archiveReturnTarget.path,
              title: this.plugin.archiveReturnTarget.title,
              jumpedEntryId: this.plugin.archiveReturnTarget.jumpedEntryId,
            }
          : null,
        weeklyReport: (() => {
          if (typeof computeWeeklyInsightReport !== 'function') return null;
          if (this.tab !== 'archive' && this._cachedWeeklyReport !== undefined) {
            return this._cachedWeeklyReport;
          }
          const cardsRef = this.plugin.cards;
          const mistakesRef = this.plugin.data?.mistakes;
          if (
            this._cachedWeeklyReport !== undefined &&
            this._cachedWeeklyCardsRef === cardsRef &&
            this._cachedWeeklyMistakesRef === mistakesRef
          ) {
            return this._cachedWeeklyReport;
          }
          this._cachedWeeklyCardsRef = cardsRef;
          this._cachedWeeklyMistakesRef = mistakesRef;
          this._cachedWeeklyReport = computeWeeklyInsightReport(this.plugin.data);
          return this._cachedWeeklyReport;
        })(),
      },
      dictionaryKey: JSON.stringify([
        this.plugin.settings.dictionaryPacks,
        this.plugin.settings.customDictionaryPacks || [],
        [...(this.plugin.dictionaries?.downloading || [])].sort(),
      ]),
      cet6IndexAvailable: this.app.vault.getAbstractFileByPath(this.plugin.settings.lastCet6Index) instanceof TFile,
      lastExamAvailable: this.app.vault.getAbstractFileByPath(this.plugin.settings.lastExamNote) instanceof TFile,
      examsAvailable: this.app.vault.getAbstractFileByPath(CET6_EXAM_BANK) instanceof TFile,
      notesKey: JSON.stringify([
        this.plugin.studyFiles().map(file => file.path), this.groups.map(group => group.notePath), this.plugin.noteUndo?.length,
      ]),
      settings: this.requestedSettingsCategory
        ? { ...settings, requestedCategory: this.requestedSettingsCategory }
        : settings,
      ...examSlice,
    };
  }

  cardById(id) {
    const card = this.plugin.cards.find(item => item.id === id);
    if (!card) throw new Error('这张生词卡已删除。');
    return card;
  }

  showSaved(entry, source) {
    const session = new LookupSession(this.plugin);
    session.query = entry.term;
    session.target = this.plugin.targetFor(this.plugin.noteView());
    session.setEntry(entry, source);
    this.show('lookup', session);
  }

  callbacks() {
    const openSource = path => safeUi(() => this.plugin.openSource(path));
    const openModelSettings = () => {
      this.requestedSettingsCategory = 'model';
      this.show('settings');
    };
    const lookup = {};
    let cachedSessionRef = null;
    let cachedSessionCbs = null;
    const getSessionCbs = () => {
      if (cachedSessionRef !== this.lookupSession || !cachedSessionCbs) {
        cachedSessionRef = this.lookupSession;
        cachedSessionCbs = this.lookupSession.callbacks(openModelSettings);
      }
      return cachedSessionCbs;
    };
    for (const [event, original] of Object.entries(getSessionCbs())) {
      if (!original) continue;
      lookup[event] = (...args) => getSessionCbs()[event]?.(...args);
    }
    return {
      onTabChange: tab => {
        if (tab !== 'settings') this.requestedSettingsCategory = null;
        this.show(tab);
      },
      renderDictionaries: root => manageWordPacks(root, this.plugin),
      renderNotes: root => manageStudyNotes(root, this.plugin),
      onOpenExamBank: () => openSource(CET6_EXAM_BANK),
      onDownloadCet6: () => this.plugin.cet6Controller?.openExamModal('batch_download'),
      onOpenCet6Index: () => openSource(this.plugin.settings.lastCet6Index),
      onImportExams: () => this.plugin.cet6Controller?.openExamModal('import_exam'),
      onOpenLastExam: () => openSource(this.plugin.settings.lastExamNote),
      onToggleLiquidGlass: enabled => safeUi(() => this.plugin.modelUi.setGlass(enabled)),
      onToggleReadingLock: enabled => safeUi(() => this.plugin.ipadPencil?.setReadingLock(enabled, { switchToSource: !enabled })),
      onOpenModelSettings: openModelSettings,
      onResizeSidebarWidth: widthPx => safeUi(async () => {
        if (typeof applySavedRightSidebarWidth === 'function') {
          applySavedRightSidebarWidth(this.app, widthPx);
        }
        this.plugin.commitDebounced?.(draft => {
          draft.settings.sidebarWidthPx = Math.round(widthPx);
        }, [], 300);
      }),
      onCollapseSidebar: () => safeUi(() => {
        this.plugin.ipadPencil?.hidePeekCard?.();
        this.plugin.ipadPencil?.hideRangeActionBar?.();
        this.plugin.ipadPencil?.hideWordHighlight?.();
        const ws = this.app?.workspace;
        const leafRoot = this.leaf?.getRoot?.();
        const targetSplit =
          leafRoot && (leafRoot === ws?.rightSplit || leafRoot === ws?.leftSplit)
            ? leafRoot
            : ws?.rightSplit;
        if (targetSplit) {
          if (typeof targetSplit.collapse === 'function') {
            try { targetSplit.collapse(); } catch {}
          }
          // iPadOS 分屏常驻（pinned）状态下若单次 collapse 未折叠，先取消固定再一键收起
          if (targetSplit.collapsed === false) {
            if (typeof targetSplit.setPinned === 'function') {
              try { targetSplit.setPinned(false); } catch {}
            }
            if (typeof targetSplit.collapse === 'function') {
              try { targetSplit.collapse(); } catch {}
            }
          }
          if (targetSplit.collapsed !== false) return;
        }
        this.app?.commands?.executeCommandById?.('app:toggle-right-sidebar');
      }),
      onReloadApp: () => safeUi(() => this.plugin.modelUi?.reloadPlugin?.()),
      ...(this.plugin.cet6Controller ? {
        onExamSubViewChange: subView => {
          const ctrl = this.plugin.cet6Controller;
          if (subView === 'paper') {
            void ctrl.openPaperReader(ctrl.activePaperId);
            return;
          }
          if (subView === 'listening') {
            void ctrl.openListeningSelfCheck(ctrl.activePaperId);
            return;
          }
          ctrl.subView = subView;
          if (subView === 'index') ctrl.workspaceMode = 'index';
          ctrl.notify();
        },
        examBank: this.plugin.cet6Controller.examBankCallbacks(),
        examWorkspace: this.plugin.cet6Controller.examWorkspaceCallbacks(),
        listening: this.plugin.cet6Controller.listeningCallbacks(false),
        mistakes: this.plugin.cet6Controller.mistakesCallbacks(),
      } : {}),
      lookup: {
        ...lookup,
        onArchiveWordOfDay: item => safeUi(async () => {
          if (!item?.term) return;
          const hit = await this.plugin.dictionaries?.findAnyPack(item.term, '');
          const payload = hit?.entry || entryFields({
            term: item.term,
            pronunciation: item.phonetic || '',
            partOfSpeech: item.partOfSpeech || '',
            translation: item.meaningZh || '',
          });
          await this.plugin.archive(payload, '');
          const archived = await this.plugin.findArchivedWord?.(payload.term);
          this.plugin.notifyArchiveWithJump(`✓ 今日一词「${payload.term}」已归档到今日笔记`, archived);
        }),
        onOpenNoteAuditImport: () => safeUi(() => this.plugin.vocabImporter?.openModal?.('from_notes')),
      },
      vocabulary: {
        onSpeak: term => safeUi(() => this.plugin.speak(term)),
        onPlayAudioClip: clip => safeUi(() => this.plugin.cet6Controller?.playAudioSlice?.(clip)),
        onSearchChange: query => { this.vocabularyQuery = query; this.refresh(); },
        onOpenQuickImport: () => safeUi(() => this.plugin.vocabImporter.openModal('paste_list')),
        onAutoFillDraft: async word => {
          const hit = await this.plugin.dictionaries?.findAnyPack(word, '');
          if (!hit) return null;
          return {
            phonetic: hit.entry.pronunciation,
            partOfSpeech: hit.entry.partOfSpeech,
            meaningZh: hit.entry.translation.split(/\r?\n/u).filter(Boolean).join('；'),
          };
        },
        onAddItem: async draft => this.plugin.addCard(vocabularyDraft(draft), this.validateSource(draft.sourceNotePath)),
        onEditItem: async (id, draft) => {
          const card = this.cardById(id);
          const source = draft.sourceNotePath === card.source ? card.source : this.validateSource(draft.sourceNotePath);
          await this.plugin.editCard(id, vocabularyDraft(draft, card), source);
        },
        onEditItemDetails: id => safeUi(() => {
          const card = this.cardById(id);
          this.plugin.editEntry(card, entry => this.plugin.editCard(id, entry));
        }),
        onDeleteItem: id => safeUi(() => this.plugin.removeCard(id)),
        onDeleteItemsBatch: ids => safeUi(() => this.plugin.removeCardsBatch(ids)),
        onPromoteItemsDue: ids => safeUi(() => this.plugin.promoteCardsDueBatch(ids)),
        onStartWarmupReview: () => safeUi(() => {
          const picked = this.plugin.pickWarmupCards?.(5) || [];
          if (!picked.length) {
            new Notice('生词本里还没有词条，先去查词或收词吧。');
            return;
          }
          this.startCustomReviewQueue(
            picked,
            `已开启抢先热身（按遗忘风险精选 ${picked.length} 词），随时保持语感！`
          );
          this.show('review');
        }),
        onOpenSourceNote: openSource,
      onMarkWordWiseKnown: term => safeUi(() => this.plugin.markWordWiseKnown(term)),
        onStartReview: () => this.show('review'),
        onExportAnki: () => safeUi(async () => new Notice('已导出：' + await this.plugin.exportAnki(), 9000)),
        onChangeTypography: next => safeUi(async () => {
          const cleanTypo = normalizeStudyTypography(next);
          await this.plugin.commit(draft => {
            draft.settings.studyTypography = cleanTypo;
          }, ['vocabulary', 'archive']);
        }),
        onExportDocument: format => safeUi(async () => {
          const res = await exportStudyDocument(this.plugin, { scope: 'vocabulary', format });
          const msg = res.photoCount
            ? `已导出生词本（${res.count} 词，${res.photoCount} 张 PPT 照片）：${res.path}`
            : `已导出生词本（${res.count} 词）：${res.path}`;
          new Notice(msg, 9000);
          if (res.path.endsWith('.md')) await openSource(res.path);
        }),
        onImportDocument: (fileName, bytes) => safeUi(async () => {
          const res = await importStudyDocument(this.plugin, { scope: 'vocabulary', fileName, bytes });
          const photoTip = res.photoCount ? `，同时已将 ${res.photoCount} 张 PPT 图片存至 ${res.photoFolder}` : '';
          new Notice(`生词本导入完成：新增 ${res.imported} 词，跳过 ${res.skipped} 条重复${photoTip}`, 9000);
          this.refresh(['vocabulary', 'review']);
        }),
        onInspectWord: (word, id) => safeUi(() => {
          const card = id ? this.cardById(id) : this.plugin.cards.find(item => item.term === word);
          if (card) this.showSaved(card, card.source);
        }),
      },
      review: {
        onChangeMode: mode => {
          this.reviewMode = mode;
          if (mode === 'cloze') {
            void this.plugin.cet6Controller?.ensureExamSentenceCorpus?.().then(() => {
              if (this.tab === 'review' && this.reviewMode === 'cloze') this.refresh();
            }).catch(() => {});
          }
          this.refresh();
          const modeBtn = this.handle.element
            .querySelector('[data-tab-panel="review"] .ciyu-review-mode-seg .ciyu-apple-seg-btn[aria-selected="true"], [data-tab-panel="review"] .ciyu-mode-btn[aria-pressed="true"]');
          if (isDomElement(modeBtn)) modeBtn.focus();
        },
        onReveal: () => {
          this.revealed = true;
          this.refresh();
          const revealBtn = this.handle.element.querySelector('[data-tab-panel="review"] [role="toolbar"] button');
          if (isDomElement(revealBtn)) revealBtn.focus();
        },
        onRate: (id, grade) => safeUi(async () => {
          const card = this.reviewCard;
          if (card?.id !== id || !this.revealed || this.ratingPending) return;
          const wasRelearn = Boolean(this.reviewCardIsRelearn);
          const prevMetrics = cardMemoryMetrics(card, Date.now());
          const prevCardSnapshot = structuredClone(card);
          const prevRatings = [...this.ratings];
          const prevRelearnQueue = structuredClone(this.relearnQueue || []);
          const prevEffortFeedback = this.effortFeedback || '';
          this.ratingPending = true;
          try {
            const updated = await this.plugin.rateCard(id, card.due, grade, { allowRelearn: wasRelearn });
            this.lastReviewUndo = {
              card: prevCardSnapshot,
              ratings: prevRatings,
              relearnQueue: prevRelearnQueue,
              effortFeedback: prevEffortFeedback,
            };
            this.ratings.push(grade);
            // 连续重学（Successive Relearning）：忘记词排入 3 张之后当轮回炉，直到至少提取成功 1 次
            this.relearnQueue = (this.relearnQueue || []).filter(e => e.id !== id);
            if (grade === 'again') {
              const remainingDue = this.plugin.dueCards().length;
              const gap = Math.min(3, Math.max(1, remainingDue));
              this.relearnQueue.push({ id, afterCount: this.ratings.length + gap });
              this.effortFeedback = `「${card.term}」已安排本轮隔 ${gap} 张后回炉重测（困难提取最利于巩固记忆）`;
            } else if (wasRelearn && updated?.fsrs) {
              const nextS = Number(updated.fsrs.stability || 0).toFixed(1);
              this.effortFeedback = `「${card.term}」本轮回炉达标 · 当前稳定度 ${nextS} 天，跨夜后记忆更稳固`;
            } else if (grade === 'hard' && updated?.fsrs && updated.fsrs.stability > prevMetrics.stability) {
              const delta = (updated.fsrs.stability - prevMetrics.stability).toFixed(1);
              this.effortFeedback = `「${card.term}」克服模糊提取成功 · 稳定度 +${delta} 天`;
            } else {
              this.effortFeedback = '';
            }
            this.refresh();
            this.plugin.maybeCelebrateDailyGoal?.();
            const nextBtn = this.handle?.element.querySelector('[data-tab-panel="review"] .ciyu-flashcard .ciyu-btn--primary, [data-tab-panel="review"] .ciyu-state-card button');
            if (isDomElement(nextBtn)) nextBtn.focus();
          } finally {
            this.ratingPending = false;
          }
        }),
        onUndoLastRating: () => safeUi(async () => {
          const snap = this.lastReviewUndo;
          if (!snap || this.ratingPending) return;
          this.ratingPending = true;
          try {
            await this.plugin.commit(draft => {
              const idx = draft.cards.findIndex(c => c.id === snap.card.id);
              if (idx >= 0) draft.cards[idx] = structuredClone(snap.card);
              else draft.cards.push(structuredClone(snap.card));
            });
            this.ratings = [...snap.ratings];
            this.relearnQueue = structuredClone(snap.relearnQueue || []);
            this.effortFeedback = snap.effortFeedback || '';
            this.reviewCard = this.plugin.cards.find(c => c.id === snap.card.id) || snap.card;
            this.revealed = true;
            this.lastReviewUndo = null;
            this.refresh();
            new Notice(`已撤销「${snap.card.term}」的上次评分`);
          } finally {
            this.ratingPending = false;
          }
        }),
        onEditCard: id => safeUi(() => {
          const card = this.cardById(id);
          this.plugin.editEntry(card, entry => this.plugin.editCard(id, entry));
        }),
        onSpeak: term => safeUi(() => this.plugin.speak(term)),
        onPlayAudioClip: clip => safeUi(() => this.plugin.cet6Controller?.playAudioSlice?.(clip)),
        onOpenSourceNote: openSource,
      onMarkWordWiseKnown: term => safeUi(() => this.plugin.markWordWiseKnown(term)),
        onRestartPractice: () => {
          this.ratings = [];
          this.relearnQueue = [];
          this.effortFeedback = '';
          this.reviewCard = null;
          this.revealed = false;
          this.refresh();
        },
        onStartWarmupReview: () => safeUi(() => {
          const picked = this.plugin.pickWarmupCards?.(5) || [];
          if (!picked.length) {
            new Notice('生词本里还没有词条，先去查词或收词吧。');
            return;
          }
          this.startCustomReviewQueue(
            picked,
            `已开启抢先热身（按遗忘风险精选 ${picked.length} 词），随时保持语感！`
          );
        }),
        onGoToDueMistakes: () => safeUi(() => {
          if (this.plugin.cet6Controller) this.plugin.cet6Controller.subView = 'mistakes';
          this.show('exams');
        }),
        onResumeExam: () => safeUi(async () => {
          const hub = this.plugin.computeTodayHub?.();
          const ex = hub?.resumeExam;
          const ctrl = this.plugin.cet6Controller;
          if (!ex || !ctrl) {
            this.show('exams');
            return;
          }
          this.show('exams');
          await ctrl.openPaperReader(ex.paperId);
          if (ex.lastSection) ctrl.setActiveSection?.(ex.lastSection);
        }),
        onGoToVocabulary: () => this.show('vocabulary'),
      },
      archive: {
        onStartStubbornReview: cardIds => safeUi(() => this.plugin.startStubbornReviewSession(cardIds)),
        onOpenArchiveNote: (_, path) => openSource(path),
        onSelectEntry: (_, path, id) => {
          const item = this.groups.find(group => group.notePath === path)?.entries.find(entry => entry.id === id);
          if (item?.meaningZh) {
            this.showSaved(entryFields({ ...item.details, term: item.term, translation: item.meaningZh }), path);
            if (path.endsWith('/' + localDay() + '.md')) {
              this.lookupSession.saved = { id: this.lookupSession.id, date: localDay(),
                folder: this.plugin.settings.archiveFolder };
              this.refresh();
            }
          } else {
            openSource(path);
          }
        },
        onSpeak: term => safeUi(() => this.plugin.speak(term)),
        onAddToVocabulary: (item, notePath) => safeUi(async () => {
          const normTerm = dictionaryKey(item.term || '');
          if (this.plugin.cards.some(card => dictionaryKey(card.term || '') === normTerm)) {
            new Notice(`「${item.term}」已在生词本中`);
            return;
          }
          const match = await this.plugin.dictionaries?.findAnyPack(item.term, '');
          const base = match?.entry || entryFields({
            term: item.term,
            translation: item.meaningZh || '',
            pronunciation: item.phonetic || '',
            partOfSpeech: item.partOfSpeech || '',
            roots: item.roots || [],
            derivatives: item.derivatives || [],
          });
          await this.plugin.addCard(base, notePath || '');
          new Notice(`✓ 已将「${item.term}」加入生词本`);
        }),
        onJumpToEntryBlock: (item, notePath) => safeUi(() =>
          this.plugin.openArchiveEntry(notePath, item.term, item.blockId, item.line, item.id)
        ),
        onReturnToOriginNote: () => safeUi(() => this.plugin.returnToArchiveOrigin()),
        onDeleteEntryBlock: (item, notePath) => safeUi(async () => {
          await this.plugin.removeArchiveWordBlock(notePath, item.term, item.blockId || '');
          await this.loadArchive();
          new Notice(`已删除「${item.term}」词块并同步更新后续序号`, {
            action: { label: '撤销', onClick: () => void this.plugin.undoNote().catch(reportError) },
          });
        }),
        onUpdateEntryMeta: (notePath, term, patch) => safeUi(async () => {
          await this.plugin.updateArchiveWordMeta(notePath, term, patch);
          await this.loadArchive();
          new Notice(`已更新「${term}」的词根词缀与派生词。`);
        }),
        onSuggestEntryMorphemes: async (term, options = {}) => {
          const cleanTerm = clean(term, 120);
          if (!cleanTerm) return { roots: [], derivatives: [], sourceLabel: '' };
          const settings = this.plugin.settings;
          const forceRefresh = Boolean(options.forceRefresh);
          const signal = options.signal;
          const modelName = settings.inference?.model || settings.model || '本地模型';
          const cacheKey = JSON.stringify([settings.port, settings.model, settings.inference, cleanTerm.toLowerCase()]);
          this.plugin.morphemeCache ??= new Map();
          if (!forceRefresh && this.plugin.morphemeCache.has(cacheKey)) {
            const cached = this.plugin.morphemeCache.get(cacheKey);
            return {
              roots: Array.isArray(cached?.roots) ? cached.roots : [],
              derivatives: Array.isArray(cached?.derivatives) ? cached.derivatives : [],
              sourceLabel: cached?.sourceLabel || modelName,
            };
          }
          const offline = await this.plugin.dictionaries?.analyzeWordFamily?.(cleanTerm)
            .catch(() => ({ roots: [], derivatives: [] }))
            || { roots: [], derivatives: [] };
          if (signal?.aborted) return { roots: [], derivatives: [], sourceLabel: '' };
          const provider = settings.inference?.provider || 'ollama';
          if (detectPlatform().isMobile && provider === 'ollama') {
            this.plugin.morphemeCache.set(cacheKey, { ...offline, sourceLabel: '离线词库构词分析' });
            return { ...offline, sourceLabel: '离线词库构词分析' };
          }
          if (offline.roots.length > 0 || offline.derivatives.length > 0) {
            options.onPartial?.({
              roots: offline.roots,
              derivatives: offline.derivatives,
              sourceLabel: '离线词库 · AI 增强中…',
            });
          }
          const mergeUnique = (primary = [], fallback = [], maxCount = 8) => {
            const seen = new Set();
            const out = [];
            for (const raw of [...primary, ...fallback]) {
              const text = String(raw || '').trim();
              if (!text) continue;
              const head = text.split(/\s+(?:—|–|\||-)\s+|[（(]/u)[0].trim().toLowerCase();
              const k = head || text.toLowerCase();
              if (seen.has(k)) continue;
              seen.add(k);
              out.push(text);
              if (out.length >= maxCount) break;
            }
            return out;
          };
          try {
            const data = await fetchWordMorphemesWithModel(settings, cleanTerm, signal);
            if (signal?.aborted) return { roots: [], derivatives: [], sourceLabel: '' };
            const merged = {
              roots: mergeUnique(data.roots || [], offline.roots || [], 6),
              derivatives: mergeUnique(data.derivatives || [], offline.derivatives || [], 8),
            };
            const sourceLabel = (data.roots?.length || data.derivatives?.length)
              ? modelName
              : '离线词库构词分析';
            this.plugin.morphemeCache.set(cacheKey, { ...merged, sourceLabel });
            if (this.plugin.morphemeCache.size > 128) {
              this.plugin.morphemeCache.delete(this.plugin.morphemeCache.keys().next().value);
            }
            return { ...merged, sourceLabel };
          } catch {
            return {
              roots: offline.roots || [],
              derivatives: offline.derivatives || [],
              sourceLabel: (offline.roots?.length || offline.derivatives?.length) ? '离线词库构词分析' : '',
            };
          }
        },
        onChangeTypography: next => safeUi(async () => {
          const cleanTypo = normalizeStudyTypography(next);
          await this.plugin.commit(draft => {
            draft.settings.studyTypography = cleanTypo;
          }, ['vocabulary', 'archive']);
        }),
        onExportDocument: format => safeUi(async () => {
          const res = await exportStudyDocument(this.plugin, { scope: 'archive', format });
          const msg = res.photoCount
            ? `已导出每日归档（${res.count} 条，${res.photoCount} 张 PPT 照片）：${res.path}`
            : `已导出每日归档（${res.count} 条）：${res.path}`;
          new Notice(msg, 9000);
          if (res.path.endsWith('.md')) await openSource(res.path);
        }),
        onImportDocument: (fileName, bytes) => safeUi(async () => {
          const res = await importStudyDocument(this.plugin, { scope: 'archive', fileName, bytes });
          await this.loadArchive();
          const photoTip = res.photoCount ? `，同时已将 ${res.photoCount} 张 PPT 图片存至 ${res.photoFolder}` : '';
          new Notice(`每日归档导入完成：写入 ${res.imported} 条词块${photoTip}`, 9000);
        }),
      },
      settings: this.plugin.modelUi.callbacks(),
    };
  }

  validateSource(value) {
    if (!value) return '';
    const file = this.app.vault.getAbstractFileByPath(normalizePath(value));
    if (!(file instanceof TFile) || file.extension !== 'md') throw new Error('找不到来源 Markdown 笔记，请检查路径。');
    return file.path;
  }
}
