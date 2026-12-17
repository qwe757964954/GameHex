import type { Prefab, SpriteFrame } from 'cc';
import type { ITerritoryStationState } from '../application/TerritoryViewState';
import type { TerritoryCampaignStage } from '../model/TerritoryCampaignConfig';
import type { ITerritoryBossGuard } from '../model/TerritoryBossGuard';
import { territoryLevelBubbleText } from '../model/TerritoryLevelBubble';
import { territoryMonsterBoxAuraKey } from '../model/TerritoryMonsterBoxAura';
import { territoryCellHostsModel } from '../model/TerritoryBonusCard';
import { type TerritorySite, isTerritoryBattleSite, isTerritoryChestSite, TERRITORY_FIXED_CHEST_ART_SCALE, TERRITORY_SITE_TYPE } from '../model/TerritoryMapConfig';
import type { ITerritoryMapArt } from './TerritoryMapArt';
import type { ITerritoryMapRenderInput } from './TerritoryMapView';
import type { ITerritoryStationRender } from './TerritoryStationView';
import {
    TERRITORY_COLORS,
    TERRITORY_STATION_STATE,
    territoryBossTint,
    territoryStationTint,
    territoryUnboundTint,
} from './TerritoryTheme';

const EMPTY_CELL_SET: ReadonlySet<number> = new Set<number>();

const DEFAULT_STATION_STATE: ITerritoryStationState = Object.freeze({
    unlocked: false,
    owned: false,
    opened: false,
    battle: false,
    areaPassed: false,
    openable: false,
    pending: false,
    phase: TERRITORY_STATION_STATE.Locked,
    silverRed: false,
    staminaShort: false,
    monsterBoxLv: 0,
});

type TerritorySiteArtKey = {
    [K in keyof ITerritoryMapArt]: ITerritoryMapArt[K] extends SpriteFrame | null ? K : never;
}[keyof ITerritoryMapArt];

/** 站点类型 → 建筑帧字段（按 type 取图的那条兜底路径）。 */
const TERRITORY_SITE_ART: Readonly<Record<TERRITORY_SITE_TYPE, TerritorySiteArtKey>> = {
    stage: 'stage',
    boss: 'boss',
    asyncPvp: 'asyncPvp',
    fixedResource: 'fixedResource',
    bonus: 'bonus',
    patrolChest: 'fixedResource',
};

/** 未通关 PVP 头像气泡的四件套（头像 / 黄底框 / 等级角标 / 等级）。 */
function pvpAvatarBubbleOf(
    input: ITerritoryMapRenderInput,
    visible: boolean,
): Pick<ITerritoryStationRender,
    'levelBubblePortrait' | 'levelBubbleAvatarFrame' | 'levelBubbleLevelFrame' | 'levelBubbleLevel'> {
    const portrait = visible ? input.playerPortrait ?? null : null;
    if (!portrait) {
        return {
            levelBubblePortrait: null,
            levelBubbleAvatarFrame: null,
            levelBubbleLevelFrame: null,
            levelBubbleLevel: 0,
        };
    }
    const level = input.playerLevel;
    return {
        levelBubblePortrait: portrait,
        // 两层底与左上角玩家卡同源；任一缺失时视图少画这一层，头像和红底仍照常显示。
        levelBubbleAvatarFrame: input.art.pvpBubbleAvatarFrame ?? null,
        levelBubbleLevelFrame: input.art.pvpBubbleLevelFrame ?? null,
        levelBubbleLevel: Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0,
    };
}

/**
 * 这一格当前是否由「BOSS 待机形象」占着（占着 ⇒ 建筑图 / 虚影都不画）。
 *
 * 两处消费同一份：`stationRenderOf`（实心建筑让位）与 `TerritoryMapView.renderGhost`
 * （提前披露的虚影让位）—— 否则预告格上会「虚影建筑 + BOSS」叠成两只影子。
 */
export function bossGuardOf(input: ITerritoryMapRenderInput, cellId: number): ITerritoryBossGuard | null {
    const guards = input.bossGuards;
    if (!guards?.length) return null;
    for (let i = 0; i < guards.length; i++) {
        const guard = guards[i];
        if (guard.cellId !== cellId) continue;
        return input.art.monsterPrefabs?.get(guard.monsterId) ? guard : null;
    }
    return null;
}

