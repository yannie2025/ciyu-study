#!/usr/bin/env node
/**
 * Generate compact offline CET-4 / CET-6 / KY core thesaurus (`dictionaries/wordnet-core.json`)
 * purely from bundled MIT ECDICT packs + curated core CET-4/6/KY antonym/synonym seeds +
 * morphological negation pairs + IDF-weighted same-POS Chinese gloss similarity.
 *
 * Output schema (compact for gzip):
 * {
 *   "<word>": [
 *     ["syn1", "syn2", ...], // up to 6 high-precision synonyms
 *     ["ant1", "ant2", ...]  // up to 4 high-precision antonyms
 *   ]
 * }
 *
 * Runtime enriches each word's phonetic/gloss directly from local ECDICT packs so zero text is duplicated.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

const project = path.join(__dirname, '..');
const dictDir = path.join(project, 'dictionaries');
const outPath = path.join(dictDir, 'wordnet-core.json');

// High-frequency CET-4 / CET-6 / KY core antonym pairs (symmetric)
const CURATED_ANTONYM_PAIRS = [
  ['curious', 'indifferent'], ['curious', 'apathetic'], ['inquisitive', 'indifferent'],
  ['curiosity', 'indifference'], ['curiosity', 'apathy'], ['eager', 'reluctant'],
  ['enthusiastic', 'apathetic'], ['enthusiastic', 'indifferent'], ['interested', 'indifferent'],
  ['important', 'trivial'], ['significant', 'trivial'], ['significant', 'negligible'],
  ['vital', 'trivial'], ['crucial', 'trivial'], ['essential', 'redundant'],
  ['essential', 'superfluous'], ['major', 'minor'], ['primary', 'secondary'],
  ['abundant', 'scarce'], ['plentiful', 'scarce'], ['ample', 'scanty'],
  ['sufficient', 'insufficient'], ['sufficient', 'deficient'], ['adequate', 'inadequate'],
  ['excessive', 'insufficient'], ['surplus', 'deficit'], ['rich', 'poor'],
  ['wealthy', 'impoverished'], ['prosperous', 'impoverished'], ['affluent', 'impoverished'],
  ['increase', 'decrease'], ['rise', 'fall'], ['grow', 'shrink'], ['expand', 'shrink'],
  ['expand', 'contract'], ['enlarge', 'reduce'], ['boost', 'reduce'], ['escalate', 'decline'],
  ['accelerate', 'decelerate'], ['strengthen', 'weaken'], ['reinforce', 'undermine'],
  ['enhance', 'diminish'], ['amplify', 'diminish'], ['accumulate', 'disperse'],
  ['promote', 'hinder'], ['facilitate', 'impede'], ['encourage', 'discourage'],
  ['stimulate', 'suppress'], ['foster', 'inhibit'], ['alleviate', 'aggravate'],
  ['mitigate', 'aggravate'], ['relieve', 'worsen'], ['ease', 'intensify'],
  ['soothe', 'irritate'], ['flourish', 'decline'], ['thrive', 'wither'],
  ['prosper', 'decline'], ['bloom', 'wither'], ['revive', 'perish'],
  ['emerge', 'vanish'], ['appear', 'disappear'], ['arise', 'subside'],
  ['optimistic', 'pessimistic'], ['positive', 'negative'], ['confident', 'doubtful'],
  ['hopeful', 'hopeless'], ['cheerful', 'gloomy'], ['pleasant', 'unpleasant'],
  ['happy', 'sad'], ['joy', 'sorrow'], ['delight', 'disgust'],
  ['accept', 'reject'], ['approve', 'oppose'], ['agree', 'disagree'],
  ['consent', 'refuse'], ['permit', 'forbid'], ['allow', 'prohibit'],
  ['admit', 'deny'], ['confirm', 'deny'], ['verify', 'refute'],
  ['support', 'oppose'], ['defend', 'attack'], ['praise', 'criticize'],
  ['compliment', 'criticize'], ['commend', 'condemn'], ['reward', 'punish'],
  ['succeed', 'fail'], ['success', 'failure'], ['victory', 'defeat'],
  ['win', 'lose'], ['achieve', 'fail'], ['gain', 'lose'], ['profit', 'loss'],
  ['benefit', 'harm'], ['beneficial', 'harmful'], ['advantage', 'disadvantage'],
  ['merit', 'flaw'], ['strength', 'weakness'], ['asset', 'liability'],
  ['create', 'destroy'], ['construct', 'demolish'], ['build', 'destroy'],
  ['preserve', 'destroy'], ['protect', 'endanger'], ['maintain', 'abandon'],
  ['sustain', 'abandon'], ['retain', 'discard'], ['keep', 'discard'],
  ['include', 'exclude'], ['combine', 'separate'], ['unite', 'divide'],
  ['merge', 'split'], ['converge', 'diverge'], ['gather', 'scatter'],
  ['connect', 'disconnect'], ['attach', 'detach'], ['bind', 'loosen'],
  ['reveal', 'conceal'], ['expose', 'hide'], ['disclose', 'conceal'],
  ['display', 'hide'], ['manifest', 'conceal'], ['open', 'close'],
  ['attract', 'repel'], ['appeal', 'repel'], ['fascinate', 'bore'],
  ['advance', 'retreat'], ['proceed', 'halt'], ['continue', 'cease'],
  ['resume', 'suspend'], ['persist', 'abandon'], ['insist', 'yield'],
  ['resist', 'yield'], ['comply', 'defy'], ['obey', 'disobey'],
  ['big', 'small'], ['large', 'small'], ['huge', 'tiny'], ['enormous', 'tiny'],
  ['immense', 'tiny'], ['vast', 'tiny'], ['giant', 'minute'], ['broad', 'narrow'],
  ['wide', 'narrow'], ['deep', 'shallow'], ['thick', 'thin'], ['heavy', 'light'],
  ['tall', 'short'], ['long', 'short'], ['high', 'low'], ['maximum', 'minimum'],
  ['fast', 'slow'], ['rapid', 'slow'], ['swift', 'slow'], ['brisk', 'sluggish'],
  ['prompt', 'sluggish'], ['abrupt', 'gradual'], ['sudden', 'gradual'],
  ['immediate', 'delayed'], ['early', 'late'], ['ancient', 'modern'],
  ['primitive', 'advanced'], ['obsolete', 'modern'], ['outdated', 'novel'],
  ['old', 'new'], ['novel', 'conventional'], ['innovative', 'conventional'],
  ['temporary', 'permanent'], ['transient', 'permanent'], ['transient', 'enduring'],
  ['brief', 'lengthy'], ['fleeting', 'lasting'], ['chronic', 'acute'],
  ['constant', 'variable'], ['frequent', 'rare'], ['prevalent', 'rare'],
  ['common', 'rare'], ['common', 'unique'], ['ordinary', 'extraordinary'],
  ['typical', 'unusual'], ['normal', 'abnormal'], ['regular', 'irregular'],
  ['stable', 'unstable'], ['stable', 'volatile'], ['steady', 'erratic'],
  ['static', 'dynamic'], ['stationary', 'mobile'], ['stagnant', 'dynamic'],
  ['permanent', 'temporary'], ['perpetual', 'temporary'], ['eternal', 'temporary'],
  ['abstract', 'concrete'], ['theoretical', 'practical'], ['idealistic', 'pragmatic'],
  ['objective', 'subjective'], ['impartial', 'biased'], ['neutral', 'biased'],
  ['fair', 'unfair'], ['just', 'unjust'], ['rational', 'irrational'],
  ['logical', 'illogical'], ['reasonable', 'unreasonable'], ['sensible', 'absurd'],
  ['plausible', 'absurd'], ['valid', 'invalid'], ['sound', 'flawed'],
  ['explicit', 'implicit'], ['explicit', 'vague'], ['clear', 'vague'],
  ['clear', 'ambiguous'], ['clear', 'obscure'], ['precise', 'vague'],
  ['precise', 'approximate'], ['accurate', 'inaccurate'], ['exact', 'approximate'],
  ['distinct', 'vague'], ['distinct', 'obscure'], ['obvious', 'subtle'],
  ['apparent', 'obscure'], ['transparent', 'opaque'], ['visible', 'invisible'],
  ['tangible', 'intangible'], ['vivid', 'dull'], ['bright', 'dim'],
  ['rigid', 'flexible'], ['stiff', 'flexible'], ['strict', 'lenient'],
  ['stern', 'lenient'], ['harsh', 'mild'], ['severe', 'mild'],
  ['intense', 'mild'], ['fierce', 'gentle'], ['rough', 'smooth'],
  ['tough', 'tender'], ['hard', 'soft'], ['firm', 'loose'],
  ['fragile', 'durable'], ['fragile', 'sturdy'], ['fragile', 'resilient'],
  ['vulnerable', 'resilient'], ['vulnerable', 'secure'], ['frail', 'robust'],
  ['weak', 'strong'], ['feeble', 'vigorous'], ['delicate', 'sturdy'],
  ['solid', 'hollow'], ['dense', 'sparse'], ['crowded', 'sparse'],
  ['spacious', 'cramped'], ['compact', 'bulky'], ['tight', 'loose'],
  ['voluntary', 'compulsory'], ['voluntary', 'mandatory'], ['optional', 'mandatory'],
  ['optional', 'compulsory'], ['free', 'restricted'], ['independent', 'dependent'],
  ['autonomous', 'dependent'], ['dominant', 'subordinate'], ['superior', 'inferior'],
  ['senior', 'junior'], ['public', 'private'], ['domestic', 'foreign'],
  ['internal', 'external'], ['intrinsic', 'extrinsic'], ['local', 'global'],
  ['rural', 'urban'], ['native', 'foreign'], ['individual', 'collective'],
  ['mutual', 'unilateral'], ['general', 'specific'], ['universal', 'local'],
  ['partial', 'complete'], ['whole', 'partial'], ['entire', 'partial'],
  ['finite', 'infinite'], ['limited', 'unlimited'], ['simple', 'complex'],
  ['simple', 'complicated'], ['simple', 'sophisticated'], ['simplify', 'complicate'],
  ['easy', 'difficult'], ['effortless', 'strenuous'], ['feasible', 'impractical'],
  ['viable', 'unfeasible'], ['convenient', 'inconvenient'], ['efficient', 'inefficient'],
  ['effective', 'ineffective'], ['productive', 'unproductive'], ['useful', 'useless'],
  ['valuable', 'worthless'], ['precious', 'worthless'], ['lucrative', 'unprofitable'],
  ['genuine', 'fake'], ['authentic', 'fake'], ['real', 'virtual'],
  ['actual', 'virtual'], ['natural', 'artificial'], ['natural', 'synthetic'],
  ['original', 'imitative'], ['sincere', 'hypocritical'], ['honest', 'dishonest'],
  ['frank', 'devious'], ['straightforward', 'devious'], ['loyal', 'treacherous'],
  ['faithful', 'unfaithful'], ['reliable', 'unreliable'], ['innocent', 'guilty'],
  ['moral', 'immoral'], ['ethical', 'unethical'], ['legal', 'illegal'],
  ['legitimate', 'illegal'], ['virtuous', 'vicious'], ['benevolent', 'malicious'],
  ['generous', 'stingy'], ['generous', 'selfish'], ['altruistic', 'selfish'],
  ['humble', 'arrogant'], ['modest', 'arrogant'], ['polite', 'rude'],
  ['courteous', 'rude'], ['friendly', 'hostile'], ['amiable', 'hostile'],
  ['cordial', 'hostile'], ['kind', 'cruel'], ['gentle', 'cruel'],
  ['merciful', 'cruel'], ['tolerant', 'intolerant'], ['patient', 'impatient'],
  ['calm', 'anxious'], ['calm', 'agitated'], ['tranquil', 'turbulent'],
  ['peaceful', 'violent'], ['serene', 'turbulent'], ['orderly', 'chaotic'],
  ['tidy', 'messy'], ['clean', 'dirty'], ['pure', 'impure'],
  ['diligent', 'lazy'], ['industrious', 'lazy'], ['active', 'passive'],
  ['active', 'idle'], ['busy', 'idle'], ['energetic', 'weary'],
  ['vigorous', 'sluggish'], ['alert', 'drowsy'], ['awake', 'asleep'],
  ['cautious', 'reckless'], ['prudent', 'reckless'], ['careful', 'careless'],
  ['wary', 'careless'], ['thorough', 'superficial'], ['profound', 'superficial'],
  ['deep', 'superficial'], ['wise', 'foolish'], ['smart', 'stupid'],
  ['clever', 'foolish'], ['intelligent', 'ignorant'], ['shrewd', 'naive'],
  ['sophisticated', 'naive'], ['mature', 'immature'], ['experienced', 'naive'],
  ['veteran', 'novice'], ['expert', 'amateur'], ['professional', 'amateur'],
  ['bold', 'timid'], ['brave', 'cowardly'], ['courageous', 'timid'],
  ['confident', 'timid'], ['outspoken', 'reserved'], ['extroverted', 'introverted'],
  ['sociable', 'solitary'], ['frugal', 'extravagant'], ['thrifty', 'wasteful'],
  ['economical', 'wasteful'], ['moderate', 'extreme'], ['temperate', 'extreme'],
  ['fertile', 'barren'], ['fertile', 'sterile'], ['wholesome', 'unhealthy'],
  ['healthy', 'sick'], ['toxic', 'harmless'], ['safe', 'dangerous'],
  ['secure', 'precarious'], ['certain', 'uncertain'], ['definite', 'tentative'],
  ['inevitable', 'avoidable'], ['deliberate', 'accidental'], ['intentional', 'accidental'],
  ['conscious', 'unconscious'], ['aware', 'unaware'], ['formal', 'informal'],
  ['formal', 'casual'], ['solemn', 'frivolous'], ['serious', 'frivolous'],
  ['tedious', 'fascinating'], ['monotonous', 'varied'], ['boring', 'interesting'],
  ['famous', 'obscure'], ['renowned', 'notorious'], ['prominent', 'obscure'],
  ['remarkable', 'mediocre'], ['outstanding', 'mediocre'], ['excellent', 'mediocre'],
  ['initial', 'final'], ['preliminary', 'final'], ['preceding', 'subsequent'],
  ['former', 'latter'], ['prior', 'subsequent'], ['past', 'future'],
  ['cause', 'effect'], ['input', 'output'], ['import', 'export'],
  ['supply', 'demand'], ['borrow', 'lend'], ['buy', 'sell'],
  ['deposit', 'withdraw'], ['ascend', 'descend'], ['inhale', 'exhale'],
  ['inflate', 'deflate'], ['compress', 'expand'], ['freeze', 'melt'],
  ['wet', 'dry'], ['hot', 'cold'], ['warm', 'cool'], ['light', 'dark'],
  ['loud', 'quiet'], ['noisy', 'quiet'], ['sweet', 'bitter'], ['fresh', 'stale'],
  ['raw', 'cooked'], ['sharp', 'blunt'], ['straight', 'crooked'],
  ['vertical', 'horizontal'], ['parallel', 'perpendicular'], ['forward', 'backward'],
  ['upward', 'downward'], ['inward', 'outward'], ['east', 'west'], ['north', 'south'],
  ['left', 'right'], ['top', 'bottom'], ['front', 'back'], ['inside', 'outside'],
  ['empty', 'full'], ['vacant', 'occupied'], ['alive', 'dead'], ['birth', 'death'],
  ['begin', 'end'], ['start', 'finish'], ['arrive', 'depart'], ['enter', 'exit'],
  ['give', 'receive'], ['offer', 'refuse'], ['send', 'receive'], ['ask', 'answer'],
  ['remember', 'forget'], ['ignore', 'notice'], ['neglect', 'attend'],
  ['overlook', 'notice'], ['investigate', 'neglect'], ['examine', 'overlook'],
  ['responsible', 'irresponsible'], ['responsibility', 'irresponsibility'],
  ['reliable', 'unreliable'], ['flexible', 'inflexible'], ['compatible', 'incompatible'],
  ['consistent', 'inconsistent'], ['relevant', 'irrelevant'], ['appropriate', 'inappropriate'],
  ['eligible', 'ineligible'], ['capable', 'incapable'], ['sensitive', 'insensitive'],
  ['accurate', 'inaccurate'], ['visible', 'invisible'], ['tolerant', 'intolerant'],
  ['mature', 'immature'], ['patient', 'impatient'], ['possible', 'impossible'],
  ['probable', 'improbable'], ['perfect', 'imperfect'], ['polite', 'impolite'],
  ['practical', 'impractical'], ['proper', 'improper'], ['partial', 'impartial'],
  ['regular', 'irregular'], ['rational', 'irrational'], ['legal', 'illegal'],
  ['logical', 'illogical'], ['literate', 'illiterate'], ['legitimate', 'illegitimate'],
  ['comfortable', 'uncomfortable'], ['predictable', 'unpredictable'],
  ['acceptable', 'unacceptable'], ['available', 'unavailable'], ['willing', 'unwilling'],
  ['likely', 'unlikely'], ['necessary', 'unnecessary'], ['reasonable', 'unreasonable'],
  ['fortunate', 'unfortunate'], ['expected', 'unexpected'], ['precedented', 'unprecedented'],
  ['homogenous', 'heterogeneous'], ['homogeneous', 'heterogeneous'],
  ['unanimous', 'divided'], ['skeptical', 'credulous'], ['verbose', 'concise'],
  ['terse', 'verbose'], ['brief', 'verbose'], ['fluent', 'halting'],
  ['manual', 'automatic'], ['literal', 'figurative'], ['sacred', 'secular'],
  ['susceptible', 'immune'], ['susceptible', 'resistant'], ['compulsory', 'optional'],
  ['mandatory', 'optional'], ['favorable', 'adverse'], ['hostile', 'favorable'],
  ['indispensable', 'dispensable'], ['punctual', 'tardy'], ['radical', 'conservative'],
  ['random', 'systematic'], ['spontaneous', 'planned'], ['sporadic', 'continuous'],
  ['stubborn', 'compliant'], ['submissive', 'defiant'], ['subtle', 'blatant'],
  ['tacit', 'explicit'], ['tenacious', 'yielding'], ['upgrade', 'downgrade'],
  ['uphold', 'overturn'], ['zealous', 'apathetic'], ['zealous', 'indifferent'],
];

// Curated high-frequency CET-4/6/KY synonym clusters (anchors precision where ECDICT glosses differ in phrasing)
const CURATED_SYNONYM_CLUSTERS = [
  ['curious', 'inquisitive', 'eager', 'nosy'],
  ['curiosity', 'interest', 'wonder', 'inquisitiveness'],
  ['indifferent', 'apathetic', 'unconcerned', 'detached', 'aloof'],
  ['indifference', 'apathy', 'detachment'],
  ['important', 'significant', 'vital', 'crucial', 'essential', 'critical', 'pivotal'],
  ['responsibility', 'duty', 'obligation', 'liability', 'accountability'],
  ['responsible', 'accountable', 'liable', 'reliable', 'conscientious'],
  ['investigate', 'probe', 'examine', 'inquire', 'explore', 'inspect'],
  ['alleviate', 'mitigate', 'relieve', 'ease', 'lessen', 'soothe'],
  ['aggravate', 'worsen', 'exacerbate', 'intensify', 'deteriorate'],
  ['abundant', 'plentiful', 'ample', 'copious', 'rich', 'profuse'],
  ['scarce', 'rare', 'scanty', 'deficient', 'insufficient', 'sparse'],
  ['fragile', 'vulnerable', 'delicate', 'brittle', 'frail'],
  ['resilient', 'tough', 'durable', 'sturdy', 'robust', 'flexible'],
  ['promote', 'foster', 'facilitate', 'boost', 'advance', 'encourage'],
  ['hinder', 'impede', 'obstruct', 'hamper', 'inhibit', 'restrain'],
  ['persist', 'insist', 'persevere', 'endure', 'adhere'],
  ['influence', 'affect', 'impact', 'sway', 'shape'],
  ['obvious', 'apparent', 'evident', 'distinct', 'conspicuous', 'manifest'],
  ['vague', 'ambiguous', 'obscure', 'indistinct', 'hazy', 'blurred'],
  ['accurate', 'precise', 'exact', 'rigorous'],
  ['feasible', 'viable', 'practical', 'workable', 'achievable'],
  ['inevitable', 'unavoidable', 'inescapable', 'certain'],
  ['temporary', 'transient', 'brief', 'fleeting', 'short-lived', 'provisional'],
  ['permanent', 'lasting', 'enduring', 'perpetual', 'eternal', 'durable'],
  ['diligent', 'industrious', 'hardworking', 'conscientious', 'assiduous'],
  ['frugal', 'thrifty', 'economical', 'sparing'],
  ['extravagant', 'lavish', 'wasteful', 'luxurious'],
  ['humble', 'modest', 'unassuming', 'meek'],
  ['arrogant', 'haughty', 'conceited', 'boastful', 'proud'],
  ['optimistic', 'hopeful', 'positive', 'upbeat', 'sanguine'],
  ['pessimistic', 'gloomy', 'negative', 'cynical', 'bleak'],
  ['skeptical', 'doubtful', 'suspicious', 'dubious', 'cynical'],
  ['genuine', 'authentic', 'real', 'sincere', 'legitimate'],
  ['fake', 'counterfeit', 'bogus', 'artificial', 'forged'],
  ['cautious', 'prudent', 'wary', 'careful', 'vigilant'],
  ['reckless', 'rash', 'careless', 'impulsive', 'heedless'],
  ['stubborn', 'obstinate', 'rigid', 'inflexible', 'headstrong'],
  ['flexible', 'adaptable', 'versatile', 'elastic', 'pliable'],
  ['profound', 'deep', 'thorough', 'insightful', 'intense'],
  ['superficial', 'shallow', 'cursory', 'trivial'],
  ['remarkable', 'extraordinary', 'outstanding', 'notable', 'striking', 'prominent'],
  ['mediocre', 'ordinary', 'average', 'commonplace', 'unremarkable'],
  ['prevalent', 'widespread', 'common', 'ubiquitous', 'pervasive'],
  ['mandatory', 'compulsory', 'obligatory', 'required', 'binding'],
  ['voluntary', 'optional', 'willing', 'spontaneous'],
  ['concise', 'brief', 'terse', 'succinct', 'compact'],
  ['verbose', 'wordy', 'lengthy', 'tedious', 'redundant'],
  ['tedious', 'boring', 'monotonous', 'dull', 'tiresome'],
  ['fascinating', 'captivating', 'intriguing', 'absorbing', 'compelling'],
  ['hostile', 'antagonistic', 'adverse', 'unfriendly', 'aggressive'],
  ['friendly', 'amiable', 'cordial', 'affable', 'hospitable'],
  ['flourish', 'thrive', 'prosper', 'boom', 'blossom'],
  ['decline', 'deteriorate', 'dwindle', 'shrink', 'wither', 'slump'],
  ['reveal', 'disclose', 'expose', 'uncover', 'unveil', 'manifest'],
  ['conceal', 'hide', 'disguise', 'mask', 'obscure', 'veil'],
  ['achieve', 'accomplish', 'attain', 'fulfill', 'realize'],
  ['abandon', 'desert', 'forsake', 'discard', 'relinquish', 'quit'],
  ['adapt', 'adjust', 'accommodate', 'conform', 'modify'],
  ['evaluate', 'assess', 'appraise', 'estimate', 'judge'],
  ['illustrate', 'demonstrate', 'exemplify', 'clarify', 'depict'],
  ['emphasize', 'stress', 'highlight', 'underline', 'accentuate'],
  ['maintain', 'preserve', 'sustain', 'uphold', 'retain', 'conserve'],
  ['eliminate', 'eradicate', 'remove', 'abolish', 'wipe'],
  ['compensate', 'offset', 'reimburse', 'redress'],
  ['contradict', 'refute', 'oppose', 'deny', 'conflict'],
  ['cooperate', 'collaborate', 'coordinate', 'ally'],
  ['distinguish', 'differentiate', 'discern', 'discriminate'],
  ['dominate', 'prevail', 'govern', 'command', 'control'],
  ['generate', 'produce', 'yield', 'create', 'trigger', 'spark'],
  ['consume', 'exhaust', 'deplete', 'expend', 'absorb'],
  ['accumulate', 'amass', 'gather', 'collect', 'pile'],
  ['allocate', 'assign', 'distribute', 'allot', 'apportion'],
  ['anticipate', 'expect', 'foresee', 'predict', 'forecast'],
  ['attribute', 'ascribe', 'credit', 'assign'],
  ['confirm', 'verify', 'validate', 'substantiate', 'corroborate'],
  ['convince', 'persuade', 'assure', 'induce'],
  ['derive', 'originate', 'stem', 'arise', 'obtain'],
  ['detect', 'discover', 'spot', 'perceive', 'discern'],
  ['diminish', 'decrease', 'reduce', 'lessen', 'shrink', 'dwindle'],
  ['enhance', 'improve', 'boost', 'elevate', 'augment', 'strengthen'],
  ['exceed', 'surpass', 'outstrip', 'transcend', 'outperform'],
  ['exploit', 'utilize', 'harness', 'leverage', 'tap'],
  ['fluctuate', 'vary', 'oscillate', 'shift', 'swing'],
  ['implement', 'execute', 'enforce', 'carry', 'apply'],
  ['imply', 'suggest', 'hint', 'indicate', 'insinuate'],
  ['incorporate', 'integrate', 'include', 'embody', 'merge'],
  ['justify', 'defend', 'warrant', 'validate', 'rationalize'],
  ['modify', 'alter', 'revise', 'amend', 'adjust', 'transform'],
  ['neglect', 'ignore', 'overlook', 'disregard', 'omit'],
  ['obtain', 'acquire', 'gain', 'secure', 'attain', 'procure'],
  ['overcome', 'conquer', 'surmount', 'prevail', 'defeat'],
  ['perceive', 'sense', 'discern', 'recognize', 'observe'],
  ['prohibit', 'forbid', 'ban', 'bar', 'outlaw', 'restrict'],
  ['pursue', 'chase', 'seek', 'follow', 'strive'],
  ['regulate', 'control', 'govern', 'supervise', 'adjust'],
  ['resemble', 'mirror', 'match', 'parallel', 'echo'],
  ['resolve', 'settle', 'solve', 'tackle', 'address'],
  ['restore', 'revive', 'recover', 'renew', 'rehabilitate'],
  ['restrict', 'limit', 'confine', 'constrain', 'curb'],
  ['simulate', 'imitate', 'mimic', 'replicate', 'emulate'],
  ['speculate', 'guess', 'conjecture', 'hypothesize', 'surmise'],
  ['substitute', 'replace', 'swap', 'supersede'],
  ['suppress', 'restrain', 'curb', 'quell', 'repress', 'stifle'],
  ['sustain', 'maintain', 'support', 'uphold', 'endure'],
  ['tolerate', 'endure', 'bear', 'stand', 'put'],
  ['transform', 'convert', 'alter', 'reshape', 'revolutionize'],
  ['transmit', 'convey', 'transfer', 'deliver', 'broadcast'],
  ['trigger', 'spark', 'provoke', 'ignite', 'initiate', 'induce'],
  ['undermine', 'weaken', 'erode', 'sabotage', 'impair'],
  ['utilize', 'use', 'employ', 'exploit', 'apply', 'harness'],
  ['vulnerable', 'susceptible', 'exposed', 'fragile', 'defenseless'],
  ['compatible', 'consistent', 'harmonious', 'congruent'],
  ['controversial', 'debatable', 'disputable', 'contentious'],
  ['indispensable', 'essential', 'vital', 'necessary', 'irreplaceable'],
  ['unprecedented', 'unparalleled', 'unmatched', 'novel', 'extraordinary'],
  ['sustainable', 'viable', 'enduring', 'renewable', 'maintainable'],
];

const ZH_POS_RE = /^(?:(n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|art|num|int|pl)\.)\s+/iu;
const ZH_DOMAIN_RE = /^\[[^\]]+\]\s*/u;
const ZH_PAREN_RE = /（[^）]*）|\([^)]*\)|【[^】]*】|\[[^\]]*\]|<[^>]*>/gu;

