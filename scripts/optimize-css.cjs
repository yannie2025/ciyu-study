'use strict';

/**
 * 词屿构建期 CSS 优化器（零外部依赖、严格保持层叠顺序）：
 * 1. 合并相邻相同顶层选择器块、相邻相同 @media/@container/@supports 块，以及所有 @media(prefers-reduced-motion:reduce) 块；
 * 2. 清理同一选择器块内被后写属性覆盖的冗余声明（保留最后一个有效值，兼容 -webkit- 前缀及多值回退）；
 * 3. 跨规则清理 100% 被同名选择器或高权重 `.ciyu-ui.ciyu-ui` 同源选择器完全遮蔽的死声明（含简写属性覆盖长写属性）；
 * 4. 层叠安全跨文件合并同名选择器块（当中间规则未触碰同一属性族时，将前块剩余声明安全前移合并进后块，消除多代补丁碎片）；
 * 5. 相邻同体规则合并（A{X} B{X} -> A,B{X}，跳过可能引发选择器列表失效的厂商伪元素）。
 */
const FALLBACK_GUARD_PROPS = new Set(['display', 'background-image', 'backdrop-filter', 'cursor']);

const SHORTHAND_COVERS = {
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'padding-inline', 'padding-block'],
  margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-inline', 'margin-block'],
  'border-radius': [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
  ],
  background: ['background-color', 'background-image', 'background-position', 'background-size', 'background-repeat'],
  inset: ['top', 'right', 'bottom', 'left'],
};

const PROP_TO_FAMILY = new Map();
for (const [shorthand, longs] of Object.entries(SHORTHAND_COVERS)) {
  PROP_TO_FAMILY.set(shorthand, shorthand);
  for (const l of longs) PROP_TO_FAMILY.set(l, shorthand);
}
for (const p of ['border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color', 'border-width', 'border-style']) {
  PROP_TO_FAMILY.set(p, 'border');
}
for (const p of ['font', 'font-size', 'font-weight', 'font-family', 'line-height']) {
  PROP_TO_FAMILY.set(p, 'font');
}

function propFamily(prop) {
  return PROP_TO_FAMILY.get(prop) || prop;
}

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

function parseDecl(decl) {
  const colon = decl.indexOf(':');
  if (colon <= 0) return null;
  return {
    prop: decl.slice(0, colon).trim().toLowerCase(),
    val: decl.slice(colon + 1).trim(),
  };
}

function dedupBlockBody(body) {
  const decls = splitDeclarations(body);
  const lastIdx = new Map();
  for (let i = 0; i < decls.length; i++) {
    const parsed = parseDecl(decls[i]);
    if (!parsed) continue;
    lastIdx.set(parsed.prop, i);
    const covered = SHORTHAND_COVERS[parsed.prop];
    if (covered && isShadowPrunableProp(parsed.prop, parsed.val)) {
      for (const l of covered) lastIdx.set(l, i);
    }
  }
  const out = [];
  for (let i = 0; i < decls.length; i++) {
    const parsed = parseDecl(decls[i]);
    if (!parsed) { out.push(decls[i]); continue; }
    if (lastIdx.get(parsed.prop) === i || parsed.prop.startsWith('-')) {
      out.push(decls[i]);
    }
  }
  return out.join(';');
}

