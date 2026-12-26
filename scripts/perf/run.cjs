'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { runReviewQueuePerf } = require('./review-queue.cjs');
const { runExportPerf } = require('./export.cjs');
const { runScrollingPerf } = require('./scrolling.cjs');
const { runLifecyclePerf } = require('./lifecycle.cjs');
const { getEnvInfo } = require('./fixtures.cjs');

async function main() {
  const outPath = process.env.CIYU_PERF_OUTPUT ? path.resolve(process.env.CIYU_PERF_OUTPUT) : null;
  const startedAt = Date.now();

  console.log('[perf] 1/4 review-queue (5,000 cards × 3 distributions + equivalence)...');
  const review = runReviewQueuePerf({ enforce: true });
  console.log(`[perf] PASS review-queue: mixed P95=${review.shapeMixed.p95}ms, sameSource P95=${review.shapeSameSource.p95}ms, tailSkew P95=${review.shapeTailSkew.p95}ms, warm P95=${review.warmCache.p95}ms`);

  console.log('[perf] 2/4 export (100/1000/5000 DOCX/PDF/PPTX + real Chromium Canvas + cancel/fail faults)...');
  const exportRes = await runExportPerf({ enforce: true });
  console.log(`[perf] PASS export: ${exportRes.runs.length} matrix runs + 5 fault injections OK`);

  console.log('[perf] 3/4 scrolling (5,000-item VocabularyView real Chromium)...');
  const scrolling = await runScrollingPerf({ enforce: true });
  console.log(`[perf] PASS scrolling: firstPaint=${scrolling.firstPaintMs}ms, frameP95=${scrolling.frameP95Ms}ms, residualIO=${scrolling.residualIO}`);

  console.log('[perf] 4/4 lifecycle (100 rounds multi-component + Popout leak audit)...');
  const lifecycle = await runLifecyclePerf({ enforce: true });
  console.log(`[perf] PASS lifecycle: ${lifecycle.rounds} rounds in ${lifecycle.totalMs}ms, all live handles=0, postGcHeap=${lifecycle.postGcHeapMiB} MiB`);

  const report = {
    env: getEnvInfo(),
    totalDurationMs: Date.now() - startedAt,
    review,
    export: exportRes,
    scrolling,
    lifecycle,
  };
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  console.log(`[perf] ALL 4 SUITES PASSED in ${report.totalDurationMs}ms`);
}

main().catch(err => {
  console.error('[perf] FAILED:', err);
  process.exitCode = 1;
});
