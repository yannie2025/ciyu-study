import type { ChangelogEntry } from './types';

export const CIYU_VERSION = '2.9.4';

export const CIYU_CHANGELOG_FOREWORD = {
  title: '🏝️ 关于「词屿」的缘起',
  paragraphs: [
    '最初只是想找一款称手的英语学习插件，陆续试用了几个方案，却发现功能总与预期存在落差，界面设计也难言精致舒适，体验下来实在令人颇为不快 😠。',
    '既不愿在凑合中将就，索性一气之下亲自下场，从零打磨了这个插件 😈。',
    '既然决定自己做，便按工程与审美的双重标准来要求：📖 划词与归档成闭环，🎧 真题与精听有章法，🧠 本地模型拆解词根，📐 视觉与交互向原生质感看齐。以下是「词屿」持续打磨的近期迭代记录（点击下方可按需加载完整历史日志）✨。',
  ],
  wechatId: 'y4_nnie',
} as const;

/**
 * 仅内联近期 8 个核心版本（完整历史按需从插件目录 CHANGELOG.md 异步读取，削减 ~120 KB 冷启动同步 JS 体积）
 */
export const CIYU_CHANGELOG: ReadonlyArray<ChangelogEntry> = [
  {
    version: '2.9.4',
    date: '2026-12-26',
    title: '默认六级 Times New Roman 排版、精听原声声音卡与连读弱读拆解闭环 🎧📖',
    highlights: [
      '【全站默认四六级标准 Times New Roman 英文排版】查词、生词本、归档、复习卡与四六级原卷/精听/伴读/错题本及导出默认启用 Times New Roman（中文/音标/控件严格保持无衬线与等宽），兼容旧版外观设置且零联网字体下载',
      '【精听句内「收声音卡」与「连读弱读语音拆解」】带时间戳原句末尾新增耳机与星芒按钮，原地绑定真实原声切片、卡点原因与误听笔记并支持 Mac/iPad 三路冲突合并；语音拆解支持 0ms 离线规则引擎与可选 AI 防幻觉增强并自动回填声音卡',
      '【复习页 FSRS 原声声音卡盲听闭环】声音卡复习正面零剧透盲听真题原声切片，支持 1.0×/0.8×/1.2× 实时倍速与 R 键直放原声；揭晓后以六级衬线配合琥珀虚线标出连读弱读，同屏呈现上次误听对比与等权四档 FSRS 评分',
    ],
  },
  {
    version: '2.9.3',
    date: '2026-12-25',
    title: '听力原文模式栏零跳动固定几何、原地透镜滑移与单一悬浮提示修复 🎧✨',
    highlights: [
      '【听力原文模式栏跨档宽 0px 位移】将「毫秒级声学对齐」状态收口进 (!) 说明抽屉并移除中英模式动态挤入的「隐中文」按钮（仍保留 C 键显隐中文，再点「中英对照」自动恢复显示），使顶栏左右宽度在盲听/英文/中英三态恒定不变，彻底消除按钮组折行下掉与横向挤移',
      '【模式切换原地保留顶栏与液态玻璃透镜】精听视图切换 transcriptMode / narrowPane 改为原地替换正文区域与同步无障碍页签，不再销毁重建吸顶顶栏 DOM，Liquid Glass 透镜自然平滑滑移且保持已展开的 (!) 说明抽屉与滚动锚位',
      '【消除 (!) 按钮双层重叠悬浮提示与新增回归测试】移除 .ciyu-transcript-info-btn 重复原生 title（保留单一 aria-label），并新增 DOM 稳定性与真实 Chromium 6 档边界宽度 0px 位移回归测试',
    ],
  },
  {
    version: '2.9.2',
    date: '2026-12-24',
    title: '听力选答案零跳顶、更新事务与 JS/CSS 配对加固及强对比焦点修复 🎧🛡️',
    highlights: [
      '【听力选答案零跳顶与原地无闪烁更新】移除 .ciyu-question-card / .ciyu-segment-item 错误 content-visibility: auto，将精听与完整听一遍未判分作答改为原地更新选项与计数（零 DOM 重建），并补齐跨窗滚动容器兜底与原卷 ExamWorkspaceView 同卷重绘 scrollTop 恢复，5 场景真实 Chrome 实测 0px 偏移',
      '【更新事务防误删、复习词条热同步与 JS/CSS 配对校验】更新器新增严格快照契约、重入锁与无 writeBinary JSON 降级；复习队列缓存改存 ID 实时读取 cardMap 使编辑词条立即生效；新增构建期 JS/CSS SHA-256 样式配对校验与非阻塞启动自检',
      '【强制色焦点、AST 门禁与 5,000 词性能基准】补齐 forced-colors: active 分段器/搜索框清晰键盘焦点（styles.css 382,201 B <= 385,000 B）；视觉门禁改用 AST 解析与真实平台字体实绘校验，并新增 scripts/perf/ 排卡/导出/滚动/100 轮生命周期基准与原生签名校验',
    ],
  },
  {
    version: '2.9.1',
    date: '2026-12-20',
    title: 'CSS 385 KB 静态锚点压实、10 项 Chrome 视觉回归门禁与确定性打包 🛡️🔬',
    highlights: [
      '【CSS 385 KB 硬预算与 149 项可逆静态样式锚点】新增 css-budget.cjs 与 style-anchors.cjs 构建期静态锚点映射，styles.css 由 394,637 B 压实至 382,057 B（余量 2,943 B），反向展开与旧基线字节级完全一致，超预算在写盘前原子中止',
      '【10 项真实 Chrome CDP 视觉/交互回归门禁与自动取证】新增 scripts/visual/ 10 项无头 Chrome 实测套件，覆盖 136 组宽窄栏/深浅色/降透/减弱动态布局、WCAG 真对比度、键盘与 Popout 跨窗迁移、100 轮零泄漏及像素对账，失败自动落盘差异截图且 fail-closed',
      '【确定性双包核验、CI 门禁与跨窗收口】新增 scripts/package.cjs（-X 打包 + 26 文件全量 SHA-256 核验并同步生成 latest/install 双包）与 .github/workflows/visual.yml，同步修复 CiyuSidebar 跨窗口 DOM 判断以彻底清零可执行 instanceof 残留',
    ],
  },
  {
    version: '2.9.0',
    date: '2026-12-17',
    title: '可选英文辞书衬线排版全视图实装与大词库异步分片导出 📖⚡',
    highlights: [
      '【英文辞书衬线排版（默认关闭 · 0ms 乐观生效）】外观设置新增独立开关与实时英中对照样本；开启后全量覆盖查词、今日一词、生词本、每日归档、复习卡、真题原卷/精听/伴读/错题本及快查浮窗的英文排版（保留生词本等宽拼写预设），中文/音标/控件严格保持无衬线且零联网下载字体',
      '【大词库 DOCX/PDF/PPTX 异步分片与显存即时回收】doc-exchange.js 升级协同分片异步生成与每页画布显存释放，1,000 条 PDF 主线程最长阻塞由 1,835.6 ms 降至 37.6 ms（降 98%），支持 AbortSignal 立即取消零落盘，产物字节级完全一致且保持同日防覆盖',
      '【中英混排字体栈精校】英文自动命中 ui-serif（iPadOS Apple New York）/ Georgia / Noto Serif，混排中文自动回退 PingFang SC / Microsoft YaHei 保持清爽无衬线',
    ],
  },
  {
    version: '2.8.10',
    date: '2026-12-17',
    title: 'Apple 级三级材质纪律、混合视觉架构升级与响应 Edge Fade 🎨✨',
    highlights: [
      '【三级材质纪律 + 查词/词源混合升级】阅读纸面统一为稳定不透明底面（浅 #FFFFFF / 深 #1A1C20，零常驻模糊），仅 4 类悬浮控制层保留 Liquid Glass；查词卡语境义改为 2.5px 左强调条与 28/23/20px 词头阶梯，词源采用 0.5px 零阴影细线卡与唯一琥珀核心词根',
      '【精听无框单焦点与原卷 70ch 舒适阅读】精听去段落灰底外框与段/句双高亮，保留唯一 3px 活跃句与 scroll-margin-top: 148px 防吸顶遮挡，说话人改中性字 + 6px 柔色点；四六级原卷 Directions 去灰底改左发丝、长文 15.5px/1.74 且宽屏约束 70ch',
      '【复习四档严格等权 + 双端响应 Edge Fade】移除复习评分 data-recommended 视觉与文案诱导；底栏羽化响应 110/118/122px，吸顶播放岛新增 22px ::after 羽化（pointer-events: none），降透模式自动切为实色发丝边界防露字',
    ],
  },
  {
    version: '2.8.9',
    date: '2026-12-17',
    title: 'WCAG 真对比度、260px 窄栏零截断与全站无障碍微工艺 ♿📐',
    highlights: [
      '【词性去胶囊 + 259–341px 窄栏零截断】清理 10 条旧高权彩底词性规则，全站统一 12px 等宽斜体透明排版；结果页签建立 4 档容器断点（<260px 自动切短标签并保留完整 aria-label），12 档边界实测零截断且字号 >=12px',
      '【真实 Alpha 合成对比度与自定义主题预警】引入 --ciyu-text-meta 消除来源小字与暗色时间戳低对比（2.22:1 → 5.95:1）；主按钮升级 #0a62cc（5.78:1），自定义主题改为双色 WCAG 择优并新增实时对比度预警行，降透模式全部切 100% 实色',
      '【WAI-ARIA 键盘模型、减弱动态兜底与自适应模糊预算】结果页签补齐 roving tabindex / aria-controls / Home/End，桌面工具按钮以 :where() 降权实现聚焦满显；末位兜底消除减弱动态残余缩放；全站清零 >=20px 硬编码模糊并按桌面 12–16px / iPad 8–12px 收口',
    ],
  },
  {
    version: '2.8.8',
    date: '2026-12-17',
    title: 'CSS 减脂 41.6 KB、优化器语义修复与全生命周期零泄漏 🛡️⚡',
    highlights: [
      '【CSS 优化器 L4 :is() 修复与 41.6 KB 无损减脂】修正混合特异性 :is() 算权与 shorthand 映射，补充 forced-colors 高对比焦点兜底；通过死声明清理、确定性 Token 短别名通用桥与等权 .cyu/.cyu.cyu 根作用域，styles.css 由 449,934 B 降至 408,356 B 且零视觉偏差',
      '【MediaQueryList 零残留与 OCR 代际防覆盖】glass.ts 新增幂等 disposeGlassPreferences() 覆盖全部组件与浮窗（100× 开关监听/Observer/Timer 净增 0）；lookup-session.js 增加 OCR 独立代际号与截屏防重入锁',
      '【6 类 Portal 实时双向同步与 Popout 跨窗重建】dom.ts 升级双向同步降透/减弱动态/深浅色与 29+ 项自定义主题变量，Popout 跨文档迁移自动重建滤镜与系统偏好监听，清理 ResultCard 冗余 --ciyu-etym-cols 写入',
    ],
  },
];

/**
 * 解析同目录 CHANGELOG.md 为结构化更新日志数组（按需延迟加载完整历史版本）
 */
export function parseChangelogMarkdown(markdown: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];
  let current: { version: string; date: string; title: string; highlights: string[] } | null = null;
  for (const rawLine of String(markdown || '').split(/\r?\n/u)) {
    const line = rawLine.trim();
    const head = /^##\s+v?([0-9]+\.[0-9]+\.[0-9]+)\s*[·•-]\s*([0-9]{4}-[0-9]{2}-[0-9]{2})\s*[·•-]\s*(.+)$/u.exec(line);
    if (head) {
      if (current) entries.push(current);
      current = {
        version: head[1].trim(),
        date: head[2].trim(),
        title: head[3].trim(),
        highlights: [],
      };
      continue;
    }
    if (!current) continue;
    const bullet = /^[-*]\s+(.+)$/u.exec(line);
    if (bullet) {
      current.highlights.push(bullet[1].replace(/\*\*([^*]+)\*\*/gu, '$1').trim());
    }
  }
  if (current) entries.push(current);
  return entries;
}
