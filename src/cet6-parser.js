// 补全在线题源（eol.nju.edu.cn）中 2025 年 6 月六级三套缺失的 Part I 写作参考与 Part IV 翻译参考译文
// 严格沿用其余 30 套真题的版式（题目原文 + 参考译文 + 翻译要点 / 题目回顾 + 写作思路 + 参考范文）
const CET6_202506_GBA_TRANSLATION_REF = [
  'Part IV Translation',
  '题目原文：',
  '粤港澳大湾区（Guangdong-Hong Kong-Macao Greater Bay Area）具有得天独厚的地理位置，拥有完善的交通基础设施和丰富的产业资源。大湾区是中国开放程度最高、经济活力最强的区域之一，在国家经济发展中具有重要的战略地位。大湾区不仅将建成充满活力的世界级城市群和具有全球影响力的国际科技创新中心，还将打造成适合工作、购物、旅游的优质生活圈。随着改革开放的不断深入，大湾区的建设将进一步推动区域经济发展。到2035年，大湾区将实现成为国际一流湾区的目标。',
  '参考译文：',
  "The Guangdong-Hong Kong-Macao Greater Bay Area enjoys a uniquely advantageous geographical location, well-developed transportation infrastructure, and abundant industrial resources. As one of the most open and economically vibrant regions in China, the Greater Bay Area holds an important strategic position in the nation's economic development. The Greater Bay Area will not only be built into a dynamic world-class city cluster and an international center of scientific and technological innovation with global influence, but also be developed into a quality living circle ideal for working, shopping, and tourism. With the continuous deepening of reform and opening-up, the development of the Greater Bay Area will further promote regional economic growth. By 2035, the Greater Bay Area will achieve its goal of becoming a world-class bay area.",
  '翻译要点： 得天独厚的地理位置 “a uniquely advantageous geographical location”；完善的交通基础设施 “well-developed transportation infrastructure”；丰富的产业资源 “abundant industrial resources”；开放程度最高、经济活力最强 “most open and economically vibrant”；重要的战略地位 “important strategic position”；世界级城市群 “world-class city cluster”；国际科技创新中心 “international center of scientific and technological innovation”；优质生活圈 “quality living circle”；改革开放的不断深入 “continuous deepening of reform and opening-up”；国际一流湾区 “world-class bay area”。',
  '全真试题整理 · 答案解析 · 仅供学习参考',
].join('\n');

const CET6_202506_WATER_TRANSLATION_REF = [
  'Part IV Translation',
  '题目原文：',
  '自古以来，中国的水资源北缺南丰，分布极不均衡。为了有效解决北方严重缺水问题，中国政府实施了南水北调工程（the South-to-North Water Diversion Project）。这是一项跨区域配置水资源的宏大水利工程。历经数十年的规划与筹备，工程于2002年开工建设，分为东、中、西3条线路，总长4350公里，惠及人口将超过4亿。自2014年通水以来，工程向北方调水累计已超500亿立方米，为北方地区的人民提供了可靠的水资源，同时也极大地改善了这一地区的生态环境，促进了经济的可持续健康发展。',
  '参考译文：',
  "Since ancient times, China's water resources have been unevenly distributed, scarce in the north and abundant in the south. To effectively address the severe water shortage in the north, the Chinese government launched the South-to-North Water Diversion Project, a grand water conservancy project designed to allocate water resources across regions. After decades of planning and preparation, construction began in 2002. Divided into three routes—the eastern, central, and western routes—the project has a total length of 4,350 kilometers and will benefit over 400 million people. Since water diversion began in 2014, the project has transferred more than 50 billion cubic meters of water to the north, providing a reliable water supply for local residents while significantly improving the region's ecological environment and promoting sustainable, healthy economic development.",
  '翻译要点： 北缺南丰、分布极不均衡 “unevenly distributed, scarce in the north and abundant in the south”；南水北调工程 “the South-to-North Water Diversion Project”；跨区域配置水资源 “allocate water resources across regions”；宏大水利工程 “grand water conservancy project”；东、中、西3条线路 “the eastern, central, and western routes”；惠及人口 “benefit ... people”；通水以来 “since water diversion began”；累计调水 “has transferred ... cumulatively”；生态环境 “ecological environment”；可持续健康发展 “sustainable, healthy economic development”。',
  '全真试题整理 · 答案解析 · 仅供学习参考',
].join('\n');

const CET6_REFERENCE_FALLBACKS = {
  '202506-1': {
    writing: [
      '题目回顾：',
      'As social media is used more and more extensively, there is a growing awareness of the importance of using it properly and responsibly.',
      '写作思路：',
      '开篇：直接抄写给定句子，点明社交媒体普及与理性使用的重要性。',
      '主体：客观肯定社交媒体带来的信息便利与社交联结，同时指出谣言传播、隐私泄露与沉迷等隐患，并提出核实信息、文明发言、控制使用时长等具体做法。',
      '结尾：重申每位用户自律与担当对共建清朗网络空间的价值。',
      '参考范文：',
      'As social media is used more and more extensively, there is a growing awareness of the importance of using it properly and responsibly. Undeniably, platforms such as WeChat and Weibo have made communication instantaneous and broadened our access to knowledge and diverse perspectives. However, their misuse can also breed misinformation, cyberbullying, and digital addiction, harming both individuals and society. To make social media a force for good, users should first cultivate critical thinking and verify the authenticity of news before sharing it, rather than blindly amplifying rumors. Moreover, protecting personal privacy and respecting others in online discussions are essential for maintaining a healthy digital environment. Personally, I set daily screen-time limits and follow credible educational accounts so that social media enriches my studies instead of distracting me. In conclusion, only by combining digital literacy with self-discipline and social responsibility can we enjoy the convenience of social media while minimizing its negative effects.',
    ].join('\n'),
    translation: [
      'Part IV Translation',
      '题目原文：',
      '天宫空间站（Tiangong Space Station）是中国首个太空实验室，拥有110多立方米使用空间，可驻留三名宇航员，在距地球表面400-450公里的轨道上运行。天宫空间站已实施180多个科学研究与应用项目，涉及空间生命科学、太空医学、空间材料科学等领域。天宫空间站的研究成果在我国得到了广泛应用，产生了显著的经济效益。例如，太空育种创造的直接经济效益高达数千亿元。这不仅标志中国在航天技术上取得了巨大进步，也表明中国为全球的太空研究和应用做出了重大贡献。',
      '参考译文：',
      "The Tiangong Space Station is China's first space laboratory, boasting more than 110 cubic meters of usable space, capable of accommodating three astronauts, and orbiting at an altitude of 400 to 450 kilometers above the Earth's surface. It has carried out over 180 scientific research and application projects covering fields such as space life science, space medicine, and space materials science. The research findings from the Tiangong Space Station have been widely applied in China, generating remarkable economic benefits. For instance, space breeding has generated hundreds of billions of yuan in direct economic benefits. This not only marks China's tremendous progress in aerospace technology, but also demonstrates China's significant contributions to global space research and applications.",
      '翻译要点： 太空实验室 “space laboratory”；使用空间 “usable space”；驻留 “accommodate”；在……轨道上运行 “orbit at an altitude of...”；科学研究与应用项目 “scientific research and application projects”；空间生命科学 “space life science”；显著的经济效益 “remarkable economic benefits”；太空育种 “space breeding”；数千亿元 “hundreds of billions of yuan”；航天技术 “aerospace technology”；重大贡献 “significant contributions”。',
      '全真试题整理 · 答案解析 · 仅供学习参考',
    ].join('\n'),
  },
  '202506-2': {
    writing: [
      '题目回顾：',
      'As requirements for job applications are getting increasingly higher, college students ought to be better prepared for their future career.',
      '写作思路：',
      '开篇：直接抄写给定句子，点明就业门槛提高的现实背景。',
      '主体：从夯实专业基础、参加实习实践积累经验、培养沟通协作与学习能力等维度展开论证，并结合具体实例。',
      '结尾：总结主动规划与持续提升对职业发展的关键意义，呼吁大学生尽早行动。',
      '参考范文：',
      "As requirements for job applications are getting increasingly higher, college students ought to be better prepared for their future career. With rapid technological change and fierce competition in the labor market, a diploma alone is no longer sufficient to guarantee an ideal position. Therefore, undergraduates need to take proactive steps well before graduation. First and foremost, students should build a solid academic foundation while developing practical skills relevant to their target industries, such as data analysis or cross-cultural communication. Equally important is gaining hands-on experience through internships, research projects, and part-time jobs, which bridges the gap between classroom theory and workplace reality. For example, many graduates who secure desirable offers have completed at least one internship that helped them clarify their career goals and expand professional networks. In addition, cultivating adaptability and lifelong learning habits enables young people to respond calmly to emerging challenges. In short, early planning, continuous self-improvement, and real-world practice are essential for college students to stand out and thrive in their future careers.",
    ].join('\n'),
    translation: CET6_202506_WATER_TRANSLATION_REF,
  },
  '202506-3': {
    writing: [
      '题目回顾：',
      'With the increasing application of AI technology, there is a growing concern that it may negatively impact human creativity.',
      '写作思路：',
      '开篇：直接抄写给定句子，引出人工智能与人类创造力关系的讨论。',
      '主体：分析过度依赖 AI 生成内容可能导致独立思考能力退化与表达同质化，同时指出若将 AI 作为辅助工具（处理重复性工作、激发灵感），反而能释放人类更高的创造潜能。',
      '结尾：强调以人为本、理性善用 AI，才能让技术赋能而非取代人类创造力。',
      '参考范文：',
      'With the increasing application of AI technology, there is a growing concern that it may negatively impact human creativity. Today, generative AI can write articles, compose music, and design visuals within seconds, leading some to worry that people will gradually lose the motivation to think independently. Indeed, over-reliance on ready-made answers may encourage intellectual laziness and produce homogeneous works lacking genuine emotion or personal insight. Nevertheless, technology itself is a double-edged sword whose effect depends on how we use it. When treated as an assistant rather than a substitute, AI can take over repetitive tasks, organize vast amounts of information, and even spark unexpected ideas, freeing humans to focus on originality, empathy, and critical judgment. For example, designers often use AI tools to test rough concepts quickly before crafting refined, meaningful creations of their own. Therefore, instead of fearing AI, we should maintain curiosity and independent thinking so that technology amplifies rather than diminishes human creativity.',
    ].join('\n'),
    translation: CET6_202506_GBA_TRANSLATION_REF,
  },
};

// 经逐字对照全部四六级听力原文、原声提问与官方真题册交叉核验的权威听力答案校准表（Q1–Q25）：
// 严格对齐官方/主流真题册（新东方/星火/英语真题在线）第1/2/3套编号
const EXAM_VERIFIED_LISTENING_ANSWERS = {
  // 六级（CET-6）
  '202306-1': 'BBCADCADABDCDBCACBDCBDADA',
  '202306-2': 'DABCCADBDCBCBAADBACDBDAAC',
  '202306-3': 'BBCADCADABDCDBCACBDCBDADA',
  '202312-1': 'BCADACDBDACBADCADCADBBACB',
  '202312-2': 'DADBBCACBDDBCCAACDBADABCD',
  '202312-3': 'BCADACDBDACBADCADCADBBACB',
  '202406-1': 'ABDADCDAADBBCDCDACCBCCBAD',
  '202406-2': 'BACCABADABBDCCDACBABDDADC',
  '202406-3': 'ABDADCDAADBBCDCDACCBCCBAD',
  '202412-1': 'DDBCAABCDBDCBAACBDADBCCDA',
  '202412-2': 'ACABDCDBABBDCCADCBACBADDA',
  '202412-3': 'DDBCAABCDBDCBAACBDADBCCDA',
  '202506-1': 'CBDAADCDCBACCBBDABADCDADB',
  '202506-2': 'DBADBCABDCBACADCADADBCDBC',
  '202506-3': 'CBDAADCDCBACCBBDABADCDADB',
  '202512-1': 'BACDABDCBCACACDCBDDACCADB',
  '202512-2': 'ADCABBDCDACABBDBADCBDCACD',
  '202512-3': 'ADCABBDCDACABBDBADCBDCACD',
  '202606-1': 'BCADACBAADCDBDAACBBCDDBAC',
  '202606-2': 'AABDDCBCACDDACABACBBDCBDC',
  '202606-3': 'BCADACBAADCDBDAACBBCDDBAC',
  // 四级（CET-4）
  'cet4-202306-1': 'DABACDCABDBACCBDABCDDBCBA',
  'cet4-202306-2': 'ADABCCBADCACABDADDBBCBDCA',
  'cet4-202306-3': 'DABACDCABDBACCBDABCDDBCBA',
  'cet4-202312-1': 'CABCDBADCABCBDBDACBCADABD',
  'cet4-202312-2': 'ACCBCADDDABBCAADBACBBADBD',
  'cet4-202312-3': 'CABCDBADCABCBDBDACBCADABD',
  'cet4-202406-1': 'ACBDDCBBCADCABDBACACDADBC',
  'cet4-202406-2': 'BACDDDDBDACCBDABCBCABDADC',
  'cet4-202406-3': 'ACBDDCBBCADCABDBACACDADBC',
  'cet4-202412-1': 'DACCDACBCDBDAACBCACDDCDAB',
  'cet4-202412-2': 'CACDCCABDABCDCABDCBADADBB',
  'cet4-202412-3': 'CACDCCABDABCDCABDCBADADBB',
  'cet4-202506-1': 'ABADCDBACCBDBCDBADCADBCDA',
  'cet4-202506-2': 'BDDACDACBCACBBABADCDABCDA',
  'cet4-202506-3': 'ABADCDBACCBDBCDBADCADBCDA',
  'cet4-202512-1': 'BABDCACADBDCABACDBCBDDACB',
  'cet4-202512-2': 'ACBCBDABADACBCDACBDCBDDBA',
  'cet4-202512-3': 'ACBCBDABADACBCDACBDCBDDBA',
  'cet4-202606-1': 'CBADBDCAABCDDBABDCADACCBD',
  'cet4-202606-2': 'ADCBDBCADCABCBDABDDCABCAD',
  'cet4-202606-3': 'CBADBDCAABCDDBABDCADACCBD',
};

