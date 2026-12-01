import type { TerritorySite } from './TerritoryMapConfig';
import { isTerritoryChestSite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';

/**
 * 宝箱的提示气泡与「还没点我」跳动规则（纯函数采样）。
 *
 * 气泡只在「已解锁且未领取」时出现；同屏只展示解锁序号最大的一个宝箱。
 * 点击被宝箱前置挡住的格子时，对应宝箱原地跳动 1.5s，并隐藏气泡。
 *
 * 宝箱口径 = `fixedResource` + `patrolChest`（见 `isTerritoryChestSite`）：
 * 巡逻宝箱的领奖与固定据点同一条两步式，提示气泡与跳动一并适用。
 */

/** 气泡/跳动需要的最小进度视图。 */

/** 气泡/跳动的最小进度视图。 */
export interface ITerritoryChestHintProgress {
    isCellUnlocked(cellId: number): boolean;
    isOwned(cellId: number): boolean;
}

/**
 * 宝箱的解锁序号。
 *
 * 宝箱 id 形如 `fixedResource_<N>` / `patrolChest_<N>`，N 即编辑器建点顺序。取不到序号时退回
 * `cellId`，保证排序不依赖输入遍历顺序。
 */
export function territoryChestUnlockId(site: TerritorySite): number {
    const matched = /^(?:fixedResource|patrolChest)_(\d+)$/.exec(String(site.id));
    if (matched) return Number(matched[1]);
    const trailing = /(\d+)\s*$/.exec(String(site.id));
    return trailing ? Number(trailing[1]) : site.cellId;
}

/**
 * 宝箱提示气泡展示条件：普通宝箱（fixedResource）、已解锁且尚未领取。
 * 巡逻宝箱（patrolChest）后续为战斗，不展示体力气泡；按单格状态判定，不作区域扩散。
 */
export function territoryChestShowsHint(site: TerritorySite, progress: ITerritoryChestHintProgress): boolean {
    if (site.type !== TERRITORY_SITE_TYPE.fixedResource) return false;
    return progress.isCellUnlocked(site.cellId) && !progress.isOwned(site.cellId);
}

/**
 * 同屏唯一的气泡挂在哪个宝箱上：已露出且满足提示条件里解锁序号最大的一个。
 * 没有候选返回 `null`。同序号时取 `cellId` 较小者，保证结果可重复。
 */
export function territoryChestHintCell(
    sites: readonly TerritorySite[],
    progress: ITerritoryChestHintProgress,
    revealedCells: readonly number[],
): number | null {
    const revealed = new Set(revealedCells);
    let best: { cellId: number; unlockId: number } | null = null;
    for (const site of sites) {
        if (!revealed.has(site.cellId)) continue;
        if (!territoryChestShowsHint(site, progress)) continue;
        const unlockId = territoryChestUnlockId(site);
        if (!best || unlockId > best.unlockId || (unlockId === best.unlockId && site.cellId < best.cellId)) {
            best = { cellId: site.cellId, unlockId };
        }
    }
    return best ? best.cellId : null;
}

/**
 * 点某一格时该跳哪只宝箱：这一格的前置格里还没领取的宝箱。
 *
 * 前置格可能落在宝箱的 `footprint` 而不是 `cellId`，两种命中都收；多个时取解锁序号
 * 最大的那只。返回 `null` 表示这一格不阻塞在宝箱上。
 *
 * 🔴 优先**已激活未领取**（`isCellUnlocked && !isOwned`）的那一只 —— 那才是玩家现在
 * 真能点开、点开就能放行的那一格（用户 2026-11-30：「只有**对应的**前置宝箱会跳动」）。
 * 全都还没激活时退回"任一前置宝箱"（至少给个方向），一只都没有才返回 `null`。
 */
export function territoryPrerequisiteChestCell(
    site: TerritorySite,
    sites: readonly TerritorySite[],
    progress: ITerritoryChestHintProgress,
): number | null {
    const required = site.unlock.requiredCells;
    if (!required.length) return null;

    const claimed = new Map<number, number>();   // cellId → unlockId
    const fallback = new Map<number, number>();
    for (const cell of required) {
        // 判据落在前置格上：这一步卡住的是前置格本身。
        if (progress.isOwned(cell)) continue;
        let chest: TerritorySite | null = null;
        for (let i = 0; i < sites.length; i++) {
            const candidate = sites[i];
            if (isTerritoryChestSite(candidate) && (candidate.cellId === cell || candidate.footprint.includes(cell))) {
                chest = candidate;
                break;
            }
        }
        if (!chest) continue;
        const unlockId = territoryChestUnlockId(chest);
        const claimable = progress.isCellUnlocked(chest.cellId) && !progress.isOwned(chest.cellId);
        (claimable ? claimed : fallback).set(chest.cellId, unlockId);
    }

    const pool = claimed.size > 0 ? claimed : fallback;
    let best: { cellId: number; unlockId: number } | null = null;
    for (const [cellId, unlockId] of pool) {
        if (!best || unlockId > best.unlockId || (unlockId === best.unlockId && cellId < best.cellId)) {
            best = { cellId, unlockId };
        }
    }
    return best ? best.cellId : null;
}

/** 跳动总时长（秒）。 */
export const TERRITORY_CHEST_HINT_SECONDS = 1.5;
/** 1.5s 里跳 3 下。 */
export const TERRITORY_CHEST_HINT_HOPS = 3;
/** 第一跳的抬起高度（地图像素），后续按 1 / 0.75 / 0.5 递减。 */
export const TERRITORY_CHEST_HINT_HEIGHT = 14;
/** 每一跳的衰减系数。 */
export const TERRITORY_CHEST_HINT_HOP_DECAY = 0.25;

/**
 * 跳动曲线：`elapsed` 秒时宝箱相对原位的纵向偏移（正数向上）。
 *
 * 每跳为半正弦，起跳与落地都归零，幅度逐跳衰减。非法入参返回 0，
 * 避免把 NaN 写进节点坐标。
 */
export function territoryChestHintBounceOffset(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_CHEST_HINT_SECONDS) return 0;
    const hopSeconds = TERRITORY_CHEST_HINT_SECONDS / TERRITORY_CHEST_HINT_HOPS;
    const index = Math.floor(elapsed / hopSeconds);
    const phase = (elapsed - index * hopSeconds) / hopSeconds;
    const decay = Math.max(0, 1 - index * TERRITORY_CHEST_HINT_HOP_DECAY);
    // `easing.sineOut(x) = sin(x·π/2)` ⇒ `sineOut(2·phase) = sin(phase·π)`：
    // 一跳就是一个完整的半正弦（0 → 1 → 0）。这里自己写，是因为本文件是 **model**，
    // 不许 import `cc`（一 import，所有直连本模块的 node 用例都会 `Cannot find module 'cc'`）。
    return TERRITORY_CHEST_HINT_HEIGHT * Math.sin(phase * Math.PI) * decay;
}
