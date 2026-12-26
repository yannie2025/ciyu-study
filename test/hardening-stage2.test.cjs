'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const { extractPublishedUi, rewritePreviewFixture } = require('../scripts/visual/fixture-loader.cjs');
const { classifyFontStack, isSerifStack, isSansStack, isMonoStack } = require('../scripts/visual/fonts.cjs');
const { findChrome, dumpChromeHtml } = require('../scripts/chrome-probe.cjs');
const { extractReleaseNotes } = require('../scripts/release-notes.cjs');
const { verifyAllNative } = require('../scripts/verify-native.cjs');

test('Stage 2A (A1): AST fixture-loader extracts CiyuUI independent of FIELD_LABELS and rewrites preview imports safely', () => {
  const mainJs = fs.readFileSync(path.join(PROJECT_ROOT, 'dist/ciyu-study/main.js'), 'utf8');
  const extracted = extractPublishedUi(mainJs);
  assert.ok(extracted.startsWith("'use strict';\n"));
  assert.ok(extracted.includes('CiyuUI='));
  assert.ok(!extracted.includes('FIELD_LABELS'), 'Extracted UI prefix must not include trailing runtime modules');

  // Reordered / renamed subsequent statements and whitespace variations still parse cleanly
  const synthetic = `
    "use strict";
    const OTHER_PRE = 1;
    var CiyuUI = (() => {
      return { hello: () => 42 };
    })();
    const NOT_FIELD_LABELS = 99;
  `;
  const synExtracted = extractPublishedUi(synthetic);
  assert.ok(synExtracted.includes('var CiyuUI'));
  assert.ok(!synExtracted.includes('NOT_FIELD_LABELS'));

  // Negative cases fail closed
  assert.throws(() => extractPublishedUi('const x = 1;'), /Expected exactly 1 top-level CiyuUI/);
  assert.throws(() => extractPublishedUi('var CiyuUI=(()=>({}))();var CiyuUI=(()=>({}))();'), /Expected exactly 1/);
  assert.throws(() => extractPublishedUi('var CiyuUI = { stub: true };'), /IIFE call expression/);

  // Preview import & search rewrite handles aliases, inline type imports, and reordered specifiers
  const previewMock = `
    import type { WordEntry } from '../src/ciyu-ui';
    import { createCiyuSidebar as mkSide, type CiyuSidebarProps, applyGlassPreferences } from '../src/ciyu-ui';
    const p = new URLSearchParams(window.location.search);
  `;
  const rewritten = rewritePreviewFixture(previewMock);
  assert.ok(rewritten.includes('const { createCiyuSidebar: mkSide, applyGlassPreferences } = (window as any).CiyuUI;'));
  assert.ok(!rewritten.includes('WordEntry'));
  assert.ok(!rewritten.includes('CiyuSidebarProps'));
  assert.ok(rewritten.includes('__CIYU_PREVIEW_SEARCH__'));
  assert.throws(() => rewritePreviewFixture('const x = 1;'), /Failed to find runtime/);
});

test('Stage 2A (A2): semantic font stack classifier cleanly distinguishes serif, sans-serif, and monospace across OS stacks', () => {
  assert.equal(classifyFontStack('ui-serif, "New York", Georgia, "Times New Roman", "Noto Serif", serif'), 'serif');
  assert.equal(classifyFontStack('"Liberation Serif", "Noto Serif", serif'), 'serif');
  assert.equal(classifyFontStack('-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif'), 'sans');
  assert.equal(classifyFontStack('Arial, "Noto Sans", sans-serif'), 'sans');
  assert.equal(classifyFontStack('"SF Mono", Menlo, Consolas, monospace'), 'mono');
  assert.equal(isSerifStack('Arial, sans-serif'), false, 'sans-serif must NEVER match serif');
  assert.equal(isSansStack('Arial, sans-serif'), true);
  assert.equal(isMonoStack('"Liberation Mono", monospace'), true);
});

