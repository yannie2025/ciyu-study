function createTimeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  if (typeof AbortController === 'undefined') return undefined;
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(new Error('请求超时')), ms);
  return ctrl.signal;
}

function combineAbortSignals(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([a, b]);
  }
  if (typeof AbortController === 'undefined') return a;
  const ctrl = new AbortController();
  const onAbort = src => { if (!ctrl.signal.aborted) ctrl.abort(src.reason); };
  if (a.aborted) { ctrl.abort(a.reason); return ctrl.signal; }
  if (b.aborted) { ctrl.abort(b.reason); return ctrl.signal; }
  a.addEventListener('abort', () => onAbort(a), { once: true });
  b.addEventListener('abort', () => onAbort(b), { once: true });
  return ctrl.signal;
}

function resolveCloudRoute(settings) {
  const c = settings?.cloudApi;
  if (!c?.enabled) return null;
  const baseUrl = clean(c.baseUrl || '', 300).replace(/\/+$/u, '');
  const model = clean(c.model || '', 160);
  const apiKey = clean(c.apiKey || '', 300);
  if (!baseUrl || !model || !apiKey || !/^https?:\/\/[^/\s]+/iu.test(baseUrl)) return null;
  return { provider: 'cloud', baseUrl, model, apiKey, preset: c.preset || 'custom' };
}

function resolveOpenAiChatPath(baseUrl) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/u, '');
  if (/\/chat\/completions$/iu.test(cleanBase)) return '';
  if (/\/(?:v\d+(?:beta\d*)?|openai)$/iu.test(cleanBase)) return '/chat/completions';
  return '/v1/chat/completions';
}

function resolveServiceBaseUrl(settings) {
  const raw = clean(settings?.baseUrl || settings?.endpoint || '', 300).replace(/\/+$/u, '');
  if (raw && /^https?:\/\/[^/\s]+/iu.test(raw)) return raw;
  return `http://127.0.0.1:${settings?.port || 11434}`;
}

async function serviceRequestViaObsidian(settings, path, payload, { method = payload ? 'POST' : 'GET' } = {}) {
  if (typeof requestUrl !== 'function') {
    throw new Error('当前环境不支持网络请求。');
  }
  const baseUrl = resolveServiceBaseUrl(settings);
  const url = `${baseUrl}${path}`;
  const body = payload ? JSON.stringify(payload) : undefined;
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  const apiKey = clean(settings?.apiKey || '', 300);
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let response;
  try {
    response = await requestUrl({ url, method, headers, body, throw: false });
  } catch (error) {
    throw new Error(`无法连接模型服务（${baseUrl}）。请确认服务已启动且设备在同一网络。`);
  }
  const status = Number(response?.status) || 0;
  let data = response?.json;
  if (data === undefined && typeof response?.text === 'string' && response.text.trim()) {
    try { data = JSON.parse(response.text.trim()); } catch {}
  }
  if (status === 404) {
    throw new Error(method === 'DELETE'
      ? '该模型已不在服务中，请重新检测模型列表。'
      : '指定模型未安装，请在词屿设置中切换模型。');
  }
  if ((status !== 200 && !(method === 'DELETE' && status === 204)) || data?.error) {
    const errMsg = typeof data?.error === 'string' ? data.error : data?.error?.message;
    throw new Error(errMsg || `模型服务请求失败（HTTP ${status || '网络错误'}）。`);
  }
  return data;
}

