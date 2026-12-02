import { readConfigArray, readConfigInteger, readConfigNumber, readConfigObject, readConfigText } from '../../../core/config/ConfigValue';
import { asRow } from '../../../core/table/RowParse';

/**
 * 参与抽卡权重调整的品质键。
 *
 * 与 `pvpTile.rarityWeights` / `pvpCard.rarity` 是同一套词表（`ZCCardRarity`），
 * 这里单独声明是为了不让 `territory/model` 反向依赖 `zcds/model`。两边都改时必须同改，
 * 守卫见 `tests/zcds-npc-rarity-modifier.test.ts`「品质键词表两处一致」。
 */
export const TERRITORY_CARD_RARITY_KEYS = [1, 2, 3, 4] as const;
export type TerritoryCardRarityKey = (typeof TERRITORY_CARD_RARITY_KEYS)[number];

/**
 * `levelInfo.gradeProModifier`：品级 → 抽卡权重**乘数**。
 *
 * 缺省 / 0 / 非正数 ⇒ 1（表说明的「0 = 没变化」）。只作用于 **NPC 席位**，
 * 计算方式见 `applyPvpRarityModifier`（`zcds/model/ZCPvpTileRules.ts`）。
 */
export type TerritoryGradeProModifier = Partial<Record<TerritoryCardRarityKey, number>>;

/** 领地/冒险入口用到的 PVE 表行投影。 */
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
}

interface TerritoryCardRow {
    id: number;
    name: string;
    enabled: boolean;
    headIcon: string;
    description: string;
}

interface TerritoryNpcTeamRow {
    npcTeamId: number;
    npcTeamType: number;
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
    restMonsterNum: number;
    monsterType?: number;
}

interface TerritoryRewardRow {
    resId: number;
    number: number;
    /** 万分比概率。 */
    pro: number;
}

/**
 * 一关的守护怪（宝箱面板守护怪格用）。
 *
 * `monsterId` 与 `headIcon` 都是 `monsterCard` 的域：前者是 `id`（`50001+`），
 * 后者是 `monsterCard.headIcon` —— **原样透传**，两种写法都可能出现（2026-11-23 起）：
 * 图标名（`兵种_头像_豌豆游侠`，走 `icon.json`）或直路径（`icons/cardHead/wandouyouxia`）。
 * 页面统一交给 `HeadArt.loadHeadIconFrame` / `createIconArtResolver` 解析，别在这里拆字符串。
 */
export interface TerritoryGuardMonster {
    readonly monsterId: number;
    /** 空串 = 这只怪没配头像 / 表里查不到；面板保留占位图，不整格隐藏。 */
    readonly headIcon: string;
    /** `levelMonsterGroup[].number`（这批怪的数量）；缺省 / 0 ⇒ 面板不显示数量行。 */
    readonly count?: number;
}

export const TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK = 8;
export const TERRITORY_LEVEL_AUTO_START_FALLBACK = true;

