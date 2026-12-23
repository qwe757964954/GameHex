import { towerSpriteOf, type TowerCardState, type TowerConfig, type TowerViewState } from './TowerModel';

export type DrawCount = 1 | 10;

export interface RecruitConfig {
    readonly id: number;
    readonly priceType: number;
    readonly cost: number;
    readonly cost2: number;
    readonly rewards: readonly { resId: number }[];
}

export interface RecruitDrop {
    readonly boxResId: number;
    readonly resId: number;
    readonly pro: number;
}

export interface RecruitReward {
    readonly resId: number;
    readonly number: number;
}

export interface RecruitResult {
    readonly rewards: readonly RecruitReward[];
    readonly target: number;
    readonly before: number;
    readonly count: DrawCount;
}

export enum RecruitAction {
    Open = 'open',
    Back = 'back',
    Help = 'help',
    Rates = 'rates',
    Supply = 'supply',
    Once = 'once',
    Ten = 'ten',
    Dismiss = 'dismiss',
    Grow = 'grow',
    Detail = 'detail',
}

export enum RecruitItemTone {
    Gold = 'gold',
    Blueprint = 'blueprint',
    Gray = 'gray',
    Green = 'green',
    Purple = 'purple',
    Orange = 'orange',
}

export interface IRecruitRateItem {
    readonly name: string;
    readonly percent: string;
    readonly frame: string;
    readonly isPiece: boolean;
    readonly tone: RecruitItemTone;
}

export interface IRecruitLootItem {
    readonly frame: string;
    readonly caption: string;
    readonly isPiece: boolean;
    readonly tone: RecruitItemTone;
}

export interface RecruitDialog {
    readonly title: string;
    readonly body: string;
    readonly action?: RecruitAction;
    readonly confirm?: string;
    readonly tower?: TowerCardState;
    readonly loot?: readonly IRecruitLootItem[];
    readonly summary?: string;
    readonly summaryName?: string;
    readonly summaryBefore?: number;
    readonly summaryAfter?: number;
    readonly summaryGoal?: number;
    readonly summaryReadyText?: string;
    readonly rateItems?: readonly IRecruitRateItem[];
    readonly rateFootnote?: string;
    readonly celebratory?: boolean;
    readonly supply?: boolean;
}

export interface RecruitViewState {
    readonly balance: number;
    readonly config: RecruitConfig;
    readonly banner: string;
    readonly subtitle: string;
    readonly dialog: RecruitDialog | null;
    readonly canDraw: boolean;
}

export interface IRecruitCardView {
    readonly levelText: string;
    readonly progressRatio: number;
    readonly progressText: string;
    readonly isLocked: boolean;
    readonly isDimmed: boolean;
    readonly isEnough: boolean;
    readonly canActivate: boolean;
    readonly canUpgrade: boolean;
    readonly statusTag: string;
}

export interface IRecruitDetailView {
    readonly quality: number;
    readonly qualityName: string;
    readonly statusBadge: string;
    readonly showStarIcons: boolean;
    readonly currentStars: number;
    readonly nextStars: number;
    readonly starSummary: string;
    readonly isMaxStar: boolean;
    readonly skillText: string;
    readonly effectText: string;
    readonly isSkillLocked: boolean;
    readonly progressRatio: number;
    readonly progressText: string;
    readonly hintText: string;
    readonly isReady: boolean;
    readonly attrText: string;
    readonly hasAttrUp: boolean;
}

const GOLD = 7;
const BLUEPRINT = 10902;
export const RECRUIT_BEER_ID = 10901;

export function validRecruitConfig(row: RecruitConfig | undefined): row is RecruitConfig {
    return !!row && row.id === 1 && row.priceType === RECRUIT_BEER_ID && row.cost === 1 && row.cost2 === 10
        && row.rewards?.length === 1 && row.rewards[0].resId === 10900;
}

export function fragmentGoal(card: TowerCardState): number | undefined {
    return card.level ? card.gradeCost : card.activationCost;
}

export function fragmentText(card: TowerCardState): string {
    const goal = fragmentGoal(card);
    if (goal === undefined) return '已满星';
    if (card.pieces >= goal) return card.level ? '可升星' : '可激活';
    return `${card.pieces} / ${goal}`;
}

export function recruitCost(config: RecruitConfig, count: DrawCount): number {
    return count === 1 ? config.cost : config.cost2;
}

export function mergeRewards(goods: readonly { resId: unknown; number: unknown }[]): RecruitReward[] {
    const sums = new Map<number, number>();
    for (const item of goods) {
        const id = Number(item.resId);
        const amount = Number(item.number);
        const total = (sums.get(id) ?? 0) + amount;
        if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(amount) || amount <= 0
            || !Number.isSafeInteger(total)) return [];
        sums.set(id, total);
    }
    return Array.from(sums, ([resId, number]) => ({ resId, number }));
}

