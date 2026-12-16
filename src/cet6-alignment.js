function formatClockMs(sec) {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

function splitEnglishSentences(text) {
  const raw = String(text || '').replace(/\s+/gu, ' ').trim();
  if (!raw) return [];
  const protectedText = raw
    .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|No|vs|etc|Fig|Inc|Ltd|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec)\./gu, '$1\u0001')
    .replace(/\b([A-Za-z])\.(?=[A-Za-z]\.)/gu, '$1\u0001')
    .replace(/\b(e\.g|i\.e|a\.m|p\.m|U\.S|U\.K)\./giu, m => m.replace(/\./g, '\u0001'))
    .replace(/(\d)\.(\d)/gu, '$1\u0001$2');
  const parts = protectedText
    .replace(/([.!?]["”’）)]?)\s+(?=[A-Z0-9"“‘(\[])/gu, '$1\n')
    .split('\n')
    .map(s => s.replace(/\u0001/g, '.').trim())
    .filter(Boolean);
  return parts.length ? parts : [raw];
}

function splitChineseSentences(text) {
  const raw = String(text || '').replace(/\s+/gu, ' ').trim();
  if (!raw) return [];
  const parts = raw
    .replace(/([。！？]["”’）)]?)\s*/gu, '$1\n')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
  return parts.length ? parts : [raw];
}

function pairEnZhSentences(enList, zhText) {
  if (!enList.length) return [];
  const zhRaw = String(zhText || '').trim();
  if (!zhRaw) return enList.map(en => ({ en, zh: undefined }));
  if (enList.length === 1) return [{ en: enList[0], zh: zhRaw }];

  let zhList = splitChineseSentences(zhRaw);
  if (zhList.length === enList.length) {
    return enList.map((en, idx) => ({ en, zh: zhList[idx] }));
  }

  // 中文句数少于英文句数时，尝试按分号/逗号在较长中文句内细分，尽量保证每句英文都有对应中文
  if (zhList.length < enList.length) {
    const expanded = [];
    for (const z of zhList) {
      if (expanded.length + (zhList.length - expanded.length) < enList.length && z.length >= 16) {
        const sub = z.replace(/([；;，,])\s*/gu, '$1\n').split('\n').map(s => s.trim()).filter(Boolean);
        if (sub.length > 1) {
          expanded.push(...sub);
          continue;
        }
      }
      expanded.push(z);
    }
    if (expanded.length >= zhList.length) zhList = expanded;
  }

  const totalEn = enList.reduce((acc, s) => acc + Math.max(1, s.length), 0) || 1;
  const totalZh = zhList.reduce((acc, s) => acc + Math.max(1, s.length), 0) || 1;
  /** @type {string[][]} */
  const buckets = Array.from({ length: enList.length }, () => []);
  let zhCum = 0;
  for (const z of zhList) {
    const midRatio = (zhCum + z.length * 0.5) / totalZh;
    zhCum += z.length;
    let enCum = 0;
    let targetIdx = enList.length - 1;
    for (let i = 0; i < enList.length; i++) {
      enCum += Math.max(1, enList[i].length);
      if (enCum / totalEn >= midRatio) {
        targetIdx = i;
        break;
      }
    }
    buckets[targetIdx].push(z);
  }
  return enList.map((en, idx) => ({
    en,
    zh: buckets[idx].length ? buckets[idx].join('') : undefined,
  }));
}

function estimateSentenceSpeechWeight(text) {
  const s = String(text || '');
  const words = s.match(/[A-Za-z0-9']+/g) || [];
  let syllables = 0;
  for (const w of words) {
    const cleanW = w.toLowerCase().replace(/[^a-z]/g, '');
    if (!cleanW) {
      syllables += 1.5;
      continue;
    }
    const groups = cleanW.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/u, '').match(/[aeiouy]{1,2}/g);
    syllables += Math.max(1, groups ? groups.length : 1);
  }
  const commas = (s.match(/[,;:—–]/g) || []).length;
  const ends = (s.match(/[.!?]/g) || []).length;
  return Math.max(2.5, syllables * 0.45 + commas * 0.9 + ends * 1.4);
}

function ensureGroupSentenceUnits(grp) {
  if (!grp || !Array.isArray(grp.segments) || grp.segments.length === 0) return;
  const groupStart = typeof grp.startSec === 'number' ? grp.startSec : 0;
  let anySentenceTimed = false;
  for (const seg of grp.segments) {
    const enSents = splitEnglishSentences(seg.textEn);
    const pairs = pairEnZhSentences(enSents, seg.translationZh);
    const hasSegSpan = typeof seg.startSec === 'number' && typeof seg.endSec === 'number' && seg.endSec > seg.startSec;
    const weights = pairs.map(p => estimateSentenceSpeechWeight(p.en));
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    let cum = 0;
    seg.sentences = pairs.map((pair, idx) => {
      let startSec;
      let endSec;
      if (hasSegSpan) {
        const span = seg.endSec - seg.startSec;
        startSec = Math.round((seg.startSec + (cum / totalW) * span) * 1000) / 1000;
        cum += weights[idx];
        endSec = idx === pairs.length - 1
          ? Math.round(seg.endSec * 1000) / 1000
          : Math.round((seg.startSec + (cum / totalW) * span) * 1000) / 1000;
        anySentenceTimed = true;
      }
      return {
        id: `${seg.id}-s${idx + 1}`,
        startSec,
        endSec,
        timeLabel: typeof startSec === 'number' ? formatClockMs(startSec - groupStart) : undefined,
        en: pair.en,
        zh: pair.zh,
      };
    });
  }
  if (anySentenceTimed) {
    grp.timestampLevel = 'sentence';
    grp.hasTimestamps = true;
  }
}

function applyExactSentenceTimingsForGroup(paperId, grp, groupIndex) {
  if (!grp || !Array.isArray(grp.segments) || !grp.segments.length) return false;
  if (typeof CET6_SENTENCE_TIMINGS === 'undefined') return false;
  const paperTimings = CET6_SENTENCE_TIMINGS?.[paperId];
  const grpTimings = Array.isArray(paperTimings) ? paperTimings[groupIndex] : null;
  if (!Array.isArray(grpTimings) || !grpTimings.length) return false;

  ensureGroupSentenceUnits(grp);
  let firstStart = Infinity;
  let lastEnd = 0;
  let appliedCount = 0;

  for (let sIdx = 0; sIdx < grp.segments.length && sIdx < grpTimings.length; sIdx++) {
    const seg = grp.segments[sIdx];
    const segTimings = grpTimings[sIdx];
    if (!Array.isArray(seg.sentences) || !Array.isArray(segTimings)) continue;
    for (let i = 0; i < seg.sentences.length && i < segTimings.length; i++) {
      const pair = segTimings[i];
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const startSec = Math.round(Number(pair[0])) / 1000;
      const endSec = Math.round(Number(pair[1])) / 1000;
      if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) continue;
      seg.sentences[i].startSec = startSec;
      seg.sentences[i].endSec = endSec;
      if (startSec < firstStart) firstStart = startSec;
      if (endSec > lastEnd) lastEnd = endSec;
      appliedCount++;
    }
    if (seg.sentences.length && typeof seg.sentences[0].startSec === 'number') {
      seg.startSec = seg.sentences[0].startSec;
      seg.endSec = seg.sentences[seg.sentences.length - 1].endSec;
    }
  }

  if (appliedCount === 0 || !Number.isFinite(firstStart)) return false;

  // 若题组默认切片范围未覆盖真实语音频段（例如含 2 分钟试音/导语），或旧源切口把上一组提问划进本组开头，自动修正题组播放窗口
  grp.speechStartSec = firstStart;
  grp.speechEndSec = lastEnd;
  let nextGroupFirstStart = Infinity;
  const nextGrpTimings = Array.isArray(paperTimings) ? paperTimings[groupIndex + 1] : null;
  if (Array.isArray(nextGrpTimings)) {
    for (const segT of nextGrpTimings) {
      if (!Array.isArray(segT)) continue;
      for (const pair of segT) {
        if (Array.isArray(pair) && pair.length >= 2 && Number.isFinite(Number(pair[0]))) {
          nextGroupFirstStart = Math.min(nextGroupFirstStart, Math.round(Number(pair[0])) / 1000);
        }
      }
    }
  }
  grp._nextGroupSpeechStartSec = Number.isFinite(nextGroupFirstStart) ? nextGroupFirstStart : undefined;

  // 查询上一题组最后一道原声提问结束时间，防止在线源错切把上一篇提问带入本篇开头
  let prevGroupLastQEnd = -Infinity;
  const qMapAll = typeof CET6_QUESTION_TIMINGS !== 'undefined' ? CET6_QUESTION_TIMINGS?.[paperId] : null;
  if (groupIndex > 0 && qMapAll) {
    const firstQNum = grp.spokenQuestions?.[0]?.number ?? grp.questions?.[0]?.number;
    if (typeof firstQNum === 'number' && firstQNum > 1) {
      const prevPair = qMapAll[String(firstQNum - 1)];
      if (Array.isArray(prevPair) && prevPair.length >= 2 && Number.isFinite(Number(prevPair[1]))) {
        prevGroupLastQEnd = Math.round(Number(prevPair[1])) / 1000;
      }
    }
    if (!Number.isFinite(prevGroupLastQEnd)) {
      for (const pair of Object.values(qMapAll)) {
        if (Array.isArray(pair) && pair.length >= 2) {
          const qe = Math.round(Number(pair[1])) / 1000;
          if (Number.isFinite(qe) && qe < firstStart - 0.3 && qe > prevGroupLastQEnd) {
            prevGroupLastQEnd = qe;
          }
        }
      }
    }
  }

  const minSafeStart = Number.isFinite(prevGroupLastQEnd)
    ? prevGroupLastQEnd + (firstStart - prevGroupLastQEnd > 4.0 ? 2.0 : 0.3)
    : 0;
  if (
    typeof grp.startSec !== 'number' ||
    grp.startSec > firstStart - 0.5 ||
    firstStart - grp.startSec > 45 ||
    (Number.isFinite(prevGroupLastQEnd) && grp.startSec < prevGroupLastQEnd + 1.0)
  ) {
    const idealStart = Number.isFinite(prevGroupLastQEnd)
      ? Math.max(minSafeStart, firstStart - 5.0)
      : Math.max(0, firstStart - 2.0);
    grp.startSec = Math.max(0, Math.round(Math.min(firstStart - 0.4, idealStart) * 10) / 10);
  }
  const maxAllowedEnd = Number.isFinite(nextGroupFirstStart) && nextGroupFirstStart > lastEnd + 2
    ? Math.round((nextGroupFirstStart - 1.5) * 10) / 10
    : Infinity;
  if (typeof grp.endSec !== 'number' || grp.endSec < lastEnd + 1 || grp.endSec > maxAllowedEnd) {
    grp.endSec = Number.isFinite(maxAllowedEnd)
      ? Math.min(maxAllowedEnd, Math.round((lastEnd + 35.0) * 10) / 10)
      : Math.round((lastEnd + 25.0) * 10) / 10;
  }
  const grpStart = grp.startSec;
  const fmtMmSs = sec => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  grp.timeRangeLabel = `${fmtMmSs(grp.startSec)}-${fmtMmSs(grp.endSec)}`;
  for (const seg of grp.segments) {
    if (typeof seg.startSec === 'number') seg.timeLabel = formatClockMs(seg.startSec - grpStart);
    for (const sent of seg.sentences || []) {
      if (typeof sent.startSec === 'number') sent.timeLabel = formatClockMs(sent.startSec - grpStart);
    }
  }
  grp.timestampLevel = 'sentence';
  grp.hasTimestamps = true;
  grp._whisperAligned = true;
  return true;
}

function alignGroupSentencesWithPcm(grp, samples, sampleRate, audioDuration) {
  if (!grp || !Array.isArray(grp.segments) || !grp.segments.length) return false;
  if (!samples || !samples.length || !sampleRate) return false;
  ensureGroupSentenceUnits(grp);

  const flat = [];
  grp.segments.forEach((seg, segIdx) => {
    const sents = Array.isArray(seg.sentences) ? seg.sentences : [];
    sents.forEach((sent, sentIdx) => {
      flat.push({
        seg,
        sent,
        weight: estimateSentenceSpeechWeight(sent.en),
        isTurnEnd: sentIdx === sents.length - 1 && segIdx < grp.segments.length - 1,
      });
    });
  });
  const K = flat.length;
  if (K === 0) return false;

  const grpStart = typeof grp.startSec === 'number' ? grp.startSec : 0;
  const grpEnd = typeof grp.endSec === 'number' ? grp.endSec : audioDuration;
  const rawStart = Math.max(0, typeof grp.speechStartSec === 'number' ? grp.speechStartSec : grpStart);
  const rawEnd = Math.min(audioDuration, typeof grp.speechEndSec === 'number' ? grp.speechEndSec : grpEnd);
  if (rawEnd - rawStart < 3) return false;

  const padStart = Math.max(0, rawStart - 1.2);
  const padEnd = Math.min(audioDuration, rawEnd + 1.2);
  const frameSec = 0.005; // 5ms 帧分辨率
  const frameSamples = Math.max(1, Math.floor(sampleRate * frameSec));
  const startSample = Math.floor(padStart * sampleRate);
  const endSample = Math.min(samples.length, Math.floor(padEnd * sampleRate));
  const frameCount = Math.floor((endSample - startSample) / frameSamples);
  if (frameCount < 40) return false;

  const rms = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    let sumSq = 0;
    const base = startSample + f * frameSamples;
    for (let j = 0; j < frameSamples; j++) {
      const v = samples[base + j];
      sumSq += v * v;
    }
    rms[f] = Math.sqrt(sumSq / frameSamples);
  }

  // 自适应底噪阈值（取第 15 百分位能量 + 轻微余量）
  const sorted = Float32Array.from(rms).sort();
  const p15 = sorted[Math.floor(sorted.length * 0.15)] || 0.001;
  const p85 = sorted[Math.floor(sorted.length * 0.85)] || 0.05;
  const speechThresh = Math.min(p85 * 0.35, Math.max(0.0035, p15 * 2.1 + 0.0025));

  // 找到本组正文真实的首词起音毫秒与尾词收音毫秒
  let firstVoiced = 0;
  while (firstVoiced < frameCount - 3) {
    if (rms[firstVoiced] > speechThresh && rms[firstVoiced + 1] > speechThresh) break;
    firstVoiced++;
  }
  let lastVoiced = frameCount - 1;
  while (lastVoiced > firstVoiced + 3) {
    if (rms[lastVoiced] > speechThresh && rms[lastVoiced - 1] > speechThresh) break;
    lastVoiced--;
  }

  const actualStartSec = padStart + firstVoiced * frameSec;
  const actualEndSec = padStart + (lastVoiced + 1) * frameSec;
  const activeSpan = actualEndSec - actualStartSec;
  if (activeSpan < 2) return false;

  // 提取所有声学静音谷底（>= 70ms），精确记录前句收尾与后句起音毫秒
  const pauses = [];
  let inQuiet = false;
  let quietStart = firstVoiced;
  for (let f = firstVoiced; f <= lastVoiced; f++) {
    const quiet = rms[f] <= speechThresh;
    if (quiet && !inQuiet) {
      inQuiet = true;
      quietStart = f;
    } else if (!quiet && inQuiet) {
      inQuiet = false;
      const durFrames = f - quietStart;
      if (durFrames >= 14) { // >= 70ms
        const durSec = durFrames * frameSec;
        const prevOffsetSec = padStart + quietStart * frameSec;
        const nextOnsetSec = padStart + f * frameSec;
        pauses.push({
          midSec: (prevOffsetSec + nextOnsetSec) * 0.5,
          prevOffsetSec,
          nextOnsetSec,
          durSec,
          score: Math.min(1.8, Math.log1p(durSec * 6) * 0.9),
        });
      }
    }
  }

  // 构建累计语速权重目标时刻
  const totalWeight = flat.reduce((acc, item) => acc + item.weight + (item.isTurnEnd ? 1.2 : 0), 0) || 1;
  const cumRatios = [];
  let cum = 0;
  for (let i = 0; i < K - 1; i++) {
    cum += flat[i].weight + (flat[i].isTurnEnd ? 1.2 : 0);
    cumRatios.push(cum / totalWeight);
  }

  // 为每个句边界准备候选点（附近声学停顿 + 均匀兜底点），用动态规划求全局最优单调对齐
  const boundaryCandidates = [];
  for (let i = 0; i < K - 1; i++) {
    const targetSec = actualStartSec + cumRatios[i] * activeSpan;
    const windowSec = Math.max(2.2, activeSpan * 0.14);
    const local = pauses.filter(p => Math.abs(p.midSec - targetSec) <= windowSec);
    // 始终加入一个低分理论兜底点，避免极端连读无停顿时 DP 断链
    local.push({
      midSec: targetSec,
      prevOffsetSec: targetSec,
      nextOnsetSec: targetSec,
      durSec: 0,
      score: 0,
    });
    local.sort((a, b) => a.midSec - b.midSec);
    boundaryCandidates.push(local);
  }

  const chosenBoundaries = [];
  if (K > 1) {
    const dp = boundaryCandidates.map(c => new Float64Array(c.length).fill(1e12));
    const prevIdx = boundaryCandidates.map(c => new Int32Array(c.length).fill(-1));
    const expectedDurs = flat.map(item => ((item.weight + (item.isTurnEnd ? 1.2 : 0)) / totalWeight) * activeSpan);

    for (let c = 0; c < boundaryCandidates[0].length; c++) {
      const cand = boundaryCandidates[0][c];
      const dur = cand.midSec - actualStartSec;
      if (dur < 0.25) continue;
      const ratioErr = (dur - expectedDurs[0]) / Math.max(0.8, expectedDurs[0]);
      const bonus = cand.score * (flat[0].isTurnEnd ? 0.65 : 0.42);
      dp[0][c] = ratioErr * ratioErr - bonus;
    }

    for (let i = 1; i < K - 1; i++) {
      const targetSec = actualStartSec + cumRatios[i] * activeSpan;
      const expDur = expectedDurs[i];
      const cands = boundaryCandidates[i];
      const prevCands = boundaryCandidates[i - 1];
      for (let c = 0; c < cands.length; c++) {
        const cand = cands[c];
        const drift = (cand.midSec - targetSec) / Math.max(2.5, activeSpan * 0.08);
        const bonus = cand.score * (flat[i].isTurnEnd ? 0.65 : 0.42);
        let bestCost = 1e12;
        let bestP = -1;
        for (let p = 0; p < prevCands.length; p++) {
          if (dp[i - 1][p] >= 1e11) continue;
          const dur = cand.midSec - prevCands[p].midSec;
          if (dur < 0.25) continue;
          const ratioErr = (dur - expDur) / Math.max(0.8, expDur);
          const cost = dp[i - 1][p] + ratioErr * ratioErr * 0.85 + drift * drift * 0.35 - bonus;
          if (cost < bestCost) {
            bestCost = cost;
            bestP = p;
          }
        }
        dp[i][c] = bestCost;
        prevIdx[i][c] = bestP;
      }
    }

    let bestLast = 0;
    let bestTotal = 1e12;
    const lastIdx = K - 2;
    const lastExpDur = expectedDurs[K - 1];
    for (let c = 0; c < boundaryCandidates[lastIdx].length; c++) {
      if (dp[lastIdx][c] >= 1e11) continue;
      const rem = actualEndSec - boundaryCandidates[lastIdx][c].midSec;
      if (rem < 0.25) continue;
      const ratioErr = (rem - lastExpDur) / Math.max(0.8, lastExpDur);
      const total = dp[lastIdx][c] + ratioErr * ratioErr * 0.85;
      if (total < bestTotal) {
        bestTotal = total;
        bestLast = c;
      }
    }

    let cur = bestLast;
    for (let i = lastIdx; i >= 0; i--) {
      chosenBoundaries[i] = boundaryCandidates[i][cur] || boundaryCandidates[i][0];
      cur = prevIdx[i][cur] >= 0 ? prevIdx[i][cur] : 0;
    }
  }

  // 写入毫秒级精准句时间戳，并同步更新每段起止时间
  for (let i = 0; i < K; i++) {
    const startSec = i === 0 ? actualStartSec : chosenBoundaries[i - 1].nextOnsetSec;
    const endSec = i === K - 1 ? actualEndSec : chosenBoundaries[i].prevOffsetSec;
    const safeStart = Math.round(Math.max(grpStart, startSec) * 1000) / 1000;
    const safeEnd = Math.round(Math.max(safeStart + 0.15, endSec) * 1000) / 1000;
    flat[i].sent.startSec = safeStart;
    flat[i].sent.endSec = safeEnd;
    flat[i].sent.timeLabel = formatClockMs(safeStart - grpStart);
  }

  for (const seg of grp.segments) {
    if (seg.sentences && seg.sentences.length) {
      seg.startSec = seg.sentences[0].startSec;
      seg.endSec = seg.sentences[seg.sentences.length - 1].endSec;
      seg.timeLabel = formatClockMs(seg.startSec - grpStart);
    }
  }
  grp.timestampLevel = 'sentence';
  grp.hasTimestamps = true;
  return true;
}

function applySpokenQuestionTimingsForGroup(paperId, grp) {
  if (!grp || !Array.isArray(grp.spokenQuestions) || !grp.spokenQuestions.length) return false;
  const grpStart = typeof grp.startSec === 'number' ? grp.startSec : 0;
  const exactMap = typeof CET6_QUESTION_TIMINGS !== 'undefined' ? CET6_QUESTION_TIMINGS?.[paperId] : null;
  let anyTimed = false;
  let firstQStart = Infinity;
  let lastQEnd = -Infinity;

  for (const sq of grp.spokenQuestions) {
    const pair = exactMap?.[String(sq.number)];
    if (Array.isArray(pair) && pair.length >= 2) {
      const s = Math.round(Number(pair[0])) / 1000;
      const e = Math.round(Number(pair[1])) / 1000;
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
        sq.startSec = s;
        sq.endSec = e;
        sq.timeLabel = formatClockMs(Math.max(0, s - grpStart));
        if (s < firstQStart) firstQStart = s;
        if (e > lastQEnd) lastQEnd = e;
        anyTimed = true;
      }
    }
  }

  // 若暂无离线毫秒表，按原声读题窗口均匀兜底估算每题起止时间
  if (!anyTimed && typeof grp.questionsAudioStartSec === 'number' && typeof grp.endSec === 'number' && grp.endSec > grp.questionsAudioStartSec + 3) {
    const span = grp.endSec - grp.questionsAudioStartSec;
    const step = span / grp.spokenQuestions.length;
    grp.spokenQuestions.forEach((sq, idx) => {
      const s = Math.round((grp.questionsAudioStartSec + idx * step) * 1000) / 1000;
      const e = Math.round((grp.questionsAudioStartSec + (idx + 1) * step - 0.5) * 1000) / 1000;
      sq.startSec = s;
      sq.endSec = Math.max(s + 1.5, e);
      sq.timeLabel = formatClockMs(Math.max(0, s - grpStart));
    });
    anyTimed = true;
  }

  if (Number.isFinite(firstQStart)) {
    grp.questionsAudioStartSec = firstQStart;
  }
  const nextStart = typeof grp._nextGroupSpeechStartSec === 'number' ? grp._nextGroupSpeechStartSec : Infinity;
  const maxSafeEnd = Number.isFinite(nextStart) ? Math.round((nextStart - 0.5) * 10) / 10 : Infinity;
  if (Number.isFinite(lastQEnd)) {
    const minSafeEnd = Number.isFinite(maxSafeEnd)
      ? Math.min(Math.round((lastQEnd + 1.2) * 10) / 10, maxSafeEnd)
      : Math.round((lastQEnd + 1.2) * 10) / 10;
    let endChanged = false;
    if (typeof grp.endSec !== 'number' || grp.endSec < lastQEnd + 1.2) {
      const targetEnd = Math.round((lastQEnd + 6.0) * 10) / 10;
      grp.endSec = Number.isFinite(maxSafeEnd)
        ? Math.max(minSafeEnd, Math.min(maxSafeEnd, targetEnd))
        : targetEnd;
      endChanged = true;
    } else if (Number.isFinite(maxSafeEnd) && grp.endSec > maxSafeEnd) {
      grp.endSec = Math.max(minSafeEnd, maxSafeEnd);
      endChanged = true;
    }
    if (endChanged && typeof grp.startSec === 'number' && grp.endSec > grp.startSec) {
      const fmtClock = sec => {
        const s = Math.max(0, Math.round(Number(sec) || 0));
        return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      };
      grp.timeRangeLabel = `${fmtClock(grp.startSec)}-${fmtClock(grp.endSec)}`;
    }
  }
  return anyTimed;
}

function estimateSegmentTimingsForGroup(grp, groupIndex = -1) {
  if (!grp || !Array.isArray(grp.segments) || grp.segments.length === 0) return;
  if (typeof grp.startSec !== 'number' || typeof grp.endSec !== 'number' || grp.endSec <= grp.startSec) return;
  if (grp.segments.some(seg => typeof seg.startSec === 'number')) return;

  const formatClock = sec => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };

  const span = grp.endSec - grp.startSec;
  const count = grp.segments.length;
  const qCount = grp.questions?.length || (groupIndex === 2 || groupIndex === 4 || groupIndex === 5 ? 3 : 4);

  // 剔除片头 Directions 与片尾原声读题+作答停顿，只把原文段落精准分布在真实正文播读区间
  let speechStart = grp.speechStartSec;
  if (typeof speechStart !== 'number') {
    let dirPad = 2.5;
    if (groupIndex === 0 && grp.startSec < 10) dirPad = 36;
    else if (groupIndex === 2) dirPad = 24;
    else if (groupIndex === 4) dirPad = 28;
    speechStart = Math.min(grp.endSec - 15, grp.startSec + dirPad);
  }

  let speechEnd = grp.speechEndSec;
  if (typeof speechEnd !== 'number') {
    // 标准 26 分钟音频每题含约 13.4s 作答停顿 + 5s 读题（约 18.5s/题）；压缩停顿版约 7.5s/题
    const qTailSec = span > 175 ? (qCount * 18.5 + 8) : (qCount * 7.5 + 6);
    speechEnd = Math.max(speechStart + 20, grp.endSec - qTailSec);
  }
  grp.questionsAudioStartSec = Math.min(grp.endSec, Math.max(speechStart, speechEnd));

  const usable = Math.max(1, speechEnd - speechStart);
  const weights = grp.segments.map(seg => {
    const words = (String(seg.textEn || '').match(/[A-Za-z0-9']+/g) || []).length;
    return Math.max(3, words + 2.5);
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  let cum = 0;
  for (let i = 0; i < count; i++) {
    const seg = grp.segments[i];
    const startSec = Math.round((speechStart + (cum / totalWeight) * usable) * 2) / 2;
    seg.startSec = Math.min(speechEnd, Math.max(grp.startSec, startSec));
    seg.timeLabel = `~${formatClock(seg.startSec - grp.startSec)}`;
    cum += weights[i];
  }
  for (let i = 0; i < count; i++) {
    grp.segments[i].endSec = i < count - 1 ? grp.segments[i + 1].startSec : speechEnd;
  }
  ensureGroupSentenceUnits(grp);
}
