# 章节领地地图编辑器

章节领地与对战地图是两套协议，入口为 `http://127.0.0.1:8787/territory.html`。

```powershell
node tools/map-editor/server.mjs --open
python tools/map-editor/copy_territory_maps.py --dry-run
python tools/map-editor/copy_territory_maps.py --id chapter_01
```

Windows 下也可以直接双击 `tools/map-editor/copy-territory-maps.bat`；支持把参数继续传给 Python 脚本，例如：

```powershell
tools\map-editor\copy-territory-maps.bat --dry-run
tools\map-editor\copy-territory-maps.bat --id chapter_02
```

编辑器保存到 `tools/map-editor/presets/territory/`，发布时把**同一份校验后的 JSON**写入两个目标：

| 目标 | 用途 | 是否生成 `.meta` |
| --- | --- | --- |
| `assets/resources/config/territory-maps/` | Cocos 资源（客户端读） | 是 |
| `doc/塔防数据配置/json/sever/territorymap/` | 策划侧服务端地图 | 否 |

> `sever` 是仓库既有拼写（与 `tools/config/export_tafang.mjs` 一致），不是 `server` 的笔误。

### 站点累计翻开门槛

站点面板的「累计翻开地块数」为选填正整数，保存为 `unlock.requiredOpenedCellCount`。留空会省略字段。「前置格 ID」和数量可独立填写，两项都填时必须同时满足。带数量门槛的主线站点使用地图里的 `requiredCells`，其中 `[]` 表示纯数量门槛。共用一次区域解锁的站点须配置相同的前置集合和数量。导出会拦截超过其他可玩格总数的门槛，配图时还需实走推进路径，确认门槛达成前有足够的地块可翻开。

第一章固定资源 `fixedResource_12`（268 号格）可用来验证。测试配置要求前置 288 号格完成，且本章已累计翻开 5 格。两项满足前点击不发送解锁请求，达到 5 格后才回到原有价格与点击解锁流程。正式地图可在服务端支持新规则后发布。

服务端同步规则

- 用 `levelChapter` 选取该章地图与玩家进度。累计数取服务端确认的 `unlockCells` 和 `passCells` 并集，按格 ID 去重，排除起点和越界 ID。已解锁后再通关只占一个计数，区域纯展示扩散、预告格和未确认的客户端进度不计入。
- 在 `CmdCityChapterUnlockCellReqMsg` 的首次解锁写入前校验该区实际入口的全部前置和数量。关卡前置按现有区域通关规则，宝箱前置按现有解锁规则。数量门槛对同一批区域格的入口一致，本次尚未开启的格不能计入本次门槛。
- 条件不足时在扣费、发奖和写入前拒绝。成功时将实际开启的全部格 ID 写入章节进度并放入回包，完整快照应能恢复累计数。连点、重试和重新登录不得重复计数。现有解锁请求及章节快照字段足以承载这条规则。
- 编辑器网页「发布」只写客户端资源。双端联调用 `python tools/map-editor/copy_territory_maps.py --id chapter_01`，把同一份校验后的地图同时导出到客户端和策划侧服务端目录。
> 策划目录不是 Cocos 资源目录，**不生成 `.meta`**。
> 不写策划 `client`：那是 eSon 配表中间目录，写进去会被 `ref_compress_json.py` 扫进
> `assets/remoteRef` 形成冗余副本。`presets_io.publish()` 会拒绝落在 `client` 下的落点，
> 并在每次发布时顺手清掉 `client` 里同名的历史遗留副本（`--dry-run` 只报告不删）。

发布前会检查地图尺寸、初始格、固定站点、前置依赖、站点重叠、随机候选格和资源字段；站点数量不是 10 个只提示 warning，不阻断保存。校验只跑一次，两份产物按字节相同。

固定资源点选中后，在右侧填写“固定资源奖励 ID”，对应策划“关卡地图格子奖励”表的正整数 ID。每个固定资源点可以独立填写，切换格子或点击保存时会提交当前输入，地图 JSON 记录在该站点的 `rewardId`；原有 `configId` 保持原义。旧地图没有 `rewardId` 时仍可加载，待策划给出具体 ID 后逐点补齐。
右侧“批量设置固定资源奖励”可输入一个正整数奖励 ID，一键覆盖当前地图全部固定资源格的 `rewardId`。该操作可一次撤销，仍需 Ctrl+S 保存；其他类型站点不受影响。

