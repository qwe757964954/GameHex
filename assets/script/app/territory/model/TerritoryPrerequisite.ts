import { TERRITORY_TEXTS } from '../application/TerritoryTexts';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import { type TerritorySite, TERRITORY_SITE_TYPE, isTerritoryChestSite } from './TerritoryMapConfig';
import { territoryLevelBubbleText } from './TerritoryLevelBubble';

/**
 * 前置未满足时的提示文案（纯函数，零 cc）。
 *
 * 关卡格提示关卡名，格式与气泡一致；固定资源宝箱提示「前置宝箱未打开」；
 * 巡逻宝箱用表里的标题点名（`通过 怪物宝箱1-1 解锁`，2026-12-09）。
 * 只报配置顺序里的第一个能命名的前置，避免 toast 过长。
 */

/**
 * 巡逻宝箱组 id（= 站点 `battleId`）→ 表里的标题（`monsterBox.monsterBoxName`）。
 *
 * 查不到 ⇒ 叫不出名字，退回「前置宝箱未打开」。空标题由调用侧过滤（只塞非空值）。
 */
export type TerritoryPatrolChestNames = ReadonlyMap<number, string>;

const EMPTY_PATROL_NAMES: TerritoryPatrolChestNames = new Map();

/** 一个未满足前置格的画像。 */
export interface ITerritoryPrerequisiteBlocker {
    readonly cellId: number;
    /** 这一格是不是宝箱（`fixedResource` / `patrolChest`）。 */
    readonly isChest: boolean;
    /** 这一格的气泡文案（`1-1` / `PVP`）；`undefined` = 没有编号可说（普通地块 / 装饰）。 */
    readonly label: string | undefined;
    /** 巡逻宝箱的标题（`怪物宝箱1-1`）；`undefined` = 不是巡逻宝箱 / 表里没配。 */
    readonly chestName?: string;
}

/**
 * 宝箱前置那一句：巡逻宝箱有名就点名，其余（固定资源宝箱 / 没配名字）用通用那句。
 *
 * 🔴 只有 `patrolChest` 才查名字：固定资源宝箱在表里没有标题列，混用会拼出「通过  解锁」。
 */
function chestBlockerText(blocker: Pick<ITerritoryPrerequisiteBlocker, 'chestName'>): string {
    return blocker.chestName ? TERRITORY_TEXTS.prerequisitePatrolLocked(blocker.chestName)
        : TERRITORY_TEXTS.prerequisiteChestLocked;
}

/**
 * 拼成一句提示，只看第一个能命名的前置。
 *
 * 返回空串表示一个都叫不出名字，调用方退回通用文案。
 */
export function territoryPrerequisiteBlockText(
    blockers: readonly ITerritoryPrerequisiteBlocker[],
): string {
    for (const blocker of blockers) {
        if (blocker.isChest) return chestBlockerText(blocker);
        if (blocker.label) return TERRITORY_TEXTS.prerequisiteStageLocked(blocker.label);
    }
    return '';
}

/** 回一个未满足前置格的画像；`footprint` 里命中的站点也算它自己的格。 */
function blockerProfileOf(
    cellId: number,
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    patrolNames: TerritoryPatrolChestNames,
): ITerritoryPrerequisiteBlocker {
    let site: TerritorySite | null = null;
    for (let j = 0; j < sites.length; j++) {
        if (sites[j].footprint.includes(cellId)) {
            site = sites[j];
            break;
        }
    }
    // 关卡绑定挂在**站点**格上；前置格可能是同一站点的另一格（`footprint`），两级都查。
    const stage = stageByCell.get(cellId)
        ?? (site ? stageByCell.get(site.cellId) : undefined);
    // 标题按**组 id**查（`site.battleId` = `monsterBox.monsterBoxId`），不是按格子号。
    const chestName = site && site.type === TERRITORY_SITE_TYPE.PatrolChest && site.battleId !== undefined
        ? patrolNames.get(site.battleId)
        : undefined;
    return {
        cellId,
        isChest: !!site && isTerritoryChestSite(site),
        label: territoryLevelBubbleText(site, stage),
        chestName,
    };
}

/**
 * 点击被前置挡住时，**镜头与抖动该指的那一格**（与上面那句提示同源）。
 *
 * 需求原话（2026-12-07）：
 *
 * > 点击地块提示前置地块未解锁时，镜头移动到对应的地块，并将其居中；
 * > 播放对应的宝箱抖动动画或地块抖动动画
 *
 * 两个返回值各管一件事，缺一个就会「文案说 A、镜头飞到 B」：
 *
 * | 字段 | 谁用 | 用途 |
 * | :-- | :-- | :-- |
 * | `cellId` | 页面 | `scrollToCell` 把它居中 |
 * | `isChest` | 视图 | 决定抖哪种：宝箱原地跳 / 地块整块抖 |
 * | `text` | 模型 | 就是原来那句话，`territoryPrerequisiteText` 直接取这里 |
 *
 * 选法与 {@link territoryPrerequisiteBlockText} **逐条相同**：按配置书写顺序走，
 * 遇到第一个能命名的（宝箱或有关卡编号）就返回；都叫不出名字时退回第一格
 * —— 至少给玩家一个方向（文案此时是通用那句）。
 */
export interface ITerritoryPrerequisiteFocus {
    readonly cellId: number;
    /** 前置格是宝箱 ⇒ 抖宝箱（原地跳）；否则抖地块（整块位移）。 */
    readonly isChest: boolean;
    /** 该格的提示文案；`''` = 叫不出名字（调用方退回通用文案）。 */
    readonly text: string;
}

/** 这一格最终要显示的那句提示；宝箱分支按名字走两种口径。 */
function focusTextOf(profile: ITerritoryPrerequisiteBlocker): string {
    if (profile.isChest) return chestBlockerText(profile);
    return profile.label ? TERRITORY_TEXTS.prerequisiteStageLocked(profile.label) : '';
}

export function territoryPrerequisiteFocus(
    blockerCellIds: readonly number[],
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    patrolNames: TerritoryPatrolChestNames = EMPTY_PATROL_NAMES,
): ITerritoryPrerequisiteFocus | null {
    let first: ITerritoryPrerequisiteFocus | null = null;
    for (let i = 0; i < blockerCellIds.length; i++) {
        const profile = blockerProfileOf(blockerCellIds[i], sites, stageByCell, patrolNames);
        if (profile.isChest) {
            return { cellId: profile.cellId, isChest: true, text: focusTextOf(profile) };
        }
        if (profile.label) {
            return { cellId: profile.cellId, isChest: false, text: focusTextOf(profile) };
        }
        if (!first) first = { cellId: profile.cellId, isChest: false, text: '' };
    }
    return first;
}

/**
 * 把未满足的前置格翻成玩家可读的提示。
 *
 * 未满足的格由调用方给出，这里按 footprint 找回站点，再用气泡文案命名；
 * 返回空串表示无法命名。
 *
 * 文案与「镜头该指哪一格」是**同一次选择**（{@link territoryPrerequisiteFocus}）：
 * 分成两套遍历迟早会出现「提示说 1-1、镜头飞到宝箱」。
 */
export function territoryPrerequisiteText(
    blockerCellIds: readonly number[],
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    patrolNames: TerritoryPatrolChestNames = EMPTY_PATROL_NAMES,
): string {
    return territoryPrerequisiteFocus(blockerCellIds, sites, stageByCell, patrolNames)?.text ?? '';
}
