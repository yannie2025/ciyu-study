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
      el('li', undefined, '请先关闭代理 / VPN，或将 eol.nju.edu.cn 设为「直连（DIRECT）」：南京大学校园网会拦截走海外节点的连接，开着全局代理时在线播放与离线下载都会失败。'),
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

  if (callbacks.onChangeShadowingGap) {
    const ratio = props.shadowingGapRatio ?? 0;
    const shadowBtn = el(
      'button',
      ratio > 0 ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active' : 'ciyu-apple-audio-pill'
    );
    shadowBtn.type = 'button';
    shadowBtn.setAttribute('aria-haspopup', 'menu');
    shadowBtn.title = '句级跟读留白（Shadowing Gap）：每句播完自动停顿等价时长留给你开口复述';
    shadowBtn.append(
      createIcon('volume-2', 'sm'),
      el('span', undefined, ratio > 0 ? `跟读 ${ratio}×` : '跟读留白')
    );
    shadowBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const liveRatio = getProps().shadowingGapRatio ?? 0;
      const ratioOpts: ReadonlyArray<{ val: ShadowingGapRatio; label: string; sub: string }> = [
        { val: 0, label: '关闭跟读留白', sub: '连续正常播放' },
        { val: 1, label: '1.0× 原长留白', sub: '紧跟原速复述，练反应速度' },
        { val: 1.2, label: '1.2× 推荐留白', sub: '兼顾完整复述与流畅节奏' },
        { val: 1.5, label: '1.5× 充裕留白', sub: '适合长难句慢速模仿连读弱读' },
      ];
      const items: AppleMenuItem[] = ratioOpts.map((opt) => ({
        label: opt.label,
        subtitle: opt.sub,
        checked: liveRatio === opt.val,
        onSelect: () => callbacks.onChangeShadowingGap?.(opt.val),
      }));
      toggleAppleMenu(shadowBtn, items, { align: 'right', minWidth: 230 });
    });
    segActions.appendChild(shadowBtn);
  }

  if (activeGroup) {
    const preBtn = el(
      'button',
      preReadRemainingSec > 0
        ? 'ciyu-apple-audio-pill ciyu-apple-audio-pill--active'
        : 'ciyu-apple-audio-pill'
    );
    preBtn.type = 'button';
    preBtn.setAttribute('aria-haspopup', 'menu');
    preBtn.title = '考场预读倒计时（Vandergrift 元认知听力循环：先扫选项预测，结束自动开播）';
    preBtn.append(
      createIcon('sparkles', 'sm'),
      el('span', undefined, preReadRemainingSec > 0 ? `预读 ${preReadRemainingSec}s` : '考场预读')
    );
    preBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const items: AppleMenuItem[] = [
        {
          label: '20 秒考场预读',
          subtitle: '模拟真实试音空窗，速扫选项差异词后自动开播',
          onSelect: () => startPreReadCountdown(20, activeGroup.id),
        },
        {
          label: '30 秒充裕预读',
          subtitle: '适合长对话 / 讲座题组提前圈定关键词',
          onSelect: () => startPreReadCountdown(30, activeGroup.id),
        },
      ];
      if (getPreReadRemainingSec() > 0) {
        items.push(
          { type: 'separator' },
          {
            label: '取消当前预读倒计时',
            destructive: true,
            onSelect: () => stopPreReadCountdown(true),
          }
        );
      }
      toggleAppleMenu(preBtn, items, { align: 'right', minWidth: 236 });
    });
    segActions.appendChild(preBtn);
  }

  if (props.audioDownloadStatus !== 'saved') {
    segActions.appendChild(createAudioHelpTrigger());
  }

  if (segActions.childElementCount > 0) {
    toolsRow.appendChild(segActions);
  }

  player.append(mainRow, toolsRow);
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
