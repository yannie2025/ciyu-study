import type { ChangelogEntry } from './types';

export const CIYU_VERSION = '2.7.7';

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
 * 仅内联近期 6 个核心版本（完整历史按需从插件目录 CHANGELOG.md 异步读取，削减 ~120 KB 冷启动同步 JS 体积）
 */
export const CIYU_CHANGELOG: ReadonlyArray<ChangelogEntry> = [
  {
    version: '2.7.7',
    date: '2026-12-16',
    title: '全站音标统一 /.../ 规范显示与最后 5 项微工艺收口（17 维 9.90/10）✨♿',
    highlights: [
      '【全站音标统一 /.../ 斜杠规范】新增全局 formatPhonetic / formatPhoneticDisplay 格式化器，查词卡、生词本、复习卡片正反面、归档、划词浮窗、快速收词、iPad Apple Pencil 速览卡、Markdown 归档、Anki TSV 与 DOCX/PDF/PPTX 导出全面统一规范为 /ipa/（保留已有 [ipa] 与英/美双音标，不重复叠加双斜杠）',
      '【全部 7 处浮层降低透明度降级 + Safari 前缀】新增 syncPortalAccessibility() 与 iPad 浮层无障碍同步，可数性弹层、听力三环曜石卡、快捷键速查、⌘K 命令面板及 iPad 三款悬浮条全面支持「降低透明度」纯实色零模糊降级；补齐 base.css 透镜折射 -webkit-backdrop-filter 前缀',
      '【全站图标按钮 100% 读屏可达 & 动态卷首目录渐隐】补齐全部 20 处遗留纯图标按钮 aria-label 并接入自动化防回流门禁；卷首目录横滑改用滚动位置感知的左右双向动态渐隐（滑至末项「参考答案」自动清晰无遮罩），同时升级 Scroll-Spy 为 Popout 独立窗口安全的 rAF 回收',
    ],
  },
  {
    version: '2.7.6',
    date: '2026-12-16',
    title: '工程重构阶段三收官：CSS 瘦身 20 KB、渲染热路径零 JSON 分配与全仓 0 innerHTML 合规 ✨⚡',
    highlights: [
      '【styles.css 直减 20.2 KiB (-4.4%)】清理 14 个遗留废弃类，optimize-css.cjs 升级层叠安全非相邻同体规则合并、规范属性分桶与等权重 :is() 前缀因式分解，保持 0 CSS 警告',
      '【渲染热路径零 JSON.stringify】glass.ts、cet6-workspace-view.js、ui.js（StudyView.props / 笔记审计）与 lookup-session.js 全面改用原始值签名与字段直比；官方套卷水合改用原生 structuredClone',
      '【全仓 17 维复评 9.82/10 最终收口】清零全仓最后 1 处 ResultCard.ts innerHTML 并加防回流门禁（100% Obsidian 安全审核合规）；消除窄栏查词卡音标折行孤儿中点「·」；补齐预览台设置开关全联动',
    ],
  },
  {
    version: '2.7.5',
    date: '2026-12-16',
    title: '工程架构重构阶段二：三大巨石文件拆解与全仓 100% 严格空安全校验 🏗️🛡️',
    highlights: [
      '【三大巨石零损拆解】src/ui.js（4,022 行）拆分为 ui / lookup-session / selection-popup / vocab-import 四模块；src/cet6-catalog.js（4,229 行）拆出 cet6-props 与 cet6-workspace-view；src/main.js（3,068 行）拆出 word-wise-engine，全仓彻底清零 3,000+ 行巨石文件',
      '【100% strictNullChecks 覆盖】tsconfig.core-strict.json 由 3/18 扩展至全部 24/24 核心 JS 模块（配合 TS UI 实现全仓 100% 严格空安全 0 错误），顺手加固 Canvas 2D、FileList、浮窗关闭与文档合并偏移等多处真实空值边界',
      '【模块化与原型防回流门禁】新增阶段二架构自动化门禁（106/106 全绿），确保拆解模块行数与委托原型方法持续零回归',
    ],
  },
  {
    version: '2.7.4',
    date: '2026-12-16',
    title: '冷启动主脚本瘦身 143 KB：历史日志、可数性规则库与真题校准表全量按需外置 ⚡📦',
    highlights: [
      '【冷启动直减 142.9 KiB (-9.4%)】main.js 从 1,520.9 KiB 压降至 1,378.0 KiB，内联更新日志常驻精简至最近 6 个版本（完整历史继续按需异步读取同目录 CHANGELOG.md）',
      '【离线规则包 Web Streams 懒加载】名词可数性情景库与不规则复数表外置至 dictionaries/countability-rules.json.gz（15.9 KiB），四六级范文与上游错卷校准表外置至 transcripts/cet-overrides.json.gz（16.9 KiB），零 Node 依赖全平台离线即用',
      '【老用户热升级无断层】插件内「一键自动更新」自动补齐缺失的外置数据文件，并新增 2 项懒加载与防回流自动化回归门禁',
    ],
  },
  {
    version: '2.7.3',
    date: '2026-12-16',
    title: '全站 UI 视觉像素级四连精修：窄侧栏确认条、悬停速览卡、词源深色对比与星图纯实色降级 ✨🎨',
    highlights: [
      '【320px 窄侧栏确认条齐平】.ciyu-confirm-bar 补齐 flex-wrap 优雅折行、.ciyu-confirm-bar-text 弹性行高与 .ciyu-confirm-bar-actions 右对齐 6px 间距，彻底消除窄栏挤压与按钮紧贴',
      '【⌥+悬停速览卡精修】按钮行流式折行不压扁，为「已在生词本 ✓ / 已归档 ✓」禁用态补齐柔和翡翠绿浅深色样式并尊重减弱动态',
      '【词源深色撤销态 & 星图降低透明度】修复深色模式下同源词「✓」悬停撤销暗红发黑问题；全屏发散词网同步响应「降低透明度」自动切换高可读纯实色并关闭模糊',
    ],
  },
  {
    version: '2.7.2',
    date: '2026-12-16',
    title: '全屏星图 4 处层级令牌收编进 tokens.css 统一阶梯与 CI 守护 🌌📐',
    highlights: [
      '【零高段裸 z-index】tokens.css 新增 --ciyu-z-og-pill / dock / inspector / drawer 语义阶梯，收编全屏星图全部 4 处裸写 z-index 并加入自动化回归门禁',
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
