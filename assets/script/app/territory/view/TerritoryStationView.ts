import { EventMgr } from '../../../framework/event/EventMgr';
import { _decorator, Animation, Button, Color, Component, instantiate, Label, Node, Sprite, UIOpacity, UITransform, type Prefab, type SpriteFrame, type Vec3 } from 'cc';
import {
    MAP_MARKER_BADGE_BOLD, MAP_MARKER_BADGE_FONT_SIZE, MAP_MARKER_BADGE_HEIGHT, MAP_MARKER_BADGE_LINE_HEIGHT,
    MAP_MARKER_BADGE_SPACING_X, MAP_MARKER_BADGE_TEXT_Y, MAP_MARKER_BADGE_WIDTH, MAP_MARKER_BUBBLE_HEIGHT,
    MAP_MARKER_BADGE_OUTLINE_WIDTH,
    mapMarkerBadgeY,
} from '../../common/MapMarkerBadge';
import {
    BUILDING_SHAKE_STRETCH,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakeScaleX,
    spawnShakeScaleY,
} from '../../../core/hex/ShakePresentation';
import type { TerritorySite } from '../model/TerritoryMapConfig';
import {
    TERRITORY_PVP_BUBBLE_WIDTH, TERRITORY_PVP_BUBBLE_HEIGHT,
    TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE, territoryPvpBubblePortraitPosition,
    TERRITORY_PVP_CLEAR_BUBBLE_WIDTH, TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT,
    TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE, TERRITORY_PVP_CLEAR_BUBBLE_ICON_Y,
    TERRITORY_DECORATION_BUBBLE_SECONDS, territoryDecorationBubbleText, territoryDecorationBubbleWidth,
    TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y, TERRITORY_DECORATION_BUBBLE_TEXT_Y,
} from '../model/TerritoryLevelBubble';
// 说明气泡的字号 / 行高与巡逻野怪头顶那只**同源**（领地里「米白底对话」只有一种字）。
import {
    TERRITORY_MONSTER_BUBBLE_FONT_SIZE,
    TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT,
} from '../model/TerritoryMonsterBubble';
import { TERRITORY_CONDITION_CHEST_SCALE, territoryConditionBlockLayout } from '../model/TerritoryConditionBadge';
// 「序列帧实例的可见底边要和静态图平齐」的几何（纯函数，见 §99.10）。
import { territorySeriesBottomLift } from '../model/TerritorySeriesBuilding';
// 巡逻宝箱 3/4 级序列帧光环：地图侧只需按 `Icon` 边长换算局部缩放（见 §104）。
import { territoryMonsterBoxAuraMapPose } from '../model/TerritoryMonsterBoxAura';
// 装饰建筑「点一下晃两下」的横向偏移（纯函数，见 §102）；与生成抖动是两条不同通道。
import { TERRITORY_TAP_SHAKE_SECONDS, territoryTapShakeOffsetX } from '../model/TerritoryTapShake';
import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../model/TerritoryChestBubble';
import { uiIdleShakeFactor } from '../../../framework/ui/IdleShake';
import {
    TERRITORY_SILVER_CHEST_POP_SECONDS,
    territorySilverChestIconPop,
} from './TerritorySilverChestOpen';
import { TERRITORY_EVENTS } from '../application/TerritoryEvents';
/** ITerritoryRandomResourceTarget 的 kind 取值。 */
export enum TerritoryRandomResourceTarget {
    RandomResource = 'randomResource',
}

export interface ITerritoryRandomResourceTarget {
    readonly kind: TerritoryRandomResourceTarget.RandomResource;
    readonly cellId: number;
}

export type TerritoryStationTarget = TerritorySite | ITerritoryRandomResourceTarget;

const { ccclass, property } = _decorator;

/**
 * 未解锁格「银币图标」的缩放。
 *
 * 写的是**节点缩放**而不是改 `contentSize`：`CaptionBg` 是 `sizeMode = CUSTOM(0)`，
 * 条件模式下 `type` 被切成 `SIMPLE` ⇒ 引擎把整帧铺满节点 ⇒ 节点宽就是图标可见宽。
 * 改 `contentSize` 会让「名称底条」分支（同一个节点、`SLICED`）跟着变形，缩放不会。
 *
 * 1.1「icon 放大 1.1 倍」→ **0.85**：
 * 固定宝箱格要在价格行之上再放一颗宝箱，两行合起来必须**整块塞进格面 123×90**
 * 并留 1px 以上的边「保证所有 icon 和 UI 都在格子内」。
 * 缩到 0.85 后价格行 34 高、宝箱 42.75、间距 1 ⇒ 块高 77.75，上下各留 6.1px。
 */
// 气泡内图标的尺寸 / 位置**全部**读 `model/TerritoryChestBubble`（新底图 frame_04 是
// 77×87 竖向水滴，icon 在上、数字在下）。以前这里有一对 `LEVEL_BUBBLE_ICON_SIZE/GAP`
// 给「图标 + 数字并排」用 —— 水滴气泡没有横向空间，已随排版一起删掉。

export const CONDITION_ICON_SCALE = 0.85;

/** 未解锁格「数值」的缩放（1.5 → **1.2**，与银币图标一起缩，别让数字比 icon 还抢眼）。 */
export const CONDITION_VALUE_SCALE = 1.2;

/**
 * 数值左缘与银币图标右缘之间的间距（像素）。2 → **1**（缩了 icon 之后
 * 2px 会显得松，1px 正好"贴住但不叠"）。
 */
export const CONDITION_GAP = 1;

/**
 * 数值宽度的**采纳上限** —— 必须**严格小于** prefab 里 `CaptionLabel` 的出厂宽 `92`。
 *
 * 引擎按文本刷新 `contentSize` 有**一帧延迟**：刚 `render` 的那一帧读到的还是出厂宽
 * `92`（= 本上限 + 1）。真数字最长 5~6 位（`fontSize 17` 下 ≈ 50px），不可能到 91
 * ⇒ 读到 ≥ 92 一律按「还没刷新」处理、走位数估算。
 *
 * 这套判据与 `ZCFloatTextView` 的 `TEXT_WIDTH_MAX`（出厂 240 / 上限 200）是同一套，
 * 只是那两个数换成本 prefab 的出厂宽。
 */
const CONDITION_VALUE_WIDTH_MAX = 91;

/**
 * 系统字体（`Arial`，`fontSize 17`）下**一个数字**的水平步进 —— 只兜一种情况：
 * 引擎还没把实测文本宽写回来（见 `readConditionValueWidth`）时按**位数**估一个。
 *
 * Arial 的数字是等宽的（`0.556 em`）⇒ `17 × 0.556 ≈ 9.45`，取 9.5。
 * 这**不是**第二套「文本宽真源」：能量到就用量的，这里只兜住「第一次 `render` 那一帧」
 * （以及单测桩上没有 `UITransform` 的情况）。条件格的文案恒是 `String(silverCost)`，
 * 所以按 `string.length` 当位数是成立的。
 */
const CONDITION_DIGIT_WIDTH = 9.5;

/** `CaptionBg` 节点的出厂边长（拿不到 `UITransform` 时用来兜底；用例按它算几何）。 */
export const CONDITION_ICON_WIDTH_FALLBACK = 40;

/**
 * 建筑图标的目标**可见宽度**（美术单位）。
 *
 * `Icon` 节点是 128×128 + `sizeMode = CUSTOM(0)`，引擎把整帧铺满节点
 * ⇒ 不同画布尺寸的图**等比缩放系数不同**。实测这批美术两种规格混用：
 * `home/boss/outpost/async_pvp` 是 128×128（系数 1.0，可见 98~113px），
 * `bonus/fixed_resource/random_resource` 是 212×212（系数 0.604，可见 86~89px）
 * ⇒ 不归一则同屏建筑大小差约 25%。
 *
 * 取值历史（都按「归一后的可见宽」记）：
 * · 100 —— 最初的值，可见高 78~89，**几乎与台面等高、顶满格子**，截图读作「建筑撑满格子 / 偏下」；
 * · **70** —— 看截图压回来的值，可见高 54~63（台面高 90 的 69%），上下留呼吸；
 * · **84** —— 要求「当前尺寸调大 120%」（70 × 1.2 = 84）：可见高 65~75
 * （最高的是 `async_pvp` 75.0 = 台面高的 83%），同屏所有建筑**等比**放大，比例关系不变。
 *
 * **判据钉的是「归一后可见宽 = 本常量」且「可见高 ≤ 台面高的 0.85」**
 * （护栏随 84 从 0.75 上调，见 `tests/territory-cell-center-align.test.ts`），
 * 换美术图只要重新量 `.meta` 的 `trimX/width` 即可，代码不用改。
 *
 * **导出**：开箱表演（`TerritoryChestView`）按同一个宽归一它的补帧美术 ——
 * 那是「表演里那只箱子要与地图上静止的那只同大」的唯一做法。改这里 = 同时改两处，是刻意的。
 */
export const BUILDING_VISIBLE_WIDTH = 84;

/**
 * 这一档建筑图**按「可见底边」对齐格面中心**（其余仍是「可见中心」压格面中心）。
 *
 * 只有这批装饰物按底边对齐
 *
 * 归一后的对齐点默认是**透明包围盒中心** —— 那对"方块状"的东西没问题，但装饰物是**站在地上**的：
 * 树 / 树桩该有"落脚点"。用包围盒居中对齐时，高的东西会有一半沉到台面前沿以外，读起来像浮在格子上。
 *
 * 69008~69015 的两次收敛（逐图验收，见 `docs/章节地图装饰建筑对位-69008-69015对比.png`）
 *
 * 1. 先按「69008~69015 全部底部对齐」落地；
 * 2. 逐图对位后只留 **69010~69013 四棵棕榈树**（打勾的四张）：
 * `69008 / 69009`（宝箱屋 / 圆顶哨站）与 `69014 / 69015`（树桩）**打叉，退回居中**
 * —— 它们本来"重心就在中间"，底边对齐反而把本体抬高了。
 *
 * 这批 id 来自**随机站点抽取池**（见 `tools/map-editor/randomize_random_sites.py`），
 * 所以"只有这一批"不是随手圈的：地图上真正会出现的装饰就是它们。
 * `decor_09…12`（草丛 / 树桩花 / 宝箱）一直是居中口径。
 *
 * 只影响**落点**，不影响缩放：底部对齐 = 在原有的 `trim` 补偿之上再加
 * `可见高 × scale ÷ 2`（见 `applyIconPlacement` 的 `anchorLiftY`），
 * 再按 {@link TERRITORY_BOTTOM_ANCHOR_DROP_PX} 往下修一点。
 */
export const TERRITORY_BOTTOM_ANCHOR_BUILD_IDS: readonly number[] = Object.freeze([
    69010, 69011, 69012, 69013,
]);

/**
 * 底部对齐那一档再**整体往下**偏的像素（`+` 是往下）。
 *
 * 三笔叠加，都是**地图像素**（= 1:1 缩放下的屏幕像素），不乘 `buildSize`：
 * · **4px**（逐图验收）：树干底下还有一圈**落地影子**，影子算进包围盒 ⇒
 * 按"可见底边"对齐时本体被抬起约 4px（「对齐中心点往下偏移 4px」）；
 * · **10px**（附截图圈出红框里的树）：「装饰节点是树这一类的
 * 建筑id 69010~69013 统一往下挪动10px」⇒ 在已有 4px 之上**再**整体下移 10px；
 * · **4px**（追加）：「还可以再往下挪4个像素」⇒ 再叠加 4px。
 * ⇒ 合计 **18px**。
 *
 * 位置写在父节点（地图）空间里，与 `Icon` 自身的缩放无关。改它只需要改这一个数：
 * `applyIconPlacement`（实心建筑 + 虚影）与 `applyLevelBubblePosition`（气泡抬升）同源，
 * 站点 / 随机格 / 虚影三条渲染路径一起生效。
 */
export const TERRITORY_BOTTOM_ANCHOR_DROP_PX = 18;

/** `buildId` 是否走「底部对齐格心」那一档（非有限值一律 `false`）。 */
export function territoryUsesBottomAnchor(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_BOTTOM_ANCHOR_BUILD_IDS.includes(buildId);
}

/** 站点名称底条的圆角半径（设计稿口径）。 */

/**
 * 一个站点要画出来的全部信息 —— 由 `TerritoryMapView` 把「地图数据 + 进度」算成这份**纯数据**后喂进来。
 *
 * 视图不碰 `TerritoryProgress` / `TerritoryCampaignStage`，只认这份结构 ⇒ 状态判定（是否占领 /
 * 可挑战 / 探索中）的唯一真源留在渲染层，视图可以单独测。
 */
