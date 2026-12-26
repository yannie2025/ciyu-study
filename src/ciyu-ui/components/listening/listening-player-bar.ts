import { el } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import { formatTime, RATES, type computeClipWindow } from './listening-helpers';
import type {
  ListeningIntensiveCallbacks,
  ListeningIntensiveProps,
  ListeningQuestionGroup,
  ShadowingGapRatio,
} from '../../types';

export interface ListeningPlayerBarContext {
  root: HTMLElement;
  getProps: () => ListeningIntensiveProps;
  callbacks: ListeningIntensiveCallbacks;
  activeGroup: ListeningQuestionGroup | undefined;
  clip: ReturnType<typeof computeClipWindow>;
  tsLevel: string;
  hasAnyTimestamp: boolean;
  getShowAudioHelp: () => boolean;
  setShowAudioHelp: (show: boolean) => void;
  getKeywordHighlightOn: () => boolean;
  setKeywordHighlightOn: (on: boolean) => void;
  getContentClozeOn: () => boolean;
  setContentClozeOn: (on: boolean) => void;
  clearRevealedClozeKeys: () => void;
  getTrainingDrawerOpen: () => boolean;
  setTrainingDrawerOpen: (open: boolean) => void;
  getPreReadRemainingSec: () => number;
  startPreReadCountdown: (seconds: number, groupId: string) => void;
  stopPreReadCountdown: (shouldRender?: boolean) => void;
  bindPreReadTimerEl: (timerEl: HTMLElement | null) => void;
  bindPlayerRefs: (refs: {
    playBtn: HTMLButtonElement;
    bar: HTMLElement;
    fill: HTMLElement;
    thumb: HTMLElement;
    curTime: HTMLElement;
    durTime: HTMLElement;
  }) => void;
  applyScrubVisual: (relSec: number, durSec: number) => void;
  attachInteractiveScrubber: (bar: HTMLElement) => void;
  syncScrubGlide: (relSec: number, durSec: number) => void;
  attachCompactOnScroll: (barEl: HTMLElement | null) => void;
  trackStickyAudioBarHeight: (barEl: HTMLElement | null) => void;
  requestRender: () => void;
}

