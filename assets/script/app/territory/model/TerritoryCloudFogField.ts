/**
 * 章节地图「云海」的迷雾场（纯逻辑真源，零 `cc` 依赖）。
 *
 * ## 它替代了什么
 *
 * 旧实现把雾当成**几何**：按云块网格平铺几百朵云、沿岛轮廓补贴边云、按重叠面积换缺瓣图、
 * 逐格算「挡云多边形」再用 stencil 反向擦。每一格解锁都要整片重铺（实测 21~45ms）。
 *
 * 现在雾是**一张场**：128/256 见方的密度图，按「未解锁格沉积、已解锁格与预告格挖空」烘出来，
 * 交给 `shaders/territory-cloud-sea` 用双层噪点雕刻成云岸。解锁只是把某一格的 density 从 1 降到 0，
 * 场自己平滑退开 —— 没有重铺、没有几百个节点、也没有鱼鳞缝和雾洞。
 *
 * ## 输出（RGBA8888，喂给云体与投影两张 Sprite）
 *
 * · **R**：平滑后的迷雾密度 `0~255`（1 = 深雾，0 = 已解锁 / 纯海面）；
 * · **G**：到包围盒中心的归一化距离 `0~255`，驱动全图通关时「由内向外」的波浪退散；
 * · **A**：建筑避让遮罩。投影按原位读取，不能跟着云的投影偏移。
 *
 * ## 坐标与朝向
 *
 * 场坐标 = **地图层局部坐标**（与 `layout.points` 同口径、y 向上），包围盒再外扩
 * {@link FIELD_PADDING_PX} 给边缘扰动与投影留空间。
 *
 * 缓冲行号与 y 的关系由 {@link TERRITORY_CLOUD_FOG_FLIP_Y} 决定，实机校准结果是
 * **第 0 行 = `bounds.maxY`（地图北侧）**，即行号随 y 递减 —— 理由与证据见该常量。
 * 这个方向必须和 effect 里的 `CLOUD_V_DOWN` 成对改，否则「场对、光影错」或反之。
 */

import {
    HEX_GRID_CONTENT_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_FACE_WIDTH,
} from '../../../core/hex/HexGridLayout';

/**
 * 迷雾场分辨率。
 *
 * 取 256 而不是 128：`chapter_01` 的地块包围盒约 1750×1710（外扩后 ~2070×2050），
 * 128 时一格六边形只占 ≈6px、挖空半径 ≈4px —— 双线性也盖不住，解锁边缘会读成方块；
 * 256 时一格 ≈12px、挖空半径 ≈8px，配双层噪点扰动才是「云岸」。
 * 代价只有 256KB 显存与每次烘 0.5ms 左右（只在解锁过渡的 0.42s 内每帧烘一次）。
 */
export const TERRITORY_CLOUD_MASK_SIZE = 256;

/**
 * 单格解锁时云海退散的过渡时长（秒）。
 *
 * 比炸开环总时长（0.75s）短一截，再配 quartOut ⇒「云先裂开、环再散尽」，
 * 两者节奏咬得上，不会出现云还在慢慢缩、环已经飞出去了。
 */
const TERRITORY_CLOUD_CELL_FADE_SECONDS = 0.36;

/**
 * 缓冲行号是否随 y **递减**（`true` = 第 0 行是 `maxY` / 地图北侧）。
 *
 * 🔴 2026-12-16 实机录屏校准：`true`。
 *
 * 引擎源码里 `updateQuad` 把 vertex0 标成 "left bottom"、`SpriteFrame.uv` 又是 `(l,t)` 打头，
 * 静态推断是「v=0 在底」。但录屏一次暴露两个同向证据：
 *   ① 该盖在北侧（上方未解锁区）的云海整片倒扣到南侧，已解锁领地反被埋住；
 *   ② 云底那道冷灰厚度带 + 海面投影长在云的**北沿**（=`-v` 那一侧）。
 * 两条都只能由「v=0 在顶」解释 ⇒ 缓冲第 0 行就是 `maxY`，密度必须从 `maxY` 往下写。
 *
 * ⚠️ 这个方向必须与 `resources/shaders/territory-cloud-sea.effect` 里的 `CLOUD_V_DOWN`
 * **同时**改（`1` = v 向下增大）。两处不一致时：场对、光影错（厚度带/投影翻到北沿）；
 * 场错、光影对（整片云海南北倒扣）。`tests/territory-cloud.test.ts` 有一条用例钉着这一对。
 */
const TERRITORY_CLOUD_FOG_FLIP_Y = true;

/** 包围盒外扩留白（px）：给双层云座、花瓣边缘扰动与右下投影留足安全区，避免贴边被裁切。 */
const FIELD_PADDING_PX = 180;

/** 锁定格沉积半径（略宽于六边形，确保相邻未解锁格内部完全融合成整片）。 */
const LOCK_RADIUS_X = HEX_GRID_FACE_WIDTH * 0.72;
const LOCK_RADIUS_Y = HEX_GRID_FACE_HEIGHT * 0.76;

/**
 * 已解锁 / 预告格挖空半径（精确贴合六边形的六个角）。
 *
 * 取 0.56/0.58 而不是 0.50/0.52：挖空核现在是**圆角六边形**（见 {@link roundedHexDist}），
 * 外接半径要略大于六边形半宽才能把尖角顶到格边；以前用椭圆核时一放大就会压到相邻格，
 * 单格孤立解锁才会被挤成"面糊里戳了个小圆洞"。
 */
