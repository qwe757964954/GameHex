# 工程 Agent 约定

Cocos Creator 3.8.8 + TypeScript。

## 工作方式

1. 改前先查工作区；保留用户已有改动，不顺手格式化、重构或回退无关文件。
2. 先明 feature、流程、数据来源与资源归属。有 `.codegraph/` 时先用 `codegraph_explore` / `codegraph explore` 查符号、调用链与测试；缺失再用 `rg`/定向读取，不自建索引。
3. 不重复读源码，只读本次相关规范；独立查询批量执行，输出限关键片段与失败信息。
4. 优先复用既有模式、类型、常量、加载器与测试夹具，不另建平行状态机或工具类。
5. 改文件顺手更新 `tmp/svn-staged.txt`；SVN 提交以暂存单为准直接唤起弹窗（全量用 `commit --all`），禁自主对未暂存文件做 diff/检索/全盘审计。

## 目录与文件归属

- 根目录仅放工程入口与配置（`AGENTS.md`、`README.md`、`package*.json`、`tsconfig.json`、`.gitignore`、`.mcp.json`、`funplay-cocos-mcp.config.json`），提交前跑 `npm run verify:hygiene`。
- 文档进 `docs/`，测试平铺 `tests/`，脚本进 `tools/<域>/`（白名单见 [tools/README](tools/README.md)），日志进 `logs/YYYY-MM-DD/`，临时与产物进 `tmp/`、`outputs/`（`tmp/` 规则见 [tmp目录规范](docs/agent/tmp目录规范.md)）。

## 工程约束与业务需求

- 工程约束规定实现方式，业务规格描述功能，历史记录仅供追溯。不自行补充业务需求，不把具体参数或旧范围升级为全工程红线。
- 本次明确变更同步落实到代码、配置与相关测试；旧参数/旧测试不是拒绝变更的依据，无关行为保持原样。涉及协议或资源事实先核实契约，禁止单侧修改。
- 只读本次相关规格；规格、历史与当前需求冲突时说明差异，无法确定目标再询问。

## 按风险选择流程

按风险执行，不因宽泛技能触发词叠加流程；技能按需加载，默认单 Agent。

- **低（文案/常量/局部样式/文档）**：定位 → 修改 → 针对性验证；纯文档只核引用与完整性。
- **中（业务规则/状态/异步/生命周期）**：先明输入/输出、错误/取消语义与不变量，再追调用链并补回归测试。
- **高（跨模块/新系统/归属重构/契约变更）**：先做简明设计与计划，再分步实现并验证边界；已确认不重复确认。
- 先跑绑定最小验证集，公共契约变更再扩范围；通过且无新改动不重跑。

## MVC 职责与数据流

新增/重构 feature 遵守以下职责；详见 [MVC 设计规范](docs/agent/MVC设计规范.md)。

| 角色 | 负责 | 禁止 |
| --- | --- | --- |
| Model（M） | 业务状态、规则、不变量；输出状态变化 | 引用 Cocos 节点、控制视图、广播全局 UI 事件 |
| View（V） | 生命周期、输入、幂等渲染；经 EventMgr 派发意图 | 持有 Controller/Entry、业务回调、业务扣费与网络请求 |
| Controller（C） | 接收意图/推送，调用 Model/仓库，输出展示数据/命令；管请求、时钟与资源归属 | 堆积领域算法、用节点状态当业务真源 |

事件流：`View → Intent → Controller → Model/Repository → Controller → 只读 ViewState / 展示命令 → View`。
组合层（`app/bootstrap` Composition 或既有 Entry）创建并持有 M/C/V，流程持有组合对象；Page 不创建、保存或释放 Controller/Entry，只报告实际功能事件。禁止回调穿透；可用性用 `hasXxx`/`canXxx` 表达，事件在 `onInit`/`onLoad` 绑定，不加「只绑一次」门闩，按钮 handler 不重复判 `interactable`。

## 通用红线

