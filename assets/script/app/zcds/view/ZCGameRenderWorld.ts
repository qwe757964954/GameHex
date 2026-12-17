import { ZCDC_LOG_DIAGNOSTICS, ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { missileLog } from '../ZCMissileSkillDiagnostics';
import { hexGridDistance, buildHexGridLayout } from '../../../core/hex/HexGridLayout';
import { zcMonsterPosition } from '../model/systems/ZCNeutralFeatureSystem';
import type { IZCDeferredBattleArt } from '../application/ZCGamePreparedResources';
import { Color, EffectAsset, game, Graphics, instantiate, Material, Node, Prefab, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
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
import { drawHexClickFx, ZC_HEX_CLICK_FX_SECONDS, zcIsPlayerClickActivation } from './ZCHexClickFx';
import {
    drawArtifactChargeFly,
    zcArtifactFlyBuildPath,
    zcArtifactFlyTotalSeconds,
    ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT,
    type ZCArtifactFlyPath,
} from './ZCArtifactChargeFlyFx';
import { ZCCharacterTier, zcCharacterDrawOrder, zcCharacterTierOf } from '../model/ZCCharacterDrawOrder';
import { ZCGameUiEvent } from '../application/ZCGameHudEvents';
import { EventMgr } from '../../../framework/event/EventMgr';
import { reportGuideComplete } from '../../guide/application/GuideEvents';
import type { ZCSpawnSelection } from '../model/ZCSpawnSelection';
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
import { ZCNeutralRewardFx } from './ZCNeutralRewardFx';
import { ZC_CLAIMABLE_TILE_HIGHLIGHT_COLORS, zcFactionColor, zcMutableColor, zcTowardWhite } from './ZCTheme';

enum ZCRenderEntityKind {
    Hex = 'hex',
    Unit = 'unit',
    Effect = 'effect',
    Float = 'float',
    CardReveal = 'cardReveal',
    LegendBanner = 'legendBanner',
}

const EMPTY_NEUTRAL_REWARDS: readonly Readonly<ZCNeutralReward>[] = [];

const EMPTY_SKILL_ANNOUNCES: readonly Readonly<ZCSkillAnnounce>[] = [];

const EMPTY_ARTIFACT_CASTS: readonly Readonly<ZCArtifactCast>[] = [];

const EFFECT_ART_MISSING_WARN_SECONDS = 3;

enum ZCHintTargetKind {
    Tile = 'tile',
    Resource = 'resource',
}

function isMineTile(hex: Readonly<{ state: Readonly<{ tileType: number | null }> }>): boolean {
    return hex.state.tileType === ZCPvpTileType.Mine;
}

function isMineResource(hex: Readonly<{ state: Readonly<{ neutralResourceId?: number | null }> }>): boolean {
    return neutralResourceVisualOf(hex.state.neutralResourceId) === ZCNeutralResourceVisual.Mine;
}

function hintTargetStillValid(
    hex: Readonly<{ canDevelop: boolean; state: Readonly<{ tileType: number | null; neutralResourceId?: number | null }> }>,
    kind: ZCHintTargetKind,
): boolean {
    return kind === ZCHintTargetKind.Tile ? hex.canDevelop && isMineTile(hex) : isMineResource(hex);
}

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

type ZCUnitPresentation = Parameters<ZCUnitView['render']>[0];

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

    board: Node;
    wallLayer: Node;
    hexPrefab: Prefab;
    unitPrefab: Prefab | null;
    unitVisualPrefabs: ReadonlyMap<ZCUnitId, Prefab>;

    captainRespawnHeadFrames?: ReadonlyMap<number, SpriteFrame>;

    buildingFrames?: ReadonlyMap<string, SpriteFrame>;

    unitOutlineCopyEffect?: EffectAsset | null;

    hexGroundGlowFrames?: readonly SpriteFrame[];

    hexPulseFrames?: readonly SpriteFrame[];

    mowerSmokeFrames?: readonly SpriteFrame[];

    artifactClaimBurstFrames?: readonly SpriteFrame[];
    effectPrefab: Prefab | null;
    effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    projectileTrailFrames?: ReadonlyMap<string, SpriteFrame>;
    allowGenericEffects?: boolean;
    floatTextPrefab: Prefab | null;

    cardRevealPrefab?: Prefab | null;

    legendBannerPrefab?: Prefab | null;

    killBannerPrefab?: Prefab | null;

    artifactBannerPrefab?: Prefab | null;

    overlayLayer: Node;

    skillAnnounceAnchor?: Node | null;

    artifactIconFrame?: SpriteFrame | null;

    unknownResourceFrame?: SpriteFrame | null;
    neutralResourceFrames?: ReadonlyMap<string, SpriteFrame>;

    goldCoinFrame?: SpriteFrame | null;

    coinPanelNode?: Node | null;

    artifactButtonNode?: Node | null;

    decorPrefab?: Prefab | null;

    spawnFxPrefab?: Prefab | null;

    deathFxPrefab?: Prefab | null;

    buildingDestroyFxPrefab?: Prefab | null;

    hitFxPrefabs?: ReadonlyMap<ZCAttackTrait, Prefab>;
}

interface IZCCharacterSlot {
    tier: ZCCharacterTier;
    y: number;

    id: number;

    primary: Node | null;

    extras: readonly Node[] | null;
}

export class ZCGameRenderWorld {

    private static readonly FACTION_ORDER: readonly ZCFaction[] = ['neutral', ZCOwner.Player, ZCOwner.Enemy, ZCOwner.Enemy2, ZCOwner.Enemy3];
    private static readonly SWEEP_PULSE_STYLES = ZCGameRenderWorld.FACTION_ORDER.map(owner =>
        Array.from({ length: ZC_VICTORY_SWEEP_PULSE_LEVELS + 1 }, (_, level) => ({
            lineWidth: 7,
            color: zcTowardWhite(zcFactionColor(owner), 0.55 * level / ZC_VICTORY_SWEEP_PULSE_LEVELS),
        })));

    private static readonly CLAIMABLE_TILE_GLOW_STYLE = { lineWidth: 5, color: ZC_CLAIMABLE_TILE_HIGHLIGHT_COLORS.glow };
    private static readonly CLAIMABLE_TILE_CORE_STYLE = { lineWidth: 2.5, color: ZC_CLAIMABLE_TILE_HIGHLIGHT_COLORS.core };

    private static readonly CLAIMABLE_TILE_CANVAS_PAD = 96;

    private static readonly CLICK_FX_CANVAS_MIN_SIZE = 1024;
    private static readonly CLICK_FX_CANVAS_MARGIN = 160;

    private static readonly LEGEND_BANNER_TIER = 4;

    private static readonly UNIT_POSITION_SCRATCH = { x: 0, y: 0 };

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
    private mowerSmokeFrames: readonly SpriteFrame[];
    private artifactClaimBurstFrames: readonly SpriteFrame[];
    private readonly hexViews = new Map<number, ZCHexView>();

    private outlineGraphics: Graphics | null = null;

    private resourceLayer: Node | null = null;

    private characterLayer: Node | null = null;

    private readonly characterOrderSlots: IZCCharacterSlot[] = [];

    private readonly characterOrderSort: IZCCharacterSlot[] = [];

    private readonly characterOrderDrawn: number[] = [];

    private readonly characterOrderDrawnNodes: (Node | null)[] = [];

    private readonly outlineProbe: number[] = [];
    private readonly outlineDrawn: number[] = [];
    private readonly unitViews = new Map<number, ZCUnitView>();

    private effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    private readonly effectPool: ZCEffectPool;

    private readonly slowFootprints: ZCSlowFootprintFx;
    private readonly effectViews = new Map<number, ZCCombatEffectView>();

    private readonly missileDiagFrameLogged = new Set<number>();

    private readonly missingEffectArtWarned = new Set<string>();

    private readonly missingEffectArtRequested = new Set<string>();

    private readonly missingEffectArtSince = new Map<string, number>();
    private readonly floatTextViews = new Map<number, ZCFloatTextView>();
    private readonly cardRevealViews = new Map<number, ZCCardRevealView>();
    private readonly shownPlayerCardReveals = new Set<number>();
    private readonly legendBannerViews = new Map<number, ZCGameLegendBannerView>();

    private killBannerNode: Node | null = null;
    private killBannerView: ZCGameKillBannerView | null = null;

    private artifactBannerNode: Node | null = null;
    private artifactBannerView: ZCGameArtifactBannerView | null = null;

    private readonly skillAnnounceNodes = new Map<number, IZCSkillAnnounceNode>();

    private readonly skillAnnounceLive = new Set<number>();

    private readonly skillAnnounceTint = zcMutableColor(255, 255, 255, 255);
    private readonly hexEntityBySource = new Map<number, number>();

    private readonly boundaryMasks = new Map<number, number>();

    private readonly neutralFeatureHexStates = new Map<number, DeepReadonly<ZCHexState>>();
    private neutralFeatureSetReady = false;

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

    private readonly neutralRewardFx: ZCNeutralRewardFx;

    private readonly decorNodes: Node[] = [];

    private readonly reparentedNodes: Node[] = [];
    private readonly pool = new ZCNodePool<Node>();
    private readonly pooledEntityKeys = new Map<number, string>();
    private readonly unitIds = new Set<number>();

    private readonly castLiftByUnit = new Map<number, number>();
    private readonly effectIds = new Set<number>();
    private readonly effectStates: Array<Readonly<ZCCombatEvent> | Readonly<ZCProjectileState>> = [];
    private readonly floatIds = new Set<number>();
    private readonly cardRevealIds = new Set<number>();
    private readonly legendBannerIds = new Set<number>();

    private readonly buildingShakeHexes = new Set<number>();

    private readonly developableSpawnHexes = new Set<number>();

    private readonly healthBarTrailHexes = new Set<number>();

    private readonly pricePulseHexes = new Set<number>();

    private readonly mowerIdleHexes = new Set<number>();

    private readonly unitFrames = new Map<string, SpriteFrame>();
    private map: readonly ZCHexConfig[] = [];

    private resourceItemByHex = new Map<number, number>();

    private spawnConfirmButton: Node | null = null;

    private readonly wallGeometry = new ZCWallGeometry();

    private readonly wallRenderer: ZCWallRenderer;

    private readonly ownerCaptainSkins = new Map<ZCOwner, number>();
    private playerCaptainRespawnHeadFrame: SpriteFrame | null = null;
    private readonly unitInterpolator = new ZCUnitRenderInterpolator();

    private readonly sweep: ZCVictorySweep;

    private readonly claimWave: ZCClaimWave;

    private hintOutlineNode: Node | null = null;
    private hintOutlineGraphics: Graphics | null = null;

    private clickFxNode: Node | null = null;
    private clickFxGraphics: Graphics | null = null;

    private artifactFlyNode: Node | null = null;
    private artifactFlyGraphics: Graphics | null = null;

    private readonly artifactFlyEntries: {
        readonly id: number;
        readonly startedAt: number;
        readonly paths: readonly ZCArtifactFlyPath[];
        readonly totalSeconds: number;
    }[] = [];

    private artifactFlyLastEventId = 0;

    private readonly clickFxCandidates: number[] = [];

    private hintOutlinePulse = -1;

    private hintTargetHexId: number | null = null;

    private hintTargetKind: ZCHintTargetKind = ZCHintTargetKind.Tile;

    private hintOutlineSettled = false;

    private claimableTileHighlightNode: Node | null = null;
    private claimableTileHighlightGraphics: Graphics | null = null;
    private claimableTileHighlightOpacity: UIOpacity | null = null;

    private claimableTileHighlightOn = false;

    private claimableTileHighlightStartedAt = 0;

    private readonly claimableTilePoints: number[] = [];

    private readonly claimableTileDrawnPoints: number[] = [];

    private readonly unitOutlineCopyMaterial: Material | null;

    applyDeferredArt(art: IZCDeferredBattleArt): void {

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
        if (art.mowerSmokeFrames && art.mowerSmokeFrames !== this.mowerSmokeFrames) {
            this.mowerSmokeFrames = art.mowerSmokeFrames;
            for (const view of this.hexViews.values()) view.setMowerSmokeFrames(art.mowerSmokeFrames);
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
        this.mowerSmokeFrames = options.mowerSmokeFrames ?? [];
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

        this.slowFootprints = new ZCSlowFootprintFx({
            mapLayer: options.mapLayer,
            board: options.board,
        });
        this.wallRenderer = new ZCWallRenderer({
            wallGeometry: this.wallGeometry,
            wallLayer: options.wallLayer,
            frames: options.buildingFrames ?? new Map(),
        });

        this.neutralRewardFx = new ZCNeutralRewardFx(
            options.overlayLayer ?? null,
            options.goldCoinFrame ?? null,
            options.artifactIconFrame ?? null,

            options.artifactClaimBurstFrames ?? [],
        );
    }

    setWallSkins(ownerWallIds: ZCMatchConfig['ownerWallIds']): void {
        this.wallRenderer.setWallSkins(ownerWallIds);
    }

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

        this.spawnRenderSelection = null;
        this.spawnRenderRevision = -1;

        for (const [unitId, prefab] of this.options.unitVisualPrefabs) {
            if (!prefab || !prefab.data) continue;
            const sprite = prefab.data.getComponentInChildren(Sprite);
            const frame = sprite ? sprite.spriteFrame : null;
            if (frame) this.unitFrames.set(unitId, frame);
        }
        const map = mapConfig;
        this.wallRenderer.invalidate();
        this.map = map.hexes;

        this.resourceItemByHex = new Map((map.resolvedResources ?? []).map((entry) => [entry.hexId, entry.itemId]));

        this.wallGeometry.setMap(this.map);
        const rows = mapConfig.rows ?? this.map.reduce((maximum, hex) => Math.max(maximum, hex.row + 1), 0);
        const columns = mapConfig.columns ?? this.map.reduce((maximum, hex) => Math.max(maximum, hex.column + 1), 0);
        const layout = buildHexGridLayout(rows, columns);
        const firstHex = this.map[0];
        const firstPoint = firstHex ? layout.points.get(firstHex.id) : undefined;

        const originX = firstHex && firstPoint ? mapToViewX(firstHex.x) - firstPoint.x : 0;
        const originY = firstHex && firstPoint ? mapToViewY(firstHex.y) - firstPoint.y : 0;

        const water = this.boardLayer('MapWater');
        const hexLayer = this.boardLayer('HexLayer');

        this.outlineGraphics = this.boardLayer('OutlineLayer').getComponent(Graphics) ?? null;
        const outlineLayer = this.boardLayer('OutlineLayer');

        this.resourceLayer = this.options.board.getChildByName('ResourceLayer') ?? null;

        const characterLayer = this.ensureCharacterLayer();
        water.setPosition(originX, originY, 0);
        water.getComponent(UITransform).setContentSize(layout.width, layout.height);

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

            const view = node.getComponent(ZCHexView);

            view.initialize(() => EventMgr.instance.emit(ZCGameUiEvent.HexClick, config.id), config.id);
            view.monsterFocusButton.node.active = false;
            view.setMonsterGround(null);

            view.setBuildingFrameResolver((cardId, building, owner, towerId) => this.resolveBuildingFrame(cardId, building, owner, towerId));

            view.setActivationLayer(this.options.board);

            view.setResourceIconLayer(this.resourceLayer);

            view.setCharacterLayer(characterLayer);

            view.setGroundGlowFrames(this.hexGroundGlowFrames);

            view.setHexPulseFrames(this.hexPulseFrames);

            view.ensureRuinsFrame(this.options.buildingFrames);

            view.setArtifactChargeFrame(this.options.artifactIconFrame ?? null);

            view.setUnknownResourceFrame(this.options.unknownResourceFrame ?? null);
            view.setNeutralResourceFrames(this.options.neutralResourceFrames ?? null);

            view.setMowerSmokeFrames(this.mowerSmokeFrames);
            view.setCaptainRespawnHeadFrame(this.playerCaptainRespawnHeadFrame);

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

        const placed = layout.paintOrder.flatMap((id) => {
            const item = placedById.get(id);
            return item ? [item] : [];
        });
        for (let index = 0; index < placed.length; index += 1) {
            placed[index].node.setSiblingIndex(index);
        }

        this.options.wallLayer.setParent(this.options.board);
        this.options.wallLayer.setSiblingIndex(outlineLayer.getSiblingIndex() + 1);

        this.attachBuildingOverlay(placed, this.boardLayer('BuildingOverlay'));
        this.attachCooldownOverlay(placed, this.boardLayer('CooldownOverlay'));

        this.hintTargetHexId = null;
        this.hintTargetKind = ZCHintTargetKind.Tile;
        this.hintOutlineSettled = false;

        this.hintOutlinePulse = -1;
        if (this.hintOutlineGraphics) {
            this.hintOutlineGraphics.clear();
            this.hintOutlineGraphics.enabled = false;
        }

        if (this.clickFxGraphics) {
            this.clickFxGraphics.clear();
            this.clickFxGraphics.enabled = false;
        }

        this.artifactFlyEntries.length = 0;
        this.artifactFlyLastEventId = 0;
        if (this.artifactFlyGraphics) {
            this.artifactFlyGraphics.clear();
            this.artifactFlyGraphics.enabled = false;
        }
    }

    private boardLayer(name: string): Node {
        return this.options.board.getChildByName(name);
    }

    private attachBuildingOverlay(
        placed: ReadonlyArray<ZCPlacedHex>,
        overlay: Node,
    ): void {

        this.reparentedNodes.length = 0;
        for (const { x, y, view } of placed) {
            const building = view.buildingSprite ? view.buildingSprite.node : null;
            if (!building) continue;

            const offset = building.position;
            const offsetX = offset.x;
            const offsetY = offset.y;
            const offsetZ = offset.z;
            building.setParent(overlay);
            building.setPosition(x + offsetX, y + offsetY, offsetZ);
            this.reparentedNodes.push(building);
        }
    }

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

        const badgeLayer = this.characterLayer && this.characterLayer.isValid ? this.characterLayer : overlay;
        for (const { x, y, view } of placed) {
            const badge = view.respawnBadge;
            if (!badge || !badge.isValid) continue;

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

            node.layer = layer.layer;
            node.setParent(layer);
            node.setPosition(item.x, item.y, 0);
            node.setRotationFromEuler(0, 0, item.rotation ?? 0);
            node.setScale(item.flipX ? -1 : 1, item.flipY ? -1 : 1, 1);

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

    renderSpawnSelection(selection: ZCSpawnSelection): void {

        const mapScale = Math.abs(this.options.mapLayer.scale.x) || 1;
        if (this.spawnRenderSelection === selection
            && this.spawnRenderRevision === selection.revision
            && this.spawnRenderScale === mapScale) {
            return;
        }
        this.spawnRenderSelection = selection;
        this.spawnRenderRevision = selection.revision;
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

        const sectionOwnerByHex = this.spawnSectionOwnerByHex;
        sectionOwnerByHex.clear();
        for (const config of selection.map.hexes) {
            sectionOwnerByHex.set(config.id, (selection.regionOwnerOf(config.id) ?? 'neutral') as ZCFaction);
        }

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

        const boundaryMasks = buildTerritoryBoundaryMasks(
            selection.map.hexes, this.spawnOwnerForHex, this.spawnBoundaryMasks);

        const playerBaseId = selection.isPlacing(ZCOwner.Player) ? playerSelection : null;
        const selectedHexId = playerBaseId !== null && snapshot.selections.player.invalidReason === null
            ? playerBaseId : null;
        const playerBaseNeighbors = this.spawnPlayerBaseNeighbors;
        playerBaseNeighbors.clear();
        if (playerBaseId !== null) {
            for (const id of selection.baseNeighborIds(ZCOwner.Player)) playerBaseNeighbors.add(id);
        }
        this.redrawSharedOutline(selection.map.hexes, boundaryMasks, ZCOutlineMode.Spawn, selectedHexId);
        for (const config of selection.map.hexes) {
            const entityId = this.hexEntityBySource.get(config.id);
            if (!entityId) continue;
            const homeOwner = homeNeighborOwner.get(config.id);
            const sectionOwner = homeOwner ?? sectionOwnerByHex.get(config.id) ?? 'neutral';
            const chosen = selectedByHex.get(config.id);
            const resourcePoint = selection.isResourcePoint(config.id);
            const blocked = playerBaseId !== null && !resourcePoint && (config.id === playerBaseId
                ? snapshot.selections.player.invalidReason !== null
                : !chosen && sectionOwner === ZCOwner.Player && selection.invalidReason(ZCOwner.Player, config.id) !== null);
            const view = this.hexViews.get(entityId);
            if (view) {
                view.renderSpawnSelection({
                    sectionOwner,
                    selectedBy: chosen ? chosen.owner : null,
                    confirmed: chosen ? chosen.confirmed : false,
                    blocked,
                    resourcePoint,
                    resourceItemId: selection.resourceItemIdAt(config.id),
                    boundaryMask: boundaryMasks.get(config.id) ?? 0,
                    homeHighlight: playerBaseNeighbors.has(config.id),
                });
            }
        }
        this.renderSpawnConfirmButton(playerBaseId);
    }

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

    renderStatic(frame: ZCGameRenderFrame): void {
        this.renderHexSystem(frame);
        this.wallRenderer.render(frame);
        this.refreshNeutralFeatureHexIds(frame);
    }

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
        this.renderMowerIdles(frame);
        this.renderCaptainRespawns(frame);
        this.renderBuildingShakes(frame, events);
        this.renderBuildingDestructions(frame, events);
        this.renderMonsterDeaths(frame, events);
        this.renderTerritoryClaimWave(frame);
        this.renderNeutralHint(frame);
        this.renderNeutralRewards(frame);
        this.renderArtifactChargeFlyFx(frame);
        this.renderSkillAnnounces(frame);
        this.renderNeutralFeatures(frame);

        this.renderCharacterOrder(frame);

        this.raiseCaptainRespawnBadges(frame);
    }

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

        if (!this.neutralFeatureSetReady) this.refreshNeutralFeatureHexIds(frame);
        const now = this.visualTime(frame);
        for (const hex of this.neutralFeatureHexStates.values()) {
            const feature = hex.neutralFeature;
            const monsterView = this.hexViews.get(this.hexEntityBySource.get(hex.id));
            if (monsterView && feature && typeof feature.awake === 'boolean') {
                monsterView.renderMonsterFocus(hex, now);
                monsterView.renderMonsterAttack(feature.claimed ? undefined : feature.attackStartedAt, now, feature.monsterFacing);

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
                        to.position.x - view.node.position.x, to.position.y - view.node.position.y,

                        Math.max(0, now - feature.startedAt));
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

    private renderNeutralRewards(frame: ZCGameRenderFrame): void {

        const rewards = frame.neutralRewards ?? EMPTY_NEUTRAL_REWARDS;
        if (!rewards.length && this.neutralRewardFx.size === 0) return;
        this.neutralRewardFx.render(rewards, this.visualTime(frame), (hexId) => this.neutralRewardStartLocal(hexId), {

            coinPanel: this.overlayLocalOf(this.options.coinPanelNode ?? null),
            artifactSlot: this.overlayLocalOf(this.options.artifactButtonNode ?? null),
        });
    }

    private neutralRewardStartLocal(hexId: number): { x: number; y: number } | null {
        const entityId = this.hexEntityBySource.get(hexId);
        if (entityId === undefined) return null;
        const entity = this.scene.get(entityId);
        if (!entity || !entity.node) return null;
        return this.overlayLocalOf(entity.node);
    }

    private overlayLocalOf(node: Node | null): { x: number; y: number } | null {
        if (!node) return null;
        const overlay = this.options.overlayLayer;
        if (!overlay) return null;
        const transform = overlay.getComponent(UITransform);
        if (!transform) return null;
        const local = transform.convertToNodeSpaceAR(node.worldPosition);
        return { x: local.x, y: local.y };
    }

    private renderArtifactChargeFlyFx(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        const events = frame.artifactChargeGains;
        const entries = this.artifactFlyEntries;
        const targetNode = this.options.artifactButtonNode ?? null;
        const buttonShown = !!targetNode && targetNode.isValid && targetNode.activeInHierarchy !== false;
        if (events && events.length) {
            for (const event of events) {
                if (event.id <= this.artifactFlyLastEventId) continue;
                this.artifactFlyLastEventId = event.id;
                if (!buttonShown) continue;
                const view = this.hexViewOf(event.hexId);
                if (!view) continue;
                const start = this.overlayLocalOf(view.node);
                const target = this.overlayLocalOf(targetNode);
                if (!start || !target) continue;
                const paths: ZCArtifactFlyPath[] = [];
                for (let index = 0; index < ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT; index += 1) {
                    paths.push(zcArtifactFlyBuildPath(start, target, event.id, index));
                }
                entries.push({
                    id: event.id,
                    startedAt: event.startedAt,
                    paths,
                    totalSeconds: zcArtifactFlyTotalSeconds(paths),
                });
            }
        }
        if (!buttonShown) {
            entries.length = 0;
            if (this.artifactFlyGraphics && this.artifactFlyGraphics.enabled) {
                this.artifactFlyGraphics.clear();
                this.artifactFlyGraphics.enabled = false;
            }
            return;
        }

        let write = 0;
        for (let index = 0; index < entries.length; index += 1) {
            const entry = entries[index];
            if (now < entry.startedAt + entry.totalSeconds) entries[write++] = entry;
        }
        entries.length = write;
        if (!entries.length) {
            if (this.artifactFlyGraphics && this.artifactFlyGraphics.enabled) {
                this.artifactFlyGraphics.clear();
                this.artifactFlyGraphics.enabled = false;
            }
            return;
        }
        const graphics = this.ensureArtifactFlyGraphics();
        if (!graphics) return;
        graphics.clear();
        graphics.enabled = true;
        for (const entry of entries) drawArtifactChargeFly(graphics, entry.paths, entry.startedAt, now);
    }

    private ensureArtifactFlyGraphics(): Graphics | null {
        const alive = this.artifactFlyNode && this.artifactFlyNode.isValid ? this.artifactFlyGraphics : null;
        if (alive) return alive;
        this.artifactFlyNode = null;
        this.artifactFlyGraphics = null;
        const host = this.options.overlayLayer;
        if (!host || !host.isValid) return null;
        const hostTransform = host.getComponent(UITransform);
        const width = hostTransform && Number.isFinite(hostTransform.width) ? hostTransform.width : 0;
        const height = hostTransform && Number.isFinite(hostTransform.height) ? hostTransform.height : 0;
        const size = Math.max(1024, width, height);
        const node = new Node('ZCArtifactChargeFlyFx');
        node.layer = host.layer;
        node.addComponent(UITransform).setContentSize(size, size);
        const graphics = node.addComponent(Graphics);
        graphics.enabled = false;
        node.setParent(host);
        this.artifactFlyNode = node;
        this.artifactFlyGraphics = graphics;
        return graphics;
    }

    setClaimableTileHighlight(on: boolean): void {
        if (on === this.claimableTileHighlightOn) return;
        this.claimableTileHighlightOn = on;

        this.claimableTileDrawnPoints.length = 0;
        if (on) {
            this.claimableTileHighlightStartedAt = game.totalTime;
            return;
        }
        if (this.claimableTileHighlightGraphics) {
            this.claimableTileHighlightGraphics.clear();
            this.claimableTileHighlightGraphics.enabled = false;
        }
        if (this.claimableTileHighlightNode) this.claimableTileHighlightNode.active = false;
        if (this.claimableTileHighlightOpacity) this.claimableTileHighlightOpacity.opacity = 0;
    }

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

        const elapsed = (game.totalTime - this.claimableTileHighlightStartedAt) / 1000;

        opacity.opacity = Math.round(255 * zcClaimableTileHighlightAlpha(elapsed));
        graphics.enabled = points.length > 0;
        node.active = true;
    }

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

    private strokeClaimableTileHighlight(points: ReadonlyArray<number>): void {
        const graphics = this.claimableTileHighlightGraphics;
        if (!graphics) return;
        resetOutlineSegments();
        const glow = ZCGameRenderWorld.CLAIMABLE_TILE_GLOW_STYLE;
        const core = ZCGameRenderWorld.CLAIMABLE_TILE_CORE_STYLE;
        for (let i = 0; i < points.length; i += 2) {

            appendHexPulseOutlineSegments(points[i], points[i + 1], glow);
            appendHexPulseOutlineSegments(points[i], points[i + 1], core);
        }
        flushOutlineSegments(graphics);
    }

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

    private renderNeutralHint(frame: ZCGameRenderFrame): void {
        if (this.hintOutlineSettled) return;

        if (frame.snapshot.status !== ZCGameStatus.Playing) {
            this.renderHintOutline(null, 0);
            this.hintOutlineSettled = true;
            return;
        }
        if (this.hintTargetHexId === null) {
            const found = findMineHintTarget(frame.hexesById);
            if (found === null) {

                this.renderHintOutline(null, 0);
                return;
            }
            this.hintTargetHexId = found.hexId;
            this.hintTargetKind = found.kind;
        }

        const target = frame.hexesById ? frame.hexesById.get(this.hintTargetHexId) : undefined;
        if (target && !hintTargetStillValid(target, this.hintTargetKind)) {
            this.hintTargetHexId = null;
            this.renderHintOutline(null, 0);
            this.hintOutlineSettled = true;
            return;
        }

        const pulse = zcNeutralHintPulse(this.visualTime(frame));
        this.renderHintOutline(this.hintTargetHexId, pulse);
    }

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

        const position = view.node.position;
        if (node.position.x !== position.x || node.position.y !== position.y) {
            node.setPosition(position.x, position.y, 0);
        }
        const value = Number.isFinite(pulse) ? Math.max(0, Math.min(1, pulse)) : 0;
        ZCHexView.strokeHintOutline(graphics, value, this.hintOutlinePulse);
        this.hintOutlinePulse = value;
    }

    private ensureHintOutlineGraphics(): Graphics | null {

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

        node.addComponent(UITransform).setContentSize(128, 128);
        const graphics = node.addComponent(Graphics);
        graphics.enabled = false;
        node.setParent(layer);
        this.hintOutlineNode = node;
        this.hintOutlineGraphics = graphics;
        return graphics;
    }

    private hexViewOf(hexId: number): ZCHexView | null {
        const entityId = this.hexEntityBySource.get(hexId);
        if (entityId === undefined) return null;
        return this.hexViews.get(entityId) ?? null;
    }

    private triggerBuildingShake(hexId: number, now: number, stretch?: number): void {
        const view = this.hexViewOf(hexId);
        if (!view) return;
        view.playBuildingShake(now, stretch);
        this.buildingShakeHexes.add(hexId);
    }

    private renderBuildingShakes(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        const shakes = events.buildingShakes;
        if (!shakes.length && !this.buildingShakeHexes.size) return;
        const now = this.visualTime(frame);
        for (const event of shakes) this.triggerBuildingShake(event.hexId, now, event.stretch);
        for (const hexId of this.buildingShakeHexes) {
            const view = this.hexViewOf(hexId);

            if (!view || !view.advanceBuildingShake(now)) this.buildingShakeHexes.delete(hexId);
        }
    }

    private renderBuildingDestructions(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        const now = this.visualTime(frame);
        this.effectPool.recycleBuildingDestroyFx(now);
        const destructions = events.buildingDestructions;
        if (!destructions.length) return;
        for (const event of destructions) {

            const hex = this.map[event.hexId];
            if (!hex) continue;
            this.effectPool.playBuildingDestroyFx(
                mapToViewX(hex.x), mapToViewY(hex.y), event.hexId, now);
        }
    }

    private renderMonsterDeaths(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {
        const deaths = events.monsterDeaths;
        if (!deaths.length) return;
        const now = this.visualTime(frame);
        for (const event of deaths) {

            const hex = this.map[event.hexId];
            if (!hex) continue;
            this.effectPool.playMonsterDeathFx(
                mapToViewX(hex.x), mapToViewY(hex.y), event.hexId, now);
        }
    }

    private renderTerritoryClaimWave(frame: ZCGameRenderFrame): void {
        if (!this.claimWave.active) return;
        this.claimWave.advance(this.visualTime(frame));
    }

    renderCardReveals(frame: ZCGameRenderFrame): void {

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

                node.setPosition(Vec3.ZERO);
                node.setScale(Vec3.ONE);
                node.name = `CardReveal_${reveal.id}`;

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

    renderLegendBanners(frame: ZCGameRenderFrame): void {

        const prefab = this.options.legendBannerPrefab;
        if (!prefab) return;
        const activeIds = this.legendBannerIds;
        activeIds.clear();

        const hasKillBanner = this.options.killBannerPrefab !== null && this.options.killBannerPrefab !== undefined;
        for (const reveal of frame.cardReveals) {
            if (reveal.tier === ZCGameRenderWorld.LEGEND_BANNER_TIER
                && !(hasKillBanner && reveal.monsterClaim === true)) {
                activeIds.add(reveal.id);
            }
        }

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

                node.setPosition(Vec3.ZERO);
                node.setScale(Vec3.ONE);
                node.name = `LegendBanner_${reveal.id}`;

                const view = node.getComponent(ZCGameLegendBannerView);
                view.setArtResolver((item) => this.resolveLegendArt(item));
                view.setOwnerNames(this.options.ownerNames);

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

    private legendBannerPlacement(frame: ZCGameRenderFrame): {
        readonly playerCount: number;
        readonly viewWidth: number;
        readonly viewHeight: number;
    } {
        const overlayLayer = this.options.overlayLayer;
        const transform = overlayLayer ? overlayLayer.getComponent(UITransform) : null;
        const owners = frame.owners;
        return {

            playerCount: (owners && owners.length > 0) ? owners.length : 2,
            viewWidth: transform ? transform.width : 0,
            viewHeight: transform ? transform.height : 0,
        };
    }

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

            node.setPosition(Vec3.ZERO);
            node.setScale(Vec3.ONE);
            node.name = 'KillBanner';
            this.killBannerNode = node;

            const view = node.getComponent(ZCGameKillBannerView);
            view.setOwnerNames(this.options.ownerNames);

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

            node.setPosition(Vec3.ZERO);
            node.setScale(Vec3.ONE);
            node.name = 'ArtifactBanner';
            this.artifactBannerNode = node;
            const view = node.getComponent(ZCGameArtifactBannerView);
            view.setOwnerNames(this.options.ownerNames);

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

    renderSkillAnnounces(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        const live = this.skillAnnounceLive;
        live.clear();

        const visible: Readonly<ZCSkillAnnounce>[] = [];
        for (const announce of frame.skillAnnounces ?? EMPTY_SKILL_ANNOUNCES) {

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

        const bottomWorld = new Vec3(
            anchorNode.worldPosition.x,
            anchorNode.worldPosition.y - anchorRect.height * anchorRect.anchorY,
            0,
        );
        const local = overlayRect.convertToNodeSpaceAR(bottomWorld);
        return { x: local.x, topY: local.y - ZC_SKILL_ANNOUNCE_STACK_GAP };
    }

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

        const anchor = this.skillAnnounceAnchorLocal();
        node.setPosition(anchor.x, zcSkillAnnounceSlotCenterY(anchor.topY, 0), 0);
        node.name = `SkillAnnounce_${announce.id}`;
        return parts;
    }

    setSpawnConfirmButton(node: Node | null): void {
        this.spawnConfirmButton = node;
    }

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

    private resolveLegendArt(reveal: Readonly<ZCCardReveal>): SpriteFrame | null {
        const cardArt = this.options.presentationArt.legendRoleArtFrames.get(reveal.cardId) ?? null;
        if (cardArt) return cardArt;

        if (reveal.unitId) {
            const frame = this.resolveUnitFrame(reveal.unitId);
            if (frame) return frame;
        }

        return this.resolveBuildingFrame(reveal.cardId, reveal.building);
    }

    private territoryFrame: ZCGameRenderFrame | null = null;

    private readonly ownerForHex = this.territoryOwnerForHex.bind(this);

    private territoryOwnerForHex(id: number): ZCFaction {
        const sweepOwner = this.sweep.ownerForHex(id);
        if (sweepOwner) return sweepOwner;
        const territoryFrame = this.territoryFrame;
        const hex = territoryFrame ? territoryFrame.hexesById.get(id) : undefined;
        const owner = hex ? hex.state.owner : 'neutral';
        if (!hex) return territoryTintOwner(owner, false);
        return territoryTintOwner(owner, hex.canDevelop === true, hex.towerUnlockOwner ?? null);
    }

    private readonly spawnHomeNeighborOwner = new Map<number, ZCOwner>();
    private readonly spawnSectionOwnerByHex = new Map<number, ZCFaction>();
    private readonly spawnSelectedByHex = new Map<number, { owner: ZCOwner; confirmed: boolean }>();
    private readonly spawnPlayerBaseNeighbors = new Set<number>();
    private readonly spawnBoundaryMasks = new Map<number, number>();

    private spawnRenderSelection: ZCSpawnSelection | null = null;
    private spawnRenderRevision = -1;
    private spawnRenderScale = 0;

    private readonly spawnOwnerForHex = this.resolveSpawnOwnerForHex.bind(this);

    private resolveSpawnOwnerForHex(id: number): ZCFaction {
        return this.spawnHomeNeighborOwner.get(id)
            ?? this.spawnSectionOwnerByHex.get(id)
            ?? 'neutral';
    }

    private resolveUnitFrame(unitId: string): SpriteFrame | null {
        return this.unitFrames.get(unitId) ?? null;
    }

    private resolveBuildingFrame(cardId: string | null, building: string, _owner?: ZCFaction, towerId?: number): SpriteFrame | null {
        return zcBuildingArt(this.options.presentationArt, cardId, building, towerId);
    }

    renderFloatTexts(frame: ZCGameRenderFrame): void {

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

                node.setPosition(Vec3.ZERO);
                node.setScale(Vec3.ONE);
                node.name = `FloatText_${text.id}`;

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

    renderHitFxs(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        this.effectPool.recycleHitFx(now);

        this.effectPool.syncHitFx(frame.hitFxs, now);
    }

    destroy(): void {
        this.setClaimableTileHighlight(false);
        this.claimableTileDrawnPoints.length = 0;
        this.spawnRenderSelection = null;
        this.spawnRenderRevision = -1;
        this.ownerCaptainSkins.clear();
        this.playerCaptainRespawnHeadFrame = null;
        this.sweep.clear();
        this.claimWave.clear();

        this.invalidateSharedOutline();

        this.clearDecor();

        if (this.killBannerNode && this.killBannerNode.isValid) this.killBannerNode.destroy();
        this.killBannerNode = null;
        this.killBannerView = null;

        if (this.artifactBannerNode && this.artifactBannerNode.isValid) this.artifactBannerNode.destroy();
        this.artifactBannerNode = null;
        this.artifactBannerView = null;

        for (const parts of this.skillAnnounceNodes.values()) {
            if (parts.root.isValid) parts.root.destroy();
        }
        this.skillAnnounceNodes.clear();

        this.neutralRewardFx.clear();

        if (this.artifactFlyNode && this.artifactFlyNode.isValid) this.artifactFlyNode.destroy();
        this.artifactFlyNode = null;
        this.artifactFlyGraphics = null;
        this.artifactFlyEntries.length = 0;
        this.artifactFlyLastEventId = 0;

        this.effectPool.destroy();

        this.slowFootprints.destroy();

        this.wallRenderer.destroy();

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
        this.mowerIdleHexes.clear();
        this.unitInterpolator.clear();
        this.wallGeometry.clear();
        if (this.unitOutlineCopyMaterial) this.unitOutlineCopyMaterial.destroy();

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

    private renderHexActivations(frame: ZCGameRenderFrame): void {
        const activations = frame.hexActivations;
        if (activations.length) {
            const now = this.visualTime(frame);
            for (const activation of activations) {
                const entityId = this.hexEntityBySource.get(activation.hexId);
                if (entityId === undefined) continue;
                const hex = frame.hexesById.get(activation.hexId);
                if (!hex) continue;
                const state = hex.state;

                const owner: ZCFaction = territoryTintOwner(state.owner, hex.canDevelop === true, hex.towerUnlockOwner ?? null);
                const view = this.hexViews.get(entityId);
                if (view) view.renderActivation(activation, now, owner);
            }
        }
        this.renderHexClickFx(frame);
    }

    private renderHexClickFx(frame: ZCGameRenderFrame): void {
        const candidates = this.clickFxCandidates;
        candidates.length = 0;
        const activations = frame.hexActivations;
        if (activations.length) {
            const now = this.visualTime(frame);
            for (const activation of activations) {
                if (!zcIsPlayerClickActivation(activation)) continue;
                const elapsed = now - activation.startedAt;
                if (!(elapsed >= 0) || elapsed >= ZC_HEX_CLICK_FX_SECONDS) continue;
                const view = this.hexViewOf(activation.hexId);
                if (!view) continue;
                const position = view.node.position;
                candidates.push(position.x, position.y, elapsed);
            }
        }
        if (!candidates.length) {

            if (this.clickFxGraphics && this.clickFxGraphics.enabled) {
                this.clickFxGraphics.clear();
                this.clickFxGraphics.enabled = false;
            }
            return;
        }
        const graphics = this.ensureClickFxGraphics();
        if (!graphics) return;
        this.fitClickFxCanvas(candidates);
        graphics.clear();
        graphics.enabled = true;
        for (let index = 0; index < candidates.length; index += 3) {
            drawHexClickFx(graphics, candidates[index], candidates[index + 1], candidates[index + 2]);
        }
    }

    private fitClickFxCanvas(candidates: ReadonlyArray<number>): void {
        const node = this.clickFxNode;
        const transform = node && node.isValid ? node.getComponent(UITransform) : null;
        if (!transform) return;
        let maxX = 0;
        let maxY = 0;
        for (let index = 0; index < candidates.length; index += 3) {
            maxX = Math.max(maxX, Math.abs(candidates[index]));
            maxY = Math.max(maxY, Math.abs(candidates[index + 1]));
        }
        const margin = ZCGameRenderWorld.CLICK_FX_CANVAS_MARGIN;
        const minSize = ZCGameRenderWorld.CLICK_FX_CANVAS_MIN_SIZE;
        const width = Math.max(minSize, (maxX + margin) * 2);
        const height = Math.max(minSize, (maxY + margin) * 2);
        const size = transform.contentSize;
        if (size.width === width && size.height === height) return;
        transform.setContentSize(width, height);
    }

    private ensureClickFxGraphics(): Graphics | null {
        const alive = this.clickFxNode && this.clickFxNode.isValid ? this.clickFxGraphics : null;
        if (alive) return alive;
        this.clickFxNode = null;
        this.clickFxGraphics = null;
        const board = this.options.board;
        if (!board || !board.isValid) return null;
        const layer = board.getChildByName('CooldownOverlay');
        if (!layer || !layer.isValid) return null;
        const node = new Node('ZCHexClickFx');
        node.layer = layer.layer;
        const size = ZCGameRenderWorld.CLICK_FX_CANVAS_MIN_SIZE;
        node.addComponent(UITransform).setContentSize(size, size);
        const graphics = node.addComponent(Graphics);
        graphics.enabled = false;
        node.setParent(layer);
        this.clickFxNode = node;
        this.clickFxGraphics = graphics;
        return graphics;
    }

    private renderHexSystem(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);

        this.territoryFrame = frame;

        const developPulseStartedAt = latestHexActivationStartedAt(frame.hexActivations);
        const boundaryMasks = buildTerritoryBoundaryMasks(this.map, this.ownerForHex, this.boundaryMasks);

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

            renderArgs.boundaryMask = boundaryMasks.get(state.id) ?? 0;
            renderArgs.activation = hex.activation;

            renderArgs.captainRespawn = frame.captainRespawns?.get(state.id) ?? null;
            renderArgs.developPulseStartedAt = developPulseStartedAt;
            view.render(renderArgs);

            if (view.isDevelopableSpawning()) this.developableSpawnHexes.add(state.id);
            else if (this.developableSpawnHexes.size) this.developableSpawnHexes.delete(state.id);

            if (view.isHealthBarTrailAnimating()) this.healthBarTrailHexes.add(state.id);
            else if (this.healthBarTrailHexes.size) this.healthBarTrailHexes.delete(state.id);

            if (view.isPricePulsing()) this.pricePulseHexes.add(state.id);
            else if (this.pricePulseHexes.size) this.pricePulseHexes.delete(state.id);

            if (view.hasIdleMower()) this.mowerIdleHexes.add(state.id);
            else if (this.mowerIdleHexes.size) this.mowerIdleHexes.delete(state.id);
        }
    }

    private renderDevelopableSpawns(frame: ZCGameRenderFrame): void {
        if (!this.developableSpawnHexes.size) return;
        const now = this.visualTime(frame);
        for (const hexId of this.developableSpawnHexes) {
            const view = this.hexViewOf(hexId);
            if (!view || !view.advanceDevelopableSpawn(now)) this.developableSpawnHexes.delete(hexId);
        }
    }

    private renderHealthBarTrails(frame: ZCGameRenderFrame): void {
        if (!this.healthBarTrailHexes.size) return;
        const now = this.visualTime(frame);
        for (const hexId of this.healthBarTrailHexes) {
            const view = this.hexViewOf(hexId);
            if (!view || !view.advanceHealthBarTrail(now)) this.healthBarTrailHexes.delete(hexId);
        }
    }

    private renderPricePulses(frame: ZCGameRenderFrame): void {
        if (!this.pricePulseHexes.size) return;
        const now = this.visualTime(frame);
        for (const hexId of this.pricePulseHexes) {
            const view = this.hexViewOf(hexId);
            if (!view || !view.advancePricePulse(now)) this.pricePulseHexes.delete(hexId);
        }
    }

    private renderMowerIdles(frame: ZCGameRenderFrame): void {
        if (!this.mowerIdleHexes.size) return;
        const now = this.visualTime(frame);
        for (const hexId of this.mowerIdleHexes) {
            const view = this.hexViewOf(hexId);
            if (!view || !view.renderMowerIdle(now)) this.mowerIdleHexes.delete(hexId);
        }
    }

    private renderCaptainRespawns(frame: ZCGameRenderFrame): void {
        const respawns = frame.captainRespawns;
        if (!respawns || !respawns.size) return;
        for (const info of respawns.values()) {
            const view = this.hexViewOf(info.hexId);
            if (view) view.advanceCaptainRespawn(info.progress, info.secondsLeft);
        }
    }

    private redrawSharedOutline(

        hexes: readonly ZCHexConfig[],
        boundaryMasks: ReadonlyMap<number, number>,
        mode: ZCOutlineMode = ZCOutlineMode.Battle,
        selectedHexId: number | null = null,
    ): void {

        const ownerForHex = mode === ZCOutlineMode.Spawn ? this.spawnOwnerForHex : this.ownerForHex;

        if (!this.outlineGraphics) return;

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

    invalidateSharedOutline(): void {
        this.outlineDrawn.length = 0;
        this.outlineProbe.length = 0;
    }

    startVictorySweep(frame: ZCGameRenderFrame, winner: ZCOwner): boolean {
        const wasActive = this.sweep.active;
        const started = this.sweep.start(this.map, winner);
        if (started && !wasActive) this.renderHexSystem(frame);
        return started;
    }

    advanceVictorySweep(frame: ZCGameRenderFrame, dt: number): boolean {
        if (this.sweep.advance(dt)) this.renderHexSystem(frame);
        return this.sweep.isPlaying;
    }

    get victorySweepSeconds(): number {
        return this.sweep.durationSeconds;
    }

    clearVictorySweep(): void {
        this.sweep.clear();
        for (const view of this.hexViews.values()) view.setSweepOwner(null);
    }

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

                tintOwnerOf: (hexId) => {
                    const hex = frame.hexesById.get(hexId);
                    const canDevelop = hex ? hex.canDevelop === true : false;
                    return territoryTintOwner(ownerById.get(hexId) ?? 'neutral', canDevelop, hex?.towerUnlockOwner ?? null);
                },
            },
            this.visualTime(frame),
        );
    }

    clearTerritoryClaimWave(): void {
        this.claimWave.clear();
    }

    private renderUnitSystem(frame: ZCGameRenderFrame): void {
        const now = this.visualTime(frame);
        this.effectPool.recycleSpawnFx(now);
        this.effectPool.recycleDeathFx(now);
        const activeIds = this.unitIds;
        activeIds.clear();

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

            const sceneEntity = this.scene.get(entityId);
            const unitNode = sceneEntity ? sceneEntity.node : null;
            if (unitNode) this.effectPool.detachSpawnFxOf(unitNode);
            this.removeEntity(entityId);
            this.unitEntityBySource.delete(sourceId);
            this.unitInterpolator.forget(sourceId);

            this.effectPool.clearDeadFxPending(sourceId);
        }
        for (const unit of frame.snapshot.units) this.renderUnitEntity(unit, frame);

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

            const key = skinSkeletonData ? `unit:${unit.unitId}:skin:${captainSkinId}` : `unit:${unit.unitId}`;
            const node = this.pool.acquire(key, () => instantiate(this.options.unitPrefab));
            this.attachToCharacterLayer(node);
            node.setScale(Vec3.ONE);
            node.name = `Unit_${unit.id}`;

            const view = node.getComponent(ZCUnitView);
            view.setOutlineCopyMaterial(this.unitOutlineCopyMaterial);

            view.setPresentationArt(this.options.presentationArt);
            view.initialize(definition, skinSkeletonData, unit.owner);
            entityId = this.createEntity(ZCRenderEntityKind.Unit, unit.id, node);
            this.pooledEntityKeys.set(entityId, key);
            this.unitViews.set(entityId, view);
            this.unitEntityBySource.set(unit.id, entityId);

        }
        const currentPosition = this.unitPosition(unit);
        const { x, y } = this.unitInterpolator.positionOf(unit, frame, currentPosition.x, currentPosition.y);

        const presentation = ZCGameRenderWorld.UNIT_PRESENTATION_SCRATCH;
        presentation.unit = unit;
        presentation.definition = definition;
        presentation.x = mapToViewX(x);
        presentation.y = mapToViewY(y);
        presentation.now = this.visualTime(frame);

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

        if (isBirth) {

            this.effectPool.playSpawnFx(this.scene.get(entityId).node, presentation.now,
                unit.neutralReinforcement ? ZC_TAMED_SPAWN_FX_SCALE : 1);

            if (unitView) unitView.playSpawnShake(presentation.now);

            const barracksHexId = unit.portalFlight ? unit.portalFlight.barracksHexId : unit.sourceHexId;
            const barracksHex = frame.hexesById.get(barracksHexId);
            if (barracksHex && barracksHex.state.building === ZCBuildingType.Barracks) {
                this.triggerBuildingShake(barracksHexId, presentation.now);
            }
        }

        if (unit.battleState === ZCUnitBattleState.Dead) {
            this.effectPool.playDeathFx(presentation.x, presentation.y, unit.id, this.visualTime(frame));
        }

        this.slowFootprints.track(
            unit.id, presentation.x, presentation.y,
            unit.battleState !== ZCUnitBattleState.Dead
                && frame.slowedUnitIds !== undefined && frame.slowedUnitIds.has(unit.id),
            presentation.now,
        );
    }

    syncResolvedResources(resources: readonly ZCMapResolvedResource[]): void {
        this.resourceItemByHex.clear();
        for (const resource of resources) this.resourceItemByHex.set(resource.hexId, resource.itemId);
        for (const [hexId, entityId] of this.hexEntityBySource) {
            const view = this.hexViews.get(entityId);
            if (view) this.injectResourceUnits(view, hexId);
        }
    }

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

        const unitPrefabSize = card ? card.prefabSize : 1;
        view.setResourceUnits(cardId ?? '', prefab, unitCount,
            monster && unitId ? resolveUnitDefinition(unitId) : null,
            unitPrefabSize);
    }

    private unitPosition(unit: DeepReadonly<ZCUnitState>): { x: number; y: number } {

        if (Number.isFinite(unit.freeX) && Number.isFinite(unit.freeY)) {

            const scratch = ZCGameRenderWorld.UNIT_POSITION_SCRATCH;
            scratch.x = unit.freeX;
            scratch.y = unit.freeY;
            return scratch;
        }

        const source = this.map[unit.sourceHexId];
        const target = unit.targetHexId === null ? source : this.map[unit.targetHexId];
        const legacy = ZCGameRenderWorld.UNIT_POSITION_SCRATCH;
        legacy.x = source.x + (target.x - source.x) * unit.progress;
        legacy.y = source.y + (target.y - source.y) * unit.progress;
        return legacy;
    }

    private attachToMapLayer(node: Node): void {
        node.setParent(this.options.mapLayer);
        node.setSiblingIndex(this.options.mapLayer.children.length - 1);
        node.layer = this.options.mapLayer.layer;
    }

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

        layer.setSiblingIndex(board.getSiblingIndex() + 1);
        this.characterLayer = layer;
        return layer;
    }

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

            count = this.pushCharacterSlot(count, -(hex.id + 1),
                zcCharacterTierOf({ monster: true }), body.position.y, body, view.monsterTrailingNodes);
        }
        const sorted = this.characterOrderSort;
        sorted.length = count;
        for (let i = 0; i < count; i += 1) sorted[i] = slots[i];
        sorted.sort(zcCharacterDrawOrder);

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

                if (primary.getSiblingIndex() !== index) primary.setSiblingIndex(index);
                index += 1;
            }
            const extras = slot.extras;
            const extraCount = extras ? extras.length : 0;
            if (!extras) {
                drawn.push(slot.id, 0);
                drawnNodes.push(primary);
                continue;
            }
            for (let e = 0; e < extraCount; e += 1) {
                const node = extras[e];
                if (!node || !node.isValid || node.parent !== layer) continue;
                if (node.getSiblingIndex() !== index) node.setSiblingIndex(index);
                index += 1;
            }
            drawn.push(slot.id, extraCount);
            drawnNodes.push(primary);
        }
    }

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

        const effectPrefab = this.options.effectPrefab;
        if (!effectPrefab) return;
        const activeIds = this.effectIds;
        activeIds.clear();
        this.effectStates.length = 0;

        const now = this.visualTime(frame);
        for (const event of frame.snapshot.combatEvents) {
            if (!zcCombatEffectEntered(event.startedAt, now)) continue;
            this.effectStates.push(event);
        }
        const projectiles = frame.snapshot.projectiles;
        if (projectiles) {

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

                node.setSiblingIndex(zcCombatEffectSiblingIndex(
                    zcCombatEffectLayerOfPath(event.type, event.effectPrefabPath),
                    this.options.board.getSiblingIndex(),
                    this.options.mapLayer.children.length,
                ));
                node.layer = this.options.mapLayer.layer;

                const anchorPoint = zcCombatEffectAnchorPoint(event, zcCombatEffectAnchorOf(event.effectPrefabPath));
                node.setPosition(new Vec3(mapToViewX(anchorPoint.x), mapToViewY(anchorPoint.y), 0));
                node.setScale(Vec3.ONE);
                node.name = `SkillEffect_${event.skillId}_${event.id}`;

                const view = node.getComponent(ZCCombatEffectView);
                view.initialize(event.effectPrefabPath ? this.effectVisualPrefabs.get(event.effectPrefabPath) || null : null,
                    !!this.options.allowGenericEffects && !!event.effectPrefabPath,

                    event.effectPrefabPath,

                    event.tint,
                    event.effectPrefabPath ? this.options.projectileTrailFrames?.get(event.effectPrefabPath) : undefined);
                entityId = this.createEntity(ZCRenderEntityKind.Effect, event.id, node);
                this.pooledEntityKeys.set(entityId, key);
                this.effectViews.set(entityId, view);
                this.effectEntityBySource.set(event.id, entityId);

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

            if (event.followSourceUnit) this.followSourceUnitPosition(event, entityId);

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

    private resolveMissingEffectArt(view: ZCCombatEffectView, path: string, now: number): void {
        const late = this.effectVisualPrefabs.get(path);
        if (late) { view.attachVisualPrefab(late); return; }
        const since = this.missingEffectArtSince.get(path);
        if (since === undefined) {
            this.missingEffectArtSince.set(path, now);
            if (!this.missingEffectArtRequested.has(path)) {
                this.missingEffectArtRequested.add(path);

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