const CLEAR_RADIUS_X = HEX_GRID_FACE_WIDTH * 0.59;
const CLEAR_RADIUS_Y = HEX_GRID_FACE_HEIGHT * 0.61;

/**
 * 可分离模糊半径（格）。
 *
 * 取 2：与双层 2.5D 云海的平滑过渡带匹配 —— 半径 1 时密度梯度偏陡，云岸的花瓣起伏
 * 会被切得太碎；2 格（≈20px）刚好把六边形折角揉圆，又给着色器的羽化留出余量。
 */
const BLUR_RADIUS = 2;

/** 密度低于它的格视为「已经散完」，跳过沉积 / 挖空。 */
const EPSILON = 0.001;

/** 场里的一格（结构型：与视图的 `ITerritoryCloudCell` 兼容，不反向依赖 view）。 */
export interface ITerritoryCloudFogCell {
    readonly cellId: number;
    readonly x: number;
    readonly y: number;
}

/** 场包围盒（地图层局部坐标，y 向上）。 */
export interface ITerritoryCloudFieldBounds {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
    readonly width: number;
    readonly height: number;
    readonly centerX: number;
    readonly centerY: number;
}

/** 相对已抬升格心的建筑可见框，单位为地图像素。 */
export interface ITerritoryCloudIcon {
    readonly x: number;
    readonly y: number;
    readonly halfWidth: number;
    readonly halfHeight: number;
}

const ICON_GAP = 6;
const ICON_FEATHER = 12;

interface IFogCellState {
    icon: ITerritoryCloudIcon | null;
    readonly cellId: number;
    readonly x: number;
    /** 已加 `HEX_GRID_CONTENT_LIFT`（与云的视觉重心同口径）。 */
    readonly y: number;
    /** 当前实际写入纹理的雾密度：1 = 完全覆盖，0 = 完全解锁。 */
    current: number;
    /** 本次过渡的起点密度（`target` 中途翻转时从这里重新插值，不会跳变）。 */
    from: number;
    /** 目标雾密度：0 或 1。 */
    target: number;
    /** 过渡进度 `0~1`（1 = 已完成）。 */
    progress: number;
    /** 是否属于预告格（整格挖空）。 */
    preview: boolean;
}

const EMPTY_BOUNDS: ITerritoryCloudFieldBounds = Object.freeze({
    minX: -512,
    maxX: 512,
    minY: -512,
    maxY: 512,
    width: 1024,
    height: 1024,
    centerX: 0,
    centerY: 0,
});

/** 章节云海迷雾场：把「哪些格还盖着」烘成一张密度图。 */
export class TerritoryCloudFogField {
    readonly size: number;
    /** 直接喂给 `Texture2D.uploadData` 的缓冲（RGBA8888）。 */
    readonly rgba: Uint8Array;

    private readonly deposit: Float32Array;
    /** 水平模糊的中间结果（与 {@link deposit} 同尺寸）。 */
    private readonly spread: Float32Array;
    /** 单格解锁热度（钟形曲线，只写 B 通道，驱动裂口暖白柔光）。 */
    private readonly dissolveHeat: Float32Array;
    /** 垂直模糊的列缓存（每列一段，避免每列 `new Float32Array`）。 */
    private readonly columnScratch: Float32Array;
    private readonly waveG: Uint8Array;
    private readonly cellMap = new Map<number, IFogCellState>();

    private boundsValue: ITerritoryCloudFieldBounds = EMPTY_BOUNDS;
    private geometryDirty = true;
    private pixelsDirty = true;
    private boundsDirty = true;
    /** 整张重烘（换章 / 换图）；否则只重算脏矩形。 */
    private fullBake = true;
    /** 待重烘的像素矩形（闭区间；只在 `fullBake === false` 时有意义）。 */
    private dirtyX0 = 0;
    private dirtyY0 = 0;
    private dirtyX1 = -1;
    private dirtyY1 = -1;

    constructor(size: number = TERRITORY_CLOUD_MASK_SIZE) {
        this.size = Number.isInteger(size) && size > 0 ? size : TERRITORY_CLOUD_MASK_SIZE;
        const count = this.size * this.size;
        this.rgba = new Uint8Array(count * 4);
        this.deposit = new Float32Array(count);
        this.spread = new Float32Array(count);
        this.dissolveHeat = new Float32Array(count);
        this.columnScratch = new Float32Array(this.size);
        this.waveG = new Uint8Array(count);
    }

    /** 当前包围盒（地图层局部坐标）。 */
    get bounds(): ITerritoryCloudFieldBounds {
        return this.boundsValue;
    }

    /** 包围盒变过没有（视图据此重排云体 / 投影两张 Sprite 的尺寸与位置）。 */
    consumeBoundsDirty(): boolean {
        const changed = this.boundsDirty;
        this.boundsDirty = false;
        return changed;
    }

