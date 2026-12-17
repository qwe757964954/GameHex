import type { IBigMapCampConfig, IBigMapCityConfig, IBigMapCityLevelConfig } from './BigMapTypes';

export interface IBigMapLegacyCityFallback {
    readonly defenseHp: number;
    readonly radiateCapacity: number;
    readonly cityLevelCoeff: number;
}

export function buildBigMapCampCities(
    camps: ReadonlyMap<number, IBigMapCampConfig>,
    cityLevels: ReadonlyMap<number, IBigMapCityLevelConfig>,
    legacyCities: ReadonlyMap<number, IBigMapLegacyCityFallback>,
): Map<number, IBigMapCityConfig> {
    const sorted = Array.from(camps.values()).sort((a, b) => a.campId - b.campId);
    const levels = Array.from(cityLevels.values()).sort((a, b) => a.level - b.level);
    if (!levels.length) throw new Error('[BigMap] 缺少城池预览等级配置');

    const slots = new Map<number, { index: number; count: number }>();
    const totalByType = new Map<number, number>();
    for (const camp of sorted) totalByType.set(camp.occupyType, (totalByType.get(camp.occupyType) ?? 0) + 1);
    const seenByType = new Map<number, number>();

    const cities = new Map<number, IBigMapCityConfig>();
    for (const camp of sorted) {
        const index = seenByType.get(camp.occupyType) ?? 0;
        seenByType.set(camp.occupyType, index + 1);
        slots.set(camp.campId, { index, count: totalByType.get(camp.occupyType) ?? 0 });
        const legacy = legacyCities.get(camp.campId);
        const level = levels.filter((item) => item.level <= camp.chapter).pop() ?? levels[0];
        const slot = slots.get(camp.campId)!;
        cities.set(camp.campId, {
            cityId: camp.campId, name: camp.name, layer: camp.occupyType,

            available: true, cityLevel: level.level,
            unlockChapter: camp.chapter, openDay: camp.openDay, staminaCost: camp.staminaCost,
            defenseHp: legacy?.defenseHp ?? level.defenseHp,
            radiateCapacity: legacy?.radiateCapacity ?? 1,
            cityLevelCoeff: legacy?.cityLevelCoeff ?? level.cityLevelCoeff,
            prevCityId: 0, rewardCoin: 0, desc: camp.desc,
            slot: slot.index, slotCount: slot.count,
        });
    }
    return cities;
}
