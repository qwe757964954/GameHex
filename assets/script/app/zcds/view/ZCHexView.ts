/**
 * 单格地块视图：地形填充、图标 / 建筑、血条、激活表现、野怪集火按钮。
 * 状态只读（`IZCHexPresentation` 由渲染层给），本文件不写模型；表现参数与几何常量集中在这里。
 * 设计口径与踩坑史见 docs/ZCHexView设计决策.md。
 */
import { ZCBuildingType, ZCTileState, type DeepReadonly } from '../model/ZCGameTypes';
import type { ZCUnitDefinition } from '../model/ZCCombatCatalog';
import {
    easing,
    _decorator,
    Button,
    Color,
    Component,
    Graphics,
    instantiate,
    Label,
    Node,
    Prefab,
    ProgressBar,
    sp,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Vec3,
} from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { ZCGameUiEvent } from './ZCGameHudEvents';
import { ZC_MONSTER_HEALTH_BAR_GAP, ZC_SPINE_CANVAS_TARGET_HEIGHT } from './ZCUnitView';

import type { ZCCaptainRespawn } from '../model/ZCGameRenderFrame';
import type {
    ZCBuildingCooldownState,
    ZCFaction,
    ZCHexActivation,
    ZCHexState,
} from '../model/ZCGameModel';
import {
    ZC_CLIENT_COLORS, ZC_GATE_COOLDOWN_TINT, ZC_HEX_PULSE_TINTS, ZC_HEX_UI_COLORS,
    ZC_MONSTER_FOCUS_COLORS, ZC_MONSTER_TINT_STATES, ZC_TERRITORY_FILL_ALPHA,
    zcDeepFactionColor, zcFactionColor, zcRuinsFactionColor, zcTowardWhite,
} from './ZCTheme';
// 提示描边与领地轮廓共用同一份顶面顶点口径与内缩比例：这条线也要"贴着台面边缘"，
// 自己抄一份顶点迟早会和轮廓错开半个像素。
import { ZC_OUTLINE_HEX_POINTS } from './ZCOutlineLayer';
import { ZCHealthBarDamageTrail } from './ZCHealthBarDamageTrail';
import { tileTypeFromLegacyHex, ZCPvpTileType } from '../model/ZCPvpTileRules';
import { ZCOwner } from '../model/ZCMapConfig';
import {
    neutralResourceItemOf, neutralResourceVisualOf, ZCNeutralResourceType, ZCNeutralResourceVisual,
    type IZCNeutralResourceItem, type ZCGateEffect,
} from '../model/ZCNeutralResourceGroup';
import {
    ZC_MONSTER_FOCUS_GAP_ABOVE_BAR,
    zcMonsterFocusButtonY,
    zcMonsterFocusLabelY,
    zcMonsterFocusSpineArtLiftPx,
    zcMonsterFocusSpineScale,
    zcMonsterFocusSpineVisualOf,
    zcMonsterFocusSpineY,
    zcMonsterIdleTimeScale,
    zcMonsterTintStateOf,
    ZC_MONSTER_TINTS,
    ZCMonsterFocusSpineVisual,
    ZCMonsterTintState,
} from '../model/ZCMonsterPresentation';
import {
    ZC_CARD_FADE_START_PROGRESS,
    ZC_CARD_REVEAL_SECONDS,
    ZC_CARD_START_SECONDS,
    ZC_HEX_ACTIVATION_SECONDS,
    ZC_HEX_BUILDING_SECONDS,
    ZC_HEX_NEIGHBOR_SPAWN_SECONDS,
    ZC_HEX_SHRINK_SECONDS,
} from '../model/ZCBattlePresentationQueue';
import { clamp01, HEX_FLIP_GLOW_MASK_OFFSET_Y, HEX_FLIP_GROUND_GLOW_ALPHA, HEX_FLIP_IDLE_FX, HEX_FLIP_PIVOT_LIFT, HEX_PULSE_FRAME_COUNT, HEX_PULSE_FRAME_HIDDEN, HEX_PULSE_FRAME_SECONDS, hexCollapseProgress, hexFlipFoldProgress, hexFlipGroundGlowStrength, hexPulseFx, hexShrinkFx, type IZCHexFlipFx } from '../../../core/hex/HexFlipPresentation';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT, HEX_GRID_FACE_WIDTH } from '../../../core/hex/HexGridLayout';
import {
    BUILDING_POP_FROM_SCALE,
    BUILDING_SHAKE_STRETCH,
    DEVELOPABLE_SPAWN_FROM_SCALE,
    developableSpawnOpacity,
    elasticPopScale,
    isHealthBarVisible,
    pickHealthBarFill,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakeScaleX,
    spawnShakeScaleY,
    territoryTintOwner,
    updateHealthBar,
    healthBarRatio,
    ZC_HINT_GLOW_RING_ALPHAS,
    ZC_LAND_TOP_CENTER_LIFT,
    ZC_NEUTRAL_HINT_MIN_ALPHA,
    ZC_NEUTRAL_HINT_PULSE_MAX_MIX,
    ZC_NEUTRAL_HINT_PULSE_WIDTH,
} from './ZCGameViewUtil';

const { ccclass, property } = _decorator;

const MONSTER_FOCUS_STYLE = {
    /** 未解锁不出文案：`text` 留空串（`styleKey` 仍靠它取色），真正隐藏的是 `node.active = false`。 */
    locked: { text: '', color: ZC_MONSTER_FOCUS_COLORS.locked },
    focus: { text: '集火野怪', color: ZC_MONSTER_FOCUS_COLORS.focus },
    cancel: { text: '取消集火', color: ZC_MONSTER_FOCUS_COLORS.cancel },
} as const;
type ZCMonsterFocusStyleKey = keyof typeof MONSTER_FOCUS_STYLE;

/**
 * 野怪集火按钮**底边**与血条**顶边**的间距（屏幕 px）。真源在 `model/ZCMonsterPresentation`，
 * 这里只做再导出；别与血条的 `ZC_MONSTER_HEALTH_BAR_GAP`（模型头顶 → 血条底边）混着改。
 */
export { ZC_MONSTER_FOCUS_GAP_ABOVE_BAR };

/**
 * 集火按钮底特效的动画名（skel 里唯一一条 `action`）：改名要同步 skel，否则静默不播。
 * 可点循环 / 未解锁定格倒数第 2 帧，判据见 `zcMonsterFocusSpineVisualOf`。
 */
const MONSTER_FOCUS_SPINE_ANIMATION = 'action';
/** 拿不到附件时间轴时的兜底回退量（30fps 一帧）。 不能按「总时长 − 一帧」定位：末帧已淡到几乎透明，按钮会看着像空的。 */
const MONSTER_FOCUS_LOCKED_TAIL_SECONDS = 1 / 30;
/**
 * 集火特效「未激活 / 未解锁」的压灰色。spine 顶点色是**乘算**（同 `ZC_MONSTER_SLEEP_GRAY`）：
 * 这是压暗倍率而非灰度遮罩，黄剑会变暗黄。要真灰度只能换材质，会丢插槽色/透明度动画。
 */
const MONSTER_FOCUS_DIM_TINT = ZC_MONSTER_FOCUS_COLORS.dimTint;
/** 时间轴形状：只取定格要用的两个字段，避免依赖 `sp.spine` 的具体类型声明。 */
interface IZCMonsterFocusTimeline {
    readonly frames?: ArrayLike<number>;
    readonly attachmentNames?: readonly unknown[];
}
interface IZCMonsterFocusAnimation {
    readonly duration: number;
    readonly timelines?: readonly IZCMonsterFocusTimeline[];
}
/**
 * 附件时间轴上「倒数第 2 帧」的定格时刻（秒）。
 * 🔴 必须走附件时间轴：按总时长回退会落在几乎透明的末帧（墨迹后还有淡出关键帧）。
 * 取倒数第 2 格 [自身起点, 下一格起点) 的中点，与 fps / 帧数无关。
 */
function monsterFocusLockedTime(animation: IZCMonsterFocusAnimation): number {
    const frames = monsterFocusInkFrames(animation);
    if (frames.length >= 2) {
        const from = frames[frames.length - 2];
        const to = frames[frames.length - 1];
        return from + (to - from) * 0.5;
    }
    return Math.max(0, animation.duration - MONSTER_FOCUS_LOCKED_TAIL_SECONDS);
}
/** 取帧数最多的那条附件时间轴（= 墨迹翻页）；运行时结构对不上就返回空数组走兜底。 */
function monsterFocusInkFrames(animation: IZCMonsterFocusAnimation): ArrayLike<number> {
    const timelines = animation.timelines;
    if (!timelines) return [];
    let best: ArrayLike<number> = [];
    for (let i = 0; i < timelines.length; i += 1) {
        const timeline = timelines[i];
        const frames = timeline.frames;
        // 只认附件时间轴（`attachmentNames` 是它的独有字段）：骨骼/变形时间轴的帧数更多，
        // 混进来会把定格点算到别的轨道上。
        if (!frames || !timeline.attachmentNames || frames.length <= best.length) continue;
        best = frames;
    }
    return best;
}
const BUILDING_SYMBOLS: Readonly<Record<ZCBuildingType, string>> = {
    none: '', hq: '城', mine: '金', barracks: '兵', tower: '塔',
};

function towerUnlockSecondsRemaining(item: IZCNeutralResourceItem | null | undefined, now: number): number {
    if (item?.resourceType !== ZCNeutralResourceType.Tower) return 0;
    return Math.max(0, (item.unlockSeconds ?? 0) - now);
}
/** 中立资源点文字兜底：只有还没出美术图的 `unit_cap` / `artifact_charge` 会落到这里。 */
const NEUTRAL_RESOURCE_LABELS: Readonly<Record<string, string>> = {
    chest: '宝箱', gold: '金币', mine: '金矿', unit_cap: '兵力', artifact_charge: '神器',
    barracks: '兵营', buff: 'Buff', gate: '强化门', extension: '衍生地块',
    portal: '传送门', horn: '号角', monster: '野怪', tower: '防御塔位',
};
// 三个「格内图标落点」下面的 y 都是 BuildingLayer 内的局部坐标。
// 详见 docs/ZCHexView设计决策.md §1。

/** 资源图标目标边长（对齐格子 128×128）。节点尺寸会被 `SpriteFrame.rect` 覆写， 230×230 的神器图会溢出格子，必须按最大边等比缩。 */
const RESOURCE_ICON_TARGET_SIZE = 128;
const NEUTRAL_FEATURE_ICON_SCALE = 0.85;
/**
 * 中立资源图标的**逐表现键**附加倍率，叠在 `NEUTRAL_FEATURE_ICON_SCALE` 之上。
 * 0.85 按画布缩，但各图 alpha 包围盒占比差很多（horn 90% / portal 76% / mine 45% /
 * gold 27%），同一系数下传送门仍偏大 ⇒ 只给 `portal` 再压 0.85（实得 0.7225）。
 */
const NEUTRAL_RESOURCE_ICON_RATIO: Readonly<Record<string, number>> = {
    portal: 0.85,
};

/** 中立资源图标最终等比缩放 = 画布归一 × 趣味资源基准 × 逐键倍率（纯函数，零 `cc`）。 */
export function zcNeutralResourceIconScale(
    visual: string | null | undefined,
    frame: SpriteFrame | null | undefined,
    hasFeature: boolean,
): number {
    const featureScale = hasFeature ? NEUTRAL_FEATURE_ICON_SCALE : 1;
    const ratio = (visual && NEUTRAL_RESOURCE_ICON_RATIO[visual]) || 1;
    return resourceIconScale(frame) * featureScale * ratio;
}
/** 中立资源统一上移量随格面高度缩放，图标、Spine 与兵团预览共用。*/
export const NEUTRAL_RESOURCE_LIFT = HEX_GRID_FACE_HEIGHT * 0.08;
/**
 * 中立资源格内**单位形象**的统一下移量（设计单位，y 向下为正）。
 *
 * 兵团（`unit_cap`）与野怪共用同一个量：两者的脚底原本都落在格心偏上，角色一有身高，
 * 视觉重心就整个压在上半格（实机看图：兵站在格子上半截、下半截空一片）。
 * 下移 30 后「角色含身高」的中线与格面中心重合。2026-12-03 需求口径。
 *
 * 🔴 只作用于**格内单位**：地块类型图标、价格行、资源图标仍走 `NEUTRAL_RESOURCE_LIFT`，别混。
 */
export const RESOURCE_UNIT_DROP_Y = 30;
const GATE_COOLDOWN_TINT = ZC_GATE_COOLDOWN_TINT;

/**
 * 野怪三态染色的 `Color` 实例（数字真源在 `model/ZCMonsterPresentation`）。
 * 🔴 `Skeleton.color` 的 setter 会拷贝，共享安全；但 `renderContent` 每帧都走，实例必须常驻。
 */
const MONSTER_TINT_COLORS: Readonly<Record<ZCMonsterTintState, Color>> = Object.freeze({
    sleep: ZC_MONSTER_TINT_STATES.sleep,
    awake: ZC_MONSTER_TINT_STATES.awake,
    captured: Color.WHITE,
});

/**
 * 自选阶段中立资源占位图（`image/gameui/whh`）额外乘的缩放。
 * `whh` 内容几乎占满 118×138 画布，而资源图只占约 67% ⇒ 同一归一系数下问号大一圈；
 * 0.7 压回宝箱的视觉体量。换占位图（`ArtPaths.NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME`）要重标。
 */
const UNKNOWN_RESOURCE_ICON_RATIO = 0.7;

/**
 * 已建建筑外观（`buildingSprite`）的基准缩放；`applyBuildingScale` 是唯一写入口，不能只改 prefab。
 * 改这个值必须同步重标 `ZCGameViewUtil.FLOAT_TEXT_GOLD_INCOME_TOP_PX`（起飞点 = `90 × 本值 / 2`，
 * `zcds-float-text-gold-income` 会从 prefab 反算卡住）。
 */
const BUILDING_ICON_SCALE = 0.612;

/**
 * 按建筑类型再乘的基准倍率（叠在 `BUILDING_ICON_SCALE` 之上）：`hq` ×1.332、`mine` ×1.32、`barracks` ×0.9。
 *
 * 2026-12-09 用户「主城和金矿建筑改大 1.2 倍，兵营建筑统一再缩小成 0.9，使得建筑大小比较统一」：
 * 主城 / 金矿在原倍率上各 ×1.2（`hq` 1.11 → 1.332、`mine` 1.1 → 1.32），兵营整档 ×0.9。
 * 改完可见宽（`rect` × 0.612 × 本倍率）：主城 70→84、金矿 65→78、兵营 63~97→57~87 ——
 * 两个小一号的提上来、最大那几张压下去，同屏才读成"差不多大"。
 *
 * `hq` 原那条（2026-12-04「基地的大小要和兵营大小一致」）：主城经宽度归一后可见宽 63px，
 * 而兵营一张都没归一、按自己的图宽画（`barracks-default` 114 宽 ⇒ 69.8px），同屏主城最小一号。
 *
 * 🔴 `barracks` 这一档是**同一个乘数吃全部几十张 `barracks-<卡名>`**（不改各自的图、不登记进
 * `ZC_BUILDING_BASE_WIDTH`）—— 登记基准宽会按张归一，那批图立刻互不相同；「统一 0.9」正是要
 * 它们一起等比缩，相对差异保持不变。
 *
 * 走同一张表 ⇒ 激活弹入、生成抖动、复位、选点阶段自动一致；不要改贴图或 prefab 尺寸
 * （外观 `SpriteFrame` 直取，prefab 的 scale 一帧就被 `applyBuildingScale` 覆盖）。
 */
const BUILDING_ICON_TYPE_SCALE: Readonly<Partial<Record<ZCBuildingType, number>>> = {
    mine: 1.32,
    hq: 1.332,
    barracks: 0.9,
};

/**
 * 各建筑类型的**基准可见宽**（px，= `SpriteFrame` 裁剪后的 `rect.width`）：`scale = 基准宽 ÷ 帧裁剪宽`。
 * 目前只登记 `hq`：`hq-base`(103) 与 `base_main`(174) 同系数画出来宽差 ×1.69；其它类型存量图
 * 彼此不一致，一登记会连带改几十张兵营图。加行取「当前实际渲染宽」；高度不归一。详见 §27。
 */
export const ZC_BUILDING_BASE_WIDTH: Readonly<Partial<Record<ZCBuildingType, number>>> = Object.freeze({
    hq: 103,
});

/** 按基准宽算出的归一化倍率；没登记的类型 / 取不到宽度 ⇒ 1（不动画面）。零 `cc`，用例可直接断言。 */
export function zcBuildingWidthRatio(
    building: ZCBuildingType | null | undefined,
    frameWidth: number | null | undefined,
): number {
    if (!building || !frameWidth || frameWidth <= 0) return 1;
    const base = ZC_BUILDING_BASE_WIDTH[building];
    if (!base || base <= 0) return 1;
    return base / frameWidth;
}

/**
 * 主角复活徽标的直径（px，与 `ZCGameHex.prefab` 的 `RespawnBadge` / `Ring` 同值）。
 *
 * 2026-12-04 口径（同事实测截图后修订）：「尺寸应该和生产倒计时的 UI 圈大小相近，略大 10%」。
 * 生产 / 建造倒计时圈是 `ZCGameHex.prefab` 的 `Cooldown`（`jindu_02` 绿环，**39×40**）⇒
 * 徽标外径取 **44**（40 × 1.1），头像 `Head` **40**（与生产圈等大）、进度环只冒 2px。
 * 上一版按「产金飘字的金币图标 30×30」取 34 偏小一档，作废。
 */
export const RESPAWN_BADGE_SIZE = 44;

/**
 * 徽标可见底边 ↔ 建筑可见顶的间距（px）：2026-12-04「位于基地的上方 2px，不要遮挡基地建筑」。
 */
export const RESPAWN_BADGE_GAP = 2;

/**
 * 徽标圆心 Y（格心坐标系）= `建筑顶 + 间距 + 半个徽标`。
 *
 * 非有限值原样返回（宁可不动也别把徽标写到 NaN 上，那会让节点整个消失且零报错）。
 * 纯函数、零 `cc`，用例直接断言。
 */
export function zcRespawnBadgeCenterY(
    buildingTopY: number,
    size: number = RESPAWN_BADGE_SIZE,
    gap: number = RESPAWN_BADGE_GAP,
): number {
    if (!Number.isFinite(buildingTopY)) return buildingTopY;
    const half = (Number.isFinite(size) && size > 0 ? size : RESPAWN_BADGE_SIZE) * 0.5;
    const space = Number.isFinite(gap) ? gap : RESPAWN_BADGE_GAP;
    return buildingTopY + space + half;
}

/**
 * 价格数字「刚买得起」时的一次弹跳时长（秒）。
 *
 * 2026-12-04 需求：「战斗中的金币充足时，切换成可购买状态时，数字跳动一次做切换动画」——
 * 可开发格的价格数字在金币不足时是暗金色，够了才转白；颜色变化在 0.15s 节流里几乎是瞬间的，
 * 靠这一下缩放把「这格现在买得起了」讲清楚。只弹数字，不弹整格（整格缩放归激活 / 生成两条通道）。
 */
export const ZC_HEX_PRICE_PULSE_SECONDS = 0.26;

/** 弹跳峰值倍率：够醒目又不至于顶到旁边那半行金币图标（数字半宽 21.5 + 图标半宽 14 ≈ 间距）。*/
export const ZC_HEX_PRICE_PULSE_PEAK = 1.2;

/**
 * 价格数字弹跳倍率：`progress` 0→1 走一个正弦半波（1 → 峰值 → 1）。
 *
 * 纯函数、零 `cc`：越界 / 非有限值一律回 1（宁可不动也别把数字缩没）。
 */
export function zcPricePulseScale(progress: number): number {
    if (!Number.isFinite(progress) || progress <= 0 || progress >= 1) return 1;
    return 1 + (ZC_HEX_PRICE_PULSE_PEAK - 1) * Math.sin(Math.PI * progress);
}

/**
 * 取 `Sprite` 当前帧的裁剪宽（px）；没有帧 / 桩里没有 `rect` ⇒ 0（= 不归一化）。
 * 不用 `contentSize`：它在 `sizeMode != TRIMMED` 时与贴图无关，拿它当基准会算反。
 */
function buildingFrameWidthOf(sprite: Sprite | null | undefined): number {
    if (!sprite) return 0;
    const frame = sprite.spriteFrame as { rect?: { width?: number } } | null | undefined;
    if (!frame) return 0;
    const width = frame.rect ? frame.rect.width : 0;
    return typeof width === 'number' && width > 0 ? width : 0;
}

/**
 * 地块类型图标（`icon_wh/jk/by/em`）的基准缩放。`iconSprite` 与资源点图标共用同一节点，
 * `renderContent` 是 scale 唯一写入口 —— 只改 prefab 会被静默覆盖回 1（表现为「图标比设计稿大一号」）。
 * 2026-12-11 需求「icon 缩小成 90%」：原 0.8 × 0.9 = 0.72。
 */
const TILE_ICON_SCALE = 0.72;

/**
 * 价格数字（`BuildingLayer/IconLabel`）的静止缩放。2026-12-11 需求「IconLabel 缩小成 95%」。
 * `applyPricePulse` 是这颗节点的唯一 scale 写入口 ⇒ 脉冲倍率必须乘这个基准，
 * 否则弹完落回 1（看起来像「改完又变回去了」）；prefab 的 `_lscale` 同值，管首帧。
 */
const PRICE_LABEL_SCALE = 0.95;
const TOWER_PRICE_GAP = 3;

/**
 * 激活表现时间分段：总长 1.856s = 点击 0.7 + 卡牌 1.156；`tileLift` 别填非零。详见 §2。
 * 卡牌独占视线：整格不渲染（卡牌是独立节点，不受影响）。只读复用，别改字段。
 */
