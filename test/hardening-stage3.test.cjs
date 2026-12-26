'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { FIXED_NOW, makeReviewCards, loadBuiltPluginVm } = require('../scripts/perf/fixtures.cjs');
const { referenceShapeFlowReviewQueue } = require('../scripts/perf/review-queue.cjs');

test('NEW-291-08: segment-tree shapeFlowReviewQueue is 100% bit-for-bit identical to exact reference across all distributions and tie boundaries', () => {
  const E = loadBuiltPluginVm();
  for (const dist of ['mixed', 'same-source', 'tail-skew', 'all-same']) {
    const cards = makeReviewCards(300, dist, 2026);
    const actual = Array.from(E.shapeFlowReviewQueue(cards, FIXED_NOW), c => c.id);
    const expected = referenceShapeFlowReviewQueue(cards, FIXED_NOW, E.cardMemoryMetrics).map(c => c.id);
    assert.deepEqual(actual, expected, `Exact equivalence failed for ${dist}`);
  }
  // Exact alternating adversarial pattern (S_src, X) vs (Y, S_stem)
  const alt = [];
  for (let i = 0; i < 400; i++) {
    alt.push({
      id: 'alt-' + i,
      term: i % 2 === 0 ? `comp${i}` : `diff${i}`,
      source: i % 2 === 0 ? 'b.md' : 'a.md',
      due: FIXED_NOW - 1000 * (400 - i),
      stability: 3, difficulty: 5, reps: 1, lapses: 0, state: 2,
      lastReview: FIXED_NOW - 86_400_000, created: FIXED_NOW - 172_800_000,
    });
  }
  assert.deepEqual(
    Array.from(E.shapeFlowReviewQueue(alt, FIXED_NOW), c => c.id),
    referenceShapeFlowReviewQueue(alt, FIXED_NOW, E.cardMemoryMetrics).map(c => c.id),
    'Exact equivalence failed on alternating adversarial input'
  );
});
