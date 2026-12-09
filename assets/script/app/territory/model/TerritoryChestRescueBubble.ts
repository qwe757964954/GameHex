import { HEX_GRID_CONTENT_LIFT } from '../../../core/hex/HexGridLayout';
import { TERRITORY_MONSTER_BOX_ART_SCALE } from './TerritoryMonsterBoxSpec';
import {
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT,
    territoryDecorationBubbleWidth,
} from './TerritoryLevelBubble';
import type { ITerritoryChestRescueRule } from './TerritoryChestRescueConfig';

/**
 * 救援宝箱头顶**常驻**的「救救我！」气泡（2026-12-08）。
 *
 * 需求原话：「宝箱上增加对话气泡 文案【救救我】，常驻，间歇抖动动画」——
 * 这一格是主线第一个宝箱，玩家得先知道「箱子里面有人」，点进去才有那场强制引导。
 *
 * 与巡逻野怪那只白气泡（`TerritoryMonsterBubble`）的三点不同，改之前先读：
 * ① **常驻**：怪那句是「露 3 秒 / 藏 12 秒」（怕压住地块数字），这一句必须一直在 ——
 *    它是这一格的**状态**（里面有人），不是顺口一句挑衅；
 * ② **间歇抖动**：时间轴仍走 `framework/ui/IdleShake`（晃 0.3s + 停 3s），
 *    幅度复用 `TERRITORY_CHEST_BUBBLE_SHAKE_PX`（体力气泡那颗 4px，同一档）；
 * ③ **救完就收**：片区通过（`isAreaPassed`）⇒ 气泡消失、主角站到箱子旁边
 *    （`TerritoryChestRescueHero`）。两件事同一拍判据，不会出现「人已经出来了还在喊救命」。
 *
 * 文案来自 `monsterBoxRescue.bubbleText`（表是唯一真源，别在这里写死"救救我"）：
 * 这一句是策划能改的台词，与 `TERRITORY_TEXTS` 里那些固定 UI 字不是一类。
 *
 * 零 `cc`：只有尺寸常量与纯函数，Node 单测直接跑；建节点全在
 * `view/TerritoryChestRescueBubbleView`。
 */

/** 这一拍该挂「救救我」气泡的一格。 */
export interface ITerritoryChestRescueBubble {
    readonly cellId: number;
    /** 表里的文案（已 trim，非空）。 */
    readonly text: string;
}

/** 气泡下沿离宝箱顶的空隙（地图像素）：太小会被宝箱的铁角戳进白框，太大读成两张皮。 */
export const TERRITORY_RESCUE_BUBBLE_GAP_PX = 6;

/**
 * 宝箱**可见半高**（地图像素）。
 *
 * 站点建筑按「可见宽归一」画：`TerritoryStationView.BUILDING_VISIBLE_WIDTH = 84`，
 * 巡逻宝箱再乘 `TERRITORY_MONSTER_BOX_ART_SCALE = 0.82` ⇒ 可见宽 ≈ 68.9；
 * 宝箱图接近方形（上下略有出格），半高取 34.5 —— 这是**估算**，不是量出来的包围盒
 * （视野里没有那张帧可量，也不该为了抬 30px 去拖一张图进来）。
 */
const CHEST_HALF_HEIGHT_PX = 84 * TERRITORY_MONSTER_BOX_ART_SCALE / 2;

/**
 * 气泡中心相对**格心**的高度（地图像素）。
 *
 * = 格面中心抬升（12.5） + 宝箱半高（34.5） + 空隙（6） + 气泡半高（22.5） ≈ 75.5。
 * 真机上觉得「压住宝箱了 / 飘太高」只改这一个数：落点、遮挡全跟着它走。
 */
export const TERRITORY_RESCUE_BUBBLE_LIFT_PX =
    HEX_GRID_CONTENT_LIFT + CHEST_HALF_HEIGHT_PX + TERRITORY_RESCUE_BUBBLE_GAP_PX
    + TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT / 2;

/** 按实测文本宽算气泡宽 —— 与野怪 / 装饰建筑说明气泡同一把尺（同一张底图）。 */
export function territoryRescueBubbleWidth(textWidth: number): number {
    return territoryDecorationBubbleWidth(textWidth);
}

/**
 * 当前这一拍该挂气泡的格子。
 *
 * 五条判据：
 * ① 表里配了文案（空串 = 这一格不要气泡，只播台词）；
 * ② **这一格已经露出来了**（`revealedCells`）—— 还没揭示的格压在云底下，
 *    在上面飘一句「救救我」就是提前泄底（用户 12-08：「关卡 1-1 还没有通过，救救我的提示就展示了」：
 *    387 的前置就是 1-1 那格 327，没通 ⇒ 387 还在云里 ⇒ 不该喊）；
 * ③ **这一格已经翻开**（花银币激活了巡逻野怪，`isCellUnlocked || isOwned`）——
 *    与 `buildTerritoryMonsterPatrols` 同一句判据：**野怪出现的那一拍气泡才出现**。
 *    披露（②）只是「云散了」，箱子还锁着、野怪还没上场的时候喊救命，玩家点上去只会
 *    看到一张解锁报价（用户 2026-12-08：「救救我的气泡提前展示了，应该是消耗了银币
 *    激活巡逻野怪后同步展示」）；
 * ④ 片区**还没通过** —— 救完就不喊了（与 `buildTerritoryChestRescueHeroes` 互为补集）；
 * ⑤ 只认救援表，不是「所有巡逻宝箱」：同组另外三格必须保持安静
 *    （用户 12-07 的错象就是四格宝箱一起变成特殊格）。
 *
 * `revealedCells` 传空 / 缺省 ⇒ 一颗都不建：老夹具没带这份集合时宁可少画，
 * 也不能反过来把没露的格提前喊出来（那是这条 bug 的方向）。
 *
 * 纯函数：只读表与进度查询，不碰节点 / 资源。用 `includes` 而不是 `new Set(...)`：
 * 本函数跑在渲染热路径上，而救援表整章只有 1 行，建表比重扫几十格的数组更贵。
 */
export function buildTerritoryChestRescueBubbles(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
    progress: {
        isAreaPassed(cellId: number): boolean;
        /** 服务端确认已解锁（花银币翻开过这一格）。 */
        isCellUnlocked(cellId: number): boolean;
        /** 已被玩家占领（老存档 / 免费格走这条）。 */
        isOwned(cellId: number): boolean;
    },
    revealedCells?: readonly number[] | null,
): readonly ITerritoryChestRescueBubble[] {
    if (!rules || rules.size === 0) return [];
    if (!revealedCells || revealedCells.length === 0) return [];
    const bubbles: ITerritoryChestRescueBubble[] = [];
    for (const [cellId, rule] of rules) {
        const text = typeof rule.bubbleText === 'string' ? rule.bubbleText.trim() : '';
        if (!text) continue;
        if (!revealedCells.includes(cellId)) continue;
        if (!progress.isCellUnlocked(cellId) && !progress.isOwned(cellId)) continue;
        if (progress.isAreaPassed(cellId)) continue;
        bubbles.push(Object.freeze({ cellId, text }));
    }
    // 表的 `Map` 插入序就是行序；再按格号排一次，夹具 / 导入顺序变化不会让视图反复重建。
    bubbles.sort((a, b) => a.cellId - b.cellId);
    return bubbles;
}
