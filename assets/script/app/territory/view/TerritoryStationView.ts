import { EventMgr } from '../../../framework/event/EventMgr';
import type { ITerritoryCloudIcon } from '../model/TerritoryCloudFogField';
import { _decorator, Animation, Button, Color, Component, instantiate, Label, Node, Sprite, UIOpacity, UITransform, type Prefab, type SpriteFrame, type Vec3 } from 'cc';
import {
    MAP_MARKER_BADGE_BOLD, MAP_MARKER_BADGE_FONT_SIZE, MAP_MARKER_BADGE_GAP_PX, MAP_MARKER_BADGE_HEIGHT,
    MAP_MARKER_BADGE_LINE_HEIGHT, MAP_MARKER_BADGE_SPACING_X, MAP_MARKER_BADGE_TEXT_Y, MAP_MARKER_BADGE_WIDTH,
    MAP_MARKER_BUBBLE_HEIGHT, mapMarkerBadgeY,
} from '../../common/MapMarkerBadge';
import {
    BUILDING_SHAKE_STRETCH,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakeScaleX,
    spawnShakeScaleY,
} from '../../../core/hex/ShakePresentation';
import type { TerritorySite } from '../model/TerritoryMapConfig';
import {
    TERRITORY_PVP_BUBBLE_WIDTH,
    TERRITORY_PVP_BUBBLE_HEIGHT,
    TERRITORY_PVP_BUBBLE_SCALE,
    TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE,
    territoryPvpBubblePortraitPosition,
    TERRITORY_PVP_CLEAR_BUBBLE_WIDTH,
    TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT,
    TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE,
    TERRITORY_PVP_CLEAR_BUBBLE_ICON_Y,
    TERRITORY_DECORATION_BUBBLE_SECONDS,
    territoryDecorationBubbleText,
    territoryDecorationBubbleWidth,
    TERRITORY_DECORATION_BUBBLE_TEXT_Y,
} from '../model/TerritoryLevelBubble';
// 说明气泡的字号 / 行高与巡逻野怪头顶那只**同源**（领地里「米白底对话」只有一种字）。
import {
    TERRITORY_MONSTER_BUBBLE_FONT_SIZE,
    TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT,
} from '../model/TerritoryMonsterBubble';
import { TERRITORY_CONDITION_CHEST_SCALE, territoryConditionBlockLayout } from '../model/TerritoryConditionBadge';
// 模型 prefab 里的「气泡锚点」空节点名（BOSS 守卫同款约定，2026-12-11 第 186f 批扩到任意模型）。
import { TERRITORY_MODEL_BUBBLE_ANCHOR } from '../model/TerritoryConditionBubble';
// 「序列帧实例的可见底边要和静态图平齐」的几何（纯函数，见 §99.10）。
import { territorySeriesBottomLift } from '../model/TerritorySeriesBuilding';
// 巡逻宝箱 3/4 级序列帧光环：地图侧只需按 `Icon` 边长换算局部缩放（见 §104）。
import { territoryMonsterBoxAuraMapPose } from '../model/TerritoryMonsterBoxAura';
// 装饰建筑「点一下晃两下」的横向偏移（纯函数，见 §102）；与生成抖动是两条不同通道。
import { TERRITORY_TAP_SHAKE_SECONDS, territoryTapShakeOffsetX } from '../model/TerritoryTapShake';
import {
    TERRITORY_MOWER_IDLE_PERIOD_SECONDS,
    territoryMowerIdlePlayElapsed,
    territoryMowerRumbleStretch,
    territoryMowerSmokeFrameIndex,
} from '../model/TerritoryMowerIdle';
import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../model/TerritoryChestBubble';
// 装饰树「格内散落」（69010~69013）：只借类型 —— 数量 / 落点 / 大小的口径全在模型里，
// 视图这边一个数都不许自己算（抄一份就是两边各改一半也一起绿）。
import type { ITerritoryDecorationTree } from '../model/TerritoryDecorationScatter';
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

/** 未解锁格「银币图标」的缩放。气泡内图标的尺寸 / 位置全部读 `model/TerritoryChestBubble`。 */
export const CONDITION_ICON_SCALE = 0.85;

/** 未解锁格「数值」的缩放（1.5 → **1.2**，与银币图标一起缩，别让数字比 icon 还抢眼）。 */
export const CONDITION_VALUE_SCALE = 1.2;

/** 数值左缘与银币图标右缘之间的间距（像素）。2 → 1 */
export const CONDITION_GAP = 1;

/** 数值宽度的采纳上限 —— 必须严格小于 prefab 里 `CaptionLabel` 的出厂宽 `92`。 */
const CONDITION_VALUE_WIDTH_MAX = 91;

/** 系统字体（`Arial`，`fontSize 17`）下一个数字的水平步进 —— 只兜一种情况 */
const CONDITION_DIGIT_WIDTH = 9.5;

/** `CaptionBg` 节点的出厂边长（拿不到 `UITransform` 时用来兜底；用例按它算几何）。 */
export const CONDITION_ICON_WIDTH_FALLBACK = 40;

/** 建筑图标的目标可见宽度（美术单位）。 */
export const BUILDING_VISIBLE_WIDTH = 84;

/** 这一档建筑图按「可见底边」对齐格面中心（其余仍是「可见中心」压格面中心）。 */
export const TERRITORY_BOTTOM_ANCHOR_BUILD_IDS: readonly number[] = Object.freeze([
    69010, 69011, 69012, 69013,
]);

/** 底部对齐那一档再整体往下偏的像素（`+` 是往下）。 */
export const TERRITORY_BOTTOM_ANCHOR_DROP_PX = 18;

/**
 * BOSS 承载格的编号气泡与「模型可见顶端」之间的空隙（像素，2026-12-08 第 157 / 160 批）。
 *
 * 需求原话：「气泡框高度重新适配 boss 模型的高度，在模型上方大约 2~3px」⇒ 这里是**唯一**的
 * 那道空隙，`mapMarkerBadgeY` 的默认 `+3` 在 BOSS 档被它替掉（不再叠加，否则屏上是 5px，
 * 气泡看着离头顶一截）。
 */
export const TERRITORY_BOSS_BUBBLE_GAP_PX = 2;

/** `buildId` 是否走「底部对齐格心」那一档（非有限值一律 `false`）。 */
export function territoryUsesBottomAnchor(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_BOTTOM_ANCHOR_BUILD_IDS.includes(buildId);
}

/** 空树丛常量：`render` 每帧都要落到 `scatterTrees`，默认值写成 `[]` 等于每秒白造一堆空数组。 */
const EMPTY_SCATTER: readonly ITerritoryDecorationTree[] = Object.freeze([]);

/** 一个站点要画出来的全部信息 —— 由 `TerritoryMapView` 把「地图数据 + 进度」算成这份纯数据后喂进来。 */
export interface ITerritoryStationRender {
    /** 这个格子对应的站点。起始格没有站点（地图的 `startCellId` 不是 `sites` 里的一项） */
    readonly site: TerritoryStationTarget | null;
    /** 站点建筑图标；关卡编号由 levelBubble 单独传入。 */
    readonly icon: SpriteFrame | null;
    /** 建筑表 `buildSize` 的大小倍率（缺省 / ≤0 一律当 1）。 */
    readonly iconScale?: number;
    /** 底部对齐**：把建筑图「可见底边」抬到格面中心，而不是默认的「可见中心」压格面中心。 */
    readonly bottomAnchor?: boolean;
    /**
     * 归一系数按**可见高**算（而不是默认的「可见宽」）。
     *
     * 只管「细高」的图（`69004` 警示牌，宽高比 0.66）：按宽归一会让屏上高到 139px，
     * 而格面只有 90 ⇒ 上下各压掉半格。白名单在 `model/TerritoryBuildingVariant`
     * 的 `TERRITORY_BUILDING_HEIGHT_FIT_IDS`，调用方一律 `territoryBuildingHeightFit(buildId)`，别抄 id。
     */
    readonly iconHeightFit?: boolean;
    /**
     * 格内散落的多棵装饰树（`69010~69013`，见 `model/TerritoryDecorationScatter`）。
     *
     * 非空 ⇒ `icon` 那张图只当**几何尺子 + 气泡锚点帧**，自己那张 `Sprite` 会被关掉，
     * 改由 `1~3` 个子节点按这份数组落位；空 / 缺省 = 老口径「一格一棵」。
     */
    readonly scatter?: readonly ITerritoryDecorationTree[] | null;
    /** 序列帧建筑**的预制体（目前只有 `69009` 篝火 `ui/territory/TerritoryCampfire`）。 */
    readonly seriesPrefab?: Prefab | null;
    /** 巡逻宝箱 3/4 级序列帧光环的预制体（`lv3` 紫 / `lv4` 金，与详情弹窗同一套）。 */
    readonly auraPrefab?: Prefab | null;
    /** 点一次播几轮**（剪辑整条算 1 轮）；`0` / 缺省 = 不响应点击（篝火那种常驻自播）。 */
    readonly seriesTapLoops?: number;
    /**
     * 这一格是**原地割草机**（随机格装饰 `69023`）：每 15s 前 3s 原地抖动 + 冒浓烟、后 12s 冷却。
     * 判据在 `model/TerritoryMowerIdle`（`isTerritoryIdleMowerBuilding`）；缺省 / false = 老口径。
     */
    readonly mowerIdle?: boolean;
    /** 原地割草机浓烟 8 帧（`image/territory/mower_smoke`）；缺省 / 空 ⇒ 只抖不冒烟。 */
    readonly mowerSmokeFrames?: readonly SpriteFrame[] | null;
    /** 点击弹说明气泡**的文案（表「气泡文案」列 `bubbleText`）。 */
    readonly bubbleText?: string;
    /** 这一张建筑图再上移多少地图像素（正数 = 往上）。 */
    readonly iconLift?: number;
    /** 未解锁格在格心显示消耗条件（银币图标 + 数值），复用底条 Sprite 与文字节点。 */
    readonly isCondition?: boolean;
    readonly conditionIcon?: SpriteFrame | null;
    readonly conditionTextColor?: Color;
    /** 条件模式下额外画在价格行之上的一颗图标（固定宝箱格的 `icon_baoxiang`）。 */
    readonly conditionChestIcon?: SpriteFrame | null;
    /** 仅条件模式显示银币消耗数值。 */
    readonly caption: string;
    /** 站点状态色。 */
    readonly tint: Color;
    /** 站点角标已停用，调用方传空串。 */
    readonly badge: string;
    /** 已解锁关卡的短编号气泡，缺省不显示。 */
    readonly levelBubble?: string;
    /** 气泡内上方的图标（固定宝箱提示 = 体力 icon + 数量值）。 */
    readonly levelBubbleIcon?: SpriteFrame | null;
    readonly levelBubbleFrame?: SpriteFrame | null;
    /** 装饰建筑说明气泡**专用的米白底图。 */
    readonly decorationBubbleFrame?: SpriteFrame | null;
    /** 未通关 PVP：左上角玩家卡的头像（玩家本人头像）居中。 */
    readonly levelBubblePortrait?: SpriteFrame | null;
    /** PVP 气泡的黄底头像框（`hud_avatar_frame`，与左上角玩家卡同一张）。 */
    readonly levelBubbleAvatarFrame?: SpriteFrame | null;
    /** PVP 气泡的等级角标底（`hud_level_bg`，与左上角玩家卡同一张）。 */
    readonly levelBubbleLevelFrame?: SpriteFrame | null;
    /** PVP 气泡等级角标上的玩家等级（≤0 不显示角标）。 */
    readonly levelBubbleLevel?: number;
    /** 已通关 PVP** 的问号徽标：94×103 蓝底方图 + 74×74 灰盾问号，无文字。 */
    readonly levelBubblePvpBadge?: boolean;
    /** 预告关卡**的编号气泡。这一格仍是「未解锁」画法 */
    readonly previewBubble?: boolean;
    /** 预告气泡的锚点帧 = 35% 虚影用的那张建筑图。 */
    readonly levelBubbleAnchorFrame?: SpriteFrame | null;
    /** 气泡锚点的**可见顶端**高度（地图像素，从格心往上算，已含骨架原点的偏移），给「这一格没有建筑帧」的形态用。 */
    readonly levelBubbleAnchorHeight?: number;
    /** 气泡文字的覆盖色（缺省 = 按底图那套默认色：宝箱深棕 / 编号白）。 */
    readonly levelBubbleTextColor?: Color;
    /** 这一格是章节入口（地图起始格的章节建筑 + 它头上那颗「章节」气泡）。 */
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

/** 渲染地图站点，并通过 EventMgr 派发点击意图。 */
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

