import { readConfigInteger, readConfigObject } from '../../core/config/ConfigValue';
import type { IBattleTokenSnapshot, ITokenState } from '../battletoken/BattleTokenRepository';
import * as BattleTokenTable from '../battletoken/BattleTokenTable';
import { BT_TEXTS, btMoneyText } from '../battletoken/BattleTokenTexts';

export const FUND_TYPE = BattleTokenTable.BT_TYPE_LEVEL_FUND;

export interface IFundCell {
    readonly resId: number;
    readonly amount: number;
    readonly level: number;
    readonly planId: number;
    readonly canTake: boolean;
    readonly taken: boolean;
    readonly claimable: boolean;
    readonly locked: boolean;
}

export interface IFundRow {
    readonly milestone: string;
    readonly free: IFundCell | null;
    readonly reward: IFundCell;
    readonly tier: string;
    readonly cost: string;
}

export interface IFundTab {
    readonly stage: number;
    readonly title: string;
    readonly rows: readonly IFundRow[];
}

export interface IFundState {
    readonly tabs: readonly IFundTab[];
    readonly selected: IFundTab;
    readonly description: string;
    readonly progress: string;
    readonly buyText: string;
    readonly canBuy: boolean;
    readonly claim: IFundCell | null;
    readonly hasRedDot: boolean;
    readonly busy: boolean;
}

const TIERS = ['免费奖励', '初级基金', '高级基金'] as const;

function stageTitle(stage: number): string {
    const numerals = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ'];
    return `章节基金 ${numerals[stage] ?? stage}`;
}

/** 章节表在不同期复用 resId，按阶段分组、按 rewardPlan 关联，不把列序当成关卡。 */
export function chapterPreviews(
    plans: readonly unknown[], rewards: readonly unknown[], snapshot: IBattleTokenSnapshot,
): IFundTab[] {
    const stages = new Map<number, IFundRow[]>();
    const prizes = BattleTokenTable.parseRewardRows(rewards).sort((a, b) => a.level - b.level);
    const columns = plans.map(raw => {
        const row = readConfigObject(raw, 'fundPlan');
        return {
            type: readConfigInteger(row.type, 'fundPlan.type', 1),
            stage: readConfigInteger(row.stage, 'fundPlan.stage', 1),
            order: readConfigInteger(row.order, 'fundPlan.order', 1),
            rewardPlan: readConfigInteger(row.rewardPlan, 'fundPlan.rewardPlan', 1),
            costId: readConfigInteger(row.openCostItemResId, 'fundPlan.openCostItemResId', 0),
            cost: readConfigInteger(row.openCostItemNum, 'fundPlan.openCostItemNum', 0),
        };
    }).sort((a, b) => a.stage - b.stage || a.order - b.order);
    for (const column of columns) {
        if (column.type !== 1) continue;
        const currency = snapshot.resources.get(column.costId) ?? snapshot.items.get(column.costId);
        const rows = stages.get(column.stage) ?? [];
        for (const prize of prizes) {
            if (prize.plan !== column.rewardPlan || prize.level <= 0 || prize.resId <= 0 || prize.number <= 0) continue;
            rows.push({
                milestone: `第${prize.level}章`,
                tier: TIERS[column.order - 1] ?? `第${column.order}档`,
                cost: column.cost ? `${column.cost} ${currency?.name ?? ''}` : '免费',
                free: null,
                reward: {
                    resId: prize.resId, amount: prize.number, level: prize.level, planId: 0,
                    locked: true, taken: false, canTake: false, claimable: false,
                },
            });
        }
        if (rows.length) stages.set(column.stage, rows);
    }
    return Array.from(stages, ([stage, rows]) => ({ stage, rows, title: stageTitle(stage) }));
}

export function levelFund(snapshot: IBattleTokenSnapshot, state: ITokenState, maxLevel: number) {
    const plans = BattleTokenTable.plansOfType(snapshot.plans, FUND_TYPE);
    const paid = plans.find(plan => plan.order === BattleTokenTable.BT_PLAN_NORMAL);
    const levels = BattleTokenTable.buildLevelRows(snapshot.plans, snapshot.rewards, FUND_TYPE, maxLevel);
    if (!levels.length || plans.length !== 2 || !paid || plans[0].order !== BattleTokenTable.BT_PLAN_FREE) {
        throw new Error('等级基金档位或奖励配置缺失');
    }
    const price = snapshot.payRmb.get(paid.rmb);
    const opened = state.planStates.get(paid.resId)?.open === true;
    const canBuy = !opened && paid.rmb > 0 && !!price && price > 0;
    const rows = levels.map(row => {
        const [free, reward] = plans.map((plan, index): IFundCell => {
            const status = state.planStates.get(plan.resId);
            const slot = BattleTokenTable.rewardSlotState(status?.open === true, status?.takenLevels ?? null, state.level, row.index);
            return {
                resId: row.resIds[index], amount: row.numbers[index], planId: plan.resId, level: row.index + 1,
                taken: slot.taken, claimable: slot.claimable, canTake: slot.canTake, locked: !slot.unlocked || slot.masked,
            };
        });
        return { free, reward, milestone: `${row.index + 1}级`, tier: '', cost: '' };
    });
    const cells = rows.flatMap(row => [row.free, row.reward]);
    return {
        tab: { stage: 0, title: BT_TEXTS.tabLevelFund, rows },
        claim: cells.find(cell => cell.canTake) ?? null,
        hasRedDot: cells.some(cell => cell.claimable),
        progress: `当前等级  ${state.level} / ${levels.length}`,
        buyText: opened ? '已解锁' : canBuy ? `${btMoneyText(price)} 解锁` : '暂未开放',
        purchase: canBuy ? { planId: paid.resId, channel: paid.rmb, price: btMoneyText(price) } : null,
    };
}

export function presentFund(
    level: ReturnType<typeof levelFund>, chapters: readonly IFundTab[], stage: number, busy: boolean,
): IFundState {
    const selected = chapters.find(tab => tab.stage === stage) ?? level.tab;
    return {
        tabs: [level.tab, ...chapters], selected, busy,
        progress: selected.stage ? '奖励预览' : level.progress,
        description: selected.stage ? '通关对应章节，获得基金奖励' : '提升角色等级，领取丰厚奖励',
        buyText: level.buyText, canBuy: !busy && !selected.stage && !!level.purchase,
        claim: busy || selected.stage ? null : level.claim,
        hasRedDot: level.hasRedDot,
    };
}
