import { asRow } from '../../../core/table/RowParse';
import { ZCCardRarity, ZCCardType } from '../../generated/refGen/ZCConfigEnums';
import { FEATURE_URL } from '../../main/MainFeatureKeys';
import { toCount } from '../../net/RequestGuard';
import { ZCGameEntryMode, type ZCGameEntryParams } from '../../zcds/application/ZCGameEntry';

/** 材料副本类型枚举（与 `itemBattleConfig.dungeonType` 一致）。 */
export enum ItemBattleType {
    Wall = 1,
    Equip = 2,
    Gold = 3,
    Treasure = 4,
}

export interface IItemBattleMeta {
    readonly type: ItemBattleType;
    readonly title: string;
    readonly objective: string;
    readonly description: string;
    readonly previewRewardResIds: readonly number[];
}

export const ITEM_BATTLE_META: Readonly<Record<ItemBattleType, IItemBattleMeta>> = Object.freeze({
    [ItemBattleType.Wall]: {
        type: ItemBattleType.Wall,
        title: '城墙副本',
        objective: '抵御全部 10 波怪物进攻，击败最终首领即可通关',
        description: '挑战城墙副本获取养成与强化材料，通关当前层后解锁下一层',
        previewRewardResIds: [10901, 10011, 10017, 16014, 7],
    },
    [ItemBattleType.Equip]: {
        type: ItemBattleType.Equip,
        title: '装备副本',
        objective: '抵御全部 10 波怪物进攻，击败最终首领即可通关',
        description: '挑战装备副本获取装备与升级图纸，通关当前层后解锁下一层',
        previewRewardResIds: [14601, 10011, 10017, 10012, 7],
    },
    [ItemBattleType.Gold]: {
        type: ItemBattleType.Gold,
        title: '金矿副本',
        objective: '抵御全部 10 波怪物进攻，击败最终首领即可通关',
        description: '挑战金矿副本获取大量银币与金矿升级卡，通关当前层后解锁下一层',
        previewRewardResIds: [7, 18002],
    },
    [ItemBattleType.Treasure]: {
        type: ItemBattleType.Treasure,
        title: '宝物藏品副本',
        objective: '抵御全部 10 波怪物进攻，击败最终首领即可通关',
        description: '挑战宝物藏品副本获取珍稀养成材料，通关当前层后解锁下一层',
        previewRewardResIds: [14011, 10011, 16014, 10012, 7],
    },
});

const FEATURE_URL_TO_TYPE: Readonly<Record<string, ItemBattleType>> = Object.freeze({
    [FEATURE_URL.DungeonWall]: ItemBattleType.Wall,
    [FEATURE_URL.DungeonEquip]: ItemBattleType.Equip,
    [FEATURE_URL.DungeonGold]: ItemBattleType.Gold,
});

const TYPE_TO_FEATURE_URL: Readonly<Partial<Record<ItemBattleType, string>>> = Object.freeze({
    [ItemBattleType.Wall]: FEATURE_URL.DungeonWall,
    [ItemBattleType.Equip]: FEATURE_URL.DungeonEquip,
    [ItemBattleType.Gold]: FEATURE_URL.DungeonGold,
});

export function isItemBattleType(value: unknown): value is ItemBattleType {
    return value === ItemBattleType.Wall
        || value === ItemBattleType.Equip
        || value === ItemBattleType.Gold
        || value === ItemBattleType.Treasure;
}

export function itemBattleTypeForFeatureUrl(url: string): ItemBattleType | null {
    return Object.prototype.hasOwnProperty.call(FEATURE_URL_TO_TYPE, url)
        ? FEATURE_URL_TO_TYPE[url] : null;
}

export function featureUrlForItemBattleType(type: ItemBattleType): string | null {
    return TYPE_TO_FEATURE_URL[type] ?? null;
}

export interface IItemBattleUnlockCondition {
    readonly chapter: number;
    readonly cellId: number;
}

export interface IItemBattleStageRow {
    readonly battleId: number;
    readonly type: ItemBattleType;
    readonly order: number;
    readonly condition?: IItemBattleUnlockCondition;
}