    /** 换章 / 收起：清空所有格与像素，包围盒留到下一次 `sync` 重算。 */
    reset(): void {
        this.cellMap.clear();
        this.rgba.fill(0);
        this.deposit.fill(0);
        this.spread.fill(0);
        this.dissolveHeat.fill(0);
        this.waveG.fill(0);
        this.geometryDirty = true;
        this.pixelsDirty = true;
        this.boundsDirty = true;
        this.markFullBake();
    }

    /**
     * 同步当前章节的地块、已解锁集合与预告集合。
     *
     * @returns 本帧**新触发**解锁过渡的格（视图据此在原地补一朵炸开环）。
     */
    sync(
        cells: readonly ITerritoryCloudFogCell[],
        revealed: ReadonlySet<number>,
        previewCells: ReadonlySet<number> | null | undefined,
        allGridPoints: ReadonlyMap<number, { readonly x: number; readonly y: number }> | null | undefined,
        instant: boolean,
        icons?: ReadonlyMap<number, ITerritoryCloudIcon>,
    ): ITerritoryCloudFogCell[] {
        const newlyUnlocked: ITerritoryCloudFogCell[] = [];
        const seen = new Set<number>();
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;

        const register = (cellId: number, rawX: number, rawY: number, isPreview: boolean): void => {
            const x = Number(rawX);
            const rawLiftY = Number(rawY);
            if (!Number.isFinite(x) || !Number.isFinite(rawLiftY)) return;
            const y = rawLiftY + HEX_GRID_CONTENT_LIFT;
            seen.add(cellId);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;

            const target = revealed.has(cellId) || isPreview ? 0 : 1;
            const icon = target === 0 ? icons?.get(cellId) ?? null : null;
            const prev = this.cellMap.get(cellId);
            if (!prev) {
                this.cellMap.set(cellId, {
                    cellId,
                    x,
                    y,
                    current: target,
                    icon,
                    from: target,
                    target,
                    progress: 1,
                    preview: isPreview,
                });
                this.geometryDirty = true;
                this.pixelsDirty = true;
                this.markFullBake();
                return;
            }
            if (prev.x !== x || prev.y !== y) {
                // 换章 / 换图：位置换了就重开一格（`instant` 直接落到目标，不演跨图过渡）。
                const replayed = instant ? target : prev.current;
                this.cellMap.set(cellId, {
                    cellId,
                    x,
                    y,
                    current: replayed,
                    icon,
                    from: replayed,
                    target,
                    progress: instant ? 1 : 0,
                    preview: isPreview,
                });
                this.geometryDirty = true;
                this.pixelsDirty = true;
                this.markFullBake();
                return;
            }
            if (prev.icon !== icon) {
                // 换图或移除建筑时，旧轮廓超出新轮廓的部分也要恢复云层。
                this.markCellDirty(prev);
                prev.icon = icon;
                this.markCellDirty(prev);
                this.pixelsDirty = true;
            }
            if (prev.target === target && prev.preview === isPreview) return;
            // 只有「真·从锁着变成开着」才配一朵炸开环；首帧快照与预告格都不算。
            if (prev.target === 1 && target === 0 && !isPreview && !instant) {
                newlyUnlocked.push({ cellId, x, y: rawLiftY });
            }
            // 从**当前实际密度**起跑：过渡中途反向（比如解锁到一半又锁回去）也不会跳。
            prev.from = prev.current;
            prev.target = target;
            prev.preview = isPreview;
            prev.progress = instant ? 1 : 0;
            this.pixelsDirty = true;
            if (instant) {
                prev.current = target;
                this.markFullBake();
                return;
            }
            // 立刻把这一格标进脏矩形：否则紧接着的 `step(0)` 会因为脏矩形为空
            // 被判成"整张重烘"，一次解锁就白烧 2.3ms 的全图烘焙。
            this.markCellDirty(prev);
        };

        for (const cell of cells) {
            register(cell.cellId, cell.x, cell.y, Boolean(previewCells?.has(cell.cellId)));
        }
        // 全量格网里「已揭示 / 预告但不在 cloudCells」的格也要挖空（`chapter_02` 起的预告 footprint）。
        if (allGridPoints) {
            for (const cellId of revealed) {
                if (seen.has(cellId)) continue;
                const point = allGridPoints.get(cellId);
                if (point) register(cellId, point.x, point.y, Boolean(previewCells?.has(cellId)));
            }
            if (previewCells) {
                for (const cellId of previewCells) {
                    if (seen.has(cellId)) continue;
                    const point = allGridPoints.get(cellId);
                    if (point) register(cellId, point.x, point.y, true);
                }
            }
        }
        // 换章残留：上一章有、这一章没有的格直接丢掉。
        for (const cellId of this.cellMap.keys()) {
            if (seen.has(cellId)) continue;
            this.cellMap.delete(cellId);
            this.geometryDirty = true;
            this.pixelsDirty = true;
            this.markFullBake();
        }
        this.updateBounds(minX, maxX, minY, maxY);
        return newlyUnlocked;
    }

