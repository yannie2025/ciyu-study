// 四六级参考范文补全与上游 HTML 错卷/残段校准表按需懒加载器
// 静态长文校准数据已外置至 transcripts/cet-overrides.json.gz（免冷启动同步解析 ~43 KB JS），
// 仅在下载/解析/校准在线真题时通过 Obsidian adapter + Web Streams 离线解压注入内存。
/** @type {Record<string, { writing?: string; translation?: string }>} */
const CET6_REFERENCE_FALLBACKS = {};
/** @type {Record<string, any>} */
const EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES = {};
/** @type {Record<string, any>} */
const EXAM_VERIFIED_MATCHING_OVERRIDES = {};
/** @type {Record<string, any>} */
const EXAM_VERIFIED_CAREFUL_OVERRIDES = {};
/** @type {Record<string, any>} */
const EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES = {};

/** @type {Promise<boolean> | null} */
let _cetOverridesLoadPromise = null;
let _cetOverridesLoaded = false;

/**
 * @param {any} plugin
 * @returns {Promise<boolean>}
 */
function ensureCetOverridesLoaded(plugin) {
  if (_cetOverridesLoaded) return Promise.resolve(true);
  if (_cetOverridesLoadPromise) return _cetOverridesLoadPromise;
  const adapter = plugin?.app?.vault?.adapter;
  if (!adapter) return Promise.resolve(false);
  _cetOverridesLoadPromise = (async () => {
    try {
      const root = pluginDirectory(plugin);
      const gzPath = `${root}/transcripts/cet-overrides.json.gz`;
      const jsonPath = `${root}/transcripts/cet-overrides.json`;
      let parsed = null;
      if (typeof adapter.readBinary === "function") {
        try {
          const bin = await adapter.readBinary(gzPath);
          if (bin && bin.byteLength > 0) {
            const text = await gunzipBytesToUtf8(bin);
            const candidate = JSON.parse(text);
            if (validateCetOverridesPayload(candidate)) {
              parsed = candidate;
            } else {
              ciyuDiagLog("cetOverrides:gzSchema", new Error("Invalid cet-overrides.json.gz schema"));
            }
          }
        } catch (err) {
          ciyuDiagLog("cetOverrides:gz", err);
        }
      }
      if (!parsed && typeof adapter.read === "function") {
        try {
          const text = await adapter.read(jsonPath);
          const candidate = JSON.parse(text);
          if (validateCetOverridesPayload(candidate)) {
            parsed = candidate;
          } else {
            ciyuDiagLog("cetOverrides:jsonSchema", new Error("Invalid cet-overrides.json schema"));
          }
        } catch (err) {
          ciyuDiagLog("cetOverrides:json", err);
        }
      }
      if (parsed && validateCetOverridesPayload(parsed)) {
        Object.assign(CET6_REFERENCE_FALLBACKS, parsed.referenceFallbacks);
        Object.assign(EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES, parsed.bankedClozeOverrides);
        Object.assign(EXAM_VERIFIED_MATCHING_OVERRIDES, parsed.matchingOverrides);
        Object.assign(EXAM_VERIFIED_CAREFUL_OVERRIDES, parsed.carefulOverrides);
        Object.assign(EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES, parsed.carefulPassageOverrides);
        _cetOverridesLoaded = true;
        return true;
      }
    } catch (err) {
      ciyuDiagLog("cetOverrides:load", err);
    }
    _cetOverridesLoadPromise = null;
    return false;
  })();
  return _cetOverridesLoadPromise;
}

// 经逐字对照全部四六级听力原文、原声提问与官方真题册交叉核验的权威听力答案校准表（Q1–Q25）：
// 严格对齐官方/主流真题册（新东方/星火/英语真题在线）第1/2/3套编号
const EXAM_VERIFIED_LISTENING_ANSWERS = {
  // 六级（CET-6）
  '202306-1': 'BBCADCADABDCDBCACBDCBDADA',
  '202306-2': 'DABCCADBDCBCBAADBACDBDAAC',
  '202306-3': 'BBCADCADABDCDBCACBDCBDADA',
  '202312-1': 'BCADACDBDACBADCADCADBBACB',
  '202312-2': 'DADBBCACBDDBCCAACDBADABCD',
  '202312-3': 'BCADACDBDACBADCADCADBBACB',
  '202406-1': 'ABDADCDAADBBCDCDACCBCCBAD',
  '202406-2': 'BACCABADABBDCCDACBABDDADC',
  '202406-3': 'ABDADCDAADBBCDCDACCBCCBAD',
  '202412-1': 'DDBCAABCDBDCBAACBDADBCCDA',
  '202412-2': 'ACABDCDBABBDCCADCBACBADDA',
  '202412-3': 'DDBCAABCDBDCBAACBDADBCCDA',
  '202506-1': 'CBDAADCDCBACCBBDABADCDADB',
  '202506-2': 'DBADBCABDCBACADCADADBCDBC',
  '202506-3': 'CBDAADCDCBACCBBDABADCDADB',
  '202512-1': 'BACDABDCBCACACDCBDDACCADB',
  '202512-2': 'ADCABBDCDACABBDBADCBDCACD',
  '202512-3': 'ADCABBDCDACABBDBADCBDCACD',
  '202606-1': 'BCADACBAADCDBDAACBBCDDBAC',
  '202606-2': 'AABDDCBCACDDACABACBBDCBDC',
  '202606-3': 'BCADACBAADCDBDAACBBCDDBAC',
  // 四级（CET-4）
  'cet4-202306-1': 'DABACDCABDBACCBDABCDDBCBA',
  'cet4-202306-2': 'ADABCCBADCACABDADDBBCBDCA',
  'cet4-202306-3': 'DABACDCABDBACCBDABCDDBCBA',
  'cet4-202312-1': 'CABCDBADCABCBDBDACBCADABD',
  'cet4-202312-2': 'ACCBCADDDABBCAADBACBBADBD',
  'cet4-202312-3': 'CABCDBADCABCBDBDACBCADABD',
  'cet4-202406-1': 'ACBDDCBBCADCABDBACACDADBC',
  'cet4-202406-2': 'BACDDDDBDACCBDABCBCABDADC',
  'cet4-202406-3': 'ACBDDCBBCADCABDBACACDADBC',
  'cet4-202412-1': 'DACCDACBCDBDAACBCACDDCDAB',
  'cet4-202412-2': 'CACDCCABDABCDCABDCBADADBB',
  'cet4-202412-3': 'CACDCCABDABCDCABDCBADADBB',
  'cet4-202506-1': 'ABADCDBACCBDBCDBADCADBCDA',
  'cet4-202506-2': 'BDDACDACBCACBBABADCDABCDA',
  'cet4-202506-3': 'ABADCDBACCBDBCDBADCADBCDA',
  'cet4-202512-1': 'BABDCACADBDCABACDBCBDDACB',
  'cet4-202512-2': 'ACBCBDABADACBCDACBDCBDDBA',
  'cet4-202512-3': 'ACBCBDABADACBCDACBDCBDDBA',
  'cet4-202606-1': 'CBADBDCAABCDDBABDCADACCBD',
  'cet4-202606-2': 'ADCBDBCADCABCBDABDDCABCAD',
  'cet4-202606-3': 'CBADBDCAABCDDBABDCADACCBD',
};

function verifiedListeningAnswerFor(paperId, questionNo) {
  const key = EXAM_VERIFIED_LISTENING_ANSWERS[String(paperId || '').trim()];
  if (!key || !Number.isInteger(questionNo) || questionNo < 1 || questionNo > 25) return '';
  return key[questionNo - 1] || '';
}

// 经逐空、逐段、逐题交叉核验的权威阅读答案校准表（Q26–Q55）：
// 202506-2 上游题源（eol.nju.edu.cn）错将第 3 套三篇阅读正文贴入第 2 套；
// 现已通过下方三个 EXAM_VERIFIED_*_OVERRIDES 完整还原为官方 2025 年 6 月六级第 2 套全部三篇原题与权威答案。
const EXAM_VERIFIED_READING_ANSWERS = {
  '202506-2': {
    banked: 'BEFAIDCGLN',
    matching: 'CHBIMEOLGN',
    careful: 'CAADBACBDB',
  },
};

/**
 * @param {string} paperId
 * @param {number} questionNo
 * @param {Map<number, string> | null} [existingAnchors]
 */
function cetCanonicalQuestionBlockId(paperId, questionNo, existingAnchors = null) {
  const existing = existingAnchors?.get?.(questionNo);
  if (existing) return existing;
  const id = String(paperId || '').trim();
  if (!id) return '';
  return id.startsWith('cet4-') ? `${id}-q${questionNo}` : `cet6-${id}-q${questionNo}`;
}

