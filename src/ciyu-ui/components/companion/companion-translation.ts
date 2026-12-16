import { el } from '../../dom';
import { createIcon } from '../../icons';
import { toggleAppleMenu, type AppleMenuItem } from '../AppleMenu';
import { buildExamWritingGraderCard } from '../ExamWritingGrader';
import {
  stripBankedDirections,
  type CompanionAssistState,
  type ReadingSectionTab,
} from './companion-helpers';
import type {
  ExamPaperDocument,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
} from '../../types';

export interface CompanionTranslationContext {
  paper: ExamPaperDocument;
  props: ExamWorkspaceProps;
  callbacks: ExamWorkspaceCallbacks;
  state: CompanionAssistState;
  dispatchLeftAnchor: (section: string, anchorKey?: string, onlyIfOutOfView?: boolean) => void;
  render: () => void;
}

/** Part I · 写作助手伴侣面板 */
export function buildWritingCompanionPane(ctx: CompanionTranslationContext): HTMLElement {
  const { paper, props, callbacks, state, render } = ctx;
  const wrap = el('div', 'ciyu-pc-pane');
  const bar = el('div', 'ciyu-pc-section-bar');
  bar.append(
    el('span', 'ciyu-bc-progress-pill', 'Part I · 写作助手'),
    el('span', 'ciyu-pc-hint', '建议 30 分钟 · 150–200 词')
  );
  wrap.appendChild(bar);

  const card = el('div', 'ciyu-surface ciyu-pc-assist-card');
  card.append(
    el('strong', 'ciyu-settings-title', '写作思路速览'),
    el(
      'p',
      'ciyu-toggle-desc',
      '1. 审清题干核心立场与体裁；2. 首段开门见山亮观点，主体两段分别给论据/例证，尾段重申升华；3. 写完可展开下方范文对照高分表达。'
    )
  );
  if (paper.writing.sampleEssay) {
    const toggleBtn = el(
      'button',
      state.writingRefExpanded ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      state.writingRefExpanded ? '收起写作参考范文' : '展开写作参考范文'
    );
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-expanded', String(state.writingRefExpanded));
    toggleBtn.addEventListener('click', () => {
      state.writingRefExpanded = !state.writingRefExpanded;
      render();
    });
    card.appendChild(toggleBtn);
    if (state.writingRefExpanded) {
      const refBox = el('div', 'ciyu-pc-ref-body ciyu-selectable-prose');
      for (const para of paper.writing.sampleEssay.split(/\n+/).filter(Boolean)) {
        refBox.appendChild(el('p', 'ciyu-pc-ref-para', para));
      }
      card.appendChild(refBox);
    }
  }
  card.appendChild(
    buildExamWritingGraderCard({
      paperId: paper.paperId,
      kind: 'writing',
      promptText: `${paper.writing.directions}\n${paper.writing.prompt}`,
      referenceText: paper.writing.sampleEssay,
      grade: props.writingGrades?.[`${paper.paperId}:writing`] ?? null,
      callbacks,
    })
  );
  wrap.appendChild(card);
  return wrap;
}

/** Part II · 听力导航伴侣面板 */
export function buildListeningCompanionPane(ctx: CompanionTranslationContext): HTMLElement {
  const { paper, props, callbacks, dispatchLeftAnchor } = ctx;
  const wrap = el('div', 'ciyu-pc-pane');
  const allQs = paper.listening.groups.flatMap((g) => g.questions);
  const answered = allQs.filter((q) => Boolean(q.selectedKey)).length;
  const bar = el('div', 'ciyu-pc-section-bar');
  bar.append(
    el('span', 'ciyu-bc-progress-pill', `Part II · 听力 ${answered} / ${allQs.length}`),
    el('span', 'ciyu-pc-hint', '点题号定位左屏')
  );
  wrap.appendChild(bar);

  const card = el('div', 'ciyu-surface ciyu-pc-assist-card');
  const ctaRow = el('div', 'ciyu-pc-assist-actions');
  if (callbacks.onStartFullListeningExam) {
    const fullBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '完整听一遍');
    fullBtn.type = 'button';
    fullBtn.title = '从 00:00 连播 25 题考场模考';
    fullBtn.addEventListener('click', () => callbacks.onStartFullListeningExam?.(paper.paperId));
    ctaRow.appendChild(fullBtn);
  }
  if (callbacks.onEnterDualListening) {
    const dualBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '双屏逐段精听');
    dualBtn.type = 'button';
    dualBtn.title = '左屏听音做题 · 右屏实时双语原文对照';
    dualBtn.addEventListener('click', () => callbacks.onEnterDualListening?.());
    ctaRow.appendChild(dualBtn);
  }
  if (ctaRow.childElementCount > 0) card.appendChild(ctaRow);

  if (allQs.length > 0) {
    const dotGrid = el('div', 'ciyu-exam-sheet-strip');
    for (const q of allQs) {
      let cls = 'ciyu-exam-sheet-dot';
      if (props.graded) {
        cls += q.selectedKey === q.answerKey ? ' ciyu-exam-sheet-dot--right' : ' ciyu-exam-sheet-dot--wrong';
      } else if (q.selectedKey) {
        cls += ' ciyu-exam-sheet-dot--answered';
      }
      const dot = el('button', cls, String(q.number));
      dot.type = 'button';
      dot.title = q.selectedKey
        ? `第 ${q.number} 题（已选 ${q.selectedKey}）· 点击定位左屏`
        : `第 ${q.number} 题（未作答）· 点击定位左屏`;
      dot.addEventListener('click', () => dispatchLeftAnchor('listening', String(q.number)));
      dotGrid.appendChild(dot);
    }
    card.appendChild(dotGrid);
  }
  wrap.appendChild(card);
  return wrap;
}

