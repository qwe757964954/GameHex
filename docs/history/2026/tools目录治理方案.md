# tools 目录治理方案

> 已归档（2026-12-21）。工具迁移已完成，白名单由工具目录维护。现行说明见[工具目录说明](../../../tools/README.md)。以下为历史材料，不作为操作指令或验收依据。

> 状态：实现说明（2026-12-17 治理执行）。目录规则与白名单维护在 [tools/README.md](../../../tools/README.md)；本文件记录本次治理的范围、迁移口径与验证结果。

## 1. 问题

治理前 `tools/` 顶层平铺 163 个文件：战斗特效生成器（`build_*_fx.py` 34 个，彼此还 `import build_dart_attack_fx`）、预览脚本（`preview_*.py/ts` 35 个）、技能设计案一次性脚本、美术切图/图标迁移脚本、一次性补丁与探针混在一起；与既有的类别子目录（`verify/`、`config/`、`dev/`、`map-editor/`、`hotupdate/`、`proto/`、`ref/`、`art/`、`ui/`、`probes/` 等）形成两套格局，新增脚本无所适从，`__pycache__` 散落 6 处。

治理原则与根目录治理一致：**不删脚本**（它们记录了美术/配置/特效的生成口径，按引用判定价值），只做**按职责归类 + 统一入口白名单 + 修断链路 + 防回流守卫**。

## 2. 治理结果

`tools/` 顶层从 163 个文件收敛为 **8 个白名单入口 + 17 个分类子目录**：

- 顶层保留：`README.md`、`check-root-hygiene.mjs`、`check-tmp-hygiene.mjs`、`check-tools-hygiene.mjs`、`cocos-easing-loader.cjs`、`test-index.mjs`、`benchmark_zcds.ts`、`pvp_card_check.py`。
- 移动 **158 个文件**到 8 个目录（映射全量见 `outputs/tools-hygiene-20261217/migration-map.csv`）：

| 目录 | 数量 | 内容 | 代表脚本 |
| --- | --- | --- | --- |
| `fx/` | 34 | 战斗特效/弹道/单位与怪物特效预制体生成器（含公共基座 `build_dart_attack_fx.py`） | `build_maladi_guo_fx.py`、`build_warrior_qi_fx.py`、`resize_fx_frames.py` |
| `preview/` | 35 | 表现预览与曲线对照（`preview_*.py` 与 `*_curves.ts` 成对） | `preview_chest_animation.py`、`preview_chest_curves.ts` |
| `art/` | 25 | 美术资源加工/生成（含原顶层两张散图） | `split_cloud_layers.py`、`gen_chest_open_frames.py`、`spine_dur.py` |
| `skill-design/` | 22 | 技能设计案与设计文档一次性脚本（append/fill/redesign/状态审计） | `audit_skill_design_status.py`、`redesign_passives_v2.py` |
| `probes/` | 20 | 只读探针、扫描与复核脚本 | `scan_class_scope.mjs`、`verify_magnet_plan.ts`、`who_locks.py` |
| `ui/` | 12 | UI 预制体生成与修补 | `add_role_nav_lock.py`、`gen_territory_hero_flight_prefab.py` |
| `oneoff/` | 9 | 无明确归属的一次性数据/代码补丁留档 | `patch_territory_cloud_gap.py`、`build_city_waves.py` |
| `dev/` | 1 | 仓库维护辅助 | `repair_prefab_refs.mjs` |

另清理 `tools/**/__pycache__` 6 个（未入库缓存，脚本运行时自动重建）。

## 3. 断链修复

- **脚本内部（67 个文件）**
  - Python 根目录定位加深一层：`os.path.dirname(...dirname(abspath(__file__)))` 由两层改三层，`Path(__file__).resolve().parents[1]` 改 `parents[2]`；`who_locks.py` 的 `tmp/skip_pids.json` 与 `make_decor_overview.py` 的输出路径同步修正。
  - `build_treant_purple_attack_fx.py` 的 `sys.path` 指向 `tools/fx`，保证 `import build_dart_attack_fx` 仍成立。
  - `mark_skill_design_status.py` 去掉写死的 `D:/Alan/Project/.../tools`，改为脚本自身目录。
  - TS 预览脚本相对导入由 `../assets`、`../tests`、`./cocos-easing-loader.cjs` 改为 `../../assets`、`../../tests`、`../cocos-easing-loader.cjs`。
  - 脚本内说明/调用里写死的 `tools/<旧名>` 统一改为新路径（如预览脚本 `subprocess` 调 `tools/preview/*_curves.ts`）。
- **仓库引用（127 个文件、335 处）**：`docs/`、`tests/`、`assets/script` 注释、`tools/` 其他脚本中的 `tools/<旧名>` 全部替换；4 个测试（batch45/46/49/67）按路径读取生成器的位置同步更新为 `tools/fx/...`。
- 迁移前已失效的 4 条文档引用（`tools/probe_targeting.ts`、`tools/build_ice_slam_fx.py`、`tools/add_barracks_skill_unlock.py`、`tools/spine_dur2.py`）为历史遗留，本次未新增也未顺手修改，留待对应文档归档时处理。
- **SVN 工作副本收口**：158 个旧路径执行 `svn delete`（状态 `D`）、158 个新文件 + 4 个新目录 + `tools/README.md` + `check-tools-hygiene.mjs` + 本方案执行 `svn add`（状态 `A`）；`tmp/svn-staged.txt` 同时登记新旧路径。`tools/dev/svn-stage.mjs commit` 的增量过滤原先只保留磁盘存在的路径，会丢弃 `D` 态删除项，已改为按 `svn status` 保留 `D` 态路径（`pruneFiles` 原有语义），增量 `commit --dry-run` 验证保留 158 条删除项。

