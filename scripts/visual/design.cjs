'use strict';

// Runs in the renderer. Compare stable computed styles with the pre-compression
// build, independently of the short-vs-expanded selector screenshot comparison.
function design(tab) {
  const root = tab === 'listening' ? work : side;
  const names = {
    lookup: ['headword','phonetic','hero-encounter-quote','head-archive-btn'],
    vocabulary: ['vocab-word','vocab-meaning','vocab-meta','vocab-item'],
    review: ['cloze-sentence','review-reveal-btn','flashcard','review-mode-seg'],
    listening: ['segment-en','question-stem','audio-bar','play-btn'],
  };
  return Object.fromEntries(names[tab].map(name => {
    const el = Array.from(root.querySelectorAll('.ciyu-'+name)).find(node=>node.getClientRects().length);
    if (!el) throw Error('Missing design sample '+tab+' '+name);
    const s = getComputedStyle(el);
    return [name,[s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing,s.color,s.backgroundColor,s.padding,s.borderRadius]];
  }));
}
module.exports = { design };
