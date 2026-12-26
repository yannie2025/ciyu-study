/**
 * 四六级毫秒级句轴与听力问题时间戳按需懒加载器（方案 B1）
 * 静态数据已外置至 transcripts/cet-timings.json.gz（免冷启动同步解析 ~114 KB JS），
 * 仅在首次打开题库/听力精听时通过 Obsidian adapter + Web Streams 离线解压注入内存。
 */
/** @type {Record<string, any>} */
const CET6_SENTENCE_TIMINGS = {};
/** @type {Record<string, Record<string, [number, number]>>} */
const CET6_QUESTION_TIMINGS = {};

/** @type {Promise<boolean> | null} */
let _cetTimingsLoadPromise = null;
let _cetTimingsLoaded = false;

/**
 * @param {any} plugin
 * @returns {Promise<boolean>}
 */
function ensureCetTimingsLoaded(plugin) {
  if (_cetTimingsLoaded) return Promise.resolve(true);
  if (_cetTimingsLoadPromise) return _cetTimingsLoadPromise;
  const adapter = plugin?.app?.vault?.adapter;
  if (!adapter) return Promise.resolve(false);
  _cetTimingsLoadPromise = (async () => {
    try {
      const root = pluginDirectory(plugin);
      const gzPath = `${root}/transcripts/cet-timings.json.gz`;
      const jsonPath = `${root}/transcripts/cet-timings.json`;
      let parsed = null;
      if (typeof adapter.readBinary === 'function') {
        try {
          const bin = await adapter.readBinary(gzPath);
          if (bin && bin.byteLength > 0) {
            const text = await gunzipBytesToUtf8(bin);
            const candidate = JSON.parse(text);
            if (validateCetTimingsPayload(candidate)) {
              parsed = candidate;
            } else {
              ciyuDiagLog('timings:gzSchema', new Error('Invalid cet-timings.json.gz schema'));
            }
          }
        } catch (err) {
          ciyuDiagLog('timings:gz', err);
        }
      }
      if (!parsed && typeof adapter.read === 'function') {
        try {
          const text = await adapter.read(jsonPath);
          const candidate = JSON.parse(text);
          if (validateCetTimingsPayload(candidate)) {
            parsed = candidate;
          } else {
            ciyuDiagLog('timings:jsonSchema', new Error('Invalid cet-timings.json schema'));
          }
        } catch (err) {
          ciyuDiagLog('timings:json', err);
        }
      }
      if (parsed && validateCetTimingsPayload(parsed)) {
        Object.assign(CET6_SENTENCE_TIMINGS, parsed.sentenceTimings);
        Object.assign(CET6_QUESTION_TIMINGS, parsed.questionTimings);
        _cetTimingsLoaded = true;
        return true;
      }
    } catch (err) {
      ciyuDiagLog('timings:load', err);
    }
    _cetTimingsLoadPromise = null;
    return false;
  })();
  return _cetTimingsLoadPromise;
}
