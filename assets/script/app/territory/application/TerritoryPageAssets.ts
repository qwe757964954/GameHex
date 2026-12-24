import { EffectAsset, JsonAsset, Prefab, SpriteFrame, type Material, type sp } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import { RefUtil } from '../../../framework/ref/RefUtil';
import { MAP_MARKER_BUBBLE_FRAME_PASSED_PATH, MAP_MARKER_BUBBLE_FRAME_PENDING_PATH } from '../../common/MapMarkerBadge';
import { TERRITORY_CHEST_BUBBLE_FRAME_PATH } from '../model/TerritoryChestBubble';
import { TERRITORY_CONDITION_BUBBLE_CHECK_PATH } from '../model/TerritoryConditionBubble';
import {
    TERRITORY_MONSTER_BOX_AURA,
    type TerritoryMonsterBoxAuraKey,
} from '../model/TerritoryMonsterBoxAura';
import { TERRITORY_DECORATION_BUBBLE_FRAME_PATH, TERRITORY_PVP_BUBBLE_AVATAR_FRAME_PATH, TERRITORY_PVP_BUBBLE_LEVEL_FRAME_PATH, TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH, TERRITORY_PVP_CLEAR_BUBBLE_ICON_PATH } from '../model/TerritoryLevelBubble';
import {
    TERRITORY_MONSTER_BOX_ART_SCALE,
    TERRITORY_MONSTER_BOX_MAX_LV,
    TERRITORY_MONSTER_BOX_MIN_LV,
    territoryMonsterBoxArtPath,
} from '../model/TerritoryMonsterBoxSpec';
import { territorySeriesBuildingPrefabPath } from '../model/TerritorySeriesBuilding';
import { territoryBuildingBeforeArt } from '../model/TerritoryBuildingVariant';
import { TERRITORY_START_BUILD_ID, TERRITORY_START_FALLBACK_ART } from '../model/TerritoryStartBuilding';
import {
    BUILDING_ART_ROOT,
    COMMON_ART_ROOT,
    RESOURCE_ICON_ART_ROOT,
    spriteFramePath,
    spriteFramePathOf,
    TERRITORY_ART_ROOT,
    TERRITORY_BUILDING_ART_ROOT,
    TERRITORY_MOWER_SMOKE_ART_ROOT,
    TERRITORY_SEA_ART_ROOT,
} from '../../ArtPaths';
import { TERRITORY_MOWER_SMOKE_FRAME_COUNT } from '../model/TerritoryMowerIdle';
import { TERRITORY_CHARACTER_EMOTE_PATHS } from '../model/TerritoryCharacterEmote';
import { TERRITORY_BATTLE_WALL_PARTS, TERRITORY_BATTLE_WALL_SKIN } from '../model/TerritoryBattleWall';
import {
    TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT,
    TERRITORY_STAGE_REWARD_ICON_NAMES,
    TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON,
    territoryStageRewardAuraArtPath,
    territoryStageRewardIconArtPath,
    type TerritoryStageRewardColor,
} from '../model/TerritoryStageReward';
import type { ITerritoryStageRewardArt } from '../view/TerritoryStageRewardView';

/**
 * 领地页要用到的美术帧。取不到的项为 `null`，视图会退回矢量兜底（不阻断对局）。
 *
 * **建筑帧按站点类型分**（换新美术）—— 地图 JSON 的 `site.type` 决定用哪张：
 * `stage`→普通关卡 / `boss`→首领 / `asyncPvp`→敌方主城 / `fixedResource`→资源据点 / `bonus`→宝箱；
 * 起始格（`startCellId`，不在 `sites` 里）单独走 `start`。对应关系见 `TerritoryMapView`。
 */
