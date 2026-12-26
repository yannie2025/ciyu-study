'use strict';
const { main, run, call, ex, log, assert } = require('./probe.cjs'), { page, snap } = require('./shots.cjs'), { getRenderedFontsForSelector, probeReferenceFonts, assertRenderedMatchesReference } = require('./fonts.cjs'), fs = require('node:fs');
const records = [];
main(async () => {
    await call('Page.bringToFront');
    await call('DOM.enable');
    await call('CSS.enable');
    const font = selector => getRenderedFontsForSelector(call, selector);
    let refFonts = null;
    for (const t of ['lookup', 'vocabulary', 'review', 'listening']) {
        await page(t, 'dark', 260, t === 'listening' ? 640 : 1140);
        if (!refFonts) refFonts = await probeReferenceFonts(call, run);
        const scope = t === 'listening' ? '.pv-main-slot .ciyu-listening-view:not([hidden]) ' : '.pv-sidebar-slot ';
        const fonts = [];
        for (const part of { lookup: ['headword', 'phonetic', 'sense-meaning-text', 'hero-encounter-quote'], vocabulary: ['vocab-word', 'vocab-meaning'], review: ['cloze-sentence', 'section-label'], listening: ['question-stem', 'option-en', 'segment-en', 'segment-zh'] }[t])
            fonts.push([part, await font(scope + '.ciyu-' + part)]);
        log(t, fonts);
        await snap(t, 'dark', '-narrow');
        await run('(' + (async (t) => {
            const s = P.sidebarState;
            const word = 'pneumonoultramicroscopicsilicovolcanoconiosis';
            const long = 'A'.repeat(120);
            if (t === 'lookup')
                s.lookup = { ...s.lookup, result: { ...s.lookup.result, term: word, phoneticUs: '/' + word + '/', phoneticUk: '/' + word + '/', id: 'long1', senses: [{ partOfSpeech: 'n.', meaningZh: long }, { partOfSpeech: 'n.', meaningZh: '一段较长的语境解释。'.repeat(4), isContextMatch: true, contextReason: '词义判定理由' }], sourceSentence: 'Only ' + word + ' matters.' } };
            if (t === 'vocabulary')
                s.vocabulary = { ...s.vocabulary, typography: { ...s.vocabulary.typography, termSize: 22 }, items: s.vocabulary.items.map(i => ({ ...i, word, phonetic: '/' + word + '/', meaningZh: long, sourceNotePath: long + '.md', sourceNoteTitle: long })) };
            if (t === 'review')
                s.review = { ...s.review, currentCard: { ...s.review.currentCard, sourceSentence: 'The city needs a more sustainable way to ' + long + ' its homes.' } };
            if (t === 'listening') {
                const groups = P.listeningState.groups;
                P.listeningState.groups = [groups[0], { ...groups[0], id: 'g-extra', title: 'Conversation 2' }, ...groups.slice(1)];
            }
            P.syncAll();
            await delay(350);
        }).toString() + ')(' + JSON.stringify(t) + ')');
        const flaws = await run('leaks(' + (t === 'listening' ? 'work' : 'side') + ')');
        await snap(t, 'dark', '-stress');
        const extra = await run('(' + (async (t) => {
            const box = t === 'listening' ? work : side;
            let regions = Array.from(box.querySelectorAll('.ciyu-listening-view,.ciyu-question-card,.ciyu-group-pills,.ciyu-sidebar-body,.ciyu-vocab-list,.ciyu-vocab-item,.ciyu-word-header,.ciyu-hero-encounter,.ciyu-flashcard,.ciyu-sense-item,.ciyu-section-nav')).filter(e => r(e).width > 0 && e.scrollWidth > e.clientWidth + 2).map(e => [e.className, e.clientWidth, e.scrollWidth]);
            if (t === 'listening') {
                let root = work.querySelector('.ciyu-listening-view:not([hidden])');
                const row = root.querySelectorAll('.ciyu-group-pill');
                if (row.length !== 2)
                    throw Error('missing group');
                row[1].click();
                await delay(180);
                if (P.listeningState.activeGroupId !== 'g-extra')
                    throw Error('second group unreachable');
                const scroller = work.querySelector('.ciyu-ui');
                scroller.scrollTop = 500;
                await delay(380);
                const b = r(root.querySelector('.ciyu-audio-bar')), h = r(root.querySelector('.ciyu-transcript-sticky-head'));
                if (scroller.scrollTop > 150 && h.top < b.bottom - 1)
                    regions.push(['sticky', scroller.scrollTop, b.bottom, h.top]);
            }
            return regions;
        }).toString() + ')(' + JSON.stringify(t) + ')');
        log(t, extra);
        records.push({ t, fonts, flaws, extra });
    }
    assert.equal(records.length, 4);
    for (const rec of records) {
        const pick = { lookup: 'headword', vocabulary: 'vocab-word', review: 'cloze-sentence', listening: 'segment-en' }[rec.t];
        const fontData = rec.fonts.find(f => f[0] === pick)?.[1];
        assertRenderedMatchesReference(fontData, refFonts.serif, pick, { requireTimesNewRomanOnDarwin: true });
        if (rec.t === 'lookup') {
            const phonData = rec.fonts.find(f => f[0] === 'phonetic')?.[1];
            const zhData = rec.fonts.find(f => f[0] === 'sense-meaning-text')?.[1];
            assert.ok(phonData?.some(f => f[1] > 0), 'No rendered font for phonetic');
            assertRenderedMatchesReference(zhData, refFonts.cjk, 'sense-meaning-text');
        }
        if (rec.t === 'listening') {
            const zhData = rec.fonts.find(f => f[0] === 'segment-zh')?.[1];
            assertRenderedMatchesReference(zhData, refFonts.cjk, 'segment-zh');
        }
    }
    fs.writeFileSync('stress.json', JSON.stringify({ refFonts, records }, null, 2));
    assert.ok(records.every(x => !x.flaws.length && !x.extra.length));
});
