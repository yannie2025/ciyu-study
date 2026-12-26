'use strict';

const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { FIXED_NOW, summarize, getEnvInfo, makeReviewCards, loadBuiltPluginVm } = require('./fixtures.cjs');

/**
 * Exact O(N^2) reference implementation of shapeFlowReviewQueue for mathematical
 * bit-for-bit order equivalence verification on representative inputs.
 */
function referenceShapeFlowReviewQueue(dueCards, now, cardMemoryMetrics) {
  if (!Array.isArray(dueCards) || dueCards.length <= 2) return [...(dueCards || [])];
  const scored = dueCards.map((card, idx) => {
    const m = cardMemoryMetrics(card, now);
    const r = m.retrievability === null ? 0.62 : m.retrievability;
    const src = String(card?.source || '').toLowerCase();
    const stem = String(card?.term || '').toLowerCase().replace(/[^a-z]/gu, '').slice(0, 4);
    return { card, idx, r, src, stem };
  });
  let warmupIdx = 0, bestWarmup = -Infinity;
  for (let i = 0; i < scored.length; i++) {
    const r = scored[i].r;
    const s = r <= 0.96 ? r : 0.96 - (r - 0.96);
    if (s > bestWarmup) { bestWarmup = s; warmupIdx = i; }
  }
  const [warmup] = scored.splice(warmupIdx, 1);
  let closer = null;
  if (scored.length >= 3) {
    let closerIdx = 0, bestCloser = -Infinity;
    for (let i = 0; i < scored.length; i++) {
      if (scored[i].r > bestCloser) { bestCloser = scored[i].r; closerIdx = i; }
    }
    [closer] = scored.splice(closerIdx, 1);
  }
  const pool = [...scored];
  const middle = [];
  let prev = warmup;
  while (pool.length > 0) {
    let bestI = 0, bestPen = Infinity;
    for (let j = 0; j < pool.length; j++) {
      const c = pool[j];
      let pen = j * 0.001;
      if (prev.src && c.src && prev.src === c.src) pen += 2;
      if (prev.stem.length >= 4 && c.stem === prev.stem) pen += 3;
      if (pen < bestPen) { bestPen = pen; bestI = j; }
    }
    const [picked] = pool.splice(bestI, 1);
    middle.push(picked);
    prev = picked;
  }
  const out = [warmup, ...middle];
  if (closer) out.push(closer);
  return out.map(x => x.card);
}

function measure(fn, warmup = 5, runs = 20) {
  for (let i = 0; i < warmup; i++) fn();
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  return summarize(times);
}

