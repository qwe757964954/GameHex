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
import { ZCGameUiEvent } from '../application/ZCGameHudEvents';
import { ZC_MONSTER_HEALTH_BAR_GAP, ZC_SPINE_CANVAS_TARGET_HEIGHT } from './ZCUnitView';

import type { ZCCaptainRespawn } from '../model/ZCGameRenderFrame';
import type {
    ZCBuildingCooldownState,
    ZCFaction,
    ZCHexActivation,
    ZCHexState,
} from '../model/ZCGameModel';
import {
    ZC_CLIENT_COLORS, ZC_GATE_COOLDOWN_TINT, ZC_HEX_CLICK_FX_COLORS, ZC_HEX_PULSE_TINTS, ZC_HEX_UI_COLORS,
    ZC_MONSTER_FOCUS_COLORS, ZC_MONSTER_TINT_STATES,
    ZC_TERRITORY_DEEP_FILL_COLORS, ZC_TERRITORY_FILL_COLORS, ZC_TERRITORY_RUINS_FILL_COLORS,
    zcFactionColor, zcMutableColor,
} from './ZCTheme';
import { zcIsPlayerClickActivation } from './ZCHexClickFx';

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
    zcMowerIdlePlayElapsed,
    zcMowerRumbleStretch,
    zcMowerSmokeAngle,
    zcMowerSmokeFrameIndex,
    ZC_HINT_GLOW_RING_ALPHAS,
    ZC_LAND_TOP_CENTER_LIFT,
    ZC_NEUTRAL_HINT_MIN_ALPHA,
    ZC_NEUTRAL_HINT_PULSE_MAX_MIX,
    ZC_NEUTRAL_HINT_PULSE_WIDTH,
} from './ZCGameViewUtil';

const { ccclass, property } = _decorator;

const MONSTER_FOCUS_STYLE = {

    locked: { text: '', color: ZC_MONSTER_FOCUS_COLORS.locked },
    focus: { text: '集火野怪', color: ZC_MONSTER_FOCUS_COLORS.focus },
    cancel: { text: '取消集火', color: ZC_MONSTER_FOCUS_COLORS.cancel },
} as const;
type ZCMonsterFocusStyleKey = keyof typeof MONSTER_FOCUS_STYLE;

export { ZC_MONSTER_FOCUS_GAP_ABOVE_BAR };

const MONSTER_FOCUS_SPINE_ANIMATION = 'action';

const MONSTER_FOCUS_LOCKED_TAIL_SECONDS = 1 / 30;

const MONSTER_FOCUS_DIM_TINT = ZC_MONSTER_FOCUS_COLORS.dimTint;

interface IZCMonsterFocusTimeline {
    readonly frames?: ArrayLike<number>;
    readonly attachmentNames?: readonly unknown[];
}
interface IZCMonsterFocusAnimation {
    readonly duration: number;
    readonly timelines?: readonly IZCMonsterFocusTimeline[];
}

function monsterFocusLockedTime(animation: IZCMonsterFocusAnimation): number {
    const frames = monsterFocusInkFrames(animation);
    if (frames.length >= 2) {
        const from = frames[frames.length - 2];
        const to = frames[frames.length - 1];
        return from + (to - from) * 0.5;
    }
    return Math.max(0, animation.duration - MONSTER_FOCUS_LOCKED_TAIL_SECONDS);
}