export interface IItemBattleProgress {
    readonly minOrder: number;
    readonly maxOrder: number;
    readonly unlockedOrder: number;
    readonly selectedOrder: number;
    readonly clearedCount: number;
    readonly totalCount: number;
    readonly isAllCleared: boolean;
    readonly canPrev: boolean;
    readonly canNext: boolean;
    readonly stage: IItemBattleStageRow | null;
}

export interface IItemBattleStageBattleSpec {
    readonly levelId: number;
    readonly staminaCost: number;
    readonly pve: NonNullable<ZCGameEntryParams['pve']>;
}

/** 去除导表列名可能携带的不可见零宽字符（如 `itemBattleConfig.json` 中的 `\u200c`）。 */
function normalizeRowKeys(raw: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
        const clean = key.replace(/[\u200b-\u200d\ufeff]/g, '').trim();
        if (clean) out[clean] = value;
    }
    return out;
}

function toPositiveInt(value: unknown): number {
    const num = Number(value);
    return Number.isSafeInteger(num) && num > 0 ? num : 0;
}

function parseCondition(raw: unknown): IItemBattleUnlockCondition | undefined {
    const row = asRow(raw);
    if (!row) return undefined;
    const chapter = toPositiveInt(row.chapter);
    const cellId = toPositiveInt(row.cellId);
    if (chapter <= 0 || cellId <= 0) return undefined;
    return { chapter, cellId };
}

/**
 * 解析 `itemBattleConfig` 配表：按 `dungeonType` 分组、按 `dungeonOrder` 升序排列。
 * 兼容列名带 `\u200c` 零宽字符的导表文件；坏行跳过不阻断。
 */
export function parseItemBattleConfigRows(
    rows: unknown,
): ReadonlyMap<ItemBattleType, readonly IItemBattleStageRow[]> {
    const grouped = new Map<ItemBattleType, Map<number, IItemBattleStageRow>>();
    if (!Array.isArray(rows)) return new Map();
    for (const entry of rows) {
        const raw = asRow(entry);
        if (!raw) continue;
        const row = normalizeRowKeys(raw);
        const battleId = toPositiveInt(row.battleId);
        const type = toPositiveInt(row.dungeonType);
        const order = toPositiveInt(row.dungeonOrder);
        if (battleId <= 0 || order <= 0 || !isItemBattleType(type)) continue;
        const condition = parseCondition(row.dungeonConId);
        const bucket = grouped.get(type) ?? new Map<number, IItemBattleStageRow>();
        bucket.set(order, {
            battleId,
            type,
            order,
            ...(condition ? { condition } : {}),
        });
        grouped.set(type, bucket);
    }
    const result = new Map<ItemBattleType, readonly IItemBattleStageRow[]>();
    for (const [type, bucket] of grouped.entries()) {
        const sorted = Array.from(bucket.values()).sort((a, b) => a.order - b.order);
        result.set(type, sorted);
    }
    return result;
}

/** 归一化服务端返回的 `CmdItemBattleInfo[]` 为 `type → level`。 */
export function parseItemBattleInfos(
    items: readonly CmdItemBattleInfo[] | null | undefined,
): ReadonlyMap<ItemBattleType, number> {
    const map = new Map<ItemBattleType, number>();
    for (const item of Array.isArray(items) ? items : []) {
        if (!item) continue;
        const type = toCount(item.type);
        if (!isItemBattleType(type)) continue;
        map.set(type, toCount(item.level));
    }
    return map;
}

/** 合并服务端推送的 `CmdItemBattleSyncBroMsg.info`，返回新的不可变映射。 */
export function mergeItemBattleSyncInfo(
    current: ReadonlyMap<ItemBattleType, number>,
    info: CmdItemBattleInfo | null | undefined,
): ReadonlyMap<ItemBattleType, number> {
    if (!info) return current;
    const type = toCount(info.type);
    if (!isItemBattleType(type)) return current;
    const level = toCount(info.level);
    if (current.get(type) === level) return current;
    const next = new Map(current);
    next.set(type, level);
    return next;
}