export interface ITerritoryBattleArt {
    readonly monsterPrefabs?: ReadonlyMap<number, Prefab>;
    readonly patrolRedSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    /**
     * 巡逻野怪的体型系数（`monsterCard.prefabSize`，键 = `monsterCard.id`）。
     *
     * 与战斗内 `ZCUnitView` 同一列、同一口径：**先按骨架高度做技术归一，再乘这个系数**。
     * 缺这一项（老数据 / 表列留空）⇒ 按 1 处理，画出来就是「归一后」的大小。
     */
    readonly monsterPrefabSizes?: ReadonlyMap<number, number>;
    /**
     * 巡逻宝箱「救援主角」的单位 prefab（键 = `pvpCard.id`，如 1001 = 主角铁拳）。
     *
     * 主角形象走 `pvpCard.unitPrefabPath`（与战斗内同一个单位 prefab），不从 `monsterCard`
     * 取 —— 那张表里没有主角卡。只有本章救援表真配了 `heroCardId` 才加载。
     */
    readonly heroPrefabs?: ReadonlyMap<number, Prefab>;
    /** 主角卡的体型系数（`pvpCard.prefabSize`），口径同 {@link monsterPrefabSizes}。 */
    readonly heroPrefabSizes?: ReadonlyMap<number, number>;
    /**
     * 267 格女主笼子图（`image/territory/rescue_cage`，120×120 正面铁笼）。
     * 只在女主站 267 时叠在她上层；缺帧只不画笼子，不阻断地图。
     */
    readonly rescueCageFrame?: SpriteFrame | null;
    /**
     * 巡逻宝箱怪红色描边副本的材质（`shaders/unit-outline-copy`），由章节加载器建好挂进来。
     * `null` = shader 缺失 ⇒ 视图只压暗、不描边；不在这里 `new Material()` 是为了让
     * `loadTerritoryBattleArt` 保持「只碰美术帧」的单一职责。
     */
    readonly monsterOutlineMaterial?: Material | null;
    readonly background: SpriteFrame | null;
    /**
     * 海面波光两层（大波浪光带 / 细碎波光）+ UV 滚动 effect，叠在 {@link background} 之上。
     *
     * 只有视野内那一块海面需要动态：底图静止，流动完全靠这两层 tile 的 UV 偏移
     * （见 `shaders/sea-wave-tile` 与 `model/TerritorySeaWaves`）。
     * 任一缺失都只是少一层波光，不阻断地图。
     */
    readonly seaWaves?: {
        readonly waveA: SpriteFrame | null;
        readonly waveB: SpriteFrame | null;
        readonly effect: EffectAsset | null;
    } | null;
    /**
     * 关卡气泡底图（**已通关**）：蓝 `image/spawn-region/frame_03`。
     *
     * 气泡按「通没通过」二选一 —— 已通关蓝 / **未通关红**（{@link levelBubblePendingFrame}）。
     * 初始点位「章节」也走这一张：它不是「待挑战的关卡」，不该跟着未通关一起变红。
     */
    readonly levelBubbleFrame?: SpriteFrame | null;
    /**
     * **未通关**关卡的气泡底图：红 `image/spawn-region/frame_02`。
     *
     * 取不到时视图回退到 {@link levelBubbleFrame}（宁可蓝一下，也不能没气泡 ——
     * 编号是这一格唯一的关卡标识）。
     */
    readonly levelBubblePendingFrame?: SpriteFrame | null;
    /**
     * 未通关 PVP 头像气泡的两层底（与左上角玩家卡同源）：
     * 黄底头像框 `image/main/hud/hud_avatar_frame` / 等级角标 `image/main/hud/hud_level_bg`。
     * 头像本身由页面按玩家数据异步加载（`HeadArt`），不放这里。
     */
    readonly pvpBubbleAvatarFrame?: SpriteFrame | null;
    readonly pvpBubbleLevelFrame?: SpriteFrame | null;
    /**
     * **已通关 PVP** 的问号徽标：94×103 蓝底成品方图 + 74×74 灰盾问号（2026-11-23 图1）。
     *
     * 两张都取到才切新样式；任一缺失时 `stationRenderOf` 回退旧「PVP」文字胶囊 ——
     * 宁可样子旧一点，也不能让已通关的异步据点没有气泡。
     */
    readonly pvpClearBubbleFrame?: SpriteFrame | null;
    readonly pvpClearBubbleIcon?: SpriteFrame | null;
    /**
     * 领地角色点击表情的 5 张 icon（`image/spawn-region/emote_*`，随机池）；蓝底框复用
     * {@link pvpClearBubbleFrame}。缺帧只不播表情，不阻断地图。
     */
    readonly characterEmoteFrames?: readonly SpriteFrame[];
    /**
     * **宝箱提示气泡**专用的底图：`image/spawn-region/frame_04`（77×87 竖向水滴，尖朝下）。
     *
     * 需求 「宝箱的气泡框使用新的美术资源 `frame_04`，图标内 icon 和数字的排版参考美术图」。
     * 与关卡编号气泡的 94×45 胶囊**不是同一套**（尺寸、形状、内容行数都不同，见
     * `model/TerritoryChestBubble`）。取不到时视图回退到 {@link levelBubbleFrame} ——
     * 宁可样子旧一点，也不能让宝箱没有提示。
     */
    readonly chestBubbleFrame?: SpriteFrame | null;
    /**
     * **装饰建筑说明气泡**的底图（2026-12-03 新美术 `image/spawn-region/decor_bubble`）：
     * 94×45 米白对话气泡，黑描边 + 底部小尖角（`qipao_01` 原图）。
     *
     * 需求「点击领地装饰建筑弹出的对话使用白色的对话框」。只有随机格（装饰格）**点了才弹**
     * 的那句提示用它；关卡编号 / PVP 仍然走 {@link levelBubbleFrame} 那套蓝 / 红胶囊 ——
     * 两者尺寸形状一致，但语义完全不同（常驻编号 vs 点击说明），别混用。
     *
     * 取不到时视图回落到 {@link levelBubbleFrame}：宁可蓝一下，也不能让「点了没字」。
     */
    readonly decorationBubbleFrame?: SpriteFrame | null;
    /**
     * **未通关**格的地皮（未解锁 / 已解锁未通关 / 中立格都用它）：`img_land_02` 红色台面。
     *
     * 换口径：地皮由**三张成品美术图**按状态三选一，不再用一张灰度图 + 三色染色。
     * 2026-12-14 第 209 批美术交了三张同构地皮（绿 / 红 / 灰，均 128×126、台面 95 + 侧壁 31），
     * 「被前置卡住」重新回到地皮层（{@link tileGray}）。
     */
    readonly tileLocked: SpriteFrame | null;
    /** **已通关**格的地皮：`img_land_01` 草地块（128×126，台面 95 + 侧壁 31）。 */
    readonly tileCleared: SpriteFrame | null;
    /**
     * **被前置卡住**格的整块灰地皮：`img_land_03`（2026-12-14 第 209 批新美术，128×126）。
     *
     * 口径来回走过一次，别再走回去：2026-12-02 美术只给了**格面那一层**（`frame_04`，
     * 126×95 半透明），于是当时把「置灰」从地皮槽挪到了格面框节点（塞进地皮槽会按整图
     * 居中对齐 ⇒ 格面比邻居低 15px、侧壁整块消失）。本次美术补了**带侧壁的完整灰地皮**，
     * 三张地皮同画布同台面高度（实测 alpha 轮廓与 `img_land_01` 逐行一致），
     * 所以它**回地皮槽**，框层不再压任何东西 —— 灰格与邻居同高同厚度。
     *
     * 语义没变：**被前置卡住 / 随机格四周没开** ⇒ 整片换灰地皮 + 承载格一枚白锁。
     * 取不到 ⇒ 该格退回 `tileLocked`（红台面）且不叠框，不阻断对局。
     */
    readonly tileGray: SpriteFrame | null;
    /**
     * 主线连接路橙色地皮 `img_land_04`（128×126，素材＝占城玩法目录的橙色 `img_land_02.png`）。
     * 初始生成点 + 已通过的主线关卡（战斗 id 10001 起）＋连接路改铺它；
     * 未通过红格、巡逻宝箱、PVP 异步据点与卡住灰格保持原规则。可选，缺图退回原三态地皮。
     */
    readonly tileRoad?: SpriteFrame | null;
    /**
     * 未解锁格的锁标：`image/territory/icon_lock`（31×43，蓝湖 `大地图(1)` 同名切片）。
     *
     * 蓝湖新版大地图：未解锁的格子地皮正中压一枚白锁。
     * **只叠在「本来就会露出来」的格上** —— 不给它额外的揭示范围，空格继续留在云里
     * 「不该多露空格」。
     *
     * 尺寸按帧原样显示（`sizeMode = RAW`），设计稿 720 宽下锁就是 31×43，别在代码里写死宽高。
     */
    readonly lockIcon: SpriteFrame | null;
    /**
     * 「已解锁但还没通关」的**格面高亮框**，按站点类型四选一，叠在地皮之上。
     *
     * 2026-12-02 换图后这批框统一是 **126×95**（正好等于台面），半透明、中心近乎透明 ——
     * 叠在 `img_land_02` 橙色台面上读作「这一格压了一层色」，不是把台面整个换掉。
     *
     * 通关后**必须摘掉**（`TerritoryMapView.paintHexes` 里 `passed ⇒ frame = null`）——
     * 框的语义就是「这里有东西可打」，打完了再留着会读成「还能再打一次」。
     */
    readonly frameBoss: SpriteFrame | null;
    /**
     * 普通关卡（`stage`）的框。
     *
     * **与首领同图（红）**：原来的 `frame_03` 紫框已被用户否掉。
     */
    readonly frameStage: SpriteFrame | null;
    /** 宝箱格（`fixedResource`）的框。 美术文件名是 `fram_02`（**少一个 e**），别"顺手改对"。 */
    readonly frameChest: SpriteFrame | null;
    /** 起始格：我方基地。 */
    readonly start: SpriteFrame | null;
    /** `stage` 普通关卡。 */
    readonly stage: SpriteFrame | null;
    /** `boss` 首领据点。 */
    readonly boss: SpriteFrame | null;
    /** `asyncPvp` 异步据点（敌方主城外观）。 */
    readonly asyncPvp: SpriteFrame | null;
    /** `fixedResource` 资源据点。 */
    readonly fixedResource: SpriteFrame | null;
    /** 解锁后的随机资源建筑。 */
    readonly randomResource: SpriteFrame | null;
    /** 随机资源候选格的开启条件银币图标。 */
    readonly randomSilverIcon: SpriteFrame | null;
    /**
     * 固定宝箱格「**可激活**」时压在价格行上方的那颗宝箱图标：`image/territory/icon_baoxiang`（58×45）。
     *
     * 需求 （附美术效果图）：`fixedResource` 格可激活时，价格行照旧显示
     * `银币 icon + 数字`，**上面再加一颗宝箱 icon**（排版见 `model/TerritoryConditionBadge`）；
     * 未解锁（前置没满足 / 还没开）仍然**只画锁**，不画这颗。
     *
     * 与 {@link frameChest}（宝箱**格面框** `fram_02`）不是一回事：这张是格心的指示图标。
     * 取不到 ⇒ 退回旧版（只有价格行一行），不阻断对局。
     */
    readonly chestIcon: SpriteFrame | null;
    /**
     * 固定宝箱提示气泡里的**体力图标**（`roleProperty` 的 `图标_体力`，与领奖飘字同一张）。
     *
     * 需求 「领地里固定奖励宝箱加气泡提示，气泡内是**体力 icon + 需要消耗的数量值**」。
     * 与 {@link randomSilverIcon} 同一套取图口径（`RESOURCE_ICON_ART_ROOT` 下的中文图名）。
     */
    readonly staminaIcon: SpriteFrame | null;
    /** `bonus` 奖励据点。 */
    readonly bonus: SpriteFrame | null;
    readonly header: SpriteFrame | null;
    readonly navButton: SpriteFrame | null;
    readonly actionButton: SpriteFrame | null;
    /**
     * 建筑表按 `buildId` 查到的帧（**键是数字** `buildId`）。
     *
     * 与 `TerritoryMapView.stationIconOf` 的查表口径一致：站点配了 `buildingId` 就走这里，
     * 没配 / 查不到才回退到按 `site.type` 取图。
     */
    readonly buildFrames: ReadonlyMap<number, SpriteFrame | null>;
    /**
     * 建筑「**未通过**」时的那张图（`buildId → 帧`，与 {@link buildFrames} 同一种键）。
     *
     * 目前只有 `69004` 关卡警示牌：灰版 `territory_outpost_v1_before` 与亮版
     * `territory_outpost_v1` **同画布同可见区**（128×128 画布 / 可见区 63×95 居中），换图不影响几何常量。
     * 白名单在 `model/TerritoryBuildingVariant`；查不到就退回 {@link buildFrames}，
     * 空表 = 所有建筑单态（与引入两态外观之前逐像素一致）。
     *
     * 可选字段：老夹具不写它 ⇒ 未通过的关卡也画亮版，只影响观感不影响逻辑。
     */
    readonly buildBeforeFrames?: ReadonlyMap<number, SpriteFrame | null>;
    /**
     * `buildId → buildSize`，缺省 1。
     *
     * 与 buildFrames 分开存放，避免把帧字段改成对象影响现有回退逻辑；
     * 倍率仅供下游乘入缩放。
     */
    readonly buildScales: ReadonlyMap<number, number>;
    /**
     * 巡逻宝箱锚点格的模型图（**闭合**）：`monsterBoxLv`(1~4) →
     * `image/territory/buildings/territory_monsterBox_L{lv}`（212×212）。
     *
     * 等级真源是服务端快照（`ITerritoryStationState.monsterBoxLv`），快照没到（`0`）时视图按 1 档画。
     * 🔴 本片挑战通过后**整张撤掉**（2026-12-11 第 186g 批，用户「已经打开的巡逻野怪宝箱不用保留形象」）：
     * 原先那套 `territory_monsterBoxOpen_L{lv}` 开盖图已停用、不再加载。
     */
    readonly patrolChestFrames: ReadonlyMap<number, SpriteFrame | null>;
    /**
     * 巡逻宝箱模型图的体量倍率（{@link TERRITORY_MONSTER_BOX_ART_SCALE}）。
     *
     * 由这里透传给 `TerritoryMapView`，视图不直接 import 那份常量 ——
     * 每个 VM 桩表都得跟着补一个新依赖，纯属噪音。
     */
    readonly patrolChestIconScale: number;
    /**
     * 巡逻宝箱 **3/4 级序列帧光环**的预制体（`lv3` 紫 / `lv4` 金，与详情弹窗同一套）。
     *
     * 页面装配时**留空**：只有本章实际出现 `monsterBoxLv >= 3` 时，`MainTerritoryMap`
     * 才按等级懒加载对应档并补进渲染用美术包。取不到（缺文件 / 加载失败）⇒ 这一格只少一层光。
     * 可选字段：老夹具与沙盒桩表不写它就等于「地图上不发光环」，逐像素同旧版。
     */
    readonly patrolChestAuras?: ReadonlyMap<TerritoryMonsterBoxAuraKey, Prefab>;
    /**
     * 锁住地块头顶那颗「解锁条件」气泡（`ui/territory/TerritoryConditionBubble.prefab`）。
     *
     * 2026-12-11 第 186 批取代 182d 的九宫格进度条（用户口径「不要现在的进度条了」）：
     * 水滴底图 + 地块 icon + 数字，**没有进度底**（第二轮口径「不要绿色的进度底了」，
     * 数字一律是「还差几格」）；条件达成只画一个居中的对号。仍与「救救我！」气泡同层
     * （徽标层）；缺这张预制时地图上不画条件气泡（不阻断地图）。
     */
    readonly conditionBubblePrefab?: Prefab | null;
    /** 条件气泡达成后那颗居中对号（`image/territory/icon_gou`）。 */
    readonly conditionBubbleCheckFrame?: SpriteFrame | null;
    /**
     * **序列帧建筑**的预制体（`buildId → Prefab`，目前 `69009` 篝火
     * `ui/territory/TerritoryCampfire` 与 `69006` 木马 `ui/territory/TerritoryYymm`，
     * 清单见 `model/TerritorySeriesBuilding`）。
     *
     * 页面装配时**留空**：`MainTerritoryMap` 扫本章 `sites[].buildingId` /
     * `randomSites.buildingIds`，只加载实际出现的序列帧建筑；没出现的章节不占这份显存。
     *
     * 与 {@link buildFrames} 是**同一条链上的两档**：`buildFrames` 给静态图（兼几何尺子 + 兜底），
     * 这份给「会动的那个」。取不到（预制体缺失 / 加载失败）⇒ 那一格照旧画静态图，不阻断页面。
     *
     * 可选字段：老夹具 / 沙盒桩表构造美术包时不写这一项 ⇒ 行为与引入序列帧之前逐像素一致。
     */
    readonly seriesBuildings?: ReadonlyMap<number, Prefab>;
    /**
     * 原地割草机（随机格装饰 `69023`）间歇冒的浓烟 8 帧（`image/territory/mower_smoke`）。
     * 随页面加载；缺帧 ⇒ 只抖不冒烟（视图降级，不阻断页面）。
     */
    readonly mowerSmokeFrames?: readonly SpriteFrame[];
    /**
     * **装饰建筑的点击文案**（`buildId → 文案`，表「气泡文案」列 `bubbleText`）。
     *
     * 只有配了文案的建筑才会进这张表：地图侧按 `buildingId` 查，查到就代表「这一格点一下要弹气泡」。
     * 空串 / 缺列一律不进表（退化成「点了没反应」，与引入气泡之前逐像素一致）。
     *
     * 可选字段，理由同 {@link seriesBuildings}：老夹具与沙盒桩表不写它就不弹气泡。
     */
    readonly buildBubbles?: ReadonlyMap<number, string>;
    /**
     * 关卡空格首通奖励展示美术：四色光圈序列帧 + 7 类资源图标 × 3 档 + 紫色宝箱；
     * 缺帧只不画那一层，不阻断地图。
     */
    readonly stageRewardArt?: ITerritoryStageRewardArt | null;
    /**
     * 战斗内城墙碎片帧（`image/buildings/walls/skins/wallSkin_0_<part>`；键 = 部件名 `edge_0`…`join_42`）。
     *
     * 领地页把未通关的红色战斗地块沿外缘围一圈同款城墙（2026-12-18，`model/TerritoryBattleWall`）；
     * 缺帧只少画城墙，不阻断地图。可选字段：老夹具与沙盒桩表不写它就等于「不画城墙」。
     */
    readonly battleWallFrames?: ReadonlyMap<string, SpriteFrame> | null;
}