    /**
     * 推进一帧：解锁过渡逐格插值，只有真变过才重烘。
     *
     * @returns 缓冲有没有变（视图据此决定要不要 `uploadData`）。
     */
    step(dt: number): boolean {
        const delta = Number.isFinite(dt) && dt > 0 ? dt : 0;
        const stepProgress = delta > 0 ? delta / TERRITORY_CLOUD_CELL_FADE_SECONDS : 0;
        if (stepProgress > 0) {
            for (const cell of this.cellMap.values()) {
                if (cell.progress >= 1) continue;
                cell.progress = Math.min(1, cell.progress + stepProgress);
                // quartOut：和 `CloudBurstLayer` 的炸开环同一档曲线 —— 前 0.15s 云海迅速裂开，
                // 尾段慢慢收干净。线性插值会让退散"起手偏慢"，跟环对不上拍。
                const remain = 1 - cell.progress;
                const eased = 1 - remain * remain * remain * remain;
                cell.current = cell.from + (cell.target - cell.from) * eased;
                this.pixelsDirty = true;
                // 这一格变了 ⇒ 只有它周围那一小块像素会变，别整张重烘。
                this.markCellDirty(cell);
            }
        }
        if (!this.pixelsDirty) return false;
        this.rebake();
        this.pixelsDirty = false;
        return true;
    }

    /** 任意世界点的当前密度（`0~1`；越界返回 0）。用例与调试用。 */
    densityAt(worldX: number, worldY: number): number {
        const b = this.boundsValue;
        const px = Math.round((worldX - b.minX) / Math.max(1e-6, b.width) * (this.size - 1));
        const py = TERRITORY_CLOUD_FOG_FLIP_Y
            ? Math.round((b.maxY - worldY) / Math.max(1e-6, b.height) * (this.size - 1))
            : Math.round((worldY - b.minY) / Math.max(1e-6, b.height) * (this.size - 1));
        if (px < 0 || py < 0 || px >= this.size || py >= this.size) return 0;
        return this.rgba[(py * this.size + px) * 4] / 255;
    }

    /** 任意世界点的解锁热度（`0~1`；越界返回 0）。用例与调试用。 */
    heatAt(worldX: number, worldY: number): number {
        const b = this.boundsValue;
        const px = Math.round((worldX - b.minX) / Math.max(1e-6, b.width) * (this.size - 1));
        const py = TERRITORY_CLOUD_FOG_FLIP_Y
            ? Math.round((b.maxY - worldY) / Math.max(1e-6, b.height) * (this.size - 1))
            : Math.round((worldY - b.minY) / Math.max(1e-6, b.height) * (this.size - 1));
        if (px < 0 || py < 0 || px >= this.size || py >= this.size) return 0;
        return this.rgba[(py * this.size + px) * 4 + 2] / 255;
    }

    /** 重算包围盒（只在真的变了时才标记脏）。 */
    private updateBounds(minX: number, maxX: number, minY: number, maxY: number): void {
        if (!Number.isFinite(minX) || !Number.isFinite(maxX)
            || !Number.isFinite(minY) || !Number.isFinite(maxY)) return;
        const floorMinX = Math.floor(minX - FIELD_PADDING_PX);
        const ceilMaxX = Math.ceil(maxX + FIELD_PADDING_PX);
        const floorMinY = Math.floor(minY - FIELD_PADDING_PX);
        const ceilMaxY = Math.ceil(maxY + FIELD_PADDING_PX);
        const current = this.boundsValue;
        if (floorMinX === current.minX && ceilMaxX === current.maxX
            && floorMinY === current.minY && ceilMaxY === current.maxY) return;
        const width = Math.max(1, ceilMaxX - floorMinX);
        const height = Math.max(1, ceilMaxY - floorMinY);
        this.boundsValue = {
            minX: floorMinX,
            maxX: ceilMaxX,
            minY: floorMinY,
            maxY: ceilMaxY,
            width,
            height,
            centerX: (floorMinX + ceilMaxX) * 0.5,
            centerY: (floorMinY + ceilMaxY) * 0.5,
        };
        this.geometryDirty = true;
        this.boundsDirty = true;
        // 包围盒一变，**所有**像素的世界坐标映射都变了 ⇒ 必须整张重烘。
        this.markFullBake();
    }

