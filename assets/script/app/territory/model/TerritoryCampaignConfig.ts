import { readConfigArray, readConfigInteger, readConfigNumber, readConfigObject, readConfigText } from '../../../core/config/ConfigValue';
import { asRow, parseRows } from '../../../core/table/RowParse';
import { ZCCardRarity } from '../../generated/refGen/ZCConfigEnums';
import { buildTerritoryMonsterInfo, type ITerritoryMonsterInfo } from './TerritoryMonsterInfo';

export type TerritoryGradeProModifier = Partial<Record<ZCCardRarity, number>>;

interface TerritoryLevelRow {
    levelId: number;
    levelChapter: number;
    chapterStage: number;
    levelMod: number;
    levelModValue: number;
    levelCost: number;
    openGrideTime: number;
    gradeProModifier?: TerritoryGradeProModifier;
    bossTeamId: number | null;
    levelMonsterGroup: Array<{ monsterId: number; count?: number }>;
    idleReward: TerritoryRewardRow[];
    idleRewardShow: string;
    idleDesc: string;
}

interface TerritoryCardRow {
    id: number;
    name: string;
    enabled: boolean;
    headIcon: string;
    description: string;
    unitMaxHp: number;
    unitAttack: number;
    unitAttackInterval: number;
    unitAttackRange: number;
    unitMoveSpeed: number;
    unitSkillId: number;
}

enum NpcTeamType {
    ChapterMatch = 1,
    DefenceBoss = 2,
    OutpostMatch = 3,
    RankMatch = 4,
}

interface TerritoryNpcTeamRow {
    npcTeamId: number;
    npcTeamType: NpcTeamType;
    npcTeamMatch: number[];
    npcCard: Array<{ cardID: number; level: number }>;
}

interface TerritoryDefenceWaveRow {
    startId: number;
    waveId: number;
    waveShowTime: number;
    monsterId: number;
    monsterSize: number;
    monsterNum: number;
    hpRate: number;
    atkRate: number;
    monsterType?: number;
}

interface TerritoryRewardRow {
    resId: number;
    number: number;
    pro: number;
}

export interface TerritoryGuardMonster {
    readonly monsterId: number;
    readonly headIcon: string;
    readonly count?: number;
    readonly info?: ITerritoryMonsterInfo;
}

export const TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK = 8;
export const TERRITORY_LEVEL_AUTO_START_FALLBACK = true;

