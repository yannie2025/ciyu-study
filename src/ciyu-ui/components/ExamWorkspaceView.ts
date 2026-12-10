import { el, applyCssProps } from '../dom';
import { createIcon } from '../icons';
import { toggleAppleMenu, type AppleMenuItem } from './AppleMenu';
import { buildExamWritingGraderCard } from './ExamWritingGrader';
import { attachLiquidLens } from './LiquidSegmented';
import { openListeningRingsModal } from './ListeningRingsModal';
import type {
  Cet6AudioAvailability,
  Cet6PaperStatus,
  ExamChoiceQuestion,
  ExamIndexFilter,
  ExamPaperSectionId,
  ExamWorkspaceCallbacks,
  ExamWorkspaceProps,
  MistakeQuestionType,
  UIComponentHandle,
} from '../types';

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function statusTag(status: Cet6PaperStatus): { label: string; cls: string } {
  switch (status) {
    case 'downloaded':
      return { label: '已导入', cls: 'ciyu-badge ciyu-badge--ok' };
    case 'downloading':
      return { label: '导入中…', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'error':
      return { label: '下载失败', cls: 'ciyu-badge ciyu-badge--error' };
    case 'not_downloaded':
    default:
      return { label: '未导入', cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

function audioTag(audio: Cet6AudioAvailability): { label: string; cls: string } {
  switch (audio) {
    case 'local_ready':
      return { label: '听力就绪', cls: 'ciyu-badge ciyu-badge--accent' };
    case 'link_only':
      return { label: '在线音频', cls: 'ciyu-badge ciyu-badge--neutral' };
    case 'unverified_transcript':
      return { label: '原文待核对', cls: 'ciyu-badge ciyu-badge--warn' };
    case 'audio_error':
      return { label: '音频异常', cls: 'ciyu-badge ciyu-badge--error' };
    case 'no_audio':
    default:
      return { label: '无听力音频', cls: 'ciyu-badge ciyu-badge--neutral' };
  }
}

const TOC_ITEMS: ReadonlyArray<{ id: ExamPaperSectionId; label: string }> = [
  { id: 'writing', label: '写作' },
  { id: 'listening', label: '听力' },
  { id: 'banked', label: '选词填空' },
  { id: 'matching', label: '段落匹配' },
  { id: 'careful', label: '仔细阅读' },
  { id: 'translation', label: '翻译' },
  { id: 'answers', label: '参考答案' },
];

type BankedPosTag = 'n.' | 'v.' | 'adj.' | 'adv.';
type BankedPosFilter = 'all' | BankedPosTag;

interface BankedBlankCue {
  targetPos: BankedPosFilter;
  label: string;
  reason: string;
}

function stripBankedDirectionsBoilerplate(paragraph: string): string {
  const raw = String(paragraph || '').trim();
  if (!raw) return '';
  // 清洗上游试卷解析时偶发混入第一段开头的 Directions 模板句
  const cleaned = raw.replace(
    /^(?:directions\s*:\s*)?(?:in this section[\s\S]{0,260}?)?select one word for each blank[\s\S]{0,520}?(?:more than once|only once)\.\s*/iu,
    ''
  );
  return cleaned.trim() || raw;
}

function splitBankedSentences(paragraph: string): string[] {
  const raw = String(paragraph || '').trim();
  if (!raw) return [];
  const ABBR = /(?:Mr|Mrs|Ms|Dr|Prof|Jr|Sr|St|vs|etc|e\.g|i\.e|U\.S|U\.K|No|Fig|Vol)\.$/u;
  const out: string[] = [];
  let buf = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    buf += ch;
    if ((ch === '.' || ch === '!' || ch === '?') && i + 1 < raw.length) {
      let nextIdx = i + 1;
      while (nextIdx < raw.length && /["”'’)\]]/u.test(raw[nextIdx])) {
        buf += raw[nextIdx];
        i = nextIdx;
        nextIdx++;
      }
      if (nextIdx < raw.length && /\s/u.test(raw[nextIdx])) {
        const trimmed = buf.trim();
        if (ch === '.' && (ABBR.test(trimmed) || /\b[A-Z]\.$/u.test(trimmed))) continue;
        out.push(trimmed);
        buf = '';
      }
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.length ? out : [raw];
}

function inferBankedPosFallback(word: string): BankedPosTag[] {
  const w = String(word || '').trim().toLowerCase();
  if (!/^[a-z-]+$/u.test(w)) return [];
  if (w.endsWith('ly') && w.length > 4) return ['adv.'];
  if (/(?:tion|sion|ment|ness|ity|ship|ance|ence|ism|ist)$/u.test(w)) return ['n.'];
  if (/(?:ous|ive|ful|less|able|ible|al|ic)$/u.test(w)) return ['adj.'];
  if (/(?:ize|ise|ify|ate)$/u.test(w)) return ['v.'];
  if (/(?:ed|ing)$/u.test(w)) return ['v.', 'adj.'];
  return [];
}

function analyzeBlankCueLocal(sentenceWithBlank: string, blankNumber: number): BankedBlankCue {
  const text = String(sentenceWithBlank || '');
  const markerRe = new RegExp(`(?:〔${blankNumber}〕|\\(${blankNumber}\\)|__${blankNumber}__)`, 'u');
  const m = markerRe.exec(text);
  if (!m) {
    return {
      targetPos: 'all',
      label: '结合主谓结构判断词性',
      reason: '先找本句主语和谓语动词，再看空格充当的语法成分。',
    };
  }
  const before = text.slice(0, m.index).trim();
  const after = text.slice(m.index + m[0].length).trim();
  const prevWords = (before.match(/[A-Za-z'’-]+/gu) || []).map((w) => w.toLowerCase());
  const nextWords = (after.match(/[A-Za-z'’-]+/gu) || []).map((w) => w.toLowerCase());
  const prev1 = prevWords[prevWords.length - 1] || '';
  const prev2 = prevWords[prevWords.length - 2] || '';
  const next1 = nextWords[0] || '';
  const nextChar = after.charAt(0);
  const atStart = prevWords.length === 0;

  const MODALS = new Set(['can', 'could', 'may', 'might', 'must', 'shall', 'should', 'will', 'would', 'do', 'does', 'did', 'cannot', "don't", "doesn't", "didn't", "won't", "can't", "shouldn't"]);
  const DETS = new Set(['a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'some', 'any', 'each', 'every', 'many', 'much', 'several', 'such', 'no']);
  const BE_VERBS = new Set(['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being']);
  const LINK_VERBS = new Set(['become', 'becomes', 'became', 'remain', 'remains', 'remained', 'seem', 'seems', 'seemed', 'appear', 'appears', 'feel', 'feels', 'felt', 'look', 'looks', 'grow', 'grew', 'stay', 'stays']);
  const DEGREE_ADVS = new Set(['very', 'so', 'quite', 'rather', 'more', 'most', 'less', 'least', 'extremely', 'highly', 'increasingly', 'particularly', 'especially', 'too', 'fairly', 'remarkably']);
  const PREPS = new Set(['of', 'in', 'on', 'at', 'for', 'with', 'without', 'by', 'from', 'about', 'into', 'onto', 'through', 'during', 'between', 'among', 'under', 'over', 'against', 'toward', 'towards', 'as']);
  const HAVE_VERBS = new Set(['have', 'has', 'had', 'having']);

  if (atStart && nextChar === ',') {
    return { targetPos: 'adv.', label: '大概率缺副词 (adv.)', reason: '句首紧跟逗号，多为修饰整句的副词。' };
  }
  if (prev1 === 'to' && !PREPS.has(next1) && next1 && !DETS.has(next1)) {
    return { targetPos: 'v.', label: '大概率缺动词原形 (v.)', reason: 'to 不定式后常接动词原形（若后接介词短语也可能为名词）。' };
  }
  if (MODALS.has(prev1) || (prev1 === 'not' && MODALS.has(prev2))) {
    return { targetPos: 'v.', label: '大概率缺动词原形 (v.)', reason: `情态/助动词「${MODALS.has(prev1) ? prev1 : prev2}」后优先填动词原形。` };
  }
  if (HAVE_VERBS.has(prev1) || (prev1 === 'not' && HAVE_VERBS.has(prev2))) {
    return { targetPos: 'v.', label: '大概率缺过去分词 (v.-ed)', reason: 'have/has/had 后常接过去分词构成完成时。' };
  }
  if (BE_VERBS.has(prev1) && ['by', 'to', 'with', 'in', 'as', 'from'].includes(next1)) {
    return { targetPos: 'v.', label: '大概率缺过去分词 / 形容词', reason: `「${prev1} + 空 + ${next1}」常见被动语态或系表固定搭配。` };
  }
  if (DEGREE_ADVS.has(prev1) || LINK_VERBS.has(prev1) || BE_VERBS.has(prev1)) {
    return { targetPos: 'adj.', label: '大概率缺形容词 (adj.)', reason: `「${prev1}」后常接形容词作表语或定语（若后已有形容词则选副词）。` };
  }
  if (DETS.has(prev1)) {
    const ends = !next1 || PREPS.has(next1) || ['and', 'or', 'but', 'that', 'which', 'who', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'can', 'will', 'would'].includes(next1) || /[,.;:!?]/u.test(nextChar);
    if (ends) {
      return { targetPos: 'n.', label: '大概率缺名词 (n.)', reason: `限定词「${prev1}」后且紧跟介词/谓语/标点，必为中心名词。` };
    }
    return { targetPos: 'adj.', label: '缺形容词 (adj.) 或名词 (n.)', reason: `位于「${prev1}」与「${next1}」之间：若后词是名词则填形容词修饰它。` };
  }
  if (PREPS.has(prev1)) {
    const endsAfter =
      !next1 ||
      PREPS.has(next1) ||
      ['and', 'or', 'but', 'that', 'which', 'who', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'can', 'will', 'would'].includes(next1) ||
      /[,.;:!?]/u.test(nextChar);
    if (!endsAfter) {
      return {
        targetPos: 'adj.',
        label: '大概率缺形容词 (adj.) 或名词',
        reason: `介词「${prev1}」与「${next1}」之间，常填形容词修饰后面名词（如 into active inquiry）。`,
      };
    }
    return { targetPos: 'n.', label: '大概率缺名词 (n.) 或动名词', reason: `介词「${prev1}」后需接名词性成分或 -ing 动名词作宾语。` };
  }
  if (prev1 && /(?:ed|ing)$/u.test(next1) && !DETS.has(prev1)) {
    return { targetPos: 'adv.', label: '大概率缺副词 (adv.)', reason: `位于动词/分词「${next1}」前，常填副词修饰动作或状态。` };
  }
  return {
    targetPos: 'all',
    label: '先判主谓结构定词性',
    reason: `前词「${prev1 || '句首'}」· 后词「${next1 || '句末'}」：先找本句谓语动词，再定空缺成分。`,
  };
}

/**
 * 二、真题索引与忠实原卷阅读做题（ExamWorkspaceView）
 * - 真题索引：展示库内可点击真题索引、状态筛选、直达试卷与精听；
 * - 忠实原卷：严格保留写作 → 听力（内置在线播放器 + 独立下载全文/音频） → 选词填空（原空号 + 词库）
 *   → 段落匹配（段落字母 A–I） → 仔细阅读（题随文后） → 翻译 → 默认折叠参考答案/解析/译文；
 * - 每道题分配稳定 Obsidian 块 ID（#^blockId），附低干扰「加入错题 / 查看错题记录」双向段落跳转。
 */
export function createExamWorkspaceView(
  initialProps: ExamWorkspaceProps,
  callbacks: ExamWorkspaceCallbacks = {}
): UIComponentHandle<ExamWorkspaceProps> {
  let props = initialProps;
  let lastScrolledBlockId: string | null = null;
  let pendingJumpSection: ExamPaperSectionId | null =
    initialProps.mode === 'paper' && initialProps.activeSection && initialProps.activeSection !== 'writing'
      ? initialProps.activeSection
      : null;
  let closeRingsModal: (() => void) | null = null;
  const eliminatedOptions = new Set<string>();
  // 选词填空（Banked Cloze）交互工作台状态
  let bankedStudyMode = false;
  let bankedBankSide: 'left' | 'right' = (() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('ciyu-bc-bank-side') : null;
      return saved === 'left' ? 'left' : 'right';
    } catch {
      return 'right';
    }
  })();
  let activeBankedNo: number | null = null;
  let bankedPosFilter: BankedPosFilter = 'all';
  let peekedBankWordKey: string | null = null;
  const eliminatedBankWords = new Set<string>();
  let bankedCollectOpen = false;
  const bankedCollectSelected = new Set<string>();
  let bankedMistakesExpanded: boolean | null = null;
  let lastActivePaperId: string | null = initialProps.activePaper?.paperId ?? null;

  // 防误清空（二次轻触确认）& 漏题判分确认条 & 匹配/仔细阅读单栏键盘流状态
  let armedResetKey: string | null = null;
  let armedResetTimer: number | null = null;
  let pendingGradeConfirm: { scope: 'all' | 'banked' | 'matching' | 'careful'; missingCount: number; firstMissingNo: number | null } | null = null;
  let focusedStandaloneQNo: number | null = null;

  function armResetConfirm(key: string): void {
    if (armedResetTimer !== null) window.clearTimeout(armedResetTimer);
    armedResetKey = key;
    armedResetTimer = window.setTimeout(() => {
      armedResetTimer = null;
      if (armedResetKey === key) {
        armedResetKey = null;
        render();
      }
    }, 3500);
    render();
  }

  function clearArmedReset(): void {
    if (armedResetTimer !== null) {
      window.clearTimeout(armedResetTimer);
      armedResetTimer = null;
    }
    armedResetKey = null;
  }

  function scrollToQuestionNumber(qNo: number): void {
    if (!props.activePaper) return;
    const blockId = `cet6-${props.activePaper.paperId}-q${qNo}`;
    let target = host.querySelector<HTMLElement>(`[data-block-id="${blockId}"]`);
    if (!target) {
      target = host.querySelector<HTMLElement>(`[data-blank-no="${qNo}"]`);
    }
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('ciyu-block-highlight');
      scheduleTimer(() => target?.classList.remove('ciyu-block-highlight'), 1600);
    }
  }

  // 原卷内嵌听力播放器实时 DOM 引用（支持可拖动进度条 + 0.05ms 原地刷新，杜绝每秒重建整卷 DOM）
  let embedScrubActive = false;
  let embedScrubCleanup: (() => void) | null = null;
  let embedAudioBarEl: HTMLElement | null = null;
  let embedPlayBtnEl: HTMLButtonElement | null = null;
  let embedBarEl: HTMLElement | null = null;
  let embedFillEl: HTMLElement | null = null;
  let embedThumbEl: HTMLElement | null = null;
  let embedCurTimeEl: HTMLElement | null = null;
  let embedDurTimeEl: HTMLElement | null = null;
  let embedDurationSec = 1500;

  function cancelEmbedScrub(): void {
    embedScrubActive = false;
    embedScrubCleanup?.();
    embedScrubCleanup = null;
  }

  function applyEmbedScrubVisual(curSec: number, totSec: number): void {
    const safeDur = Math.max(1, totSec || 1);
    const clamped = Math.max(0, Math.min(safeDur, curSec || 0));
    const pct = `${((clamped / safeDur) * 100).toFixed(2)}%`;
    if (embedFillEl) embedFillEl.style.width = pct;
    if (embedThumbEl) embedThumbEl.style.left = pct;
    if (embedBarEl) {
      embedBarEl.setAttribute('aria-valuemax', String(Math.round(safeDur)));
      embedBarEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
    }
    if (embedCurTimeEl) embedCurTimeEl.textContent = formatClock(clamped);
    if (embedDurTimeEl) embedDurTimeEl.textContent = totSec > 0 ? formatClock(totSec) : '--:--';
  }

  function patchEmbeddedAudioInPlace(): void {
    const listening = props.activePaper?.listening;
    if (!listening) return;
    const playing = Boolean(listening.playing);
    const curSec = listening.currentTimeSec ?? 0;
    const totSec = listening.durationSec ?? 0;
    embedDurationSec = totSec > 0 ? totSec : 1500;
    if (embedAudioBarEl) embedAudioBarEl.dataset.playing = String(playing);
    if (embedPlayBtnEl) {
      embedPlayBtnEl.title = playing ? '暂停听力' : '播放听力';
      embedPlayBtnEl.setAttribute('aria-pressed', String(playing));
      embedPlayBtnEl.replaceChildren(createIcon(playing ? 'pause-solid' : 'play-solid', 'md'));
    }
    if (embedBarEl && !embedScrubActive) {
      applyEmbedScrubVisual(curSec, totSec);
    }
  }

  const disposableTimers = new Set<number>();
  let scrollSpyCleanup: (() => void) | null = null;
  let tocLensCleanup: (() => void) | null = null;
  let scrollSpyPausedUntil = 0;

  function scheduleTimer(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      disposableTimers.delete(id);
      fn();
    }, ms);
    disposableTimers.add(id);
    return id;
  }

  function clearAllTimers(): void {
    for (const id of disposableTimers) window.clearTimeout(id);
    disposableTimers.clear();
  }

  function findPaperScroller(elRef: HTMLElement): HTMLElement | null {
    let scroller: HTMLElement | null = elRef.closest<HTMLElement>(
      '.ciyu-wide-study-body, .ciyu-sidebar-body'
    );
    if (scroller && scroller.scrollHeight <= scroller.clientHeight + 4) {
      scroller = null;
    }
    if (!scroller) {
      let cur = elRef.parentElement;
      while (cur) {
        const oy = typeof getComputedStyle === 'function' ? getComputedStyle(cur).overflowY : '';
        if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 4) {
          scroller = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }
    return scroller;
  }

  function scrollToPaperSection(sectionId: ExamPaperSectionId): void {
    const target = host.querySelector<HTMLElement>(`[data-paper-section="${sectionId}"]`);
    if (!target) return;
    scrollSpyPausedUntil = Date.now() + 520;
    // 定位真实可滚动的外层容器（宽屏主阅读区、右侧栏或预览主容器），避开吸顶目录栏遮挡标题
    const scroller = findPaperScroller(target);
    const tocEl =
      host.querySelector<HTMLElement>('.ciyu-paper-jumper-wrap') ??
      host.querySelector<HTMLElement>('.ciyu-paper-jumper');
    const stickyOffset = tocEl ? Math.ceil(tocEl.getBoundingClientRect().height) + 8 : 56;
    if (scroller) {
      const computeNextTop = () => {
        const sRect = scroller!.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        return Math.max(0, scroller!.scrollTop + (tRect.top - sRect.top) - stickyOffset);
      };
      const targetTop = computeNextTop();
      const distance = Math.abs(targetTop - scroller.scrollTop);
      // 跨越大段（如从写作越过 25 道听力题跳到选词填空）直接精准到位，避免长距离平滑滚动被中途重绘打断
      scroller.scrollTo?.({
        top: targetTop,
        behavior: distance > 1200 ? 'auto' : 'smooth',
      });
      // 滚停后二次校准，保证标题紧贴吸顶目录正下方
      scheduleTimer(() => {
        if (!target.isConnected || !scroller?.isConnected) return;
        const sRect = scroller.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        const drift = tRect.top - sRect.top - stickyOffset;
        if (Math.abs(drift) > 8) {
          scroller.scrollTo?.({
            top: Math.max(0, scroller.scrollTop + drift),
            behavior: 'auto',
          });
        }
      }, distance > 1200 ? 60 : 280);
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function emitPaperFocusSync(
    section: ExamPaperSectionId,
    extra?: { carefulPassageIdx?: number; matchLetter?: string; blankNo?: number }
  ): void {
    if (props.dualPaneRole !== 'passage' || !props.activePaper) return;
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') {
      return;
    }
    window.dispatchEvent(
      new CustomEvent('ciyu:paper-focus-sync', {
        detail: {
          paperId: props.activePaper.paperId,
          section,
          ...extra,
        },
      })
    );
  }

  function scrollToAnchorElement(section: string, anchorKey?: string, onlyIfOutOfView = false): void {
    scrollSpyPausedUntil = Date.now() + 650;
    let target: HTMLElement | null = null;
    if (section === 'matching' && anchorKey) {
      target = host.querySelector<HTMLElement>(`[data-match-letter="${anchorKey}"]`);
    } else if (section === 'careful' && anchorKey !== undefined) {
      target = host.querySelector<HTMLElement>(`[data-careful-passage="${anchorKey}"]`);
    } else if (section === 'banked' && anchorKey) {
      target = host.querySelector<HTMLElement>(`[data-blank-no="${anchorKey}"]`);
    } else if (section === 'listening' && anchorKey && props.activePaper) {
      target = host.querySelector<HTMLElement>(
        `[data-block-id="cet6-${props.activePaper.paperId}-q${anchorKey}"]`
      );
    }
    if (!target) {
      if (!onlyIfOutOfView) {
        scrollToPaperSection(section as ExamPaperSectionId);
      }
      return;
    }
    if (onlyIfOutOfView) {
      const scroller = findPaperScroller(target);
      const sRect = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const tRect = target.getBoundingClientRect();
      if (tRect.top >= sRect.top + 56 && tRect.bottom <= sRect.bottom - 24) {
        return;
      }
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('ciyu-block-highlight');
    scheduleTimer(() => target?.classList.remove('ciyu-block-highlight'), 1400);
  }

  const onAnchorEvent = (ev: Event) => {
    if (props.dualPaneRole !== 'passage' || props.mode !== 'paper') return;
    const detail = (
      ev as CustomEvent<{ section?: string; anchorKey?: string; onlyIfOutOfView?: boolean }>
    ).detail;
    if (!detail?.section) return;
    scrollToAnchorElement(detail.section, detail.anchorKey, Boolean(detail.onlyIfOutOfView));
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('ciyu:scroll-paper-anchor', onAnchorEvent);
  }

  const root = el('section', 'ciyu-exam-workspace');

  const searchCapsule = el('div', 'ciyu-glass ciyu-search-capsule');
  applyCssProps(searchCapsule, { 'min-height': '36px' });
  const sIcon = createIcon('search', 'sm');
  sIcon.classList.add('ciyu-search-icon');
  const searchInput = el('input', 'ciyu-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = '按年份、月份或套卷筛选…';
  searchInput.addEventListener('input', () => callbacks.onSearchChange?.(searchInput.value));
  searchCapsule.append(sIcon, searchInput);

  const host = el('div', 'ciyu-exam-workspace');
  root.appendChild(host);

  root.addEventListener('mouseup', () => {
    const doc = root.ownerDocument;
    const sel = doc.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString().trim();
    if (!text || text.length > 240) return;
    const anchorNode = sel.anchorNode;
    const anchorEl = anchorNode?.nodeType === 1 ? (anchorNode as Element) : anchorNode?.parentElement;
    if (!anchorEl || !anchorEl.closest('.ciyu-selectable-prose')) return;
    const contextText = anchorEl.closest('.ciyu-selectable-prose')?.textContent?.trim() ?? text;
    const rect = sel.rangeCount > 0 ? sel.getRangeAt(0).getBoundingClientRect() : undefined;
    callbacks.onLookupSelection?.(text, contextText, rect);
  });

  /** 渲染每题右上角低干扰「加入错题」或「查看错题记录（双向块跳转）」 */
  function createMistakeActionControl(params: {
    paperId: string;
    questionNumber: number;
    blockId: string;
    questionType: MistakeQuestionType;
    stemPreview: string;
    myAnswer: string;
    correctAnswer: string;
    options?: Array<{ key: string; text: string }>;
    confidenceMismatch?: 'high_conf_wrong' | 'low_conf_lucky' | 'low_conf_wrong';
  }): HTMLElement {
    const existing = props.mistakeByQuestion[params.questionNumber];
    if (existing) {
      const linkBtn = el('button', 'ciyu-mistake-chip ciyu-mistake-chip--saved');
      linkBtn.type = 'button';
      linkBtn.title = `Obsidian 双向块链接：${existing.mistakeWikiLink}`;
      linkBtn.append(
        createIcon('flag', 'sm'),
        el('span', undefined, '查看错题记录'),
        createIcon('arrow-up-right', 'sm')
      );
      linkBtn.addEventListener('click', () => callbacks.onViewMistakeRecord?.(existing));
      return linkBtn;
    }

    const addBtn = el('button', 'ciyu-mistake-chip');
    addBtn.type = 'button';
    addBtn.title = `加入错题本（绑定块 #^${params.blockId}）`;
    addBtn.append(createIcon('plus', 'sm'), el('span', undefined, '加入错题'));
    addBtn.addEventListener('click', () => callbacks.onAddQuestionToMistakes?.(params));
    return addBtn;
  }

  function createUncertainToggle(questionNumber: number): HTMLButtonElement {
    const isUncertain = (props.uncertainQuestions ?? []).includes(questionNumber);
    const btn = el(
      'button',
      isUncertain ? 'ciyu-uncertain-chip ciyu-uncertain-chip--active' : 'ciyu-uncertain-chip'
    );
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isUncertain));
    btn.title = isUncertain
      ? '已标记为「拿不准」（交卷后若蒙对将自动触发预警）'
      : '做题拿不准或靠猜时点一下，交卷后自动揪出「蒙对假会题」';
    btn.append(createIcon('flag', 'sm'), el('span', undefined, isUncertain ? '拿不准' : '拿不准'));
    btn.addEventListener('click', () => callbacks.onToggleUncertainQuestion?.(questionNumber));
    return btn;
  }

  function renderChoiceQuestion(
    paperId: string,
    q: ExamChoiceQuestion,
    qType: MistakeQuestionType,
    twoColOptions = false
  ): HTMLLIElement {
    const isTarget = props.highlightedQuestionBlockId === q.blockId;
    const isUncertain = (props.uncertainQuestions ?? []).includes(q.number);
    const isQuestionGraded = Boolean(
      props.graded ||
        (qType === 'careful_reading' && (props.checkedSections?.includes('careful') ?? false))
    );
    const isHighConfWrong = Boolean(
      isQuestionGraded && q.selectedKey && q.selectedKey !== q.answerKey && !isUncertain
    );
    const isLuckyGuess = Boolean(
      isQuestionGraded && q.selectedKey && q.selectedKey === q.answerKey && isUncertain
    );
    const qItem = el(
      'li',
      isTarget ? 'ciyu-question-item ciyu-block-highlight' : 'ciyu-question-item'
    );
    qItem.dataset.blockId = q.blockId;
    qItem.id = q.blockId;

    const headRow = el('div', 'ciyu-question-head-row');
    const stem = el('p', 'ciyu-question-stem ciyu-selectable-prose', `${q.number}. ${q.stem}`);

    const qTrans = props.questionTranslations?.[q.blockId];
    const showTrans = Boolean(qTrans?.visible && qTrans?.status === 'ready');
    const loadingTrans = qTrans?.status === 'loading';
    const errorTrans = Boolean(qTrans?.visible && qTrans?.status === 'error');

    const rightMeta = el('div', 'ciyu-paper-actions');
    if (isHighConfWrong) {
      rightMeta.appendChild(
        el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--hyper', '高信心误判 · 重点对比')
      );
    } else if (isLuckyGuess) {
      rightMeta.appendChild(
        el('span', 'ciyu-mismatch-pill ciyu-mismatch-pill--lucky', '蒙对预警 · 建议复盘')
      );
    }
    if (callbacks.onToggleUncertainQuestion) {
      rightMeta.appendChild(createUncertainToggle(q.number));
    }
    if (callbacks.onToggleQuestionTranslation) {
      const isBuiltIn = Boolean(qTrans?.builtIn);
      const transBtn = el(
        'button',
        showTrans
          ? 'ciyu-translate-chip ciyu-translate-chip--active'
          : loadingTrans
            ? 'ciyu-translate-chip ciyu-translate-chip--loading'
            : 'ciyu-translate-chip'
      );
      transBtn.type = 'button';
      transBtn.disabled = loadingTrans;
      transBtn.setAttribute('aria-pressed', String(showTrans));
      transBtn.title = showTrans
        ? '收起本题中文译文'
        : errorTrans
          ? '重新翻译本题与选项'
          : isBuiltIn
            ? '展开本题内置中文译文（离线秒开）'
            : '显示本题与选项中文翻译';
      transBtn.append(
        createIcon('languages', 'sm'),
        el(
          'span',
          undefined,
          loadingTrans
            ? '翻译中…'
            : showTrans
              ? isBuiltIn ? '隐藏' : '隐藏译文'
              : errorTrans
                ? '重试翻译'
                : isBuiltIn ? '译文' : '题目翻译'
        )
      );
      transBtn.addEventListener('click', () => callbacks.onToggleQuestionTranslation?.(q));
      rightMeta.appendChild(transBtn);
    }
    rightMeta.appendChild(
      createMistakeActionControl({
        paperId,
        questionNumber: q.number,
        blockId: q.blockId,
        questionType: qType,
        stemPreview: q.stem,
        myAnswer: q.selectedKey ?? '未作答',
        correctAnswer: q.answerKey,
        options: q.options.map((o) => ({ key: o.key, text: o.text })),
        confidenceMismatch: isLuckyGuess
          ? 'low_conf_lucky'
          : isHighConfWrong
            ? 'high_conf_wrong'
            : isUncertain && q.selectedKey && q.selectedKey !== q.answerKey
              ? 'low_conf_wrong'
              : undefined,
      })
    );
    headRow.append(stem, rightMeta);

    const optGrid = el(
      'div',
      twoColOptions ? 'ciyu-option-list ciyu-option-list--2col' : 'ciyu-option-list'
    );
    for (const opt of q.options) {
      const chosen = q.selectedKey === opt.key;
      const elimKey = `${paperId}:${q.number}:${opt.key}`;
      const eliminated = eliminatedOptions.has(elimKey);
      let cls = 'ciyu-option-btn ciyu-selectable-prose';
      if (eliminated && !chosen) cls += ' ciyu-option-btn--eliminated';
      if (isQuestionGraded && chosen && opt.key !== q.answerKey) {
        cls += ' ciyu-option-btn--wrong';
      } else if (isQuestionGraded && opt.key === q.answerKey) {
        cls += ' ciyu-option-btn--correct';
      }
      const optBtn = el('div', cls);
      optBtn.setAttribute('role', 'button');
      optBtn.tabIndex = 0;
      optBtn.setAttribute('aria-pressed', String(chosen));
      optBtn.title = eliminated ? '已排除（右键恢复 / 左键选择）' : '左键选择 · 右键划掉排除干扰项';
      const optBody = el('div', 'ciyu-option-body');
      optBody.appendChild(el('span', 'ciyu-option-en', opt.text));
      const optZh = showTrans ? qTrans?.optionsZh?.[opt.key] : undefined;
      if (optZh) {
        optBody.appendChild(el('span', 'ciyu-option-zh', optZh));
      }
      optBtn.append(
        el('span', 'ciyu-option-key', `${opt.key})`),
        optBody
      );
      optBtn.addEventListener('click', () => {
        const sel = root.ownerDocument.getSelection();
        if (sel && !sel.isCollapsed) return;
        eliminatedOptions.delete(elimKey);
        callbacks.onAnswerObjective?.(q.number, opt.key);
      });
      optBtn.addEventListener('contextmenu', (e) => {
        const sel = root.ownerDocument.getSelection();
        if (sel && !sel.isCollapsed) return;
        e.preventDefault();
        if (eliminatedOptions.has(elimKey)) {
          eliminatedOptions.delete(elimKey);
          optBtn.classList.remove('ciyu-option-btn--eliminated');
          optBtn.title = '左键选择 · 右键划掉排除干扰项';
        } else {
          eliminatedOptions.add(elimKey);
          optBtn.classList.add('ciyu-option-btn--eliminated');
          optBtn.title = '已排除（右键恢复 / 左键选择）';
        }
      });
      optBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          eliminatedOptions.delete(elimKey);
          callbacks.onAnswerObjective?.(q.number, opt.key);
        }
      });
      optGrid.appendChild(optBtn);
    }

    qItem.appendChild(headRow);
    if (showTrans && q.stem && qTrans?.stemZh) {
      qItem.appendChild(el('p', 'ciyu-question-stem-zh', qTrans.stemZh));
    }
    qItem.appendChild(optGrid);
    if (errorTrans && qTrans?.error) {
      qItem.appendChild(el('p', 'ciyu-question-trans-error', qTrans.error));
    }
    return qItem;
  }

  function renderIndex(): void {
    const allPapers = props.sessions.flatMap((s) => s.papers);
    const importedCount = allPapers.filter((p) => p.status === 'downloaded').length;

    // 苹果无框副顶栏：已导入进度 + 右侧「•••」UIMenu
    const topBar = el('div', 'ciyu-apple-subbar');
    const leftMeta = el('div', 'ciyu-apple-subbar-left');
    leftMeta.appendChild(
      el('span', 'ciyu-apple-subbar-meta', `已导入 ${importedCount} / ${allPapers.length} 套真题`)
    );

    const rightMeta = el('div', 'ciyu-apple-subbar-right');
    const idxMoreBtn = el('button', 'ciyu-apple-circle-btn');
    idxMoreBtn.type = 'button';
    idxMoreBtn.title = '索引笔记 · 错题本';
    idxMoreBtn.setAttribute('aria-haspopup', 'menu');
    idxMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
    idxMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menuItems: AppleMenuItem[] = [];
      if (props.indexNotePath) {
        menuItems.push({
          label: '打开真题索引笔记',
          subtitle: props.indexNotePath,
          icon: 'file-text',
          onSelect: () => callbacks.onOpenIndexNote?.(props.indexNotePath!),
        });
      }
      if (callbacks.onOpenMistakeBook) {
        menuItems.push({
          label: '打开错题本',
          subtitle: '查看与复盘全部已收集错题',
          icon: 'flag',
          onSelect: () => callbacks.onOpenMistakeBook?.(),
        });
      }
      if (callbacks.onBackToBank) {
        menuItems.push({
          label: '返回题库选卷',
          subtitle: '下载或管理更多历年真题',
          icon: 'arrow-left',
          onSelect: () => callbacks.onBackToBank?.(),
        });
      }
      if (menuItems.length > 0) {
        toggleAppleMenu(idxMoreBtn, menuItems, { align: 'right', minWidth: 244 });
      }
    });
    rightMeta.appendChild(idxMoreBtn);
    topBar.append(leftMeta, rightMeta);
    host.appendChild(topBar);

    const filterBar = el('div', 'ciyu-index-filter-bar');
    const filterNav = el('div', 'ciyu-apple-segmented');
    filterNav.setAttribute('role', 'tablist');
    const filters: Array<{ id: ExamIndexFilter; label: string }> = [
      { id: 'all', label: '全部' },
      { id: 'downloaded', label: '已导入' },
      { id: 'with_audio', label: '含听力' },
      { id: 'pending', label: '未导入' },
    ];
    const filterBtns: HTMLButtonElement[] = [];
    let activeFilterIdx = 0;
    filters.forEach((f, idx) => {
      const active = props.filter === f.id;
      if (active) activeFilterIdx = idx;
      const btn = el(
        'button',
        active ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
        f.label
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(active));
      filterBtns.push(btn);
      filterNav.appendChild(btn);
    });
    attachLiquidLens({
      container: filterNav,
      buttons: filterBtns,
      activeIndex: activeFilterIdx,
      cacheKey: 'cet6-index-filter',
      onSelect: (idx) => {
        const next = filters[idx]?.id;
        if (next && next !== props.filter) callbacks.onFilterChange?.(next);
      },
    });

    if (root.ownerDocument.activeElement !== searchInput && searchInput.value !== props.searchQuery) {
      searchInput.value = props.searchQuery;
    }
    filterBar.append(filterNav, searchCapsule);
    host.appendChild(filterBar);

    const table = el('ul', 'ciyu-surface ciyu-apple-inset-list');
    table.setAttribute('role', 'list');

    const q = props.searchQuery.trim().toLowerCase();
    const filtered = allPapers.filter((p) => {
      if (props.filter === 'downloaded' && p.status !== 'downloaded') return false;
      if (
        props.filter === 'with_audio' &&
        p.audioStatus !== 'local_ready' &&
        p.audioStatus !== 'link_only'
      ) {
        return false;
      }
      if (props.filter === 'pending' && p.status === 'downloaded') return false;
      if (q && !`${p.session} 第 ${p.setNumber} 套 ${p.title}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    for (const paper of filtered) {
      const canOpenRow = paper.status === 'downloaded';
      const row = el(
        'li',
        canOpenRow ? 'ciyu-apple-paper-row ciyu-apple-paper-row--clickable' : 'ciyu-apple-paper-row'
      );
      row.setAttribute('role', 'listitem');
      if (canOpenRow) {
        row.title = `点击打开「${paper.title}」`;
        row.addEventListener('click', (ev) => {
          if ((ev.target as HTMLElement | null)?.closest('button, input, label')) return;
          callbacks.onSelectPaper?.(paper.id);
        });
      }

      const main = el('div', 'ciyu-apple-paper-row-text');
      main.appendChild(
        el('span', 'ciyu-apple-paper-row-title', `${paper.session} · 第 ${paper.setNumber} 套`)
      );
      const st = statusTag(paper.status);
      const au = audioTag(paper.audioStatus);
      main.appendChild(
        el('span', 'ciyu-apple-paper-row-sub', `${st.label} · ${au.label}`)
      );

      const actions = el('div', 'ciyu-apple-paper-row-actions');
      if (paper.status === 'downloaded') {
        const readBtn = el('button', 'ciyu-apple-row-pill', '原卷');
        readBtn.type = 'button';
        readBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onSelectPaper?.(paper.id);
        });

        const listenBtn = el('button', 'ciyu-apple-row-icon-btn');
        listenBtn.type = 'button';
        listenBtn.title = '逐段精听与原文对照';
        listenBtn.appendChild(createIcon('headphones', 'sm'));
        listenBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onOpenPaperListening?.(paper.id);
        });

        actions.append(readBtn, listenBtn);

        if (paper.notePath) {
          const noteBtn = el('button', 'ciyu-apple-row-icon-btn ciyu-apple-row-icon-btn--ghost');
          noteBtn.type = 'button';
          noteBtn.title = '打开 Markdown 笔记';
          noteBtn.appendChild(createIcon('file-text', 'sm'));
          noteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            callbacks.onOpenLocalNote?.(paper.notePath!);
          });
          actions.appendChild(noteBtn);
        }
      } else {
        const dlBtn = el('button', 'ciyu-apple-row-pill', '去导入');
        dlBtn.type = 'button';
        dlBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (callbacks.onBackToBank) callbacks.onBackToBank();
          else callbacks.onOpenBatchDownloadModal?.();
        });
        actions.appendChild(dlBtn);
      }

      row.append(main, actions);
      table.appendChild(row);
    }

    host.appendChild(table);
  }

  function renderPaper(): void {
    const paper = props.activePaper;
    if (!paper) {
      renderIndex();
      return;
    }

    const allObjQuestions = [
      ...paper.listening.groups.flatMap((g) => g.questions),
      ...paper.bankedCloze.questions,
      ...paper.matching.questions,
      ...paper.carefulReading.passages.flatMap((p) => p.questions),
    ];
    const answered = allObjQuestions.filter((q) => Boolean(q.selectedKey));
    const wrongAnswered = answered.filter((q) => q.selectedKey !== q.answerKey);
    const uncertainSet = new Set(props.uncertainQuestions ?? []);
    const highConfWrong = wrongAnswered.filter((q) => !uncertainSet.has(q.number));
    const luckyGuesses = answered.filter((q) => q.selectedKey === q.answerKey && uncertainSet.has(q.number));

    // 1. 苹果原生无框原卷单行顶栏（左返回+标题，右进度+判分+「•••」UIMenu）
    const header = el('header', 'ciyu-apple-paper-head');
    const left = el('div', 'ciyu-apple-subbar-left');
    const backIdx = el('button', 'ciyu-nav-back-btn');
    backIdx.type = 'button';
    backIdx.append(createIcon('arrow-left', 'sm'), el('span', undefined, '索引'));
    backIdx.addEventListener('click', () => callbacks.onChangeMode?.('index'));
    left.append(backIdx, el('strong', 'ciyu-apple-paper-head-title', paper.title));

    const right = el('div', 'ciyu-apple-subbar-right');
    right.appendChild(
      el('span', 'ciyu-apple-subbar-meta', `${answered.length}/${allObjQuestions.length}`)
    );

    const openPaperRings = () => {
      const listeningWrongs = new Set<number>();
      for (const g of paper.listening.groups) {
        for (const q of g.questions) {
          if (q.selectedKey && q.answerKey && q.selectedKey !== q.answerKey) {
            listeningWrongs.add(q.number);
          }
        }
      }
      const listeningUncertain = new Set<number>(
        (props.uncertainQuestions ?? []).filter((n) => n >= 1 && n <= 25)
      );
      const examLevel =
        paper.paperId.toLowerCase().includes('cet4') || paper.title.includes('四级')
          ? 'cet4'
          : 'cet6';
      closeRingsModal?.();
      closeRingsModal = openListeningRingsModal({
        paperTitle: paper.title,
        initialLevel: examLevel,
        wrongSet: listeningWrongs,
        uncertainSet: listeningUncertain,
        onClose: () => {
          closeRingsModal = null;
        },
      });
    };

    const ringsPaperBtn = el('button', 'ciyu-apple-circle-btn');
    ringsPaperBtn.type = 'button';
    ringsPaperBtn.title = '调出 Apple 三环精密听力算分仪';
    ringsPaperBtn.appendChild(createIcon('activity-rings', 'sm'));
    ringsPaperBtn.addEventListener('click', () => openPaperRings());
    right.appendChild(ringsPaperBtn);

    if (callbacks.onOpenInWideWorkspace) {
      const wideBtn = el(
        'button',
        'ciyu-apple-wide-pill',
        props.isWideOpen ? '回侧栏' : '宽屏做题'
      );
      wideBtn.type = 'button';
      wideBtn.title = props.isWideOpen
        ? '收起主区宽屏，返回右侧栏'
        : '在 Obsidian 主阅读区以双栏宽屏打开本卷（选词填空支持左右对照填词）';
      wideBtn.addEventListener('click', () =>
        callbacks.onOpenInWideWorkspace?.(paper.paperId, props.activeSection)
      );
      right.appendChild(wideBtn);
    }

    const submitBtn = el(
      'button',
      props.graded ? 'ciyu-apple-wide-pill' : 'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
      props.graded ? '重判' : '交卷判分'
    );
    submitBtn.type = 'button';
    submitBtn.addEventListener('click', () => {
      const missingQs = allObjQuestions.filter((q) => !q.selectedKey);
      if (!props.graded && missingQs.length > 0) {
        pendingGradeConfirm = {
          scope: 'all',
          missingCount: missingQs.length,
          firstMissingNo: missingQs[0]?.number ?? null,
        };
        render();
        return;
      }
      pendingGradeConfirm = null;
      callbacks.onSubmitGrading?.();
    });
    right.appendChild(submitBtn);

    const paperMoreBtn = el('button', 'ciyu-apple-circle-btn');
    paperMoreBtn.type = 'button';
    paperMoreBtn.title = '精听 · 错题本 · Markdown 笔记';
    paperMoreBtn.setAttribute('aria-haspopup', 'menu');
    paperMoreBtn.appendChild(createIcon('more-horizontal', 'sm'));
    paperMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menuItems: AppleMenuItem[] = [
        {
          label: '逐段听力精听',
          subtitle: '进入双栏听力自查与中英原文对照',
          icon: 'headphones',
          onSelect: () => callbacks.onOpenPaperListening?.(paper.paperId),
        },
        {
          label: 'Apple 三环精密听力算分仪',
          subtitle: '以苹果三同心表盘环查看本卷听力得分与拿不准预警',
          icon: 'activity-rings',
          onSelect: () => openPaperRings(),
        },
      ];
      if (props.graded && wrongAnswered.length > 0) {
        menuItems.push({
          label: `归集本次错题 (${wrongAnswered.length})`,
          subtitle: '一键写入四六级错题本与双链索引',
          icon: 'flag',
          onSelect: () => callbacks.onAddAllWrongToMistakes?.(),
        });
      }
      if (callbacks.onOpenMistakeBook) {
        menuItems.push({
          label: '打开错题本',
          subtitle: '查看已收集的四六级错题记录',
          icon: 'flag',
          onSelect: () => callbacks.onOpenMistakeBook?.(),
        });
      }
      if (callbacks.onToggleAutoWideExam) {
        const autoWideOn = Boolean(props.autoWideExam);
        menuItems.push(
          { type: 'separator' },
          {
            label: '写题库时自动宽屏',
            subtitle: autoWideOn
              ? '已开启 · 进入原卷或听力精听自动主区双栏展开'
              : '开启后点开真题将自动在主阅读区双栏打开',
            icon: 'arrow-up-right',
            checked: autoWideOn,
            onSelect: () => callbacks.onToggleAutoWideExam?.(!autoWideOn),
          }
        );
      }
      if (paper.notePath) {
        menuItems.push(
          { type: 'separator' },
          {
            label: '打开 Markdown 原卷笔记',
            subtitle: paper.notePath,
            icon: 'file-text',
            onSelect: () => callbacks.onOpenLocalNote?.(paper.notePath!),
          }
        );
      }
      toggleAppleMenu(paperMoreBtn, menuItems, { align: 'right', minWidth: 244 });
    });
    right.appendChild(paperMoreBtn);

    header.append(left, right);
    host.appendChild(header);

    // 漏题交卷防误触内联确认条（零弹窗打断，支持一键定位首个漏题或仍然判分）
    if (pendingGradeConfirm && pendingGradeConfirm.scope === 'all' && !props.graded) {
      const confirmBar = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
      confirmBar.setAttribute('role', 'alert');
      const cMain = el('div', 'ciyu-banner-main');
      cMain.append(
        createIcon('alert-circle', 'sm'),
        el('span', undefined, `还有 ${pendingGradeConfirm.missingCount} 道客观题未作答，确定现在交卷判分吗？`)
      );
      const cActs = el('div', 'ciyu-paper-actions');
      if (pendingGradeConfirm.firstMissingNo !== null) {
        const targetNo = pendingGradeConfirm.firstMissingNo;
        const locBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位第 ${targetNo} 题`);
        locBtn.type = 'button';
        locBtn.addEventListener('click', () => {
          pendingGradeConfirm = null;
          render();
          window.requestAnimationFrame(() => scrollToQuestionNumber(targetNo));
        });
        cActs.appendChild(locBtn);
      }
      const forceBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然判分');
      forceBtn.type = 'button';
      forceBtn.addEventListener('click', () => {
        pendingGradeConfirm = null;
        callbacks.onSubmitGrading?.();
      });
      const cancelBtn = el('button', 'ciyu-mini-btn', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        pendingGradeConfirm = null;
        render();
      });
      cActs.append(forceBtn, cancelBtn);
      confirmBar.append(cMain, cActs);
      host.appendChild(confirmBar);
    }

    // 2. 卷首可跳转目录（Sticky Wrapper 吸顶防透字鬼影，正常流绝不遮挡上方「交卷判分」按钮）
    const tocWrap = el('div', 'ciyu-paper-jumper-wrap');
    const toc = el('nav', 'ciyu-paper-jumper');
    const tocBtns: HTMLButtonElement[] = [];
    let activeTocIdx = 0;
    TOC_ITEMS.forEach((item, idx) => {
      const active = props.activeSection === item.id;
      if (active) activeTocIdx = idx;
      const btn = el('button', 'ciyu-jump-btn', item.label);
      btn.type = 'button';
      btn.setAttribute('aria-current', String(active));
      tocBtns.push(btn);
      toc.appendChild(btn);
    });
    const tocLens = attachLiquidLens({
      container: toc,
      buttons: tocBtns,
      activeIndex: activeTocIdx,
      cacheKey: 'cet6-paper-jumper',
      allowReselect: true,
      onSelect: (idx) => {
        const picked = TOC_ITEMS[idx];
        if (!picked) return;
        pendingJumpSection = picked.id;
        scrollSpyPausedUntil = Date.now() + 650;
        tocBtns.forEach((b, i) => b.setAttribute('aria-current', String(i === idx)));
        emitPaperFocusSync(picked.id);
        callbacks.onJumpSection?.(picked.id);
        // 若回调未触发重绘（例如重复点击当前分节），立即消费并滚动
        if (pendingJumpSection === picked.id) {
          pendingJumpSection = null;
          window.requestAnimationFrame(() => {
            scrollToPaperSection(picked.id);
          });
        }
      },
    });
    tocLensCleanup = () => tocLens.destroy?.();
    tocWrap.appendChild(toc);
    host.appendChild(tocWrap);

    // 滚动联动（Scroll-Spy）：捕获任意可滚动祖先容器的滚动事件，平滑滑移吸顶目录透镜并实时同步右侧伴侣栏到当前正在做的题型与子段落
    const bindScrollSpy = () => {
      const doc = root.ownerDocument;
      if (!doc) return;
      let spyIdx = activeTocIdx;
      let spyCarefulIdx = -1;
      let spyRaf = 0;
      let lastScroller: HTMLElement | null = null;
      const syncSpy = () => {
        spyRaf = 0;
        if (!toc.isConnected || Date.now() < scrollSpyPausedUntil) return;
        const scroller = lastScroller && lastScroller.isConnected ? lastScroller : findPaperScroller(tocWrap);
        if (!scroller) return;
        const sRect = scroller.getBoundingClientRect();
        const tocH = Math.ceil(tocWrap.getBoundingClientRect().height || 48);
        const probeY = sRect.top + tocH + 44;
        let matchedIdx = 0;
        for (let i = 0; i < TOC_ITEMS.length; i++) {
          const secEl = host.querySelector<HTMLElement>(`[data-paper-section="${TOC_ITEMS[i].id}"]`);
          if (!secEl) continue;
          const r = secEl.getBoundingClientRect();
          if (r.top <= probeY) matchedIdx = i;
        }
        // 滚动到最底部时自动激活末项（参考答案）
        if (scroller.scrollTop > 20 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 24) {
          matchedIdx = TOC_ITEMS.length - 1;
        }
        const matchedSection = TOC_ITEMS[matchedIdx]?.id ?? 'writing';
        let nextCarefulIdx = -1;
        if (matchedSection === 'careful') {
          const psgNodes = host.querySelectorAll<HTMLElement>('[data-careful-passage]');
          psgNodes.forEach((node) => {
            const pIdx = Number(node.dataset.carefulPassage);
            if (Number.isFinite(pIdx) && node.getBoundingClientRect().top <= probeY + 28) {
              nextCarefulIdx = pIdx;
            }
          });
          if (nextCarefulIdx < 0) nextCarefulIdx = 0;
        }
        const sectionChanged = matchedIdx !== spyIdx;
        const carefulChanged = matchedSection === 'careful' && nextCarefulIdx !== spyCarefulIdx;
        if (sectionChanged) {
          spyIdx = matchedIdx;
          tocBtns.forEach((b, i) => b.setAttribute('aria-current', String(i === matchedIdx)));
          tocLens.setActive(matchedIdx, false);
          const activeBtn = tocBtns[matchedIdx];
          if (activeBtn && toc.scrollWidth > toc.clientWidth + 4) {
            const targetScroll = Math.max(
              0,
              activeBtn.offsetLeft - (toc.clientWidth - activeBtn.offsetWidth) / 2
            );
            toc.scrollTo?.({ left: targetScroll, behavior: 'smooth' });
          }
        }
        if (sectionChanged || carefulChanged) {
          spyCarefulIdx = nextCarefulIdx;
          emitPaperFocusSync(
            matchedSection,
            matchedSection === 'careful' && nextCarefulIdx >= 0
              ? { carefulPassageIdx: nextCarefulIdx }
              : undefined
          );
        }
      };
      const onCaptureScroll = (ev: Event) => {
        const t = ev.target;
        if (!(t instanceof HTMLElement) || !tocWrap.isConnected || !t.contains(tocWrap)) return;
        lastScroller = t;
        if (!spyRaf) spyRaf = window.requestAnimationFrame(syncSpy);
      };
      doc.addEventListener('scroll', onCaptureScroll, { passive: true, capture: true });
      scrollSpyCleanup = () => {
        doc.removeEventListener('scroll', onCaptureScroll, true);
        if (spyRaf) cancelAnimationFrame(spyRaf);
      };
    };
    bindScrollSpy();

    // 仅在交卷判分后呈现简洁成绩单与元认知校准（超矫正高信心误判 + 低信心蒙对预警）
    if (props.graded) {
      const gradeStrip = el('div', 'ciyu-banner ciyu-banner--ok ciyu-grade-summary-strip');
      const gradeLeft = el('div', 'ciyu-banner-main');
      const parts = [`已判分：作答 ${answered.length} 题，答错 ${wrongAnswered.length} 题`];
      if (highConfWrong.length > 0) parts.push(`高信心误判 ${highConfWrong.length} 题`);
      if (luckyGuesses.length > 0) parts.push(`蒙对预警 ${luckyGuesses.length} 题`);
      gradeLeft.appendChild(el('span', undefined, parts.join(' · ')));
      gradeStrip.appendChild(gradeLeft);

      const gradeBtns = el('div', 'ciyu-paper-actions');
      if (luckyGuesses.length > 0 && callbacks.onAddLuckyGuessesToMistakes) {
        const luckyBtn = el(
          'button',
          'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
          `归集 ${luckyGuesses.length} 道蒙对预警`
        );
        luckyBtn.type = 'button';
        luckyBtn.title = '低信心蒙对的题记忆极脆弱，建议纳入错题本间隔重测';
        luckyBtn.addEventListener('click', () => callbacks.onAddLuckyGuessesToMistakes?.());
        gradeBtns.appendChild(luckyBtn);
      }
      if (wrongAnswered.length > 0) {
        const batchWrongBtn = el(
          'button',
          'ciyu-btn ciyu-btn--primary ciyu-btn--sm',
          `归集 ${wrongAnswered.length} 道错题`
        );
        batchWrongBtn.type = 'button';
        batchWrongBtn.addEventListener('click', () => callbacks.onAddAllWrongToMistakes?.());
        gradeBtns.appendChild(batchWrongBtn);
      }
      if (gradeBtns.childElementCount > 0) gradeStrip.appendChild(gradeBtns);
      host.appendChild(gradeStrip);
    }

    // 3. Part I · 写作
    const writingSec = el('section', 'ciyu-surface ciyu-paper-section');
    writingSec.dataset.paperSection = 'writing';
    writingSec.dataset.blockId = paper.writing.blockId;
    writingSec.append(
      el('h4', undefined, 'Part I · Writing'),
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.writing.directions),
      el('p', 'ciyu-paper-prose ciyu-selectable-prose', paper.writing.prompt)
    );
    if (props.dualPaneRole !== 'passage') {
      writingSec.appendChild(
        buildExamWritingGraderCard({
          paperId: paper.paperId,
          kind: 'writing',
          promptText: `${paper.writing.directions}\n${paper.writing.prompt}`,
          referenceText: paper.writing.sampleEssay,
          grade: props.writingGrades?.[`${paper.paperId}:writing`] ?? null,
          callbacks,
        })
      );
    }

    // 4. Part II · 听力理解（内置在线播放器 + 下载全文 + 下载音频 + 逐段精听入口）
    const listeningSec = el('section', 'ciyu-surface ciyu-paper-section');
    listeningSec.dataset.paperSection = 'listening';

    const lHead = el('div', 'ciyu-session-head');
    lHead.appendChild(el('h4', undefined, 'Part II · Listening Comprehension'));

    const lActions = el('div', 'ciyu-toolbar-actions');
    const allListeningQs = paper.listening.groups.flatMap((g) => g.questions);
    if (callbacks.onToggleGroupTranslations && allListeningQs.length > 0) {
      const qTransMap = props.questionTranslations ?? {};
      const visibleCount = allListeningQs.filter(
        (q) => qTransMap[q.blockId]?.status === 'ready' && qTransMap[q.blockId]?.visible
      ).length;
      const anyLoading = allListeningQs.some(
        (q) => qTransMap[q.blockId]?.status === 'loading'
      );
      const allVisible = visibleCount === allListeningQs.length;
      const partialVisible = visibleCount > 0 && !allVisible;
      const allTransBtn = el(
        'button',
        allVisible
          ? 'ciyu-translate-chip ciyu-translate-chip--active ciyu-translate-chip--group'
          : partialVisible
            ? 'ciyu-translate-chip ciyu-translate-chip--partial ciyu-translate-chip--group'
            : 'ciyu-translate-chip ciyu-translate-chip--group'
      );
      allTransBtn.type = 'button';
      allTransBtn.disabled = anyLoading;
      allTransBtn.setAttribute('aria-pressed', String(allVisible));
      allTransBtn.title = allVisible
        ? '一键隐藏全部听力题译文'
        : '一键展开全部听力题内置中文译文（可随时隐藏）';
      allTransBtn.append(
        createIcon('languages', 'sm'),
        el(
          'span',
          undefined,
          anyLoading
            ? '翻译中…'
            : allVisible
              ? '隐藏译文'
              : partialVisible
                ? `译文 ${visibleCount}/${allListeningQs.length}`
                : '题目译文'
        )
      );
      allTransBtn.addEventListener('click', () =>
        callbacks.onToggleGroupTranslations?.(allListeningQs, !allVisible)
      );
      lActions.appendChild(allTransBtn);
    }
    const dlTextBtn = el(
      'button',
      paper.listening.transcriptSaved || paper.transcriptNotePath
        ? 'ciyu-mini-btn ciyu-mini-btn--accent'
        : 'ciyu-mini-btn'
    );
    dlTextBtn.type = 'button';
    dlTextBtn.append(
      createIcon(paper.transcriptNotePath ? 'file-text' : paper.listening.transcriptSaved ? 'check' : 'download', 'sm'),
      el('span', undefined, paper.transcriptNotePath ? '全文笔记' : paper.listening.transcriptSaved ? '已存全文' : '下载全文')
    );
    dlTextBtn.addEventListener('click', () => {
      if (paper.transcriptNotePath) {
        callbacks.onOpenLocalNote?.(paper.transcriptNotePath);
      } else {
        callbacks.onDownloadTranscriptMarkdown?.(paper.paperId);
      }
    });

    if (paper.sharedListeningNotePath && !paper.transcriptNotePath) {
      const sharedBtn = el('button', 'ciyu-mini-btn');
      sharedBtn.type = 'button';
      sharedBtn.title = `共用同考次听力原文：${paper.sharedListeningNotePath}`;
      sharedBtn.append(createIcon('link', 'sm'), el('span', undefined, '共用原文'));
      sharedBtn.addEventListener('click', () =>
        callbacks.onOpenLocalNote?.(paper.sharedListeningNotePath!)
      );
      lActions.appendChild(sharedBtn);
    }

    const dlAudioBtn = el(
      'button',
      paper.listening.audioSaved ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn'
    );
    dlAudioBtn.type = 'button';
    dlAudioBtn.append(
      createIcon(paper.listening.audioSaved ? 'check' : 'download', 'sm'),
      el('span', undefined, paper.listening.audioSaved ? '音频已离线' : '下载音频')
    );
    dlAudioBtn.addEventListener('click', () =>
      callbacks.onDownloadAudioOffline?.(paper.paperId)
    );

    lActions.append(dlTextBtn, dlAudioBtn);
    lHead.appendChild(lActions);
    listeningSec.appendChild(lHead);

    // 内嵌苹果轻量化双排播放栏（可拖动进度条 + 原地 0.05ms 更新 + 一键完整听一遍）
    const embedPlayer = el('div', 'ciyu-paper-audio-bar');
    embedPlayer.dataset.playing = String(Boolean(paper.listening.playing));
    embedAudioBarEl = embedPlayer;
    const pTop = el('div', 'ciyu-paper-audio-top');

    const transport = el('div', 'ciyu-paper-audio-controls');
    const backStepBtn = el('button', 'ciyu-paper-audio-step');
    backStepBtn.type = 'button';
    backStepBtn.title = '后退 5 秒';
    backStepBtn.appendChild(createIcon('rewind-solid', 'sm'));
    backStepBtn.addEventListener('click', () => callbacks.onStepEmbeddedAudio?.(-5));

    const playBtn = el('button', 'ciyu-paper-audio-play');
    playBtn.type = 'button';
    playBtn.title = paper.listening.playing ? '暂停听力' : '播放听力';
    playBtn.setAttribute('aria-pressed', String(Boolean(paper.listening.playing)));
    playBtn.appendChild(createIcon(paper.listening.playing ? 'pause-solid' : 'play-solid', 'md'));
    playBtn.addEventListener('click', () => callbacks.onToggleEmbeddedPlay?.());
    embedPlayBtnEl = playBtn;

    const fwdStepBtn = el('button', 'ciyu-paper-audio-step');
    fwdStepBtn.type = 'button';
    fwdStepBtn.title = '前进 5 秒';
    fwdStepBtn.appendChild(createIcon('fast-forward-solid', 'sm'));
    fwdStepBtn.addEventListener('click', () => callbacks.onStepEmbeddedAudio?.(5));
    transport.append(backStepBtn, playBtn, fwdStepBtn);

    const curSec = paper.listening.currentTimeSec ?? 0;
    const totSec = paper.listening.durationSec ?? 0;
    embedDurationSec = totSec > 0 ? totSec : 1500;
    const scrub = el('div', 'ciyu-paper-audio-scrub');
    const bar = el('div', 'ciyu-scrubber-bar ciyu-paper-scrubber-bar');
    bar.setAttribute('role', 'slider');
    bar.setAttribute('aria-label', '听力音频进度条');
    bar.tabIndex = 0;
    bar.setAttribute('aria-valuemin', '0');
    const track = el('div', 'ciyu-scrubber-track');
    const fill = el('div', 'ciyu-scrubber-fill');
    const thumb = el('div', 'ciyu-scrubber-thumb');
    track.appendChild(fill);
    bar.append(track, thumb);

    const curTimeSpan = el('span', undefined, formatClock(curSec));
    const durTimeSpan = el('span', undefined, totSec > 0 ? formatClock(totSec) : '--:--');
    embedBarEl = bar;
    embedFillEl = fill;
    embedThumbEl = thumb;
    embedCurTimeEl = curTimeSpan;
    embedDurTimeEl = durTimeSpan;
    applyEmbedScrubVisual(curSec, totSec);

    const secFromClientX = (clientX: number): number => {
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * embedDurationSec;
    };

    bar.addEventListener('touchstart', (e: TouchEvent) => e.stopPropagation(), { passive: true });
    bar.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        e.stopPropagation();
        e.preventDefault();
      },
      { passive: false }
    );
    bar.addEventListener('touchend', (e: TouchEvent) => e.stopPropagation(), { passive: true });
    bar.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      cancelEmbedScrub();
      embedScrubActive = true;
      bar.dataset.dragging = 'true';
      const pointerId = e.pointerId;
      try {
        bar.setPointerCapture?.(pointerId);
      } catch {
        // 忽略个别容器不支持 pointer capture 的情况
      }
      let latestSec = secFromClientX(e.clientX);
      applyEmbedScrubVisual(latestSec, embedDurationSec);

      const onMove = (mv: PointerEvent) => {
        if (!embedScrubActive || mv.pointerId !== pointerId) return;
        mv.stopPropagation();
        latestSec = secFromClientX(mv.clientX);
        applyEmbedScrubVisual(latestSec, embedDurationSec);
      };
      const finish = (ev: PointerEvent, commit: boolean) => {
        if (!embedScrubActive || ev.pointerId !== pointerId) return;
        cancelEmbedScrub();
        delete bar.dataset.dragging;
        try {
          if (bar.hasPointerCapture?.(pointerId)) bar.releasePointerCapture(pointerId);
        } catch {
          // 忽略释放异常
        }
        if (commit) {
          latestSec = secFromClientX(ev.clientX);
          applyEmbedScrubVisual(latestSec, embedDurationSec);
          if (callbacks.onSeekEmbeddedAudio) {
            callbacks.onSeekEmbeddedAudio(latestSec);
          } else {
            callbacks.onStepEmbeddedAudio?.(latestSec - (props.activePaper?.listening.currentTimeSec ?? 0));
          }
        }
      };
      const onUp = (ev: PointerEvent) => finish(ev, true);
      const onCancel = (ev: PointerEvent) => finish(ev, false);
      const win = bar.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
      win?.addEventListener('pointermove', onMove, true);
      win?.addEventListener('pointerup', onUp, true);
      win?.addEventListener('pointercancel', onCancel, true);
      embedScrubCleanup = () => {
        delete bar.dataset.dragging;
        win?.removeEventListener('pointermove', onMove, true);
        win?.removeEventListener('pointerup', onUp, true);
        win?.removeEventListener('pointercancel', onCancel, true);
      };
    });
    bar.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        callbacks.onStepEmbeddedAudio?.(-5);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        callbacks.onStepEmbeddedAudio?.(5);
      }
    });

    const timeRow = el('div', 'ciyu-paper-audio-times');
    timeRow.append(curTimeSpan, durTimeSpan);
    scrub.append(bar, timeRow);

    pTop.append(transport, scrub);

    const pFoot = el('div', 'ciyu-paper-audio-foot');
    const rateVal = paper.listening.playbackRate ?? 1;
    const sourceLabel = paper.listening.audioSaved ? '离线音频' : '在线播放';
    pFoot.appendChild(
      el('span', 'ciyu-paper-audio-meta', `${rateVal}× 倍速 · ${sourceLabel} · 整轨可拖进度条`)
    );

    const footActions = el('div', 'ciyu-paper-actions');
    if (callbacks.onStartFullListeningExam) {
      const fullExamBtn = el('button', 'ciyu-paper-audio-jump ciyu-paper-audio-jump--exam');
      fullExamBtn.type = 'button';
      fullExamBtn.title = '从 00:00 完整盲听一遍全部 25 题，播完一键交卷算分';
      fullExamBtn.append(
        createIcon('play-solid', 'sm'),
        el('span', undefined, '完整听一遍')
      );
      fullExamBtn.addEventListener('click', () =>
        callbacks.onStartFullListeningExam?.(paper.paperId)
      );
      footActions.appendChild(fullExamBtn);
    }

    const intensiveJumpBtn = el('button', 'ciyu-paper-audio-jump');
    intensiveJumpBtn.type = 'button';
    intensiveJumpBtn.title = '进入逐段精听与中英原文对照模式';
    intensiveJumpBtn.append(
      createIcon('headphones', 'sm'),
      el('span', undefined, '逐段精听')
    );
    intensiveJumpBtn.addEventListener('click', () =>
      callbacks.onOpenPaperListening?.(paper.paperId)
    );
    footActions.appendChild(intensiveJumpBtn);
    pFoot.appendChild(footActions);

    embedPlayer.append(pTop, pFoot);
    listeningSec.appendChild(embedPlayer);

    listeningSec.appendChild(
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.listening.directions)
    );

    for (const grp of paper.listening.groups) {
      const grpBlock = el('div', 'ciyu-detail-block');
      const grpHead = el('div', 'ciyu-session-head');
      grpHead.appendChild(
        el('strong', 'ciyu-toggle-title', `${grp.sectionLabel} · ${grp.title}（${grp.questionRange}）`)
      );
      const grpListenBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent');
      grpListenBtn.type = 'button';
      grpListenBtn.append(createIcon('headphones', 'sm'), el('span', undefined, '精听本段'));
      grpListenBtn.addEventListener('click', () =>
        callbacks.onOpenPaperListening?.(paper.paperId, grp.id)
      );
      grpHead.appendChild(grpListenBtn);
      grpBlock.appendChild(grpHead);

      if (grp.directions) {
        grpBlock.appendChild(
          el('p', 'ciyu-toggle-desc ciyu-selectable-prose', grp.directions)
        );
      }

      const qList = el('ol', 'ciyu-question-list');
      for (const q of grp.questions) {
        qList.appendChild(renderChoiceQuestion(paper.paperId, q, 'listening', true));
      }
      grpBlock.appendChild(qList);
      listeningSec.appendChild(grpBlock);
    }

    // 5. Part III · Section A 选词填空（交互式内联填词 + 独立核对答案 + 考场/精学双模式 + 0ms 词性筛选 + 逐句轻译）
    const isPassageOnlyDual = props.dualPaneRole === 'passage';
    const checkedSet = new Set(props.checkedSections ?? []);
    const bankedGraded = props.graded || checkedSet.has('banked');
    const matchingGraded = props.graded || checkedSet.has('matching');
    const carefulGraded = props.graded || checkedSet.has('careful');
    if (props.bankedStudyMode !== undefined) {
      bankedStudyMode = Boolean(props.bankedStudyMode);
    }
    if (props.activeBankedNo !== undefined && props.activeBankedNo !== null) {
      activeBankedNo = props.activeBankedNo;
    }
    const bankedSec = el('section', 'ciyu-surface ciyu-paper-section ciyu-bc-section');
    bankedSec.dataset.paperSection = 'banked';

    const bankedQs = paper.bankedCloze.questions;
    const bankedQByNo = new Map(bankedQs.map((q) => [q.number, q]));
    const wordByKey = new Map(paper.bankedCloze.wordBank.map((wb) => [wb.key, wb]));
    const usedWordMap = new Map<string, number>();
    let filledBankedCount = 0;
    let correctBankedCount = 0;
    for (const qItem of bankedQs) {
      if (qItem.selectedKey) {
        filledBankedCount++;
        if (!usedWordMap.has(qItem.selectedKey)) {
          usedWordMap.set(qItem.selectedKey, qItem.number);
        }
        if (qItem.selectedKey === qItem.answerKey) correctBankedCount++;
      }
    }
    if (activeBankedNo === null || !bankedQByNo.has(activeBankedNo)) {
      const firstUnfilled = bankedQs.find((q) => !q.selectedKey);
      activeBankedNo = firstUnfilled?.number ?? bankedQs[0]?.number ?? null;
    }
    const studyAidOn = bankedStudyMode || bankedGraded;

    // 顶部栏：标题 + 进度 + 考场/精学双模式切换
    const bcTop = el('div', 'ciyu-bc-header');
    const bcTitleWrap = el('div', 'ciyu-bc-title-wrap');
    bcTitleWrap.append(
      el('h4', undefined, 'Part III · Section A（选词填空）'),
      el(
        'span',
        'ciyu-bc-progress-pill',
        bankedGraded
          ? `答对 ${correctBankedCount} / ${bankedQs.length}`
          : `已填 ${filledBankedCount} / ${bankedQs.length}`
      )
    );
    if (isPassageOnlyDual) {
      bcTitleWrap.appendChild(
        el('span', 'ciyu-dual-reading-badge', '左原文 · 右侧作答与判分')
      );
    }

    const bcHeaderTools = el('div', 'ciyu-bc-header-tools');
    if (!isPassageOnlyDual) {
      const bcModeGroup = el('div', 'ciyu-bc-mode-seg');
      bcModeGroup.setAttribute('role', 'tablist');
      const examModeBtn = el(
        'button',
        !studyAidOn ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
        '考场模式'
      );
      examModeBtn.type = 'button';
      examModeBtn.title = '纯净真题模式：不剧透词性与译文，专注实战';
      examModeBtn.addEventListener('click', () => {
        if (!bankedStudyMode) return;
        bankedStudyMode = false;
        bankedPosFilter = 'all';
        peekedBankWordKey = null;
        bankedCollectOpen = false;
        callbacks.onToggleBankedStudyMode?.(false);
        render();
      });
      const studyModeBtn = el(
        'button',
        studyAidOn ? 'ciyu-bc-mode-btn ciyu-bc-mode-btn--active' : 'ciyu-bc-mode-btn',
        '精学辅助'
      );
      studyModeBtn.type = 'button';
      studyModeBtn.title = '解锁 0ms 离线词性筛选、语法信号提示、点词释义、逐句译文与批量收词';
      studyModeBtn.addEventListener('click', () => {
        if (bankedStudyMode) return;
        bankedStudyMode = true;
        callbacks.onToggleBankedStudyMode?.(true);
        render();
      });
      bcModeGroup.append(examModeBtn, studyModeBtn);

      if (callbacks.onOpenInWideWorkspace && !props.isWideOpen) {
        const bcWideBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '宽屏双栏');
        bcWideBtn.type = 'button';
        bcWideBtn.title = '切到 Obsidian 宽屏主区：左侧显示原文，右侧显示题目与译文对照';
        bcWideBtn.addEventListener('click', () =>
          callbacks.onOpenInWideWorkspace?.(paper.paperId, 'banked')
        );
        bcHeaderTools.appendChild(bcWideBtn);
      }
      const swapSideBtn = el(
        'button',
        'ciyu-mini-btn ciyu-bc-swap-side-btn',
        bankedBankSide === 'left' ? '词库在左 ⇄' : '词库在右 ⇄'
      );
      swapSideBtn.type = 'button';
      swapSideBtn.title = '一键切换宽屏备选词库在左侧还是右侧';
      swapSideBtn.addEventListener('click', () => {
        bankedBankSide = bankedBankSide === 'left' ? 'right' : 'left';
        try {
          localStorage.setItem('ciyu-bc-bank-side', bankedBankSide);
        } catch {
          // 忽略隐私存储受限
        }
        render();
      });
      bcHeaderTools.appendChild(swapSideBtn);
      bcHeaderTools.appendChild(bcModeGroup);
      if (callbacks.onResetReadingSection && (filledBankedCount > 0 || bankedGraded)) {
        const isArmed = armedResetKey === 'banked-head';
        const clearBcBtn = el(
          'button',
          isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
          isArmed ? '再点确认清空' : bankedGraded ? '清空重做' : '清空答案'
        );
        clearBcBtn.type = 'button';
        clearBcBtn.title = isArmed ? '3.5 秒内再次点击以清空选词填空作答' : '一键清空选词填空（26–35）的全部作答';
        clearBcBtn.addEventListener('click', () => {
          if (isArmed) {
            clearArmedReset();
            callbacks.onResetReadingSection?.('banked');
          } else {
            armResetConfirm('banked-head');
          }
        });
        bcHeaderTools.appendChild(clearBcBtn);
      }
      if (callbacks.onCheckReadingSection && !bankedGraded) {
        const checkBcBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '核对答案');
        checkBcBtn.type = 'button';
        checkBcBtn.title = '立即核对选词填空（26–35）正误并显示折合分与正确选项';
        checkBcBtn.addEventListener('click', () => {
          const missing = bankedQs.filter((q) => !q.selectedKey);
          if (missing.length > 0) {
            pendingGradeConfirm = { scope: 'banked', missingCount: missing.length, firstMissingNo: missing[0]?.number ?? null };
            render();
            return;
          }
          pendingGradeConfirm = null;
          callbacks.onCheckReadingSection?.('banked');
        });
        bcHeaderTools.appendChild(checkBcBtn);
      }
    }
    bcTop.append(bcTitleWrap, bcHeaderTools);

    bankedSec.append(
      bcTop,
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.bankedCloze.directions)
    );

    if (pendingGradeConfirm && pendingGradeConfirm.scope === 'banked' && !bankedGraded && !isPassageOnlyDual) {
      const cb = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
      const cm = el('div', 'ciyu-banner-main');
      cm.append(createIcon('alert-circle', 'sm'), el('span', undefined, `选词填空还有 ${pendingGradeConfirm.missingCount} 空未填，确定现在核对吗？`));
      const ca = el('div', 'ciyu-paper-actions');
      if (pendingGradeConfirm.firstMissingNo !== null) {
        const no = pendingGradeConfirm.firstMissingNo;
        const lb = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位空 ${no}`);
        lb.type = 'button';
        lb.addEventListener('click', () => {
          pendingGradeConfirm = null;
          activeBankedNo = no;
          callbacks.onSelectBankedBlank?.(no);
          render();
          window.requestAnimationFrame(() => scrollToQuestionNumber(no));
        });
        ca.appendChild(lb);
      }
      const fb = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然核对');
      fb.type = 'button';
      fb.addEventListener('click', () => {
        pendingGradeConfirm = null;
        callbacks.onCheckReadingSection?.('banked');
      });
      const xb = el('button', 'ciyu-mini-btn', '取消');
      xb.type = 'button';
      xb.addEventListener('click', () => { pendingGradeConfirm = null; render(); });
      ca.append(fb, xb);
      cb.append(cm, ca);
      bankedSec.appendChild(cb);
    }

    if (bankedGraded && !isPassageOnlyDual) {
      const wrongBcCount = bankedQs.length - correctBankedCount;
      const pct = bankedQs.length > 0 ? Math.round((correctBankedCount / bankedQs.length) * 100) : 0;
      const scorePts = (correctBankedCount * 3.55).toFixed(1);
      const maxPts = (bankedQs.length * 3.55).toFixed(1);
      const scoreStrip = el('div', 'ciyu-bc-score-strip');
      scoreStrip.appendChild(
        el(
          'span',
          'ciyu-bc-score-text',
          `选词填空核对完成：答对 ${correctBankedCount} / ${bankedQs.length}（正确率 ${pct}% · 约 ${scorePts} / ${maxPts} 分）`
        )
      );
      const scoreActs = el('div', 'ciyu-bc-score-actions');
      if (wrongBcCount > 0 && callbacks.onAddSectionWrongToMistakes) {
        const addWrongBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${wrongBcCount})`);
        addWrongBtn.type = 'button';
        addWrongBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('banked'));
        scoreActs.appendChild(addWrongBtn);
      }
      if (callbacks.onResetReadingSection) {
        const isArmed = armedResetKey === 'banked-strip';
        const redoBtn = el(
          'button',
          isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
          isArmed ? '再点确认清空' : '清空重做'
        );
        redoBtn.type = 'button';
        redoBtn.addEventListener('click', () => {
          if (isArmed) {
            clearArmedReset();
            callbacks.onResetReadingSection?.('banked');
          } else {
            armResetConfirm('banked-strip');
          }
        });
        scoreActs.appendChild(redoBtn);
      }
      scoreStrip.appendChild(scoreActs);
      bankedSec.appendChild(scoreStrip);
    }

    // 预建「空号 -> 所在完整原句」映射（清洗首段可能混入的 Directions 残余文本）
    const sentenceByBlankNo = new Map<number, string>();
    const parsedParagraphs = paper.bankedCloze.paragraphsWithBlanks.map((para, idx) => {
      const cleanedPara = idx === 0 ? stripBankedDirectionsBoilerplate(para) : para;
      const sents = splitBankedSentences(cleanedPara);
      for (const s of sents) {
        const matches = s.matchAll(/〔(\d+)〕/gu);
        for (const mm of matches) {
          const num = Number(mm[1]);
          if (Number.isFinite(num) && !sentenceByBlankNo.has(num)) {
            sentenceByBlankNo.set(num, s);
          }
        }
      }
      return sents;
    });

    // 主工作台：宽屏左文章 + 右悬浮 A–O 词库（可一键换边到左词库）；窄栏优雅上下堆叠
    const bcWorkbench = el('div', 'ciyu-bc-workbench');
    bcWorkbench.dataset.bankSide = bankedBankSide;
    const bcPassageCol = el('div', 'ciyu-bc-passage');

    // 双击正文任意英文单词直接触发词屿查词
    bcPassageCol.addEventListener('dblclick', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest('button')) return;
      const sel = root.ownerDocument?.getSelection?.();
      const word = sel?.toString().trim() || '';
      if (!/^[A-Za-z][A-Za-z'-]{1,32}$/u.test(word)) return;
      const sentEl = target?.closest('.ciyu-bc-sent-block');
      const sentText = (sentEl?.textContent || word).replace(/\s+/gu, ' ').trim().slice(0, 360);
      const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
      const r = range?.getBoundingClientRect();
      callbacks.onLookupSelection?.(word, sentText, r);
    });

    const sentTransMap = props.bankedSentenceTranslations ?? {};

    parsedParagraphs.forEach((sentences, pIdx) => {
      const pEl = el('div', 'ciyu-bc-para ciyu-selectable-prose');
      sentences.forEach((sentText, sIdx) => {
        const sentKey = `${paper.paperId}:${pIdx}:${sIdx}`;
        const transState = sentTransMap[sentKey];
        const sentBlock = el('span', 'ciyu-bc-sent-block');

        // 将 〔26〕 解析为可点击内联填空槽
        const parts = sentText.split(/(〔\d+〕)/gu);
        for (const part of parts) {
          const blankMatch = /^〔(\d+)〕$/u.exec(part);
          if (!blankMatch) {
            sentBlock.appendChild(document.createTextNode(part));
            continue;
          }
          const qNo = Number(blankMatch[1]);
          const bq = bankedQByNo.get(qNo);
          const isActive = activeBankedNo === qNo;
          const pickedKey = bq?.selectedKey || '';
          const pickedWord = pickedKey ? wordByKey.get(pickedKey)?.word || pickedKey : '';
          const isCorrect = Boolean(bankedGraded && bq && pickedKey && pickedKey === bq.answerKey);
          const isWrong = Boolean(bankedGraded && bq && pickedKey !== bq.answerKey);

          const slotCls = [
            'ciyu-bc-slot',
            isActive ? 'ciyu-bc-slot--active' : '',
            pickedKey && !bankedGraded ? 'ciyu-bc-slot--filled' : '',
            isCorrect ? 'ciyu-bc-slot--correct' : '',
            isWrong ? 'ciyu-bc-slot--wrong' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const slotBtn = el('button', slotCls);
          slotBtn.type = 'button';
          slotBtn.dataset.blankNo = String(qNo);
          slotBtn.title = pickedWord
            ? `空 〔${qNo}〕 已填 ${pickedKey}) ${pickedWord}（点击选中重填，右键清空）`
            : `点击选中空 〔${qNo}〕，再点右侧词库直接填入`;

          if (bankedGraded && bq && isWrong) {
            slotBtn.append(
              el('span', 'ciyu-bc-slot-num', String(qNo)),
              el(
                'span',
                'ciyu-bc-slot-wrong-word',
                pickedWord ? `${pickedKey}) ${pickedWord}` : '未填'
              ),
              el('span', 'ciyu-bc-slot-arrow', '→'),
              el('span', 'ciyu-bc-slot-ans-word', `${bq.answerKey}) ${bq.answerWord}`)
            );
          } else if (pickedWord) {
            slotBtn.append(
              el('span', 'ciyu-bc-slot-num', String(qNo)),
              ...(isCorrect ? [el('span', 'ciyu-bc-slot-check', '✓')] : []),
              el('span', 'ciyu-bc-slot-key', `${pickedKey})`),
              el('span', 'ciyu-bc-slot-word', pickedWord)
            );
          } else {
            slotBtn.appendChild(el('span', 'ciyu-bc-slot-empty', `〔${qNo}〕`));
          }

          slotBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            activeBankedNo = qNo;
            emitPaperFocusSync('banked', { blankNo: qNo });
            callbacks.onSelectBankedBlank?.(qNo);
            render();
          });
          slotBtn.addEventListener('contextmenu', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            if (pickedKey) {
              callbacks.onAnswerObjective?.(qNo, '');
            }
          });
          sentBlock.appendChild(slotBtn);
        }

        // 精学模式或交卷后：每句末尾附极轻「译」按钮，点击原地展开/收起该句中文译文
        if (studyAidOn && callbacks.onToggleBankedSentenceTranslation) {
          const isVisible = Boolean(transState?.visible);
          const isLoading = transState?.status === 'loading';
          const trBtn = el(
            'button',
            isVisible ? 'ciyu-bc-tr-btn ciyu-bc-tr-btn--active' : 'ciyu-bc-tr-btn',
            isLoading ? '…' : '译'
          );
          trBtn.type = 'button';
          trBtn.disabled = isLoading;
          trBtn.title = isVisible ? '收起本句中文译文' : '翻译本句中文（结果自动本地缓存）';
          trBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            callbacks.onToggleBankedSentenceTranslation?.(paper.paperId, sentKey, sentText);
          });
          sentBlock.appendChild(trBtn);
        }

        sentBlock.appendChild(document.createTextNode(' '));
        pEl.appendChild(sentBlock);

        if (studyAidOn && transState?.visible) {
          const zhLine = el(
            'div',
            transState.status === 'error'
              ? 'ciyu-bc-sent-zh ciyu-bc-sent-zh--error'
              : 'ciyu-bc-sent-zh'
          );
          if (transState.status === 'loading') {
            zhLine.textContent = '正在翻译本句…';
          } else if (transState.status === 'error') {
            zhLine.textContent = transState.error || '翻译失败，请先连接本地或云端模型。';
          } else {
            zhLine.textContent = transState.zh || '';
          }
          pEl.appendChild(zhLine);
        }
      });
      bcPassageCol.appendChild(pEl);
    });

    // 右侧：智能 A–O 备选词工作台（宽屏自动吸顶跟随）
    const bcBankPane = el('aside', 'ciyu-bc-bank-pane');

    // 1) 当前选中空位导航条
    const activeBar = el('div', 'ciyu-bc-active-bar');
    const activeQ = activeBankedNo !== null ? bankedQByNo.get(activeBankedNo) : undefined;
    const activeIdx = activeBankedNo !== null ? bankedQs.findIndex((q) => q.number === activeBankedNo) : -1;

    const activeLabel = el('span', 'ciyu-bc-active-label');
    if (activeQ) {
      const curWord = activeQ.selectedKey ? wordByKey.get(activeQ.selectedKey)?.word : '';
      activeLabel.textContent = curWord
        ? `空 〔${activeQ.number}〕 · ${activeQ.selectedKey}) ${curWord}`
        : `正在填 空 〔${activeQ.number}〕`;
    } else {
      activeLabel.textContent = '点文章空格开始填词';
    }

    const activeNavBtns = el('div', 'ciyu-bc-active-nav');
    const prevBlankBtn = el('button', 'ciyu-mini-btn', '‹ 上空');
    prevBlankBtn.type = 'button';
    prevBlankBtn.disabled = activeIdx <= 0;
    prevBlankBtn.addEventListener('click', () => {
      if (activeIdx > 0) {
        activeBankedNo = bankedQs[activeIdx - 1].number;
        render();
      }
    });
    const nextBlankBtn = el('button', 'ciyu-mini-btn', '下空 ›');
    nextBlankBtn.type = 'button';
    nextBlankBtn.disabled = activeIdx < 0 || activeIdx >= bankedQs.length - 1;
    nextBlankBtn.addEventListener('click', () => {
      if (activeIdx >= 0 && activeIdx < bankedQs.length - 1) {
        activeBankedNo = bankedQs[activeIdx + 1].number;
        render();
      }
    });
    activeNavBtns.append(prevBlankBtn, nextBlankBtn);
    if (activeQ?.selectedKey) {
      const clearCurBtn = el('button', 'ciyu-mini-btn', '清空');
      clearCurBtn.type = 'button';
      clearCurBtn.addEventListener('click', () => {
        callbacks.onAnswerObjective?.(activeQ.number, '');
      });
      activeNavBtns.appendChild(clearCurBtn);
    }
    activeBar.append(activeLabel, activeNavBtns);
    bcBankPane.appendChild(activeBar);

    // 2) 精学模式 / 交卷后：0ms 语法信号提示（析）+ 词性一键过滤
    if (studyAidOn && activeBankedNo !== null) {
      const activeSent = sentenceByBlankNo.get(activeBankedNo) || '';
      const cue = analyzeBlankCueLocal(activeSent, activeBankedNo);
      const cueBox = el('div', 'ciyu-bc-cue-box');
      const cueHead = el('div', 'ciyu-bc-cue-head');
      cueHead.append(
        el('span', 'ciyu-bc-cue-badge', `空 ${activeBankedNo} 析`),
        el('strong', 'ciyu-bc-cue-label', cue.label)
      );
      if (cue.targetPos !== 'all') {
        const isFiltered = bankedPosFilter === cue.targetPos;
        const quickFilterBtn = el(
          'button',
          isFiltered ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
          isFiltered ? '已筛词性' : `只看 ${cue.targetPos}`
        );
        quickFilterBtn.type = 'button';
        quickFilterBtn.addEventListener('click', () => {
          bankedPosFilter = isFiltered ? 'all' : cue.targetPos;
          render();
        });
        cueHead.appendChild(quickFilterBtn);
      }
      cueBox.append(cueHead, el('p', 'ciyu-bc-cue-reason', cue.reason));
      bcBankPane.appendChild(cueBox);

      // 词性筛选胶囊条
      const posBar = el('div', 'ciyu-bc-pos-bar');
      const posItems: ReadonlyArray<{ id: BankedPosFilter; label: string }> = [
        { id: 'all', label: '全部' },
        { id: 'n.', label: '名词 n.' },
        { id: 'v.', label: '动词 v.' },
        { id: 'adj.', label: '形容词' },
        { id: 'adv.', label: '副词' },
      ];
      for (const pi of posItems) {
        const pBtn = el(
          'button',
          bankedPosFilter === pi.id ? 'ciyu-bc-pos-pill ciyu-bc-pos-pill--active' : 'ciyu-bc-pos-pill',
          pi.label
        );
        pBtn.type = 'button';
        pBtn.addEventListener('click', () => {
          bankedPosFilter = pi.id;
          render();
        });
        posBar.appendChild(pBtn);
      }
      bcBankPane.appendChild(posBar);
    }

    // 3) A–O 15 词交互网格（左键直填当前空并自动跳下一空，右键划掉排除，精学态可一键看音标释义+收词）
    const wbGrid = el('div', 'ciyu-bc-word-grid');
    for (const item of paper.bankedCloze.wordBank) {
      const usedByNo = usedWordMap.get(item.key);
      const isEliminated = eliminatedBankWords.has(`${paper.paperId}:${item.key}`);
      const posTags = (item.posTags && item.posTags.length > 0)
        ? item.posTags
        : inferBankedPosFallback(item.word);
      const dimmedByPos = studyAidOn && bankedPosFilter !== 'all' && !posTags.includes(bankedPosFilter);
      const isSelectedForActive = Boolean(activeQ && activeQ.selectedKey === item.key);
      const isPeeked = studyAidOn && peekedBankWordKey === item.key;

      const cardCls = [
        'ciyu-bc-word-card',
        isSelectedForActive ? 'ciyu-bc-word-card--current' : '',
        usedByNo !== undefined && !isSelectedForActive ? 'ciyu-bc-word-card--used' : '',
        isEliminated ? 'ciyu-bc-word-card--eliminated' : '',
        dimmedByPos ? 'ciyu-bc-word-card--dimmed' : '',
        isPeeked ? 'ciyu-bc-word-card--peeked' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const wordCard = el('div', cardCls);

      const mainBtn = el('button', 'ciyu-bc-word-main');
      mainBtn.type = 'button';
      mainBtn.title = usedByNo !== undefined
        ? `${item.key}) ${item.word}（已填入第 ${usedByNo} 空 · 左键填入当前空，右键划掉排除）`
        : `点击填入空 〔${activeBankedNo ?? 26}〕（右键可划掉排除）`;
      mainBtn.append(
        el('strong', 'ciyu-option-key', `${item.key})`),
        el('span', 'ciyu-bc-word-text', item.word)
      );
      if (studyAidOn && posTags.length > 0) {
        mainBtn.appendChild(el('span', 'ciyu-bc-word-pos', posTags.join('/')));
      }
      if (usedByNo !== undefined) {
        mainBtn.appendChild(el('span', 'ciyu-bc-word-used-tag', `${usedByNo}`));
      }
      mainBtn.addEventListener('click', () => {
        const targetNo = activeBankedNo ?? bankedQs[0]?.number;
        if (targetNo === undefined) return;
        // 填完立刻推进到下一个未填空（须在 onAnswerObjective 同步触发重绘之前更新），形成无阻断流畅做题节奏
        const nextEmpty =
          bankedQs.find((q) => q.number > targetNo && !q.selectedKey) ??
          bankedQs.find((q) => q.number !== targetNo && !q.selectedKey);
        if (nextEmpty) {
          activeBankedNo = nextEmpty.number;
          bankedPosFilter = 'all';
        }
        callbacks.onAnswerObjective?.(targetNo, item.key);
      });
      mainBtn.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        const eKey = `${paper.paperId}:${item.key}`;
        if (eliminatedBankWords.has(eKey)) eliminatedBankWords.delete(eKey);
        else eliminatedBankWords.add(eKey);
        render();
      });
      wordCard.appendChild(mainBtn);

      if (studyAidOn) {
        const peekBtn = el(
          'button',
          isPeeked ? 'ciyu-bc-peek-btn ciyu-bc-peek-btn--active' : 'ciyu-bc-peek-btn',
          '释'
        );
        peekBtn.type = 'button';
        peekBtn.title = `查看「${item.word}」音标与释义`;
        peekBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          peekedBankWordKey = isPeeked ? null : item.key;
          render();
        });
        wordCard.appendChild(peekBtn);
      }

      wbGrid.appendChild(wordCard);

      // 点击「释」后原地展开精简释义条（音标 + 释义 + 朗读 + 一键 +生词）
      if (isPeeked) {
        const peekDrawer = el('div', 'ciyu-bc-peek-drawer');
        const peekTop = el('div', 'ciyu-bc-peek-top');
        peekTop.appendChild(el('strong', 'ciyu-bc-peek-word', `${item.key}) ${item.word}`));
        if (item.phonetic) {
          const cleanIpa = item.phonetic.replace(/^\/+|\/+$/gu, '').trim();
          if (cleanIpa) peekTop.appendChild(el('span', 'ciyu-phonetic', `/${cleanIpa}/`));
        }
        const peekActs = el('div', 'ciyu-bc-peek-actions');
        if (callbacks.onSpeakWord) {
          const spBtn = el('button', 'ciyu-mini-btn', '朗读');
          spBtn.type = 'button';
          spBtn.addEventListener('click', () => callbacks.onSpeakWord?.(item.word));
          peekActs.appendChild(spBtn);
        }
        if (callbacks.onAddBankedWordsToVocab) {
          const addBtn = el(
            'button',
            item.inVocabulary ? 'ciyu-mini-btn' : 'ciyu-mini-btn ciyu-mini-btn--accent',
            item.inVocabulary ? '已在生词本' : '+ 生词本'
          );
          addBtn.type = 'button';
          addBtn.disabled = Boolean(item.inVocabulary);
          addBtn.addEventListener('click', () => {
            const matchedQ = bankedQs.find((q) => q.answerKey === item.key || q.selectedKey === item.key);
            const sent = matchedQ ? sentenceByBlankNo.get(matchedQ.number) : paper.bankedCloze.paragraphsWithBlanks[0];
            callbacks.onAddBankedWordsToVocab?.(paper.paperId, [{ word: item.word, sentence: sent }]);
          });
          peekActs.appendChild(addBtn);
        }
        if (callbacks.onLookupSelection) {
          const detailBtn = el('button', 'ciyu-mini-btn', '详解');
          detailBtn.type = 'button';
          detailBtn.addEventListener('click', () => {
            const rect = peekDrawer.getBoundingClientRect();
            const sent = (activeBankedNo ? sentenceByBlankNo.get(activeBankedNo) : '') || item.word;
            callbacks.onLookupSelection?.(item.word, sent, rect);
          });
          peekActs.appendChild(detailBtn);
        }
        peekTop.appendChild(peekActs);
        peekDrawer.append(
          peekTop,
          el('div', 'ciyu-bc-peek-gloss', item.gloss || '点击右侧「详解」可查完整离线词库与 AI 解析')
        );
        wbGrid.appendChild(peekDrawer);
      }
    }
    bcBankPane.appendChild(wbGrid);

    // 4) 底部快捷条：精学/交卷后支持一键批量把不熟备选词收入生词本
    const bcBankFoot = el('div', 'ciyu-bc-bank-foot');
    bcBankFoot.appendChild(
      el(
        'span',
        'ciyu-bc-foot-tip',
        studyAidOn
          ? '提示：点「释」秒查生词 · 双击正文查词 · 右键备选词划掉排除'
          : '点击文章空格再点词填入 · 右键备选词可划掉排除 · 卡壳可切右上「精学辅助」'
      )
    );
    if (studyAidOn && callbacks.onAddBankedWordsToVocab) {
      const toggleCollectBtn = el(
        'button',
        bankedCollectOpen ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        bankedCollectOpen ? '收起批量收词' : '批量收生词'
      );
      toggleCollectBtn.type = 'button';
      toggleCollectBtn.addEventListener('click', () => {
        bankedCollectOpen = !bankedCollectOpen;
        if (bankedCollectOpen && bankedCollectSelected.size === 0) {
          // 默认勾选未收录的错题正解词（支持单模块核对与整卷判分）
          for (const bq of bankedQs) {
            if (bankedGraded && bq.selectedKey !== bq.answerKey) {
              const wb = wordByKey.get(bq.answerKey);
              if (wb && !wb.inVocabulary) bankedCollectSelected.add(wb.key);
            }
          }
        }
        render();
      });
      bcBankFoot.appendChild(toggleCollectBtn);
    }
    bcBankPane.appendChild(bcBankFoot);

    if (studyAidOn && bankedCollectOpen && callbacks.onAddBankedWordsToVocab) {
      const collectBox = el('div', 'ciyu-bc-collect-box');
      const collectList = el('div', 'ciyu-bc-collect-grid');
      for (const wb of paper.bankedCloze.wordBank) {
        const checked = bankedCollectSelected.has(wb.key);
        const chip = el(
          'button',
          wb.inVocabulary
            ? 'ciyu-bc-collect-chip ciyu-bc-collect-chip--saved'
            : checked
            ? 'ciyu-bc-collect-chip ciyu-bc-collect-chip--checked'
            : 'ciyu-bc-collect-chip'
        );
        chip.type = 'button';
        chip.disabled = Boolean(wb.inVocabulary);
        chip.append(
          el('span', undefined, `${wb.key}) ${wb.word}`),
          ...(wb.inVocabulary ? [el('span', 'ciyu-bc-collect-saved-tag', '已收')] : [])
        );
        chip.addEventListener('click', () => {
          if (bankedCollectSelected.has(wb.key)) bankedCollectSelected.delete(wb.key);
          else bankedCollectSelected.add(wb.key);
          render();
        });
        collectList.appendChild(chip);
      }
      const collectActRow = el('div', 'ciyu-bc-collect-actions');
      const selCount = bankedCollectSelected.size;
      const submitCollectBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      submitCollectBtn.type = 'button';
      submitCollectBtn.disabled = selCount === 0;
      submitCollectBtn.textContent = selCount > 0 ? `收入生词本（${selCount} 词 · 带真题原句）` : '先点选不认识的词';
      submitCollectBtn.addEventListener('click', () => {
        const payload = [...bankedCollectSelected]
          .map((k) => {
            const wb = wordByKey.get(k);
            if (!wb) return null;
            const matchedQ = bankedQs.find((q) => q.answerKey === k || q.selectedKey === k);
            const sent = matchedQ ? sentenceByBlankNo.get(matchedQ.number) : paper.bankedCloze.paragraphsWithBlanks[0];
            return { word: wb.word, sentence: sent };
          })
          .filter((x): x is { word: string; sentence: string | undefined } => Boolean(x));
        if (payload.length > 0) {
          callbacks.onAddBankedWordsToVocab?.(paper.paperId, payload);
          bankedCollectSelected.clear();
          bankedCollectOpen = false;
          render();
        }
      });
      collectActRow.appendChild(submitCollectBtn);
      collectBox.append(collectList, collectActRow);
      bcBankPane.appendChild(collectBox);
    }

    if (isPassageOnlyDual) {
      bcWorkbench.classList.add('ciyu-bc-workbench--passage-only');
      bcWorkbench.appendChild(bcPassageCol);
      bankedSec.appendChild(bcWorkbench);
    } else {
      bcWorkbench.append(bcPassageCol, bcBankPane);
      bankedSec.appendChild(bcWorkbench);

      // 折叠式题号与错题操作清单（保留完整 blockId 与错题本双向跳转；判分后允许手动收起）
      const hasHighlightedBanked = bankedQs.some((q) => q.blockId === props.highlightedQuestionBlockId);
      const showBankedRows =
        bankedMistakesExpanded !== null
          ? bankedMistakesExpanded
          : bankedGraded || hasHighlightedBanked;
      const toggleRowsBtn = el('button', 'ciyu-bc-rows-toggle');
      toggleRowsBtn.type = 'button';
      toggleRowsBtn.textContent = showBankedRows
        ? '收起逐空错题标记与下拉清单'
        : `展开逐空下拉与错题标记（${bankedQs.length} 空）`;
      toggleRowsBtn.addEventListener('click', () => {
        bankedMistakesExpanded = !showBankedRows;
        render();
      });
      bankedSec.appendChild(toggleRowsBtn);

      if (showBankedRows) {
        const bankedList = el('div', 'ciyu-question-list');
        for (const bq of bankedQs) {
          const isTarget = props.highlightedQuestionBlockId === bq.blockId;
          const row = el(
            'div',
            isTarget ? 'ciyu-question-item ciyu-block-highlight' : 'ciyu-question-item'
          );
          row.dataset.blockId = bq.blockId;
          row.id = bq.blockId;
          const head = el('div', 'ciyu-question-head-row');
          const leftWrap = el('div', 'ciyu-paper-info');
          leftWrap.appendChild(el('strong', undefined, `空 〔${bq.number}〕：`));

          let pickerCls = 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm ciyu-exam-picker';
          if (bankedGraded && bq.selectedKey && bq.selectedKey === bq.answerKey) {
            pickerCls += ' ciyu-exam-picker--correct';
          } else if (bankedGraded && bq.selectedKey !== bq.answerKey) {
            pickerCls += ' ciyu-exam-picker--wrong';
          } else if (bq.selectedKey) {
            pickerCls += ' ciyu-exam-picker--filled';
          }
          const pickerBtn = el('button', pickerCls);
          pickerBtn.type = 'button';
          pickerBtn.setAttribute('aria-haspopup', 'menu');
          pickerBtn.setAttribute('aria-expanded', 'false');
          const selectedWord = bq.selectedKey ? wordByKey.get(bq.selectedKey)?.word : '';
          const pickerLabel = bq.selectedKey
            ? `${bq.selectedKey}) ${selectedWord ?? ''}`.trim()
            : '未选';
          pickerBtn.append(
            el('span', 'ciyu-apple-menu-picker-label', pickerLabel),
            createIcon('chevron-down', 'sm')
          );
          pickerBtn.addEventListener('click', () => {
            const menuItems: AppleMenuItem[] = [];
            if (bq.selectedKey) {
              menuItems.push(
                {
                  label: '清空选择',
                  subtitle: '恢复为未作答',
                  icon: 'x',
                  onSelect: () => callbacks.onAnswerObjective?.(bq.number, ''),
                },
                { type: 'separator' }
              );
            }
            for (const wb of paper.bankedCloze.wordBank) {
              const usedBy = usedWordMap.get(wb.key);
              menuItems.push({
                label: `${wb.key}) ${wb.word}`,
                subtitle:
                  usedBy !== undefined && usedBy !== bq.number
                    ? `已用于第 ${usedBy} 空`
                    : studyAidOn && wb.gloss
                    ? wb.gloss
                    : undefined,
                checked: bq.selectedKey === wb.key,
                onSelect: () => callbacks.onAnswerObjective?.(bq.number, wb.key),
              });
            }
            toggleAppleMenu(pickerBtn, menuItems, { align: 'left', minWidth: 212 });
          });
          leftWrap.appendChild(pickerBtn);

          const rightWrap = el('div', 'ciyu-paper-actions');
          rightWrap.appendChild(
            createMistakeActionControl({
              paperId: paper.paperId,
              questionNumber: bq.number,
              blockId: bq.blockId,
              questionType: 'banked_cloze',
              stemPreview: `选词填空第 〔${bq.number}〕 空`,
              myAnswer: bq.selectedKey ?? '未作答',
              correctAnswer: `${bq.answerKey} (${bq.answerWord})`,
            })
          );
          head.append(leftWrap, rightWrap);
          row.appendChild(head);
          bankedList.appendChild(row);
        }
        bankedSec.appendChild(bankedList);
      }
    }

    // 6. Part III · Section B 段落匹配（保留段落字母 A–N；双屏模式左屏专注原文，右屏承接 36–45 题与译文）
    const matchingSec = el('section', 'ciyu-surface ciyu-paper-section');
    matchingSec.dataset.paperSection = 'matching';
    const matchHead = el('div', 'ciyu-bc-header');
    const matchTitleWrap = el('div', 'ciyu-bc-title-wrap');
    matchTitleWrap.appendChild(el('h4', undefined, 'Part III · Section B（长篇阅读段落匹配）'));
    const mFirstNo = paper.matching.questions[0]?.number;
    const mLastNo = paper.matching.questions[paper.matching.questions.length - 1]?.number;
    const mRangeLabel =
      mFirstNo && mLastNo ? (mFirstNo === mLastNo ? `第 ${mFirstNo} 题` : `${mFirstNo}–${mLastNo} 题`) : '段落匹配';
    if (isPassageOnlyDual) {
      matchTitleWrap.appendChild(el('span', 'ciyu-dual-reading-badge', `左原文 · 右侧作答 ${mRangeLabel}`));
    }
    matchHead.appendChild(matchTitleWrap);
    const mFilledCount = paper.matching.questions.filter((q) => Boolean(q.selectedKey)).length;
    if (!isPassageOnlyDual) {
      const matchTools = el('div', 'ciyu-bc-header-tools');
      if (callbacks.onResetReadingSection && (mFilledCount > 0 || matchingGraded)) {
        const isArmed = armedResetKey === 'matching-head';
        const clearMBtn = el(
          'button',
          isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
          isArmed ? '再点确认清空' : matchingGraded ? '清空重做' : '清空答案'
        );
        clearMBtn.type = 'button';
        clearMBtn.title = isArmed ? '3.5 秒内再次点击以清空段落匹配作答' : '一键清空段落匹配的全部作答';
        clearMBtn.addEventListener('click', () => {
          if (isArmed) {
            clearArmedReset();
            callbacks.onResetReadingSection?.('matching');
          } else {
            armResetConfirm('matching-head');
          }
        });
        matchTools.appendChild(clearMBtn);
      }
      if (callbacks.onCheckReadingSection && !matchingGraded) {
        const btn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '核对答案');
        btn.type = 'button';
        btn.title = '单独判分段落匹配';
        btn.addEventListener('click', () => {
          const missing = paper.matching.questions.filter((q) => !q.selectedKey);
          if (missing.length > 0) {
            pendingGradeConfirm = { scope: 'matching', missingCount: missing.length, firstMissingNo: missing[0]?.number ?? null };
            render();
            return;
          }
          pendingGradeConfirm = null;
          callbacks.onCheckReadingSection?.('matching');
        });
        matchTools.appendChild(btn);
      }
      if (matchTools.childElementCount > 0) matchHead.appendChild(matchTools);
    }
    matchingSec.append(
      matchHead,
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.matching.directions)
    );
    if (pendingGradeConfirm && pendingGradeConfirm.scope === 'matching' && !matchingGraded && !isPassageOnlyDual) {
      const cb = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
      const cm = el('div', 'ciyu-banner-main');
      cm.append(createIcon('alert-circle', 'sm'), el('span', undefined, `段落匹配还有 ${pendingGradeConfirm.missingCount} 题未答，确定现在核对吗？`));
      const ca = el('div', 'ciyu-paper-actions');
      if (pendingGradeConfirm.firstMissingNo !== null) {
        const no = pendingGradeConfirm.firstMissingNo;
        const lb = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位第 ${no} 题`);
        lb.type = 'button';
        lb.addEventListener('click', () => {
          pendingGradeConfirm = null;
          focusedStandaloneQNo = no;
          render();
          window.requestAnimationFrame(() => scrollToQuestionNumber(no));
        });
        ca.appendChild(lb);
      }
      const fb = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然核对');
      fb.type = 'button';
      fb.addEventListener('click', () => {
        pendingGradeConfirm = null;
        callbacks.onCheckReadingSection?.('matching');
      });
      const xb = el('button', 'ciyu-mini-btn', '取消');
      xb.type = 'button';
      xb.addEventListener('click', () => { pendingGradeConfirm = null; render(); });
      ca.append(fb, xb);
      cb.append(cm, ca);
      matchingSec.appendChild(cb);
    }
    if (matchingGraded && !isPassageOnlyDual) {
      const mTotal = paper.matching.questions.length;
      const mCorrect = paper.matching.questions.filter((q) => q.selectedKey === q.answerKey).length;
      const mWrong = mTotal - mCorrect;
      const mPct = mTotal > 0 ? Math.round((mCorrect / mTotal) * 100) : 0;
      const mStrip = el('div', 'ciyu-bc-score-strip');
      mStrip.appendChild(
        el(
          'span',
          'ciyu-bc-score-text',
          `段落匹配核对完成：答对 ${mCorrect} / ${mTotal}（正确率 ${mPct}% · 约 ${(mCorrect * 7.1).toFixed(1)} / ${(mTotal * 7.1).toFixed(1)} 分）`
        )
      );
      const mActs = el('div', 'ciyu-bc-score-actions');
      if (mWrong > 0 && callbacks.onAddSectionWrongToMistakes) {
        const wBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${mWrong})`);
        wBtn.type = 'button';
        wBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('matching'));
        mActs.appendChild(wBtn);
      }
      if (callbacks.onResetReadingSection) {
        const isArmed = armedResetKey === 'matching-strip';
        const rBtn = el(
          'button',
          isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
          isArmed ? '再点确认清空' : '清空重做'
        );
        rBtn.type = 'button';
        rBtn.addEventListener('click', () => {
          if (isArmed) {
            clearArmedReset();
            callbacks.onResetReadingSection?.('matching');
          } else {
            armResetConfirm('matching-strip');
          }
        });
        mActs.appendChild(rBtn);
      }
      mStrip.appendChild(mActs);
      matchingSec.appendChild(mStrip);
    }
    for (const p of paper.matching.paragraphs) {
      const pEl = el('p', 'ciyu-paper-prose ciyu-selectable-prose');
      pEl.dataset.matchLetter = p.letter;
      pEl.append(
        el('strong', 'ciyu-option-key', `${p.letter}) `),
        document.createTextNode(p.text)
      );
      if (isPassageOnlyDual) {
        pEl.addEventListener('click', () => {
          const sel = root.ownerDocument?.getSelection?.();
          if (sel && !sel.isCollapsed) return;
          emitPaperFocusSync('matching', { matchLetter: p.letter });
        });
      }
      matchingSec.appendChild(pEl);
    }
    if (!isPassageOnlyDual) {
      const matchList = el('div', 'ciyu-question-list');
      for (const mq of paper.matching.questions) {
        const isTarget = props.highlightedQuestionBlockId === mq.blockId;
        const isFocused = focusedStandaloneQNo === mq.number;
        const row = el(
          'div',
          [
            'ciyu-question-item',
            isTarget ? 'ciyu-block-highlight' : '',
            isFocused ? 'ciyu-question-item--focused' : '',
          ]
            .filter(Boolean)
            .join(' ')
        );
        row.dataset.blockId = mq.blockId;
        row.dataset.qNo = String(mq.number);
        row.id = mq.blockId;
        row.tabIndex = 0;
        row.addEventListener('click', () => {
          if (focusedStandaloneQNo !== mq.number) {
            focusedStandaloneQNo = mq.number;
            host.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
              n.classList.remove('ciyu-question-item--focused')
            );
            row.classList.add('ciyu-question-item--focused');
          }
        });
        const head = el('div', 'ciyu-question-head-row');
        head.appendChild(
          el('p', 'ciyu-question-stem ciyu-selectable-prose', `${mq.number}. ${mq.statement}`)
        );

        const rightWrap = el('div', 'ciyu-paper-actions');
        let matchPickerCls = 'ciyu-apple-menu-picker ciyu-apple-menu-picker--sm ciyu-exam-picker';
        if (matchingGraded && mq.selectedKey && mq.selectedKey === mq.answerKey) {
          matchPickerCls += ' ciyu-exam-picker--correct';
        } else if (matchingGraded && mq.selectedKey !== mq.answerKey) {
          matchPickerCls += ' ciyu-exam-picker--wrong';
        } else if (mq.selectedKey) {
          matchPickerCls += ' ciyu-exam-picker--filled';
        }
        const matchPickerBtn = el('button', matchPickerCls);
        matchPickerBtn.type = 'button';
        matchPickerBtn.setAttribute('aria-haspopup', 'menu');
        matchPickerBtn.setAttribute('aria-expanded', 'false');
        matchPickerBtn.append(
          el('span', 'ciyu-apple-menu-picker-label', mq.selectedKey ? `段落 ${mq.selectedKey}` : '段落'),
          createIcon('chevron-down', 'sm')
        );
        matchPickerBtn.addEventListener('click', () => {
          const menuItems: AppleMenuItem[] = [];
          if (mq.selectedKey) {
            menuItems.push(
              {
                label: '清空选择',
                icon: 'x',
                onSelect: () => callbacks.onAnswerObjective?.(mq.number, ''),
              },
              { type: 'separator' }
            );
          }
          for (const p of paper.matching.paragraphs) {
            const preview = p.text.replace(/\s+/g, ' ').trim();
            menuItems.push({
              label: `段落 ${p.letter}`,
              subtitle: preview.length > 28 ? `${preview.slice(0, 28)}…` : preview,
              checked: mq.selectedKey === p.letter,
              onSelect: () => callbacks.onAnswerObjective?.(mq.number, p.letter),
            });
          }
          toggleAppleMenu(matchPickerBtn, menuItems, { align: 'right', minWidth: 224 });
        });

        rightWrap.append(
          matchPickerBtn,
          createMistakeActionControl({
            paperId: paper.paperId,
            questionNumber: mq.number,
            blockId: mq.blockId,
            questionType: 'matching',
            stemPreview: mq.statement,
            myAnswer: mq.selectedKey || '未作答',
            correctAnswer: mq.answerKey,
          })
        );
        head.appendChild(rightWrap);
        row.appendChild(head);
        matchList.appendChild(row);
      }
      matchingSec.appendChild(matchList);
    }

    // 7. Part III · Section C 仔细阅读（双屏模式左屏专注文章，右屏承接 46–55 题与完整译文对照）
    const carefulSec = el('section', 'ciyu-surface ciyu-paper-section');
    carefulSec.dataset.paperSection = 'careful';
    const carefulHead = el('div', 'ciyu-bc-header');
    const carefulTitleWrap = el('div', 'ciyu-bc-title-wrap');
    carefulTitleWrap.appendChild(
      el(
        'h4',
        undefined,
        isPassageOnlyDual
          ? 'Part III · Section C（仔细阅读）'
          : 'Part III · Section C（仔细阅读 · 题随文后）'
      )
    );
    const carefulAllQs = paper.carefulReading.passages.flatMap((p) => p.questions);
    const cFirstNo = carefulAllQs[0]?.number;
    const cLastNo = carefulAllQs[carefulAllQs.length - 1]?.number;
    const cRangeLabel =
      cFirstNo && cLastNo ? (cFirstNo === cLastNo ? `第 ${cFirstNo} 题` : `${cFirstNo}–${cLastNo} 题`) : '仔细阅读';
    if (isPassageOnlyDual) {
      carefulTitleWrap.appendChild(el('span', 'ciyu-dual-reading-badge', `左原文 · 右侧作答 ${cRangeLabel}`));
    }
    carefulHead.appendChild(carefulTitleWrap);
    const cFilledCount = carefulAllQs.filter((q) => Boolean(q.selectedKey)).length;
    if (!isPassageOnlyDual) {
      const carefulTools = el('div', 'ciyu-bc-header-tools');
      if (callbacks.onResetReadingSection && (cFilledCount > 0 || carefulGraded)) {
        const isArmed = armedResetKey === 'careful-head';
        const clearCBtn = el(
          'button',
          isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
          isArmed ? '再点确认清空' : carefulGraded ? '清空重做' : '清空答案'
        );
        clearCBtn.type = 'button';
        clearCBtn.title = isArmed ? '3.5 秒内再次点击以清空仔细阅读作答' : '一键清空仔细阅读的全部作答';
        clearCBtn.addEventListener('click', () => {
          if (isArmed) {
            clearArmedReset();
            callbacks.onResetReadingSection?.('careful');
          } else {
            armResetConfirm('careful-head');
          }
        });
        carefulTools.appendChild(clearCBtn);
      }
      if (callbacks.onCheckReadingSection && !carefulGraded) {
        const btn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '核对答案');
        btn.type = 'button';
        btn.title = '单独判分仔细阅读';
        btn.addEventListener('click', () => {
          const missing = carefulAllQs.filter((q) => !q.selectedKey);
          if (missing.length > 0) {
            pendingGradeConfirm = { scope: 'careful', missingCount: missing.length, firstMissingNo: missing[0]?.number ?? null };
            render();
            return;
          }
          pendingGradeConfirm = null;
          callbacks.onCheckReadingSection?.('careful');
        });
        carefulTools.appendChild(btn);
      }
      if (carefulTools.childElementCount > 0) carefulHead.appendChild(carefulTools);
    }
    carefulSec.append(
      carefulHead,
      el(
        'blockquote',
        'ciyu-directions-box ciyu-selectable-prose',
        paper.carefulReading.directions
      )
    );
    if (pendingGradeConfirm && pendingGradeConfirm.scope === 'careful' && !carefulGraded && !isPassageOnlyDual) {
      const cb = el('div', 'ciyu-banner ciyu-banner--warn ciyu-inline-confirm-bar');
      const cm = el('div', 'ciyu-banner-main');
      cm.append(createIcon('alert-circle', 'sm'), el('span', undefined, `仔细阅读还有 ${pendingGradeConfirm.missingCount} 题未答，确定现在核对吗？`));
      const ca = el('div', 'ciyu-paper-actions');
      if (pendingGradeConfirm.firstMissingNo !== null) {
        const no = pendingGradeConfirm.firstMissingNo;
        const lb = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', `定位第 ${no} 题`);
        lb.type = 'button';
        lb.addEventListener('click', () => {
          pendingGradeConfirm = null;
          focusedStandaloneQNo = no;
          render();
          window.requestAnimationFrame(() => scrollToQuestionNumber(no));
        });
        ca.appendChild(lb);
      }
      const fb = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '仍然核对');
      fb.type = 'button';
      fb.addEventListener('click', () => {
        pendingGradeConfirm = null;
        callbacks.onCheckReadingSection?.('careful');
      });
      const xb = el('button', 'ciyu-mini-btn', '取消');
      xb.type = 'button';
      xb.addEventListener('click', () => { pendingGradeConfirm = null; render(); });
      ca.append(fb, xb);
      cb.append(cm, ca);
      carefulSec.appendChild(cb);
    }
    if (carefulGraded && !isPassageOnlyDual) {
      const cQs = paper.carefulReading.passages.flatMap((p) => p.questions);
      const cCorrect = cQs.filter((q) => q.selectedKey === q.answerKey).length;
      const cWrong = cQs.length - cCorrect;
      const cPct = cQs.length > 0 ? Math.round((cCorrect / cQs.length) * 100) : 0;
      const cStrip = el('div', 'ciyu-bc-score-strip');
      cStrip.appendChild(
        el(
          'span',
          'ciyu-bc-score-text',
          `仔细阅读核对完成：答对 ${cCorrect} / ${cQs.length}（正确率 ${cPct}% · 约 ${(cCorrect * 14.2).toFixed(1)} / ${(cQs.length * 14.2).toFixed(1)} 分）`
        )
      );
      const cActs = el('div', 'ciyu-bc-score-actions');
      if (cWrong > 0 && callbacks.onAddSectionWrongToMistakes) {
        const wBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', `错题入本 (${cWrong})`);
        wBtn.type = 'button';
        wBtn.addEventListener('click', () => callbacks.onAddSectionWrongToMistakes?.('careful'));
        cActs.appendChild(wBtn);
      }
      if (callbacks.onResetReadingSection) {
        const isArmed = armedResetKey === 'careful-strip';
        const rBtn = el(
          'button',
          isArmed ? 'ciyu-mini-btn ciyu-mini-btn--danger' : 'ciyu-mini-btn',
          isArmed ? '再点确认清空' : '清空重做'
        );
        rBtn.type = 'button';
        rBtn.addEventListener('click', () => {
          if (isArmed) {
            clearArmedReset();
            callbacks.onResetReadingSection?.('careful');
          } else {
            armResetConfirm('careful-strip');
          }
        });
        cActs.appendChild(rBtn);
      }
      cStrip.appendChild(cActs);
      carefulSec.appendChild(cStrip);
    }

    paper.carefulReading.passages.forEach((passage, pIdx) => {
      const pWrap = el('div', 'ciyu-detail-block');
      pWrap.dataset.carefulPassage = String(pIdx);
      if (isPassageOnlyDual) {
        pWrap.addEventListener('click', () => {
          const sel = root.ownerDocument?.getSelection?.();
          if (sel && !sel.isCollapsed) return;
          emitPaperFocusSync('careful', { carefulPassageIdx: pIdx });
        });
      }
      pWrap.appendChild(el('strong', 'ciyu-settings-title', passage.title));
      for (const para of passage.paragraphs) {
        pWrap.appendChild(el('p', 'ciyu-paper-prose ciyu-selectable-prose', para));
      }
      if (!isPassageOnlyDual) {
        const qList = el('ol', 'ciyu-question-list');
        for (const q of passage.questions) {
          const itemEl = renderChoiceQuestion(paper.paperId, q, 'careful_reading', true);
          itemEl.dataset.qNo = String(q.number);
          itemEl.tabIndex = 0;
          if (focusedStandaloneQNo === q.number) itemEl.classList.add('ciyu-question-item--focused');
          itemEl.addEventListener('click', () => {
            if (focusedStandaloneQNo !== q.number) {
              focusedStandaloneQNo = q.number;
              host.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
                n.classList.remove('ciyu-question-item--focused')
              );
              itemEl.classList.add('ciyu-question-item--focused');
            }
          });
          qList.appendChild(itemEl);
        }
        pWrap.appendChild(qList);
      }
      carefulSec.appendChild(pWrap);
    });

    // 8. Part IV · 汉译英
    const transSec = el('section', 'ciyu-surface ciyu-paper-section');
    transSec.dataset.paperSection = 'translation';
    transSec.dataset.blockId = paper.translation.blockId;
    transSec.append(
      el('h4', undefined, 'Part IV · Translation（汉译英）'),
      el('blockquote', 'ciyu-directions-box ciyu-selectable-prose', paper.translation.directions),
      el('p', 'ciyu-paper-prose', paper.translation.sourceZh)
    );
    if (props.dualPaneRole !== 'passage') {
      transSec.appendChild(
        buildExamWritingGraderCard({
          paperId: paper.paperId,
          kind: 'translation',
          promptText: `${paper.translation.directions}\n${paper.translation.sourceZh}`,
          referenceText: paper.translation.referenceEn,
          grade: props.writingGrades?.[`${paper.paperId}:translation`] ?? null,
          callbacks,
        })
      );
    }

    // 9. 参考答案、解析与参考译文（默认折叠）
    const ansSec = el('section', 'ciyu-surface ciyu-paper-section');
    ansSec.dataset.paperSection = 'answers';
    ansSec.appendChild(el('h4', undefined, '参考答案、解析与参考译文'));

    const toggleAns = el('button', 'ciyu-disclosure-btn');
    toggleAns.type = 'button';
    toggleAns.setAttribute('aria-expanded', String(props.answersExpanded));
    toggleAns.appendChild(
      el(
        'span',
        undefined,
        props.answersExpanded
          ? '收起参考答案、客观题解析与参考译文'
          : '展开参考答案、客观题解析与参考译文（默认折叠）'
      )
    );
    const chev = createIcon('chevron-down', 'sm');
    chev.classList.add('ciyu-disclosure-chevron');
    toggleAns.appendChild(chev);
    toggleAns.addEventListener('click', () =>
      callbacks.onToggleAnswers?.(!props.answersExpanded)
    );
    ansSec.appendChild(toggleAns);

    if (props.answersExpanded) {
      const table = el('table', 'ciyu-answer-table');
      const thead = el('thead');
      const hr = el('tr');
      hr.append(
        el('th', undefined, '分节'),
        el('th', undefined, '题号'),
        el('th', undefined, '参考答案')
      );
      thead.appendChild(hr);
      const tbody = el('tbody');
      for (const row of paper.answerSummaryRows) {
        const tr = el('tr');
        tr.append(
          el('td', undefined, row.sectionLabel),
          el('td', undefined, row.rangeLabel),
          el('td', undefined, row.answersText)
        );
        tbody.appendChild(tr);
      }
      table.append(thead, tbody);
      ansSec.appendChild(table);

      if (paper.writing.sampleEssay) {
        const wBox = el('div', 'ciyu-answer-box');
        wBox.append(
          el('strong', undefined, 'Part I 写作参考范文'),
          el('p', 'ciyu-paper-prose ciyu-selectable-prose', paper.writing.sampleEssay)
        );
        ansSec.appendChild(wBox);
      }
      if (paper.translation.referenceEn) {
        const tBox = el('div', 'ciyu-answer-box');
        tBox.append(
          el('strong', undefined, 'Part IV 翻译参考译文'),
          el('p', 'ciyu-paper-prose ciyu-selectable-prose', paper.translation.referenceEn)
        );
        ansSec.appendChild(tBox);
      }
    }

    host.append(
      writingSec,
      listeningSec,
      bankedSec,
      matchingSec,
      carefulSec,
      transSec,
      ansSec
    );

    // 若从错题本点击「回到原题 (#^blockId)」跳入，自动平滑滚动到目标题块
    if (
      props.highlightedQuestionBlockId &&
      props.highlightedQuestionBlockId !== lastScrolledBlockId
    ) {
      lastScrolledBlockId = props.highlightedQuestionBlockId;
      pendingJumpSection = null;
      window.requestAnimationFrame(() => {
        const target = host.querySelector<HTMLElement>(
          `[data-block-id="${props.highlightedQuestionBlockId}"]`
        );
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    } else if (!props.highlightedQuestionBlockId) {
      lastScrolledBlockId = null;
    }

    // 消费待跳转分节（卷首目录跳转 / 宽屏打开指定题型），在 DOM 挂载稳定后平滑滚到标题下方
    if (pendingJumpSection) {
      const targetSec = pendingJumpSection;
      pendingJumpSection = null;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          scrollToPaperSection(targetSec);
        });
      });
    }
  }

  function paperContentSig(p: ExamWorkspaceProps): string {
    const doc = p.activePaper;
    if (p.mode !== 'paper' || !doc) return `idx:${p.mode}:${p.filter}:${p.searchQuery}`;
    const ansSig = [
      ...doc.listening.groups.flatMap((g) => g.questions.map((q) => `${q.number}:${q.selectedKey || ''}`)),
      ...doc.bankedCloze.questions.map((q) => `${q.number}:${q.selectedKey || ''}`),
      ...doc.matching.questions.map((q) => `${q.number}:${q.selectedKey || ''}`),
      ...doc.carefulReading.passages.flatMap((ps) => ps.questions.map((q) => `${q.number}:${q.selectedKey || ''}`)),
    ].join(',');
    const transSig = Object.entries(p.bankedSentenceTranslations ?? {})
      .map(([k, v]) => `${k}:${v.status}:${v.visible ? 1 : 0}`)
      .join('|');
    const qTransSig = Object.entries(p.questionTranslations ?? {})
      .map(([k, v]) => `${k}:${v.status}:${v.visible ? 1 : 0}`)
      .join('|');
    return [
      doc.paperId,
      p.dualPaneRole || 'standalone',
      p.activeSection,
      p.graded ? 1 : 0,
      (p.checkedSections ?? []).join(','),
      p.bankedStudyMode ? 1 : 0,
      p.answersExpanded ? 1 : 0,
      p.isWideOpen ? 1 : 0,
      p.autoWideExam ? 1 : 0,
      p.highlightedQuestionBlockId || '',
      (p.uncertainQuestions ?? []).join(','),
      Object.keys(p.mistakeByQuestion ?? {}).join(','),
      doc.listening.audioSaved ? 1 : 0,
      doc.listening.transcriptSaved ? 1 : 0,
      doc.listening.playbackRate ?? 1,
      ansSig,
      transSig,
      qTransSig,
    ].join('::');
  }

  let lastPaperSig = '';

  function render(): void {
    cancelEmbedScrub();
    scrollSpyCleanup?.();
    scrollSpyCleanup = null;
    tocLensCleanup?.();
    tocLensCleanup = null;
    embedAudioBarEl = null;
    embedPlayBtnEl = null;
    embedBarEl = null;
    embedFillEl = null;
    embedThumbEl = null;
    embedCurTimeEl = null;
    embedDurTimeEl = null;
    lastPaperSig = paperContentSig(props);
    host.replaceChildren();
    if (props.mode === 'paper' && props.activePaper) {
      renderPaper();
    } else {
      renderIndex();
    }
  }

  // 单栏模式（非 passage-only）下：焦点位于做题区时支持段落匹配 A–P 与仔细阅读 A–D/1–4 键盘流（绝不劫持外部窗格输入）
  const onStandalonePaperKeydown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (props.mode !== 'paper' || props.dualPaneRole === 'passage' || !props.activePaper) return;
    if (!root.isConnected || root.hidden) return;
    const activeEl = root.ownerDocument?.activeElement as HTMLElement | null;
    if (
      !activeEl ||
      !root.contains(activeEl) ||
      activeEl.tagName === 'INPUT' ||
      activeEl.tagName === 'TEXTAREA' ||
      activeEl.tagName === 'SELECT' ||
      activeEl.isContentEditable
    ) {
      return;
    }
    const qHost = activeEl.closest<HTMLElement>('[data-q-no]');
    const curNo = qHost ? Number(qHost.dataset.qNo) : focusedStandaloneQNo;
    if (!curNo || !Number.isFinite(curNo)) return;

    const paper = props.activePaper;
    const matchQs = paper.matching.questions;
    const carefulQs = paper.carefulReading.passages.flatMap((p) => p.questions);
    const inMatch = matchQs.some((q) => q.number === curNo);
    const inCareful = !inMatch && carefulQs.some((q) => q.number === curNo);
    if (!inMatch && !inCareful) return;

    const list = inMatch ? matchQs : carefulQs;
    const idx = list.findIndex((q) => q.number === curNo);

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const nextIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
      if (nextIdx >= 0 && nextIdx < list.length) {
        e.preventDefault();
        e.stopPropagation();
        focusedStandaloneQNo = list[nextIdx].number;
        const target = host.querySelector<HTMLElement>(`[data-q-no="${focusedStandaloneQNo}"]`);
        host.querySelectorAll('.ciyu-question-item--focused').forEach((n) =>
          n.classList.remove('ciyu-question-item--focused')
        );
        target?.classList.add('ciyu-question-item--focused');
        target?.focus?.();
        target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onAnswerObjective?.(curNo, '');
      return;
    }
    if (inMatch && /^[a-zA-Z]$/u.test(e.key)) {
      const letter = e.key.toUpperCase();
      if (paper.matching.paragraphs.some((p) => p.letter === letter)) {
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          matchQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (idx + 1 < matchQs.length ? matchQs[idx + 1] : null);
        if (nextEmpty) focusedStandaloneQNo = nextEmpty.number;
        callbacks.onAnswerObjective?.(curNo, letter);
      }
      return;
    }
    if (inCareful) {
      const kMap: Record<string, string> = { a: 'A', b: 'B', c: 'C', d: 'D', '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
      const picked = kMap[e.key.toLowerCase()];
      if (picked) {
        e.preventDefault();
        e.stopPropagation();
        const nextEmpty =
          carefulQs.find((q) => q.number > curNo && !q.selectedKey) ??
          (idx + 1 < carefulQs.length ? carefulQs[idx + 1] : null);
        if (nextEmpty) focusedStandaloneQNo = nextEmpty.number;
        callbacks.onAnswerObjective?.(curNo, picked);
      }
    }
  };
  root.addEventListener('keydown', onStandalonePaperKeydown);

  render();

  return {
    element: root,
    update(nextProps) {
      const prevMode = props.mode;
      const prevPaperId = props.activePaper?.paperId;
      const nextPaperId = nextProps.activePaper?.paperId ?? null;
      if (nextPaperId !== lastActivePaperId) {
        lastActivePaperId = nextPaperId;
        activeBankedNo = null;
        bankedPosFilter = 'all';
        peekedBankWordKey = null;
        bankedCollectOpen = false;
        bankedCollectSelected.clear();
        bankedMistakesExpanded = null;
        clearArmedReset();
        pendingGradeConfirm = null;
        focusedStandaloneQNo = null;
      }
      const prevSection = props.activeSection;
      const prevBankedNo = activeBankedNo;
      const nextSig = paperContentSig(nextProps);
      props = nextProps;

      // 120Hz 快速路径：音频播放进度更新、切换选词填空焦点空位或右屏切译文 tab 时，
      // 跳过 900 节点整卷重建，仅 0.05ms 原地同步播放器与高亮！
      if (props.mode === 'paper' && props.activePaper && nextSig === lastPaperSig) {
        patchEmbeddedAudioInPlace();
        if (props.dualPaneRole === 'passage') {
          const nextBankedNo = props.activeBankedNo ?? prevBankedNo;
          if (nextBankedNo !== prevBankedNo) {
            activeBankedNo = nextBankedNo ?? null;
            host.querySelectorAll<HTMLElement>('.ciyu-bc-slot--active').forEach((n) =>
              n.classList.remove('ciyu-bc-slot--active')
            );
            if (activeBankedNo !== null) {
              host
                .querySelector<HTMLElement>(`.ciyu-bc-slot[data-blank-no="${activeBankedNo}"]`)
                ?.classList.add('ciyu-bc-slot--active');
            }
          }
        }
        return;
      }

      if (
        props.mode === 'paper' &&
        props.activePaper &&
        props.activeSection &&
        (props.activeSection !== prevSection ||
          prevMode !== 'paper' ||
          props.activePaper.paperId !== prevPaperId)
      ) {
        if (props.activeSection !== 'writing' || prevSection !== 'writing') {
          pendingJumpSection = props.activeSection;
        }
      }
      render();
    },
    destroy() {
      cancelEmbedScrub();
      clearArmedReset();
      clearAllTimers();
      root.removeEventListener('keydown', onStandalonePaperKeydown);
      scrollSpyCleanup?.();
      scrollSpyCleanup = null;
      tocLensCleanup?.();
      tocLensCleanup = null;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('ciyu:scroll-paper-anchor', onAnchorEvent);
      }
      closeRingsModal?.();
      closeRingsModal = null;
      root.remove();
    },
  };
}
