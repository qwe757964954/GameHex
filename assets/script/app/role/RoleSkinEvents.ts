
import type { RoleSkinState } from './RoleSkinModel';

export const RoleSkinEvent = {
    Intent: 'roleSkin:intent',
    Output: 'roleSkin:output',
    Equipped: 'roleSkin:equipped',
} as const;

export type RoleSkinIntent = { kind: 'retry' | 'equip' | 'talent' } | { kind: 'preview'; id: number };

export type RoleSkinOutput =
    | { kind: 'render'; state: RoleSkinState | null; pending: boolean }
    | { kind: 'tip'; text: string }
    | { kind: 'talent' };
