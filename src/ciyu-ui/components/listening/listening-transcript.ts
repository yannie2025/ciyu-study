import { el } from '../../dom';
import { createIcon } from '../../icons';
import { attachLiquidLens, type LiquidLensHandle } from '../LiquidSegmented';
import {
  appendDecoratedEnglishText,
  computeClipWindow,
  extractOptionKeywords,
  formatTime,
  resolveActiveGroup,
} from './listening-helpers';
import type {
  ListeningIntensiveCallbacks,
  ListeningIntensiveProps,
  ListeningQuestionGroup,
  ListeningTranscriptMode,
} from '../../types';

export interface TranscriptColumnContext {
  root: HTMLElement;
  getProps: () => ListeningIntensiveProps;
  callbacks: ListeningIntensiveCallbacks;
  companionRole: NonNullable<ListeningIntensiveProps['companionRole']>;
  getShowPasteBox: () => boolean;
  setShowPasteBox: (show: boolean) => void;
  getPasteDraft: () => string;
  setPasteDraft: (draft: string) => void;
  getKeywordHighlightOn: () => boolean;
  setKeywordHighlightOn: (on: boolean) => void;
  getContentClozeOn: () => boolean;
  setContentClozeOn: (on: boolean) => void;
  revealedClozeKeys: Set<string>;
  blindPeekedIds: Set<string>;
  setTranscriptModeLens: (lens: LiquidLensHandle | null) => void;
  bindTranscriptRefs: (refs: {
    hideZhBtnEl: HTMLButtonElement | null;
    followHighlightBtnEl: HTMLButtonElement | null;
  }) => void;
  requestRender: () => void;
}

export interface TranscriptOnlyCompanionContext extends TranscriptColumnContext {
  setClipWindow: (startSec: number, durationSec: number) => void;
  trackStickyAudioBarHeight: (barEl: HTMLElement | null) => void;
  clearScrollCompact: () => void;
}

