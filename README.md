# 占城大师（Cocos Creator 3.8）

Cocos Creator 3.8.8 + TypeScript 工程，从 `D:\City1001\client` 的 2.4.11 工程迁出，已接入登录、主界面、领地章节地图、卡牌对局、大地图与基地建造、角色养成等业务模块。

## 运行

1. 使用 Cocos Creator **3.8.8** 打开 `D:\City1001\Demo3.8`。
2. 等待首次资源导入完成。
3. 打开 `assets/Root.scene`（正常游戏入口；各平台构建配置的 `startScene` 与 `profiles/v2/packages/preview.json` 的预览起始场景均指向它）。
4. 点击预览运行。`assets/TestKapai.scene` 是技能调试台，需要时在编辑器中手动打开；它不改变上面的游戏启动链。

游戏启动链：`Root.scene` → 热更新检查（`ProcedureUpdate`）→ 登录（`ProcedureLogin`）→ 登录后加载（`ProcedurePostLogin`）→ 主界面（`ProcedureMain`）→ 匹配（`ProcedureMatching`）/ 对局（`ProcedureGame`）。

主界面底部页签：商店、英雄、角色、领地（主城）、挑战、联盟、世界。各页签的业务模块、关卡与弹窗交互以 `docs/` 对应规格和页面实现为准。

编辑器预览时，浏览器会受到旧后台 CORS 策略限制。另开一个终端运行本地代理即可读取真实配置和服务器列表：

```powershell
npm run proxy
```

代理只监听 `127.0.0.1:8099`，并只允许源工程使用的 CDN、COS 与登录中心地址。

## 代码结构

```text
assets/
├── Root.scene                 # 正常游戏入口
├── TestKapai.scene            # 技能调试台（手动打开）
├── resources/                 # resources 首包（配置、公共 UI/美术等）
├── bundles/
│   ├── battle/                # 对局资源（ZCGame* prefab、单位、特效等）
│   ├── main-pages/            # 主界面各业务页资源
│   └── bigmap/                # 大地图资源
├── remoteRef/                 # 导表产物（配置导出）
└── script/
    ├── app/                   # 业务模块
    │   ├── bootstrap/         # 组合根、Composition、流程装配
    │   ├── procedure/         # Update / Login / PostLogin / Main / Matching / Game
    │   ├── main/              # 主界面（页签、顶栏、宝箱入口等）
    │   ├── territory/         # 领地章节地图（关卡、宝箱、解锁表现）
    │   ├── zcds/              # 对局战斗规则、渲染与 HUD
    │   ├── bigmap/            # 大世界地图与基地建造
    │   ├── card/              # 卡牌、阵容、升级/升星
    │   ├── role/              # 角色装备、宝石、皮肤、天赋
    │   ├── battle/            # 战斗流程与战前协议
    │   ├── login/             # 登录协议、选服与登录页
    │   ├── generated/         # 协议/配置生成代码
    │   └── ...                # league/chat/mail/friend/gift/store/activity 等业务
    ├── core/                  # 纯 TS 核心（资源、配置、事件、数学、时间等）
    ├── framework/             # 框架层（UI、事件、网络、Procedure、音频等）
    ├── platform/              # Cocos / 小游戏 / 热更新平台适配
    ├── engine/                # 引擎辅助工具
    └── lib/                   # protobuf 与协议生成产物
client_proto/protoCompiled.proto   # 协议真源
tools/                         # 导表、校验、热更新、地图编辑器等工具链
tests/                         # 平铺测试（索引见 tests/README.md）
```

## 目录约定

- `docs/`：文档；`agent/` 规范、`design/` 方案、`spec/` 规格、`ops/` 构建发布、`reports/` 报告、`history/` 归档。
- `tests/`：测试；保持平铺，索引见 `tests/README.md`。
- `logs/`：运行日志，按 `YYYY-MM-DD/` 存放；根目录禁止 `*.log`。
- `tmp/`：临时产物；`outputs/`：发布/审计产物。
- 根目录只放 `AGENTS.md`、`README.md`、`package*.json`、`tsconfig.json` 等入口与配置。

## 验证

安装一次开发依赖后运行：

```powershell
npm install
node tools/verify/verify.mjs route   # 改动文件 → 应跑的最小用例集
npm run verify:quick                 # 相对基线零新增检查（快速）
npm run verify                       # 相对基线零新增检查（最小用例集 + tsc）
npm test                             # 全量分批运行（只报结果，不比基线）
npm run verify:guards                # 护栏用例与根目录洁净检查
npm run verify:hygiene               # 仅根目录洁净检查
```

说明：工程存在长期基线红（`tmp/verify/baseline.json`），不要用“跑一遍全绿”判断改动安全，统一看 `verify` 的「相对基线零新增」。`assets/script/framework` 仍保留部分迁移遗留模块，新增代码不要依赖它们；待清理项见 `docs/agent/` 与审查报告。