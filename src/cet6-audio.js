/**
 * 词屿四六级听力音频引擎（离线 MP3 路径/下载/卸载、播放器与进度控制、跟读停顿、声学波形句级对齐、原声例句切片、整卷模考音频同步）
 * 由 scripts/build.cjs 紧随 cet6-catalog.js 拼接加载，并通过 installCet6AudioMethods(Cet6StudyController) 挂载到原型。
 */

const CET6_AUDIO_METHODS = {
  /** @this {Cet6StudyController} */
  audioCanonicalId(paper) {
    if (!paper) return '';
    const shared = sharedListeningSourceId(paper);
    return shared || paper.id;
  },

  /** @this {Cet6StudyController} */
  audioPathFor(paper) {
    const folder = this.paths(examLevelOf(paper)).audioFolder;
    const direct = `${folder}/${paper.id}.mp3`;
    if (this.plugin.app.vault.getAbstractFileByPath(direct)) return direct;
    const canonical = this.audioCanonicalId(paper);
    if (canonical && canonical !== paper.id) {
      return `${folder}/${canonical}.mp3`;
    }
    return direct;
  },

  /** @this {Cet6StudyController} */
  hasOfflineAudio(paper) {
    return Boolean(this.plugin.app.vault.getAbstractFileByPath(this.audioPathFor(paper)));
  },

  /** @this {Cet6StudyController} */
  uniqueAudioPapers(level = this.examLevel) {
    // 第 3 套与第 1 套共享同一份官方听力音频；cet4-202606-2 官方题源暂无 MP3
    return this.activeCatalog(level).filter(p => p.set !== 3 && p.id !== 'cet4-202606-2');
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
  activeListeningGroup(paperId = this.activePaperId) {
    const doc = this.docCache.get(paperId);
    if (!doc?.listening?.groups?.length) return null;
    const inSec = doc.listening.groups.filter(g => g.section === this.listeningSection);
    return inSec.find(g => g.id === this.listeningGroupId) || inSec[0] || doc.listening.groups[0];
  },

  /** @this {Cet6StudyController} */
  activeClipRange(paperId = this.activePaperId) {
    if (this.fullListeningExamMode || this.subView === 'paper') return null;
    if (this.clipMode !== 'group') return null;
    const grp = this.activeListeningGroup(paperId);
    if (grp && typeof grp.startSec === 'number' && typeof grp.endSec === 'number' && grp.endSec > grp.startSec) {
      return { id: grp.id, startSec: grp.startSec, endSec: grp.endSec };
    }
    return null;
  },

  /** @this {Cet6StudyController} */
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
        try { audio.currentTime = targetSec; } catch { /* ignore seek before media is ready */ }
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
        ciyuDiagLog(`audio:safePlay:${paper?.id || 'unknown'}`, err);
        this.audioPlaying = false;
        this.audioError = msg || '音频播放未能启动，请重试。';
        this.notify();
      });
    }
  },

  /** @this {Cet6StudyController} */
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
        try { audio.currentTime = targetSec; } catch { /* ignore seek before media is ready */ }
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
  },

  /** @this {Cet6StudyController} */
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
        try { audio.currentTime = target; } catch { /* ignore seek before media is ready */ }
        this.audioCurrentTime = target;
      } else {
        const clip = this.activeClipRange(paper.id);
        if (clip && (audio.currentTime < clip.startSec - 0.5 || audio.currentTime >= clip.endSec)) {
          this._seekGraceUntil = Date.now() + 1000;
          try { audio.currentTime = clip.startSec; } catch { /* ignore seek before media is ready */ }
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
        if (
          this.loopSentence
          && (!this.loopSentence.paperId || this.loopSentence.paperId === this.activePaperId)
          && (!this.loopSentence.groupId || this.loopSentence.groupId === this.listeningGroupId)
          && audio.currentTime >= this.loopSentence.endSec
        ) {
          this._seekGraceUntil = Date.now() + 350;
          try { audio.currentTime = this.loopSentence.startSec; } catch { /* ignore loop seek error */ }
          this.audioCurrentTime = this.loopSentence.startSec;
          this._lastTimeNotify = this.loopSentence.startSec;
          return;
        }
        if (this.loopSegmentId) {
          const currentDoc = this.docCache.get(this.activePaperId);
          const seg = currentDoc?._segmentById && currentDoc._segmentById.size > 0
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
          try { audio.currentTime = clip.startSec; } catch { /* ignore reset seek error */ }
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
  },

  /** @this {Cet6StudyController} */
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
        try { URL.revokeObjectURL(prevUrl); } catch { /* ignore revokeObjectURL cleanup error */ }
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
          try { URL.revokeObjectURL(oldestUrl); } catch { /* ignore revokeObjectURL cleanup error */ }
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
    } catch (err) {
      ciyuDiagLog(`audio:fallbackBlob:${paper.id}`, err);
      if (this.activePaperId === paper.id) {
        this.audioError = '在线听力音频加载失败（如开启了代理/VPN，请将 eol.nju.edu.cn 设为直连后重试，或下载离线音频播放）。';
        this.notify();
      }
    } finally {
      this._audioBlobFetching.delete(paper.id);
    }
  },

  /** @this {Cet6StudyController} */
  startHighlightRaf() {
    if (this._rafHighlightId != null) return;
    if (typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      this._rafHighlightId = null;
      if (!this.audio || this.audio.paused || !this.audioPlaying || !this.followHighlight) return;
      const t = this.audio.currentTime;
      if (Number.isFinite(t)) {
        if (
          this.loopSentence
          && (!this.loopSentence.paperId || this.loopSentence.paperId === this.activePaperId)
          && (!this.loopSentence.groupId || this.loopSentence.groupId === this.listeningGroupId)
          && t >= this.loopSentence.endSec
        ) {
          this._seekGraceUntil = Date.now() + 350;
          try { this.audio.currentTime = this.loopSentence.startSec; } catch { /* ignore loop seek error */ }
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
  },

  /** @this {Cet6StudyController} */
  stopHighlightRaf() {
    if (this._rafHighlightId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafHighlightId);
    }
    this._rafHighlightId = null;
  },

  /** @this {Cet6StudyController} */
  async alignPaperAudioWaveform(paper, doc) {
    if (!paper?.id || !doc?.listening?.groups?.length) return;
    const segGroups = doc.listening.groups.filter(g => Array.isArray(g.segments) && g.segments.length > 0);
    if (!segGroups.length) return;
    const isSentenceTimed = () =>
      doc.listening.timestampLevel === 'sentence' ||
      segGroups.every(g => g._whisperAligned || g.timestampLevel === 'sentence');
    // P2-11: 优先等待已内置句级时间轴，已具备精确时间轴的套卷直接标为 aligned，绝不触发整卷 decodeAudioData 内存峰值
    if (!isSentenceTimed() && typeof ensureCetTimingsLoaded === 'function') {
      try { await ensureCetTimingsLoaded(this.plugin); } catch { /* ignore timings load error */ }
      if (this.activePaperId !== paper.id || this.destroyed) return;
    }
    if (isSentenceTimed()) {
      this.audioAlignmentState.set(paper.id, 'aligned');
      this.notify();
      return;
    }
    const curState = this.audioAlignmentState.get(paper.id);
    if (curState === 'aligning' || curState === 'aligned') return;
    // 严格限制同时解码数量为 1，防止连续切卷叠加多个 150–300MB PCM 解码缓冲
    if (this._activeDecodePaperId && this._activeDecodePaperId !== paper.id) {
      this.audioAlignmentState.set(paper.id, 'fallback');
      return;
    }

    const AudioCtx = typeof AudioContext !== 'undefined'
      ? AudioContext
      : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null);
    if (!AudioCtx) {
      this.audioAlignmentState.set(paper.id, 'fallback');
      return;
    }

    const alignGen = (this._alignGen = (this._alignGen || 0) + 1);
    this._activeDecodePaperId = paper.id;
    this.audioAlignmentState.set(paper.id, 'aligning');
    this.notify();

    let ctx = null;
    /** @type {ArrayBuffer | null} */
    let arrayBuffer = null;
    /** @type {AudioBuffer | null} */
    let audioBuf = null;
    /** @type {Float32Array | null} */
    let samples = null;
    try {
      const offlineFile = this.plugin.app.vault.getAbstractFileByPath(this.audioPathFor(paper));
      if (offlineFile instanceof TFile && this.plugin.app.vault.readBinary) {
        arrayBuffer = await this.plugin.app.vault.readBinary(offlineFile);
      } else if (doc.audioUrl && typeof requestUrl === 'function') {
        const res = await requestUrl({ url: doc.audioUrl, method: 'GET' });
        if (res?.arrayBuffer) arrayBuffer = res.arrayBuffer;
      }
      if (this.destroyed || this._alignGen !== alignGen || this.activePaperId !== paper.id) {
        return;
      }
      const maxDecodeBytes = (typeof detectPlatform === 'function' && detectPlatform().isMobile)
        ? 12 * 1024 * 1024
        : 40 * 1024 * 1024;
      if (!arrayBuffer || arrayBuffer.byteLength < 4096 || arrayBuffer.byteLength > maxDecodeBytes) {
        this.audioAlignmentState.set(paper.id, 'fallback');
        this.notify();
        return;
      }

      ctx = new AudioCtx();
      audioBuf = await ctx.decodeAudioData(arrayBuffer.slice(0));
      arrayBuffer = null;
      if (this.destroyed || this._alignGen !== alignGen || this.activePaperId !== paper.id) {
        return;
      }
      samples = audioBuf.getChannelData(0);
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
    } catch (err) {
      ciyuDiagLog(`audio:waveformAlign:${paper.id}`, err);
      if (!this.destroyed && this._alignGen === alignGen && this.activePaperId === paper.id) {
        this.audioAlignmentState.set(paper.id, 'fallback');
      }
    } finally {
      samples = null;
      audioBuf = null;
      arrayBuffer = null;
      if (this._activeDecodePaperId === paper.id) {
        this._activeDecodePaperId = null;
      }
      try { await ctx?.close?.(); } catch { /* ignore AudioContext close cleanup error */ }
    }
    if (!this.destroyed && this._alignGen === alignGen && this.activePaperId === paper.id) {
      this.notify();
    }
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
  triggerShadowingPause(sent, audio) {
    this.clearShadowingPause(false);
    this._lastShadowedSentenceId = sent.id;
    const sentDur = Math.max(0.8, (sent.endSec || 0) - (sent.startSec || 0));
    const ratio = Number(this.shadowingGapRatio) || 1.2;
    const gapMs = Math.max(1200, Math.min(12000, Math.round(sentDur * ratio * 1000)));
    this._shadowingAutoPaused = true;
    this.shadowingPauseUntil = Date.now() + gapMs;
    try { audio.pause(); } catch { /* ignore pause error on media element */ }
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
      try { audio.currentTime = Math.min(audio.duration || Infinity, (sent.endSec || audio.currentTime) + 0.04); } catch { /* ignore shadowing resume seek error */ }
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') p.catch(err => ciyuDiagLog('audio:shadowingResume', err));
      this.notify();
    }, gapMs);
  },

  /** @this {Cet6StudyController} */
  skipShadowingPause() {
    if (!this._shadowingAutoPaused) return;
    const audio = this.audio;
    this.clearShadowingPause(false);
    if (audio) {
      this._seekGraceUntil = Date.now() + 300;
      try { audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 0.12); } catch { /* ignore shadowing skip seek error */ }
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') p.catch(err => ciyuDiagLog('audio:shadowingSkipResume', err));
    }
    this.notify();
  },

  /** @this {Cet6StudyController} */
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
      } catch { /* ignore media element teardown error */ }
    }
    if (wasPlaying && !this.plugin.lifecycle?.signal.aborted) {
      this.plugin.refresh(['review', 'vocabulary', 'lookup']);
    }
  },

  /** @this {Cet6StudyController} */
  async playAudioSlice(clip, rateOrOptions) {
    const normalized = normalizeAudioClip(clip);
    if (!normalized || typeof Audio === 'undefined') return;
    const rawRate = typeof rateOrOptions === 'number'
      ? rateOrOptions
      : (rateOrOptions && typeof rateOrOptions === 'object' ? Number(rateOrOptions.rate) : 1);
    const rate = Number.isFinite(rawRate) ? Math.max(0.5, Math.min(2, rawRate)) : 1;
    const key = `${normalized.paperId}:${normalized.startSec}:${normalized.endSec}`;
    if (this.playingAudioClipKey === key && this._sliceAudio && !this._sliceAudio.paused) {
      if (Math.abs((this._sliceAudio.playbackRate || 1) - rate) > 0.01) {
        try { this._sliceAudio.playbackRate = rate; } catch {}
        return;
      }
      this.stopAudioSlice();
      return;
    }
    // 停止 TTS 与主听力播放器，避免音频叠音冲突
    this.plugin.stopSpeech?.();
    if (this.audio && !this.audio.paused) {
      try { this.audio.pause(); } catch { /* ignore main audio pause error */ }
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
        const doc = this.docCache.get(paper.id) || await this.ensurePaperLoaded(paper.id).catch(err => {
          ciyuDiagLog(`audio:sliceLoadPaper:${paper.id}`, err);
          return null;
        });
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
    try { audio.playbackRate = rate; } catch {}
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
      try { audio.currentTime = startAt; } catch { /* ignore slice seek before media is ready */ }
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch(err => {
          ciyuDiagLog(`audio:slicePlay:${normalized.paperId}`, err);
          finish();
        });
      }
    };
    if (audio.readyState >= 1) {
      beginPlay();
    } else {
      audio.addEventListener('loadedmetadata', beginPlay, { once: true });
      try { audio.load(); } catch { /* ignore redundant media load error */ }
    }
  },

  /** @this {Cet6StudyController} */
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
    } catch { /* ignore media element teardown error */ }
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
          try { audio.currentTime = clamped; } catch { /* ignore seek error on media element */ }
        }
      } else {
        this._pendingSeekTarget = clamped;
        try { if (audio.networkState === 0) audio.load(); } catch { /* ignore media load trigger error */ }
      }
    }
    this.notify();
  },

  /** @this {Cet6StudyController} */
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
  },

  /**
   * @this {Cet6StudyController}
   * @param {string} [paperId]
   * @param {{ resetAnswers?: boolean }} [options]
   */
  async startFullListeningExam(paperId = this.activePaperId, options = {}) {
    const targetId = paperId || this.activePaperId || '202606-1';
    const resetAnswers = Boolean(options?.resetAnswers);
    this.activePaperId = targetId;
    this._localActivePaperTouched = true;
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
      for (let n = 1; n <= 25; n++) this.setUserAnswer(targetId, n);
      this.markExamProgressTouched(targetId);
      this.saveExamProgressDebounced();
    }

    const paper = findExamPaper(targetId);
    if (paper && doc) {
      this.prepareAudioForPaper(paper, doc);
    }
    if (this.audio) {
      try { this.audio.playbackRate = 1; } catch { /* ignore playbackRate assignment error */ }
    }
    this.audioCurrentTime = 0;
    this._lastTimeNotify = 0;
    this.syncFullExamGroupToTime(0);
    this.safePlayAudio(0);
    this.notify();
  },

  /**
   * @this {Cet6StudyController}
   * @param {{ reviewGroupId?: string | null }} [options]
   */
  exitFullListeningExam(options = {}) {
    const reviewGroupId = options?.reviewGroupId || null;
    const snap = this._preFullExamSnapshot;
    this.fullListeningExamMode = false;
    this.fullListeningExamFinished = false;
    this.fullListeningActiveGroupId = null;
    this._preFullExamSnapshot = null;
    this._audioPlaySeq++;
    try { this.audio?.pause(); } catch { /* ignore pause cleanup error */ }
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
        try { this.audio.playbackRate = this.audioRate; } catch { /* ignore playbackRate assignment error */ }
      }
      this.syncAudioToActiveGroup(false);
    } else if (snap) {
      this.clipMode = snap.clipMode || 'group';
      this.transcriptMode = snap.transcriptMode || 'blind';
      this.audioRate = snap.audioRate || 1;
      this.shadowingGapRatio = snap.shadowingGapRatio || 0;
      if (this.audio) {
        try { this.audio.playbackRate = this.audioRate; } catch { /* ignore playbackRate assignment error */ }
      }
    }
    this.notify();
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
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
  },

  /** @this {Cet6StudyController} */
  async removeAudioOffline(paperId, options = {}) {
    const paper = findExamPaper(paperId);
    if (!paper || this.audioDownloading || this.audioBatchBusy) return;
    const targetPath = this.audioPathFor(paper);
    const file = this.plugin.app.vault.getAbstractFileByPath(targetPath);
    if (!file) {
      new Notice('当前套卷没有已下载的离线音频。');
      return;
    }
    const level = examLevelOf(paper);
    const otherSharers = this.activeCatalog(level).filter(other =>
      other.id !== paper.id
      && this.audioPathFor(other) === targetPath
      && this.savedFiles?.has?.(other.id)
    );
    if (otherSharers.length > 0 && !options?.forceShared) {
      new Notice(`该离线音频与「${otherSharers.map(p => p.title).join('、')}」共用，已保留本地文件以免影响其他套卷。`);
      return;
    }
    try {
      if (typeof this.plugin.app.vault.trash === 'function') {
        await this.plugin.app.vault.trash(file, true);
      } else if (typeof this.plugin.app.vault.delete === 'function') {
        await this.plugin.app.vault.delete(file, true);
      } else if (this.plugin.app.vault.adapter?.remove) {
        await this.plugin.app.vault.adapter.remove(targetPath);
      }
      const doc = this.docCache.get(paper.id);
      if (doc && this.activePaperId === paper.id) {
        this.prepareAudioForPaper(paper, doc);
      }
      new Notice(`已卸载「${paper.title}」离线音频（已优先移入回收站），已自动切换为在线播放。`);
    } catch (err) {
      reportError(err);
    } finally {
      this.notify();
    }
  },

  /** @this {Cet6StudyController} */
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
        } catch (err) {
          ciyuDiagLog(`audio:batchDownload:${paper.id}`, err);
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
  },

  /** @this {Cet6StudyController} */
  async batchUninstallListeningAudio(level = this.examLevel) {
    const targetLevel = level === 'cet4' ? 'cet4' : 'cet6';
    const otherLevel = targetLevel === 'cet4' ? 'cet6' : 'cet4';
    const label = examLevelLabel(targetLevel);
    if (this.audioBatchBusy || this.audioDownloading) {
      new Notice('正在处理听力音频，请稍候…');
      return;
    }
    const p = this.paths(targetLevel);
    const { vault } = this.plugin.app;
    const otherPaths = new Set();
    const otherP = this.paths(otherLevel);
    for (const op of this.activeCatalog(otherLevel)) {
      otherPaths.add(this.audioPathFor(op));
      otherPaths.add(`${otherP.audioFolder}/${op.id}.mp3`);
    }

    // 仅枚举当前级别官方目录表关联的音频路径，绝不扫文件夹误删用户个人 MP3 或其他级别音频
    const filesToDelete = new Map();
    for (const paper of this.activeCatalog(targetLevel)) {
      for (const candidate of [this.audioPathFor(paper), `${p.audioFolder}/${paper.id}.mp3`]) {
        if (!candidate || otherPaths.has(candidate)) continue;
        const f = vault.getAbstractFileByPath(candidate);
        if (f && !(f instanceof TFolder)) filesToDelete.set(f.path || candidate, f);
      }
    }

    if (filesToDelete.size === 0) {
      new Notice(`当前没有已下载的${label}官方离线听力音频。`);
      return;
    }

    this.audioBatchBusy = 'uninstalling';
    this.audioBatchProgressText = `正在卸载${label}官方离线听力（共 ${filesToDelete.size} 个文件）…`;
    this.notify();

    let removed = 0;
    try {
      for (const [filePath, file] of filesToDelete.entries()) {
        try {
          if (typeof vault.trash === 'function') {
            await vault.trash(file, true);
          } else if (typeof vault.delete === 'function') {
            await vault.delete(file, true);
          } else if (vault.adapter?.remove) {
            await vault.adapter.remove(filePath);
          }
          removed++;
        } catch (err) {
          ciyuDiagLog(`audio:batchUninstall:${filePath}`, err);
        }
      }
      const activePaper = findExamPaper(this.activePaperId);
      if (activePaper && examLevelOf(activePaper) === targetLevel) {
        const activeDoc = this.docCache.get(activePaper.id);
        if (activeDoc) this.prepareAudioForPaper(activePaper, activeDoc);
      }
      new Notice(`已卸载${label}官方离线听力音频（共 ${removed} 个文件，已优先移入回收站）；在线播放与内置双语原文不受影响。`);
    } catch (err) {
      reportError(err);
    } finally {
      this.audioBatchBusy = null;
      this.audioBatchProgressText = '';
      this.notify();
    }
  },
};

/**
 * 将全部听力音频引擎方法直接挂载到 Cet6StudyController.prototype（运行时零间接调用开销）。
 * @param {typeof Cet6StudyController} ControllerClass
 */
function installCet6AudioMethods(ControllerClass) {
  Object.assign(ControllerClass.prototype, CET6_AUDIO_METHODS);
}
installCet6AudioMethods(Cet6StudyController);
