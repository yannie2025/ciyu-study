/**
 * 词屿智能伴读（Word Wise）、笔记难度审计、无痛复习弹层、原地译文替换与桌面 ⌥+悬停速览引擎
 * 由 scripts/build.cjs 拼接加载，由 CiyuPlugin 同名薄转发方法调用。
 */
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

/**
 * @param {string} word
 * @param {string} level
 * @param {Map<string, any> | null | undefined} cardMap
 * @param {Record<string, any> | null | undefined} metaMap
 * @param {Set<string> | null} [knownSet]
 */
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

/**
 * @param {string} content
 * @param {any[]} [cards]
 * @param {Record<string, any> | null} [metaMap]
 * @param {string} [notePath]
 * @param {string} [noteTitle]
 */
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

const CIYU_WORD_WISE_METHODS = {
  /** @this {CiyuPluginHost} */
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
  },

  /** @this {CiyuPluginHost} */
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
  },

  /** @this {CiyuPluginHost} */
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
  },

  /** @this {CiyuPluginHost} */
  refreshReadingViewsForWordWise() {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown') || []) {
      try {
        leaf.view?.previewMode?.rerender?.(true);
      } catch (err) { ciyuDiagLog('wordWise:rerender', err); }
    }
  },

  /** @this {CiyuPluginHost} */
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
  },

  /** @this {CiyuPluginHost} */
  closeIncidentalReviewPopover() {
    this._incidentalCleanup?.();
    this._incidentalCleanup = null;
    this._incidentalPopoverEl?.remove();
    this._incidentalPopoverEl = null;
  },

  /** @this {CiyuPluginHost} */
  openIncidentalReviewPopover(anchorEl, card, word, sentence) {
    this.closeIncidentalReviewPopover();
    const doc = anchorEl?.ownerDocument || document;
    const win = doc.defaultView || window;
    const now = Date.now();
    const liveCard = this.cards.find(c => c.id === card.id) || card;
    const metrics = typeof cardMemoryMetrics === 'function' ? cardMemoryMetrics(liveCard, now) : null;
    const retPct = metrics?.retrievability != null ? Math.round(metrics.retrievability * 100) : null;

    const pop = doc.createElement('div');
    pop.className = 'ciyu-ui cyu ciyu-incidental-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `偶遇复习 ${word}`);
    const themeCarrier = doc.querySelector('.ciyu-ui[data-theme]');
    if (themeCarrier?.dataset?.theme) pop.dataset.theme = themeCarrier.dataset.theme;
    pop.setAttribute('data-ciyu-serif', (this._serifPreview?.value ?? this.settings?.englishSerif) === false ? 'false' : 'true');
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
  },

  /** @this {CiyuPluginHost} */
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
  },

  /** @this {CiyuPluginHost} */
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
  },

  /** @this {CiyuPluginHost} */
  hideDesktopAltHoverPeek() {
    if (this._altPeekTimer) {
      window.clearTimeout(this._altPeekTimer);
      this._altPeekTimer = null;
    }
    this._altPeekSeq = (this._altPeekSeq || 0) + 1;
    this._altPeekLastWord = '';
    this._altPeekCard?.remove();
    this._altPeekCard = null;
  },

  /** @this {CiyuPluginHost} */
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
  },

  /** @this {CiyuPluginHost} */
  renderDesktopAltHoverPeek(entry, meta, cx, cy) {
    this._altPeekCard?.remove();
    const card = document.body.createDiv({
      cls: 'ciyu-ui cyu ciyu-alt-peek-card',
    });
    card.setAttribute('data-ciyu-serif', (this._serifPreview?.value ?? this.settings?.englishSerif) === false ? 'false' : 'true');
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
  },

};