function monsterFocusInkFrames(animation: IZCMonsterFocusAnimation): ArrayLike<number> {
    const timelines = animation.timelines;
    if (!timelines) return [];
    let best: ArrayLike<number> = [];
    for (let i = 0; i < timelines.length; i += 1) {
        const timeline = timelines[i];
        const frames = timeline.frames;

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

const NEUTRAL_RESOURCE_LABELS: Readonly<Record<string, string>> = {
    chest: '宝箱', gold: '金币', mine: '金矿', unit_cap: '兵力', artifact_charge: '神器',
    barracks: '兵营', buff: 'Buff', gate: '强化门', extension: '衍生地块',
    portal: '传送门', horn: '号角', monster: '野怪', tower: '防御塔位',
};

const RESOURCE_ICON_TARGET_SIZE = 128;
const NEUTRAL_FEATURE_ICON_SCALE = 0.85;

const NEUTRAL_RESOURCE_ICON_RATIO: Readonly<Record<string, number>> = {
    portal: 0.85,
};

export function zcNeutralResourceIconScale(
    visual: string | null | undefined,
    frame: SpriteFrame | null | undefined,
    hasFeature: boolean,
): number {
    const featureScale = hasFeature ? NEUTRAL_FEATURE_ICON_SCALE : 1;
    const ratio = (visual && NEUTRAL_RESOURCE_ICON_RATIO[visual]) || 1;
    return resourceIconScale(frame) * featureScale * ratio;
}

export const NEUTRAL_RESOURCE_LIFT = HEX_GRID_FACE_HEIGHT * 0.08;

export const RESOURCE_UNIT_DROP_Y = 30;
const GATE_COOLDOWN_TINT = ZC_GATE_COOLDOWN_TINT;

const MONSTER_TINT_COLORS: Readonly<Record<ZCMonsterTintState, Color>> = Object.freeze({
    sleep: ZC_MONSTER_TINT_STATES.sleep,
    awake: ZC_MONSTER_TINT_STATES.awake,
    captured: Color.WHITE,
});

const UNKNOWN_RESOURCE_ICON_RATIO = 0.7;

const BUILDING_ICON_SCALE = 0.612;

const BUILDING_ICON_TYPE_SCALE: Readonly<Partial<Record<ZCBuildingType, number>>> = {
    mine: 1.32,
    hq: 1.332,
    barracks: 0.9,
};

export const ZC_BUILDING_BASE_WIDTH: Readonly<Partial<Record<ZCBuildingType, number>>> = Object.freeze({
    hq: 103,
});

export function zcBuildingWidthRatio(
    building: ZCBuildingType | null | undefined,
    frameWidth: number | null | undefined,
): number {
    if (!building || !frameWidth || frameWidth <= 0) return 1;
    const base = ZC_BUILDING_BASE_WIDTH[building];
    if (!base || base <= 0) return 1;
    return base / frameWidth;
}

export const RESPAWN_BADGE_SIZE = 44;

export const RESPAWN_BADGE_GAP = 2;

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

export const ZC_HEX_PRICE_PULSE_SECONDS = 0.26;

export const ZC_HEX_PRICE_PULSE_PEAK = 1.2;

export function zcPricePulseScale(progress: number): number {
    if (!Number.isFinite(progress) || progress <= 0 || progress >= 1) return 1;
    return 1 + (ZC_HEX_PRICE_PULSE_PEAK - 1) * Math.sin(Math.PI * progress);
}

function buildingFrameWidthOf(sprite: Sprite | null | undefined): number {
    if (!sprite) return 0;
    const frame = sprite.spriteFrame as { rect?: { width?: number } } | null | undefined;
    if (!frame) return 0;
    const width = frame.rect ? frame.rect.width : 0;
    return typeof width === 'number' && width > 0 ? width : 0;
}

const TILE_ICON_SCALE = 0.72;

const PRICE_LABEL_SCALE = 0.95;
const TOWER_PRICE_GAP = 3;

const HEX_ACT_HIDDEN: Readonly<IZCHexFlipFx> = {
    hidden: true, tileLift: 0, tileFlip: 1, tileScale: 1, buildingPopScale: 0, glowRadius: 0, glowAlpha: 0,
};

const HEX_ACT_SECONDS_EPSILON = 1e-9;

const HEX_ACT_GLOW_RADIUS_MIN = 20;
const HEX_ACT_GLOW_RADIUS_MAX = 56;

const PULSE_TINT_BY_RARITY = ZC_HEX_PULSE_TINTS;

const PULSE_TINT_DEFAULT = PULSE_TINT_BY_RARITY[0];
const NEUTRAL_HINT_STROKE_COLOR = zcMutableColor(255, 255, 255, 255);

const HEX_PULSE_ART_BODY_WIDTH = 164;
const HEX_PULSE_ART_BODY_HEIGHT = 142;

const HEX_PULSE_SCALE_X = HEX_GRID_FACE_WIDTH / HEX_PULSE_ART_BODY_WIDTH;
const HEX_PULSE_SCALE_Y = HEX_GRID_FACE_HEIGHT / HEX_PULSE_ART_BODY_HEIGHT;

const HEX_PULSE_CANVAS_SIZE = 320;

export function pulseTintForRarity(rarity: number): Color {
    if (!Number.isFinite(rarity)) return PULSE_TINT_DEFAULT;
    const index = Math.round(rarity);
    if (index <= 0 || index >= PULSE_TINT_BY_RARITY.length) return PULSE_TINT_DEFAULT;
    return PULSE_TINT_BY_RARITY[index];
}

const HEX_PULSE_SHRINK_START_SECONDS = HEX_PULSE_FRAME_SECONDS * Math.floor(HEX_PULSE_FRAME_COUNT / 2);

function hexPulseShrinkFx(seconds: number): IZCHexFlipFx {
    const pulse = hexPulseFx(seconds);
    const elapsed = seconds - HEX_PULSE_SHRINK_START_SECONDS;

    if (elapsed <= 0) return { ...pulse, tileScale: 1 };
    const span = ZC_HEX_SHRINK_SECONDS - HEX_PULSE_SHRINK_START_SECONDS;
    const shrink = hexShrinkFx(span > 0 ? clamp01(elapsed / span) : 1, easing.cubicIn);
    return { ...pulse, tileScale: shrink.tileScale };
}

export function hexActivationFx(progress: number, hasCardReveal = true): IZCHexFlipFx {

    if (progress < 0) return { ...HEX_FLIP_IDLE_FX };

    const seconds = clamp01(progress) * ZC_HEX_ACTIVATION_SECONDS;

    if (seconds < ZC_CARD_START_SECONDS) return hexPulseShrinkFx(seconds);
    if (!hasCardReveal) {

        return { ...HEX_FLIP_IDLE_FX };
    }

    const afterClick = seconds - ZC_CARD_START_SECONDS;
    const fadeStart = ZC_CARD_REVEAL_SECONDS * ZC_CARD_FADE_START_PROGRESS;
    if (afterClick < fadeStart) return HEX_ACT_HIDDEN;

    const buildSeconds = afterClick - fadeStart;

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

export function resourceIconScale(frame: SpriteFrame | null | undefined): number {
    if (!frame || !frame.originalSize) return 1;
    const size = frame.originalSize;
    const longest = Math.max(size.width, size.height);

    if (!Number.isFinite(longest) || longest <= 0) return 1;
    return Math.min(1, RESOURCE_ICON_TARGET_SIZE / longest);
}

const ZC_NEUTRAL_INACTIVE_TILE_ART = 'lock_gride';

export function zcNeutralResourceInactiveOf(
    neutralResourceId: number | null | undefined,
    claimed: boolean | null | undefined,
): boolean {
    if (!neutralResourceId) return false;
    return claimed !== true;
}

export function zcGateIconKeyOf(effect: ZCGateEffect, inactive: boolean): string {
    return inactive ? `gate_${effect}_gray` : `gate_${effect}`;
}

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

    towerUnlockOwner?: ZCFaction | null;

    playerGold: number;
    cooldown: Readonly<ZCBuildingCooldownState> | null;

    now: number;

    hideNeutralResourceLabel?: boolean;

    boundaryMask?: number;

    activation?: Readonly<ZCHexActivation> | null;

    developPulseStartedAt?: number | null;

    captainRespawn?: Readonly<ZCCaptainRespawn> | null;
}

interface IZCSpawnHexPresentation {
    sectionOwner: ZCFaction;
    selectedBy: ZCOwner | null;
    confirmed: boolean;
    blocked: boolean;
    resourcePoint: boolean;

    resourceItemId?: number | null;
    boundaryMask?: number;

    homeHighlight?: boolean;
}

@ccclass('ZCHexView')
export class ZCHexView extends Component {

    private static readonly SPAWN_BASE_NEIGHBOR_FILL = ZC_HEX_UI_COLORS.spawnBaseNeighborFill;

    private static readonly HINT_OUTLINE_LINE_WIDTH = 9;

    private static readonly HINT_OUTLINE_COLOR = ZC_CLIENT_COLORS.hint;

    private static readonly HINT_OUTLINE_INSET_SCALE = 0.94;

    private static readonly HINT_OUTLINE_GLOW_WIDTH = 2;

    private static readonly INSUFFICIENT_GOLD_COLOR = ZC_HEX_UI_COLORS.insufficientGold;

    private static readonly ENEMY_BUILDING_COLOR = ZC_HEX_UI_COLORS.enemyBuilding;

    private static readonly RESOURCE_RESOLVED_COLOR = ZC_HEX_UI_COLORS.resourceResolved;

    private static readonly BLOCKED_FILL_COLOR = ZC_HEX_UI_COLORS.blockedFill;

    private static readonly UNCONFIRMED_HQ_COLOR = ZC_HEX_UI_COLORS.unconfirmedHq;

    private static readonly ENEMY_DEVELOP_ICON_POS = { x: 0, y: -2.342, z: 0 } as const;

    private static readonly DEFAULT_TILE_ICON_POS = { x: -4.801, y: 7, z: 0 } as const;

    private static readonly RESOURCE_ICON_POS = { x: 0, y: -2.342 + NEUTRAL_RESOURCE_LIFT, z: 0 } as const;

    private static readonly RESOURCE_UNIT_SPINE_NODE_NAME = 'spine';

    private static readonly RESOURCE_UNIT_IDLE_ANIMATION = 'idle';

    private static readonly RESOURCE_UNIT_SPACING = 16;

    private static readonly RESOURCE_UNIT_POS_Y = 12 + NEUTRAL_RESOURCE_LIFT - RESOURCE_UNIT_DROP_Y;

    private static readonly MONSTER_GROUND_Y = -5 - RESOURCE_UNIT_DROP_Y;

    private static spineResourceCanvasHeight(skeleton: sp.Skeleton): number {
        return skeleton.skeletonData.getRuntimeData(true).height;
    }

    @property({ type: Sprite, group: '节点引用' })
    tileSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'GroundGlow：三个阵营色投影侧面；图片仅供原位柔光取样' })
    groundGlow: Sprite = null!;

    @property({ type: SpriteFrame, group: '地块底图', tooltip: '统一六边格蒙版：hex_flat（130×119 画布 / 面 123×90，扁平纯白）' })
    tileFrame: SpriteFrame | null = null;

    @property({ type: Node, group: '节点引用', tooltip: 'BuildingLayer：开发图标和价格' })
    buildingLayer: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: '根节点下的 BuildingIcon：已建建筑' })
    buildingSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用' })
    iconSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用' })
    priceIcon: Sprite = null!;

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

    @property({ type: SpriteFrame, group: '资源点图标', tooltip: '中立资源点·金币：map-resource/gold' })
    goldResourceFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '资源点图标', tooltip: '中立资源点·金矿：map-resource/mine' })
    mineResourceFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '资源点图标', tooltip: '中立资源点·宝箱：map-resource/chest' })
    chestResourceFrame: SpriteFrame | null = null;

    @property({ type: sp.Skeleton, group: '资源点图标', tooltip: '神器点 Spine：六边形格子底（skel/neutral_hex）' })
    artifactHexSpine: sp.Skeleton | null = null;

    @property({ type: sp.Skeleton, group: '资源点图标', tooltip: '神器点 Spine：问号指示器（skel/neutral_question）' })
    artifactQuestionSpine: sp.Skeleton | null = null;

    @property({ type: Node, group: '资源点图标', tooltip: '神器点 Spine 容器（BuildingLayer/ArtifactSpineRoot）' })
    artifactSpineRoot: Node | null = null;

    @property({ type: Label, group: '节点引用' })
    iconLabel: Label = null!;

    @property({ type: ProgressBar, group: '状态条', tooltip: 'HealthBar：建筑生命值' })
    healthBar: ProgressBar = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：我方（蓝）' })
    barFillPlayer: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方（红）' })
    barFillEnemy: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 2（黄）' })
    barFillEnemy2: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 3（紫）' })
    barFillEnemy3: SpriteFrame = null!;

    @property({ type: ProgressBar, group: '状态条', tooltip: 'Cooldown：内置建筑建造/工作周期圆环' })
    cooldownBar: ProgressBar = null!;

    @property({ type: Node, group: '主角复活', tooltip: 'RespawnBadge：主角复活徽标（基地上方，仅我方）' })
    respawnBadge: Node = null!;

    @property({ type: Sprite, group: '主角复活', tooltip: 'RespawnBadge/Ring：复活进度环（FILLED RADIAL）' })
    respawnRing: Sprite = null!;

    @property({ type: Label, group: '主角复活' })
    respawnSecondsLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '翻开前的防御塔地块图标' })
    towerSiteFrame: SpriteFrame = null!;

    @property({ type: Sprite, group: '主角复活', tooltip: 'RespawnBadge/Head：主角头像' })
    respawnHead: Sprite = null!;

    @property({ type: SpriteFrame, group: '主角复活', tooltip: '主角头像帧：默认皮肤（image/gameui/tx_01）' })
    respawnHeadFrame: SpriteFrame = null!;
    private customRespawnHeadFrame: SpriteFrame | null = null;

    private clickHandler: (() => void) | null = null;

    private buildingFrameResolver: IZCBuildingFrameResolver | null = null;

    private artifactChargeFrame: SpriteFrame | null = null;

    private unknownResourceFrame: SpriteFrame | null = null;
    private neutralResourceFrames: ReadonlyMap<string, SpriteFrame> | null = null;

    private monsterFocusSpineVisual: ZCMonsterFocusSpineVisual | null = null;

    private monsterNeutralLastFrame: boolean | null = null;

    private monsterCapturedFxPending = false;
    private gateCooldownSeconds = 0;
    private portalUses = 0;
    private mowerSpeed = 0;
    private mowerVisible = true;

    private mowerIdleFrame: SpriteFrame | null = null;
    private mowerIdleBaseScale = 0;

    private mowerSmokeFrames: readonly SpriteFrame[] | null = null;

    private mowerSmokeNode: Node | null = null;
    private mowerSmokeSprite: Sprite | null = null;
    private portalAnimating = false;
    private readonly mowerOffset = new Vec3();
    private readonly towerSiteIconPosition = new Vec3();
    private priceRowPositions: { coinX: number; labelX: number } | null = null;

    private resourceUnitKey = '';
    private resourceUnitCount = 0;

    private resourceUnitPrefabSize = 1;

    private resourceUnitPrefab: Prefab | null = null;

    private resourceUnitPrefabName = '';

    private readonly resourceUnitNodes: Node[] = [];
    private resourceUnitsVisible = false;
    private monsterDefinition: Pick<ZCUnitDefinition, 'prefabSize' | 'attackDuration'> | null = null;
    private monsterAttackStartedAt?: number;
    private monsterCenterX = 0;
    private monsterOffsetX = 0;
    private monsterOffsetY = 0;
    private monsterBarBase: Vec3 | null = null;
    private monsterFocusBase: Vec3 | null = null;

    private monsterLabelBase: Vec3 | null = null;

    private monsterSpineBase: Vec3 | null = null;

    private monsterSpineBaseScale: Vec3 | null = null;

    private monsterSpineArtLift: number | null | undefined = undefined;
    private resourceUnitBaseY = ZCHexView.RESOURCE_UNIT_POS_Y;
    private monsterHeadY?: number;
    private monsterBaseScaleX = 1;
    private readonly resourceUnitSkeletons: sp.Skeleton[] = [];

    private resourceUnitCache = '';
    private contentKey = '';

    private observedHp: number | null = null;
    private observedWallHp: number | null = null;

    private lastDamagedAt: number | null = null;

    private sweepOwner: ZCOwner | null = null;

    private sweepMix = 0;

    private sweepShimmer = 0;

    private sweepKey = '';

    private claimWave: { from: ZCFaction; to: ZCFaction; progress: number } | null = null;

    private pulseFrames: readonly SpriteFrame[] = [];

    private groundGlowBaseSize: { width: number; height: number } | null = null;

    private readonly pulseTintColor = zcMutableColor(255, 255, 255, 255);
    private readonly territoryTintScratch = zcMutableColor(255, 255, 255, 255);

    private pulseTint: Color = PULSE_TINT_DEFAULT;

    private lastActivationFx: IZCHexFlipFx | null = null;

    private buildingShakeStartedAt: number | null = null;

    private buildingShakeScaleX = 1;
    private buildingShakeScaleY = 1;

    private buildingShakeStretch = BUILDING_SHAKE_STRETCH;

    private buildingTypeScale = 1;

    private buildingType: ZCBuildingType | null = null;

    private developableSpawnStartedAt: number | null = null;

    private developableSpawnOpacity: UIOpacity | null = null;

    private lastCanDevelop = false;

    private pricePulseStartedAt: number | null = null;

    private priceAffordable: boolean | null = null;

    private developableBootstrapped = false;

    private basePosition: Vec3 | null = null;

    private activationLayer: Node | null = null;

    private homeParent: Node | null = null;

    private homeSiblingIndex = 0;

    private resourceIconLayer: Node | null = null;

    private characterLayer: Node | null = null;

    private monsterBarHome: Node | null = null;
    private monsterFocusHome: Node | null = null;

    private readonly monsterTrailing: Node[] = [];

    private resourceIconRaised = false;

    private groundGlowFrames: readonly SpriteFrame[] = [];
    private readonly groundGlowTintColor = zcMutableColor(255, 255, 255, HEX_FLIP_GROUND_GLOW_ALPHA);

    private terrainTintColor: Color | null = null;

    private readonly damageTrail = new ZCHealthBarDamageTrail();

    private lastBarRatio = 0;

    private barTrailAnimating = false;

    @property(Button)
    monsterFocusButton: Button = null!;
    @property(Label)
    monsterFocusLabel: Label = null!;

    @property({ type: sp.Skeleton, tooltip: '野怪集火按钮底特效：可点循环、未解锁定格倒数第2帧' })
    monsterFocusSpine: sp.Skeleton = null!;
    @property(Sprite)
    monsterGround: Sprite = null!;
    private focusHexId = -1;

    onLoad(): void {

        this.buildingSprite.sizeMode = Sprite.SizeMode.TRIMMED;
        this.monsterFocusButton.node.on(Button.EventType.CLICK, this.onMonsterFocus, this);
    }

    private onMonsterFocus(): void {
        EventMgr.instance.emit(ZCGameUiEvent.MonsterFocus, this.focusHexId);
    }

    setMonsterGround(frame: SpriteFrame | null): void {
        this.monsterGround.spriteFrame = frame;
        this.monsterGround.node.active = frame !== null;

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

    consumeMonsterCapturedFx(): boolean {
        if (!this.monsterCapturedFxPending) return false;
        this.monsterCapturedFxPending = false;
        return true;
    }

    get monsterFxHost(): Node | null {
        return this.resourceUnitNodes.length ? this.resourceUnitNodes[0] : null;
    }

    renderMonsterFocus(state: DeepReadonly<ZCHexState>, now: number): void {
        const feature = state.neutralFeature;

        this.syncMonsterTrailingNodes();
        const visible = feature !== undefined && typeof feature.awake === 'boolean' && !feature.claimed;
        this.monsterFocusButton.node.active = visible;
        if (!visible || !feature) return;
        const unlocked = feature.unlockedOwners ? feature.unlockedOwners.includes(ZCOwner.Player) : false;
        const focused = feature.focusOwners ? feature.focusOwners.includes(ZCOwner.Player) : false;
        const focusReadyAt = feature.focusReadyAt ? (feature.focusReadyAt.player ?? 0) : 0;
        const remaining = Math.max(0, focusReadyAt - now);

        this.monsterFocusButton.interactable = true;
        const styleKey: ZCMonsterFocusStyleKey = !unlocked ? 'locked' : focused ? 'cancel' : 'focus';
        const style = MONSTER_FOCUS_STYLE[styleKey];

        this.monsterFocusLabel.node.active = unlocked;
        this.monsterFocusLabel.string = unlocked
            ? (remaining > 0 ? `${style.text} ${remaining.toFixed(1)}s` : style.text)
            : '';
        this.monsterFocusLabel.color = style.color;

        const tintState = zcMonsterTintStateOf({
            monster: neutralResourceVisualOf(state.neutralResourceId) === ZCNeutralResourceVisual.Monster,
            owner: state.owner,
            awake: feature.awake === true,
            hp: state.hp,
        });
        this.applyMonsterFocusSpine(zcMonsterFocusSpineVisualOf({ unlocked, tintState }));
    }

    private applyMonsterFocusSpine(visual: ZCMonsterFocusSpineVisual): void {
        if (this.monsterFocusSpineVisual === visual) return;
        const spine = this.monsterFocusSpine;
        const animation = spine.findAnimation(MONSTER_FOCUS_SPINE_ANIMATION);

        if (!animation) return;
        if (visual !== ZCMonsterFocusSpineVisual.Locked) {
            spine.timeScale = 1;

            spine.color = Color.WHITE;
            spine.setAnimation(0, MONSTER_FOCUS_SPINE_ANIMATION, true);
            this.monsterFocusSpineVisual = visual;
            return;
        }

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

        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.observedHp = null;
        this.observedWallHp = null;
        this.lastDamagedAt = null;

        this.damageTrail.reset();
        this.lastBarRatio = 0;
        this.barTrailAnimating = false;

        this.basePosition = this.node.position.clone();
        this.lastActivationFx = null;

        this.monsterFocusSpineVisual = null;

        this.monsterNeutralLastFrame = null;
        this.monsterCapturedFxPending = false;

        const groundGlowTransform = this.groundGlow.node.getComponent(UITransform);
        this.groundGlowBaseSize = {
            width: groundGlowTransform.contentSize.width,
            height: groundGlowTransform.contentSize.height,
        };

        this.buildingShakeStartedAt = null;
        this.buildingShakeScaleX = 1;
        this.buildingShakeScaleY = 1;
        this.developableSpawnStartedAt = null;
        this.lastCanDevelop = false;
        this.developableBootstrapped = false;

        this.pricePulseStartedAt = null;
        this.priceAffordable = null;
        this.applyPricePulse(1);

        this.developableSpawnOpacity = this.buildingLayer.getComponent(UIOpacity) ?? null;

        this.applyDevelopableSpawn(0);

        this.claimWave = null;

        this.sweepOwner = null;
        this.sweepMix = 0;
        this.sweepShimmer = 0;
        this.sweepKey = '';

        this.restorePulseLayer();
        this.contentKey = '';
        this.terrainTintColor = null;
        this.groundGlowTintColor.r = 255;
        this.groundGlowTintColor.g = 255;
        this.groundGlowTintColor.b = 255;
        this.groundGlow.color = this.groundGlowTintColor;

        this.homeParent = null;

        this.resourceIconRaised = false;
        this.mowerVisible = true;

        this.hideMowerSmoke();
        this.mowerIdleFrame = null;
        this.mowerIdleBaseScale = 0;
        this.portalAnimating = false;
        this.iconSprite.node.active = true;
        if (this.iconSprite.node.parent !== this.buildingLayer) {
            this.iconSprite.node.setParent(this.buildingLayer);
        }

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

    setBuildingFrameResolver(resolver: IZCBuildingFrameResolver): void {
        this.buildingFrameResolver = resolver;
    }

    setActivationLayer(layer: Node | null): void {
        this.activationLayer = layer ?? null;
    }

    setResourceIconLayer(layer: Node | null): void {
        this.resourceIconLayer = layer ?? null;
    }

    setCharacterLayer(layer: Node | null): void {
        this.characterLayer = layer ?? null;
    }

    get monsterBodyNode(): Node | null {
        return this.resourceUnitNodes.length ? this.resourceUnitNodes[0] : null;
    }

    get monsterTrailingNodes(): readonly Node[] {
        return this.monsterTrailing;
    }

    setGroundGlowFrames(frames: readonly SpriteFrame[]): void {
        this.groundGlowFrames = frames ?? [];
    }

    private setRaised(raised: boolean): void {
        const layer = this.activationLayer;
        if (!layer) return;
        if (raised) {
            if (this.homeParent) return;
            const parent = this.node.parent;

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

        const spineRoot = this.artifactSpineRoot;
        if (spineRoot && spineRoot.parent !== target) {
            spineRoot.setParent(target);
        }
    }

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

        const spineRoot = this.artifactSpineRoot;
        if (spineRoot) {
            const rp = ZCHexView.RESOURCE_ICON_POS;
            spineRoot.setPosition(worldX + rp.x, worldY + rp.y, rp.z);
        }
    }

    setArtifactChargeFrame(frame: SpriteFrame | null): void {
        this.artifactChargeFrame = frame;
        this.contentKey = '';
    }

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

    setMowerSmokeFrames(frames: readonly SpriteFrame[] | null): void {
        this.mowerSmokeFrames = frames;
    }

    mowerProgress(startedAt: number, now: number): number {
        return Math.max(0, now - startedAt) * this.mowerSpeed;
    }

    renderMower(offsetX: number, offsetY: number, active: boolean,
        directionX = offsetX, directionY = offsetY, elapsed = 0): void {

        this.mowerIdleFrame = null;
        this.mowerIdleBaseScale = 0;
        const vertical = Math.abs(directionX) < 0.001;
        const frameKey = vertical
            ? directionY > 0 ? 'extension_up' : directionY < 0 ? 'extension_down' : 'extension'
            : directionY > 0 ? 'extension_right_up' : 'extension';
        const frame = this.neutralResourceFrames ? (this.neutralResourceFrames.get(frameKey) ?? null) : null;
        if (frame) {
            this.setSprite(this.iconSprite, frame);
            const scale = resourceIconScale(frame) * NEUTRAL_FEATURE_ICON_SCALE;
            const flip = directionX < 0 || (directionX === 0 && directionY === 0) ? -1 : 1;

            const stretch = zcMowerRumbleStretch(elapsed);
            this.iconSprite.node.setScale(scale * (1 + stretch) * flip, scale * (1 - stretch), 1);
            this.renderMowerSmoke(frame, active, elapsed, directionX, directionY, flip);
        }
        const pos = ZCHexView.RESOURCE_ICON_POS;
        this.mowerOffset.set(pos.x + offsetX, pos.y + offsetY, pos.z);
        this.applyIconPosition(this.mowerOffset);
        this.mowerVisible = active;
        this.applyResourceIconVisibility();
    }

    private applyResourceIconVisibility(): void {

        const isHidden = this.lastActivationFx ? this.lastActivationFx.hidden : false;
        this.iconSprite.node.active = this.mowerVisible && !this.portalAnimating && !isHidden;
    }

    hasIdleMower(): boolean {
        return this.mowerIdleFrame !== null;
    }

    renderMowerIdle(now: number): boolean {
        const frame = this.mowerIdleFrame;
        if (!frame) return false;
        const base = this.mowerIdleBaseScale;

        const flip = -1;
        const local = zcMowerIdlePlayElapsed(now);
        if (local < 0) {

            this.iconSprite.node.setScale(base * flip, base, 1);
            this.hideMowerSmoke();
            return true;
        }
        const stretch = zcMowerRumbleStretch(local);
        this.iconSprite.node.setScale(base * (1 + stretch) * flip, base * (1 - stretch), 1);

        this.renderMowerSmoke(frame, true, local, 0, 0, flip);
        return true;
    }

    private renderMowerSmoke(iconFrame: SpriteFrame, active: boolean, elapsed: number,
        directionX: number, directionY: number, flip: number): void {
        const frames = this.mowerSmokeFrames;
        if (!active || !frames || !frames.length) {
            this.hideMowerSmoke();
            return;
        }
        const node = this.ensureMowerSmokeNode();
        node.active = true;

        const offset = iconFrame.offset;
        const offsetX = offset && Number.isFinite(offset.x) ? offset.x : 0;
        const offsetY = offset && Number.isFinite(offset.y) ? offset.y : 0;
        node.setPosition(-offsetX, -offsetY, 0);

        node.setRotationFromEuler(0, 0, zcMowerSmokeAngle(directionX, directionY, flip));
        const sprite = this.mowerSmokeSprite;

        sprite.spriteFrame = frames[zcMowerSmokeFrameIndex(elapsed, frames.length)] ?? frames[0];
    }

    private hideMowerSmoke(): void {
        const node = this.mowerSmokeNode;
        if (node && node.isValid) node.active = false;
    }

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

    setUnknownResourceFrame(frame: SpriteFrame | null): void {
        this.unknownResourceFrame = frame;
        this.contentKey = '';
    }

    setResourceUnits(cardId: string, prefab: Prefab | null, count: number,
        monster: Pick<ZCUnitDefinition, 'prefabSize' | 'attackDuration'> | null = null,
        unitPrefabSize = 1): void {
        const nextCount = Math.max(0, Math.floor(count));

        const nextPrefabSize = Number.isFinite(unitPrefabSize) && unitPrefabSize > 0 ? unitPrefabSize : 1;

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

            || nextPrefabSize !== this.resourceUnitPrefabSize;
        this.resourceUnitKey = cardId;
        this.resourceUnitPrefabName = prefabName;
        this.resourceUnitPrefab = prefab;
        this.resourceUnitCount = nextCount;
        this.resourceUnitPrefabSize = nextPrefabSize;
        this.monsterDefinition = monster;

        if (changed) this.rebuildResourceUnits();

        this.contentKey = '';
    }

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

        this.buildingTypeScale = BUILDING_ICON_TYPE_SCALE[state.building] ?? 1;
        this.buildingType = state.building;

        this.noteDevelopableSpawn(presentation.canDevelop, now, presentation.developPulseStartedAt ?? null);
        const canDevelop = presentation.canDevelop;
        const activation = presentation.activation;
        const hasCardReveal = activation ? (activation.hasCardReveal ?? true) : true;
        const progress = ZCHexView.activationProgress(activation, now);

        const fx = hexActivationFx(progress, hasCardReveal);

        this.applyActivationFx(fx);

        this.applyDevelopableSpawn(now);
        this.renderHealthBar(state, now);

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

        const showDevelopable = progress >= 0 && hasCardReveal && !fx.hidden && fx.buildingPopScale === 0;
        const affordable = presentation.playerGold >= state.developmentCost;
        const key = this.contentSignature(state, presentation, canDevelop, affordable, showDevelopable, towerLocked);
        if (key === this.contentKey) return;
        this.renderTerrain(state, canDevelop, presentation.towerUnlockOwner ?? null);
        this.renderContent(state, canDevelop, affordable, presentation.hideNeutralResourceLabel === true,
            showDevelopable, now, presentation.playerGold, presentation.canBuildTower, towerLocked);
        this.contentKey = key;
    }

    private static activationProgress(
        activation: Readonly<ZCHexActivation> | null | undefined,
        now: number,
    ): number {
        if (!activation) return -1;
        const elapsed = now - activation.startedAt;
        if (elapsed < 0 || elapsed >= activation.durationSeconds) return -1;
        return elapsed / activation.durationSeconds;
    }

    static strokeHintOutline(graphics: Graphics, pulse: number, previousPulse: number): void {
        const value = Number.isFinite(pulse) ? Math.max(0, Math.min(1, pulse)) : 0;
        if (graphics.enabled && Math.abs(value - previousPulse) < 0.02) return;
        graphics.enabled = true;
        graphics.clear();
        const alpha = ZC_NEUTRAL_HINT_MIN_ALPHA + (1 - ZC_NEUTRAL_HINT_MIN_ALPHA) * value;

        const base = ZCHexView.HINT_OUTLINE_COLOR;
        const mix = ZC_NEUTRAL_HINT_PULSE_MAX_MIX * value;
        const red = Math.round(base.r + (255 - base.r) * mix);
        const green = Math.round(base.g + (255 - base.g) * mix);
        const blue = Math.round(base.b + (255 - base.b) * mix);
        const inset = ZCHexView.HINT_OUTLINE_INSET_SCALE;

        graphics.lineCap = Graphics.LineCap.ROUND;

        const core = ZCHexView.HINT_OUTLINE_LINE_WIDTH + ZC_NEUTRAL_HINT_PULSE_WIDTH * value;
        const glow = ZCHexView.HINT_OUTLINE_GLOW_WIDTH;
        const rings = ZC_HINT_GLOW_RING_ALPHAS;
        for (let index = 0; index < rings.length; index += 1) {
            const spread = (2 * glow * (rings.length - index)) / rings.length;
            graphics.lineWidth = core + spread;
            NEUTRAL_HINT_STROKE_COLOR.set(red, green, blue, Math.round(255 * alpha * rings[index]));
            graphics.strokeColor = NEUTRAL_HINT_STROKE_COLOR;
            ZCHexView.traceHexEdges(graphics, inset);
            graphics.stroke();
        }

        graphics.lineWidth = core;
        NEUTRAL_HINT_STROKE_COLOR.set(red, green, blue, Math.round(255 * alpha));
        graphics.strokeColor = NEUTRAL_HINT_STROKE_COLOR;
        ZCHexView.traceHexEdges(graphics, inset);
        graphics.stroke();
    }

    private static traceHexEdges(graphics: Graphics, inset: number): void {
        const points = ZC_OUTLINE_HEX_POINTS;
        for (let index = 0; index < points.length; index += 1) {
            const from = points[index];
            const to = points[(index + 1) % points.length];
            graphics.moveTo(from[0] * inset, from[1] * inset);
            graphics.lineTo(to[0] * inset, to[1] * inset);
        }
    }

    renderActivation(activation: Readonly<ZCHexActivation> | null, now: number, owner?: ZCFaction): void {

        if (activation && owner) {
            const tint = zcFactionColor(owner);
            this.terrainTintColor = tint;
            this.applyGroundGlowTint(tint);
        }

        this.pulseTint = zcIsPlayerClickActivation(activation)
            ? ZC_HEX_CLICK_FX_COLORS.pulse
            : pulseTintForRarity(activation ? (activation.cardRarity ?? 0) : 0);
        const hasCardReveal = activation ? (activation.hasCardReveal ?? true) : true;
        this.applyActivationFx(
            hexActivationFx(ZCHexView.activationProgress(activation, now), hasCardReveal),
        );
    }

    private resetActivationVisuals(): void {
        this.setRaised(false);
        this.applyTileOffset(0, 1);
        this.applyTileTransform(1, 1);
        this.applyGroundGlow(0, 1);
    }

    private applyActivationFx(fx: IZCHexFlipFx): void {
        const pulsing = fx.pulsePhase !== undefined;
        const active = fx.hidden || fx.tileFlip !== 1 || fx.tileScale !== 1 || fx.tileLift !== 0
            || fx.buildingPopScale !== 1 || fx.glowRadius > 0 || pulsing;

        const last = this.lastActivationFx;
        if (!active && (!last || (last.tileFlip === 1 && last.tileScale === 1 && last.tileLift === 0
            && last.buildingPopScale === 1 && last.glowRadius === 0 && !last.hidden))) {
            this.lastActivationFx = null;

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

            if (this.monsterDefinition && this.resourceIconLayer) {
                for (const node of this.resourceUnitNodes) {
                    node.active = this.resourceUnitsVisible && !fx.hidden;
                }
            }
        }

        if (this.resourceIconRaised) this.applyResourceIconVisibility();
        if (fx.hidden) {

        this.resetActivationVisuals();
            this.applyBuildingScale(0);
            return;
        }

        this.setRaised(fx.tileLift > 0);
        this.applyTileOffset(fx.tileLift, fx.tileFlip);
        this.applyTileTransform(fx.tileFlip, fx.tileScale);

        if (fx.pulsePhase !== undefined) {
            this.applyPulseRipple(fx.pulseFrame ?? HEX_PULSE_FRAME_HIDDEN);
        } else {
            this.applyGroundGlow(fx.tileLift, fx.tileFlip, fx.tileScale);
        }
        this.applyBuildingScale(fx.buildingPopScale);
    }

    private applyTileOffset(lift: number, flip: number): void {
        if (!this.basePosition) this.basePosition = this.node.position.clone();
        const base = this.basePosition;
        const targetY = base.y + lift + HEX_FLIP_PIVOT_LIFT * (1 - flip);
        if (this.node.position.y === targetY) return;
        this.node.setPosition(base.x, targetY, base.z);
    }

    private applyTileTransform(flip: number, scale: number): void {
        const targetX = scale;
        const targetY = flip * scale;
        if (this.node.scale.x === targetX && this.node.scale.y === targetY) return;
        this.node.setScale(targetX, targetY, 1);
    }

    private applyGroundGlow(tileLift: number, tileFlip: number, tileScale = 1): void {
        const sprite = this.groundGlow;

        this.restorePulseLayer();
        const node = sprite.node;
        const frames = this.groundGlowFrames;
        const collapseFlip = 1 - hexCollapseProgress(tileFlip, tileScale);
        const lit = frames.length > 0 && hexFlipGroundGlowStrength(tileLift, collapseFlip, easing.smooth) > 0.001;
        node.active = lit;
        if (!lit) {

            if (node.position.y !== HEX_FLIP_GLOW_MASK_OFFSET_Y) {
                node.setPosition(0, HEX_FLIP_GLOW_MASK_OFFSET_Y, 0);
            }
            return;
        }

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

    private applyBuildingScale(multiplier = 1): void {
        const node = this.buildingSprite.node;
        const visible = multiplier > 0;
        node.active = visible;
        if (!visible) return;

        const widthRatio = zcBuildingWidthRatio(this.buildingType, buildingFrameWidthOf(this.buildingSprite));
        const base = BUILDING_ICON_SCALE * this.buildingTypeScale * widthRatio * multiplier;
        const scaleX = base * this.buildingShakeScaleX;
        const scaleY = base * this.buildingShakeScaleY;
        if (node.scale.x !== scaleX || node.scale.y !== scaleY) node.setScale(scaleX, scaleY, 1);
    }

    playBuildingShake(now: number, stretch?: number): void {
        this.buildingShakeStartedAt = now;
        this.buildingShakeStretch = stretch !== undefined && stretch > 1 ? stretch : BUILDING_SHAKE_STRETCH;
        this.buildingShakeScaleX = 1;
        this.buildingShakeScaleY = 1;
    }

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

        this.buildingShakeScaleX = spawnShakeScaleX(elapsed, this.buildingShakeStretch);
        this.buildingShakeScaleY = spawnShakeScaleY(elapsed, this.buildingShakeStretch);
        this.applyBuildingScale(1);
        return true;
    }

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

    isDevelopableSpawning(): boolean {
        return this.developableSpawnStartedAt !== null;
    }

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

        if (value >= 255) return;
        const component = layer.getComponent(UIOpacity) ?? layer.addComponent(UIOpacity);
        component.opacity = value;
        this.developableSpawnOpacity = component;
    }

    setHexPulseFrames(frames: readonly SpriteFrame[]): void {
        this.pulseFrames = frames ?? [];
    }

    private restorePulseLayer(): void {
        const node = this.groundGlow.node;
        if (node.scale.x !== 1 || node.scale.y !== 1) node.setScale(1, 1, 1);

        const base = this.groundGlowBaseSize;
        if (base) node.getComponent(UITransform).setContentSize(base.width, base.height);
    }

    private applyPulseRipple(frame: number): void {
        const sprite = this.groundGlow;
        const node = sprite.node;
        const frames = this.pulseFrames;

        if (!frames.length || frame < 0 || frame >= frames.length) {
            node.active = false;
            this.restorePulseLayer();
            return;
        }
        node.active = true;

        node.getComponent(UITransform)?.setContentSize(HEX_PULSE_CANVAS_SIZE, HEX_PULSE_CANVAS_SIZE);
        const parentScale = this.node.scale.x > 0 ? this.node.scale.x : 1;
        const y = ZC_LAND_TOP_CENTER_LIFT / parentScale;
        if (node.position.y !== y) node.setPosition(0, y, 0);
        const scaleX = HEX_PULSE_SCALE_X / parentScale;
        const scaleY = HEX_PULSE_SCALE_Y / parentScale;
        if (node.scale.x !== scaleX || node.scale.y !== scaleY) node.setScale(scaleX, scaleY, 1);
        const next = frames[frame];
        if (next) sprite.spriteFrame = next;

        const tint = this.pulseTint;
        const color = sprite.color;
        if (color.r !== tint.r || color.g !== tint.g || color.b !== tint.b || color.a !== 255) {
            this.pulseTintColor.set(tint.r, tint.g, tint.b, 255);
            sprite.color = this.pulseTintColor;
        }
    }

    renderSpawnSelection(presentation: Readonly<IZCSpawnHexPresentation>): void {
        this.renderCooldown(null);
        this.healthBar.node.active = false;
        const owner = presentation.sectionOwner;

        const tint = presentation.homeHighlight
            ? ZCHexView.SPAWN_BASE_NEIGHBOR_FILL
            : presentation.blocked
                ? ZCHexView.BLOCKED_FILL_COLOR
                : this.territoryFill(owner);

        this.setSprite(this.tileSprite, this.tileFrame, tint);

        const selectedOwner = presentation.selectedBy;

        const hqFrame = selectedOwner && this.buildingFrameResolver
            ? (this.buildingFrameResolver(null, ZCBuildingType.Hq, selectedOwner) ?? null)
            : null;

        this.setSprite(this.buildingSprite, hqFrame, presentation.confirmed
            ? Color.WHITE
            : presentation.blocked ? ZC_HEX_UI_COLORS.blockedHq : ZCHexView.UNCONFIRMED_HQ_COLOR);

        this.buildingTypeScale = BUILDING_ICON_TYPE_SCALE[ZCBuildingType.Hq] ?? 1;

        this.buildingType = ZCBuildingType.Hq;
        this.applyBuildingScale();

        const visual = neutralResourceVisualOf(presentation.resourceItemId);
        const maskResource = presentation.resourcePoint && !!visual
            && !!this.unknownResourceFrame;

        const unitPoint = !maskResource && presentation.resourcePoint
            && visual === ZCNeutralResourceVisual.UnitCap;
        const resourceUnits = unitPoint ? this.rebuildResourceUnitsIfNeeded() : this.hideResourceUnits();

        const resourceFrame = maskResource
            ? this.unknownResourceFrame
            : presentation.resourcePoint && visual && !(unitPoint && resourceUnits)
                ? this.frameForSpawnResource(visual)
                : null;
        this.setSprite(this.iconSprite, resourceFrame);

        this.setResourceIconRaised(resourceFrame !== null);
        if (resourceFrame) {
            this.applyIconPosition(ZCHexView.RESOURCE_ICON_POS);
            const base = resourceIconScale(resourceFrame);

            const resourceScale = resourceFrame === this.unknownResourceFrame
                ? base * UNKNOWN_RESOURCE_ICON_RATIO
                : base;
            this.iconSprite.node.setScale(!maskResource && visual === ZCNeutralResourceVisual.Extension
                ? -resourceScale : resourceScale, resourceScale, 1);
        } else {

            this.applyIconPosition(ZCHexView.DEFAULT_TILE_ICON_POS);
            this.iconSprite.node.setScale(TILE_ICON_SCALE, TILE_ICON_SCALE, 1);
        }
        this.priceIcon.enabled = false;
        this.alignTowerPrice(false);

        this.applyArtifactSpineVisible(false);

        const showBlocked = presentation.blocked && !selectedOwner && !presentation.resourcePoint;
        this.buildingLayer.active = !resourceUnits && (!!hqFrame || showBlocked || resourceFrame !== null);
        this.iconLabel.enabled = showBlocked;
        this.iconLabel.string = showBlocked ? '×' : '';
        this.iconLabel.color = showBlocked ? ZCHexView.INSUFFICIENT_GOLD_COLOR : ZC_CLIENT_COLORS.white;

        this.contentKey = '';
    }

    private frameForSpawnResource(id: string): SpriteFrame | null {
        if (id === 'unit_cap') return this.barracksIconFrame;
        return this.frameForResource(id);
    }

    setSweepOwner(owner: ZCOwner | null, mix = 0, shimmer = 0): void {
        this.sweepOwner = owner;
        this.sweepMix = clamp01(mix);
        this.sweepShimmer = clamp01(shimmer);
        if (owner === null) {
            this.sweepKey = '';
            return;
        }

        const shimmerKey = this.sweepMix >= 1 ? 0 : Math.round(this.sweepShimmer * 16);
        this.sweepKey = `${owner}:${Math.round(this.sweepMix * 32)}:${shimmerKey}`;
    }

    setClaimWave(wave: Readonly<{ from: ZCFaction; to: ZCFaction; progress: number }> | null): void {
        if (wave === null) {
            if (this.claimWave === null) return;
            this.claimWave = null;

            this.contentKey = '';
            return;
        }
        this.claimWave = { from: wave.from, to: wave.to, progress: clamp01(wave.progress) };
        this.applyClaimWaveTint();
    }

    private applyClaimWaveTint(): void {
        const wave = this.claimWave;
        if (!wave) return;
        const tint = this.claimWaveTint(wave.from, wave.to, wave.progress);
        this.terrainTintColor = tint;
        this.applyGroundGlowTint(tint);
        this.setSprite(this.tileSprite, this.tileFrame, tint);
    }

    private claimWaveTint(fromOwner: ZCFaction, toOwner: ZCFaction, progress: number): Color {
        const from = this.territoryFill(fromOwner);
        const to = this.territoryFill(toOwner);
        if (progress <= 0) return from;
        if (progress >= 1) return to;
        this.territoryTintScratch.set(
            from.r + (to.r - from.r) * progress,
            from.g + (to.g - from.g) * progress,
            from.b + (to.b - from.b) * progress,
            from.a + (to.a - from.a) * progress,
        );
        return this.territoryTintScratch;
    }

    onDestroy(): void {
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.clickHandler = null;
        for (const node of this.resourceUnitNodes) {
            if (node.isValid && node.parent !== this.node) node.destroy();
        }

        this.groundGlowBaseSize = null;
        this.customRespawnHeadFrame = null;
    }

    private onTouchEnd(): void {
        if (this.clickHandler) {
            this.clickHandler();
        }
    }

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

        const neutralClaimed = neutral ? String(neutral.claimed === true) : 'undefined';
        const neutralStatus = neutral
            ? (neutral.windowUntil > presentation.now ? 'active' : neutral.readyAt > presentation.now ? 'cooling' : 'ready')
            : 'ready';
        const towerItem = state.neutralResourceId ? neutralResourceItemOf(state.neutralResourceId) : undefined;
        const towerKey = towerItem?.resourceType === ZCNeutralResourceType.Tower
            ? `${towerLocked}:${presentation.canBuildTower === true}:${presentation.playerGold >= (towerItem.towerCost ?? 0)}`
            : '';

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

        const origin = bar.parent === this.node ? Vec3.ZERO : this.node.position;
        const x = origin.x + this.monsterOffsetX;
        const barY = origin.y + this.monsterOffsetY + this.monsterHeadY + ZC_MONSTER_HEALTH_BAR_GAP + halfBar;
        const barTopY = barY + halfBar;
        bar.setPosition(x, barY, this.monsterBarBase.z);

        const buttonY = zcMonsterFocusButtonY(barTopY, halfButton);
        focus.setPosition(x, buttonY, this.monsterFocusBase.z);

        const label = this.monsterFocusLabel ? this.monsterFocusLabel.node : null;
        if (label && label.parent === focus) {
            this.monsterLabelBase ??= label.position.clone();
            const halfLabel = label.getComponent(UITransform).contentSize.height / 2;
            label.setPosition(this.monsterLabelBase.x,
                zcMonsterFocusLabelY(halfButton, halfLabel), this.monsterLabelBase.z);
        }

        if (spine) {
            this.monsterSpineBaseScale ??= spine.scale.clone();
            const spineScale = zcMonsterFocusSpineScale(this.monsterSpineBaseScale.y);
            if (spine.scale.y !== spineScale) spine.setScale(spineScale, spineScale, spine.scale.z);
            const artLift = zcMonsterFocusSpineArtLiftPx(this.monsterFocusSpineArtLiftValue(), spineScale);
            spine.setPosition(spine.position.x, zcMonsterFocusSpineY(barTopY, artLift) - buttonY, spine.position.z);
        }
    }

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

        if (this.monsterLabelBase && this.monsterFocusLabel) {
            this.monsterFocusLabel.node.setPosition(this.monsterLabelBase);
        }
        this.monsterLabelBase = null;
        if (this.monsterSpineBase && this.monsterFocusSpine) this.monsterFocusSpine.node.setPosition(this.monsterSpineBase);

        if (this.monsterSpineBaseScale && this.monsterFocusSpine) {
            this.monsterFocusSpine.node.setScale(this.monsterSpineBaseScale.x, this.monsterSpineBaseScale.y, this.monsterSpineBaseScale.z);
        }
        this.monsterBarBase = null;
        this.monsterFocusBase = null;
        this.monsterLabelBase = null;
        this.monsterSpineBase = null;
        this.monsterSpineBaseScale = null;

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

    setCaptainRespawnHeadFrame(frame: SpriteFrame | null): void {
        this.customRespawnHeadFrame = frame;
        const headFrame = frame ?? this.respawnHeadFrame;
        if (this.respawnBadge && this.respawnBadge.isValid && this.respawnBadge.active
            && this.respawnHead && this.respawnHead.isValid && headFrame) {
            this.respawnHead.spriteFrame = headFrame;
        }
    }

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

        if (appeared) this.raiseRespawnBadge();
        const headFrame = this.customRespawnHeadFrame ?? this.respawnHeadFrame;
        if (this.respawnHead && this.respawnHead.isValid && headFrame) {
            this.respawnHead.spriteFrame = headFrame;
        }
        this.advanceCaptainRespawn(respawn.progress, respawn.secondsLeft);
    }

    raiseRespawnBadge(): void {
        const badge = this.respawnBadge;
        if (!badge || !badge.isValid) return;
        const parent = badge.parent;
        if (!parent || !parent.isValid) return;
        const last = parent.children.length - 1;
        if (last < 0 || badge.getSiblingIndex() === last) return;
        badge.setSiblingIndex(last);
    }

    private placeRespawnBadge(): void {
        const badge = this.respawnBadge;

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

        if (badge.position.x === position.x && badge.position.y === y) return;
        badge.setPosition(position.x, y, 0);
    }

    advanceCaptainRespawn(progress: number, secondsLeft: number): boolean {
        const badge = this.respawnBadge;
        if (!badge || !badge.isValid || !badge.active) return false;
        if (this.respawnRing && this.respawnRing.isValid) this.respawnRing.fillRange = clamp01(progress);
        this.respawnSecondsLabel.string = String(Math.ceil(secondsLeft));
        return true;
    }

    private renderHealthBar(state: DeepReadonly<ZCHexState>, now: number): void {
        const bar = this.healthBar;

        const wallHp = Number.isFinite(state.wallHp) ? state.wallHp : 0;
        const wallMaxHp = Number.isFinite(state.wallMaxHp) ? state.wallMaxHp : 0;
        const hasWall = wallHp > 0 && wallMaxHp > 0;
        const barHp = hasWall ? wallHp : state.hp;
        const barMaxHp = hasWall ? wallMaxHp : state.maxHp;
        updateHealthBar(bar, barHp, barMaxHp,
            pickHealthBarFill(state.owner, this.barFillPlayer, this.barFillEnemy,
                this.barFillEnemy2, this.barFillEnemy3));

        const damaged = (this.observedHp !== null && state.hp < this.observedHp)
            || (this.observedWallHp !== null && wallHp < this.observedWallHp);
        this.observedHp = state.hp;
        this.observedWallHp = wallHp;
        if (damaged) this.lastDamagedAt = now;

        const feature = state.neutralFeature;
        const isMonsterAlive = feature !== undefined && typeof feature.awake === 'boolean' && !feature.claimed;
        bar.node.active = bar.node.active && (isMonsterAlive || isHealthBarVisible(this.lastDamagedAt, now));

        this.lastBarRatio = healthBarRatio(barHp, barMaxHp);
        this.barTrailAnimating = this.damageTrail.render(bar, this.lastBarRatio, now);
    }

    isHealthBarTrailAnimating(): boolean {
        return this.barTrailAnimating;
    }

    advanceHealthBarTrail(now: number): boolean {
        this.barTrailAnimating = this.damageTrail.render(this.healthBar, this.lastBarRatio, now);
        return this.barTrailAnimating;
    }

    private renderTerrain(
        state: DeepReadonly<ZCHexState>,
        canDevelop: boolean,
        towerUnlockOwner: ZCFaction | null = null,
    ): void {

        const tint = this.territoryTint(state, canDevelop, towerUnlockOwner);

        this.terrainTintColor = tint;
        this.applyGroundGlowTint(tint);

        const locked = this.neutralInactiveTileFrame(state, towerUnlockOwner);
        this.setSprite(this.tileSprite, locked ?? this.tileFrame, locked ? Color.WHITE : tint);
    }

    private isNeutralResourceInactive(state: DeepReadonly<ZCHexState>): boolean {
        return zcNeutralResourceInactiveOf(state.neutralResourceId, state.neutralFeature?.claimed);
    }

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

        if (this.claimWave !== null) {
            return this.claimWaveTint(this.claimWave.from, this.claimWave.to, this.claimWave.progress);
        }
        if (state.state === ZCTileState.Ruins) return ZC_TERRITORY_RUINS_FILL_COLORS[state.owner];
        return this.territoryFill(territoryTintOwner(state.owner, canDevelop, towerUnlockOwner));
    }

    private territoryFill(owner: ZCFaction, deep = false): Color {
        return deep ? ZC_TERRITORY_DEEP_FILL_COLORS[owner] : ZC_TERRITORY_FILL_COLORS[owner];
    }

    private sweepFill(owner: ZCFaction, mix: number, shimmer: number): Color {
        const deep = this.territoryFill(owner, true);
        if (!(mix > 0) && !(shimmer > 0)) return deep;
        const k = shimmer > 0 ? Math.min(1, shimmer) : 0;
        const sr = k > 0 ? Math.round(deep.r + (255 - deep.r) * k) : deep.r;
        const sg = k > 0 ? Math.round(deep.g + (255 - deep.g) * k) : deep.g;
        const sb = k > 0 ? Math.round(deep.b + (255 - deep.b) * k) : deep.b;
        const sa = deep.a;
        if (!(mix > 0)) {
            this.territoryTintScratch.set(sr, sg, sb, sa);
            return this.territoryTintScratch;
        }
        const current = this.territoryFill(owner);
        if (mix >= 1) return current;
        this.territoryTintScratch.set(
            Math.round(sr + (current.r - sr) * mix),
            Math.round(sg + (current.g - sg) * mix),
            Math.round(sb + (current.b - sb) * mix),
            Math.round(sa + (current.a - sa) * mix),
        );
        return this.territoryTintScratch;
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

        const effectiveCanDevelop = canDevelop || (showDevelopable && state.building !== ZCBuildingType.Tower);
        const showBuilding = !showDevelopable && hasBuilding;
        const buildingFrame = this.resolveBuildingFrame(state, ruins, showBuilding);
        this.setSprite(this.buildingSprite, buildingFrame, this.buildingTint(state, ruins));

        this.applyBuildingScale(this.lastActivationFx ? this.lastActivationFx.buildingPopScale : 1);

        this.placeRespawnBadge();

        const resourceVisual = neutralResourceVisualOf(state.neutralResourceId);
        const monster = resourceVisual === ZCNeutralResourceVisual.Monster;
        const wantsResourceUnits = (resourceVisual === ZCNeutralResourceVisual.UnitCap || monster)
            && !hideNeutralResourceLabel;
        const resourceUnits = wantsResourceUnits
            ? this.rebuildResourceUnitsIfNeeded()
            : this.hideResourceUnits();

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

        const useArtifactSpine = resourceVisual === ZCNeutralResourceVisual.ArtifactCharge
            && !hideNeutralResourceLabel && !!this.artifactHexSpine;
        const effect = state.neutralFeature ? state.neutralFeature.effect : undefined;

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

        this.applyArtifactSpineVisible(useArtifactSpine);
        const showTowerCost = !!towerItem && !towerLocked && towerCost > 0 && (canBuildTower ?? true);
        let iconPos: Readonly<{ x: number; y: number; z: number }> = resourceFrame
            ? ZCHexView.RESOURCE_ICON_POS
            : enemyCanDevelop
                ? ZCHexView.ENEMY_DEVELOP_ICON_POS
                : ZCHexView.DEFAULT_TILE_ICON_POS;
        if (towerItem) {

            const base = this.buildingLayer.position;
            const coin = this.priceIcon.node;
            const pricedY = showTowerCost
                ? coin.position.y + (coin.getComponent(UITransform).height * coin.scale.y
                    + this.iconSprite.node.getComponent(UITransform).height) / 2 + TOWER_PRICE_GAP
                : HEX_GRID_CONTENT_LIFT - base.y;
            this.towerSiteIconPosition.set(-base.x, pricedY, 0);
            iconPos = this.towerSiteIconPosition;
        }

        this.setResourceIconRaised(resourceFrame !== null || useArtifactSpine);
        this.applyIconPosition(iconPos);

        if (resourceFrame) {

            const scale = towerItem ? 1 : zcNeutralResourceIconScale(resourceVisual, resourceFrame, !!state.neutralFeature);
            this.iconSprite.node.setScale(resourceVisual === ZCNeutralResourceVisual.Extension ? -scale : scale, scale, 1);

            if (resourceVisual === ZCNeutralResourceVisual.Extension
                && !(state.neutralFeature?.claimed && state.neutralFeature.startedAt !== undefined)) {
                this.mowerIdleFrame = resourceFrame;
                this.mowerIdleBaseScale = scale;
            } else {
                this.mowerIdleFrame = null;
                this.mowerIdleBaseScale = 0;
            }
        } else {
            this.mowerIdleFrame = null;
            this.mowerIdleBaseScale = 0;
            if (this.iconSprite.node.scale.x !== TILE_ICON_SCALE) {
                this.iconSprite.node.setScale(TILE_ICON_SCALE, TILE_ICON_SCALE, 1);
            }
        }
        this.priceIcon.enabled = (effectiveCanDevelop || showTowerCost) && !!this.priceIcon.spriteFrame;

        let text = '';
        if (towerItem) {
            text = showTowerCost ? String(towerCost) : '';
        } else if (resourceVisual && !hideNeutralResourceLabel && !state.neutralFeature && !resourceFrame && !resourceUnits && !useArtifactSpine) {
            text = NEUTRAL_RESOURCE_LABELS[resourceVisual] || '';
        } else if (effectiveCanDevelop) text = String(state.developmentCost);
        else if (showBuilding && !buildingFrame) {

            const symbol = BUILDING_SYMBOLS[state.building];
            text = state.building === ZCBuildingType.Hq ? symbol : `${symbol}\n${state.tier}`;
        }

        this.buildingLayer.active = resourceUnits && !monster ? false
            : enemyCanDevelop || effectiveCanDevelop || text !== '' || resourceFrame !== null || useArtifactSpine;
        this.iconLabel.enabled = text !== '';
        this.iconLabel.string = text;
        this.alignTowerPrice(showTowerCost);
        this.iconLabel.color = towerItem
            ? (!towerLocked && !towerAffordable ? ZCHexView.INSUFFICIENT_GOLD_COLOR : ZC_CLIENT_COLORS.white)
            : this.contentTextColor(state, effectiveCanDevelop, affordable);

        this.watchPricePulse(!towerItem && effectiveCanDevelop, affordable, now);
    }

    private watchPricePulse(priced: boolean, affordable: boolean, now: number): void {
        const wasAffordable = this.priceAffordable;
        this.priceAffordable = affordable;
        if (!priced || !affordable || wasAffordable !== false) return;
        this.pricePulseStartedAt = now;
        this.applyPricePulse(0);
    }

    isPricePulsing(): boolean {
        return this.pricePulseStartedAt !== null;
    }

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

    private applyPricePulse(progress: number): void {
        const node = this.iconLabel && this.iconLabel.node;
        if (!node || !node.isValid) return;
        const scale = PRICE_LABEL_SCALE * zcPricePulseScale(progress);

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

    private rebuildResourceUnitsIfNeeded(): boolean {

        const prefab = this.resourceUnitPrefab;
        const count = this.resourceUnitCount;
        if (!prefab || count <= 0) {

            this.hideResourceUnits();
            return false;
        }
        this.layoutResourceUnits(prefab, count);
        return true;
    }

    private hideResourceUnits(): false {
        this.resourceUnitsVisible = false;
        this.restoreMonsterHeader();
        for (const node of this.resourceUnitNodes) {
            if (node.isValid) node.active = false;
        }
        return false;
    }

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

    private layoutResourceUnits(prefab: Prefab, count: number): void {
        const key = `${this.resourceUnitPrefabName}@${count}`;
        if (this.resourceUnitCache === key) {
            this.showResourceUnits(count);
            return;
        }
        this.rebuildResourceUnits();
        this.resourceUnitCache = key;
        this.resourceUnitsVisible = true;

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

                this.resourceUnitBaseY = ZCHexView.MONSTER_GROUND_Y - spineNode.position.y * visual.scale.y - bounds.y * spineScaleY;
                this.monsterHeadY = ZCHexView.MONSTER_GROUND_Y + bounds.height * spineScaleY;

                if (this.healthBar.node.parent === visual.parent) {
                    visual.setSiblingIndex(Math.min(this.healthBar.node.getSiblingIndex(), this.monsterFocusButton.node.getSiblingIndex()));
                }
                this.positionMonsterHeader();
                const canvas = spineNode.getComponent(UITransform);
                this.monsterCenterX = -(spineNode.position.x + (0.5 - canvas.anchorX) * canvas.width * spineNode.scale.x) * this.monsterBaseScaleX;
            } else {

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

    private playResourceUnitIdle(skeleton: sp.Skeleton, prefabName: string): void {
        const names = skeleton.skeletonData.getRuntimeData(true).animations.map((clip) => clip.name);
        if (!names.includes(ZCHexView.RESOURCE_UNIT_IDLE_ANIMATION)) {
            throw new Error(`ZCHexView 资源点单位 prefab「${prefabName}」的 SkeletonData 缺少动画`
                + ` ${ZCHexView.RESOURCE_UNIT_IDLE_ANIMATION}（实际 ${names.join('/') || '空'}）`);
        }
        skeleton.setAnimation(0, ZCHexView.RESOURCE_UNIT_IDLE_ANIMATION, true);
    }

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

    private buildingTint(state: DeepReadonly<ZCHexState>, ruins: boolean): Color {
        if (ruins) return Color.WHITE;
        if (state.owner === ZCOwner.Enemy) return ZCHexView.ENEMY_BUILDING_COLOR;
        if (state.owner === ZCOwner.Enemy2 || state.owner === ZCOwner.Enemy3) return zcFactionColor(state.owner);
        return Color.WHITE;
    }

    private setSprite(sprite: Sprite, frame: SpriteFrame | null, color: Color = Color.WHITE): void {
        sprite.spriteFrame = frame;
        sprite.enabled = frame !== null && color.a > 0;
        sprite.color = color;
    }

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

    private frameForResource(id: string, effect?: ZCGateEffect, inactive = false): SpriteFrame | null {
        if (this.neutralResourceFrames) {
            if (id === 'gate' && effect) {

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

            case 'artifact_charge': return this.artifactChargeFrame;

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
