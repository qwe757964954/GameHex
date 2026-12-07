import { toCount } from '../../../core/value/Coerce';
import {
    buildMineCardLevelUpTable,
    type ZCMineLevelUpTable,
    mineRowAt,
    normalizeMineLevel,
} from '../../card/CardMineUpgrade';
import {
    evaluateUpgrade,
    type ZCCardLevelUpTable,
    type ZCUpgradeRequirement,
} from '../../card/CardUpgradeCost';

export interface IMineTables {
    readonly cardId: string;
    readonly heroId: number;
    readonly name: string;
    readonly interval: number;
    readonly levels: ZCMineLevelUpTable;
    readonly propertyKeys: ReadonlyMap<string, string>;
}

export interface IMineStat {
    readonly hp: number;
    readonly gold: number;
}

export interface IMineViewState {
    readonly cardId: string;
    readonly heroId: number;
    readonly name: string;
    readonly level: number;
    readonly targetLevel: number;
    readonly maxLevel: number;
    readonly configured: boolean;
    readonly maxed: boolean;
    readonly interval: number;
    readonly current: IMineStat | null;
    readonly next: IMineStat | null;
    readonly cardCost: ZCUpgradeRequirement | null;
    readonly coinCost: ZCUpgradeRequirement | null;
    readonly canUpgrade: boolean;
    readonly blockedReason: string;
}

export type MineViewState = IMineViewState;

export class MineModel {
    private readonly upgradeTable: ZCCardLevelUpTable;
    private currentLevel: number;

    constructor(private readonly tables: IMineTables, level: number) {
        this.upgradeTable = buildMineCardLevelUpTable(tables.levels);
        this.currentLevel = normalizeMineLevel(level);
    }

    get cardId(): string {
        return this.tables.cardId;
    }

    get heroId(): number {
        return this.tables.heroId;
    }

    get level(): number {
        return this.currentLevel;
    }

    applyLevel(level: number): void {
        this.currentLevel = normalizeMineLevel(level);
    }

    present(items: ReadonlyMap<string, number>, role: Readonly<Record<string, unknown>> | null): MineViewState {
        const counter = (itemId: string): number => {
            const key = this.tables.propertyKeys.get(itemId);
            if (key) {
                return Math.max(0, Math.floor(toCount(role?.[key])));
            }
            return items.get(itemId) ?? 0;
        };
        const status = evaluateUpgrade(this.upgradeTable, this.tables.cardId, this.currentLevel, counter);
        const current = mineRowAt(this.tables.levels, this.tables.cardId, this.currentLevel);
        const next = mineRowAt(this.tables.levels, this.tables.cardId, this.currentLevel + 1);
        return {
            cardId: this.tables.cardId,
            heroId: this.tables.heroId,
            name: this.tables.name,
            level: this.currentLevel,
            targetLevel: status.targetLevel,
            maxLevel: status.maxLevel,
            configured: status.configured,
            maxed: status.maxed,
            interval: this.tables.interval,
            current: current ? { hp: current.buildHp, gold: current.digGoldNum } : null,
            next: next ? { hp: next.buildHp, gold: next.digGoldNum } : null,
            cardCost: status.requirements.find(row => row.key === 'card') ?? null,
            coinCost: status.requirements.find(row => row.key === 'coin') ?? null,
            canUpgrade: status.canUpgrade,
            blockedReason: status.blockedReason,
        };
    }
}