客户端静态模型位于 `assets/script/app/territory/model/TerritoryMapConfig.ts`。玩家占据、探索中、停用等进度状态不写进静态地图 JSON，应由后续 `TerritoryProgress` 运行时模型保存。

巡逻宝箱：选择左侧“巡逻宝箱”工具绘制，或把所选站点类型改为“巡逻宝箱”，在右侧填写**一个**战斗 ID（例如 `1001`）。切换格子、校验、保存或导出时会提交当前输入；改变站点类型后点击“应用站点”。JSON 使用 `type: "patrolChest"` 与正整数 `battleId: 1001`（2026-11-18 起是**单值**，旧的数组字段 `battleIds` 已废弃、校验会直接报错）；允许编辑中暂时留空，保存/发布时必须填。野怪巡逻 ID 单独填写，JSON 使用可选数字字段 `patrolId`；填写时必须为正整数，留空则不输出该字段，兼容旧地图。普通站点仍使用原有 `configId`。**一片巡逻区 = 相同的巡逻宝箱 ID（`site.id`）**：整片共用同一个 `battleId`，路线、停巡、绑关卡都按这个组算；刷到已有巡逻区边上会自动沿用那一片的 ID，也可以选中任意一格点「同步到同巡逻区」把战斗 ID 与前置写给整片（`patrolId` 不同步，一片只在该出怪的那一格填）。片区内格子（包括 footprint）全部解锁后，客户端从填有 `patrolId` 的格子生成对应 `monsterCard.id` 的模型，在这一片的格子内循环往返。

### 巡逻宝箱锚点 = 片区中心（2026-12-15）

宝箱模型 / 价格 / 锁 / 野怪出发点都绑在带 `patrolId` 的那一格；锚点落在片区角落时，整只宝箱
贴着边缘，进图读成「这一片没东西」。新建或改完巡逻区后跑一次：

```powershell
python tools/map-editor/center_patrol_chests.py --dry-run
python tools/map-editor/center_patrol_chests.py            # 改预设 + 发布三处
python tools/map-editor/center_patrol_chests.py --strict   # 并列也迁到视觉重心最近格
python tools/map-editor/center_patrol_chests.py --check    # 只校验，不写盘
```

口径：锚点到片区内其它格的**六边步数和最小**；并列取离视觉重心最近的（`--strict` 时并列也迁）；
现锚点已经并列最小且未开 `--strict` 则保留（2×2 / L 形不白挪，避免牵动 `monsterBoxRescue` /
`territoryPreview` 的格子绑定）。`patrolId` 与装饰宝箱 `buildingId`（69021）同进同退。脚本一次写预设、
客户端资源、策划 `sever/territorymap` 三处，别手改其中一份。守卫：
`tests/territory-patrol-node-ui.test.ts`「★所有章节：每片巡逻宝箱的锚点都在片区的视觉中心格」。

⚠️ 1001 救援宝箱所在的 `patrolChest_200` 承载格是固定锚点（2026-12-21 起为 **247**，267 只摆女主 +
「救救我！」气泡）。换锚点时必须同时跑
`python tools/config/patches/apply_newbie_preview_presentation.py --apply`，把 `PVP-建筑.xlsx` 救援宝箱
（247 开箱行 + 267 纯气泡行）、`PVP-关卡.xlsx` 预告格 267 的卡面（1001 女主）、`G-功能开启.xlsx` /
`open` 的 `passCell` 格号，与两份 `monsterBoxRescue.json` / `territoryPreview.json` 一起迁；
6-1 引导的 `Map/Chest_Rescue` 是逻辑焦点，会跟着表走。

巡逻野怪的消失按**战斗 ID** 判定，与关卡同口径：一片巡逻区（同 `site.id`）共用同一个 `battleId`，格子的占点状态共享 —— 任一格已占点即整片通过，该场战斗的巡逻野怪停止出现。同片任一格命中（解锁 / 开战）都按「带 `patrolId` 的那一格」上报后端（怪物配置绑在那格）。宝箱奖励规则另行接入。