    /** 关卡编号 / PVP 气泡共用的根节点（prefab 里的 `LevelBubble`）。 */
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

    /** 固定奖励宝箱的提示气泡（prefab 里的 `ChestBubble`，`frame_04` 77×87 竖向水滴）。 */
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

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'Icon 透明度组件（生成淡入 / 虚影用）' })
    iconOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'CaptionBg 透明度组件（生成淡入用）' })
    captionBgOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'CaptionLabel 透明度组件（生成淡入用）' })
    captionLabelOpacity: UIOpacity = null!;

    @property({ type: UITransform, group: '透明度绑定', tooltip: 'BadgeLabel UITransform' })
    badgeLabelTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'BadgeLabel 透明度组件' })
    badgeLabelOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'LevelBubble 透明度组件（生成淡入用）' })
    levelBubbleOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'ChestBubble 透明度组件（生成淡入用）' })
    chestBubbleOpacity: UIOpacity = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'ConditionChest：未解锁宝箱格价格上方的宝箱小图标（prefab 预置，默认隐藏）' })
    conditionChestSprite: Sprite = null!;

    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'ConditionChest 的 UITransform' })
    conditionChestTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'ConditionChest 透明度组件（生成淡入用）' })
    conditionChestOpacity: UIOpacity = null!;

    /** 当前节点代表的站点；点击时读它，不读闭包。起始格为 `null`。 */
    private site: TerritoryStationTarget | null = null;
    /** 这一格是「章节」入口（地图上的章节建筑，以及它头上那颗「章节」气泡）。 */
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
    /** 体力气泡（`ChestBubble`）常驻摇晃的累计秒数，从气泡出现那一刻起 0。 */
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
    /** 宝箱「还没点我」跳动的纵向偏移（地图像素，正数向上）。 */
    private chestHintOffsetY = 0;
    /** 跳动期间抑制提示气泡。 */
    private hintBubbleSuppressed = false;
    /** 本帧预告气泡的锚点帧（`renderLevelBubble` 每帧写入；池化复用时不许留上一格的值）。 */
    private levelBubbleAnchorFrame: SpriteFrame | null = null;
    /** 本帧气泡锚点的实测**可见顶端**（BOSS 关承载格：建筑已让位，见 `levelBubbleAnchorHeight`）。 */
    private levelBubbleAnchorHeight = 0;
    /** `Icon` 节点**未叠加跳动偏移**时的位置（`applyIconPlacement` 写，`writeIconPosition` 加偏移）。 */
    private iconBaseX = 0;
    private iconBaseY = 0;
    private iconBaseZ = 0;
    private spawnOpacity = 1;
    /** 上一次 `render` 是否走「未解锁条件」分支。 */
    private conditionMode = false;
    /** 「银币图标 + 数字」的生成缩放系数 */
    private conditionSpawnScale = 1;
    /** 上面那颗宝箱图标的未缩放高度（这一格没有宝箱时为 0）。 */
    private conditionChestHeight = 0;

    /** `Icon` 的基准缩放 —— `applyIconPlacement` 算出的「可见宽度归一化」系数。 */
    private iconBaseScale = 1;
    private iconBounds: ITerritoryCloudIcon | null = null;

    get cloudIconBounds(): ITerritoryCloudIcon | null {
        return this.iconBounds;
    }
    /** 建筑表 `buildSize` 的大小倍率（`render` 每帧从 `content.iconScale` 写入，缺省 1）。 */
    private iconSizeScale = 1;
    /** 这一格是否走底部对齐（`render` 每帧从 `content.bottomAnchor` 写入，缺省 `false`）。 */
    private bottomAnchored = false;
    /**
     * 归一系数按**可见高**算（`render` 每帧从 `content.iconHeightFit` 写入，缺省 `false`）。
     *
     * 白名单在 `model/TerritoryBuildingVariant`（`69004` 警示牌：宽高比 0.66）。
     * 按可见宽归一那套对细高的图会把屏上高推到 139px（格面 90）⇒ 压邻格。
     */
    private iconHeightFit = false;
    /** 这一张建筑图再上移多少地图像素（`content.iconLift`，见 `model/TerritoryBuildingLift`）。 */
    private iconLift = 0;
    /** 本帧的装饰树丛（`content.scatter`）；空 = 一格一棵（老口径）。 */
    private scatterTrees: readonly ITerritoryDecorationTree[] = EMPTY_SCATTER;
    /** 量「模型可见顶」时逐帧复用的栈（`Icon` 子树 DFS；避免每次渲染新建数组）。 */
    private readonly topWalk: Node[] = [];
    /** 散落树的克隆节点（父节点 = `Icon`）；下标 = 绘制顺序（0 = y 最大、最先画）。 */
    private readonly scatterNodes: Node[] = [];
    /** 当前挂着的序列帧建筑实例（`content.seriesPrefab` 实例化而来，父节点 = `Icon`）。 */
    private seriesNode: Node | null = null;
    /** 已实例化的预制体来源（判「要不要重建」用；与 `seriesNode` 同生共死）。 */
    private seriesSource: Prefab | null = null;
    /** 点一次播几轮（`content.seriesTapLoops`，`0` = 不响应点击）。 */
    private seriesTapLoops = 0;
    /** 当前挂着的宝箱光环实例（`content.auraPrefab`，父节点 = `Icon`）。 */
    private auraNode: Node | null = null;
    /** 已实例化的光环预制体来源（判「要不要重建」用；与 `auraNode` 同生共死）。 */
    private auraSource: Prefab | null = null;
    /** 这一格可弹的说明气泡文案 */
    private tapBubbleText = '';
    /** 说明气泡「已展示秒数」；`< 0` = 当前没展示。 */
    private tapBubbleElapsed = -1;
    /** 建筑生成抖动对缩放的倍率（x / y 分开）—— 需求要「先 Y 后 X」两段，所以不能合成一个数。 */
    private buildingShakeX = 1;
    private buildingShakeY = 1;
    /** 抖动的「已用时（秒）」；`< 0` = 当前没在抖。 */
    private buildingShakeElapsed = -1;

    /** 点击抖动（装饰建筑）：已用时；`< 0` = 没在抖。 */
    private tapShakeElapsed = -1;
    /** 当前帧的横向偏移（地图像素）；没在抖时恒 `0`，由 `stepTapShake` 逐帧写。 */
    private tapShakeOffsetX = 0;

    /** 引导抖动**（镜头居中的那一格，见 `model/TerritoryGuideShake`）的整块位移。 */
    private guideShiftX = 0;
    private guideShiftY = 0;
    /** 引导抖动里「固定格宝箱原地跳」的纵向偏移。 */
    private guideChestOffsetY = 0;
    /** 引导抖动里「关卡编号气泡」的缩放系数；`1` = 不抖（这条通道此前无人使用）。 */
    private guideBubbleScale = 1;

    /** 「银币宝箱」独立打开动画的已用时（秒）；`< 0` = 没在播（与抖动同一套停表标记）。 */
    private silverChestPopElapsed = -1;
    /** 退场期间的帧快照。 */
    private silverChestPopFrame: SpriteFrame | null = null;
    /** 起播那一刻的 `cellId`：站点节点池化复用，换格必须立刻收掉动画（见 `render`）。 */
    private silverChestPopCellId: number | null = null;
    /** 本帧的 pop 系数，乘进 `Icon` 的基准缩放（非退场期恒 1）。 */
    private silverChestPopScale = 1;

    /** 这一格当前是不是原地割草机（`content.mowerIdle`；每帧 `render` 写）。 */
    private mowerIdleActive = false;
    /** 原地割草机的间歇动画时钟（秒，按 15s 周期取模）。 */
    private mowerIdleElapsed = 0;
    /** 原地抖动此刻的一拉一压倍率（乘进 `Icon` 的基准缩放；冷却 / 非割草机恒 1）。 */
    private mowerIdleStretchX = 1;
    private mowerIdleStretchY = 1;
    /** 原地割草机浓烟帧表（`content.mowerSmokeFrames`，随格复用）。 */
    private mowerSmokeFrames: readonly SpriteFrame[] | null = null;
    /** 浓烟节点 / Sprite（挂在 `Icon` 下，懒建；换格时收起复用）。 */
    private mowerSmokeNode: Node | null = null;
    private mowerSmokeSprite: Sprite | null = null;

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
        if (this.conditionChestSprite?.node) this.conditionChestSprite.node.setParent(layers.caption);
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
        // 格根位置走唯一出口：引导抖动期间它会把 `guideShift` 一起加上
        this.writeStationPosition();
        const offsets = this.localOffsets;
        if (!offsets) return;
        this.applyIconPlacement();
        this.applyCaptionPlacement();
        // 气泡根一直存在（prefab 子树），也要跟站点一起摆，池化复用别留上一格的位置。
        this.applyLevelBubblePosition();
    }

    /** 格根（命中区）位置的唯一出口：基准 + 引导抖动位移。 */
    private writeStationPosition(): void {
        const node = this.node;
        if (!node || !node.isValid) return;
        const x = this.mapX + this.guideShiftX;
        const y = this.mapY + this.guideShiftY;
        const current = node.position;
        if (current && current.x === x && current.y === y && current.z === this.mapZ) return;
        node.setPosition(x, y, this.mapZ);
    }

    /** 引导抖动：整块位移（随机格）。 */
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

    /** 引导抖动：关卡编号气泡的缩放（未通过关卡那一档）。传的是**相对**倍数，1 = 常驻档。 */
    setGuideBubbleScale(scale: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(scale) && scale > 0 ? scale : 1;
        // 先确认节点在，再落存档值：反过来的话「节点此刻不在 ⇒ 值已改成 1.08」会让下次同值早退
        const node = this.levelBubbleNode;
        if (!node || !node.isValid) return;
        if (this.guideBubbleScale === next) return;
        this.guideBubbleScale = next;
        // 真实缩放 = 抖动系数 × 常驻档 0.9：不乘的话「引导结束传 1」会把整体缩放冲回 1（气泡变大一圈）。
        const target = next * TERRITORY_PVP_BUBBLE_SCALE;
        const current = node.scale;
        if (current && current.x === target && current.y === target) return;
        node.setScale(target, target, 1);
    }

    /** 引导抖动：固定格宝箱的原地跳（只走 Y，见 `model/TerritoryGuideShake`）。 */
    setGuideChestOffsetY(offsetY: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(offsetY) ? offsetY : 0;
        if (this.guideChestOffsetY === next) return;
        this.guideChestOffsetY = next;
        this.writeIconPosition();
    }

    /** 用 0 到 1 的透明度淡入本站点。透明度写入各视觉节点，避免影响共享层里的其他站点。 */
    setSpawnOpacity(value: number): void {
        if (this.isDisposed) return;
        const raw = Number.isFinite(value) ? value : 1;
        const target = Math.round((raw > 1 ? 1 : raw < 0 ? 0 : raw) * 255);
        this.spawnOpacity = target / 255;
        if (!this.spawnOpacities) {
            const opacities: UIOpacity[] = [];
            const bound: Array<[Node, UIOpacity | null]> = [
                [this.iconSprite.node, this.iconOpacity],
                [this.captionSprite.node, this.captionBgOpacity],
                [this.conditionChestSprite?.node ?? null, this.conditionChestOpacity],
                [this.captionLabel.node, this.captionLabelOpacity],
                [this.levelBubbleNode, this.levelBubbleOpacity],
                [this.chestBubbleNode, this.chestBubbleOpacity],
            ];
            for (const [node, cached] of bound) {
                if (cached?.isValid) opacities.push(cached);
                else if (node?.isValid) opacities.push(node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity));
            }
            for (const extra of [this.seriesNode, this.auraNode]) {
                if (extra?.isValid) opacities.push(extra.getComponent(UIOpacity) ?? extra.addComponent(UIOpacity));
            }
            this.spawnOpacities = opacities;
        }
        for (const opacity of this.spawnOpacities) {
            if (opacity.isValid === false) continue;
            opacity.opacity = target;
        }
    }

    setGhostOpacity(value: number): void {
        if (this.isDisposed) return;
        const opacity = this.iconOpacity?.isValid
            ? this.iconOpacity
            : (this.iconSprite.node.getComponent(UIOpacity) ?? this.iconSprite.node.addComponent(UIOpacity));
        const raw = Number.isFinite(value) ? value : 1;
        opacity.opacity = Math.round((raw > 1 ? 1 : raw < 0 ? 0 : raw) * 255);
    }

    /** 「银币图标 + 数字」的生成缩放（`0 ~ 1.15 ~ 1`，见 `view/TerritoryUnlockTransition`）。 */
    setConditionSpawnScale(scale: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(scale) && scale > 0 ? scale : 0;
        if (this.conditionSpawnScale === next) return;
        this.conditionSpawnScale = next;
        if (!this.conditionMode) return;
        this.applyCaptionScale(this.captionSprite.node, CONDITION_ICON_SCALE * next);
        this.applyCaptionScale(this.captionLabel.node, CONDITION_VALUE_SCALE * next);
        // 宝箱图标同属这块条件标注 ⇒ 一起"生成"，基准缩放是 0.665（不是 1）。
        if (this.conditionChestSprite?.node) {
            this.applyCaptionScale(this.conditionChestSprite.node, TERRITORY_CONDITION_CHEST_SCALE * next);
        }
    }

    /** 计算建筑图标的缩放与落点，setMapPosition 与 render 共用。 */
    private applyIconPlacement(): void {
        const offsets = this.localOffsets;
        const frame = this.iconSprite.spriteFrame;
        if (!offsets) {
            this.iconBounds = null;
            return;
        }
        const nodeSize = this.iconTransform.contentSize;
        if (!(nodeSize.width > 0) || !(nodeSize.height > 0)) {
            this.iconBounds = null;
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
            this.iconBounds = null;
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
        const visibleHeight = trimmed.height * canvasScaleY;
        // 归一系数（默认所有建筑可见**宽**一致；`iconHeightFit` 的细高图改成可见**高**一致）
        // × `buildSize`（表里「模型大小」，这张图本身的体量倍率）。
        const scale = this.iconNormFactor(visibleWidth, visibleHeight) * this.iconSizeScale;
        // 抵消 trim 偏移：可见区中心 = 节点中心 + offset * canvasScale * k
        const shiftX = frame.offset.x * canvasScaleX * scale;
        const shiftY = frame.offset.y * canvasScaleY * scale;
        // 底部对齐那一档：把可见区整体上抬半个可见高 ⇒ 可见底边从"格心下方半步"变成"正好落在格心"。
        const anchorLiftY = this.bottomAnchored
            ? visibleHeight * scale * 0.5 - TERRITORY_BOTTOM_ANCHOR_DROP_PX
            : 0;
        // 逐图微调（`model/TerritoryBuildingLift`）：地图像素，与 `anchorLiftY` 里的 18px 同一把尺子
        const iconLiftY = this.iconLift;
        // trim 偏移已在节点摆位抵消。只用静态可见框，生成抖动不应逐帧推动云岸。
        const x = offsets.icon.x + this.guideShiftX;
        const y = offsets.icon.y + this.guideShiftY + anchorLiftY + iconLiftY;
        const halfWidth = visibleWidth * scale * 0.5;
        const halfHeight = visibleHeight * scale * 0.5;
        const old = this.iconBounds;
        if (!old || old.x !== x || old.y !== y || old.halfWidth !== halfWidth || old.halfHeight !== halfHeight) {
            this.iconBounds = { x, y, halfWidth, halfHeight };
        }
        this.applyIconScale(scale);
        this.setIconBase(
            this.mapX + this.guideShiftX + offsets.icon.x - shiftX,
            this.mapY + this.guideShiftY + offsets.icon.y - shiftY + anchorLiftY + iconLiftY,
            this.mapZ + offsets.icon.z,
        );
        // 散落树丛的局部坐标是「地图像素 ÷ 本帧归一系数」⇒ 归一系数变了必须重算一次，
        // 否则换帧（池化复用）后整丛树会偏出去半个格。这一笔在 `applyIconScale` 里统一做。
    }

    /** 写 `Icon` 的基准缩放（`applyIconPlacement` 的唯一出口，与它的位置写入同源）。 */
    /** 记录 `Icon` 的基准位置并落到节点上（跳动偏移叠在基准之上）。 */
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
        const x = this.iconBaseX + this.tapShakeOffsetX;
        const y = this.iconBaseY + this.chestHintOffsetY + this.guideChestOffsetY;
        const current = node.position;
        if (current && current.x === x && current.y === y && current.z === this.iconBaseZ) return;
        node.setPosition(x, y, this.iconBaseZ);
    }

    /** 宝箱「还没点我」的跳动偏移（第 3 条）—— 由 `TerritoryMapView` 每帧推。 */
    setChestHintOffset(offsetY: number): void {
        const next = Number.isFinite(offsetY) ? offsetY : 0;
        if (this.chestHintOffsetY === next) return;
        this.chestHintOffsetY = next;
        this.writeIconPosition();
    }

    /** 跳动期间隐藏提示气泡（第 3 条：「播放动画时隐藏宝箱的提示气泡」）。 */
    setHintBubbleSuppressed(suppressed: boolean): void {
        if (this.hintBubbleSuppressed === suppressed) return;
        this.hintBubbleSuppressed = suppressed;
        if (this.lastContent) this.renderLevelBubble(this.lastContent);
    }

    private applyIconScale(scale: number): void {
        this.iconBaseScale = scale;
        this.writeIconScale();
        // 散落树丛的局部坐标 = 地图像素 ÷ 归一系数 ⇒ 系数一改就要重摆（见 `layoutScatter`）。
        this.layoutScatter();
    }

    /** 把「基准缩放 × 抖动因子」写进 `Icon` 节点（唯一落到引擎的出口）。 */
    private writeIconScale(): void {
        const node = this.iconSprite.node;
        // 四个独立因子，互不覆盖：归一基准 × 建筑生成抖动 × 银币宝箱退场 pop × 原地割草机间歇抖动。
        const pop = this.silverChestPopScale;
        const scaleX = this.iconBaseScale * this.buildingShakeX * this.mowerIdleStretchX * pop;
        const scaleY = this.iconBaseScale * this.buildingShakeY * this.mowerIdleStretchY * pop;
        // 同值不写：站点每秒刷新一次，避免把整棵 layer 标脏（领地滑动的性能口径）。
        const current = node.scale;
        if (current && current.x === scaleX && current.y === scaleY) return;
        node.setScale(scaleX, scaleY, 1);
    }

    /**
     * 装饰树的「格内散落」（`69010~69013`，见 `model/TerritoryDecorationScatter`）：
     * `1~3` 棵克隆挂在 `Icon` 之下，按数组下标排子序（0 = y 最大、**最先画**）。
     *
     * 为什么挂在 `Icon` 下、而不是另起一层：位置 / 归一缩放 / 生成淡入 / 生成抖动 /
     * 点击抖动都是 `Icon` 上**既有**的通道，子节点天生跟着走；另起一层就得把这些通道
     * 逐条再抄一遍（必然漏一条，表现为「树不跟着晃」或「淡入时树先亮一帧」）。
     *
     * 🔴 散落模式下 `Icon` 自己那张 `Sprite` 要关掉：它只当**几何尺子**
     * （`applyIconPlacement` 读它的帧算归一系数、气泡读它的帧估高），
     * 不关就会多出一棵「正好压在格心」的树 —— 数量读数永远多一颗。
     */
    private applyScatter(content: ITerritoryStationRender): void {
        const trees = content.scatter ?? EMPTY_SCATTER;
        const frame = content.icon;
        const scattered = trees.length > 0 && frame !== null;
        this.scatterTrees = scattered ? trees : EMPTY_SCATTER;
        // `setIcon` 已经把 `enabled` 写成「有帧就亮 / 挂了序列帧实例就灭」——
        // 这里只补散落那一支，非散落格逐字维持它的结论。
        // 🔴 判据要读**当前 SpriteFrame**，不能读 `content.icon`：银币宝箱退场时
        // `content.icon` 已是 `null`、而 `SpriteFrame` 是那一帧快照（见 `silverChestPopFrame`），
        // 读 `content.icon` 会把正在演的退场动画当场掐掉。
        const wantEnabled = this.iconSprite.spriteFrame !== null && this.seriesNode === null && !scattered;
        this.iconSprite.enabled = wantEnabled;
        const size = this.iconTransform.contentSize;
        for (let index = 0; index < this.scatterTrees.length; index += 1) {
            const node = this.scatterNodes[index] ?? this.createScatterNode(index);
            const sprite = node.getComponent(Sprite);
            if (sprite) sprite.spriteFrame = frame;
            // 尺寸照抄 `Icon`：同一张帧、同样的像素映射 ⇒ 局部缩放 1 就等于父节点那张图的可见尺寸。
            const own = node.getComponent(UITransform);
            if (own) own.setContentSize(size.width, size.height);
            // 子序 = 绘制顺序：模型已按「y 大的先画」排好，这里只照抄下标。
            node.setSiblingIndex(index);
            node.active = true;
        }
        for (let index = this.scatterTrees.length; index < this.scatterNodes.length; index += 1) {
            const stale = this.scatterNodes[index];
            if (stale) stale.active = false;
        }
        this.layoutScatter();
    }

    /** 把树丛摆到 `Icon` 的局部坐标（`地图像素 ÷ 归一系数`），尺寸走每棵自己的倍率。 */
    private layoutScatter(): void {
        const trees = this.scatterTrees;
        if (trees.length === 0) return;
        const scale = this.iconBaseScale > 0 ? this.iconBaseScale : 1;
        for (let index = 0; index < trees.length; index += 1) {
            const node = this.scatterNodes[index];
            if (!node || !node.isValid) continue;
            const tree = trees[index];
            // 父节点带着归一缩放，子节点的**局部**位移要先除掉它，屏上才是「地图 px」。
            const x = tree.x / scale;
            const y = tree.y / scale;
            const position = node.position;
            if (!position || position.x !== x || position.y !== y || position.z !== 0) node.setPosition(x, y, 0);
            const current = node.scale;
            if (!current || current.x !== tree.scale || current.y !== tree.scale) {
                node.setScale(tree.scale, tree.scale, 1);
            }
        }
    }

    /** 建一棵散落树（`Icon` 的子节点）：只带 `UITransform` + `Sprite`，帧 / 落点每帧覆盖。 */
    private createScatterNode(index: number): Node {
        const host = this.iconSprite.node;
        const node = new Node(`TreeScatter${index}`);
        // 自建节点必须继承 layer，否则相机不渲染（整棵树静默不见，零报错）。
        node.layer = host.layer;
        // 锚点不写：`UITransform` 默认就是 0.5 / 0.5，与 prefab 的 `Icon` 一致。
        const transform = node.addComponent(UITransform);
        const size = this.iconTransform.contentSize;
        transform.setContentSize(size.width, size.height);
        const sprite = node.addComponent(Sprite);
        // 与 prefab 的 `Icon` 一致：CUSTOM（尺寸听 `UITransform` 的）+ SIMPLE。
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        node.setParent(host);
        this.scatterNodes[index] = node;
        return node;
    }

    /** 登记一次建筑生成抖动 */
    playBuildingShake(): void {
        this.buildingShakeElapsed = 0;
        this.buildingShakeX = 1;
        this.buildingShakeY = 1;
    }

    /** 起播「银币宝箱」的独立打开动画（icon 放大 → 缩小 → 消失，）。 */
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

    /** 逐帧推进建筑抖动 + 银币宝箱退场。两条秒表各自独立，共用一次 `isDisposed` 早退 */
    update(deltaTime: number): void {
        // 回收先于根节点销毁，停止更新以免继续写入已释放的视觉节点。
        if (this.isDisposed) return;
        this.stepTapBubble(deltaTime);
        this.stepTapShake(deltaTime);
        this.stepChestBubbleShake(deltaTime);
        this.stepSilverChestPop(deltaTime);
        this.stepMowerIdle(deltaTime);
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

    /** 原地割草机（`69023`）的间歇动画：3s 播放（9Hz 一拉一压 + 浓烟 10fps）/ 12s 冷却。 */
    private stepMowerIdle(deltaTime: number): void {
        if (!this.mowerIdleActive) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = (this.mowerIdleElapsed + step) % TERRITORY_MOWER_IDLE_PERIOD_SECONDS;
        this.mowerIdleElapsed = elapsed;
        const local = territoryMowerIdlePlayElapsed(elapsed);
        if (local < 0) {
            if (this.mowerIdleStretchX !== 1 || this.mowerIdleStretchY !== 1) {
                this.mowerIdleStretchX = 1;
                this.mowerIdleStretchY = 1;
                this.writeIconScale();
            }
            this.hideMowerSmoke();
            return;
        }
        const stretch = territoryMowerRumbleStretch(local);
        const scaleX = 1 + stretch;
        const scaleY = 1 - stretch;
        if (this.mowerIdleStretchX !== scaleX || this.mowerIdleStretchY !== scaleY) {
            this.mowerIdleStretchX = scaleX;
            this.mowerIdleStretchY = scaleY;
            this.writeIconScale();
        }
        this.renderMowerSmoke(local);
    }

    /** 写原地割草机浓烟的当前帧；缺帧表 / 空表 ⇒ 只抖不冒烟（不建节点）。 */
    private renderMowerSmoke(elapsed: number): void {
        const frames = this.mowerSmokeFrames;
        if (!frames || frames.length === 0) {
            this.hideMowerSmoke();
            return;
        }
        const node = this.ensureMowerSmokeNode();
        const sprite = this.mowerSmokeSprite;
        if (!sprite) return;
        node.active = true;
        sprite.spriteFrame = frames[territoryMowerSmokeFrameIndex(elapsed, frames.length)] ?? frames[0];
    }

    /**
     * 懒建浓烟节点：与战斗推车同一套几何 —— `UITransform` 固定 128×128（= 烟帧画布），
     * `Sprite.sizeMode = CUSTOM` + `trim = false`，挂在 `Icon` 下局部 `(0, 0)`：
     * `Icon` 节点本身就是 128×128 画布中心（`TerritoryStation.prefab`），烟帧同为 128 画布 ⇒ 天然重合，
     * 也自动继承 `Icon` 的位置 / 归一缩放 / 抖动量。
     */
    private ensureMowerSmokeNode(): Node {
        const existing = this.mowerSmokeNode;
        if (existing && existing.isValid) return existing;
        const host = this.iconSprite.node;
        const node = new Node('MowerSmoke');
        node.layer = host.layer;
        node.addComponent(UITransform).setContentSize(128, 128);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        node.setParent(host);
        node.setPosition(0, 0, 0);
        node.setScale(1, 1, 1);
        node.active = false;
        this.mowerSmokeNode = node;
        this.mowerSmokeSprite = sprite;
        return node;
    }

    /** 收起浓烟（冷却 / 换格 / 拆视图共用）。 */
    private hideMowerSmoke(): void {
        const node = this.mowerSmokeNode;
        if (node && node.isValid && node.active) node.active = false;
    }

    /** 未解锁格银币图标与数值的成对排布，render 与 setMapPosition 共用。 */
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
        // 有宝箱图标 ⇒ 两行（宝箱在上、价格行在下）合成一块、整块绕「格心 + 上抬量」居中；
        // 宝箱的显示高先乘 `TERRITORY_CONDITION_CHEST_SCALE`（0.665）再进排版。
        const chestHeight = this.conditionChestHeight > 0
            ? this.conditionChestHeight * TERRITORY_CONDITION_CHEST_SCALE
            : 0;
        const block = territoryConditionBlockLayout(iconHeight, chestHeight);
        // 「生成缩放」乘在两个基准上（见 `conditionSpawnScale`）：1 = 完全展开，0 = 还没长出来。
        const spawn = this.conditionSpawnScale;
        this.applyCaptionScale(this.captionSprite.node, CONDITION_ICON_SCALE * spawn);
        this.applyCaptionScale(this.captionLabel.node, CONDITION_VALUE_SCALE * spawn);
        const rowY = y + block.rowY;
        this.applyNodePosition(this.captionSprite.node, x - total / 2 + iconWidth / 2, rowY, z + offsets.caption.z);
        this.applyNodePosition(this.captionLabel.node, x + total / 2 - valueWidth / 2, rowY, z + offsets.text.z);
        const chestNode = this.conditionChestSprite?.node;
        if (chestNode && block.chestY !== 0 && chestNode.active) {
            this.applyCaptionScale(chestNode, TERRITORY_CONDITION_CHEST_SCALE * spawn);
            this.applyNodePosition(chestNode, x, y + block.chestY, z + offsets.caption.z);
        }
    }

    /** 同一帧把 Label 的文本布局逼出来，好让 `contentSize` 当场变成实测文本尺寸。 */
    private refreshCaptionTextLayout(): void {
        const update = this.captionLabel.updateRenderData;
        if (typeof update !== 'function') return;
        update.call(this.captionLabel, true);
    }

    /** 银币图标节点未缩放时的可见宽（`CaptionBg` 的 `contentSize.width`，prefab 里是 40）。 */
    private readCaptionIconWidth(): number {
        const width = this.captionIconTransform.contentSize.width;
        return width > 0 ? width : CONDITION_ICON_WIDTH_FALLBACK;
    }

    /** 银币图标节点未缩放时的高（`CaptionBg` 的 `contentSize.height`，prefab 里 40×40）。 */
    private readCaptionIconHeight(): number {
        const height = this.captionIconTransform.contentSize.height;
        return height > 0 ? height : CONDITION_ICON_WIDTH_FALLBACK;
    }

    /** 数值 Label 的实测文本宽（未乘缩放）。 */
    private readConditionValueWidth(): number {
        const measured = this.captionTextTransform.contentSize.width;
        if (measured > 0 && measured <= CONDITION_VALUE_WIDTH_MAX) return measured;
        return Math.max(1, this.captionLabel.string.length) * CONDITION_DIGIT_WIDTH;
    }

    /** 写条件格两个节点的缩放（唯一写入口，与 `applyIconScale` 同款节流）。 */
    private applyCaptionScale(node: Node, scale: number): void {
        const current = node.scale;
        if (current && current.x === scale && current.y === scale) return;
        node.setScale(scale, scale, 1);
    }

    /** 写节点的空间位置（带节流，坐标未变时不触发引擎 transform 脏标记）。 */
    private applyNodePosition(node: Node, x: number, y: number, z: number): void {
        const p = node.position;
        if (p && p.x === x && p.y === y && p.z === z) return;
        node.setPosition(x, y, z);
    }

    private hideConditionChest(): void {
        const chestNode = this.conditionChestSprite?.node;
        if (chestNode) chestNode.active = false;
        this.conditionChestHeight = 0;
    }

    /** 落条件模式上方宝箱图标的帧与显隐（节点已预置在 TerritoryStation.prefab），并记下高度给排布用。 */
    private applyConditionChest(frame: SpriteFrame | null, visible: boolean): void {
        if (this.isDisposed) return;
        const sprite = this.conditionChestSprite;
        const transform = this.conditionChestTransform;
        if (!visible || !frame || !sprite?.node || !transform) {
            this.hideConditionChest();
            return;
        }
        // 取不到原始尺寸（桩 / 坏图）⇒ 当没有这张图，宁可少一颗也不能让排版按 0 高算。
        const size = frame.originalSize as { readonly width?: number; readonly height?: number } | undefined;
        const rawWidth = size?.width;
        const rawHeight = size?.height;
        const width = typeof rawWidth === 'number' && Number.isFinite(rawWidth) ? rawWidth : 0;
        const height = typeof rawHeight === 'number' && Number.isFinite(rawHeight) ? rawHeight : 0;
        if (width <= 0 || height <= 0) {
            this.hideConditionChest();
            return;
        }
        sprite.spriteFrame = frame;
        transform.setContentSize(width, height);
        sprite.node.active = true;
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
        // 池化复用：银币宝箱的 pop 还没播完，节点已被借给别的格 ⇒ 立刻停表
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
        // 归一系数按宽还是按高（细高的警示牌 69004 走按高），同一个理由必须在摆位之前写。
        this.iconHeightFit = content.iconHeightFit === true;
        // 同上：逐图纵向微调也是 `applyIconPlacement` 的入参，晚写就晚一帧。
        const rawLift = Number(content.iconLift);
        this.iconLift = Number.isFinite(rawLift) ? rawLift : 0;
        // 银币宝箱退场期间用帧快照顶替 `content.icon`：领取回包一到
        const popFrame = this.silverChestPopElapsed >= 0 ? this.silverChestPopFrame : null;
        this.setIcon(popFrame ?? content.icon);
        // 序列帧建筑（篝火）：静态帧刚刚写完再决定挂不挂实例 —— 判据就是有没有静态帧
        const seriesPrefab = this.iconSprite.spriteFrame !== null ? content.seriesPrefab ?? null : null;
        this.applySeriesVisual(seriesPrefab);
        // 点播轮数跟实例走：没实例（预制体加载失败 / 未解锁）就不该可点。
        this.seriesTapLoops = seriesPrefab !== null && !content.site
            ? Math.max(0, Math.floor(Number(content.seriesTapLoops) || 0))
            : 0;
        // 说明气泡的文案同理每帧对一遍。换文案就收起：站点节点池化复用
        const tapBubbleText = territoryDecorationBubbleText(content.site, content.bubbleText);
        if (tapBubbleText !== this.tapBubbleText) {
            this.tapBubbleText = tapBubbleText;
            this.tapBubbleElapsed = -1;
        }
        // 原地割草机（69023）：每 15s 前 3s 原地抖动 + 冒浓烟，后 12s 冷却回基准并收烟。
        // 必须在 `applyIconPlacement`（→ `writeIconScale`）之前写：抖动量是基准缩放的乘子。
        const mowerIdle = content.mowerIdle === true && !isHidden;
        if (this.mowerIdleActive !== mowerIdle) {
            this.mowerIdleActive = mowerIdle;
            this.mowerIdleElapsed = 0;
            this.mowerIdleStretchX = 1;
            this.mowerIdleStretchY = 1;
            if (!mowerIdle) this.hideMowerSmoke();
        }
        this.mowerSmokeFrames = mowerIdle ? content.mowerSmokeFrames ?? null : null;
        this.iconSprite.node.active = !isHidden;
        // 换帧后必须重算：不同建筑的 trim 偏移与画布尺寸都不同（见 applyIconPlacement）
        this.applyIconPlacement();
        // 装饰树「格内散落」：接在 `applyIconPlacement` 之后 —— 局部落点要读刚算好的归一系数。
        this.applyScatter(content);
        // 巡逻宝箱 3/4 级序列帧光环：排在 `applyIconPlacement` 之后 —— 它的缩放与落点要读
        this.applyChestAura(this.iconSprite.spriteFrame !== null ? content.auraPrefab ?? null : null);
        this.iconSprite.color = Color.WHITE;
        const captionFrame = isCondition ? content.conditionIcon ?? null : this.defaultCaptionFrame;
        this.captionSprite.spriteFrame = captionFrame;
        this.captionSprite.enabled = captionFrame !== null;
        this.captionSprite.node.active = !isHidden && !isLoading && isCondition && captionFrame !== null;
        this.captionSprite.type = isCondition ? Sprite.Type.SIMPLE : this.defaultCaptionType;
        this.captionSprite.color = isCondition ? Color.WHITE : content.tint;
        // 顺序有讲究：先写字符串，再排布 —— 条件格的位置是按实测文本宽算出来的
        this.captionLabel.string = content.caption;
        // 宝箱图标：只有「固定宝箱格 + 可激活」才有图 ⇒ 必须先落帧 / 量高
        this.applyConditionChest(content.conditionChestIcon ?? null, isCondition && !isHidden && !isLoading);
        this.applyCaptionPlacement();
        this.captionLabel.node.active = !isHidden && !isLoading && isCondition;
        this.captionLabel.color = isCondition ? content.conditionTextColor ?? defaultTextColor : defaultTextColor;
        this.renderLevelBubble(content);
        // 装饰格（木马玩具）本来没有业务可派发 ⇒ `interactive = false`；点播是纯表现
        this.button.interactable = (content.interactive || this.seriesTapLoops > 0 || this.tapBubbleText !== '')
            && !isLoading && !isHidden;
    }

    private renderLevelBubble(content: ITerritoryStationRender): void {
        // 说明气泡（装饰建筑点一下弹）：点了才算数 —— 与 `levelBubble` 的常驻展示互斥
        const tapBubble = this.tapBubbleText !== '' && this.tapBubbleElapsed >= 0;
        const text = tapBubble ? this.tapBubbleText : content.levelBubble ?? '';
        // 说明气泡用米白底图（2026-12-03 需求「点击领地装饰建筑弹出的对话使用白色的对话框」）
        const frame = tapBubble
            ? content.decorationBubbleFrame ?? content.levelBubbleFrame ?? null
            : content.levelBubbleFrame ?? null;
        const portrait = content.levelBubblePortrait ?? null;
        const portraitPlate = content.levelBubbleAvatarFrame ?? null;
        const portraitLevelFrame = content.levelBubbleLevelFrame ?? null;
        const portraitLevel = Math.max(0, Math.floor(content.levelBubbleLevel ?? 0));
        // 已通关 PVP 的问号徽标：无文字、无头像，只有「蓝底方图 + 灰盾问号」。
        const pvpBadge = content.levelBubblePvpBadge === true && content.levelBubblePortrait == null
            && content.levelBubbleIcon != null;
        const iconFrame = portrait ?? content.levelBubbleIcon ?? null;
        this.levelBubbleAnchorFrame = content.levelBubbleAnchorFrame ?? null;
        this.levelBubbleAnchorHeight = content.levelBubbleAnchorHeight ?? 0;
        // 需求 第 3 条：播放「宝箱还没点我」跳动时隐藏它的提示气泡。
        const preview = content.previewBubble === true;
        const visible = (text !== '' || pvpBadge) && frame !== null
            && (preview || this.levelBubbleAnchorHeight > 0 || (content.icon !== null && !content.isCondition))
            && !content.hidden && !content.isLoading && !this.hintBubbleSuppressed;
        /** 两棵互斥的气泡子树，同一格只显示其中一棵： 有体力图标（且不是头像 / 问号徽标）⇒ `ChestBubble` */
        const showChest = visible && !portrait && !pvpBadge && iconFrame !== null;
        this.chestBubbleNode.active = showChest;
        // 摇晃的时钟跟着显隐起停：收起（换格 / 领完 / 被藏）就归零，下次出现从 0 号相位起
        if (!showChest) this.resetChestBubbleShake();
        this.levelBubbleNode.active = visible && !showChest;
        this.chestBubbleButton.interactable = showChest && content.interactive;
        // 说明气泡本身也要可点（「再次点击气泡提前关闭」）—— 装饰格 `content.interactive` 恒 false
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
        // 尺寸与 sprite 类型每帧都对一遍：同一格可能从「编号气泡」变成「PVP 头像气泡」
        this.levelBubbleTransform.setContentSize(bubbleWidth, bubbleHeight);
        // 问号徽标是整张成品图（没有九宫格切边）⇒ `SIMPLE` 按节点尺寸铺满；
        this.levelBubbleSprite.type = pvpBadge ? Sprite.Type.SIMPLE : Sprite.Type.SLICED;
        this.levelBubbleSprite.spriteFrame = frame;
        // 头像气泡 / 问号徽标的编号文字 Label 藏掉，头像气泡的等级数字走 prefab 里那颗 11 号角标字。
        this.badgeLabel.string = portrait || pvpBadge ? '' : text;
        this.levelBubbleLevelLabel.string = portrait && portraitLevel > 0 ? String(portraitLevel) : '';
        this.badgeLabel.node.active = !portrait && !pvpBadge;
        this.levelBubbleLevelLabel.node.active = portrait !== null && portraitLevel > 0;
        this.themeLevelBubbleLabel();
        // 说明气泡是整句中文（12~13 字 ≈ 200px），88 宽的编号胶囊装不下 ⇒ 按实测宫格撑开。
        if (tapBubble) this.themeDecorationBubbleLabel();
        this.applyLevelBubbleLayout(iconFrame, portrait !== null, portraitPlate, portraitLevelFrame, portraitLevel, pvpBadge);
        // 整块版面排在 `applyLevelBubbleLayout` 之后：那一支会把文字按编号胶囊的 +5 摆一次
        if (tapBubble) this.applyDecorationBubbleLayout();
        this.applyLevelBubblePosition();
    }

    /** 说明气泡的文字样式（米白底图上的纯黑加粗字、不描边）。 */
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

    /** 按文字实测宽扩张装饰说明气泡并保持文本在白框正中。 */
    private applyDecorationBubbleLayout(): void {
        const label = this.badgeLabel;
        const labelTransform = this.badgeLabelTransform ?? label.node.getComponent(UITransform);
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

    /** 收起 `LevelBubble` 的每一层。 */
    private hideLevelBubbleLayers(): void {
        this.badgeLabel.node.active = false;
        this.levelBubbleLevelLabel.node.active = false;
        this.levelBubbleAvatarFrameSprite.node.active = false;
        this.levelBubbleIconSprite.node.active = false;
        this.levelBubbleLevelBadgeSprite.node.active = false;
    }

    /** 宝箱提示气泡（唯一写入口）：几何与文字样式由 prefab 的 `ChestBubble` 子树提供 */
    private renderChestBubble(
        frame: SpriteFrame | null, icon: SpriteFrame | null, text: string, textColor: Color | null,
    ): void {
        if (frame) this.chestBubbleSprite.spriteFrame = frame;
        if (icon) this.chestBubbleIconSprite.spriteFrame = icon;
        this.chestBubbleLabel.string = text;
        // 覆盖色（体力不足的随机条件红）只在这一帧生效，下一帧换格必须写回 prefab 原色。
        const color = textColor ?? this.defaultChestBubbleTextColor;
        if (color && !this.chestBubbleLabel.color.equals(color)) this.chestBubbleLabel.color = color;
        this.applyLevelBubblePosition();
    }

    /** 编号气泡的文字样式（唯一写入口，每次复用都走这里）。 */
    private themeLevelBubbleLabel(): void {
        const transform = this.badgeLabelTransform ?? this.badgeLabel.node.getComponent(UITransform);
        this.badgeLabel.fontSize = MAP_MARKER_BADGE_FONT_SIZE;
        this.badgeLabel.lineHeight = MAP_MARKER_BADGE_LINE_HEIGHT;
        this.badgeLabel.isBold = MAP_MARKER_BADGE_BOLD;
        this.badgeLabel.spacingX = MAP_MARKER_BADGE_SPACING_X;
        this.badgeLabel.enableOutline = false;
        this.badgeLabel.outlineWidth = 0;
        this.badgeLabel.color = Color.WHITE;
        if (transform) transform.setContentSize(MAP_MARKER_BADGE_WIDTH, MAP_MARKER_BADGE_HEIGHT);
        this.badgeLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
        this.badgeLabel.verticalAlign = Label.VerticalAlign.CENTER;
        this.badgeLabel.overflow = Label.Overflow.SHRINK;
        const opacity = this.badgeLabelOpacity ?? this.badgeLabel.node.getComponent(UIOpacity);
        if (opacity) opacity.opacity = 255;
    }

    /** 统一刷新 LevelBubble 内容布局（编号胶囊 / PVP 头像 / 已通关徽标）。 */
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
        if (avatarFrame) plate.spriteFrame = avatarFrame;
        const levelBadge = this.levelBubbleLevelBadgeSprite;
        levelBadge.node.active = isPortrait && levelFrame !== null && level > 0;
        if (levelFrame) levelBadge.spriteFrame = levelFrame;
        const icon = this.levelBubbleIconSprite;
        if (!iconFrame) {
            icon.node.active = false;
            this.badgeLabel.node.setPosition(0, MAP_MARKER_BADGE_TEXT_Y, 0);
            return;
        }
        icon.spriteFrame = iconFrame;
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
            // PVP 头像按「红色圆角主体」居中，不是按气泡节点中心：底图下面还有一条
            const point = territoryPvpBubblePortraitPosition(iconFrame, iconSize);
            icon.node.setPosition(point.x, point.y, 0);
        }
    }

    /** 两棵互斥气泡的落点（唯一写入口）。 */
    private applyLevelBubblePosition(): void {
        const offsets = this.localOffsets;
        if (!offsets) return;
        const top = this.mapY + this.guideShiftY + this.modelTopOffset();
        // BOSS 关承载格（2026-12-07）：这一格没有建筑帧（已让位给 BOSS 待机形象），
        // 横坐标取格心（不叠 `Icon` 的 x 偏移）。
        // 🔴 `levelBubbleAnchorHeight` 是「**可见顶端**到格心的距离」（`TerritoryBossGuardView.topOf`
        // 按骨架 artboard 的 `y / height` 实测，已含原点偏移与描边副本的 1.08），不再除以 2 ——
        // 半高只到胸口，气泡会压在 BOSS 身上（12-08 两张用户截图）。见 §150 / §153。
        if (this.levelBubbleAnchorHeight > 0) {
            const bossX = this.mapX + this.guideShiftX;
            // 空隙走 BOSS 档自己的 2px（需求「在模型上方大约 2~3px」）——
            // 不再叠加 `mapMarkerBadgeY` 的默认 3px，否则两处一加就是 5px。
            this.placeBubble(this.levelBubbleNode, this.levelBubbleTransform, bossX, top, this.mapZ,
                TERRITORY_BOSS_BUBBLE_GAP_PX);
            this.placeBubble(this.chestBubbleNode, this.chestBubbleTransform,
                bossX + this.chestBubbleShakeX, top, this.mapZ, TERRITORY_BOSS_BUBBLE_GAP_PX);
            return;
        }
        const x = this.mapX + this.guideShiftX + offsets.icon.x;
        const z = this.mapZ + offsets.icon.z;
        this.placeBubble(this.levelBubbleNode, this.levelBubbleTransform, x, top, z);
        // 体力气泡多一笔常驻摇晃的横移（`stepChestBubbleShake` 每帧写，静止段是 0）
        this.placeBubble(this.chestBubbleNode, this.chestBubbleTransform, x + this.chestBubbleShakeX, top, z);
    }

    /**
     * **模型可见顶**相对格心的距离（地图像素）。
     *
     * 关卡编号气泡、体力气泡、以及徽标层的「解锁条件」气泡**共用这一把尺**
     * （`TerritoryMapView` 通过它算条件气泡落点）：三处各写一套，改一次模型高度
     * 就会出现「编号贴着顶、条件气泡悬在半空」。
     *
     * 四档来源（2026-12-11 第 186f 批扩到「任意模型」）：
     * ① 模型 prefab 里挂了 `bubbleAnchor` 空节点 ⇒ 直接取它的局部 `y`（美术说了算，
     *    与 BOSS 守卫同一个约定：宝箱 / 角色 / 坐骑想贴哪就贴哪）；
     * ② BOSS 承载格 ⇒ `levelBubbleAnchorHeight`（骨架 artboard 实测）；
     * ③ 预告格（`icon: null`）⇒ 虚影帧 `levelBubbleAnchorFrame` 的可见高；
     * ④ 普通建筑 / 宝箱 ⇒ 自身 `Icon` 帧的可见高（含底部对齐与逐图 `iconLift`）。
     *
     * 🔴 静态帧之外还要看 **`Icon` 子树**：序列帧建筑（篝火）、角色预制体的实际高度
     * 可能比那张当尺子的静态帧更高 —— 只看帧就会把气泡压进模型里（用户截图）。
     * 取两者的**较大值**，所以「帧高估」与「子树更高」都不会让气泡落下去。
     *
     * 没有帧（纯锁格 / 提示层）时给 0：气泡就贴格心，不凭空飘 40px。
     */
    modelTopOffset(): number {
        const offsets = this.localOffsets;
        // 条件格（还没解锁）：这一格**没有实心模型**，屏上只有「宝箱图标 + 价格」那一块 UI，
        // 所以气泡要压在那块 UI 的顶上。按帧估高会拿到池化残留的上一格帧、或算成 0，
        // 表现为气泡贴在格心、整颗盖住自家的宝箱图标（12-11 用户截图 387 格）。
        // 🔴 预告关卡的虚影锚点帧（`levelBubbleAnchorFrame`）例外：那一档是「未通过关卡的红编号气泡」，
        // 它必须抬到虚影建筑顶上，不能退回条件块。
        if (this.conditionMode && !this.levelBubbleAnchorFrame) return this.conditionBlockTop();
        if (!offsets) return 0;
        const anchorTop = this.bubbleAnchorTop();
        if (anchorTop !== null) return anchorTop;
        if (this.levelBubbleAnchorHeight > 0) return this.levelBubbleAnchorHeight;
        // 预告格：站点自身没有实心建筑（`icon: null`），改按虚影那张帧算可见高。
        // 🔴 `Icon` 的 Sprite 被关掉（条件格 / 散落树 / 已领取）时**别用它的帧**：
        // 站点节点是池化复用的，那还是上一格的帧，量出来的高度与这一格毫无关系。
        const ownFrame = this.iconSprite.enabled === false ? null : this.iconSprite.spriteFrame;
        const anchorFrame = this.levelBubbleAnchorFrame ?? ownFrame;
        const anchorScale = this.levelBubbleAnchorFrame
            ? this.previewAnchorScale() : this.iconBaseScale;
        const height = anchorFrame && anchorFrame.originalSize.height > 0
            ? anchorFrame.rect.height * this.iconTransform.contentSize.height
                / anchorFrame.originalSize.height * anchorScale : 0;
        // 🔴 兜底：`contentSize` / `originalSize` 为 0 的那一拍（坏帧、正在换图）原式给 0，
        // 气泡就贴到格心、把模型整个盖住。按**可见框自身的比例**再估一版：
        // 屏上可见高 = 归一宽 × (rect.h / rect.w) × `buildSize`（与 `applyIconPlacement` 同一把尺，
        // 只是不读 `contentSize`）。体量倍率取本帧写入的 `iconSizeScale`，不取可能残留的 `iconBaseScale`。
        const resolvedHeight = height > 0 ? height : this.visibleHeightByFrame(anchorFrame);
        const lift = this.bottomAnchored ? resolvedHeight / 2 - TERRITORY_BOTTOM_ANCHOR_DROP_PX : 0;
        // 逐图微调也要跟着走：建筑整体上移 N px 后，气泡若留在原处会「压顶 / 悬空」。
        const frameTop = offsets.icon.y + lift + resolvedHeight / 2 + this.iconLift;
        return Math.max(frameTop, this.subtreeTopOffset());
    }

    /**
     * 条件格那一块 UI 的**可见顶**（相对格心，地图像素）。
     *
     * 块 =「宝箱图标（可选）+ 价格行」，`applyCaptionPlacement` 用 `territoryConditionBlockLayout`
     * 把它绕「格心 + 上抬量」居中摆放。气泡落点必须压在这块上面 ——
     * 拿帧估高的话，宝箱图标越高、气泡就越钻进图标里。
     */
    private conditionBlockTop(): number {
        const iconHeight = this.readCaptionIconHeight() * CONDITION_ICON_SCALE;
        const chestHeight = this.conditionChestHeight > 0
            ? this.conditionChestHeight * TERRITORY_CONDITION_CHEST_SCALE : 0;
        const block = territoryConditionBlockLayout(iconHeight, chestHeight);
        return block.chestY !== 0 ? block.chestY + chestHeight / 2 : block.rowY + iconHeight / 2;
    }

    /** 只按帧的可见框比例估屏上可见高（不读 `contentSize`，供坏尺寸 / 换图那一拍兜底）。 */
    private visibleHeightByFrame(frame: SpriteFrame | null): number {
        const rect = frame?.rect;
        if (!rect || !(rect.width > 0) || !(rect.height > 0)) return 0;
        // 与 `applyIconPlacement` **同一个**归一系数：按可见宽归一时 84×(h/w)；
        // 按可见高归一（`iconHeightFit`）时屏上高恒为 84 —— 手抄一份就会在细高图上偏出半格。
        return rect.height * this.iconNormFactor(rect.width, rect.height) * this.iconSizeScale;
    }

    /**
     * 归一系数：默认「可见宽 ⇒ `BUILDING_VISIBLE_WIDTH`」（所有建筑同宽）；
     * {@link iconHeightFit} 时改成「可见高 ⇒ 同一个数」（细高的图按宽归一会高得离谱）。
     */
    private iconNormFactor(visibleWidth: number, visibleHeight: number): number {
        const base = this.iconHeightFit ? visibleHeight : visibleWidth;
        return base > 0 ? BUILDING_VISIBLE_WIDTH / base : 1;
    }

    /** 模型 prefab 里的 `bubbleAnchor`（局部 `y` = 可见顶，地图像素）；没有 ⇒ `null`。 */
    private bubbleAnchorTop(): number | null {
        const anchor = this.findBubbleAnchor(this.iconSprite.node) ?? this.findBubbleAnchor(this.node);
        if (!anchor) return null;
        const world = anchor.worldPosition;
        const local = this.stationLocalY(world ? world.y : 0);
        return Number.isFinite(local) ? local : null;
    }

    /** 深搜**可见**的 `bubbleAnchor`（模型 prefab 层级任意深，与 BOSS 守卫同一约定）。 */
    private findBubbleAnchor(root: Node | null): Node | null {
        if (!root || root.isValid === false || root.activeInHierarchy === false) return null;
        const stack = this.topWalk;
        stack.length = 0;
        stack.push(root);
        while (stack.length) {
            const node = stack.pop()!;
            if (node.name === TERRITORY_MODEL_BUBBLE_ANCHOR) return node;
            this.pushVisibleChildren(node, stack);
        }
        return null;
    }

    /** 子节点入栈（`active === false` 的整枝跳过；桩节点没有 `children` 也不炸）。 */
    private pushVisibleChildren(node: Node, stack: Node[]): void {
        const children = node.children;
        if (!children || !children.length) return;
        for (const child of children) {
            if (child && child.activeInHierarchy !== false) stack.push(child);
        }
    }

    /**
     * `Icon` 子树里**可见精灵**的最高点（相对格心，地图像素）。
     *
     * 序列帧建筑 / 角色预制体挂在 `Icon` 下，自己的 `Sprite` 帧才是屏上实际高度；
     * 逐节点按「帧的 trim 可见高 × 世界缩放」算，比 `UITransform.getBoundingBox()` 准
     * （后者带透明留白，会把气泡抬得老高）。
     */
    private subtreeTopOffset(): number {
        let top = Number.NEGATIVE_INFINITY;
        const stack = this.topWalk;
        stack.length = 0;
        stack.push(this.iconSprite.node);
        while (stack.length) {
            const node = stack.pop()!;
            const measured = this.spriteTopOffset(node);
            if (measured !== null && measured > top) top = measured;
            this.pushVisibleChildren(node, stack);
        }
        return Number.isFinite(top) ? top : 0;
    }

    /** 单个精灵节点的可见顶（相对格心）；没帧 / 尺寸非法 ⇒ `null`。 */
    private spriteTopOffset(node: Node): number | null {
        if (node.activeInHierarchy === false) return null;
        const sprite = node.getComponent(Sprite);
        const transform = node.getComponent(UITransform);
        const frame = sprite?.spriteFrame;
        const canvas = frame?.originalSize;
        const trimmed = frame?.rect;
        const size = transform?.contentSize;
        if (!sprite || !transform || !frame || !canvas || !trimmed || !size) return null;
        // 🔴 关掉的 Sprite 不参与量高：`Icon` 的帧在池化复用后还是上一格的，
        // 散落树模式下 `Icon` 也刻意只当几何尺子（`applyScatter` 会关掉它）。
        if (sprite.enabled === false) return null;
        if (!(canvas.height > 0) || !(size.height > 0) || !(trimmed.height > 0)) return null;
        const worldScale = node.worldScale;
        const scaleY = worldScale ? worldScale.y : 1;
        if (!(scaleY > 0)) return null;
        const canvasScaleY = size.height / canvas.height;
        // 可见区中心相对节点 = `frame.offset.y`（trim 补偿），顶边再抬半个可见高。
        const topWorld = node.worldPosition.y
            + (trimmed.height / 2 + frame.offset.y) * canvasScaleY * scaleY;
        const local = this.stationLocalY(topWorld);
        return Number.isFinite(local) ? local : null;
    }

    /** 世界 `y` ⇒ 站点根局部 `y`（站点根无旋转，只按世界缩放折算）。 */
    private stationLocalY(worldY: number): number {
        const root = this.node;
        const scaleY = root.worldScale ? root.worldScale.y : 1;
        return (worldY - root.worldPosition.y) / (scaleY > 0 ? scaleY : 1);
    }

    /** 按底图高度把气泡中心抬到「可见顶 + 可见半高 + 空隙」（空隙缺省 3px）。 */
    private placeBubble(
        node: Node,
        transform: UITransform,
        x: number,
        top: number,
        z: number,
        gap = MAP_MARKER_BADGE_GAP_PX,
    ): void {
        // 🔴 缩放过的气泡（`TERRITORY_PVP_BUBBLE_SCALE` / 引导抖动）contentSize 还是原尺寸，
        // 可见高必须按实际缩放算：否则 0.9 那一档被当成 103 高 ⇒ 气泡比建筑多悬 5px。
        const scaleY = node.scale && node.scale.y > 0 ? node.scale.y : 1;
        const bubbleHeight = (transform.contentSize.height > 0
            ? transform.contentSize.height : MAP_MARKER_BUBBLE_HEIGHT) * scaleY;
        const y = mapMarkerBadgeY(top, bubbleHeight, gap);
        const pos = node.position;
        if (pos && pos.x === x && pos.y === y && pos.z === z) return;
        node.setPosition(x, y, z);
    }

    /** 预告气泡锚点帧的缩放：逐字复刻 `applyIconPlacement` 的归一系数，只是把帧换成虚影那张。 */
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
        // 装饰格的「点播」（木马玩具 `69006`）：只让玩具自己动两下，不派发任何业务事件。
        if (this.seriesTapLoops > 0 && !this.site) {
            this.playSeriesAnimation();
            return;
        }
        // 装饰格的说明气泡（推土机 / 添加门 / 放大门）：点一下弹、再点一下收起，同样不派发事件。
        if (this.tapBubbleText !== '' && !this.site) {
            this.toggleDecorationBubble();
            return;
        }
        // 起始格也经过地图的输入锁。
        if (this.chapterEntry || this.site) {
            EventMgr.instance.emit(TERRITORY_EVENTS.STATION_TAP, { target: this.site });
        }
    };

    /** 把序列帧实例从第 0 帧重播 `loops` 轮（点播建筑用，木马玩具 `69006`）。 */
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

    /** 点开 / 收起说明气泡（装饰建筑点一下弹一句提示）。 */
    toggleDecorationBubble(): boolean {
        if (this.tapBubbleText === '') return false;
        // 点建筑 / 点气泡走同一个出口 ⇒ 抖动也只在这里登记一次，两处入口不会一个晃一个不晃。
        this.playTapShake();
        this.tapBubbleElapsed = this.tapBubbleElapsed >= 0 ? -1 : 0;
        if (this.lastContent) this.render(this.lastContent);
        return true;
    }

    /** 登记一次点击抖动（装饰建筑的横向「晃两下」）。 */
    private playTapShake(): void {
        this.tapShakeElapsed = 0;
        this.tapShakeOffsetX = 0;
    }

    /** 点击抖动的逐帧推进；没在抖时一次数值比较就早退。 */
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

    /** 体力气泡的常驻摇晃逐帧推进（晃 0.3s ⇒ 停 3s ⇒ 再晃，无限循环）。 */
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

    /** 说明气泡的逐帧倒计时；没在展示时一次数值比较就早退。 */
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
        this.iconSprite.spriteFrame = frame;
        // 序列帧建筑在位时 `Icon` 只当几何尺子用（`applyIconPlacement` 读它的帧算缩放 / 偏移）
        this.iconSprite.enabled = frame !== null && this.seriesNode === null;
    }

    /** 挂 / 拆 / 换序列帧建筑实例（`content.seriesPrefab`，目前只有 `69009` 篝火）。 */
    private applySeriesVisual(prefab: Prefab | null): void {
        if (this.seriesNode !== null && this.seriesSource === prefab) {
            // 同一份不许重建，但纵偏移要每帧对一遍：`Icon` 上那张静态帧可能被换掉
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
            // 局部 Y 不是 0：两张图的可见底边要对齐（见 `seriesBottomLift`）。
            node.setPosition(0, this.seriesBottomLift(node), 0);
            // 生成淡入只作用在 `Icon` 这一层（`setSpawnOpacity` 逐个节点写 `UIOpacity`）⇒
            const opacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
            opacity.opacity = Math.round(this.spawnOpacity * 255);
            this.seriesNode = node;
            this.seriesSource = prefab;
            this.spawnOpacities = null;
        }
        // 实例增 / 删都会改变「静态图该不该画」⇒ 重跑一次开关判定（帧没变，只刷 `enabled`）。
        this.setIcon(this.iconSprite.spriteFrame);
    }

    /** 挂 / 拆 / 换宝箱光环实例，pose 由 territoryMonsterBoxAuraMapPose 计算。 */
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
        opacity.opacity = Math.round(this.spawnOpacity * 255);
        this.auraNode = node;
        this.auraSource = prefab;
        this.spawnOpacities = null;
    }

    /** 计算序列帧建筑与原静态 Icon 底部对齐的纵向偏移。 */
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
        this.levelBubbleAnchorHeight = 0;
        if (this.button && this.button.isValid !== false && this.button.node?.isValid) {
            this.button.node.off(Button.EventType.CLICK, this.handleClick, this);
        }
        if (this.levelBubbleButton && this.levelBubbleButton.isValid !== false && this.levelBubbleButton.node?.isValid) {
            this.levelBubbleButton.node.off(Button.EventType.CLICK, this.handleClick, this);
        }
        if (this.chestBubbleButton && this.chestBubbleButton.isValid !== false && this.chestBubbleButton.node?.isValid) {
            this.chestBubbleButton.node.off(Button.EventType.CLICK, this.handleClick, this);
        }
        for (const visual of [
            this.iconSprite?.node ?? null,
            this.captionSprite?.node ?? null,
            this.conditionChestSprite?.node ?? null,
            this.captionLabel?.node ?? null,
            this.levelBubbleNode,
            this.chestBubbleNode,
        ]) {
            if (visual?.isValid && visual.parent !== this.node) visual.destroy();
        }
        this.conditionChestHeight = 0;
        // 序列帧建筑实例挂在共享图层的 `Icon` 下，不随命中根节点一起销毁 ⇒ 单独拆。
        if (this.seriesNode && this.seriesNode.isValid) this.seriesNode.destroy();
        this.seriesNode = null;
        this.seriesSource = null;
        // 宝箱光环实例同理（也在 `Icon` 之下）。
        if (this.auraNode && this.auraNode.isValid) this.auraNode.destroy();
        this.auraNode = null;
        this.auraSource = null;
        // 原地割草机浓烟节点也在 `Icon` 之下，拆掉并复位间歇状态。
        if (this.mowerSmokeNode && this.mowerSmokeNode.isValid) this.mowerSmokeNode.destroy();
        this.mowerSmokeNode = null;
        this.mowerSmokeSprite = null;
        this.mowerSmokeFrames = null;
        this.mowerIdleActive = false;
        this.mowerIdleElapsed = 0;
        this.mowerIdleStretchX = 1;
        this.mowerIdleStretchY = 1;
        // 点播轮数也要归零：命中区与视觉节点不在一棵树上，单留下它会让一个"已拆掉"的视图
        this.seriesTapLoops = 0;
        // 同理：气泡文案与倒计时都归零，否则拆掉的视图还"可点"（`button.interactable` 按它放开）
        this.tapBubbleText = '';
        this.tapBubbleElapsed = -1;
        // 点击抖动同样归零：偏移不清，下一次复用这颗节点会先偏着出现一帧。
        this.tapShakeElapsed = -1;
        this.tapShakeOffsetX = 0;
        this.spawnOpacities = null;
        // 散落树丛的克隆节点挂在 `Icon` 之下，会随它一起销毁 ⇒ 这里只清引用与口径，
        // 免得下一次复用这颗视图时 `layoutScatter` 拿旧树去摆已经死掉的节点。
        this.scatterTrees = EMPTY_SCATTER;
        this.scatterNodes.length = 0;
        this.site = null;
        this.lastContent = null;
        this.chestHintOffsetY = 0;
        this.hintBubbleSuppressed = false;
    }

    /** 页面销毁时，共享层会随页面一起释放。此时子节点组件引用已被引擎置空，标记已销毁避免父节点收尾重复访问。 */
    protected onDestroy(): void {
        this.isDisposed = true;
        this.spawnOpacities = null;
        this.site = null;
        this.lastContent = null;
        this.mowerSmokeNode = null;
        this.mowerSmokeSprite = null;
        this.mowerSmokeFrames = null;
        this.mowerIdleActive = false;
        this.mowerIdleElapsed = 0;
        this.mowerIdleStretchX = 1;
        this.mowerIdleStretchY = 1;
    }
}