function readGameConfigNumber(rows: unknown, key: string): number | undefined {
    const row = parseRows(rows, (entry) => (entry.key === key ? entry : null))[0];
    const raw = row?.value;
    const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function readTerritoryIdleRewardMaxHours(
    rows: unknown,
    fallback = TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK,
): number {
    const value = readGameConfigNumber(rows, 'idleRewardMaxHour');
    if (value === undefined) return fallback;
    const hours = Math.floor(value);
    return hours > 0 ? hours : fallback;
}

export function readTerritoryLevelAutoStart(
    rows: unknown,
    fallback = TERRITORY_LEVEL_AUTO_START_FALLBACK,
): boolean {
    const value = readGameConfigNumber(rows, 'chapterLevelAutoStartConfig');
    return value === undefined ? fallback : value !== 0;
}

export interface TerritoryCampaignEnemy {
    cardId: number;
    pvpCardId?: number;
    name: string;
    level: number;
    headIcon?: string;
    description?: string;
}

export interface TerritoryCampaignWave {
    waveId: number;
    showAtSeconds: number;
    monsterId: number;
    pvpCardId?: number;
    monsterSize: number;
    monsterCount: number;
    hpRate: number;
    attackRate: number;
    isBoss: boolean;
}

export interface TerritoryCampaignReward {
    resId: number;
    name: string;
    amount: number;
    probability: number;
}

export interface TerritoryCampaignStage {
    levelId: number;
    chapterId: number;
    stage: number;
    mode: 'match' | 'defence';
    isBoss: boolean;
    enemyTeamIds: number[];
    enemyTeamCardIds: number[][];
    opponentCount: 1;
    enemies: TerritoryCampaignEnemy[];
    waves: TerritoryCampaignWave[];
    idleRewards: TerritoryCampaignReward[];
    readonly idleRewardShow?: string;
    readonly idleDesc?: string;
    staminaCost: number;
    openGrideTime: number;
    gradeProModifier?: TerritoryGradeProModifier;
    hpRate: number;
    attackRate: number;
}

function isPositiveInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function readRows<T>(
    input: unknown, table: string, parse: (row: Record<string, unknown>, path: string) => T,
): T[] {
    return readConfigArray(input, table).map((value, index) => {
        const path = `${table}[${index}]`;
        return parse(readConfigObject(value, path), path);
    });
}

const TERRITORY_RARITY_BY_KEY: Readonly<Record<string, ZCCardRarity>> = {
    green: ZCCardRarity.Green, blue: ZCCardRarity.Blue, purple: ZCCardRarity.Purple, gold: ZCCardRarity.Gold,
    '1': ZCCardRarity.Green, '2': ZCCardRarity.Blue, '3': ZCCardRarity.Purple, '4': ZCCardRarity.Gold,
};

function readGradeProModifier(value: unknown): TerritoryGradeProModifier | undefined {
    const raw = asRow(value);
    if (!raw) return undefined;
    const result: TerritoryGradeProModifier = {};
    for (const [key, factor] of Object.entries(raw)) {
        const rarity = TERRITORY_RARITY_BY_KEY[key.trim()];
        if (rarity !== undefined && typeof factor === 'number' && Number.isFinite(factor) && factor > 0) {
            result[rarity] = factor;
        }
    }
    return Object.keys(result).length ? result : undefined;
}

function readLevel(row: Record<string, unknown>, path: string): TerritoryLevelRow {
    const levelId = readConfigInteger(row.levelId, `${path}.levelId`, 1);
    path = `levelInfo(levelId=${levelId})`;
    const bossTeamId = asRow(row.extraCards)?.enemy;
    return {
        levelId,
        levelChapter: readConfigInteger(row.levelChapter, `${path}.levelChapter`, 0),
        chapterStage: readConfigInteger(row.chapterStage, `${path}.chapterStage`, 0),
        levelMod: readConfigInteger(row.levelMod, `${path}.levelMod`, 1, 2),
        levelModValue: readConfigInteger(row.levelModValue, `${path}.levelModValue`, 0),
        levelCost: readConfigNumber(row.levelCost, `${path}.levelCost`),
        openGrideTime: Math.max(0, readConfigNumber(row.openGrideTime, `${path}.openGrideTime`)),
        gradeProModifier: readGradeProModifier(row.gradeProModifier),
        bossTeamId: isPositiveInteger(bossTeamId) ? bossTeamId : null,
        levelMonsterGroup: parseRows<{ monsterId: number; count?: number }>(row.levelMonsterGroup, (monster) => {
            const { monsterId, number: count } = monster;
            if (!isPositiveInteger(monsterId)) return null;
            return isPositiveInteger(count) ? { monsterId, count } : { monsterId };
        }),
        idleReward: parseRows<TerritoryRewardRow>(row.idleReward, (reward) => {
            const { resId, number, pro } = reward;
            return isPositiveInteger(resId) && isPositiveInteger(number) && isPositiveInteger(pro)
                ? { resId, number, pro } : null;
        }),
        idleRewardShow: typeof row.idleRewardShow === 'string' ? row.idleRewardShow.trim() : '',
        idleDesc: typeof row.idleDesc === 'string' ? row.idleDesc.trim() : '',
    };
}

function readCard(row: Record<string, unknown>, path: string): TerritoryCardRow {
    const id = readConfigInteger(row.id, `${path}.id`, 1);
    const optionalNumber = (value: unknown): number => (
        typeof value === 'number' && Number.isFinite(value) ? value : 0
    );
    return {
        id,
        name: readConfigText(row.name, `${path}(id=${id}).name`),
        enabled: readConfigInteger(row.enabled, `${path}(id=${id}).enabled`, 0, 1) === 1,
        headIcon: typeof row.headIcon === 'string' ? row.headIcon : '',
        description: typeof row.description === 'string' ? row.description : '',
        unitMaxHp: optionalNumber(row.unitMaxHp),
        unitAttack: optionalNumber(row.unitAttack),
        unitAttackInterval: optionalNumber(row.unitAttackInterval),
        unitAttackRange: optionalNumber(row.unitAttackRange),
        unitMoveSpeed: optionalNumber(row.unitMoveSpeed),
        unitSkillId: optionalNumber(row.unitSkillId),
    };
}

export function readTerritorySkillDescriptions(pvpSkills: unknown): ReadonlyMap<number, string> {
    const map = new Map<number, string>();
    if (!Array.isArray(pvpSkills)) return map;
    for (const entry of pvpSkills) {
        const row = asRow(entry);
        if (!row) continue;
        const skillId = row.skillId;
        const desc = row.desc;
        if (typeof skillId !== 'number' || !Number.isSafeInteger(skillId)) continue;
        if (typeof desc !== 'string' || !desc.trim()) continue;
        map.set(skillId, desc.trim());
    }
    return map;
}

function monsterAttackDescriptionOf(
    sameNamePvpCard: TerritoryCardRow | undefined,
    skillDescById: ReadonlyMap<number, string>,
): string {
    if (!sameNamePvpCard) return '';
    return skillDescById.get(sameNamePvpCard.unitSkillId) ?? '';
}

function readNpcTeam(row: Record<string, unknown>, path: string): TerritoryNpcTeamRow {
    const npcTeamId = readConfigInteger(row.npcTeamId, `${path}.npcTeamId`, 1);
    path = `npcTeam(npcTeamId=${npcTeamId})`;
    return {
        npcTeamId,
        npcTeamType: readConfigInteger(
            row.npcTeamType, `${path}.npcTeamType`, NpcTeamType.ChapterMatch, NpcTeamType.RankMatch,
        ),
        npcTeamMatch: (Array.isArray(row.npcTeamMatch) ? row.npcTeamMatch : []).filter(isPositiveInteger),
        npcCard: readConfigArray(row.npcCard, `${path}.npcCard`).map((value, index) => {
            const field = `${path}.npcCard[${index}]`;
            const card = readConfigObject(value, field);
            return {
                cardID: readConfigInteger(card.cardID, `${field}.cardID`, 1),
                level: card.level == null ? 1 : readConfigInteger(card.level, `${field}.level`, 1),
            };
        }),
    };
}

function readWave(row: Record<string, unknown>, path: string): TerritoryDefenceWaveRow {
    const startId = readConfigInteger(row.startId, `${path}.startId`, 1);
    const waveId = readConfigInteger(row.waveId, `${path}.waveId`, 1);
    path = `defenceModWave(startId=${startId}, waveId=${waveId})`;
    return {
        startId,
        waveId,
        waveShowTime: readConfigNumber(row.waveShowTime, `${path}.waveShowTime`),
        monsterId: readConfigInteger(row.monsterId, `${path}.monsterId`, 1),
        monsterSize: readConfigNumber(row.monsterSize, `${path}.monsterSize`),
        monsterNum: readConfigInteger(row.monsterNum, `${path}.monsterNum`, 0),
        hpRate: readConfigNumber(row.hpRate, `${path}.hpRate`),
        atkRate: readConfigNumber(row.atkRate, `${path}.atkRate`),
        monsterType: row.monsterType == null ? undefined
            : readConfigInteger(row.monsterType, `${path}.monsterType`, 1, 3),
    };
}

function teamMatchesLevel(team: TerritoryNpcTeamRow, levelId: number): boolean {
    const values = team.npcTeamMatch;
    if (!values.length) return false;
    const from = values[0];
    const to = values.length > 1 ? values[1] : from;
    return levelId >= Math.min(from, to) && levelId <= Math.max(from, to);
}

function projectDefenceWaves(
    rows: TerritoryDefenceWaveRow[],
    projectCard: (cardId: number, level?: number) => TerritoryCampaignEnemy,
): TerritoryCampaignWave[] {
    const sorted = rows.sort((a, b) => a.waveId - b.waveId);
    const declared = sorted.some((wave) => wave.monsterType === 3);
    const lastIndex = sorted.length - 1;
    return sorted.map((wave, index): TerritoryCampaignWave => {
        const enemy = projectCard(wave.monsterId);
        return {
            waveId: wave.waveId,
            showAtSeconds: wave.waveShowTime,
            monsterId: wave.monsterId,
            ...(enemy.pvpCardId ? { pvpCardId: enemy.pvpCardId } : {}),
            monsterSize: wave.monsterSize,
            monsterCount: wave.monsterNum,
            hpRate: wave.hpRate,
            attackRate: wave.atkRate,
            isBoss: declared ? wave.monsterType === 3 : index === lastIndex,
        };
    });
}

export function buildTerritoryCampaign(
    levels: unknown,
    monsterCards: unknown,
    npcTeamTable: unknown,
    playerCards: unknown,
    chapterId: number,
    defenceWaves: unknown = [],
    items: unknown = [],
    roleProperties: unknown = [],
    pvpSkills: unknown = [],
): {
    stages: TerritoryCampaignStage[];
    playerCardCount: number;
    monsterGroupByLevelId: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
} {
    const levelRows = readRows(levels, 'levelInfo', readLevel);
    const monsters = new Map(readRows(monsterCards, 'monsterCard', readCard).map((row) => [row.id, row]));
    const npcTeams = readRows(npcTeamTable, 'npcTeam', readNpcTeam)
        .filter((team) => team.npcTeamType !== NpcTeamType.RankMatch);
    const teams = new Map(npcTeams.map((row) => [row.npcTeamId, row]));
    const pvpCards = readRows(playerCards, 'pvpCard', readCard);
    const pvpCardsById = new Map(pvpCards.map((row) => [row.id, row]));
    const enabledCards = pvpCards.filter((card) => card.enabled);
    const pvpCardByName = new Map(enabledCards.map((card) => [card.name.trim(), card]));
    const waveRows = readRows(defenceWaves, 'defenceModWave', readWave);
    const skillDescById = readTerritorySkillDescriptions(pvpSkills);

    const readResource = (row: Record<string, unknown>, path: string): [number, string] => {
        const id = readConfigInteger(row.resId, `${path}.resId`, 1);
        return [id, typeof row.name === 'string' ? row.name.trim() : ''];
    };
    const resourceNames = new Map([
        ...readRows(items, 'item', readResource),
        ...readRows(roleProperties, 'roleProperty', readResource),
    ]);

    const monsterGroupByLevelId = new Map<number, readonly TerritoryGuardMonster[]>();
    for (const row of levelRows) {
        if (row.levelMonsterGroup.length === 0) continue;
        monsterGroupByLevelId.set(row.levelId, row.levelMonsterGroup.map((monster) => {
            const card = monsters.get(monster.monsterId);
            return {
                ...monster,
                headIcon: card?.headIcon ?? '',
                ...(card
                    ? {
                        info: buildTerritoryMonsterInfo({
                            monsterId: monster.monsterId,
                            name: card.name,
                            unitMaxHp: card.unitMaxHp,
                            unitAttack: card.unitAttack,
                            unitAttackInterval: card.unitAttackInterval,
                            unitAttackRange: card.unitAttackRange,
                            unitMoveSpeed: card.unitMoveSpeed,
                            attackDescription: monsterAttackDescriptionOf(pvpCardByName.get(card.name.trim()), skillDescById),
                        }),
                    }
                    : {}),
            };
        }));
    }

    const projectCard = (cardId: number, level = 1): TerritoryCampaignEnemy => {
        const pvpCard = pvpCardsById.get(cardId);
        const monster = monsters.get(cardId);
        const name = pvpCard?.name ?? monster?.name ?? `怪物 ${cardId}`;
        const battleCard = pvpCard ?? pvpCardByName.get(name.trim());
        return {
            cardId,
            ...(battleCard ? { pvpCardId: battleCard.id } : {}),
            name,
            level,
            headIcon: pvpCard?.headIcon || monster?.headIcon || '',
            ...(battleCard ? { description: battleCard.description } : {}),
        };
    };

    const stages = levelRows
        .filter((row) => row.levelChapter === chapterId)
        .map((row): TerritoryCampaignStage => {
            const mode = row.levelMod === 2 ? 'defence' : 'match';
            const team = mode === 'match'
                ? npcTeams
                    .filter((team) => (team.npcTeamType === NpcTeamType.ChapterMatch
                        || team.npcTeamType === NpcTeamType.OutpostMatch)
                        && teamMatchesLevel(team, row.levelId))
                    .sort((a, b) => a.npcTeamId - b.npcTeamId)[0]
                : row.bossTeamId === null ? undefined : teams.get(row.bossTeamId);
            const waves = mode === 'defence'
                ? projectDefenceWaves(waveRows.filter((wave) => wave.startId === row.levelModValue), projectCard)
                : [];
            const teamEnemies = team ? team.npcCard.map(({ cardID, level }) => projectCard(cardID, level)) : [];
            const enemies = new Map<string, TerritoryCampaignEnemy>();
            for (const enemy of [...teamEnemies, ...waves.map((wave) => projectCard(wave.monsterId))]) {
                const key = enemy.pvpCardId ? `pvp:${enemy.pvpCardId}` : `monster:${enemy.cardId}`;
                const previous = enemies.get(key);
                if (!previous || enemy.level > previous.level) enemies.set(key, enemy);
            }
            const teamCardIds = new Set(teamEnemies.flatMap((enemy) => enemy.pvpCardId ? [enemy.pvpCardId] : []));
            return {
                levelId: row.levelId,
                chapterId: row.levelChapter,
                stage: row.chapterStage,
                mode,
                isBoss: mode === 'defence',
                enemyTeamIds: team ? [team.npcTeamId] : [],
                enemyTeamCardIds: team ? [Array.from(teamCardIds)] : [],
                opponentCount: 1,
                enemies: Array.from(enemies.values()),
                waves,
                idleRewards: row.idleReward.map((reward) => ({
                    resId: reward.resId,
                    name: resourceNames.get(reward.resId) || `资源 ${reward.resId}`,
                    amount: reward.number,
                    probability: reward.pro,
                })),
                ...(row.idleRewardShow ? { idleRewardShow: row.idleRewardShow } : {}),
                ...(row.idleDesc ? { idleDesc: row.idleDesc } : {}),
                staminaCost: row.levelCost,
                openGrideTime: row.openGrideTime,
                gradeProModifier: row.gradeProModifier,
                hpRate: 1,
                attackRate: 1,
            };
        })
        .sort((a, b) => a.stage - b.stage || a.levelId - b.levelId);

    return { stages, playerCardCount: enabledCards.length, monsterGroupByLevelId };
}
