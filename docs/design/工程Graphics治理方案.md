# 工程 Graphics 治理方案

> 状态：**Phase 0 + Phase 1 + Phase 2（全两批）+ Phase 3 全部落地收官并验证通过**（2026-12-18）。当前最终实测：独立 Prefab/Scene `cc.Graphics` **52 → 17**（其中生产 Prefab **44 → 9**，降幅 **79.5%**；调试场景 `TestKapai.scene` 保留 8 处）、TS 使用文件 **32 → 17**（降幅 **46.9%**，剩余全部为合法动态矢量/兜底或调试台，`phase2-pending` **清零**）、头像 `cc.Mask` 附生 `Graphics` **19 → 0**（`GRAPHICS_ELLIPSE` **3 → 0**）、双 `UIRenderer` 冲突 / 孤儿 `cc.Graphics` / 绘制路径 `new Color` 全部 **0**。下文第 1、4 节保留治理前基线供追溯，完成进展见第 6 节。

---

## 1. 结论与现状基线

1. **全工程 Prefab / Scene 共 152 处 `cc.Graphics`**：
   - **100 处**为 `cc.Mask` 附生组件（`GRAPHICS_RECT` 95 处、`GRAPHICS_ELLIPSE` 3 处、`GRAPHICS_STENCIL` 2 处）；另有 `RankMatch.prefab` 中 11 个 `AvatarMask` 未序列化 `cc.Graphics` 但运行期由 `cc.Mask` 自动挂载。
   - **52 处**为独立 `cc.Graphics`：**44 处**分布在 16 个生产 Prefab、**8 处**在调试场景 `assets/TestKapai.scene`。
2. **全工程 TypeScript 共 32 个 `.ts` 文件实际使用 `Graphics`**（另 3 个仅注释提及：`ChestDropFlight.ts`、`MainPage.ts`、`QuickFindIdleTimeline.ts`），其中 **11 个文件**在运行时动态 `addComponent(Graphics)`（静态扫描 Prefab 不可见）。
3. **四类核心病灶**：
   - **缺陷与僵尸组件（P0）**：`RoleGemInfoPopup.prefab` 5 个 `AddIcon` 节点存在 `cc.Graphics` + `cc.Sprite` 双 `UIRenderer` 冲突；`LoadingPopup.prefab/Panel` 与 `LineupPowerToast.prefab/Ribbon/Edge` 残留 2 处无脚本引用的僵尸 `cc.Graphics`；`ChestDropFlightView.ts`、`BigMapWorldView.ts`、`GuideDialogView.ts` 存在绘制热路径/分支裸 `new Color(...)` 分配。
   - **合批打断与 N 倍 DrawCall 放大（P1）**：`Graphics` 走 `builtin-graphics` 独立管线，既不与 `Sprite`/`Label` 合批，也不能与相邻 `Graphics` 合批。战斗血条 `ZCHealthBarDamageTrail` 为每个掉血单位动态建 `Graphics` 画纯色矩形；基地 `BigMapBasePlot` 每地块带 3 个 `Graphics`（3N）；主城同屏叠加可达 24+ 个 `Graphics`；`RankMatch.prefab` 16 个等尺寸 `AvatarMask` 与 `BigMapCityPopup.prefab` 3 个圆形 `RankAvatarMask` 仍用 `cc.Mask` 触发 Stencil + `Graphics` 断批。
   - **每帧 CPU 几何重建（P1/P2）**：多个进度条、光环、点击反馈与常驻待机动效每帧执行 `clear() + roundRect/circle/arc + fill/stroke`，持续触发路径细分、耳切三角化与顶点缓冲重传。
   - **缺乏防回流门禁（P0）**：工程已有 `constant-guard`、`ast-guard`、`asset-reuse-guard`，唯独缺少 `Graphics` 门禁，导致新页面与动效继续随手引入 `Graphics`。

---

## 2. 治理原则与四级决策矩阵

不搞「一刀切禁绝」，按**能否合批、重绘频率、几何自由度**划分四档：