    /**
     * 重烘：整张（换章 / 首帧）或只重算脏矩形（单格解锁的过渡帧）。
     *
     * `deposit` 是**持久**的沉积场：只重算矩形时，矩形外沿用上一帧的值，
     * 于是「改一格」的代价从 65k 像素降到 1k 像素（256² 实测 2.3ms → 0.1ms）。
     */
    private rebake(): void {
        const size = this.size;
        if (this.geometryDirty) {
            this.geometryDirty = false;
            this.bakeWaveChannel();
        }
        const full = this.fullBake || this.dirtyX1 < this.dirtyX0 || this.dirtyY1 < this.dirtyY0;
        this.fullBake = false;
        const x0 = full ? 0 : Math.max(0, this.dirtyX0);
        const y0 = full ? 0 : Math.max(0, this.dirtyY0);
        const x1 = full ? size - 1 : Math.min(size - 1, this.dirtyX1);
        const y1 = full ? size - 1 : Math.min(size - 1, this.dirtyY1);
        this.dirtyX1 = -1;
        this.dirtyY1 = -1;
        if (x1 < x0 || y1 < y0) return;

        const b = this.boundsValue;
        const toPxX = (size - 1) / Math.max(1e-6, b.width);
        const toPxY = (size - 1) / Math.max(1e-6, b.height);
        const flip = TERRITORY_CLOUD_FOG_FLIP_Y;
        const lockRx = Math.max(1e-4, LOCK_RADIUS_X * toPxX);
        const lockRy = Math.max(1e-4, LOCK_RADIUS_Y * toPxY);
        const clearRx = Math.max(1e-4, CLEAR_RADIUS_X * toPxX);
        const clearRy = Math.max(1e-4, CLEAR_RADIUS_Y * toPxY);

        // 模糊只扩 radius 格（本版 radius = 1）：多扫外圈纯属白算，还会让脏矩形外的像素被旧值污染。
        const radius = BLUR_RADIUS;
        const px0 = Math.max(0, x0 - radius);
        const py0 = Math.max(0, y0 - radius);
        const px1 = Math.min(size - 1, x1 + radius);
        const py1 = Math.min(size - 1, y1 + radius);

        // ① 清零（只清矩形；解锁热度同域一起清）
        for (let py = py0; py <= py1; py += 1) {
            const start = py * size + px0;
            const end = py * size + px1 + 1;
            this.deposit.fill(0, start, end);
            this.dissolveHeat.fill(0, start, end);
        }

        // ② 沉积未解锁格（平台核）
        for (const cell of this.cellMap.values()) {
            if (cell.current <= EPSILON) continue;
            const cx = (cell.x - b.minX) * toPxX;
            const cy = flip ? (b.maxY - cell.y) * toPxY : (cell.y - b.minY) * toPxY;
            const xa = Math.max(px0, Math.floor(cx - lockRx - 1));
            const xb = Math.min(px1, Math.ceil(cx + lockRx + 1));
            if (xb < xa) continue;
            const ya = Math.max(py0, Math.floor(cy - lockRy - 1));
            const yb = Math.min(py1, Math.ceil(cy + lockRy + 1));
            if (yb < ya) continue;
            for (let py = ya; py <= yb; py += 1) {
                const dy = py - cy;
                const rowOffset = py * size;
                for (let px = xa; px <= xb; px += 1) {
                    const d = roundedHexDist(px - cx, dy, 1 / lockRx, 1 / lockRy);
                    if (d >= 1) continue;
                    // 平台核：中心到 0.64 恒为 1，外沿 0.64~1 柔滑跌落 ⇒ 相邻格内部融合成整片。
                    const k = d <= 0.64 ? 1 : smoothstepDown(0.64, 1, d);
                    const value = cell.current * k;
                    const index = rowOffset + px;
                    if (value > this.deposit[index]) this.deposit[index] = value;
                }
            }
        }

        // ③ 挖空已解锁 / 预告格，同时给正在解锁的格注入裂口热度（B 通道）
        for (const cell of this.cellMap.values()) {
            const openWeight = 1 - cell.current;
            // 钟形曲线：解锁开始与结束时热度都是 0、正中间最亮 ⇒ 柔光随退散一起收。
            const heatPeak = cell.progress < 1 && cell.target === 0 && !cell.preview
                ? Math.sin(cell.progress * Math.PI)
                : 0;
            if (openWeight <= EPSILON && heatPeak <= EPSILON) continue;

            const cx = (cell.x - b.minX) * toPxX;
            const cy = flip ? (b.maxY - cell.y) * toPxY : (cell.y - b.minY) * toPxY;
            // 热度核比挖空核略大一圈：柔光要压着裂口的边缘晕出去，不能只在洞内部。
            const heatRx = lockRx * 1.12;
            const heatRy = lockRy * 1.12;
            const rx = heatPeak > EPSILON ? Math.max(clearRx, heatRx) : clearRx;
            const ry = heatPeak > EPSILON ? Math.max(clearRy, heatRy) : clearRy;
            const xa = Math.max(px0, Math.floor(cx - rx - 1));
            const xb = Math.min(px1, Math.ceil(cx + rx + 1));
            if (xb < xa) continue;
            const ya = Math.max(py0, Math.floor(cy - ry - 1));
            const yb = Math.min(py1, Math.ceil(cy + ry + 1));
            if (yb < ya) continue;

            for (let py = ya; py <= yb; py += 1) {
                const dy = py - cy;
                const rowOffset = py * size;
                for (let px = xa; px <= xb; px += 1) {
                    const index = rowOffset + px;
                    if (openWeight > EPSILON) {
                        const d = roundedHexDist(px - cx, dy, 1 / clearRx, 1 / clearRy);
                        if (d < 1) {
                            // 中心到 0.74 彻底清零，外沿 0.74~1 平滑过渡到旁边还没解锁的雾。
                            const carve = d <= 0.74 ? 1 : smoothstepDown(0.74, 1, d);
                            this.deposit[index] *= 1 - openWeight * carve;
                        }
                    }
                    if (heatPeak > EPSILON) {
                        const dh = roundedHexDist(px - cx, dy, 1 / heatRx, 1 / heatRy);
                        if (dh < 1) {
                            const heat = heatPeak * smoothstepDown(0.35, 1, dh);
                            if (heat > this.dissolveHeat[index]) this.dissolveHeat[index] = heat;
                        }
                    }
                }
            }
        }

        // ④ 可分离模糊：水平算 [x0..x1] × [py0..py1]（垂直那趟要读上下相邻行），
        //    垂直与写回只算 [x0..x1] × [y0..y1] —— 之前垂直那趟多扫了外圈，纯属白算。
        const taps = radius * 2 + 1;
        const inv = 1 / taps;
        const last = size - 1;
        const spread = this.spread;
        const column = this.columnScratch;
        for (let py = py0; py <= py1; py += 1) {
            const rowOffset = py * size;
            for (let px = x0; px <= x1; px += 1) {
                let sum = 0;
                for (let k = -radius; k <= radius; k += 1) {
                    const sx = px + k < 0 ? 0 : (px + k > last ? last : px + k);
                    sum += this.deposit[rowOffset + sx];
                }
                spread[rowOffset + px] = sum * inv;
            }
        }

        // ⑤ 垂直模糊 + 写 RGBA（真正会变的只有 [x0..x1] × [y0..y1]）
        const rgba = this.rgba;
        const waveG = this.waveG;
        const heat = this.dissolveHeat;
        for (let px = x0; px <= x1; px += 1) {
            for (let py = y0; py <= y1; py += 1) {
                let sum = 0;
                for (let k = -radius; k <= radius; k += 1) {
                    const sy = py + k < 0 ? 0 : (py + k > last ? last : py + k);
                    sum += spread[sy * size + px];
                }
                column[py - y0] = sum * inv;
            }
            for (let py = y0; py <= y1; py += 1) {
                const density = column[py - y0];
                const index = py * size + px;
                const offset = index * 4;
                rgba[offset] = density <= 0 ? 0 : (density >= 1 ? 255 : Math.round(density * 255));
                rgba[offset + 1] = waveG[index];
                rgba[offset + 2] = toByte(heat[index]);
                rgba[offset + 3] = 255;
            }
        }

        // 模糊后再雕云岸，避免邻格的雾重新渗到建筑顶上。只写本次重烘的矩形。
        for (const cell of this.cellMap.values()) {
            const icon = cell.icon;
            if (!icon) continue;
            const cx = (cell.x + icon.x - b.minX) * toPxX;
            const cy = (flip ? b.maxY - cell.y - icon.y : cell.y + icon.y - b.minY) * toPxY;
            const rx = (icon.halfWidth + ICON_GAP + ICON_FEATHER) * toPxX;
            const ry = (icon.halfHeight + ICON_GAP + ICON_FEATHER) * toPxY;
            const xa = Math.max(x0, Math.ceil(cx - rx));
            const xb = Math.min(x1, Math.floor(cx + rx));
            const ya = Math.max(y0, Math.ceil(cy - ry));
            const yb = Math.min(y1, Math.floor(cy + ry));
            // 圆角半径随图标尺寸变化，细高的牌子和宽建筑各自留出一段弧线。
            const corner = Math.min(icon.halfWidth, icon.halfHeight, 20);
            for (let py = ya; py <= yb; py += 1) {
                const dy = Math.max(0, Math.abs(py - cy) / toPxY - icon.halfHeight + corner);
                for (let px = xa; px <= xb; px += 1) {
                    const dx = Math.max(0, Math.abs(px - cx) / toPxX - icon.halfWidth + corner);
                    const distance = Math.sqrt(dx * dx + dy * dy) - corner;
                    const mask = toByte(1 - smoothstepDown(ICON_GAP, ICON_GAP + ICON_FEATHER, distance));
                    const offset = (py * size + px) * 4;
                    rgba[offset] = Math.min(rgba[offset], mask);
                    rgba[offset + 3] = Math.min(rgba[offset + 3], mask);
                }
            }
        }
    }