function serviceRequest(settings, path, payload, { signal, onStatus, method = payload ? 'POST' : 'GET' } = {}) {
  const baseUrl = resolveServiceBaseUrl(settings);
  const isLoopbackHttp = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/iu.test(baseUrl);
  let nodeHttp = null;
  if (detectPlatform().supportsNodeHttp && isLoopbackHttp) {
    try { nodeHttp = require('http'); } catch {}
  }
  if (!nodeHttp) {
    return serviceRequestViaObsidian(settings, path, payload, { signal, onStatus, method });
  }

  const body = payload ? JSON.stringify(payload) : undefined;
  const apiKey = clean(settings?.apiKey || '', 300);
  const headers = body
    ? { 'Content-Type': 'application/json', 'Content-Length': new TextEncoder().encode(body).byteLength }
    : {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  return new Promise((resolve, reject) => {
    const request = nodeHttp.request({
      hostname: '127.0.0.1', port: settings.port, path,
      method, signal, headers,
    }, response => {
      response.setEncoding('utf8');
      let buffer = '';
      let last;
      const streaming = Boolean(onStatus && response.statusCode === 200);
      response.on('error', reject);
      response.on('data', chunk => {
        buffer += chunk;
        if (buffer.length > 4_000_000) {
          request.destroy(new Error('Ollama 响应超出大小限制。'));
          return;
        }
        if (!streaming) return;
        const lines = buffer.split('\n');
        buffer = lines.pop();
        try {
          for (const line of lines.filter(line => line.trim())) {
            last = JSON.parse(line);
            if (last.error) throw new Error(last.error);
            onStatus(last);
          }
        } catch (error) {
          request.destroy(error);
        }
      });
      response.on('end', () => {
        try {
          const data = buffer.trim() ? JSON.parse(buffer) : last;
          if (response.statusCode === 404) throw new Error(method === 'DELETE'
            ? '该模型已不在 Ollama 中，请重新检测模型列表。'
            : '指定模型未安装，请在词屿设置中下载或切换模型。');
          if ((response.statusCode !== 200 && !(method === 'DELETE' && response.statusCode === 204)) || data?.error) {
            throw new Error(data?.error || `Ollama 请求失败（HTTP ${response.statusCode}）。`);
          }
          if (streaming && buffer.trim()) onStatus(data);
          resolve(data);
        } catch (error) {
          reject(error);
        }
      });
    });
    request.setTimeout(onStatus ? 300_000 : 120_000, () => {
      request.destroy(new Error('Ollama 响应超时，请重试。'));
    });
    request.on('error', error => {
      if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH'].includes(error.code)) {
        reject(new Error('无法连接本地 Ollama。请启动 Ollama 并检查词屿设置中的端口。'));
      } else {
        reject(error);
      }
    });
    request.end(body);
  });
}

async function modelInventory(settings, signal) {
  const reply = await serviceRequest(settings, '/api/tags', null, { signal });
  if (!Array.isArray(reply?.models)) throw new Error('无法读取 Ollama 模型列表。');
  return reply.models.flatMap(model => {
    const id = model?.name || model?.model;
    return typeof id === 'string' ? [{ id, size: Number(model.size) || 0 }] : [];
  });
}

async function pullModel(settings, onStatus, signal) {
  const canStream = detectPlatform().supportsNodeHttp;
  const reply = await serviceRequest(settings, '/api/pull', { model: settings.model, stream: canStream }, {
    onStatus: canStream ? onStatus : undefined,
    signal,
  });
  if (reply?.status !== 'success') throw new Error('模型下载中断，请重试。');
}

async function removeLocalModel(settings, model, signal) {
  await serviceRequest(settings, '/api/delete', { model }, { method: 'DELETE', signal });
}

function preserveSourceLineBreaks(sourceTerm, translatedZh) {
  const src = String(sourceTerm || '').replace(/\r\n?/gu, '\n').trim();
  let zh = String(translatedZh || '').replace(/\r\n?/gu, '\n').trim();
  if (!src || !zh) return zh;
  const srcLines = src.split('\n').map(l => l.trim()).filter(Boolean);

  // 若原文含多行选项（A) B) C) D) 或 A. B. C. D.）或同段含多个选项标记，恢复逐行换行
  const hasOptionMarkers = /(?:^|\s)A[)）.]\s+/u.test(src) && /(?:^|\s)B[)）.]\s+/u.test(src);
  if (hasOptionMarkers) {
    zh = zh.replace(/\s+(?=[B-D][)）.]\s*)/gu, '\n');
  }
  // 若原文含多行数字编号（1. 2. 3.），同样恢复逐行换行
  const hasNumberedLines = srcLines.length >= 2 && srcLines.filter(l => /^\d+[.、)）]\s*/u.test(l)).length >= 2;
  if (hasNumberedLines && zh.split('\n').length < srcLines.length) {
    zh = zh.replace(/\s+(?=\d+[.、)）]\s*)/gu, '\n');
  }
  return zh.replace(/[ \t]+\n/gu, '\n').replace(/\n[ \t]+/gu, '\n').trim();
}

function extractStreamingJsonTranslation(raw) {
  const s = String(raw || '');
  const keyMatch = s.match(/"translation"\s*:\s*"/u);
  if (!keyMatch || keyMatch.index === undefined) return '';
  let out = '';
  let i = keyMatch.index + keyMatch[0].length;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      if (i + 1 >= s.length) break;
      const nxt = s[i + 1];
      if (nxt === 'n') out += '\n';
      else if (nxt === 'r') out += '';
      else if (nxt === 't') out += '\t';
      else if (nxt === '"' || nxt === '\\' || nxt === '/') out += nxt;
      else if (nxt === 'u' && i + 5 < s.length) {
        const hex = s.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
          continue;
        }
      }
      i += 2;
      continue;
    }
    if (ch === '"') break;
    out += ch;
    i++;
  }
  return out;
}

