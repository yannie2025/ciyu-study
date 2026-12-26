'use strict';
const { page, tabs } = require('./shots.cjs'), { main, run, call, log, assert } = require('./probe.cjs'), fs = require('fs');
const rows = [];
main(async () => {
    await call('Page.bringToFront');
    for (const theme of ['light', 'dark'])
        for (const t of tabs) {
            await page(t, theme);
            if (t === 'lookup')
                await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1200, y: 825 });
            if (t === 'review')
                await run('P.sidebarState.review.currentCard.maskedSentence="The city needs a more _____ way to power its homes.";P.syncAll();delay(170)');
            await run('delay(240)');
            let data = await run('(' + (async (t) => {
                const selectors = { lookup: ['result-reading--apple-paper .ciyu-card-tools .ciyu-icon-btn:last-child', 'headword', 'phonetic', 'sense-meaning-text i', 'hero-encounter-label', 'hero-encounter-quote mark', 'apple-provider-note', 'head-archive-btn', 'apple-text-btn'], vocabulary: ['vocab-word', 'vocab-meaning', 'vocab-item .ciyu-phonetic', 'vocab-meta .ciyu-note-link', 'vocab-meta .ciyu-due', 'vocab-meta .ciyu-audio-clip-pill'], review: ['review-pill', 'recall .ciyu-section-label', 'cloze-sentence', 'recall .ciyu-pos-tag', 'review-reveal-btn'], listening: ['section-tab[aria-selected=false] small', 'meta-plain--ok', 'apple-submit-all-btn', 'question-stem', 'option-en', 'segment-en', 'segment-zh', 'sentence-pair[data-active="true"] .ciyu-kw-option'] };
                const root = t === 'listening' ? work.querySelector('.ciyu-listening-view:not([hidden])') : side;
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                const rgb = s => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data); };
                const lum = a => a.slice(0, 3).map(c => c / 255).reduce((sum, v, i) => sum + [.2126, .7152, .0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 0);
                const merge = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] / 255 + b[i] * (1 - a[3] / 255));
                return selectors[t].map(k => {
                    const e = root.querySelector('.ciyu-' + k);
                    if (!e || !r(e).width)
                        return { k, skip: 'hidden' };
                    const layers = [];
                    let opacity = 1;
                    for (let el = e; el; el = el.parentElement) {
                        const s = st(el);
                        opacity *= +s.opacity;
                        const b = rgb(s.backgroundColor);
                        if (s.backgroundImage !== 'none') {
                            const colors = s.backgroundImage.match(/rgb\([0-9, ]+\)/g)?.map(rgb);
                            if (k !== 'review-reveal-btn' || !colors || colors.length !== 2 || !colors[0].slice(0, 3).every((v, i) => v >= colors[1][i]) || lum(rgb(s.color)) !== 1)
                                return { k, skip: 'gradient/image', image: s.backgroundImage };
                            // The lightest end of this monotone, opaque blue gradient has the lowest contrast against white.
                            layers.push(colors[0]);
                            break;
                        }
                        layers.push(b);
                        if (b[3] === 255)
                            break;
                    }
                    if (layers.at(-1)[3] !== 255)
                        return { k, skip: 'unknown background or opacity', opacity };
                    const bg = layers.reverse().reduce((a, b) => merge(b, a), [0, 0, 0]), color = rgb(st(e).color);
                    color[3] *= opacity;
                    const fg = merge(color, bg);
                    const a = lum(fg), b = lum(bg);
                    return { k, opacity, px: st(e).fontSize, fg: fg.map(Math.round), bg: bg.map(Math.round), ratio: +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(3) };
                });
            }).toString() + ')(' + JSON.stringify(t) + ')');
            rows.push(...data.map(x => ({ t, theme, ...x })));
        }
    fs.writeFileSync('contrast.json', JSON.stringify(rows, null, 2));
    let valid = rows.filter(r => r.ratio), miss = rows.filter(x => x.skip), low = valid.filter(r => r.ratio < (r.k.includes('icon-btn') ? 3 : 4.5));
    log('valid', valid.length, 'min', Math.min(...valid.filter(x => !x.k.includes('icon-btn')).map(x => x.ratio)), 'excluded', miss, 'low', low);
    assert.equal(low.length, 0);
    assert.equal(miss.length, 0);
    assert.equal(valid.length, 56);
});
