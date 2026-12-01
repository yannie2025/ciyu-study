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
  return blocks.map(body => {
    if (raw) {
      if (!blanks) return body;
      return body.replace(/\[\s*(2[6-9]|3[0-5])\s*\]|\b(2[6-9]|3[0-5])\b/gu,
        (_, bracketed, bare) => '〔' + (bracketed || bare) + '〕');
    }
    if (!blanks) return cet6Text(body);
    const numbered = body.replace(/\[\s*(2[6-9]|3[0-5])\s*\]|\b(2[6-9]|3[0-5])\b/gu,
      (_, bracketed, bare) => '〔' + (bracketed || bare) + '〕');
    return cet6Text(numbered).replace(/〔(\d+)〕/g, '**〔$1〕**');
  }).join('\n\n');
}

function cet6Callout(title, markdown) {
  return '> [!check]- ' + title + '\n' + markdown.split('\n').map(line => line ? '> ' + line : '>').join('\n');
}

function parseCet6HtmlDom(html) {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(String(html || ''), 'text/html');
  }
  if (typeof document !== 'undefined' && document.createElement) {
    const template = document.createElement('template');
    template.innerHTML = html;
    return template.content;
  }
  throw new Error('当前运行环境缺少 HTML 解析器。');
}

function parseCet6PaperStructured(paper, html) {
  const root = parseCet6HtmlDom(html);
  const sections = ['writing', 'listening', 'banked', 'matching', 'careful', 'translation']
    .map(id => root.querySelector('section#' + id));
  if (sections.some(section => !section)) throw new Error('来源页面缺少试卷分节。');
  const [writing, listening, banked, matching, careful, translation] = sections;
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
    const answer = node.dataset.ans?.trim() || '';
    if (!Number.isInteger(n) || n < min || n > max || answers.has(n) || (answer && (answer.length !== 1 || !letters.includes(answer)))) {
      throw new Error('来源的题号或答案无法校验。');
    }
    answers.set(n, answer || 'A');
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
      answerKey: answers.get(n) || 'A',
      explanation: explanations.get(n) || undefined,
    };
  };

  const writingPrompt = cet6Prose(writing.querySelector('.passage'), { raw: true, paragraphs: true });
  const sourceZh = cet6Prose(translation.querySelector('.passage'), { chinese: true, raw: true, paragraphs: true });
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
  const listeningGroups = [];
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
      heading.querySelectorAll('button').forEach(btn => btn.remove());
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
  const bankedPassage = cet6Prose(banked.querySelector('.passage'), { blanks: true, paragraphs: true, raw: true });
  if (!bankedPassage) throw new Error('来源缺少选词填空文章。');
  const wordBank = [...banked.querySelectorAll('.wbitem')].map(item => {
    const key = item.querySelector('b')?.textContent.trim() || '';
    const word = item.textContent.slice(key.length).trim();
    return { key, word };
  });
  if (wordBank.length !== 15 || wordBank.map(w => w.key).join('') !== 'ABCDEFGHIJKLMNO') {
    throw new Error('来源缺少完整的选词列表。');
  }
  const bankedQuestions = [];
  for (const blank of banked.querySelectorAll('.blank')) {
    const n = record(blank, 26, 35, 'ABCDEFGHIJKLMNO');
    const ansKey = answers.get(n) || 'A';
    bankedQuestions.push({
      number: n,
      blockId: `cet6-${paper.id}-q${n}`,
      answerKey: ansKey,
      answerWord: wordBank.find(w => w.key === ansKey)?.word || ansKey,
      explanation: explanations.get(n),
    });
  }

  // 段落匹配
  const matchingParagraphs = [...matching.querySelectorAll('.para')].map(para => {
    const letter = para.querySelector('.pkey')?.textContent.trim() || para.dataset.key || '';
    const text = cet6PlainText(para).slice(letter.length).trim();
    if (!/^[A-Z]$/.test(letter) || !text) throw new Error('来源有段落编号缺失。');
    return { letter, text };
  });
  if (!matchingParagraphs.length) throw new Error('来源缺少匹配段落。');
  const matchingQuestions = [...matching.querySelectorAll('.mstmt')].map(node => {
    const n = record(node, 36, 45, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    const head = node.querySelector('.qhead')?.cloneNode(true);
    head?.querySelector('.qno')?.remove();
    const statement = cet6PlainText(head);
    if (!statement) throw new Error('来源缺少匹配题干。');
    return {
      number: n,
      blockId: `cet6-${paper.id}-q${n}`,
      statement,
      answerKey: answers.get(n) || 'A',
      explanation: explanations.get(n),
    };
  });

  // 仔细阅读
  const carefulPassagesNodes = [...careful.querySelectorAll('.careful-passage')];
  if (carefulPassagesNodes.length !== 2) throw new Error('来源缺少仔细阅读文章。');
  const carefulPassages = carefulPassagesNodes.map((passageNode, idx) => {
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

  if (answers.size !== 55) {
    throw new Error(`来源只提供了 ${answers.size} 道可核验的客观题，已保留下载入口。`);
  }

  const writingRef = writing.querySelector('pre.rubrictxt')?.textContent.trim() || undefined;
  const translationRef = translation.querySelector('pre.rubrictxt')?.textContent.trim() || undefined;

  const answerRanges = [
    [1, 25, '听力'],
    [26, 35, '选词填空'],
    [36, 45, '段落匹配'],
    [46, 55, '仔细阅读'],
  ];
  const answerSummaryRows = answerRanges.map(([start, end, sectionLabel]) => {
    const items = [];
    for (let i = start; i <= end; i++) items.push(`${i}.${answers.get(i)}`);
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

function formatCet6Paper(paper, html) {
  const doc = parseCet6PaperStructured(paper, html);
  const links = [
    `[在线自测](<${paper.url}>)`,
    doc.pdfs[0] && `[试卷 PDF](<${doc.pdfs[0]}>)`,
    doc.pdfs[1] && `[答案解析 PDF](<${doc.pdfs[1]}>)`,
    doc.audioUrl && `[听力 MP3](<${doc.audioUrl}>)`,
  ].filter(Boolean);

  const out = [
    `# ${paper.title}`,
    '资料来自南京大学「大学英语六级 · 历年真题自测」，供学习使用。',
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

  const ranges = [[1, 25, '听力'], [26, 35, '选词填空'], [36, 45, '段落匹配'], [46, 55, '仔细阅读']];
  for (const [start, end, label] of ranges) {
    const lines = ['| 题号 | 答案 |', '| --- | --- |'];
    for (let n = start; n <= end; n += 5) {
      const rowEnd = Math.min(n + 4, end);
      const row = [];
      for (let current = n; current <= rowEnd; current++) row.push(`${current}. ${doc.answers.get(current)}`);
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
    timestampLevel: hasParagraphTs ? 'paragraph' : 'none',
  };
}
