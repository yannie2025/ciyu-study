'use strict';
const { main, run, call, ex, assert, log } = require('./probe.cjs');
const { page, snap, tabs } = require('./shots.cjs');
const { isSerifStack } = require('./fonts.cjs');
const fs = require('node:fs');
const result = [];
main(async () => {
    await call('Page.bringToFront');
    for (const mode of ['light', 'dark'])
        for (const t of tabs) {
            await call('Emulation.setEmulatedMedia', { features: [] });
            await page(t, mode);
            await snap(t, mode);
            await run('q(".pv-sidebar-slot").style.transition="none"; void 0');
            for (const reduced of [false, true]) {
                await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: reduced ? 'reduce' : 'no-preference' }, { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
                await run('Object.assign(P.sidebarState.preferences,{reducedTransparency:' + reduced + ',reducedMotion:' + reduced + '});P.syncAll();delay(120)');
                const widths = t === 'listening' ? [320, 390, 600, 639, 640, 768, 919, 920, 959, 960, 1024, 1140, 1280] : [259, 260, 261, 279, 280, 281, 299, 300, 319, 320, 321, 339, 340, 341, 360, 390, 768];
                for (const width of widths) {
                    if (t === 'listening')
                        await call('Emulation.setDeviceMetricsOverride', { width: 361 + width, height: 860, deviceScaleFactor: +process.env.SCALE || 1, mobile: false });
                    else
                        await run('q(".pv-sidebar-slot").style.width="' + (width + 1) + 'px"');
                    const rec = await run('(' + (async (t) => {
                        await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
                        const root = t === 'listening' ? work : side;
                        const pick = ({ lookup: '.ciyu-headword', review: '.ciyu-cloze-sentence', vocabulary: '.ciyu-vocab-word', listening: '.ciyu-segment-en' })[t], target = root.querySelector(pick);
                        const visible = x => x.getClientRects().length && !x.closest('[inert]') && r(x).width && r(x).height && st(x).visibility !== 'hidden';
                        const trunc = Array.from(root.querySelectorAll('.ciyu-result-tab-btn,.ciyu-result-tab-btn .ciyu-result-tab-label,.ciyu-headword,.ciyu-hero-encounter-quote,.ciyu-vocab-word,.ciyu-vocab-meaning,.ciyu-cloze-sentence,.ciyu-question-stem,.ciyu-option-en,.ciyu-segment-en,.ciyu-section-tab')).filter(x => visible(x) && ((x.scrollWidth > x.clientWidth + 2 && x.clientWidth > 0) || (x.scrollHeight > x.clientHeight + 2 && x.clientHeight > 0) || parseFloat(st(x).fontSize) < 12)).map(x => x.className).slice(0, 5);
                        const tools = Array.from(root.querySelectorAll('.ciyu-head-archive-btn,.ciyu-apple-text-btn,.ciyu-speech-btn,.ciyu-phonetic-row button,.ciyu-result-tab-btn,.ciyu-vocab-item button,.ciyu-section-tab,.ciyu-group-pill,.ciyu-apple-audio-pill,.ciyu-play-btn,.ciyu-review-reveal-btn')).filter(visible);
                        const intersect = tools.flatMap((a, i) => tools.slice(i + 1).flatMap(b => {
                            const x = r(a), y = r(b);
                            return Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1 ? [[a.className, b.className]] : [];
                        }));
                        const surface = root.querySelector({ lookup: '.ciyu-result-reading', vocabulary: '.ciyu-vocab-list', review: '.ciyu-flashcard', listening: '.ciyu-transcript-card' }[t]);
                        const bar = root.querySelector({ lookup: '.ciyu-search-capsule', vocabulary: '.ciyu-vocab-list', review: '.ciyu-review-mode-seg', listening: '.ciyu-audio-bar' }[t]);
                        return { actual: r(root).width, over: root.scrollWidth - root.clientWidth, cut: leaks(root), trunc, intersect, px: target && st(target).fontSize, ff: target && st(target).fontFamily, paper: surface && st(surface).backgroundColor, blur: bar && st(bar).backdropFilter, top: t === 'listening' ? Math.round(r(cx('question-card')).y) : null };
                    }).toString() + ')(' + JSON.stringify(t) + ')');
                    result.push({ t, mode, reduced, width, ...rec });
                }
            }
            log(t, mode, result.length);
        }
    assert.equal(result.length, 256);
    function typography({ t, width, px, ff }) {
        const expected = { lookup: width <= 280 ? 20 : width <= 340 ? 23 : 31,
            review: Math.max(17, Math.min(23, width * .064)), vocabulary: 21, listening: 17 }[t];
        return isSerifStack(ff) && Math.abs(parseFloat(px) - expected) < .01;
    }
    const bad = result.filter(r => !typography(r) || r.width !== r.actual || r.over > 1 || r.cut.length || r.trunc.length || r.intersect.length || r.reduced && r.blur && r.blur !== 'none');
    fs.writeFileSync('matrix.json', JSON.stringify(result, null, 2));
    log('checked', result.length, 'issues', bad.length);
    if (bad.length)
        log(bad.slice(0, 2));
    assert.equal(bad.length, 0);
});