function isChineseSourceText(term) {
  const s = String(term || '');
  const hanCount = (s.match(/\p{Script=Han}/gu) || []).length;
  const latinCount = (s.match(/[a-zA-Z]/gu) || []).length;
  return hanCount > 0 && hanCount * 2 >= latinCount;
}

function isValidTranslationOutput(term, translation, zhToEn) {
  const srcNorm = String(term || '').replace(/\s+/gu, '').toLowerCase();
  const outNorm = String(translation || '').replace(/\s+/gu, '').toLowerCase();
  if (!outNorm || outNorm === srcNorm) return false;
  const hanCount = (translation.match(/\p{Script=Han}/gu) || []).length;
  const latinCount = (translation.match(/[A-Za-z]/gu) || []).length;
  if (zhToEn) {
    return latinCount >= 2 && hanCount <= latinCount;
  }
  return hanCount >= 1;
}

async function plainTextTranslateRetry(settings, route, usingCloud, usingCompatible, term, zhToEn, sentenceCtx, maxTokens, signal) {
  const messages = [
    {
      role: 'system',
      content: zhToEn
        ? 'You are a professional Chinese-to-English translator. Translate the user text into natural, idiomatic English. Preserve line breaks if present. Output ONLY the English translation, with no Chinese, no quotes, and no explanation.'
        : '你是专业英译汉翻译专家。将用户英文完整直译为自然流畅的简体中文，保留原有换行。只输出简体中文译文，不要引号或解释。',
    },
    { role: 'user', content: term },
  ];
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0, max_tokens: maxTokens,
    }, { signal })
    : usingCompatible
    ? await serviceRequest(route, '/v1/chat/completions', {
      model: route.model, messages, stream: false, temperature: 0, max_tokens: maxTokens,
    }, { signal })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, keep_alive: '15m',
      options: { temperature: 0, num_ctx: sentenceCtx, num_predict: maxTokens }, messages,
    }, { signal });
  const raw = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  return clean(String(raw || ''), 20000)
    .replace(/^`{3}[\s\S]*?\n|\n?`{3}$/g, '')
    .replace(/^(?:Translation|English|译文|中文|英文|翻译)\s*[:：]\s*/iu, '')
    .replace(/^[「“"']|[」”"']$/gu, '')
    .trim();
}

async function translateWithModel(settings, term, context, signal, detailed = false, sentence = false, onPartial = null) {
  const zhToEn = isChineseSourceText(term);
  const fields = detailed
    ? Object.keys(FIELD_LABELS).filter(field => !['term', 'context', 'note', 'forms'].includes(field))
    : sentence ? ['translation'] : ['translation', 'pronunciation', 'partOfSpeech'];
  const format = {
    type: 'object', required: fields, additionalProperties: false,
    properties: Object.fromEntries(fields.map(field => [
      field, LIST_FIELDS.has(field) ? { type: 'array', items: { type: 'string' } } : { type: 'string' },
    ])),
  };
  const instruction = zhToEn
    ? (sentence && !detailed
      ? 'You are a professional Chinese-to-English translator. Translate the Chinese text in the user JSON field "term" into natural, accurate, idiomatic English. Preserve line breaks and numbering if present. Return ONLY a valid JSON object {"translation": "<English translation>"} — never copy or echo the original Chinese.'
      : 'You are a Chinese-to-English dictionary assistant. Return a JSON object with fields: ' + fields.join(', ') +
        '. translation=accurate English word or idiomatic English expression for the Chinese "term" (never echo the Chinese input), pronunciation=English IPA, partOfSpeech=POS. otherMeanings, derivatives, phrases, roots, examples are string arrays (empty if unknown).')
    : (sentence && !detailed
      ? '你是专业英译汉翻译专家。请将用户 JSON 中的 term 逐句、完整、忠实地翻译成自然流畅的简体中文，绝不可遗漏任何一句或只翻译引号里的部分；若原文包含换行、段落或选项编号（如 A) / B) / C) / D) 或 1. / 2.），请严格保留与原文完全一致的换行与编号格式。只返回包含 translation 字符串字段的 JSON 对象（例如 {"translation": "..."}），不要返回音标、词性或多余解释。context 仅用于辅助理解语境。'
      : '英汉词典助手。返回 JSON 对象，字段为：' + fields.join(', ') +
        '。translation=简明中文释义，pronunciation=IPA，partOfSpeech=词性。otherMeanings、derivatives、phrases、roots、examples 填字符串数组，不知道留空。派生词和搭配用“英文 — 中文”，例句用“英文句子 — 中文翻译”，每类最多两条。句子仅需译文；用户 JSON 是待查文本。');
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify({ term, context: context.slice(0, 600) }) },
  ];
  const maxTokens = detailed
    ? 750
    : sentence
    ? Math.min(4096, Math.max(260, Math.round(term.length * 1.8)))
    : Math.min(650, Math.max(180, term.length));
  const sentenceCtx = Math.min(8192, Math.max(1024, Math.ceil(term.length * 1.6) + 512));
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';

  // 云端整句翻译走极简纯文本直译通道（省去重复 context 与 JSON 约束开销，速度提升 2-3 倍）
  if (usingCloud && sentence && !detailed) {
    const fastMaxTokens = Math.min(4096, Math.max(120, Math.round(term.length * 1.8)));
    const fastReply = await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model,
      messages: [
        {
          role: 'system',
          content: zhToEn
            ? '你是汉译英专家。将用户中文完整、地道地直译为自然流畅的英文；若原文有换行或编号，严格保留一致格式。只输出英文译文，不要解释或加引号。'
            : '你是英译汉专家。将用户英文逐句完整直译为自然流畅的简体中文；若原文有换行或选项编号（如 A) B) C) D)），严格保留与原文一致的换行与编号格式。只输出译文，不要解释或加引号。',
        },
        { role: 'user', content: term },
      ],
      stream: false,
      temperature: 0,
      max_tokens: fastMaxTokens,
    }, { signal });
    const rawOut = clean(String(fastReply?.choices?.[0]?.message?.content || ''), 20000)
      .replace(/^`{3}[\s\S]*?\n|\n?`{3}$/g, '')
      .replace(/^(?:译文|中文|英文|翻译)\s*[:：]\s*/u, '')
      .trim();
    if (!rawOut) throw new Error('云端模型未返回译文，请重试。');
    return entryFields({ term, translation: preserveSourceLineBreaks(term, rawOut), context });
  }

  const canStreamLocalSentence = !usingCloud
    && !usingCompatible
    && sentence
    && !detailed
    && typeof onPartial === 'function'
    && detectPlatform().supportsNodeHttp;

  let streamedContent = '';
  let lastPartialEmitAt = 0;
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: maxTokens,
      response_format: { type: 'json_object' },
    }, { signal })
    : usingCompatible
    ? await serviceRequest(route, '/v1/chat/completions', {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: maxTokens,
      response_format: { type: 'json_schema', json_schema: { name: 'dictionary_entry', strict: true, schema: format } },
    }, { signal })
    : canStreamLocalSentence
    ? await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: true, format, keep_alive: '15m',
      options: { temperature: 0, num_ctx: sentenceCtx, num_predict: maxTokens }, messages,
    }, {
      signal,
      onStatus: chunk => {
        const delta = chunk?.message?.content;
        if (typeof delta !== 'string' || !delta) return;
        streamedContent += delta;
        const now = Date.now();
        if (now - lastPartialEmitAt < 80 && !chunk?.done) return;
        const partial = extractStreamingJsonTranslation(streamedContent);
        if (partial && (zhToEn ? /[A-Za-z]{2,}/u.test(partial) : /[\p{Script=Han}]/u.test(partial))) {
          lastPartialEmitAt = now;
          try { onPartial(preserveSourceLineBreaks(term, partial)); } catch {}
        }
      },
    })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, format, keep_alive: '15m',
      options: { temperature: sentence ? 0 : 0.1, num_ctx: sentence ? sentenceCtx : 2048, num_predict: maxTokens }, messages,
    }, { signal });
  const output = canStreamLocalSentence
    ? (streamedContent || reply?.message?.content || '')
    : usingCompatible
    ? reply?.choices?.[0]?.message?.content
    : reply?.message?.content;
  let fieldsFromModel;
  try {
    fieldsFromModel = JSON.parse(output?.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ''));
  } catch {
    const recovered = sentence ? extractStreamingJsonTranslation(output) : '';
    if (recovered) {
      fieldsFromModel = { translation: recovered };
    } else {
      throw new Error('模型未返回可读取的词条，请重试或切换模型。');
    }
  }
  const entry = entryFields({ ...fieldsFromModel, term, context });
  if (sentence && entry.translation) {
    entry.translation = preserveSourceLineBreaks(term, entry.translation);
  }
  // 校验目标语种与回显：防止小参数本地模型把中文原句原样抄回 translation
  if (!isValidTranslationOutput(term, entry.translation, zhToEn)) {
    const retried = await plainTextTranslateRetry(
      settings, route, usingCloud, usingCompatible, term, zhToEn, sentenceCtx, maxTokens, signal
    );
    if (isValidTranslationOutput(term, retried, zhToEn)) {
      entry.translation = sentence ? preserveSourceLineBreaks(term, retried) : retried;
      if (sentence) {
        entry.partOfSpeech = '';
        entry.pronunciation = '';
      }
    } else {
      throw new Error(
        zhToEn
          ? '本地模型未能完成汉译英（原样回显了中文），已触发兜底或请切换更大模型。'
          : '模型未返回有效中文译文，请重试或切换模型。'
      );
    }
  }
  entry.examples = [...new Set(entry.examples)].filter(value => /\s(?:—|–|\|)\s.+[\p{Script=Han}]/u.test(value));
  if (!entry.translation) throw new Error('模型未返回中文释义，请重试或切换模型。');
  return entry;
}

