/**
 * 平顶蜂窝尺寸口径（对局与领地共用）。
 *
 * 底图是非正方形画布（130×119），间距按「中心 → 边中点」×2 解，不能套正六边形的 1.5·hw。
 * 行距 = 格面高 90，列距 92.25，相邻列垂直差 45 ⇒ 列相位 = 行距/4 = 22.5。
 * ⚠️ 这个相位依赖「行距 == 格面高」，行距改了必须连同相位重推。
 * 两侧底图不同（对局 hex_flat / 领地 img_land_01_gray），但画布、格面与台面位置逐像素一致，故共用。
 */
export const HEX_GRID_IMAGE_WIDTH = 130;
export const HEX_GRID_IMAGE_HEIGHT = 119;
/** 格面（可见六边形台面）尺寸；轮廓线、墙砖、装饰缩放用它，不是整图。 */
export const HEX_GRID_FACE_WIDTH = 123;
export const HEX_GRID_FACE_HEIGHT = 90;
/**
 * 格内内容（建筑 / 站点 / 图标）相对格心的上移量：格面中心比整图中心高 12.5px
 * （格面下方留给透明边 / 侧壁），Sprite 锚点在整图中心，直接放格心会低 12.5px。
 * 对局与领地同值：扁平图按同一组锚点生成，不是巧合。
 */
export const HEX_GRID_CONTENT_LIFT = 12.5;

/**
 * 领地新地皮（128×126，台面 y = 0…95）的**台面中心**相对画布中心的偏移：63 − 47.5 = 15.5。
 *
 * 2026-12-02 换图后台面从 90 高变成 95 高，中心整体上移 3px；`HEX_GRID_CONTENT_LIFT`(12.5)
 * 是旧图（130×119 / 台面 90）量出来的，对局与建筑/气泡仍在用它，**格面框不能沿用**：
 * 沿用就差 3px，表现为「框比台面低 3px」—— 上沿露出一条台面、下沿压到侧壁上，
 * 相邻两格状态不同时读成「边缘对不齐」（2026-12-07 现场：未解锁的灰面 / 宝箱蓝面）。
 *
 * 领地专属：对局用扁平 `hex_flat`（无 31px 侧壁、台面 90 高），那边继续用 12.5。
 */
export const HEX_GRID_FACE_CENTER_LIFT = 15.5;

/**
 * 地皮格面以下那截 2.5D 侧壁的高度（美术事实，不参与蜂窝几何）。
 *
 * 领地地皮 128×126（2026-12-02 换图，原 126×117）：台面 + 描边占 y = 0…95，下面 **31px**
 * 是侧壁。按地块可见轮廓摆 / 擦东西时必须算上它（例：未解锁云的挡云遮罩只按格面外扩，
 * 云会压在侧壁上）。
 * ⚠️ 对局用扁平 hex_flat，没有侧壁，别在对局加这一段；领地旧图 130×119 / 侧壁 28px。
 * ⚠️ 格面仍是 `HEX_GRID_FACE_HEIGHT`(90) 而新台面是 95：那两个常量与对局共用，换图没跟着动，
 * 所以这块遮罩比真实轮廓矮 ~2.5px（宁少遮一点，也不能把对局的格面一起撑大）。
 */
export const HEX_GRID_TILE_SIDE_HEIGHT = 31;

/** 逻辑坐标口径（对局持久化沿用）：列 36 / 行 42，列相位 = 行距/4。 */
export const HEX_GRID_LOGICAL_COLUMN_STEP = 36;
export const HEX_GRID_LOGICAL_ROW_STEP = 42;
export const HEX_GRID_LOGICAL_COLUMN_PHASE = HEX_GRID_LOGICAL_ROW_STEP / 4;

/** 视图像素口径：列 92.25 / 行 90。 */
export const HEX_GRID_VIEW_COLUMN_SPACING = 92.25;
export const HEX_GRID_VIEW_ROW_SPACING = 90;
export const HEX_GRID_VIEW_COLUMN_PHASE = HEX_GRID_VIEW_ROW_SPACING / 4;

