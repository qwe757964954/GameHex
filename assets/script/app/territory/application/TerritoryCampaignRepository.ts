import { RefUtil } from '../../../framework/ref/RefUtil';
import {
    buildTerritoryCampaign,
    type TerritoryCampaignStage,
    type TerritoryGuardMonster,
    readTerritoryIdleRewardMaxHours,
    readTerritoryLevelAutoStart,
} from '../model/TerritoryCampaignConfig';
import { CHAPTER_NAME_TABLE, GAME_CONFIG_TABLE, ITEM_TABLE, LEVEL_INFO_TABLE, PVP_CARD_TABLE, PVP_SKILL_TABLE, ROLE_PROPERTY_TABLE } from '../../../core/config/TableNames';
import {
    readChapterNameCollectRow,
    type IChapterNameCollectRow,
} from '../model/TerritoryChapterCollectProgress';
import {
    lowestGradeOf,
    readTerritoryMonsterBoxGroups,
    type ITerritoryMonsterBoxGroup,
} from '../model/TerritoryMonsterBoxConfig';
import { readTerritoryItemBoxItemCounts } from '../model/TerritoryMonsterBoxSettle';
import {
    TERRITORY_PREVIEW_TABLE,
    readTerritoryPreviewRules,
    type ITerritoryPreviewRule,
} from '../model/TerritoryPreviewConfig';
import {
    MONSTER_BOX_RESCUE_TABLE,
    readTerritoryChestRescueRules,
    type ITerritoryChestRescueRule,
} from '../model/TerritoryChestRescueConfig';
import {
    TREASURE_BOX_CONFIG_TABLE,
    TREASURE_BOX_QUEUE_TABLE,
    readTerritoryChapterChests,
    type ITerritoryChapterChest,
} from '../model/TerritoryTreasureChests';

const campaignCache = new Map<number, Promise<ITerritoryCampaignData>>();

export function clearTerritoryCampaignCache(): void {
    campaignCache.clear();
}

export interface ITerritoryCampaignData {
    stages: TerritoryCampaignStage[];
    playerCardCount: number;
    idleRewardMaxHours: number;
    levelAutoStart: boolean;
    patrolLevelIdByBattleId: ReadonlyMap<number, number>;
    monsterBoxGroups: ReadonlyMap<number, ITerritoryMonsterBoxGroup>;
    monsterGroupByLevelId: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
    itemBoxItemCounts: ReadonlyMap<number, number>;
    previewRules: readonly ITerritoryPreviewRule[];
    chestRescueRules: ReadonlyMap<number, ITerritoryChestRescueRule>;
    treasureChests: readonly ITerritoryChapterChest[];
    chapterCollect: IChapterNameCollectRow | null;
}

export function loadTerritoryCampaign(chapterId: number): Promise<ITerritoryCampaignData> {
    const cached = campaignCache.get(chapterId);
    if (cached) return cached;
    const task = fetchTerritoryCampaign(chapterId).catch((error) => {
        if (campaignCache.get(chapterId) === task) campaignCache.delete(chapterId);
        throw error;
    });
    campaignCache.set(chapterId, task);
    return task;
}

async function fetchTerritoryCampaign(chapterId: number): Promise<ITerritoryCampaignData> {
    const [levels, monsters, teams, cards, defenceWaves, items, roleProperties, pvpSkills, gameConfig, monsterBoxes, itemBoxPros, previews, chestRescues, treasureBoxes, treasureQueues, firstPassRewards, chapterNames] = await Promise.all([
        RefUtil.instance.getRefAllAsync(LEVEL_INFO_TABLE),
        RefUtil.instance.getRefAllAsync('monsterCard'),
        RefUtil.instance.getRefAllAsync('npcTeam'),
        RefUtil.instance.getRefAllAsync(PVP_CARD_TABLE),
        RefUtil.instance.getRefAllAsync('defenceModWave'),
        RefUtil.instance.getRefAllAsync(ITEM_TABLE),
        RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE),
        RefUtil.instance.getRefAllAsync(PVP_SKILL_TABLE).catch(() => []),
        RefUtil.instance.getRefAllAsync(GAME_CONFIG_TABLE),
        RefUtil.instance.getRefAllAsync('monsterBox').catch(() => []),
        RefUtil.instance.getRefAllAsync('itemBoxPro').catch(() => []),
        RefUtil.instance.getRefAllAsync(TERRITORY_PREVIEW_TABLE).catch(() => []),
        RefUtil.instance.getRefAllAsync(MONSTER_BOX_RESCUE_TABLE).catch(() => []),
        RefUtil.instance.getRefAllAsync(TREASURE_BOX_CONFIG_TABLE).catch(() => []),
        RefUtil.instance.getRefAllAsync(TREASURE_BOX_QUEUE_TABLE).catch(() => []),
        // 同上：缺首通奖励展示表只让关卡空格不显示奖励图标，不阻断整章加载。
        RefUtil.instance.getRefAllAsync('levelFirstPassReward').catch(() => []),
        RefUtil.instance.getRefAllAsync(CHAPTER_NAME_TABLE).catch(() => []),
    ]);
    const monsterBoxGroups = readTerritoryMonsterBoxGroups(monsterBoxes);
    return {
        ...buildTerritoryCampaign(levels, monsters, teams, cards, chapterId, defenceWaves, items, roleProperties, pvpSkills, firstPassRewards),
        idleRewardMaxHours: readTerritoryIdleRewardMaxHours(gameConfig),
        levelAutoStart: readTerritoryLevelAutoStart(gameConfig),
        patrolLevelIdByBattleId: patrolLevelIdMapOf(monsterBoxGroups),
        monsterBoxGroups,
        itemBoxItemCounts: readTerritoryItemBoxItemCounts(itemBoxPros),
        previewRules: readTerritoryPreviewRules(previews),
        chestRescueRules: readTerritoryChestRescueRules(chestRescues),
        treasureChests: readTerritoryChapterChests(treasureBoxes, treasureQueues, chapterId),
        chapterCollect: readChapterNameCollectRow(chapterNames, chapterId),
    };
}

function patrolLevelIdMapOf(
    groups: ReadonlyMap<number, ITerritoryMonsterBoxGroup>,
): ReadonlyMap<number, number> {
    const map = new Map<number, number>();
    for (const [id, group] of groups) {
        const lowest = lowestGradeOf(group);
        if (lowest && lowest.levelId > 0) map.set(id, lowest.levelId);
    }
    return map;
}