function verifiedListeningAnswerFor(paperId, questionNo) {
  const key = EXAM_VERIFIED_LISTENING_ANSWERS[String(paperId || '').trim()];
  if (!key || !Number.isInteger(questionNo) || questionNo < 1 || questionNo > 25) return '';
  return key[questionNo - 1] || '';
}

// 经逐空、逐段、逐题交叉核验的权威阅读答案校准表（Q26–Q55）：
// 202506-2 上游题源（eol.nju.edu.cn）错将第 3 套三篇阅读正文贴入第 2 套；
// 现已通过下方三个 EXAM_VERIFIED_*_OVERRIDES 完整还原为官方 2025 年 6 月六级第 2 套全部三篇原题与权威答案。
const EXAM_VERIFIED_READING_ANSWERS = {
  '202506-2': {
    banked: 'BEFAIDCGLN',
    matching: 'CHBIMEOLGN',
    careful: 'CAADBACBDB',
  },
};

// 经核对官方真题与新东方/答案 PDF 还原的选词填空完整原题校准表（用于修复上游错贴别套文章的试卷）
const EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES = {
  '202506-2': {
    paragraphs: [
      'The slow progress of women in elective office is frustrating for some political observers and experts — including myself. Achieving gender equality in Congress is an important goal. This is because the number of women involved in legislative decisions has significant 〔26〕 for all the policies that governments 〔27〕. Female legislators are more likely than men to introduce, speak about and work to pass policies that disproportionately affect women and girls, such as paid family leave, pay 〔28〕 and gender-based violence.',
      "Having more women in Congress also fosters a greater sense of connection between female voters and government. In addition, it 〔29〕 women's sense that government cares about their concerns and inspires young women to become more politically engaged.",
      'While women are underrepresented in governments around the globe, it is a particularly 〔30〕 problem in the United States. Currently, the U.S. ranks 73rd in the world when it comes to female representation in government.',
      'But the reason women are so 〔31〕 underrepresented in U.S. government is not because they face resistance from voters or struggle to raise money. On the contrary, decades of research shows that female candidates raise as much money and win as often as male politicians with similar 〔32〕.',
      'Rather, the slow progress of women in politics is a tale of two political parties. In the next Congress, there will be 107 female Democratic lawmakers and 42 female Republican lawmakers in the Senate and House combined. In order for women to gain half of the seats in Congress, more women need to run, 〔33〕 on Republican tickets. This will require the Republican Party as a whole to 〔34〕 recruiting women — and not just for one election cycle, but in a 〔35〕 way.',
    ],
    wordBank: [
      { key: 'A', word: 'bolsters' },
      { key: 'B', word: 'consequences' },
      { key: 'C', word: 'credentials' },
      { key: 'D', word: 'dramatically' },
      { key: 'E', word: 'enact' },
      { key: 'F', word: 'equity' },
      { key: 'G', word: 'especially' },
      { key: 'H', word: 'evasively' },
      { key: 'I', word: 'formidable' },
      { key: 'J', word: 'impetus' },
      { key: 'K', word: 'lavish' },
      { key: 'L', word: 'prioritize' },
      { key: 'M', word: 'suffices' },
      { key: 'N', word: 'sustained' },
      { key: 'O', word: 'tenured' },
    ],
    answers: 'BEFAIDCGLN',
  },
};

function buildBankedClozeMarkdownSection(override) {
  const proseMd = override.paragraphs
    .map(p => p.replace(/〔(\d+)〕/g, '**〔$1〕**'))
    .join('\n\n');
  const wb = override.wordBank;
  const wordBankRows = [];
  for (let i = 0; i < 5; i++) {
    const a = wb[i];
    const b = wb[i + 5];
    const c = wb[i + 10];
    wordBankRows.push(`| **${a.key})** ${a.word} | **${b.key})** ${b.word} | **${c.key})** ${c.word} |`);
  }
  return [
    '### Section A · 选词填空（26–35）',
    '',
    proseMd,
    '',
    '#### 备选词',
    '',
    '| A–E | F–J | K–O |',
    '| --- | --- | --- |',
    ...wordBankRows,
    '',
  ].join('\n');
}

// 官方 2025 年 6 月六级第 2 套段落匹配完整原题校准（修复上游误贴第 3 套《肉类与气候变化》的问题）
const EXAM_VERIFIED_MATCHING_OVERRIDES = {
  '202506-2': {
    paragraphs: [
      { letter: 'A', text: "I can be a reluctant socializer. I'm sometimes secretly pleased when social plans are called off. I get restless a few hours into a hangout. I even once went on a free 10-day silent meditation (冥想) retreat — not for the meditation, but for the silence." },
      { letter: 'B', text: 'So I can relate to author Anneli Rufus, who wrote in Party of One: The Loners\' Manifesto, "When parents on TV shows punished their kids by ordering them to go to their rooms, I was confused. I loved my room. Being there behind a locked door was a treat. To me a punishment was being ordered to play games with my cousin Louis."' },
      { letter: 'C', text: "Unsocial tendencies like these are often far from ideal. Abundant research shows the harms of social isolation, considered a serious public health problem in countries that have rapidly ageing populations (though talk of a 'loneliness epidemic' may be exaggerated). In the UK, the Royal College of General Practitioners says that loneliness has the same risk level for premature death as diabetes. Strong social connections are important for cognitive functioning, motor function and a smoothly running immune system." },
      { letter: 'D', text: 'This is especially clear from cases of extreme social isolation. Examples of people kept in captivity, children kept isolated in abusive orphanages, and prisoners kept in solitary confinement all show how prolonged solitude can lead to hallucinations (幻觉) and other forms of mental instability.' },
      { letter: 'E', text: 'But these are severe and involuntary cases of aloofness. For those of us who just prefer plenty of alone time, emerging research suggests some good news: there are upsides to being alone — for both our work lives and our emotional well-being.' },
      { letter: 'F', text: 'Solitude is a time for reflection, for thinking about things more deeply. In a world increasingly focused on speed and competitiveness, solitude is precious and something to be treasured. And there are benefits in learning to love your solitude.' },
      { letter: 'G', text: 'One key benefit of solitude is improved creativity. Gregory Feist, who focuses on the psychology of creativity at California\'s San Jose State University, has defined creativity as thinking or activity with two key elements: originality and usefulness. He has found that personality traits commonly associated with creativity are openness (receptiveness to new thoughts and experiences), self-confidence, and autonomy — which may include "a lack of concern for social norms" and "a preference for being alone". In fact, Feist\'s research on both artists and scientists shows that one of the most prominent features of creative folks is their lesser interest in socializing.' },
      { letter: 'H', text: 'One reason for this is that such people are likely to spend sustained time alone working on their craft. Plus, Feist says, many artists "are trying to make sense of their internal world and a lot of internal personal experiences that they\'re trying to give expression and meaning to through their art." Solitude allows for the reflection and observation necessary for that creative process.' },
      { letter: 'I', text: 'A recent justification of these ideas came from University at Buffalo psychologist Julie Bowker, who researches social withdrawal. Social withdrawal is usually categorized into three types: shyness caused by fear or anxiety; avoidance, from a dislike of socializing; and unsociability, from a preference for solitude. A paper by Bowker and her colleagues was the first to show that a type of social withdrawal could have a positive effect — they found that creativity was linked specifically to unsociability. They also found that unsociability had no correlation with aggression (shyness and avoidance did). This was significant because while previous research had suggested that unsociability might be harmless, Bowker and colleagues\' paper showed that it could actually be beneficial. Unsociable people are likely to be "having just enough interaction," Bowker says. "They have a preference for being alone, but they also don\'t mind being with others."' },
      { letter: 'J', text: "Still, it turns out that solitude is important for more than creativity. It's commonly believed that leaders need to be sociable. But this depends, among other things, on the personalities of their employees. One 2011 study showed that in branches of a pizza chain where employees were more passive, outgoing bosses were associated with higher profits. But in branches where employees were more active, introverted (内向的) leaders were more effective. One reason for this is that introverted people are less likely to feel threatened by strong personalities and suggestions. They're also more likely to listen." },
      { letter: 'K', text: "Since ancient times, meanwhile, people have been aware of a link between isolation and mental focus. After all, cultures with traditions of religious hermits (隐士) believe that solitude is important for enlightenment. Recent research has given us a better understanding of why. One benefit of unsociability is the brain's state of active mental rest, which goes hand-in-hand with the stillness of being alone. When another person is present, your brain can't help but pay some attention. This can be a positive distraction. But it's still a distraction." },
      { letter: 'L', text: "Daydreaming in the absence of such distractions activates the brain's default-mode network. Among other functions, this network helps to consolidate memory and understand others' emotions. Giving free rein to a wandering mind not only helps with focus in the long term but strengthens your sense of both yourself and others. Paradoxically, therefore, periods of solitude actually help when it comes time to socialize once more. And the occasional absence of focus ultimately helps concentration in the long run." },
      { letter: 'M', text: 'A more recent advocate of thoughtful and productive solitude is Susan Cain, author of Quiet: The Power of Introverts in a World That Can\'t Stop Talking and founder of Quiet Revolution, a company that promotes quiet and introvert-friendly workplaces. "These days, we tend to believe that creativity emerges from a decidedly gregarious socializing process, but in fact it requires sustained attention and deep focus," she says. "Also, humans are such absorbent social beings that when we surround ourselves with others, we automatically take in their opinions and aesthetics. To truly chart our own path or vision, we have to be willing to isolate ourselves, at least for some period of time."' },
      { letter: 'N', text: 'Still, the line between useful solitude and dangerous isolation can be blurry. "Almost anything can be adaptive and maladaptive, depending on how extreme they get," Feist says. A disorder has to do with dysfunction. If someone stops caring about people and cuts off all contact, this could point to an irrational neglect of social relations. But creative unsociability is a far cry from this. In fact, Feist says, "there\'s a real danger with people who are never alone." It\'s hard to examine one\'s own thoughts, feelings and motives, to be self-aware, and fully relaxed unless you have occasional solitude. In addition, introverts tend to have fewer but stronger friendships — which has been linked to greater happiness.' },
      { letter: 'O', text: 'As with many things, quality reigns over quantity. Nurturing a few solid relationships without feeling the need to constantly populate your life with endless chatting ultimately may be better for you.' },
      { letter: 'P', text: "Thus, if your personality tends toward unsociability, you shouldn't feel the need to change. Of course, that comes with qualifications. But as long as you have regular social contact, you are choosing solitude rather than being forced into it, you have at least a few good friends and your solitude is good for your well-being or productivity, there's no point agonizing over how to fit a square personality into a round hole." },
    ],
    questions: [
      { number: 36, statement: 'Lots of research demonstrates that being socially isolated is harmful to the elderly.', answerKey: 'C' },
      { number: 37, statement: 'Being alone enables artists to think and observe, which is a must for their creation.', answerKey: 'H' },
      { number: 38, statement: 'To one writer, being forced to play with others was a penalty while being kept alone in a room was quite a pleasure.', answerKey: 'B' },
      { number: 39, statement: 'Recent research shows for the first time that there is a specific link between being creative and being unsociable.', answerKey: 'I' },
      { number: 40, statement: 'We must be willing to stay alone at least for some time in order to plot our own course.', answerKey: 'M' },
      { number: 41, statement: 'According to new research, for people who prefer being alone, solitude can be beneficial to their work lives and emotional health.', answerKey: 'E' },
      { number: 42, statement: 'It may turn out to be better for one to cultivate a few steady relationships than to busy themselves socializing.', answerKey: 'O' },
      { number: 43, statement: 'Allowing your mind to wander freely is conducive to sharpening your focus in the long run.', answerKey: 'L' },
      { number: 44, statement: 'Research conducted on artists and scientists indicates that creative people are less interested in hanging out with others.', answerKey: 'G' },
      { number: 45, statement: 'According to Feist, you will have difficulty knowing yourself if you do not stay alone occasionally.', answerKey: 'N' },
    ],
  },
};

