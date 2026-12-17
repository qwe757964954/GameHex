/**
 * 建筑外观的**两态**：未通过 / 已通过（`buildId → 未通过那张图的资源名`）。
 *
 * 背景：领地里的「关卡图标」是一块**危险警示牌**（`69004` `territory_outpost_v1`），
 * 美术给了**同画布的两张**——灰的（`..._before`，还没打下来）和红黄亮牌（原图，已通过）。
 * 需求原话：「用这两个图标替换现在的关卡图标，亮的旗子是通过后，灰的是通过前」。
 *
 * 🔴 两张图是**同画布同可见区**（128×128 正方形画布、可见区 `32,16,63,95`，即 63×95 居中
 * 所以换图**只换像素、不动几何**：两张的 `buildSize` / 抬升 / 气泡锚点全都一致。
 * 以后美术若给不等高的两张，得先在这里的注释里记下新框，再决定要不要分档微调
 * （别默认「反正一样」）。
 *
 * 🔴 牌面是**细高**的（宽高比 0.66，旧帐篷 1.09）⇒ 归一系数不能按可见宽算，
 * 否则屏上高 139px（格面才 90），上下各压掉半格。白名单见
 * {@link TERRITORY_BUILDING_HEIGHT_FIT_IDS}。
 *
 * 🔴 可见区非正方形**不等于**画布可以非正方形：`Icon` 节点是 128×128 + `sizeMode=CUSTOM`，
 * 画布一旦不是正方形就 `canvasScaleX ≠ canvasScaleY` ⇒ 图被**非等比拉伸**（且
 * `territory-page-current-json` 的「正方形画布」守卫当场红）。所以 63×95 的内容必须
 * 居中贴进 128×128 透明画布交付（trim `32,16`、`offset -0.5/+0.5`），换图时只改画布里那块内容。
 *
 * 🔴 为什么不是「按 `buildType` 反推」：`build.json` 的 `buildType` 只用于策划分类
 * （同类型下常有多张不同图，见 `69006` / `69007` 都是 6），选图必须按 `buildId`。
 * 这张表是**显式白名单**：没登记的建筑就是「一辈子只有一张图」，不探测
 * `xxx_before` 是否存在（探测会给每张建筑图都记一条加载失败日志）。
 *
 * 单位 / 形态：值是 `resources` 相对路径（无扩展名），与 `build.json` 的
 * `buildresource` 列**同一种写法**，装配时统一过 `spriteFramePathOf`。
 */
export const TERRITORY_BUILDING_BEFORE_ART: Readonly<Record<number, string>> = Object.freeze({
    /** 69004 据点帐篷：未通过 = 灰暗版（`territory_outpost_v1_before`）。 */
    69004: 'image/territory/buildings/territory_outpost_v1_before',
});

/**
 * 这个建筑「未通过」时该画哪张图。
 *
 * 查不到 / id 非法 / 表里没登记 ⇒ `null`（= 只有一张图，走 `buildFrames` 的原图）；
 * 不代表报错，绝大多数建筑都是 `null`。
 */
export function territoryBuildingBeforeArt(buildId: number): string | null {
    if (!Number.isFinite(buildId)) return null;
    const art = TERRITORY_BUILDING_BEFORE_ART[buildId];
    return typeof art === 'string' && art ? art : null;
}

/**
 * 归一系数按**可见高**算（而不是默认的「可见宽」）的白名单。
 *
 * `TerritoryStationView.applyIconPlacement` 的老口径是「可见宽统一到
 * `BUILDING_VISIBLE_WIDTH`(84)」—— 对帐篷 / 房子那类近方形或横长的图正好；
 * 但**细高**的图（警示牌宽高比 0.66）按宽归一后屏上高 84/0.66 ≈ 127，
 * 再乘 `buildSize` 1.1 到 139 —— 格面才 90 高，上下各压掉半格，盖住邻格的
 * 银币图标与编号气泡。
 *
 * 按高归一后：63×95 × (84/95) × 1.1 ⇒ 屏上 **61×92**，与旧帐篷（92×85）同量级。
 *
 * 🔴 只登记「换图后长宽比明显偏离」的建筑；别拿它当通用缩放旋钮 ——
 * 日常调大小是表的 `buildSize`（见 §131），这里是**归一化口径**。
 */
export const TERRITORY_BUILDING_HEIGHT_FIT_IDS: readonly number[] = Object.freeze([69004]);

/** 这个建筑的归一系数要不要按可见高算（白名单见 {@link TERRITORY_BUILDING_HEIGHT_FIT_IDS}）。 */
export function territoryBuildingHeightFit(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_BUILDING_HEIGHT_FIT_IDS.includes(buildId);
}
