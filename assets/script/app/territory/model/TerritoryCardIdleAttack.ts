/**
 * 领地卡牌角色（预告格卡牌形象 / 救援主角）的「呼吸待机 ↔ 攻击」交替节奏（纯函数）。
 *
 * 用户 2026-12-17：卡牌角色播放动画优化 —— 呼吸动画和攻击动画交替播放，
 * 呼吸待机播放 10s，播放 1 次攻击动画（攻击播完回呼吸，再等 10s，循环）。
 *
 * 这里只管「什么时候切段、切到哪一段」，不碰骨架与节点；视图按返回值 `setAnimation`。
 * 没有 attack 动画的模型传入 `attackSeconds <= 0` ⇒ 永远停在呼吸待机，不切段。
 */

/** 呼吸（`idle`）每段持续秒数（用户口径 10s）。 */
export const TERRITORY_CARD_IDLE_SECONDS = 10;

/** 骨架里读不到 `attack` 动画时长时的兜底（实测各卡 0.6~1.1s，取常见 0.7s）。 */
export const TERRITORY_CARD_ATTACK_FALLBACK_SECONDS = 0.7;

/** 卡牌角色当前在播的动画段。 */
export type TerritoryCardClip = 'idle' | 'attack';

export interface ITerritoryCardIdleAttackState {
    clip: TerritoryCardClip;
    /** 当前动画段已播秒数（只用于判切段；骨架播放头由 Spine 自己推进）。 */
    elapsed: number;
}

export function createTerritoryCardIdleAttackState(): ITerritoryCardIdleAttackState {
    return { clip: 'idle', elapsed: 0 };
}

/** 把骨架实测的 attack 时长规范成正数；缺省 / 非法用兜底值。 */
export function territoryCardAttackSecondsOf(measuredSeconds: number): number {
    return Number.isFinite(measuredSeconds) && measuredSeconds > 0
        ? measuredSeconds
        : TERRITORY_CARD_ATTACK_FALLBACK_SECONDS;
}

/**
 * 推进一帧，返回本帧是否切换了动画段。
 *
 * @param attackSeconds `<= 0` / 非有限值 = 该模型没有 attack 动画（不切段，保持待机）。
 */
export function stepTerritoryCardIdleAttack(
    state: ITerritoryCardIdleAttackState,
    dt: number,
    attackSeconds: number,
): boolean {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    if (!(Number.isFinite(attackSeconds) && attackSeconds > 0)) return false;
    if (state.clip === 'idle') {
        state.elapsed += dt;
        if (state.elapsed < TERRITORY_CARD_IDLE_SECONDS) return false;
        state.clip = 'attack';
        state.elapsed = 0;
        return true;
    }
    state.elapsed += dt;
    if (state.elapsed < attackSeconds) return false;
    state.clip = 'idle';
    state.elapsed = 0;
    return true;
}