| 档位 | 特征 | 治理策略 |
| --- | --- | --- |
| **A. 立即清理** | 双 `UIRenderer` 冲突、僵尸组件、热路径 `new Color` | 直接移除或复用 scratch / 冻结色，零业务语义变更 |
| **B. 必须转 `Sprite` / 既有 Shader** | 矩形、圆角底/药丸条、删除线、圆环/柔光圆、虚线圆、头像裁切 | 统一走 `resources/image/common` 白图原语（入 `auto-atlas.pac` 合批 + `Sprite.color` 染色）或既有 `CircleAvatar` |
| **C. 合层降频或转 `Sprite` 动效** | N 实例每格挂件、常驻 60fps 待机流光/粒子、可贴图化的演出层 | 同类分散 `Graphics` 合并为单层共享渲染或 `Sprite` 对象池；静态形状改 `Sprite` + 仅动 `Transform`/`UIOpacity` |
| **D. 白名单合法保留** | 任意拓扑折线/领地边界、单层共享动态轨迹/变宽拖尾、反向 Stencil 云雾、调试场景 | 保留并登记白名单，须满足：**单层共享、事件驱动或空帧 `enabled = false`、热路径零 `new Color`** |

---

## 3. 公共白图原语基座（`assets/resources/image/common/`）

全部纯白 RGBA 贴图，打入现有 `assets/resources/image/common/auto-atlas.pac`，所有 UI `Sprite` 共享同一图集合批，运行时通过 `*Theme.ts` 冻结色染色：

| 资源 | 规格 | Sprite 类型 | 替代场景 |
| --- | --- | --- | --- |
| `white.png`（已有） | 4×4 | `SIMPLE` | 纯色矩形、删除线、血条伤害拖尾、暗底条、扫描带 |
| `prim_round_rect.png`（新增） | 32×32（九宫 `border=12`） | `SLICED` | 圆角底板、药丸进度条（`Toast`、`HeroFragmentBadge`、`TerritoryChestSettleBarView`、`BigMapSkin`） |
| `prim_soft_glow.png`（新增） | 64×64 径向柔光 | `SIMPLE` | 光晕、星屑、地块柔光、点击扩散光斑 |
| `prim_ring.png`（新增） | 64×64 抗锯齿圆环 | `SIMPLE` | 神器光环/爆发环、点击涟漪环、解锁冲击环、引导手势圈 |
| `prim_dashed_ring.png`（新增） | 64×64 虚线圆环 | `SIMPLE` | 角色装备/宝石空槽虚线环（彻底下线 `RoleDashedCircle.ts`） |

> 注：方形边框（如 `GameRunAway/SeatRing`）使用公共 `cu_frame_white_zhijiao.png`（已有 9-slice 白框）或 `prim_round_rect`；圆形头像统一复用既有 [CircleAvatar.ts](../../assets/script/engine/CircleAvatar.ts) + `shaders/circle-avatar.effect`。

---

## 4. 全量台账

### 4.1 TypeScript 全量台账（32 个实际使用文件）

