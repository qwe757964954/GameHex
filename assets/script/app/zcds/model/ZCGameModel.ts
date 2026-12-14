import { ZCCardRarity, ZCCombatEventType } from './ZCCombatCatalog';
import {
    ZCActionFailureReason, ZCBuildingType, ZCCombatAudioCue, ZCCombatFloatTextKind, ZCCombatTargetKind,
    ZCDamageSourceKind, ZCUnitBattleState, ZCGameStatus, ZCTileState, ZCExtraFloatTextKind, type ZCFloatTextKind,
} from './ZCGameTypes';
import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../core/hex/HexGridLayout';
import { ZCDC_LOG_DAMAGE_FLOAT, ZCDC_LOG_MINE_INCOME, ZCDC_LOG_SKILL_ANNOUNCE } from '../ZCDCLogSwitch';
import { missileLog, zcIsMissileWatchUnit } from '../ZCMissileSkillDiagnostics';
import { announceLog, announceLogOnce } from '../ZCSkillCastDiagnostics';
import { ZCCaptureSystem } from './systems/ZCCaptureSystem';
import { ZCCaptainSystem } from './systems/ZCCaptainSystem';
import { ZC_PROJECTILE_MISS_DISTANCE, ZCCombatSystem } from './systems/ZCCombatSystem';
import { ZC_COMBAT_DEFAULTS } from './ZCCombatDefaults';
import type { IZCModelServices } from './systems/ZCModelServices';
import { ZCMovementSystem } from './systems/ZCMovementSystem';
import { zcMonsterPosition, ZCNeutralFeatureSystem } from './systems/ZCNeutralFeatureSystem';
import { ZCProjectileContext, ZCProjectileSystem } from './systems/ZCProjectileSystem';
import { ZCTileSystem } from './systems/ZCTileSystem';
import { ZCUnitRegistry } from './systems/ZCUnitRegistry';
import {
    ZCSummonSystem,
    ZCUnitSystem,
    type IZCSummonContext,
    type IZCUnitContext,
} from './systems/ZCUnitSystem';
import { ZCUnitTargeting } from './systems/ZCUnitTargeting';
import { ZCSkillResolutionSystem } from './systems/ZCSkillResolutionSystem';
import {
    ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES, zcChainArcPieceLayout,
} from './ZCChainLightningFx';
import { zcCombatEffectFadeSecondsOf } from './ZCCombatEffectFlight';
import { ZC_EFFECT_PATHS, ZC_EFFECT_BEHAVIOR_KEYS, zcEffectDurationOf, zcTowerAttackFxOf } from './ZCEffectCatalog';
import { ZC_EFFECT_SCALE, ZC_TOWER_FIRE_PULSE_STRETCH } from './ZCEffectTuning';
import { zcFallbackTowerDefinition, zcTowerRangeHex } from './ZCPvpConfigCompiler';
import {
    isZCActiveSkillCast, zcAnnounceActiveNames, zcAnnounceSkillNameIndex, type IZCAnnounceSkillPlanLike,
} from './ZCSkillAnnounceRules';
import type { ZCBattlePresentationEvents, ZCGameRenderFrame, ZCGameRenderHex, ZCCaptainRespawn } from './ZCGameRenderFrame';
import { ZCMapGeometry } from './ZCMapGeometry';
import { zcReinforcementSpawnHexOf, ZCMonsterFocusToggleKind, type IZCMonsterFocusToggleResult } from './ZCMonsterPresentation';
import { captureZCMatchConfig, ZCMatchConfig, ZCPveDefenceConfig, type ZCMatchMap } from './ZCMatchConfig';
import { ZCSnapshotCodec } from './ZCSnapshotCodec';
export {
    defenceMonsterScale,
    ZC_DEFENCE_MONSTER_SCALE_MAX,
    ZC_DEFENCE_SPAWN_INTERVAL_SECONDS,
    type ZCDefenceWaveProgress,
} from './systems/ZCEconomySystem';
export { ZC_SUMMON_AURA_COVER_SCALE, zcSummonAuraLeashHalfWorld } from './systems/ZCUnitSystem';

/** 20 Hz 固定逻辑步长；每次最多接受 5 秒，限制后台恢复时的主线程阻塞。*/
export const ZC_SIMULATION_STEP_SECONDS = 0.05;
export const ZC_MAX_TICK_SECONDS = 5;
/**
 * NPC 翻地块间隔下限（秒），openGrideTime 的保底阈值，低于 1 秒按 1 秒处理。
*/
const ZC_AI_MIN_DEVELOP_INTERVAL_SECONDS = 1;
const EMPTY_CONNECTED_DEVELOPED_HEXES: readonly number[] = [];
/** 守卫塔开火音效按技能行定职业；未登记时近战兜底战士、远程/范围兜底射手。 */
const ZC_TOWER_AUDIO_TRAITS: Readonly<Record<number, ZCAttackTrait>> = Object.freeze({
    30691: ZCAttackTrait.Archer,
    30692: ZCAttackTrait.Mage,
    30693: ZCAttackTrait.Archer,
    30694: ZCAttackTrait.Mage,
});

/** 投影对象的内部可变版本：对外仍经 `ZCGameRenderHex` 的只读视图暴露。*/
interface ZCMutableRenderHex {
    state: DeepReadonly<ZCHexState>;
    canDevelop: boolean;
    canBuildTower: boolean;
    towerUnlockOwner: ZCOwner | null;
    cooldown: DeepReadonly<ZCBuildingCooldownState> | null;
    activation: DeepReadonly<ZCHexActivation> | null;
    connectedDevelopedHexIds: readonly number[];
}

import { ZCArtifactEffectType, ZCArtifactSystem, type IZCAiArtifactState } from './systems/ZCArtifactSystem';
// 神器「希瓦的守护」的伤害要等全屏水浪播完才生效 ⇒ 延迟量取特效总时长（唯一真源）。
import { ZC_ARTIFACT_WATER_IMPACT_SECONDS } from './ZCArtifactWaterFx';
import { ZCAttackResolutionSystem, type IZCAttackResolutionContext, type IZCStructureDamageSource } from './systems/ZCAttackResolutionSystem';
import { ZCDamageResolutionSystem, type IZCDamageResolutionContext, HATRED_SECONDS } from './systems/ZCDamageResolutionSystem';
import { ZCDevelopmentSystem, type IZCDevelopmentContext } from './systems/ZCDevelopmentSystem';
import {
    ZCEconomyContext,
    ZCEconomySystem,
    ZCTowerDefenceWaveSystem,
    type IZCTowerDefenceContext,
    type ZCDefenceWaveProgress,
} from './systems/ZCEconomySystem';
import { ZCGroundZoneSystem, type IZCGroundZoneContext } from './systems/ZCGroundZoneSystem';
import { ZCLegacyCombatSystem, type IZCLegacyCombatContext } from './systems/ZCLegacyCombatSystem';
import { ZCOutcomeSystem, type IZCOutcomeContext } from './systems/ZCOutcomeSystem';
import { ZCSkillTriggerSystem, type IZCSkillCastArgs, type IZCSkillTriggerContext, ZCSkillCastKey } from './systems/ZCSkillTriggerSystem';
import { ZCStatusResolutionSystem, type IZCStatusResolutionContext } from './systems/ZCStatusResolutionSystem';
import { ZCTargetingSystem, type ZCTargetingContext } from './systems/ZCTargetingSystem';
import {
    ZC_CARD_START_SECONDS,
    ZCBattlePresentationQueue,
    type IZCCardRevealOptions, type IZCFloatTextOptions,
} from './ZCBattlePresentationQueue';
import {
    cardCounterMultiplier,
    cardTypeToBuilding,
    findCatalogCard,
    luckTextOfTier,
    rarityDisplayName,
    rarityRank,
    type ZCAttackProfile,
    ZCAttackTrait,
    ZCDeckBonuses,
    ZCDeckCard,
    ZCUnitDefinition,
} from './ZCCombatCatalog';
import type { IZCCarriedArtifact, ZCRuntimeRules } from './ZCGameRuntimeConfig';
import {
    ZCLegacySkillEffectRuntime,
    type ZCLegacyBuffApplication,
    type ZCLegacySkillEvaluation,
} from './ZCLegacySkillEffect';
import { compileZCMatchRuntime } from './ZCMatchRuntimeCompiler';
import {
    applyZCTowerStatBonus,
    EMPTY_ZC_TOWER_PASSIVE_BONUSES,
    resolveZCTowerPassiveBonuses,
    selectZCTowerPassivePlans,
    type IZCTowerPassiveBonuses,
    type IZCTowerPassivePlan,
    type ZCUnitStatPatch,
} from './ZCModifierRuntime';
import { type ZCPvpRarityModifier, ZCPvpTileType } from './ZCPvpTileRules';
import type { ZCSkillRuntimeDefinition } from './ZCSkillRuntime';
import { ZCStatusSystem } from './ZCStatusEffect';

import { type ZCFaction, ownersForPlayerCount, ZC_OWNER_ORDER, ZCOwner } from './ZCMapConfig';
import {
    isZCAwakeMonster, isZCNeutralResourceBuilding, neutralResourceItemOf, ZCNeutralResourceType,
    type IZCNeutralResourceItem,
} from './ZCNeutralResourceGroup';
export { ZCActionFailureReason } from './ZCGameTypes';
export type {
    ZCActionResult,
    ZCBuildingCooldownState,
    ZCBuildingType,
    ZCCardReveal,
    ZCCombatEvent,
    ZCCombatEventType,
    ZCCombatFloatTextKind,
    ZCDevelopResult,
    ZCFloatText,
    ZCFloatTextKind,
    ZCGameStatus,
    ZCHexActivation,
    ZCHexState, ZCProjectileState, ZCScoreBreakdown,
    ZCSnapshot,
    ZCTileState,
    ZCUnitBattleState,
    ZCUnitState
} from './ZCGameTypes';
export {
    configureZCMap,
    defaultZCSectionAt, getZCLocalPlayerCountOverride, getZCMapOwner,
    getZCMapSection, isRandomMapCandidate,
    ownerForSection,
    ownersForPlayerCount, ZC_DEFAULT_HOME_MIN_DISTANCE,
    ZC_DEFAULT_RESOURCE_MIN_DISTANCE,
    ZC_DEPTH_ORDER,
    ZC_DEPTH_TENDENCY,
    ZC_ENEMY_HOME_ID,
    ZC_HEX_CONFIG,
    ZC_INITIAL_TERRITORY,
    ZC_MAP_ART,
    ZC_MAP_CITY_MODE,
    ZC_MAP_COLUMNS, ZC_MAP_HOME_CANDIDATES, ZC_MAP_HOMES,
    ZC_MAP_ID,
    ZC_MAP_PLAYER_COUNT,
    ZC_MAP_REGIONS, ZC_MAP_RESOURCE_POINTS,
    ZC_MAP_ROWS,
    ZC_MAP_SECTIONS,
    ZC_MAP_SPACING, ZC_OWNER_ORDER, ZC_PLAYER_HOME_ID,
    ZC_RESOURCE_MIN_DISTANCE_FLOOR,
    ZC_TENDENCY_TEXT
} from './ZCMapConfig';
export type {
    ZCCityMode, ZCDepth, ZCFaction, ZCHexConfig, ZCMapArt, ZCMapHome, ZCMapHomeCandidates, ZCMapLayout,
    ZCMapRegion, ZCMapResolvedResource, ZCMapResourcePoint, ZCMapSpacing, ZCOwner, ZCPlayerCount, ZCSection, ZCTendency
} from './ZCMapConfig';

import type {
    DeepReadonly,
    ZCActionResult,
    ZCBuildingCooldownState,
    ZCCardReveal,
    ZCCombatEvent,
    ZCCombatTarget,
    ZCDamageSource,
    ZCDevelopResult,
    ZCFloatText,
    ZCHexActivation,
    ZCHexState,
    ZCHitFx,
    ZCHitFxSurface,
    ZCProjectileState,
    ZCScoreBreakdown,
    ZCSnapshot,
    ZCUnitState,
} from './ZCGameTypes';

 /** 《占城大师》PVE 对局纯逻辑层，不依赖 Cocos API。
 * 棋盘解析在 ZCMapConfig，状态结构在 ZCGameTypes，地块生成与抽取规则在 ZCPvpTileRules。
*/

/**
 * 结算 MVP 的逐卡统计（同一张卡的多只兵合并；键为 `owner:cardId`）。
 * 只在本局生命周期有效，不进快照。
*/
export interface IZCCardDamage {
    readonly owner: ZCOwner;
    readonly unitId: string;
    readonly cardId: string;
    readonly damage: number;
    readonly damageTaken: number;
}

/** 内部账本（同字段但可写；对外只暴露 `IZCCardDamage` 只读形态）。*/
type ZCCardDamageLedger = { -readonly [K in keyof IZCCardDamage]: IZCCardDamage[K] };

export const ZC_UNIT_CAP = 100;
/**
 * 上报的帧事件操作码（协议 `CmdBattleFrameInfo.op`）：1=翻格、2=释放技能、4=出生点。
 * （协议还有 3=聊天，客户端没有战斗内聊天，不采集。）
*/
const FRAME_OP_DEVELOP = 1;
const FRAME_OP_SKILL = 2;
const FRAME_OP_SPAWN = 4;

/** 城墙/建筑占据一格，近战单位可从相邻格继续靠近并攻击其边缘。*/
const STRUCTURE_TARGET_BODY_RADIUS = 80;
/** 弹道扫掠段检测结构目标的采样步长（逻辑 px，小于半格 21 以防跨格漏判） */
const STRUCTURE_SAMPLE_STEP = 8;
/** 伤害飘字存活时长（秒）。*/
const FLOAT_TEXT_DAMAGE_SECONDS = 0.85;
/**
 * 金币掉落飘字存活时长（秒）；曲线见 `floatTextGoldDrop`（掉落 30% / 停顿 15% / 缩小 55%）。
 * 0.62s 才配得上「迅速缩小消失」的手感，拉长会变回慢慢缩小。
*/
const FLOAT_TEXT_GOLD_SECONDS = 0.62;
/**
 * 建筑产金飘字存活时长（秒）：上升 50px 再淡出，0.9s 分成上升 0.63s、顶端淡出 0.27s。
 * 与击杀掉落的 0.62s 拆开，两者表现不同。
*/
const FLOAT_TEXT_GOLD_INCOME_SECONDS = 0.9;
/**
 * 治疗飘字存活时长（秒）：直线上升 75 像素的播完时长。
 *
 * 独立于伤害飘字的 floatTextDamageSeconds 配置，保持治疗提示短促明快的节奏。
 */
const FLOAT_TEXT_HEAL_SECONDS = 0.2;
/**
 * 治疗光环的竖直抬升（视图像素）：单位根节点位于逻辑脚点，光环需对齐身体中心。
 */
const HEAL_AURA_LIFT_PX = 49;
/**
 * 治疗光环跟随单位体型的缩放权重（0.5 表示半程跟随），结果钳制在 [0.75, 2]。
 *
 * 避免巨型单位光环过大遮挡画面，或缩小单位无法套住角色。
 */
const HEAL_AURA_BODY_FOLLOW = 0.5;
const HEAL_AURA_SCALE_MIN = 0.75;
const HEAL_AURA_SCALE_MAX = 2;
/**
 * 同一单位两次治疗光环的最小触发间隔（秒）。
 *
 * 对吸血、持续跳血等高频治疗入口做节流，0.35 秒内的连续回血合并表现。
 */
const HEAL_AURA_MIN_INTERVAL_SECONDS = 0.35;
/**
 * 通用治疗特效的 Spine 动画名（需与 eff_cost_01.skel 唯一动画段名称保持一致）。
 */
const HEAL_AURA_CLIP = 'eff_buff_heal';

/** 治疗光环的体型倍率：半程跟随 `bodyScale`，钳在 [0.75, 2]（口径见常量注释）。*/
function healAuraScaleOf(unit: Readonly<ZCUnitState>): number {
    const body = Number.isFinite(unit.bodyScale) ? (unit.bodyScale as number) : 1;
    const followed = 1 + (body - 1) * HEAL_AURA_BODY_FOLLOW;
    return Math.max(HEAL_AURA_SCALE_MIN, Math.min(HEAL_AURA_SCALE_MAX, followed));
}
/**
 * 受击特效存活时长（秒）。队列保留时长与拿不到 clip 时的兜底共用。
 * 正常播放由 `ZCEffectPool.HIT_FX_TARGET_SECONDS` 压到 0.15s，两处必须同值（有测试断言）。
*/
const HIT_FX_SECONDS = 0.15;
/**
 * 出兵落点相对兵营中心的偏移半径（逻辑单位），取 20 而不是行距一半的 21。
 * 21 正好压在相邻格的公共边上，归属会判给上邻格；退 1 后任意角度都落在本格内。
*/
const SPAWN_OFFSET_RADIUS = HEX_GRID_LOGICAL_ROW_STEP / 2 - 1;
interface ZCEffectiveDefinitionCacheEntry {
    artifact: IZCCarriedArtifact | undefined;
    readonly revision: number;
    readonly inherited: ZCUnitState['inheritedStats'];
    readonly gateSize: ZCUnitState['gateSize'];
    readonly gateScale: ZCUnitState['gateScale'];
    readonly gateMove: ZCUnitState['gateMoveMultiplier'];
    readonly gateAttackSpeed: ZCUnitState['gateAttackSpeedMultiplier'];
    readonly gateDamage: ZCUnitState['gateDamageMultiplier'];
    readonly def: ZCUnitDefinition;
}

export class ZCGameModel {
    private readonly neutralFeatures: ZCNeutralFeatureSystem;
    private state: ZCSnapshot;
    private debugDraw: { card: ZCDeckCard; remaining: number } | null = null;
    private readonly debugCards = new Map<string, ZCDeckCard>();
    /** 服务端完成战斗接口需要的操作记录，随结算 commands 一起上报。*/
    readonly frameEvents: Array<{ frameId: number; owner: ZCOwner; op: number; params: number[] }> = [];
    private readonly config: ZCMatchConfig;
    private readonly activeOwners: readonly ZCOwner[];
    private readonly geometry: ZCMapGeometry;
    /** 弹道找结构目标时复用（每次调用开头清空），避免每帧每弹道新建 Set。*/
    private readonly structureHexScratch = new Set<number>();
    private readonly captureSystem: ZCCaptureSystem;
    private readonly captainSystem: ZCCaptainSystem;
    private readonly captainSpawnSeconds: number;
    private readonly captainUnitId: string | null;
    /** 模型能力表：各系统 context 从这里取子集，见 `IZCModelServices`。*/
    private readonly services: IZCModelServices;
    private readonly movement: ZCMovementSystem;
    private readonly economyContext: ZCEconomyContext;
    private readonly definitions: ReadonlyMap<string, ZCUnitDefinition>;
    /** 静态技能/星级修正按阵营隔离并预计算，tick 内不再分配临时对象。*/
    private readonly effectiveDefinitions: Record<ZCOwner, ReadonlyMap<string, ZCUnitDefinition>>;
    /** 扩展数值属性的累加表（暴击、弹幕、连击、产兵等），按席位与单位编号索引。*/
    private readonly unitStatPatches: Partial<Record<ZCOwner, ReadonlyMap<string, ZCUnitStatPatch>>> = {};
    private readonly cards: Record<ZCOwner, ReadonlyMap<string, ZCDeckCard>>;
    private readonly skillRuntime: Record<ZCOwner, ReadonlyMap<string, ZCSkillRuntimeDefinition>>;
    private readonly neutralSkillRuntime: ReadonlyMap<string, ZCSkillRuntimeDefinition>;
    private readonly legacySkillRuntime: ZCLegacySkillEffectRuntime;
    private readonly legacyAttributes: Record<ZCOwner, ReadonlyMap<string, Readonly<Record<string, unknown>>>>;
    private readonly units = new ZCUnitRegistry();
    private readonly statusSystem = new ZCStatusSystem();
    /** 按单位状态版本 + 门/继承字段缓存 effectiveDefinition，避免每次候选/攻击重算。*/
    private readonly effectiveCache = new Map<number, ZCEffectiveDefinitionCacheEntry>();
    /**
     * 本帧「被减速」的单位 id（脚底脚印粒子的判据）。
     * 一个逻辑步只扫一次状态：60 Hz 显示帧里没有推进逻辑时直接复用上一拍 ——
     * 状态只会在 `advance` 里变，逐帧重扫纯属白算。
     */
    private readonly slowedUnits = new Set<number>();
    private slowedUnitsElapsed = Number.NaN;
    private readonly projectileSystem = new ZCProjectileSystem();
    private readonly statusResolutionSystem = new ZCStatusResolutionSystem();
    private readonly defenceWaveSystem = new ZCTowerDefenceWaveSystem();
    private readonly projectileContext: ZCProjectileContext;
    private readonly targetingContext: ZCTargetingContext;
    private readonly unitTargeting: ZCUnitTargeting;
    private readonly radiusHexes = new Map<string, readonly number[]>();
    private targetHexRevision = -1;
    private readonly targetHexes: ZCHexState[] = [];
    /** 按索敌方 owner 预分组：怪物对所有人可索敌，其余目标只进入非己方 owner 的组。*/
    private readonly candidateHexesByOwner = new Map<ZCOwner, ZCHexState[]>(
        ZC_OWNER_ORDER.map(owner => [owner, [] as ZCHexState[]]),
    );
    private readonly exposedWalls = new Set<number>();
    private tileStatesDirty = true;
    private topologyRevision = 0;
    private readonly connectedDevelopedCache = new Map<number, readonly number[]>();
    private hexRenderMap: Map<number, ZCMutableRenderHex> | null = null;
    /** 投影字段最近一次刷新对应的逻辑时钟；同一逻辑步的多个显示帧直接复用。*/
    private hexRenderElapsed = -1;
    private hexRenderTopologyRevision = -1;
    /** 席位到地块数量的缓存，供 HUD 每帧直接读取。*/
    private readonly territoryCounts = new Map<ZCFaction, number>();
    private territoryCountsReady = false;
    private readonly unitContext: IZCUnitContext;
    private readonly groundZoneContext: IZCGroundZoneContext;
    private readonly attackResolutionContext: IZCAttackResolutionContext;
    private readonly statusResolutionContext: IZCStatusResolutionContext;
    private readonly damageResolutionContext: IZCDamageResolutionContext;
    private readonly developmentContext: IZCDevelopmentContext;
    private readonly skillTriggerContext: IZCSkillTriggerContext;
    private readonly summonContext: IZCSummonContext;
    private readonly defenceContext: IZCTowerDefenceContext;
    private createAttackResolutionContext(): IZCAttackResolutionContext {
        return {
            rules: this.services.rules,
            counters: this.config.counters,
            cards: this.cards,
            skillRuntime: this.skillRuntime,
            neutralSkillRuntime: this.neutralSkillRuntime,
            statPatches: this.unitStatPatches,
            deckBonuses: this.deckBonuses,
            unitById: this.units.byId,
            geometry: this.services.geometry,
            statusSystem: this.services.statusSystem,
            random: this.services.random,
            currentTarget: (unit, out?) => this.unitTargeting.current(unit, out),
            effectiveDefinition: this.services.effectiveDefinition,
            evaluateLegacySkill: (unit, keys, target, critical) => this.evaluateLegacySkill(unit, keys, target, critical),
            applyLegacySelfBuffs: (unit, buffs) => this.applyLegacySelfBuffs(unit, buffs),
            unitPosition: this.services.unitPosition,
            damageUnit: this.services.damageUnit,
            tryExecuteUnit: (unit, chance, owner, sourceId, text) => this.tryExecuteUnit(unit, chance, owner, sourceId, text),
            applyHitStatus: (unit, id, sourceId) => this.applyHitStatus(unit, id, sourceId),
            applyLegacyBuffs: (unit, buffs, sourceId) => this.applyLegacyBuffs(unit, buffs, sourceId),
            damageWall: (source, wall, damage) => this.damageWall(source, wall, damage),
            damageBuilding: (source, building, damage) => this.damageBuilding(source, building, damage),
            unitsInRadius: (id, radius) => this.unitsInRadius(id, radius),
            // 吸血回血与横扫击退复用状态系统与模型公共入口，保持治疗上限、飘字与地形阻挡口径一致。
            healUnit: (unit, amount) => ZCStatusResolutionSystem.healUnit(unit, amount, this.statusResolutionContext),
            applyKnockback: (target, source, amount) => this.applyLegacyKnockback(target, source, amount),
            //  追踪导弹：把攻击系统构造好的弹体写进对局状态（复用既有 `state.projectiles` 口径，
            //  弹道飞行 / 碰撞 / 命中结算都在 `ZCProjectileSystem` + `resolveProjectileHit` 里完成）。
            pushProjectile: (projectile) => { this.state.projectiles.push(projectile); },
            emitAudioCue: (unit, kind) => this.emitUnitAudioCue(unit, kind),
        };
    }
    private readonly legacyCombatContext: IZCLegacyCombatContext = {
        rules: () => this.rules,
        legacyConfig: () => this.config.legacySkillEffects,
        legacyAttributes: (owner) => this.legacyAttributes[owner],
        legacySkillRuntime: () => this.legacySkillRuntime,
        statusSystem: () => this.statusSystem,
        random: () => this.random(),
        bonusesFor: (owner) => this.bonusesFor(owner),
        effectiveUnitDefinition: (unit) => this.effectiveUnitDefinition(unit),
        unitById: (id) => this.units.byId.get(id),
        hex: (id) => this.hex(id),
        applyLegacyKnockback: (target, source, amount) => this.applyLegacyKnockback(target, source, amount),
    };
    private readonly random: () => number;
    private readonly rules: Readonly<ZCRuntimeRules>;
    private readonly deckBonuses: Readonly<Record<ZCOwner, ZCDeckBonuses>>;
    private readonly pveDefence: Readonly<ZCPveDefenceConfig> | null;
    private readonly outcomeContext: IZCOutcomeContext;
    /**
     * NPC 两次翻地块的最小间隔（秒），仅约束 NPC 席位；首次翻格不延迟。
     * 取 1 秒与 openGrideTime 的较大值；0 或缺省时按全局 enemyAiIntervalSeconds。
    */
    private readonly aiDevelopIntervalSeconds: number;
    /**
     * levelInfo.gradeProModifier：NPC 席位翻地块抽卡的品质权重乘数，仅对非玩家席位生效；null 表示未配置。
    */
    private readonly npcRarityModifier: ZCPvpRarityModifier | null;
    /**
     * 本局的非真人席位（关卡 PVE / 塔防 NPC 队伍）；空 = 全员真人。
     * 只服务伤害飘字口径，见 `floatTextToneOf`。真源是 `ZCMatchConfig.npcOwners`，不按 owner 反推。
    */
    private readonly npcOwners: readonly ZCOwner[];
    /**
     * 本局真正的胜方（draw/未定 = null），由 `ZCOutcomeSystem` 写入。
     * `status` 只分我方视角胜负，4 人局无法反推胜方，结算铺地靠这个字段。刻意不进快照。
    */
    private matchWinner: ZCOwner | null = null;
    /** 本局有效伤害统计；重开清零，存档恢复从零统计。*/
    private readonly damageDealt: Record<ZCOwner, number> = { player: 0, enemy: 0, enemy2: 0, enemy3: 0 };
    /** 每方「承受伤害」累计值；只给对局结算页（GameRunAway）读，不进快照。*/
    private readonly damageTaken: Record<ZCOwner, number> = { player: 0, enemy: 0, enemy2: 0, enemy3: 0 };
    /**
     * 逐卡伤害统计（键为 owner:cardId），供结算 MVP 评选使用；
     * 同一张卡召唤出的多个单位合并累计，重开清零、不进快照。
    */
    private readonly cardDamage = new Map<string, ZCCardDamageLedger>();
    /**
     * 各席位「被清空」的先后（已开发地块归零那一刻入列，同一席位只记首次）。
     * 结算统计面板排敌方玩家时，名次并列的用死亡先后收口；重开清零、不进快照。
     */
    private readonly defeatOrder: ZCOwner[] = [];
    /**
     * 单位实例编号到卡归属信息的映射。
     * 单位阵亡后仍保留记录，确保延迟或余波伤害仍能计入对应卡牌统计。
    */
    private readonly unitCards = new Map<number, Omit<IZCCardDamage, 'damage' | 'damageTaken'>>();

