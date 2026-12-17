import {
    BigMapCityState,
    type IBigMapBuildingConfig,
    type IBigMapCityConfig,
    type IBigMapConfig,
    type IBigMapMonsterConfig,
} from './BigMapTypes';

export interface IBigMapUnlockContext {

    readonly adventureChapter: number;

    readonly openDay?: number;

    readonly occupiedCityIds: ReadonlySet<number>;

    readonly maxClearedMonsterLevel: number;
}

export interface IBigMapUnlockResult {
    readonly unlocked: boolean;

    readonly reason: string;
}

const OK: IBigMapUnlockResult = { unlocked: true, reason: '' };

export function bigMapLocked(reason: string): IBigMapUnlockResult {
    return { unlocked: false, reason };
}

export const BIGMAP_UNLOCK_TEXT = {

    chapter: (chapter: number): string => `通关冒险第 ${chapter} 章解锁`,

    openDay: (day: number): string => `开服第 ${day} 天解锁`,

    seasonShop: '需在赛季小玩法商店购买',

    upgradeChapter: (chapter: number): string => `通关冒险第 ${chapter} 章解锁建筑升级`,

    cityUnavailable: '联盟 / 战盟玩法本期未开放',

    cityOpenDay: (day: number): string => `开服第 ${day} 天开放`,

    cityPrevNotOccupied: '需先占领前置城池',

    monsterRulePending: '野怪解锁条件待服务端确认',

    monsterPrevLevel: (level: number): string => `需先通关 ${level} 级野怪`,

    monsterNoBattle: '野怪配置缺少战斗信息',
} as const;

export function bigMapBuildingUnlock(
    building: IBigMapBuildingConfig,
    context: IBigMapUnlockContext,
): IBigMapUnlockResult {

    if (building.unlockType === 2) {
        const day = Math.max(0, building.unlockParam);

        if (context.openDay !== undefined && context.openDay < day) {
            return bigMapLocked(BIGMAP_UNLOCK_TEXT.openDay(day));
        }
        return OK;
    }
    if (building.unlockType === 3) {
        return bigMapLocked(BIGMAP_UNLOCK_TEXT.seasonShop);
    }
    if (building.unlockChapter > context.adventureChapter) {
        return bigMapLocked(BIGMAP_UNLOCK_TEXT.chapter(building.unlockChapter));
    }
    return OK;
}

export function bigMapUnlockedBuildings(
    config: IBigMapConfig,
    context: IBigMapUnlockContext,
): readonly IBigMapBuildingConfig[] {
    return Array.from(config.buildings.values())
        .filter((building) => bigMapBuildingUnlock(building, context).unlocked)
        .sort((a, b) => a.sort - b.sort || a.id - b.id);
}

export function bigMapUpgradeUnlock(config: IBigMapConfig, context: IBigMapUnlockContext): IBigMapUnlockResult {
    const chapter = config.queue.upgradeUnlockChapter;
    if (context.adventureChapter < chapter) {
        return bigMapLocked(BIGMAP_UNLOCK_TEXT.upgradeChapter(chapter));
    }
    return OK;
}

export function bigMapCityState(city: IBigMapCityConfig, context: IBigMapUnlockContext): BigMapCityState {
    if (!city.available) return BigMapCityState.Unavailable;
    if (context.occupiedCityIds.has(city.cityId)) return BigMapCityState.Occupied;
    return bigMapCityUnlock(city, context).unlocked ? BigMapCityState.Open : BigMapCityState.Locked;
}

export function bigMapCityUnlock(city: IBigMapCityConfig, context: IBigMapUnlockContext): IBigMapUnlockResult {
    if (!city.available) return bigMapLocked(BIGMAP_UNLOCK_TEXT.cityUnavailable);
    if (context.adventureChapter < city.unlockChapter) {
        return bigMapLocked(BIGMAP_UNLOCK_TEXT.chapter(city.unlockChapter));
    }

    if (context.openDay !== undefined && context.openDay < city.openDay) {
        return bigMapLocked(BIGMAP_UNLOCK_TEXT.cityOpenDay(city.openDay));
    }
    if (city.prevCityId !== 0 && !context.occupiedCityIds.has(city.prevCityId)) {
        return bigMapLocked(BIGMAP_UNLOCK_TEXT.cityPrevNotOccupied);
    }
    return OK;
}

export function bigMapNextTargetCity(
    config: IBigMapConfig,
    context: IBigMapUnlockContext,
): IBigMapCityConfig | null {
    const open = Array.from(config.cities.values())
        .filter((city) => bigMapCityState(city, context) === BigMapCityState.Open)
        .sort((a, b) => a.cityLevel - b.cityLevel || a.cityId - b.cityId);
    return open.length > 0 ? open[0] : null;
}

export function bigMapMonsterUnlock(
    monster: IBigMapMonsterConfig,
    context: IBigMapUnlockContext,
): IBigMapUnlockResult {
    if (monster.battle) {
        if (monster.battle.unlockType !== 0) return bigMapLocked(BIGMAP_UNLOCK_TEXT.monsterRulePending);

        const preLevel = monster.level - 1;
        if (preLevel > context.maxClearedMonsterLevel) {
            return bigMapLocked(BIGMAP_UNLOCK_TEXT.monsterPrevLevel(preLevel));
        }
        return OK;
    }
    const offline = monster.offlineBattle;
    if (!offline) return bigMapLocked(BIGMAP_UNLOCK_TEXT.monsterNoBattle);
    if (offline.preLevel > context.maxClearedMonsterLevel) {
        return bigMapLocked(BIGMAP_UNLOCK_TEXT.monsterPrevLevel(offline.preLevel));
    }
    return OK;
}

export function bigMapWithinCityRange(
    city: IBigMapCityConfig,
    hexDistance: number,
    playerCampId = 0,
): boolean {
    if (playerCampId > 0) return city.cityId === playerCampId;
    return hexDistance <= city.radiateCapacity;
}