## 4. 防回流

- 目录规则与归属表：`tools/README.md`（新增）。
- 守卫：`tools/check-tools-hygiene.mjs`（`npm run verify:tools-hygiene`），校验 `tools/` 顶层只允许 8 个白名单文件与 17 个登记目录，违规时按文件名给出建议目录；已接入 `tools/verify/run-guards.mjs`（`verify:guards` / `verify:code-guards`）。
- `AGENTS.md`「目录与文件归属」补一行：脚本进 `tools/<域>/`，白名单见 `tools/README.md`。

## 5. 验证

| 检查 | 结果 |
| --- | --- |
| `node tools/check-root-hygiene.mjs` | 通过（8 个白名单文件） |
| `node tools/check-tools-hygiene.mjs` | 通过（25 个条目：8 白名单文件 + 17 分类目录） |
| `node tools/verify/verify.mjs route` | 通过（路由表与引用一致） |
| 137 个移动的 `.py` AST 解析 | 0 错误 |
| 29 条移动的 `.ts/.js/.mjs` 相对导入解析 | 0 未解析 |
| 旧路径残留扫描（`tools/<旧名>`） | 0 处 |
| `tests/verify-route.test.ts`、`tests/definition-integrity.test.ts` | 14/14 通过 |
| `node tools/verify/run-guards.mjs --code-only` | `tools-hygiene` 通过；`ast-guard` 因并行改动 `ZCBarracksInfoView.ts` 报的 1 条在并行改动修复后复跑通过 |
| `tests/svn-stage.test.ts` | 2/2 通过；增量 `commit --dry-run` 保留 158 条 `D` 态删除项，待提交 500 项 |
| 读取生成器的 4 个特效用例 | `zcds-batch67…` 6/6、`zcds-warrior-qi-batch49` 13/13 通过；`zcds-skill-range-ring-batch45`、`zcds-meteor-slam-batch46` 能正常读取 `tools/fx/` 下生成器，各余 1 条断言失败来自并行改动中的运行时 `area`/`ground` 层回归，与本迁移无关 |
| 二次治理：`node tools/check-tools-hygiene.mjs` | 通过（25 个条目；config 顶层 14 个管线文件 + `patches/`） |
| 二次治理：199 个移动 `.py` AST / 79 个 js·mjs `node --check` | 均 0 错误；Python 本地模块导入 0 未解析；JS 相对导入 0 未解析（`gen_config_enum_meta.mjs` 的 `./ZCConfigEnums` 为生成模板字符串） |
| 二次治理：旧路径残留扫描（`tools/config/<旧名>`） | 0 处；`tools/config/patches/` 引用 349 处 |
| 二次治理：`gen_config_enums.mjs --check` / `gen_config_enum_meta.mjs --check` | 枚举 18 个、错误 0、告警 0；元数据类型 5/职业 4/阵营 4/品级 4、错误 0、生成物最新 |
| 二次治理：`config-enum-single-source` + `verify-route` + `definition-integrity` | 20/20 通过 |

## 6. tools/config 二次拆分（2026-12-17）

`tools/config/` 顶层原有 292 个文件原样平铺（199 py、80 js/mjs、2 json、1 java、1 md 等）。按「在用管线留顶层 + 一次性/批次补丁进 `patches/`」二次治理：

- **顶层保留 14 个**：`README.md`、`export_tafang.mjs`、`validate_skill_pipeline.mjs`、`project_skill_plan.mjs`、`gem_modifier_config.mjs`、`client_table_exclusions.mjs`、`gen_config_enums.mjs`、`gen_config_enum_meta.mjs`、`config_enums.json`、`skill_param_schema.mjs`、`skill_param_schema.json`、`fix_pvp_skill_numeric_ids.js`、`ref_table_io.js`、`EsonCli.java`。
- **移入 `patches/` 278 个**：一次性/批次配置修补、补表、迁移脚本，以及公共读取库 `xlsx_read.py`（随 Python 补丁同目录导入）；全量映射见 `outputs/tools-hygiene-20261217/config-migration-map.csv`。
- **路径修正（65 个 py、76 个 js/mjs）**：`__file__` 寻根统一加深一层（`dirname` 链 +1、`parents[2]`→`parents[3]`、多段 `'..'` join 多补一级）；JS `__dirname` 相对路径同步多一级（`../..`→`../../..`、`../../../doc`→`../../../../doc` 等）；`patches/` 内 `ref_table_io` 引用统一改 `../ref_table_io.js`（含 `patch_magdi_mushroom.js`、`patch_maladi_guo.js` 的无扩展名写法，共 77 处）。另修复 `sync_card_attack_anim.py` 的 `sys.path` 指向 `tools/art`（上次迁移 `spine_dur.py` 后遗留断链）。
- **引用同步（155 个文件、349 处）**：全仓 `tools/config/<旧名>` → `tools/config/patches/<旧名>`；`tools/config/README.md` 增「目录约定」并更新表格脚本路径，`tools/README.md` 同步 config 描述与二次治理记录。
- **防回流**：`tools/check-tools-hygiene.mjs` 增加 `tools/config/` 顶层白名单（14 文件）、只允许 `patches/` 子目录、`patches/` 保持扁平且不得与顶层同名。
- **SVN**：工作副本 r2272 已包含旧路径删除与 `patches/` 新增（`svn status tools/config` 无 `D`/`?` 残留）；剩余 README/守卫/文档改动进 `tmp/svn-staged.txt`。

## 7. 后续建议

`tools/map-editor/` 仍有约 110 个文件未动其内部结构，下一轮可按同样口径做入口白名单与脚本分类。