| # | 文件 | 归属方式 | 形状/用途 | 重绘频率 | 档位 | 目标阶段 | 治理动作 |
| ---: | --- | --- | --- | --- | :---: | :---: | --- |
| 1 | `assets/script/app/zcds/view/ZCHealthBarDamageTrail.ts` | 动态 `addComponent`（每单位/建筑 1 个） | `rect` 掉血白条 | 掉血期每帧 | B | **Phase 1** | 改 `Sprite(white.png)` + `UITransform` 调宽，消除团战断批 |
| 2 | `assets/script/app/zcds/view/ZCGameHUDView.ts` | `@property`（`Glow` / `GlowBurst`） | `circle` 神器圆环 | 触发/变更重绘 | B | **Phase 1** | 改 `Sprite(prim_ring.png)` + `scale`/`UIOpacity` |
| 3 | `assets/script/app/main/HeroFragmentBadge.ts` | `getComponent`（`BadgeBarBg` / `BadgeBarFill`） | `roundRect` + `rect` 扫光 | 播放期每帧 | B | **Phase 1** | `barBg`/`barFill` 改 `Sprite(prim_round_rect, SLICED)`，刷光改子 `Sprite(white.png)` |
| 4 | `assets/script/app/territory/view/TerritoryChestSettleBarView.ts` | `@property`（`Fill`） | `roundRect` 药丸进度条 | 结算期每帧 | B | **Phase 1** | 改 `Sprite(prim_round_rect, SLICED)` 调宽 + `color` |
| 5 | `assets/script/app/common/Toast.ts` | `@property`（`Bar`） | `roundRect` 黑底条 | 初始化绘制 | B | **Phase 1** | 改 `Sprite(prim_round_rect, SLICED)` + `barColor` |
| 6 | `assets/script/app/league/LeagueDiscountPage.ts` | `@property`（`Strike`） | `rect` 删除线 | 初始化绘制 | B | **Phase 1** | 改 `Sprite(white.png)` + `bargainStrike` 染色 |
| 7 | `assets/script/app/zcds/ui/GameRunAway.ts` | `getComponent`（`SeatRing`） | `rect` 白色选中框 | 初始化绘制 | B | **Phase 1** | 改 `Sprite(cu_frame_white_zhijiao.png, SLICED)` |
| 8 | `assets/script/app/role/RoleDashedCircle.ts` | `getComponent`/`addComponent`（10 处） | `arc` 18 段虚线圆 | `onLoad`/`onEnable` | B | **Phase 1** | 改 `Sprite(prim_dashed_ring.png)`，删除 `RoleDashedCircle.ts` |
| 9 | `assets/script/app/bigmap/view/BigMapBasePlot.ts` | `@property` ×3（每地块实例） | 宿主引用（选框/光晕/进度） | 见下 | C | Phase 2 | `glow`/`progress` 改 `Sprite`，`selection` 合并至单层 |
| 10 | `assets/script/app/bigmap/view/BigMapBaseView.ts` | 驱动全部 `BigMapBasePlot` | `ellipse` / `rect` / 六边形边 | 状态变更/倒计时 | C | Phase 2 | 光晕/进度改 `Sprite`，六边形选框合为基地单层 `Graphics` |
| 11 | `assets/script/app/bigmap/view/BigMapPageLayout.ts` | `@property`（`PlaceConfirm`） | `circle` + 折线勾 | 状态切换 | B | Phase 2 | 改圆底 `Sprite` + `cu_tag_gou.png` |
| 12 | `assets/script/app/bigmap/view/BigMapPlotCard.ts` | `@property`（`PlotCard`） | 调用 `BigMapSkin` 画圆角框 | 显示时 | B | Phase 2 | 改 `Sprite(prim_round_rect, SLICED)` |
| 13 | `assets/script/app/bigmap/view/BigMapSkin.ts` | 工具函数 | 双层 `roundRect` + 描边 | 调用时 | B | Phase 2 | 改为写 `Sprite` 样式或下线矢量绘制 |
| 14 | `assets/script/app/main/ChestEntryFx.ts` | 动态 `addComponent` ×3 + `Mask` | `circle` 光晕/星点 + `rect` 扫光 | 主城常驻每帧 | C | Phase 2 | 光晕/星点/扫光全改 `Sprite` + `Transform`/`UIOpacity`，去动态 `Mask` |
| 15 | `assets/script/app/maintask/MainTaskClaimFx.ts` | 动态 `addComponent` ×4 + `Mask` | `roundRect`/`rect`/`circle`/巡边 | 主城常驻每帧 | C | Phase 2 | 边光/扫光/星点改 `Sprite`，去动态 `Mask`，仅评估保留单层巡边或 Shader |
| 16 | `assets/script/app/territory/view/TerritoryTapFeedback.ts` | `@property` 4×2 槽 | `circle` 光晕 + 涟漪环 | 点击期每帧 | B | Phase 2 | 4 槽全改 `Sprite(prim_soft_glow)` + `Sprite(prim_ring)` 调 `scale`/`opacity` |
| 17 | `assets/script/app/territory/view/TerritoryChestView.ts` | `@property` ×6 层 | 暗角/光柱/彩虹/星光/射线/光晕 | 开箱期每帧 | C | Phase 2 | 暗角/光晕/星光改 `Sprite` 池，光束/射线评估改贴图或合并单层 |
| 18 | `assets/script/app/card/CardDetailHexSlot.ts` | 动态 `addComponent` ×8（7 碎片+1 环） | 多边形碎片 + 冲击圆环 | 解锁演出每帧 | C | Phase 2 | 冲击环改 `Sprite(prim_ring)`，7 碎片合并或转贴图 |
| 19 | `assets/script/app/guide/ui/GuideDialogView.ts` | `@property` + 动态 `addComponent` | 暗底/手势圈/手指点/六边形与矩形框 | 引导期 | B/C | **Phase 0(色)** + Phase 2 | Phase 0 清 `new Color`；Phase 2 暗底/手势/矩形框改 `Sprite`，仅异形六边形留单层 |
| 20 | `assets/script/app/zcds/view/ZCOutlineLayer.ts` | 单层共享（`ZCGameBoard/OutlineLayer`） | 全棋盘六边形边线（已合批分组） | 地形/选格脏时 | D | Phase 3 保留 | 白名单保留（标杆实现） |
| 21 | `assets/script/app/bigmap/view/BigMapWorldView.ts` | `@property` ×2（`terrainLayer`/`markerLayer`） | 领地多边形与边界线 | 数据刷新时 | D | **Phase 0(色)** + Phase 3 | Phase 0 清 `new Color`；白名单保留 |
| 22 | `assets/script/app/zcds/view/ZCGameRenderWorld.ts` | `OutlineLayer` + 4 个瞬态单层 | 汇总管理棋盘交互层 | 交互瞬态 | D | Phase 3 保留 | 白名单保留，维持空闲 `enabled = false` |
| 23 | `assets/script/app/zcds/view/ZCHexView.ts` | 辅助函数 `strokeHintOutline` | 单格呼吸提示线 | 提示期 | D | Phase 3 保留 | 白名单保留（由 `RenderWorld` 单层承载） |
| 24 | `assets/script/app/zcds/view/ZCHexClickFx.ts` | 辅助函数 `drawHexClickFx` | 点击反馈波纹 | 点击瞬态 | D | Phase 3 保留 | 白名单保留（由 `RenderWorld` 单层承载） |
| 25 | `assets/script/app/zcds/view/ZCArtifactChargeFlyFx.ts` | 已改 Sprite（`cu_star_01` + `artifact_fly_ring.png`） | 神器充能飞点 | 瞬态飞行 | 已治理 | 已完成 | 不再使用 `Graphics`，由 `RenderWorld` 管理 Sprite 节点生命周期 |
| 26 | `assets/script/app/zcds/view/ZCSlowFootprintFx.ts` | 动态 `addComponent` ×1（全图共享） | 减速脚印圆点 | 有减速单位时 | D | Phase 3 保留 | 白名单保留，无脚印时关 `enabled` |
| 27 | `assets/script/app/main/ChestDropFlightView.ts` | 动态 `addComponent` ×1 | 多段变宽梯形拖尾 | 飞行瞬态 | D | **Phase 0(色)** + Phase 3 | Phase 0 清 `new Color`；白名单保留 |
| 28 | `assets/script/app/territory/view/TerritoryConditionFlightView.ts` | 动态 `addComponent` ×1 | 多段变宽梯形拖尾 | 飞行瞬态 | D | Phase 3 保留 | 白名单保留 |
| 29 | `assets/script/app/zcds/view/ZCCombatEffectView.ts` | `@property`（`ZCGameEffect` 兜底） | 缺图时的线条/圈兜底 | 仅缺图兜底 | D | Phase 3 保留 | 白名单保留，非兜底态关闭 `enabled` |
| 30 | `assets/script/app/zcds/view/ZCEffectPool.ts` | 动态 `addComponent`（受击十字兜底） | 缺图时十字线 | 仅缺图首次 | D | Phase 3 保留 | 白名单保留 |
| 31 | `assets/script/app/zcds/ui/TestKapaiView.ts` | `@property` ×4（调试台） | 调试场景引用 | 调试 | D | 调试豁免 | `debug-only` 白名单 |
| 32 | `assets/script/app/zcds/ui/ZCTestKapaiStage.ts` | 驱动调试台 4 层 | 格子/射程/AOE/目标圈 | 调试 | D | 调试豁免 | `debug-only` 白名单 |

