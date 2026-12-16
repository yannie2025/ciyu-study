const { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, statSync, readdirSync } = require('node:fs');
const { join, extname } = require('node:path');
const { execFileSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');
const { buildSync, transformSync } = require('esbuild');
const { optimizeMinifiedCss } = require('./optimize-css.cjs');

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
const bundle = buildSync({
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
}).outputFiles;
const bundled = extension => bundle.find(file => extname(file.path) === extension).text;
mkdirSync(output, { recursive: true });
const rawJs = "'use strict';\n" + bundled('.js') + '\n' + code;
const minJs = transformSync(rawJs, { loader: 'js', minify: true, charset: 'utf8', legalComments: 'none', target: ['chrome116', 'safari16.4'] }).code;
const rawCss = bundled('.css') + '\n' + readFileSync(join(project, 'styles.css'), 'utf8');
const minCss = optimizeMinifiedCss(
  transformSync(rawCss, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none', target: ['chrome116', 'safari16.4'] }).code
);
writeFileSync(join(output, 'main.js'), minJs);
writeFileSync(join(output, 'styles.css'), minCss);
for (const file of ['manifest.json', 'THIRD-PARTY-NOTICES.txt', 'CHANGELOG.md']) copyFileSync(join(project, file), join(output, file));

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
  const youdaoSrc = join(project, 'native', 'youdao-service.m');
  const youdaoBin = join(native, 'youdao-service');
  if (!isUpToDate(youdaoSrc, youdaoBin)) {
    execFileSync('xcrun', ['clang', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0',
      '-Os', '-fobjc-arc', '-framework', 'AppKit', youdaoSrc,
      '-o', youdaoBin], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', youdaoBin], { stdio: 'inherit' });
  }
  const ocrSrc = join(project, 'native', 'exam-ocr.m');
  const ocrBin = join(native, 'exam-ocr');
  if (!isUpToDate(ocrSrc, ocrBin)) {
    execFileSync('xcrun', ['clang', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0',
      '-Os', '-fobjc-arc', '-framework', 'AppKit', '-framework', 'PDFKit', '-framework', 'Vision',
      ocrSrc, '-o', ocrBin], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', ocrBin], { stdio: 'inherit' });
  }
}
