# 大世界地图与基地建造（BigMap）实现说明

> 状态：当前实现说明（最后核对 2026-11-16）。§1 的“本期”指 2026-10-17 个人战斗版范围；联盟、战盟、跨服、赛季、商店仍未实现，后续变化以代码、协议和配置为准。
> 验证：按 [规范路由与最小验证](agent/规范路由与最小验证.md) 的 bigmap 行选例。
> 需求源：策划文档《植物大地图系统》（未入库），当前口径以代码、协议和配置为准。
> 落地记录：2026-10-17 的范围为**纯玩家个人战斗版**（当时未实现联盟 / 战盟 / 赛季 / 商店 / 托管 / 战斗加速），不是后续需求的永久禁止范围。
> 代码：`assets/script/app/bigmap/` · 配置：`assets/remoteRef/bigmap*.json`（由策划 Excel `BigMap-*` 表导出）
> 本文记录对应阶段的业务与实现；修改时结合当前明确需求、相关协议/配置和章节更新核对，不能据旧范围自行增加或拒绝功能。旧入口中的大地图范围、参数与 UI 演进见[历史记录](history/2026-10-31-旧入口业务与表现记录.md)，仅供追溯。

---

## 1. 范围与状态

| 模块 | 内容 | 状态 |
| --- | --- | --- |
| 基地建造 | 5×5 六边建造区、按格摆放不重叠、建造队列（1→3）、升级前置、资源田产出与主动收获、离线结算 | ✅ |
| 建筑解锁 | **唯一来源 = 冒险章节通关**，真源是服务端 `ChapterInfo.chapters`（第 1 章主城 / 2 章资源田 / 3 章货币田 + 解锁升级 / 4 章科技树 / 5 章功能建筑 / 6 章装饰），见 §5.7 | ✅ |
| 世界地图 | 40×40 六边格、确定性种子生成、四层环形城池（个人层可打、其余画灰）、20 只野怪、1 个玩家基地 + 16 个 NPC 基地 | ✅ |
| 城池解锁 | 「章节 + 开服天数 + 前置城池已占领」三重条件，4 条并行链共 12 座 | ✅ |
| 攻城 | 行动力消耗、城防扣减、势力范围外伤害 −20%、打穿 + 战功达标 = 占领并发奖 | ✅ |
| 野怪 | 逐级解锁（攻 5 级需先通 4 级）、击杀发奖、刷新 CD | ✅ |
| 界面 | 全代码线框图：顶栏资源 / 大地图 / 建造区 / 建造列表 / 详情面板 / 队列条 | ✅（示意稿） |
| 未做 | 商店、赛季、联盟、战盟、托管战斗、战斗加速、实时排名 | 按用户要求排除 |

> **入口**：主界面底栏第 7 格「世界」（`MainTab.World`）—— 2026-10-21 起大地图不再有单独的悬浮按钮，
> 点格子直接 `BigMapEntry.open`。打开后是一层覆盖页，切 tab 不会销毁。

世界入口首屏：页面、世界地图预制体与美术并行准备，首次绘制前同时注入贴图和头像；战斗冷返回直接聚焦目标格，基地地块等切入基地模式再创建。世界覆盖页完成初始化后上报主流程首屏就绪。SLG 数据同步与页面准备并行，缺少回包时不阻塞世界显示；基地操作仍等服务端快照就绪，关页或换号后迟到回包按原生命周期守卫失效。

战斗切入成功后，`ProcedureMain` 可保留同账号的 SLG 覆盖页与地图资源域，停用画面、网络订阅和轮询，释放下层主城页与集结展示会话。返回时复用地图节点和世界模型，恢复订阅、刷新 SLG / 可见据点快照并定位战斗目标；账号改变或改走其他流程立即销毁保留页。

---

## 2. 数值推算（第一版，全部可改配置）

正式流程是「策划 Excel → eSon 导表 → `assets/remoteRef/*.json`」。本次本机没有 eSon 源目录
（`D:/City1001/doc/塔防数据配置` 不存在），所以用一次性脚本 `tools/config/patches/gen_bigmap_tables.py`
把**推算数值**直接写成项目统一的 `{"k":[...],"v":[[...]]}` 压缩格式。

**改公式 → 改脚本常量 → `python tools/config/patches/gen_bigmap_tables.py` 重跑即可**，不要手改 JSON。
脚本写盘前会校验「表头字段数 == 每行值个数」，防止解压后整行错位这种极难发现的脏数据。

### 2.1 建筑

| 建筑 | id | 类型 | 解锁章节 | 数量上限 | 1 级消耗（粮/木/铁） | 1 级耗时 |
| --- | --- | --- | --- | --- | --- | --- |
| 主城 | 71001 | 1 | 1 | 1 | 200/150/100 | 30s |
| 粮食田 | 71002 | 2 | 2 | 3 | 120/90/60 | 20s |
| 木材田 | 71003 | 2 | 2 | 3 | 120/90/60 | 20s |
| 铁矿田 | 71004 | 2 | 2 | 3 | 120/90/60 | 20s |
| 货币田 | 71005 | 3 | 3 | 1 | 150/100/80 | 25s |
| 科技树 | 71006 | 4 | 4 | 1 | 300/250/200 | 40s |
| 建造队列 | 71007 | 5 | 5 | 1 | 400/300/250 | 45s |
| 装饰雕像 | 71008 | 6 | 6 | 2 | 100/80/60 | 15s |

升级曲线（第 L 级）：

```
消耗   = 基础消耗 × L^1.6
耗时   = 基础耗时 × L²
非主城建筑上限 = 主城当前等级     （maxOtherLevel/preBuildLevel 双保险）
资源栏上限 = 800 × L^1.5          （主城 resCap，只卡粮/木/铁；货币不设上限）
```

> L² 的耗时是刻意做的：L1→L2 只要 30~120s，方便 Demo 里几分钟走完全链路；
> 越高越慢，正式版按留存目标再调。

### 2.2 资源产出

| 建筑 | 资源 | 每小时 | 累积上限 |
| --- | --- | --- | --- |
| 粮食田 | grain | 40 × L | 480 × L |
| 木材田 | wood | 30 × L | 360 × L |
| 铁矿田 | iron | 20 × L | 240 × L |
| 货币田 | coin | 15 × L | 180 × L |

- 累积上限 = 12 小时产量，`produceCap ≥ producePerHour` 在解析时强校验。
- 离线结算最多 8 小时（`offlineMaxHours`），所以「离线一个月」也只按 8 小时发。
- 初始资源：粮/木/铁 800、货币 200、行动力 120（=`staminaMax`）。

### 2.3 城池

4 条并行链 × 3 座 = 12 座个人层城池，落在半径 **18** 的环上（`cityRing1`），
按 `slot / slotCount` 均匀分布；内层另有 8 座军团壁垒（半径 12）、4 座战盟王城（半径 6）、1 座王座（中心），
全部 `available = 0`，只作为「本期不开放」的灰点。

| 等级 | 战功倍率 | 占领积分 | 上榜战力 | 等级系数 | 行动力 | 最低占领战功 | 城防 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1.5 | 300 | 800 | 1.1 | 20 | 800 | 1600 |
| 2 | 2.0 | 600 | 1500 | 1.2 | 30 | 1600 | 2600 |
| 3 | 3.0 | 1200 | 2600 | 1.3 | 45 | 3200 | 4200 |
| 4 | 5.0 | 2400 | 4200 | 1.4 | 60 | 6400 | 7000 |
| 5 | 8.0 | 4800 | 6000 | 1.5 | 80 | 12000 | 11000 |

链的解锁（`unlockChapter` / `openDay`）：

```
101(2章,第0天) → 102(3章,第0天) → 103(4章,第1天)
104(2章,第0天) → 105(3章,第0天) → 106(4章,第1天)
107(2章,第0天) → 108(4章,第1天) → 109(5章,第2天)
110(3章,第0天) → 111(4章,第1天) → 112(5章,第2天)
```

`prevCityId` 表示必须**占领**前一座才解锁后一座 —— 光打穿不算。

### 2.4 战斗公式

```
攻击力 = 420 + 180 × (主城等级 - 1)                    # 主城等级是唯一战力来源
伤害   = round(攻击力 × 势力范围系数)                   # 联机：目标城 ≠ 所处城池（SlgGameInfo.toCampId）⇒ ×0.8
                                                      # 离线 / 未归属（toCampId=0）：超出 radiateCapacity 格 ⇒ ×0.8
战功   = 边际递减(伤害) × 城池战功倍率 × 名次系数 × 拥挤系数
边际递减(d) = 3000 × (1 - e^(-d/3000))                 # d = 3000 时约 63%，d = 30000 时 95%
名次系数：1~10 名查表 100/90/85/80/75/71/68/65/62/60，之后每名 -3%，下限 30%
拥挤系数 = 0.5 + 0.5 × e^(-0.5 × (人数-1))              # 1 人 = 1.0，3 人 ≈ 0.68
```

占领条件：`城防 ≤ 0` **且** 本轮累计战功 ≥ `minOccupyWarScore`。
占领后城防回满、战功清零、发 `rewardCoin` 货币，并把城池写进 `occupiedCityIds`（下一环立刻解锁）。

一击伤害 420 ⇒ 1 级城要 4 刀（城防 1600），跟「一分钟内能打下第一座城」的目标对齐。

### 2.5 野怪

| 等级 | 名称 | 占格 | 行动力 | 战功 | 城防 | 刷新 | 掉落（粮/木/铁/货币） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 腐化幼苗 | 1 | 10 | 200 | 600 | 120s | 100/80/60/40 |
| 2 | 腐化藤蔓 | 1 | 15 | 400 | 1200 | 180s | 200/160/120/80 |
| 3 | 腐化蘑菇 | 2 | 20 | 800 | 2400 | 300s | 300/240/180/120 |
| 4 | 腐化树精 | 2 | 30 | 1600 | 4800 | 600s | 400/320/240/160 |
| 5 | 腐化巨花 | 4 | 40 | 3200 | 9000 | 900s | 500/400/300/200 |

数量 6/5/4/3/2（共 20 只），落位环带按等级由内向外（1 级在环 3~5，5 级在环 8~11，`monsterRingMax = 11`）。

---

## 3. 代码结构

```
assets/script/app/bigmap/
├── model/                       # 纯 TS，零 cc / 零 framework
│   ├── BigMapTypes.ts           # 全部契约（枚举 / 配置接口 / 实例接口 / 存档结构）
│   ├── BigMapConfig.ts          # 12 张表 → 强类型配置 + 边界校验（错了当场抛）
│   ├── BigMapWorld.ts           # 确定性种子生成世界 + 六边距离
│   ├── BigMapUnlock.ts          # 三条解锁链（建筑 / 城池 / 野怪），返回人话原因
│   ├── BigMapBase.ts            # 摆放 / 队列 / 升级 / 产出 / 收获 / tick
│   ├── BigMapBattle.ts          # 攻城 / 野怪结算、战功公式、占领判定
│   ├── BigMapTerritoryColor.ts  # 势力配色（图着色，保证相邻不同色）
│   └── BigMapSaveData.ts        # 内存存档结构 + 新档 + 脏档修复（不落盘）
├── application/                 # 时序、状态编排、把规则翻译成视图数据
│   ├── BigMapModel.ts           # 状态与规则门面：视图只认它
│   ├── BigMapController.ts      # 意图 / 推送编排
│   ├── BigMapConfigLoader.ts    # ConfigService → parseBigMapConfig
│   ├── BigMapSaveKeys.ts        # 运行时状态槽 + 内存存储（单测 / 编辑器预览用）
│   └── BigMapEntry.ts           # 配置 / 冒险进度 / 页面 / 服务端仓储 的唯一接线处
└── view/                        # 只管画与输入
    ├── BigMapTheme.ts           # 线框配色 + 势力色板 + Graphics 画板/按钮工具
    ├── BigMapWorldView.ts       # 大地图（地形层一次画、势力范围层一次画、标记层按需重画、拖拽缩放拾取）
    ├── BigMapBaseView.ts        # 5×5 建造区
    ├── BigMapPage.ts            # 页面装配（顶栏资源带 / 面板 / 模式切换 / 心跳）
    └── (入口在 `main/MainTabHost` 的「世界」格，不再有独立的悬浮按钮)
```

依赖方向严格遵守 `AGENTS.md`：`bootstrap → procedure | view → core`，`model` 不 import 任何上层。
`view` 里没有任何规则判断 —— 所有 `if（够不够钱 / 解没解锁 / 能不能占）` 都在 `model`。

### 3.1 为什么世界是「种子生成」而不是读死数据

`buildBigMapWorld(config, seed)` 是**纯函数**：同 `config + seed` 必得同一张地图。
它把地形（哈希）、城池（按槽位落环）、野怪（按等级落环带）、基地（环带内互斥 ≥3 环）全部算出来，
所以：

- 存档只存「玩家状态」（建筑 / 队列 / 资源 / 占领），不存地图 → 存档小、改版不炸；
- 单测能反复断言同一张地图；
- 联机版把 `seed` 换成服务器下发的 worldId 即可，模型不用改。

> ⚠️ 别用 `Math.random()`。同一份配置每次进页面地图都不同，存档里的格子 id 会全部指错地方。

### 3.2 六边距离的坑

`hexGridLogicalPoint` 的相位是 `column % 2 === 0 ? -phase : +phase`（偶数列下移半格），
所以 axial 转换必须是 `r = row - (column + (column & 1)) / 2`。
写成 `- (column & 1)` 会让每个格子的 6 个邻居里有一个算成 2 环 ——
`tests/bigmap-world.test.ts` 的「相邻格距离恒为 1」就是钉这个的。

---

## 4. 配置表清单

| 表名 | 行数 | 说明 |
| --- | --- | --- |
| `BigMap-世界地图配置` | 1 | 尺寸 / 环半径 / 基地分布 / NPC 数量 / 野怪环上限 |
| `BigMap-建筑配置` | 8 | 类型 / 占格 / 上限 / **解锁章节** / 排序 |
| `BigMap-建筑升级` | 41 | 各级消耗 / 耗时 / 前置 / 主城上限 / 资源上限 / 属性加成 |
| `BigMap-建筑产出` | 20 | 每小时产量与累积上限 |
| `BigMap-资源定义` | 5 | 名称 / 图标 / 初始量 |
| `BigMap-队列配置` | 1 | 队列上下限 / 取消返还 / 离线时长 / 建造区尺寸 / 升级解锁章节 |
| `BigMap-城池配置` | 25 | 层级 / 是否开放 / 解锁章节 / 开服天数 / 前置城池 / 槽位 |
| `BigMap-城池等级` | 5 | 战功倍率 / 占领积分 / 门槛 / 行动力 / 城防 |
| `BigMap-名次系数` | 10 | 1~10 名的战功系数 |
| `BigMap-积分规则` | 1 | 边际递减上限 / 名次外延 / 拥挤系数 / 越界伤害削减 |
| `BigMap-野怪配置` | 20 | 等级 / 占格 / 行动力 / 战功 / 城防 / 刷新 / 掉落 |
| `BigMap-行动力配置` | 1 | 上限 / 恢复间隔 / 每日购买次数 |

字段名 camelCase，端标记沿用原稿（1 = 双端读，3 = 仅客户端，0 = 策划备注）。

---

## 5. 操作说明（线框示意版）

| 操作 | 结果 |
| --- | --- |
| 底部「基地建造 / 大地图」 | 互斥切换两个视图（按钮文案 = **点下去会去哪**，屏幕上永远只有一个） |
| 地图拖动 / 滚轮 / ± 按钮 | 平移与缩放；「回家」把镜头对准自己的基地 |
| 点菱形块 | 选中城池 → 右侧显示状态 / 距离 / 城防 / 战功 / 预计伤害 → 「攻打」 |
| 点小圆点 | 选中野怪 → 「攻打」（未解锁时显示需先通关几级） |
| 点蓝色六边形 | 切到基地建造 |
| 左侧建造列表点一行 | 进入摆放模式 → 点空地放置；再点一次同一行取消 |
| 点已建成的建筑 | 升级（第 3 章解锁；主城等级不够会拒绝并说明原因） |
| 点详情里的「移动」→ 再点空地 | 把这栋建筑搬过去（协议 `CmdSlgBuildMoveReqMsg`，见 §5.5） |
| 点建造中的格子 | 取消建造并按 `cancelReturnRate` 返还 |
| 点已建成建筑时右下的「收取 N」 | 收这一块的产出（受仓库上限截断） |
| 切底部页签 | 关掉大地图并回到目标页（页面内不再有「返回」按钮） |