const HEX_ACT_HIDDEN: Readonly<IZCHexFlipFx> = {
    hidden: true, tileLift: 0, tileFlip: 1, tileScale: 1, buildingPopScale: 0, glowRadius: 0, glowAlpha: 0,
};
/**
 * 分段边界比较的容差（秒）。`progress × 总长 − …` 在 IEEE754 下差 ~1e-16，裸 `>=` 会少收口
 * 一次 ⇒ 末帧停在「光圈半径 56、alpha 0」上，`active` 判据一直认为在激活中。
 */
const HEX_ACT_SECONDS_EPSILON = 1e-9;
/** 光圈光效的内/外半径（格心局部坐标；格子 128×128，外圈刚好压在邻格边缘内）。*/
const HEX_ACT_GLOW_RADIUS_MIN = 20;
const HEX_ACT_GLOW_RADIUS_MAX = 56;

/** 脉冲序列帧按卡牌品阶染色：1 绿 / 2 蓝 / 3 紫 / 4 金，没获得卡牌 → 绿。 下标是品阶，0 与 1 同色（共用同一实例，不是另给一档）。详见 §3。 */
const PULSE_TINT_BY_RARITY = ZC_HEX_PULSE_TINTS;
/** 缺省染色（没抽到卡 / 品阶越界）—— 绿。*/
const PULSE_TINT_DEFAULT = PULSE_TINT_BY_RARITY[0];

/**
 * 脉冲序列帧（`effects/hex_pulse_seq`，320×320）里本体六边形的像素尺寸：
 * 平顶，本体 164×142（波最大约 292×253），5 帧中心对齐画布正中。
 * 视图据此把「图上 1.0 倍本体」摊到格面（`HEX_GRID_FACE_WIDTH/HEIGHT` = 123×90）。
 */
const HEX_PULSE_ART_BODY_WIDTH = 164;
const HEX_PULSE_ART_BODY_HEIGHT = 142;
/**
 * 脉冲波节点相对 320 画布的静态缩放（x / y 分开：格面 123:90 = 1.367 比正六边形扁，
 * 等比缩放会让波和格子对不上边）。一次性换算，不是动画 —— 放大已烘焙在图里，5 帧共用。
 */
const HEX_PULSE_SCALE_X = HEX_GRID_FACE_WIDTH / HEX_PULSE_ART_BODY_WIDTH;
const HEX_PULSE_SCALE_Y = HEX_GRID_FACE_HEIGHT / HEX_PULSE_ART_BODY_HEIGHT;
/**
 * 脉冲序列帧的画布边长（320×320，5 帧同尺寸）。节点 contentSize 必须按整画布给，
 * 只给 123×90 的话 Sprite 会把图压进格子、波形被挤扁（`_sizeMode` 是 `CUSTOM`）。
 */
const HEX_PULSE_CANVAS_SIZE = 320;

/** 卡牌品阶 → 脉冲染色（纯函数）。`0` / 越界 / 非数字 = 没抽到卡 ⇒ 绿。 返回值是共享只读色，调用方只许读、`set` 到自己的实例里，别改分量。 */
export function pulseTintForRarity(rarity: number): Color {
    if (!Number.isFinite(rarity)) return PULSE_TINT_DEFAULT;
    const index = Math.round(rarity);
    if (index <= 0 || index >= PULSE_TINT_BY_RARITY.length) return PULSE_TINT_DEFAULT;
    return PULSE_TINT_BY_RARITY[index];
}

/**
 * 阶段 2（缩没）的起点：脉冲播到中间帧那一刻（帧 `2`，`0.2s`）⇒ 阶段 1 只有 `[0, 0.2s)`。
 * 别写成 `HEX_PULSE_WAVE_SECONDS / 2`（0.25s）：那是「波走到一半」，与「播到中间帧」差半帧。
 */
const HEX_PULSE_SHRINK_START_SECONDS = HEX_PULSE_FRAME_SECONDS * Math.floor(HEX_PULSE_FRAME_COUNT / 2);

/**
 * 点击动画段 = 阶段 1 脉冲 + 阶段 2 缩没（纯函数）：`[0, 0.2s)` 只有脉冲、`[0.2s, 0.7s]` 原地缩小。
 * 总段长仍是 `ZC_HEX_SHRINK_SECONDS`（0.7s）：卡牌弹出 / 首批兵 / 邻格按住窗都锚在它上面。详见 §5。
 */
function hexPulseShrinkFx(seconds: number): IZCHexFlipFx {
    const pulse = hexPulseFx(seconds);
    const elapsed = seconds - HEX_PULSE_SHRINK_START_SECONDS;
    // 阶段 1：格子与 UI 全都不动，只有波在长。
    if (elapsed <= 0) return { ...pulse, tileScale: 1 };
    const span = ZC_HEX_SHRINK_SECONDS - HEX_PULSE_SHRINK_START_SECONDS;
    const shrink = hexShrinkFx(span > 0 ? clamp01(elapsed / span) : 1, easing.cubicIn);
    return { ...pulse, tileScale: shrink.tileScale };
}

/** 激活进度 → 表现参数（纯函数）。`progress < 0`（未开始 / 已过期）走常规定格， 否则按秒分段：点击动画 → 卡牌段 → 建筑生长。详见 §4。 */
export function hexActivationFx(progress: number, hasCardReveal = true): IZCHexFlipFx {
    // 无激活事件（progress < 0，= 未开始 / 已过期）→ 常规定格：建筑可见。
    // 不能交给下面的 `clamp01` 折成 0（那会得到「脉冲起点、建筑还没长出来」的 buildingPopScale 0，
    // `applyActivationFx` 会误判成激活中，把正常渲染里的建筑藏起来）。
    if (progress < 0) return { ...HEX_FLIP_IDLE_FX };
    // 按秒分段：见上面时间分段的说明，别退回「占比相乘」。
    const seconds = clamp01(progress) * ZC_HEX_ACTIVATION_SECONDS;
    // 1.2. 点击动画：脉冲与缩没并发（同起同收，宽 `ZC_CARD_START_SECONDS`）。
    //    `buildingPopScale = 0` ⇒ 建筑还没长出来，格子按开发前外观渲染。缩没段别删。
    if (seconds < ZC_CARD_START_SECONDS) return hexPulseShrinkFx(seconds);
    if (!hasCardReveal) {
        // 没有卡牌 ⇒ 点击动画播完直接回常规定格（没有卡牌段可等）。
        //  绝不能在这里进隐藏段：那 1 秒多的空窗里格子里什么都没有、直接露出棋盘底色。
        return { ...HEX_FLIP_IDLE_FX };
    }
    // 3. 卡牌段：整段 `ZC_CARD_REVEAL_SECONDS`（1.156s），从点击动画结束那一刻起算
    //    （`pushCardReveal` 把 startedAt 推到 `ZC_CARD_START_SECONDS`）。
    //    卡牌进度 [0, 0.62) 整格隐藏（卡牌独占视线）。
    const afterClick = seconds - ZC_CARD_START_SECONDS;
    const fadeStart = ZC_CARD_REVEAL_SECONDS * ZC_CARD_FADE_START_PROGRESS;
    if (afterClick < fadeStart) return HEX_ACT_HIDDEN;
    //    卡牌进度 [0.62, 1) 卡牌淡出：地块回场 + 建筑从 0.15 由小变大（同拍重叠）。
    //    建筑生长 `ZC_HEX_BUILDING_SECONDS` 落在淡出窗内，卡牌淡完已长齐 —— 总长缩小后仍必须成立。
    const buildSeconds = afterClick - fadeStart;
    // 建筑长完 ⇒ 常规定格：光圈半径在段内长到最大、透明度同时归零，这里收口成 idle，
    // 免得「半径 56 + alpha 0」被 `active` 判据一直当成激活中。
    if (buildSeconds >= ZC_HEX_BUILDING_SECONDS - HEX_ACT_SECONDS_EPSILON) {
        return { ...HEX_FLIP_IDLE_FX };
    }
    const build = clamp01(buildSeconds / ZC_HEX_BUILDING_SECONDS);
    return {
        hidden: false,
        tileLift: 0,
        tileFlip: 1,
        tileScale: 1,
        buildingPopScale: elasticPopScale(build, BUILDING_POP_FROM_SCALE),
        glowRadius: HEX_ACT_GLOW_RADIUS_MIN + (HEX_ACT_GLOW_RADIUS_MAX - HEX_ACT_GLOW_RADIUS_MIN) * build,
        glowAlpha: Math.round(255 * (1 - build)),
    };
}

/** 资源图标等比缩放：`min(1, 目标边长 / 帧最大边)`。只缩不放，三边同值保持等比。 */
export function resourceIconScale(frame: SpriteFrame | null | undefined): number {
    if (!frame || !frame.originalSize) return 1;
    const size = frame.originalSize;
    const longest = Math.max(size.width, size.height);
    // 帧尺寸缺失/为 0 时不缩放：宁可大一点也不要产出 NaN 缩放把图标缩没。
    if (!Number.isFinite(longest) || longest <= 0) return 1;
    return Math.min(1, RESOURCE_ICON_TARGET_SIZE / longest);
}

/**
 * 未激活中立资源点的地块贴图名（`image/map-resource/lock_gride`，128×117 六边面）。
 * 🔴 不要为 `trimType` 改导入设置：`Sprite.trim = false` 时引擎会按 `trimmedBorder` 反向撑开，
 * `none` / `auto` 画出来逐像素相同。图从 `neutralResourceFrames` 全量表取，别单独 load。详见 §28。
 */
const ZC_NEUTRAL_INACTIVE_TILE_ART = 'lock_gride';

/**
 * 中立资源点「还没激活」吗？两类「已领取」标记不在同一字段：金币 / 宝箱 / 号角等清空
 * `neutralResourceId`；强化门 / 传送门保留 id（画冷却用），标记在 `neutralFeature.claimed`。
 * 只判 id 会把已激活的门永远当未激活。
 */
export function zcNeutralResourceInactiveOf(
    neutralResourceId: number | null | undefined,
    claimed: boolean | null | undefined,
): boolean {
    if (!neutralResourceId) return false;
    return claimed !== true;
}

/** 强化门的图标键：未激活 `<彩色名>_gray`，激活后 `<彩色名>`。 两张图同构，只换名字不做 tint（灰色 tint 会让金色柱子变脏黄，与美术灰版对不上）。 */
export function zcGateIconKeyOf(effect: ZCGateEffect, inactive: boolean): string {
    return inactive ? `gate_${effect}_gray` : `gate_${effect}`;
}

/** 建筑外观帧解析器：按卡牌 id / 建筑类型取专属外观图，取不到返回 null（回退 prefab 绑的类型通用图）。*/
type IZCBuildingFrameResolver = (
    cardId: string | null,
    building: ZCBuildingType,
    owner: ZCFaction,
    towerId?: number,
) => SpriteFrame | null;

interface IZCHexPresentation {
    state: DeepReadonly<ZCHexState>;
    canDevelop: boolean;
    canBuildTower?: boolean;
    /**
     * 防御塔点位已被哪一方点亮（`null` / 缺省 = 未解锁或不是塔位）。
     * 点亮后底色按这一方的阵营色画 —— 与「可开发的中立格按玩家色点亮」同一条口径，
     * 因为塔位买的是**谁先铺到**，不是所有人都能买（见 `ZCGameModel.towerUnlockOwnerOf`）。
     */
    towerUnlockOwner?: ZCFaction | null;
    /** 我方当前金币，用于把买不起的开发价格标红。*/
    playerGold: number;
    cooldown: Readonly<ZCBuildingCooldownState> | null;
    /** 表现时间（秒），用于判断血条是否还在「被攻击后 3 秒」的显示窗口内。*/
    now: number;
    /** 自选主城地图不在地块上叠加资源名称文字，避免遮挡选点后的地图视觉。*/
    hideNeutralResourceLabel?: boolean;
    /** bit 0..5 对应六条边；占领地只画外轮廓，中立共享边只画一次。*/
    boundaryMask?: number;
    /** 开发成功后的「地块激活表现」事件；无则按普通渲染。*/
    activation?: Readonly<ZCHexActivation> | null;
    /**
     * 本帧那次开发的脉冲起点（秒）；null / 缺省 = 本帧没有正在播的激活事件。
     * 只给「刚点亮的邻格」生成动画当锚点：渲染层用本帧 `hexActivations` 里最新的 `startedAt` 填。
     */
    developPulseStartedAt?: number | null;
    /** 这一格是「正在重新生产主角」的主城吗？给了就画基地上方的头像 + 进度环。 缺省 = 不画。只对玩家方生效是视图侧口径（见 `renderCaptainRespawn`），模型侧不过滤。 */
    captainRespawn?: Readonly<ZCCaptainRespawn> | null;
}

interface IZCSpawnHexPresentation {
    sectionOwner: ZCFaction;
    selectedBy: ZCOwner | null;
    confirmed: boolean;
    blocked: boolean;
    resourcePoint: boolean;
    /** 资源点在选点阶段的预览资源项 id（`neutralResourceGroup.id`）；视图据此查表现键。*/
    resourceItemId?: number | null;
    unlocksResource: boolean;
    regionText?: string;
    boundaryMask?: number;
    /** 本格是否紧邻我方基地（选点阶段基地周围那 6 格）。 是 ⇒ 填充换成深蓝 `#1D24C8`，压过半区色与受阻色；已确认 / 阶段结束后渲染层不再给这一位。 */
    homeHighlight?: boolean;
}

/** 地块渲染行为（节点布局由 `ZCGameHex.prefab` 管理）。*/
@ccclass('ZCHexView')
export class ZCHexView extends Component {
    /** 格子填充 = 半透明（约 60%）：100% 不透明会把同色外轮廓完全吃掉。 */
    private static readonly TERRITORY_FILL_ALPHA = ZC_TERRITORY_FILL_ALPHA;
    /** 选点阶段「基地相邻 6 格」的高亮填充：深蓝 `#1D24C8`。详见 §7。*/
    private static readonly SPAWN_BASE_NEIGHBOR_FILL = ZC_HEX_UI_COLORS.spawnBaseNeighborFill;
    /** 开局「点击金矿」提示描边的线宽；领地轮廓是 6px，提示比它粗 3px。 */
    private static readonly HINT_OUTLINE_LINE_WIDTH = 9;
    /** 提示线颜色：绿色（`ZC_CLIENT_COLORS.hint`），见该常量的注释。*/
    private static readonly HINT_OUTLINE_COLOR = ZC_CLIENT_COLORS.hint;
    /**
     * 提示线的内缩比例。与领地轮廓的 `OWNED_OUTLINE_INSET_SCALE = 0.98` 故意不同：
     * 提示线 9px、画在最上层，内缩 0.94 让外沿基本落在格界内侧（探出不到 1px）。
     */
    private static readonly HINT_OUTLINE_INSET_SCALE = 0.94;
    /**
     * 提示线单侧外发光的宽度（px）。光晕叠在核心线两侧，总绘制宽 = `9 + 2 × 2 = 13px`；
     * 分 `ZC_HINT_GLOW_RING_ALPHAS.length` 环由外到内加浓（Graphics 描边没有渐变）。
     */
    private static readonly HINT_OUTLINE_GLOW_WIDTH = 2;
    /**
     * 中立格填充 alpha：`0` = 这一格不做任何显示。`setSprite` 见 0 就停用 Sprite，
     * 棋盘底图透出来，格子感交给 `OutlineLayer` 矢量格线。别再调回可见值。
     */
    private static readonly NEUTRAL_FILL_ALPHA = 0;
    /** 中立填充的色相：只在"以中立为一端"的过渡色里参与混色（扩散波），常规渲染拿到的 alpha 恒为 0。*/
    private static readonly NEUTRAL_FILL_RGB = { r: 236, g: 232, b: 224 } as const;
    /** 金币不足时的价格/提示色。*/
    private static readonly INSUFFICIENT_GOLD_COLOR = ZC_HEX_UI_COLORS.insufficientGold;
    /** 敌方建筑名的淡红提示色。*/
    private static readonly ENEMY_BUILDING_COLOR = ZC_HEX_UI_COLORS.enemyBuilding;
    /** 中立资源点已解锁（`developmentResolved`）时的提示色。*/
    private static readonly RESOURCE_RESOLVED_COLOR = ZC_HEX_UI_COLORS.resourceResolved;
    /** 选点阶段「该格被占住了」的填充色（阵营色之上的红调）。*/
    private static readonly BLOCKED_FILL_COLOR = ZC_HEX_UI_COLORS.blockedFill;
    /** 自选主城未确认时的半透明主城图；确认后转纯白。*/
    private static readonly UNCONFIRMED_HQ_COLOR = ZC_HEX_UI_COLORS.unconfirmedHq;

    // 敌方可开发图标居中到六边形中心（BuildingLayer 局部坐标，见 docs/ZCHexView设计决策.md §1）。
    private static readonly ENEMY_DEVELOP_ICON_POS = { x: 0, y: -2.342, z: 0 } as const;
    /** 地块类型图标落点：压在底部价格行正上方，两者读成一组。详见 §8。2026-12-11 需求「icon 上移 3px」：4 → 7。 */
    private static readonly DEFAULT_TILE_ICON_POS = { x: -4.801, y: 7, z: 0 } as const;
    /** 中立资源点图标的落点：顶面中心基准叠加共享上移量。 节点 128×128、顶面 123×90，左右邻格的整图会盖住溢出部分 ⇒ 必须抬到棋盘级资源层。 */
    private static readonly RESOURCE_ICON_POS = { x: 0, y: -2.342 + NEUTRAL_RESOURCE_LIFT, z: 0 } as const;

    /** 单位美术 prefab 的固定骨架子节点；36 套上阵单位统一为「根节点 + 子节点 `spine`」。 */
    private static readonly RESOURCE_UNIT_SPINE_NODE_NAME = 'spine';
    /** 单位骨架的待机动作名；36 套单位 SkeletonData 都提供 `idle` / `move` / `attack`。 */
    private static readonly RESOURCE_UNIT_IDLE_ANIMATION = 'idle';
    /** 多个并排时的横向间距。*/
    private static readonly RESOURCE_UNIT_SPACING = 16;
    /** 兵团脚底落点：格心基准 + 共享上移量，再叠 `RESOURCE_UNIT_DROP_Y` 让角色整体居中于格面。 */
    private static readonly RESOURCE_UNIT_POS_Y = 12 + NEUTRAL_RESOURCE_LIFT - RESOURCE_UNIT_DROP_Y;
    /** 野怪模型下沿落点（同样叠下移量）：与兵团保持同一个「居中于地块」口径。 */
    private static readonly MONSTER_GROUND_Y = -5 - RESOURCE_UNIT_DROP_Y;

    /**
     * 骨架 canvas 高度（设计单位），用来算缩放。必须走 `getRuntimeData()`：
     * prefab 根节点 UITransform 是复制残留、与骨架不符。与 `ZCUnitView` 同口径。
     */
    private static spineResourceCanvasHeight(skeleton: sp.Skeleton): number {
        return skeleton.skeletonData.getRuntimeData(true).height;
    }

    @property({ type: Sprite, group: '节点引用' })
    tileSprite: Sprite = null;

    /** 三个投影侧面与原位柔光共用的 Sprite；图片仅提供柔光纹理。*/
    @property({ type: Sprite, group: '节点引用', tooltip: 'GroundGlow：三个阵营色投影侧面；图片仅供原位柔光取样' })
    groundGlow: Sprite = null!;

    @property({ type: SpriteFrame, group: '地块底图', tooltip: '统一六边格蒙版：hex_flat（130×119 画布 / 面 123×90，扁平纯白）' })
    tileFrame: SpriteFrame | null = null;

