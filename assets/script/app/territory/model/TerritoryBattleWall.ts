import {
    HEX_GRID_CONTENT_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_FACE_WIDTH,
    hexGridNeighborIds,
    type IHexGridLayout,
} from '../../../core/hex/HexGridLayout';
import { isTerritoryBattleSite, TERRITORY_SITE_TYPE, type TerritorySite } from './TerritoryMapConfig';

/**
 * 领地战斗地块城墙（2026-12-18）：把战斗内城墙碎片沿**未通关的红色战斗地块**外缘围一圈。
 *
 * 对齐战斗内 `ZCWallGeometry` / `buildZCWallPlacements` 的摆放口径（同一套顶点/边方向/拼角掩码，
 * 同一份 `wallSkin_0_*` 碎片图与 3 倍密度）：领地只用默认皮肤（玩家侧皮肤无关），
 * 围合对象换成「带战斗配置 id 的战斗站点片」——关卡据点 / BOSS 据点 / 异步据点（`configId`）
 * 与巡逻怪片区（`battleId`）的整片格集合（站点格 + `footprint`）；同片内部邻边不砌墙，
 * 不同片相邻的公共边保留一道（按几何去重只画一次）。
 *
 * 纯 TS、零 `cc`：视图负责把未通过（含红色与前置卡灰、已揭示）战斗格筛出来再交给这里。
 */

/** 战斗内城墙图集密度：碎片帧按原始尺寸 / 3 落格（与 `ZCWallRenderer.WALL_ART_DENSITY` 一致）。 */
export const TERRITORY_BATTLE_WALL_ART_DENSITY = 3;

/** 领地城墙皮肤（`wallSkin_0_*`）：战斗内默认皮肤，未装备皮肤时的同一套灰墙。 */
export const TERRITORY_BATTLE_WALL_SKIN = 0;

/** 城墙碎片部件名（与战斗 `ZC_WALL_PARTS` 同表：边片 + 按位掩码选出的拼角片）。 */
export const TERRITORY_BATTLE_WALL_PARTS = [
    'edge_0', 'edge_1', 'edge_2',
    'join_1', 'join_2', 'join_4', 'join_8', 'join_16', 'join_32',
    'join_5', 'join_10', 'join_17', 'join_20', 'join_34', 'join_40',
    'join_21', 'join_42',
] as const;

export type TerritoryBattleWallPart = typeof TERRITORY_BATTLE_WALL_PARTS[number];

const WALL_TOP_HALF_WIDTH = HEX_GRID_FACE_WIDTH / 2;
const WALL_TOP_HALF_HEIGHT = HEX_GRID_FACE_HEIGHT / 2;

/**
 * 六边形顶面顶点（相对格心；含 `HEX_GRID_CONTENT_LIFT`，与战斗 `ZC_HEX_TOP_VERTICES` 同源算式）。
 * 顶点序决定边的方向与拼角掩码：必须与 `ZCOutlineLayer` / `ZCWallGeometry` 完全同序。
 */
export const TERRITORY_BATTLE_WALL_VERTICES: ReadonlyArray<readonly [number, number]> = Object.freeze([
    [WALL_TOP_HALF_WIDTH, HEX_GRID_CONTENT_LIFT],
    [WALL_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT + WALL_TOP_HALF_HEIGHT],
    [-WALL_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT + WALL_TOP_HALF_HEIGHT],
    [-WALL_TOP_HALF_WIDTH, HEX_GRID_CONTENT_LIFT],
    [-WALL_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT - WALL_TOP_HALF_HEIGHT],
    [WALL_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT - WALL_TOP_HALF_HEIGHT],
] as const);

/** 邻格与边外法线的对齐阈值（同 `ZCWallGeometry`：偏扁顶面斜边固有 ~6px 偏移，低于它判为无邻格）。 */
const WALL_EDGE_NEIGHBOR_MIN_ALIGNMENT = 0.85;

/** 顶点键 / 边去重键的小数刻度：坐标来自 0.25/0.75 步进，放两位小数足够且防浮点抖动。 */
const WALL_KEY_SCALE = 100;

function battleWallGroupKey(site: TerritorySite): string | null {
    if (site.type === TERRITORY_SITE_TYPE.PatrolChest) {
        // 巡逻怪片区：战斗配置 id 是 `battleId`（同 battleId 的整片巡逻格一起围合 / 一起撤墙）。
        const battleId = site.battleId;
        return typeof battleId === 'number' && Number.isInteger(battleId) && battleId > 0
            ? 'patrol:' + battleId
            : null;
    }
    if (!isTerritoryBattleSite(site)) return null;
    // 关卡据点 / BOSS 据点 / 异步据点：`configId` 即战斗配置 id（同 id 的多格关卡片归为一组）。
    const configId = (site.configId ?? '').trim();
    return /^\d+$/.test(configId) ? 'battle:' + configId : null;
}

/**
 * 每一格属于哪一片「带战斗配置 id 的战斗地块」（`cellId → 片 key`）。
 *
 * 范围 = 站点格 + `footprint`：`chapter_02` 起关卡据点自带多格 `footprint`，`chapter_01` 的
 * 关卡归属格（同 `configId` 的无建筑兄弟格）也在 sites 里，两路都要收。
 * 固定资源宝箱 / 奖励据点 / 装饰 / 随机格不在本表内（它们不砌城墙）。
 */
