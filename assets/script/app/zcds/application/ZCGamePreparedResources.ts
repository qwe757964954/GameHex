import type { EffectAsset, Material, Prefab, SpriteFrame } from 'cc';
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
    /**
     * 神器「希瓦的守护」点击使用时那颗**全屏水浪**序列帧（35 张，`units/projectiles/全屏特效_水浪`）。
     *
     * 与 `artifactClaimBurstFrames`（格心小爆炸）不是一回事：那条是资源点领取，这条是神器本身。
     */
    readonly artifactWaterFrames?: readonly SpriteFrame[];
    /**
     * 「冰山陨落」（急冻瓜 68024）的序列帧（25 张，`units/projectiles/急冻瓜_冰山陨落`）。
     *
     * 走 deferred 而不是首包：只服务一张卡，且技能要攒 9 次普攻才触发 ⇒ 到得及；
     * 没到货时视图静默不画（`ZCIceSlamFrames` 空数组），不会画成「一张不动的首帧」。
     */
    readonly iceSlamFrames?: readonly SpriteFrame[];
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
    wallPrefab: Prefab;
    wallLayerPrefab: Prefab;
    floatTextPrefab: Prefab;
    cardRevealPrefab: Prefab;
    legendBannerPrefab: Prefab;
    /** 野怪击杀横栏；缺省时退回传说卡横幅的 `monsterClaim` 大字。*/
    killBannerPrefab: Prefab | null;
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
    effectVisualPrefabs: ReadonlyMap<string, Prefab>;
    /** 没配神器时 null。*/
    artifactIconFrame: SpriteFrame | null;
    /**
     * 主城外观帧（`pvpCard` 主城行的 `buildIcon` → `image/buildings/<buildIcon>`）。
     *
     * 主城不在卡组里、主城格 `cardId` 恒 `null` ⇒ 走不了 `buildingFramesByCardId`，
     * 这一帧是主城唯一的专属外观来源；没配或图没入库时为 null（视图回退 `hq-base`）。
     */
    hqFrame: SpriteFrame | null;
    /** 自选出生点阶段把中立资源种类藏起来；其他地图为 null。*/
    unknownResourceFrame: SpriteFrame | null;
    neutralResourceFrames: ReadonlyMap<string, SpriteFrame>;
    goldCoinFrame: SpriteFrame | null;
    /** 区域气泡预制体；只有自选出生点地图会加载，纵深底图由 prefab 自身绑定。*/
    spawnRegionHintPrefab: Prefab | null;
    buildingFrames: ReadonlyMap<string, SpriteFrame>;
    wallFrames: ReadonlyMap<string, SpriteFrame>;
    wallMaterial: Material | null;
    unitOutlineCopyEffect: EffectAsset | null;
    /** 序列帧已排好序，后补完成前为空。*/
    hexGroundGlowFrames: readonly SpriteFrame[];
    hexPulseFrames: readonly SpriteFrame[];
    artifactClaimBurstFrames: readonly SpriteFrame[];
    /** 全屏水浪（神器 69001）；到货前是空数组 ⇒ 点击神器只出伤害、不出水浪。*/
    artifactWaterFrames: readonly SpriteFrame[];
    decorFrames: ReadonlyMap<string, SpriteFrame>;
    /** 首次打开指南才加载，同局共用一个请求，失败可重试。*/
    loadGuide: () => Promise<IZCGuidePreparedContent>;
    /** 只有带作用域的战斗开；要等首帧画完再调，重复调用合并。*/
    loadDeferredArt?: (onUpdate: (art: IZCDeferredBattleArt) => void) => Promise<void>;
}