> 2026-10-21 用户口径：删掉顶栏的「返回」「植物大世界」标题「一键收取」三样，
> 顶栏只留五个货币胶囊（`HEADER_HEIGHT` 128 → 88），高度还给地图。

### 5.1 配色口径（地块 / 势力范围）

| 元素 | 规则 | 实现 |
| --- | --- | --- |
| 地块默认色 | **一律沙地本色** `#CFAF8C`，地形只保留极轻冷暖差 | `BigMapWorldView` 的 `TERRAIN_TINT`（**乘算**，只能压暗） |
| 势力范围 | **整片势力范围**（布局里的 `rangeHex`，线上 30~88 格/城）逐格填势力色，填充半透明（α≈40%），地块纹理透上来 | `paintTerritory` + `BIGMAP_TERRITORY_COLORS` |
| 势力归属（2026-10-28） | **我占据的城池** → 整片范围**绿**；**其他玩家占据** → **红**（这两种填充更实，α≈59%，压过中立色） | `IBigMapCityView.territoryOwner`（`bigMapTerritoryOwnerOf`）+ `BIGMAP_TERRITORY_SELF_COLOR` / `BIGMAP_TERRITORY_ENEMY_COLOR` |
| 打不了的据点（2026-11-26） | 配置层「打不了」（`IBigMapCityView.unplayable`：本期未开放 / 未解锁）→ 整片范围**中性灰 `#757575`**（α≈52%）。**不看 `state`**（服务器快照会把它改写成 `open`） | `BIGMAP_TERRITORY_LOCKED_COLOR` / `BIGMAP_TERRITORY_LOCKED_FILL_ALPHA`，见 §「打不了的据点地块改灰」 |
| 相邻势力 | **不同色**；邻接取布局的 `adjacentCityIds`（编辑器按范围实际咬合推导），没有布局时按 10 格距离兜底 | `assignTerritoryColorSlotsFromAdjacency` / `assignTerritoryColorSlots`（DSATUR 图着色，`model/BigMapTerritoryColor.ts`） |
| 城池状态 | 走**角标**颜色（可打/已占领/未解锁），不占用地块颜色；**例外：己方占据的城角标转绿**，与那片地同色 | `cityTint` / `city.territoryOwner === 'self'` 分支 |

> 🔴 **色板里不许有红族与绿族**（2026-10-28 用户口径：*「除了红色和绿色外，用任意颜色填充」*）。
> 红绿是**归属状态色**：一旦色板里还留着苔绿/砖红，玩家就分不清「这块地是我的」和「这只是某一方势力」。
>
> 🔴 **色板一律冷色系**（同日追加口径：*「将橙色和黄色都改成偏冷色系，一定要和背景图的颜色区分开」*）。
> 地图底是暖沙 `#CFAF8C` + 暖赭石装饰 ⇒ 橙 / 黄压上去 41% 等于没染。色相只取 **青 → 蓝 → 紫**
> （HSV 165°~335°）：天蓝 211° / 青碧 176° / 紫罗兰 273° / 藕荷 307°（主 4 色，真布局只用这 4 个），
> 其余（蓝紫 / 石板蓝 / 青灰 / 深青）是几何兜底才用到的备用近色。
> 守卫：`tests/bigmap-transparent-tiles.test.ts` 按 HSV 色相判，出现红族 / 绿族 / 暖色直接红。

**「范围」和「占格」是两份数据，别混用**（2026-10-22 用户口径：「范围内所有地块都上色，
现在只有城池所在的地块上了色」）：

| 字段 | 内容 | 消费方 |
| --- | --- | --- |
| `IBigMapCitySite.hexIds` | 城池本体，4~6 格 | **点击命中 / 占位互斥**（`cityByHex`、`bigMapOccupantOf`） |
| `IBigMapCitySite.rangeHex` | 势力范围，线上 30~88 格 | **染色**（`paintTerritory`）|
| `IBigMapCitySite.adjacentCityIds` | 范围真实相接的邻城 | **配色邻接图**（保证相邻不同色）|

颜色的两个坑：

- `Sprite.color` 与地形色是**乘算**，只能把地块压暗。想要"偏蓝"得把 RGB 里另外两个通道压下去，
  所以地形色一旦取得太浓，整张图会花成迷彩 —— 颜色让给势力染色，地形退成近看才分得出的细节。
- 势力色**不能**用 `cityId % 色板长度`：城池按环上槽位排布，取模必然让环上相邻两座城撞色，
  换一座城的 id 还会整片错位。图着色是唯一稳的做法。
- `rangeHex` 如果是「城池本体 + 半圈」（7 格）这种退化数据，代码改得再对，屏幕上也几乎看不出变化 ——
  这类数据用 `tools/map-editor/gen_bigmap_ranges.ts` 补算（加权 Voronoi + 连通性修补 + 邻接推导）。
  线上 `world_01` 已用它重算：25 座城、1445/1600 格有主、每城 30~88 格、全部单块、邻接度 3~7。

补算势力范围（改完布局跑一次 `verify_bigmap_world`，确认没碰坏别的东西）：

```
npx tsx tools/map-editor/gen_bigmap_ranges.ts                    # 处理线上 world_01 并写回
npx tsx tools/map-editor/gen_bigmap_ranges.ts path/to.json --dry # 只算不写
npx tsx tools/map-editor/verify_bigmap_world.ts                  # 校验布局仍与种子世界一致
```

### 5.2 UI 皮肤：领地页 HUD 那套（2026-10-22 第二轮）

用户口径：*「将世界玩法的 UI 风格改成领地玩法的 ui 风格，按钮的样式，题头底板的样式，弹窗样式 /
删除植物大地图的文字」*。追问后确认：**走领地页顶部 HUD 那套深色卡，不是底部菜单栏的木牌**
（第一轮曾按「和底部菜单栏保持统一」做过木牌，本轮整条替换）。

改之前世界页贴的是 `image/concept/ui/*.png` 那张**深色铁框 + 铆钉**概念图（该批概念图已删库；`concept/ui/` 这层已于 2026-11-30 拍平为 `concept/`）；现在照抄领地页语法：
**地图顶到屏幕边，只有几张浮在上面的深色卡**（玩家卡 / 资源条），没有任何通栏底板。

| 元素 | 用什么 | 出处 / 尺寸 |
| --- | --- | --- |
| 资源卡 / 详情弹窗 / 建造面板 / 队列条 | `drawBigMapCardPanel` 手画：近黑描边 2px → 卡面（各收 2px）→ 铜金细线 1px（再收 2px） | 色值取自 `hud_player_card.png`，见 `BIGMAP_HUD_COLORS` |
| 题头 | **不要底板、不要文字**（用户要求删「植物大地图」） | 顶栏只留 `ResourceCard` + 收取钮；模式由切换按钮表达 |
| 「基地 / 大地图」切换 | **任务按钮同款三段结构**（2026-10-28）：`hud_task_tab` 底框 111×79 @ y−7.5 ＋ 卡通图标 72 宽 @ y+11.5 ＋ 22 号粗体描边字 @ y−25，节点仍 **122×96** | 照抄 `ui/MainTask/MainTaskEntry.prefab`；基地 = `nav_territory` 石堡，大地图 = `hud_mode_world` 折页地图 |
| 一键收取 / 建造 / 攻打 / 定位 | `btn_quick_fight`（领地页【快速寻敌】那颗 3D 金钮） | `image/main/city`，无九宫边，按宽度压 |
| 弹窗 | 居中模态：全屏暗底 `scrim = 5,10,14,205` + 居中卡（标题金 / 正文米白 / 两颗钮并排） | 暗底与 `TerritorySiteDetail.prefab` 的 `Dim` **逐通道同值** |
| 文字 | 米白正文 + 金色标题，一律 2px 近黑描边 | 压在深色卡/地图上都得有描边，否则字会被吃掉 |

五个坑（都踩过，别重犯）：

1. **`hud_player_card` 没有九宫边**（`.meta` 里 border 全 0），是给固定 335×122 用的；
   面板从 62 高的资源条到 400 高的弹窗都有，SIMPLE 拉伸会把圆角和右上角那块小装饰一起拉糊 ⇒ 手画。
2. **首轮的木牌不能混着留**：`BIGMAP_WOOD_COLORS` / `drawBigMapWoodPanel` / 缎带 `cu_title_brown` /
   扁条 `cu_9g_bar_02` 已**整条退役**，`tests/bigmap-hud-skin.test.ts` 里有反向断言挡回流。
   2026-10-28 起底部菜单栏那两张两态木牌（`cu_ty_btn13` / `cu_ty_btn14`）**也退役**了 ——
   模式按钮换成任务按钮后不再有「木牌皮肤」这条路，`BIGMAP_HUD_UI_KEYS` 里已经没有 `tab_idle/tab_active`。
3. **暗底与卡片必须同生同死**：只亮卡片就是一块浮在地图上的板，没有模态感；`setInfoVisible` 两行都要写。
   暗底要挂 `BlockInputEvents` + 点它 `clearSelection()`（领地页同一个交互）。
4. **标题字删了，`baseTitle` 也一起退役**：世界页不再有标题 Label，「当前在基地还是大地图」由那颗
   模式按钮表达；`BIGMAP_PRESENTATION_TEXT.baseTitle` 已删并留注释。
   **模式按钮的三段结构不能改成 `setSkin`**（2026-10-28）：`createButton` 的 label 永远居中，
   只换底图做不出「图标压框 + 字压图标下沿」的任务按钮观感；文字写的是**下一个**模式
   （在大地图上写【基地】），图标跟着文字走，所以换模式只换 `label.string` + `icon.spriteFrame`，
   **不重建节点**（重建会在点下那一帧闪一下）。
5. **颜色不许写第二份数值**：`BIGMAP_HUD_COLORS.card/rim` 必须等于 `hud_player_card` 的实测色，
   `scrim` 必须等于领地弹窗 `Dim`（测试直接读 prefab JSON 比对），改一边另一边就会红。

改前改后（① 深铁顶栏 ② HUD 卡＋金钮 ③ 弹窗居中模态；示意图已不在仓库内，按下表验收）。

重新生成这张图（只出图，不动游戏代码）：

```
python tools/preview/preview_world_ui_hud.py
```

### 5.3 详情弹窗「一条中线竖排」（2026-10-22 第九轮）

用户口径：*「弹窗内的 icon 和描述以及标题 需要统一居中对齐」*。

改之前三样各偏一边，根因是**用了视口宽当卡片坐标**：

| 元素 | 改前 | 改后 |
| --- | --- | --- |
| 图标 | `fitBigMapSprite(.., -this.size.width / 2 + 80, ..)` ⇒ `-360 + 78 = -282`，**卡片左边界是 -280** ⇒ 压在正文上 | `x = 0`，与标题/正文同一条中线 |
| 标题 | `textCenter = (panelWidth/2 - 24) - textWidth/2 = +86`，专门让开图标 | `x = 0` |
| 正文 | `horizontalAlign = LEFT`，从图标底下起笔 | `CENTER` + `verticalAlign = CENTER` |

排版算法搬到纯函数 `model/BigMapInfoLayout.ts`（零 `cc`，只有数字进出）：

- 顺序是**先算文字、再分空间给图标、空间不够图标让位**（文字优先，不能让 `CLAMP` 静默截字）；
- `titleY = H/2 - 46`；正文下沿 `= -H/2 + (有按钮 ? 78 : 30)`；正文上界 `= titleY - 34`；
- 剩余空间 `room < 56` ⇒ `iconVisible = false`（9 行文案的城池详情就是这一档）；
- `centerX` 恒 0 也照样往外吐 —— 留着是为了让「三样在同一条中线」**能被断言**，而不是靠肉眼；
- 两颗按钮都亮时 `secondaryX / primaryX = ∓76`，只剩一颗时归 0（不再各偏一边）。

三个坑：

1. **卡片子节点一律用卡片局部坐标**。`this.size.width` 是视口 720，父节点 `InfoPanel` 只有 560；
   这类错位编译不报错、只在实机穿帮。
2. **`Label.verticalAlign` 默认 TOP**。正文框是「图标下沿 ~ 按钮上沿」，设了 `CENTER` 才不吃掉下方半框。
3. **`refreshInfo` 必须拆两层**。内容方法里有 6 个提前 `return`，排版若不单独跑一轮，
   空态/缺图态就是上一次的残留布局 ⇒ `refreshInfo() = refreshInfoContent() + applyInfoLayout()`。

`tests/bigmap-info-layout.test.ts`（15 条）钉住：一条中线、不重叠不越界、不截字、图标让位、
脏输入不出 NaN，外加源码反向守卫（禁 `this.size.width / 2 + 80`、禁 `fitBigMapSprite(this.infoThumbnail`、
必须有 `verticalAlign = CENTER`、必须有 `refreshInfo` 拆分）。

改前改后（① 老排法三样各偏 ② 据点 3 行 ③ 城池 9 行图标让位；橙虚线 = 卡片中线；示意图已不在仓库内，按下列断言验收）。

```
npx tsx tools/preview/preview_bigmap_info_layout_curves.ts && python tools/preview/preview_bigmap_info_layout.py
```

---

### 5.4 蓝湖世界地图与配套弹窗接入（2026-10-23）

世界地图使用植物建筑、顶部短编号牌及主城头像气泡。`BigMapArtLoader` 优先用已有 `hq-base`、`barracks-default` 与 `territory_boss_v1`；概念建筑图继续用于基地生产建筑。脚底对齐台面，编号牌随可见建筑高度上移；编号牌与头像的显示、点击、裁剪共用标记几何。主城头像通过入口注入加载端口，复用 `HeadArt` 查表及 `AssetService` / `ResourceScope` 加载；缺失时保留主城编号牌。

玩家基地与城池锚点同格时复用城池标记，显示一套主城建筑、名条与头像，保留原城池查询和点击语义；位置同步变更后原位置恢复城池外观。基地格没有城池时才创建独立基地标记。

通过 Funplay Cocos MCP 接入两种现有预制体：

- `BigMapLevelInfoPanel`：城池／野怪详情，显示真实名称、状态、行动力与挑战说明，提供定位、攻打、关闭。
- `BigMapPlayerLevelPanel`：其他基地详情，显示已有基地名称、战力和距离，保留定位；攻打仍按当前功能范围禁用。

详情弹窗只更新显示与转发输入；资格、请求、战斗参数及结算继续由原 Presenter / Repository 负责。全部示例奖励、示例费用已清除；小屏等比缩放，禁用按钮同时变暗。`BigMapChestDetailPanel` 暂无世界宝箱实例协议，`BigMapLevelTipPanel` 暂无开战前敌军阵容数据，两者保留为资源，未填入虚构数据。基地建造详情继续使用原有界面。

### 5.4.1 无缝背景上的透明格（2026-10-28）

世界地图使用连续平铺背景时，`BigMapWorldView` 不再覆盖 `grounds/ground_0x` 沙地 Sprite。空地完全透明，森林 / 岩地 / 水面只叠轻色（alpha 24 / 24 / 40），格线 alpha 48、宽 1px；势力范围仍透出连续背景的纹理 —— 无主势力用原色板 + alpha 104，己方 / 他人占据的范围用绿 / 红 + alpha 150（见 §5.1）。

`syncVisibleTiles` 沿用原视口裁剪结果，只让 `paintTerrain(ids)` 绘制可见六边格。草石装饰使用独立复用槽位，建筑、编号、头像、选中和点击几何沿用原路径。切入无缝背景时必须隐藏并清空已有沙地图槽位；视口移出世界时清掉旧格与装饰。不改变世界规则、地图数据或基地地面。

验证：`tests/bigmap-transparent-tiles.test.ts` 覆盖透明色、裁剪、缺少沙地图、切换与势力叠色；`tmp/bigmap-transparent-tiles-probe.mjs` 用真实 Prefab、配置和 `world_01` 验证 0.15 / 0.55 / 1.6 缩放、背景覆盖、5 种势力色和实际鼠标拾取，无无效 SpriteFrame 或运行时异常。

### 5.5 建筑搬移与野怪击杀进度（2026-10-26）

两件都是**纯客户端补齐**：协议早就有能力，界面一直没入口。

**建筑搬移** —— `CmdSlgBuildMoveReqMsg` 从 r804 就在，`BigMapPresenter.requestMove` 也写好了，
但全仓零调用（死代码）。现在不新增控件，把基地详情那颗**次按钮一键两用**：

