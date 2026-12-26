'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { optimizeMinifiedCss } = require('../scripts/optimize-css.cjs');
const { patchClasses, styleAnchors, anchors, expandSelectors } = require('../scripts/style-anchors.cjs');
const { assertCssBudget, limit } = require('../scripts/css-budget.cjs');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');

test('Build and package enforce the decimal UTF-8 budget, including its boundary', () => {
  assert.equal(limit,385000);
  assert.equal(assertCssBudget('词'.repeat(128333)+'x'),385000);
  assert.throws(() => assertCssBudget('词'.repeat(128333)+'xx'),/385001/);
  assert.throws(() => assertCssBudget(Buffer.alloc(0)),/outside/);
  assertCssBudget(read('dist/ciyu-study/styles.css'));
  assert.match(read('scripts/package.cjs'),/assertCssBudget\(/);
});

test('Only el() class arguments receive an extra token, including conditional branches', () => {
  const seen = new Set();
  const input = "el('div', a ? 'ciyu-liquid-lens' : 'x ciyu-vocab-list');q('.ciyu-liquid-lens')";
  const expected = input.replace("lens'", "lens "+anchors.get('ciyu-liquid-lens')+"'")
    .replace("list'", "list "+anchors.get('ciyu-vocab-list')+"'");
  assert.equal(patchClasses('card.ts',input,seen),expected);
  assert.equal(seen.size,2);
  assert.equal(patchClasses('card.ts',"el('div','ciyu-liquid-lens-alt')",seen),"el('div','ciyu-liquid-lens-alt')");
});

test('Reserved markers, untracked assignments and missing creators fail closed', () => {
  for (const code of ["node.classList.add('ciyu-liquid-lens')","el('p', 'ciyu-vocab-list' + x)",
    "el('div', `ciyu-vocab-list ${x}`)", "x='cy_00'"]) {
    assert.throws(() => patchClasses('card.ts',code,new Set()),/Unverified|Reserved/);
  }
  assert.throws(() => styleAnchors().selectors(''),/Missing el/);
  assert.throws(() => styleAnchors().selectors("x='cy_01'"),/Reserved JS/);
  assert.throws(() => optimizeMinifiedCss('.cy_00{color:red}', {compactSelector:s=>s}),/Reserved CSS/);
});

test('CSS round trip preserves nesting, declaration strings and order, and rejects lossy rewrites', () => {
  const input = '@media (min-width:1px){.ciyu-vocab-list:is(.a,.b){content:".ciyu-vocab-list"}}';
  const replace = sel => sel.replace('.ciyu-vocab-list','.'+anchors.get('ciyu-vocab-list'));
  const compact = optimizeMinifiedCss(input, { compactSelector:replace, expandSelectors });
  assert.match(compact,/\.cy_[\da-z]{2}:is/);
  assert.match(compact,/content:"\.ciyu-vocab-list"/);
  assert.equal(expandSelectors(compact), optimizeMinifiedCss(input));
  assert.throws(() => optimizeMinifiedCss(input,{compactSelector:()=>'.other',expandSelectors}),/round trip/);
  assert.throws(() => expandSelectors('.cy_zz{color:red}'),/Unknown CSS anchor/);
});

test('Bundled selectors are reversible and each marker has a public DOM spelling', () => {
  const css = read('dist/ciyu-study/styles.css'), js = read('dist/ciyu-study/main.js');
  const reverse = new Map([...anchors].map(([k,v])=>[v,k]));
  const used = new Set(css.match(/(?<=\.)cy_[a-z0-9]{2}\b/g));
  assert.equal(anchors.size,reverse.size);
  assert.deepEqual(used,new Set(reverse.keys()));
  for (const short of used) {
    assert.ok(js.includes(reverse.get(short)) && js.includes(short),short);
  }
  const expanded = css.replace(/\.cy_[a-z0-9]{2}\b/g, m=>'.'+reverse.get(m.slice(1)));
  assert.ok(expanded.length>css.length);
  assert.doesNotMatch(expanded, /(?:undefined|\.cy_[a-z0-9]{2}\b)/);
});

test('Public test, release and local packaging all require the browser runner', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.match(scripts.test,/npm run test:unit && node scripts\/visual\/run\.cjs/);
  assert.match(scripts['test:unit'],/node --test/);
  assert.match(scripts['test:visual'],/node scripts\/visual\/run\.cjs/);
  assert.match(scripts.package,/test:visual && node scripts\/package\.cjs/);
  assert.match(scripts.verify,/typecheck && npm run preview:build && npm test/);
  assert.match(read('.github/workflows/release.yml'),/npm run verify[\s\S]+node scripts\/package\.cjs/);
});
