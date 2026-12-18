import { hexGridNeighborIds } from '../../../core/hex/HexGridLayout';
import type { IBigMapConfig } from './BigMapTypes';
import type { IBigMapLayout, IBigMapLayoutCity } from './BigMapLayout';
import { placeBigMapCities } from './BigMapWorld';
import { buildBigMapCampCities } from './BigMapCampCityConfig';

export function withBigMapCampCities(config: IBigMapConfig): IBigMapConfig {
    return { ...config, cities: buildBigMapCampCities(config.camps, config.cityLevels, config.cities) };
}

const BIGMAP_EDITOR_CITY_ID_MIN = 2001;

export function completeBigMapCampLayout(config: IBigMapConfig, layout: IBigMapLayout): IBigMapLayout {

    const ids = new Map<number, number>();
    for (const city of layout.cities) {
        if (config.cities.has(city.cityId)) {
            ids.set(city.cityId, city.cityId);
            continue;
        }
        const campId = Number(city.label);
        if (Number.isInteger(campId) && config.cities.has(campId)) {
            ids.set(city.cityId, campId);
            continue;
        }
        if (city.cityId >= BIGMAP_EDITOR_CITY_ID_MIN) {
            throw new Error(`[BigMap] 布局城池 ${city.cityId} 的编号 "${city.label}" 不是有效 campId`
                + '（用编辑器 ID 的布局必须填配置表里的正整数编号，如 801）');
        }

        ids.set(city.cityId, city.cityId);
    }
    if (layout.cities.some((city) => ids.get(city.cityId) !== city.cityId)) {
        if (new Set(ids.values()).size !== ids.size) throw new Error('[BigMap] 布局城池标签映射到重复 campId');
        layout = { ...layout,
            cities: layout.cities.map((city) => ({ ...city, cityId: ids.get(city.cityId) ?? city.cityId,
                adjacentCityIds: city.adjacentCityIds.map((id) => ids.get(id) ?? id),
            })),
            spawnZones: layout.spawnZones.map((zone) => ({ ...zone, cityId: ids.get(zone.cityId) ?? zone.cityId })),
        };
    }
    const kept = layout.cities.filter((city) => config.cities.has(city.cityId));
    if (kept.length === layout.cities.length && kept.length === config.cities.size) return layout;
    const keptIds = new Set(kept.map((city) => city.cityId));
    const reserved = new Set([
        ...kept.flatMap((city) => [...city.hexIds]),
        ...layout.monsters.flatMap((monster) => [...monster.hexIds]),
        ...layout.bases.map((base) => base.hexId), ...layout.blocked,
        ...layout.points.flatMap((point) => [...point.hexIds]),
    ]);
    const missing = new Map([...config.cities].filter(([id]) => !keptIds.has(id)));
    const added = placeBigMapCities({ ...config, cities: missing }, layout.terrainSeed, reserved);
    if (added.size !== missing.size) throw new Error('[BigMap] 当前地图无法容纳全部城池');
    const cities: IBigMapLayoutCity[] = [...kept, ...Array.from(added.values()).map((site) => ({
        cityId: site.cityId, anchorHexId: site.anchorHexId, hexIds: site.hexIds, ring: site.ring,
        rangeHex: [], adjacentCityIds: [], label: String(site.cityId),
    }))].sort((a, b) => a.cityId - b.cityId);
    const regions = cities.map((city) => ({ city, rangeHex: [] as number[], adjacent: new Set<number>() }));
    type Region = typeof regions[number];
    const owners = new Map<number, Region>();
    const queue: { id: number; owner: Region }[] = [];
    for (const owner of regions) for (const id of owner.city.hexIds) {
        owners.set(id, owner); owner.rangeHex.push(id); queue.push({ id, owner });
    }

    for (let cursor = 0; cursor < queue.length; cursor++) {
        const { id, owner } = queue[cursor];
        for (const next of hexGridNeighborIds(id, layout.rows, layout.columns)) {
            const other = owners.get(next);
            if (other) {
                if (other !== owner) { owner.adjacent.add(other.city.cityId); other.adjacent.add(owner.city.cityId); }
                continue;
            }
            owners.set(next, owner);
            owner.rangeHex.push(next);
            queue.push({ id: next, owner });
        }
    }
    return { ...layout, cities: regions.map(({ city, rangeHex, adjacent }) => ({ ...city,
        rangeHex: rangeHex.sort((a, b) => a - b),
        adjacentCityIds: [...adjacent].sort((a, b) => a - b),
    })) };
}