    /**
     * 建成的兵营「首批兵」延迟生成队列：开格动画期间单位不能提前站上来。
     * 建造中完工那条路径没有激活表现，不经过这里。
    */
    private readonly deferredBarracksSpawns: Array<{ atSeconds: number; hexId: number }> = [];

    private readonly presentation = new ZCBattlePresentationQueue();
    /**
     * 本局已播报过大招通报的 cardId 集合，同一张卡每局最多一次。
     * 去重放在模型层，避免视图节点回收导致重复；重开清零，不进快照。
    */
    private readonly announcedActiveSkills = new Set<string>();
    /** `[金矿诊断]` 去重键：`owner:cardId:level:amount`，一局每席位每等级只打一行。*/
    private readonly mineIncomeLogged = new Set<string>();
    /**
     * unitId:behaviorKey 到主动技名称的懒建索引，构筑期由 `pvpSkillPlan.skillName` 冻结生成。
     * 只收 `active_cd` / `active_attack` 两行，供大招通报展示真名。
    */
    private announceSkillNames: ReadonlyMap<string, string> | null = null;
    /**
     * 全表主动技能名称放行集合（与技能索引同源），用于过滤普攻、被动及特效名事件。
     */
    private announceActiveNames: ReadonlySet<string> | null = null;
    /**
     * 每个单位上次触发治疗光环的时间戳（unit.id 到 elapsedSeconds），仅用于表现节流，不进快照。
     */
    private readonly healAuraAt = new Map<number, number>();
    /**
     * 本局唯一随机源：用于初始地块分布、抽卡与金币保底、AI 选格及单位出生抖动。
     * 正式对局使用服务端种子生成的确定性随机函数；缺省时回落 Math.random。
    */
    constructor(snapshot?: ZCSnapshot | null, random: () => number = Math.random, config?: ZCMatchConfig) {
        this.random = random;
        this.config = captureZCMatchConfig(config);
        this.legacySkillRuntime = new ZCLegacySkillEffectRuntime(this.config.legacySkillEffects);
        this.activeOwners = ownersForPlayerCount(this.config.map.playerCount ?? 2);
        for (const definition of this.config.statusDefinitions ?? []) this.statusSystem.register(definition);
        this.rules = this.config.rules;
        this.pveDefence = this.config.pveDefence?.waves.length ? this.config.pveDefence : null;
        // 仅对配置了正数间隔的关卡做 NPC 翻格限速；0 表示按全局节奏执行。
        const openGrideTime = Number(this.config.openGrideTime);
        // NPC 翻地块最小间隔取 1 秒下限与配置值的较大者；0 表示不额外限速，按全局节奏执行。
        this.aiDevelopIntervalSeconds = Number.isFinite(openGrideTime) && openGrideTime > 0
            ? Math.max(ZC_AI_MIN_DEVELOP_INTERVAL_SECONDS, openGrideTime)
            : this.rules.enemyAiIntervalSeconds;
        // 空对象等价于未配置品质权重乘数，提前归一为 null 避免每拍重复计算。
        const gradeProModifier = this.config.gradeProModifier;
        this.npcRarityModifier = gradeProModifier && Object.keys(gradeProModifier).length > 0
            ? gradeProModifier
            : null;
        this.npcOwners = this.config.npcOwners ?? [];
        this.outcomeContext = {
            activeOwners: this.activeOwners,
            pveDefence: this.pveDefence,
            homeId: (owner) => this.homeId(owner),
        };
        this.geometry = new ZCMapGeometry(this.config.map);
        this.captureSystem = new ZCCaptureSystem(this.geometry, this.config.map, this.rules);
        this.services = this.buildServices();
        this.groundZoneContext = this.buildGroundZoneContext();
        this.targetingContext = this.buildTargetingContext();
        this.projectileContext = this.buildProjectileContext();
        const compiled = compileZCMatchRuntime(this.config);
        this.definitions = compiled.definitions;
        this.captainSpawnSeconds = this.config.pveDefence ? 0 : this.config.captainSpawnSeconds ?? 0;
        this.captainUnitId = this.config.units.find(unit => unit.captain)?.unitId ?? null;
        this.effectiveDefinitions = compiled.effectiveDefinitions;
        this.unitStatPatches = compiled.unitStatPatches;
        this.skillRuntime = compiled.skillRuntime;
        this.neutralSkillRuntime = compiled.neutralSkillRuntime;
        this.legacyAttributes = compiled.legacyAttributes;
        this.deckBonuses = compiled.deckBonuses;
        this.cards = {
            player: compiled.cards, enemy: compiled.cards,
            enemy2: compiled.cards, enemy3: compiled.cards,
        };
        this.attackResolutionContext = this.createAttackResolutionContext();
        this.damageResolutionContext = this.buildDamageResolutionContext();
        this.developmentContext = this.buildDevelopmentContext();
        this.statusResolutionContext = this.buildStatusResolutionContext();
        this.skillTriggerContext = this.buildSkillTriggerContext();
        this.registerRuntimeStatuses();
        this.economyContext = this.buildEconomyContext();
        this.movement = this.buildMovement();
        this.summonContext = this.buildSummonContext();
        this.defenceContext = this.buildDefenceContext();
        this.unitTargeting = this.buildUnitTargeting();
        this.captainSystem = new ZCCaptainSystem({
            owners: this.activeOwners, map: this.config.map, geometry: this.geometry, rules: this.rules,
            units: this.units, movement: this.movement, random: this.random,
            homeId: owner => this.homeId(owner), hex: id => this.hex(id),
            canSpawn: owner => this.canSpawnCaptain(owner),
            spawn: (owner, hq) => this.spawnCaptain(owner, hq),
        });
        this.unitContext = this.buildUnitContext();
        this.neutralFeatures = new ZCNeutralFeatureSystem(this.config.map, {
            random: this.random,
            definition: unit => this.effectiveUnitDefinition(unit),
            ownerBuildingLevels: this.config.ownerBuildingLevels,
            ownerWallSkills: this.config.ownerWallSkills,
            monsterDefinition: card => this.unitDefinition(card.unitId),
            rules: this.rules,
            cloneUnit: unit => this.cloneGateUnit(unit),
            spawnBatch: hex => this.spawnFirstBarracksUnit(hex),
            damageUnit: (unit, damage, owner) => { this.damageUnit(unit, damage, { owner: owner ?? 'neutral', kind: ZCDamageSourceKind.Building }); },
            damageStructure: (hex, damage, owner, fromId) => {
                const from = this.config.map.hexes[fromId];
                const source = { owner, freeX: from.x, freeY: from.y };
                if (hex.wallHp > 0) this.damageWall(source, hex, damage, true);
                else this.damageBuilding(source, hex, damage);
            },
            capture: (hex, owner) => this.captureEmptyTile(hex, owner),
            changed: () => { this.tileStatesDirty = true; this.invalidateTerrain(); },
        });
        this.restoreOrCreateState(snapshot);
    }

    // 构造期将只读系统上下文按职责窄化装配，避免各系统越权读取或修改无关状态字段。

    // 用箭头函数而不是方法引用：这些回调会在系统内部的任意时刻被调用，
    // 必须把 this 绑死在组合根上，不能依赖调用方的 this。
    private buildServices(): IZCModelServices {
        return {
            rules: this.rules,
            statusSystem: this.statusSystem,
            geometry: this.geometry,
            random: () => this.random(),
            unitPosition: (unit, result) => this.unitPosition(unit, result),
            effectiveDefinition: (unit) => this.effectiveUnitDefinition(unit),
            damageUnit: (unit, damage, source) => this.damageUnit(unit, damage, source),
            hex: (id) => this.hex(id),
            hasExposedWall: (hex) => this.hasExposedWall(hex),
            unitCount: (owner) => this.unitCount(owner),
            spawnUnit: (owner, card, tier, hexId) => this.spawnUnit(owner, card, tier, hexId),
            bonuses: (owner) => this.bonusesFor(owner),
        };
    }

    private buildGroundZoneContext(): IZCGroundZoneContext {
        return {
            // 两段式追击区域每帧查询目标位置，直接走索引查找以保证 O(1) 复杂度。
            unitById: (id) => this.units.byId.get(id),
            hexStep: HEX_GRID_LOGICAL_ROW_STEP,
            hexIdAt: (x, y) => this.geometry.hexIdAt(x, y),
            unitsInRadius: (hexId, radiusHex) => this.unitsInRadius(hexId, radiusHex),
            unitPosition: this.services.unitPosition,
            damageUnit: this.services.damageUnit,
            // 区域牵引复用模型统一位移通道，遇到不可通行格自动折半重试并清除寻路目标。
            displaceUnit: (unit, dx, dy) => this.displaceUnit(unit, dx, dy),
            combatDistanceScale: this.rules.combatDistanceScale,
            ensureSlowStatus: (id, speedPct, duration) => this.ensureMoveSpeedStatus(id, speedPct, duration),
            applyStatus: (unit, id, options) => this.statusSystem.apply(String(unit.id), id, options),
            exportStatusEffects: () => this.statusSystem.exportSnapshot(),
            // 命中挂状态的概率判定使用对局确定性随机源，保证回放与快照一致。
            random: this.services.random,
            // 区域波次的吸血需回溯源单位并校验其仍在场；注意 attackResolutionContext 在此之后构造，需通过闭包延迟访问。
            lifestealFromHit: (sourceUnitId, hitText) => {
                const source = this.units.byId.get(sourceUnitId);
                if (!source || source.battleState === ZCUnitBattleState.Dead) return;
                ZCAttackResolutionSystem.applyLifesteal(source, hitText, this.attackResolutionContext);
            },
        };
    }

    private buildTargetingContext(): ZCTargetingContext {
        const model = this;
        return {
            get now() { return model.state.elapsedSeconds; },
            get units() { return model.state.units; },
            get hexes() { model.refreshTargetHexes(); return model.targetHexes; },
            unitsOf: (owner) => this.units.unitsOf(owner),
            candidateHexes: (owner) => {
                model.refreshTargetHexes();
                return model.candidateHexesByOwner.get(owner) ?? [];
            },
            unitById: (id) => this.units.byId.get(id) ?? null,
            unitPosition: this.services.unitPosition,
            hexPosition: (id) => this.hexCenter(id),
            preferUnitTargets: (unit) => !!this.pveDefence && unit.owner === ZCOwner.Player,
            baseDefinition: (id) => this.unitDefinition(id),
            effectiveDefinition: this.services.effectiveDefinition,
            hasExposedWall: this.services.hasExposedWall,
        };
    }

    private buildProjectileContext(): ZCProjectileContext {
        const model = this;
        return {
            get now() { return model.state.elapsedSeconds; },
            get units() { return model.state.units; },
            distanceScale: this.rules.combatDistanceScale,
            effectiveDefinition: this.services.effectiveDefinition,
            structureTargets: (projectile, fromX, fromY, toX, toY, out) =>
                this.projectileStructureTargets(projectile, fromX, fromY, toX, toY, out),
            hit: (projectile, target) => this.resolveProjectileHit(projectile, target),
            allyPass: (projectile, unit) => this.healAllyOnProjectilePass(projectile, unit),
            linger: (projectile) => this.lingerBeam(projectile),
            // 仅在落点引爆的弹体抵达终点后在此触发范围结算，与途中碰撞的 hit 通道互斥。
            arrive: (projectile) => this.resolveProjectileArrival(projectile),
        };
    }

    /**
     * 弹道穿过己方单位时按被治疗单位最大生命的比例回血。
     *
     * 额度与去重已由弹道系统处理，此处复用 healUnit 保证封顶、死亡拦截及飘字口径一致。
     */
    private healAllyOnProjectilePass(projectile: Readonly<ZCProjectileState>, unit: ZCUnitState): void {
        const pct = Math.max(0, Math.min(1, projectile.allyHealPct ?? 0));
        if (!(pct > 0)) return;
        const amount = unit.maxHp * pct;
        if (amount > 0) ZCStatusResolutionSystem.healUnit(unit, amount, this.statusResolutionContext);
    }

    /**
     * 弹道消失同一拍补一条定格光束事件（镭射飞龙）。`from`/`to` 取出手点与命中点，
     * 寿命取配表淡出秒数；不结算伤害、不参与碰撞，只在 `combatEvents` 里做表演。
    */
    private lingerBeam(projectile: Readonly<ZCProjectileState>): void {
        //  追踪导弹到点（没撞到人、飞到头）：在末端播爆炸，而不是光束淡出。
        if (projectile.impactEffectPrefabPath) {
            this.state.combatEvents.push({
                id: this.state.nextCombatEventId++,
                type: ZCCombatEventType.Area,
                owner: projectile.owner,
                sourceUnitId: projectile.sourceUnitId,
                targetUnitId: null,
                skillId: projectile.skillId,
                skillName: projectile.skillName,
                effectKey: null,
                projectileKey: null,
                effectPrefabPath: projectile.impactEffectPrefabPath,
                fromX: projectile.x,
                fromY: projectile.y,
                toX: projectile.x,
                toY: projectile.y,
                radius: 0,
                damage: 0,
                empowered: projectile.empowered,
                audioCue: projectile.explodeOnArrival === true && (projectile.arriveDamage ?? 0) > 0
                    ? ZCCombatAudioCue.Explosion
                    : ZCCombatAudioCue.Mute,
                startedAt: this.state.elapsedSeconds,
                // 配置了 burstEffectSeconds 时按动画整段时长保留表现，否则使用默认 0.5 秒。
                durationSeconds: projectile.burstEffectSeconds ?? 0.5,
                // 落点爆炸倍率默认按 1 处理；强化攻击若未单独配置 impactEffectScale，则继承弹体自身的 effectScale。
                effectScale: projectile.impactEffectScale ?? projectile.effectScale,
            });
            return;
        }
        const fadeSeconds = zcCombatEffectFadeSecondsOf(projectile.effectPrefabPath);
        if (!(fadeSeconds > 0)) return;
        this.state.combatEvents.push({
            id: this.state.nextCombatEventId++,
            type: ZCCombatEventType.Projectile,
            owner: projectile.owner,
            sourceUnitId: projectile.sourceUnitId,
            targetUnitId: null,
            skillId: projectile.skillId,
            skillName: projectile.skillName,
            effectKey: projectile.effectKey,
            projectileKey: projectile.projectileKey,
            effectPrefabPath: projectile.effectPrefabPath ?? null,
            fromX: projectile.fromX,
            fromY: projectile.fromY,
            //  命中点（弹道已定格在接触点）；没打中就是射程末端。
            toX: projectile.x,
            toY: projectile.y,
            radius: 0,
            damage: 0,
            empowered: projectile.empowered,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: this.state.elapsedSeconds,
            durationSeconds: fadeSeconds,
            beamHold: true,
        });
    }

    private buildDamageResolutionContext(): IZCDamageResolutionContext {
        return {
            statusSystem: this.statusSystem,
            units: this.units,
            damageDealt: this.damageDealt,
            damageTaken: this.damageTaken,
            rules: this.rules,
            random: () => this.random(),
            bonuses: (owner) => this.bonusesFor(owner),
            onCaptainDeath: unit => this.captainSystem.onDeath(this.state, unit),
        };
    }

    private buildDevelopmentContext(): IZCDevelopmentContext {
        return {
            rules: this.services.rules,
            goldOf: (owner) => this.goldOf(owner),
            setGold: (owner, amount) => this.setGold(owner, amount),
            unitCount: this.services.unitCount,
            spawnUnit: this.services.spawnUnit,
            // 关卡抽卡规则仅作用于 NPC 席位：关闭金色保底使权重乘数生效，同时开启缺档逐级降档查找。
            drawRulesOf: (owner) => (owner === ZCOwner.Player
                ? null
                : { rarityModifier: this.npcRarityModifier, goldPity: false, rarityFallback: true }),
            ownerBuildingLevels: this.config.ownerBuildingLevels,
            ownerWallSkills: this.config.ownerWallSkills,
            onNeutralReward: (hexId, itemId, owner, item) => {
                const artifact = this.aiArtifactFor(owner);
                if (artifact && item.artifactCharge > 0) {
                    const state = this.aiArtifactState(owner);
                    state.artifactCharge += item.artifactCharge;
                    ZCArtifactSystem.normalizeCharge(state, artifact);
                }
                this.pushNeutralReward(hexId, itemId, owner, item);
            },
        };
    }

    private buildStatusResolutionContext(): IZCStatusResolutionContext {
        return {
            statusSystem: this.services.statusSystem,
            unitById: this.units.byId,
            owners: this.activeOwners,
            combatDistanceScale: this.rules.combatDistanceScale,
            effectiveDefinition: this.services.effectiveDefinition,
            unitPosition: this.services.unitPosition,
            displaceUnit: (unit, dx, dy) => this.displaceUnit(unit, dx, dy),
            damageUnit: this.services.damageUnit,
            presentHeal: (unit, amount) => {
                const position = this.unitPosition(unit);
                // 治疗飘字使用独立上升时长（0.2 秒上升 75 像素），与伤害飘字保持不同节奏。
                this.pushFloatText({
                    kind: ZCExtraFloatTextKind.Heal, owner: unit.owner, value: amount,
                    x: position.x, y: position.y,
                    durationSeconds: FLOAT_TEXT_HEAL_SECONDS,
                });
                this.presentHealAura(unit, position);
            },
        };
    }

    /**
     * 派发通用治疗光环表现事件。所有治疗来源经此出口，并受 HEAL_AURA_MIN_INTERVAL_SECONDS 节流，
     * 节流状态不进快照。用原地 area 事件，`visualLiftPx` 抬到单位身体中心。
    */
    private presentHealAura(unit: ZCUnitState, position: Readonly<{ x: number; y: number }>): void {
        const now = this.state.elapsedSeconds;
        const last = this.healAuraAt.get(unit.id);
        if (last !== undefined && now - last < HEAL_AURA_MIN_INTERVAL_SECONDS) return;
        this.healAuraAt.set(unit.id, now);
        const scale = healAuraScaleOf(unit);
        this.state.combatEvents.push({
            id: this.state.nextCombatEventId++,
            type: ZCCombatEventType.Area,
            owner: unit.owner,
            sourceUnitId: unit.id,
            targetUnitId: unit.id,
            skillId: 0,
            skillName: '治疗',
            effectKey: null,
            projectileKey: null,
            effectPrefabPath: ZC_EFFECT_PATHS.healAura,
            fromX: position.x,
            fromY: position.y,
            toX: position.x,
            toY: position.y,
            radius: 0,
            damage: 0,
            empowered: false,
            audioCue: ZCCombatAudioCue.Mute,
            startedAt: now,
            //  寿命 = clip 时长（目录里的 `healAuraSeconds`）。短了会「播一半没了」，
            //  长了会在末帧停住 —— 两个方向都不报错，所以只认目录那一格。
            durationSeconds: zcEffectDurationOf(ZC_EFFECT_PATHS.healAura),
            spineAnimation: HEAL_AURA_CLIP,
            spineLoop: false,
            visualLiftPx: HEAL_AURA_LIFT_PX * scale,
            // 光环尺寸按目录 nodeScale 与体型缩放系数叠加计算。
            effectScale: scale,
        });
    }

    private registerRuntimeStatuses(): void {
        // 收集所有技能行上的减速比例，注册成临时 status def（暴雪/冰环类持续区域用）。
        for (const definition of this.definitions.values()) {
            for (const p of [definition.attackProfile, definition.empoweredProfile]) {
                if (p && p.slowRatio && p.slowRatio > 0) {
                    const id = `__slow:${p.slowRatio}__`;
                    if (!this.statusSystem.hasDef(id)) {
                        this.statusSystem.register({
                            id,
                            name: `减速${Math.round(p.slowRatio * 100)}%`,
                            statMods: { moveSpeedPct: -p.slowRatio * 100 },
                            durationSeconds: 1,
                        });
                    }
                }
            }
        }
        for (const owner of ZC_OWNER_ORDER) {
            for (const runtime of this.skillRuntime[owner].values()) {
                const slowRatio = runtime.parameters.slowRatio ?? 0;
                if (slowRatio > 0) this.ensureMoveSpeedStatus(`__slow:${slowRatio}__`, -slowRatio * 100, 1);
                const haste = runtime.parameters.moveSpeedBoost ?? 0;
                if (haste > 0) this.ensureMoveSpeedStatus(`__haste:${haste.toFixed(4)}__`, haste * 100, 5);
                const bannerRate = runtime.parameters.bannerCritRate ?? 0;
                if (bannerRate > 0) this.ensureBannerStatus(bannerRate);
            }
        }
    }

