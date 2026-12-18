
import type { TerritoryCampaignStage, TerritoryGuardMonster } from './TerritoryCampaignConfig';
import type { ITerritoryMonsterInfo } from './TerritoryMonsterInfo';
import { type TerritorySite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import { gradeOf, lowestGradeOf, maxGradeOf, type ITerritoryMonsterBoxGroup } from './TerritoryMonsterBoxConfig';
import { TERRITORY_MONSTER_BOX_SPEC } from './TerritoryMonsterBoxSpec';
import type { ITerritoryChestRescueRule } from './TerritoryChestRescueConfig';
import { chestRescueUnlockIcon, TERRITORY_CHEST_UNLOCK_FEATURE_HERO } from './TerritoryChestRescueConfig';
import { TERRITORY_TEXTS } from './TerritoryTexts';

const TERRITORY_MONSTER_BOX_SILVER_RES_ID = 7;
export const TERRITORY_MONSTER_BOX_DIAMOND_RES_ID = 10;

export interface ITerritoryMonsterBoxReward {
    readonly resId: number;
    readonly amount: number;
    readonly addAmount: number;
    readonly ratePercent: number;
    readonly iconPath?: string;
    readonly unlockFeature?: string;
}

export function monsterBoxHeroRewardIndexOf(
    rewards: readonly Pick<ITerritoryMonsterBoxReward, 'unlockFeature'>[] | null | undefined,
): number {
    if (!rewards) return -1;
    return rewards.findIndex((reward) => reward.unlockFeature === TERRITORY_CHEST_UNLOCK_FEATURE_HERO);
}

export function monsterBoxRewardText(reward: Pick<ITerritoryMonsterBoxReward, 'amount' | 'addAmount'>): string {
    const parts = monsterBoxRewardAmounts(reward);
    return `${parts.base}${parts.add}`;
}

export interface ITerritoryMonsterBoxRewardAmounts {
    readonly base: string;
    readonly add: string;
}

export function monsterBoxRewardAmounts(
    reward: Pick<ITerritoryMonsterBoxReward, 'amount' | 'addAmount'>,
): ITerritoryMonsterBoxRewardAmounts {
    const base = Math.max(0, Math.floor(Number(reward.amount) || 0));
    const add = Math.max(0, Math.floor(Number(reward.addAmount) || 0));
    return { base: String(base), add: add > 0 ? `+${add}` : '' };
}

export interface ITerritoryMonsterBoxGuardState {
    readonly unlocked: boolean;
    readonly unlockText: string;
    readonly headIcon: string;
    readonly countText: string;
    readonly info: ITerritoryMonsterInfo | null;
}

export interface ITerritoryMonsterBoxAttempt {
    readonly cellId: number;
    readonly seq: number;
    readonly success: boolean;
}

export interface ITerritoryMonsterBoxDetailInput {
    readonly site: TerritorySite | null;
    readonly boxCellId?: number;
    readonly stage: TerritoryCampaignStage | null;
    readonly lv: number;
    readonly group: ITerritoryMonsterBoxGroup | null;
    readonly monsterGroupByLevelId?: ReadonlyMap<number, readonly TerritoryGuardMonster[]> | null;
    readonly attempt?: ITerritoryMonsterBoxAttempt | null;
    readonly failCount?: number;
    readonly upgrading?: boolean;
    readonly rescue?: ITerritoryChestRescueRule | null;
}

export interface ITerritoryMonsterBoxDetailContent {
    readonly cellId: number;
    readonly lv: number;
    readonly maxLv: number;
    readonly upgradeCost: number;
    readonly costResId: number;
    readonly successRate: number;
    readonly failCount: number;
    readonly failLimit: number;
    readonly upgrading: boolean;
    readonly upgradeProgress: number;
    readonly guards: readonly ITerritoryMonsterBoxGuardState[];
    readonly rewards: readonly ITerritoryMonsterBoxReward[];
    readonly title: string;
    readonly battleCaption: string;
    readonly battleEnabled: boolean;
    readonly upgradeCaption: string;
    readonly footerText: string;
    readonly upgradeAttempt: ITerritoryMonsterBoxAttempt | null;
    readonly rescue: ITerritoryChestRescueRule | null;
}

function mergeRewardsByResId(
    pool: readonly { resId: number; amount: number; pro: number; iconPath?: string }[],
): { resId: number; amount: number; ratePercent: number; iconPath?: string }[] {
    const byResId = new Map<number, { min: number; pro: number; iconPath: string }>();
    for (const entry of pool) {
        const prev = byResId.get(entry.resId);
        if (!prev) {
            byResId.set(entry.resId, { min: entry.amount, pro: entry.pro, iconPath: entry.iconPath ?? '' });
            continue;
        }
        prev.min = Math.min(prev.min, entry.amount);
        prev.pro = Math.max(prev.pro, entry.pro);
        if (!prev.iconPath) prev.iconPath = entry.iconPath ?? '';
    }
    return Array.from(byResId, ([resId, item]) => ({
        resId,
        amount: item.min,
        ratePercent: Math.round(item.pro / 100),
        iconPath: item.iconPath || undefined,
    }));
}

function buildRewards(
    current: readonly { resId: number; amount: number; pro: number; iconPath?: string }[] | null | undefined,
    next: readonly { resId: number; amount: number; pro: number }[] | null | undefined,
): ITerritoryMonsterBoxReward[] {
    const currentRows = mergeRewardsByResId(current ?? []);
    const nextByResId = new Map(mergeRewardsByResId(next ?? []).map(row => [row.resId, row.amount]));
    return currentRows.map((row) => {
        const nextAmount = nextByResId.get(row.resId);
        const delta = nextAmount === undefined ? 0 : nextAmount - row.amount;
        return {
            resId: row.resId,
            amount: row.amount,
            addAmount: delta > 0 ? delta : 0,
            ratePercent: row.ratePercent,
            ...(row.iconPath ? { iconPath: row.iconPath } : {}),
        };
    });
}

function mergeRescueRewards(
    pool: readonly { resId: number; amount: number; pro: number; iconPath?: string }[] | null | undefined,
    rescue: ITerritoryChestRescueRule | null | undefined,
): readonly { resId: number; amount: number; pro: number; iconPath?: string }[] {
    const base = pool ?? [];
    const extra = rescue?.addRewards ?? [];
    if (extra.length === 0) return base;
    const icon = chestRescueUnlockIcon(rescue?.unlockFeature ?? '');
    const head = extra.map((item) => (icon
        ? { resId: item.resId, amount: item.amount, pro: item.pro, iconPath: icon }
        : item));
    return [...head, ...base];
}

export function buildTerritoryMonsterBoxDetail(
    input: ITerritoryMonsterBoxDetailInput,
): ITerritoryMonsterBoxDetailContent | null {
    const { site, boxCellId, stage, lv, group } = input;
    if (!site || site.type !== TERRITORY_SITE_TYPE.PatrolChest) return null;

    const spec = TERRITORY_MONSTER_BOX_SPEC;
    const rawLevel = Number(lv);
    const level = Number.isFinite(rawLevel) ? Math.max(0, Math.floor(rawLevel)) : 0;

    const resolvedGroup = group ?? undefined;
    const maxLv = maxGradeOf(resolvedGroup);
    const isMax = maxLv > 0 && level >= maxLv;
    const nextGrade = gradeOf(resolvedGroup, level + 1);
    const currentGrade = gradeOf(resolvedGroup, level) ?? (level <= 0 ? lowestGradeOf(resolvedGroup) : null);
    const failCount = input.failCount !== undefined ? Math.max(0, Math.floor(Number(input.failCount) || 0)) : -1;
    const maxFailTimes = nextGrade ? nextGrade.maxFailTimes : 0;
    const reachedFailLimit = maxFailTimes > 0 && failCount >= 0 && failCount >= maxFailTimes;
    const useDiamond = !isMax && nextGrade !== null && reachedFailLimit && nextGrade.upCostDiamond > 0;
    const canUpgrade = !isMax && nextGrade !== null && (
        useDiamond ? true : (!reachedFailLimit && nextGrade.upCostCoins > 0)
    );
    const upgradeCost = canUpgrade ? (useDiamond ? nextGrade.upCostDiamond : nextGrade.upCostCoins) : 0;
    const costResId = useDiamond ? TERRITORY_MONSTER_BOX_DIAMOND_RES_ID : TERRITORY_MONSTER_BOX_SILVER_RES_ID;

    const guardLevelId = currentGrade?.levelId ?? stage?.levelId ?? 0;
    const guardMonsters = input.monsterGroupByLevelId?.get(guardLevelId) ?? [];

    const guards: ITerritoryMonsterBoxGuardState[] = [];
    for (let index = 0; index < spec.guardCount; index += 1) {
        const requiredLv = spec.guardUnlockLvs[Math.min(index, spec.guardUnlockLvs.length - 1)] ?? 0;
        const unlocked = level >= requiredLv;
        const guard = guardMonsters[index];
        const guardCount = guard?.count ?? 0;
        guards.push({
            unlocked,
            unlockText: unlocked ? '' : TERRITORY_TEXTS.monsterBoxGuardUnlock(requiredLv),
            headIcon: guard?.headIcon ?? '',
            countText: unlocked && guardCount > 0 ? TERRITORY_TEXTS.monsterBoxGuardCount(guardCount) : '',
            info: guard?.info ?? null,
        });
    }

    const rewards = buildRewards(mergeRescueRewards(currentGrade?.rewards, input.rescue), nextGrade?.rewards);
    const unlockFeature = input.rescue?.unlockFeature ?? '';
    const baseResIds = new Set((currentGrade?.rewards ?? []).map((item) => item.resId));
    const unlockResIds = unlockFeature
        ? new Set((input.rescue?.addRewards ?? [])
            .map((item) => item.resId)
            .filter((resId) => !baseResIds.has(resId)))
        : null;
    const rewardsWithUnlock = unlockResIds
        ? rewards.map((reward) => (unlockResIds.has(reward.resId) ? { ...reward, unlockFeature } : reward))
        : rewards;

    const battleEnabled = stage !== null;
    let footerText: string = spec.footerText;
    if (!battleEnabled) footerText = spec.footerTextNoLevel;
    else if (isMax) footerText = spec.footerTextAtMaxLv;

    return {
        cellId: boxCellId ?? site.cellId,
        lv: level,
        maxLv: maxLv > 0 ? maxLv : level,
        upgradeCost,
        costResId,
        successRate: canUpgrade ? nextGrade.upPro : 0,
        failCount,
        failLimit: canUpgrade ? nextGrade.maxFailTimes : 0,
        upgrading: input.upgrading === true,
        upgradeProgress: 0,
        guards,
        rewards: rewardsWithUnlock,
        title: spec.title,
        battleCaption: spec.battleCaption,
        battleEnabled,
        upgradeCaption: canUpgrade ? spec.upgradeCaption : '',
        footerText,
        upgradeAttempt: input.attempt ?? null,
        rescue: input.rescue ?? null,
    };
}
