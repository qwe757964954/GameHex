# 塔防 Excel 命令行导表

策划仍然以 Excel 为唯一编辑入口。默认命令复用 `D:\City1001\doc\eson` 自带的 POI、fastjson 与导表规则，不需要打开 SWT 界面：

```powershell
npm run config:export
```

默认顺序：

1. eSon 批量读取 `D:\City1001\doc\塔防数据配置`。
2. 自动叠加 `outputs\skill_pipeline_20260926` 中的 J、K、PVP 三份闭环兼容表。
3. 生成宝石试点修改器，把 `pvpSkillPlan` 投影到 K 表导出的 `armySkillLevelUp.modfiy`。
4. 在临时目录校验技能、状态、修改器、单位和服务端表；校验失败不会发布半套 JSON。
5. 更新 `doc\塔防数据配置\json`、客户端压缩 JSON 和 TypeScript 类型。

三份兼容表可以继续直接由策划修改；如果以后已经把它们覆盖回正式 Excel 目录，可关闭默认叠加：

```powershell
npm run config:export -- --no-default-overlays
```

也可以显式叠加任意单表或多表：

```powershell
npm run config:export -- --no-default-overlays `
  --overlay "D:\配置\J-技能表.xlsx" `
  --overlay "D:\配置\K-卡牌升级.xlsx"
```

只校验当前客户端导表结果：

```powershell
npm run config:validate
```

明确同步到本机已编译后端的配置目录：

```powershell
node tools/config/export_tafang.mjs --sync-server-run
```

如果后端源码仓库存在，可另外提供其资源目录：

```powershell
npm run config:export -- --server-source-dir "D:\server-source\src\main\resources\tafang"
```

### 宝石攻击和生命试点

`B-宝石.xlsx` 的「宝石属性」中，头盔攻击（`type=101`）和生命（`type=102`）七档只在 J 列「生效数值（攻击/生命）」录入各档数值。保留原词条 ID 和修改器引用。J 表「修改器」的原 ID 行保留作为导出记录，效果数据和文案从宝石表生成。

这两组词条使用默认 eSon 命令导出。发布前校验客户端及服务端的宝石修改器引用，并核对试点数值和显示文案。验证源表可先运行 `node tools/config/export_tafang.mjs --no-publish`。

旧 `TFDocGenerator.exe` 仍可手动选择，但它当前对 J 表会报告导出失败，不能作为默认流水线：

```powershell
npm run config:export -- --engine tf
```

命令不会调用 `update-db`，也不会刷新或重启后端进程。配置同步完成后，由开发者选择热加载或重启时机。Proto 继续由后端维护；本流水线只发布双方共用的 JSON 字段契约。

## 目录约定

- 顶层只保留在用的导表管线、生成器、校验器与共享库：`export_tafang.mjs`、`validate_skill_pipeline.mjs`、`project_skill_plan.mjs`、`gem_modifier_config.mjs`、`client_table_exclusions.mjs`、`gen_config_enums.mjs`、`gen_config_enum_meta.mjs`、`fix_pvp_skill_numeric_ids.js`、`ref_table_io.js`、`skill_param_schema.mjs`、`skill_param_schema.json`、`config_enums.json`、`EsonCli.java`。
- 一次性/批次配置修补、补表、迁移脚本统一放 `patches/`（扁平平铺，含公共读取库 `xlsx_read.py`；`ref_table_io.js` 留在顶层由 `patches/` 通过 `../ref_table_io.js` 引用）。`patches/` 内脚本按 `tools/config/patches/` 层级用 `__file__`/`__dirname` 向上寻根。
- `tools/check-tools-hygiene.mjs` 校验顶层白名单与 `patches/` 扁平结构；新增管线文件需同步登记守卫白名单。

## 技能参数袋 schema（S6）

`pvpSkillPlan.skillParamJson` 的合法键按 behaviorKey 固化在 `tools/config/skill_param_schema.json`，`tools/config/validate_skill_pipeline.mjs` 对每行做两项检查：键必须在 schema 内、required 键必须齐全；没有 behaviorKey 的行（普攻数值袋）不校验。