function rewardName(towers: readonly TowerConfig[], id: number): string {
    if (id === GOLD) return '钻石';
    if (id === BLUEPRINT) return '图纸';
    const tower = towers.find(row => row.piece === id);
    return tower ? tower.guardsName + '碎片' : `道具 ${id}`;
}

function rewardTone(towers: readonly TowerConfig[], id: number): RecruitItemTone {
    if (id === GOLD) return RecruitItemTone.Gold;
    if (id === BLUEPRINT) return RecruitItemTone.Blueprint;
    const index = towers.findIndex(row => row.piece === id);
    switch (index) {
        case 0:
            return RecruitItemTone.Gray;
        case 1:
            return RecruitItemTone.Green;
        case 2:
        case 3:
            return RecruitItemTone.Purple;
        default:
            return RecruitItemTone.Orange;
    }
}

function rewardFrame(towers: readonly TowerConfig[], id: number): string {
    const tower = towers.find(row => row.piece === id);
    return tower ? towerSpriteOf(tower) : id === GOLD ? 'gold' : id === BLUEPRINT ? 'blueprint' : '';
}

function formatRatePercent(share: number): string {
    const pct = Number((100 * share).toFixed(2));
    return Number.isInteger(pct) ? `${pct.toFixed(1)}%` : `${pct}%`;
}

export function recruitRates(towers: readonly TowerConfig[], drops: readonly RecruitDrop[], pool: number): string {
    const rows = mergeRewards(drops.filter(row => row.boxResId === pool)
        .map(row => ({ resId: row.resId, number: row.pro })));
    const sum = rows.reduce((value, row) => value + row.number, 0);
    if (!sum) return '普通池数据暂不可用';
    const lines = rows.map(row => `${rewardName(towers, row.resId)}　${Number((100 * row.number / sum).toFixed(2))}%`);
    return lines.join('\n') + '\n\n按普通池权重折算，不含保底。';
}

export function recruitRateItems(towers: readonly TowerConfig[], drops: readonly RecruitDrop[], pool: number): IRecruitRateItem[] {
    const rows = mergeRewards(drops.filter(row => row.boxResId === pool)
        .map(row => ({ resId: row.resId, number: row.pro })));
    const sum = rows.reduce((value, row) => value + row.number, 0);
    if (!sum) return [];
    return rows.map(row => ({
        name: rewardName(towers, row.resId),
        percent: formatRatePercent(row.number / sum),
        frame: rewardFrame(towers, row.resId),
        isPiece: towers.some(t => t.piece === row.resId),
        tone: rewardTone(towers, row.resId),
    }));
}

export function recruitResultDialog(result: RecruitResult, towers: readonly TowerConfig[], state: TowerViewState): RecruitDialog {
    const target = state.cards.find(card => card.id === result.target) ?? state.selected;
    const loot: IRecruitLootItem[] = result.rewards.map(row => ({
        frame: rewardFrame(towers, row.resId),
        caption: `${rewardName(towers, row.resId)} ×${row.number}`,
        isPiece: towers.some(t => t.piece === row.resId),
        tone: rewardTone(towers, row.resId),
    }));
    const piece = towers.find(t => t.id === target.id)?.piece;
    const gained = result.rewards.find(row => row.resId === piece)?.number ?? 0;
    const total = result.before + gained;
    const targetGoal = fragmentGoal(target);
    const targetReady = targetGoal !== undefined && total >= targetGoal;
    const tower = [target, ...state.cards].find(card => {
        const goal = fragmentGoal(card);
        return goal !== undefined && card.pieces >= goal
            && (card.id === target.id || result.rewards.some(row => towers.some(t => t.id === card.id && t.piece === row.resId)));
    });
    const summary = total === result.before ? '' : `${target.name}碎片　${result.before} → ${total}`;
    const showGrid = loot.length >= 1 && loot.length <= 6 && loot.every(row => !!row.frame);
    return {
        title: `招募完成 · ${result.count} 次`,
        body: [...loot.map(row => row.caption), summary].filter(Boolean).join('\n'),
        loot: showGrid ? loot : undefined,
        summary: summary || '本次招募所得',
        summaryName: `${target.name}碎片`,
        summaryBefore: result.before,
        summaryAfter: total,
        summaryGoal: targetGoal,
        summaryReadyText: targetReady ? (target.level ? '可升星!' : '可激活!') : undefined,
        celebratory: true,
        tower: tower ?? target,
        action: tower ? RecruitAction.Grow : undefined,
        confirm: tower ? `去${tower.level ? '升星' : '激活'}${tower.name}` : undefined,
    };
}

export function recruitView(state: TowerViewState, config: RecruitConfig,
    dialog: RecruitDialog | null, blocked: boolean): RecruitViewState {
    const card = state.selected;
    const goal = fragmentGoal(card);
    const gap = goal === undefined ? 0 : Math.max(0, goal - card.pieces);
    const subtitle = gap ? `还差 ${gap} 片${card.level ? '升星' : '激活'}` : fragmentText(card);
    const banner = blocked ? '招募待确认，请重新登录核对背包'
        : '随机获得防御塔碎片、钻石或图纸';
    return {
        config, dialog, subtitle, banner,
        balance: state.items.get(String(config.priceType)) ?? 0,
        canDraw: !blocked,
    };
}

