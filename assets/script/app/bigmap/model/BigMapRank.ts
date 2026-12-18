import type { IBigMapConfig } from './BigMapTypes';

export interface IBigMapCityRankEntry {
    readonly roleId?: string;
    readonly name?: string;
    readonly avatarId?: string;
    readonly rank: number;
    readonly warScore: number;
    readonly isPlayer: boolean;
}

export interface IBigMapCityRankBoard {
    readonly playerWarScore?: number;
    readonly cityId: number;
    readonly entries: readonly IBigMapCityRankEntry[];

    readonly playerRank: number;

    readonly attackerCount: number;
    readonly topWarScore: number;
}

export interface IBigMapRankProvider {
    dispose?(): void;
    fetchCityRank(cityId: number, playerWarScore: number): Promise<IBigMapCityRankBoard | null>;
}

function hash32(value: number): number {
    let h = (value ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

function nextRandom(state: number): number {
    return (Math.imul(state, 1664525) + 1013904223) >>> 0;
}

const NPC_MIN = 5;
const NPC_SPAN = 8;

export function buildBigMapCityRankBoard(
    config: IBigMapConfig,
    cityId: number,
    playerWarScore: number,
): IBigMapCityRankBoard {
    const city = config.cities.get(cityId);
    if (!city) throw new Error(`[BigMap] 榜单取不到城池配置：${cityId}`);
    const level = config.cityLevels.get(city.cityLevel);

    const baseline = Math.max(1, level?.minOccupyWarScore ?? 1000);

    let state = hash32(cityId);
    const npcCount = NPC_MIN + (state % NPC_SPAN);
    const scores: number[] = [];
    for (let index = 0; index < npcCount; index += 1) {
        state = nextRandom(state);

        const ratio = 0.15 + ((state % 1000) / 1000) * 1.05;
        scores.push(Math.round(baseline * ratio));
    }
    scores.push(Math.max(0, Math.round(playerWarScore)));

    const sorted = scores
        .map((warScore, index) => ({ warScore, isPlayer: index === npcCount }))
        .sort((a, b) => b.warScore - a.warScore || (a.isPlayer ? -1 : b.isPlayer ? 1 : 0));

    const entries: IBigMapCityRankEntry[] = sorted.map((item, index) => ({
        rank: index + 1,
        warScore: item.warScore,
        isPlayer: item.isPlayer,
    }));
    const playerEntry = entries.find((entry) => entry.isPlayer);

    return {
        cityId: city.cityId,
        entries,
        playerRank: playerEntry ? playerEntry.rank : entries.length,

        attackerCount: entries.filter((entry) => entry.warScore > 0).length,
        topWarScore: entries[0]?.warScore ?? 0,
    };
}

export function buildSoloRankBoard(cityId: number, playerWarScore: number): IBigMapCityRankBoard {
    const score = Math.max(0, Math.round(playerWarScore));
    return {
        cityId,
        entries: [{ rank: 1, warScore: score, isPlayer: true }],
        playerRank: 1,
        attackerCount: score > 0 ? 1 : 0,
        topWarScore: score,
    };
}
