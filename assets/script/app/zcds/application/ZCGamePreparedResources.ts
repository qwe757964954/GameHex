import type { EffectAsset, Prefab, sp, SpriteFrame } from 'cc';
import type { ICardArtConfig } from '../../card/CardArtConfig';
import type { ZCCardLevelUpTable } from '../../card/CardUpgradeCost';
import type { ZCAttackTrait, ZCUnitId } from '../model/ZCCombatCatalog';
import type { IZCGuidePreparedContent } from '../model/ZCGuideConfig';
import type { ZCOwner } from '../model/ZCMapConfig';
import type { ZCMatchConfig } from '../model/ZCMatchConfig';

export type ZCFactionSkeletons = Partial<Record<ZCOwner, sp.SkeletonData>>;

export interface IZCDeferredBattleArt {
    readonly effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    readonly spawnFxPrefab: Prefab | null;
    readonly deathFxPrefab: Prefab | null;
    readonly buildingDestroyFxPrefab: Prefab | null;
    readonly hitFxPrefabs: ReadonlyMap<ZCAttackTrait, Prefab>;
    readonly decorFrames: ReadonlyMap<string, SpriteFrame>;
    readonly hexGroundGlowFrames?: readonly SpriteFrame[];
    readonly hexPulseFrames?: readonly SpriteFrame[];
    readonly artifactClaimBurstFrames?: readonly SpriteFrame[];

    readonly artifactWaterFrames?: readonly SpriteFrame[];

    readonly mowerSmokeFrames?: readonly SpriteFrame[];

    readonly iceSlamFrames?: readonly SpriteFrame[];

    readonly warriorQiFrames?: readonly SpriteFrame[];
}

export interface IZCGamePreparedResources {

    factionSkeletons?: ReadonlyMap<string, ZCFactionSkeletons>;
    loadFactionSkeletons?: (prefabPath: string) => Promise<void>;
    readonly cardArtConfig: ICardArtConfig;
    readonly cardLevels?: ZCCardLevelUpTable;
    /** 当前章节配置 `chapterBossHpShow`（首领大血条每格实际血量，如 20000）。*/
    readonly chapterBossHpShow?: number;
    baseMatchConfig: ZCMatchConfig;
    hudPrefab: Prefab;

    boardPrefab: Prefab;
    hexPrefab: Prefab;
    unitPrefab: Prefab;
    effectPrefab: Prefab;
    wallLayerPrefab: Prefab;
    floatTextPrefab: Prefab;
    cardRevealPrefab: Prefab;
    legendBannerPrefab: Prefab;

    killBannerPrefab: Prefab | null;

    artifactBannerPrefab: Prefab | null;
    decorPrefab: Prefab;

    spawnFxPrefab: Prefab | null;
    deathFxPrefab: Prefab | null;
    buildingDestroyFxPrefab: Prefab | null;

    hitFxPrefabs: ReadonlyMap<ZCAttackTrait, Prefab>;

    spawnSelectionPrefab: Prefab | null;

    bossPanelPrefab: Prefab | null;
    unitVisualPrefabs: ReadonlyMap<ZCUnitId, Prefab>;

    captainSkinSkeletons?: ReadonlyMap<number, sp.SkeletonData>;

    captainRespawnHeadFrames?: ReadonlyMap<number, SpriteFrame>;
    effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    projectileTrailFrames?: ReadonlyMap<string, SpriteFrame>;

    artifactIconFrame: SpriteFrame | null;

    hqFrame: SpriteFrame | null;

    unknownResourceFrame: SpriteFrame | null;
    neutralResourceFrames: ReadonlyMap<string, SpriteFrame>;
    goldCoinFrame: SpriteFrame | null;
    artifactFlyGlowFrame?: SpriteFrame | null;
    artifactFlyRingFrame?: SpriteFrame | null;
    buildingFrames: ReadonlyMap<string, SpriteFrame>;
    unitOutlineCopyEffect: EffectAsset | null;

    hexGroundGlowFrames: readonly SpriteFrame[];
    hexPulseFrames: readonly SpriteFrame[];

    mowerSmokeFrames: readonly SpriteFrame[];
    artifactClaimBurstFrames: readonly SpriteFrame[];

    artifactWaterFrames: readonly SpriteFrame[];
    decorFrames: ReadonlyMap<string, SpriteFrame>;

    loadGuide: () => Promise<IZCGuidePreparedContent>;

    loadDeferredArt?: (onUpdate: (art: IZCDeferredBattleArt) => void) => Promise<void>;
}