- **模块与导出**：跨模块调用难以单看函数名判断归属时优先 `import * as 模块名`；私有辅助留模块内；需要持有状态/生命周期时再建类；改公开导出前先查生产调用方与测试。
- **依赖方向**：`app/bootstrap → app/procedure、app/<feature>/application、view → core`；`platform` / `framework → core`。`core` 纯 TS（且由 `tools/verify/tsconfig.strict.json` 锁死 `strict: true`），禁引 `cc`/framework/app/platform、直接 I/O 或全局服务；`framework` 不依赖 feature/`Procedure*`；adapter 不放业务规则。
- **统一入口**：页面经 `GameRoute` 导航；正式资源、配置、网络经 `AssetService`、`ConfigService`、`NetworkTransport` 或既有 repository/gateway，feature 禁直调 `resources.load`/`fetch`。规则放 `model/domain` 或 `core`。
- **异步与取消**：`await`/Promise 后必查失效与取消；tab 换页销毁、弹窗默认 `cache=false`，优先 `onViewReady` 或 `if (!await this.nextPopupFrame()) return;`（后禁再堆 `isValid`/`disposed`）；流程预加载判 `context.cancelled`。同步事件、生命周期与 `schedule` 不重复判 `isValid`。
- **归属与释放**：caller 传真实宿主；退出统一解绑事件、缓存与请求，普通组件销毁调 `GameNet.removeCaller(this)`；取消须释放回调并让 Promise 以 `false` 落定。
- **渲染与热路径**：render 幂等、全量赋值，不为 Cocos 自带同值早退的属性/方法外包判等（见[开发细则](docs/agent/开发细则.md)）；动画用 `startedAt` + 纯函数算进度；`update` 不加载资源、查全局配置、造临时数组/节点或混业务规则。
- **单例与引用**：单例限唯一共享服务，明初始化与重置归属（见[单例与状态作用域](docs/agent/单例与状态作用域.md)）。必填 Inspector 用 `null!`，真可空用 `| null`；禁 `as any`、`!.` 或静默 `?.`；未开 `strictNullChecks` 处先窄化可空值，`await` 前存局部引用。
- **交互、Prefab 与适配**：交互节点挂 `cc.Button`（NONE、`target=null`），在 `onInit`/`onLoad` 用具名方法与 `this` 绑 `Button.EventType.CLICK`，禁匿名回调、`.bind(this)` 与 `TOUCH_END` 兜底。Prefab/Scene 经 Funplay Cocos MCP 验证刷新；脚本造节点必挂 UITransform，CUSTOM Sprite 设 `_isTrimmedMode=false`。适配走 Cocos Widget，禁 `fit()` 或监听窗口改写 Widget 尺寸。
- **生成物保护**：未经明确要求不改生成文件及 `library/temp/build/native`。

## 按需读取（修改前必中对应项）

| 本次涉及 | 读取入口 |
| --- | --- |
| 单例、共享服务、状态作用域 | [单例与状态作用域](docs/agent/单例与状态作用域.md) |
| MVC 职责、Page 与组合层 | [MVC 设计规范](docs/agent/MVC设计规范.md) + [架构规范](docs/AI架构与代码规范.md) 对应章节 |
| 分层、Procedure、视图事件、caller、异步、渲染 | [架构规范](docs/AI架构与代码规范.md) §2、§2.1、§2.2、§3 |
| 引用、类型、命名、常量归属、函数体换行 | [开发细则](docs/agent/开发细则.md) |
| Prefab、Sprite、碎图、Spine、导表、配置枚举 | [架构规范](docs/AI架构与代码规范.md) §5、§7.3；[配置枚举单一真源](docs/design/zcds-配置枚举单一真源方案.md) |
| 对局、领地、奖励/HUD 表现与路由 | [规范路由与最小验证](docs/agent/规范路由与最小验证.md) |
| 大地图、基地玩法 | [大地图实现说明](docs/bigmap-系统实现说明.md) |
| 代码审查、门禁与基线红 | [代码审查规范](docs/agent/代码审查规范.md)；[测试基线红清单](docs/agent/测试基线红清单.md) |
| 提交、发布与版本库操作 | [版本库约定](docs/agent/版本库约定.md) |

## 验证与交付

- 视图意图改动跑 `tests/view-intent-events.test.ts`；caller 改动跑 `tests/callback-owner.test.ts`；`core/` 改动跑 `npm run verify:strict`；共享工作区提交前优先跑 `npm run verify:gate:staged`（基于 `tmp/svn-staged.txt` 白名单）与 `npm run verify:guards`。
- 测试直接 import 真实实现，不复制算法；结构约束用守卫，规则用行为测试，引擎行为用探针（架构规范 §6）。
- 交付简述修改文件、关键边界、实际验证命令/结果与未覆盖风险；未运行不声称通过。
- 规则维护：入口只放 MVC 与通用约束，根文件维持 6～8 KiB。