// 官方 2025 年 6 月六级第 2 套仔细阅读完整原题校准（修复上游误贴第 3 套《职业焦虑/产假惩罚》的问题）
const EXAM_VERIFIED_CAREFUL_OVERRIDES = {
  '202506-2': [
    {
      title: 'Passage One',
      paragraphs: [
        'Simulators are most often utilized within industries such as nuclear power, aviation and surgery where failure results in disastrous consequences. To maximize the value from a simulation learning experience, participants should immediately and directly apply their learning to a specific intervention within their organization.',
        "Most organizations aspire to deploy significant change programs, only to find them nearly impossible to implement. That is largely because successful change requires more than a vision, it requires a workforce that not only doesn't resist change, but embraces it.",
        'To achieve success, an organization must build a transformation program that will allow change to be rapidly pulled across its departments and throughout its layers. Regardless of the level of senior management commitment, unless key thought leaders at all levels embrace the change, the initiative will wither and die. To create this kind of widespread passion, learning leaders must expose the workforce to what could be, which will enable them to rethink their mental models, enable them to break free from their deep-rooted paradigms and embrace the opportunity to learn.',
        'Allowing participants to enter a simulated environment provides them with the opportunity to experience alternative realities which can prompt them to rethink their current beliefs.',
        'Behavioral change is not easy for most adults. Lectures, training programs and workshops can explain the intellectual elements of transformation, but they are seldom effective at getting to the behavioral aspects that lie at the heart of a significant change initiative. Further, under normal working conditions, managers rarely see the full effect of their employee development efforts. As such, an intervention like a simulation can provide the stimulus for change.',
        'An effective simulation can be better than experience as a learning tool because it accelerates time, compresses space, and unlike reality, is specifically designed to maximize participant learning. Simulations provide an immersive learning experience where skills, processes and knowledge all can be highlighted in a way reality cannot. The ability to explore, experiment and repeatedly apply new knowledge in unlimited, risk-free models is what makes simulation one of the most productive forms of learning.',
        'Well-designed simulations can enable individuals and groups to develop a deep level of understanding about how their decisions and intuitive responses to business stimuli affect their fellow participants and the organization as a whole. To reap the benefits, however, simulations must feel like reality. At the end of the successful simulation, participants must declare "this is us." If they don\'t, they will view the experience as a game, which can be difficult to apply on the job, or worse, irrelevant to everyday work tasks. To maximize benefits from simulation, participants should immediately apply the learning from the experience to forge a smooth link between learning and doing.',
      ],
      questions: [
        {
          number: 46,
          stem: 'What do we learn about successful changes in organizations?',
          options: [
            { key: 'A', text: 'They can be immediately implemented with great ease.' },
            { key: 'B', text: 'They are usually led by organization leaders of vision.' },
            { key: 'C', text: 'They call for enthusiastic support from the workforce.' },
            { key: 'D', text: 'They often result from simulation learning experiences.' },
          ],
          answerKey: 'C',
        },
        {
          number: 47,
          stem: "What should learning leaders do to arouse learners' passion for change?",
          options: [
            { key: 'A', text: 'Allow them to see what could possibly be achieved.' },
            { key: 'B', text: 'Help them break free from their old paradigms.' },
            { key: 'C', text: 'Encourage them to rethink their thought models.' },
            { key: 'D', text: 'Stimulate them to embrace fresh opportunities.' },
          ],
          answerKey: 'A',
        },
        {
          number: 48,
          stem: 'What does the passage say about lectures, training programs and workshops?',
          options: [
            { key: 'A', text: "They are generally incapable of changing workers' behaviors on the job." },
            { key: 'B', text: 'They are interventions different from simulations in creating stimuli for change.' },
            { key: 'C', text: 'They aim at transforming the behaviors of the workers in an organization.' },
            { key: 'D', text: 'They help managers achieve the full effect of employee development efforts.' },
          ],
          answerKey: 'A',
        },
        {
          number: 49,
          stem: 'What makes simulation one of the most fruitful forms of learning?',
          options: [
            { key: 'A', text: 'Its capability of saving time by accelerating the immersive learning experience.' },
            { key: 'B', text: 'Its potential for learners to examine their skills, knowledge and learning process.' },
            { key: 'C', text: 'Its capability of providing all participants with a practical learning experience.' },
            { key: 'D', text: 'Its potential for learners to explore, experiment and practice without any risk.' },
          ],
          answerKey: 'D',
        },
        {
          number: 50,
          stem: 'What should participants do in a simulation to reap the greatest benefits possible?',
          options: [
            { key: 'A', text: 'Take the experience as a mere game.' },
            { key: 'B', text: 'Apply promptly what they learn to their jobs.' },
            { key: 'C', text: 'Develop a deep level of understanding.' },
            { key: 'D', text: 'Strive to connect closely with their leaders.' },
          ],
          answerKey: 'B',
        },
      ],
    },
    {
      title: 'Passage Two',
      paragraphs: [
        'GDP growth is not a good indicator of how well a country is performing, and should not be the primary goal of governments. Unlimited growth is not sustainable, and economic thinking is moving toward the idea that we should aim for sustainability in our economic models. But while a sustainable economy is vital to our future, it is a means to an end, not an end in itself.',
        "The idea that governments should focus on happiness has its critics. There are concerns about how happiness can be measured. Is happiness not a fleeting and subjective psychological state? Don't different people experience different levels of happiness? Even on the broadest interpretation of 'happiness' as prosperity or 'life satisfaction', people want different things.",
        "Of course, governments cannot impose life satisfaction on citizens. But our happiness relies on collaborative efforts as a society. A government's obligation lies in creating conditions that promote prosperity. And there is good reason to suppose that such conditions exist, are globally applicable, and are discoverable through research.",
        "In a recently published article, philosopher Julian Baggini suggests we should focus on 'real wealth' for citizens, which does not depend on GDP growth. Access is key: people do not need to own, but rather access things that enable them to live well. Technological advances and changes in social behavior enable us to make more efficient use of the assets that we already have. And focusing on access to the resources people need to live better lives could help reduce inequality.",
        "As far as it goes, this has much in common with proposals tabled by 'happiness' advocates. But it sets the bar far too low for what governments can and should be doing for their citizens.",
        "For example, it's not clear how a 'real wealth' economy would remedy the epidemic of mental ill-health that plagues our society. In Western countries, at least, poor mental health is more detrimental to well-being than poverty. Over and above a vastly improved provision of therapeutic mental healthcare, there are preventative measures for improving mental health that governments could and should adopt. The WHO recommends establishing institutions that facilitate community participation — educational programs and interventions that provide skills for promoting mental well-being. It says a lot, however, that the WHO feels the need to appeal to the economic benefits of improving mental health to persuade governments that the cost of taking proposed measures is justified. As long as the economy is their priority, governments need go no further than ensuring citizens' continued productivity.",
        "To demand that governments set the 'happiness' of citizens as their highest priority is to demand that they view citizens as ends in themselves.",
      ],
      questions: [
        {
          number: 51,
          stem: 'What does the passage say is the more recent thinking of economic growth?',
          options: [
            { key: 'A', text: 'It should be made sustainable.' },
            { key: 'B', text: 'It is vital to the future of humanity.' },
            { key: 'C', text: "It should be governments' chief concern." },
            { key: 'D', text: 'It is an indicator of government performance.' },
          ],
          answerKey: 'A',
        },
        {
          number: 52,
          stem: 'Why are some people opposed to the idea that governments should focus on happiness?',
          options: [
            { key: 'A', text: 'Governments cannot impose happiness on citizens.' },
            { key: 'B', text: "People's happiness is built upon their own endeavor." },
            { key: 'C', text: 'Happiness means different things to different people.' },
            { key: 'D', text: 'Happiness depends on sustainable economic growth.' },
          ],
          answerKey: 'C',
        },
        {
          number: 53,
          stem: 'What does philosopher Julian Baggini suggest governments do in a recently published article?',
          options: [
            { key: 'A', text: 'Try to reduce inequality between the rich and the poor.' },
            { key: 'B', text: 'Provide people with access to resources for a better life.' },
            { key: 'C', text: "Change people's behaviors to put social wealth to better use." },
            { key: 'D', text: "Make use of advanced technologies to improve people's lives." },
          ],
          answerKey: 'B',
        },
        {
          number: 54,
          stem: 'Why does the WHO feel the need to appeal to the economic benefits of improving mental health to justify its recommendations?',
          options: [
            { key: 'A', text: 'Mental health programs cannot be executed without GDP growth.' },
            { key: 'B', text: "Psychological interventions are conducive to people's well-being." },
            { key: 'C', text: "Poor mental health is detrimental to a nation's economic system." },
            { key: 'D', text: 'Governments still take economic development as their priority.' },
          ],
          answerKey: 'D',
        },
        {
          number: 55,
          stem: 'What message does the author try to convey at the end of the passage?',
          options: [
            { key: 'A', text: "Governments' goal should be prosperity-driven." },
            { key: 'B', text: "Governments' goal should be people-oriented." },
            { key: 'C', text: "Governments should consider citizens' views in decision-making." },
            { key: 'D', text: 'Governments should set sustained productivity as their top priority.' },
          ],
          answerKey: 'B',
        },
      ],
    },
  ],
};