export interface ITerritoryStationRender {
    /**
     * 这个格子对应的站点。**起始格没有站点**（地图的 `startCellId` 不是 `sites` 里的一项），
     * 传 `null`，章节入口由 `chapterEntry` 标识。
     */
    readonly site: TerritoryStationTarget | null;
    /** 站点建筑图标；关卡编号由 levelBubble 单独传入。 */
    readonly icon: SpriteFrame | null;
    /**
     * 建筑表 `buildSize` 的大小倍率（缺省 / ≤0 一律当 1）。
     *
     * 乘在「可见宽度归一」系数**之上**，所以它只改这一张建筑相对其它建筑的体量，
     * 不影响归一化本身（`buildSize = 1` 与旧行为完全一致）。
     * 与「抖动倍率」是两个独立因子：抖动只在自己那 0.24s 内非 1，两者相乘写进节点缩放。
     */
    readonly iconScale?: number;
    /**
     * **底部对齐**：把建筑图「可见底边」抬到格面中心，而不是默认的「可见中心」压格面中心。
     *
     * 默认那套对齐的是**透明包围盒中心**，而装饰物（树 / 树桩 / 小屋）本来是
     * "站在地上"的 —— 用包围盒居中对齐，高的东西就有一半沉到台面前沿以外，看着像浮着。
     * 按底边对齐后，它的落脚点正好落在 2.5D 台面的中心，读作"站在格子中间"。
     *
     * 哪些建筑用这一档由 {@link territoryUsesBottomAnchor} 决定（产品口径，别散在调用方）。
     */
    readonly bottomAnchor?: boolean;
    /**
     * **序列帧建筑**的预制体（目前只有 `69009` 篝火 `ui/territory/TerritoryCampfire`）。
     *
     * 非 `null` ⇒ 实例化一份挂到 `Icon` 节点下（局部坐标 0、缩放 1），
     * 并把 `Icon` 自己的 `Sprite` **关掉**：静态帧从此只当**几何尺子**
     * （`applyIconPlacement` 要读它的 `trim` / `originalSize`），画的是预制体里的序列帧。
     *
     * 挂在 `Icon` 节点下的好处是「位置 / 缩放 / 抖动 / 透明度」全部白嫖现成的出口
     * （`setIconBase` / `writeIconScale` / `shake` / `setSpawnOpacity`），不必再复制一套。
     *
     * 缺省 / `null` ⇒ 一个字节都不动，与引入序列帧之前逐像素一致。
     */
    readonly seriesPrefab?: Prefab | null;
    /**
     * 巡逻宝箱 **3/4 级序列帧光环**的预制体（`lv3` 紫 / `lv4` 金，与详情弹窗同一套）。
     *
     * 非 `null` ⇒ 实例化一份挂到 `Icon` 之下（局部 0、局部缩放 `128 / 192`），
     * **不关** `Icon` 自己的 `Sprite`：光环是叠在宝箱图上的一层，不是替换。
     *
     * 只有当 `icon` 也是那张宝箱图时才挂（`icon === null` 时连实例都不建 —— 与
     * `seriesPrefab` 同一条兜底：没有帧就代表这一格不该有造型）。
     *
     * 缺省 / `null` ⇒ 一个字节都不动，与引入光环之前逐像素一致。
     */
    readonly auraPrefab?: Prefab | null;
    /**
     * **点一次播几轮**（剪辑整条算 1 轮）；`0` / 缺省 = 不响应点击（篝火那种常驻自播）。
     *
     * 只有**装饰格**（`site === null` 的随机资源格，木马玩具 `69006`）才给：
     * 站点格点击要派发战斗 / 领取，被点播吞掉就等于「点了没反应」。
     * 与 `interactive` 是两条独立开关 —— 装饰格本来 `interactive = false`（没有业务可派发），
     * 这里把它单独放开，只为让玩具动两下（见 `handleClick`）。
     */
    readonly seriesTapLoops?: number;
    /**
     * **点击弹说明气泡**的文案（表「气泡文案」列 `bubbleText`）。
     *
     * 口径（2026-12-02）：点一下建筑 → 头顶弹出胶囊气泡，`TERRITORY_DECORATION_BUBBLE_SECONDS`
     * 秒后自动收起，再点一次**提前**收起。
     *
     * 与 {@link levelBubble} 是两条路：`levelBubble` 是「站点常驻展示」（关卡编号 / PVP），
     * 这一条是「点了才弹」。位置共用 `LevelBubble` 那棵子树（同一个入口 `renderLevelBubble`），
     * 所以尺寸 / 落点 / 描边样式天然一致。
     *
     * 只有装饰格（`site === null`）才会被采纳，理由同 {@link seriesTapLoops}。
     */
    readonly bubbleText?: string;
    /**
     * 这一张建筑图再**上移多少地图像素**（正数 = 往上）。
     *
     * 由 `model/TerritoryBuildingLift` 按 `buildingId` 给出：车辆 / 门这类图的重心不在几何中心，
     * 「可见中心压格心」会有几像素的浮沉，只能按张微调。缺省 / `0` ⇒ 与引入这张表之前逐像素一致。
     *
     * 🔴 单位是**地图像素**，不乘归一系数 / `buildSize`（与 `TERRITORY_BOTTOM_ANCHOR_DROP_PX` 同一把尺子）。
     */
    readonly iconLift?: number;
    /**
     * 未解锁格在格心显示消耗条件（银币图标 + 数值），复用底条 Sprite 与文字节点。
     *
     * 条件模式会**改两个节点的缩放**（图标 ×1.1、数值 ×1.5）并把数值的 `overflow` 切成
     * `NONE`；退出时必须还原（站点节点是池化复用的），还原在 `applyCaptionPlacement` 里，
     * 排布公式与理由也写在那儿。
     */
    readonly isCondition?: boolean;
    readonly conditionIcon?: SpriteFrame | null;
    readonly conditionTextColor?: Color;
    /**
     * 条件模式下**额外**画在价格行之上的一颗图标（固定宝箱格的 `icon_baoxiang`）。
     *
     * 缺省 / `null` ⇒ 不画，排版退回「只有价格行一行」—— 非宝箱格全部走这一支，
     * 所以这里缺省时**不许**产生任何位移（见 `model/TerritoryConditionBadge`）。
     * 未解锁（前置没满足 / 还没开）的宝箱格也不传：「仍然只显示锁 icon」。
     */
    readonly conditionChestIcon?: SpriteFrame | null;
    /** 仅条件模式显示银币消耗数值。 */
    readonly caption: string;
    /** 站点状态色。 */
    readonly tint: Color;
    /** 站点角标已停用，调用方传空串。 */
    readonly badge: string;
    /**
     * 已解锁关卡的短编号气泡，缺省不显示。
     *
     * 同一个气泡还有**第二种用法**：固定奖励宝箱的「体力 icon + 消耗数」提示
     * （此时 {@link levelBubbleIcon} 非空，文字就是消耗数，如 `'1'`）。
     */
    readonly levelBubble?: string;
    /**
     * 气泡内**上方的图标**（固定宝箱提示 = 体力 icon + 数量值）。
     *
     * 缺省 / `null` ⇒ 退回纯文字气泡（关卡编号那套，文字居中）；给了图 ⇒ 换成
     * **竖向两行**：icon 在上、数字在下，各自水平居中（位置见 `model/TerritoryChestBubble`，
     * 由 `applyLevelBubbleLayout` 落位）。定稿：宝箱气泡底图换 `frame_04`，
     * 内部按美术稿改成这种上下排版 —— 旧的「图标 + 数字并排」在 77 宽的水滴里放不下。
     */
    readonly levelBubbleIcon?: SpriteFrame | null;
    readonly levelBubbleFrame?: SpriteFrame | null;
    /**
     * **装饰建筑说明气泡**专用的米白底图（2026-12-03，94×45）。
     *
     * 只在 `bubbleText` 那句「点了才弹」的说明气泡上生效；同一棵 `LevelBubble` 子树、
     * 同一套尺寸，换的只有底图与文字颜色（奶白底上白字看不见 ⇒ 改深棕）。
     * 缺省 / `null` ⇒ 说明气泡回落 {@link levelBubbleFrame}（蓝胶囊），不空着。
     */
    readonly decorationBubbleFrame?: SpriteFrame | null;
    /**
     * 未通关 PVP：**左上角玩家卡的头像**（玩家本人头像）居中。
     *
     * 与左上角玩家卡同源：黄色底框 {@link levelBubbleAvatarFrame} + 等级角标
     * {@link levelBubbleLevelFrame}，等级数字见 {@link levelBubbleLevel}。
     */
    readonly levelBubblePortrait?: SpriteFrame | null;
    /** PVP 气泡的黄底头像框（`hud_avatar_frame`，与左上角玩家卡同一张）。 */
    readonly levelBubbleAvatarFrame?: SpriteFrame | null;
    /** PVP 气泡的等级角标底（`hud_level_bg`，与左上角玩家卡同一张）。 */
    readonly levelBubbleLevelFrame?: SpriteFrame | null;
    /** PVP 气泡等级角标上的玩家等级（≤0 不显示角标）。 */
    readonly levelBubbleLevel?: number;
    /**
     * **已通关 PVP** 的问号徽标（2026-11-23 图1）：94×103 蓝底方图 + 74×74 灰盾问号，无文字。
     *
     * 与 {@link levelBubblePortrait} 互斥：头像气泡只给**未通关**，这一支只给**已通关**。
     * 数据层把 `levelBubbleIcon` 直接塞问号图，视图按 `pvpBadge` 走专用版面。
     */
    readonly levelBubblePvpBadge?: boolean;
    /**
     * **预告关卡**的编号气泡。这一格仍是「未解锁」画法（`icon: null` +
     * `isCondition: true`），但气泡要照常显示 ⇒ `renderLevelBubble` 对这一支放宽
     * 「必须有实心建筑 / 不能是条件格」两道门槛。**只有承载格**会传 true
     * （判据在 `TerritoryMapView.stationRenderOf`，整关 footprint 只挂一颗）。
     */
    readonly previewBubble?: boolean;
    /**
     * 预告气泡的**锚点帧** = 35% 虚影用的那张建筑图。
     *
     * `icon` 是 null（不画实心建筑），`applyLevelBubblePosition` 原本按「没有建筑」把
     * 气泡压在格心，会盖住虚影和价格。传这张帧给视图按虚影的可见高抬起，
     * 与 `syncGhosts` / `renderGhost` 用的是同一个 `stationIconOf` 结果。
     */
    readonly levelBubbleAnchorFrame?: SpriteFrame | null;
    /**
     * 气泡文字的**覆盖色**（缺省 = 按底图那套默认色：宝箱深棕 / 编号白）。
     *
     * 目前只有一个用途：体力不够时把宝箱气泡里的消耗数染红（
     * 「体力不足或银币不足时，**对应的**数字 UI 显示红色」）。
     *
     * 每帧都要重新判：`themeLevelBubbleLabel` 每次都会把颜色写回默认值
     * （气泡是同一个 Label 复用，宝箱/编号两套来回切），所以覆盖必须排在它**之后**。
     */
    readonly levelBubbleTextColor?: Color;
    /**
     * 这一格是**章节入口**（地图起始格的章节建筑 + 它头上那颗「章节」气泡）。
     *
     * 需求 点它打开「章节选择」弹窗（原来挂在快速寻敌两侧的三角上）。
     * `site` 为 `null` 时仍向本地图发点击，由地图检查输入锁后派发章节意图。
     */
    readonly chapterEntry?: boolean;
    readonly interactive: boolean;
    readonly isLoading?: boolean;
    /** 隐藏视觉和点击，保留布局。由地图在随机资源格翻转结束后解除。 */
    readonly hidden?: boolean;
}

/** Shared render layers keep identical station materials contiguous for UI batching. */
export interface ITerritoryStationLayers {
    readonly icon: Node;
    readonly caption: Node;
    readonly text: Node;
    readonly badge: Node;
    readonly hit: Node;
}

/**
 * 渲染地图站点，并通过 EventMgr 派发点击意图。
 * 地图按 cellId 复用视图。每次 render 根据当前内容更新显示与点击目标。
 */
