'use strict';

// Development tool for the macOS release runner. No packaging dependencies in the plugin.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const assert = require('node:assert/strict');

const root = resolve(__dirname, '..');
const dist = join(root, 'dist');
const id = 'ciyu-study';
const latest = join(dist, 'ciyu-study-plugin-latest.zip');
const install = join(root, 'ciyu-study-plugin-install.zip');
const hash = data => createHash('sha256').update(data).digest('hex');
const read = path => fs.readFileSync(join(root, path));
const json = path => JSON.parse(read(path));
const assets = [
  'main.js', 'styles.css', 'manifest.json', 'LICENSE', 'CHANGELOG.md', 'THIRD-PARTY-NOTICES.txt',
  'dictionaries/README.md',
  ...['common','cet6','countability-rules','pinyin-map','roots-core','word-meta','wordnet-core']
    .map(name => 'dictionaries/' + name + '.json.gz'),
  ...['cet4','cet6','cet4-qtrans','cet6-qtrans','cet4-reading-trans','cet6-reading-trans',
    'cet4-official-papers','cet6-official-papers','cet-overrides','cet-timings']
    .map(name => 'transcripts/' + name + '.json.gz'),
  'native/exam-ocr', 'native/youdao-service',
].sort();

function checkInputs() {
  const manifest = json('manifest.json');
  const lock = json('package-lock.json');
  assert.equal(manifest.id, id);
  assert.equal(manifest.isDesktopOnly, false);
  for (const value of [json('package.json').version, lock.version, lock.packages[''].version,
    read('src/ciyu-ui/changelog.ts').toString().match(/version:\s*'([^']+)'/)?.[1],
    read('CHANGELOG.md').toString().match(/^## v([\d.]+)/m)?.[1]]) {
    assert.equal(value, manifest.version, 'Inconsistent project version');
  }
  assert.equal(json('versions.json')[manifest.version],manifest.minAppVersion);
  const cssBytes = read('dist/' + id + '/styles.css');
  require('./css-budget.cjs').assertCssBudget(cssBytes);
  const { expandSelectors, anchors } = require('./style-anchors.cjs');
  const cssText = cssBytes.toString('utf8');
  expandSelectors(cssText);
  const mainJsText = read('dist/' + id + '/main.js').toString('utf8');
  const cssDigest = hash(cssBytes);
  const allMarkers = mainJsText.match(/ciyu-style-v1:/g) || [];
  const validMarkers = mainJsText.match(/ciyu-style-v1:[0-9a-f]{64}/g) || [];
  assert.equal(allMarkers.length, 1, 'Expected exactly one ciyu-style-v1: token in main.js');
  assert.equal(validMarkers.length, 1, 'Expected exactly one valid 64-hex ciyu-style-v1 token in main.js');
  assert.equal(validMarkers[0], 'ciyu-style-v1:' + cssDigest, 'main.js style pair token does not match styles.css SHA-256');
  for (const shortCls of anchors.values()) {
    assert.ok(mainJsText.includes(shortCls), 'Missing style anchor ' + shortCls + ' in main.js');
  }
  if (process.platform === 'darwin') {
    require('./verify-native.cjs').verifyAllNative(root, join(dist, id));
  }
  for (const file of assets) {
    const path = join(dist,id,file);
    const stat = fs.lstatSync(path);
    assert.ok(stat.isFile() && stat.size > 0, file);
    if (file.startsWith('native/')) assert.ok(stat.mode & 0o111, file);
    if (file.endsWith('.gz')) {
      assert.equal(hash(gunzipSync(fs.readFileSync(path))),hash(read(file.slice(0,-3))),file);
    } else if (!file.startsWith('native/') && file !== 'main.js' && file !== 'styles.css') {
      assert.equal(hash(fs.readFileSync(path)), hash(read(file)),file);
    }
  }
}

function verify(archive) {
  const unzip = args => execFileSync('unzip', args, {maxBuffer:32*1024*1024});
  const list = unzip(['-Z1',archive]).toString().trim().split(/\r?\n/).sort();
  assert.deepEqual(list,assets.map(file => id + '/' + file), 'Unexpected ZIP contents');
  for (const name of list) {
    assert.equal(hash(unzip(['-p',archive,name])),hash(fs.readFileSync(join(dist,name))),name);
  }
  return hash(fs.readFileSync(archive));
}

function pack() {
  checkInputs();
  const tmp = fs.mkdtempSync(join(dist,'.ciyu-package-'));
  try {
    const stageRoot = join(tmp, 'stage');
    const fixedTime = new Date('2026-01-01T00:00:00.000Z');
    for (const file of assets) {
      const src = join(dist, id, file);
      const dst = join(stageRoot, id, file);
      fs.mkdirSync(resolve(dst, '..'), { recursive: true });
      fs.copyFileSync(src, dst);
      fs.chmodSync(dst, fs.lstatSync(src).mode);
      fs.utimesSync(dst, fixedTime, fixedTime);
    }
    const archive = join(tmp,'verified.zip');
    // An explicit list also excludes user state, hidden files and obsolete build products.
    execFileSync('zip',['-X','-q',archive,...assets.map(file=>id+'/'+file)],{cwd:stageRoot});
    const expected = verify(archive);
    for (const target of [latest,install]) {
      const stage = join(tmp,'next.zip');
      fs.copyFileSync(archive,stage);
      fs.renameSync(stage,target);
      assert.equal(hash(fs.readFileSync(target)),expected);
    }
    console.log('Verified',assets.length,'files. ZIP SHA-256',expected);
  } finally {
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
if (require.main === module) pack();
module.exports = { checkInputs, verify };
