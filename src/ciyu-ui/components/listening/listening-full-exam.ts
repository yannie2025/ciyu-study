import { el, scrollBehaviorFor } from '../../dom';
import { createIcon } from '../../icons';
import {
  computeClipWindow,
  computeListeningWeightedScore,
  formatTime,
  getSectionMeta,
  resolveFullExamPhaseText,
} from './listening-helpers';
import type {
  ListeningIntensiveCallbacks,
  ListeningIntensiveProps,
} from '../../types';

export interface FullExamWorkspaceContext {
  root: HTMLElement;
  props: ListeningIntensiveProps;
  getProps: () => ListeningIntensiveProps;
  callbacks: ListeningIntensiveCallbacks;
  scoreCalcWrongs: Set<number>;
  eliminatedOptions: Set<string>;
  narrowSheetExpanded: boolean;
  setNarrowSheetExpanded: (v: boolean) => void;
  setClipWindow: (startSec: number, durationSec: number) => void;
  bindPlayerRefs: (refs: {
    playBtn: HTMLButtonElement;
    bar: HTMLElement;
    fill: HTMLElement;
    thumb: HTMLElement;
    curTime: HTMLElement;
    durTime: HTMLElement;
  }) => void;
  bindFullExamHudRefs: (refs: {
    phaseEl: HTMLElement;
    skipIntroBtnEl: HTMLButtonElement | null;
    locateBtnEl: HTMLButtonElement;
  }) => void;
  applyScrubVisual: (relSec: number, durSec: number) => void;
  attachInteractiveScrubber: (bar: HTMLElement) => void;
  trackStickyAudioBarHeight: (barEl: HTMLElement | null) => void;
  attachCompactOnScroll: (barEl: HTMLElement | null) => void;
  openRingsDirect: () => void;
}