> 注：另 3 个仅在注释中提及 `Graphics` 的文件不计入运行依赖：`ChestDropFlight.ts`、`MainPage.ts`、`QuickFindIdleTimeline.ts`。

---

### 4.2 Prefab 独立 `cc.Graphics` 全量台账（44 处生产节点 + 8 处调试场景）

| # | Prefab / Scene | 节点路径 | 同节点其他组件 | 档位 / 阶段 | 处理方式 |
| ---: | --- | --- | --- | :---: | --- |
| 1 | `assets/bundles/main-pages/ui/Role/RoleGemInfoPopup.prefab` | `.../SocketTile0/AddIcon` | `RoleDashedCircle`, **`cc.Sprite`** | A / **Phase 0** | 删冲突 `cc.Graphics` 与 `RoleDashedCircle` |
| 2 | 同上 | `.../SocketTile1/AddIcon` | 同上 | A / **Phase 0** | 同上 |
| 3 | 同上 | `.../SocketTile2/AddIcon` | 同上 | A / **Phase 0** | 同上 |
| 4 | 同上 | `.../SocketTile3/AddIcon` | 同上 | A / **Phase 0** | 同上 |
| 5 | 同上 | `.../SocketTile4/AddIcon` | 同上 | A / **Phase 0** | 同上 |
| 6 | `assets/resources/ui/common/LoadingPopup.prefab` | `LoadingPopup/Panel` | 无 | A / **Phase 0** | 删僵尸 `cc.Graphics` |
| 7 | `assets/resources/ui/common/LineupPowerToast.prefab` | `LineupPowerToast/Ribbon/Edge` | `cc.UIOpacity` | A / **Phase 0** | 删僵尸 `cc.Graphics`（保留停用节点顺序） |
| 8 | `assets/bundles/battle/ui/GameRunAway.prefab` | `GameRunAway/Panel/EnemySeats/SeatRing` | 无 | B / **Phase 1** | 替换为 `cc.Sprite(cu_frame_white_zhijiao, SLICED)` |
| 9 | `assets/bundles/battle/ui/ZCGameHUD.prefab` | `.../ArtifactButton/Glow` | `cc.UIOpacity` | B / **Phase 1** | 替换为 `cc.Sprite(prim_ring)` |
| 10 | 同上 | `.../ArtifactButton/GlowBurst` | `cc.UIOpacity` | B / **Phase 1** | 替换为 `cc.Sprite(prim_ring)` |
| 11 | `assets/bundles/main-pages/ui/League/LeagueDiscount.prefab` | `LeagueDiscount/Strike` | 无 | B / **Phase 1** | 替换为 `cc.Sprite(white)` |
| 12 | `assets/bundles/main-pages/ui/Role/RoleEquipInfoPopup.prefab` | `.../GemItem_0/SlotFrame/EmptyRing` | `RoleDashedCircle` | B / **Phase 1** | 替换为 `cc.Sprite(prim_dashed_ring)`，删 `RoleDashedCircle` |
| 13 | 同上 | `.../GemItem_1/SlotFrame/EmptyRing` | 同上 | B / **Phase 1** | 同上 |
| 14 | 同上 | `.../GemItem_2/SlotFrame/EmptyRing` | 同上 | B / **Phase 1** | 同上 |
| 15 | 同上 | `.../GemItem_3/SlotFrame/EmptyRing` | 同上 | B / **Phase 1** | 同上 |
| 16 | 同上 | `.../GemItem_4/SlotFrame/EmptyRing` | 同上 | B / **Phase 1** | 同上 |
| 17 | `assets/resources/ui/common/Toast.prefab` | `Toast/Bar` | 无 | B / **Phase 1** | 替换为 `cc.Sprite(prim_round_rect, SLICED)` |
| 18 | `assets/resources/ui/main/HeroFragmentBadge.prefab` | `HeroFragmentBadge/BadgeBarBg` | 无 | B / **Phase 1** | 替换为 `cc.Sprite(prim_round_rect, SLICED)` |
| 19 | 同上 | `HeroFragmentBadge/BadgeBarFill` | 无 | B / **Phase 1** | 替换为 `cc.Sprite(prim_round_rect, SLICED)` + `BadgeBarShine` 子节点 |
| 20 | `assets/resources/ui/main/MainTerritoryMap.prefab` | `.../TerritoryChestSettleBar/Fill` | 无 | B / **Phase 1** | 替换为 `cc.Sprite(prim_round_rect, SLICED)` |
| 21 | `assets/bundles/bigmap/ui/BigMapPage.prefab` | `.../PlotTemplate/Selection` | 无 | C / Phase 2 | 合并至基地单层共享选框 |
| 22 | 同上 | `.../PlotTemplate/Glow` | 无 | B / Phase 2 | 替换为 `cc.Sprite(prim_soft_glow)` |
| 23 | 同上 | `.../PlotTemplate/ProgressRing` | 无 | B / Phase 2 | 替换为双 `cc.Sprite(white)` 进度条 |
| 24 | 同上 | `BigMapPage/PlotCard` | `Widget`, `BigMapPlotCard`, `BlockInputEvents` | B / Phase 2 | 替换为 `cc.Sprite(prim_round_rect, SLICED)` |
| 25 | 同上 | `BigMapPage/PlaceConfirm` | `cc.Button` | B / Phase 2 | 替换为 `cc.Sprite` 圆底 + 勾选图 |
| 26 | `assets/resources/ui/main/MainTerritoryMap.prefab` | `.../TerritoryChest/Backdrop` | 无 | C / Phase 2 | 替换为 `cc.Sprite` 暗角 |
| 27 | 同上 | `.../TerritoryChest/Stage/Beam` | 无 | C / Phase 2 | Phase 2 评估转贴图/合层 |
| 28 | 同上 | `.../TerritoryChest/Stage/Rainbow` | 无 | C / Phase 2 | Phase 2 评估转贴图/合层 |
| 29 | 同上 | `.../TerritoryChest/Stage/Stars` | 无 | C / Phase 2 | 替换为 `cc.Sprite` 池 |
| 30 | 同上 | `.../TerritoryChest/Stage/Rays` | 无 | C / Phase 2 | Phase 2 评估转贴图/合层 |
| 31 | 同上 | `.../TerritoryChest/Stage/Glow` | 无 | B / Phase 2 | 替换为 `cc.Sprite(prim_soft_glow)` |
| 32–39 | 同上 | `.../TerritoryTapFeedback/TapFx_{0..3}/{Glow,Ring}`（8 处） | 无 | B / Phase 2 | 替换为 `cc.Sprite(prim_soft_glow)` / `cc.Sprite(prim_ring)` |
| 40 | `assets/bundles/main-pages/ui/Guide/GuideDialog.prefab` | `GuideDialog/FocusRing` | 无 | D / Phase 2-3 | 仅异形六边形聚焦保留，其余引导元素迁 `Sprite` |
| 41 | `assets/bundles/battle/ui/ZCGameBoard.prefab` | `ZCGameBoard/OutlineLayer` | 无 | D / 保留 | 棋盘单层共享边框（白名单） |
| 42 | `assets/bundles/battle/ui/ZCGameEffect.prefab` | `ZCGameEffect` | `ZCCombatEffectView` | D / 保留 | 缺图兜底专用（白名单） |
| 43 | `assets/bundles/bigmap/ui/BigMapWorldView.prefab` | `.../MapContent/TerrainFallback` | 无 | D / 保留 | 大地图地形回退层（白名单） |
| 44 | 同上 | `.../MapContent/Ownership` | 无 | D / 保留 | 大地图领地边界层（白名单） |
| 45–52 | `assets/TestKapai.scene` | `Header` / `Switcher` / `Grid` / `RangeRing` / `AoeRing` / `TargetRing` / `SkillArea` / `Stats`（8 处） | 无 | D / 豁免 | 纯开发调试场景（`debug-only`） |

