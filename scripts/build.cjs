const { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } = require('node:fs');
const { join, extname } = require('node:path');
const { execFileSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');
const { buildSync, transformSync } = require('esbuild');
const { optimizeMinifiedCss } = require('./optimize-css.cjs');

const project = join(__dirname, '..');
const output = process.argv[2] || join(project, 'dist', 'ciyu-study');
const runtime = ['core.js', 'confusables.js', 'model.js', 'dictionaries.js', 'system-lookup.js', 'main.js', 'forms.js', 'notes.js', 'exam-import.js', 'doc-exchange.js', 'cet6-timings.js', 'cet6-catalog.js', 'cet6-audio.js', 'cet6-parser.js', 'cet6-alignment.js', 'ipad-pencil.js', 'ui.js', 'settings-ui.js'];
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
  legalComments: 'none',
  format: 'iife',
  globalName: 'CiyuUI',
  target: ['chrome116', 'safari16.4'],
}).outputFiles;
const bundled = extension => bundle.find(file => extname(file.path) === extension).text;
mkdirSync(output, { recursive: true });
const rawJs = "'use strict';\n" + bundled('.js') + '\n' + code;
const minJs = transformSync(rawJs, { loader: 'js', minify: true, legalComments: 'none', target: ['chrome116', 'safari16.4'] }).code;
const rawCss = bundled('.css') + '\n' + readFileSync(join(project, 'styles.css'), 'utf8');
const minCss = optimizeMinifiedCss(
  transformSync(rawCss, { loader: 'css', minify: true, legalComments: 'none', target: ['chrome116', 'safari16.4'] }).code
);
writeFileSync(join(output, 'main.js'), minJs);
writeFileSync(join(output, 'styles.css'), minCss);
for (const file of ['manifest.json', 'THIRD-PARTY-NOTICES.txt']) copyFileSync(join(project, file), join(output, file));

// 仅内置核心离线词库（common + cet6）并 gzip 预压缩；其余考试词库支持在设置内按需下载并本地缓存
const dictOut = join(output, 'dictionaries');
rmSync(dictOut, { recursive: true, force: true });
mkdirSync(dictOut, { recursive: true });
copyFileSync(join(project, 'dictionaries', 'README.md'), join(dictOut, 'README.md'));
for (const packId of ['common', 'cet6']) {
  const srcJson = readFileSync(join(project, 'dictionaries', `${packId}.json`));
  writeFileSync(join(dictOut, `${packId}.json.gz`), gzipSync(srcJson, { level: 9 }));
}
for (const extra of ['pinyin-map', 'wordnet-core', 'word-meta']) {
  try {
    const extraSrc = readFileSync(join(project, 'dictionaries', `${extra}.json`));
    writeFileSync(join(dictOut, `${extra}.json.gz`), gzipSync(extraSrc, { level: 9 }));
  } catch {}
}

// 内置四六级双语听力原文与听力题目译文（gzip 预压缩，开箱即用、跨平台支持 macOS/Win/Linux/iPadOS）
const transcriptSrcDir = join(project, 'transcripts');
const transcriptOutDir = join(output, 'transcripts');
rmSync(transcriptOutDir, { recursive: true, force: true });
for (const name of ['cet6', 'cet4', 'cet6-qtrans', 'cet4-qtrans', 'cet6-reading-trans', 'cet4-reading-trans', 'cet6-official-papers', 'cet4-official-papers', 'cet-timings']) {
  const srcPath = join(transcriptSrcDir, `${name}.json`);
  try {
    const raw = readFileSync(srcPath);
    mkdirSync(transcriptOutDir, { recursive: true });
    writeFileSync(join(transcriptOutDir, `${name}.json.gz`), gzipSync(raw, { level: 9 }));
  } catch {}
}

if (process.platform === 'darwin') {
  const native = join(output, 'native');
  mkdirSync(native, { recursive: true });
  execFileSync('xcrun', ['clang', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0',
    '-Os', '-fobjc-arc', '-framework', 'AppKit', join(project, 'native', 'youdao-service.m'),
    '-o', join(native, 'youdao-service')], { stdio: 'inherit' });
  execFileSync('xcrun', ['clang', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0',
    '-Os', '-fobjc-arc', '-framework', 'AppKit', '-framework', 'PDFKit', '-framework', 'Vision',
    join(project, 'native', 'exam-ocr.m'), '-o', join(native, 'exam-ocr')], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', join(native, 'exam-ocr')], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', join(native, 'youdao-service')], { stdio: 'inherit' });
}
