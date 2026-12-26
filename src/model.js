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

function supportsNodeHttp() {
  /** @type {any} */
  const plat = detectPlatform();
  return Boolean(plat?.supportsNodeHttp);
}

/**
 * @param {any} settings
 * @param {string} path
 * @param {any} payload
 * @param {{ method?: string, signal?: AbortSignal, onStatus?: (chunk: any) => void }} [options]
 */
async function serviceRequestViaObsidian(settings, path, payload, { method = payload ? 'POST' : 'GET' } = {}) {
  if (typeof requestUrl !== 'function') {
    throw new Error('当前环境不支持网络请求。');
  }
  const baseUrl = resolveServiceBaseUrl(settings);
  const url = `${baseUrl}${path}`;
  const body = payload ? JSON.stringify(payload) : undefined;
  /** @type {Record<string, string>} */
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  const apiKey = clean(settings?.apiKey || '', 300);
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let response;
  try {
    response = await requestUrl({ url, method, headers, body, throw: false });
  } catch (error) {
    ciyuDiagLog('model:requestUrl', error);
    throw new Error(`无法连接模型服务（${baseUrl}）。请确认服务已启动且设备在同一网络。`);
  }
  const status = Number(response?.status) || 0;
  let data = response?.json;
  if (data === undefined && typeof response?.text === 'string' && response.text.trim()) {
    try { data = JSON.parse(response.text.trim()); } catch (err) { ciyuDiagLog('model:serviceResponseJson', err); }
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

/**
 * @param {any} settings
 * @param {string} path
 * @param {any} payload
 * @param {{ signal?: AbortSignal, onStatus?: (chunk: any) => void, method?: string }} [options]
 */
function serviceRequest(settings, path, payload, { signal, onStatus, method = payload ? 'POST' : 'GET' } = {}) {
  const baseUrl = resolveServiceBaseUrl(settings);
  const isLoopbackHttp = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/iu.test(baseUrl);
  let nodeHttp = null;
  if (supportsNodeHttp() && isLoopbackHttp) {
    try { nodeHttp = require('http'); } catch { /* fallback to Obsidian requestUrl */ }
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
        buffer = lines.pop() ?? '';
        try {
          for (const line of lines.filter(line => line.trim())) {
            last = JSON.parse(line);
            if (last.error) throw new Error(last.error);
            onStatus?.(last);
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
          if (streaming && buffer.trim()) onStatus?.(data);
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
  const canStream = supportsNodeHttp();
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

/**
 * 判断是否为短中文词条/短语（如「高端制造」「碳中和」「高质量发展」），
 * 这类输入必须输出极简英文对应词组，绝不可让小参数本地模型写成百科长文或复读循环。
 */
function isShortZhPhrase(term) {
  const s = String(term || '').trim();
  if (!isChineseSourceText(s)) return false;
  if (/[，。！？；：,.!?;:\n\r]/u.test(s)) return false;
  return s.length <= 10;
}

/**
 * 判断是否为短英文短语（2–7 个英文词，无句末标点与列表编号，如 "broadcast outlets across the spectrum"），
 * 防止小参数本地模型被编号提示词带偏，编造“如：1. … 2. …”式百科列举。
 */
function isShortEnPhrase(term) {
  const s = String(term || '').trim();
  if (!s || isChineseSourceText(s)) return false;
  if (/[\n\r.!?。！？；;：:]/u.test(s)) return false;
  if (/(?:^|\s)(?:[A-D][)）.]|\d+[.、)）])\s/u.test(s)) return false;
  const words = s.match(/[A-Za-z][A-Za-z'-]*/gu) || [];
  return words.length >= 2 && words.length <= 7;
}

function hasSourceExampleOrNumbering(term) {
  const s = String(term || '');
  return /\b(?:for example|for instance|such as|e\.g\.)\b/iu.test(s)
    || /(?:^|\s)(?:[A-D][)）.]|\d+[.、)）])\s/u.test(s);
}

function hasHallucinatedEnList(term, translation) {
  if (!translation || hasSourceExampleOrNumbering(term)) return false;
  const out = String(translation);
  if (/(?:例如|比如|譬如|如)\s*[:：]?\s*(?:1[.、)）]|①)/u.test(out)) return true;
  if (isShortEnPhrase(term) && /(?:^|[，,；;：:\s])1[.、)）]\s*.{1,30}[；;，,\s]+2[.、)）]/u.test(out)) return true;
  return false;
}

/**
 * 清理模型输出的百科解释冗余与复读循环：
 * 1) 针对短中文词条，自动从 "The term 'high-end manufacturing' refers to..." 中提取简洁英文词组；
 * 2) 针对短英文短语，剥离模型编造的“意思是：”“如：1. … 2. …”等解释/列举尾部；
 * 3) 针对所有译文，检测并截断小参数本地模型的整句/半段重复复读尾部。
 */
function sanitizeTranslationOutput(term, translation, zhToEn) {
  let out = String(translation || '').trim();
  if (!out) return '';

  // 1. 截断小模型复读循环（连续重复同一句子或相同片段）
  const sents = out.replace(/([.!?。！？])\s+/gu, '$1\n').split('\n').map(s => s.trim()).filter(Boolean);
  if (sents.length >= 2) {
    const deduped = [];
    const seenNorm = new Set();
    for (const s of sents) {
      const norm = s.toLowerCase().replace(/[^a-z0-9\p{Script=Han}]+/gu, '');
      if (norm.length >= 16 && seenNorm.has(norm)) continue;
      if (norm.length >= 16) seenNorm.add(norm);
      deduped.push(s);
    }
    if (deduped.length < sents.length) {
      out = deduped.join(' ');
    }
  }

  // 2. 短中文词条防“百科小作文”护栏（如 The term 'high-end manufacturing' refers to...）
  if (zhToEn && isShortZhPhrase(term)) {
    const defMatch = out.match(
      /^(?:the\s+(?:term|phrase|word|expression|concept)\s+)?['"“‘]([A-Za-z][A-Za-z0-9\s/-]{1,60})['"”’]\s+(?:refers\s+to|means|is\s+used|describes|denotes|translates|stands\s+for)\b/iu
    );
    if (defMatch && defMatch[1]) {
      return defMatch[1].trim();
    }
    const transMatch = out.match(
      /(?:translates?\s+(?:to|as)|means|is\s+(?:translated|known|called)\s+as)\s+['"“‘]?([A-Za-z][A-Za-z0-9\s/-]{1,60})['"”’]?(?:[.。,\n]|$)/iu
    );
    if (transMatch && transMatch[1] && out.split(/\s+/u).length >= 12) {
      return transMatch[1].trim();
    }
  }

  // 3. 英文短语防“百科列举/解说前缀”护栏（如 “意思是：...，如：1. ... 2. ...”）
  if (!zhToEn && !hasSourceExampleOrNumbering(term)) {
    out = out
      .replace(/^(?:该短语(?:意思是|意为|指|表示|可译为)|这句话(?:意思是|指)|意思是|意为|指的是|是指|可以翻译为|翻译为)\s*[:：]?\s*/u, '')
      .replace(/[，,；;。：:]?\s*(?:例如|比如|譬如|如)\s*[:：]?\s*(?:1[.、)）]|①)[\s\S]*$/u, '')
      .trim();
    if (isShortEnPhrase(term)) {
      out = out.replace(/[，,；;。]\s*(?:例如|比如|譬如|如)\s*[:：][\s\S]*$/u, '').trim();
    }
  }

  return out;
}

function isValidTranslationOutput(term, translation, zhToEn) {
  const srcNorm = String(term || '').replace(/\s+/gu, '').toLowerCase();
  const outNorm = String(translation || '').replace(/\s+/gu, '').toLowerCase();
  if (!outNorm || outNorm === srcNorm) return false;
  const hanCount = (translation.match(/\p{Script=Han}/gu) || []).length;
  const latinCount = (translation.match(/[A-Za-z]/gu) || []).length;
  if (zhToEn) {
    if (!(latinCount >= 2 && hanCount <= latinCount)) return false;
    // 短中文词条（如「高端制造」）若模型仍吐出 ≥16 个英文词或百科定义句式，判定为不合格并触发精简重试
    if (isShortZhPhrase(term)) {
      const enWords = (translation.match(/[A-Za-z][A-Za-z0-9'-]*/gu) || []).length;
      if (enWords >= 16) return false;
      if (/^(?:the\s+term|this\s+term|it\s+refers\s+to|refers\s+to)\b/iu.test(translation.trim())) return false;
    }
    return true;
  }
  if (hanCount < 1) return false;
  if (hasHallucinatedEnList(term, translation)) return false;
  if (isShortEnPhrase(term)) {
    const enWordCount = (String(term || '').match(/[A-Za-z][A-Za-z'-]*/gu) || []).length;
    if (hanCount > Math.max(26, enWordCount * 6)) return false;
    if (/(?:例如|比如|譬如|如[:：])/u.test(translation) && !hasSourceExampleOrNumbering(term)) return false;
  }
  return true;
}

async function plainTextTranslateRetry(settings, route, usingCloud, usingCompatible, term, zhToEn, sentenceCtx, maxTokens, signal) {
  const shortZh = zhToEn && isShortZhPhrase(term);
  const shortEn = !zhToEn && isShortEnPhrase(term);
  const retryMaxTokens = (shortZh || shortEn) ? Math.min(maxTokens, 48) : maxTokens;
  const messages = [
    {
      role: 'system',
      content: shortZh
        ? 'You are a concise Chinese-to-English bilingual dictionary. Output ONLY the short English equivalent term or phrase (1 to 6 words, e.g. "high-end manufacturing"). NEVER explain, define, write full sentences, or repeat.'
        : shortEn
        ? '你是精炼英汉词典专家。只输出该英文短语最准确、简短的简体中文直译（通常 2 到 14 个汉字）。严禁举例、严禁写“如：/例如/1. 2.”或解释说明，不要加引号。'
        : zhToEn
        ? 'You are a professional Chinese-to-English translator. Translate the user text into natural, idiomatic English. Preserve line breaks if present. Output ONLY the English translation, with no Chinese, no quotes, and no explanation.'
        : '你是专业英译汉翻译专家。将用户英文完整直译为自然流畅的简体中文，保留原有换行。只输出简体中文译文，不要引号、举例或解释。',
    },
    { role: 'user', content: term },
  ];
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0, max_tokens: retryMaxTokens,
    }, { signal })
    : usingCompatible
    ? await serviceRequest(route, '/v1/chat/completions', {
      model: route.model, messages, stream: false, temperature: 0, max_tokens: retryMaxTokens,
    }, { signal })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, keep_alive: '15m',
      options: { temperature: 0, repeat_penalty: 1.18, num_ctx: sentenceCtx, num_predict: retryMaxTokens }, messages,
    }, { signal });
  const raw = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  const cleaned = clean(String(raw || ''), 20000)
    .replace(/^`{3}[\s\S]*?\n|\n?`{3}$/g, '')
    .replace(/^(?:Translation|English|译文|中文|英文|翻译)\s*[:：]\s*/iu, '')
    .replace(/^[「“"']|[」”"']$/gu, '')
    .trim();
  return sanitizeTranslationOutput(term, cleaned, zhToEn);
}

function normalizeModelPos(rawPos, term = '', zhToEn = false) {
  const s = String(rawPos || '').trim();
  const isMultiWordEn = !zhToEn && /\s/u.test(String(term || '').trim());
  if (isMultiWordEn) {
    const wc = (String(term || '').trim().match(/[A-Za-z][A-Za-z'-]*/gu) || []).length;
    return wc >= 2 && wc <= 5 ? 'phr.' : '';
  }
  if (!s) return '';
  const map = {
    '名词': 'n.',
    '可数名词': 'n.',
    '不可数名词': 'n.',
    '动词': 'v.',
    '及物动词': 'vt.',
    '不及物动词': 'vi.',
    '形容词': 'adj.',
    '副词': 'adv.',
    '介词': 'prep.',
    '连词': 'conj.',
    '代词': 'pron.',
    '冠词': 'art.',
    '数词': 'num.',
    '感叹词': 'int.',
    '短语': 'phr.',
    '词组': 'phr.',
    '习语': 'idiom',
    'noun': 'n.',
    'verb': 'v.',
    'adjective': 'adj.',
    'adverb': 'adv.',
    'preposition': 'prep.',
    'conjunction': 'conj.',
    'pronoun': 'pron.',
    'phrase': 'phr.',
  };
  const key = s.toLowerCase().replace(/\s+/gu, '');
  if (map[s]) return map[s];
  if (map[key]) return map[key];
  return s;
}

/**
 * @param {any} settings
 * @param {string} term
 * @param {string} context
 * @param {AbortSignal} [signal]
 * @param {boolean} [detailed]
 * @param {boolean} [sentence]
 * @param {((partial: string) => void) | null} [onPartial]
 */
async function translateWithModel(settings, term, context, signal, detailed = false, sentence = false, onPartial = null) {
  const zhToEn = isChineseSourceText(term);
  const shortZh = zhToEn && isShortZhPhrase(term) && !detailed;
  const shortEn = !zhToEn && isShortEnPhrase(term) && !detailed;
  const hasStructFormat = /[\n\r]/u.test(String(term || '')) || /(?:^|\s)(?:[A-D][)）.]|\d+[.、)）])\s/u.test(String(term || ''));
  const isMultiWordEnPhrase = !zhToEn && /\s/u.test(String(term || '').trim());
  const fields = detailed
    ? Object.keys(FIELD_LABELS).filter(field => !['term', 'context', 'note', 'forms'].includes(field) && !(isMultiWordEnPhrase && field === 'pronunciation'))
    : (sentence || isMultiWordEnPhrase) ? ['translation'] : ['translation', 'pronunciation', 'partOfSpeech'];
  const format = {
    type: 'object', required: fields, additionalProperties: false,
    properties: Object.fromEntries(fields.map(field => [
      field, LIST_FIELDS.has(field) ? { type: 'array', items: { type: 'string' } } : { type: 'string' },
    ])),
  };
  const instruction = zhToEn
    ? (shortZh
      ? 'You are a concise Chinese-to-English bilingual dictionary. Translate the short Chinese phrase in JSON field "term" into ONLY its concise English equivalent (1 to 6 English words, e.g. "高端制造" -> {"translation": "high-end manufacturing"}). NEVER write explanations, definitions, sentences like "The term ... refers to ...", or repeat text. Return ONLY {"translation": "..."}.'
      : sentence && !detailed
      ? 'You are a professional Chinese-to-English translator. Translate the Chinese text in the user JSON field "term" into natural, accurate, idiomatic English. Preserve line breaks and numbering if present. Return ONLY a valid JSON object {"translation": "<English translation>"} — never copy or echo the original Chinese, and never add explanations or definitions.'
      : 'You are a Chinese-to-English dictionary assistant. Return a JSON object with fields: ' + fields.join(', ') +
        '. translation=accurate concise English word or idiomatic English expression for the Chinese "term" (never echo the Chinese input and never write an essay), pronunciation=English IPA, partOfSpeech=standard abbreviation like n./v./adj./adv./phr.. otherMeanings, derivatives, phrases, roots, examples are string arrays (empty if unknown).')
    : (shortEn
      ? '你是精炼英汉词典专家。请将用户 JSON 中 term 里的英文短语准确、地道、简明地直译为简体中文短语（通常 2 到 14 个汉字，如 "in the long run" -> {"translation": "从长远来看"}）。严禁举例、严禁添加“如：/例如/1. 2.”列举、严禁写解释或多余说明。只返回 {"translation": "..."}。context 仅用于辅助消歧。'
      : (sentence || isMultiWordEnPhrase) && !detailed
      ? (hasStructFormat
        ? '你是专业英译汉翻译专家。请将用户 JSON 中的 term 逐句准确地道地翻译成自然流畅的简体中文，绝不可遗漏内容，并严格保留与原文一致的换行与编号格式。只返回 {"translation": "..."}，严禁自行添加举例、解释或额外编号。context 仅用于辅助理解语境。'
        : '你是专业英译汉翻译专家。请将用户 JSON 中的 term 准确地道地直译为自然流畅的简体中文，绝不可遗漏内容。只返回 {"translation": "..."}，严禁举例、严禁添加编号列表、音标、词性或多余解释。context 仅用于辅助理解语境。')
      : '英汉词典助手。返回 JSON 对象，字段为：' + fields.join(', ') +
        '。translation=简明中文释义，pronunciation=标准国际音标 IPA（仅单词填写，短语留空），partOfSpeech=标准英文缩写（仅用 n. / v. / adj. / adv. / prep. / conj. / phr.，勿写中文“名词/动词”）。otherMeanings、derivatives、phrases、roots、examples 填字符串数组，不知道留空。派生词和搭配用“英文 — 中文”，例句用“英文句子 — 中文翻译”，每类最多两条。用户 JSON 是待查文本。');
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify({ term, context: context.slice(0, 600) }) },
  ];
  const maxTokens = detailed
    ? 750
    : shortZh
    ? 48
    : shortEn
    ? 64
    : sentence
    ? Math.min(4096, Math.max(260, Math.round(term.length * 1.8)))
    : Math.min(650, Math.max(180, term.length));
  const sentenceCtx = Math.min(8192, Math.max(1024, Math.ceil(term.length * 1.6) + 512));
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';

  // 方案 4b：云端整句翻译优先走 SSE 流式打字机出字（首字 ~0.3s 呈现，支持 CORS/网络异常自动回退非流式 requestUrl）
  if (usingCloud && sentence && !detailed) {
    const fastMaxTokens = shortZh ? 48 : shortEn ? 64 : Math.min(4096, Math.max(120, Math.round(term.length * 1.8)));
    const cloudFastMessages = [
      {
        role: 'system',
        content: shortZh
          ? '你是精炼汉英词典专家。只输出该中文词组最地道、简短的英文对应表达（1 到 6 个英文词，例如「高端制造」只输出 high-end manufacturing）。绝对不要写释义、解释、定义或整句。'
          : shortEn
          ? '你是精炼英汉词典专家。只输出该英文短语最地道、简短的简体中文直译（通常 2 到 14 个汉字）。严禁举例、严禁添加“如：/例如/1. 2.”或解释说明，不要加引号。'
          : zhToEn
          ? '你是汉译英专家。将用户中文完整、地道地直译为自然流畅的英文；若原文有换行或编号，严格保留一致格式。只输出英文译文，不要解释或加引号。'
          : hasStructFormat
          ? '你是英译汉专家。将用户英文逐句完整直译为自然流畅的简体中文，严格保留与原文一致的换行与编号格式。只输出译文，不要举例、解释或加引号。'
          : '你是英译汉专家。将用户英文准确地道地直译为自然流畅的简体中文。只输出译文，不要举例、不要添加编号列表、解释或加引号。',
      },
      { role: 'user', content: term },
    ];
    const chatPath = resolveOpenAiChatPath(route.baseUrl);
    if (typeof onPartial === 'function' && typeof fetch === 'function') {
      try {
        const streamedText = await streamOpenAiChatViaFetch(
          route,
          chatPath,
          {
            model: route.model,
            messages: cloudFastMessages,
            stream: true,
            temperature: 0,
            max_tokens: fastMaxTokens,
          },
          {
            signal,
            onDelta: partialRaw => {
              const cleaned = clean(partialRaw, 20000)
                .replace(/^`{3}[\s\S]*?\n|\n?`{3}$/gu, '')
                .replace(/^(?:译文|中文|英文|翻译)\s*[:：]\s*/u, '')
                .trim();
              if (cleaned) {
                try { onPartial?.(preserveSourceLineBreaks(term, cleaned)); } catch (err) { ciyuDiagLog('model:onPartialCloud', err); }
              }
            },
          }
        );
        if (streamedText) {
          const cleanedFinal = clean(streamedText, 20000)
            .replace(/^`{3}[\s\S]*?\n|\n?`{3}$/gu, '')
            .replace(/^(?:译文|中文|英文|翻译)\s*[:：]\s*/u, '')
            .trim();
          if (cleanedFinal) {
            const sanitized = sanitizeTranslationOutput(term, cleanedFinal, zhToEn);
            return entryFields({ term, translation: preserveSourceLineBreaks(term, sanitized), context });
          }
        }
      } catch (streamErr) {
        if (signal?.aborted) throw streamErr;
        // 若云端服务受浏览器 CORS 限制或不支持 SSE，无缝回退 Obsidian requestUrl 通道
        ciyuDiagLog('model:cloudStreamFallback', streamErr);
      }
    }
    const fastReply = await serviceRequest(route, chatPath, {
      model: route.model,
      messages: cloudFastMessages,
      stream: false,
      temperature: 0,
      max_tokens: fastMaxTokens,
    }, { signal });
    const rawOut = clean(String(fastReply?.choices?.[0]?.message?.content || ''), 20000)
      .replace(/^`{3}[\s\S]*?\n|\n?`{3}$/g, '')
      .replace(/^(?:译文|中文|英文|翻译)\s*[:：]\s*/u, '')
      .trim();
    if (!rawOut) throw new Error('云端模型未返回译文，请重试。');
    const sanitizedOut = sanitizeTranslationOutput(term, rawOut, zhToEn);
    return entryFields({ term, translation: preserveSourceLineBreaks(term, sanitizedOut), context });
  }

  const canStreamLocalSentence = !usingCloud
    && !usingCompatible
    && sentence
    && !detailed
    && typeof onPartial === 'function'
    && supportsNodeHttp();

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
      options: { temperature: 0, repeat_penalty: 1.18, num_ctx: sentenceCtx, num_predict: maxTokens }, messages,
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
          try { onPartial?.(preserveSourceLineBreaks(term, partial)); } catch (err) { ciyuDiagLog('model:onPartialLocal', err); }
        }
      },
    })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, format, keep_alive: '15m',
      options: { temperature: sentence ? 0 : 0.1, repeat_penalty: 1.18, num_ctx: sentence ? sentenceCtx : 2048, num_predict: maxTokens }, messages,
    }, { signal });
  const output = canStreamLocalSentence
    ? (streamedContent || reply?.message?.content || '')
    : usingCompatible
    ? reply?.choices?.[0]?.message?.content
    : reply?.message?.content;
  let fieldsFromModel;
  try {
    fieldsFromModel = JSON.parse(output?.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ''));
  } catch (err) {
    ciyuDiagLog('model:translateJsonParse', err);
    const recovered = sentence ? extractStreamingJsonTranslation(output) : '';
    if (recovered) {
      fieldsFromModel = { translation: recovered };
    } else {
      throw new Error('模型未返回可读取的词条，请重试或切换模型。');
    }
  }
  const entry = entryFields({ ...fieldsFromModel, term, context });
  if (isMultiWordEnPhrase) {
    entry.pronunciation = '';
  }
  entry.partOfSpeech = normalizeModelPos(entry.partOfSpeech, term, zhToEn);
  const rawModelTranslation = String(entry.translation || '');
  const hallucinatedBeforeSanitize = !zhToEn && hasHallucinatedEnList(term, rawModelTranslation);
  if (entry.translation) {
    entry.translation = sanitizeTranslationOutput(term, entry.translation, zhToEn);
    if (sentence) {
      entry.translation = preserveSourceLineBreaks(term, entry.translation);
    }
  }
  // 校验目标语种、回显与幻觉列举：防止小参数本地模型把原句抄回或编造“如：1. ... 2. ...”百科列表
  if (hallucinatedBeforeSanitize || !isValidTranslationOutput(term, entry.translation, zhToEn)) {
    const retried = await plainTextTranslateRetry(
      settings, route, usingCloud, usingCompatible, term, zhToEn, sentenceCtx, maxTokens, signal
    );
    if (isValidTranslationOutput(term, retried, zhToEn)) {
      entry.translation = sentence ? preserveSourceLineBreaks(term, retried) : retried;
      if (sentence) {
        entry.partOfSpeech = '';
        entry.pronunciation = '';
      }
    } else if (!isValidTranslationOutput(term, entry.translation, zhToEn)) {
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

/**
 * 客户端防幻觉硬校验 #1：词素字符骨架覆盖度校验
 * 检查拆解出的词素字母是否按序对齐原词（允许拉丁/希腊标准音变与辅音同化），防止模型生造无关词根
 */
function verifyMorphemeCoverage(word, morphemes) {
  const cleanWord = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!cleanWord || !Array.isArray(morphemes) || morphemes.length === 0) return false;
  let joined = '';
  for (let i = 0; i < morphemes.length; i++) {
    const form = String(morphemes[i]?.form || '').toLowerCase().replace(/[^a-z]/g, '');
    if (form) joined += form;
  }
  if (!joined) return false;
  let wi = 0;
  let matched = 0;
  for (let ji = 0; ji < joined.length && wi < cleanWord.length; ji++) {
    const ch = joined[ji];
    const found = cleanWord.indexOf(ch, wi);
    if (found >= 0 && found - wi <= 3) {
      matched++;
      wi = found + 1;
    }
  }
  const wordCoverage = matched / cleanWord.length;
  const morphemePrecision = matched / joined.length;
  return wordCoverage >= 0.55 && morphemePrecision >= 0.50;
}

/**
 * @param {any} settings
 * @param {string} term
 * @param {AbortSignal} [signal]
 * @param {any} [groundContext]
 */
async function fetchWordMorphemesWithModel(settings, term, signal, groundContext = null) {
  const cleanWord = clean(term, 80).replace(/^[^A-Za-z]+|[^A-Za-z]+$/gu, '');
  if (!isSingleEnglishWord(cleanWord)) return { roots: [], derivatives: [], etymology: null };

  const format = {
    type: 'object',
    required: ['roots', 'derivatives'],
    additionalProperties: false,
    properties: {
      roots: { type: 'array', items: { type: 'string' } },
      derivatives: { type: 'array', items: { type: 'string' } },
      etymologyType: {
        type: 'string',
        enum: ['affixed', 'compound', 'single_root', 'proper_noun', 'onomatopoeia', 'unknown'],
      },
      originLang: { type: 'string' },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      morphemes: {
        type: 'array',
        items: {
          type: 'object',
          required: ['role', 'form', 'meaningZh'],
          additionalProperties: false,
          properties: {
            role: { type: 'string', enum: ['prefix', 'root', 'suffix', 'stem', 'compound'] },
            form: { type: 'string' },
            variants: { type: 'array', items: { type: 'string' } },
            meaningZh: { type: 'string' },
          },
        },
      },
      chain: {
        type: 'array',
        items: {
          type: 'object',
          required: ['lang', 'term', 'glossZh'],
          additionalProperties: false,
          properties: {
            lang: { type: 'string' },
            term: { type: 'string' },
            glossZh: { type: 'string' },
          },
        },
      },
      memoryHook: { type: 'string' },
      cognates: {
        type: 'array',
        items: {
          type: 'object',
          required: ['word', 'meaningZh', 'sharedRoot'],
          additionalProperties: false,
          properties: {
            word: { type: 'string' },
            meaningZh: { type: 'string' },
            sharedRoot: { type: 'string' },
          },
        },
      },
    },
  };
  const instruction =
    '你是严谨的英语词源学（Etymology）与构词法专家。结合给定的离线词典事实，输出该英文单词真实可考证的词源拆解与同源词，严格返回 JSON 对象。\n' +
    '【防幻觉铁律】\n' +
    '1. 严禁强行拆词：若该词属于原生古英语单根词、拟声词、人名地名借词或古诺斯/日耳曼复合词（如 window, dog, budget, boycott），必须将 etymologyType 设为 single_root / compound / proper_noun，绝不编造拉丁/希腊词缀。\n' +
    '2. 严禁民间词源与谐音梗：不得出现谐音记忆或未经语言学考证的联想。\n' +
    '3. 严禁生造英文单词：cognates 与 derivatives 必须是真实存在的常用英文词，优先参考输入中的 knownFamily。\n' +
    '4. 诚实降级：若不确定历史演变链，将 confidence 设为 "low" 并将 chain 置为 []，绝不猜测印欧语词根。\n' +
    '5. morphemes 最多 5 项，role 仅限 prefix/root/suffix/stem/compound，form 必须忠实对应原词字符；chain 最多 4 项；memoryHook 用 1-2 句凝练中文串联「原始字面意象 → 现代义」（≤65字）。\n' +
    '6. 同时填充向后兼容字段：roots（每项“词素（中文义）”，最多5项）与 derivatives（每项“英文词 — 词性. 中文释义”，最多5项，不重复原词）。只输出合法 JSON。';

  /** @type {Record<string, any>} */
  const userPayload = { word: cleanWord };
  if (groundContext?.dictGloss) userPayload.dictGloss = clean(groundContext.dictGloss, 120);
  if (groundContext?.offlineRootHint) userPayload.offlineRootHint = groundContext.offlineRootHint;
  if (Array.isArray(groundContext?.knownFamily) && groundContext.knownFamily.length) {
    userPayload.knownFamily = groundContext.knownFamily.slice(0, 8);
  }
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify(userPayload) },
  ];
  const timeout = createTimeoutSignal(18_000);
  const combinedSignal = combineAbortSignals(signal, timeout);
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';
  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: 520,
      response_format: { type: 'json_object' },
    }, { signal: combinedSignal })
    : usingCompatible
    ? await serviceRequest(route, '/v1/chat/completions', {
      model: route.model, messages, stream: false, temperature: 0.1, max_tokens: 520,
      response_format: { type: 'json_schema', json_schema: { name: 'word_morphemes', strict: true, schema: format } },
    }, { signal: combinedSignal })
    : await serviceRequest(settings, '/api/chat', {
      model: settings.model, stream: false, format, keep_alive: '15m',
      options: { temperature: 0.1, num_ctx: 2048, num_predict: 520 }, messages,
    }, { signal: combinedSignal });
  const output = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  let parsed;
  try {
    parsed = JSON.parse(output?.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ''));
  } catch (err) {
    ciyuDiagLog('model:morphemesJsonParse', err);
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

  // 客户端 4 道 0ms 硬校验
  const validRoles = new Set(['prefix', 'root', 'suffix', 'stem', 'compound']);
  const validTypes = new Set(['affixed', 'compound', 'single_root', 'proper_noun', 'onomatopoeia', 'unknown']);
  const validConf = new Set(['high', 'medium', 'low']);

  const etymologyType = validTypes.has(parsed?.etymologyType) ? parsed.etymologyType : 'unknown';
  const originLang = clean(parsed?.originLang || '', 40) || '英语词源';
  let confidence = validConf.has(parsed?.confidence) ? parsed.confidence : 'medium';

  const rawMorphemes = Array.isArray(parsed?.morphemes) ? parsed.morphemes : [];
  let morphemes = rawMorphemes
    .map(m => ({
      role: validRoles.has(m?.role) ? m.role : 'root',
      form: clean(String(m?.form || ''), 28),
      variants: Array.isArray(m?.variants)
        ? m.variants.map(v => clean(String(v || ''), 20)).filter(Boolean).slice(0, 4)
        : undefined,
      meaningZh: clean(String(m?.meaningZh || ''), 60),
    }))
    .filter(m => m.form && m.meaningZh)
    .slice(0, 5);

  const skipCoverage = etymologyType === 'proper_noun' || (morphemes.length === 1 && morphemes[0].role === 'stem');
  const coverageOk = skipCoverage || verifyMorphemeCoverage(cleanWord, morphemes);
  if (!coverageOk) {
    morphemes = [];
    confidence = 'low';
  }

  const lookupWord = typeof groundContext?.lookupWord === 'function' ? groundContext.lookupWord : null;
  const rawCognates = Array.isArray(parsed?.cognates) ? parsed.cognates : [];
  const verifiedCognates = [];
  const seenCog = new Set([cleanWord.toLowerCase()]);
  for (const c of rawCognates) {
    const w = clean(String(c?.word || ''), 40).toLowerCase();
    if (!w || !/^[a-z][a-z'-]{1,36}$/u.test(w) || seenCog.has(w)) continue;
    const dictHit = lookupWord ? lookupWord(w) : null;
    if (lookupWord && !dictHit) continue;
    seenCog.add(w);
    verifiedCognates.push({
      word: w,
      meaningZh: dictHit?.meaningZh || clean(String(c?.meaningZh || ''), 60),
      tag: dictHit?.tag || undefined,
      sharedRoot: clean(String(c?.sharedRoot || ''), 24),
    });
    if (verifiedCognates.length >= 6) break;
  }

  if (verifiedCognates.length && morphemes.length) {
    const rootIdx = morphemes.findIndex(m => m.role === 'root');
    const targetIdx = rootIdx >= 0 ? rootIdx : 0;
    morphemes[targetIdx].cognates = verifiedCognates.map(({ word, meaningZh, tag }) => ({ word, meaningZh, tag }));
  }

  const rawChain = confidence === 'low' ? [] : (Array.isArray(parsed?.chain) ? parsed.chain : []);
  const chain = rawChain
    .map(step => ({
      lang: clean(String(step?.lang || ''), 24),
      term: clean(String(step?.term || ''), 40),
      glossZh: clean(String(step?.glossZh || ''), 40),
    }))
    .filter(s => s.lang && s.term)
    .slice(0, 4);

  const memoryHook = clean(String(parsed?.memoryHook || ''), 120);

  const compatRoots = normalizeList(
    parsed?.roots?.length
      ? parsed.roots
      : morphemes.map(m => `${m.form}（${m.meaningZh}）`),
    6,
  );
  const compatDerivs = normalizeList(
    parsed?.derivatives?.length
      ? parsed.derivatives
      : verifiedCognates.map(c => `${c.word} — ${c.meaningZh}`),
    6,
    cleanWord,
  );

  let etymology = (morphemes.length > 0 || chain.length > 0 || memoryHook)
    ? {
      word: cleanWord.toLowerCase(),
      etymologyType,
      originLang,
      confidence,
      source: coverageOk && confidence !== 'low' ? 'ai-grounded' : 'ai-unverified',
      verified: Boolean(coverageOk && confidence !== 'low'),
      guardLabel: coverageOk && confidence !== 'low'
        ? (lookupWord ? 'AI 溯源 · 词素与实词校验' : 'AI 词源对齐校验')
        : 'AI 推测参考 · 建议核对原文',
      morphemes,
      chain,
      memoryHook,
    }
    : null;

  const offlineDetail = groundContext?.offlineDetail;
  if (offlineDetail && (offlineDetail.source === 'offline-curated' || offlineDetail.source === 'offline-root')) {
    etymology = {
      ...offlineDetail,
      memoryHook: memoryHook && memoryHook.length >= 8 ? memoryHook : offlineDetail.memoryHook,
      guardLabel: memoryHook && memoryHook.length >= 8
        ? '离线权威词源 · AI 润色记忆'
        : offlineDetail.guardLabel,
    };
  }

  return {
    roots: compatRoots,
    derivatives: compatDerivs,
    etymology,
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
  } catch (err) {
    ciyuDiagLog('model:mindMapJsonParse', err);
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

function createTranslateAbortError() {
  const err = new Error('已取消翻译请求。');
  err.name = 'AbortError';
  return err;
}

function isPublicFallbackTranslateAuthorized(settings) {
  if (!settings || settings.allowPublicFallbackTranslate !== true) return false;
  if (typeof resolveCloudRoute === 'function' && resolveCloudRoute(settings)) return false;
  return true;
}

async function translateQuestionWithModel(settings, question, signal) {
  if (signal?.aborted) throw createTranslateAbortError();
  const stem = clean(String(question?.stem || ''), 400);
  const options = Array.isArray(question?.options) ? question.options : [];
  if (!stem && !options.length) {
    throw new Error('当前题目没有可翻译的内容。');
  }

  const allowPublic = isPublicFallbackTranslateAuthorized(settings);
  const translateOne = async text => {
    if (signal?.aborted) throw createTranslateAbortError();
    try {
      const primary = await translateSentencePlainWithModel(settings, text, signal);
      if (primary) return primary;
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw createTranslateAbortError();
      // 单条失败时走一次重试兜底，避免整题漏翻某一项
    }
    if (signal?.aborted) throw createTranslateAbortError();
    try {
      const retry = await translateSentencePlainWithModel(settings, text, signal);
      if (retry) return retry;
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw createTranslateAbortError();
      // 忽略重试失败，仅在明确授权公共兜底时继续
    }
    if (signal?.aborted) throw createTranslateAbortError();
    if (!allowPublic) return '';
    try {
      const online = await freeKeylessTranslateEnToZh(text, '', { signal, settings });
      return clean(String(online?.translation || ''), 400);
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw createTranslateAbortError();
      return '';
    }
  };

  const stemZh = stem ? await translateOne(stem) : '';
  const optionsZh = {};
  for (const opt of options) {
    if (signal?.aborted) throw createTranslateAbortError();
    if (!opt?.key || !opt?.text) continue;
    const zh = await translateOne(opt.text);
    if (zh) optionsZh[opt.key] = zh;
  }
  if (signal?.aborted) throw createTranslateAbortError();
  if (!stemZh && Object.keys(optionsZh).length === 0) {
    throw new Error('模型未返回中文译文，请重试或在设置中配置本地模型 / 云端 API。');
  }
  return { stemZh, optionsZh };
}

/** 0ms 离线英语连读/弱读/失爆拆解引擎（零联网、零幻觉，跨平台兜底与离线直出） */
function analyzeListeningPhoneticsOffline(sentence) {
  const raw = clean(String(sentence || ''), 500);
  if (!raw) return [];
  const items = [];
  const seen = new Set();
  const push = (chunk, ipa, type, tip) => {
    const key = chunk.toLowerCase().replace(/‿/gu, ' ');
    if (seen.has(key) || items.length >= 4) return;
    seen.add(key);
    items.push({ chunk, ipa, type, tip });
  };

  // 1. 高频固定弱读缩合与连读短语
  /** @type {Array<[RegExp, string, string, string, string]>} */
  const fixedPatterns = [
    [/\bnot\s+at\s+all\b/iu, 'not‿at‿all', '/nɒt‿əˈtɔːl/', '连读', '辅元连读，常听成 not a tall'],
    [/\bwould\s+have\s+been\b/iu, 'would have been', '/ˈwʊdəv bɪn/', '弱读', 'have 击穿 /h/ 弱读成 /əv/'],
    [/\bcould\s+have\s+been\b/iu, 'could have been', '/ˈkʊdəv bɪn/', '弱读', 'have 击穿 /h/ 弱读成 /əv/'],
    [/\bshould\s+have\s+been\b/iu, 'should have been', '/ˈʃʊdəv bɪn/', '弱读', 'have 击穿 /h/ 弱读成 /əv/'],
    [/\bwould\s+have\b/iu, 'would‿have', '/ˈwʊdəv/', '弱读', 'have 弱读成 /əv/，易误听成 would of'],
    [/\bcould\s+have\b/iu, 'could‿have', '/ˈkʊdəv/', '弱读', 'have 弱读成 /əv/，常一带而过'],
    [/\bshould\s+have\b/iu, 'should‿have', '/ˈʃʊdəv/', '弱读', 'have 弱读成 /əv/，常一带而过'],
    [/\bgoing\s+to\b/iu, 'going to', '/ˈɡɒnə/', '缩合', '语速快时常缩读接近 gonna'],
    [/\bwant\s+to\b/iu, 'want to', '/ˈwɒnə/', '缩合', 'nt + t 合并常弱读接近 wanna'],
    [/\bused\s+to\b/iu, 'used‿to', '/ˈjuːstə/', '同化', 'd 遇 t 清化合并，不单独发 /d/'],
    [/\bsupposed\s+to\b/iu, 'supposed‿to', '/səˈpəʊstə/', '同化', 'd 遇 t 合并，尾音弱化'],
    [/\ba\s+lot\s+of\b/iu, 'a lot‿of', '/əˈlɒtəv/', '连读', 't 与 of 连读弱化，of 读 /əv/'],
    [/\bkind\s+of\b/iu, 'kind‿of', '/ˈkaɪndəv/', '弱读', 'of 弱读成 /əv/，常连成一个节奏单位'],
    [/\bsort\s+of\b/iu, 'sort‿of', '/ˈsɔːtəv/', '弱读', 'of 弱读成 /əv/，t 常轻弹'],
    [/\bout\s+of\b/iu, 'out‿of', '/ˈaʊtəv/', '连读', 't 与 of 辅元连读，of 极轻'],
    [/\bin\s+front\s+of\b/iu, 'in front‿of', '/ɪnˈfrʌntəv/', '连读', 'front 与 of 连读，重音仅在 front'],
    [/\bas\s+well\s+as\b/iu, 'as well‿as', '/əzˈweləz/', '弱读', '两端 as 均弱读成 /əz/'],
    [/\bhave\s+to\b/iu, 'have‿to', '/ˈhæftə/', '同化', 'v 遇清辅音 t 清化成 /f/，to 读 /tə/'],
    [/\bhas\s+to\b/iu, 'has‿to', '/ˈhæstə/', '同化', 'z 遇 t 清化成 /s/，to 读 /tə/'],
    [/\bfor\s+a\b/iu, 'for‿a', '/fərə/', '弱读', 'for 与 a 均弱读，快速滑过'],
  ];
  for (const [re, chunk, ipa, type, tip] of fixedPatterns) {
    if (re.test(raw)) push(chunk, ipa, type, tip);
  }

  // 2. 辅元连读（前词单辅音收尾 + 后词元音开头）与失去爆破（爆破音 + 辅音）
  const tokens = raw.match(/[A-Za-z]+(?:'[A-Za-z]+)?/gu) || [];
  const plosiveEnd = /[tdpbkg]$/iu;
  const consEnd = /[bcdfghjklmnpqrstvwxz]$/iu;
  const vowelStart = /^[aeiou]/iu;
  const consStart = /^[bcdfghjklmnpqrstvwxyz]/iu;
  const silentE = /(?:[bcdfghjklmnpqrstvwxz]e)$/iu;

  for (let i = 0; i < tokens.length - 1 && items.length < 4; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (a.length < 2 || b.length < 2) continue;
    const al = a.toLowerCase();
    const bl = b.toLowerCase();
    if (seen.has(`${al} ${bl}`)) continue;
    if ((consEnd.test(al) || silentE.test(al)) && vowelStart.test(bl) && !/^(?:the|to|a)$/u.test(al)) {
      const endChar = silentE.test(al) ? al[al.length - 2] : al[al.length - 1];
      push(`${a}‿${b}`, '', '连读', `尾辅音 /${endChar}/ 与 ${b} 词首元音直接连读`);
      continue;
    }
    if (plosiveEnd.test(al) && consStart.test(bl) && !/^(?:it|at|to)$/u.test(al)) {
      const endChar = al[al.length - 1];
      push(`${a}‿${b}`, '', '失爆', `词尾爆破音 /${endChar}/ 遇后续辅音失去爆破，只留口型`);
    }
  }

  // 3. 高频功能词弱读兜底
  const weakForms = [
    ['for', '/fə/', '介词 for 弱读成 /fə/，几乎不重读'],
    ['that', '/ðət/', '连词 that 弱读成 /ðət/，元音央化'],
    ['from', '/frəm/', '介词 from 弱读成 /frəm/'],
    ['were', '/wə/', '系动词 were 弱读成 /wə/'],
    ['can', '/kən/', '情态词 can 弱读成 /kən/，与重读 can\'t 区分'],
    ['been', '/bɪn/', '助动词 been 常弱读成短音 /bɪn/'],
  ];
  const lowerSet = new Set(tokens.map(t => t.toLowerCase()));
  for (const [w, ipa, tip] of weakForms) {
    if (items.length >= 3) break;
    if (lowerSet.has(w)) push(w, ipa, '弱读', tip);
  }
  return items;
}

/** 单句按需语音拆解：优先调用已配置的云端 / 本地模型，离线或不可用时零延迟降级到规则拆解 */
async function analyzeListeningPhoneticsWithModel(settings, sentence, signal) {
  const cleanSent = clean(String(sentence || ''), 500);
  if (!cleanSent) return { source: 'offline', items: [] };
  const offlineItems = analyzeListeningPhoneticsOffline(cleanSent);

  const cloudRoute = typeof resolveCloudRoute === 'function' ? resolveCloudRoute(settings) : null;
  const hasLocal = Boolean(settings?.model && (settings?.port || settings?.inference?.baseUrl));
  if (!cloudRoute && !hasLocal) {
    return { source: 'offline', items: offlineItems };
  }

  const format = {
    type: 'object',
    required: ['items'],
    additionalProperties: false,
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          required: ['chunk', 'ipa', 'type', 'tip'],
          additionalProperties: false,
          properties: {
            chunk: { type: 'string' },
            ipa: { type: 'string' },
            type: { type: 'string' },
            tip: { type: 'string' },
          },
        },
      },
    },
  };
  const instruction =
    '你是四六级听力语音学教练。给定一句英文听力原文，挑出 2-4 处最容易导致中国考生听不清的真实语音现象（辅元连读、功能词弱读、爆破音失爆、缩合或同化）。' +
    '只返回严格 JSON：{"items":[{"chunk":"词组(连读处可用‿连接)","ipa":"/音标/","type":"连读|弱读|失爆|缩合|同化","tip":"<=20字极简中文提示，说明为什么易听错"}]}。' +
    '严禁编造原句中不存在的单词。';
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: cleanSent },
  ];

  try {
    const timeout = createTimeoutSignal(15_000);
    const combinedSignal = combineAbortSignals(signal, timeout);
    const route = cloudRoute || settings.inference;
    const usingCloud = Boolean(cloudRoute);
    const usingCompatible = usingCloud || route?.provider === 'openai';
    const reply = usingCloud
      ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
        model: route.model, messages, stream: false, temperature: 0.15, max_tokens: 320,
        response_format: { type: 'json_object' },
      }, { signal: combinedSignal })
      : usingCompatible
      ? await serviceRequest(route, '/v1/chat/completions', {
        model: route.model, messages, stream: false, temperature: 0.15, max_tokens: 320,
        response_format: { type: 'json_schema', json_schema: { name: 'listening_phonetics', strict: true, schema: format } },
      }, { signal: combinedSignal })
      : await serviceRequest(settings, '/api/chat', {
        model: settings.model, stream: false, format, keep_alive: '15m',
        options: { temperature: 0.15, num_ctx: 1536, num_predict: 320 }, messages,
      }, { signal: combinedSignal });
    const output = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
    const parsed = JSON.parse(String(output || '').trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ''));
    const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    const sentWords = new Set((cleanSent.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/gu) || []));
    const verified = normalizePhoneticTips(rawItems).filter(it => {
      const ws = it.chunk.toLowerCase().replace(/‿/gu, ' ').match(/[a-z]+(?:'[a-z]+)?/gu) || [];
      return ws.length > 0 && ws.every(w => sentWords.has(w));
    }).slice(0, 4);
    if (verified.length > 0) {
      return { source: 'ai', items: verified };
    }
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw err;
    ciyuDiagLog('model:listeningPhoneticsFallback', err);
  }
  return { source: 'offline', items: offlineItems };
}

