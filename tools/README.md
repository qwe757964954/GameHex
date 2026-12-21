# tools/ 工具脚本入口

> 状态：在用（2026-12-17 治理）。守卫：`npm run verify:tools-hygiene`（已接入 `npm run verify:guards`）。

`tools/` 放仓库级的开发、构建、验证与美术/配置处理脚本；运行时业务代码在 `assets/script/`，不要混放。

## 顶层白名单（不得新增散落文件）

`tools/` 顶层只允许分类子目录 + 以下入口文件：

| 文件 | 用途 |
| --- | --- |
| `check-root-hygiene.mjs` | 根目录卫生守卫（`npm run verify:hygiene`） |
| `check-tmp-hygiene.mjs` | tmp 目录卫生守卫（`npm run verify:tmp-hygiene`） |
| `check-tools-hygiene.mjs` | 本目录卫生守卫（`npm run verify:tools-hygiene`） |
| `cocos-easing-loader.cjs` | 单测 `--require` 的 `cc` 缓动替身 |
| `test-index.mjs` | `tests/README.md` 测试索引生成（`index:tests`） |
| `benchmark_zcds.ts` | ZCDS 性能基准（`benchmark:zcds`） |
| `pvp_card_check.py` | 导表后卡牌单位列体检（`tools/config/export_tafang.mjs` 调用） |
| `README.md` | 本文件 |

## 分类目录

| 目录 | 放什么 |
| --- | --- |
| `verify/` | 验证门禁、守卫与审计（`verify.mjs`、`run-guards.mjs`、各 guard 与审计脚本） |
| `config/` | 导表、配置生成与配置修补脚本（顶层只留在用管线与共享库，一次性补丁在 `config/patches/`，见 `config/README.md`） |
| `dev/` | 本地开发与仓库维护辅助（cors-proxy、svn-stage、prefab 修复） |
| `fx/` | 战斗特效/弹道/单位特效预制体生成器（`build_*_fx.py` 家族，内含 `build_dart_attack_fx` 公共基座） |
| `ui/` | UI 预制体生成与修补脚本（`add_*`、`gen_*_prefab`、`patch_*_prefab`） |
| `art/` | 美术资源加工与生成（切图、图标迁移、序列帧、Spine 时长等；`sources/` 放下游输入源图） |
| `preview/` | 表现预览与曲线对照脚本（`preview_*.py` + `*_curves.ts` 成对） |
| `skill-design/` | 技能设计案与设计文档的一次性脚本（append/fill/redesign/状态审计） |
| `probes/` | 只读探针与诊断脚本（probe/scan/inspect/dump/find/verify 复核） |
| `oneoff/` | 无明确归属的一次性数据/代码补丁留档（只作追溯，不主动重跑） |
| `map-editor/` | 大地图编辑器（独立工具，见其目录内说明） |
| `hotupdate/` | 热更新构建与发布链 |
| `proto/`、`proto-debugger/` | 协议生成与调试 |
| `ref/` | 配置表引用压缩与类型生成 |
| `hooks/` | Git hooks |
| `package-private-keys/` | 包体私有密钥（构建用，勿外传） |

## 新增脚本放哪

1. 先按上表找归属目录，已有目录能用就不建新目录。
2. 常用跨域入口才允许登记进 `tools/` 顶层白名单（同步改 `check-tools-hygiene.mjs` 与本节表格），其余一律进分类子目录。
3. 脚本以仓库根为 `cwd` 写相对路径；用 `__file__` 定位仓库根时注意层级：`tools/<域>/x.py` 需要 `parents[2]` / 三次 `os.path.dirname`。
4. 脚本间调用写仓库根相对路径 `tools/<域>/<脚本>`；同目录 Python 模块可直接 `import`。
5. 一次性脚本用完仍留在对应分类目录，不回流 `tools/` 顶层，不落到仓库根或 `tmp/`；`tools/config/` 顶层只放导表管线与共享库，一次性/批次补丁进 `tools/config/patches/`。
6. 移动/改名脚本前先全局搜索 `tools/<旧路径>`（含 `docs/`、`tests/` 与其他脚本注释）并同步更新；提交前跑 `npm run verify:tools-hygiene` 与 `npm run verify:route`。

## 首次治理（2026-12-17）

`tools/` 顶层 163 个散落文件收敛为 8 个白名单入口 + 17 个分类子目录；清理 `__pycache__` 6 个。映射与台账见 `outputs/tools-hygiene-20261217/`，方案见 [tools目录治理方案](../docs/history/2026/tools目录治理方案.md)。

## 二次治理（tools/config，2026-12-17）

`tools/config/` 顶层 292 个文件拆为 14 个在用管线/共享库 + `patches/` 278 个一次性/批次补丁；`check-tools-hygiene.mjs` 同步校验 config 顶层白名单与 `patches/` 扁平结构。映射见 `outputs/tools-hygiene-20261217/config-migration-map.csv`。