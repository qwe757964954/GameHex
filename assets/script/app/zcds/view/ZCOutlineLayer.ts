import { Color, Graphics } from 'cc';
import type { ZCFaction } from '../model/ZCGameModel';
import { ZC_HEX_TOP_VERTICES } from '../model/ZCHexTopGeometry';
import { ZC_OUTLINE_COLORS, zcFactionColor, zcOutlineInnerColor } from './ZCTheme';

export const ZC_OUTLINE_HEX_POINTS: ReadonlyArray<readonly [number, number]> = ZC_HEX_TOP_VERTICES;

const INNER_LINE_WIDTH = 2;
const OWNED_OUTLINE_LINE_WIDTH = 6;

export const OWNED_OUTLINE_INSET_SCALE = 0.98;
const SELECTED_HEX_COLOR = ZC_OUTLINE_COLORS.selectedHex;
const SELECTED_HEX_LINE_WIDTH = 4;
const SELECTED_HEX_INSET_SCALE = 0.82;

export const NEUTRAL_GRID_LINE_WIDTH = 4;
export const NEUTRAL_GRID_LINE_COLOR = ZC_OUTLINE_COLORS.neutralGrid;

const NEUTRAL_GRID_INSET_SCALE = 1;

export interface IZCOutlinePoint {
    readonly x: number;
    readonly y: number;
}

export interface IZCOutlineStyle {
    readonly lineWidth: number;
    readonly color: Color;
}

export interface ZCOutlineSegment {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    lineWidth: number;
    color: Color;
}

const segmentPool: ZCOutlineSegment[] = [];
let segmentCount = 0;

const scratchFrom = { x: 0, y: 0 };
const scratchTo = { x: 0, y: 0 };
const scratchCenter = { x: 0, y: 0 };

const scratchStyle: { lineWidth: number; color: Color } = { lineWidth: 0, color: ZC_OUTLINE_COLORS.neutralGrid };

function pushSegment(
    from: Readonly<IZCOutlinePoint>,
    to: Readonly<IZCOutlinePoint>,
    style: Readonly<IZCOutlineStyle>,
): void {
    let segment = segmentPool[segmentCount];
    if (!segment) {
        segment = {
            x1: from.x, y1: from.y, x2: to.x, y2: to.y,
            lineWidth: style.lineWidth, color: style.color,
        };
        segmentPool[segmentCount] = segment;
    } else {
        segment.x1 = from.x; segment.y1 = from.y; segment.x2 = to.x; segment.y2 = to.y;
        segment.lineWidth = style.lineWidth; segment.color = style.color;
    }
    segmentCount += 1;
}

function appendEdges(
    mask: number,
    style: Readonly<IZCOutlineStyle>,
    scale: number,
    center: Readonly<IZCOutlinePoint>,
): void {
    for (let edge = 0; edge < ZC_OUTLINE_HEX_POINTS.length; edge += 1) {
        if ((mask & (1 << edge)) === 0) continue;
        const from = ZC_OUTLINE_HEX_POINTS[edge];
        const to = ZC_OUTLINE_HEX_POINTS[(edge + 1) % ZC_OUTLINE_HEX_POINTS.length];
        scratchFrom.x = center.x + from[0] * scale;
        scratchFrom.y = center.y + from[1] * scale;
        scratchTo.x = center.x + to[0] * scale;
        scratchTo.y = center.y + to[1] * scale;
        pushSegment(scratchFrom, scratchTo, style);
    }
}

export interface IZCHexOutlineInput {
    readonly centerX: number;
    readonly centerY: number;
    readonly owner: ZCFaction;
    readonly boundaryMask: number;
}

export function appendHexOutlineSegments(input: Readonly<IZCHexOutlineInput>): void {
    const { centerX, centerY, owner, boundaryMask } = input;
    const boundary = boundaryMask & 0x3f;

    scratchCenter.x = centerX;
    scratchCenter.y = centerY;
    if (owner === 'neutral') {

        scratchStyle.lineWidth = NEUTRAL_GRID_LINE_WIDTH;
        scratchStyle.color = NEUTRAL_GRID_LINE_COLOR;
        appendEdges(boundary, scratchStyle, NEUTRAL_GRID_INSET_SCALE, scratchCenter);
        return;
    }
    const color = zcFactionColor(owner);
    scratchStyle.lineWidth = OWNED_OUTLINE_LINE_WIDTH;
    scratchStyle.color = color;
    appendEdges(boundary, scratchStyle, OWNED_OUTLINE_INSET_SCALE, scratchCenter);
    scratchStyle.lineWidth = INNER_LINE_WIDTH;
    scratchStyle.color = zcOutlineInnerColor(owner);
    appendEdges((boundaryMask >> 8) & 0x3f, scratchStyle,
        OWNED_OUTLINE_INSET_SCALE, scratchCenter);
}

export function appendSelectedHexOutlineSegments(centerX: number, centerY: number): void {
    scratchCenter.x = centerX;
    scratchCenter.y = centerY;
    scratchStyle.lineWidth = SELECTED_HEX_LINE_WIDTH;
    scratchStyle.color = SELECTED_HEX_COLOR;
    appendEdges(0x3f, scratchStyle, SELECTED_HEX_INSET_SCALE, scratchCenter);
}

export function appendHexPulseOutlineSegments(
    centerX: number,
    centerY: number,
    style: Readonly<IZCOutlineStyle>,
): void {
    scratchCenter.x = centerX;
    scratchCenter.y = centerY;
    scratchStyle.lineWidth = style.lineWidth;
    scratchStyle.color = style.color;
    appendEdges(0x3f, scratchStyle, OWNED_OUTLINE_INSET_SCALE, scratchCenter);
}

const MAX_BUCKETS = 16;
const bucketOf: number[] = [];
const bucketSegments: number[][] = [[], [], [], [], [], [], [], [], [], [], [], []];

export function resetOutlineSegments(): void {
    segmentCount = 0;
    for (const bucket of bucketSegments) bucket.length = 0;
}

export function outlineSegmentCount(): number {
    return segmentCount;
}

export function flushOutlineSegments(graphics: Graphics): void {
    graphics.clear();
    if (segmentCount === 0) return;
    graphics.lineCap = Graphics.LineCap.ROUND;
    let bucketTotal = 0;
    for (let i = 0; i < segmentCount; i += 1) {
        const segment = segmentPool[i];
        let index = -1;
        for (let b = 0; b < bucketTotal; b++) {
            const head = bucketSegments[b][0];
            const other = segmentPool[head];
            if (other.lineWidth === segment.lineWidth && sameColor(other.color, segment.color)) {
                index = b;
                break;
            }
        }
        if (index < 0) {

            index = bucketTotal < MAX_BUCKETS ? bucketTotal++ : MAX_BUCKETS - 1;
        }
        bucketOf[i] = index;
        bucketSegments[index].push(i);
    }
    for (let b = 0; b < bucketTotal; b += 1) {
        const indices = bucketSegments[b];
        const head = segmentPool[indices[0]];
        graphics.lineWidth = head.lineWidth;
        graphics.strokeColor = head.color;
        for (let k = 0; k < indices.length; k += 1) {
            const segment = segmentPool[indices[k]];
            graphics.moveTo(segment.x1, segment.y1);
            graphics.lineTo(segment.x2, segment.y2);
        }
        graphics.stroke();
    }
}

function sameColor(a: Color, b: Color): boolean {
    return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
}