| 状态 | 次按钮 | 点击结果 |
| --- | --- | --- |
| 有产出 / 能收服务端产出 | 「收取」 | 收这一块 |
| 收不了、且没在施工 | 「移动」 | 进搬移态：点空地搬过去，再点这格取消 |
| 建造 / 升级中 | 隐藏 | —— |

规则侧只有 `bigMapCanMove` / `bigMapMove` 两条（`model/BigMapBase.ts`）：

- **不查解锁章节、数量上限、空闲队列和资源** —— 服务端搬一次不收钱、不占队列，客户端别自己加规矩；
- 目标格必须空（`occupiedPlotCells(state, instanceId)` 排除自己，在建格同样占位）；
- 只换 `hexId`，等级 / 存量 / `lastTickAt` 原样带走，搬一下不白送产出；
- 校验不过时**原状态原样返回**，调用方不必判空。

联机走 `repository.move`，离线预览走本地 `bigMapMove` + 落盘，两条路同一套校验。

**野怪击杀进度** —— `SlgGameInfo.maxMonsterLevel` 早就喂了逐级解锁（`unlockContext`
联机只取服务器值；新版 N 级野怪需先通关 N−1 级，`unlockType=0` 仍受此约束），并进详情**首行**：

```
状态：已解锁　已通关最高 3 级
```

⚠️ 不要单独插一行：详情面板按 `sections` 把正文切成「前 2 / 中 3 / 其余」三块喂给弹窗，
多一行会把中间那块整体挤歪。

判据：`tests/bigmap-move.test.ts`（10 条）。

### 5.6 开战 → 进战斗的界面交接（2026-10-26）

用户反馈：*「大地图战斗，会到领地那边再进入游戏」*。

**根因不是开战参数发错，是界面被提前关了**：

1. `ProcedureManager.changeProcedure` 是「预加载 → 进入」两阶段 —— `onPreload` 里把战斗资源
   （单位、弹道、地图）全部加载完才 `onLeave` / `onEnter`，**这段时间当前界面不动**；
2. `BigMapEntry.startBattle` 却在 `navigate` 之后立刻 `this.close()`；
3. 世界页挂的是 **Canvas**（`open` 只传 `navigation`、不传 `parent`），不在 Main 节点下，
   所以 `ProcedureMain.onLeave` 销毁 Main 时带不走它 —— 它必须自己关，但关早了就露底；
4. 露出来的正好是 `MainTabHost.currentTab`，而 `defaultTab = MainTab.Territory`。

冷加载实测 25s 量级（`docs/reports/领地与大地图开战加载优化验证.md`），所以这中间有足够长的时间
看到领地页 —— 就是用户说的现象。

**修法**：世界页留到流程真正切走，中间盖遮罩。

| 环节 | 变更 |
| --- | --- |
| `ProcedureManager` | 新增 `onSwitchSettled(cb)`：进入成功 `true`，预加载失败 / 被新的切换顶掉 `false`。回调在 `onLeave` **之前**同步触发 —— 宿主（主界面）还活着，覆盖页关闭时回调宿主刷底栏才不会碰已销毁节点 |
| `BigMapEntry.startBattle` | `navigate` 后**不再** `close()`；订阅落定钩子，`true` 才关，`false` 调 `page.cancelEnteringBattle()` |
| `BigMapPage` | 新增 `EnteringBattleMask` 全屏遮罩（`BIGMAP_HUD_COLORS.scrim` + `BlockInputEvents` + 「正在进入战斗…」）；开战成功即显示，`onWorldTap` / `onPlotTap` 在遮罩期间直接 return |

三个坑：

1. **落定回调别放在 `onEnter` 之后**。`onEnter` 抛错时 `current` 会被清空、Main 已销毁，
   这时再关覆盖页，`close()` 里的宿主回调（`renderNav`）会碰到已销毁的底栏节点。
   放在 `onLeave` 之前，同一帧内完成「关覆盖页 → 销毁 Main → 建战斗」，中间没有渲染帧。
2. **失败分支只通知一次**。`cancelPendingSwitch()` 已经发过 `false`，`runSwitch` 里
   「token 已过期」那条早退**不能**再补发一次，否则订阅方收到重复失败。
3. **订阅不是一次性的**。一次订阅可能跨多次切换（先被取消、再真正进入），
   由订阅方自己在回调里 `stop()`；`BigMapEntry` 就是这么写的。

判据：`tests/bigmap-battle-enter-mask.test.ts`（5 条）+ `tests/bigmap-entry-cancellation.test.ts`
（命中「预加载期间世界页必须留着 / 落定才关 / 失败保留页面并撤遮罩」三条）。

### 5.7 冒险章节真源 = 服务端 `ChapterInfo.chapters`（2026-10-26）

用户反馈：*「有我的章节集合，我通关了章节，应该可以建造，当前未读取」*（`ChapterInfo { chapters: [3,2,1] }`，大地图建筑全是灰的）。

**根因**：`BigMapEntry.readAdventureChapter` 当时读的是
`TerritorySaveStore.loadLastChapter(availableChapters, chapters[0])` —— 那个存的是
**「上次点开的章节」**，不是通关进度。新号 / 从没进过冒险页时它恒为 `fallback = chapters[0]`，
服务端明明下发了 `[1,2,3]`，大地图仍按第 1 章算 ⇒ 粮食田（`unlockChapter = 2`）锁着。

**修法**：

| 环节 | 变更 |
| --- | --- |
| `readAdventureChapter` | **服务端优先**：取 `TerritoryChapterInfoRepository.current.chapters` 的最大值（`[1,2,3]` ⇒ 3）。快照未到 ⇒ 1 |
| 口径 | 「能进第 N 章」与配置 `unlockChapter = N` 是同一口径（第 N 章的资源田 / 科技树…），所以直接用最大章 |
| 晚到补刷新 | `BigMapPresenter.refreshUnlockContext()`（re-emit）。开页时若快照为空，入口自己 `refresh()`，回包到达后叫一声 —— 否则建筑要等下次重进页面才亮 |

⚠️ `TerritoryChapterInfoRepository.availableChapters` 在无快照时返回 `[1]`（兜底），
**不能拿它当进度** —— 判断「服务端有没有回包」要读 `current`（`null` = 没有）。

判据（`tests/bigmap-entry-cancellation.test.ts`）：`[3,2,1]` ⇒ `adventureChapter() === 3`；
无快照 ⇒ 1；快照晚到 ⇒ `refreshUnlockContext` 恰好调一次。

### 5.8 顶栏资源图标走背包道具（2026-10-26）

用户口径：*「大地图顶部资源 18501 18502 18503 18504 18505 用这几个，走背包的」*。

五个资源现在各挂一个背包道具 id（`W-物品表`）：

| `bigmapResource.resType` | 道具 id | 背包道具名 |
| --- | --- | --- |
| `grain` | 18501 | 粮食 |
| `wood` | 18502 | 木材 |
| `iron` | 18503 | 矿石 |
| `coin` | 18504 | 钻石 |
| `stamina` | 18505 | 行动力 |

**链路**：`bigmapResource.itemId` →（读 `item` 表）`resId` → `item.icon`
→ `attachBigMapResourceItemIcons` → `config.resourceIcons`
→ `BigMapArtLoader` 优先按它加载 `icons/item/xxx`（`spriteFramePathOf` + `main-pages` 分包）。

| 环节 | 说明 |
| --- | --- |
| `parseBigMapConfig` | **仍是纯函数**，只多解析一列 `itemId`（缺列给 0）；`resourceIcons` 先给空表 |
| `attachBigMapResourceItemIcons` | 唯一读 `item` 表的地方，在 `BigMapConfigLoader` 里调用。`item.icon` 为空 / 行缺失 ⇒ 不并 |
| `BigMapArtLoader` | 有背包图标就用，`null` 就退回 `image/concept/top_<resType>`（`BIGMAP_RES_ICON_ART`）；**绝不留空图标** |

⚠️ 三个坑：

1. **`resName` 跟背包对齐**（`铁矿` → `矿石`、`大地图货币` → `钻石`）—— 同一个东西两套叫法，玩家会当成两种资源。
2. **`item.icon` 的路径规则不一样**：它是相对 `resources` 的路径（`icons/item/xxx`），走
   `spriteFramePathOf` 补 `/spriteFrame`，bundle 由 `BundleCatalog` 路由到 **`main-pages`**。
   当成 `resources` 相对路径拼会**静默返回 null**（不报 404）。
3. **表还没导时不能炸**：`item.json` 落后于 Excel 时 `getTable('item')` 可能拿不到这几行，
   `readItemRows` 全 catch ⇒ 退回空表 ⇒ 概念图。**不能**让图标加载挡住世界页打开。

⚠️ `gen_bigmap_tables.py` 是**推算数值的第一版脚本**：野怪 / 建筑 / 队列那几张表后来换成了策划 Excel
导出的正式表，**全量重跑它会把正式表覆盖回旧推算值**（2026-10-26 实际踩过：`bigmapMonster.json`
从 34 行被写回 20 行、`bigmapQueue.json` 又把已删的三列写回去）。改 `bigmapResource` 这类
仍由脚本产出的表时，只重跑该表、别跑 `main()`。

判据：`tests/bigmap-resource-item-icons.test.ts`（4 条）。

**2026-12-18 大地图行动力改蓝闪电（`concept/top_stamina_blue.png`），与领地分开**

用户口径：*「大地图的行动力用蓝色的这个图标，和领地的区分开来」*（附 100×100 `图标_蓝闪电_v2_100.png`）。

| 位置 | 行动力图标 | 绑定方式 |
| --- | --- | --- |
| 领地资源栏（`resBarIconSpritePath`） | 黄 `concept/top_stamina`（64×80） | `item` 表 18505 的 `icon`，**不动** |
| 大地图顶栏 `StaminaIcon`（`BigMapPage.prefab`） | 蓝 `concept/top_stamina_blue`（100×100） | prefab 静态 `_spriteFrame`，节点 32×40（CUSTOM） |
| 大地图城池弹窗 `StaminaIcon`（`BigMapCityPopup.prefab`） | 同上 | prefab 静态 `_spriteFrame`，节点 32×37（改 `_sizeMode` 2→0） |

⚠️ 两条容易踩的：
1. **顶栏 5 个资源图标的视觉真源是 prefab 的 `_spriteFrame`**，`BigMapTopHud.resourceIcons` 只在 `onLoad` 里设
   `trim=false` / `sizeMode=CUSTOM`，`art.resources`（来自 `item.icon`）只给基地建筑资源气泡用 ——
   所以**不要改 `item` 表 18505 的 `icon`**（一改领地资源栏跟着变蓝），换的是 prefab 里的 spriteFrame 引用。
2. 新图 100×100（内容 bbox 78×99，天然贴合 32×40 的 0.8 比例）；弹窗那处原先是 `sizeMode=2`（RAW），
   必须同时改 `0`（CUSTOM），否则会被 100×100 原图尺寸撑大。

判据：`tests/bigmap-art-assets.test.ts`「大地图行动力用蓝闪电…与领地分开」、`tests/bigmap-page-prefab.test.ts` 的 `StaminaIcon` uuid。

### 5.9 建造队列：`bigmapQueue` 七个字段的消费点（2026-10-26）

用户口径：*「bigmapQueue.json 要接入 maxBuildQueue 配置可以多队列，以及其它字段」*。

现状是**七个字段全部已接**，但 `maxBuildQueue` 以前只在建造目录那一行体现（队列条只显示已解锁的
条数），所以看起来像"只有一条队列"：

| 字段 | 消费点 | 表里现值 |
| --- | --- | --- |
| `maxBuildQueue` | `createBigMapBaseState` / `projectBigMapServerBase` 建槽位数；`queues()` 现在**按它返回全部槽位**；`queueUnlockInfo().max`；`bigMapClampQueueUnlocked` 上限 | 3 |
| `initBuildQueue` | 新档 `queueUnlocked`；`bigMapClampQueueUnlocked` 下限 | 1 |
| `queueUnlockCost2` | 第 2 条解锁价（`queueUnlockInfo().cost` 当 `current<=1`） | 1200 |
| `queueUnlockCost3` | 第 3 条解锁价 | 36000 |
| `cancelReturnRate` | `bigMapCancelQueue` 返还比例 | 1 |
| `upgradeUnlockChapter` | `upgradeUnlocked()` —— 到这一章才允许升级建筑 | 3 |

`offlineMaxHours` / `plotRows` / `plotCols` **故意不在表里**（策划表删了这三列），
客户端按 `5×5` 建造区、离线 8 小时兜底，见 `BIGMAP_QUEUE_CLIENT_DEFAULTS`。

**本轮修的是"看不见上限"，不是"没接配置"**：

- `queues()` 以前 `slice(0, queueUnlocked)` —— 新号只返回 1 条，玩家不知道上限是 3；
- 现在按 `maxBuildQueue` 返回全部槽位，未解锁的标 `locked`（`busy` 恒 false、不参与忙碌计数）；
- 队列条文案从 `建造队列 0/1` 变成 `建造队列 0/1 · 待解锁 2` —— 分母仍是**已解锁**条数，
  上限用尾部提示表达，避免把"可用槽位"和"总槽位"混成一个分数。

⚠️ **联机态的队列数由服务端 `SlgBuildGameInfo.unlockQueue` 决定**，客户端只做
`clamp(initBuildQueue, maxBuildQueue)`。想让新号就有 2 条，改表里的 `initBuildQueue`（策划表），
不是改代码。解锁走 `CmdSlgBuildUnlockQueueReqMsg{queueId}`（`queueId` 必须恰好是 `unlockQueue+1`）。

判据：`tests/bigmap-latest-queue-config.test.ts`（9 条，含「槽位按 maxBuildQueue 全量返回」
和「七个字段每个都有行为出处」）。

### 5.10 建筑表迁到策划表 `baseBuilding`（2026-10-26）

**用户反馈**：*「我点的是货币田，但 id 传错了」* —— 点货币田发出 `CmdSlgBuildReqMsg{buildingId:71005}`，
服务端回 `CmdTips{content:'章节尚未通关'}`。

**根因**：客户端建筑表一直是 `gen_bigmap_tables.py` 的**推算版**（`bigmapBuilding.json`，8 行），
而策划表 `DM-建筑配置.xlsx`（导出名 `baseBuilding.json`，23 行）是**每座田一个 id**：

| 客户端旧 id | 旧名 | 策划表同 id | 策划表同名建筑 |
| --- | --- | --- | --- |
| 71001 | 主城 | 主城 ✓ | 71001 |
| 71002 | 粮食田 | 粮食田-1 ✓ | 71002 |
| 71003 | 木材田 | 粮食田-2 ✗ | 71007 |
| 71004 | 铁矿田 | 粮食田-3 ✗ | 71012 |
| 71005 | 货币田 | **粮食田-4（第 5 章）** ✗ | 71015 |
| 71006 | 科技树 | 粮食田-5 ✗ | 71016 研究院 |
| 71007 | 建造队列 | 木材田-1 ✗ | 71017 小玩法入口 |
| 71008 | 装饰雕像 | 木材田-2 ✗ | 71018 |

所以只有 71001/71002 两端碰巧一致（主城和粮食田能建），一建货币田就打到「粮食田-4」⇒ 服务端按第 5 章拒。

**迁移内容**：

| 环节 | 变更 |
| --- | --- |
| `BIGMAP_TABLE` | `building` → `baseBuilding`、`buildingLevel` → `baseBuildingLevel` |
| `parseBuilding` | 双套字段兼容：`baseBuildSize`/`occupyHex`、`baseBuildMaxNum`/`maxOwnNum`、`unlockType`+`unlockParam`/`unlockChapter`；新增 `canMove` |
| `parseBuildingLevels` | `preBuild` 是**数组**（`[{buildId,buildLevel}]`，主城升 2 级要两座田），`attrBonus` 是数组（按 0） |
| `parseProduce` | 策划把产出并进 `baseBuildingLevel`：`resType` 是**背包道具 id**（18501~18504）+ `producePerHour` + `produceCap`；旧 `bigmapBuildingProduce` 只在没有产出行时兜底 |
| `bigMapBuildingUnlock` | 按 `unlockType` 分支：1=章节（`unlockParam`）/ 2=赛季开始天数 / 3=积分购买（客户端恒锁，交服务端） |
| `buildMenu()` | 按 `kind`（`baseBuildType`）**合并同名**成一行：`count` = 该类已建数、`maxOwnNum` = 该类 id 数、`buildingId` = **下一座**要建的 id（建满为 0） |
| `BigMapPage` | 建造行按 `kind` 定位（`buildingId` 建完就会换，不能拿来记行） |
| `IBigMapPlotCellView.resType` | 地块自己带产出类型，`BigMapBaseView` 不再硬编码 `{71002:grain,71003:wood,…}` |