/** 听力原文对照栏（盲听防剧透逐句偷看 / 英文对照 / 中英对照 + 实词挖空 + 原声读题卡片） */
export function buildTranscriptColumn(
  ctx: TranscriptColumnContext,
  activeGroup: ListeningQuestionGroup,
  clip: ReturnType<typeof computeClipWindow>,
  tsLevel: string
): HTMLElement {
  const {
    root,
    getProps,
    callbacks,
    companionRole,
    getShowPasteBox,
    setShowPasteBox,
    getPasteDraft,
    setPasteDraft,
    getKeywordHighlightOn,
    setKeywordHighlightOn,
    getContentClozeOn,
    setContentClozeOn,
    revealedClozeKeys,
    blindPeekedIds,
    setTranscriptModeLens,
    bindTranscriptRefs,
    requestRender,
  } = ctx;

  const props = getProps();
  const keywordHighlightOn = getKeywordHighlightOn();
  const contentClozeOn = getContentClozeOn();
  const showPasteBox = getShowPasteBox();
  let hideZhBtnEl: HTMLButtonElement | null = null;
  let followHighlightBtnEl: HTMLButtonElement | null = null;

  const transcriptCol = el(
    'article',
    'ciyu-surface ciyu-transcript-card ciyu-listen-col-transcript'
  );

  const modeHeader = el('div', 'ciyu-transcript-mode-header');
  const modeTitleWrap = el('div', 'ciyu-paper-info');
  modeTitleWrap.appendChild(el('strong', 'ciyu-settings-title', '听力原文对照'));

  const alignSuffix =
    props.transcriptMode !== 'blind' && props.audioAlignmentStatus === 'aligned'
      ? ' · 毫秒对齐'
      : props.transcriptMode !== 'blind' && props.audioAlignmentStatus === 'aligning'
      ? ' · 对齐中…'
      : '';
  const tsBadge = el(
    'span',
    tsLevel === 'sentence'
      ? 'ciyu-meta-plain ciyu-meta-plain--ok'
      : clip.hasGroupClip || tsLevel === 'paragraph'
      ? 'ciyu-meta-plain ciyu-meta-plain--accent'
      : 'ciyu-meta-plain',
    (tsLevel === 'sentence'
      ? '句级时间戳'
      : clip.hasGroupClip
      ? `题组切片 ${formatTime(clip.startSec)}–${formatTime(clip.endSec)}`
      : tsLevel === 'paragraph'
      ? '段落级时间戳'
      : '整轨播放') + alignSuffix
  );
  modeTitleWrap.appendChild(tsBadge);

  const infoToggleBtn = el('button', 'ciyu-transcript-info-btn');
  infoToggleBtn.type = 'button';
  infoToggleBtn.title = '查看原文来源与说话人标注说明';
  infoToggleBtn.setAttribute('aria-label', '查看原文来源与使用说明');
  infoToggleBtn.setAttribute('aria-expanded', 'false');
  infoToggleBtn.appendChild(createIcon('alert-circle', 'sm'));
  modeTitleWrap.appendChild(infoToggleBtn);

  const modeSwitch = el('div', 'ciyu-apple-segmented ciyu-listening-mode-seg');
  modeSwitch.setAttribute('role', 'tablist');
  const modes: Array<{ id: ListeningTranscriptMode; label: string }> = [
    { id: 'blind', label: '盲听' },
    { id: 'en', label: '英文对照' },
    { id: 'bilingual', label: '中英对照' },
  ];
  const modeBtns: HTMLButtonElement[] = [];
  let activeModeIdx = 0;
  modes.forEach((m, idx) => {
    const isCurrent = props.transcriptMode === m.id;
    if (isCurrent) activeModeIdx = idx;
    const mBtn = el(
      'button',
      isCurrent
        ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active'
        : 'ciyu-apple-seg-btn',
      m.label
    );
    mBtn.type = 'button';
    mBtn.setAttribute('role', 'tab');
    mBtn.setAttribute('aria-selected', String(isCurrent));
    modeBtns.push(mBtn);
    modeSwitch.appendChild(mBtn);
  });
  setTranscriptModeLens(
    attachLiquidLens({
      container: modeSwitch,
      buttons: modeBtns,
      activeIndex: activeModeIdx,
      cacheKey: 'cet6-listening-transcript-mode',
      onSelect: (idx) => {
        const picked = modes[idx];
        if (picked && picked.id !== getProps().transcriptMode) {
          callbacks.onChangeTranscriptMode?.(picked.id);
        }
      },
    })
  );
  modeHeader.append(modeTitleWrap, modeSwitch);

  const hasDialogueSpeakers = activeGroup.segments.some(
    (s) => s.speakerRole === 'a' || s.speakerRole === 'b'
  );
  const guideText = hasDialogueSpeakers
    ? '♂ 男士（蓝标）· ♀ 女士（玫红标）｜点击「选定本段」自动跳到该段进度（暂停时保持暂停），拖选英文可查词。'
    : '点击「选定本段」可自动跳到该段音频进度（暂停时保持暂停）；直接拖选英文可查词或加入生词本。';

  const infoDrawer = el('div', 'ciyu-transcript-info-drawer');
  infoDrawer.hidden = true;
  const srcInfo = el('span', 'ciyu-paper-info');
  srcInfo.append(
    el('span', 'ciyu-section-label', '来源：'),
    el('span', undefined, props.transcriptSourceLabel)
  );
  infoDrawer.append(srcInfo, el('div', 'ciyu-transcript-info-guide', guideText));
  infoToggleBtn.addEventListener('click', () => {
    const nextOpen = infoDrawer.hidden;
    infoDrawer.hidden = !nextOpen;
    infoToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    infoToggleBtn.classList.toggle('ciyu-transcript-info-btn--active', nextOpen);
  });

  const sourceMeta = el('div', 'ciyu-source-meta-bar ciyu-source-meta-bar--compact');
  sourceMeta.appendChild(infoDrawer);

  const metaTools = el('div', 'ciyu-paper-actions ciyu-transcript-meta-tools');
  if (callbacks.onToggleFollowHighlight && props.transcriptMode !== 'blind') {
    const followOn = props.followHighlight !== false;
    const followBtn = el(
      'button',
      followOn
        ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
        : 'ciyu-mini-btn ciyu-toggle-stable-btn--md',
      followOn ? '跟随高亮：开' : '跟随高亮：关'
    );
    followBtn.type = 'button';
    followBtn.setAttribute('aria-pressed', String(followOn));
    followBtn.title = followOn
      ? '播放时自动高亮并滚动到当前段落（点击关闭）'
      : '已关闭自动跟随高亮（点击开启）';
    followBtn.addEventListener('click', () =>
      callbacks.onToggleFollowHighlight?.(!(getProps().followHighlight !== false))
    );
    followHighlightBtnEl = followBtn;
    metaTools.appendChild(followBtn);

    if (callbacks.onAdjustHighlightOffset && followOn) {
      const curOffset = props.highlightOffsetMs ?? 280;
      const stepper = el('span', 'ciyu-offset-stepper');
      stepper.title = '微调高亮提前量（适配蓝牙耳机延迟；点中间数值恢复默认 +0.28s）';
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
      metaTools.appendChild(stepper);
    }
  }

  if (props.transcriptMode !== 'blind') {
    const kwBtn = el(
      'button',
      keywordHighlightOn
        ? 'ciyu-mini-btn ciyu-mini-btn--accent'
        : 'ciyu-mini-btn',
      keywordHighlightOn ? '关键词轻亮：开' : '关键词轻亮：关'
    );
    kwBtn.type = 'button';
    kwBtn.setAttribute('aria-pressed', String(keywordHighlightOn));
    kwBtn.title = '自动轻亮生词本已收录词汇与本题组选项关键词（Montero Perez 关键词字幕研究）';
    kwBtn.addEventListener('click', () => {
      setKeywordHighlightOn(!getKeywordHighlightOn());
      requestRender();
    });
    metaTools.appendChild(kwBtn);

    const clozeBtn = el(
      'button',
      contentClozeOn
        ? 'ciyu-mini-btn ciyu-mini-btn--accent'
        : 'ciyu-mini-btn',
      contentClozeOn ? '实词挖空：开' : '实词挖空'
    );
    clozeBtn.type = 'button';
    clozeBtn.setAttribute('aria-pressed', String(contentClozeOn));
    clozeBtn.title = '遮蔽原文高频实词，点按单格即显，将看字幕升级为主动抓词听写';
    clozeBtn.addEventListener('click', () => {
      const next = !getContentClozeOn();
      setContentClozeOn(next);
      if (!next) revealedClozeKeys.clear();
      requestRender();
    });
    metaTools.appendChild(clozeBtn);
  }

  if (props.transcriptMode === 'bilingual') {
    const hideZhBtn = el(
      'button',
      props.hideChineseInBilingual
        ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-toggle-stable-btn--md'
        : 'ciyu-mini-btn ciyu-toggle-stable-btn--md',
      props.hideChineseInBilingual ? '显示中文译文' : '单独隐藏中文'
    );
    hideZhBtn.type = 'button';
    hideZhBtn.setAttribute('aria-pressed', String(props.hideChineseInBilingual));
    hideZhBtn.addEventListener('click', () =>
      callbacks.onToggleHideChinese?.(!getProps().hideChineseInBilingual)
    );
    hideZhBtnEl = hideZhBtn;
    metaTools.appendChild(hideZhBtn);
  }
  bindTranscriptRefs({ hideZhBtnEl, followHighlightBtnEl });

  if (metaTools.childElementCount > 0) {
    sourceMeta.appendChild(metaTools);
  }

  const stickyHead = el('div', 'ciyu-transcript-sticky-head');
  stickyHead.append(modeHeader, sourceMeta);
  transcriptCol.appendChild(stickyHead);

  const effectiveMode: ListeningTranscriptMode =
    companionRole === 'transcript-only'
      ? props.transcriptMode
      : props.narrowPane === 'bilingual'
      ? 'bilingual'
      : props.narrowPane === 'en' && props.transcriptMode === 'blind'
      ? 'en'
      : props.transcriptMode;

  if (effectiveMode === 'blind') {
    const blindBox = el('div', 'ciyu-state-card ciyu-blind-hero');
    const icon = el('div', 'ciyu-state-icon');
    icon.appendChild(createIcon('headphones', 'lg'));
    blindBox.append(
      icon,
      el('h4', 'ciyu-state-title', '当前处于「盲听自查」模式'),
      el(
        'p',
        'ciyu-state-desc',
        clip.clipActive
          ? `已自动截取本题组音频（${formatTime(clip.startSec)} – ${formatTime(clip.endSec)}），播完自动暂停。卡壳时可点下方任意单句「临时偷看」而不剧透后续句子。`
          : '已遮蔽全文原文与译文。卡壳时可点击下方单句卡片原地「临时偷看这一句」，绝不剧透整篇。'
      )
    );
    const revealActions = el('div', 'ciyu-quick-picks');
    const showEn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '展开英文对照');
    showEn.type = 'button';
    showEn.addEventListener('click', () => callbacks.onChangeTranscriptMode?.('en'));

    const showBi = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '展开中英对照');
    showBi.type = 'button';
    showBi.addEventListener('click', () => callbacks.onChangeTranscriptMode?.('bilingual'));

    revealActions.append(showEn, showBi);
    if (blindPeekedIds.size > 0) {
      const hideAllPeekBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `重新遮蔽已偷看 (${blindPeekedIds.size})`);
      hideAllPeekBtn.type = 'button';
      hideAllPeekBtn.addEventListener('click', () => {
        blindPeekedIds.clear();
        requestRender();
      });
      revealActions.appendChild(hideAllPeekBtn);
    }
    blindBox.appendChild(revealActions);
    transcriptCol.appendChild(blindBox);

    // 盲听单句防剧透临时偷看列表：只揭示点击的这一句，其余句子保持遮罩
    if (activeGroup.segments.length > 0) {
      const peekList = el('ul', 'ciyu-blind-peek-list');
      let sentOrdinal = 0;
      for (const seg of activeGroup.segments) {
        const units =
          seg.sentences && seg.sentences.length > 0
            ? seg.sentences
            : [{ id: seg.id, en: seg.textEn, zh: seg.translationZh, startSec: seg.startSec, endSec: seg.endSec, timeLabel: seg.timeLabel }];
        for (const unit of units) {
          sentOrdinal += 1;
          const isPeeked = blindPeekedIds.has(unit.id);
          const isLive =
            (tsLevel === 'sentence' && props.activeSentenceId === unit.id) ||
            (tsLevel !== 'sentence' && props.activeSegmentId === seg.id);
          const li = el(
            'li',
            [
              'ciyu-blind-peek-card',
              isPeeked ? 'ciyu-blind-peek-card--open' : '',
              isLive ? 'ciyu-blind-peek-card--live' : '',
            ]
              .filter(Boolean)
              .join(' ')
          );
          li.dataset.sentenceId = unit.id;

          const rowHead = el('div', 'ciyu-blind-peek-head');
          const metaLeft = el('div', 'ciyu-paper-info');
          const spBadge = el('span', 'ciyu-speaker-badge', seg.speaker);
          if (seg.speakerRole) spBadge.dataset.role = seg.speakerRole;
          metaLeft.append(
            spBadge,
            el('span', 'ciyu-blind-peek-idx', `第 ${sentOrdinal} 句`)
          );
          if (isLive) {
            metaLeft.appendChild(el('span', 'ciyu-badge ciyu-badge--accent', '播放中'));
          }

          const metaRight = el('div', 'ciyu-paper-actions');
          if (typeof unit.startSec === 'number') {
            const playSentBtn = el(
              'button',
              'ciyu-time-jump-btn',
              unit.timeLabel ?? formatTime(unit.startSec)
            );
            playSentBtn.type = 'button';
            playSentBtn.title = '重听这一句';
            playSentBtn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              if (seg.sentences && seg.sentences.length > 0 && callbacks.onSelectSentence) {
                callbacks.onSelectSentence(seg.id, unit.id, unit.startSec);
              } else {
                callbacks.onSelectSegment?.(seg.id, true);
              }
            });
            metaRight.appendChild(playSentBtn);
          }
          const peekToggleBtn = el(
            'button',
            isPeeked ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
            isPeeked ? '遮起本句' : '偷看本句'
          );
          peekToggleBtn.type = 'button';
          peekToggleBtn.setAttribute('aria-expanded', String(isPeeked));
          peekToggleBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (isPeeked) blindPeekedIds.delete(unit.id);
            else blindPeekedIds.add(unit.id);
            requestRender();
          });
          metaRight.appendChild(peekToggleBtn);
          rowHead.append(metaLeft, metaRight);
          li.appendChild(rowHead);

          if (isPeeked) {
            const revealedBody = el('div', 'ciyu-blind-peek-body');
            revealedBody.appendChild(el('p', 'ciyu-segment-en ciyu-selectable-prose', unit.en));
            if (unit.zh) {
              revealedBody.appendChild(el('p', 'ciyu-segment-zh', unit.zh));
            }
            li.appendChild(revealedBody);
          } else {
            const maskBtn = el('button', 'ciyu-blind-mask-bar');
            maskBtn.type = 'button';
            maskBtn.title = '点击仅展开这一句的中英原文，不剧透后续句子';
            maskBtn.append(
              el('span', 'ciyu-blind-mask-lines'),
              el('span', 'ciyu-blind-mask-tip', '点击偷看这一句（不剧透其他句）')
            );
            maskBtn.addEventListener('click', () => {
              blindPeekedIds.add(unit.id);
              requestRender();
            });
            li.appendChild(maskBtn);
          }
          peekList.appendChild(li);
        }
      }
      transcriptCol.appendChild(peekList);
    }
  } else if (activeGroup.segments.length === 0) {
    const emptyTranscriptCard = el('div', 'ciyu-state-card');
    emptyTranscriptCard.append(
      el('h4', 'ciyu-state-title', '当前套卷暂未附带独立听力文字稿'),
      el(
        'p',
        'ciyu-state-desc',
        '已为你截取每组音频片段并载入全部 25 道选择题与解析，支持选项划词查词与盲听自查。若有英文/双语听力原文（支持 [00:15] 时间戳），可粘贴补充保存。'
      )
    );

    if (callbacks.onPasteTranscript) {
      const togglePasteBtn = el(
        'button',
        'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
        showPasteBox ? '收起原文录入框' : '粘贴补充本套听力原文'
      );
      togglePasteBtn.type = 'button';
      togglePasteBtn.addEventListener('click', () => {
        setShowPasteBox(!getShowPasteBox());
        requestRender();
      });
      emptyTranscriptCard.appendChild(togglePasteBtn);

      if (showPasteBox) {
        const pasteForm = el('div', 'ciyu-paste-transcript-box');
        const area = el('textarea', 'ciyu-textarea');
        area.rows = 6;
        area.placeholder =
          '粘贴英文或双语听力原文（支持 [00:12] W: ... 或段落文本），保存后自动写入 词屿/六级题库/听力原文/ 并支持划词翻译。';
        area.value = getPasteDraft();
        area.addEventListener('input', () => {
          setPasteDraft(area.value);
        });
        const saveTranscriptBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '保存并启用原文对照');
        saveTranscriptBtn.type = 'button';
        saveTranscriptBtn.addEventListener('click', () => {
          const draft = getPasteDraft();
          if (!draft.trim()) return;
          callbacks.onPasteTranscript?.(getProps().paperId, draft.trim());
          setShowPasteBox(false);
          setPasteDraft('');
        });
        pasteForm.append(area, saveTranscriptBtn);
        emptyTranscriptCard.appendChild(pasteForm);
      }
    }
    transcriptCol.appendChild(emptyTranscriptCard);
  } else {
    const vocabSet = new Set(props.vocabHighlightWords ?? []);
    const optionKwSet = extractOptionKeywords(activeGroup);
    const onToggleClozeWord = (key: string) => {
      if (revealedClozeKeys.has(key)) revealedClozeKeys.delete(key);
      else revealedClozeKeys.add(key);
      requestRender();
    };

    const segList = el('ul', 'ciyu-segment-list');
    for (const seg of activeGroup.segments) {
      const isSegActive = props.activeSegmentId === seg.id;
      const item = el('li', 'ciyu-segment-item');
      item.dataset.active = String(isSegActive);
      item.dataset.segmentId = seg.id;
      item.dataset.role = seg.speakerRole ?? 'narrator';

      const segTop = el('div', 'ciyu-segment-top');
      const leftBadges = el('div', 'ciyu-paper-info');
      const speakerBadge = el('span', 'ciyu-speaker-badge', seg.speaker);
      if (seg.speakerRole) speakerBadge.dataset.role = seg.speakerRole;
      leftBadges.appendChild(speakerBadge);

      if (seg.questionNumbers && seg.questionNumbers.length > 0) {
        const firstQNo = seg.questionNumbers[0];
        const targetQ = activeGroup.questions.find((q) => q.number === firstQNo);
        const qJump = el(
          'button',
          'ciyu-meta-link',
          `对应第 ${seg.questionNumbers.join('、')} 题`
        );
        qJump.type = 'button';
        qJump.addEventListener('click', () =>
          callbacks.onJumpToQuestion?.(
            firstQNo,
            targetQ?.blockId ?? `cet6-${getProps().paperId}-q${firstQNo}`
          )
        );
        leftBadges.appendChild(qJump);
      }
      segTop.appendChild(leftBadges);

      const rightControls = el('div', 'ciyu-paper-actions');
      if (typeof seg.startSec === 'number') {
        const jumpBtn = el(
          'button',
          'ciyu-time-jump-btn',
          seg.timeLabel ?? formatTime(seg.startSec)
        );
        jumpBtn.type = 'button';
        jumpBtn.title = '跳转到本段音频位置（保持当前播放/暂停状态）';
        jumpBtn.addEventListener('click', () => {
          callbacks.onSelectSegment?.(seg.id, false);
        });
        rightControls.appendChild(jumpBtn);
      }
      const manualBtn = el(
        'button',
        isSegActive
          ? 'ciyu-mini-btn ciyu-mini-btn--accent ciyu-seg-select-btn'
          : 'ciyu-mini-btn ciyu-seg-select-btn',
        isSegActive ? '已选本段' : '选定本段'
      );
      manualBtn.type = 'button';
      manualBtn.title = '选定本段并自动跳转到该段音频进度（原暂停则保持暂停）';
      manualBtn.addEventListener('click', () => callbacks.onSelectSegment?.(seg.id, false));
      rightControls.appendChild(manualBtn);
      segTop.appendChild(rightControls);
      item.appendChild(segTop);

      if (seg.sentences && seg.sentences.length > 0) {
        item.dataset.hasSentences = 'true';
        const sentWrap = el('div', 'ciyu-sentence-stack');
        for (const sent of seg.sentences) {
          const isSentActive =
            tsLevel === 'sentence' && props.activeSentenceId === sent.id;
          const isSentLooping = props.loopSentenceId === sent.id;
          const pair = el('div', 'ciyu-sentence-pair');
          pair.dataset.active = String(isSentActive);
          pair.dataset.looping = String(isSentLooping);
          pair.dataset.sentenceId = sent.id;
          if (typeof sent.startSec === 'number' && typeof sent.endSec === 'number' && sent.endSec > sent.startSec) {
            pair.dataset.ciyuPaperId = props.paperId;
            pair.dataset.ciyuPaperTitle = props.paperTitle;
            pair.dataset.startSec = String(sent.startSec);
            pair.dataset.endSec = String(sent.endSec);
            pair.dataset.sentenceEn = sent.en;
          }

          const pairBody = el('div', 'ciyu-sentence-pair-body');
          // 英文原文专用于阅读与划词/精读查词，支持生词/选项关键词轻亮与实词轻挖空
          const enLine = el('p', 'ciyu-segment-en ciyu-selectable-prose');
          appendDecoratedEnglishText(
            enLine,
            sent.en,
            vocabSet,
            optionKwSet,
            keywordHighlightOn,
            contentClozeOn,
            revealedClozeKeys,
            sent.id,
            onToggleClozeWord
          );
          pairBody.appendChild(enLine);

          if (effectiveMode === 'bilingual') {
            if (sent.zh) {
              const zhLine = el('p', 'ciyu-segment-zh', sent.zh);
              if (tsLevel === 'sentence' && typeof sent.startSec === 'number') {
                zhLine.classList.add('ciyu-sentence-clickable');
                zhLine.title = `点击中文译文从该句重听 (${sent.timeLabel ?? formatTime(sent.startSec)})`;
                zhLine.addEventListener('click', () => {
                  const sel = root.ownerDocument.getSelection();
                  if (sel && !sel.isCollapsed) return;
                  if (root.ownerDocument.body.classList.contains('ciyu-reading-lock')) return;
                  callbacks.onSelectSentence?.(seg.id, sent.id, sent.startSec);
                });
              }
              pairBody.appendChild(zhLine);
            } else {
              pairBody.appendChild(
                el('p', 'ciyu-segment-zh ciyu-segment-zh--missing', '（来源暂无该句中文译文）')
              );
            }
          }

          pair.appendChild(pairBody);

          const canJumpSent =
            tsLevel === 'sentence' && typeof sent.startSec === 'number';
          const canLoopSent = Boolean(
            callbacks.onToggleLoopSentence &&
            canJumpSent &&
            typeof sent.endSec === 'number' &&
            sent.endSec > sent.startSec!
          );
          if (canJumpSent || canLoopSent) {
            const sentActions = el('div', 'ciyu-sent-actions');
            const sentEq = el('span', 'ciyu-sent-eq');
            sentEq.setAttribute('aria-hidden', 'true');
            sentEq.append(el('i'), el('i'), el('i'));
            sentActions.appendChild(sentEq);
            if (canJumpSent) {
              const playSentBtn = el(
                'button',
                isSentActive
                  ? 'ciyu-sent-play-btn ciyu-sent-play-btn--active'
                  : 'ciyu-sent-play-btn'
              );
              playSentBtn.type = 'button';
              playSentBtn.setAttribute('aria-pressed', String(isSentActive));
              playSentBtn.title = `从本句开始播放 (${sent.timeLabel ?? formatTime(sent.startSec!)})`;
              playSentBtn.appendChild(createIcon('play', 'sm'));
              playSentBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                callbacks.onSelectSentence?.(seg.id, sent.id, sent.startSec);
              });
              sentActions.appendChild(playSentBtn);
            }
            if (canLoopSent) {
              const loopSentBtn = el(
                'button',
                isSentLooping
                  ? 'ciyu-sent-loop-btn ciyu-sent-loop-btn--active'
                  : 'ciyu-sent-loop-btn'
              );
              loopSentBtn.type = 'button';
              loopSentBtn.setAttribute('aria-pressed', String(isSentLooping));
              loopSentBtn.title = isSentLooping ? '取消单句循环复读' : '单句循环复读本句';
              loopSentBtn.appendChild(createIcon('repeat', 'sm'));
              loopSentBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                callbacks.onToggleLoopSentence?.(seg.id, sent.id, sent.startSec!, sent.endSec!);
              });
              sentActions.appendChild(loopSentBtn);
            }
            pair.appendChild(sentActions);
          }
          sentWrap.appendChild(pair);
        }
        item.appendChild(sentWrap);
      } else {
        const fallbackEn = el('p', 'ciyu-segment-en ciyu-selectable-prose');
        if (typeof seg.startSec === 'number' && typeof seg.endSec === 'number' && seg.endSec > seg.startSec) {
          fallbackEn.dataset.ciyuPaperId = props.paperId;
          fallbackEn.dataset.ciyuPaperTitle = props.paperTitle;
          fallbackEn.dataset.startSec = String(seg.startSec);
          fallbackEn.dataset.endSec = String(seg.endSec);
          fallbackEn.dataset.sentenceEn = seg.textEn;
        }
        appendDecoratedEnglishText(
          fallbackEn,
          seg.textEn,
          vocabSet,
          optionKwSet,
          keywordHighlightOn,
          contentClozeOn,
          revealedClozeKeys,
          seg.id,
          onToggleClozeWord
        );
        item.appendChild(fallbackEn);
        if (effectiveMode === 'bilingual') {
          if (seg.translationZh) {
            item.appendChild(el('p', 'ciyu-segment-zh', seg.translationZh));
          } else {
            item.appendChild(
              el('p', 'ciyu-segment-zh ciyu-segment-zh--missing', '（来源缺少本段中文译文，已保留完整英文）')
            );
          }
        }
      }

      segList.appendChild(item);
    }

    const spokenQs = Array.isArray(activeGroup.spokenQuestions) ? activeGroup.spokenQuestions : [];
    const hasQuestionsAudio =
      typeof activeGroup.questionsAudioStartSec === 'number' &&
      typeof activeGroup.startSec === 'number' &&
      activeGroup.questionsAudioStartSec > activeGroup.startSec;

    if (spokenQs.length > 0 || hasQuestionsAudio) {
      const spokenSegId = `${activeGroup.id}-spoken-questions`;
      const qAudioItem = el('li', 'ciyu-segment-item ciyu-spoken-q-card');
      qAudioItem.dataset.role = 'narrator';
      qAudioItem.dataset.segmentId = spokenSegId;
      qAudioItem.dataset.active = String(props.activeSegmentId === spokenSegId);

      const qTop = el('div', 'ciyu-segment-top');
      const qBadge = el('span', 'ciyu-speaker-badge', `原声读题 · ${activeGroup.questionRange || activeGroup.title}`);
      qBadge.dataset.role = 'narrator';
      const qRight = el('div', 'ciyu-paper-actions');
      if (hasQuestionsAudio) {
        const qRelSec = Math.max(0, activeGroup.questionsAudioStartSec! - activeGroup.startSec!);
        const qTimeBtn = el('button', 'ciyu-time-jump-btn', `~${formatTime(qRelSec)}`);
        qTimeBtn.type = 'button';
        qTimeBtn.title = '跳转到本题组原声提问起点（保持当前播放/暂停状态）';
        qTimeBtn.addEventListener('click', () => callbacks.onSeek?.(activeGroup.questionsAudioStartSec!));
        const qJumpBtn = el('button', 'ciyu-mini-btn', '跳到提问音频');
        qJumpBtn.type = 'button';
        qJumpBtn.addEventListener('click', () => callbacks.onSeek?.(activeGroup.questionsAudioStartSec!));
        qRight.append(qTimeBtn, qJumpBtn);
      }
      qTop.append(qBadge, qRight);
      qAudioItem.appendChild(qTop);

      if (spokenQs.length > 0) {
        qAudioItem.dataset.hasSentences = 'true';
        const qStack = el('div', 'ciyu-sentence-stack ciyu-spoken-q-stack');
        for (const sq of spokenQs) {
          const isQActive = props.activeSentenceId === sq.id;
          const isQLooping = props.loopSentenceId === sq.id;
          const pair = el('div', 'ciyu-sentence-pair ciyu-spoken-q-pair');
          pair.dataset.active = String(isQActive);
          pair.dataset.looping = String(isQLooping);
          pair.dataset.sentenceId = sq.id;

          const pairBody = el('div', 'ciyu-sentence-pair-body');
          const enLineWrap = el('div', 'ciyu-spoken-q-line');
          enLineWrap.append(
            el('span', 'ciyu-spoken-q-num', `Q${sq.number}`),
            el('p', 'ciyu-segment-en ciyu-selectable-prose', sq.en)
          );
          pairBody.appendChild(enLineWrap);

          if (effectiveMode === 'bilingual' && sq.zh) {
            const zhLine = el('p', 'ciyu-segment-zh ciyu-spoken-q-zh', sq.zh);
            if (typeof sq.startSec === 'number') {
              zhLine.classList.add('ciyu-sentence-clickable');
              zhLine.title = `点击中文译文重听第 ${sq.number} 题提问`;
              zhLine.addEventListener('click', () => {
                const sel = root.ownerDocument.getSelection();
                if (sel && !sel.isCollapsed) return;
                if (root.ownerDocument.body.classList.contains('ciyu-reading-lock')) return;
                callbacks.onSelectSentence?.(spokenSegId, sq.id, sq.startSec);
              });
            }
            pairBody.appendChild(zhLine);
          }

          pair.appendChild(pairBody);

          const canJumpQ = typeof sq.startSec === 'number';
          const canLoopQ = Boolean(
            callbacks.onToggleLoopSentence &&
            canJumpQ &&
            typeof sq.endSec === 'number' &&
            sq.endSec > sq.startSec!
          );
          if (canJumpQ || canLoopQ) {
            const sentActions = el('div', 'ciyu-sent-actions');
            if (canJumpQ) {
              const playQBtn = el(
                'button',
                isQActive
                  ? 'ciyu-sent-play-btn ciyu-sent-play-btn--active'
                  : 'ciyu-sent-play-btn'
              );
              playQBtn.type = 'button';
              playQBtn.setAttribute('aria-pressed', String(isQActive));
              playQBtn.title = `从第 ${sq.number} 题提问开始播放${sq.timeLabel ? ` (${sq.timeLabel})` : ''}`;
              playQBtn.appendChild(createIcon('play', 'sm'));
              playQBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                callbacks.onSelectSentence?.(spokenSegId, sq.id, sq.startSec);
              });
              sentActions.appendChild(playQBtn);
            }
            if (canLoopQ) {
              const loopQBtn = el(
                'button',
                isQLooping
                  ? 'ciyu-sent-loop-btn ciyu-sent-loop-btn--active'
                  : 'ciyu-sent-loop-btn'
              );
              loopQBtn.type = 'button';
              loopQBtn.setAttribute('aria-pressed', String(isQLooping));
              loopQBtn.title = isQLooping ? '取消单题循环复读' : `单题循环复读第 ${sq.number} 题`;
              loopQBtn.appendChild(createIcon('repeat', 'sm'));
              loopQBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                callbacks.onToggleLoopSentence?.(spokenSegId, sq.id, sq.startSec!, sq.endSec!);
              });
              sentActions.appendChild(loopQBtn);
            }
            pair.appendChild(sentActions);
          }
          qStack.appendChild(pair);
        }
        qAudioItem.appendChild(qStack);
      } else {
        qAudioItem.appendChild(
          el('p', 'ciyu-toggle-desc', `本题组切片已完整包含 ${activeGroup.questionRange || activeGroup.title} 的原声提问与作答停顿，点击可直接定位到提问处。`)
        );
      }
      segList.appendChild(qAudioItem);
    }

    transcriptCol.appendChild(segList);
  }

  return transcriptCol;
}

