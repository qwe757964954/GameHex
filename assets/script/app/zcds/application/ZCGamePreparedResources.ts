import type { EffectAsset, Prefab, sp, SpriteFrame } from 'cc';
import type { ICardArtConfig } from '../../card/CardArtConfig';
import type { ZCCardLevelUpTable } from '../../card/CardUpgradeCost';
import type { ZCAttackTrait, ZCUnitId } from '../model/ZCCombatCatalog';
import type { IZCGuidePreparedContent } from '../model/ZCGuideConfig';
import type { ZCMatchConfig } from '../model/ZCMatchConfig';

/** 首帧之后分项发布的表现资源，仍归当前战斗作用域。*/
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
    /** 神器「希瓦的守护」点击时的全屏水浪序列帧（35 张）；`artifactClaimBurstFrames` 是资源点领取的格心爆炸，别混。*/
    readonly artifactWaterFrames?: readonly SpriteFrame[];
    /** 「冰山陨落」（急冻瓜 68024）的序列帧（25 张）；走 deferred，没到货时视图静默不画。*/
    readonly iceSlamFrames?: readonly SpriteFrame[];
    /** 「战士通用剑气」（冲锋三卡）的三段序列帧（12 张，1_23 … 1_34）；没到货时视图静默不画。*/
    readonly warriorQiFrames?: readonly SpriteFrame[];
}

/** 进对局前准备好的首帧资源，随战斗 ResourceScope 一起释放。*/
export interface IZCGamePreparedResources {
    readonly cardArtConfig: ICardArtConfig;
    readonly cardLevels?: ZCCardLevelUpTable;
    baseMatchConfig: ZCMatchConfig;
    hudPrefab: Prefab;
    /** 图层和层序由 prefab 声明。*/
    boardPrefab: Prefab;
    hexPrefab: Prefab;
    unitPrefab: Prefab;
    effectPrefab: Prefab;
    wallLayerPrefab: Prefab;
    floatTextPrefab: Prefab;
    cardRevealPrefab: Prefab;
    legendBannerPrefab: Prefab;
    /** 野怪击杀横栏；缺省时退回传说卡横幅的 `monsterClaim` 大字。*/
    killBannerPrefab: Prefab | null;
    /** 神器发动横栏（「玩家名 使用了神器 【神器名】」）；缺省时这一层表现整条跳过。*/
    artifactBannerPrefab: Prefab | null;
    decorPrefab: Prefab;
    /** 后补完成前为 null；尺寸和动画看 prefab。*/
    spawnFxPrefab: Prefab | null;
    deathFxPrefab: Prefab | null;
    buildingDestroyFxPrefab: Prefab | null;
    /** 按攻击方职业索引；后补完成前是空的，不猜默认职业。*/
    hitFxPrefabs: ReadonlyMap<ZCAttackTrait, Prefab>;
    /** 只有自选出生点地图会加载。*/
    spawnSelectionPrefab: Prefab | null;
    /** 只有守城局加载。*/
    bossPanelPrefab: Prefab | null;
    unitVisualPrefabs: ReadonlyMap<ZCUnitId, Prefab>;
    /** 服务端下发 `CmdBattleUnitInfo.skinId` 对应的主角皮肤骨架（按 skinId 索引）。*/
    captainSkinSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    /** 服务端下发主角皮肤对应的复活倒计时头像帧（如 `tx_02` / `tx_03`，按 skinId 索引）。*/
    captainRespawnHeadFrames?: ReadonlyMap<number, SpriteFrame>;
    effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    projectileTrailFrames?: ReadonlyMap<string, SpriteFrame>;
    /** 没配神器时 null。*/
    artifactIconFrame: SpriteFrame | null;
    /** 主城外观帧（`pvpCard` 主城行的 `buildIcon`）；主城格 `cardId` 恒 `null`，走不了 `buildingFramesByCardId`，没配时为 null（视图回退 `hq-base`）。*/
    hqFrame: SpriteFrame | null;
    /** 自选出生点阶段把中立资源种类藏起来；其他地图为 null。*/
    unknownResourceFrame: SpriteFrame | null;
    neutralResourceFrames: ReadonlyMap<string, SpriteFrame>;
    goldCoinFrame: SpriteFrame | null;
    /** 区域气泡预制体；只有自选出生点地图会加载，纵深底图由 prefab 自身绑定。*/
    spawnRegionHintPrefab: Prefab | null;
    buildingFrames: ReadonlyMap<string, SpriteFrame>;
    unitOutlineCopyEffect: EffectAsset | null;
    /** 序列帧已排好序，后补完成前为空。*/
    hexGroundGlowFrames: readonly SpriteFrame[];
    hexPulseFrames: readonly SpriteFrame[];
    artifactClaimBurstFrames: readonly SpriteFrame[];
    /** 全屏水浪（神器 69001）；到货前是空数组，点击神器只出伤害、不出水浪。*/
    artifactWaterFrames: readonly SpriteFrame[];
    decorFrames: ReadonlyMap<string, SpriteFrame>;
    /** 首次打开指南才加载，同局共用一个请求，失败可重试。*/
    loadGuide: () => Promise<IZCGuidePreparedContent>;
    /** 只有带作用域的战斗开；要等首帧画完再调，重复调用合并。*/
    loadDeferredArt?: (onUpdate: (art: IZCDeferredBattleArt) => void) => Promise<void>;
}
