// 词屿 · 高频易混词 3 秒辨析离线引擎（四六级 / 考研 / 雅思高频陷阱词）
// 零外部依赖、零网络延迟、零正则后行断言（兼容全平台含 iOS <16.4）

const CIYU_CONFUSABLE_GROUPS = [
  {
    title: 'affect · effect',
    tip: '口诀：affect 多作动词「影响」，effect 多作名词「效果」；effect 作动词意为「促成/实现」。',
    items: [
      { word: 'affect', pos: 'v.', gloss: '影响；感动', clue: 'affect the outcome' },
      { word: 'effect', pos: 'n./v.', gloss: '效果；促成', clue: 'have an effect on / effect a change' },
    ],
  },
  {
    title: 'adapt · adopt · adept',
    tip: '口诀：a-d-a-pt 含 a（adjust 适应），a-d-o-pt 含 o（option 选择/采纳），a-d-e-pt 含 e（expert 熟练）。',
    items: [
      { word: 'adapt', pos: 'v.', gloss: '适应；改编', clue: 'adapt to a new environment' },
      { word: 'adopt', pos: 'v.', gloss: '采纳；收养', clue: 'adopt a policy / adopt a child' },
      { word: 'adept', pos: 'adj.', gloss: '熟练的，擅长的', clue: 'be adept at negotiation' },
    ],
  },
  {
    title: 'economic · economical',
    tip: '口诀：-ic 表领域「经济学的/经济的」，-ical 表品质「节俭的/划算的」。',
    items: [
      { word: 'economic', pos: 'adj.', gloss: '经济的，经济学的', clue: 'economic growth / economic crisis' },
      { word: 'economical', pos: 'adj.', gloss: '节俭的，省钱高效的', clue: 'an economical car' },
    ],
  },
  {
    title: 'historic · historical',
    tip: '口诀：historic 强调「具有历史意义/载入史册」，historical 强调「与历史相关的/历史上的」。',
    items: [
      { word: 'historic', pos: 'adj.', gloss: '有历史意义的', clue: 'a historic victory / moment' },
      { word: 'historical', pos: 'adj.', gloss: '历史上的，史学的', clue: 'historical records / novel' },
    ],
  },
  {
    title: 'ensure · insure · assure',
    tip: '口诀：ensure 确保某事，insure 给……买保险，assure 向某人打包票（assure sb. of/that）。',
    items: [
      { word: 'ensure', pos: 'v.', gloss: '确保，保证', clue: 'ensure safety / ensure that...' },
      { word: 'insure', pos: 'v.', gloss: '给……投保', clue: 'insure a house against fire' },
      { word: 'assure', pos: 'v.', gloss: '向（人）保证', clue: 'assure sb. of sth.' },
    ],
  },
  {
    title: 'arise · arouse · rise · raise',
    tip: '口诀：arise/rise 不及物（无宾语），arouse/raise 及物（后接宾语）。',
    items: [
      { word: 'arise', pos: 'vi.', gloss: '出现，产生（问题/机会）', clue: 'problems arise from...' },
      { word: 'arouse', pos: 'vt.', gloss: '唤起，激发（兴趣/怀疑）', clue: 'arouse public concern' },
      { word: 'rise', pos: 'vi.', gloss: '上升，起身', clue: 'prices rise steadily' },
      { word: 'raise', pos: 'vt.', gloss: '举起；筹集；抚养', clue: 'raise funds / raise a question' },
    ],
  },
  {
    title: 'compliment · complement',
    tip: '口诀：含 i（I love praise）是「赞美」，含 e（complete 补全）是「补充/互补」。',
    items: [
      { word: 'compliment', pos: 'n./v.', gloss: '赞美，称赞', clue: 'pay sb. a compliment' },
      { word: 'complement', pos: 'n./v.', gloss: '补充，相辅相成', clue: 'complement each other' },
    ],
  },
  {
    title: 'principal · principle',
    tip: '口诀：结尾 pal（校长是朋友）指「校长/主要的/本金」；结尾 le（rule 规则）指「原则/原理」。',
    items: [
      { word: 'principal', pos: 'adj./n.', gloss: '主要的；校长；本金', clue: 'the principal reason / school principal' },
      { word: 'principle', pos: 'n.', gloss: '原则，原理', clue: 'in principle / moral principles' },
    ],
  },
  {
    title: 'considerable · considerate',
    tip: '口诀：-able 可观的（数量大），-ate 体贴的（为人着想）。',
    items: [
      { word: 'considerable', pos: 'adj.', gloss: '相当大的，可观的', clue: 'a considerable amount of time' },
      { word: 'considerate', pos: 'adj.', gloss: '体贴的，周到的', clue: 'be considerate of others' },
    ],
  },
  {
    title: 'respectable · respectful · respective',
    tip: '口诀：-able 值得尊敬的（体面），-ful 充满敬意的（恭敬），-ive 各自的。',
    items: [
      { word: 'respectable', pos: 'adj.', gloss: '体面的，值得尊敬的', clue: 'a respectable family / salary' },
      { word: 'respectful', pos: 'adj.', gloss: '恭敬的，有礼貌的', clue: 'be respectful to elders' },
      { word: 'respective', pos: 'adj.', gloss: '各自的，分别的', clue: 'return to their respective homes' },
    ],
  },
  {
    title: 'sensitive · sensible',
    tip: '口诀：sensitive 敏感的（易受触动），sensible 明智的（有常识、合情理）。',
    items: [
      { word: 'sensitive', pos: 'adj.', gloss: '敏感的，灵敏的', clue: 'be sensitive to criticism' },
      { word: 'sensible', pos: 'adj.', gloss: '明智的，合理的', clue: 'a sensible decision' },
    ],
  },
  {
    title: 'continual · continuous',
    tip: '口诀：continual 断断续续地频繁重复（常带贬义），continuous 绵延不绝无间断。',
    items: [
      { word: 'continual', pos: 'adj.', gloss: '频繁反复的（有间歇）', clue: 'continual interruptions' },
      { word: 'continuous', pos: 'adj.', gloss: '连续不断的（无间歇）', clue: 'continuous rainfall / improvement' },
    ],
  },
  {
    title: 'industrial · industrious',
    tip: '口诀：industrial 工业的，industrious 勤奋刻苦的（四六级阅读高频掉坑词）。',
    items: [
      { word: 'industrial', pos: 'adj.', gloss: '工业的，产业的', clue: 'Industrial Revolution' },
      { word: 'industrious', pos: 'adj.', gloss: '勤勉的，刻苦的', clue: 'an industrious student' },
    ],
  },
  {
    title: 'imaginative · imaginary · imaginable',
    tip: '口诀：-ative 有想象力的，-ary 虚构的，-able 可想象到的（常放最高级名词后）。',
    items: [
      { word: 'imaginative', pos: 'adj.', gloss: '富有想象力的', clue: 'an imaginative design' },
      { word: 'imaginary', pos: 'adj.', gloss: '虚构的，假想的', clue: 'an imaginary friend' },
      { word: 'imaginable', pos: 'adj.', gloss: '可想象的', clue: 'every method imaginable' },
    ],
  },
  {
    title: 'literal · literary · literate',
    tip: '口诀：literal 字面的，literary 文学的，literate 识字的/有文化素养的。',
    items: [
      { word: 'literal', pos: 'adj.', gloss: '字面上的，逐字的', clue: 'literal translation' },
      { word: 'literary', pos: 'adj.', gloss: '文学的，文艺的', clue: 'literary criticism / works' },
      { word: 'literate', pos: 'adj.', gloss: '识字的；精通某领域的', clue: 'digitally literate' },
    ],
  },
  {
    title: 'imply · infer',
    tip: '口诀：说话人/作者 imply（暗示），听话人/读者 infer（推断）。',
    items: [
      { word: 'imply', pos: 'v.', gloss: '暗示，暗指（发出方）', clue: 'The data implies that...' },
      { word: 'infer', pos: 'v.', gloss: '推断，推论（接收方）', clue: 'What can we infer from the passage?' },
    ],
  },
  {
    title: 'cite · site · sight',
    tip: '口诀：cite 引用文献，site 地点/网站，sight 视力/景象。',
    items: [
      { word: 'cite', pos: 'v.', gloss: '引用，举出', clue: 'cite a study / source' },
      { word: 'site', pos: 'n.', gloss: '遗址，场地，网站', clue: 'construction site / web site' },
      { word: 'sight', pos: 'n.', gloss: '视力，景象', clue: 'at first sight / out of sight' },
    ],
  },
  {
    title: 'discrete · discreet',
    tip: '口诀：e 被 t 隔开（dis-cre-t-e）是「分离的/离散的」，双 e 贴在一起是「谨慎低调的」。',
    items: [
      { word: 'discrete', pos: 'adj.', gloss: '分离的，离散的', clue: 'discrete categories / data' },
      { word: 'discreet', pos: 'adj.', gloss: '谨慎的，审慎低调的', clue: 'make discreet inquiries' },
    ],
  },
  {
    title: 'eminent · imminent',
    tip: '口诀：e-minent（e=out 出众）指「杰出的」，im-minent（in 逼近）指「迫在眉睫的」。',
    items: [
      { word: 'eminent', pos: 'adj.', gloss: '杰出的，显赫的', clue: 'an eminent scholar' },
      { word: 'imminent', pos: 'adj.', gloss: '即将来临的，迫在眉睫的', clue: 'imminent danger / threat' },
    ],
  },
  {
    title: 'precede · proceed',
    tip: '口诀：pre-（在前）指「先于/领先」，pro-（向前）指「继续进行」。',
    items: [
      { word: 'precede', pos: 'v.', gloss: '先于，在……之前发生', clue: 'events that preceded the war' },
      { word: 'proceed', pos: 'v.', gloss: '继续进行，着手', clue: 'proceed with the plan' },
    ],
  },
  {
    title: 'stationary · stationery',
    tip: '口诀：含 a（stand 站定）是「静止不动的」，含 e（envelope 信封）是「文具」。',
    items: [
      { word: 'stationary', pos: 'adj.', gloss: '静止的，固定的', clue: 'a stationary vehicle' },
      { word: 'stationery', pos: 'n.', gloss: '文具，信纸', clue: 'office stationery' },
    ],
  },
  {
    title: 'emigrate · immigrate · migrate',
    tip: '口诀：e-（exit 出去）移出，im-（in 进来）移入，migrate 泛指迁徙/迁移。',
    items: [
      { word: 'emigrate', pos: 'v.', gloss: '移居国外（from 某国）', clue: 'emigrate from Europe' },
      { word: 'immigrate', pos: 'v.', gloss: '移民入境（to/into 某国）', clue: 'immigrate to Canada' },
      { word: 'migrate', pos: 'v.', gloss: '迁徙；迁移', clue: 'birds migrate south' },
    ],
  },
  {
    title: 'lay · lie',
    tip: '口诀：lay-laid-laid 及物「放置/下蛋」；lie-lay-lain 不及物「躺/位于」；lie-lied-lied「撒谎」。',
    items: [
      { word: 'lay', pos: 'vt.', gloss: '放置；铺设；产卵', clue: 'lay the foundation' },
      { word: 'lie', pos: 'vi.', gloss: '躺；位于；撒谎', clue: 'lie in / lie on the grass' },
    ],
  },
  {
    title: 'farther · further',
    tip: '口诀：farther 多指物理距离「更远」，further 多指抽象程度「进一步/更多」。',
    items: [
      { word: 'farther', pos: 'adv./adj.', gloss: '更远（物理距离）', clue: 'walk a little farther' },
      { word: 'further', pos: 'adv./adj./v.', gloss: '进一步；促进', clue: 'further research / further one\'s career' },
    ],
  },
  {
    title: 'decent · descent · dissent',
    tip: '口诀：decent 体面的，de-scent 下降/血统，dis-sent 持不同意见。',
    items: [
      { word: 'decent', pos: 'adj.', gloss: '体面的，像样的', clue: 'a decent job / salary' },
      { word: 'descent', pos: 'n.', gloss: '下降；血统，出身', clue: 'of Chinese descent' },
      { word: 'dissent', pos: 'n./v.', gloss: '异议，不同意见', clue: 'voices of dissent' },
    ],
  },
  {
    title: 'device · devise',
    tip: '口诀：结尾 -ce 是名词「设备/装置」，结尾 -se 是动词「设计/想出」。',
    items: [
      { word: 'device', pos: 'n.', gloss: '设备，装置；手段', clue: 'mobile devices / rhetorical device' },
      { word: 'devise', pos: 'v.', gloss: '设计，发明，想出', clue: 'devise a strategy' },
    ],
  },
  {
    title: 'elicit · illicit',
    tip: '口诀：e-（out 引出）指「引出/诱出反应」，il-（否定）指「非法的/违禁的」。',
    items: [
      { word: 'elicit', pos: 'v.', gloss: '引出，探出（信息/反应）', clue: 'elicit a strong response' },
      { word: 'illicit', pos: 'adj.', gloss: '非法的，不正当的', clue: 'illicit trade / drugs' },
    ],
  },
  {
    title: 'counsel · council',
    tip: '口诀：counsel 忠告/法律顾问，council 委员会/议会（含 c=committee）。',
    items: [
      { word: 'counsel', pos: 'n./v.', gloss: '劝告，建议；咨询', clue: 'seek legal counsel' },
      { word: 'council', pos: 'n.', gloss: '委员会，理事会', clue: 'city council / UN Security Council' },
    ],
  },
  {
    title: 'loose · lose',
    tip: '口诀：双 o 的 loose 是形容词「松动的」，单 o 的 lose 是动词「丢失/输掉」。',
    items: [
      { word: 'loose', pos: 'adj.', gloss: '松动的，宽松的', clue: 'loose clothes / break loose' },
      { word: 'lose', pos: 'v.', gloss: '失去，输掉', clue: 'lose touch / lose weight' },
    ],
  },
  {
    title: 'moral · morale',
    tip: '口诀：moral 道德（的）/寓意，结尾多一个 e 的 morale 是「士气/斗志」。',
    items: [
      { word: 'moral', pos: 'adj./n.', gloss: '道德的；寓意', clue: 'moral obligation / moral of the story' },
      { word: 'morale', pos: 'n.', gloss: '士气，精神面貌', clue: 'boost team morale' },
    ],
  },
  {
    title: 'personal · personnel',
    tip: '口诀：personal 个人的，双 n 结尾的 personnel 指「全体员工/人事部门」。',
    items: [
      { word: 'personal', pos: 'adj.', gloss: '个人的，私人的', clue: 'personal experience' },
      { word: 'personnel', pos: 'n.', gloss: '全体人员，人事部', clue: 'medical personnel' },
    ],
  },
  {
    title: 'prescribe · proscribe',
    tip: '口诀：pre-（事先写好）开处方/规定，pro-（公开挂牌禁止）明令禁止。',
    items: [
      { word: 'prescribe', pos: 'v.', gloss: '开处方；规定', clue: 'prescribe medicine / rules' },
      { word: 'proscribe', pos: 'v.', gloss: '明令禁止，取缔', clue: 'proscribe the use of...' },
    ],
  },
  {
    title: 'altar · alter',
    tip: '口诀：altar 祭坛（教堂），alter 改变（动词）。',
    items: [
      { word: 'altar', pos: 'n.', gloss: '祭坛，圣坛', clue: 'lead sb. to the altar' },
      { word: 'alter', pos: 'v.', gloss: '改变，修改', clue: 'alter the plan fundamentally' },
    ],
  },
  {
    title: 'allude · elude',
    tip: '口诀：allude to 间接提及/暗指，elude 躲避/使难以理解。',
    items: [
      { word: 'allude', pos: 'vi.', gloss: '暗指，间接提及', clue: 'allude to a historical event' },
      { word: 'elude', pos: 'vt.', gloss: '躲避；使某人想不起', clue: 'His name eludes me' },
    ],
  },
  {
    title: 'desert · dessert',
    tip: '口诀：甜点 dessert 太好吃所以想要两份 s，沙漠 desert 荒凉只有一个 s；desert 作动词指「抛弃」。',
    items: [
      { word: 'desert', pos: 'n./v.', gloss: '沙漠；抛弃，离弃', clue: 'Sahara Desert / desert one\'s post' },
      { word: 'dessert', pos: 'n.', gloss: '餐后甜点', clue: 'have ice cream for dessert' },
    ],
  },
  {
    title: 'quiet · quite · quit',
    tip: '口诀：quiet 安静的（双音节），quite 相当/完全，quit 辞职/放弃。',
    items: [
      { word: 'quiet', pos: 'adj.', gloss: '安静的，平静的', clue: 'keep quiet' },
      { word: 'quite', pos: 'adv.', gloss: '相当，非常，完全', clue: 'quite different' },
      { word: 'quit', pos: 'v.', gloss: '停止，辞职，退出', clue: 'quit smoking / quit a job' },
    ],
  },
  {
    title: 'intensive · extensive',
    tip: '口诀：in- 往深处扎「集中的/精深的」，ex- 往外扩「广泛的/大量的」。',
    items: [
      { word: 'intensive', pos: 'adj.', gloss: '集中的，精深的，密集的', clue: 'intensive reading / labor-intensive' },
      { word: 'extensive', pos: 'adj.', gloss: '广泛的，广博的', clue: 'extensive research / reading' },
    ],
  },
  {
    title: 'comprehensive · comprehensible',
    tip: '口诀：-ive 全面综合的，-ible 可理解的/易懂的（四六级高频辨析）。',
    items: [
      { word: 'comprehensive', pos: 'adj.', gloss: '全面的，综合的', clue: 'a comprehensive review' },
      { word: 'comprehensible', pos: 'adj.', gloss: '可理解的，明白易懂的', clue: 'make complex ideas comprehensible' },
    ],
  },
  {
    title: 'favorable · favorite',
    tip: '口诀：favorable 有利的/赞许的，favorite 最喜爱的。',
    items: [
      { word: 'favorable', pos: 'adj.', gloss: '有利的，赞同的', clue: 'favorable conditions / feedback' },
      { word: 'favorite', pos: 'adj./n.', gloss: '最喜爱的（人/物）', clue: 'my favorite author' },
    ],
  },
  {
    title: 'object · oppose',
    tip: '口诀：object 不及物须加 to（object to doing），oppose 及物直接接宾语（oppose the plan）。',
    items: [
      { word: 'object', pos: 'vi./n.', gloss: '反对（+ to）；物体/目标', clue: 'object to the proposal' },
      { word: 'oppose', pos: 'vt.', gloss: '反对，抵制（直接接宾语）', clue: 'strongly oppose the measure' },
    ],
  },
];

