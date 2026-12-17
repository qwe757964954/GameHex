import { ZCOwner, ownerForSection } from './ZCMapConfig';
import { toCount } from '../../../core/value/Coerce';

export interface IRankSeat {
    readonly owner: ZCOwner;

    readonly rank: number;
    readonly name: string;

    readonly headKey: string;

    readonly territoryCount: number;

    readonly isPlaying: boolean;

    readonly isSelf: boolean;
}

export interface IRankSeatProfile {
    readonly name: string;
    readonly headKey: string;
}

export type RankSeatProfiles = ReadonlyMap<ZCOwner, IRankSeatProfile>;

export const RANK_PLAYING_TEXT = '比赛中…';

export function compareRankSeats(a: IRankSeat, b: IRankSeat): number {
    if (b.territoryCount !== a.territoryCount) return b.territoryCount - a.territoryCount;
    return RANK_SEAT_ORDER.indexOf(a.owner) - RANK_SEAT_ORDER.indexOf(b.owner);
}

export const RANK_SEAT_ORDER: readonly ZCOwner[] = Object.freeze([ZCOwner.Player, ZCOwner.Enemy, ZCOwner.Enemy2, ZCOwner.Enemy3]);

export function buildRankSeats(
    owners: readonly ZCOwner[],
    territoryCountOf: (owner: ZCOwner) => number,
    profiles: RankSeatProfiles,
    finished: boolean,
): IRankSeat[] {
    const rows = owners.map((owner) => {
        const profile = profiles.get(owner);
        const count = Math.max(0, Math.floor(Number(territoryCountOf(owner)) || 0));
        return {
            owner,
            name: profile ? profile.name : '',
            headKey: profile ? profile.headKey : '',
            territoryCount: count,

            isPlaying: !finished && count === 0,

            isSelf: owner === ZCOwner.Player,
        };
    });
    rows.sort(compareRankSeats);
    return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

interface ISeatCandidate {
    readonly campId: number;
    readonly roleId: string;
}

function assignSeatUnits<T extends ISeatCandidate>(
    units: readonly T[],
    selfRoleId: string | null,
): Map<ZCOwner, T> {
    const assigned = new Map<ZCOwner, T>();

    const sorted = units
        .filter((unit) => ownerForSection(unit.campId) !== null)
        .sort((a, b) => a.campId - b.campId);
    const selfUnit = selfRoleId ? sorted.find((unit) => unit.roleId === selfRoleId) : undefined;
    const rest = selfUnit ? sorted.filter((unit) => unit !== selfUnit) : sorted;
    if (selfUnit) assigned.set(ZCOwner.Player, selfUnit);
    let cursor = 0;
    for (const unit of rest) {

        while (cursor < RANK_SEAT_ORDER.length && assigned.has(RANK_SEAT_ORDER[cursor])) cursor += 1;
        const owner = RANK_SEAT_ORDER[cursor];
        if (!owner) continue;
        assigned.set(owner, unit);
    }
    return assigned;
}

export function buildSeatProfiles(
    units: readonly { readonly campId: number; readonly roleId: string; readonly name: string; readonly avatarId: string }[],
    selfRoleId: string | null,
): Map<ZCOwner, IRankSeatProfile> {
    const profiles = new Map<ZCOwner, IRankSeatProfile>();
    for (const [owner, unit] of assignSeatUnits(units, selfRoleId)) {

        profiles.set(owner, { name: unit.name, headKey: unit.avatarId || '' });
    }
    return profiles;
}

export function buildSeatUnitIds(
    units: readonly { readonly campId: number; readonly roleId: string; readonly unitId?: unknown }[],
    selfRoleId: string | null,
): Map<ZCOwner, number> {
    const result = new Map<ZCOwner, number>();
    for (const [owner, unit] of assignSeatUnits(units, selfRoleId)) {
        result.set(owner, toCount(unit.unitId));
    }
    return result;
}

export function buildSeatHeroLevels(
    units: readonly {
        readonly campId: number;
        readonly roleId: string;
        readonly heroes?: readonly { readonly heroId: number; readonly level: number }[];
    }[],
    selfRoleId: string | null,
): Map<ZCOwner, Readonly<Record<string, number>>> {
    const result = new Map<ZCOwner, Readonly<Record<string, number>>>();
    for (const [owner, unit] of assignSeatUnits(units, selfRoleId)) {
        const levels: Record<string, number> = {};
        for (const hero of unit.heroes ?? []) {
            if (!Number.isFinite(hero.level) || hero.level < 1) continue;
            levels[String(hero.heroId)] = Math.floor(hero.level);
        }
        if (Object.keys(levels).length) result.set(owner, levels);
    }
    return result;
}

export function rankBadgeKeyOf(rank: number): string {
    if (rank === 1) return 'icon_01';
    if (rank === 2) return 'icon_02';
    if (rank === 3) return 'icon_03';
    return '';
}

export function rowBackgroundKeyOf(isSelf: boolean): string {
    return isSelf ? 'phb_list_01' : 'phb_list_02';
}
