'use strict';

const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { main, ex, run, call, assert, log } = require('./probe.cjs');
const { page, tabs } = require('./shots.cjs');
const { isSerifStack } = require('./fonts.cjs');
const { HOST_FIXTURES } = require('./host-fixtures.cjs');
const { MEASURE_HOST_PAGE_FN } = require('./host-metrics.cjs');

// Optional external application stylesheet is read only in this test process.
const externalHostCss = process.env.CIYU_HOST_CSS ? fs.readFileSync(process.env.CIYU_HOST_CSS, 'utf8') : null;

async function injectHost(cssText, order = 'host-first') {
  await run(`(() => {
    document.querySelectorAll('style[data-ciyu-host-fixture]').forEach(n => n.remove());
    const style = document.createElement('style');
    style.dataset.ciyuHostFixture = ${JSON.stringify(order)};
    style.textContent = ${JSON.stringify(cssText)};
    if (${JSON.stringify(order)} === 'plugin-first') document.head.appendChild(style);
    else document.head.prepend(style);
  })(); delay(180)`);
}

async function migrate() {
  const win = window.open('about:blank', '_blank', 'popup,width=430,height=800');
  if (!win) throw Error('Popup blocked');
  const doc = win.document;
  const parent = side.parentNode, next = side.nextSibling;
  const move = (dest, before = null) => {
    dest.insertBefore(dest.ownerDocument.adoptNode(side), before);
    P.sidebarHandle.syncDocument();
  };
  const key = (d, k) => d.dispatchEvent(new d.defaultView.KeyboardEvent('keydown', {
    key: k, code: k === ' ' ? 'Space' : 'Digit' + k, bubbles: true, cancelable: true,
  }));
  const details = {};
  try {
    for (const css of document.head.querySelectorAll('style')) doc.head.appendChild(doc.importNode(css, true));
    doc.body.className = 'theme-light';
    const slot = doc.createElement('div');
    slot.style.cssText = 'width:360px;height:700px;position:fixed;top:0;left:0';
    doc.body.appendChild(slot);
    move(slot);
    await delay(220);
    const sentence = side.querySelector('.ciyu-cloze-sentence');
    details.light = win.getComputedStyle(sentence).color;
    doc.body.className = 'theme-dark';
    await doc.fonts.ready;
    for (let i = 0; i < 20; i++) {
      await delay(80);
      if (win.getComputedStyle(sentence).color === 'rgb(245, 245, 247)') break;
    }
    details.dark = win.getComputedStyle(sentence).color;
    details.body = doc.body.className;
    details.anim = doc.getAnimations().map(a => a.transitionProperty).slice(0, 6);
    details.color = win.getComputedStyle(side).getPropertyValue('--ciyu-text-primary');
    details.owner = side.ownerDocument === doc && document.body.classList.contains('theme-light');
    details.serif = side.dataset.ciyuSerif === 'true' && win.getComputedStyle(sentence).fontFamily;
    details.width = side.getBoundingClientRect().width;
    side.focus();
    details.focus = doc.activeElement === side;
    key(document, ' ');
    await delay(80);
    details.oldIgnored = !P.sidebarState.review.revealed;
    key(doc, ' ');
    await delay(350);
    details.revealed = !!P.sidebarState.review.revealed;
    move(parent, next);
    await delay(270);
    side.focus();
    key(doc, '3');
    await delay(80);
    details.detachedIgnored = !P.sidebarState.review.summary;
    key(document, '3');
    await delay(250);
    details.graded = P.sidebarState.review.summary?.totalReviewed;
    return details;
  } finally {
    if (side.ownerDocument !== document) move(parent, next);
    win.close();
  }
}

async function checkPortalInPopout() {
  const win = window.open('about:blank', '_blank', 'popup,width=430,height=800');
  if (!win) throw Error('Popup blocked');
  const doc = win.document;
  const parent = side.parentNode, next = side.nextSibling;
  const move = (dest, before = null) => {
    dest.insertBefore(dest.ownerDocument.adoptNode(side), before);
    P.sidebarHandle.syncDocument();
  };
  try {
    for (const css of document.head.querySelectorAll('style')) doc.head.appendChild(doc.importNode(css, true));
    doc.body.className = 'theme-light';
    const slot = doc.createElement('div');
    slot.style.cssText = 'width:360px;height:700px;position:fixed;top:0;left:0';
    doc.body.appendChild(slot);
    move(slot);
    await delay(180);
    const badge = side.querySelector('.ciyu-cn-badge');
    badge.click();
    await delay(160);
    const backdrop = doc.querySelector('.ciyu-cn-popover-backdrop');
    const inPopupDoc = Boolean(backdrop && backdrop.ownerDocument === doc && !document.querySelector('.ciyu-cn-popover-backdrop'));
    P.sidebarState.preferences.reducedTransparency = true;
    P.syncAll();
    await delay(160);
    const syncedRt = backdrop?.dataset?.reducedTransparency === 'true';
    doc.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await delay(140);
    const closed = !doc.querySelector('.ciyu-cn-popover-backdrop');
    return { inPopupDoc, syncedRt, closed };
  } finally {
    P.sidebarState.preferences.reducedTransparency = false;
    P.syncAll();
    if (side.ownerDocument !== document) move(parent, next);
    win.close();
  }
}

