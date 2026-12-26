'use strict';
const { main, ex, call, run, assert, log } = require('./probe.cjs'), { page } = require('./shots.cjs');
main(async () => {
    await call('Page.bringToFront');
    await page('lookup', 'light', 360);
    const data = await ex(async () => {
        const box = document.createElement('div');
        box.className = 'ciyu-ui cyu ciyu-sidebar';
        box.style.cssText = 'position:fixed;top:0;left:0;width:350px;height:680px';
        const body = document.createElement('main');
        body.className = 'ciyu-sidebar-body';
        box.appendChild(body);
        document.body.append(box);
        const old = window.ResizeObserver;
        let made = 0, peak = 0;
        const live = new Set(), errors = [];
        const capture = e => errors.push(e.message);
        window.addEventListener('error', capture);
        window.ResizeObserver = class extends old {
            constructor(fn) { super(fn); made++; }
            observe(node, o) { super.observe(node, o); live.add(this); peak = Math.max(peak, live.size); }
            disconnect() { live.delete(this); super.disconnect(); }
        };
        const s = P.sidebarState;
        try {
            for (let i = 0; i < 100; i++) {
                const rv = CiyuUI.createReviewView({ ...s.review, revealed: true }, { onRate() { } });
                const rc = CiyuUI.createResultCard({ entry: { ...s.lookup.result, id: 'probe' + i } }, { onSaveToToday() { return true; } });
                body.append(rv.element, rc.element);
                if (i % 10 === 0)
                    await delay(45);
                rv.update({ ...s.review, revealed: true, examCountdownLabel: '第 ' + i + ' 天' });
                rc.update({ entry: { ...s.lookup.result, id: 'probe' + i, phoneticUs: '/tɛst/' + i } });
                rv.destroy();
                rc.destroy();
            }
            await delay(340);
            return { cycles: 100, made, peak, live: live.size, nodes: body.childElementCount, errors };
        }
        finally {
            window.ResizeObserver = old;
            box.remove();
            window.removeEventListener('error', capture);
        }
    });
    log(data);
    assert.ok(data.made >= 200 && !data.live && !data.nodes && !data.errors.length);
});
