import type { ZCFaction, ZCHexConfig } from '../model/ZCMapConfig';
import type { ZCGameRenderFrame } from '../model/ZCGameRenderFrame';
import { ZCBuildingType } from '../model/ZCGameTypes';
import { mapToViewX, mapToViewY } from './ZCGameViewUtil';
import { ZC_OUTLINE_HEX_POINTS } from './ZCOutlineLayer';

/** 完整墙显示六边；新击破的墙只隐藏命中的一边；旧版整墙已毁状态保持全隐藏。*/
export function shouldRenderWallEdge(
    wall: Readonly<{ wallHp: number; wallBreachedEdge?: number | null }>,
    edge: number,
): boolean {
    if (wall.wallHp > 0) return true;
    return Number.isInteger(wall.wallBreachedEdge) && wall.wallBreachedEdge !== edge;
}

interface ZCWallSegmentGeometry {
    readonly adjacentId: number | null;
    readonly startX: number;
    readonly startY: number;
    readonly endX: number;
    readonly endY: number;
    readonly y: number;
}

/** Minimum cosine for matching an edge to a neighbor; false matches reach 0.737, valid matches >= 0.951.*/
const WALL_EDGE_NEIGHBOR_MIN_ALIGNMENT = 0.85;

export const ZC_WALL_PARTS = [
    'edge_0', 'edge_1', 'edge_2',
    'join_1', 'join_2', 'join_4', 'join_8', 'join_16', 'join_32',
    'join_5', 'join_10', 'join_17', 'join_20', 'join_34', 'join_40',
    'join_21', 'join_42',
] as const;

export interface ZCWallSpritePlacement {
    readonly owner: ZCFaction;
    readonly x: number;
    readonly y: number;
    readonly part: string;
}

interface WallVertex {
    readonly owner: ZCFaction;
    readonly x: number;
    readonly y: number;
    mask: number;
}

const WALL_VERTEX_KEY_SCALE = 100;

/** 共用顶点按阵营隔离，量化仅用于消除格心运算产生的浮点尾差。 */
function wallVertex(vertices: Map<string, WallVertex>, owner: ZCFaction, x: number, y: number): WallVertex {
    const key = owner + ':' + Math.round(x * WALL_VERTEX_KEY_SCALE) + ':' + Math.round(y * WALL_VERTEX_KEY_SCALE);
    const existing = vertices.get(key);
    if (existing) return existing;
    const vertex = { owner, x, y, mask: 0 };
    vertices.set(key, vertex);
    return vertex;
}

/** 墙段和接头共用棋盘格面的定位，散图只负责墙体外观。 */
export function buildZCWallPlacements(frame: ZCGameRenderFrame, geometry: ZCWallGeometry): ZCWallSpritePlacement[] {
    const placements: ZCWallSpritePlacement[] = [];
    const vertices = new Map<string, WallVertex>();
    const visited = new Set<number>();
    for (const state of frame.snapshot.hexes) {
        if ((!state.developmentResolved && state.building === ZCBuildingType.None) || visited.has(state.id)) continue;
        const hexFrame = frame.hexesById.get(state.id);
        if (!hexFrame) continue;
        const connected = new Set(hexFrame.connectedDevelopedHexIds);
        for (const id of connected) visited.add(id);
        for (const id of connected) {
            const wall = frame.snapshot.hexes[id];
            if (wall.wallHp <= 0 && !Number.isInteger(wall.wallBreachedEdge)) continue;
            for (const [edge, segment] of geometry.edges(id).entries()) {
                if (!shouldRenderWallEdge(wall, edge)) continue;
                const adjacentId = segment.adjacentId;
                if (adjacentId !== null && connected.has(adjacentId)) {
                    const adjacentWall = frame.snapshot.hexes[adjacentId];
                    const adjacentEdge = geometry.edges(adjacentId).findIndex(candidate => candidate.adjacentId === id);
                    if (adjacentWall && adjacentEdge >= 0 && shouldRenderWallEdge(adjacentWall, adjacentEdge)) continue;
                }
                const { startX, startY, endX, endY } = segment;
                const direction = (Math.round(Math.atan2(endY - startY, endX - startX) / (Math.PI / 3)) + 6) % 6;
                const start = wallVertex(vertices, wall.owner, startX, startY);
                const end = wallVertex(vertices, wall.owner, endX, endY);
                const port = 1 << direction;
                // 分开的连通分组也可能提交同一条共边。
                if (start.mask & port) continue;
                start.mask |= port;
                end.mask |= 1 << ((direction + 3) % 6);
                placements.push({ owner: wall.owner, x: (startX + endX) / 2, y: segment.y, part: 'edge_' + (direction % 3) });
            }
        }
    }
    for (const { owner, x, y, mask } of vertices.values()) placements.push({ owner, x, y, part: 'join_' + mask });
    return placements.sort((a, b) => b.y - a.y || a.x - b.x || a.owner.localeCompare(b.owner));
}