function normalizePosBucket(rawLine) {
  const m = ZH_POS_RE.exec(rawLine);
  if (!m) return 'other';
  const p = m[1].toLowerCase();
  if (p === 'n' || p === 'pl') return 'n';
  if (p === 'v' || p === 'vt' || p === 'vi') return 'v';
  if (p === 'a' || p === 'adj') return 'adj';
  if (p === 'ad' || p === 'adv') return 'adv';
  return 'other';
}

function parseEntry(rawTrans) {
  const lines = String(rawTrans || '').split(/\r?\n/u).map(s => s.trim()).filter(Boolean);
  const posSet = new Set();
  const glossesByPos = new Map(); // pos -> Set<gloss>
  for (const line of lines) {
    if (ZH_DOMAIN_RE.test(line) || /^abbr\./iu.test(line)) continue;
    const pos = normalizePosBucket(line);
    if (pos === 'other') continue;
    posSet.add(pos);
    if (!glossesByPos.has(pos)) glossesByPos.set(pos, new Set());
    const body = line.replace(ZH_POS_RE, '').trim();
    const segs = body.split(/[,，;；、]+/u);
    for (const seg of segs) {
      const clean = seg.replace(ZH_PAREN_RE, '').replace(/^使/u, '').trim();
      if (!/^\p{Script=Han}{2,5}$/u.test(clean)) continue;
      glossesByPos.get(pos).add(clean);
      if (clean.length >= 3 && /[的地]$/u.test(clean)) {
        glossesByPos.get(pos).add(clean.slice(0, -1));
      }
    }
  }
  return { posSet, glossesByPos };
}

