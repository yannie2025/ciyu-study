'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { findChrome } = require('../chrome-probe.cjs');
const { extractPublishedUi } = require('../visual/fixture-loader.cjs');
const { PROJECT_ROOT, getEnvInfo, makeVocabItems } = require('./fixtures.cjs');

/**
 * 5,000-item realistic VocabularyView scrolling, batch append, search/sort, and cleanup benchmark
 * executed inside real Chromium via CDP.
 */
async function runScrollingPerf(options = {}) {
  const chromeBin = findChrome({ requireBrowser: true });
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ciyu-perf-scroll-'));
  const mainJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const css = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css'), 'utf8');
  const uiJs = extractPublishedUi(mainJs);
  const items = makeVocabItems(5000);

  let child, session, seq = 0;
  const pending = new Map();
  let disconnected;
  const rejectAll = e => { disconnected = e; for (const j of pending.values()) j.reject(e); pending.clear(); };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    if (disconnected) return reject(disconnected);
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout ' + method)); }, 60000);
    pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId: session }) + '\0');
  });
  const evalAsync = async expr => {
    const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };

  try {
    child = spawn(chromeBin, [
      '--headless=new', '--disable-gpu', '--force-color-profile=srgb',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--use-mock-keychain', '--password-store=basic', '--disable-features=MacKeychainMigration',
      '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--user-data-dir=' + profileDir,
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const closed = new Promise(res => child.once('close', code => { rejectAll(Error('Chrome closed ' + code)); res(); }));
    child.on('error', rejectAll);
    let buf = '';
    child.stdio[4].setEncoding('utf8');
    child.stdio[4].on('data', c => {
      buf += c;
      let idx;
      while ((idx = buf.indexOf('\0')) >= 0) {
        const pkt = JSON.parse(buf.slice(0, idx));
        buf = buf.slice(idx + 1);
        const j = pending.get(pkt.id);
        if (j) { pending.delete(pkt.id); if (pkt.error) j.reject(Error(JSON.stringify(pkt.error))); else j.resolve(pkt.result); }
      }
    });

    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    session = (await call('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    await call('Runtime.enable');
    await call('Emulation.setDeviceMetricsOverride', { width: 420, height: 820, deviceScaleFactor: 1, mobile: false });
    const ua = await evalAsync('navigator.userAgent');

    await evalAsync(`
      document.head.appendChild(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(css)} }));
      ${uiJs}
      void 0;
    `);

    const probe = async (itemsData) => {
      const delay = ms => new Promise(r => setTimeout(r, ms));
      const longTasks = [];
      const po = new PerformanceObserver(list => {
        for (const e of list.getEntries()) longTasks.push(e.duration);
      });
      try { po.observe({ entryTypes: ['longtask'] }); } catch {}

      const OrigIO = window.IntersectionObserver;
      const liveIO = new Set();
      let madeIO = 0;
      window.IntersectionObserver = class extends OrigIO {
        constructor(cb, opts) { super(cb, opts); madeIO++; }
        observe(el) { super.observe(el); liveIO.add(this); }
        disconnect() { liveIO.delete(this); super.disconnect(); }
      };

      const host = document.createElement('div');
      host.className = 'ciyu-ui cyu ciyu-sidebar';
      host.style.cssText = 'position:fixed;inset:0;width:360px;height:780px;overflow-y:auto;';
      document.body.appendChild(host);

      let query = '';
      const tMount0 = performance.now();
      const handle = CiyuUI.createVocabularyView(
        { items: itemsData, dueTodayCount: itemsData.filter(i => i.dueToday).length, searchQuery: query },
        {
          onSearchChange: q => { query = q; handle.update({ items: itemsData, dueTodayCount: itemsData.filter(i => i.dueToday).length, searchQuery: query }); },
          onPlayAudioClip: () => {},
          onSpeak: () => {},
          onDeleteItemsBatch: () => {},
          onPromoteItemsDue: () => {},
        }
      );
      host.appendChild(handle.element);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const firstPaintMs = +(performance.now() - tMount0).toFixed(2);
      const initialCount = host.querySelectorAll('.ciyu-vocab-item').length;

      // Append batches via real "加载更多" / scroll triggers (3 batches -> check 40 -> 80 -> 120 -> 160)
      const batchTimes = [];
      const batchDeltas = [];
      for (let b = 0; b < 3; b++) {
        const prevCount = host.querySelectorAll('.ciyu-vocab-item').length;
        const btn = host.querySelector('.ciyu-vocab-load-more button');
        if (!btn) break;
        const tb0 = performance.now();
        btn.click();
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        batchTimes.push(+(performance.now() - tb0).toFixed(2));
        const nextCount = host.querySelectorAll('.ciyu-vocab-item').length;
        batchDeltas.push(nextCount - prevCount);
      }

      // Check zero duplicates in rendered rows
      const renderedIds = [...host.querySelectorAll('.ciyu-vocab-item')].map(el => el.dataset.vocabId);
      const duplicateCount = renderedIds.length - new Set(renderedIds).size;

      // 3 rounds of continuous scroll bottom <-> top measuring frame intervals
      const frameIntervals = [];
      for (let round = 0; round < 3; round++) {
        const maxScroll = Math.max(0, host.scrollHeight - host.clientHeight);
        for (const frac of [0.25, 0.5, 0.75, 1, 0.5, 0]) {
          const tf0 = performance.now();
          host.scrollTop = Math.round(maxScroll * frac);
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          frameIntervals.push(+(performance.now() - tf0).toFixed(2));
        }
      }

      // Search filter + sort switch + batch selection toggle at top
      const tSearch0 = performance.now();
      handle.update({ items: itemsData, dueTodayCount: itemsData.filter(i => i.dueToday).length, searchQuery: 'pneumono' });
      await new Promise(r => requestAnimationFrame(r));
      const searchMs = +(performance.now() - tSearch0).toFixed(2);
      const searchMatchCount = host.querySelectorAll('.ciyu-vocab-item').length;

      // Reset search, toggle batch mode & select first item
      handle.update({ items: itemsData, dueTodayCount: itemsData.filter(i => i.dueToday).length, searchQuery: '' });
      await new Promise(r => requestAnimationFrame(r));
      const tResp0 = performance.now();
      const batchBtn = [...host.querySelectorAll('.ciyu-vocab-filter-right .ciyu-mini-btn')].find(b => b.textContent?.includes('多选'));
      batchBtn?.click();
      await new Promise(r => requestAnimationFrame(r));
      const topActionMs = +(performance.now() - tResp0).toFixed(2);
      const batchVisible = host.querySelectorAll('.ciyu-batch-check').length > 0;

      const nodeCountBeforeDestroy = host.querySelectorAll('*').length;
      handle.destroy();
      host.remove();
      await delay(80);
      const residualIO = liveIO.size;
      window.IntersectionObserver = OrigIO;
      po.disconnect();

      const sortedFrames = [...frameIntervals].sort((a, b) => a - b);
      const sortedLt = [...longTasks].sort((a, b) => a - b);
      return {
        totalItems: itemsData.length,
        firstPaintMs,
        initialCount,
        batchDeltas,
        batchTimes,
        duplicateCount,
        searchMs,
        searchMatchCount,
        topActionMs,
        batchVisible,
        nodeCountBeforeDestroy,
        frameP50Ms: sortedFrames[Math.floor((sortedFrames.length - 1) * 0.5)] || 0,
        frameP95Ms: sortedFrames[Math.floor((sortedFrames.length - 1) * 0.95)] || 0,
        frameMaxMs: sortedFrames[sortedFrames.length - 1] || 0,
        longTaskCount: longTasks.length,
        longTaskMaxMs: sortedLt[sortedLt.length - 1] || 0,
        madeIO,
        residualIO,
      };
    };

    const data = await evalAsync(`(${probe.toString()})(${JSON.stringify(items)})`);
    const result = { env: getEnvInfo({ ua }), ...data };

    if (options.enforce !== false) {
      assert.equal(result.initialCount, 40, `Initial vocab mount must be 40 (got ${result.initialCount})`);
      assert.ok(result.batchDeltas.length > 0 && result.batchDeltas.every(d => d === 40), `Batch append must add 40/batch: ${JSON.stringify(result.batchDeltas)}`);
      assert.equal(result.duplicateCount, 0, 'Zero duplicate vocab items');
      assert.equal(result.residualIO, 0, 'Zero residual IntersectionObservers after destroy');
      assert.ok(result.searchMatchCount > 0, 'Long-word search filter must find matches');
      assert.equal(result.batchVisible, true, 'Batch controls must remain responsive after scrolling');
      assert.ok(result.batchTimes.every(ms => ms <= 50), `Batch append exceeded 50ms: ${JSON.stringify(result.batchTimes)}`);
    }
    return result;
  } finally {
    if (child?.stdio?.[3]?.writable) child.stdio[3].end(JSON.stringify({ id: ++seq, method: 'Browser.close' }) + '\0');
    await new Promise(r => setTimeout(r, 300));
    try { child?.kill('SIGKILL'); } catch {}
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (require.main === module) {
  runScrollingPerf().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e); process.exitCode = 1; });
}

module.exports = { runScrollingPerf };
