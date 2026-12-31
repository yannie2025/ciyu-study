'use strict';

// Static style anchors, in append-only order. Keep the public class on the DOM
// for Obsidian snippets, extensions, queries, and the uncompiled preview.
// Do not add state classes, generated names, or classes assigned outside el().
const ts = require('typescript');
const { readFileSync } = require('node:fs');
const names = `
  apple-settings-detail apple-settings-nav liquid-lens archive-block-actions apple-nav-lens
  sidebar-body recent-chip-wrap apple-circle-btn review-celebrate archive-word-block
  sidebar-header apple-autowide-pill apple-row-pill opacity-slider quick-chip
  apple-split-picker transport-step-btn scrubber-thumb modal-dialog reverse-item-actions
  question-card sent-loop-btn apple-split-pill quick-chip-del transcript-sticky-head
  source-meta-bar skeleton-line brand-tools modal-backdrop apple-disclosure-summary
  question-stem-zh reading-lock-btn paper-audio-step paper-audio-play editor-fold-summary
  archive-insight-trigger full-exam-hud vocab-meta apple-narrow-pills stat-num
  transcript-mode-header og-dock-secondary audio-status-hint archive-blocks heatmap-swatch
  review-milestone-pill stat-box apple-theme-grid apple-theme-card reverse-back-btn
  listen-col-questions sent-play-btn rating-dist-seg glass-quick-toggle suggest-item
  reverse-action-btn vocab-list rate-label translate-chip exam-subnav-track
  reverse-item-main og-pill-btn spell-slots rm-wbar-num rm-meta-row
  time-jump-btn listen-play-disc seg-refract-clip review-quick-btn sent-eq
  wotd-card listen-col-transcript review-stats apple-settings-shell exam-subnav-btn
  audio-help-card continue-primary-btn dym-hero-btn option-key apple-paper-row
  suggest-viewall-btn settings-adv-toggle full-exam-live-pill progress-label disclosure-btn
  rate-dot eq-bars shortcuts-card scrubber-track option-zh
  notes-manager-card touch-resizer-pill apple-row-icon-btn bilingual-row progress-fill
  touch-resizer etym-text-btn og-dock-count scrubber-tick forecast-bar-fill
  apple-subbar-meta og-inspector-word directions-toggle state-icon og-act-btn
  collocation-item og-inspector-cue target-file-link time-row apple-disclosure-chevron
  sonner-close seg-refract-item forecast-col modal-header reverse-more-btn
  etym-cognate-row og-close-btn og-inspector og-inspector-tag jump-btn
  bc-word-text paper-audio-jump bc-workbench section-sub-time toolbar-actions
  og-dock-primary today-hub score-calc-hero transcript-card apple-wide-pill
  paper-audio-bar og-fs-title continue-secondary-btn progress-track archive-block-meaning
  sonner-toaster confusable-row seg-refract-free-item apple-menu-sep reverse-ai-btn
  reverse-filter-scroll breakdown-trigger-btn exam-bank-notice-text bank-inline-retry-btn apple-status-dot-pill
  scaffold-timer count-pill apple-listening-hero examiner-upgrade-row
  vocab-item vocab-list--compact batch-check note-link phonetic-row
  vocab-meaning vocab-filter-right next-review-tag vocab-batch-bar vocab-cn-list
  cn-inline-pill--cn cn-inline-pill--un cn-mini-tag--cn cn-mini-tag--un
  confirm-bar mini-btn--danger apple-segmented apple-subbar-left
  state-card state-icon--success glass-refract apple-text-action
  quick-picks vocab-top vocab-seg vocab-sort-trigger vocab-filter-bar
  vocab-batch-host vocab-batch-left vocab-batch-actions vocab-batch-count vocab-load-more
`.trim().split(/\s+/);
const anchors = new Map(names.map((s,i) => ['ciyu-' + s, 'cy_' + i.toString(36).padStart(2,'0')]));
if (names.length > 36 ** 2) throw Error('Style anchor space exhausted');
if (anchors.size !== names.length) throw Error('Duplicate style anchor');
const token = /(?<![\w-])ciyu-[\w-]+/g;

function patchClasses(path, text, seen) {
  if (/\bcy_[\da-z]{2}\b/.test(text)) throw Error('Reserved style anchor in ' + path);
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const edits = [];
  function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      const found = [...node.text.matchAll(token)].filter(m => anchors.has(m[0]));
      if (!found.length) return;
      let arg = node;
      while (ts.isConditionalExpression(arg.parent) && arg.parent.condition !== arg) arg = arg.parent;
      const call = arg.parent;
      if (ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'el'
          && call.arguments[1] === arg && ts.isStringLiteralLike(node) && /^[\w -]+$/.test(node.text)) {
        const extra = found.map(([name]) => {
          seen.add(name);
          return anchors.get(name);
        });
        edits.push([node.end - 1, ' ' + extra.join(' ')]);
      } else {
        for (const m of found) {
          // Class selectors in queries are always kept verbatim.
          if (node.text[m.index - 1] === '.') continue;
          throw Error('Unverified use of ' + m[0] + ' in ' + path + '. Keep this class uncompressed.');
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  for (const [end, suffix] of edits.reverse()) text = text.slice(0,end) + suffix + text.slice(end);
  return text;
}

const longNames = new Map([...anchors].map(([key,short]) => [short,key]));

function expandSelectors(css) {
  return css.replace(/\.cy_[a-z0-9]{2}\b/g, token => {
    const original = longNames.get(token.slice(1));
    if (!original) throw Error('Unknown CSS anchor ' + token);
    return '.' + original;
  });
}

function styleAnchors() {
  const seen = new Set();
  return {
    plugin: {
      name: 'ciyu-style-anchors',
      setup(build) {
        build.onLoad({ filter: /[\\/]src[\\/]ciyu-ui[\\/].*\.ts$/ }, ({path}) => ({
          contents: patchClasses(path,readFileSync(path,'utf8'),seen),
          loader: 'ts',
        }));
      },
    },
    selectors(runtime) {
      if (/\bcy_[\da-z]{2}\b/.test(runtime)) throw Error('Reserved JS anchor collision');
      for (const [key] of anchors) {
        if (!seen.has(key)) throw Error('Missing el() for ' + key);
      }
      // Vanilla JS controllers may query, but may not create, these classes.
      for (const m of runtime.matchAll(token)) {
        if (anchors.has(m[0]) && runtime[m.index-1] !== '.') throw Error('Runtime use of ' + m[0]);
      }
      return selector => {
        if (/['"\\]/.test(selector)) return selector;
        return selector.replace(/\.ciyu-[\w-]+/g, cls => {
          const short = anchors.get(cls.slice(1));
          return short ? '.' + short : cls;
        });
      };
    },
  };
}

module.exports = { styleAnchors, patchClasses, anchors, expandSelectors };
