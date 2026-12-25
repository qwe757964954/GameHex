import { devLog } from '../../../framework/log/DevLog';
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
    ZC_BARRACKS_SPAWN_INTERVAL_SECONDS,
    ZC_BARRACKS_SPAWN_MIN_DISTANCE,
    ZC_BARRACKS_SPAWN_RADIUS,
    ZC_DEFENCE_MONSTER_SCALE_MAX,
    ZC_DEFENCE_SPAWN_INTERVAL_SECONDS,
    type ZCDefenceWaveProgress,
} from './systems/ZCEconomySystem';
export { ZC_SUMMON_AURA_COVER_SCALE, zcSummonAuraLeashHalfWorld } from './systems/ZCUnitSystem';

export const ZC_SIMULATION_STEP_SECONDS = 0.05;
export const ZC_MAX_TICK_SECONDS = 5;

const ZC_AI_MIN_DEVELOP_INTERVAL_SECONDS = 1;
const EMPTY_CONNECTED_DEVELOPED_HEXES: readonly number[] = [];

const ZC_TOWER_AUDIO_TRAITS: Readonly<Record<number, ZCAttackTrait>> = Object.freeze({
    30691: ZCAttackTrait.Archer,
    30692: ZCAttackTrait.Mage,
    30693: ZCAttackTrait.Archer,
    30694: ZCAttackTrait.Mage,
});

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
import { getPvpQualityBonuses, type ZCPvpRarityModifier, type ZCPvpSeatDrawRules, ZCPvpTileType } from './ZCPvpTileRules';
import {
    countBarracksRarities,
    resolvePvpQualityBonusRates,
} from './ZCPvpQualityBonus';
import type { ZCSkillRuntimeDefinition } from './ZCSkillRuntime';
import { ZCStatusSystem } from './ZCStatusEffect';

import { sameSide, type ZCFaction, ownersForPlayerCount, ZC_OWNER_ORDER, ZCOwner } from './ZCMapConfig';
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
    defaultZCSectionAt, getZCMapOwner,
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

export interface IZCCardDamage {
    readonly owner: ZCOwner;
    readonly unitId: string;
    readonly cardId: string;
    readonly damage: number;
    readonly damageTaken: number;
}

type ZCCardDamageLedger = { -readonly [K in keyof IZCCardDamage]: IZCCardDamage[K] };

export const ZC_UNIT_CAP = 100;

const FRAME_OP_DEVELOP = 1;
const FRAME_OP_SKILL = 2;
const FRAME_OP_SPAWN = 4;

const STRUCTURE_TARGET_BODY_RADIUS = 80;

const STRUCTURE_SAMPLE_STEP = 8;

const FLOAT_TEXT_DAMAGE_SECONDS = 0.85;

const FLOAT_TEXT_GOLD_SECONDS = 0.62;

const FLOAT_TEXT_GOLD_INCOME_SECONDS = 0.9;

const FLOAT_TEXT_HEAL_SECONDS = 0.2;

const HEAL_AURA_LIFT_PX = 49;

const HEAL_AURA_BODY_FOLLOW = 0.5;
const HEAL_AURA_SCALE_MIN = 0.75;
const HEAL_AURA_SCALE_MAX = 2;

const HEAL_AURA_MIN_INTERVAL_SECONDS = 0.35;

const HEAL_AURA_CLIP = 'eff_buff_heal';

function healAuraScaleOf(unit: Readonly<ZCUnitState>): number {
    const body = Number.isFinite(unit.bodyScale) ? (unit.bodyScale as number) : 1;
    const followed = 1 + (body - 1) * HEAL_AURA_BODY_FOLLOW;
    return Math.max(HEAL_AURA_SCALE_MIN, Math.min(HEAL_AURA_SCALE_MAX, followed));
}

const HIT_FX_SECONDS = 0.15;

const SPAWN_OFFSET_RADIUS = HEX_GRID_LOGICAL_ROW_STEP / 2 - 1;