function splitSelectorList(sel) {
  const parts = [];
  let cur = '';
  let depth = 0;
  let inStr = null;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (inStr) {
      cur += ch;
      if (ch === '\\' && i + 1 < sel.length) { cur += sel[++i]; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

const EQUIVALENT_PREFIX_GROUPS = [
  {
    prefixes: ['.theme-dark .ciyu-ui.ciyu-ui', '.ciyu-ui.ciyu-ui.theme-dark', '.ciyu-ui.ciyu-ui[data-theme=dark]'],
    collapsed: ':is(.theme-dark .ciyu-ui.ciyu-ui,.ciyu-ui.ciyu-ui.theme-dark,.ciyu-ui.ciyu-ui[data-theme=dark])',
  },
  {
    prefixes: ['.theme-dark .ciyu-ui.ciyu-ui', '.ciyu-ui.ciyu-ui[data-theme=dark]'],
    collapsed: ':is(.theme-dark .ciyu-ui.ciyu-ui,.ciyu-ui.ciyu-ui[data-theme=dark])',
  },
  {
    prefixes: ['.theme-dark .ciyu-ui', '.ciyu-ui.theme-dark', '.ciyu-ui[data-theme=dark]'],
    collapsed: ':is(.theme-dark .ciyu-ui,.ciyu-ui.theme-dark,.ciyu-ui[data-theme=dark])',
  },
  {
    prefixes: ['.theme-dark .ciyu-ui', '.ciyu-ui[data-theme=dark]'],
    collapsed: ':is(.theme-dark .ciyu-ui,.ciyu-ui[data-theme=dark])',
  },
  {
    prefixes: ['.ciyu-ui.ciyu-ui.ciyu-reduced-motion', '.ciyu-ui.ciyu-ui[data-reduced-motion=true]'],
    collapsed: ':is(.ciyu-ui.ciyu-ui.ciyu-reduced-motion,.ciyu-ui.ciyu-ui[data-reduced-motion=true])',
  },
  {
    prefixes: ['.ciyu-ui.ciyu-reduced-motion', '.ciyu-ui[data-reduced-motion=true]'],
    collapsed: ':is(.ciyu-ui.ciyu-reduced-motion,.ciyu-ui[data-reduced-motion=true])',
  },
  {
    prefixes: ['.ciyu-ui.ciyu-ui.ciyu-reduced-transparency', '.ciyu-ui.ciyu-ui[data-reduced-transparency=true]'],
    collapsed: ':is(.ciyu-ui.ciyu-ui.ciyu-reduced-transparency,.ciyu-ui.ciyu-ui[data-reduced-transparency=true])',
  },
  {
    prefixes: ['.ciyu-ui.ciyu-reduced-transparency', '.ciyu-ui[data-reduced-transparency=true]'],
    collapsed: ':is(.ciyu-ui.ciyu-reduced-transparency,.ciyu-ui[data-reduced-transparency=true])',
  },
];

function compressSelectorList(sel) {
  if (!sel || !sel.includes(',')) return sel;
  let items = splitSelectorList(sel);
  // Deduplicate exact repeated selectors inside a comma list
  const seen = new Set();
  items = items.filter(it => {
    if (seen.has(it)) return false;
    seen.add(it);
    return true;
  });

  // Collapse identical-specificity theme/preference multi-branch prefixes into :is(...)
  for (const grp of EQUIVALENT_PREFIX_GROUPS) {
    const bySuffix = new Map();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      for (let pIdx = 0; pIdx < grp.prefixes.length; pIdx++) {
        const pref = grp.prefixes[pIdx];
        if (!it.startsWith(pref)) continue;
        const rest = it.slice(pref.length);
        // Only compress when followed by a combinator (space / > / + / ~) so compound matching & specificity stay 100% identical
        if (!rest || !/^[ >+~]/.test(rest)) continue;
        if (!bySuffix.has(rest)) bySuffix.set(rest, new Map());
        bySuffix.get(rest).set(pIdx, i);
        break;
      }
    }
    const replaceAt = new Map();
    const dropIdx = new Set();
    for (const [rest, hits] of bySuffix.entries()) {
      if (hits.size !== grp.prefixes.length) continue;
      const indices = [...hits.values()].sort((a, b) => a - b);
      replaceAt.set(indices[0], `${grp.collapsed}${rest}`);
      for (let k = 1; k < indices.length; k++) dropIdx.add(indices[k]);
    }
      if (replaceAt.size > 0) {
      const next = [];
      for (let i = 0; i < items.length; i++) {
        if (dropIdx.has(i)) continue;
        next.push(replaceAt.has(i) ? replaceAt.get(i) : items[i]);
      }
      items = next;
    }
  }

  // Factor common prefix across >= 2 equal-specificity selectors (pure .ciyu-* or .ciyu-*:pseudo)
  const byCommonPrefix = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const m = /^(.+?)\s+(\.ciyu-[a-z0-9_-]+)(:(?:hover|focus-visible|focus|active|disabled|checked))?$/i.exec(it);
    if (!m) continue;
    const pref = m[1];
    const cls = m[2];
    const pseudo = m[3] || '';
    if (!isMergeableSelectorList(pref)) continue;
    const groupKey = `${pref}\0${pseudo}`;
    if (!byCommonPrefix.has(groupKey)) byCommonPrefix.set(groupKey, { pref, pseudo, entries: [] });
    byCommonPrefix.get(groupKey).entries.push({ idx: i, cls });
  }
  const factorReplace = new Map();
  const factorDrop = new Set();
  for (const { pref, pseudo, entries } of byCommonPrefix.values()) {
    if (entries.length < 2) continue;
    const origLen = entries.reduce((sum, e) => sum + pref.length + 1 + e.cls.length + pseudo.length, 0) + (entries.length - 1);
    const factored = `${pref} :is(${entries.map(e => e.cls).join(',')})${pseudo}`;
    if (factored.length < origLen) {
      factorReplace.set(entries[0].idx, factored);
      for (let k = 1; k < entries.length; k++) factorDrop.add(entries[k].idx);
    }
  }
  if (factorReplace.size > 0) {
    const next = [];
    for (let i = 0; i < items.length; i++) {
      if (factorDrop.has(i)) continue;
      next.push(factorReplace.has(i) ? factorReplace.get(i) : items[i]);
    }
    items = next;
  }

  return items.join(',');
}

function normalizeShadowSelector(sel) {
  if (!sel) return null;
  if (splitSelectorList(sel).length > 1) return null;
  const tier = sel.includes('.ciyu-ui.ciyu-ui') ? 2 : 1;
  const norm = sel.replace(/\.ciyu-ui\.ciyu-ui/g, '.ciyu-ui');
  return { norm, tier };
}

function atRuleTouchesFamily(rawAt, fam, prop) {
  if (fam === 'padding') return /\bpadding(?:-[a-z]+)?\s*:/i.test(rawAt);
  if (fam === 'margin') return /\bmargin(?:-[a-z]+)?\s*:/i.test(rawAt);
  if (fam === 'border-radius') return /\bborder-(?:[a-z-]+-)?radius\s*:/i.test(rawAt);
  if (fam === 'background') return /\bbackground(?:-[a-z]+)?\s*:/i.test(rawAt);
  if (fam === 'inset') return /\b(?:inset|top|right|bottom|left)\s*:/i.test(rawAt);
  if (fam === 'border') return /\bborder(?:-[a-z]+)?\s*:/i.test(rawAt);
  if (fam === 'font') return /\b(?:font(?:-[a-z]+)?|line-height)\s*:/i.test(rawAt);
  return rawAt.includes(`${prop}:`);
}

function isShadowPrunableProp(prop, val) {
  if (!prop || prop.startsWith('-') || FALLBACK_GUARD_PROPS.has(prop)) return false;
  if (/(?:-webkit-|-moz-)/i.test(val)) return false;
  return true;
}

function isMergeableSelectorList(sel) {
  // 跳过可能因浏览器的无效伪元素整组作废的厂商选择器
  return !/::-webkit-|::-moz-|:-moz-|:-ms-/i.test(sel);
}

function optimizeRuleList(css, isTopLevel = true) {
  const rules = parseTopLevelRules(css);
  const merged = [];
  const reducedMotionInners = [];
  const reducedTransparencyInners = [];
  const touchCoarseInners = [];

  for (const raw of rules) {
    const r = raw.trim();
    if (!r) continue;
    if (r.startsWith('@')) {
      const brace = r.indexOf('{');
      if (brace > 0 && r.endsWith('}')) {
        const prelude = r.slice(0, brace).trim();
        const inner = r.slice(brace + 1, -1).trim();
        if (isTopLevel && /^@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)$/i.test(prelude)) {
          if (inner) reducedMotionInners.push(inner);
          continue;
        }
        if (isTopLevel && /^@media\s*\(\s*prefers-reduced-transparency\s*:\s*reduce\s*\)$/i.test(prelude)) {
          if (inner) reducedTransparencyInners.push(inner);
          continue;
        }
        if (isTopLevel && /^@media\s*\(\s*hover\s*:\s*none\s*\)\s*,\s*\(\s*pointer\s*:\s*coarse\s*\)$/i.test(prelude)) {
          if (inner) touchCoarseInners.push(inner);
          continue;
        }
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
    const sel = compressSelectorList(r.slice(0, brace).trim());
    const body = r.slice(brace + 1, -1).trim();
    if (!body) continue;
    const prev = merged.length ? merged[merged.length - 1] : null;
    if (prev && typeof prev === 'object' && prev.sel === sel) {
      prev.body = prev.body ? `${prev.body};${body}` : body;
    } else {
      merged.push({ sel, body });
    }
  }

  // Pass 2：准备规则列表并计算平级属性最高权重/最后覆盖位置（含简写覆盖长写）
  const prepared = merged.map(item => {
    if (typeof item === 'string') return { raw: item, families: null };
    if (item.atPrelude) {
      const optInner = optimizeRuleList(item.atInner, false);
      return optInner ? { raw: `${item.atPrelude}{${optInner}}`, families: null } : null;
    }
    const decls = splitDeclarations(dedupBlockBody(item.body));
    const shadowInfo = normalizeShadowSelector(item.sel);
    const families = new Set();
    for (const d of decls) {
      const p = parseDecl(d);
      if (p) families.add(propFamily(p.prop));
    }
    return { sel: item.sel, decls, shadowInfo, families };
  }).filter(Boolean);

  const winnerByKey = new Map();
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (!it.shadowInfo) continue;
    const { norm, tier } = it.shadowInfo;
    for (const d of it.decls) {
      const parsed = parseDecl(d);
      if (!parsed || !isShadowPrunableProp(parsed.prop, parsed.val)) continue;
      const updateWin = (pName) => {
        const key = `${norm}\0${pName}`;
        const cur = winnerByKey.get(key);
        if (!cur || tier > cur.tier || (tier === cur.tier && idx > cur.idx)) {
          winnerByKey.set(key, { tier, idx });
        }
      };
      updateWin(parsed.prop);
      const covered = SHORTHAND_COVERS[parsed.prop];
      if (covered) {
        for (const l of covered) updateWin(l);
      }
    }
  }

  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (it.raw !== undefined || !it.shadowInfo) continue;
    const { norm, tier } = it.shadowInfo;
    it.decls = it.decls.filter(d => {
      const parsed = parseDecl(d);
      if (!parsed || !isShadowPrunableProp(parsed.prop, parsed.val)) return true;
      const win = winnerByKey.get(`${norm}\0${parsed.prop}`);
      return !(win && (win.tier > tier || (win.tier === tier && win.idx > idx)));
    });
  }

  // Pass 2.5：层叠安全跨块合并相同（或同源 .ciyu-ui -> .ciyu-ui.ciyu-ui）选择器
  const tailClassOf = (sel) => {
    const m = sel.match(/(\.ciyu-[a-z0-9_-]+)(?:[^.\s]*)$/i);
    return m ? m[1] : null;
  };
  const lastTargetByNorm = new Map();
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (it.raw !== undefined || it.decls.length === 0 || !it.shadowInfo) continue;
    const prev = lastTargetByNorm.get(it.shadowInfo.norm);
    if (!prev || it.shadowInfo.tier > prev.tier || (it.shadowInfo.tier === prev.tier && idx > prev.idx)) {
      lastTargetByNorm.set(it.shadowInfo.norm, { tier: it.shadowInfo.tier, idx });
    }
  }
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (it.raw !== undefined || it.decls.length === 0 || !it.shadowInfo) continue;
    const targetInfo = lastTargetByNorm.get(it.shadowInfo.norm);
    if (!targetInfo || targetInfo.idx <= idx) continue;
    const targetIdx = targetInfo.idx;
    const target = prepared[targetIdx];
    if (!target || target.raw !== undefined) continue;
    const tailCls = tailClassOf(it.sel);
    const stayed = [];
    const forwarded = [];
    for (const d of it.decls) {
      const parsed = parseDecl(d);
      if (!parsed) { stayed.push(d); continue; }
      const fam = propFamily(parsed.prop);
      let blocked = false;
      for (let j = idx + 1; j < targetIdx; j++) {
        const mid = prepared[j];
        if (!mid) continue;
        if (mid.raw !== undefined) {
          if (mid.raw.startsWith('@media') || mid.raw.startsWith('@container') || mid.raw.startsWith('@supports')) {
            if ((!tailCls || mid.raw.includes(tailCls)) && atRuleTouchesFamily(mid.raw, fam, parsed.prop)) {
              blocked = true;
              break;
            }
          }
          continue;
        }
        if (mid.families && mid.families.has(fam)) {
          // 仅当中间规则可能匹配同一类（或无尾类可判）时阻断前移
          if (!tailCls || mid.sel.includes(tailCls)) {
            blocked = true;
            break;
          }
        }
      }
      if (blocked) stayed.push(d);
      else forwarded.push(d);
    }
    if (forwarded.length > 0) {
      it.decls = stayed;
      target.decls = splitDeclarations(dedupBlockBody([...forwarded, ...target.decls].join(';')));
      target.families = new Set();
      for (const td of target.decls) {
        const tp = parseDecl(td);
        if (tp) target.families.add(propFamily(tp.prop));
      }
    }
  }

  // Pass 2.8：层叠安全非相邻同体规则合并（A{X} ... B{X} -> A,B{X}，仅当中间规则零冲突时安全前移）
  // 仅用于分桶匹配的规范键：全部属性属于互不重叠属性族且无厂商前缀回退时，忽略书写顺序做同体归桶，同时保留原声明书写顺序
  const canonicalBodyKey = (decls) => {
    if (decls.length <= 1) return decls.join(';');
    const seenFams = new Set();
    const parsedList = [];
    for (const d of decls) {
      const p = parseDecl(d);
      if (!p || p.prop.startsWith('-')) return decls.join(';');
      const fam = propFamily(p.prop);
      if (seenFams.has(fam)) return decls.join(';');
      seenFams.add(fam);
      parsedList.push({ prop: p.prop, raw: d });
    }
    parsedList.sort((a, b) => (a.prop < b.prop ? -1 : a.prop > b.prop ? 1 : 0));
    return parsedList.map(x => x.raw).join(';');
  };
  const tailClassesOfList = (sel) => {
    const parts = splitSelectorList(sel);
    if (!parts.length) return null;
    const set = new Set();
    for (const p of parts) {
      const tc = tailClassOf(p);
      if (!tc) return null;
      set.add(tc);
    }
    return set;
  };
  const bodyBuckets = new Map();
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (it.raw !== undefined || it.decls.length === 0) continue;
    if (!isMergeableSelectorList(it.sel)) continue;
    const bodyKey = canonicalBodyKey(it.decls);
    if (bodyKey.length < 10) continue;
    if (!bodyBuckets.has(bodyKey)) bodyBuckets.set(bodyKey, []);
    bodyBuckets.get(bodyKey).push(idx);
  }
  for (const [, indices] of bodyBuckets.entries()) {
    if (indices.length < 2) continue;
    for (let a = 0; a < indices.length - 1; a++) {
      const srcIdx = indices[a];
      const src = prepared[srcIdx];
      if (!src || src.decls.length === 0) continue;
      const srcTails = tailClassesOfList(src.sel);
      if (!srcTails) continue;
      const srcProps = [];
      for (const d of src.decls) {
        const p = parseDecl(d);
        if (p) srcProps.push({ prop: p.prop, fam: propFamily(p.prop) });
      }
      const dstIdx = indices[a + 1];
      const dst = prepared[dstIdx];
      if (!dst || dst.decls.length === 0) continue;
      let blocked = false;
      for (let j = srcIdx + 1; j < dstIdx; j++) {
        const mid = prepared[j];
        if (!mid) continue;
        if (mid.raw !== undefined) {
          if (mid.raw.startsWith('@media') || mid.raw.startsWith('@container') || mid.raw.startsWith('@supports')) {
            for (const tc of srcTails) {
              if (mid.raw.includes(tc)) {
                if (srcProps.some(sp => atRuleTouchesFamily(mid.raw, sp.fam, sp.prop))) {
                  blocked = true;
                  break;
                }
              }
            }
          }
          if (blocked) break;
          continue;
        }
        if (mid.decls.length === 0) continue;
        let famHit = false;
        for (const sp of srcProps) {
          if (mid.families && mid.families.has(sp.fam)) { famHit = true; break; }
        }
        if (!famHit) continue;
        const midTails = tailClassesOfList(mid.sel);
        if (!midTails) {
          blocked = true;
          break;
        }
        for (const tc of srcTails) {
          if (midTails.has(tc) || mid.sel.includes(tc)) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }
      if (!blocked) {
        dst.sel = compressSelectorList(`${src.sel},${dst.sel}`);
        src.decls = [];
        src.families = new Set();
      }
    }
  }

  // Pass 3：组装规则 + 相邻相同声明体合并（A{X} B{X} -> A,B{X}）
  const combined = [];
  for (const it of prepared) {
    if (it.raw !== undefined) {
      combined.push({ raw: it.raw });
      continue;
    }
    if (it.decls.length === 0) continue;
    const body = it.decls.join(';');
    const prev = combined.length ? combined[combined.length - 1] : null;
    if (
      prev &&
      prev.body === body &&
      prev.sel &&
      isMergeableSelectorList(prev.sel) &&
      isMergeableSelectorList(it.sel)
    ) {
      prev.sel = compressSelectorList(`${prev.sel},${it.sel}`);
    } else {
      combined.push({ sel: it.sel, body });
    }
  }

  const finalized = combined.map(item => (item.raw !== undefined ? item.raw : `${item.sel}{${item.body}}`));

  // Pass 4：严格保持层叠顺序的精确去重
  const lastExact = new Map();
  for (let i = 0; i < finalized.length; i++) {
    lastExact.set(finalized[i], i);
  }
  const out = [];
  for (let i = 0; i < finalized.length; i++) {
    if (lastExact.get(finalized[i]) === i) out.push(finalized[i]);
  }

  if (reducedTransparencyInners.length > 0) {
    const optTrans = optimizeRuleList(reducedTransparencyInners.join(''), false);
    if (optTrans) {
      out.push(`@media(prefers-reduced-transparency:reduce){${optTrans}}`);
    }
  }
  if (touchCoarseInners.length > 0) {
    const optTouch = optimizeRuleList(touchCoarseInners.join(''), false);
    if (optTouch) {
      out.push(`@media(hover:none),(pointer:coarse){${optTouch}}`);
    }
  }
  if (reducedMotionInners.length > 0) {
    const optReduced = optimizeRuleList(reducedMotionInners.join(''), false);
    if (optReduced) {
      out.push(`@media(prefers-reduced-motion:reduce){${optReduced}}`);
    }
  }
  return out.join('');
}

function optimizeMinifiedCss(css) {
  return optimizeRuleList(css, true);
}

module.exports = { optimizeMinifiedCss };