/**
 * 领地建筑表的一行。
 *
 * 外观由地图 JSON 的 buildingId 决定，buildType 只用于策划分类，不参与选图。
 */
export interface ITerritoryBuildRow {
    readonly buildId: number;
    readonly buildType: number;
    /** `resources` 相对路径（无扩展名、无 `/spriteFrame`），如 `image/territory/buildings/territory_boss_v1`。 */
    readonly buildresource: string;
    /**
     * 模型大小倍率（表的「模型大小」列，缺省 1）。
     *
     * 由 `TerritoryStationView.applyIconPlacement` 乘在「可见宽度归一」系数之上 ——
     * 归一负责所有建筑等宽，这个值负责「这张图本身要更大 / 更小」。≤0 与非数字一律当 1
     * （0 倍 = 建筑凭空消失，且不报错，所以必须在这里夹掉）。
     */
    readonly buildSize: number;
    /**
     * 点这一格的建筑时弹出的说明文案（表的「气泡文案」列，`bubbleText`）。
     *
     * 空 = 点了不弹。取值走 `trim`：Excel 里手敲的尾随空格会让气泡看起来「多了半个字」的留白。
     * 可选字段 —— `bubbleText` 是后加的列，老产物 JSON / 老夹具没有它。
     */
    readonly bubbleText?: string;
}

