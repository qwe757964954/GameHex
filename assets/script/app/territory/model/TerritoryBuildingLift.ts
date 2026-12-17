/**
 * 建筑图的**纵向微调**（地图像素，向上为正）—— 一张图一张数，纯函数、零 `cc`。
 *
 * 为什么需要它：`applyIconPlacement` 的口径是「**可见中心**压在格心」，这对树 / 房子那类
 * 重心居中的图是对的；但**车辆 / 门**这类图的重心不在几何中心（推土机的铲刀、门洞的透视底边），
 * 按可见中心对齐会有几像素的「浮 / 沉」，只能按张微调。
 *
 * 与另外两套偏移的分工（🔴 别互相顶替）：
 *
 * | 机制 | 语义 | 典型使用者 |
 * | :--- | :--- | :--- |
 * | 本表 `TERRITORY_BUILDING_LIFT_PX` | 「这一张图再往上挪 N px」 | 帐篷 / 车辆 / 门这类重心偏离的图 |
 * | `TERRITORY_BOTTOM_ANCHOR_BUILD_IDS` | 「底边抬到**格心**」（站上台面中间） | 树桩 / 草丛（69010~69013） |
 * | `territorySeriesBottomLift` | 「序列帧的可见底边和**它替换掉的那张静态图**同一条线」 | 篝火 / 木马（69009 / 69006） |
 *
 * 单位是**地图像素**：与 `TERRITORY_BOTTOM_ANCHOR_DROP_PX` 同一把尺子，
 * **不乘**归一系数 / `buildSize` —— 策划看的是屏幕上量到的像素，乘了就不是他量的那个数。
 */
export const TERRITORY_BUILDING_LIFT_PX: Readonly<Record<number, number>> = Object.freeze({
    /**
     * 69004 关卡警示牌 `territory_outpost_v1`（站点格 / 关卡「这一关的营地」）：上移 15px。
     *
     * 原文（2026-12-11 帐篷时代）「建筑图标上移 15px，使得整体对于地块居中」—— 图是
     * **站在地上**的（底部一圈基座），按「可见中心压格面中心」对齐时基座整块沉到台面下半，
     * 读起来像陷进格子里。抬 15px 后主体正好落在台面中间。
     *
     * 2026-12-14 第 218 批换成**细高警示牌**（63×95）后这个数**不用改**：屏上可见高
     * 92.4（`BUILDING_VISIBLE_WIDTH` 84 × `buildSize` 1.1 的高度归一），抬 15 ⇒ 底边落在
     * 格心下方 31.2px，距格面下缘 13.8px —— 正好「牌杆插在格面下半、牌面立在格心之上」。
     */
    69004: 15,
    /**
     * 69023 推土机 `extension_down`：可见中心本来就在格心，只是车头压低 ⇒ 再上移 3px。
     *
     * 2026-12-14 第 200 批用户「推车的大小改小成85%，并且整个图片需要相对地块居中」：
     * **体量**改在表里（`build.json` 的 `buildSize` 1 → 0.85，屏上 84×88.7 → 71.4×75.4），
     * 本表**不动** —— 3px 是「车头压低」的观感补偿，单位是地图像素、不随 `buildSize` 缩放；
     * 而「整图居中」的口径是 `applyIconPlacement` 的「可见框中心压台面中心」，本来就没偏。
     */
    69023: 3,
    /** 69024 添加门 `gate_add`：可见高只有 64.4（台面 90），底边偏下 ⇒ 上移 15px 让底边靠近格心。 */
    69024: 15,
    /** 69025 放大门 `gate_enlarge`：与添加门同图同尺寸（116×89），同一个数。 */
    69025: 15,
});

/**
 * 这一张建筑图要上移多少**地图像素**。
 *
 * 查不到 / 非法 id ⇒ `0`（与引入这张表之前逐像素一致）。
 * 负值合法（往下压），但别用它替代 `bottomAnchor` 或 `buildSize` —— 那是另外两个旋钮。
 */
export function territoryBuildingLift(buildId: number): number {
    if (!Number.isFinite(buildId)) return 0;
    const lift = TERRITORY_BUILDING_LIFT_PX[buildId];
    return typeof lift === 'number' && Number.isFinite(lift) ? lift : 0;
}
