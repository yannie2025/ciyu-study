'use strict';

/**
 * 词屿构建期 CSS 优化器（零外部依赖、严格保持层叠顺序）：
 * 1. 合并相邻相同顶层选择器块、相邻相同 @media/@container/@supports 块，以及所有 @media(prefers-reduced-motion:reduce) 块；
 * 2. 清理同一选择器块内被后写属性覆盖的冗余声明（保留最后一个有效值，兼容 -webkit- 前缀及多值回退）；
 * 3. 跨规则清理 100% 被同名选择器或高权重 `.ciyu-ui.ciyu-ui` 同源选择器完全遮蔽的死声明（含简写属性覆盖长写属性）；
 * 4. 层叠安全跨文件合并同名选择器块（当中间规则未触碰同一属性族时，将前块剩余声明安全前移合并进后块，消除多代补丁碎片）；
 * 5. 相邻同体规则合并（A{X} B{X} -> A,B{X}，跳过可能引发选择器列表失效的厂商伪元素）。
 */
const FALLBACK_GUARD_PROPS = new Set(['display', 'backdrop-filter', 'cursor']);

const SHORTHAND_COVERS = {
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'padding-inline', 'padding-block', 'padding-inline-start', 'padding-inline-end', 'padding-block-start', 'padding-block-end'],
  margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-inline', 'margin-block', 'margin-inline-start', 'margin-inline-end', 'margin-block-start', 'margin-block-end'],
  'border-radius': [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
    'border-start-start-radius',
    'border-start-end-radius',
    'border-end-start-radius',
    'border-end-end-radius',
  ],
  background: ['background-color', 'background-image', 'background-position', 'background-size', 'background-repeat', 'background-clip', 'background-origin', 'background-attachment'],
  inset: ['top', 'right', 'bottom', 'left', 'inset-inline', 'inset-block', 'inset-inline-start', 'inset-inline-end', 'inset-block-start', 'inset-block-end'],
};

function propFamily(prop) {
  if (!prop) return '';
  // Physical ↔ logical axes depend on writing-mode. Keep either order intact.
  if (/^(?:min-|max-)?(?:width|height|inline-size|block-size)$/.test(prop)) {
    return (prop.match(/^(?:min|max)-/)?.[0] || '') + 'box-size';
  }
  if (prop === 'white-space' || prop.startsWith('white-space-') ||
      prop === 'text-wrap' || prop.startsWith('text-wrap-')) return 'white-space';
  if (prop === 'border-radius' || /^border-(?:top|bottom|start|end)-(?:left|right|start|end)-radius$/.test(prop)) {
    return 'border-radius';
  }
  if (prop === 'border' || prop.startsWith('border-')) return 'border';
  if (prop === 'padding' || prop.startsWith('padding-')) return 'padding';
  if (prop === 'margin' || prop.startsWith('margin-')) return 'margin';
  if (prop === 'background' || prop.startsWith('background-')) return 'background';
  if (prop === 'inset' || prop.startsWith('inset-') || prop === 'top' || prop === 'right' || prop === 'bottom' || prop === 'left') {
    return 'inset';
  }
  if (prop === 'font' || prop.startsWith('font-') || prop === 'line-height') return 'font';
  if (prop === 'outline' || prop.startsWith('outline-')) return 'outline';
  if (prop === 'flex' || prop.startsWith('flex-')) return 'flex';
  if (prop === 'gap' || prop === 'row-gap' || prop === 'column-gap' || prop === 'grid-gap' || prop === 'grid-row-gap' || prop === 'grid-column-gap') {
    return 'gap';
  }
  if (prop === 'grid' || prop.startsWith('grid-')) return 'grid';
  if (prop.startsWith('place-') || prop.startsWith('align-') || prop.startsWith('justify-')) return 'align-place';
  if (prop === 'overflow' || prop.startsWith('overflow-')) return 'overflow';
  if (prop === 'overscroll-behavior' || prop.startsWith('overscroll-behavior-')) return 'overscroll-behavior';
  if (prop === 'scroll-margin' || prop.startsWith('scroll-margin-')) return 'scroll-margin';
  if (prop === 'scroll-padding' || prop.startsWith('scroll-padding-')) return 'scroll-padding';
  if (prop === 'transition' || prop.startsWith('transition-')) return 'transition';
  if (prop === 'animation' || prop.startsWith('animation-')) return 'animation';
  if (prop === 'text-decoration' || prop.startsWith('text-decoration-')) return 'text-decoration';
  if (prop === 'mask' || prop.startsWith('mask-') || prop === '-webkit-mask' || prop.startsWith('-webkit-mask-')) return 'mask';
  if (prop === 'list-style' || prop.startsWith('list-style-')) return 'list-style';
  if (prop === 'columns' || prop === 'column-width' || prop === 'column-count') return 'columns';
  if (prop.startsWith('contain-intrinsic-')) return 'contain-intrinsic-size';
  if (prop === 'transform' || prop === 'translate' || prop === 'scale' || prop === 'rotate') return 'transform';
  return prop;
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
  const decls = splitDeclarations(body).map(d => {
    const colon = d.indexOf(':');
    if (colon <= 0) return d;
    const rawProp = d.slice(0, colon).trim();
    if (rawProp.startsWith('--')) {
      const val = d.slice(colon + 1).trim();
      if (val && !val.includes('"') && !val.includes("'")) {
        const compact = val
          .replace(/\s*,\s*/g, ',')
          .replace(/\(\s+/g, '(')
          .replace(/\s+\)/g, ')')
          .replace(/\b0\.(\d+)/g, '.$1');
        return `${rawProp}:${compact}`;
      }
    }
    if ((rawProp === 'border' || rawProp === 'border-top' || rawProp === 'border-right' || rawProp === 'border-bottom' || rawProp === 'border-left') && d.slice(colon + 1).trim() === 'none') {
      return `${rawProp}:0`;
    }
    if (d.includes('rgba(')) {
      return d.replace(/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)/g, (full, r, g, b, a) => {
        const R = Number(r), G = Number(g), B = Number(b), A = Number(a);
        if (R > 255 || G > 255 || B > 255 || A < 0 || A > 1) return full;
        const a255 = Math.round(A * 255);
        if (Math.abs(a255 / 255 - A) > 1e-6) return full;
        const hex2 = n => n.toString(16).padStart(2, '0');
        let outHex = `#${hex2(R)}${hex2(G)}${hex2(B)}${a255 === 255 ? '' : hex2(a255)}`;
        if (outHex.length === 9 && outHex[1] === outHex[2] && outHex[3] === outHex[4] && outHex[5] === outHex[6] && outHex[7] === outHex[8]) {
          outHex = `#${outHex[1]}${outHex[3]}${outHex[5]}${outHex[7]}`;
        } else if (outHex.length === 7 && outHex[1] === outHex[2] && outHex[3] === outHex[4] && outHex[5] === outHex[6]) {
          outHex = `#${outHex[1]}${outHex[3]}${outHex[5]}`;
        }
        return outHex.length < full.length ? outHex : full;
      });
    }
    return d;
  });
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