/**
 * @param {string} term
 * @param {string} [context]
 * @param {any} [options]
 */
async function freeKeylessTranslateEnToZh(term, context = '', options = undefined) {
  const signal = options && typeof options === 'object'
    ? (typeof options.aborted === 'boolean' ? options : options.signal)
    : undefined;
  const settings = options && typeof options === 'object' && typeof options.aborted !== 'boolean'
    ? options.settings
    : undefined;
  if (signal?.aborted) throw createTranslateAbortError();
  if (settings !== undefined && !isPublicFallbackTranslateAuthorized(settings)) {
    throw new Error('未开启「允许公共在线翻译兜底」授权，已阻止发送至第三方公开接口。');
  }
  if (typeof requestUrl !== 'function') {
    throw new Error('当前环境不支持在线翻译请求。');
  }
  const normalizedFull = String(term ?? '').replace(/\s+/gu, ' ').trim();
  const source = clean(normalizedFull, 500).trim();
  if (!source) throw new Error('待翻译内容为空。');
  const fallbackTruncated = normalizedFull.length > source.length;
  const zhToEn = isChineseSourceText(source);
  const myMemoryPair = zhToEn ? 'zh-CN|en' : 'en|zh-CN';
  const sl = zhToEn ? 'zh-CN' : 'en';
  const tl = zhToEn ? 'en' : 'zh-CN';
  const validReply = txt => (zhToEn ? /[a-zA-Z]{2,}/u.test(txt) : /[\p{Script=Han}]/u.test(txt));

  // 1. 优先 MyMemory 免费免 Key 公开接口（仅在显式授权后触发）
  if (signal?.aborted) throw createTranslateAbortError();
  try {
    const res = await requestUrl({
      url: `https://api.mymemory.translated.net/get?q=${encodeURIComponent(source)}&langpair=${myMemoryPair}`,
      method: 'GET',
      throw: false,
    });
    if (signal?.aborted) throw createTranslateAbortError();
    if (res?.status === 200) {
      const data = res.json || (res.text ? JSON.parse(res.text) : null);
      const text = clean(String(data?.responseData?.translatedText || ''), 800).trim();
      if (text && validReply(text) && !/MYMEMORY WARNING/iu.test(text)) {
        return {
          ...entryFields({ term: source, translation: text, context }),
          fallbackProvider: 'mymemory',
          fallbackTruncated,
          fallbackLength: source.length,
        };
      }
    }
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw createTranslateAbortError();
    ciyuDiagLog('model:freeTranslateMyMemory', err);
  }

  // 2. 备用公开翻译接口（仅在显式授权且未取消时触发）
  if (signal?.aborted) throw createTranslateAbortError();
  try {
    const res = await requestUrl({
      url: `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(source)}`,
      method: 'GET',
      throw: false,
    });
    if (signal?.aborted) throw createTranslateAbortError();
    if (res?.status === 200) {
      const data = res.json || (res.text ? JSON.parse(res.text) : null);
      const joined = Array.isArray(data?.[0])
        ? data[0].map(seg => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('').trim()
        : '';
      if (joined && validReply(joined)) {
        return {
          ...entryFields({ term: source, translation: joined, context }),
          fallbackProvider: 'google',
          fallbackTruncated,
          fallbackLength: source.length,
        };
      }
    }
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw createTranslateAbortError();
    ciyuDiagLog('model:freeTranslateGoogle', err);
  }

  throw new Error('公共在线翻译兜底暂不可用，请检查网络或配置云端 API / Ollama。');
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

/**
 * 方案 4b：OpenAI 兼容云端 SSE 流式读取器（带 50ms 节流，避免高频 DOM 抖动）
 * @param {any} route
 * @param {string} path
 * @param {any} payload
 * @param {{ signal?: AbortSignal, onDelta?: (partial: string) => void }} [options]
 */
async function streamOpenAiChatViaFetch(route, path, payload, { signal, onDelta } = {}) {
  const url = `${resolveServiceBaseUrl(route)}${path}`;
  const headers = { 'Content-Type': 'application/json' };
  const apiKey = clean(route?.apiKey || '', 300);
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    throw new Error(`云端流式请求失败（HTTP ${res.status}）`);
  }
  const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    const json = await res.json();
    return String(json?.choices?.[0]?.message?.content || '');
  }
  const reader = res.body?.getReader?.();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';
  let lastEmitAt = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/u);
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(dataStr);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) {
          accumulated += delta;
          const now = Date.now();
          if (typeof onDelta === 'function' && now - lastEmitAt >= 50) {
            lastEmitAt = now;
            onDelta(accumulated);
          }
        }
      } catch {
        // 忽略非 JSON SSE 注释帧
      }
    }
  }
  if (accumulated && typeof onDelta === 'function') {
    onDelta(accumulated);
  }
  return accumulated;
}

