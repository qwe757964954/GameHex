import { circleHexes } from './bigmap-format.js';

/** 采样间隔不超过半格，快速拖动也会覆盖路径中间的格子。 */
export function extendStroke(cells, from, to, spacing, hit, radius, rows, columns) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / spacing));
    let last = -1;
    for (let i = 0; i <= steps; i++) {
        const id = hit(from.x + dx * i / steps, from.y + dy * i / steps);
        if (id < 0 || id === last) continue;
        last = id;
        if (radius === 0) cells.add(id);
        else for (const neighbor of circleHexes(id, radius, rows, columns)) cells.add(neighbor);
    }
}

/** 只输出实际变化。还原地形就是移除覆盖，保留种子生成结果。 */
export function terrainStroke(overrides, cells, terrain, seedTerrain) {
    const next = new Map(overrides.map(entry => [entry.hexId, entry.terrain]));
    let changed = false;
    for (const id of cells) {
        if (!terrain || seedTerrain(id) === terrain) {
            if (next.delete(id)) changed = true;
        } else if (next.get(id) !== terrain) {
            next.set(id, terrain);
            changed = true;
        }
    }
    return changed ? Array.from(next, ([hexId, terrain]) => ({ hexId, terrain })) : overrides;
}

export function rangeStroke(range, cells, remove) {
    const next = new Set(range);
    const before = next.size;
    for (const id of cells) {
        if (remove) next.delete(id);
        else next.add(id);
    }
    return next.size === before ? range : [...next];
}
