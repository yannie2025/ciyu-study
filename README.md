# 词屿 · Ciyu Study

> **Free & Open Source · ~1.8 MB Lightweight · Offline-First · Cross-Platform (macOS / Windows / Linux / iPadOS / iOS)**
> [English](#english-overview) | [中文说明](#中文说明)

## English Overview

**Ciyu Study (词屿)** is an offline-first English vocabulary, intensive reading, and exam preparation plugin for Obsidian. It combines instant bidirectional dictionary lookup, word-root & family breakdown, unlimited selection translation, spaced-repetition flashcards, daily vocabulary archiving, and interactive **CET-4 / CET-6 listening & past-paper practice** inside a clean Apple-inspired interface.

### Key Features

- **Offline-First Bidirectional Dictionary & Etymology**: Built-in English–Chinese & CET-6 offline dictionaries with phonetic symbols, meanings, root/affix/derivative breakdown, offline typo suggestions, and Chinese-to-English reverse lookup. Optional exam packs (CET-4, Postgraduate, IELTS, TOEFL, GRE) can be downloaded on demand in Settings.
- **Intensive Reading & Long-Text Translation**: Click any word for a quick popover card, expand to full sentences, or select long passages/multiple exam questions for streaming line-by-line bilingual translation that preserves paragraphs and `A) / B) / C) / D)` option formatting.
- **Optional Local AI Enhancement**: Connects to local Ollama, LM Studio, or OpenAI-compatible endpoints for streaming sentence translation and context-aware explanations—no cloud account or API key required.
- **CET-4 / CET-6 Past Papers & Intensive Listening**: Includes bilingual transcripts with sentence-level millisecond timestamps, on-demand offline MP3 downloads, dual-pane wide-screen listening workspace, self-grading, score calculator, and a mistake notebook with bidirectional jump-back.
- **Daily Vocabulary Archive & Spaced Repetition**: Automatically merges repeated lookups into dated vault notes, tracks study consistency with a 28-day heatmap, supports cloze flashcards, batch word import, and pure-frontend export to PDF, Word (`.docx`), PPTX/slides, and Anki TSV.
- **Privacy-First**: Zero telemetry, zero accounts. All vocabulary and review progress stay in your vault's `.obsidian/plugins/ciyu-study/data.json`.

### Installation

1. **Community Plugins (recommended once listed)**: Open Obsidian **Settings → Community plugins → Browse**, search for **Ciyu Study**, install, and enable it.
2. **BRAT (early access)**: Install [BRAT](https://github.com/TfTHacker/obsidian42-brat), click **Add Beta plugin**, enter `yannie2025/ciyu-study` (`Latest`), and enable **Ciyu Study**.
3. **Manual Installation**: Download `main.js`, `manifest.json`, and `styles.css` (or `ciyu-study-plugin.zip`) from [GitHub Releases](https://github.com/yannie2025/ciyu-study/releases/latest), place them in `<vault>/.obsidian/plugins/ciyu-study/`, reload plugins, and enable **Ciyu Study**.

### Basic Usage

- Click the **Ciyu Study** ribbon icon (or run the command `Open Ciyu Study`) to open the sidebar.
- Type an English or Chinese word in the Lookup tab, or select text in any Markdown note and click the floating translation pill.
- Use the **Vocabulary**, **Review**, **Archive**, and **Exam Bank** tabs to save words, practice spaced repetition, and study CET-4 / CET-6 past papers.

---

## 中文说明

> **免费开源 · ~1.8 MB 轻量 · 离线开箱即用 · 全平台支持（macOS / Windows / Linux / iPadOS / iOS）**

用于 Obsidian 的划词与精读长文翻译、词根词族拆解、每日词汇归档、间隔复习与**大学英语四六级（CET-4 / CET-6）真题听力精听**插件。采用 **Apple iOS 26 / iPadOS 26 液态玻璃（Liquid Glass）** 与 Inset Grouped 原生界面，内置 28 天学习热力图、错题本双向跳转，以及一键导出高清 PDF / Word / PPT 幻灯片照片。

---

## 核心界面预览

| 四六级双语精听与 Apple 查词侧栏 | 原卷精读、紧凑播放条与分组题库 | 错题本双向跳转与 28 天学习热力图 |
| :---: | :---: | :---: |
| ![四六级双语精听与查词](https://raw.githubusercontent.com/yannie2025/ciyu-study/main/docs/screenshots/v15-lookup-listening-light.png) | ![原卷精读与分组题库](https://raw.githubusercontent.com/yannie2025/ciyu-study/main/docs/screenshots/v15-exam-bank-paper-light.png) | ![错题本与每日归档](https://raw.githubusercontent.com/yannie2025/ciyu-study/main/docs/screenshots/v15-mistakes-archive-light.png) |

---

## 安装 (Installation)

> [!IMPORTANT]
> **安装须知：Obsidian 插件按笔记库（Vault）独立存放与启用**
> - 词屿插件及其生词本、复习记录与设置（`data.json`）均保存在**当前笔记库**的 `.obsidian/plugins/ciyu-study/` 下，**不同笔记库之间相互独立**。
> - **跨设备共享（Mac / Windows / iPad）**：只要多端通过 iCloud Drive 或 Obsidian Sync 打开**同一个笔记库**，插件与生词本就会自动同步共享。
> - **切换/新建其他笔记库**：需要在该笔记库中单独安装并启用一次 **Ciyu Study**。

### 方式一：通过 BRAT 抢先安装（推荐，审核排队期间零门槛试用）

在插件正式上架 Obsidian 官方市场前，可使用 [Obsidian42 - BRAT](https://github.com/TfTHacker/obsidian42-brat) 一键安装并接收后续更新：

1. 在 Obsidian「设置 → 第三方插件 → 社区插件市场」搜索并安装 **BRAT**，然后启用它。
2. 打开 BRAT 设置，点击 **Add Beta plugin**。
3. 输入仓库地址：`yannie2025/ciyu-study`（版本选择 `Latest`）。
4. 回到「设置 → 第三方插件」，启用 **Ciyu Study** 即可开箱使用离线词库。

### 方式二：让本机 AI 助手自动安装

把下面的提示词粘贴到本机运行的 AI 助手里（如 Codex、Claude Code、Antigravity、DeepSeek Harness、豆包工作等，需具备下载、解压及写入目标笔记库的权限）：

```text
请帮我在当前电脑的 Obsidian 桌面端安装或更新「词屿」（Ciyu Study），请实际操作并核对结果。默认安装或更新到 GitHub 最新正式版。

1. 检查操作系统和 Obsidian 是否已安装。如果已安装且满足插件的最低版本要求，就继续使用现有版本。否则先从 https://obsidian.md/download 下载对应系统的官方桌面安装包，完成安装或更新后打开 Obsidian。
2. 每次执行时打开 https://github.com/yannie2025/ciyu-study/releases/latest，读取当前正式版的发布标签。通过 https://github.com/yannie2025/ciyu-study/releases/latest/download/ciyu-study-plugin.zip 下载完整安装包。解压到临时目录，确认插件 ID 为 ciyu-study，manifest.json 的版本与发布标签一致（比较时忽略标签开头的 v），并检查 main.js、styles.css 和 dictionaries/ 是否齐全。
3. 确定目标笔记库。使用 Obsidian 当前打开的库（目标库使用自定义配置目录时，以实际配置目录为准）。
4. 将完整的 ciyu-study 目录放进目标库配置目录的 plugins/ 下，默认位置是 .obsidian/plugins/ciyu-study/。若是更新，先备份旧插件目录再覆盖发布文件，保留 data.json。
5. 在 Obsidian「设置 → 第三方插件」里刷新列表并启用 Ciyu Study。启用后打开词屿并用一个普通英文词验证离线查词。
6. 告诉我安装版本、目标库、安装路径和启用结果。Ollama 只在我想使用 AI 翻译时再配置。
```

### 方式三：手动安装（GitHub Releases）

1. 从 [GitHub Releases](https://github.com/yannie2025/ciyu-study/releases/latest) 下载 `ciyu-study-plugin.zip`（或分别下载 `main.js`、`manifest.json`、`styles.css`）。
2. 解压后将 `ciyu-study` 文件夹放入当前库的 `.obsidian/plugins/`（如使用自定义配置目录，放入对应 `plugins/` 目录）。
3. 在 Obsidian 打开「设置 → 第三方插件」，开启第三方插件，刷新列表后启用 **Ciyu Study**。
4. 更新插件时，请保留插件目录下的 `data.json`（存储生词本与复习记录）。插件设置中也提供**手动触发**的「检查更新 / 一键更新」按钮。

### 方式四：iPad / iPadOS 与 iPhone 同步使用

- 在 App Store 下载官方 Obsidian 后，登录同一 Apple ID 并通过 iCloud Drive 打开同一笔记库，即可直接同步笔记、生词本（`data.json`）、每日归档与词屿插件。
- 已全面适配 iPadOS / iOS 触屏交互：支持底部悬浮液态玻璃导航栏、顶栏一键收起侧边栏、弹窗底部抽屉（Bottom Sheet）、离线查词与词根拆解、精读无限长文划译、四六级真题与离线双语精听、28 天热力图及纯前端 PDF / Word / PPT 导出。

---

## 核心功能与用法 (Features & Usage)

- **离线优先双向查词、拼写纠错与词根词族拆解**：内置常用英汉与 CET-6 离线词库，查词秒出音标、释义与词族关联（词根/词缀/派生词）；支持**离线「猜你可能想搜」拼写纠错**与**「中文查英语」全量反查**（输入中文调出所有对应英文词并按精准度与词性筛选）；支持在「设置 → 离线词库」按需下载 CET-4、考研、雅思、托福、GRE 词库。
- **精读模式与无限制长文框选翻译**：支持单点单词速览微卡、一键扩选整句、无锯齿连续外轮廓高亮与 20,000 字长文/多题框选流式逐行双语对照翻译，自动保留段落与 `A) / B) / C) / D)` 选项换行。
- **本机 AI 增强（可选）**：支持接入本机 Ollama、LM Studio 或兼容 OpenAI 接口的本地模型（流式出字 + 按行缓存 + 动态上下文扩容），不依赖任何云端商业 API Key。
- **四六级 33 套历年真题与宽屏精听**：内置 2023.12–2026.06 四级 18 套 + 2024.06–2026.06 六级 15 套历年真题与离线压缩双语听力原文（含毫秒级句对齐），支持四/六级目录隔离、一键下载/卸载离线 MP3、双栏宽屏精听、自测判分与纸质版算分器。
- **每日词汇归档、生词本、错题本与间隔复习**：同词多次插入自动合并释义，支持原句挖空闪卡、28 天学习热力图、快捷批量导词（粘贴/文件/笔记提取）与错题本一键回跳原题。
- **Apple iOS 26 液态玻璃原生界面**：全站统一真光学凸透镜彩虹色散水滴分段栏、原生毛玻璃 `UIMenu` 菜单、Apple Inset Grouped 列表与深浅色自适应主题（支持一键切换纯哑光模式）。
- **macOS 原生联动与多格式导入导出**：macOS 桌面端支持调用「有道桌面」「Easydict」或系统词典及本地 Vision OCR；全平台（含 iPadOS）支持纯前端一键导出/导入高清 A4 PDF、Word（`.docx`）、PPT 幻灯片照片集（16:9 `.png`）、`.pptx` 与 Anki UTF-8 TSV。

---

## 隐私与网络请求说明

词屿坚持**离线优先、零遥测、零账号体系**：

- **无任何统计或追踪**：插件不收集、不上传任何用户笔记、生词记录或使用行为数据。所有生词与复习记录均保存在本地插件目录的 `data.json` 中，归档与题库笔记保存在用户的 Obsidian 库内。
- **仅在明确功能触发时的网络请求**：
  1. **本机模型推理（默认仅回环地址）**：当用户启用并调用本机 AI 翻译时，请求仅发送至本机 `127.0.0.1`（Ollama / LM Studio / 本地 OpenAI 兼容端口）。
  2. **可选离线词库下载 & 手动检查更新**：仅当用户在设置中手动点击下载扩展词库（CET-4 / 考研 / 雅思 / 托福 / GRE）或检查插件更新时，向 `github.com` / `api.github.com` / `raw.githubusercontent.com` 发起只读请求。
  3. **四六级真题与真人发音（按需触发）**：仅当用户在「题库」中主动点击下载四六级真题或离线音频时访问公开真题来源页；仅当用户主动点击单词发音且选择在线真人音频时请求有道公开音频接口（其余情况使用系统本地语音 `say` 或 Web Speech）。
  4. **可选云端 API 与公共在线翻译兜底（均默认关闭）**：仅当用户在「设置 → AI 与本地模型」显式开启并填写自配云端 API 时才向对应接口发送待译文本；公共免 Key 在线翻译兜底（`api.mymemory.translated.net` / `translate.googleapis.com`，单次最多 500 字符）默认关闭，仅在用户手动开启独立隐私授权开关、且本机模型不可用且未启用云端 API 时触发。

---

## 源码构建与验证

```sh
npm ci
npm run typecheck
npm run preview:build
npm test
```

构建产物输出至 `dist/ciyu-study/`。

---

## 许可证与题库来源

- 项目源码采用 [MIT 许可证](LICENSE)。
- 第三方组件、词库与配色声明见 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)。
- 试卷、听力原文与音频来自对应公开来源，版权归相关权利人；本仓库与发布包仅提供插件程序与词库。

---

## English Overview (For Obsidian Community Plugin Review)

**Ciyu Study** is an offline-first English vocabulary, morphological analysis, intensive reading, and CET-4 / CET-6 listening plugin for Obsidian (`isDesktopOnly: false`, `minAppVersion: 1.7.0`).

### Installation
1. Search for **Ciyu Study** in Obsidian *Settings → Community plugins* (or install via **BRAT** with `yannie2025/ciyu-study`), then enable it.
2. Bundled compressed dictionaries (`common` and `cet6`) work offline immediately. Optional exam packs can be downloaded on demand in plugin settings.

### Usage
- **Lookup & Insert**: Select text in Reading or Live Preview mode (or open the lookup sidebar) to view phonetics, definitions, and word-family/root analysis, then insert into your note or daily archive.
- **Spaced Repetition & Export**: Review saved cards with contextual cloze tests, track progress on the 28-day heatmap, and export to Anki TSV, PDF, DOCX, or PPTX.
- **Optional Local AI**: Connect to local Ollama / LM Studio on `127.0.0.1` for sentence translation. No cloud API keys or telemetry are used.
