import { COMMON_TEXTS } from '../../common/CommonTexts';


export const TERRITORY_TEXTS = {
    loadingResourceMissing: '领地资源未就绪',
    loadingChapter: '领地数据加载中，请稍候',
    noLevelTarget: '暂无可定位的关卡',
    noIdleRewards: '暂无可征收奖励',
    loadFailed: '领地数据加载失败\n请检查关卡与怪物卡牌配置',

    owned: '已占领，可重复挑战',
    exploring: (remainSeconds: number) => `探索中，剩余 ${remainSeconds} 秒`,
    exploringShort: '探索中',
    available: '可挑战',
    notUnlocked: '尚未解锁',

    startBattle: '开战',
    unlockBattle: '解锁',
    unlockRejected: '该格暂不可解锁',
    passRejected: '通关结果未被服务器接受',
    finalChapter: '最终章',
    nextChapter: '下一章',
    nextChapterLocked: '完成后解锁',
    chapterComplete: '；本章完成，下一章已解锁',

    silverNotEnough: '银币不足',
    staminaNotEnough: '体力不足',

    victory: '胜利，站点探索已开始',
    victoryNoExplore: '挑战胜利',
    defeat: '挑战失败，站点未占领',
    battleIncomplete: '上次挑战未完成',
    newlyOwned: (count: number) => `已占领 ${count} 个新地块`,
    requireChapterComplete: () => '请先通关本章最后一个首领关卡',

    battleApproach: COMMON_TEXTS.territoryBattleApproach,

    cellOutOfMap: '格子不在本章领地内',
    cellAlreadyOwned: '该格已经占领',
    cellDisabled: '该格暂不可探索',
    cellExploring: '该格正在探索中',
    cellNotUnlocked: '该格尚未解锁',
    footprintAlreadyOwned: '该地块已经占领',
    footprintLocked: '该地块暂不可探索',
    prerequisiteNotOwned: '前置领地尚未占领',
    openedCellCountNotEnough: (opened: number, required: number): string =>
        `本章累计翻开 ${required} 块地块后解锁（${opened}/${required}）`,
    prerequisiteStageLocked: (names: string) => `${names} 关卡通关后解锁`,
    prerequisiteChestLocked: '前置宝箱未打开',
    prerequisitePatrolLocked: (name: string) => `通过 ${name} 解锁`,
    combatPowerNotEnough: '战力不足',

    pendingConfig: '待配置',
    lockBadge: '锁',
    randomResource: '随机资源',
    randomNeedsNeighbor: '需相邻已开启格子',
    randomOpenFailed: '开启失败，请稍后重试',
    openCost: (silver: number, stamina: number) => `${silver}银 ${stamina}体`,
    randomCostHint: (silver: number, stamina: number) =>
        ` · 随机格开启需 ${silver} 银币和 ${stamina} 体力`,
    fixedResourceUnlocked: '已解锁，点击宝箱领取',
    fixedResourceUnlockFailed: '解锁失败，请稍后重试',
    fixedResourceClaimReady: '可领取',
    fixedResourceClaimed: '已领取',
    fixedResourceClaimFailed: '领取失败，请稍后重试',

    stagePassUnlocked: '已解锁，点击通关',
    stagePassUnlockFailed: '解锁失败，请稍后重试',
    stagePassClaimReady: '可通关',
    stagePassClaimFailed: '通关失败，请稍后重试',

    bossUnlocked: '已解锁，点击开战',
    bossUnlockFailed: '解锁失败，请稍后重试',
    stageUnlocked: '已解锁，点击查看关卡',
    bossBattleReady: '可开战',
    bossBattleClaimed: '已通关',
    bossBattleStartFailed: '开战失败，请稍后重试',
    battleEnterFailed: COMMON_TEXTS.territoryBattleEnterFailed,
    bossBattleConfigMissing: '该关卡缺少战斗配置',
    emptyInventory: '暂无道具',

    noEnemyCards: '配置中没有可用守军卡牌',
    noWavesUseBossTeam: '波次表尚未配置，使用首领守军阵容',
    singleNpcOpponent: '1 名 NPC 对手',
    noReward: '无',
    defenceWavesLabel: '塔防波次',
    matchLineupLabel: '匹配阵容',

    pendingTitle: '站点配置待补齐',
    unboundConfigId: '未配置',

    asyncPlayerFight: '开始战斗',
    asyncPlayerScout: '侦查',
    asyncPlayerScoutUnavailable: '侦查暂未开放，后续版本上线',

    bossStageTitle: '首领关卡',
    stageTitle: '领地关卡',
    levelObjective: '第一名成功通过关卡',
    levelOccupy: (amount: number, name: string) => `【征收】+${Math.round(amount)} ${name}`,
    levelFight: '开始战斗',
    levelUnlock: '解锁后开战',

    resourceNotEnoughFallback: '资源不足',
    busyUnlock: '解锁中…',
    busyPass: '通关中…',
    busyBattle: COMMON_TEXTS.territoryBusyBattle,
    busyOpen: '开启中…',
    busyIdleReward: '领取中…',
    idleRewardFailed: '领取失败，请稍后再试',
    idleRewardOffline: '网络未连接，请稍后再试',
    busySweep: '扫荡中…',
    sweepFailed: '扫荡失败，请稍后再试',
    noSweepTarget: '暂无可扫荡的关卡',
    busyUpgradeMonsterBox: '升级中…',
    monsterBoxUpgradeFailed: '宝箱升级失败，请稍后再试',
    monsterBoxUpgraded: (lv: number) => `怪物宝箱已升至 ${lv} 级`,
    monsterBoxUpgradeSucceeded: '怪物宝箱升级成功',
    chestOpenSkip: '跳过>>',
    chestOpenClose: '点击关闭',
    chestOpenClaim: '点击领取奖励',
    monsterTaunt: '打赢我才能拿奖励',
    monsterBoxGuardUnlock: (requiredLv: number) => `${requiredLv} 级解锁`,
    monsterBoxGuardCount: (count: number) => `数量：${count}`,
    monsterBoxFailCount: (count: number, limit = 0) => limit > 0
        ? `失败次数：${Math.min(count, limit)} / ${limit}`
        : `失败次数：${count}`,
    monsterBoxFailLimit: (limit: number) => `失败上限：${limit} 次`,
    stageEnemyName: (stage: number, isBoss: boolean) => isBoss ? `第 ${stage} 关首领` : `第 ${stage} 关守军`,
} as const;

export const TERRITORY_UNBOUND_TYPE_NAMES = {
    stage: '关卡',
    boss: '首领',
    asyncPvp: '异步据点',
    fixedResource: '资源据点',
    bonus: '奖励据点',
} as const;

export const TERRITORY_FALLBACK_WALLET = {
    silver: 10000,
    stamina: 100,
} as const;

/** 银币不足提示对应顶栏资源栏（`ResBar`）的资源 key（银币 = `gold`）。 */
export const TERRITORY_SILVER_RES_KEY = 'gold';

export const TERRITORY_DEFAULT_PLAYER_COUNT = 2;

export const TERRITORY_ASYNC_SCOUT_STAMINA = 10;

export const TERRITORY_STORAGE_PREFIX = 'territory.chapter.v1.';
export const TERRITORY_PASSED_LEVELS_KEY = 'territory.passedLevels.v1';
export const TERRITORY_ACTIVATED_LEVELS_KEY = 'territory.activatedLevels.v1';

export const TERRITORY_LEVEL_DROP_SLOTS = 3;

