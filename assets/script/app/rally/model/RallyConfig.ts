import type { ConfigService } from '../../../core/config/ConfigService';
import {
    RALLY_MAX_PARTY_SIZE,
    type IRallyAutoJoinConfigType,
    type IRallyBattleConfig,
    type IRallyConfig,
    type IRallyLeaderReward,
    type IRallyTargetConfig,
} from './RallyTypes';

const RALLY_TABLE = Object.freeze({
    Config: 'rallyBattleConfig',
    Target: 'rallyBattleTarget',
});

const EMPTY_RALLY_BATTLE_CONFIG: IRallyBattleConfig = Object.freeze({
    cfgId: 0,
    teamSize: 1,
    rallyScope: 0,
    rallyCountdownSeconds: 0,
    allowImmediateBattle: false,
    rallyDamageBonusPct: 0,
    manualJoinEnabled: false,
    manualJoinFilterEnabled: false,
    manualJoinListLimit: 0,
    autoJoinEnabled: false,
    allowAutoJoinWhileInRallyTeam: false,
    maxJoinQueues: 0,
    allowSameLineupMultiQueue: false,
    autoJoinTypes: Object.freeze([]),
    autoJoinMaxCount: 0,
    autoJoinDurationHours: 0,
    autoJoinStaminaCap: 0,
    autoJoinRefundUnused: false,
    staminaRefundBeforeStart: false,
    autoJoinForbidFirstKill: false,
    autoJoinForbidUnlock: false,
    mercenaryAllowed: false,
    leaderReward: Object.freeze([]),
    leaderRewardMinMembers: 0,
    matchTimeoutSeconds: 0,
    inviteTimeoutSeconds: 0,
    recruitCooldownSeconds: 0,
    recruitKeepSeconds: 0,
    autoJoinDevelopInterval: 0,
    soloFallback: false,
    rewardMailId: 0,
});

const EMPTY_RALLY_CONFIG: IRallyConfig = Object.freeze({
    battle: EMPTY_RALLY_BATTLE_CONFIG,
    targets: new Map<number, IRallyTargetConfig>(),
});

type RallyRow = Record<string, unknown>;

function record(value: unknown): RallyRow | null {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as RallyRow : null;
}

function finite(value: unknown, path: string): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (value === null || value === undefined || value === '' || !Number.isFinite(parsed)) {
        throw new Error(`[Rally] 配置字段非法：${path}=${String(value)}`);
    }
    return parsed;
}

function int(value: unknown, path: string, min = 0, max = 0xffffffff): number {
    const parsed = Math.round(finite(value, path));
    if (parsed < min || parsed > max) throw new Error(`[Rally] 配置字段越界：${path}=${String(value)}`);
    return parsed;
}

function bool(value: unknown): boolean {
    return Number(value) !== 0;
}

function array(value: unknown, path: string): readonly unknown[] {
    let raw = value;
    if (typeof raw === 'string') {
        if (!raw.trim()) return [];
        try {
            raw = JSON.parse(raw);
        } catch {
            throw new Error(`[Rally] 配置字段不是有效 JSON：${path}`);
        }
    }
    if (!Array.isArray(raw)) throw new Error(`[Rally] 配置字段必须是数组：${path}`);
    return raw;
}

function parseRewards(value: unknown, path: string): readonly IRallyLeaderReward[] {
    const rewards: IRallyLeaderReward[] = [];
    for (const entry of array(value, path)) {
        const row = record(entry);
        if (!row) throw new Error(`[Rally] 奖励配置项非法：${path}`);
        const resId = int(row.resId, `${path}.resId`, 1);
        const number = int(row.number, `${path}.number`, 0);
        rewards.push(Object.freeze({ resId, number }));
    }
    return Object.freeze(rewards);
}

function parseAutoJoinTypes(value: unknown, path: string): readonly IRallyAutoJoinConfigType[] {
    const types: IRallyAutoJoinConfigType[] = [];
    for (const entry of array(value, path)) {
        const row = record(entry);
        if (!row) throw new Error(`[Rally] 自动加入类型配置项非法：${path}`);
        const typeId = int(row.typeId, `${path}.typeId`, 1);
        const name = row.name === null || row.name === undefined ? '' : String(row.name);
        types.push(Object.freeze({ typeId, name }));
    }
    return Object.freeze(types);
}