**`patrolId` 填哪只（2026-11-20 定案，别再手填）**：必须是该 `battleId` 对应关卡**真实会出**的怪 ——
`monsterBox` 最低等级那行的 `monsterBoxLevel` → `levelInfo` 的 `extraCards.enemy`（NPC 队伍）与
`levelModValue`（塔防出怪组 → `defenceModWave` 波次）；两边都出现的最后一只（= 收尾 BOSS 波）优先。
填一只这关不会出的怪`画面照常、零报错`，只有玩家能发现对不上，所以批量改完一律用
`python tools/map-editor/reassign_patrol_ids.py --dry-run` 对一遍（真源 `patrol_monster_source.py`，
判据会逐片打印）。

### 随机站点的逐格建筑 ID（2026-10-27 批量填充）

右侧「随机站点（所选格）→ 建筑 ID」写的是 `randomSites.buildingIds`（`{"<cellId>": "<建筑ID>"}`），
**只对单个据点的候选格生效**；留空 = 该格统一交给奖励池。空串会被校验丢掉，等于"不写这个键"。

逐格填 400+ 个格子不适合手点，用脚本按比例铺：

```powershell
python tools/map-editor/randomize_random_sites.py --dry-run          # 先看统计
python tools/map-editor/randomize_random_sites.py                    # chapter_01~07 全跑
python tools/map-editor/randomize_random_sites.py --id chapter_03 --ratio 0.8 --seed 7
python tools/map-editor/randomize_random_sites.py --building-ids 69008-69015 --no-publish
```

- 名额 = `round(候选格 × --ratio)`，**先定名额再随机挑格**（52 格的小图逐格抛硬币会漂到 77%/92%）；
- 每格从 `--building-ids` 里均匀抽 1 个，默认 `69008-69015` = `territory_decor_01_v1 … _08_v1`；
- 只认 `chapter_\d{2}`，`chapter_smile` 这类试验图不会被顺手改；
- 改完依次落两处：预设（`indent=2` + LF）、`copy_territory_maps.copy_one`（资源目录 + 策划 sever）。
  不写 `assets/remoteRef`（地图不进策划 client，不会被 `ref_compress_json.py` 扫进去）。

### 关卡 / 首领 / 异步据点的建筑 ID（2026-11-06 批量补齐）

`stage` / `boss` / `asyncPvp` 这三类站点在 `stationIconOf` 里是「**没配 `buildingId` ⇒ 不画建筑**」，
所以 `chapter_02~07` 原本一个建筑都看不到。口径与 `chapter_01` 一致，按**每个 `(type, configId)` 组填一格**：

| 站点 `type` | `buildingId` | `build.json` 的 `buildType` |
| :-- | :-- | :-- |
| `stage` | `69004` | 4 普通关（`territory_outpost_v1`） |
| `boss` | `69003` | 3 boss 关（`territory_boss_v1`） |
| `asyncPvp` | `69002` | 2 异步据点（`territory_async_pvp_v1`） |

```powershell
python tools/map-editor/fill_site_buildings.py --dry-run      # 先看要补哪些格
python tools/map-editor/fill_site_buildings.py                # chapter_01~07 全跑（01 会整章跳过）
python tools/map-editor/fill_site_buildings.py --id chapter_03 --no-publish
```

- **幂等**：组里已经有一格配了建筑就整组跳过，`chapter_01` 跑一遍等于没跑；`--overwrite` 才重写；
- 组内填在 **cellId 最小**的那一格（与遍历顺序无关，重跑结果一致）；
- 为什么不是"每格都填"：同一片战斗区域的所有格子共享同一关，每格都画会长出满片同款建筑
  （用户 2026-10-16 报的「327 和 328 长得一样」），`TerritoryStageBinding` 也优先挑带建筑的那格做代表；
- 落盘与校验同 `copy_territory_maps.py`（预设 → 资源目录 + 策划 sever，不写 `assets/remoteRef`）。

