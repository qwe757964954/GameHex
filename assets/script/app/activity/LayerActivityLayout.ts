/**
 * 活动（每日任务）的版面公式 —— 纯逻辑，不 import `cc`，可单测。
 * 把 FairyGUI「左上角原点、y 向下」坐标换算成 Cocos「中心原点、y 向上」。
 * 全量与 prefab 对拍的几何夹具已归档至 `tests/fixtures/activity-layout.ts`，
 * 本文件只保留生产运行时真正消费的排版参数与纯计算函数。
 */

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

/** 周活跃进度条与宝箱的运行时排版常量（ProgressStrip 局部坐标）。 */
export const ACTIVITY_BAR_LAYOUT = {
    barLeft: BAR_LEFT,
    barHeight: 24,
    barCenterY: 18,
    chestNodeWidth: 72,
    chestNodeHeight: 92,
    chestArtSize: 66,
    chestCenterY: 45,
} as const;

/** 「奖励预览」气泡的运行时排版常量。 */
export const ACTIVITY_PREVIEW_LAYOUT = {
    height: 150,
    maxCells: PREVIEW_MAX_CELLS,
} as const;

/** 某个 `cost/costMax` 比例的宝箱在 `ProgressStrip` 局部坐标里的 x。 */
export function chestOffsetX(ratio: number): number {
    return BAR_LEFT + clampRatio(ratio) * BAR_WIDTH;
}

/** 进度条填充宽度（`0..BAR_WIDTH`）。 */
export function barFillWidth(ratio: number): number {
    return clampRatio(ratio) * BAR_WIDTH;
}

function clampRatio(ratio: number): number {
    if (!Number.isFinite(ratio) || ratio <= 0) return 0;
    return ratio >= 1 ? 1 : ratio;
}

/** 把「要显示的格数」夹到 `1..ACTIVITY_PREVIEW_LAYOUT.maxCells`。 */
export function previewCellCount(cellCount: number): number {
    const n = Math.floor(cellCount);
    if (!Number.isFinite(n) || n < 1) return 1;
    return n > PREVIEW_MAX_CELLS ? PREVIEW_MAX_CELLS : n;
}

/** 气泡宽度（按可见格数）。 */
export function previewBubbleWidth(cellCount: number): number {
    const n = previewCellCount(cellCount);
    return PREVIEW_PADDING_X * 2
        + n * PREVIEW_CELL_SIZE
        + (n - 1) * PREVIEW_CELL_GAP;
}

/** 第 `index` 格在气泡**局部**坐标里的 x（相对气泡中心，整排居中）。 */
export function previewCellX(index: number, cellCount: number): number {
    const left = -previewBubbleWidth(cellCount) / 2 + PREVIEW_PADDING_X;
    return left + index * (PREVIEW_CELL_SIZE + PREVIEW_CELL_GAP)
        + PREVIEW_CELL_SIZE / 2;
}

/** 锚点（宝箱）在 **UI 世界坐标**里的盒 —— `left/bottom/width/height` 口径同 `getBoundingBoxToWorld`。 */
export interface IPreviewAnchorBox {
    readonly left: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
}

/** 气泡摆放结果（**UI 世界坐标**）。 */
export interface IPreviewPlacement {
    /** 气泡**中心**的 x。 */
    readonly x: number;
    /** 气泡**中心**的 y。 */
    readonly y: number;
    /** 是否翻到了锚点**下方**（上方顶出屏幕上沿时）。 */
    readonly below: boolean;
}

/**
 * 气泡摆放 —— **UI 世界坐标**（原点在屏幕左下角，与 `event.getUILocation()` /
 * `getBoundingBoxToWorld()` 同一套，见 `PopupBase.isPointOnNode` 的长注释）。
 */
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