/** 建筑表名（`remoteRef` bundle 里的表名，等于文件名 `build.json` 的 `build`）。 */
const BUILD_TABLE_NAME = 'build';

/** 建筑表加载失败/为空时返回空表；调用方按「查不到就回退」处理，不阻断整页。 */
export type TerritoryBuildTable = ReadonlyMap<number, ITerritoryBuildRow>;

/**
 * 读取 remoteRef 中的 build.json。
 *
 * remoteRef 是独立 bundle，必须走 RefUtil，不能用 AssetService。
 * 一次取整表，返回行对象数组；加载失败返回空表并记录错误，视图回退到按 site.type 取图。
 */
export async function loadTerritoryBuildTable(): Promise<TerritoryBuildTable> {
    try {
        const rows = (await RefUtil.instance.getRefAllAsync(BUILD_TABLE_NAME)) ?? [];
        return parseTerritoryBuildTable(rows);
    } catch (error) {
        console.error(`[TerritoryPage] 建筑表加载失败：${BUILD_TABLE_NAME}`, error);
        return new Map();
    }
}

/**
 * 把 build 表归一成 buildId 到行的映射。
 *
 * 支持三种形态：
 * ① `RefUtil` 还原后的**行对象数组**；
 * ② 转表器压缩产物 `{c:1,k,v}`；
 * ③ **同类但漏了 `c` 的 `{k,v}`** —— 2026-12-03 事故：`remoteRef/build.json` 被非压缩链路
 *    整份覆盖后丢了 `"c":1`，而 `RefUtil.compressKeyRefDataFix` **只在 `c === 1` 时**才把
 *    `{k,v}` 展开成行数组，于是这里再按 `c === 1` 卡一次就得到**空表** ⇒ `buildFrames` 全空
 *    ⇒ 领地所有随机格（树 / 草丛 / 篝火 / 推土机 / 门这些**装饰建筑**）静默不回图，
 *    而站点建筑走「按 type 取图」照旧显示，所以只有装饰不见了、零报错。
 *    ⇒ 列存判据改成**形状**（`k` 全是字符串 + `v` 每行都是数组），不再依赖 `c`。
 */
export function parseTerritoryBuildTable(raw: unknown): TerritoryBuildTable {
    const table = new Map<number, ITerritoryBuildRow>();
    let rows: unknown[] = [];
    if (Array.isArray(raw)) {
        rows = raw;
    } else if (isDenseBuildTable(raw)) {
        const keys = raw.k;
        const valuesList = raw.v;
        for (let i = 0; i < valuesList.length; i++) {
            const values = valuesList[i];
            const obj: Record<string, unknown> = {};
            for (let j = 0; j < keys.length; j++) {
                obj[keys[j]] = values[j];
            }
            rows.push(obj);
        }
    }
    for (const item of rows) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as Partial<ITerritoryBuildRow>;
        // `buildId` 在表里是**数字**，而地图 JSON 的 `buildingId` 是**字符串** ——
        // 查表时统一按 Number 归一，否则 `'69003'` 永远查不到 `69003`。
        const buildId = Number(row.buildId);
        if (!Number.isFinite(buildId) || typeof row.buildresource !== 'string' || !row.buildresource) continue;
        const rawSize = Number(row.buildSize);
        // 气泡文案：只有**非空字符串**才写进去。`bubbleText` 是后加的列，老产物整行都没有这个键
        // （eSon 会把空值整个省略，不是导出空串）⇒ 必须容忍 `undefined`。
        const bubbleText = typeof row.bubbleText === 'string' ? row.bubbleText.trim() : '';
        table.set(buildId, {
            buildId,
            buildType: Number(row.buildType) || 0,
            buildresource: row.buildresource,
            // ≤0 / NaN 夹到 1：倍率 0 会让建筑凭空消失且零报错。
            buildSize: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 1,
            bubbleText,
        });
    }
    return table;
}

/**
 * 稠密列存形态的形状判据：`{ k: string[], v: unknown[][] }`。
 *
 * **不看 `c`**：`RefUtil.compressKeyRefDataFix` 只认 `c === 1`，表被非压缩链路覆盖时会原样
 * 把 `{k,v}` 交过来；这一层再卡 `c` 就会把整表读空（2026-12-03 装饰建筑消失事故）。
 * 但也不能只判「有没有 `v`」—— 别的表的 `{k,v}` 结构会被误当数据，所以要求
 * `k` 每一项都是字符串、`v` 每一项都是数组。
 */
function isDenseBuildTable(raw: unknown): raw is { k: string[]; v: unknown[][] } {
    if (raw === null || typeof raw !== 'object') return false;
    const table = raw as { k?: unknown; v?: unknown };
    if (!Array.isArray(table.k) || !Array.isArray(table.v)) return false;
    for (let i = 0; i < table.k.length; i += 1) {
        if (typeof table.k[i] !== 'string') return false;
    }
    for (let i = 0; i < table.v.length; i += 1) {
        if (!Array.isArray(table.v[i])) return false;
    }
    return true;
}

