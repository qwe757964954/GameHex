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
import type { ITerritoryStationRender, TerritoryStationTarget } from './TerritoryStationView';
import { territoryUsesBottomAnchor } from './TerritoryStationView';
import { territoryBuildingLift } from '../model/TerritoryBuildingLift';
import { territoryBuildingHeightFit } from '../model/TerritoryBuildingVariant';
import { territoryDecorationTrees, territoryUsesScatteredTree } from '../model/TerritoryDecorationScatter';
import { territorySeriesBuildingTapLoops } from '../model/TerritorySeriesBuilding';
import { isTerritoryIdleMowerBuilding } from '../model/TerritoryMowerIdle';
import {
    TERRITORY_COLORS,
    TERRITORY_STATION_STATE,
    territoryBossTint,
    territoryStationTint,
    territoryUnboundTint,
} from './TerritoryTheme';

const EMPTY_CELL_SET: ReadonlySet<number> = new Set<number>();

/**
 * 关卡空格上的展示建筑（`levelFirstPassReward.firstPassBuildingShow`）→ 站点渲染内容。
 *
 * 沿用随机格 / 站点装饰建筑同一套摆放与动画口径：
 * - 帧：未通过时若有「通过前」变体（`69004`）取 `buildBeforeFrames`，否则 `buildFrames`；通过后统一 `buildFrames`；
 * - 几何：`buildScales`（buildSize）、`territoryUsesBottomAnchor`、`territoryBuildingHeightFit`、
 *   `territoryBuildingLift`、四棵散落树 `territoryDecorationTrees(cellId)`；
 * - 动画：序列帧建筑 `seriesPrefab` / `seriesTapLoops`（69006 / 69009）、原地割草机 `mowerIdle`（69023）；
 * - 气泡：带 `bubbleText` 的建筑点击弹说明气泡（`site: null` 走 `TerritoryStationView` 装饰气泡分支）。
 *
 * 不带奖励光圈；`site: null` 让点击只喂装饰动画 / 气泡，不派发选关意图（关卡入口仍在承载格）。
 * 通过后由调用方继续渲染同一份内容（不按 `areaPassed` 过滤）⇒ 装饰保留，奖励展示位另算。
 */
export function stageBuildingStationRenderOf(
    site: TerritorySite,
    buildingId: number,
    input: ITerritoryMapRenderInput,
    interactive = true,
): ITerritoryStationRender {
    const art = input.art;
    const station = input.stationStates?.get(site.cellId) ?? DEFAULT_STATION_STATE;
    const before = !station.areaPassed ? art.buildBeforeFrames?.get(buildingId) ?? null : null;
    const frame = before ?? art.buildFrames?.get(buildingId) ?? null;
    const bubbleText = frame !== null ? art.buildBubbles?.get(buildingId) ?? '' : '';
    const scatter = frame !== null && territoryUsesScatteredTree(buildingId)
        ? territoryDecorationTrees(site.cellId)
        : null;
    const mowerIdle = frame !== null && isTerritoryIdleMowerBuilding(buildingId);
    return {
        site: null,
        icon: frame,
        iconScale: art.buildScales?.get(buildingId) ?? 1,
        bottomAnchor: territoryUsesBottomAnchor(buildingId),
        iconHeightFit: territoryBuildingHeightFit(buildingId),
        scatter,
        iconLift: territoryBuildingLift(buildingId),
        seriesPrefab: frame !== null ? art.seriesBuildings?.get(buildingId) ?? null : null,
        seriesTapLoops: frame !== null ? territorySeriesBuildingTapLoops(buildingId) : 0,
        ...(mowerIdle ? { mowerIdle: true, mowerSmokeFrames: art.mowerSmokeFrames ?? null } : {}),
        bubbleText,
        levelBubbleFrame: bubbleText !== '' ? art.levelBubbleFrame ?? null : null,
        decorationBubbleFrame: bubbleText !== '' ? art.decorationBubbleFrame ?? null : null,
        tint: station.areaPassed ? TERRITORY_COLORS.owned : TERRITORY_COLORS.cleared,
        caption: '',
        badge: '',
        interactive: interactive && !station.pending,
    };
}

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

