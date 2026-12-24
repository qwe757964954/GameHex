import { readConfigArray, readConfigInteger, readConfigNumber, readConfigObject, readConfigText } from '../../../core/config/ConfigValue';
import { asRow, parseRows } from '../../../core/table/RowParse';
import { ZCCardRarity, ZCCardType } from '../../generated/refGen/ZCConfigEnums';
import { buildTerritoryMonsterInfo, type ITerritoryMonsterInfo } from './TerritoryMonsterInfo';
import { parseTerritoryStageBuildingShow, parseTerritoryStageRewardShow } from './TerritoryStageReward';

/**
 * `levelInfo.gradeProModifier`：品级 → 抽卡权重**乘数**。
 *
 * 键与 `pvpTile.rarityWeights` / `pvpCard.rarity` 共用生成的 `ZCCardRarity`，
 * 领地模块不再另建词表。缺省 / 0 / 非正数 ⇒ 1（表说明的「0 = 没变化」）。
 * 只作用于 **NPC 席位**，计算方式见 `applyPvpRarityModifier`（`zcds/model/ZCPvpTileRules.ts`）。
 */
export type TerritoryGradeProModifier = Partial<Record<ZCCardRarity, number>>;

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
    /** `levelInfo.idleRewardShow`：关卡挂机奖励展示（策划手写的一句话，可为空）。 */
    idleRewardShow: string;
    /** `levelInfo.idleDesc`：关卡目标描述（异步据点弹窗的「据点描述」用它）。 */
    idleDesc: string;
}

interface TerritoryCardRow {
    isMine: boolean;
    id: number;
    name: string;
    enabled: boolean;
    headIcon: string;
    description: string;
    /** 下面五列读给「守护怪小卡详情」（`monsterCard.unit*`）；`pvpCard` 行缺列按 0。 */
    unitMaxHp: number;
    unitAttack: number;
    unitAttackInterval: number;
    unitAttackRange: number;
    unitMoveSpeed: number;
    /** 普攻技能 id（`pvpCard.unitSkillId` → `pvpSkill.desc`，给守护怪说明取文案）；缺列按 0。 */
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
    /** 场景剩余提前出怪：场上剩余（含本波未出队列）≤ 该值时不等 time 提前出本波；0 走清场兜底。 */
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
    /**
     * 小卡详情（名字 + 五行属性）。
     *
     * 可选：老夹具 / 老 bundle 的 `monsterGroupByLevelId` 里没有这一项 ⇒
     * 面板点开时按「查不到这只怪」处理（`info` 缺省 = 浮层不开，卡片本身照常显示）。
     */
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
    monsterSize: number;
    monsterCount: number;
    hpRate: number;
    attackRate: number;
    /** 本波是不是 BOSS 波（`monsterType=3`；表里没这一列时按「最后一波」兜底）。 */
    isBoss: boolean;
    /** `restMonsterNum`：场景剩余提前出怪阈值，>0 才写（0/缺省沿用清场才提前）。 */
    restMonsterNum?: number;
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
    /** 本关实际参战的 NPC 队伍 ID（当前每关一支）。 */
    enemyTeamIds: number[];
    /** 本关唯一 NPC 队伍映射出的 PVP 卡牌 ID。 */
    enemyTeamCardIds: number[][];
    /** 领地关卡统一为玩家对一名 AI。 */
    opponentCount: 1;
    enemies: TerritoryCampaignEnemy[];
    waves: TerritoryCampaignWave[];
    idleRewards: TerritoryCampaignReward[];
    /**
     * `levelInfo.idleRewardShow`：关卡界面「占据奖励」要显示的策划文案
     * （如 `征收银币+10，解锁【商店】【天赋】`）。
     *
     * 空串 / 缺省 ⇒ `buildTerritoryLevelInfo` 退回按 `idleRewards` 里的硬币拼
     * 「【征收】+N 银币」——老夹具与没配这一列的关卡都走兜底。
     */
    readonly idleRewardShow?: string;
    /**
     * `levelInfo.idleDesc`：关卡目标描述（表头「关卡目标描述」，异步据点关配「战胜对手获得宝箱」）。
     *
     * 只给异步据点弹窗的「据点描述」用；主线关卡界面仍是固定文案 `levelObjective`。
     * 空串 / 缺省 ⇒ 弹窗隐藏那一行。
     */
    readonly idleDesc?: string;
    /**
     * `levelFirstPassReward.firstPassRewardShow`：该关领地上空格子要展示的首通奖励图标名
     * （按格号升序落位，每格 1 个；见 `model/TerritoryStageReward`）。
     *
     * 空 / 缺省 ⇒ 这关没有奖励展示（老夹具 / 未配展示列）。
     */
    readonly firstPassRewardShow?: readonly string[];
    /**
     * `levelFirstPassReward.firstPassBuildingShow`：该关领地上空格要展示的装饰建筑 id
     * （`build.json` 的 `buildId`；按格号升序优先占前 N 格，每格 1 个，通过后保留；见 `model/TerritoryStageReward`）。
     *
     * 空 / 缺省 ⇒ 这关没有展示建筑（老夹具 / 未配展示列）。
     */
    readonly firstPassBuildingShow?: readonly number[];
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
        // 只做展示的策划文案（`PVP-关卡.xlsx`「关卡挂机奖励展示」）：缺列 / 非字符串一律空串，
        // 不阻断整章加载；空串的消费方自己走兜底（见 `TerritoryProjection.buildTerritoryLevelInfo`）。
        idleRewardShow: typeof row.idleRewardShow === 'string' ? row.idleRewardShow.trim() : '',
        // `PVP-关卡.xlsx`「关卡目标描述」列：异步据点弹窗的「据点描述」正文（如「战胜对手获得宝箱」）。
        idleDesc: typeof row.idleDesc === 'string' ? row.idleDesc.trim() : '',
    };
}

