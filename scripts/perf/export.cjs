'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { findChrome } = require('../chrome-probe.cjs');
const { PROJECT_ROOT, FIXED_NOW, getEnvInfo } = require('./fixtures.cjs');

/**
 * Runs real Chromium Canvas export benchmarks (100 / 1,000 / 5,000 records across DOCX,
 * PDF, PPTX, PPT images) using an in-memory vault adapter, plus cancellation and failure
 * rollback fault injections across all pipeline phases.
 */
async function runExportPerf(options = {}) {
  const chromeBin = findChrome({ requireBrowser: true });
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ciyu-perf-export-'));
  const mainJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');

  let child, session, seq = 0;
  const pending = new Map();
  let disconnected;
  const rejectAll = e => { disconnected = e; for (const j of pending.values()) j.reject(e); pending.clear(); };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    if (disconnected) return reject(disconnected);
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout ' + method)); }, 120000);
    pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId: session }) + '\0');
  });
  const evalAsync = async (expr) => {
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
    await call('Performance.enable');
    const ua = await evalAsync('navigator.userAgent');

    // Mount real shipping main.js in browser window with obsidian stub + export internals exposed
    const boot = `
      window.module = { exports: {} };
      window.exports = window.module.exports;
      window.require = id => {
        if (id !== 'obsidian') return null;
        return {
          Plugin: class {}, ItemView: class {}, Modal: class {}, PluginSettingTab: class {},
          FuzzySuggestModal: class {}, MarkdownView: class {}, TFile: class {}, TFolder: class {},
          Notice: class {}, Platform: { isDesktop: true, isMobile: false, isIosApp: false },
          normalizePath: p => String(p || '').replace(/\\\\/g, '/').replace(/\\/+/g, '/').replace(/^\\/|\\/$/g, ''),
          requestUrl: async () => { throw new Error('blocked'); },
          loadPdfJs: async () => null, addIcon: () => {},
        };
      };
      ${mainJs}
      window.__EXP__ = { exportStudyDocument };
      void 0;
    `;
    await evalAsync(boot);

    const benchFn = async (fixedNow) => {
      const longTasks = [];
      const po = new PerformanceObserver(list => {
        for (const e of list.getEntries()) longTasks.push(e.duration);
      });
      try { po.observe({ entryTypes: ['longtask'] }); } catch {}

      const createdCanvases = [];
      const origCreateElement = document.createElement.bind(document);
      document.createElement = function (tag, opts) {
        const el = origCreateElement(tag, opts);
        if (String(tag).toLowerCase() === 'canvas') createdCanvases.push(el);
        return el;
      };

      const makeCards = (n) => {
        const arr = [];
        for (let i = 0; i < n; i++) {
          arr.push({
            id: 'e-' + i,
            term: i % 10 === 0 ? `resilience-${i}` : `concept-${i}`,
            pronunciation: '/rɪˈzɪl.jəns/',
            partOfSpeech: ['n.', 'v.', 'adj.'][i % 3],
            translation: `第 ${i + 1} 条测试释义：用于验证导出排版与完整性。`,
            context: `Context example ${i + 1} showing resilience in real study workflows.`,
            source: `Notes/Unit_${i % 10}.md`,
            created: fixedNow - i * 60000,
            due: fixedNow,
          });
        }
        return arr;
      };

      const makePlugin = (cards, fault = {}) => {
        const files = new Map();
        const fileHandles = new Map();
        const folderHandles = new Map();
        const listeners = new Map();
        let writeCount = 0;
        const vault = {
          getAbstractFileByPath: p => {
            if (fileHandles.has(p)) return fileHandles.get(p);
            if (folderHandles.has(p)) {
              const fh = folderHandles.get(p);
              fh.children = [...fileHandles.keys(), ...folderHandles.keys()]
                .filter(k => k !== p && k.startsWith(p + '/'))
                .map(k => fileHandles.get(k) || folderHandles.get(k));
              return fh;
            }
            return null;
          },
          read: async f => {
            const p = typeof f === 'string' ? f : f.path;
            const v = files.get(p);
            if (typeof v !== 'string') throw new Error('ENOENT text ' + p);
            return v;
          },
          readBinary: async f => {
            const p = typeof f === 'string' ? f : f.path;
            const v = files.get(p);
            if (!v) throw new Error('ENOENT bin ' + p);
            const u8 = v instanceof Uint8Array ? v : new TextEncoder().encode(String(v));
            return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
          },
          adapter: {
            exists: async p => files.has(p) || folderHandles.has(p),
            stat: async p => fileHandles.has(p) ? fileHandles.get(p).stat : null,
            list: async p => ({
              files: [...files.keys()].filter(k => k.startsWith(p + '/')),
              folders: [...folderHandles.keys()].filter(k => k.startsWith(p + '/')),
            }),
            readBinary: async p => vault.readBinary(p),
            remove: async p => { files.delete(p); fileHandles.delete(p); },
            rmdir: async p => { folderHandles.delete(p); },
          },
          createFolder: async p => {
            const fh = { path: p, children: [] };
            folderHandles.set(p, fh);
            return fh;
          },
          create: async (p, text) => {
            writeCount++;
            if (fault.abortAtWrite && writeCount === fault.abortAtWrite && fault.controller) fault.controller.abort();
            if (fault.failAtWrite && writeCount === fault.failAtWrite) throw new Error('Injected write failure');
            const s = String(text);
            const fh = { path: p, stat: { size: s.length, mtime: Date.now() } };
            files.set(p, s);
            fileHandles.set(p, fh);
            return fh;
          },
          createBinary: async (p, ab) => {
            writeCount++;
            if (fault.abortAtWrite && writeCount === fault.abortAtWrite && fault.controller) fault.controller.abort();
            if (fault.failAtWrite && writeCount === fault.failAtWrite) throw new Error('Injected binary write failure');
            const u8 = new Uint8Array(ab instanceof ArrayBuffer ? ab : ab.buffer.slice(ab.byteOffset, ab.byteOffset + ab.byteLength));
            const fh = { path: p, stat: { size: u8.length, mtime: Date.now() } };
            files.set(p, u8);
            fileHandles.set(p, fh);
            return fh;
          },
          delete: async f => {
            files.delete(f.path);
            fileHandles.delete(f.path);
            folderHandles.delete(f.path);
          },
          on: (ev, cb) => {
            const ref = { ev, cb };
            listeners.set(ref, true);
            return ref;
          },
          offref: ref => { listeners.delete(ref); },
        };
        return {
          plugin: {
            cards,
            settings: { studyTypography: {} },
            lifecycle: new AbortController(),
            app: { vault },
          },
          files,
          folders: folderHandles,
          listeners,
        };
      };

      const checkIntegrity = (format, res, files) => {
        if (format === 'docx') {
          const bytes = files.get(res.path);
          return bytes instanceof Uint8Array && bytes.length > 200 && bytes[0] === 0x50 && bytes[1] === 0x4b;
        }
        if (format === 'pdf') {
          const bytes = files.get(res.path);
          const head = new TextDecoder().decode(bytes.slice(0, 8));
          const tail = new TextDecoder().decode(bytes.slice(-32));
          return head.startsWith('%PDF-') && tail.includes('%%EOF') && res.pages >= 1;
        }
        if (format === 'pptx') {
          const bytes = files.get(res.path);
          return bytes instanceof Uint8Array && bytes.length > 200 && bytes[0] === 0x50 && bytes[1] === 0x4b && res.photoCount >= 1;
        }
        if (format === 'ppt-images') {
          const md = files.get(res.path);
          return typeof md === 'string' && md.includes('PPT 记忆卡片照片') && res.photoCount >= 1;
        }
        return false;
      };

      const runs = [];
      const matrix = [
        [100, 'docx'], [100, 'pdf'], [100, 'pptx'], [100, 'ppt-images'],
        [1000, 'docx'], [1000, 'pdf'], [1000, 'pptx'],
        [5000, 'docx'], [5000, 'pdf'], [5000, 'pptx'],
      ];

      for (const [count, format] of matrix) {
        const cards = makeCards(count);
        const { plugin, files, listeners } = makePlugin(cards);
        const slices = [];
        let lastTs = performance.now();
        longTasks.length = 0;
        createdCanvases.length = 0;
        const heapBefore = performance.memory?.usedJSHeapSize || 0;
        const t0 = performance.now();
        let yields = 0;
        const res = await window.__EXP__.exportStudyDocument(plugin, {
          scope: 'vocabulary',
          format,
          onProgress: () => {
            const now = performance.now();
            slices.push(now - lastTs);
            lastTs = now;
            yields++;
          },
        });
        const totalMs = +(performance.now() - t0).toFixed(2);
        await new Promise(r => setTimeout(r, 40));
        const heapAfter = performance.memory?.usedJSHeapSize || 0;
        const unzeroedCanvases = createdCanvases.filter(c => c.width !== 0 || c.height !== 0).length;
        const integrityOk = checkIntegrity(format, res, files);
        const sortedLt = [...longTasks].sort((a, b) => a - b);
        const sortedSlices = [...slices].sort((a, b) => a - b);
        runs.push({
          count,
          format,
          totalMs,
          pagesOrPhotos: res.pages || res.photoCount || 0,
          yields,
          syncSliceP95Ms: sortedSlices.length ? +sortedSlices[Math.floor((sortedSlices.length - 1) * 0.95)].toFixed(2) : 0,
          syncSliceMaxMs: sortedSlices.length ? +sortedSlices[sortedSlices.length - 1].toFixed(2) : 0,
          longTaskCount: longTasks.length,
          longTaskMaxMs: sortedLt.length ? +sortedLt[sortedLt.length - 1].toFixed(2) : 0,
          heapDeltaMiB: +((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2),
          unzeroedCanvases,
          listenersLeft: listeners.size,
          integrityOk,
        });
      }

      // Fault injections: cancel during collect, cancel during canvas/progress, cancel mid-write,
      // write failure rollback, same-day duplicate unique naming, unload abort, immediate retry
      const faults = {};
      // 1) Cancel before collect
      {
        const { plugin, files } = makePlugin(makeCards(200));
        const ac = new AbortController();
        ac.abort();
        const t0 = performance.now();
        let aborted = false;
        try { await window.__EXP__.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'pdf', signal: ac.signal }); }
        catch (e) { aborted = e?.name === 'AbortError'; }
        faults.cancelBeforeCollect = { aborted, ms: +(performance.now() - t0).toFixed(2), residualFiles: files.size };
      }
      // 2) Cancel during canvas encoding (PDF 500 cards)
      {
        const { plugin, files } = makePlugin(makeCards(500));
        const ac = new AbortController();
        let abortTs = 0;
        let aborted = false;
        try {
          await window.__EXP__.exportStudyDocument(plugin, {
            scope: 'vocabulary', format: 'pdf', signal: ac.signal,
            onProgress: () => { if (!abortTs) { abortTs = performance.now(); ac.abort(); } },
          });
        } catch (e) { aborted = e?.name === 'AbortError'; }
        faults.cancelDuringEncode = { aborted, responseMs: abortTs ? +(performance.now() - abortTs).toFixed(2) : 0, residualFiles: files.size };
      }
      // 3) Cancel mid-write (PPTX after 2nd slide write -> rollback leaves 0 files & removes album folder!)
      {
        const ac = new AbortController();
        const { plugin, files, folders } = makePlugin(makeCards(40), { abortAtWrite: 2, controller: ac });
        let aborted = false;
        try {
          await window.__EXP__.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'pptx', signal: ac.signal });
        } catch (e) { aborted = e?.name === 'AbortError'; }
        // Only the album folder (created inside baseDir) should be rolled back; baseDir itself ('词屿', '词屿/导出') is a persistent parent folder
        const albumFoldersLeft = [...folders.keys()].filter(k => k.startsWith('词屿/导出/')).length;
        faults.cancelMidWrite = { aborted, residualFiles: files.size, residualAlbumFolders: albumFoldersLeft };
      }
      // 4) Save failure + export lock release + immediate retry succeeds
      {
        const { plugin, files } = makePlugin(makeCards(40), { failAtWrite: 1 });
        let failed = false;
        try {
          await window.__EXP__.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'docx' });
        } catch { failed = true; }
        const afterFailFiles = files.size;
        // Now test retry on clean vault sharing same plugin instance (lock must be released!)
        const cleanEnv = makePlugin(makeCards(40));
        plugin.app = cleanEnv.plugin.app;
        const r1 = await window.__EXP__.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'docx' });
        const r2 = await window.__EXP__.exportStudyDocument(plugin, { scope: 'vocabulary', format: 'docx' });
        faults.failThenRetryAndUnique = {
          failed, afterFailFiles,
          retrySucceeded: Boolean(r1.path),
          sameDayNoOverwrite: r1.path !== r2.path && cleanEnv.files.size === 2,
        };
      }
      // 5) Plugin lifecycle unload aborts active export cleanly
      {
        const { plugin, files } = makePlugin(makeCards(400));
        let aborted = false;
        let abortTs = 0;
        try {
          await window.__EXP__.exportStudyDocument(plugin, {
            scope: 'vocabulary', format: 'pdf',
            onProgress: () => { if (!abortTs) { abortTs = performance.now(); plugin.lifecycle.abort(); } },
          });
        } catch (e) { aborted = e?.name === 'AbortError'; }
        faults.unloadAbort = { aborted, responseMs: abortTs ? +(performance.now() - abortTs).toFixed(2) : 0, residualFiles: files.size };
      }

      document.createElement = origCreateElement;
      po.disconnect();
      return { runs, faults };
    };

    const data = await evalAsync(`(${benchFn.toString()})(${FIXED_NOW})`);
    const result = { env: getEnvInfo({ ua }), ...data };

    if (options.enforce !== false) {
      for (const r of result.runs) {
        assert.equal(r.integrityOk, true, `Export integrity failed: ${JSON.stringify(r)}`);
        assert.equal(r.unzeroedCanvases, 0, `Unzeroed canvases after export: ${JSON.stringify(r)}`);
        assert.equal(r.listenersLeft, 0, `Leaked vault listeners: ${JSON.stringify(r)}`);
      }
      assert.equal(result.faults.cancelBeforeCollect.aborted, true);
      assert.equal(result.faults.cancelBeforeCollect.residualFiles, 0);
      assert.equal(result.faults.cancelDuringEncode.aborted, true);
      assert.ok(result.faults.cancelDuringEncode.responseMs <= 250, `Cancel response ${result.faults.cancelDuringEncode.responseMs}ms > 250ms`);
      assert.equal(result.faults.cancelDuringEncode.residualFiles, 0);
      assert.equal(result.faults.cancelMidWrite.aborted, true);
      assert.equal(result.faults.cancelMidWrite.residualFiles, 0);
      assert.equal(result.faults.cancelMidWrite.residualAlbumFolders, 0);
      assert.equal(result.faults.failThenRetryAndUnique.failed, true);
      assert.equal(result.faults.failThenRetryAndUnique.afterFailFiles, 0);
      assert.equal(result.faults.failThenRetryAndUnique.retrySucceeded, true);
      assert.equal(result.faults.failThenRetryAndUnique.sameDayNoOverwrite, true);
      assert.equal(result.faults.unloadAbort.aborted, true);
      assert.ok(result.faults.unloadAbort.responseMs <= 250);
      assert.equal(result.faults.unloadAbort.residualFiles, 0);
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
  runExportPerf().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e); process.exitCode = 1; });
}

module.exports = { runExportPerf };