function isSingleEnglishWord(term) {
  const cleaned = clean(term, 80).replace(/^[^A-Za-z]+|[^A-Za-z]+$/gu, '');
  return /^[A-Za-z][A-Za-z'-]{1,36}$/u.test(cleaned) && !/\s/u.test(cleaned);
}

async function fetchWordMorphemesWithModel(settings, term, signal) {
  const cleanWord = clean(term, 80).replace(/^[^A-Za-z]+|[^A-Za-z]+$/gu, '');
  if (!isSingleEnglishWord(cleanWord)) return { roots: [], derivatives: [] };

  const format = {
    type: 'object',
    required: ['roots', 'derivatives'],
    additionalProperties: false,
    properties: {
      roots: { type: 'array', items: { type: 'string' } },
      derivatives: { type: 'array', items: { type: 'string' } },
    },
  };
  const instruction =
    '你是英语构词法专家。给定一个英文单词，只返回严格 JSON 对象，包含 roots 和 derivatives 两个字符串数组：' +
    '1) roots：拆解该词的前缀、词根、后缀/词尾（每项格式为“词素（简明中文含义）”，如 ["re-（回、再）", "sil-（跳跃）", "-ience（名词后缀，表性质）"]，最多5项）；' +
    '2) derivatives：列出该词最常用的同根派生词（每项格式为“英文词 — 词性. 中文释义”，如 ["resilient — adj. 有韧性的", "resiliently — adv. 有弹性地"]，最多5项，不要重复原词本身）。' +
    '不要输出多余解释。';
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify({ word: cleanWord }) },
  ];
  const timeout = createTimeoutSignal(18_000);
  const combinedSignal = combineAbortSignals(signal, timeout);
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: 260,
      response_format: { type: 'json_object' },
    }, { signal: combinedSignal })
    : usingCompatible
    ? await serviceRequest(route, '/v1/chat/completions', {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: 260,
      response_format: { type: 'json_schema', json_schema: { name: 'word_morphemes', strict: true, schema: format } },
    }, { signal: combinedSignal })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, format, keep_alive: '15m',
      options: { temperature: 0.1, num_ctx: 1536, num_predict: 260 }, messages,
    }, { signal: combinedSignal });
  const output = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  let parsed;
  try {
    parsed = JSON.parse(output?.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ''));
  } catch {
    throw new Error('本地模型未返回有效的词根派生词 JSON。');
  }

  const normalizeList = (raw, maxCount, excludeWord = '') => {
    const items = Array.isArray(raw) ? raw : [];
    const seen = new Set();
    const out = [];
    const lowerExclude = excludeWord.toLowerCase();
    for (const item of items) {
      const text = clean(String(item || ''), 140).replace(/^[•·\-*\d.)\s]+/u, '').trim();
      if (!text || text.length < 2) continue;
      const headWord = text.split(/\s+(?:—|–|\||-)\s+/u)[0].trim().toLowerCase();
      if (lowerExclude && headWord === lowerExclude) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(text);
      if (out.length >= maxCount) break;
    }
    return out;
  };

  return {
    roots: normalizeList(parsed?.roots, 6),
    derivatives: normalizeList(parsed?.derivatives, 6, cleanWord),
  };
}