    /** 标记整张重烘（换章 / 首帧 / 图变了）。 */
    private markFullBake(): void {
        this.fullBake = true;
        this.pixelsDirty = true;
    }

    /** 把某一格影响到的像素矩形并进脏区（沉积核与挖空核取大的那个）。 */
    private markCellDirty(cell: IFogCellState): void {
        if (this.fullBake) return;
        const size = this.size;
        const b = this.boundsValue;
        const toPxX = (size - 1) / Math.max(1e-6, b.width);
        const toPxY = (size - 1) / Math.max(1e-6, b.height);
        const cx = (cell.x - b.minX) * toPxX;
        const cy = TERRITORY_CLOUD_FOG_FLIP_Y ? (b.maxY - cell.y) * toPxY : (cell.y - b.minY) * toPxY;
        const icon = cell.icon;
        const iconX = icon ? Math.abs(icon.x) + icon.halfWidth + ICON_GAP + ICON_FEATHER : 0;
        const iconY = icon ? Math.abs(icon.y) + icon.halfHeight + ICON_GAP + ICON_FEATHER : 0;
        const rx = Math.max(LOCK_RADIUS_X * 1.15, CLEAR_RADIUS_X, iconX) * toPxX + BLUR_RADIUS + 2;
        const ry = Math.max(LOCK_RADIUS_Y * 1.15, CLEAR_RADIUS_Y, iconY) * toPxY + BLUR_RADIUS + 2;
        const x0 = Math.max(0, Math.floor(cx - rx));
        const x1 = Math.min(size - 1, Math.ceil(cx + rx));
        const y0 = Math.max(0, Math.floor(cy - ry));
        const y1 = Math.min(size - 1, Math.ceil(cy + ry));
        if (this.dirtyX1 < this.dirtyX0 || this.dirtyY1 < this.dirtyY0) {
            this.dirtyX0 = x0;
            this.dirtyY0 = y0;
            this.dirtyX1 = x1;
            this.dirtyY1 = y1;
            return;
        }
        if (x0 < this.dirtyX0) this.dirtyX0 = x0;
        if (y0 < this.dirtyY0) this.dirtyY0 = y0;
        if (x1 > this.dirtyX1) this.dirtyX1 = x1;
        if (y1 > this.dirtyY1) this.dirtyY1 = y1;
    }

