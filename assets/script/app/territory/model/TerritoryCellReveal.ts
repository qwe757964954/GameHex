import { hexGridNeighborIds } from '../../../core/hex/HexGridLayout';
import type { TerritoryMapConfig } from './TerritoryMapConfig';
import type { TerritoryProgress } from './TerritoryProgress';

/**
 * 已开启格、前置满足的非随机站点，以及紧邻的随机候选格；其余格子保持未知。
 *
 * 非随机站点以「前置满足」为显示门槛，不要求与已开格相邻；无前置站点与随机候选格
 * 仍按相邻揭示。前置判据统一走 {@link TerritoryProgress.isPrerequisiteComplete}，
 * 与点击拦截同源。只揭示有内容的格，空格留在云里。
 *
 * 🔴 「前沿」只由**已经推进到位**的格长出：花银币解锁的战斗格（关卡 / 首领 / 异步 PVP）
 * 在**通关之前**不推进前沿（`isCellAwaitingBattle`）—— 银币买的是"能进去打"，
 * 体力打完不一定过；没过就把后面的地块与云放出来，玩家会先看到"通过后才该出现的东西"。
 * 宝箱 / 随机格解锁即算推进。**巡逻宝箱带战斗**（`battleId` → 巡逻关）：它自己解锁就露出、
 * 邻格照常随前沿走，但把**它当前置的那些格**算「完成」得等这片打赢（`isPrerequisiteComplete`
 * 的巡逻特例）—— 否则买下 1-1 组的一格，1-3 组四格当场从云里冒出来（用户 12-14）。
 *
 * `previewCells` 是独立的提前披露通道，无条件并入，不改变解锁与扣费逻辑。
 */
export function territoryRevealedCells(
    map: TerritoryMapConfig,
    progress: TerritoryProgress,
    /** 提前披露的格（见 `model/TerritoryPreview`）。缺省 = 不披露任何额外格。 */
    previewCells: readonly number[] = [],
): number[] {
    const opened = new Set(progress.ownedCells.concat(progress.unlockedCells));
    const frontier = new Set<number>();
    for (const cellId of opened) {
        // 🔴 只花了银币、这一关还没打过的战斗格**不许推进前沿**（用户 12-14）：
        //    「只是处于激活阶段不展示…… 当前置的地块是关卡，消耗了体力不一定通过，
        //     所以要等到通过、回到领地界面，再播后续的地块生成和云层消散」。
        // 它自己仍然揭出来（要能点进去开战），但 **后续** 的地块与云得等通关那一拍。
        // 宝箱 / 巡逻 / 随机格不带战斗 ⇒ `isCellAwaitingBattle` 假 ⇒ 照旧即时推进。
        if (progress.isCellAwaitingBattle(cellId)) continue;
        for (const neighbor of hexGridNeighborIds(cellId, map.rows, map.columns)) {
            frontier.add(neighbor);
        }
    }
    const revealed = new Set<number>(opened);
    for (const site of map.sites) {
        const required = site.unlock.requiredCells;
        if (required.length > 0) {
            let allComplete = true;
            for (let i = 0; i < required.length; i++) {
                if (!progress.isPrerequisiteComplete(required[i])) {
                    allComplete = false;
                    break;
                }
            }
            if (allComplete) revealed.add(site.cellId);
        } else if (frontier.has(site.cellId)) {
            revealed.add(site.cellId);
        }
    }
    for (const cellId of map.randomSites?.candidateCells ?? []) {
        if (frontier.has(cellId)) revealed.add(cellId);
    }
    // 提前披露通道：无条件并入，不看前置。
    for (const cellId of previewCells) revealed.add(cellId);
    return Array.from(revealed).sort((a, b) => a - b);
}
