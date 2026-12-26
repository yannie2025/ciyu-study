import { el } from '../../dom';
import { createIcon } from '../../icons';
import { attachLiquidLens, syncStudyTabs, type LiquidLensHandle } from '../LiquidSegmented';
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
  getOpenSoundDrawerSentId: () => string | null;
  setOpenSoundDrawerSentId: (id: string | null) => void;
  openPhoneticSentIds: Set<string>;
  setTranscriptModeLens: (lens: LiquidLensHandle | null) => void;
  bindTranscriptRefs: (refs: {
    followHighlightBtnEl: HTMLButtonElement | null;
    syncTranscriptInPlace: ((
      activeGroup: ListeningQuestionGroup,
      clip: ReturnType<typeof computeClipWindow>,
      tsLevel: string
    ) => boolean) | null;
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
  initialActiveGroup: ListeningQuestionGroup,
  initialClip: ReturnType<typeof computeClipWindow>,
  initialTsLevel: string
): HTMLElement {
  const {
    root,
    getProps,
    callbacks,
    getShowPasteBox,
    setShowPasteBox,
    getPasteDraft,
    setPasteDraft,
    getKeywordHighlightOn,
    getContentClozeOn,
    revealedClozeKeys,
    blindPeekedIds,
    getOpenSoundDrawerSentId,
    setOpenSoundDrawerSentId,
    openPhoneticSentIds,
    setTranscriptModeLens,
    bindTranscriptRefs,
    requestRender,
  } = ctx;

  const SOUND_CAUSES: ReadonlyArray<string> = ['连读弱读', '吞音爆破', '熟词听不出', '语速太快'];

  const initialProps = getProps();
  const followHighlightBtnEl: HTMLButtonElement | null = null;

  const transcriptCol = el(
    'article',
    'ciyu-surface ciyu-transcript-card ciyu-listen-col-transcript'
  );

  const modeHeader = el('div', 'ciyu-transcript-mode-header');
  const modeTitleWrap = el('div', 'ciyu-paper-info');
  modeTitleWrap.appendChild(el('strong', 'ciyu-settings-title', '听力原文对照'));

  const tsBadge = el(
    'span',
    initialTsLevel === 'sentence'
      ? 'ciyu-meta-plain ciyu-meta-plain--ok'
      : initialClip.hasGroupClip || initialTsLevel === 'paragraph'
      ? 'ciyu-meta-plain ciyu-meta-plain--accent'
      : 'ciyu-meta-plain',
    initialTsLevel === 'sentence'
      ? '句级时间戳'
      : initialClip.hasGroupClip
      ? `题组切片 ${formatTime(initialClip.startSec)}–${formatTime(initialClip.endSec)}`
      : initialTsLevel === 'paragraph'
      ? '段落级时间戳'
      : '整轨播放'
  );
  modeTitleWrap.appendChild(tsBadge);

  const infoToggleBtn = el('button', 'ciyu-transcript-info-btn');
  infoToggleBtn.type = 'button';
  infoToggleBtn.setAttribute('aria-label', '查看原文来源与说话人标注说明');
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
  let initialModeIdx = 0;
  modes.forEach((m, idx) => {
    const isCurrent = initialProps.transcriptMode === m.id;
    if (isCurrent) initialModeIdx = idx;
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
  const modeLens = attachLiquidLens({
    container: modeSwitch,
    buttons: modeBtns,
    activeIndex: initialModeIdx,
    cacheKey: 'cet6-listening-transcript-mode',
    allowReselect: true,
    onSelect: (idx) => {
      const picked = modes[idx];
      if (!picked) return;
      const cur = getProps();
      if (picked.id === 'bilingual' && cur.hideChineseInBilingual) {
        callbacks.onToggleHideChinese?.(false);
      }
      if (picked.id !== cur.transcriptMode) {
        callbacks.onChangeTranscriptMode?.(picked.id);
      }
    },
  });
  setTranscriptModeLens(modeLens);
  const modeRight = el('div', 'ciyu-transcript-mode-right');
  modeRight.appendChild(modeSwitch);
  modeHeader.append(modeTitleWrap, modeRight);

  const hasDialogueSpeakers = initialActiveGroup.segments.some(
    (s) => s.speakerRole === 'a' || s.speakerRole === 'b'
  );
  const guideText = hasDialogueSpeakers
    ? '♂ 男士（蓝标）· ♀ 女士（玫红标）｜点击「选定本段」自动跳到该段进度（暂停时保持暂停），拖选英文可查词。'
    : '点击「选定本段」可自动跳到该段音频进度（暂停时保持暂停）；直接拖选英文可查词或加入生词本。';

  const formatSourceWithAlignment = (p: ListeningIntensiveProps): string => {
    const alignNote =
      p.audioAlignmentStatus === 'aligned'
        ? ' · 毫秒级声学对齐'
        : p.audioAlignmentStatus === 'aligning'
        ? ' · 声学时间轴对齐中…'
        : '';
    return p.transcriptSourceLabel + alignNote;
  };

  const infoDrawer = el('div', 'ciyu-transcript-info-drawer');
  infoDrawer.hidden = true;
  const srcInfo = el('span', 'ciyu-paper-info');
  const srcTextEl = el('span', undefined, formatSourceWithAlignment(initialProps));
  srcInfo.append(
    el('span', 'ciyu-section-label', '来源：'),
    srcTextEl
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

  const stickyHead = el('div', 'ciyu-transcript-sticky-head');
  stickyHead.append(modeHeader, sourceMeta);
  transcriptCol.appendChild(stickyHead);

  let renderedMode: ListeningTranscriptMode = initialProps.transcriptMode;
  const sentenceExtrasSyncers = new Map<string, () => void>();

  const renderTranscriptBody = (
    activeGroup: ListeningQuestionGroup,
    clip: ReturnType<typeof computeClipWindow>,
    tsLevel: string
  ): void => {
    sentenceExtrasSyncers.clear();
    while (stickyHead.nextSibling) {
      stickyHead.nextSibling.remove();
    }
    const props = getProps();
    const keywordHighlightOn = getKeywordHighlightOn();
    const contentClozeOn = getContentClozeOn();
    const showPasteBox = getShowPasteBox();
    renderedMode = props.transcriptMode;

    // Narrow tabs choose the visible column. Only transcriptMode may reveal text.
    const effectiveMode = props.transcriptMode;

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

    const hideAllPeekBtn = el(
      'button',
      'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
      `重新遮蔽已偷看 (${blindPeekedIds.size})`
    );
    hideAllPeekBtn.type = 'button';
    hideAllPeekBtn.hidden = blindPeekedIds.size === 0;
    const syncCardFns: Array<() => void> = [];
    const syncHideAllBtn = () => {
      hideAllPeekBtn.hidden = blindPeekedIds.size === 0;
      hideAllPeekBtn.textContent = `重新遮蔽已偷看 (${blindPeekedIds.size})`;
    };
    hideAllPeekBtn.addEventListener('click', () => {
      blindPeekedIds.clear();
      for (const fn of syncCardFns) fn();
      syncHideAllBtn();
    });

    revealActions.append(showEn, showBi, hideAllPeekBtn);
    blindBox.appendChild(revealActions);
    transcriptCol.appendChild(blindBox);

    // 盲听单句防剧透临时偷看列表：原地局部切换单句揭示状态，不触发整页重建与播放器重挂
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
          const isLive =
            (tsLevel === 'sentence' && props.activeSentenceId === unit.id) ||
            (tsLevel !== 'sentence' && props.activeSegmentId === seg.id);
          const li = el('li', 'ciyu-blind-peek-card');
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
          const peekToggleBtn = el('button', 'ciyu-mini-btn', '偷看本句');
          peekToggleBtn.type = 'button';
          const bodySlot = el('div', 'ciyu-blind-peek-slot');

          const syncCard = () => {
            const isPeeked = blindPeekedIds.has(unit.id);
            li.className = [
              'ciyu-blind-peek-card',
              isPeeked ? 'ciyu-blind-peek-card--open' : '',
              isLive ? 'ciyu-blind-peek-card--live' : '',
            ]
              .filter(Boolean)
              .join(' ');
            peekToggleBtn.className = isPeeked ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn';
            peekToggleBtn.textContent = isPeeked ? '遮起本句' : '偷看本句';
            peekToggleBtn.setAttribute('aria-expanded', String(isPeeked));
            bodySlot.replaceChildren();
            if (isPeeked) {
              const revealedBody = el('div', 'ciyu-blind-peek-body');
              revealedBody.appendChild(el('p', 'ciyu-segment-en ciyu-selectable-prose', unit.en));
              if (unit.zh) {
                revealedBody.appendChild(el('p', 'ciyu-segment-zh', unit.zh));
              }
              bodySlot.appendChild(revealedBody);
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
                syncCard();
                syncHideAllBtn();
              });
              bodySlot.appendChild(maskBtn);
            }
          };

          peekToggleBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (blindPeekedIds.has(unit.id)) blindPeekedIds.delete(unit.id);
            else blindPeekedIds.add(unit.id);
            syncCard();
            syncHideAllBtn();
          });

          metaRight.appendChild(peekToggleBtn);
          rowHead.append(metaLeft, metaRight);
          li.append(rowHead, bodySlot);
          syncCard();
          syncCardFns.push(syncCard);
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
          const hasAudioBounds = Boolean(
            canJumpSent &&
            typeof sent.endSec === 'number' &&
            sent.endSec > sent.startSec!
          );
          const canLoopSent = Boolean(callbacks.onToggleLoopSentence && hasAudioBounds);
          const canSaveSound = Boolean(callbacks.onSaveSoundCard && hasAudioBounds);
          const canAnalyzePhon = Boolean(callbacks.onAnalyzeSentencePhonetics && sent.en);

          let soundSlot: HTMLElement | null = null;
          let soundBtnEl: HTMLButtonElement | null = null;
          let phonBtnEl: HTMLButtonElement | null = null;
          if (canSaveSound || canAnalyzePhon) {
            soundSlot = el('div', 'ciyu-delete-target-box ciyu-sent-extra-slot');
            soundSlot.hidden = true;
            pairBody.appendChild(soundSlot);
          }

          const syncSentExtras = (): void => {
            const cur = getProps();
            const savedMeta = cur.savedSoundCardBySentence?.[sent.id];
            const isSoundOpen = getOpenSoundDrawerSentId() === sent.id;
            const isPhonOpen = openPhoneticSentIds.has(sent.id);
            const phonState = cur.phoneticBreakdowns?.[sent.id];

            if (soundBtnEl) {
              const active = Boolean(savedMeta) || isSoundOpen;
              soundBtnEl.classList.toggle('ciyu-sent-play-btn--active', active);
              soundBtnEl.classList.toggle('ciyu-sent-tool-btn--active', active);
              soundBtnEl.setAttribute('aria-pressed', String(Boolean(savedMeta)));
              soundBtnEl.setAttribute('aria-expanded', String(isSoundOpen));
              soundBtnEl.title = savedMeta
                ? '已收入 FSRS 声音卡（点击修改误听/原因）'
                : '收为 FSRS 原声声音卡';
            }
            if (phonBtnEl) {
              phonBtnEl.classList.toggle('ciyu-sent-play-btn--active', isPhonOpen);
              phonBtnEl.classList.toggle('ciyu-sent-tool-btn--active', isPhonOpen);
              phonBtnEl.setAttribute('aria-expanded', String(isPhonOpen));
            }
            if (!soundSlot) return;

            if (!isSoundOpen && !isPhonOpen) {
              if (!soundSlot.hidden) {
                soundSlot.replaceChildren();
                soundSlot.hidden = true;
                delete soundSlot.dataset.openKind;
              }
              return;
            }
            soundSlot.hidden = false;

            // 若声音卡抽屉已打开且用户正在输入，仅刷新已存角标而不重置输入框
            const existingSoundDrawer = soundSlot.querySelector<HTMLElement>('.ciyu-sound-drawer');
            if (isSoundOpen && existingSoundDrawer && soundSlot.dataset.openKind === (isPhonOpen ? 'both' : 'sound')) {
              const badge = existingSoundDrawer.querySelector<HTMLElement>('[data-sound-saved-badge]');
              if (badge) badge.hidden = !savedMeta;
              const submitBtn = existingSoundDrawer.querySelector<HTMLButtonElement>('[data-sound-submit]');
              if (submitBtn && !submitBtn.disabled) {
                submitBtn.textContent = savedMeta ? '更新声音卡' : '收入 FSRS 复习';
              }
              if (isPhonOpen) {
                const phonWrap = soundSlot.querySelector<HTMLElement>('.ciyu-phon-drawer');
                const sig = `${phonState?.status ?? 'idle'}:${phonState?.source ?? ''}:${phonState?.items?.length ?? 0}:${phonState?.error ?? ''}`;
                if (phonWrap && phonWrap.dataset.phonSig === sig) return;
              } else {
                return;
              }
            }

            const prevDraft = soundSlot.querySelector<HTMLInputElement>('.ciyu-input')?.value;
            soundSlot.replaceChildren();
            soundSlot.dataset.openKind = isSoundOpen && isPhonOpen ? 'both' : isSoundOpen ? 'sound' : 'phon';

            if (isSoundOpen && canSaveSound) {
              const drawer = el('div', 'ciyu-answer-box ciyu-sound-drawer');
              const head = el('div', 'ciyu-segment-top');
              const rangeLabel = `${formatTime(sent.startSec!)}–${formatTime(sent.endSec!)}`;
              const titleSpan = el('span', 'ciyu-section-label', `FSRS 原声声音卡 · ${rangeLabel}`);
              const savedBadge = el('span', 'ciyu-badge ciyu-badge--ok', '已收入复习');
              savedBadge.dataset.soundSavedBadge = '1';
              savedBadge.hidden = !savedMeta;
              const closeBtn = el('button', 'ciyu-icon-btn');
              closeBtn.type = 'button';
              closeBtn.setAttribute('aria-label', '关闭声音卡面板');
              closeBtn.appendChild(createIcon('x', 'sm'));
              closeBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                setOpenSoundDrawerSentId(null);
                syncSentExtras();
              });
              const headLeft = el('div', 'ciyu-paper-info');
              headLeft.append(titleSpan, savedBadge);
              head.append(headLeft, closeBtn);
              drawer.appendChild(head);

              const selectedCauses = new Set<string>(
                savedMeta?.causes?.length ? savedMeta.causes : ['连读弱读']
              );
              const causeRow = el('div', 'ciyu-phonetic-row');
              for (const cLabel of SOUND_CAUSES) {
                const cBtn = el(
                  'button',
                  selectedCauses.has(cLabel) ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
                  cLabel
                );
                cBtn.type = 'button';
                cBtn.setAttribute('aria-pressed', String(selectedCauses.has(cLabel)));
                cBtn.addEventListener('click', (ev) => {
                  ev.stopPropagation();
                  if (selectedCauses.has(cLabel)) selectedCauses.delete(cLabel);
                  else selectedCauses.add(cLabel);
                  const on = selectedCauses.has(cLabel);
                  cBtn.classList.toggle('ciyu-mini-btn--accent', on);
                  cBtn.setAttribute('aria-pressed', String(on));
                });
                causeRow.appendChild(cBtn);
              }
              drawer.appendChild(causeRow);

              const formRow = el('div', 'ciyu-inline-create-bar');
              const input = el('input', 'ciyu-input');
              input.type = 'text';
              input.placeholder = '可选：我当时听成了什么（留空也可直接收入）';
              input.setAttribute('aria-label', '记录误听内容');
              input.value = prevDraft !== undefined ? prevDraft : (savedMeta?.misheard ?? '');
              const saveBtn = el(
                'button',
                'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
                savedMeta ? '更新声音卡' : '收入 FSRS 复习'
              );
              saveBtn.type = 'button';
              saveBtn.dataset.soundSubmit = '1';

              const doSave = async () => {
                if (saveBtn.disabled) return;
                saveBtn.disabled = true;
                saveBtn.textContent = '保存中…';
                try {
                  const live = getProps();
                  const cachedTips = live.phoneticBreakdowns?.[sent.id]?.items;
                  await callbacks.onSaveSoundCard?.({
                    paperId: live.paperId,
                    paperTitle: live.paperTitle,
                    sentenceId: sent.id,
                    sentenceEn: sent.en,
                    translationZh: sent.zh || '',
                    startSec: sent.startSec!,
                    endSec: sent.endSec!,
                    misheard: input.value.trim(),
                    causes: [...selectedCauses],
                    phoneticTips: cachedTips?.length ? cachedTips : savedMeta?.phoneticTips,
                  });
                  savedBadge.hidden = false;
                  saveBtn.textContent = '已收入 ✓';
                } finally {
                  saveBtn.disabled = false;
                }
              };
              saveBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                void doSave();
              });
              input.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                  ev.preventDefault();
                  ev.stopPropagation();
                  void doSave();
                } else if (ev.key === 'Escape') {
                  ev.preventDefault();
                  ev.stopPropagation();
                  setOpenSoundDrawerSentId(null);
                  syncSentExtras();
                }
              });
              formRow.append(input, saveBtn);
              drawer.appendChild(formRow);
              soundSlot.appendChild(drawer);
            }

            if (isPhonOpen && canAnalyzePhon) {
              const pBox = el('div', 'ciyu-answer-box ciyu-phon-drawer');
              const sig = `${phonState?.status ?? 'idle'}:${phonState?.source ?? ''}:${phonState?.items?.length ?? 0}:${phonState?.error ?? ''}`;
              pBox.dataset.phonSig = sig;
              const pHead = el('div', 'ciyu-segment-top');
              const srcTag = phonState?.status === 'ready'
                ? (phonState.source === 'ai' ? 'AI 语音拆解' : '离线语音拆解')
                : '连读与弱读拆解';
              pHead.appendChild(el('span', 'ciyu-section-label', srcTag));
              const pClose = el('button', 'ciyu-icon-btn');
              pClose.type = 'button';
              pClose.setAttribute('aria-label', '收起语音拆解');
              pClose.appendChild(createIcon('x', 'sm'));
              pClose.addEventListener('click', (ev) => {
                ev.stopPropagation();
                openPhoneticSentIds.delete(sent.id);
                syncSentExtras();
              });
              pHead.appendChild(pClose);
              pBox.appendChild(pHead);

              if (!phonState || phonState.status === 'loading') {
                pBox.appendChild(el('p', 'ciyu-toggle-desc', '正在拆解本句连读、弱读与失爆…'));
              } else if (phonState.status === 'error') {
                pBox.appendChild(el('p', 'ciyu-toggle-desc', phonState.error || '语音拆解暂时不可用'));
              } else if (!phonState.items?.length) {
                pBox.appendChild(el('p', 'ciyu-toggle-desc', '本句发音结构较规整，未检出明显连读弱读断点。'));
              } else {
                const grid = el('div', 'ciyu-form-two-col ciyu-phon-grid');
                for (const tipItem of phonState.items) {
                  const chip = el('div', 'ciyu-vocab-candidate-row ciyu-phon-chip');
                  const top = el('div', 'ciyu-segment-top');
                  top.appendChild(el('strong', 'ciyu-segment-en', tipItem.chunk));
                  if (tipItem.type) top.appendChild(el('span', 'ciyu-phonetic', tipItem.type));
                  chip.appendChild(top);
                  if (tipItem.ipa) chip.appendChild(el('div', 'ciyu-phonetic', tipItem.ipa));
                  chip.appendChild(el('div', 'ciyu-toggle-desc', tipItem.tip));
                  grid.appendChild(chip);
                }
                pBox.appendChild(grid);
              }
              soundSlot.appendChild(pBox);
            }
          };

          if (canJumpSent || canLoopSent || canSaveSound || canAnalyzePhon) {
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
              playSentBtn.setAttribute('aria-label', '播放本句');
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
              loopSentBtn.setAttribute('aria-label', isSentLooping ? '取消单句循环复读' : '单句循环复读本句');
              loopSentBtn.title = isSentLooping ? '取消单句循环复读' : '单句循环复读本句';
              loopSentBtn.appendChild(createIcon('repeat', 'sm'));
              loopSentBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                callbacks.onToggleLoopSentence?.(seg.id, sent.id, sent.startSec!, sent.endSec!);
              });
              sentActions.appendChild(loopSentBtn);
            }
            if (canSaveSound) {
              const isSaved = Boolean(props.savedSoundCardBySentence?.[sent.id]);
              const isOpen = getOpenSoundDrawerSentId() === sent.id;
              soundBtnEl = el(
                'button',
                isSaved || isOpen
                  ? 'ciyu-sent-play-btn ciyu-sent-tool-btn ciyu-sent-play-btn--active ciyu-sent-tool-btn--active'
                  : 'ciyu-sent-play-btn ciyu-sent-tool-btn'
              );
              soundBtnEl.type = 'button';
              soundBtnEl.setAttribute('aria-label', isSaved ? '查看或修改本句原声声音卡' : '收为原声声音卡');
              soundBtnEl.setAttribute('aria-pressed', String(isSaved));
              soundBtnEl.setAttribute('aria-expanded', String(isOpen));
              soundBtnEl.title = isSaved ? '已收入 FSRS 声音卡（点击修改误听/原因）' : '收为 FSRS 原声声音卡';
              soundBtnEl.appendChild(createIcon('headphones', 'sm'));
              soundBtnEl.addEventListener('click', (e) => {
                e.stopPropagation();
                const prevId = getOpenSoundDrawerSentId();
                const nextId = prevId === sent.id ? null : sent.id;
                setOpenSoundDrawerSentId(nextId);
                if (prevId && prevId !== sent.id) {
                  sentenceExtrasSyncers.get(prevId)?.();
                }
                syncSentExtras();
              });
              sentActions.appendChild(soundBtnEl);
            }
            if (canAnalyzePhon) {
              const isOpen = openPhoneticSentIds.has(sent.id);
              phonBtnEl = el(
                'button',
                isOpen
                  ? 'ciyu-sent-play-btn ciyu-sent-tool-btn ciyu-sent-play-btn--active ciyu-sent-tool-btn--active'
                  : 'ciyu-sent-play-btn ciyu-sent-tool-btn'
              );
              phonBtnEl.type = 'button';
              phonBtnEl.setAttribute('aria-label', '拆解本句连读与弱读语音');
              phonBtnEl.setAttribute('aria-expanded', String(isOpen));
              phonBtnEl.title = '连读 / 弱读语音拆解';
              phonBtnEl.appendChild(createIcon('sparkles', 'sm'));
              phonBtnEl.addEventListener('click', (e) => {
                e.stopPropagation();
                if (openPhoneticSentIds.has(sent.id)) {
                  openPhoneticSentIds.delete(sent.id);
                } else {
                  openPhoneticSentIds.add(sent.id);
                  const curState = getProps().phoneticBreakdowns?.[sent.id];
                  if (!curState || curState.status === 'idle' || curState.status === 'error') {
                    void callbacks.onAnalyzeSentencePhonetics?.(sent.id, sent.en);
                  }
                }
                syncSentExtras();
              });
              sentActions.appendChild(phonBtnEl);
            }
            pair.appendChild(sentActions);
          }

          if (canSaveSound || canAnalyzePhon) {
            sentenceExtrasSyncers.set(sent.id, syncSentExtras);
            if (getOpenSoundDrawerSentId() === sent.id || openPhoneticSentIds.has(sent.id)) {
              syncSentExtras();
            }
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

  const nextModeIdx = Math.max(0, modes.findIndex((m) => m.id === props.transcriptMode));
  modeBtns.forEach((btn, idx) => {
    const isCurrent = idx === nextModeIdx;
    btn.classList.toggle('ciyu-apple-seg-btn--active', isCurrent);
    btn.setAttribute('aria-selected', String(isCurrent));
  });
  const content = transcriptCol.querySelector<HTMLElement>('.ciyu-segment-list, .ciyu-state-card');
  if (content) syncStudyTabs(modeSwitch, content, nextModeIdx, '原文模式');
  };

  renderTranscriptBody(initialActiveGroup, initialClip, initialTsLevel);
  bindTranscriptRefs({
    followHighlightBtnEl,
    syncTranscriptInPlace: (nextGroup, nextClip, nextTsLevel) => {
      const curProps = getProps();
      const nextSrc = formatSourceWithAlignment(curProps);
      if (srcTextEl.textContent !== nextSrc) {
        srcTextEl.textContent = nextSrc;
      }
      if (curProps.transcriptMode === renderedMode) {
        for (const syncFn of sentenceExtrasSyncers.values()) syncFn();
        return false;
      }
      const nextModeIdx = Math.max(0, modes.findIndex((m) => m.id === curProps.transcriptMode));
      renderTranscriptBody(nextGroup, nextClip, nextTsLevel);
      modeLens.setActive(nextModeIdx, false);
      return true;
    },
  });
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
      submitNow.dataset.ciyuFullSubmit = '1';
      submitNow.addEventListener('click', () => callbacks.onSubmitFullSelfCheck?.());
      guardBtns.appendChild(submitNow);
    }
    if (callbacks.onExitFullListeningExam) {
      const exitNow = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '退出模考回精听');
      exitNow.type = 'button';
      exitNow.addEventListener('click', () => callbacks.onExitFullListeningExam?.());
      guardBtns.appendChild(exitNow);
    }
    const guardDesc = el(
      'p',
      'ciyu-state-desc',
      `听力原文与译文已自动遮蔽防剧透。当前已作答 ${answeredCnt} / ${allQs.length} 题，交卷判分后将立即解锁完整中英对照复盘。`
    );
    guardDesc.dataset.ciyuFullGuardDesc = '1';
    guardCard.append(
      el('h4', 'ciyu-state-title', '完整听一遍模考进行中'),
      guardDesc,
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
