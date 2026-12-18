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
