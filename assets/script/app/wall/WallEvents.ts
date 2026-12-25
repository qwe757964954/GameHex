import type { WallViewState } from './model/WallModel';

export const WallEvent = { Intent: 'wall.intent', Output: 'wall.output' } as const;

/** WallIntent 的 kind 取值。 */
export enum WallIntent {
    SelectSkill = 'selectSkill',
    Skill = 'skill',
    Preview = 'preview',
    Item = 'item',
    Upgrade = 'upgrade',
    UpgradeSkin = 'upgradeSkin',
    Equip = 'equip',
    Retry = 'retry',
}

export type WallIntentEvent =
    | { readonly kind: WallIntent.SelectSkill | WallIntent.Skill | WallIntent.Preview | WallIntent.Item; readonly id: number }
    | { readonly kind: WallIntent.Upgrade | WallIntent.UpgradeSkin | WallIntent.Equip | WallIntent.Retry };

/** WallOutput 的 kind 取值。 */
export enum WallOutput {
    Render = 'render',
    Tip = 'tip',
    Item = 'item',
}

export type WallOutputEvent =
    | { readonly kind: WallOutput.Render; readonly state: WallViewState | null; readonly pending: boolean }
    | { readonly kind: WallOutput.Tip; readonly text: string }
    | { readonly kind: WallOutput.Item; readonly id: number };
