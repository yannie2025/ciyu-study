# 词屿离线词库

本目录包含 18 份 UTF-8 JSON 离线词库（核心内置 `common` + `cet6`，其余 16 份支持在「设置 → 离线词库」按需高速下载并本地 gzip 缓存）。词条音标、中文释义与词形统一提取自 [ECDICT 基础词库](https://github.com/skywind3000/ECDICT)（[MIT License](https://github.com/skywind3000/ECDICT/blob/master/LICENSE)）；SAT 词表头词索引参考 [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary)（BSD-3-Clause）。

| 分组 | 文件 | 词库名称 | 收录规则 | 词条数 |
|---|---|---|---|---:|
| 基础与分级词频 | `common.json` | 常用英汉词库 *(内置)* | 有中文释义且 BNC/FRQ 词频前 24,000 | 27,466 |
| 基础与分级词频 | `oxford3000.json` | 牛津 3000 核心词 | ECDICT `oxford=1` 官方核心标注 | 3,461 |
| 基础与分级词频 | `collins.json` | 柯林斯星级核心词 | ECDICT `collins` 1–5★ 全阶核心词 | 13,607 |
| 基础与分级词频 | `extended.json` | 外刊原著进阶词库 | BNC/FRQ 词频 24,001–60,000 进阶长尾词 | 29,497 |
| 国内升学与考研 | `zk.json` | 中考英语 | ECDICT `zk` 标签 | 1,601 |
| 国内升学与考研 | `gk.json` | 高考英语 | ECDICT `gk` 标签 | 3,674 |
| 国内升学与考研 | `cet4.json` | 大学英语四级 CET-4 | ECDICT `cet4` 标签 | 3,846 |
| 国内升学与考研 | `cet6.json` | 大学英语六级 CET-6 *(内置)* | ECDICT `cet6` 标签 | 5,406 |
| 国内升学与考研 | `ky.json` | 考研英语 | ECDICT `ky` 标签 | 4,801 |
| 出国留学考试 | `sat.json` | SAT 核心词库 | SAT 词表头词 × ECDICT 释义与音标 | 4,448 |
| 出国留学考试 | `ielts.json` | 雅思 IELTS | ECDICT `ielts` 标签 | 5,040 |
| 出国留学考试 | `toefl.json` | 托福 TOEFL | ECDICT `toefl` 标签 | 6,974 |
| 出国留学考试 | `gre.json` | GRE 核心词库 | ECDICT `gre` 标签 | 7,504 |
| 专业学科与职场 | `cs.json` | 计算机与编程英语 | ECDICT `[计]` 高频专业词精选 | 7,000 |
| 专业学科与职场 | `econ.json` | 经济与商务金融 | ECDICT `[经]/[商]` 高频专业词精选 | 6,500 |
| 专业学科与职场 | `law.json` | 法律与政经文献 | ECDICT `[法]` 高频专业词精选 | 5,500 |
| 专业学科与职场 | `med.json` | 医学与生命科学 | ECDICT `[医]/[生]` 高频专业词精选 | 7,500 |
| 专业学科与职场 | `stem.json` | 理工与化电工程 | ECDICT `[化]/[电]/[物]/[数]` 专业精选 | 7,500 |

每个词条形如「词 → [音标, 中文释义, 词形]」。中文释义保留最多五行。相关版权和许可见安装包的 `THIRD-PARTY-NOTICES.txt`。

若修改数据源，可用 `scripts/prepare-dictionaries.py` 重新生成。