/** 3. 在线/离线音频播放器（支持题组精准片段截取 + 60fps 丝滑拖动进度条 + 预读/跟读留白提示条） */
export function renderListeningPlayerSection(ctx: ListeningPlayerBarContext): void {
  const {
    root,
    getProps,
    callbacks,
    activeGroup,
    clip,
    tsLevel,
    hasAnyTimestamp,
    getShowAudioHelp,
    setShowAudioHelp,
    getKeywordHighlightOn,
    setKeywordHighlightOn,
    getContentClozeOn,
    setContentClozeOn,
    clearRevealedClozeKeys,
    getTrainingDrawerOpen,
    setTrainingDrawerOpen,
    getPreReadRemainingSec,
    startPreReadCountdown,
    stopPreReadCountdown,
    bindPreReadTimerEl,
    bindPlayerRefs,
    applyScrubVisual,
    attachInteractiveScrubber,
    syncScrubGlide,
    attachCompactOnScroll,
    trackStickyAudioBarHeight,
    requestRender,
  } = ctx;

  const props = getProps();
  const showAudioHelp = getShowAudioHelp();
  const preReadRemainingSec = getPreReadRemainingSec();

  const renderAudioHelpCard = (dismissible = true): HTMLElement => {
    const card = el('div', 'ciyu-audio-help-card');
    card.setAttribute('role', dismissible ? 'note' : 'alert');
    const head = el('div', 'ciyu-audio-help-head');
    head.appendChild(
      el('strong', undefined, dismissible ? '音频加载不出？常见原因与解决' : '在线听力音频暂未加载 · 常见原因与解决')
    );
    if (dismissible) {
      const closeBtn = el('button', 'ciyu-mini-btn', '收起');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => {
        setShowAudioHelp(false);
        requestRender();
      });
      head.appendChild(closeBtn);
    }
    const list = el('ul', 'ciyu-audio-help-list');
    list.append(
      el('li', undefined, '若开启了代理 / VPN，请暂时关闭或将音频源域名（eol.nju.edu.cn）设为「直连（DIRECT）」，避免连接被服务器拦截导致在线播放或离线下载失败。'),
      el('li', undefined, '直连下点一次「下载离线音频」保存到本地库后，以后再开代理或断网均可永久离线秒播。')
    );
    const bar = el('div', 'ciyu-toolbar-actions');
    if (callbacks.onRetryLoadAudio) {
      const retryNow = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '重试加载音频');
      retryNow.type = 'button';
      retryNow.addEventListener('click', () => callbacks.onRetryLoadAudio?.());
      bar.appendChild(retryNow);
    }
    if (callbacks.onDownloadAudioOffline && props.audioDownloadStatus !== 'saved') {
      const dlNow = el(
        'button',
        'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
        props.audioDownloadStatus === 'downloading'
          ? `下载中 ${props.audioDownloadPercent ?? 0}%`
          : '下载离线音频'
      );
      dlNow.type = 'button';
      dlNow.disabled = props.audioDownloadStatus === 'downloading';
      dlNow.addEventListener('click', () => callbacks.onDownloadAudioOffline?.(getProps().paperId));
      bar.appendChild(dlNow);
    }
    if (props.sourceAudioUrl && callbacks.onOpenSourceAudioLink) {
      const extNow = el('button', 'ciyu-mini-btn', '外部播放音频');
      extNow.type = 'button';
      extNow.addEventListener('click', () => {
        const url = getProps().sourceAudioUrl;
        if (url) callbacks.onOpenSourceAudioLink?.(url);
      });
      bar.appendChild(extNow);
    }
    card.append(head, list);
    if (bar.childElementCount > 0) card.appendChild(bar);
    return card;
  };

  const createAudioHelpTrigger = (): HTMLButtonElement => {
    const btn = el(
      'button',
      showAudioHelp ? 'ciyu-audio-help-btn ciyu-audio-help-btn--active' : 'ciyu-audio-help-btn',
      '?'
    );
    btn.type = 'button';
    btn.setAttribute('aria-expanded', String(showAudioHelp));
    btn.setAttribute('aria-label', '音频无法加载排查说明');
    btn.title = '音频加载不出？点此查看代理直连与离线下载说明';
    btn.addEventListener('click', () => {
      setShowAudioHelp(!getShowAudioHelp());
      requestRender();
    });
    return btn;
  };

  if (props.audioState === 'audio_error') {
    root.appendChild(renderAudioHelpCard(false));
    trackStickyAudioBarHeight(null);
    return;
  }

  if (props.audioState === 'no_audio') {
    const noBar = el('div', 'ciyu-banner');
    const main = el('div', 'ciyu-banner-main');
    main.append(
      createIcon('headphones', 'sm'),
      el('span', undefined, '当前套卷暂无在线音频流，仍可阅读原文自查或关联本地 MP3 音频。')
    );
    const attachBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '关联本地音频');
    attachBtn.type = 'button';
    attachBtn.addEventListener('click', () => callbacks.onAttachLocalAudio?.(getProps().paperId));
    noBar.append(main, attachBtn);
    root.appendChild(noBar);
    trackStickyAudioBarHeight(null);
    return;
  }

  const player = el('div', 'ciyu-glass ciyu-glass-refract ciyu-audio-bar');
  player.setAttribute('role', 'region');
  player.dataset.playing = String(Boolean(props.playing));

  const mainRow = el('div', 'ciyu-audio-main');
  const transport = el('div', 'ciyu-audio-transport');

  const prevBtn = el('button', 'ciyu-transport-step-btn');
  prevBtn.type = 'button';
  prevBtn.title = '后退 5 秒（快捷键 ←）';
  prevBtn.setAttribute('aria-label', '后退 5 秒');
  prevBtn.appendChild(createIcon('rewind-solid', 'md'));
  prevBtn.addEventListener('click', () => callbacks.onStepSkip?.(-5));

  const playBtn = el('button', 'ciyu-play-btn');
  playBtn.type = 'button';
  playBtn.title = props.playing ? '暂停（快捷键 Space）' : '播放（快捷键 Space）';
  playBtn.setAttribute('aria-label', props.playing ? '暂停' : '播放');
  playBtn.setAttribute('aria-pressed', String(props.playing));
  playBtn.appendChild(createIcon(props.playing ? 'pause-solid' : 'play-solid', 'md'));
  playBtn.addEventListener('click', () => callbacks.onTogglePlay?.());

  const nextBtn = el('button', 'ciyu-transport-step-btn');
  nextBtn.type = 'button';
  nextBtn.title = '前进 5 秒（快捷键 →）';
  nextBtn.setAttribute('aria-label', '前进 5 秒');
  nextBtn.appendChild(createIcon('fast-forward-solid', 'md'));
  nextBtn.addEventListener('click', () => callbacks.onStepSkip?.(5));

  transport.append(prevBtn, playBtn, nextBtn);

  const scrubWrap = el('div', 'ciyu-scrubber-wrap');
  const relSec = Math.max(0, Math.min(clip.duration, props.currentTimeSec - clip.startSec));

  const bar = el('div', 'ciyu-scrubber-bar');
  bar.setAttribute('role', 'slider');
  bar.setAttribute('aria-label', '听力精听进度条');
  bar.setAttribute('aria-orientation', 'horizontal');
  bar.tabIndex = 0;
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(Math.round(clip.duration)));
  bar.setAttribute('aria-valuenow', String(Math.round(relSec)));

  const track = el('div', 'ciyu-scrubber-track');
  const fill = el('div', 'ciyu-scrubber-fill');
  const thumb = el('div', 'ciyu-scrubber-thumb');
  track.appendChild(fill);

  // 声学切点刻度：利用已有段/题毫秒时间戳在轨道上标出对话轮次与设问起点（同时兼容整轨绝对秒数与题组相对秒数）
  if (activeGroup && clip.duration > 1) {
    const addedPct: number[] = [];
    const appendTick = (sec: number, label: string, isQuestion: boolean) => {
      let rel = sec - clip.startSec;
      let targetSeek = sec;
      if ((rel < 0 || rel > clip.duration) && clip.startSec > 0 && sec >= 0 && sec <= clip.duration) {
        rel = sec;
        targetSeek = clip.startSec + sec;
      }
      const pct = (rel / clip.duration) * 100;
      if (pct < 1.5 || pct > 98.5) return;
      if (addedPct.some((p) => Math.abs(p - pct) < 1.4)) return;
      addedPct.push(pct);
      const tick = el(
        'button',
        isQuestion ? 'ciyu-scrubber-tick ciyu-scrubber-tick--question' : 'ciyu-scrubber-tick'
      );
      tick.type = 'button';
      tick.style.left = `${pct.toFixed(2)}%`;
      tick.title = `${formatTime(Math.max(0, rel))} · ${label}`;
      tick.setAttribute('aria-label', `跳到 ${tick.title}`);
      tick.addEventListener('pointerdown', (e) => e.stopPropagation());
      tick.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onSeek?.(targetSeek);
      });
      track.appendChild(tick);
    };
    for (const seg of activeGroup.segments) {
      if (typeof seg.startSec === 'number') {
        appendTick(seg.startSec, seg.speaker || '段落起点', false);
      }
    }
    for (const sq of activeGroup.spokenQuestions ?? []) {
      if (typeof sq.startSec === 'number') {
        appendTick(sq.startSec, `第 ${sq.number} 题设问`, true);
      }
    }
  }

  bar.append(track, thumb);

  const curTimeSpan = el('span', undefined, formatTime(relSec));
  const durTimeSpan = el('span', undefined, formatTime(clip.duration));
  bindPlayerRefs({
    playBtn,
    bar,
    fill,
    thumb,
    curTime: curTimeSpan,
    durTime: durTimeSpan,
  });
  applyScrubVisual(relSec, clip.duration);
  attachInteractiveScrubber(bar);
  syncScrubGlide(relSec, clip.duration);

  const modeHint = clip.clipActive
    ? `仅播本段 · 原轨 ${formatTime(clip.startSec)}–${formatTime(clip.endSec)}`
    : tsLevel === 'sentence'
    ? '句级时间戳同步中'
    : clip.hasGroupClip
    ? '整轨播放模式'
    : props.audioDownloadStatus === 'saved'
    ? '离线音频就绪'
    : '在线音频流';

  const timeRow = el('div', 'ciyu-time-row');
  const modeHintWrap = el('span', 'ciyu-audio-status-hint');
  const eqBars = el('span', 'ciyu-eq-bars');
  eqBars.setAttribute('aria-hidden', 'true');
  eqBars.append(el('i'), el('i'), el('i'));
  modeHintWrap.append(eqBars, el('span', undefined, modeHint));
  timeRow.append(curTimeSpan, modeHintWrap, durTimeSpan);
  scrubWrap.append(bar, timeRow);
  mainRow.append(transport, scrubWrap);

  // Apple Podcasts 风格极简底排控制：倍速与片段/重播/循环统一流式排布，窄栏自然折为整齐两行
  const toolsRow = el('div', 'ciyu-audio-tools ciyu-apple-audio-tools ciyu-apple-audio-tools--flow');

  const rateMenuBtn = el('button', 'ciyu-apple-audio-pill ciyu-apple-rate-trigger');
  rateMenuBtn.type = 'button';
  rateMenuBtn.title = '切换播放倍速';
  rateMenuBtn.setAttribute('aria-haspopup', 'menu');
  rateMenuBtn.append(
    el('span', undefined, `${props.playbackRate}×`),
    createIcon('chevron-down', 'sm')
  );
  rateMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const curRate = getProps().playbackRate;
    const rateItems: AppleMenuItem[] = RATES.map((r) => ({
      label: `${r}× 倍速`,
      subtitle: r === 1 ? '原速播放' : r < 1 ? '慢速精听细节' : '快速泛听训练',
      checked: curRate === r,
      onSelect: () => callbacks.onChangeRate?.(r),
    }));
    toggleAppleMenu(rateMenuBtn, rateItems, { align: 'left', minWidth: 176 });
  });

  const segActions = el('div', 'ciyu-toolbar-actions ciyu-apple-audio-right ciyu-apple-audio-right--flow');
  segActions.appendChild(rateMenuBtn);
  if (clip.hasGroupClip && callbacks.onToggleClipMode) {
    const clipToggleBtn = el(
      'button',
      clip.clipActive ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active' : 'ciyu-apple-audio-pill',
      clip.clipActive ? '仅播本段' : '整轨播放'
    );
    clipToggleBtn.type = 'button';
    clipToggleBtn.title = clip.clipActive
      ? '当前仅播放本题组片段，点击切换回整套音频'
      : '点击仅截取播放当前题组片段';
    clipToggleBtn.addEventListener('click', () =>
      callbacks.onToggleClipMode?.(clip.clipActive ? 'full' : 'group')
    );
    segActions.appendChild(clipToggleBtn);
  }

  if (hasAnyTimestamp && activeGroup) {
    const currentSeg =
      activeGroup.segments.find((s) => s.id === props.activeSegmentId) ??
      activeGroup.segments[0];
    const loopTargetId = currentSeg?.id ?? activeGroup.id;

    const replayBtn = el('button', 'ciyu-apple-audio-pill');
    replayBtn.type = 'button';
    replayBtn.title = '按 R 键重听当前题组';
    replayBtn.append(
      createIcon('rotate-ccw', 'sm'),
      el('span', undefined, '重播')
    );
    replayBtn.addEventListener('click', () => {
      if (clip.hasGroupClip && callbacks.onPlayGroupClip) {
        callbacks.onPlayGroupClip(activeGroup.id);
      } else {
        callbacks.onReplaySegment?.(loopTargetId);
      }
    });

    const looping = props.loopSegmentId === loopTargetId;
    const loopBtn = el(
      'button',
      looping
        ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active'
        : 'ciyu-apple-audio-pill'
    );
    loopBtn.type = 'button';
    loopBtn.setAttribute('aria-pressed', String(looping));
    loopBtn.append(
      createIcon('repeat', 'sm'),
      el('span', undefined, looping ? '循环中' : '循环')
    );
    loopBtn.addEventListener('click', () =>
      callbacks.onToggleLoopSegment?.(loopTargetId)
    );
    segActions.append(replayBtn, loopBtn);
  }

  // Apple Podcasts 式「训练设置」收口胶囊：将 5 项低频偏好收进可展开配置卡，释放 ~100px 垂直空间
  const followOn = props.followHighlight !== false;
  const kwOn = getKeywordHighlightOn();
  const clozeOn = getContentClozeOn();
  const shadowRatio = props.shadowingGapRatio ?? 0;
  const drawerOpen = getTrainingDrawerOpen();
  const notBlind = props.transcriptMode !== 'blind';
  // 仅统计主动训练模式（实词挖空 / 跟读留白 / 考场预读），避免默认态出现「训练 · 2」任务焦虑
  let activePrefCount = 0;
  if (notBlind && clozeOn) activePrefCount += 1;
  if (callbacks.onChangeShadowingGap && shadowRatio > 0) activePrefCount += 1;
  if (preReadRemainingSec > 0) activePrefCount += 1;

  const trainingBtn = el(
    'button',
    drawerOpen || activePrefCount > 0
      ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active ciyu-training-drawer-trigger'
      : 'ciyu-apple-audio-pill ciyu-training-drawer-trigger'
  );
  trainingBtn.type = 'button';
  trainingBtn.setAttribute('aria-expanded', String(drawerOpen));
  trainingBtn.title = '精听训练设置（跟随高亮、耳机提前量、关键词轻亮、实词挖空、跟读留白、考场预读）';
  const trainingLabel = el('span', undefined, activePrefCount > 0 ? `训练 · ${activePrefCount}` : '训练设置');
  trainingLabel.dataset.ciyuTrainingLabel = '1';
  trainingBtn.append(
    createIcon('sparkles', 'sm'),
    trainingLabel,
    createIcon('chevron-down', 'sm')
  );
  trainingBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setTrainingDrawerOpen(!getTrainingDrawerOpen());
    requestRender();
  });
  segActions.appendChild(trainingBtn);

  if (props.audioDownloadStatus !== 'saved') {
    segActions.appendChild(createAudioHelpTrigger());
  }

  if (segActions.childElementCount > 0) {
    toolsRow.appendChild(segActions);
  }

  player.append(mainRow, toolsRow);

  // 可展开的精听训练配置抽屉卡（稳定位于播放器内，零裁切、支持多开关连续调节）
  if (drawerOpen) {
    const drawer = el('div', 'ciyu-training-drawer');
    const drawerHead = el('div', 'ciyu-training-drawer-head');
    drawerHead.appendChild(el('span', 'ciyu-training-drawer-title', '精听训练配置'));
    const doneBtn = el('button', 'ciyu-training-drawer-done', '完成');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', () => {
      setTrainingDrawerOpen(false);
      requestRender();
    });
    drawerHead.appendChild(doneBtn);
    drawer.appendChild(drawerHead);

    const rows = el('div', 'ciyu-training-drawer-rows');

    if (callbacks.onToggleFollowHighlight && notBlind) {
      const row = el('div', 'ciyu-training-row');
      const info = el('div', 'ciyu-training-row-info');
      info.append(
        el('span', 'ciyu-training-row-label', '跟随高亮'),
        el('span', 'ciyu-training-row-sub', '播放时自动滚动并高亮当前句')
      );
      const sw = el(
        'button',
        followOn ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        followOn ? '已开启' : '已关闭'
      );
      sw.type = 'button';
      sw.setAttribute('aria-pressed', String(followOn));
      sw.addEventListener('click', () =>
        callbacks.onToggleFollowHighlight?.(!(getProps().followHighlight !== false))
      );
      row.append(info, sw);
      rows.appendChild(row);

      if (callbacks.onAdjustHighlightOffset && followOn) {
        const curOffset = props.highlightOffsetMs ?? 280;
        const offRow = el('div', 'ciyu-training-row ciyu-training-row--sub');
        offRow.appendChild(el('span', 'ciyu-training-row-sub', '蓝牙耳机提前量（点数值重置）'));
        const stepper = el('span', 'ciyu-offset-stepper');
        const minusBtn = el('button', 'ciyu-offset-btn', '-0.1s');
        minusBtn.type = 'button';
        minusBtn.addEventListener('click', () =>
          callbacks.onAdjustHighlightOffset?.((getProps().highlightOffsetMs ?? 280) - 100)
        );
        const valBtn = el(
          'button',
          'ciyu-offset-val',
          `${curOffset >= 0 ? '+' : ''}${(curOffset / 1000).toFixed(2)}s`
        );
        valBtn.type = 'button';
        valBtn.addEventListener('click', () => callbacks.onAdjustHighlightOffset?.(280));
        const plusBtn = el('button', 'ciyu-offset-btn', '+0.1s');
        plusBtn.type = 'button';
        plusBtn.addEventListener('click', () =>
          callbacks.onAdjustHighlightOffset?.((getProps().highlightOffsetMs ?? 280) + 100)
        );
        stepper.append(minusBtn, valBtn, plusBtn);
        offRow.appendChild(stepper);
        rows.appendChild(offRow);
      }
    }

    if (notBlind) {
      const kwRow = el('div', 'ciyu-training-row');
      const kwInfo = el('div', 'ciyu-training-row-info');
      kwInfo.append(
        el('span', 'ciyu-training-row-label', '关键词轻亮'),
        el('span', 'ciyu-training-row-sub', '轻标生词本词汇与选项高频词')
      );
      const kwBtn = el(
        'button',
        kwOn ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        kwOn ? '已开启' : '已关闭'
      );
      kwBtn.type = 'button';
      kwBtn.setAttribute('aria-pressed', String(kwOn));
      kwBtn.addEventListener('click', () => {
        setKeywordHighlightOn(!getKeywordHighlightOn());
        requestRender();
      });
      kwRow.append(kwInfo, kwBtn);
      rows.appendChild(kwRow);

      const clRow = el('div', 'ciyu-training-row');
      const clInfo = el('div', 'ciyu-training-row-info');
      clInfo.append(
        el('span', 'ciyu-training-row-label', '实词挖空听写'),
        el('span', 'ciyu-training-row-sub', '遮蔽高频实词，点按单格即显')
      );
      const clBtn = el(
        'button',
        clozeOn ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        clozeOn ? '已开启' : '已关闭'
      );
      clBtn.type = 'button';
      clBtn.setAttribute('aria-pressed', String(clozeOn));
      clBtn.addEventListener('click', () => {
        const next = !getContentClozeOn();
        setContentClozeOn(next);
        if (!next) clearRevealedClozeKeys();
        requestRender();
      });
      clRow.append(clInfo, clBtn);
      rows.appendChild(clRow);
    }

    if (callbacks.onChangeShadowingGap) {
      const shRow = el('div', 'ciyu-training-row');
      const shInfo = el('div', 'ciyu-training-row-info');
      shInfo.append(
        el('span', 'ciyu-training-row-label', '跟读留白'),
        el('span', 'ciyu-training-row-sub', '每句播完自动停顿留出复述时间')
      );
      const shGroup = el('div', 'ciyu-training-pill-group');
      const ratios: ReadonlyArray<{ val: ShadowingGapRatio; label: string }> = [
        { val: 0, label: '关' },
        { val: 1, label: '1×' },
        { val: 1.2, label: '1.2×' },
        { val: 1.5, label: '1.5×' },
      ];
      for (const opt of ratios) {
        const b = el(
          'button',
          shadowRatio === opt.val ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
          opt.label
        );
        b.type = 'button';
        b.setAttribute('aria-pressed', String(shadowRatio === opt.val));
        b.addEventListener('click', () => callbacks.onChangeShadowingGap?.(opt.val));
        shGroup.appendChild(b);
      }
      shRow.append(shInfo, shGroup);
      rows.appendChild(shRow);
    }

    if (activeGroup) {
      const preRow = el('div', 'ciyu-training-row');
      const preInfo = el('div', 'ciyu-training-row-info');
      preInfo.append(
        el('span', 'ciyu-training-row-label', '考场预读倒计时'),
        el('span', 'ciyu-training-row-sub', '扫读选项差异词，归零自动开播')
      );
      const preGroup = el('div', 'ciyu-training-pill-group');
      for (const sec of [20, 30]) {
        const b = el('button', 'ciyu-mini-btn', `${sec}s`);
        b.type = 'button';
        b.addEventListener('click', () => {
          setTrainingDrawerOpen(false);
          startPreReadCountdown(sec, activeGroup.id);
        });
        preGroup.appendChild(b);
      }
      if (preReadRemainingSec > 0) {
        const cancelB = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '取消');
        cancelB.type = 'button';
        cancelB.addEventListener('click', () => stopPreReadCountdown(true));
        preGroup.appendChild(cancelB);
      }
      preRow.append(preInfo, preGroup);
      rows.appendChild(preRow);
    }

    drawer.appendChild(rows);
    player.appendChild(drawer);
  }

  root.appendChild(player);
  attachCompactOnScroll(player);

  bindPreReadTimerEl(null);
  if (preReadRemainingSec > 0 && activeGroup) {
    const preBar = el('div', 'ciyu-listening-scaffold-bar ciyu-listening-scaffold-bar--preread');
    const lead = el('div', 'ciyu-scaffold-lead');
    const timerSpan = el('span', 'ciyu-scaffold-timer', `${preReadRemainingSec}s`);
    bindPreReadTimerEl(timerSpan);
    lead.append(
      timerSpan,
      el('span', undefined, '考场预读中：快速扫读选项差异词并预测话题，归零后自动开播')
    );
    const acts = el('div', 'ciyu-paper-actions');
    const playNowBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '立刻开播');
    playNowBtn.type = 'button';
    playNowBtn.addEventListener('click', () => {
      const grpId = activeGroup.id;
      stopPreReadCountdown(true);
      if (callbacks.onPlayGroupClip) callbacks.onPlayGroupClip(grpId);
      else callbacks.onTogglePlay?.();
    });
    const cancelPreBtn = el('button', 'ciyu-mini-btn', '取消');
    cancelPreBtn.type = 'button';
    cancelPreBtn.addEventListener('click', () => stopPreReadCountdown(true));
    acts.append(playNowBtn, cancelPreBtn);
    preBar.append(lead, acts);
    root.appendChild(preBar);
  }

  if (typeof props.shadowingPauseRemainingSec === 'number' && props.shadowingPauseRemainingSec > 0) {
    const shBar = el('div', 'ciyu-listening-scaffold-bar ciyu-listening-scaffold-bar--shadow');
    const lead = el('div', 'ciyu-scaffold-lead');
    lead.append(
      el('span', 'ciyu-scaffold-timer', `${props.shadowingPauseRemainingSec.toFixed(1)}s`),
      el('span', undefined, '跟读留白中：请大声复述刚才那一句（结束后自动续播下一句）')
    );
    const skipBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '跳过留白');
    skipBtn.type = 'button';
    skipBtn.addEventListener('click', () => callbacks.onSkipShadowingPause?.());
    shBar.append(lead, skipBtn);
    root.appendChild(shBar);
  }

  if (showAudioHelp || props.audioStalled) root.appendChild(renderAudioHelpCard());
  trackStickyAudioBarHeight(player);
}