/** Part IV · 汉译英伴侣面板 */
export function buildTranslationCompanionPane(ctx: CompanionTranslationContext): HTMLElement {
  const { paper, props, callbacks, state, render } = ctx;
  const wrap = el('div', 'ciyu-pc-pane');
  const bar = el('div', 'ciyu-pc-section-bar');
  bar.append(
    el('span', 'ciyu-bc-progress-pill', 'Part IV · 翻译对照'),
    el('span', 'ciyu-pc-hint', '建议 30 分钟 · 汉译英')
  );
  wrap.appendChild(bar);

  const card = el('div', 'ciyu-surface ciyu-pc-assist-card');
  card.append(
    el('strong', 'ciyu-settings-title', '翻译自检建议'),
    el(
      'p',
      'ciyu-toggle-desc',
      '先拆主干定主谓与时态，再处理定语从句、被动语态与高频专有名词；翻完点击下方展开官方参考译文与要点逐句核对。'
    )
  );
  if (paper.translation.referenceEn) {
    const toggleBtn = el(
      'button',
      state.translationRefExpanded ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
      state.translationRefExpanded ? '收起参考译文与要点' : '展开参考译文与要点'
    );
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-expanded', String(state.translationRefExpanded));
    toggleBtn.addEventListener('click', () => {
      state.translationRefExpanded = !state.translationRefExpanded;
      render();
    });
    card.appendChild(toggleBtn);
    if (state.translationRefExpanded) {
      const refBox = el('div', 'ciyu-pc-ref-body ciyu-selectable-prose');
      for (const para of paper.translation.referenceEn.split(/\n+/).filter(Boolean)) {
        refBox.appendChild(el('p', 'ciyu-pc-ref-para', para));
      }
      card.appendChild(refBox);
    }
  }
  card.appendChild(
    buildExamWritingGraderCard({
      paperId: paper.paperId,
      kind: 'translation',
      promptText: `${paper.translation.directions}\n${paper.translation.sourceZh}`,
      referenceText: paper.translation.referenceEn,
      grade: props.writingGrades?.[`${paper.paperId}:translation`] ?? null,
      callbacks,
    })
  );
  wrap.appendChild(card);
  return wrap;
}

