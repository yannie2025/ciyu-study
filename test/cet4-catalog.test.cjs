const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const project = path.join(__dirname, '..');
const distDir = path.join(project, 'dist', 'ciyu-study');

function loadCetContext() {
  const srcFiles = ['core.js', 'cet6-timings.js', 'cet6-parser.js', 'cet6-alignment.js', 'cet6-catalog.js'];
  const combined = srcFiles
    .map(f => fs.readFileSync(path.join(project, 'src', f), 'utf8'))
    .join('\n') + '\nmodule.exports = { CET4_CATALOG, CET6_CATALOG, ALL_EXAM_CATALOG, examCatalogFor, findExamPaper, examLevelOf, cet6VaultPaths, parseCet6PaperStructured, formatCet6Paper };';
  const mod = { exports: {} };
  const ctx = vm.createContext({
    module: mod,
    exports: mod.exports,
    require,
    console,
    URL,
    TextEncoder,
    TextDecoder,
    DOMParser: undefined,
    CET6_SAMPLE: { basename: 'sample' },
    TFile: class TFile {},
    TFolder: class TFolder {},
    ItemView: class ItemView {},
    Modal: class Modal {},
    Notice: class Notice {},
    normalizePath: p => p,
    requestUrl: async () => ({ status: 200, text: '' }),
  });
  vm.runInContext(combined, ctx);
  return mod.exports;
}

test('CET-4 catalog provides 18 papers (2023-12 to 2026-06) with isolated vault paths and IDs', () => {
  const api = loadCetContext();
  assert.equal(api.CET4_CATALOG.length, 18);
  assert.equal(api.CET6_CATALOG.length, 15);
  assert.equal(api.ALL_EXAM_CATALOG.length, 33);

  const first4 = api.CET4_CATALOG[0];
  assert.equal(first4.id, 'cet4-202606-1');
  assert.equal(first4.examLevel, 'cet4');
  assert.equal(first4.url, 'https://eol.nju.edu.cn/cet4/papers/202606-1.html');
  assert.ok(first4.title.includes('四级真题'));

  assert.equal(api.findExamPaper('cet4-202312-3')?.examLevel, 'cet4');
  assert.equal(api.findExamPaper('202606-1')?.examLevel, 'cet6');
  assert.equal(api.examLevelOf('cet4-202512-2'), 'cet4');
  assert.equal(api.examLevelOf('202512-2'), 'cet6');

  const p4 = api.cet6VaultPaths('词屿', 'cet4');
  const p6 = api.cet6VaultPaths('词屿', 'cet6');
  assert.equal(p4.papersFolder, '词屿/四级题库/历年真题');
  assert.equal(p4.audioFolder, '词屿/四级题库/听力音频');
  assert.equal(p4.transcriptsFolder, '词屿/四级题库/听力原文');
  assert.equal(p6.papersFolder, '词屿/六级题库/历年真题');
});
