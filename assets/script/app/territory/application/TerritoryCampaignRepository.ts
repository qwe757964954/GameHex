import { RefUtil } from '../../../framework/ref/RefUtil';
import {
    buildTerritoryCampaign,
    type TerritoryCampaignStage,
    type TerritoryGuardMonster,
    readTerritoryIdleRewardMaxHours,
    readTerritoryLevelAutoStart,
} from '../model/TerritoryCampaignConfig';
import { GAME_CONFIG_TABLE, ITEM_TABLE, LEVEL_INFO_TABLE, PVP_CARD_TABLE, PVP_SKILL_TABLE, ROLE_PROPERTY_TABLE } from '../../../core/config/TableNames';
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

/** 章节级不可变配置解析缓存（与账号无关，按 chapterId 复用，避免切章 / 战后回城反复解析 14 张表）。 */
const campaignCache = new Map<number, Promise<ITerritoryCampaignData>>();

/** 清空章节配置解析缓存（测试或热更后复位）。 */
export function clearTerritoryCampaignCache(): void {
    campaignCache.clear();
}

export interface ITerritoryCampaignData {
    stages: TerritoryCampaignStage[];
    playerCardCount: number;
    idleRewardMaxHours: number;
    /** `gameConfig.chapterLevelAutoStartConfig`：首次激活关卡地块是否自动进战斗。 */
    levelAutoStart: boolean;
    /**
     * 巡逻宝箱组 → 关卡 id（`monsterBox.monsterBoxId → monsterBox.monsterBoxLevel`）。
     *
     * 地图上的 `site.battleId`（如 `1002`）是**宝箱组 id**，不是 `levelInfo.levelId`；
     * 少这一跳会让巡逻宝箱永远绑不到关卡（「开始挑战」恒灰、点格子弹「站点配置待补齐」）。
     * 取该组**最低等级**那行的 `monsterBoxLevel`。
     */
    patrolLevelIdByBattleId: ReadonlyMap<number, number>;
    /**
     * 宝箱组 id → 该组全部等级行（升级消耗 / 成功率 / 失败上限 / 奖励池 / 对应关卡）。
     *
     * 面板的数值全部从这里读 —— 别再往  里补猜的常量。
     */
    monsterBoxGroups: ReadonlyMap<number, ITerritoryMonsterBoxGroup>;
    /**
     * 关卡 id → 守护怪（`levelInfo.levelMonsterGroup` → `monsterCard.headIcon`）。
     *
     * 巡逻宝箱面板的守护怪头像读它：`monsterBox.monsterBoxLevel` 定位关卡再取前几只。
     * 全表建表（不按章过滤）—— 宝箱组的等级行可能指向本章之外的关卡 id。
     */
    monsterGroupByLevelId: ReadonlyMap<number, readonly TerritoryGuardMonster[]>;
    /**
     * 道具箱 `boxResId → 这一箱开出几件`（`itemBoxPro` 里该 `boxResId` 有几行）。
     *
     * 只服务巡逻宝箱胜利结算的读条分母：奖励池里给的是**道具箱**（`10010` 这种），
     * 分母 / 实际值都要先折算成件数，否则「100 个箱子」和「100 枚金币」在同一个分母里等价。
     * 缺这张表 ⇒ 每条按 1 件算（读条仍会画，只是分母偏小），**不阻断**整章加载。
     */
    itemBoxItemCounts: ReadonlyMap<number, number>;
    /**
     * `territoryPreview`（地块预告表）：哪几格提前露出、等谁解锁之后才露。
     *
     * 空数组 = 没配表 ⇒ `model/TerritoryPreview` 回退上一版「第 1 关 + 全部首领」推导，
     * 老章节行为不变。缺表只让预告退回推导，**不阻断**整章加载。
     */
    previewRules: readonly ITerritoryPreviewRule[];
    /**
     * `monsterBoxRescue`（救援宝箱表）：`cellId → 该格的救援配置`。
     *
     * 只描述「第一章那个带模型的宝箱」这类**单格**行为（气泡 / 引导台词 / 跳出主角 /
     * 额外奖励）。空表 = 没有救援格，老章节行为不变，**不阻断**整章加载。
     */
    chestRescueRules: ReadonlyMap<number, ITerritoryChestRescueRule>;
    /**
     * 本章「战斗奖励」可能掉落的宝箱（`X-新宝箱配置` 的宝箱配置 + 队列配置）。
     *
     * 取本章**胜利类队列**里出现过的宝箱去重升序；异步据点弹窗第二块按它铺格
     * （图标 + 格下方宝箱名）。空数组 = 该章没配队列 / 表缺失 ⇒ 那一块留空。
     */
    treasureChests: readonly ITerritoryChapterChest[];
}

