import { hexGridNeighborIds } from '../../../core/hex/HexGridLayout';
import type { IBigMapCityConfig, IBigMapConfig } from './BigMapTypes';
import type { IBigMapLayout, IBigMapLayoutCity } from './BigMapLayout';
import { placeBigMapCities } from './BigMapWorld';

/** 正式城池身份由 DM 表提供。旧表仅保留离线预览数值；正式开战/结算仍由服务端处理。 */
export function withBigMapCampCities(config: IBigMapConfig): IBigMapConfig {
    const camps = Array.from(config.camps.values()).sort((a, b) => a.campId - b.campId);
    const levels = Array.from(config.cityLevels.values()).sort((a, b) => a.level - b.level);
    if (!levels.length) throw new Error('[BigMap] 缺少城池预览等级配置');
    const cities = new Map<number, IBigMapCityConfig>();
    for (const camp of camps) {
        const group = camps.filter((item) => item.occupyType === camp.occupyType);
        const legacy = config.cities.get(camp.campId);
        const level = levels.filter((item) => item.level <= camp.chapter).pop() ?? levels[0];
        cities.set(camp.campId, {
            cityId: camp.campId, name: camp.name, layer: camp.occupyType,
            //`bigMapCamp` 表里的行就是本期开放的据点，层级差异由 `occupyType` 表达。
            // 不能写成 `occupyType === 1`：表里 81 座有 58 座是军团层（2）、1 座王座层（4），
            //按个人层卡会把它们全判成「未开放」（2026-10-30 反馈）。
            available: true, cityLevel: level.level,
            unlockChapter: camp.chapter, openDay: camp.openDay, staminaCost: camp.staminaCost,
            defenseHp: legacy?.defenseHp ?? level.defenseHp,
            radiateCapacity: legacy?.radiateCapacity ?? 1,
            cityLevelCoeff: legacy?.cityLevelCoeff ?? level.cityLevelCoeff,
            prevCityId: 0, rewardCoin: 0, desc: camp.desc,
            slot: group.findIndex((item) => item.campId === camp.campId), slotCount: group.length,
        });
    }
    return { ...config, cities };
}

/** bigMap 布局的编辑器 ID 段（2001~2081）；这一段必须靠 label 映射到正式 campId。 */
const BIGMAP_EDITOR_CITY_ID_MIN = 2001;

/** 保留有效锚点、怪物与基地；新增城池复用原环位算法，重新分配相连且不重叠的势力范围。 */
export function completeBigMapCampLayout(config: IBigMapConfig, layout: IBigMapLayout): IBigMapLayout {
    //bigMap 的编辑器 ID 为 2001~2081，标签记录正式 campId；映射身份时保留手工几何。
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
        //历史布局里失效的正常段 ID：保持原样，下面会按「缺失城池」重新补位。
        ids.set(city.cityId, city.cityId);
    }
    if (layout.cities.some((city) => ids.get(city.cityId) !== city.cityId)) {
        if (new Set(ids.values()).size !== ids.size) throw new Error('[BigMap] 布局城池标签映射到重复 campId');
        layout = { ...layout,
            cities: layout.cities.map((city) => ({ ...city, cityId: ids.get(city.cityId),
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
    //多源 BFS：同距离由城池 ID 兜底，格子只归属一次，各城范围从自己的占格连通扩展。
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
