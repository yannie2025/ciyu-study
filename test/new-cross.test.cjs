const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { tmpdir } = require('node:os');
const { dumpChrome, findChrome } = require('../scripts/chrome-probe.cjs');
const root = path.resolve(__dirname, '..');

test('NEW-001: all application, preview, test and build code avoids realm-bound DOM constructors', () => {
  const forbidden = /\binstanceof\s+(?:HTML\w*|SVG\w*|Node|Element|Document|Window)\b/;
  const hits = [];
  for (const dir of ['src','scripts','test','preview','dist/ciyu-study','ciyu-promo']) {
    const base = path.join(root, dir);
    if (dir === 'ciyu-promo' && !fs.existsSync(base)) continue;
    for (const file of fs.readdirSync(base, {recursive: true})) {
      if (!/\.(?:[cm]?[jt]sx?|html)$/.test(file) || file.split(path.sep).includes('node_modules')) continue;
      const code = fs.readFileSync(path.join(base, file), 'utf8');
      if (!forbidden.test(code)) continue;
      if (file.endsWith('.html')) { hits.push(dir+'/'+file); continue; }
      // Ignore explanatory comments, including in historical regression tests.
      const ts = require('typescript');
      const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
      function walk(node) {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
            forbidden.test('instanceof ' + node.right.getText(tree))) hits.push(dir + '/' + file + '@' + node.getStart(tree));
        ts.forEachChild(node, walk);
      }
      walk(tree);
    }
  }
  assert.deepEqual(hits, []);
});