### BOSS 关卡地块必须是「7 格花朵」（2026-12-08）

用户 2026-12-08：「调整 chapter02~07 的 boss 关卡地块，使得 boss 建筑都压在自己相关的地块上，
不要遮挡到其他类型的地块，优先考虑可以插入更多的 boss 地块，需要连接的地方使用一些随机格过渡，
整体扩图的形式」。

**为什么恰好是 7 格**（不是拍脑袋，是两个常量算出来的）：

| 量 | 值 | 来源 |
| :-- | :-- | :-- |
| BOSS 图可见宽 | `84 × buildSize` = **168** | `TerritoryStationView.BUILDING_VISIBLE_WIDTH` × `build.json` 的 `69003.buildSize = 2` |
| BOSS 图可见高 | `145 / 174 × 168` ≈ **140** | sprite trim 174×145 |
| 一格多大 | 列距 **92.25** / 行距 **90** / 格面 **123×90** | `core/hex/HexGridLayout`（视图像素口径） |

168 宽的图放在 123 宽的格上，**必然**溢出到左右邻居；140 高同样溢出上下。
按这套几何逐点采样，「被这张图盖住的格子」恒为 **锚点 + 6 邻居 = 7 格**，且这 7 格
**100% 覆盖**整张图（矩形四角落在斜邻居的格面上）。所以判据只有一条：
**BOSS 站点的 `footprint` = 锚点周围那 7 格**。

改之前的实际缺口（`--check` 实测）：12 个 BOSS 有 14%~41% 的图露在 footprint 外，
并且压在固定资源格 / 随机格 / 巡逻宝箱格 / 关卡格上（40% 左右的格面被压住）。

```powershell
python tools/map-editor/fix_boss_flowers.py --check                  # 只体检：露在外面多少、压到谁
python tools/map-editor/fix_boss_flowers.py --dry-run                # 打印改法，不落盘
python tools/map-editor/fix_boss_flowers.py --id chapter_04          # 单章
python tools/map-editor/fix_boss_flowers.py --preview tmp/preview    # 顺便渲染 BOSS 附近 PNG
```

口径（改之前先读，别改成「缩建筑」）：

1. **优先扩 BOSS 格**，不缩建筑：footprint 由 5~6 格长到 7 格 —— 花朵本身就是建筑的真实占地；
2. **锚点默认不动**。只有花朵会吃掉关卡格 / 异步据点格 / 自己那扇门时才挪锚点
   （`MOVE_PENALTY = 200/格`，关卡格权重 1000、门 150、巡逻格 100、固定资源 30、随机格 3）。
   本轮只有 `chapter_04` boss_2 挪 2 格、`chapter_06` boss_2 挪 1 格，其余 10 个 BOSS 锚点不动；
   锚点一挪，**所有把旧锚点写进 `requiredCells` 的站点都要跟着改**（校验器只认锚点格）；
3. **被吃掉的别家内容往外挪一格**，落点优先级：旧 footprint 让出来的格（贴着花朵、不动形状）
   > 贴着自己的前置格 > 贴着现有内容（不造飞地）> 近。巡逻格必须贴着**同一片**剩下的格子，
   否则整片断成两块；
4. **让出来的旧 BOSS 格改成随机候选格**当过渡（「需要连接的地方用随机格过渡」），
   既不破形状也不留空洞；同时把 `randomSites.buildingIds` 里失效的 key 摘掉（校验器会拦）；
5. 站点的 `id` / `configId` **不改**：`fixedResource_250` 里的 250 是生成时那格、不是坐标，
   改了会牵动「同章不重号」的解锁序号，也可能和别人的 id 撞车。挪位只改 `cellId` / `footprint`。

本轮实测（`--check` 六章全过：0 处露边、0 处压别人）：