⚠️ 三个坑：

1. **`unlockChapter` 只对 `unlockType = 1` 有效**。type=2/3 的章节号是 0，直接拿去比会让「积分购买的装饰雕像」无条件解锁。
2. **`resType` 是道具 id 不是枚举串**，要靠 `bigmapResource.itemId` 反查；两者都没配时按固定约定 18501~18504 兜底，否则资源田整块不产出。
3. **`queueUnlocked` 仍由服务端 `unlockQueue` 决定**，`baseBuilding` 里的「小玩法入口」(71017) 不再是队列建筑。

### 5.11 更新建筑类型与图片接入（2026-10-29）

`DM-建筑配置.xlsx` 的 23 行已与 `baseBuilding.json` 一致。类型按策划表解释为
1 主城 / 2 粮食田 / 3 木材田 / 4 铁矿田 / 5 货币田 / 6 研究院 / 7 小玩法入口 / 8 装饰。
`BigMapBuildingKind` 与这八类同步，建造菜单继续按类型合并，并使用下一座真实建筑 ID 请求建造。

基地建筑配置经 Presenter → Page 传给 `BigMapArtLoader`，按类型使用现有概念图。
用户确认未入库的 `baseBuildIcon` 不接入加载，不探测 `ui/bigmap/building/...` 路径。
图片表按类型索引，不能再按旧 8 个建筑 ID 索引，否则 71003 粮食田会被画成木材田。
同路径请求在页面资源作用域内复用。世界主城、城池和野怪的图片仍走世界标记链路。

当前配置的 `ui/bigmap/building/7100x` 图片尚未入库，因此暂用现有概念图。
`basebuildPositon` 已解析为 `initialCellId`，保留 1001～1023 原始格子编号；
这些编号指向基建图，现有基地地块编号为 0～24，缺少对应基建地图定义时不转换或自动摆放。
`baseBuildType` 越界、初始格子 ID 非整数或负数均在配置边界报错。

验证：`tests/bigmap-latest-building-config.test.ts`、`tests/bigmap-art-loading.test.ts`，以及基地与 Presenter 回归。

### 5.12 DM 城池配置接入（2026-10-29）

用户确认：接入 `DM-城池配置.xlsx`，位置沿用现有建筑摆放方式。
该表导出为 `bigMapCamp`，共有 81 座城。正式 `loadBigMapConfig` 使用这些城池 ID
构建世界配置，旧表中的 200 / 300 不再作为正式城池显示。`parseBigMapConfig` 的旧城池
数据仍供历史离线模拟和对应回归测试使用，不用新表推造另一套本地结算。

`BigMapCampWorld.withBigMapCampCities` 将城池身份接入原有世界生成契约；
`completeBigMapCampLayout` 在加载旧布局时保留仍有效城池的锚点和占格，
新增城池经原有环位选择 / BFS 占格算法落位，避开已有城池、野怪、基地、障碍和据点。
没有布局文件时继续走原种子生成入口。布局补齐后按多源 BFS 重新分配势力范围，
保证每格只有一个归属、各城范围连通，并从实际边界生成对称邻接。
旧布局文件保持原样，不覆盖编辑器中的手工修改。

`bigMapCamp` 的章节、关卡序号、占领类型、集结开关、尺寸、相邻城池、开放天数、
每日宣战上限、积分参数、重置参数、BUFF 与奖励引用、图片和说明均进入强类型配置。
新增城池的种子占格大小来自 `campSize`；显式布局继续以布局占格为准。
图片由 `campIcon` 经 AssetService / ResourceScope 加载，按 campId 分发给地图标记和详情图，
相同路径共用请求，缺失时回退既有城池图片。详情展示宣战上限、开放天数和积分门槛。

联机攻打继续发送 `1004 + campId`；开战资格、积分曲线、奖励和 BUFF 发放由服务端执行，
联机视图不再计算旧版离线伤害预览。不会将 `campBattleId` 当作地图城池 ID。

验证：`tests/bigmap-latest-camp-config.test.ts` 检查 81 座城完整加载、参数校验、图片实际存在、
保留原锚点、无占位重叠、确定性及范围连通；配合城池开战、地图、表现与 Presenter 回归。

#### 大世界采用 bigMap 布局（2026-11-03）

世界 1 正式加载 `assets/resources/config/bigmap-maps/bigMap.json`，地图尺寸采用布局的 100×100；
资源缺失或布局非法时仍按原配置回退种子生成，其余 worldId 沿用 `world_XX` 文件约定。
`bigMap` 的编辑器城池 ID 为 2001～2081，标签已填写正式 campId（101～801）：
加载时按标签映射城池身份、邻接和出生区归属，保留每座城的锚点、占格与势力范围，不重新生成位置。
世界 1 的源表 `DM-世界地图配置.xlsx` 和导出表 `bigmapWorld` 均为 100×100。加载世界 1 的历史布局时仍按布局尺寸创建配置快照，其他世界保持尺寸一致性检查。

验证：`tests/bigmap-active-layout.test.ts`，以及布局、城池配置与 Entry 回归。

### 5.13 基地场景与底栏（2026-11-20）

- 基地背景使用页面沙地底衬。地皮切片按实际基地地块绘制，与摆放、移动和拾取共用 123×90 的台面；服务端位置编号沿用既有规则。基地没有翻格解锁，空地是可以参与建造校验的实际地块。**地皮自 2026-12-07 起改为直接复用对局白色蒙版 `hex_flat`**（130×119 / 面 123×90），运行时染白色、alpha **80**（白色比阵营色亮，对局领地格的 150 在沙地上太实，按用户反馈降到 80）；六边格之间保留 1px 缝，沙地底图从缝里透出来形成格线。用户口径是「格子跟战斗格子一样，使用扁平的格子」以及「试试用游戏的白色透明格子，不是基于当前的图片去调试」，因此不再生成草地派生图。**`2026-12-08` 起这两档染色搬进 `BigMapTheme`：`plotArea`（白 α80，可放置区域）/ `plotFootprint`（浅绿 α140，ghost 占格面积），旧常量 `BIGMAP_BASE_TILE_FILL_ALPHA` 已删除**，见文末 §「自选基地：主城 3 格 / 隐藏格 / 确认放置」。**底图自 2026-11-27 起改用 `basebigmap`**（世界页仍 `bigMapBG`），见文末 §「基地页底图换成 basebigmap」。
- 底栏建造页优先展示可建造项，其余卡片按实际解锁条件显示。点击建造卡进入地图摆放态，当前建造页再次点击「建造」可打开完整目录及队列解锁入口。升级页读取已建与施工中的建筑，建筑卡和地图建筑共用详情，升级或取消施工经原有确认和请求流程。顶部建造队列读取快照；研究队列无数据时显示「—」。
- 基地左侧新增锤子「建造」入口（`BuildEntryButton`，111×95，贴左 17 / 贴底 `navigationHeight + 128`，设计 nav=88 时为 216），底板与锤子直接用蓝湖 `hud_task_tab` / `icon_jz` 切图，文字「建造」为 22px 白字 2px 黑描边；点击与顶部队列卡共用 `onQueueClick`，两条入口只维护一份展开状态。入口只在基地显示，世界模式随锤子一起收起。底边由 `applyNavigationHeight` 统一抬高，不能写死，否则刘海屏 nav=150 时会压住下方模式切换按钮。
- 基地支持单指拖动、双指锚点缩放和鼠标滚轮缩放；纯函数约束缩放与边界，防止露底。进入基地定位主城，正常浏览时不画地块（`2026-12-08` 起整片隐藏，见文末「自选基地：主城 3 格 / 隐藏格 / 确认放置」），建造 / 移建态才点亮可放置区与占格面积。
- 世界页挂在 `MainRoot` 内、与 `Content` 同级并排在 `BottomNav` 之前；底栏的父节点、位置和 `Widget` 都不动。建造面板全屏盖住底栏时，页面只上报 `setDockVisibilityListener`，由入口调 `setNavBarVisible(false)` 临时收起；关面板 / 关页按原状态恢复。
- 所有建筑与收取图标共用手势判定，拖动距离超过12或发生双指操作时松手不触发点击。建筑按屏幕纵向排序，视口外节点隐藏；关闭/切换模式清理手势状态。
- 回归：`bigmap-base-camera`、`bigmap-base-view`、`bigmap-base-render`、`bigmap-base-presentation`、`bigmap-latest-queue-config`、`bigmap-art-loading`。

## 6. 测试

```
npx tsx --test tests/bigmap-world.test.ts       # 14 条：世界生成 / 占位互斥 / 环位 / 解锁链
npx tsx --test tests/bigmap-base.test.ts        # 13 条：摆放 / 队列 / 产出 / 收获 / 升级 / 离线
npx tsx --test tests/bigmap-battle.test.ts      # 12 条：伤害 / 战功 / 占领 / 野怪 CD
npx tsx --test tests/bigmap-presenter.test.ts   # 10 条：整条链路 + 存档读写 + 脏档修复
npx tsx --test tests/bigmap-territory-color.test.ts  # 16 条：势力配色（相邻不同色 / 范围非退化 / 无飞地 / 不重叠）
npx tsx --test tests/bigmap-info-layout.test.ts     # 15 条：详情弹窗排版（一条中线 / 不重叠 / 不截字 / 图标让位）
```

断言全部落到**具体数值**（例如「4 刀占领首城」「离线只结算 8 小时 = 320」），
不写「ok === true」—— 公式里任何一项算错都会被抓住。

### 6.1 存档（2026-12-04 起端上不再落盘）

- 联机态：基地 / 队列 / 资源 / 行动力全部以服务端快照为准，`BigMapModel` 不读也不写本地存档。
- 端上只保留会话内存状态（`BigMapSaveKeys.createMemoryBigMapStorage`），用于单测 / 编辑器预览；关页即丢。
- `BigMapSaveData` 仍负责内存结构、新档和脏档修复，但不再提供 `sys.localStorage` 适配器。
- 离线 / 断线由 `GameNet` 统一弹窗拦截，不再用本地档兜底。

---

## 7. 后续（不在本期范围）

1. **联机版**：`npcBaseCount` 的 NPC 换成服务器下发的真实玩家基地；世界 `seed` 由服务器给；
   攻城改走请求-响应（现在是本地即时结算）。
2. **联盟 / 战盟层**：`BigMap-城池配置` 里那 13 条 `available = 0` 的城已经按层 / 槽位配好，
   把 `available` 打开、`unlockChapter` 改成实际章节即可，模型不用改（但 `parseBigMapConfig`
   现在会**主动拦住**「开放层不是个人层」的配置，需要同步放宽这条断言）。
3. **排名与拥挤系数**：现在 `attackers/rank` 是入参，单机版恒为 1/1；联机版接真实排行榜。
4. **美术替换点**：`view/BigMapTheme.ts`（配色与面板）+ 两个 View 里的 `Graphics` 绘制。
   `BigMapPage` 的布局（坐标常量）不用动。
5. **商店 / 赛季 / 托管 / 战斗加速**：按用户要求不做。


### 5.14 页面 UI 改为 Prefab 维护（2026-10-29）

- 固定界面：`assets/bundles/bigmap/ui/BigMapPage.prefab`。资源栏、模式切换、建造目录与队列条在此编辑。根组件 `BigMapPageLayout` 私有持有 Inspector 控件引用，负责渲染、重复行与点击意图；BigMapPage 通过 initialize、setArt、render 等接口交付数据，不直接操作内部控件。
- `Templates/BuildRowTemplate` 是建造目录行，`Templates/PlotTemplate` 是基地地块模板。Templates 容器默认关闭，运行时只实例化两种重复项，不再创建 Node 或添加 UI 组件。修改模板会作用于所有实例。
- 基地层级：`BaseView/BaseViewport/BaseContent` 下依次为 `BaseGround`、`BasePlots`；图层、Mask、UITransform、Sprite 尺寸模式由 Prefab 保存。`BigMapBaseView` 只负责地图状态、相机与拾取。
- 固定尺寸和边距在 prefab 的 Widget 中配置；Layout 仅注入宿主的导航高度。按钮使用原生 Button，代码绑定 CLICK；资源文字与建造行使用 Label、Sprite。野怪/建筑详情使用独立 BigMapInfoPopup（PopupBase），Dim 底板使用半透明 white Sprite，提示使用公共 Toast；等待入战保留输入锁，不挂独立遮罩。
- 世界地图仍维护独立 `BigMapWorldView.prefab` 与 `BigMapWorldTemplates.prefab`。页面外壳和世界 Prefab 经 AssetService 并行加载，共用页面 ResourceScope；关闭后迟到的加载不会再实例化节点。
- 删除 Theme/Skin 中旧建节点工厂及 Page 中已退役目标弹窗装配；bigmap/view 不再含运行时 `new Node`、`addComponent` 或 `destroyAllChildren`。

验证：页面 Prefab 经 Cocos MCP 刷新、结构校验与真实实例引用检查；在引擎中执行 390×900 布局后，开战提示 y=290，控制台无错误。测试覆盖模板接线、禁用按钮、两个开建造菜单入口、400 格裁剪、拖拽/缩放/收取、并行加载取消、开战遮罩。完整游戏内视觉验收仍需登录后检查。

### 城池伤害排行榜（2026-11-02）

联机入口注入 `RemoteBigMapRankProvider`，城池进入视野时预取未缓存的排行榜，点城池时刷新详情与排行榜。复用 `RequestGetRank`：`rankType = SLG_CAMP_ROLE_HARM_RANK(53)`、`showNum = 50`、`type = campId`；此榜不传联盟上下文 `unionId`。回包 `rankInfo.rankList` 提供昵称、头像与积分，`myRank` 提供个人名次和积分（包含未进入前50名的玩家）。角色ID保留十进制字符串，头像经既有 HeadArt 与弹窗作用域资源入口加载。

未上榜显示为空名次，联机初始不构造NPC榜。失败保留当前城池已有榜单；多城榜单串行查询，同城在途请求合并，超时与关页解除真实caller，退出后的结果不再写回。地图头像读取真实 `rank=1`，驻守名单 `infos` 不含排名，不能用其第一条替代榜首。离线预览继续使用原NPC样本。榜单条数只代表返回名单数量，不能据此推断服务器总参战人数。

### 大地图玩家协议闭环（2026-11-05）

视野上报由 Controller 的 500ms 时钟合并调度；世界模式下**新城进入视野时查一次**当前完整可见区域，Simple 请求将全部可见据点放进同一个 campIds 集合，不按单城缓存到期时间拆分。若有重叠请求在途，本轮不拆出剩余据点，下次新城进入视野时重新提交最新完整集合。基地模式与进入战斗期间暂停查询。

**可见查询按 1s 限速**（`BIGMAP_VISIBLE_REFRESH_INTERVAL_MS`）：拖动是「停顿—拖—停顿」，视图每次停顿后 150ms 防抖就上报一次，每报一次带新城就是一条整批 Simple。Controller 记 `lastVisibleRefreshAt`，距上一轮不足 1s 时只更新可见集合、不发请求，`visibleCampRefreshPending` 保持 true 等下个 500ms 时钟再判；代价是新城占领状态最多晚 1s 出现。判据：`tests/bigmap-controller.test.ts` 「快速滑动的多次视野上报合并到Controller时钟一次查询」。

整批刷新只决定「发的时候要不要拆包」，**不决定「要不要发」**：`BigMapCampRepository.refresh` 先按 `updatedAt` 算一遍过期集合，简略包在这一批据点全都还在 `BIGMAP_CAMP_REFRESH_SECONDS`(5s) 新鲜窗口内时一条都不发（详情是玩家点出来的，不受简略缓存限制）。视图侧 150ms 防抖后重报同一批可见据点、或裁剪边界上 `marker.node.active` 反复翻转被当成「新城进视野」，都属于这类重复上报 —— 以前整批分支直接绕过 `updatedAt`，会连着刷 `CmdSlgCampSimpleInfoReqMsg`。判据：`tests/bigmap-camp-repository.test.ts` 「同一批可见据点反复上报时，整批刷新在新鲜窗口内不重发」。