    private buildEconomyContext(): ZCEconomyContext {
        return {
            rules: this.services.rules, owners: this.activeOwners,
            homeId: (owner) => this.homeId(owner),
            bonuses: this.services.bonuses,
            cardById: (owner, id) => this.cardById(owner, id),
            cycleSeconds: (hex, card) => this.buildingCycleSeconds(hex, card),
            mineIncomeAmount: (owner, card) => this.mineIncomeAmount(owner, card),
            grantGold: (owner, amount, hexId) => {
                const center = this.hexCenter(hexId);
                this.grantGold(owner, amount, center.x, center.y,
                    FLOAT_TEXT_GOLD_INCOME_SECONDS, ZCExtraFloatTextKind.GoldIncome);
                //  需求row12 / row13：「建筑生成金币的倒计时结束也播放一次
                //【建筑生成单位动画】」「基地和金矿建筑生成金币时，也播放一次建筑的抖动效果，
                // 效果和已经做好的【建筑生成单位角色】动画一致」。
                //
                // 挂在这里而不是 `grantGold` 里面：那条私有路径击杀 / 拆建筑奖励也走
                //（它们没有"建筑在产金币"这回事，没有建筑该抖）。而 `economyContext.grantGold`
                // 的调用点只有两处、正好就是需求的这两个对象：主城（`context.homeId(owner)`）
                // 与金矿（`mine.id`）—— 见 `ZCEconomySystem.tickIncome`。
                //
                // 金币没真的发出去（金额 <= 0 / 非法）就不抖：与 `grantGold` 内部那道闸同口径。
                if (Number.isFinite(amount) && amount > 0) this.presentation.pushBuildingShake(hexId);
            },
            constructionComplete: (hex) => {
                // 兵营建成出首批兵（数量 = 卡表 cycleBaseValue），产兵倒计时随后才从 0 起跑。
                //  与「开格即完工」那条路同一条推迟口径：建造期短于脉冲段的兵营，
                // 建成那一刻水波纹还没扩完 ⇒ 兵不能顶着波纹站上来。
                this.scheduleFirstBarracksUnit(hex.id);
            },
            unitCount: this.services.unitCount,
            spawnUnit: (owner, card, tier, hexId, portalHexId, barracksHexId) => {
                const unit = this.spawnUnit(owner, card, tier, hexId);
                if (unit && portalHexId !== undefined) {
                    unit.portalFlight = { fromHexId: portalHexId, barracksHexId, startedAt: this.state.elapsedSeconds };
                }
            },
            spawnHex: hex => this.neutralFeatures.spawnHex(this.state, hex),
            //  产兵四项修正（`pvpAttrMap` 的 recruitCd/recruitMaxNum/singleRecruitNum/
            //  singleRecruitLegionCount，）。建筑按卡的 `unitId` 找所属单位。
            recruitPatch: (owner, card) => (card.unitId
                ? this.unitStatPatches[owner]?.get(card.unitId) ?? {}
                : {}),
        };
    }

    private buildMovement(): ZCMovementSystem {
        return new ZCMovementSystem({
            map: this.config.map, rules: this.rules, geometry: this.geometry,
            effectiveDefinition: this.services.effectiveDefinition,
            bonuses: this.services.bonuses,
            goalHomeId: (owner, fromHexId) => this.goalHomeId(owner, fromHexId),
            frozenSeconds: () => this.state.enemyFrozenSeconds,
            frozenByAiArtifact: owner => this.isFrozenByAiArtifact(owner),
            hex: this.services.hex, hasExposedWall: this.services.hasExposedWall,
            moveUnitToHex: (unit, id) => this.moveUnitToHex(unit, id),
        });
    }

    private buildUnitTargeting(): ZCUnitTargeting {
        return new ZCUnitTargeting({
            map: this.config.map,
            geometry: this.geometry,
            units: this.units.byId,
            targeting: this.targetingContext,
            priorityMonster: unit => this.neutralFeatures.priorityTarget(this.state, unit),
            hasFocusableMonster: () => this.neutralFeatures.hasFocusableMonster(),
            combatDistanceScale: this.rules.combatDistanceScale,
            baseDefinition: (id) => this.unitDefinition(id),
            effectiveDefinition: this.services.effectiveDefinition,
            unitPosition: this.services.unitPosition,
            hex: this.services.hex,
            hasExposedWall: this.services.hasExposedWall,
        });
    }

    private buildUnitContext(): IZCUnitContext {
        return {
            now: () => this.state.elapsedSeconds,
            rules: this.rules,
            effectiveDefinition: this.services.effectiveDefinition,
            controlOf: (unit) => this.statusSystem.controlOf(String(unit.id)),
            //  软控（磁电菇「麻痹」`numb`）：只挡普攻 / 起冲，不冻移动 —— 与上面那行硬控分开。
            attackBlockedOf: (unit) => this.statusSystem.attackBlockedOf(String(unit.id)),
            random: this.services.random,
            unitById: this.units.byId,
            targeting: this.unitTargeting,
            movement: this.movement,
            refreshCaptainAnchor: unit => this.captainSystem.refreshAnchor(this.state, unit),
            patrolCaptain: (unit, dt) => this.captainSystem.patrol(unit, this.state.elapsedSeconds, dt),
            sendAttack: (unit) => ZCAttackResolutionSystem.sendAttack(this.state, unit, this.attackResolutionContext),
        };
    }

    private buildSkillTriggerContext(): IZCSkillTriggerContext {
        return {
            statusSystem: this.statusSystem,
            // key 与攻击系统一致（${unitId}:${attackSkillId}）
            runtimeOf: (unit) => (unit.neutralReinforcement ? this.neutralSkillRuntime : this.skillRuntime[unit.owner])
                .get(`${unit.unitId}:${this.effectiveUnitDefinition(unit).attackProfile.skillId}`),
            fireBurst: (unit) => ZCAttackResolutionSystem.sendBurstShot(this.state, unit, this.attackResolutionContext),
            cast: (key, unit, runtime, args) => this.castSkill(key, unit, runtime, args),
            // 冲锋定长位移边界校验，防止冲出可玩区域
            hexIdAt: (x, y) => this.geometry.hexIdAt(x, y),
            currentTarget: (unit) => this.unitTargeting.current(unit),
            distanceScale: this.rules.combatDistanceScale,
            healUnit: (unit, amount) => ZCStatusResolutionSystem.healUnit(unit, amount, this.statusResolutionContext),
            strike: (unit, options) => ZCSkillResolutionSystem.strikeTargets(
                this.state, unit, options, this.attackResolutionContext),
            // 经 placeAt 更新坐标与地块索引
            //  「移形换影」这类闪现车道是内联在触发系统里的（不用 castXxx 回调），
            //  唯一的外呼就是这个 `blinkTo` ⇒ 通报只能挂在这里。
            //  往返闪现会调第二次，被 `announcedActiveSkills`（每卡每车道一次）挡掉。
 //   行为键必须由调用方透传：这条回调同时服务 `blink_strike`（移形换影）与
            //  `dash_chain`（腾云驾雾）。写死 `blink_strike` 会让 `dash_chain` 那张橙卡
            //  「查不到名字 ⇒ 不播」，且两种表现都零报错。
            blinkTo: (unit, x, y, behaviorKey) => {
                this.announceActiveCast(unit, behaviorKey ?? ZC_EFFECT_BEHAVIOR_KEYS.blinkStrike);
                this.movement.placeAt(unit, x, y);
            },
            //  self_cast / random_strike 没有 castXxx 回调（一个自己挂增益、一个走 strike），
            //  由触发系统在「CD 已消费 / 开火命中」那一拍回调过来，口径与其它车道一致。
            announceCast: (unit, behaviorKey) => this.announceActiveCast(unit, behaviorKey),
            emitSkillAudio: (unit) => this.emitUnitAudioCue(unit, ZCCombatAudioCue.Skill),
            unitPosition: (unit) => this.services.unitPosition(unit),
            selectSkillTarget: (unit, radius, mode, canHit) => ZCTargetingSystem.acquireSkillUnit(
                unit, this.state.units, radius, this.targetingContext, mode, canHit),
            inAttackRange: (unit) => this.unitTargeting.hasTargetInAttackRange(unit),
            attackReachOf: (unit) => this.unitTargeting.attackReachOf(unit),
            nearestEnemyDistance: (unit) => this.unitTargeting.nearestEnemyDistance(unit),
            // 与攻击系统共用同一份 unitStatPatches
            statPatchOf: (unit) => this.unitStatPatches[unit.owner]?.get(unit.unitId),
        };
    }

    private buildSummonContext(): IZCSummonContext {
        const model = this;
        return {
            get state() {
                return model.state;
            },
            rules: this.rules,
            cards: this.cards,
            unitsById: this.units.byId,
            random: () => this.random(),
            unitPosition: (unit) => this.services.unitPosition(unit),
            effectiveDefinition: (unit) => this.effectiveUnitDefinition(unit),
            effectiveDefinitionFor: (owner, unitId) => this.effectiveUnitDefinitionFor(owner, unitId),
            spawnUnit: (owner, card, tier, hexId, ignoreUnitCap) => this.spawnUnit(
                owner, card, tier, hexId, ignoreUnitCap),
            markSummon: (unit) => this.units.markSummon(unit),
            placeAt: (unit, x, y, keepFacing) => this.movement.placeAt(unit, x, y, keepFacing),
            cloneUnitStatuses: (sourceKey, targetKey) => this.statusSystem.cloneUnitStatuses(sourceKey, targetKey),
        };
    }

    private buildDefenceContext(): IZCTowerDefenceContext {
        const model = this;
        return {
            get state() {
                return model.state;
            },
            enemyUnitRates: this.config.unitRates?.enemy,
            enemyOwnerHpRate: this.config.ownerRates?.enemy?.hpRate,
            unitsById: this.units.byId,
            enemyCardById: (cardId) => this.cardById(ZCOwner.Enemy, cardId),
            enemyHomeId: () => this.homeId(ZCOwner.Enemy),
            spawnEnemyWaveUnit: (card, tier, hexId, ignoreUnitCap, lineUpIndex, lineUpCount) => this.spawnUnit(
                ZCOwner.Enemy, card, tier, hexId, ignoreUnitCap, true, lineUpIndex, lineUpCount),
        };
    }

    private restoreOrCreateState(snapshot?: ZCSnapshot | null): void {
        this.territoryCountsReady = false;
        this.territoryCounts.clear();
        if (snapshot != null) {
            const restored = ZCSnapshotCodec.decode(snapshot, this.config);
            if (restored.ok === false) throw new Error(`无效对局快照：${restored.errors.join(', ')}`);
            this.state = restored.snapshot;
            // 上一版领完的一次性资源保留可开发状态。只修正能从地图确认的已消费空格。
            for (const point of this.config.map.resolvedResources ?? []) {
                const hex = this.state.hexes[point.hexId];
                const item = neutralResourceItemOf(point.itemId);
                if (item && !item.feature && !isZCNeutralResourceBuilding(item)
                    && hex && hex.owner !== 'neutral' && !hex.neutralResourceId && !hex.developmentResolved
                    && hex.building === ZCBuildingType.None && hex.state !== ZCTileState.Ruins) {
                    ZCTileSystem.finishDevelopment(hex, this.config);
                }
            }
        } else {
            this.state = ZCSnapshotCodec.createInitialState(this.config, this.random);
            //  `openGrideTime` 约束的是「两次点击之间的最小间隔」，计时从第一次翻格之后开始：
            //  新建快照时把 AI 时钟预置成一个完整间隔，第一次 `advance` 立刻给一拍（NPC 有钱且
            //  有相邻可翻格就当场动第一格），之后每 `aiDevelopIntervalSeconds` 秒一拍。
            //  若从 0 起算，这一列就变成了「开局干等 N 秒」的首刀延迟 —— 配 18 秒要等 18 秒才动，语义不符。
            //  从存档恢复时不清零：沿用快照里的 `aiClock`，否则读档会让 NPC 白得一次翻格机会。
            this.state.aiClock = this.aiDevelopIntervalSeconds;
        }
        this.defenceWaveSystem.restore(this.pveDefence, this.state);
        this.registerDynamicSnapshotStatuses();
        this.statusSystem.restore(this.state.statusEffects);
        this.effectiveCache.clear();
        this.state.statusEffects = this.statusSystem.exportSnapshot();
        for (const unit of this.state.units) {
            this.units.register(unit);
            this.rememberUnitCard(unit);
        }
        this.neutralFeatures.initialize(this.state);
        this.refreshTileStates();
        this.checkOutcome();
    }

    // 快照创建、校验与对外查询。
    static createInitialState(random: () => number = Math.random, config?: ZCMatchConfig): ZCSnapshot {
        return ZCSnapshotCodec.createInitialState(captureZCMatchConfig(config), random);
    }

    static isValidSnapshot(value: unknown, config?: ZCMatchConfig): value is ZCSnapshot {
        if (!value || typeof value !== 'object') return false;
        try {
            return ZCSnapshotCodec.errors(value, captureZCMatchConfig(config)).length === 0;
        } catch {
            return false;
        }
    }

    exportSnapshot(): ZCSnapshot {
        this.state.statusEffects = this.statusSystem.exportSnapshot();
        const snapshot = ZCSnapshotCodec.clone(this.state);
        snapshot.combatEvents = [];
        return snapshot;
    }

    get snapshot(): DeepReadonly<ZCSnapshot> {
        return this.state;
    }

    /** 生成本帧供表现层读取的投影；规则派生值在模型边界一次性计算。*/
    createRenderFrame(): ZCGameRenderFrame {
        return {
            snapshot: this.state,
            mapConfig: this.config.map,
            terrainRevision: this.topologyRevision,
            simulationStepSeconds: ZC_SIMULATION_STEP_SECONDS,
            interpolationAlpha: this.state.status === ZCGameStatus.Playing
                ? Math.max(0, Math.min(1, (this.state.pendingSeconds ?? 0) / ZC_SIMULATION_STEP_SECONDS))
                : 1,
            owners: this.activeOwners,
            // 胜方身份随帧下发：结算扫场要按胜方本色铺地。为 null（未定 / 平局）时
            // 视图按 status 兜底，见 `ZCGame.beginVictorySweep`。
            winner: this.matchWinner,
            hexesById: this.refreshHexRenderMap(),
            unitDefinitionsById: this.definitions,
            floatTexts: this.presentation.floatTexts,
            hitFxs: this.presentation.hitFxs,
            cardReveals: this.presentation.cardReveals,
            hexActivations: this.presentation.hexActivations,
            neutralRewards: this.presentation.neutralRewards,
            skillAnnounces: this.presentation.skillAnnounces,
            artifactCasts: this.presentation.artifactCasts,
            captainRespawns: this.captainRespawnMap(),
            slowedUnitIds: this.refreshSlowedUnits(),
        };
    }

    /**
     * 本帧被减速的单位 id 集合（复用同一个 Set，视图只在当帧读）。
     * 判据只有一条：状态系统聚合的 `moveSpeedPct < 0`（见 `ZCStatusSystem.isMoveSlowed`）。
     * 不做「速度变慢」反推 —— 门缩放、兵营增益等也会改移速，那些不是「减速状态」。
     */
    private refreshSlowedUnits(): ReadonlySet<number> {
        const elapsed = this.state.elapsedSeconds;
        if (this.slowedUnitsElapsed === elapsed) return this.slowedUnits;
        this.slowedUnitsElapsed = elapsed;
        this.slowedUnits.clear();
        for (const unit of this.state.units) {
            if (unit.battleState === ZCUnitBattleState.Dead) continue;
            if (this.statusSystem.isMoveSlowed(String(unit.id))) this.slowedUnits.add(unit.id);
        }
        return this.slowedUnits;
    }

    private canSpawnCaptain(owner: ZCOwner): boolean {
        if (!(this.captainSpawnSeconds > 0) || !this.captainUnitId) return false;
        const ownerCaptains = this.config.ownerCaptains;
        if (!ownerCaptains) return true;
        return ownerCaptains[owner]?.enabled === true;
    }

    /**
     * 本帧正在重新生产主角的基地。每帧都调：`captainSpawnSeconds <= 0` 直接返回空表，
     * 否则按 owner 问系统。空表也是新建的，视图只读，不缓存引用。
    */
    private captainRespawnMap(): ReadonlyMap<number, ZCCaptainRespawn> {
        const out = new Map<number, ZCCaptainRespawn>();
        if (!(this.captainSpawnSeconds > 0)) return out;
        for (const owner of this.activeOwners) {
            if (!this.canSpawnCaptain(owner)) continue;
            const info = this.captainSystem.respawnOf(this.state, owner, this.captainSpawnSeconds);
            if (!info) continue;
            out.set(info.hexId, {
                owner,
                hexId: info.hexId,
                progress: info.progress,
                secondsLeft: info.secondsLeft,
            });
        }
        return out;
    }

    // 逻辑步和同步业务操作才改变这些派生值；不足一步的显示帧只更新插值余量。
    /**
     * 原地刷新地块投影。规则派生值仍按每帧状态算，但 Map 与每格对象只建一次，
     * 避免 20 Hz 逻辑步反复分配 200 个对象。投影是只读输出，调用方不持有可变引用。
    */
    private refreshHexRenderMap(): ReadonlyMap<number, ZCGameRenderHex> {
        const hexesById = this.hexRenderMap ??= new Map<number, ZCMutableRenderHex>();
        const elapsed = this.state.elapsedSeconds;
        // 一个逻辑步（20 Hz）只算一次；60 Hz 显示帧里没有推进逻辑时直接复用上一拍。
        if (this.hexRenderElapsed === elapsed && this.topologyRevision === this.hexRenderTopologyRevision) {
            return hexesById;
        }
        this.hexRenderElapsed = elapsed;
        this.hexRenderTopologyRevision = this.topologyRevision;
        for (const state of this.state.hexes) {
            let entry = hexesById.get(state.id);
            if (!entry) {
                entry = {
                    state,
                    canDevelop: false,
                    canBuildTower: false,
                    towerUnlockOwner: null,
                    cooldown: null,
                    activation: null,
                    connectedDevelopedHexIds: [],
                };
                hexesById.set(state.id, entry);
            }
            entry.state = state;
            entry.canDevelop = this.canPlayerDevelop(state.id);
            entry.canBuildTower = this.canPlayerBuildTower(state.id);
            entry.towerUnlockOwner = state.neutralResourceId ? this.towerUnlockOwnerOf(state.id) : null;
            entry.cooldown = this.buildingCooldown(state.id);
            entry.activation = this.activationOf(state.id);
            entry.connectedDevelopedHexIds = this.connectedDevelopedHexIds(state.id);
        }
        return hexesById;
    }

    /** 一次性表现通知的唯一消费入口；由对局编排层取走后交给动态渲染。*/
    drainPresentationEvents(): ZCBattlePresentationEvents {
        return {
            buildingShakes: this.presentation.drainBuildingShakes(),
            buildingDestructions: this.presentation.drainBuildingDestructions(),
            monsterDeaths: this.presentation.drainMonsterDeaths(),
            audioCues: this.presentation.drainAudioCues(),
        };
    }

    get terrainRevision(): number { return this.topologyRevision; }
    get mapConfig(): ZCMatchMap { return this.config.map; }
    definitionForUnit(id: string): ZCUnitDefinition { return this.unitDefinition(id); }
    /**
     * 战斗音效取「攻击方职业 + 普攻/主动技能行」，是 `ZCBattleAudio` 的唯一数据源。
     * 支持存活单位、已退场单位滞留事件（经 `unitCards` 兜底）、收服野怪及主角（1001）。
    */
    attackInfoForUnit(id: number): {
        readonly trait: ZCAttackTrait;
        readonly attackSkillId: number;
        readonly activeSkillIds: readonly number[];
    } | undefined {
        const identity = this.units.byId.get(id) ?? this.unitCards.get(id);
        if (!identity) return undefined;
        const definition = this.effectiveDefinitions[identity.owner]?.get(identity.unitId)
            ?? this.definitions.get(identity.unitId);
        if (!definition) return undefined;
        const trait = this.traitForUnitIdentity(identity.owner, identity.cardId, definition);
        if (!trait) return undefined;
        const profile = definition.attackProfile;
        const activeSkillIds: number[] = [];
        if (Number.isFinite(profile.empoweredSkillId) && (profile.empoweredSkillId as number) > 0) {
            activeSkillIds.push(profile.empoweredSkillId as number);
        }
        if (Number.isFinite(profile.secondarySkillId) && (profile.secondarySkillId as number) > 0) {
            activeSkillIds.push(profile.secondarySkillId as number);
        }
        return { trait, attackSkillId: profile.skillId, activeSkillIds };
    }

    private traitForUnitIdentity(
        owner: ZCOwner,
        cardId: string,
        definition: ZCUnitDefinition,
    ): ZCAttackTrait | undefined {
        if (definition.captain) {
            return definition.attackProfile.mode === ZCCombatEventType.Projectile
                ? ZCAttackTrait.Archer : ZCAttackTrait.Warrior;
        }
        const card = this.cardById(owner, cardId) ?? findCatalogCard(cardId);
        if (card?.traits?.attack) return card.traits.attack;
        for (const candidateOwner of this.activeOwners) {
            const candidate = this.cards[candidateOwner].get(cardId);
            if (candidate?.traits?.attack) return candidate.traits.attack;
        }
        return undefined;
    }

    private towerAudioTrait(skillId: number, mode: ZCCombatEventType): ZCAttackTrait {
        const explicit = ZC_TOWER_AUDIO_TRAITS[skillId];
        if (explicit) return explicit;
        return mode === ZCCombatEventType.Melee ? ZCAttackTrait.Warrior : ZCAttackTrait.Archer;
    }

    private emitUnitAudioCue(unit: ZCUnitState, kind: Exclude<ZCCombatAudioCue, ZCCombatAudioCue.Mute>): void {
        if (unit.owner !== ZCOwner.Player) return;
        const info = this.attackInfoForUnit(unit.id);
        if (!info) return;
        this.presentation.pushAudioCue({
            owner: unit.owner,
            trait: info.trait,
            kind,
            startedAt: this.state.elapsedSeconds,
        });
    }
    /**
     * 玩家方传说卡放主动技能时，推一条「卡面形象 + 技能名」通报（事件路径）。
     * 判据与 `ZCBattleAudio` 同源（empowered / activeSkillIds / 0 伤害表现不算），不另立第二份。
     * 三道门：本机玩家席位 → 卡品级 gold → 该技能未通报过。行为车道走 announceActiveCast。
    */
    private announceLegendSkillCasts(scanFromEventId: number): void {
        const playerCards = this.cards[ZCOwner.Player];
        for (const event of this.state.combatEvents) {
            if (event.id < scanFromEventId) continue;
            if (event.owner !== ZCOwner.Player) continue;
            const unit = this.units.byId.get(event.sourceUnitId);
            if (!unit) continue;
            const card = playerCards.get(unit.cardId);
            if (!card || card.rarity !== ZCCardRarity.Gold) continue;
            if (!this.isActiveSkillCast(event)) continue;
            if (this.announcedActiveSkills.has(unit.cardId)) continue;
            const skillKey = `skill:${event.skillId}`;
            const skillName = this.announceSkillNameOf(unit, event);
            if (!skillName) {
                announceLogOnce(`${unit.cardId}:${skillKey}:noname`, `事件路径取不到技能名：${unit.cardId} skillId=${event.skillId}`);
                continue;
            }
 //   只认「主动技能名字」：事件上写的可能是「豌豆普攻」/「·强化」变体 / `behaviorKey`
            //  原文。名单来自同一次技能计划扫描（`active_cd` / `active_attack` 才有），
            //  不在名单里就不播 —— 这是口径「普通攻击和特效名字不需要」的唯一实现处。
            if (!this.announceNameAllowed(skillName)) {
                announceLogOnce(`${unit.cardId}:${skillKey}:passive`,
                    `事件路径不通报（不是主动技名字）：${unit.cardId}「${skillName}」skillId=${event.skillId}`);
                continue;
            }
            const announced = this.presentation.pushSkillAnnounce({
                now: this.state.elapsedSeconds,
                cardId: unit.cardId,
                skillId: event.skillId,
                skillName,
                x: event.fromX,
                y: event.fromY,
            });
            if (!announced) {
                announceLogOnce(`${unit.cardId}:${skillKey}:rejected`,
                    `事件路径通报被队列拒收（坐标/名字非法，或队列已满）：${unit.cardId} ${skillName}`);
                continue;
            }
            announceLog(`事件路径通报入队：${unit.cardId} ${skillName}（skillId=${event.skillId}）`);
            // 只有真正入队才算「播过」：坐标非有限 / 队列满被拒时，这条技能还要留着下次机会。
            this.announcedActiveSkills.add(unit.cardId);
        }
    }

    /**
     * 这条战斗事件是不是「主动技能真正施法那一拍」，判据与 `ZCBattleAudio.clipOf` 对齐：
     * empowered 算；普攻行不算；其余只认 `activeSkillIds` 且必须真的结算了伤害。
    */
    private isActiveSkillCast(event: Readonly<ZCCombatEvent>): boolean {
        return isZCActiveSkillCast(event, this.attackInfoForUnit(event.sourceUnitId));
    }