function runReviewQueuePerf(options = {}) {
  const E = loadBuiltPluginVm();

  // 1) Mathematical equivalence verification against brute-force reference across all distributions + tie cases
  for (const [dist, size] of [['mixed', 250], ['same-source', 250], ['tail-skew', 250], ['all-same', 250]]) {
    const sample = makeReviewCards(size, dist, 991);
    const actual = Array.from(E.shapeFlowReviewQueue(sample, FIXED_NOW), c => c.id);
    const expected = referenceShapeFlowReviewQueue(sample, FIXED_NOW, E.cardMemoryMetrics).map(c => c.id);
    assert.deepEqual(actual, expected, `shapeFlowReviewQueue order diverged from exact reference on ${dist}`);
  }
  // Explicit exact tie boundary test (pos1 + 2000 == pos2 where base1=2, base2=0)
  {
    const tieCards = makeReviewCards(2200, 'tail-skew', 777);
    // Put a different-stem+different-src card at index 2001 so tie-breaking is exercised
    tieCards[2001] = { ...tieCards[2001], term: 'uniq2001', source: 'Other/Tie.md' };
    const actual = Array.from(E.shapeFlowReviewQueue(tieCards, FIXED_NOW), c => c.id);
    const expected = referenceShapeFlowReviewQueue(tieCards, FIXED_NOW, E.cardMemoryMetrics).map(c => c.id);
    assert.deepEqual(actual, expected, 'shapeFlowReviewQueue tie-breaking must match exact reference');
  }

  // 2) Benchmark 5,000-card distributions (same JS realm as production, 5 warmups + 20 measured runs)
  const mixedCards = E.vmClone(JSON.stringify(makeReviewCards(5000, 'mixed')));
  const sameSourceCards = E.vmClone(JSON.stringify(makeReviewCards(5000, 'same-source')));
  const tailSkewCards = E.vmClone(JSON.stringify(makeReviewCards(5000, 'tail-skew')));

  const dueFilterSort = measure(() => {
    return mixedCards.filter(c => c.due <= FIXED_NOW).sort((a, b) => a.due - b.due);
  });
  const shapeMixed = measure(() => E.shapeFlowReviewQueue(mixedCards, FIXED_NOW));
  const shapeSameSource = measure(() => E.shapeFlowReviewQueue(sameSourceCards, FIXED_NOW));
  const shapeTailSkew = measure(() => E.shapeFlowReviewQueue(tailSkewCards, FIXED_NOW));

  // 3) Full reviewProps cold cache, warm cache, and post-edit invalidation
  const makeSv = (cards) => {
    const plugin = {
      cards,
      spokenTerm: '',
      cet6Controller: null,
      reviewScheduleOptions: () => ({}),
      computeTodayHub: () => ({ streakDays: 5, ringPct: 50, dueMistakeCount: 0, resumeExam: null }),
    };
    const sv = Object.create(E.StudyView.prototype);
    sv.plugin = plugin;
    sv.ratings = [];
    sv.relearnQueue = [];
    sv.reviewMode = 'word';
    sv.revealed = false;
    sv.reviewCard = null;
    sv.effortFeedback = '';
    sv.lastReviewUndo = null;
    return { sv, plugin };
  };

  const coldQueue = measure(() => {
    const { sv } = makeSv(mixedCards);
    sv.reviewProps(mixedCards);
  });

  const { sv: warmSv, plugin: warmPlugin } = makeSv(mixedCards);
  warmSv.reviewProps(mixedCards);
  const warmCache = measure(() => {
    warmSv.reviewProps(mixedCards);
  });

  // Post-edit invalidation latency & immediate freshness
  const editInvalidation = measure(() => {
    const first = warmPlugin.cards[0];
    warmPlugin.cards[0] = { ...first, translation: 'edited-' + Math.random().toFixed(4) };
    const props = warmSv.reviewProps(warmPlugin.cards);
    assert.ok(props.currentCard);
  });

  const metrics = {
    env: getEnvInfo(),
    sampleSize: 5000,
    equivalenceVerified: true,
    dueFilterSort,
    shapeMixed,
    shapeSameSource,
    shapeTailSkew,
    coldQueue,
    warmCache,
    editInvalidation,
  };

  // Enforce performance gates
  if (options.enforce !== false) {
    assert.ok(shapeMixed.p95 <= 15, `shapeMixed P95 ${shapeMixed.p95}ms > 15ms`);
    assert.ok(shapeSameSource.p95 <= 20, `shapeSameSource P95 ${shapeSameSource.p95}ms > 20ms`);
    assert.ok(shapeTailSkew.p95 <= 50, `shapeTailSkew P95 ${shapeTailSkew.p95}ms > 50ms`);
    assert.ok(coldQueue.p95 <= 80, `coldQueue P95 ${coldQueue.p95}ms > 80ms`);
    assert.ok(warmCache.p95 <= 15, `warmCache P95 ${warmCache.p95}ms > 15ms`);
  }

  return metrics;
}

if (require.main === module) {
  const res = runReviewQueuePerf();
  console.log(JSON.stringify(res, null, 2));
}

module.exports = { runReviewQueuePerf, referenceShapeFlowReviewQueue };