/**
 * 计算某个材料副本的进度与当前选定关卡。
 * `serverLevel` 对应 `itemBattleConfig.dungeonOrder`（缺省或 0 按首关处理；超过最大关视为全通）。
 */
export function resolveItemBattleProgress(
    stages: readonly IItemBattleStageRow[],
    serverLevel: number | undefined,
    selectedOrder?: number | null,
): IItemBattleProgress {
    if (!stages.length) {
        return {
            minOrder: 0,
            maxOrder: 0,
            unlockedOrder: 0,
            selectedOrder: 0,
            clearedCount: 0,
            totalCount: 0,
            isAllCleared: false,
            canPrev: false,
            canNext: false,
            stage: null,
        };
    }
    const minOrder = stages[0].order;
    const maxOrder = stages[stages.length - 1].order;
    const rawLevel = typeof serverLevel === 'number' && Number.isFinite(serverLevel)
        ? Math.floor(serverLevel) : 0;
    const isAllCleared = rawLevel > maxOrder;
    const unlockedOrder = rawLevel <= 0
        ? minOrder
        : Math.min(Math.max(rawLevel, minOrder), maxOrder);
    const unlockedIndex = findStageIndexAtOrBefore(stages, unlockedOrder);
    const effectiveUnlockedOrder = stages[unlockedIndex].order;
    const clearedCount = isAllCleared ? stages.length : unlockedIndex;

    let chosenIndex = unlockedIndex;
    if (typeof selectedOrder === 'number' && Number.isFinite(selectedOrder)) {
        const clamped = Math.min(Math.max(Math.floor(selectedOrder), minOrder), effectiveUnlockedOrder);
        chosenIndex = findStageIndexAtOrBefore(stages, clamped);
    }
    const stage = stages[chosenIndex];
    return {
        minOrder,
        maxOrder,
        unlockedOrder: effectiveUnlockedOrder,
        selectedOrder: stage.order,
        clearedCount,
        totalCount: stages.length,
        isAllCleared,
        canPrev: chosenIndex > 0,
        canNext: chosenIndex < unlockedIndex,
        stage,
    };
}

function findStageIndexAtOrBefore(stages: readonly IItemBattleStageRow[], targetOrder: number): number {
    let best = 0;
    for (let index = 0; index < stages.length; index += 1) {
        if (stages[index].order <= targetOrder) best = index;
        else break;
    }
    return best;
}

/** 切换目标层级（在 `[minOrder, unlockedOrder]` 内按表项逐级步进）。 */
export function stepItemBattleOrder(
    stages: readonly IItemBattleStageRow[],
    currentOrder: number,
    unlockedOrder: number,
    delta: -1 | 1,
): number {
    if (!stages.length) return 0;
    const maxIndex = findStageIndexAtOrBefore(stages, unlockedOrder);
    const currentIndex = findStageIndexAtOrBefore(stages, currentOrder);
    const nextIndex = Math.min(Math.max(currentIndex + delta, 0), maxIndex);
    return stages[nextIndex].order;
}

const RARITY_BY_KEY: Readonly<Record<string, ZCCardRarity>> = Object.freeze({
    green: ZCCardRarity.Green,
    blue: ZCCardRarity.Blue,
    purple: ZCCardRarity.Purple,
    gold: ZCCardRarity.Gold,
    '1': ZCCardRarity.Green,
    '2': ZCCardRarity.Blue,
    '3': ZCCardRarity.Purple,
    '4': ZCCardRarity.Gold,
});

function parseGradeProModifier(value: unknown): Partial<Record<ZCCardRarity, number>> | undefined {
    const raw = asRow(value);
    if (!raw) return undefined;
    const result: Partial<Record<ZCCardRarity, number>> = {};
    for (const [key, factor] of Object.entries(raw)) {
        const rarity = RARITY_BY_KEY[key.trim()];
        if (rarity !== undefined && typeof factor === 'number' && Number.isFinite(factor) && factor > 0) {
            result[rarity] = factor;
        }
    }
    return Object.keys(result).length ? result : undefined;
}

interface IParsedCard {
    readonly id: number;
    readonly name: string;
    readonly enabled: boolean;
    readonly isMine: boolean;
    readonly isBattleMonster: boolean;
}