    /**
     * 通报要写的技能名。武将技事件名是「<普攻名>·强化」，不是技能真名；
     * 真名从 `empoweredProfile.name` 取，取不到才退回事件名并剥变体后缀。
    */
    private announceSkillNameOf(unit: ZCUnitState, event: Readonly<ZCCombatEvent>): string {
        if (event.empowered) {
            const name = this.unitDefinition(unit.unitId).empoweredProfile?.name;
            if (name) return name;
        }
        return stripSkillVariantSuffix(event.skillName);
    }

    /**
     * 行为车道施法成功那一拍：给玩家方橙卡补一条通报。
     * 事件路径要求技能身份写在 `pvpSkill` 行上，而 `fire_zone` / `trap_place` / `blink_strike`
     * 这类车道基表没有行：事件 skillId 是本卡普攻行，直接被当成普攻丢掉，empoweredEvery 又是 0，
     * 结果一次都不播、零报错。改在「施法真的放出去」时发起，判据与 `markCastAction` 同源。
     * 名字从构筑期冻结的技能计划取；三道门同上，取不到名字不播。
     * 每一道门挡住都打一行 `[大招通报]`，否则不播时无法定位。
    */
    private announceActiveCast(unit: ZCUnitState, behaviorKey: string): void {
        if (unit.owner !== ZCOwner.Player) return;
        const cardId = unit.cardId;
        if (!cardId) return;
        const skillKey = `behavior:${behaviorKey}`;
        //  口径「同卡只放 1 次」⇒ 记账键只有 cardId（这张卡第一条主动技播完就静音）。
        if (this.announcedActiveSkills.has(cardId)) {
            announceLogOnce(`${cardId}:announced`, `本卡已通报过：${cardId}（${behaviorKey} 不再弹）`);
            return;
        }
        const card = this.cards[ZCOwner.Player].get(cardId);
        if (!card || card.rarity !== ZCCardRarity.Gold) {
            announceLogOnce(`${cardId}:notgold`, `车道技不通报：${cardId} 卡面品级 ${card?.rarity ?? '（本局卡池里没有这张卡）'}，只认 gold`);
            return;
        }
 //   必须走 `.get()`：`announceSkillNamesOf()` 是 `ReadonlyMap`，写成 `map[key]`
        //  编译器不报、运行期恒 `undefined` ⇒ 三道门全过、一条都不播（实测踩到）。
        const nameKey = `${unit.unitId}:${behaviorKey}`;
        const skillName = this.announceSkillNamesOf().get(nameKey);
        if (!skillName) {
            announceLogOnce(`${cardId}:${skillKey}:noname`,
                `车道技不通报：名字索引里没有 ${nameKey}（本局技能计划里没有这条车道 / 还没解锁）`);
            return;
        }
        const position = this.services.unitPosition(unit);
        const announced = this.presentation.pushSkillAnnounce({
            now: this.state.elapsedSeconds,
            cardId,
            // 车道级技能在基表里没有独立行，没有可记的 skillId；视图也不用它。
            skillId: 0,
            skillName,
            x: position.x,
            y: position.y,
        });
        if (!announced) {
            announceLogOnce(`${cardId}:${skillKey}:rejected`,
                `车道技通报被队列拒收（坐标非法或队列已满）：${cardId} ${skillName}`);
            return;
        }
        announceLog(`车道路径通报入队：${cardId} ${skillName}（${behaviorKey}）`);
        //  只有真正入队才算「播过」：坐标非有限被队列拒收时留着下次机会（与事件路径同口径）。
        this.announcedActiveSkills.add(cardId);
    }

    /** 车道技能名索引（懒建；整局只扫一次技能计划）。*/
    private announceSkillNamesOf(): ReadonlyMap<string, string> {
        if (this.announceSkillNames) return this.announceSkillNames;
        const plans: IZCAnnounceSkillPlanLike[] = [];
        for (const loadouts of Object.values(this.config.modifiers ?? {})) {
            for (const loadout of loadouts ?? []) plans.push(...(loadout.skillPlans ?? []));
        }
        this.announceSkillNames = zcAnnounceSkillNameIndex(plans);
        this.announceActiveNames = zcAnnounceActiveNames(plans);
        this.logAnnounceCatalog(this.announceSkillNames);
        return this.announceSkillNames;
    }

    /**
     * 事件路径的名字放行判断：这个名字是否属于本卡的某个主动技能。
     * 名单为空一律不放行，不能反过来「空就放行」——那等于回到「有 skillId 就播」。
    */
    private announceNameAllowed(skillName: string): boolean {
        this.announceSkillNamesOf();  // 触发一次懒建（两张索引同一次扫描产出）
        return this.announceActiveNames?.has(skillName) === true;
    }

    /**
     * 打印本局橙卡可通报的技能名索引，只在懒建时打一次。
     * 用于区分「索引里没有这个名字」和「名字在、但触发没走到」。
    */
    private logAnnounceCatalog(index: ReadonlyMap<string, string>): void {
        if (!ZCDC_LOG_SKILL_ANNOUNCE) return;
        const lines: string[] = [];
        for (const card of this.cards[ZCOwner.Player].values()) {
            if (card.rarity !== ZCCardRarity.Gold || !card.unitId) continue;
            const names: string[] = [];
            for (const [key, name] of index) {
                if (key.startsWith(`${card.unitId}:`)) names.push(`${key.slice(card.unitId.length + 1)}=${name}`);
            }
            lines.push(`${card.id}${card.name ? `(${card.name})` : ''} → ${names.join(' / ') || '（无）'}`);
        }
        announceLog(`技能名索引就绪（${index.size} 条）| 本局橙卡：${lines.join('；') || '（无）'}`);
    }

    /** 仅在结算成功后通报主动技能。 */
    private castSkill(key: ZCSkillCastKey, unit: ZCUnitState,
        runtime: ZCSkillRuntimeDefinition | undefined, args?: IZCSkillCastArgs): boolean {
        const state = this.state;
        const context = this.attackResolutionContext;
        let casted: boolean;
        switch (key) {
        case ZCSkillCastKey.SecondaryFan:
            return ZCSkillResolutionSystem.castFanSkill(state, unit, context, runtime, args?.target);
        case ZCSkillCastKey.SelfAura:
            casted = ZCSkillResolutionSystem.castSelfAura(state, unit, context, runtime, args?.target);
            break;
        case ZCSkillTriggerSystem.BOLT_STRIKE.key:
            return ZCSkillTriggerSystem.BOLT_STRIKE.resolve(state, unit, context, runtime, args?.target);
        case ZCSkillCastKey.ChainDamage:
            casted = ZCSkillResolutionSystem.castChainLightning(state, unit, context, runtime);
            break;
        case ZCSkillCastKey.SummonUnit:
            casted = ZCSummonSystem.summonUnits(unit, this.summonContext, runtime);
            break;
        case ZCSkillCastKey.Roar:
            return ZCSkillResolutionSystem.castRoar(state, unit, context, runtime);
        case ZCSkillCastKey.StormZone:
            casted = ZCSkillResolutionSystem.castStorm(state, unit, context, runtime);
            break;
        case ZCSkillCastKey.RayBeam:
            casted = ZCSkillResolutionSystem.castRayBeam(state, unit, context, runtime, args?.statusId);
            break;
        case ZCSkillCastKey.FireZone:
            casted = ZCSkillResolutionSystem.castFireZone(state, unit, context, runtime);
            break;
        case ZCSkillCastKey.TrapPlace:
            casted = ZCSkillResolutionSystem.castTrap(state, unit, context, runtime);
            break;
        case ZCSkillCastKey.SplashShot:
            casted = ZCSkillResolutionSystem.castSplashShot(state, unit, context, runtime, args?.statusId, args?.target);
            break;
        case ZCSkillCastKey.WindBolt:
            casted = ZCSkillResolutionSystem.castWindBolt(state, unit, context, runtime);
            break;
        case ZCSkillCastKey.MissileBarrage:
            casted = ZCSkillResolutionSystem.castBarrageShot(state, unit, context, runtime);
            break;
        case ZCSkillCastKey.BurstAura:
        case ZCSkillCastKey.SporeBurst:
            casted = ZCSkillResolutionSystem.castBurstSkill(
                state, unit, context, runtime, args?.statusId, key === ZCSkillCastKey.BurstAura ? 'venom' : 'burst');
            break;
        case ZCSkillCastKey.FanSlow:
            casted = ZCSkillResolutionSystem.castFanSweep(state, unit, context, runtime, args?.statusId);
            break;
        case ZCSkillCastKey.ChargeShield:
            casted = !!args?.dash && ZCSkillResolutionSystem.castChargeDash(state, unit, context, args.dash) > 0;
            break;
        }
        if (casted) this.announceActiveCast(unit, key);
        if (casted && key !== ZCSkillCastKey.BurstAura && key !== ZCSkillCastKey.SporeBurst && key !== ZCSkillCastKey.ChargeShield) {
            this.emitUnitAudioCue(unit, ZCCombatAudioCue.Skill);
        }
        return casted;
    }

    /** UI/调试读取本局最终属性；基础目录仍可用 definitionForUnit 查询。*/
    effectiveDefinitionForUnit(owner: ZCOwner, id: string): ZCUnitDefinition {
        return this.effectiveUnitDefinitionFor(owner, id);
    }

    private invalidateTerrain(): void {
        this.neutralFeatures.invalidateTerrain();
        this.clearHexRenderMap();
        this.topologyRevision++;
        this.connectedDevelopedCache.clear();
        this.unitTargeting.invalidateTerrain();
    }

    /** 投影表失效时同时忘掉刷新戳，避免同一逻辑步内的操作误命中空表。*/
    private clearHexRenderMap(): void {
        this.hexRenderMap = null;
        this.hexRenderElapsed = -1;
        this.hexRenderTopologyRevision = -1;
    }

    get artifactChargeFull(): number { return this.rules.artifactChargeFull; }
    get artifactMaxStored(): number { return this.rules.artifactMaxStored; }
    get artifactCooldownDuration(): number { return this.rules.artifactCooldownSeconds; }

    /**
     * 逐卡伤害明细（结算 MVP 选「赢家阵营输出最高的卡」用）。
     * 顺序 = 首次产生伤害的先后；调用方按自己需要再排序。
    */
    get damageCards(): readonly Readonly<IZCCardDamage>[] {
        return Array.from(this.cardDamage.values(), card => ({ ...card }));
    }