```powershell
node tools/config/skill_param_schema.mjs            # 查看按当前 remoteRef 归纳出的 required / optional
node tools/config/skill_param_schema.mjs --write    # 固化 schema（策划新增键后跑一次，再导表）
node tools/config/skill_param_schema.mjs --audit    # 报告表里有、代码静态扫描无人读的键（启发式，动态拼键会误报）
```

2026-12-01：`roar` 的 `roarAllyShieldRatio` 已随表改为代码读取的 `roarShieldRatio`（`ZCSkillResolutionSystem.castRoar`），但存量 `remoteRef/pvpSkillPlan.json` 还是旧键，`--write` 会重新写回死键，所以这次只同步了这一条 schema。正式发布后再跑一次 `--write`，把 `secondary_fan` 等新 behaviorKey 一起归并。

## 无头 eSon 中断的常见原因

老 eSon 对每个无法取值的格子弹 GUI 对话框再继续；`EsonCli` 没有窗口，第一条对话框就把整本工作簿后续 sheet 全部丢掉（表现为 `skillAttr / skillEffect / pvpSkillPlan` 等“不存在”连锁报错）。最常见诱因是数值列里出现**公式格**（如 `=A56+10`、`=IF(...)`），POI 读成 FORMULA 后 eSon 走数值分支拿不到缓存值。排查：把 `messageBox` 换成 stderr 打印的同名 `SwtFrame` 垫片放到 classpath 最前面跑一次 `EsonCli`，即可看到“sheetName / 字段 / 行列 + 异常”原文；修复方向是把公式格改为值。

2026-12-01 实例：`docProps/app.xml` 显示 `J-技能表.xlsx` 最后一次保存是 `Openpyxl 3.1.5`，另存把整簿公式的 `<v>` 缓存全部清空，于是 `skillLevelUP` 的 icon 列（`=E上一行` 下拉）在第 184 行报 `Cannot get a numeric value from a text cell`，后续 `skillAttr / skillBuff / pvpSkillPlan` 全被丢掉。修复脚本（均默认 dry-run，位于 `patches/`）：

| 脚本 | 处理 |
| --- | --- |
| `patches/fix_skill_levelup_icon_excel.py` | `战斗中卡牌` E 列 icon 下拉公式 → 字面值（以后改兵种图标要整组改值） |
| `patches/fix_j_skill_formula_cache.py` | `技能属性` F 列 numberType、`技能总表` A58~A63 保留公式并补回 `<v>` 缓存 |

**不要用 openpyxl 保存 `J-技能表.xlsx`**；必须批量改时走上表的 zip 级手术。

2026-12-10 实例：`S-商城.xlsx` 同样被 `Openpyxl 3.1.5` 保存，`关卡礼包商城` 的 `level` 下拉（`=B19+3`，B20:B34）和 `充值档位` 的 1806 个公式格缓存全空。导表在 `guankaGift.json` 的 `[B,21]` 报同一条错误；只补 B20:B34 还会在 `充值档位` 的 `productid` 与模板行继续报。修复：用 Excel 打开后全量重算并保存（公式保留、缓存回填），B20:B34 仍为公式，值为 38..80；`充值档位` 重算结果与历史 `payChannel.json` 字段零差异。该表也不要再用 openpyxl 另存。

## 策划表定点补丁（zip 级手术）

