/**
 * 已存战斗记录的结算状态（**唯一事实源**：`TerritoryBattleStatus` 是本枚举的类型别名）。
 *
 * 禁止写 `'victory'` / `'pending'` 这类裸字面量——状态改名或拼错时
 * 字面量比较会静默失配，走本表则编译期就暴露。
 */
export enum TERRITORY_BATTLE_STATUS {
    Pending = 'pending',
    Victory = 'victory',
    Defeat = 'defeat',
}

export type TerritoryBattleStatus = TERRITORY_BATTLE_STATUS;
