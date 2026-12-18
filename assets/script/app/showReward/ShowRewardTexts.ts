export const SHOW_REWARD_TEXTS = {
    hint: '点击空白处关闭',
} as const;

export const SHOW_REWARD_SOUNDS = {
    reward: '获得奖励音效',
    coin: '获得铜钱音效',
} as const;

export function showRewardSoundKey(isGold: unknown): string {
    return isGold ? SHOW_REWARD_SOUNDS.coin : SHOW_REWARD_SOUNDS.reward;
}
