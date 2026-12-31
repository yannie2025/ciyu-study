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

    // Check both a single-row tail group and a fully expanded 5,000-word list.
    const pressEnd = async () => {
        for (const type of ['keyDown', 'keyUp'])
            await call('Input.dispatchKeyEvent', { type, key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    };
    for (const count of [401, 5000]) {
        await page('vocabulary', 'light', 320, 640);
        await call('Emulation.setDeviceMetricsOverride', { width: 961, height: 600, deviceScaleFactor: 1, mobile: false });
        const initial = await run('(' + (async count => {
            const state = P.sidebarState;
            const item = state.vocabulary.items[0];
            const items = Array.from({ length: count }, (_, i) => ({ ...item, id: 'row-' + i, word: 'word-' + i }));
            state.vocabulary = { ...state.vocabulary, items, searchQuery: '' };
            P.syncAll();
            const body = side.querySelector('.ciyu-sidebar-body');
            body.tabIndex = -1;
            body.focus({ preventScroll: true });
            for (let i = 0; i < 6; i++) side.querySelector('.ciyu-vocab-load-more button').click();
            await delay(250);
            const list = side.querySelector('.ciyu-vocab-list');
            return [list.querySelectorAll('.ciyu-vocab-item').length, getComputedStyle(list.lastElementChild).contentVisibility];
        }).toString() + ')(' + count + ')');
        assert.deepEqual(initial, [280, 'visible']);
        await pressEnd();
        const loaded = await ex(async () => {
            await delay(650);
            const body = side.querySelector('.ciyu-sidebar-body');
            const list = side.querySelector('.ciyu-vocab-list');
            const batch = list.querySelectorAll('.ciyu-vocab-item').length;
            body.scrollTop = 0;
            for (let i = batch; i < P.sidebarState.vocabulary.items.length; i += 40)
                side.querySelector('.ciyu-vocab-load-more button')?.click();
            await delay(300);
            const end = (el, opts = {}) => el.dispatchEvent(new KeyboardEvent('keydown',
                { key: 'End', cancelable: true, bubbles: true, ...opts }));
            const input = side.querySelector('.ciyu-vocab-sticky-search input');
            const ignored = end(input) && end(body, { shiftKey: true }) && end(body, { isComposing: true });
            return { batch, first: getComputedStyle(list.firstElementChild).contentVisibility,
                rows: list.querySelectorAll('.ciyu-vocab-item').length, ignored, top: body.scrollTop };
        });
        assert.deepEqual(loaded, { batch: 320, first: 'auto', rows: count, ignored: true, top: 0 });
        await pressEnd();
        const end = await ex(async () => {
            const body = side.querySelector('.ciyu-sidebar-body');
            const instant = body.scrollTop > body.scrollHeight / 2;
            await delay(750);
            const last = side.querySelector('.ciyu-vocab-list').lastElementChild.lastElementChild.querySelector('.ciyu-vocab-word');
            const edit = last.closest('.ciyu-vocab-item').querySelector('button[title="编辑词条"]');
            const box = r(edit);
            const hits = [box.top + 2, box.top + box.height / 2, box.bottom - 2].map(y =>
                edit.contains(document.elementFromPoint(box.left + box.width / 2, y)));
            return { instant, hits, gap: body.scrollHeight - body.clientHeight - body.scrollTop, word: last.textContent,
                visible: r(last).top >= r(body).top && r(last).bottom <= r(side.querySelector('.ciyu-floating-tab-dock')).top };
        });
        assert.equal(end.word, 'word-' + (count - 1));
        assert.ok(end.instant && end.visible && Math.abs(end.gap) <= 1, 'First End must reach the last word: ' + JSON.stringify(end));
        assert.deepEqual(end.hits, [true, true, true], 'Last edit button must respond beyond its icon: ' + count);
    }

    // Native search inputs can clear the entire query on Escape during composition.
    await ex(() => {
        const query = side.querySelector('.ciyu-vocab-sticky-search input');
        query.focus();
        query.value = 'iris';
        query.setSelectionRange(4, 4);
    });
    await call('Input.imeSetComposition', { text: '花', selectionStart: 1, selectionEnd: 1 });
    for (const type of ['keyDown', 'keyUp'])
        await call('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 229 });
    await call('Input.insertText', { text: '鸢尾' });
    assert.deepEqual(await ex(() => {
        const query = side.querySelector('.ciyu-vocab-sticky-search input');
        return [query === document.activeElement, query.value, query.selectionStart, query.selectionEnd];
    }), [true, 'iris鸢尾', 6, 6]);

    // A shorter window must not hide the field that is still receiving text.
    const resized = await ex(async () => {
        const editor = CiyuUI.createEntryEditorModal({
            open: true, title: '编辑词条', values: { term: 'iris', translation: '鸢尾花' }
        });
        document.body.append(editor.element);
        const dialog = editor.element.querySelector('.ciyu-entry-editor-dialog');
        const input = dialog.querySelector('[data-entry-field="translation"]');
        const body = dialog.querySelector('.ciyu-modal-body');
        const layout = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        await layout();
        input.focus();
        input.setSelectionRange(1, 2);
        dialog.style.maxHeight = '280px';
        await layout();
        const result = {
            focused: document.activeElement === input,
            selected: input.value.slice(input.selectionStart, input.selectionEnd),
            visible: r(input).top >= r(body).top && r(input).bottom <= r(body).bottom,
        };
        body.scrollTop = 0;
        result.outOfView = r(input).bottom > r(body).bottom;
        dialog.style.maxHeight = '330px';
        await layout();
        result.manualScroll = body.scrollTop;
        editor.destroy();
        return result;
    });
    assert.deepEqual(resized, { focused: true, selected: '尾', visible: true, outOfView: true, manualScroll: 0 });
});