function indexCards(rows: unknown, isMonsterTable: boolean): Map<number, IParsedCard> {
    const map = new Map<number, IParsedCard>();
    if (!Array.isArray(rows)) return map;
    for (const entry of rows) {
        const row = asRow(entry);
        if (!row) continue;
        const id = toPositiveInt(row.id);
        const name = typeof row.name === 'string' ? row.name.trim() : '';
        if (id <= 0 || !name) continue;
        const hp = Number(row.unitMaxHp);
        const atk = Number(row.unitAttack);
        const spd = Number(row.unitMoveSpeed);
        map.set(id, {
            id,
            name,
            enabled: Number(row.enabled) === 1,
            isMine: row.type === ZCCardType.Mine,
            isBattleMonster: isMonsterTable && hp > 0 && atk > 0 && spd > 0,
        });
    }
    return map;
}

export interface IItemBattleTables {
    readonly levels: unknown;
    readonly npcTeams: unknown;
    readonly defenceWaves: unknown;
    readonly pvpCards: unknown;
    readonly monsterCards: unknown;
}

/** 读取单关体力消耗（`levelInfo.levelCost`）；查不到返回 0。 */
export function findItemBattleStaminaCost(levels: unknown, battleId: number): number {
    if (!Array.isArray(levels) || battleId <= 0) return 0;
    for (const entry of levels) {
        const row = asRow(entry);
        if (!row || toPositiveInt(row.levelId) !== battleId) continue;
        const cost = Number(row.levelCost);
        return Number.isFinite(cost) && cost > 0 ? Math.round(cost) : 0;
    }
    return 0;
}

/**
 * 为指定材料副本关卡构造塔防对局的 `ZCGameEntryParams['pve']` 数据。
 * 口径与 `TerritoryCampaignConfig` 的塔防关卡保持一致（`levelMod === 2`）。
 */