/** 右屏伴侣 · 完整文章逐段翻译对照库（含一键离线下载 / 仅译文与中英对照切换 / 笔记与卸载菜单） */
export function buildReadingTranslationPane(
  ctx: CompanionTranslationContext,
  sec: ReadingSectionTab
): HTMLElement {
  const { paper, props, callbacks, state, render } = ctx;
  const wrap = el('div', 'ciyu-pc-pane');
  const isCet4 = props.examLevel === 'cet4' || paper.paperId.startsWith('cet4-');
  const levelLabel = isCet4 ? '四级' : '六级';
  const installedCount = props.readingTransInstalledCount ?? 0;
  const totalCount = props.readingTransTotalCount ?? (isCet4 ? 18 : 15);
  const busy = props.readingTransBatchBusy ?? null;

  if (busy && props.readingTransBatchProgressText) {
    const prog = el('div', 'ciyu-banner ciyu-banner--info');
    const m = el('div', 'ciyu-banner-main');
    m.append(el('span', 'ciyu-spinner'), el('span', undefined, props.readingTransBatchProgressText));
    prog.appendChild(m);
    wrap.appendChild(prog);
  }

  // 若尚未下载当前级别的阅读译文对照库 → 展示苹果风一键下载卡片（与离线听力一致）
  if (!props.readingTransInstalled || !props.readingTranslation) {
    const emptyCard = el('div', 'ciyu-surface ciyu-pc-trans-empty');
    const iconWrap = el('div', 'ciyu-state-icon');
    iconWrap.appendChild(createIcon('languages', 'lg'));
    emptyCard.append(
      iconWrap,
      el('h4', 'ciyu-pc-trans-empty-title', `下载${levelLabel}完整文章翻译对照库`),
      el(
        'p',
        'ciyu-pc-trans-empty-desc',
        `像离线听力一样，一键将全部 ${totalCount} 套${levelLabel}真题阅读（选词填空 + 段落匹配 + 仔细阅读）的完整逐段精译导入本地库，右侧秒开对照，也支持随时一键删除释放空间。`
      )
    );
    const dlBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    dlBtn.type = 'button';
    dlBtn.disabled = Boolean(busy);
    dlBtn.append(
      createIcon('download', 'sm'),
      el(
        'span',
        undefined,
        busy === 'downloading'
          ? '正在导入阅读译文库…'
          : `一键下载${levelLabel}阅读译文库（${totalCount} 套）`
      )
    );
    dlBtn.addEventListener('click', () =>
      callbacks.onBatchDownloadReadingTranslations?.(isCet4 ? 'cet4' : 'cet6')
    );
    emptyCard.appendChild(dlBtn);
    wrap.appendChild(emptyCard);
    return wrap;
  }

  const rTrans = props.readingTranslation;

  // 顶部控制栏：仅译文 / 中英对照 + 打开笔记 / 一键删除译文库
  const ctrlBar = el('div', 'ciyu-pc-trans-bar');
  const dispSeg = el('div', 'ciyu-bc-mode-seg');
  const zhOnlyBtn = el(
    'button',
    state.translationDisplayMode === 'zh' ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
    '仅译文'
  );
  zhOnlyBtn.type = 'button';
  zhOnlyBtn.title = '左侧已有英文原文，右侧只看中文译文更清爽';
  zhOnlyBtn.addEventListener('click', () => {
    state.translationDisplayMode = 'zh';
    render();
  });
  const biBtn = el(
    'button',
    state.translationDisplayMode === 'bilingual' ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
    '中英对照'
  );
  biBtn.type = 'button';
  biBtn.title = '每段同时展示英文原文与中文译文';
  biBtn.addEventListener('click', () => {
    state.translationDisplayMode = 'bilingual';
    render();
  });
  dispSeg.append(zhOnlyBtn, biBtn);

  const rightActs = el('div', 'ciyu-pc-trans-acts');
  if (rTrans.notePath && callbacks.onOpenLocalNote) {
    const noteBtn = el('button', 'ciyu-mini-btn', '译文笔记');
    noteBtn.type = 'button';
    noteBtn.title = rTrans.notePath;
    noteBtn.addEventListener('click', () => callbacks.onOpenLocalNote?.(rTrans.notePath!));
    rightActs.appendChild(noteBtn);
  }
  let uninstallConfirmBar: HTMLElement | null = null;
  if (callbacks.onBatchUninstallReadingTranslations) {
    const confirmBar = el('div', 'ciyu-confirm-bar');
    confirmBar.setAttribute('role', 'alert');
    confirmBar.hidden = true;
    confirmBar.appendChild(
      el(
        'span',
        'ciyu-confirm-bar-text',
        `确认删除全部 ${installedCount} 套${levelLabel}本地阅读译文？（可随时重新离线下载）`
      )
    );
    const confirmActs = el('div', 'ciyu-confirm-bar-actions');
    const cancelDelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
    cancelDelBtn.type = 'button';
    cancelDelBtn.addEventListener('click', () => {
      confirmBar.hidden = true;
    });
    const okDelBtn = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', '确认删除');
    okDelBtn.type = 'button';
    okDelBtn.addEventListener('click', () => {
      confirmBar.hidden = true;
      callbacks.onBatchUninstallReadingTranslations?.(isCet4 ? 'cet4' : 'cet6');
    });
    confirmActs.append(cancelDelBtn, okDelBtn);
    confirmBar.appendChild(confirmActs);
    uninstallConfirmBar = confirmBar;

    // 破坏性「一键删除库」收纳进 ••• 菜单并串联内联二次确认条，彻底杜绝误触秒删
    const moreTransBtn = el('button', 'ciyu-icon-btn');
    moreTransBtn.type = 'button';
    moreTransBtn.disabled = Boolean(busy);
    moreTransBtn.title = '阅读译文库管理';
    moreTransBtn.setAttribute('aria-label', '阅读译文库管理');
    moreTransBtn.setAttribute('aria-haspopup', 'menu');
    moreTransBtn.appendChild(createIcon('more-horizontal', 'sm'));
    moreTransBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const mItems: AppleMenuItem[] = [
        {
          label: `一键删除${levelLabel}阅读译文库`,
          subtitle: `移除全部 ${installedCount} 套本地译文文件（可随时重新离线下载）`,
          icon: 'trash-2',
          destructive: true,
          onSelect: () => {
            confirmBar.hidden = false;
          },
        },
      ];
      toggleAppleMenu(moreTransBtn, mItems, { align: 'right', minWidth: 232, ariaLabel: '阅读译文库管理' });
    });
    rightActs.appendChild(moreTransBtn);
  }
  ctrlBar.append(dispSeg, rightActs);
  wrap.appendChild(ctrlBar);
  if (uninstallConfirmBar) wrap.appendChild(uninstallConfirmBar);

  const list = el('div', 'ciyu-pc-trans-list');

  if (sec === 'banked') {
    const enParas = paper.bankedCloze.paragraphsWithBlanks.map((p, i) =>
      i === 0 ? stripBankedDirections(p) : p
    );
    const count = Math.max(enParas.length, rTrans.banked.length);
    for (let i = 0; i < count; i++) {
      const card = el('article', 'ciyu-pc-trans-card');
      card.appendChild(el('span', 'ciyu-pc-trans-tag', `第 ${i + 1} 段`));
      if (state.translationDisplayMode === 'bilingual' && enParas[i]) {
        card.appendChild(el('p', 'ciyu-pc-trans-en ciyu-selectable-prose', enParas[i]));
      }
      const zh = rTrans.banked[i] || '（该段译文暂缺）';
      const zhEl = el('p', 'ciyu-pc-trans-zh');
      // 高亮空号 〔26〕–〔35〕 方便核对
      for (const part of zh.split(/(〔\d+〕)/gu)) {
        if (/^〔\d+〕$/u.test(part)) {
          zhEl.appendChild(el('span', 'ciyu-pc-blank-chip', part));
        } else {
          zhEl.appendChild(document.createTextNode(part));
        }
      }
      card.appendChild(zhEl);
      list.appendChild(card);
    }
  } else if (sec === 'matching') {
    const zhByLetter = new Map(rTrans.matching.map((m) => [m.letter, m.zh]));
    for (const p of paper.matching.paragraphs) {
      const card = el('article', 'ciyu-pc-trans-card');
      const head = el('div', 'ciyu-pc-trans-card-head');
      const letterBtn = el('button', 'ciyu-pc-trans-letter-btn', `段落 ${p.letter}`);
      letterBtn.type = 'button';
      letterBtn.title = `点击将左侧原文定位到段落 ${p.letter}`;
      letterBtn.addEventListener('click', () =>
        callbacks.onScrollLeftToParagraph?.('matching', p.letter)
      );
      head.appendChild(letterBtn);
      card.appendChild(head);
      if (state.translationDisplayMode === 'bilingual') {
        card.appendChild(el('p', 'ciyu-pc-trans-en ciyu-selectable-prose', p.text));
      }
      card.appendChild(
        el('p', 'ciyu-pc-trans-zh', zhByLetter.get(p.letter) || '（该段译文暂缺）')
      );
      list.appendChild(card);
    }
  } else {
    paper.carefulReading.passages.forEach((psg, pIdx) => {
      const groupHead = el('div', 'ciyu-pc-passage-qhead');
      groupHead.appendChild(el('strong', 'ciyu-settings-title', psg.title));
      if (callbacks.onScrollLeftToParagraph) {
        const locBtn = el('button', 'ciyu-mini-btn', '定位左侧文章');
        locBtn.type = 'button';
        locBtn.addEventListener('click', () =>
          callbacks.onScrollLeftToParagraph?.('careful', String(pIdx))
        );
        groupHead.appendChild(locBtn);
      }
      list.appendChild(groupHead);
      const zhParas = rTrans.careful[pIdx]?.paragraphs || [];
      const count = Math.max(psg.paragraphs.length, zhParas.length);
      for (let i = 0; i < count; i++) {
        const card = el('article', 'ciyu-pc-trans-card');
        card.appendChild(el('span', 'ciyu-pc-trans-tag', `第 ${i + 1} 段`));
        if (state.translationDisplayMode === 'bilingual' && psg.paragraphs[i]) {
          card.appendChild(el('p', 'ciyu-pc-trans-en ciyu-selectable-prose', psg.paragraphs[i]));
        }
        card.appendChild(el('p', 'ciyu-pc-trans-zh', zhParas[i] || '（该段译文暂缺）'));
        list.appendChild(card);
      }
    });
  }

  wrap.appendChild(list);
  return wrap;
}