function sharePos(a, b) {
  for (const p of a.posSet) {
    if (b.posSet.has(p)) return true;
  }
  return false;
}

function main() {
  const cet4 = JSON.parse(fs.readFileSync(path.join(dictDir, 'cet4.json'), 'utf8'));
  const cet6 = JSON.parse(fs.readFileSync(path.join(dictDir, 'cet6.json'), 'utf8'));
  const ky = JSON.parse(fs.readFileSync(path.join(dictDir, 'ky.json'), 'utf8'));
  const common = JSON.parse(fs.readFileSync(path.join(dictDir, 'common.json'), 'utf8'));

  // Target vocabulary: union of CET-4, CET-6, KY + all words mentioned in curated seeds that exist in common
  const coreWords = new Map(); // word -> { rawTrans, parsed, tier }
  const addPool = (pack, tier) => {
    for (const [w, rec] of Object.entries(pack)) {
      if (!/^[a-z][a-z-]{1,28}$/u.test(w)) continue;
      if (coreWords.has(w)) continue;
      const parsed = parseEntry(rec?.[1] || '');
      if (parsed.posSet.size === 0) continue;
      coreWords.set(w, { rawTrans: rec?.[1] || '', parsed, tier });
    }
  };
  addPool(cet4, 1);
  addPool(cet6, 1);
  addPool(ky, 1);

  // Also include curated seed words present in common.json (like big, small, happy, sad, fast, slow, etc.)
  const seedWords = new Set();
  for (const [a, b] of CURATED_ANTONYM_PAIRS) { seedWords.add(a); seedWords.add(b); }
  for (const cl of CURATED_SYNONYM_CLUSTERS) for (const w of cl) seedWords.add(w);
  for (const w of seedWords) {
    if (coreWords.has(w) || !Object.hasOwn(common, w)) continue;
    const parsed = parseEntry(common[w]?.[1] || '');
    if (parsed.posSet.size === 0) continue;
    coreWords.set(w, { rawTrans: common[w]?.[1] || '', parsed, tier: 0 });
  }

  console.log(`Target CET-4/6/KY + core seed words: ${coreWords.size}`);

  // 1. Build inverted index (pos|gloss -> words[]) for IDF-weighted Chinese-gloss synonym discovery
  const glossIndex = new Map();
  for (const [word, info] of coreWords.entries()) {
    for (const [pos, glosses] of info.parsed.glossesByPos.entries()) {
      for (const g of glosses) {
        const key = `${pos}|${g}`;
        if (!glossIndex.has(key)) glossIndex.set(key, []);
        glossIndex.get(key).push(word);
      }
    }
  }

  // Pairwise synonym scores: Map<word, Map<neighbor, score>>
  const synScores = new Map();
  const antScores = new Map();
  const addScore = (map, a, b, pts) => {
    if (a === b || !coreWords.has(a) || !coreWords.has(b)) return;
    // Avoid trivial same-prefix word-family variants inside synonyms (those belong in 'fam')
    if (a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, 4)) || b.startsWith(a.slice(0, 4)))) {
      // Allow only if explicitly curated (pts >= 50)
      if (pts < 50) return;
    }
    if (!map.has(a)) map.set(a, new Map());
    const inner = map.get(a);
    inner.set(b, (inner.get(b) || 0) + pts);
  };

  // 1a. Seed curated synonym clusters (high weight)
  for (const cluster of CURATED_SYNONYM_CLUSTERS) {
    const valid = cluster.filter(w => coreWords.has(w));
    for (let i = 0; i < valid.length; i++) {
      for (let j = i + 1; j < valid.length; j++) {
        // Closer positions in cluster get slight extra boost
        const bonus = 80 - Math.min(18, Math.abs(i - j) * 3);
        addScore(synScores, valid[i], valid[j], bonus);
        addScore(synScores, valid[j], valid[i], bonus);
      }
    }
  }

  // 1b. IDF-weighted ECDICT same-POS Chinese gloss overlap
  for (const [key, list] of glossIndex.entries()) {
    const df = list.length;
    // Skip glosses that are unique (df < 2) or overly generic noise (df > 28)
    if (df < 2 || df > 28) continue;
    const gloss = key.split('|')[1];
    // 2+ char distinctive glosses get higher IDF weight
    const idf = (Math.log2(36 / df) + 0.5) * (gloss.length >= 3 ? 1.25 : 1.0);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        addScore(synScores, list[i], list[j], idf);
        addScore(synScores, list[j], list[i], idf);
      }
    }
  }

  // 2. Antonym discovery
  // 2a. Curated high-frequency antonym pairs
  for (const [a, b] of CURATED_ANTONYM_PAIRS) {
    addScore(antScores, a, b, 100);
    addScore(antScores, b, a, 100);
  }

  // 2b. Morphological negation pairs verified in coreWords with matching POS
  const negPrefixes = ['un', 'in', 'im', 'il', 'ir', 'dis', 'non'];
  for (const [word, info] of coreWords.entries()) {
    for (const pf of negPrefixes) {
      const neg = pf + word;
      if (coreWords.has(neg) && sharePos(info.parsed, coreWords.get(neg).parsed)) {
        // Guard against false morphological hits like "in" + "come" = "income", "in" + "form" = "inform"
        // Require the negated word's Chinese gloss to contain a negative cue (不/无/非/未/失/缺/反/难)
        const negTrans = coreWords.get(neg).rawTrans;
        if (/[不无非未失缺反难绝]|缺乏|没有|取消|解除|反对|脱离|停止/u.test(negTrans)) {
          addScore(antScores, word, neg, 75);
          addScore(antScores, neg, word, 75);
        }
      }
    }
    if (word.endsWith('ful') && word.length >= 6) {
      const less = word.slice(0, -3) + 'less';
      if (coreWords.has(less) && sharePos(info.parsed, coreWords.get(less).parsed)) {
        addScore(antScores, word, less, 80);
        addScore(antScores, less, word, 80);
      }
    }
    if (word.startsWith('over') && word.length >= 7) {
      const under = 'under' + word.slice(4);
      if (coreWords.has(under) && sharePos(info.parsed, coreWords.get(under).parsed)) {
        addScore(antScores, word, under, 75);
        addScore(antScores, under, word, 75);
      }
    }
  }

  // 2c. Chinese gloss negation mirrors (e.g. adj|合理的 <-> adj|不合理的, adj|稳定的 <-> adj|不稳定的)
  for (const [key, posList] of glossIndex.entries()) {
    if (posList.length > 12) continue;
    const [pos, gloss] = key.split('|');
    if (gloss.length < 2 || /^[不无非]/u.test(gloss)) continue;
    for (const negPrefix of ['不', '无', '非']) {
      const negKey = `${pos}|${negPrefix}${gloss}`;
      const negList = glossIndex.get(negKey);
      if (!negList || negList.length > 12) continue;
      for (const a of posList) {
        for (const b of negList) {
          addScore(antScores, a, b, 30);
          addScore(antScores, b, a, 30);
        }
      }
    }
  }

  // 2d. 1-hop propagation from curated antonyms through strong curated synonyms
  const curatedAntSnapshot = new Map();
  for (const [w, inner] of antScores.entries()) {
    const strong = Array.from(inner.entries()).filter(([, s]) => s >= 90).map(([k]) => k);
    if (strong.length) curatedAntSnapshot.set(w, strong);
  }
  for (const [w, strongAnts] of curatedAntSnapshot.entries()) {
    const wSyns = synScores.get(w);
    if (!wSyns) continue;
    for (const [synW, synScore] of wSyns.entries()) {
      if (synScore < 50) continue; // only propagate along curated synonym edges
      for (const antW of strongAnts) {
        if (synW === antW) continue;
        if (!sharePos(coreWords.get(synW).parsed, coreWords.get(antW).parsed)) continue;
        addScore(antScores, synW, antW, 45);
        addScore(antScores, antW, synW, 45);
      }
    }
  }

  // 3. Serialize compact dictionary
  const output = {};
  let withSyn = 0;
  let withAnt = 0;
  const allWordsSorted = Array.from(coreWords.keys()).sort();

  for (const word of allWordsSorted) {
    const rawAnts = antScores.get(word);
    const antList = rawAnts
      ? Array.from(rawAnts.entries())
          .filter(([, s]) => s >= 28)
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 4)
          .map(([w]) => w)
      : [];
    const antSet = new Set(antList);

    const rawSyns = synScores.get(word);
    const synList = rawSyns
      ? Array.from(rawSyns.entries())
          .filter(([w, s]) => !antSet.has(w) && s >= 3.2)
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 6)
          .map(([w]) => w)
      : [];

    if (!synList.length && !antList.length) continue;
    if (synList.length) withSyn++;
    if (antList.length) withAnt++;
    output[word] = antList.length ? [synList, antList] : [synList];
  }

  const jsonText = JSON.stringify(output);
  fs.writeFileSync(outPath, jsonText, 'utf8');
  const gz = gzipSync(Buffer.from(jsonText, 'utf8'), { level: 9 });

  console.log(`Generated ${outPath}:`);
  console.log(`  - Covered words: ${Object.keys(output).length} / ${coreWords.size}`);
  console.log(`  - With synonyms: ${withSyn}`);
  console.log(`  - With antonyms: ${withAnt}`);
  console.log(`  - Raw JSON: ${(jsonText.length / 1024).toFixed(1)} KB`);
  console.log(`  - Gzipped: ${(gz.length / 1024).toFixed(1)} KB`);

  console.log('Sanity check:');
  for (const w of [
    'curious', 'inquisitive', 'indifferent', 'important', 'responsibility',
    'alleviate', 'abundant', 'fragile', 'resilient', 'investigate',
    'promote', 'hinder', 'persist', 'optimistic', 'diligent', 'temporary',
    'vague', 'feasible', 'sustainable', 'unprecedented', 'ambiguous', 'vulnerable',
  ]) {
    const rec = output[w];
    console.log(`  ${w.padEnd(15)} -> syn: [${(rec?.[0] || []).join(', ')}] | ant: [${(rec?.[1] || []).join(', ')}]`);
  }
}

main();
