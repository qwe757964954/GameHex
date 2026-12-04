/**
 * 「序列帧建筑」—— 用**预制体**播序列帧动画的建筑，不是一张静态 `SpriteFrame`。
 *
 * 目前两个：
 *   · `69009` 装饰建筑 → 篝火（`image/territory/campfire/gh_0000~0003`，4 帧 8fps **常驻循环**）；
 *   · `69006` 随机资源格的木马玩具 → `image/territory/yymm/yymm_0000~0007`，
 *     8 帧一循环、**点击才播**（一次播 2 轮）。
 *
 * 🔴 这张表**不替代** `build.json`，而是叠在它之上：
 *   · `buildresource` 仍指向静态图（篝火 `territory_decor_02_v1` / 木马 `territory_random_resource_v1`），
 *     承担三件事 —— ① 未解锁 / 预制体加载失败时的兜底外观；② `Icon` 节点的几何尺子
 *     （`TerritoryStationView.applyIconPlacement` 按帧的 `trim` / `originalSize` 算缩放与 trim 偏移）；
 *     ③ `buildSize` 倍率的乘入点。
 *   · 想回退：把这里的一行删掉，外观立刻退回 `buildresource`，**零配表改动**。
 *
 * 为什么不直接在 `build.json` 加一列 prefab 路径：那是远端配表（xlsx → remoteRef → client json
 * 三写 + 导表链路），而「哪些建筑该动、动成什么样」在产品侧还没定稿。先落代码，定稿后再迁表。
 *
 * ⚠️ `prefab` 是 `resources` 相对路径（不带扩展名，`AssetService.load(path, Prefab)` 直接吃）。
 */
export interface ITerritorySeriesBuildingSpec {
    /** `resources` 相对路径（不带扩展名）。 */
    readonly prefab: string;
    /**
     * **点一次播几轮**（剪辑整条算 1 轮），`0` = 不响应点击。
     *
     * `0` 那一档是「进格自播」—— 预制体的 `cc.Animation.playOnLoad = true`，
     * 靠引擎自己循环（篝火就是这种常驻表演）；
     * `> 0` 那一档 `playOnLoad` 必须是 `false`：静置在第一帧，等玩家点。
     *
     * 🔴 只对**装饰格**（无 `site` 的随机资源格）生效：站点格点击要派发战斗 / 领取，
     * 会被一次点播吞掉（见 `TerritoryStationView.handleClick`）。
     */
    readonly tapLoops: number;
}

export const TERRITORY_SERIES_BUILDINGS: Readonly<Record<number, ITerritorySeriesBuildingSpec>> = Object.freeze({
    // 木马玩具：8 帧一循环，点一次播 2 轮（`repeatCount` 是**总迭代次数**，不是"额外重复"）。
    69006: Object.freeze({ prefab: 'ui/territory/TerritoryYymm', tapLoops: 2 }),
    69009: Object.freeze({ prefab: 'ui/territory/TerritoryCampfire', tapLoops: 0 }),
});

/**
 * `buildId → 序列帧预制体路径`（由 {@link TERRITORY_SERIES_BUILDINGS} 派生，**别单独维护第二份**）。
 *
 * 键是**数字**（表里 `buildId` 是数字，地图 JSON 的 `buildingId` 是字符串，调用方先 `Number(...)`）。
 */
export const TERRITORY_SERIES_BUILDING_PREFABS: Readonly<Record<number, string>> = Object.freeze(
    Object.keys(TERRITORY_SERIES_BUILDINGS).reduce<Record<number, string>>((acc, key) => {
        acc[Number(key)] = TERRITORY_SERIES_BUILDINGS[Number(key)].prefab;
        return acc;
    }, {}),
);

/** `buildId → 序列帧预制体路径`；没配 / 非有限值一律 `null`（= 走静态建筑图）。 */
export function territorySeriesBuildingPrefabPath(buildId: number): string | null {
    if (!Number.isFinite(buildId)) return null;
    return TERRITORY_SERIES_BUILDING_PREFABS[buildId] ?? null;
}