/** 拉取领地/冒险页用到的全部已发布 PVP 表（同章命中内存解析缓存）。 */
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
    const [levels, monsters, teams, cards, defenceWaves, items, roleProperties, pvpSkills, gameConfig, monsterBoxes, itemBoxPros, previews, chestRescues, treasureBoxes, treasureQueues] = await Promise.all([
        RefUtil.instance.getRefAllAsync(LEVEL_INFO_TABLE),
        RefUtil.instance.getRefAllAsync('monsterCard'),
        RefUtil.instance.getRefAllAsync('npcTeam'),
        RefUtil.instance.getRefAllAsync(PVP_CARD_TABLE),
        RefUtil.instance.getRefAllAsync('defenceModWave'),
        RefUtil.instance.getRefAllAsync(ITEM_TABLE),
        RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE),
        // 普攻描述（`pvpSkill.desc`）：缺表只让守护怪说明退回「卡名 + 普攻」，不阻断整章加载。
        RefUtil.instance.getRefAllAsync(PVP_SKILL_TABLE).catch(() => []),
        RefUtil.instance.getRefAllAsync(GAME_CONFIG_TABLE),
        // 缺这张表只让巡逻宝箱绑不到关卡（按钮置灰），不阻断整章加载。
        RefUtil.instance.getRefAllAsync('monsterBox').catch(() => []),
        // 同上：缺 `itemBoxPro` 只让读条分母按 1 件折算，不阻断整章加载。
        RefUtil.instance.getRefAllAsync('itemBoxPro').catch(() => []),
        // 同上：缺地块预告表只让预告退回旧推导，不阻断整章加载。
        RefUtil.instance.getRefAllAsync(TERRITORY_PREVIEW_TABLE).catch(() => []),
        // 同上：缺救援宝箱表只让「第一只箱子不特殊」，不阻断整章加载。
        RefUtil.instance.getRefAllAsync(MONSTER_BOX_RESCUE_TABLE).catch(() => []),
        // 同上：缺宝箱配置 / 队列只让「战斗奖励」那一块空着，不阻断整章加载。
        RefUtil.instance.getRefAllAsync(TREASURE_BOX_CONFIG_TABLE).catch(() => []),
        RefUtil.instance.getRefAllAsync(TREASURE_BOX_QUEUE_TABLE).catch(() => []),
    ]);
    const monsterBoxGroups = readTerritoryMonsterBoxGroups(monsterBoxes);
    return {
        ...buildTerritoryCampaign(levels, monsters, teams, cards, chapterId, defenceWaves, items, roleProperties, pvpSkills),
        idleRewardMaxHours: readTerritoryIdleRewardMaxHours(gameConfig),
        levelAutoStart: readTerritoryLevelAutoStart(gameConfig),
        patrolLevelIdByBattleId: patrolLevelIdMapOf(monsterBoxGroups),
        monsterBoxGroups,
        itemBoxItemCounts: readTerritoryItemBoxItemCounts(itemBoxPros),
        previewRules: readTerritoryPreviewRules(previews),
        chestRescueRules: readTerritoryChestRescueRules(chestRescues),
        treasureChests: readTerritoryChapterChests(treasureBoxes, treasureQueues, chapterId),
    };
}

/** 宝箱组 → 最低等级的关卡 id（供 `bindTerritoryPatrolStages` 用）。 */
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
