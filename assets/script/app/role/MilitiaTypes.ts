export const MILITIA_ARMY_ID = 66014;

export const LEAD_LEVEL_ID = 1001;

export const MILITIA_DEFAULT_LEVEL = 1;

export interface IMilitiaLevelRow {
    readonly id: number;
    readonly level: number;
    readonly costGoldCnt: number;
    readonly costItemID: number;
    readonly costItemNum: number;
    readonly modifyDesc: string;
    readonly attrList: readonly number[];
    readonly icon: string;
    readonly modify: readonly number[];
}
export interface IMilitiaModifierEntry {
    readonly type: string;
    readonly data: Readonly<Record<string, number>>;
}

export interface IMilitiaModifierRow {
    readonly id: number;
    readonly name: string;
    readonly desc: string;
    readonly modify: readonly IMilitiaModifierEntry[];
    readonly armyTalent: Readonly<Record<string, string>>;
}

export enum MilitiaTalentState {
    Locked = 'locked',
    Unlocked = 'unlocked',
    Current = 'current',
}

export interface IMilitiaTalentCell {
    readonly level: number;
    readonly state: MilitiaTalentState;
    readonly iconKey: string;
    readonly effectName: string;
    readonly effectDesc: string;
    readonly hasEffect: boolean;
    readonly isNext: boolean;
}

export interface IMilitiaTalentDetail {
    readonly level: number;
    readonly iconKey: string;
    readonly effectName: string;
    readonly effectDesc: string;
    readonly goldNeed: number;
    readonly goldOwned: number;
    readonly itemId: number;
    readonly itemNeed: number;
    readonly itemOwned: number;
    readonly goldEnough: boolean;
    readonly itemEnough: boolean;
    readonly activatable: boolean;
    readonly canAfford: boolean;
}

export interface IMilitiaTalentSnapshot {
    readonly level: number;
    readonly cells: readonly IMilitiaTalentCell[];
    readonly focusIndex: number;
    readonly redDot: number;
}