@ccclass('TerritoryStationView')
export class TerritoryStationView extends Component {
    @property({ type: Button, group: '节点引用', tooltip: '根节点上的 Button（站点命中区）' })
    button: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Icon：站点图标（主城 / 前哨 / 首领）' })
    iconSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'CaptionBg：未解锁时显示消耗图标，缺少建筑图时作为名称底条' })
    captionSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'CaptionLabel：未解锁时显示消耗数值，缺少建筑图时显示名称' })
    captionLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BadgeLabel：已解锁关卡编号气泡文字' })
    badgeLabel: Label = null!;

    /** `Icon` 的 `UITransform`（面板拖拽绑定，勿 `getComponent`）：固定 128×128，供可见宽度归一。 */
    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'Icon 的 UITransform（128×128）' })
    iconTransform: UITransform = null!;

    /** `CaptionBg`（银币图标）的 `UITransform`：条件格排布读宽（40×40）。 */
    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'CaptionBg 的 UITransform（40×40）' })
    captionIconTransform: UITransform = null!;

    /** `CaptionLabel`（数值）的 `UITransform`：条件模式读实测文本宽（`readConditionValueWidth`）；名称底条模式 92×28。 */
    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'CaptionLabel 的 UITransform（条件格实测文本宽）' })
    captionTextTransform: UITransform = null!;

    /**
     * 关卡编号 / PVP 气泡共用的根节点（prefab 里的 `LevelBubble`）。
     *
     * 三种形态的**内外几何**（头像框 64×64、等级角标 19×19 与左下角落点、11 号角标字）
     * 全部由 prefab 持有；视图只换底图 / 改根节点尺寸 / 切换子层显隐。
     *
     * 与 {@link chestBubbleNode} **互斥**：宝箱提示气泡有独立子树，不会长在这里。
     */
    @property({ type: Node, group: '气泡节点', tooltip: 'LevelBubble：编号 / PVP 气泡根节点' })
    levelBubbleNode: Node = null!;

    /** 气泡根节点的 `UITransform`（运行时按底图刷新 94×45 / 94×103）。 */
    @property({ type: UITransform, group: '气泡节点', tooltip: 'LevelBubble 的 UITransform' })
    levelBubbleTransform: UITransform = null!;

    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubble：气泡底图' })
    levelBubbleSprite: Sprite = null!;

    @property({ type: Button, group: '气泡节点', tooltip: 'LevelBubble：气泡点击按钮' })
    levelBubbleButton: Button = null!;

    /** PVP 头像的黄底框（prefab 固定 64×64，落点 y=4）。 */
    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubbleAvatarFrame：黄底头像框' })
    levelBubbleAvatarFrameSprite: Sprite = null!;

    /** 气泡里的玩家头像 / 已通关问号徽标（PVP 54×54、徽标 74×74，尺寸与落点由视图写）。 */
    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubbleIcon：玩家头像或问号徽标' })
    levelBubbleIconSprite: Sprite = null!;

    @property({ type: UITransform, group: '气泡节点', tooltip: 'LevelBubbleIcon 的 UITransform' })
    levelBubbleIconTransform: UITransform = null!;

    /** PVP 等级角标底图（prefab 固定 19×19，落点左下角）。 */
    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubbleLevelBadge：等级角标底' })
    levelBubbleLevelBadgeSprite: Sprite = null!;

    /** PVP 等级数字（prefab 里 11 号白字 + 1px 黑描边，视图只写字符串与显隐）。 */
    @property({ type: Label, group: '气泡节点', tooltip: 'LevelBubbleLevelLabel：等级数字' })
    levelBubbleLevelLabel: Label = null!;

    /**
     * 固定奖励宝箱的提示气泡（prefab 里的 `ChestBubble`，`frame_04` 77×87 竖向水滴）。
     *
     * **与 {@link levelBubbleNode} 互斥**：同一格只显示其中一棵。
     * 与编号气泡不同，这棵的**内外几何与文字样式全部由 prefab 持有**
     * （根 77×87、icon 36×36 上抬 17、数字 24 号下移 17、深棕 + 1px 深描边），
     * 视图只换底图 / 换体力图标 / 写数字 / 按「体力不足」改色。
     */
    @property({ type: Node, group: '气泡节点', tooltip: 'ChestBubble：宝箱提示气泡根节点（与 LevelBubble 互斥）' })
    chestBubbleNode: Node = null!;

    /** 宝箱气泡根节点的 `UITransform`（prefab 固定 77×87，抬升按它读高度）。 */
    @property({ type: UITransform, group: '气泡节点', tooltip: 'ChestBubble 的 UITransform' })
    chestBubbleTransform: UITransform = null!;

    /** 宝箱气泡底图（水滴无九宫格切边 ⇒ `SIMPLE` 按节点尺寸铺满）。 */
    @property({ type: Sprite, group: '气泡节点', tooltip: 'ChestBubble：水滴底图' })
    chestBubbleSprite: Sprite = null!;

    @property({ type: Button, group: '气泡节点', tooltip: 'ChestBubble：气泡点击按钮' })
    chestBubbleButton: Button = null!;

    /** 宝箱气泡里的体力图标（prefab 固定 36×36，落点 y=17）。 */
    @property({ type: Sprite, group: '气泡节点', tooltip: 'ChestBubbleIcon：体力图标' })
    chestBubbleIconSprite: Sprite = null!;

    /** 宝箱气泡里的消耗数字（prefab 固定 24 号深棕 + 1px 深描边，落点 y=-17）。 */
    @property({ type: Label, group: '气泡节点', tooltip: 'ChestBubbleLabel：体力消耗数字' })
    chestBubbleLabel: Label = null!;

    /** 当前节点代表的站点；点击时读它，不读闭包。起始格为 `null`。 */
    private site: TerritoryStationTarget | null = null;
    /**
     * 这一格是「章节」入口（地图上的章节建筑，以及它头上那颗「章节」气泡）。
     *
     * 需求 章节选择弹窗的打开按钮改成它（原来挂在快速寻敌两侧的三角上）。
     * 它与 `site` 互斥 —— 起始格不属于任何站点（`site === null`），所以点击要走另一条事件。
     */
    private chapterEntry = false;
    /** 起始格 `false`（不可点，不发点击事件）；常规站点 `true`。 */
    private clickable = true;
    private localOffsets: Readonly<{
        icon: Vec3;
        caption: Vec3;
        text: Vec3;
        badge: Vec3;
    }> | null = null;
    private defaultCaptionFrame: SpriteFrame | null = null;
    private defaultCaptionType = Sprite.Type.SLICED;
    /** `CaptionLabel` 的出厂 `overflow`（`initialize` 里抄下来，退出条件模式时要还回去）。 */
    private defaultCaptionOverflow = 0;
    private defaultCaptionTextColor: Color | null = null;
    /** 宝箱气泡数字的 prefab 原色（深棕）；「体力不足」染红后每帧写回它。 */
    private defaultChestBubbleTextColor: Color | null = null;
    /**
     * 体力气泡（`ChestBubble`）常驻摇晃的**累计秒数**，从气泡出现那一刻起 0。
     *
     * 需求 2026-12-03：「涉及体力消耗的气泡按钮增加摇晃动画循环播放，间歇停止 3s」。
     * 曲线在 `framework/ui/IdleShake`（晃 0.3s + 停 3s，自己取模），这里只累加 `dt` ——
     * 气泡收起 / 换格这一拍把时钟归零，重新出现时从 0 号相位起，不会接着上一格的尾巴。
     */
    private chestBubbleShakeClock = 0;
    /** 当前帧加在体力气泡 x 上的偏移（地图像素，静止段恒 `0`）。 */
    private chestBubbleShakeX = 0;
    private isDisposed = false;
    /** 地图格心（`TerritoryMapView.cellCenter` 的返回值）；建筑图标要对着它居中，故存在这里。 */
    private mapX = 0;
    private mapY = 0;
    private mapZ = 0;

    /** 返回当前可见的气泡，供引导层与地块一起计算高亮范围。 */
    getLevelBubbleNode(): Node | null {
        const node = this.chestBubbleNode.active ? this.chestBubbleNode : this.levelBubbleNode;
        if (!node || !node.isValid || !node.activeInHierarchy) return null;
        return node;
    }

    /** 缓存最近一次渲染内容，供宝箱退场结束或气泡抑制解除时立即重绘。 */
    private lastContent: ITerritoryStationRender | null = null;
    /**
     * 宝箱「还没点我」跳动的**纵向偏移**（地图像素，正数向上）。
     *
     * 由 `TerritoryMapView` 每帧推进曲线后写进来（视图不认识曲线，也不持有秒表 ——
     * 一张图上百个站点，每个都挂一根时钟没必要）。
     */
    private chestHintOffsetY = 0;
    /** 跳动期间抑制提示气泡。 */
    private hintBubbleSuppressed = false;
    /** 本帧预告气泡的锚点帧（`renderLevelBubble` 每帧写入；池化复用时不许留上一格的值）。 */
    private levelBubbleAnchorFrame: SpriteFrame | null = null;
    /** `Icon` 节点**未叠加跳动偏移**时的位置（`applyIconPlacement` 写，`writeIconPosition` 加偏移）。 */
    private iconBaseX = 0;
    private iconBaseY = 0;
    private iconBaseZ = 0;
    private spawnOpacity = 1;
    /**
    /**
     * 上一次 `render` 是否走「未解锁条件」分支。
     *
     * `setMapPosition` 每秒对全部站点跑一遍，必须按**同一口径**重新摆位（条件格是「成对居中」，
     * 规则格是 prefab 偏移），所以要记住当前处在哪一支。
     */
    private conditionMode = false;
    /**
     * 「银币图标 + 数字」的**生成缩放系数**（`0 ~ 1` 之外还能过冲，见
     * `view/TerritoryUnlockTransition`）—— 给「未解锁 → 可激活」那 1s 过渡用。
     *
     * 缺省 1 = 完全展开。由 `TerritoryMapView` 每帧经 {@link setConditionSpawnScale} 推进；
     * 视图自己不认识曲线、也不持有秒表（同 `chestHintOffsetY` 那套分工）。
     *
     * 与两个基准缩放是**乘法**关系（`CONDITION_ICON_SCALE × 本值`），不是替换 ——
     * 否则动画结束时会落在错误尺寸上。退出条件模式时强制回 1（见 `render`）：
     * 站点节点池化复用，别把 0.3 倍的缩放带给下一格。
     */
    private conditionSpawnScale = 1;
    /**
     * 条件模式下价格行**之上**的那颗图标节点（`icon_baoxiang`，）。
     *
     * 惰性创建、复用同一个节点（同 `levelBubble` 那套）：不是每个站点格都有它，
     * 而站点节点是**池化复用**的 ⇒ 建一次就够，换格只换帧 / 改显隐。
     *
     * 挂在 `StationCaptionLayer`（= 银币图标的父层）：视觉上压在建筑 / 虚影之上，
     * 又在关卡编号气泡与锁标之下，与价格行同一层。
     */
    private conditionChest: {
        readonly node: Node;
        readonly sprite: Sprite;
        readonly transform: UITransform;
    } | null = null;
    /**
     * 上面那颗宝箱图标的**未缩放**高度（这一格没有宝箱时为 0）。
     *
     * `applyCaptionPlacement` 用它算竖直块的高度；写 0 就等于告诉排版函数「按单行摆」
     * —— 这正是非宝箱格与旧版逐像素一致的原因。
     */
    private conditionChestHeight = 0;

    /**
     * `Icon` 的**基准**缩放 —— `applyIconPlacement` 算出的「可见宽度归一化」系数。
     *
     * 抖动的因子（见 {@link buildingShakeX}）乘在它上面而不是替换它，
     * 所以「归一化」与「抖动」互不干扰：抖完落回的就是这张建筑图该有的尺寸。
     */
    private iconBaseScale = 1;
    /**
     * 建筑表 `buildSize` 的大小倍率（`render` 每帧从 `content.iconScale` 写入，缺省 1）。
     *
     * 乘进 {@link iconBaseScale}（`applyIconScale` 的入参），所以在抖动与归一化之外，
     * 只表达「这个建筑本身该比标准大/小多少」。
     */
    private iconSizeScale = 1;
    /**
     * 这一格是否走**底部对齐**（`render` 每帧从 `content.bottomAnchor` 写入，缺省 `false`）。
     *
     * 与非 `null` 的 `iconSizeScale` 一样：站点节点是池化复用的，**每帧都必须重写** ——
     * 漏写就会让上一格的"底部对齐"留在这一格上（表现为这一格的建筑莫名往上跳）。
     */
    private bottomAnchored = false;
    /**
     * 这一张建筑图再上移多少**地图像素**（`content.iconLift`，见 `model/TerritoryBuildingLift`）。
     *
     * 与 `iconSizeScale` / `bottomAnchored` 同一族：都是 `applyIconPlacement` 的入参，
     * 池化复用时**每帧**从 `content` 写一遍，否则会把上一张图的偏移带给下一格。
     */
    private iconLift = 0;
    /**
     * 当前挂着的**序列帧建筑实例**（`content.seriesPrefab` 实例化而来，父节点 = `Icon`）。
     *
     * `null` = 这一格走静态图。站点节点是池化复用的，所以它跟 `iconSizeScale` / `bottomAnchored`
     * 一样**每帧都要对一遍**：`null → 非 null` 建、`非 null → null` 拆、换了另一份预片体重挂。
     * 挂住不放会让上一格的篝火留在地图上（换格后那张图还在原地烧）。
     */
    private seriesNode: Node | null = null;
    /** 已实例化的预制体来源（判「要不要重建」用；与 `seriesNode` 同生共死）。 */
    private seriesSource: Prefab | null = null;
    /**
     * 点一次播几轮（`content.seriesTapLoops`，`0` = 不响应点击）。
     *
     * 与 {@link seriesNode} 同一条命：实例被拆掉时一起归 0 —— 否则格子上只剩静态图，
     * 却仍然「可点、点了什么都不发生」（`button.interactable` 是按这个数放开的）。
     */
    private seriesTapLoops = 0;
    /**
     * 当前挂着的**宝箱光环实例**（`content.auraPrefab`，父节点 = `Icon`）。
     *
     * 与 {@link seriesNode} 同一套「每帧对一遍」的口径：`null → 非 null` 建、换档重挂、
     * `非 null → null` 拆。区别只在于它**不关** `Icon` 的 `Sprite`（光环是叠层，不是替换）。
     */
    private auraNode: Node | null = null;
    /** 已实例化的光环预制体来源（判「要不要重建」用；与 `auraNode` 同生共死）。 */
    private auraSource: Prefab | null = null;
    /**
     * 这一格**可弹**的说明气泡文案（`content.bubbleText` 经 {@link territoryDecorationBubbleText}
     * 收窄后剩下的部分；`''` = 这一格点了不弹）。
     *
     * 站点格恒 `''`（站点格点击要派发业务事件，见 `handleClick`）。
     */
    private tapBubbleText = '';
    /**
     * 说明气泡「已展示秒数」；`< 0` = 当前没展示。
     *
     * 与 `silverChestPopElapsed` 同一种写法（`-1` 当哨兵）：站点每秒会被重画一次，
     * 用 `0` 当「没展示」会与「刚点开的那一帧」撞车。
     */
    private tapBubbleElapsed = -1;
    /**
     * 建筑生成抖动对缩放的**倍率**（x / y 分开）—— 需求要「先 Y 后 X」两段，所以不能合成一个数。
     *
     * 非抖动期恒 1（写出来的就是纯基准缩放）。曲线真源见 `core/hex/ShakePresentation`
     * （与对局 `ZCHexView.playBuildingShake` 同一条脉冲、同一档 120%）。
     */
    private buildingShakeX = 1;
    private buildingShakeY = 1;
    /**
     * 抖动的「已用时（秒）」；`< 0` = 当前没在抖。
     *
     * 用**负数当停表标记**而不是 `null`：`update` 每帧都要读它，`null` 会多一次判定分支，
     * 且这个类每张地图会有上百个实例（早退分支只做一次数值比较）。
     * 「已用时」是**自己累加 `dt`** 的，不是时间戳 —— 站点视图没有对局那套
     * `presentation.now`，也没必要为了一个 0.24s 的抖动再引一条时钟。
     */
    private buildingShakeElapsed = -1;

    /**
     * 点击抖动（装饰建筑）：**已用时**；`< 0` = 没在抖。
     *
     * 与 `buildingShakeElapsed` 是**两条独立的表**：那条走缩放通道（生成挤压脉冲），
     * 这条走位移通道（`Icon` 的 X 偏移，见 `model/TerritoryTapShake`）。
     * 分开存是因为它们会同时发生 —— 建筑刚生成就被点一下时，两条都要播完，
     * 共用一条表就是后者把前者打断。
     */
    private tapShakeElapsed = -1;
    /** 当前帧的横向偏移（地图像素）；没在抖时恒 `0`，由 `stepTapShake` 逐帧写。 */
    private tapShakeOffsetX = 0;

    /**
     * **引导抖动**（镜头居中的那一格，见 `model/TerritoryGuideShake`）的整块位移。
     *
     * 加在 `mapX / mapY` 之上 ⇒ `applyIconPlacement` / `applyLevelBubblePosition` 的基准
     * 跟着一起走，`applyCaptionPlacement` 读的是已位移的格根 ⇒ 三条摆放链**同一次**搬完
     * （这就是需求里的「整个地块抖动，带着 icon 和数字 UI」）。
     */
    private guideShiftX = 0;
    private guideShiftY = 0;
    /**
     * 引导抖动里「固定格宝箱原地跳」的纵向偏移。
     *
     * 与 {@link chestHintOffsetY}（点被前置宝箱挡住时那条 1.5s 跳动）**各记各的**：
     * 两条通道可以同时发生（引导抖动正在播时玩家又点了一下），共用一个字段就是后者把前者抹掉。
     */
    private guideChestOffsetY = 0;
    /** 引导抖动里「关卡编号气泡」的缩放系数；`1` = 不抖（这条通道此前无人使用）。 */
    private guideBubbleScale = 1;

    /**
     * 「银币宝箱」独立打开动画的**已用时（秒）**；`< 0` = 没在播（与抖动同一套停表标记）。
     *
     * 银币宝箱（`rewardId=1023` / `coinBox` 蓝银箱）不复用卡牌宝箱的
     * `chest_seq_*` 开盖表演，改为让**地图上这颗 icon 自己**放大 → 缩小 → 消失。
     * 曲线真源在 `view/TerritorySilverChestOpen`（纯函数），这里只按帧写缩放。
     */
    private silverChestPopElapsed = -1;
    /**
     * 退场期间的**帧快照**。
     *
     * 领取回包一到，`stationRenderOf` 立刻把这一格的 `icon` 置 `null`（宝箱从地图消失）。
     * 不快照就会「动画还没起手，箱子先没了」。退场期间 `render` 用这张快照顶替 `content.icon`。
     */
    private silverChestPopFrame: SpriteFrame | null = null;
    /** 起播那一刻的 `cellId`：站点节点池化复用，换格必须立刻收掉动画（见 `render`）。 */
    private silverChestPopCellId: number | null = null;
    /** 本帧的 pop 系数，乘进 `Icon` 的基准缩放（非退场期恒 1）。 */
    private silverChestPopScale = 1;

    /** 缓存生成淡入所需的视觉节点透明度组件，首次淡入时创建。 */
    private spawnOpacities: UIOpacity[] | null = null;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.handleClick, this);
        this.levelBubbleButton.node.on(Button.EventType.CLICK, this.handleClick, this);
        this.chestBubbleButton.node.on(Button.EventType.CLICK, this.handleClick, this);
    }

    /** 将命中区与视觉节点挂到地图共享层。虚影视图传入 `clickable = false`。 */
    initialize(layers: ITerritoryStationLayers, clickable = true): void {
        this.clickable = clickable;
        if (this.isDisposed) return;
        this.localOffsets = {
            icon: this.iconSprite.node.position.clone(),
            caption: this.captionSprite.node.position.clone(),
            text: this.captionLabel.node.position.clone(),
            badge: this.badgeLabel.node.position.clone(),
        };
        this.defaultCaptionFrame = this.captionSprite.spriteFrame;
        this.defaultCaptionType = this.captionSprite.type;
        this.defaultCaptionOverflow = this.captionLabel.overflow;
        this.defaultCaptionTextColor = this.captionLabel.color.clone();
        // 体力充足时恢复 prefab 上的宝箱气泡文字色。
        this.defaultChestBubbleTextColor = this.chestBubbleLabel.color.clone();
        this.node.setParent(layers.hit);
        this.iconSprite.node.setParent(layers.icon);
        this.captionSprite.node.setParent(layers.caption);
        this.captionLabel.node.setParent(layers.text);
        // 两棵气泡整体移入角标层，子节点的绘制顺序由 prefab 决定。
        this.levelBubbleNode.setParent(layers.badge);
        this.chestBubbleNode.setParent(layers.badge);
        this.badgeLabel.node.setParent(this.levelBubbleNode);
    }

    setMapPosition(x: number, y: number, z = 0): void {
        this.mapX = x;
        this.mapY = y;
        this.mapZ = z;
        // 格根位置走唯一出口：引导抖动期间它会把 `guideShift` 一起加上，
        // 这里再直接 `setPosition` 一次就是把偏移抹掉（每秒 `syncStations` 都会来一遍）。
        this.writeStationPosition();
        const offsets = this.localOffsets;
        if (!offsets) return;
        this.applyIconPlacement();
        this.applyCaptionPlacement();
        // 气泡根一直存在（prefab 子树），也要跟站点一起摆，池化复用别留上一格的位置。
        this.applyLevelBubblePosition();
    }

    /**
     * 格根（命中区）位置的**唯一出口**：基准 + 引导抖动位移。
     *
     * 同值不写：`update` 每帧都在推引导抖动，不判等会让整层每帧标脏。
     */
    private writeStationPosition(): void {
        const node = this.node;
        if (!node || !node.isValid) return;
        const x = this.mapX + this.guideShiftX;
        const y = this.mapY + this.guideShiftY;
        const current = node.position;
        if (current && current.x === x && current.y === y && current.z === this.mapZ) return;
        node.setPosition(x, y, this.mapZ);
    }

    /**
     * 引导抖动：**整块**位移（随机格）。
     *
     * 一次搬齐四样东西：格根（命中区）、`Icon`、编号/价格气泡、宝箱图标 —— 因为它们的基准
     * 分别读「格根位置」与 `mapX/mapY`，两条来源都在这里更新，不需要逐个节点写偏移。
     * 非法值（NaN）按 0 处理：写进坐标就是整格消失，而且零报错。
     */
    setGuideShift(x: number, y: number): void {
        if (this.isDisposed) return;
        const nextX = Number.isFinite(x) ? x : 0;
        const nextY = Number.isFinite(y) ? y : 0;
        if (this.guideShiftX === nextX && this.guideShiftY === nextY) return;
        this.guideShiftX = nextX;
        this.guideShiftY = nextY;
        this.writeStationPosition();
        if (!this.localOffsets) return;
        this.applyIconPlacement();
        this.applyCaptionPlacement();
        this.applyLevelBubblePosition();
    }

    /**
     * 引导抖动：关卡编号气泡的**缩放**（未通过关卡那一档）。
     *
     * 只写 `LevelBubble` 根节点：这棵子树此前没有任何缩放通道
     * （视图只写它的 `active` / 底图 / 图标尺寸），所以不会与别的曲线抢同一个属性。
     */
    setGuideBubbleScale(scale: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(scale) && scale > 0 ? scale : 1;
        // 先确认节点在，再落存档值：反过来的话「节点此刻不在 ⇒ 值已改成 1.08」会让下次同值早退，
        // 缩放永远补不上（气泡根是 prefab 子树，正常不会缺，但池化重建时会短暂为空）。
        const node = this.levelBubbleNode;
        if (!node || !node.isValid) return;
        if (this.guideBubbleScale === next) return;
        this.guideBubbleScale = next;
        const current = node.scale;
        if (current && current.x === next && current.y === next) return;
        node.setScale(next, next, 1);
    }

    /** 引导抖动：固定格宝箱的原地跳（只走 Y，见 `model/TerritoryGuideShake`）。 */
    setGuideChestOffsetY(offsetY: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(offsetY) ? offsetY : 0;
        if (this.guideChestOffsetY === next) return;
        this.guideChestOffsetY = next;
        this.writeIconPosition();
    }

    /**
     * 用 0 到 1 的透明度淡入本站点。透明度写入各视觉节点，避免影响共享层里的其他站点。
     * render 单独维护显隐，因此刷新不会重置淡入进度。
     */
    setSpawnOpacity(value: number): void {
        if (this.isDisposed) return;
        const raw = Number.isFinite(value) ? value : 1;
        const target = Math.round((raw > 1 ? 1 : raw < 0 ? 0 : raw) * 255);
        this.spawnOpacity = target / 255;
        const nodes = [
            this.iconSprite.node,
            this.captionSprite.node,
            this.captionLabel.node,
            this.levelBubbleNode,
            this.chestBubbleNode,
            // 宝箱图标惰性建 ⇒ 建的时候会把 `spawnOpacities` 置空重建，顺序不能挪到后面。
            ...(this.conditionChest ? [this.conditionChest.node] : []),
            // 序列帧建筑（篝火）实例同理：建 / 拆都会置空缓存（见 `applySeriesVisual`）。
            ...(this.seriesNode && this.seriesNode.isValid ? [this.seriesNode] : []),
            // 宝箱光环实例同理（见 `applyChestAura`）。
            ...(this.auraNode && this.auraNode.isValid ? [this.auraNode] : []),
        ];
        if (!this.spawnOpacities) {
            const opacities: UIOpacity[] = [];
            for (let i = 0; i < nodes.length; i += 1) {
                const node = nodes[i];
                opacities.push(node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity));
            }
            this.spawnOpacities = opacities;
        }
        for (const opacity of this.spawnOpacities) {
            if (opacity.opacity !== target) opacity.opacity = target;
        }
    }

    /**
     * 「建筑虚影」透明度（`0 ~ 1`，只写 `Icon` 节点）—— 给**提前披露**关卡的虚影视图用。
     *
     * `未解锁 = 地块 + 锁 + 虚影`、`可激活 = 虚影 + 价格`、`已激活 = 实心建筑`，
     * 虚影恒为 **35%**；已激活那一下 0.2s 淡出（底下那层实心建筑自有生成淡入，合成即「淡入」）。
     *
     * 与 {@link setSpawnOpacity} 分工，互不覆盖：
     * · 那个是**生成动画**的逐帧整站淡入，每帧被 `hexSpawn` 回调重写，管四个节点；
     * · 这个只管 `Icon` 一颗，且只作用在**独立的虚影视图**上 —— 虚影视图不在 `stationViews`
     * 里，永远收不到生成回调，所以两者不会抢同一个 `UIOpacity`。
     */
    setGhostOpacity(value: number): void {
        if (this.isDisposed) return;
        const node = this.iconSprite.node;
        const opacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
        const raw = Number.isFinite(value) ? value : 1;
        const target = Math.round((raw > 1 ? 1 : raw < 0 ? 0 : raw) * 255);
        if (opacity.opacity !== target) opacity.opacity = target;
    }

    /**
     * 「银币图标 + 数字」的**生成缩放**（`0 ~ 1.15 ~ 1`，见 `view/TerritoryUnlockTransition`）。
     *
     * 「银币和数字 UI 生成动画，总时间 1s」—— 与锁那 1s **同时起手**。
     *
     * 两颗节点的**位置**是按实测文本宽算出来的（见
     * `applyCaptionPlacement`），改透明度只会淡入、读不出"生成"；而绕各自中心缩放
     * 不动排版，也不会撞上 `setSpawnOpacity` 的语义（那个是"地块还在长"的半透明态）。
     *
     * 只在条件模式生效：非条件模式的这两颗节点是**名称底条**，缩放由
     * `applyCaptionPlacement` 钉死成 1（那里会先把系数写回 1，见 `render`）。
     * 位置**不跟着缩**：两颗各自绕中心长大，合起来的观感就是"整条价格从中间长出来"；
     * 按缩放后的宽度重排位置反而会让它在放大时左右乱窜。
     */
    setConditionSpawnScale(scale: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(scale) && scale > 0 ? scale : 0;
        if (this.conditionSpawnScale === next) return;
        this.conditionSpawnScale = next;
        if (!this.conditionMode) return;
        this.applyCaptionScale(this.captionSprite.node, CONDITION_ICON_SCALE * next);
        this.applyCaptionScale(this.captionLabel.node, CONDITION_VALUE_SCALE * next);
        // 宝箱图标同属这块条件标注 ⇒ 一起"生成"，基准缩放是 0.95（不是 1）。
        const chest = this.conditionChest;
        if (chest) this.applyCaptionScale(chest.node, TERRITORY_CONDITION_CHEST_SCALE * next);
    }

    /**
     * 计算建筑图标的缩放与落点，setMapPosition 与 render 共用。
     *
     * 按 trim 后可见宽度反算缩放，使不同画布尺寸的建筑显示宽度一致；
     * 再用 frame.offset 抵消美术留白造成的可见中心偏移。
     */
    private applyIconPlacement(): void {
        const offsets = this.localOffsets;
        const frame = this.iconSprite.spriteFrame;
        if (!offsets) return;
        const nodeSize = this.iconTransform.contentSize;
        if (!(nodeSize.width > 0) || !(nodeSize.height > 0)) {
            this.setIconBase(
                this.mapX + this.guideShiftX + offsets.icon.x,
                this.mapY + this.guideShiftY + offsets.icon.y + this.iconLift,
                this.mapZ + offsets.icon.z,
            );
            return;
        }
        const canvas = frame?.originalSize;
        const trimmed = frame?.rect;
        // 帧缺失 / 画布或 trim 区尺寸非法（0）时，退回「只摆位置、不缩放」，不产出 NaN。
        if (!frame || !canvas || !trimmed || !(canvas.width > 0) || !(trimmed.width > 0)) {
            this.applyIconScale(1);
            this.setIconBase(
                this.mapX + this.guideShiftX + offsets.icon.x,
                this.mapY + this.guideShiftY + offsets.icon.y + this.iconLift,
                this.mapZ + offsets.icon.z,
            );
            return;
        }
        const canvasScaleX = nodeSize.width / canvas.width;
        const canvasScaleY = nodeSize.height / canvas.height;
        const visibleWidth = trimmed.width * canvasScaleX;
        // 归一系数（所有建筑可见宽一致）× `buildSize`（表里「模型大小」，这张图本身的体量倍率）。
        // 两者相乘：`buildSize = 1` 时与旧行为逐像素一致，>1 变大、<1 变小。
        const scale = (visibleWidth > 0 ? BUILDING_VISIBLE_WIDTH / visibleWidth : 1) * this.iconSizeScale;
        // 抵消 trim 偏移：可见区中心 = 节点中心 + offset * canvasScale * k
        const shiftX = frame.offset.x * canvasScaleX * scale;
        const shiftY = frame.offset.y * canvasScaleY * scale;
        // 底部对齐那一档：把可见区**整体上抬半个可见高** ⇒ 可见底边从"格心下方半步"变成"正好落在格心"。
        // 推导：可见中心原本被摆在格心，底边就在 格心 − 可见高/2；
        // 要让底边 = 格心，节点得再上抬 可见高/2（缩放后）。
        // 再减 `TERRITORY_BOTTOM_ANCHOR_DROP_PX`（4px 影子补偿 + 10px + 4px = 18px）：
        // 三笔都是地图像素，不乘 scale / buildSize。
        const visibleHeight = trimmed.height * canvasScaleY;
        const anchorLiftY = this.bottomAnchored
            ? visibleHeight * scale * 0.5 - TERRITORY_BOTTOM_ANCHOR_DROP_PX
            : 0;
        // 逐图微调（`model/TerritoryBuildingLift`）：**地图像素**，与 `anchorLiftY` 里的 18px 同一把尺子，
        // 直接加在最后、不乘 `scale` / `iconSizeScale` —— 策划量的是屏上像素，乘了就不是他量的那个数。
        const iconLiftY = this.iconLift;
        this.applyIconScale(scale);
        this.setIconBase(
            this.mapX + this.guideShiftX + offsets.icon.x - shiftX,
            this.mapY + this.guideShiftY + offsets.icon.y - shiftY + anchorLiftY + iconLiftY,
            this.mapZ + offsets.icon.z,
        );
    }

    /**
     * 写 `Icon` 的**基准**缩放（`applyIconPlacement` 的唯一出口，与它的位置写入同源）。
     *
     * 这里只**记账**，真正落到节点的是 {@link writeIconScale} —— 最终写进去的是
     * `基准 × 抖动因子`。拆成两步是因为抖动因子按帧变、基准只在换帧 / 摆位时变，
     * 两条路径都要能各自触发一次写入。
     */
    /**
     * 记录 `Icon` 的**基准位置**并落到节点上（跳动偏移叠在基准之上）。
     *
     * 这是 `Icon` 位置的**唯一出口**：`applyIconPlacement` 的三条分支只负责算出基准，
     * 真正 `setPosition` 只在这里发生 —— 否则跳动期间随便一次重排位（每秒都会来一次）
     * 就会把偏移抹掉，表现为「宝箱跳一下、被刷新一按就停在地上」。
     */
    private setIconBase(x: number, y: number, z: number): void {
        this.iconBaseX = x;
        this.iconBaseY = y;
        this.iconBaseZ = z;
        this.writeIconPosition();
    }

    /** 基准位置 + 跳动偏移 ⇒ 节点位置（同值不写，避免整层标脏）。 */
    private writeIconPosition(): void {
        const node = this.iconSprite.node;
        // 三个独立偏移，互不覆盖：银币宝箱的跳动（Y，`chestHintOffsetY`）× 点击抖动（X）
        // × 引导抖动的宝箱原地跳（Y，`guideChestOffsetY`）。
        // 位移抖动加在**基准**上，基准本身由 `setIconBase` 管 ⇒ 抖完不需要「补一帧归位」。
        const x = this.iconBaseX + this.tapShakeOffsetX;
        const y = this.iconBaseY + this.chestHintOffsetY + this.guideChestOffsetY;
        const current = node.position;
        if (current && current.x === x && current.y === y && current.z === this.iconBaseZ) return;
        node.setPosition(x, y, this.iconBaseZ);
    }

    /**
     * 宝箱「还没点我」的跳动偏移（第 3 条）—— 由 `TerritoryMapView` 每帧推。
     *
     * 曲线在 `model/TerritoryChestHint.territoryChestHintBounceOffset`（纯函数、可单测），
     * 视图只负责把这一帧的偏移写到节点上。非法值（NaN）按 0 处理：写进坐标就是整只宝箱消失，
     * 而且零报错。
     */
    setChestHintOffset(offsetY: number): void {
        const next = Number.isFinite(offsetY) ? offsetY : 0;
        if (this.chestHintOffsetY === next) return;
        this.chestHintOffsetY = next;
        this.writeIconPosition();
    }

    /**
     * 跳动期间**隐藏提示气泡**（第 3 条：「播放动画时隐藏宝箱的提示气泡」）。
     *
     * 必须走开关而不是直接把气泡 `node.active = false`：站点每秒会被 `syncStations` 重画一次，
     * 直接关节点会在下一轮刷新时被**重新打开**（动画还在播，气泡却回来了）。
     */
    setHintBubbleSuppressed(suppressed: boolean): void {
        if (this.hintBubbleSuppressed === suppressed) return;
        this.hintBubbleSuppressed = suppressed;
        if (this.lastContent) this.renderLevelBubble(this.lastContent);
    }

    private applyIconScale(scale: number): void {
        this.iconBaseScale = scale;
        this.writeIconScale();
    }

    /**
     * 把「基准缩放 × 抖动因子」写进 `Icon` 节点（**唯一落到引擎的出口**）。
     */
    private writeIconScale(): void {
        const node = this.iconSprite.node;
        // 三个独立因子，互不覆盖：归一基准 × 建筑生成抖动 × 银币宝箱退场 pop。
        // pop 只在这里落节点，退场期间 `render` 每来一次都会重算一遍，系数不会丢。
        const pop = this.silverChestPopScale;
        const scaleX = this.iconBaseScale * this.buildingShakeX * pop;
        const scaleY = this.iconBaseScale * this.buildingShakeY * pop;
        // 同值不写：站点每秒刷新一次，避免把整棵 layer 标脏（领地滑动的性能口径）。
        const current = node.scale;
        if (current && current.x === scaleX && current.y === scaleY) return;
        node.setScale(scaleX, scaleY, 1);
    }

    /**
     * 登记一次**建筑生成抖动**（row14：「建筑生成增加**类似战斗系统**的
     * 建筑抖动效果」）。
     *
     * 与对局 `ZCHexView.playBuildingShake` 是**同一条脉冲**（`core/hex/ShakePresentation`）、
     * 同一档拉伸量 `BUILDING_SHAKE_STRETCH`（120%）—— 区别只在推进方式：
     * 对局由渲染世界每帧调 `advanceBuildingShake(now)`（对局的静态渲染是 0.15s 节流，
     * 播不出 0.24s 的抖动），这里由本组件自己的 `update(dt)` 推进（站点视图本来就是每帧的）。
     *
     * 只记起点 + 清因子；曲线与推进都在 `update` 里，不建 tween。
     * **起点重置为 0 号相位**：连续两次触发离得近时，后一次要从头播，不能接着上一段的尾巴
     * （与对局那句「起点重置为 1 号相位」同义）。
     */
    playBuildingShake(): void {
        this.buildingShakeElapsed = 0;
        this.buildingShakeX = 1;
        this.buildingShakeY = 1;
    }

    /**
     * 起播「**银币宝箱**」的独立打开动画（icon 放大 → 缩小 → 消失，）。
     *
     * 必须**在领取回包重绘之前**调：回包一到 `stationRenderOf` 就把 `icon` 置 `null`，
     * 这里会快照当前帧，退场期间 `render` 用快照顶替 `content.icon`，动画才有东西可缩。
     *
     * @returns `false` = 这一刻没有可播的宝箱图（视图还没建 / 已销毁 / 格子已空）。
     * 调用方只把它当「表演没播起来」，**奖励结算绝不能挂在这个返回值上**。
     */
    playSilverChestIconPop(): boolean {
        if (this.isDisposed) return false;
        const frame = this.iconSprite.spriteFrame;
        const cellId = this.site ? this.site.cellId : null;
        // 没有宝箱图 / 这一格还没绑 `cellId`（单测桩 / 站点刚建）⇒ 不演，也不留半套状态。
        if (!frame || !Number.isFinite(cellId)) return false;
        this.silverChestPopFrame = frame;
        this.silverChestPopCellId = cellId;
        this.silverChestPopElapsed = 0;
        this.silverChestPopScale = territorySilverChestIconPop(0);
        this.writeIconScale();
        return true;
    }

    /**
     * 逐帧推进建筑抖动 + 银币宝箱退场。两条秒表各自独立，共用一次 `isDisposed` 早退
     * （一张地图上百个站点，没在播时总开销只是一次判断 + 两次数值比较）。
     *
     * 播完都**显式复位**到 1：否则节点会停在拉长 / 缩到 0 的姿态 —— 没有别的地方会把它改回来，
     * 池化复用时会把 0 尺寸带给下一格。
     */
    update(deltaTime: number): void {
        // 回收先于根节点销毁，停止更新以免继续写入已释放的视觉节点。
        if (this.isDisposed) return;
        this.stepTapBubble(deltaTime);
        this.stepTapShake(deltaTime);
        this.stepChestBubbleShake(deltaTime);
        this.stepSilverChestPop(deltaTime);
        if (this.buildingShakeElapsed < 0) return;
        const elapsed = this.buildingShakeElapsed + deltaTime;
        if (elapsed >= SPAWN_SHAKE_TOTAL_SECONDS) {
            this.buildingShakeElapsed = -1;
            this.buildingShakeX = 1;
            this.buildingShakeY = 1;
            this.writeIconScale();
            return;
        }
        this.buildingShakeElapsed = elapsed;
        this.buildingShakeX = spawnShakeScaleX(elapsed, BUILDING_SHAKE_STRETCH);
        this.buildingShakeY = spawnShakeScaleY(elapsed, BUILDING_SHAKE_STRETCH);
        this.writeIconScale();
    }

    /** 银币宝箱退场的逐帧推进；没在播时一次数值比较就早退。 */
    private stepSilverChestPop(deltaTime: number): void {
        if (this.silverChestPopElapsed < 0) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = this.silverChestPopElapsed + step;
        if (elapsed >= TERRITORY_SILVER_CHEST_POP_SECONDS) {
            // 先停表再重绘：顺序反了 `render` 又会把快照帧贴回去，节点永远收不掉。
            this.resetSilverChestPop();
            // 最后一帧的 `content.icon` 已是 `null`（已领取）⇒ 这次重绘才是真正让宝箱消失。
            if (this.lastContent) this.render(this.lastContent);
            return;
        }
        this.silverChestPopElapsed = elapsed;
        this.silverChestPopScale = territorySilverChestIconPop(elapsed);
        this.writeIconScale();
    }

    /** pop 停表 + 复位（播完 / 换格 / 销毁共用）。只清数值，节点由随后那次 `render` 写回。 */
    private resetSilverChestPop(): void {
        this.silverChestPopElapsed = -1;
        this.silverChestPopFrame = null;
        this.silverChestPopCellId = null;
        this.silverChestPopScale = 1;
    }

    /**
     * 未解锁格银币图标与数值的成对排布，render 与 setMapPosition 共用。
     *
     * 按实测文本宽计算总宽并绕格心居中，间距取 CONDITION_GAP；
     * CaptionLabel 使用 overflow NONE，量宽与摆位必须在同一帧完成。
     * 站点节点池化复用，退出条件模式时需还原 overflow 与两个缩放。
     */
    private applyCaptionPlacement(): void {
        const offsets = this.localOffsets;
        if (!offsets) return;
        const isCondition = this.conditionMode;
        const { x, y, z } = this.node.position;
        // 条件格的宽度依赖「盒子随文本自适应」，其余分支回到 prefab 的固定框。
        const overflow = isCondition ? Label.Overflow.NONE : this.defaultCaptionOverflow;
        if (this.captionLabel.overflow !== overflow) this.captionLabel.overflow = overflow;
        if (!isCondition) {
            // 退出条件模式 ⇒「生成缩放」一并归位：站点节点池化复用，留着 0.3 倍会把
            // 下一格的**名称底条**画小（这句同时兜住 `setMapPosition` 与 `render` 两个调用方）。
            this.conditionSpawnScale = 1;
            this.applyCaptionScale(this.captionSprite.node, 1);
            this.applyCaptionScale(this.captionLabel.node, 1);
            this.applyNodePosition(this.captionSprite.node, x + offsets.caption.x, y + offsets.caption.y, z + offsets.caption.z);
            this.applyNodePosition(this.captionLabel.node, x + offsets.text.x, y + offsets.text.y, z + offsets.text.z);
            return;
        }
        const iconWidth = this.readCaptionIconWidth() * CONDITION_ICON_SCALE;
        const iconHeight = this.readCaptionIconHeight() * CONDITION_ICON_SCALE;
        this.refreshCaptionTextLayout();
        const valueWidth = this.readConditionValueWidth() * CONDITION_VALUE_SCALE;
        const total = iconWidth + CONDITION_GAP + valueWidth;
        // 有宝箱图标 ⇒ **两行**（宝箱在上、价格行在下）合成一块、整块在格心居中；
        // 没有 ⇒ `rowY = 0`，与旧版逐像素一致（公式与理由见 `model/TerritoryConditionBadge`）。
        // 宝箱高度要乘显示缩放（0.95）再进排版：`conditionChestHeight` 存的是**未缩放**高，
        // 与价格行「未缩放 40 × 0.85」是同一条口径，两行才按同一把尺子算块高。
        const chestHeight = this.conditionChestHeight > 0
            ? this.conditionChestHeight * TERRITORY_CONDITION_CHEST_SCALE
            : 0;
        const block = territoryConditionBlockLayout(iconHeight, chestHeight);
        // 「生成缩放」乘在两个基准上（见 `conditionSpawnScale`）：1 = 完全展开，0 = 还没长出来。
        // 只有缩放乘、`total` 不乘 —— 位置永远按**展开后**的宽度摆，动画期间不动版。
        const spawn = this.conditionSpawnScale;
        this.applyCaptionScale(this.captionSprite.node, CONDITION_ICON_SCALE * spawn);
        this.applyCaptionScale(this.captionLabel.node, CONDITION_VALUE_SCALE * spawn);
        const rowY = y + block.rowY;
        this.applyNodePosition(this.captionSprite.node, x - total / 2 + iconWidth / 2, rowY, z + offsets.caption.z);
        this.applyNodePosition(this.captionLabel.node, x + total / 2 - valueWidth / 2, rowY, z + offsets.text.z);
        const chest = this.conditionChest;
        if (chest && block.chestY !== 0 && chest.node.active) {
            this.applyCaptionScale(chest.node, TERRITORY_CONDITION_CHEST_SCALE * spawn);
            this.applyNodePosition(chest.node, x, y + block.chestY, z + offsets.caption.z);
        }
    }

    /**
     * 同一帧把 Label 的文本布局**逼出来**，好让 `contentSize` 当场变成实测文本尺寸。
     *
     * 不这么做的话，`overflow = NONE` 下的 `contentSize` 要等下一帧才刷新 ⇒ 第一次
     * `render` 的那一帧量到的是**出厂宽 92**（这正是 `CONDITION_VALUE_WIDTH_MAX` 要挡的东西）。
     * 量宽必须和位置同帧，否则「按 A 宽度摆、按 B 宽度画」会让间距偏掉。
     *
     * 防御式调用（方法存在 + 可选调用）：`territory-station-batching` 的 `FakeLabel` 桩上没有它；
     * 就算引擎版本把它变成 no-op，也只影响**第一帧** —— `readConditionValueWidth` 会退回
     * 按位数估的宽度（误差 1px 内），下一帧自动用真实宽重算。
     */
    private refreshCaptionTextLayout(): void {
        const update = this.captionLabel.updateRenderData;
        if (typeof update !== 'function') return;
        update.call(this.captionLabel, true);
    }

    /**
     * 银币图标节点**未缩放**时的可见宽（`CaptionBg` 的 `contentSize.width`，prefab 里是 40）。
     *
     * `CaptionBg` 是 `sizeMode = CUSTOM(0)` + 条件模式下 `type = SIMPLE` ⇒ 引擎把整帧铺满节点
     * ⇒ **节点宽就是可见宽**（与 `Icon` 那套「画布尺寸决定系数」不同，这里没有 trim 偏移问题）。
     */
    private readCaptionIconWidth(): number {
        const width = this.captionIconTransform.contentSize.width;
        return width > 0 ? width : CONDITION_ICON_WIDTH_FALLBACK;
    }

    /**
     * 银币图标节点**未缩放**时的高（`CaptionBg` 的 `contentSize.height`，prefab 里 40×40）。
     *
     * 只给「宝箱 + 价格」两行排版的竖直块算高度用（见 `model/TerritoryConditionBadge`）。
     * `CaptionBg` 是 `CUSTOM` + `SIMPLE` ⇒ 节点高就是可见高，没有 trim 偏移问题；
     * 量不到（单测桩 / 还没绑定）时按出厂 40 兜底，与宽度兜底同值。
     */
    private readCaptionIconHeight(): number {
        const height = this.captionIconTransform.contentSize.height;
        return height > 0 ? height : CONDITION_ICON_WIDTH_FALLBACK;
    }

    /**
     * 数值 Label 的**实测文本宽**（未乘缩放）。
     *
     * 判据见 `CONDITION_VALUE_WIDTH_MAX`：读到的宽 ≥ 92（prefab 出厂宽）说明引擎还没量过
     * 这一帧 ⇒ 按**位数**估（`CONDITION_DIGIT_WIDTH`）。空串也要给正值，否则总宽会把图标
     * 推到格心右边去（那时文字本身是隐藏的，位置无所谓，但别产出退化几何）。
     */
    private readConditionValueWidth(): number {
        const measured = this.captionTextTransform.contentSize.width;
        if (measured > 0 && measured <= CONDITION_VALUE_WIDTH_MAX) return measured;
        return Math.max(1, this.captionLabel.string.length) * CONDITION_DIGIT_WIDTH;
    }

    /**
     * 写条件格两个节点的缩放（**唯一写入口**，与 `applyIconScale` 同款节流）。
     */
    private applyCaptionScale(node: Node, scale: number): void {
        const current = node.scale;
        if (current && current.x === scale && current.y === scale) return;
        node.setScale(scale, scale, 1);
    }

    /**
     * 写节点的空间位置（带节流，坐标未变时不触发引擎 transform 脏标记）。
     */
    private applyNodePosition(node: Node, x: number, y: number, z: number): void {
        const p = node.position;
        if (p && p.x === x && p.y === y && p.z === z) return;
        node.setPosition(x, y, z);
    }

    private hideConditionChest(): void {
        if (this.conditionChest && this.conditionChest.node.active) this.conditionChest.node.active = false;
        this.conditionChestHeight = 0;
    }

    /**
     * 落条件模式上方那颗**宝箱图标**的帧与显隐，并记下它的高度给排布用。
     *
     * `fixedResource` 格处于**可激活**状态时，除了银币 icon + 数字，上面再加一颗
     * `icon_baoxiang`；**未解锁（只显示锁）时不画**（那时 `isCondition = false`，`visible` 直接是 false）。
     *
     * @param frame `null` = 这一格不该有宝箱图标（非宝箱格 / 锁着 / 加载中）
     * @param visible 状态上该不该显示（与 `captionSprite` / `captionLabel` 同一条判据）
     *
     * 帧尺寸变化要**每帧**对一遍：站点节点池化复用，上一格留下的 58×45 不能带给下一个站点。
     * `conditionChestHeight` 写的是**未缩放**高：生成缩放由 `applyCaptionPlacement` 单独乘，
     * 若把缩放后的高写进来，两行块会在动画期间自己变高变矮（版式抖）。
     */
    private applyConditionChest(frame: SpriteFrame | null, visible: boolean): void {
        if (this.isDisposed) return;
        if (!visible || !frame) {
            this.hideConditionChest();
            return;
        }
        // 取不到原始尺寸（桩 / 坏图）⇒ 当没有这张图，宁可少一颗也不能让排版按 0 高算。
        const size = frame.originalSize as { readonly width?: number; readonly height?: number } | undefined;
        const width = size && Number.isFinite(size.width) ? size.width! : 0;
        const height = size && Number.isFinite(size.height) ? size.height! : 0;
        if (width <= 0 || height <= 0) {
            this.hideConditionChest();
            return;
        }
        let chest = this.conditionChest;
        if (!chest) {
            const parent = this.captionSprite.node.parent;
            if (!parent) {
                this.hideConditionChest();
                return;
            }
            const node = new Node('ConditionChest');
            node.layer = this.captionSprite.node.layer;
            const transform = node.addComponent(UITransform);
            node.setParent(parent);
            const sprite = node.addComponent(Sprite);
            // 与 `levelBubble` 同一套：整帧铺满节点（`CUSTOM` + `trim = false`），
            // `icon_baoxiang` 是 58×45 的成品图，没有九宫格切边。
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.color = Color.WHITE;
            chest = { node, sprite, transform };
            this.conditionChest = chest;
            // 多了一个要跟着淡入的视觉节点 ⇒ 重建 `setSpawnOpacity` 的缓存（它只建一次）。
            this.spawnOpacities = null;
        }
        if (chest.sprite.spriteFrame !== frame) chest.sprite.spriteFrame = frame;
        const current = chest.transform.contentSize;
        if (current.width !== width || current.height !== height) chest.transform.setContentSize(width, height);
        chest.node.active = true;
        this.conditionChestHeight = height;
    }

    render(content: ITerritoryStationRender): void {
        const offsets = this.localOffsets;
        const defaultTextColor = this.defaultCaptionTextColor;
        if (!offsets || !defaultTextColor) throw new Error('TerritoryStationView 尚未初始化');
        const isCondition = content.isCondition === true;
        const isLoading = content.isLoading === true;
        // 视觉节点挂在共享层，隐藏整站时需分别更新视觉节点和命中区。
        const isHidden = content.hidden === true;
        this.site = content.site;
        // 池化复用：银币宝箱的 pop 还没播完，节点已被借给别的格 ⇒ 立刻停表，
        // 否则下一格会凭空闪出一只不属于它的宝箱（与「抖动 / 生成缩放归位」同一族约束）。
        const contentCellId = content.site ? content.site.cellId : null;
        if (this.silverChestPopCellId !== null && contentCellId !== this.silverChestPopCellId) {
            this.resetSilverChestPop();
        }
        // 每帧都写：站点节点是池化复用的，不写就会带着上一格的"能点进章节"或反过来。
        this.chapterEntry = content.chapterEntry === true;
        this.lastContent = content;
        this.conditionMode = isCondition;
        // `buildSize` 必须在 `applyIconPlacement` 之前写进来 —— 它是归一系数的第二个因子。
        this.iconSizeScale = content.iconScale && content.iconScale > 0 ? content.iconScale : 1;
        // 同上：底部对齐也是 `applyIconPlacement` 的入参，晚写就晚一帧（池化复用时是"用上一格的口径"）。
        this.bottomAnchored = content.bottomAnchor === true;
        // 同上：逐图纵向微调也是 `applyIconPlacement` 的入参，晚写就晚一帧。
        const rawLift = Number(content.iconLift);
        this.iconLift = Number.isFinite(rawLift) ? rawLift : 0;
        // 银币宝箱退场期间用**帧快照**顶替 `content.icon`：领取回包一到，
        // `stationRenderOf` 就把这格的 icon 置 `null`（claimed ⇒ 宝箱从地图消失），
        // 不顶替的话动画还没起手箱子就已经没了。非退场期 `popFrame` 恒 null ⇒ 逐像素同旧版。
        const popFrame = this.silverChestPopElapsed >= 0 ? this.silverChestPopFrame : null;
        this.setIcon(popFrame ?? content.icon);
        // 序列帧建筑（篝火）：静态帧刚刚写完再决定挂不挂实例 —— 判据就是**有没有静态帧**：
        // 没有帧就代表这一格不该有建筑（未解锁 / 查不到图），连预制体也不许出场
        // （既没有帧当几何尺子，篝火会以错尺寸烧在一块锁着的地上）。
        const seriesPrefab = this.iconSprite.spriteFrame !== null ? content.seriesPrefab ?? null : null;
        this.applySeriesVisual(seriesPrefab);
        // 点播轮数跟实例走：没实例（预制体加载失败 / 未解锁）就不该可点。
        // 站点格（有 `site`）一律不给 —— 那里的点击要派发战斗 / 领取。
        this.seriesTapLoops = seriesPrefab !== null && !content.site
            ? Math.max(0, Math.floor(Number(content.seriesTapLoops) || 0))
            : 0;
        // 说明气泡的文案同理每帧对一遍。**换文案就收起**：站点节点池化复用，
        // 不收起的话上一格的气泡会挂在新格子的建筑上（3 秒里换格就看得到）。
        const tapBubbleText = territoryDecorationBubbleText(content.site, content.bubbleText);
        if (tapBubbleText !== this.tapBubbleText) {
            this.tapBubbleText = tapBubbleText;
            this.tapBubbleElapsed = -1;
        }
        if (this.iconSprite.node.active === isHidden) this.iconSprite.node.active = !isHidden;
        // 换帧后必须重算：不同建筑的 trim 偏移与画布尺寸都不同（见 applyIconPlacement），
        // 不重算就会出现「同一张图上有的高有的低」，且池化复用时残留上一张的缩放。
        this.applyIconPlacement();
        // 巡逻宝箱 3/4 级序列帧光环：排在 `applyIconPlacement` **之后** —— 它的缩放与落点要读
        // `Icon` 的 contentSize（见 `territoryMonsterBoxAuraMapPose`），而换帧 / 换格都会改
        // 「这一格是不是宝箱」。与序列帧建筑同一条兜底：没有静态帧就连实例都不建。
        this.applyChestAura(this.iconSprite.spriteFrame !== null ? content.auraPrefab ?? null : null);
        if (!this.iconSprite.color.equals(Color.WHITE)) this.iconSprite.color = Color.WHITE;
        const captionFrame = isCondition ? content.conditionIcon ?? null : this.defaultCaptionFrame;
        if (this.captionSprite.spriteFrame !== captionFrame) this.captionSprite.spriteFrame = captionFrame;
        this.captionSprite.enabled = captionFrame !== null;
        this.captionSprite.node.active = !isHidden && !isLoading && isCondition && captionFrame !== null;
        const captionType = isCondition ? Sprite.Type.SIMPLE : this.defaultCaptionType;
        if (this.captionSprite.type !== captionType) this.captionSprite.type = captionType;
        const captionTint = isCondition ? Color.WHITE : content.tint;
        if (!this.captionSprite.color.equals(captionTint)) this.captionSprite.color = captionTint;
        // 顺序有讲究：先写字符串，再排布 —— 条件格的位置是**按实测文本宽**算出来的
        // （`applyCaptionPlacement` 的第一步就是把 `overflow` 切到 `NONE` 让引擎量文本）。
        // 反过来的话这一帧量到的还是上一个字符串的宽度，整对图标会先错一拍。
        if (this.captionLabel.string !== content.caption) this.captionLabel.string = content.caption;
        // 宝箱图标：只有「固定宝箱格 + 可激活」才有图 ⇒ 必须先落帧 / 量高，
        // 再排布（`applyCaptionPlacement` 要用 `conditionChestHeight` 决定整块怎么居中）。
        this.applyConditionChest(content.conditionChestIcon ?? null, isCondition && !isHidden && !isLoading);
        this.applyCaptionPlacement();
        this.captionLabel.node.active = !isHidden && !isLoading && isCondition;
        const textColor = isCondition ? content.conditionTextColor ?? defaultTextColor : defaultTextColor;
        if (!this.captionLabel.color.equals(textColor)) this.captionLabel.color = textColor;
        this.renderLevelBubble(content);
        // 装饰格（木马玩具）本来没有业务可派发 ⇒ `interactive = false`；点播是**纯表现**，
        // 单独放开命中区，否则那颗 `cc.Button` 压根不响应（`interactable = false` 时
        // 连 `CLICK` 都不发，`handleClick` 里再怎么判都轮不到）。
        this.button.interactable = (content.interactive || this.seriesTapLoops > 0 || this.tapBubbleText !== '')
            && !isLoading && !isHidden;
    }

    private renderLevelBubble(content: ITerritoryStationRender): void {
        // 说明气泡（装饰建筑点一下弹）：**点了才算数** —— 与 `levelBubble` 的常驻展示互斥，
        // 同一格同一时刻只可能显示一句。计时器在 `stepTapBubble`，开关在 `toggleTapBubble`。
        const tapBubble = this.tapBubbleText !== '' && this.tapBubbleElapsed >= 0;
        const text = tapBubble ? this.tapBubbleText : content.levelBubble ?? '';
        // 说明气泡用**米白底图**（2026-12-03 需求「点击领地装饰建筑弹出的对话使用白色的对话框」），
        // 关卡编号 / PVP 仍走各自的蓝 / 红胶囊。同一棵子树、同一套 94×45 尺寸，换的只是底图；
        // 新图没加载到（老包 / 美术没交）⇒ 回落胶囊，宁可蓝一下也不能「点了没字」。
        const frame = tapBubble
            ? content.decorationBubbleFrame ?? content.levelBubbleFrame ?? null
            : content.levelBubbleFrame ?? null;
        const portrait = content.levelBubblePortrait ?? null;
        const portraitPlate = content.levelBubbleAvatarFrame ?? null;
        const portraitLevelFrame = content.levelBubbleLevelFrame ?? null;
        const portraitLevel = Math.max(0, Math.floor(content.levelBubbleLevel ?? 0));
        // 已通关 PVP 的问号徽标：无文字、无头像，只有「蓝底方图 + 灰盾问号」。
        // 必须和头像气泡互斥；`iconFrame` 缺失时退回 false ⇒ 仍按 `PVP` 文字胶囊渲染。
        const pvpBadge = content.levelBubblePvpBadge === true && content.levelBubblePortrait == null
            && content.levelBubbleIcon != null;
        const iconFrame = portrait ?? content.levelBubbleIcon ?? null;
        this.levelBubbleAnchorFrame = content.levelBubbleAnchorFrame ?? null;
        // 需求 第 3 条：播放「宝箱还没点我」跳动时**隐藏**它的提示气泡。
        // 判据走开关（`setHintBubbleSuppressed`），不是直接关节点 —— 站点每秒会被重画一次。
        // 预告关卡：格子未解锁 ⇒ `icon: null` + `isCondition: true`，
        // 按老门槛两颗都过不了。这一支**只放宽这两条**，hidden / loading / suppressed
        // 与气泡形状、点击、层级全部照旧，不另起一套渲染路径。
        const preview = content.previewBubble === true;
        const visible = (text !== '' || pvpBadge) && frame !== null
            && (preview || (content.icon !== null && !content.isCondition))
            && !content.hidden && !content.isLoading && !this.hintBubbleSuppressed;
        /**
         * 两棵**互斥**的气泡子树，同一格只显示其中一棵：
         * · 有体力图标（且不是头像 / 问号徽标）⇒ `ChestBubble`：
         *   `frame_04` 77×87 竖向水滴，icon 在上、数字在下，**几何与文字样式全在 prefab**；
         * · 其余 ⇒ `LevelBubble`：PVP 头像 / 问号徽标 94×103、编号胶囊 94×45，
         *   尺寸与图标落点按底图在视图里刷新（三种形态共用这一棵）。
         *
         * 宝箱底图缺失时 `levelBubbleFrame` 会回落成蓝胶囊，此时仍走 `ChestBubble`
         * —— 尺寸由 prefab 定，比按胶囊那套排版更接近设计稿。
         */
        const showChest = visible && !portrait && !pvpBadge && iconFrame !== null;
        this.chestBubbleNode.active = showChest;
        // 摇晃的时钟跟着显隐起停：收起（换格 / 领完 / 被藏）就归零，下次出现从 0 号相位起，
        // 不会「刚弹出来正好停在摇摆半程」。
        if (!showChest) this.resetChestBubbleShake();
        this.levelBubbleNode.active = visible && !showChest;
        this.chestBubbleButton.interactable = showChest && content.interactive;
        // 说明气泡本身也要可点（「再次点击气泡提前关闭」）—— 装饰格 `content.interactive` 恒 false，
        // 不放开这一条就只能点建筑，点气泡没反应。
        this.levelBubbleButton.interactable = visible && !showChest
            && (content.interactive || tapBubble);
        if (showChest) {
            // 宝箱格也要把这棵收干净：池化复用时别把上一格的头像 / 角标留在子层上。
            this.hideLevelBubbleLayers();
            this.renderChestBubble(frame, iconFrame, text, content.levelBubbleTextColor ?? null);
            return;
        }
        if (!visible) {
            this.hideLevelBubbleLayers();
            return;
        }
        const bubbleWidth = portrait ? TERRITORY_PVP_BUBBLE_WIDTH
            : pvpBadge ? TERRITORY_PVP_CLEAR_BUBBLE_WIDTH : MAP_MARKER_BADGE_WIDTH;
        const bubbleHeight = portrait ? TERRITORY_PVP_BUBBLE_HEIGHT
            : pvpBadge ? TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT : MAP_MARKER_BUBBLE_HEIGHT;
        // 尺寸与 sprite 类型**每帧**都对一遍：同一格可能从「编号气泡」变成「PVP 头像气泡」
        // （换图 / 换章复用视图），首次出现时定死就会留下错尺寸。
        this.levelBubbleTransform.setContentSize(bubbleWidth, bubbleHeight);
        // 问号徽标是**整张成品图**（没有九宫格切边）⇒ `SIMPLE` 按节点尺寸铺满；
        // 胶囊 / 红框靠九宫格保圆角不变形 ⇒ `SLICED`。
        const spriteType = pvpBadge ? Sprite.Type.SIMPLE : Sprite.Type.SLICED;
        if (this.levelBubbleSprite.type !== spriteType) this.levelBubbleSprite.type = spriteType;
        if (this.levelBubbleSprite.spriteFrame !== frame) this.levelBubbleSprite.spriteFrame = frame;
        // 头像气泡 / 问号徽标的编号文字 Label 藏掉，头像气泡的等级数字走 prefab 里那颗 11 号角标字。
        this.badgeLabel.string = portrait || pvpBadge ? '' : text;
        this.levelBubbleLevelLabel.string = portrait && portraitLevel > 0 ? String(portraitLevel) : '';
        this.badgeLabel.node.active = !portrait && !pvpBadge;
        this.levelBubbleLevelLabel.node.active = portrait !== null && portraitLevel > 0;
        this.themeLevelBubbleLabel();
        // 说明气泡是整句中文（12~13 字 ≈ 200px），88 宽的编号胶囊装不下 ⇒ 按实测宫格撑开。
        // 必须排在 `themeLevelBubbleLabel` 之后：那一步会把文字框写回 88×30 并切回 SHRINK。
        if (tapBubble) this.themeDecorationBubbleLabel();
        this.applyLevelBubbleLayout(iconFrame, portrait !== null, portraitPlate, portraitLevelFrame, portraitLevel, pvpBadge);
        // 整块版面排在 `applyLevelBubbleLayout` **之后**：那一支会把文字按编号胶囊的 +5 摆一次，
        // 说明气泡要的是白框主体中心（+4），写在前面会被它盖掉（见 `applyDecorationBubbleLayout`）。
        if (tapBubble) this.applyDecorationBubbleLayout();
        this.applyLevelBubblePosition();
    }

    /**
     * 说明气泡的文字样式（米白底图上的**纯黑加粗字、不描边**）。
     *
     * 2026-12-03 口径：**与巡逻野怪头顶那只白气泡同一套字** —— 字号 / 行高直接用
     * `TERRITORY_MONSTER_BUBBLE_*`，字重同为 `isBold`，颜色同为 `Color.BLACK`，描边关掉。
     * 之前那版是「深棕 + 1px 描边」（抄装饰气泡旧配色），在两个白气泡并排时会读成两种字体。
     *
     * 描边整组关干净（`enableOutline = false` + `outlineWidth = 0`）：Label 是池化复用的，
     * 只关开关不归零宽度，下一次切回编号气泡时 `themeLevelBubbleLabel` 会把它写回 3px 黑描边，
     * 中间那几行就带着「看不见的描边」参与排版。
     *
     * 单独一支、**排在 `themeLevelBubbleLabel` 之后**：那一支是编号气泡的唯一写入口，
     * 每帧都会把颜色 / 描边 / 字号整组覆盖回来，说明气泡只在它之后补自己的那几笔。
     */
    private themeDecorationBubbleLabel(): void {
        this.badgeLabel.fontSize = TERRITORY_MONSTER_BUBBLE_FONT_SIZE;
        this.badgeLabel.lineHeight = TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT;
        this.badgeLabel.isBold = true;
        // 野怪那只的 `spacingX` 是节点默认值 0；编号气泡是 -1（收紧 `1-1`）⇒ 这里必须写回 0。
        this.badgeLabel.spacingX = 0;
        this.badgeLabel.color = Color.BLACK;
        this.badgeLabel.enableOutline = false;
        this.badgeLabel.outlineWidth = 0;
        this.badgeLabel.verticalAlign = Label.VerticalAlign.CENTER;
    }

    /**
     * 说明气泡的**整块版面**：文字框撑到「文字实测宽 + 左右留白」，并把字摆到白框正中。
     *
     * 量宽手法与 `refreshCaptionTextLayout` 同源：`overflow = NONE` + 强制 `updateRenderData`
     * 才能**同帧**读到真实文本宽；不这么做第一帧量到的是出厂宽，气泡会先窄后宽地弹一下。
     * 量完切回 `SHRINK` 兜底：万一某串文字比预算还长，宁可缩字也不许溢出圆角。
     *
     * 🔴 落点必须在这里写、且**排在 `applyLevelBubbleLayout` 之后**：那一支走「无图标」分支时
     * 会把文字按编号胶囊的 `MAP_MARKER_BADGE_TEXT_Y`（5，给 `1-1` 的尾巴让位）摆一次；
     * 说明气泡要的是**白框主体的可见中心**（`TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y` = 4，
     * 由 PNG 逐行量出来的尾巴长度反推；字体侧的微调另走 `..._TEXT_NUDGE_Y`），写在它前面会被盖回去。
     */
    private applyDecorationBubbleLayout(): void {
        const label = this.badgeLabel;
        const labelTransform = label.node.getComponent(UITransform);
        label.overflow = Label.Overflow.NONE;
        const update = label.updateRenderData;
        if (typeof update === 'function') update.call(label, true);
        const textWidth = labelTransform ? labelTransform.contentSize.width : 0;
        const width = territoryDecorationBubbleWidth(textWidth);
        this.levelBubbleTransform.setContentSize(width, MAP_MARKER_BUBBLE_HEIGHT);
        if (labelTransform) labelTransform.setContentSize(width, TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT);
        label.overflow = Label.Overflow.SHRINK;
        // 文字框中心 = 白框主体中心：字块（行高那一整条）居中在框里，不靠 `MAP_MARKER_BADGE_TEXT_Y`。
        label.node.setPosition(0, TERRITORY_DECORATION_BUBBLE_TEXT_Y, 0);
    }

    /**
     * 收起 `LevelBubble` 的每一层。
     *
     * 三种形态（编号胶囊 / PVP 头像 / 问号徽标）共用这一棵子树 ⇒ 收起时逐层关，
     * 别让上一格的头像 / 角标留给下一格（站点节点是池化复用的）。
     */
    private hideLevelBubbleLayers(): void {
        this.badgeLabel.node.active = false;
        this.levelBubbleLevelLabel.node.active = false;
        this.levelBubbleAvatarFrameSprite.node.active = false;
        this.levelBubbleIconSprite.node.active = false;
        this.levelBubbleLevelBadgeSprite.node.active = false;
    }

    /**
     * 宝箱提示气泡（**唯一写入口**）：几何与文字样式由 prefab 的 `ChestBubble` 子树提供，
     * 这里只换底图 / 体力图标 / 数字，并按「体力不足」把数字染红。
     *
     * 与 {@link themeLevelBubbleLabel} 分开的原因：两棵子树互斥，数字是**各自的** Label
     * —— 共用一颗时每次切形态都要整组覆盖样式，prefab 里那套就永远不生效。
     */
    private renderChestBubble(
        frame: SpriteFrame | null, icon: SpriteFrame | null, text: string, textColor: Color | null,
    ): void {
        if (frame && this.chestBubbleSprite.spriteFrame !== frame) this.chestBubbleSprite.spriteFrame = frame;
        if (icon && this.chestBubbleIconSprite.spriteFrame !== icon) this.chestBubbleIconSprite.spriteFrame = icon;
        if (this.chestBubbleLabel.string !== text) this.chestBubbleLabel.string = text;
        // 覆盖色（体力不足的随机条件红）只在这一帧生效，下一帧换格必须写回 prefab 原色。
        const color = textColor ?? this.defaultChestBubbleTextColor;
        if (color && !this.chestBubbleLabel.color.equals(color)) this.chestBubbleLabel.color = color;
        this.applyLevelBubblePosition();
    }

    /**
     * 编号气泡的文字样式（**唯一写入口**，每次复用都走这里）。
     *
     * 白字压黑描边（美术稿的 `1-1` 是「超粗 + 三字紧贴」），prefab 里的 12/16/常规体
     * 是给旧角标用的 ⇒ 必须整组覆盖（见 `MapMarkerBadge` 注释）。
     * **宝箱气泡不经过这里**：它有独立的 `ChestBubbleLabel`，字号 / 行高 / 颜色 / 描边
     * 全部由 prefab 持有（见 `renderChestBubble`）。
     */
    private themeLevelBubbleLabel(): void {
        const transform = this.badgeLabel.node.getComponent(UITransform);
        this.badgeLabel.fontSize = MAP_MARKER_BADGE_FONT_SIZE;
        this.badgeLabel.lineHeight = MAP_MARKER_BADGE_LINE_HEIGHT;
        this.badgeLabel.isBold = MAP_MARKER_BADGE_BOLD;
        this.badgeLabel.spacingX = MAP_MARKER_BADGE_SPACING_X;
        // 字重：系统字体只有常规/加粗两档，`isBold` 到顶后再加厚描边（见 MapMarkerBadge 注释）。
        this.badgeLabel.enableOutline = true;
        this.badgeLabel.outlineWidth = MAP_MARKER_BADGE_OUTLINE_WIDTH;
        // 描边色显式写回黑色：Label 会被池化复用，别让上一格的色留在上面。
        this.badgeLabel.outlineColor = Color.BLACK;
        this.badgeLabel.color = Color.WHITE;
        if (transform) transform.setContentSize(MAP_MARKER_BADGE_WIDTH, MAP_MARKER_BADGE_HEIGHT);
        this.badgeLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
        this.badgeLabel.verticalAlign = Label.VerticalAlign.CENTER;
        this.badgeLabel.overflow = Label.Overflow.SHRINK;
        // 旧角标可能已参与生成淡入，改由新根统一承接，避免文字透明度被乘两次。
        const opacity = this.badgeLabel.node.getComponent(UIOpacity);
        if (opacity) opacity.opacity = 255;
    }

    /**
     * `LevelBubble` 的内容排布（**唯一写入口**）。
     *
     * · **编号气泡**（无图标）：文字居中在 94×45 胶囊里，`MAP_MARKER_BADGE_TEXT_Y` 抬一点给小尾巴让位。
     * · **PVP 头像气泡**（`isPortrait`）：文字藏掉，头像按 `territoryPvpBubblePortraitPosition`
     * 摆到「红色圆角主体」中心 —— 底图的小尖角与头像 auto trim 各补一笔。
     * · **已通关问号徽标**（`pvpBadge`）：74×74 成品方图，按稿里「距顶 10」落点。
     * 头像框 / 等级角标 / 角标字的尺寸与落点全在 `TerritoryStation.prefab`，这里不写数字。
     *
     * **宝箱气泡不经过这里**：它有独立的 `ChestBubble` 子树，几何全在 prefab（见 `renderChestBubble`）。
     */
    private applyLevelBubbleLayout(
        iconFrame: SpriteFrame | null,
        isPortrait = false,
        avatarFrame: SpriteFrame | null = null,
        levelFrame: SpriteFrame | null = null,
        level = 0,
        pvpBadge = false,
    ): void {
        // 层级顺序由 prefab 的兄弟顺序决定：黄底框 → 头像 → 等级角标 → 角标字 → 编号文字。
        const plate = this.levelBubbleAvatarFrameSprite;
        plate.node.active = isPortrait && avatarFrame !== null;
        if (avatarFrame && plate.spriteFrame !== avatarFrame) plate.spriteFrame = avatarFrame;
        const levelBadge = this.levelBubbleLevelBadgeSprite;
        levelBadge.node.active = isPortrait && levelFrame !== null && level > 0;
        if (levelFrame && levelBadge.spriteFrame !== levelFrame) levelBadge.spriteFrame = levelFrame;
        const icon = this.levelBubbleIconSprite;
        if (!iconFrame) {
            icon.node.active = false;
            this.badgeLabel.node.setPosition(0, MAP_MARKER_BADGE_TEXT_Y, 0);
            return;
        }
        if (icon.spriteFrame !== iconFrame) icon.spriteFrame = iconFrame;
        icon.node.active = true;
        const iconSize = pvpBadge ? TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE
            : isPortrait ? TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE : 0;
        this.levelBubbleIconTransform.setContentSize(iconSize, iconSize);
        if (pvpBadge) {
            // 问号徽标是**成品方图**，图标按稿里「距顶 10」的落点，不再走红框的主体中心修正。
            icon.node.setPosition(0, TERRITORY_PVP_CLEAR_BUBBLE_ICON_Y, 0);
            return;
        }
        if (isPortrait) {
            // 🔴 PVP 头像按「红色圆角主体」居中，不是按气泡节点中心：底图下面还有一条
            // 小尖角，且头像是 `trim=false` 的 auto-trim 帧 ⇒ 修正走 model 的纯函数。
            const point = territoryPvpBubblePortraitPosition(iconFrame, iconSize);
            icon.node.setPosition(point.x, point.y, 0);
        }
    }

    /**
     * 两棵互斥气泡的落点（**唯一写入口**）。
     *
     * 都要摆：`setMapPosition` 会在 `renderLevelBubble` 之前跑，池化复用时若只摆当前那棵，
     * 另一棵会留在上一格的位置（切形态那一帧会闪一下）。
     * 高度各按**自己的底图**取（胶囊 45 / PVP 103 / 水滴 87）：`mapMarkerBadgeY` 是把气泡中心
     * 抬到「可见顶部 + 半高 + 3」，用错高度会让水滴的尖扎进地块、或整体飘高一截。
     */
    private applyLevelBubblePosition(): void {
        const offsets = this.localOffsets;
        if (!offsets) return;
        // 预告格：站点自身没有实心建筑（`icon: null`），改按虚影那张帧算可见高，
        // 否则气泡会落回格心、压住价格与 35% 建筑。缩放也换成对应的归一系数
        // （`previewAnchorScale` 逐字复刻 `applyIconPlacement`），两者必须同源才不飘。
        const anchorFrame = this.levelBubbleAnchorFrame ?? this.iconSprite.spriteFrame;
        const anchorScale = this.levelBubbleAnchorFrame
            ? this.previewAnchorScale() : this.iconBaseScale;
        const height = anchorFrame && anchorFrame.originalSize.height > 0
            ? anchorFrame.rect.height * this.iconTransform.contentSize.height
                / anchorFrame.originalSize.height * anchorScale : 0;
        const lift = this.bottomAnchored ? height / 2 - TERRITORY_BOTTOM_ANCHOR_DROP_PX : 0;
        const x = this.mapX + this.guideShiftX + offsets.icon.x;
        // 逐图微调也要跟着走：建筑整体上移 N px 后，气泡若留在原处会「压顶 / 悬空」。
        // 与 `applyIconPlacement` 同源引用 `this.iconLift`（地图像素，不乘任何系数）。
        const top = this.mapY + this.guideShiftY + offsets.icon.y + lift + height / 2 + this.iconLift;
        const z = this.mapZ + offsets.icon.z;
        this.placeBubble(this.levelBubbleNode, this.levelBubbleTransform, x, top, z);
        // 体力气泡多一笔**常驻摇晃**的横移（`stepChestBubbleShake` 每帧写，静止段是 0）：
        // 偏移加在基准 x 上，`applyLevelBubblePosition` 仍是唯一落点真源 —— 每秒重画时
        // 也不会把摇摆中的气泡「拽回去一下」。
        this.placeBubble(this.chestBubbleNode, this.chestBubbleTransform, x + this.chestBubbleShakeX, top, z);
    }

    /** 按底图高度把气泡中心抬到「建筑可见顶 + 半高 + 3」。 */
    private placeBubble(node: Node, transform: UITransform, x: number, top: number, z: number): void {
        const bubbleHeight = transform.contentSize.height > 0
            ? transform.contentSize.height : MAP_MARKER_BUBBLE_HEIGHT;
        node.setPosition(x, mapMarkerBadgeY(top, bubbleHeight), z);
    }

    /**
     * 预告气泡锚点帧的缩放：**逐字复刻 `applyIconPlacement` 的归一系数**，只是把帧换成虚影那张。
     *
     * `iconSizeScale` 与虚影同源（`syncStations` 和 `renderGhost` 都传 `buildScaleOf`），
     * 所以这里算出的可见高与虚影 View 的 `anchorLiftY` / 可见高逐像素一致。
     */
    private previewAnchorScale(): number {
        const frame = this.levelBubbleAnchorFrame;
        const nodeSize = this.iconTransform.contentSize;
        const canvas = frame?.originalSize;
        const trimmed = frame?.rect;
        if (!frame || !canvas || !trimmed || !(canvas.width > 0) || !(trimmed.width > 0)
            || !(nodeSize.width > 0)) return 1;
        const visibleWidth = trimmed.width * nodeSize.width / canvas.width;
        return (visibleWidth > 0 ? BUILDING_VISIBLE_WIDTH / visibleWidth : 1) * this.iconSizeScale;
    }

    private readonly handleClick = (): void => {
        if (!this.clickable) return;
        // 装饰格的「点播」（木马玩具 `69006`）：只让玩具自己动两下，**不派发任何业务事件**。
        // 必须排在下面那行之前 —— 那种格的 `site` 就是 `null`，落下去会被当成
        // 「章节入口」（`site === null` 在 `TerritoryMapView.onStationClick` 里 = 开章节选择）。
        if (this.seriesTapLoops > 0 && !this.site) {
            this.playSeriesAnimation();
            return;
        }
        // 装饰格的说明气泡（推土机 / 添加门 / 放大门）：点一下弹、再点一下收起，同样**不派发事件**。
        // 与上面同一处 early-return：这种格的 `site` 也是 `null`，落下去会被当成「开章节选择」。
        // 两条都给时（既有动画又配了文案）以动画优先 —— 气泡留给「纯静态装饰」。
        if (this.tapBubbleText !== '' && !this.site) {
            this.toggleDecorationBubble();
            return;
        }
        // 起始格也经过地图的输入锁；来源限定为本地图的命中层。
        if (this.chapterEntry || this.site) {
            EventMgr.instance.emit(TERRITORY_EVENTS.STATION_TAP, { target: this.site }, this.node.parent);
        }
    };

    /**
     * 把序列帧实例**从第 0 帧重播** `loops` 轮（点播建筑用，木马玩具 `69006`）。
     *
     * 返回 `false` = 这一刻没有可播的实例 / 剪辑（点了个空，不是错误）。
     *
     * 🔴 两处顺序都不能反：
     * ① `play()` 之前先 `stop()` —— 连点时要"从头再来"，不清残留状态就从当前时间接着走
     *    （表现为"越点越快、永远回不到起始帧"）。
     * ② `repeatCount` 必须在 `play()` **之后**写 —— 引擎 `AnimationState.wrapMode` 的 setter 里
     *    `wrapMode & Loop` ⇒ `repeatCount = Infinity`（`animation-state.ts:120-129`），
     *    而 `play()` 会把剪辑的 `wrapMode` 刷进 state。先写后播 = 被覆写成无限循环（永远停不下来）。
     *
     * `repeatCount` 的语义是**总迭代次数**（`_processTime` 里 `time / duration >= repeatCount` 即止），
     * 不是"额外重复次数" ⇒ 播 2 轮就写 `2`。
     */
    playSeriesAnimation(loops: number = this.seriesTapLoops): boolean {
        const node = this.seriesNode;
        if (!node || !node.isValid) return false;
        const animation = node.getComponent(Animation);
        const clip = animation ? animation.defaultClip : null;
        if (!animation || !clip) return false;
        animation.stop();
        animation.play(clip.name);
        const state = animation.getState(clip.name);
        if (!state) return false;
        const rounds = Math.max(1, Math.floor(Number(loops) || 0));
        state.repeatCount = rounds;
        return true;
    }

    /**
     * 点开 / 收起**说明气泡**（装饰建筑点一下弹一句提示）。
     *
     * 返回 `false` = 这一格没配文案（点了个空，不是错误）。
     *
     * 三条口径：
     * ① 展示中再点 = **提前收起**（同一个出口，不另开第二条计时器）；
     * ② 计时器归零后由 `stepTapBubble` 自动收起，**不依赖下一次 `render`** ——
     *    地图每秒才重画一次，光靠它气泡会多挂将近一秒；
     * ③ 收起后立刻重画这一帧，把 `LevelBubble` 子树收干净（池化复用时会带着走）。
     */
    toggleDecorationBubble(): boolean {
        if (this.tapBubbleText === '') return false;
        // 点建筑 / 点气泡走同一个出口 ⇒ 抖动也只在这里登记一次，两处入口不会一个晃一个不晃。
        this.playTapShake();
        this.tapBubbleElapsed = this.tapBubbleElapsed >= 0 ? -1 : 0;
        if (this.lastContent) this.render(this.lastContent);
        return true;
    }

    /**
     * 登记一次**点击抖动**（装饰建筑的横向「晃两下」）。
     *
     * 只记起点 + 清偏移；曲线在 `model/TerritoryTapShake`，推进在 {@link stepTapShake}（不建 tween）。
     * 起点重置为 0 号相位：连点时后一次从头播，不会接着上一段的尾巴（与 `playBuildingShake` 同义）。
     */
    private playTapShake(): void {
        this.tapShakeElapsed = 0;
        this.tapShakeOffsetX = 0;
    }

    /**
     * 点击抖动的逐帧推进；没在抖时一次数值比较就早退。
     *
     * 到点这一帧把偏移写回 0 **并落一次节点**：池化复用时偏移不带出去，
     * 而且节点必须当场归位（没有别的地方会再写 X）。
     */
    private stepTapShake(deltaTime: number): void {
        if (this.tapShakeElapsed < 0) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = this.tapShakeElapsed + step;
        if (elapsed >= TERRITORY_TAP_SHAKE_SECONDS) {
            this.tapShakeElapsed = -1;
            this.tapShakeOffsetX = 0;
            this.writeIconPosition();
            return;
        }
        this.tapShakeElapsed = elapsed;
        this.tapShakeOffsetX = territoryTapShakeOffsetX(elapsed);
        this.writeIconPosition();
    }

    /**
     * 体力气泡的**常驻摇晃**逐帧推进（晃 0.3s ⇒ 停 3s ⇒ 再晃，无限循环）。
     *
     * 三条口径：
     * ① 只在气泡**可见**时推进 / 写节点：静止段 `IdleShake` 恒返回 0，这里再比一次
     *    「偏移没变就 return」，一秒 60 次空写不会把整层标脏（领地滑动很在意这个）；
     * ② 偏移走**位移**通道：加在 `applyLevelBubblePosition` 的基准 x 上，与建筑的
     *    `iconBaseScale` / 生成抖动 / 银币退场（都是缩放）完全正交；
     * ③ 气泡收起时由 {@link resetChestBubbleShake} 归零，池化复用不会把半截相位带走。
     */
    private stepChestBubbleShake(deltaTime: number): void {
        if (!this.chestBubbleNode.active) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.chestBubbleShakeClock += step;
        const offset = uiIdleShakeFactor(this.chestBubbleShakeClock) * TERRITORY_CHEST_BUBBLE_SHAKE_PX;
        if (offset === this.chestBubbleShakeX) return;
        this.chestBubbleShakeX = offset;
        this.applyLevelBubblePosition();
    }

    /** 气泡不再显示 / 要换格：时钟与偏移一起归零（下一颗气泡从 0 号相位起表）。 */
    private resetChestBubbleShake(): void {
        this.chestBubbleShakeClock = 0;
        this.chestBubbleShakeX = 0;
    }

    /**
     * 说明气泡的逐帧倒计时；没在展示时一次数值比较就早退。
     *
     * 到点这一帧**先停表再重画**：顺序反了 `render` 会按「还在展示」把气泡贴回去，
     * 于是气泡永远收不掉（与 `stepSilverChestPop` 同一条顺序约束）。
     */
    private stepTapBubble(deltaTime: number): void {
        if (this.tapBubbleElapsed < 0) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = this.tapBubbleElapsed + step;
        if (elapsed >= TERRITORY_DECORATION_BUBBLE_SECONDS) {
            this.tapBubbleElapsed = -1;
            if (this.lastContent) this.render(this.lastContent);
            return;
        }
        this.tapBubbleElapsed = elapsed;
    }

    private setIcon(frame: SpriteFrame | null): void {
        if (this.iconSprite.spriteFrame !== frame) this.iconSprite.spriteFrame = frame;
        // 序列帧建筑在位时 `Icon` 只当**几何尺子**用（`applyIconPlacement` 读它的帧算缩放 / 偏移），
        // 画面交给预制体实例 ⇒ 这里必须关掉，否则「静态图 + 序列帧」两张图叠在一起。
        // 帧本身仍写进去：关掉 Sprite 不影响读 `spriteFrame.rect / offset`。
        this.iconSprite.enabled = frame !== null && this.seriesNode === null;
    }

    /**
     * 挂 / 拆 / 换**序列帧建筑实例**（`content.seriesPrefab`，目前只有 `69009` 篝火）。
     *
     * 三条口径，改之前先读：
     * ① **挂在 `Icon` 节点下、局部 0 / 缩放 1** —— 位置、体量倍率、生成抖动、淡入全部白嫖
     *    `Icon` 现成的出口（`setIconBase` / `writeIconScale` / `setSpawnOpacity`），
     *    不必给预制体再复制一套落位逻辑（复制了就会和 `applyIconPlacement` 慢慢跑偏）。
     * ② 预制体自己的 `UITransform` 尺寸按画布比例写死（`96 × 143.75` = 191×286 的 96 宽版），
     *    `Sprite` 是 `CUSTOM + trim=false` ⇒ 整块画布铺进节点框，**比例不变**；
     *    放在 128 见方的 `Icon` 里用 128 宽会把火焰压扁 1.5 倍。
     * ③ 站点节点是池化复用的 ⇒ 每帧对一遍；`spawnOpacities` 缓存里含这颗节点，建 / 拆时置空。
     */
    private applySeriesVisual(prefab: Prefab | null): void {
        if (this.seriesNode !== null && this.seriesSource === prefab) {
            // 同一份不许重建，但**纵偏移要每帧对一遍**：`Icon` 上那张静态帧可能被换掉
            // （宝箱 pop 帧 / 池化复用换格），换了帧"地平线"就变了，偏移还停在旧值就是斜的。
            // 变了才写（`setPosition` 会打脏标记，每帧写等于每帧全量重算矩阵）。
            const lift = this.seriesBottomLift(this.seriesNode);
            if (this.seriesNode.position.y !== lift) this.seriesNode.setPosition(0, lift, 0);
            return;
        }
        if (this.seriesNode !== null) {
            if (this.seriesNode.isValid) this.seriesNode.destroy();
            this.seriesNode = null;
            this.seriesSource = null;
            // 缓存里还捏着这颗已销毁的节点 ⇒ 必须重建（否则淡入会向一个死节点写透明度）。
            this.spawnOpacities = null;
        }
        if (prefab) {
            const node = instantiate(prefab);
            node.setParent(this.iconSprite.node);
            node.setScale(1, 1, 1);
            // 🔴 局部 Y **不是 0**：两张图的可见底边要对齐（见 `seriesBottomLift`）。
            // X 恒 0、缩放恒 1 —— 横向与体量都由 `Icon` 这一层统一管。
            node.setPosition(0, this.seriesBottomLift(node), 0);
            // 生成淡入只作用在 `Icon` 这一层（`setSpawnOpacity` 逐个节点写 `UIOpacity`）⇒
            // 实例得自带一颗，并把当前进度补上，免得先以全不透明闪一帧。
            const opacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
            const target = Math.round(this.spawnOpacity * 255);
            if (opacity.opacity !== target) opacity.opacity = target;
            this.seriesNode = node;
            this.seriesSource = prefab;
            this.spawnOpacities = null;
        }
        // 实例增 / 删都会改变「静态图该不该画」⇒ 重跑一次开关判定（帧没变，只刷 `enabled`）。
        this.setIcon(this.iconSprite.spriteFrame);
    }

    /**
     * 挂 / 拆 / 换**宝箱光环实例**（`content.auraPrefab`，3 级紫 / 4 级金）。
     *
     * 四条口径，改之前先读：
     * ① **挂在 `Icon` 之下**：体量倍率、生成抖动 / 淡入全部白嫖 `Icon` 现成的出口
     *    （`setIconBase` / `writeIconScale` / `setSpawnOpacity`），不必再复制一套落位逻辑。
     *    🔴 局部坐标**不再是 (0,0)**：见 ②，落点由 `territoryMonsterBoxAuraMapPose` 一并算。
     * ② 局部缩放与落点 = `territoryMonsterBoxAuraMapPose(Icon 边长)`：
     *    基准是「`Icon` 边长 ÷ 192」（`Icon` 128 / 弹窗宝箱 192 ⇒ 2/3），**再乘 0.49** 缩到箱子的
     *    ~1.4 倍、**横向再压 0.92**、并把可见底边对齐到箱底（2026-12-03：原来按 2/3 是宝箱的
     *    2.4 × 2.9 倍，星屑糊到下一格）。三个量都从素材**并集**倒推，换 prefab 自动跟。
     *    🔴 不要再乘「可见宽归一」：那一步 `Icon` 已经做过了，乘两次会互相抵消。
     * ③ **不关** `Icon` 的 `Sprite`（与序列帧建筑相反）：光环是叠在宝箱图上的一层。
     *    `Icon` 在 prefab 里没有子节点 ⇒ 新加的这颗天然画在宝箱图**之上**，不必调兄弟序。
     * ④ 站点节点是池化复用的 ⇒ 每帧对一遍；`spawnOpacities` 缓存里含这颗节点，建 / 拆时置空。
     */
    private applyChestAura(prefab: Prefab | null): void {
        if (this.auraNode !== null && this.auraSource === prefab) return;
        if (this.auraNode !== null) {
            if (this.auraNode.isValid) this.auraNode.destroy();
            this.auraNode = null;
            this.auraSource = null;
            // 缓存里还捏着这颗已销毁的节点 ⇒ 必须重建（否则淡入会向一个死节点写透明度）。
            this.spawnOpacities = null;
        }
        if (!prefab) return;
        const node = instantiate(prefab);
        node.setParent(this.iconSprite.node);
        const pose = territoryMonsterBoxAuraMapPose(this.iconTransform.contentSize.width);
        node.setPosition(pose.x, pose.y, 0);
        // X / Y 不同比：`SQUASH_X` 把素材压窄一点，星屑才收在箱子两侧之内。
        node.setScale(pose.scaleX, pose.scaleY, 1);
        // 生成淡入逐个节点写 `UIOpacity` ⇒ 实例自带一颗并补上当前进度，免得先以全不透明闪一帧。
        const opacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
        const target = Math.round(this.spawnOpacity * 255);
        if (opacity.opacity !== target) opacity.opacity = target;
        this.auraNode = node;
        this.auraSource = prefab;
        this.spawnOpacities = null;
    }

    /**
     * 序列帧实例要**纵向抬多少**，才能让它的可见底边和 `Icon` 上那张静态图的可见底边平齐。
     *
     * 🔴 为什么不靠 `bottomAnchor` 那份白名单：那一档把底边抬到**格心**
     * （`TERRITORY_BOTTOM_ANCHOR_BUILD_IDS` 给的是"站在台面中间"的树 / 树桩），
     * 而这里要的是"和它**替换掉的**那张图落在同一条地平线"——
     * 旧建筑的底边本来就在格心**下**方（`applyIconPlacement` 按可见中心对齐），
     * 拉到格心反而会整体飘起来。两个口径不能互相顶替。
     *
     * 读的是**实例自己**的 `cc.Sprite.spriteFrame`（prefab 静置帧）+ 它自己的 `UITransform`：
     * 不同 prefab 的画布 / trim 各不相同，写成常量就会在换 prefab 时静默错位。
     * 帧或尺寸取不到（桩 / prefab 损坏）⇒ 返回 0，退回"中心对齐"的旧行为。
     */
    private seriesBottomLift(seriesNode: Node): number {
        const iconFrame = this.iconSprite.spriteFrame;
        const sprite = seriesNode.getComponent(Sprite);
        const seriesFrame = sprite ? sprite.spriteFrame : null;
        const seriesTransform = seriesNode.getComponent(UITransform);
        if (!iconFrame || !seriesFrame || !seriesTransform) return 0;
        return territorySeriesBottomLift(
            {
                nodeHeight: this.iconTransform.contentSize.height,
                canvasHeight: iconFrame.originalSize.height,
                offsetY: iconFrame.offset.y,
                trimHeight: iconFrame.rect.height,
            },
            {
                nodeHeight: seriesTransform.contentSize.height,
                canvasHeight: seriesFrame.originalSize.height,
                offsetY: seriesFrame.offset.y,
                trimHeight: seriesFrame.rect.height,
            },
        );
    }

    /** 地图移除站点时先解绑点击并释放共享层的视觉节点，再由地图销毁命中根节点。 */
    dispose(): void {
        if (this.isDisposed) return;
        this.isDisposed = true;
        this.buildingShakeElapsed = -1;
        this.buildingShakeX = 1;
        this.buildingShakeY = 1;
        this.conditionSpawnScale = 1;
        this.resetSilverChestPop();
        this.levelBubbleAnchorFrame = null;
        this.button.node.off(Button.EventType.CLICK, this.handleClick, this);
        this.levelBubbleButton.node.off(Button.EventType.CLICK, this.handleClick, this);
        this.chestBubbleButton.node.off(Button.EventType.CLICK, this.handleClick, this);
        for (const visual of [
            this.iconSprite.node,
            this.captionSprite.node,
            this.captionLabel.node,
            this.levelBubbleNode,
            this.chestBubbleNode,
        ]) {
            if (visual.isValid && visual.parent !== this.node) visual.destroy();
        }
        // 价格上方的宝箱图标由视图动态创建，并挂在共享价格层。
        const chest = this.conditionChest;
        if (chest && chest.node.isValid) chest.node.destroy();
        this.conditionChest = null;
        this.conditionChestHeight = 0;
        // 序列帧建筑实例挂在共享图层的 `Icon` 下，不随命中根节点一起销毁 ⇒ 单独拆。
        if (this.seriesNode && this.seriesNode.isValid) this.seriesNode.destroy();
        this.seriesNode = null;
        this.seriesSource = null;
        // 宝箱光环实例同理（也在 `Icon` 之下）。
        if (this.auraNode && this.auraNode.isValid) this.auraNode.destroy();
        this.auraNode = null;
        this.auraSource = null;
        // 点播轮数也要归零：命中区与视觉节点不在一棵树上，单留下它会让一个"已拆掉"的视图
        // 继续可点（点下去 `playSeriesAnimation` 找不到实例，白吞一次点击）。
        this.seriesTapLoops = 0;
        // 同理：气泡文案与倒计时都归零，否则拆掉的视图还"可点"（`button.interactable` 按它放开），
        // 点下去 `toggleDecorationBubble` 会往一棵已销毁的气泡子树上写。
        this.tapBubbleText = '';
        this.tapBubbleElapsed = -1;
        // 点击抖动同样归零：偏移不清，下一次复用这颗节点会先偏着出现一帧。
        this.tapShakeElapsed = -1;
        this.tapShakeOffsetX = 0;
        this.spawnOpacities = null;
        this.site = null;
        this.lastContent = null;
        this.chestHintOffsetY = 0;
        this.hintBubbleSuppressed = false;
    }

    /** 页面销毁时，共享层会随页面一起释放。此时 Button 可能已销毁，所以这里只清站点引用。 */
    protected onDestroy(): void {
        this.site = null;
    }
}