export function territoryBattleWallGroupByCell(sites: readonly TerritorySite[]): ReadonlyMap<number, string> {
    const groups = new Map<number, string>();
    for (const site of sites) {
        const group = battleWallGroupKey(site);
        if (group === null) continue;
        if (!groups.has(site.cellId)) groups.set(site.cellId, group);
        for (const cell of site.footprint ?? []) {
            if (!groups.has(cell)) groups.set(cell, group);
        }
    }
    return groups;
}

export interface ITerritoryBattleWallPlacement {
    readonly part: TerritoryBattleWallPart;
    readonly x: number;
    readonly y: number;
}

export interface ITerritoryBattleWallPlacementInput {
    /** 未通过的战斗格（已由视图按「揭示 + 未通过」筛好，含红色与前置卡灰）。 */
    readonly cells: readonly number[];
    readonly groupByCell: ReadonlyMap<number, string>;
    readonly layout: IHexGridLayout;
    readonly rows: number;
    readonly columns: number;
}

/**
 * 生成城墙碎片摆放表（按战斗内同一画家序：y 大的先画、小的后画 ⇒ 靠下的墙压靠上的墙）。
 *
 * 逐格取 6 条边：邻格同片 ⇒ 内部边不砌；其余边都砌（邻格是别的战斗片时两边各写一次，
 * 按「部件名 + 中点」去重为一条）。顶点掩码按全部砌出的边按位或 ⇒ 拼角片与战斗内同一张表。
 */
export function territoryBattleWallPlacements(input: ITerritoryBattleWallPlacementInput): ITerritoryBattleWallPlacement[] {
    const { cells, groupByCell, layout, rows, columns } = input;
    const placements: ITerritoryBattleWallPlacement[] = [];
    if (!cells.length || !layout?.points?.size) return placements;
    const wallCells = new Set(cells);
    const edgeKeys = new Set<string>();
    const vertices = new Map<string, { mask: number; x: number; y: number }>();

    const addVertex = (x: number, y: number, bit: number): void => {
        const key = Math.round(x * WALL_KEY_SCALE) + ':' + Math.round(y * WALL_KEY_SCALE);
        const vertex = vertices.get(key);
        if (vertex) vertex.mask |= bit;
        else vertices.set(key, { mask: bit, x, y });
    };

    for (const cell of cells) {
        const group = groupByCell.get(cell);
        if (group === undefined) continue;
        const center = layout.points.get(cell);
        if (!center) continue;
        const neighbors: Array<{ id: number; x: number; y: number }> = [];
        for (const id of hexGridNeighborIds(cell, rows, columns)) {
            const point = layout.points.get(id);
            if (point) neighbors.push({ id, x: point.x, y: point.y });
        }
        for (let edge = 0; edge < 6; edge += 1) {
            const [fromX, fromY] = TERRITORY_BATTLE_WALL_VERTICES[edge];
            const [toX, toY] = TERRITORY_BATTLE_WALL_VERTICES[(edge + 1) % 6];
            // 边外法线取顶点中点的方向（扁六边形下与邻格连线固有 ~6px 偏差，按对齐度找邻格）。
            const normal = Math.atan2((fromY + toY) / 2, (fromX + toX) / 2);
            let adjacentId = -1;
            let best = -Infinity;
            for (const neighbor of neighbors) {
                const dx = neighbor.x - center.x;
                const dy = neighbor.y - center.y;
                const length = Math.hypot(dx, dy);
                if (length <= 0) continue;
                const alignment = (dx * Math.cos(normal) + dy * Math.sin(normal)) / length;
                if (alignment > best) {
                    best = alignment;
                    adjacentId = neighbor.id;
                }
            }
            if (best <= WALL_EDGE_NEIGHBOR_MIN_ALIGNMENT) adjacentId = -1;
            // 同一战斗片内的相邻格不砌内墙（整片共享一圈外轮廓）；跨片公共边保留作分隔墙。
            if (adjacentId >= 0 && wallCells.has(adjacentId) && groupByCell.get(adjacentId) === group) continue;
            const startX = center.x + fromX;
            const startY = center.y + fromY;
            const endX = center.x + toX;
            const endY = center.y + toY;
            const direction = (Math.round(Math.atan2(endY - startY, endX - startX) / (Math.PI / 3)) + 6) % 6;
            const x = (startX + endX) / 2;
            const y = (startY + endY) / 2;
            const part = ('edge_' + (direction % 3)) as TerritoryBattleWallPart;
            const key = part + ':' + Math.round(x * WALL_KEY_SCALE) + ':' + Math.round(y * WALL_KEY_SCALE);
            if (edgeKeys.has(key)) continue;
            edgeKeys.add(key);
            placements.push({ part, x, y });
            addVertex(startX, startY, 1 << direction);
            addVertex(endX, endY, 1 << ((direction + 3) % 6));
        }
    }
    for (const vertex of vertices.values()) {
        placements.push({ part: ('join_' + vertex.mask) as TerritoryBattleWallPart, x: vertex.x, y: vertex.y });
    }
    // 与战斗 `buildZCWallPlacements` 同一排序：y 大的先画、x 小的先画（稳定排序保留边片在拼角片之前）。
    return placements.sort((a, b) => b.y - a.y || a.x - b.x);
}
