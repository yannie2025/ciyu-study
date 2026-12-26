'use strict';
const { page } = require('./shots.cjs'), { main, run, ex, call, key, log, assert } = require('./probe.cjs');
const metrics = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
main(async () => {
    await call('Page.bringToFront');
    let fails = 0, total = 0;
    function check(tag, res, ok) { total++; log(tag, res, !!ok); if (!ok)
        fails++; }
    for (const mode of ['light', 'dark']) {
        for (const w of [360, 320, 260]) {
            await page('review', mode, w);
            await metrics(w + 1141, 680);
            await ex(async () => { let s = P.sidebarState; s.review = { ...s.review, currentCard: { ...s.review.currentCard, maskedSentence: 'The city needs a more _____ way to power its homes.', phonetic: '/səˈsteɪ.nə.bəl/', contextSourceLabel: '初遇原句' } }; P.syncAll(); document.activeElement.blur(); await delay(280); });
            const ax = await call('Accessibility.getPartialAXTree', { objectId: (await call('Runtime.evaluate', { expression: 'cx("flashcard")' })).result.objectId });
            const label = ax.nodes[0].name?.value;
            check('AX ' + mode + w, label, label && !label.includes('sustainable'));
            await key(' ');
            await run('side.querySelector(".ciyu-rating-grid").focus();delay(350)');
            for (const h of [680, 600, 720, 860]) {
                if (h !== 680) {
                    await metrics(w + 1141, h);
                    await run('delay(130)');
                }
                const b = await ex(() => { const a = side.querySelector('.ciyu-flashcard-answer .ciyu-vocab-meaning'), g = side.querySelector('.ciyu-rating-grid'), v = r(a), c = r(g), x = document.elementFromPoint(v.left + v.width / 2, v.bottom - 2); return [v.y, v.bottom, c.y, x?.className, a.contains(x), side.scrollWidth - side.clientWidth]; });
                check('review ' + mode + w + 'x' + h, b, b[1] <= b[2] - 6 && b[4] && b[5] <= 1);
            }
        }
        await page('listening', mode);
        const b = await ex(async () => { Object.assign(P.listeningState, { narrowPane: 'bilingual', transcriptMode: 'blind' }); P.syncAll(); await delay(130); return ['blind-hero', 'segment-en', 'segment-zh'].map(c => work.querySelectorAll('.ciyu-' + c).length); });
        check('blind ' + mode, b, b[0] === 1 && !b[1] && !b[2]);
        await page('lookup', mode);
        for (const h of [860, 768, 734, 720, 680, 600]) {
            await metrics(1501, h);
            await run('delay(170)');
            const a = await ex(() => { let btn = side.querySelector('.ciyu-head-archive-btn'), b = r(btn), hit = document.elementFromPoint(b.left + b.width / 2, b.bottom - 3); return [b.y, b.bottom, hit?.className, btn.contains(hit)]; });
            check('archive ' + mode + h, a, a[3]);
        }
    }
    log('checked', total, 'failures', fails);
    assert.equal(total, 44);
    assert.equal(fails, 0);
});