---

### 4.3 头像 `cc.Mask` 附生 `cc.Graphics` 治理台账（19 处）

| Prefab | 节点 | 当前 Mask 类型 | 问题 | 阶段与改造 |
| --- | --- | --- | --- | --- |
| `assets/bundles/main-pages/ui/adventure/RankMatch.prefab` | 16 个 `AvatarMask` | `GRAPHICS_RECT`（type=0） | 子节点 `AvatarPic` 为同尺寸 `CUSTOM` 方形 `Sprite`（84/52/58），Mask 裁切 0 像素却产生 16 次 Stencil + `Graphics` 断批 | **Phase 1**：移除 16 处冗余 `cc.Mask` 与 `cc.Graphics`（保留 `AvatarMask` 容器节点） |
| `assets/bundles/bigmap/ui/BigMapCityPopup.prefab` | 3 个 `RankAvatarMask` | `GRAPHICS_ELLIPSE`（type=1） | 圆形头像使用 Stencil + 椭圆 `Graphics` | **Phase 1**：移除 `cc.Mask` + `cc.Graphics`，在子头像节点挂既有 `CircleAvatar` |

---

## 5. 自动化防回流门禁（`tools/verify/graphics-guard.mjs`）

接入 [run-guards.mjs](../../tools/verify/run-guards.mjs) 与 `npm run verify:guards`，配置文件 `tools/verify/graphics-allowlist.json`（只降不升）：