function readGameConfigNumber(rows: unknown, key: string): number | undefined {
    const row = optionalList(rows).map(asRow).find((entry) => entry?.key === key);
    const raw = row?.value;
    const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function readTerritoryIdleRewardMaxHours(
    rows: unknown,
    fallback = TERRITORY_IDLE_REWARD_MAX_HOURS_FALLBACK,
): number {
    const value = readGameConfigNumber(rows, 'idleRewardMaxHour');
    return value > 0 ? Math.floor(value) : fallback;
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
    /** 同名映射到战斗运行时 pvpCard；存在时可直接构建本地 PVE 敌方卡组。 */
    pvpCardId?: number;
    name: string;
    level: number;
    /** 敌军头像路径（`pvpCard.headIcon`）。可选：老夹具/查不到时不写。 */
    headIcon?: string;
    /** 敌方说明（`pvpCard.description`）。可选：查不到时不写。 */
    description?: string;
}

export interface TerritoryCampaignWave {
    waveId: number;
    showAtSeconds: number;
    monsterId: number;
    pvpCardId?: number;
    monsterName: string;
    monsterSize: number;
    monsterCount: number;
    hpRate: number;
    attackRate: number;
    restMonsterNum: number;
    /** 本波是不是 BOSS 波（`monsterType=3`；表里没这一列时按「最后一波」兜底）。 */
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
    /** 本关实际参战的 NPC 队伍。 */
    enemyTeamId: number | null;
    enemyTeamIds: number[];
    /** 本关唯一 NPC 队伍映射出的 PVP 卡牌 ID。 */
    enemyTeamCardIds: number[][];
    /** 领地关卡统一为玩家对一名 AI。 */
    opponentCount: 1;
    enemies: TerritoryCampaignEnemy[];
    waves: TerritoryCampaignWave[];
    idleRewards: TerritoryCampaignReward[];
    staminaCost: number;
    /**
     * `levelInfo.openGrideTime`：本关「NPC 翻地块频率」（秒，0 = 不额外限速，按全局 2.8s）。
     *
     * **只管战斗内 NPC 点地块的最小间隔**（两次点击之间的间距，计时从第一次翻格之后开始），
     * 与领地格子的「探索中」时长**没有任何关系** —— 后者是地图配置自己的
     * `site.unlock.exploreSeconds`（`TerritoryMapConfig`，缺省 2 秒，走 `TerritoryProgress` 的倒计时）。
     * 之前这里把同一列也喂给 `exploreSeconds`，导致「把 NPC 调慢到 10 秒，
     * 领地通关后开那一格也要等 10 秒」，已拆开。
     */
    openGrideTime: number;
    /**
     * `levelInfo.gradeProModifier`：NPC 翻地块抽卡的品质权重乘数。
     *
     * 只影响 **NPC 席位**，玩家抽卡仍走 `pvpTile.rarityWeights` 原表。
     * 缺省（`undefined`）⇒ 不调整：塔防关卡与该列留空的关卡都是这一条。
     */
    gradeProModifier?: TerritoryGradeProModifier;
    hpRate: number;
    attackRate: number;
}

function optionalList(value: unknown): readonly unknown[] {
    return Array.isArray(value) ? value : [];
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

const TERRITORY_RARITY_BY_KEY: Readonly<Record<string, TerritoryCardRarityKey>> = {
    green: 1, blue: 2, purple: 3, gold: 4,
    '1': 1, '2': 2, '3': 3, '4': 4,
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
        levelMonsterGroup: optionalList(row.levelMonsterGroup).flatMap((value) => {
            const monster = asRow(value);
            if (!monster || !isPositiveInteger(monster.monsterId)) return [];
            const { monsterId, number: count } = monster;
            return [isPositiveInteger(count) ? { monsterId, count } : { monsterId }];
        }),
        idleReward: optionalList(row.idleReward).flatMap((value) => {
            const reward = asRow(value);
            if (!reward) return [];
            const { resId, number, pro } = reward;
            return isPositiveInteger(resId) && isPositiveInteger(number) && isPositiveInteger(pro)
                ? [{ resId, number, pro }] : [];
        }),
    };
}

function readCard(row: Record<string, unknown>, path: string): TerritoryCardRow {
    const id = readConfigInteger(row.id, `${path}.id`, 1);
    return {
        id,
        name: readConfigText(row.name, `${path}(id=${id}).name`),
        enabled: readConfigInteger(row.enabled, `${path}(id=${id}).enabled`, 0, 1) === 1,
        headIcon: typeof row.headIcon === 'string' ? row.headIcon : '',
        description: typeof row.description === 'string' ? row.description : '',
    };
}

function readNpcTeam(row: Record<string, unknown>, path: string): TerritoryNpcTeamRow {
    const npcTeamId = readConfigInteger(row.npcTeamId, `${path}.npcTeamId`, 1);
    path = `npcTeam(npcTeamId=${npcTeamId})`;
    return {
        npcTeamId,
        npcTeamType: readConfigInteger(row.npcTeamType, `${path}.npcTeamType`, 1, 3),
        npcTeamMatch: optionalList(row.npcTeamMatch).filter(isPositiveInteger),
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
        restMonsterNum: readConfigInteger(row.restMonsterNum, `${path}.restMonsterNum`, 0),
        monsterType: row.monsterType == null ? undefined
            : readConfigInteger(row.monsterType, `${path}.monsterType`, 1, 3),
    };
}

function teamMatchesLevel(team: TerritoryNpcTeamRow, levelId: number): boolean {
    const values = team.npcTeamMatch;
    if (!values.length) return false;
    if (values.length === 1) return values[0] === levelId;
    const min = Math.min(values[0], values[1]);
    const max = Math.max(values[0], values[1]);
    return levelId >= min && levelId <= max;
}

// Keep the final wave as the boss when older rows omit an explicit boss.
function projectDefenceWaves(
    rows: readonly TerritoryDefenceWaveRow[],
    projectCard: (cardId: number, level?: number) => TerritoryCampaignEnemy,
): TerritoryCampaignWave[] {
    const sorted = rows.slice().sort((a, b) => a.waveId - b.waveId);
    const declared = sorted.some((wave) => wave.monsterType === 3);
    const lastIndex = sorted.length - 1;
    return sorted.map((wave, index): TerritoryCampaignWave => {
        const enemy = projectCard(wave.monsterId);
        return {
            waveId: wave.waveId,
            showAtSeconds: wave.waveShowTime,
            monsterId: wave.monsterId,
            ...(enemy.pvpCardId ? { pvpCardId: enemy.pvpCardId } : {}),
            monsterName: enemy.name,
            monsterSize: wave.monsterSize,
            monsterCount: wave.monsterNum,
            hpRate: wave.hpRate,
            attackRate: wave.atkRate,
            restMonsterNum: wave.restMonsterNum,
            isBoss: declared ? wave.monsterType === 3 : index === lastIndex,
        };
    });
}

/** Validates published rows once before joining the chapter and patrol data. */
export function buildTerritoryCampaign(
    levels: unknown,
    monsterCards: unknown,
    npcTeamTable: unknown,
    playerCards: unknown,
    chapterId: number,
    defenceWaves: unknown = [],
    items: unknown = [],
    roleProperties: unknown = [],
): {
    stages: TerritoryCampaignStage[];
    playerCardCount: number;
    monsterGroupByLevelId: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
} {
    const levelRows = readRows(levels, 'levelInfo', readLevel);
    const monsters = new Map(readRows(monsterCards, 'monsterCard', readCard).map((row) => [row.id, row]));
    const npcTeams = readRows(npcTeamTable, 'npcTeam', readNpcTeam);
    const teams = new Map(npcTeams.map((row) => [row.npcTeamId, row]));
    const pvpCards = readRows(playerCards, 'pvpCard', readCard);
    const pvpCardsById = new Map(pvpCards.map((row) => [row.id, row]));
    const enabledCards = pvpCards.filter((card) => card.enabled);
    const pvpCardByName = new Map(enabledCards.map((card) => [card.name.trim(), card]));
    const waveRows = readRows(defenceWaves, 'defenceModWave', readWave);

    const readResource = (row: Record<string, unknown>, path: string): [number, string] => {
        const id = readConfigInteger(row.resId, `${path}.resId`, 1);
        return [id, readConfigText(row.name, `${path}(resId=${id}).name`)];
    };
    const resourceNames = new Map([
        ...readRows(items, 'item', readResource),
        ...readRows(roleProperties, 'roleProperty', readResource),
    ]);

    const monsterGroupByLevelId = new Map<number, readonly TerritoryGuardMonster[]>();
    for (const row of levelRows) {
        if (row.levelMonsterGroup.length === 0) continue;
        monsterGroupByLevelId.set(row.levelId, row.levelMonsterGroup.map((monster) => ({
            ...monster,
            headIcon: monsters.get(monster.monsterId)?.headIcon ?? '',
        })));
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
            description: battleCard?.description ?? '',
        };
    };

    const stages = levelRows
        .filter((row) => row.levelChapter === chapterId)
        .map((row): TerritoryCampaignStage => {
            const mode = row.levelMod === 2 ? 'defence' : 'match';
            const team = mode === 'match'
                ? npcTeams
                    .filter((team) => (team.npcTeamType === 1 || team.npcTeamType === 3)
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
                enemyTeamId: team?.npcTeamId ?? null,
                enemyTeamIds: team ? [team.npcTeamId] : [],
                enemyTeamCardIds: team ? [[...teamCardIds]] : [],
                opponentCount: 1,
                enemies: [...enemies.values()],
                waves,
                idleRewards: row.idleReward.map((reward) => ({
                    resId: reward.resId,
                    name: resourceNames.get(reward.resId) ?? `资源 ${reward.resId}`,
                    amount: reward.number,
                    probability: reward.pro,
                })),
                staminaCost: row.levelCost,
                openGrideTime: row.openGrideTime,
                gradeProModifier: row.gradeProModifier,
                // The level table has no global rates. Defence waves carry their own rates.
                hpRate: 1,
                attackRate: 1,
            };
        })
        .sort((a, b) => a.stage - b.stage || a.levelId - b.levelId);

    return { stages, playerCardCount: enabledCards.length, monsterGroupByLevelId };
}