/** 1.5 完整听一遍（考场模考）专属工作台：00:00 整轨连播 + 全部 25 题顺序作答 + 实时题组追踪 + 播完交卷算分 */
export function renderFullExamWorkspace(ctx: FullExamWorkspaceContext): void {
  const {
    root,
    props,
    getProps,
    callbacks,
    scoreCalcWrongs,
    eliminatedOptions,
    setNarrowSheetExpanded,
    setClipWindow,
    bindPlayerRefs,
    bindFullExamHudRefs,
    applyScrubVisual,
    attachInteractiveScrubber,
    trackStickyAudioBarHeight,
    attachCompactOnScroll,
    openRingsDirect,
  } = ctx;

  let narrowSheetExpanded = ctx.narrowSheetExpanded;
  root.dataset.fullExam = 'true';
  const allExamQuestions = props.groups.flatMap((g) => g.questions);
  const answeredCount = allExamQuestions.filter((q) => Boolean(q.selectedKey)).length;
  const fullGraded = Boolean(props.selfCheck?.fullSubmitted);
  const weighted = computeListeningWeightedScore(props.groups);
  const examFinished = Boolean(props.fullExamFinished);
  const clip = computeClipWindow(props);
  setClipWindow(0, clip.duration);
  const phase = resolveFullExamPhaseText(props);

  // 顶部吸顶考场 HUD（状态 + 整轨可拖进度条 + 1-25 题卡速览）
  const hud = el('div', 'ciyu-glass ciyu-audio-bar ciyu-full-exam-hud');
  hud.setAttribute('role', 'region');
  hud.setAttribute('aria-label', '完整听一遍考场控制台');
  hud.dataset.playing = String(Boolean(props.playing));
  hud.dataset.sheetExpanded = String(narrowSheetExpanded);

  const hudTop = el('div', 'ciyu-full-exam-hud-top');
  const hudStatusWrap = el('div', 'ciyu-full-exam-status');
  const liveBadge = el(
    'span',
    fullGraded
      ? 'ciyu-full-exam-badge ciyu-full-exam-badge--graded'
      : examFinished
        ? 'ciyu-full-exam-badge ciyu-full-exam-badge--done'
        : 'ciyu-full-exam-badge'
  );
  const dot = el('i', 'ciyu-full-exam-dot');
  dot.setAttribute('aria-hidden', 'true');
  liveBadge.append(
    dot,
    el(
      'span',
      undefined,
      fullGraded
        ? `已判分 · 约 ${weighted.score} / ${weighted.maxScore} 分`
        : examFinished
          ? '播放完毕 · 请交卷'
          : '完整模考 · 连播一遍'
    )
  );
  const phaseSpan = el('span', 'ciyu-full-exam-phase', phase.label);
  hudStatusWrap.append(liveBadge, phaseSpan);

  const hudActions = el('div', 'ciyu-toolbar-actions ciyu-full-exam-actions');
  if (callbacks.onExitFullListeningExam) {
    const hudExitBtn = el('button', 'ciyu-apple-audio-pill ciyu-full-exam-hud-exit', '退出模考');
    hudExitBtn.type = 'button';
    hudExitBtn.title = '退出完整模考，恢复逐段精听与中英原文对照';
    hudExitBtn.addEventListener('click', () => callbacks.onExitFullListeningExam?.());
    hudActions.appendChild(hudExitBtn);
  }
  if (allExamQuestions.length > 0) {
    const sheetToggleBtn = el(
      'button',
      'ciyu-apple-audio-pill ciyu-exam-sheet-toggle',
      `答题卡 ${answeredCount}/${allExamQuestions.length} ${narrowSheetExpanded ? '▴' : '▾'}`
    );
    sheetToggleBtn.type = 'button';
    sheetToggleBtn.dataset.ciyuFullSheetToggle = '1';
    sheetToggleBtn.setAttribute('aria-expanded', String(narrowSheetExpanded));
    sheetToggleBtn.addEventListener('click', () => {
      narrowSheetExpanded = !narrowSheetExpanded;
      setNarrowSheetExpanded(narrowSheetExpanded);
      hud.dataset.sheetExpanded = String(narrowSheetExpanded);
      sheetToggleBtn.setAttribute('aria-expanded', String(narrowSheetExpanded));
      const liveQs = getProps().groups.flatMap((g) => g.questions);
      const liveAnswered = liveQs.filter((q) => Boolean(q.selectedKey)).length;
      sheetToggleBtn.textContent = `答题卡 ${liveAnswered}/${liveQs.length} ${narrowSheetExpanded ? '▴' : '▾'}`;
    });
    hudActions.appendChild(sheetToggleBtn);
  }
  let skipIntroBtnEl: HTMLButtonElement | null = null;
  if (phase.firstStartSec !== null) {
    const skipIntroBtn = el('button', 'ciyu-apple-audio-pill', '跳过试音');
    skipIntroBtn.type = 'button';
    skipIntroBtn.title = `直接跳转到第 1 题开始处（${formatTime(phase.firstStartSec)}）`;
    skipIntroBtn.hidden = fullGraded || props.currentTimeSec >= phase.firstStartSec - 2;
    skipIntroBtn.addEventListener('click', () => {
      if (phase.firstStartSec !== null) callbacks.onSeek?.(phase.firstStartSec);
    });
    skipIntroBtnEl = skipIntroBtn;
    hudActions.appendChild(skipIntroBtn);
  }

  const locateBtn = el('button', 'ciyu-apple-audio-pill', '定位当前题组');
  locateBtn.type = 'button';
  locateBtn.title = '平滑滚动到音频正在播放的题组';
  locateBtn.hidden = !phase.group;
  if (phase.group) locateBtn.dataset.targetGroupId = phase.group.id;
  locateBtn.addEventListener('click', () => {
    const targetId = locateBtn.dataset.targetGroupId || props.fullExamActiveGroupId;
    if (!targetId) return;
    const targetEl = root.querySelector<HTMLElement>(`[data-full-exam-group="${targetId}"]`);
    targetEl?.scrollIntoView({ behavior: scrollBehaviorFor(targetEl), block: 'start' });
  });
  hudActions.appendChild(locateBtn);

  bindFullExamHudRefs({ phaseEl: phaseSpan, skipIntroBtnEl, locateBtnEl: locateBtn });

  const guardSlot = el('div', 'ciyu-full-exam-guard-slot');
  guardSlot.hidden = true;

  const triggerFullSubmit = () => {
    const liveQs = getProps().groups.flatMap((g) => g.questions);
    const missing = liveQs.filter((q) => !q.selectedKey);
    if (missing.length === 0) {
      guardSlot.replaceChildren();
      guardSlot.hidden = true;
      callbacks.onSubmitFullSelfCheck?.();
      return;
    }
    const firstMissingNo = missing[0].number;
    guardSlot.replaceChildren();
    guardSlot.hidden = false;
    const bar = el('div', 'ciyu-confirm-bar');
    bar.setAttribute('role', 'alert');
    bar.appendChild(
      el(
        'span',
        'ciyu-confirm-bar-text',
        `还有 ${missing.length} 题未作答（首道未答：第 ${firstMissingNo} 题），确认现在交卷判分吗？`
      )
    );
    const acts = el('div', 'ciyu-confirm-bar-actions');
    const jumpBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位第 ${firstMissingNo} 题`);
    jumpBtn.type = 'button';
    jumpBtn.addEventListener('click', () => {
      guardSlot.replaceChildren();
      guardSlot.hidden = true;
      const targetEl = root.querySelector<HTMLElement>(`[data-exam-qno="${firstMissingNo}"]`);
      targetEl?.scrollIntoView?.({ behavior: scrollBehaviorFor(targetEl), block: 'center' });
    });
    const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => {
      guardSlot.replaceChildren();
      guardSlot.hidden = true;
    });
    const confirmBtn = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', '仍然交卷');
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', () => {
      guardSlot.replaceChildren();
      guardSlot.hidden = true;
      callbacks.onSubmitFullSelfCheck?.();
    });
    acts.append(jumpBtn, cancelBtn, confirmBtn);
    bar.appendChild(acts);
    guardSlot.appendChild(bar);
  };

  if (!fullGraded && callbacks.onSubmitFullSelfCheck) {
    const submitBtn = el(
      'button',
      'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
      `交卷判分 (${answeredCount}/${allExamQuestions.length})`
    );
    submitBtn.type = 'button';
    submitBtn.dataset.ciyuFullSubmit = '1';
    submitBtn.addEventListener('click', triggerFullSubmit);
    hudActions.appendChild(submitBtn);
  } else if (fullGraded) {
    const ringsCta = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '三环算分仪');
    ringsCta.type = 'button';
    ringsCta.addEventListener('click', () => {
      scoreCalcWrongs.clear();
      for (const q of allExamQuestions) {
        if (!q.selectedKey || q.selectedKey !== q.answerKey) scoreCalcWrongs.add(q.number);
      }
      openRingsDirect();
    });
    hudActions.appendChild(ringsCta);

    if (callbacks.onStartFullListeningExam) {
      const againBtn = el('button', 'ciyu-apple-audio-pill', '再来一遍');
      againBtn.type = 'button';
      let armedAgain = false;
      let armedAgainTimer: number | null = null;
      const resetAgainArm = () => {
        armedAgain = false;
        if (armedAgainTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(armedAgainTimer);
          armedAgainTimer = null;
        }
        againBtn.className = 'ciyu-apple-audio-pill';
        againBtn.textContent = '再来一遍';
      };
      againBtn.addEventListener('click', () => {
        if (!armedAgain) {
          armedAgain = true;
          againBtn.className = 'ciyu-btn ciyu-btn--danger-subtle ciyu-btn--sm';
          againBtn.textContent = '再点确认重考';
          if (typeof window !== 'undefined') {
            armedAgainTimer = window.setTimeout(() => {
              armedAgainTimer = null;
              if (againBtn.isConnected) resetAgainArm();
            }, 3500);
          }
          return;
        }
        resetAgainArm();
        callbacks.onStartFullListeningExam?.({ resetAnswers: true });
      });
      hudActions.appendChild(againBtn);
    }
  }

  hudTop.append(hudStatusWrap, hudActions);
  hud.append(hudTop, guardSlot);

  // 音频控制条（整轨可拖进度条 + 暂停/继续 + ±5s + 倍速）
  if (props.audioState === 'ready') {
    const mainRow = el('div', 'ciyu-audio-main');
    const transport = el('div', 'ciyu-audio-transport');

    const back5 = el('button', 'ciyu-transport-step-btn');
    back5.type = 'button';
    back5.title = '后退 5 秒（快捷键 ←）';
    back5.setAttribute('aria-label', '后退 5 秒');
    back5.appendChild(createIcon('rewind-solid', 'md'));
    back5.addEventListener('click', () => callbacks.onStepSkip?.(-5));

    const playBtn = el('button', 'ciyu-play-btn');
    playBtn.type = 'button';
    playBtn.title = props.playing ? '暂停（快捷键 Space）' : '播放（快捷键 Space）';
    playBtn.setAttribute('aria-label', props.playing ? '暂停' : '播放');
    playBtn.setAttribute('aria-pressed', String(props.playing));
    playBtn.appendChild(createIcon(props.playing ? 'pause-solid' : 'play-solid', 'md'));
    playBtn.addEventListener('click', () => callbacks.onTogglePlay?.());

    const fwd5 = el('button', 'ciyu-transport-step-btn');
    fwd5.type = 'button';
    fwd5.title = '前进 5 秒（快捷键 →）';
    fwd5.setAttribute('aria-label', '前进 5 秒');
    fwd5.appendChild(createIcon('fast-forward-solid', 'md'));
    fwd5.addEventListener('click', () => callbacks.onStepSkip?.(5));
    transport.append(back5, playBtn, fwd5);

    const scrubWrap = el('div', 'ciyu-scrubber-wrap');
    const curSec = Math.max(0, Math.min(clip.duration, props.currentTimeSec || 0));
    const bar = el('div', 'ciyu-scrubber-bar');
    bar.setAttribute('role', 'slider');
    bar.setAttribute('aria-label', '整套听力进度条');
    bar.tabIndex = 0;
    bar.setAttribute('aria-valuemin', '0');

    const track = el('div', 'ciyu-scrubber-track');
    const fill = el('div', 'ciyu-scrubber-fill');
    const thumb = el('div', 'ciyu-scrubber-thumb');
    track.appendChild(fill);
    bar.append(track, thumb);

    const curTimeSpan = el('span', undefined, formatTime(curSec));
    const durTimeSpan = el('span', undefined, formatTime(clip.duration));
    bindPlayerRefs({ playBtn, bar, fill, thumb, curTime: curTimeSpan, durTime: durTimeSpan });
    applyScrubVisual(curSec, clip.duration);
    attachInteractiveScrubber(bar);

    const timeRow = el('div', 'ciyu-time-row');
    const hintWrap = el('span', 'ciyu-audio-status-hint');
    const eqBars = el('span', 'ciyu-eq-bars');
    eqBars.setAttribute('aria-hidden', 'true');
    eqBars.append(el('i'), el('i'), el('i'));
    hintWrap.append(
      eqBars,
      el(
        'span',
        undefined,
        `${props.playbackRate}× 考场原速 · ${props.audioDownloadStatus === 'saved' ? '离线音频' : '在线音频流'} · 可随时拖动进度条`
      )
    );
    timeRow.append(curTimeSpan, hintWrap, durTimeSpan);
    scrubWrap.append(bar, timeRow);
    mainRow.append(transport, scrubWrap);
    hud.appendChild(mainRow);
  } else if (props.audioState === 'audio_error') {
    const errTip = el('div', 'ciyu-banner ciyu-banner--error');
    errTip.appendChild(
      el('span', undefined, props.audioErrorDetail || '在线听力音频加载失败，请关闭代理/设为直连或下载离线音频后重试。')
    );
    if (callbacks.onRetryLoadAudio) {
      const rBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '重试加载音频');
      rBtn.type = 'button';
      rBtn.addEventListener('click', () => callbacks.onRetryLoadAudio?.());
      errTip.appendChild(rBtn);
    }
    hud.appendChild(errTip);
  }

  // 1-25 题号微型答题卡导航条
  if (allExamQuestions.length > 0) {
    const strip = el('div', 'ciyu-exam-sheet-strip');
    strip.setAttribute('role', 'navigation');
    strip.setAttribute('aria-label', `听力 1–${allExamQuestions.length} 题答题进度卡`);
    for (const grp of props.groups) {
      const isLiveGrp = Boolean(
        props.fullExamActiveGroupId && grp.id === props.fullExamActiveGroupId && !examFinished
      );
      for (const q of grp.questions) {
        const isAns = Boolean(q.selectedKey);
        let cls = 'ciyu-exam-sheet-dot';
        if (fullGraded) {
          cls += q.selectedKey === q.answerKey
            ? ' ciyu-exam-sheet-dot--right'
            : ' ciyu-exam-sheet-dot--wrong';
        } else if (isAns) {
          cls += ' ciyu-exam-sheet-dot--answered';
        }
        const dotBtn = el('button', cls, String(q.number));
        dotBtn.type = 'button';
        dotBtn.dataset.examDotGroup = grp.id;
        dotBtn.dataset.examDotQno = String(q.number);
        dotBtn.dataset.live = String(isLiveGrp);
        dotBtn.title = isAns
          ? `第 ${q.number} 题（已选 ${q.selectedKey}）`
          : `第 ${q.number} 题（未作答）`;
        dotBtn.addEventListener('click', () => {
          const target = root.querySelector<HTMLElement>(`[data-exam-qno="${q.number}"]`);
          target?.scrollIntoView({ behavior: scrollBehaviorFor(target), block: 'center' });
        });
        strip.appendChild(dotBtn);
      }
    }
    hud.appendChild(strip);
  }

  root.appendChild(hud);
  trackStickyAudioBarHeight(hud);
  attachCompactOnScroll(hud);

  // 播完提醒 / 判分成绩单横幅
  if (examFinished && !fullGraded) {
    const doneBar = el('div', 'ciyu-selfcheck-bar ciyu-full-exam-done-bar');
    const lead = el('div', 'ciyu-banner-main');
    const doneLeadStrong = el(
      'strong',
      undefined,
      `整套听力已播完！当前已作答 ${answeredCount} / ${allExamQuestions.length} 题，准备好即可交卷判分。`
    );
    doneLeadStrong.dataset.ciyuFullDoneText = '1';
    lead.append(
      createIcon('check-circle-2', 'sm'),
      doneLeadStrong
    );
    const acts = el('div', 'ciyu-toolbar-actions');
    if (callbacks.onSubmitFullSelfCheck) {
      const gradeNow = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '立即交卷判分');
      gradeNow.type = 'button';
      gradeNow.addEventListener('click', triggerFullSubmit);
      acts.appendChild(gradeNow);
    }
    doneBar.append(lead, acts);
    root.appendChild(doneBar);
  } else if (fullGraded) {
    const wrongQs = allExamQuestions.filter((q) => !q.selectedKey || q.selectedKey !== q.answerKey);
    const unaddedWrongs = wrongQs.filter((q) => !props.mistakeByQuestion[q.number]);
    const acc = weighted.total > 0 ? Math.round((weighted.correct * 100) / weighted.total) : 0;
    const scoreBar = el('div', 'ciyu-selfcheck-bar ciyu-selfcheck-bar--graded');
    const lead = el('div', 'ciyu-banner-main');
    lead.append(
      createIcon('check-circle-2', 'sm'),
      el(
        'strong',
        undefined,
        `整套听力答对 ${weighted.correct}/${weighted.total}（${acc}%）· 折合听力约 ${weighted.score} / ${weighted.maxScore} 分`
      )
    );
    const acts = el('div', 'ciyu-toolbar-actions');
    if (unaddedWrongs.length > 0 && callbacks.onAddWrongListeningToMistakes) {
      const addBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      addBtn.type = 'button';
      addBtn.append(createIcon('flag', 'sm'), el('span', undefined, `将 ${unaddedWrongs.length} 道错题入错题本`));
      addBtn.addEventListener('click', () => callbacks.onAddWrongListeningToMistakes?.(unaddedWrongs));
      acts.appendChild(addBtn);
    }
    if (callbacks.onExitFullListeningExam) {
      const toIntensive = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '回到逐段精听');
      toIntensive.type = 'button';
      toIntensive.addEventListener('click', () => callbacks.onExitFullListeningExam?.());
      acts.appendChild(toIntensive);
    }
    scoreBar.append(lead, acts);
    root.appendChild(scoreBar);
  }

  // 顺序呈现全部 Section A / B / C 共 25 题（无剧透纯净考卷）
  const sheet = el('div', 'ciyu-full-exam-sheet');
  const secMeta = getSectionMeta(props.examLevel);
  for (const sec of secMeta) {
    const secGroups = props.groups.filter((g) => g.section === sec.id);
    if (secGroups.length === 0) continue;
    const secWrap = el('section', 'ciyu-full-exam-section');
    const secTitle = el('div', 'ciyu-full-exam-sec-head');
    const firstNo = secGroups[0]?.questions[0]?.number;
    const lastGrp = secGroups[secGroups.length - 1];
    const lastNo = lastGrp?.questions[lastGrp.questions.length - 1]?.number;
    secTitle.append(
      el('h3', 'ciyu-full-exam-sec-title', `${sec.title} · ${sec.subtitle}`),
      el(
        'span',
        'ciyu-apple-subbar-meta',
        firstNo && lastNo ? `第 ${firstNo}–${lastNo} 题 · 每题 ${sec.id === 'C' ? '14.2' : '7.1'} 分` : ''
      )
    );
    secWrap.appendChild(secTitle);

    for (const grp of secGroups) {
      const isLive = Boolean(
        props.fullExamActiveGroupId && grp.id === props.fullExamActiveGroupId && !examFinished
      );
      const grpCard = el('article', 'ciyu-surface ciyu-full-exam-group');
      grpCard.dataset.fullExamGroup = grp.id;
      grpCard.dataset.liveGroup = String(isLive);

      const grpHead = el('div', 'ciyu-session-head');
      const grpLeft = el('div', 'ciyu-apple-qhead-left');
      const grpAnswered = grp.questions.filter((q) => Boolean(q.selectedKey)).length;
      const timeTag =
        typeof grp.startSec === 'number' && typeof grp.endSec === 'number'
          ? `${formatTime(grp.startSec)}–${formatTime(grp.endSec)}`
          : '';
      const grpTitleHasRange = /\d+\s*[-–—]\s*\d+/u.test(grp.title);
      const cleanGrpTitle = grpTitleHasRange || !grp.questionRange
        ? grp.title.replace(/-/gu, '–')
        : `${grp.title} · ${grp.questionRange}`;
      const grpMetaEl = el(
        'span',
        'ciyu-apple-subbar-meta',
        timeTag ? `${timeTag} · ${grpAnswered}/${grp.questions.length}` : `${grpAnswered}/${grp.questions.length}`
      );
      grpMetaEl.dataset.ciyuFullGrpMeta = grp.id;
      grpMetaEl.dataset.timeTag = timeTag;
      grpLeft.append(
        el('h4', 'ciyu-session-title', cleanGrpTitle),
        el('span', 'ciyu-full-exam-live-pill', '正在播放'),
        grpMetaEl
      );

      const grpRight = el('div', 'ciyu-paper-actions');
      if (fullGraded && callbacks.onReviewGroupFromFullExam) {
        const revBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
        revBtn.type = 'button';
        revBtn.append(createIcon('headphones', 'sm'), el('span', undefined, '精听本段'));
        revBtn.addEventListener('click', () => callbacks.onReviewGroupFromFullExam?.(grp.id));
        grpRight.appendChild(revBtn);
      }
      grpHead.append(grpLeft, grpRight);
      grpCard.appendChild(grpHead);

      if (grp.directions) {
        grpCard.appendChild(el('p', 'ciyu-toggle-desc ciyu-selectable-prose', grp.directions));
      }

      const qList = el('ol', 'ciyu-question-list');
      for (const q of grp.questions) {
        const qItem = el('li', 'ciyu-question-item');
        qItem.dataset.examQno = String(q.number);
        qItem.dataset.blockId = q.blockId;

        const stemTop = el('div', 'ciyu-question-head-row');
        const stemLabel = q.stem ? `${q.number}. ${q.stem}` : `第 ${q.number} 题`;
        stemTop.appendChild(el('p', 'ciyu-question-stem ciyu-selectable-prose', stemLabel));

        if (fullGraded) {
          const qTools = el('div', 'ciyu-paper-actions');
          const isRight = q.selectedKey === q.answerKey;
          qTools.appendChild(
            el(
              'span',
              isRight ? 'ciyu-badge ciyu-badge--ok' : 'ciyu-badge ciyu-badge--error',
              isRight
                ? `✓ 正确 (${q.answerKey})`
                : `✗ 选 ${q.selectedKey ?? '未答'} · 正解 ${q.answerKey}`
            )
          );
          const existingMistake = props.mistakeByQuestion[q.number];
          if (existingMistake) {
            const mBtn = el('button', 'ciyu-mistake-chip ciyu-mistake-chip--saved');
            mBtn.type = 'button';
            mBtn.append(createIcon('flag', 'sm'), el('span', undefined, '查看错题'));
            mBtn.addEventListener('click', () => callbacks.onViewMistakeRecord?.(existingMistake));
            qTools.appendChild(mBtn);
          } else if (!isRight) {
            const addMBtn = el('button', 'ciyu-mistake-chip');
            addMBtn.type = 'button';
            addMBtn.append(createIcon('plus', 'sm'), el('span', undefined, '加入错题'));
            addMBtn.addEventListener('click', () => callbacks.onAddMistake?.(q, 'listening'));
            qTools.appendChild(addMBtn);
          }
          stemTop.appendChild(qTools);
        }

        const optList = el('div', 'ciyu-option-list');
        for (const opt of q.options) {
          const chosen = q.selectedKey === opt.key;
          const elimKey = `${props.paperId}:${q.number}:${opt.key}`;
          const eliminated = eliminatedOptions.has(elimKey);
          let optCls = 'ciyu-option-btn ciyu-selectable-prose';
          if (eliminated && !chosen) optCls += ' ciyu-option-btn--eliminated';
          if (fullGraded) {
            if (opt.key === q.answerKey) optCls += ' ciyu-option-btn--correct';
            else if (chosen && opt.key !== q.answerKey) optCls += ' ciyu-option-btn--wrong';
          }
          const optBtn = el('button', optCls);
          optBtn.type = 'button';
          optBtn.dataset.qNo = String(q.number);
          optBtn.dataset.optKey = opt.key;
          optBtn.title = '左键选择 · 右键划掉排除项';
          optBtn.setAttribute('aria-pressed', String(chosen));
          optBtn.append(
            el('span', 'ciyu-option-key', opt.key),
            el('span', 'ciyu-option-text', opt.text)
          );
          optBtn.addEventListener('click', () => {
            const sel = root.ownerDocument.getSelection();
            if (sel && !sel.isCollapsed) return;
            if (eliminatedOptions.has(elimKey)) eliminatedOptions.delete(elimKey);
            callbacks.onSelectOption?.(q.number, opt.key);
          });
          optBtn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (eliminatedOptions.has(elimKey)) eliminatedOptions.delete(elimKey);
            else eliminatedOptions.add(elimKey);
            const isChosenNow = optBtn.getAttribute('aria-pressed') === 'true';
            optBtn.classList.toggle('ciyu-option-btn--eliminated', eliminatedOptions.has(elimKey) && !isChosenNow);
          });
          optList.appendChild(optBtn);
        }

        qItem.append(stemTop, optList);
        if (fullGraded && q.explanation) {
          qItem.appendChild(el('p', 'ciyu-toggle-desc ciyu-selectable-prose', q.explanation));
        }
        qList.appendChild(qItem);
      }

      grpCard.appendChild(qList);
      secWrap.appendChild(grpCard);
    }
    sheet.appendChild(secWrap);
  }

  root.appendChild(sheet);
}
