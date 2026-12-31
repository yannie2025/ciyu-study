'use strict';
const { main, run, call, log, assert } = require('./probe.cjs'), { page, tabs } = require('./shots.cjs'), { isSerifStack } = require('./fonts.cjs'), fs = require('node:fs');
const rows = [];
main(async () => {
    await call('Page.bringToFront');
    // The baseline assumes no OS overrides. The matrix and edge probes exercise reduced settings.
    await call('Emulation.setEmulatedMedia', { features: [
      { name: 'prefers-reduced-motion', value: 'no-preference' },
      { name: 'prefers-reduced-transparency', value: 'no-preference' },
    ] });
    for (const mode of ['light', 'dark'])
        for (const t of tabs) {
            await page(t, mode, 260, 640, false);
            for (const [rm, rt] of [[true, false], [false, true], [false, false], [true, true]]) {
                const result = await run('(' + (async ([t, rm, rt]) => {
                    const s = P.sidebarState;
                    s.vocabulary = { ...s.vocabulary, typography: undefined };
                    Object.assign(s.preferences, { englishSerif: false, reducedMotion: rm, reducedTransparency: rt, liquidGlass: true });
                    P.syncAll();
                    await delay(300);
                    const root = t === 'listening' ? work.querySelector('.ciyu-listening-view:not([hidden])').closest('.ciyu-ui') : side;
                    const focus = root.querySelector('.ciyu-' + ({ lookup: 'headword', vocabulary: 'vocab-word', review: 'cloze-sentence', listening: 'segment-en' }[t]));
                    const body = root.querySelector('.ciyu-vocab-meaning');
                    const bar = t === 'listening' ? root.querySelector('.ciyu-audio-bar') : null;
                    return { rm: root.dataset.reducedMotion, rt: root.dataset.reducedTransparency, blur: bar && st(bar).backdropFilter, px: st(focus).fontSize, body: t === 'vocabulary' && st(body).fontSize, ff: st(focus).fontFamily, w: r(root).width, over: root.scrollWidth - root.clientWidth, leaks: leaks(root) };
                }).toString() + ')(' + JSON.stringify([t, rm, rt]) + ')');
                rows.push({ mode, t, rm, rt, result: { ...result, serif: isSerifStack(result.ff) } });
            }
        }
    assert.equal(rows.length, 32);
    fs.writeFileSync('prefs.json', JSON.stringify(rows, null, 2));
    const bad = rows.filter(({ t, rm, rt, result: x }) => x.rm !== String(rm) || x.rt !== String(rt) || x.serif || x.w !== (t === 'listening' ? 640 : 260) || x.leaks.length || x.over > 1 || t === 'vocabulary' && (x.px !== '16px' || x.body !== '14px') || rt && x.blur && x.blur !== 'none');
    log('default typography and independent preferences', rows.length, 'issues', bad.length, bad.slice(0, 2));
    assert.equal(bad.length, 0);
});