const CIYU_CONFUSABLE_INDEX = (() => {
  const map = new Map();
  for (const grp of CIYU_CONFUSABLE_GROUPS) {
    for (const item of grp.items) {
      map.set(item.word.toLowerCase(), grp);
    }
  }
  return map;
})();

function findConfusableGroup(rawWord) {
  const cleanWord = String(rawWord || '').trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/gu, '');
  if (!cleanWord || cleanWord.length < 3 || /\s/u.test(cleanWord)) return null;
  const candidates = [cleanWord];
  if (cleanWord.endsWith('s') && cleanWord.length > 4) candidates.push(cleanWord.slice(0, -1));
  if (cleanWord.endsWith('es') && cleanWord.length > 5) candidates.push(cleanWord.slice(0, -2));
  if (cleanWord.endsWith('ed') && cleanWord.length > 5) {
    candidates.push(cleanWord.slice(0, -2), cleanWord.slice(0, -1));
  }
  if (cleanWord.endsWith('ing') && cleanWord.length > 6) {
    candidates.push(cleanWord.slice(0, -3), cleanWord.slice(0, -3) + 'e');
  }
  if (cleanWord.endsWith('ly') && cleanWord.length > 5) candidates.push(cleanWord.slice(0, -2));
  for (const cand of candidates) {
    const grp = CIYU_CONFUSABLE_INDEX.get(cand);
    if (grp) {
      return {
        title: grp.title,
        tip: grp.tip,
        matchedWord: cand,
        items: grp.items.map(it => ({ ...it })),
      };
    }
  }
  return null;
}
