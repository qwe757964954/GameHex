import type { Color, Graphics } from 'cc';

/** 大地图与章节地图的建筑编号气泡共用一份样式。 */
export const MAP_MARKER_BADGE_WIDTH = 88;
export const MAP_MARKER_BADGE_HEIGHT = 30;

/**
 * 字号：在 15 的基础上调大 15%（15 × 1.15 ≈ 17）。
 * 高度是上限：行高必须 ≤ 30 且 ≥ 字号，超了文字框装不下，
 * `Overflow.SHRINK` 会把刚调大的字反缩回去（守卫 `tests/territory-level-bubble-style.test.ts`）。
 */
export const MAP_MARKER_BADGE_FONT_SIZE = 17;
export const MAP_MARKER_BUBBLE_HEIGHT = 45;

/**
 * 编号气泡底图按「通没通过」二选一：已通关蓝 `frame_03`，未通关红 `frame_02`。
 * 同目录的 `frame_01`（绿）不用；`frame_04` 是领地固定宝箱气泡（77×87 竖向水滴、两行排版），
 * 常量在 `TerritoryChestBubble`，别往这里搬。
 * 另外 `image/buildings/frame_01` 是同名的首领红色六边形格面框，尺寸和形状都不同，不能混用。
 */
export const MAP_MARKER_BUBBLE_FRAME_PASSED_PATH = 'image/spawn-region/frame_03/spriteFrame';
export const MAP_MARKER_BUBBLE_FRAME_PENDING_PATH = 'image/spawn-region/frame_02/spriteFrame';

/*
 * 文字样式按美术效果图对齐：`1-1` 在稿上是超粗、三字紧贴、白字。
 * 系统字体只能靠 isBold 逼近字重，靠 spacingX 逼近紧贴；
 * 不能往字符串里塞空格——空格宽度跟字号绑定，换字号就全乱。
 */
/** 行高与字号同比：15 → 17 时 20 → 23，且必须 ≤ 30 */
export const MAP_MARKER_BADGE_LINE_HEIGHT = 23;
/** 负字距：Arial 数字的侧边距偏大，`1-1` 会显得松，收紧一档才接近美术稿 */
export const MAP_MARKER_BADGE_SPACING_X = -1;
/** 美术稿的笔画约占字高 25%，常规体只有 14%，必须加粗 */
export const MAP_MARKER_BADGE_BOLD = true;
/*
 * 2026-12-07 用户「关卡提示文字去除黑色描边」⇒ 编号气泡**不再有描边**（原
 * `MAP_MARKER_BADGE_OUTLINE_WIDTH = 3` 已删）。`themeLevelBubbleLabel` 每次复用都写
 * `enableOutline = false` + `outlineWidth = 0`（Label 池化，开关和宽度要一起关），
 * prefab 里 `BadgeLabel` 也同步关掉。要再调字重只能 `isBold`，或换 TTF 字重——
 * 靠加厚黑描边补笔画这条路已按需求关闭。
 */
/** 文字相对气泡中心的抬升，给底部小尾巴让位 */
export const MAP_MARKER_BADGE_TEXT_Y = 5;

/**
 * 气泡底边与「可见顶端」之间的空隙（像素）。
 *
 * 缺省 3 是三处编号气泡的既有口径；BOSS 承载格按需求改传
 * `TERRITORY_BOSS_BUBBLE_GAP_PX`（2），所以这里开一个可选参数而不是写死。
 */
export const MAP_MARKER_BADGE_GAP_PX = 3;

export function mapMarkerBadgeY(
    visibleTop: number,
    height = MAP_MARKER_BADGE_HEIGHT,
    gap = MAP_MARKER_BADGE_GAP_PX,
): number {
    return visibleTop + height / 2 + gap;
}

export function paintMapMarkerBadge(
    graphics: Graphics,
    tint: Color,
    outline: Color,
    width = MAP_MARKER_BADGE_WIDTH,
    height = MAP_MARKER_BADGE_HEIGHT,
): void {
    graphics.clear();
    graphics.fillColor = tint;
    graphics.strokeColor = outline;
    graphics.lineWidth = 2;
    graphics.roundRect(-width / 2, -height / 2, width, height, 8);
    graphics.fill();
    graphics.stroke();
}