| 规则 | 级别 | 判定标准 |
| --- | :---: | --- |
| **G1** | error | `.prefab` / `.scene` 同一节点禁止同时挂载 `cc.Graphics` 与其他 `UIRenderer`（`cc.Sprite` / `cc.Label` / `cc.RichText` / `sp.Skeleton`） |
| **G2** | error | 禁止新增不在 `graphics-allowlist.json` 登记的独立 `cc.Graphics`（覆盖 `.prefab` / `.scene` 节点与 `.ts` 源码 `Graphics` 引用/动态挂载） |
| **G3** | error | 使用 `Graphics` 的 TS 文件内，禁止在非初始化颜色定义处出现裸 `new Color(`（以白名单/清零校验） |
| **G4** | error | 禁止 `.prefab` / `.scene` 新增 `GRAPHICS_ELLIPSE`（`_type === 1`）类型 `cc.Mask`（圆形头像必须走 `CircleAvatar`） |
| **G5** | warn | 白名单中已迁完但未删条目的过期项给出提示，提醒收紧水位线 |

---

## 6. 执行状态（持续更新）

- **2026-12-18 Phase 0 完成**：
  - 清除 `RoleGemInfoPopup.prefab` 5 处孤儿 `cc.Graphics` + `RoleDashedCircle`；清除 `LoadingPopup.prefab/Panel` 与 `LineupPowerToast.prefab/Ribbon/Edge` 2 处僵尸 `cc.Graphics`；清除 `ChestDropFlightView.ts`、`BigMapWorldView.ts`、`GuideDialogView.ts` 绘制路径裸 `new Color`（收口至 `CommonTheme.ts` / `BigMapTheme.ts` / `GuideTheme.ts`）。
  - 落地 `tools/verify/graphics-guard.mjs` + `tools/verify/graphics-guard.d.mts` + `tools/verify/graphics-allowlist.json` + `tests/graphics-guard.test.ts`，接入 `run-guards.mjs`、`package.json`（`verify:graphics`、`verify:guards`）与 `tests/verify-gate.test.ts`。