/** 章节地图 JSON 的资源路径（`resources` 相对路径，不带扩展名）。 */
export function territoryMapPath(chapterId: number): string {
    return `config/territory-maps/chapter_${String(chapterId).padStart(2, '0')}`;
}

/**
 * 地图 JSON 未提供 `background` 时的默认背景图：**卡通深海海面**
 * `image/territory/sea/bg_sea_dark_flat_2500`（2500×2500，正方形，进引擎按 cover 裁切）。
 *
 * 🔴 用 `_flat_` 这版（纯 6 级蓝色大色块、**不含任何 baked 波浪/光点/涟漪纹理**）。
 * 带手绘纹理的旧版 `bg_sea_dark_2500` 在美术交付里已降为 `optional/`（不推荐主用）：
 * 静态纹理会和两张动态波光层打架，出现「两套波纹互相穿」。本工程资源目录里那份已删除。
 *
 * 章节地图 JSON 的 `background` 目前全为空串，所以这一张就是**全部章节**的领地底图。
 * 换图只改这里；同目录下两张波光 tile 由 {@link loadSeaWaveArt} 按名字取，不用改路径。
 */
const DEFAULT_TERRITORY_BG_NAME = 'bg_sea_dark_flat_2500';

/** 海面波光层的 UV 滚动 effect（Sprite shader，加法混合 + repeat 平铺）。 */
const TERRITORY_SEA_WAVE_EFFECT_PATH = 'shaders/sea-wave-tile';

/** 267 格女主笼子图名（`image/territory/rescue_cage`，120×120）。 */
const TERRITORY_RESCUE_CAGE_ART = 'rescue_cage';

/**
 * 领地模块的资源入口 —— 地图 JSON 与战斗美术**都从这里走 `AssetService`**。
 *
 * 旧实现是 `TerritoryPage` 里两个 `new Promise` 直调 `resources.load`：页面既是流程编排，
 * 又当资源加载器，且绕过了工程的资源作用域（`ResourceScope`）与统一入口
 * （`AGENTS.md`「正式流程的资源必须经 `AssetService` 进入」）。
 *
 * 每一帧单独 `try/catch`：领地美术缺一张就整页打不开是不可接受的，
 * 取不到时返回 `null`，由视图回退到矢量底（与旧实现同样的降级策略）。
 */
export async function loadTerritoryMapJson(assets: AssetService, chapterId: number): Promise<unknown> {
    const path = territoryMapPath(chapterId);
    try {
        const asset = await assets.load(path, JsonAsset);
        return asset.json;
    } catch (error) {
        // 页面 scope 释放（退领地页 / 进战斗）会把在途加载取消：那是收尾，不是地图 JSON 缺失。
        if (!isResourceLoadCancelled(error)) console.error(`[TerritoryPage] 地图资源加载失败：${path}`, error);
        return null;
    }
}