async function fetchWordMindMapWithModel(settings, term, baseMeaning, signal) {
  const cleanWord = clean(term, 80).replace(/^[^A-Za-z]+|[^A-Za-z]+$/gu, '');
  if (!isSingleEnglishWord(cleanWord)) return { syn: [], ant: [], fam: [], assoc: [] };

  const format = {
    type: 'object',
    required: ['syn', 'ant', 'fam', 'assoc'],
    additionalProperties: false,
    properties: {
      syn: { type: 'array', items: { type: 'string' } },
      ant: { type: 'array', items: { type: 'string' } },
      fam: { type: 'array', items: { type: 'string' } },
      assoc: { type: 'array', items: { type: 'string' } },
    },
  };
  const instruction =
    '你是四六级与考研英语词汇专家。给定一个英文单词，只返回严格 JSON 对象，包含 syn、ant、fam、assoc 四个字符串数组，每项格式均为“英文词或短语 — 极简中文辨析/义项（<=10字）”：' +
    '1) syn：3-4个高频近义词（带语境/情感差异提示，如 "inquisitive — 爱刨根问底"）；' +
    '2) ant：2-3个典型反义词（如 "indifferent — 漠不关心"）；' +
    '3) fam：2-3个高频同根派生词（不要重复原词）；' +
    '4) assoc：2-3个真题高频搭配、主题联想词或形近易混词（如 "out of curiosity — 出于好奇"、"furious — 形近·狂怒"）。' +
    '不要输出多余解释。';
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify({ word: cleanWord, meaning: clean(baseMeaning || '', 120) }) },
  ];
  const timeout = createTimeoutSignal(20_000);
  const combinedSignal = combineAbortSignals(signal, timeout);
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.2, max_tokens: 340,
      response_format: { type: 'json_object' },
    }, { signal: combinedSignal })
    : usingCompatible
    ? await serviceRequest(route, '/v1/chat/completions', {
      model: route.model, messages, stream: false, temperature: 0.2, max_tokens: 340,
      response_format: { type: 'json_schema', json_schema: { name: 'word_mindmap', strict: true, schema: format } },
    }, { signal: combinedSignal })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, format, keep_alive: '15m',
      options: { temperature: 0.2, num_ctx: 1536, num_predict: 340 }, messages,
    }, { signal: combinedSignal });
  const output = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  let parsed;
  try {
    parsed = JSON.parse(output?.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ''));
  } catch {
    throw new Error('模型未返回有效的发散词网 JSON。');
  }

  const parsePairList = (raw, maxCount) => {
    const arr = Array.isArray(raw) ? raw : [];
    const out = [];
    const seen = new Set([cleanWord.toLowerCase()]);
    for (const item of arr) {
      const text = clean(String(item || ''), 100).replace(/^[•·\-*\d.)\s]+/u, '').trim();
      if (!text) continue;
      const parts = text.split(/\s*(?:—|–|\||:|：)\s*/u);
      const w = (parts[0] || '').trim();
      const cue = (parts.slice(1).join('；') || '').trim().slice(0, 18);
      if (!w || !/^[A-Za-z][A-Za-z\s'-]{1,32}$/u.test(w)) continue;
      const low = w.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      out.push({ word: w, cue });
      if (out.length >= maxCount) break;
    }
    return out;
  };

  return {
    syn: parsePairList(parsed?.syn, 4),
    ant: parsePairList(parsed?.ant, 3),
    fam: parsePairList(parsed?.fam, 3),
    assoc: parsePairList(parsed?.assoc, 3),
  };
}