test('Stage 2A (NEW-291-05 & NEW-291-06): findChrome fails closed on bad CHROME_BIN and dumpChromeHtml handles >1MB fixtures and Unicode/space paths with cleanup', () => {
  const prev = process.env.CHROME_BIN;
  try {
    process.env.CHROME_BIN = '/tmp/nonexistent-ciyu-chrome-bin-291';
    assert.throws(() => findChrome({ requireBrowser: true }), /Invalid CHROME_BIN/);
  } finally {
    if (prev === undefined) delete process.env.CHROME_BIN;
    else process.env.CHROME_BIN = prev;
  }

  const bin = findChrome({ requireBrowser: true });
  // >1 MB HTML fixture + prefix containing spaces & Chinese characters
  const bigPad = '<!-- ' + 'X'.repeat(1_050_000) + ' -->';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>init</title></head><body>${bigPad}<script>document.title="OK_1MB";</script></body></html>`;
  const beforeTmp = new Set(fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ciyu 测试 ')));
  const out = dumpChromeHtml(bin, html, { prefix: 'ciyu 测试 ' });
  assert.ok(out.includes('<title>OK_1MB</title>'));
  const afterTmp = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ciyu 测试 ') && !beforeTmp.has(n));
  assert.equal(afterTmp.length, 0, 'Temporary HTML directory must be cleaned up after dumpChromeHtml');
});

test('Stage 2B (NEW-291-07): release-notes extractor extracts full sections across LF, CRLF, latest, historical, earliest, and rejects missing tags', () => {
  const md = fs.readFileSync(path.join(PROJECT_ROOT, 'CHANGELOG.md'), 'utf8');
  const v291 = extractReleaseNotes(md, '2.9.1');
  assert.ok(v291.startsWith('## v2.9.1'), 'Must start with heading');
  assert.ok(v291.length > 500, `v2.9.1 release notes must include full body, got ${v291.length} chars`);
  assert.ok(v291.includes('CSS `385,000 B` 硬预算'));
  assert.ok(v291.includes('10 项真实 Chrome CDP'));
  assert.ok(v291.includes('确定性双包核验'));
  assert.ok(!v291.includes('## v2.9.0'), 'Must stop before next version heading');

  // Historical version
  const v2810 = extractReleaseNotes(md, 'v2.8.10');
  assert.ok(v2810.includes('三级材质纪律'));
  assert.ok(!v2810.includes('## v2.8.9'));

  // CRLF + earliest version + missing trailing newline + multi-paragraph
  const synthetic = '## v1.1.0 · 2026-01-02 · Latest\r\n\r\nParagraph 1.\r\n\r\n- Item A\r\n- Item B\r\n\r\n## v1.0.0 · 2026-01-01 · First\r\n\r\n- Initial release';
  assert.ok(extractReleaseNotes(synthetic, '1.1.0').includes('Paragraph 1.') && extractReleaseNotes(synthetic, '1.1.0').includes('- Item B'));
  assert.equal(extractReleaseNotes(synthetic, '1.0.0'), '## v1.0.0 · 2026-01-01 · First\n\n- Initial release');

  // Negative cases
  assert.throws(() => extractReleaseNotes(synthetic, '9.9.9'), /not found/);
  assert.throws(() => extractReleaseNotes('## v2.0.0 · 2026-02-01 · Empty\n## v1.0.0\n- ok', '2.0.0'), /no release body/);
});

test('Stage 2B (A4): native helper binaries verify universal archs, executable bits, Mach-O UUIDs, and codesign on darwin', () => {
  if (process.platform !== 'darwin') return;
  const report = verifyAllNative(PROJECT_ROOT, path.join(PROJECT_ROOT, 'dist/ciyu-study'));
  for (const name of ['youdao-service', 'exam-ocr']) {
    const rec = report.binaries[name];
    assert.ok(rec, 'Missing native report for ' + name);
    assert.deepEqual(rec.archs, ['arm64', 'x86_64']);
    assert.equal(rec.codesignValid, true);
    assert.ok(rec.uuids.length >= 2);
    assert.match(rec.srcSha256, /^[0-9a-f]{64}$/);
    assert.match(rec.binSha256, /^[0-9a-f]{64}$/);
  }
});

test('Stage 2C (NEW-291-04): forced-colors:active restores visible 2px CanvasText focus outline without changing normal focus rings or exceeding budget', async () => {
  const cssPath = path.join(PROJECT_ROOT, 'dist/ciyu-study/styles.css');
  const distCss = fs.readFileSync(cssPath, 'utf8');
  const bytes = Buffer.byteLength(distCss, 'utf8');
  assert.ok(bytes <= 385_000, `CSS exceeds 385,000 B budget: ${bytes}`);
  assert.ok(bytes <= 382_857, `Stage 2C forced-colors fix must stay within +800 B over 382,057 B (got ${bytes} B)`);

  const bin = findChrome({ requireBrowser: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ciyu-fc-'));
  let child, session, seq = 0;
  const pending = new Map();
  let disconnected;
  const rejectAll = e => { disconnected = e; for (const j of pending.values()) j.reject(e); pending.clear(); };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    if (disconnected) return reject(disconnected);
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout ' + method)); }, 20000);
    pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId: session }) + '\0');
  });
  const run = async expr => {
    const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  try {
    child = spawn(bin, [
      '--headless=new', '--disable-gpu', '--force-color-profile=srgb',
      '--use-mock-keychain', '--password-store=basic', '--disable-features=MacKeychainMigration',
      '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--user-data-dir=' + dir, '--host-resolver-rules=MAP * ~NOTFOUND',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const closed = new Promise(res => child.once('close', code => { rejectAll(Error('Chrome closed ' + code)); res(); }));
    child.on('error', rejectAll);
    let buf = '';
    child.stdio[4].setEncoding('utf8');
    child.stdio[4].on('data', chunk => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\0')) >= 0) {
        const pkt = JSON.parse(buf.slice(0, idx));
        buf = buf.slice(idx + 1);
        const job = pending.get(pkt.id);
        if (job) { pending.delete(pkt.id); if (pkt.error) job.reject(Error(JSON.stringify(pkt.error))); else job.resolve(pkt.result); }
      }
    });

    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    session = (await call('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    await call('Runtime.enable');
    await call('DOM.enable');
    await call('CSS.enable');

    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${distCss}</style></head><body class="theme-light">
      <div id="root" class="ciyu-ui cyu ciyu-sidebar" style="width:260px">
        <div class="ciyu-search-capsule"><input id="inp" class="ciyu-search-input" type="search" value="test"></div>
        <div class="ciyu-apple-seg"><button id="aseg" class="ciyu-apple-seg-btn" type="button">词义</button></div>
        <nav class="ciyu-seg-nav"><button id="seg" class="ciyu-seg-btn" type="button">查词</button></nav>
      </div></body></html>`;
    await run(`document.open();document.write(${JSON.stringify(html)});document.close();void 0`);

    const probe = async (id) => {
      const { root } = await call('DOM.getDocument');
      const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + id });
      await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
      await run('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
      const res = await run(`(()=>{const s=getComputedStyle(document.getElementById(${JSON.stringify(id)}));return {outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth,outlineOffset:s.outlineOffset,boxShadow:s.boxShadow}})()`);
      await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      return res;
    };

    for (const theme of ['theme-light', 'theme-dark']) {
      await run(`document.body.className=${JSON.stringify(theme)};void 0`);
      for (const reduced of [false, true]) {
        await run(`document.getElementById('root').dataset.reducedTransparency=${JSON.stringify(String(reduced))};document.getElementById('root').dataset.reducedMotion=${JSON.stringify(String(reduced))};void 0`);

        // forced-colors: none -> normal mode focus styles unchanged (outlineStyle === 'none')
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'none' }] });
        for (const id of ['seg', 'aseg', 'inp']) {
          const st = await probe(id);
          assert.equal(st.outlineStyle, 'none', `Normal mode ${theme} rt/rm=${reduced} #${id} must keep outline:none`);
        }

        // forced-colors: active -> 2px solid CanvasText with -3px offset
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
        for (const id of ['seg', 'aseg', 'inp']) {
          const st = await probe(id);
          assert.equal(st.outlineStyle, 'solid', `forced-colors ${theme} rt/rm=${reduced} #${id} must have solid outline`);
          assert.equal(st.outlineWidth, '2px', `forced-colors ${theme} rt/rm=${reduced} #${id} must have 2px outline`);
          assert.equal(st.outlineOffset, '-3px', `forced-colors ${theme} rt/rm=${reduced} #${id} must have -3px inset offset`);
        }
      }
    }
  } finally {
    if (child?.stdio?.[3]?.writable) child.stdio[3].end(JSON.stringify({ id: ++seq, method: 'Browser.close' }) + '\0');
    await new Promise(r => setTimeout(r, 250));
    try { child?.kill('SIGKILL'); } catch {}
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
