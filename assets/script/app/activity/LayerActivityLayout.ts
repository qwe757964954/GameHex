export interface ILayoutPoint {
    readonly x: number;
    readonly y: number;
}

const BAR_LEFT = -304;
const BAR_WIDTH = 592;
const PREVIEW_CELL_SIZE = 90;
const PREVIEW_CELL_GAP = 10;
const PREVIEW_PADDING_X = 15;
const PREVIEW_MAX_CELLS = 5;
const PREVIEW_ANCHOR_GAP = 12;
const PREVIEW_SCREEN_MARGIN = 8;

export const ACTIVITY_BAR_LAYOUT = {
    barLeft: BAR_LEFT,
    barHeight: 24,
    barCenterY: 18,
    chestNodeWidth: 72,
    chestNodeHeight: 92,
    chestArtSize: 66,
    chestCenterY: 45,
} as const;

export const ACTIVITY_PREVIEW_LAYOUT = {
    height: 150,
    maxCells: PREVIEW_MAX_CELLS,
} as const;

export function chestOffsetX(ratio: number): number {
    return BAR_LEFT + clampRatio(ratio) * BAR_WIDTH;
}

export function barFillWidth(ratio: number): number {
    return clampRatio(ratio) * BAR_WIDTH;
}

function clampRatio(ratio: number): number {
    if (!Number.isFinite(ratio) || ratio <= 0) return 0;
    return ratio >= 1 ? 1 : ratio;
}

export function previewCellCount(cellCount: number): number {
    const n = Math.floor(cellCount);
    if (!Number.isFinite(n) || n < 1) return 1;
    return n > PREVIEW_MAX_CELLS ? PREVIEW_MAX_CELLS : n;
}

export function previewBubbleWidth(cellCount: number): number {
    const n = previewCellCount(cellCount);
    return PREVIEW_PADDING_X * 2
        + n * PREVIEW_CELL_SIZE
        + (n - 1) * PREVIEW_CELL_GAP;
}

export function previewCellX(index: number, cellCount: number): number {
    const left = -previewBubbleWidth(cellCount) / 2 + PREVIEW_PADDING_X;
    return left + index * (PREVIEW_CELL_SIZE + PREVIEW_CELL_GAP)
        + PREVIEW_CELL_SIZE / 2;
}

export interface IPreviewAnchorBox {
    readonly left: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
}

export interface IPreviewPlacement {
    readonly x: number;
    readonly y: number;
    readonly below: boolean;
}

export function previewBubblePlacement(
    anchor: IPreviewAnchorBox,
    bubbleWidth: number,
    bubbleHeight: number,
    viewWidth: number,
    viewHeight: number,
    margin: number = PREVIEW_SCREEN_MARGIN,
    gap: number = PREVIEW_ANCHOR_GAP,
): IPreviewPlacement {
    const anchorCx = anchor.left + anchor.width / 2;
    const minX = bubbleWidth / 2 + margin;
    const maxX = viewWidth - bubbleWidth / 2 - margin;
    const x = minX > maxX ? viewWidth / 2 : Math.min(Math.max(anchorCx, minX), maxX);
    const anchorTop = anchor.bottom + anchor.height;
    const aboveY = anchorTop + gap + bubbleHeight / 2;
    if (aboveY + bubbleHeight / 2 <= viewHeight - margin) {
        return { x, y: aboveY, below: false };
    }
    const belowY = anchor.bottom - gap - bubbleHeight / 2;
    if (belowY - bubbleHeight / 2 >= margin) {
        return { x, y: belowY, below: true };
    }
    return { x, y: viewHeight - margin - bubbleHeight / 2, below: false };
}
