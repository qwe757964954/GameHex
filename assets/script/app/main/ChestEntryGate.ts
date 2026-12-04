/**
 * 主界面「按 open 表解锁」的入口闸门与入口弹出采样。
 *
 * 701 战斗掉落宝箱：`territoryLevel`（据点通关）→ `resolveChestEntryGate`；
 * 702 快速寻敌：`territoryLevelActivated`（据点激活）→ `QuickFindGate`。
 * 通用部分（按 refId 捞行 + `MainEntranceVisible` 判可见）在 {@link resolveOpenRowGate}。
 *
 * 条件类型必须是 `territoryLevel` 而非 `battleLevel`：pvp 据点通关服务端不写 `CmdBattleLevel`，
 * 用 `battleLevel` 配 20001 会永远锁死。`refId` 用策划表已有的 701、`belond = 0`（只作条件载体）；
 * 另开行会在重新导表时被冲掉，代码随即静默变成「入口永不显示」。
 *
 * 改表要改到运行时真正读的那一份：`open` 属于合并表成员，只从 `assets/remoteRef/refSmallAll.json`
 * 读取，同目录 `open.json` 是死文件。链路：Excel → `doc/塔防数据配置/json/client/open.json`
 * → `tools/ref/ref_compress_json.py` → `assets/remoteRef/refSmallAll.json`，少一步等于白改。
 *
 * 表缺行 / 整张表读失败一律按未解锁处理，但用 `rowMissing` 单独报出来，避免与「条件没满足」混淆。
 */

import {
    evaluateEntranceCondition,
    indexOpenRowsByRefId,
    isEntranceRowVisible,
} from './MainEntranceVisible';
import type { EntrancePlayerState, EntranceVisibleRow } from './MainEntranceVisible';
import { easing } from 'cc';
import { clamp01Finite } from '../../core/math/Scalar';


/** 「战斗掉落宝箱」在 open 表的行（策划 701，belond = 0，纯条件载体）。 */
export const CHEST_ENTRY_OPEN_REF_ID = 701;

/** 「生成」缩放动画时长（秒）。0.34s ≈ 地块 / 宝箱出场的量级，再长就挡底部操作了。 */
export const CHEST_ENTRY_POP_SECONDS = 0.34;

/** 生成动画的峰值缩放（`0 → 1.15 → 1`），与领地宝箱 `TERRITORY_CHEST_POP_OVERSHOOT` 同一个数。 */
export const CHEST_ENTRY_POP_OVERSHOOT = 1.15;

/**
 * 上升段占比：前 65% 长到峰值，余下 35% 落回 1；与 `TerritoryChestAnimation.springPop` 同曲线，
 * 两处手感要一致，改一处记得同步另一处。
 */
const POP_RISE_PORTION = 0.65;

/**
 * 入口 icon「有可开启宝箱」时的**常驻摇晃幅度**（角度，单边）。
 *
 * 需求 2026-12-03：「当战斗掉落宝箱有可打开（不是可解锁）的宝箱时，宝箱播放抖动动画，
 * 间歇停止 3s」。时间轴在 `framework/ui/IdleShake`（晃 0.3s + 停 3s 无限循环），这里只定摆多大。
 *
 * 🔴 走**角度**通道，不是位移 / 缩放：HUD 入场（`MainHudIntroPlayer`）逐帧写这个节点的
 * `position`，`startChestEntryPop` 与落地受击（`chestDropHitScale`）写 `scale` ——
 * 再挤进任何一条都会互相覆盖（表现为「入场那一秒抖得乱七八糟」）。`angle` 三条都不碰。
 */
export const CHEST_ENTRY_IDLE_SHAKE_DEG = 5;


/** 「某 refId 的 open 行开没开」（701 / 702 共用）；rowMissing 与「条件没过」必须分开报。 */
export interface EntranceRowGate {
    /** 入口该不该显示。 */
    readonly unlocked: boolean;
    /** 表里根本没有这个 `refId` 那一行（或整张表没拿到）。 */
    readonly rowMissing: boolean;
}

/** @deprecated 用 {@link EntranceRowGate}；保留别名只为不动既有的 701 调用点与用例。 */
export type ChestEntryGate = EntranceRowGate;

/** 从 `open` 全表里按 `refId` 捞一行；没有返回 `null`。 */
export function findOpenRowByRefId(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    refId: number,
): EntranceVisibleRow | null {
    for (const row of openRows ?? []) {
        if (row && Number(row.refId) === refId) return row;
    }
    return null;
}

/**
 * 按 `refId` 取行、用 `MainEntranceVisible` 判可见 —— 不认具体关卡号。
 * `openRows` 传 `open` 全表：`preResId` 前置链要顺着全表往上找条件。
 */
