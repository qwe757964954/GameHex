import { TERRITORY_TEXTS } from '../application/TerritoryTexts';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import { type TerritorySite, isTerritoryChestSite } from './TerritoryMapConfig';
import { territoryLevelBubbleText } from './TerritoryLevelBubble';

/**
 * 前置未满足时的提示文案（纯函数，零 cc）。
 *
 * 关卡格提示关卡名，格式与气泡一致；宝箱格提示前置宝箱未打开。
 * 只报配置顺序里的第一个能命名的前置，避免 toast 过长。
 */

/** 一个未满足前置格的画像。 */
export interface ITerritoryPrerequisiteBlocker {
    readonly cellId: number;
    /** 这一格是不是宝箱（`fixedResource` / `patrolChest`）。 */
    readonly isChest: boolean;
    /** 这一格的气泡文案（`1-1` / `PVP`）；`undefined` = 没有编号可说（普通地块 / 装饰）。 */
    readonly label: string | undefined;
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
        if (blocker.isChest) return TERRITORY_TEXTS.prerequisiteChestLocked;
        if (blocker.label) return TERRITORY_TEXTS.prerequisiteStageLocked(blocker.label);
    }
    return '';
}

/** 回一个未满足前置格的画像；`footprint` 里命中的站点也算它自己的格。 */
function blockerProfileOf(
    cellId: number,
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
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
    return {
        cellId,
        isChest: !!site && isTerritoryChestSite(site),
        label: territoryLevelBubbleText(site, stage),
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

export function territoryPrerequisiteFocus(
    blockerCellIds: readonly number[],
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
): ITerritoryPrerequisiteFocus | null {
    let first: ITerritoryPrerequisiteFocus | null = null;
    for (let i = 0; i < blockerCellIds.length; i++) {
        const profile = blockerProfileOf(blockerCellIds[i], sites, stageByCell);
        if (profile.isChest) {
            return { cellId: profile.cellId, isChest: true, text: TERRITORY_TEXTS.prerequisiteChestLocked };
        }
        if (profile.label) {
            return {
                cellId: profile.cellId,
                isChest: false,
                text: TERRITORY_TEXTS.prerequisiteStageLocked(profile.label),
            };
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
): string {
    return territoryPrerequisiteFocus(blockerCellIds, sites, stageByCell)?.text ?? '';
}