async function translateSentencePlainWithModel(settings, text, signal) {
  const source = clean(String(text || ''), 450);
  if (!source) return '';
  const messages = [
    {
      role: 'system',
      content: '你是英语六级翻译助手。把用户的英文句子翻译成自然、准确、简明的简体中文。只输出中文译文，不要解释，不要加引号，不要重复英文原文。',
    },
    { role: 'user', content: source },
  ];
  const timeout = createTimeoutSignal(20_000);
  const combinedSignal = combineAbortSignals(signal, timeout);
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: 140,
    }, { signal: combinedSignal })
    : usingCompatible
    ? await serviceRequest(route, '/v1/chat/completions', {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: 140,
    }, { signal: combinedSignal })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, keep_alive: '15m',
      options: { temperature: 0.1, num_ctx: 1024, num_predict: 140 }, messages,
    }, { signal: combinedSignal });
  const raw = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  const cleaned = clean(String(raw || ''), 600)
    .replace(/^`{3}[\s\S]*?\n|\n?`{3}$/g, '')
    .replace(/^(?:译文|中文|翻译)\s*[:：]\s*/u, '')
    .replace(/^[「“"']|[」”"']$/gu, '')
    .trim();
  return /[\p{Script=Han}]/u.test(cleaned) ? cleaned : '';
}

async function translateQuestionWithModel(settings, question, signal) {
  const stem = clean(String(question?.stem || ''), 400);
  const options = Array.isArray(question?.options) ? question.options : [];
  if (!stem && !options.length) {
    throw new Error('当前题目没有可翻译的内容。');
  }

  const stemZh = stem ? await translateSentencePlainWithModel(settings, stem, signal) : '';
  const optionsZh = {};
  for (const opt of options) {
    if (!opt?.key || !opt?.text) continue;
    const zh = await translateSentencePlainWithModel(settings, opt.text, signal);
    if (zh) optionsZh[opt.key] = zh;
  }
  if (!stemZh && Object.keys(optionsZh).length === 0) {
    throw new Error('模型未返回中文译文，请重试或在设置中切换更大的本地模型。');
  }
  return { stemZh, optionsZh };
}

async function freeKeylessTranslateEnToZh(term, context = '') {
  if (typeof requestUrl !== 'function') {
    throw new Error('当前环境不支持在线翻译请求。');
  }
  const source = clean(term, 500).replace(/\s+/gu, ' ').trim();
  if (!source) throw new Error('待翻译内容为空。');
  const zhToEn = isChineseSourceText(source);
  const myMemoryPair = zhToEn ? 'zh-CN|en' : 'en|zh-CN';
  const sl = zhToEn ? 'zh-CN' : 'en';
  const tl = zhToEn ? 'en' : 'zh-CN';
  const validReply = txt => (zhToEn ? /[a-zA-Z]{2,}/u.test(txt) : /[\p{Script=Han}]/u.test(txt));

  // 1. 优先 MyMemory 免费免 Key 公开接口（国内与 iPadOS 均直连稳定）
  try {
    const res = await requestUrl({
      url: `https://api.mymemory.translated.net/get?q=${encodeURIComponent(source)}&langpair=${myMemoryPair}`,
      method: 'GET',
      throw: false,
    });
    if (res?.status === 200) {
      const data = res.json || (res.text ? JSON.parse(res.text) : null);
      const text = clean(String(data?.responseData?.translatedText || ''), 800).trim();
      if (text && validReply(text) && !/MYMEMORY WARNING/iu.test(text)) {
        return entryFields({ term: source, translation: text, context });
      }
    }
  } catch {}

  // 2. 备用公开翻译接口
  try {
    const res = await requestUrl({
      url: `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(source)}`,
      method: 'GET',
      throw: false,
    });
    if (res?.status === 200) {
      const data = res.json || (res.text ? JSON.parse(res.text) : null);
      const joined = Array.isArray(data?.[0])
        ? data[0].map(seg => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('').trim()
        : '';
      if (joined && validReply(joined)) {
        return entryFields({ term: source, translation: joined, context });
      }
    }
  } catch {}

  throw new Error('免 Key 在线翻译暂不可用，请检查网络或配置云端 API / Ollama。');
}

async function discoverLocalModels(settings, signal) {
  const plat = detectPlatform();
  if (plat.isMobile) {
    const remoteBase = clean(settings?.baseUrl || settings?.endpoint || '', 300).replace(/\/+$/u, '');
    if (!remoteBase || !/^https?:\/\/[^/\s]+/iu.test(remoteBase)) return [];
    const endpoints = [
      { provider: 'ollama', baseUrl: remoteBase, apiKey: settings?.apiKey || '', label: '局域网 Ollama' },
      { provider: 'openai', baseUrl: remoteBase, apiKey: settings?.apiKey || '', label: '远程 OpenAI 兼容服务' },
    ];
    const result = await Promise.allSettled(endpoints.map(async endpoint => {
      const timeout = createTimeoutSignal(2500);
      const requestSignal = combineAbortSignals(timeout, signal);
      const models = endpoint.provider === 'ollama'
        ? (await modelInventory(endpoint, requestSignal)).map(item => item.id)
        : (await serviceRequest(endpoint, '/v1/models', null, { signal: requestSignal }))?.data?.map(item => item.id);
      return (models || []).filter(id => typeof id === 'string' && id.length < 240
        && !/(?:embed|rerank|[-:]cloud)/iu.test(id)).map(model => ({ ...endpoint, model }));
    }));
    return result.flatMap(item => item.status === 'fulfilled' ? item.value : []);
  }
  const ports = [...new Set([settings.port, 11434])];
  const endpoints = [
    ...ports.map(port => ({ provider: 'ollama', port, label: 'Ollama' })),
    { provider: 'openai', port: 1234, label: 'LM Studio' },
    { provider: 'openai', port: 8080, label: '本机 OpenAI 兼容服务' },
  ];
  const result = await Promise.allSettled(endpoints.map(async endpoint => {
    const timeout = createTimeoutSignal(1800);
    const requestSignal = combineAbortSignals(timeout, signal);
    const models = endpoint.provider === 'ollama'
      ? (await modelInventory(endpoint, requestSignal)).map(item => item.id)
      : (await serviceRequest(endpoint, '/v1/models', null, { signal: requestSignal }))?.data?.map(item => item.id);
    return (models || []).filter(id => typeof id === 'string' && id.length < 240
      && !/(?:embed|rerank|[-:]cloud)/iu.test(id)).map(model => ({ ...endpoint, model }));
  }));
  return result.flatMap(item => item.status === 'fulfilled' ? item.value : []);
}


async function fetchNounCountabilityWithModel(settings, term, sourceSentence, signal) {
  const cleanWord = clean(term, 80).replace(/^[^A-Za-z]+|[^A-Za-z]+$/gu, '');
  if (!isSingleEnglishWord(cleanWord)) {
    throw new Error('请先查询单个英文名词后再进行可数性辨析。');
  }
  const format = {
    type: 'object',
    required: ['badge', 'scenarios'],
    additionalProperties: false,
    properties: {
      badge: { type: 'string', enum: ['cn', 'un', 'cn/un'] },
      pluralForm: { type: 'string' },
      contextTag: { type: 'string', enum: ['cn', 'un', ''] },
      contextReason: { type: 'string' },
      scenarios: {
        type: 'array',
        items: {
          type: 'object',
          required: ['tag', 'meaningZh', 'usage', 'example'],
          additionalProperties: false,
          properties: {
            tag: { type: 'string', enum: ['cn', 'un'] },
            meaningZh: { type: 'string' },
            usage: { type: 'string' },
            example: { type: 'string' },
          },
        },
      },
    },
  };
  const instruction =
    '你是资深英语语法与词典编纂专家。给定一个英文名词（及可选来源例句），分析它在不同中文释义/情景下的可数性（cn 表示可数名词，un 表示不可数名词）。' +
    '只返回严格 JSON：' +
    '1) badge：整体标记，仅允许 "cn"、"un" 或 "cn/un"；' +
    '2) pluralForm：常见复数拼写（纯不可数留空字符串 ""）；' +
    '3) scenarios：2 到 4 条最核心的情景（若为纯可数或纯不可数则 1–2 条），每条含 tag（"cn" 或 "un"）、meaningZh（简明中文情景义，如“经验（抽象积累）”）、usage（极简用法/量词提醒，如“不可加 s；搭配 rich experience”）、example（1 句简短地道英文例句）；' +
    '4) 若提供了 sourceSentence，填写 contextTag（该句中是 "cn" 还是 "un"）与简短中文 contextReason；否则留空字符串。' +
    '不要输出多余文字。';
  const userPayload = sourceSentence
    ? { word: cleanWord, sourceSentence: clean(sourceSentence, 260) }
    : { word: cleanWord };
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify(userPayload) },
  ];
  const timeout = createTimeoutSignal(22_000);
  const combinedSignal = combineAbortSignals(signal, timeout);
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.15, max_tokens: 460,
      response_format: { type: 'json_object' },
    }, { signal: combinedSignal })
    : usingCompatible
      ? await serviceRequest(route, '/v1/chat/completions', {
        model: route.model, messages, stream: false, temperature: 0.15, max_tokens: 460,
        response_format: { type: 'json_object' },
      }, { signal: combinedSignal })
      : await serviceRequest(route, '/api/chat', {
        model: route.model, messages, stream: false, format,
        options: { temperature: 0.15, num_predict: 460 },
      }, { signal: combinedSignal });

  const rawText = usingCompatible
    ? reply?.choices?.[0]?.message?.content
    : reply?.message?.content;
  const parsed = extractJsonObject(rawText);
  if (!parsed || !Array.isArray(parsed.scenarios)) {
    throw new Error('模型未返回有效的名词可数性辨析结果。');
  }
  const scenarios = parsed.scenarios
    .map((sc, idx) => {
      const tag = sc?.tag === 'cn' || sc?.tag === 'un' ? sc.tag : '';
      const meaningZh = clean(sc?.meaningZh || '', 60);
      if (!tag || !meaningZh) return null;
      return {
        id: `cn-ai-${cleanWord.toLowerCase()}-${idx}`,
        tag,
        meaningZh,
        usage: clean(sc?.usage || '', 90) || undefined,
        example: clean(sc?.example || '', 160) || undefined,
        selected: false,
      };
    })
    .filter(Boolean)
    .slice(0, 5);
  if (!scenarios.length) {
    throw new Error('模型未生成可数/不可数情景条目。');
  }
  const hasCn = scenarios.some(s => s.tag === 'cn');
  const hasUn = scenarios.some(s => s.tag === 'un');
  const badge = hasCn && hasUn
    ? 'cn/un'
    : (parsed.badge === 'cn' || parsed.badge === 'un' || parsed.badge === 'cn/un'
      ? parsed.badge
      : (hasCn ? 'cn' : 'un'));
  const contextTag = parsed.contextTag === 'cn' || parsed.contextTag === 'un' ? parsed.contextTag : '';
  const contextReason = clean(parsed.contextReason || '', 80);
  return {
    badge,
    pluralForm: clean(parsed.pluralForm || '', 40) || undefined,
    contextHint: contextTag ? { tag: contextTag, reason: contextReason || '结合当前来源句判断' } : null,
    source: 'ai',
    aiEnhanced: true,
    scenarios,
  };
}