// This function executes inside Chromium, with the shipping JS and CSS.
async function measure() {
  const frame = document.body.appendChild(document.createElement('iframe'));
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  const rates = [];
  const state = {
    activeTab: 'review', dueTodayCount: 1, connectionStatus: 'connected',
    preferences: { liquidGlass:false, reducedMotion:true, reducedTransparency:false },
    lookup:{query:'',status:'empty',suggestions:[],recentQueries:[]},
    vocabulary:{items:[],searchQuery:'',dueTodayCount:1}, archive:{groups:[]},
    settings:{endpoint:'', connectionStatus:'connected', models:[], selectedModelId:'',
      download:{status:'idle'}, translationTest:{status:'idle'},preferences:{liquidGlass:false,reducedMotion:true}},
    review:{status:'active', mode:'word', currentIndex:0, totalCount:1, revealed:true,
      currentCard:{id:'c',word:'ocean',meaningZh:'海洋',intervals:{easy:'4d',good:'1d',hard:'12h',again:'10m'}}},
  };
  const owner = {
    plugin:{modelUi:{callbacks:()=>({})}}, lookupSession:{callbacks:()=>({})},
    refresh() {
      state.review = {...state.review, revealed:this.revealed};
      this.handle.update({...state});
    },
  };
  const {onReveal} = StudyView.prototype.callbacks.call(owner).review;
  const handle = owner.handle = CiyuUI.createCiyuSidebar(state,{review:{onReveal,onRate:(_,r)=>rates.push(r)}});
  doc.body.appendChild(handle.element);
  handle.syncDocument();
  const pen = [];
  for (const tag of ['input','textarea']) {
    const input = handle.element.appendChild(doc.createElement(tag));
    input.setAttribute('inputmode','text');
    for (const type of ['pointerdown','pointercancel']) {
      input.dispatchEvent(new win.PointerEvent(type, {bubbles:true,pointerType:'pen'}));
      pen.push([input.getAttribute('inputmode'),input.readOnly]);
    }
  }
  const btn = handle.element.querySelector('.ciyu-rating-grid button');
  btn.focus();
  const focused = doc.activeElement === btn;
  const dialog = doc.body.appendChild(doc.createElement('div'));
  dialog.className = 'modal-container';
  await Promise.resolve();
  const blurred = doc.activeElement !== btn;
  btn.click();
  const blocked = rates.length === 0;
  dialog.remove();
  btn.click();
  const afterClick = rates.splice(0);
  const now = Date.now;
  const sequences = [];
  try {
    let time = now();
    Date.now = () => time;
    for (const key of ['Enter',' ']) {
      owner.revealed = false;
      owner.refresh();
      handle.element.setAttribute('tabindex','-1');
      handle.element.focus();
      const press = () => doc.activeElement.dispatchEvent(new win.KeyboardEvent('keydown',{
        key, code:key === ' ' ? 'Space' : 'Enter', bubbles:true, cancelable:true,
      }));
      press();
      const toolbar = doc.activeElement.classList.contains('ciyu-rating-grid');
      time += 55;
      press();
      const early = rates.splice(0);
      time += 305;
      press();
      sequences.push({toolbar,early,late:rates.splice(0)});
    }
  } finally {
    Date.now = now;
    handle.destroy();
  }

  const active = new Set();
  for (const w of [window,win]) {
    w.MutationObserver = class extends w.MutationObserver {
      observe(...args) { super.observe(...args); active.add(this); }
      disconnect() { super.disconnect(); active.delete(this); }
    };
  }
  const opts = {colorTheme:'obsidian',liquidGlass:false,reducedMotion:true};
  const pref = JSON.stringify(opts);
  const host = document.createElement('div');
  host.className = 'ciyu-ui cyu';
  host.style.transition = 'none';
  for (let i=0; i<100; i++) {
    (i%2 ? doc : document).body.appendChild(host);
    CiyuUI.applyGlassPreferences(host, opts);
  }
  const watching = active.size;
  CiyuUI.disposeGlassPreferences(host);
  const residual = active.size;
  document.body.appendChild(host);
  const buttons = ['ciyu-btn ciyu-btn--primary','ciyu-hub-flow-cta','ciyu-mini-btn ciyu-mini-btn--accent'].map(cls => {
    const b = host.appendChild(document.createElement('button'));
    b.className = cls;
    b.style.transition = 'none';
    b.textContent = 'Test';
    return b;
  });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  function lum(...colors) {
    ctx.clearRect(0,0,1,1);
    for (const color of colors) {
      ctx.fillStyle = color;
      ctx.fillRect(0,0,1,1);
    }
    const [r,g,b] = Array.from(ctx.getImageData(0,0,1,1).data).map(v => v/255)
      .map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
    return .2126*r + .7152*g + .0722*b;
  }
  function contrast(b) {
    const s = getComputedStyle(b);
    const layers = [getComputedStyle(host).backgroundColor,s.backgroundColor];
    const stops = s.backgroundImage === 'none' ? ['transparent'] :
      s.backgroundImage.match(/rgba?\([^)]+\)|color\([^)]+\)/g);
    return Math.min(...stops.map(stop => {
      const bg = lum(...layers,stop), fg = lum(...layers,stop,s.color);
      return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);
    }));
  }
  const rows = [];
  for (const [dark,colors] of [
    [false,['#ffee00','#f6e58d','rgba(255,238,0,0.85)','color(display-p3 1 0.95 0)','oklch(0.95 0.2 105)','#ffee00']],
    [true,['#ffee00','#1e272e']],
  ]) {
    document.body.className = dark ? 'theme-dark' : 'theme-light';
    host.style.setProperty('--background-primary', dark ? '#1a1c20' : '#fff');
    host.style.backgroundColor = 'var(--background-primary)';
    host.style.setProperty('--interactive-accent-hover','var(--interactive-accent)');
    host.style.setProperty('--text-on-accent','#fff');
    host.style.setProperty('--text-accent','var(--interactive-accent)');
    for (const [i,color] of colors.entries()) {
      host.style.setProperty('--interactive-accent',color);
      if (i === 0) CiyuUI.applyGlassPreferences(host,opts);
      await Promise.resolve();
      const get = k => getComputedStyle(host).getPropertyValue('--ciyu-'+k).trim();
      rows.push({dark,color,surface:getComputedStyle(host).backgroundColor,solid:get('reading-bg-solid'),text:getComputedStyle(buttons[2]).color,bg:get('cta-bg'),hover:get('cta-bg-hover'),ratios:buttons.map(contrast),
        preserved:host.style.getPropertyValue('--interactive-accent') === color});
    }
  }
  const gray = [];
  for (const [paper,accent] of [['#787878','#151515'],['#707070','#ffcc00'],['#888888','#5e5e5e']]) {
    host.style.setProperty('--background-primary',paper);
    host.style.setProperty('--interactive-accent',accent);
    await Promise.resolve();
    gray.push(buttons.map(contrast));
  }
  const v = {
    items:[{id:'a',word:'apple',partOfSpeech:'n.',meaningZh:'苹果',dueToday:true,
        sourceSentence:'old',audioClip:{paperId:'one',startSec:1,endSec:5}},
      {id:'b',word:'banana',meaningZh:'香蕉',partOfSpeech:'n.',dueToday:false}],
    dueTodayCount:1,searchQuery:'',
  };
  const cross={deleted:[],gray};
  const pending=new Map();
  const vocab=CiyuUI.createVocabularyView(v,{
    onPlayAudioClip:clip=>cross.start=clip.startSec,
    onEditItem:(_,d)=>cross.edit=d.sourceSentence,
    onAddItem:d=>cross.add=d,
    onDeleteItemsBatch:ids=>cross.deleted.push(ids),
    onAutoFillDraft:w=>new Promise(resolve=>pending.set(w,resolve)),
  });
  doc.body.appendChild(vocab.element);
  const q=sel=>vocab.element.querySelector(sel);
  const button=text=>Array.from(vocab.element.querySelectorAll('button')).find(b=>b.textContent===text);
  const search=q('input[type="search"]');
  search.focus();
  search.value='oce';
  search.dispatchEvent(new win.Event('input',{bubbles:true}));
  vocab.update({...v,items:[{...v.items[0],sourceSentence:'new',
    audioClip:{paperId:'one',startSec:10,endSec:12}},v.items[1]]});
  cross.search=search.value;
  q('button[data-vocab-clip-id]').click();
  q('[aria-label="编辑 apple"]').click();
  q('form').requestSubmit();
  await Promise.resolve();
  q('[aria-label="添加生词"]').click();
  const word=q('form input');
  for(const term of ['first','second']) {
    word.value=term;
    word.dispatchEvent(new win.Event('input',{bubbles:true}));
    word.dispatchEvent(new win.Event('blur'));
  }
  const manual=q('input[placeholder="n. / adj."]');
  manual.value='vt.';
  manual.dispatchEvent(new win.Event('input',{bubbles:true}));
  pending.get('first')({meaningZh:'第一',phonetic:'A'});
  await Promise.resolve();
  pending.get('second')({meaningZh:'第二',phonetic:'B',partOfSpeech:'n.'});
  await Promise.resolve();
  q('form').requestSubmit();
  await Promise.resolve();
  button('多选').click();
  const pick=q('.ciyu-batch-check');
  pick.click();
  cross.pressed=[pick.getAttribute('aria-pressed'),pick.getAttribute('aria-label')];
  button('已排期').click();
  cross.scope=q('.ciyu-vocab-batch-count').textContent;
  button('删除 (1)').click();
  cross.before=cross.deleted.length;
  q('.ciyu-vocab-batch-bar .ciyu-vocab-batch-actions button:last-child').click();
  vocab.destroy();
  CiyuUI.disposeGlassPreferences(host);
  return {cross,pen,focused,blurred,blocked,rates:afterClick,sequences,watching,residual,rows,unchanged:pref===JSON.stringify(opts)};
}