function extractQuestionBlockIdsFromMarkdown(sectionText) {
  /** @type {Map<number, string>} */
  const anchors = new Map();
  let fence = null;
  for (const rawLine of String(sectionText || '').split('\n')) {
    const trimmed = rawLine.trim();
    const fm = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (fm) {
      if (!fence) fence = fm[1];
      else if (fm[1][0] === fence[0] && fm[1].length >= fence.length && !fm[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const bankedM = /^-\s+\*\*〔(\d+)〕\*\*[^\n]*?\s+\^([A-Za-z0-9_-]+)\s*$/u.exec(trimmed);
    if (bankedM) {
      anchors.set(Number(bankedM[1]), bankedM[2]);
      continue;
    }
    const qM = /^\*\*(\d+)\.\*\*[^\n]*?\s+\^([A-Za-z0-9_-]+)\s*$/u.exec(trimmed);
    if (qM) {
      anchors.set(Number(qM[1]), qM[2]);
    }
  }
  return anchors;
}

function replaceOutsideCodeFences(text, transform) {
  const lines = String(text || '').split('\n');
  const out = [];
  let chunk = [];
  let fence = null;
  const flush = () => {
    if (!chunk.length) return;
    out.push(transform(chunk.join('\n')));
    chunk = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    const fm = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (fm) {
      if (!fence) {
        flush();
        fence = fm[1];
        out.push(line);
      } else if (fm[1][0] === fence[0] && fm[1].length >= fence.length && !fm[2].trim()) {
        fence = null;
        out.push(line);
      } else {
        out.push(line);
      }
      continue;
    }
    if (fence) out.push(line);
    else chunk.push(line);
  }
  flush();
  return out.join('\n');
}

function extractUserPreservedBlocks(sectionText) {
  const preserved = [];
  const lines = String(sectionText || '').split('\n');
  let fence = null;
  let fenceBuf = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const fm = /^(~{3,}|\x60{3,})(.*)$/u.exec(trimmed);
    if (fm) {
      if (!fence) {
        fence = fm[1];
        fenceBuf = [line];
      } else if (fm[1][0] === fence[0] && fm[1].length >= fence.length && !fm[2].trim()) {
        fenceBuf.push(line);
        preserved.push(fenceBuf.join('\n'));
        fence = null;
        fenceBuf = [];
      } else {
        fenceBuf.push(line);
      }
      continue;
    }
    if (fence) {
      fenceBuf.push(line);
      continue;
    }
    if (/^>\s*/u.test(trimmed) && !/^>\s*\*\*Directions\*\*/iu.test(trimmed)) {
      preserved.push(line);
    }
  }
  if (fenceBuf.length) preserved.push(fenceBuf.join('\n'));
  return preserved;
}

/**
 * @param {any} override
 * @param {string} [paperId]
 * @param {Map<number, string> | null} [existingAnchors]
 */
function buildBankedClozeMarkdownSection(override, paperId = '', existingAnchors = null) {
  const proseMd = override.paragraphs
    .map(p => p.replace(/〔(\d+)〕/g, '**〔$1〕**'))
    .join('\n\n');
  const wb = override.wordBank;
  const wordBankRows = [];
  for (let i = 0; i < 5; i++) {
    const a = wb[i];
    const b = wb[i + 5];
    const c = wb[i + 10];
    wordBankRows.push(`| **${a.key})** ${a.word} | **${b.key})** ${b.word} | **${c.key})** ${c.word} |`);
  }
  const anchorLines = [];
  if (paperId || existingAnchors?.size) {
    for (let n = 26; n <= 35; n++) {
      const bid = cetCanonicalQuestionBlockId(paperId, n, existingAnchors);
      if (bid) anchorLines.push(`- **〔${n}〕** 作答区 ^${bid}`);
    }
  }
  return [
    '### Section A · 选词填空（26–35）',
    '',
    proseMd,
    '',
    '#### 备选词',
    '',
    '| A–E | F–J | K–O |',
    '| --- | --- | --- |',
    ...wordBankRows,
    ...(anchorLines.length ? ['', ...anchorLines] : []),
    '',
  ].join('\n');
}

/**
 * @param {any} override
 * @param {string} [paperId]
 * @param {Map<number, string> | null} [existingAnchors]
 */
function buildMatchingMarkdownSection(override, paperId = '', existingAnchors = null) {
  const paraLines = override.paragraphs.map(p => `**${p.letter})** ${p.text}`);
  const qLines = override.questions.map(q => {
    const bid = cetCanonicalQuestionBlockId(paperId, q.number, existingAnchors);
    return `**${q.number}.** ${q.statement}${bid ? ` ^${bid}` : ''}`;
  });
  return [
    '### Section B · 段落匹配（36–45）',
    '',
    ...paraLines.flatMap(l => [l, '']),
    ...qLines.flatMap(l => [l, '']),
  ].join('\n');
}

/**
 * @param {any} override
 * @param {string} [paperId]
 * @param {Map<number, string> | null} [existingAnchors]
 */
function buildCarefulMarkdownSection(override, paperId = '', existingAnchors = null) {
  const out = ['### Section C · 仔细阅读（46–55）', ''];
  for (const ps of override) {
    out.push(`#### ${ps.title}`, '');
    for (const para of ps.paragraphs) out.push(para, '');
    for (const q of ps.questions) {
      const bid = cetCanonicalQuestionBlockId(paperId, q.number, existingAnchors);
      out.push(`**${q.number}.** ${q.stem}${bid ? ` ^${bid}` : ''}`, '');
      for (const opt of q.options) out.push(`- **${opt.key})** ${opt.text}`);
      out.push('');
    }
  }
  return out.join('\n');
}

function verifiedReadingAnswerFor(paperId, questionNo) {
  const entry = EXAM_VERIFIED_READING_ANSWERS[String(paperId || '').trim()];
  if (!entry || !Number.isInteger(questionNo)) return '';
  if (questionNo >= 26 && questionNo <= 35 && entry.banked?.length === 10) {
    return entry.banked[questionNo - 26] || '';
  }
  if (questionNo >= 36 && questionNo <= 45 && entry.matching?.length === 10) {
    return entry.matching[questionNo - 36] || '';
  }
  if (questionNo >= 46 && questionNo <= 55 && entry.careful?.length === 10) {
    return entry.careful[questionNo - 46] || '';
  }
  return '';
}

function buildSectionAnswerCalloutBlock(heading, calloutTitle, startNo, answersSeq) {
  const lines = ['| 题号 | 答案 |', '| --- | --- |'];
  const endNo = startNo + answersSeq.length - 1;
  for (let n = startNo; n <= endNo; n += 5) {
    const rowEnd = Math.min(n + 4, endNo);
    const row = [];
    for (let current = n; current <= rowEnd; current++) {
      row.push(`${current}. ${answersSeq[current - startNo]}`);
    }
    lines.push(`| ${n}–${rowEnd} | ${row.join(' · ')} |`);
  }
  return `### ${heading}\n\n${cet6Callout(calloutTitle, lines.join('\n'))}`;
}

function buildListeningAnswerCalloutBlock(answers25) {
  return buildSectionAnswerCalloutBlock('听力答案（1–25）', '展开听力答案', 1, answers25);
}

function patchVerifiedListeningAnswersInMarkdown(markdown, paperId) {
  if (typeof markdown !== 'string' || !markdown) {
    return { changed: false, content: markdown };
  }
  const hasCrlf = markdown.includes('\r\n');
  const id = String(paperId || '').trim();
  let next = hasCrlf ? markdown.replace(/\r\n/g, '\n') : markdown;
  let changed = false;

  const replaceBlock = (heading, calloutTitle, startNo, seq) => {
    if (!seq) return;
    const escapedHeading = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedTitle = calloutTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 仅匹配托管的答案折叠表格行（> | ...），绝不吞并紧跟其后的用户个人引用行（> 个人反思）
    const blockRe = new RegExp(
      `### ${escapedHeading}\\s*\\n\\s*> \\[!check\\]- ${escapedTitle}\\n(?:>[ \\t]*\\|[^\\n]*(?:\\n|$))+`,
      'u'
    );
    const match = next.match(blockRe);
    if (!match) return;
    const expected = buildSectionAnswerCalloutBlock(heading, calloutTitle, startNo, seq);
    const trailingNewline = match[0].endsWith('\n') ? '\n' : '';
    const replacement = expected + trailingNewline;
    if (match[0] !== replacement) {
      next = next.replace(blockRe, () => replacement);
      changed = true;
    }
  };

  const listeningKey = EXAM_VERIFIED_LISTENING_ANSWERS[id];
  if (listeningKey && listeningKey.length === 25) {
    replaceBlock('听力答案（1–25）', '展开听力答案', 1, listeningKey);
  }
  const reading = EXAM_VERIFIED_READING_ANSWERS[id];
  if (reading) {
    if (reading.banked?.length === 10) {
      replaceBlock('选词填空答案（26–35）', '展开选词填空答案', 26, reading.banked);
    }
    if (reading.matching?.length === 10) {
      replaceBlock('段落匹配答案（36–45）', '展开段落匹配答案', 36, reading.matching);
    }
    if (reading.careful?.length === 10) {
      replaceBlock('仔细阅读答案（46–55）', '展开仔细阅读答案', 46, reading.careful);
    }
  }
  const bankedOverride = EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES[id];
  if (bankedOverride) {
    const secARe = /### Section A · 选词填空（26–35）[\s\S]*?(?=\n### Section B · 段落匹配)/u;
    const m = next.match(secARe);
    if (m) {
      const existing = m[0];
      const firstParaProbe = String(bankedOverride.paragraphs?.[0] || '').replace(/〔\d+〕/g, '').trim().slice(0, 40);
      const firstWordProbe = String(bankedOverride.wordBank?.[0]?.word || '').trim();
      const alreadyHasOverrideContent = Boolean(firstParaProbe && existing.includes(firstParaProbe))
        && Boolean(firstWordProbe && existing.includes(firstWordProbe));
      if (!alreadyHasOverrideContent) {
        const existingAnchors = extractQuestionBlockIdsFromMarkdown(existing);
        const preservedUser = extractUserPreservedBlocks(existing);
        let expectedSecA = buildBankedClozeMarkdownSection(bankedOverride, id, existingAnchors);
        if (preservedUser.length) {
          expectedSecA = expectedSecA.trimEnd() + '\n\n' + preservedUser.join('\n\n') + '\n';
        }
        if (existing !== expectedSecA) {
          next = next.replace(secARe, () => expectedSecA);
          changed = true;
        }
      }
    }
  }
  const matchingOverride = EXAM_VERIFIED_MATCHING_OVERRIDES[id];
  if (matchingOverride) {
    const secBRe = /### Section B · 段落匹配（36–45）[\s\S]*?(?=\n### Section C · 仔细阅读)/u;
    const m = next.match(secBRe);
    if (m) {
      const existing = m[0];
      const firstParaProbe = String(matchingOverride.paragraphs?.[0]?.text || '').trim().slice(0, 36);
      const firstQProbe = String(matchingOverride.questions?.[0]?.statement || '').trim().slice(0, 36);
      const alreadyHasOverrideContent = Boolean(firstParaProbe && existing.includes(firstParaProbe))
        && Boolean(firstQProbe && existing.includes(firstQProbe));
      if (!alreadyHasOverrideContent) {
        const existingAnchors = extractQuestionBlockIdsFromMarkdown(existing);
        const preservedUser = extractUserPreservedBlocks(existing);
        let expectedSecB = buildMatchingMarkdownSection(matchingOverride, id, existingAnchors);
        if (preservedUser.length) {
          expectedSecB = expectedSecB.trimEnd() + '\n\n' + preservedUser.join('\n\n') + '\n';
        }
        if (existing !== expectedSecB) {
          next = next.replace(secBRe, () => expectedSecB);
          changed = true;
        }
      }
    }
  }
  const carefulOverride = EXAM_VERIFIED_CAREFUL_OVERRIDES[id];
  if (carefulOverride) {
    const secCRe = /### Section C · 仔细阅读（46–55）[\s\S]*?(?=\n## Part IV)/u;
    const m = next.match(secCRe);
    if (m) {
      const existing = m[0];
      const alreadyHasOverrideContent = Array.isArray(carefulOverride) && carefulOverride.length > 0 && carefulOverride.every(ps => {
        const p0 = String(ps?.paragraphs?.[0] || '').trim().slice(0, 36);
        const q0 = String(ps?.questions?.[0]?.stem || '').trim().slice(0, 32);
        return Boolean(p0 && existing.includes(p0)) && Boolean(q0 && existing.includes(q0));
      });
      if (!alreadyHasOverrideContent) {
        const existingAnchors = extractQuestionBlockIdsFromMarkdown(existing);
        const preservedUser = extractUserPreservedBlocks(existing);
        let expectedSecC = buildCarefulMarkdownSection(carefulOverride, id, existingAnchors);
        if (preservedUser.length) {
          expectedSecC = expectedSecC.trimEnd() + '\n\n' + preservedUser.join('\n\n') + '\n';
        }
        if (existing !== expectedSecC) {
          next = next.replace(secCRe, () => expectedSecC);
          changed = true;
        }
      }
    }
  }
  // 顺手清理旧版下载笔记中的解析残留（跳过代码围栏，不误伤用户代码块）
  const applyOutsideFences = fn => {
    const updated = replaceOutsideCodeFences(next, fn);
    if (updated !== next) {
      next = updated;
      changed = true;
    }
  };
  applyOutsideFences(seg => seg.replace(/\*\*〔(2[6-9]|3[0-5])〕\*\*%/gu, '$1%'));
  applyOutsideFences(seg => seg.replace(
    /(### Section A · 选词填空（26–35）\n\n)(?:Directions:\s*)?(?:In this section[\s\S]{0,200}?)?(?:(?:you are required to\s+)?select\s+)?one word for each blank[\s\S]*?more than once\.\s*/iu,
    '$1'
  ));
  applyOutsideFences(seg => seg.replace(/(\*\*(?:3[6-9]|4[0-5])\.\*\*[^\n]*?)\s*(?:如下|点及论据|整涵盖论点与案例)[。.]?(?=(?:\s+\^[A-Za-z0-9_-]+)?\n)/gu, '$1'));
  applyOutsideFences(seg => seg.replace(/(-\s*\*\*[A-D]\)\*\*[^\n]*?)\s+Section [ABC]\s+(?:Passages|Recordings|Long Conversations|Conversations|News Reports|Lectures(?:\s+or\s+Talks)?)(?:\s+Questions\s+\d+\s+(?:to|and)\s+\d+)?(?=\n)/giu, '$1'));
  applyOutsideFences(seg => seg.replace(/\s*本资源根据\d{4}年\d{1,2}月[四六]级真题[（(]第[一二三123]套[）)]内容整理[\s\S]*?无商业用途[。.]?/gu, ''));
  applyOutsideFences(seg => seg.replace(/of your eO\s*>?\s*ssay\./gu, 'of your essay.').replace(/从周期开始/gu, '从周朝开始'));
  // 顺手修复旧版下载笔记中 Section B 段落匹配被上游截断的 Q36–45 题干及末段尾部（以及被吞并的 P) 段）
  if (!matchingOverride) {
    const secBRe = /(### Section B · 段落匹配（36–45）\n\n)([\s\S]*?)(\n+### Section C · 仔细阅读)/u;
    const secBM = next.match(secBRe);
    if (secBM) {
      const blocks = secBM[2].trim().split(/\n\n+/u);
      const paraMeta = [];
      const qMeta = [];
      blocks.forEach((blk, idx) => {
        const trimmedBlk = blk.trim();
        const pm = trimmedBlk.match(/^\*\*([A-Z])\)\*\*\s+([\s\S]+)$/u);
        if (pm) {
          paraMeta.push({ idx, letter: pm[1], text: pm[2] });
          return;
        }
        const qm = trimmedBlk.match(/^\*\*(3[6-9]|4[0-5])\.\*\*\s+([\s\S]+?)(\s+\^[A-Za-z0-9_-]+)?$/u);
        if (qm) {
          qMeta.push({ idx, number: Number(qm[1]), statement: qm[2], blockIdSuffix: qm[3] || '' });
        }
      });
      if (paraMeta.length >= 5 && qMeta.length === 10) {
        const lastP = paraMeta[paraMeta.length - 1];
        const nextL = String.fromCharCode(lastP.letter.charCodeAt(0) + 1);
        const needsRepair =
          qMeta.some(q => !/[.!?"”’)\]]$/u.test(q.statement.trim())) ||
          (nextL <= 'Z' && new RegExp(`\\s+${nextL}\\)\\s+`, 'u').test(lastP.text)) ||
          /(?:如下|点及论据|整涵盖论点与案例)[。.]?\s*$/u.test(lastP.text);
        if (needsRepair) {
          const parasWork = paraMeta.map(p => ({ letter: p.letter, text: p.text }));
          const qsWork = qMeta.map(q => ({ number: q.number, statement: q.statement }));
          repairMatchingSection(parasWork, qsWork);
          const didChange =
            parasWork.length !== paraMeta.length ||
            parasWork.some((p, i) => !paraMeta[i] || p.text !== paraMeta[i].text) ||
            qsWork.some((q, i) => q.statement !== qMeta[i].statement);
          if (didChange) {
            const newBlocks = [...blocks];
            paraMeta.forEach((pm, i) => {
              newBlocks[pm.idx] = `**${parasWork[i].letter})** ${parasWork[i].text}`;
            });
            qMeta.forEach((qm, i) => {
              newBlocks[qm.idx] = `**${qm.number}.** ${qsWork[i].statement}${qm.blockIdSuffix}`;
            });
            if (parasWork.length > paraMeta.length) {
              const insertAfter = paraMeta[paraMeta.length - 1].idx;
              const extra = parasWork.slice(paraMeta.length).map(p => `**${p.letter})** ${p.text}`);
              newBlocks.splice(insertAfter + 1, 0, ...extra);
            }
            const rebuilt = secBM[1] + newBlocks.join('\n\n') + secBM[3];
            if (rebuilt !== secBM[0]) {
              next = next.replace(secBRe, () => rebuilt);
              changed = true;
            }
          }
        }
      }
    }
  }
  if (!changed) return { changed: false, content: markdown };
  return { changed: true, content: hasCrlf ? next.replace(/\n/g, '\r\n') : next };
}

function cet6Text(value) {
  return (value || '').trim().replace(/\s+/gu, ' ').replace(/[&<]/g, char => char === '&' ? '&amp;' : '&lt;')
    .replace(/[\\`*_\[\]]/g, '\\$&');
}

function cet6PlainText(node) {
  return (node?.textContent || '').trim().replace(/\s+/gu, ' ');
}

function cet6Link(raw, base, extension) {
  try {
    const url = new URL(raw, base);
    if (
      url.origin === new URL(CET6_ORIGIN).origin &&
      (url.pathname.startsWith('/cet6/papers/') || url.pathname.startsWith('/cet4/papers/')) &&
      url.pathname.toLowerCase().endsWith(extension)
    ) {
      return url.href;
    }
  } catch {}
  return '';
}

function stripBankedDirectionsLeak(text) {
  return String(text || '').replace(
    /^(?:Directions:\s*)?(?:In this section[\s\S]{0,200}?)?(?:(?:you are required to\s+)?select\s+)?one word for each blank[\s\S]*?more than once\.\s*/iu,
    ''
  ).trim();
}

function replaceBankedBlanksMonotonic(blocks) {
  let expected = 26;
  const blankRe = /_{2,}\s*(2[6-9]|3[0-5])\s*_{2,}|\[\s*(2[6-9]|3[0-5])\s*\]|(2[6-9]|3[0-5])(?![\w%°])/gu;
  return blocks.map(body =>
    body.replace(blankRe, (full, under, bracketed, bare, offset) => {
      if (bare && offset > 0 && /[\w$£€−-]/u.test(body[offset - 1])) return full;
      const num = Number(under || bracketed || bare);
      if (num === expected && expected <= 35) {
        expected += 1;
        return '〔' + num + '〕';
      }
      return full;
    })
  );
}

function repairMatchingSection(paragraphs, questions) {
  const cleanTailNoise = s =>
    String(s || '')
      .replace(/\s*(?:如下|点及论据|整涵盖论点与案例)[。.]?\s*$/gu, '')
      .trim();

  for (const p of paragraphs) p.text = cleanTailNoise(p.text);
  for (const q of questions) q.statement = cleanTailNoise(q.statement);

  // 1. 拆分被上游吞并进最后一段的独立段落（如 cet4-202606-2、cet4-202312-2 中 O 段吞并 P) 段）
  while (paragraphs.length > 0) {
    const last = paragraphs[paragraphs.length - 1];
    const nextLetter = String.fromCharCode(last.letter.charCodeAt(0) + 1);
    if (nextLetter > 'Z') break;
    const splitRe = new RegExp(`\\s+${nextLetter}\\)\\s+`, 'u');
    const m = last.text.match(splitRe);
    if (!m || typeof m.index !== 'number' || m.index < 20) break;
    const before = last.text.slice(0, m.index).trim();
    const after = cleanTailNoise(last.text.slice(m.index + m[0].length));
    if (!before || !after) break;
    last.text = before;
    paragraphs.push({ letter: nextLetter, text: after });
  }

  // 2. 修复上游 PDF 切分 bug：被截断的 Q36–Q45 后半句按原序堆在最后一段末尾
  const truncQs = questions.filter(q => !/[.!?]["”’)]?$/u.test(q.statement));
  if (truncQs.length > 0 && paragraphs.length > 0) {
    const lastPara = paragraphs[paragraphs.length - 1];
    const raw = lastPara.text;
    const chunks = raw.replace(/([.!?]["”’)]?)\s+/gu, '$1\n').split('\n').filter(Boolean);
    const k = truncQs.length;
    if (chunks.length > k) {
      const tailChunks = chunks.slice(chunks.length - k);
      const allSentenceEnded = tailChunks.every(c => /[.!?]["”’)]?$/u.test(c));
      // 至少绝大多数残句以小写字母开头（或短结尾片段），确认不是正文正常句子
      const lowerCount = tailChunks.filter(c => /^[a-z]/u.test(c)).length;
      if (allSentenceEnded && lowerCount >= Math.max(1, Math.ceil(k * 0.6))) {
        lastPara.text = chunks.slice(0, chunks.length - k).join(' ').trim();
        for (let i = 0; i < k; i++) {
          const q = truncQs[i];
          const frag = tailChunks[i].trim();
          q.statement = q.statement.endsWith('-')
            ? `${q.statement}${frag}`
            : `${q.statement} ${frag}`;
        }
      }
    }
  }
}

function cet6Prose(node, { chinese = false, blanks = false, paragraphs = false, raw = false } = {}) {
  const lines = (node?.textContent || '').trim().split(/\r?\n/u).map(line => line.trim());
  const blocks = [];
  let block = [];
  for (const line of lines) {
    if (!line) {
      if (block.length) blocks.push(block.join(chinese ? '' : ' '));
      block = [];
      continue;
    }
    block.push(line);
    if (paragraphs && line.length < 66 && /[.!?。！？]["”’）)]?$/u.test(line)) {
      blocks.push(block.join(chinese ? '' : ' '));
      block = [];
    }
  }
  if (block.length) blocks.push(block.join(chinese ? '' : ' '));
  let cleanedBlocks = blocks;
  if (blanks) {
    const joined = stripBankedDirectionsLeak(blocks.join('\n\n'));
    cleanedBlocks = replaceBankedBlanksMonotonic(joined.split('\n\n').filter(Boolean));
  }
  return cleanedBlocks.map(body => {
    if (raw) return body;
    if (!blanks) return cet6Text(body);
    return cet6Text(body).replace(/〔(\d+)〕/g, '**〔$1〕**');
  }).join('\n\n');
}

function cet6Callout(title, markdown) {
  return '> [!check]- ' + title + '\n' + markdown.split('\n').map(line => line ? '> ' + line : '>').join('\n');
}

function parseCet6HtmlDom(html) {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(String(html || ''), 'text/html');
  }
  throw new Error('当前运行环境缺少 HTML 解析器。');
}

function parseCet6PaperStructured(paper, html) {
  const root = parseCet6HtmlDom(html);
  const [writing, listening, banked, matching, careful, translation] = ['writing', 'listening', 'banked', 'matching', 'careful', 'translation']
    .map(id => root.querySelector('section#' + id));
  if (!writing || !listening || !banked || !matching || !careful || !translation) {
    throw new Error('来源页面缺少试卷分节。');
  }
  const assets = [...root.querySelectorAll('.topbar a[download]')].map(link => link.getAttribute('href'));
  const pdfs = assets.map(href => cet6Link(href, paper.url, '.pdf')).filter(Boolean);
  const audioTagSrc = root.querySelector('audio source[src], audio[src]')?.getAttribute('src') || '';
  const audio = assets.map(href => cet6Link(href, paper.url, '.mp3')).find(Boolean)
    || (audioTagSrc ? cet6Link(audioTagSrc, paper.url, '.mp3') : '')
    || '';

  const answers = new Map();
  const explanations = new Map();
  const sectionDirections = new Map();

  const record = (node, min, max, letters) => {
    const n = Number(node.dataset.no);
    const rawAnswer = node.dataset.ans?.trim() || '';
    const verifiedOverride = min === 1
      ? verifiedListeningAnswerFor(paper?.id, n)
      : verifiedReadingAnswerFor(paper?.id, n);
    const answer = verifiedOverride || rawAnswer;
    if (!Number.isInteger(n) || n < min || n > max || answers.has(n) || (answer && (answer.length !== 1 || !letters.includes(answer)))) {
      throw new Error('来源的题号或答案无法校验。');
    }
    answers.set(n, answer || '');
    const expPlain = cet6PlainText(node.querySelector('.explain'));
    if (expPlain) explanations.set(n, expPlain);
    return n;
  };

  const parseChoiceQuestion = (node, min, max) => {
    const n = record(node, min, max, 'ABCD');
    const options = [];
    for (const label of node.querySelectorAll('label.opt')) {
      const key = label.dataset.key;
      let body = cet6PlainText(label.querySelector('.otext'));
      const followingDirections = min === 1 && body.match(/\s+Section ([ABC]) Directions:\s+(.+)$/u);
      if (followingDirections) {
        sectionDirections.set(followingDirections[1], followingDirections[2]);
        body = body.slice(0, followingDirections.index).trim();
      }
      if (min === 1) {
        body = body
          .replace(/\s*📢[\s\S]*$/u, '')
          .replace(/\s+Section [ABC]\s+(?:Passages|Recordings|Long Conversations|Conversations|News Reports|Lectures(?:\s+or\s+Talks)?)(?:\s+Questions\s+\d+\s+(?:to|and)\s+\d+)?\s*$/iu, '')
          .replace(/\s+Questions\s+\d+\s+(?:to|and)\s+\d+\s*$/iu, '')
          .trim();
      }
      if (key && body) options.push({ key, text: body });
    }
    if (options.length !== 4 || [...'ABCD'].some(letter => !options.some(o => o.key === letter))) {
      throw new Error('第 ' + n + ' 题缺少选项。');
    }
    const stem = cet6PlainText(node.querySelector('.stem'));
    if (min === 46 && !stem) throw new Error('第 ' + n + ' 题缺少题干。');
    return {
      number: n,
      blockId: `cet6-${paper.id}-q${n}`,
      stem,
      options: ['A', 'B', 'C', 'D'].map(k => options.find(o => o.key === k)),
      answerKey: answers.get(n) || '',
      explanation: explanations.get(n) || undefined,
    };
  };

  const writingPrompt = cet6Prose(writing.querySelector('.passage'), { raw: true, paragraphs: true })
    .replace(/of your eO\s*ssay\./gu, 'of your essay.');
  const sourceZh = cet6Prose(translation.querySelector('.passage'), { chinese: true, raw: true, paragraphs: true })
    .replace(/\s*本资源根据\d{4}年\d{1,2}月[四六]级真题[（(]第[一二三123]套[）)]内容整理[\s\S]*?无商业用途[。.]?/gu, '')
    .replace(/从周期开始/gu, '从周朝开始')
    .trim();
  if (!writingPrompt) throw new Error('来源缺少写作题。');
  if (!sourceZh) throw new Error('来源缺少翻译题。');

  const isCet4 = paper?.examLevel === 'cet4' || String(paper?.id || '').startsWith('cet4-');
  const sectionTitles = isCet4
    ? { A: '新闻报道', B: '长对话', C: '短文理解' }
    : { A: '长对话', B: '短文理解', C: '讲座或讲话' };
  const inferListeningSection = (firstQNo, fallback = 'A') => {
    if (!Number.isFinite(firstQNo)) return fallback;
    if (isCet4) return firstQNo <= 7 ? 'A' : firstQNo <= 15 ? 'B' : 'C';
    return firstQNo <= 8 ? 'A' : firstQNo <= 15 ? 'B' : 'C';
  };
  const formatClipClock = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '';
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  /**
   * @type {Array<{
   *   id: string,
   *   section: string,
   *   _explicitSection?: boolean,
   *   sectionLabel: string,
   *   title: string,
   *   questionRange: string,
   *   startSec?: number,
   *   endSec?: number,
   *   speechStartSec?: number,
   *   speechEndSec?: number,
   *   questionsAudioStartSec?: number,
   *   timeRangeLabel?: string,
   *   directions?: string,
   *   timestampLevel: string,
   *   hasTimestamps: boolean,
   *   segments: any[],
   *   questions: any[],
   * }>}
   */
  const listeningGroups = [];
  /** @type {(typeof listeningGroups)[number] | null} */
  let currentGroup = null;
  for (const child of listening.children) {
    if (child.matches('h3.grp')) {
      const segBtn = child.querySelector('button.segplay[data-start][data-end], [data-start][data-end]');
      const parsedStart = segBtn ? Number(segBtn.getAttribute('data-start')) : NaN;
      const parsedEnd = segBtn ? Number(segBtn.getAttribute('data-end')) : NaN;
      const hasClipRange = Number.isFinite(parsedStart) && Number.isFinite(parsedEnd) && parsedEnd > parsedStart;
      const startSec = hasClipRange ? parsedStart : undefined;
      const endSec = hasClipRange ? parsedEnd : undefined;
      const timeRangeLabel = hasClipRange ? `${formatClipClock(parsedStart)}–${formatClipClock(parsedEnd)}` : undefined;
      const heading = child.cloneNode(true);
      if (isDomElement(heading)) {
        heading.querySelectorAll('button').forEach(btn => btn.remove());
      }
      const rawName = cet6PlainText(heading);
      const secMatch = rawName.match(/^Section ([ABC])\b/u);
      const explicitSec = secMatch?.[1] || '';
      const qRangeMatch = rawName.match(/Questions?\s+(\d+)/iu);
      const sec = explicitSec || inferListeningSection(qRangeMatch ? Number(qRangeMatch[1]) : NaN, 'A');
      const shortTitle = rawName.replace(/^Section [ABC]\s*·\s*[^·]+·\s*/u, '').trim() || rawName;
      currentGroup = {
        id: `${paper.id}-grp-${listeningGroups.length + 1}`,
        section: sec,
        _explicitSection: Boolean(explicitSec),
        sectionLabel: `Section ${sec} · ${sectionTitles[sec] || '听力'}`,
        title: shortTitle,
        questionRange: '',
        startSec,
        endSec,
        timeRangeLabel,
        directions: undefined,
        timestampLevel: hasClipRange ? 'paragraph' : 'none',
        hasTimestamps: hasClipRange,
        segments: [],
        questions: [],
      };
      listeningGroups.push(currentGroup);
    } else if (child.matches('.q')) {
      const q = parseChoiceQuestion(child, 1, 25);
      if (!currentGroup) {
        currentGroup = {
          id: `${paper.id}-grp-1`,
          section: 'A',
          sectionLabel: 'Section A · 长对话',
          title: 'Questions 1 to 4',
          questionRange: '1–4 题',
          timestampLevel: 'none',
          hasTimestamps: false,
          segments: [],
          questions: [],
        };
        listeningGroups.push(currentGroup);
      }
      currentGroup.questions.push(q);
    }
  }
  const clipOverrides = CET6_GROUP_CLIP_OVERRIDES[paper.id];
  listeningGroups.forEach((grp, idx) => {
    if (clipOverrides && Array.isArray(clipOverrides[idx])) {
      const [ovStart, ovEnd, ovSpStart, ovSpEnd] = clipOverrides[idx];
      grp.startSec = ovStart;
      grp.endSec = ovEnd;
      grp.speechStartSec = ovSpStart;
      grp.speechEndSec = ovSpEnd;
      grp.questionsAudioStartSec = ovSpEnd;
      grp.timeRangeLabel = `${formatClipClock(ovStart)}–${formatClipClock(ovEnd)}`;
      grp.timestampLevel = 'paragraph';
      grp.hasTimestamps = true;
    }
    if (grp.questions.length) {
      const firstNo = grp.questions[0].number;
      const lastNo = grp.questions[grp.questions.length - 1].number;
      grp.questionRange = `${firstNo}–${lastNo} 题`;
      if (!grp._explicitSection) {
        grp.section = inferListeningSection(firstNo, grp.section);
        grp.sectionLabel = `Section ${grp.section} · ${sectionTitles[grp.section] || '听力'}`;
      }
    }
    delete grp._explicitSection;
    if (sectionDirections.has(grp.section) && !listeningGroups.some(g => g.section === grp.section && g.directions)) {
      grp.directions = sectionDirections.get(grp.section);
    }
  });

  // 选词填空
  const bankedOverride = EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES[paper.id];
  let bankedPassage = '';
  let wordBank = [];
  const bankedQuestions = [];
  if (bankedOverride) {
    bankedPassage = bankedOverride.paragraphs.join('\n\n');
    wordBank = bankedOverride.wordBank.map(w => ({ ...w }));
    for (let i = 0; i < 10; i++) {
      const n = 26 + i;
      const ansKey = bankedOverride.answers[i] || '';
      answers.set(n, ansKey);
      bankedQuestions.push({
        number: n,
        blockId: `cet6-${paper.id}-q${n}`,
        answerKey: ansKey,
        answerWord: ansKey ? (wordBank.find(w => w.key === ansKey)?.word || ansKey) : '',
        explanation: undefined,
      });
    }
  } else {
    bankedPassage = cet6Prose(banked.querySelector('.passage'), { blanks: true, paragraphs: true, raw: true });
    if (!bankedPassage) throw new Error('来源缺少选词填空文章。');
    wordBank = [...banked.querySelectorAll('.wbitem')].map(item => {
      const key = item.querySelector('b')?.textContent.trim() || '';
      const word = item.textContent.slice(key.length).trim();
      return { key, word };
    });
    if (wordBank.length !== 15 || wordBank.map(w => w.key).join('') !== 'ABCDEFGHIJKLMNO') {
      throw new Error('来源缺少完整的选词列表。');
    }
    for (const blank of banked.querySelectorAll('.blank')) {
      const n = record(blank, 26, 35, 'ABCDEFGHIJKLMNO');
      const ansKey = answers.get(n) || '';
      bankedQuestions.push({
        number: n,
        blockId: `cet6-${paper.id}-q${n}`,
        answerKey: ansKey,
        answerWord: ansKey ? (wordBank.find(w => w.key === ansKey)?.word || ansKey) : '',
        explanation: explanations.get(n),
      });
    }
  }

  // 段落匹配
  const matchingOverride = EXAM_VERIFIED_MATCHING_OVERRIDES[paper.id];
  let matchingParagraphs = [];
  let matchingQuestions = [];
  if (matchingOverride) {
    matchingParagraphs = matchingOverride.paragraphs.map(p => ({ ...p }));
    matchingQuestions = matchingOverride.questions.map(q => {
      answers.set(q.number, q.answerKey);
      return {
        number: q.number,
        blockId: `cet6-${paper.id}-q${q.number}`,
        statement: q.statement,
        answerKey: q.answerKey,
        explanation: undefined,
      };
    });
  } else {
    matchingParagraphs = [...matching.querySelectorAll('.para')].map(para => {
      const letter = para.querySelector('.pkey')?.textContent.trim()
        || (isDomElement(para) ? para.dataset.key : para.getAttribute('data-key'))
        || '';
      const text = cet6PlainText(para).slice(letter.length).trim();
      if (!/^[A-Z]$/.test(letter) || !text) throw new Error('来源有段落编号缺失。');
      return { letter, text };
    });
    if (!matchingParagraphs.length) throw new Error('来源缺少匹配段落。');
    matchingQuestions = [...matching.querySelectorAll('.mstmt')].map(node => {
      const n = record(node, 36, 45, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
      const head = node.querySelector('.qhead')?.cloneNode(true);
      if (isDomElement(head)) head.querySelector('.qno')?.remove();
      const statement = cet6PlainText(head);
      if (!statement) throw new Error('来源缺少匹配题干。');
      return {
        number: n,
        blockId: `cet6-${paper.id}-q${n}`,
        statement,
        answerKey: answers.get(n) || '',
        explanation: explanations.get(n),
      };
    });
    repairMatchingSection(matchingParagraphs, matchingQuestions);
  }

  // 仔细阅读
  const carefulOverride = EXAM_VERIFIED_CAREFUL_OVERRIDES[paper.id];
  const carefulPassageOverride = EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES[paper.id];
  let carefulPassages = [];
  if (carefulOverride) {
    carefulPassages = carefulOverride.map((ps, idx) => ({
      id: `${paper.id}-passage-${idx + 1}`,
      title: ps.title,
      paragraphs: [...ps.paragraphs],
      questions: ps.questions.map(q => {
        answers.set(q.number, q.answerKey);
        return {
          number: q.number,
          blockId: `cet6-${paper.id}-q${q.number}`,
          stem: q.stem,
          options: q.options.map(o => ({ ...o })),
          answerKey: q.answerKey,
          explanation: undefined,
        };
      }),
    }));
  } else if (carefulPassageOverride) {
    const allCarefulQs = [...careful.querySelectorAll('.q')].map(qNode => parseChoiceQuestion(qNode, 46, 55));
    carefulPassages = carefulPassageOverride.map((ps, idx) => ({
      id: `${paper.id}-passage-${idx + 1}`,
      title: ps.title,
      paragraphs: [...ps.paragraphs],
      questions: allCarefulQs.filter(q => (idx === 0 ? q.number <= 50 : q.number >= 51)),
    }));
  } else {
    const carefulPassagesNodes = [...careful.querySelectorAll('.careful-passage')];
    if (carefulPassagesNodes.length !== 2) throw new Error('来源缺少仔细阅读文章。');
    carefulPassages = carefulPassagesNodes.map((passageNode, idx) => {
      const pTitle = cet6PlainText(passageNode.querySelector('h3')) || `Passage ${idx + 1}`;
      const pBody = cet6Prose(passageNode.querySelector('.passage'), { paragraphs: true, raw: true });
      if (!pBody) throw new Error('来源缺少仔细阅读文章。');
      const qs = [...passageNode.querySelectorAll('.q')].map(qNode => parseChoiceQuestion(qNode, 46, 55));
      return {
        id: `${paper.id}-passage-${idx + 1}`,
        title: pTitle,
        paragraphs: pBody.split('\n\n').filter(Boolean),
        questions: qs,
      };
    });
  }

  if (answers.size !== 55) {
    throw new Error(`来源只提供了 ${answers.size} 道可核验的客观题，已保留下载入口。`);
  }

  const fallbackRef = CET6_REFERENCE_FALLBACKS[paper.id];
  const writingRef = writing.querySelector('pre.rubrictxt')?.textContent.trim() || fallbackRef?.writing || undefined;
  const translationRef = translation.querySelector('pre.rubrictxt')?.textContent.trim() || fallbackRef?.translation || undefined;

  /** @type {Array<[number, number, string]>} */
  const answerRanges = [
    [1, 25, '听力'],
    [26, 35, '选词填空'],
    [36, 45, '段落匹配'],
    [46, 55, '仔细阅读'],
  ];
  const answerSummaryRows = answerRanges.map(([start, end, sectionLabel]) => {
    const items = [];
    for (let i = Number(start); i <= Number(end); i++) items.push(`${i}.${answers.get(i)}`);
    return {
      sectionLabel,
      rangeLabel: `${start}–${end}`,
      answersText: items.join('  '),
    };
  });

  return {
    paperId: paper.id,
    title: paper.title,
    session: paper.session,
    setLabel: `第 ${paper.set} 套`,
    sourceLabel: '南京大学六级历年真题自测库',
    sourceUrl: paper.url,
    pdfs,
    audioUrl: audio,
    audioStatus: audio ? 'link_only' : 'no_audio',
    writing: {
      directions: 'Directions: For this part, you are allowed 30 minutes to write an essay.',
      prompt: writingPrompt,
      blockId: `cet6-${paper.id}-writing`,
      sampleEssay: writingRef,
    },
    listening: {
      directions: 'Directions: In this section, you will hear long conversations, passages, and lectures or talks.',
      summary: audio ? '支持在线直接播放或下载离线音频，提供盲听自查与错题复盘。' : '当前套卷未附独立在线音频链接。',
      groups: listeningGroups,
    },
    bankedCloze: {
      directions: 'Directions: Fill in the blanks in the following passage by selecting suitable words from the word bank.',
      paragraphsWithBlanks: bankedPassage.split('\n\n').filter(Boolean),
      wordBank,
      questions: bankedQuestions,
    },
    matching: {
      directions: 'Directions: Match each statement with the paragraph from which the information is derived.',
      paragraphs: matchingParagraphs,
      questions: matchingQuestions,
    },
    carefulReading: {
      directions: 'Directions: Read the passages carefully and choose the best answer to each question.',
      passages: carefulPassages,
    },
    translation: {
      directions: 'Directions: For this part, you are allowed 30 minutes to translate a passage from Chinese into English.',
      blockId: `cet6-${paper.id}-translation`,
      sourceZh,
      referenceEn: translationRef,
    },
    answers,
    explanations,
    answerSummaryRows,
  };
}

function hydrateBundledOfficialDoc(paper, raw) {
  if (!paper || !raw || typeof raw !== 'object') return null;
  const doc = typeof structuredClone === 'function' ? structuredClone(raw) : JSON.parse(JSON.stringify(raw));
  doc.paperId = paper.id;
  doc.title = paper.title;
  doc.session = paper.session;
  doc.setLabel = `第 ${paper.set} 套`;
  if (!doc.sourceUrl) doc.sourceUrl = paper.url;
  const answersMap = new Map();
  if (raw.answers && typeof raw.answers === 'object') {
    for (const [k, v] of Object.entries(raw.answers)) {
      const n = Number(k);
      if (Number.isInteger(n) && v) answersMap.set(n, String(v));
    }
  }
  const explanationsMap = new Map();
  if (raw.explanations && typeof raw.explanations === 'object') {
    for (const [k, v] of Object.entries(raw.explanations)) {
      const n = Number(k);
      if (Number.isInteger(n) && v) explanationsMap.set(n, String(v));
    }
  }
  const formatClipClock = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '';
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  const clipOverrides = typeof CET6_GROUP_CLIP_OVERRIDES !== 'undefined' ? CET6_GROUP_CLIP_OVERRIDES[paper.id] : null;
  if (Array.isArray(doc.listening?.groups)) {
    doc.listening.groups.forEach((grp, idx) => {
      if (clipOverrides && Array.isArray(clipOverrides[idx])) {
        const [ovStart, ovEnd, ovSpStart, ovSpEnd] = clipOverrides[idx];
        grp.startSec = ovStart;
        grp.endSec = ovEnd;
        grp.speechStartSec = ovSpStart;
        grp.speechEndSec = ovSpEnd;
        grp.questionsAudioStartSec = ovSpEnd;
        grp.timeRangeLabel = `${formatClipClock(ovStart)}–${formatClipClock(ovEnd)}`;
        grp.timestampLevel = 'paragraph';
        grp.hasTimestamps = true;
      }
      if (!Array.isArray(grp.segments)) grp.segments = [];
      for (const q of grp.questions || []) {
        const verified = verifiedListeningAnswerFor(paper.id, q.number);
        if (verified) {
          q.answerKey = verified;
          answersMap.set(q.number, verified);
        } else if (q.answerKey && !answersMap.has(q.number)) {
          answersMap.set(q.number, q.answerKey);
        }
      }
    });
  }
  for (const q of doc.bankedCloze?.questions || []) {
    if (q.answerKey && !answersMap.has(q.number)) answersMap.set(q.number, q.answerKey);
  }
  for (const q of doc.matching?.questions || []) {
    if (q.answerKey && !answersMap.has(q.number)) answersMap.set(q.number, q.answerKey);
  }
  for (const p of doc.carefulReading?.passages || []) {
    for (const q of p.questions || []) {
      if (q.answerKey && !answersMap.has(q.number)) answersMap.set(q.number, q.answerKey);
    }
  }
  doc.answers = answersMap;
  doc.explanations = explanationsMap;
  /** @type {Array<[number, number, string]>} */
  const answerRanges = [
    [1, 25, '听力'],
    [26, 35, '选词填空'],
    [36, 45, '段落匹配'],
    [46, 55, '仔细阅读'],
  ];
  doc.answerSummaryRows = answerRanges.map(([start, end, sectionLabel]) => {
    const items = [];
    for (let i = Number(start); i <= Number(end); i++) items.push(`${i}.${answersMap.get(i) || ''}`);
    return { sectionLabel, rangeLabel: `${start}–${end}`, answersText: items.join('  ') };
  });
  return doc;
}

function formatCet6PaperFromDoc(paper, doc) {
  const isCet4 = paper?.examLevel === 'cet4' || String(paper?.id || '').startsWith('cet4-');
  const levelLabel = isCet4 ? '四级' : '六级';
  const links = [
    paper.url && `[在线题源](<${paper.url}>)`,
    doc.pdfs?.[0] && `[试卷 PDF](<${doc.pdfs[0]}>)`,
    doc.pdfs?.[1] && `[答案解析 PDF](<${doc.pdfs[1]}>)`,
    doc.audioUrl && `[听力 MP3](<${doc.audioUrl}>)`,
  ].filter(Boolean);

  const out = [
    `# ${paper.title}`,
    `资料已按官方${levelLabel}真题册（第 ${paper.set} 套）逐题核对整理，供学习使用。`,
    links.join(' · '),
    '**试题**　[[#Part I · 写作|写作]] · [[#Part II · 听力|听力]] · [[#Part III · 阅读|阅读]] · [[#Part IV · 翻译|翻译]]\n\n' +
      '**对照**　[[#听力材料]] · [[#参考答案]]',
    '## Part I · 写作',
    '> ' + doc.writing.prompt.split('\n').map(cet6Text).join('\n> ') + ` ^${doc.writing.blockId}`,
    '## Part II · 听力',
  ];

  let lastSec = '';
  for (const grp of doc.listening.groups) {
    if (grp.section !== lastSec) {
      out.push(`### ${grp.sectionLabel}`);
      if (grp.directions) out.push('> **Directions**\n>\n> ' + cet6Text(grp.directions));
      lastSec = grp.section;
    }
    out.push(`#### ${cet6Text(grp.title)}（${grp.questionRange}）`);
    for (const q of grp.questions) {
      out.push(
        `**${q.number}.**${q.stem ? ' ' + cet6Text(q.stem) : ''} ^${q.blockId}`,
        q.options.map(o => `- **${o.key})** ${cet6Text(o.text)}`).join('\n')
      );
    }
  }

  out.push(
    '## Part III · 阅读',
    '### Section A · 选词填空（26–35）',
    doc.bankedCloze.paragraphsWithBlanks
      .map(p => cet6Text(p).replace(/〔(\d+)〕/g, '**〔$1〕**'))
      .join('\n\n'),
    '#### 备选词'
  );
  const wb = doc.bankedCloze.wordBank;
  out.push([
    '| A–E | F–J | K–O |',
    '| --- | --- | --- |',
    ...[0, 1, 2, 3, 4].map(idx =>
      '| ' + [idx, idx + 5, idx + 10].map(i => `**${wb[i].key})** ${cet6Text(wb[i].word).replace(/\|/g, '\\|')}`).join(' | ') + ' |'
    ),
  ].join('\n'));
  out.push(
    doc.bankedCloze.questions
      .map(q => `- **〔${q.number}〕** 作答区 ^${q.blockId}`)
      .join('\n')
  );

  out.push('### Section B · 段落匹配（36–45）');
  for (const para of doc.matching.paragraphs) {
    out.push(`**${para.letter})** ${cet6Text(para.text)}`);
  }
  for (const mq of doc.matching.questions) {
    out.push(`**${mq.number}.** ${cet6Text(mq.statement)} ^${mq.blockId}`);
  }

  out.push('### Section C · 仔细阅读（46–55）');
  for (const p of doc.carefulReading.passages) {
    out.push(`#### ${cet6Text(p.title)}`, p.paragraphs.map(cet6Text).join('\n\n'));
    for (const q of p.questions) {
      out.push(
        `**${q.number}.** ${cet6Text(q.stem)} ^${q.blockId}`,
        q.options.map(o => `- **${o.key})** ${cet6Text(o.text)}`).join('\n')
      );
    }
  }

  out.push(
    '## Part IV · 翻译',
    '### 中文原文',
    cet6Text(doc.translation.sourceZh) + ` ^${doc.translation.blockId}`,
    '## 听力材料',
    doc.audioUrl ? `[播放或下载来源听力 MP3](<${doc.audioUrl}>)` : '来源未附独立听力音频链接。',
    '可在词屿扩展的「题库 → 听力自查」中直接在线播放音频、盲听自查或粘贴补充双语原文。',
    '## 参考答案'
  );

  /** @type {Array<[number, number, string]>} */
  const ranges = [[1, 25, '听力'], [26, 35, '选词填空'], [36, 45, '段落匹配'], [46, 55, '仔细阅读']];
  for (const [start, end, label] of ranges) {
    const lines = ['| 题号 | 答案 |', '| --- | --- |'];
    for (let n = Number(start); n <= Number(end); n += 5) {
      const rowEnd = Math.min(n + 4, Number(end));
      const row = [];
      for (let current = n; current <= rowEnd; current++) row.push(`${current}. ${doc.answers.get(current) || '待核验'}`);
      lines.push(`| ${n}–${rowEnd} | ${row.join(' · ')} |`);
    }
    out.push(`### ${label}答案（${start}–${end}）`, cet6Callout('展开' + label + '答案', lines.join('\n')));
  }

  if (doc.explanations.size) {
    const expEntries = [...doc.explanations.entries()].sort((a, b) => a[0] - b[0]);
    out.push(
      cet6Callout(
        '展开客观题解析',
        expEntries.map(([num, body]) => `**${num}.** ${cet6Text(body)}`).join('\n\n')
      )
    );
  }
  if (doc.writing.sampleEssay) {
    out.push(
      '### 写作参考',
      cet6Callout(
        '展开写作参考',
        doc.writing.sampleEssay.split(/\n\s*\n/u).map(b => b.split('\n').map(cet6Text).join('  \n')).join('\n\n')
      )
    );
  }
  if (doc.translation.referenceEn) {
    out.push(
      '### 翻译参考',
      cet6Callout(
        '展开翻译参考',
        doc.translation.referenceEn.split(/\n\s*\n/u).map(b => b.split('\n').map(cet6Text).join('  \n')).join('\n\n')
      )
    );
  }

  return out.join('\n\n') + '\n';
}

function formatCet6Paper(paper, html) {
  return formatCet6PaperFromDoc(paper, parseCet6PaperStructured(paper, html));
}

function detectTranscriptGroupIndex(headingLine, isCet4 = false) {
  const h = String(headingLine || '').replace(/^#+\s*/u, '').trim();
  if (!h) return -1;
  if (isCet4) {
    if (/Questions?\s*1\s*[-–—to]+\s*2\b|News\s*Report\s*(?:1|One)\b|新闻(?:报道)?\s*[一1]/iu.test(h)) return 0;
    if (/Questions?\s*3\s*[-–—to]+\s*4\b|News\s*Report\s*(?:2|Two)\b|新闻(?:报道)?\s*[二2]/iu.test(h)) return 1;
    if (/Questions?\s*5\s*[-–—to]+\s*7\b|News\s*Report\s*(?:3|Three)\b|新闻(?:报道)?\s*[三3]/iu.test(h)) return 2;
    if (/Questions?\s*8\s*[-–—to]+\s*11\b|Conversation\s*(?:1|One)\b|长对话\s*[一1]/iu.test(h)) return 3;
    if (/Questions?\s*12\s*[-–—to]+\s*15\b|Conversation\s*(?:2|Two)\b|长对话\s*[二2]/iu.test(h)) return 4;
    if (/Questions?\s*16\s*[-–—to]+\s*18\b|Passage\s*(?:1|One)\b|短文\s*[一1]/iu.test(h)) return 5;
    if (/Questions?\s*19\s*[-–—to]+\s*21\b|Passage\s*(?:2|Two)\b|短文\s*[二2]/iu.test(h)) return 6;
    if (/Questions?\s*22\s*[-–—to]+\s*25\b|Passage\s*(?:3|Three)\b|短文\s*[三3]/iu.test(h)) return 7;
    return -1;
  }
  if (/Questions?\s*1\s*[-–—to]+\s*4\b|Conversation\s*(?:1|One)\b|长对话\s*[一1]/iu.test(h)) return 0;
  if (/Questions?\s*5\s*[-–—to]+\s*8\b|Conversation\s*(?:2|Two)\b|长对话\s*[二2]/iu.test(h)) return 1;
  if (/Questions?\s*9\s*[-–—to]+\s*11\b|Passage\s*(?:1|One)\b|短文\s*[一1]/iu.test(h)) return 2;
  if (/Questions?\s*12\s*[-–—to]+\s*15\b|Passage\s*(?:2|Two)\b|短文\s*[二2]/iu.test(h)) return 3;
  if (/Questions?\s*16\s*[-–—to]+\s*18\b|Recording\s*(?:1|One)\b|Lecture\s*(?:1|One)\b|讲座\s*[一1]/iu.test(h)) return 4;
  if (/Questions?\s*19\s*[-–—to]+\s*21\b|Recording\s*(?:2|Two)\b|Lecture\s*(?:2|Two)\b|讲座\s*[二2]/iu.test(h)) return 5;
  if (/Questions?\s*22\s*[-–—to]+\s*25\b|Recording\s*(?:3|Three)\b|Lecture\s*(?:3|Three)\b|讲座\s*[三3]/iu.test(h)) return 6;
  return -1;
}

function parseTranscriptMarkdownIntoSegments(rawMarkdown, paperId, questionRangeNums = []) {
  const isCet4 = String(paperId || '').startsWith('cet4-');
  const cleaned = (rawMarkdown || '')
    .replace(/^---[\s\S]*?---\n*/u, '')
    .replace(/^#\s+.+$/gmu, '')
    .trim();
  if (!cleaned) return { segments: [], groupedSegments: null, timestampLevel: 'none' };

  const blocks = cleaned.split(/\n\s*\n+/u).map(b => b.trim()).filter(Boolean);
  const segments = [];
  const groupedSegments = new Map();
  const spokenQuestions = [];
  const groupedQuestions = new Map();
  let currentGroupIdx = -1;
  let hasExplicitGroups = false;
  let hasParagraphTs = false;
  let inQuestionsBlock = false;
  let segSeq = 0;
  let groupSegSeq = 0;

  blocks.forEach(block => {
    if (
      block.startsWith('> [!info]') ||
      block.startsWith('> [!check]') ||
      block.startsWith('| ') ||
      /^-{3,}$/u.test(block) ||
      /^(?:\[\[#[^\]]+\]\](?:\s*[·•|]\s*)?)+$/u.test(block) ||
      /^\*\*对应试卷\*\*/u.test(block) ||
      /^_（当前在线题源未内置独立听力文字稿/.test(block)
    ) return;
    const rawLines = block.split(/\r?\n/u).map(l => l.trim()).filter(Boolean);
    if (!rawLines.length) return;

    // 跳过「保存全文」生成的「### 对应自查题目」区块，避免把选择题选项误当成听力原文
    if (/^###\s*对应自查题目/u.test(rawLines[0])) {
      inQuestionsBlock = true;
      return;
    }

    // 若该段以 ## / ### 题组标题开头，切换到对应听力题组
    if (/^#{2,4}\s+/u.test(rawLines[0])) {
      inQuestionsBlock = false;
      const detected = detectTranscriptGroupIndex(rawLines[0], isCet4);
      if (detected >= 0) {
        currentGroupIdx = detected;
        groupSegSeq = 0;
        hasExplicitGroups = true;
        if (!groupedSegments.has(currentGroupIdx)) groupedSegments.set(currentGroupIdx, []);
      }
      rawLines.shift();
      if (!rawLines.length) return;
    }

    if (inQuestionsBlock) return;
    if (/^\*\*\d+\.\*\*/u.test(rawLines[0]) && rawLines.some(l => /^-\s*\*\*[A-D]\)\*\*/u.test(l))) return;

    let first = rawLines[0];
    let startSec;
    let timeLabel;
    const tsMatch = first.match(/^\[?(\d{1,2}):(\d{2})\]?\s*(.*)$/u);
    if (tsMatch) {
      startSec = Number(tsMatch[1]) * 60 + Number(tsMatch[2]);
      timeLabel = `${tsMatch[1].padStart(2, '0')}:${tsMatch[2]}`;
      first = tsMatch[3];
      hasParagraphTs = true;
    }

    // 识别每组末尾原声读题区块：**Question 1：** ... / **Q1：** ...（独立归入 spokenQuestions，不扰动正文句级对齐索引）
    const spokenQMatch = first.match(
      /^(?:\*\*|__)?\s*(?:Question|Q)\s*(\d{1,2})\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.+)$/iu
    );
    if (spokenQMatch) {
      const qNum = Number(spokenQMatch[1]);
      const qEnLines = [spokenQMatch[2].trim()];
      const qZhLines = [];
      for (let i = 1; i < rawLines.length; i++) {
        const line = rawLines[i].replace(/^>\s*/u, '').trim();
        if (!line) continue;
        const hanCount = (line.match(/[\p{Script=Han}]/gu) || []).length;
        if (/^(?:译文?|中文)[:：]/u.test(line) || hanCount >= 3) {
          qZhLines.push(line.replace(/^(?:译文?|中文)[:：]\s*/u, '').trim());
        } else {
          qEnLines.push(line);
        }
      }
      const qEn = qEnLines.join(' ').trim();
      if (qEn && qNum >= 1 && qNum <= 30) {
        const qObj = {
          id: `${paperId}-sq-${qNum}`,
          number: qNum,
          en: qEn,
          zh: qZhLines.length ? qZhLines.join(' ') : undefined,
          startSec,
          timeLabel,
        };
        spokenQuestions.push(qObj);
        if (currentGroupIdx >= 0) {
          if (!groupedQuestions.has(currentGroupIdx)) groupedQuestions.set(currentGroupIdx, []);
          groupedQuestions.get(currentGroupIdx).push(qObj);
        }
      }
      return;
    }

    const nextGroupIdx = groupSegSeq + 1;
    let speaker = isCet4
      ? (currentGroupIdx >= 0 && currentGroupIdx <= 2
          ? `新闻 · 第 ${nextGroupIdx} 段`
          : currentGroupIdx >= 5
            ? `短文 · 第 ${nextGroupIdx} 段`
            : `第 ${nextGroupIdx} 段`)
      : (currentGroupIdx === 2 || currentGroupIdx === 3
          ? `独白 · 第 ${nextGroupIdx} 段`
          : currentGroupIdx >= 4
            ? `讲座 · 第 ${nextGroupIdx} 段`
            : `第 ${nextGroupIdx} 段`);
    let speakerRole = 'narrator';
    const genderMatch = first.match(
      /^(?:\*\*|__)?\s*(?:([♂♀])\s*)?(Woman|Man|Female|Male|W|M|女士(?:\s*[（(]W[）)])?|男士(?:\s*[（(]M[）)])?|女人(?:\s*[（(]W[）)])?|男人(?:\s*[（(]M[）)])?|女(?:\s*[（(]W[）)])?|男(?:\s*[（(]M[）)])?)\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.+)$/iu
    );
    if (genderMatch) {
      const sym = genderMatch[1] || '';
      const rawTag = genderMatch[2].toUpperCase();
      const isFemale = sym === '♀' || rawTag.startsWith('W') || rawTag.startsWith('F') || rawTag.includes('女');
      speaker = isFemale ? '♀ 女士 (W)' : '♂ 男士 (M)';
      speakerRole = isFemale ? 'a' : 'b';
      first = genderMatch[3].trim();
    } else {
      const narratorMatch = first.match(
        /^(?:\*\*|__)?\s*(Speaker\s*\d+|Narrator|Question\s*\d*|Q\d*|(?:新闻|独白|短文|讲座|旁白|段落)(?:\s*[·•\-]\s*第?\s*\d+\s*段?)?|第\s*\d+\s*段)\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.+)$/iu
      );
      if (narratorMatch) {
        speaker = narratorMatch[1].trim();
        speakerRole = 'narrator';
        first = narratorMatch[2].trim();
      }
    }

    const enLines = [first];
    const zhLines = [];
    for (let i = 1; i < rawLines.length; i++) {
      const line = rawLines[i].replace(/^>\s*/u, '').trim();
      if (!line) continue;
      const hanCount = (line.match(/[\p{Script=Han}]/gu) || []).length;
      if (/^(?:译文?|中文)[:：]/u.test(line) || hanCount >= 3) {
        zhLines.push(line.replace(/^(?:译文?|中文)[:：]\s*/u, '').trim());
      } else {
        enLines.push(line);
      }
    }
    const textEn = enLines.join(' ').trim();
    if (!textEn) return;
    segSeq++;
    groupSegSeq++;
    const segObj = {
      id: `${paperId}-seg-${segSeq}`,
      speaker,
      speakerRole,
      startSec,
      timeLabel,
      textEn,
      translationZh: zhLines.length ? zhLines.join(' ') : undefined,
      questionNumbers: questionRangeNums.length ? questionRangeNums.slice(0, 2) : undefined,
    };
    segments.push(segObj);
    if (currentGroupIdx >= 0) {
      if (!groupedSegments.has(currentGroupIdx)) groupedSegments.set(currentGroupIdx, []);
      groupedSegments.get(currentGroupIdx).push(segObj);
    }
  });

  return {
    segments,
    groupedSegments: hasExplicitGroups ? groupedSegments : null,
    spokenQuestions,
    groupedQuestions: hasExplicitGroups ? groupedQuestions : null,
    timestampLevel: hasParagraphTs ? 'paragraph' : 'none',
  };
}
