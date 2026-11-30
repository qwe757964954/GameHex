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
