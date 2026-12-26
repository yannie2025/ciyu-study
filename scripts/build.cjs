const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, statSync, readdirSync } = require('node:fs');
const { join, extname } = require('node:path');
const { execFileSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');
const { build, transformSync } = require('esbuild');
const { optimizeMinifiedCss, buildExclusiveClassOwners } = require('./optimize-css.cjs');
const { verifyRuntimeContract } = require('./verify-runtime-contract.cjs');

const { styleAnchors, expandSelectors } = require('./style-anchors.cjs');
const { assertCssBudget } = require('./css-budget.cjs');
const { NATIVE_SPECS, canReuseNativeBinary, verifyAllNative } = require('./verify-native.cjs');

const project = join(__dirname, '..');
const positionalArgs = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const output = positionalArgs[0] || join(project, 'dist', 'ciyu-study');
const forceRebuild = process.argv.includes('--force');

function isUpToDate(srcPath, destPath) {
  if (forceRebuild) return false;
  try {
    const srcStat = statSync(srcPath);
    const dstStat = statSync(destPath);
    return dstStat.size > 0 && dstStat.mtimeMs >= srcStat.mtimeMs;
  } catch {
    return false;
  }
}

function pruneUnexpectedFiles(dir, allowedNames) {
  try {
    for (const name of readdirSync(dir)) {
      if (!allowedNames.has(name)) rmSync(join(dir, name), { recursive: true, force: true });
    }
  } catch {}
}

const runtime = ['core.js', 'confusables.js', 'model.js', 'dictionaries.js', 'system-lookup.js', 'word-wise-engine.js', 'main.js', 'forms.js', 'notes.js', 'exam-import.js', 'doc-exchange.js', 'cet6-timings.js', 'cet6-catalog.js', 'cet6-props.js', 'cet6-audio.js', 'cet6-workspace-view.js', 'cet6-parser.js', 'cet6-alignment.js', 'ipad-pencil.js', 'lookup-session.js', 'selection-popup.js', 'vocab-import.js', 'ui.js', 'settings-ui.js'];
const code = runtime.map(file =>
  '// src/' + file + '\n' + readFileSync(join(project, 'src', file), 'utf8'),
).join('\n');
verifyRuntimeContract(project, { runtimeCode: code });
const anchors = styleAnchors();
build({
  plugins: [anchors.plugin],
  absWorkingDir: project,
  entryPoints: ['src/ciyu-ui/index.ts'],
  outfile: 'ciyu-ui.js',
  write: false,
  bundle: true,
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  format: 'iife',
  globalName: 'CiyuUI',
  target: ['chrome116', 'safari16.4'],
}).then(({outputFiles}) => writePlugin(outputFiles)).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

function writePlugin(bundle) {
  const bundled = extension => bundle.find(file => extname(file.path) === extension).text;
  mkdirSync(output, { recursive: true });
  const rawCss = bundled('.css') + '\n' + readFileSync(join(project, 'styles.css'), 'utf8');
  const exclusiveClassOwners = buildExclusiveClassOwners(join(project, 'src'));
  const minCss = optimizeMinifiedCss(
    transformSync(rawCss, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none', target: ['chrome116', 'safari16.4'] }).code,
    {
      exclusiveClassOwners, enableTokenAliases: true, enableShortRootScope: true, compactValues: true,
      compactSelector: anchors.selectors(code), expandSelectors,
    }
  );
  assertCssBudget(minCss);
  const cssSha256 = createHash('sha256').update(minCss, 'utf8').digest('hex');
  const stylePairToken = 'ciyu-style-v1:' + cssSha256;
  const rawJsTemplate = "'use strict';\n" + bundled('.js') + '\n' + code;
  const placeholderHits = rawJsTemplate.match(/__CIYU_STYLE_PAIR_TOKEN__/g) || [];
  if (placeholderHits.length !== 1) {
    throw new Error(`Expected exactly 1 __CIYU_STYLE_PAIR_TOKEN__ placeholder in JS runtime, found ${placeholderHits.length}`);
  }
  const rawJs = rawJsTemplate.replace('__CIYU_STYLE_PAIR_TOKEN__', stylePairToken);
  const minJs = transformSync(rawJs, { loader: 'js', minify: true, charset: 'utf8', legalComments: 'none', target: ['chrome116', 'safari16.4'] }).code;
  const allMarkers = minJs.match(/ciyu-style-v1:/g) || [];
  const validMarkers = minJs.match(/ciyu-style-v1:[0-9a-f]{64}/g) || [];
  if (allMarkers.length !== 1 || validMarkers.length !== 1 || validMarkers[0] !== stylePairToken) {
    throw new Error(`Style pair token verification failed in built main.js (all=${allMarkers.length}, valid=${validMarkers.length})`);
  }
  if (typeof expandSelectors(minCss) !== 'string') {
    throw new Error('CSS selector expansion verification failed');
  }
  writeFileSync(join(output, 'main.js'), minJs);
  writeFileSync(join(output, 'styles.css'), minCss);
  for (const file of ['manifest.json', 'THIRD-PARTY-NOTICES.txt', 'CHANGELOG.md', 'LICENSE']) copyFileSync(join(project, file), join(output, file));

  // 仅内置核心离线词库（common + cet6）并 gzip 预压缩；增量检查 mtime，源未变更时零重复压缩
  const dictOut = join(output, 'dictionaries');
  mkdirSync(dictOut, { recursive: true });
  const expectedDictFiles = new Set(['README.md']);
  copyFileSync(join(project, 'dictionaries', 'README.md'), join(dictOut, 'README.md'));
  for (const packId of ['common', 'cet6']) {
    const srcPath = join(project, 'dictionaries', `${packId}.json`);
    const outName = `${packId}.json.gz`;
    const dstPath = join(dictOut, outName);
    expectedDictFiles.add(outName);
    if (!isUpToDate(srcPath, dstPath)) {
      writeFileSync(dstPath, gzipSync(readFileSync(srcPath), { level: 9 }));
    }
  }
  for (const extra of ['pinyin-map', 'wordnet-core', 'word-meta', 'roots-core', 'countability-rules']) {
    const srcPath = join(project, 'dictionaries', `${extra}.json`);
    const outName = `${extra}.json.gz`;
    const dstPath = join(dictOut, outName);
    try {
      statSync(srcPath);
      expectedDictFiles.add(outName);
      if (!isUpToDate(srcPath, dstPath)) {
        writeFileSync(dstPath, gzipSync(readFileSync(srcPath), { level: 9 }));
      }
    } catch {}
  }
  pruneUnexpectedFiles(dictOut, expectedDictFiles);

  // 内置四六级双语听力原文与听力题目译文（gzip 预压缩，开箱即用、跨平台支持 macOS/Win/Linux/iPadOS）
  const transcriptSrcDir = join(project, 'transcripts');
  const transcriptOutDir = join(output, 'transcripts');
  const expectedTranscriptFiles = new Set();
  for (const name of ['cet6', 'cet4', 'cet6-qtrans', 'cet4-qtrans', 'cet6-reading-trans', 'cet4-reading-trans', 'cet6-official-papers', 'cet4-official-papers', 'cet-timings', 'cet-overrides']) {
    const srcPath = join(transcriptSrcDir, `${name}.json`);
    const outName = `${name}.json.gz`;
    const dstPath = join(transcriptOutDir, outName);
    try {
      statSync(srcPath);
      mkdirSync(transcriptOutDir, { recursive: true });
      expectedTranscriptFiles.add(outName);
      if (!isUpToDate(srcPath, dstPath)) {
        writeFileSync(dstPath, gzipSync(readFileSync(srcPath), { level: 9 }));
      }
    } catch {}
  }
  if (expectedTranscriptFiles.size > 0) pruneUnexpectedFiles(transcriptOutDir, expectedTranscriptFiles);

  if (process.platform === 'darwin') {
    const native = join(output, 'native');
    mkdirSync(native, { recursive: true });
    const metaPath = join(output, '..', '.native-build-meta.json');
    for (const spec of NATIVE_SPECS) {
      const srcPath = join(project, spec.srcRel);
      const binPath = join(output, spec.binRel);
      if (forceRebuild || !canReuseNativeBinary(project, output, metaPath, spec)) {
        execFileSync('xcrun', ['clang', ...spec.flags, srcPath, '-o', binPath], { stdio: 'inherit' });
        execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', binPath], { stdio: 'inherit' });
      }
    }
    verifyAllNative(project, output, { writeMetaPath: metaPath });
  }
}