| 章 | 改动 |
| :-- | :-- |
| 02 | boss_1/boss_2 10→7 格；`fixedResource_19` 250→268；随机格 +8 |
| 03 | boss_1 5→7、boss_2 6→7；两个固定资源 109→69 / 270→310；随机格 +1 / 并进 4 |
| 04 | boss_1 6→7；boss_2 锚点 271→293（原本压 stage_1）、5→7；随机格 +5 / 并进 1 |
| 05 | boss_1 锚点 86→66（原本压 3 固定 + 1 巡逻，且 106 是它自己的门）、6→7；boss_2 271→272、6→7；随机格 +3 |
| 06 | boss_1 6→7；boss_2 锚点 292→313（原本压 stage_1 两格）、6→7；随机格 +5 |
| 07 | boss_1 6→7（巡逻格 109→89）；boss_2 锚点 231→210（212 是它自己的门）、6→7；随机格 +3 |

⚠️ **幂等**：花朵已是 7 格且零冲突时整章跳过，重跑等于没跑。
⚠️ 改完 `--check` 必须全过 —— 判据直接来自上面那套视图像素几何（不看数据自证）。


---

## 六边几何与笔刷（2026-10-20 统一）

几何口径现在**只有一份**：`formats/hex-grid.js`，与客户端 `core/hex/HexGridLayout.hexGridNeighborIds` 逐格对齐。
大地图编辑器、领地编辑器、python 发布校验全部走它（`territory-format.js` / `bigmap-format.js` 都只是转出）。

**修掉的坑**：领地编辑器原来有一套**自己的** offset 约定，与客户端 **400/400 格全部不一致**（`territory_format.py` 那份反而是对的）。
后果很难查：编辑器刷「7 格笔刷」实际选中另一组格子；编辑器校验说的「连通」和 python 发布校验说的不是一回事。
`tests/territory-map-format.test.ts` 现在用「20×20 + 40×40 逐格对拍客户端」钉着，别再长出第二套实现。

**渲染几何也一并对齐**：列距 36、行距 **42**（原来 `Y = √3R ≈ 41.57`，与客户端差 1%，20 行累计偏 8px）。
改完 4 张既有章节图**数据不用动**（格子是 row/col，不是像素），重建后仍全部合法。

**新增「按半径刷」**：右侧「按半径刷（环数）」填 N，落笔就按 `circleHexes(半径 N)` 铺一片 —— 与大地图同一个口径。
- 半径 1 = 7 格，2 = 19 格，3 = 37 格；
- **0 = 关闭**，退回原来四档笔刷（1 / 上下3 / 7 / 19）；
- 填了半径时**单点也会铺一片**（与大地图一致）；不填则保持原行为（单点 1 格、拖拽才刷）。

---

## 快捷键与鼠标（2026-10-20 补齐，与大地图对齐）

| 操作 | 作用 |
| --- | --- |
| `Ctrl+S` | 保存（校验不过会拦住） |
| `Ctrl+Z` | 撤销 |
| `Ctrl+Y` / `Ctrl+Shift+Z` | 重做 |
| `Esc` | **三级退出**：取消格式刷 → 清掉选中 → 回到「选择」工具 |
| `Delete` / `Backspace` | 删掉选中格上的站点；没站点就走擦除（候选格 / 装饰） |
| `1` ~ `9` | 按左侧工具顺序切换（前 9 个） |
| **右键** | 擦除，**可以拖着擦一片** |
| **中键拖动** | 平移画布 |
| 滚轮 | 以光标为中心缩放 |

⚠️ **右键语义与大地图不同，是有意的**：领地右键是「擦除刷」（拖着擦一整片，这是日常最高频的操作），
平移交给中键；大地图没有右键拖刷，所以那边把右键让给了「拖动平移」。
两边 1~9 / Esc / Ctrl 组合是一致的，切编辑器只需要记这一条差异。

---

## 缩放（2026-10-20 对齐大地图）

顶部有 **50% ~ 400% 滑块** + 百分比，滚轮也能缩，三者互相同步：

| 操作 | 锚点 | 说明 |
| --- | --- | --- |
| 拖滑块 | **视口中心** | 拖的时候画面不会往一边跑 |
| 滚轮 | **光标位置** | 光标底下的格子保持不动 |
| 适应窗口 | — | 回到 100% 并归位 |

两种锚点分开处理是刻意的：只按一个锚点做，拖滑块会「画面整体平移」，滚轮会「缩放点乱跳」。
`applyView()` 里统一回写滑块值，所以滚轮 / 适应窗口 / 代码设缩放都不会让滑块与画面脱节。

