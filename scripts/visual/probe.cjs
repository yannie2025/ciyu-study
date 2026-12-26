'use strict';

// All probes mount the shipping UI and CSS. The preview only supplies fixture data,
// layout scaffolding and in-memory callbacks. No vault, network, or real profile.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const { expandSelectors } = require('../style-anchors.cjs');
const { assertCssBudget } = require('../css-budget.cjs');
const { findChrome } = require('../chrome-probe.cjs');
const { extractPublishedUi, rewritePreviewFixture } = require('./fixture-loader.cjs');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root,name), 'utf8');
const log = (...items) => console.log(...items.map(x => typeof x === 'string' ? x : JSON.stringify(x)));
const source = read('dist/ciyu-study/main.js');
const shippingCss = read('dist/ciyu-study/styles.css');
assertCssBudget(shippingCss);
const prefix = extractPublishedUi(source);
const mock = rewritePreviewFixture(read('preview/main.ts'));
const js = prefix + '\n' + esbuild.buildSync({
  stdin: {
    contents: mock + '\nObject.assign(window,{P:{sidebarState,sidebarHandle,listeningState,mainListeningHandle,applyGlassPreferences,syncAll}});',
    resolveDir: path.join(root,'preview'), loader: 'ts',
  },
  bundle: true, write: false, outfile: 'fixtures.js', format: 'iife',
}).outputFiles.find(x => x.path.endsWith('.js')).text;
const css = read('preview/preview.css') + '\n' + shippingCss;
const referenceCss = expandSelectors(shippingCss);

function findBrowser() {
  return findChrome({ requireBrowser: true });
}

// Use a private debugging pipe. An unexpected browser exit or stalled CDP command
// must fail the gate, even if the process was waiting on its last assertion.
let child, session, seq = 0;
const pending = new Map();
const errors = [];
let disconnected;
function rejectAll(error) {
  disconnected = error;
  for (const job of pending.values()) job.reject(error);
  pending.clear();
}
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (disconnected) return reject(disconnected);
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error('CDP timeout ' + method));
    }, 25000);
    pending.set(id, {
      resolve: value => { clearTimeout(timer); resolve(value); },
      reject: error => { clearTimeout(timer); reject(error); },
    });
    const msg = JSON.stringify({id,method,params,sessionId:session});
    child.stdio[3].write(msg + '\0');
  });
}
function receive(stream) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const packet = JSON.parse(buffer.slice(0,end));
      buffer = buffer.slice(end+1);
      const job = pending.get(packet.id);
      if (job) {
        pending.delete(packet.id);
        if (packet.error) job.reject(Error(JSON.stringify(packet.error)));
        else job.resolve(packet.result);
      } else if (packet.method === 'Runtime.exceptionThrown') {
        const detail = packet.params.exceptionDetails;
        errors.push(detail.exception?.description || detail.text);
      }
    }
  });
}
async function run(expression) {
  const resp = await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if (resp.exceptionDetails) throw Error(resp.exceptionDetails.exception?.description || resp.exceptionDetails.text);
  return resp.result?.value;
}
const ex = fn => run('(' + fn.toString() + ')()');

async function execute(fn) {
  const binary = findBrowser();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ciyu-check-'));
  try {
    child = spawn(binary, [
      '--headless=new','--disable-gpu','--force-color-profile=srgb',
      '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
      '--use-mock-keychain','--password-store=basic','--disable-features=MacKeychainMigration',
      '--remote-debugging-pipe','--no-first-run','--no-default-browser-check','--disable-background-networking',
      '--disable-popup-blocking','--user-data-dir=' + dir,
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ], {stdio:['ignore','ignore','ignore','pipe','pipe']});
    const closed = new Promise(resolve => {
      child.once('close', code => { rejectAll(Error('Chrome closed unexpectedly ' + code)); resolve(); });
    });
    child.on('error', rejectAll);
    child.stdio[3].on('error', rejectAll);
    child.stdio[4].on('error', rejectAll);
    receive(child.stdio[4]);
    try {
      const {targetId} = await call('Target.createTarget',{url:'about:blank'});
      session = (await call('Target.attachToTarget',{targetId,flatten:true})).sessionId;
      await call('Runtime.enable');
      await call('Network.enable');
      await call('Network.setBlockedURLs',{urls:['http://*','https://*']});
      log(await run('navigator.userAgent'));
      await fn();
      assert.deepEqual(errors,[],'Uncaught errors in the mounted UI');
      log('PASS',path.basename(process.argv[1]));
    } catch (error) {
      if (session && child.exitCode === null && child.signalCode === null) {
        try {
          const {data} = await call('Page.captureScreenshot',{format:'png'});
          fs.writeFileSync('failure-' + path.basename(process.argv[1],'.cjs') + '.png', Buffer.from(data,'base64'));
        } catch { /* retain the primary error */ }
      }
      throw error;
    } finally {
      if (child.stdio[3].writable) child.stdio[3].end(JSON.stringify({id:++seq,method:'Browser.close'})+'\0');
      const timer = setTimeout(() => child.kill('SIGKILL'),3000);
      await closed;
      clearTimeout(timer);
    }
  } finally {
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});
  }
}
const main = fn => execute(fn).catch(e => { console.error(e); process.exitCode = 1; });

async function open(tab='lookup',theme='light',w=320,touch=false) {
  await call('Page.navigate',{url:'about:blank'});
  await call('Emulation.setDeviceMetricsOverride',{width:1400,height:900,deviceScaleFactor:1,mobile:false});
  await call('Emulation.setTouchEmulationEnabled',{enabled:touch,maxTouchPoints:5});
  const search = '?clean=1&tab='+tab+'&sidebar='+(w+1)+'&theme='+theme+'&stage=listening&reducedMotion=true';
  await run("document.head.replaceChildren();document.body.replaceChildren();document.body.appendChild(document.createElement('div')).id='preview-app';document.head.appendChild(document.createElement('style')).textContent="+JSON.stringify(css)+";window.__CIYU_PREVIEW_SEARCH__="+JSON.stringify(search)+";void 0");
  await run(js);
  await ex(async () => {
    window.q = s => document.querySelector(s);
    window.qa = s => [...document.querySelectorAll(s)];
    window.st = getComputedStyle.bind(window);
    window.delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    window.side = q('.pv-sidebar-slot .ciyu-sidebar');
    window.vis = s => qa(s).filter(e => e.getClientRects().length);
    window.r = e => e.getBoundingClientRect();
    await document.fonts.ready;
    await delay(220);
  });
}
async function key(k) {
  for (const type of ['keyDown','keyUp']) {
    await call('Input.dispatchKeyEvent',{type,text:type==='keyDown'?(k==='Enter'?'\r':' '):'',
      key:k,code:k===' '?'Space':k,windowsVirtualKeyCode:k==='Enter'?13:32});
  }
  await run('delay(250)');
}
module.exports = {findBrowser,main,open,key,ex,log,run,call,assert,referenceCss,shippingCss,read};