    @property({ type: Node, group: '节点引用', tooltip: 'BuildingLayer：开发图标和价格' })
    buildingLayer: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: '根节点下的 BuildingIcon：已建建筑' })
    buildingSprite: Sprite = null;

    @property({ type: Sprite, group: '节点引用' })
    iconSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用' })
    priceIcon: Sprite = null;

    @property({ type: SpriteFrame, group: '开发图标', tooltip: '金矿开发图标：icon_jk' })
    mineIconFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '开发图标', tooltip: '兵营开发图标：icon_by' })
    barracksIconFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '建筑图片', tooltip: '已建金矿' })
    mineFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '建筑图片', tooltip: '废墟：fx' })
    ruinsFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '开发图标', tooltip: '全随机地块图标：icon_wh' })
    mysteryFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '开发图标', tooltip: '敌方可建造地块：icon_em' })
    enemyDevelopFrame: SpriteFrame | null = null;

    /**
     * 中立资源点图标（`neutralResourceId` → 图），复用 `iconSprite` 节点。
     * 运行时图集由本局 Loader 注入；`artifact_charge` 由 `setArtifactChargeFrame` 注入；
     * `unit_cap` 暂无美术图，走 `NEUTRAL_RESOURCE_LABELS` 文字兜底。
     */
    @property({ type: SpriteFrame, group: '资源点图标', tooltip: '中立资源点·金币：map-resource/gold' })
    goldResourceFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '资源点图标', tooltip: '中立资源点·金矿：map-resource/mine' })
    mineResourceFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '资源点图标', tooltip: '中立资源点·宝箱：map-resource/chest' })
    chestResourceFrame: SpriteFrame | null = null;

    /**
     * 神器点（`artifact_charge`）的 Spine：蓝色发光六边形格子底。
     * 资源 `skel/neutral_hex/neutral_hex`，动画名 `animation`；`null` = prefab 未挂，回退静态神器图。
     */
    @property({ type: sp.Skeleton, group: '资源点图标', tooltip: '神器点 Spine：六边形格子底（skel/neutral_hex）' })
    artifactHexSpine: sp.Skeleton | null = null;

    /** 神器点的 Spine：浮动问号指示器。资源 `skel/neutral_question`，动画 `ui_indicatorNPC`。 */
    @property({ type: sp.Skeleton, group: '资源点图标', tooltip: '神器点 Spine：问号指示器（skel/neutral_question）' })
    artifactQuestionSpine: sp.Skeleton | null = null;

    /**
     * 神器点两个 Spine 的容器（`BuildingLayer/ArtifactSpineRoot`）。
     * 显示时抬到棋盘级 `ResourceLayer`（同 `iconSprite` 口径），避免问号 / 光晕被邻格裁切。
     */
    @property({ type: Node, group: '资源点图标', tooltip: '神器点 Spine 容器（BuildingLayer/ArtifactSpineRoot）' })
    artifactSpineRoot: Node | null = null;

    @property({ type: Label, group: '节点引用' })
    iconLabel: Label = null!;

    @property({ type: ProgressBar, group: '状态条', tooltip: 'HealthBar：建筑生命值' })
    healthBar: ProgressBar = null;

    // 血条填充图：按阵营各一张（我方蓝 / 敌红 / 敌2 黄 / 敌3 紫）。
    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：我方（蓝）' })
    barFillPlayer: SpriteFrame = null;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方（红）' })
    barFillEnemy: SpriteFrame = null;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 2（黄）' })
    barFillEnemy2: SpriteFrame = null;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 3（紫）' })
    barFillEnemy3: SpriteFrame = null;

    @property({ type: ProgressBar, group: '状态条', tooltip: 'Cooldown：内置建筑建造/工作周期圆环' })
    cooldownBar: ProgressBar = null;

    /** 主角复活徽标根节点（`RespawnBadge`，基地正上方那一圈头像）。 只在我方主城正在重新生产主角时显示；默认 `_active = false`，每格都挂、只有一座基地会亮。 */
    @property({ type: Node, group: '主角复活', tooltip: 'RespawnBadge：主角复活徽标（基地上方，仅我方）' })
    respawnBadge: Node = null;

    /** 复活进度环（`RespawnBadge/Ring`）：`Sprite` 必须是 FILLED + RADIAL，`fillStart = 0.25`（从正上方顺时针）。*/
    @property({ type: Sprite, group: '主角复活', tooltip: 'RespawnBadge/Ring：复活进度环（FILLED RADIAL）' })
    respawnRing: Sprite = null;

    @property({ type: Label, group: '主角复活' })
    respawnSecondsLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '翻开前的防御塔地块图标' })
    towerSiteFrame: SpriteFrame = null!;

    /** 徽标里的主角头像（`RespawnBadge/Head`）。帧由下面的 `respawnHeadFrame` 写，便于按皮肤换图。*/
    @property({ type: Sprite, group: '主角复活', tooltip: 'RespawnBadge/Head：主角头像' })
    respawnHead: Sprite = null;

    /**
     * 主角头像帧：默认皮肤 `image/gameui/tx_01`。
     * 服务端下发自定义皮肤时由渲染层经 `setCaptainRespawnHeadFrame` 覆盖（`tx_02` 重剑 / `tx_03` 刺客）。
     */
    @property({ type: SpriteFrame, group: '主角复活', tooltip: '主角头像帧：默认皮肤（image/gameui/tx_01）' })
    respawnHeadFrame: SpriteFrame = null;
    private customRespawnHeadFrame: SpriteFrame | null = null;

    private clickHandler: (() => void) | null = null;
    /** 由 ZCGameRenderWorld 注入；见 IZCBuildingFrameResolver。*/
    private buildingFrameResolver: IZCBuildingFrameResolver | null = null;
    /** 本局携带神器的图标（神器充能格用）。神器随配置变，不能烘进 prefab， 由 `ZCGameLoader` 预加载后经渲染层注入；`null` = 退回文字兜底。 */
    private artifactChargeFrame: SpriteFrame | null = null;
    /**
     * 自选地图局的中立资源占位图（问号），由渲染层注入。
     * `null` = 退回「只显示地块图标」。它不是 prefab 上的 `@property`：只服务自选局遮蔽。
     */
    private unknownResourceFrame: SpriteFrame | null = null;
    private neutralResourceFrames: ReadonlyMap<string, SpriteFrame> | null = null;
    /**
     * 集火特效当前落在哪一态（`true` = 未解锁定格、`false` = 可点循环、`null` = 还没画过）。
     * `renderMonsterFocus` 每帧全量跑，靠这个 diff 才敢碰 `setAnimation` —— 否则动画永远钉在第 1 帧。
     */
    private monsterFocusSpineVisual: ZCMonsterFocusSpineVisual | null = null;
    /** 上一帧这只野怪是不是还在中立手里（`null` = 不是野怪，或还没画过）。 只服务「野怪被玩家方打下」那一拍：`true → false` 置一次性标志，让渲染层播出生特效。 */
    private monsterNeutralLastFrame: boolean | null = null;
    /** 「野怪刚被玩家方打下」的一次性通知，`consumeMonsterCapturedFx()` 取走即空。*/
    private monsterCapturedFxPending = false;
    private gateCooldownSeconds = 0;
    private portalUses = 0;
    private mowerSpeed = 0;
    private mowerVisible = true;
    private portalAnimating = false;
    private readonly mowerOffset = new Vec3();
    private readonly towerSiteIconPosition = new Vec3();
    private priceRowPositions: { coinX: number; labelX: number } | null = null;
    /** 兵力资源点表里配的卡 id（`rewardCardId`）与要站几个（`rewardUnitCount`），由渲染层注入。 */
    private resourceUnitKey = '';
    private resourceUnitCount = 0;
    /**
     * 兵力资源点兵种的体型系数（`pvpCard.prefabSize`），与战场 `ZCUnitView.applyVisualSize` 同源。
     * 默认 1 = 表里没给值（仍是归一后的标准体型）。
     */
    private resourceUnitPrefabSize = 1;
    /** 当前注入的骨骼 prefab；`null` = 没注入（退回中文「兵力」文字兜底）。*/
    private resourceUnitPrefab: Prefab | null = null;
    /** prefab 名，作「换兵种了」的缓存键。不能比 prefab 引用 —— `instantiate` 出来每次都是新对象， 比引用会永远判成「变了」⇒ 每帧重建节点（性能塌但不报错）。 */
    private resourceUnitPrefabName = '';
    /** 本格当前挂着的骨骼节点（池化复用：格子 view 生命周期内只增不减，count 变小时多出来的隐藏）。*/
    private readonly resourceUnitNodes: Node[] = [];
    private resourceUnitsVisible = false;
    private monsterDefinition: Pick<ZCUnitDefinition, 'prefabSize' | 'attackDuration'> | null = null;
    private monsterAttackStartedAt?: number;
    private monsterCenterX = 0;
    private monsterOffsetX = 0;
    private monsterOffsetY = 0;
    private monsterBarBase: Vec3 | null = null;
    private monsterFocusBase: Vec3 | null = null;
    /** 集火文案进野怪态之前的局部坐标：离开野怪态时写回。 池化复用到下一个（非野怪）地块时必须还原，否则那块地的按钮会带着一条抬高 30px 的空文案位。 */
    private monsterLabelBase: Vec3 | null = null;
    /** 集火特效（`FocusSpine`）进野怪态之前的局部坐标：离开野怪态时按它写回。*/
    private monsterSpineBase: Vec3 | null = null;
    /** 同上，缩放：池化复用会把放大的特效带进下一个地块，退出野怪态必须还原。*/
    private monsterSpineBaseScale: Vec3 | null = null;
    /** 集火特效骨架的 `bounds.y`（美术底边离节点原点的距离，骨架单位）；读不到走兜底常量。 只在第一次进野怪态时读一次（`getRuntimeData` 首次会算整份运行时数据）。 */
    private monsterSpineArtLift: number | null | undefined = undefined;
    private resourceUnitBaseY = ZCHexView.RESOURCE_UNIT_POS_Y;
    private monsterHeadY?: number;
    private monsterBaseScaleX = 1;
    private readonly resourceUnitSkeletons: sp.Skeleton[] = [];
    /** 骨骼节点的缓存键：`unitId@数量` —— 变了才重建。*/
    private resourceUnitCache = '';
    private contentKey = '';
    /** 上一次 render 到的建筑血量 / 城墙耐久；null = 这一格还没看过（第一次只记基线）。*/
    private observedHp: number | null = null;
    private observedWallHp: number | null = null;
    /** 最后一次实际扣血的表现时间（建筑或城墙任一被打都算）；null = 还没挨过打。*/
    private lastDamagedAt: number | null = null;
    /** 结算扫场的阵营覆盖：非 null 把这一格整个画成该阵营，压过 `state.owner`。 只写表现层、绝不回写模型；扫场结束或重开必须置回 null，否则下一局带上一局的颜色。 */
    private sweepOwner: ZCOwner | null = null;
    /** 扫场覆盖的深色回正比例（`0` = 深饱和色，`1` = 该阵营当前色），与 `sweepOwner` 一起并进 `contentKey`。 */
    private sweepMix = 0;
    /** 铺场闪烁量（`0` = 纯深色、越大越往白里偏）。 只作用在深色端 ⇒ 回正越接近 1 深色权重越低，闪烁自动淡出，不需要第二套停闪规则。 */
    private sweepShimmer = 0;
    /**
     * 扫场覆盖的指纹片段（`''` = 无覆盖）。回正段每帧都在变，按 32 档量化；闪烁按 16 档量化，
     * 且只在 `mix < 1` 时并入 —— 回正到 1 的格子闪烁已不参与配色，再算进指纹就是每帧白重绘。
     */
    private sweepKey = '';
    /** 开局「归属扩散」的临时覆盖：这一格正从选点阶段的半区色过渡到战斗底色。详见 §9。*/
    private claimWave: { from: ZCFaction; to: ZCFaction; progress: number } | null = null;
    /**
     * 脉冲段的序列帧（渲染层注入，来自 `image/effects/hex_pulse_seq`，5 帧）。
     * 放大与不透明度已烘焙在图上：只按 `pulseFrame` 换 `spriteFrame`，绝不叠 scale / opacity 动画。
     */
    private pulseFrames: readonly SpriteFrame[] = [];
    /**
     * `GroundGlow` 非脉冲段的原始 contentSize（`initialize` 时从 prefab 读一次）。
     * 脉冲帧是 320×320、开口光是 130×239 竖条，共用同一个 Sprite ⇒ 离开脉冲段必须写回这一份。
     */
    private groundGlowBaseSize: { width: number; height: number } | null = null;
    /** 脉冲的染色（每帧从 `pulseTintForRarity` 拷进来，复用实例避免每帧分配）。*/
    private readonly pulseTintColor = new Color(255, 255, 255, 255);
    /**
     * 本格脉冲要染的色（按抽到的卡牌品阶）。由 `renderActivation` 每帧从激活事件重写 ——
     * 品阶是「这一次开发」的结果，不是格子的静态属性，不能按 `state.tileType` 缓存。缺省绿。
     */
    private pulseTint: Color = PULSE_TINT_DEFAULT;
    /** 上一次应用到的表现参数；null = 不在激活期，用于复位检查。*/
    private lastActivationFx: IZCHexFlipFx | null = null;
    /**
     * 建筑「生成单位抖动」的起始时刻（秒）；null = 没在抖。渲染层在产出首帧登记，
     * 之后由 `advanceBuildingShake` 每帧推进（`renderStatic` 0.15s 节流播不出 0.24s 抖动）。
     */
    private buildingShakeStartedAt: number | null = null;
    /**
     * 抖动对建筑缩放的倍率（x / y 分开，因为「先 Y 后 X」两段）。
     * 由 `applyBuildingScale` 乘进基准 —— 抖动只是给那一处再加一个因子，别的路径照常只传 multiplier。
     */
    private buildingShakeScaleX = 1;
    private buildingShakeScaleY = 1;
    /**
     * 本次抖动的拉伸峰值，由 `playBuildingShake` 入参写入：产兵 / 产金 120%，守卫塔开火 110%。
     * 🔴 必须留在实例上 —— `advanceBuildingShake` 每帧跑，拿不到「这一次是谁触发的」。
     */
    private buildingShakeStretch = BUILDING_SHAKE_STRETCH;
    /**
     * 本格建筑类型的基准倍率（查 `BUILDING_ICON_TYPE_SCALE`），由 `render` 每拍写入。
     * 必须在 `applyActivationFx` 之前写：后者每帧读它算 scale，写进 `renderContent`（有 contentKey 拦截）
     * 会漏掉「内容没变但类型变了」的帧。
     */
    private buildingTypeScale = 1;
    /**
     * 本格建筑类型（`render` 每拍写入），供宽度归一化查 `ZC_BUILDING_BASE_WIDTH`。
     * 与 `buildingTypeScale` 同一写点、同一理由；选点阶段显式写 `hq`（那里画的就是主城）。
     */
    private buildingType: ZCBuildingType | null = null;
    /**
     * 新点亮邻格「生成动画」的起点（秒）；null = 没在播。`canDevelop` 由假变真时钉在那次脉冲起点。
     * 🔴 必须用脉冲起点：地块走 0.15s 节流，锚 `now` 会整体滞后于脉冲。
     */
    private developableSpawnStartedAt: number | null = null;
    /** `buildingLayer` 上懒挂的 `UIOpacity`，生成动画淡入用。 整盘几百格各预置一份是白给的组件开销，真正需要淡入的只有刚点亮的邻格。淡完停在 255。 */
    private developableSpawnOpacity: UIOpacity | null = null;
    /** 上一帧的 `canDevelop`（用于识别「这一格刚被点亮」那一拍）。*/
    private lastCanDevelop = false;
    /**
     * 价格数字弹跳的起点（秒，视觉时钟）；null = 没在播。金币由不足转充足那一拍钉上。
     * 与 `developableSpawnStartedAt` 同一套：状态挂视图、渲染世界只维护「哪些格还要每帧推」。
     */
    private pricePulseStartedAt: number | null = null;
    /**
     * 上一帧的「买得起」；`null` = 这一格还没看过（首帧只记基线，否则开局整场齐跳）。
     * 只有 `false → true` 的上升沿才触发，花钱退回不够不跳。
     */
    private priceAffordable: boolean | null = null;
    /** 是否已经记过首帧基线；false = 还没渲染过，本帧只记状态、不起生成动画。*/
    private developableBootstrapped = false;
    /** 地块节点的布局位置（渲染层建视图时给的）。 翻面动效的 Y 上移必须绕它做偏移 —— `setPosition(0, lift, 0)` 会把整格挪到棋盘原点。 */
    private basePosition: Vec3 | null = null;
    /** 「所有层之上」的容器（渲染层注入 = 棋盘根节点 `ZCGameBoard`）。 地块抬升时挂到它末位：不这么做，抬起的顶面会被城墙、建筑、轮廓与血条压住。 */
    private activationLayer: Node | null = null;
    /** 抬升前的父节点；null = 当前没被抬到顶层（归位后清空）。*/
    private homeParent: Node | null = null;
    /** 抬升前在父层里的索引：归位要放回原位，别打乱画家排序。*/
    private homeSiblingIndex = 0;
    /** 中立资源图标专用的棋盘级图层（`ZCGameBoard` 的 `ResourceLayer`），渲染层注入。详见 §11。*/
    private resourceIconLayer: Node | null = null;
    /** 角色层（渲染层注入）：单位与野怪共用的排序容器。 野怪身体 / 血条 / 集火按钮作为一个角色参与排序（组内层序：身体 → 血条 → 按钮）。 */
    private characterLayer: Node | null = null;
    /** 血条 / 集火按钮被借进角色层之前的父节点；退出野怪态时原样还回去（城墙与建筑共用同一根血条）。*/
    private monsterBarHome: Node | null = null;
    private monsterFocusHome: Node | null = null;
    /** 跟着身体一起排序的节点（血条 → 按钮）；空 = 这一格当前没摆野怪。复用数组，不每帧新建。*/
    private readonly monsterTrailing: Node[] = [];
    /** 资源图标当前是否被抬到 `resourceIconLayer`（false = 正常挂在 `BuildingLayer` 下）。*/
    private resourceIconRaised = false;
    /**
     * 底部发光（开口光）的序列帧（渲染层注入，`image/effects/hex_ground_glow`）。
     * 8 帧自带淡入 / 峰值 / 淡出 alpha 曲线，按收场进度切帧即可；空数组 ⇒ 整块关掉。
     * 底光靠的是抬升量，与收场形状无关（不再挂 `hex-flip.effect` 透视材质）。
     */
    private groundGlowFrames: readonly SpriteFrame[] = [];
    private readonly groundGlowTintColor = new Color(255, 255, 255, HEX_FLIP_GROUND_GLOW_ALPHA);
    /** 上一次 `renderTerrain` 用的地块色，侧面与贴边光都沿用它。*/
    private terrainTintColor: Color | null = null;

    /** 扣血白条（城墙 / 建筑共用这一根条）。与单位条同一份实现：`ZCHealthBarDamageTrail`。*/
    private readonly damageTrail = new ZCHealthBarDamageTrail();
    /** 上一次算出来的血条比例：动态帧推进白条时要用（`renderHealthBar` 在 0.15s 静态刷新里跑）。*/
    private lastBarRatio = 0;
    /** 白条这一帧是否还在动 —— 渲染层据此决定要不要把它挂进逐帧集合。*/
    private barTrailAnimating = false;

    @property(Button)
    monsterFocusButton: Button = null!;
    @property(Label)
    monsterFocusLabel: Label = null!;
    /**
     * 集火按钮的底特效（`ZCGameHex.prefab` 的 `FocusSpine`，挂在按钮节点里、文字之下）。
     * 按钮点位由 `positionMonsterHeader` 统一排，特效只负责「看得出能不能点」。
     */
    @property({ type: sp.Skeleton, tooltip: '野怪集火按钮底特效：可点循环、未解锁定格倒数第2帧' })
    monsterFocusSpine: sp.Skeleton = null!;
    @property(Sprite)
    monsterGround: Sprite = null!;
    private focusHexId = -1;

    onLoad(): void {
        this.monsterFocusButton.node.on(Button.EventType.CLICK, this.onMonsterFocus, this);
    }

    private onMonsterFocus(): void {
        EventMgr.instance.emit(ZCGameUiEvent.MonsterFocus, this.focusHexId);
    }

    setMonsterGround(frame: SpriteFrame | null): void {
        this.monsterGround.spriteFrame = frame;
        this.monsterGround.node.active = frame !== null;
        // 阵营底色是半透明的，盖在地表纹理上才能同时显示归属和纹理。
        if (frame) {
            const ground = this.monsterGround.node;
            const tileIndex = this.tileSprite.node.getSiblingIndex();
            if (ground.getSiblingIndex() > tileIndex) ground.setSiblingIndex(tileIndex);
        }
    }

    renderMonsterAttack(startedAt: number | undefined, now: number, facing: 1 | -1 = 1): void {
        const definition = this.monsterDefinition;
        const skeleton = this.resourceUnitSkeletons[0];
        if (!definition || !skeleton) return;
        const body = this.resourceUnitNodes[0];
        const scaleX = this.monsterBaseScaleX * facing;
        if (body.scale.x !== scaleX) {
            body.setScale(scaleX, body.scale.y, body.scale.z);
            this.positionResourceUnit(body, 0, this.resourceUnitNodes.length);
        }
        const playing = startedAt !== undefined && now >= startedAt && now < startedAt + definition.attackDuration;
        const attackStartedAt = playing ? startedAt : undefined;
        if (this.monsterAttackStartedAt === attackStartedAt) return;
        this.monsterAttackStartedAt = attackStartedAt;
        const clip = playing ? skeleton.findAnimation('attack') : null;
        if (!clip) {
            skeleton.timeScale = 1;
            skeleton.setAnimation(0, ZCHexView.RESOURCE_UNIT_IDLE_ANIMATION, true);
            return;
        }
        const speed = clip.duration / definition.attackDuration;
        skeleton.timeScale = speed;
        const track = skeleton.setAnimation(0, 'attack', false);
        if (track) track.trackTime = (now - attackStartedAt) * speed;
    }

    /**
     * 野怪「被玩家方打下」那一拍只判一次：置一次性标志，由渲染层 `consumeMonsterCapturedFx()`
     * 取走（特效池在渲染层，视图拿不到）。只认玩家方，敌方打下别人的野怪不播我方特效。
     */
    private noteMonsterCapture(monster: boolean, owner: string, tintState: ZCMonsterTintState | null): void {
        const neutralNow = monster ? owner === 'neutral' : null;
        if (neutralNow === null) {
            this.monsterNeutralLastFrame = null;
            return;
        }
        if (this.monsterNeutralLastFrame === true && !neutralNow
            && tintState === ZCMonsterTintState.Captured && owner === ZCOwner.Player) {
            this.monsterCapturedFxPending = true;
        }
        this.monsterNeutralLastFrame = neutralNow;
    }

    /** 取走「野怪刚被玩家方打下」的一次性通知；没有就是 `false`（取走即空，不会连播两帧）。*/
    consumeMonsterCapturedFx(): boolean {
        if (!this.monsterCapturedFxPending) return false;
        this.monsterCapturedFxPending = false;
        return true;
    }

    /** 出生特效应挂的宿主（野怪身体）；`null` = 这一格当前没画出资源单位。 野怪格恒定一只，多只的是兵团资源点，那种格不会有 `captured` 态。 */
    get monsterFxHost(): Node | null {
        return this.resourceUnitNodes.length ? this.resourceUnitNodes[0] : null;
    }

    renderMonsterFocus(state: DeepReadonly<ZCHexState>, now: number): void {
        const feature = state.neutralFeature;
        //  先搬层再判显示：被玩家方打下（`claimed`）之后按钮要收起来，但身体和血条还在画，
        //  它们仍得跟着野怪一起排序 —— 所以这一步不能放在下面的早退分支之后。
        this.syncMonsterTrailingNodes();
        const visible = feature !== undefined && typeof feature.awake === 'boolean' && !feature.claimed;
        this.monsterFocusButton.node.active = visible;
        if (!visible || !feature) return;
        const unlocked = feature.unlockedOwners ? feature.unlockedOwners.includes(ZCOwner.Player) : false;
        const focused = feature.focusOwners ? feature.focusOwners.includes(ZCOwner.Player) : false;
        const focusReadyAt = feature.focusReadyAt ? (feature.focusReadyAt.player ?? 0) : 0;
        const remaining = Math.max(0, focusReadyAt - now);
        //  🔴 按钮**恒可点**：能不能集火交给模型判（`monsterFocusBlockReason`），控制器按原因弹吐司；
        //  视觉上的「点不动」由底特效定格压灰 + 文案收起表达，与可点性解耦。
        this.monsterFocusButton.interactable = true;
        const styleKey: ZCMonsterFocusStyleKey = !unlocked ? 'locked' : focused ? 'cancel' : 'focus';
        const style = MONSTER_FOCUS_STYLE[styleKey];
        // 未解锁整段文字收起，只留底特效定格 + 压灰；冷却秒数也一起挡住，
        // 否则 `remaining` 非 0 时压上去会读成假倒计时。
        this.monsterFocusLabel.node.active = unlocked;
        this.monsterFocusLabel.string = unlocked
            ? (remaining > 0 ? `${style.text} ${remaining.toFixed(1)}s` : style.text)
            : '';
        this.monsterFocusLabel.color = style.color;
        //  按钮底特效的颜色跟**野怪三态**走（未激活 = 灰），定格仍只跟「解锁」走。
        //  两者分开是因为它们是两件事：灰 = 这怪还没激活；定格 = 这一下点不出结果。
        const tintState = zcMonsterTintStateOf({
            monster: neutralResourceVisualOf(state.neutralResourceId) === ZCNeutralResourceVisual.Monster,
            owner: state.owner,
            awake: feature.awake === true,
            hp: state.hp,
        });
        this.applyMonsterFocusSpine(zcMonsterFocusSpineVisualOf({ unlocked, tintState }));
    }

    /**
     * 集火特效三档：`locked` = 定格 + 压灰；`idle` = 循环 + 原色（可激活）；`active` = 循环 + 原色。
     * `renderMonsterFocus` 每帧都会进来，所以这里自带 diff：只有档位真翻转才碰 `setAnimation`。
     */
    private applyMonsterFocusSpine(visual: ZCMonsterFocusSpineVisual): void {
        if (this.monsterFocusSpineVisual === visual) return;
        const spine = this.monsterFocusSpine;
        const animation = spine.findAnimation(MONSTER_FOCUS_SPINE_ANIMATION);
        // 骨架数据还没就绪（首帧 / prefab 换资源）：不写状态，下一帧再试。
        if (!animation) return;
        if (visual !== ZCMonsterFocusSpineVisual.Locked) {
            spine.timeScale = 1;
            //  🔴 灰只跟**解锁**走：按钮恒可点，灰只在「不相邻、点不出结果」时才有意义。
            spine.color = Color.WHITE;
            spine.setAnimation(0, MONSTER_FOCUS_SPINE_ANIMATION, true);
            this.monsterFocusSpineVisual = visual;
            return;
        }
        // 定格：先按**单次**播放摆到倒数第 2 帧，再把时间轴钉死（`timeScale = 0`），
        // 最后手动推一帧把姿势算出来（dt = 0 ⇒ 只应用不前进）。
        const track = spine.setAnimation(0, MONSTER_FOCUS_SPINE_ANIMATION, false);
        if (!track) return;
        track.trackTime = monsterFocusLockedTime(animation);
        spine.timeScale = 0;
        spine.updateAnimation(0);
        spine.color = MONSTER_FOCUS_DIM_TINT;
        this.monsterFocusSpineVisual = visual;
    }

    initialize(onClick: () => void, hexId = -1): void {
        this.focusHexId = hexId;
        this.clickHandler = onClick;
        // 地块节点是对象池复用的：先摘再挂，避免同一实例上叠出多个监听。
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.observedHp = null;
        this.observedWallHp = null;
        this.lastDamagedAt = null;
        // 地块节点同样复用：白条的时间轴必须一起复位，否则换局第一帧会闪一条白。
        this.damageTrail.reset();
        this.lastBarRatio = 0;
        this.barTrailAnimating = false;
        // 渲染层在这个调用之前已经 `setPosition` 落好格子位置（见 `ZCGameRenderWorld` 建视图那段），
        // 这里捕一份基准给翻面动效用；顺手清掉上一局的补间状态。
        this.basePosition = this.node.position.clone();
        this.lastActivationFx = null;
        // 集火特效的态是每局表现状态：池化复用回来时清掉 diff，让下一帧重新摆姿势
        //（否则上一局停在"未解锁定格"，这一局即使可点也不会重新起播）。
        this.monsterFocusSpineVisual = null;
        // 野怪的三态染色与「刚被打下」通知同样是每局一次的表现状态：池化复用回来若还留着
        // 上一局的 `true`，新局第一帧就会误判成「刚改归属」而在空地上播一次出生特效。
        this.monsterNeutralLastFrame = null;
        this.monsterCapturedFxPending = false;
        // 脉冲层与开口光共用 `GroundGlow`：这里把 prefab 的原始画布尺寸存一份，
        // 离开脉冲段时按它写回（见 `restorePulseLayer`）。GroundGlow 是 Sprite，
        // `UIRenderer` 强制 requireComponent(UITransform)，无需再判空。
        const groundGlowTransform = this.groundGlow.node.getComponent(UITransform);
        this.groundGlowBaseSize = {
            width: groundGlowTransform.contentSize.width,
            height: groundGlowTransform.contentSize.height,
        };
        // 抖动 / 邻格生成动画都是每局一次的表现状态，对象池复用会带着上一局的值回来：
        // 不复位的话新格可能一上来就停在「被拉长的姿态」或「半透明的小尺寸」。
        this.buildingShakeStartedAt = null;
        this.buildingShakeScaleX = 1;
        this.buildingShakeScaleY = 1;
        this.developableSpawnStartedAt = null;
        this.lastCanDevelop = false;
        this.developableBootstrapped = false;
        // 价格数字弹跳同理：上一局弹到一半被回收 ⇒ 数字带着 1.2 倍回来，新局一直是歪的。
        this.pricePulseStartedAt = null;
        this.priceAffordable = null;
        this.applyPricePulse(1);
        // 懒挂的 `UIOpacity` 是节点级组件：复用回来的节点上可能已经挂着它（上一局播到一半
        // 被回收 ⇒ 透明度停在 0）。这里直接从 `buildingLayer` 上重新认领一份，别只信字段。
        this.developableSpawnOpacity = this.buildingLayer.getComponent(UIOpacity) ?? null;
        // 起手把 `buildingLayer` 的缩放 / 透明度落回基准（上一局若播到一半被回收，
        // 节点会带着 0.6 的缩放与 0 的透明度回来 ⇒ 新局第一帧这一格是"隐形的小格子"）。
        this.applyDevelopableSpawn(0);
        // 开局归属扩散波是每局一次的表现状态：复用回来的视图若还带着上一局的覆盖色，
        // 新局第一帧就会先闪一格归属色（`ZCClaimWave.start` 只会覆盖它自己要染的格）。
        this.claimWave = null;
        // 同理：结算扫场的覆盖也是每局一次的表现状态（上一次可能是被 `destroy` / 重开打断的，
        // 没收工）。三个字段要一起清 —— 只清 owner 而留着 mix / shimmer，下一帧 `render` 早于
        // 渲染层的 `setSweepOwner` 时，就按上一局的深色 + 闪烁画过一格了。
        this.sweepOwner = null;
        this.sweepMix = 0;
        this.sweepShimmer = 0;
        this.sweepKey = '';
        // 脉冲层与开口光共用这个 Sprite 节点：复用回来的视图可能还停在「320×320 画布 +
        // 对齐缩放」上，不清就会让本局第一次抬升时把光带画成一大块（见 `restorePulseLayer`）。
        this.restorePulseLayer();
        this.contentKey = '';
        this.terrainTintColor = null;
        this.groundGlowTintColor.r = 255;
        this.groundGlowTintColor.g = 255;
        this.groundGlowTintColor.b = 255;
        this.groundGlow.color = this.groundGlowTintColor;
        // 复用回来的视图可能停在「抬到顶层」的状态（上一局播到一半就被回收）——
        // 父节点此时已由渲染层设回 HexLayer，这里只把基准清掉，下次抬升重新记。
        this.homeParent = null;
        // 同上：上一局可能把资源图标抬到棋盘层了，这里无条件收回 `BuildingLayer`。
        //  不能用 `setResourceIconRaised(false)`：`resourceIconLayer` 是渲染层在
        // `initialize` 之后才注入的，此刻它还是 null，那个方法会走早退分支收不回来。
        this.resourceIconRaised = false;
        this.mowerVisible = true;
        this.portalAnimating = false;
        this.iconSprite.node.active = true;
        if (this.iconSprite.node.parent !== this.buildingLayer) {
            this.iconSprite.node.setParent(this.buildingLayer);
        }
        // 神器点 Spine 容器同口径无条件收回 BuildingLayer 并隐藏（resourceIconLayer 此刻
        // 可能尚未注入，不能走 setResourceIconRaised(false) 的早退分支）。
        if (this.artifactSpineRoot) {
            if (this.artifactSpineRoot.parent !== this.buildingLayer) {
                this.artifactSpineRoot.setParent(this.buildingLayer);
            }
            this.artifactSpineRoot.active = false;
        }
        this.hideResourceUnits();
        this.applyTileOffset(0, 1);
        this.applyTileTransform(1, 1);
        this.applyGroundGlow(0, 1);
    }

    /** 注入建筑外观帧解析器；新建地块视图时由渲染层喂一次。*/
    setBuildingFrameResolver(resolver: IZCBuildingFrameResolver): void {
        this.buildingFrameResolver = resolver;
    }

    /** 注入「所有层之上」的容器（棋盘根节点）。没注入时抬升不动层级 —— 宁可不置顶，也别按猜的父节点乱挂。*/
    setActivationLayer(layer: Node | null): void {
        this.activationLayer = layer ?? null;
    }

    /** 注入中立资源图标所在的棋盘级图层（`ZCGameBoard/ResourceLayer`）。没注入时不抬层。*/
    setResourceIconLayer(layer: Node | null): void {
        this.resourceIconLayer = layer ?? null;
    }

    /**
     * 注入角色层（`mapLayer/CharacterLayer`）。野怪要与单位一起按 y 排序，身体 / 血条 / 按钮
     * 必须挂在同一父节点 —— 跨父节点没法比兄弟序。没注入时留在原地，绝不按猜的父节点乱挂。
     */
    setCharacterLayer(layer: Node | null): void {
        this.characterLayer = layer ?? null;
    }

    /** 参与排序的野怪身体（= `resourceUnitNodes[0]`）；`null` = 这一格没摆野怪。*/
    get monsterBodyNode(): Node | null {
        return this.resourceUnitNodes.length ? this.resourceUnitNodes[0] : null;
    }

    /** 跟在身体之后一起排序的节点（血条 → 集火按钮），空 = 这一格没摆野怪。*/
    get monsterTrailingNodes(): readonly Node[] {
        return this.monsterTrailing;
    }

    /** 注入底部发光序列帧（按帧序）。空数组 / 加载失败时隐藏整块光，其余表现不受影响。*/
    setGroundGlowFrames(frames: readonly SpriteFrame[]): void {
        this.groundGlowFrames = frames ?? [];
    }

    /** 抬升期把地块临时提到整盘最顶，落回后按原索引归位。详见 §12。*/
    private setRaised(raised: boolean): void {
        const layer = this.activationLayer;
        if (!layer) return;
        if (raised) {
            if (this.homeParent) return;
            const parent = this.node.parent;
            // 已经挂在顶层（或没有父）就不动，免得把索引记成错的基准。
            if (!parent || parent === layer) return;
            this.homeParent = parent;
            this.homeSiblingIndex = this.node.getSiblingIndex();
            this.node.setParent(layer);
            this.node.setSiblingIndex(layer.children.length - 1);
            return;
        }
        const home = this.homeParent;
        if (!home) return;
        this.homeParent = null;
        this.node.setParent(home);
        this.node.setSiblingIndex(this.homeSiblingIndex);
    }

    /**
     * 把中立资源图标（含神器点 Spine 容器）在 `BuildingLayer` ↔ `ResourceLayer` 之间搬一次（幂等）。
     * 两者同一拍搬：共用一层 / 一个补偿坐标，分开搬容易让其中一个留在错误父节点上。详见 §13。
     */
    private setResourceIconRaised(raised: boolean): void {
        const sprite = this.iconSprite;
        const layer = this.resourceIconLayer;
        if (!sprite || !layer) {
            this.resourceIconRaised = false;
            return;
        }
        const target = raised ? layer : this.buildingLayer;
        if (!target) {
            this.resourceIconRaised = false;
            return;
        }
        const iconNode = sprite.node;
        if (raised === this.resourceIconRaised && iconNode.parent === target) return;
        this.resourceIconRaised = raised;
        iconNode.setParent(target);
        this.applyResourceIconVisibility();
        // 神器点 Spine 容器同口径搬（prefab 没挂则跳过）。
        const spineRoot = this.artifactSpineRoot;
        if (spineRoot && spineRoot.parent !== target) {
            spineRoot.setParent(target);
        }
    }

    /**
     * 写中立资源图标与神器点 Spine 容器的坐标（唯一写入口）。`local` 是 BuildingLayer 局部坐标；
     * 抬到 `ResourceLayer` 后要自己补「格节点位置 + BuildingLayer 偏移」，否则图标会跑到棋盘原点。
     * Spine 容器落点恒为 `RESOURCE_ICON_POS`，抬层时按它单独补偿。
     */
    private applyIconPosition(local: Readonly<{ x: number; y: number; z: number }>): void {
        const sprite = this.iconSprite;
        if (!this.resourceIconRaised) {
            sprite.node.setPosition(local.x + this.monsterOffsetX, local.y + this.monsterOffsetY, local.z);
            return;
        }
        const base = this.buildingLayer.position;
        const worldX = this.node.position.x + base.x;
        const worldY = this.node.position.y + base.y;
        sprite.node.setPosition(worldX + local.x + this.monsterOffsetX, worldY + local.y + this.monsterOffsetY, local.z);
        // Spine 容器抬到 ResourceLayer 后按资源图标落点 RESOURCE_ICON_POS 补偿。
        const spineRoot = this.artifactSpineRoot;
        if (spineRoot) {
            const rp = ZCHexView.RESOURCE_ICON_POS;
            spineRoot.setPosition(worldX + rp.x, worldY + rp.y, rp.z);
        }
    }

    /** 注入本局携带的神器图标。每个地块视图都要拿同一份（地块池化复用，注入一次不覆盖其它实例）。 注入后作废 `contentKey`：帧可能晚到，不作废那一格会一直空着。 */
    setArtifactChargeFrame(frame: SpriteFrame | null): void {
        this.artifactChargeFrame = frame;
        this.contentKey = '';
    }

    /** 本局资源图标随宿主注入，晚到或池化重用时重绘内容。*/
    setNeutralResourceFrames(frames: ReadonlyMap<string, SpriteFrame> | null): void {
        this.neutralResourceFrames = frames;
        this.contentKey = '';
    }

    setGateCooldownSeconds(seconds: number): void {
        this.gateCooldownSeconds = seconds;
    }

    setPortalUses(uses: number): void {
        this.portalUses = uses;
    }

    setPortalAnimating(playing: boolean): void {
        if (this.portalAnimating === playing) return;
        this.portalAnimating = playing;
        this.applyResourceIconVisibility();
    }

    setMowerSpeed(speed: number): void {
        this.mowerSpeed = speed;
    }

    mowerProgress(startedAt: number, now: number): number {
        return Math.max(0, now - startedAt) * this.mowerSpeed;
    }

    renderMower(offsetX: number, offsetY: number, active: boolean,
        directionX = offsetX, directionY = offsetY): void {
        const vertical = Math.abs(directionX) < 0.001;
        const frameKey = vertical
            ? directionY > 0 ? 'extension_up' : directionY < 0 ? 'extension_down' : 'extension'
            : directionY > 0 ? 'extension_right_up' : 'extension';
        const frame = this.neutralResourceFrames ? (this.neutralResourceFrames.get(frameKey) ?? null) : null;
        if (frame) {
            this.setSprite(this.iconSprite, frame);
            const scale = resourceIconScale(frame) * NEUTRAL_FEATURE_ICON_SCALE;
            const flip = directionX < 0 || (directionX === 0 && directionY === 0) ? -1 : 1;
            this.iconSprite.node.setScale(scale * flip, scale, 1);
        }
        const pos = ZCHexView.RESOURCE_ICON_POS;
        this.mowerOffset.set(pos.x + offsetX, pos.y + offsetY, pos.z);
        this.applyIconPosition(this.mowerOffset);
        this.mowerVisible = active;
        this.applyResourceIconVisibility();
    }

    private applyResourceIconVisibility(): void {
        // 移动结束和地块动画的隐藏条件叠加，任一刷新都不能把另一方隐藏的图标回显。
        const isHidden = this.lastActivationFx ? this.lastActivationFx.hidden : false;
        this.iconSprite.node.active = this.mowerVisible && !this.portalAnimating && !isHidden;
    }

    /**
     * 注入自选地图局的中立资源占位图（`image/gameui/whh` 金色问号）：选点阶段所有资源格都盖这张，
     * 不让玩家提前看出是什么。`null` ⇒ 退回「只显示地块图标」；注入后作废 `contentKey`（帧可能晚到）。
     */
    setUnknownResourceFrame(frame: SpriteFrame | null): void {
        this.unknownResourceFrame = frame;
        this.contentKey = '';
    }

    /** 注入兵力资源点（`unit_cap`）格内要站的中立兵。详见 §14。*/
    setResourceUnits(cardId: string, prefab: Prefab | null, count: number,
        monster: Pick<ZCUnitDefinition, 'prefabSize' | 'attackDuration'> | null = null,
        unitPrefabSize = 1): void {
        const nextCount = Math.max(0, Math.floor(count));
        // 兵力资源点（`unit_cap`）的体型系数：与战场同源（`pvpCard.prefabSize`），
        // 非法值一律 1 —— 乘 0 会让兵整只消失，乘 NaN 会画出空白且零日志。
        const nextPrefabSize = Number.isFinite(unitPrefabSize) && unitPrefabSize > 0 ? unitPrefabSize : 1;
        //  数量变了也必须重建：并排位置按count 算（`(i-(count-1)/2)*spacing`），
        // 只改「可见个数」而沿用旧位置 ⇒ 3 个改 1 个时剩下那只还站在 -16，看着就是歪的。
        const prefabName = prefab ? prefab.name : '';
        const prevMonster = this.monsterDefinition;
        const monsterPrefabSize = monster ? monster.prefabSize : undefined;
        const prevMonsterPrefabSize = prevMonster ? prevMonster.prefabSize : undefined;
        const monsterAttackDuration = monster ? monster.attackDuration : undefined;
        const prevMonsterAttackDuration = prevMonster ? prevMonster.attackDuration : undefined;
        const changed = cardId !== this.resourceUnitKey
            || prefabName !== this.resourceUnitPrefabName
            || nextCount !== this.resourceUnitCount
            || monsterPrefabSize !== prevMonsterPrefabSize
            || monsterAttackDuration !== prevMonsterAttackDuration
            // 体型系数变了也要重建：缩放是在建节点那一次写的，不重建就停在旧尺寸。
            || nextPrefabSize !== this.resourceUnitPrefabSize;
        this.resourceUnitKey = cardId;
        this.resourceUnitPrefabName = prefabName;
        this.resourceUnitPrefab = prefab;
        this.resourceUnitCount = nextCount;
        this.resourceUnitPrefabSize = nextPrefabSize;
        this.monsterDefinition = monster;
        // 换兵种 / 换数量都要重建节点（骨架与并排布局都变了）。
        if (changed) this.rebuildResourceUnits();
        // 作废内容键：资源点可能在格子已渲染过之后才注入，不作废那一格会一直空着。
        this.contentKey = '';
    }

    /** 废墟外观兜底：prefab 已绑时不覆盖，只在缺图时从建筑帧目录取 `fx`。取不到就整格留白 （不回退「废」字，那会盖住废墟图）。 */
    ensureRuinsFrame(frames: ReadonlyMap<string, SpriteFrame> | undefined): void {
        if (!this.ruinsFrame && frames) {
            this.ruinsFrame = frames.get('fx') ?? null;
        }
    }

    render(presentation: Readonly<IZCHexPresentation>): void {
        const feature = presentation.state.neutralFeature;
        if (!feature?.claimed || feature.portalAt === undefined) this.setPortalAnimating(false);
        if ((!feature || !feature.patrol || feature.claimed)
            && (this.monsterOffsetX || this.monsterOffsetY)) this.renderMonsterPatrol(0, 0);
        const { state } = presentation;
        const now = presentation.now;
        // 建筑外观的类型倍率（金矿 110%）每拍按 `state.building` 刷新 —— 必须在下面那次
        // `applyActivationFx` 之前，它才是每帧真正写 scale 的地方。
        this.buildingTypeScale = BUILDING_ICON_TYPE_SCALE[state.building] ?? 1;
        this.buildingType = state.building;
        //  新格子的生成动画要与地块脉冲同步：先识别「刚被点亮」并登记起点（锚在脉冲起点），
        //  再写一帧生成动画 —— 内容本身不再被按住，与脉冲同一拍亮出来。
        this.noteDevelopableSpawn(presentation.canDevelop, now, presentation.developPulseStartedAt ?? null);
        const canDevelop = presentation.canDevelop;
        const activation = presentation.activation;
        const hasCardReveal = activation ? (activation.hasCardReveal ?? true) : true;
        const progress = ZCHexView.activationProgress(activation, now);
        // 激活表现不受 contentKey 拦截（位移/缩放/active/光效不是「内容」）。这是 0.15s 兜底：
        // 真正每帧推进的是 `renderActivation`，留着它是为了激活事件过期后也能在一拍内复位。
        const fx = hexActivationFx(progress, hasCardReveal);
        // 脉冲染色只跟卡牌品阶走，由 `renderActivation` 每帧从激活事件取；
        // 这条兜底路径拿不到品阶就不动它 —— 用 `state.tileType` 去猜会把颜色改错。
        this.applyActivationFx(fx);
        // 生成动画（`buildingLayer` 的缩放 / 淡入）不受内容签名缓存管辖：它每帧都在变。
        // 真正逐帧推进的是 `advanceDevelopableSpawn`（挂 `renderDynamic`），这里是兜底。
        this.applyDevelopableSpawn(now);
        this.renderHealthBar(state, now);
        // 复活徽标要在 `contentKey` 缓存**之前**刷（同上：active/环进度不是「内容」）。
        this.renderCaptainRespawn(state, presentation.captainRespawn ?? null);
        const towerItem = !presentation.hideNeutralResourceLabel && state.neutralResourceId
            ? neutralResourceItemOf(state.neutralResourceId)
            : undefined;
        const towerUnlockRemaining = towerUnlockSecondsRemaining(towerItem, now);
        const towerLocked = towerUnlockRemaining > 1e-9;
        const buildingCooldown = !canDevelop && state.state !== ZCTileState.Ruins
            && state.building !== ZCBuildingType.None ? presentation.cooldown : null;
        this.renderCooldown(towerLocked ? 1 - towerUnlockRemaining / towerItem.unlockSeconds : buildingCooldown?.progress ?? null);
        const neutral = state.neutralFeature;
        if (((neutral && neutral.effect) || (this.portalUses > 0 && neutral && neutral.claimed))
            && presentation.hideNeutralResourceLabel !== true) {
            const gate = neutral;
            const active = gate.windowUntil > now;
            const cooling = !active && gate.readyAt > now;
            const bar = this.cooldownBar;
            const duration = gate.cooldownSeconds ?? this.gateCooldownSeconds;
            bar.node.active = active || cooling || this.portalUses > 0;
            bar.progress = active ? 1 : cooling && duration > 0
                ? clamp01(1 - (gate.readyAt - now) / duration)
                : this.portalUses > 0 ? (gate.usesRemaining ?? this.portalUses) / this.portalUses : 0;
            const scale = active ? 2 : 1;
            bar.node.setScale(scale, scale, 1);
        }
        // 脉冲段（建筑还没长出来）里，格子仍按「开发前」的可开发外观渲染 —— 图标+价格数字
        // 跟着呼吸缩放，而不是让已经落地的建筑提前顶掉它们。建筑要等卡牌淡出那段才换上来。
        const showDevelopable = progress >= 0 && hasCardReveal && !fx.hidden && fx.buildingPopScale === 0;
        const affordable = presentation.playerGold >= state.developmentCost;
        const key = this.contentSignature(state, presentation, canDevelop, affordable, showDevelopable, towerLocked);
        if (key === this.contentKey) return;
        this.renderTerrain(state, canDevelop, presentation.towerUnlockOwner ?? null);
        this.renderContent(state, canDevelop, affordable, presentation.hideNeutralResourceLabel === true,
            showDevelopable, now, presentation.playerGold, presentation.canBuildTower, towerLocked);
        this.contentKey = key;
    }

    /**
     * 激活表现进度：无事件 / 未开始 / 已过期 → -1（走普通渲染）；否则 0~1。
     * `now` 与 `startedAt` 必须同一时钟（渲染层喂的 `visualTime`），两端表现才能严格同步。
     */
    private static activationProgress(
        activation: Readonly<ZCHexActivation> | null | undefined,
        now: number,
    ): number {
        if (!activation) return -1;
        const elapsed = now - activation.startedAt;
        if (elapsed < 0 || elapsed >= activation.durationSeconds) return -1;
        return elapsed / activation.durationSeconds;
    }

    /**
     * 开局「点击金矿」提示：把这一格的一圈整体描边画到调用方给的 `Graphics` 上（棋盘最上层
     * `CooldownOverlay` 的共享画布，不是格子的 `TerritoryOutline` —— 那份同层会被盖掉半圈）。
     *
     * 2026-12-09 改口径（用户：「换成结算的这种呼吸高亮脉冲边缘效果」）：这条线不再是"一条绿色描边改透明度"，
     * 而是**跟着脉冲一起亮起来**，与结算扫场那道亮线同一套配方：
     *  · 峰值时核心线往白里偏 `ZC_NEUTRAL_HINT_PULSE_MAX_MIX`（与结算同一个 0.55）；
     *  · 峰值时核心线加粗 `ZC_NEUTRAL_HINT_PULSE_WIDTH`（9 → 11），外发光连带外扩；
     *  · 透明度只负责"一直框住这一格"（谷值 `ZC_NEUTRAL_HINT_MIN_ALPHA`，不再几乎退没）。
     *
     * `pulse` = `zcNeutralHintPulse(elapsed)`（0 = 谷值、1 = 峰值），`previousPulse` 是上一帧写进画布的值
     * （`-1` = 画布还空着，必须重画）。幂等：与上一帧相差 < 2% 时不碰 `Graphics`（脉冲 60fps 重绘的挡板）。
     * 「收掉这条线」由调用方负责 `clear + enabled = false`：`pulse = 0` 是合法的谷值，不是"关"。
     */
    static strokeHintOutline(graphics: Graphics, pulse: number, previousPulse: number): void {
        const value = Number.isFinite(pulse) ? Math.max(0, Math.min(1, pulse)) : 0;
        if (graphics.enabled && Math.abs(value - previousPulse) < 0.02) return;
        graphics.enabled = true;
        graphics.clear();
        const alpha = ZC_NEUTRAL_HINT_MIN_ALPHA + (1 - ZC_NEUTRAL_HINT_MIN_ALPHA) * value;
        // 往白里偏：与 `zcTowardWhite` 同一条公式，直接算在通道上，免得每帧多造一个 `Color`。
        const base = ZCHexView.HINT_OUTLINE_COLOR;
        const mix = ZC_NEUTRAL_HINT_PULSE_MAX_MIX * value;
        const red = Math.round(base.r + (255 - base.r) * mix);
        const green = Math.round(base.g + (255 - base.g) * mix);
        const blue = Math.round(base.b + (255 - base.b) * mix);
        const inset = ZCHexView.HINT_OUTLINE_INSET_SCALE;
        // 圆头：六边形是 6 条独立线段，平头会在每个顶点留一个楔形缺口；共享轮廓层
        // （`flushOutlineSegments`）也是 ROUND，两条线在格角才长得一样。
        graphics.lineCap = Graphics.LineCap.ROUND;
        // 1. 外发光：由外到内叠若干笔，越靠外越透明（`Graphics` 没有渐变描边，见
        //    `ZC_HINT_GLOW_RING_ALPHAS`）。总宽 = 核心线宽 + 2 × 2px；核心线随脉冲胀粗时整组一起外扩。
        const core = ZCHexView.HINT_OUTLINE_LINE_WIDTH + ZC_NEUTRAL_HINT_PULSE_WIDTH * value;
        const glow = ZCHexView.HINT_OUTLINE_GLOW_WIDTH;
        const rings = ZC_HINT_GLOW_RING_ALPHAS;
        for (let index = 0; index < rings.length; index += 1) {
            const spread = (2 * glow * (rings.length - index)) / rings.length;
            graphics.lineWidth = core + spread;
            graphics.strokeColor = new Color(red, green, blue, Math.round(255 * alpha * rings[index]));
            ZCHexView.traceHexEdges(graphics, inset);
            graphics.stroke();
        }
        // 2. 核心线：最后画，压在光晕之上（透明度和偏白都跟着脉冲走）。
        graphics.lineWidth = core;
        graphics.strokeColor = new Color(red, green, blue, Math.round(255 * alpha));
        ZCHexView.traceHexEdges(graphics, inset);
        graphics.stroke();
    }

    /** 沿整格六边形描一圈路径（只 `moveTo / lineTo`，不 `stroke`）。 外发光与核心线各描一遍，形状必须完全一致，否则光晕会在格角错开。 */
    private static traceHexEdges(graphics: Graphics, inset: number): void {
        const points = ZC_OUTLINE_HEX_POINTS;
        for (let index = 0; index < points.length; index += 1) {
            const from = points[index];
            const to = points[(index + 1) % points.length];
            graphics.moveTo(from[0] * inset, from[1] * inset);
            graphics.lineTo(to[0] * inset, to[1] * inset);
        }
    }

    /**
     * 单帧推进激活表现（渲染层每帧调用）：常规刷新 0.15s 节流播不出「抬起 + 翻面」，
     * 这里对齐 `renderDynamic` 的卡牌 / 特效 / 飘字。`activation` 为 null 时走复位，幂等。
     */
    renderActivation(activation: Readonly<ZCHexActivation> | null, now: number, owner?: ZCFaction): void {
        // 动态帧先于 0.15 秒节流的地块刷新，侧面必须先拿到本帧归属色。
        if (activation && owner) {
            const tint = zcFactionColor(owner);
            this.terrainTintColor = tint;
            this.applyGroundGlowTint(tint);
        }
        // 脉冲染色跟着抽到的卡牌品阶走（0 = 没抽到卡 ⇒ 绿）。必须在 `applyActivationFx` 之前写。
        this.pulseTint = pulseTintForRarity(activation ? (activation.cardRarity ?? 0) : 0);
        const hasCardReveal = activation ? (activation.hasCardReveal ?? true) : true;
        this.applyActivationFx(
            hexActivationFx(ZCHexView.activationProgress(activation, now), hasCardReveal),
        );
    }

    /** 激活表现的瞬时复位：位移 / 地块缩放 / 地面光一次写回基准值。几项必须同拍一起写 （漏一个就留残影：脉冲材质套在开口光上会再乘一次亮度、地块停在最小缩放会看见「从最小展开」）。 */
    private resetActivationVisuals(): void {
        this.setRaised(false);
        this.applyTileOffset(0, 1);
        this.applyTileTransform(1, 1);
        this.applyGroundGlow(0, 1);
    }

    /**
     * 应用激活表现：整格上移 / 翻面 / 显隐 / 建筑弹入 / 光圈光效。
     * 每帧都会被调，所以每条写节点前先比一次值、没变就不碰。不在激活期时把格根与建筑复位
     * （地块视图池化复用，不复位会把上一次的抬起 / 翻面 / 弹入带到下一局）。
     */
    private applyActivationFx(fx: IZCHexFlipFx): void {
        const pulsing = fx.pulsePhase !== undefined;
        const active = fx.hidden || fx.tileFlip !== 1 || fx.tileScale !== 1 || fx.tileLift !== 0
            || fx.buildingPopScale !== 1 || fx.glowRadius > 0 || pulsing;
        // 只有参数变化才碰节点（每帧调，格子在激活期外占绝大多数）。
        const last = this.lastActivationFx;
        if (!active && (!last || (last.tileFlip === 1 && last.tileScale === 1 && last.tileLift === 0
            && last.buildingPopScale === 1 && last.glowRadius === 0 && !last.hidden))) {
            this.lastActivationFx = null;
            // 激活期外也要把建筑缩放写回基准：prefab 的 `_lscale = 0.9` 不是运行时真源。
            this.setRaised(false);
            this.applyTileOffset(0, 1);
            this.applyTileTransform(1, 1);
            this.applyGroundGlow(0, 1);
            this.applyBuildingScale();
            if (this.resourceIconRaised) this.applyResourceIconVisibility();
            return;
        }
        this.lastActivationFx = fx;
        if (this.node.active === fx.hidden) {
            this.node.active = !fx.hidden;
            // 野怪骨骼脱离格子后，整格隐藏时也要收起，回场时按当前内容恢复。
            if (this.monsterDefinition && this.resourceIconLayer) {
                for (const node of this.resourceUnitNodes) {
                    node.active = this.resourceUnitsVisible && !fx.hidden;
                }
            }
        }
        // 抬到棋盘层的资源图标不随格节点隐藏（它已经不在格节点下了），单独跟一下显隐，
        // 否则卡牌独占视线那段「整格隐藏」里会剩一个图标飘着。
        if (this.resourceIconRaised) this.applyResourceIconVisibility();
        if (fx.hidden) {
            // 隐藏段整格不可见：位移与缩放也复位（收场末停在 0.1 与最高点，
            // 不复位的话地块回场那一刻会先看到「从最小展开」的帧差）。
            // 建筑也保持隐藏（buildingPopScale 0）—— 它要等卡牌淡出那段才跟淡出同拍长出来。
        this.resetActivationVisuals();
            this.applyBuildingScale(0);
            return;
        }
        // 抬升期提到整盘最顶（`tileLift > 0` 只在前置段成立 ⇒ 落地即归位）。
        this.setRaised(fx.tileLift > 0);
        this.applyTileOffset(fx.tileLift, fx.tileFlip);
        this.applyTileTransform(fx.tileFlip, fx.tileScale);
        // 脉冲序列帧与「抬升开口光」抢同一个 GroundGlow：脉冲段由 `pulsePhase` 决定归谁管，
        // `pulseFrame = -1` ⇒ 波走完、整层关掉；其余走开口光那条路径。
        if (fx.pulsePhase !== undefined) {
            this.applyPulseRipple(fx.pulseFrame ?? HEX_PULSE_FRAME_HIDDEN);
        } else {
            this.applyGroundGlow(fx.tileLift, fx.tileFlip, fx.tileScale);
        }
        this.applyBuildingScale(fx.buildingPopScale);
    }

    /**
     * 地块 Y 偏移：布局基准 + `lift` + 轴心补偿。本方法是地块节点 `position` 的唯一写入口。
     * 补偿项 `pivot × (1 − flip)` 让压扁绕指定轴心而不是整图中心走；`flip = 1` 时它是 0。
     */
    private applyTileOffset(lift: number, flip: number): void {
        if (!this.basePosition) this.basePosition = this.node.position.clone();
        const base = this.basePosition;
        const targetY = base.y + lift + HEX_FLIP_PIVOT_LIFT * (1 - flip);
        if (this.node.position.y === targetY) return;
        this.node.setPosition(base.x, targetY, base.z);
    }

    /** 地块收场（等比压扁 / 整格缩没）。本方法是地块节点 `scale` 的唯一写入口。详见 §16。*/
    private applyTileTransform(flip: number, scale: number): void {
        const targetX = scale;
        const targetY = flip * scale;
        if (this.node.scale.x === targetX && this.node.scale.y === targetY) return;
        this.node.setScale(targetX, targetY, 1);
    }

    /** 底部发光（开口光）：地块抬起后，把原格开口那道光用序列帧播一遍。详见 §17。*/
    private applyGroundGlow(tileLift: number, tileFlip: number, tileScale = 1): void {
        const sprite = this.groundGlow;
        // 非脉冲段这条路径接管同一个节点 ⇒ 先把脉冲段写在它上面的画布尺寸 / 对齐缩放归位
        // （池化复用/分段切换时不归位，开口光会被画成 320×320 的一大块）。
        this.restorePulseLayer();
        const node = sprite.node;
        const frames = this.groundGlowFrames;
        const collapseFlip = 1 - hexCollapseProgress(tileFlip, tileScale);
        const lit = frames.length > 0 && hexFlipGroundGlowStrength(tileLift, collapseFlip, easing.smooth) > 0.001;
        node.active = lit;
        if (!lit) {
            // 灭掉时位置归基准 —— 池化复用时不留下上一格的状态。
            if (node.position.y !== HEX_FLIP_GLOW_MASK_OFFSET_Y) {
                node.setPosition(0, HEX_FLIP_GLOW_MASK_OFFSET_Y, 0);
            }
            return;
        }
        // 光带下沿钉在原格：父节点抬了多少，Sprite 就往下补多少。
        node.setPosition(0, HEX_FLIP_GLOW_MASK_OFFSET_Y - tileLift, 0);
        const tint = this.terrainTintColor;
        if (tint) this.applyGroundGlowTint(tint);
        const progress = hexFlipFoldProgress(tileLift, collapseFlip);
        const frame = frames[Math.min(frames.length - 1, Math.floor(progress * frames.length))];
        if (frame) sprite.spriteFrame = frame;
    }

    private applyGroundGlowTint(tint: Color): void {
        const sprite = this.groundGlow;
        const color = sprite.color;
        if (color.r === tint.r && color.g === tint.g && color.b === tint.b
            && color.a === HEX_FLIP_GROUND_GLOW_ALPHA) return;
        this.groundGlowTintColor.r = tint.r;
        this.groundGlowTintColor.g = tint.g;
        this.groundGlowTintColor.b = tint.b;
        this.groundGlowTintColor.a = HEX_FLIP_GROUND_GLOW_ALPHA;
        sprite.color = this.groundGlowTintColor;
    }

    /**
     * 写建筑外观节点的缩放 / 显隐：`BUILDING_ICON_SCALE × buildingTypeScale × 宽度归一化 × multiplier`。
     * 详见 §18、docs/zcds-表现层与领地规范.md §87。
     */
    private applyBuildingScale(multiplier = 1): void {
        const node = this.buildingSprite.node;
        const visible = multiplier > 0;
        node.active = visible;
        if (!visible) return;
        // 四个因子：类型基准（金矿 ×1.1）× 宽度归一化 × 生成动画倍率 × 抖动拉伸（先 Y 后 X）。
        // 非抖动期两个抖动因子都是 1 ⇒ 写出来就是等比缩放。宽度归一读 `spriteFrame.rect.width`。
        const widthRatio = zcBuildingWidthRatio(this.buildingType, buildingFrameWidthOf(this.buildingSprite));
        const base = BUILDING_ICON_SCALE * this.buildingTypeScale * widthRatio * multiplier;
        const scaleX = base * this.buildingShakeScaleX;
        const scaleY = base * this.buildingShakeScaleY;
        if (node.scale.x !== scaleX || node.scale.y !== scaleY) node.setScale(scaleX, scaleY, 1);
    }

    /** 登记一次建筑「生成动画：抖动」—— 兵营产兵、主城 / 金矿产金各调一次。 只记起点；曲线与推进在 `advanceBuildingShake`。连续两次触发离得近时从头播，不接上一段尾巴。 */
    playBuildingShake(now: number, stretch?: number): void {
        this.buildingShakeStartedAt = now;
        this.buildingShakeStretch = stretch !== undefined && stretch > 1 ? stretch : BUILDING_SHAKE_STRETCH;
        this.buildingShakeScaleX = 1;
        this.buildingShakeScaleY = 1;
    }

    /**
     * 推进建筑抖动；返回是否仍在抖（false = 已播完并复位）。
     * 渲染层挂在 `renderDynamic` 上每帧调（0.15s 节流会跨掉半个相位）。播完必须显式复位，
     * 否则建筑会停在被拉长的姿态 —— 没有别的地方会把它改回来。
     */
    advanceBuildingShake(now: number): boolean {
        if (this.buildingShakeStartedAt === null) return false;
        const elapsed = now - this.buildingShakeStartedAt;
        if (elapsed >= SPAWN_SHAKE_TOTAL_SECONDS) {
            this.buildingShakeStartedAt = null;
            this.buildingShakeScaleX = 1;
            this.buildingShakeScaleY = 1;
            this.applyBuildingScale(1);
            return false;
        }
        // 建筑抖动峰值走 `this.buildingShakeStretch`（产兵 / 产金 120%，守卫塔开火 110%），
        // 与单位自己出生那一下的拉伸分开。
        this.buildingShakeScaleX = spawnShakeScaleX(elapsed, this.buildingShakeStretch);
        this.buildingShakeScaleY = spawnShakeScaleY(elapsed, this.buildingShakeStretch);
        this.applyBuildingScale(1);
        return true;
    }

    /** 识别「这一格刚被点亮」并登记生成动画的起点：只认 `canDevelop` 由假变真那一拍， 否则开局就可开发的位会重长、持续可开发的格子每帧重起（价格牌在半透明里抖）。 */
    private noteDevelopableSpawn(canDevelop: boolean, now: number, developPulseStartedAt: number | null): void {
        if (!this.developableBootstrapped) {
            this.developableBootstrapped = true;
            this.lastCanDevelop = canDevelop;
            return;
        }
        const justLit = canDevelop && !this.lastCanDevelop;
        if (justLit) {
            const anchored = typeof developPulseStartedAt === 'number' && Number.isFinite(developPulseStartedAt)
                ? Math.min(developPulseStartedAt, now)
                : now;
            this.developableSpawnStartedAt = anchored;
        }
        this.lastCanDevelop = canDevelop;
    }

    /** 是否正在播新邻格生成动画（渲染层据此把它挂进逐帧集合）。*/
    isDevelopableSpawning(): boolean {
        return this.developableSpawnStartedAt !== null;
    }

    /** 每帧推进新邻格生成动画；返回是否仍在播。 与 `advanceBuildingShake` 同款挂 `renderDynamic`：0.15s 节流播 0.5s 动画只有 3~4 帧。 */
    advanceDevelopableSpawn(now: number): boolean {
        if (this.developableSpawnStartedAt === null) return false;
        if (now - this.developableSpawnStartedAt >= ZC_HEX_NEIGHBOR_SPAWN_SECONDS) {
            this.developableSpawnStartedAt = null;
            this.applyDevelopableSpawn(now);
            return false;
        }
        this.applyDevelopableSpawn(now);
        return true;
    }

    /** 写一帧生成动画：`buildingLayer` 的缩放 + 淡入（地块本身不动）。本方法是它的唯一写入口， 不在播时落回 1 / 255 —— 没有别的地方会把它改回来。 */
    private applyDevelopableSpawn(now: number): void {
        const layer = this.buildingLayer;
        if (!layer.isValid) return;
        const startedAt = this.developableSpawnStartedAt;
        const progress = startedAt === null ? 1 : clamp01((now - startedAt) / ZC_HEX_NEIGHBOR_SPAWN_SECONDS);
        const scale = startedAt === null ? 1 : elasticPopScale(progress, DEVELOPABLE_SPAWN_FROM_SCALE);
        if (layer.scale.x !== scale || layer.scale.y !== scale) layer.setScale(scale, scale, 1);
        const value = Math.round((startedAt === null ? 1 : developableSpawnOpacity(progress)) * 255);
        const opacity = this.developableSpawnOpacity;
        if (opacity) {
            opacity.opacity = value;
            return;
        }
        // 透明时才懒挂这份 `UIOpacity`：不做淡入的格子一辈子都不会多出一个组件。
        if (value >= 255) return;
        const component = layer.getComponent(UIOpacity) ?? layer.addComponent(UIOpacity);
        component.opacity = value;
        this.developableSpawnOpacity = component;
    }

    /** 注入脉冲段序列帧（按帧序 0→4）。空数组 / 加载失败时波不显示，缩没照走。*/
    setHexPulseFrames(frames: readonly SpriteFrame[]): void {
        this.pulseFrames = frames ?? [];
    }

    /**
     * 脉冲层（`GroundGlow`）的尺寸 / 缩放归位 —— 离开脉冲段时必调。
     * 脉冲段会把它设为「320×320 + 静态对齐缩放」；它与抬升开口光共用、视图又会池化复用
     * ⇒ 不复位下次开口光会按 320×320 画出来，整条光带偏掉。
     */
    private restorePulseLayer(): void {
        const node = this.groundGlow.node;
        if (node.scale.x !== 1 || node.scale.y !== 1) node.setScale(1, 1, 1);
        // `groundGlowBaseSize` 在 `onDisable` 会清空，是真实的生命周期可空状态。
        const base = this.groundGlowBaseSize;
        if (base) node.getComponent(UITransform).setContentSize(base.width, base.height);
    }

    /**
     * 脉冲段：中间层播一道美术序列帧（`frame` = 第几张，`-1` = 波走完退场）。
     * 只换图：放大与透明度已烘焙进图，这里写的 scale 是一次性对齐换算（164×142 → 123×90）。
     * 除 `parentScale`：格根正被缩没段往 0.1 收，不除回去波会跟着一起缩。详见 §20。
     */
    private applyPulseRipple(frame: number): void {
        const sprite = this.groundGlow;
        const node = sprite.node;
        const frames = this.pulseFrames;
        // 没有帧 / 波已走完 / 帧号越界 ⇒ 整层关掉（不是「显示第 0 帧」，那会留一圈亮边）。
        if (!frames.length || frame < 0 || frame >= frames.length) {
            node.active = false;
            this.restorePulseLayer();
            return;
        }
        node.active = true;
        // 320×320 的整张画布（含波的扩散余量）铺进来；锚点 0.5 ⇒ 画布中心 = 节点原点。
        node.getComponent(UITransform)?.setContentSize(HEX_PULSE_CANVAS_SIZE, HEX_PULSE_CANVAS_SIZE);
        const parentScale = this.node.scale.x > 0 ? this.node.scale.x : 1;
        const y = ZC_LAND_TOP_CENTER_LIFT / parentScale;
        if (node.position.y !== y) node.setPosition(0, y, 0);
        const scaleX = HEX_PULSE_SCALE_X / parentScale;
        const scaleY = HEX_PULSE_SCALE_Y / parentScale;
        if (node.scale.x !== scaleX || node.scale.y !== scaleY) node.setScale(scaleX, scaleY, 1);
        const next = frames[frame];
        if (next) sprite.spriteFrame = next;
        //  类型色必须每帧都判一次：同一调用里 `renderActivation` 已经先把阵营 tint
        // 写进这张 Sprite 了（`applyGroundGlowTint`），只按「类型没变」缓存的话会被它压住。
        const tint = this.pulseTint;
        const color = sprite.color;
        if (color.r !== tint.r || color.g !== tint.g || color.b !== tint.b || color.a !== 255) {
            this.pulseTintColor.set(tint.r, tint.g, tint.b, 255);
            sprite.color = this.pulseTintColor;
        }
    }

    /** 选点阶段不创建战斗快照，直接用地图声明绘制格子状态。*/
    renderSpawnSelection(presentation: Readonly<IZCSpawnHexPresentation>): void {
        this.renderCooldown(null);
        this.healthBar.node.active = false;
        const owner = presentation.sectionOwner;
        // 优先级：基地邻格深蓝高亮 > 受阻红 > 半区 / 中立色。高亮压过受阻色是有意的：
        // 「基地周围 6 格」一律高亮，受阻由下面的 × 文案表达，不必借底色说第二遍。
        const tint = presentation.homeHighlight
            ? ZCHexView.SPAWN_BASE_NEIGHBOR_FILL
            : presentation.blocked
                ? ZCHexView.BLOCKED_FILL_COLOR
                : this.territoryFill(owner);
        // 中立格不显示：`territoryFill('neutral')` 的 alpha 为 0，`setSprite` 会直接停用这张 Sprite，
        // 棋盘底图透出来。格子边界靠 `OutlineLayer` 的矢量格线（那一层照常画）。
        this.setSprite(this.tileSprite, this.tileFrame, tint);
        // 领地轮廓由 `ZCGameRenderWorld.redrawSharedOutline` 统一画在 `OutlineLayer` 上，
        // 这一格不自己描，领地轮廓统一由棋盘 OutlineLayer 绘制。

        const selectedOwner = presentation.selectedBy;
        // 主城外观与正式对局同源：走注入的 `buildingFrameResolver`（`hq-base` 兜底），
        // 不另取「我方 / 敌方」通用图 —— 那条路径以前让选点和局内显示两种主城。
        const hqFrame = selectedOwner && this.buildingFrameResolver
            ? (this.buildingFrameResolver(null, ZCBuildingType.Hq, selectedOwner) ?? null)
            : null;
        this.setSprite(this.buildingSprite, hqFrame, presentation.confirmed
            ? Color.WHITE
            : ZCHexView.UNCONFIRMED_HQ_COLOR);
        // 与正式对局同一基准缩放（`applyBuildingScale` 是唯一写入口）：选点不调 `applyActivationFx`，
        // 不显式设就停在 prefab 的 `_lscale = 0.9`。类型倍率必须按 `hq` 重新取（不是写死 1）：
        // 上一局是金矿会大 10%，而主城自己也有 ×1.11，写死 1 会让选点比局内小一圈。
        this.buildingTypeScale = BUILDING_ICON_TYPE_SCALE[ZCBuildingType.Hq] ?? 1;
        // 类型同样显式写 `hq`：宽度归一化要按主城基准宽算，上一局若是兵营/金矿（不登记 = 1），
        // 不复位会让选点阶段的主城停在「不归一」的尺寸（比正式对局大一圈）。
        this.buildingType = ZCBuildingType.Hq;
        this.applyBuildingScale();
        // 资源点与正式对局同源：兵力资源点站表里配的兵，其余走图标。
        // 自选阶段所有资源点一律盖问号占位（`setUnknownResourceFrame`），连兵力的待机骨骼也不摆
        // —— 骨骼同样是「这一格是兵力资源」的剧透。没注入占位图时退回原行为（显真图）。
        const visual = neutralResourceVisualOf(presentation.resourceItemId);
        const maskResource = presentation.resourcePoint && !!visual
            && !!this.unknownResourceFrame;
        // 骨骼数据建视图时已由 `ZCGameRenderWorld.injectResourceUnits` 喂进来；兵种 / 数量没变
        // 时只做显隐，零 `instantiate`（`renderSpawnSelection` 也是每帧调的）。
        const unitPoint = !maskResource && presentation.resourcePoint
            && visual === ZCNeutralResourceVisual.UnitCap;
        const resourceUnits = unitPoint ? this.rebuildResourceUnitsIfNeeded() : this.hideResourceUnits();
        // 骨骼没建出来（表里没配卡 / 没单位 prefab）时才退回兵营图标兜底，别留一格空白。
        const resourceFrame = maskResource
            ? this.unknownResourceFrame
            : presentation.resourcePoint && visual && !(unitPoint && resourceUnits)
                ? this.frameForSpawnResource(visual)
                : null;
        this.setSprite(this.iconSprite, resourceFrame);
        // 与正式对局同一套落点/抬层口径（见 `renderContent` 那段）：选点阶段的地块同样互相重叠，
        // 资源图标不抬层照样会被邻格整图沿格边线切掉。
        this.setResourceIconRaised(resourceFrame !== null);
        if (resourceFrame) {
            this.applyIconPosition(ZCHexView.RESOURCE_ICON_POS);
            const base = resourceIconScale(resourceFrame);
            // 占位图内容占比比资源图大 ⇒ 乘一个系数压回同一视觉体量（理由见常量注释）。
            const resourceScale = resourceFrame === this.unknownResourceFrame
                ? base * UNKNOWN_RESOURCE_ICON_RATIO
                : base;
            this.iconSprite.node.setScale(!maskResource && visual === ZCNeutralResourceVisual.Extension
                ? -resourceScale : resourceScale, resourceScale, 1);
        } else {
            // 选点阶段不画地块类型图标（只可能是「没有图标」或资源点图标），但这个节点与对局共用，
            // 复位值必须与对局基准同源：写成 1 就是第二个「静止值」，以后这里加了图标立刻大小不一。
            this.applyIconPosition(ZCHexView.DEFAULT_TILE_ICON_POS);
            this.iconSprite.node.setScale(TILE_ICON_SCALE, TILE_ICON_SCALE, 1);
        }
        this.priceIcon.enabled = false;
        this.alignTowerPrice(false);
        // 选点阶段不出现神器点 Spine；对象池复用时显式收掉，避免上一局的 Spine 残留在选点场景。
        this.applyArtifactSpineVisible(false);

        let text = '';
        if (presentation.blocked) text = '×';
        if (presentation.regionText && !text && !selectedOwner) text = presentation.regionText;
        if (selectedOwner) text = presentation.confirmed ? '锁' : '已选';
        // 站了骨骼的格子一个字都不写（与对局一致）：这一格的语义是「这里的兵」，
        // 不是「可开发 / 可点」；区名 / × / 锁 也都让位给兵。
        if (resourceUnits) text = '';
        this.buildingLayer.active = resourceUnits ? false : (!!hqFrame || text !== '' || resourceFrame !== null);
        this.iconLabel.enabled = text !== '';
        this.iconLabel.string = text;
        this.iconLabel.color = presentation.blocked
            ? ZCHexView.INSUFFICIENT_GOLD_COLOR
            : presentation.unlocksResource
                ? ZCHexView.RESOURCE_RESOLVED_COLOR
                : ZC_CLIENT_COLORS.white;
        // 正式对局的首帧必须无条件重绘，不能复用选点阶段留下的 contentKey。
        this.contentKey = '';
    }

    /**
     * 选点阶段的资源图标（宝箱 / 金币 / 金矿 / 神器）。`unit_cap` 正常走不到这里，
     * 只有骨骼建不出来（表没配 `rewardCardId` / 没有单位 prefab）时才用兵营图标兜底。
     */
    private frameForSpawnResource(id: string): SpriteFrame | null {
        if (id === 'unit_cap') return this.barracksIconFrame;
        return this.frameForResource(id);
    }

    /** 结算扫场覆盖：把这一格画成 `owner`（null = 恢复正常按 `state.owner` 渲染）。详见 §21。*/
    setSweepOwner(owner: ZCOwner | null, mix = 0, shimmer = 0): void {
        this.sweepOwner = owner;
        this.sweepMix = clamp01(mix);
        this.sweepShimmer = clamp01(shimmer);
        if (owner === null) {
            this.sweepKey = '';
            return;
        }
        // 回正到 1 的格子这条闪烁已经不参与配色 ⇒ 不并进指纹（见 `sweepKey` 的说明）。
        const shimmerKey = this.sweepMix >= 1 ? 0 : Math.round(this.sweepShimmer * 16);
        this.sweepKey = `${owner}:${Math.round(this.sweepMix * 32)}:${shimmerKey}`;
    }

    /** 开局归属扩散波：把这一格从 `from`（半区色）过渡到 `to`（战斗底色）。详见 §22。*/
    setClaimWave(wave: Readonly<{ from: ZCFaction; to: ZCFaction; progress: number }> | null): void {
        if (wave === null) {
            if (this.claimWave === null) return;
            this.claimWave = null;
            // 收工时把静态指纹清掉：覆盖期写进去的颜色只在「进度 1」时与常规渲染同值，
            // 中途收工（重开一局 / 止波）必须让下一拍 `render` 无条件重算一遍真实底色。
            this.contentKey = '';
            return;
        }
        this.claimWave = { from: wave.from, to: wave.to, progress: clamp01(wave.progress) };
        this.applyClaimWaveTint();
    }

    /** 扩散波中途换色：只改色，不动 `spriteFrame`。 必须走 `setSprite`：波末可能就是中立色（alpha 0），那一格要跟着渐隐停用。 */
    private applyClaimWaveTint(): void {
        const wave = this.claimWave;
        if (!wave) return;
        const tint = this.claimWaveTint(wave.from, wave.to, wave.progress);
        this.terrainTintColor = tint;
        this.applyGroundGlowTint(tint);
        this.setSprite(this.tileSprite, this.tileFrame, tint);
    }

    /** 扩散波的颜色：`fromOwner` → `toOwner` 按 `progress` 线性过渡。 两端都用 `territoryFill` 算 ⇒ 与常规渲染逐位一致，起手与收工都不闪。 */
    private claimWaveTint(fromOwner: ZCFaction, toOwner: ZCFaction, progress: number): Color {
        const from = this.territoryFill(fromOwner);
        const to = this.territoryFill(toOwner);
        if (progress <= 0) return from;
        if (progress >= 1) return to;
        return new Color(
            from.r + (to.r - from.r) * progress,
            from.g + (to.g - from.g) * progress,
            from.b + (to.b - from.b) * progress,
            from.a + (to.a - from.a) * progress,
        );
    }

    onDestroy(): void {
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.clickHandler = null;
        for (const node of this.resourceUnitNodes) {
            if (node.isValid && node.parent !== this.node) node.destroy();
        }
        // 脉冲段只换 `spriteFrame`，没有运行时材质要销毁。
        // 🔴 销毁期别碰子节点组件（规则 176）：`groundGlow.customMaterial = null` 之类会炸整个销毁。详见 §23。
        this.groundGlowBaseSize = null;
        this.customRespawnHeadFrame = null;
    }

    private onTouchEnd(): void {
        if (this.clickHandler) {
            this.clickHandler();
        }
    }

    /** 内容指纹：只有影响画面的字段才进 key，值没变就整块跳过。`sweepKey` 也并进来 —— 扫场覆盖必然导致下一帧重绘。每帧每格都会走这里，别分配临时数组。 */
    private contentSignature(
        state: DeepReadonly<ZCHexState>,
        presentation: Readonly<IZCHexPresentation>,
        canDevelop: boolean,
        affordable: boolean,
        showDevelopable: boolean,
        towerLocked: boolean,
    ): string {
        const neutral = state.neutralFeature;
        const neutralAwake = neutral ? String(neutral.awake) : 'undefined';
        const neutralEffect = neutral && neutral.effect ? neutral.effect : '';
        //  `claimed` 进指纹：未激活的强化门画灰图、未激活的资源点铺 lock_gride，
        //  不能指望 `owner` 顺带变化来触发重绘。
        const neutralClaimed = neutral ? String(neutral.claimed === true) : 'undefined';
        const neutralStatus = neutral
            ? (neutral.windowUntil > presentation.now ? 'active' : neutral.readyAt > presentation.now ? 'cooling' : 'ready')
            : 'ready';
        const towerItem = state.neutralResourceId ? neutralResourceItemOf(state.neutralResourceId) : undefined;
        const towerKey = towerItem?.resourceType === ZCNeutralResourceType.Tower
            ? `${towerLocked}:${presentation.canBuildTower === true}:${presentation.playerGold >= (towerItem.towerCost ?? 0)}`
            : '';
        // 点亮方进指纹：塔位从「灰色锁面」变成「某一方的地」既不改 `owner` 也不改 `canDevelop`，
        // 只靠上面那几个键会让底色停在灰色（同 `neutralClaimed` 那条）。
        const towerUnlockOwner = presentation.towerUnlockOwner ?? 'neutral';
        return `${state.owner}|${this.sweepKey}|${state.state}|${state.building}`
            + `|${state.tileType}|${state.neutralResourceId ?? 0}|${state.towerId ?? 0}|${state.tier}`
            + `|${state.developmentCost}|${state.developmentResolved}|${canDevelop}`
            + `|${affordable}|${presentation.hideNeutralResourceLabel === true}`
            + `|${presentation.boundaryMask ?? 0}|${showDevelopable}`
            + `|${neutralAwake}|${neutralEffect}|${neutralStatus}|${neutralClaimed}|${towerKey}`
            + `|${towerUnlockOwner}`;
    }

    renderMonsterPatrol(x: number, y: number): void {
        this.monsterOffsetX = x;
        this.monsterOffsetY = y;
        for (let i = 0; i < this.resourceUnitNodes.length; i += 1) {
            this.positionResourceUnit(this.resourceUnitNodes[i], i, this.resourceUnitNodes.length);
        }
        if (!this.monsterBarBase) this.monsterBarBase = this.healthBar.node.position.clone();
        if (this.monsterHeadY !== undefined) this.positionMonsterHeader();
        else this.healthBar.node.setPosition(this.monsterBarBase.x + x, this.monsterBarBase.y + y, this.monsterBarBase.z);
    }

    private positionResourceUnit(node: Node, index: number, count: number): void {
        // ResourceLayer 与 HexLayer 共用棋盘原点，抬层后要补回格心坐标。
        const origin = node.parent === this.node ? Vec3.ZERO : this.node.position;
        const facing = Math.sign(node.scale.x / this.monsterBaseScaleX);
        const offsetX = (index - (count - 1) / 2) * ZCHexView.RESOURCE_UNIT_SPACING;
        node.setPosition(origin.x + this.monsterOffsetX + this.monsterCenterX * facing + offsetX,
            origin.y + this.monsterOffsetY + this.resourceUnitBaseY, 0);
    }

    private positionMonsterHeader(): void {
        if (this.monsterHeadY === undefined) return;
        const bar = this.healthBar.node;
        const focus = this.monsterFocusButton.node;
        const spine = this.monsterFocusSpine ? this.monsterFocusSpine.node : null;
        this.monsterBarBase ??= bar.position.clone();
        this.monsterFocusBase ??= focus.position.clone();
        if (spine) this.monsterSpineBase ??= spine.position.clone();
        const halfBar = bar.getComponent(UITransform).contentSize.height / 2;
        const halfButton = focus.getComponent(UITransform).contentSize.height / 2;
        // 实战中血条和按钮都挂在棋盘状态层，需要加上本格在棋盘上的坐标。
        const origin = bar.parent === this.node ? Vec3.ZERO : this.node.position;
        const x = origin.x + this.monsterOffsetX;
        const barY = origin.y + this.monsterOffsetY + this.monsterHeadY + ZC_MONSTER_HEALTH_BAR_GAP + halfBar;
        const barTopY = barY + halfBar;
        bar.setPosition(x, barY, this.monsterBarBase.z);
        // 按钮**底边**贴血条顶边往上 `ZC_MONSTER_FOCUS_GAP_ABOVE_BAR`：
        // 两个半高都加回去，才叫「按钮底边 ↔ 血条顶边」，不是中心距。
        const buttonY = zcMonsterFocusButtonY(barTopY, halfButton);
        focus.setPosition(x, buttonY, this.monsterFocusBase.z);
        // 🔴 文案压在**按钮框上沿之上**：交叉双剑画在框里，「取消集火 2.1s」会糊在剑身上。
        // 几何全由 `zcMonsterFocusLabelY` 算（框高与字高各取一半），改字号 / 框高不用再手调。
        // 只在「文案确实是按钮的子节点」时写：老 prefab / 单测桩里它可能挂在别处。
        const label = this.monsterFocusLabel ? this.monsterFocusLabel.node : null;
        if (label && label.parent === focus) {
            this.monsterLabelBase ??= label.position.clone();
            const halfLabel = label.getComponent(UITransform).contentSize.height / 2;
            label.setPosition(this.monsterLabelBase.x,
                zcMonsterFocusLabelY(halfButton, halfLabel), this.monsterLabelBase.z);
        }
        // 🔴 集火**特效**要单独落位：它挂在按钮节点里、美术整体画在节点原点之上（骨架 `bounds.y`），
        // 「原点到可见底边」还差 `bounds.y × 缩放`。放大 1.5 倍后把美术底边压到「血条顶边 + 3px」。
        // 传的是相对按钮的局部 y（按钮父节点 scale 恒 1）。
        if (spine) {
            this.monsterSpineBaseScale ??= spine.scale.clone();
            const spineScale = zcMonsterFocusSpineScale(this.monsterSpineBaseScale.y);
            if (spine.scale.y !== spineScale) spine.setScale(spineScale, spineScale, spine.scale.z);
            const artLift = zcMonsterFocusSpineArtLiftPx(this.monsterFocusSpineArtLiftValue(), spineScale);
            spine.setPosition(spine.position.x, zcMonsterFocusSpineY(barTopY, artLift) - buttonY, spine.position.z);
        }
    }

    /** 集火特效骨架的 `bounds.y`（美术底边离节点原点的距离）。只在第一次进野怪态读一次，读不到给 `null`。*/
    private monsterFocusSpineArtLiftValue(): number | null {
        if (this.monsterSpineArtLift !== undefined) return this.monsterSpineArtLift;
        const skeleton = this.monsterFocusSpine;
        const data = skeleton && skeleton.skeletonData ? skeleton.skeletonData.getRuntimeData(true) : null;
        const boundsY = data ? data.y : null;
        this.monsterSpineArtLift = Number.isFinite(boundsY) ? (boundsY as number) : null;
        return this.monsterSpineArtLift;
    }

    private restoreMonsterHeader(): void {
        if (this.monsterBarBase) this.healthBar.node.setPosition(this.monsterBarBase);
        if (this.monsterFocusBase) this.monsterFocusButton.node.setPosition(this.monsterFocusBase);
        //  文案的抬高也要还回去：它同样是借用坐标，池化复用会把 +30px 带进下一格。
        if (this.monsterLabelBase && this.monsterFocusLabel) {
            this.monsterFocusLabel.node.setPosition(this.monsterLabelBase);
        }
        this.monsterLabelBase = null;
        if (this.monsterSpineBase && this.monsterFocusSpine) this.monsterFocusSpine.node.setPosition(this.monsterSpineBase);
        //  放大 1.5 倍也要还原：池化复用会把放大的特效带进下一个（非野怪）地块。
        if (this.monsterSpineBaseScale && this.monsterFocusSpine) {
            this.monsterFocusSpine.node.setScale(this.monsterSpineBaseScale.x, this.monsterSpineBaseScale.y, this.monsterSpineBaseScale.z);
        }
        this.monsterBarBase = null;
        this.monsterFocusBase = null;
        this.monsterLabelBase = null;
        this.monsterSpineBase = null;
        this.monsterSpineBaseScale = null;
        //  血条 / 集火按钮只是**借**进角色层参与排序，退出野怪态一律还回去 —— 这根血条城墙和建筑也在用。
        //  位置不用重算：角色层与 `CooldownOverlay` 共用棋盘坐标。可能没绑（旧 prefab / 单测桩），缺哪个跳哪个。
        if (this.healthBar && this.healthBar.node) this.restoreMonsterParent(this.healthBar.node, this.monsterBarHome);
        if (this.monsterFocusButton && this.monsterFocusButton.node) {
            this.restoreMonsterParent(this.monsterFocusButton.node, this.monsterFocusHome);
        }
        this.monsterBarHome = null;
        this.monsterFocusHome = null;
        this.monsterTrailing.length = 0;
    }

    private restoreMonsterParent(node: Node, home: Node | null): void {
        if (!home || !home.isValid) return;
        if (node.parent !== home) node.setParent(home);
    }

    /**
     * 把野怪（身体 / 血条 / 集火按钮）搬进角色层，交给渲染层统一按 y 排序。必须由每帧的
     * `renderMonsterFocus` 触发：`initialize` 里建骨骼跑在 `attachCooldownOverlay` 之前，
     * 搬早了血条会被随后的抬高逻辑按错误坐标系落位。组内层序恒为：身体 → 血条 → 按钮。
     */
    private syncMonsterTrailingNodes(): void {
        const layer = this.characterLayer;
        const body = this.resourceUnitNodes.length ? this.resourceUnitNodes[0] : null;
        if (!layer || !layer.isValid || !this.monsterDefinition || !body || !body.isValid || !body.active) {
            this.monsterTrailing.length = 0;
            return;
        }
        const bar = this.healthBar.node;
        const focus = this.monsterFocusButton.node;
        if (body.parent !== layer) body.setParent(layer);
        if (bar.parent !== layer) {
            if (!this.monsterBarHome || !this.monsterBarHome.isValid) this.monsterBarHome = bar.parent;
            bar.setParent(layer);
        }
        if (focus.parent !== layer) {
            if (!this.monsterFocusHome || !this.monsterFocusHome.isValid) this.monsterFocusHome = focus.parent;
            focus.setParent(layer);
        }
        this.monsterTrailing.length = 0;
        this.monsterTrailing.push(bar, focus);
    }

    /** 按本局主角皮肤注入复活徽标头像帧；传 `null` 回落 prefab 默认的 `tx_01`。*/
    setCaptainRespawnHeadFrame(frame: SpriteFrame | null): void {
        this.customRespawnHeadFrame = frame;
        const headFrame = frame ?? this.respawnHeadFrame;
        if (this.respawnBadge && this.respawnBadge.isValid && this.respawnBadge.active
            && this.respawnHead && this.respawnHead.isValid && headFrame) {
            this.respawnHead.spriteFrame = headFrame;
        }
    }

    /**
     * 主角复活徽标：基地上方圆头像 + 一圈进度环。只有玩家方、且格子是真建筑时才画
     * （敌方也在复活，4 个徽标会把画面撑乱；主城成废墟后 `hqOf` 拿不到它）。
     * 进度只夹不猜：越界值按 0..1 夹，宁可停在端点也别让环倒着转。
     */
    private renderCaptainRespawn(
        state: DeepReadonly<ZCHexState>,
        respawn: Readonly<ZCCaptainRespawn> | null,
    ): void {
        const badge = this.respawnBadge;
        if (!badge || !badge.isValid) return;
        const show = !!respawn && state.owner === ZCOwner.Player && state.building !== ZCBuildingType.None;
        const appeared = badge.active !== show;
        if (appeared) badge.active = show;
        if (!show) return;
        // 刚显示那一拍先顶一次（本帧别闪）。此后由 `ZCGameRenderWorld.renderDynamic` 在
        // **角色排序之后**每帧再顶：徽标挂在角色层里，`renderCharacterOrder` 每帧会把单位
        // 重排到 0..n-1，光靠这里一次会被下一帧挤下去（用户实测：「复活的角色 UI 没在最上层」）。
        if (appeared) this.raiseRespawnBadge();
        const headFrame = this.customRespawnHeadFrame ?? this.respawnHeadFrame;
        if (this.respawnHead && this.respawnHead.isValid && headFrame) {
            this.respawnHead.spriteFrame = headFrame;
        }
        this.advanceCaptainRespawn(respawn.progress, respawn.secondsLeft);
    }

    /**
     * 把徽标抬到所在层的末位（最上）。幂等：已经在末位就一次 `setSiblingIndex` 都不写。
     *
     * 徽标由 `ZCGameRenderWorld.attachCooldownOverlay` 搬进**角色层**（单位 / 野怪那一层，
     * 排在棋盘之后）—— 只搬进 `CooldownOverlay` 不够：角色层整层压在棋盘之上，站在基地上的
     * 主角会把徽标盖住。角色层每帧 `renderCharacterOrder` 会按 y 重排单位，所以本方法要跟着
     * 每帧在排序**之后**跑一次，光在显示那一拍调一次会被下一帧挤下去。
     */
    raiseRespawnBadge(): void {
        const badge = this.respawnBadge;
        if (!badge || !badge.isValid) return;
        const parent = badge.parent;
        if (!parent || !parent.isValid) return;
        const last = parent.children.length - 1;
        if (last < 0 || badge.getSiblingIndex() === last) return;
        badge.setSiblingIndex(last);
    }

    /**
     * 把徽标摆在「建筑可见顶 + 2px」之上，别压住基地（2026-12-04）。
     *
     * 建筑顶按**当前帧**现算：`BuildingIcon` 是 `_sizeMode = TRIMMED` ⇒ 画出来就是 `rect`，
     * 顶 = 节点 y + `rect.height` × 节点 `scaleY` / 2。主城在 `base_main`(155) / `hq-base`(121)
     * 之间换图、或再调 `BUILDING_ICON_TYPE_SCALE` 都会自动跟着走，不在 prefab 里钉死一个 y。
     * 帧缺失（桩 / 还没换图）⇒ 不搬，停在 prefab 的默认位。
     */
    private placeRespawnBadge(): void {
        const badge = this.respawnBadge;
        // 常态关着：`renderContent` 会对全场每一格都调一次，没复活就不该做这几下取属性。
        if (!badge || !badge.active) return;
        const sprite = this.buildingSprite;
        const node = sprite?.node;
        const rect = sprite?.spriteFrame?.rect;
        const position = node?.position;
        const scale = node?.scale;
        if (!node || !rect || !position || !scale) return;
        if (!(rect.height > 0) || !Number.isFinite(scale.y)) return;
        const top = position.y + rect.height * scale.y * 0.5;
        const y = zcRespawnBadgeCenterY(top);
        if (!Number.isFinite(y)) return;
        // 横坐标一起取建筑的：徽标与 `BuildingIcon` 都挂在棋盘 overlay 层
        // （见 `ZCGameRenderWorld.attachCooldownOverlay`），同一套棋盘坐标；
        // 只改 y 会留着上一次的 x —— 换图 / 换局后徽标会横向飘到别的格子上。
        if (badge.position.x === position.x && badge.position.y === y) return;
        badge.setPosition(position.x, y, 0);
    }

    /**
     * 复活环每帧推进（0.15s 静态刷新跟不上 3 秒倒计时，每跳 5% 肉眼可见）。
     * 返回是否还在显示；复活结束那一刻
     * `captainRespawns` 里就没有这一格了，下一次 `render` 会关掉徽标。
     */
    advanceCaptainRespawn(progress: number, secondsLeft: number): boolean {
        const badge = this.respawnBadge;
        if (!badge || !badge.isValid || !badge.active) return false;
        if (this.respawnRing && this.respawnRing.isValid) this.respawnRing.fillRange = clamp01(progress);
        this.respawnSecondsLabel.string = String(Math.ceil(secondsLeft));
        return true;
    }

    /** 一格共用一根血条：优先城墙耐久，其次建筑或野怪生命。详见 §24。*/
    private renderHealthBar(state: DeepReadonly<ZCHexState>, now: number): void {
        const bar = this.healthBar;
        // 旧存档 / 测试桩可能没有城墙字段，缺字段一律按「没有墙」处理。
        const wallHp = Number.isFinite(state.wallHp) ? state.wallHp : 0;
        const wallMaxHp = Number.isFinite(state.wallMaxHp) ? state.wallMaxHp : 0;
        const hasWall = wallHp > 0 && wallMaxHp > 0;
        const barHp = hasWall ? wallHp : state.hp;
        const barMaxHp = hasWall ? wallMaxHp : state.maxHp;
        updateHealthBar(bar, barHp, barMaxHp,
            pickHealthBarFill(state.owner, this.barFillPlayer, this.barFillEnemy,
                this.barFillEnemy2, this.barFillEnemy3));
        // 血量比上一帧少 = 这一帧挨了打。第一次渲染只记基线：格子视图是随地图
        // 一次建好的，若不记基线，开局第一帧就会把「满血」当成「刚被打」。
        const damaged = (this.observedHp !== null && state.hp < this.observedHp)
            || (this.observedWallHp !== null && wallHp < this.observedWallHp);
        this.observedHp = state.hp;
        this.observedWallHp = wallHp;
        if (damaged) this.lastDamagedAt = now;
        // updateHealthBar 已经把「maxHp 非法」写进 active，这里再叠 3 秒显示窗口。
        const feature = state.neutralFeature;
        const isMonsterAlive = feature !== undefined && typeof feature.awake === 'boolean' && !feature.claimed;
        bar.node.active = bar.node.active && (isMonsterAlive || isHealthBarVisible(this.lastDamagedAt, now));
        // 扣血白条：城墙耐久 → 建筑耐久切换、以及任意一次掉血都走同一条曲线（只看比例）。
        this.lastBarRatio = healthBarRatio(barHp, barMaxHp);
        this.barTrailAnimating = this.damageTrail.render(bar, this.lastBarRatio, now);
    }

    /** 白条是否还在收（静态刷新 0.15s、白条只有 0.13s，走静态刷新会一帧闪没）。 静态刷新时登记，动态帧里推进，播完返回 `false` 自动出队。平时集合为空 ⇒ 零开销。 */
    isHealthBarTrailAnimating(): boolean {
        return this.barTrailAnimating;
    }

    /** 动态帧推进白条（只给已经在收的那些地块调，不遍历整盘）。返回是否还活着。*/
    advanceHealthBarTrail(now: number): boolean {
        this.barTrailAnimating = this.damageTrail.render(this.healthBar, this.lastBarRatio, now);
        return this.barTrailAnimating;
    }

    private renderTerrain(
        state: DeepReadonly<ZCHexState>,
        canDevelop: boolean,
        towerUnlockOwner: ZCFaction | null = null,
    ): void {
        // 中立 → 可开发（点了相邻格亮出的购买位）按玩家色染色，与"纯中立"染色不同；
        // 已被某一方点亮的防御塔点位同理，只是点亮方可能是敌方（口径在 `territoryTintOwner`）。
        // 纯中立格 `tint.a` 为 0 ⇒ 这一格不显示（口径见 `NEUTRAL_FILL_ALPHA`）。
        const tint = this.territoryTint(state, canDevelop, towerUnlockOwner);
        // 缓存给抬升侧面的半透明涂抹用，避免光效再算一遍归属。
        this.terrainTintColor = tint;
        this.applyGroundGlowTint(tint);
        // 未激活的中立资源点整格换成 `lock_gride` 贴图。
        // 🔴 必须用**纯白**：中立格阵营色 alpha 恒 0，`setSprite` 会直接停用 Sprite
        // （"不画"与"画一张全透明"在 DC 上是两回事）—— 照搬 tint 等于这张图一张都不显示。
        const locked = this.neutralInactiveTileFrame(state, towerUnlockOwner);
        this.setSprite(this.tileSprite, locked ?? this.tileFrame, locked ? Color.WHITE : tint);
    }

    /** 中立资源点「还没激活」吗？判据全在 `zcNeutralResourceInactiveOf`（零 `cc`，用例直接断言）。 */
    private isNeutralResourceInactive(state: DeepReadonly<ZCHexState>): boolean {
        return zcNeutralResourceInactiveOf(state.neutralResourceId, state.neutralFeature?.claimed);
    }

    /**
     * 未激活中立资源点的地块帧，其余情况返回 null。 两段过渡期不插这张图：结算扫场与扩散波都靠 `tint` 表达「从 A 色走到 B 色」，
     * 换掉 `spriteFrame` 会让这格不参加过渡。
     *
     * 已被某一方点亮的防御塔点位（`towerUnlockOwner` 非空）也不插：那时候它不再是「锁着的资源」，
     * 而是那一方马上要买的下一步 —— 底图要让位给阵营色（需求：「地块颜色要归属解锁它的玩家颜色」）。
     */
    private neutralInactiveTileFrame(
        state: DeepReadonly<ZCHexState>,
        towerUnlockOwner: ZCFaction | null = null,
    ): SpriteFrame | null {
        if (this.sweepOwner !== null || this.claimWave !== null) return null;
        if (towerUnlockOwner !== null) return null;
        if (!this.isNeutralResourceInactive(state)) return null;
        return this.neutralResourceFrames
            ? (this.neutralResourceFrames.get(ZC_NEUTRAL_INACTIVE_TILE_ART) ?? null)
            : null;
    }

    private territoryTint(
        state: DeepReadonly<ZCHexState>,
        canDevelop: boolean,
        towerUnlockOwner: ZCFaction | null = null,
    ): Color {
        if (this.sweepOwner !== null) return this.sweepFill(this.sweepOwner, this.sweepMix, this.sweepShimmer);
        // 开局归属扩散：这一格还没轮到时按半区色画（`progress` 0），到了才过渡到战斗底色。
        // 压过下面那条常规口径，因为整盘底色此刻还没回到战斗态 —— 波前只管何时回。
        if (this.claimWave !== null) {
            return this.claimWaveTint(this.claimWave.from, this.claimWave.to, this.claimWave.progress);
        }
        if (state.state === ZCTileState.Ruins) {
            // 废墟格按归属方上色（阵营色往废墟灰里混 45%，既认得出人、也看得出废）。
            // 取色口径见 `zcRuinsFactionColor`。
            const color = zcRuinsFactionColor(state.owner);
            return new Color(color.r, color.g, color.b, ZCHexView.TERRITORY_FILL_ALPHA);
        }
        return this.territoryFill(territoryTintOwner(state.owner, canDevelop, towerUnlockOwner));
    }

    /** 领地填色。`deep` = 取该阵营的深饱和版（`zcDeepFactionColor`），结算扫场铺底用； 常规渲染恒为 `false`，除了扫场没有任何路径会拿到深色。 */
    private territoryFill(
        owner: ZCFaction,
        alpha: number = ZCHexView.TERRITORY_FILL_ALPHA,
        deep = false,
    ): Color {
        // 中立格没有任何显示（口径见 `NEUTRAL_FILL_ALPHA`）：alpha 恒 0，色相只在过渡色里参与混色。
        if (owner === 'neutral') {
            const shade = deep ? zcDeepFactionColor('neutral') : ZCHexView.NEUTRAL_FILL_RGB;
            return new Color(shade.r, shade.g, shade.b, ZCHexView.NEUTRAL_FILL_ALPHA);
        }
        const color = deep ? zcDeepFactionColor(owner) : zcFactionColor(owner);
        return new Color(color.r, color.g, color.b, alpha);
    }

    /** 扫场底色：`mix` `0` → 深饱和阵营色（刚铺上），`1` → 阵营当前色（已回正），中间线性过渡。 详见 §25。 */
    private sweepFill(owner: ZCFaction, mix: number, shimmer: number): Color {
        const deep = this.territoryFill(owner, ZCHexView.TERRITORY_FILL_ALPHA, true);
        const sparkling = shimmer > 0 ? zcTowardWhite(deep, shimmer) : deep;
        if (!(mix > 0)) return sparkling;
        const current = this.territoryFill(owner);
        if (mix >= 1) return current;
        const blend = (from: number, to: number): number => Math.round(from + (to - from) * mix);
        return new Color(
            blend(sparkling.r, current.r),
            blend(sparkling.g, current.g),
            blend(sparkling.b, current.b),
            blend(sparkling.a, current.a));
    }

    private renderContent(
        state: DeepReadonly<ZCHexState>,
        canDevelop: boolean,
        affordable: boolean,
        hideNeutralResourceLabel: boolean,
        showDevelopable = false,
        now = 0,
        playerGold = 0,
        canBuildTower?: boolean,
        towerLocked = false,
    ): void {
        const enemyCanDevelop = state.owner !== ZCOwner.Player && state.owner !== 'neutral' && state.state === ZCTileState.Developable
            && state.building === ZCBuildingType.None && !state.developmentResolved;
        const ruins = state.state === ZCTileState.Ruins;
        const hasBuilding = !canDevelop && !ruins && state.building !== ZCBuildingType.None;
        // 缩没段（建筑还没长出来）仍按「开发前」外观渲染：图标+价格数字，建筑先不显示。
        // 用 `showDevelopable` 把 `canDevelop` 临时抬成 true、`hasBuilding` 压成 false，
        // 图标（`state.tileType` 开发后仍在）与 `developmentCost` 都还能还原出来。
        const effectiveCanDevelop = canDevelop || (showDevelopable && state.building !== ZCBuildingType.Tower);
        const showBuilding = !showDevelopable && hasBuilding;
        const buildingFrame = this.resolveBuildingFrame(state, ruins, showBuilding);
        this.setSprite(this.buildingSprite, buildingFrame, this.buildingTint(state, ruins));
        // 换帧 ⇒ 宽度归一化因子变了，必须就地重写缩放：`applyActivationFx` 本拍读到的还是上一张帧的宽度，
        // 主城从 `hq-base`(103) 换到 `base_main`(174) 时会先大一号再缩回去。
        this.applyBuildingScale(this.lastActivationFx ? this.lastActivationFx.buildingPopScale : 1);
        // 换帧 / 换缩放 ⇒ 建筑可见顶跟着变，复活徽标要重新贴到「顶 + 2px」。
        // 只能放在这里而不是 `renderCaptainRespawn`：那一拍还拿不到本帧的 `spriteFrame`（它在这之后才写）。
        this.placeRespawnBadge();

        // 兵力资源点（`unit_cap`）走格内骨骼、不走图标 / 文字；领取后 `neutralResourceId` 被清空
        // ⇒ 走下面的分支自动收掉。三元里给 `&&` 加括号，裸写会被 TS 解析成语法错误。
        const resourceVisual = neutralResourceVisualOf(state.neutralResourceId);
        const monster = resourceVisual === ZCNeutralResourceVisual.Monster;
        const wantsResourceUnits = (resourceVisual === ZCNeutralResourceVisual.UnitCap || monster)
            && !hideNeutralResourceLabel;
        const resourceUnits = wantsResourceUnits
            ? this.rebuildResourceUnitsIfNeeded()
            : this.hideResourceUnits();
        //  野怪三态染色：未激活灰 / 激活暗红 / 被玩家方打下回正常色。判据全在 `zcMonsterTintStateOf`。
        const tintState = zcMonsterTintStateOf({
            monster,
            owner: state.owner,
            awake: state.neutralFeature?.awake === true,
            hp: state.hp,
        });
        this.noteMonsterCapture(monster, state.owner, tintState);
        const monsterTint = tintState ? MONSTER_TINT_COLORS[tintState] : Color.WHITE;
        const idleScale = zcMonsterIdleTimeScale(tintState);
        for (const skeleton of this.resourceUnitSkeletons) {
            skeleton.color = monsterTint;
            if (this.monsterAttackStartedAt === undefined) skeleton.timeScale = idleScale;
        }
        // 神器充能点（`artifact_charge`）：若 prefab 已挂 Spine 动画（六边形底 + 问号指示器），
        // 走 Spine 分支——不显示静态神器图标、也不写中文兜底。`null`（prefab 未挂 Spine）
        // 时回退到旧逻辑（`artifactChargeFrame` 静态图 / 文字兜底）。
        const useArtifactSpine = resourceVisual === ZCNeutralResourceVisual.ArtifactCharge
            && !hideNeutralResourceLabel && !!this.artifactHexSpine;
        const effect = state.neutralFeature ? state.neutralFeature.effect : undefined;
        // 未激活的门用灰版图（需求原话「强化门增加一个未激活的状态，使用对应图片的 gray 状态」）。
        const neutralInactive = this.isNeutralResourceInactive(state);
        const towerItem = resourceVisual === ZCNeutralResourceVisual.Tower && !hideNeutralResourceLabel
            ? neutralResourceItemOf(state.neutralResourceId) : undefined;
        const towerCost = towerItem?.towerCost ?? 0;
        const towerAffordable = !towerItem || playerGold >= towerCost;
        const resourceFrame = resourceVisual && !monster && !hideNeutralResourceLabel && !useArtifactSpine
            ? (towerItem ? this.towerSiteFrame : this.frameForResource(resourceVisual, effect, neutralInactive))
            : null;
        const coolingGate = Boolean(state.neutralFeature && state.neutralFeature.effect
            && state.neutralFeature.readyAt > now && !(state.neutralFeature.windowUntil > now));
        const developFrame = enemyCanDevelop ? this.enemyDevelopFrame : effectiveCanDevelop
            ? this.frameForTileType(state.tileType || tileTypeFromLegacyHex(state))
            : null;
        this.setSprite(this.iconSprite,
            resourceFrame ?? developFrame,
            coolingGate || towerLocked ? GATE_COOLDOWN_TINT : Color.WHITE);
        // 神器点 Spine 显隐与动画：六边形底播 `animation`（循环），问号指示器播 `ui_indicatorNPC`（循环）。
        this.applyArtifactSpineVisible(useArtifactSpine);
        const showTowerCost = !!towerItem && !towerLocked && towerCost > 0 && (canBuildTower ?? true);
        let iconPos: Readonly<{ x: number; y: number; z: number }> = resourceFrame
            ? ZCHexView.RESOURCE_ICON_POS
            : enemyCanDevelop
                ? ZCHexView.ENEMY_DEVELOP_ICON_POS
                : ZCHexView.DEFAULT_TILE_ICON_POS;
        if (towerItem) {
            // 单独显示时对齐可见台面。有价格时按图标尺寸留出下方空间。
            const base = this.buildingLayer.position;
            const coin = this.priceIcon.node;
            const pricedY = showTowerCost
                ? coin.position.y + (coin.getComponent(UITransform).height * coin.scale.y
                    + this.iconSprite.node.getComponent(UITransform).height) / 2 + TOWER_PRICE_GAP
                : HEX_GRID_CONTENT_LIFT - base.y;
            this.towerSiteIconPosition.set(-base.x, pricedY, 0);
            iconPos = this.towerSiteIconPosition;
        }
        //  必须先抬层、再写坐标：`applyIconPosition` 按「图标当前挂在谁下面」决定要不要补偏移。
        //  只有资源点图标需要抬（地块类型图标字形只占节点中段，不会被邻格切到）；神器 Spine 同层。
        this.setResourceIconRaised(resourceFrame !== null || useArtifactSpine);
        this.applyIconPosition(iconPos);
        //  两条分支都显式写缩放：两者共用 `iconSprite`，节点随对象池复用，漏写就沿用上一格的值。
        //  金币图标与数字在另一组节点上，这里不碰。
        if (resourceFrame) {
            // 三个因子全在这一个纯函数里：画布归一 × 趣味资源 0.85 × 逐键倍率（传送门再压一次）。
            const scale = towerItem ? 1 : zcNeutralResourceIconScale(resourceVisual, resourceFrame, !!state.neutralFeature);
            this.iconSprite.node.setScale(resourceVisual === ZCNeutralResourceVisual.Extension ? -scale : scale, scale, 1);
        } else if (this.iconSprite.node.scale.x !== TILE_ICON_SCALE) {
            this.iconSprite.node.setScale(TILE_ICON_SCALE, TILE_ICON_SCALE, 1);
        }
        this.priceIcon.enabled = (effectiveCanDevelop || showTowerCost) && !!this.priceIcon.spriteFrame;

        let text = '';
        if (towerItem) {
            text = showTowerCost ? String(towerCost) : '';
        } else if (resourceVisual && !hideNeutralResourceLabel && !state.neutralFeature && !resourceFrame && !resourceUnits && !useArtifactSpine) {
            text = NEUTRAL_RESOURCE_LABELS[resourceVisual] || '';
        } else if (effectiveCanDevelop) text = String(state.developmentCost);
        else if (showBuilding && !buildingFrame) {
            // 没配外观图（旧存档 / 美术缺图）时才退「城/金/兵/塔」字 + 等级。
            const symbol = BUILDING_SYMBOLS[state.building];
            text = state.building === ZCBuildingType.Hq ? symbol : `${symbol}\n${state.tier}`;
        }
        // 骨骼挂在 `buildingLayer` 之外（根下），关掉它不影响骨骼；骨骼模式下建筑/价格层
        // 不该继续亮着（那是「可开发」的语义，与本格无关）。神器点 Spine 也挂在 BuildingLayer
        // 下，所以 Spine 显示时 BuildingLayer 必须 active。
        this.buildingLayer.active = resourceUnits && !monster ? false
            : enemyCanDevelop || effectiveCanDevelop || text !== '' || resourceFrame !== null || useArtifactSpine;
        this.iconLabel.enabled = text !== '';
        this.iconLabel.string = text;
        this.alignTowerPrice(showTowerCost);
        this.iconLabel.color = towerItem
            ? (!towerLocked && !towerAffordable ? ZCHexView.INSUFFICIENT_GOLD_COLOR : ZC_CLIENT_COLORS.white)
            : this.contentTextColor(state, effectiveCanDevelop, affordable);
        // 只在「可开发格」的买得起边上弹：塔价另有一套 `towerAffordable`，语义不同不掺在一起。
        this.watchPricePulse(!towerItem && effectiveCanDevelop, affordable, now);
    }

    /**
     * 价格数字弹跳的触发（`false → true` 那一拍才算）。
     *
     * 必须是上升沿：金币一路涨上去的中间帧不该反复弹；开局首帧 `priceAffordable === null`
     * 只记基线（否则一进对局所有买得起的格子一起跳）。动效本体在 `advancePricePulse`。
     */
    private watchPricePulse(priced: boolean, affordable: boolean, now: number): void {
        const wasAffordable = this.priceAffordable;
        this.priceAffordable = affordable;
        if (!priced || !affordable || wasAffordable !== false) return;
        this.pricePulseStartedAt = now;
        this.applyPricePulse(0);
    }

    /** 价格数字弹跳是否还在播（渲染世界据此把它挂进逐帧集合，与血条白条同一套机制）。*/
    isPricePulsing(): boolean {
        return this.pricePulseStartedAt !== null;
    }

    /**
     * 每帧推进价格数字弹跳；播完（或本来没在播）复位成 1 并返回 false。
     * 挂 `renderDynamic`：0.26s 的弹跳走 0.15s 静态刷新只剩两帧，会变成「跳一下就没」。
     */
    advancePricePulse(now: number): boolean {
        const startedAt = this.pricePulseStartedAt;
        if (startedAt === null) return false;
        const progress = (now - startedAt) / ZC_HEX_PRICE_PULSE_SECONDS;
        if (!(progress < 1)) {
            this.pricePulseStartedAt = null;
            this.applyPricePulse(1);
            return false;
        }
        this.applyPricePulse(progress);
        return true;
    }

    /**
     * 价格数字缩放的唯一写入口（`IconLabel` 节点；静止值 `PRICE_LABEL_SCALE = 0.95`，与 prefab 的 `_lscale` 同值）。
     * 只动这一颗节点：整格缩放归激活 / 生成两条通道，混进去会互相覆盖。
     */
    private applyPricePulse(progress: number): void {
        const node = this.iconLabel && this.iconLabel.node;
        if (!node || !node.isValid) return;
        const scale = PRICE_LABEL_SCALE * zcPricePulseScale(progress);
        // 浮点比较留 1e-4：`setScale` 每次都会标脏，弹跳期每帧写一遍没必要。
        if (Math.abs(node.scale.x - scale) < 1e-4 && Math.abs(node.scale.y - scale) < 1e-4) return;
        node.setScale(scale, scale, 1);
    }

    private alignTowerPrice(show: boolean): void {
        if (!show && !this.priceRowPositions) return;
        const label = this.iconLabel;
        const coin = this.priceIcon.node;
        if (!show) {
            coin.setPosition(this.priceRowPositions.coinX, coin.position.y, coin.position.z);
            label.node.setPosition(this.priceRowPositions.labelX, label.node.position.y, label.node.position.z);
            this.priceRowPositions = null;
            return;
        }
        this.priceRowPositions ??= { coinX: coin.position.x, labelX: label.node.position.x };
        const rect = label.node.getComponent(UITransform);
        const { width, height } = rect;
        const overflow = label.overflow;
        // 定宽标签需要按自然宽度强制排版一次，才能量出实际数字宽度。
        label.overflow = Label.Overflow.NONE;
        label.updateRenderData(true);
        const textWidth = rect.width;
        label.overflow = overflow;
        rect.setContentSize(width, height);
        const coinWidth = coin.getComponent(UITransform).width * coin.scale.x;
        const centerX = -this.buildingLayer.position.x;
        coin.setPosition(centerX - (textWidth + TOWER_PRICE_GAP) / 2, coin.position.y, coin.position.z);
        label.node.setPosition(centerX + (coinWidth + TOWER_PRICE_GAP) / 2, label.node.position.y, label.node.position.z);
    }

    private contentTextColor(state: DeepReadonly<ZCHexState>, canDevelop: boolean, affordable: boolean): Color {
        if (state.neutralResourceId) {
            return state.developmentResolved
                ? ZCHexView.RESOURCE_RESOLVED_COLOR
                : ZC_CLIENT_COLORS.muted;
        }
        return canDevelop && !affordable
            ? ZCHexView.INSUFFICIENT_GOLD_COLOR
            : ZC_CLIENT_COLORS.white;
    }

    /**
     * 神器充能点 Spine 的显隐与播放：`show` 时容器激活、六边形底播 `animation`、问号播
     * `ui_indicatorNPC`（都循环）；隐藏时不残留上一局的 Spine。抬层 / 坐标补偿由调用方统一处理。
     */
    private applyArtifactSpineVisible(show: boolean): void {
        if (this.artifactSpineRoot) {
            this.artifactSpineRoot.active = show;
        }
        if (this.artifactHexSpine) {
            if (show && this.artifactHexSpine.animation !== 'animation') {
                this.artifactHexSpine.setAnimation(0, 'animation', true);
            }
        }
        if (this.artifactQuestionSpine) {
            if (show && this.artifactQuestionSpine.animation !== 'ui_indicatorNPC') {
                this.artifactQuestionSpine.setAnimation(0, 'ui_indicatorNPC', true);
            }
        }
    }

    /** 兵力资源点：按配置站 N 个中立待机兵，返回是否真的显示了骨骼。详见 §26。*/
    private rebuildResourceUnitsIfNeeded(): boolean {
        // 骨骼数量与兵种都来自配置（`rewardCardId` / `rewardUnitCount`），由渲染层注入。
        const prefab = this.resourceUnitPrefab;
        const count = this.resourceUnitCount;
        if (!prefab || count <= 0) {
            // 没注入骨骼（配置缺 rewardCardId / prefab 未就位）⇒ 返回 false 让调用方退回文字，
            // 别出现「既没图也没字」的空格。
            this.hideResourceUnits();
            return false;
        }
        this.layoutResourceUnits(prefab, count);
        return true;
    }

    /** 收掉格内骨骼（已领取 / 不是兵力资源点时）。返回 false 便于在三元表达式里直接用。*/
    private hideResourceUnits(): false {
        this.resourceUnitsVisible = false;
        this.restoreMonsterHeader();
        for (const node of this.resourceUnitNodes) {
            if (node.isValid) node.active = false;
        }
        return false;
    }

    /** 换兵种时把旧节点全部销毁重建（骨架不同，靠改 scale 换不过来）。*/
    private rebuildResourceUnits(): void {
        this.resourceUnitsVisible = false;
        this.restoreMonsterHeader();
        this.monsterHeadY = undefined;
        this.resourceUnitBaseY = ZCHexView.RESOURCE_UNIT_POS_Y;
        for (const node of this.resourceUnitNodes) {
            if (node.isValid) node.destroy();
        }
        this.resourceUnitNodes.length = 0;
        this.resourceUnitSkeletons.length = 0;
        this.monsterCenterX = 0;
        this.monsterAttackStartedAt = undefined;
        this.resourceUnitCache = '';
    }

    /** 站好 N 个兵：数量不足就补、超出就隐藏（节点池只增不减）。*/
    private layoutResourceUnits(prefab: Prefab, count: number): void {
        const key = `${this.resourceUnitPrefabName}@${count}`;
        if (this.resourceUnitCache === key) {
            this.showResourceUnits(count);
            return;
        }
        this.rebuildResourceUnits();
        this.resourceUnitCache = key;
        this.resourceUnitsVisible = true;
        // 野怪会跨格巡逻，模型挂在共享轮廓之上的资源层。
        const parent = this.monsterDefinition && this.resourceIconLayer ? this.resourceIconLayer : this.node;
        for (let i = 0; i < count; i += 1) {
            const visual = instantiate(prefab);
            visual.name = `ResourceUnit_${i}`;
            visual.layer = this.node.layer;
            visual.active = parent === this.node || this.node.active;
            parent.addChild(visual);
            const spineNode = visual.getChildByName(ZCHexView.RESOURCE_UNIT_SPINE_NODE_NAME);
            if (!spineNode) {
                throw new Error(`ZCHexView 资源点单位 prefab「${prefab.name}」缺少固定子节点 ${ZCHexView.RESOURCE_UNIT_SPINE_NODE_NAME}`);
            }
            const skeleton = spineNode.getComponent(sp.Skeleton);
            if (!skeleton) {
                throw new Error(`ZCHexView 资源点单位 prefab「${prefab.name}」的 ${ZCHexView.RESOURCE_UNIT_SPINE_NODE_NAME} 节点缺少 sp.Skeleton`);
            }
            if (!skeleton.skeletonData) {
                throw new Error(`ZCHexView 资源点单位 prefab「${prefab.name}」的 ${ZCHexView.RESOURCE_UNIT_SPINE_NODE_NAME} 节点未绑定 SkeletonData`);
            }
            const canvasHeight = ZCHexView.spineResourceCanvasHeight(skeleton);
            if (!(canvasHeight > 0)) {
                throw new Error(`ZCHexView 资源点单位 prefab「${prefab.name}」的骨架 canvas 高度为 ${canvasHeight}`);
            }
            if (this.monsterDefinition) {
                const scale = visual.scale;
                const factor = ZC_SPINE_CANVAS_TARGET_HEIGHT / canvasHeight * this.monsterDefinition.prefabSize;
                this.monsterBaseScaleX = scale.x * factor;
                visual.setScale(this.monsterBaseScaleX, scale.y * factor, scale.z * factor);
                const bounds = skeleton.skeletonData.getRuntimeData(true);
                const spineScaleY = spineNode.scale.y * visual.scale.y;
                // 两套骨架的原点不同，把模型下沿对齐到格心下方 5 个设计单位。
                this.resourceUnitBaseY = ZCHexView.MONSTER_GROUND_Y - spineNode.position.y * visual.scale.y - bounds.y * spineScaleY;
                this.monsterHeadY = ZCHexView.MONSTER_GROUND_Y + bounds.height * spineScaleY;
                // 举锤或展翼时，模型仍画在血条和可点击的集火按钮下方。
                if (this.healthBar.node.parent === visual.parent) {
                    visual.setSiblingIndex(Math.min(this.healthBar.node.getSiblingIndex(), this.monsterFocusButton.node.getSiblingIndex()));
                }
                this.positionMonsterHeader();
                const canvas = spineNode.getComponent(UITransform);
                this.monsterCenterX = -(spineNode.position.x + (0.5 - canvas.anchorX) * canvas.width * spineNode.scale.x) * this.monsterBaseScaleX;
            } else {
                // 与战场卡牌默认体型同源：先按 canvas 归一，再乘 `prefabSize`，顺序不能反；
                // prefab 自带根缩放也要乘进来（战场走 `visualAssetScale`）。
                // 🔴 别再单独立「目标高度」——必然与战场口径漂移（同一个兵站资源点上小一圈）。
                const scale = visual.scale;
                const factor = ZC_SPINE_CANVAS_TARGET_HEIGHT / canvasHeight * this.resourceUnitPrefabSize;
                visual.setScale(scale.x * factor, scale.y * factor, scale.z * factor);
            }
            this.positionResourceUnit(visual, i, count);
            this.playResourceUnitIdle(skeleton, prefab.name);
            this.resourceUnitNodes.push(visual);
            this.resourceUnitSkeletons.push(skeleton);
        }
    }

    private showResourceUnits(count: number): void {
        this.resourceUnitsVisible = true;
        this.positionMonsterHeader();
        this.resourceUnitNodes.forEach((node, index) => {
            if (!node.isValid) return;
            if (node.parent !== this.node) this.positionResourceUnit(node, index, count);
            node.active = index < count && (node.parent === this.node || this.node.active);
        });
    }

    /** 播待机动作：资源点单位同样是 Spine，35 套资源点 prefab 均已核实提供 idle。 */
    private playResourceUnitIdle(skeleton: sp.Skeleton, prefabName: string): void {
        const names = skeleton.skeletonData.getRuntimeData(true).animations.map((clip) => clip.name);
        if (!names.includes(ZCHexView.RESOURCE_UNIT_IDLE_ANIMATION)) {
            throw new Error(`ZCHexView 资源点单位 prefab「${prefabName}」的 SkeletonData 缺少动画`
                + ` ${ZCHexView.RESOURCE_UNIT_IDLE_ANIMATION}（实际 ${names.join('/') || '空'}）`);
        }
        skeleton.setAnimation(0, ZCHexView.RESOURCE_UNIT_IDLE_ANIMATION, true);
    }

    /** 已建建筑的图：废墟走 `image/buildings/fx`（保持原色）；其余优先卡牌专属外观，再回退类型通用图。*/
    private resolveBuildingFrame(
        state: DeepReadonly<ZCHexState>,
        ruins: boolean,
        hasBuilding: boolean,
    ): SpriteFrame | null {
        if (ruins) return this.ruinsFrame;
        if (!hasBuilding) return null;
        if (this.buildingFrameResolver) {
            const resolved = this.buildingFrameResolver(state.cardId, state.building, state.owner, state.towerId);
            if (resolved) return resolved;
        }
        return this.frameForBuildingType(state.building);
    }

    /** 建筑染色：废墟保持原色；敌方针红、多人席位按阵营色；我方纯白。*/
    private buildingTint(state: DeepReadonly<ZCHexState>, ruins: boolean): Color {
        if (ruins) return Color.WHITE;
        if (state.owner === ZCOwner.Enemy) return ZCHexView.ENEMY_BUILDING_COLOR;
        if (state.owner === ZCOwner.Enemy2 || state.owner === ZCOwner.Enemy3) return zcFactionColor(state.owner);
        return Color.WHITE;
    }

    /** 布局由 prefab 管理。 `color.a === 0` 时连 Sprite 一起停用（"不画"与"画一张全透明"在 DC 上是两回事）。 */
    private setSprite(sprite: Sprite, frame: SpriteFrame | null, color: Color = Color.WHITE): void {
        sprite.spriteFrame = frame;
        sprite.enabled = frame !== null && color.a > 0;
        sprite.color = color;
    }

    /** 建筑类型的通用外观兜底（只在注入的解析器给不出图时才走）。 这里没有 `hq` 分支：主城统一由 `buildingFrameResolver` 提供，选点与正式对局同源。 */
    private frameForBuildingType(type: ZCBuildingType): SpriteFrame | null {
        switch (type) {
            case ZCBuildingType.Mine: return this.mineFrame;
            default: return null;
        }
    }

    private frameForTileType(type: ZCPvpTileType): SpriteFrame | null {
        switch (type) {
            case ZCPvpTileType.Mine: return this.mineIconFrame;
            case ZCPvpTileType.BarracksCommon:
            case ZCPvpTileType.BarracksMedium:
            case ZCPvpTileType.BarracksAdvanced: return this.barracksIconFrame;
            case ZCPvpTileType.AllRandom: return this.mysteryFrame;
            default: return null;
        }
    }

    /**
     * 中立资源点 → 图标。未登记的 id 返回 null，调用方退回 `NEUTRAL_RESOURCE_LABELS` 文字兜底。
     * @param inactive 这一格还没激活，只对**强化门**生效：未激活画 `<彩色名>_gray`，灰图缺失退回彩色版。
     */
    private frameForResource(id: string, effect?: ZCGateEffect, inactive = false): SpriteFrame | null {
        if (this.neutralResourceFrames) {
            if (id === 'gate' && effect) {
                // 灰图缺失时退回彩色版 —— 宁可少一个状态，也不能把格子画成空白。
                const gray = inactive ? this.neutralResourceFrames.get(zcGateIconKeyOf(effect, true)) : undefined;
                const gate = gray ?? this.neutralResourceFrames.get(zcGateIconKeyOf(effect, false));
                if (gate) return gate;
            }
            const frame = this.neutralResourceFrames.get(id);
            if (frame) return frame;
        }
        switch (id) {
            case 'gold': return this.goldResourceFrame;
            case 'mine': return this.mineResourceFrame;
            case 'chest': return this.chestResourceFrame;
            // 神器充能：显示玩家本局携带的那件神器的图（渲染层注入），不是中文字。
            case 'artifact_charge': return this.artifactChargeFrame;
            // 兵营资源点：暂时复用兵营开发图标（`icon_by`）。表里写的是「沿用卡牌模型」，
            // 但资源点未领取时还没有建筑实例，先用地块图标顶上；出专属图后在这里换。
            case 'barracks': return this.barracksIconFrame;
            default: return null;
        }
    }

    private renderCooldown(progress: number | null): void {
        const bar = this.cooldownBar;
        if (bar.node.scale.x !== 1 || bar.node.scale.y !== 1) bar.node.setScale(1, 1, 1);
        bar.node.active = progress !== null;
        bar.progress = progress !== null && Number.isFinite(progress) ? clamp01(progress) : 0;
    }
}