export async function loadTerritoryBattleArt(
    assets: AssetService,
    backgroundPath: string,
): Promise<ITerritoryBattleArt> {
    const [background, tileLocked, tileCleared, tileGray, tileRoad, lockIcon, frameBoss, frameChest, start, stage, boss, asyncPvp, fixedResource, randomResource, randomSilverIcon, chestIcon, bonus, header, navButton, actionButton, buildAssets, levelBubbleFrame, levelBubblePendingFrame, chestBubbleFrame, decorationBubbleFrame, staminaIcon, pvpBubbleAvatarFrame, pvpBubbleLevelFrame, pvpClearBubbleFrame, pvpClearBubbleIcon, patrolChestArt, seaWaves, conditionBubbleCheckFrame, conditionBubblePrefab, mowerSmokeFrames, characterEmoteFrames, stageRewardArt, battleWallFrames, rescueCageFrame] = await Promise.all([
        // 地图 JSON 有 background 就按它走（spriteFramePathOf 对已带后缀的路径幂等），否则用默认的海面底图。
        // 默认图在 `image/territory/sea/` 下 ⇒ 用 `spriteFramePath(TERRITORY_SEA_ART_ROOT, …)`；
        // 漏了这层目录会在 bundle 索引里查不到（报 `Bundle resources doesn't contain …`，
        // **不是 404**，极易误判成「美术没交图」）。
        backgroundPath
            ? loadFrame(assets, spriteFramePathOf(backgroundPath))
            : loadFrame(assets, spriteFramePath(TERRITORY_SEA_ART_ROOT, DEFAULT_TERRITORY_BG_NAME)),
        // 地皮**三态三张成品图**（原先是单张 `img_land_01_gray` + 三色 tint）：
        // · 未通关 ⇒ `img_land_02`（红台面，银币 icon + 数字就压在这张上）；· 已通关 ⇒ `img_land_01`（草地）；
        // · 被前置卡住 ⇒ `img_land_03`（灰地皮）。
        // 三张都是 **128×126** 的 2.5D 立体图（2026-12-14 第 209 批换红 / 补灰，同为 128×126）：
        // 台面（可见六边形）占画布上 95px，下面 31px 是侧壁（几何口径见 `HexGridLayout` 注释）。
        // 实测三张 alpha 轮廓与 2026-12-02 那张草地图**逐行一致**（差 1px 由补边对齐）⇒ 槽位可直接互换。
        // 不再染色（旧 `TERRITORY_COLORS.mapOwned/mapTarget/mapNeutral` 已删）——
        // 绿草地上再乘金色 tint 会发脏，状态全部交给「哪张地皮 + 哪个框」表达。
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_02')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_01')),
        // 「被前置卡住」的整块灰地皮：`img_land_03`（2026-12-14 第 209 批）。
        // 2026-12-02 那轮美术只给格面（`frame_04`），灰曾压到格面框节点上；本次补了带侧壁的
        // 完整灰地皮 ⇒ 回地皮槽，**框层不再压任何东西**（原因见接口注释）。
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_03')),
        // 主线连接路橙色地皮：`img_land_04`（128×126，与前三张同构；素材为占城玩法橙色 `img_land_02`）。
        // 只用于初始生成点 + 已通过主线关卡的连接路；缺图由视图退回原绿色 / 红色地皮。
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_04')),
        // 前沿空锁格的锁标（蓝湖 `大地图(1)` 的 `icon_lock`，31×43 一像素不缩）。
        // 放在 `image/territory/` 根目录 ⇒ 与地块同进 `auto-atlas.pac`，同帧的锁和地皮能合批。
        loadFrame(assets, spriteFramePath(TERRITORY_ART_ROOT, 'icon_lock')),
        // 格面高亮框：126×95 的六边形描边图（正好盖住 126×95 的格面）。
        // 2026-12-14 第 201 批起只剩两张在用（异步据点改吃红框，橙 `frame_02` 退役）：
        // `frame_01`=红 —— 首领 / 普通关卡 / 异步据点 / 巡逻宝箱 / **要花银币的格**共用同一帧实例 /
        // **`fram_02`=宝箱蓝（少一个 e）**。
        // ⚠️ `frame_04`（126×95 灰框）自第 209 批起**不再加载**：「被卡住」改吃 `img_land_03` 地皮。
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'frame_01')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'fram_02')),
        // 起始格（初始基地）的**兜底**帧：真正生效的是 `build` 表 69001 的 `buildresource`
        // （见 `TERRITORY_START_BUILD_ID`，返回对象里 `start: 表帧 ?? 这一张`）。
        // 2026-12-14 第 205 批换成主城美术 `image/buildings/base_main`
        // （用户：「初始建筑icon使用这个图标base_main代替」）—— 与大地图主城 71001 同一张。
        // 旧图 `image/territory/buildings/territory_home_v1`（蓝白补给箱）仍被大地图
        // 「装饰雕像1」(71018) 引用，**不要删**。
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, TERRITORY_START_FALLBACK_ART)),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_outpost_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_boss_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_async_pvp_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_fixed_resource_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_random_resource_v1')),
        loadFrame(assets, spriteFramePath(RESOURCE_ICON_ART_ROOT, '图标_铜币')),
        // 固定宝箱格「可激活」时那颗宝箱图标。
        // 在 `image/territory/` 根目录 ⇒ 与锁标 / 地皮同进 `auto-atlas.pac`，同帧能合批。
        loadFrame(assets, spriteFramePath(TERRITORY_ART_ROOT, 'icon_baoxiang')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_bonus_v1')),
        loadFrame(assets, spriteFramePath(COMMON_ART_ROOT, 'ui/panel/title')),
        loadFrame(assets, spriteFramePath(COMMON_ART_ROOT, 'ui/button/btn_cancel_blue')),
        loadFrame(assets, spriteFramePath(COMMON_ART_ROOT, 'ui/button/btn_primary_yellow')),
        loadBuildAssets(assets),
        // 气泡底图：已通关蓝 `frame_03` / **未通关红 `frame_02`**。
        // 两张都是 `spawn-region` 下 94×45 带小尾巴的同款异色图，槽位二选一由
        // `stationRenderOf` 的 `claimed` 决定；顺序必须与上面的解构对齐。
        loadFrame(assets, MAP_MARKER_BUBBLE_FRAME_PASSED_PATH),
        loadFrame(assets, MAP_MARKER_BUBBLE_FRAME_PENDING_PATH),
        // 宝箱提示气泡的**新底图** `frame_04`（77×87 竖向水滴，指定）。
        // 与上面两张 94×45 的胶囊同目录，但不是同一套：宝箱气泡内是「icon 在上、数字在下」两行，
        // 排版常量全在 `model/TerritoryChestBubble`，别再往 `MapMarkerBadge` 里塞。
        loadFrame(assets, TERRITORY_CHEST_BUBBLE_FRAME_PATH),
        // 装饰建筑说明气泡的**米白底图**（2026-12-03，94×45，与上面两颗胶囊同尺寸同形状）。
        // 只有「点了才弹」的说明气泡用它；关卡编号仍然二选一蓝 / 红，别混用（判据在视图的 `tapBubble`）。
        loadFrame(assets, TERRITORY_DECORATION_BUBBLE_FRAME_PATH),
        // 固定宝箱提示气泡里的体力图标。与「宝箱开出的体力飞进资源栏」
        // 用的是同一张 `图标_体力`，别在领地目录里另存一份。
        loadFrame(assets, spriteFramePath(RESOURCE_ICON_ART_ROOT, '图标_体力')),
        // 未通关 PVP 头像气泡的两层底：与左上角玩家卡**同一张**黄底头像框 / 等级角标，
        // 不另存领地专用图。头像（玩家本人）由页面按 `role.img` 异步加载后传进 renderMap。
        loadFrame(assets, TERRITORY_PVP_BUBBLE_AVATAR_FRAME_PATH),
        loadFrame(assets, TERRITORY_PVP_BUBBLE_LEVEL_FRAME_PATH),
        // 已通关 PVP 的问号徽标（2026-11-23 图1）：94×103 蓝底成品方图 + 74×74 灰盾问号。
        // 与上面两张 94×45 文字胶囊、以及未通关头像气泡都不同，别把底图槽位混用。
        loadFrame(assets, TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH),
        loadFrame(assets, TERRITORY_PVP_CLEAR_BUBBLE_ICON_PATH),
        // 巡逻宝箱（锚点格）的模型图：4 档 × 闭合 / 开盖。
        // 是本批新美术（`territory_monsterBox_L{1..4}` / `...Open_L{1..4}`，212×212），
        // 与 `image/main/chest/boxLevel{N}`（100×100 通用宝箱）**不是一套** —— 别混用。
        loadPatrolChestArt(assets),
        // 海面波光：两张无缝 tile + UV 滚动 effect。底图之上的流动感全在这两份材质参数里，
        // 缺一张只是海面安静一点（视图那边整层藏起来），不阻断地图。
        loadSeaWaveArt(assets),
        // 条件**达成**后气泡里那颗居中对号（`image/territory/icon_gou` 26×21）：
        // 与锁标 / 地皮同目录 ⇒ 同进 `auto-atlas`，锁标收起那一拍能同帧合批。
        loadFrame(assets, TERRITORY_CONDITION_BUBBLE_CHECK_PATH),
        // 条件气泡预制（`ui/territory/TerritoryConditionBubble.prefab`）：根节点不挂自定义组件，
        // 子节点按名字（Frame / Fill / Icon / Value / Check）由视图取；四张图运行时写入。
        // 取不到时地图上不画条件气泡（`TerritoryConditionBubbleView` 整层空转），不阻断地图。
        assets.load('ui/territory/TerritoryConditionBubble', Prefab).catch(() => null),
        // 原地割草机（69023）的 8 帧浓烟：128 小图，随页面加载；缺帧只不冒烟。
        loadTerritoryMowerSmokeFrames(assets),
        // 领地角色点击表情的 5 张表情 icon（蓝框复用上面已加载的 `pvp_clear_frame`）；缺帧只不播表情。
        loadTerritoryCharacterEmoteFrames(assets),
        // 关卡空格首通奖励展示：四色光圈 24 帧 + 7 类资源图标 × 3 档 + 紫色宝箱；缺帧只不画对应层。
        loadTerritoryStageRewardArt(assets),
        // 战斗城墙碎片（红战斗地块围合）：同战斗内 `image/buildings/walls/skins/wallSkin_0_*`；缺帧只不画墙。
        loadTerritoryBattleWallFrames(assets),
        // 267 格女主笼子（120×120 正面铁笼）：只叠在女主上层；缺帧只不画笼子，不阻断地图。
        loadFrame(assets, spriteFramePath(TERRITORY_ART_ROOT, TERRITORY_RESCUE_CAGE_ART)),
        // 3/4 级光环预制体与序列帧建筑**不在这里预载**：页面不知道本章有没有 3/4 级宝箱、
        // 也不知道地图上会不会出现篝火 / 木马。`MainTerritoryMap` 拿到本章状态后按实际
        // `monsterBoxLv` / `buildingId` 懒加载，避免每章常驻两档光环 + 全部序列帧。
    ]);
    return { background, levelBubbleFrame, levelBubblePendingFrame, chestBubbleFrame, decorationBubbleFrame, staminaIcon, tileLocked, tileCleared, tileGray, tileRoad, lockIcon, frameBoss, frameStage: frameBoss, frameChest, start: buildAssets.frames.get(TERRITORY_START_BUILD_ID) ?? start, stage, boss, asyncPvp, fixedResource, randomResource, randomSilverIcon, chestIcon, bonus, header, navButton, actionButton, buildFrames: buildAssets.frames, buildBeforeFrames: buildAssets.beforeFrames, buildScales: buildAssets.scales, pvpBubbleAvatarFrame, pvpBubbleLevelFrame, pvpClearBubbleFrame, pvpClearBubbleIcon, characterEmoteFrames, patrolChestFrames: patrolChestArt.frames, patrolChestIconScale: TERRITORY_MONSTER_BOX_ART_SCALE, patrolChestAuras: new Map<TerritoryMonsterBoxAuraKey, Prefab>(), seriesBuildings: new Map<number, Prefab>(), mowerSmokeFrames, buildBubbles: buildAssets.bubbles, seaWaves, conditionBubblePrefab, conditionBubbleCheckFrame, stageRewardArt, battleWallFrames, rescueCageFrame };
}

