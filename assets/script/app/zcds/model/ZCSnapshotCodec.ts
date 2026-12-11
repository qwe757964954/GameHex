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

/**
 * 在途弹道的 startedAt 允许落后于「当前时间」多远（秒）。
 * 分裂弹按 0 / 0.08 / 0.16s 错峰出发，存档落在窗口里时 startedAt 是未来时刻；
 * 若钉成 <= elapsedSeconds 会把合法存档判成脏数据。留 0.2 余量。
 */
const PROJECTILE_LAUNCH_HORIZON_SECONDS = 0.2;

/** 存档中允许出现的可选弹道音效标记。 */
const COMBAT_AUDIO_CUES = Object.values(ZCCombatAudioCue);

/** 存档的校验、version 4 字段迁移和独立拷贝。*/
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

/**
 * 外部快照字段是否落在取值真源里。value 是 unknown（来自存档/网络，不可信），只做布尔判定；
 * 取值集合一律来自 ZCGameTypes 的 as const 数组，别在调用处再手写一份。
*/
function oneOf(values: readonly string[], value: unknown): boolean {
    return typeof value === 'string' && values.includes(value);
}

export class ZCSnapshotCodec {
    /**
     * 读档兼容保留的占领进度上限字段，不参与当前玩法判定。
    */
    private static readonly LEGACY_CAPTURE_MAX_SECONDS = 1;