    /**
     * 本局真正上场过的卡（按首次落地顺序去重，`unitCards` 天然保序）。
     *
     * 与 `damageCards` 的差别：账本只在**出伤 / 承伤**时才建桶，一张牌翻出来但全场 0 伤害
     * 就不在账本里。结算 MVP 的「0 伤害 0 承伤也要用翻出的牌站台」需要这份更宽的名单；
     * 单位退场不从 `unitCards` 摘除，所以打完再死也仍在名单内。
     */
    get playedCards(): readonly Readonly<Omit<IZCCardDamage, 'damage' | 'damageTaken'>>[] {
        const seen = new Set<string>();
        const cards: Omit<IZCCardDamage, 'damage' | 'damageTaken'>[] = [];
        for (const card of this.unitCards.values()) {
            const key = `${card.owner}:${card.cardId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            cards.push({ ...card });
        }
        return cards;
    }

    /**
     * 本局各席位被清空的先后（先被拆光的排前面，同一席位只出现一次）。
     * 结算统计面板排敌方玩家时用它做**并列收口**（名次相同时先死的排前面，
     * 见 `ZCDamageStats.buildEnemySeatOrder`）；重开零。
     */
    get defeatedOrder(): readonly ZCOwner[] {
        return this.defeatOrder;
    }

    /** 记一条卡身份；实例 id 与卡绑定后不再变。*/
    private rememberUnitCard(unit: ZCUnitState): void {
        if (!unit.unitId) return;
        this.unitCards.set(unit.id, { owner: unit.owner, unitId: unit.unitId, cardId: unit.cardId });
    }

    private cardDamageBucket(owner: ZCOwner, unitId: string, cardId: string): ZCCardDamageLedger {
        const key = `${owner}:${cardId}`;
        let bucket = this.cardDamage.get(key);
        if (!bucket) {
            bucket = { owner, unitId, cardId, damage: 0, damageTaken: 0 };
            this.cardDamage.set(key, bucket);
        }
        return bucket;
    }

    /** 攻击方是单位（有实例 id）时把伤害记到它所属的卡；塔 / 建筑 / 神器 / 中立怪不计。*/
    private creditCardDamage(unitId: number | undefined, amount: number): void {
        if (unitId === undefined || !(amount > 0)) return;
        const card = this.unitCards.get(unitId);
        if (!card || !this.activeOwners.includes(card.owner)) return;
        this.cardDamageBucket(card.owner, card.unitId, card.cardId).damage += amount;
    }

    /** 承受方是卡牌兵时把实际扣血记到该卡（多只兵合并）；中立怪不进 MVP 统计。*/
    private creditCardTaken(unit: ZCUnitState, amount: number): void {
        if (!unit.unitId || !(amount > 0) || !this.activeOwners.includes(unit.owner)) return;
        this.cardDamageBucket(unit.owner, unit.unitId, unit.cardId).damageTaken += amount;
    }

    /**
     * 双方累计伤害（造成 / 承受），供结算页 GameRunAway 读取。
     * 不写进 `ZCSnapshot`：只在本局有效，混进快照会牵动 `version` 与存档兼容。
    */
    get damageStats(): Readonly<Record<ZCOwner, { readonly dealt: number; readonly taken: number }>> {
        return Object.fromEntries(this.activeOwners.map((owner) => [owner, {
            dealt: this.damageDealt[owner], taken: this.damageTaken[owner],
        }])) as Record<ZCOwner, { readonly dealt: number; readonly taken: number }>;
    }

    /** 当前存活的飘字（Old Client 战斗文本 / 金币增长），视图每帧只读消费。*/
    get floatTexts(): readonly Readonly<ZCFloatText>[] { return this.presentation.floatTexts; }

    /** 当前存活的受击特效（按攻击方职业选 prefab），视图每帧只读消费。*/
    get hitFxs(): readonly Readonly<ZCHitFx>[] { return this.presentation.hitFxs; }

    private pushFloatText(input: Omit<IZCFloatTextOptions, 'now'>): ZCFloatText | null {
        return this.presentation.pushFloatText({ now: this.state.elapsedSeconds, ...input });
    }

    get cardReveals(): readonly Readonly<ZCCardReveal>[] { return this.presentation.cardReveals; }
    get hexActivations(): readonly Readonly<ZCHexActivation>[] { return this.presentation.hexActivations; }
    activationOf(hexId: number): Readonly<ZCHexActivation> | null { return this.presentation.activationOf(hexId); }

    /**
     * 本局实际参赛的席位（2~4 人）。视图按人数分格摆位（传说卡横幅见 `ZCGameLegendBannerView`）。
     * 只开只读出口，不外泄 `activeOwners` 的可写引用。
    */
    get owners(): readonly ZCOwner[] {
        return this.activeOwners;
    }

    private pushCardReveal(input: Omit<IZCCardRevealOptions, 'now' | 'x' | 'y'>): void {
        const center = this.hexCenter(input.hexId);
        this.presentation.pushCardReveal({ now: this.state.elapsedSeconds, x: center.x, y: center.y, ...input });
    }

    private pushHexActivation(hexId: number, hasCardReveal: boolean, cardRarity: number): void {
        this.presentation.pushHexActivation(this.state.elapsedSeconds, hexId, hasCardReveal, cardRarity);
    }

    /**
     * 给某一方加金币（含飘字）。`kind` 决定表现：`goldincome` 为建筑产出（升起 50px + 数字），
     * `gold` 为击杀/拆建筑掉落（原地缩小，无数字）。缺省 `gold`。
    */
    private grantGold(
        owner: ZCOwner, amount: number, x: number, y: number, floatSeconds: number,
        kind: ZCFloatTextKind = ZCExtraFloatTextKind.Gold,
    ): void {
        if (!Number.isFinite(amount) || amount <= 0) return;
        this.setGold(owner, this.goldOf(owner) + amount);
        this.pushFloatText({ kind, owner, value: amount, x, y, durationSeconds: floatSeconds });
    }

    private hexCenter(hexId: number): { x: number; y: number } {
        const config = this.config.map.hexes[hexId];
        const hex = this.state.hexes[hexId];
        return hex.neutralFeature?.patrol ? zcMonsterPosition(this.config.map, hex, this.state.elapsedSeconds) : config;
    }

    /** null 表示无时限；塔防只由清空全部波次或我方主城失守结束。*/
    get remainingSeconds(): number | null {
        if (this.pveDefence) return null;
        return Math.max(0, this.state.durationSeconds - this.state.elapsedSeconds);
    }

    /** 塔防 HUD 的当前波次、下波倒计时与剩余敌人数；普通对局返回 null。*/
    get defenceWaveProgress(): Readonly<ZCDefenceWaveProgress> | null {
        return this.defenceWaveSystem.progress(this.pveDefence, this.defenceContext);
    }

    /**
     * BOSS 波进度：`spawned` = 末波已出场，`alive` = 末波还有活着的单位。
     * 胜负只认它（只有击败 BOSS 才算赢）；单位死亡动画结束后被摘掉，查不到按已死计。
    */
    private defenceBossState(): { spawned: boolean; alive: boolean } {
        return this.defenceWaveSystem.bossState(this.pveDefence, this.defenceContext);
    }

    get playerTerritoryCount(): number {
        return this.territoryCount(ZCOwner.Player);
    }

    /**
     * 某席位当前占了几格，排行榜按席位逐个取数用；与 `enemyTerritoryCount` 不同，不合并。
    */
    territoryCountOf(owner: ZCOwner): number {
        return this.territoryCount(owner);
    }

    get enemyTerritoryCount(): number {
        return this.activeOwners.slice(1).reduce((total, owner) => total + this.territoryCount(owner), 0);
    }

    get playerDevelopedCount(): number {
        return this.developedCount(ZCOwner.Player);
    }

    get enemyDevelopedCount(): number {
        return this.activeOwners.slice(1).reduce((total, owner) => total + this.developedCount(owner), 0);
    }

    get playerIncomePerSecond(): number {
        return this.rules.hqIncomeAmount / this.rules.hqIncomeIntervalSeconds
            + this.bonusesFor(ZCOwner.Player).incomeBonus
            + this.mineIncome(ZCOwner.Player);
    }

    get playerBonds(): readonly string[] {
        return this.bonusesFor(ZCOwner.Player).activeBonds;
    }

    get unitCap(): number {
        return this.rules.unitCapPerSide;
    }

    /** 建筑建造/工作周期的圆形进度条数据。*/
    buildingCooldown(hexId: number): ZCBuildingCooldownState | null {
        const hex = this.hex(hexId);
        if (!hex || hex.building === ZCBuildingType.None) return null;
        const card = hex.building !== ZCBuildingType.Hq && hex.cardId && hex.owner !== 'neutral'
            ? this.cardById(hex.owner, hex.cardId)
            : undefined;
        const cycleSeconds = hex.building === ZCBuildingType.Hq
            ? this.rules.hqIncomeIntervalSeconds
            : hex.building === ZCBuildingType.Tower && hex.towerId !== undefined
                ? this.towerDefinition(hex.towerId).intervalSeconds
                : card ? (hex.building === ZCBuildingType.Barracks
                    ? ZCEconomySystem.recruitIntervalSeconds(hex, card, this.economyContext)
                    : this.buildingCycleSeconds(hex, card)) : 0;
        return ZCEconomySystem.buildingCooldown(this.state, hex, card, cycleSeconds);
    }

    get playerScore(): ZCScoreBreakdown {
        return ZCOutcomeSystem.scoreFor(this.state, ZCOwner.Player, this.homeId(ZCOwner.Player));
    }

    /** 从指定已开发格出发，返回同阵营六方向相邻的完整连通块；抽空格也算已开发。*/
    connectedDevelopedHexIds(hexId: number): readonly number[] {
        const cached = this.connectedDevelopedCache.get(hexId);
        if (cached) return cached;
        const start = this.hex(hexId);
        if (!start || (!start.developmentResolved && start.building === ZCBuildingType.None)) {
            this.connectedDevelopedCache.set(hexId, EMPTY_CONNECTED_DEVELOPED_HEXES);
            return EMPTY_CONNECTED_DEVELOPED_HEXES;
        }
        const connected = new Set<number>([hexId]);
        const queue = [hexId];
        for (let head = 0; head < queue.length; head += 1) {
            const currentId = queue[head];
            for (const neighborId of this.config.map.hexes[currentId].neighbors) {
                if (connected.has(neighborId)) continue;
                const neighbor = this.hex(neighborId);
                if (neighbor.owner !== start.owner
                    || (!neighbor.developmentResolved && neighbor.building === ZCBuildingType.None)) continue;
                connected.add(neighborId);
                queue.push(neighborId);
            }
        }
        // 用 `Array.from` 而非 `[...connected]`：release 构建会把展开降级成
        // `[].concat(set)`，而 concat 不展开迭代器，整套领土连通性会静默算错。
        const result = Array.from(connected);
        for (const id of result) this.connectedDevelopedCache.set(id, result);
        return result;
    }

    canPlayerDevelop(hexId: number): boolean {
        return this.canDevelopFor(ZCOwner.Player, hexId);
    }

    canPlayerBuildTower(hexId: number): boolean {
        return this.canBuildTowerFor(ZCOwner.Player, hexId);
    }

    /** 判断某格是否为尚未建造的防御塔点位（未建造且配置了合法塔 ID，不卡解锁时间与邻接）。*/
    isTowerBuildHex(hexId: number): boolean {
        return this.towerPointAt(hexId) !== null;
    }

    /** 判断 owner 现在能否在指定防御塔点位上建塔（已到解锁时间、未建、且与本方已开发领地相邻或已归属本方）。*/
    canBuildTowerFor(owner: ZCOwner, hexId: number): boolean {
        return this.checkTowerBuildSite(owner, hexId).ok;
    }

    /**
     * 防御塔点位「眼下已被哪一方点亮」；不是塔位 / 没人点亮 ⇒ `null`。
     *
     * 需求（12-07）：「守卫塔地块未解锁状态进入可激活，地块颜色要归属解锁它的玩家颜色，
     * 和解锁它的玩家代表的颜色一致」—— 塔位是中立格，灰色锁面用来看「还买不了」；
     * 一旦时间闸过了、某一方的领地也铺到了格边，它就已经是**那一方的下一步**，
     * 底色必须跟着那一方的阵营色走，否则玩家看不出这块地归谁铺、该不该抢。
     *
     * 判据直接复用 `checkTowerBuildSite`（时间闸 + 邻接 + 塔位还在），**不看金币**：
     * 买不起但建得了，仍然是「这一方的塔位」（与 `territoryHomeFocusCell` 对「已解锁待激活」
     * 的口径一致）。同一格两方都能建时按 `activeOwners` 顺序取第一个（我方优先）——
     * 底图只能画一个色，先到的那一方才是屏幕上要认的那一方。
     */
    towerUnlockOwnerOf(hexId: number): ZCOwner | null {
        if (!this.towerPointAt(hexId)) return null;
        for (const owner of this.activeOwners) {
            if (this.canBuildTowerFor(owner, hexId)) return owner;
        }
        return null;
    }

    /** 在已解锁的防御塔点位扣费并建造防御塔。*/
    buildTowerHex(hexId: number, owner: ZCOwner = ZCOwner.Player): ZCActionResult {
        const site = this.checkTowerBuildSite(owner, hexId);
        if (site.ok === false) return this.fail(site.message);
        const { hex, item } = site;
        const cost = item.towerCost ?? 0;
        if (this.goldOf(owner) < cost) {
            return this.fail(`金币不足，需要 ${cost}。`, ZCActionFailureReason.InsufficientGold);
        }
        this.clearHexRenderMap();
        this.setGold(owner, this.goldOf(owner) - cost);
        const stats = this.defenceTowerStats(owner, item.towerId);
        hex.owner = owner;
        hex.building = ZCBuildingType.Tower;
        hex.towerId = item.towerId;
        hex.cardId = null;
        hex.tier = 1;
        hex.hp = hex.maxHp = stats.hp;
        hex.neutralResourceId = null;
        hex.captureOwner = null;
        hex.captureSeconds = 0;
        hex.constructionRemainingSeconds = 0;
        hex.constructionTotalSeconds = 0;
        ZCTileSystem.finishDevelopment(hex, this.config);
        this.commitHexDevelopment(hex.id, true, 1);
        this.refreshTileStates();
        return this.success('已建造防御塔。');
    }

    private towerPointAt(
        hexId: number,
    ): { hex: ZCHexState; item: IZCNeutralResourceItem & { towerId: number } } | null {
        if (this.state.status !== ZCGameStatus.Playing) return null;
        const hex = this.hex(hexId);
        const config = this.config.map.hexes[hexId];
        if (!hex || !config?.playable) return null;
        if (hex.building !== ZCBuildingType.None || hex.state === ZCTileState.Ruins || hex.developmentResolved) return null;
        const item = neutralResourceItemOf(hex.neutralResourceId);
        if (!item || item.resourceType !== ZCNeutralResourceType.Tower || item.towerId === undefined) return null;
        return { hex, item: item as IZCNeutralResourceItem & { towerId: number } };
    }

    private checkTowerBuildSite(
        owner: ZCOwner,
        hexId: number,
    ): { ok: true; hex: ZCHexState; item: IZCNeutralResourceItem & { towerId: number } } | { ok: false; message: string } {
        if (this.state.status !== ZCGameStatus.Playing) return { ok: false, message: '本局已经结束。' };
        const point = this.towerPointAt(hexId);
        if (!point) return { ok: false, message: '该地块当前不可建造防御塔。' };
        const { hex, item } = point;
        const unlockSeconds = item.unlockSeconds ?? 0;
        if (this.state.elapsedSeconds + 1e-9 < unlockSeconds) {
            return { ok: false, message: '防御塔点位尚未解锁。' };
        }
        const adjacent = hex.owner === owner
            || (hex.owner === 'neutral' && ZCTileSystem.hasAdjacentDeveloped(this.state, this.config.map, hexId, owner));
        if (!adjacent) return { ok: false, message: '需先将领地铺到该防御塔点位相邻后再建造。' };
        return { ok: true, hex, item };
    }

    private towerDefinition(towerId: number) {
        return this.config.towerDefinitions?.[String(towerId)] ?? zcFallbackTowerDefinition(towerId);
    }

    private towerEntry(owner: ZCOwner, towerId: number) {
        return this.config.ownerDefenceTowers?.[owner]?.find((tower) => tower.towerId === towerId);
    }

    private towerPassiveBonuses(
        owner: ZCOwner,
        towerId: number,
        towerDef?: { readonly passivePlans?: readonly IZCTowerPassivePlan[] },
    ): IZCTowerPassiveBonuses {
        const entry = this.towerEntry(owner, towerId);
        const plans = towerDef?.passivePlans ?? this.config.towerDefinitions?.[String(towerId)]?.passivePlans;
        if (!plans?.length || !entry) return EMPTY_ZC_TOWER_PASSIVE_BONUSES;
        const selected = selectZCTowerPassivePlans(plans, {
            unitSkillIds: entry.unitSkillIds,
            level: entry.level,
        });
        return resolveZCTowerPassiveBonuses(selected);
    }

    private defenceTowerStats(
        owner: ZCOwner,
        towerId: number,
    ): { hp: number; attack: number; damageRateMultiplier: number } {
        const entry = this.towerEntry(owner, towerId);
        const def = this.towerDefinition(towerId);
        const baseHp = entry && entry.hp > 0 ? entry.hp : def.hpBase;
        const baseAttack = entry && entry.hp > 0 ? entry.attack : def.atkBase;
        const passives = this.towerPassiveBonuses(owner, towerId, def);
        return {
            hp: applyZCTowerStatBonus(baseHp, passives.maxHpFlat, passives.maxHpRate, passives.maxHpMultiplier, 1, true),
            attack: applyZCTowerStatBonus(baseAttack, passives.attackFlat, passives.attackRate, passives.attackMultiplier, 0, false),
            damageRateMultiplier: Math.max(0, 1 + passives.damageRate),
        };
    }

    /**
     * 一座塔的索敌半径（格）。有 `towerDefence` 行时听 `atkRange`（换算见 `zcTowerRangeHex`）；
     * 没有塔定义行的旧卡牌塔走全局 `towerRangeHex`。
    */
    private towerRangeHexOf(towerDef: { readonly atkRange: number } | undefined): number {
        if (!towerDef) return this.rules.towerRangeHex;
        return zcTowerRangeHex(towerDef.atkRange, this.rules.combatDistanceScale);
    }

    private towerAttackSkill(
        owner: ZCOwner,
        towerDef: { readonly towerId: number; readonly attackSkillId: number; readonly attackSkill?: ZCAttackProfile },
    ): { readonly skillId: number; readonly profile?: ZCAttackProfile } {
        const attackSkills = this.config.attackSkills;
        const unitSkillIds = this.towerEntry(owner, towerDef.towerId)?.unitSkillIds;
        if (unitSkillIds?.length) {
            for (const skillId of unitSkillIds) {
                const profile = attackSkills?.[String(skillId)]
                    ?? (skillId === towerDef.attackSkillId ? towerDef.attackSkill : undefined);
                if (profile) return { skillId, profile };
            }
        }
        return {
            skillId: towerDef.attackSkillId,
            profile: attackSkills?.[String(towerDef.attackSkillId)] ?? towerDef.attackSkill,
        };
    }

    /**
     * 某一方能否开发这一格，玩家点击与敌方 AI 共用。
     * 己方格按老口径；中立格也可开发且开发即宣告归属，条件是与本方已开发锚点相邻。
    */
    canDevelopFor(owner: ZCOwner, hexId: number): boolean {
        return ZCTileSystem.canDevelopFor(this.state, this.config.map, hexId, owner);
    }

    addDebugGold(amount: number): ZCActionResult {
        if (this.state.status !== ZCGameStatus.Playing) return this.fail('本局已经结束。');
        const gold = this.goldOf(ZCOwner.Player) + amount;
        if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(gold)) {
            return this.fail('金币数量必须为正整数，且增加后不能超出安全整数范围。');
        }
        this.setGold(ZCOwner.Player, gold);
        return this.success(`已给自己增加 ${amount} 对局金币`);
    }

    /** GM 覆盖本局后续我方抽卡；不改卡组、金币费用或 AI 抽卡。*/
    setDebugDrawCard(cardId: string, count: number): ZCActionResult {
        if (this.state.status !== ZCGameStatus.Playing) return this.fail('本局已经结束。');
        if (!Number.isSafeInteger(count) || count <= 0) return this.fail('翻格次数必须为正整数。');
        const card = this.cards[ZCOwner.Player].get(cardId) ?? findCatalogCard(cardId);
        if (!card || !cardTypeToBuilding(card.type)) return this.fail(`战斗卡不存在或不能翻格生成：${cardId}`);
        if (card.unitId && !this.definitions.has(card.unitId)) return this.fail(`本局未加载该卡的单位配置：${cardId}`);
        this.debugCards.set(cardId, card);
        this.debugDraw = { card, remaining: count };
        return this.success(`后续 ${count} 次我方翻格必出【${card.name}】（${cardId}）`);
    }

    developHex(hexId: number): ZCDevelopResult {
        if (this.state.status !== ZCGameStatus.Playing) return this.fail('本局已经结束。');
        const hex = this.hex(hexId);
        if (!hex) return this.fail('地块不存在。');
        if (!this.canPlayerDevelop(hexId)) return this.fail('该地块当前不可开发。');
        // 这一条带结构化原因：棋盘上给不出「钱不够」的可见反馈（那格的图标与价格照旧），
        // 只能由 HUD 的金币栏表达 ⇒ 表现层要看 `reason` 而不是这段中文。
        if (this.goldOf(ZCOwner.Player) < hex.developmentCost) {
            return this.fail(`金币不足，需要 ${hex.developmentCost}。`, ZCActionFailureReason.InsufficientGold);
        }
        this.clearHexRenderMap();
        this.setGold(ZCOwner.Player, this.goldOf(ZCOwner.Player) - hex.developmentCost);
        this.chargeArtifactFromDevelopment();
        return this.developFor(ZCOwner.Player, hex);
    }

    /**
     * 发动神器：扣存量与冷却立刻生效，伤害与冻结等全屏水浪播完。
     * 这里只消耗、进冷却、按结算时刻排队；真正的掉血与冻结在 `flushArtifactImpacts`。
     * 点击到结算隔 `ZC_ARTIFACT_WATER_IMPACT_SECONDS`（35 帧 / 24fps ≈ 1.458s）。
    */
    useArtifact(): ZCActionResult {
        if (this.state.status !== ZCGameStatus.Playing) return this.fail('本局已经结束。');
        const activation = ZCArtifactSystem.activate(this.state, this.rules);
        if (activation.ok === false) {
            return this.fail(activation.reason === 'cooldown' ? '神器正在冷却。' : '神器尚未充满。');
        }
 //   队列而不是单个时间戳：冷却 1s < 特效 1.458s，连点两次时第一条还没落地，
        //  单值会被覆盖 ⇒ 白丢一次伤害。
        (this.state.artifactPendingAt ??= []).push(
            Math.round((this.state.elapsedSeconds + ZC_ARTIFACT_WATER_IMPACT_SECONDS) * 1e9) / 1e9);
        // 释放技能：神器是全局技，没有落点 ⇒ `params` 不传（协议注明「如无不用传」）。
        //  这一拍照常现在发：协议里的"施法"是玩家动作，不是结算时刻。
        this.pushFrameEvent(ZCOwner.Player, FRAME_OP_SKILL, []);
        // 玩家自己播全屏水浪，**不出横栏**（横栏是给「看不到动画的敌方」补的位，自己再来一条是重复提示）。
        return this.success(`神器【${this.rules.artifactName}】发动！`);
    }

    /**
     * 到点的神器结算：上冻结 + 全员掉血（含飘字 / 击杀奖励）。
     * 由 `advance` 在本步最后调用（`captureSystem.update` 之后、`refreshTileStates` 之前），
     * 早一步结算，飘字会记成移动前的坐标。
    */
    private flushArtifactImpacts(): void {
        const pending = this.state.artifactPendingAt;
        if (!pending || !pending.length) return;
        const now = this.state.elapsedSeconds;
        let write = 0;
        let hits = 0;
        for (let read = 0; read < pending.length; read += 1) {
            const at = pending[read];
            if (now + 1e-9 < at) {
                if (write !== read) pending[write] = at;
                write += 1;
                continue;
            }
            hits += 1;
        }
        pending.length = write;
        //  两次连点可能同一步到点 ⇒ 各结算各的（吃两次 60 点，符合"用了两次神器"）。
        for (let index = 0; index < hits; index += 1) this.resolveArtifactImpact();
    }

    /** 一次神器结算的实际效果。 */
    private resolveArtifactImpact(owner: ZCOwner = ZCOwner.Player, damage = this.rules.artifactDamage): void {
        if (owner === ZCOwner.Player) ZCArtifactSystem.applyEffect(this.state, this.rules);
        this.clearHexRenderMap();
        //  飘字口径：本机自己放 ⇒ 全场蓝字（神器那一档 #4495df）；别人放 ⇒ **只有砸到本机单位**
        //  才出那一串红字，砸到其他玩家 / 中立的一律只结算不出数字。
        //  血条、受击闪白、冻结、击杀奖励照旧走 `damageUnit` 的结算路径，不受这条影响。
        const castByLocal = owner === ZCOwner.Player;
        for (const unit of this.state.units) {
            if (unit.owner === owner || unit.battleState === ZCUnitBattleState.Dead) continue;
            const showNumbers = castByLocal || unit.owner === ZCOwner.Player;
            //  神器那一下单独一档飘字：蓝字（#4495df）+ 暴击字号，见 `ZCCombatFloatTextKind.Artifact`。
            this.damageUnit(unit, damage, {
                owner, kind: ZCDamageSourceKind.Artifact, floatTextKind: ZCCombatFloatTextKind.Artifact,
                ...(showNumbers ? {} : { muteFloatText: true }),
            });
        }
        this.removeDeadUnits();
    }

    private aiArtifactFor(owner: ZCOwner) {
        if (owner === ZCOwner.Player) return undefined;
        const id = this.config.aiArtifactIds?.[owner];
        return id ? this.rules.carriedArtifacts?.[id] : undefined;
    }

    private aiArtifactState(owner: ZCOwner): IZCAiArtifactState {
        const artifacts = this.state.aiArtifacts ??= {};
        return artifacts[owner] ??= {
            artifactReadyUses: 0,
            artifactCharge: 0,
            artifactCooldown: 0,
            pendingAt: [],
            effectUntil: 0,
        };
    }

    private isFrozenByAiArtifact(owner: ZCOwner): boolean {
        const states = this.state.aiArtifacts;
        if (!states) return false;
        for (const caster of this.activeOwners) {
            if (caster !== owner && states[caster]?.effectUntil > this.state.elapsedSeconds
                && this.aiArtifactFor(caster)?.effectType === ZCArtifactEffectType.FreezeDamage) return true;
        }
        return false;
    }

    private advanceAiArtifacts(dt: number): void {
        const states = this.state.aiArtifacts;
        if (!states) return;
        const now = this.state.elapsedSeconds;
        for (const owner of this.activeOwners) {
            const state = states[owner];
            const artifact = state && this.aiArtifactFor(owner);
            if (!artifact) continue;
            state.artifactCooldown = Math.max(0, state.artifactCooldown - dt);
            while (state.pendingAt.length && state.pendingAt[0] <= now + 1e-9) {
                state.pendingAt.shift();
                state.effectUntil = now + artifact.effectSeconds;
                this.resolveArtifactImpact(owner, artifact.effectValue);
            }
            if (this.developedCount(owner) === 0 || !ZCArtifactSystem.activate(state, artifact).ok) continue;
            this.pushFrameEvent(owner, FRAME_OP_SKILL, []);
            // 敌方释放全屏序列帧神器时**不播特效**（只有本地玩家播，见 `playArtifactWater`），
            // 改由这条横栏表达「谁 使用了神器 【什么】」；伤害结算照旧走 `pendingAt`。
            this.presentation.pushArtifactCast({ now, owner, artifactName: artifact.name });
            if (artifact.effectType === ZCArtifactEffectType.FreezeDamage) {
                state.pendingAt.push(now + ZC_ARTIFACT_WATER_IMPACT_SECONDS);
            } else {
                state.effectUntil = now + artifact.effectSeconds;
            }
        }
    }

    // 时间推进：建筑、经济、单位与胜负结算都从这里进入。
    tick(deltaSeconds: number): void {
        if (this.state.status !== ZCGameStatus.Playing || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
        this.state.pendingSeconds = (this.state.pendingSeconds ?? 0) + Math.min(deltaSeconds, ZC_MAX_TICK_SECONDS);
        while (this.state.pendingSeconds + 1e-9 >= ZC_SIMULATION_STEP_SECONDS && this.state.status === ZCGameStatus.Playing) {
            this.state.pendingSeconds = Math.max(0, this.state.pendingSeconds - ZC_SIMULATION_STEP_SECONDS);
            this.advance(ZC_SIMULATION_STEP_SECONDS);
        }
        // Remove sub-nanosecond floating-point residue so equivalent frame partitions serialize equally.
        if (this.state.pendingSeconds < 1e-9) this.state.pendingSeconds = 0;
    }

    reset(): void {
        this.debugDraw = null;
        this.debugCards.clear();
        this.matchWinner = null;
        this.territoryCountsReady = false;
        this.territoryCounts.clear();
        this.state = ZCSnapshotCodec.createInitialState(this.config, this.random);
        // 同 `restoreOrCreateState`：新开一局，AI 时钟预置成一个完整间隔，首格不被 openGrideTime 拖后。
        this.state.aiClock = this.aiDevelopIntervalSeconds;
        this.neutralFeatures.initialize(this.state);
        this.statusSystem.restore(this.state.statusEffects);
        this.effectiveCache.clear();
        //  减速集也按逻辑步缓存，换局后 elapsed 回到 0 ⇒ 必须让缓存在下一帧失效，否则
        //  会拿上一局的集合（单位 id 从 1 重开，表现为「新兵一出生脚底就有脚印」）。
        this.slowedUnits.clear();
        this.slowedUnitsElapsed = Number.NaN;
        this.state.statusEffects = this.statusSystem.exportSnapshot();
        this.tileStatesDirty = true;
        this.units.clear();
        this.projectileSystem.reset();
        this.captureSystem.reset();
        this.invalidateTerrain();
        this.presentation.reset();
        this.deferredBarracksSpawns.length = 0;
        //  排队中的召唤物属于「上一场」的状态，重开一局必须清掉，否则下一局一开场
        //  会有几只分裂菇凭空冒出来（`pendingSummons` 在快照里，`state` 已经被换成新的了）。
        if (this.state.pendingSummons) this.state.pendingSummons.length = 0;
        //  排着队的神器属于「上一场」（`artifactPendingAt` 在快照里，`state` 已经换成新的了）。
        if (this.state.artifactPendingAt) this.state.artifactPendingAt.length = 0;
        this.frameEvents.length = 0;
        this.defenceWaveSystem.reset();
        for (const owner of ZC_OWNER_ORDER) {
            this.damageDealt[owner] = 0;
            this.damageTaken[owner] = 0;
        }
        this.cardDamage.clear();
        this.defeatOrder.length = 0;
        this.announcedActiveSkills.clear();
        this.unitCards.clear();
        this.refreshTileStates();
        this.checkOutcome();
    }

    private advance(dt: number): void {
        this.captureSystem.beginStep(this.state.units);
        this.neutralFeatures.beginStep(this.state);
        this.state.elapsedSeconds = Math.round((this.state.elapsedSeconds + dt) * 1e9) / 1e9;
        //  大招通报只扫「本步新产生」的战斗事件：`nextCombatEventId` 单调递增，拿它当水位
        //  比逐条比 `startedAt` 稳 —— 同一步里前半段（出手）与后半段（技能触发 / 弹道命中）
        //  产生的事件都能收到，也不会把上一帧残留的事件重扫一遍。
        const announceScanFromId = this.state.nextCombatEventId;
        this.flushDeferredBarracksSpawns();
        //  排队中的召唤物（101404 分裂菇）：「先特效、后出现」的两个时刻
        //  到点了就地兑现。排在 `updateUnits` 之前 —— 这一帧生出来的分身当帧就能索敌 / 出手，
        //  与「施法那一拍召出」的旧口径只差「特效先播了 0.32s」。
        this.flushPendingSummons();
        this.spawnDueDefenceWaves();
        // 原地压缩过期战斗事件：不能每步 filter 出一条新数组（20 Hz 稳定垃圾）。
        const combatEvents = this.state.combatEvents;
        let write = 0;
        for (let read = 0; read < combatEvents.length; read += 1) {
            const event = combatEvents[read];
            if (this.state.elapsedSeconds < event.startedAt + event.durationSeconds) {
                if (write !== read) combatEvents[write] = event;
                write += 1;
            }
        }
        combatEvents.length = write;
        this.presentation.prune(this.state.elapsedSeconds);
        ZCArtifactSystem.tick(this.state, dt);
        this.statusResolutionSystem.tick(this.state, dt, this.statusResolutionContext);
        this.updateConstruction(dt);
        this.updateEconomy(dt);
        this.updateBarracks(dt);
        this.updateTowers(dt);
        if (this.captainSpawnSeconds > 0) this.captainSystem.tick(this.state, this.captainSpawnSeconds, dt);
        ZCGroundZoneSystem.tick(this.state, dt, this.groundZoneContext);
        if (this.state.projectiles.length) this.projectileSystem.beginStep(this.state.units);
        this.updateUnits(dt);
        this.neutralFeatures.tick(this.state);
        //  技能时机（常驻被动 / 盾到期 / 连发 / 低血护体）：排在出手之后、弹道推进之前 ——
        //  连发弹当帧就能开始飞，不会凭空多等一步。三类时机在缺省参数下整段不执行，
        //  未配置这些技能的单位行为逐字不变。
        ZCSkillTriggerSystem.tick(this.state, dt, this.skillTriggerContext);
        this.projectileSystem.update(this.state.projectiles, dt, this.projectileContext);
        this.captureSystem.update(this.state, dt, (hex, owner) => this.captureEmptyTile(hex, owner),
            this.neutralFeatures.monsterTerritory);
        //  到点的神器结算（伤害与冻结要等全屏水浪播完才正式生效）。
        //   放在本步最后（`refreshTileStates` 之前）而不是 `ZCArtifactSystem.tick` 之后：
        //  `damageUnit` 的飘字取 `unitPosition(target)`，那是"此刻"的坐标；若在本步移动之前结算，
        //  飘字记的是移动前的点，与同一帧快照里的 `freeX/freeY` 差一步位移（实测 0.378px）。
        //  冻结晚 0.05s 生效无感 —— 换来的是"飘字就在兵身上"这条能绝对相等地钉住。
        if (this.state.status === ZCGameStatus.Playing) this.flushArtifactImpacts();
        if (this.state.status === ZCGameStatus.Playing) this.advanceAiArtifacts(dt);
        this.refreshTileStates();
        // 首领关默认由配置的波次出怪、跳过通用敌方翻格；但只要本关配了 NPC 卡组
        // （`npcDeckFromTeam` = `npcTeam.npcCard` 投影），防守方仍要按卡组翻地块发育 ——
        // 否则 NPC 整局站着不动，配表里的卡组一张都用不上。
        if (!this.pveDefence || this.config.npcDeckFromTeam) {
            this.state.aiClock = Math.round((this.state.aiClock + dt) * 1e9) / 1e9;
            if (this.state.aiClock >= this.aiDevelopIntervalSeconds) {
                this.state.aiClock -= this.aiDevelopIntervalSeconds;
                this.runEnemyAI();
            }
        }
        //  跟随类特效（闪电链 102203）：单位这一帧已经走完了，此时把两端的坐标重算一遍，
        //  渲染读到的就是「弧粘在人身上」的当下位置。排在 AI 之后、`checkOutcome` 之前 ——
        //  与渲染同帧，且不会因为单位阵亡引发的移除而算到半路。
        this.syncFollowingCombatEvents();
        this.announceLegendSkillCasts(announceScanFromId);
        this.checkOutcome();
    }

    /**
     * 把带跟随锚的战斗事件按两端单位当前坐标重新摆一遍（闪电链等）。
     * `combatEvents` 是快照，坐标写一次就定死，所以模型每帧按 `followFromUnitId` / `followToUnitId` 重写。
     * 三个约束：
     * 1. 段数用建链时的 `followPieceCount`，不按新距离重算，否则中间会缺段；
     * 2. 任一端查不到就整条跳过，冻在最后位置；
     * 3. 不动 `startedAt` / `durationSeconds`，也不新建事件。
    */
    private syncFollowingCombatEvents(): void {
        const events = this.state.combatEvents;
        if (!events.length) return;
        for (const event of events) {
            const fromId = event.followFromUnitId;
            const toId = event.followToUnitId;
            if (fromId == null && toId == null) continue;
            const fromUnit = fromId == null ? null : this.units.byId.get(fromId);
            const toUnit = toId == null ? null : this.units.byId.get(toId);
            if (!fromUnit || !toUnit) continue;
            const from = this.unitPosition(fromUnit);
            const to = this.unitPosition(toUnit);
            //  兜底角 = 上一帧的角度（去掉 -90° 的偏移量），两点重合时沿用上一帧的朝向，
            //  免得「擦身而过」的那一帧把弧甩成 0°（朝右）。
            const fallbackRadians = ((event.angleDegrees ?? ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES)
                - ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES) * Math.PI / 180;
            const layout = zcChainArcPieceLayout(
                from.x, from.y, to.x, to.y, fallbackRadians, event.followPieceCount ?? 1);
            const piece = Math.max(0, Math.round(event.followPieceIndex ?? 0));
            //  与 `ZCAttackResolutionSystem.pushChainArc` 同款：节点沿长轴后退透明留白，
            //  两处漏一处 ⇒ 只有首次施放贴合、跟随过程中又裂开。
            const x = from.x + layout.stepX * piece + layout.offsetX;
            const y = from.y + layout.stepY * piece + layout.offsetY;
            event.fromX = x;
            event.fromY = y;
            event.toX = x;
            event.toY = y;
            event.angleDegrees = layout.angleDegrees;
            event.stretchAlongAxis = layout.stretch;
        }
    }

    private updateConstruction(dt: number): void {
        ZCEconomySystem.tickConstruction(this.state, dt, this.economyContext);
    }

    private updateEconomy(dt: number): void {
        ZCEconomySystem.tickIncome(this.state, dt, this.economyContext);
    }

    private isBuildingOperational(hex: ZCHexState): boolean {
        return ZCEconomySystem.isBuildingOperational(hex);
    }

    private cycleKey(hex: Pick<ZCHexState, 'id' | 'building'>): string {
        return ZCEconomySystem.cycleKey(hex);
    }

    private buildingCycleSeconds(hex: ZCHexState, card: ZCDeckCard): number {
        const bonuses = this.bonusesFor(hex.owner as ZCOwner);
        return ZCEconomySystem.buildingCycleSeconds(hex, card, bonuses, this.rules, (id) => this.unitDefinition(id));
    }

    private updateBarracks(dt: number): void {
        ZCEconomySystem.tickBarracks(this.state, dt, this.economyContext);
    }

    private updateTowers(dt: number): void {
        for (const tower of this.state.hexes) {
            if (tower.building !== ZCBuildingType.Tower || tower.owner === 'neutral' || !this.isBuildingOperational(tower)) continue;
            const towerCard = tower.cardId ? this.cardById(tower.owner, tower.cardId) : undefined;
            const hasTowerId = tower.towerId !== undefined;
            if (!hasTowerId && !towerCard) continue;
            const towerDef = hasTowerId ? this.towerDefinition(tower.towerId!) : undefined;
            const interval = towerDef
                ? towerDef.intervalSeconds
                : this.buildingCycleSeconds(tower, towerCard!);
            const key = this.cycleKey(tower);
            this.state.spawnClocks[key] = Math.min(interval, (this.state.spawnClocks[key] || 0) + dt);
            if (this.state.spawnClocks[key] < interval) continue;
            // 塔每次开火只取最近的一个目标：不要 filter + sort 两条中间数组，
            // 直接扫描范围桶并保留最小距离（同距离按 id 稳定）。
            let target: ZCUnitState | null = null;
            let targetDistance = Number.POSITIVE_INFINITY;
            const candidates = this.unitsInRadius(tower.id, this.towerRangeHexOf(towerDef));
            for (const unit of candidates) {
                if (unit.battleState === ZCUnitBattleState.Dead || unit.owner === tower.owner) continue;
                const distance = this.geometry.distance(tower.id, unit.sourceHexId);
                if (distance < targetDistance || (distance === targetDistance && target && unit.id < target.id)) {
                    target = unit;
                    targetDistance = distance;
                }
            }
            if (!target) continue;
            this.state.spawnClocks[key] -= interval;
            //  开火这一拍让整座塔抖一下（需求「塔的顶部播放缩放动画，
            //  做不了就按建筑整体抖动做整个塔的抖动」）。塔顶没有独立节点 ⇒ 走整塔脉冲，
            //  复用产金 / 产兵那条已经不幂等的抖动通道（`pushBuildingShake` → `playBuildingShake`）。
            //   只推通知、不写任何状态字段：抖动的起点必须落在渲染层取走那一帧，
            //  模型侧记时间会在暂停 / 追帧时漂。
            this.presentation.pushBuildingShake(tower.id, ZC_TOWER_FIRE_PULSE_STRETCH);
            const bonuses = this.bonusesFor(tower.owner);
            if (hasTowerId && towerDef) {
                const towerStats = this.defenceTowerStats(tower.owner, tower.towerId!);
                const { skillId, profile: skillProfile } = this.towerAttackSkill(tower.owner, towerDef);
                const damage = towerStats.attack * bonuses.towerAttackMultiplier
                    * this.rules.combatDamageMultiplier * (skillProfile?.damageRate ?? 1)
                    * towerStats.damageRateMultiplier;
                if (skillProfile?.mode === ZCCombatEventType.Projectile) {
                    this.fireTowerProjectile(tower, target, skillId, skillProfile, damage);
                } else {
                    if (skillProfile && (skillProfile.effectPrefabPath || skillProfile.effectKey)) {
                        const from = this.hexCenter(tower.id);
                        const to = this.unitPosition(target);
                        this.state.combatEvents.push({
                            id: this.state.nextCombatEventId++,
                            type: skillProfile.mode,
                            owner: tower.owner,
                            sourceUnitId: 0,
                            targetUnitId: target.id,
                            skillId,
                            skillName: skillProfile.name,
                            effectKey: skillProfile.effectKey ?? null,
                            projectileKey: skillProfile.projectileKey ?? null,
                            effectPrefabPath: skillProfile.effectPrefabPath ?? null,
                            fromX: from.x,
                            fromY: from.y,
                            toX: to.x,
                            toY: to.y,
                            radius: (skillProfile.areaRadius ?? 0) * this.rules.combatDistanceScale,
                            damage: Math.round(damage),
                            empowered: false,
                            audioCue: ZCCombatAudioCue.Mute,
                            startedAt: this.state.elapsedSeconds,
                            durationSeconds: 0.32,
                        });
                    }
                    this.damageUnit(target, Math.round(damage), { owner: tower.owner, kind: ZCDamageSourceKind.Building });
                }
                if (tower.owner === ZCOwner.Player) {
                    this.presentation.pushAudioCue({
                        owner: tower.owner,
                        trait: this.towerAudioTrait(skillId, skillProfile?.mode ?? ZCCombatEventType.Melee),
                        kind: ZCCombatAudioCue.Attack,
                        startedAt: this.state.elapsedSeconds,
                    });
                }
            } else {
                const targetCard = this.cardById(target.owner, target.cardId);
                //  只取 `cycleBaseValue`：`cyclePerTierValue` 语义已收窄为「每品级建筑耐久」，
                // 不能再当伤害的品级系数用（PVP 目前没有防御塔卡，这段是保留的旧路径）。
                const baseDamage = towerCard!.cycleBaseValue ?? 18;
                const damage = baseDamage * bonuses.towerAttackMultiplier
                    * cardCounterMultiplier(towerCard!, targetCard, this.config.counters) * this.rules.combatDamageMultiplier;
                this.damageUnit(target, Math.round(damage), { owner: tower.owner, kind: ZCDamageSourceKind.Building });
                if (tower.owner === ZCOwner.Player && towerCard?.traits?.attack) {
                    this.presentation.pushAudioCue({
                        owner: tower.owner,
                        trait: towerCard.traits.attack,
                        kind: ZCCombatAudioCue.Attack,
                        startedAt: this.state.elapsedSeconds,
                    });
                }
            }
        }
    }

    private fireTowerProjectile(
        tower: ZCHexState,
        target: ZCUnitState,
        attackSkillId: number,
        skillProfile: ZCAttackProfile,
        damage: number,
    ): void {
        if (tower.owner === 'neutral') return;
        const from = this.hexCenter(tower.id);
        const to = this.unitPosition(target);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy);
        const speed = Math.max(1, skillProfile.projectileSpeed || ZC_COMBAT_DEFAULTS.projectileSpeed);
        const dirX = dist > 1e-6 ? dx / dist : 1;
        const dirY = dist > 1e-6 ? dy / dist : 0;
        const durationSeconds = Math.max(0.05, (dist + ZC_PROJECTILE_MISS_DISTANCE) / speed);
        //  ── 守卫塔的观感参数──
        //  表里只有 mode / 弹速 / 半径 / 特效路径；抛物线、溅射比例、落点特效尺寸、
        //  受击职业这几项 `pvpSkill` 没有列，统一由 `ZC_TOWER_ATTACK_FX` 按技能号给。
        const fx = zcTowerAttackFxOf(attackSkillId);
        //  判定半径：表的 `areaRadius` 是逻辑 px，与 `strikeRadius` 同一套换算
        //  （× `combatDistanceScale` = 世界 px）。69003 配 60 ⇒ 18 世界 px。
        const splashRadius = (skillProfile.areaRadius ?? 0) * this.rules.combatDistanceScale;
        const splashRate = fx?.splashDamageRate ?? 0;
        const splash = splashRadius > 0 && splashRate > 0;
        //  69003 的「特效有颜色的部分和判定范围一样大」：目录那条 `nodeScale`（123/202）
        //  是按它原来的主人（镭射飞龙 68010 的 80 逻辑半径）定的，塔这边只有 60
        //  ⇒ 只能在事件级补一个倍率。屏上直径 = 2 × 逻辑半径 × 0.76875。
        const impactEffectScale = splash
            ? (2 * (skillProfile.areaRadius ?? 0) * ZC_EFFECT_SCALE.screenPxPerLogic)
                / ZC_EFFECT_SCALE.missileImpactScreenWidth
            : 1;
        this.state.projectiles.push({
            id: this.state.nextCombatEventId++,
            type: ZCCombatEventType.Projectile,
            owner: tower.owner,
            sourceUnitId: 0,
            targetUnitId: target.id,
            skillId: attackSkillId,
            skillName: skillProfile.name,
            effectKey: skillProfile.effectKey ?? null,
            projectileKey: skillProfile.projectileKey ?? null,
            effectPrefabPath: skillProfile.effectPrefabPath ?? null,
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            radius: 0,
            damage: Math.round(damage),
            empowered: false,
            startedAt: this.state.elapsedSeconds,
            durationSeconds,
            targetKind: ZCCombatTargetKind.Unit,
            targetId: target.id,
            sourceCardId: '',
            baseDamage: damage,
            x: from.x,
            y: from.y,
            previousX: from.x,
            previousY: from.y,
            velocityX: dirX * speed,
            velocityY: dirY * speed,
            collisionRadius: (skillProfile.collisionRadius ?? 3) * this.rules.combatDistanceScale,
            canHitAir: true,
            //  抛物线（69001 箭矢 / 69003 导弹）。位移由 `ZCProjectileSystem` 折进逻辑弹道
            //  本身，「画面上那条弧」与「判定扫掠的那条弧」是同一份坐标 —— 视图不再二次横推
            //  （`ZCCombatEffectView` 第 567 行那段注释）。
            ...(fx?.arcOffset ? { arcOffset: fx.arcOffset } : {}),
            //  落点范围半伤（69003）。直击那一下仍是全额；圈里的其他敌人各吃一半，
            //  主目标不重复吃（`resolveProjectileHit` 里 `splash.id === target.id` 那条 continue）。
            ...(splash ? { splashRadius, splashDamageRate: splashRate } : {}),
            //  落点特效（69003 的「导弹技能命中」）。配了它，`lingerBeam` 就走爆炸那条分支：
            //  弹道消失那一拍在落点补一条 `area` 事件，不淡出、不留光柱。
            ...(splash && fx?.impactEffectPrefabPath
                ? { impactEffectPrefabPath: fx.impactEffectPrefabPath, impactEffectScale }
                : {}),
            //  命中受击职业（69004 强制法师）。塔是建筑、没有 `traits`，不写这一条
            //  `pushHitFx` 拿不到职业就直接 return，需求「敌人身上播法师受击」会整条丢。
            ...(fx?.attackerTrait ? { attackerTrait: fx.attackerTrait } : {}),
        });
    }

    // 战斗循环与索敌、命中处理。
    private updateUnits(dt: number): void {
        //  召唤物先归位 / 到期收场，再跑状态机：状态机看到的是「这一帧该站的位置」，
        //  否则跟随的那一帧会先在旧坐标上索敌、再瞬移过去。
        this.syncSummons();
        ZCUnitSystem.update(this.state.units, dt, this.unitContext);
        this.removeDeadUnits();
        this.refreshTileStates();
        this.syncBodyScale();
    }

    /**
     * 把构筑期 patch 与状态 mods 的 `bodySizePct` 折成 `unit.bodyScale`。
     * 两者都不在快照里，而 `ZCUnitView` 只拿得到 `ZCUnitState`，所以每帧在这里落盘。
     * 只写视图字段，不动 `bodyRadius`：体型变大不该连带判定半径变大。缺省 1 不写字段。
    */
    private syncBodyScale(): void {
        for (const unit of this.state.units) {
            const buildPct = this.unitStatPatches[unit.owner]?.get(unit.unitId)?.bodySizePct ?? 0;
            const statusPct = this.statusSystem.statModsOf(String(unit.id)).bodySizePct ?? 0;
            const total = buildPct + statusPct;
            const scale = total === 0 ? 1 : Math.max(0.1, 1 + total / 100);
            //  逐值比较后才写：每帧无条件赋值会让快照哈希每帧都变（回放比对全红）。
            const next = scale === 1 ? undefined : scale;
            if (unit.bodyScale !== next) unit.bodyScale = next;
        }
    }

    /** 旧战斗测试从此入口直接触发出手；测试迁到独立攻击夹具后可删除。*/
    private sendAttack(unit: ZCUnitState): void {
        ZCAttackResolutionSystem.sendAttack(this.state, unit, this.attackResolutionContext);
    }

    /**
     * 弹道这一轮的结构候选（墙体/建筑），写进 `out`。
     * 来源是锁定格与飞行段经过的每一格；目标所在格不算障碍，否则站在城墙里的单位破墙前免疫远程。
     * 谁先被碰到由 `ZCProjectileSystem` 用扫掠 t 比较，本方法只列候选。
    */
    private projectileStructureTargets(
        projectile: Readonly<ZCProjectileState>,
        fromX: number, fromY: number, toX: number, toY: number,
        out: ZCCombatTarget[],
    ): void {
        out.length = 0;
        const seen = this.structureHexScratch;
        seen.clear();
        //  1. 锁定格（子弹原本要打的那一格）—— 与改前逐字一致。
        if (projectile.targetKind !== ZCCombatTargetKind.Unit) {
            const locked = this.structureTargetOfHex(projectile.targetId, projectile.owner);
            if (locked) { out.push(locked); seen.add(locked.id); }
        }
        // 巡逻怪以出生格标识，但可能走到飞行段经过的其他格。
        for (const hexId of this.neutralFeatures.patrolOrigins) {
            if (seen.has(hexId) || !isZCAwakeMonster(this.state.hexes[hexId])) continue;
            const target = this.structureTargetOfHex(hexId, projectile.owner);
            if (target) { out.push(target); seen.add(hexId); }
        }
        //  目标单位的落脚格：跳过（见上面「目标所在的格不算障碍」）。
        let targetHexId = -1;
        if (projectile.targetKind === ZCCombatTargetKind.Unit) {
            const target = this.units.byId.get(projectile.targetId);
            if (target) targetHexId = this.geometry.hexIdAt(target.freeX, target.freeY) ?? -1;
        }
        //  2. 飞行段扫过的格。段很短（一帧只飞十几个逻辑 px），采样点通常 1~3 个。
        const dx = toX - fromX;
        const dy = toY - fromY;
        const samples = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / STRUCTURE_SAMPLE_STEP));
        for (let index = 0; index <= samples; index += 1) {
            const t = index / samples;
            const hexId = this.geometry.hexIdAt(fromX + dx * t, fromY + dy * t);
            if (hexId === null || hexId === targetHexId || seen.has(hexId)) continue;
            seen.add(hexId);
            const target = this.structureTargetOfHex(hexId, projectile.owner);
            if (target) out.push(target);
        }
    }

    /** 单格 → 结构目标；`null` = 这格对这颗子弹没有可打的结构（己方 / 中立 / 无墙无楼）。*/
    private structureTargetOfHex(hexId: number, owner: ZCOwner): ZCCombatTarget | null {
        const hex = this.hex(hexId);
        if (!hex) return null;
        const center = this.hexCenter(hex.id);
        //  中立怪（觉醒怪）谁都能打，且排在归属判定之前 —— 与改前一致。
        if (isZCAwakeMonster(hex)) return { kind: ZCCombatTargetKind.Building, id: hex.id, x: center.x, y: center.y, bodyRadius: STRUCTURE_TARGET_BODY_RADIUS, cardId: null };
        if (hex.owner === 'neutral' || hex.owner === owner) return null;
        if (this.hasExposedWall(hex)) return { kind: ZCCombatTargetKind.Wall, id: hex.id, x: center.x, y: center.y, bodyRadius: STRUCTURE_TARGET_BODY_RADIUS, cardId: null };
        if (hex.building !== ZCBuildingType.None && hex.hp > 0 && hex.wallHp <= 0) return { kind: ZCCombatTargetKind.Building, id: hex.id, x: center.x, y: center.y, bodyRadius: STRUCTURE_TARGET_BODY_RADIUS, cardId: hex.cardId };
        return null;
    }

    private resolveProjectileHit(projectile: ZCProjectileState, target: ZCCombatTarget): void {
        ZCAttackResolutionSystem.resolveProjectileHit(this.state, projectile, target, this.attackResolutionContext);
    }

    /**
     * 到点引爆（`explodeOnArrival`）：弹体飞完在落点对半径内敌人各结算一次。
     * 这类弹体整段不参与碰撞，命中通道 `resolveProjectileHit` 不会走到。
    */
    private resolveProjectileArrival(projectile: ZCProjectileState): void {
        ZCSkillResolutionSystem.resolveProjectileArrival(this.state, projectile, this.attackResolutionContext);
    }

    private ensureMoveSpeedStatus(id: string, moveSpeedPct: number, durationSeconds: number): void {
        ZCStatusResolutionSystem.ensureMoveSpeedStatus(this.attackResolutionContext, id, moveSpeedPct, durationSeconds);
    }

    private ensureBannerStatus(rawRate: number): string {
        return ZCStatusResolutionSystem.ensureBannerStatus(this.attackResolutionContext, rawRate);
    }

    private registerDynamicSnapshotStatuses(): void {
        for (const row of this.state.statusEffects?.units ?? []) {
            for (const instance of row.instances) {
                const slow = /^__slow:([0-9.]+)__$/.exec(instance.defId);
                if (slow) {
                    const ratio = Number(slow[1]);
                    if (Number.isFinite(ratio)) this.ensureMoveSpeedStatus(instance.defId, -ratio * 100, 1);
                    continue;
                }
                const haste = /^__haste:([0-9.]+)__$/.exec(instance.defId);
                if (haste) {
                    const ratio = Number(haste[1]);
                    if (Number.isFinite(ratio)) this.ensureMoveSpeedStatus(instance.defId, ratio * 100, 5);
                    continue;
                }
                const banner = /^__banner:([0-9.]+)__$/.exec(instance.defId);
                if (banner) {
                    const rate = Number(banner[1]);
                    if (Number.isFinite(rate)) this.ensureBannerStatus(rate);
                }
            }
        }
    }

    private evaluateLegacySkill(source: ZCUnitState, effectKeys: readonly string[], target: ZCCombatTarget,
        isCritical: boolean): ZCLegacySkillEvaluation {
        return ZCLegacyCombatSystem.evaluateSkill(source, effectKeys, target, isCritical, this.legacyCombatContext);
    }

    private applyHitStatus(target: ZCUnitState, statusId: string | undefined, sourceUnitId?: number): void {
        ZCLegacyCombatSystem.applyHitStatus(this.state, target, statusId, sourceUnitId, this.legacyCombatContext);
    }

    private applyLegacyBuffs(target: ZCUnitState, buffs: readonly ZCLegacyBuffApplication[], sourceUnitId?: number): void {
        ZCLegacyCombatSystem.applyBuffs(this.state, target, buffs, sourceUnitId, this.legacyCombatContext);
    }

    private applyLegacySelfBuffs(source: ZCUnitState, buffs: readonly ZCLegacyBuffApplication[]): readonly ZCLegacyBuffApplication[] {
        return ZCLegacyCombatSystem.applySelfBuffs(this.state, source, buffs, this.legacyCombatContext);
    }

    /** Old repel moves away from the sender by the configured world-space distance.*/
    private applyLegacyKnockback(target: ZCUnitState, source: ZCUnitState, rawDistance: number): void {
        const amount = Math.abs(rawDistance) * this.rules.combatDistanceScale;
        if (!(amount > 0)) return;
        const from = this.unitPosition(source);
        const current = this.unitPosition(target);
        let dx = current.x - from.x, dy = current.y - from.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length <= 1e-9) {
            dx = Math.cos(source.facingRadians);
            dy = Math.sin(source.facingRadians);
        } else {
            dx /= length;
            dy /= length;
        }
        this.displaceUnit(target, dx * amount, dy * amount);
    }

    /** Forced movement stays on playable cells and invalidates the old path target.*/
    private displaceUnit(unit: ZCUnitState, dx: number, dy: number): void {
        if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return;
        const current = this.unitPosition(unit);
        let factor = 1;
        let nextHexId: number | null = null;
        let nx = current.x, ny = current.y;
        for (let attempt = 0; attempt < 8; attempt += 1) {
            nx = current.x + dx * factor;
            ny = current.y + dy * factor;
            nextHexId = this.geometry.hexIdAt(nx, ny);
            if (nextHexId !== null) break;
            factor *= .5;
        }
        if (nextHexId === null) return;
        unit.freeX = nx;
        unit.freeY = ny;
        unit.targetHexId = null;
        unit.progress = 0;
        unit.marchAngle = null;
        this.moveUnitToHex(unit, nextHexId);
    }

    private tryExecuteUnit(
        target: ZCUnitState,
        chance: number | undefined,
        owner: ZCOwner,
        sourceUnitId: number,
        precedingHitText: ZCFloatText | null = null,
    ): void {
        if (target.battleState === ZCUnitBattleState.Dead || !chance || chance <= 0) return;
        if (this.random() >= Math.min(1, chance)) return;
        // Old Client marks the whole hit as Seckill. Remove the numeric hit queued just before
        // this roll and merge its actual damage into one execute battle text.
        let displayedBeforeExecute = 0;
        if (precedingHitText) {
            displayedBeforeExecute = this.presentation.removeFloatText(precedingHitText.id);
        }
        this.damageUnit(target, target.hp, {
            owner,
            kind: ZCDamageSourceKind.Unit,
            unitId: sourceUnitId,
            floatTextKind: ZCCombatFloatTextKind.Execute,
            floatTextValueOffset: displayedBeforeExecute,
        });
    }

    /**
     * 席位上是不是真人玩家。关卡 PVE / 塔防的非本机席位是 NPC；
     * PVP 匹配 `npcOwners` 为空，全员是玩家。`neutral` 永远不是玩家。
    */
    private isPlayerSeat(owner: ZCFaction): boolean {
        if (owner === 'neutral') return false;
        return !this.npcOwners.includes(owner);
    }

    /**
     * 扣血飘字的显示口径：
     * `none`：两个非玩家互打，只留血条变化；
     * `playerLoss`：本机席位被扣血，红字带负号，不区分攻方是玩家还是 NPC；
     * `normal`：其余白字。
     * 红色只看 `defender === player`，否则「我打别人」也会变红。
    */
    private floatTextToneOf(attacker: ZCFaction, defender: ZCFaction): 'normal' | 'playerLoss' | 'none' {
        const attackerIsPlayer = this.isPlayerSeat(attacker);
        const defenderIsPlayer = this.isPlayerSeat(defender);
        if (!attackerIsPlayer && !defenderIsPlayer) return 'none';
        return defender === ZCOwner.Player && attacker !== defender ? 'playerLoss' : 'normal';
    }

    private damageUnit(target: ZCUnitState, damage: number, source: ZCDamageSource): ZCFloatText | null {
        const result = ZCDamageResolutionSystem.damageUnit(
            this.state, target, damage, source, this.damageResolutionContext);
        if (!result) return null;
        if (result.applied > 0) {
            //  逐卡归属：攻击方必须是单位（塔 / 神器没有卡身份），承受方按目标兵的卡记。
            if (source.kind === ZCDamageSourceKind.Unit) this.creditCardDamage(source.unitId, result.applied);
            this.creditCardTaken(target, result.applied);
        }
        const position = this.unitPosition(target);
        //  `muteFloatText` 只看「要不要出字」，与扣血 / 受击特效 / 击杀奖励那几条完全无关：
        //  敌人互殴的血条该掉就掉，只是不该在本机屏上跳数字。
        const tone = source.muteFloatText === true ? 'none' : this.floatTextToneOf(source.owner, target.owner);
        // 前缀（暴击 / 克制 / 抵抗 / 秒杀）只标「我方打出去的战果」：
        // 攻方是玩家席位、且不是「我方被扣血」那一档才带。NPC 打我方卡走 `normal`，
        // 但攻方不是玩家 ⇒ 不带前缀；我方被另一个玩家扣血 ⇒ 也不带，只要负号 + 血量。
        const dealtByPlayer = tone === 'normal' && this.isPlayerSeat(source.owner);
        const floatText = tone === 'none' ? null : this.pushFloatText({
            kind: source.floatTextKind ?? ZCCombatFloatTextKind.Damage,
            owner: source.owner === 'neutral' ? target.owner : source.owner,
            ...(tone === 'playerLoss' ? { takenFromPlayer: true as const } : {}),
            ...(dealtByPlayer ? { dealtByPlayer: true as const } : {}),
            // 飘字显示「完整命中伤害」= 减伤 / 吃盾之后、夹血量上限之前（`damageBeforeHpCap`）；
            // 统计、吸血、击杀归属走实际扣血（`appliedDamage`）。击杀那一下若按实际扣血显示，
            // 玩家看到的是「打了 60、只跳 20」（`tests/zcds-state-consistency.test.ts` 钉的就是这条）。
            value: result.damageBeforeHpCap + (source.floatTextValueOffset ?? 0),
            appliedDamage: result.applied + (source.floatTextValueOffset ?? 0),
            x: position.x,
            y: position.y,
            durationSeconds: this.rules.floatTextDamageSeconds ?? FLOAT_TEXT_DAMAGE_SECONDS,
        });
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][飘字]', {
                sourceKind: source.kind, sourceId: source.unitId, projectileId: source.projectileId,
                targetKind: ZCCombatTargetKind.Unit, targetId: target.id, targetUnitId: target.unitId, incomingDamage: damage,
                applied: result.applied, executeOffset: source.floatTextValueOffset ?? 0,
                floatTextId: floatText?.id, kind: floatText?.kind, value: floatText?.value ?? null,
            });
        }
        this.pushHitFx(target, result.applied, source, position);
        if (result.killed && source.owner !== 'neutral') {
            this.grantGold(source.owner, this.rules.killUnitGoldReward,
                position.x, position.y, FLOAT_TEXT_GOLD_SECONDS);
        }
        return floatText;
    }

    /**
     * 按攻击方职业推一条受击特效。三道门：`applied > 0`、查得到职业、渲染层有对应 prefab。
     * 坐标取打完这一下之后的 position，与飘字同源同帧。
    */
    private pushHitFx(
        target: ZCUnitState,
        applied: number,
        source: ZCDamageSource,
        position: { x: number; y: number },
    ): void {
        if (applied <= 0) return;
        const trait = source.attackerTrait ?? this.traitOfAttacker(source);
        if (!trait) return;
        this.presentation.pushHitFx({
            now: this.state.elapsedSeconds,
            trait,
            owner: target.owner,
            surface: ZCCombatTargetKind.Unit,
            // 受击特效跟着被打的那只的体型走。取不到定义就按 1（= 烘焙原样），
            // 绝不因为查不到而把闪白缩成 0。
            targetScale: this.definitions.get(target.unitId)?.prefabSize ?? 1,
            x: position.x,
            y: position.y,
            durationSeconds: this.rules.hitFxSeconds ?? HIT_FX_SECONDS,
        });
    }

    /**
     * 攻击方职业 = 其卡牌 `traits.attack`。注意两级 id：`source.unitId` 是实例 id，
     * `ZCUnitState.unitId` 才是卡牌 id；链路是实例 id → units.byId → cardId → 卡表。
     * 取不到返回 undefined，由调用方决定不播。
    */
    private traitOfAttacker(source: ZCDamageSource): ZCAttackTrait | undefined {
        return this.traitOfAttackerUnitId(source.unitId);
    }

    /**
     * 攻击方实例 id → 职业。单位受击走 `ZCDamageSource`（只有 unitId），
     * 城墙/建筑入口拿到的是 `ZCUnitState`（id 才是实例 id）；两处共用这段查表。
    */
    private traitOfAttackerUnitId(unitId: number | undefined): ZCAttackTrait | undefined {
        if (unitId === undefined) return undefined;
        const attacker = this.units.byId.get(unitId);
        // 实例可能已被 `removeDeadUnits` 摘掉（死亡后仍会被打到溅射）⇒ 这时不播。
        if (!attacker) return undefined;
        for (const owner of this.activeOwners) {
            const card = this.cards[owner].get(attacker.cardId);
            const trait = card?.traits?.attack;
            if (trait) return trait;
        }
        return undefined;
    }

    /**
     * 建筑/城墙的受击特效：按攻击方职业选特效，`applied <= 0` 不播。
     * 攻击方直接是 `ZCUnitState`（走 `traitOfAttackerUnitId`），锚点取格心，`targetScale` 固定 1。
    */
    private pushStructureHitFx(
        attackerUnitId: number | undefined,
        defender: ZCFaction,
        applied: number,
        position: { x: number; y: number },
        surface: ZCHitFxSurface,
    ): void {
        if (applied <= 0) return;
        const trait = this.traitOfAttackerUnitId(attackerUnitId);
        if (!trait) return;
        this.presentation.pushHitFx({
            now: this.state.elapsedSeconds,
            trait,
            owner: defender,
            surface,
            targetScale: 1,
            x: position.x,
            y: position.y,
            durationSeconds: this.rules.hitFxSeconds ?? HIT_FX_SECONDS,
        });
    }

    private unitPosition(unit: ZCUnitState, result?: { x: number; y: number }): { x: number; y: number } {
        return this.movement.position(unit, result);
    }

    private captureEmptyTile(hex: ZCHexState, owner: ZCOwner): void {
        // 普通对局中建筑归零即出局；残兵不能让出局席位再次取得地块。
        if (!this.pveDefence && this.developedCount(owner) === 0) return;
        const result = ZCDevelopmentSystem.captureEmptyTile(hex, owner);
        if (!result.changed) return;
        this.territoryCountsReady = false;
        this.tileStatesDirty = true;
        if (result.terrainChanged) this.invalidateTerrain();
    }

    private hasExposedWall(hex: ZCHexState): boolean {
        this.refreshTargetHexes();
        return this.exposedWalls.has(hex.id);
    }

    private refreshTargetHexes(): void {
        if (this.targetHexRevision === this.topologyRevision) return;
        this.targetHexRevision = this.topologyRevision;
        this.targetHexes.length = 0;
        for (const bucket of this.candidateHexesByOwner.values()) bucket.length = 0;
        this.exposedWalls.clear();
        for (const hex of this.state.hexes) {
            if (isZCAwakeMonster(hex)) {
                this.targetHexes.push(hex);
                for (const bucket of this.candidateHexesByOwner.values()) bucket.push(hex);
                continue;
            }
            const exposed = ZCTileSystem.hasExposedWall(this.state, this.config.map, hex);
            if (exposed) this.exposedWalls.add(hex.id);
            if (!exposed && (hex.owner === 'neutral' || hex.building === ZCBuildingType.None || hex.hp <= 0 || hex.wallHp > 0)) continue;
            this.targetHexes.push(hex);
            if (hex.owner === 'neutral') continue;
            for (const [owner, bucket] of this.candidateHexesByOwner) {
                if (owner !== hex.owner) bucket.push(hex);
            }
        }
    }

    private broadcastStructureGuardAggro(attacker: IZCStructureDamageSource, defenderOwner: ZCOwner | 'neutral', hexId: number): void {
        if (!attacker || attacker.id === undefined || defenderOwner === 'neutral' || attacker.owner === defenderOwner) return;
        const attackerUnit = this.units.byId.get(attacker.id);
        if (!attackerUnit || attackerUnit.battleState === ZCUnitBattleState.Dead || attackerUnit.hp <= 0) return;
        const center = this.hexCenter(hexId);
        if (!center || typeof center.x !== 'number' || typeof center.y !== 'number') return;
        const GUARD_RADIUS_SQ = 150 * 150; // 约 1.5 格守家求援半径
        for (const unit of this.state.units) {
            if (unit.owner !== defenderOwner || unit.captain || unit.battleState === ZCUnitBattleState.Dead || unit.hp <= 0) continue;
            // 若当前正在与目标贴身肉搏交战（普攻前摇或等待），不打断既有决斗
            const inCombat = (unit.battleState === ZCUnitBattleState.Attack || unit.battleState === ZCUnitBattleState.WaitAttack)
                && this.unitTargeting.isInAttackRange(unit);
            if (inCombat) continue;
            const distSq = (unit.freeX - center.x) ** 2 + (unit.freeY - center.y) ** 2;
            if (distSq > GUARD_RADIUS_SQ) continue;
            // 写入守家求援仇恨
            unit.hatredUnitId = attacker.id;
            unit.hatredUntil = this.state.elapsedSeconds + (this.rules.hatredSeconds ?? HATRED_SECONDS);
            // 若当前目标不是该攻击者，打破锁定重新索敌
            if (unit.targetUnitId !== attacker.id) {
                this.unitTargeting.acquire(unit);
                if (this.unitTargeting.current(unit)) {
                    ZCCombatSystem.switchState(unit, this.unitTargeting.isInAttackRange(unit) ? ZCUnitBattleState.Idle : ZCUnitBattleState.Move);
                }
            }
        }
    }

    private damageWall(unit: IZCStructureDamageSource, wall: ZCHexState, damage: number, isExposed = this.hasExposedWall(wall)): void {
        const center = this.hexCenter(wall.id);
        const owner = wall.owner;
        const skills = owner === 'neutral' ? undefined : this.config.ownerWallSkills?.[owner];
        const result = ZCDamageResolutionSystem.damageWall(
            wall, damage, unit, isExposed, center, this.damageResolutionContext, skills, this.state);
        if (!result) return;
        this.broadcastStructureGuardAggro(unit, wall.owner, wall.id);
        this.creditCardDamage(unit.id, result.applied);
        // 同 `damageBuilding`：飘字按完整命中伤害，扣血/统计按实际值。
        const floatText = this.pushFloatText({ kind: ZCCombatFloatTextKind.Damage, owner: unit.owner, value: result.damageBeforeHpCap,
            appliedDamage: result.applied,
            x: center.x, y: center.y, durationSeconds: this.rules.floatTextDamageSeconds ?? FLOAT_TEXT_DAMAGE_SECONDS });
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][飘字]', {
                sourceId: unit.id, targetKind: ZCCombatTargetKind.Wall, targetId: wall.id, incomingDamage: damage, applied: result.applied,
                floatTextId: floatText?.id, kind: floatText?.kind, value: floatText?.value ?? null,
            });
        }
        //  城墙受击特效：与飘字同一坐标（格心），职业取攻击方。
        this.pushStructureHitFx(unit.id, wall.owner, result.applied, center, ZCCombatTargetKind.Wall);
        if (!result.killed) return;
        this.invalidateTerrain();
        if (skills?.burstDamage === undefined || wall.wallBurstDone) return;
        wall.wallBurstDone = true;
        if (skills.burstDamage <= 0) return;
        for (const target of this.unitsInRadius(wall.id, skills.burstRadius)) {
            if (target.owner !== owner) this.damageUnit(target, skills.burstDamage, { owner, kind: ZCDamageSourceKind.Building });
        }
    }

    /**
     * 这一格是不是「已苏醒、还没被拆掉的野怪」。
     * 只服务点击路由：是野怪就转成 `toggleMonsterFocus`，不再走翻地/选点。
     * 能不能真的集火（解锁 + 冷却）仍由 `toggleMonsterFocus` 判。
    */
    isMonsterFocusHex(hexId: number): boolean {
        const hex = this.state.hexes[hexId];
        return hex !== undefined && isZCAwakeMonster(hex);
    }

    toggleMonsterFocus(hexId: number, owner: ZCOwner = ZCOwner.Player): boolean {
        return this.toggleMonsterFocusResult(hexId, owner).ok;
    }

    /**
     * 集火切换的带原因版本。三种结局分别对应 `reason`（被拦）/ `kind = started` / `kind = cancelled`；
     * 两者都为 null 表示这一下什么都不该发生，控制器据此不弹提示。
     * `kind` 靠切换前 `focusOwners` 里有没有本方判断，不看返回值。
    */
    toggleMonsterFocusResult(hexId: number, owner: ZCOwner = ZCOwner.Player): IZCMonsterFocusToggleResult {
        const idle: IZCMonsterFocusToggleResult = { ok: false, kind: null, reason: null };
        const hex = this.state.hexes[hexId];
        if (this.state.status !== ZCGameStatus.Playing || !this.activeOwners.includes(owner) || !hex) return idle;
        const wasFocused = hex.neutralFeature?.focusOwners?.includes(owner) === true;
        const reason = this.neutralFeatures.focusBlockReason(this.state, hex, owner);
        if (reason !== null) return { ok: false, kind: null, reason };
        if (!this.neutralFeatures.toggleFocus(this.state, hex, owner)) return idle;
        for (const unit of this.state.units) {
            if (unit.owner === owner && this.unitTargeting.refreshPriorityTarget(unit)) {
                ZCCombatSystem.switchState(unit, ZCUnitBattleState.Target);
            }
        }
        return { ok: true, kind: wasFocused ? ZCMonsterFocusToggleKind.Cancelled : ZCMonsterFocusToggleKind.Started, reason: null };
    }

    private damageBuilding(unit: IZCStructureDamageSource, building: ZCHexState, damage: number): void {
        if (isZCAwakeMonster(building)) {
            if (!Number.isFinite(damage) || damage <= 0) return;
            const feature = building.neutralFeature;
            if (unit.id !== undefined && this.units.byId.has(unit.id)) {
                feature.retaliationUnitIds ??= [];
                if (!feature.retaliationUnitIds.includes(unit.id)) feature.retaliationUnitIds.push(unit.id);
            }
            delete feature.disengagedAt;
            feature.regenUpdatedAt = this.state.elapsedSeconds;
            const applied = Math.min(damage, building.hp);
            building.hp = Math.max(0, building.hp - damage);
            this.creditCardDamage(unit.id, applied);
            if (building.hp === 0) {
                const center = this.hexCenter(building.id);
                const item = neutralResourceItemOf(building.neutralResourceId);
                const card = findCatalogCard(item.feature.resId);
                const definition = this.unitDefinition(card.unitId);
                feature.claimed = true;
                building.neutralResourceId = null;
                feature.focusOwners = [];
                feature.retaliationUnitIds = [];
                feature.targetUnitId = null;
                delete feature.monsterFacing;
                delete feature.attackStartedAt;
                delete feature.attackTargetUnitId;
                delete feature.disengagedAt;
                delete feature.regenUpdatedAt;
                //  野怪「先溶解、再重生」：这一拍 `neutralResourceId`
                //  刚被清空，格内骨骼当场消失 —— 由模型专门报一条通知，渲染层在野怪原地
                //  补一团死亡特效（沿用单位那张【死亡特效】），否则就是「东西凭空没了」。
 //   必须在 `neutralResourceId = null` 之后、`spawnUnit` 之前的同一个位置推，
                //  顺序反了也看不出来，但通知的语义是「这一格刚空出来」。
                this.presentation.pushMonsterDeath(building.id);
                //  收服后在本方的主城出生，主城没了退兵营、再退己方占据格、最后原地
                //  （`zcReinforcementSpawnHexOf` 的四级兜底，产品口径见那里的注释）。
                const spawnHexId = zcReinforcementSpawnHexOf(
                    this.state.hexes, unit.owner, building.id, center.x, center.y,
                    hex => this.hexCenter(hex.id));
                const reinforcement = this.spawnUnit(unit.owner, card, 1, spawnHexId, true);
                if (reinforcement) {
                    reinforcement.neutralReinforcement = true;
                    reinforcement.inheritedStats = { attack: definition.attack * item.feature.reviveRate,
                        maxHp: definition.maxHp * item.feature.reviveRate, moveSpeed: definition.moveSpeed,
                        attackInterval: definition.attackInterval, attackRange: definition.attackRange, bodyRadius: definition.bodyRadius };
                    reinforcement.hp = reinforcement.maxHp = definition.maxHp * item.feature.reviveRate;
                    reinforcement.nextAttackAt = this.state.elapsedSeconds + definition.attackInterval;
                    //  只有「原地重生」这一档才把落点钉回野怪正中心（原来一直这么干，于是
                    //  主城 / 兵营那一档会被它拽回野怪脚下 —— `spawnUnit` 按出生格算的
                    //  半个格距偏移全部作废）。其余档保留 `spawnUnit` 给的偏移。
                    if (spawnHexId === building.id) {
                        reinforcement.freeX = center.x;
                        reinforcement.freeY = center.y;
                    }
                }
                this.pushCardReveal({ owner: unit.owner, hexId: building.id, cardId: card.id,
                    building: ZCBuildingType.Barracks, tier: 4, cardName: card.name, unitId: card.unitId,
                    luckText: '', monsterClaim: true });
                this.grantGold(unit.owner, this.rules.killUnitGoldReward, center.x, center.y, FLOAT_TEXT_GOLD_SECONDS);
                this.tileStatesDirty = true;
                this.invalidateTerrain();
            }
            return;
        }
        if (building.building === ZCBuildingType.None || building.hp <= 0) return;
        const summonsDefenceBoss = this.pveDefence && building.owner === ZCOwner.Enemy
            && building.id === this.homeId(ZCOwner.Enemy) && building.building === ZCBuildingType.Hq;
        const defender = building.owner;
        const result = ZCDamageResolutionSystem.damageBuilding(
            this.state, building, damage, unit, this.damageResolutionContext);
        if (!result) return;
        this.broadcastStructureGuardAggro(unit, defender, building.id);
        const center = this.hexCenter(building.id);
        this.creditCardDamage(unit.id, result.applied);
        // 飘字显示「完整命中伤害」（`damageBeforeHpCap`），统计与吸血走实际扣血（`applied`）——
        // 击杀那一下如果按实际扣血显示，玩家会看到「打了 60、只跳 20」。
        const floatText = this.pushFloatText({ kind: ZCCombatFloatTextKind.Damage, owner: unit.owner, value: result.damageBeforeHpCap,
            appliedDamage: result.applied,
            x: center.x, y: center.y, durationSeconds: this.rules.floatTextDamageSeconds ?? FLOAT_TEXT_DAMAGE_SECONDS });
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][飘字]', {
                sourceId: unit.id, targetKind: ZCCombatTargetKind.Building, targetId: building.id, incomingDamage: damage, applied: result.applied,
                floatTextId: floatText?.id, kind: floatText?.kind, value: floatText?.value ?? null,
            });
        }
        //  建筑受击特效：锚点仍是格心，视图按 `surface = 'building'` 抬到建筑图中心
        //  （`ZCGameHex.prefab` 的 `BuildingIcon` 在 +15.65px）——需求。
        //  `defender` 必须在伤害结算之前抓（拆掉那一拍 `building.owner` 已被改成攻方）。
        this.pushStructureHitFx(unit.id, defender, result.applied, center, ZCCombatTargetKind.Building);
        if (!result.killed) return;
        if (defender !== 'neutral') this.captainSystem.onBuildingDestroyed(this.state, defender, building.id);
        if (summonsDefenceBoss) this.spawnDueDefenceWaves(true);
        if (!this.pveDefence && this.developedCount(unit.owner) === 0) building.owner = 'neutral';
        if (!this.pveDefence && defender !== 'neutral' && this.developedCount(defender) === 0) {
            // 这一拍就是「该席位死透了」：记下先后（结算统计面板并列时用），再做空地解除归属。
            this.recordDefeat(defender);
            // 最后一座建筑消失后，未被攻方占领的空地解除归属；废墟保留废墟状态。
            for (const hex of this.state.hexes) {
                if (hex.owner === defender) {
                    hex.owner = 'neutral';
                    this.territoryCountsReady = false;
                    hex.developmentResolved = false;
                }
                if (hex.captureOwner === defender) {
                    hex.captureOwner = null;
                    hex.captureSeconds = 0;
                }
            }
        }
        this.tileStatesDirty = true;
        this.invalidateTerrain();
        // 建筑已转废墟 —— 快照里从这一帧起只剩 `state === 'ruins'`，「刚被拆掉」这件事
        // 只有这里知道。发一条通知让渲染层补白烟雾爆炸（坐标由渲染层按格心算）。
        this.presentation.pushBuildingDestruction(building.id);
        this.grantGold(unit.owner, this.rules.destroyBuildingGoldReward,
            center.x, center.y, FLOAT_TEXT_GOLD_SECONDS);
        this.refreshTileStates();
    }

    private runEnemyAI(): void {
        for (const owner of this.activeOwners.slice(1)) {
            if (this.developedCount(owner) === 0) continue;
            const targetHome = this.goalHomeId(owner, this.homeId(owner));
            const ownerGold = this.goldOf(owner);
            const towerChoices = this.state.hexes
                .filter((hex) => this.canBuildTowerFor(owner, hex.id))
                .map((hex) => ({ hex, cost: neutralResourceItemOf(hex.neutralResourceId)?.towerCost ?? 0 }))
                .filter((item) => item.cost <= ownerGold)
                .sort((a, b) => a.cost - b.cost
                    || this.geometry.distance(a.hex.id, targetHome) - this.geometry.distance(b.hex.id, targetHome));
            if (towerChoices.length && this.buildTowerHex(towerChoices[0].hex.id, owner).ok) continue;
            const choices = this.state.hexes
                // 每个 AI 都独立吃中立格、独立花自己的金币。
                .filter((hex) => this.canDevelopFor(owner, hex.id))
                .filter((hex) => hex.developmentCost <= this.goldOf(owner))
                .sort((a, b) => a.developmentCost - b.developmentCost
                    || this.geometry.distance(a.id, targetHome) - this.geometry.distance(b.id, targetHome));
            if (!choices.length) continue;
            const affordableTop = choices.slice(0, Math.min(4, choices.length));
            const choice = affordableTop[Math.floor(this.random() * affordableTop.length)];
            this.setGold(owner, this.goldOf(owner) - choice.developmentCost);
            const artifact = this.aiArtifactFor(owner);
            if (artifact) ZCArtifactSystem.chargeFromDevelopment(this.aiArtifactState(owner), artifact);
            this.developFor(owner, choice);
        }
    }

    /** 选点结束、正式模型建立后记录各方最终出生格；重复通知不重复入队。*/
    recordSpawnSelection(): void {
        for (const owner of this.activeOwners) {
            if (this.frameEvents.some((event) => event.op === FRAME_OP_SPAWN && event.owner === owner)) continue;
            this.pushFrameEvent(owner, FRAME_OP_SPAWN, [this.homeId(owner)]);
        }
    }

    /**
     * 记一条战斗帧事件（随 `CmdFinishBattleReqMsg.commands` 上报）。
     * `op`：1=翻格、2=释放技能、4=出生点；`params` 带格子 id 或技能位置。
     * `frameId` 沿用毫秒时间戳，保留操作方 owner，结算时映射到战斗单元 id。
    */
    private pushFrameEvent(owner: ZCOwner, op: number, params: number[]): void {
        this.frameEvents.push({ frameId: Math.round(this.state.elapsedSeconds * 1000), owner, op, params });
    }

    private commitHexDevelopment(hexId: number, hasBuilding: boolean, activationRank: number): void {
        this.territoryCountsReady = false;
        this.tileStatesDirty = true;
        this.invalidateTerrain();
        this.pushHexActivation(hexId, hasBuilding, activationRank);
    }

    /**
     * 玩家点地块开垦。返回值比通用结果多一个 `cardRarity`，供表现层按品阶挑音效。
    */
    private developFor(owner: ZCOwner, hex: ZCHexState): ZCDevelopResult {
        this.pushFrameEvent(owner, FRAME_OP_DEVELOP, [hex.id]);
        const forced = owner === ZCOwner.Player ? this.debugDraw : null;
        const result = ZCDevelopmentSystem.develop(
            this.state, owner, hex, this.deckFor(owner), this.config, this.random, this.developmentContext, forced?.card ?? null);
        // 开发/领地的归属和邻接资源领取都会改 owner，缓存交给 refreshTileStates 统一失效。
        if (forced && result.card === forced.card && result.building) {
            forced.remaining -= 1;
            if (forced.remaining === 0) this.debugDraw = null;
        }
        // 收场表现属于「开发这件事本身」，与抽到什么无关：
        // 全类型随机格（问号，25 费）的 `empty` 权重是 0.7 ⇒ 七成是空手。
        // 把 `pushHexActivation` 留在 `!result.card` / `!result.building` 两个 return
        // 之后，这些格子点下去既不收场也不出卡，观感就是「点了没反应」。
        // 口径：`develop` 一旦置真 `developmentResolved`（这次开发真的落地了）就必须播。
        // `hasCardReveal` 决定收场段之后怎么接 —— 没有卡牌时视图把「整格隐藏」换成原地缩回来
        // （隐藏段是给卡牌独占视线的，没卡牌就会露出棋盘底）。
        // 脉冲染色跟着「抽到的卡」走：没抽到卡时传 0（视图按绿处理）。
        //  抽到卡但建不上（`!result.building`）时仍有品阶 —— 用户要的是「对应获得的卡牌品阶」，
        // 与 `hasCardReveal`（有没有卡牌揭示）不是同一个判据。
        this.commitHexDevelopment(hex.id, result.building !== null, result.card ? rarityRank(result.card.rarity) : 0);
        if (!result.card) {
            this.refreshTileStates();
            return this.success();
        }
        const card = result.card;
        if (!result.building) {
            this.refreshTileStates();
            // 抽到了卡但落不了地（该格建不上）：仍算「抽到这张」，音效按品阶走。
            return { ok: true, cardRarity: card.rarity };
        }
        const building = result.building;
        const tier = result.tier;
        const randomTile = result.tileType === ZCPvpTileType.AllRandom;
        this.pushCardReveal({
            owner,
            hexId: hex.id,
            cardId: card.id,
            building,
            tier,
            cardName: card.name,
            unitId: card.unitId ?? null,
            luckText: randomTile ? luckTextOfTier(tier) : '',
            randomTile,
        });
        this.refreshTileStates();
        // 首批兵推到「翻面段」播完再出（见 `deferredBarracksSpawns`）。
        if (hex.constructionRemainingSeconds <= 0) this.scheduleFirstBarracksUnit(hex.id);
        return { ok: true, message: `抽到${rarityDisplayName(card.rarity)}卡【${card.name}】`, cardRarity: card.rarity };
    }

    private spawnFirstBarracksUnit(hex: ZCHexState): void {
        ZCEconomySystem.spawnFirstBarracksUnit(hex, this.economyContext);
    }

    /**
     * 开格后的兵营首批兵：推迟到点击动画播完再生成，锚 `ZC_CARD_START_SECONDS`。
     * 卡牌与地块可靠 `startedAt` 先不可见，单位是实体只能推迟生成。
     * 开格即完工推迟整段，建造中建成只推迟剩余那段，算出 0 立即出兵。
    */
    private scheduleFirstBarracksUnit(hexId: number): void {
        const remaining = this.remainingHexPresentationSeconds(hexId);
        if (remaining <= 0) {
            this.spawnFirstBarracksUnit(this.state.hexes[hexId]);
            return;
        }
        this.deferredBarracksSpawns.push({
            atSeconds: this.state.elapsedSeconds + remaining,
            hexId,
        });
    }

    /** 本格激活的点击动画（脉冲 ∥ 缩没）还剩多少秒（不在激活期 / 已播完 ⇒ 0）。*/
    private remainingHexPresentationSeconds(hexId: number): number {
        const activation = this.activationOf(hexId);
        if (!activation) return 0;
        return Math.max(0, activation.startedAt + ZC_CARD_START_SECONDS - this.state.elapsedSeconds);
    }

    /**
     * 到点生成延迟的兵营首批兵。生成前不额外校验：
     * `ZCEconomySystem.spawnFirstBarracksUnit` 已自查（还是兵营 / 非中立 / 还配着兵 / 在运行）。
     * 队列通常为空，空则直接返回、不分配。
    */
    private flushDeferredBarracksSpawns(): void {
        if (!this.deferredBarracksSpawns.length) return;
        const now = this.state.elapsedSeconds;
        const pending: Array<{ atSeconds: number; hexId: number }> = [];
        for (const spawn of this.deferredBarracksSpawns) {
            if (now + 1e-9 < spawn.atSeconds) pending.push(spawn);
            else this.spawnFirstBarracksUnit(this.state.hexes[spawn.hexId]);
        }
        this.deferredBarracksSpawns.length = 0;
        for (const spawn of pending) this.deferredBarracksSpawns.push(spawn);
    }

    /** 生成一个单位；拆城触发的末波 Boss 可越过兵力上限，避免跳波后 Boss 被吞掉。*/
    private spawnCaptain(owner: ZCOwner, hq: ZCHexState): void {
        if (!this.canSpawnCaptain(owner) || !this.captainUnitId) return;
        const unit = this.spawnUnit(owner, { id: this.captainUnitId, unitId: this.captainUnitId }, hq.tier, hq.id, true);
        if (!unit) return;
        const { x, y } = this.hexCenter(hq.id);
        const { attackProfile } = this.effectiveUnitDefinition(unit);
        ZCSummonSystem.pushSummonSpawnFx(this.state, {
            owner, masterId: unit.id, x, y, skillId: attackProfile.skillId, skillName: '',
        });
    }

    private spawnUnit(
        owner: ZCOwner,
        card: Pick<ZCDeckCard, 'id' | 'unitId'>,
        tier: number,
        hexId: number,
        ignoreUnitCap = false,
        lineUpAlongGoal = false,
        lineUpIndex = 0,
        lineUpCount = 1,
    ): ZCUnitState | null {
        if (!card.unitId || (!ignoreUnitCap && this.unitCount(owner) >= this.rules.unitCapPerSide)) return null;
        const definition = this.effectiveUnitDefinitionFor(owner, card.unitId);
        const spawnCenter = this.hexCenter(hexId);
        // 落点：离兵营中心约半个格距 —— 新兵不会和兵营图标叠在一起。
        // 塔防出怪（`lineUpAlongGoal`）两列错位队列行进：整波怪在「主城 → 目标主城」主轴两侧
        // 呈左右交替错位（±9px 并附带 ±1.5px 微小抖动），避免单点重叠造成残影，同时保持两列队列前行。
 //  随机值照抽不误（下面的 `random()`），否则随机流一变，抽卡 / 技能全都不是同一个种子了。
        const spawnAngle = this.random() * Math.PI * 2;
        const facing = this.facingTowardGoal(owner, hexId);
        let spawnX: number;
        let spawnY: number;
        if (lineUpAlongGoal) {
            const forwardX = Math.cos(facing);
            const forwardY = Math.sin(facing);
            const lateralX = -forwardY;
            const lateralY = forwardX;
            let lateral = 0;
            if (lineUpCount > 1) {
                // 两列错位：偶数只在左侧（-1），奇数只在右侧（+1），基础偏移 9px，附带微小抖动
                const side = lineUpIndex % 2 === 0 ? -1 : 1;
                const jitter = Math.sin(spawnAngle) * 1.5;
                lateral = side * 9 + jitter;
            }
            spawnX = spawnCenter.x + forwardX * SPAWN_OFFSET_RADIUS + lateralX * lateral;
            spawnY = spawnCenter.y + forwardY * SPAWN_OFFSET_RADIUS + lateralY * lateral;
        } else {
            spawnX = spawnCenter.x + Math.cos(spawnAngle) * SPAWN_OFFSET_RADIUS;
            spawnY = spawnCenter.y + Math.sin(spawnAngle) * SPAWN_OFFSET_RADIUS;
        }
        const bonuses = this.bonusesFor(owner);
        const tierMultiplier = 1 + (tier - 1) * this.rules.unitHpPerTier;
        const maxHp = Math.max(1, Math.round(definition.maxHp * bonuses.unitHpMultiplier * tierMultiplier));
        // nextUnitId 理论上严格递增；若异常重复则自动顺延，避免整局崩在 register 上。
        while (this.units.byId.has(this.state.nextUnitId)) this.state.nextUnitId += 1;
        const unit: ZCUnitState = {
            id: this.state.nextUnitId,
            owner,
            unitId: card.unitId,
            cardId: card.id,
            tier,
            sourceHexId: hexId,
            targetHexId: null,
            progress: 0,
            hp: maxHp,
            maxHp,
            attackMultiplier: 1,
            shield: 0,
            battleState: ZCUnitBattleState.Born,
            stateTime: 0,
            targetUnitId: null,
            targetWallHexId: null,
            targetBuildingHexId: null,
            nextAttackAt: this.state.elapsedSeconds + definition.attackInterval,
            waitUntil: 0,
            attackHitDone: false,
            hatredUnitId: null,
            hatredUntil: 0,
            facingRadians: facing,
            deathRemoveAt: 0,
            marchAngle: null,
            freeX: spawnX,
            freeY: spawnY,
            completedAttackCount: 0,
        };
        if (definition.captain) {
            unit.captain = true;
            unit.captainPhase = 'patrol';
            unit.captainAnchorHexId = hexId;
        }
        this.units.register(unit);
        this.state.units.push(unit);
        this.rememberUnitCard(unit);
        //  诊断6.：追踪导弹单位是否真的上场了。
        if (zcIsMissileWatchUnit(unit.unitId)) {
            missileLog('模型', `镭射飞龙上场：#${unit.id} owner=${unit.owner} hp=${maxHp}`
                + ` 位置=(${spawnX.toFixed(1)},${spawnY.toFixed(1)}) t=${this.state.elapsedSeconds.toFixed(1)}s`);
        }
        // 同上：单位出生不是协议里的「操作」（这里原本误报成 op=1=翻格，params 也不是格子 id）。
        this.state.nextUnitId += 1;
        return unit;
    }

    private flushPendingSummons(): void {
        ZCSummonSystem.flushPendingSummons(this.summonContext);
    }

    private syncSummons(): void {
        ZCSummonSystem.syncSummons(this.summonContext);
    }

    private cloneGateUnit(source: ZCUnitState): ZCUnitState | void {
        return ZCSummonSystem.cloneGateUnit(source, this.summonContext);
    }

    /** 到配置时间或已出怪物全部被击退时，在敌方主城生成下一波；首波只按时间。*/
    private spawnDueDefenceWaves(forceLastWave = false): void {
        this.defenceWaveSystem.spawnDueWaves(this.pveDefence, this.defenceContext, forceLastWave);
    }

    private cardById(owner: ZCOwner, id: string): ZCDeckCard | undefined {
        return this.cards[owner].get(id) ?? (owner === ZCOwner.Player ? this.debugCards.get(id) : undefined);
    }

    private unitDefinition(id: string): ZCUnitDefinition {
        const definition = this.definitions.get(id);
        if (!definition) throw new Error(`本局单位配置不存在：${id}`);
        return definition;
    }

    private effectiveUnitDefinition(unit: ZCUnitState): ZCUnitDefinition {
        const artifactActive = !unit.captain && this.state.aiArtifacts?.[unit.owner]?.effectUntil > this.state.elapsedSeconds;
        const artifact = artifactActive ? this.aiArtifactFor(unit.owner) : undefined;
        const revision = this.statusSystem.revisionOf(String(unit.id));
        const cached = this.effectiveCache.get(unit.id);
        if (cached
            && cached.revision === revision
            && cached.artifact === artifact
            && cached.gateSize === unit.gateSize
            && cached.gateScale === unit.gateScale
            && cached.gateMove === unit.gateMoveMultiplier
            && cached.gateAttackSpeed === unit.gateAttackSpeedMultiplier
            && cached.gateDamage === unit.gateDamageMultiplier
            && ZCGameModel.sameInheritedStats(cached.inherited, unit.inheritedStats)) {
            return cached.def;
        }
        const definition = unit.neutralReinforcement ? this.unitDefinition(unit.unitId)
            : this.effectiveUnitDefinitionFor(unit.owner, unit.unitId);
        const original = unit.inheritedStats ? { ...definition, ...unit.inheritedStats } : definition;
        //  羁绊的射程 / 攻速与生命、攻击一样整局固定（卡组不变），并入 base 后照常走状态系统与缓存。
        const bonds = unit.neutralReinforcement ? null : this.bonusesFor(unit.owner);
        const bondRange = bonds?.unitRangeMultiplier ?? 1;
        const bondAttackSpeed = bonds?.attackSpeedMultiplier ?? 1;
        const base = unit.gateSize ? {
            ...original,
            moveSpeed: original.moveSpeed * (unit.gateMoveMultiplier ?? 1),
            attackInterval: original.attackInterval / ((unit.gateAttackSpeedMultiplier ?? 1) * bondAttackSpeed),
            attack: original.attack * (unit.gateDamageMultiplier ?? 1),
            attackRange: original.attackRange * bondRange,
            prefabSize: original.prefabSize * (unit.gateScale ?? 1),
        } : {
            ...original,
            attackInterval: original.attackInterval / bondAttackSpeed,
            attackRange: original.attackRange * bondRange,
        };
        const modCount = this.statusSystem.statModsCountOf(String(unit.id));
        let def: ZCUnitDefinition;
        if (!modCount) {
            def = base;
        } else {
            const mods = this.statusSystem.statModsOf(String(unit.id));
            const attackDuration = base.attackDuration;
            def = {
                ...base,
                attack: Math.max(0, (base.attack + (mods.attackFlat ?? 0)) * Math.max(0, 1 + (mods.attackPct ?? 0) / 100)),
                maxHp: Math.max(1, base.maxHp * Math.max(0.01, 1 + (mods.maxHpPct ?? 0) / 100)),
                moveSpeed: Math.max(0, base.moveSpeed * Math.max(0, 1 + (mods.moveSpeedPct ?? 0) / 100)),
                attackRange: Math.max(0, base.attackRange * Math.max(0, 1 + (mods.attackRangePct ?? 0) / 100)),
                attackInterval: Math.max(0.01, base.attackInterval * Math.max(0.01, 1 - (mods.attackIntervalPct ?? 0) / 100)),
                attackHitTime: Math.min(attackDuration, base.attackHitTime),
            };
        }
        if (artifact?.effectType === ZCArtifactEffectType.Attack) {
            def = { ...def, attack: def.attack * (1 + artifact.effectValue) };
        } else if (artifact?.effectType === ZCArtifactEffectType.MoveSpeed) {
            def = {
                ...def,
                moveSpeed: def.moveSpeed * (1 + artifact.effectValue),
            };
        }
        this.effectiveCache.set(unit.id, {
            artifact,
            revision,
            inherited: unit.inheritedStats,
            gateSize: unit.gateSize,
            gateScale: unit.gateScale,
            gateMove: unit.gateMoveMultiplier,
            gateAttackSpeed: unit.gateAttackSpeedMultiplier,
            gateDamage: unit.gateDamageMultiplier,
            def,
        });
        return def;
    }

    private static sameInheritedStats(
        left: ZCUnitState['inheritedStats'],
        right: ZCUnitState['inheritedStats'],
    ): boolean {
        if (left === right) return true;
        if (!left || !right) return false;
        return left.attack === right.attack
            && left.moveSpeed === right.moveSpeed
            && left.attackInterval === right.attackInterval
            && left.attackRange === right.attackRange
            && left.bodyRadius === right.bodyRadius
            && left.maxHp === right.maxHp;
    }

    private effectiveUnitDefinitionFor(owner: ZCOwner, id: string): ZCUnitDefinition {
        const definition = this.effectiveDefinitions[owner].get(id);
        if (!definition) throw new Error(`本局单位有效属性不存在：${owner}:${id}`);
        return definition;
    }

    private removeDeadUnits(): void {
        let write = 0;
        for (const unit of this.state.units) {
            if (unit.battleState === ZCUnitBattleState.Dead && unit.deathRemoveAt <= this.state.elapsedSeconds) {
                this.units.remove(unit);
                this.statusSystem.removeAll(String(unit.id));
                this.effectiveCache.delete(unit.id);
                this.unitTargeting.removeUnit(unit.id);
            } else {
                this.state.units[write++] = unit;
            }
        }
        this.state.units.length = write;
        if (this.statusSystem.isDirty() || this.state.statusEffects == null) {
            this.state.statusEffects = this.statusSystem.exportSnapshot();
        }
    }

    private moveUnitToHex(unit: ZCUnitState, hexId: number): void {
        this.units.move(unit, hexId);
    }

    private bonusesFor(owner: ZCOwner): ZCDeckBonuses {
        return this.deckBonuses[owner];
    }

    private deckFor(owner: ZCOwner): readonly ZCDeckCard[] {
        return this.config.ownerDecks?.[owner]
            ?? (owner === ZCOwner.Player ? this.config.playerDeck : this.config.enemyDeck);
    }

    private homeId(owner: ZCOwner): number {
        const index = ZC_OWNER_ORDER.indexOf(owner);
        return this.config.map.homes?.[index]
            ?? (owner === ZCOwner.Player ? this.config.map.playerHomeId : this.config.map.enemyHomeId);
    }

    private goldOf(owner: ZCOwner): number {
        if (owner === ZCOwner.Player) return this.state.playerGold;
        if (owner === ZCOwner.Enemy) return this.state.enemyGold;
        return this.state.goldByOwner?.[owner] ?? 0;
    }

    private setGold(owner: ZCOwner, value: number): void {
        const normalized = Math.max(0, value);
        if (!this.state.goldByOwner) {
            this.state.goldByOwner = { player: this.state.playerGold, enemy: this.state.enemyGold, enemy2: 0, enemy3: 0 };
        }
        this.state.goldByOwner[owner] = normalized;
        if (owner === ZCOwner.Player) this.state.playerGold = normalized;
        else if (owner === ZCOwner.Enemy) this.state.enemyGold = normalized;
    }

    /** 从当前位置选择最近的仍在局内的敌方主城，供 3/4 人单位自由行军。*/
    private goalHomeId(owner: ZCOwner, fromHexId: number): number {
        const candidates = this.activeOwners
            .filter((candidate) => candidate !== owner && this.developedCount(candidate) > 0)
            .map((candidate) => this.homeId(candidate))
            .filter((id) => id >= 0);
        if (!candidates.length) return this.homeId(owner);
        return candidates.sort((a, b) => this.geometry.distance(fromHexId, a) - this.geometry.distance(fromHexId, b) || a - b)[0];
    }

    private facingTowardGoal(owner: ZCOwner, fromHexId: number): number {
        const from = this.config.map.hexes[fromHexId];
        const goal = this.config.map.hexes[this.goalHomeId(owner, fromHexId)];
        return goal ? Math.atan2(goal.y - from.y, goal.x - from.x) : (owner === ZCOwner.Player ? Math.PI / 2 : -Math.PI / 2);
    }

    private chargeArtifactFromDevelopment(): void {
        ZCArtifactSystem.chargeFromDevelopment(this.state, this.rules);
    }

    private refreshTileStates(): void {
        if (!this.tileStatesDirty) return;
        this.tileStatesDirty = false;
        this.claimAdjacentNeutralResources();
        // 领取形成的新锚点应在同一次刷新中开放相邻空地。
        ZCTileSystem.refresh(this.state, this.config.map);
        // 邻接资源领取可能改多格 owner，统一在这里失效一次。
        this.territoryCountsReady = false;
    }

    private claimAdjacentNeutralResources(): void {
        this.neutralFeatures.claim(this.state);
        ZCDevelopmentSystem.claimAdjacentNeutralResources(
            this.state, this.config.map, this.activeOwners, this.developmentContext, (hexId, itemId) => {
                this.tileStatesDirty = true;
                this.invalidateTerrain();
                // 金矿 / 兵营「被开发」：这两类资源领取后原地立起一座建筑，走「建筑被开发」的
                // 点击动画（脉冲 ∥ 缩没、无卡牌），与「开出一块地」同一种观感。
                if (isZCNeutralResourceBuilding(neutralResourceItemOf(itemId))) {
                    this.pushHexActivation(hexId, false, 0);
                }
            });
    }

    /**
     * 中立资源奖励入袋的表现入口：金矿/兵营播建筑激活，宝箱/金币入队金币飞行，
     * 神器充能入队神器飞行，兵团直接产兵。无实际入账不入队，避免空特效。
    */
    private pushNeutralReward(hexId: number, itemId: number, owner: ZCOwner,
        item: IZCNeutralResourceItem): void {
        if (isZCNeutralResourceBuilding(item)) return;
        if (item.gold <= 0 && item.artifactCharge <= 0) return;
        this.presentation.pushNeutralReward({
            now: this.state.elapsedSeconds,
            hexId,
            itemId,
            owner,
            gold: item.gold,
            artifactCharge: item.artifactCharge,
        });
    }

    /** 记一次「该席位被清空」；同一席位只记首次（拆掉最后一座已开发建筑那一拍）。*/
    private recordDefeat(owner: ZCOwner): void {
        if (this.defeatOrder.indexOf(owner) >= 0) return;
        this.defeatOrder.push(owner);
    }

    private checkOutcome(): void {
        const result = ZCOutcomeSystem.checkOutcome(
            this.state, this.outcomeContext, this.defenceWaveSystem.nextWaveIndex, this.defenceBossState());
        if (result) this.finish(result.status, result.reason, result.winner);
    }

    private finish(status: Exclude<ZCGameStatus, 'playing'>, reason: string, winner: ZCOwner | null): void {
        this.state.status = status;
        this.state.resultReason = reason;
        this.matchWinner = winner;
    }

    /** 本局胜方（`draw` / 未定 = `null`）。结算扫场用它上色，见 `matchWinner` 的说明。*/
    get winner(): ZCOwner | null {
        return this.matchWinner;
    }

    /**
     * 金矿每次产金数量。服务端只下发等级（`ownerBuildingLevels[owner].mine`），
     * 数量按 `mineLevelUp.digGoldNum` 查；等级缺失 / 表缺级 / 预览没装表回落卡表 `buildDigGoldNum`。
    */
    private mineIncomeAmount(owner: ZCOwner, card: ZCDeckCard): number {
        const level = this.config.ownerBuildingLevels?.[owner]?.mine;
        if (level === undefined) {
            this.logMineIncome(owner, card, 'none', undefined, '服务端没下发等级');
            return card.buildDigGoldNum ?? 0;
        }
        const amount = this.config.mineIncomes?.[card.id]?.[String(level)];
        if (amount === undefined) {
            this.logMineIncome(owner, card, String(level), undefined, '表里没这一级，回落卡表');
            return card.buildDigGoldNum ?? 0;
        }
        this.logMineIncome(owner, card, String(level), amount, '按服务端等级查表');
        return amount;
    }

    private logMineIncome(
        owner: ZCOwner, card: ZCDeckCard, level: string, amount: number | undefined, source: string,
    ): void {
        if (!ZCDC_LOG_MINE_INCOME) return;
        const key = `${owner}:${card.id}:${level}:${amount ?? 'fallback'}`;
        if (this.mineIncomeLogged.has(key)) return;
        this.mineIncomeLogged.add(key);
        const levelText = level === 'none' ? '（未下发）' : `Lv${level}`;
        console.log(`[金矿诊断] ${owner} ${card.id} ${levelText} → 每次产金 ${amount ?? (card.buildDigGoldNum ?? 0)}`
            + `（卡表 ${card.buildDigGoldNum ?? 0}，${source}）`);
    }

    private mineIncome(owner: ZCOwner): number {
        return ZCEconomySystem.mineIncome(
            owner,
            this.state.hexes,
            (cardOwner, cardId) => this.cardById(cardOwner, cardId),
            (hex, card) => this.buildingCycleSeconds(hex, card),
            (cardOwner, card) => this.mineIncomeAmount(cardOwner, card),
        );
    }

    private territoryCount(owner: ZCOwner): number {
        if (!this.territoryCountsReady) {
            this.territoryCounts.clear();
            for (const hex of this.state.hexes) {
                this.territoryCounts.set(hex.owner, (this.territoryCounts.get(hex.owner) ?? 0) + 1);
            }
            this.territoryCountsReady = true;
        }
        return this.territoryCounts.get(owner) ?? 0;
    }

    private developedCount(owner: ZCOwner): number {
        let count = 0;
        for (const hex of this.state.hexes) {
            if (hex.owner === owner && hex.building !== ZCBuildingType.None && hex.hp > 0) count++;
        }
        return count;
    }

    private unitCount(owner: ZCOwner): number {
        return this.units.count(owner);
    }

    /** 收集以 hexId 为中心、格距不超过 radiusHex 的所有单位（含中心格），供索敌/塔/溅射邻域查询。*/
    private unitsInRadius(hexId: number, radiusHex: number): ZCUnitState[] {
        const collected: ZCUnitState[] = [];
        const key = `${hexId}:${radiusHex}`;
        let neighborhood = this.radiusHexes.get(key);
        if (!neighborhood) {
            neighborhood = this.collectRadiusHexes(hexId, radiusHex);
            this.radiusHexes.set(key, neighborhood);
        }
        for (const id of neighborhood) {
            const bucket = this.units.byHex.get(id);
            if (bucket) for (const unit of bucket) collected.push(unit);
        }
        return collected;
    }

    private collectRadiusHexes(hexId: number, radiusHex: number): number[] {
        const collected: number[] = [];
        const visited = new Set<number>([hexId]);
        let frontier = [hexId];
        for (let depth = 0; depth <= radiusHex && frontier.length > 0; depth += 1) {
            const next: number[] = [];
            for (const currentId of frontier) {
                collected.push(currentId);
                for (const neighborId of this.config.map.hexes[currentId].neighbors) {
                    if (!visited.has(neighborId)) {
                        visited.add(neighborId);
                        next.push(neighborId);
                    }
                }
            }
            frontier = next;
        }
        return collected;
    }

    private hex(id: number): ZCHexState | null {
        return this.state.hexes[id] || null;
    }

    private success(message?: string): ZCActionResult {
        return { ok: true, message };
    }

    private fail(message: string, reason?: ZCActionFailureReason): ZCActionResult {
        return { ok: false, message, reason };
    }

}

/**
 * 去掉战斗事件技能名的变体后缀（`·强化` / `·投枪`）。
 * 只认这两个后缀：技能表里有带「·」的正式名，不能按第一个「·」截断。
 * 导出给用例直接断言，不复制算法。
 */
export function stripSkillVariantSuffix(raw: string): string {
    if (typeof raw !== 'string') return '';
    for (const suffix of ['·强化', '·投枪'] as const) {
        if (raw.endsWith(suffix)) {
            const base = raw.slice(0, -suffix.length);
            if (base) return base;
        }
    }
    return raw;
}