    /** 预烘 G 通道：离包围盒中心越远值越大 ⇒ 通关时雾由内向外波浪式退散。 */
    private bakeWaveChannel(): void {
        const size = this.size;
        const b = this.boundsValue;
        const maxDist = Math.hypot(b.width * 0.5, b.height * 0.5) || 1;
        const stepX = b.width / Math.max(1, size - 1);
        const stepY = b.height / Math.max(1, size - 1);
        const waveG = this.waveG;
        for (let py = 0; py < size; py += 1) {
            const worldY = TERRITORY_CLOUD_FOG_FLIP_Y ? b.maxY - py * stepY : b.minY + py * stepY;
            const dy = worldY - b.centerY;
            const rowOffset = py * size;
            for (let px = 0; px < size; px += 1) {
                const worldX = b.minX + px * stepX;
                const dx = worldX - b.centerX;
                const norm = Math.min(1, Math.hypot(dx, dy) / maxDist);
                waveG[rowOffset + px] = Math.round(norm * 255);
            }
        }
    }
}

/** `1 - smoothstep(edge0, edge1, x)`（写成独立函数是为了和 shader 里的 carve 口径对齐）。 */
function smoothstepDown(edge0: number, edge1: number, x: number): number {
    const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
    return 1 - t * t * (3 - 2 * t);
}

/**
 * 平顶六边形的**微圆角**归一化距离（`<= 1` 在格内，`= 1` 正好落在格边）。
 *
 * 纯椭圆核挖空会把单格孤立解锁格裁成一个圆洞，六边形的六个角全被吃掉，可读性掉一档；
 * 纯六边形距离（`max(|ay|, |ax| + 0.5|ay|)`）又太硬，云岸会读成剪纸。
 * 所以按 0.76 : 0.24 混一条六边形等距线和圆，得到"角还在、边是圆的"那种手绘轮廓。
 */
function roundedHexDist(dx: number, dy: number, invRx: number, invRy: number): number {
    const ax = Math.abs(dx) * invRx;
    const ay = Math.abs(dy) * invRy;
    const hexDist = Math.max(ay, ax + 0.5 * ay);
    const circleDist = Math.sqrt(ax * ax + ay * ay);
    return hexDist * 0.76 + circleDist * 0.24;
}


// 以整张纹理为一个周期。主云丘按构图错落布置，避免等距的行列在远景连成条纹。
const EDGE_CLUSTER_COUNT = 9;
const BILLOW_CLUSTER_COUNT = 7;
// 中心 u、v，主瓣半径，左右肩瓣相对大小。
const BILLOWS = [
    [0.06, 0.04, 0.144, 0.58, 0.78],
    [0.63, 0.12, 0.205, 0.73, 0.49],
    [0.34, 0.34, 0.18, 0.76, 0.55],
    [0.91, 0.455, 0.169, 0.51, 0.81],
    [0.55, 0.55, 0.126, 0.67, 0.54],
    [0.19, 0.73, 0.216, 0.52, 0.64],
    [0.72, 0.83, 0.161, 0.79, 0.61],
] as const satisfies readonly (readonly [number, number, number, number, number])[] & { length: typeof BILLOW_CLUSTER_COUNT };

/** 周期纹理：R 塑造云岸，G 只管整朵积云的明暗，B 调制云底厚度。 */
export function territoryCloudNoisePixels(size: number = 256): Uint8Array {
    const dimension = Number.isInteger(size) && size > 0 ? size : 256;
    const count = dimension * dimension;
    const data = new Uint8Array(count * 4);
    const rawR = new Float32Array(count);
    const rawG = new Float32Array(count);
    for (let i = 0; i < EDGE_CLUSTER_COUNT; i += 1) {
        const u = i * 0.618034 % 1;
        const v = (i + hash01(i, 0, EDGE_CLUSTER_COUNT, 0x1357, 0) * 0.6) / EDGE_CLUSTER_COUNT;
        const r = 0.15 + 0.06 * hash01(i, 0, EDGE_CLUSTER_COUNT, 0x1357, 1);
        stampPuffMax(rawR, dimension, u, v, r, 1);
        stampPuffMax(rawR, dimension, u - r * 0.91, v + r * 0.24, r * 0.71, 0.85);
        stampPuffMax(rawR, dimension, u + r * 0.97, v - r * 0.15, r * 0.53, 0.72);
    }
    // 上一周期的云底先画，下一周期的云冠最后压上来，跨越横向接缝时遮挡顺序不变。
    for (let period = -1; period <= 1; period += 1) {
        for (let i = 0; i < BILLOW_CLUSTER_COUNT; i += 1) {
            stampClusterBillow(rawG, dimension, BILLOWS[i], period);
        }
    }
    let minR = Number.POSITIVE_INFINITY;
    let maxR = Number.NEGATIVE_INFINITY;
    let minG = Number.POSITIVE_INFINITY;
    let maxG = Number.NEGATIVE_INFINITY;
    for (let y = 0; y < dimension; y += 1) {
        const v = y / dimension;
        for (let x = 0; x < dimension; x += 1) {
            const u = x / dimension;
            const index = y * dimension + x;
            const offset = index * 4;
            const r = rawR[index];
            const g = rawG[index];
            const b = valueNoise(u, v, 4, 0x579b) * 0.65 + valueNoise(u, v, 8, 0x68ac) * 0.35;
            if (r < minR) minR = r;
            if (r > maxR) maxR = r;
            if (g < minG) minG = g;
            if (g > maxG) maxG = g;
            data[offset + 2] = toByte(b);
            data[offset + 3] = 255;
        }
    }

    // 固定高度场动态范围，保证不同采样分辨率下的明暗分界一致。
    const spanR = Math.max(1e-6, maxR - minR);
    const spanG = Math.max(1e-6, maxG - minG);
    for (let index = 0; index < count; index += 1) {
        const offset = index * 4;
        data[offset] = toByte((rawR[index] - minR) / spanR);
        data[offset + 1] = toByte((rawG[index] - minG) / spanG);
    }
    return data;
}