/**
 * 方案 4d：AI 长难句结构拆解（提取主干、从句角色、2-5 个高价值核心生词、语法点睛）
 */
async function analyzeSentenceBreakdownWithModel(settings, sentence, signal) {
  const cleanSent = clean(sentence, 1000);
  if (!cleanSent) throw new Error('待拆解句子为空。');
  const format = {
    type: 'object',
    required: ['trunkEn', 'trunkZh', 'clauses', 'keyWords', 'grammarTip'],
    additionalProperties: false,
    properties: {
      trunkEn: { type: 'string' },
      trunkZh: { type: 'string' },
      clauses: {
        type: 'array',
        items: {
          type: 'object',
          required: ['role', 'text', 'note'],
          additionalProperties: false,
          properties: {
            role: { type: 'string' },
            text: { type: 'string' },
            note: { type: 'string' },
          },
        },
      },
      keyWords: {
        type: 'array',
        items: {
          type: 'object',
          required: ['word', 'meaningZh'],
          additionalProperties: false,
          properties: {
            word: { type: 'string' },
            meaningZh: { type: 'string' },
          },
        },
      },
      grammarTip: { type: 'string' },
    },
  };
  const instruction =
    '你是顶级英语长难句与四六级/考研精读名师。把用户给定的英文长难句拆解为直观易懂的 JSON：' +
    '1) trunkEn: 去掉修饰语后的极简主谓宾英文主干；' +
    '2) trunkZh: 对应主干的一句话大意中文；' +
    '3) clauses: 2-5 个意群数组，每项含 role（如“主句主干”“定语从句”“让步状语从句”“分词后置定语”）、text（原句片段）、note（极简 15 字内中文作用说明）；' +
    '4) keyWords: 2-5 个最值得背诵的高价值生词或短语（word + 本句精炼 meaningZh）；' +
    '5) grammarTip: 1 句直击要害的阅读顺译技巧。只输出合法 JSON。';
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: cleanSent },
  ];
  const timeout = createTimeoutSignal(25_000);
  const combinedSignal = combineAbortSignals(signal, timeout);
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';

  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.15, max_tokens: 720,
      response_format: { type: 'json_object' },
    }, { signal: combinedSignal })
    : usingCompatible
      ? await serviceRequest(route, '/v1/chat/completions', {
        model: route.model, messages, stream: false, temperature: 0.15, max_tokens: 720,
        response_format: { type: 'json_object' },
      }, { signal: combinedSignal })
      : await serviceRequest(route, '/api/chat', {
        model: route.model, messages, stream: false, format,
        options: { temperature: 0.15, num_predict: 720 },
      }, { signal: combinedSignal });

  const rawText = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  const parsed = extractJsonObject(rawText);
  if (!parsed || !parsed.trunkEn) {
    throw new Error('模型未返回有效的句子拆解结果。');
  }
  return {
    status: 'ready',
    source: 'ai',
    trunkEn: clean(parsed.trunkEn, 300),
    trunkZh: clean(parsed.trunkZh || '', 240),
    clauses: (Array.isArray(parsed.clauses) ? parsed.clauses : [])
      .map(c => ({ role: clean(c?.role || '意群', 28), text: clean(c?.text || '', 260), note: clean(c?.note || '', 80) }))
      .filter(c => c.text)
      .slice(0, 6),
    keyWords: (Array.isArray(parsed.keyWords) ? parsed.keyWords : [])
      .map(k => ({ word: clean(k?.word || '', 60), meaningZh: clean(k?.meaningZh || '', 60) }))
      .filter(k => k.word && k.meaningZh)
      .slice(0, 6),
    grammarTip: clean(parsed.grammarTip || '', 200),
  };
}

