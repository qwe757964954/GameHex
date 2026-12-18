import { MATCH_SEARCH_BARS, MATCH_SLOT_BARS, MATCH_SLOT_PILLS, MATCH_SLOT_TINTS } from '../ArtPaths';

export const MATCH_MIN_PARTICIPANTS = 2;

export const MATCH_MAX_PARTICIPANTS = MATCH_SLOT_BARS.length;

export const MATCH_SLOT_ART_COUNT = Math.min(
    MATCH_SLOT_BARS.length,
    MATCH_SLOT_PILLS.length,
    MATCH_SEARCH_BARS.length,
    MATCH_SLOT_TINTS.length,
);

export function normalizeMatchSlotIndex(slot: number): number {
    if (Number.isNaN(slot) || MATCH_SLOT_ART_COUNT <= 0) return 0;
    const index = Math.floor(slot);
    if (index <= 0) return 0;
    return Math.min(MATCH_SLOT_ART_COUNT - 1, index);
}

export function normalizeMatchSeats(value: unknown): number | null {
    const seats = Math.floor(Number(value));
    if (!Number.isFinite(seats)) return null;
    return seats >= MATCH_MIN_PARTICIPANTS && seats <= MATCH_MAX_PARTICIPANTS ? seats : null;
}

export function resolveMatchSeats(entry: unknown, local: unknown): number | null {
    const declared = normalizeMatchSeats(entry);
    const localSeats = normalizeMatchSeats(local);
    if (declared !== null && localSeats !== null) return Math.max(declared, localSeats);
    return declared ?? localSeats;
}

export function matchSlotCount(room: number | null, serverUnits: number): number {
    const units = Number.isFinite(serverUnits) && serverUnits > 0 ? Math.floor(serverUnits) : 0;
    const known = Math.max(room ?? 0, units);
    if (known <= 0) return MATCH_MIN_PARTICIPANTS;
    return Math.min(MATCH_MAX_PARTICIPANTS, Math.max(MATCH_MIN_PARTICIPANTS, known));
}