main(async () => {
  await call('Page.bringToFront');
  await call('DOM.enable');
  await call('CSS.enable');
  const rows = [];
  const defaultCss = externalHostCss || HOST_FIXTURES[0].css;
  log(externalHostCss ? 'external stylesheet' : 'host fixture', createHash('sha256').update(defaultCss).digest('hex'));

  // 1) Original 8-row default host check (preserves exact existing coverage)
  for (const theme of ['light', 'dark']) {
    for (const tab of tabs) {
      await page(tab, theme);
      await injectHost(defaultCss, 'host-first');
      const metric = await run(`(${MEASURE_HOST_PAGE_FN})(${JSON.stringify(tab)})`);
      const row = { fixture: 'default', order: 'host-first', tab, theme, ...metric, serif: isSerifStack(metric.ff) };
      rows.push(row);
      log(row);
    }
  }

  // 2) Extended host fidelity matrix: typography, community-conflict (both CSS load orders!), and forced-colors focus
  const extraChecks = [];
  for (const fixture of HOST_FIXTURES.slice(1)) {
    if (fixture.forcedColors) {
      for (const theme of ['light', 'dark']) {
        await page('lookup', theme);
        await injectHost(fixture.css, 'host-first');
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
        await run('delay(120)');
        for (const sel of ['.pv-sidebar-slot .ciyu-seg-btn', '.pv-sidebar-slot .ciyu-search-capsule input.ciyu-search-input']) {
          const { root } = await call('DOM.getDocument');
          const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
          await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
          await run('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
          const focus = await run(`(()=>{const s=st(q(${JSON.stringify(sel)}));return {outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth}})()`);
          await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
          extraChecks.push({ fixture: fixture.id, theme, sel, ...focus });
          assert.equal(focus.outlineStyle, 'solid', `forced-colors ${theme} ${sel} must keep visible outline`);
          assert.equal(focus.outlineWidth, '2px', `forced-colors ${theme} ${sel} must keep 2px outline`);
        }
        await call('Emulation.setEmulatedMedia', { features: [] });
      }
      continue;
    }
    for (const order of ['host-first', 'plugin-first']) {
      for (const theme of ['light', 'dark']) {
        for (const tab of ['lookup', 'review']) {
          await page(tab, theme);
          await injectHost(fixture.css, order);
          const metric = await run(`(${MEASURE_HOST_PAGE_FN})(${JSON.stringify(tab)})`);
          const rec = { fixture: fixture.id, order, tab, theme, ...metric, serif: isSerifStack(metric.ff) };
          extraChecks.push(rec);
          assert.ok(rec.visible && rec.serif && rec.over <= 1 && parseFloat(rec.font) >= 12 && rec.width > 0, JSON.stringify(rec));
          assert.ok(rec.contrast >= 4.5, `Host conflict contrast < 4.5: ${JSON.stringify(rec)}`);
          assert.deepEqual(rec.leaks, [], `Host conflict leaks: ${JSON.stringify(rec)}`);
        }
      }
    }
  }

  // 3) Real independent Popout window migration + Portal document sync
  await page('review', 'light');
  await injectHost(defaultCss, 'host-first');
  const popout = await ex(migrate);
  log(popout);

  await page('lookup', 'light');
  await injectHost(defaultCss, 'host-first');
  const portalSync = await ex(checkPortalInPopout);
  log('portalPopout', portalSync);

  fs.writeFileSync('host.json', JSON.stringify({ rows, extraChecks, popout, portalSync }, null, 2));
  assert.equal(rows.length, 8);
  for (const row of rows) {
    assert.ok(row.visible && row.serif && row.over <= 1 && parseFloat(row.font) >= 12 && row.width > 0 && row.contrast >= 4.5);
    assert.deepEqual(row.leaks, []);
  }
  assert.ok(popout.owner && popout.serif && isSerifStack(popout.serif) && popout.focus && popout.width === 360);
  assert.equal(popout.light, 'rgb(28, 28, 30)');
  assert.equal(popout.dark, 'rgb(245, 245, 247)');
  assert.ok(popout.oldIgnored && popout.revealed && popout.detachedIgnored);
  assert.equal(popout.graded, 1);
  assert.ok(portalSync.inPopupDoc && portalSync.syncedRt && portalSync.closed, JSON.stringify(portalSync));
});
