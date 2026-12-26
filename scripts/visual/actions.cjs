'use strict';
const { page, snap } = require('./shots.cjs');
const { main, run, call, ex, log, assert, key } = require('./probe.cjs');
const { BROWSER_FONT_CLASSIFIER } = require('./fonts.cjs');
const fs = require('node:fs');
const checks = [];
async function check(label, expr) { try {
    const value = await run(expr);
    checks.push({ label, value });
    log(label, value);
}
catch (e) {
    checks.push({ label, error: e.message });
    log(label, e.message.slice(0, 125));
} }
const click = async (expr) => { await run('(' + expr + ').click();delay(120)'); };
main(async () => {
    await call('Page.bringToFront');
    for (const mode of ['light', 'dark']) {
        const inspect = (label, expr) => check(mode + ' ' + label, expr);
        await page('lookup', mode);
        await inspect('word and CTA', `cx('headword').textContent==='experience' && cx('head-archive-btn').closest('.ciyu-apple-provider-row')!==null && sel('head-archive-btn').length===1 && cx('speech-btn').closest('.ciyu-phonetic-row')!==null`);
        await inspect('sense division', `cx('sense-meaning-text').querySelectorAll('i').length===2 && !!cx('sense-meaning-text').querySelector('br') && !sel('sense-meaning-text')[1].querySelector('br')`);
        await inspect('quote and source', `cx('hero-encounter-quote').innerText.endsWith('my horizon.') && cx('hero-encounter-label').textContent.includes('2026.06')`);
        await inspect('keyboard tabs', `(()=>{const tabs=sel('result-tab-btn');tabs[0].focus();for(const [k,i] of [['ArrowRight',1],['End',2],['Home',0]]){document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}));if(tabs[i].getAttribute('aria-selected')!=='true'||!document.getElementById(tabs[i].getAttribute('aria-controls'))||document.activeElement!==tabs[i])return false}return true})()`);
        await click("cx('cn-badge')");
        await inspect('countability portal', `!!cx('cn-popover') && cx('cn-popover-backdrop').classList.contains('cyu')`);
        await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));delay(130)");
        await inspect('close portal', `!cx('cn-popover')`);
        await click("cx('head-archive-btn')");
        await inspect('archive saved once', `P.sidebarState.lookup.result.savedToday===true && cx('head-archive-btn').disabled && sel('head-archive-btn').length===1`);
        await run("P.sidebarState.preferences.englishSerif=false;P.syncAll();delay(130)");
        await inspect('sans revert', `${BROWSER_FONT_CLASSIFIER}(st(cx('headword')).fontFamily)==='sans' && ${BROWSER_FONT_CLASSIFIER}(st(cx('phonetic')).fontFamily)==='mono'`);
        await page('vocabulary', mode);
        await inspect('continuous rows', `sel('vocab-item').length===8 && st(cx('vocab-item')).boxShadow==='none' && st(cx('vocab-item')).borderRadius==='0px' && st(cx('vocab-item')).backgroundColor==='rgba(0, 0, 0, 0)'`);
        await inspect('compact typography', `st(cx('vocab-meaning')).fontSize==='14px' && st(cx('vocab-meaning')).lineHeight==='21px' && st(cx('vocab-meaning')).webkitLineClamp==='2'`);
        await inspect('due status', `sel('vocab-view .ciyu-due').length===3 && cx('note-link').title.includes('2026 年') && cx('note-link').textContent.includes('2026.06')`);
        await click("sel('vocab-seg .ciyu-apple-seg-btn')[1]");
        await inspect('due filter', `sel('vocab-item').length===3`);
        await click("sel('vocab-seg .ciyu-apple-seg-btn')[0]");
        await click("cx('vocab-filter-right .ciyu-mini-btn')");
        await click("cx('vocab-word')");
        await inspect('batch selection', `sel('batch-check.is-checked').length===1 && cx('vocab-batch-count').textContent.includes('1')`);
        await click("cx('vocab-filter-right .ciyu-mini-btn')");
        await inspect('exit selection', `sel('batch-check').length===0&&P.sidebarState.vocabulary.items.length===8`);
        await run(`P.sidebarState.vocabulary={...P.sidebarState.vocabulary,typography:{preset:'mono-focus',termSize:18,bodySize:15,lineHeight:1.6}};P.syncAll();delay(120)`);
        await inspect('manual typography', `/mono/i.test(st(cx('vocab-word')).fontFamily)&&st(cx('vocab-word')).fontSize==='18px' && st(cx('vocab-meaning')).fontSize==='15px' && st(cx('vocab-meaning')).lineHeight==='24px'`);
        await page('review', mode);
        await inspect('cloze', `st(cx('cloze-blank')).borderBottomWidth==='2px' && r(cx('review-reveal-btn')).height>=44 && !P.sidebarState.review.revealed`);
        for (const [index, id] of [[0, 'word'], [2, 'listen'], [3, 'spell'], [1, 'cloze']]) {
            await click('sel("review-mode-seg .ciyu-apple-seg-btn")[' + index + ']');
            await inspect('review ' + id, 'P.sidebarState.review.mode==="' + id + '"&&!!cx("flashcard-front")');
        }
        await run('document.activeElement.blur();delay(270)');
        await key(' ');
        await inspect('space reveal', `P.sidebarState.review.revealed===true && sel('rate-btn').length===4 && !q('[data-recommended]')`);
        if (await run("!!cx('rate-btn--good')"))
            await click("cx('rate-btn--good')");
        await inspect('single grade', `P.sidebarState.review.summary?.totalReviewed===1 && P.sidebarState.review.summary?.goodCount===1`);
        await page('listening', mode);
        await ex(() => { const root = q('.pv-main-slot .ciyu-listening-view:not([hidden])'); if (!root || !r(root).width)
            throw Error('Missing intensive listening panel'); window.cx = s => root.querySelector('.ciyu-' + s); window.sel = s => [...root.querySelectorAll('.ciyu-' + s)]; });
        await inspect('transport row', `Math.abs(r(cx("audio-main")).y-r(cx("apple-audio-tools")).y)<15 && st(cx('audio-bar')).position==='sticky' && r(cx('audio-bar')).height<90`);
        await run('window.tabsOriginal=cx("section-tabs")');
        for (let i of [1, 2, 0, 1, 0]) {
            await click('sel("section-tab")[' + i + ']');
            await inspect('section ' + i, `P.listeningState.activeSection==="${'ABC'[i]}" && sel('section-tabs').length===1 && sel('group-pills').length===1 && sel('group-pill').length===P.listeningState.groups.filter(g=>g.section===P.listeningState.activeSection).length && sel('audio-bar').length===1`);
        }
        await inspect('lens retained', `tabsOriginal===cx("section-tabs") && sel("section-tabs .ciyu-liquid-lens").length===1`);
        await click("cx('option-btn')");
        await inspect('answer selected', `cx('option-btn').getAttribute('aria-pressed')==='true'&&P.listeningState.groups[0].questions[0].selectedKey==='A'`);
        await click("cx('training-drawer-trigger')");
        await inspect('training opens', `cx('training-drawer') && r(cx('training-drawer')).width>900 && r(cx('training-drawer')).y>=r(cx('audio-main')).bottom`);
        await click("cx('training-drawer-done')");
        await inspect('training closes', `!cx('training-drawer') && r(cx('audio-bar')).height<90`);
        for (const [j, id] of [[0, 'blind'], [1, 'en'], [2, 'bilingual']]) {
            await click('sel("listening-mode-seg .ciyu-apple-seg-btn")[' + j + ']');
            await inspect('transcript ' + id, 'P.listeningState.transcriptMode==="' + id + '"');
        }
        await click("cx('play-btn')");
        await inspect('play', `P.listeningState.playing && cx('play-btn').getAttribute('aria-pressed')==='true'`);
        await click("cx('play-btn')");
        await inspect('pause', `!P.listeningState.playing && cx('play-btn').getAttribute('aria-pressed')==='false'`);
        const point = await ex(() => { const b = r(cx('scrubber-bar')); if (!b.width || !cx('scrubber-bar').contains(document.elementFromPoint(b.x + b.width * .3, b.y + b.height * .5)))
            throw Error('Seek point not on live slider'); return [b.left, b.y + b.height / 2, b.width, P.listeningState.currentTimeSec]; });
        for (const [type, f] of [['mousePressed', .3], ['mouseMoved', .55], ['mouseReleased', .55]])
            await call('Input.dispatchMouseEvent', { type, x: point[0] + point[2] * f, y: point[1], button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
        await run('delay(250)');
        await inspect('pointer seek', `P.listeningState.currentTimeSec!==${point[3]} && Number.isFinite(P.listeningState.currentTimeSec)`);
    }
    assert.equal(checks.length, 76);
    fs.writeFileSync('actions.json', JSON.stringify(checks, null, 2));
    log('total', checks.length, 'failed', checks.filter(x => x.value !== true));
    assert.ok(checks.every(c => c.value === true));
});
