import { ZCTileSystem } from './systems/ZCTileSystem';
import { ZCArtifactSystem } from './systems/ZCArtifactSystem';
import { isCaptainAnchor } from './systems/ZCCaptainSystem';
import { ZCEconomySystem } from './systems/ZCEconomySystem';
import { ZCCardType, ZC_CARD_TYPES, ZCCombatEventType } from './ZCCombatCatalog';
import type { DeepReadonly, OwnerNumberRecord, ZCHexState, ZCSnapshot, ZCUnitState } from './ZCGameTypes';
import {
    ZCBuildingType, ZCCombatAudioCue, ZCCombatFloatTextKind, ZCCombatTargetKind,
    ZCGameStatus, ZCTileState, ZCUnitBattleState,
} from './ZCGameTypes';
import { ownersForPlayerCount, type ZCFaction, ZCOwner } from './ZCMapConfig';
import type { ZCMatchConfig } from './ZCMatchConfig';
import { resolveZCUnitDefinition } from './ZCModifierRuntime';
import { createPvpTileTypes, tileTypeFromLegacyHex, ZCPvpTileType } from './ZCPvpTileRules';
import { ZCStatusSystem } from './ZCStatusEffect';
import { ZC_GATE_EFFECTS, neutralResourceItemOf, ZCNeutralResourceType } from './ZCNeutralResourceGroup';

export type ZCSnapshotLoadResult =
    | { ok: true; snapshot: ZCSnapshot }
    | { ok: false; errors: readonly string[] };

const PROJECTILE_LAUNCH_HORIZON_SECONDS = 0.2;

const COMBAT_AUDIO_CUES = Object.values(ZCCombatAudioCue);

const BUILT_CARD_TYPES = ZC_CARD_TYPES.filter(
    (type): type is Exclude<ZCCardType, ZCCardType.Captain> => type !== ZCCardType.Captain,
);

function createTypeCounts(): Record<Exclude<ZCCardType, ZCCardType.Captain>, number> {
    return {
        [ZCCardType.Mine]: 0,
        [ZCCardType.Barracks]: 0,
        [ZCCardType.Tower]: 0,
        [ZCCardType.Wall]: 0,
        [ZCCardType.Hq]: 0,
    };
}

function ownerNumbers(owners: readonly ZCOwner[], value = 0): OwnerNumberRecord {
    return Object.fromEntries(owners.map((owner) => [owner, value])) as OwnerNumberRecord;
}

function ownerTypeCounts(owners: readonly ZCOwner[]): ZCSnapshot['builtTypeCounts'] {
    return Object.fromEntries(owners.map((owner) => [owner, createTypeCounts()])) as ZCSnapshot['builtTypeCounts'];
}

function oneOf(values: readonly string[], value: unknown): boolean {
    return typeof value === 'string' && values.includes(value);
}

export class ZCSnapshotCodec {

    private static readonly LEGACY_CAPTURE_MAX_SECONDS = 1;

    static createInitialState(match: ZCMatchConfig, random: () => number = Math.random): ZCSnapshot {
        const rules = match.rules;
        const owners = ownersForPlayerCount(match.map.playerCount ?? 2);

        const homeIds: readonly number[] = match.map.homes?.length
            ? match.map.homes
            : [match.map.playerHomeId, match.map.enemyHomeId].filter((id) => Number.isInteger(id)) as number[];
        const tileTypes = createPvpTileTypes(random, match);
        const resolvedResources = new Map((match.map.resolvedResources ?? []).map((item) => [item.hexId, item.itemId]));

        const homeOwnerById = new Map<number, ZCOwner>();
        const homeNeighborOwner = new Map<number, ZCOwner>();
        homeIds.forEach((homeId, index) => {
            if (homeId < 0) return;
            const homeOwner = owners[index];
            homeOwnerById.set(homeId, homeOwner);
            const homeConfig = match.map.hexes[homeId];
            for (const neighborId of homeConfig?.neighbors ?? []) {
                if (!homeNeighborOwner.has(neighborId)) homeNeighborOwner.set(neighborId, homeOwner);
            }
        });
        const hexes = match.map.hexes.map((config): ZCHexState => {
            const neutralResourceId = resolvedResources.get(config.id) ?? null;

            const homeOwner = homeOwnerById.get(config.id);
            const neighborOwner = homeOwner === undefined ? homeNeighborOwner.get(config.id) : undefined;
            const isHome = homeOwner !== undefined;
            const owner: ZCFaction = neutralResourceId !== null ? 'neutral'
                : homeOwner ?? neighborOwner ?? match.map.owners[config.id];
            const building: ZCBuildingType = isHome ? ZCBuildingType.Hq : ZCBuildingType.None;
            const maxHp = homeOwner === undefined ? 0 : match.ownerHqMaxHp?.[homeOwner] ?? rules.hqMaxHp;

            const tileType = isHome || !config.playable ? null
                : neutralResourceId !== null ? ZCPvpTileType.AllRandom : tileTypes[config.id];
            const hex: ZCHexState = {
                id: config.id,
                owner,
                state: isHome ? ZCTileState.Developed
                    : owner === 'neutral' && config.playable ? ZCTileState.Occupiable : ZCTileState.Occupied,
                building,
                tier: isHome ? 1 : 0,
                hp: maxHp,
                maxHp,
                wallHp: 0,
                wallMaxHp: 0,
                wallBreachedEdge: null,
                developmentCost: tileType ? match.tiles[tileType].price : 25,
                tileType,
                developmentResolved: isHome,
                cardId: null,
                neutralResourceId,
                constructionRemainingSeconds: 0,
                constructionTotalSeconds: 0,
                captureOwner: null,
                captureSeconds: 0,
            };
            if (isHome) ZCTileSystem.finishDevelopment(hex, match);
            return hex;
        });
        return {
            version: 4,
            mapId: match.map.id,
            configHash: match.configHash ?? 'legacy',
            elapsedSeconds: 0,
            pendingSeconds: 0,
            durationSeconds: rules.matchDurationSeconds,
            playerGold: rules.initialGold,
            enemyGold: rules.initialGold,
            goldByOwner: ownerNumbers(owners, rules.initialGold),
            artifactReadyUses: 0,
            artifactCharge: 0,
            artifactCooldown: 0,
            enemyFrozenSeconds: 0,
            artifactPendingAt: [],
            status: ZCGameStatus.Playing,
            resultReason: '',
            hexes,
            units: [],
            nextUnitId: 1,
            incomeClock: 0,
            aiClock: 0,
            towerClock: 0,
            spawnClocks: {},
            drawCursor: ownerNumbers(owners),
            allRandomNonGoldDraws: ownerNumbers(owners),
            builtTypeCounts: ownerTypeCounts(owners),
            combatEvents: [],
            projectiles: [],
            nextCombatEventId: 1,
            statusEffects: { nextUid: 1, units: [] },
            groundZones: [],
        };
    }

