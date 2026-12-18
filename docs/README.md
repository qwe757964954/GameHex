# 文档入口

先读根目录 [AGENTS.md](../AGENTS.md)，了解工作方式、目录归属和通用红线。本文只负责 `docs/` 的分类、状态约定和阅读路由；按任务查对应入口，不必通读全部文档。

## 目录职责

| 位置 | 放什么 | 生命周期 |
| --- | --- | --- |
| `docs/*.md` | 跨模块专题的当前规范、实现说明和操作流程（bigmap、zcds、章节地图、构建、协议等） | 随功能维护；被新实现取代后归档 |
| `agent/` | 协作规范、路由表、审查标准、测试基线与版本库约定 | 长期维护；规则改动同步路由和验证 |
| `design/` | 在用方案、迁移清单、代码优化清单及配套 csv | 方案落地后保留 30 天，再归档 |
| `spec/` | 业务规格、跨端规则、映射表和 docx | 需求有效期内保留；带日期的盘点快照按 90 天口径保留 |
| `reports/` | 一次性审计、扫描和验证报告 | 时点记录保留 90 天，再归档 |
| `history/` | 已失效或被取代的文档 | 永久保留，只维护索引 |
| `ops/` | 打包、热更新、环境等操作流程 | 随流程版本维护 |
| `superpowers/` | SDD 计划和执行记录 | 任务结束后按需归档 |

`docs/` 根目录只放跨模块专题；单模块方案进 `design/`，业务规格进 `spec/`，一次性报告进 `reports/`。不为目录整齐批量改名或搬迁。

## 阅读路由

| 本次要做什么 | 先读 | 再按需进入 |
| --- | --- | --- |
| 任何代码改动 | [AGENTS.md](../AGENTS.md) | 按风险级别选择流程 |
| 找/新增 tools 脚本、确认目录归属 | [tools/README.md](../tools/README.md) | 治理记录见 [tools目录治理方案](agent/tools目录治理方案.md) |
| 分层、依赖、Procedure、资源归属 | [AI架构与代码规范.md](AI架构与代码规范.md) §2 | 对应模块的归属章节 |
| 视图事件、按钮、caller、异步、池化、渲染 | [AI架构与代码规范.md](AI架构与代码规范.md) §2.1、§2.2、§3 | [开发细则](agent/开发细则.md) 对应条目 |
| 引用、类型、命名、风格；生命周期与类型契约扫描 | [开发细则](agent/开发细则.md) | 全工程扫描提示词见「引用与类型」章节；不再查其他文档的同类规则 |
| MVC 职责、Page 与组合层 | [MVC设计规范](agent/MVC设计规范.md) | 架构规范对应模块 |
| 架构迁移进度、哪些模块尚未迁移 | [design/工程架构迁移清单.md](design/工程架构迁移清单.md) | 只按清单判断范围，不把“已实施”当全工程完成 |
| 代码规范、Lambda、注释与架构综合方案 | [design/代码规范与架构综合优化方案.md](design/代码规范与架构综合优化方案.md) | 全面治理方案与规约细则 |
| 工程常量治理与防泛滥路线 | [design/工程常量泛滥治理方案.md](design/工程常量泛滥治理方案.md) | 全仓常量盘点、五层归属矩阵与增量门禁路线 |
| 全工程资源盘点、复用与冗余治理 | [design/工程资源复用与冗余治理方案.md](design/工程资源复用与冗余治理方案.md) | 配套清单：资源全量盘点.csv、资源复用-目录全量汇总.csv、资源复用-重复资源清单.csv、资源复用-prefab盘点.csv、资源复用-未引用候选清单.csv |
| 单例、共享服务、状态作用域 | [单例与状态作用域](agent/单例与状态作用域.md) | — |
| Prefab、Sprite、Spine、导表 | [AI架构与代码规范.md](AI架构与代码规范.md) §5、§7.3 | — |
| 配置枚举、表字段取值、类型与表不一致 | [design/zcds-配置枚举单一真源方案.md](design/zcds-配置枚举单一真源方案.md) | 登记单 `tools/config/config_enums.json`，生成物 `ZCConfigEnums.ts` |
| 定位某功能相关的规格与最小测试集 | [规范路由与最小验证](agent/规范路由与最小验证.md) | 只按行定位，不把路由表当业务要求 |
| 代码审查、基线红归属、报告格式 | [代码审查规范](agent/代码审查规范.md) | [测试基线红清单](agent/测试基线红清单.md)、[审查报告模板](agent/审查报告模板.md) |
| 提交、分支、版本库操作 | [版本库约定](agent/版本库约定.md) | — |
| 临时目录 tmp/ 使用、清理与卫生守卫 | [tmp目录规范](agent/tmp目录规范.md) | 治理台账见 `outputs/hygiene-audit-YYYYMMDD/` |
| 大地图当前实现 | [bigmap-系统实现说明.md](bigmap-系统实现说明.md) | 布局格式见 [bigmap-布局格式.md](bigmap-布局格式.md)，效果图资源见 [bigmap-效果图资源接入.md](bigmap-效果图资源接入.md) |
| 大地图剩余范围与早期决策 | [bigmap-系统落地方案.md](design/bigmap-系统落地方案.md) | 与实现说明冲突时以当前实现和协议为准 |
| 大地图基地、编辑器 | [bigmap-基地建筑交互改进方案.md](bigmap-基地建筑交互改进方案.md)、[bigmap-策划编辑器方案.md](bigmap-策划编辑器方案.md) | 按各文状态头区分已做与待做 |
| 对局、领地、章节地图表现 | [zcds-表现层与领地规范.md](zcds-表现层与领地规范.md) | 章节地图实现见 [章节地图动画与点击反馈实现说明.md](章节地图动画与点击反馈实现说明.md) |
| 对局子系统（捕获、投射物、匹配、联机、性能、旧技能） | [zcds-capture.md](zcds-capture.md)、[zcds-projectiles.md](zcds-projectiles.md)、[zcds-matching-preload.md](zcds-matching-preload.md)、[zcds-local-multiplayer.md](zcds-local-multiplayer.md)、[zcds-performance.md](zcds-performance.md)、[zcds-legacy-skill-runtime.md](zcds-legacy-skill-runtime.md) | 按文件名定位 |
| 索敌、目标选择、仇恨与切换规则 | [design/zcds-索敌机制落地方案.md](design/zcds-索敌机制落地方案.md) | 当前口径见开篇，实施与验证见 §9，卡牌价值与导表见 §10；§2～§8 为历史评估 |
| 对局 HUD、六边形视图决策、趣味中立资源 | [ZCGameHUD.md](ZCGameHUD.md)、[ZCHexView设计决策.md](ZCHexView设计决策.md)、[zcds-趣味中立资源.md](zcds-趣味中立资源.md) | — |
| 卡牌阵容与获得英雄展示 | [CardLineup蓝湖改版说明.md](CardLineup蓝湖改版说明.md)、[spec/获得英雄全屏界面规格.md](spec/获得英雄全屏界面规格.md) | — |
| 界面 / 弹窗统一进出场动效、章节地图模块入场 | [UI统一动效实现说明.md](UI统一动效实现说明.md) | 曲线真源 `framework/ui/UIMotion.ts`，节奏表 `app/main/MainHudMotion.ts` |
| 协议与跨端规则 | [slg-协议接入说明.md](slg-协议接入说明.md) | 跨端资源规则见 [spec/领地随机资源跨端规则.md](spec/领地随机资源跨端规则.md) |
| 构建、热更新、MCP、微信包体 | [热更新方案.md](热更新方案.md)、[ops/一键打包安卓+热更新流程.html](ops/一键打包安卓+热更新流程.html)、[MCP接入指南.md](MCP接入指南.md)、[wechatgame-构建与包体.md](wechatgame-构建与包体.md) | — |
| 追溯旧参数、旧实现 | [history/README.md](history/README.md) | 只作参考，不升级为当前要求 |

