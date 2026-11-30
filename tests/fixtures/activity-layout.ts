/**
 * Activity 静态/测试对齐用版面真源与夹具。
 * 生产侧 `LayerActivityLayout` 只保留运行时进度条、宝箱位移与预览气泡公式。
 */
import { fguiTopLeftToCocos } from '../../assets/script/core/layout/FguiLayout';
import type { ILayoutPoint } from '../../assets/script/app/activity/LayerActivityLayout';

export { fguiTopLeftToCocos };

export const ACTIVITY_CANVAS_WIDTH = 720;
export const ACTIVITY_CANVAS_HEIGHT = 1280;

export const ACTIVITY_STRIP_WIDTH = 606;
export const ACTIVITY_STRIP_HEIGHT = 92;

export const ACTIVITY_BAR_WIDTH = 592;

export function chestPitch(boxCount: number): number {
    return boxCount > 0 ? ACTIVITY_BAR_WIDTH / boxCount : ACTIVITY_BAR_WIDTH;
}

export function rewardNumLayout(cellSize: number): {
    readonly scale: number;
    readonly pos: ILayoutPoint;
    readonly fontSize: number;
} {
    const scale = cellSize / 100;
    return {
        scale,
        pos: {
            x: (86 + 13) * scale - cellSize / 2,
            y: cellSize / 2 - (66 + 34 / 2) * scale,
        },
        fontSize: Math.round(24 * scale),
    };
}

export const ACTIVITY_TITLE_SIZE = { width: 461, height: 119 } as const;
export const ACTIVITY_TITLE_LABEL_SIZE = { width: 240, height: 76 } as const;
export const ACTIVITY_LIST_SIZE = { width: 688, height: 660 } as const;

export const ACTIVITY_STRIP_POS = fguiTopLeftToCocos(93, 315, ACTIVITY_STRIP_WIDTH, ACTIVITY_STRIP_HEIGHT);

export function stripLocalOf(x: number, y: number, width: number, height: number): ILayoutPoint {
    const canvas = fguiTopLeftToCocos(x, y, width, height);
    return {
        x: canvas.x - ACTIVITY_STRIP_POS.x,
        y: canvas.y - ACTIVITY_STRIP_POS.y,
    };
}

export const ACTIVITY_MEDAL_POS = stripLocalOf(47, 301, 83, 94);
export const ACTIVITY_MEDAL_SIZE = { width: 83, height: 94 } as const;

export const ACTIVITY_PREVIEW_CELL_SIZE = 90;
export const ACTIVITY_PREVIEW_CELL_GAP = 10;
export const ACTIVITY_PREVIEW_PADDING_X = 15;
export const ACTIVITY_PREVIEW_ANCHOR_GAP = 12;

const PREVIEW_NUM_LAYOUT = rewardNumLayout(ACTIVITY_PREVIEW_CELL_SIZE);
export const ACTIVITY_PREVIEW_NUM_SCALE = PREVIEW_NUM_LAYOUT.scale;
export const ACTIVITY_PREVIEW_NUM_POS = PREVIEW_NUM_LAYOUT.pos;
export const ACTIVITY_PREVIEW_NUM_FONT_SIZE = PREVIEW_NUM_LAYOUT.fontSize;
