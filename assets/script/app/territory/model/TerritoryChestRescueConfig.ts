import { TERRITORY_CONDITION_BUBBLE_SECONDS, TERRITORY_RESCUE_BUBBLE_SECONDS } from './TerritoryConditionBubble';

/**
 * 巡逻宝箱「救援主角」配置（`monsterBoxRescue` 表）。
 *
 * ## 这张表解决什么
 *
 * 第一章那个**带模型**的巡逻宝箱（`cellId 267`；12-14 前承载格是 387，12-15 曾短暂迁到 246 后按用户裁决迁回 267）是主线里第一个宝箱，需求是把它做成
 * 「埃莉斯被关在箱子里」的救援关：气泡常驻「救救我」、点地块进强制引导、通过关卡开箱时
 * 主角从箱子里跳出来并永久留在地图上。
 *
 * 这些**全是单格行为**，而奖励池与等级行是按 `monsterBoxId`（整章一组）下发 —— 把 18001
 * 直接塞进 `monsterBoxVictoryRwrad` 会让同章四格宝箱都掉主角碎片。所以单开这张按 **格子**
 * 索引的表，只描述「哪一格是救援格 + 它多给什么 + 用哪两组台词 + 站哪只主角」。
 *
 * | 列 | 含义 |
 * | --- | --- |
 * | `cellId` | 救格宝箱格（地图 `sites[].cellId`），表的主键 |
 * | `monsterBoxId` | 该格所属宝箱组，仅用于日志 / 校验，不参与取值 |
 * | `bubbleText` | 气泡文案（空 = 不挂气泡） |
 * | `bubbleSeconds` | 「救救我」露脸的秒数（不填 = 3）；见 `model/TerritoryConditionBubble` 的交替口径 |
 * | `conditionSeconds` | 同一格的「解锁条件」气泡露脸的秒数（不填 = 12） |
 * | `dialogId` | 点地块后的强制引导台词组（`guideDialog` 的 `group`） |
 * | `afterDialogId` | 开箱演出之后那句台词组（空 = 不播） |
 * | `heroCardId` | 跳出来的主角卡 id（`pvpCard.id`，取 `unitPrefabPath` 站到地图上） |
 * | `addReward` | 这一格**额外**展示的奖励（`[{resId,number,pro}]`），与组奖励池并排显示 |
 * | `unlockFeature` | 功能解锁标识（`hero` = 解锁主角系统）。**不是掉落**：只做展示，不发放 |
 *
 * 表缺 / 空 ⇒ 全流程不生效（老章节行为不变），不阻断整章加载。
 *
 * ⚠️ 气泡的**时机**（2026-12-14 第 208 批，规范 §195）：判据从「花银币激活巡逻野怪」提前到
 * 「这一格已被预告披露」（`previewCells`）—— 披露那拍箱子就立起来喊人，别等解锁。
 * 判据在 `model/TerritoryChestRescueBubble`，这里只管文案。
 */

/** 表名（与 xlsx 页签 A1 的 `monsterBoxRescue.json` 对齐）。 */
export const MONSTER_BOX_RESCUE_TABLE = 'monsterBoxRescue';

/** 面板里被引导挖孔高亮的区域（`GuideFocusAnchor.key`，由面板运行时挂上）。 */
export const TERRITORY_CHEST_RESCUE_FOCUS = {
    /**
     * 奖励栏本体（`RewardSection/RewardRow` 的列表行，不含「奖励」标题那一条）。
     *
     * 🔴 别挂 `RewardSection`：它是包裹容器（559×226、锚点在 y=0），而奖励底板在 y=-195、
     * 列表在 y=-119~-270 —— 挂容器上孔会挖在按钮上方那片空白里，比奖励栏高约 190px
     * （用户 12-07「挖孔没对准奖励栏」就是这个）。
     */
    rewards: 'ChestPanel/Rewards',
    /** 守护怪那三格（`GuardRow`）。 */
    guards: 'ChestPanel/Guards',
    /** 升级按钮（`BtnUpgrade`，整块含消耗与成功率）。 */
    upgrade: 'ChestPanel/Upgrade',
} as const;

/** 救援格的一条配置。 */
export interface ITerritoryChestRescueRule {
    readonly id: number;
    /** 宝箱格（主键）。 */
    readonly cellId: number;
    /** 所属宝箱组 id（`site.battleId`）；`0` = 表里没填。 */
    readonly monsterBoxId: number;
    /** 常驻气泡文案；空串 = 不挂。 */
    readonly bubbleText: string;
    /**
     * 「救救我」气泡露脸的秒数（`monsterBoxRescue.bubbleSeconds`，不填 = 3）。
     *
     * 与 {@link conditionSeconds} 一起决定这颗气泡与**条件气泡**的交替节奏
     * （用户 12-11：「救救我显示 3 秒，条件气泡展示 12 秒，交替展示」）。
     * 判据与默认值都在 `model/TerritoryConditionBubble.territoryBubbleShowsRescue`。
     */
    readonly bubbleSeconds: number;
    /** 「解锁条件」气泡露脸的秒数（`monsterBoxRescue.conditionSeconds`，不填 = 12）。 */
    readonly conditionSeconds: number;
    /** 点地块后的强制引导台词组；空串 = 不引导。 */
    readonly dialogId: string;
    /** 开箱演出后的台词组；空串 = 不播。 */
    readonly afterDialogId: string;
    /** 从箱子里跳出来的主角卡 id；`0` = 只播台词、不站人。 */
    readonly heroCardId: number;
    /** 额外展示的奖励（与组奖励池并排）。 */
    readonly addRewards: readonly { readonly resId: number; readonly amount: number; readonly pro: number }[];
    /**
     * 功能解锁标识（`hero` = 主角系统）；空串 = 这一格没有功能解锁。
     *
     * **不是奖励**：用户 12-07 明确「18001 不是发放，只是用来表示解锁了角色功能」——
     * 所以 `addRewards` 里那条 18001 只是这把锁的**载体**，不进背包、不计概率，
     * 也不需要服务端补发奖口径。真要发东西，走组奖励池。
     *
     * 展示口径（12-09 起）：和普通奖励同一套长相（图标 + 数量 + 概率），
     * 但**图标按这个标识换**（见 {@link chestRescueUnlockIcon}）、数量取 `addReward.number`。
     */
    readonly unlockFeature: string;
}