    static errors(value: unknown, config: ZCMatchConfig): string[] {
        const errors: string[] = [];
        const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
        const nonnegative = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
        const integer = (v: unknown) => nonnegative(v) && Number.isSafeInteger(v);
        const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
        const check = (ok: boolean, path: string) => { if (!ok) errors.push(path); };
        if (!record(value)) return ['snapshot'];
        const data = value;
        const owners = ownersForPlayerCount(config.map.playerCount ?? 2);
        const ownerSet = new Set<string>(owners);
        const combatFloatTextKinds = new Set<string>(Object.values(ZCCombatFloatTextKind));
        check(data.version === 4, 'version');
        check(data.mapId === config.map.id, 'mapId');
        check(data.configHash === undefined || data.configHash === (config.configHash ?? 'legacy'), 'configHash');
        for (const key of ['elapsedSeconds', 'playerGold', 'enemyGold', 'incomeClock', 'aiClock', 'towerClock']) {
            check(nonnegative(data[key]), key);
        }
        check(data.goldByOwner === undefined || record(data.goldByOwner)
            && owners.every((owner) => nonnegative(data.goldByOwner[owner])), 'goldByOwner');
        check(nonnegative(data.durationSeconds) && data.durationSeconds > 0, 'durationSeconds');
        check(optional(data.pendingSeconds, nonnegative), 'pendingSeconds');
        check(optional(data.nextDefenceWaveIndex, (index) => typeof index === 'number' && integer(index)
            && index <= (config.pveDefence?.waves.length ?? 0)), 'nextDefenceWaveIndex');
        check(oneOf(Object.values(ZCGameStatus), data.status), 'status');
        check(typeof data.resultReason === 'string', 'resultReason');
        check(record(data.spawnClocks) && Object.entries(data.spawnClocks).every(([key, clock]) => (
            /^(?:(?:mine|barracks|tower|hq|captain):)?[0-9]+$/.test(key)
            && Number(key.split(':').pop()) < config.map.hexes.length && nonnegative(clock)
        )), 'spawnClocks');
        for (const key of ['drawCursor', 'allRandomNonGoldDraws']) {
            check(key === 'allRandomNonGoldDraws' && data[key] === undefined
                || record(data[key]) && owners.every((owner) => integer(data[key][owner])), key);
        }
        check(record(data.builtTypeCounts) && owners.every((owner) => (
            record(data.builtTypeCounts[owner]) && BUILT_CARD_TYPES.every((type) => integer(data.builtTypeCounts[owner][type]))
        )), 'builtTypeCounts');
        const validHexId = (id: unknown) => integer(id) && !!config.map.hexes[id as number]?.playable;
        const reference = (id: unknown) => id === null || validHexId(id);
        if (!Array.isArray(data.hexes) || data.hexes.length !== config.map.hexes.length) errors.push('hexes');
        else data.hexes.forEach((hex: unknown, index: number) => {
            const path = `hexes[${index}]`;
            if (!record(hex)) { errors.push(path); return; }
            check(hex.id === index, `${path}.id`);
            check(hex.owner === 'neutral' || ownerSet.has(hex.owner), `${path}.owner`);
            check(oneOf(Object.values(ZCTileState), hex.state), `${path}.state`);
            check(oneOf(Object.values(ZCBuildingType), hex.building), `${path}.building`);
            check(integer(hex.tier), `${path}.tier`);
            for (const key of ['hp', 'maxHp', 'developmentCost']) check(nonnegative(hex[key]), `${path}.${key}`);
            check(optional(hex.wallBurstDone, v => typeof v === 'boolean'), `${path}.wallBurstDone`);
            for (const key of ['wallHp', 'wallMaxHp', 'constructionRemainingSeconds', 'constructionTotalSeconds']) {
                check(optional(hex[key], nonnegative), `${path}.${key}`);
            }
            check(optional(hex.wallLevel, v => integer(v) && (v as number) <= 0xffffffff), `${path}.wallLevel`);
            check(optional(hex.wallBreachedEdge, (v) => v === null || integer(v) && (v as number) <= 5), `${path}.wallBreachedEdge`);
            check(optional(hex.developmentResolved, (v) => typeof v === 'boolean'), `${path}.developmentResolved`);
            check(optional(hex.captureOwner, v => v === null || typeof v === 'string' && ownerSet.has(v)), `${path}.captureOwner`);
            const captureMax = Math.max(config.rules.captureSeconds, ZCSnapshotCodec.LEGACY_CAPTURE_MAX_SECONDS);
            check(optional(hex.captureSeconds, v => nonnegative(v) && v <= captureMax), `${path}.captureSeconds`);
            if (nonnegative(hex.captureSeconds) && hex.captureSeconds > 0) check(typeof hex.captureOwner === 'string' && ownerSet.has(hex.captureOwner), `${path}.captureOwner`);
            check(hex.cardId === null || typeof hex.cardId === 'string', `${path}.cardId`);
            check(optional(hex.towerId, v => integer(v) && (v as number) > 0 && (v as number) <= 0xffffffff), `${path}.towerId`);
            check(optional(hex.neutralResourceId, (v) => v === null || Number.isInteger(v)), `${path}.neutralResourceId`);
            if (hex.neutralFeature !== undefined) {
                const feature = hex.neutralFeature;
                check(record(feature), `${path}.neutralFeature`);
                if (record(feature)) {
                    const prefix = `${path}.neutralFeature`;
                    check(typeof feature.claimed === 'boolean', `${prefix}.claimed`);
                    check(optional(feature.effect, v => oneOf(ZC_GATE_EFFECTS, v)), `${prefix}.effect`);
                    for (const key of ['readyAt', 'windowUntil', 'nextAttackAt', 'cooldownSeconds', 'startedAt', 'lineProgress', 'lineDamage', 'portalAt']) check(optional(feature[key], nonnegative), `${prefix}.${key}`);
                    check(optional(feature.awake, v => typeof v === 'boolean'), `${prefix}.awake`);
                    check(optional(feature.monsterFacing, v => v === -1 || v === 1), `${prefix}.monsterFacing`);
                    check(optional(feature.monsterResourceId, v => integer(v) && !!neutralResourceItemOf(Number(v))), `${prefix}.monsterResourceId`);
                    for (const key of ['unlockedOwners', 'focusOwners']) check(optional(feature[key], v => Array.isArray(v)
                        && new Set(v).size === v.length && v.every(owner => ownerSet.has(owner))), `${prefix}.${key}`);
                    check(optional(feature.focusReadyAt, v => record(v) && Object.entries(v).every(([owner, at]) => ownerSet.has(owner) && nonnegative(at))), `${prefix}.focusReadyAt`);
                    check(optional(feature.retaliationUnitIds, v => Array.isArray(v) && new Set(v).size === v.length
                        && v.every(id => integer(id) && id > 0)), `${prefix}.retaliationUnitIds`);
                    for (const key of ['attackStartedAt', 'disengagedAt', 'regenUpdatedAt']) check(optional(feature[key], v => nonnegative(v)
                        && Number(v) <= value.elapsedSeconds), `${prefix}.${key}`);
                    check(optional(feature.attackTargetUnitId, v => integer(v) && Number(v) > 0
                        && feature.attackStartedAt !== undefined), `${prefix}.attackTargetUnitId`);
                    if (Array.isArray(feature.focusOwners)) check(feature.focusOwners.every(owner => Array.isArray(feature.unlockedOwners)
                        && feature.unlockedOwners.includes(owner)), `${prefix}.focusOwners.unlocked`);
                    if (feature.patrol !== undefined) {
                        const patrol = feature.patrol;
                        const cells = config.map.resourcePoints?.find(point => point.row * config.map.columns + point.column === hex.id)?.patrolCells;
                        check(record(patrol), `${prefix}.patrol`);
                        if (record(patrol)) {
                            check(validHexId(patrol.fromHexId) && validHexId(patrol.toHexId)
                                && !!cells?.includes(patrol.fromHexId) && !!cells.includes(patrol.toHexId)
                                && (patrol.fromHexId === patrol.toHexId || config.map.hexes[patrol.fromHexId]?.neighbors.includes(patrol.toHexId)), `${prefix}.patrol.cells`);
                            check(nonnegative(patrol.startedAt) && patrol.startedAt <= value.elapsedSeconds && nonnegative(patrol.durationSeconds)
                                && (patrol.durationSeconds > 0 || patrol.fromHexId === patrol.toHexId), `${prefix}.patrol.time`);
                            check(optional(patrol.pausedAt, v => nonnegative(v) && v >= patrol.startedAt && v <= value.elapsedSeconds), `${prefix}.patrol.pausedAt`);
                        }
                    }
                    check(optional(feature.mowerOwner, v => typeof v === 'string' && ownerSet.has(v)), `${prefix}.mowerOwner`);
                    check(optional(feature.usesRemaining, v => integer(v) && nonnegative(v)), `${prefix}.usesRemaining`);
                    check(optional(feature.gateId, v => integer(v) && Number(v) > 0), `${prefix}.gateId`);
                    check(optional(feature.hitUnitIds, v => Array.isArray(v) && v.every(id => integer(id) && id > 0)), `${prefix}.hitUnitIds`);
                    check(optional(feature.portalExitId, validHexId), `${prefix}.portalExitId`);
                    check(optional(feature.targetUnitId, v => v === null || typeof v === 'number' && integer(v) && v > 0), `${prefix}.targetUnitId`);
                    check(optional(feature.lineHexIds, v => Array.isArray(v) && v.every(validHexId)), `${prefix}.lineHexIds`);
                    check(optional(feature.insideUnitIds, v => Array.isArray(v) && v.every(id => integer(id) && id > 0)), `${prefix}.insideUnitIds`);
                    if (feature.startedAt !== undefined) {
                        check(Array.isArray(feature.lineHexIds) && Array.isArray(feature.hitUnitIds)
                            && nonnegative(feature.lineProgress) && nonnegative(feature.lineDamage)
                            && Number(feature.lineProgress) <= feature.lineHexIds.length
                            && typeof feature.mowerOwner === 'string' && ownerSet.has(feature.mowerOwner), `${prefix}.mower`);
                    }
                    if (neutralResourceItemOf(hex.neutralResourceId)?.resourceType === ZCNeutralResourceType.Gate) {
                        check(oneOf(ZC_GATE_EFFECTS, feature.effect), `${prefix}.effect`);
                        check(nonnegative(feature.readyAt) && nonnegative(feature.windowUntil), `${prefix}.readyAt`);
                        check(Array.isArray(feature.insideUnitIds), `${prefix}.insideUnitIds`);
                        const config = neutralResourceItemOf(hex.neutralResourceId).feature;
                        check(optional(feature.gateId, id => config.gates.some(gate => gate.id === id && gate.effect === feature.effect)), `${prefix}.gateId`);
                    }
                    if (neutralResourceItemOf(hex.neutralResourceId)?.resourceType === ZCNeutralResourceType.Portal) {
                        const config = neutralResourceItemOf(hex.neutralResourceId).feature;
                        check(optional(feature.usesRemaining, value => integer(value) && Number(value) >= 0 && Number(value) <= config.uses), `${prefix}.usesRemaining`);
                    }
                }
            }
            check(optional(hex.tileType, (v) => v === null || typeof v === 'number' && Object.prototype.hasOwnProperty.call(config.tiles, v)), `${path}.tileType`);
            const mapHex = config.map.hexes[index];
            if (!mapHex.playable) {
                check(hex.owner === 'neutral', `${path}.owner`);
                check(hex.building === ZCBuildingType.None, `${path}.building`);

                check(hex.tileType == null, `${path}.tileType`);
                check((hex.neutralResourceId ?? null) === null, `${path}.neutralResourceId`);
                check((hex.wallHp ?? 0) === 0 && (hex.wallMaxHp ?? 0) === 0, `${path}.wallHp`);
                check((hex.captureSeconds ?? 0) === 0 && (hex.captureOwner ?? null) === null, `${path}.captureSeconds`);
            }
        });
        const ids = new Set<number>();
        const livingCaptainOwners = new Set<string>();
        const definitions = new Set(config.units.map((unit) => unit.unitId));
        const captainDefinitions = new Set(config.units.filter((unit) => unit.captain).map((unit) => unit.unitId));
        if (!Array.isArray(data.units)) errors.push('units');
        else data.units.forEach((unit: unknown, index: number) => {
            const path = `units[${index}]`;
            if (!record(unit)) { errors.push(path); return; }
            check(integer(unit.id) && unit.id > 0 && !ids.has(unit.id), `${path}.id`);
            ids.add(unit.id);
            check(ownerSet.has(unit.owner), `${path}.owner`);
            check(definitions.has(unit.unitId), `${path}.unitId`);
            check(typeof unit.cardId === 'string', `${path}.cardId`);
            check(validHexId(unit.sourceHexId), `${path}.sourceHexId`);
            check(reference(unit.targetHexId), `${path}.targetHexId`);
            check(integer(unit.tier) && unit.tier > 0, `${path}.tier`);
            for (const key of ['hp', 'maxHp', 'progress']) check(nonnegative(unit[key]), `${path}.${key}`);
            check(optional(unit.attackMultiplier, (value) => typeof value === 'number' && Number.isFinite(value) && value > 0), `${path}.attackMultiplier`);
            check(optional(unit.shield, nonnegative), `${path}.shield`);
            check(optional(unit.gateSize, v => v === 'shrink' || v === 'enlarge'), `${path}.gateSize`);
            for (const key of ['gateScale', 'gateMoveMultiplier', 'gateAttackSpeedMultiplier', 'gateDamageMultiplier']) {
                check(optional(unit[key], v => nonnegative(v) && v > 0), `${path}.${key}`);
            }
            check(optional(unit.gateHpFlat, nonnegative), `${path}.gateHpFlat`);
            if (unit.portalFlight !== undefined) {
                const flight = unit.portalFlight;
                check(record(flight), `${path}.portalFlight`);
                if (record(flight)) {
                    check(validHexId(flight.fromHexId), `${path}.portalFlight.fromHexId`);
                    check(validHexId(flight.barracksHexId), `${path}.portalFlight.barracksHexId`);
                    check(nonnegative(flight.startedAt) && flight.startedAt <= data.elapsedSeconds, `${path}.portalFlight.startedAt`);
                }
            }
            check(optional(unit.captain, v => typeof v === 'boolean'), `${path}.captain`);
            check(!unit.captain || captainDefinitions.has(unit.unitId), `${path}.captain.unitId`);
            if (unit.captain === true && unit.hp > 0 && unit.battleState !== ZCUnitBattleState.Dead) {
                check(!livingCaptainOwners.has(unit.owner), `${path}.captain.owner`);
                livingCaptainOwners.add(unit.owner);
            }
            check(optional(unit.captainPhase, v => oneOf(['patrol', 'combat', 'return'], v)), `${path}.captainPhase`);
            check(optional(unit.captainAnchorHexId, reference), `${path}.captainAnchorHexId`);
            for (const key of ['captainPatrolX', 'captainPatrolY']) {
                check(optional(unit[key], v => typeof v === 'number' && Number.isFinite(v)), `${path}.${key}`);
            }
            check(optional(unit.captainPatrolWaitUntil, nonnegative), `${path}.captainPatrolWaitUntil`);
            check(optional(unit.neutralReinforcement, v => typeof v === 'boolean'), `${path}.neutralReinforcement`);
            check(optional(unit.defenceBoss, v => typeof v === 'boolean'), `${path}.defenceBoss`);
            if (unit.inheritedStats !== undefined) {
                check(record(unit.inheritedStats), `${path}.inheritedStats`);
                if (record(unit.inheritedStats)) for (const key of ['attack', 'moveSpeed', 'attackInterval', 'attackRange', 'bodyRadius']) {
                    check(nonnegative(unit.inheritedStats[key]), `${path}.inheritedStats.${key}`);
                }
                if (record(unit.inheritedStats)) check(optional(unit.inheritedStats.maxHp, v => nonnegative(v) && Number(v) > 0), `${path}.inheritedStats.maxHp`);
                if (record(unit.inheritedStats)) check(typeof unit.inheritedStats.attackInterval === 'number'
                    && unit.inheritedStats.attackInterval > 0, `${path}.inheritedStats.attackInterval`);
            }
            check(unit.progress <= 1, `${path}.progress`);
            check(optional(unit.battleState, (v) => oneOf(Object.values(ZCUnitBattleState), v)), `${path}.battleState`);
            for (const key of ['targetWallHexId', 'targetBuildingHexId']) check(optional(unit[key], reference), `${path}.${key}`);
            for (const key of ['targetUnitId', 'hatredUnitId']) check(optional(unit[key], (v) => v === null || integer(v) && (v as number) > 0), `${path}.${key}`);

            for (const key of ['stateTime', 'nextAttackAt', 'waitUntil', 'hatredUntil', 'deathRemoveAt', 'completedAttackCount', 'empoweredReadyAt',
                'secondaryReadyAt',
                'shieldExpireAt', 'burstShotsLeft', 'burstNextAt', 'burstInterval', 'burstDamageRate', 'lowHpGuardFiredAt',
                'retaliateSlowPct', 'retaliateUntil', 'selfCastReadyAt', 'strikeReadyAt', 'strikeFiredCount',
                'strikeUntil', 'strikeNextAt', 'strikeRetryAt',

                'dashUntil', 'dashRecoverUntil',

                'blinkReadyAt', 'blinkCloneAt',

                'auraReadyAt',

                'auraFiredCount',

                'counterFiredCount', 'bodyScale',

                'boltReadyAt',

                'trapReadyAt',

                'trapFiredCount',

                'chainReadyAt',

                'summonReadyAt',

                'splashReadyAt',

                'burstReadyAt',

                'venomReadyAt',

                'fanReadyAt', 'singleReadyAt',

                'chargeReadyAt', 'dashReadyAt',

                'windReadyAt',

                'barrageFiredCount',

                'barrageShotsLeft', 'barrageNextAt',

                'castActionUntil', 'castHoldUntil',

                'summonUntil', 'summonMasterId', 'summonSlot', 'summonSlotRadius', 'summonAlpha',
                'summonLeashRadius', 'summonLeashRadiusY',

                'summonFiredCount',

                'teamBuffReadyAt', 'teamBuffWindowEnd', 'teamBuffUntil',
                'teamBuffKillBase', 'teamBuffExtendUsed',

                'killCount',

                'roarReadyAt',

                'stormReadyAt',

                'rayFiredCount',

                'fireFiredCount',

                'dashChainPendingAt', 'dashChainTargetId', 'dashChainIndex']) {
                check(optional(unit[key], nonnegative), `${path}.${key}`);
            }
            for (const key of ['dashX', 'dashY', 'blinkCloneX', 'blinkCloneY',
                'dashChainReturnX', 'dashChainReturnY']) check(optional(unit[key], Number.isFinite), `${path}.${key}`);

            check(optional(unit.dashChainIds, v => Array.isArray(v)
                && v.every(id => integer(id) && (id as number) > 0)
                && new Set(v).size === v.length), `${path}.dashChainIds`);
            check(optional(unit.passiveStatusApplied, (v) => typeof v === 'boolean'), `${path}.passiveStatusApplied`);

            check(optional(unit.summonIndependent, (v) => typeof v === 'boolean'), `${path}.summonIndependent`);
            for (const key of ['freeX', 'freeY', 'facingRadians']) check(optional(unit[key], Number.isFinite), `${path}.${key}`);
            check(optional(unit.marchAngle, (v) => v === null || Number.isFinite(v)), `${path}.marchAngle`);
            check(optional(unit.attackHitDone, (v) => typeof v === 'boolean'), `${path}.attackHitDone`);
            if (unit.chase !== undefined) {
                check(record(unit.chase), `${path}.chase`);
                if (record(unit.chase)) {
                    check(Number.isFinite(unit.chase.x), `${path}.chase.x`);
                    check(Number.isFinite(unit.chase.y), `${path}.chase.y`);
                    check(nonnegative(unit.chase.startedAt) && unit.chase.startedAt <= data.elapsedSeconds, `${path}.chase.startedAt`);
                }
            }

            if (unit.moveStall !== undefined) {
                check(record(unit.moveStall), `${path}.moveStall`);
                if (record(unit.moveStall)) {
                    check(Number.isFinite(unit.moveStall.x), `${path}.moveStall.x`);
                    check(Number.isFinite(unit.moveStall.y), `${path}.moveStall.y`);
                    check(nonnegative(unit.moveStall.since) && unit.moveStall.since <= data.elapsedSeconds, `${path}.moveStall.since`);
                    check(integer(unit.moveStall.retries) && unit.moveStall.retries >= 0, `${path}.moveStall.retries`);
                }
            }
            check(optional(unit.marchSteerHexId, validHexId), `${path}.marchSteerHexId`);
            check(optional(unit.marchPrevHexId, validHexId), `${path}.marchPrevHexId`);
            if (unit.unreachableHex !== undefined) {
                check(record(unit.unreachableHex), `${path}.unreachableHex`);
                if (record(unit.unreachableHex)) {
                    check(validHexId(unit.unreachableHex.id), `${path}.unreachableHex.id`);
                    check(nonnegative(unit.unreachableHex.until), `${path}.unreachableHex.until`);
                }
            }
            if (unit.disengagedUnitIds !== undefined) {
                check(Array.isArray(unit.disengagedUnitIds), `${path}.disengagedUnitIds`);
                if (Array.isArray(unit.disengagedUnitIds)) {
                    const seen = new Set<number>();
                    let valid = true;
                    for (const id of unit.disengagedUnitIds) {
                        if (!integer(id) || id <= 0 || id === unit.id || seen.has(id)) {
                            valid = false;
                            break;
                        }
                        seen.add(id);
                    }
                    check(valid, `${path}.disengagedUnitIds`);
                }
            }
        });
        let maxUnitId = 0;
        for (const id of ids) if (integer(id)) maxUnitId = Math.max(maxUnitId, id);
        check(integer(data.nextUnitId) && data.nextUnitId > maxUnitId, 'nextUnitId');
        const projectileIds = new Set<number>();
        if (data.projectiles !== undefined && !Array.isArray(data.projectiles)) errors.push('projectiles');
        else (data.projectiles ?? []).forEach((projectile: unknown, index: number) => {
            const path = `projectiles[${index}]`;
            if (!record(projectile)) { errors.push(path); return; }
            check(integer(projectile.id) && projectile.id > 0 && !projectileIds.has(projectile.id), `${path}.id`);
            projectileIds.add(projectile.id);
            check(projectile.type === ZCCombatEventType.Projectile, `${path}.type`);
            check(ownerSet.has(projectile.owner), `${path}.owner`);
            check(integer(projectile.sourceUnitId) && projectile.sourceUnitId > 0 && projectile.sourceUnitId < data.nextUnitId, `${path}.sourceUnitId`);
            check(typeof projectile.sourceCardId === 'string', `${path}.sourceCardId`);
            check(oneOf(Object.values(ZCCombatTargetKind), projectile.targetKind), `${path}.targetKind`);
            check(projectile.targetKind === ZCCombatTargetKind.Unit
                ? integer(projectile.targetId) && projectile.targetId > 0 && projectile.targetId < data.nextUnitId
                : validHexId(projectile.targetId), `${path}.targetId`);
            check(projectile.targetUnitId === (projectile.targetKind === ZCCombatTargetKind.Unit ? projectile.targetId : null), `${path}.targetUnitId`);
            for (const key of ['x', 'y', 'previousX', 'previousY', 'fromX', 'fromY', 'toX', 'toY', 'velocityX', 'velocityY']) check(Number.isFinite(projectile[key]), `${path}.${key}`);
            check(Number.isFinite(projectile.velocityX) && Number.isFinite(projectile.velocityY) && Number.isFinite(Math.hypot(projectile.velocityX, projectile.velocityY)) && Math.hypot(projectile.velocityX, projectile.velocityY) > 0, `${path}.velocity`);
            for (const key of ['baseDamage', 'damage', 'radius', 'collisionRadius', 'startedAt']) check(nonnegative(projectile[key]), `${path}.${key}`);

            check(nonnegative(projectile.startedAt)
                && projectile.startedAt <= data.elapsedSeconds + PROJECTILE_LAUNCH_HORIZON_SECONDS,
                `${path}.startedAt`);
            check(nonnegative(projectile.durationSeconds) && projectile.durationSeconds > 0, `${path}.durationSeconds`);
            for (const key of ['canHitAir', 'empowered']) check(typeof projectile[key] === 'boolean', `${path}.${key}`);
            check(optional(projectile.remainingPierces, integer), `${path}.remainingPierces`);

            check(optional(projectile.sizeScale, v => nonnegative(v) && (v as number) > 0), `${path}.sizeScale`);
            check(optional(projectile.pierceFalloff, v => nonnegative(v) && (v as number) <= 1), `${path}.pierceFalloff`);
            check(optional(projectile.executeChance, v => nonnegative(v) && (v as number) <= 1), `${path}.executeChance`);
            check(optional(projectile.criticalHit, v => typeof v === 'boolean'), `${path}.criticalHit`);
            check(optional(projectile.splashRadius, nonnegative), `${path}.splashRadius`);
            check(optional(projectile.splashFalloff, v => nonnegative(v) && (v as number) <= 1), `${path}.splashFalloff`);
            check(optional(projectile.legacyBuffs, (value) => Array.isArray(value) && value.every((buff) =>
                record(buff) && typeof buff.legacyKey === 'string' && record(buff.params)
    && optional(buff.sourceAttack, nonnegative))), `${path}.legacyBuffs`);
            check(optional(projectile.zoneDamage, nonnegative), `${path}.zoneDamage`);
            check(optional(projectile.zoneDuration, nonnegative), `${path}.zoneDuration`);
            check(optional(projectile.zoneWaves, integer), `${path}.zoneWaves`);
            check(optional(projectile.zoneSlow, v => nonnegative(v) && (v as number) <= 1), `${path}.zoneSlow`);
            check(optional(projectile.hitUnitIds, v => Array.isArray(v)
                && v.every(id => integer(id) && (id as number) > 0 && (id as number) < data.nextUnitId)
                && new Set(v).size === v.length), `${path}.hitUnitIds`);

            check(optional(projectile.allyHealPct, v => nonnegative(v) && (v as number) <= 1), `${path}.allyHealPct`);
            check(optional(projectile.allyHealLeft, nonnegative), `${path}.allyHealLeft`);
            check(optional(projectile.allyHealIds, v => Array.isArray(v)
                && v.every(id => integer(id) && (id as number) > 0 && (id as number) < data.nextUnitId)
                && new Set(v).size === v.length), `${path}.allyHealIds`);
            check(integer(projectile.skillId), `${path}.skillId`);
            for (const key of ['skillName']) check(typeof projectile[key] === 'string', `${path}.${key}`);
            for (const key of ['effectKey', 'projectileKey']) check(projectile[key] === null || typeof projectile[key] === 'string', `${path}.${key}`);
            check(optional(projectile.effectPrefabPath, v => v === null || typeof v === 'string'), `${path}.effectPrefabPath`);

            check(optional(projectile.burstRadius, nonnegative), `${path}.burstRadius`);
            check(optional(projectile.burstDamage, nonnegative), `${path}.burstDamage`);
            check(optional(projectile.burstSecondDamage, nonnegative), `${path}.burstSecondDamage`);
            check(optional(projectile.burstSecondDelay, nonnegative), `${path}.burstSecondDelay`);
            check(optional(projectile.burstEffectSeconds, nonnegative), `${path}.burstEffectSeconds`);

            check(optional(projectile.quakeDamage, nonnegative), `${path}.quakeDamage`);
            check(optional(projectile.quakeRadius, nonnegative), `${path}.quakeRadius`);
            check(optional(projectile.quakeEffectSeconds, nonnegative), `${path}.quakeEffectSeconds`);

            for (const key of ['ignoresMidAirCollision', 'explodeOnArrival']) {
                check(optional(projectile[key], v => typeof v === 'boolean'), `${path}.${key}`);
            }
            check(optional(projectile.arriveRadius, nonnegative), `${path}.arriveRadius`);
            check(optional(projectile.arriveDamage, nonnegative), `${path}.arriveDamage`);

            check(optional(projectile.hurricaneRadius, nonnegative), `${path}.hurricaneRadius`);
            check(optional(projectile.hurricaneSeconds, nonnegative), `${path}.hurricaneSeconds`);
            check(optional(projectile.hurricaneDamage, nonnegative), `${path}.hurricaneDamage`);
            check(optional(projectile.hurricanePrefabPath, v => v === null || typeof v === 'string'), `${path}.hurricanePrefabPath`);

            check(optional(projectile.impactEffectScale, v => nonnegative(v) && (v as number) > 0), `${path}.impactEffectScale`);
            check(optional(projectile.audioCue, v => oneOf(COMBAT_AUDIO_CUES, v)), `${path}.audioCue`);
        });
        check(optional(data.groundZones, v => Array.isArray(v)), 'groundZones');
        if (Array.isArray(data.groundZones)) data.groundZones.forEach((zone: unknown, index: number) => {
            const path = `groundZones[${index}]`;
            if (!record(zone)) { errors.push(path); return; }
            for (const key of ['x', 'y']) check(Number.isFinite(zone[key]), `${path}.${key}`);
            for (const key of ['chaseGoalX', 'chaseGoalY']) {
                check(optional(zone[key], Number.isFinite), `${path}.${key}`);
            }
            for (const key of ['radius', 'remainingSeconds', 'nextWaveAt', 'waveInterval', 'damage']) check(nonnegative(zone[key]), `${path}.${key}`);
            check(ownerSet.has(zone.owner), `${path}.owner`);
            check(integer(zone.sourceUnitId) && zone.sourceUnitId > 0 && zone.sourceUnitId < data.nextUnitId, `${path}.sourceUnitId`);
            check(integer(zone.skillId), `${path}.skillId`);
            check(typeof zone.skillName === 'string', `${path}.skillName`);
            check(integer(zone.wavesLeft), `${path}.wavesLeft`);
            check(nonnegative(zone.slowRatio) && zone.slowRatio <= 1, `${path}.slowRatio`);
            check(optional(zone.floatTextKind, v => combatFloatTextKinds.has(String(v))), `${path}.floatTextKind`);
            check(optional(zone.effectPrefabPath, v => v === null || typeof v === 'string'), `${path}.effectPrefabPath`);
            check(optional(zone.expireDamage, nonnegative), `${path}.expireDamage`);
            check(optional(zone.expireStatusId, v => typeof v === 'string'), `${path}.expireStatusId`);
            check(optional(zone.expireStatusDuration, nonnegative), `${path}.expireStatusDuration`);
            check(optional(zone.casterLiftPx, nonnegative), `${path}.casterLiftPx`);

            check(optional(zone.moveVelocityX, Number.isFinite), `${path}.moveVelocityX`);
            check(optional(zone.moveVelocityY, Number.isFinite), `${path}.moveVelocityY`);
            check(optional(zone.maxHits, v => integer(v) && (v as number) >= 0), `${path}.maxHits`);
            check(optional(zone.hitUnitIds, v => Array.isArray(v)
                && v.every(id => integer(id) && (id as number) > 0)), `${path}.hitUnitIds`);

            check(optional(zone.hitOncePerUnit, v => typeof v === 'boolean'), `${path}.hitOncePerUnit`);

            check(optional(zone.damageFalloff, v => nonnegative(v) && (v as number) <= 1), `${path}.damageFalloff`);

            check(optional(zone.approachSpeed, nonnegative), `${path}.approachSpeed`);
            check(optional(zone.approachTargetId, v => integer(v) && (v as number) > 0), `${path}.approachTargetId`);
            check(optional(zone.sprintRange, nonnegative), `${path}.sprintRange`);
            check(optional(zone.sprintSpeed, nonnegative), `${path}.sprintSpeed`);
            check(optional(zone.sprinting, v => typeof v === 'boolean'), `${path}.sprinting`);
            check(optional(zone.visualAnimation, v => typeof v === 'string'), `${path}.visualAnimation`);

            check(optional(zone.followUnitId, v => integer(v) && (v as number) > 0), `${path}.followUnitId`);

            check(optional(zone.followForward, nonnegative), `${path}.followForward`);

            check(optional(zone.hitStatusId, v => typeof v === 'string'), `${path}.hitStatusId`);
            check(optional(zone.hitStatusChance, v => nonnegative(v) && (v as number) <= 1), `${path}.hitStatusChance`);
            check(optional(zone.hitStatusSeconds, nonnegative), `${path}.hitStatusSeconds`);

            check(optional(zone.contactRadius, nonnegative), `${path}.contactRadius`);
            check(optional(zone.contactDamage, nonnegative), `${path}.contactDamage`);
            check(optional(zone.expirePrefabPath, v => v === null || typeof v === 'string'), `${path}.expirePrefabPath`);
            check(optional(zone.expireFxSeconds, nonnegative), `${path}.expireFxSeconds`);

            check(optional(zone.expireEffectScale, v => nonnegative(v) && (v as number) > 0), `${path}.expireEffectScale`);
            check(optional(zone.visualDelaySeconds, nonnegative), `${path}.visualDelaySeconds`);
            check(optional(zone.waveMaxTargets, v => integer(v) && (v as number) >= 0), `${path}.waveMaxTargets`);

            check(optional(zone.rectHalfLength, nonnegative), `${path}.rectHalfLength`);
            check(optional(zone.rectHalfHeight, nonnegative), `${path}.rectHalfHeight`);

            check(optional(zone.angleDegrees, Number.isFinite), `${path}.angleDegrees`);

            check(optional(zone.facingLeft, v => typeof v === 'boolean'), `${path}.facingLeft`);
            check(optional(zone.visualLiftPx, nonnegative), `${path}.visualLiftPx`);

            check(optional(zone.flightSeconds, nonnegative), `${path}.flightSeconds`);

            check(optional(zone.flightTotalSeconds, nonnegative), `${path}.flightTotalSeconds`);
            check(optional(zone.flightArcPx, nonnegative), `${path}.flightArcPx`);

            check(optional(zone.flightVisualPath, v => v === null || typeof v === 'string'), `${path}.flightVisualPath`);
            check(optional(zone.expireRequiresContact, v => typeof v === 'boolean'), `${path}.expireRequiresContact`);
            check(optional(zone.contactTriggered, v => typeof v === 'boolean'), `${path}.contactTriggered`);

            check(optional(zone.wanderSpeed, nonnegative), `${path}.wanderSpeed`);
            check(optional(zone.wanderTurnSeconds, nonnegative), `${path}.wanderTurnSeconds`);
            check(optional(zone.wanderNextTurnAt, nonnegative), `${path}.wanderNextTurnAt`);

            check(optional(zone.wanderAngleRadians, Number.isFinite), `${path}.wanderAngleRadians`);

            check(optional(zone.wanderTurnRate, Number.isFinite), `${path}.wanderTurnRate`);
            check(optional(zone.pullSpeed, nonnegative), `${path}.pullSpeed`);
            check(optional(zone.pullRadius, nonnegative), `${path}.pullRadius`);

            check(optional(zone.effectScale, v => nonnegative(v) && (v as number) > 0), `${path}.effectScale`);

            check(optional(zone.arriveWander, v => typeof v === 'boolean'), `${path}.arriveWander`);

            check(optional(zone.approachSeconds, nonnegative), `${path}.approachSeconds`);

            check(optional(zone.growFrom, v => nonnegative(v) && (v as number) <= 1), `${path}.growFrom`);
        });

        check(optional(data.pendingSummons, Array.isArray), 'pendingSummons');
        if (Array.isArray(data.pendingSummons)) {
            data.pendingSummons.forEach((entry: unknown, index: number) => {
                const path = `pendingSummons[${index}]`;
                if (!record(entry)) { errors.push(path); return; }
                check(nonnegative(entry.fxAtSeconds) && nonnegative(entry.spawnAtSeconds)
                    && entry.spawnAtSeconds + 1e-9 >= entry.fxAtSeconds, `${path}.spawnAtSeconds`);
                check(optional(entry.fxPlayed, (v) => typeof v === 'boolean'), `${path}.fxPlayed`);
                check(typeof entry.owner === 'string' && ownerSet.has(entry.owner), `${path}.owner`);
                check(typeof entry.cardId === 'string' && entry.cardId.length > 0, `${path}.cardId`);
                check(integer(entry.tier) && (entry.tier as number) >= 1, `${path}.tier`);
                check(integer(entry.sourceHexId) && (entry.sourceHexId as number) >= 0, `${path}.sourceHexId`);
                check(integer(entry.masterId) && (entry.masterId as number) > 0, `${path}.masterId`);
                check(integer(entry.skillId) && (entry.skillId as number) >= 0, `${path}.skillId`);
                check(typeof entry.skillName === 'string', `${path}.skillName`);

                check(Number.isFinite(entry.x) && Number.isFinite(entry.y), `${path}.x`);
                for (const key of ['maxHp', 'attack', 'moveSpeed', 'attackInterval', 'attackRange', 'bodyRadius']) {
                    check(nonnegative(entry[key]), `${path}.${key}`);
                }
                check(optional(entry.summonUntil, nonnegative), `${path}.summonUntil`);
                check(optional(entry.summonAlpha, (v) => nonnegative(v) && (v as number) <= 1), `${path}.summonAlpha`);
                check(optional(entry.summonIndependent, (v) => typeof v === 'boolean'), `${path}.summonIndependent`);
                check(optional(entry.effectPrefabPath, (v) => typeof v === 'string'), `${path}.effectPrefabPath`);
            });
        }

        check(optional(data.pendingBarracksSpawns, Array.isArray), 'pendingBarracksSpawns');
        if (Array.isArray(data.pendingBarracksSpawns)) {
            data.pendingBarracksSpawns.forEach((entry: unknown, index: number) => {
                const path = `pendingBarracksSpawns[${index}]`;
                if (!record(entry)) { errors.push(path); return; }
                check(nonnegative(entry.spawnAtSeconds), `${path}.spawnAtSeconds`);
                check(typeof entry.owner === 'string' && ownerSet.has(entry.owner), `${path}.owner`);
                check(typeof entry.cardId === 'string' && entry.cardId.length > 0, `${path}.cardId`);
                check(integer(entry.tier) && (entry.tier as number) >= 1, `${path}.tier`);
                check(validHexId(entry.spawnHexId), `${path}.spawnHexId`);
                check(optional(entry.portalHexId, validHexId), `${path}.portalHexId`);
                check(validHexId(entry.barracksHexId), `${path}.barracksHexId`);
                check(Number.isFinite(entry.x) && Number.isFinite(entry.y), `${path}.x`);
                check(integer(entry.maxCount) && (entry.maxCount as number) >= 1, `${path}.maxCount`);
            });
        }

        check(optional(data.artifactPendingAt, Array.isArray), 'artifactPendingAt');
        if (Array.isArray(data.artifactPendingAt)) {
            data.artifactPendingAt.forEach((at: unknown, index: number) => {
                check(nonnegative(at), `artifactPendingAt[${index}]`);
            });
        }
        check(optional(data.aiArtifacts, record), 'aiArtifacts');
        if (record(data.aiArtifacts)) {
            for (const [owner, artifact] of Object.entries(data.aiArtifacts)) {
                const path = `aiArtifacts.${owner}`;
                const id = config.aiArtifactIds?.[owner as ZCOwner];
                const rules = config.rules.carriedArtifacts?.[id];
                if (!ownerSet.has(owner) || owner === ZCOwner.Player || !rules || !record(artifact)) {
                    errors.push(path);
                    continue;
                }
                check(integer(artifact.artifactReadyUses) && artifact.artifactReadyUses <= rules.artifactMaxStored, `${path}.artifactReadyUses`);
                check(nonnegative(artifact.artifactCharge) && artifact.artifactCharge <= rules.artifactChargeFull, `${path}.artifactCharge`);
                check(nonnegative(artifact.artifactCooldown) && artifact.artifactCooldown <= rules.artifactCooldownSeconds, `${path}.artifactCooldown`);
                check(nonnegative(artifact.effectUntil), `${path}.effectUntil`);
                check(Array.isArray(artifact.pendingAt) && artifact.pendingAt.every((at, index, times) =>
                    nonnegative(at) && (index === 0 || at >= times[index - 1])), `${path}.pendingAt`);
            }
        }

        check(optional(data.nextCombatEventId, (v) => integer(v) && (v as number) > 0), 'nextCombatEventId');        for (const id of projectileIds) check(integer(data.nextCombatEventId) && data.nextCombatEventId > id, 'nextCombatEventId');
        if (data.statusEffects !== undefined) errors.push(...ZCStatusSystem.snapshotErrors(data.statusEffects));
        return errors;
    }