/** 只遍历云泡包围盒。坐标先计算距离再回绕写入，跨越四边的弧线保持连续。 */
function stampPuffMax(field: Float32Array, size: number, u: number, v: number, radius: number, height: number): void {
    const cx = u * size;
    const cy = v * size;
    const r = radius * size;
    for (let y = Math.ceil(cy - r); y <= cy + r; y += 1) {
        const row = ((y + size) % size) * size;
        const dy = (y - cy) / r;
        for (let x = Math.ceil(cx - r); x <= cx + r; x += 1) {
            const dx = (x - cx) / r;
            const h = 1 - dx * dx - dy * dy;
            if (h <= 0) continue;
            const index = row + (x + size) % size;
            field[index] = Math.max(field[index], Math.sqrt(h) * height);
        }
    }
}

/** 仅柔化同一朵云的肩部折线，两个空白区域相交时不能凭空产生高度。 */
function smoothMaxZeroSafe(a: number, b: number): number {
    const blend = Math.min(0.16, a, b);
    if (blend <= 0) return Math.max(a, b);
    const overlap = Math.max(0, blend - Math.abs(a - b));
    return Math.max(a, b) + overlap * overlap / (4 * blend);
}

function stampClusterBillow(field: Float32Array, size: number, billow: typeof BILLOWS[number], period: number): void {
    const [u, v, radius, left, right] = billow;
    const cx = u * size;
    const cy = (v + period) * size;
    const r = radius * size;
    // 肩瓣向下错开，主瓣在上，产生连续的拱形受光面。
    for (let y = Math.max(0, Math.ceil(cy - r)); y < size && y <= cy + r * 1.25; y += 1) {
        const row = y * size;
        const dy = (y - cy) / r;
        const shoulderY = dy - 0.23;
        for (let x = Math.ceil(cx - r * 1.9); x <= cx + r * 1.9; x += 1) {
            const dx = (x - cx) / r;
            const shoulder = dx < 0 ? left : right;
            const shoulderX = Math.abs(dx) - 0.94;
            const centerH = 1 - dx * dx - dy * dy;
            const sideH = 1 - (shoulderX * shoulderX + shoulderY * shoulderY) / (shoulder * shoulder);
            const h = smoothMaxZeroSafe(centerH, sideH * 0.85);
            if (h <= 0) continue;
            const index = row + (x + size) % size;
            // 把左上受光预烘进 G，保留肩瓣亮面。边缘只做窄过渡，避免把后排云冠抹平。
            const light = 0.46 + h * 0.31 - dy * 0.32 - dx * 0.055 + Math.max(0, sideH) * 0.09;
            const cover = Math.min(1, h * 22);
            field[index] += (light - field[index]) * cover;
        }
    }
}

/** `[0,1)` 确定性噪声（无对象分配：同一输入永远同一值，用例可断言）。 */
function hash01(ix: number, iy: number, period: number, seed: number, salt: number): number {
    const periodSafe = Math.max(1, period | 0);
    const px = ((ix % periodSafe) + periodSafe) % periodSafe;
    const py = ((iy % periodSafe) + periodSafe) % periodSafe;
    let h = Math.imul(px + 37, 0x27d4eb2d)
        ^ Math.imul(py + 17, 0x9e3779b1)
        ^ Math.imul(salt + 1, 0x85ebca6b)
        ^ seed;
    h = Math.imul(h ^ (h >>> 15), 0x2545f491);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 周期 Value 噪点（双线性 + smoothstep 插值，四边天然无缝）。 */
function valueNoise(u: number, v: number, cells: number, seed: number): number {
    const gx = u * cells;
    const gy = v * cells;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash01(ix, iy, cells, seed, 2);
    const b = hash01(ix + 1, iy, cells, seed, 2);
    const c = hash01(ix, iy + 1, cells, seed, 2);
    const d = hash01(ix + 1, iy + 1, cells, seed, 2);
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function toByte(value: number): number {
    if (!(value > 0)) return 0;
    if (value >= 1) return 255;
    return Math.round(value * 255);
}
