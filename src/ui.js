/**
 * 词屿主侧栏视图与归档解析（StudyView + archiveEntries）
 * 由 scripts/build.cjs 紧随 vocab-import.js 拼接加载。
 */
function reviewTimestamp(timestamp) {
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

// Share the editor-first source of truth between the archive view and exports.
function archiveReader(app) {
  const editors = new Map();
  for (const leaf of app.workspace?.getLeavesOfType?.('markdown') || []) {
    const view = leaf.view;
    const path = view?.file?.path;
    if (path && !editors.has(path) && view.getMode?.() === 'source' && view.editor) {
      editors.set(path, view.editor);
    }
  }
  return async file => {
    const editor = editors.get(file.path);
    const content = editor ? editor.getValue() : await app.vault.cachedRead(file);
    if (typeof content !== 'string') throw new Error('归档内容不可读。');
    return content;
  };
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
    const marker = markdownFenceMarker(text);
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
        roots: /** @type {string[]} */ ([]),
        derivatives: /** @type {string[]} */ ([]),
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
        current.blockId ||= blockAnchor[1];
        current = null;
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
      const nextAudit = audit || null;
      const prevAudit = this.noteAudit || null;
      const auditChanged = (prevAudit === null) !== (nextAudit === null)
        || (nextAudit !== null && prevAudit !== null && (
          prevAudit.notePath !== nextAudit.notePath
          || prevAudit.noteTitle !== nextAudit.noteTitle
          || prevAudit.wordCount !== nextAudit.wordCount
          || prevAudit.uniqueCount !== nextAudit.uniqueCount
          || prevAudit.dueVocabCount !== nextAudit.dueVocabCount
          || prevAudit.advancedNewCount !== nextAudit.advancedNewCount
        ));
      if (auditChanged) {
        this.noteAudit = nextAudit;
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
      this.lookupSession.dispose();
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
    this.handle.syncDocument?.();
    if (typeof pinRightSidebarOnIpad === 'function') {
      requestAnimationFrame(() => pinRightSidebarOnIpad(this.plugin));
    }
    if (this.plugin.modelUi.connectionStatus === 'disconnected') void this.plugin.modelUi.check();
    void this.plugin.cet6Controller?.syncVaultFiles().catch(() => {});
  }

  async onClose() {
    this.reviewSessionGen = (this.reviewSessionGen || 0) + 1;
    this.ratingPending = false;
    this.lastReviewUndo = null;
    this.lookupSession.dispose();
    this.handle?.destroy();
    this.handle = null;
    setTimeout(() => this.plugin.cet6Controller?.notify(), 50);
  }

  show(tab, session) {
    if (session && session !== this.lookupSession) {
      this.lookupSession.dispose();
      this.lookupSession = session;
      this.lookupSession.onUpdate = () => this.refresh();
    } else if (tab === 'lookup' && !session) {
      this.resetIfStaleDay();
    }
    if (tab === 'review' && this.tab !== 'review') {
      this.reviewSessionGen = (this.reviewSessionGen || 0) + 1;
      this.ratingPending = false;
      this.reviewCard = null;
      this.revealed = false;
      this.ratings = [];
      this.relearnQueue = [];
      this.effortFeedback = '';
      this.lastReviewUndo = null;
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
    this.reviewSessionGen = (this.reviewSessionGen || 0) + 1;
    this.ratingPending = false;
    this.tab = 'review';
    this.reviewCard = null;
    this.revealed = false;
    this.ratings = [];
    this.relearnQueue = cards.map(c => ({ id: c.id, afterCount: 0 }));
    this.effortFeedback = feedbackText || `已开启顽固词专项狙击（共 ${cards.length} 词），逐个攻克！`;
    this.lastReviewUndo = null;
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
    const read = archiveReader(this.app);
    const groups = await Promise.all(this.plugin.archiveFiles().map(async file => {
      let content;
      try {
        content = await read(file);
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

    const todayKey = localDay(new Date(now));
    // 只比较排卡用到的值。旧卡靠复习记录估算记忆强度，不能只看到期时间。
    const dueSig = due.map(c => {
      const f = c.fsrs;
      const reviews = c.reviews;
      return [c.id, c.due, c.term, c.source, f?.stability, f?.difficulty, f?.lastReview,
        c.step, c.created, reviews?.length, reviews?.[reviews.length - 1]?.at];
    });
    const cache = this._shapedDueCache;
    let orderedIds;
    if (cache?.day === todayKey && cache.signature.length === dueSig.length &&
        dueSig.every((row, i) => row.every((value, j) => value === cache.signature[i][j]))) {
      orderedIds = cache.orderedIds;
    } else {
      orderedIds = shapeFlowReviewQueue(due, now).map(c => c.id);
      this._shapedDueCache = { signature: dueSig, day: todayKey, orderedIds };
    }
    const shapedDue = [];
    for (const id of orderedIds) {
      const live = cardMap.get(id);
      if (live) shapedDue.push(live);
    }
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
    let sleepConsolidationHint = '';
    if (!card) {
      const todayStr = todayKey;
      const learnedTodayCount = this.plugin.cards.filter(c => {
        const createdToday = localDay(new Date(c.created || 0)) === todayStr;
        const reviewedToday = Array.isArray(c.reviews) && c.reviews.length > 0
          && localDay(new Date(c.reviews[c.reviews.length - 1].at || 0)) === todayStr;
        return (createdToday || reviewedToday) && c.due > now;
      }).length;
      if (learnedTodayCount > 0) {
        sleepConsolidationHint = `今日巩固了 ${learnedTodayCount} 个词条，跨夜睡眠巩固后明晨复习效率最高（研究显示可减少约一半重学次数）。`;
      }
    }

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
      mode: this.reviewMode, revealed: Boolean(this.revealed),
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
          soundCard: card.soundCard || undefined,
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
        searchableDetails: [
          ...(card.countability || []),
          ...(card.derivatives || []),
          ...(card.phrases || []),
          ...(card.soundCard?.causes || []),
          ...(card.soundCard?.misheard ? [card.soundCard.misheard] : []),
        ],
        audioClip: card.audioClip || undefined,
        soundCard: card.soundCard || undefined,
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
      dictionaryKey: `${(this.plugin.settings.dictionaryPacks || []).join(',')}||${(this.plugin.settings.customDictionaryPacks || []).map(p => `${p?.id || ''}:${p?.count || 0}:${p?.label || ''}`).join(',')}||${[...(this.plugin.dictionaries?.downloading || [])].sort().join(',')}`,
      cet6IndexAvailable: this.app.vault.getAbstractFileByPath(this.plugin.settings.lastCet6Index) instanceof TFile,
      lastExamAvailable: this.app.vault.getAbstractFileByPath(this.plugin.settings.lastExamNote) instanceof TFile,
      examsAvailable: this.app.vault.getAbstractFileByPath(CET6_EXAM_BANK) instanceof TFile,
      notesKey: `${this.plugin.studyFiles().map(file => file.path).join('|')}||${this.groups.map(group => group.notePath).join('|')}||${this.plugin.noteUndo?.length || 0}`,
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
    const draftFields = d => ({
      term: d.word, translation: d.meaningZh, pronunciation: d.phonetic,
      partOfSpeech: d.partOfSpeech, context: d.sourceSentence,
    });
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
        onEditItem: async (id, draft, opened) => {
          const before = opened || draft;
          const source = !opened || draft.sourceNotePath !== before.sourceNotePath
            ? this.validateSource(draft.sourceNotePath) : undefined;
          const original = opened ? { ...draftFields(before), source: before.sourceNotePath } : null;
          const normalized = vocabularyDraft(draft);
          const changes = {};
          const submitted = draftFields(draft);
          for (const key of Object.keys(submitted)) {
            if (!original || submitted[key] !== original[key]) changes[key] = normalized[key];
          }
          await this.plugin.editCard(id, changes, source, original);
        },
        onEditItemDetails: (id, draft, opened, onSaved) => safeUi(() => {
          const card = this.cardById(id);
          const initial = { ...card };
          const original = { ...card };
          const before = draftFields(opened);
          // 未改字段使用当前值。已改字段保留打开简易编辑时的基准，交给 editCard 做冲突检查。
          for (const [key, value] of Object.entries(draftFields(draft))) {
            if (value === before[key]) continue;
            initial[key] = value;
            original[key] = before[key];
          }
          this.plugin.editEntry(initial, async entry => {
            await this.plugin.editCard(id, entry, undefined, original);
            onSaved();
          });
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
        exportOwner: this.plugin.lifecycle ?? this.plugin,
        onExportDocument: (format, signal) => safeUi(async () => {
          const lifecycle = this.plugin.lifecycle;
          const res = await exportStudyDocument(this.plugin, { scope: 'vocabulary', format, signal });
          if (lifecycle?.signal.aborted) return;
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
          const modeBtn = this.handle?.element
            .querySelector('[data-tab-panel="review"] .ciyu-review-mode-seg .ciyu-apple-seg-btn[aria-selected="true"], [data-tab-panel="review"] .ciyu-mode-btn[aria-pressed="true"]');
          if (isDomElement(modeBtn)) modeBtn.focus();
        },
        onReveal: () => {
          this.revealed = true;
          this.refresh();
          // Focus the group, not its first rating. Space retains the 220 ms guard.
          const ratings = this.handle?.element.querySelector('[data-tab-panel="review"] .ciyu-rating-grid');
          if (isDomElement(ratings)) ratings.focus();
        },
        onRate: (id, grade) => safeUi(async () => {
          const card = this.reviewCard;
          if (card?.id !== id || !this.revealed || this.ratingPending) return;
          const sessionGen = this.reviewSessionGen || 0;
          const opToken = (this._activeRatingToken = (this._activeRatingToken || 0) + 1);
          const wasRelearn = Boolean(this.reviewCardIsRelearn);
          const prevMetrics = cardMemoryMetrics(card, Date.now());
          const prevSchedule = {
            step: card.step,
            due: card.due,
            hasFsrs: Object.prototype.hasOwnProperty.call(card, 'fsrs') && card.fsrs !== undefined,
            fsrs: card.fsrs !== undefined ? structuredClone(card.fsrs) : undefined,
            reviews: structuredClone(card.reviews || []),
          };
          const prevRatings = [...this.ratings];
          const prevRelearnQueue = structuredClone(this.relearnQueue || []);
          const prevEffortFeedback = this.effortFeedback || '';
          this.ratingPending = true;
          try {
            const updated = await this.plugin.rateCard(id, card.due, grade, { allowRelearn: wasRelearn });
            if ((this.reviewSessionGen || 0) !== sessionGen || this.tab !== 'review' || !this.handle) {
              return;
            }
            const appliedReviews = Array.isArray(updated?.reviews) ? updated.reviews : [];
            this.lastReviewUndo = {
              cardId: id,
              term: card.term,
              sessionGen,
              prevSchedule,
              appliedEvent: {
                due: updated?.due,
                reviewsLen: appliedReviews.length,
                lastReview: appliedReviews.length ? structuredClone(appliedReviews[appliedReviews.length - 1]) : null,
              },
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
            if (this._activeRatingToken === opToken) {
              this.ratingPending = false;
            }
          }
        }),
        onUndoLastRating: () => safeUi(async () => {
          const snap = this.lastReviewUndo;
          if (!snap || this.ratingPending) return;
          const sessionGen = this.reviewSessionGen || 0;
          if (snap.sessionGen !== undefined && snap.sessionGen !== sessionGen) {
            this.lastReviewUndo = null;
            return;
          }
          const opToken = (this._activeRatingToken = (this._activeRatingToken || 0) + 1);
          this.ratingPending = true;
          try {
            let outcome = 'reverted';
            await this.plugin.commit(draft => {
              const idx = draft.cards.findIndex(c => c.id === snap.cardId);
              if (idx < 0) {
                outcome = 'deleted';
                return;
              }
              const curCard = draft.cards[idx];
              const curReviews = Array.isArray(curCard.reviews) ? curCard.reviews : [];
              const curLast = curReviews.length ? curReviews[curReviews.length - 1] : null;
              const applied = snap.appliedEvent;
              if (
                applied
                && (
                  curCard.due !== applied.due
                  || curReviews.length !== applied.reviewsLen
                  || (applied.lastReview && (!curLast || curLast.at !== applied.lastReview.at || curLast.grade !== applied.lastReview.grade))
                )
              ) {
                outcome = 'superseded';
                return;
              }
              const restored = {
                ...curCard,
                step: snap.prevSchedule.step,
                due: snap.prevSchedule.due,
                reviews: structuredClone(snap.prevSchedule.reviews),
              };
              if (snap.prevSchedule.hasFsrs) {
                restored.fsrs = structuredClone(snap.prevSchedule.fsrs);
              } else {
                delete restored.fsrs;
              }
              draft.cards[idx] = restored;
            });
            if ((this.reviewSessionGen || 0) !== sessionGen || this.tab !== 'review' || !this.handle) {
              return;
            }
            this.lastReviewUndo = null;
            if (outcome === 'deleted') {
              this.refresh();
              new Notice(`「${snap.term}」已被删除，已取消撤销评分以避免复活已删除词条。`);
              return;
            }
            if (outcome === 'superseded') {
              this.refresh();
              new Notice(`「${snap.term}」已有更新的复习评分记录，已取消撤销以避免覆盖新进度。`);
              return;
            }
            this.ratings = [...snap.ratings];
            this.relearnQueue = structuredClone(snap.relearnQueue || []);
            this.effortFeedback = snap.effortFeedback || '';
            this.reviewCard = this.plugin.cards.find(c => c.id === snap.cardId) || null;
            this.revealed = true;
            this.refresh();
            new Notice(`已撤销「${snap.term}」的上次评分`);
          } finally {
            if (this._activeRatingToken === opToken) {
              this.ratingPending = false;
            }
          }
        }),
        onEditCard: id => safeUi(() => {
          const card = this.cardById(id);
          this.plugin.editEntry(card, entry => this.plugin.editCard(id, entry, undefined, card));
        }),
        onSpeak: term => safeUi(() => this.plugin.speak(term)),
        onPlayAudioClip: (clip, rate) => safeUi(() => this.plugin.cet6Controller?.playAudioSlice?.(clip, rate)),
        onOpenSourceNote: openSource,
      onMarkWordWiseKnown: term => safeUi(() => this.plugin.markWordWiseKnown(term)),
        onRestartPractice: () => {
          this.reviewSessionGen = (this.reviewSessionGen || 0) + 1;
          this.ratingPending = false;
          this.ratings = [];
          this.relearnQueue = [];
          this.effortFeedback = '';
          this.reviewCard = null;
          this.revealed = false;
          this.lastReviewUndo = null;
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
        exportOwner: this.plugin.lifecycle ?? this.plugin,
        onExportDocument: (format, signal) => safeUi(async () => {
          const lifecycle = this.plugin.lifecycle;
          const res = await exportStudyDocument(this.plugin, { scope: 'archive', format, signal });
          if (lifecycle?.signal.aborted) return;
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