/**
 * 战斗城墙碎片帧（`image/buildings/walls/skins/wallSkin_0_*`，17 片）。
 *
 * 与战斗内 `ZCGameLoader.loadBuildingFrames` 同一批素材（默认皮肤 0）；缺某一片只少画那一片，
 * 整组失败时返回空表（视图不画城墙），不阻断领地页。
 */
async function loadTerritoryBattleWallFrames(assets: AssetService): Promise<ReadonlyMap<string, SpriteFrame>> {
    const prefix = `walls/skins/wallSkin_${TERRITORY_BATTLE_WALL_SKIN}_`;
    const frames = await Promise.all(TERRITORY_BATTLE_WALL_PARTS.map(part => loadFrame(
        assets,
        spriteFramePath(BUILDING_ART_ROOT, prefix + part),
    )));
    const out = new Map<string, SpriteFrame>();
    for (let index = 0; index < TERRITORY_BATTLE_WALL_PARTS.length; index += 1) {
        const frame = frames[index];
        if (frame) out.set(TERRITORY_BATTLE_WALL_PARTS[index], frame);
    }
    return out;
}

/** 关卡空格首通奖励展示美术：光圈四色 × 24 帧 + 图标（7 类 × 3 档 + 紫色宝箱）；缺帧置 null。 */
async function loadTerritoryStageRewardArt(assets: AssetService): Promise<ITerritoryStageRewardArt> {
    const colors: TerritoryStageRewardColor[] = ['green', 'blue', 'purple', 'gold'];
    const iconNames = [...TERRITORY_STAGE_REWARD_ICON_NAMES, TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON];
    const [auraLists, iconFrames] = await Promise.all([
        Promise.all(colors.map((color) => Promise.all(
            Array.from({ length: TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT }, (_, index) => loadFrame(
                assets,
                spriteFramePathOf(territoryStageRewardAuraArtPath(color, index)),
            )),
        ))),
        Promise.all(iconNames.map((name) => {
            const path = territoryStageRewardIconArtPath(name);
            return path ? loadFrame(assets, spriteFramePathOf(path)) : Promise.resolve(null);
        })),
    ]);
    const auras: Record<TerritoryStageRewardColor, readonly (SpriteFrame | null)[]> = {
        green: auraLists[0],
        blue: auraLists[1],
        purple: auraLists[2],
        gold: auraLists[3],
    };
    const icons = new Map<string, SpriteFrame | null>();
    for (let index = 0; index < iconNames.length; index += 1) icons.set(iconNames[index], iconFrames[index]);
    return { auras, icons };
}

/** 领地角色点击表情的 5 张 icon（`image/spawn-region/emote_*`，按随机池顺序；缺帧只少几种表情）。 */
async function loadTerritoryCharacterEmoteFrames(assets: AssetService): Promise<readonly SpriteFrame[]> {
    const frames = await Promise.all(
        TERRITORY_CHARACTER_EMOTE_PATHS.map((path) => loadFrame(assets, path)),
    );
    return frames.filter((frame): frame is SpriteFrame => frame !== null);
}

/** 原地割草机（69023）的浓烟 8 帧（`image/territory/mower_smoke`，按帧序 `fx_smokeWheel_0..7`）。 */
async function loadTerritoryMowerSmokeFrames(assets: AssetService): Promise<readonly SpriteFrame[]> {
    const names = Array.from({ length: TERRITORY_MOWER_SMOKE_FRAME_COUNT }, (_, index) => `fx_smokeWheel_${index}`);
    const frames = await Promise.all(
        names.map((name) => loadFrame(assets, spriteFramePath(TERRITORY_MOWER_SMOKE_ART_ROOT, name))),
    );
    return frames.filter((frame): frame is SpriteFrame => frame !== null);
}

/**
 * 海面波光两层 + UV 滚动 effect。
 *
 * 两张 tile 的贴图必须是**独立纹理 + Repeat**（`packable: false`，见图集口径）——
 * 进 auto-atlas 会被重新打包，UV 越过 0..1 就采到邻居的图，平铺接缝立现。
 *
 * 任一取不到都只返回 `null`，由视图把那一层藏起来：波光是加法叠加的装饰，
 * 少一层只是海面安静一点，绝不能因此让整页地图打不开。
 */
async function loadSeaWaveArt(assets: AssetService): Promise<{
    waveA: SpriteFrame | null;
    waveB: SpriteFrame | null;
    effect: EffectAsset | null;
}> {
    const [waveA, waveB, effect] = await Promise.all([
        loadFrame(assets, spriteFramePath(TERRITORY_SEA_ART_ROOT, 'tile_wave_lines_512')),
        loadFrame(assets, spriteFramePath(TERRITORY_SEA_ART_ROOT, 'tile_sea_shimmer_512')),
        loadTerritorySeaWaveEffect(assets),
    ]);
    return { waveA, waveB, effect };
}

/** UV 滚动 effect（`shaders/sea-wave-tile`）；缺失只是没有波光，不阻断地图。 */
async function loadTerritorySeaWaveEffect(assets: AssetService): Promise<EffectAsset | null> {
    try {
        return await assets.load(TERRITORY_SEA_WAVE_EFFECT_PATH, EffectAsset) ?? null;
    } catch (error) {
        if (!isResourceLoadCancelled(error)) console.warn(`[TerritoryPage] 海面波光 shader 加载失败，本次只有静态底图：`
            + TERRITORY_SEA_WAVE_EFFECT_PATH, error);
        return null;
    }
}

/**
 * 单档巡逻宝箱光环预制体（`lv3` 紫 / `lv4` 金）。
 *
 * 详情弹窗默认用 320×320 素材；地图传 `forMap = true` 走 128×128 低配副本
 * （地图上光环最终只画到约 111px，没必要常驻 12.3MB 的高清帧）。
 * 失败只让这一档不发光环（1/2 级本来就没有），不阻断整页。
 */