function parseRallyBattleConfig(row: unknown): IRallyBattleConfig {
    const source = record(row);
    if (!source) throw new Error('[Rally] rallyBattleConfig 缺少配置行');
    return Object.freeze({
        cfgId: int(source.cfgId ?? 1, 'rallyBattleConfig.cfgId', 1),
        teamSize: int(source.teamSize, 'rallyBattleConfig.teamSize', 1, RALLY_MAX_PARTY_SIZE),
        rallyScope: int(source.rallyScope ?? 0, 'rallyBattleConfig.rallyScope'),
        rallyCountdownSeconds: int(source.rallyCountdownSeconds ?? 0, 'rallyBattleConfig.rallyCountdownSeconds'),
        allowImmediateBattle: bool(source.allowImmediateBattle ?? 0),
        rallyDamageBonusPct: int(source.rallyDamageBonusPct ?? 0, 'rallyBattleConfig.rallyDamageBonusPct'),
        manualJoinEnabled: bool(source.manualJoinEnabled ?? 0),
        manualJoinFilterEnabled: bool(source.manualJoinFilterEnabled ?? 0),
        manualJoinListLimit: int(source.manualJoinListLimit ?? 0, 'rallyBattleConfig.manualJoinListLimit'),
        autoJoinEnabled: bool(source.autoJoinEnabled ?? 0),
        allowAutoJoinWhileInRallyTeam: bool(source.allowAutoJoinWhileInRallyTeam ?? 0),
        maxJoinQueues: int(source.maxJoinQueues ?? 0, 'rallyBattleConfig.maxJoinQueues'),
        allowSameLineupMultiQueue: bool(source.allowSameLineupMultiQueue ?? 0),
        autoJoinTypes: parseAutoJoinTypes(source.autoJoinTypes ?? [], 'rallyBattleConfig.autoJoinTypes'),
        autoJoinMaxCount: int(source.autoJoinMaxCount ?? 0, 'rallyBattleConfig.autoJoinMaxCount'),
        autoJoinDurationHours: int(source.autoJoinDurationHours ?? 0, 'rallyBattleConfig.autoJoinDurationHours'),
        autoJoinStaminaCap: int(source.autoJoinStaminaCap ?? 0, 'rallyBattleConfig.autoJoinStaminaCap'),
        autoJoinRefundUnused: bool(source.autoJoinRefundUnused ?? 0),
        staminaRefundBeforeStart: bool(source.staminaRefundBeforeStart ?? 0),
        autoJoinForbidFirstKill: bool(source.autoJoinForbidFirstKill ?? 0),
        autoJoinForbidUnlock: bool(source.autoJoinForbidUnlock ?? 0),
        mercenaryAllowed: bool(source.mercenaryAllowed ?? 0),
        leaderReward: parseRewards(source.leaderReward ?? [], 'rallyBattleConfig.leaderReward'),
        leaderRewardMinMembers: int(source.leaderRewardMinMembers ?? 0, 'rallyBattleConfig.leaderRewardMinMembers'),
        matchTimeoutSeconds: int(source.matchTimeoutSeconds ?? 0, 'rallyBattleConfig.matchTimeoutSeconds'),
        inviteTimeoutSeconds: int(source.inviteTimeoutSeconds ?? 0, 'rallyBattleConfig.inviteTimeoutSeconds'),
        recruitCooldownSeconds: int(source.recruitCooldownSeconds ?? 0, 'rallyBattleConfig.recruitCooldownSeconds'),
        recruitKeepSeconds: int(source.recruitKeepSeconds ?? 0, 'rallyBattleConfig.recruitKeepSeconds'),
        autoJoinDevelopInterval: int(source.autoJoinDevelopInterval ?? 0, 'rallyBattleConfig.autoJoinDevelopInterval'),
        soloFallback: bool(source.soloFallback ?? 0),
        rewardMailId: int(source.rewardMailId ?? 0, 'rallyBattleConfig.rewardMailId'),
    });
}

function parseRallyTarget(row: unknown): IRallyTargetConfig {
    const source = record(row);
    if (!source) throw new Error('[Rally] rallyBattleTarget 配置行非法');
    const targetId = int(source.targetId, 'rallyBattleTarget.targetId', 1);
    const openRally = int(source.openRally ?? -1, 'rallyBattleTarget.openRally', -1, 1);
    return Object.freeze({
        targetId,
        targetType: int(source.targetType ?? 0, 'rallyBattleTarget.targetType'),
        openRally,
        teamSize: int(source.teamSize ?? 0, 'rallyBattleTarget.teamSize', 0, RALLY_MAX_PARTY_SIZE),
        rallyCountdownSeconds: int(source.rallyCountdownSeconds ?? -1, 'rallyBattleTarget.rallyCountdownSeconds', -1),
        allowAutoJoin: bool(source.allowAutoJoin ?? 0),
        allowManualJoin: bool(source.allowManualJoin ?? 0),
        staminaCostOverride: int(source.staminaCostOverride ?? 0, 'rallyBattleTarget.staminaCostOverride'),
        leaderReward: parseRewards(source.leaderReward ?? [], 'rallyBattleTarget.leaderReward'),
        extraReward: parseRewards(source.extraReward ?? [], 'rallyBattleTarget.extraReward'),
        mailId: int(source.mailId ?? 0, 'rallyBattleTarget.mailId'),
    });
}

export function parseRallyConfig(configRows: readonly unknown[] | null | undefined, targetRows: readonly unknown[] | null | undefined): IRallyConfig {
    const configRow = Array.isArray(configRows) ? configRows[0] : null;
    const battle = configRow ? parseRallyBattleConfig(configRow) : EMPTY_RALLY_BATTLE_CONFIG;
    const targets = new Map<number, IRallyTargetConfig>();
    for (const row of Array.isArray(targetRows) ? targetRows : []) {
        const target = parseRallyTarget(row);
        if (targets.has(target.targetId)) throw new Error(`[Rally] rallyBattleTarget 重复：${target.targetId}`);
        targets.set(target.targetId, target);
    }
    return { battle, targets };
}

async function readTable(configs: ConfigService, name: string): Promise<readonly unknown[]> {
    try {
        const rows = await configs.getTable<unknown>(name);
        return Array.isArray(rows) ? rows : [];
    } catch (error) {
        console.warn(`[Rally] 配置表读取失败：${name}`, error);
        return [];
    }
}

export async function loadRallyConfig(configs: ConfigService): Promise<IRallyConfig> {
    const [configRows, targetRows] = await Promise.all([
        readTable(configs, RALLY_TABLE.Config),
        readTable(configs, RALLY_TABLE.Target),
    ]);
    try {
        if (configRows.length === 0) console.warn('[Rally] rallyBattleConfig 为空，集结功能按未配置处理');
        return parseRallyConfig(configRows, targetRows);
    } catch (error) {
        console.warn('[Rally] 集结配置解析失败，退回未配置状态', error);
        return EMPTY_RALLY_CONFIG;
    }
}