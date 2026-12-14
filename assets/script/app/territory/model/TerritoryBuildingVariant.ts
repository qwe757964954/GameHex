/**
 * 建筑外观的**两态**：未通过 / 已通过（`buildId → 未通过那张图的资源名`）。
 *
 * 背景：领地里的「关卡图标」是一顶营地帐篷（`69004` `territory_outpost_v1`），
 * 美术给了**同画布的两张**——暗的（`..._before`，还没打下来）和亮的（原图，已通过）。
 * 需求原话：「关卡图标未通过前使用 before，通过后使用 territory_outpost_v1」。
 *
 * 🔴 两张图是**同尺寸同可见框**（212×212、可见框 `27,34,185,179` 完全一致），
 * 所以换图**只换像素、不动几何**：`TERRITORY_BUILDING_LIFT_PX` 的 15px、
 * `buildSize`（现 1.1，见规范 §131）、气泡锚点高度全部照旧。以后美术若给不等高的两张，
 * 得先在这里的注释里记下新框，再决定要不要分档微调（别默认「反正一样」）。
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