export function buildItemBattleStageSpec(
    stage: IItemBattleStageRow,
    tables: IItemBattleTables,
): IItemBattleStageBattleSpec | null {
    if (!Array.isArray(tables.levels)) return null;
    const levelRow = tables.levels
        .map(entry => asRow(entry))
        .find(row => row !== null && toPositiveInt(row.levelId) === stage.battleId);
    if (!levelRow) return null;

    const levelMod = toPositiveInt(levelRow.levelMod);
    const levelModValue = toPositiveInt(levelRow.levelModValue);
    const rawCost = Number(levelRow.levelCost);
    const staminaCost = Number.isFinite(rawCost) && rawCost > 0 ? Math.round(rawCost) : 0;
    const rawOpenGride = Number(levelRow.openGrideTime);
    const openGrideTime = Number.isFinite(rawOpenGride) && rawOpenGride > 0 ? rawOpenGride : 0;
    const gradeProModifier = parseGradeProModifier(levelRow.gradeProModifier);
    const bossTeamId = toPositiveInt(asRow(levelRow.extraCards)?.enemy);

    const pvpCards = indexCards(tables.pvpCards, false);
    const monsterCards = indexCards(tables.monsterCards, true);
    const enabledPvpCards = Array.from(pvpCards.values()).filter(card => card.enabled);
    const mineCard = enabledPvpCards.find(card => card.isMine);
    const pvpCardByName = new Map(enabledPvpCards.map(card => [card.name, card]));

    const resolveBattleCardId = (cardId: number): number | null => {
        const direct = pvpCards.get(cardId);
        if (direct) return direct.id;
        const monster = monsterCards.get(cardId);
        if (!monster) return null;
        const sameName = pvpCardByName.get(monster.name);
        if (sameName) return sameName.id;
        return monster.isBattleMonster ? monster.id : null;
    };

    const teamCardIds: number[] = [];
    if (bossTeamId > 0 && Array.isArray(tables.npcTeams)) {
        const teamRow = tables.npcTeams
            .map(entry => asRow(entry))
            .find(row => row !== null && toPositiveInt(row.npcTeamId) === bossTeamId);
        if (teamRow && Array.isArray(teamRow.npcCard)) {
            for (const entry of teamRow.npcCard) {
                const cardRow = asRow(entry);
                const cardId = toPositiveInt(cardRow?.cardID);
                if (cardId <= 0) continue;
                const resolved = resolveBattleCardId(cardId);
                if (resolved !== null && !teamCardIds.includes(resolved)) teamCardIds.push(resolved);
            }
        }
        if (levelMod === 2 && mineCard && !teamCardIds.includes(mineCard.id)) {
            teamCardIds.push(mineCard.id);
        }
    }

    const rawWaves: Array<{
        waveId: number;
        showAtSeconds: number;
        monsterId: number;
        monsterSize: number;
        monsterCount: number;
        hpRate: number;
        attackRate: number;
        restMonsterNum: number;
        monsterType: number;
    }> = [];
    if (levelMod === 2 && levelModValue > 0 && Array.isArray(tables.defenceWaves)) {
        for (const entry of tables.defenceWaves) {
            const row = asRow(entry);
            if (!row || toPositiveInt(row.startId) !== levelModValue) continue;
            const waveId = toPositiveInt(row.waveId);
            const monsterId = toPositiveInt(row.monsterId);
            const showAtSeconds = Number(row.waveShowTime);
            const monsterCount = Math.max(0, Math.floor(Number(row.monsterNum) || 0));
            const monsterSize = Number(row.monsterSize) || 1;
            const hpRate = Number(row.hpRate) || 1;
            const attackRate = Number(row.atkRate) || 1;
            const restMonsterNum = Math.max(0, Math.floor(Number(row.restMonsterNum) || 0));
            const monsterType = toPositiveInt(row.monsterType);
            if (waveId <= 0 || monsterId <= 0 || !Number.isFinite(showAtSeconds)) continue;
            rawWaves.push({
                waveId, showAtSeconds, monsterId, monsterSize, monsterCount,
                hpRate, attackRate, restMonsterNum, monsterType,
            });
        }
    }
    rawWaves.sort((a, b) => a.waveId - b.waveId);
    const hasExplicitBoss = rawWaves.some(wave => wave.monsterType === 3);
    const lastWaveIndex = rawWaves.length - 1;
    const waves: Array<NonNullable<ZCGameEntryParams['pve']>['waves'][number]> = [];
    const enemyCardIdSet = new Set<number>(teamCardIds);

    for (let index = 0; index < rawWaves.length; index += 1) {
        const wave = rawWaves[index];
        const pvpCardId = resolveBattleCardId(wave.monsterId);
        if (pvpCardId === null) continue;
        enemyCardIdSet.add(pvpCardId);
        waves.push({
            waveId: wave.waveId,
            showAtSeconds: wave.showAtSeconds,
            monsterId: wave.monsterId,
            pvpCardId,
            monsterCount: wave.monsterCount,
            hpRate: wave.hpRate,
            attackRate: wave.attackRate,
            isBoss: hasExplicitBoss ? wave.monsterType === 3 : index === lastWaveIndex,
            ...(wave.monsterSize > 1 ? { monsterSize: wave.monsterSize } : {}),
            ...(wave.restMonsterNum > 0 ? { restMonsterNum: wave.restMonsterNum } : {}),
        });
    }

    if (levelMod === 2 && waves.length === 0) return null;

    const meta = ITEM_BATTLE_META[stage.type];
    return {
        levelId: stage.battleId,
        staminaCost,
        pve: {
            levelId: stage.battleId,
            chapterId: 0,
            stage: stage.order,
            territoryCellId: 0,
            territorySaveOwner: null,
            mode: levelMod === 2 ? ZCGameEntryMode.Defence : ZCGameEntryMode.Match,
            enemyName: `${meta.title} 第${stage.order}关`,
            enemyCardIds: Array.from(enemyCardIdSet),
            enemyTeamCardIds: teamCardIds.length > 0 ? [teamCardIds] : [],
            playerCount: 2,
            hpRate: 1,
            attackRate: 1,
            ...(openGrideTime > 0 ? { openGrideTime } : {}),
            ...(gradeProModifier ? { gradeProModifier } : {}),
            waves,
        },
    };
}