---

## 同一「战斗 id」的分组高亮（2026-10-20）

地图数据是**每格一条 site 记录**，同一个关卡用相同的 `configId` 串起来
（`chapter_01` 里 `configId=10010` 有 11 条、`10005` 有 7 条）。

所以点中这类格子的任意一格，编辑器会把**同 configId 的所有格子**一起框出来：

- 描边青色虚线（`.cell.site-group`，`stroke-width:2.6` + `dasharray:6 4`）；
- 右侧信息栏显示 `cellId 84 · boss_110 · 同战斗 id 共 11 格`；
- 空格子点上去没有分组，行为不变；
- 巡逻宝箱固定按 `site.id` 分组；普通站点 `configId` 为空时按唯一的 `site.id` 分组。

顺带修了一处：找站点原来只比对 `site.cellId`（锚点），**多格 footprint 的站点被点到非锚点格子时会当成空格**。
现在统一走 `siteAtCell()`（按 footprint 反查），渲染索引也把 footprint 里每一格都登记了。

---

## 批量生成章节图：`gen_territory_shapes.py`（2026-10-23）

`presets/territory/chapter_03 … chapter_07` 这五张图不是手画的，由脚本按「图形」生成：

```text
python tools/map-editor/gen_territory_shapes.py            # 生成全部 5 张（含预览 PNG）
python tools/map-editor/gen_territory_shapes.py --only 04  # 只重做十字章
python tools/map-editor/gen_territory_shapes.py --check    # 只校验已落盘的 5 份 JSON
```

| id | 章节 | 图形 |
| --- | --- | --- |
| `chapter_03` | 3 | 飞机章（尖机头 + 后掠主翼 + 窄尾翼） |
| `chapter_04` | 4 | 十字章 |
| `chapter_05` | 5 | 盾牌章（平顶 + 下尖） |
| `chapter_06` | 6 | 菱形章 |
| `chapter_07` | 7 | 心形章（两个圆瓣 + V 形凹口） |

五张图**逐项同配额**（需求要求"每种类型笔刷数量一致"）：

| 项 | 数量 |
| --- | --- |
| 涂色格 | 160（且**恒定 1 块连通**） |
| `fixedResource` | 51（含 9 道门） |
| `randomSites.candidateCells` | 52 |
| `asyncPvp` | 3 × 4 格 |
| `stage` / `boss` | 8 / 2，合计 44 格 |
| 出生点 | 1（不占 site） |

### ⚠️ `chapter_03` 已经**不是**这套配额了（2026-11-06）

用户：「使用章节地图编辑器，给 chapter03 增加 70 个固定格子，以及 70 个随机格子，
不能改变顺序逻辑，可以填充形状的空白处」。

`gen_territory_shapes.py` 的配额是**算满**的（160 = 44 + 12 + 51 + 52 + 1），那 160 格里
一格空位都没有，所以"形状的空白处"只能往剪影外面吃。现在 `chapter_03` 是：

| 项 | 数量 | 说明 |
| --- | --- | --- |
| 涂色格 | **300 / 400**（75%） | 按后掠翼剖面对齐，逐行左右对称（`min + max = 19`） |
| `fixedResource` | **121**（1~9 门 + 10~51 原有 + **52~121 新增**） | 新增补的时候照 `1014`，现已统一成 `1018`（见下节），15 银币 / 1 体力 |
| `randomSites.candidateCells` | **122** | 原 52 + 新增 70 |
| `buildingIds` | **104** | 原 44 + 新增 60（85% 比例，池子还是 `69008-69015`） |
| `stage` / `boss` / `asyncPvp` | 8 / 2 / 3（44 + 12 格） | **一格没动** |

形状不是"往外长"长出来的，而是**先给剖面再填空位**：每行左边缩进
`PROFILE_H = (8,7,6,5,4,3,2,1,0,0,0,0,0,0,0,0,2,3,4,5)`，区间 `[L, 19−L]`，
`Σ L = 50` ⇒ 正好 300 格。第 8~15 行必须满幅——左右翼尖是链上的 `asyncPvp` 站点，
要对称就得两边都够到边缘。（第一版用的是"从现有涂色区均匀外扩"，出来是个圆角矩形，
用户看图否掉了。）

