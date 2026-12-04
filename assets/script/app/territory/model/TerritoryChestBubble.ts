/**
 * 固定奖励宝箱气泡的**资源事实**（纯常量，零 cc）。
 *
 * 排版（`frame_04` 77×87 竖向水滴、体力图标 36×36 上抬 17、数字 24 号下移 17、
 * 深棕字 + 1px 深描边）已经全部落进 `TerritoryStation.prefab` 的 `ChestBubble` 子树，
 * 与 `LevelBubble` **互斥**。那里是版式的唯一真源：美术调字号 / 落点改 prefab，不用改代码。
 *
 * 这里只留两件视图改不了的东西：
 * · 底图路径 —— 美术由 `TerritoryPageAssets` 经页面作用域 `AssetService` 加载（视图不直接 load）；
 * · 底图自然尺寸 —— prefab 的 `ChestBubble` 必须与它一致，`tests/territory-chest-bubble.test.ts`
 *   拿它当判据（换图时尺寸对不上会当场红，而不是画出一个被拉扁的气泡）。
 */

/** 宝箱气泡底图（`frame_04`）。 */
export const TERRITORY_CHEST_BUBBLE_FRAME_PATH = 'image/spawn-region/frame_04/spriteFrame';

/** 底图自然尺寸，按原尺寸渲染，缩放会让描边发虚。 */
export const TERRITORY_CHEST_BUBBLE_WIDTH = 77;
export const TERRITORY_CHEST_BUBBLE_HEIGHT = 87;

/**
 * 体力气泡的**常驻摇晃幅度**（地图像素，单边）。
 *
 * 2026-12-03 需求：「涉及体力消耗的气泡按钮增加摇晃动画循环播放，间歇停止 3s，
 * 再接下一个循环动画」。时间轴在 `framework/ui/IdleShake`（晃 0.3s + 停 3s 循环），
 * 这里只定「摆多大」：`±4` 在 77 宽的气泡上约 5%，看得见但不跟地块抢视线
 * （与装饰建筑点击抖动同档 `TERRITORY_TAP_SHAKE_AMPLITUDE_PX`）。
 *
 * 写的是**位移**通道：气泡的位置由 `applyLevelBubblePosition` 每秒重画一次，
 * 偏移必须加在那个基准 x 上 —— 换成缩放会跟 `iconBaseScale` / 生成抖动抢同一颗因子。
 */
export const TERRITORY_CHEST_BUBBLE_SHAKE_PX = 4;
