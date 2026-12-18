import {
    type BigMapResType,
    type IBigMapBaseState,
    type IBigMapCityConfig,
    type IBigMapConfig,
    type IBigMapMonsterSite,
} from './BigMapTypes';
import {
    BIGMAP_UNLOCK_TEXT,
    bigMapMonsterUnlock,
    bigMapWithinCityRange,
    type IBigMapUnlockContext,
} from './BigMapUnlock';
import { bigMapResCap } from './BigMapBase';

const BIGMAP_BASE_ATTACK = 420;
const BIGMAP_ATTACK_PER_MAIN_LEVEL = 180;
export const BIGMAP_BATTLE_TEXT = {
    closed: '页面已关闭',
    failed: '开战失败，请重试',
    pending: '正在进入战斗',
    unavailable: '当前无法进入战斗',
    campMissing: '据点未配置战斗',

    campOccupied: '该据点已被占领',
    monsterMissing: '野怪不存在',
    monsterUnavailable: '当前野怪不可挑战',

    monsterBattleUnavailable: '野怪战斗尚未接入',

    cityNotOpen: '该城池本期未开放',
    cityOccupied: '该城池已占领',
    staminaShort: (need: number): string => `行动力不足（需要 ${need}）`,
    monsterMissingConfig: '野怪配置不存在',
    monsterRespawning: '已击杀，等待刷新',
} as const;

export interface IBigMapBattleProgress {

    readonly cityHp: Readonly<Record<number, number>>;

    readonly cityWarScore: Readonly<Record<number, number>>;

    readonly monsterWarScore: Readonly<Record<number, number>>;
    readonly occupiedCityIds: readonly number[];

    readonly monsterHp: Readonly<Record<number, number>>;

    readonly monsterRespawnAt: Readonly<Record<number, number>>;
    readonly clearedMonsterLevel: number;
    readonly totalWarScore: number;
}

export function createBigMapBattleProgress(): IBigMapBattleProgress {
    return {
        cityHp: {},
        cityWarScore: {},
        monsterWarScore: {},
        occupiedCityIds: [],
        monsterHp: {},
        monsterRespawnAt: {},
        clearedMonsterLevel: 0,
        totalWarScore: 0,
    };
}

export function bigMapUnlockContextOf(
    progress: IBigMapBattleProgress,
    adventureChapter: number,

    openDay?: number,
): IBigMapUnlockContext {
    return {
        adventureChapter,
        openDay,
        occupiedCityIds: new Set(progress.occupiedCityIds),
        maxClearedMonsterLevel: progress.clearedMonsterLevel,
    };
}

export interface IBigMapAttackPreview {
    readonly staminaCost: number;
    readonly damage: number;
    readonly warScore: number;

    readonly inRange: boolean;

    readonly damageCutPct: number;
}

export function bigMapAttackPower(config: IBigMapConfig, base: IBigMapBaseState): number {
    const main = base.buildings.find((item) => item.buildingId === config.mainBuildingId);
    const level = Math.max(1, main?.level ?? 1);
    return BIGMAP_BASE_ATTACK + (level - 1) * BIGMAP_ATTACK_PER_MAIN_LEVEL;
}

export function bigMapMarginalWarScore(damage: number, cap: number): number {
    if (damage <= 0) return 0;
    const safeCap = Math.max(1, cap);
    return safeCap * (1 - Math.exp(-damage / safeCap));
}

export function bigMapRankCoeff(config: IBigMapConfig, rank: number): number {
    const table = config.ranks;
    const index = Math.max(1, Math.round(rank));
    if (index <= table.length) return table[index - 1].coeffPct / 100;
    const extra = (index - table.length) * config.scoreRule.rankExtendStepPct;
    const pct = Math.max(config.scoreRule.rankExtendMinPct, table[table.length - 1].coeffPct - extra);
    return pct / 100;
}

export function bigMapCrowdCoeff(config: IBigMapConfig, attackers: number): number {
    const { crowdBase, crowdK } = config.scoreRule;
    const count = Math.max(1, attackers);
    return crowdBase + (1 - crowdBase) * Math.exp(-crowdK * (count - 1));
}