拖动中新进视野的城撞上「同批在途」时，本轮当场不发（不拆包），但**不能丢掉**：`scheduleSimpleFollowUp` 只留最新一份可见集合，等在途落地后按它补一轮，补发同样过新鲜度闸门。否则那批新进的城 `opType` 一直拿不到（2026-11-11 之前还会出现「Simple 只 3 个城，RoleInfos 却 4 条，其中两座城不在这次可见集合里」—— 那时名单预取和 `refreshSimple` 同挂一个 `Promise.all`，Simple 被丢、名单照发）。判据：同文件「整批撞上在途被跳过时，在途落地后按最新可见集合补一次」。

**名单跟据点信息一起在滑动时查**（`CmdSlgCampRoleInfosReqMsg`，2026-11-11 山猫口径：*「据点还是要跟 CmdSlgCampInfoReqMsg 滑动的时候请求，然后把玩家摆放在对应的 pos」*）：地图上每个玩家都按 `role.pos` 摆成一个标记，没有名单就没有标记，所以 `BigMapModel.refreshVisibleCamps` 与 `refreshSimple` 同一批发名单。流量靠 `BigMapCampRepository.refreshRolesFor` 的两把闸门压住：① 每城走 `BIGMAP_CAMP_REFRESH_SECONDS` 新鲜窗口（拿到包才记时间戳，失败不占窗口）；② 在途复用详情路径的 `roles:<id>` 锁，「拖到某城 + 同时点开它」只发一条。预取到的城打开城池直接复用缓存（`refreshCampDetail` 的 `rolesCached` 分支），并把 `campRoleStatuses` 推到 `ready`（空名单 ≠ 没查过，否则驻守面板一直「加载中」）。广播补查（未查过的城收到 `CmdSlgGameRoleInfoBroMsg`）仍走 `refreshCampDetail(campId, true)`。判据：`tests/bigmap-camp-repository.test.ts`（窗口内不重发 / 失败不占窗口 / 与详情共用在途锁）、`tests/bigmap-controller.test.ts`「视野刷新按城预取名单（窗口内不重发），打开城池复用缓存」。

**`CmdSlgCampSimpleInfoReqMsg` / `CmdSlgCampRoleInfosReqMsg` 不再按秒轮询**：后端改走 `CmdSlgGameRoleInfoBroMsg`（`eventType` 1攻击 / 2复活 / 3移动 / 4出生，带完整 `SlgGameCameRoleInfo`）推送增量，客户端 `BigMapController.onRoleBroadcast` → `normalizeBigMapRoleEvent` → `BigMapModel.applyRoleEvent` 按 `roleId` 覆盖名单。500ms 时钟本身保留，仍负责 SLG 倒计时、本地时序与视图发布。广播不带 `campId`，由 `role.pos` 反查归属城；未查过的城收到广播时补查一次完整快照；广播发生于首次查询期间时旧回包作废并补发查询，避免玩家出生被漏掉。角色跨城后从旧名单移除；失败不清空已有快照。

🔴 边界：这条广播**只有角色信息，没有据点 `opType`**。去掉轮询后，据点占领状态只在「新城进入视野 / 点击城池详情 / 迁城后回查」三个按需入口刷新；若服务端后续要用广播同步占领状态，需另接带 `opType` 的推送，不能靠玩家广播推。

地图上每个名单角色在 `role.pos` 那一格摆一个标记（`BigMapWorldView.syncRoleMarkers`，2026-11-11）：**复用 `BigMapWorldMarker` 模板**，建筑复用主城贴图，驻守头像缩在建筑右上角，名条在建筑下方。整组标记和点击范围按一格高度等比缩放，避免相邻驻守格遮挡。名条显示建筑等级和角色名，本人按 `selfRoleId` 区分。已破防的建筑置灰，精确血量在详情展示。标记按 `cityId:roleId@pos` 增删（只改血 / 等级 / 头像不重建节点），`pos` 不在本图点位上直接跳过；归属 `cityId` 跟着创建时来自哪座城的名单记下来 —— 城池聚焦时保留**本城**玩家、别城同格玩家仍隐藏，裁剪与点击命中复用既有 `cullMarkers` / `pickBigMapMarker`。判据：`tests/bigmap-transparent-tiles.test.ts`「136条驻守信息各自落在自己的 pos 格」、`tests/bigmap-focus-city.test.ts`「聚焦只显示选中城池与本城名单玩家」。城池弹窗的“驻守 / 迁城”入口逐位查看全部玩家，包含角色 ID、区服、名称、头像、建筑等级、HP 与位置；uint64 ID 保持字符串。头像通过 HeadArt 与页面资源作用域加载（名单全员预取），退出后迟到结果不再写入。新增 `buildLevel=7` 同步经既有生成工具更新随包静态编解码模块。

驻守玩家可从地图标记或据点名单发起进攻。打开二次确认后按角色 ID 锁定，名单重排不换人。本人、已破防或离开的玩家不可进攻。开战用 `1005` 和一个十进制玩家 ID 字符串。结算采用服务端胜负，返回后首次打开世界页定位交战格，重新加载驻守与基地状态。普通底栏入口仍默认进入基地。详见 [SLG 协议接入](slg-协议接入说明.md)。

迁城先选择目标城池，再点该城范围内未被已知玩家占用的有效格，最后确认提交原始 `pos`。Controller 串行写入，迁城请求不自动重试，排队请求超过时限不再发送，退出解除 caller。结果后重新查询 game 与迁出、迁入城池，强制回查排在已有查询之后，避免旧快照覆盖迁城结果；服务端仍决定最终可迁入条件。

### 页面公共展示收敛（2026-11-02）

基地建筑与野怪详情迁入独立 `BigMapInfoPopup`（继承 `PopupBase`，默认不缓存），城池继续使用 `BigMapCityPopup`。尺寸、坐标、字体与排版保存在预制体：全屏根 Widget、居中 Panel、纵向 Layout、正文 RESIZE_HEIGHT、按钮横向 Layout；关闭按钮贴卡片右上。脚本只更新展示内容与按钮可用状态，经原有意图派发操作。空白关闭由 PopupBase 接管；主动关闭不清除刚切换的新目标，在途打开可取消且应用最新内容。

反馈统一调用公共 `Toast.show`。页面预制体删除 InfoPanel、InfoDim、Toast、EnteringBattleMask 及相关绑定；入战期间保留既有输入锁并关闭详情弹窗，预加载失败恢复选中目标详情，不再使用独立遮罩。回归：`bigmap-info-layout`、`bigmap-page-bindings`、`bigmap-battle-enter-mask`、`bigmap-move`。

### 城池聚焦：点选后只留这一座（2026-11-03）

用户口径（两轮）：*「在大地图点击城池据点后，隐藏其他的城池据点和玩家基地以及野怪模型，只展示该城池据点，城池据点连带着名称和等级的UI节点上移200px（底部与当前城主的上沿对齐即可）」*；同日第二轮 *「还需要上移100px，并且是在地图放大到接近极限的85%的相机位置」* ⇒ **总量 300**（85% 机位 ≈ zoom 1.38，`MIN_ZOOM=0.15`/`MAX_ZOOM=1.6` 线性内插）。

实现全在 `BigMapWorldView`，两条规则：

- **隐藏**走 `cullMarkers`（平移 / 缩放共用入口，口径不会分叉）：`focusedCityHexId`（选中格是某座城池的锚点才算，选野怪 / 基地不聚焦）非 -1 时，保留选中城及其 `CmdSlgCampRoleInfosRspMsg.campId` 对应名单内的玩家，其他城池、玩家和野怪标记 `active = false`。玩家归属按城池名单中的 roleId 判定，不用 pos 反推或覆盖回包归属；本城玩家仍受视口裁剪。隐藏标记同帧不可点，聚焦解除后恢复。
- **上移**走 `applyFocusCamera` + `centerOnHex`：**抬的是相机**（`content.y += 300 * zoom`），不是标记节点（2026-11-11 改，见下节）。`focusOn` 只在「这一格正是当前选中的城池」时带上抬量，所以野怪定位和「回家」都不抬。聚焦建立按绝对位置算（与 `focusWorld` 命令幂等），聚焦解除按增量落回 `300 * zoom`、保留玩家期间的平移。选中态与各城名单身份进入 contentKey，玩家归属变化也触发重绘。

300 是**内容系**坐标（zoom=1 即屏幕 300px；在 85% 机位 zoom≈1.38 下屏幕位移 ≈ 415px）：「当前城主」徽章在 `BigMapCityPopup` 城主区（屏幕系、贴面板顶），地图可平移缩放，两边没法长期精确对齐，所以落固定值、以默认机位观感为准。判据：`tests/bigmap-focus-city.test.ts`。

### 城池聚焦从「搬标记」改成「抬相机」（2026-11-11）

用户口径：*「大地图点击查看城池据点，城池据点居中时，背景地图要同步移动」*。

上一版抬的是 `marker.node`：城飞到半空，**脚下那块地和势力色留在原处**，背景自然不跟 —— 截图里就是「城浮在上面、它原来的格子空着」。现在改成抬 `content`：

- `content` 是背景 / 沙地 / 地形 / 势力色（`markerLayer`）/ 标记（`iconLayer`）的**共同父节点** ⇒ 只动它一个，整张地图一起上移，城池永远贴着自己的格子。`background` 是 tiled 时本来就被 `setParent(content)`（见 `setArt`），非 tiled 时由 `bigMapBackgroundLayout` 跟着 `content.position` 重排，两条路都跟得住。
- **标记位置只在 `addMarker` 落一次**，`applyFocusCamera` 不再碰任何 `node.setPosition`；守卫断言源码里不存在 `marker.node.setPosition(`。
- 数值不变：`content.y += 300 * zoom` 与旧版「标记内容系 +300」得到同一个屏幕位置（`300 * zoom - 100`，相对视口中心），名条对齐弹窗「当前城主」的观感原样保留。
- **幂等**：`focusOn`（点选后的 `focusWorld` 命令）和 `applyFocusCamera`（选中态变化那一拍）都按**绝对位置**算（`centerOnHex` = 居中 −100 + 上抬），先 `refresh` 后收命令不会抬两次；`liftedFocusHexId` 记住「已经为哪座城抬过」，同一座城反复刷新直接早退。
- **可逆**：聚焦解除（点空白 / 关弹窗 / 打开驻守名单 / 迁城态）按**增量**落回 `300 * zoom`，只动 y、保留玩家在这期间平移过的位置，不强行重新居中。
- ⚠️ `resetCamera` 是绝对重定位，必须把 `liftedFocusHexId` 作废，否则「回家」之后再解除选中会多落一次 300。
- 坑：`centerOnHex` 走 `centerOf`（每次 `new Vec2`），最小 `cc` 桩必须提供 `Vec2`；断言相机位时 `-center.x * zoom` 在中心为 0 处会产出 `-0`，而 `node:assert/strict` 的 `equal` 是 `Object.is`，要比 `+ 0` 归一。
- 判据：`tests/bigmap-focus-city.test.ts` 8 条（含「抬相机不搬标记」「解除落回」「focusOn 只给选中城池上抬」与结构守卫）。

### 野怪名条改红（2026-11-03）

用户口径：*「野怪的标识和城池据点的保持一样的红色」*。

名条贴图本来按归属四选一（`BIGMAP_PLATE_KEYS`：`monster` 蓝 / `city` 红 / `self` 绿 / `other` 深灰），野怪走的是 `monster` 那张蓝底。现在 `BigMapWorldView.syncMarkers` 的 monster 分支直接取 `plates.get('city')` ⇒ 野怪与关卡据点共用**同一条红底**，视觉上「凡是要打的都是红的」。

- 只改**取哪个 key**，不动 `BigMapWorldMarker.render`（它按贴图自身 `rect.width || originalSize.width` 定尺寸）；`plate_city` 与 `plate_monster` 都是 202×56，命中框与文字位置零改动。
- `plate_monster` 仍留在 `BIGMAP_PLATE_KEYS` / `BIGMAP_PLATE_FILES` 里照常加载（一张 PNG，代价可忽略），只是**不再有调用点** —— 想回到蓝色区分，改这一处 key 即可，不用动加载链或 prefab 默认底图。
- 野怪与城池的其余视觉区分仍在：建筑图标不同（骨门 121 宽 vs 马戏团 235 宽）、等级徽章位、锁定态灰度（`icon.color`）。
- 判据：`tests/bigmap-camp-view.test.ts`「野怪名条跟城池据点同一条红底」。

### 基地界面隐藏「探索」按钮（2026-11-11）

用户口径：*「基地界面隐藏 搜索icon，搜索icon 只在大地图显示」*。

左下角那颗放大镜（`ExploreButton`，「探索」= 定位当前能打、等级最高的野怪，意图 `searchMonster`）原来常显，基地模式也挂在屏幕上。它找的是**地图上的野怪**，基地界面既看不到野怪、也没有可平移缩放的相机，留着只会点出一句「附近没有可挑战的野怪」。

- 显隐进 `BigMapPageLayout.applyMode`：`this.exploreButton.node.active = mode === 'world'` —— 与 `baseView` / `buildMenuButton` / `queuePanel` 同一处、同一套 `mode` 判定，`render()` 与 `setArt()` 都会走到，不需要另加开关。
- 位置不动：Widget `bottom = navigationHeight + 128`（`applyNavigationHeight` 照旧设，节点隐藏时 `updateAlignment` 无害），模式按钮仍在 `+20`，所以基地界面左下角只剩「大地图」一颗，不会留空位。
- prefab 的 `_active` 保持 `true`（编辑器里看得见、好摆位置），初始态由 `initialize → buildUi → render → applyMode` 在首帧定。
- 入战锁不变：`sendIntent` 仍看 `inputEnabled`，隐藏与禁用是两条独立的门。
- 判据：`tests/bigmap-page-bindings.test.ts`——`render(base)` 后 `exploreButton.node.active === false`，`render(world)` 后又变 `true`。

### 模式按钮的「基地 / 大地图」文案丢失（2026-11-25）

现象（用户截图）：左下角模式按钮只剩图标/底框，下面的「基地」（大地图模式下）与「大地图」（基地模式下）四个字整条不见。

根因是**显隐没人管**：`BigMapPage.prefab` 里 `BaseWorldToggle` 的 `ModeIcon` 与 `ModeLabel` 两个子节点都是 `_active:false`。

- 图标之所以还在显示，是因为 `fitBigMapSprite` 第一句就是 `sprite.node.active = !!frame` —— 顺手把节点打开了；
- 文案只被写了 `modeLabel.string`，**没有任何地方把它 `active = true`** ⇒ 字符串写进去了、节点是关的，等于没写。

修法（`BigMapPageLayout`）：

- 抽 `refreshModeButton(mode)` 作为模式按钮**唯一写入口**（图标 / 底框 / 兜底底框 / 文案），`applyMode` 与 `applyDockVisibility` 两处调用。之前这 6 行在两个方法里各抄一份，正是「一处改了另一处漏」的温床。
- 文案的显隐在函数内显式写 `this.modeLabel.node.active = true` —— 不再依赖 prefab 的 `_active`，深覆盖/外部重存 prefab 也吞不掉它。
- `modeLabel.string` 提到 `if (!this.art) return;` **之前**写：纯文本不吃贴图，否则美术未就绪的那几帧，基地模式会停在 prefab 默认的「基地」上（按钮文案是「点下去会去哪」，写反了）。
- prefab 侧同时把 `ModeLabel._active` 改回 `true`（编辑器里看得见、好摆位置），与代码一致、互为保险。`ModeIcon` 仍留 `false`（本来就由 `fitBigMapSprite` 按有没有图来决定显隐）。

⚠️ 这是一类**通病**，见到「prefab 子节点默认关 + 代码只赋值不显隐」的写法都要查一遍：2026-11-11 的 `ExploreButton`（基地界面还在显示）是反面，这次 `ModeLabel`（该显示却没显示）是正面，两条都栽在同一件事上。

判据：`tests/bigmap-page-bindings.test.ts`——基地模式 `modeLabel.string === '大地图'`、大地图模式 `=== '基地'`，两处都断言 `modeLabel.node.active === true`；把 `active = true` 那行删掉，用例立刻红。

### 打不了的据点地块改灰（2026-11-26）

用户口径（两条，前后相隔十几分钟）：

1. *「大地图未开放的据点用灰色填充」* → 追问「灰到哪一层」= **只灰地块部分**（图标 / 名条不动）；
2. *「这类不可攻打的城池据点的势力范围都要使用灰色 / 拖动地图以后叠加的灰色会消失，又变回了原本的颜色 / 灰色使用 #757575」*。

即：**只换势力范围的填充色**，据点建筑图与名条一律不动（建筑图的压暗仍只服务 `unavailable`，见 `BigMapWorldView.refresh`；名条四张 `plate_*` 只表达归属）。

