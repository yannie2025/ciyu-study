'use strict';
const { page, snap } = require('./shots.cjs'), { main, ex, run, call, log, assert } = require('./probe.cjs'), fs = require('fs');
const rows = [];
function test(label, data, ok) { rows.push({ label, data, ok: !!ok }); if (!ok)
    log(label, data); }
const metrics = (w, h) => call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
async function keys(s, mode) {
    const j = await run('(' + (async (s) => {
        const host = s.startsWith('listening') || s.startsWith('section') || s.startsWith('narrow') ? work.querySelector('.ciyu-listening-view:not([hidden])') : side;
        const tabs = () => [...host.querySelectorAll('.ciyu-' + s + ' [role=tab]')];
        const n = tabs().length;
        if (!n || !r(tabs()[0]).width)
            return ['missing', s, n];
        const results = [];
        let i = tabs().findIndex(x => x.tabIndex === 0);
        tabs()[i].focus();
        for (const key of ['Home', 'ArrowRight', 'End', 'ArrowLeft', 'Home', 'ArrowLeft', 'ArrowRight']) {
            i = key === 'Home' ? 0 : key === 'End' ? n - 1 : (i + (key === 'ArrowLeft' ? -1 : 1) + n) % n;
            document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            await delay(95);
            const items = tabs(), t = items[i];
            const now = items.findIndex(x => x === document.activeElement);
            const valid = items.filter(x => x.tabIndex === 0).length === 1 && t?.tabIndex === 0 && items.filter(x => x.getAttribute('aria-selected') === 'true').length === 1 && t.getAttribute('aria-selected') === 'true' && now === i && items.every(x => host.contains(x.ownerDocument.getElementById(x.getAttribute('aria-controls'))));
            const lang = host.querySelectorAll('.ciyu-segment-zh').length, eng = host.querySelectorAll('.ciyu-segment-en').length;
            const txt = s === 'narrow-pane-switch' ? i === 1 ? eng && !lang : i === 2 ? eng && lang : true : s === 'listening-mode-seg' ? i === 0 ? !eng && !lang : i === 1 ? eng && !lang : eng && lang : true;
            if (!valid || !txt)
                results.push({ key, i, now, valid, eng, lang, mode: P.listeningState.transcriptMode, pane: P.listeningState.narrowPane });
        }
        return results;
    }).toString() + ')(' + JSON.stringify(s) + ')');
    test(mode + ' ' + s, j, !j.length);
}
async function motion(selector, mode) {
    for (const system of [false, true]) {
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: system ? 'reduce' : 'no-preference' }] });
        await run('P.sidebarState.preferences.reducedMotion=' + !system + ';P.syncAll();delay(160)');
        // Isolate media CSS by removing the redundant root flag mirrored by the real plugin.
        if (system)
            await run('(()=>{const root=q(' + JSON.stringify(selector) + ').closest(".ciyu-ui");root.classList.remove("ciyu-reduced-motion");root.dataset.reducedMotion="false"})()');
        const { root } = await call('DOM.getDocument'), { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector });
        if (!nodeId) {
            test(selector, null, false);
            continue;
        }
        for (const state of [['hover'], ['hover', 'active']]) {
            await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: state });
            await run("delay(185)");
            const v = await run('(()=>{const e=q(' + JSON.stringify(selector) + '),s=st(e);return [s.transform,s.transitionDuration,e.closest(".ciyu-ui").dataset.reducedMotion,r(e).height,matchMedia("(prefers-reduced-motion:reduce)").matches]})()');
            test(mode + ' ' + selector + ' ' + system + ' ' + state, v, v[0] === 'none' && v[1] === '0s' && v[3] > 0 && v[4] === system && v[2] === String(!system));
        }
        await call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
        if (system)
            await call('Emulation.setEmulatedMedia', { features: [] });
    }
}
main(async () => {
    await call('Page.bringToFront');
    await call('DOM.enable');
    await call('CSS.enable');
    for (const mode of ['light', 'dark']) {
        await page('vocabulary', mode, 320);
        await keys('vocab-seg', mode);
        const play = await ex(async () => {
            const get = () => { let btn = cx('vocab-meta .ciyu-audio-clip-pill'); return [r(sel('vocab-item')[1]).top, r(btn).width, r(btn).height, btn.getAttribute('aria-pressed'), st(btn).color, st(btn).backgroundColor]; };
            const s = P.sidebarState, rows = [];
            for (const p of [false, true, false]) {
                s.vocabulary = { ...s.vocabulary, items: s.vocabulary.items.map((it, i) => i ? it : { ...it, isPlayingAudioClip: p }) };
                P.syncAll();
                await delay(180);
                rows.push(get());
            }
            return rows;
        });
        test(mode + ' playing', play, play.every(x => x[0] === play[0][0] && x[1] === play[0][1] && x[4] === play[0][4] && x[5] === play[0][5]) && play[1][3] === 'true');
        await motion('.pv-sidebar-slot .ciyu-vocab-meta .ciyu-audio-clip-pill', mode);
        await run("cx('vocab-filter-right .ciyu-mini-btn').click();delay(180)");
        for (const touch of [false, true]) {
            await call('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: 5 });
            await run('delay(175)');
            const b = await ex(() => ['vocab-meta .ciyu-note-link', 'batch-check', 'vocab-meta .ciyu-audio-clip-pill'].map(c => { let x = cx(c), b = r(x); return [c, b.width, b.height, matchMedia('(pointer:coarse)').matches, x.contains(document.elementFromPoint(b.left + 3, b.top + b.height / 2))]; }));
            test(mode + ' hit ' + touch, b, b.every(x => Math.min(x[1], x[2]) >= (touch ? 36 : 24) && x[3] === touch && x[4]));
        }
        await page('review', mode);
        await keys('review-mode-seg', mode);
        await page('lookup', mode, 360);
        await motion('.pv-sidebar-slot .ciyu-cn-badge', mode);
        await run('window.originalBtn=cx("head-archive-btn"); originalBtn.focus();delay(80)');
        for (const w of [360, 320, 260])
            for (const h of [720, 600, 860]) {
                await metrics(1141 + w, h);
                await run('q(".pv-sidebar-slot").style.width="' + (w + 1) + 'px";delay(325)');
                const a = await ex(() => { const b = cx('head-archive-btn'), box = r(b); return [b === originalBtn, document.activeElement === b, sel('head-archive-btn').length, leaks(side), [box.top + 4, box.y + box.height / 2, box.bottom - 4].map(y => b.contains(document.elementFromPoint(box.x + box.width / 2, y))), r(side).width, box.y]; });
                test(mode + ' archive ' + w + 'x' + h, a, a[0] && a[1] && a[2] === 1 && !a[3].length && a[4].every(Boolean) && a[5] === w);
            }
        await page('listening', mode);
        await motion('.pv-main-slot .ciyu-listening-view:not([hidden]) .ciyu-play-btn', mode);
        await keys('section-tabs', mode);
        await keys('listening-mode-seg', mode);
        await metrics(681, 820);
        await run('delay(260)');
        await keys('narrow-pane-switch', mode);
    }
    assert.equal(rows.length, 58);
    fs.writeFileSync('edge.json', JSON.stringify(rows, null, 2));
    log('checked', rows.length, 'failed', rows.filter(x => !x.ok).length);
    assert.ok(rows.every(x => x.ok));
});
