function pluginDirectory(plugin) {
  return plugin.manifest.dir || plugin.app.vault.configDir + '/plugins/' + plugin.manifest.id;
}

const CIYU_STYLE_PAIR_TOKEN = '__CIYU_STYLE_PAIR_TOKEN__';

function parseStylePairToken(source) {
  const prefix = ['ciyu', 'style', 'v1'].join('-') + ':';
  const raw = String(source || '');
  const hits = [];
  let idx = raw.indexOf(prefix);
  while (idx >= 0) {
    let end = idx + prefix.length;
    while (end < raw.length && !/[\s"'`\\;,)<>]/u.test(raw[end])) end++;
    hits.push(raw.slice(idx + prefix.length, end));
    idx = raw.indexOf(prefix, end);
  }
  if (hits.length === 0) return { status: 'legacy', digest: null };
  if (hits.length > 1) return { status: 'invalid', reason: 'duplicate', digest: null };
  const digest = hits[0];
  if (!/^[0-9a-f]{64}$/u.test(digest)) return { status: 'invalid', reason: 'malformed', digest: null };
  return { status: 'valid', digest };
}

async function sha256Utf8Hex(text) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function' || typeof TextEncoder !== 'function') {
    return null;
  }
  const encoded = new TextEncoder().encode(String(text ?? ''));
  const digestBuf = await subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(digestBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

async function verifyPluginStylePair(plugin, options = {}) {
  const force = Boolean(options?.force);
  const notify = options?.notify !== false;
  if (!force && plugin._stylePairPromise) return plugin._stylePairPromise;
  const runCheck = async () => {
    const parsed = parseStylePairToken(CIYU_STYLE_PAIR_TOKEN);
    if (parsed.status === 'legacy') return { status: 'legacy' };
    if (parsed.status === 'invalid') return { status: 'mismatch', reason: parsed.reason };
    const expected = parsed.digest;
    const adapter = plugin.app?.vault?.adapter;
    if (!adapter || typeof adapter.read !== 'function') {
      return { status: 'unavailable', reason: 'no-adapter-read', expected };
    }
    if (plugin.lifecycle?.signal?.aborted) {
      return { status: 'unavailable', reason: 'aborted', expected };
    }
    let cssText;
    try {
      const cssPath = normalizePath(`${pluginDirectory(plugin)}/styles.css`);
      cssText = await adapter.read(cssPath);
    } catch (err) {
      ciyuDiagLog('stylePair:read', err);
      return { status: 'unavailable', reason: 'read-failed', expected };
    }
    if (plugin.lifecycle?.signal?.aborted) {
      return { status: 'unavailable', reason: 'aborted', expected };
    }
    if (typeof cssText !== 'string') {
      return { status: 'unavailable', reason: 'invalid-css', expected };
    }
    const actual = await sha256Utf8Hex(cssText);
    if (plugin.lifecycle?.signal?.aborted) {
      return { status: 'unavailable', reason: 'aborted', expected };
    }
    if (!actual) {
      return { status: 'unavailable', reason: 'no-webcrypto', expected };
    }
    if (actual === expected) {
      return { status: 'matched', expected, actual };
    }
    if (notify && !plugin._stylePairWarned && !plugin.lifecycle?.signal?.aborted) {
      plugin._stylePairWarned = true;
      new Notice('检测到词屿 main.js 与 styles.css 版本未配对，建议重新覆盖安装完整插件包并重载。', 8000);
    }
    return { status: 'mismatch', expected, actual };
  };
  const promise = runCheck();
  plugin._stylePairPromise = promise;
  return promise;
}

function nativeQuery(term, provider, plugin) {
  const query = clean(term, MAX_SELECTION);
  if (!query) throw new Error('请先输入或选中要查询的词句。');
  if (!detectPlatform().isMacDesktop) throw new Error('此入口需要 macOS 桌面端。');

  const { execFile } = require('child_process');
  const encoded = encodeURIComponent(query);
  if (provider === 'youdao') {
    const helper = plugin.app.vault.adapter.getFullPath?.(pluginDirectory(plugin) + '/native/youdao-service');
    if (!helper) throw new Error('当前安装中没有可用的有道桌面接入组件。');
    return new Promise((resolve, reject) => {
      const child = execFile(helper, [], { timeout: 8000 }, error => {
        if (!error) resolve(undefined);
        else if (error.code === 3) reject(new Error('macOS 未能调用有道查词服务。可检查系统设置中的「键盘快捷键 → 服务」，或使用 Easydict、系统词典。'));
        else reject(new Error('有道桌面查询服务未响应。请打开有道翻译，或使用 Easydict、系统词典。'));
      });
      child.stdin.on('error', () => {});
      child.stdin.end(query, 'utf8');
    });
  }

  const args = provider === 'easydict'
    ? ['easydict://query?text=' + encoded]
    : ['-b', 'com.apple.Dictionary', 'dict://' + encoded];
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/open', args, { timeout: 5000 }, error => {
      if (error) {
        reject(new Error(provider === 'easydict'
          ? '没有找到 Easydict。可从右侧「设置」里的项目链接安装。'
          : '无法打开 macOS 系统词典。'));
      } else {
        resolve(undefined);
      }
    });
  });
}