export function bigMapCityAttackPreview(
    config: IBigMapConfig,
    base: IBigMapBaseState,
    city: IBigMapCityConfig,
    distanceToCity: number,
    attackers = 1,
    rank = 1,
    playerCampId = 0,
): IBigMapAttackPreview {
    const inRange = bigMapWithinCityRange(city, distanceToCity, playerCampId);
    const cutPct = inRange ? 0 : config.scoreRule.offRangeDamageCutPct;
    const damage = Math.max(1, Math.round(
        bigMapAttackPower(config, base) * (1 - cutPct / 100),
    ));
    const levelConfig = config.cityLevels.get(city.cityLevel);
    const warScoreRate = levelConfig ? levelConfig.warScoreRate : 1;
    const warScore = Math.round(
        bigMapMarginalWarScore(damage, config.scoreRule.marginalDamageCap)
        *warScoreRate
        *bigMapRankCoeff(config, rank)
        *bigMapCrowdCoeff(config, attackers),
    );
    return { staminaCost: city.staminaCost, damage, warScore, inRange, damageCutPct: cutPct };
}

export interface IBigMapAttackOutcome {
    readonly ok: boolean;
    readonly reason: string;
    readonly preview: IBigMapAttackPreview | null;
    readonly base: IBigMapBaseState | null;
    readonly progress: IBigMapBattleProgress | null;

    readonly breached: boolean;

    readonly occupied: boolean;

    readonly reward: Readonly<Partial<Record<BigMapResType, number>>>;
}

export interface IBigMapAttackOptions {

    readonly adventureChapter: number;

    readonly openDay?: number;

    readonly attackers?: number;

    readonly rank?: number;

    readonly playerCampId?: number;
}

function fail(reason: string, preview: IBigMapAttackPreview | null = null): IBigMapAttackOutcome {
    return { ok: false, reason, preview, base: null, progress: null, breached: false, occupied: false, reward: {} };
}

function spendStamina(base: IBigMapBaseState, cost: number): IBigMapBaseState | null {
    if (base.stamina < cost) return null;
    return { ...base, stamina: base.stamina - cost };
}

function addRes(
    config: IBigMapConfig,
    base: IBigMapBaseState,
    gain: Readonly<Partial<Record<BigMapResType, number>>>,
): IBigMapBaseState {
    const res = { ...base.res };
    for (const [key, value] of Object.entries(gain)) {
        const type = key as BigMapResType;
        const cap = bigMapResCap(config, base, type);
        res[type] = Math.min(cap, res[type] + (value ?? 0));
    }
    return { ...base, res };
}

export function bigMapAttackCity(
    config: IBigMapConfig,
    base: IBigMapBaseState,
    progress: IBigMapBattleProgress,
    city: IBigMapCityConfig,
    distanceToCity: number,
    options: IBigMapAttackOptions,
): IBigMapAttackOutcome {
    const openDay = options.openDay;
    const attackers = options.attackers ?? 1;
    const rank = options.rank ?? 1;

    if (!city.available) return fail(BIGMAP_BATTLE_TEXT.cityNotOpen);
    if (progress.occupiedCityIds.includes(city.cityId)) return fail(BIGMAP_BATTLE_TEXT.cityOccupied);
    if (options.adventureChapter < city.unlockChapter) return fail(BIGMAP_UNLOCK_TEXT.chapter(city.unlockChapter));

    if (openDay !== undefined && openDay < city.openDay) return fail(BIGMAP_UNLOCK_TEXT.cityOpenDay(city.openDay));
    if (city.prevCityId !== 0 && !progress.occupiedCityIds.includes(city.prevCityId)) {
        return fail(BIGMAP_UNLOCK_TEXT.cityPrevNotOccupied);
    }

    const preview = bigMapCityAttackPreview(
        config, base, city, distanceToCity, attackers, rank, options.playerCampId ?? 0,
    );
    const nextBase = spendStamina(base, preview.staminaCost);
    if (!nextBase) return fail(BIGMAP_BATTLE_TEXT.staminaShort(preview.staminaCost), preview);

    const hpBefore = progress.cityHp[city.cityId] ?? city.defenseHp;
    const hpAfter = Math.max(0, hpBefore - preview.damage);
    const warScoreTotal = (progress.cityWarScore[city.cityId] ?? 0) + preview.warScore;

    const levelConfig = config.cityLevels.get(city.cityLevel);
    const minOccupyWarScore = levelConfig ? levelConfig.minOccupyWarScore : 0;
    const occupyScore = levelConfig ? levelConfig.occupyScore : 0;
    const breached = hpBefore > 0 && hpAfter <= 0;
    const occupied = hpAfter <= 0 && warScoreTotal >= minOccupyWarScore;

    let reward: Partial<Record<BigMapResType, number>> = {};
    let finalBase = nextBase;
    if (occupied) {
        reward = { coin: city.rewardCoin };
        finalBase = addRes(config, nextBase, reward);
    }

    return {
        ok: true,
        reason: '',
        preview,
        base: finalBase,
        progress: {
            ...progress,
            cityHp: { ...progress.cityHp, [city.cityId]: occupied ? city.defenseHp : hpAfter },

            cityWarScore: { ...progress.cityWarScore, [city.cityId]: occupied ? 0 : warScoreTotal },
            occupiedCityIds: occupied
                ? [...progress.occupiedCityIds, city.cityId]
                : progress.occupiedCityIds,
            totalWarScore: progress.totalWarScore
                + preview.warScore
                + (occupied ? occupyScore : 0),
        },
        breached,
        occupied,
        reward,
    };
}