test('NEW-001/002/003/007: Chrome foreign pen, modal focus, host CTA contrast and 100 migrations', () => {
  const chrome = findChrome({ requireBrowser: true });
  const tmp = fs.mkdtempSync(path.join(tmpdir(),'ciyu-cross-'));
  const asset = file => pathToFileURL(path.join(root,'dist/ciyu-study',file)).href;
  try {
    const html = path.join(tmp,'index.html');
    fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="'+asset('styles.css')+'">'+
      '<body><script>window.module={exports:{}};window.require=id=>id!=="obsidian"?null:({Plugin:class{},ItemView:class{},PluginSettingTab:class{},Modal:class{},FuzzySuggestModal:class{},Notice:class{},Platform:{},normalizePath:p=>p});</script>'+
      '<script src="'+asset('main.js')+'"></script><script>window.onload=()=>('+measure.toString()+
      ')().then(v=>document.title=JSON.stringify(v),e=>document.title=JSON.stringify({error:String(e.stack)}))</script>');
    const output = dumpChrome(chrome,pathToFileURL(html).href);
    const result = JSON.parse(output.match(/<title>(.*?)<\/title>/s)?.[1] || '{}');
    assert.ok(result.rows,result.error || 'browser probe did not complete');
    console.log('NEW Chrome',JSON.stringify(result));
    const x=result.cross;
    assert.ok(x.gray.flat().every(v=>v>=4.5),JSON.stringify(x.gray));
    assert.deepEqual([x.search,x.start,x.edit],['oce',10,'new']);
    assert.deepEqual([x.add.word,x.add.meaningZh,x.add.phonetic,x.add.partOfSpeech],['second','第二','B','vt.']);
    assert.deepEqual(x.pressed,['true','取消选择 apple']);
    assert.match(x.scope,/隐藏 1/);
    assert.equal(x.before,0);
    assert.deepEqual(x.deleted,[['a']]);
    assert.deepEqual(result.pen,[['none',true],['text',false],['none',true],['text',false]]);
    assert.ok(result.focused && result.blurred && result.blocked && result.rates.length === 1);
    assert.deepEqual(result.sequences,Array(2).fill({toolbar:true,early:[],late:['good']}));
    assert.ok(result.watching === 1 && result.residual === 0 && result.unchanged);
    assert.equal(result.rows.length,8);
    for (const row of result.rows) {
      assert.equal(row.surface, row.dark ? 'rgb(26, 28, 32)' : 'rgb(255, 255, 255)');
      assert.ok(row.preserved && row.bg !== row.hover && row.bg !== '#0a62cc',row.color);
      assert.ok(row.ratios.every(v=>v>=4.5),JSON.stringify(row));
    }
    assert.equal(result.rows[5].bg,'#ffee00');
    assert.equal(new Set(result.rows.slice(0,5).map(r=>r.bg)).size,5);
  } finally {
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});

test('CROSS-009: token aliases keep fallback syntax, quoted text and URLs intact',()=>{
  const {applyTokenShortAliases}=require('../scripts/optimize-css.cjs');
  const input='.ciyu-ui .a{color:var(--ciyu-accent);background:var(--ciyu-accent);outline-color:var(--ciyu-accent);border-color:var(--ciyu-accent);fill:var(--ciyu-accent,red);content:"var(--ciyu-accent)";mask:url("var(--ciyu-accent)")}' ;
  const output=applyTokenShortAliases(input);
  assert.ok(output.includes('fill:var(--cy1,red)'));
  assert.ok(output.includes('content:"var(--ciyu-accent)"'));
  assert.ok(output.includes('mask:url("var(--ciyu-accent)")'));
});

test('CROSS-008: release inputs match project versions, license, notices and compressed resources',()=>{
  if (process.platform === 'darwin') require('../scripts/package.cjs').checkInputs();
  for (const file of ['manifest.json','LICENSE','THIRD-PARTY-NOTICES.txt','CHANGELOG.md']) {
    assert.deepEqual(fs.readFileSync(path.join(root,file)),fs.readFileSync(path.join(root,'dist/ciyu-study',file)));
  }
});