## 状态约定

每份非长期规范文档在标题下第一段写状态，便于区分当前信息与历史：

- `> 状态：在用（YYYY-MM-DD 核对）。剩余事项见 §x。`
- `> 状态：实现说明（最后核对 YYYY-MM-DD）。`
- `> 状态：时点报告（YYYY-MM-DD），结论不代表当前状态。`
- `> 状态：已归档（YYYY-MM-DD）。现行版本见 …；归档原因 …。`

常青规范（`AGENTS.md`、架构规范、MVC、开发细则、路由表、审查规范、版本库约定）不写状态头。方案标“已完成”前必须核对代码、配置或测试；没有证据的写“待核实”。

## 维护规则

- 同一规则只维护一处：工作方式与边界在 `AGENTS.md`，分层与运行时在架构规范 §2～§3，类型与命名在开发细则，MVC 在 MVC 设计规范，测试路由在路由表，审查判据在代码审查规范。其他文档引用，不复制整段。
- 路由真源只有 [agent/规范路由与最小验证.md](agent/规范路由与最小验证.md) 和 [zcds-表现层与领地规范.md](zcds-表现层与领地规范.md) 的分节表。其他文档表格不写完整 `tests/xxx.test.ts` 路径；需要提测试时省略 `tests/` 前缀。
- 移动带路由行的文档前，先把路由行迁到主表，再移动，最后跑 `npm run verify:route`。
- 方案完成 30 天后、时点报告 90 天后归档到 `history/YYYY/`；移动前更新所有引用，归档后在该文首段写归档日期、现行版本和原因，并登记 [history/README.md](history/README.md)。
- 文档内链接用相对路径，移动后逐条核对可解析。引用图片前先确认文件存在；`docs/` 根目录现存少量说明配图（png），不再新增无引用图片，验收优先写成数值、断言或命令。
- 新增或移动文档后跑 `npm run verify:hygiene`，并检查根目录没有遗留散件。
