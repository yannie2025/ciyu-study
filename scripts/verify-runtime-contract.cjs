const { readFileSync } = require('node:fs');
const { join } = require('node:path');

/**
 * Verifies that every required cross-file runtime symbol declared in
 * `src/core-globals.d.ts` has a real top-level definition in the concatenated
 * runtime scripts listed by `scripts/build.cjs`.
 *
 * Optional hooks explicitly typed as `| undefined` (and guarded at call sites
 * with `typeof fn === 'function'`) are recorded as optional rather than required.
 */
function verifyRuntimeContract(projectRoot, options = {}) {
  const dtsPath = join(projectRoot, 'src', 'core-globals.d.ts');
  const buildPath = join(projectRoot, 'scripts', 'build.cjs');
  const dts = readFileSync(dtsPath, 'utf8');
  const marker = dts.indexOf('词屿跨文件核心业务契约');
  if (marker < 0) {
    throw new Error('Runtime contract marker not found in src/core-globals.d.ts');
  }
  const section = dts.slice(marker);

  const requiredDecls = [];
  const optionalDecls = [];
  for (const m of section.matchAll(/^declare\s+(const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)([^\n]*)/gmu)) {
    const kind = m[1];
    const name = m[2];
    const tail = m[3] || '';
    if (kind !== 'function' && kind !== 'class' && /\|\s*undefined\b/.test(tail)) {
      optionalDecls.push({ kind, name });
    } else {
      requiredDecls.push({ kind, name });
    }
  }

  let runtimeCode = typeof options.runtimeCode === 'string' ? options.runtimeCode : '';
  if (!runtimeCode) {
    const buildSrc = readFileSync(buildPath, 'utf8');
    const rm = buildSrc.match(/const runtime\s*=\s*\[([\s\S]*?)\];/);
    if (!rm) throw new Error('Unable to parse runtime file list from scripts/build.cjs');
    const runtimeFiles = [...rm[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
    runtimeCode = runtimeFiles
      .map(f => '// src/' + f + '\n' + readFileSync(join(projectRoot, 'src', f), 'utf8'))
      .join('\n');
  }

  const omitList = Array.isArray(options.omitSymbolsForTest) ? options.omitSymbolsForTest : [];
  let effectiveCode = runtimeCode;
  for (const sym of omitList) {
    effectiveCode = effectiveCode
      .replace(new RegExp(`(^|\\n)(\\s*)(?:async\\s+)?function\\s+${sym}\\b`, 'g'), '$1$2function __omitted_' + sym)
      .replace(new RegExp(`(^|\\n)(\\s*)class\\s+${sym}\\b`, 'g'), '$1$2class __omitted_' + sym)
      .replace(new RegExp(`(^|\\n)(\\s*)(?:const|let|var)\\s+${sym}\\b`, 'g'), '$1$2const __omitted_' + sym);
  }
  const missing = [];
  for (const d of requiredDecls) {
    const re = d.kind === 'class'
      ? new RegExp(`(?:^|\\n)\\s*class\\s+${d.name}\\b`)
      : d.kind === 'function'
      ? new RegExp(`(?:^|\\n)\\s*(?:async\\s+)?function\\s+${d.name}\\b|(?:^|\\n)\\s*(?:const|let|var)\\s+${d.name}\\s*=`)
      : new RegExp(`(?:^|\\n)\\s*(?:const|let|var)\\s+${d.name}\\b`);
    if (!re.test(effectiveCode)) {
      missing.push(d);
    }
  }

  if (missing.length > 0) {
    const names = missing.map(d => `${d.kind} ${d.name}`).join(', ');
    throw new Error(`Runtime contract violation: declared in src/core-globals.d.ts but missing from concatenated runtime: ${names}`);
  }

  return {
    checkedCount: requiredDecls.length,
    optionalCount: optionalDecls.length,
    missing,
  };
}

module.exports = { verifyRuntimeContract };
