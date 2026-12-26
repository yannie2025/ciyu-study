'use strict';
const { main, open, call, ex, run, log, assert } = require('./probe.cjs'), fs = require('node:fs');
const tabs = ['lookup', 'vocabulary', 'review', 'listening'];
async function page(t = 'lookup', mode = 'light', w = 360, mw = 1140, serif = true) {
    await open(t === 'listening' ? 'lookup' : t, mode, w);
    await call('Emulation.setDeviceMetricsOverride', { width: w + 1 + mw, height: 860, deviceScaleFactor: +process.env.SCALE || 1, mobile: false });
    await run('window.serif=' + serif);
    await ex(async () => {
        const s = P.sidebarState;
        const base = s.vocabulary.items[0];
        const terms = [
            ['sustainable', '/səˈsteɪ.nə.bəl/', 'adj.', '可持续的；能长期维持的', '2026 年 6 月六级真题 · 第 1 套', '今日待复习'],
            ['resilience', '/rɪˈzɪl.jəns/', 'n.', '韧性；复原力', '城市与气候变化', '今日待复习'],
            ['broaden', '/ˈbrɔː.dən/', 'v.', '拓宽；扩大（知识或经验）', '2025 年 12 月六级真题 · 第 2 套', '今日待复习'],
            ['perspective', '/pɚˈspek.tɪv/', 'n.', '观点，视角；远景', '阅读笔记 · Education', '明天复习'],
            ['encounter', '/ɪnˈkaʊn.tɚ/', 'v.', '偶然遇见；遭遇', '2025 年 6 月四级真题 · 第 1 套', '3 天后复习'],
            ['coherent', '/koʊˈhɪr.ənt/', 'adj.', '连贯的；条理清楚的', '学术写作', '5 天后复习'],
            ['practical', '/ˈpræk.tɪ.kəl/', 'adj.', '实用的；切实可行的', '校园生活', '6 天后复习'],
            ['diversity', '/daɪˈvɝː.sə.t̬i/', 'n.', '多样性；差异', '文化与交流', '7 天后复习']
        ];
        s.vocabulary = { ...s.vocabulary, typography: { preset: 'memory-editorial', termSize: 21, bodySize: 14, lineHeight: 1.5 }, items: terms.map(([w, p, pos, meaning, title, next], i) => ({ ...base, id: 'pv-' + (1 + i), word: w, phonetic: p, partOfSpeech: pos, meaningZh: meaning, sourceNotePath: '阅读/' + title + '.md', sourceNoteTitle: title + '.md', sourceSentence: '', nextReviewLabel: next, dueToday: i < 3, createdAt: '2026-12-' + (20 - i), audioClip: [0, 2, 4].includes(i) ? { ...base.audioClip, paperTitle: title } : undefined })) };
        s.dueTodayCount = s.vocabulary.dueTodayCount = 3;
        s.review.currentIndex = 2;
        s.review.totalCount = 8;
        s.review.currentCard = { ...s.review.currentCard, sourceSentence: 'The city needs a more sustainable way to power its homes.' };
        s.preferences = { ...s.preferences, englishSerif: serif };
        P.syncAll();
        window.work = q('.pv-main-slot');
        window.cx = s => q('.ciyu-' + s);
        window.sel = s => qa('.ciyu-' + s);
        window.info = x => x && [x.className, x.textContent.slice(0, 21), ...[r(x).x, r(x).y, r(x).width, r(x).height].map(Math.round), st(x).fontSize, st(x).fontFamily.slice(0, 14), st(x).color, st(x).backgroundColor, st(x).opacity];
        window.leaks = root => Array.from(root.querySelectorAll('button,input,.ciyu-segment-en,.ciyu-vocab-meta,.ciyu-cloze-sentence,.ciyu-phonetic,.ciyu-audio-bar,.ciyu-hero-encounter-quote,.ciyu-section-nav,.ciyu-word-header,.ciyu-vocab-word')).filter(e => e.getClientRects().length && !e.closest('[inert]') && r(e).width > 0 && (r(e).left < r(root).left - 1 || r(e).right > r(root).right + 1 || e.scrollWidth > e.clientWidth + 2 && st(e).textOverflow !== 'ellipsis')).map(e => [e.className, e.scrollWidth, e.clientWidth, Math.round(r(e).right - r(root).right)]).slice(0, 7);
        await document.fonts.ready;
        await delay(320);
    });
}
async function snap(t, mode, suffix = '') {
    const selector = t === 'listening' ? 'work' : 'side', clip = await run('(()=>{const b=r(' + selector + ');return {x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.min(860,Math.round(b.height)),scale:1}})()');
    const res = await call('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false });
    fs.writeFileSync(t + '-' + mode + suffix + '.png', Buffer.from(res.data, 'base64'));
    log([t, mode, clip.width, await run('leaks(' + selector + ')')]);
}
module.exports = { tabs, page, snap };