/**
 * 这一格是否「**站模型**的装饰格」—— 两个来源，同一个表现口径：
 *
 * ① 建筑 id 以 `3` 开头（{@link isTerritoryModelBuildingId}，2026-12-14 起的号段，
 *    策划以后直接往 `buildingId` 里填 `3001` / `3002` 这种）；
 * ② 预告表给这一格配了卡牌形象（`input.bonusCards`，第 1 章 2026-12-17 对换后 332 = 分裂菇 / 249 = 水手菇）——
 *    这两格现在还是 `buildingId = ""`，靠这条兜住「模型已经站在格上」的事实。
 *
 * 🔴 命中 ⇒ **不画那颗宝箱小图标**（`icon_baoxiang`，2026-11-10 给「可激活的宝箱格」加的那颗）：
 * 模型本身就是这一格的外观，再在模型上方压一只宝箱，读起来像「蘑菇上摞了个箱子」。
 * 只关这一颗图标：地皮色、价格行、气泡、交互全部照旧 —— 这些格仍然是要花银币解锁的宝箱据点。
 */
function hostsStationModel(site: TerritorySite, input: ITerritoryMapRenderInput): boolean {
    return territoryCellHostsModel(site.buildingId, input.bonusCards, site.cellId, site.rewardId);
}

/**
 * 这一格是不是「预告披露中的巡逻宝箱」（2026-12-14 第 207 批）。
 *
 * 用户口径：*「1001 巡逻野怪宝箱预告优化，提前披露出 宝箱 icon 和救救我的对话气泡」*。
 * 披露时机仍由预告表决定（第 1 章是 `previewId 9` 那一行；第 212 批起 `requirePreviewId = 0`
 * ⇒ 进入游戏即披露，与关卡 1-1 同拍），
 * 这里只回答「披露期该不该把真模型立出来」。
 *
 * 三条判据：
 * ① 类型是 `patrolChest`；② 有 `patrolId` —— 一片巡逻区只有锚点格画模型
 * （兄弟格 `buildingId` 为空，立箱子会长出一排，见 `patrolChestIconOf` 的注释）；
 * ③ 这一格在 `previewCells` 里（= 本章预告规则算出来的披露集合，`previewCells ⊆ revealedCells`）。
 *
 * 🔴 视图侧还有第二处消费：`TerritoryMapView.renderGhost` 要用**同一句判据**让 35% 虚影让位。
 * 两边各写一遍的话，实心箱子会和淡影子叠成两只，而且只在「披露且未解锁」这一小段窗口出现，
 * 平时跑不到、回归也测不出来。
 */
export function territoryPatrolChestPreview(
    site: TerritorySite,
    previewCells?: readonly number[] | null,
): boolean {
    if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) return false;
    if (!site.patrolId) return false;
    return !!previewCells && previewCells.includes(site.cellId);
}

/**
 * 站模型格（`3` 开头建筑 id / `3` 开头 rewardId / 预告表配了卡牌形象）**不展示宝箱**：
 * 模型本身就是这一格的外观（2026-12-15 第 232 批；2026-12-16 合并冲突后恢复）。
 *
 * 口径：未解锁、已解锁未领取、已领取三态都不画宝箱大图与可激活小宝箱图标，
 * 只由 `TerritoryMapView` 的卡牌形象（水手菇 / 分裂菇）站在格心；点击仍照常扣费/解锁，
 * rewardId 3 开头的固定资源点由 Model 链式解锁 + 通关并只播粒子动画。
 */