只改 `J-技能表.xlsx` 个别单元格时不要整簿另存（openpyxl 会把 XFD 维度页按 16384 列重写，体积涨到几百 MB）。下面两个 `patches/` 脚本默认 dry-run，`--apply` 才写回，写前自动备份到 `_backup\`，写后回读校验：

| 脚本 | 改什么 |
| --- | --- |
| `patches/patch_secondary_fan_low_hp_guard_excel.py` | `PVP技能配置` M 列 behaviorKey：`skill_params` → `secondary_fan` / `low_hp_guard` |
| `patches/patch_roar_shield_key_excel.py` | `PVP技能配置` AC 列 skillParamJson：死键 `roarAllyShieldRatio` → 代码消费的 `roarShieldRatio`（68023 L3 友军护盾） |

死键来源是 `node tools/config/skill_param_schema.mjs --audit`；改完仍要跑 `npm run config:export` 发布。

## 卡牌 UI 美术（一张源表四个 sheet）

源表 `D:\City1001\doc\塔防数据配置\PVP-卡牌美术.xlsx`，一个维度一个 sheet；每个 sheet 的 A1 决定导出的 json 名（沿用同目录 `Z-装备`、`S-商城` 的多 sheet 约定）。首列是维度值，其余列是该维度下的图种。

| sheet | A1 → 客户端 json | 主键 | 列（首列勿改） | 行 |
| --- | --- | --- | --- | --- |
| 品级 | `cardUiArtRarity.json` | `rarity` | `name` 展示名（普通/稀有/史诗/传说）/ `sort` 列表排序权重 / `face` 卡面 / `disc` 垫盘 / `frame` 卡框 / `diamond` 详情品质图 / `enumId` | 4：`gold purple blue green` |
| 职业 | `cardUiArtClass.json` | `class` | `name` 中文名 / `sort` 列表排序权重 / `badge` 职业角标 / `boardHero` 布阵占位 / `enumId` | 4：`warrior mage archer tank` |
| 阵营 | `cardUiArtCamp.json` | `camp` | `name` 中文名（阵营图标改由阵容页固定图提供，表内不再存路径）/ `enumId` | 4：`huaguo mogu penzai jiangshi` |
| 类型 | `cardUiArtType.json` | `enumId` | `name` 中文展示名 | 5：`1 金矿 / 2 兵营 / 3 防御塔 / 4 城墙 / 5 主城` |

品级/职业/阵营三个维度值在美术表里仍用英文 id：品级 `gold/purple/blue/green`，职业 `warrior/mage/archer/tank`，阵营 `huaguo/mogu/penzai/jiangshi`；同时新增 `enumId` 列与运行时数字 id 对齐。英文值只作为 `cardUiArt*` 的资源键，不再等于运行时枚举值。
运行时 `ZCCardRarity`、`ZCAttackTrait`、`ZCCampTrait` 已全部数字 id：品级 `4=gold 3=purple 2=blue 1=green`，职业/阵营 `1..4`；`pvpCard` / `monsterCard` 的 `rarity` 与 `traits.attack/camp` 直接存数字，解析时按数字白名单校验。四张卡牌美术表用 `enumId` 对齐数字 id；`gen_config_enum_meta.mjs` 从 `cardUiArtType/Class/Camp/Rarity` 生成 `ZCConfigEnumMeta.ts`，业务侧消费生成物，`ZCConfigEnums.ts` 不再生成 `*_NAMES`。`pvpTile.rarityWeights` 的键同步改成 `0..4`（0=抽空），`zcGuide.rewards[].rarity` 也改成 `0..4` 数字值，`levelInfo.gradeProModifier` 的键改成 `1..4`；`pvpBond.target` 的 `any` 是语义哨兵，仍保留字符串。生成器对数字枚举输出 `export enum`，不再额外生成 `export type X = (typeof X)[keyof typeof X]`；`ZCStatId` / `ZCTextStatId` 这类字符串标识键仍用 `const + 字面量联合`。

`name` 与 `sort` 是维度元数据，不与美术资源冲突：

- `name` 用于中文展示。枚举元数据生成器校验同表展示名唯一，重复时报告表名和行。运行时检查名称非空，职业与阵营按数字 id 匹配。
- `sort` 是阵容列表的排序权重（0 最前），与行序无关：品级 `gold 0 / purple 1 / blue 2 / green 3`，职业 `archer 0 / mage 1 / warrior 2 / tank 3`（注意职业行序是 warrior/mage/archer/tank，和排序权重不同）。`sort` 必须是非负整数且同表唯一。

现状：这两列的解析结果挂在 `ICardArtConfig.lineup` 上，表已是唯一数据源。`CardLineupTypes` 里的 `resolveCardClass` / `resolveCardCamp` / `cardClassName` / `cardCampName` / `cardRarityName` / `sortLineupCards` / `tallyDeck*` 都从这里取，代码里不再有职业名、阵营名、品级展示名、traits 中文或排序权重。

品级展示名只有一个可编辑源：表 `name` 列。运行时由 `CardRepository.loadArtConfig()` 与 `ZCGameLoader` 解析后调 `ZCCombatCatalog.setCardRarityMeta(...)` 注入（同时注入 `name` 与 `sort`）；`DEFAULT_CARD_RARITY_META` 只在表尚未加载的纯 model 场景兜底，日常改文案只改表。

品级档位（1=绿 … 4=金，对局里算建筑耐久与产出加成）也不再手写：`rarityRank` 由注入元数据的 `sort` 反序位置派生（绿 sort 3 → 1、金 sort 0 → 4），改表权重档位自动跟随。品级 id 数组由 `ZCCardRarity` 枚举在 `ZCCombatCatalog` 派生，`CardLineupTypes` 只是 re-export；职业/阵营同理，数组是枚举的运行时投影，表行集合必须与它一致，`pvpCard.traits` 的数字取值必须落在 `ZC_ATTACK_TRAITS / ZC_CAMP_TRAITS` 内 —— 三条都有 `tests/card-dimensions-single-source.test.ts` 钉住。

纵向一行一个维度值，横向一列一个图种——加一种图只加一列，不用给 24 条键各加一行。
`path` 都是资源相对路径，不带扩展名或 `/spriteFrame`。每个 sheet 的表头六行：A1 表名、第 2 行类型码、第 3 行中文说明、第 4 行主键（仅首列）、第 5 行字段名、第 6 行类型（资源列 `string`、`sort` 列 `int`）、第 7 行起数据。

品级表（`cardUiArtRarity`）：

| rarity | name | sort | face | disc | frame | diamond |
| --- | --- | --- | --- | --- | --- | --- |
| gold | 传说 | 0 | `image/card/common_img_kp_01` | `image/card/kpzr_di_01` | `image/frame/common_img_pzk_01` | `image/carddetail/identity/icon_quality_legendary` |
| purple | 史诗 | 1 | `image/card/common_img_kp_02` | `image/card/kpzr_di_02` | `image/frame/common_img_pzk_02` | `image/carddetail/identity/icon_quality_epic` |
| blue | 稀有 | 2 | `image/card/common_img_kp_04` | `image/card/kpzr_di_04` | `image/frame/common_img_pzk_04` | `image/carddetail/identity/icon_quality_rare` |
| green | 普通 | 3 | `image/card/common_img_kp_03` | `image/card/kpzr_di_03` | `image/frame/common_img_pzk_03` | `image/carddetail/identity/icon_quality_uncommon` |

职业表（`cardUiArtClass`）：

| class | name | sort | badge | boardHero |
| --- | --- | --- | --- | --- |
| warrior | 战士 | 2 | `icons/card/yx_zhiye_zs` | `icons/cardHead/wandouyouxia` |
| archer | 射手 | 0 | `icons/card/yx_zhiye_ss` | `icons/cardHead/wandouyouxia` |
| mage | 法师 | 1 | `icons/card/yx_zhiye_fs` | `icons/cardHead/jiezhanshi` |
| tank | 坦克 | 3 | `icons/card/yx_zhiye_tk` | `icons/cardHead/jiezhanshi` |

阵营表（`cardUiArtCamp`）：

| camp | name |
| --- | --- |
| huaguo | 花果 |
| mogu | 蘑菇 |
| penzai | 盆栽 |
| jiangshi | 僵尸 |

用途（谁用）：`face`/`disc` 阵容页卡库与槽位；`frame`/`boardHero` 布阵页卡池与空槽；`badge` 卡面 / 布阵页角标；`diamond` 升级/详情页品质菱形。职业/阵营统计条图标与站台光效由 `CardArtProvider` 的固定映射提供，不走表；角色立绘统一由 `pvpCard.headIcon` 经 `ICardArtConfig.heroIcons` 解析（支持 `icon` 表键和 `icons/cardHead/...` 直路径，推荐直路径），原 `hero` 雕像兜底已下线。

两个易错点：`face` 编号是 01金 / 02紫 / 03绿 / 04蓝（≠ 显示顺序，别按"蓝=03"改）；`diamond.*` 统一指向 `image/carddetail/identity/icon_quality_{legendary,epic,rare,uncommon}`，按金/紫/蓝/绿对应传说/史诗/稀有/普通，四张同前缀，别再写回已退役的 `diamond_*` / `quality_purple` 顶层切图。

解析与校验：`CardArtConfig.parseCardArtConfig(tables, iconRows)` 把两张出图矩阵表合成同一份 24 条 `ICardArtKey → path`，消费方契约不变（`CardArtProvider` / 页面零改）。逐表校验未知维度值、重复维度值、非法路径，最后用 `REQUIRED_CARD_ART_KEYS` 校验齐全（清单由 `ZC_CARD_RARITIES × face/disc/frame/diamond` + `ZC_CARD_CLASSES × badge/boardHero` 唯一推导，测试与文档别另写死数量）；`cardUiArtCamp` 只校验 `camp` / `name`，不再要求图片列。

角色专属图仍由 `pvpCard.headIcon` 提供（`ICardArtConfig.heroIcons`，同一列兼容表键与直路径），与两张出图表的 `paths` 是两套真源；详情 Controller 在提交新卡前准备立绘与品质帧，View 不临时读配置。

品级表 `frame` 列那 4 张图（`image/frame/common_img_pzk_01..04`）同时是**全工程通用品质框**：七日 / 活动 / 礼包 / 战令 / 挂机 / 首充 / OS 排行榜都调 `app/common/QualityFrameArt.ts`（`qualityFrameName` / `QUALITY_FRAME_NAMES`），各模块只转发、不再重算 `common_img_pzk_0N`。两处是同一批图但语义不同：卡牌卡框按品级 id 取表列，通用品质框按物品品质档 `clamp(floor(q)-1,1,4)` 直取（既有约定：品质 1~2 → 01、3 → 02、4 → 03、5+ → 04），不要把两者互相改成对方的算法。2026-12-24 统一：`resources/image/common/cu_quality_01..08` 与 `main-pages/image/card_lineup/common_img_pzk_01..04` 副本已删除，道具 / 角色 / 章节宝箱 1..7 档与塔防品级框均复用本套 `image/frame/common_img_pzk_0N`（无第 8 档）。

改表流程：

1. 改 `PVP-卡牌美术.xlsx` 里对应的 sheet（品级 / 职业 / 阵营 / 类型），首列维度值勿改；新增品级/职业/阵营时，先扩 `CardLineupTypes` 的 `ZC_CARD_RARITIES/ZC_CARD_CLASSES/ZC_CARD_CAMPS`（`ICardArtKey` 会随类型自动扩展，`tests/card-dimensions-single-source.test.ts` 守卫白名单与生成物一致）。
2. 导表（上方 `config:export`，或下方单表迁移命令）；每个 sheet 导出自己 A1 声明的 json，不需要改文件名。
3. 把图落到对应目录：`image/card`、`image/frame`、`image/carddetail`、`icons/card`、`icons/cardHead`。
4. 跑 `npx tsx --test tests/card-art-config.test.ts`：校验三张出图矩阵合成齐全、路径合法、每个文件真实存在。
5. 提交 `cardUiArtRarity.json` / `cardUiArtClass.json` / `cardUiArtCamp.json` / `cardUiArtType.json`（含各自 `.meta`）。

单表迁移（保留其他已生成类型）：`python tools/ref/ref_ref_type_all_gen.py <原始JSON目录> --table cardUiArtRarity`（class / camp / type 同法）。四张表已在 `refGen` / `TRefName` / `TRefName2` 登记（`IRefcardUiArtRarity` / `IRefcardUiArtClass` / `IRefcardUiArtCamp` / `IRefcardUiArtType`）；改字段后走一次全量导表即可同步，单表迁移只用于局部修补。`RefBase.ts` / `RefMgrBase.ts` 及 `ref_RefBase_gen.py` 已下线，不再生成。

`PVP-卡牌美术.xlsx` 原有的单 sheet（40 行 `key/path` 长表，导出 `cardUiArt.json`）已被这四个 sheet 取代，源文件内不再保留该 sheet；改表前的单表版备份在 `D:\City1001\doc\塔防数据配置\_backup\PVP-卡牌美术-单表版-20261105.xlsx.bak`。`assets/remoteRef/cardUiArt.json(.meta)` 已于 2026-11-13 随旧图标清理一并删除；`ref_type_all.d.ts` 里仍保留 `"cardUiArt.json"` 历史条目（生成器未重跑），别再用 `RefMgr.cardUiArt` 取美术配置。

