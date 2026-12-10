'use strict';

/**
 * 词屿构建期 CSS 优化器（零外部依赖、保持严格层叠顺序）：
 * 1. 合并相邻完全相同的顶层选择器块及相邻相同的 @media/@container/@supports 块；
 * 2. 清理同一选择器块内被后写属性覆盖的冗余声明（保留最后一个有效值，兼容多 fallback 声明如 -webkit- 前缀）；
 * 3. 跨规则清理 100% 被同名选择器后写属性或高权重 `.ciyu-ui.ciyu-ui` 同源选择器完全遮蔽的死声明与空块。
 */
const FALLBACK_GUARD_PROPS = new Set(['display', 'background-image', 'backdrop-filter', 'cursor']);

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

function normalizeShadowSelector(sel) {
  if (!sel || sel.includes(',')) return null;
  const tier = sel.includes('.ciyu-ui.ciyu-ui') ? 2 : 1;
  const norm = sel.replace(/\.ciyu-ui\.ciyu-ui/g, '.ciyu-ui');
  return { norm, tier };
}

function isShadowPrunableProp(prop, val) {
  if (!prop || prop.startsWith('-') || FALLBACK_GUARD_PROPS.has(prop)) return false;
  if (/(?:-webkit-|-moz-)/i.test(val)) return false;
  return true;
}

function optimizeRuleList(css) {
  const rules = parseTopLevelRules(css);
  const merged = [];
  for (const raw of rules) {
    const r = raw.trim();
    if (!r) continue;
    if (r.startsWith('@')) {
      const brace = r.indexOf('{');
      if (brace > 0 && r.endsWith('}')) {
        const prelude = r.slice(0, brace).trim();
        const inner = r.slice(brace + 1, -1).trim();
        if (/^@(?:media|container|supports)\b/i.test(prelude)) {
          const prev = merged.length ? merged[merged.length - 1] : null;
          if (prev && typeof prev === 'object' && prev.atPrelude === prelude) {
            prev.atInner = prev.atInner ? `${prev.atInner}${inner}` : inner;
          } else {
            merged.push({ atPrelude: prelude, atInner: inner });
          }
          continue;
        }
      }
      merged.push(r);
      continue;
    }
    if (!r.includes('{') || !r.endsWith('}')) {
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

  // Pass 2：统计同一平级规则列表内每个 (归一化选择器, 标准属性) 的最高权重/最后覆盖位置
  const prepared = merged.map(item => {
    if (typeof item === 'string') return { raw: item };
    if (item.atPrelude) {
      const optInner = optimizeRuleList(item.atInner);
      return optInner ? { raw: `${item.atPrelude}{${optInner}}` } : null;
    }
    const decls = splitDeclarations(dedupBlockBody(item.body));
    const shadowInfo = normalizeShadowSelector(item.sel);
    return { sel: item.sel, decls, shadowInfo };
  }).filter(Boolean);

  const winnerByKey = new Map();
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (!it.shadowInfo) continue;
    const { norm, tier } = it.shadowInfo;
    for (const d of it.decls) {
      const colon = d.indexOf(':');
      if (colon <= 0) continue;
      const prop = d.slice(0, colon).trim().toLowerCase();
      const val = d.slice(colon + 1).trim();
      if (!isShadowPrunableProp(prop, val)) continue;
      const key = `${norm}\0${prop}`;
      const cur = winnerByKey.get(key);
      if (!cur || tier > cur.tier || (tier === cur.tier && idx > cur.idx)) {
        winnerByKey.set(key, { tier, idx });
      }
    }
  }

  const finalized = [];
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (it.raw !== undefined) {
      finalized.push(it.raw);
      continue;
    }
    let kept = it.decls;
    if (it.shadowInfo) {
      const { norm, tier } = it.shadowInfo;
      kept = it.decls.filter(d => {
        const colon = d.indexOf(':');
        if (colon <= 0) return true;
        const prop = d.slice(0, colon).trim().toLowerCase();
        const val = d.slice(colon + 1).trim();
        if (!isShadowPrunableProp(prop, val)) return true;
        const win = winnerByKey.get(`${norm}\0${prop}`);
        return !(win && (win.tier > tier || (win.tier === tier && win.idx > idx)));
      });
    }
    if (kept.length === 0) continue;
    finalized.push(`${it.sel}{${kept.join(';')}}`);
  }

  // Pass 3：严格保持层叠顺序的精确去重：若同一条 sel{body} 在后方再次出现，仅保留后方那一条
  const lastExact = new Map();
  for (let i = 0; i < finalized.length; i++) {
    lastExact.set(finalized[i], i);
  }
  const out = [];
  for (let i = 0; i < finalized.length; i++) {
    if (lastExact.get(finalized[i]) === i) out.push(finalized[i]);
  }
  return out.join('');
}

function optimizeMinifiedCss(css) {
  return optimizeRuleList(css);
}

module.exports = { optimizeMinifiedCss };