- **2026-12-18 Phase 1 完成**：
  - 在 `assets/resources/image/common/` 新增 5 张公共纯白原语图（`prim_round_rect.png`、`prim_soft_glow.png`、`prim_ring.png`、`prim_dashed_ring.png`、`prim_rect_border.png`，合计 ~3.7 KB，均入 `auto-atlas.pac` 并配置九宫格/无裁切）。
  - 完成 8 个 TS 模块与 9 个 Prefab 迁移：`ZCHealthBarDamageTrail.ts`（显式 `frame.packable = false` + `texture.uploadData` 防 WebGL 动态合图 `texSubImage2D` 报错）、`ZCGameHUDView.ts` / `ZCGameHUD.prefab`、`Toast.ts` / `Toast.prefab`、`LeagueDiscountPage.ts` / `LeagueDiscount.prefab`、`GameRunAway.ts` / `GameRunAway.prefab`、`HeroFragmentBadge.ts` / `HeroFragmentBadge.prefab`、`TerritoryChestSettleBarView.ts` / `MainTerritoryMap.prefab`、删除 `RoleDashedCircle.ts` 并迁完 `RoleEquipInfoPopup.prefab`（5 处 `EmptyRing`）、移除 `RankMatch.prefab` 16 处零裁切 `AvatarMask`、将 `BigMapCityPopup.prefab` 3 处 `GRAPHICS_ELLIPSE` 迁至 `CircleAvatar`。
  - 验证结果：Cocos MCP `run_script_diagnostics` 0 errors；12 个改动 Prefab 全部通过 `validate_prefab_references`（0 missing）；18 套单测与守卫合计 **303/303 通过**；`graphics-guard` / `ast-guard` / `function-body-layout` / `tools-hygiene` / `strict-types` 全绿。
  - **2026-12-18 Phase 2 第一批 + Phase 3 空闲休眠完成**：
    - 沉淀 `assets/script/app/common/CommonPrimitiveFrames.ts`（统一共享 `packable = false` + `uploadData` 的纯白与径向柔光 `SpriteFrame`，`ZCHealthBarDamageTrail` 同步收口复用）。
    - 迁移 `TerritoryTapFeedback.ts` + `MainTerritoryMap.prefab`（8 处 `TapFx_{0..3}/{Glow,Ring}` 全部改 `prim_soft_glow` / `prim_ring` Sprite，同步消费 `prim_soft_glow.png`）。
    - 迁移主城常驻 `ChestEntryFx.ts`（3 个 `Graphics` → **0 个**，光环/三层扫光/6 颗星点全改池化 Sprite + `UIOpacity`，新增 `ChestEntryTheme.ts` 保持 Node 单测可导入且零裸 `new Color`）。
    - 迁移主城常驻 `MainTaskClaimFx.ts`（4 个 `Graphics` → 2 个，`TaskFxSweep` 与逐帧 `TaskFxSparks` 迁至池化 Sprite，仅留单次圆角描边与绕边彗尾）。
    - Phase 3 轻量化收口：`ZCCombatEffectView.ts` 与 `ZCSlowFootprintFx.ts` 在无兜底/无脚印时关闭 `graphics.enabled = false`。
    - 验证结果：Cocos MCP `validate_prefab_references`（`MainTerritoryMap.prefab` 17/17，0 missing）、`run_script_diagnostics` 0 errors；110/110 相关测试全绿；`graphics-guard`（独立 24 / TS 21 / 0 违规）/ `ast-guard` / `function-body-layout` 全绿。