function findBalancedParenEnd(str, openIdx) {
  let depth = 0;
  let inStr = null;
  for (let i = openIdx; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function maxSpecificity(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a[0] !== b[0]) return a[0] > b[0] ? a : b;
  if (a[1] !== b[1]) return a[1] > b[1] ? a : b;
  return a[2] >= b[2] ? a : b;
}

function addSpecificity(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

/**
 * 严格的 CSS Selectors Level 4 平衡括号特异性计算：
 * - :where(...) 贡献恒为 (0,0,0)（支持任意层嵌套）；
 * - :is(...) / :not(...) 整体取参数选择器列表中最高特异性（与浏览器层叠语义一致）；
 * - 遇到无法安全判定的复杂函数伪类（如 :has(...) / :nth-child(... of ...)）返回 null 触发保守阻断。
 */
function calcSelectorSpecificity(sel) {
  if (!sel || typeof sel !== 'string') return null;
  const s = sel.trim();
  if (!s) return null;
  let acc = [0, 0, 0];
  let plain = '';
  let i = 0;
  let inStr = null;
  let inAttr = false;

  while (i < s.length) {
    const ch = s[i];
    if (inStr) {
      plain += ch;
      if (ch === '\\' && i + 1 < s.length) { plain += s[++i]; }
      else if (ch === inStr) inStr = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; plain += ch; i++; continue; }
    if (ch === '[') { inAttr = true; plain += ch; i++; continue; }
    if (ch === ']') { inAttr = false; plain += ch; i++; continue; }

    if (!inAttr && ch === ':' && s[i + 1] !== ':') {
      const m = /^:([a-z-]+)\(/i.exec(s.slice(i));
      if (m) {
        const fnName = m[1].toLowerCase();
        const openIdx = i + m[0].length - 1;
        const closeIdx = findBalancedParenEnd(s, openIdx);
        if (closeIdx < 0) return null;
        const inner = s.slice(openIdx + 1, closeIdx).trim();
        if (fnName === 'where') {
          // :where() contributes strictly (0, 0, 0)
        } else if (fnName === 'is' || fnName === 'not') {
          const subs = splitSelectorList(inner);
          if (!subs.length) return null;
          let best = [0, 0, 0];
          for (const sub of subs) {
            const subSp = calcSelectorSpecificity(sub);
            if (!subSp) return null;
            best = maxSpecificity(best, subSp);
          }
          acc = addSpecificity(acc, best);
        } else if (fnName === 'has') {
          return null;
        } else if (/^nth-(?:last-)?(?:child|of-type)$/.test(fnName)) {
          if (/\bof\b/i.test(inner)) return null;
          acc = addSpecificity(acc, [0, 1, 0]);
        } else if (fnName === 'lang' || fnName === 'dir' || fnName === 'state') {
          acc = addSpecificity(acc, [0, 1, 0]);
        } else {
          return null;
        }
        plain += ' ';
        i = closeIdx + 1;
        continue;
      }
    }
    plain += ch;
    i++;
  }

  if (inStr || inAttr) return null;
  const ids = (plain.match(/#[A-Za-z0-9_-]+/g) || []).length;
  const attrs = (plain.match(/\[[^\]]+\]/g) || []).length;
  const pseudoEls = (plain.match(/::[A-Za-z0-9_-]+|:(?:before|after|first-line|first-letter)\b/gi) || []).length;
  const noPE = plain.replace(/::[A-Za-z0-9_-]+|:(?:before|after|first-line|first-letter)\b/gi, '');
  const cls = (noPE.match(/\.[A-Za-z0-9_-]+/g) || []).length;
  const pseudos = (noPE.match(/:[A-Za-z0-9_-]+/g) || []).length;
  const stripped = noPE
    .replace(/:[A-Za-z0-9_-]+/g, '')
    .replace(/\[[^\]]+\]/g, '')
    .replace(/[.#][A-Za-z0-9_-]+/g, '');
  const tags = (stripped.match(/\b[a-z][a-z0-9-]*\b/gi) || []).length;
  return addSpecificity(acc, [ids, cls + attrs + pseudos, tags + pseudoEls]);
}

function calcBranchSpecificity(branch) {
  return calcSelectorSpecificity(branch);
}

function sameSpecificity(a, b) {
  return Boolean(a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
}

function stripFunctionalPseudos(subj) {
  let out = '';
  let i = 0;
  let inStr = null;
  let inAttr = false;
  while (i < subj.length) {
    const ch = subj[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < subj.length) { out += subj[++i]; }
      else if (ch === inStr) inStr = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; out += ch; i++; continue; }
    if (ch === '[') { inAttr = true; out += ch; i++; continue; }
    if (ch === ']') { inAttr = false; out += ch; i++; continue; }
    if (!inAttr && ch === ':' && subj[i + 1] !== ':') {
      const m = /^:[a-z-]+\(/i.exec(subj.slice(i));
      if (m) {
        const openIdx = i + m[0].length - 1;
        const closeIdx = findBalancedParenEnd(subj, openIdx);
        if (closeIdx > openIdx) {
          i = closeIdx + 1;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function branchPseudoElement(branch) {
  const m = /(::[a-z0-9_-]+|:(?:before|after|first-line|first-letter))$/i.exec(branch.trim());
  if (!m) return '';
  return m[1].startsWith('::') ? m[1].toLowerCase() : `:${m[1].toLowerCase()}`;
}

function branchSubjectCompound(branch) {
  const s = branch.trim();
  let lastSep = -1;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) lastSep = i;
  }
  return s.slice(lastSep + 1);
}

function branchSubjectTag(branch) {
  const subj = stripFunctionalPseudos(branchSubjectCompound(branch));
  const m = /^([a-z][a-z0-9-]*)(?=[.#:\[]|$)/i.exec(subj);
  return m ? m[1].toLowerCase() : '';
}

function branchThemePolarity(branch) {
  const cleaned = stripFunctionalPseudos(branch);
  const isDark = /\.theme-dark\b|\[data-theme=["']?dark["']?\]/i.test(cleaned);
  const isLight = /\.theme-light\b|\[data-theme=["']?(?:light|paper|sepia)["']?\]/i.test(cleaned);
  if (isDark && !isLight) return 'dark';
  if (isLight && !isDark) return 'light';
  return '';
}

function branchSubjectAttrEqs(branch) {
  const subj = stripFunctionalPseudos(branchSubjectCompound(branch));
  const map = new Map();
  for (const m of subj.matchAll(/\[([a-z0-9_-]+)=["']?([^"'\]]+)["']?\]/gi)) {
    map.set(m[1].toLowerCase(), m[2]);
  }
  return map;
}

function branchSubjectClasses(branch) {
  const subj = stripFunctionalPseudos(branchSubjectCompound(branch));
  const out = [];
  for (const m of subj.matchAll(/\.(ciyu-[a-z0-9_-]+)/gi)) {
    out.push(m[1]);
  }
  return out;
}

function findFirstIsOrWhere(sel) {
  let inStr = null;
  let inAttr = false;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (ch === '[') { inAttr = true; continue; }
    if (ch === ']') { inAttr = false; continue; }
    if (!inAttr && ch === ':' && sel[i + 1] !== ':') {
      const m = /^:(is|where)\(/i.exec(sel.slice(i));
      if (m) {
        const openIdx = i + m[0].length - 1;
        const closeIdx = findBalancedParenEnd(sel, openIdx);
        if (closeIdx > openIdx) {
          return { start: i, openIdx, closeIdx, inner: sel.slice(openIdx + 1, closeIdx) };
        }
      }
    }
  }
  return null;
}

function expandIsBranchesWithSpecificity(sel) {
  const out = [];
  const MAX_BRANCHES = 64;
  for (const top of splitSelectorList(sel)) {
    // R01 关键修复：先按 CSS L4 规则计算整个顶层选择器的真实特异性（:is() 取最大参数特异性），
    // 再展开其分支进行元素互斥分析，绝不把 :is(.ciyu-a, div.ciyu-b) 中的 .ciyu-a 误降权为 (0,2,0)！
    const topSp = calcSelectorSpecificity(top);
    let expandedCount = 0;
    let overflow = false;
    const rec = (s) => {
      if (overflow) return;
      const hit = findFirstIsOrWhere(s);
      if (!hit) {
        out.push({ branch: s.trim(), sp: topSp });
        expandedCount++;
        if (expandedCount >= MAX_BRANCHES) overflow = true;
        return;
      }
      const parts = splitSelectorList(hit.inner);
      if (!parts.length) {
        out.push({ branch: s.trim(), sp: null });
        return;
      }
      for (const part of parts) {
        rec(s.slice(0, hit.start) + part + s.slice(hit.closeIdx + 1));
        if (overflow) break;
      }
    };
    rec(top);
    if (overflow) {
      // 超大分支保守记为 null 特异性，阻断跨规则移动
      out.push({ branch: top.trim(), sp: null });
    }
  }
  return out;
}

function expandIsBranches(sel) {
  return expandIsBranchesWithSpecificity(sel).map(x => x.branch);
}

function flattenNestedIs(sel) {
  let prev = '';
  let cur = sel;
  while (cur !== prev) {
    prev = cur;
    cur = cur.replace(/:is\(([^()]*):is\(([^()]+)\)([^()]*)\)/g, (_, before, inner, after) => {
      if ((before && !before.endsWith(',')) || (after && !after.startsWith(','))) {
        return `:is(${before}:is(${inner})${after})`;
      }
      return `:is(${before}${inner}${after})`;
    });
  }
  return cur;
}

function classesCanCoexist(cA, cB, coProof) {
  if (cA === cB) return true;
  if (cA.split('--')[0] === cB.split('--')[0]) return true;
  if (!coProof) return true;
  const { knownClasses, edges, wildcards, fileMutated } = coProof;
  if (!knownClasses.has(cA) || !knownClasses.has(cB)) return true;
  if (wildcards.has(cA) || wildcards.has(cB)) return true;
  if (edges.get(cA)?.has(cB)) return true;
  // If either class is mutated via classList.add/toggle/addClass in a file that also mentions the other, conservatively allow coexistence
  const mutFilesA = fileMutated.get(cA);
  if (mutFilesA) {
    const filesB = coProof.classToFiles.get(cB);
    if (filesB) {
      for (const f of mutFilesA) {
        if (filesB.has(f)) return true;
      }
    }
  }
  const mutFilesB = fileMutated.get(cB);
  if (mutFilesB) {
    const filesA = coProof.classToFiles.get(cA);
    if (filesA) {
      for (const f of mutFilesB) {
        if (filesA.has(f)) return true;
      }
    }
  }
  return false;
}

function branchesCanTie(bA, bB, coProof, spAOverride = undefined, spBOverride = undefined) {
  if (branchPseudoElement(bA) !== branchPseudoElement(bB)) return false;
  const tagA = branchSubjectTag(bA);
  const tagB = branchSubjectTag(bB);
  if (tagA && tagB && tagA !== tagB) return false;
  const polA = branchThemePolarity(bA);
  const polB = branchThemePolarity(bB);
  if (polA && polB && polA !== polB) return false;
  const attrsA = branchSubjectAttrEqs(bA);
  const attrsB = branchSubjectAttrEqs(bB);
  for (const [k, vA] of attrsA.entries()) {
    if (attrsB.has(k) && attrsB.get(k) !== vA) return false;
  }
  if (coProof) {
    const clsA = branchSubjectClasses(bA);
    const clsB = branchSubjectClasses(bB);
    if (clsA.length > 0 && clsB.length > 0) {
      for (const cA of clsA) {
        for (const cB of clsB) {
          if (!classesCanCoexist(cA, cB, coProof)) return false;
        }
      }
    }
  }
  const spA = spAOverride !== undefined ? spAOverride : calcSelectorSpecificity(bA);
  const spB = spBOverride !== undefined ? spBOverride : calcSelectorSpecificity(bB);
  // 保守守卫：无法解析精确特异性（null）时视为可能同权，严禁跨越移动
  if (!spA || !spB) return true;
  if (!sameSpecificity(spA, spB)) return false;
  return true;
}

function selectorsCanTie(selA, selB, coProof) {
  const listA = expandIsBranchesWithSpecificity(selA);
  const listB = expandIsBranchesWithSpecificity(selB);
  for (const a of listA) {
    for (const b of listB) {
      if (branchesCanTie(a.branch, b.branch, coProof, a.sp, b.sp)) return true;
    }
  }
  return false;
}

function atRuleCanTie(rawAt, movingSel, fam, prop, exclusiveOwners) {
  if (!atRuleTouchesFamily(rawAt, fam, prop)) return false;
  const brace = rawAt.indexOf('{');
  if (brace <= 0 || !rawAt.endsWith('}')) return true;
  const innerRules = parseTopLevelRules(rawAt.slice(brace + 1, -1));
  for (const ir of innerRules) {
    const t = ir.trim();
    if (!t) continue;
    if (t.startsWith('@')) {
      if (atRuleCanTie(t, movingSel, fam, prop, exclusiveOwners)) return true;
      continue;
    }
    const ib = t.indexOf('{');
    if (ib <= 0 || !t.endsWith('}')) return true;
    const iSel = t.slice(0, ib).trim();
    const iBody = t.slice(ib + 1, -1).trim();
    if (!atRuleTouchesFamily(`@x{${iBody}}`, fam, prop)) continue;
    if (selectorsCanTie(movingSel, iSel, exclusiveOwners)) return true;
  }
  return false;
}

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
        // Safe for combinators (space/>/+/~) AND compound suffixes (.cls/[attr]/:pseudo) on the matched .ciyu-ui element
        if (!rest || !/^[ >+~.\[:]/u.test(rest)) continue;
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

  // Collapse identical-specificity compound dark-mode roots (.theme-dark .ciyu-ui(.ciyu-ui)?.ciyu-X, .ciyu-ui(.ciyu-ui)?.ciyu-X[data-theme=dark])
  const darkCompoundByCls = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const mA = /^\.theme-dark (\.ciyu-ui(?:\.ciyu-ui)?)(\.ciyu-[a-z0-9_-]+.*)$/i.exec(it);
    if (mA) {
      const key = `${mA[1]}\0${mA[2]}`;
      const entry = darkCompoundByCls.get(key) || { root: mA[1], rest: mA[2] };
      entry.a = i;
      darkCompoundByCls.set(key, entry);
      continue;
    }
    const mB = /^(\.ciyu-ui(?:\.ciyu-ui)?)(\.ciyu-[a-z0-9_-]+)\[data-theme=dark\](.*)$/i.exec(it);
    if (mB) {
      const rest = `${mB[2]}${mB[3]}`;
      const key = `${mB[1]}\0${rest}`;
      const entry = darkCompoundByCls.get(key) || { root: mB[1], rest };
      entry.b = i;
      darkCompoundByCls.set(key, entry);
    }
  }
  const dcReplace = new Map();
  const dcDrop = new Set();
  for (const entry of darkCompoundByCls.values()) {
    if (entry.a !== undefined && entry.b !== undefined) {
      const first = Math.min(entry.a, entry.b);
      const second = Math.max(entry.a, entry.b);
      dcReplace.set(first, `:is(.theme-dark ${entry.root},${entry.root}[data-theme=dark])${entry.rest}`);
      dcDrop.add(second);
    }
  }
  if (dcReplace.size > 0) {
    const next = [];
    for (let i = 0; i < items.length; i++) {
      if (dcDrop.has(i)) continue;
      next.push(dcReplace.has(i) ? dcReplace.get(i) : items[i]);
    }
    items = next;
  }

  // 根作用域覆盖整棵视图。保留末尾的类名，避免浏览器对每个滚入视口的节点都尝试匹配 :is(...)。
  const isUiRoot = pref => pref === '.ciyu-ui' || pref === '.ciyu-ui.ciyu-ui';
  // Factor common prefix across >= 2 equal-specificity selectors (descendant or compound .ciyu-* + optional pseudo)
  const byCommonPrefix = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const mDesc = /^(.+?)\s+(\.ciyu-[a-z0-9_-]+)(:(?:hover|focus-visible|focus|active|disabled|checked))?$/i.exec(it);
    const mComp = !mDesc
      ? /^((?:\.ciyu-[a-z0-9_-]+)+)(\.ciyu-[a-z0-9_-]+)(:(?:hover|focus-visible|focus|active|disabled|checked))?$/i.exec(it)
      : null;
    const m = mDesc || mComp;
    if (!m) continue;
    const pref = m[1];
    if (mDesc && isUiRoot(pref)) continue;
    const sep = mDesc ? ' ' : '';
    const cls = m[2];
    const pseudo = m[3] || '';
    if (!isMergeableSelectorList(pref)) continue;
    const groupKey = `${pref}\0${sep}\0${pseudo}`;
    if (!byCommonPrefix.has(groupKey)) byCommonPrefix.set(groupKey, { pref, sep, pseudo, entries: [] });
    byCommonPrefix.get(groupKey).entries.push({ idx: i, cls });
  }
  const factorReplace = new Map();
  const factorDrop = new Set();
  for (const { pref, sep, pseudo, entries } of byCommonPrefix.values()) {
    if (entries.length < 2) continue;
    const origLen = entries.reduce((sum, e) => sum + pref.length + sep.length + e.cls.length + pseudo.length, 0) + (entries.length - 1);
    const factored = `${pref}${sep}:is(${entries.map(e => e.cls).join(',')})${pseudo}`;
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

  // Generalized equal-specificity descendant prefix factoring (last-space first, then first-space):
  // `P S1, P S2` -> `P :is(S1,S2)` strictly when sp(S1)==sp(S2) and zero pseudo-elements
  const factorSpacePrefixPass = (useLastSpace) => {
    if (items.length < 2) return;
    const bySpacePref = new Map();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!isMergeableSelectorList(it) || /::|:(?:before|after|first-line|first-letter)\b/i.test(it)) continue;
      let spPos = -1;
      let dep = 0;
      for (let k = 0; k < it.length; k++) {
        const ch = it[k];
        if (ch === '(' || ch === '[') dep++;
        else if (ch === ')' || ch === ']') dep = Math.max(0, dep - 1);
        else if (ch === ' ' && dep === 0) {
          spPos = k;
          if (!useLastSpace) break;
        }
      }
      if (spPos <= 0) continue;
      const pref = it.slice(0, spPos);
      if (isUiRoot(pref)) continue;
      const rest = it.slice(spPos + 1).trim();
      if (!rest || rest.startsWith('>') || rest.startsWith('+') || rest.startsWith('~')) continue;
      const sp = calcBranchSpecificity(rest);
      if (!sp) continue;
      const gk = `${pref}\0${sp[0]},${sp[1]},${sp[2]}`;
      if (!bySpacePref.has(gk)) bySpacePref.set(gk, { pref, entries: [] });
      bySpacePref.get(gk).entries.push({ idx: i, rest });
    }
    const genReplace = new Map();
    const genDrop = new Set();
    for (const { pref, entries } of bySpacePref.values()) {
      if (entries.length < 2) continue;
      const origLen = entries.reduce((sum, e) => sum + pref.length + 1 + e.rest.length, 0) + (entries.length - 1);
      const factored = `${pref} :is(${entries.map(e => e.rest).join(',')})`;
      if (factored.length < origLen) {
        genReplace.set(entries[0].idx, factored);
        for (let k = 1; k < entries.length; k++) genDrop.add(entries[k].idx);
      }
    }
    if (genReplace.size > 0) {
      const next = [];
      for (let i = 0; i < items.length; i++) {
        if (genDrop.has(i)) continue;
        next.push(genReplace.has(i) ? genReplace.get(i) : items[i]);
      }
      items = next;
    }
  };
  factorSpacePrefixPass(true);
  factorSpacePrefixPass(false);

  return flattenNestedIs(items.join(','));
}

function normalizeShadowSelector(sel) {
  if (!sel) return null;
  if (splitSelectorList(sel).length > 1) return null;
  const tier = sel.includes('.ciyu-ui.ciyu-ui') ? 2 : 1;
  const norm = sel.replace(/\.ciyu-ui\.ciyu-ui/g, '.ciyu-ui');
  return { norm, tier };
}

function atRuleTouchesFamily(rawAt, fam, prop) {
  if (/\ball\s*:/i.test(rawAt)) return true;
  if (fam === 'padding') return /\bpadding(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'margin') return /\bmargin(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'border-radius') return /\bborder-(?:[a-z-]+-)?radius\s*:/i.test(rawAt);
  if (fam === 'background') return /\bbackground(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'inset') return /\b(?:inset(?:-[a-z-]+)?|top|right|bottom|left)\s*:/i.test(rawAt);
  if (fam === 'border') return /\bborder(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'font') return /\b(?:font(?:-[a-z-]+)?|line-height)\s*:/i.test(rawAt);
  if (fam === 'outline') return /\boutline(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'flex') return /\bflex(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'gap') return /\b(?:(?:grid-)?(?:row-|column-)?gap)\s*:/i.test(rawAt);
  if (fam === 'grid') return /\bgrid(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'align-place') return /\b(?:place|align|justify)-[a-z-]+\s*:/i.test(rawAt);
  if (fam === 'overflow') return /\boverflow(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'overscroll-behavior') return /\boverscroll-behavior(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'scroll-margin') return /\bscroll-margin(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'scroll-padding') return /\bscroll-padding(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'transition') return /\btransition(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'animation') return /\banimation(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'text-decoration') return /\btext-decoration(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'mask') return /(?:-webkit-)?\bmask(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'list-style') return /\blist-style(?:-[a-z-]+)?\s*:/i.test(rawAt);
  if (fam === 'columns') return /\b(?:columns|column-width|column-count)\s*:/i.test(rawAt);
  if (fam === 'contain-intrinsic-size') return /\bcontain-intrinsic-[a-z-]+\s*:/i.test(rawAt);
  if (fam === 'transform') return /\b(?:transform|translate|scale|rotate)\s*:/i.test(rawAt);
  return rawAt.includes(`${prop}:`);
}

function isShadowPrunableProp(prop, val) {
  if (!prop || prop.startsWith('-') || FALLBACK_GUARD_PROPS.has(prop)) return false;
  if (/(?:-webkit-|-moz-|!important)/i.test(val)) return false;
  return true;
}

function isMergeableSelectorList(sel) {
  // 跳过可能因浏览器的无效伪元素整组作废的厂商选择器
  return !/::-webkit-|::-moz-|:-moz-|:-ms-/i.test(sel);
}

function optimizeRuleList(css, isTopLevel = true, exclusiveOwners = null) {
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
        // 严格仅合并相邻且条件完全一致的 @media/@container/@supports 块，绝不把非相邻媒体块移至文末（防止改写层叠顺序）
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
      const optInner = optimizeRuleList(item.atInner, false, exclusiveOwners);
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
    if (it.raw !== undefined || !it.decls.length) continue;
    const norm = it.shadowInfo ? it.shadowInfo.norm : `EXACT\0${it.sel}`;
    const tier = it.shadowInfo ? it.shadowInfo.tier : 1;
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
    if (it.raw !== undefined || !it.decls.length) continue;
    const norm = it.shadowInfo ? it.shadowInfo.norm : `EXACT\0${it.sel}`;
    const tier = it.shadowInfo ? it.shadowInfo.tier : 1;
    it.decls = it.decls.filter(d => {
      const parsed = parseDecl(d);
      if (!parsed || !isShadowPrunableProp(parsed.prop, parsed.val)) return true;
      const win = winnerByKey.get(`${norm}\0${parsed.prop}`);
      return !(win && (win.tier > tier || (win.tier === tier && win.idx > idx)));
    });
  }

  // Pass 2.5：层叠安全跨块合并（严格要求：1. 完全相同选择器，禁止跨特异性层级提权；2. 任意中间规则只要触碰同一属性族且可能同权碰撞即禁止移动）
  const lastTargetByExactSel = new Map();
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (it.raw !== undefined || it.decls.length === 0) continue;
    lastTargetByExactSel.set(it.sel, idx);
  }
  for (let idx = 0; idx < prepared.length; idx++) {
    const it = prepared[idx];
    if (it.raw !== undefined || it.decls.length === 0) continue;
    const targetIdx = lastTargetByExactSel.get(it.sel);
    if (targetIdx === undefined || targetIdx <= idx) continue;
    const target = prepared[targetIdx];
    if (!target || target.raw !== undefined || target.sel !== it.sel) continue;
    const stayed = [];
    const forwarded = [];
    for (const d of it.decls) {
      const parsed = parseDecl(d);
      if (!parsed || parsed.prop === 'all') { stayed.push(d); continue; }
      const fam = propFamily(parsed.prop);
      let blocked = false;
      for (let j = idx + 1; j < targetIdx; j++) {
        const mid = prepared[j];
        if (!mid) continue;
        if (mid.raw !== undefined) {
          if (mid.raw.startsWith('@media') || mid.raw.startsWith('@container') || mid.raw.startsWith('@supports')) {
            if (atRuleCanTie(mid.raw, it.sel, fam, parsed.prop, exclusiveOwners)) {
              blocked = true;
              break;
            }
          }
          continue;
        }
        if (mid.decls.length > 0 && mid.families && (mid.families.has('all') || mid.families.has(fam))) {
          if (selectorsCanTie(it.sel, mid.sel, exclusiveOwners)) {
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
      it.families = new Set();
      for (const sd of it.decls) {
        const sp = parseDecl(sd);
        if (sp) it.families.add(propFamily(sp.prop));
      }
      target.decls = splitDeclarations(dedupBlockBody([...forwarded, ...target.decls].join(';')));
      target.families = new Set();
      for (const td of target.decls) {
        const tp = parseDecl(td);
        if (tp) target.families.add(propFamily(tp.prop));
      }
    }
  }

  // Pass 2.8：层叠安全非相邻同体规则合并（A{X} ... B{X} -> A,B{X}，保守属性族阻断：任意中间规则触碰同属性族即放弃两个方向移动）
  const canonicalBodyKey = (decls) => {
    if (decls.length <= 1) return decls.join(';');
    const seenFams = new Set();
    const parsedList = [];
    const byProp = new Map();
    for (const d of decls) {
      const p = parseDecl(d);
      if (!p) return decls.join(';');
      byProp.set(p.prop, p.val);
    }
    for (const d of decls) {
      const p = parseDecl(d);
      if (!p) return decls.join(';');
      if (p.prop === '-webkit-backdrop-filter' && byProp.get('backdrop-filter') === p.val) {
        parsedList.push({ prop: 'backdrop-filter\0webkit', raw: d });
        continue;
      }
      if (p.prop.startsWith('-')) return decls.join(';');
      const fam = propFamily(p.prop);
      if (seenFams.has(fam)) return decls.join(';');
      seenFams.add(fam);
      parsedList.push({ prop: p.prop, raw: d });
    }
    parsedList.sort((a, b) => (a.prop < b.prop ? -1 : a.prop > b.prop ? 1 : 0));
    return parsedList.map(x => x.raw).join(';');
  };
  const hasRangeConflict = (fromIdx, toIdx, movingSel, props) => {
    for (let j = fromIdx + 1; j < toIdx; j++) {
      const mid = prepared[j];
      if (!mid) continue;
      if (mid.raw !== undefined) {
        if (mid.raw.startsWith('@media') || mid.raw.startsWith('@container') || mid.raw.startsWith('@supports')) {
          if (props.some(sp => sp.prop === 'all' || atRuleCanTie(mid.raw, movingSel, sp.fam, sp.prop, exclusiveOwners))) {
            return true;
          }
        }
        continue;
      }
      if (mid.decls.length === 0) continue;
      const touches = (mid.families && mid.families.has('all'))
        || props.some(sp => sp.prop === 'all' || (mid.families && mid.families.has(sp.fam)));
      if (!touches) continue;
      if (selectorsCanTie(movingSel, mid.sel, exclusiveOwners)) return true;
    }
    return false;
  };
  // Pass 2.8：层叠安全非相邻同体规则合并（最多两轮收敛，因首轮合并清空的中间块可能释放新安全邻接）
  for (let passIter = 0; passIter < 2; passIter++) {
    const bodyBuckets = new Map();
    for (let idx = 0; idx < prepared.length; idx++) {
      const it = prepared[idx];
      if (it.raw !== undefined || it.decls.length === 0) continue;
      if (!isMergeableSelectorList(it.sel)) continue;
      const bodyKey = canonicalBodyKey(it.decls);
      if (bodyKey.length < 4) continue;
      if (!bodyBuckets.has(bodyKey)) bodyBuckets.set(bodyKey, []);
      bodyBuckets.get(bodyKey).push(idx);
    }
    let mergedAny = false;
    for (const [, indices] of bodyBuckets.entries()) {
      if (indices.length < 2) continue;
      for (let a = 0; a < indices.length - 1; a++) {
        const srcIdx = indices[a];
        const src = prepared[srcIdx];
        if (!src || src.decls.length === 0) continue;
        const srcProps = [];
        for (const d of src.decls) {
          const p = parseDecl(d);
          if (p) srcProps.push({ prop: p.prop, fam: propFamily(p.prop) });
        }
        if (!srcProps.length) continue;
        for (let b = a + 1; b < indices.length; b++) {
          const dstIdx = indices[b];
          const dst = prepared[dstIdx];
          if (!dst || dst.decls.length === 0) continue;
          // 方向 1：仅当 src 与中间规则在同属性族上不可能同权碰撞时前移并入 dst
          if (!hasRangeConflict(srcIdx, dstIdx, src.sel, srcProps)) {
            dst.sel = compressSelectorList(`${src.sel},${dst.sel}`);
            src.decls = [];
            src.families = new Set();
            mergedAny = true;
            break;
          }
          // 方向 2：若 src 不可前移，仅当 dst 与中间规则在同属性族上不可能同权碰撞时回溯并入 src
          if (!hasRangeConflict(srcIdx, dstIdx, dst.sel, srcProps)) {
            src.sel = compressSelectorList(`${src.sel},${dst.sel}`);
            dst.decls = [];
            dst.families = new Set();
            mergedAny = true;
          }
        }
      }
    }
    if (!mergedAny) break;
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

  // Pass 3.5：层叠安全合并相同 @media / @container / @supports 块（仅当两块之间无任何可同权碰撞的中间规则时才合并，绝不触发 P1-24 移尾覆盖）
  const atEntries = finalized.map(raw => {
    if (!raw.startsWith('@')) {
      const b = raw.indexOf('{');
      if (b <= 0 || !raw.endsWith('}')) return { raw, isAt: false };
      const sel = raw.slice(0, b).trim();
      const decls = splitDeclarations(raw.slice(b + 1, -1));
      const fams = new Set();
      for (const d of decls) {
        const p = parseDecl(d);
        if (p) fams.add(propFamily(p.prop));
      }
      return { raw, isAt: false, sel, fams };
    }
    const b = raw.indexOf('{');
    if (b <= 0 || !raw.endsWith('}')) return { raw, isAt: false };
    const prelude = raw.slice(0, b).trim();
    if (!/^@(?:media|container|supports)\b/i.test(prelude)) return { raw, isAt: false };
    const inner = raw.slice(b + 1, -1).trim();
    const innerRules = parseTopLevelRules(inner).map(ir => {
      const t = ir.trim();
      const ib = t.indexOf('{');
      if (ib <= 0 || !t.endsWith('}') || t.startsWith('@')) return null;
      const iSel = t.slice(0, ib).trim();
      const iDecls = splitDeclarations(t.slice(ib + 1, -1));
      const iProps = [];
      for (const d of iDecls) {
        const p = parseDecl(d);
        if (p) iProps.push({ prop: p.prop, fam: propFamily(p.prop) });
      }
      return { sel: iSel, props: iProps };
    });
    const canAnalyze = innerRules.length > 0 && innerRules.every(Boolean);
    return { raw, isAt: true, prelude, inner, innerRules: canAnalyze ? innerRules : null, dropped: false };
  });

  const atBlockCanCross = (blockEntry, fromIdx, toIdx) => {
    if (!blockEntry.innerRules) return false;
    for (let j = fromIdx + 1; j < toIdx; j++) {
      const mid = atEntries[j];
      if (!mid || mid.dropped) continue;
      if (mid.isAt) {
        for (const ir of blockEntry.innerRules) {
          for (const sp of ir.props) {
            if (sp.prop === 'all' || atRuleCanTie(mid.raw, ir.sel, sp.fam, sp.prop, exclusiveOwners)) return false;
          }
        }
      } else if (mid.sel && mid.fams) {
        for (const ir of blockEntry.innerRules) {
          for (const sp of ir.props) {
            if (sp.prop === 'all' || mid.fams.has('all') || mid.fams.has(sp.fam)) {
              if (selectorsCanTie(ir.sel, mid.sel, exclusiveOwners)) return false;
            }
          }
        }
      } else {
        return false;
      }
    }
    return true;
  };

  const atByPrelude = new Map();
  for (let i = 0; i < atEntries.length; i++) {
    const e = atEntries[i];
    if (!e.isAt) continue;
    if (!atByPrelude.has(e.prelude)) atByPrelude.set(e.prelude, []);
    atByPrelude.get(e.prelude).push(i);
  }
  for (const [, idxs] of atByPrelude.entries()) {
    if (idxs.length < 2) continue;
    for (let a = 0; a < idxs.length - 1; a++) {
      const srcIdx = idxs[a];
      const src = atEntries[srcIdx];
      if (!src || src.dropped || !src.innerRules) continue;
      for (let b = a + 1; b < idxs.length; b++) {
        const dstIdx = idxs[b];
        const dst = atEntries[dstIdx];
        if (!dst || dst.dropped) continue;
        if (atBlockCanCross(src, srcIdx, dstIdx)) {
          const mergedInner = optimizeRuleList(`${src.inner}${dst.inner}`, false, exclusiveOwners);
          dst.inner = mergedInner;
          dst.raw = mergedInner ? `${dst.prelude}{${mergedInner}}` : '';
          dst.innerRules = [...src.innerRules, ...(dst.innerRules || [])];
          src.dropped = true;
          break;
        }
      }
    }
  }

  const afterAtMerge = atEntries.filter(e => !e.dropped && e.raw).map(e => e.raw);

  // Pass 4：严格保持层叠顺序的精确去重
  const lastExact = new Map();
  for (let i = 0; i < afterAtMerge.length; i++) {
    lastExact.set(afterAtMerge[i], i);
  }
  const out = [];
  for (let i = 0; i < afterAtMerge.length; i++) {
    if (lastExact.get(afterAtMerge[i]) === i) out.push(afterAtMerge[i]);
  }
  return out.join('');
}

function buildExclusiveClassOwners(srcRoot) {
  const { readdirSync, readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const walk = (dir) => {
    const out = [];
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name !== 'styles') out.push(...walk(full));
      } else if (ent.name.endsWith('.ts') || ent.name.endsWith('.js')) {
        out.push(full);
      }
    }
    return out;
  };
  const knownClasses = new Set();
  const classToFiles = new Map();
  const edges = new Map();
  const dynamicPrefixes = new Set();
  const fileMutated = new Map();
  const wildcards = new Set(['ciyu-ui', 'ciyu-surface', 'ciyu-reduced-transparency', 'ciyu-reduced-motion', 'ciyu-refraction-enabled']);
  const linkPair = (a, b) => {
    if (a === b) return;
    if (!edges.has(a)) edges.set(a, new Set());
    if (!edges.has(b)) edges.set(b, new Set());
    edges.get(a).add(b);
    edges.get(b).add(a);
  };

  for (const fp of walk(srcRoot)) {
    const txt = readFileSync(fp, 'utf8');
    for (const m of txt.matchAll(/ciyu-[a-z0-9_-]+/g)) {
      const cls = m[0];
      knownClasses.add(cls);
      if (!classToFiles.has(cls)) classToFiles.set(cls, new Set());
      classToFiles.get(cls).add(fp);
    }
    for (const m of txt.matchAll(/(ciyu-[a-z0-9_-]+)\$\{/g)) dynamicPrefixes.add(m[1]);
    // Any class added/toggled imperatively is conservatively marked mutated in that file
    for (const m of txt.matchAll(/(?:classList\.(?:add|toggle)|addClass)\([^)]*?(ciyu-[a-z0-9_-]+)/g)) {
      const cls = m[1];
      if (!fileMutated.has(cls)) fileMutated.set(cls, new Set());
      fileMutated.get(cls).add(fp);
    }
    // Any two classes appearing in the same string literal, template literal, or same source line are conservatively linked!
    for (const line of txt.split('\n')) {
      const found = [...new Set([...line.matchAll(/ciyu-[a-z0-9_-]+/g)].map(m => m[0]))];
      if (found.length < 2) continue;
      for (let i = 0; i < found.length; i++) {
        for (let j = i + 1; j < found.length; j++) {
          linkPair(found[i], found[j]);
        }
      }
    }
    // Also link classes inside multi-line template literals or ternary expressions assigned to el()/className
    for (const m of txt.matchAll(/`[^`]*ciyu-[^`]*`/g)) {
      const found = [...new Set([...m[0].matchAll(/ciyu-[a-z0-9_-]+/g)].map(x => x[0]))];
      for (let i = 0; i < found.length; i++) {
        for (let j = i + 1; j < found.length; j++) {
          linkPair(found[i], found[j]);
        }
      }
    }
  }
  const dynArr = [...dynamicPrefixes];
  for (const cls of knownClasses) {
    if (dynArr.some(p => cls.startsWith(p))) wildcards.add(cls);
  }
  return { knownClasses, classToFiles, edges, wildcards, fileMutated };
}

// 阶段 A4：确定性白名单构建期短别名表（源码保留完整可读 --ciyu-*，公开 --ciyu-* 契约与测试断言变量完全保留不改写）
const TOKEN_SHORT_ALIAS_WHITELIST = [
  ['--ciyu-text-xs', '--cy0'],
  ['--ciyu-accent', '--cy1'],
  ['--ciyu-text-secondary', '--cy2'],
  ['--ciyu-text-primary', '--cy3'],
  ['--ciyu-radius-pill', '--cy4'],
  ['--ciyu-border-subtle', '--cy5'],
  ['--ciyu-reading-bg-solid', '--cy6'],
  ['--ciyu-radius-sm', '--cy7'],
  ['--ciyu-accent-text', '--cy8'],
  ['--ciyu-accent-soft', '--cy9'],
  ['--ciyu-radius-xs', '--cya'],
  ['--ciyu-text-sm', '--cyb'],
  ['--ciyu-radius-md', '--cyc'],
  ['--ciyu-reading-subtle', '--cyd'],
  ['--ciyu-accent-border', '--cye'],
  ['--ciyu-success', '--cyf'],
  ['--ciyu-dur-fast', '--cyg'],
  ['--ciyu-border-outer', '--cyh'],
  ['--ciyu-ease-spring', '--cyi'],
  ['--ciyu-font-mono', '--cyj'],
  ['--ciyu-danger', '--cyk'],
  ['--ciyu-pure-white', '--cyl'],
  ['--ciyu-warning', '--cym'],
  ['--ciyu-reading-bg', '--cyn'],
  ['--ciyu-text', '--cyo'],
  ['--ciyu-danger-soft', '--cyp'],
  ['--ciyu-text-md', '--cyq'],
  ['--ciyu-accent-soft-strong', '--cyr'],
  ['--ciyu-speaker-male', '--cys'],
  ['--ciyu-canvas-bg', '--cyt'],
  ['--ciyu-success-soft', '--cyu'],
  ['--ciyu-text-lg', '--cyv'],
  ['--ciyu-speaker-female', '--cyw'],
  ['--ciyu-specular-top', '--cyx'],
  ['--ciyu-accent-hover', '--cyy'],
  ['--ciyu-star-gold', '--cyz'],
  ['--ciyu-ease-snappy', '--cyA'],
  ['--ciyu-warning-vivid', '--cyB'],
  ['--ciyu-warning-soft', '--cyC'],
  ['--ciyu-font-reading', '--cyD'],
  ['--ciyu-ease-out-expo', '--cyE'],
  ['--ciyu-sleep-indigo', '--cyF'],
  ['--ciyu-glass-thumb-bg', '--cyG'],
  ['--ciyu-on-accent', '--cyH'],
  ['--ciyu-ease-standard', '--cyI'],
  ['--ciyu-glass-pill-bg', '--cyJ'],
  ['--ciyu-border-glass', '--cyK'],
  ['--ciyu-text-xl', '--cyL'],
  ['--ciyu-glass-saturate', '--cyM'],
  ['--ciyu-font-sans', '--cyN'],
  ['--ciyu-danger-vivid', '--cyO'],
  ['--ciyu-dark-canvas', '--cyP'],
  ['--ciyu-glass-pill-hover', '--cyQ'],
  ['--ciyu-glass-blur-heavy', '--cyR'],
  ['--ciyu-text-meta', '--cyS'],
  ['--ciyu-text-tertiary', '--cyT'],
];

const SHORT_ROOT_SCOPE_EXCLUDE_RE = /ciyu-(?:headword|result-reading|review-pill|sprint-pill|study-lock-btn|selection-button|seg-label)/;

function rewriteRuleTree(css, onRule) {
  const rules = parseTopLevelRules(css);
  const out = [];
  for (const raw of rules) {
    const r = raw.trim();
    if (!r) continue;
    const brace = r.indexOf('{');
    if (brace <= 0 || !r.endsWith('}')) {
      out.push(r);
      continue;
    }
    const prelude = r.slice(0, brace).trim();
    const inner = r.slice(brace + 1, -1).trim();
    if (prelude.startsWith('@')) {
      if (/^@(?:media|container|supports|layer)\b/i.test(prelude)) {
        out.push(`${prelude}{${rewriteRuleTree(inner, onRule)}}`);
      } else {
        out.push(r);
      }
    } else {
      out.push(onRule(prelude, inner));
    }
  }
  return out.join('');
}

function applyTokenShortAliases(css) {
  // 统计无 fallback 的普通 var(--ciyu-*) 值引用次数（只用普通引用决定别名是否值得引入）
  const refCounts = new Map();
  const countBody = (body) => {
    for (const d of splitDeclarations(body)) {
      const colon = d.indexOf(':');
      if (colon <= 0) continue;
      const val = d.slice(colon + 1);
      for (const m of val.matchAll(/var\((--ciyu-[a-z0-9-]+)\)/g)) {
        refCounts.set(m[1], (refCounts.get(m[1]) || 0) + 1);
      }
    }
  };
  rewriteRuleTree(css, (sel, body) => { countBody(body); return `${sel}{${body}}`; });

  const activeMap = new Map();
  const bridgeDecls = [];
  for (const [longName, shortName] of TOKEN_SHORT_ALIAS_WHITELIST) {
    const cnt = refCounts.get(longName) || 0;
    if (cnt === 0) continue;
    const decl = `${shortName}:var(${longName})`;
    const netSaving = cnt * (longName.length - shortName.length) - (decl.length + 1);
    if (netSaving <= 12) continue;
    activeMap.set(longName, shortName);
    bridgeDecls.push(decl);
  }
  if (activeMap.size === 0) return css;

  const rewritten = rewriteRuleTree(css, (sel, body) => {
    const keepLegacyText = SHORT_ROOT_SCOPE_EXCLUDE_RE.test(sel);
    const decls = splitDeclarations(body).map(d => {
      const colon = d.indexOf(':');
      if (colon <= 0) return d;
      const prop = d.slice(0, colon);
      const value = d.slice(colon + 1);
      // Reuse an already active alias inside var(name, fallback), keeping the
      // fallback itself and its token boundaries. Leave strings and URLs alone.
      if (/['"\\]|url\(/i.test(value)) return d;
      const val = value.replace(/var\((--ciyu-[a-z0-9-]+)(?=[),])/g, (full, name) => {
        if (keepLegacyText && (name === '--ciyu-text-tertiary' || name === '--ciyu-text-meta')) return full;
        const alias = activeMap.get(name);
        return alias ? 'var(' + alias : full;
      });
      return `${prop}:${val}`;
    });
    return `${sel}{${decls.join(';')}}`;
  });

  // 零特异性通用作用域桥：任何元素、局部子树覆盖或动态 Portal/Popout 均实时重算别名值（CSS-13 / CSS-14）
  const bridgeRule = `:where(.ciyu-ui,.ciyu-ui *,.ciyu-ui ::before,.ciyu-ui ::after){${bridgeDecls.join(';')}}`;
  return bridgeRule + rewritten;
}

function applyShortRootScope(css) {
  return rewriteRuleTree(css, (sel, body) => {
    const items = splitSelectorList(sel).map(it => {
      if (SHORT_ROOT_SCOPE_EXCLUDE_RE.test(it)) return it;
      // Dark-mode pairs use the same dual-class roots. Match class tokens only.
      if (it.startsWith(':is(.theme-dark .ciyu-ui') && !/['"\\]/.test(it)) {
        return it.replace(/\.ciyu-ui(?=[.\[ ,)])/g, '.cyu');
      }
      if (/^\.ciyu-ui (?=\.ciyu-|:is\(\.ciyu-)/.test(it)) {
        return `.cyu ${it.slice('.ciyu-ui '.length)}`;
      }
      if (/^\.ciyu-ui\.ciyu-ui (?=\.ciyu-|:is\(\.ciyu-)/.test(it)) {
        return `.cyu.cyu ${it.slice('.ciyu-ui.ciyu-ui '.length)}`;
      }
      return it;
    });
    return `${items.join(',')}{${body}}`;
  });
}


// Final, order-preserving pass. Only used on the project build after the
// dual-root rewrite and the token bridge. Do not hoist selectors across rules.
function compactStudyCss(css) {
  const bridge = ':where(.ciyu-ui,.ciyu-ui *,.ciyu-ui ::before,.ciyu-ui ::after){';
  if (!css.startsWith(bridge) || css.includes('--cz')) return css;
  const at = css.indexOf('}');
  const tokens = css.slice(0,at);
  const input = css.slice(at+1);
  const counts = new Map();
  const values = /color-mix\(in srgb,var\(--cy\w\) [\d.]+%,#0000\)|var\(--cy\w,var\(--cy\w\)\)|^(?:\.5|1)px solid var\(--cy\w\)$/g;
  const colors = /^(?:color|fill|stroke|background(?:-.+)?|border(?:-.+)?|outline(?:-.+)?|(?:-webkit-)?mask(?:-.+)?|box-shadow|text-shadow|text-decoration-color|-webkit-tap-highlight-color)$/;
  const compactSelector = selector => {
    if (/['"\\]/.test(selector) || SHORT_ROOT_SCOPE_EXCLUDE_RE.test(selector)) return selector;
    // Keep standalone roots and global token definitions on the public class.
    if (!selector.startsWith(':where(') && !/\.mod-(?:windows|linux)/.test(selector) &&
        !/\.ciyu-ui (?:[a-z]|:focus|:is\(button)/.test(selector) && selector !== '.ciyu-ui') {
      selector = selector.replace(/\.ciyu-ui(?![\w-])/g,'.cyu');
    }
    // The universal selector contributes zero specificity. Both alternatives
    // still require the same element to be the plugin root.
    return selector
      .replace(/:is\(\.theme-dark (\.cyu(?:\.cyu)?),\1\[data-theme=dark\]\)/g,'$1:is(.theme-dark *,[data-theme=dark])')
      .replace(/:is\((\.cyu(?:\.cyu)?)\.ciyu-reduced-(motion|transparency),\1\[data-reduced-\2=true\]\)/g,'$1:is(.ciyu-reduced-$2,[data-reduced-$2=true])');
  };
  const aliases = new Map();
  function rewrite(source, collect) {
    return rewriteRuleTree(source,(selector, body)=>{
      const sel = collect ? compactSelector(selector) : selector;
      const local = splitSelectorList(sel).every(branch =>
        /^(?:\.cyu|\.ciyu-ui)(?![\w-])/.test(branch));
      const declarations = splitDeclarations(body).map(d=>{
        const i = d.indexOf(':');
        if (i < 1 || d.startsWith('--')) return d;
        const k = d.slice(0,i);
        let v = d.slice(i+1);
        if (/['"\\]|url\(/i.test(v)) return d;
        if (collect) {
          if (colors.test(k) && !SHORT_ROOT_SCOPE_EXCLUDE_RE.test(sel)) v = v.replace(/(^|[ ,(])transparent(?=$|[ ,)])/g,'$1#0000');
          // The initial transition timing function is ease. Keep explicit
          // curves and timing words in keyframes and custom properties.
          if (k === 'transition') v = v.replace(/(\d(?:ms|s)) ease(?=,|$)/g,'$1');
          v = v.replace(/, /g,',');
        }
        if (local) v = v.replace(values,expr=>{
          if (collect) counts.set(expr,(counts.get(expr)||0)+1);
          const name = aliases.get(expr);
          return name ? 'var('+name+')' : expr;
        });
        return k+':'+v;
      });
      return sel+'{'+declarations.join(';')+'}';
    });
  }
  const normalized = rewrite(input,true);
  // Bound custom property count. Recompute at the same zero-specificity
  // bridge as the tokens, including local overrides, portals and pseudo-elements.
  const letters = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const score = ([v,n]) => (v.length-10)*n-v.length-7;
  for (const pair of [...counts].sort((a,b)=>score(b)-score(a))) {
    if (score(pair)<28 || aliases.size>=40) break;
    aliases.set(pair[0],'--cz'+letters[aliases.size]);
  }
  const definitions = [...aliases].map(([v,name])=>';'+name+':'+v).join('');
  return tokens+definitions+'}'+rewrite(normalized,false);
}


function optimizeMinifiedCss(css, options = {}) {
  const coProof = options && options.exclusiveClassOwners && options.exclusiveClassOwners.knownClasses instanceof Set
    ? options.exclusiveClassOwners
    : null;
  let result = optimizeRuleList(css, true, coProof);
  if (options && options.enableTokenAliases) {
    result = applyTokenShortAliases(result);
  }
  if (options && options.enableShortRootScope) {
    result = applyShortRootScope(result);
    if (options.compactValues) result = compactStudyCss(result);
  }
  // Last pass only. Do not alter declaration values, rule order or at-rule conditions.
  if (options.compactSelector) {
    if (/\.cy_[a-z0-9]{2}\b/.test(result)) throw Error('Reserved CSS anchor collision');
    const compact = rewriteRuleTree(result, (sel,body) => `${options.compactSelector(sel)}{${body}}`);
    if (typeof options.expandSelectors !== 'function' || options.expandSelectors(compact) !== result) {
      throw Error('CSS selector round trip changed the stylesheet');
    }
    result = compact;
  }
  return result;
}

module.exports = {
  optimizeMinifiedCss,
  compactStudyCss,
  buildExclusiveClassOwners,
  calcSelectorSpecificity,
  selectorsCanTie,
  applyTokenShortAliases,
  applyShortRootScope,
};