const TERRITORY_SITE_ART: Readonly<Record<TERRITORY_SITE_TYPE, TerritorySiteArtKey>> = {
    stage: 'stage',
    boss: 'boss',
    asyncPvp: 'asyncPvp',
    fixedResource: 'fixedResource',
    bonus: 'bonus',
    patrolChest: 'fixedResource',
};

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
        levelBubbleAvatarFrame: input.art.pvpBubbleAvatarFrame ?? null,
        levelBubbleLevelFrame: input.art.pvpBubbleLevelFrame ?? null,
        levelBubbleLevel: Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0,
    };
}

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

function hostsStationModel(site: TerritorySite, input: ITerritoryMapRenderInput): boolean {
    return territoryCellHostsModel(site.buildingId, input.bonusCards, site.cellId, site.rewardId);
}

export function territoryPatrolChestPreview(
    site: TerritorySite,
    previewCells?: readonly number[] | null,
): boolean {
    if (site.type !== TERRITORY_SITE_TYPE.PatrolChest) return false;
    if (!site.patrolId) return false;
    return !!previewCells && previewCells.includes(site.cellId);
}


export function stationRenderOf(
    site: TerritorySite,
    input: ITerritoryMapRenderInput,
    chestHintCell: number | null = null,
    mutedCells: ReadonlySet<number> = EMPTY_CELL_SET,
    latestPassedStageLevelId = 0,
): ITerritoryStationRender {
    const stage = input.stageByCell?.get(site.cellId) ?? null;
    const station = input.stationStates?.get(site.cellId) ?? DEFAULT_STATION_STATE;
    const isOpened = station.opened;
    if (mutedCells.has(site.cellId)) {
        const mutedPending = station.pending;
        return {
            site,
            icon: null,
            caption: '',
            tint: isOpened ? TERRITORY_COLORS.cleared : TERRITORY_COLORS.locked,
            badge: '',
            isLoading: mutedPending,
            interactive: !mutedPending,
        };
    }
    const modelCell = hostsStationModel(site, input);
    if (!isOpened) {
        const isOpenable = station.openable;
        const isPending = station.pending;
        const bubbleText = territoryLevelBubbleText(site, stage);
        const isPreviewBattleSite = Boolean(input.previewCells?.includes(site.cellId))
            && station.battle
            && !!site.buildingId
            && bubbleText !== undefined;
        const previewAnchor = isPreviewBattleSite
            ? stationIconOf(site, stage, input.art) : null;
        const previewBubble = isPreviewBattleSite && previewAnchor !== null;
        const previewChest = territoryPatrolChestPreview(site, input.previewCells);
        return {
            site,
            icon: previewChest
                ? patrolChestIconOf(site, station, input)
                : null,
            iconScale: previewChest ? input.art.patrolChestIconScale ?? 1 : undefined,
            isCondition: true,
            isLoading: isPending,
            conditionIcon: input.art.randomSilverIcon,
            conditionChestIcon: site.type === TERRITORY_SITE_TYPE.FixedResource
                && !modelCell
                ? input.art.chestIcon ?? null
                : null,
            conditionTextColor: station.silverRed
                ? TERRITORY_COLORS.randomConditionText : TERRITORY_COLORS.randomAvailableText,
            levelBubble: previewBubble ? bubbleText : undefined,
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
    if (isTerritoryChestSite(site)) {
        const claimed = station.owned;
        const pending = station.pending;
        const isPatrol = site.type === TERRITORY_SITE_TYPE.PatrolChest;
        const showHintBubble = !isPatrol && !claimed && chestHintCell === site.cellId;
        const patrolIcon = isPatrol ? patrolChestIconOf(site, station, input) : null;
        return {
            site,
            icon: isPatrol
                ? patrolIcon
                : claimed || modelCell ? null : stationIconOf(site, null, input.art),
            iconScale: isPatrol ? input.art.patrolChestIconScale ?? 1 : undefined,
            auraPrefab: isPatrol && patrolIcon !== null ? patrolChestAuraOf(station, input.art) : undefined,
            isLoading: pending,
            caption: '',
            levelBubble: showHintBubble ? String(site.unlock.staminaCost) : undefined,
            levelBubbleFrame: showHintBubble
                ? input.art.chestBubbleFrame ?? input.art.levelBubbleFrame ?? null
                : undefined,
            levelBubbleIcon: showHintBubble ? input.art.staminaIcon ?? null : undefined,
            levelBubbleTextColor: showHintBubble
                && station.staminaShort
                ? TERRITORY_COLORS.randomConditionText : undefined,
            tint: claimed ? TERRITORY_COLORS.cleared : territoryStationTint(TERRITORY_STATION_STATE.Available),
            badge: '',
            interactive: modelCell ? !pending : !claimed && !pending,
        };
    }
    if (station.battle) {
        const isAsyncPvp = site.type === TERRITORY_SITE_TYPE.AsyncPvp;
        const claimed = station.areaPassed;
        const pending = station.pending;
        const hidePassedStageBubble = !isAsyncPvp && claimed && latestPassedStageLevelId > 0
            && stage !== null && stage.levelId !== latestPassedStageLevelId;
        const pvpClearBadge = isAsyncPvp && claimed
            && !!input.art.pvpClearBubbleFrame && !!input.art.pvpClearBubbleIcon;
        return {
            site,
            icon: bossGuardOf(input, site.cellId) ? null : stationIconOf(site, stage, input.art, claimed),
            ...seriesPrefabOf(site, input.art),
            levelBubble: pvpClearBadge || hidePassedStageBubble
                ? undefined : territoryLevelBubbleText(site, stage),
            ...pvpAvatarBubbleOf(
                input,
                !pvpClearBadge && isAsyncPvp && !claimed && !!input.art.levelBubblePendingFrame,
            ),
            ...(pvpClearBadge
                ? { levelBubblePvpBadge: true, levelBubbleIcon: input.art.pvpClearBubbleIcon ?? null }
                : {}),
            levelBubbleFrame: pvpClearBadge
                ? input.art.pvpClearBubbleFrame ?? null
                : claimed
                    ? input.art.levelBubbleFrame ?? null
                    : input.art.levelBubblePendingFrame ?? input.art.levelBubbleFrame ?? null,
            isLoading: pending,
            caption: '',
            tint: claimed ? TERRITORY_COLORS.cleared
                : isAsyncPvp && station.unlocked
                    ? territoryBossTint() : territoryStationTint(station.phase),
            badge: '',
            interactive: !pending,
        };
    }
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

function patrolChestAuraOf(station: ITerritoryStationState, art: ITerritoryMapArt): Prefab | null {
    const key = territoryMonsterBoxAuraKey(station.monsterBoxLv);
    if (key === null) return null;
    return art.patrolChestAuras?.get(key) ?? null;
}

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
    if (isTerritoryBattleSite(site)) return null;
    return art[TERRITORY_SITE_ART[site.type]] ?? art.stage;
}

export function buildScaleOf(site: TerritorySite, art: ITerritoryMapArt): number {
    const buildingId = Number(site.buildingId);
    if (!Number.isFinite(buildingId) || !site.buildingId) {
        return site.type === TERRITORY_SITE_TYPE.FixedResource ? TERRITORY_FIXED_CHEST_ART_SCALE : 1;
    }
    const scale = art.buildScales?.get(buildingId);
    return Number.isFinite(scale) && (scale as number) > 0 ? (scale as number) : 1;
}

function seriesPrefabOf(site: TerritorySite, art: ITerritoryMapArt): { seriesPrefab?: Prefab | null } {
    const buildingId = Number(site.buildingId);
    if (!Number.isFinite(buildingId) || !site.buildingId) return {};
    const prefab = art.seriesBuildings?.get(buildingId);
    return prefab ? { seriesPrefab: prefab } : {};
}

function sameStationColor(prev: unknown, next: unknown): boolean {
    if (prev === next) return true;
    if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') return false;
    const left = prev as { r?: number; g?: number; b?: number; a?: number };
    const right = next as { r?: number; g?: number; b?: number; a?: number };
    return left.r === right.r && left.g === right.g && left.b === right.b && left.a === right.a;
}

function sameStationTarget(prev: TerritoryStationTarget | null, next: TerritoryStationTarget | null): boolean {
    if (prev === next) return true;
    if (!prev || !next || prev.cellId !== next.cellId) return false;
    const prevRandom = 'kind' in prev;
    const nextRandom = 'kind' in next;
    return prevRandom && nextRandom && (prev as { kind?: unknown }).kind === (next as { kind?: unknown }).kind;
}

function sameStationScatter(
    prev: ITerritoryStationRender['scatter'],
    next: ITerritoryStationRender['scatter'],
): boolean {
    if (prev === next) return true;
    const left = prev ?? [];
    const right = next ?? [];
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
        if (left[index].x !== right[index].x
            || left[index].y !== right[index].y
            || left[index].scale !== right[index].scale) return false;
    }
    return true;
}

function sameStationFrames(
    prev: readonly SpriteFrame[] | null | undefined,
    next: readonly SpriteFrame[] | null | undefined,
): boolean {
    if (prev === next) return true;
    if (!prev || !next || prev.length !== next.length) return false;
    for (let index = 0; index < prev.length; index += 1) {
        if (prev[index] !== next[index]) return false;
    }
    return true;
}

export function sameTerritoryStationRender(prev: ITerritoryStationRender, next: ITerritoryStationRender): boolean {
    if (prev === next) return true;
    if (!sameStationTarget(prev.site, next.site)) return false;
    if (prev.icon !== next.icon) return false;
    const prevScale = prev.iconScale && prev.iconScale > 0 ? prev.iconScale : 1;
    const nextScale = next.iconScale && next.iconScale > 0 ? next.iconScale : 1;
    if (prevScale !== nextScale) return false;
    if ((prev.bottomAnchor === true) !== (next.bottomAnchor === true)) return false;
    if ((prev.iconHeightFit === true) !== (next.iconHeightFit === true)) return false;
    if (!sameStationScatter(prev.scatter, next.scatter)) return false;
    if ((prev.seriesPrefab ?? null) !== (next.seriesPrefab ?? null)) return false;
    if ((prev.auraPrefab ?? null) !== (next.auraPrefab ?? null)) return false;
    const prevLoops = Math.max(0, Math.floor(Number(prev.seriesTapLoops) || 0));
    const nextLoops = Math.max(0, Math.floor(Number(next.seriesTapLoops) || 0));
    if (prevLoops !== nextLoops) return false;
    if ((prev.mowerIdle === true) !== (next.mowerIdle === true)) return false;
    if (!sameStationFrames(prev.mowerSmokeFrames, next.mowerSmokeFrames)) return false;
    if ((prev.bubbleText ?? '') !== (next.bubbleText ?? '')) return false;
    const prevLift = Number(prev.iconLift);
    const nextLift = Number(next.iconLift);
    if ((Number.isFinite(prevLift) ? prevLift : 0) !== (Number.isFinite(nextLift) ? nextLift : 0)) return false;
    if ((prev.isCondition === true) !== (next.isCondition === true)) return false;
    if ((prev.conditionIcon ?? null) !== (next.conditionIcon ?? null)) return false;
    if (!sameStationColor(prev.conditionTextColor ?? null, next.conditionTextColor ?? null)) return false;
    if ((prev.conditionChestIcon ?? null) !== (next.conditionChestIcon ?? null)) return false;
    if (prev.caption !== next.caption) return false;
    if (!sameStationColor(prev.tint, next.tint)) return false;
    if (prev.badge !== next.badge) return false;
    if ((prev.levelBubble ?? '') !== (next.levelBubble ?? '')) return false;
    if ((prev.levelBubbleIcon ?? null) !== (next.levelBubbleIcon ?? null)) return false;
    if ((prev.levelBubbleFrame ?? null) !== (next.levelBubbleFrame ?? null)) return false;
    if ((prev.decorationBubbleFrame ?? null) !== (next.decorationBubbleFrame ?? null)) return false;
    if ((prev.levelBubblePortrait ?? null) !== (next.levelBubblePortrait ?? null)) return false;
    if ((prev.levelBubbleAvatarFrame ?? null) !== (next.levelBubbleAvatarFrame ?? null)) return false;
    if ((prev.levelBubbleLevelFrame ?? null) !== (next.levelBubbleLevelFrame ?? null)) return false;
    const prevLevel = Math.max(0, Math.floor(Number(prev.levelBubbleLevel ?? 0) || 0));
    const nextLevel = Math.max(0, Math.floor(Number(next.levelBubbleLevel ?? 0) || 0));
    if (prevLevel !== nextLevel) return false;
    if ((prev.levelBubblePvpBadge === true) !== (next.levelBubblePvpBadge === true)) return false;
    if ((prev.previewBubble === true) !== (next.previewBubble === true)) return false;
    if ((prev.levelBubbleAnchorFrame ?? null) !== (next.levelBubbleAnchorFrame ?? null)) return false;
    if ((prev.levelBubbleAnchorHeight ?? 0) !== (next.levelBubbleAnchorHeight ?? 0)) return false;
    if (!sameStationColor(prev.levelBubbleTextColor ?? null, next.levelBubbleTextColor ?? null)) return false;
    if (!!prev.interactive !== !!next.interactive) return false;
    if ((prev.isLoading === true) !== (next.isLoading === true)) return false;
    if ((prev.hidden === true) !== (next.hidden === true)) return false;
    return true;
}
