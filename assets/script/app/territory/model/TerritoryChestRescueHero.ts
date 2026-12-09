import type { ITerritoryChestRescueRule } from './TerritoryChestRescueConfig';

/**
 * 巡逻宝箱「救援主角」在地图上的常驻形象。
 *
 * 需求（2026-12-07）：「通过后主角形象在地图上永久保留，就在宝箱旁边播放呼吸动画，
 * 在宝箱的上层」。所以这份数据只有两个字段 —— **哪一格**、**站哪张卡的形象**；
 * 具体长什么样、多大、什么层级全交给 `view/TerritoryChestRescueHeroView`。
 *
 * 三条口径（改之前先读）：
 * ① **只认救援格**：真源是 `monsterBoxRescue` 的 `cellId`（第 1 章只有 387 那一格），
 *    不是「所有巡逻宝箱」也不是 `battleId === 1001` 的四格 —— 后者会把主角站到同组的
 *    另外三格上（用户 12-07 明确「只要第一个巡逻宝箱特殊处理」）；
 * ② **通过之后才出现**：与编号气泡 / 绿块 / BOSS 让位同一份片区口径（`isAreaPassed`），
 *    避免「箱盖还盖着、主角已经站外面」；
 * ③ **`heroCardId <= 0` 不站人**：表里只配了气泡与台词时，这一格照旧只有宝箱。
 *
 * 另外这里挂一条**纯曲线**：开箱那一下「从宝箱里跳出来」的缩放（{@link territoryRescueHeroPopScale}）。
 * 它只在「刚救出来」那一拍播一次（由页面在开箱交棒时点名），之后就是常驻待机。
 */
export interface ITerritoryChestRescueHero {
    readonly cellId: number;
    /** `pvpCard.id`（如 1001 = 主角铁拳），由加载器换成 `unitPrefabPath` 的 prefab。 */
    readonly cardId: number;
}

/**
 * 「从宝箱里跳出来」的时长（秒）。
 *
 * 0.46 是量出来的手感：开箱表演收尾到奖励弹窗之间本来就有 100ms 缓冲，
 * 再长（>0.6s）会读成「主角卡住了」；再短（<0.3s）看不清是弹出来的。
 */
export const TERRITORY_RESCUE_HERO_POP_SECONDS = 0.46;

/** 弹出时冲过的最高倍数（1.15 ⇒ 冒出一点点再回落，读作「蹦出来」而不是「淡入放大」）。 */
export const TERRITORY_RESCUE_HERO_POP_OVERSHOOT = 1.15;

/** 上升段占整段的比例：0~62% 用来长到 1.15，剩下 38% 回落并收住。 */
const RESCUE_HERO_POP_RISE_RATIO = 0.62;

/**
 * 弹出曲线：`0 → 1.15 → 1`，返回**缩放系数**（乘在「格子归一 × 策划体型」的基准上）。
 *
 * 三个端点必须精确：`t=0` 给 0（先缩没，再从箱子里长出来）、`t=RISE` 给 1.15、
 * `t>=时长` 恒 1（收尾不留 1.0000001 的尾巴，否则节点的 scale 永远停在"差一点")。
 *
 * 入参非法（NaN / 负数）按 0 处理 —— 与 `uiIdleShakeFactor` 同一条口径：
 * `setScale(NaN)` 会让节点整块消失且控制台零报错。
 */
export function territoryRescueHeroPopScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    if (elapsed >= TERRITORY_RESCUE_HERO_POP_SECONDS) return 1;
    const t = elapsed / TERRITORY_RESCUE_HERO_POP_SECONDS;
    if (t < RESCUE_HERO_POP_RISE_RATIO) {
        // 起手快、收尾慢（easeOutQuad）：箱子一开就冲出来，别做匀速。
        const k = t / RESCUE_HERO_POP_RISE_RATIO;
        return TERRITORY_RESCUE_HERO_POP_OVERSHOOT * (1 - (1 - k) * (1 - k));
    }
    // 回落用 smoothstep：两端斜率为 0，接上「起手快」与「静止站定」都不打顿。
    const k = (t - RESCUE_HERO_POP_RISE_RATIO) / (1 - RESCUE_HERO_POP_RISE_RATIO);
    return TERRITORY_RESCUE_HERO_POP_OVERSHOOT
        + (1 - TERRITORY_RESCUE_HERO_POP_OVERSHOOT) * k * k * (3 - 2 * k);
}

/**
 * 当前这一拍该站在地图上的救援主角。
 *
 * 纯函数：只读救援表与进度查询，不碰节点 / 资源 —— prefab 是否存在由视图侧再判一次
 * （`input.art.heroPrefabs`），两处同一个「有没有这张卡的 prefab」判据，
 * 避免「表配了、资源没到 ⇒ 每帧 warn」。
 */
export function buildTerritoryChestRescueHeroes(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
    progress: { isAreaPassed(cellId: number): boolean },
): readonly ITerritoryChestRescueHero[] {
    if (!rules || rules.size === 0) return [];
    const heroes: ITerritoryChestRescueHero[] = [];
    for (const [cellId, rule] of rules) {
        if (!(rule.heroCardId > 0)) continue;
        if (!progress.isAreaPassed(cellId)) continue;
        heroes.push(Object.freeze({ cellId, cardId: rule.heroCardId }));
    }
    // 表的 `Map` 插入序就是行序；这里再按格号排一次，夹具/导入顺序变化不会让视图反复重建。
    heroes.sort((a, b) => a.cellId - b.cellId);
    return heroes;
}