/** 双屏协作·右侧边栏专属模式：整屏专注显示当前题组的英文原文与中英对照翻译，与左侧宽屏实时联动 */
export function renderTranscriptOnlyCompanion(ctx: TranscriptOnlyCompanionContext): boolean {
  const { root, getProps, callbacks, setClipWindow, trackStickyAudioBarHeight, clearScrollCompact } = ctx;
  const props = getProps();
  trackStickyAudioBarHeight(null);
  clearScrollCompact();
  const activeGroup = resolveActiveGroup(props);
  const compBar = el('header', 'ciyu-surface ciyu-companion-bar');
  const compMeta = el('div', 'ciyu-companion-meta');
  compMeta.appendChild(el('span', 'ciyu-badge ciyu-badge--accent', '双屏原文'));
  compMeta.appendChild(
    el(
      'span',
      'ciyu-companion-title',
      activeGroup ? `Section ${activeGroup.section} · ${activeGroup.title}` : props.paperTitle
    )
  );
  if (activeGroup?.questionRange) {
    compMeta.appendChild(el('span', 'ciyu-badge ciyu-badge--neutral', activeGroup.questionRange));
  }

  const compActions = el('div', 'ciyu-toolbar-actions');
  if (props.transcriptSavedPath) {
    const openNoteBtn = el('button', 'ciyu-mini-btn');
    openNoteBtn.type = 'button';
    openNoteBtn.title = '在 Obsidian 中打开完整听力原文 Markdown';
    openNoteBtn.append(createIcon('file-text', 'sm'), el('span', undefined, '全文'));
    openNoteBtn.addEventListener('click', () => {
      const savedPath = getProps().transcriptSavedPath;
      if (savedPath) callbacks.onOpenSavedTranscriptNote?.(savedPath);
    });
    compActions.appendChild(openNoteBtn);
  }
  if (callbacks.onOpenInWideWorkspace) {
    const closeWideBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm ciyu-wide-toggle-btn');
    closeWideBtn.type = 'button';
    closeWideBtn.title = '关闭左侧宽屏并恢复侧栏完整听力视图';
    closeWideBtn.setAttribute('aria-pressed', 'true');
    closeWideBtn.append(createIcon('arrow-left', 'sm'), el('span', undefined, '收起宽屏'));
    closeWideBtn.addEventListener('click', () =>
      callbacks.onOpenInWideWorkspace?.(getProps().paperId)
    );
    compActions.appendChild(closeWideBtn);
  }
  compBar.append(compMeta, compActions);
  root.appendChild(compBar);

  if (props.loadingPaper) {
    const loadingCard = el('div', 'ciyu-surface ciyu-state-card');
    loadingCard.append(
      el('h4', 'ciyu-state-title', '正在同步听力原文…'),
      el('p', 'ciyu-state-desc', '左侧加载完成后将自动显示本组英文原文与中文译文。')
    );
    root.appendChild(loadingCard);
    return false;
  }
  if (props.loadError) {
    const errCard = el('div', 'ciyu-surface ciyu-state-card');
    errCard.append(
      el('h4', 'ciyu-state-title', '听力原文暂未载入'),
      el('p', 'ciyu-state-desc', props.loadError)
    );
    root.appendChild(errCard);
    return false;
  }
  if (!activeGroup) return false;

  if (props.fullExamMode && !props.selfCheck?.fullSubmitted) {
    const allQs = props.groups.flatMap((g) => g.questions);
    const answeredCnt = allQs.filter((q) => Boolean(q.selectedKey)).length;
    const guardCard = el('div', 'ciyu-surface ciyu-state-card ciyu-full-exam-guard');
    const guardBtns = el('div', 'ciyu-toolbar-actions');
    if (callbacks.onSubmitFullSelfCheck) {
      const submitNow = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', `交卷判分 (${answeredCnt}/${allQs.length})`);
      submitNow.type = 'button';
      submitNow.addEventListener('click', () => callbacks.onSubmitFullSelfCheck?.());
      guardBtns.appendChild(submitNow);
    }
    if (callbacks.onExitFullListeningExam) {
      const exitNow = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '退出模考回精听');
      exitNow.type = 'button';
      exitNow.addEventListener('click', () => callbacks.onExitFullListeningExam?.());
      guardBtns.appendChild(exitNow);
    }
    guardCard.append(
      el('h4', 'ciyu-state-title', '完整听一遍模考进行中'),
      el(
        'p',
        'ciyu-state-desc',
        `听力原文与译文已自动遮蔽防剧透。当前已作答 ${answeredCnt} / ${allQs.length} 题，交卷判分后将立即解锁完整中英对照复盘。`
      ),
      guardBtns
    );
    root.appendChild(guardCard);
    return false;
  }

  const clip = computeClipWindow(props, activeGroup);
  setClipWindow(clip.startSec, clip.duration);
  const tsLevel = activeGroup.timestampLevel ?? (activeGroup.hasTimestamps ? 'paragraph' : 'none');
  root.appendChild(buildTranscriptColumn(ctx, activeGroup, clip, tsLevel));
  return true;
}
