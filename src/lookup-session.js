/**
 * 词屿查词会话引擎（LookupSession、双语拆分与展示模型）
 * 由 scripts/build.cjs 拼接加载。
 */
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
    this._ocrSeq = 0;
    this._ocrCapturing = false;
    this._lastAutoSpokenTerm = '';
    /** @type {(() => void) | null} */
    this.onUpdate = null;
    this.disposed = false;
  }

  update() {
    if (this.disposed) return;
    this.onUpdate?.();
  }

  dispose() {
    this.disposed = true;
    this._ocrSeq++;
    this._ocrCapturing = false;
    this.ocrBusy = false;
    this.clearPendingSuggestions();
    this.request?.abort();
    this.breakdownRequest?.abort();
    this.morphemeRequest?.abort();
    this.mindMapRequest?.abort();
    this.countabilityRequest?.abort();
    this.isStreaming = false;
    this.onUpdate = null;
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
    this.breakdownRequest?.abort();
    this.morphemeRequest?.abort();
    this.mindMapRequest?.abort();
    this.countabilityRequest?.abort();
    this._ocrSeq++;
    this.ocrBusy = false;
    this.isStreaming = false;
    this.sentenceBreakdown = null;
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
    this._ocrSeq++;
    this.ocrBusy = false;
    this.isStreaming = false;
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
    this._ocrSeq++;
    this.ocrBusy = false;
    this.isStreaming = false;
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
          if (request.signal.aborted || this.plugin.lifecycle.signal.aborted || this.request !== request || this.disposed) return;
          this.resetPinyinSuggestions();
          this.suggestions = [];
          this.suggestionsKind = 'correction';
        }
        if (request.signal.aborted || this.plugin.lifecycle.signal.aborted || this.request !== request || this.disposed) return;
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
        const endpointKey = cloudActive
          ? String(settings.cloudApi?.baseUrl || '').trim()
          : String(settings.baseUrl || ('http://127.0.0.1:' + (settings.port || 11434))).trim();
        const key = JSON.stringify([endpointKey, settings.port, settings.model, settings.inference, settings.cloudApi?.enabled ? settings.cloudApi.model : '', term, context, detailed, sentenceOnly]);
        const cache = this.plugin.modelCache;
        const lineCache = this.plugin.sentenceLineCache || (this.plugin.sentenceLineCache = new Map());
        const lineModelScope = `${endpointKey}|${settings.model || ''}|${settings.cloudApi?.enabled ? settings.cloudApi.model : ''}`;
        const publicFallbackAllowed = typeof isPublicFallbackTranslateAuthorized === 'function'
          ? isPublicFallbackTranslateAuthorized(settings)
          : (settings?.allowPublicFallbackTranslate === true && !cloudActive);
        let entry = cache?.get(key);
        if (entry?._fallbackTruncated) {
          cache?.delete(key);
          entry = null;
        } else if (entry?._isPublicFallback && !publicFallbackAllowed) {
          entry = null;
        }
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
        let usedKeylessFallback = Boolean(entry?._isPublicFallback);
        let cachedProviderLabel = typeof entry?._cachedProvider === 'string' ? entry._cachedProvider : '';

        // 按行缓存秒出：多行选项/句子若全部命中历史单行译文，0ms 直接返回（并严格保留真实来源）
        if (!entry && sentenceOnly) {
          const srcLines = term.split('\n').map(l => l.trim()).filter(Boolean);
          if (srcLines.length >= 2 && srcLines.every(l => lineCache.has(`${lineModelScope}|${l}`))) {
            const rawItems = srcLines.map(l => lineCache.get(`${lineModelScope}|${l}`));
            const anyPublic = rawItems.some(v => v && typeof v === 'object' && v.isPublicFallback);
            if (!anyPublic || publicFallbackAllowed) {
              const cachedZh = rawItems.map(v => (typeof v === 'string' ? v : String(v?.text || ''))).join('\n');
              const firstProv = rawItems.find(v => v && typeof v === 'object' && v.provider)?.provider || '';
              if (cachedZh.trim()) {
                entry = entryFields({ term, translation: cachedZh, context });
                usedKeylessFallback = anyPublic;
                cachedProviderLabel = firstProv;
              }
            }
          }
        }

        if (!entry) {
          try {
            const onPartial = sentenceOnly
              ? partialZh => {
                if (request.signal.aborted || this.plugin.lifecycle.signal.aborted || this.request !== request || this.disposed) return;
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
              && !this.plugin.lifecycle.signal.aborted
              && this.request === request
              && !cloudActive
              && !detailed
              && publicFallbackAllowed
              && typeof window !== 'undefined'
              && typeof freeKeylessTranslateEnToZh === 'function'
            ) {
              try {
                const callKeylessTranslate = /** @type {(term: string, context?: string, options?: any) => Promise<any>} */ (/** @type {unknown} */ (freeKeylessTranslateEnToZh));
                entry = await callKeylessTranslate(term, context, { signal: request.signal, settings });
                usedKeylessFallback = true;
              } catch {
                throw modelErr;
              }
            } else {
              throw modelErr;
            }
          }
        }
        if (request.signal.aborted || this.plugin.lifecycle.signal.aborted || this.request !== request || this.disposed) return;
        this.isStreaming = false;
        this.sentenceBreakdown = null;
        const isTruncatedFallback = Boolean(usedKeylessFallback && entry?.fallbackTruncated);
        const providerLabel = cachedProviderLabel || (
          usedKeylessFallback
            ? (entry?.fallbackProvider === 'google'
              ? (isTruncatedFallback ? '公共在线兜底翻译（Google · 已授权 · 仅前500字）' : '公共在线兜底翻译（Google · 已授权）')
              : (isTruncatedFallback ? '公共在线兜底翻译（MyMemory · 已授权 · 仅前500字）' : '公共在线兜底翻译（MyMemory · 已授权）'))
            : cloudActive
            ? (detailed ? '云端 AI' : sentenceOnly ? '云端整句翻译' : '云端快速翻译')
            : (detailed ? '本地 AI' : sentenceOnly ? '本地整句翻译' : '本地快速翻译')
        );
        if (!isTruncatedFallback) {
          cache?.set(key, {
            ...entry,
            _cachedProvider: providerLabel,
            _isPublicFallback: usedKeylessFallback,
            _fallbackTruncated: false,
          });
          if (cache?.size > 260) cache.delete(cache.keys().next().value);
          if (sentenceOnly && entry?.translation) {
            const srcLines = term.split('\n').map(l => l.trim()).filter(Boolean);
            const zhLines = entry.translation.split('\n').map(l => l.trim()).filter(Boolean);
            if (srcLines.length >= 1 && srcLines.length === zhLines.length) {
              srcLines.forEach((l, i) => lineCache.set(`${lineModelScope}|${l}`, {
                text: zhLines[i],
                provider: providerLabel,
                isPublicFallback: usedKeylessFallback,
              }));
              while (lineCache.size > 300) lineCache.delete(lineCache.keys().next().value);
            }
          }
          this.plugin.savePersistentTranslationCacheDebounced?.();
        }
        this.resultProvider = providerLabel;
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
      const nextMeta = meta || null;
      const prevMeta = this.wordMeta || null;
      const metaChanged = prevMeta === null !== (nextMeta === null)
        || (nextMeta !== null && prevMeta !== null && (
          prevMeta.collinsStar !== nextMeta.collinsStar
          || prevMeta.examMask !== nextMeta.examMask
          || prevMeta.freqRank !== nextMeta.freqRank
        ));
      if (metaChanged) {
        this.wordMeta = nextMeta;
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
    this.isStreaming = false;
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
    let vocabCardByNorm = null;
    let vocabCardByDupKey = null;
    if (this.reverseResult || this.wordMindMap || this.entry) {
      const cards = Array.isArray(this.plugin.cards) ? this.plugin.cards : [];
      const len = cards.length;
      const version = Number(this.plugin._cardsVersion || 0);
      const firstCard = len > 0 ? cards[0] : null;
      const lastCard = len > 0 ? cards[len - 1] : null;
      const boundarySig = `${version}:${len}:${firstCard?.id || ''}:${firstCard?.updated || 0}:${lastCard?.id || ''}:${lastCard?.updated || 0}`;
      const cached = this.plugin._vocabLookupCache;
      if (cached && cached.cardsRef === cards && cached.boundarySig === boundarySig) {
        vocabCardByNorm = cached.byNorm;
        vocabCardByDupKey = cached.byDupKey;
      } else {
        const byNorm = new Map();
        const byDupKey = new Map();
        for (let i = 0; i < len; i++) {
          const card = cards[i];
          byNorm.set(dictionaryKey(card.term || ''), card);
          const dk = duplicateKey(card);
          if (!byDupKey.has(dk)) byDupKey.set(dk, card);
        }
        this.plugin._vocabLookupCache = { cardsRef: cards, boundarySig, byNorm, byDupKey };
        vocabCardByNorm = byNorm;
        vocabCardByDupKey = byDupKey;
      }
    }
    const vocabTerms = vocabCardByNorm;
    let reverseResult = null;
    if (this.reverseResult) {
      reverseResult = {
        ...this.reverseResult,
        items: this.reverseResult.items.map(it => ({
          ...it,
          inVocabulary: Boolean(vocabTerms?.has(dictionaryKey(it.word))),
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
          inVocabulary: Boolean(vocabTerms?.has(dictionaryKey(n.word))),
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
    const matchedVocabCard = this.entry && vocabCardByNorm ? vocabCardByNorm.get(dictionaryKey(this.entry.term || '')) : null;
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
        const matchedCard = vocabCardByDupKey ? (vocabCardByDupKey.get(key) || null) : null;
        const encCount = Math.max(
          matchedCard ? 1 : 0,
          (matchedCard?.encounters?.length || 0) + (matchedCard ? 1 : 0),
          cardEncounters.length
        );
        const rawLastSrc = matchedCard?.encounters?.[matchedCard.encounters.length - 1]?.source || matchedCard?.source || '';
        const cleanLastSrc = rawLastSrc ? (String(rawLastSrc).split('/').pop() || '').replace(/\.md$/iu, '') : '';
        const lastReviewTs = matchedCard ? cardLastReviewAt(matchedCard) : 0;
        const reviews = matchedCard?.reviews;
        const count = matchedCard?.fsrs?.reps ?? (Array.isArray(reviews) ? reviews.length : reviews);
        const reps = typeof count === 'string' ? Number(count) : count;
        const lastReviewedDaysAgo = lastReviewTs > 0
          ? Math.max(0, Math.floor((Date.now() - lastReviewTs) / 86400000))
          : undefined;
        const memoryEcho = matchedCard
          ? {
              encounterCount: Math.max(2, encCount),
              lastSource: cleanLastSrc || undefined,
              reviewReps: Number.isFinite(reps) ? reps : 0,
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
    const targetEntryId = this.id;
    if (!sentence || !targetEntryId) return;
    this.breakdownRequest?.abort();
    const req = new AbortController();
    this.breakdownRequest = req;
    const isStale = () => (
      req.signal.aborted
      || this.breakdownRequest !== req
      || this.id !== targetEntryId
      || this.disposed
      || this.plugin.lifecycle.signal.aborted
    );
    const settings = this.plugin.settings;
    const hasAi = Boolean(resolveCloudRoute(settings) || settings.inference || settings.model);
    const vocabSet = new Set(this.plugin.cards.map(c => dictionaryKey(c.term || '')));

    const runOffline = async () => {
      let dictMap = null;
      try {
        const primaryPack = this.plugin.settings.dictionaryPacks?.[0] || 'common';
        dictMap = await this.plugin.dictionaries?.load?.(primaryPack);
      } catch {}
      const entriesSource = (dictMap && typeof dictMap === 'object' && dictMap.entries && typeof dictMap.entries === 'object')
        ? dictMap.entries
        : dictMap;
      const syncLookup = word => {
        const k = dictionaryKey(word);
        if (!k || !entriesSource) return null;
        let raw = null;
        try {
          raw = entriesSource instanceof Map
            ? entriesSource.get(k)
            : (Object.prototype.hasOwnProperty.call(entriesSource, k) ? entriesSource[k] : null);
        } catch {
          return null;
        }
        if (!raw) return null;
        let phonetic = '';
        let rawTranslation = '';
        let displayWordStr = word;
        let examBoost = 0;
        if (Array.isArray(raw)) {
          phonetic = typeof raw[0] === 'string' ? raw[0] : '';
          rawTranslation = typeof raw[1] === 'string' ? raw[1] : '';
        } else if (typeof raw === 'string') {
          rawTranslation = raw;
        } else if (typeof raw === 'object') {
          displayWordStr = typeof raw.w === 'string' && raw.w ? raw.w : word;
          phonetic = typeof raw.p === 'string' ? raw.p : (typeof raw.phonetic === 'string' ? raw.phonetic : '');
          rawTranslation = typeof raw.t === 'string' ? raw.t : (typeof raw.translation === 'string' ? raw.translation : '');
          examBoost = raw.tag ? 10 : 0;
        } else {
          return null;
        }
        if (!rawTranslation) return null;
        const meaningZh = typeof compactDictGloss === 'function'
          ? compactDictGloss(rawTranslation)
          : String(rawTranslation).split(/\r?\n/u)[0];
        if (!meaningZh) return null;
        return {
          word: displayWordStr,
          phonetic,
          meaningZh,
          inVocabulary: vocabSet.has(k),
          examBoost,
        };
      };
      return analyzeSentenceBreakdownOffline(sentence, syncLookup);
    };

    if (!hasAi) {
      const offlineRes = await runOffline();
      if (isStale()) return;
      this.sentenceBreakdown = offlineRes;
      this.update();
      return;
    }
    this.sentenceBreakdown = { status: 'loading', source: 'ai', clauses: [], keyWords: [] };
    this.update();
    try {
      const analyzeBreakdown = /** @type {(settings: any, sentence: string, signal?: AbortSignal) => Promise<any>} */ (/** @type {unknown} */ (analyzeSentenceBreakdownWithModel));
      const res = await analyzeBreakdown(settings, sentence, req.signal);
      if (isStale() || clean(this.entry?.term || '', 1200) !== sentence) return;
      res.keyWords = (res.keyWords || []).map(kw => ({
        ...kw,
        inVocabulary: vocabSet.has(dictionaryKey(kw.word || '')),
      }));
      this.sentenceBreakdown = res;
      this.update();
    } catch (err) {
      if (isStale() || clean(this.entry?.term || '', 1200) !== sentence) return;
      // 模型暂不可用时自动降级到 0ms 离线拆解，绝不卡死用户
      const offlineRes = await runOffline();
      if (isStale() || clean(this.entry?.term || '', 1200) !== sentence) return;
      this.sentenceBreakdown = offlineRes;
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
    if (displayedEntry.id !== this.id || this.runningActions.has(name)) return false;
    this.runningActions.add(name);
    try {
      const res = await execute(this.entry, displayedEntry.id);
      return res === false ? false : true;
    } catch (error) {
      reportError(error);
      return false;
    } finally {
      this.runningActions.delete(name);
    }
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

  /**
   * @param {Uint8Array} bytes
   * @param {string} [sourceLabel]
   * @param {number} [inheritedSeq]
   */
  async runImageOcr(bytes, sourceLabel = '图片识词', inheritedSeq = undefined) {
    if (this.disposed || this.ocrBusy) return;
    const mySeq = typeof inheritedSeq === 'number' ? inheritedSeq : ++this._ocrSeq;
    const isStale = () =>
      this.disposed || Boolean(this.plugin.lifecycle?.signal?.aborted) || mySeq !== this._ocrSeq;
    this.ocrBusy = true;
    this.update();
    try {
      const runRecognizeImage = /** @type {(plugin: any, bytes: Uint8Array) => Promise<{ lines: string[], text: string, words: string[] }>} */ (/** @type {unknown} */ (recognizeImageBytes));
      const res = await runRecognizeImage(this.plugin, bytes);
      if (isStale()) return;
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
        this.ocrBusy = false;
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
      if (!isStale()) reportError(error);
    } finally {
      if (mySeq === this._ocrSeq) {
        this.ocrBusy = false;
        if (!this.disposed) this.update();
      }
    }
  }

  async captureImageOcr() {
    if (this.disposed || this.ocrBusy || this._ocrCapturing) return;
    const capSeq = ++this._ocrSeq;
    this._ocrCapturing = true;
    try {
      const bytes = await captureScreenImageBytes();
      if (!bytes || this.disposed || Boolean(this.plugin.lifecycle?.signal?.aborted) || capSeq !== this._ocrSeq) {
        return;
      }
      this._ocrCapturing = false;
      await this.runImageOcr(bytes, '截图识词', capSeq);
    } catch (error) {
      if (!this.disposed && capSeq === this._ocrSeq) reportError(error);
    } finally {
      this._ocrCapturing = false;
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
          const sourceSnapshot = this.source;
          const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
          await this.plugin.archive(enriched, sourceSnapshot);
          const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
          if (this.id === id && !this.disposed) {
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
          }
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
          const sourceSnapshot = this.source;
          const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
          await this.plugin.archive(enriched, sourceSnapshot);
          const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
          if (this.id === id && !this.disposed) {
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
          }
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
            const sourceSnapshot = this.source;
            const addonSig = this.currentArchiveAddonSig();
            const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
            await this.plugin.archive(enriched, sourceSnapshot);
            const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
            if (this.id === id && !this.disposed) {
              this.saved = { id, date, folder, sig: addonSig };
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
            }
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
            const sourceSnapshot = this.source;
            const addonSig = this.currentArchiveAddonSig();
            const existingBefore = await this.plugin.findArchivedWord?.(enriched.term);
            await this.plugin.archive(enriched, sourceSnapshot);
            const currentHit = await this.plugin.findArchivedWord?.(enriched.term);
            if (this.id === id && !this.disposed) {
              this.saved = { id, date, folder, sig: addonSig };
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
            }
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
        const sourceSnapshot = this.source;
        const addonSig = this.currentArchiveAddonSig();
        const payload = this.entryWithSelectedCountability(
          this.entryWithSelectedMindMap(this.entryWithSelectedMorphemes(entry), 'list')
        );
        if (this.examSourceLabel && !payload.examSourceLabel) {
          payload.examSourceLabel = this.examSourceLabel;
        }
        const key = duplicateKey(payload);
        const alreadyInVocab = this.plugin.cards.some(c => duplicateKey(c) === key);
        let vocabAdded = false;
        let vocabFailed = false;
        if (!alreadyInVocab) {
          try {
            await this.plugin.addCard(payload, sourceSnapshot);
            vocabAdded = true;
          } catch (err) {
            vocabFailed = true;
            ciyuDiagLog('quickCollect:addCard', err);
          }
        }
        await this.plugin.archive(payload, sourceSnapshot);
        const currentHit = await this.plugin.findArchivedWord?.(payload.term);
        if (this.id === id && !this.disposed) {
          this.saved = { id, date, folder, sig: addonSig };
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
        }
        new Notice(
          vocabFailed
            ? `已写入今日归档「${payload.term}」（加入生词本失败，请稍后重试）`
            : vocabAdded
            ? `已收词「${payload.term}」（生词本 + 今日归档）`
            : `已更新「${payload.term}」至今日归档（生词本已有记录）`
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
        const sourceSnapshot = this.source;
        const addonSig = this.currentArchiveAddonSig();
        const payload = this.entryWithSelectedCountability(
          this.entryWithSelectedMindMap(this.entryWithSelectedMorphemes(entry), 'list')
        );
        if (this.examSourceLabel && !payload.examSourceLabel) {
          payload.examSourceLabel = this.examSourceLabel;
        }
        const autoVocab = this.plugin.settings.archiveAutoAddVocab !== false;
        let addedToVocab = false;
        let autoVocabFailed = false;
        if (autoVocab) {
          const key = duplicateKey(payload);
          const existingVocab = this.plugin.cards.find(c => duplicateKey(c) === key);
          if (!existingVocab) {
            try {
              await this.plugin.addCard(payload, sourceSnapshot);
              addedToVocab = true;
            } catch (err) {
              autoVocabFailed = true;
              ciyuDiagLog('archive:autoAddVocab', err);
            }
          } else if ((!existingVocab.context && payload.context) || (!existingVocab.source && sourceSnapshot)) {
            try {
              await this.plugin.commit(draft => {
                const target = draft.cards.find(c => duplicateKey(c) === key);
                if (!target) return;
                if (!target.context && payload.context) target.context = payload.context;
                if (!target.source && sourceSnapshot) target.source = sourceSnapshot;
                target.updated = Date.now();
              });
            } catch (err) {
              ciyuDiagLog('archive:enrichVocabContext', err);
            }
          }
        }
        const existingBefore = await this.plugin.findArchivedWord?.(payload.term);
        await this.plugin.archive(payload, sourceSnapshot);
        const currentHit = await this.plugin.findArchivedWord?.(payload.term);
        if (this.id === id && !this.disposed) {
          this.saved = { id, date, folder, sig: addonSig };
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
        }
        const hubAfterSave = this.plugin.computeTodayHub?.();
        const progressTag = hubAfterSave
          ? `（今日 ${hubAfterSave.todayCollectedCount + hubAfterSave.todayReviewedCount}/${hubAfterSave.dailyGoalWords}）`
          : '';
        if (autoVocabFailed) {
          this.plugin.notifyArchiveWithJump(
            `已保存「${payload.term}」到今日归档（加入生词本失败，请稍后手动补加）`,
            currentHit || existingBefore
          );
        } else if (existingBefore?.isToday) {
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