// 修复上游四级 202512-1 HTML 中仔细阅读两篇文章正文均留空（<div class="passage"></div>）导致解析报错的问题
const EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES = {
  'cet4-202512-1': [
    {
      title: 'Passage One',
      paragraphs: [
        'All living organisms on Earth are exposed to a 24-hour day-night cycle. This cycle is the reason why people rest at night and are active during the day. Consequently, all human body functions also follow this daily rhythm, and the timing of behaviors like exercise or food intake can significantly influence your health. For example, eating at night can lead to weight gain over time because food intake at night leads to increased fat storage.',
        'Many drug targets in the body follow a 24-hour cycle, too. This means that the specific proteins a drug is designed to modify can react differently to the medicine over the course of a 24-hour time period. Because how the body responds to a drug can differ depending on the time it is taken, it logically follows that taking medicines at specific times could help increase their effectiveness and reduce unwanted side effects.',
        'When doctors prescribe medicine for people, they rarely consider the best time to take it. There are two main reasons for that oversight. First, many physicians are not aware that some drugs work better during a specific time of the day. And second, most drugs have not been studied for possible different effects during a 24-hour cycle. Therefore, patients are directed to take most drugs during the morning or evening primarily to ensure compliance.',
        'Over 50 years ago, researchers found that the cholesterol drug simvastatin is more effective at lowering cholesterol levels when taken at night rather than during the day. This is because the liver enzyme these drugs target is more active at night.',
        'Taking medicine at the wrong time can even cause harm. My colleagues and I wondered whether midazolam, the most common sedative used in surgical procedures worldwide, might interfere with the internal clock that protects the heart at night. Currently, there are no guidelines regarding when midazolam should be administered.',
        'More research is needed to determine the best times to administer treatments for different diseases. I believe taking drug timing into account could help make treatments more effective and help more people worldwide.',
      ],
    },
    {
      title: 'Passage Two',
      paragraphs: [
        'Katharine Abraham, an economics professor, was chatting with her hairdresser about retirement plans. The economist said she plans to continue working because she wants to. The hairdresser agreed but for a different reason: She needs the money.',
        'Both scenarios are contributing to a big increase in the number of people in the U.S. working into their 70s. Over the past 20 years, the share of Americans working in their 70s has risen from less than 10% to nearly 15%.',
        'In addition to people being healthier and living much longer, economists say that a combination of financial considerations such as years of slow rise in real wages and a shift away from traditional pensions in the private sector are some of the reasons people delay retirement. The decline of manufacturing and the increase in the number of people working in less labor-intensive occupations also has contributed to the trend, says Abraham, who researches work and retirement decisions of older Americans.',
        '“Which matters more depends on what your history up until that point has been in the type of work you’re doing,” Abraham says.',
        'The overall trend is hitting Americans of all different levels of educational attainment, although the percentages vary by category. The share of Americans with bachelor’s degrees who were working into their 70s reached nearly 20% in 2018. For those with a high school degree or less, the proportion of those working in their 70s had risen to around 10%, while those with some college education were in the middle at around 15%.',
        'Martin Neil Baily, an economist who is leading a research project on retirement security, notes that quitting a career can lead to feelings of isolation and loneliness, particularly for men. He suggests that many college-educated workers are choosing to stay in the labor force more for social benefits than for financial reasons. They’re also more likely to be in professional occupations where they tend to enjoy their work more.',
        'Workers in more physical jobs, meanwhile, may be more likely to look forward to retiring, Baily says, suggesting those who stay on are more likely doing so for financial reasons.',
      ],
    },
  ],
  'cet4-202512-2': [
    {
      title: 'Passage One',
      paragraphs: [
        "Junk food is now a staple of many Americans' diets. Advertising campaigns from the snack food companies, often featuring sports stars, send the message that we can neutralize any negative effects of consuming their products simply by getting more physical exercise. But recent studies show a lack of exercise is not to blame for rising obesity rates. Bad diets are.",
        'Interventions to help reduce junk food consumption are especially important for children and teenagers. Prevention is better than cure because obesity is so difficult to treat. Unfortunately, while health education has shown some success among young children, teens have been harder to reach.',
        "Now a large-scale study has tried an innovative approach to change teenagers' attitudes towards healthy eating, and the results are promising. The researchers argued that previous interventions have probably been unsuccessful because of a major flaw: they focused on a future, healthier you and assumed that this would be enough motivation for teenagers. In contrast, the new intervention cleverly exploits teenagers' instinct for rebelliousness and autonomy, and the value they place on social justice.",
        'To do this, researchers had students read an article on the food industry. It revealed a secret about the manipulative and deceptive strategies used to make junk food more addictive and characterize the products as healthy. The article also explained how advertising campaigns specifically target very young and poor people, causing harm for these vulnerable groups. Afterwards, the participants read a fictional survey of teens who wanted to “fight back against the companies by buying and eating less processed food”.',
        "After the intervention, participants associated healthy eating with autonomy and social justice. The teenagers also rated healthy eating as being more appealing. Importantly, there were also some promising effects of the new intervention on actual behavior. A day later the students were offered a choice of snacks and drinks in a seemingly unrelated context. The teens chose healthy snacks and drinks (such as fruit or water) more often over unhealthy options (like biscuits and soda). Apparently associating a healthy diet with teenagers' own values seems to be a promising avenue to prevent obesity.",
      ],
    },
    {
      title: 'Passage Two',
      paragraphs: [
        'Adults dream during REM (rapid eye movement) sleep and infants have loads of REM. So, it might be fair to assume that babies have tons of dreams.',
        'But scientists believe REM serves a completely different purpose for newborns and infants than dreaming. When babies are in REM, it allows their brain to develop pathways, connections, and eventually, learn languages.',
        "Since your baby doesn't dream at this stage of brain development, it's safe to assume babies do not have nightmares, either. Nightmares stem from exposure to trauma, an overactive imagination, and the normal stresses of everyday life.",
        'Are you wondering, what do babies dream about? Good question, but the answer is nothing!',
        'So, when do babies start dreaming? The general consensus is that they start dreaming around the age of two. Psychologist David Foulkes studies children (from very small kids to teens) to bring the secrets of their dreams to the light of day. In his lab, he lets kids fall asleep and then wakes them 3 times a night and asks them to describe what they recall.',
        "Foulkes' findings are unsurprising. Basically, little kids have little dreams. But exactly what kids see while dreaming depends on their age. As children develop and grow, their dreams do too.",
        "Dreams of very small kids are usually just snapshots, looking much more like a slideshow than a movie, when compared to the dreams of adults. They heavily feature animals and other familiar sights, like images of people eating. According to Foulkes, “Children's dream life... seems to be similar to their waking imagination and narration.”",
        "Kids ages 5–9 begin seeing moving images and characters in action. Dreams now include multiple events strung together, one after the other. They also start developing greater ability to remember dreams. Still, that's not always the case: When roused during REM sleep, 25% of the kids in Foulkes' studies had no recollection of dreaming, a trend that continues through age 9.",
        'So, if your baby seems to be in a stressful state while sleeping or is upset upon waking, there may be other factors at play.',
      ],
    },
  ],
};

function buildMatchingMarkdownSection(override) {
  const paraLines = override.paragraphs.map(p => `**${p.letter})** ${p.text}`);
  const qLines = override.questions.map(q => `**${q.number}.** ${q.statement}`);
  return [
    '### Section B · 段落匹配（36–45）',
    '',
    ...paraLines.flatMap(l => [l, '']),
    ...qLines.flatMap(l => [l, '']),
  ].join('\n');
}

function buildCarefulMarkdownSection(override) {
  const out = ['### Section C · 仔细阅读（46–55）', ''];
  for (const ps of override) {
    out.push(`#### ${ps.title}`, '');
    for (const para of ps.paragraphs) out.push(para, '');
    for (const q of ps.questions) {
      out.push(`**${q.number}.** ${q.stem}`, '');
      for (const opt of q.options) out.push(`- **${opt.key})** ${opt.text}`);
      out.push('');
    }
  }
  return out.join('\n');
}

function verifiedReadingAnswerFor(paperId, questionNo) {
  const entry = EXAM_VERIFIED_READING_ANSWERS[String(paperId || '').trim()];
  if (!entry || !Number.isInteger(questionNo)) return '';
  if (questionNo >= 26 && questionNo <= 35 && entry.banked?.length === 10) {
    return entry.banked[questionNo - 26] || '';
  }
  if (questionNo >= 36 && questionNo <= 45 && entry.matching?.length === 10) {
    return entry.matching[questionNo - 36] || '';
  }
  if (questionNo >= 46 && questionNo <= 55 && entry.careful?.length === 10) {
    return entry.careful[questionNo - 46] || '';
  }
  return '';
}

function buildSectionAnswerCalloutBlock(heading, calloutTitle, startNo, answersSeq) {
  const lines = ['| 题号 | 答案 |', '| --- | --- |'];
  const endNo = startNo + answersSeq.length - 1;
  for (let n = startNo; n <= endNo; n += 5) {
    const rowEnd = Math.min(n + 4, endNo);
    const row = [];
    for (let current = n; current <= rowEnd; current++) {
      row.push(`${current}. ${answersSeq[current - startNo]}`);
    }
    lines.push(`| ${n}–${rowEnd} | ${row.join(' · ')} |`);
  }
  return `### ${heading}\n\n${cet6Callout(calloutTitle, lines.join('\n'))}`;
}

function buildListeningAnswerCalloutBlock(answers25) {
  return buildSectionAnswerCalloutBlock('听力答案（1–25）', '展开听力答案', 1, answers25);
}