/** 蜂窝格距（步数）：按奇偶列相位换算成轴向坐标后取六边形距离。 */
export function hexGridDistance(from: { row: number; column: number }, to: { row: number; column: number }): number {
    const dq = to.column - from.column;
    const dr = to.row - (to.column + (to.column & 1)) / 2
        - from.row + (from.column + (from.column & 1)) / 2;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

export interface HexGridPoint {
    readonly x: number;
    readonly y: number;
}

export interface IHexGridLayout {
    readonly points: ReadonlyMap<number, HexGridPoint>;
    readonly width: number;
    readonly height: number;
    /** 按 y 降序、x 升序；后绘制的下方地块盖住上方地块的侧壁。 */
    readonly paintOrder: readonly number[];
}

/** 逻辑格心 → 视图像素坐标（36/42 → 92.25/90 等比换算）。 */
export function hexGridViewPoint(row: number, column: number, rows: number, columns: number): HexGridPoint {
    const logical = hexGridLogicalPoint(row, column, rows, columns);
    return {
        x: logical.x * HEX_GRID_VIEW_COLUMN_SPACING / HEX_GRID_LOGICAL_COLUMN_STEP,
        y: logical.y * HEX_GRID_VIEW_ROW_SPACING / HEX_GRID_LOGICAL_ROW_STEP,
    };
}

/** 未取整的逻辑格心；对局持久化坐标由调用方沿用旧版取整口径。 */
export function hexGridLogicalPoint(row: number, column: number, rows: number, columns: number): HexGridPoint {
    return {
        x: (column - (columns - 1) / 2) * HEX_GRID_LOGICAL_COLUMN_STEP,
        y: ((rows - 1) / 2 - row) * HEX_GRID_LOGICAL_ROW_STEP
            + (column % 2 === 0 ? -HEX_GRID_LOGICAL_COLUMN_PHASE : HEX_GRID_LOGICAL_COLUMN_PHASE),
    };
}

/** 地图格心相对包围盒中心的坐标、完整底图尺寸与地块绘制顺序；非法行列返回空布局。 */
export function buildHexGridLayout(rows: number, columns: number): IHexGridLayout {
    if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows <= 0 || columns <= 0) {
        return { points: new Map(), width: 0, height: 0, paintOrder: [] };
    }
    const raw: { id: number; x: number; y: number }[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const point = hexGridViewPoint(row, column, rows, columns);
            raw.push({ id: row * columns + column, ...point });
            minX = Math.min(minX, point.x);
            maxX = Math.max(maxX, point.x);
            minY = Math.min(minY, point.y);
            maxY = Math.max(maxY, point.y);
        }
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const points = new Map<number, HexGridPoint>();
    for (const point of raw) points.set(point.id, { x: point.x - centerX, y: point.y - centerY });
    raw.sort((a, b) => b.y - a.y || a.x - b.x);
    return {
        points,
        width: maxX - minX + HEX_GRID_IMAGE_WIDTH,
        height: maxY - minY + HEX_GRID_IMAGE_HEIGHT,
        paintOrder: raw.map((point) => point.id),
    };
}

/** 同一奇偶列偏移网格的 6 个邻居；非法 id / 越界返回空数组。 */
export function hexGridNeighborIds(cellId: number, rows: number, columns: number): number[] {
    if (!Number.isInteger(cellId) || !Number.isInteger(rows) || !Number.isInteger(columns)
        || rows <= 0 || columns <= 0 || cellId < 0 || cellId >= rows * columns) return [];
    const row = Math.floor(cellId / columns);
    const column = cellId % columns;
    // 与 hexGridViewPoint 的相位一致：偶数列下移半行，斜邻居在下一行；奇数列相反。
    const offsets = column % 2 === 0
        ? [[-1, 0], [1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
        : [[-1, 0], [1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1]];
    return offsets.flatMap(([dr, dc]) => {
        const neighborRow = row + dr;
        const neighborColumn = column + dc;
        return neighborRow >= 0 && neighborRow < rows && neighborColumn >= 0 && neighborColumn < columns
            ? [neighborRow * columns + neighborColumn] : [];
    });
}
