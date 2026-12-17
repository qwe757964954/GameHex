export interface ITreasureDefinition {
    readonly id: number;
    readonly advisorName: string;
    readonly sortId: number;
    readonly quality: number;
    readonly attribute1: string;
    readonly desc?: string;
}

/** 词条属性：`{"statId":"attack","value":57}`；json 列由导表压缩后即为对象，无需再 parse。*/
export interface ITreasureAttribute {
    readonly statId: string;
    readonly value: number;
}

export interface ITreasureLevel {
    readonly id: number;
    readonly level: number;
    /** 词条1 等级数值；词条2/3 随星级，不在此表。*/
    readonly attrList: readonly ITreasureAttribute[];
    readonly costItemId: number;
    readonly costNum: number;
    readonly costGold: number;
}

/** 取词条1 在该等级的数值（attrList 第一条的 value）；空表或非数值返回 undefined。*/
function levelEntryValue(row: ITreasureLevel | undefined): number | undefined {
    const value = row?.attrList?.[0]?.value;
    return typeof value === 'number' ? value : undefined;
}

interface ITreasureItem {
    readonly resId: number;
    readonly number: number;
}

export interface ITreasureStar {
    readonly id: number;
    readonly rarity: number;
    readonly cost0: ITreasureItem | null;
    readonly cost1: ITreasureItem | null;
    readonly cost2: ITreasureItem | null;
    readonly desc1?: string;
    readonly desc2?: string;
    readonly desc3?: string;
}

export interface ITreasureProgress {
    readonly artifactId: number;
    readonly level: number;
    readonly star: number;
}

export interface ITreasureCard {
    readonly definition: ITreasureDefinition;
    readonly level: number;
    readonly star: number;
}

export enum TreasureTab {
    Level = 'level',
    Star = 'star',
}

export class TreasureModel {
    private readonly levels: ReadonlyMap<string, ITreasureLevel>;
    private readonly stars = new Map<number, Map<number, ITreasureStar>>();
    readonly definitions: readonly ITreasureDefinition[];

    constructor(
        definitions: readonly ITreasureDefinition[],
        levels: readonly ITreasureLevel[],
        stars: readonly ITreasureStar[],
    ) {
        this.definitions = [...definitions].sort((a, b) => b.quality - a.quality || a.sortId - b.sortId);
        //  表已按 44 件 × 100 级展开，必须用 `id:level` 作键，否则 44 件会互相覆盖。
        this.levels = new Map(levels.map(row => [`${row.id}:${row.level}`, row]));
        for (const row of stars) {
            let entries = this.stars.get(row.id);
            if (!entries) {
                entries = new Map();
                this.stars.set(row.id, entries);
            }
            entries.set(row.rarity, row);
        }
        if (!definitions.length || definitions.some(row => !this.levels.has(`${row.id}:1`))
            || definitions.some(row => !this.stars.get(row.id)?.has(1))) {
            throw new Error('藏品配置不完整');
        }
    }

    cards(progress: readonly ITreasureProgress[]): readonly ITreasureCard[] {
        const owned = new Map(progress.map(row => [row.artifactId, row]));
        return this.definitions.map(definition => {
            const row = owned.get(definition.id);
            const star = row && Number.isInteger(row.star) && row.star > 0 ? row.star : 0;
            const level = star && Number.isInteger(row.level) && row.level > 0 ? row.level : 0;
            return { definition, level, star };
        });
    }

    detail(card: ITreasureCard, tab: TreasureTab, items: ReadonlyMap<string, number>, gold: number) {
        const stars = this.stars.get(card.definition.id);
        const currentStar = stars?.get(card.star);
        const nextStar = stars?.get(card.star + 1);
        const currentLevel = this.levels.get(`${card.definition.id}:${card.level}`);
        const nextLevel = this.levels.get(`${card.definition.id}:${card.level + 1}`);
        const action = !card.star ? 'unlock' : tab === TreasureTab.Level ? 'level' : 'star';
        const target = action === 'level' ? nextLevel : nextStar;
        const costs: { name: 'gold' | 'item'; id: number; count: number; owned: number }[] = [];
        let affordable = false;
        if (action === 'level' && nextLevel && currentLevel) {
            costs.push({ name: 'item', id: nextLevel.costItemId, count: nextLevel.costNum,
                owned: items.get(String(nextLevel.costItemId)) ?? 0 });
            costs.push({ name: 'gold', id: 0, count: nextLevel.costGold, owned: gold });
            affordable = costs.every(cost => cost.owned >= cost.count);
        } else if (action !== 'level' && nextStar) {
            for (const cost of action === 'unlock' ? [nextStar.cost0, nextStar.cost1] : [nextStar.cost1, nextStar.cost2]) {
                if (cost) costs.push({ name: 'item', id: cost.resId, count: cost.number,
                    owned: items.get(String(cost.resId)) ?? 0 });
            }
            affordable = costs.length > 0 && (action === 'unlock'
                ? costs.some(cost => cost.owned >= cost.count) : costs.every(cost => cost.owned >= cost.count));
        }
        const showNextStar = action !== 'level';
        const displayStar = currentStar ?? (!card.star ? nextStar : undefined);
        const attributes = [displayStar?.desc1, displayStar?.desc2 || displayStar?.desc3].filter(Boolean);
        const nextAttributes = showNextStar && currentStar && nextStar
            ? [nextStar.desc1, nextStar.desc2 || nextStar.desc3].filter(Boolean) : [];
        return {
            card, tab, action, costs, affordable, hasNext: !!target, attributes, nextAttributes,
            attack: levelEntryValue(currentLevel),
            nextAttack: action === 'level' ? levelEntryValue(nextLevel) : undefined,
        };
    }
}

export type TreasureDetail = ReturnType<TreasureModel['detail']>;