/** 站点 → 画法。状态判定的唯一真源就在这里，视图只收结果。 */
export function stationRenderOf(
    site: TerritorySite,
    input: ITerritoryMapRenderInput,
    /** 本轮唯一该挂气泡的宝箱格（`territoryChestHintCell` 的结果；`null` = 一个都不挂）。 */
    chestHintCell: number | null = null,
    /** 同一节点里不承载 UI 的格子（`territoryNodeMutedCells` 的结果）。 */
    mutedCells: ReadonlySet<number> = EMPTY_CELL_SET,
): ITerritoryStationRender {
    const stage = input.stageByCell?.get(site.cellId) ?? null;
    const station = input.stationStates?.get(site.cellId) ?? DEFAULT_STATION_STATE;
    const isOpened = station.opened;
    // 同一节点的「非建筑格」：任何状态都不画任何 UI
    if (mutedCells.has(site.cellId)) {
        const mutedPending = station.pending;
        return {
            site,
            icon: null,
            caption: '',
            // 地皮色是**地形**不是 UI：未解锁仍是泥土色，解锁后转草地（与承载格同一套 `isOpened` 判定）。
            tint: isOpened ? TERRITORY_COLORS.cleared : TERRITORY_COLORS.locked,
            badge: '',
            isLoading: mutedPending,
            interactive: !mutedPending,
        };
    }
    // 装饰模型格 / rewardId 3 开头：模型已经站在格上，不压宝箱小图标、解锁后也不画宝箱大图。
    const modelCell = hostsStationModel(site, input);
    if (!isOpened) {
        const isOpenable = station.openable;
        const isPending = station.pending;
        // 「预告关卡节点，展示气泡提示（红色未通过的状态）」。
        const bubbleText = territoryLevelBubbleText(site, stage);
        const isPreviewBattleSite = Boolean(input.previewCells?.includes(site.cellId))
            && station.battle
            && !!site.buildingId
            && bubbleText !== undefined;
        // 站点自身 `icon` 必须是 null（未解锁不画实心建筑），但气泡要抬到虚影建筑顶上
        const previewAnchor = isPreviewBattleSite
            ? stationIconOf(site, stage, input.art) : null;
        const previewBubble = isPreviewBattleSite && previewAnchor !== null;
        // 巡逻宝箱的「预告」：披露期就把真模型立出来（判据与 `renderGhost` 的让位同源）。
        // 此前这一段只有虚影那层 35% 的影子，读不出「这是野怪宝箱、里面还关着人」。
        const previewChest = territoryPatrolChestPreview(site, input.previewCells);
        // 站模型格（249 / 332）：不展示宝箱，只展示模型（点击直接领奖，见 §222 / 12-16 恢复）。
        return {
            site,
            icon: previewChest
                ? patrolChestIconOf(site, station, input)
                : null,
            // 体量与解锁后同一档（`patrolChestIconScale` 是本片模型的共用倍率）；
            // 不传会掉到 `buildScaleOf`（build 表的 1）⇒ 披露期与解锁后一大一小，切换那拍会跳。
            iconScale: previewChest ? input.art.patrolChestIconScale ?? 1 : undefined,
            isCondition: true,
            isLoading: isPending,
            conditionIcon: input.art.randomSilverIcon,
            // 固定宝箱格可激活时在价格行上方再加一颗宝箱图标（装饰模型格除外）。
            conditionChestIcon: site.type === TERRITORY_SITE_TYPE.FixedResource
                && !modelCell
                ? input.art.chestIcon ?? null
                : null,
            conditionTextColor: station.silverRed
                ? TERRITORY_COLORS.randomConditionText : TERRITORY_COLORS.randomAvailableText,
            // 预告关卡的红色编号气泡：文案复用 `model/TerritoryLevelBubble`，底图固定取
            levelBubble: previewBubble ? bubbleText : undefined,
            // 头像气泡的四件（头像 + 黄底框 + 等级角标 + 等级）只在「红底 + 玩家头像都取到」时给
            ...pvpAvatarBubbleOf(
                input,
                previewBubble && site.type === TERRITORY_SITE_TYPE.AsyncPvp
                    && !!input.art.levelBubblePendingFrame,
            ),
            levelBubbleFrame: previewBubble
                ? input.art.levelBubblePendingFrame ?? input.art.levelBubbleFrame ?? null
                : undefined,
            previewBubble,
            levelBubbleAnchorFrame: previewAnchor,
            caption: isPending
                ? ''
                : String(site.unlock.silverCost),
            tint: isOpenable ? TERRITORY_COLORS.gold : TERRITORY_COLORS.locked,
            badge: '',
            interactive: !isPending,
        };
    }
    // 宝箱格：普通宝箱（`fixedResource`）与野怪宝箱（`patrolChest`）共用状态与交互
    if (isTerritoryChestSite(site)) {
        const claimed = station.owned;
        const pending = station.pending;
        const isPatrol = site.type === TERRITORY_SITE_TYPE.PatrolChest;
        // 普通宝箱挂气泡提示
        const showHintBubble = !isPatrol && !claimed && chestHintCell === site.cellId;
        // 锚点格的宝箱图（兄弟格 / 这一档没图 ⇒ `null`）。光环挂在它后面判
        const patrolIcon = isPatrol ? patrolChestIconOf(site, station, input) : null;
        // 普通宝箱领取后清除宝箱图，状态只由地块颜色表达；
        // 🔴 站模型格（卡牌奖励格 / rewardId 3 开头 / `3` 开头装饰）全程不展示宝箱（§222）：
        // 模型站格子本身，点击由 Model 链式解锁+通关并只播粒子动画。
        return {
            site,
            icon: isPatrol
                ? patrolIcon
                : claimed || modelCell ? null : stationIconOf(site, null, input.art),
            // 巡逻宝箱的体量单独压一档（开盖版顶满格子的问题，见 art 侧的常量注释）；
            iconScale: isPatrol ? input.art.patrolChestIconScale ?? 1 : undefined,
            // 3/4 级序列帧光环（紫 / 金）：只给野怪宝箱，且等级由服务端快照定
            auraPrefab: isPatrol && patrolIcon !== null ? patrolChestAuraOf(station, input.art) : undefined,
            isLoading: pending,
            caption: '',
            levelBubble: showHintBubble ? String(site.unlock.staminaCost) : undefined,
            // 宝箱气泡用专属新底图 `frame_04`（77×87 竖向水滴，指定）
            levelBubbleFrame: showHintBubble
                ? input.art.chestBubbleFrame ?? input.art.levelBubbleFrame ?? null
                : undefined,
            levelBubbleIcon: showHintBubble ? input.art.staminaIcon ?? null : undefined,
            // 体力不够时这颗数字染红「对应的数字 UI 显示红色」。
            levelBubbleTextColor: showHintBubble
                && station.staminaShort
                ? TERRITORY_COLORS.randomConditionText : undefined,
            // 已领取（已通关）的固定资源点不再显示解锁消耗，用「已通关」绿与「可领取」区分开。
            tint: claimed ? TERRITORY_COLORS.cleared : territoryStationTint(TERRITORY_STATION_STATE.Available),
            badge: '',
            interactive: !claimed && !pending,
        };
    }
    // 所有战斗站点（`stage` / `boss` / `asyncPvp`）都在这里：先解锁展示建筑
    if (station.battle) {
        const isAsyncPvp = site.type === TERRITORY_SITE_TYPE.AsyncPvp;
        // 异步据点不再有「查不到 stage」的特例（2026-11-23 收口）
        const claimed = station.areaPassed;
        const pending = station.pending;
        // 已通关的异步据点 ⇒ 2026-11-23 图1 的「问号徽标」：94×103 蓝底方图 + 74×74 灰盾问号。
        const pvpClearBadge = isAsyncPvp && claimed
            && !!input.art.pvpClearBubbleFrame && !!input.art.pvpClearBubbleIcon;
        return {
            site,
            // 「每个章节的 BOSS 关卡塔防模式，未通过前使用关卡表里的 BOSS 形象」
            // 关卡营地两态：`claimed` 决定亮 / 暗那张（`territory_outpost_v1(_before)`）。
            icon: bossGuardOf(input, site.cellId) ? null : stationIconOf(site, stage, input.art, claimed),
            ...seriesPrefabOf(site, input.art),
            // 美术稿是 `1-1`：连字符两侧不留空格。间距由 `MAP_MARKER_BADGE_SPACING_X` 控
            levelBubble: pvpClearBadge ? undefined : territoryLevelBubbleText(site, stage),
            ...pvpAvatarBubbleOf(
                input,
                !pvpClearBadge && isAsyncPvp && !claimed && !!input.art.levelBubblePendingFrame,
            ),
            ...(pvpClearBadge
                ? { levelBubblePvpBadge: true, levelBubbleIcon: input.art.pvpClearBubbleIcon ?? null }
                : {}),
            // 气泡底图按「通没通过」二选一：未通关红 `frame_02` / 已通关蓝 `frame_03`。
            levelBubbleFrame: pvpClearBadge
                ? input.art.pvpClearBubbleFrame ?? null
                : claimed
                    ? input.art.levelBubbleFrame ?? null
                    : input.art.levelBubblePendingFrame ?? input.art.levelBubbleFrame ?? null,
            isLoading: pending,
            caption: '',
            // 已通关不再显示解锁消耗，用「已通关」绿区分开（与 fixedResource 同口径）。
            tint: claimed ? TERRITORY_COLORS.cleared
                : isAsyncPvp && station.unlocked
                    ? territoryBossTint() : territoryStationTint(station.phase),
            badge: '',
            // 「点击已通过的关卡也可以打开【领地关卡信息弹窗】」。
            interactive: !pending,
        };
    }
    // 走到这里的只剩 `bonus`（奖励据点）：上面 `station.battle` 接走 stage / boss / asyncPvp，
    // 宝箱分支接走 fixedResource / patrolChest；`stageByCell` 也只给这三类战斗站点
    // （以及巡逻宝箱）绑关卡 ⇒ 本格 `stage` 恒为 null。
    // 因此不再保留 `stage?.isBoss` / `phase` 的颜色分支 —— 旧条件在这里永不为真，
    // 留着只会让人误以为「存在没被 station.battle 接管的关卡」。
    return {
        site,
        icon: stationIconOf(site, null, input.art),
        ...seriesPrefabOf(site, input.art),
        caption: '',
        tint: station.owned ? TERRITORY_COLORS.owned : territoryUnboundTint(site.type),
        badge: '',
        interactive: true,
    };
}