function readCard(row: Record<string, unknown>, path: string): TerritoryCardRow {
    const id = readConfigInteger(row.id, `${path}.id`, 1);
    // 属性列只给「守护怪小卡详情」用，缺列 / 非数字一律 0（`pvpCard` 与老夹具都没有这几列，
    // 不能为了它们把整章解析打断）。
    const optionalNumber = (value: unknown): number => (
        typeof value === 'number' && Number.isFinite(value) ? value : 0
    );
    return {
        id,
        isMine: row.type === ZCCardType.Mine,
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

/**
 * `pvpSkill` 行 → `skillId → desc`（普攻描述列）。
 *
 * 容忍缺表 / 旧夹具：只认带整数 `skillId` 与非空字符串 `desc` 的对象行，其余跳过。
 */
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

/**
 * 守护怪普攻说明：优先取**同名 pvpCard** 的普攻行（`unitSkillId`）对应的 `pvpSkill.desc`。
 *
 * 怪物卡自身的 `unitSkillId` 多是旧通用技能（如 30151 弓兵普攻被多张卡共用），
 * 一行只存得了一段描述，故按「卡牌 → 自己的普攻行」取；没有同名卡（精英/领主怪行）
 * 时退回怪物行自己的 `unitSkillId` → `pvpSkill.desc`；仍没有 ⇒ 空串，
 * 由 `buildTerritoryMonsterInfo` 退回「卡名 + 普攻」。
 */
function monsterAttackDescriptionOf(
    sameNamePvpCard: TerritoryCardRow | undefined,
    monsterCard: TerritoryCardRow,
    skillDescById: ReadonlyMap<number, string>,
): string {
    const skillId = sameNamePvpCard?.unitSkillId || monsterCard.unitSkillId;
    return skillId ? skillDescById.get(skillId) ?? '' : '';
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
        restMonsterNum: row.restMonsterNum == null ? 0
            : readConfigInteger(row.restMonsterNum, `${path}.restMonsterNum`, 0),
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

// Keep the final wave as the boss when older rows omit an explicit boss.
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
            ...(wave.restMonsterNum > 0 ? { restMonsterNum: wave.restMonsterNum } : {}),
        };
    });
}

/**
 * `levelFirstPassReward` 表 → `levelId → firstPassRewardShow`（图标名数组）。
 *
 * 缺表 / 缺列 / 非法 JSON 均跳过（不阻断整章加载）；空数组不入表，消费方按「没有展示」处理。
 */
export function readTerritoryFirstPassRewardShows(rows: unknown): ReadonlyMap<number, readonly string[]> {
    const map = new Map<number, readonly string[]>();
    let list: unknown[];
    try {
        list = readConfigArray(rows, 'levelFirstPassReward');
    } catch {
        return map;
    }
    for (const value of list) {
        const row = asRow(value);
        if (!row) continue;
        const levelId = Number(row.levelId);
        if (!Number.isSafeInteger(levelId) || levelId <= 0) continue;
        const icons = parseTerritoryStageRewardShow(row.firstPassRewardShow);
        if (icons.length > 0) map.set(levelId, icons);
    }
    return map;
}

/**
 * `levelFirstPassReward` 表 → `levelId → firstPassBuildingShow`（展示建筑 id 数组）。
 *
 * 缺列 / 缺表 / 非法 JSON 均跳过；空数组不入表，消费方按「没有展示建筑」处理。
 */