- **2026-12-18 Phase 2 第二批收官（全量治理完成）**：
  - 扩展 `assets/script/app/common/CommonPrimitiveFrames.ts`（新增共享抗锯齿圆环 `getSharedRingFrame()` 与实心圆点 `getSharedCircleFrame()`，统一 `packable = false` + `uploadData`）。
  - 迁移大地图基地（`BigMapPage.prefab` 5 处独立 `cc.Graphics` → **0 处**；4 个 TS 文件 `BigMapSkin.ts` / `BigMapPlotCard.ts` / `BigMapPageLayout.ts` / `BigMapBasePlot.ts` 彻底去除 `Graphics`）：
    - `PlotCard` 改九宫格 `Sprite(prim_round_rect)`；`PlaceConfirm` 改九宫格 `Sprite(prim_round_rect)` + 子节点 `CheckIcon(cu_tag_gou)`；
    - `PlotTemplate/Glow` 改 `Sprite(prim_soft_glow)`，`PlotTemplate/ProgressRing` 改底槽 + `Fill` 子节点 `Sprite(white)`；
    - `BigMapBaseView.ts` 取消每地块 `Selection` 挂件（3N → 1），改为 `Content` 下单层共享 `SelectionLayer` `Graphics`（无选区/非编辑态 `enabled = false`）。
  - 迁移领地开箱演出（`TerritoryChestView.ts` + `MainTerritoryMap.prefab`）：`Backdrop` 暗角改 `Sprite(white)`、`Glow` 改 `Sprite(prim_soft_glow)`；其余 4 个瞬态矢量层（`Beam`/`Rainbow`/`Stars`/`Rays`）默认 `_enabled = false`，空闲/停止时清画并禁用 `Graphics`。
  - 迁移卡牌技能解锁冲击环（`CardDetailHexSlot.ts`）：每帧重画圆环 `shockGraphics` 改为共享环图 `Sprite(getSharedRingFrame())` + `scale`/`color` 衰减（保留 7 片只画一次的环形锁碎片）。
  - 迁移新手引导双指缩放提示（`GuideDialogView.ts`）：`PinchBackdrop` / `PinchLeft` / `PinchRight` 圆环与手指圆点全部改用 `CommonPrimitiveFrames` 共享 `Sprite`（仅保留异形六边形/多孔 `FocusRing`）。
  - 收紧 `tools/verify/graphics-allowlist.json`：移除全部 7 处已迁 Prefab 节点与 4 个 TS 文件，`phase2-pending` 项清零（剩余 9 处生产 Prefab 节点 + 8 处 `TestKapai.scene` + 17 个 TS 均为 `legitimate` / `debug-only`）。
  - 验证结果：Cocos MCP `validate_prefab_references`（`BigMapPage.prefab` 66/66、`MainTerritoryMap.prefab` 19/19，均 0 missing）、Creator 3.8.8 `run_script_diagnostics` 0 errors；12 套核心单测与守卫 **130/130 通过**（`territory-chest-animation.test.ts` 中 `TerritoryChestSettleBarView` 动态尺寸用例同步更新并通过；仅 1 条既有未改动的 `chestOpacity.opacity = alpha` 基线正则红）；`graphics-guard`（独立 17 / TS 17 / 0 违规）/ `ast-guard` / `function-body-layout` / `strict-check` 全绿。
