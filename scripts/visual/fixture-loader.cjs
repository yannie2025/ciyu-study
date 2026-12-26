'use strict';

const ts = require('typescript');

/**
 * Extract the top-level shipping CiyuUI bundle statement from dist/ciyu-study/main.js
 * using the TypeScript AST parser. Never relies on subsequent module names like FIELD_LABELS
 * or fragile substring boundaries.
 */
function extractPublishedUi(source) {
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('Published main.js source is empty');
  }
  const sf = ts.createSourceFile('main.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (sf.parseDiagnostics && sf.parseDiagnostics.length > 0) {
    const first = sf.parseDiagnostics[0];
    throw new Error('Failed to parse published main.js: ' + ts.flattenDiagnosticMessageText(first.messageText, ' '));
  }

  const matches = [];
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.name.text === 'CiyuUI') {
        matches.push({ stmt, decl });
      }
    }
  }

  if (matches.length !== 1) {
    throw new Error(`Expected exactly 1 top-level CiyuUI declaration in main.js, found ${matches.length}`);
  }

  const { stmt, decl } = matches[0];
  if (stmt.declarationList.declarations.length !== 1) {
    throw new Error('Top-level CiyuUI statement must declare CiyuUI exclusively');
  }
  if (!decl.initializer) {
    throw new Error('Top-level CiyuUI declaration is missing an initializer');
  }

  let init = decl.initializer;
  while (ts.isParenthesizedExpression(init)) init = init.expression;
  if (!ts.isCallExpression(init)) {
    throw new Error('Top-level CiyuUI initializer must be an IIFE call expression');
  }
  let callee = init.expression;
  while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
  if (!ts.isArrowFunction(callee) && !ts.isFunctionExpression(callee)) {
    throw new Error('Top-level CiyuUI IIFE callee must be a function or arrow expression');
  }

  const snippet = source.slice(stmt.getStart(sf), stmt.getEnd()).trim();
  const terminated = snippet.endsWith(';') ? snippet : snippet + ';';
  return "'use strict';\n" + terminated;
}

/**
 * Rewrite preview/main.ts so runtime imports from ../src/ciyu-ui bind to window.CiyuUI
 * (loading the real shipping UI bundle rather than recompiling source UI), and allow
 * injecting preview query params via window.__CIYU_PREVIEW_SEARCH__ without regex hacks.
 */
function rewritePreviewFixture(previewSource) {
  if (typeof previewSource !== 'string' || !previewSource.trim()) {
    throw new Error('Preview source is empty');
  }
  const sf = ts.createSourceFile('preview/main.ts', previewSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits = [];
  let uiBindingCount = 0;
  let searchParamCount = 0;

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const spec = stmt.moduleSpecifier.text;
    if (spec !== '../src/ciyu-ui' && spec !== '../src/ciyu-ui/index' && spec !== '../src/ciyu-ui/index.ts') {
      continue;
    }
    const clause = stmt.importClause;
    if (!clause || clause.isTypeOnly) {
      edits.push([stmt.getStart(sf), stmt.getEnd(), '']);
      continue;
    }
    const bindings = [];
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const el of clause.namedBindings.elements) {
        if (el.isTypeOnly) continue;
        if (el.propertyName) {
          bindings.push(`${el.propertyName.text}: ${el.name.text}`);
        } else {
          bindings.push(el.name.text);
        }
      }
    } else if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
      edits.push([stmt.getStart(sf), stmt.getEnd(), `const ${clause.namedBindings.name.text} = (window as any).CiyuUI;`]);
      uiBindingCount++;
      continue;
    }
    if (bindings.length > 0) {
      uiBindingCount += bindings.length;
      edits.push([stmt.getStart(sf), stmt.getEnd(), `const { ${bindings.join(', ')} } = (window as any).CiyuUI;`]);
    } else {
      edits.push([stmt.getStart(sf), stmt.getEnd(), '']);
    }
  }

  function visit(node) {
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'URLSearchParams' &&
      node.arguments &&
      node.arguments.length === 1
    ) {
      const arg = node.arguments[0];
      const argText = previewSource.slice(arg.getStart(sf), arg.getEnd()).trim();
      if (argText === 'window.location.search' || argText === 'location.search') {
        searchParamCount++;
        edits.push([arg.getStart(sf), arg.getEnd(), `((window as any).__CIYU_PREVIEW_SEARCH__ ?? ${argText})`]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  if (uiBindingCount === 0) {
    throw new Error('Failed to find runtime ../src/ciyu-ui imports in preview/main.ts');
  }
  if (searchParamCount === 0) {
    throw new Error('Failed to find URLSearchParams(window.location.search) in preview/main.ts');
  }

  edits.sort((a, b) => b[0] - a[0]);
  let out = previewSource;
  for (const [start, end, replacement] of edits) {
    out = out.slice(0, start) + replacement + out.slice(end);
  }
  return out;
}

module.exports = { extractPublishedUi, rewritePreviewFixture };