    static decode(value: unknown, config: ZCMatchConfig): ZCSnapshotLoadResult {
        const errors = this.errors(value, config);
        if (errors.length) return { ok: false, errors };
        try {
            const state = this.clone(value as ZCSnapshot);
            state.configHash ??= config.configHash ?? 'legacy';
            state.pendingSeconds ??= 0;
            state.projectiles ??= [];
            state.statusEffects ??= { nextUid: 1, units: [] };

            if (!Array.isArray(state.artifactPendingAt)) state.artifactPendingAt = [];
            this.normalizeOwners(state, config);
            ZCArtifactSystem.normalize(state, config.rules);
            this.normalizePvpTiles(state, config);
            this.normalizeUnits(state, config);
            state.combatEvents = [];
            if (!Array.isArray(state.groundZones)) state.groundZones = [];
            return { ok: true, snapshot: state };
        } catch (error) {
            return { ok: false, errors: [error instanceof Error ? error.message : String(error)] };
        }
    }

    static clone(snapshot: DeepReadonly<ZCSnapshot>): ZCSnapshot {
        return JSON.parse(JSON.stringify(snapshot)) as ZCSnapshot;
    }
    private static normalizeUnits(state: ZCSnapshot, config: ZCMatchConfig): void {
        for (const unit of state.units) {
            const data = unit as ZCUnitState & Record<string, unknown>;
            const baseDefinition = config.units.find((definition) => definition.unitId === unit.unitId);
            const definition = resolveZCUnitDefinition(
                baseDefinition,
                config.modifiers?.[unit.owner] ?? [],
                config.ownerRates?.[unit.owner],
                config.unitRates?.[unit.owner]?.[unit.unitId],
            );
            if (!data.battleState) data.battleState = ZCUnitBattleState.Target;
            if (!Number.isFinite(data.stateTime)) data.stateTime = 0;
            if (unit.captain) {
                unit.captainPhase ??= 'patrol';
                if (unit.captainAnchorHexId != null && !isCaptainAnchor(state.hexes[unit.captainAnchorHexId], unit.owner)) {
                    unit.captainAnchorHexId = null;
                    delete unit.captainPatrolX;
                    delete unit.captainPatrolY;
                }
            }
            if (data.targetUnitId === undefined) data.targetUnitId = null;
            if (data.targetWallHexId === undefined) data.targetWallHexId = null;
            if (data.targetBuildingHexId === undefined) data.targetBuildingHexId = null;
            if (!Number.isFinite(data.nextAttackAt)) data.nextAttackAt = state.elapsedSeconds + definition.attackInterval;
            if (!Number.isFinite(data.waitUntil)) data.waitUntil = 0;
            if (typeof data.attackHitDone !== 'boolean') data.attackHitDone = false;
            if (data.hatredUnitId === undefined) data.hatredUnitId = null;
            if (!Number.isFinite(data.hatredUntil)) data.hatredUntil = 0;
            if (!Number.isFinite(data.facingRadians)) data.facingRadians = unit.owner === ZCOwner.Player ? Math.PI / 2 : -Math.PI / 2;
            if (!Number.isFinite(data.deathRemoveAt)) data.deathRemoveAt = 0;

            if (data.completedAttackCount === undefined && Number.isFinite(data.attackCount)) {
                data.completedAttackCount = data.attackCount as number;
            }
            delete data.attackCount;
            if (!Number.isFinite(data.completedAttackCount)) data.completedAttackCount = 0;
            if (!Number.isFinite(data.shield) || (data.shield as number) < 0) data.shield = 0;
            if (!Number.isFinite(data.attackMultiplier) || (data.attackMultiplier as number) <= 0) data.attackMultiplier = 1;
            if (data.marchAngle === undefined) data.marchAngle = null;

            if (!Number.isFinite(data.marchSteerHexId) || !config.map.hexes[data.marchSteerHexId as number]) {
                data.marchSteerHexId = undefined;
            }
            if (!Number.isFinite(data.marchPrevHexId) || !config.map.hexes[data.marchPrevHexId as number]) {
                data.marchPrevHexId = undefined;
            }
            const unreachable = data.unreachableHex as { id?: unknown; until?: unknown } | undefined;
            if (!unreachable || typeof unreachable !== 'object' || !Number.isFinite(unreachable.id)
                || !Number.isFinite(unreachable.until) || !config.map.hexes[unreachable.id as number]) {
                data.unreachableHex = undefined;
            }
            if (!Number.isFinite(data.freeX) || !Number.isFinite(data.freeY)) {
                const source = config.map.hexes[unit.sourceHexId];
                const target = unit.targetHexId === null ? source : config.map.hexes[unit.targetHexId];
                const progress = Number.isFinite(unit.progress) ? unit.progress : 0;
                data.freeX = source.x + (target.x - source.x) * progress;
                data.freeY = source.y + (target.y - source.y) * progress;
            }

            if (!Number.isFinite(data.dashUntil)) {
                data.dashUntil = undefined;
                data.dashX = undefined;
                data.dashY = undefined;
            }
            if (!Number.isFinite(data.dashRecoverUntil)) data.dashRecoverUntil = undefined;
        }
        const snapshot = state as ZCSnapshot & Record<string, unknown>;
        if (!Array.isArray(snapshot.combatEvents)) snapshot.combatEvents = [];
        if (!Number.isFinite(snapshot.nextCombatEventId)) snapshot.nextCombatEventId = 1;
    }

