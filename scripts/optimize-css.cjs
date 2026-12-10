'use strict';

/**
 * 词屿构建期 CSS 优化器（零外部依赖、保持严格层叠顺序）：
 * 1. 合并相邻完全相同的顶层选择器块；
 * 2. 清理同一选择器块内被后写属性覆盖的冗余声明（保留最后一个有效值，兼容多 fallback 声明如 -webkit- 前缀）。
 */
function parseTopLevelRules(css) {
  const rules = [];
  let i = 0;
  let start = 0;
  let depth = 0;
  let inStr = null;
  while (i < css.length) {
    const ch = css[i];
    if (inStr) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === inStr) inStr = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; i++; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        rules.push(css.slice(start, i + 1));
        start = i + 1;
      }
    }
    i++;
  }
  if (start < css.length) rules.push(css.slice(start));
  return rules;
}

function splitDeclarations(body) {
  const decls = [];
  let cur = '';
  let paren = 0;
  let inStr = null;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (inStr) {
      cur += ch;
      if (ch === '\\' && i + 1 < body.length) { cur += body[++i]; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; cur += ch; continue; }
    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    if (ch === ';' && paren === 0) {
      if (cur.trim()) decls.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) decls.push(cur.trim());
  return decls;
}

function dedupBlockBody(body) {
  const decls = splitDeclarations(body);
  // 同一属性保留最后一次有效声明（跳过带不同值的兼容性 fallback 如 display / background-image）
  const lastIdx = new Map();
  for (let i = 0; i < decls.length; i++) {
    const colon = decls[i].indexOf(':');
    if (colon <= 0) continue;
    const prop = decls[i].slice(0, colon).trim().toLowerCase();
    lastIdx.set(prop, i);
  }
  const out = [];
  for (let i = 0; i < decls.length; i++) {
    const colon = decls[i].indexOf(':');
    if (colon <= 0) { out.push(decls[i]); continue; }
    const prop = decls[i].slice(0, colon).trim().toLowerCase();
    // 保留所有带 -webkit-/-moz- 兼容前缀或多值回退属性，仅去重同一标准属性的精确覆写
    if (lastIdx.get(prop) === i || prop.startsWith('-')) {
      out.push(decls[i]);
    }
  }
  return out.join(';');
}

function optimizeMinifiedCss(css) {
  const rules = parseTopLevelRules(css);
  const merged = [];
  for (const raw of rules) {
    const r = raw.trim();
    if (!r) continue;
    if (r.startsWith('@') || !r.includes('{') || !r.endsWith('}')) {
      merged.push(r);
      continue;
    }
    const brace = r.indexOf('{');
    const sel = r.slice(0, brace).trim();
    const body = r.slice(brace + 1, -1).trim();
    if (!body) continue;
    // 合并相邻完全相同的选择器块
    const prev = merged.length ? merged[merged.length - 1] : null;
    if (prev && typeof prev === 'object' && prev.sel === sel) {
      prev.body = prev.body ? `${prev.body};${body}` : body;
    } else {
      merged.push({ sel, body });
    }
  }
  return merged
    .map(item => (typeof item === 'string' ? item : `${item.sel}{${dedupBlockBody(item.body)}}`))
    .join('');
}

module.exports = { optimizeMinifiedCss };