export const ZC_DEFENCE_SPAWN_RADIUS = 35;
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

    readonly frameEvents: Array<{ frameId: number; owner: ZCOwner; op: number; params: number[] }> = [];
    private readonly config: ZCMatchConfig;
    private readonly activeOwners: readonly ZCOwner[];
    private readonly geometry: ZCMapGeometry;

    private readonly structureHexScratch = new Set<number>();
    private readonly captureSystem: ZCCaptureSystem;
    private readonly captainSystem: ZCCaptainSystem;
    private readonly captainSpawnSeconds: number;
    private readonly captainUnitId: string | null;

    private readonly services: IZCModelServices;
    private readonly movement: ZCMovementSystem;
    private readonly economyContext: ZCEconomyContext;
    private readonly definitions: ReadonlyMap<string, ZCUnitDefinition>;

    private readonly effectiveDefinitions: Record<ZCOwner, ReadonlyMap<string, ZCUnitDefinition>>;

    private readonly unitStatPatches: Partial<Record<ZCOwner, ReadonlyMap<string, ZCUnitStatPatch>>> = {};
    private readonly cards: Record<ZCOwner, ReadonlyMap<string, ZCDeckCard>>;
    private readonly skillRuntime: Record<ZCOwner, ReadonlyMap<string, ZCSkillRuntimeDefinition>>;
    private readonly neutralSkillRuntime: ReadonlyMap<string, ZCSkillRuntimeDefinition>;
    private readonly legacySkillRuntime: ZCLegacySkillEffectRuntime;
    private readonly legacyAttributes: Record<ZCOwner, ReadonlyMap<string, Readonly<Record<string, unknown>>>>;
    private readonly units = new ZCUnitRegistry();
    private readonly statusSystem = new ZCStatusSystem();

    private readonly effectiveCache = new Map<number, ZCEffectiveDefinitionCacheEntry>();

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

    private readonly candidateHexesByOwner = new Map<ZCOwner, ZCHexState[]>(
        ZC_OWNER_ORDER.map(owner => [owner, [] as ZCHexState[]]),
    );
    private readonly exposedWalls = new Set<number>();
    private tileStatesDirty = true;
    private topologyRevision = 0;
    private readonly connectedDevelopedCache = new Map<number, readonly number[]>();
    private hexRenderMap: Map<number, ZCMutableRenderHex> | null = null;

    private hexRenderElapsed = -1;
    private hexRenderTopologyRevision = -1;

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
            rallyBossOwner: this.config.map.rallyBossOwner,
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

            healUnit: (unit, amount) => ZCStatusResolutionSystem.healUnit(unit, amount, this.statusResolutionContext),
            applyKnockback: (target, source, amount) => this.applyLegacyKnockback(target, source, amount),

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

    private readonly aiDevelopIntervalSeconds: number;

    private readonly npcRarityModifier: ZCPvpRarityModifier | null;

    /** 玩家上阵兵营卡的品质加成率（`pvpQualityBonus`）；未触发档位时为 null。 */
    private readonly playerDrawRules: Partial<Record<ZCOwner, ZCPvpSeatDrawRules | null>> = {};

    private readonly npcOwners: readonly ZCOwner[];

    private matchWinner: ZCOwner | null = null;

    private readonly damageDealt: Record<ZCOwner, number> = { player: 0, enemy: 0, enemy2: 0, enemy3: 0 };

    private readonly damageTaken: Record<ZCOwner, number> = { player: 0, enemy: 0, enemy2: 0, enemy3: 0 };

    private readonly cardDamage = new Map<string, ZCCardDamageLedger>();

    private readonly defeatOrder: ZCOwner[] = [];

    private readonly unitCards = new Map<number, Omit<IZCCardDamage, 'damage' | 'damageTaken'>>();

    private readonly deferredBarracksSpawns: Array<{ atSeconds: number; hexId: number }> = [];

    private readonly presentation = new ZCBattlePresentationQueue();

    private readonly announcedActiveSkills = new Set<string>();

    private readonly mineIncomeLogged = new Set<string>();

    private announceSkillNames: ReadonlyMap<string, string> | null = null;

    private announceActiveNames: ReadonlySet<string> | null = null;

    private readonly healAuraAt = new Map<number, number>();

    constructor(snapshot?: ZCSnapshot | null, random: () => number = Math.random, config?: ZCMatchConfig) {
        this.random = random;
        this.config = captureZCMatchConfig(config);
        this.legacySkillRuntime = new ZCLegacySkillEffectRuntime(this.config.legacySkillEffects);
        this.activeOwners = ownersForPlayerCount(this.config.map.playerCount ?? 2);
        for (const definition of this.config.statusDefinitions ?? []) this.statusSystem.register(definition);
        this.rules = this.config.rules;
        this.pveDefence = this.config.pveDefence?.waves.length ? this.config.pveDefence : null;

        const openGrideTime = Number(this.config.openGrideTime);

        this.aiDevelopIntervalSeconds = Number.isFinite(openGrideTime) && openGrideTime > 0
            ? Math.max(ZC_AI_MIN_DEVELOP_INTERVAL_SECONDS, openGrideTime)
            : this.rules.enemyAiIntervalSeconds;

        const gradeProModifier = this.config.gradeProModifier;
        this.npcRarityModifier = gradeProModifier && Object.keys(gradeProModifier).length > 0
            ? gradeProModifier
            : null;
        // 托管只接管决策。品质加成按各自的服务端阵容独立计算，保留玩家保底。
        const qualityBonuses = getPvpQualityBonuses();
        const managed = this.config.map.rallyAutoJoin;
        for (const owner of this.activeOwners) {
            if (owner !== ZCOwner.Player && !(managed && managed.owners.includes(owner))) continue;
            const qualityBonusRates = resolvePvpQualityBonusRates(countBarracksRarities(this.deckFor(owner)), qualityBonuses);
            this.playerDrawRules[owner] = qualityBonusRates ? { qualityBonusRates } : null;
        }
        this.npcOwners = this.config.npcOwners ?? [];
        this.outcomeContext = {
            rallyBossOwner: this.config.map.rallyBossOwner,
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
            rallyBossOwner: this.config.map.rallyBossOwner,

            unitById: (id) => this.units.byId.get(id),
            hexStep: HEX_GRID_LOGICAL_ROW_STEP,
            hexIdAt: (x, y) => this.geometry.hexIdAt(x, y),
            unitsInRadius: (hexId, radiusHex) => this.unitsInRadius(hexId, radiusHex),
            unitPosition: this.services.unitPosition,
            damageUnit: this.services.damageUnit,

            displaceUnit: (unit, dx, dy) => this.displaceUnit(unit, dx, dy),
            combatDistanceScale: this.rules.combatDistanceScale,
            ensureSlowStatus: (id, speedPct, duration) => this.ensureMoveSpeedStatus(id, speedPct, duration),
            applyStatus: (unit, id, options) => this.statusSystem.apply(String(unit.id), id, options),
            exportStatusEffects: () => this.statusSystem.exportSnapshot(),

            random: this.services.random,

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
            rallyBossOwner: this.config.map.rallyBossOwner,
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
            rallyBossOwner: this.config.map.rallyBossOwner,
            get now() { return model.state.elapsedSeconds; },
            get units() { return model.state.units; },
            distanceScale: this.rules.combatDistanceScale,
            effectiveDefinition: this.services.effectiveDefinition,
            structureTargets: (projectile, fromX, fromY, toX, toY, out) =>
                this.projectileStructureTargets(projectile, fromX, fromY, toX, toY, out),
            hit: (projectile, target) => this.resolveProjectileHit(projectile, target),
            allyPass: (projectile, unit) => this.healAllyOnProjectilePass(projectile, unit),
            linger: (projectile) => this.lingerBeam(projectile),

            arrive: (projectile) => this.resolveProjectileArrival(projectile),
        };
    }

    private healAllyOnProjectilePass(projectile: Readonly<ZCProjectileState>, unit: ZCUnitState): void {
        const pct = Math.max(0, Math.min(1, projectile.allyHealPct ?? 0));
        if (!(pct > 0)) return;
        const amount = unit.maxHp * pct;
        if (amount > 0) ZCStatusResolutionSystem.healUnit(unit, amount, this.statusResolutionContext);
    }

    private lingerBeam(projectile: Readonly<ZCProjectileState>): void {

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

                durationSeconds: projectile.burstEffectSeconds ?? 0.5,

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
            statPatches: this.unitStatPatches,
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

            drawRulesOf: (owner) => (owner === ZCOwner.Player || this.config.map.rallyAutoJoin?.owners.includes(owner)
                ? this.playerDrawRules[owner] ?? null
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
            rallyBossOwner: this.config.map.rallyBossOwner,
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

                this.pushFloatText({
                    kind: ZCExtraFloatTextKind.Heal, owner: unit.owner, value: amount,
                    x: position.x, y: position.y,
                    durationSeconds: FLOAT_TEXT_HEAL_SECONDS,
                });
                this.presentHealAura(unit, position);
            },
        };
    }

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

            durationSeconds: zcEffectDurationOf(ZC_EFFECT_PATHS.healAura),
            spineAnimation: HEAL_AURA_CLIP,
            spineLoop: false,
            visualLiftPx: HEAL_AURA_LIFT_PX * scale,

            effectScale: scale,
        });
    }

    private registerRuntimeStatuses(): void {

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
            random: () => this.random(),
            hexCenter: (hexId) => this.hexCenter(hexId),
            cycleSeconds: (hex, card) => this.buildingCycleSeconds(hex, card),
            mineIncomeAmount: (owner, card) => this.mineIncomeAmount(owner, card),
            grantGold: (owner, amount, hexId) => {
                const center = this.hexCenter(hexId);
                this.grantGold(owner, amount, center.x, center.y,
                    FLOAT_TEXT_GOLD_INCOME_SECONDS, ZCExtraFloatTextKind.GoldIncome);

                if (Number.isFinite(amount) && amount > 0) this.presentation.pushBuildingShake(hexId);
            },
            constructionComplete: (hex) => {

                this.scheduleFirstBarracksUnit(hex.id);
            },
            unitCount: this.services.unitCount,
            spawnUnit: (owner, card, tier, hexId, portalHexId, barracksHexId, spawnPoint) => {
                const unit = this.spawnUnit(owner, card, tier, hexId, false, false, spawnPoint);
                if (unit && portalHexId !== undefined) {
                    unit.portalFlight = { fromHexId: portalHexId, barracksHexId, startedAt: this.state.elapsedSeconds };
                }
            },
            spawnHex: hex => this.neutralFeatures.spawnHex(this.state, hex),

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
            rallyBossOwner: this.config.map.rallyBossOwner,
            now: () => this.state.elapsedSeconds,
            rules: this.rules,
            effectiveDefinition: this.services.effectiveDefinition,
            controlOf: (unit) => this.statusSystem.controlOf(String(unit.id)),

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
            rallyBossOwner: this.config.map.rallyBossOwner,
            statusSystem: this.statusSystem,

            runtimeOf: (unit) => (unit.neutralReinforcement ? this.neutralSkillRuntime : this.skillRuntime[unit.owner])
                .get(`${unit.unitId}:${this.effectiveUnitDefinition(unit).attackProfile.skillId}`),
            fireBurst: (unit) => ZCAttackResolutionSystem.sendBurstShot(this.state, unit, this.attackResolutionContext),
            cast: (key, unit, runtime, args) => this.castSkill(key, unit, runtime, args),

            hexIdAt: (x, y) => this.geometry.hexIdAt(x, y),
            currentTarget: (unit) => this.unitTargeting.current(unit),
            distanceScale: this.rules.combatDistanceScale,
            healUnit: (unit, amount) => ZCStatusResolutionSystem.healUnit(unit, amount, this.statusResolutionContext),
            strike: (unit, options) => ZCSkillResolutionSystem.strikeTargets(
                this.state, unit, options, this.attackResolutionContext),

            blinkTo: (unit, x, y, behaviorKey) => {
                this.announceActiveCast(unit, behaviorKey ?? ZC_EFFECT_BEHAVIOR_KEYS.blinkStrike);
                this.movement.placeAt(unit, x, y);
            },

            announceCast: (unit, behaviorKey) => this.announceActiveCast(unit, behaviorKey),
            emitSkillAudio: (unit) => this.emitUnitAudioCue(unit, ZCCombatAudioCue.Skill),
            unitPosition: (unit) => this.services.unitPosition(unit),
            selectSkillTarget: (unit, radius, mode, canHit) => ZCTargetingSystem.acquireSkillUnit(
                unit, this.state.units, radius, this.targetingContext, mode, canHit),
            inAttackRange: (unit) => this.unitTargeting.hasTargetInAttackRange(unit),
            attackReachOf: (unit) => this.unitTargeting.attackReachOf(unit),
            nearestEnemyDistance: (unit) => this.unitTargeting.nearestEnemyDistance(unit),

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
            spawnEnemyWaveUnit: (card, tier, hexId, ignoreUnitCap) => this.spawnUnit(
                ZCOwner.Enemy, card, tier, hexId, ignoreUnitCap, true),
        };
    }

    private restoreOrCreateState(snapshot?: ZCSnapshot | null): void {
        this.territoryCountsReady = false;
        this.territoryCounts.clear();
        if (snapshot != null) {
            const restored = ZCSnapshotCodec.decode(snapshot, this.config);
            if (restored.ok === false) throw new Error(`无效对局快照：${restored.errors.join(', ')}`);
            this.state = restored.snapshot;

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

            winner: this.matchWinner,
            hexesById: this.refreshHexRenderMap(),
            unitDefinitionsById: this.definitions,
            floatTexts: this.presentation.floatTexts,
            hitFxs: this.presentation.hitFxs,
            cardReveals: this.presentation.cardReveals,
            hexActivations: this.presentation.hexActivations,
            neutralRewards: this.presentation.neutralRewards,
            artifactChargeGains: this.presentation.artifactChargeGains,
            skillAnnounces: this.presentation.skillAnnounces,
            artifactCasts: this.presentation.artifactCasts,
            captainRespawns: this.captainRespawnMap(),
            slowedUnitIds: this.refreshSlowedUnits(),
        };
    }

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

    private refreshHexRenderMap(): ReadonlyMap<number, ZCGameRenderHex> {
        const hexesById = this.hexRenderMap ??= new Map<number, ZCMutableRenderHex>();
        const elapsed = this.state.elapsedSeconds;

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

            this.announcedActiveSkills.add(unit.cardId);
        }
    }

    private isActiveSkillCast(event: Readonly<ZCCombatEvent>): boolean {
        return isZCActiveSkillCast(event, this.attackInfoForUnit(event.sourceUnitId));
    }

    private announceSkillNameOf(unit: ZCUnitState, event: Readonly<ZCCombatEvent>): string {
        if (event.empowered) {
            const name = this.unitDefinition(unit.unitId).empoweredProfile?.name;
            if (name) return name;
        }
        return stripSkillVariantSuffix(event.skillName);
    }

    private announceActiveCast(unit: ZCUnitState, behaviorKey: string): void {
        if (unit.owner !== ZCOwner.Player) return;
        const cardId = unit.cardId;
        if (!cardId) return;
        const skillKey = `behavior:${behaviorKey}`;

        if (this.announcedActiveSkills.has(cardId)) {
            announceLogOnce(`${cardId}:announced`, `本卡已通报过：${cardId}（${behaviorKey} 不再弹）`);
            return;
        }
        const card = this.cards[ZCOwner.Player].get(cardId);
        if (!card || card.rarity !== ZCCardRarity.Gold) {
            announceLogOnce(`${cardId}:notgold`, `车道技不通报：${cardId} 卡面品级 ${card?.rarity ?? '（本局卡池里没有这张卡）'}，只认 gold`);
            return;
        }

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

        this.announcedActiveSkills.add(cardId);
    }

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

    private announceNameAllowed(skillName: string): boolean {
        this.announceSkillNamesOf();
        return this.announceActiveNames?.has(skillName) === true;
    }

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

    private clearHexRenderMap(): void {
        this.hexRenderMap = null;
        this.hexRenderElapsed = -1;
        this.hexRenderTopologyRevision = -1;
    }

    get artifactChargeFull(): number { return this.rules.artifactChargeFull; }
    get artifactMaxStored(): number { return this.rules.artifactMaxStored; }
    get artifactCooldownDuration(): number { return this.rules.artifactCooldownSeconds; }

    get damageCards(): readonly Readonly<IZCCardDamage>[] {
        return Array.from(this.cardDamage.values(), card => ({ ...card }));
    }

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

    get defeatedOrder(): readonly ZCOwner[] {
        return this.defeatOrder;
    }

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

    private creditCardDamage(unitId: number | undefined, amount: number): void {
        if (unitId === undefined || !(amount > 0)) return;
        const card = this.unitCards.get(unitId);
        if (!card || !this.activeOwners.includes(card.owner)) return;
        this.cardDamageBucket(card.owner, card.unitId, card.cardId).damage += amount;
    }

    private creditCardTaken(unit: ZCUnitState, amount: number): void {
        if (!unit.unitId || !(amount > 0) || !this.activeOwners.includes(unit.owner)) return;
        this.cardDamageBucket(unit.owner, unit.unitId, unit.cardId).damageTaken += amount;
    }

    get damageStats(): Readonly<Record<ZCOwner, { readonly dealt: number; readonly taken: number }>> {
        return Object.fromEntries(this.activeOwners.map((owner) => [owner, {
            dealt: this.damageDealt[owner], taken: this.damageTaken[owner],
        }])) as Record<ZCOwner, { readonly dealt: number; readonly taken: number }>;
    }

    get floatTexts(): readonly Readonly<ZCFloatText>[] { return this.presentation.floatTexts; }

    get hitFxs(): readonly Readonly<ZCHitFx>[] { return this.presentation.hitFxs; }

    private pushFloatText(input: Omit<IZCFloatTextOptions, 'now'>): ZCFloatText | null {
        return this.presentation.pushFloatText({ now: this.state.elapsedSeconds, ...input });
    }

    get cardReveals(): readonly Readonly<ZCCardReveal>[] { return this.presentation.cardReveals; }
    get hexActivations(): readonly Readonly<ZCHexActivation>[] { return this.presentation.hexActivations; }
    activationOf(hexId: number): Readonly<ZCHexActivation> | null { return this.presentation.activationOf(hexId); }

    get owners(): readonly ZCOwner[] {
        return this.activeOwners;
    }

    private pushCardReveal(input: Omit<IZCCardRevealOptions, 'now' | 'x' | 'y'>): void {
        const center = this.hexCenter(input.hexId);
        this.presentation.pushCardReveal({ now: this.state.elapsedSeconds, x: center.x, y: center.y, ...input });
    }

    private pushHexActivation(hexId: number, hasCardReveal: boolean, cardRarity: number, owner: ZCOwner): void {
        this.presentation.pushHexActivation(this.state.elapsedSeconds, hexId, hasCardReveal, cardRarity, owner);
    }

    private grantGold(
        owner: ZCOwner, amount: number, x: number, y: number, floatSeconds: number,
        kind: ZCFloatTextKind = ZCExtraFloatTextKind.Gold,
    ): void {
        if (!Number.isFinite(amount) || amount <= 0 || this.rallyEliminated(owner)) return;
        this.setGold(owner, this.goldOf(owner) + amount);
        this.pushFloatText({ kind, owner, value: amount, x, y, durationSeconds: floatSeconds });
    }

    private hexCenter(hexId: number): { x: number; y: number } {
        const config = this.config.map.hexes[hexId];
        const hex = this.state.hexes[hexId];
        return hex.neutralFeature?.patrol ? zcMonsterPosition(this.config.map, hex, this.state.elapsedSeconds) : config;
    }

    get remainingSeconds(): number | null {
        if (this.pveDefence || this.config.map.rallyBossOwner) return null;
        return Math.max(0, this.state.durationSeconds - this.state.elapsedSeconds);
    }

    get defenceWaveProgress(): Readonly<ZCDefenceWaveProgress> | null {
        return this.defenceWaveSystem.progress(this.pveDefence, this.defenceContext);
    }

    private defenceBossState(): { spawned: boolean; alive: boolean } {
        return this.defenceWaveSystem.bossState(this.pveDefence, this.defenceContext);
    }

    get playerTerritoryCount(): number {
        return this.territoryCount(ZCOwner.Player);
    }

    territoryCountOf(owner: ZCOwner): number {
        return this.territoryCount(owner);
    }

    get enemyTerritoryCount(): number {
        if (this.config.map.rallyBossOwner) return this.territoryCount(this.config.map.rallyBossOwner);
        return this.activeOwners.slice(1).reduce((total, owner) => total + this.territoryCount(owner), 0);
    }

    get playerDevelopedCount(): number {
        return this.developedCount(ZCOwner.Player);
    }

    get enemyDevelopedCount(): number {
        if (this.config.map.rallyBossOwner) return this.developedCount(this.config.map.rallyBossOwner);
        return this.activeOwners.slice(1).reduce((total, owner) => total + this.developedCount(owner), 0);
    }

    get playerIncomePerSecond(): number {
        if (this.rallyEliminated(ZCOwner.Player)) return 0;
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

    isTowerBuildHex(hexId: number): boolean {
        return this.towerPointAt(hexId) !== null;
    }

    canBuildTowerFor(owner: ZCOwner, hexId: number): boolean {
        return this.checkTowerBuildSite(owner, hexId).ok;
    }

    towerUnlockOwnerOf(hexId: number): ZCOwner | null {
        if (!this.towerPointAt(hexId)) return null;
        for (const owner of this.activeOwners) {
            if (this.canBuildTowerFor(owner, hexId)) return owner;
        }
        return null;
    }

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
        this.commitHexDevelopment(hex.id, true, 1, owner);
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
        if (this.rallyEliminated(owner)) return { ok: false, message: '已出局，等待队友完成战斗。' };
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

    private rallyEliminated(owner: ZCOwner): boolean {
        return !!this.config.map.rallyBossOwner && this.defeatOrder.includes(owner);
    }

    canDevelopFor(owner: ZCOwner, hexId: number): boolean {
        if (this.rallyEliminated(owner)) return false;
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

        if (this.goldOf(ZCOwner.Player) < hex.developmentCost) {
            return this.fail(`金币不足，需要 ${hex.developmentCost}。`, ZCActionFailureReason.InsufficientGold);
        }
        this.clearHexRenderMap();
        this.setGold(ZCOwner.Player, this.goldOf(ZCOwner.Player) - hex.developmentCost);
        this.chargeArtifactFromDevelopment(hex.id);
        return this.developFor(ZCOwner.Player, hex);
    }

    useArtifact(): ZCActionResult {
        if (this.state.status !== ZCGameStatus.Playing) return this.fail('本局已经结束。');
        if (this.rallyEliminated(ZCOwner.Player)) return this.fail('已出局，等待队友完成战斗。');
        const activation = ZCArtifactSystem.activate(this.state, this.rules);
        if (activation.ok === false) {
            return this.fail(activation.reason === 'cooldown' ? '神器正在冷却。' : '神器尚未充满。');
        }

        (this.state.artifactPendingAt ??= []).push(
            Math.round((this.state.elapsedSeconds + ZC_ARTIFACT_WATER_IMPACT_SECONDS) * 1e9) / 1e9);

        this.pushFrameEvent(ZCOwner.Player, FRAME_OP_SKILL, []);

        return this.success(`神器【${this.rules.artifactName}】发动！`);
    }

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

        for (let index = 0; index < hits; index += 1) this.resolveArtifactImpact();
    }

    private resolveArtifactImpact(owner: ZCOwner = ZCOwner.Player, damage = this.rules.artifactDamage): void {
        if (owner === ZCOwner.Player) ZCArtifactSystem.applyEffect(this.state, this.rules);
        this.clearHexRenderMap();

        const castByLocal = owner === ZCOwner.Player;
        for (const unit of this.state.units) {
            if (sameSide(this.config.map, unit.owner, owner) || unit.battleState === ZCUnitBattleState.Dead) continue;
            const showNumbers = castByLocal || unit.owner === ZCOwner.Player;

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
            if (!sameSide(this.config.map, caster, owner) && states[caster]?.effectUntil > this.state.elapsedSeconds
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

            this.presentation.pushArtifactCast({ now, owner, artifactName: artifact.name });
            if (artifact.effectType === ZCArtifactEffectType.FreezeDamage) {
                state.pendingAt.push(now + ZC_ARTIFACT_WATER_IMPACT_SECONDS);
            } else {
                state.effectUntil = now + artifact.effectSeconds;
            }
        }
    }

    tick(deltaSeconds: number): void {
        if (this.state.status !== ZCGameStatus.Playing || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
        this.state.pendingSeconds = (this.state.pendingSeconds ?? 0) + Math.min(deltaSeconds, ZC_MAX_TICK_SECONDS);
        while (this.state.pendingSeconds + 1e-9 >= ZC_SIMULATION_STEP_SECONDS && this.state.status === ZCGameStatus.Playing) {
            this.state.pendingSeconds = Math.max(0, this.state.pendingSeconds - ZC_SIMULATION_STEP_SECONDS);
            this.advance(ZC_SIMULATION_STEP_SECONDS);
        }

        if (this.state.pendingSeconds < 1e-9) this.state.pendingSeconds = 0;
    }

    reset(): void {
        this.debugDraw = null;
        this.debugCards.clear();
        this.matchWinner = null;
        this.territoryCountsReady = false;
        this.territoryCounts.clear();
        this.state = ZCSnapshotCodec.createInitialState(this.config, this.random);

        this.state.aiClock = this.aiDevelopIntervalSeconds;
        this.neutralFeatures.initialize(this.state);
        this.statusSystem.restore(this.state.statusEffects);
        this.effectiveCache.clear();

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

        if (this.state.pendingSummons) this.state.pendingSummons.length = 0;

        if (this.state.pendingBarracksSpawns) this.state.pendingBarracksSpawns.length = 0;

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

        const announceScanFromId = this.state.nextCombatEventId;
        this.flushDeferredBarracksSpawns();

        this.flushPendingSummons();
        this.spawnDueDefenceWaves();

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

        ZCSkillTriggerSystem.tick(this.state, dt, this.skillTriggerContext);
        this.projectileSystem.update(this.state.projectiles, dt, this.projectileContext);
        this.captureSystem.update(this.state, dt, (hex, owner) => this.captureEmptyTile(hex, owner),
            this.neutralFeatures.monsterTerritory);

        if (this.state.status === ZCGameStatus.Playing) this.flushArtifactImpacts();
        if (this.state.status === ZCGameStatus.Playing) this.advanceAiArtifacts(dt);
        this.refreshTileStates();

        if (!this.pveDefence || this.config.npcDeckFromTeam) {
            this.state.aiClock = Math.round((this.state.aiClock + dt) * 1e9) / 1e9;
            const regularDue = this.state.aiClock >= this.aiDevelopIntervalSeconds;
            if (regularDue) this.state.aiClock -= this.aiDevelopIntervalSeconds;
            const auto = this.config.map.rallyAutoJoin;
            const managedDue = auto && (auto.developInterval === 0 || this.state.elapsedSeconds <= dt
                || Math.floor(this.state.elapsedSeconds / auto.developInterval)
                    > Math.floor((this.state.elapsedSeconds - dt + 1e-9) / auto.developInterval));
            if (regularDue || managedDue) this.runEnemyAI(regularDue, !!managedDue);
        }

        this.syncFollowingCombatEvents();
        this.announceLegendSkillCasts(announceScanFromId);
        this.checkOutcome();
    }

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

            const fallbackRadians = ((event.angleDegrees ?? ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES)
                - ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES) * Math.PI / 180;
            const layout = zcChainArcPieceLayout(
                from.x, from.y, to.x, to.y, fallbackRadians, event.followPieceCount ?? 1);
            const piece = Math.max(0, Math.round(event.followPieceIndex ?? 0));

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
            const towerId = tower.towerId;
            const hasTowerId = towerId !== undefined;
            const towerDef = hasTowerId ? this.towerDefinition(towerId) : undefined;
            if (!towerDef && !towerCard) continue;
            const interval = towerDef
                ? towerDef.intervalSeconds
                : this.buildingCycleSeconds(tower, towerCard);
            const key = this.cycleKey(tower);
            this.state.spawnClocks[key] = Math.min(interval, (this.state.spawnClocks[key] || 0) + dt);
            if (this.state.spawnClocks[key] < interval) continue;

            let target: ZCUnitState | null = null;
            let targetDistance = Number.POSITIVE_INFINITY;
            const candidates = this.unitsInRadius(tower.id, this.towerRangeHexOf(towerDef));
            for (const unit of candidates) {
                if (unit.battleState === ZCUnitBattleState.Dead || sameSide(this.config.map, unit.owner, tower.owner)) continue;
                const distance = this.geometry.distance(tower.id, unit.sourceHexId);
                if (distance < targetDistance || (distance === targetDistance && target && unit.id < target.id)) {
                    target = unit;
                    targetDistance = distance;
                }
            }
            if (!target) continue;
            this.state.spawnClocks[key] -= interval;

            this.presentation.pushBuildingShake(tower.id, ZC_TOWER_FIRE_PULSE_STRETCH);
            const bonuses = this.bonusesFor(tower.owner);
            if (hasTowerId && towerDef) {
                const towerStats = this.defenceTowerStats(tower.owner, towerId);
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

                const baseDamage = towerCard.cycleBaseValue ?? 18;
                const damage = baseDamage * bonuses.towerAttackMultiplier
                    * cardCounterMultiplier(towerCard, targetCard, this.config.counters) * this.rules.combatDamageMultiplier;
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

        const fx = zcTowerAttackFxOf(attackSkillId);

        const splashRadius = (skillProfile.areaRadius ?? 0) * this.rules.combatDistanceScale;
        const splashRate = fx?.splashDamageRate ?? 0;
        const splash = splashRadius > 0 && splashRate > 0;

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

            ...(fx?.arcOffset ? { arcOffset: fx.arcOffset } : {}),

            ...(splash ? { splashRadius, splashDamageRate: splashRate } : {}),

            ...(splash && fx?.impactEffectPrefabPath
                ? { impactEffectPrefabPath: fx.impactEffectPrefabPath, impactEffectScale }
                : {}),

            ...(fx?.attackerTrait ? { attackerTrait: fx.attackerTrait } : {}),
        });
    }

    private updateUnits(dt: number): void {

        this.syncSummons();
        ZCUnitSystem.update(this.state.units, dt, this.unitContext);
        this.removeDeadUnits();
        this.refreshTileStates();
        this.syncBodyScale();
    }

    private syncBodyScale(): void {
        for (const unit of this.state.units) {
            const buildPct = this.unitStatPatches[unit.owner]?.get(unit.unitId)?.bodySizePct ?? 0;
            const statusPct = this.statusSystem.statModsOf(String(unit.id)).bodySizePct ?? 0;
            const total = buildPct + statusPct;
            const scale = total === 0 ? 1 : Math.max(0.1, 1 + total / 100);

            const next = scale === 1 ? undefined : scale;
            if (unit.bodyScale !== next) unit.bodyScale = next;
        }
    }

    private sendAttack(unit: ZCUnitState): void {
        ZCAttackResolutionSystem.sendAttack(this.state, unit, this.attackResolutionContext);
    }

    private projectileStructureTargets(
        projectile: Readonly<ZCProjectileState>,
        fromX: number, fromY: number, toX: number, toY: number,
        out: ZCCombatTarget[],
    ): void {
        out.length = 0;
        const seen = this.structureHexScratch;
        seen.clear();

        if (projectile.targetKind !== ZCCombatTargetKind.Unit) {
            const locked = this.structureTargetOfHex(projectile.targetId, projectile.owner);
            if (locked) { out.push(locked); seen.add(locked.id); }
        }

        for (const hexId of this.neutralFeatures.patrolOrigins) {
            if (seen.has(hexId) || !isZCAwakeMonster(this.state.hexes[hexId])) continue;
            const target = this.structureTargetOfHex(hexId, projectile.owner);
            if (target) { out.push(target); seen.add(hexId); }
        }

        let targetHexId = -1;
        if (projectile.targetKind === ZCCombatTargetKind.Unit) {
            const target = this.units.byId.get(projectile.targetId);
            if (target) targetHexId = this.geometry.hexIdAt(target.freeX, target.freeY) ?? -1;
        }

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

    private structureTargetOfHex(hexId: number, owner: ZCOwner): ZCCombatTarget | null {
        const hex = this.hex(hexId);
        if (!hex) return null;
        const center = this.hexCenter(hex.id);

        if (isZCAwakeMonster(hex)) return { kind: ZCCombatTargetKind.Building, id: hex.id, x: center.x, y: center.y, bodyRadius: STRUCTURE_TARGET_BODY_RADIUS, cardId: null };
        if (hex.owner === 'neutral' || sameSide(this.config.map, hex.owner, owner)) return null;
        if (this.hasExposedWall(hex)) return { kind: ZCCombatTargetKind.Wall, id: hex.id, x: center.x, y: center.y, bodyRadius: STRUCTURE_TARGET_BODY_RADIUS, cardId: null };
        if (hex.building !== ZCBuildingType.None && hex.hp > 0 && hex.wallHp <= 0) return { kind: ZCCombatTargetKind.Building, id: hex.id, x: center.x, y: center.y, bodyRadius: STRUCTURE_TARGET_BODY_RADIUS, cardId: hex.cardId };
        return null;
    }

    private resolveProjectileHit(projectile: ZCProjectileState, target: ZCCombatTarget): void {
        ZCAttackResolutionSystem.resolveProjectileHit(this.state, projectile, target, this.attackResolutionContext);
    }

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

    private isPlayerSeat(owner: ZCFaction): boolean {
        if (owner === 'neutral') return false;
        return !this.npcOwners.includes(owner);
    }

    private floatTextToneOf(attacker: ZCFaction, defender: ZCFaction): 'normal' | 'playerLoss' | 'none' {
        const attackerIsPlayer = this.isPlayerSeat(attacker);
        const defenderIsPlayer = this.isPlayerSeat(defender);
        if (!attackerIsPlayer && !defenderIsPlayer) return 'none';
        return defender === ZCOwner.Player && attacker !== defender ? 'playerLoss' : 'normal';
    }

    private damageUnit(target: ZCUnitState, damage: number, source: ZCDamageSource): ZCFloatText | null {
        if (source.owner !== target.owner && sameSide(this.config.map, source.owner, target.owner)) return null;
        const result = ZCDamageResolutionSystem.damageUnit(
            this.state, target, damage, source, this.damageResolutionContext);
        if (!result) return null;
        if (result.applied > 0) {

            if (source.kind === ZCDamageSourceKind.Unit) this.creditCardDamage(source.unitId, result.applied);
            this.creditCardTaken(target, result.applied);
        }
        const position = this.unitPosition(target);

        const tone = source.muteFloatText === true ? 'none' : this.floatTextToneOf(source.owner, target.owner);

        const dealtByPlayer = tone === 'normal' && this.isPlayerSeat(source.owner);
        const floatText = tone === 'none' ? null : this.pushFloatText({
            kind: source.floatTextKind ?? ZCCombatFloatTextKind.Damage,
            owner: source.owner === 'neutral' ? target.owner : source.owner,
            ...(tone === 'playerLoss' ? { takenFromPlayer: true as const } : {}),
            ...(dealtByPlayer ? { dealtByPlayer: true as const } : {}),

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

            targetScale: this.definitions.get(target.unitId)?.prefabSize ?? 1,
            x: position.x,
            y: position.y,
            durationSeconds: this.rules.hitFxSeconds ?? HIT_FX_SECONDS,
        });
    }

    private traitOfAttacker(source: ZCDamageSource): ZCAttackTrait | undefined {
        return this.traitOfAttackerUnitId(source.unitId);
    }

    private traitOfAttackerUnitId(unitId: number | undefined): ZCAttackTrait | undefined {
        if (unitId === undefined) return undefined;
        const attacker = this.units.byId.get(unitId);

        if (!attacker) return undefined;
        for (const owner of this.activeOwners) {
            const card = this.cards[owner].get(attacker.cardId);
            const trait = card?.traits?.attack;
            if (trait) return trait;
        }
        return undefined;
    }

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
                if (!sameSide(this.config.map, owner, hex.owner)) bucket.push(hex);
            }
        }
    }

    private broadcastStructureGuardAggro(attacker: IZCStructureDamageSource, defenderOwner: ZCOwner | 'neutral', hexId: number): void {
        if (!attacker || attacker.id === undefined || defenderOwner === 'neutral' || sameSide(this.config.map, attacker.owner, defenderOwner)) return;
        const attackerUnit = this.units.byId.get(attacker.id);
        if (!attackerUnit || attackerUnit.battleState === ZCUnitBattleState.Dead || attackerUnit.hp <= 0) return;
        const center = this.hexCenter(hexId);
        if (!center || typeof center.x !== 'number' || typeof center.y !== 'number') return;
        const GUARD_RADIUS_SQ = 150 * 150;
        for (const unit of this.state.units) {
            if (unit.owner !== defenderOwner || unit.captain || unit.battleState === ZCUnitBattleState.Dead || unit.hp <= 0) continue;

            const inCombat = (unit.battleState === ZCUnitBattleState.Attack || unit.battleState === ZCUnitBattleState.WaitAttack)
                && this.unitTargeting.isInAttackRange(unit);
            if (inCombat) continue;
            const distSq = (unit.freeX - center.x) ** 2 + (unit.freeY - center.y) ** 2;
            if (distSq > GUARD_RADIUS_SQ) continue;

            unit.hatredUnitId = attacker.id;
            unit.hatredUntil = this.state.elapsedSeconds + (this.rules.hatredSeconds ?? HATRED_SECONDS);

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

        const floatText = this.pushFloatText({ kind: ZCCombatFloatTextKind.Damage, owner: unit.owner, value: result.damageBeforeHpCap,
            appliedDamage: result.applied,
            x: center.x, y: center.y, durationSeconds: this.rules.floatTextDamageSeconds ?? FLOAT_TEXT_DAMAGE_SECONDS });
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][飘字]', {
                sourceId: unit.id, targetKind: ZCCombatTargetKind.Wall, targetId: wall.id, incomingDamage: damage, applied: result.applied,
                floatTextId: floatText?.id, kind: floatText?.kind, value: floatText?.value ?? null,
            });
        }

        this.pushStructureHitFx(unit.id, wall.owner, result.applied, center, ZCCombatTargetKind.Wall);
        if (!result.killed) return;
        this.invalidateTerrain();
        if (skills?.burstDamage === undefined || wall.wallBurstDone) return;
        wall.wallBurstDone = true;
        if (skills.burstDamage <= 0) return;
        for (const target of this.unitsInRadius(wall.id, skills.burstRadius)) {
            if (!sameSide(this.config.map, target.owner, owner)) this.damageUnit(target, skills.burstDamage, { owner, kind: ZCDamageSourceKind.Building });
        }
    }

    isMonsterFocusHex(hexId: number): boolean {
        const hex = this.state.hexes[hexId];
        if (hex === undefined) return false;
        if (isZCAwakeMonster(hex)) return true;
        // 未激活的野怪格同样接管地块点击：与集火按钮走同一条 `toggleMonsterFocusResult`
        // （相邻 → 激活/集火；不相邻/冷却由模型回原因弹提示；已占领/非野怪格不接管）。
        const feature = hex.neutralFeature;
        return feature !== undefined
            && typeof feature.awake === 'boolean'
            && !feature.claimed
            && neutralResourceItemOf(hex.neutralResourceId)?.resourceType === ZCNeutralResourceType.Monster;
    }

    toggleMonsterFocus(hexId: number, owner: ZCOwner = ZCOwner.Player): boolean {
        return this.toggleMonsterFocusResult(hexId, owner).ok;
    }

    toggleMonsterFocusResult(hexId: number, owner: ZCOwner = ZCOwner.Player): IZCMonsterFocusToggleResult {
        const idle: IZCMonsterFocusToggleResult = { ok: false, kind: null, reason: null };
        const hex = this.state.hexes[hexId];
        if (this.state.status !== ZCGameStatus.Playing || !this.activeOwners.includes(owner) || !hex || this.rallyEliminated(owner)) return idle;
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

                this.presentation.pushMonsterDeath(building.id);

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

        const floatText = this.pushFloatText({ kind: ZCCombatFloatTextKind.Damage, owner: unit.owner, value: result.damageBeforeHpCap,
            appliedDamage: result.applied,
            x: center.x, y: center.y, durationSeconds: this.rules.floatTextDamageSeconds ?? FLOAT_TEXT_DAMAGE_SECONDS });
        if (ZCDC_LOG_DAMAGE_FLOAT) {
            console.info('[伤害飘字][飘字]', {
                sourceId: unit.id, targetKind: ZCCombatTargetKind.Building, targetId: building.id, incomingDamage: damage, applied: result.applied,
                floatTextId: floatText?.id, kind: floatText?.kind, value: floatText?.value ?? null,
            });
        }

        this.pushStructureHitFx(unit.id, defender, result.applied, center, ZCCombatTargetKind.Building);
        if (!result.killed) return;
        if (defender !== 'neutral') this.captainSystem.onBuildingDestroyed(this.state, defender, building.id);
        if (summonsDefenceBoss) this.spawnDueDefenceWaves(true);
        if (!this.pveDefence && this.developedCount(unit.owner) === 0) building.owner = 'neutral';
        if (!this.pveDefence && defender !== 'neutral' && this.developedCount(defender) === 0) {

            this.recordDefeat(defender);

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

        this.presentation.pushBuildingDestruction(building.id);
        this.grantGold(unit.owner, this.rules.destroyBuildingGoldReward,
            center.x, center.y, FLOAT_TEXT_GOLD_SECONDS);
        this.refreshTileStates();
    }

    private runEnemyAI(regularDue: boolean, managedDue: boolean): void {
        const auto = this.config.map.rallyAutoJoin;
        for (let i = 1; i < this.activeOwners.length; i++) {
            const owner = this.activeOwners[i];
            if (auto && auto.owners.includes(owner) ? !managedDue : !regularDue) continue;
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

    recordSpawnSelection(): void {
        for (const owner of this.activeOwners) {
            if (this.frameEvents.some((event) => event.op === FRAME_OP_SPAWN && event.owner === owner)) continue;
            this.pushFrameEvent(owner, FRAME_OP_SPAWN, [this.homeId(owner)]);
        }
    }

    private pushFrameEvent(owner: ZCOwner, op: number, params: number[]): void {
        this.frameEvents.push({ frameId: Math.round(this.state.elapsedSeconds * 1000), owner, op, params });
    }

    private commitHexDevelopment(hexId: number, hasBuilding: boolean, activationRank: number, owner: ZCOwner): void {
        this.territoryCountsReady = false;
        this.tileStatesDirty = true;
        this.invalidateTerrain();
        this.pushHexActivation(hexId, hasBuilding, activationRank, owner);
    }

    private developFor(owner: ZCOwner, hex: ZCHexState): ZCDevelopResult {
        this.pushFrameEvent(owner, FRAME_OP_DEVELOP, [hex.id]);
        const forced = owner === ZCOwner.Player ? this.debugDraw : null;
        const result = ZCDevelopmentSystem.develop(
            this.state, owner, hex, this.deckFor(owner), this.config, this.random, this.developmentContext, forced?.card ?? null);

        if (forced && result.card === forced.card && result.building) {
            forced.remaining -= 1;
            if (forced.remaining === 0) this.debugDraw = null;
        }

        this.commitHexDevelopment(hex.id, result.building !== null, result.card ? rarityRank(result.card.rarity) : 0, owner);
        if (!result.card) {
            this.refreshTileStates();
            return this.success();
        }
        const card = result.card;
        if (!result.building) {
            this.refreshTileStates();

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

        if (hex.constructionRemainingSeconds <= 0) this.scheduleFirstBarracksUnit(hex.id);
        return { ok: true, message: `抽到${rarityDisplayName(card.rarity)}卡【${card.name}】`, cardRarity: card.rarity };
    }

    private spawnFirstBarracksUnit(hex: ZCHexState): void {
        ZCEconomySystem.spawnFirstBarracksUnit(this.state, hex, this.economyContext);
    }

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

    private remainingHexPresentationSeconds(hexId: number): number {
        const activation = this.activationOf(hexId);
        if (!activation) return 0;
        return Math.max(0, activation.startedAt + ZC_CARD_START_SECONDS - this.state.elapsedSeconds);
    }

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
        towerDefenceSpawn = false,
        spawnPoint: { x: number; y: number } | null = null,
    ): ZCUnitState | null {
        if (!card.unitId || (!ignoreUnitCap && this.unitCount(owner) >= this.rules.unitCapPerSide)) return null;
        const definition = this.effectiveUnitDefinitionFor(owner, card.unitId);
        const spawnCenter = this.hexCenter(hexId);
        const facing = this.facingTowardGoal(owner, hexId);
        let spawnX: number;
        let spawnY: number;
        if (spawnPoint) {

            spawnX = spawnPoint.x;
            spawnY = spawnPoint.y;
        } else {

            const spawnAngle = this.random() * Math.PI * 2;
            if (towerDefenceSpawn) {
                const radius = Math.sqrt(this.random()) * ZC_DEFENCE_SPAWN_RADIUS;
                spawnX = spawnCenter.x + Math.cos(spawnAngle) * radius;
                spawnY = spawnCenter.y + Math.sin(spawnAngle) * radius;
            } else {
                spawnX = spawnCenter.x + Math.cos(spawnAngle) * SPAWN_OFFSET_RADIUS;
                spawnY = spawnCenter.y + Math.sin(spawnAngle) * SPAWN_OFFSET_RADIUS;
            }
        }
        const bonuses = this.bonusesFor(owner);
        const tierMultiplier = 1 + (tier - 1) * this.rules.unitHpPerTier;
        const maxHp = Math.max(1, Math.round(definition.maxHp * bonuses.unitHpMultiplier * tierMultiplier));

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

        if (zcIsMissileWatchUnit(unit.unitId)) {
            missileLog('模型', `镭射飞龙上场：#${unit.id} owner=${unit.owner} hp=${maxHp}`
                + ` 位置=(${spawnX.toFixed(1)},${spawnY.toFixed(1)}) t=${this.state.elapsedSeconds.toFixed(1)}s`);
        }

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

    private goalHomeId(owner: ZCOwner, fromHexId: number): number {
        const candidates = this.activeOwners
            .filter((candidate) => !sameSide(this.config.map, candidate, owner) && this.developedCount(candidate) > 0)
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

    private chargeArtifactFromDevelopment(hexId: number): void {
        const usesBefore = this.state.artifactReadyUses;
        const chargeBefore = this.state.artifactCharge;
        ZCArtifactSystem.chargeFromDevelopment(this.state, this.rules);
        const gainedUse = this.state.artifactReadyUses > usesBefore;
        const gainedCharge = this.state.artifactCharge - chargeBefore;
        if (!gainedUse && !(gainedCharge > 0)) return;
        this.presentation.pushArtifactChargeGain({
            now: this.state.elapsedSeconds,
            hexId,
            amount: gainedUse ? Math.max(0, this.rules.artifactChargePerDevelopment) : gainedCharge,
        });
    }

    private refreshTileStates(): void {
        if (!this.tileStatesDirty) return;
        this.tileStatesDirty = false;
        this.claimAdjacentNeutralResources();

        ZCTileSystem.refresh(this.state, this.config.map);

        this.territoryCountsReady = false;
    }

    private claimAdjacentNeutralResources(): void {
        this.neutralFeatures.claim(this.state);
        ZCDevelopmentSystem.claimAdjacentNeutralResources(
            this.state, this.config.map, this.activeOwners, this.developmentContext, (hexId, itemId, owner) => {
                this.tileStatesDirty = true;
                this.invalidateTerrain();

                if (isZCNeutralResourceBuilding(neutralResourceItemOf(itemId))) {
                    this.pushHexActivation(hexId, false, 0, owner);
                }
            });
    }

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

    get winner(): ZCOwner | null {
        return this.matchWinner;
    }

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
        devLog(`[金矿诊断] ${owner} ${card.id} ${levelText} → 每次产金 ${amount ?? (card.buildDigGoldNum ?? 0)}`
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
