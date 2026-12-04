import {
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT,
    territoryDecorationBubbleWidth,
} from './TerritoryLevelBubble';

/**
 * 巡逻宝箱怪头顶的**对话气泡**（2026-12-03 第 109 批）。
 *
 * 需求原话（2026-12-03）：「怪物增加对话，白色气泡UI」+ 一句挑衅文案。
 * 文案**不放这里**：玩家可见的字符串一律走 `application/TerritoryTexts`
 * （`TERRITORY_TEXTS.monsterTaunt`）—— model 反向 import application 会破层。
 *
 * 与装饰建筑的说明气泡**共用同一张米白底图**（`image/spawn-region/decor_bubble`：黑描边 + 下方尖角），
 * 但**配色不同**：装饰气泡是深棕字 + 1px 描边，这句挑衅是**纯黑字、不描边**（2026-12-03 口径）——
 * 白底上黑字本来就有足够对比，再加描边只会糊掉笔画。
 * 底图也不另立路径常量：直接用页面装配好的 `art.decorationBubbleFrame`，同一张图分两处加载
 * 只会多一个「改了这张忘了那张」的坑。
 * 本文件只回答三件事：**挂多高、多宽、什么时候露脸**；建节点全在
 * `TerritoryMonsterPatrolView`（那里才有 `cc`）。
 *
 * 零 `cc`：尺寸 / 偏移都是纯数据与纯函数，Node 单测直接跑。
 */

/**
 * 气泡高度 = 底图自然高（45）。
 *
 * 九宫格只拉**中间段**：高度写成别的值，圆角会被纵向拉扁；而 45 也正好等于
 * `MAP_MARKER_BUBBLE_HEIGHT`（关卡编号胶囊），领地里的气泡站同一条高度线上。
 */
export const TERRITORY_MONSTER_BUBBLE_HEIGHT = TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT;

/**
 * 字号 / 行高：比关卡编号（17）小一号。
 *
 * 它是「怪物顺口一句」，不该压过地块上的奖励数字与关卡编号；16 号一行装得下 8 个字。
 */
export const TERRITORY_MONSTER_BUBBLE_FONT_SIZE = 16;
export const TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT = 20;

/** 气泡下沿离「头顶」的空隙（地图像素）—— 太小会压住头顶的角，太大会读成两张皮。 */
export const TERRITORY_MONSTER_BUBBLE_GAP = 4;

/**
 * 头顶在「归一后身高」里的占比。
 *
 * 🔴 这里没有骨架包围盒可量（`spine` 的 `canvas` 不等于可见美术，见
 * `zcds/view/ZCSpineArtBounds` 的实测：canvas 1798 而 idle 首帧只占 772×980），
 * 领地视图也不该为了量一次头反拖战斗视图 ⇒ 用**比例**兜住：
 * 归一后整只怪占 `HEX_GRID_FACE_HEIGHT * 0.8`（72）的 canvas，可见美术一般只占其中的
 * 七八成 ⇒ 取 0.78 让气泡贴着头皮上方一点点。
 *
 * 真机上觉得「高了 / 低了」就只改这一个数：气泡落点、遮挡关系全跟着它走。
 */
export const TERRITORY_MONSTER_BUBBLE_HEAD_RATIO = 0.78;

/**
 * 气泡中心相对怪物节点的高度（地图像素）。
 *
 * `bodyHeight` = 归一后的身高（`HEX_GRID_FACE_HEIGHT * 0.8 * prefabSize`）——
 * 大体型怪的气泡要跟着往上抬，否则巨型怪会把气泡吞进胸腔。
 * 非法入参按 0 算（宁可贴地也不产出 NaN：`setPosition(NaN)` 会让节点整块消失且零报错）。
 */
export function territoryMonsterBubbleLift(bodyHeight: number): number {
    const height = Number.isFinite(bodyHeight) && bodyHeight > 0 ? bodyHeight : 0;
    return height * TERRITORY_MONSTER_BUBBLE_HEAD_RATIO
        + TERRITORY_MONSTER_BUBBLE_GAP
        + TERRITORY_MONSTER_BUBBLE_HEIGHT / 2;
}

/**
 * 按实测文本宽算气泡宽 —— 与装饰建筑说明气泡**同一把尺**（同一张底图 ⇒
 * 同一套左右留白与上下限），这里只是把口径钉在怪物这一侧，方便单测直接引用。
 */
export function territoryMonsterBubbleWidth(textWidth: number): number {
    return territoryDecorationBubbleWidth(textWidth);
}

/**
 * 「说多久、歇多久」（2026-12-03 二改口径：**不再是常驻**）。
 *
 * 需求原话：「播放 3 秒，间歇 12 秒」—— 一直挂着这句话会把地块上的奖励数字压住，
 * 玩家看两眼就够了，所以按「露 3 / 藏 12」的节奏循环，一轮 15 秒。
 *
 * 三个数一起改才是「改节奏」：只动 SHOW 会把周期一起改掉（见下面的 `CYCLE`）。
 */
export const TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS = 3;
export const TERRITORY_MONSTER_BUBBLE_HIDE_SECONDS = 12;
export const TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS =
    TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS + TERRITORY_MONSTER_BUBBLE_HIDE_SECONDS;

/**
 * 这一拍该不该露脸：一轮里**前 3 秒露、后 12 秒藏**，按 `elapsed` 取模循环。
 *
 * `elapsed` 是「这只怪出生到现在」的秒数（不是全局时钟）—— 每只怪各按自己的节奏说，
 * 同一屏几只怪才不会整整齐齐地一起闭嘴。非法 / 负数按 0 算 ⇒ 出生即露脸，
 * 宁可早一帧露面也不要因为 NaN 永远不显示。
 */
export function territoryMonsterBubbleVisible(elapsed: number): boolean {
    const seconds = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    return seconds % TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS < TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS;
}
