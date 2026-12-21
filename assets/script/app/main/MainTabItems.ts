export interface IMainTabItem {
    readonly name: string;
    readonly rdExpr?: string;
}

export const MAIN_TAB_ITEMS: readonly IMainTabItem[] = Object.freeze([
    { name: '商店', rdExpr: '[RDStoreFree]' },
    { name: '卡牌' },
    { name: '角色', rdExpr: '[RDTabGem]+([RDEquipLevelUp])' },
    { name: '冒险' },
    { name: '挑战' },
    { name: '联盟' },
    { name: '世界' },
]);

export function mainTabItem(type: number): IMainTabItem | undefined {
    return MAIN_TAB_ITEMS[type];
}
