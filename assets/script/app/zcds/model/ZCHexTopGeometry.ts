import {
    HEX_GRID_CONTENT_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_FACE_WIDTH,
} from '../../../core/hex/HexGridLayout';

const HEX_TOP_HALF_WIDTH = HEX_GRID_FACE_WIDTH / 2;
const HEX_TOP_HALF_HEIGHT = HEX_GRID_FACE_HEIGHT / 2;

export const ZC_HEX_TOP_VERTICES: ReadonlyArray<readonly [number, number]> = Object.freeze([
    [HEX_TOP_HALF_WIDTH, HEX_GRID_CONTENT_LIFT],
    [HEX_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT + HEX_TOP_HALF_HEIGHT],
    [-HEX_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT + HEX_TOP_HALF_HEIGHT],
    [-HEX_TOP_HALF_WIDTH, HEX_GRID_CONTENT_LIFT],
    [-HEX_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT - HEX_TOP_HALF_HEIGHT],
    [HEX_TOP_HALF_WIDTH / 2, HEX_GRID_CONTENT_LIFT - HEX_TOP_HALF_HEIGHT],
] as const);

export const ZC_HEX_TOP_EDGE_NORMALS: ReadonlyArray<number> = ZC_HEX_TOP_VERTICES.map((point, edge) => {
    const next = ZC_HEX_TOP_VERTICES[(edge + 1) % ZC_HEX_TOP_VERTICES.length];
    return Math.atan2((point[1] + next[1]) / 2, (point[0] + next[0]) / 2);
});

export function zcHexTopEdgeToward(x: number, y: number, centerX: number, centerY: number): number {
    const dx = x - centerX;
    const dy = y - centerY;
    let bestEdge = 0;
    let bestAlignment = -Infinity;
    for (let edge = 0; edge < ZC_HEX_TOP_EDGE_NORMALS.length; edge += 1) {
        const normalAngle = ZC_HEX_TOP_EDGE_NORMALS[edge];
        const alignment = dx * Math.cos(normalAngle) + dy * Math.sin(normalAngle);
        if (alignment > bestAlignment) {
            bestAlignment = alignment;
            bestEdge = edge;
        }
    }
    return bestEdge;
}