    static createInitialState(match: ZCMatchConfig, random: () => number = Math.random): ZCSnapshot {
        const rules = match.rules;
        const owners = ownersForPlayerCount(match.map.playerCount ?? 2);
        // 统一主城列表（v3 homes 优先；兼容 legacy playerHomeId/enemyHomeId）。
        // select 模式未配置的默认主城为 -1 / null，过滤掉，对应下标不建归属。
        const homeIds: readonly number[] = match.map.homes?.length
            ? match.map.homes
            : [match.map.playerHomeId, match.map.enemyHomeId].filter((id) => Number.isInteger(id)) as number[];
        const tileTypes = createPvpTileTypes(random, match);
        const resolvedResources = new Map((match.map.resolvedResources ?? []).map((item) => [item.hexId, item.itemId]));
        // select 地图的 owners 全是 neutral，主城格与主城邻格的归属必须按 homes 下标显式建立：
        // 主城格 owner=对应方（building=hq），周围 6 格 owner=对应方（已占领、未开发，可建造）。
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
            // 初始中立资源格保持未消费中立状态，由模型层在状态刷新时统一结算相邻自动领取。
            const homeOwner = homeOwnerById.get(config.id);
            const neighborOwner = homeOwner === undefined ? homeNeighborOwner.get(config.id) : undefined;
            const isHome = homeOwner !== undefined;
            const owner: ZCFaction = neutralResourceId !== null ? 'neutral'
                : homeOwner ?? neighborOwner ?? match.map.owners[config.id];
            const building: ZCBuildingType = isHome ? ZCBuildingType.Hq : ZCBuildingType.None;
            const maxHp = homeOwner === undefined ? 0 : match.ownerHqMaxHp?.[homeOwner] ?? rules.hqMaxHp;
            // 资源格沿用全类型随机地块标记，领取后的开发状态由结算流程写入。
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
                // 早期 version 4 快照可能尚未写入 tileType；decode 后会统一补成 null。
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
            //  末七项是新增（连发 / 单体盾到期 / 低血护体 / 常驻被动）。
            //   新增的单位可选数值字段必须登记进这个数组，否则回放校验会把脏值放过去。
            for (const key of ['stateTime', 'nextAttackAt', 'waitUntil', 'hatredUntil', 'deathRemoveAt', 'completedAttackCount', 'empoweredReadyAt',
                'secondaryReadyAt',
                'shieldExpireAt', 'burstShotsLeft', 'burstNextAt', 'burstInterval', 'burstDamageRate', 'lowHpGuardFiredAt',
                'retaliateSlowPct', 'retaliateUntil', 'selfCastReadyAt', 'strikeReadyAt', 'strikeFiredCount',
                'strikeUntil', 'strikeNextAt', 'strikeRetryAt',
                // 冲刺（真·撞击）：截止时刻 + 终点快照；再加「撞完原地待机」的
                // 冷却截止。四个都是可选的，没在冲刺的单位身上不该出现；
                // 进了快照就要能被校验，否则脏值悄悄过校验。
                'dashUntil', 'dashRecoverUntil',
                // 移形换影（魔术师 103404）：CD 截止 + 分身爆炸时刻。
                // 与上面同一套「新增可选字段必须登记」的规矩；坐标在下面那一行按有限数校验。
                'blinkReadyAt', 'blinkCloneAt',
                // 自身光环（大威天芦 102503）：CD 截止。默认 0/缺省 ⇒ 首次推进时
                // 初始化为「当前 + CD」，开局不立刻放。
                'auraReadyAt',
                // 磁电冲击（磁电菇 101604）：按累计普攻触发的上次计数。
                'auraFiredCount',
                // 生命爆发 / 战神附体（窝瓜人 101904 / 爆锤莲王 102704）：
                // 按累计普攻触发的上次计数（另一条车道，别和 `auraFiredCount` 混用）+
                // 视图用的体型倍数。体型不还原的话读档回来会「状态还在、人变回原大小」。
                'counterFiredCount', 'bodyScale',
                // 五雷轰顶（磁电菇 68016）：CD 截止。同一套口径。
                'boltReadyAt',
                // 精密陷阱（科学家 68035）：CD 截止。同一套口径 ——
                // 不还原的话读档回来会立刻在白送一个陷阱（`undefined` ⇒ 重新按 CD 起算）。
                'trapReadyAt',
                // 穿甲爆矢（毒箭蘑菇 68017）：陷阱走的是「累计普攻 8 次」，
                // 不是 CD —— 上次计数不还原的话读档回来会立刻白丢一个陷阱。
                'trapFiredCount',
                // 闪电链（雷蕉 68022）：CD 截止。与 `trapReadyAt` 同口径 ——
                // 不还原的话读档回来会白送一条连锁闪电。
                'chainReadyAt',
                // 召唤（舞王 68031 / 103103）：CD 截止。不还原就是
                // 「读档回来白送一批舞伴」。
                'summonReadyAt',
                // 孢爆箭 / 孢子凝珠（风炮菇 101303 / 水手菇 101104）：
                // CD 截止。不还原的话读档回来会白送一发（`undefined` ⇒ 重新按 CD 起算）。
                'splashReadyAt',
                // 菌核爆裂 / 同车道爆发（菌王菇 101804 / 101803）：
                // CD 截止。同一套口径 —— 不还原就是「读档回来白送一次范围爆发」。
 //  原本列在这里的「菌毯爆发」101504 已在第 43 批换成射线集束（走 `fireFiredCount`）。
                'burstReadyAt',
                // 毒液喷吐（诅咒菇 101803）：独立 CD，不还原 = 读档白送一次喷吐。
                'venomReadyAt',
                // 菌丝绞杀 / 菌丝突刺（机甲菇 101503 / 分裂菇 101403）：
                // 同样是 CD 截止，不还原就是「读档回来白送一次扇形 / 一次突刺」。
                'fanReadyAt', 'singleReadyAt',
                // 菌盾冲锋 / 冲锋（菇八戒 101204 / 南瓜战神 102303 / 爆锤莲王 102703，
                // ）：同样是 CD 截止，不还原就是「读档回来白送一次冲锋」。
                'chargeReadyAt', 'dashReadyAt',
                // 孢爆箭（风炮菇 101303，改成「风弹 + 飓风」）：
                // 独立的 CD 截止。不还原就是读档回来白送一发风弹。
                'windReadyAt',
                // 连射导弹（风炮菇 101304）：按累计普攻触发的上次计数。
                // 不还原的话读档回来「已经打了 7 次普攻」会被当成从 0 开始，白送一轮连射。
                'barrageFiredCount',
                // 同一轮里「还剩几颗 / 下一颗几时」：不还原就会出现「读档后这一轮永远发不完」
                // 或者「多发一颗」——`barrageNextAt` 是绝对时刻，与 CD 那一批同口径。
                'barrageShotsLeft', 'barrageNextAt',
                // 施法动作：动作窗口截止 + buff 类原地锁截止。
                // 两个都是「绝对时刻」，只影响表现与「这一秒能不能挪窝」，不进任何伤害算式。
                'castActionUntil', 'castHoldUntil',
                // 召唤物（舞王 103103「舞王召唤」）：
                //  · `summonUntil` = 到期时刻，不还原则读档回来舞伴永不过期；
                //  · `summonMasterId` = 跟随谁，不还原则读档后舞伴原地站着不再跟本体
                //    （位置每帧由本体算，丢了本体 id 就再也对不上）；
                //  · `summonSlot` = 第几个阵位，不还原则四个舞伴读档后挤到同一个角；
                //  · `summonAlpha` = 半透明度，纯表现，但不还原会让读档后的舞伴突然变实心。
                //  · `summonLeashRadius` / `summonLeashRadiusY` = 拴绳椭圆的横 / 纵半轴
                //    （世界 px， +）：不还原则读档回来
                //    又退回「每帧钉死阵位」，舞伴再次寸步不移、够不到站在本体旁边的敌人。
                //    纵向那一格缺省时按圆形处理 ⇒ 老快照照样能读。
                'summonUntil', 'summonMasterId', 'summonSlot', 'summonSlotRadius', 'summonAlpha',
                'summonLeashRadius', 'summonLeashRadiusY',
                // 累计普攻制召唤（分裂菇 101404）：上次计数。
                // 不还原的话读档回来「已经打了 7 次」会被当成从 0 开始，白送一批分身。
                'summonFiredCount',
                // 团队增益（雷蕉 102204）：施法者的 CD / 窗口截止，
                // 受惠者的截止 / 击杀基线 / 已延长秒数。五个都是绝对时刻或计数量 ——
                // 不还原则读档回来会「白送一次嗜血术」，或者「延长额度被清零、之后再也延不动」。
                'teamBuffReadyAt', 'teamBuffWindowEnd', 'teamBuffUntil',
                'teamBuffKillBase', 'teamBuffExtendUsed',
                // 击杀计数（102204 III 级的延长靠它算增量）：不还原就是读档后延长从 0 重算。
                'killCount',
                // 怒吼（南瓜战神 102304）：CD 截止。不还原 = 读档白送一次。
                'roarReadyAt',
                // 飓风（三叶小丑 102004）：CD 截止。同上。
                'stormReadyAt',
                // 射线集束（科学家 103503）：累计普攻计数。不还原 =
                // 读档回来「已经打了 7 次」被当成 0，白送一发射线。
                'rayFiredCount',
                // 文明之火（科学家 103503 改造）：同上的累计普攻计数。
                'fireFiredCount',
                // 腾云驾雾（仙桃行者 68009）：起手时刻 + 目标 1 的 id +
                // 当前段号。不还原的后果是「读档回来四段突进停在半路」——单位被 `ZCUnitSystem`
                // 冻结（`dashChainIndex` 有值就 return），却再没人推进它，整局站着不动。
                'dashChainPendingAt', 'dashChainTargetId', 'dashChainIndex']) {
                check(optional(unit[key], nonnegative), `${path}.${key}`);
            }
            for (const key of ['dashX', 'dashY', 'blinkCloneX', 'blinkCloneY',
                'dashChainReturnX', 'dashChainReturnY']) check(optional(unit[key], Number.isFinite), `${path}.${key}`);
            //  四段突进的访问顺序：与弹道 / 区域的 `hitUnitIds` 同一套「正整数、不重复」口径。
            check(optional(unit.dashChainIds, v => Array.isArray(v)
                && v.every(id => integer(id) && (id as number) > 0)
                && new Set(v).size === v.length), `${path}.dashChainIds`);
            check(optional(unit.passiveStatusApplied, (v) => typeof v === 'boolean'), `${path}.passiveStatusApplied`);
            //  独立分身（分裂菇 101404）：布尔标记，不走上面那串数值白名单
            //  （`nonnegative` 会把 `true` 判成脏值）。不还原 ⇒ 读档后分身退化成跟随型：
            //  钉在本体脚下不动，本体一死集体消失。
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
            //  「无进展」窗口与结构目标的暂时放弃都必须还原：退不出快照的话，读档回来单位会
            //  重新拿到一份「白纸」，同一个卡死场景要在存档点之后重演一遍。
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
            //   `startedAt` 允许落在未来：分裂弹按设计案「各带 0.08 秒
            //  位移延迟」错峰出发，第 2 道额外弹的 `startedAt = 出手 + 0.16`，存档正好落在这 0.16s
            //  窗口里时它就在未来。原来这里钉的是 `<= elapsedSeconds`，会把合法存档判成脏数据。
            //  与 `nextAttackAt` / `nextWaveAt` 一类排程时间同一口径：非负即可，上界给一个
            //  小窗口兜住（`ZC_BULLET_SPLIT_DELAY_SECONDS` 两档额外弹 = 0.16，留 0.2 的余量）。
            check(nonnegative(projectile.startedAt)
                && projectile.startedAt <= data.elapsedSeconds + PROJECTILE_LAUNCH_HORIZON_SECONDS,
                `${path}.startedAt`);
            check(nonnegative(projectile.durationSeconds) && projectile.durationSeconds > 0, `${path}.durationSeconds`);
            for (const key of ['canHitAir', 'empowered']) check(typeof projectile[key] === 'boolean', `${path}.${key}`);
            check(optional(projectile.remainingPierces, integer), `${path}.remainingPierces`);
            //  弹体体积倍率（磁电菇 101602）：正数，缺省 1。漏了这条的话脏值会悄悄过校验。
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
            //  穿过己方单位回血（急冻瓜「贯穿滋养」102401）：比例 / 剩余额度 / 已治 id。
            //  额度是「每颗弹道还剩几次」，还原时必须原样带回 —— 丢了就等于读档后白重算一遍。
            check(optional(projectile.allyHealPct, v => nonnegative(v) && (v as number) <= 1), `${path}.allyHealPct`);
            check(optional(projectile.allyHealLeft, nonnegative), `${path}.allyHealLeft`);
            check(optional(projectile.allyHealIds, v => Array.isArray(v)
                && v.every(id => integer(id) && (id as number) > 0 && (id as number) < data.nextUnitId)
                && new Set(v).size === v.length), `${path}.allyHealIds`);
            check(integer(projectile.skillId), `${path}.skillId`);
            for (const key of ['skillName']) check(typeof projectile[key] === 'string', `${path}.${key}`);
            for (const key of ['effectKey', 'projectileKey']) check(projectile[key] === null || typeof projectile[key] === 'string', `${path}.${key}`);
            check(optional(projectile.effectPrefabPath, v => v === null || typeof v === 'string'), `${path}.effectPrefabPath`);
            //  命中后爆炸（麻辣铁锅「凤凰降临」102604）：半径 / 两段伤害 / 延迟 / 表现时长。
            //  必须进校验 —— 这几项决定伤害，退不出快照就等于联机两端结算不一致。
            check(optional(projectile.burstRadius, nonnegative), `${path}.burstRadius`);
            check(optional(projectile.burstDamage, nonnegative), `${path}.burstDamage`);
            check(optional(projectile.burstSecondDamage, nonnegative), `${path}.burstSecondDamage`);
            check(optional(projectile.burstSecondDelay, nonnegative), `${path}.burstSecondDelay`);
            check(optional(projectile.burstEffectSeconds, nonnegative), `${path}.burstEffectSeconds`);
            //  首目标重击（仙桃行者「大地之力」100904）：伤害基数 / 落点圆半径 / 表现时长。
            //  三项都决定「谁掉多少血」，退不出快照就会让联机两端在这一击上分叉。
            check(optional(projectile.quakeDamage, nonnegative), `${path}.quakeDamage`);
            check(optional(projectile.quakeRadius, nonnegative), `${path}.quakeRadius`);
            check(optional(projectile.quakeEffectSeconds, nonnegative), `${path}.quakeEffectSeconds`);
            //  「连射导弹」101304：只走落点引爆的弹体。
            //  两个开关 + 落点爆炸的半径/伤害都必须进快照 —— 退不出去的话，
            //  联机两端会在「这一颗炸没炸、炸多大」上分叉。
            for (const key of ['ignoresMidAirCollision', 'explodeOnArrival']) {
                check(optional(projectile[key], v => typeof v === 'boolean'), `${path}.${key}`);
            }
            check(optional(projectile.arriveRadius, nonnegative), `${path}.arriveRadius`);
            check(optional(projectile.arriveDamage, nonnegative), `${path}.arriveDamage`);
            //  「孢爆箭」101303：命中点留下的飓风（半径/秒/伤害/表现）。
            check(optional(projectile.hurricaneRadius, nonnegative), `${path}.hurricaneRadius`);
            check(optional(projectile.hurricaneSeconds, nonnegative), `${path}.hurricaneSeconds`);
            check(optional(projectile.hurricaneDamage, nonnegative), `${path}.hurricaneDamage`);
            check(optional(projectile.hurricanePrefabPath, v => v === null || typeof v === 'string'), `${path}.hurricanePrefabPath`);
            //  爆炸特效的事件级倍率（同一份 prefab 被两条技能以不同半径复用时只能走这一格）。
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
            //  移动区域（椰蛋战士「暴风」）：速度可负（朝左上），命中名额是正整数。
            check(optional(zone.moveVelocityX, Number.isFinite), `${path}.moveVelocityX`);
            check(optional(zone.moveVelocityY, Number.isFinite), `${path}.moveVelocityY`);
            check(optional(zone.maxHits, v => integer(v) && (v as number) >= 0), `${path}.maxHits`);
            check(optional(zone.hitUnitIds, v => Array.isArray(v)
                && v.every(id => integer(id) && (id as number) > 0)), `${path}.hitUnitIds`);
            //  （孢爆箭的飓风 101303）：同一个敌人只挨一次。
            //  必须进快照 —— 不还原的话读档回来，站在飓风里的人会白挨第二下。
            check(optional(zone.hitOncePerUnit, v => typeof v === 'boolean'), `${path}.hitOncePerUnit`);
            //  逐目标递减（魔术师「鹿神守护」103405）：0~1 的比例。
            check(optional(zone.damageFalloff, v => nonnegative(v) && (v as number) <= 1), `${path}.damageFalloff`);
            //  鹿神守护「先走近、再冲刺」：两段速度都要能还原，否则存档回来小鹿会
            //  从出生点重新走一遍（或者把已经冲过的两秒再冲一次）。
            check(optional(zone.approachSpeed, nonnegative), `${path}.approachSpeed`);
            check(optional(zone.approachTargetId, v => integer(v) && (v as number) > 0), `${path}.approachTargetId`);
            check(optional(zone.sprintRange, nonnegative), `${path}.sprintRange`);
            check(optional(zone.sprintSpeed, nonnegative), `${path}.sprintSpeed`);
            check(optional(zone.sprinting, v => typeof v === 'boolean'), `${path}.sprinting`);
            check(optional(zone.visualAnimation, v => typeof v === 'string'), `${path}.visualAnimation`);
            //  自身光环（大威天芦「无尘禁土」102503）：跟随本体的绑定单位 id。
            //  必须进快照 —— 不还原的话存档回来光环会停在原地，人走了它还留在那儿打空气。
            check(optional(zone.followUnitId, v => integer(v) && (v as number) > 0), `${path}.followUnitId`);
            //  磁电冲击「固定在角色身前」：跟随本体时保持的前移距离（世界 px）。
            //  同样必须进快照 —— 少了它，存档回来光柱会从「身前 160」跳回「贴脚」。
            check(optional(zone.followForward, nonnegative), `${path}.followForward`);
            //  命中挂状态（磁电菇「五雷轰顶」101603）：状态 id + 概率(0~1) + 秒数。
            check(optional(zone.hitStatusId, v => typeof v === 'string'), `${path}.hitStatusId`);
            check(optional(zone.hitStatusChance, v => nonnegative(v) && (v as number) <= 1), `${path}.hitStatusChance`);
            check(optional(zone.hitStatusSeconds, nonnegative), `${path}.hitStatusSeconds`);
            //  科学家「精密陷阱」103504：触碰半径 / 触碰伤害 / 死亡那一拍的表现 /
            //  常驻视觉的延迟出场。四条都必须进快照 —— 少了 `contactRadius` 存档回来陷阱
            //  就变成「摆着不响的装饰」，少了 `visualDelaySeconds` 常驻光环会在读档后提前出现。
            check(optional(zone.contactRadius, nonnegative), `${path}.contactRadius`);
            check(optional(zone.contactDamage, nonnegative), `${path}.contactDamage`);
            check(optional(zone.expirePrefabPath, v => v === null || typeof v === 'string'), `${path}.expirePrefabPath`);
            check(optional(zone.expireFxSeconds, nonnegative), `${path}.expireFxSeconds`);
            //  散场爆炸的独立尺寸倍率（鹿神守护「大小匹配小鹿模型」）：
            //  不进快照的话，读档回来这只鹿炸得比原来大一圈（回落到常驻的 `effectScale`）。
            check(optional(zone.expireEffectScale, v => nonnegative(v) && (v as number) > 0), `${path}.expireEffectScale`);
            check(optional(zone.visualDelaySeconds, nonnegative), `${path}.visualDelaySeconds`);
            check(optional(zone.waveMaxTargets, v => integer(v) && (v as number) >= 0), `${path}.waveMaxTargets`);
            //  矩形判定（磁电菇「磁电冲击」101604）：两条半边长，都是正数世界 px。
            check(optional(zone.rectHalfLength, nonnegative), `${path}.rectHalfLength`);
            check(optional(zone.rectHalfHeight, nonnegative), `${path}.rectHalfHeight`);
            //  磁电冲击：区域朝向（度，可负）+ 表现竖直抬升（屏上 px）。
            check(optional(zone.angleDegrees, Number.isFinite), `${path}.angleDegrees`);
            //  左右镜像（鹿神守护「面朝目标方向」）：布尔，缺省不翻。
            check(optional(zone.facingLeft, v => typeof v === 'boolean'), `${path}.facingLeft`);
            check(optional(zone.visualLiftPx, nonnegative), `${path}.visualLiftPx`);
            //  「穿甲爆矢」101704：投掷段的剩余飞行秒数 / 是否只炸被踩响的
            //  那一下 / 是否已经踩响。三条都会改变「这片区域还飞不飞、到期炸不炸」，
            //  退不出快照的话读档回来会当场落地 + 直接消失（一片形同虚设的陷阱）。
            check(optional(zone.flightSeconds, nonnegative), `${path}.flightSeconds`);
            //  抛掷弧线：没有总时长就算不出进度，没有峰高就是平飞，两条都要还原。
            check(optional(zone.flightTotalSeconds, nonnegative), `${path}.flightTotalSeconds`);
            check(optional(zone.flightArcPx, nonnegative), `${path}.flightArcPx`);
            //  蘑菇爆炸 101704：飞行段的持有表现（「生成」），落地后换回
            //  `effectPrefabPath`。不还原的话读档回来的投掷物会一路带着落地那张图在飞。
            check(optional(zone.flightVisualPath, v => v === null || typeof v === 'string'), `${path}.flightVisualPath`);
            check(optional(zone.expireRequiresContact, v => typeof v === 'boolean'), `${path}.expireRequiresContact`);
            check(optional(zone.contactTriggered, v => typeof v === 'boolean'), `${path}.contactTriggered`);
            //  「飓风」102004：随机游走 + 牵引。
            //  四条都会改变区域「往哪飘、拽不拽人」—— 不还原的话读档回来风向归零、
            //  牵引直接断掉（一片只掉血、不拽人的风），而且一条错都不报。
            check(optional(zone.wanderSpeed, nonnegative), `${path}.wanderSpeed`);
            check(optional(zone.wanderTurnSeconds, nonnegative), `${path}.wanderTurnSeconds`);
            check(optional(zone.wanderNextTurnAt, nonnegative), `${path}.wanderNextTurnAt`);
            //  朝向可负（-π~π），按有限数校验，不能用 nonnegative。
            check(optional(zone.wanderAngleRadians, Number.isFinite), `${path}.wanderAngleRadians`);
            //  转向角速度可负（左转 / 右转），所以按有限数校，不能用 nonnegative。
            check(optional(zone.wanderTurnRate, Number.isFinite), `${path}.wanderTurnRate`);
            check(optional(zone.pullSpeed, nonnegative), `${path}.pullSpeed`);
            check(optional(zone.pullRadius, nonnegative), `${path}.pullRadius`);
            //  射线集束 103503：事件级缩放（正数，缺省不写）。
            //  不还原的后果是读档后光束缩回 prefab 原尺寸 —— 判定仍是长的，看着是短的。
            check(optional(zone.effectScale, v => nonnegative(v) && (v as number) > 0), `${path}.effectScale`);
            //  102004 飓风「先从本体飞到目标」：到点交还游走的阶段标记。
            //  不还原的后果是读档回来这阵风又变回「追到就停」—— 飞到目标后定在半空、
            //  剩余寿命一直不减、一波都不结算（画面上一片不散也不打人的风）。
            check(optional(zone.arriveWander, v => typeof v === 'boolean'), `${path}.arriveWander`);
            //  赶路段已耗时（秒）：总时长口径「含赶路共 N 秒」的账本 —— 落地那一刻要拿它扣寿命。
            //  不还原的话读档回来会多活一整段赶路时间（而且 `wavesLeft` 也按整段算回去）。
            check(optional(zone.approachSeconds, nonnegative), `${path}.approachSeconds`);
            //  入场起点占比（0~1）。纯表现，但写歪了会让整片区域只剩 10% 大小，
            //  所以按比例收口（`growSeconds` 一直没登记：它是纯时长、区间写宽了也只是快慢）。
            check(optional(zone.growFrom, v => nonnegative(v) && (v as number) <= 1), `${path}.growFrom`);
        });
        // 排队中的召唤物（101404 分裂菇「先特效后出现 + 0.1s 间隔」）。
        //  不校验整列的后果：读档回来这几只要么永远不出生（队列被清）、要么出生成
        //  「0 血 0 攻击」的空壳 —— 两种都不报错。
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
                //  坐标是棋盘逻辑坐标，可负，只能按有限数校。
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
        // 排着队、还没结算的神器（伤害要等全屏水浪播完才生效）。
        //  不校验的后果：读档回来这几条要么被当垃圾清掉（白丢一次神器），要么在
        //  `flushArtifactImpacts` 里读到 `NaN` 永远不触发 —— 两种都不报错。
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
        // 在途弹道复用战斗事件 ID，恢复时不能与后续表现事件冲突。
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
            //  老快照没有这条 ⇒ 空队列（那一击在存档前就已经结算过了）。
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
            //  旧 version 4 快照用 `attackCount`（已完成的普攻次数）——改名 `completedAttackCount`，
            //  该名字现在归「一次普攻打几段」所有。读侧两种都认，写侧只写新名。
            if (data.completedAttackCount === undefined && Number.isFinite(data.attackCount)) {
                data.completedAttackCount = data.attackCount as number;
            }
            delete data.attackCount;
            if (!Number.isFinite(data.completedAttackCount)) data.completedAttackCount = 0;
            if (!Number.isFinite(data.shield) || (data.shield as number) < 0) data.shield = 0;
            if (!Number.isFinite(data.attackMultiplier) || (data.attackMultiplier as number) <= 0) data.attackMultiplier = 1;
            if (data.marchAngle === undefined) data.marchAngle = null;
            //  绕行目标格与「暂时放弃」的结构格都是可选增量，缺省即无效值；脏值直接丢弃，
            //  免得老快照里混进 NaN 让 `hexIdAt` / 邻格表查不到、索敌每帧抛错。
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
            //  冲刺：三个字段是一个整体 —— 没有截止时刻就没有这次冲刺，
            //  残留的终点快照必须一起清掉，否则下次起冲会沿用上一场的旧终点。
            //  `dashRecoverUntil` 同理：不在冲刺也没有待机窗口时留着它，单位会一直站桩。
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

    /** 兼容功能开发期生成的 version 4 本地快照。*/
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

    /** 旧双人快照迁移为按席位记录；双人兼容字段始终作为 player/enemy 的权威值。*/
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