- 取色是 `territoryPaint` 的第四分支（顺序：归属 → 打不了 → 色板）：
  ```ts
  if (city && (city.unplayable || city.state === 'unavailable' || city.state === 'locked')) {
      return { color: BIGMAP_TERRITORY_LOCKED_COLOR, alpha: BIGMAP_TERRITORY_LOCKED_FILL_ALPHA };
  }
  ```
- 🔴 **判据必须是 `IBigMapCityView.unplayable`（配置层），不能只看 `state`** —— 这就是用户报的那个 bug：
  - 进页面时该据点还没收到服务器快照，`campInfo` 为 null ⇒ `state` 走配置 = `locked` ⇒ 铺灰；
  - 地图一拖 → 新据点进入视野 → `visibleCamps` → `CmdSlgCampSimpleInfoRspMsg` 回包 ⇒ `campInfo` 到手 ⇒
    `cityView` 按「服务器能下发就说明已开放」把 `state` **改写成 `open` / `occupied`** ⇒ 灰当场变回色板色；
  - `unplayable = bigMapCityUnlock().reason !== ''`（本期未开放 / 章节 / 开服天数 / 前置城池），**跨快照恒定**。
  两个 `state` 值只留作兜底（老快照缺字段时不至于漏灰）。
- **归属先判**是有意的：服务器下发过的据点必然是 `open` / `occupied`，所以灰与红/绿正常不会同时成立；万一配置把已占的城标成打不了，玩家关心的仍是「这块地是谁的」。
- 为什么不给两档灰度（未开放 / 未解锁）：玩家视角都是「这块还不能玩」，多一档只会让人猜深浅含义。
- 🔴 **灰必须严格 `r = g = b`**（`#757575` = 117）。掺一点蓝就落回色板的「青灰 `(124,140,160)`」，会被读成「某号势力」；用例按 HSV 饱和度 = 0 断言。
- 🔴 **α 取 132（无主 104 与归属 150 之间）**：地图底是暖沙 `#CFAF8C`，中灰按 41% 叠上去几乎等于没染（沙地本身太亮），压到 52% 才落成一块「发闷的暗灰」；但也不该比「己方/他人占据」更抢眼——那才是玩家要冲的目标。
- 刷新要带上新字段：`contentKey` 的城市段里加了 `unplayable ? 'L' : 'O'`（只带 `state` 会在章节推进后不重绘）。

判据（两条腿，缺一条就会出现「单测绿、实机拖一下就退色」）：

- `tests/bigmap-unplayable-ground.test.ts`：联机档只通关第 1 章时，据点 201 快照前 `state='locked'`、快照后 `state='open'`，而 `unplayable` **两端都为 true**；据点 101 已解锁 ⇒ `unplayable=false`（否则整张图会灰）。
- `tests/bigmap-transparent-tiles.test.ts`「打不了的据点整片势力范围铺中性灰」：两种态 + 快照后形态（`state:'open'` 且 `unplayable:true`）都等于 `BIGMAP_TERRITORY_LOCKED_COLOR`、饱和度 0、不与任何色板色重合、能打的仍走色板、α 严格夹在 104 与 150 之间。

### 基地页底图换成 basebigmap（2026-11-27）

用户口径：*「大地图--基地页面的背景图使用【basebigmap】」*（附了资源面板截图与基地实机截图）。**只有基地页换，世界页保持 `bigMapBG`。**

- 新增 `IBigMapArt.baseTiledBackground`（`BIGMAP_BASE_TILED_BG_ART = 'basebigmap'`），与 `tiledBackground` **并存**而不是直接替换：
  世界页底图上压着势力染色，基地页只有地皮与建筑，两页本来就该是两张图。
- `BigMapBaseView.setArt` 取 `art.baseTiledBackground ?? art.tiledBackground` —— 缺图回退世界页那张，绝不因为换图失败变黑底；
  `fallback` 底板与 TILED/SIMPLE 的判定也跟着改用这个合成值（原来写的是 `art.tiledBackground`，漏改会出现「底图换了、兜底底板还跟着旧条件」）。
- `BundleCatalog` 登记 `basebigmap`（bundle 顶层、与 `bigMapBG` 同理不进 `image/` 图集子树）。**漏登记 = 图不显示 + 零报错**。
- 🔴 **这张图必须按 sprite-frame 导入**。它进库时是 `texture`（`basebigmap.jpg.meta` 的 `userData.type = 'texture'`，没有 `@f9941` 子资源），
  这样 `has('basebigmap/spriteFrame')` 恒 false ⇒ 基地页静默退回 `bigMapBG`，表现是「换了图但没变」、日志只有一行未命中。
  本次已把 meta 改成 `sprite-frame` 并补上 `f9941` 子资源（与 `bigMapBG.png.meta` 同形）。**改完要让编辑器重导一次**（Cocos 刷新资源）。
- 平铺要求：`Sprite.Type.TILED` 依赖纹理 wrap mode = repeat，该 meta 的 texture 子资源已是 `repeat`；换图时别把这项改成 clamp。

判据：

- `tests/bigmap-art-loading.test.ts`：`art.baseTiledBackground.path === 'basebigmap/spriteFrame'`（与世界页那张同一批并发加载）。
- `tests/bigmap-base-render.test.ts`「基地页优先用专用底图 basebigmap，缺图才回退世界页那张」：有专用图时 `background.spriteFrame` 必须是它，置 `null` 时回退 `bigMapBG` 且节点仍 `active`。
- `tests/bundle-scope.test.ts`：`bundleForPath('basebigmap') === bigmap`（顺带把早已删库的 `image/base_background` 那条陈旧断言换成它）。

### 自选基地：主城 3 格 / 隐藏格 / 确认放置（2026-12-08）

用户口径（四条，原文）：

> 1.进入大地图默认是基地界面
> 2.隐藏格子，只有在点击建造的时候才展示可以放置的位置，建筑移动需要占据几个格子显示绿色，类似于自选基地的效果，展示可防止区域范围（现在的浅色格子）和建筑占格子面积（浅绿色格子表示）
> 3.主城建筑模型大小放大3倍，占据3个格子，交互的UE同选基地，拖动位置，只有一个放置的按钮，点击后在基地建筑模型下方2px的位置展示建造倒计时的进度
> 4.基地方法后，根据现在已有的建筑数量，新增可放置的格子个数

**占格口径（`2026-12-08` 用户拍板，别再扩大范围）**

| 视角 | 主城占格 | 图标尺寸 | 真源 |
| --- | --- | --- | --- |
| 基地（自选基地） | **3 格**（锚点 + 2 个邻格） | 只在锚点绘制一栋，按足迹质心居中，等比限制在单格宽度与足迹高度内 | `baseBuilding.baseBuildSize = 3` → `bigMapFootprintHexIds` |
| 大地图（城池标记视角） | **1 格** | 标记宽 `BIGMAP_MARKER_BASE_WIDTH = 148` | `playerBaseHexId`（`toCampId` 那座城的锚点） |

- 大地图**保持 1 格**是用户明确选择（追问后答复「大地图保持 1 格」）：那一页是「城池标记 + 势力范围」视角，
  玩家基地钉在城锚点上，3 格是基地内部地块概念，不往世界页扩散。
- 因此世界侧的三处判定**不要**改成 3 格：`bigMapOccupantOf`（单格出 `Base`）、
  `BigMapWorldView.rebuildTerritorySlots` 的 `baseTerritoryEdges`（按 `[hexId]` 描一圈）、
  以及标记拾取（`marker.hexId === data.playerBaseHexId`）。改这三处会连带影响怪物避让、
  据点点击与「回自己的基地」，收益只有视觉一致，不建议动。
- 反之，基地侧的三格是硬约束：`plotCells` 覆盖格也带 `buildingId`、只留锚点报在建 / 挂进度条；
  找主城一律认 `hexId === anchorHexId`（覆盖格会让镜头飘到足迹边缘）。

**隐藏格与三档地块色**

- 平时整片 `terrainByHex[*].node.active = false`；只有 `pendingBuildingId / pendingMoveInstanceId ≠ 0` 才点亮。
- 建造/移建态点亮**整片建造区（5×5 共 25 格，2026-12-23 用户口径：25 格全开放）**，全部空地同为绿色：
  `plotArea`（148,240,76,α150）= 可放空地；`plotFootprint`（148,240,76,α205）= ghost 足迹；
  `plotLocked`（96,96,96,α48）仅作主题色保留，正式玩法不再出现黑灰未解锁格。
  描边同步分档：`placeOk`（绿 + 内外淡绿发光）/ `placeBad`（足迹越界红边），`placeLocked` 灰边不再触发。
  旧 `BIGMAP_BASE_TILE_FILL_ALPHA`（`BigMapBasePresentation` / `BigMapArtCatalog` 那两处注释）已删除。
- 🔴 显示范围 = 合法性：`unlockedPlotHexIds` 覆盖全部 25 格；`placeableHexIds` / `moveableHexIds`
  仍按建筑足迹是否越界 / 占位判定（不可放格红边，合法格全绿发光）。
- 🔴 `syncPlotArea` 拿不到 `plotRows / plotCols` 时按 `cell.row / cell.column` **反推**：
  退成 1×1 会让任何 3 格足迹判越界，ghost 一格都不染（表现为「主城没有体积」），夹具 / 旧存档就吃这条。

**开放格数（2026-12-23 改为全量开放）**

`BIGMAP_BASE_INIT_UNLOCKED_CELLS = 25`、`BIGMAP_BASE_UNLOCK_PER_BUILDING = 0`；
`bigMapUnlockedPlotHexIds` 以中心格 BFS 返回整片 5×5 共 25 格，与显示范围一致，不再出现黑灰未解锁格。
`BigMapRejectCode.PlotLocked` 与文案「这块地还没解锁」保留作防御分支，正式玩法中不再触发；
落点越界或占位仍由 `bigMapCanPlace / bigMapCanMove` 按足迹拒绝（`PlotSpaceShort` / `PlotOutOfRange` / `PlotOccupied`）。

**放置 UE：松手只吸附，✓ 才落位**

- `BigMapIntent.PlaceConfirm` → `BigMapController.confirmPlacement()`：建造走 `requestBuild`、移建走 `requestMove`，
  成功后清 `pending*` 与 `aimPlotHexId`。
- 落点单独用 `ui.aimPlotHexId`，**不能复用 `selectedPlotHexId`**：移建态「点原格 = 取消」靠
  `selectedPlotHexId` 仍是原格，一旦被落点覆盖就取消不掉。
- 页面那颗唯一按钮 `PlaceConfirm`（prefab append-only 追加、96×98、节点 `_lscale = 0.9` 整体缩到 90%、默认隐藏）：
  `active = (摆放 || 移建) && !enteringBattle`，
  `interactable = active && inputEnabled && 落点在 placeableHexIds / moveableHexIds 里`；
  视觉共用公共绿勾按钮 `assets/resources/image/common/ui/button/btn_gou.png`（UUID `5f18794c-236e-4cba-94b4-13c297595dbc@f9941`）：
  2026-12-24 从 `battle/image/gameui/btn_gou.png` 迁入 resources（battle 是按需加载，基地页先开直接引 battle 会白图）；
  原 bigmap 分包副本 `design/btn_gou.png` 已删，battle 自选 HUD 与大地图落位确认共引同一 UUID。旧 `CheckIcon` 子节点已隐藏。
  合法全亮、非法半透明白（`placeConfirmDisabled`）。
- 🔴 按钮跟随落点（与战斗「基地正下方确认按钮」一致）：`BigMapBaseView.confirmPointInParent()`
  按落点格心（含多格足迹中心）换算到父节点坐标并下沉 0.9 行，再叠 `PLACE_CONFIRM_DROP_Y = -15` 下移 15px；
  `BigMapPageLayout` 在 `render` 与 `update`
  里逐帧写位置，镜头平移/缩放与 ghost 拖动时按钮跟手。不再钉在 `dockTop + 108`。

**建造倒计时 = 建筑下方 2px 横条**

- `renderProgressBar`：底槽 + 已完成两笔 `rect`（高 5、宽 = 足迹宽 × 0.7），倒计时文字在条下方 9px。
- 🔴 条顶必须按**图标实际底边**算：`fitPlotIcon` 只把节点中心贴 `y`（`Building` 锚点 0.5）⇒
  `iconBottom = iconCenterY − iconHeight / 2`。拿足迹中心减占高会差 `tileHeight × 0.04`，
  单格约 3.6px。多格模型、状态文字和横条都使用足迹质心的横向偏移。
- 填充色 `ringDone / ringUrgent` = **游戏内统一绿色进度** `[148,240,76]`（战斗掉落宝箱读条同档绿），
  底槽 `ringUnder` 不变（2026-12-22 用户口径）。

**建筑视觉缩放 `baseBuildVisualScale`（2026-12-22）**

- `baseBuildSize` 是**占格数**（足迹 / 放置合法性），不能拿来当显示大小；因此独立新增
  `baseBuildVisualScale`（浮点，缺省 1，`parseBuilding` 里 clamp 到 `[0.5,3]`），只放大绘制。
- 视图 `fitPlotIcon` 按该系数放大图标（上限取足迹盒 / 单格 × scale），`visualScaleOf(buildingId)` 从
  `buildingConfigs` 取；`contentSignature` 含该值，配置变化会重绘。ghost 同步放大。
- 配表三写：`DM-建筑配置.xlsx` P 列 + `doc/塔防数据配置/json/{client,sever}` + `assets/remoteRef`
  （`{k,v,c:1}`，v 数组追加第 15 列）。脚本 `tools/config/patches/patch_base_visual_scale.py`（幂等，
  xlsx 被 WPS 占用时跳过 xlsx 仍写 json）。**主城 1.5、其余 1**。
- 🔴 2026-12-23 已关闭表格并续写 xlsx P 列：23 行数据，主城 1.5、其余 1，P5=`baseBuildVisualScale`、
  P6=`float`；zip integrity OK，xlsx / client / sever / remoteRef 第 15 列三写零差异，已入暂存单。

**首次手动放置**

- 联机空基地：`ensureMainPlacement()`（在 `publish` 里跑，`mainPlacementPrompted` 只提示一次，
  且必须 `serverBaseReady`）直接把 `pendingBuildingId` 指向主城并提示「选择一片空地放置主城」。
- 离线新号由 `createBigMapBaseState` 自动落主城，不会走到这条；`needsMainPlacement()` 判据 =
  「没有主城实例 && 没有主城在建」。

判据：

- `tests/bigmap-base-plot-area.test.ts`：25 格全开放、BFS 无飞地、无 `PlotLocked`、移建覆盖全 25 格、足迹 BFS、主城 3 格锚点。
- `tests/bigmap-base-view.test.ts`「平时整片格子隐藏」「可放置区与 ghost 足迹分成两档颜色」
  「建造态铺满整片建造区：未解锁格暗色可见，确认按钮跟随落点」。
- `tests/bigmap-base-render.test.ts`「建造倒计时画成建筑下方的横条」。
- `tests/bigmap-page-bindings.test.ts`「放置确认按钮只在摆放/移建态出现」「放置确认按钮复用战斗绿勾切图」。
- `tests/bigmap-controller.test.ts`「摆放态点格只吸附落点」「联机空基地进基地即进入「放主城」态」。

**世界模式浮层：空白格迁城 + 其他玩家基地三图标（2026-12-22）**

- 用户口径两处拍板：空白格迁城「复用据点迁城流程」；其他玩家基地三图标「接现有能力」。
- 迁城态沿用 `pendingCampMoveId` / `selectedBaseHexId` / `requestMoveCamp`，只把确认 UI 升级为
  「建筑虚影 + 橙色取消 + 绿色迁城」：`BigMapWorldView.prefab` 在 `Viewport` 下追加 `WorldActionRoot`
  （🔴 不挂在 `Controls` 下，避免受 Widget 尺寸约束），内含 `MoveTarget`（`MoveGhost` / `MoveCancel` /
  `MoveConfirm`）与 `OtherBaseActions`（`BaseDefense` / `BaseEnter` / `BaseAttack`）。
  `MoveCancel` → `BigMapIntent.Clear`，`MoveConfirm` → `BigMapIntent.Primary`；虚影取 `art.home`，
  宽度按 `BIGMAP_MARKER_BASE_WIDTH * zoom` clamp 到 `[60,160]`。
