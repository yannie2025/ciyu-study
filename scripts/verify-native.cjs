'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const NATIVE_SPECS = [
  {
    name: 'youdao-service',
    srcRel: 'native/youdao-service.m',
    binRel: 'native/youdao-service',
    flags: ['-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', '-Os', '-fobjc-arc', '-framework', 'AppKit'],
  },
  {
    name: 'exam-ocr',
    srcRel: 'native/exam-ocr.m',
    binRel: 'native/exam-ocr',
    flags: ['-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', '-Os', '-fobjc-arc', '-framework', 'AppKit', '-framework', 'PDFKit', '-framework', 'Vision'],
  },
];

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function safeExec(bin, args) {
  try {
    return execFileSync(bin, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

function getToolchainInfo() {
  if (process.platform !== 'darwin') {
    return { platform: process.platform, clang: '', sdk: '', xcode: '' };
  }
  return {
    platform: process.platform,
    clang: safeExec('xcrun', ['clang', '--version']).split('\n')[0] || '',
    sdk: safeExec('xcrun', ['--show-sdk-version']),
    xcode: safeExec('xcodebuild', ['-version']).replace(/\s+/g, ' ').trim() || safeExec('pkgutil', ['--pkg-info=com.apple.pkg.CLTools_Executables']).match(/version:\s*(\S+)/)?.[1] || '',
  };
}

function extractMachoUuids(binPath) {
  const out = safeExec('otool', ['-l', binPath]);
  const uuids = [];
  for (const m of out.matchAll(/^\s*uuid\s+([0-9A-Fa-f-]+)\s*$/gm)) {
    uuids.push(m[1].toUpperCase());
  }
  return uuids;
}

function verifyNativeBinary(projectRoot, outputDir, spec) {
  const srcPath = path.join(projectRoot, spec.srcRel);
  const binPath = path.join(outputDir, spec.binRel);
  const st = fs.lstatSync(binPath);
  assert.ok(st.isFile() && st.size > 0, `Native binary missing or empty: ${spec.binRel}`);
  assert.ok((st.mode & 0o111) !== 0, `Native binary lacks executable mode: ${spec.binRel}`);

  const record = {
    name: spec.name,
    srcRel: spec.srcRel,
    binRel: spec.binRel,
    srcSha256: fs.existsSync(srcPath) ? sha256File(srcPath) : '',
    flags: spec.flags,
    binBytes: st.size,
    binSha256: sha256File(binPath),
    archs: [],
    uuids: [],
    codesignValid: null,
  };

  if (process.platform === 'darwin') {
    const archStr = safeExec('lipo', ['-archs', binPath]);
    record.archs = archStr.split(/\s+/).filter(Boolean).sort();
    assert.ok(record.archs.includes('arm64') && record.archs.includes('x86_64'),
      `Native binary ${spec.binRel} must include arm64 and x86_64, got: ${archStr}`);
    execFileSync('/usr/bin/codesign', ['-v', '--strict', binPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    record.codesignValid = true;
    record.uuids = extractMachoUuids(binPath);
    assert.ok(record.uuids.length >= 2, `Expected >=2 Mach-O slice UUIDs for universal binary ${spec.binRel}`);
  }
  return record;
}

function readNativeMeta(metaPath) {
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch {
    return null;
  }
}

function canReuseNativeBinary(projectRoot, outputDir, metaPath, spec) {
  const binPath = path.join(outputDir, spec.binRel);
  const srcPath = path.join(projectRoot, spec.srcRel);
  if (!fs.existsSync(binPath) || !fs.existsSync(srcPath)) return false;
  const currentSrcSha = sha256File(srcPath);
  const meta = readNativeMeta(metaPath);
  const prev = meta?.binaries?.[spec.name];
  const flagsKey = spec.flags.join(' ');
  const cacheMatch = Boolean(
    prev &&
    prev.srcSha256 === currentSrcSha &&
    (prev.flags || []).join(' ') === flagsKey &&
    prev.binSha256 === sha256File(binPath)
  );
  // Also allow reusing valid already-built binary when meta wasn't written yet if mtime >= src mtime
  let mtimeOk = false;
  if (!cacheMatch && !prev) {
    try {
      mtimeOk = fs.statSync(binPath).mtimeMs >= fs.statSync(srcPath).mtimeMs;
    } catch {}
  }
  if (!cacheMatch && !mtimeOk) return false;
  try {
    verifyNativeBinary(projectRoot, outputDir, spec);
    return true;
  } catch {
    return false;
  }
}

function verifyAllNative(projectRoot, outputDir, { writeMetaPath = null } = {}) {
  const toolchain = getToolchainInfo();
  const binaries = {};
  for (const spec of NATIVE_SPECS) {
    binaries[spec.name] = verifyNativeBinary(projectRoot, outputDir, spec);
  }
  const report = { generatedAt: new Date().toISOString(), toolchain, binaries };
  if (writeMetaPath) {
    fs.mkdirSync(path.dirname(writeMetaPath), { recursive: true });
    fs.writeFileSync(writeMetaPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  return report;
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'dist', 'ciyu-study');
  const metaPath = process.argv[3] ? path.resolve(process.argv[3]) : null;
  const report = verifyAllNative(root, outDir, { writeMetaPath: metaPath });
  console.log(JSON.stringify(report, null, 2));
}

module.exports = {
  NATIVE_SPECS,
  sha256File,
  getToolchainInfo,
  verifyNativeBinary,
  canReuseNativeBinary,
  verifyAllNative,
};
