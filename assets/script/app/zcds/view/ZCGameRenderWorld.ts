import { ZCDC_LOG_DIAGNOSTICS, ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { missileLog } from '../ZCMissileSkillDiagnostics';
import { hexGridDistance, buildHexGridLayout } from '../../../core/hex/HexGridLayout';
import { zcMonsterPosition } from '../model/systems/ZCNeutralFeatureSystem';
import type { IZCDeferredBattleArt } from '../application/ZCGamePreparedResources';
import { Color, EffectAsset, Graphics, instantiate, Material, Node, Prefab, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import { findCatalogCard, resolveUnitDefinition, ZCCombatEventType, ZCUnitId, type ZCAttackTrait } from '../model/ZCCombatCatalog';
import {
    neutralResourceItemOf, neutralResourceVisualOf, ZCNeutralResourceVisual,
} from '../model/ZCNeutralResourceGroup';
import { ZCPvpTileType } from '../model/ZCPvpTileRules';
import { ZCCombatEffectView } from './ZCCombatEffectView';
import {
    zcCombatEffectAnchorOf,
    zcCombatEffectAnchorPoint,
    zcCombatEffectLayerOfPath,
    zcCombatEffectSiblingIndex,
} from './ZCCombatEffectPlacement';
import { ZCFloatTextView } from './ZCFloatTextView';
import { ZCCardRevealView } from './ZCCardRevealView';
import type { IZCBattlePresentationArt } from '../application/ZCBattleRuntimeContract';
import { ZCGameLegendBannerView } from './ZCGameLegendBannerView';
import { ZCGameKillBannerView } from './ZCGameKillBannerView';
import { ZCGameArtifactBannerView } from './ZCGameArtifactBannerView';
import { createZCSkillAnnounceNode, refreshZCSkillAnnounceFrame, renderZCSkillAnnounce, type IZCSkillAnnounceNode } from './ZCSkillAnnounceFx';
import {
    zcSkillAnnounceProgress,
    zcSkillAnnounceSlotCenterY,
    ZC_SKILL_ANNOUNCE_STACK_FALLBACK_TOP_Y,
    ZC_SKILL_ANNOUNCE_STACK_FALLBACK_X,
    ZC_SKILL_ANNOUNCE_STACK_GAP,
    ZC_SKILL_ANNOUNCE_STACK_MAX,
} from './ZCSkillAnnounceStyle';
import { ZCHexView } from './ZCHexView';
import { ZCCharacterTier, zcCharacterDrawOrder, zcCharacterTierOf } from '../model/ZCCharacterDrawOrder';
import { ZCGameUiEvent } from './ZCGameHudEvents';
import { EventMgr } from '../../../framework/event/EventMgr';
import { reportGuideComplete } from '../../guide/application/GuideEvents';
import type { ZCSpawnSelection } from '../model/ZCSpawnSelection';
import { resolveZCSpawnRegionHints, type IZCSpawnRegionHint } from '../model/ZCSpawnRegionHint';
import type { ZCMatchConfig, ZCMatchMap } from '../model/ZCMatchConfig';
import {
    ZCBuildingType,
    type DeepReadonly,
    type ZCArtifactCast,
    type ZCBuildingCooldownState,
    type ZCCombatEvent,
    type ZCCardReveal,
    type ZCHexActivation,
    type ZCHexState,
    type ZCNeutralReward,
    type ZCProjectileState,
    type ZCSkillAnnounce,
    type ZCUnitState, ZCGameStatus, ZCUnitBattleState,
} from '../model/ZCGameTypes';
import { ZC_OWNER_ORDER, ZCCityMode, ZCFaction, ZCHexConfig, ZCOwner, type ZCMapResolvedResource } from '../model/ZCMapConfig';
import type { ZCBattlePresentationEvents, ZCCaptainRespawn, ZCGameRenderFrame } from '../model/ZCGameRenderFrame';
import { ZCUnitView } from './ZCUnitView';
import { ZCSlowFootprintFx } from './ZCSlowFootprintFx';
import { ZCUnitRenderInterpolator } from './ZCUnitRenderInterpolator';
import { zcBuildingArt, buildTerritoryBoundaryMasks, mapToViewX, mapToViewY, portalFlightProgress, portalFlightLift, spawnBaseConfirmPoint, territoryTintOwner, zcClaimableTileHighlightAlpha, zcIsClaimableTile, zcCombatEffectEntered, zcNeutralHintPulse, ZC_TAMED_SPAWN_FX_SCALE, ZC_VICTORY_SWEEP_PULSE_LEVELS, type ZCDecorPlacement } from './ZCGameViewUtil';
import {
    appendHexOutlineSegments,
    appendHexPulseOutlineSegments,
    appendSelectedHexOutlineSegments,
    flushOutlineSegments,
    resetOutlineSegments,
} from './ZCOutlineLayer';
import { ZCNodePool } from './ZCNodePool';
import { ZCClaimWave } from './ZCClaimWave';
import { ZCVictorySweep } from './ZCVictorySweep';
import { ZCEffectPool } from './ZCEffectPool';
import { ZCWallGeometry } from './ZCWallGeometry';
import { ZCWallRenderer } from './ZCWallRenderer';
import { ZCSpawnRegionHintOverlay } from './ZCSpawnRegionHintOverlay';
import { ZCNeutralRewardFx } from './ZCNeutralRewardFx';
import { zcFactionColor, zcTowardWhite } from './ZCTheme';

enum ZCRenderEntityKind {
    Hex = 'hex',
    Unit = 'unit',
    Effect = 'effect',
    Float = 'float',
    CardReveal = 'cardReveal',
    LegendBanner = 'legendBanner',
}

/** 旧测试 frame 缺 `neutralRewards` 字段时的共享空数组（渲染层只读，永不修改）。*/
const EMPTY_NEUTRAL_REWARDS: readonly Readonly<ZCNeutralReward>[] = [];

/** 同理：老快照 / 测试桩构的帧没有 `skillAnnounces` 时的共享空数组。 不能在每帧那里写 `?? []` —— 那等于每帧 new 一个数组（工程禁 update 路径分配）。 */
const EMPTY_SKILL_ANNOUNCES: readonly Readonly<ZCSkillAnnounce>[] = [];

/** 同理：没有神器发动通报的共享空数组（同上，别在渲染里 `?? []`）。*/
const EMPTY_ARTIFACT_CASTS: readonly Readonly<ZCArtifactCast>[] = [];

/**
 * 一条技能特效路径「第一次取不到美术」之后，等多久还没到货才值得告警（战斗秒）。
 * 不能一取不到就 warn：渐进局首帧 `effectVisualPrefabs` 必为空 Map，后补 job 还要排十几个才轮到特效。
 * 3s 覆盖后补队列 + 一次按需补载；超过它还没到，才是真故障（没交图 / 路径错 / 加载失败）。
 */
const EFFECT_ART_MISSING_WARN_SECONDS = 3;

/**
 * 开局「点击金矿」提示挂在哪一类格子上。
 * - `tile`：金矿地块（`tileType = mine`，画 `icon_jk` + 造价），主口径 —— 点它就是开发金矿；
 * - `resource`：中立金矿资源点（格上站着一堆金子），部分地图用它代替地块类型。
 */
enum ZCHintTargetKind {
    Tile = 'tile',
    Resource = 'resource',
}

/** 这一格是不是「金矿地块」（`icon_jk` + 造价那种）。*/
function isMineTile(hex: Readonly<{ state: Readonly<{ tileType: number | null }> }>): boolean {
    return hex.state.tileType === ZCPvpTileType.Mine;
}

/** 这一格是不是「中立金矿资源点」（格上站的就是金矿）。*/
function isMineResource(hex: Readonly<{ state: Readonly<{ neutralResourceId?: number | null }> }>): boolean {
    return neutralResourceVisualOf(hex.state.neutralResourceId) === ZCNeutralResourceVisual.Mine;
}

/** 提示目标是否还值得提示：地块类看「还能不能开发」，资源类看「资源还在不在」。*/
function hintTargetStillValid(
    hex: Readonly<{ canDevelop: boolean; state: Readonly<{ tileType: number | null; neutralResourceId?: number | null }> }>,
    kind: ZCHintTargetKind,
): boolean {
    return kind === ZCHintTargetKind.Tile ? hex.canDevelop && isMineTile(hex) : isMineResource(hex);
}

/**
 * 找开局要提示的那一格金矿，以及它属于哪一类；没有返回 `null`。
 * 优先级按「玩家点了算不算数」：先找现在就能开发的金矿地块（开局那圈），再退到中立金矿资源点。
 * 只看 `neutralResourceId` 会永远找不到目标 —— 这套地图的金矿主要表现成地块类型。
 * 只在通道第一次找到目标时调一次（之后缓存 id），不做每帧全盘 find。
 */
function findMineHintTarget(
    hexesById: ReadonlyMap<number, Readonly<{
        canDevelop: boolean;
        state: Readonly<{ tileType: number | null; neutralResourceId?: number | null }>;
    }>> | undefined,
): { hexId: number; kind: ZCHintTargetKind } | null {
    if (!hexesById) return null;
    let resourceFallback: number | null = null;
    for (const [hexId, hex] of hexesById) {
        if (hex.canDevelop && isMineTile(hex)) return { hexId, kind: ZCHintTargetKind.Tile };
        if (resourceFallback === null && isMineResource(hex)) resourceFallback = hexId;
    }
    return resourceFallback === null ? null : { hexId: resourceFallback, kind: ZCHintTargetKind.Resource };
}

/**
 * 本帧「最近一次开发点击」的脉冲起点（秒）；没有激活事件返回 `null`。
 * 只给新点亮邻格的生成动画当锚点：1.856s 内连点两格时取最新那个，正好是正在点亮邻格的那次。
 */
function latestHexActivationStartedAt(activations: readonly Readonly<ZCHexActivation>[]): number | null {
    let latest: number | null = null;
    for (const activation of activations) {
        if (latest === null || activation.startedAt > latest) latest = activation.startedAt;
    }
    return latest;
}

interface ZCIdentityComponent {
    kind: ZCRenderEntityKind;
    sourceId: number;
}

/**
 * `unitPosition` 与 presentation 的复用 scratch：每帧每单位各用一次、用完即弃（视图不持有引用）。
 * 必须复用 —— 46 单位 × 60 帧 ≈ 5500 个短命对象/秒，会在 update 里造 GC 尖刺。
 */
// 类型从 `ZCUnitView.render` 的签名反推，避免为了一个 scratch 再引一个类型导入。
// 视图侧的 `IZCUnitPresentation` 字段是 readonly（对外 immutability），
// 这里用 `-readonly` 剥掉：scratch 是内部复用缓冲，不交给任何调用方持有。
type ZCUnitPresentation = Parameters<ZCUnitView['render']>[0];

/** 已落位的格子：中心坐标 + 地块视图 + 节点（建格与「重置落位」两处共用）。*/
/** 描边模式：正式对局 / 选点阶段（两者底色口径不同，见 `redrawSharedOutline`）。*/
enum ZCOutlineMode {
    Battle = 'battle',
    Spawn = 'spawn',
}

interface ZCPlacedHex {
    hexId: number;
    x: number;
    y: number;
    view: ZCHexView;
    node: Node;
}

interface ZCSceneComponent {
    node: Node;
}

interface ZCRenderWorldOptions {
    presentationArt: IZCBattlePresentationArt;
    ownerNames?: ReadonlyMap<ZCOwner, { readonly name: string }>;
    mapLayer: Node;
    /**
     * Board layer order comes from ZCGameBoard.prefab; the wall layer is inserted after OutlineLayer.
     * Resource icons use ResourceLayer because neighboring hex sprites overlap and can cover them.
    */
    board: Node;
    wallLayer: Node;
    hexPrefab: Prefab;
    unitPrefab: Prefab | null;
    unitVisualPrefabs: ReadonlyMap<ZCUnitId, Prefab>;
    /** 主角皮肤复活倒计时头像帧（按 `CmdBattleUnitInfo.skinId` 索引）；缺省回落 `tx_01`。*/
    captainRespawnHeadFrames?: ReadonlyMap<number, SpriteFrame>;
    /** image/buildings 下的建筑外观帧（按图片名索引）；缺失时视图回退 prefab 绑定图。*/
    buildingFrames?: ReadonlyMap<string, SpriteFrame>;
    /** 所有非己方 Spine 共享的整体外轮廓（放大副本）effect；缺省 ⇒ 只关闭该表现。*/
    unitOutlineCopyEffect?: EffectAsset | null;
    /** 地块抬起后原位地面的底部发光序列帧（`image/effects/hex_ground_glow`，已按帧序）。 缺省 / 空数组 ⇒ 不画光（其余表现不受影响）。 */
    hexGroundGlowFrames?: readonly SpriteFrame[];
    /** 翻格脉冲段的序列帧（`image/effects/hex_pulse_seq`，已按帧序，5 帧）。 缺省 / 空数组 ⇒ 脉冲段只剩「原地缩没」，其余表现不受影响。 */
    hexPulseFrames?: readonly SpriteFrame[];
    /**
     * 「神器充能」被领取那一刻、格心原地炸开的序列帧 （`image/effects/artifact_claim_burst`，已按帧序，18 帧）。
     *  缺省 / 空数组 ⇒ 这一层表现整条跳过（神器图标照常飞向神器栏），不影响对局。
     */
    artifactClaimBurstFrames?: readonly SpriteFrame[];
    effectPrefab: Prefab | null;
    effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    projectileTrailFrames?: ReadonlyMap<string, SpriteFrame>;
    allowGenericEffects?: boolean;
    floatTextPrefab: Prefab | null;
    /** 抽卡小卡牌 prefab；缺失时只少一层表现，不影响对局。*/
    cardRevealPrefab?: Prefab | null;
    /** 传说卡出场横幅 prefab；缺失时只少一层表现，不影响对局。*/
    legendBannerPrefab?: Prefab | null;
    /**
     * 野怪击杀横栏 prefab；缺失时退回 `legendBannerPrefab` 的旧 `monsterClaim` 大字。
     *
     * 与传说卡横幅不同，这一层固定只显示**一条**（最新的那条击杀），
     * 所以不进对象池，见 `renderKillBanners`。
    */
    killBannerPrefab?: Prefab | null;
    /**
     * 神器发动横栏 prefab；缺失 ⇒ 这一层表现整条跳过（伤害飘字照旧，不影响对局）。
     *
     * 全屏序列帧神器只给本地玩家播，其余席位靠这条横栏提示「谁 使用了神器 【什么】」，
     * 与击杀横栏同样**一条**在场、单例常驻不进对象池，见 `renderArtifactBanners`。
    */
    artifactBannerPrefab?: Prefab | null;
    /**
     * 全屏演出层（HUD 根节点）。
     *
     * 传说卡横幅弹在屏幕正中，所以不能挂 `mapLayer` —— 那是可滚动 `ScrollView` 的 content，
     * 横幅会跟着拖动跑、还会被 `view` 的 Mask 裁掉。挂在这里的子节点序末尾即「压在所有 HUD 之上」。
    */
    overlayLayer: Node;
    /**
     * 大招通报纵向队列的锚点（通常就是 HUD 左侧的玩家列表节点）。
     * 口径：「播报放在玩家名字的下方，往下依次排队不重叠，间隔 3px，超过 3 个时后面的不展示」。
     * 以这个节点的底边为起点往下排（见 `skillAnnounceAnchorLocal`）；拿不到 `UITransform` 用样式兜底。
     */
    skillAnnounceAnchor?: Node | null;
    /**
     * 本局携带神器的图标帧（`image/artifact/<pvpArtifact[].icon>`）。
     *
     * 中立资源点「神器充能」格显示它（而不是中文字）。缺失时那一格退回文字兜底。
     * 由 `ZCGameLoader` 预加载、随 `IZCGamePreparedResources` 一路传进来。
    */
    artifactIconFrame?: SpriteFrame | null;
    /**
     * 自选地图局中立资源格的占位图（`image/gameui/whh`，金色问号）。
     * `cityMode: 'select'` 时资源进游戏才随机 ⇒ 选点阶段一律盖问号，不让玩家提前看出是什么。
     * `null` ⇒ 退回「只显示地块图标」。
     */
    unknownResourceFrame?: SpriteFrame | null;
    neutralResourceFrames?: ReadonlyMap<string, SpriteFrame>;
    /**
     * 飞向 HUD 金币栏的那把金币贴图（`image/map-resource/coin_icon`）。
     *
     * 缺省 ⇒ 金币节点照建、曲线照跑，但 `Sprite` 没有 `spriteFrame` 屏上什么都不画
     * （不是"透明图"），只剩「+N」读数可见。排查「金币没动画」先看这个有没有加载到。
    */
    goldCoinFrame?: SpriteFrame | null;
    /** 区域气泡 prefab；由 ZCGameLoader 在自选模式加载，底图由 prefab 自身绑定。*/
    spawnRegionHintPrefab?: Prefab | null;
    /**
     * HUD 金币栏面板（`BottomInfoPanel/CoinPanel`）：金币粒子的目标挂点；缺省 ⇒ 不播金币飞行。
     * 必须是面板节点而非 `GoldLabel` / `coin` 子图标；绑错会让 `overlayLocalOf` 返回 `null`，金币事件静默跳过。
     */
    coinPanelNode?: Node | null;
    /** HUD 神器按钮（`BottomInfoPanel/ArtifactButton`）：神器飞行的目标挂点；缺省 ⇒ 不播神器飞行。*/
    artifactButtonNode?: Node | null;
    /** 场景装饰条目 prefab（`sizeMode=CUSTOM` + 不裁边烘在它身上）；缺失时只少一层表现。*/
    decorPrefab?: Prefab | null;
    /**
     * 单位出生特效 prefab（`units/effects/出生特效`：16 帧 @8fps = 2.0s，208×376 × `_lscale 0.4`）。
     * 缺失 ⇒ 单位照常出现，只少一层出生表现；时长从 clip 读（`spawnFxDuration`），改帧率不会提前消失。
     */
    spawnFxPrefab?: Prefab | null;
    /**
     * 单位阵亡特效 prefab（`units/effects/死亡特效`，13 帧 @12fps）。
     * 挂在阵亡单位自己的节点下（与出生特效同一套 `host` 范式），人物倒下时跟着走、不用另算坐标。
     * 缺失 ⇒ 阵亡退回「染灰 + alpha 190」。
     */
    deathFxPrefab?: Prefab | null;
    /**
     * 建筑被拆掉时的白烟雾爆炸（`units/effects/建筑死亡特效`，4 帧 @12fps）。
     * 建筑 HP 归零那一步地块直接转 `ruins`，快照看不出「刚被打掉」⇒ 模型发一次性 `buildingDestructions`。
     * 缺失 ⇒ 建筑照常变废墟，只少这团烟。
     */
    buildingDestroyFxPrefab?: Prefab | null;
    /**
     * 受击特效 prefab，按攻击方职业索引（`units/effects/受击特效/<职业>受击`）。
     * 挂在 `mapLayer` 而不是宿主节点：被打单位可能同帧被移除，挂宿主会让特效只闪半下。
     * 坐标每帧按 `hitFx.x/y` 写，不依赖宿主存活；`get(trait)` 拿不到就跳过，不猜默认职业。
     */
    hitFxPrefabs?: ReadonlyMap<ZCAttackTrait, Prefab>;
}

/**
 * 一个参与前后排序的「角色」：一个单位，或一整个野怪（身体 + 血条 + 集火按钮）。
 * 野怪必须成组：血条在头顶、y 更大，单独按 y 排会被判成「更远」先画，结果被身体盖住。
 * 组内层序恒为「身体 → 血条 → 按钮」。
 */
interface IZCCharacterSlot {
    tier: ZCCharacterTier;
    y: number;
    /** 稳定兜底用的 id：单位取 `unit.id`，野怪取 `-(hexId + 1)`（负数 ⇒ 同 y 时垫在单位之下）。*/
    id: number;
    /** 排在最下面的那个节点（单位根 / 野怪身体）。*/
    primary: Node | null;
    /** 紧随其后的同组节点（野怪的血条 / 按钮）；单位没有。*/
    extras: readonly Node[] | null;
}

/**
 * Small render-only ECS. Domain state stays in ZCGameModel; each visual object is
 * an entity composed from identity + scene-node + one prefab view component.
 * Systems reconcile the immutable model snapshot into those components.
*/
export class ZCGameRenderWorld {

    /** 阵营的稳定序号 —— 只用于共享轮廓的「内容探针」（把 `ZCFaction` 压成一个数字好比对）。 顺序变了会导致探针数值错位；追加新阵营时只许往后加。 */
    private static readonly FACTION_ORDER: readonly ZCFaction[] = ['neutral', ZCOwner.Player, ZCOwner.Enemy, ZCOwner.Enemy2, ZCOwner.Enemy3];
    private static readonly SWEEP_PULSE_STYLES = ZCGameRenderWorld.FACTION_ORDER.map(owner =>
        Array.from({ length: ZC_VICTORY_SWEEP_PULSE_LEVELS + 1 }, (_, level) => ({
            lineWidth: 7,
            color: zcTowardWhite(zcFactionColor(owner), 0.55 * level / ZC_VICTORY_SWEEP_PULSE_LEVELS),
        })));

    /**
     * 教学白边的两笔：外层宽而淡（模拟 2px 柔光）、内层 2.5px 实白。
     * 宽度合计约 5px、视觉核心线落在 2~3px，符合「2~3px 边缘发光」的要求；两笔都用
     * `OWNED_OUTLINE_INSET_SCALE`（0.98）内缩，与领地轮廓同一条边，不会看着偏移。
     *
     * 透明度全写死（255 / 64）：呼吸走节点的 `UIOpacity` 乘算，几何只在可占领集合变化时重画，
     * 否则每帧重建整片顶点缓冲。
     */
    private static readonly CLAIMABLE_TILE_GLOW_STYLE = { lineWidth: 5, color: new Color(255, 255, 255, 64) };
    private static readonly CLAIMABLE_TILE_CORE_STYLE = { lineWidth: 2.5, color: new Color(255, 255, 255, 255) };
    /**
     * 教学白边画布在「最外圈格心」之外还要多留的像素。
     *
     * `Graphics` 的 `UIRenderer` 按节点尺寸算包围盒，超出就被裁掉。一格半宽 61.5 + 5px 光晕 ≈ 67，
     * 留 96 够用且不会把画布撑得离谱。
     */
    private static readonly CLAIMABLE_TILE_CANVAS_PAD = 96;

    /** 触发传说卡出场横幅的品级。`rarityRank` 把 `gold` 排到档位 4（`rarityNameOfTier(4)` 叫「传说」）， 也是设计稿那四组横幅上写死的「传说卡牌」。 */
    private static readonly LEGEND_BANNER_TIER = 4;

    /**
     * `unitPosition` 的复用返回值：每帧每单位各用一次、用完即弃（视图不持有引用）。
     * 原先返回新对象（46 单位 × 60 帧 ≈ 2700 个/秒），会在 update 里造 GC 尖刺。
     */
    private static readonly UNIT_POSITION_SCRATCH = { x: 0, y: 0 };

    /** 每帧传给 `ZCUnitView.render` 的复用 presentation（与位置 scratch 同口径，见上）。 */
    private static readonly UNIT_PRESENTATION_SCRATCH: { -readonly [K in keyof ZCUnitPresentation]: ZCUnitPresentation[K] } = {
        unit: null as never,
        definition: null as never,
        x: 0,
        y: 0,
        now: 0,
    };

    private nextEntityId = 1;
    private readonly identity = new Map<number, ZCIdentityComponent>();
    private readonly scene = new Map<number, ZCSceneComponent>();
    private hexGroundGlowFrames: readonly SpriteFrame[];
    private hexPulseFrames: readonly SpriteFrame[];
    private artifactClaimBurstFrames: readonly SpriteFrame[];
    private readonly hexViews = new Map<number, ZCHexView>();
    private spawnRegionHintOverlay: ZCSpawnRegionHintOverlay | null = null;
    private spawnRegionHints: readonly IZCSpawnRegionHint[] = [];
    /**
     * 整盘共享的领地轮廓画布（`ZCGameBoard.prefab` 的 `OutlineLayer` 上的 `cc.Graphics`）。
     * 从「每格一个 Graphics」合并而来：`commitModel` 既不合批又是断批点，200 格实测 1228 DC；
     * 合并后上限 1 DC，地块底图也不再被切段。
     */
    private outlineGraphics: Graphics | null = null;
    /**
     * 中立资源图标专属的棋盘级图层（`ZCGameBoard.prefab` 的 `ResourceLayer`）。
     * 资源图标 128×128 比地块顶面 123×90 还大，压在格节点里伸进邻格的那段会被邻格整图切掉。
     * `null`（prefab 没这层）⇒ 不抬层、图标留在 `BuildingLayer`，表现退回旧样子但不崩。
     */
    private resourceLayer: Node | null = null;
    /**
     * 角色层：单位与野怪（连同血条、集火按钮）都挂在这一层，每帧按「层次 + 屏幕 y」重排。
     * 此前单位平铺在 `mapLayer`，顺序 = 出生先后 ⇒ 站得更靠下的角色可能反被盖住。
     * 层内只有角色，兄弟下标可直接当排序结果；位置贴在棋盘之后第一位，地面特效在 `+1`。
     */
    private characterLayer: Node | null = null;
    /**
     * 排序用的复用槽位（本帧前 `count` 个是有效的）。 
     * 复用理由：这条通道每帧都跑、单位数 ≈ 46 —— 每帧新建 46 个 `{tier, y, id}` 正是 AGENTS.md 禁止的「update 路径分配临时对象」。
     */
    private readonly characterOrderSlots: IZCCharacterSlot[] = [];
    /** 本帧参与排序的那一段（`sort` 只能排整段，所以单独摊一份引用视图；不新建对象）。*/
    private readonly characterOrderSort: IZCCharacterSlot[] = [];
    /** 上一帧排出来的 id 序列 + 每组节点数；与这一帧完全一致 ⇒ 一个 `setSiblingIndex` 都不写。*/
    private readonly characterOrderDrawn: number[] = [];
    /** 上一帧每个角色的主节点；`id` + 节点都相同才算「没变」（节点换了必须重排）。*/
    private readonly characterOrderDrawnNodes: (Node | null)[] = [];

    /**
     * 共享轮廓的「内容探针」与「上次已画快照」，两个复用数组做逐项比对。
     * `Graphics.clear()` + 重描会重建整盘渲染数据，而 `renderStatic` 每 0.15s 跑一次 —— 不比对就是白上传。
     */
    private readonly outlineProbe: number[] = [];
    private readonly outlineDrawn: number[] = [];
    private readonly unitViews = new Map<number, ZCUnitView>();
    /**
     * 一次性表现件（出生光柱 / 受击闪白 / 阵亡特效）统一由 `ZCEffectPool` 管理，不进 ECS。
     * 它们不来自快照、不参与同步，按时间轴回收即可；挂点差异与去重 / 回收判据都在池内。
     */
    private effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    private readonly effectPool: ZCEffectPool;
    /** 减速单位脚底的蓝色脚印粒子（整层一个 Graphics，见 `ZCSlowFootprintFx`）。*/
    private readonly slowFootprints: ZCSlowFootprintFx;
    private readonly effectViews = new Map<number, ZCCombatEffectView>();
    /** 导弹诊断5.：已经打印过首帧状态的实体（一条事件一行，跟着事件 id 走）。*/
    private readonly missileDiagFrameLogged = new Set<number>();
    /** 「这条技能特效路径一直没取到美术」已经警告过（一路径一条，避免每帧刷屏）。*/
    private readonly missingEffectArtWarned = new Set<string>();
    /**
     * 「这条技能特效路径还没取到美术」已经请求过按需补载（一路径一次）。
     * 必须与 `missingEffectArtWarned` 分开：请求要在第一次取不到时就发，告警要等补载该到货了才发。
     */
    private readonly missingEffectArtRequested = new Set<string>();
    /** 每条路径第一次取不到美术的时刻（战斗秒）；配合 {@link missingEffectArtWarned} 判超时。*/
    private readonly missingEffectArtSince = new Map<string, number>();
    private readonly floatTextViews = new Map<number, ZCFloatTextView>();
    private readonly cardRevealViews = new Map<number, ZCCardRevealView>();
    private readonly shownPlayerCardReveals = new Set<number>();
    private readonly legendBannerViews = new Map<number, ZCGameLegendBannerView>();
    /**
     * 野怪击杀横栏的单例常驻节点（非 ECS）。
     *
     * 同一时刻只可能有一条击杀横栏：`renderKillBanners` 每帧取 `monsterClaim` 里 id 最大的一条，
     * 没有就 `active = false` 留着节点 —— 与传说卡横幅的「按 id 池化」不同，这里没有可并存的第二份。
    */
    private killBannerNode: Node | null = null;
    private killBannerView: ZCGameKillBannerView | null = null;
    /**
     * 神器发动横栏的单例常驻节点（非 ECS）。
     *
     * 与击杀横栏同一取舍：同一时刻只画最新一条，没有可并存的第二份 ⇒ 不进对象池，
     * 没通报时只 `active = false` 留着节点，省一次实例化。
    */
    private artifactBannerNode: Node | null = null;
    private artifactBannerView: ZCGameArtifactBannerView | null = null;
    /**
     * 大招通报的节点，按通报 id 一对一。 
     * 不进对象池：一局最多 8 次、每次结构都随卡面/技能名变，池化反而要额外重置三层节点； 节点随通报过期就地销毁，天然不会跨局残留。
     */
    private readonly skillAnnounceNodes = new Map<number, IZCSkillAnnounceNode>();
    /** 本帧仍有效的通报 id（复用容器，避免每帧新建 Set）。*/
    private readonly skillAnnounceLive = new Set<number>();
    /** 写透明度复用的颜色实例（每帧新建 `Color` 属于 update 路径分配）。*/
    private readonly skillAnnounceTint = new Color(255, 255, 255, 255);
    private readonly hexEntityBySource = new Map<number, number>();
    /** 静态帧复用的边界掩码容器；`buildTerritoryBoundaryMasks` 支持 out。*/
    private readonly boundaryMasks = new Map<number, number>();
    /** 有中立特性表现的格状态；静态帧重建，动态帧只遍历这几十格。*/
    private readonly neutralFeatureHexStates = new Map<number, DeepReadonly<ZCHexState>>();
    private neutralFeatureSetReady = false;
    /** 静态帧复用的地块渲染入参对象，避免每格每次静态刷新都新建 9 字段对象。*/
    private readonly hexRenderArgs: {
        state: DeepReadonly<ZCHexState>;
        canDevelop: boolean;
        canBuildTower: boolean;
        towerUnlockOwner: ZCFaction | null;
        playerGold: number;
        cooldown: Readonly<ZCBuildingCooldownState> | null;
        now: number;
        hideNeutralResourceLabel: boolean;
        boundaryMask: number;
        activation: Readonly<ZCHexActivation> | null;
        developPulseStartedAt: number | null;
        captainRespawn: Readonly<ZCCaptainRespawn> | null;
    } = {
        state: null as unknown as DeepReadonly<ZCHexState>,
        canDevelop: false,
        canBuildTower: false,
        towerUnlockOwner: null,
        playerGold: 0,
        cooldown: null,
        now: 0,
        hideNeutralResourceLabel: false,
        boundaryMask: 0,
        activation: null,
        developPulseStartedAt: null,
        captainRespawn: null,
    };
    private readonly unitEntityBySource = new Map<number, number>();
    private readonly effectEntityBySource = new Map<number, number>();
    private readonly floatTextEntityBySource = new Map<number, number>();
    private readonly cardRevealEntityBySource = new Map<number, number>();
    private readonly legendBannerEntityBySource = new Map<number, number>();
    /**
     * 中立资源获取特效（格心喷发金币 / 神器飞向神器按钮）。
     * 与飘字同型：按事件 id 对齐、新增即建、过期即销毁；只对玩家领取播。
     * 挂在 `overlayLayer` 下，坐标由渲染层换算；缺帧时特效类内部静默跳过。
     */
    private readonly neutralRewardFx: ZCNeutralRewardFx;
    /** 棋盘上的纯表现装饰节点；不属于 ECS，销毁时显式清理。*/
    private readonly decorNodes: Node[] = [];
    /**
     * 被提升到棋盘 overlay 层的挂件节点（建筑剪影 / 血条 / 冷却圈）。
     *
     * `setParent` 到 `BuildingOverlay` / `CooldownOverlay` 之后它们脱离地块节点子树，
     * `destroy()` 里遍历 `this.scene` 收不到 —— 这里显式登记，销毁时一并摘掉（见 `destroy`）。
    */
    private readonly reparentedNodes: Node[] = [];
    private readonly pool = new ZCNodePool<Node>();
    private readonly pooledEntityKeys = new Map<number, string>();
    private readonly unitIds = new Set<number>();
    /** 本帧「悬空施法」单位 → 屏上抬升高度（源：地面区域的 `casterLiftPx`）。每帧重建。*/
    private readonly castLiftByUnit = new Map<number, number>();
    private readonly effectIds = new Set<number>();
    private readonly effectStates: Array<Readonly<ZCCombatEvent> | Readonly<ZCProjectileState>> = [];
    private readonly floatIds = new Set<number>();
    private readonly cardRevealIds = new Set<number>();
    private readonly legendBannerIds = new Set<number>();
    /**
     * 正在播「生成单位抖动」的建筑格（hexId 集合）。队列通常为空 ⇒ 每帧只多一次长度判断。
     *
     * 抖动状态本身存在 `ZCHexView` 上（起点 + 因子），这里只维护「哪些格子还要每帧推」。
     * 建筑产兵时由 `renderUnitEntity` 入队，播完（`advanceBuildingShake` 返回 false）出队。
    */
    private readonly buildingShakeHexes = new Set<number>();
    /**
     * 正在播「新点亮邻格生成动画」的格子（hexId 集合，平时为空）。
     * 与 `buildingShakeHexes` 同一套：状态存在 `ZCHexView` 上，渲染世界只维护「哪些格子还要每帧推」。
     */
    private readonly developableSpawnHexes = new Set<number>();
    /**
     * 血条正在播「扣血白条」的地块（hexId 集合，平时为空）。
     * 白条只活 0.13s，而 `renderHexSystem` 是 0.15s 节流 ⇒ 必须在静态刷新时登记、每帧推进、播完出队。
     * 单位条不进这个集合：`ZCUnitView.renderHealthBar` 本来就每帧调。
     */
    private readonly healthBarTrailHexes = new Set<number>();
    /**
     * 价格数字正在弹跳的地块（hexId 集合，平时为空）。
     * 弹跳只有 `ZC_HEX_PRICE_PULSE_SECONDS`(0.26s)，`renderHexSystem` 又是 0.15s 节流
     * ⇒ 与血条白条同一套：静态刷新时登记、每帧推进、播完出队。
     */
    private readonly pricePulseHexes = new Set<number>();

    /**
     * 兵种 id → idle 立绘缓存，传说横幅回退链用（`resolveLegendArt` / `resolveUnitFrame`）。
     * 惰性填充：视图测试会用桩 options 直接构造，构造期遍历 `unitVisualPrefabs` 会在桩上抛错。
     */
    private readonly unitFrames = new Map<string, SpriteFrame>();
    private map: readonly ZCHexConfig[] = [];
    /** 本局各资源点抽中的资源项（`hexId → itemId`）；建视图时按格取兵团骨骼用。*/
    private resourceItemByHex = new Map<number, number>();
    /** The spawn-confirm button is borrowed from the HUD; ZCGame owns its lifecycle.*/
    private spawnConfirmButton: Node | null = null;
    /** 城墙每格六条边的几何（按 hexId 缓存，随地图固定）。*/
    private readonly wallGeometry = new ZCWallGeometry();
    /** 墙砖渲染器：节点池、材质帧槽、全盘 y 排序、接缝编码全部内聚于此（墙砖不进 ECS scene）。*/
    private readonly wallRenderer: ZCWallRenderer;
    /** 本局各席位主角皮肤 id（由 `setCaptainSkins` 注入，用于选骨骼与玩家复活头像）。*/
    private readonly ownerCaptainSkins = new Map<ZCOwner, number>();
    private playerCaptainRespawnHeadFrame: SpriteFrame | null = null;
    private readonly unitInterpolator = new ZCUnitRenderInterpolator();
    /**
     * 结算扫场动画模块。纯表现层，不回写模型。
     * 步号表按「离起点那一侧隔了几行」分层、整行共用一个步号（我方从下往上 /
     * 其他玩家从上往下），每铺到一格就把那格的 `ZCHexView.sweepOwner` 设成胜利方；
     * 铺满前再从起点推回去、把深饱和色回正成阵营当前色（row8）。
    */
    private readonly sweep: ZCVictorySweep;
    /** 开局「归属扩散」波：主城 + 周围邻格的底色从中立观感逐个换成归属色。 纯表现层，不回写模型 —— 归属在开局那一刻就已经分配好了，这里只决定它何时显示。 */
    private readonly claimWave: ZCClaimWave;
    /**
     * 开局「点击金矿」提示的共享画布：惰性建在棋盘最上层 `CooldownOverlay`，整局复用一份。
     * 不能画在格子的 `TerritoryOutline` 上（同层会被邻格底色与建筑盖掉半圈）。
     * 挂最后一层 ⇒ 压在所有地块、城墙、资源图标、建筑与冷却环之上。
     */
    private hintOutlineNode: Node | null = null;
    private hintOutlineGraphics: Graphics | null = null;
    /**
     * 上一次写进提示画布的**脉冲值**（`-1` = 画布空着 / 已收掉）；2% 死区靠它挡噪声，`Graphics` 上读不到。
     * `0` 是合法的谷值（画布仍画一圈底线），所以"收掉"必须用 `-1` 这个哨兵，不能拿 0 当关。
     */
    private hintOutlinePulse = -1;
    /**
     * 提示目标的 hexId（`null` = 还没找到 / 已经收手）。
     *
 * 起提示要一直呼吸到金矿被点，所以"每帧全盘 find 金矿"不能再用：
     * 找到一次就缓存 id，之后每帧只查这一格还值不值得提示（`hexesById` 一跳）。
    */
    private hintTargetHexId: number | null = null;
    /** 缓存的目标属于哪一类（地块 / 资源点）—— 判"还值不值得提示"的判据依赖它。*/
    private hintTargetKind: ZCHintTargetKind = ZCHintTargetKind.Tile;
    /**
     * 提示通道是否已经收工（目标被点掉 / 对局结束 / 换局复位）。
     * 收工后整条通道直接返回：`renderDynamic` 每帧都跑，不结账就是整局白扫。
     * 「这一刻还没找到目标」不能结账：开局头几帧目标格 `canDevelop` 还没翻成 true。
     */
    private hintOutlineSettled = false;
    /**
     * 新手引导 4-4「点击地块抽取卡牌」的全盘白边：独立画布 + 独立 `UIOpacity`。
     *
     * 为什么不跟 `ZCHintOutline` 共用一块画布：金矿提示（开局）与这一步可能同时在场，
     * 而那块画布的位置要跟着「唯一目标格心」走；这里要同时套住全盘几十个格心 ⇒ 画布固定在
     * 棋盘原点上、直接按棋盘局部坐标画（与共享轮廓同一套 `mapToViewX/Y`）。
     */
    private claimableTileHighlightNode: Node | null = null;
    private claimableTileHighlightGraphics: Graphics | null = null;
    private claimableTileHighlightOpacity: UIOpacity | null = null;
    /** 是否处于「全盘空地呼吸」状态（由引导步 4-4 驱动，见 `setClaimableTileHighlight`）。*/
    private claimableTileHighlightOn = false;
    /** 呼吸起点（真实毫秒）。对局时钟在 4-3 / 4-4 冻结，不能拿 `elapsedSeconds` 当时基。*/
    private claimableTileHighlightStartedAt = 0;
    /** 本帧要圈的空地格心棋盘局部坐标（扁平 `[x, y, ...]`），缓冲复用，`update` 路径不分配。*/
    private readonly claimableTilePoints: number[] = [];
    /** 上一次真正画进画布的坐标；集合与坐标都没变就不重画几何。*/
    private readonly claimableTileDrawnPoints: number[] = [];
    /** 整体外轮廓（放大副本）材质；所有非己方 Spine 共用一份，靠顶点色区分阵营。*/
    private readonly unitOutlineCopyMaterial: Material | null;

    /** 新事件每次 acquire 都重新 initialize，已池化的通用壳也会使用最新专属 Prefab。*/
    applyDeferredArt(art: IZCDeferredBattleArt): void {
        //   后补美术是补丁：`art.effectVisualPrefabs` 从空 Map 起步、逐个 job 往里加。
        //  原来这里是 `= art.effectVisualPrefabs` 直接替换 ⇒ 第一个 job（翻格脉冲，不带 prefab）
        //  一回来就把首帧已加载的技能特效 prefab 全冲掉，之后靠后续 job 慢慢补。
        //  与 `ZCEffectPool.setArt` 同一口径：只加不降级。
        if (art.effectVisualPrefabs.size) {
            const prefabs = new Map(this.effectVisualPrefabs);
            for (const [path, prefab] of art.effectVisualPrefabs) prefabs.set(path, prefab);
            this.effectVisualPrefabs = prefabs;
        }
        this.effectPool.setArt(art);
        if (art.hexGroundGlowFrames && art.hexGroundGlowFrames !== this.hexGroundGlowFrames) {
            this.hexGroundGlowFrames = art.hexGroundGlowFrames;
            for (const view of this.hexViews.values()) view.setGroundGlowFrames(art.hexGroundGlowFrames);
        }
        if (art.hexPulseFrames && art.hexPulseFrames !== this.hexPulseFrames) {
            this.hexPulseFrames = art.hexPulseFrames;
            for (const view of this.hexViews.values()) view.setHexPulseFrames(art.hexPulseFrames);
        }
        if (art.artifactClaimBurstFrames && art.artifactClaimBurstFrames !== this.artifactClaimBurstFrames) {
            this.artifactClaimBurstFrames = art.artifactClaimBurstFrames;
            this.neutralRewardFx.setBurstFrames(art.artifactClaimBurstFrames);
        }
    }

    constructor(private readonly options: ZCRenderWorldOptions) {
        this.effectVisualPrefabs = options.effectVisualPrefabs ?? new Map();
        this.hexGroundGlowFrames = options.hexGroundGlowFrames ?? [];
        this.hexPulseFrames = options.hexPulseFrames ?? [];
        this.artifactClaimBurstFrames = options.artifactClaimBurstFrames ?? [];
        const effect = options.unitOutlineCopyEffect;
        if (effect) {
            const material = new Material();
            material.initialize({ effectAsset: effect });
            this.unitOutlineCopyMaterial = material;
        } else {
            this.unitOutlineCopyMaterial = null;
        }
        this.sweep = new ZCVictorySweep(this.hexViews, this.hexEntityBySource);
        this.claimWave = new ZCClaimWave({
            hexViews: this.hexViews,
            hexEntityBySource: this.hexEntityBySource,
        });
        this.effectPool = new ZCEffectPool({
            pool: this.pool,
            mapLayer: options.mapLayer,
            spawnFxPrefab: options.spawnFxPrefab ?? null,
            deathFxPrefab: options.deathFxPrefab ?? null,
            buildingDestroyFxPrefab: options.buildingDestroyFxPrefab ?? null,
            hitFxPrefabs: options.hitFxPrefabs ?? new Map(),
            allowGenericHitFx: options.allowGenericEffects,
            mapToViewX,
            mapToViewY,
        });
        //  画布要插到「棋盘之后、角色之下」，所以层序得知道 board 是谁；节点本身懒建
        //  （第一枚脚印出现时才建），本局一次都没减速就一个节点都不多。
        this.slowFootprints = new ZCSlowFootprintFx({
            mapLayer: options.mapLayer,
            board: options.board,
        });
        this.wallRenderer = new ZCWallRenderer({
            wallGeometry: this.wallGeometry,
            wallLayer: options.wallLayer,
            frames: options.buildingFrames ?? new Map(),
        });
        // 中立资源飞行特效挂 HUD 根（全屏演出层）：金币栏 / 神器按钮的坐标才能和格子
        // 世界坐标混算。缺帧 / 缺目标节点 ⇒ 特效类内部静默跳过，不影响对局。
        this.neutralRewardFx = new ZCNeutralRewardFx(
            options.overlayLayer ?? null,
            options.goldCoinFrame ?? null,
            options.artifactIconFrame ?? null,
            // 神器领取的格心蓝色爆炸（18 帧序列帧）；缺帧 ⇒ 只剩神器图标飞行那一条。
            options.artifactClaimBurstFrames ?? [],
        );
    }

    /** 选点阶段传 ZCMatchMap（无 model），按 select 地图的 playable 格建实体； 正式战斗传入明确的地图配置，按该 map 建实体。 */
    setWallSkins(ownerWallIds: ZCMatchConfig['ownerWallIds']): void {
        this.wallRenderer.setWallSkins(ownerWallIds);
    }

    /** 注入各席位主角皮肤（`CmdBattleUnitInfo.skinId`）；同时刷新我方基地复活头像帧。*/
    setCaptainSkins(ownerCaptains: ZCMatchConfig['ownerCaptains']): void {
        this.ownerCaptainSkins.clear();
        if (ownerCaptains) {
            for (const owner of ZC_OWNER_ORDER) {
                const entry = ownerCaptains[owner];
                if (entry?.enabled && entry.skinId) this.ownerCaptainSkins.set(owner, entry.skinId);
            }
        }
        const playerSkinId = this.ownerCaptainSkins.get(ZCOwner.Player);
        const headFrame = playerSkinId !== undefined
            ? (this.options.captainRespawnHeadFrames?.get(playerSkinId) ?? null)
            : null;
        this.playerCaptainRespawnHeadFrame = headFrame;
        for (const view of this.hexViews.values()) {
            view.setCaptainRespawnHeadFrame(headFrame);
        }
    }

    initialize(mapConfig: ZCMatchMap): void {
        this.clearSpawnRegionHints();
        // 换局 / 换图后选点缓存键必须失效，否则新一局的首次整盘渲染会被上一局的键挡掉。
        this.spawnRenderSelection = null;
        this.spawnRenderRevision = -1;
        // 兵种帧一次算好：`unitVisualPrefabs` 整局不变 ⇒ 下面 `resolveUnitFrame` 必然命中，不必再判缓存。
        //  prefab 里没有 `Sprite.spriteFrame` 的兵种查不到（保持和以前一样返回 null）。
        for (const [unitId, prefab] of this.options.unitVisualPrefabs) {
            if (!prefab || !prefab.data) continue;
            const sprite = prefab.data.getComponentInChildren(Sprite);
            const frame = sprite ? sprite.spriteFrame : null;
            if (frame) this.unitFrames.set(unitId, frame);
        }
        const map = mapConfig;
        this.wallRenderer.invalidate();
        this.map = map.hexes;
        // 资源点抽签结果整局不变（开局 `resolveZCMapResources` 冻结一次），这里转成 map 方便按格取。
        this.resourceItemByHex = new Map((map.resolvedResources ?? []).map((entry) => [entry.hexId, entry.itemId]));
        // 地图可能换局，几何缓存跟着底图一起重置。
        this.wallGeometry.setMap(this.map);
        const rows = mapConfig.rows ?? this.map.reduce((maximum, hex) => Math.max(maximum, hex.row + 1), 0);
        const columns = mapConfig.columns ?? this.map.reduce((maximum, hex) => Math.max(maximum, hex.column + 1), 0);
        const layout = buildHexGridLayout(rows, columns);
        const firstHex = this.map[0];
        const firstPoint = firstHex ? layout.points.get(firstHex.id) : undefined;
        // 对局逻辑坐标为兼容旧快照保留取整；整个棋盘只差一个固定原点偏移。
        const originX = firstHex && firstPoint ? mapToViewX(firstHex.x) - firstPoint.x : 0;
        const originY = firstHex && firstPoint ? mapToViewY(firstHex.y) - firstPoint.y : 0;
        // 图层结构（水面 / 地块 / 装饰 / 建筑 / 状态条）声明在 `ZCGameBoard.prefab` 里，这里只按名取引用。
        // 层序 = prefab 的子节点顺序 —— 原来那套 `setSiblingIndex` 现算有个隐藏错位：
        // `decorSlotIndex = 地块数 + 1` 没算上 wallLayer 占掉的那个位置，装饰层实际被插到了
        // 最后一个地块之前（本意是「地块之上、建筑之下」）。声明在 prefab 里就没有这种算术。
        const water = this.boardLayer('MapWater');
        const hexLayer = this.boardLayer('HexLayer');
        // 共享轮廓层（整盘一个 `cc.Graphics`，见 `ZCOutlineLayer`）。
        //  prefab 上必须挂 `cc.Graphics`：不挂则整层零报错地什么都不画。
        this.outlineGraphics = this.boardLayer('OutlineLayer').getComponent(Graphics) ?? null;
        const outlineLayer = this.boardLayer('OutlineLayer');
 // 中立资源图标层。不带 `!` 断言：棋盘 prefab 万一还没补这一层，
        // 退化成「图标留在格节点里」就行 —— 表现为图标仍会被邻格切，但不该整局开不起来。
        this.resourceLayer = this.options.board.getChildByName('ResourceLayer') ?? null;
        // 角色层（单位 + 野怪一起排序，见 `characterLayer`）：建完棋盘就先立起来，
        // 下面逐个地块视图注入引用 —— 野怪的身体 / 血条 / 集火按钮要在开打前就能搬进来。
        const characterLayer = this.ensureCharacterLayer();
        water.setPosition(originX, originY, 0);
        water.getComponent(UITransform).setContentSize(layout.width, layout.height);
        // 2.5D 地块有侧壁，渲染顺序须由共享布局给出；y 小的格子后画。
        const placedById = new Map<number, ZCPlacedHex>();
        for (const config of this.map) {
            if (!config.playable) continue;
            const point = layout.points.get(config.id);
            if (!point) throw new Error(`[ZCGameRenderWorld] 地图格 ${config.id} 超出 ${rows}×${columns} 布局`);
            const node = instantiate(this.options.hexPrefab);
            node.setParent(hexLayer);
            node.layer = hexLayer.layer;
            const viewX = point.x + originX;
            const viewY = point.y + originY;
            node.setPosition(new Vec3(viewX, viewY, 0));
            node.setScale(Vec3.ONE);
            node.name = `Hex_${config.id}`;
            // 视图组件与它的 @property 都在 ZCGameHex.prefab 上绑好了 —— 不再 `|| addComponent` 兜底：
            // 那个分支永远走不到，真掉组件时反而会悄悄补一个空视图（Inspector 引用全 null，表现全无）。
            const view = node.getComponent(ZCHexView);
            //  点击只派发意图（带 `hexId`），处理方由控制器订阅 —— 渲染世界不再收上层回调。
            view.initialize(() => EventMgr.instance.emit(ZCGameUiEvent.HexClick, config.id), config.id);
            view.monsterFocusButton.node.active = false;
            view.setMonsterGround(null);
            // 建筑专属外观解析整局不变，新建视图时喂一次（与 unit frame resolver 同口径）。
            view.setBuildingFrameResolver((cardId, building, owner, towerId) => this.resolveBuildingFrame(cardId, building, owner, towerId));
            // 抬升动效要临时挂到「所有层之上」= 棋盘根节点的末位（见 `ZCHexView.setRaised`）；
            // 引用整局不变，建视图时喂一次。
            view.setActivationLayer(this.options.board);
            // 中立资源图标要抬到棋盘级资源层：地块整图互相重叠，留在格节点里会被邻格
            // 沿格边线切掉（见 `ZCGameBoard.prefab` 的 `ResourceLayer` 与 `ZCHexView.setResourceIconRaised`）。
            // 引用整局不变，建视图时喂一次。
            view.setResourceIconLayer(this.resourceLayer);
            // 角色层同理整局不变：野怪要跟单位一起按 y 排序，就必须能搬进同一个父节点。
            view.setCharacterLayer(characterLayer);
            // 地面光斑的序列帧（抬升期点亮）。取不到时降级为「不画光」。
 // 地块收场已改成「原地缩到最小」，不再压扁 ⇒ 不再注入
            // `shaders/hex-flip` 那份透视材质（领地地图的翻格仍自带一份）。
            view.setGroundGlowFrames(this.hexGroundGlowFrames);
            // 脉冲段的序列帧：中间层播，按地块类型染色（兵营蓝紫 / 金矿绿）。
            // 5 帧的放大与淡出都烘焙在图里，视图只换帧 —— 不再需要专用材质。
            // 取不到时降级为「只缩没」，不等于整段表现失效。
            view.setHexPulseFrames(this.hexPulseFrames);
            // 废墟外观同理兜底 fx（prefab 已绑则不覆盖）。
            view.ensureRuinsFrame(this.options.buildingFrames);
            // 中立资源点「神器充能」格显示玩家携带的那件神器：整局一张，逐个视图喂同一份。
            view.setArtifactChargeFrame(this.options.artifactIconFrame ?? null);
            // 自选地图局的中立资源格盖问号（资源进游戏才随机，别剧透）。非自选局视图根本不会
            // 用这张帧（`hideNeutralResourceLabel` 为假），喂进去也无副作用。
            view.setUnknownResourceFrame(this.options.unknownResourceFrame ?? null);
            view.setNeutralResourceFrames(this.options.neutralResourceFrames ?? null);
            view.setCaptainRespawnHeadFrame(this.playerCaptainRespawnHeadFrame);
            // 兵团资源点（表现键 `unit_cap`）按组合项站 N 个中立待机兵：卡 id + 数量来自
            // 该格抽中的资源项（`neutralResourceGroup`），所以逐格喂、不能共用一份。
            this.injectResourceUnits(view, config.id);
            const entityId = this.createEntity(ZCRenderEntityKind.Hex, config.id, node);
            this.hexViews.set(entityId, view);
            this.hexEntityBySource.set(config.id, entityId);
            placedById.set(config.id, { hexId: config.id, x: viewX, y: viewY, view, node });
        }
        for (const [originId, itemId] of this.resourceItemByHex) {
            const item = neutralResourceItemOf(itemId);
            if (!item || !item.territoryIcon) continue;
            const resourceFrames = this.options.neutralResourceFrames;
            const ground = resourceFrames ? resourceFrames.get(item.territoryIcon) : undefined;
            if (!ground) throw new Error(`野怪领地地表未加载：${item.territoryIcon}`);
            for (const [id, placed] of placedById) {
                if (hexGridDistance(mapConfig.hexes[originId], mapConfig.hexes[id]) <= item.feature.wakeRange) placed.view.setMonsterGround(ground);
            }
        }
        // 只重排 HexLayer 内的地块；棋盘图层顺序仍由 ZCGameBoard.prefab 声明。
        const placed = layout.paintOrder.flatMap((id) => {
            const item = placedById.get(id);
            return item ? [item] : [];
        });
        for (let index = 0; index < placed.length; index += 1) {
            placed[index].node.setSiblingIndex(index);
        }
        // 城墙砖层（`ZCGameWallLayer.prefab` 的实例，由 `ZCGame` 交进来）夹在轮廓层之上、
        // 装饰与建筑之下：墙线要压过地块底图与领地轮廓，但建筑要压过墙线。
        //
        //  锚点必须是 `OutlineLayer` 而不是 `HexLayer`：`OutlineLayer` 是共享轮廓的 Graphics
 // （加在 HexLayer 之后）。按 `HexLayer + 1` 插会把城墙塞到轮廓之下 ——
        // 墙砖压在轮廓线上，视觉上像"轮廓从墙里穿出来"。锚点跟着"地块之上最靠下的那层"走。
        this.options.wallLayer.setParent(this.options.board);
        this.options.wallLayer.setSiblingIndex(outlineLayer.getSiblingIndex() + 1);
        //  上面这一插会把后面的层整体后移一位：`ResourceLayer` 于是从「轮廓之后」变成
        // 「墙线之后」⇒ 资源图标压得过墙砖。这是有意的 —— 图标是内容标记，
        // 被墙线切一半比压住墙线难看得多；别为了「墙永远最上」把锚点改成 `ResourceLayer + 1`。
        this.attachBuildingOverlay(placed, this.boardLayer('BuildingOverlay'));
        this.attachCooldownOverlay(placed, this.boardLayer('CooldownOverlay'));
        this.cacheSpawnRegionHints(mapConfig);
        // 提示通道是每局一次的：换局后重新找一次金矿（提示要一直呼吸到被点，没有窗口），
        // 上一局挂过的格（视图可能已经随地图重建销毁）也要松手。
        this.hintTargetHexId = null;
        this.hintTargetKind = ZCHintTargetKind.Tile;
        this.hintOutlineSettled = false;
        // 换局把提示画布收干净（画布本身挂在棋盘最上层、跨局复用，只清内容不复建）。
        this.hintOutlinePulse = -1;
        if (this.hintOutlineGraphics) {
            this.hintOutlineGraphics.clear();
            this.hintOutlineGraphics.enabled = false;
        }
    }

    /** 按名取 `ZCGameBoard.prefab` 里声明的图层 —— 结构在那里，代码不自己拼层。*/
    private boardLayer(name: string): Node {
        return this.options.board.getChildByName(name);
    }

    /**
     * 把建筑剪影从地块节点里提升到独立一层（`ZCGameBoard` 的 `BuildingOverlay`）：
     * 地块底图按地图顺序绘制、城墙整体压在地块之上，建筑再抬一层才不会让相邻格的墙线
     * 切过主城、矿场、兵营或防御塔。层本身来自 prefab，这里只搬节点。
    */
    private attachBuildingOverlay(
        placed: ReadonlyArray<ZCPlacedHex>,
        overlay: Node,
    ): void {
        // 换图 / 重建会重跑本方法；先清掉旧登记（attachCooldownOverlay 紧接着追加，不重复清）。
        this.reparentedNodes.length = 0;
        for (const { x, y, view } of placed) {
            const building = view.buildingSprite ? view.buildingSprite.node : null;
            if (!building) continue;
            // 直读 position 字段而不是 clone()：只取一次、不持有引用，无需分配临时 Vec3。
            const offset = building.position;
            const offsetX = offset.x;
            const offsetY = offset.y;
            const offsetZ = offset.z;
            building.setParent(overlay);
            building.setPosition(x + offsetX, y + offsetY, offsetZ);
            this.reparentedNodes.push(building);
        }
    }

    /** 同理把生命条与冷却圈抬到最上层（`CooldownOverlay`），高于城墙及建筑本体。*/
    private attachCooldownOverlay(
        placed: ReadonlyArray<ZCPlacedHex>,
        overlay: Node,
    ): void {
        for (const { x, y, view } of placed) {
            const focus = view.monsterFocusButton ? view.monsterFocusButton.node : null;
            if (!focus) continue;
            const offset = focus.position;
            const offsetY = offset.y;
            focus.setParent(overlay);
            focus.setPosition(x, y + offsetY, 0);
            this.reparentedNodes.push(focus);
        }
        for (const { x, y, view } of placed) {
            const health = view.healthBar ? view.healthBar.node : null;
            if (!health) continue;
            const offset = health.position;
            const offsetX = offset.x;
            const offsetY = offset.y;
            const offsetZ = offset.z;
            health.setParent(overlay);
            health.setPosition(x + offsetX, y + offsetY, offsetZ);
            this.reparentedNodes.push(health);
        }
        for (const { x, y, view } of placed) {
            const cooldown = view.cooldownBar ? view.cooldownBar.node : null;
            if (!cooldown) continue;
            const offset = cooldown.position;
            const offsetX = offset.x;
            const offsetY = offset.y;
            const offsetZ = offset.z;
            cooldown.setParent(overlay);
            cooldown.setPosition(x + offsetX, y + offsetY, offsetZ);
            this.reparentedNodes.push(cooldown);
        }
        // 主角复活徽标要压过「棋盘」和「角色」两层：
        //  ① 留在格节点里 ⇒ 邻格（`paintOrder` 更靠后）沿格边切掉半个头像，装饰 / 建筑 /
        //     血条这几层更是整层压过来；
        //  ② 只搬进 `CooldownOverlay` 还不够 —— 角色层（单位 / 野怪）整层排在棋盘**之后**，
        //     站在基地上的主角会把它盖住（用户实测：「复活的角色 UI 没在最上层」）。
        // 所以直接挂角色层，末位排序交给 `ZCHexView.raiseRespawnBadge`（每帧在
        // `renderCharacterOrder` 之后顶一次：那一拍才知道单位都排到哪了）。
        const badgeLayer = this.characterLayer && this.characterLayer.isValid ? this.characterLayer : overlay;
        for (const { x, y, view } of placed) {
            const badge = view.respawnBadge;
            if (!badge || !badge.isValid) continue;
            // 已经在本层就别再搬：位置已是棋盘坐标，再加一次 (x, y) 会一局一局往外漂。
            // 但登记照做 —— `attachBuildingOverlay` 每次重建都会清空这份名单，
            // 漏登记的话 destroy 就摘不掉它。
            if (badge.parent !== badgeLayer) {
                const offset = badge.position;
                const localX = offset.x;
                const localY = offset.y;
                badge.setParent(badgeLayer);
                badge.setPosition(x + localX, y + localY, 0);
            }
            this.reparentedNodes.push(badge);
        }
    }

    /** 将自由装饰铺到 prefab 的常驻 `DecorLayer`。调用方提供帧；重复调用会先清空旧节点。 */
    installDecor(
        placements: readonly ZCDecorPlacement[],
        frames: ReadonlyMap<string, SpriteFrame>,
    ): void {
        this.clearDecor();
        if (!placements.length) return;
        const decorPrefab = this.options.decorPrefab;
        if (!decorPrefab) return;
        const layer = this.boardLayer('DecorLayer');
        for (const item of placements) {
            const frame = frames.get(item.art);
            if (!frame) continue;
            const node = instantiate(decorPrefab);
            node.name = `Decor_${item.id}`;
            // prefab 里的 layer 是 UI_2D，这里跟承接层对齐（两者本应一致，防手改走偏）。
            node.layer = layer.layer;
            node.setParent(layer);
            node.setPosition(item.x, item.y, 0);
            node.setRotationFromEuler(0, 0, item.rotation ?? 0);
            node.setScale(item.flipX ? -1 : 1, item.flipY ? -1 : 1, 1);
            // 尺寸由 UITransform 定死。与地图编辑器 `<image preserveAspectRatio="xMidYMid meet">`
            // 同口径：在 `item.width × item.height` 框内等比缩放进框，而不是 CUSTOM 拉伸 ——
            // 宽高比与图原始比例不一致时（旧数据、非等比手动缩放），拉伸会让游戏里变形、
            // 编辑器预览却正常。宽高等于原图时 fit = 1，正好 1:1。配它的 `sizeMode = CUSTOM`
            // 也烘在 prefab 里：默认的 TRIMMED 会按 SpriteFrame 自己重算尺寸，把这个 fit 吃掉。
            node.getComponent(Sprite).spriteFrame = frame;
            const transform = node.getComponent(UITransform);
            const original = frame.originalSize;
            if (original && original.width > 0 && original.height > 0) {
                const fit = Math.min(item.width / original.width, item.height / original.height);
                transform.setContentSize(original.width * fit, original.height * fit);
            } else {
                transform.setContentSize(item.width, item.height);
            }
            this.decorNodes.push(node);
        }
    }

    /** 摘掉棋盘上的装饰。重开局 / 退出对局 / 换地图都必须调，否则上一张图的装饰留在棋盘上。*/
    clearDecor(): void {
        for (const node of this.decorNodes) {
            if (node.isValid) node.destroy();
        }
        this.decorNodes.length = 0;
    }

    render(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        this.renderStatic(frame);
        this.renderDynamic(frame, events);
    }

    /** 自选出生点阶段的棋盘表现；该阶段尚未创建 ZCGameModel。*/
    renderSpawnSelection(selection: ZCSpawnSelection, hintsVisible: boolean): void {
        // 整盘重算只在「选点状态变化 / 提示开关 / 缩放」时执行：`revision` 覆盖落点、确认、
        // AI 自动确认与阶段结束（`isPlacing` 转 false），倒计时文案仍由 HUD 自己逐帧刷。
        const mapScale = Math.abs(this.options.mapLayer.scale.x) || 1;
        if (this.spawnRenderSelection === selection
            && this.spawnRenderRevision === selection.revision
            && this.spawnRenderHints === hintsVisible
            && this.spawnRenderScale === mapScale) {
            return;
        }
        this.spawnRenderSelection = selection;
        this.spawnRenderRevision = selection.revision;
        this.spawnRenderHints = hintsVisible;
        this.spawnRenderScale = mapScale;

        const snapshot = selection.snapshot;
        const selectedByHex = this.spawnSelectedByHex;
        selectedByHex.clear();
        for (const owner of ZC_OWNER_ORDER) {
            const state = snapshot.selections[owner];
            if (!state || state.selectedHexId === null) continue;
            selectedByHex.set(state.selectedHexId, { owner, confirmed: state.confirmedHexId !== null });
        }
        const playerSelection = snapshot.selections.player.selectedHexId;
        const unlockedResources = this.spawnUnlockedResources;
        unlockedResources.clear();
        if (playerSelection !== null) {
            const hex = selection.map.hexes[playerSelection];
            if (hex) {
                for (const id of hex.neighbors) {
                    if (selection.isResourcePoint(id)) unlockedResources.add(id);
                }
            }
        }
        // 半区归属 = 该席位的出生点可选范围（自选地图的「分区」）。地图自己画了分区就用地图的，
        // 没画（两张自选图当前全是中立格）按布局推导 —— 口径统一在 `ZCSpawnSelection` 里，
        // 这里只管着色，别再自己拼一份。
        const sectionOwnerByHex = this.spawnSectionOwnerByHex;
        sectionOwnerByHex.clear();
        for (const config of selection.map.hexes) {
            sectionOwnerByHex.set(config.id, (selection.regionOwnerOf(config.id) ?? 'neutral') as ZCFaction);
        }
        // 已选/已确认主城的邻格：归属到自选方。这一份只管领地底色与轮廓（`ownerForHex`），
        // 不再是「基地邻格」的表现来源 —— 需求 1 要的那 6 格深蓝高亮是下面单独一位
        // （`homeHighlight`），而且只给我方，不给 AI 的基地（三方同为深蓝会分不清是谁的圈）。
        const homeNeighborOwner = this.spawnHomeNeighborOwner;
        homeNeighborOwner.clear();
        for (const owner of ZC_OWNER_ORDER) {
            const state = snapshot.selections[owner];
            if (!state || state.selectedHexId === null) continue;
            const selectedHex = selection.map.hexes[state.selectedHexId];
            if (selectedHex) {
                for (const neighborId of selectedHex.neighbors) {
                    homeNeighborOwner.set(neighborId, owner);
                }
            }
        }
        //  选点侧也有自己的逐格归属：两份表是上面的成员工作集，已 clear + 重填，
        //  留给具名实现 `spawnOwnerForHex` 用（不再内联闭包，也不每帧 new）。
        const boundaryMasks = buildTerritoryBoundaryMasks(
            selection.map.hexes, this.spawnOwnerForHex, this.spawnBoundaryMasks);
        const selectedHexId = playerSelection !== null
            && selection.invalidReason(ZCOwner.Player, playerSelection) === null ? playerSelection : null;
        // 我方基地的 6 格高亮：只在「我方还在选点」期间给。`isPlacing` 一转 false（玩家点了
        // 【确认位置】）高亮就没了、按钮也收起来 —— 需求 4「基地落定，高亮消失」。注意整体阶段
        // 此时可能还没结束（要等 AI 确认），所以判据用 `isPlacing` 而不是 `snapshot.finished`。
        // 邻格取法统一在 `ZCSpawnSelection.baseNeighborIds` 里（自己别再拼一份 neighbors）。
        const playerBaseId = selection.isPlacing(ZCOwner.Player) ? playerSelection : null;
        const playerBaseNeighbors = this.spawnPlayerBaseNeighbors;
        playerBaseNeighbors.clear();
        if (playerBaseId !== null) {
            for (const id of selection.baseNeighborIds(ZCOwner.Player)) playerBaseNeighbors.add(id);
        }
        this.redrawSharedOutline(selection.map.hexes, boundaryMasks, ZCOutlineMode.Spawn, selectedHexId);
        if (!this.spawnRegionHintOverlay && this.options.spawnRegionHintPrefab) {
            // ZCGameBoard.prefab 的 CooldownOverlay 下预置了 SpawnRegionHints 容器节点，与棋盘保持同一局部坐标系。
            const hintRoot = this.boardLayer('CooldownOverlay').getChildByName('SpawnRegionHints');
            if (hintRoot) {
                this.spawnRegionHintOverlay = new ZCSpawnRegionHintOverlay(
                    hintRoot,
                    this.options.spawnRegionHintPrefab,
                );
            }
        }
        this.spawnRegionHintOverlay?.render(
            this.spawnRegionHints,
            hintsVisible,
            mapScale,
        );
        for (const config of selection.map.hexes) {
            const entityId = this.hexEntityBySource.get(config.id);
            if (!entityId) continue;
            const homeOwner = homeNeighborOwner.get(config.id);
            const sectionOwner = homeOwner ?? sectionOwnerByHex.get(config.id) ?? 'neutral';
            const chosen = selectedByHex.get(config.id);
            const blocked = sectionOwner === ZCOwner.Player
                && !selection.isResourcePoint(config.id)
                && selection.invalidReason(ZCOwner.Player, config.id) !== null;
            const view = this.hexViews.get(entityId);
            if (view) {
                view.renderSpawnSelection({
                    sectionOwner,
                    selectedBy: chosen ? chosen.owner : null,
                    confirmed: chosen ? chosen.confirmed : false,
                    blocked,
                    resourcePoint: selection.isResourcePoint(config.id),
                    resourceItemId: selection.resourceItemIdAt(config.id),
                    unlocksResource: unlockedResources.has(config.id),
                    boundaryMask: boundaryMasks.get(config.id) ?? 0,
                    homeHighlight: playerBaseNeighbors.has(config.id),
                });
            }
        }
        this.renderSpawnConfirmButton(playerBaseId);
    }

    clearSpawnRegionHints(): void {
        this.spawnRegionHintOverlay?.clear();
        this.spawnRegionHintOverlay = null;
        this.spawnRegionHints = [];
    }

    /**
     * 选点阶段的【确认位置】按钮：定位到基地正下方 `SPAWN_BASE_CONFIRM_ROW_OFFSET` 格，随基地走。
     * 坐标与地块同一口径（`mapToViewX/Y` 的棋盘层局部坐标），按钮与基地同层同缩放，「2 格间距」不漂移。
     * 只有我方正在选点时显示（`isPlacing(Player)` 转 false 就收起）；显隐之外的染色 / 回调归 `ZCSpawnSelectionView`。
     */
    private renderSpawnConfirmButton(baseHexId: number | null): void {
        const node = this.spawnConfirmButton;
        if (!node || !node.isValid) return;
        const hex = baseHexId === null ? undefined : this.map[baseHexId];
        if (!hex) {
            node.active = false;
            return;
        }
        const point = spawnBaseConfirmPoint({ x: mapToViewX(hex.x), y: mapToViewY(hex.y) });
        node.active = true;
        node.setPosition(point.x, point.y, 0);
    }

    /** 低频（0.15s 节流）地块与城墙刷新：城墙只随地形版本变化重绘，不必每帧跑。*/
    renderStatic(frame: ZCGameRenderFrame): void {
        this.renderHexSystem(frame);
        this.wallRenderer.render(frame);
        this.refreshNeutralFeatureHexIds(frame);
    }

    /** 逻辑仍为 20 Hz，连续坐标在相邻逻辑帧间插值。*/
    renderDynamic(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        this.stepClaimableTileHighlight(frame);
        this.renderUnitSystem(frame);
        this.renderEffectSystem(frame);
        this.renderFloatTexts(frame);
        this.renderHitFxs(frame);
        this.renderCardReveals(frame);
        this.renderLegendBanners(frame);
        this.renderKillBanners(frame);
        this.renderArtifactBanners(frame);
        this.renderHexActivations(frame);
        this.renderDevelopableSpawns(frame);
        this.renderHealthBarTrails(frame);
        this.renderPricePulses(frame);
        this.renderCaptainRespawns(frame);
        this.renderBuildingShakes(frame, events);
        this.renderBuildingDestructions(frame, events);
        this.renderMonsterDeaths(frame, events);
        this.renderTerritoryClaimWave(frame);
        this.renderNeutralHint(frame);
        this.renderNeutralRewards(frame);
        this.renderSkillAnnounces(frame);
        this.renderNeutralFeatures(frame);
        // 角色排序放在最后：单位位置（插值 / 传送抬升）和野怪巡逻位移这一帧都写完了，
        // 这里读到的 `node.position.y` 才是画面上真正的那条 y。
        this.renderCharacterOrder(frame);
        // 复活徽标必须排在角色之后顶：它挂在同一个角色层里，上面那次重排会把 index 让给单位。
        this.raiseCaptainRespawnBadges(frame);
    }

    /**
     * 复活徽标置顶（每帧，排在 `renderCharacterOrder` 之后）。
     *
     * 只遍历「本帧真在复活」的那几格（平时是空 Map），已在末位时 `setSiblingIndex` 一个都不写。
     */
    private raiseCaptainRespawnBadges(frame: ZCGameRenderFrame): void {
        const respawns = frame.captainRespawns;
        if (!respawns || !respawns.size) return;
        for (const info of respawns.values()) {
            const view = this.hexViewOf(info.hexId);
            if (view) view.raiseRespawnBadge();
        }
    }

    private renderNeutralFeatures(frame: ZCGameRenderFrame): void {
        if (frame.mapConfig.cityMode === ZCCityMode.Select) return;
        // 直接调用（单测 / 首帧早于 renderStatic）时先补一次索引；正常帧由静态刷新维护。
        if (!this.neutralFeatureSetReady) this.refreshNeutralFeatureHexIds(frame);
        const now = this.visualTime(frame);
        for (const hex of this.neutralFeatureHexStates.values()) {
            const feature = hex.neutralFeature;
            const monsterView = this.hexViews.get(this.hexEntityBySource.get(hex.id));
            if (monsterView && feature && typeof feature.awake === 'boolean') {
                monsterView.renderMonsterFocus(hex, now);
                monsterView.renderMonsterAttack(feature.claimed ? undefined : feature.attackStartedAt, now, feature.monsterFacing);
                //  野怪刚被玩家方打下：视图形色已经回正常（`zcMonsterTintStateOf` 的 `captured`）。
 // 🔴 这里**不再**补出生光柱（改口径）：野怪原地只播「溶解消失」
                //  （走 `events.monsterDeaths` 那条），被收服的那只改在**主城 / 兵营 / 己方占据格**
                //  出生，光柱由它自己的 `isBirth` 那一路播（见 `renderUnitEntity`，倍率 130%）。
                //  两边都播就会变成「尸体上立一根光柱、基地上又立一根」。
                //  仍要把它取走：这是**取走即空**的一次性标志，不取会一直挂着，下一只被收服时
                //  就判不出「刚打下」。
                monsterView.consumeMonsterCapturedFx();
            }
            if (feature && feature.patrol && !feature.claimed) {
                const view = this.hexViews.get(this.hexEntityBySource.get(hex.id));
                if (view) {
                    const position = zcMonsterPosition(frame.mapConfig, hex, now, ZCGameRenderWorld.UNIT_POSITION_SCRATCH);
                    const origin = frame.mapConfig.hexes[hex.id];
                    view.renderMonsterPatrol(mapToViewX(position.x - origin.x), mapToViewY(position.y - origin.y));
                }
            }
            if (!feature || !feature.claimed) continue;
            const entity = this.hexEntityBySource.get(hex.id);
            const view = this.hexViews.get(entity);
            if (!view) continue;
            if (feature.startedAt !== undefined && feature.lineHexIds) {
                const line = feature.lineHexIds;
                const progress = Math.min(line.length, view.mowerProgress(feature.startedAt, now));
                if (!line.length) {
                    view.renderMower(0, 0, false);
                    continue;
                }
                const index = Math.min(line.length - 1, Math.floor(progress));
                const fromEntity = this.scene.get(this.hexEntityBySource.get(line[index]));
                const from = fromEntity ? fromEntity.node : null;
                const toEntity = this.scene.get(this.hexEntityBySource.get(line[Math.min(line.length - 1, index + 1)]));
                const to = toEntity ? toEntity.node : null;
                if (from && to) {
                    const ratio = progress - index;
                    view.renderMower(from.position.x + (to.position.x - from.position.x) * ratio - view.node.position.x,
                        from.position.y + (to.position.y - from.position.y) * ratio - view.node.position.y, progress < line.length,
                        to.position.x - view.node.position.x, to.position.y - view.node.position.y);
                }
            }
            if (feature.portalAt !== undefined) {
                const portalFrame = this.options.neutralResourceFrames?.get('portal');
                const playing = !!portalFrame && now >= feature.portalAt
                    && portalFlightProgress(feature.portalAt, now) < 1;
                view.setPortalAnimating(playing);
                if (playing) {
                    const entrance = frame.mapConfig.hexes[hex.id];
                    this.effectPool.playPortalFx(hex.id, mapToViewX(entrance.x), mapToViewY(entrance.y), feature.portalAt, portalFrame);
                }
            }
        }
        this.effectPool.recyclePortalFx(now);
    }

    private refreshNeutralFeatureHexIds(frame: ZCGameRenderFrame): void {
        this.neutralFeatureHexStates.clear();
        for (const hex of frame.snapshot.hexes) {
            const feature = hex.neutralFeature;
            if (feature && (typeof feature.awake === 'boolean' || feature.claimed)) this.neutralFeatureHexStates.set(hex.id, hex);
        }
        this.neutralFeatureSetReady = true;
    }

    /**
     * 中立资源获取特效（金币 / 神器飞向 HUD 栏位）每帧推进。
     * 飞行只有 0.6~1.5s，走 `renderStatic` 的 0.15s 节流会一顿一顿；只消费 `frame.neutralRewards`。
     */
    private renderNeutralRewards(frame: ZCGameRenderFrame): void {
 // 旧测试手搓的 frame 没有 `neutralRewards` 字段（该字段 才加）——
        // 拿不到就按「本帧无事件」处理，而不是 `undefined.length` 崩掉。
        const rewards = frame.neutralRewards ?? EMPTY_NEUTRAL_REWARDS;
        if (!rewards.length && this.neutralRewardFx.size === 0) return;
        this.neutralRewardFx.render(rewards, this.visualTime(frame), (hexId) => this.neutralRewardStartLocal(hexId), {
            // 金币 → ZCGameHUD/BottomInfoPanel/CoinPanel；神器 → ArtifactButton。
            // 任一 HUD 节点不可用 ⇒ 该条为 null ⇒ 只跳过对应那一类飞行，另一类照常播。
            coinPanel: this.overlayLocalOf(this.options.coinPanelNode ?? null),
            artifactSlot: this.overlayLocalOf(this.options.artifactButtonNode ?? null),
        });
    }

    /** 格子世界坐标 → 全屏演出层局部坐标；格子视图不在场景里返回 null（跳过该事件）。*/
    private neutralRewardStartLocal(hexId: number): { x: number; y: number } | null {
        const entityId = this.hexEntityBySource.get(hexId);
        if (entityId === undefined) return null;
        const entity = this.scene.get(entityId);
        if (!entity || !entity.node) return null;
        return this.overlayLocalOf(entity.node);
    }

    /** 节点世界坐标 → 全屏演出层（overlayLayer）局部坐标；节点或图层不可用返回 null。*/
    private overlayLocalOf(node: Node | null): { x: number; y: number } | null {
        if (!node) return null;
        const overlay = this.options.overlayLayer;
        if (!overlay) return null;
        const transform = overlay.getComponent(UITransform);
        if (!transform) return null;
        const local = transform.convertToNodeSpaceAR(node.worldPosition);
        return { x: local.x, y: local.y };
    }

    /**
     * 开 / 关「全盘空地」白边呼吸（新手引导 4-4「点击地块抽取卡牌，占领全部地块的玩家获胜」）。
     *
     * 圈哪些格见 `zcIsClaimableTile`：**还没归属的空地**，与「我方现在能不能点」（`canDevelop`）无关
     * （用户 12-11 定案：按 canDevelop 只圈得出主城门口一两格，现场读成「没亮」）。
     * 幂等：重复开不重置呼吸相位（4-3 → 4-4 那一拍重进会闪一下），重复关不重复清画布。
     * 判据由 `ZCBattleRuntimeController` 按引导步给（见 `GUIDE_CLAIMABLE_HIGHLIGHT_STEPS`）。
     */
    setClaimableTileHighlight(on: boolean): void {
        if (on === this.claimableTileHighlightOn) return;
        this.claimableTileHighlightOn = on;
        // 集合强制重算：关掉再开时局面可能已经变了（这正是重进 4-4 的情况）。
        this.claimableTileDrawnPoints.length = 0;
        if (on) {
            this.claimableTileHighlightStartedAt = Date.now();
            return;
        }
        if (this.claimableTileHighlightGraphics) {
            this.claimableTileHighlightGraphics.clear();
            this.claimableTileHighlightGraphics.enabled = false;
        }
        if (this.claimableTileHighlightNode) this.claimableTileHighlightNode.active = false;
        if (this.claimableTileHighlightOpacity) this.claimableTileHighlightOpacity.opacity = 0;
    }

    /**
     * 每帧推进教学白边：几何只在「可占领集合变了」时重画，呼吸只写 `UIOpacity`。
     *
     * 为什么不能用 `elapsedSeconds` 当呼吸时基：4-3 / 4-4 期间对局时钟被引导冻结
     * （`GUIDE_CLOCK_HOLD_STEPS`），那条时间轴是不动的，白边会亮死在最亮那一拍。
     */
    private stepClaimableTileHighlight(frame: ZCGameRenderFrame): void {
        if (!this.claimableTileHighlightOn) return;
        this.ensureClaimableTileHighlight();
        const graphics = this.claimableTileHighlightGraphics;
        const opacity = this.claimableTileHighlightOpacity;
        const node = this.claimableTileHighlightNode;
        if (!graphics || !opacity || !node) return;

        const points = this.claimableTilePoints;
        points.length = 0;
        for (const config of frame.mapConfig.hexes) {
            const hex = frame.hexesById.get(config.id);
            if (!hex) continue;
            // 全盘空地一起圈（用户 2026-12-11 定案「所有可占据地块」）；判据见 `zcIsClaimableTile`
            // —— 与「我方现在能不能点」（`canDevelop`）无关，否则只剩自家门口两三格。
            // 直接传 `hex.state`：每帧几百次调用，不在这里造临时对象（`update` 路径零分配）。
            if (!zcIsClaimableTile(config.playable, hex.state)) continue;
            points.push(mapToViewX(config.x), mapToViewY(config.y));
        }

        const drawn = this.claimableTileDrawnPoints;
        let same = points.length === drawn.length;
        if (same) {
            for (let i = 0; i < points.length; i += 1) {
                if (points[i] !== drawn[i]) { same = false; break; }
            }
        }
        if (!same) {
            this.strokeClaimableTileHighlight(points);
            this.fitClaimableTileCanvas(points);
            drawn.length = 0;
            for (let i = 0; i < points.length; i += 1) drawn.push(points[i]);
        }

        const elapsed = (Date.now() - this.claimableTileHighlightStartedAt) / 1000;
        // 逐帧只改一个数：`Graphics` 的顶点与颜色都是静态的，呼吸走节点乘算。
        opacity.opacity = Math.round(255 * zcClaimableTileHighlightAlpha(elapsed));
        graphics.enabled = points.length > 0;
        node.active = true;
    }

    /**
     * 画布按本帧要圈的格心收口（`Graphics` 按节点尺寸算包围盒，撑小了整片白边会被裁边）。
     *
     * 必须有：`HexLayer` 在 prefab 上是 1×1（尺寸由整盘布局现算，不是它），`ensure` 只能兜底 1024；
     * 而 13 列新手图的半宽约 615、半高约 540 —— 只圈主城门口那几格时看不出问题，改成「全盘空地」
     * 之后四边和四角一定会被切。节点留在棋盘原点，尺寸按「最大绝对坐标 × 2 + 两倍 padding」算。
     */
    private fitClaimableTileCanvas(points: ReadonlyArray<number>): void {
        const node = this.claimableTileHighlightNode;
        const transform = node && node.isValid ? node.getComponent(UITransform) : null;
        if (!transform || points.length < 2) return;
        let maxX = 0;
        let maxY = 0;
        for (let i = 0; i < points.length; i += 2) {
            maxX = Math.max(maxX, Math.abs(points[i]));
            maxY = Math.max(maxY, Math.abs(points[i + 1]));
        }
        const pad = ZCGameRenderWorld.CLAIMABLE_TILE_CANVAS_PAD;
        const width = Math.max(1024, maxX * 2 + pad * 2);
        const height = Math.max(1024, maxY * 2 + pad * 2);
        const size = transform.contentSize;
        if (size.width === width && size.height === height) return;
        transform.setContentSize(width, height);
    }

    /** 把一组格心画成白边（外层淡光 + 内层 2.5px 实白），共用 `ZCOutlineLayer` 的六边形口径。*/
    private strokeClaimableTileHighlight(points: ReadonlyArray<number>): void {
        const graphics = this.claimableTileHighlightGraphics;
        if (!graphics) return;
        resetOutlineSegments();
        const glow = ZCGameRenderWorld.CLAIMABLE_TILE_GLOW_STYLE;
        const core = ZCGameRenderWorld.CLAIMABLE_TILE_CORE_STYLE;
        for (let i = 0; i < points.length; i += 2) {
            // 先宽后窄：同一格两笔，宽的垫在下面当柔边。
            appendHexPulseOutlineSegments(points[i], points[i + 1], glow);
            appendHexPulseOutlineSegments(points[i], points[i + 1], core);
        }
        flushOutlineSegments(graphics);
    }

    /**
     * 惰性建教学白边画布（棋盘最上层，与金矿提示同一父层但独立节点）。
     *
     * 尺寸取地块层（`HexLayer` = 整盘布局宽高）：`Graphics` 的 `UIRenderer` 按节点尺寸
     * 做包围盒，只给一格用的 128 会把地图边缘格子的白边切掉。
     */
    private ensureClaimableTileHighlight(): void {
        const alive = this.claimableTileHighlightNode && this.claimableTileHighlightNode.isValid
            ? this.claimableTileHighlightGraphics : null;
        if (alive) return;
        this.claimableTileHighlightNode = null;
        this.claimableTileHighlightGraphics = null;
        this.claimableTileHighlightOpacity = null;
        const board = this.options.board;
        if (!board || !board.isValid) return;
        const layer = board.getChildByName('CooldownOverlay');
        const hexLayer = board.getChildByName('HexLayer');
        if (!layer || !layer.isValid) return;
        const sizeTransform = hexLayer ? hexLayer.getComponent(UITransform) : null;
        const width = Math.max(sizeTransform ? sizeTransform.width : 0, 1024);
        const height = Math.max(sizeTransform ? sizeTransform.height : 0, 1024);
        const node = new Node('ZCClaimableTileHighlight');
        node.layer = layer.layer;
        node.addComponent(UITransform).setContentSize(width, height);
        const graphics = node.addComponent(Graphics);
        graphics.enabled = false;
        const opacity = node.addComponent(UIOpacity);
        opacity.opacity = 0;
        node.setParent(layer);
        this.claimableTileHighlightNode = node;
        this.claimableTileHighlightGraphics = graphics;
        this.claimableTileHighlightOpacity = opacity;
    }

    /**
     * 开局「点击金矿」提示：给金矿那一格套一圈整体描边，一直呼吸到它被点。
     * 曲线没有窗口，收手只看「还能不能点」；目标优先金矿地块（`tileType = mine`），再退到中立金矿资源点。
     * id 第一次找到后缓存；绘制落点是棋盘最上层的共享画布（`ensureHintOutlineGraphics`）。
     * 必须挂 `renderDynamic`：呼吸要 60fps，走静态刷新会变成频闪。
     */
    private renderNeutralHint(frame: ZCGameRenderFrame): void {
        if (this.hintOutlineSettled) return;
        // 对局已经结束（结算演出 / 扫场）⇒ 直接收手：提示是给"还能点"的阶段用的，
        // 一直呼吸到结算画面里会压在胜利扫场上。这条也顺带把结账做了。
        if (frame.snapshot.status !== ZCGameStatus.Playing) {
            this.renderHintOutline(null, 0);
            this.hintOutlineSettled = true;
            return;
        }
        if (this.hintTargetHexId === null) {
            const found = findMineHintTarget(frame.hexesById);
            if (found === null) {
                // 这一帧还没找到目标 —— 不结账，下一帧继续找（开局头几帧 `canDevelop`
                // 还没翻成 true，一收手就再也起不来）。
                this.renderHintOutline(null, 0);
                return;
            }
            this.hintTargetHexId = found.hexId;
            this.hintTargetKind = found.kind;
        }
        // 缓存的那一格已经不值得提示了（被开发 / 被领走）⇒ 收手结账。
        // 查不到 `hexesById`（老测试桩）时照旧播。
        const target = frame.hexesById ? frame.hexesById.get(this.hintTargetHexId) : undefined;
        if (target && !hintTargetStillValid(target, this.hintTargetKind)) {
            this.hintTargetHexId = null;
            this.renderHintOutline(null, 0);
            this.hintOutlineSettled = true;
            return;
        }
        // 时间非法 ⇒ 脉冲落到谷值（`zcNeutralHintPulse` 返回 0）：这一帧画一圈底线，绝不结账。
        const pulse = zcNeutralHintPulse(this.visualTime(frame));
        this.renderHintOutline(this.hintTargetHexId, pulse);
    }

    /**
     * 把提示描边推到目标格（`hexId = null` ⇒ 收掉画布）。
     *
     * 唯一写这份共享画布的入口。画布位置跟着格心走（`_lpos = 0` 时顶点口径才和领地轮廓
     * 对齐），脉冲只变 < 2% 时连 `Graphics` 都不碰。
     * 🔴 `pulse = 0` 是**谷值**、不是"关"：收掉只认 `hexId = null`（或画布失效），
     * 否则脉冲每次落到谷值都会把整条线抹掉，读成频闪。
    */
    private renderHintOutline(hexId: number | null, pulse: number): void {
        const graphics = this.ensureHintOutlineGraphics();
        const node = this.hintOutlineNode;
        if (!graphics || !node) return;
        const view = hexId === null ? null : this.hexViewOf(hexId);
        if (!view) {
            if (this.hintOutlinePulse < 0) return;
            this.hintOutlinePulse = -1;
            graphics.clear();
            graphics.enabled = false;
            return;
        }
        // 画布换格才写坐标；同一格连推几百帧时零开销。
        const position = view.node.position;
        if (node.position.x !== position.x || node.position.y !== position.y) {
            node.setPosition(position.x, position.y, 0);
        }
        const value = Number.isFinite(pulse) ? Math.max(0, Math.min(1, pulse)) : 0;
        ZCHexView.strokeHintOutline(graphics, value, this.hintOutlinePulse);
        this.hintOutlinePulse = value;
    }

    /**
     * 提示画布（惰性建在棋盘最上层 `CooldownOverlay`，整局复用）。
     * 图层序：`MapWater / HexLayer / OutlineLayer / ResourceLayer / DecorLayer / BuildingOverlay / CooldownOverlay`；
     * 追加到末位 ⇒ 压在所有地块、城墙、资源图标、建筑与冷却环之上。
     */
    private ensureHintOutlineGraphics(): Graphics | null {
        // 判活看节点：画布是节点的子组件，节点没了组件必然一起失效；反过来只查组件
        // 在自己的桩/老版本上不一定有 `isValid`，会每帧重建一份画布。
        const alive = this.hintOutlineNode && this.hintOutlineNode.isValid ? this.hintOutlineGraphics : null;
        if (alive) return alive;
        this.hintOutlineNode = null;
        this.hintOutlineGraphics = null;
        this.hintOutlinePulse = -1;
        const board = this.options.board;
        if (!board || !board.isValid) return null;
        const layer = board.getChildByName('CooldownOverlay');
        if (!layer || !layer.isValid) return null;
        const node = new Node('ZCHintOutline');
        node.layer = layer.layer;
        // 画布范围按 `ZCHexView` 的 `TerritoryOutline` 给（128×128，覆盖 123×90 的顶面六边形）；
        // `Graphics` 的 `UIRenderer` 认这个尺寸，留给默认的 100×100 会让六边形被裁边。
        node.addComponent(UITransform).setContentSize(128, 128);
        const graphics = node.addComponent(Graphics);
        graphics.enabled = false;
        node.setParent(layer);
        this.hintOutlineNode = node;
        this.hintOutlineGraphics = graphics;
        return graphics;
    }

    /** hexId → 地块视图（两跳查表 + 缺表兜底，散在几处就迟早有一处漏判 undefined）。*/
    private hexViewOf(hexId: number): ZCHexView | null {
        const entityId = this.hexEntityBySource.get(hexId);
        if (entityId === undefined) return null;
        return this.hexViews.get(entityId) ?? null;
    }

    private cacheSpawnRegionHints(mapConfig: ZCMatchMap): void {
        const cellPositions = new Map<number, { x: number; y: number }>();
        for (const hex of mapConfig.hexes) {
            const view = this.hexViewOf(hex.id);
            if (view) cellPositions.set(hex.id, { x: view.node.position.x, y: view.node.position.y });
        }
        this.spawnRegionHints = resolveZCSpawnRegionHints(mapConfig.regions ?? [], cellPositions, 1);
    }

    /**
     * 给某一格的建筑登记一次抖动（见 `ZCHexView.playBuildingShake`）。
     * 三个来源共用：产兵（`renderUnitEntity` 的 `isBirth`）、产金（`renderBuildingShakes` 取通知）。
     * 一波多只新兵同帧出生时起点相同 ⇒ 建筑只抖一下。取不到视图就当没发生。
     */
    private triggerBuildingShake(hexId: number, now: number, stretch?: number): void {
        const view = this.hexViewOf(hexId);
        if (!view) return;
        view.playBuildingShake(now, stretch);
        this.buildingShakeHexes.add(hexId);
    }

    /**
     * 每帧推进所有正在抖的建筑（挂 `renderDynamic`），并先取走本帧模型攒下的产金抖动通知。
     * 抖动只有 0.24s，`renderStatic` 的 0.15s 节流播不出「先 Y 后 X」。
     * 通知必须每帧取走：抖动不幂等，攒着或取两遍会一直重头抖。
     */
    private renderBuildingShakes(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        const shakes = events.buildingShakes;
        if (!shakes.length && !this.buildingShakeHexes.size) return;
        const now = this.visualTime(frame);
        for (const event of shakes) this.triggerBuildingShake(event.hexId, now, event.stretch);
        for (const hexId of this.buildingShakeHexes) {
            const view = this.hexViewOf(hexId);
            // 视图没了（换图 / 换局）或抖动播完 ⇒ 出队。
            if (!view || !view.advanceBuildingShake(now)) this.buildingShakeHexes.delete(hexId);
        }
    }

    /**
     * 每帧推进建筑摧毁特效，并取走本帧「建筑被打掉」通知。
     * 烟雾只活 `clip.duration`（≈0.33s），走静态刷新会漏帧。回收必须写在「有无通知」判空之前。
     */
    private renderBuildingDestructions(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        const now = this.visualTime(frame);
        this.effectPool.recycleBuildingDestroyFx(now);
        const destructions = events.buildingDestructions;
        if (!destructions.length) return;
        for (const event of destructions) {
            // hexId === 数组下标（`row * columns + column` 稠密序号，虚空也保留 id）——
            // 与 `unitPosition` / `renderSpawnConfirmButton` 同一口径；不用逐格 find（O(N)+闭包）。
            const hex = this.map[event.hexId];
            if (!hex) continue;
            this.effectPool.playBuildingDestroyFx(
                mapToViewX(hex.x), mapToViewY(hex.y), event.hexId, now);
        }
    }

    /**
     * 中立资源野怪被打下时，在**它自己那一格**补一团阵亡特效（溶解消失）。
     * 野怪挂在 `hex.neutralFeature` 上，模型一拍内就清掉 ⇒ 视图看不到「刚才有野怪、现在没了」，必须由模型报通知。
     * 挂 `renderDynamic`：特效只活 1.1s，静态刷新会「人先没了、特效后补」。
     */
    private renderMonsterDeaths(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        const deaths = events.monsterDeaths;
        if (!deaths.length) return;
        const now = this.visualTime(frame);
        for (const event of deaths) {
            // hexId === 数组下标（同 `renderBuildingDestructions` 的口径）。
            const hex = this.map[event.hexId];
            if (!hex) continue;
            this.effectPool.playMonsterDeathFx(
                mapToViewX(hex.x), mapToViewY(hex.y), event.hexId, now);
        }
    }

    /**
     * 每帧推进「开局归属扩散」波（挂 `renderDynamic`）。
     * 每格换色只有 0.1s，静态刷新会压成一帧硬切；`ZCClaimWave` 内部跳过没变化的格。
     */
    private renderTerritoryClaimWave(frame: ZCGameRenderFrame): void {
        if (!this.claimWave.active) return;
        this.claimWave.advance(this.visualTime(frame));
    }

    /**
     * 抽卡小卡牌：与飘字同一套「按 id 对齐、新增即建、过期即回收」的池化写法。 
     * 必须每帧刷（同 renderFloatTexts）：卡牌只活 2 秒多，跟棋盘重建的 0.15s 节流会一卡一卡。
     */
    renderCardReveals(frame: ZCGameRenderFrame): void {
        // 全局缺 prefab ⇒ 整条通道不生效，方法开头就退（循环内 return 会截断后续实体渲染）。
        const cardRevealPrefab = this.options.cardRevealPrefab;
        if (!cardRevealPrefab) return;
        const activeIds = this.cardRevealIds;
        activeIds.clear();
        for (const reveal of frame.cardReveals) if (!reveal.monsterClaim) activeIds.add(reveal.id);
        for (const [sourceId, entityId] of this.cardRevealEntityBySource) {
            if (activeIds.has(sourceId)) continue;
            this.removeEntity(entityId);
            this.cardRevealEntityBySource.delete(sourceId);
            if (this.shownPlayerCardReveals.delete(sourceId)) reportGuideComplete('cardRevealFinished');
        }
        for (const reveal of frame.cardReveals) {
            if (reveal.monsterClaim) continue;
            let entityId = this.cardRevealEntityBySource.get(reveal.id);
            if (reveal.owner === 'player' && reveal.building !== ZCBuildingType.Mine
                && this.visualTime(frame) >= reveal.startedAt) this.shownPlayerCardReveals.add(reveal.id);
            else this.shownPlayerCardReveals.delete(reveal.id);
            if (!entityId) {
                const node = this.pool.acquire('cardReveal', () => instantiate(cardRevealPrefab));
                this.attachToMapLayer(node);
                // 位置由 ZCCardRevealView.render 每帧写（根节点承担世界定位），
                // 这里只清掉实例化可能带进来的坐标 / 缩放残留。
                node.setPosition(Vec3.ZERO);
                node.setScale(Vec3.ONE);
                node.name = `CardReveal_${reveal.id}`;
                // 同上：视图组件在 ZCGameCardReveal.prefab 上。
                const view = node.getComponent(ZCCardRevealView);
                view.setPresentationArt(this.options.presentationArt);
                entityId = this.createEntity(ZCRenderEntityKind.CardReveal, reveal.id, node);
                this.pooledEntityKeys.set(entityId, 'cardReveal');
                this.cardRevealViews.set(entityId, view);
                this.cardRevealEntityBySource.set(reveal.id, entityId);
            }
            const view = this.cardRevealViews.get(entityId);
            if (view) view.render(reveal, this.visualTime(frame));
        }
    }

    /**
     * 传说卡出场横幅：与小卡牌同源（都读渲染帧的卡牌事件），只筛金卡（tier 4）。
     * 不再建模型层队列：展示内容与小卡牌逐字相同，多一条队列就多一处会脱节的状态。
     * 挂全屏层：落位按本局人数等分，跟棋盘滚动或被 Mask 裁掉都不对。
     */
    renderLegendBanners(frame: ZCGameRenderFrame): void {
        // 全局缺 prefab ⇒ 整条通道不生效，方法开头就退（循环内 return 会截断后续横幅渲染）。
        const prefab = this.options.legendBannerPrefab;
        if (!prefab) return;
        const activeIds = this.legendBannerIds;
        activeIds.clear();
        // 击杀横栏在场时，野怪那条 `monsterClaim` 走 `renderKillBanners`，不再弹旧的大字横幅。
        const hasKillBanner = this.options.killBannerPrefab !== null && this.options.killBannerPrefab !== undefined;
        for (const reveal of frame.cardReveals) {
            if (reveal.tier === ZCGameRenderWorld.LEGEND_BANNER_TIER
                && !(hasKillBanner && reveal.monsterClaim === true)) {
                activeIds.add(reveal.id);
            }
        }
        // 落位上下文每帧重算：人数取模型的在场席位，宽度取全屏层（HUD 根）自己的宽度 ——
        // 换手机分辨率 / 折叠屏展开时层宽会变，横幅格子必须跟着重排。
        const placement = this.legendBannerPlacement(frame);
        for (const [sourceId, entityId] of this.legendBannerEntityBySource) {
            if (activeIds.has(sourceId)) continue;
            this.removeEntity(entityId);
            this.legendBannerEntityBySource.delete(sourceId);
        }
        for (const reveal of frame.cardReveals) {
            if (reveal.tier !== ZCGameRenderWorld.LEGEND_BANNER_TIER) continue;
            if (hasKillBanner && reveal.monsterClaim === true) continue;
            let entityId = this.legendBannerEntityBySource.get(reveal.id);
            if (!entityId) {
                const node = this.pool.acquire('legendBanner', () => instantiate(prefab));
                const layer = this.options.overlayLayer;
                node.setParent(layer);
                node.setSiblingIndex(layer.children.length - 1);
                node.layer = layer.layer;
                // 位置由 ZCGameLegendBannerView.render 每帧写（滑入曲线），这里只清掉实例化残留。
                node.setPosition(Vec3.ZERO);
                node.setScale(Vec3.ONE);
                node.name = `LegendBanner_${reveal.id}`;
                // 同上：视图组件在 ZCGameLegendBanner.prefab 上。
                const view = node.getComponent(ZCGameLegendBannerView);
                view.setArtResolver((item) => this.resolveLegendArt(item));
                view.setOwnerNames(this.options.ownerNames);
                // 每帧读取本局表，头像晚到后自动显示。
                view.setPortraitResolver((owner) => this.options.presentationArt.legendPortraitFrames.get(owner) ?? null);
                entityId = this.createEntity(ZCRenderEntityKind.LegendBanner, reveal.id, node);
                this.pooledEntityKeys.set(entityId, 'legendBanner');
                this.legendBannerViews.set(entityId, view);
                this.legendBannerEntityBySource.set(reveal.id, entityId);
            }
            const view = this.legendBannerViews.get(entityId);
            if (view) {
                view.setLayout(placement);
                view.render(reveal, this.visualTime(frame));
            }
        }
    }

    /**
     * 横幅竖排均分的落位上下文：本局人数 + 全屏层宽高。
     * 每格高 = 层高 / 人数，层宽只用于滑入动画的起止位置；都取 `overlayLayer` 的 `UITransform`。
     * 拿不到返回 0 ⇒ 视图回退到设计稿 720×1280。
     */
    private legendBannerPlacement(frame: ZCGameRenderFrame): {
        readonly playerCount: number;
        readonly viewWidth: number;
        readonly viewHeight: number;
    } {
        const overlayLayer = this.options.overlayLayer;
        const transform = overlayLayer ? overlayLayer.getComponent(UITransform) : null;
        const owners = frame.owners;
        return {
            // 老快照 / 测试桩可能没有 `owners` ⇒ 兜底 2 人（与 `ZCMapConfig` 未声明人数的口径一致）。
            playerCount: (owners && owners.length > 0) ? owners.length : 2,
            viewWidth: transform ? transform.width : 0,
            viewHeight: transform ? transform.height : 0,
        };
    }

    /**
     * 野怪击杀横栏（挂 `renderDynamic`）。
     * 与传说横幅三点不同：同一时刻只显示 id 最大的一条；单例常驻不走对象池；落位在屏幕上部，不按人数分格。
     */
    renderKillBanners(frame: ZCGameRenderFrame): void {
        const prefab = this.options.killBannerPrefab;
        if (!prefab) {
            if (this.killBannerNode) this.killBannerNode.active = false;
            return;
        }
        let latest: ZCCardReveal | null = null;
        for (const reveal of frame.cardReveals) {
            if (reveal.monsterClaim !== true) continue;
            if (!latest || reveal.id > latest.id) latest = reveal;
        }
        if (!latest) {
            if (this.killBannerNode) this.killBannerNode.active = false;
            return;
        }
        if (!this.killBannerNode) {
            const node = instantiate(prefab);
            const layer = this.options.overlayLayer;
            node.setParent(layer);
            node.setSiblingIndex(layer.children.length - 1);
            node.layer = layer.layer;
            // 位置 / 宽度由 ZCGameKillBannerView.render 每帧写，这里只清掉实例化残留。
            node.setPosition(Vec3.ZERO);
            node.setScale(Vec3.ONE);
            node.name = 'KillBanner';
            this.killBannerNode = node;
            // 视图组件在 ZCGameKillBanner.prefab 上，与传说卡横幅同一写法。
            const view = node.getComponent(ZCGameKillBannerView);
            view.setOwnerNames(this.options.ownerNames);
            // 每帧现取头像帧表，头像晚到后 `refreshLegendCardArt` 会让它重画。
            view.setPortraitResolver((owner) => this.options.presentationArt.legendPortraitFrames.get(owner) ?? null);
            this.killBannerView = view;
        }
        const node = this.killBannerNode;
        const view = this.killBannerView;
        if (!node || !view || !view.isValid) return;
        const overlayLayer = this.options.overlayLayer;
        const transform = overlayLayer ? overlayLayer.getComponent(UITransform) : null;
        view.setLayout({ viewWidth: transform ? transform.width : 0, viewHeight: transform ? transform.height : 0 });
        node.active = true;
        view.render(latest, this.visualTime(frame));
    }

    /**
     * 神器发动横栏（挂 `renderDynamic`）。
     *
     * 为什么不是特效：全屏水浪是转场级表现，四个席位都播会互相盖住，也看不出是谁放的 ⇒
     * 只有本地玩家播序列帧（`ZCGameHUDView.playArtifactWater`），其余席位由这条横栏通报，
     * 底板按 owner 取本色；玩家自己既播动画就不入队（模型侧只有敌方那一处 `pushArtifactCast`）。
     * 与击杀横栏同一取舍：只显示最新一条、单例常驻、不进对象池。
     */
    renderArtifactBanners(frame: ZCGameRenderFrame): void {
        const prefab = this.options.artifactBannerPrefab;
        if (!prefab) {
            if (this.artifactBannerNode) this.artifactBannerNode.active = false;
            return;
        }
        let latest: Readonly<ZCArtifactCast> | null = null;
        for (const cast of frame.artifactCasts ?? EMPTY_ARTIFACT_CASTS) {
            if (!latest || cast.id > latest.id) latest = cast;
        }
        if (!latest) {
            if (this.artifactBannerNode) this.artifactBannerNode.active = false;
            return;
        }
        if (!this.artifactBannerNode) {
            const node = instantiate(prefab);
            const layer = this.options.overlayLayer;
            node.setParent(layer);
            node.setSiblingIndex(layer.children.length - 1);
            node.layer = layer.layer;
            // 位置 / 宽度由 ZCGameArtifactBannerView.render 每帧写，这里只清掉实例化残留。
            node.setPosition(Vec3.ZERO);
            node.setScale(Vec3.ONE);
            node.name = 'ArtifactBanner';
            this.artifactBannerNode = node;
            const view = node.getComponent(ZCGameArtifactBannerView);
            view.setOwnerNames(this.options.ownerNames);
            // 头像帧同击杀横栏一份（`seatProfiles.headKey` 现取）；晚到由 `refreshLegendCardArt` 补刷。
            view.setPortraitResolver((owner) => this.options.presentationArt.legendPortraitFrames.get(owner) ?? null);
            this.artifactBannerView = view;
        }
        const node = this.artifactBannerNode;
        const view = this.artifactBannerView;
        if (!node || !view || !view.isValid) return;
        const overlayLayer = this.options.overlayLayer;
        const transform = overlayLayer ? overlayLayer.getComponent(UITransform) : null;
        view.setLayout({ viewWidth: transform ? transform.width : 0, viewHeight: transform ? transform.height : 0 });
        node.active = true;
        view.render(latest, this.visualTime(frame));
    }

    /**
     * 传说卡首次放大招的通报：在玩家名字列表下方纵向排队，形象 + 技能名一块。
     * 旧做法贴施法者格心，棋盘一拖就对不上、群战里三条会互相盖住；现在挂全屏演出层，锚点在列表底边。
     * 按 0/1/2 号位往下排，项间距 `ZC_SKILL_ANNOUNCE_STACK_GAP`、最多 `ZC_SKILL_ANNOUNCE_STACK_MAX` 条。
     * 槽位每帧按存活顺序重排（末尾到期时整体上补一格）；模型侧已按 3 条拒收，这里再兜一道。
     */
    renderSkillAnnounces(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        const live = this.skillAnnounceLive;
        live.clear();
        // 先按「起点 → id」排一遍：槽位顺序必须是稳定的，否则同一帧里两条会按数组顺序抖。
        const visible: Readonly<ZCSkillAnnounce>[] = [];
        for (const announce of frame.skillAnnounces ?? EMPTY_SKILL_ANNOUNCES) {
            // 起点 / 终点都由模型给：`startedAt` 在未来时整条不渲染（不是画一个 0 缩放的残影）。
            if (now < announce.startedAt) continue;
            if (now >= announce.startedAt + announce.durationSeconds) continue;
            visible.push(announce);
        }
        visible.sort((a, b) => (a.startedAt - b.startedAt) || (a.id - b.id));

        const anchor = this.skillAnnounceAnchorLocal();
        let slot = 0;
        for (const announce of visible) {
            live.add(announce.id);
            let parts = this.skillAnnounceNodes.get(announce.id);
            if (!parts) {
                parts = this.createSkillAnnounce(announce);
                if (!parts) continue;
                this.skillAnnounceNodes.set(announce.id, parts);
            }
            // 超过 3 条不再占位（节点照建但不摆），下一帧到期后自然补齐。
            if (slot < ZC_SKILL_ANNOUNCE_STACK_MAX) {
                parts.root.setPosition(anchor.x, zcSkillAnnounceSlotCenterY(anchor.topY, slot), 0);
                slot += 1;
            }
            renderZCSkillAnnounce(
                parts,
                zcSkillAnnounceProgress(now, announce.startedAt, announce.durationSeconds),
                this.skillAnnounceTint,
            );
        }
        for (const [id, parts] of this.skillAnnounceNodes) {
            if (live.has(id)) continue;
            parts.root.destroy();
            this.skillAnnounceNodes.delete(id);
        }
    }

    /**
     * 通报队列的锚点：玩家列表**底边**在全屏演出层里的局部坐标（`anchorY` = 第一条通报的顶边）。
     * 拿不到锚点时退回样式兜底值，不返回 `null` —— 那样通报永远不显示且零报错，比位置差一点难查得多。
     */
    private skillAnnounceAnchorLocal(): { x: number; topY: number } {
        const fallback = {
            x: ZC_SKILL_ANNOUNCE_STACK_FALLBACK_X,
            topY: ZC_SKILL_ANNOUNCE_STACK_FALLBACK_TOP_Y,
        };
        const anchorNode = this.options.skillAnnounceAnchor;
        const overlay = this.options.overlayLayer;
        if (!anchorNode || !anchorNode.isValid || !overlay) return fallback;
        const anchorRect = anchorNode.getComponent(UITransform);
        const overlayRect = overlay.getComponent(UITransform);
        if (!anchorRect || !overlayRect) return fallback;
        // 底边 = 中心 − 半高（`getBoundingBoxToWorld` 会跟着旋转/缩放，这里只做平移）。
        const bottomWorld = new Vec3(
            anchorNode.worldPosition.x,
            anchorNode.worldPosition.y - anchorRect.height * anchorRect.anchorY,
            0,
        );
        const local = overlayRect.convertToNodeSpaceAR(bottomWorld);
        return { x: local.x, topY: local.y - ZC_SKILL_ANNOUNCE_STACK_GAP };
    }

    /**
     * 建一条通报节点（挂全屏演出层；位置由 `renderSkillAnnounces` 每帧按槽位写）。
     * 卡面图取 `presentationArt.cardArtFrames`（整局预加载，与翻牌 / 传说横幅同一份）；还没图时照常建节点，之后 `refreshLegendCardArt` 补。
     */
    private createSkillAnnounce(announce: Readonly<ZCSkillAnnounce>): IZCSkillAnnounceNode | null {
        const layer = this.options.overlayLayer;
        if (!layer) return null;
        const art = this.options.presentationArt;
        const prefab = art.skillAnnouncePrefab ? art.skillAnnouncePrefab() : null;
        if (!prefab) return null;
        const parts = createZCSkillAnnounceNode(
            prefab,
            announce.cardId,
            announce.skillName,
            art.cardArtFrames.get(announce.cardId) ?? null,
            layer.layer,
        );
        const node = parts.root;
        node.setParent(layer);
        node.setSiblingIndex(layer.children.length - 1);
        //  层已在 `createZCSkillAnnounceNode` 里逐节点写过：`Node.layer` 不随 `setParent` 继承。
        //  首帧先落在槽位上，避免出现一帧 (0,0) 的残影（下一帧 render 会再写一次同样的值）。
        const anchor = this.skillAnnounceAnchorLocal();
        node.setPosition(anchor.x, zcSkillAnnounceSlotCenterY(anchor.topY, 0), 0);
        node.name = `SkillAnnounce_${announce.id}`;
        return parts;
    }

    /**
     * 注入 / 摘除选点阶段的【确认位置】按钮节点（`ZCGame` 借出时注入、归还时摘除）。
     * 摘除时必须显式置 `null`：`Node.destroy()` 当帧 `isValid` 仍为 true，只靠守卫会多写一帧坐标到正在销毁的节点。
     */
    setSpawnConfirmButton(node: Node | null): void {
        this.spawnConfirmButton = node;
    }

    /** 卡面帧到齐后补刷已经弹出来的横幅与小卡牌（帧表本身在控制器上，视图按 id 现取）。 卡视图要作废内容键，否则它缓存着"当时没有卡面图"的那一帧、会一直停在建筑图上。 */
    refreshLegendCardArt(): void {
        for (const view of this.legendBannerViews.values()) {
            if (view.isValid) view.setArtResolver((item) => this.resolveLegendArt(item));
        }
        if (this.killBannerView && this.killBannerView.isValid) this.killBannerView.refreshPortrait();
        if (this.artifactBannerView && this.artifactBannerView.isValid) this.artifactBannerView.refreshPortrait();
        for (const view of this.cardRevealViews.values()) {
            if (view.isValid) view.invalidateArt();
        }
        for (const parts of this.skillAnnounceNodes.values()) {
            refreshZCSkillAnnounceFrame(parts, this.options.presentationArt.cardArtFrames.get(parts.cardId) ?? null);
        }
    }

    /** 横幅使用阵容页的专属立绘 / 职业占位；资源尚未到货时回退兵种或建筑图。*/
    private resolveLegendArt(reveal: Readonly<ZCCardReveal>): SpriteFrame | null {
        const cardArt = this.options.presentationArt.legendRoleArtFrames.get(reveal.cardId) ?? null;
        if (cardArt) return cardArt;
        // 2. 老链：兵种 idle 立绘。
        if (reveal.unitId) {
            const frame = this.resolveUnitFrame(reveal.unitId);
            if (frame) return frame;
        }
        // 3. 建筑图（金矿 / 主城这类没有头像也没有产出兵种的卡）。
        return this.resolveBuildingFrame(reveal.cardId, reveal.building);
    }

    /** 本帧快照（描边染色用）。与 `UNIT_PRESENTATION_SCRATCH` 同口径：复用字段， 不在调用点新建闭包／对象。 */
    private territoryFrame: ZCGameRenderFrame | null = null;

    /** 逐格归属的稳定引用（整局一份，每帧直接传）。*/
    private readonly ownerForHex = this.territoryOwnerForHex.bind(this);

    /**
     * 逐格归属：领地底图与描边共用同一处实现（分开算会出现「底图一个色、轮廓另一个色」）。
     * 扫场期间用胜利方覆盖真实归属（纯表现，不回写模型）；中立且可开发 / 防御塔点位被某一方
     * 点亮的格子按点亮方染色。描边与图标天然同帧：同一处判据 + 同一次静态刷新。
     */
    private territoryOwnerForHex(id: number): ZCFaction {
        const sweepOwner = this.sweep.ownerForHex(id);
        if (sweepOwner) return sweepOwner;
        const territoryFrame = this.territoryFrame;
        const hex = territoryFrame ? territoryFrame.hexesById.get(id) : undefined;
        const owner = hex ? hex.state.owner : 'neutral';
        if (!hex) return territoryTintOwner(owner, false);
        return territoryTintOwner(owner, hex.canDevelop === true, hex.towerUnlockOwner ?? null);
    }

    /**
     * 选点阶段的逐格归属 / 选中集合 / 解锁格 / 基地邻格高亮 / 边界掩码 ——
     * 全是 `renderSpawnSelection` 每次整盘重算复用的工作集（重算由 `selection.revision` 驱动）：
     * 先 `clear` 再重填，禁止每次 `new`。`spawnHomeNeighborOwner` / `spawnSectionOwnerByHex`
     * 同时由 `resolveSpawnOwnerForHex` 只读。
    */
    private readonly spawnHomeNeighborOwner = new Map<number, ZCOwner>();
    private readonly spawnSectionOwnerByHex = new Map<number, ZCFaction>();
    private readonly spawnSelectedByHex = new Map<number, { owner: ZCOwner; confirmed: boolean }>();
    private readonly spawnUnlockedResources = new Set<number>();
    private readonly spawnPlayerBaseNeighbors = new Set<number>();
    private readonly spawnBoundaryMasks = new Map<number, number>();

    /** 整盘重算的缓存键：同一份 selection + 同一版本 + 相同提示开关与地图缩放时跳过。*/
    private spawnRenderSelection: ZCSpawnSelection | null = null;
    private spawnRenderRevision = -1;
    private spawnRenderHints = false;
    private spawnRenderScale = 0;

    /** 选点侧的逐格归属（稳定引用，整局一份）。*/
    private readonly spawnOwnerForHex = this.resolveSpawnOwnerForHex.bind(this);

    /** 选点：已选/已确认主城的邻格 → 该方，其次区域归属，最后中立。*/
    private resolveSpawnOwnerForHex(id: number): ZCFaction {
        return this.spawnHomeNeighborOwner.get(id)
            ?? this.spawnSectionOwnerByHex.get(id)
            ?? 'neutral';
    }

    /**
     * 兵种 id → 该兵种的 idle 立绘（带缓存），小卡牌卡面用。
     * 单位视觉 prefab 形状约定死：1 节点 + 1 `cc.Sprite`，`spriteFrame` 静态绑 `units/<兵种>/atlas/<兵种>-idle_0`。
     * 取不到就当没有立绘，卡面回退建筑图；`unitVisualPrefabs` 不是 Map 也算取不到，绝不抛错。
     */
    private resolveUnitFrame(unitId: string): SpriteFrame | null {
        return this.unitFrames.get(unitId) ?? null;
    }

    /** 地块、卡牌和横幅共用同一份本局建筑选图规则。*/
    private resolveBuildingFrame(cardId: string | null, building: string, _owner?: ZCFaction, towerId?: number): SpriteFrame | null {
        return zcBuildingArt(this.options.presentationArt, cardId, building, towerId);
    }

    /** 飘字使用连续表现时间，过期节点进入有界复用池。*/
    renderFloatTexts(frame: ZCGameRenderFrame): void {
        // 全局缺 prefab ⇒ 整条通道不生效，方法开头就退（循环内 return 会截断后续飘字渲染）。
        const floatTextPrefab = this.options.floatTextPrefab;
        if (!floatTextPrefab) return;
        const activeIds = this.floatIds;
        activeIds.clear();
        for (const text of frame.floatTexts) activeIds.add(text.id);
        for (const [sourceId, entityId] of this.floatTextEntityBySource) {
            if (activeIds.has(sourceId)) continue;
            this.removeEntity(entityId);
            this.floatTextEntityBySource.delete(sourceId);
        }
        for (const text of frame.floatTexts) {
            let entityId = this.floatTextEntityBySource.get(text.id);
            if (!entityId) {
                const node = this.pool.acquire('float', () => instantiate(floatTextPrefab));
                this.attachToMapLayer(node);
                // 位置由 ZCFloatTextView.render 每帧写（根节点承担世界定位），
                // 这里只清掉实例化可能带进来的坐标 / 缩放残留。
                node.setPosition(Vec3.ZERO);
                node.setScale(Vec3.ONE);
                node.name = `FloatText_${text.id}`;
                // 同上：视图组件在 ZCGameFloatText.prefab 上。
                const view = node.getComponent(ZCFloatTextView);
                entityId = this.createEntity(ZCRenderEntityKind.Float, text.id, node);
                this.pooledEntityKeys.set(entityId, 'float');
                this.floatTextViews.set(entityId, view);
                this.floatTextEntityBySource.set(text.id, entityId);
            }
            const view = this.floatTextViews.get(entityId);
            if (view) view.render(text, this.visualTime(frame));
        }
    }

    /**
     * 受击特效：与飘字同一套「按 id 对齐、新增即建、过期即回收」的池化写法。
     * 必须每帧刷：受击总共只有 0.15s，走 0.15s 节流会「闪一下、消失、再闪一下」。
     */
    renderHitFxs(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        this.effectPool.recycleHitFx(now);
        //  走 `syncHitFx` 而不是逐个 `playHitFx`：`frame.hitFxs` 是模型层整条存活队列
        // （0.15s 内每帧都在），逐帧重新 `play()` 会把动画 seek 回第 0 帧
 // ⇒ 受击特效「停顿在角色身上、播不动」（山猫反馈）。
        this.effectPool.syncHitFx(frame.hitFxs, now);
    }

    destroy(): void {
        this.setClaimableTileHighlight(false);
        this.claimableTileDrawnPoints.length = 0;
        this.clearSpawnRegionHints();
        this.spawnRenderSelection = null;
        this.spawnRenderRevision = -1;
        this.ownerCaptainSkins.clear();
        this.playerCaptainRespawnHeadFrame = null;
        this.sweep.clear();
        this.claimWave.clear();
        // 探针缓冲跨局残留会让下一局首帧沿用上一局的轮廓（内容恰好相同时直接 return）。
        this.invalidateSharedOutline();
        // 装饰不是 ECS 实体，下面的遍历收不到，必须显式摘。
        // 棋盘图层容器（`options.board`）与城墙层由调用方持有，随 HUD 一起销毁，这里不碰。
        this.clearDecor();
        // 击杀横栏是单例常驻节点，不进 ECS 也不进对象池，下面的遍历收不到，必须显式销毁。
        if (this.killBannerNode && this.killBannerNode.isValid) this.killBannerNode.destroy();
        this.killBannerNode = null;
        this.killBannerView = null;
        // 神器发动横栏同理：单例常驻，不进 ECS / 对象池，必须显式销毁。
        if (this.artifactBannerNode && this.artifactBannerNode.isValid) this.artifactBannerNode.destroy();
        this.artifactBannerNode = null;
        this.artifactBannerView = null;
        // 大招通报挂棋盘层、不进 ECS 也不进对象池，下面的遍历收不到，必须显式销毁并清表。
        for (const parts of this.skillAnnounceNodes.values()) {
            if (parts.root.isValid) parts.root.destroy();
        }
        this.skillAnnounceNodes.clear();
        // 中立资源飞行特效不进 ECS，下面的遍历收不到，必须显式销毁（挂 HUD 根，跨局残留会
        // 在下一局继续用上一局的起点/目标坐标算位移）。
        this.neutralRewardFx.clear();
        // 一次性表现件（出生/受击/阵亡特效）不进 ECS，下面的遍历收不到，必须显式销毁，
        // 否则节点泄漏到下一局。直接 destroy 不回池（紧接着 this.pool.destroy() 会销毁整池）。
        this.effectPool.destroy();
        // 减速脚印的画布是常驻单节点（不进 ECS / 对象池），同样要显式销毁。
        this.slowFootprints.destroy();
        // 墙砖不进 ECS（渲染派生的固定下标池），scene 遍历收不到，必须显式销毁；墙层容器由调用方持有。
        this.wallRenderer.destroy();
        // 提升到 BuildingOverlay / CooldownOverlay 的挂件已脱离地块子树，scene 遍历也收不到，
        // 必须显式销毁（棋盘容器虽随 HUD 销毁，这里自闭环更稳妥）。
        for (const node of this.reparentedNodes) {
            if (node.isValid) node.destroy();
        }
        this.reparentedNodes.length = 0;
        for (const scene of this.scene.values()) {
            if (scene.node.isValid) scene.node.destroy();
        }
        this.identity.clear();
        this.scene.clear();
        this.hexViews.clear();
        this.unitViews.clear();
        this.effectViews.clear();
        this.floatTextViews.clear();
        this.cardRevealViews.clear();
        this.shownPlayerCardReveals.clear();
        this.legendBannerViews.clear();
        this.hexEntityBySource.clear();
        this.unitEntityBySource.clear();
        this.effectEntityBySource.clear();
        this.floatTextEntityBySource.clear();
        this.cardRevealEntityBySource.clear();
        this.legendBannerEntityBySource.clear();
        this.pool.destroy();
        this.pooledEntityKeys.clear();
        this.unitIds.clear();
        this.effectIds.clear();
        this.effectStates.length = 0;
        this.floatIds.clear();
        this.cardRevealIds.clear();
        this.legendBannerIds.clear();
        this.buildingShakeHexes.clear();
        this.developableSpawnHexes.clear();
        this.healthBarTrailHexes.clear();
        this.pricePulseHexes.clear();
        this.unitInterpolator.clear();
        this.wallGeometry.clear();
        if (this.unitOutlineCopyMaterial) this.unitOutlineCopyMaterial.destroy();
        // 角色层是全局唯一的动态容器（不随棋盘 prefab 走），自己收。
        // 放在最后：单位节点先由 `pool.destroy()` 收干净，这里只销毁空壳，免得
        // 「先销毁父、子节点又被池回收去 setParent」变成挂到已销毁节点上。
        if (this.characterLayer && this.characterLayer.isValid) this.characterLayer.destroy();
        this.characterLayer = null;
        this.characterOrderSlots.length = 0;
        this.characterOrderDrawn.length = 0;
        this.characterOrderDrawnNodes.length = 0;
    }

    private createEntity(kind: ZCRenderEntityKind, sourceId: number, node: Node): number {
        const entityId = this.nextEntityId++;
        this.identity.set(entityId, { kind, sourceId });
        this.scene.set(entityId, { node });
        return entityId;
    }

    private removeEntity(entityId: number): void {
        const entity = this.scene.get(entityId);
        const node = entity ? entity.node : null;
        const key = this.pooledEntityKeys.get(entityId);
        if (node && node.isValid) {
            if (key !== undefined) this.pool.release(key, node);
            else node.destroy();
        }
        this.pooledEntityKeys.delete(entityId);
        this.identity.delete(entityId);
        this.scene.delete(entityId);
        this.hexViews.delete(entityId);
        this.unitViews.delete(entityId);
        this.effectViews.delete(entityId);
        this.floatTextViews.delete(entityId);
        this.cardRevealViews.delete(entityId);
        this.legendBannerViews.delete(entityId);
    }

    /**
     * 地块激活表现（开发成功后的「Y 上移 + 翻转」）每帧推进。
     * `renderHexSystem` 是 0.15s 节流，6.7fps 播不出翻面；只遍历当前有激活事件的格子，平时零开销。
     * 事件过期由模型 `prune` 摘掉，复位靠 `ZCHexView.render` 的 0.15s 兜底（同一条 `applyActivationFx`，幂等）。
     */
    private renderHexActivations(frame: ZCGameRenderFrame): void {
        const activations = frame.hexActivations;
        if (!activations.length) return;
        const now = this.visualTime(frame);
        for (const activation of activations) {
            const entityId = this.hexEntityBySource.get(activation.hexId);
            if (entityId === undefined) continue;
            const hex = frame.hexesById.get(activation.hexId);
            if (!hex) continue;
            const state = hex.state;
            // 与 `territoryOwnerForHex` 同源：侧面 / 地面光的底色必须和地块底色一致。
            const owner: ZCFaction = territoryTintOwner(state.owner, hex.canDevelop === true, hex.towerUnlockOwner ?? null);
            const view = this.hexViews.get(entityId);
            if (view) view.renderActivation(activation, now, owner);
        }
    }

    private renderHexSystem(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        // 逐格归属抽成具名方法（规范：不在调用点写内联闭包）；本帧 frame / now 走字段。
        this.territoryFrame = frame;
        // 本帧「刚开发成功」那次点击的脉冲起点：新点亮邻格的生成动画锚它才与脉冲同步
        // （模型在点击那一拍就翻了 `canDevelop`，而地块只按 0.15s 节流刷新）。
        const developPulseStartedAt = latestHexActivationStartedAt(frame.hexActivations);
        const boundaryMasks = buildTerritoryBoundaryMasks(this.map, this.ownerForHex, this.boundaryMasks);
        // buildTerritoryBoundaryMasks(this.map, this.ownerForHex)
        this.redrawSharedOutline(this.map, boundaryMasks);
        const renderArgs = this.hexRenderArgs;
        for (const state of frame.snapshot.hexes) {
            const entityId = this.hexEntityBySource.get(state.id);
            if (!entityId) continue;
            const hex = frame.hexesById.get(state.id);
            if (!hex) continue;
            const view = this.hexViews.get(entityId);
            if (!view) continue;
            renderArgs.state = state;
            renderArgs.canDevelop = hex.canDevelop;
            renderArgs.canBuildTower = hex.canBuildTower;
            renderArgs.towerUnlockOwner = hex.towerUnlockOwner ?? null;
            renderArgs.playerGold = frame.snapshot.playerGold;
            renderArgs.cooldown = hex.cooldown;
            renderArgs.now = now;
            renderArgs.hideNeutralResourceLabel = frame.mapConfig.cityMode === ZCCityMode.Select;
            // hideNeutralResourceLabel: frame.mapConfig.cityMode === 'select'
            renderArgs.boundaryMask = boundaryMasks.get(state.id) ?? 0;
            renderArgs.activation = hex.activation;
            // 复活中的主城：按格 id 直接命中（表里只有真在倒计时的那几格）。
            renderArgs.captainRespawn = frame.captainRespawns?.get(state.id) ?? null;
            renderArgs.developPulseStartedAt = developPulseStartedAt;
            view.render(renderArgs);
            // 刚点亮 ⇒ 挂进逐帧集合；播完或本来就没在播 ⇒ 出队（集合平时为空，判断极廉价）。
            if (view.isDevelopableSpawning()) this.developableSpawnHexes.add(state.id);
            else if (this.developableSpawnHexes.size) this.developableSpawnHexes.delete(state.id);
            // 血条刚掉血 ⇒ 同样挂进逐帧集合（白条 0.13s < 静态刷新的 0.15s 节流）。
            if (view.isHealthBarTrailAnimating()) this.healthBarTrailHexes.add(state.id);
            else if (this.healthBarTrailHexes.size) this.healthBarTrailHexes.delete(state.id);
            // 金币刚够买这一格 ⇒ 数字跳一次（每帧推进，播完出队）。
            if (view.isPricePulsing()) this.pricePulseHexes.add(state.id);
            else if (this.pricePulseHexes.size) this.pricePulseHexes.delete(state.id);
        }
    }

    /**
     * 新点亮邻格的生成动画每帧推进（需求：「新格子的生成动画和地块脉冲动画同步播放」）。
     * 动画只有 0.5s，走 0.15s 静态刷新只剩 3~4 帧，「长大」会变成「跳大」。
     */
    private renderDevelopableSpawns(frame: ZCGameRenderFrame): void {
        if (!this.developableSpawnHexes.size) return;
        const now = this.visualTime(frame);
        for (const hexId of this.developableSpawnHexes) {
            const view = this.hexViewOf(hexId);
            if (!view || !view.advanceDevelopableSpawn(now)) this.developableSpawnHexes.delete(hexId);
        }
    }

    /**
     * 地块血条的扣血白条每帧推进（需求：「被扣掉那段变白、0.13s 从右往左缩没」）。
     * 白条只有 0.13s，静态刷新会「闪一帧就没」；与 `renderDevelopableSpawns` 同一套集合机制。
     * 不读模型：只用 `ZCHexView` 缓存的 `lastBarRatio` + 时间轴重算宽度。
     */
    private renderHealthBarTrails(frame: ZCGameRenderFrame): void {
        if (!this.healthBarTrailHexes.size) return;
        const now = this.visualTime(frame);
        for (const hexId of this.healthBarTrailHexes) {
            const view = this.hexViewOf(hexId);
            if (!view || !view.advanceHealthBarTrail(now)) this.healthBarTrailHexes.delete(hexId);
        }
    }

    /**
     * 价格数字「刚买得起」的那一次弹跳每帧推进。
     *
     * 需求（2026-12-04）：「战斗中的金币充足时，切换成可购买状态时，数字跳动一次做切换动画」。
     * 触发在 `ZCHexView.renderContent`（金币 `false → true` 的上升沿），这里只负责推帧。
     */
    private renderPricePulses(frame: ZCGameRenderFrame): void {
        if (!this.pricePulseHexes.size) return;
        const now = this.visualTime(frame);
        for (const hexId of this.pricePulseHexes) {
            const view = this.hexViewOf(hexId);
            if (!view || !view.advancePricePulse(now)) this.pricePulseHexes.delete(hexId);
        }
    }

    /**
     * 主角复活环每帧推进。
     * 3 秒倒计时走 0.15s 静态刷新会被切成 20 段，环一跳 5%，像卡住的秒表。
     * 不维护队列：`frame.captainRespawns` 就是「本帧谁在复活」的权威列表，平时为空。
     */
    private renderCaptainRespawns(frame: ZCGameRenderFrame): void {
        const respawns = frame.captainRespawns;
        if (!respawns || !respawns.size) return;
        for (const info of respawns.values()) {
            const view = this.hexViewOf(info.hexId);
            if (view) view.advanceCaptainRespawn(info.progress, info.secondsLeft);
        }
    }

    /**
     * 把整盘领地轮廓汇总到 `OutlineLayer` 的单个 `cc.Graphics` 上。
     * 逐边判据（`boundaryMask` 的 bit 含义）在 `buildTerritoryBoundaryMasks`，这里只负责画。
     * 复用 `ownerForHex` + `boundaryMasks`（与地块底图同一套口径），保证底图与轮廓永远同色。
     * 调用点：`renderHexSystem` 与 `renderSpawnSelection`，都只在内容变化时调。
     */
    private redrawSharedOutline(
        //  具名类型用现成的 `ZCHexConfig`（两个调用点传的就是它）—— 不再内联形状、
        // 也不套 `Readonly<…>`（元素字段没人改，那层包装只是噪音；数组本身仍是只读视图）。
        hexes: readonly ZCHexConfig[],
        boundaryMasks: ReadonlyMap<number, number>,
        mode: ZCOutlineMode = ZCOutlineMode.Battle,
        selectedHexId: number | null = null,
    ): void {
        //  逐格归属按 `mode` 选一份现成的具名实现（原先由调用点各传一个内联闭包进来）。
        const ownerForHex = mode === ZCOutlineMode.Spawn ? this.spawnOwnerForHex : this.ownerForHex;
        //  prefab 上 `OutlineLayer` 必须挂 `cc.Graphics`。这里不崩而是直接不画 ——
        // 崩掉会让整个对局开不起来（`renderHexSystem` 是地块系统的入口），而"轮廓没画"
        // 是个能靠肉眼立刻发现的视觉缺陷。宁可少画也不要整局打不开。
        if (!this.outlineGraphics) return;
        // 先比内容，没变就连 Graphics 都不碰。
        // `renderStatic` 是 0.15s 一次的低频刷新，而 `Graphics.clear()` + 重新 stroke
        // 会重建整个渲染数据（顶点缓冲上传）。绝大多数刷新里归属没变（只是血条/飘字在动），
        // 无条件重建等于每 0.15s 白upload 一次整盘轮廓。
        //
        // 用「复用数组 + 逐项比」而不是拼字符串签名：字符串每次都要新建 ~1.5KB
        // （AGENTS.md 禁 update 路径分配），而数字哈希又有碰撞风险 ——
        // 一次漏更新就是「领地底色和轮廓颜色对不上」这种极难查的视觉错。
        //
        // 前三个数是阶段、玩家选中格与棋盘缩放；每格再压 id、阵营序号、mask、脉冲档位。
        // 选点格变化时即使领地 mask 没变，也必须重画内缩高亮。
        const probe = this.outlineProbe;
        const mapScale = Math.abs(this.options.mapLayer.scale.x) || 1;
        probe[0] = mode === ZCOutlineMode.Spawn ? 1 : 0;
        probe[1] = selectedHexId ?? -1;
        probe[2] = mapScale;
        let cursor = 3;
        for (const hex of hexes) {
            if (!hex.playable) continue;
            const mask = boundaryMasks.get(hex.id);
            const pulseLevel = mode === 'battle' ? this.sweep.pulseLevelOf(hex.id) : 0;
            if (!mask && hex.id !== selectedHexId && !pulseLevel) continue;
            probe[cursor] = hex.id;
            probe[cursor + 1] = ZCGameRenderWorld.FACTION_ORDER.indexOf(ownerForHex(hex.id)) + 1;
            probe[cursor + 2] = mask ?? 0;
            probe[cursor + 3] = pulseLevel;
            cursor += 4;
        }
        const drawn = this.outlineDrawn;
        if (cursor === drawn.length) {
            let same = true;
            for (let i = 0; i < cursor; i += 1) {
                if (probe[i] !== drawn[i]) {
                    same = false;
                    break;
                }
            }
            if (same) return;
        }
        for (let i = 0; i < cursor; i += 1) drawn[i] = probe[i];
        drawn.length = cursor;

        resetOutlineSegments();
        let selectedX = 0;
        let selectedY = 0;
        let hasSelectedHex = false;
        for (const hex of hexes) {
            if (!hex.playable) continue;
            const mask = boundaryMasks.get(hex.id);
            const pulseLevel = mode === 'battle' ? this.sweep.pulseLevelOf(hex.id) : 0;
            if (!mask && hex.id !== selectedHexId && !pulseLevel) continue;
            const x = mapToViewX(hex.x);
            const y = mapToViewY(hex.y);
            if (mask) appendHexOutlineSegments({
                centerX: x, centerY: y, owner: ownerForHex(hex.id), boundaryMask: mask,
            });
            if (pulseLevel) appendHexPulseOutlineSegments(x, y,
                ZCGameRenderWorld.SWEEP_PULSE_STYLES[ZCGameRenderWorld.FACTION_ORDER.indexOf(ownerForHex(hex.id))][pulseLevel]);
            if (hex.id === selectedHexId) {
                selectedX = x;
                selectedY = y;
                hasSelectedHex = true;
            }
        }
        if (hasSelectedHex) appendSelectedHexOutlineSegments(selectedX, selectedY);
        flushOutlineSegments(this.outlineGraphics);
    }

    /** 换局 / 换地图时强制下一次重画：探针缓冲跨局残留会让首帧沿用上一局的轮廓。*/
    invalidateSharedOutline(): void {
        this.outlineDrawn.length = 0;
        this.outlineProbe.length = 0;
    }

    /**
     * 开始结算扫场：建步号表，但一格都不染；幂等。
     * 起手不留亮格（`litStep = -1`）：镜头要先拉远到看得见整盘，否则玩家会先看到屏幕边莫名变了一格。
     * 返回 false = 这盘没有可染的格子（全是虚空），调用方别等它。
     */
    startVictorySweep(frame: ZCGameRenderFrame, winner: ZCOwner): boolean {
        const wasActive = this.sweep.active;
        const started = this.sweep.start(this.map, winner);
        if (started && !wasActive) this.renderHexSystem(frame);
        return started;
    }

    /**
     * 推进扫场；返回 true = 还在播，调用方要继续等、先别弹结算。
     * 只在点亮到新的一格时才重画：整盘 200 来格每帧无条件刷会白吃结算这几秒。
     */
    advanceVictorySweep(frame: ZCGameRenderFrame, dt: number): boolean {
        if (this.sweep.advance(dt)) this.renderHexSystem(frame);
        return this.sweep.isPlaying;
    }

    /**
     * 这段扫场的总时长（秒）；没在播返回 0。
     * 唯一用途：让结算胜负 UI 特效与地块翻转**同起同落**，与 `advanceVictorySweep` 同源，调用方不要另算。
     */
    get victorySweepSeconds(): number {
        return this.sweep.durationSeconds;
    }

    /** 中止扫场并把所有格子还原成真实归属的底色。 重开一局、退出对局都要调 —— 否则下一局的格子会带着上一局胜利方的颜色出场。 */
    clearVictorySweep(): void {
        this.sweep.clear();
        for (const view of this.hexViews.values()) view.setSweepOwner(null);
    }

    /**
     * 开始播「开局归属扩散」波：两座主城各自为圆心，把中立格底色从半区色逐个换成战斗底色。
     * 调用点在选点确认、正式对局建好之后；主城与邻格不入波，一帧直接到位。
     * `selection` 只为取「这一格属于哪个半区」，分区口径全在 `ZCSpawnSelection.regionOwnerOf`。
     * 必须在调用方把 `spawnSelection` 置空之前调。返回 false = 没有要染的格；已在播时幂等返回 true。
     */
    startTerritoryClaimWave(frame: ZCGameRenderFrame, selection: ZCSpawnSelection): boolean {
        const map = frame.mapConfig;
        if (!map.homes || map.homes.length === 0) return false;
        const states = frame.snapshot.hexes;
        const ownerById = new Map(states.map((state) => [state.id, state.owner] as const));
        return this.claimWave.start(
            this.map,
            map.homes,
            {
                ownerOf: (hexId) => ownerById.get(hexId) ?? 'neutral',
                sectionOwnerOf: (hexId) => selection.regionOwnerOf(hexId) ?? 'neutral',
                // 终点色与底图 / 轮廓同源：开局那一刻中立格都还不可开发，所以事实上全落回中立观感；
                // 走同一个 `territoryTintOwner` 是为了「万一它已经可开发」也不会在收工那一帧跳色。
                tintOwnerOf: (hexId) => {
                    const hex = frame.hexesById.get(hexId);
                    const canDevelop = hex ? hex.canDevelop === true : false;
                    return territoryTintOwner(ownerById.get(hexId) ?? 'neutral', canDevelop, hex?.towerUnlockOwner ?? null);
                },
            },
            this.visualTime(frame),
        );
    }

    /** 中止扩散波并把所有格交还常规渲染。 重开一局、退出对局都要调 —— 否则下一局的格子会带着上一局中途的过渡色出场。 */
    clearTerritoryClaimWave(): void {
        this.claimWave.clear();
    }

    private renderUnitSystem(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        this.effectPool.recycleSpawnFx(now);
        this.effectPool.recycleDeathFx(now);
        const activeIds = this.unitIds;
        activeIds.clear();
 // 本帧「悬空施法」的单位（`self_aura` 区域上的 `casterLiftPx`， 麻辣铁锅 102603
        //  「角色上移 30px」）。每帧重建：区域到期 ⇒ 下一帧就落回地面，不需要任何收尾逻辑。
        //  同一单位可能有多片区域（理论上），取最大值，不做累加 —— 累加会让叠两层时角色飞出画面。
        const liftByUnit = this.castLiftByUnit;
        liftByUnit.clear();
        for (const zone of frame.snapshot.groundZones ?? []) {
            const lift = zone.casterLiftPx ?? 0;
            if (!(lift > 0)) continue;
            const previous = liftByUnit.get(zone.sourceUnitId) ?? 0;
            if (lift > previous) liftByUnit.set(zone.sourceUnitId, lift);
        }
        for (const unit of frame.snapshot.units) activeIds.add(unit.id);
        for (const [sourceId, entityId] of this.unitEntityBySource) {
            if (activeIds.has(sourceId)) continue;
            // 光柱是这个单位节点的子节点：不先摘下来，它会跟着宿主进池，
            // 表现为「人没了原地还立着光柱」，更糟的是复用时挂到别的单位身上。
            const sceneEntity = this.scene.get(entityId);
            const unitNode = sceneEntity ? sceneEntity.node : null;
            if (unitNode) this.effectPool.detachSpawnFxOf(unitNode);
            this.removeEntity(entityId);
            this.unitEntityBySource.delete(sourceId);
            this.unitInterpolator.forget(sourceId);
            // 单位已彻底从快照移除，清掉阵亡去重记录（为下一局/再次出现腾位）。
            this.effectPool.clearDeadFxPending(sourceId);
        }
        for (const unit of frame.snapshot.units) this.renderUnitEntity(unit, frame);
        //  脚印的淡出 / 掐尾每帧推一次（整层一个 Graphics，只在有足迹时重画）。
        //  必须排在单位之后：这一拍新建的脚印和刚走过的位置同一帧落盘，不会晚一帧。
        this.slowFootprints.advance(now);
    }

    private renderUnitEntity(unit: DeepReadonly<ZCUnitState>, frame: ZCGameRenderFrame): void {
        const definition = frame.unitDefinitionsById.get(unit.unitId) ?? resolveUnitDefinition(unit.unitId);
        let entityId = this.unitEntityBySource.get(unit.id);
        const isBirth = entityId === undefined;
        if (!entityId) {
            if (!this.options.unitPrefab) return;
            const captainSkinId = unit.captain ? this.ownerCaptainSkins.get(unit.owner) : undefined;
            const skinSkeletonData = captainSkinId !== undefined
                ? (this.options.presentationArt.captainSkinSkeletons?.get(captainSkinId) ?? null)
                : null;
            // 同为 unitId=1001 的多席主角可能穿不同皮肤，池键带 skinId 避免跨席复用反复拆建骨架。
            const key = skinSkeletonData ? `unit:${unit.unitId}:skin:${captainSkinId}` : `unit:${unit.unitId}`;
            const node = this.pool.acquire(key, () => instantiate(this.options.unitPrefab));
            this.attachToCharacterLayer(node);
            node.setScale(Vec3.ONE);
            node.name = `Unit_${unit.id}`;
            // 同上：视图组件在 ZCGameUnit.prefab 上。
            const view = node.getComponent(ZCUnitView);
            view.setOutlineCopyMaterial(this.unitOutlineCopyMaterial);
            // 第二个参数是卡表 `pvpCard.prefabSize`（美术等比缩放，解析层永远给值、
            // 表里留空按 1）。 从 `definition` 取、不是从 prefab 取：同一个 prefab
            // 可能被多张卡共用（女猎手/泰兰德、冰法师/吉安娜…），体型是按卡配的。
            // 注入本局资源表；尺寸仍读取 definition.prefabSize。
            view.setPresentationArt(this.options.presentationArt);
            view.initialize(definition, skinSkeletonData);
            entityId = this.createEntity(ZCRenderEntityKind.Unit, unit.id, node);
            this.pooledEntityKeys.set(entityId, key);
            this.unitViews.set(entityId, view);
            this.unitEntityBySource.set(unit.id, entityId);
            //  绘制顺序不在这里摆：出生顺序不再是层序，`renderCharacterOrder` 每帧按
 // 「层 + 屏幕 y」重排。分身的「垫在普通单位之下」
            //  已经由 `zcCharacterTierOf` 的 tier 0 承接，不再需要出生时插队。
        }
        const currentPosition = this.unitPosition(unit);
        const { x, y } = this.unitInterpolator.positionOf(unit, frame, currentPosition.x, currentPosition.y);
        // 复用同一个 presentation 对象（见 UNIT_PRESENTATION_SCRATCH 的说明）：
        // 视图同步取字段、不持有引用，所以每帧覆写是安全的。
        const presentation = ZCGameRenderWorld.UNIT_PRESENTATION_SCRATCH;
        presentation.unit = unit;
        presentation.definition = definition;
        presentation.x = mapToViewX(x);
        presentation.y = mapToViewY(y);
        presentation.now = this.visualTime(frame);
        //  每帧都要显式写：`presentation` 是复用的同一个对象，漏写会把上一个单位的
        //  悬空高度带到这个单位身上（表现为随机某个兵凭空浮起来）。
        presentation.castLiftPx = this.castLiftByUnit.get(unit.id) ?? 0;
        const flight = unit.portalFlight;
        if (flight && unit.battleState !== ZCUnitBattleState.Dead && portalFlightProgress(flight.startedAt, presentation.now) < 1) {
            const progress = portalFlightProgress(flight.startedAt, presentation.now);
            const from = frame.mapConfig.hexes[flight.fromHexId];
            presentation.x = mapToViewX(from.x + (unit.freeX - from.x) * progress);
            presentation.y = mapToViewY(from.y + (unit.freeY - from.y) * progress) + portalFlightLift(progress);
        }
        const unitView = this.unitViews.get(entityId);
        if (unitView) unitView.render(presentation);
        // 出生光柱挂到单位节点下（不是 mapLayer 的兄弟），这样它自动跟着插值后的位置走。
        if (isBirth) {
 // 被收服的野怪：沿用同一套出生光柱，但放大到 130%（口径
            //  「沿用生成特效，放大成 130%」）。其余单位传 1 ⇒ 一个像素都不变。
            this.effectPool.playSpawnFx(this.scene.get(entityId).node, presentation.now,
                unit.neutralReinforcement ? ZC_TAMED_SPAWN_FX_SCALE : 1);
            // 新兵自己原地抖一下（Y 拉 110% 回落、再 X 拉 110% 回落）。
            if (unitView) unitView.playSpawnShake(presentation.now);
 // 生成它的建筑也抖一下（需求 row5）：兵营产兵倒计时结束时，
            // 建筑模型（根下的 BuildingIcon）同样「先 Y 后 X」抖一次。
            //
            // 判据用「出生单位的 `sourceHexId` 这一格的建筑是不是兵营」，不用「有没有冷却环」——
            // 主城 / 金矿也有环（收入 / 产出），而这条路要的是产兵建筑抖；
            // 主城 / 金矿的抖动走的是产金那条表现事件，两者别混。
            const barracksHexId = unit.portalFlight ? unit.portalFlight.barracksHexId : unit.sourceHexId;
            const barracksHex = frame.hexesById.get(barracksHexId);
            if (barracksHex && barracksHex.state.building === ZCBuildingType.Barracks) {
                this.triggerBuildingShake(barracksHexId, presentation.now);
            }
        }
        // 阵亡特效：判死那一帧播，坐标取 `presentation.x/y`（视图坐标，已含插值）。
        // 挂 mapLayer 不挂宿主、按 unitId 去重只播一次 —— 口径都在 `ZCEffectPool.playDeathFx`。
        if (unit.battleState === ZCUnitBattleState.Dead) {
            this.effectPool.playDeathFx(presentation.x, presentation.y, unit.id, this.visualTime(frame));
        }
        //  减速脚印：坐标必须用上面这份插值后的 `presentation.x/y`（和单位节点同源，
        //  否则会差半格）；死掉的那一帧不落新脚印，残留的几枚照常淡出。
        this.slowFootprints.track(
            unit.id, presentation.x, presentation.y,
            unit.battleState !== ZCUnitBattleState.Dead
                && frame.slowedUnitIds !== undefined && frame.slowedUnitIds.has(unit.id),
            presentation.now,
        );
    }

    /** 选点结束后抽签结果才落定；复用棋盘时须在首次战斗渲染前补齐兵团绑定。*/
    syncResolvedResources(resources: readonly ZCMapResolvedResource[]): void {
        this.resourceItemByHex.clear();
        for (const resource of resources) this.resourceItemByHex.set(resource.hexId, resource.itemId);
        for (const [hexId, entityId] of this.hexEntityBySource) {
            const view = this.hexViews.get(entityId);
            if (view) this.injectResourceUnits(view, hexId);
        }
    }

    /**
     * 把「兵团」资源点要站的骨骼喂给地块视图。
     * 卡 id 与数量逐格取自资源项（`param.resId` / `param.value`），骨骼 prefab 走既有 `unitVisualPrefabs`。
     * 不是兵团项 / 卡没单位 prefab ⇒ 喂 `null`，视图退回图标或文字兜底。
     */
    private injectResourceUnits(view: ZCHexView, hexId: number): void {
        const item = neutralResourceItemOf(this.resourceItemByHex.get(hexId));
        const feature = item ? item.feature : undefined;
        view.setGateCooldownSeconds(feature ? (feature.cooldownSeconds ?? feature.gates?.[0]?.cooldownSeconds ?? 0) : 0);
        view.setPortalUses(feature && feature.uses !== undefined ? feature.uses : 0);
        view.setMowerSpeed(feature && feature.speed !== undefined ? feature.speed : 0);
        const monster = item ? item.visual === ZCNeutralResourceVisual.Monster : false;
        const cardId = monster && feature ? feature.resId
            : item && item.visual === ZCNeutralResourceVisual.UnitCap ? item.cardId : null;
        const prefabs = this.options.unitVisualPrefabs as ReadonlyMap<ZCUnitId, Prefab> | undefined;
        const card = findCatalogCard(cardId);
        const unitId = (card && card.unitId ? card.unitId : cardId) as ZCUnitId;
        const prefab = unitId && prefabs ? prefabs.get(unitId) ?? null : null;
        const unitCount = monster ? 1 : (item && item.unitCount !== undefined ? item.unitCount : 0);
        // 体型系数与战场同源（`pvpCard.prefabSize`，经卡目录）：中立格上的兵要跟卡牌默认体型一样大。
        //  不能读 `resolveUnitDefinition` —— 那条在「表里少配一列」时会抛错，
        //  而这里只是画一格待机预览，不该把整局拖崩；卡目录的 `prefabSize` 解析层必给值。
        const unitPrefabSize = card ? card.prefabSize : 1;
        view.setResourceUnits(cardId ?? '', prefab, unitCount,
            monster && unitId ? resolveUnitDefinition(unitId) : null,
            unitPrefabSize);
    }

    private unitPosition(unit: DeepReadonly<ZCUnitState>): { x: number; y: number } {
        // 模型在所有移动状态都更新连续坐标；切到等待/攻击时格子进度会被清零。
        if (Number.isFinite(unit.freeX) && Number.isFinite(unit.freeY)) {
            //  写进复用对象而不是返回新字面量：这段每帧每单位各跑一次
            // （46 单位 × 60 帧 ≈ 2800 个/秒），返回 `{x,y}` 正是 AGENTS.md 禁止的
            // 「update 路径分配临时对象」。调用方 `renderUnitEntity` 立刻解构取走、不持有，
            // 所以单例复用一个 scratch 是安全的（非重入）。
            const scratch = ZCGameRenderWorld.UNIT_POSITION_SCRATCH;
            scratch.x = unit.freeX;
            scratch.y = unit.freeY;
            return scratch;
        }
        // 仅兼容没有连续坐标的旧快照。
        const source = this.map[unit.sourceHexId];
        const target = unit.targetHexId === null ? source : this.map[unit.targetHexId];
        const legacy = ZCGameRenderWorld.UNIT_POSITION_SCRATCH;
        legacy.x = source.x + (target.x - source.x) * unit.progress;
        legacy.y = source.y + (target.y - source.y) * unit.progress;
        return legacy;
    }

    /**
     * 动态对象挂到 `mapLayer` 末尾（新建即置顶）并继承 layer。
     * 顺序固定：先 `setParent`（此时 `children.length` 才含本节点）→ 置顶 → 同步 layer。
     * 地面特效不走这里（要插到棋盘之后，见 `zcCombatEffectSiblingIndex`）。
     */
    private attachToMapLayer(node: Node): void {
        node.setParent(this.options.mapLayer);
        node.setSiblingIndex(this.options.mapLayer.children.length - 1);
        node.layer = this.options.mapLayer.layer;
    }

    /** 角色（单位 / 野怪）挂到角色层。层不可用（单测桩没走 `initialize`）时退回 `mapLayer`， 此时不排序 —— 宁可维持「出生顺序」的旧样子，也不要按猜的父节点乱挂。 */
    private attachToCharacterLayer(node: Node): void {
        const layer = this.characterLayer;
        if (!layer || !layer.isValid) {
            this.attachToMapLayer(node);
            return;
        }
        node.setParent(layer);
        node.setSiblingIndex(layer.children.length - 1);
        node.layer = layer.layer;
    }

    /**
     * 角色层：`mapLayer` 里一个只装角色的容器，位置贴在棋盘之后（见 `characterLayer` 字段注释）。
     * 已经建好就直接复用 —— `initialize` 换局会重跑，但层跟着渲染世界走、不该重建。
     */
    private ensureCharacterLayer(): Node | null {
        if (this.characterLayer && this.characterLayer.isValid) return this.characterLayer;
        const mapLayer = this.options.mapLayer;
        const board = this.options.board;
        if (!mapLayer || !board) return null;
        const layer = new Node('CharacterLayer');
        layer.layer = mapLayer.layer;
        layer.addComponent(UITransform);
        layer.setParent(mapLayer);
        layer.setPosition(Vec3.ZERO);
        //  棋盘之后第一位。地面特效（`ground`）插到 `boardIndex + 1` 会把本层顶到 `+2`
 // ⇒ 地上的火圈 / 光斑仍在角色脚底，与的层序口径一致。
        layer.setSiblingIndex(board.getSiblingIndex() + 1);
        this.characterLayer = layer;
        return layer;
    }

    /**
     * 角色之间谁盖谁（四条口径）：分身垫最底；地面按 y；飞行与中立野怪在地面之上；y 大的先画。
     * 每帧重排而不是排一次：单位在走、野怪在巡逻，y 一直在变；但顺序没变就一个 `setSiblingIndex` 都不写。
     * 血条 / 描边不单独排：单位的跟着子节点走，野怪的血条与按钮由 `ZCHexView` 挂进角色层（`extras`）。
     */
    private renderCharacterOrder(frame: ZCGameRenderFrame): void {
        const layer = this.characterLayer;
        if (!layer || !layer.isValid) return;
        const slots = this.characterOrderSlots;
        let count = 0;
        for (const unit of frame.snapshot.units) {
            const entityId = this.unitEntityBySource.get(unit.id);
            if (entityId === undefined) continue;
            const node = this.scene.get(entityId)?.node;
            if (!node || !node.isValid || node.parent !== layer) continue;
            const definition = frame.unitDefinitionsById.get(unit.unitId);
            count = this.pushCharacterSlot(count, unit.id,
                zcCharacterTierOf({
                    summon: unit.summonMasterId !== undefined,
                    flying: definition ? definition.flying === true : false,
                }), node.position.y, node, null);
        }
        for (const hex of this.neutralFeatureHexStates.values()) {
            const entityId = this.hexEntityBySource.get(hex.id);
            if (entityId === undefined) continue;
            const view = this.hexViews.get(entityId);
            if (!view) continue;
            const body = view.monsterBodyNode;
            if (!body || !body.isValid || !body.active || body.parent !== layer) continue;
 // 野怪整体算「空中层」（口径 2）：不参与地面单位的 y 混排。
            //  id 取负数 ⇒ 同 y 时垫在单位之下，且与 `unit.id`（正数）不会撞。
            count = this.pushCharacterSlot(count, -(hex.id + 1),
                zcCharacterTierOf({ monster: true }), body.position.y, body, view.monsterTrailingNodes);
        }
        const sorted = this.characterOrderSort;
        sorted.length = count;
        for (let i = 0; i < count; i += 1) sorted[i] = slots[i];
        sorted.sort(zcCharacterDrawOrder);

        // 与上一帧完全一致（同样的角色、同样的先后、同样的组内节点数、同样的节点）⇒ 不写兄弟序。
        const drawn = this.characterOrderDrawn;
        const drawnNodes = this.characterOrderDrawnNodes;
        let same = drawn.length === count * 2;
        if (same) {
            let cursor = 0;
            for (let i = 0; i < count && same; i += 1) {
                const slot = sorted[i];
                if (drawn[cursor] !== slot.id) { same = false; break; }
                cursor += 1;
                const extraCount = slot.extras ? slot.extras.length : 0;
                if (drawn[cursor] !== extraCount) { same = false; break; }
                cursor += 1;
                //  节点换过（野怪重建骨骼 / 单位实体被回收再建）也必须重排：新节点出生时
                //  挂在角色层末位，光比 id 会漏掉「同一个 id、换了一个节点」。
                if (drawnNodes[i] !== slot.primary) { same = false; break; }
            }
        }
        if (same) return;
        drawn.length = 0;
        drawnNodes.length = 0;
        let index = 0;
        for (let i = 0; i < count; i += 1) {
            const slot = sorted[i];
            const primary = slot.primary;
            if (primary && primary.isValid && primary.parent === layer) {
                //  升序落位：前面 i-1 个已在自己位子上，这里读到的当前下标是准的。
                if (primary.getSiblingIndex() !== index) primary.setSiblingIndex(index);
                index += 1;
            }
            const extras = slot.extras;
            const extraCount = extras ? extras.length : 0;
            for (let e = 0; e < extraCount; e += 1) {
                const node = extras![e];
                if (!node || !node.isValid || node.parent !== layer) continue;
                if (node.getSiblingIndex() !== index) node.setSiblingIndex(index);
                index += 1;
            }
            drawn.push(slot.id, extraCount);
            drawnNodes.push(primary);
        }
    }

    /** 往槽位池里放一个角色；复用到已有对象，避免每帧新建（返回新的计数）。*/
    private pushCharacterSlot(
        count: number,
        id: number,
        tier: ZCCharacterTier,
        y: number,
        primary: Node | null,
        extras: readonly Node[] | null,
    ): number {
        let slot = this.characterOrderSlots[count];
        if (!slot) {
            slot = { tier, y, id, primary, extras };
            this.characterOrderSlots[count] = slot;
        } else {
            slot.tier = tier;
            slot.y = y;
            slot.id = id;
            slot.primary = primary;
            slot.extras = extras;
        }
        return count + 1;
    }

    private renderEffectSystem(frame: ZCGameRenderFrame): void {
        // 全局缺 prefab ⇒ 整条通道不生效，方法开头就退（循环内 return 会截断后续特效渲染）。
        const effectPrefab = this.options.effectPrefab;
        if (!effectPrefab) return;
        const activeIds = this.effectIds;
        activeIds.clear();
        this.effectStates.length = 0;
 // 「还没到点」的事件整条不建节点（五雷轰顶「逐道出现」）。
        //
        //  `startedAt` 允许落在未来：`ZCAttackResolutionSystem.castBoltLine` 一口气推 5 条
        //  `area` 事件，只靠 `startedAt = now + index × boltInterval` 排先后（判伤
        //  `nextWaveAt` 也各自错开）。这里原来无条件 `acquire` + `initialize`，而
        //  `initialize → mountVisual` 会立刻 `animation.stop()/play(默认 clip)` ⇒ 5 道雷在
        //  同一帧全部亮起、动画同拍，`ZCCombatEffectView.render` 又把负进度钳成 0
 // ⇒ 看到的就是「视觉上同时出现」（第三次反馈；间隔改 0.15s 只改到了判伤）。
        //  到点后才建节点：出现时刻自然逐道错开，动画也从第 0 帧起播。
        const now = this.visualTime(frame);
        for (const event of frame.snapshot.combatEvents) {
            if (!zcCombatEffectEntered(event.startedAt, now)) continue;
            this.effectStates.push(event);
        }
        const projectiles = frame.snapshot.projectiles;
        if (projectiles) {
            //  弹道同理：`ZCProjectileSystem` 允许「延迟出发」（`startedAt` 落在未来，见其
            //  `startedAt >= context.now` 分支），到点前不该先在屏幕上占一个弹头。
            for (const projectile of projectiles) {
                if (!zcCombatEffectEntered(projectile.startedAt, now)) continue;
                this.effectStates.push(projectile);
            }
        }
        for (const event of this.effectStates) activeIds.add(event.id);
        for (const [sourceId, entityId] of this.effectEntityBySource) {
            if (activeIds.has(sourceId)) continue;
            this.removeEntity(entityId);
            this.effectEntityBySource.delete(sourceId);
        }
        for (const event of this.effectStates) {
            let entityId = this.effectEntityBySource.get(event.id);
            if (!entityId) {
                const key = `effect:${event.effectPrefabPath ?? ''}`;
                const node = this.pool.acquire(key, () => instantiate(effectPrefab));
                node.setParent(this.options.mapLayer);
 // 层序：地面区域特效要压在所有角色之下（「形成火焰在脚底的视角」）。
                // `mapLayer` 里没有「单位层」这种容器，单位 / 飘字 / 卡牌 / 受击特效全是平铺的兄弟节点，
                // 规则是「新建就置顶」= 谁后创建谁在上 ⇒ 地面特效必须显式插队到棋盘之后，
                // 靠创建顺序会出现"角色晚一帧出生就把火盖回去"的抖动。
 // `area` 里也会出现生物本体（鹿神守护的小鹿），按路径登记了例外，
                // 所以走 `zcCombatEffectLayerOfPath`；未登记路径的结果与只看事件类型逐字相同。
                node.setSiblingIndex(zcCombatEffectSiblingIndex(
                    zcCombatEffectLayerOfPath(event.type, event.effectPrefabPath),
                    this.options.board.getSiblingIndex(),
                    this.options.mapLayer.children.length,
                ));
                node.layer = this.options.mapLayer.layer;
                // 初值也走 `ZCCombatEffectPlacement`：`ZCCombatEffectView.render` 每帧会用同一个
                // 函数重设一次，两边不同源的话第一帧会先闪在旧位置（近战贴出手点 / 中点的差别）。
                const anchorPoint = zcCombatEffectAnchorPoint(event, zcCombatEffectAnchorOf(event.effectPrefabPath));
                node.setPosition(new Vec3(mapToViewX(anchorPoint.x), mapToViewY(anchorPoint.y), 0));
                node.setScale(Vec3.ONE);
                node.name = `SkillEffect_${event.skillId}_${event.id}`;
                // 同上：视图组件在 ZCGameEffect.prefab 上。
                const view = node.getComponent(ZCCombatEffectView);
                view.initialize(event.effectPrefabPath ? this.effectVisualPrefabs.get(event.effectPrefabPath) || null : null,
                    !!this.options.allowGenericEffects && !!event.effectPrefabPath,
                    //  光束类特效（镭射飞龙）按路径认：同一份美术被普攻与「镭射死光」共用，
                    //  配一次两条都对；见 `ZCBeamEffect`。
                    event.effectPrefabPath,
 // 事件级染色：文明之火复用灼热地带的图但要蓝色，
                    //  而火焰树妖自己的灼热地带保持紫 ⇒ 颜色跟着事件走，不覆盖路径表。
                    event.tint,
                    event.effectPrefabPath ? this.options.projectileTrailFrames?.get(event.effectPrefabPath) : undefined);
                entityId = this.createEntity(ZCRenderEntityKind.Effect, event.id, node);
                this.pooledEntityKeys.set(entityId, key);
                this.effectViews.set(entityId, view);
                this.effectEntityBySource.set(event.id, entityId);
                //  诊断4.：导弹特效节点建出来的这一拍，本局特效清单里到底有没有这份美术。
                if (event.effectPrefabPath && event.effectPrefabPath.includes('导弹')) {
                    const effectPrefab = this.effectVisualPrefabs.get(event.effectPrefabPath);
                    missileLog('视图', `创建导弹特效节点 #${event.id}（${event.type}）`
                        + ` prefab=${effectPrefab ? effectPrefab.name : '取不到（走按需补载）'}`
                        + ` hasVisual=${view.hasVisual}`
                        + ` pos=(${node.position.x.toFixed(1)},${node.position.y.toFixed(1)})`
                        + ` sibling=${node.getSiblingIndex()} active=${node.active}`);
                }
            }
            const projectile = event.type === ZCCombatEventType.Projectile && 'velocityX' in event ? event as Readonly<ZCProjectileState> : undefined;
            const alpha = frame.interpolationAlpha;
            const view = this.effectViews.get(entityId);
            if (view && !view.hasVisual && event.effectPrefabPath) {
                this.resolveMissingEffectArt(view, event.effectPrefabPath, now);
            }
            if (view) view.render(event, now, projectile, alpha);
 // 跟随被挂上的单位（巨力坚果「巨力护盾」停在原地）。
            //  🔴 必须在 `view.render` **之后**写：它每帧会用事件里的固定坐标重设一次位置。
            if (event.followSourceUnit) this.followSourceUnitPosition(event, entityId);
            //  诊断5.：首帧渲染后的节点真实状态（挂上了却在屏幕外 / 缩放 0 / 子节点不激活，
            //  三种都表现为「看不见」而日志一片安静）。
            if (view && event.effectPrefabPath && event.effectPrefabPath.includes('导弹') && !this.missileDiagFrameLogged.has(event.id)) {
                this.missileDiagFrameLogged.add(event.id);
                const sceneEntity = this.scene.get(entityId);
                const node = sceneEntity ? sceneEntity.node : null;
                const child = node && node.children.length > 0 ? node.children[0] : null;
                missileLog('视图', `导弹特效首帧 #${event.id}`
                    + ` 节点=${node ? node.name : 'null'} active=${node ? node.active : false}`
                    + ` pos=(${node ? node.position.x.toFixed(1) : '0'},${node ? node.position.y.toFixed(1) : '0'})`
                    + ` scale=(${node ? node.scale.x.toFixed(2) : '0'},${node ? node.scale.y.toFixed(2) : '0'})`
                    + ` angle=${node ? node.angle.toFixed(1) : '0'}`
                    + ` 子=${child ? `${child.name}/active=${child.active}/scale=${child.scale.x.toFixed(2)}` : '无'}`
                    + ` hasVisual=${view.hasVisual}`);
            }
        }
    }

    /**
     * 把「挂在身上的持续表现」搬到**被挂单位**的当前坐标（需求：「护盾特效没有根据角色移动，停留在了原地」）。
     * ① 用世界坐标中转：单位在 `CharacterLayer`、特效在 `mapLayer`，直接抄局部坐标会错位。
     * ② 位置取单位节点而非快照 `freeX/freeY`：节点已有逐帧插值，用快照会在插值帧间滞后。
     * ③ 不换父级：层序规则与回收路径都不用改，单位被回收也不会把特效带走；单位已离场 ⇒ 保持第一帧落位。
     */
    private followSourceUnitPosition(
        event: Readonly<ZCCombatEvent> | Readonly<ZCProjectileState>,
        entityId: number,
    ): void {
        const unitEntityId = this.unitEntityBySource.get(event.sourceUnitId);
        if (unitEntityId === undefined) return;
        const unitEntity = this.scene.get(unitEntityId);
        const effectEntity = this.scene.get(entityId);
        const unitNode = unitEntity ? unitEntity.node : null;
        const effectNode = effectEntity ? effectEntity.node : null;
        if (!unitNode || !unitNode.isValid || !effectNode || !effectNode.isValid) return;
        const world = unitNode.worldPosition;
        effectNode.setWorldPosition(world.x, world.y, effectNode.worldPosition.z);
    }

    /**
     * 特效美术「到货即挂」+「没在清单就按需补载」，两个缺口合在这一个入口。
     * 1. 后补没挂：渐进局首帧 `effectVisualPrefabs` 为空 Map，节点以 `visualNode === null` 建出；原逻辑只在建节点时 `initialize` 一次，后补到货没人再挂。
     * 2. 压根没被要求加载：清单按后端英雄名单过滤，兵营产兵 / 波次兵 / GM 临时兵不在名单里 ⇒ 永久消失且不报错。
     * 单位侧早有同型按需补载（`ZCUnitView.resolveVisual`），特效侧对齐它。
     */
    private resolveMissingEffectArt(view: ZCCombatEffectView, path: string, now: number): void {
        const late = this.effectVisualPrefabs.get(path);
        if (late) { view.attachVisualPrefab(late); return; }
        const since = this.missingEffectArtSince.get(path);
        if (since === undefined) {
            this.missingEffectArtSince.set(path, now);
            if (!this.missingEffectArtRequested.has(path)) {
                this.missingEffectArtRequested.add(path);
                //  请求在第一次取不到时就发（此刻正有一发子弹在飞，晚一帧就飞完了）；
                //  控制器去重（pending / loaded 两个集合），失败也不会反复重试打网络。
                EventMgr.instance.emit(ZCGameUiEvent.RequestEffectArt, path);
                if (ZCDC_LOG_DIAGNOSTICS) console.info(`[ZCGameRenderWorld] 本局特效清单里没有这条美术，已按需补载：${path}`);
            }
            return;
        }
        if (!this.missingEffectArtWarned.has(path) && now - since >= EFFECT_ART_MISSING_WARN_SECONDS) {
            this.missingEffectArtWarned.add(path);
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCGameRenderWorld] 技能特效美术补载后仍取不到，只能画通用短线'
                + `（${EFFECT_ART_MISSING_WARN_SECONDS}s 仍未到货：没交图 / 路径写错 / 加载失败）：${path}`);
        }
    }

    /**
     * 按需补载到货：把 prefab 并进本局特效表，下一次 {@link resolveMissingEffectArt} 就会挂上。
     *
     * 只做表内合并，不直接找节点挂：同一路径此刻可能有好几发子弹在飞（AOE 弹幕），
     * 由各自的渲染循环在下一帧统一补挂，避免这里找不到节点、或在销毁中的节点上操作。
    */
    applyEffectPrefab(path: string, prefab: Prefab): void {
        if (!path || !prefab) return;
        if (this.effectVisualPrefabs.get(path) === prefab) return;
        const prefabs = new Map(this.effectVisualPrefabs);
        prefabs.set(path, prefab);
        this.effectVisualPrefabs = prefabs;
        this.missingEffectArtRequested.delete(path);
        this.missingEffectArtSince.delete(path);
        this.missingEffectArtWarned.delete(path);
    }

    private visualTime(frame: ZCGameRenderFrame): number {
        return frame.snapshot.elapsedSeconds + (frame.snapshot.status === ZCGameStatus.Playing ? frame.snapshot.pendingSeconds ?? 0 : 0);
    }

}