/** 一局内缓存由棋盘格面派生的六条边。 */
export class ZCWallGeometry {
    private map: readonly ZCHexConfig[] = [];
    private readonly cache = new Map<number, ReadonlyArray<ZCWallSegmentGeometry>>();

    /** 换局换地图时更新底图并清空缓存（不同地图的邻居/坐标不同）。*/
    setMap(map: readonly ZCHexConfig[]): void {
        this.map = map;
        this.cache.clear();
    }

    clear(): void {
        this.cache.clear();
    }

    /**
     * 计算某格六条边的端点、排序深度及朝外的邻格 id。
     * flat-top 六边形，顶点在左右（angle 0/π）。顶点取 `ZC_OUTLINE_HEX_POINTS`（与轮廓层同一份），
     * 不另写 `R·cos/R·sin` 参数化 —— 写死那份不会跟着地块尺寸变，墙砖会画到格子外（零报错）。
     * 法线取该边中点的方向（角平分），与逐边描线同一套。
     */
    edges(hexId: number): ReadonlyArray<ZCWallSegmentGeometry> {
        const cached = this.cache.get(hexId);
        if (cached) return cached;
        const config = this.map[hexId];
        // bit 号序（右边、右上、左上、左、左下、右下）与 appendEdges 一致：
        // 每条边的两端 = 顶点[edge] → 顶点[edge+1]。
        const edges = Array.from({ length: 6 }, (_, edge) => {
            const from = ZC_OUTLINE_HEX_POINTS[edge];
            const to = ZC_OUTLINE_HEX_POINTS[(edge + 1) % ZC_OUTLINE_HEX_POINTS.length];
            // 邻居判定用的法线取该边中点的方向（角平分），与逐边描线同一套。
            const midX = (from[0] + to[0]) / 2, midY = (from[1] + to[1]) / 2;
            const normal = Math.atan2(midY, midX);
            let adjacentId: number | null = null;
            let best = -Infinity;
            for (const id of config.neighbors) {
                const neighbor = this.map[id];
                const dx = neighbor.x - config.x;
                const dy = neighbor.y - config.y;
                const alignment = (dx * Math.cos(normal) + dy * Math.sin(normal)) / Math.max(1, Math.hypot(dx, dy));
                if (alignment > best) { best = alignment; adjacentId = id; }
            }
            const x1 = from[0], y1 = from[1];
            const x2 = to[0], y2 = to[1];
            return {
                adjacentId: best > WALL_EDGE_NEIGHBOR_MIN_ALIGNMENT ? adjacentId : null,
                startX: mapToViewX(config.x) + x1,
                startY: mapToViewY(config.y) + y1,
                endX: mapToViewX(config.x) + x2,
                endY: mapToViewY(config.y) + y2,
                y: mapToViewY(config.y) + (y1 + y2) / 2,
            };
        });
        this.cache.set(hexId, edges);
        return edges;
    }
}