export function resolveOpenRowGate(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
    refId: number,
): EntranceRowGate {
    const row = findOpenRowByRefId(openRows, refId);
    if (!row) return { unlocked: false, rowMissing: true };
    return { unlocked: isEntranceRowVisible(row, indexOpenRowsByRefId(openRows ?? []), state), rowMissing: false };
}

/** 从 `open` 全表里捞「战斗宝箱」那一行；没有返回 `null`。 */
export function findChestEntryRow(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
): EntranceVisibleRow | null {
    return findOpenRowByRefId(openRows, CHEST_ENTRY_OPEN_REF_ID);
}

/** 战斗宝箱入口现在开没开；`openRows` 传 `open` 全表（`preResId` 前置链需要）。 */
export function resolveChestEntryGate(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): ChestEntryGate {
    const gate = resolveOpenRowGate(openRows, state, CHEST_ENTRY_OPEN_REF_ID);
    if (!gate.rowMissing) return gate;
    // 文案别写 `open.json`：运行时只认 `refSmallAll.json` 的 open 块，同目录 open.json 是死文件。
    console.warn(
        `[ChestEntryGate] open 表里找不到 refId=${CHEST_ENTRY_OPEN_REF_ID} 的战斗宝箱行，入口先不显示`
        + '（运行时读 assets/remoteRef/refSmallAll.json 的 open 块，改同目录 open.json 无效；'
        + 'SVN 合并后常被冲回旧版，重跑 tmp/restore_open701_refsmallall.py 恢复）',
    );
    return gate;
}

/** 排障快照：把 701 行的每条条件单独判一遍；关卡号从表里读，不写死。 */
export interface ChestEntryConditionReport {
    readonly type: string;
    /** `battleLevel` 的关卡号 / `roleLevel` 的阈值，取表里那个参数。 */
    readonly resId: number | null;
    readonly verdict: 'pass' | 'fail' | 'skip';
}

export function inspectChestEntryConditions(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): ChestEntryConditionReport[] {
    const row = findChestEntryRow(openRows);
    if (!row) return [];
    return (row.visibleCondition ?? []).map((condition) => ({
        type: String(condition?.type ?? ''),
        resId: typeof condition?.param?.resId === 'number' ? condition.param.resId : null,
        verdict: evaluateEntranceCondition(condition, state),
    }));
}

/** 只要「开没开」这一个布尔时的简写。 */
export function isChestEntryUnlocked(
    openRows: readonly EntranceVisibleRow[] | null | undefined,
    state: EntrancePlayerState,
): boolean {
    return resolveChestEntryGate(openRows, state).unlocked;
}

/**
 * 这条 `fail` 是「暂时不过」还是「真没过」。
 *
 * 领地快照未到时 `stageByCell` 是**空表**（不是 `null`），`territoryLevel` 必然 fail，但那只是「还没数据」。
 * 约定：有 `territoryLevel` / `territoryLevelActivated` 条件且快照没到位 ⇒ 整条诊断按「暂缓」，
 * 不打 warn（领地渲染完会再判），只留一条 log 说明还在等。
 */
export function isChestEntryVerdictProvisional(
    reports: readonly ChestEntryConditionReport[],
    territorySnapshotReady: boolean,
): boolean {
    if (territorySnapshotReady) return false;
    // 两种「据点」条件都靠领地快照，快照没到时的 fail 一律是「还没数据」。
    return reports.some((report) => report.type === 'territoryLevel' || report.type === 'territoryLevelActivated');
}

// ============================================================
// 领地据点：「这一关通没通 / 激活没激活」都要跨章节算
// ============================================================

/**
 * 两条据点口径共用的一半：当前章的「格子 → 关卡」映射。
 * 用结构类型共享入口检查，避免依赖具体领域对象。
 */
export interface TerritoryStageView {
    /** 当前章的「格子 → 关卡」映射；`null` = 快照还没到（注意空 Map 也是「没到」）。 */
    readonly stageByCell: ReadonlyMap<number, { readonly levelId: number }> | null;
}

/** 判「领地这一关通没通」要的快照（701 战斗宝箱用）。 */
export interface ChestEntryTerritoryView extends TerritoryStageView {
    /** 领地进度：这一格（所在区域）通了没有。 */
    readonly isAreaPassed: ((cellId: number) => boolean) | null;
}

/**
 * 判「据点激活」要的快照（702 快速寻敌用）。
 * `isCellActivated`（花银币解锁 / 已占领 / 通关）与 `isAreaPassed`（只认已占领）是两个口径，别互相顶替。
 */
export interface TerritoryActivationView extends TerritoryStageView {
    /** 领地进度：这一格**激活**了没有（`isCellUnlocked || isOwned || isAreaPassed`）。 */
    readonly isCellActivated: ((cellId: number) => boolean) | null;
}