- 迁城浮层出现时 `BigMapPage.refreshInfoContent()` 让位（关城市/野怪/信息弹窗），避免双确认 UI 冲突。
- 点击非玩家基地不再 Toast「暂未开放」，改为置 `ui.selectedOtherBaseHexId`，三图标跟随目标格：
  - 盾牌 `ViewBaseDefense` → `otherBaseDefenseVisible = true`，`buildBigMapOtherBaseDefenseContent` 出
    `名称 · 防御信息 / 战力 / 所在格`；关弹窗发 `Clear` 清选中回到干净态。
  - 房子 `EnterOtherBase` → 切回基地视图并提示（🔴 当前无「查看他人主城」协议，属近似接入）。
  - 剑 `AttackOtherBase` → `attackOtherBase()`：优先命中该 hex 的非本人驻守角色发
    `requestAttackPlayer`，否则取距该格最近的可攻城池发 `requestAttackCity`；都不可攻才提示暂未开放。
- `syncWorldActions()` 在 `refresh()` 与 `applyCamera()` 末尾调用，相机平移/缩放时浮层跟手；
  `enteringBattle` 或 `otherBaseDefenseVisible` 为真时收起浮层。
- 圆底 `assets/bundles/bigmap/image/rally/btn_circle.png`（UUID `54f0c21b-548a-4308-9907-204d5336373f@f9941`）
  通过 `_color` 染橙 `(255,155,62)` / 蓝 `(74,174,232)`；图标复用 `icon_rally_shield.png` /
  `nav_base.png` / `icon_sword_cross.png`，按钮复用公共 `btn_primary_yellow`（取消）/ `btn_secondary_green`（迁城）。
- 判据：`tests/bigmap-world-actions.test.ts`（prefab 绑定/资源、5 按钮意图、三态显隐定位、防御内容）、
  `tests/bigmap-controller.test.ts`（迁城取消、其他基地三意图、攻打优先级）、`tests/bigmap-world-prefab.test.ts`。

**基地建造选择态：绿色六边形 + 内外淡绿发光（2026-12-23）**

- 用户口径：「大地图的基地建设选择，六边形地块应该是绿色的，内外两侧边缘有 1~2px 的淡绿色发光」。
- 旧视觉问题：`plotArea` 是白色低透明 `(255,255,255,80)`，叠在橙色沙地上几乎看不出绿；`placeOk` 是深绿
  `(24,92,40,235)`，细边看上去像黑线，且没有内外发光。
- 改法（仅改视图主题与选区绘制，不动 9 格解锁 / 25 格范围 / 占格合法性）：
  - `BIGMAP_SKIN_COLORS.plotArea` / `plotFootprint` 改统一绿 `[148,240,76]`，alpha 分别 150 / 205
    （可放区与足迹两档绿）；`plotLocked` 保持暗灰。
  - `placeOk` 改统一绿 `[148,240,76,240]`；新增 `placeGlowOuter` `(198,255,160,180)`、
    `placeGlowInner` `(224,255,198,220)`。
  - `BigMapBaseView.renderSelectionLayer()` 对 `placeOk` 格画三层：外扩 3px 的 2px 淡绿发光 →
    原尺寸 2px 统一绿主边 → 内缩 4px 的 1.5px 淡绿发光（纵向按 `tileHeight/tileWidth` 等比缩放，
    保证内外等距）；`placeBad` / `placeLocked` 仍单条红/灰边（选中态已统一走同一套三层绿边，见下节）。
- 判据：`tests/bigmap-build-visual.test.ts`「建造选择态六边形地块为统一绿填充 + 内外两侧淡绿发光」、
  `tests/bigmap-base-view.test.ts`「建造态可放六边形为绿色填充，内外两侧 1~2px 淡绿发光」。
- 附带补桩：`tests/bigmap-art-loading.test.ts` 补 `../../common/RewardItemArt` 沙箱桩
  （外部进程为 `BigMapArtLoader` 新增 `loadBigMapRewardArt` 所依赖）。

**迁城选点升级：空地描绿 / 按钮置灰 / 通用确认弹窗 / 生成动效（2026-12-23）**

- 用户口径三步：① 点击空地块弹出迁城按钮提示，地块描绿，不可迁城按钮置灰；
  ② 点击迁城弹通用确认弹窗（提示 / 是否把基地搬到这个【据点名】所在的范围 / 灰取消 + 绿确定）；
  ③ 确认迁城后建筑虚影变实，播建筑生成动效和光效。
- 状态/意图/命令：
  - `IBigMapUiState` 新增 `campMoveTargetValid`；`selectWorld()` 在 `pendingCampMoveId > 0` 下
    不再对非法格直接 Toast 拒绝，而是仍置 `selectedBaseHexId` 并计算 `canMoveToCampPos`，
    由视图表达「描绿 / 置灰」。
  - `BigMapIntent.ConfirmCampMove`：「迁城」按钮先发此意图；`BigMapPage.onIntent` 消费并弹
    `CommonTips`（文案按目标格所在城池/基地名回填，确定发 `Primary`、取消发 `Clear`），
    `BigMapController.handleIntent` 对该意图 no-op。
  - `BigMapViewCommand.CampMoveBuilt`：`requestMoveCamp` 成功后由控制器发出，
    `BigMapPage.onCommand` 转 `worldView.playCampMoveBuildFx(hexId)`。
- 视图：
  - `BigMapWorldView.refresh()` 选中描边在迁城态按 `campMoveTargetValid` 走统一绿
    `placeOk` + 内外淡绿发光 / 灰 `placeLocked`；其他态仍描金。`syncWorldActions()` 按
    `campMoveTargetValid` 设 `moveConfirmButton.interactable` 与 `Sprite.color`（灰 `disabledSkin`）。
  - `BigMapWorldView.prefab` 在 `WorldActionRoot` 下追加 `BuiltFxRoot`
    （`BuiltGlow` + `BuiltBuilding`，默认隐藏），`update(dt)` 按 `startedAt` 累加 elapsed 纯函数算进度：
    0~0.5s 建筑由透明虚影弹跳变实（scale 0.35→1+回弹、alpha 0→255），
    0~0.85s 绿色放射光环扩散淡出（scale 0.6→2.2、alpha 220→0），结束收起。
  - 光效图 `assets/bundles/bigmap/image/rally/fx_build_glow.png`
    （UUID `a6e6c89d-20d8-48a5-9886-5cc934abbb31@f9941`），bigmap 包内自足不跨包。
- 判据：`tests/bigmap-world-actions.test.ts`（prefab 绑定/按钮意图/置灰/生成动效/弹窗守卫）、
  `tests/bigmap-controller.test.ts`（迁城选格描绿置灰与提交）、`tests/bigmap-*.test.ts` 666/666。

**普通点击选中态修正：绿色六边形 + 内外淡绿发光（2026-12-23）**

- 问题：玩家点击基地空地块（尚未进入摆放建筑态，`selectedPlotHexId >= 0` 且 `pendingBuildingId === 0`）时，
  仍是旧的黑色双环 `selectOuter (20,18,14)` + 金色 `selectInner`，且 `paintTerrain()` 在非编辑态
  隐藏全部绿色六边形地皮，因此画面上看到的是黑色细六边形。
- 改动：
  - `BigMapTheme.BIGMAP_SKIN_COLORS` 移除 `selectOuter` / `selectInner`；`glowFill` 改绿色 `(148,240,76,76)`。
  - `BigMapBaseView.renderSelectionLayer()` 抽出 `strokePlaceableHex()`，`'selected'` 与 `'placeOk'`
    共用外 2px 淡绿发光 → 2px 绿主边 → 内 1.5px 淡绿发光三层描边。
  - `BigMapBaseView.paintTerrain()` 在非编辑态按 `selectedFootprintSet()` 点亮选中格（多格建筑为整个足迹）
    的绿色六边形地皮，取消选中后收回；无选中态时仍整片隐藏。
- 判据：`tests/bigmap-base-view.test.ts`「普通点击选中空地：绿色六边形填充 + 内外 1~2px 淡绿发光，不再画黑边」、
  `tests/bigmap-build-visual.test.ts` 主题色断言、`tests/bigmap-*.test.ts` + `config-boundaries` 667/667。

**大地图空白格直接弹出迁城浮层 + 六边形挖孔绿边（2026-12-23）**

- 问题：此前必须先从驻守名单进 `pendingCampMoveId` 才显示迁城浮层；大地图直接点空白格
  要么 `clearSelection()` 后什么都不显示，要么被 `cityByHex` 判成 `City` 选中城池，
  因此既没有建筑虚影/迁城按钮，也没有选中六边形亮起。
- 改动：
  - `BigMapController.selectWorld()`：城池分支只在 `hexId === city.anchorHexId` 时选中城池；
    `Empty` 与城池占地内非 anchor 格都按「空白格」处理，直接置 `pendingCampMoveId` /
    `selectedBaseHexId` 并算 `campMoveTargetValid`。据点优先取点击格所属 `territoryRegions()` 的
    `id`，否则回退 `playerCampId` / 首个可迁城据点；范围外格仍选中但按钮置灰。
  - `BigMapWorldView.refresh()`：迁城合法格修正内外发光方向（此前外发光写成 `expand=-3` 内缩、
    内发光写成 `expand=4` 外扩），与基地建造统一为外扩 3px 的 2px 淡绿发光 → 2px 绿主边 →
    内缩 4px 的 1.5px 淡绿发光；`markerLayer` 只描边不填充，中间挖孔露出原地形。
    不可迁城格仍单条灰边，其他态仍金边。
- 判据：`tests/bigmap-controller.test.ts`「直接点击大地图空白格即进入迁城选点态」、
  `tests/bigmap-world-actions.test.ts`（外扩/内缩方向、无 `markerLayer.fill`），`bigmap-*` + `config-boundaries` 668/668。

**确认按钮下移缩放 + 建造区 25 格全开放（2026-12-23）**

- 用户口径：① 基地建造确认按钮下移 15px、整体缩小成 90%；② 所有可放置地块都应为绿色带淡绿发光，不应出现黑灰地块。
- `BigMapPageLayout.syncPlaceConfirmPosition()` 在 `confirmPointInParent()` 基础上叠加 `PLACE_CONFIRM_DROP_Y = -15`；
  `BigMapPage.prefab` 的 `PlaceConfirm` 节点 `_lscale = (0.9, 0.9, 1)`（视觉 86.4×88.2，UITransform 仍 96×98）。
- 黑灰格根因：`BIGMAP_BASE_INIT_UNLOCKED_CELLS = 9`、`BIGMAP_BASE_UNLOCK_PER_BUILDING = 2`，主城 1 级时
  仅中心 3×3 共 9 格开放，外圈 16 格走 `plotLocked` 暗灰 + `placeLocked` 灰边（用户选「全部 25 格可放置」）。
  改为 `INIT = 25`、`PER_BUILDING = 0`，`bigMapUnlockedPlotHexIds` 直接返回整片 5×5；
  `plotLocked` / `placeLocked` 主题色保留但正式玩法不再触发，合法格统一绿 + 内外淡绿发光、
  足迹越界格红边。`BigMapRejectCode.PlotLocked` 仍作防御分支保留。
- 判据：`tests/bigmap-page-bindings.test.ts`（下移 15px 与 0.9 缩放）、
  `tests/bigmap-base-plot-area.test.ts`（25 格全开放、无 `PlotLocked`）、`bigmap-*` + `config-boundaries` 668/668。

**城池界面收起主底栏与大地图顶栏（2026-12-23）**

- 用户口径：打开城池（大地图）界面时隐藏底部菜单栏与顶部玩家信息和资源栏，只保留城池图像和城池相关弹窗/按钮（对齐占城大师参考图）。
- `BigMapPageLayout.syncChrome(mode, dockActive)` 由 `syncDock()` 统一驱动：`mode === BigMapMode.World` 或基地建造面板展开时，
  `TopHud`（玩家卡 + 资源栏）`active = false`，且经既有 `setDockVisibilityListener` 通知 `BigMapEntry.onDockVisibility`
  收起 `MainTabHost.navBar`；切回基地且面板收起时一并恢复。`applyMode()` 不再无条件打开 `TopHud`。
- 城池相关按钮（`ExploreButton`、`BaseWorldToggle`、集结抽屉、世界浮层与城池弹窗）不受影响；页面视口 insets 保持不变，避免布局抖动。
- 判据：`tests/bigmap-page-bindings.test.ts`「城池界面收起玩家卡资源栏与主底栏…」，`bigmap-*` + `config-boundaries` 669/669。

**迁城选点浮层精简：只留绿按钮 + move_base 图标（2026-12-23）**

- 用户口径：点地块时只需要地块描边和绿色「迁城」按钮（用 `move_base` 图标），不要橙色取消按钮和建筑虚影。
- `BigMapWorldView.prefab`：`MoveGhost` / `MoveCancel` 默认 `_active=false`；`MoveConfirm` 居中（`x=0`），
  追加 `MoveBaseIcon` 子节点绑定 `move_base.png@f9941`（44×44 @ x−42），`Caption` 缩到 96 宽并右移 22。
- `BigMapWorldView.syncWorldActions()` 显式保持 `moveGhost.node.active=false`、`moveCancelButton.node.active=false`；
  构建成功后的生成动效 `playCampMoveBuildFx()` 不变。
- `BigMapController.selectWorld()`：选点态下再点同一格即 `clearSelection()` 退出（替代橙色取消按钮）。
- 判据：`tests/bigmap-world-actions.test.ts`、`tests/bigmap-controller.test.ts`；`bigmap-*` + `config-boundaries` 669/669。

**未解锁建筑在建造列表里就拦截：按钮置灰、点击无反馈（2026-12-23）**

- 用户口径：建筑未解锁应该在建造列表里就拦截，按钮置灰，点击无反馈。
- `BigMapPageLayout.refreshDock()`（建造页签）：未解锁条目进卡位时按钮不再隐藏，改为保留显示但置灰
  （`interactable = inputEnabled && card.enabled`，`color = BIGMAP_DOCK_COLORS.lockedArt`），按钮文案显示
  `card.lockedReason`（如「通关冒险第 7 章解锁」）；图标/卡片同步走 `lockedCard / lockedArt` 灰化。
- `BigMapPageLayout.onDesignCardClick()`：`!card || !card.enabled || card.lockedReason` 直接 return —— 不关面板、不派发
  `BigMapIntent.Build`、不弹任何提示。
- `BigMapController.chooseBuilding()`：未解锁分支由 `feedback(reason)` 改为静默 return（列表已置灰拦截，这里只做防御）。
- `BigMapPage.prefab` 的 `Card0`（未解锁展示锁卡）追加 `BtnLock` 置灰按钮底图（复用 `BtnBuild` 图 `ebd790b6…@f9941`，
  底色 `lockedArt (112,116,126)`，180×60 @ y−122），`Reason` 解锁条件文案叠到按钮上（字号 16 / 行高 22 / 170→180 宽）；
  `BtnLock` 排在 `Reason` 之前（下层），点击无 Button 组件自然无反馈。
- 判据：`tests/bigmap-page-bindings.test.ts`（未解锁按钮置灰 + 点击不派发）、`tests/bigmap-page-prefab.test.ts`
  （Card0/BtnLock 结构）、`tests/bigmap-controller.test.ts`（未解锁 build 意图静默、已解锁仍可进入摆放态）。

**删除大地图一键收取按钮（2026-12-23）**

- 用户口径：大地图（城池）界面不显示右上角「一键收取」按钮。
- `BigMapPageLayout.applyMode()`：`harvestButton.node.active` 恒为 `false`（原为 `!base`，世界模式显示）；
  `onLoad()` 解绑其点击监听并删除 `onHarvestClick`。Prefab 节点保留但默认 `_active=false`，不再在任何模式出现。
- 判据：`tests/bigmap-page-bindings.test.ts`、`tests/bigmap-page-prefab.test.ts`、`tests/bigmap-hud-skin.test.ts`；
  `bigmap-*`（663）+ `config-boundaries` 合计 670/670 通过。

**基地 / 大地图顶栏玩家卡与资源栏对齐冒险页（2026-12-23）**

- 用户口径：基地与大地图模式里的名字信息要和冒险界面名字信息位置一致；大地图资源栏与名字信息框同步对齐上移。
- 抽公共纯 TS `assets/script/app/common/HudTopLayout.ts`：`MAIN_HUD_TOP_LAYOUT`（16 / 131 / 1280÷720）与 `resolveMainHudTop()`，
  `MainHudLayout` 与 `BigMapPageLayout` 共用同一安全区 / 长屏留白口径（避免两份公式漂移）。
