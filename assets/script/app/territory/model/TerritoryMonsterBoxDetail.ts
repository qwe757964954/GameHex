/**
 * 「巡逻宝箱」详情纯数据构造（对齐 MonsterBox 视觉设计规范）。
 *
 * 与 `buildTerritoryLevelInfo` / `buildTerritoryPlayerStage` 同一职责：
 * **Model 只负责把站点 + 服务端等级 + 宝箱组配置翻译成纯数据**，不碰任何 `cc` 资源；
 * 图标（宝箱模型 / 银币 / 守护怪头像）由页面装配 `TerritoryMonsterBoxPanel` 时补。
 *
 * ## 数值口径（全部来自 `monsterBox` 表，见 `TerritoryMonsterBoxConfig`）
 *
 * | 面板字段 | 取值 |
 * | --- | --- |
 * | `maxLv` | 组内最大 `monsterBoxGrade` |
 * | `upgradeCost` | **升到 `lv + 1`** 那行的 `monsterBoxUpCostCoins` |
 * | `successRate` | 同上那行的 `monsterBoxUpPro`（百分数） |
 * | `failLimit` | 同上那行的 `maxUpFailTimes` |
 * | `rewards` | **当前 `lv`** 那行的 `monsterBoxVictoryRwrad`（`pro` 万分比 → 百分比）；数量取**下限**，`addAmount` = 下一级同资源下限差 |
 * | `battleEnabled` | 这一格有没有绑到关卡行 |
 * | `guards[].headIcon` | **当前 `lv`** 那行的 `monsterBoxLevel` → `levelInfo.levelMonsterGroup` 前 N 只 → `monsterCard.headIcon` |
 * | `upgradeAttempt` | Model 记的最近一次升级回包结果（原样透传，这里不判成功） |
 *
 * @note 升级所需消耗与增量取 grade = lv + 1 配置，奖励与守护怪取当前等级配置。
 */