/**
 * `buildId → 点一次播几轮`；没配 / 非有限值 / 非法值一律 `0`（= 不响应点击）。
 *
 * 返回 `0` 有两种含义，调用方不必细分：① 这个 id 根本不用序列帧；② 用序列帧但常驻自播。
 */
export function territorySeriesBuildingTapLoops(buildId: number): number {
    if (!Number.isFinite(buildId)) return 0;
    const spec = TERRITORY_SERIES_BUILDINGS[buildId];
    if (!spec) return 0;
    const loops = spec.tapLoops;
    return Number.isFinite(loops) && loops > 0 ? Math.floor(loops) : 0;
}

/**
 * 「一张帧铺进一个节点框」的几何（只留算底边要用的四个数）。
 *
 * 前提是 **`sizeMode = CUSTOM` + `trim = false`**（篝火 / 木马的 prefab 与 `Icon` 节点都是这一档）：
 * 引擎把整块**画布**铺满节点框，可见区（trim 矩形）落在画布里的某个位置。
 * 换成 `TRIMMED` 的话节点框就等于可见区，这个模型不成立（也不该用）。
 */
export interface ITerritorySeriesFrameBox {
    /** 节点框高（`UITransform.contentSize.height`）。 */
    readonly nodeHeight: number;
    /** 画布高（`SpriteFrame.originalSize.height`，= 原图高）。 */
    readonly canvasHeight: number;
    /** 可见区中心相对画布中心的 y 偏移（`SpriteFrame.offset.y`，**y 向上**为正）。 */
    readonly offsetY: number;
    /** 可见区高（`SpriteFrame.rect.height`，trim 之后的）。 */
    readonly trimHeight: number;
}

/**
 * 可见底边距**自己节点底边**多少像素。
 *
 * 推导（`y` 向上，量的是"从节点底边往上抬多少"）：
 * `画布底边到节点底边的比例 = nodeHeight / canvasHeight`；
 * 可见底边在画布坐标里 = `canvasHeight/2 + offsetY - trimHeight/2`（从画布中线往下量）。
 */
export function territorySeriesBottomInset(box: ITerritorySeriesFrameBox): number {
    const { nodeHeight, canvasHeight, offsetY, trimHeight } = box;
    if (!(nodeHeight > 0) || !(canvasHeight > 0) || !Number.isFinite(offsetY) || !(trimHeight > 0)) return 0;
    return (canvasHeight / 2 + offsetY - trimHeight / 2) * (nodeHeight / canvasHeight);
}

/**
 * 让序列帧实例的**可见底边**与 `Icon` 上那张静态图的可见底边**平齐**所需的局部 Y 偏移。
 *
 * 🔴 为什么必须补这一刀：`applyIconPlacement` 把两张图各自的**可见中心**都压在格心
 * （不传 `bottomAnchor` 时），可见高差多少，底边就差一半 + trim 偏移 ——
 * 篝火可见高 121 vs 旧建筑 64，底边直接矮 34px，读成"火堆沉到台面以下 / 悬在侧面"。
 * 底边才是"站在地上"的锚，中心不是。
 *
 * 两个节点都**以中心对齐**在 `Icon` 的原点，所以还要把两者半高差算进去：
 * `底边 y（相对 Icon 原点） = -nodeHeight/2 + inset`。
 *
 * 帧缺失 / 尺寸非法时返回 `0`（= 不动，与本改动之前逐像素一致）。
 */
export function territorySeriesBottomLift(
    icon: ITerritorySeriesFrameBox,
    series: ITerritorySeriesFrameBox,
): number {
    // 两侧都得读全：只缺一边时"算出半个偏移"比"不偏移"更糟（会静默错位，而不是退回旧行为）。
    if (!isCompleteFrameBox(icon) || !isCompleteFrameBox(series)) return 0;
    const lift = (series.nodeHeight - icon.nodeHeight) / 2
        + territorySeriesBottomInset(icon)
        - territorySeriesBottomInset(series);
    return Number.isFinite(lift) ? lift : 0;
}

function isCompleteFrameBox(box: ITerritorySeriesFrameBox): boolean {
    return box.nodeHeight > 0 && box.canvasHeight > 0 && box.trimHeight > 0 && Number.isFinite(box.offsetY);
}

