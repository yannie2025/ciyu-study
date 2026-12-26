'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const vm = require('node:vm');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function loadBuiltRuntime({ requestUrl, cryptoOverride } = {}) {
  const code = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const notices = [];
  const obsidian = {
    Plugin: class { constructor() { this.app = {}; this.manifest = { id: 'ciyu-study', version: '2.9.1' }; } },
    ItemView: class { constructor(leaf) { this.leaf = leaf; } },
    Modal: class {},
    PluginSettingTab: class {},
    FuzzySuggestModal: class {},
    MarkdownView: class {},
    TFile: class {},
    TFolder: class {},
    Notice: class { constructor(m) { notices.push(String(m)); } },
    Platform: { isMobile: false, isIosApp: false, isDesktop: true },
    normalizePath: p => String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, ''),
    requestUrl: requestUrl || (async () => { throw new Error('unexpected network'); }),
    loadPdfJs: async () => null,
    addIcon: () => {},
  };
  const exportsObj = {};
  const moduleObj = { exports: exportsObj };
  const sandbox = {
    module: moduleObj,
    exports: exportsObj,
    require: id => (id === 'obsidian' ? obsidian : require(id)),
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder,
    Uint8Array, ArrayBuffer, DataView, Blob, Response,
    DecompressionStream: globalThis.DecompressionStream,
    CompressionStream: globalThis.CompressionStream,
    crypto: cryptoOverride === undefined ? globalThis.crypto : cryptoOverride,
    structuredClone,
  };
  const instrumented = code + '\n;globalThis.__HARDEN__ = { ModelSettings, StudyView, CiyuPlugin, parseStylePairToken, sha256Utf8Hex, CIYU_STYLE_PAIR_TOKEN, scheduleReview };';
  vm.runInNewContext(instrumented, sandbox, { filename: 'main.js' });
  return { E: sandbox.__HARDEN__, notices, code };
}

const REAL_ASSETS = {
  'dictionaries/countability-rules.json': fs.readFileSync(path.join(PROJECT_ROOT, 'dictionaries/countability-rules.json'), 'utf8'),
  'dictionaries/roots-core.json': fs.readFileSync(path.join(PROJECT_ROOT, 'dictionaries/roots-core.json'), 'utf8'),
  'transcripts/cet-timings.json': fs.readFileSync(path.join(PROJECT_ROOT, 'transcripts/cet-timings.json'), 'utf8'),
  'transcripts/cet-overrides.json': fs.readFileSync(path.join(PROJECT_ROOT, 'transcripts/cet-overrides.json'), 'utf8'),
};
const REAL_GZ = Object.fromEntries(
  Object.entries(REAL_ASSETS).map(([k, v]) => [k, zlib.gzipSync(Buffer.from(v, 'utf8'))])
);

