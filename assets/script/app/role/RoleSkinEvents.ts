
import type { RoleSkinState } from './RoleSkinModel';

export const RoleSkinEvent = {
    Intent: 'roleSkin:intent',
    Output: 'roleSkin:output',
    Equipped: 'roleSkin:equipped',
    OpenFromTalent: 'roleSkin:openFromTalent',
} as const;

/** RoleSkinIntent 的 kind 取值。 */
export enum RoleSkinIntent {
    Retry = 'retry',
    Equip = 'equip',
    Talent = 'talent',
    Preview = 'preview',
}

export type RoleSkinIntentEvent =
    | { readonly kind: RoleSkinIntent.Retry | RoleSkinIntent.Equip | RoleSkinIntent.Talent }
    | { readonly kind: RoleSkinIntent.Preview; readonly id: number };
/** RoleSkinOutput 的 kind 取值。 */
export enum RoleSkinOutput {
    Render = 'render',
    Tip = 'tip',
    Talent = 'talent',
}

export type RoleSkinOutputEvent =
    | { readonly kind: RoleSkinOutput.Render; readonly state: RoleSkinState | null; readonly pending: boolean }
    | { readonly kind: RoleSkinOutput.Tip; readonly text: string }
    | { readonly kind: RoleSkinOutput.Talent };