    private static normalizePvpTiles(state: ZCSnapshot, config: ZCMatchConfig): void {
        const owners = ownersForPlayerCount(config.map.playerCount ?? 2);
        const snapshot = state as ZCSnapshot & { allRandomNonGoldDraws?: OwnerNumberRecord };
        if (!snapshot.allRandomNonGoldDraws) snapshot.allRandomNonGoldDraws = ownerNumbers(owners);
        for (const owner of owners) {
            const count = snapshot.allRandomNonGoldDraws[owner];
            snapshot.allRandomNonGoldDraws[owner] = Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0;
        }
        for (const hex of snapshot.hexes) {
            hex.captureOwner ??= null;
            hex.captureSeconds ??= 0;
            if (!config.map.hexes[hex.id].playable) {
                hex.tileType = null;
                continue;
            }
            if (!Number.isFinite(hex.constructionRemainingSeconds) || hex.constructionRemainingSeconds < 0) {
                hex.constructionRemainingSeconds = 0;
            }
            if (!Number.isFinite(hex.constructionTotalSeconds) || hex.constructionTotalSeconds < hex.constructionRemainingSeconds) {
                hex.constructionTotalSeconds = hex.constructionRemainingSeconds;
            }
            const legacyClock = snapshot.spawnClocks[String(hex.id)];
            if (Number.isFinite(legacyClock) && hex.building !== ZCBuildingType.None) {
                const key = ZCEconomySystem.cycleKey(hex);
                if (!Number.isFinite(snapshot.spawnClocks[key])) snapshot.spawnClocks[key] = legacyClock;
                delete snapshot.spawnClocks[String(hex.id)];
            }
            if (typeof hex.developmentResolved !== 'boolean') {
                hex.developmentResolved = hex.building !== ZCBuildingType.None || hex.state === ZCTileState.Developed;
            }
            const hasDefendedDevelopment = hex.developmentResolved || hex.building !== ZCBuildingType.None;
            if (!Number.isFinite(hex.wallMaxHp) || hex.wallMaxHp < 0) {
                const owner = hex.owner;
                if (hasDefendedDevelopment && owner !== 'neutral') {
                    const wallLevel = hex.wallLevel ?? config.ownerBuildingLevels?.[owner]?.wall;
                    if (wallLevel !== undefined) hex.wallLevel = wallLevel;
                    hex.wallMaxHp = ZCTileSystem.wallMaxHp(wallLevel, config.ownerWallSkills?.[owner]?.hpPct ?? 0, config.rules);
                } else {
                    hex.wallMaxHp = 0;
                }
            }
            if (!Number.isFinite(hex.wallHp) || hex.wallHp < 0) {
                hex.wallHp = hex.wallMaxHp;
            }
            hex.wallHp = Math.min(hex.wallHp, hex.wallMaxHp);
            const breachedEdge = hex.wallBreachedEdge;
            if (typeof breachedEdge !== 'number' || !Number.isInteger(breachedEdge)
                || breachedEdge < 0 || breachedEdge > 5 || hex.wallHp > 0) {
                hex.wallBreachedEdge = null;
            }
            if (hex.building === ZCBuildingType.Hq) {
                hex.tileType = null;
                continue;
            }
            if (!hex.tileType || !Object.prototype.hasOwnProperty.call(config.tiles, hex.tileType)) {
                hex.tileType = tileTypeFromLegacyHex(hex);
            }
            hex.developmentCost = config.tiles[hex.tileType].price;
        }
    }

    private static normalizeOwners(state: ZCSnapshot, config: ZCMatchConfig): void {
        const owners = ownersForPlayerCount(config.map.playerCount ?? 2);
        state.drawCursor ??= ownerNumbers(owners);
        state.allRandomNonGoldDraws ??= ownerNumbers(owners);
        state.builtTypeCounts ??= ownerTypeCounts(owners);
        const gold = state.goldByOwner ?? ownerNumbers(owners, config.rules.initialGold);
        gold.player = state.playerGold;
        gold.enemy = state.enemyGold;
        state.goldByOwner = gold;
        for (const owner of owners) {
            if (!Number.isFinite(gold[owner])) gold[owner] = config.rules.initialGold;
            if (!Number.isFinite(state.drawCursor[owner])) state.drawCursor[owner] = 0;
            if (!Number.isFinite(state.allRandomNonGoldDraws[owner])) state.allRandomNonGoldDraws[owner] = 0;
            if (!state.builtTypeCounts[owner]) state.builtTypeCounts[owner] = createTypeCounts();
        }
    }

}
