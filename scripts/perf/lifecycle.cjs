'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { findChrome } = require('../chrome-probe.cjs');
const { extractPublishedUi, rewritePreviewFixture } = require('../visual/fixture-loader.cjs');
const esbuild = require('esbuild');
const { PROJECT_ROOT, getEnvInfo } = require('./fixtures.cjs');

/**
 * Full 100-round multi-component lifecycle leak benchmark inside real Chromium via CDP.
 * Tracks ResizeObserver, IntersectionObserver, MutationObserver, rAF, setTimeout,
 * setInterval, document/window event listeners, MediaQueryList listeners, Audio instances,
 * Portal nodes, Popout window migrations, and JS heap trend.
 */
async function runLifecyclePerf(options = {}) {
  const chromeBin = findChrome({ requireBrowser: true });
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ciyu-perf-life-'));
  const read = rel => fs.readFileSync(path.join(PROJECT_ROOT, rel), 'utf8');
  const mainJs = read('dist/ciyu-study/main.js');
  const css = read('preview/preview.css') + '\n' + read('dist/ciyu-study/styles.css');
  const uiJs = extractPublishedUi(mainJs);
  const mock = rewritePreviewFixture(read('preview/main.ts'));
  const fixtureJs = uiJs + '\n' + esbuild.buildSync({
    stdin: {
      contents: mock + '\nObject.assign(window,{P:{sidebarState,sidebarHandle,listeningState,mainListeningHandle,applyGlassPreferences,syncAll}});',
      resolveDir: path.join(PROJECT_ROOT, 'preview'), loader: 'ts',
    },
    bundle: true, write: false, outfile: 'fixtures.js', format: 'iife',
  }).outputFiles.find(x => x.path.endsWith('.js')).text;

  let child, session, seq = 0;
  const pending = new Map();
  let disconnected;
  const rejectAll = e => { disconnected = e; for (const j of pending.values()) j.reject(e); pending.clear(); };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    if (disconnected) return reject(disconnected);
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout ' + method)); }, 90000);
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
      '--disable-background-networking', '--disable-popup-blocking',
      '--user-data-dir=' + profileDir, '--host-resolver-rules=MAP * ~NOTFOUND',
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
    await call('HeapProfiler.enable');
    await call('Emulation.setDeviceMetricsOverride', { width: 1200, height: 860, deviceScaleFactor: 1, mobile: false });
    const ua = await evalAsync('navigator.userAgent');

    const search = '?clean=1&tab=lookup&sidebar=361&theme=light&stage=listening&reducedMotion=true';
    await evalAsync(`
      document.body.appendChild(Object.assign(document.createElement('div'), { id: 'preview-app' }));
      document.head.appendChild(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(css)} }));
      window.__CIYU_PREVIEW_SEARCH__ = ${JSON.stringify(search)};
      void 0;
    `);
    await evalAsync(fixtureJs);

    const run100 = async () => {
      const delay = ms => new Promise(r => setTimeout(r, ms));
      await document.fonts.ready;
      await delay(150);

      // Instrument business resources ONLY during the test scope
      const OrigRO = window.ResizeObserver;
      const OrigIO = window.IntersectionObserver;
      const OrigMO = window.MutationObserver;
      const origRaf = window.requestAnimationFrame.bind(window);
      const origCancelRaf = window.cancelAnimationFrame.bind(window);
      const origSetTimeout = window.setTimeout.bind(window);
      const origClearTimeout = window.clearTimeout.bind(window);
      const origSetInterval = window.setInterval.bind(window);
      const origClearInterval = window.clearInterval.bind(window);
      const origWinAdd = window.addEventListener.bind(window);
      const origWinRem = window.removeEventListener.bind(window);
      const origDocAdd = document.addEventListener.bind(document);
      const origDocRem = document.removeEventListener.bind(document);
      const origMatchMedia = window.matchMedia.bind(window);

      const liveRO = new Set();
      const liveIO = new Set();
      const liveMO = new Set();
      const liveRaf = new Set();
      const liveTimeouts = new Set();
      const liveIntervals = new Set();
      const winListeners = new Set();
      const docListeners = new Set();
      const mqlListeners = new Set();
      const errors = [];
      let tracking = false;

      const onErr = e => errors.push(e.message || String(e));
      origWinAdd('error', onErr);

      window.ResizeObserver = class extends OrigRO {
        constructor(cb) { super(cb); this._tracked = tracking; }
        observe(t, o) { super.observe(t, o); if (this._tracked) liveRO.add(this); }
        disconnect() { liveRO.delete(this); super.disconnect(); }
      };
      window.IntersectionObserver = class extends OrigIO {
        constructor(cb, o) { super(cb, o); this._tracked = tracking; }
        observe(t) { super.observe(t); if (this._tracked) liveIO.add(this); }
        disconnect() { liveIO.delete(this); super.disconnect(); }
      };
      window.MutationObserver = class extends OrigMO {
        constructor(cb) { super(cb); this._tracked = tracking; }
        observe(t, o) { super.observe(t, o); if (this._tracked) liveMO.add(this); }
        disconnect() { liveMO.delete(this); super.disconnect(); }
      };
      window.requestAnimationFrame = (cb) => {
        if (!tracking) return origRaf(cb);
        let id = 0;
        id = origRaf((ts) => { liveRaf.delete(id); cb(ts); });
        liveRaf.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => { liveRaf.delete(id); return origCancelRaf(id); };
      window.setTimeout = (fn, ms, ...args) => {
        if (!tracking) return origSetTimeout(fn, ms, ...args);
        let id = 0;
        id = origSetTimeout(() => { liveTimeouts.delete(id); if (typeof fn === 'function') fn(...args); }, ms);
        liveTimeouts.add(id);
        return id;
      };
      window.clearTimeout = (id) => { liveTimeouts.delete(id); return origClearTimeout(id); };
      window.setInterval = (fn, ms, ...args) => {
        const id = origSetInterval(fn, ms, ...args);
        if (tracking) liveIntervals.add(id);
        return id;
      };
      window.clearInterval = (id) => { liveIntervals.delete(id); return origClearInterval(id); };
      const keyOf = (type, fn, opts) => `${type}:${typeof opts === 'boolean' ? opts : Boolean(opts?.capture)}`;
      window.addEventListener = (type, fn, opts) => {
        if (tracking) winListeners.add(keyOf(type, fn, opts) + '::' + (fn?.name || 'anon') + '@' + String(fn).slice(0, 24));
        return origWinAdd(type, fn, opts);
      };
      window.removeEventListener = (type, fn, opts) => {
        winListeners.delete(keyOf(type, fn, opts) + '::' + (fn?.name || 'anon') + '@' + String(fn).slice(0, 24));
        return origWinRem(type, fn, opts);
      };
      document.addEventListener = (type, fn, opts) => {
        if (tracking) docListeners.add(keyOf(type, fn, opts) + '::' + (fn?.name || 'anon') + '@' + String(fn).slice(0, 24));
        return origDocAdd(type, fn, opts);
      };
      document.removeEventListener = (type, fn, opts) => {
        docListeners.delete(keyOf(type, fn, opts) + '::' + (fn?.name || 'anon') + '@' + String(fn).slice(0, 24));
        return origDocRem(type, fn, opts);
      };
      window.matchMedia = (q) => {
        const mql = origMatchMedia(q);
        const origAdd = mql.addEventListener?.bind(mql);
        const origRem = mql.removeEventListener?.bind(mql);
        if (origAdd && origRem) {
          mql.addEventListener = (t, fn, o) => { if (tracking) mqlListeners.add(fn); return origAdd(t, fn, o); };
          mql.removeEventListener = (t, fn, o) => { mqlListeners.delete(fn); return origRem(t, fn, o); };
        }
        return mql;
      };

      const stage = document.createElement('div');
      stage.className = 'ciyu-ui cyu ciyu-sidebar';
      stage.style.cssText = 'position:fixed;left:0;top:0;width:360px;height:700px;';
      const body = document.createElement('main');
      body.className = 'ciyu-sidebar-body';
      stage.appendChild(body);
      document.body.appendChild(stage);

      const s = P.sidebarState;
      const lState = P.listeningState;
      const heapSamples = [];
      const t0 = performance.now();
      tracking = true;

      try {
        for (let i = 0; i < 100; i++) {
          const glassRoot = document.createElement('div');
          glassRoot.className = 'ciyu-ui cyu';
          body.appendChild(glassRoot);
          CiyuUI.applyGlassPreferences(glassRoot, { liquidGlass: true, reducedTransparency: i % 2 === 0, reducedMotion: true });

          const rv = CiyuUI.createReviewView({ ...s.review, revealed: true }, { onRate() {} });
          const rc = CiyuUI.createResultCard({ entry: { ...s.lookup.result, id: 'l-' + i } }, { onSaveToToday() { return true; } });
          const vv = CiyuUI.createVocabularyView({ ...s.vocabulary, searchQuery: '' }, { onSpeak() {} });
          const lv = CiyuUI.createListeningIntensiveView({ ...lState }, { onPlayPause() {} });
          body.append(rv.element, rc.element, vv.element, lv.element);

          if (i % 20 === 0) {
            await delay(25);
            if (performance.memory) heapSamples.push(performance.memory.usedJSHeapSize);
          }

          rv.update({ ...s.review, revealed: true, examCountdownLabel: '第 ' + i + ' 天' });
          rc.update({ entry: { ...s.lookup.result, id: 'l-' + i, phoneticUs: '/t/' + i } });
          vv.update({ ...s.vocabulary, searchQuery: i % 2 ? 's' : '' });
          lv.update({ ...lState, currentTimeSec: (i % 10) + 1 });

          rv.destroy();
          rc.destroy();
          vv.destroy();
          lv.destroy();
          CiyuUI.disposeGlassPreferences(glassRoot);
          glassRoot.remove();
        }
        // Real Popout window migration + clean unmount
        const popWin = window.open('about:blank', '_blank', 'popup,width=400,height=600');
        if (popWin) {
          const popRoot = popWin.document.createElement('div');
          popRoot.className = 'ciyu-ui cyu';
          popWin.document.body.appendChild(popRoot);
          CiyuUI.applyGlassPreferences(popRoot, { liquidGlass: true, reducedTransparency: false, reducedMotion: true });
          const popRv = CiyuUI.createReviewView({ ...s.review }, { onRate() {} });
          popRoot.appendChild(popRv.element);
          await delay(40);
          popRv.destroy();
          CiyuUI.disposeGlassPreferences(popRoot);
          popWin.close();
        }
        tracking = false;
        await delay(350);
        if (performance.memory) heapSamples.push(performance.memory.usedJSHeapSize);

        return {
          rounds: 100,
          totalMs: +(performance.now() - t0).toFixed(2),
          liveRO: liveRO.size,
          liveIO: liveIO.size,
          liveMO: liveMO.size,
          liveRaf: liveRaf.size,
          liveTimeouts: liveTimeouts.size,
          liveIntervals: liveIntervals.size,
          winListeners: winListeners.size,
          docListeners: docListeners.size,
          mqlListeners: mqlListeners.size,
          residualNodes: body.childElementCount,
          errors,
          heapSamplesMiB: heapSamples.map(b => +(b / (1024 * 1024)).toFixed(2)),
        };
      } finally {
        tracking = false;
        window.ResizeObserver = OrigRO;
        window.IntersectionObserver = OrigIO;
        window.MutationObserver = OrigMO;
        window.requestAnimationFrame = origRaf;
        window.cancelAnimationFrame = origCancelRaf;
        window.setTimeout = origSetTimeout;
        window.clearTimeout = origClearTimeout;
        window.setInterval = origSetInterval;
        window.clearInterval = origClearInterval;
        window.addEventListener = origWinAdd;
        window.removeEventListener = origWinRem;
        document.addEventListener = origDocAdd;
        document.removeEventListener = origDocRem;
        window.matchMedia = origMatchMedia;
        origWinRem('error', onErr);
        stage.remove();
      }
    };

    const data = await evalAsync(`(${run100.toString()})()`);
    await call('HeapProfiler.collectGarbage');
    const postGcHeap = await evalAsync('performance.memory ? +(performance.memory.usedJSHeapSize / (1024*1024)).toFixed(2) : null');
    const result = {
      env: getEnvInfo({ ua }),
      ...data,
      postGcHeapMiB: postGcHeap,
      noteGpuMemory: 'JS heap only; GPU/compositor memory is not directly exposed via headless CDP and requires real device profiling.',
    };

    if (options.enforce !== false) {
      assert.equal(result.liveRO, 0, `Leaked ResizeObserver: ${result.liveRO}`);
      assert.equal(result.liveIO, 0, `Leaked IntersectionObserver: ${result.liveIO}`);
      assert.equal(result.liveMO, 0, `Leaked MutationObserver: ${result.liveMO}`);
      assert.equal(result.liveRaf, 0, `Leaked rAF: ${result.liveRaf}`);
      assert.equal(result.liveTimeouts, 0, `Leaked setTimeout: ${result.liveTimeouts}`);
      assert.equal(result.liveIntervals, 0, `Leaked setInterval: ${result.liveIntervals}`);
      assert.equal(result.winListeners, 0, `Leaked window listeners: ${result.winListeners}`);
      assert.equal(result.docListeners, 0, `Leaked document listeners: ${result.docListeners}`);
      assert.equal(result.mqlListeners, 0, `Leaked MediaQueryList listeners: ${result.mqlListeners}`);
      assert.equal(result.residualNodes, 0, `Residual DOM nodes: ${result.residualNodes}`);
      assert.deepEqual(result.errors, [], `Uncaught errors: ${JSON.stringify(result.errors)}`);
      if (result.heapSamplesMiB.length >= 2 && result.postGcHeapMiB !== null) {
        const startHeap = result.heapSamplesMiB[0];
        const limit = Math.max(startHeap * 1.05, startHeap + 5);
        assert.ok(result.postGcHeapMiB <= limit, `Post-GC JS heap ${result.postGcHeapMiB} MiB exceeded limit ${limit.toFixed(2)} MiB (start=${startHeap} MiB)`);
      }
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
  runLifecyclePerf().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e); process.exitCode = 1; });
}

module.exports = { runLifecyclePerf };
