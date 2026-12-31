'use strict';

const fs = require('node:fs');
const { design } = require('./design.cjs');
const baseline = require('./design.json');
const { page, tabs } = require('./shots.cjs');
const { main, run, ex, call, read, referenceCss, shippingCss, log, assert } = require('./probe.cjs');
const { anchors } = require('../style-anchors.cjs');

async function capture(clip) {
  await ex(async () => {
    await document.fonts.ready;
    await delay(400);
    for (const anim of document.getAnimations()) {
      if (anim.playState === 'running') {
        anim.pause();
        anim.currentTime = Number.isFinite(anim.effect.getTiming().iterations) ? anim.effect.getComputedTiming().endTime : 0;
      }
    }
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  // Wait for two identical composited frames, never a best-of-N match.
  let previous;
  for (let i = 0; i < 5; i++) {
    const { data } = await call('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:false});
    if (data === previous) return Buffer.from(data,'base64');
    previous = data;
    await run('delay(180)');
  }
  throw Error('No stable screenshot for '+JSON.stringify(clip));
}

function audit(tab, pairs) {
  const missing = [];
  let matched = 0;
  for (const [original, alias] of pairs) {
    for (const node of document.querySelectorAll('.'+original+',.'+alias)) {
      if (node.classList.contains(original) !== node.classList.contains(alias)) missing.push(original);
      else matched++;
    }
  }
  const root = tab === 'listening' ? work : side;
  const box = r(root);
  const selectors = {
    lookup: 'headword', vocabulary: 'vocab-word', review: 'cloze-sentence', listening: 'segment-en',
  };
  const target = root.querySelector('.ciyu-'+selectors[tab]);
  const style = st(target);
  return {
    missing: [...new Set(missing)], matched, size: style.fontSize, color: style.color,
    weight: style.fontWeight, line: style.lineHeight, spacing: style.letterSpacing,
    visible: !!target.getClientRects().length,
    clip: { x:Math.round(box.x),y:Math.round(box.y),width:Math.round(box.width),height:Math.round(box.height),scale:1 },
  };
}

main(async () => {
  await call('Page.bringToFront');
  // The baseline assumes no OS overrides. The matrix and edge probes exercise reduced settings.
  await call('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-reduced-motion', value: 'no-preference' },
    { name: 'prefers-reduced-transparency', value: 'no-preference' },
  ] });
  const rows = [];
  const shipping = read('preview/preview.css')+'\n'+shippingCss+'\n/*ciyu-shipping*/';
  const reference = read('preview/preview.css')+'\n'+referenceCss+'\n/*ciyu-expanded*/';
  for (const theme of ['light','dark']) for (const tab of tabs) {
    await page(tab,theme);
    const info = await run('('+audit.toString()+')('+JSON.stringify(tab)+','+JSON.stringify([...anchors])+')');
    // Apply shipping and expanded stylesheets symmetrically so Chromium tears down finished
    // enter-animation layers identically before both strict byte-for-byte screenshot captures.
    await run('document.querySelector("head style").textContent='+JSON.stringify(shipping)+';void 0');
    const before = await capture(info.clip);
    const computed = await run('('+design.toString()+')('+JSON.stringify(tab)+')');
    assert.deepEqual(computed,baseline[tab+'-'+theme], 'Design regression '+tab+' '+theme);
    await run('document.querySelector("head style").textContent='+JSON.stringify(reference)+';void 0');
    const after = await capture(info.clip);
    const equal = before.equals(after);
    if (!equal) {
      fs.writeFileSync(tab+'-'+theme+'-shipping.png',before);
      fs.writeFileSync(tab+'-'+theme+'-expanded.png',after);
    }
    const row = {tab,theme,...info,equal, samples:Object.keys(computed).length};
    log(row);
    rows.push(row);
  }
  fs.writeFileSync('pixels.json',JSON.stringify(rows,null,2));
  assert.equal(rows.length,8);
  for (const row of rows) {
    assert.deepEqual(row.missing,[]);
    assert.ok(row.visible && row.matched>0 && row.equal,'Rendering mismatch '+row.tab+' '+row.theme);
  }
});