/**
 * 巡逻宝箱锚点格的模型图：`territory_monsterBox_L{lv}`。
 *
 * 🔴 本片挑战通过（`patrolPassedCells` / `owned`）后**整个模型撤掉**（2026-12-11 第 186g 批）：
 * 箱子已经开了，再留一个空箱立在地图上，玩家会以为那儿还有东西可点（交互已关，点了没反应）。
 * 与普通宝箱「领取后 `icon: null`，状态只由地块颜色表达」同一口径；开盖版素材随之停用。
 */
function patrolChestIconOf(
    site: TerritorySite,
    station: ITerritoryStationState,
    input: ITerritoryMapRenderInput,
): SpriteFrame | null {
    if (!site.patrolId) return null;
    const passed = input.patrolPassedCells?.has(site.cellId) ?? station.owned;
    if (passed) return null;
    const frames = input.art.patrolChestFrames;
    if (!frames) return null;
    const lv = station.monsterBoxLv > 0 ? station.monsterBoxLv : 1;
    return frames.get(lv) ?? null;
}

/** 巡逻宝箱锚点格的序列帧光环（3 级紫 / 4 级金，与详情弹窗同一套预制）。 */
function patrolChestAuraOf(station: ITerritoryStationState, art: ITerritoryMapArt): Prefab | null {
    const key = territoryMonsterBoxAuraKey(station.monsterBoxLv);
    if (key === null) return null;
    return art.patrolChestAuras?.get(key) ?? null;
}