export function readTerritoryFirstPassBuildingShows(rows: unknown): ReadonlyMap<number, readonly number[]> {
    const map = new Map<number, readonly number[]>();
    let list: unknown[];
    try {
        list = readConfigArray(rows, 'levelFirstPassReward');
    } catch {
        return map;
    }
    for (const value of list) {
        const row = asRow(value);
        if (!row) continue;
        const levelId = Number(row.levelId);
        if (!Number.isSafeInteger(levelId) || levelId <= 0) continue;
        const ids = parseTerritoryStageBuildingShow(row.firstPassBuildingShow);
        if (ids.length > 0) map.set(levelId, ids);
    }
    return map;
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
    pvpSkills: unknown = [],
    firstPassRewards: unknown = [],
): {
    stages: TerritoryCampaignStage[];
    playerCardCount: number;
    monsterGroupByLevelId: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
} {
    const firstPassRewardShowByLevel = readTerritoryFirstPassRewardShows(firstPassRewards);
    const firstPassBuildingShowByLevel = readTerritoryFirstPassBuildingShows(firstPassRewards);
    const levelRows = readRows(levels, 'levelInfo', readLevel);
    const monsters = new Map(readRows(monsterCards, 'monsterCard', readCard).map((row) => [row.id, row]));
    // 排位队伍按段位匹配。共享表仍逐行校验，章节匹配和塔防都只消费领地队伍。
    const npcTeams = readRows(npcTeamTable, 'npcTeam', readNpcTeam)
        .filter((team) => team.npcTeamType !== NpcTeamType.RankMatch);
    const teams = new Map(npcTeams.map((row) => [row.npcTeamId, row]));
    const pvpCards = readRows(playerCards, 'pvpCard', readCard);
    const pvpCardsById = new Map(pvpCards.map((row) => [row.id, row]));
    const enabledCards = pvpCards.filter((card) => card.enabled);
    const mine = enabledCards.find((card) => card.isMine);
    const pvpCardByName = new Map(enabledCards.map((card) => [card.name.trim(), card]));
    const waveRows = readRows(defenceWaves, 'defenceModWave', readWave);
    const skillDescById = readTerritorySkillDescriptions(pvpSkills);

    const readResource = (row: Record<string, unknown>, path: string): [number, string] => {
        const id = readConfigInteger(row.resId, `${path}.resId`, 1);
        // 只用于展示的奖励名：缺名/非字符串走调用处的「资源 <id>」兜底，不阻断整章加载。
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
                // 查不到这一行（表里没这只怪）⇒ 不带 info：卡片只显示占位头像，点开也不弹面板。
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
                            attackDescription: monsterAttackDescriptionOf(pvpCardByName.get(card.name.trim()), card, skillDescById),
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
        // 精英/领主是 monsterCard 独占行（没有同名 pvpCard），战斗侧按卡表目录（monsterCards）直接取它
        // 作为敌方卡；非战斗怪（主城/金矿缺 unit* 列）不参与兜底。
        const battleMonster = monster && monster.unitMaxHp > 0 && monster.unitAttack > 0 && monster.unitMoveSpeed > 0
            ? monster : undefined;
        const battleCard = pvpCard ?? pvpCardByName.get(name.trim()) ?? battleMonster;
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
            // 塔防队伍会裁剪敌方牌池。保底金矿格只接受启用的金矿卡，不能只在预览中补卡。
            if (mode === 'defence' && team && mine && !teamEnemies.some((enemy) => enemy.pvpCardId === mine.id)) {
                teamEnemies.push(projectCard(mine.id));
            }
            const enemies = new Map<string, TerritoryCampaignEnemy>();
            for (const enemy of [...teamEnemies, ...waves.map((wave) => projectCard(wave.monsterId))]) {
                const key = enemy.pvpCardId ? `pvp:${enemy.pvpCardId}` : `monster:${enemy.cardId}`;
                const previous = enemies.get(key);
                if (!previous || enemy.level > previous.level) enemies.set(key, enemy);
            }
            const teamCardIds = new Set(teamEnemies.flatMap((enemy) => enemy.pvpCardId ? [enemy.pvpCardId] : []));
            const firstPassRewardShow = firstPassRewardShowByLevel.get(row.levelId);
            const firstPassBuildingShow = firstPassBuildingShowByLevel.get(row.levelId);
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
                // 空串不落键：老夹具 / 未配展示文案的关卡保持「没有这一项」的结构。
                ...(row.idleRewardShow ? { idleRewardShow: row.idleRewardShow } : {}),
                ...(row.idleDesc ? { idleDesc: row.idleDesc } : {}),
                ...(firstPassRewardShow ? { firstPassRewardShow } : {}),
                ...(firstPassBuildingShow ? { firstPassBuildingShow } : {}),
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