- `BigMapPageLayout.alignTopHud()`：按页面宽高、`view.getVisibleSize()` 与 `sys.getSafeAreaRect` 算出与冒险页一致的 `topInset`，
  再以 HudTopBar 在 TopHud 内的基准 y / 高度反推 TopHud 容器 y，使 HudTopBar 上沿距屏顶 = 冒险页 TopHud Widget top；
  HudTopBar 内的 PlayerCard 与 ResBar 整体同步上移。删除原 `BASE_REFERENCE_HEIGHT=1610` 固定留白 156px 的公式。
- 判据：`tests/bigmap-page-bindings.test.ts`「基地与大地图顶栏的玩家卡和资源栏与冒险页同一顶部留白（普通屏 / 长屏）」，
  `bigmap-*` + `main-hud-layout` + `config-boundaries` 677/677。

**迁城选点浮层置顶 / 补回按钮文案 / 成功提示据点名（2026-12-23）**

- 用户口径：迁城的格子提示框应在最上层、更清晰；迁城按钮文案「迁城」丢失；迁城成功提示「你已经迁到【据点名】」。
- `BigMapWorldView.prefab`：`WorldActionRoot` 从 `Viewport` 移到根节点 `BigMapWorldView` 最末子节点
  （排在 `Viewport` / `Controls` 之后，高于地图图层与选中描边，且不再受视口 `Mask` 裁剪）；
  `MoveConfirm` 的 `_children` 补回 `Caption`（此前只剩 `MoveBaseIcon`，导致「迁城」文案不渲染）。
- `BigMapCampMove.formatBigMapCampMoveMessage(status, campName?)`：`Ok` 且传入据点名时返回
  `你已经迁到【${campName}】`，未传则回退「迁城成功」。
- `BigMapController.primary()`：发起迁城前捕获 `model.cityView(campId)?.name`，成功反馈带目标据点名。
- 判据：`tests/bigmap-world-actions.test.ts`（WorldActionRoot 根节点最末 + MoveConfirm/Caption 文案）、
  `tests/bigmap-world-prefab.test.ts`（根节点子节点顺序）、`tests/bigmap-camp-move.test.ts`（成功 Toast 带据点名）。

**大地图选中格描边独立顶层并在势力颜色之上（2026-12-23）**

- 用户口径：点击空地色块格子的六边形描边要显示在势力颜色上层，现在描边被缩放压细后完全看不清。
- `BigMapWorldView.prefab`：`Viewport` 末尾新增 `SelectionLayer`（`cc.UITransform` + `cc.Graphics`，最后子节点），
  绑定到 `BigMapWorldView.selectionLayer`，位于地图内容（含 `Ownership` 势力填色与 `Buildings` 标记）之上。
- `BigMapWorldView.drawSelection()`：选中格描边改画在独立 `selectionLayer` 上，使用视口像素坐标
  （`hexCenter*zoom + content.position`），主绿边 3px、外扩 3px 的 2px 淡绿外层发光、内缩 4px 的 1.5px 内层发光，
  中间挖孔不填充；线宽不随 `zoom` 缩小，缩放后仍清晰。`applyCamera()` 同步重绘跟随平移/缩放。
- 判据：`tests/bigmap-world-prefab.test.ts`（Viewport 子节点顺序 + selectionLayer 绑定）、
  `tests/bigmap-world-actions.test.ts`（选中描边画在独立层、zoom 0.5/0.15 下线宽仍为 2/3/1.5 像素）。

**不可迁城格：迁城按钮整颗灰度置灰（2026-12-23）**

- 用户口径：不可以迁城的地方，地块上的绿色「迁城」按钮要明显置灰。
- 原实现只把按钮 Sprite 颜色乘 `disabledSkin(140,140,140)`，绿色贴图乘灰后只是变暗的暗绿仍像可点。
- `BigMapWorldView.prefab`：新增绑定 `moveConfirmIcon`（`MoveBaseIcon` 的 Sprite）与 `moveConfirmCaption`（`Caption` 的 Label）。
- `BigMapWorldView.syncWorldActions()`：`valid=false` 时按钮底图与图标 `grayscale=true` 并压暗 `disabledSkin`、
  文案改 `disabledText`，`interactable=false`；回到可迁城格恢复 `grayscale=false` 与白色。
- 判据：`tests/bigmap-world-actions.test.ts`（可迁/不可迁/恢复三态与 prefab 绑定）。

**大地图恢复顶部玩家卡与资源栏（2026-12-23）**

- 用户口径：大地图顶部的玩家名片信息与资源栏要展示，不能隐藏（仅保留城池图像与相关弹窗的旧口径作废）。
- `BigMapPageLayout.syncChrome(mode, dockActive)`：`topHud.node.active = !dockActive`，城池（World）模式不再隐藏顶栏；
  主界面底栏仍按 `mode === World || dockActive` 收起；基地建造面板展开时顶栏仍收起，切回基地恢复。
- 判据：`tests/bigmap-page-bindings.test.ts`「城池界面保留玩家卡资源栏并收起主底栏…」；bigmap-* + config-boundaries + main-hud-layout 679/680（唯一失败为既有缺失 remoteRef/rallyBattleConfig.json）。

**未解锁建筑在建造列表内不显示建造按钮，改显示解锁条件（2026-12-23 晚）**

- 用户反馈：未解锁建筑仍可点击进入摆放，服务端回「建筑未解锁」后流程卡住；列表内应直接不显示建造按钮、改显示解锁条件。
- 根因（装饰雕像）：`BigMapBasePresenter.buildMenu()` 合并同类建筑时跳过了被锁的成员继续找后面的已解锁 id ——
  kind 8 的配置顺序是 71021~71023（sort 3，`unlockType=3` 积分购买恒锁）在 71018~71020（sort 4）之前，
  原逻辑跳到 71018 当成「可建」，列表出「建造」按钮，提交却被服务端拒「建筑未解锁」。
  改为先取同类中「下一座未满上限」的建筑（按配置顺序）再判解锁：被锁即整行锁定并给出该建筑的解锁条件。
- `BigMapPageLayout.refreshDock()`：未解锁卡的建造按钮节点整体隐藏（`active=false`、`interactable=false`），
  显示新增 `LockPlate` 灰底（`BigMapPage.prefab` 的 Card1/Card2 各加一个 `LockPlate` 精灵节点，默认隐藏），
  解锁条件文案复用 `BtnText`（字号 16 / 行高 22），已解锁时恢复 24/26 并隐藏底板。
- `BigMapController.confirmPlacement()` / `runAction()`：摆放提交失败（含服务端拒绝）也清空 `pendingBuildingId` 与落点，
  退出摆放态，不再卡在落点确认。
- 判据：`tests/bigmap-presenter.test.ts`（装饰雕像锁定 + 条件文案）、`tests/bigmap-page-bindings.test.ts`
  （未解锁卡隐藏按钮/显示 LockPlate/文案字号/点击不派发）、`tests/bigmap-controller.test.ts`（提交失败退出摆放态）。

**大地图集结弹窗按钮复用公共按钮与未使用切图清理（2026-12-24）**

- 用户口径：检查 `bigmap/image/rally` 未使用资源并清理；按钮能用 common 复用尽可能复用。
- 清理零引用图 2 张：`icon_refresh.png`（`FriendArt.refreshIcon` 走 `main-pages/image/friend/icon_refresh`，与 rally 图不同字节）、`tag_status_red.png`。
- 按钮映射：`btn_yellow_primary` / `rally_btn_join_9slice` → `common/ui/button/btn_primary_yellow`；`btn_green_primary` → `btn_secondary_green`；`btn_blue_primary` → `btn_cancel_blue`。覆盖 `AutoJoinPopup`（StartBtn）、`BigMapMonsterPopup`（RallyBtn）、`BigMapPage`（RallyEntryBar/ExpandedContent/JoinButton）、`RallyInviteAnswerPopup`（AcceptBtn）、`RallyInvitePopup`（InviteBtn×15 / RecruitBtn / InviteAllBtn / 组件 `inviteFrame`）、`RallyListPopup`（JoinBtn×15 / RefreshBtn / LoadMoreBtn）、`RallyTeamPopup`（AutoJoinBtn / StartBtn）共 41 处引用；Sprite 保持 `_type=1 + _sizeMode=0 + _isTrimmedMode=false`，节点尺寸/位置/颜色不变。
- 保留件：`btn_red_primary`（停止·红）、`btn_tan_secondary`（次要/退出/拒绝·米白）、`btn_disband_red`（解散·珊瑚红，与 `main-pages/image/friend/btn_reject_coral.png` 同字节）、`btn_circle`（浮层圆底染色基）、`btn_info`、`btn_stepper_minus/plus`、`checkbox_checked/unchecked`、`tab_normal/tab_selected`——common 三色钮无对应色或属状态/图标/圆底素材。
- 旧 4 张按钮与 2 张零引用图共 6 组 `.png`/`.meta` 已 `svn delete`；`common-ui-panel-unify` 增 `BIGMAP_RALLY_RETIRED_ART` / `BIGMAP_RALLY_RETIRED_UUIDS` 防回流，`tests/rally-ui-prefab.test.ts` 等集结弹窗绑定用例保持通过。

**城池弹窗战斗按钮复用公共金钮（2026-12-24）**

- `BigMapCityPopup.prefab` 的 `BtnFight` 与 `BtnPlayerActions` 原共用 `concept/popup/btn_fight.png`（277×108，SIMPLE/TRIMMED），已改引 `common/ui/button/btn_primary_yellow.png`（`02870320-caf5-4d54-986c-fc8248fb9d3d@f9941`），Sprite 统一 `_type=1 + _sizeMode=0 + _isTrimmedMode=false`，节点尺寸 277×108、位置与 Widget 未动。
- 旧图 `concept/popup/btn_fight.png` + `.meta` 已 `svn delete`；`tests/bigmap-city-popup.test.ts` 的 277×108 几何断言保持通过；`common-ui-panel-unify` 增 `BIGMAP_CONCEPT_RETIRED_ART` / `BIGMAP_CONCEPT_RETIRED_UUID` 防回流。

**集结列表面板/标题统一到公共弹窗皮肤（2026-12-25）**

- 用户口径：`RallyListPopup` 的面板与标题参考 `Mail`，用公共弹窗面板与标题，以及邮件同款标题字样式。
- `Panel` 底图：`bigmap/image/rally/bg_popup_frame.png` → `resources/image/common/ui/panel/bg.png`（`ec3652f0-bef3-4dfc-b253-7038644cc174@f9941`），保持 `SLICED + CUSTOM + trim=false`，节点 624×928、位置 (0,4) 未动。
- `Panel/Header` 标题木牌：`bigmap/image/rally/bg_header_wood.png` → `resources/image/common/ui/panel/title.png`（`39dc5aa1-4056-49da-95e3-9bff375f96b7@f9941`），`SIMPLE + CUSTOM + trim=false`，尺寸 380×98 → 420×122，节点 y 442 → 454（与 FilterBar 保持原 15px 间距、顶部露出对齐 Mail）。
- `TitleLabel` 字样式对齐 `Mail.prefab` 的 `Title`：字号 40、行高 50、字距 4、粗体、字色 `#FFFAEB`（255,250,235）、描边 `#5C2D0C`（92,45,12）宽 2。
- 节点名与脚本字段（`titleLabel` / `closeButton`）未改；`bg_popup_frame` / `bg_header_wood` 仍被 `AutoJoinPopup`、`BigMapMonsterPopup`、`RallyInviteAnswerPopup`、`RallyInvitePopup`、`RallyTeamPopup` 引用，未删除。
- 校验：`tests/common-ui-panel-unify.test.ts` 的公共皮肤统一清单加入 `RallyListPopup`（12 项）并锁定背景框/木牌/字样式；备份 `tmp/rally-list-chrome-20261225/`；离线渲染与 Mail 并排核对，未在 Cocos 编辑器/实机重新截图。

**集结/大地图弹窗统一公共面板、标题与条状九宫变形修复（2026-12-25）**

- 用户口径：弹窗面板、标题背景、标题字、弹窗布局参考邮件（Mail），并排查修复截图中 StatusBar / PrepaidBar 被压扁变形的问题。
- 面板与标题：AutoJoinPopup、BigMapMonsterPopup、RallyInviteAnswerPopup、RallyInvitePopup、RallyTeamPopup 的 Panel 底图由 g_popup_frame.png 改为 
esources/image/common/ui/panel/bg.png（c3652f0-bef3-4dfc-b253-7038644cc174@f9941，保持 SLICED + CUSTOM + trim=false，各弹窗面板尺寸/位置未动）；Panel/Header 木牌改为 common/ui/panel/title.png（39dc5aa1-4056-49da-95e3-9bff375f96b7@f9941，SIMPLE + CUSTOM + trim=false，410×104 / 380×98 → 420×122；Header y：624×952 类 450→466、Answer 360→350，顶部露出约 51px 对齐 Mail/RallyListPopup）；TitleLabel 字样式对齐 Mail/Title（fs40、行高 50、字距 4、粗体、字色 #FFFAEB、描边 #5C2D0C 宽 2）。
- 关闭钮布局：6 个集结弹窗的 CloseBtn 统一 64×64 并放到木牌右上角（624×952 类 (286,457)、Answer (284,327)、RallyList (286,445)，即标题中心下方 13px、距面板右边 26px，与 Mail 相对关系一致）。
- 变形根因：g_summary_bar.png 为 240×88、上下边框共 40px，实际显示高度仅 48~66（AutoJoinPopup 的 StatusBar 66 / PrepaidBar 48 / SummaryBar 62；BigMapMonsterPopup 的 FogHint 48 / StaminaBar 56 / PowerBar 56），九宫上下边框吃掉几乎全部高度，内凹圆角被压扁；g_status_amber.png 为 240×64、上下边框共 36px，而 NameCapsule 42 / CoordCapsule 36 同样 tight 变形。
- 修复：在 igmap/image/rally/ 新增两张按实际显示高度绘制的紧凑九宫条——g_summary_bar_slim.png（240×56，边框 T/B=18、L/R=24，uuid 1d89b4bd-1b5c-4433-a8ac-67ca35a09338）与 g_status_amber_slim.png（240×44，边框 T/B=14、L/R=24，uuid 7fdcd11-2639-4d01-b524-d943706b657e），packable=false；替换 8 处小高度 Sprite（AutoJoin 3 处 summary、Monster 3 处 summary + 2 处 amber）。RallyListPopup.FilterBar（556×124）、RallyTeamPopup.BonusBar（548×64）等高度足够或等于原高的引用保持原图。
- 校验：common-ui-panel-unify 统一清单 12→17 项通过（22/22）；
ally-ui-prefab 10/10；close-button-placement 6 个集结弹窗列入 KEEP_POSITION（效果图关闭钮在木牌右上角）后仅剩既有基线红（MaterialDungeon / PlayerInfoOther / MilitiaTalentOverview）；MCP 
efresh_assets + alidate_prefab_references 6 份 prefab 缺失 0；备份 	mp/rally-popup-skin-20261225/，离线 9-slice 渲染与 Mail 并排核对通过，未在真机重新截图。
- 2026-12-25 追改：RallyListPopup 底部「刷新列表 / 加载更多」按钮高度 68 → 82（与同家族底部主按钮 82 对齐，y 仍 -370）；列表无更多可加载或空态（LoadMoreBtn 隐藏）时，由 RallyListPopup.layoutFooterButtons 把刷新按钮移到面板水平居中（x=0），双按钮可见时刷新按钮仍在左槽位 -141；	ests/rally-ui-prefab.test.ts 锁定两按钮 266×82 与槽位几何。
- 2026-12-25 追改（虚拟列表）：RallyListPopup 的 ListScroll 由 cc.ScrollView + 15 个静态行改为 VirtualScrollView + 单行模板（对齐 Mail）：ListScroll 挂 UITransform + cc.Mask + cc.Graphics + VirtualScrollView，删除中间层 ListView，ListContent 直接挂 ListScroll 下并只保留 TeamRow0（524×104）作为 itemNode，spacing/headerSpacing/footerSpacing 均为 8，enableItemClickEffect=false；脚本移除 rowLabels/listRows/joinButtons/listContent/rowTeamIds，onInit 设 renderItemFn，renderRows 按 teams.length 全量 setTotalCount（追加页先 skipSnapToEndOnce 保持原滚动位置，同数量时逐条 refreshIndex 刷新倒计时，首个 teamId 变化且非 loading 时 scrollToTop(false)），行内点击经 VScrollViewItem.dataIndex 取当前条目，不再有 15 行截断。tests/rally-ui-prefab.test.ts 锁定虚拟列表结构、模板行与源码接线；本文件追加记录。
