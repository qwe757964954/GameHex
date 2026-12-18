export const MAP_MARKER_BADGE_WIDTH = 88;
export const MAP_MARKER_BADGE_HEIGHT = 30;

export const MAP_MARKER_BADGE_FONT_SIZE = 19;
export const MAP_MARKER_BUBBLE_HEIGHT = 45;

export const MAP_MARKER_BUBBLE_FRAME_PASSED_PATH = 'image/spawn-region/frame_03/spriteFrame';
export const MAP_MARKER_BUBBLE_FRAME_PENDING_PATH = 'image/spawn-region/frame_02/spriteFrame';

export const MAP_MARKER_BADGE_LINE_HEIGHT = 26;
export const MAP_MARKER_BADGE_SPACING_X = -1;
export const MAP_MARKER_BADGE_BOLD = true;
export const MAP_MARKER_BADGE_TEXT_Y = 5;

export const MAP_MARKER_BADGE_GAP_PX = 3;

export function mapMarkerBadgeY(
    visibleTop: number,
    height = MAP_MARKER_BADGE_HEIGHT,
    gap = MAP_MARKER_BADGE_GAP_PX,
): number {
    return visibleTop + height / 2 + gap;
}