function patchVerifiedListeningAnswersInMarkdown(markdown, paperId) {
  if (typeof markdown !== 'string' || !markdown) {
    return { changed: false, content: markdown };
  }
  const id = String(paperId || '').trim();
  let next = markdown;
  let changed = false;

  const replaceBlock = (heading, calloutTitle, startNo, seq) => {
    if (!seq) return;
    const escapedHeading = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedTitle = calloutTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const blockRe = new RegExp(
      `### ${escapedHeading}\\s*\\n\\s*> \\[!check\\]- ${escapedTitle}\\n(?:>[^\\n]*(?:\\n|$))+`,
      'u'
    );
    const match = next.match(blockRe);
    if (!match) return;
    const expected = buildSectionAnswerCalloutBlock(heading, calloutTitle, startNo, seq);
    const trailingNewline = match[0].endsWith('\n') ? '\n' : '';
    const replacement = expected + trailingNewline;
    if (match[0] !== replacement) {
      next = next.replace(blockRe, () => replacement);
      changed = true;
    }
  };

  const listeningKey = EXAM_VERIFIED_LISTENING_ANSWERS[id];
  if (listeningKey && listeningKey.length === 25) {
    replaceBlock('听力答案（1–25）', '展开听力答案', 1, listeningKey);
  }
  const reading = EXAM_VERIFIED_READING_ANSWERS[id];
  if (reading) {
    if (reading.banked?.length === 10) {
      replaceBlock('选词填空答案（26–35）', '展开选词填空答案', 26, reading.banked);
    }
    if (reading.matching?.length === 10) {
      replaceBlock('段落匹配答案（36–45）', '展开段落匹配答案', 36, reading.matching);
    }
    if (reading.careful?.length === 10) {
      replaceBlock('仔细阅读答案（46–55）', '展开仔细阅读答案', 46, reading.careful);
    }
  }
  const bankedOverride = EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES[id];
  if (bankedOverride) {
    const secARe = /### Section A · 选词填空（26–35）[\s\S]*?(?=\n### Section B · 段落匹配)/u;
    const m = next.match(secARe);
    if (m) {
      const expectedSecA = buildBankedClozeMarkdownSection(bankedOverride);
      if (m[0] !== expectedSecA) {
        next = next.replace(secARe, () => expectedSecA);
        changed = true;
      }
    }
  }
  const matchingOverride = EXAM_VERIFIED_MATCHING_OVERRIDES[id];
  if (matchingOverride) {
    const secBRe = /### Section B · 段落匹配（36–45）[\s\S]*?(?=\n### Section C · 仔细阅读)/u;
    const m = next.match(secBRe);
    if (m) {
      const expectedSecB = buildMatchingMarkdownSection(matchingOverride);
      if (m[0] !== expectedSecB) {
        next = next.replace(secBRe, () => expectedSecB);
        changed = true;
      }
    }
  }
  const carefulOverride = EXAM_VERIFIED_CAREFUL_OVERRIDES[id];
  if (carefulOverride) {
    const secCRe = /### Section C · 仔细阅读（46–55）[\s\S]*?(?=\n## Part IV)/u;
    const m = next.match(secCRe);
    if (m) {
      const expectedSecC = buildCarefulMarkdownSection(carefulOverride);
      if (m[0] !== expectedSecC) {
        next = next.replace(secCRe, () => expectedSecC);
        changed = true;
      }
    }
  }
  // 顺手清理旧版下载笔记中的 3 类解析残留：假空格百分比（32%/35%）、Directions 泄漏、段落匹配尾部「如下。」
  const cleanedFakePct = next.replace(/\*\*〔(2[6-9]|3[0-5])〕\*\*%/gu, '$1%');
  if (cleanedFakePct !== next) {
    next = cleanedFakePct;
    changed = true;
  }
  const cleanedDirLeak = next.replace(
    /(### Section A · 选词填空（26–35）\n\n)(?:Directions:\s*)?(?:In this section[\s\S]{0,200}?)?(?:(?:you are required to\s+)?select\s+)?one word for each blank[\s\S]*?more than once\.\s*/iu,
    '$1'
  );
  if (cleanedDirLeak !== next) {
    next = cleanedDirLeak;
    changed = true;
  }
  const cleanedMatchingTail = next.replace(/(\*\*(?:3[6-9]|4[0-5])\.\*\*[^\n]*?)\s*(?:如下|点及论据|整涵盖论点与案例)[。.]?(?=(?:\s+\^[A-Za-z0-9_-]+)?\n)/gu, '$1');
  if (cleanedMatchingTail !== next) {
    next = cleanedMatchingTail;
    changed = true;
  }
  const cleanedListeningSecTail = next.replace(/(-\s*\*\*[A-D]\)\*\*[^\n]*?)\s+Section [ABC]\s+(?:Passages|Recordings|Long Conversations|Conversations|News Reports|Lectures(?:\s+or\s+Talks)?)(?:\s+Questions\s+\d+\s+(?:to|and)\s+\d+)?(?=\n)/giu, '$1');
  if (cleanedListeningSecTail !== next) {
    next = cleanedListeningSecTail;
    changed = true;
  }
  const cleanedTransFooter = next.replace(/\s*本资源根据\d{4}年\d{1,2}月[四六]级真题[（(]第[一二三123]套[）)]内容整理[\s\S]*?无商业用途[。.]?/gu, '');
  if (cleanedTransFooter !== next) {
    next = cleanedTransFooter;
    changed = true;
  }
  const cleanedOcrTypos = next.replace(/of your eO\s*>?\s*ssay\./gu, 'of your essay.').replace(/从周期开始/gu, '从周朝开始');
  if (cleanedOcrTypos !== next) {
    next = cleanedOcrTypos;
    changed = true;
  }
  // 顺手修复旧版下载笔记中 Section B 段落匹配被上游截断的 Q36–45 题干及末段尾部（以及被吞并的 P) 段）
  if (!matchingOverride) {
    const secBRe = /(### Section B · 段落匹配（36–45）\n\n)([\s\S]*?)(\n+### Section C · 仔细阅读)/u;
    const secBM = next.match(secBRe);
    if (secBM) {
      const blocks = secBM[2].trim().split(/\n\n+/u);
      const paraMeta = [];
      const qMeta = [];
      blocks.forEach((blk, idx) => {
        const trimmedBlk = blk.trim();
        const pm = trimmedBlk.match(/^\*\*([A-Z])\)\*\*\s+([\s\S]+)$/u);
        if (pm) {
          paraMeta.push({ idx, letter: pm[1], text: pm[2] });
          return;
        }
        const qm = trimmedBlk.match(/^\*\*(3[6-9]|4[0-5])\.\*\*\s+([\s\S]+?)(\s+\^[A-Za-z0-9_-]+)?$/u);
        if (qm) {
          qMeta.push({ idx, number: Number(qm[1]), statement: qm[2], blockIdSuffix: qm[3] || '' });
        }
      });
      if (paraMeta.length >= 5 && qMeta.length === 10) {
        const lastP = paraMeta[paraMeta.length - 1];
        const nextL = String.fromCharCode(lastP.letter.charCodeAt(0) + 1);
        const needsRepair =
          qMeta.some(q => !/[.!?"”’)\]]$/u.test(q.statement.trim())) ||
          (nextL <= 'Z' && new RegExp(`\\s+${nextL}\\)\\s+`, 'u').test(lastP.text)) ||
          /(?:如下|点及论据|整涵盖论点与案例)[。.]?\s*$/u.test(lastP.text);
        if (needsRepair) {
          const parasWork = paraMeta.map(p => ({ letter: p.letter, text: p.text }));
          const qsWork = qMeta.map(q => ({ number: q.number, statement: q.statement }));
          repairMatchingSection(parasWork, qsWork);
          const didChange =
            parasWork.length !== paraMeta.length ||
            parasWork.some((p, i) => !paraMeta[i] || p.text !== paraMeta[i].text) ||
            qsWork.some((q, i) => q.statement !== qMeta[i].statement);
          if (didChange) {
            const newBlocks = [...blocks];
            paraMeta.forEach((pm, i) => {
              newBlocks[pm.idx] = `**${parasWork[i].letter})** ${parasWork[i].text}`;
            });
            qMeta.forEach((qm, i) => {
              newBlocks[qm.idx] = `**${qm.number}.** ${qsWork[i].statement}${qm.blockIdSuffix}`;
            });
            if (parasWork.length > paraMeta.length) {
              const insertAfter = paraMeta[paraMeta.length - 1].idx;
              const extra = parasWork.slice(paraMeta.length).map(p => `**${p.letter})** ${p.text}`);
              newBlocks.splice(insertAfter + 1, 0, ...extra);
            }
            const rebuilt = secBM[1] + newBlocks.join('\n\n') + secBM[3];
            if (rebuilt !== secBM[0]) {
              next = next.replace(secBRe, () => rebuilt);
              changed = true;
            }
          }
        }
      }
    }
  }
  return { changed, content: next };
}

function cet6Text(value) {
  return (value || '').trim().replace(/\s+/gu, ' ').replace(/[&<]/g, char => char === '&' ? '&amp;' : '&lt;')
    .replace(/[\\`*_\[\]]/g, '\\$&');
}

function cet6PlainText(node) {
  return (node?.textContent || '').trim().replace(/\s+/gu, ' ');
}

function cet6Link(raw, base, extension) {
  try {
    const url = new URL(raw, base);
    if (
      url.origin === new URL(CET6_ORIGIN).origin &&
      (url.pathname.startsWith('/cet6/papers/') || url.pathname.startsWith('/cet4/papers/')) &&
      url.pathname.toLowerCase().endsWith(extension)
    ) {
      return url.href;
    }
  } catch {}
  return '';
}

function stripBankedDirectionsLeak(text) {
  return String(text || '').replace(
    /^(?:Directions:\s*)?(?:In this section[\s\S]{0,200}?)?(?:(?:you are required to\s+)?select\s+)?one word for each blank[\s\S]*?more than once\.\s*/iu,
    ''
  ).trim();
}

function replaceBankedBlanksMonotonic(blocks) {
  let expected = 26;
  const blankRe = /_{2,}\s*(2[6-9]|3[0-5])\s*_{2,}|\[\s*(2[6-9]|3[0-5])\s*\]|(2[6-9]|3[0-5])(?![\w%°])/gu;
  return blocks.map(body =>
    body.replace(blankRe, (full, under, bracketed, bare, offset) => {
      if (bare && offset > 0 && /[\w$£€−-]/u.test(body[offset - 1])) return full;
      const num = Number(under || bracketed || bare);
      if (num === expected && expected <= 35) {
        expected += 1;
        return '〔' + num + '〕';
      }
      return full;
    })
  );
}

function repairMatchingSection(paragraphs, questions) {
  const cleanTailNoise = s =>
    String(s || '')
      .replace(/\s*(?:如下|点及论据|整涵盖论点与案例)[。.]?\s*$/gu, '')
      .trim();

  for (const p of paragraphs) p.text = cleanTailNoise(p.text);
  for (const q of questions) q.statement = cleanTailNoise(q.statement);

  // 1. 拆分被上游吞并进最后一段的独立段落（如 cet4-202606-2、cet4-202312-2 中 O 段吞并 P) 段）
  while (paragraphs.length > 0) {
    const last = paragraphs[paragraphs.length - 1];
    const nextLetter = String.fromCharCode(last.letter.charCodeAt(0) + 1);
    if (nextLetter > 'Z') break;
    const splitRe = new RegExp(`\\s+${nextLetter}\\)\\s+`, 'u');
    const m = last.text.match(splitRe);
    if (!m || typeof m.index !== 'number' || m.index < 20) break;
    const before = last.text.slice(0, m.index).trim();
    const after = cleanTailNoise(last.text.slice(m.index + m[0].length));
    if (!before || !after) break;
    last.text = before;
    paragraphs.push({ letter: nextLetter, text: after });
  }

  // 2. 修复上游 PDF 切分 bug：被截断的 Q36–Q45 后半句按原序堆在最后一段末尾
  const truncQs = questions.filter(q => !/[.!?]["”’)]?$/u.test(q.statement));
  if (truncQs.length > 0 && paragraphs.length > 0) {
    const lastPara = paragraphs[paragraphs.length - 1];
    const raw = lastPara.text;
    const chunks = raw.replace(/([.!?]["”’)]?)\s+/gu, '$1\n').split('\n').filter(Boolean);
    const k = truncQs.length;
    if (chunks.length > k) {
      const tailChunks = chunks.slice(chunks.length - k);
      const allSentenceEnded = tailChunks.every(c => /[.!?]["”’)]?$/u.test(c));
      // 至少绝大多数残句以小写字母开头（或短结尾片段），确认不是正文正常句子
      const lowerCount = tailChunks.filter(c => /^[a-z]/u.test(c)).length;
      if (allSentenceEnded && lowerCount >= Math.max(1, Math.ceil(k * 0.6))) {
        lastPara.text = chunks.slice(0, chunks.length - k).join(' ').trim();
        for (let i = 0; i < k; i++) {
          const q = truncQs[i];
          const frag = tailChunks[i].trim();
          q.statement = q.statement.endsWith('-')
            ? `${q.statement}${frag}`
            : `${q.statement} ${frag}`;
        }
      }
    }
  }
}

function cet6Prose(node, { chinese = false, blanks = false, paragraphs = false, raw = false } = {}) {
  const lines = (node?.textContent || '').trim().split(/\r?\n/u).map(line => line.trim());
  const blocks = [];
  let block = [];
  for (const line of lines) {
    if (!line) {
      if (block.length) blocks.push(block.join(chinese ? '' : ' '));
      block = [];
      continue;
    }
    block.push(line);
    if (paragraphs && line.length < 66 && /[.!?。！？]["”’）)]?$/u.test(line)) {
      blocks.push(block.join(chinese ? '' : ' '));
      block = [];
    }
  }
  if (block.length) blocks.push(block.join(chinese ? '' : ' '));
  let cleanedBlocks = blocks;
  if (blanks) {
    const joined = stripBankedDirectionsLeak(blocks.join('\n\n'));
    cleanedBlocks = replaceBankedBlanksMonotonic(joined.split('\n\n').filter(Boolean));
  }
  return cleanedBlocks.map(body => {
    if (raw) return body;
    if (!blanks) return cet6Text(body);
    return cet6Text(body).replace(/〔(\d+)〕/g, '**〔$1〕**');
  }).join('\n\n');
}

function cet6Callout(title, markdown) {
  return '> [!check]- ' + title + '\n' + markdown.split('\n').map(line => line ? '> ' + line : '>').join('\n');
}

function parseCet6HtmlDom(html) {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(String(html || ''), 'text/html');
  }
  throw new Error('当前运行环境缺少 HTML 解析器。');
}

function parseCet6PaperStructured(paper, html) {
  const root = parseCet6HtmlDom(html);
  const sections = ['writing', 'listening', 'banked', 'matching', 'careful', 'translation']
    .map(id => root.querySelector('section#' + id));
  if (sections.some(section => !section)) throw new Error('来源页面缺少试卷分节。');
  const [writing, listening, banked, matching, careful, translation] = sections;
  const assets = [...root.querySelectorAll('.topbar a[download]')].map(link => link.getAttribute('href'));
  const pdfs = assets.map(href => cet6Link(href, paper.url, '.pdf')).filter(Boolean);
  const audioTagSrc = root.querySelector('audio source[src], audio[src]')?.getAttribute('src') || '';
  const audio = assets.map(href => cet6Link(href, paper.url, '.mp3')).find(Boolean)
    || (audioTagSrc ? cet6Link(audioTagSrc, paper.url, '.mp3') : '')
    || '';

  const answers = new Map();
  const explanations = new Map();
  const sectionDirections = new Map();

  const record = (node, min, max, letters) => {
    const n = Number(node.dataset.no);
    const rawAnswer = node.dataset.ans?.trim() || '';
    const verifiedOverride = min === 1
      ? verifiedListeningAnswerFor(paper?.id, n)
      : verifiedReadingAnswerFor(paper?.id, n);
    const answer = verifiedOverride || rawAnswer;
    if (!Number.isInteger(n) || n < min || n > max || answers.has(n) || (answer && (answer.length !== 1 || !letters.includes(answer)))) {
      throw new Error('来源的题号或答案无法校验。');
    }
    answers.set(n, answer || 'A');
    const expPlain = cet6PlainText(node.querySelector('.explain'));
    if (expPlain) explanations.set(n, expPlain);
    return n;
  };

  const parseChoiceQuestion = (node, min, max) => {
    const n = record(node, min, max, 'ABCD');
    const options = [];
    for (const label of node.querySelectorAll('label.opt')) {
      const key = label.dataset.key;
      let body = cet6PlainText(label.querySelector('.otext'));
      const followingDirections = min === 1 && body.match(/\s+Section ([ABC]) Directions:\s+(.+)$/u);
      if (followingDirections) {
        sectionDirections.set(followingDirections[1], followingDirections[2]);
        body = body.slice(0, followingDirections.index).trim();
      }
      if (min === 1) {
        body = body
          .replace(/\s*📢[\s\S]*$/u, '')
          .replace(/\s+Section [ABC]\s+(?:Passages|Recordings|Long Conversations|Conversations|News Reports|Lectures(?:\s+or\s+Talks)?)(?:\s+Questions\s+\d+\s+(?:to|and)\s+\d+)?\s*$/iu, '')
          .replace(/\s+Questions\s+\d+\s+(?:to|and)\s+\d+\s*$/iu, '')
          .trim();
      }
      if (key && body) options.push({ key, text: body });
    }
    if (options.length !== 4 || [...'ABCD'].some(letter => !options.some(o => o.key === letter))) {
      throw new Error('第 ' + n + ' 题缺少选项。');
    }
    const stem = cet6PlainText(node.querySelector('.stem'));
    if (min === 46 && !stem) throw new Error('第 ' + n + ' 题缺少题干。');
    return {
      number: n,
      blockId: `cet6-${paper.id}-q${n}`,
      stem,
      options: ['A', 'B', 'C', 'D'].map(k => options.find(o => o.key === k)),
      answerKey: answers.get(n) || 'A',
      explanation: explanations.get(n) || undefined,
    };
  };

  const writingPrompt = cet6Prose(writing.querySelector('.passage'), { raw: true, paragraphs: true })
    .replace(/of your eO\s*ssay\./gu, 'of your essay.');
  const sourceZh = cet6Prose(translation.querySelector('.passage'), { chinese: true, raw: true, paragraphs: true })
    .replace(/\s*本资源根据\d{4}年\d{1,2}月[四六]级真题[（(]第[一二三123]套[）)]内容整理[\s\S]*?无商业用途[。.]?/gu, '')
    .replace(/从周期开始/gu, '从周朝开始')
    .trim();
  if (!writingPrompt) throw new Error('来源缺少写作题。');
  if (!sourceZh) throw new Error('来源缺少翻译题。');

  const isCet4 = paper?.examLevel === 'cet4' || String(paper?.id || '').startsWith('cet4-');
  const sectionTitles = isCet4
    ? { A: '新闻报道', B: '长对话', C: '短文理解' }
    : { A: '长对话', B: '短文理解', C: '讲座或讲话' };
  const inferListeningSection = (firstQNo, fallback = 'A') => {
    if (!Number.isFinite(firstQNo)) return fallback;
    if (isCet4) return firstQNo <= 7 ? 'A' : firstQNo <= 15 ? 'B' : 'C';
    return firstQNo <= 8 ? 'A' : firstQNo <= 15 ? 'B' : 'C';
  };
  const formatClipClock = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '';
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  /**
   * @type {Array<{
   *   id: string,
   *   section: string,
   *   _explicitSection?: boolean,
   *   sectionLabel: string,
   *   title: string,
   *   questionRange: string,
   *   startSec?: number,
   *   endSec?: number,
   *   speechStartSec?: number,
   *   speechEndSec?: number,
   *   questionsAudioStartSec?: number,
   *   timeRangeLabel?: string,
   *   directions?: string,
   *   timestampLevel: string,
   *   hasTimestamps: boolean,
   *   segments: any[],
   *   questions: any[],
   * }>}
   */
  const listeningGroups = [];
  /** @type {(typeof listeningGroups)[number] | null} */
  let currentGroup = null;
  for (const child of listening.children) {
    if (child.matches('h3.grp')) {
      const segBtn = child.querySelector('button.segplay[data-start][data-end], [data-start][data-end]');
      const parsedStart = segBtn ? Number(segBtn.getAttribute('data-start')) : NaN;
      const parsedEnd = segBtn ? Number(segBtn.getAttribute('data-end')) : NaN;
      const hasClipRange = Number.isFinite(parsedStart) && Number.isFinite(parsedEnd) && parsedEnd > parsedStart;
      const startSec = hasClipRange ? parsedStart : undefined;
      const endSec = hasClipRange ? parsedEnd : undefined;
      const timeRangeLabel = hasClipRange ? `${formatClipClock(parsedStart)}–${formatClipClock(parsedEnd)}` : undefined;
      const heading = child.cloneNode(true);
      if (heading instanceof Element) {
        heading.querySelectorAll('button').forEach(btn => btn.remove());
      }
      const rawName = cet6PlainText(heading);
      const secMatch = rawName.match(/^Section ([ABC])\b/u);
      const explicitSec = secMatch?.[1] || '';
      const qRangeMatch = rawName.match(/Questions?\s+(\d+)/iu);
      const sec = explicitSec || inferListeningSection(qRangeMatch ? Number(qRangeMatch[1]) : NaN, 'A');
      const shortTitle = rawName.replace(/^Section [ABC]\s*·\s*[^·]+·\s*/u, '').trim() || rawName;
      currentGroup = {
        id: `${paper.id}-grp-${listeningGroups.length + 1}`,
        section: sec,
        _explicitSection: Boolean(explicitSec),
        sectionLabel: `Section ${sec} · ${sectionTitles[sec] || '听力'}`,
        title: shortTitle,
        questionRange: '',
        startSec,
        endSec,
        timeRangeLabel,
        directions: undefined,
        timestampLevel: hasClipRange ? 'paragraph' : 'none',
        hasTimestamps: hasClipRange,
        segments: [],
        questions: [],
      };
      listeningGroups.push(currentGroup);
    } else if (child.matches('.q')) {
      const q = parseChoiceQuestion(child, 1, 25);
      if (!currentGroup) {
        currentGroup = {
          id: `${paper.id}-grp-1`,
          section: 'A',
          sectionLabel: 'Section A · 长对话',
          title: 'Questions 1 to 4',
          questionRange: '1–4 题',
          timestampLevel: 'none',
          hasTimestamps: false,
          segments: [],
          questions: [],
        };
        listeningGroups.push(currentGroup);
      }
      currentGroup.questions.push(q);
    }
  }
  const clipOverrides = CET6_GROUP_CLIP_OVERRIDES[paper.id];
  listeningGroups.forEach((grp, idx) => {
    if (clipOverrides && Array.isArray(clipOverrides[idx])) {
      const [ovStart, ovEnd, ovSpStart, ovSpEnd] = clipOverrides[idx];
      grp.startSec = ovStart;
      grp.endSec = ovEnd;
      grp.speechStartSec = ovSpStart;
      grp.speechEndSec = ovSpEnd;
      grp.questionsAudioStartSec = ovSpEnd;
      grp.timeRangeLabel = `${formatClipClock(ovStart)}–${formatClipClock(ovEnd)}`;
      grp.timestampLevel = 'paragraph';
      grp.hasTimestamps = true;
    }
    if (grp.questions.length) {
      const firstNo = grp.questions[0].number;
      const lastNo = grp.questions[grp.questions.length - 1].number;
      grp.questionRange = `${firstNo}–${lastNo} 题`;
      if (!grp._explicitSection) {
        grp.section = inferListeningSection(firstNo, grp.section);
        grp.sectionLabel = `Section ${grp.section} · ${sectionTitles[grp.section] || '听力'}`;
      }
    }
    delete grp._explicitSection;
    if (sectionDirections.has(grp.section) && !listeningGroups.some(g => g.section === grp.section && g.directions)) {
      grp.directions = sectionDirections.get(grp.section);
    }
  });

  // 选词填空
  const bankedOverride = EXAM_VERIFIED_BANKED_CLOZE_OVERRIDES[paper.id];
  let bankedPassage = '';
  let wordBank = [];
  const bankedQuestions = [];
  if (bankedOverride) {
    bankedPassage = bankedOverride.paragraphs.join('\n\n');
    wordBank = bankedOverride.wordBank.map(w => ({ ...w }));
    for (let i = 0; i < 10; i++) {
      const n = 26 + i;
      const ansKey = bankedOverride.answers[i] || 'A';
      answers.set(n, ansKey);
      bankedQuestions.push({
        number: n,
        blockId: `cet6-${paper.id}-q${n}`,
        answerKey: ansKey,
        answerWord: wordBank.find(w => w.key === ansKey)?.word || ansKey,
        explanation: undefined,
      });
    }
  } else {
    bankedPassage = cet6Prose(banked.querySelector('.passage'), { blanks: true, paragraphs: true, raw: true });
    if (!bankedPassage) throw new Error('来源缺少选词填空文章。');
    wordBank = [...banked.querySelectorAll('.wbitem')].map(item => {
      const key = item.querySelector('b')?.textContent.trim() || '';
      const word = item.textContent.slice(key.length).trim();
      return { key, word };
    });
    if (wordBank.length !== 15 || wordBank.map(w => w.key).join('') !== 'ABCDEFGHIJKLMNO') {
      throw new Error('来源缺少完整的选词列表。');
    }
    for (const blank of banked.querySelectorAll('.blank')) {
      const n = record(blank, 26, 35, 'ABCDEFGHIJKLMNO');
      const ansKey = answers.get(n) || 'A';
      bankedQuestions.push({
        number: n,
        blockId: `cet6-${paper.id}-q${n}`,
        answerKey: ansKey,
        answerWord: wordBank.find(w => w.key === ansKey)?.word || ansKey,
        explanation: explanations.get(n),
      });
    }
  }

  // 段落匹配
  const matchingOverride = EXAM_VERIFIED_MATCHING_OVERRIDES[paper.id];
  let matchingParagraphs = [];
  let matchingQuestions = [];
  if (matchingOverride) {
    matchingParagraphs = matchingOverride.paragraphs.map(p => ({ ...p }));
    matchingQuestions = matchingOverride.questions.map(q => {
      answers.set(q.number, q.answerKey);
      return {
        number: q.number,
        blockId: `cet6-${paper.id}-q${q.number}`,
        statement: q.statement,
        answerKey: q.answerKey,
        explanation: undefined,
      };
    });
  } else {
    matchingParagraphs = [...matching.querySelectorAll('.para')].map(para => {
      const letter = para.querySelector('.pkey')?.textContent.trim()
        || (para instanceof HTMLElement ? para.dataset.key : para.getAttribute('data-key'))
        || '';
      const text = cet6PlainText(para).slice(letter.length).trim();
      if (!/^[A-Z]$/.test(letter) || !text) throw new Error('来源有段落编号缺失。');
      return { letter, text };
    });
    if (!matchingParagraphs.length) throw new Error('来源缺少匹配段落。');
    matchingQuestions = [...matching.querySelectorAll('.mstmt')].map(node => {
      const n = record(node, 36, 45, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
      const head = node.querySelector('.qhead')?.cloneNode(true);
      if (head instanceof Element) head.querySelector('.qno')?.remove();
      const statement = cet6PlainText(head);
      if (!statement) throw new Error('来源缺少匹配题干。');
      return {
        number: n,
        blockId: `cet6-${paper.id}-q${n}`,
        statement,
        answerKey: answers.get(n) || 'A',
        explanation: explanations.get(n),
      };
    });
    repairMatchingSection(matchingParagraphs, matchingQuestions);
  }

  // 仔细阅读
  const carefulOverride = EXAM_VERIFIED_CAREFUL_OVERRIDES[paper.id];
  const carefulPassageOverride = EXAM_VERIFIED_CAREFUL_PASSAGE_OVERRIDES[paper.id];
  let carefulPassages = [];
  if (carefulOverride) {
    carefulPassages = carefulOverride.map((ps, idx) => ({
      id: `${paper.id}-passage-${idx + 1}`,
      title: ps.title,
      paragraphs: [...ps.paragraphs],
      questions: ps.questions.map(q => {
        answers.set(q.number, q.answerKey);
        return {
          number: q.number,
          blockId: `cet6-${paper.id}-q${q.number}`,
          stem: q.stem,
          options: q.options.map(o => ({ ...o })),
          answerKey: q.answerKey,
          explanation: undefined,
        };
      }),
    }));
  } else if (carefulPassageOverride) {
    const allCarefulQs = [...careful.querySelectorAll('.q')].map(qNode => parseChoiceQuestion(qNode, 46, 55));
    carefulPassages = carefulPassageOverride.map((ps, idx) => ({
      id: `${paper.id}-passage-${idx + 1}`,
      title: ps.title,
      paragraphs: [...ps.paragraphs],
      questions: allCarefulQs.filter(q => (idx === 0 ? q.number <= 50 : q.number >= 51)),
    }));
  } else {
    const carefulPassagesNodes = [...careful.querySelectorAll('.careful-passage')];
    if (carefulPassagesNodes.length !== 2) throw new Error('来源缺少仔细阅读文章。');
    carefulPassages = carefulPassagesNodes.map((passageNode, idx) => {
      const pTitle = cet6PlainText(passageNode.querySelector('h3')) || `Passage ${idx + 1}`;
      const pBody = cet6Prose(passageNode.querySelector('.passage'), { paragraphs: true, raw: true });
      if (!pBody) throw new Error('来源缺少仔细阅读文章。');
      const qs = [...passageNode.querySelectorAll('.q')].map(qNode => parseChoiceQuestion(qNode, 46, 55));
      return {
        id: `${paper.id}-passage-${idx + 1}`,
        title: pTitle,
        paragraphs: pBody.split('\n\n').filter(Boolean),
        questions: qs,
      };
    });
  }

  if (answers.size !== 55) {
    throw new Error(`来源只提供了 ${answers.size} 道可核验的客观题，已保留下载入口。`);
  }

  const fallbackRef = CET6_REFERENCE_FALLBACKS[paper.id];
  const writingRef = writing.querySelector('pre.rubrictxt')?.textContent.trim() || fallbackRef?.writing || undefined;
  const translationRef = translation.querySelector('pre.rubrictxt')?.textContent.trim() || fallbackRef?.translation || undefined;

  /** @type {Array<[number, number, string]>} */
  const answerRanges = [
    [1, 25, '听力'],
    [26, 35, '选词填空'],
    [36, 45, '段落匹配'],
    [46, 55, '仔细阅读'],
  ];
  const answerSummaryRows = answerRanges.map(([start, end, sectionLabel]) => {
    const items = [];
    for (let i = Number(start); i <= Number(end); i++) items.push(`${i}.${answers.get(i)}`);
    return {
      sectionLabel,
      rangeLabel: `${start}–${end}`,
      answersText: items.join('  '),
    };
  });

  return {
    paperId: paper.id,
    title: paper.title,
    session: paper.session,
    setLabel: `第 ${paper.set} 套`,
    sourceLabel: '南京大学六级历年真题自测库',
    sourceUrl: paper.url,
    pdfs,
    audioUrl: audio,
    audioStatus: audio ? 'link_only' : 'no_audio',
    writing: {
      directions: 'Directions: For this part, you are allowed 30 minutes to write an essay.',
      prompt: writingPrompt,
      blockId: `cet6-${paper.id}-writing`,
      sampleEssay: writingRef,
    },
    listening: {
      directions: 'Directions: In this section, you will hear long conversations, passages, and lectures or talks.',
      summary: audio ? '支持在线直接播放或下载离线音频，提供盲听自查与错题复盘。' : '当前套卷未附独立在线音频链接。',
      groups: listeningGroups,
    },
    bankedCloze: {
      directions: 'Directions: Fill in the blanks in the following passage by selecting suitable words from the word bank.',
      paragraphsWithBlanks: bankedPassage.split('\n\n').filter(Boolean),
      wordBank,
      questions: bankedQuestions,
    },
    matching: {
      directions: 'Directions: Match each statement with the paragraph from which the information is derived.',
      paragraphs: matchingParagraphs,
      questions: matchingQuestions,
    },
    carefulReading: {
      directions: 'Directions: Read the passages carefully and choose the best answer to each question.',
      passages: carefulPassages,
    },
    translation: {
      directions: 'Directions: For this part, you are allowed 30 minutes to translate a passage from Chinese into English.',
      blockId: `cet6-${paper.id}-translation`,
      sourceZh,
      referenceEn: translationRef,
    },
    answers,
    explanations,
    answerSummaryRows,
  };
}

function hydrateBundledOfficialDoc(paper, raw) {
  if (!paper || !raw || typeof raw !== 'object') return null;
  const doc = JSON.parse(JSON.stringify(raw));
  doc.paperId = paper.id;
  doc.title = paper.title;
  doc.session = paper.session;
  doc.setLabel = `第 ${paper.set} 套`;
  if (!doc.sourceUrl) doc.sourceUrl = paper.url;
  const answersMap = new Map();
  if (raw.answers && typeof raw.answers === 'object') {
    for (const [k, v] of Object.entries(raw.answers)) {
      const n = Number(k);
      if (Number.isInteger(n) && v) answersMap.set(n, String(v));
    }
  }
  const explanationsMap = new Map();
  if (raw.explanations && typeof raw.explanations === 'object') {
    for (const [k, v] of Object.entries(raw.explanations)) {
      const n = Number(k);
      if (Number.isInteger(n) && v) explanationsMap.set(n, String(v));
    }
  }
  const formatClipClock = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '';
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  const clipOverrides = typeof CET6_GROUP_CLIP_OVERRIDES !== 'undefined' ? CET6_GROUP_CLIP_OVERRIDES[paper.id] : null;
  if (Array.isArray(doc.listening?.groups)) {
    doc.listening.groups.forEach((grp, idx) => {
      if (clipOverrides && Array.isArray(clipOverrides[idx])) {
        const [ovStart, ovEnd, ovSpStart, ovSpEnd] = clipOverrides[idx];
        grp.startSec = ovStart;
        grp.endSec = ovEnd;
        grp.speechStartSec = ovSpStart;
        grp.speechEndSec = ovSpEnd;
        grp.questionsAudioStartSec = ovSpEnd;
        grp.timeRangeLabel = `${formatClipClock(ovStart)}–${formatClipClock(ovEnd)}`;
        grp.timestampLevel = 'paragraph';
        grp.hasTimestamps = true;
      }
      if (!Array.isArray(grp.segments)) grp.segments = [];
      for (const q of grp.questions || []) {
        const verified = verifiedListeningAnswerFor(paper.id, q.number);
        if (verified) {
          q.answerKey = verified;
          answersMap.set(q.number, verified);
        } else if (q.answerKey && !answersMap.has(q.number)) {
          answersMap.set(q.number, q.answerKey);
        }
      }
    });
  }
  for (const q of doc.bankedCloze?.questions || []) {
    if (q.answerKey && !answersMap.has(q.number)) answersMap.set(q.number, q.answerKey);
  }
  for (const q of doc.matching?.questions || []) {
    if (q.answerKey && !answersMap.has(q.number)) answersMap.set(q.number, q.answerKey);
  }
  for (const p of doc.carefulReading?.passages || []) {
    for (const q of p.questions || []) {
      if (q.answerKey && !answersMap.has(q.number)) answersMap.set(q.number, q.answerKey);
    }
  }
  doc.answers = answersMap;
  doc.explanations = explanationsMap;
  /** @type {Array<[number, number, string]>} */
  const answerRanges = [
    [1, 25, '听力'],
    [26, 35, '选词填空'],
    [36, 45, '段落匹配'],
    [46, 55, '仔细阅读'],
  ];
  doc.answerSummaryRows = answerRanges.map(([start, end, sectionLabel]) => {
    const items = [];
    for (let i = Number(start); i <= Number(end); i++) items.push(`${i}.${answersMap.get(i) || ''}`);
    return { sectionLabel, rangeLabel: `${start}–${end}`, answersText: items.join('  ') };
  });
  return doc;
}

function formatCet6PaperFromDoc(paper, doc) {
  const isCet4 = paper?.examLevel === 'cet4' || String(paper?.id || '').startsWith('cet4-');
  const levelLabel = isCet4 ? '四级' : '六级';
  const links = [
    paper.url && `[在线题源](<${paper.url}>)`,
    doc.pdfs?.[0] && `[试卷 PDF](<${doc.pdfs[0]}>)`,
    doc.pdfs?.[1] && `[答案解析 PDF](<${doc.pdfs[1]}>)`,
    doc.audioUrl && `[听力 MP3](<${doc.audioUrl}>)`,
  ].filter(Boolean);

  const out = [
    `# ${paper.title}`,
    `资料已按官方${levelLabel}真题册（第 ${paper.set} 套）逐题核对整理，供学习使用。`,
    links.join(' · '),
    '**试题**　[[#Part I · 写作|写作]] · [[#Part II · 听力|听力]] · [[#Part III · 阅读|阅读]] · [[#Part IV · 翻译|翻译]]\n\n' +
      '**对照**　[[#听力材料]] · [[#参考答案]]',
    '## Part I · 写作',
    '> ' + doc.writing.prompt.split('\n').map(cet6Text).join('\n> ') + ` ^${doc.writing.blockId}`,
    '## Part II · 听力',
  ];

  let lastSec = '';
  for (const grp of doc.listening.groups) {
    if (grp.section !== lastSec) {
      out.push(`### ${grp.sectionLabel}`);
      if (grp.directions) out.push('> **Directions**\n>\n> ' + cet6Text(grp.directions));
      lastSec = grp.section;
    }
    out.push(`#### ${cet6Text(grp.title)}（${grp.questionRange}）`);
    for (const q of grp.questions) {
      out.push(
        `**${q.number}.**${q.stem ? ' ' + cet6Text(q.stem) : ''} ^${q.blockId}`,
        q.options.map(o => `- **${o.key})** ${cet6Text(o.text)}`).join('\n')
      );
    }
  }

  out.push(
    '## Part III · 阅读',
    '### Section A · 选词填空（26–35）',
    doc.bankedCloze.paragraphsWithBlanks
      .map(p => cet6Text(p).replace(/〔(\d+)〕/g, '**〔$1〕**'))
      .join('\n\n'),
    '#### 备选词'
  );
  const wb = doc.bankedCloze.wordBank;
  out.push([
    '| A–E | F–J | K–O |',
    '| --- | --- | --- |',
    ...[0, 1, 2, 3, 4].map(idx =>
      '| ' + [idx, idx + 5, idx + 10].map(i => `**${wb[i].key})** ${cet6Text(wb[i].word).replace(/\|/g, '\\|')}`).join(' | ') + ' |'
    ),
  ].join('\n'));
  out.push(
    doc.bankedCloze.questions
      .map(q => `- **〔${q.number}〕** 作答区 ^${q.blockId}`)
      .join('\n')
  );

  out.push('### Section B · 段落匹配（36–45）');
  for (const para of doc.matching.paragraphs) {
    out.push(`**${para.letter})** ${cet6Text(para.text)}`);
  }
  for (const mq of doc.matching.questions) {
    out.push(`**${mq.number}.** ${cet6Text(mq.statement)} ^${mq.blockId}`);
  }

  out.push('### Section C · 仔细阅读（46–55）');
  for (const p of doc.carefulReading.passages) {
    out.push(`#### ${cet6Text(p.title)}`, p.paragraphs.map(cet6Text).join('\n\n'));
    for (const q of p.questions) {
      out.push(
        `**${q.number}.** ${cet6Text(q.stem)} ^${q.blockId}`,
        q.options.map(o => `- **${o.key})** ${cet6Text(o.text)}`).join('\n')
      );
    }
  }

  out.push(
    '## Part IV · 翻译',
    '### 中文原文',
    cet6Text(doc.translation.sourceZh) + ` ^${doc.translation.blockId}`,
    '## 听力材料',
    doc.audioUrl ? `[播放或下载来源听力 MP3](<${doc.audioUrl}>)` : '来源未附独立听力音频链接。',
    '可在词屿扩展的「题库 → 听力自查」中直接在线播放音频、盲听自查或粘贴补充双语原文。',
    '## 参考答案'
  );

  /** @type {Array<[number, number, string]>} */
  const ranges = [[1, 25, '听力'], [26, 35, '选词填空'], [36, 45, '段落匹配'], [46, 55, '仔细阅读']];
  for (const [start, end, label] of ranges) {
    const lines = ['| 题号 | 答案 |', '| --- | --- |'];
    for (let n = Number(start); n <= Number(end); n += 5) {
      const rowEnd = Math.min(n + 4, Number(end));
      const row = [];
      for (let current = n; current <= rowEnd; current++) row.push(`${current}. ${doc.answers.get(current)}`);
      lines.push(`| ${n}–${rowEnd} | ${row.join(' · ')} |`);
    }
    out.push(`### ${label}答案（${start}–${end}）`, cet6Callout('展开' + label + '答案', lines.join('\n')));
  }

  if (doc.explanations.size) {
    const expEntries = [...doc.explanations.entries()].sort((a, b) => a[0] - b[0]);
    out.push(
      cet6Callout(
        '展开客观题解析',
        expEntries.map(([num, body]) => `**${num}.** ${cet6Text(body)}`).join('\n\n')
      )
    );
  }
  if (doc.writing.sampleEssay) {
    out.push(
      '### 写作参考',
      cet6Callout(
        '展开写作参考',
        doc.writing.sampleEssay.split(/\n\s*\n/u).map(b => b.split('\n').map(cet6Text).join('  \n')).join('\n\n')
      )
    );
  }
  if (doc.translation.referenceEn) {
    out.push(
      '### 翻译参考',
      cet6Callout(
        '展开翻译参考',
        doc.translation.referenceEn.split(/\n\s*\n/u).map(b => b.split('\n').map(cet6Text).join('  \n')).join('\n\n')
      )
    );
  }

  return out.join('\n\n') + '\n';
}

function formatCet6Paper(paper, html) {
  return formatCet6PaperFromDoc(paper, parseCet6PaperStructured(paper, html));
}

function detectTranscriptGroupIndex(headingLine, isCet4 = false) {
  const h = String(headingLine || '').replace(/^#+\s*/u, '').trim();
  if (!h) return -1;
  if (isCet4) {
    if (/Questions?\s*1\s*[-–—to]+\s*2\b|News\s*Report\s*(?:1|One)\b|新闻(?:报道)?\s*[一1]/iu.test(h)) return 0;
    if (/Questions?\s*3\s*[-–—to]+\s*4\b|News\s*Report\s*(?:2|Two)\b|新闻(?:报道)?\s*[二2]/iu.test(h)) return 1;
    if (/Questions?\s*5\s*[-–—to]+\s*7\b|News\s*Report\s*(?:3|Three)\b|新闻(?:报道)?\s*[三3]/iu.test(h)) return 2;
    if (/Questions?\s*8\s*[-–—to]+\s*11\b|Conversation\s*(?:1|One)\b|长对话\s*[一1]/iu.test(h)) return 3;
    if (/Questions?\s*12\s*[-–—to]+\s*15\b|Conversation\s*(?:2|Two)\b|长对话\s*[二2]/iu.test(h)) return 4;
    if (/Questions?\s*16\s*[-–—to]+\s*18\b|Passage\s*(?:1|One)\b|短文\s*[一1]/iu.test(h)) return 5;
    if (/Questions?\s*19\s*[-–—to]+\s*21\b|Passage\s*(?:2|Two)\b|短文\s*[二2]/iu.test(h)) return 6;
    if (/Questions?\s*22\s*[-–—to]+\s*25\b|Passage\s*(?:3|Three)\b|短文\s*[三3]/iu.test(h)) return 7;
    return -1;
  }
  if (/Questions?\s*1\s*[-–—to]+\s*4\b|Conversation\s*(?:1|One)\b|长对话\s*[一1]/iu.test(h)) return 0;
  if (/Questions?\s*5\s*[-–—to]+\s*8\b|Conversation\s*(?:2|Two)\b|长对话\s*[二2]/iu.test(h)) return 1;
  if (/Questions?\s*9\s*[-–—to]+\s*11\b|Passage\s*(?:1|One)\b|短文\s*[一1]/iu.test(h)) return 2;
  if (/Questions?\s*12\s*[-–—to]+\s*15\b|Passage\s*(?:2|Two)\b|短文\s*[二2]/iu.test(h)) return 3;
  if (/Questions?\s*16\s*[-–—to]+\s*18\b|Recording\s*(?:1|One)\b|Lecture\s*(?:1|One)\b|讲座\s*[一1]/iu.test(h)) return 4;
  if (/Questions?\s*19\s*[-–—to]+\s*21\b|Recording\s*(?:2|Two)\b|Lecture\s*(?:2|Two)\b|讲座\s*[二2]/iu.test(h)) return 5;
  if (/Questions?\s*22\s*[-–—to]+\s*25\b|Recording\s*(?:3|Three)\b|Lecture\s*(?:3|Three)\b|讲座\s*[三3]/iu.test(h)) return 6;
  return -1;
}

function parseTranscriptMarkdownIntoSegments(rawMarkdown, paperId, questionRangeNums = []) {
  const isCet4 = String(paperId || '').startsWith('cet4-');
  const cleaned = (rawMarkdown || '')
    .replace(/^---[\s\S]*?---\n*/u, '')
    .replace(/^#\s+.+$/gmu, '')
    .trim();
  if (!cleaned) return { segments: [], groupedSegments: null, timestampLevel: 'none' };

  const blocks = cleaned.split(/\n\s*\n+/u).map(b => b.trim()).filter(Boolean);
  const segments = [];
  const groupedSegments = new Map();
  const spokenQuestions = [];
  const groupedQuestions = new Map();
  let currentGroupIdx = -1;
  let hasExplicitGroups = false;
  let hasParagraphTs = false;
  let inQuestionsBlock = false;
  let segSeq = 0;
  let groupSegSeq = 0;

  blocks.forEach(block => {
    if (
      block.startsWith('> [!info]') ||
      block.startsWith('> [!check]') ||
      block.startsWith('| ') ||
      /^-{3,}$/u.test(block) ||
      /^(?:\[\[#[^\]]+\]\](?:\s*[·•|]\s*)?)+$/u.test(block) ||
      /^\*\*对应试卷\*\*/u.test(block) ||
      /^_（当前在线题源未内置独立听力文字稿/.test(block)
    ) return;
    const rawLines = block.split(/\r?\n/u).map(l => l.trim()).filter(Boolean);
    if (!rawLines.length) return;

    // 跳过「保存全文」生成的「### 对应自查题目」区块，避免把选择题选项误当成听力原文
    if (/^###\s*对应自查题目/u.test(rawLines[0])) {
      inQuestionsBlock = true;
      return;
    }

    // 若该段以 ## / ### 题组标题开头，切换到对应听力题组
    if (/^#{2,4}\s+/u.test(rawLines[0])) {
      inQuestionsBlock = false;
      const detected = detectTranscriptGroupIndex(rawLines[0], isCet4);
      if (detected >= 0) {
        currentGroupIdx = detected;
        groupSegSeq = 0;
        hasExplicitGroups = true;
        if (!groupedSegments.has(currentGroupIdx)) groupedSegments.set(currentGroupIdx, []);
      }
      rawLines.shift();
      if (!rawLines.length) return;
    }

    if (inQuestionsBlock) return;
    if (/^\*\*\d+\.\*\*/u.test(rawLines[0]) && rawLines.some(l => /^-\s*\*\*[A-D]\)\*\*/u.test(l))) return;

    let first = rawLines[0];
    let startSec;
    let timeLabel;
    const tsMatch = first.match(/^\[?(\d{1,2}):(\d{2})\]?\s*(.*)$/u);
    if (tsMatch) {
      startSec = Number(tsMatch[1]) * 60 + Number(tsMatch[2]);
      timeLabel = `${tsMatch[1].padStart(2, '0')}:${tsMatch[2]}`;
      first = tsMatch[3];
      hasParagraphTs = true;
    }

    // 识别每组末尾原声读题区块：**Question 1：** ... / **Q1：** ...（独立归入 spokenQuestions，不扰动正文句级对齐索引）
    const spokenQMatch = first.match(
      /^(?:\*\*|__)?\s*(?:Question|Q)\s*(\d{1,2})\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.+)$/iu
    );
    if (spokenQMatch) {
      const qNum = Number(spokenQMatch[1]);
      const qEnLines = [spokenQMatch[2].trim()];
      const qZhLines = [];
      for (let i = 1; i < rawLines.length; i++) {
        const line = rawLines[i].replace(/^>\s*/u, '').trim();
        if (!line) continue;
        const hanCount = (line.match(/[\p{Script=Han}]/gu) || []).length;
        if (/^(?:译文?|中文)[:：]/u.test(line) || hanCount >= 3) {
          qZhLines.push(line.replace(/^(?:译文?|中文)[:：]\s*/u, '').trim());
        } else {
          qEnLines.push(line);
        }
      }
      const qEn = qEnLines.join(' ').trim();
      if (qEn && qNum >= 1 && qNum <= 30) {
        const qObj = {
          id: `${paperId}-sq-${qNum}`,
          number: qNum,
          en: qEn,
          zh: qZhLines.length ? qZhLines.join(' ') : undefined,
          startSec,
          timeLabel,
        };
        spokenQuestions.push(qObj);
        if (currentGroupIdx >= 0) {
          if (!groupedQuestions.has(currentGroupIdx)) groupedQuestions.set(currentGroupIdx, []);
          groupedQuestions.get(currentGroupIdx).push(qObj);
        }
      }
      return;
    }

    const nextGroupIdx = groupSegSeq + 1;
    let speaker = isCet4
      ? (currentGroupIdx >= 0 && currentGroupIdx <= 2
          ? `新闻 · 第 ${nextGroupIdx} 段`
          : currentGroupIdx >= 5
            ? `短文 · 第 ${nextGroupIdx} 段`
            : `第 ${nextGroupIdx} 段`)
      : (currentGroupIdx === 2 || currentGroupIdx === 3
          ? `独白 · 第 ${nextGroupIdx} 段`
          : currentGroupIdx >= 4
            ? `讲座 · 第 ${nextGroupIdx} 段`
            : `第 ${nextGroupIdx} 段`);
    let speakerRole = 'narrator';
    const genderMatch = first.match(
      /^(?:\*\*|__)?\s*(?:([♂♀])\s*)?(Woman|Man|Female|Male|W|M|女士(?:\s*[（(]W[）)])?|男士(?:\s*[（(]M[）)])?|女人(?:\s*[（(]W[）)])?|男人(?:\s*[（(]M[）)])?|女(?:\s*[（(]W[）)])?|男(?:\s*[（(]M[）)])?)\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.+)$/iu
    );
    if (genderMatch) {
      const sym = genderMatch[1] || '';
      const rawTag = genderMatch[2].toUpperCase();
      const isFemale = sym === '♀' || rawTag.startsWith('W') || rawTag.startsWith('F') || rawTag.includes('女');
      speaker = isFemale ? '♀ 女士 (W)' : '♂ 男士 (M)';
      speakerRole = isFemale ? 'a' : 'b';
      first = genderMatch[3].trim();
    } else {
      const narratorMatch = first.match(
        /^(?:\*\*|__)?\s*(Speaker\s*\d+|Narrator|Question\s*\d*|Q\d*|(?:新闻|独白|短文|讲座|旁白|段落)(?:\s*[·•\-]\s*第?\s*\d+\s*段?)?|第\s*\d+\s*段)\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.+)$/iu
      );
      if (narratorMatch) {
        speaker = narratorMatch[1].trim();
        speakerRole = 'narrator';
        first = narratorMatch[2].trim();
      }
    }

    const enLines = [first];
    const zhLines = [];
    for (let i = 1; i < rawLines.length; i++) {
      const line = rawLines[i].replace(/^>\s*/u, '').trim();
      if (!line) continue;
      const hanCount = (line.match(/[\p{Script=Han}]/gu) || []).length;
      if (/^(?:译文?|中文)[:：]/u.test(line) || hanCount >= 3) {
        zhLines.push(line.replace(/^(?:译文?|中文)[:：]\s*/u, '').trim());
      } else {
        enLines.push(line);
      }
    }
    const textEn = enLines.join(' ').trim();
    if (!textEn) return;
    segSeq++;
    groupSegSeq++;
    const segObj = {
      id: `${paperId}-seg-${segSeq}`,
      speaker,
      speakerRole,
      startSec,
      timeLabel,
      textEn,
      translationZh: zhLines.length ? zhLines.join(' ') : undefined,
      questionNumbers: questionRangeNums.length ? questionRangeNums.slice(0, 2) : undefined,
    };
    segments.push(segObj);
    if (currentGroupIdx >= 0) {
      if (!groupedSegments.has(currentGroupIdx)) groupedSegments.set(currentGroupIdx, []);
      groupedSegments.get(currentGroupIdx).push(segObj);
    }
  });

  return {
    segments,
    groupedSegments: hasExplicitGroups ? groupedSegments : null,
    spokenQuestions,
    groupedQuestions: hasExplicitGroups ? groupedQuestions : null,
    timestampLevel: hasParagraphTs ? 'paragraph' : 'none',
  };
}
