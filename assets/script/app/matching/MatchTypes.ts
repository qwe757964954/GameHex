import type { ZCGameEntryParams } from '../zcds/application/ZCGameEntry';

export const MATCHING_EVENTS = {
    STATE: 'matching:state',
    HANDOFF: 'matching:handoff',
    LEAVE: 'matching:leave',
} as const;

export type IMatchingLeave =
    | { readonly destination: 'battle'; readonly entry: ZCGameEntryParams & { readonly opponents: readonly MatchPlayerData[] } }
    | { readonly destination: 'main'; readonly error: unknown };

export interface IMatchingEntryParams {
    readonly battleType: number;
    readonly battleParams: readonly string[];
    readonly participants?: number;
    readonly pve?: ZCGameEntryParams['pve'];
    readonly coverStep?: number;
    readonly coverViewport?: { readonly width: number; readonly height: number };
}

export interface MatchCardData {
    readonly id: string;
    readonly rarity: 'gold' | 'purple' | 'blue' | 'green';
    readonly roleIcon: string;
    readonly headIcon: string;
    readonly headRoot: string;
    readonly level: number;
}

export const MATCH_CARD_LEVEL_SUFFIX = '级';

export interface MatchPlayerData {
    name: string;
    avatarIcon: string;
    avatarRoot?: string;
    power: number;
    rank: string;
    trophy: number;
    artifactName: string;
    artifactIcon: string;
    cards: readonly MatchCardData[];
}

export const LOCAL_PLAYER: Readonly<MatchPlayerData> = Object.freeze({
    name: '',
    avatarIcon: 'tx_01',
    power: 0,
    rank: '',
    trophy: 0,
    artifactName: '',
    artifactIcon: '',
    cards: [],
});

export const MATCH_CARD_SLOTS = 8;

export enum MatchPhase {
    Searching = 'searching',
    Matched = 'matched',
}

export enum MatchRejectReason {
    Rejected = 'rejected',
    Ignored = 'ignored',
}

export const MATCH_TEXT = {
    [MatchPhase.Searching]: '正在寻找对手中...',
    [MatchPhase.Matched]: '匹配成功！',
} as const;
