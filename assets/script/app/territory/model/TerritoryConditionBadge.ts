/**
 * 固定资源格条件标注的竖直排版（纯常量 + 纯函数，零 cc）。
 *
 * 可激活状态下，宝箱图标在上、银币图标与数字在下，两行合成一块整体停在
 * 「格心 + 上抬量」；没有宝箱图标时退回单行，价格行必须保持零偏移，避免池化节点串版。
 */

/** 宝箱图标与价格行之间的间距（像素）。 */
export const TERRITORY_CONDITION_CHEST_GAP = 1;

/**
 * 宝箱图标的显示缩放。
 *
 * 2026-12-11 用户：「米白色宝箱图标 缩小成现在大小的 70%」⇒ 0.95 × 0.7 = **0.665**。
 * 🔴 只缩宝箱：银币 icon（`CONDITION_ICON_SCALE` 0.85）与数字（`CONDITION_VALUE_SCALE` 1.2）
 * 的大小一律不动 —— 改这一个数不能让价格行跟着变。
 */
export const TERRITORY_CONDITION_CHEST_SCALE = 0.665;

/**
 * 「宝箱 + 价格行」整块相对格心的上抬量（像素，正 = 上）。
 *
 * 宝箱缩到 70% 后块高只剩 64.925，块底离格面下沿多出一截，实机看整块偏下 ⇒
 * 整体再上移 3px 才和地块视觉居中（用户：「三个物件作为一个整体相对地块居中」）。
 * 🔴 只作用于**有宝箱**的那一支：单行价格格的 `rowY` 必须保持 0（旧版口径，见下）。
 */
export const TERRITORY_CONDITION_BLOCK_LIFT = 3;

/**
 * 条件标注与格面边缘的最小留白（像素）。
 *
 * 整块按格面 123×90 排（块心 = 格心 + `TERRITORY_CONDITION_BLOCK_LIFT`），
 * 实际留白由块高反推；1px 是验收下限。
 */
export const TERRITORY_CONDITION_FACE_MIN_MARGIN = 1;

/** 一块条件标注的纵向布局（全部相对格心，正 = 上）。 */
export interface ITerritoryConditionBlock {
    /** 价格行（银币 icon + 数字）中心相对格心的偏移；没有宝箱时恒为 0。 */
    readonly rowY: number;
    /** 宝箱 icon 中心相对格心的偏移；没有宝箱时恒为 0（调用方据此跳过落位）。 */
    readonly chestY: number;
    /** 两行合起来的高度（没有宝箱时 = 价格行高度）。 */
    readonly height: number;
}

/**
 * 算条件标注的纵向布局。
 *
 * 有宝箱时整块以「格心 + `TERRITORY_CONDITION_BLOCK_LIFT`」为中心上下对称：
 * 块内两行紧挨着排（间距 `TERRITORY_CONDITION_CHEST_GAP`），再整体上抬，
 * 免得缩小的宝箱把整块视觉重心留在偏下那半边。
 *
 * @param rowHeight 价格行高度（取展开后的值）
 * @param chestHeight 宝箱图标高度；`<= 0` 表示没有宝箱图标
 */
export function territoryConditionBlockLayout(
    rowHeight: number,
    chestHeight: number,
): ITerritoryConditionBlock {
    const row = Number.isFinite(rowHeight) && rowHeight > 0 ? rowHeight : 0;
    const chest = Number.isFinite(chestHeight) && chestHeight > 0 ? chestHeight : 0;
    if (chest === 0) return { rowY: 0, chestY: 0, height: row };
    const height = chest + TERRITORY_CONDITION_CHEST_GAP + row;
    return {
        rowY: -height / 2 + row / 2 + TERRITORY_CONDITION_BLOCK_LIFT,
        chestY: height / 2 - chest / 2 + TERRITORY_CONDITION_BLOCK_LIFT,
        height,
    };
}