/**
 * 功能解锁标识 → 那一格奖励用的图标（`resources` 内相对路径，直通 `RewardItemView.iconPath`）。
 *
 * 用户 12-09（巡逻宝箱 1-1）：「代表角色的 icon 不使用 18001，使用 tx_01，数量改为 1」——
 * `18001`（民兵碎片的道具图）读起来是「掉了一张民兵卡」，而这一格想说的是「埃莉斯归你了」，
 * 所以换成角色头像。**只换图标**：`resId` 保持 18001 不动（打标、概率与后端口径都认它），
 * 数量由配表 `addReward.number` 给（现为 1）。
 *
 * 放 `resources` 而不是战斗分包：`RewardItemView.loadFrame` 不传 `bundle`，只认首包
 * （`assets/resources/image/matching/tx_01.png`，与战斗侧 `image/gameui/tx_01` 同一张头像）。
 */
/** 功能解锁标识：`hero` = 解锁主角系统（`monsterBoxRescue.unlockFeature` 的取值）。 */
export const TERRITORY_CHEST_UNLOCK_FEATURE_HERO = 'hero';

export const TERRITORY_CHEST_UNLOCK_FEATURE_ICONS: Readonly<Record<string, string>> = Object.freeze({
    [TERRITORY_CHEST_UNLOCK_FEATURE_HERO]: 'image/matching/tx_01',
});

/** 解锁标识对应的图标路径；`''` = 不覆盖（仍按 `resId` 查道具表）。 */
export function chestRescueUnlockIcon(feature: string): string {
    const key = typeof feature === 'string' ? feature.trim() : '';
    if (!key) return '';
    return TERRITORY_CHEST_UNLOCK_FEATURE_ICONS[key] ?? '';
}

function readInt(value: unknown, fallback = 0): number {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : fallback;
}

function readText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

/** 秒数：非正 / 非有限一律退回默认（配错不该把气泡卡在「一直不出」或「一直不走」）。 */
function readSeconds(value: unknown, fallback: number): number {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : fallback;
}

function readRewardPool(raw: unknown): ITerritoryChestRescueRule['addRewards'] {
    if (!Array.isArray(raw)) return [];
    const out: { resId: number; amount: number; pro: number }[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        const resId = readInt(record.resId, -1);
        if (resId <= 0) continue;
        out.push({
            resId,
            amount: Math.max(0, readInt(record.number, 0)),
            pro: Math.max(0, readInt(record.pro, 10000)),
        });
    }
    return out;
}

/**
 * 解析整表 ⇒ `cellId → 规则`。
 *
 * 容错：`cellId` 非正 / 重复（取**首行**）直接丢；文案与台词组全空且没有额外奖励、
 * 也没有主角卡 ⇒ 这一行什么都做不了，一并丢掉（别留一条「点了没反应」的格）。
 */
export function readTerritoryChestRescueRules(input: unknown): Map<number, ITerritoryChestRescueRule> {
    const rules = new Map<number, ITerritoryChestRescueRule>();
    if (!Array.isArray(input)) return rules;
    for (let index = 0; index < input.length; index += 1) {
        const row = input[index];
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const record = row as Record<string, unknown>;
        const cellId = readInt(record.cellId);
        if (cellId <= 0 || rules.has(cellId)) continue;
        const rule: ITerritoryChestRescueRule = {
            id: readInt(record.id, index + 1),
            cellId,
            monsterBoxId: Math.max(0, readInt(record.monsterBoxId)),
            bubbleText: readText(record.bubbleText),
            bubbleSeconds: readSeconds(record.bubbleSeconds, TERRITORY_RESCUE_BUBBLE_SECONDS),
            conditionSeconds: readSeconds(record.conditionSeconds, TERRITORY_CONDITION_BUBBLE_SECONDS),
            dialogId: readText(record.dialogId),
            afterDialogId: readText(record.afterDialogId),
            heroCardId: Math.max(0, readInt(record.heroCardId)),
            addRewards: readRewardPool(record.addReward),
            unlockFeature: readText(record.unlockFeature),
        };
        if (!rule.bubbleText && !rule.dialogId && !rule.afterDialogId
            && rule.heroCardId <= 0 && rule.addRewards.length === 0 && !rule.unlockFeature) {
            continue;
        }
        rules.set(cellId, rule);
    }
    return rules;
}

/** 取某一格的救援规则；没有配置返回 `null`。 */
export function rescueRuleOfCell(
    rules: ReadonlyMap<number, ITerritoryChestRescueRule> | null | undefined,
    cellId: number,
): ITerritoryChestRescueRule | null {
    if (!rules || !Number.isFinite(cellId)) return null;
    return rules.get(cellId) ?? null;
}

/** 整表缺失时的空表（避免各处各写一份 `new Map()`）。 */
export const EMPTY_CHEST_RESCUE_RULES: ReadonlyMap<number, ITerritoryChestRescueRule> = new Map();