function makeUpdaterEnv(opts = {}) {
  const newCss = opts.newCss ?? '/* v2.9.2 css */ .ciyu-ui{color:#111}';
  const cssHash = sha256(Buffer.from(newCss, 'utf8'));
  const tokenInJs = opts.stylePairToken !== undefined ? opts.stylePairToken : `ciyu-style-v1:${cssHash}`;
  const newMain = opts.newMain ?? (`// v2.9.2 main ${tokenInJs}\n` + 'a'.repeat(1500));
  const newManifest = JSON.stringify({ id: 'ciyu-study', version: '2.9.2', minAppVersion: '1.7.0', isDesktopOnly: false });
  const newChangelog = '## v2.9.2\n- hardened\n';

  const disk = new Map(opts.initialDisk || [
    ['.obsidian/plugins/ciyu-study/manifest.json', JSON.stringify({ id: 'ciyu-study', version: '2.9.1' })],
    ['.obsidian/plugins/ciyu-study/main.js', '// old v2.9.1 main'],
    ['.obsidian/plugins/ciyu-study/styles.css', '/* old v2.9.1 css */'],
    ['.obsidian/plugins/ciyu-study/data.json', '{"version":1,"cards":[{"id":"keep"}]}'],
  ]);
  const initialHashes = new Map();
  for (const [k, v] of disk.entries()) initialHashes.set(k, sha256(Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8')));

  const ops = { writes: [], removes: [] };
  const rt = loadBuiltRuntime({
    cryptoOverride: opts.cryptoOverride,
    requestUrl: async (req) => {
      if (opts.delayFetchMs) await new Promise(r => setTimeout(r, opts.delayFetchMs));
      const url = typeof req === 'string' ? req : String(req?.url || '');
      if (url.endsWith('/manifest.json')) return { status: 200, text: newManifest };
      if (url.endsWith('/main.js')) return { status: 200, text: newMain };
      if (url.endsWith('/styles.css')) return { status: 200, text: newCss };
      if (url.endsWith('/CHANGELOG.md')) return { status: 200, text: newChangelog };
      for (const [rel, body] of Object.entries(REAL_ASSETS)) {
        const base = rel.split('/').pop();
        if (url.endsWith('/' + base + '.gz')) {
          if (opts.corruptGz === rel) {
            const bad = Buffer.from('not-gzip');
            return { status: 200, arrayBuffer: bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength) };
          }
          const b = REAL_GZ[rel];
          return { status: 200, arrayBuffer: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
        }
        if (url.endsWith('/' + rel) || url.endsWith('/' + base)) {
          if (opts.missingTable === rel) return { status: 404, text: 'missing' };
          if (opts.corruptJson === rel) return { status: 200, text: '{"corrupt":true}' };
          return { status: 200, text: body };
        }
      }
      return { status: 404, text: '404 ' + url };
    },
  });

  const adapter = {
    exists: async p => {
      if (opts.failExistsAt && p.endsWith(opts.failExistsAt)) throw new Error('EIO exists ' + p);
      return disk.has(p);
    },
    read: async p => {
      if (opts.failReadAt && p.endsWith(opts.failReadAt)) throw new Error('EIO read ' + p);
      const v = disk.get(p);
      if (typeof v !== 'string') throw new Error('ENOENT text ' + p);
      return v;
    },
    readBinary: async p => {
      if (opts.failReadBinaryAt && p.endsWith(opts.failReadBinaryAt)) throw new Error('EIO readBinary ' + p);
      const v = disk.get(p);
      if (!v) throw new Error('ENOENT bin ' + p);
      const b = Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8');
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    },
    write: async (p, content) => {
      if (opts.failRollbackWriteAt && ops.writes.some(w => w === opts.failWriteAt || w.endsWith(opts.failWriteAt || '__none__')) && p.endsWith(opts.failRollbackWriteAt)) {
        throw new Error('EIO rollback write ' + p);
      }
      ops.writes.push(p);
      if (opts.failWriteAt && p.endsWith(opts.failWriteAt)) throw new Error('ENOSPC write ' + p);
      disk.set(p, String(content));
    },
    writeBinary: async (p, ab) => {
      ops.writes.push(p);
      if (opts.failWriteAt && p.endsWith(opts.failWriteAt)) throw new Error('ENOSPC writeBinary ' + p);
      disk.set(p, Buffer.from(new Uint8Array(ab)));
    },
    remove: async p => {
      ops.removes.push(p);
      if (opts.failRemoveAt && p.endsWith(opts.failRemoveAt)) throw new Error('EPERM remove ' + p);
      disk.delete(p);
    },
    mkdir: async () => {},
  };
  if (opts.omitWriteBinary) delete adapter.writeBinary;
  if (opts.omitReadBinary) delete adapter.readBinary;
  if (opts.omitRead) delete adapter.read;
  if (opts.omitExists) delete adapter.exists;
  if (opts.omitRemove) delete adapter.remove;

  const plugin = {
    manifest: { id: 'ciyu-study', version: '2.9.1', dir: '.obsidian/plugins/ciyu-study' },
    settings: { githubRepo: 'yannie2025/ciyu-study' },
    app: { vault: { configDir: '.obsidian', adapter } },
    lifecycle: new AbortController(),
    refresh() {},
  };
  const ms = new rt.E.ModelSettings(plugin);
  const gzAssets = opts.useGzAssets !== false ? [
    { name: 'countability-rules.json.gz', url: 'https://example.test/countability-rules.json.gz' },
    { name: 'roots-core.json.gz', url: 'https://example.test/roots-core.json.gz' },
    { name: 'cet-timings.json.gz', url: 'https://example.test/cet-timings.json.gz' },
    { name: 'cet-overrides.json.gz', url: 'https://example.test/cet-overrides.json.gz' },
  ] : [];
  ms.updateState = {
    status: 'available',
    latestVersion: '2.9.2',
    latestTag: 'v2.9.2',
    assets: [
      { name: 'manifest.json', url: 'https://example.test/manifest.json' },
      { name: 'main.js', url: 'https://example.test/main.js' },
      { name: 'styles.css', url: 'https://example.test/styles.css' },
      { name: 'CHANGELOG.md', url: 'https://example.test/CHANGELOG.md' },
      ...gzAssets,
    ],
  };

  function assertDiskRestored() {
    assert.equal(disk.size, initialHashes.size, 'Disk file count must match initial state');
    for (const [k, h] of initialHashes.entries()) {
      assert.ok(disk.has(k), 'Missing restored file: ' + k);
      const v = disk.get(k);
      assert.equal(sha256(Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8')), h, 'SHA-256 mismatch for ' + k);
    }
  }

  return { ms, disk, ops, rt, assertDiskRestored };
}

test('NEW-291-01: strict updater snapshots abort with 0 writes/0 deletes on snapshot failure, preserve files on rollback, surface rollback errors, and guard reentrancy', async () => {
  // 1) exists() throws -> 0 writes, 0 removes
  {
    const env = makeUpdaterEnv({ failExistsAt: 'styles.css' });
    await assert.rejects(() => env.ms.installLatestUpdate(), /EIO exists/);
    assert.equal(env.ops.writes.length, 0);
    assert.equal(env.ops.removes.length, 0);
    env.assertDiskRestored();
  }
  // 2) text snapshot read() fails -> 0 writes, 0 removes, styles.css NEVER deleted!
  {
    const env = makeUpdaterEnv({ failReadAt: 'styles.css' });
    await assert.rejects(() => env.ms.installLatestUpdate(), /EIO read/);
    assert.equal(env.ops.writes.length, 0);
    assert.equal(env.ops.removes.length, 0);
    env.assertDiskRestored();
  }
  // 3) binary snapshot readBinary() fails -> 0 writes, 0 removes
  {
    const env = makeUpdaterEnv({
      initialDisk: [
        ['.obsidian/plugins/ciyu-study/manifest.json', JSON.stringify({ id: 'ciyu-study', version: '2.9.1' })],
        ['.obsidian/plugins/ciyu-study/main.js', '// old'],
        ['.obsidian/plugins/ciyu-study/styles.css', '/* old */'],
        ['.obsidian/plugins/ciyu-study/dictionaries/roots-core.json.gz', REAL_GZ['dictionaries/roots-core.json']],
      ],
      failReadBinaryAt: 'roots-core.json.gz',
    });
    await assert.rejects(() => env.ms.installLatestUpdate(), /EIO readBinary/);
    assert.equal(env.ops.writes.length, 0);
    assert.equal(env.ops.removes.length, 0);
    env.assertDiskRestored();
  }
  // 4) missing read or exists capability -> 0 writes, 0 removes
  for (const flag of [{ omitRead: true }, { omitExists: true }]) {
    const env = makeUpdaterEnv(flag);
    await assert.rejects(() => env.ms.installLatestUpdate(), /快照校验能力/);
    assert.equal(env.ops.writes.length, 0);
    assert.equal(env.ops.removes.length, 0);
    env.assertDiskRestored();
  }
  // 5) 1st write fails, Nth write fails, CSS ok + JS fails, JS ok + manifest fails -> exact SHA-256 restore
  for (const target of ['countability-rules.json.gz', 'cet-timings.json.gz', 'main.js', 'manifest.json']) {
    const env = makeUpdaterEnv({ failWriteAt: target });
    await assert.rejects(() => env.ms.installLatestUpdate());
    env.assertDiskRestored();
  }
  // 6) stale gz remove fails -> full rollback restores all previous writes & keeps stale gz intact
  {
    const env = makeUpdaterEnv({
      useGzAssets: false,
      initialDisk: [
        ['.obsidian/plugins/ciyu-study/manifest.json', JSON.stringify({ id: 'ciyu-study', version: '2.9.1' })],
        ['.obsidian/plugins/ciyu-study/main.js', '// old'],
        ['.obsidian/plugins/ciyu-study/styles.css', '/* old */'],
        ['.obsidian/plugins/ciyu-study/dictionaries/roots-core.json.gz', REAL_GZ['dictionaries/roots-core.json']],
      ],
      failRemoveAt: 'roots-core.json.gz',
    });
    await assert.rejects(() => env.ms.installLatestUpdate(), /EPERM remove/);
    env.assertDiskRestored();
  }
  // 7) rollback itself throws -> NOT swallowed; error exposes rollbackFailedPaths
  {
    const env = makeUpdaterEnv({ failWriteAt: 'main.js', failRollbackWriteAt: 'styles.css' });
    await assert.rejects(
      () => env.ms.installLatestUpdate(),
      err => Array.isArray(err.rollbackFailedPaths) && err.rollbackFailedPaths.some(p => p.endsWith('styles.css'))
    );
  }
  // 8) concurrent reentrancy call rejected without disrupting in-flight update
  {
    const env = makeUpdaterEnv({ delayFetchMs: 30 });
    const p1 = env.ms.installLatestUpdate();
    await assert.rejects(() => env.ms.installLatestUpdate(), /更新正在进行中/);
    await p1;
    assert.equal(env.ms.updateState.status, 'updated');
  }
});

test('NEW-291-03: text-only adapter safely writes all 4 JSON tables; stale gz without remove/binary aborts cleanly; corrupt gz/json/missing table rejected', async () => {
  // 1) Text-only adapter (no writeBinary/readBinary), no stale .gz -> writes all 4 JSON tables + manifest last
  {
    const env = makeUpdaterEnv({ omitWriteBinary: true, omitReadBinary: true, useGzAssets: true });
    await env.ms.installLatestUpdate();
    assert.equal(env.ms.updateState.status, 'updated');
    for (const rel of Object.keys(REAL_ASSETS)) {
      const full = `.obsidian/plugins/ciyu-study/${rel}`;
      assert.equal(typeof env.disk.get(full), 'string', 'Must write text table ' + rel);
    }
    assert.equal(env.ops.writes.at(-1), '.obsidian/plugins/ciyu-study/manifest.json');
  }
  // 2) Full binary adapter -> writes all 4 .gz tables + manifest last
  {
    const env = makeUpdaterEnv({ useGzAssets: true });
    await env.ms.installLatestUpdate();
    assert.equal(env.ms.updateState.status, 'updated');
    for (const rel of Object.keys(REAL_ASSETS)) {
      const full = `.obsidian/plugins/ciyu-study/${rel}.gz`;
      assert.ok(Buffer.isBuffer(env.disk.get(full)), 'Must write binary gz table ' + rel);
    }
    assert.equal(env.ops.writes.at(-1), '.obsidian/plugins/ciyu-study/manifest.json');
  }
  // 3) Stale .gz exists on disk + text-only adapter (cannot snapshot/remove stale .gz) -> abort with 0 writes!
  {
    const env = makeUpdaterEnv({
      omitWriteBinary: true,
      omitReadBinary: true,
      initialDisk: [
        ['.obsidian/plugins/ciyu-study/manifest.json', JSON.stringify({ id: 'ciyu-study', version: '2.9.1' })],
        ['.obsidian/plugins/ciyu-study/main.js', '// old'],
        ['.obsidian/plugins/ciyu-study/styles.css', '/* old */'],
        ['.obsidian/plugins/ciyu-study/dictionaries/roots-core.json.gz', REAL_GZ['dictionaries/roots-core.json']],
      ],
    });
    await assert.rejects(() => env.ms.installLatestUpdate(), /旧压缩表/);
    assert.equal(env.ops.writes.length, 0);
    env.assertDiskRestored();
  }
  // 4) Corrupt gz falls back cleanly to valid tag JSON; corrupt JSON + corrupt gz aborts with 0 writes; missing table aborts with 0 writes
  {
    const env = makeUpdaterEnv({ corruptGz: 'dictionaries/roots-core.json', corruptJson: 'dictionaries/roots-core.json' });
    await assert.rejects(() => env.ms.installLatestUpdate(), /roots-core\.json/);
    assert.equal(env.ops.writes.length, 0);
    env.assertDiskRestored();
  }
  {
    const env = makeUpdaterEnv({ useGzAssets: false, missingTable: 'transcripts/cet-overrides.json' });
    await assert.rejects(() => env.ms.installLatestUpdate(), /cet-overrides\.json/);
    assert.equal(env.ops.writes.length, 0);
    env.assertDiskRestored();
  }
});

test('NEW-291-02: ReviewView queue caches ordered IDs only and always reflects edited card fields immediately', () => {
  const { E } = loadBuiltRuntime();
  const now = Date.now();
  const c1 = {
    id: 'card-1', term: 'resilience', translation: '旧释义', pronunciation: '/old/', partOfSpeech: 'n.',
    context: 'Old context sentence.', source: 'notes/a.md', due: now - 5000, created: now - 86_400_000,
    reps: 1, lapses: 0, stability: 2.5, difficulty: 5, state: 2, reviews: [],
  };
  const c2 = {
    id: 'card-2', term: 'sustainable', translation: '可持续的', pronunciation: '/səˈsteɪ.nə.bəl/', partOfSpeech: 'adj.',
    context: 'Sustainable growth.', source: 'notes/b.md', due: now - 4000, created: now - 86_400_000,
    reps: 2, lapses: 0, stability: 4.0, difficulty: 4.5, state: 2, reviews: [],
  };
  const plugin = {
    cards: [c1, c2],
    spokenTerm: '',
    cet6Controller: null,
    reviewScheduleOptions: () => ({}),
    computeTodayHub: () => ({ streakDays: 2, ringPct: 20, dueMistakeCount: 0, resumeExam: null }),
  };
  const sv = Object.create(E.StudyView.prototype);
  sv.plugin = plugin;
  sv.ratings = [];
  sv.relearnQueue = [];
  sv.reviewMode = 'word';
  sv.revealed = true;
  sv.reviewCard = null;
  sv.effortFeedback = '';
  sv.lastReviewUndo = null;

  const p0 = sv.reviewProps(plugin.cards);
  const activeId = p0.currentCard.id;
  sv.revealed = true; // Simulate user revealing current card before editing it
  assert.ok(Array.isArray(sv._shapedDueCache.orderedIds));
  assert.equal(typeof sv._shapedDueCache.orderedIds[0], 'string');

  // Edit active card in-place with a brand new object keeping the EXACT same id & due
  const targetOrig = plugin.cards.find(c => c.id === activeId);
  const edited = {
    ...targetOrig,
    term: 'resilient',
    translation: '新释义：有韧性的',
    pronunciation: '/rɪˈzɪl.jənt/',
    context: 'Updated context sentence from another window.',
    source: 'notes/updated.md',
  };
  plugin.cards = plugin.cards.map(c => (c.id === activeId ? edited : c));
  const p1 = sv.reviewProps(plugin.cards);
  assert.equal(p1.currentCard.id, activeId);
  assert.equal(p1.currentCard.word, 'resilient');
  assert.equal(p1.currentCard.meaningZh, '新释义：有韧性的');
  assert.equal(p1.currentCard.phonetic, '/rɪˈzɪl.jənt/');
  assert.equal(p1.currentCard.sourceSentence, 'Updated context sentence from another window.');
  assert.equal(p1.currentCard.sourceNotePath, 'notes/updated.md');
  assert.equal(p1.revealed, true, 'Editing active card with same id & due preserves revealed state');

  // Delete active card -> seamlessly advances to remaining card without returning stale deleted card
  plugin.cards = plugin.cards.filter(c => c.id !== activeId);
  const p2 = sv.reviewProps(plugin.cards);
  assert.notEqual(p2.currentCard.id, activeId);
  assert.equal(p2.revealed, false, 'Switching to next card resets revealed state');
});

test('Stage 1B (Solution B): build/startup/updater JS+CSS style pair token protects against mismatched CSS cleanly', async () => {
  const { E, code } = loadBuiltRuntime();
  const distCss = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const expectedDigest = sha256(Buffer.from(distCss, 'utf8'));

  // 1) Built main.js carries exact single token matching styles.css SHA-256
  const allMarkers = code.match(/ciyu-style-v1:/g) || [];
  const validMarkers = code.match(/ciyu-style-v1:[0-9a-f]{64}/g) || [];
  assert.equal(allMarkers.length, 1);
  assert.equal(validMarkers.length, 1);
  assert.equal(validMarkers[0], 'ciyu-style-v1:' + expectedDigest);

  // 2) parseStylePairToken handles valid / legacy / duplicate / malformed
  const parsedValid = E.parseStylePairToken('abc ciyu-style-v1:' + expectedDigest + ' def');
  assert.equal(parsedValid.status, 'valid');
  assert.equal(parsedValid.digest, expectedDigest);
  const parsedLegacy = E.parseStylePairToken('legacy bundle without marker');
  assert.equal(parsedLegacy.status, 'legacy');
  assert.equal(parsedLegacy.digest, null);
  assert.equal(E.parseStylePairToken('ciyu-style-v1:' + expectedDigest + ' ciyu-style-v1:' + expectedDigest).status, 'invalid');
  assert.equal(E.parseStylePairToken('ciyu-style-v1:not-a-valid-hex').status, 'invalid');

  // 3) Startup verifyStylePair: matched, 1-byte CSS mismatch (single notice), unavailable (no Web Crypto), unload cancels late notice, hot reload force re-checks
  const makePlugin = (cssOnDisk, { delayMs = 0, cryptoOverride, readThrows = false } = {}) => {
    const rt = loadBuiltRuntime({ cryptoOverride });
    const p = new rt.E.CiyuPlugin();
    p.lifecycle = new AbortController();
    p.manifest = { id: 'ciyu-study', version: '2.9.1', dir: '.obsidian/plugins/ciyu-study' };
    let cssValue = cssOnDisk;
    p.app = {
      vault: {
        configDir: '.obsidian',
        adapter: {
          read: async () => {
            if (delayMs) await new Promise(r => setTimeout(r, delayMs));
            if (readThrows) throw new Error('ENOENT');
            return cssValue;
          },
        },
      },
    };
    return { p, notices: rt.notices, setCss: v => { cssValue = v; } };
  };

  {
    const { p, notices } = makePlugin(distCss);
    const res = await p.verifyStylePair();
    assert.equal(res.status, 'matched');
    assert.equal(notices.length, 0);
  }
  {
    const { p, notices, setCss } = makePlugin(distCss + ' ');
    const r1 = await p.verifyStylePair();
    const r2 = await p.verifyStylePair();
    assert.equal(r1.status, 'mismatch');
    assert.equal(r2.status, 'mismatch');
    assert.equal(notices.length, 1, 'Mismatch must notify at most once per lifecycle');
    // Hot reload force re-check after CSS repaired
    setCss(distCss);
    const r3 = await p.verifyStylePair({ force: true });
    assert.equal(r3.status, 'matched');
  }
  {
    const { p, notices } = makePlugin(distCss, { cryptoOverride: null });
    const res = await p.verifyStylePair();
    assert.equal(res.status, 'unavailable');
    assert.equal(notices.length, 0);
  }
  {
    const { p, notices } = makePlugin(distCss, { readThrows: true });
    const res = await p.verifyStylePair();
    assert.equal(res.status, 'unavailable');
    assert.equal(notices.length, 0);
  }
  {
    // Destroy/abort during delayed read -> zero late Notice!
    const { p, notices } = makePlugin(distCss + 'X', { delayMs: 40 });
    const pending = p.verifyStylePair();
    p.lifecycle.abort();
    const res = await pending;
    assert.equal(res.status, 'unavailable');
    assert.equal(notices.length, 0, 'Aborted plugin must never emit a late Notice');
  }

  // 4) Updater pairing verification: mismatch / 1-byte diff / duplicate / malformed abort BEFORE disk write; legacy release passes
  {
    const env = makeUpdaterEnv({ newCss: '.ciyu-ui{color:#111}', stylePairToken: 'ciyu-style-v1:' + '0'.repeat(64) });
    await assert.rejects(() => env.ms.installLatestUpdate(), /配对摘要不一致/);
    assert.equal(env.ops.writes.length, 0);
    env.assertDiskRestored();
  }
  {
    const env = makeUpdaterEnv({ stylePairToken: 'ciyu-style-v1:' + 'a'.repeat(64) + ' ciyu-style-v1:' + 'b'.repeat(64) });
    await assert.rejects(() => env.ms.installLatestUpdate(), /duplicate/);
    assert.equal(env.ops.writes.length, 0);
  }
  {
    const env = makeUpdaterEnv({ stylePairToken: 'ciyu-style-v1:broken' });
    await assert.rejects(() => env.ms.installLatestUpdate(), /malformed/);
    assert.equal(env.ops.writes.length, 0);
  }
  {
    // Legacy release without ciyu-style-v1 marker stays compatible
    const env = makeUpdaterEnv({ stylePairToken: '' });
    await env.ms.installLatestUpdate();
    assert.equal(env.ms.updateState.status, 'updated');
  }
});