/** 当前章里属于 `levelId` 的格子（一片战斗区域常常横跨好几格）。 */
export function territoryLevelCellsInChapter(
    view: TerritoryStageView,
    levelId: number,
): number[] {
    const stageByCell = view.stageByCell;
    if (!stageByCell) return [];
    const cells: number[] = [];
    for (const [cellId, stage] of stageByCell) {
        if (stage.levelId === levelId) cells.push(cellId);
    }
    return cells;
}

/**
 * 当前章已通关的关卡号（去重）：`MainPage` 在领地渲染时整批记进账号成就，
 * 让 {@link isTerritoryLevelPassedInTerritory} 保持纯函数。
 */
export function passedTerritoryLevelIds(view: ChestEntryTerritoryView): number[] {
    const stageByCell = view.stageByCell;
    const isAreaPassed = view.isAreaPassed;
    if (!stageByCell || !isAreaPassed) return [];
    const passed = new Set<number>();
    for (const [cellId, stage] of stageByCell) {
        if (!passed.has(stage.levelId) && isAreaPassed(cellId)) passed.add(stage.levelId);
    }
    return Array.from(passed);
}

/**
 * 据点关卡（`levelInfo.levelId`）通没通 —— **跨章节**判。
 *
 * `levelInfo.levelChapter` 决定关卡归属哪一章：20001 属第 1 章，第 2 章不含它，只看当前章
 * `stageByCell` 会在切章后判成 false（入口消失）。所以通关按账号级一次性成就处理：
 * `archived`（`TerritorySaveStore.loadPassedLevels`）命中即算过；未命中再看当前章快照
 * （首次通关那一刻只有快照知道，落盘由 `MainPage` 用 {@link passedTerritoryLevelIds} 批量做）。
 */
export function isTerritoryLevelPassedInTerritory(
    levelId: number,
    view: ChestEntryTerritoryView,
    archived: { has(levelId: number): boolean } | null = null,
): boolean {
    if (archived?.has(levelId)) return true;
    const isAreaPassed = view.isAreaPassed;
    if (!isAreaPassed) return false;
    for (const cellId of territoryLevelCellsInChapter(view, levelId)) {
        if (isAreaPassed(cellId)) return true;
    }
    return false;
}

/**
 * 当前章已激活的关卡号（去重），与 {@link passedTerritoryLevelIds} 一一对应，判据换成「激活」。
 */
export function activatedTerritoryLevelIds(view: TerritoryActivationView): number[] {
    const stageByCell = view.stageByCell;
    const isCellActivated = view.isCellActivated;
    if (!stageByCell || !isCellActivated) return [];
    const activated = new Set<number>();
    for (const [cellId, stage] of stageByCell) {
        if (!activated.has(stage.levelId) && isCellActivated(cellId)) activated.add(stage.levelId);
    }
    return Array.from(activated);
}

/**
 * 据点关卡（`levelInfo.levelId`）**激活**了没有 —— 与 {@link isTerritoryLevelPassedInTerritory} 同一套
 * 跨章逻辑，只把判据从「通关」换成「激活」。
 *
 * · 激活 ≠ 通关：花银币解锁那一格就算（`isCellUnlocked || isOwned || isAreaPassed`）。用通关会晚一整场战斗。
 * · 常驻：`archived`（`TerritorySaveStore.loadActivatedLevels`）先于当前章快照，否则切到第 2 章功能就消失。
 */
export function isTerritoryLevelActivatedInTerritory(
    levelId: number,
    view: TerritoryActivationView,
    archived: { has(levelId: number): boolean } | null = null,
): boolean {
    if (archived?.has(levelId)) return true;
    const isCellActivated = view.isCellActivated;
    if (!isCellActivated) return false;
    for (const cellId of territoryLevelCellsInChapter(view, levelId)) {
        if (isCellActivated(cellId)) return true;
    }
    return false;
}

// ============================================================
// 生成动画
// ============================================================

/** 生成缩放：<0 → 0（藏起），播完 → 1；中间 0 → 1.15 → 1，线性看着像被拉大。 */
export function chestEntryPopScale(elapsedSeconds: number): number {
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return 0;
    if (elapsedSeconds >= CHEST_ENTRY_POP_SECONDS) return 1;
    const p = elapsedSeconds / CHEST_ENTRY_POP_SECONDS;
    if (p < POP_RISE_PORTION) return CHEST_ENTRY_POP_OVERSHOOT * easing.cubicOut(clamp01Finite(p / POP_RISE_PORTION));
    const fall = (p - POP_RISE_PORTION) / (1 - POP_RISE_PORTION);
    return CHEST_ENTRY_POP_OVERSHOOT + (1 - CHEST_ENTRY_POP_OVERSHOOT) * easing.cubicOut(clamp01Finite(fall));
}