/**
 * 方案 8：写作 & 翻译 AI 考官精批（四六级 15 分制打分 + 逐句硬伤标注 + 高分升级句 + 可一键收词地道表达）
 */
async function gradeExamWritingWithModel(settings, { kind = 'writing', draftText = '', promptText = '', referenceText = '' } = {}, signal) {
  const cleanDraft = clean(draftText, 4000);
  if (!cleanDraft) throw new Error('请先输入作答内容。');
  const wordCount = (cleanDraft.match(/[A-Za-z0-9'-]+/gu) || []).length;
  const instruction =
    `你是中国大学英语四六级（CET-4/CET-6）资深阅卷组长，正在批改考生的${kind === 'writing' ? '作文（Part I Writing）' : '段落翻译（Part IV Translation）'}。` +
    '请严格按四六级 15 分制（2/5/8/11/14 档）给出客观、温和、极有针对性的 JSON 批改结果：' +
    '1) score: 数字（0-15，支持 0.5 分）；' +
    '2) bandLabel: 如“高分档（12–14 分）”“稳过档（9–11 分）”“待强化档（6–8 分）”；' +
    '3) summary: 2 句总评（肯定优点 + 点出最影响提分的 1 个核心问题）；' +
    '4) issues: 1-4 条语法/拼写/中式英语硬伤数组，每项含 { original, fix, reason }；' +
    '5) upgrades: 1-3 条“原句 → 高分升级句”对照，每项含 { original, upgraded, note }；' +
    '6) expressions: 3-5 个本题最值得背诵的高分地道表达，每项含 { phrase, meaningZh }。只返回合法 JSON。';
  const userPayload = {
    kind,
    prompt: clean(promptText, 1200),
    studentDraft: cleanDraft,
    referenceSample: clean(referenceText, 1200),
  };
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify(userPayload) },
  ];
  const timeout = createTimeoutSignal(35_000);
  const combinedSignal = combineAbortSignals(signal, timeout);
  const cloudRoute = resolveCloudRoute(settings);
  const route = cloudRoute || settings.inference;
  const usingCloud = Boolean(cloudRoute);
  const usingCompatible = usingCloud || route?.provider === 'openai';

  const reply = usingCloud
    ? await serviceRequest(route, resolveOpenAiChatPath(route.baseUrl), {
      model: route.model, messages, stream: false, temperature: 0.2, max_tokens: 1100,
      response_format: { type: 'json_object' },
    }, { signal: combinedSignal })
    : usingCompatible
      ? await serviceRequest(route, '/v1/chat/completions', {
        model: route.model, messages, stream: false, temperature: 0.2, max_tokens: 1100,
        response_format: { type: 'json_object' },
      }, { signal: combinedSignal })
      : await serviceRequest(route, '/api/chat', {
        model: route.model, messages, stream: false,
        options: { temperature: 0.2, num_predict: 1100 },
      }, { signal: combinedSignal });

  const rawText = usingCompatible ? reply?.choices?.[0]?.message?.content : reply?.message?.content;
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed.score !== 'number') {
    throw new Error('考官模型未返回有效评分结构。');
  }
  const score = Math.max(0, Math.min(15, Math.round(parsed.score * 2) / 2));
  return {
    status: 'ready',
    kind,
    source: 'ai',
    score,
    maxScore: 15,
    bandLabel: clean(parsed.bandLabel || (score >= 12 ? '高分档（12–15 分）' : score >= 9 ? '稳过档（9–11 分）' : '待强化档'), 32),
    summary: clean(parsed.summary || '', 300),
    issues: (Array.isArray(parsed.issues) ? parsed.issues : [])
      .map(x => ({ original: clean(x?.original || '', 180), fix: clean(x?.fix || '', 180), reason: clean(x?.reason || '', 120) }))
      .filter(x => x.original && x.fix)
      .slice(0, 5),
    upgrades: (Array.isArray(parsed.upgrades) ? parsed.upgrades : [])
      .map(x => ({ original: clean(x?.original || '', 220), upgraded: clean(x?.upgraded || '', 260), note: clean(x?.note || '', 100) || undefined }))
      .filter(x => x.upgraded)
      .slice(0, 4),
    expressions: (Array.isArray(parsed.expressions) ? parsed.expressions : [])
      .map(x => ({ phrase: clean(x?.phrase || '', 80), meaningZh: clean(x?.meaningZh || '', 60) }))
      .filter(x => x.phrase && x.meaningZh)
      .slice(0, 6),
    wordCount,
  };
}
