/**
 * 导出「铺法 + 让位变体」给离线判图用（不参与运行时）。
 *
 * 用法：
 *   npx tsx --require ./tools/cocos-easing-loader.cjs tools/preview/preview_cloud_variant_dump.ts
 *   python tools/preview/preview_cloud_variant.py
 *
 * 产物：`tmp/slots_variants.json` → `docs/章节地图云块让位对比.png`
 *
 * 为什么走"TS 导出 + Python 画"两段：铺法是 `territoryCloudSlots` 的真实现，
 * 在 Python 里重写一遍必然和运行时漂移（老 `preview_cloud_field.py` 就是这么退化的）。
 * 这里只搬运真结果，画笔交给 PIL。
 */
import * as fs from 'fs';
import * as cloud from '../../assets/script/app/territory/view/TerritoryCloud';
import * as grid from '../../assets/script/core/hex/HexGridLayout';

const ROWS = 16;
const COLUMNS = 16;

const full = new Map<number, { x: number; y: number }>();
for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLUMNS; c += 1) {
        const p = grid.hexGridViewPoint(r, c, ROWS, COLUMNS);
        full.set(r * COLUMNS + c, { x: p.x, y: p.y });
    }
}

/** 有内容的"地块" = 中间一块菱形（章节图里大量格网空格是没有地块的）。 */
const tiles = new Map<number, { x: number; y: number }>();
for (const [id, p] of full) {
    const r = Math.floor(id / COLUMNS);
    const c = id % COLUMNS;
    if (Math.abs(r - 7.5) + Math.abs(c - 7.5) > 7) continue;
    tiles.set(id, p);
}

/** 已解锁 = 起始格往外扩散的一坨。 */
const revealed = new Set<number>();
for (const [id] of tiles) {
    const r = Math.floor(id / COLUMNS);
    const c = id % COLUMNS;
    if (Math.abs(r - 5) + Math.abs(c - 5) <= 4) revealed.add(id);
}

/** 「预告 footprint」：画成地块、但不在 `cloudCells` 里的已解锁格（`chapter_02` 起有）。 */
const footprint = [...revealed].slice(0, Math.round(revealed.size * 0.25));
for (const id of footprint) tiles.delete(id);

const withFull = cloud.territoryCloudSlots(tiles, revealed, 1, [], full);
const blind = cloud.territoryCloudSlots(tiles, revealed, 1, []);

const cells = [
    ...[...full].filter(([id]) => !tiles.has(id) && !revealed.has(id))
        .map(([id, p]) => ({ id, x: p.x, y: p.y + grid.HEX_GRID_CONTENT_LIFT, kind: 'empty' })),
    ...[...tiles].map(([id, p]) => ({
        id, x: p.x, y: p.y + grid.HEX_GRID_CONTENT_LIFT,
        kind: revealed.has(id) ? 'revealed' : 'fog',
    })),
    ...footprint.map((id) => {
        const p = full.get(id)!;
        return { id, x: p.x, y: p.y + grid.HEX_GRID_CONTENT_LIFT, kind: 'footprint' };
    }),
];

fs.writeFileSync('tmp/slots_variants.json', JSON.stringify({ cells, slots: withFull, blind }, null, 0));
console.log('地块', tiles.size, '/ 已解锁', revealed.size, '(其中 footprint', footprint.length, ')');
console.log('云块 全量格网', withFull.length, '换图', withFull.filter((s) => s.variant > 0).length);
console.log('云块 只云格  ', blind.length, '换图', blind.filter((s) => s.variant > 0).length);