export async function loadTerritoryPatrolChestAura(
    assets: AssetService,
    key: TerritoryMonsterBoxAuraKey,
    forMap = false,
): Promise<Prefab | null> {
    const path = forMap
        ? TERRITORY_MONSTER_BOX_AURA.mapPrefabPath[key]
        : TERRITORY_MONSTER_BOX_AURA.prefabPath[key];
    try {
        return await assets.load(path, Prefab) ?? null;
    } catch (error) {
        if (!isResourceLoadCancelled(error)) console.warn(`[TerritoryPage] 巡逻宝箱光环预制体加载失败，跳过光环：${path}`, error);
        return null;
    }
}

/**
 * 单个序列帧建筑预制体（目前只有 `69006` 木马 / `69009` 篝火）。
 *
 * 只由地图在本章实际出现该 `buildingId` 时调用；失败退回静态图，不阻断整页。
 */
export async function loadTerritorySeriesBuilding(
    assets: AssetService,
    buildId: number,
): Promise<Prefab | null> {
    const path = territorySeriesBuildingPrefabPath(buildId);
    if (!path) return null;
    try {
        return await assets.load(path, Prefab) ?? null;
    } catch (error) {
        if (!isResourceLoadCancelled(error)) console.warn(`[TerritoryPage] 序列帧建筑预制体加载失败，退回静态图：${path}`, error);
        return null;
    }
}

/**
 * 巡逻宝箱锚点格的模型图（4 档闭合版）。
 *
 * 单张失败只让那一档退回「不画宝箱」（`null`）——与其它建筑帧同一条降级口径：
 * 缺图不能阻断整页，也不能把锚点格画成别的东西。
 *
 * 🔴 只加载闭合版（2026-12-11 第 186g 批）：本片通过后模型整张撤掉，
 * `territory_monsterBoxOpen_L{lv}` 那四张不再进内存。
 */
async function loadPatrolChestArt(assets: AssetService): Promise<{
    frames: ReadonlyMap<number, SpriteFrame | null>;
}> {
    const levels: number[] = [];
    for (let lv = TERRITORY_MONSTER_BOX_MIN_LV; lv <= TERRITORY_MONSTER_BOX_MAX_LV; lv += 1) {
        levels.push(lv);
    }
    const closed = await Promise.all(levels.map(lv => loadFrame(assets, territoryMonsterBoxArtPath(lv))));
    const frames = new Map<number, SpriteFrame | null>();
    for (let i = 0; i < levels.length; i += 1) {
        frames.set(levels[i], closed[i]);
    }
    return { frames };
}

/**
 * 按 `build.json` 逐行加载建筑帧，返回 `buildId → 帧`。
 *
 * `buildresource` 已是**完整 resources 相对路径**（`image/territory/buildings/xxx`），
 * 所以用 `spriteFramePathOf` 幂等补 `/spriteFrame`，**不要**再拿 `TERRITORY_BUILDING_ART_ROOT` 拼 ——
 * 拼出来会是 `image/territory/buildings/image/territory/buildings/xxx`，报
 * `Bundle resources doesn't contain …`（不是 404，极易误判成「美术没交图」）。
 *
 * 单行失败只让**那一格**退回按type 取图，不影响其它建筑（逐行 `loadFrame` 自己吞异常）。
 *
 * 序列帧预制体**不在这里加载**：地图按本章实际 `buildingId` 懒加载（见 `loadTerritorySeriesBuilding`），
 * 否则每章都会把篝火 / 木马两套预制和贴图常驻，哪怕本章根本不出现。
 */
async function loadBuildAssets(assets: AssetService): Promise<{
    frames: ReadonlyMap<number, SpriteFrame | null>;
    beforeFrames: ReadonlyMap<number, SpriteFrame | null>;
    scales: ReadonlyMap<number, number>;
    bubbles: ReadonlyMap<number, string>;
}> {
    const table = await loadTerritoryBuildTable();
    const frames = new Map<number, SpriteFrame | null>();
    // 「未通过」那张（目前只有 69004 据点帐篷）：白名单在 `model/TerritoryBuildingVariant`，
    // 没登记的建筑不进这张表 ⇒ 行为与引入两态外观之前逐像素一致。
    const beforeFrames = new Map<number, SpriteFrame | null>();
    const scales = new Map<number, number>();
    const bubbles = new Map<number, string>();
    const loadPromises: Promise<void>[] = [];
    for (const row of table.values()) {
        scales.set(row.buildId, row.buildSize);
        // 气泡文案只是字符串，不需要加载；空串不进表（= 这一格点了不弹）。
        if (row.bubbleText) bubbles.set(row.buildId, row.bubbleText);
        loadPromises.push(
            loadFrame(assets, spriteFramePathOf(row.buildresource)).then((frame) => {
                frames.set(row.buildId, frame);
            }),
        );
        // 两态外观：与上面同一把「从表里取完整路径 ⇒ 过 `spriteFramePathOf`」的口径，
        // 别用 `spriteFramePath(TERRITORY_BUILDING_ART_ROOT, …)` 再拼一次（表里已带目录，
        // 拼出来是 `…/buildings/image/territory/buildings/…`，报 `Bundle resources doesn't contain`）。
        const beforeArt = territoryBuildingBeforeArt(row.buildId);
        if (beforeArt) {
            loadPromises.push(
                loadFrame(assets, spriteFramePathOf(beforeArt)).then((frame) => {
                    beforeFrames.set(row.buildId, frame);
                }),
            );
        }
    }
    await Promise.all(loadPromises);
    return { frames, beforeFrames, scales, bubbles };
}

async function loadFrame(assets: AssetService, path: string): Promise<SpriteFrame | null> {
    // （§3.42）：**bundle 索引预检绝不许短路判空**。
    // 旧实现是 `if (!(await assets.has(...))) return null;`，把 `getInfoWithPath` 的
    // 「config.json 的 paths 里查不到」当成「这张图不存在」。但 `image/spawn-region/`
    // 下 `frame_02`（未通关红气泡）是 `packable:false` 的散图、`frame_03`（已通关蓝）
    // 是进 auto-atlas 的图集帧，索引登记方式并不一致；实机一旦对红图查不到索引，
    // `levelBubblePendingFrame` 就被静默置 null，`stationRenderOf` 两条「未通关」分支
    // 一起回退 `levelBubbleFrame` ⇒ 预告气泡全变蓝（反馈），零报错。
    // 而所有测试夹具都把 `has` 写成恒 true（`territory-random-resource-render` 等），
    // 所以旧用例全绿也盖不住这条实机分支。
    // ⇒ 加不加载只由 `load` 自己判；`has` 降级为「失败时把日志说清楚」，正常路径还少一次查询。
    // 真缺图仍由 catch 返回 null（旧降级策略一字未改），只是不再「明明有图却判空」。
    try {
        return await assets.load(path, SpriteFrame);
    } catch (error) {
        if (isResourceLoadCancelled(error)) throw error;
        let indexed = true;
        try {
            indexed = await assets.has(path, SpriteFrame);
        } catch {
            indexed = false;
        }
        console.warn(`[TerritoryPage] 战斗美术加载失败，使用矢量兜底：${path}`
            + `${indexed ? '' : '（bundle 索引也未登记此路径）'}`, error);
        return null;
    }
}
