/**
 * 已存战斗记录的结算状态。
 *
 * 禁止写 `'victory'` / `'pending'` 这类裸字面量——状态改名或拼错时
 * 字面量比较会静默失配，走本枚举则编译期就暴露。
 */
export enum TERRITORY_BATTLE_STATUS {
    Pending = 'pending',
    Victory = 'victory',
    Defeat = 'defeat',
}