新增是靠 `fill_chapter03_cells.py` 补的（剖面、前置口径都写在脚本头上）：

```bash
python tools/map-editor/fill_chapter03_cells.py --dry-run   # 打 ASCII 预览 + 剖面自检
python tools/map-editor/fill_chapter03_cells.py             # 改预设 + 发布 4 处
```

**随机格的归属**由 `symmetrize_chapter03.py` 单独定（`fill` 之后再跑它）：

```bash
python tools/map-editor/symmetrize_chapter03.py --dry-run
```

它只改「谁是宝箱 / 谁是随机格」，**形状一格不差**（有断言）。口径：绕中轴 `u=9.5`
镜像成对（`(r, 9−k) ↔ (r, 10+k)`，一对同类型）、中间两列 `k=0` 一律给宝箱、
每行按 `可选格数 × 122 / 212` 分名额再用分层抽样摊开 —— 现在中间两列随机格 **0 个**。
⚠️ 宝箱会跟着换位置（两者互补，动一堆必动另一堆），但站点数、`id` 顺序、`rewardId` 都不变。

🔴 **别对 `chapter_03` 跑 `gen_territory_shapes.py --only 03`** —— 它是从图形重新生成的，
会把 121 + 122 覆盖回 51 + 52，140 格的补丁全丢。其余四章仍是上面那套 51 + 52。

### 七章的奖励 id：按章递增（2026-11-06 起）

生成器写的是占位值（门 `1011`、宝箱 `1014`、池 `2001`），**重跑生成器会把这些打回去**。
现在七章的真实口径由 `retarget_chapter_rewards.py` 统一：

| | 规则 | ch01 | ch02 | ch03 | ch04 | ch05 | ch06 | ch07 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fixedResource.rewardId` | `1015 + 章序` | 1016 | 1017 | 1018 | 1019 | 1020 | 1021 | 1022 |
| `randomSites.rewardPoolId` | `2001 + 章序` | 2002 | 2003 | 2004 | 2005 | 2006 | 2007 | 2008 |

```bash
python tools/map-editor/retarget_chapter_rewards.py --dry-run   # 打前后分布 + 待补奖励行清单
python tools/map-editor/retarget_chapter_rewards.py             # 改预设 + 发布 4 处
```

它只动这两个字段（有「除奖励字段外完全没变」的硬断言），站点数 / `cellId` / `footprint` /
`candidateCells` / `buildingIds` 一格不动，可重复跑。

⚠️ 顺序：**`fill` / `symmetrize` / `gen` 之后必须再跑一次 `retarget`**，否则奖励 id 会退回占位值。
⚠️ 奖励表 `levelMapGrideReward` 目前只有 `1001~1016` 与 `2001` 有内容；`2002` 是空壳行
（`{"rewardId": 2002}`，没有 `rewardGroup`），`1017~1022` / `2003~2008` 整行不存在。
**这 13 行没补之前，七章的宝箱和随机格都是空奖励。**

关卡顺序照 `chapter_02` 的口径：`configId` `10011…10020` 按链序递增，第 5、10 个是 BOSS；
相邻两关地块之间恒隔 2 格，中间那格就是门（`fixedResource`，自己也挂在上一关下）。

脚本里写死了三处**踩过的坑**（改之前先读注释）：

1. 锚点必须自动取椭圆环（`choose_chain` 扫半径）—— 链间距对锚点极度敏感，
   手摆 50 个坐标改一次形状就得重摆一遍；
2. 链间距只能用"平移"收敛（`shape_chain`）—— 加减格子会让 44 这个总数漂，配额跟着错；
3. 异步据点必须等链和门都定好之后再种 —— 预占三个圈（≈36 格）在细长图形里会封死走道。

生成完是**本地文件**，还没发布到 `assets/` 与策划表；要上线在编辑器里打开对应章节点发布
（或跑 `copy_territory_maps.py --id chapter_03`）。