import type { TerritoryCampaignStage, TerritoryGuardMonster } from './TerritoryCampaignConfig';
import type { ITerritoryMonsterInfo } from './TerritoryMonsterInfo';
import { type TerritorySite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import { gradeOf, lowestGradeOf, maxGradeOf, type ITerritoryMonsterBoxGroup } from './TerritoryMonsterBoxConfig';
import { TERRITORY_MONSTER_BOX_SPEC } from './TerritoryMonsterBoxSpec';
import type { ITerritoryChestRescueRule } from './TerritoryChestRescueConfig';
import { chestRescueUnlockIcon, TERRITORY_CHEST_UNLOCK_FEATURE_HERO } from './TerritoryChestRescueConfig';

/** 怪物宝箱升级消耗资源 ID：银币（默认）与金币/幻灵玉（保底）。 */
export const TERRITORY_MONSTER_BOX_SILVER_RES_ID = 7;
export const TERRITORY_MONSTER_BOX_DIAMOND_RES_ID = 10;

/** 一格奖励（与 `ITerritoryLevelDrop` 同形 + 概率/增量；Model 侧不引 application 层的类型）。 */
export interface ITerritoryMonsterBoxReward {
    readonly resId: number;
    /**
     * 当前等级该资源的数量 —— **只取该资源各档里的下限**（11-25 口径）。
     *
     * 原先是"区间文案 + 最大值做代表数"（`100~500`）；改成 `当前+增量` 之后区间读不出来，
     * 统一取下限当基准（EXP 保底 300、银币 150 都是下限），玩家看到的就是"最少给多少"。
     */
    readonly amount: number;
    /**
     * 下一等级比当前等级多给多少；`0` = 不显示。
     *
     * 只用同资源的**下限差**（与 {@link amount} 同口径），且**配表反向（下一级更少）按 0 处理** ——
     * 不能让玩家看到 `150+-80` 这种读法。12-07 把池×栈统一成 `1/2/4/10` 之后表里已无反向后，
     * 这里仍保留防御（栈是配表侧可改的，反向只是不该显示，不是不该容忍）。
     */
    readonly addAmount: number;
    /** 概率（百分比，`100` ⇒ 100%）；`0` = 不显示。 */
    readonly ratePercent: number;
    /**
     * 图标路径覆盖（`resources` 内相对路径，直通 `RewardItemView.iconPath`）；空 = 按 `resId` 查表。
     *
     * 目前只有一个来源：救援格那条「解锁主角」的展示项用角色头像而不是 18001 的道具图
     * （映射在 `TerritoryChestRescueConfig.chestRescueUnlockIcon`，resId 与数量都不动）。
     */
    readonly iconPath?: string;
    /**
     * 非空 = 这一格是**功能解锁标识**（`hero` = 主角系统），不是掉落。
     *
     * 12-08 起与普通奖励**同一套长相**（图标 + 数量 + 概率，数量取配表 `addReward.number`）——
     * 不再写「解锁」二字；12-09 起图标按标识换成角色头像（见 {@link iconPath}）。
     * 不发放、不进背包。只有救援表（`monsterBoxRescue.unlockFeature`）会打上它。
     */
    readonly unlockFeature?: string;
}

/**
 * 主角奖励格下标（`unlockFeature === 'hero'`）；`-1` = 这一格没有主角奖励。
 *
 * 面板的「救救我！」气泡挂在这一格的品质框上沿（`ChestDetailRewardItem.prefab` 的 Frame 顶）。
 * 位置不能写死「第一个」：虽然 `mergeRescueRewards` 现在把它排在最前，但排序一旦调整，
 * 写死 0 会让气泡指到别的道具上 —— 由 `unlockFeature` 标识决定才是真源。
 */
export function monsterBoxHeroRewardIndexOf(
    rewards: readonly Pick<ITerritoryMonsterBoxReward, 'unlockFeature'>[] | null | undefined,
): number {
    if (!rewards) return -1;
    return rewards.findIndex((reward) => reward.unlockFeature === TERRITORY_CHEST_UNLOCK_FEATURE_HERO);
}

/**
 * 奖励卡上的数量文案：`300+100` / `300`。
 *
 * `+N` 只在下一级真的多给时出现（`addAmount <= 0` 一律只显示当前值）——
 * 参考效果图里没变化的格子就是一个纯数字。
 */
export function monsterBoxRewardText(reward: Pick<ITerritoryMonsterBoxReward, 'amount' | 'addAmount'>): string {
    const parts = monsterBoxRewardAmounts(reward);
    return `${parts.base}${parts.add}`;
}

/** 数量文案的两段（面板把 `add` 画成绿色，所以拆开给：`200` + `+100`）。 */
export interface ITerritoryMonsterBoxRewardAmounts {
    /** 当前等级的数量（白字）。 */
    readonly base: string;
    /** `+100`；增量 `<= 0` ⇒ **空串**（整段不画，不是画个空串占位）。 */
    readonly add: string;
}

/**
 * 数量文案拆两段 —— `monsterBoxRewardText` 与面板的着色共用这一处口径。
 *
 * 拆开只为了上色：`RewardItemView` 是一格两段 Label（底数白色 + 增量绿色，
 * 见 `common/RewardItemView.applyAmount`），其余宿主不传增量、行为逐字不变。
 */
export function monsterBoxRewardAmounts(
    reward: Pick<ITerritoryMonsterBoxReward, 'amount' | 'addAmount'>,
): ITerritoryMonsterBoxRewardAmounts {
    const base = Math.max(0, Math.floor(Number(reward.amount) || 0));
    const add = Math.max(0, Math.floor(Number(reward.addAmount) || 0));
    return { base: String(base), add: add > 0 ? `+${add}` : '' };
}

/** 守护怪格。 */
export interface ITerritoryMonsterBoxGuardState {
    readonly unlocked: boolean;
    /** 空串 = 已解锁，不显示解锁条件。 */
    readonly unlockText: string;
    /**
     * 守护怪头像（`monsterCard.headIcon`：图标名或直路径，**原样透传**，由 `HeadArt` 解析）。
     *
     * 空串 = 这一关的 `levelMonsterGroup` 没配够 / 那只怪没配头像：
     * 面板保留米黄卡底、不画头像（只有未解锁才换成深棕锁卡），不把格子藏起来。
     */
    readonly headIcon: string;
    /** 守护怪数量文案（`数量：44`）；空串 = 表里没填 / 未解锁，整行隐藏。 */
    readonly countText: string;
    /**
     * 点开这只怪的属性（名字 + 五行数值）；`null` = 这一格没配怪 / 表里查不到，
     * 点它不弹浮层（卡片本身照常显示）。
     *
     * 面板不改写这份数据：只在点开时原样交给 `TerritoryMonsterInfoView`。
     */
    readonly info: ITerritoryMonsterInfo | null;
}

/**
 * 一次升级摇奖的回包结果 —— **只给前端演动画用**。
 *
 * 等级真值仍以服务端快照 `monsterBoxInfos` 为准（`lv` 不在这里），
 * 这里只有「成功 / 失败」这一比特，否则「停在绿区还是灰区」就得由视图自己猜。
 */
export interface ITerritoryMonsterBoxAttempt {
    /** 格子号；面板只认自己这一格的结果（玩家可能在回包前点了别的格子）。 */
    readonly cellId: number;
    /** 递增序号：面板按「比开演时大」判这是新一次，避免重放旧结果。 */
    readonly seq: number;
    readonly success: boolean;
}

/** 构造入参。 */
export interface ITerritoryMonsterBoxDetailInput {
    readonly site: TerritorySite | null;
    /** 服务端宝箱记录的格子号，用于升级请求。 */
    readonly boxCellId?: number;
    /** 这一格绑到的关卡行；`null` ⇒ 挑战按钮置灰（`battleId` 在 `monsterBox` 表里查不到）。 */
    readonly stage: TerritoryCampaignStage | null;
    /** 服务端下发的这一格宝箱等级（`0` = 还没拉到快照）。 */
    readonly lv: number;
    /** 这一格的宝箱组配置（`monsterBox` 表）；`null` ⇒ 只显示等级与挑战，升级块收起。 */
    readonly group: ITerritoryMonsterBoxGroup | null;
    /** 关卡 id → 守护怪（`levelInfo.levelMonsterGroup`）；缺省 ⇒ 守护怪只留占位图。 */
    readonly monsterGroupByLevelId?: ReadonlyMap<number, readonly TerritoryGuardMonster[]> | null;
    /** 最近一次升级摇奖的回包结果；缺省 / `null` ⇒ 还没摇过。 */
    readonly attempt?: ITerritoryMonsterBoxAttempt | null;
    /** 这一格累计升级失败次数；缺省为 0。 */
    readonly failCount?: number;
    /** 这一格是否正有升级请求在途；缺省为 false。 */
    readonly upgrading?: boolean;
    /**
     * 这一格的救援配置（`monsterBoxRescue`）；`null` / 缺省 = 普通宝箱。
     *
     * 只影响**展示**：`addRewards` 会并进奖励排（如主角碎片 18001），数量与概率按同一套
     * 「当前 + 增量」口径画。真正的发放仍以服务端回包为准。
     */
    readonly rescue?: ITerritoryChestRescueRule | null;
}

/** 构造结果（结构对齐 `TerritoryModel.ITerritoryMonsterBoxDetail`）。 */
export interface ITerritoryMonsterBoxDetailContent {
    readonly cellId: number;
    readonly lv: number;
    readonly maxLv: number;
    readonly upgradeCost: number;
    /** 升级消耗货币的 resId（7: 银币，10: 金币/幻灵玉）。 */
    readonly costResId: number;
    readonly successRate: number;
    readonly failCount: number;
    readonly failLimit: number;
    readonly upgrading: boolean;
    readonly upgradeProgress: number;
    readonly guards: readonly ITerritoryMonsterBoxGuardState[];
    readonly rewards: readonly ITerritoryMonsterBoxReward[];
    readonly title: string;
    readonly battleCaption: string;
    readonly battleEnabled: boolean;
    readonly upgradeCaption: string;
    readonly footerText: string;
    /** 最近一次升级摇奖的结果（面板据此决定黄条停在绿区还是灰区）；`null` = 还没摇过。 */
    readonly upgradeAttempt: ITerritoryMonsterBoxAttempt | null;
    /**
     * 这一格的救援配置（`monsterBoxRescue`）；`null` = 普通宝箱。
     *
     * 面板只用它的 `dialogId` 去拉旁支引导（`triggerType=event` 那一步），
     * 奖励侧已经在 `rewards` 里并好了，这里不再重复算。
     */
    readonly rescue: ITerritoryChestRescueRule | null;
}

/**
 * 奖励池 → 面板格子：同一个 resId 的多档合并成单格展示。
 *
 * 合并口径（2026-11-25 改）：
 * - 数量取该资源的**下限**（原先取最大值并写区间 `100~500`；改成「当前+增量」后区间读不出来）；
 * - 概率取该资源的**最高档**（`10000` ⇒ 100%）—— 玩家关心"至少有多大概率拿到"。
 *
 * 去重后正好覆盖全部资源种类（当前配置是 4 种：`10010` / `7` / `19350` / `19301`），
 * 与面板 4 个格子一一对应；将来种类超过格子数再加虚拟列表。
 */
function mergeRewardsByResId(
    pool: readonly { resId: number; amount: number; pro: number; iconPath?: string }[],
): { resId: number; amount: number; ratePercent: number; iconPath?: string }[] {
    const byResId = new Map<number, { min: number; pro: number; iconPath: string }>();
    for (const entry of pool) {
        const prev = byResId.get(entry.resId);
        if (!prev) {
            byResId.set(entry.resId, { min: entry.amount, pro: entry.pro, iconPath: entry.iconPath ?? '' });
            continue;
        }
        prev.min = Math.min(prev.min, entry.amount);
        prev.pro = Math.max(prev.pro, entry.pro);
        // 图标覆盖只认**先出现**的那条（救援追加项排在池子前面 ⇒ 覆盖来自它）。
        if (!prev.iconPath) prev.iconPath = entry.iconPath ?? '';
    }
    return Array.from(byResId, ([resId, item]) => ({
        resId,
        amount: item.min,
        // 万分比 → 百分比（`10000` ⇒ 100）
        ratePercent: Math.round(item.pro / 100),
        iconPath: item.iconPath || undefined,
    }));
}

/** 当前级奖励 + 「下一级多给多少」（同资源下限差，反向按 0 处理）。 */
function buildRewards(
    current: readonly { resId: number; amount: number; pro: number; iconPath?: string }[] | null | undefined,
    next: readonly { resId: number; amount: number; pro: number }[] | null | undefined,
): ITerritoryMonsterBoxReward[] {
    const currentRows = mergeRewardsByResId(current ?? []);
    const nextByResId = new Map(mergeRewardsByResId(next ?? []).map(row => [row.resId, row.amount]));
    return currentRows.map((row) => {
        const nextAmount = nextByResId.get(row.resId);
        const delta = nextAmount === undefined ? 0 : nextAmount - row.amount;
        return {
            resId: row.resId,
            amount: row.amount,
            // 反向（下一级更少）或下一级没有这种资源 ⇒ 不显示增量
            addAmount: delta > 0 ? delta : 0,
            ratePercent: row.ratePercent,
            // 没有覆盖时不落这个键：普通奖励的对象形状与加图标之前逐字一致。
            ...(row.iconPath ? { iconPath: row.iconPath } : {}),
        };
    });
}

/**
 * 把救援格的额外奖励并进当前级池子（`monsterBoxRescue.addReward`）。
 *
 * 排在**最前面**（用户 12-08：「只是在第一位置（最左侧）加一个 18001 的物品展示」）：
 * 它是这一格的身份（解锁主角），玩家一进来就该先看到，跟在奖励池后面会被挤到屏幕外。
 *
 * 只并进**当前级**这一侧：它是「这一格额外给的东西」，不参与「下一级多给多少」的差值
 * （下一级池子里本来就没有它，`buildRewards` 会算出 `add = 0`，正好读成"纯底数"）。
 * 同 `resId` 由 {@link mergeRewardsByResId} 合并（数量取小、概率取大），不会出现两格同一个道具。
 *
 * 「解锁主角」那一条的图标按 `unlockFeature` 换（{@link chestRescueUnlockIcon}）：
 * 12-09 用户口径是「不用 18001 的道具图，用 tx_01 角色头像」——只换图，`resId` 不动。
 */
function mergeRescueRewards(
    pool: readonly { resId: number; amount: number; pro: number; iconPath?: string }[] | null | undefined,
    rescue: ITerritoryChestRescueRule | null | undefined,
): readonly { resId: number; amount: number; pro: number; iconPath?: string }[] {
    const base = pool ?? [];
    const extra = rescue?.addRewards ?? [];
    if (extra.length === 0) return base;
    const icon = chestRescueUnlockIcon(rescue?.unlockFeature ?? '');
    const head = extra.map((item) => (icon
        ? { resId: item.resId, amount: item.amount, pro: item.pro, iconPath: icon }
        : item));
    return [...head, ...base];
}

/**
 * 构造「巡逻宝箱」详情；选中的不是巡逻宝箱格时返回 `null`。
 *
 * 三档收口（都按「宁可少显示，不显示假数据」）：
 * - 组配置缺失 ⇒ 不给升级入口（`upgradeCost = 0`、`upgradeCaption` 空串）；
 * - 满级 ⇒ 同上 + 底部换满级文案；
 * - 绑不到关卡行 ⇒ 挑战按钮置灰 + 底部写明「这一片还没有配巡逻关卡」。
 */
export function buildTerritoryMonsterBoxDetail(
    input: ITerritoryMonsterBoxDetailInput,
): ITerritoryMonsterBoxDetailContent | null {
    const { site, boxCellId, stage, lv, group } = input;
    if (!site || site.type !== TERRITORY_SITE_TYPE.PatrolChest) return null;

    const spec = TERRITORY_MONSTER_BOX_SPEC;
    // 数值安全兜底：非有限值一律归零。
    const rawLevel = Number(lv);
    const level = Number.isFinite(rawLevel) ? Math.max(0, Math.floor(rawLevel)) : 0;

    const maxLv = maxGradeOf(group);
    const isMax = maxLv > 0 && level >= maxLv;
    // 「升到下一级」的那行才是消耗 / 成功率 / 失败上限的来源
    const nextGrade = gradeOf(group, level + 1);
    // 奖励池按**当前级**取（打赢这一级的巡逻野怪掉的就是它）；
    // `lv = 0`（服务端「已生成、还没算等级」占位 / 快照未到）没有 grade 0 行，
    // 退回该组最低档（初始态）—— 与地图宝箱「快照没到按 1 档画」同口径，
    // 否则奖励池会被算空：救援格只剩主角那条额外奖励、普通格整个奖励栏收起。
    const currentGrade = gradeOf(group, level) ?? (level <= 0 ? lowestGradeOf(group) : null);
    const failCount = input.failCount !== undefined ? Math.max(0, Math.floor(Number(input.failCount) || 0)) : -1;
    const maxFailTimes = nextGrade ? nextGrade.maxFailTimes : 0;
    const reachedFailLimit = maxFailTimes > 0 && failCount >= 0 && failCount >= maxFailTimes;
    // 当失败次数达到上限时，如果有配金币消耗（monsterBoxUpCostDiamond），切成金币；否则不可升级
    const useDiamond = !isMax && nextGrade !== null && reachedFailLimit && nextGrade.upCostDiamond > 0;
    const canUpgrade = !isMax && nextGrade !== null && (
        useDiamond ? true : (!reachedFailLimit && nextGrade.upCostCoins > 0)
    );
    const upgradeCost = canUpgrade ? (useDiamond ? nextGrade.upCostDiamond : nextGrade.upCostCoins) : 0;
    const costResId = useDiamond ? TERRITORY_MONSTER_BOX_DIAMOND_RES_ID : TERRITORY_MONSTER_BOX_SILVER_RES_ID;

    // 守护怪头像按「当前等级那一关」的 `levelMonsterGroup` 取：
    // 等级行的 `monsterBoxLevel` 会随等级换关（如 1002 组 grade 4 → 60004），
    // 用静态绑定的 `stage.levelId` 会在满级后显示上一关的怪。
    const guardLevelId = currentGrade?.levelId ?? stage?.levelId ?? 0;
    const guardMonsters = input.monsterGroupByLevelId?.get(guardLevelId) ?? [];

    const guards: ITerritoryMonsterBoxGuardState[] = [];
    for (let index = 0; index < spec.guardCount; index += 1) {
        const requiredLv = spec.guardUnlockLvs[Math.min(index, spec.guardUnlockLvs.length - 1)] ?? 0;
        const unlocked = level >= requiredLv;
        const guard = guardMonsters[index];
        const guardCount = guard?.count ?? 0;
        guards.push({
            unlocked,
            unlockText: unlocked ? '' : `${requiredLv} 级解锁`,
            headIcon: guard?.headIcon ?? '',
            countText: unlocked && guardCount > 0 ? `数量：${guardCount}` : '',
            info: guard?.info ?? null,
        });
    }

    const rewards = buildRewards(mergeRescueRewards(currentGrade?.rewards, input.rescue), nextGrade?.rewards);
    // 「解锁标识」不是掉落（用户 12-07 口径：18001 只表示解锁了角色功能）：
    // 只有救援表追加、且组奖励池里本来没有的那几条才打标 —— 池子里本来有的仍是真掉落。
    const unlockFeature = input.rescue?.unlockFeature ?? '';
    const baseResIds = new Set((currentGrade?.rewards ?? []).map((item) => item.resId));
    const unlockResIds = unlockFeature
        ? new Set((input.rescue?.addRewards ?? [])
            .map((item) => item.resId)
            .filter((resId) => !baseResIds.has(resId)))
        : null;
    const rewardsWithUnlock = unlockResIds
        ? rewards.map((reward) => (unlockResIds.has(reward.resId) ? { ...reward, unlockFeature } : reward))
        : rewards;

    const battleEnabled = stage !== null;
    let footerText: string = spec.footerText;
    if (!battleEnabled) footerText = spec.footerTextNoLevel;
    else if (isMax) footerText = spec.footerTextAtMaxLv;

    return {
        cellId: boxCellId ?? site.cellId,
        lv: level,
        maxLv: maxLv > 0 ? maxLv : level,
        upgradeCost,
        costResId,
        successRate: canUpgrade ? nextGrade.upPro : 0,
        failCount,
        failLimit: canUpgrade ? nextGrade.maxFailTimes : 0,
        upgrading: input.upgrading === true,
        upgradeProgress: 0,
        guards,
        rewards: rewardsWithUnlock,
        title: spec.title,
        battleCaption: spec.battleCaption,
        battleEnabled,
        upgradeCaption: canUpgrade ? spec.upgradeCaption : '',
        footerText,
        upgradeAttempt: input.attempt ?? null,
        rescue: input.rescue ?? null,
    };
}