export function bigMapMonsterAttackPreview(
    config: IBigMapConfig,
    base: IBigMapBaseState,
    site: IBigMapMonsterSite,
    rank = 1,
): IBigMapAttackPreview {
    const monster = config.monsters.get(site.monsterId);
    const damage = Math.max(1, Math.round(bigMapAttackPower(config, base)));
    const warScore = Math.round(
        bigMapMarginalWarScore(damage, config.scoreRule.marginalDamageCap)
        *bigMapRankCoeff(config, rank),
    );
    return { staminaCost: monster ? monster.staminaCost : 0, damage, warScore, inRange: true, damageCutPct: 0 };
}

export function bigMapAttackMonster(
    config: IBigMapConfig,
    base: IBigMapBaseState,
    progress: IBigMapBattleProgress,
    site: IBigMapMonsterSite,
    now: number,
    rank = 1,
): IBigMapAttackOutcome {
    const monster = config.monsters.get(site.monsterId);
    if (!monster) return fail(BIGMAP_BATTLE_TEXT.monsterMissingConfig);
    const offline = monster.offlineBattle;
    if (!offline) return fail(BIGMAP_BATTLE_TEXT.monsterBattleUnavailable);
    const unlock = bigMapMonsterUnlock(monster, {
        adventureChapter: 0,
        occupiedCityIds: new Set(progress.occupiedCityIds),
        maxClearedMonsterLevel: progress.clearedMonsterLevel,
    });
    if (!unlock.unlocked) return fail(unlock.reason);
    const respawnAt = progress.monsterRespawnAt[site.instanceId] ?? 0;
    if (respawnAt > now) return fail(BIGMAP_BATTLE_TEXT.monsterRespawning);

    const preview = bigMapMonsterAttackPreview(config, base, site, rank);
    const nextBase = spendStamina(base, preview.staminaCost);
    if (!nextBase) return fail(BIGMAP_BATTLE_TEXT.staminaShort(preview.staminaCost), preview);

    const hpBefore = progress.monsterHp[site.instanceId] ?? offline.defenseHp;
    const hpAfter = Math.max(0, hpBefore - preview.damage);
    const killed = hpAfter <= 0;
    const warScoreTotal = (progress.monsterWarScore[site.instanceId] ?? 0) + preview.warScore;

    const reward: Partial<Record<BigMapResType, number>> = killed
        ? {
            grain: offline.rewardGrain,
            wood: offline.rewardWood,
            iron: offline.rewardIron,
            coin: offline.rewardCoin,
        }
        : {};

    return {
        ok: true,
        reason: '',
        preview,
        base: killed ? addRes(config, nextBase, reward) : nextBase,
        progress: {
            ...progress,
            monsterHp: { ...progress.monsterHp, [site.instanceId]: killed ? offline.defenseHp : hpAfter },
            monsterRespawnAt: killed
                ? { ...progress.monsterRespawnAt, [site.instanceId]: now + offline.respawnSeconds }
                : progress.monsterRespawnAt,
            monsterWarScore: { ...progress.monsterWarScore, [site.instanceId]: killed ? 0 : warScoreTotal },
            clearedMonsterLevel: killed
                ? Math.max(progress.clearedMonsterLevel, monster.level)
                : progress.clearedMonsterLevel,
            totalWarScore: progress.totalWarScore + preview.warScore + (killed ? offline.warScore : 0),
        },
        breached: killed,
        occupied: false,
        reward,
    };
}

export function bigMapCityHpRatio(
    progress: IBigMapBattleProgress,
    city: IBigMapCityConfig,
): number {
    const hp = progress.cityHp[city.cityId] ?? city.defenseHp;
    return Math.max(0, Math.min(1, hp / Math.max(1, city.defenseHp)));
}

export function bigMapMonsterHpRatio(
    config: IBigMapConfig,
    progress: IBigMapBattleProgress,
    site: IBigMapMonsterSite,
): number | null {
    const monster = config.monsters.get(site.monsterId);
    if (!monster) return 0;
    const offline = monster.offlineBattle;
    if (!offline) return null;
    const hp = progress.monsterHp[site.instanceId] ?? offline.defenseHp;
    return Math.max(0, Math.min(1, hp / Math.max(1, offline.defenseHp)));
}