/**
 * 站点转建筑帧。建筑外观以地图配置的 buildingId 为准。
 *
 * `passed` = 这一格**关卡已通过**，只影响「两态外观」的建筑（白名单在
 * `model/TerritoryBuildingVariant`，目前只有 69004 据点帐篷的暗版 `_before`）：
 * 未通过画暗版、通过画原图；暗版缺帧 ⇒ 退回原图（不画空白，也不报错）。
 *
 * 🔴 默认值给 `false` 是有意的：调用方多数是「没通过」的场景（虚影 / 预告锚点），
 * 而登记的暗版只属于关卡营地；其它建筑根本没登记，传什么都不影响。
 * 已通过的站点**必须显式传 `true`**（`stationRenderOf` 的战斗分支就是这么做的），
 * 漏传的表现是「打完了还挂着暗帐篷」—— 观感 bug，零报错。
 */
export function stationIconOf(
    site: TerritorySite,
    _stage: TerritoryCampaignStage | null,
    art: ITerritoryMapArt,
    passed = false,
): SpriteFrame | null {
    const buildingId = Number(site.buildingId);
    if (Number.isFinite(buildingId) && site.buildingId) {
        if (!passed) {
            const before = art.buildBeforeFrames?.get(buildingId);
            if (before) return before;
        }
        const framed = art.buildFrames?.get(buildingId);
        if (framed) return framed;
    }
    // 关卡 / 首领 / 异步据点：没配 `buildingId`（或查不到帧）⇒ 返回 null，不画建筑。
    if (isTerritoryBattleSite(site)) return null;
    return art[TERRITORY_SITE_ART[site.type]] ?? art.stage;
}

/** 建筑体量倍率（表 `build.json` 的 `buildSize`，缺省 1）；固定资源宝箱回退图默认乘紫箱档 0.77。 */
export function buildScaleOf(site: TerritorySite, art: ITerritoryMapArt): number {
    const buildingId = Number(site.buildingId);
    if (!Number.isFinite(buildingId) || !site.buildingId) {
        // 空 `buildingId` 的固定资源宝箱回退 `art.fixedResource`（紫箱 `territory_fixed_resource_v1`，
        // 与表里 `69005` 同一张图）⇒ 必须同乘 `TERRITORY_FIXED_CHEST_ART_SCALE`（§233），
        // 否则这些格按 1 归一，比配了 `69020` 的红/橙箱大一圈。
        return site.type === TERRITORY_SITE_TYPE.FixedResource ? TERRITORY_FIXED_CHEST_ART_SCALE : 1;
    }
    const scale = art.buildScales?.get(buildingId);
    return Number.isFinite(scale) && (scale as number) > 0 ? (scale as number) : 1;
}

/** 序列帧建筑**的预制体（`69009` 篝火；清单在 `model/TerritorySeriesBuilding`）。 */
function seriesPrefabOf(site: TerritorySite, art: ITerritoryMapArt): { seriesPrefab?: Prefab | null } {
    const buildingId = Number(site.buildingId);
    if (!Number.isFinite(buildingId) || !site.buildingId) return {};
    const prefab = art.seriesBuildings?.get(buildingId);
    return prefab ? { seriesPrefab: prefab } : {};
}