export function recruitCardView(card: TowerCardState): IRecruitCardView {
    const goal = fragmentGoal(card);
    const canActivate = !card.level && card.canActivate;
    const canUpgrade = card.level > 0 && card.gradeCost !== undefined && card.pieces >= card.gradeCost;
    const isLocked = !card.level && !canActivate;
    const isEnough = goal === undefined || card.pieces >= goal;
    const statusTag = card.slot > 0 ? '出战中' : canActivate ? '可激活' : '';
    return {
        levelText: String(card.level),
        progressRatio: goal ? Math.min(1, card.pieces / goal) : 1,
        progressText: goal !== undefined ? `${card.pieces} / ${goal}` : '已满星',
        isLocked,
        isDimmed: isLocked,
        isEnough,
        canActivate,
        canUpgrade,
        statusTag,
    };
}

export function recruitDetailView(card: TowerCardState): IRecruitDetailView {
    const goal = fragmentGoal(card);
    const canActivate = !card.level && card.canActivate;
    const canUpgrade = card.level > 0 && card.gradeCost !== undefined && card.pieces >= card.gradeCost;
    const isReady = canActivate || canUpgrade;
    const isMaxStar = card.level > 0 && card.gradeCost === undefined;
    const statusBadge = canUpgrade ? '可升星' : canActivate ? '可激活' : '';

    let showStarIcons = false;
    let currentStars = 0;
    let nextStars = 0;
    let starSummary = '';
    if (isMaxStar) {
        starSummary = `★ ${card.stars} · 已满星`;
    } else if (card.stars === 0) {
        showStarIcons = true;
        currentStars = 0;
        nextStars = 1;
        starSummary = '未激活';
    } else if (card.stars <= 4) {
        showStarIcons = true;
        currentStars = card.stars;
        nextStars = card.stars + 1;
    } else {
        starSummary = `★ ${card.stars}  →  ★ ${card.stars + 1}`;
    }

    const unlockMatch = card.effect.match(/^(\d+)\s*级解锁$/);
    const isSkillLocked = !!unlockMatch;
    const effectText = unlockMatch ? `${unlockMatch[1]}级解锁` : card.effect;
    const skillText = card.skill ? `技能：${card.skill}` : '';

    const progressRatio = goal ? Math.min(1, card.pieces / goal) : 1;
    const progressText = goal !== undefined ? `碎片：${card.pieces} / ${goal}` : `碎片：${card.pieces}`;
    const gap = goal === undefined ? 0 : Math.max(0, goal - card.pieces);
    const hintText = isMaxStar ? '已达最高星级'
        : canUpgrade ? '碎片充足，可升星！'
            : canActivate ? '碎片充足，可激活！'
                : `还差 ${gap} 片${card.level ? '升星' : '激活'}`;

    let attrText = '';
    let hasAttrUp = false;
    if (!card.level) {
        attrText = `激活属性：攻击 ${card.atkBase}  |  生命 ${card.hpBase}`;
    } else if (isMaxStar) {
        attrText = `满星属性：${card.attrName} +${card.curEntry1}%  |  已达最高星级`;
    } else {
        const parts: string[] = [];
        if (card.nextEntryDelta > 0) parts.push(`${card.attrName} +${card.nextEntryDelta}%`);
        if (card.nextQualityName && card.nextQualityName !== card.qualityName) {
            parts.push(`品质 → ${card.nextQualityName}`);
        } else if (card.nextInheritDelta > 0) {
            parts.push(`传承 +${card.nextInheritDelta}%`);
        } else if (card.starRate > 0) {
            parts.push(`基础属性 +${Number((card.starRate * 100).toFixed(1))}%`);
        }
        attrText = parts.length ? `升星属性：${parts.join('  |  ')}` : '升星属性：属性提升';
        hasAttrUp = parts.length > 0;
    }

    return {
        quality: card.quality,
        qualityName: card.qualityName,
        statusBadge,
        showStarIcons,
        currentStars,
        nextStars,
        starSummary,
        isMaxStar,
        skillText,
        effectText,
        isSkillLocked,
        progressRatio,
        progressText,
        hintText,
        isReady,
        attrText,
        hasAttrUp,
    };
}

export function defaultRecruitTowerId(cards: readonly TowerCardState[]): number {
    const ready = cards.find(card => {
        const view = recruitCardView(card);
        return view.canActivate || view.canUpgrade;
    });
    return ready?.id ?? 0;
}

let recruitResultUnconfirmed = false;

export function isRecruitResultUnconfirmed(): boolean {
    return recruitResultUnconfirmed;
}

export function markRecruitResultUnconfirmed(): void {
    recruitResultUnconfirmed = true;
}

export function resetRecruitResultUnconfirmed(): void {
    recruitResultUnconfirmed = false;
}
