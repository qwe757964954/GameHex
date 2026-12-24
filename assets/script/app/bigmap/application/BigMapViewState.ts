import { bigMapFootprintHexIds } from '../model/BigMapBase';
import type { IBigMapDaySnapshot } from '../model/BigMapSnapshot';
import {
    bigMapPlayerBaseColorSlot,
    type ITerritoryColorRegion,
} from '../model/BigMapTerritoryColor';
import type { BigMapResType, IBigMapBuildingConfig, IBigMapCampConfig, IBigMapWorld } from '../model/BigMapTypes';
import type {
    BigMapModel,
    IBigMapBuildEntryView,
    IBigMapCityView,
    IBigMapMonsterView,
    IBigMapPlotCellView,
    IBigMapPlotDetailView,
    IBigMapQueueUnlockInfo,
    IBigMapQueueView,
    IBigMapResourceView,
} from './BigMapModel';

export type { IBigMapResourceView, IBigMapPlotCellView, IBigMapPlotDetailView, IBigMapCityView, IBigMapMonsterView };

export enum BigMapMode {
    World = 'world',
    Base = 'base',
}

export interface IBigMapUiState {
    readonly mode: BigMapMode;
    readonly selectedCityId: number;
    readonly selectedMonsterId: number;
    readonly selectedPlotHexId: number;

    readonly aimPlotHexId: number;
    readonly selectedBaseHexId: number;
    readonly pendingBuildingId: number;
    readonly pendingMoveInstanceId: number;
    readonly baseActionPending: boolean;
    readonly enteringBattle: boolean;
    readonly buildMenuVisible: boolean;
    readonly campRolesVisible: boolean;
    readonly campRoleIndex: number;
    readonly campRoleId: string;
    readonly confirmingPlayerAttack: boolean;
    readonly pendingCampMoveId: number;
    readonly campMoveTargetValid: boolean;
    readonly selectedOtherBaseHexId: number;
    readonly otherBaseDefenseVisible: boolean;
}

export interface IBigMapViewState {
    readonly ui: IBigMapUiState;
    readonly world: IBigMapWorld;
    readonly mainBuildingId: number;
    readonly playerBaseHexId: number;
    readonly playerCampId: number;
    readonly selfRoleId: string;
    readonly playerAttackReason: string;
    readonly isServerBase: boolean;
    readonly actionRecoverSeconds: number | null;
    readonly canHarvest: boolean;
    readonly adventureChapter: number;
    readonly resourceIcons: ReadonlyMap<BigMapResType, string>;
    readonly buildingConfigs: ReadonlyMap<number, IBigMapBuildingConfig>;
    readonly campConfigs: ReadonlyMap<number, IBigMapCampConfig>;
    readonly territories: readonly ITerritoryColorRegion[];
    readonly territoryColorSlots: ReadonlyMap<number, number>;
    readonly playerBaseTerritorySlot: number | null;
    readonly resources: readonly IBigMapResourceView[];
    readonly plots: readonly IBigMapPlotCellView[];
    readonly plotDetails: ReadonlyMap<number, IBigMapPlotDetailView>;
    readonly collectableBuildings: ReadonlySet<number>;
    readonly buildMenu: readonly IBigMapBuildEntryView[];

    readonly placeableHexIds: readonly number[];

    readonly moveableHexIds: readonly number[];

    readonly unlockedPlotHexIds: readonly number[];

    readonly needsMainPlacement: boolean;

    readonly plotRows: number;
    readonly plotCols: number;
    readonly queues: readonly IBigMapQueueView[];
    readonly queueUnlock: IBigMapQueueUnlockInfo;
    readonly cities: ReadonlyMap<number, IBigMapCityView>;
    readonly monsters: ReadonlyMap<number, IBigMapMonsterView>;
    readonly daySnapshot: IBigMapDaySnapshot | null;
}

export function bigMapPlotFootprintHexIds(
    buildingConfigs: ReadonlyMap<number, IBigMapBuildingConfig> | undefined,
    plotRows: number,
    plotCols: number,
    buildingId: number,
    anchorHexId: number,
): readonly number[] {
    return bigMapFootprintHexIds(plotRows, plotCols, buildingConfigs?.get(buildingId)?.occupyHex ?? 1, anchorHexId);
}

export function buildBigMapViewState(model: BigMapModel, ui: IBigMapUiState): IBigMapViewState {
    const plots = model.plotCells();
    const grid = model.plotGrid();
    const plotDetails = new Map<number, IBigMapPlotDetailView>();
    const detailByAnchor = new Map<number, IBigMapPlotDetailView | null>();
    for (const plot of plots) {
        if (plot.slot === 'empty') continue;
        const anchor = plot.anchorHexId >= 0 ? plot.anchorHexId : plot.hexId;
        if (!detailByAnchor.has(anchor)) detailByAnchor.set(anchor, model.plotDetail(plot.hexId));
        const detail = detailByAnchor.get(anchor);
        if (detail && (plot.anchorHexId < 0 || plot.anchorHexId === plot.hexId)) plotDetails.set(plot.hexId, detail);
    }
    const territories = model.territoryRegions();
    const territoryColorSlots = model.territoryColorSlots();
    const playerBaseTerritorySlot = bigMapPlayerBaseColorSlot(model.playerCampId, territoryColorSlots);
    const cities = new Map(model.allCityViews().map((city) => [city.cityId, city]));
    const monsters = new Map<number, IBigMapMonsterView>();
    for (const site of model.world.monsters) {
        const monster = model.monsterView(site.instanceId);
        if (monster) monsters.set(site.instanceId, monster);
    }
    const role = ui.campRolesVisible ? cities.get(ui.selectedCityId)?.campRoles[ui.campRoleIndex] : undefined;
    return {
        playerAttackReason: ui.campRolesVisible ? model.playerAttackReason(role) : '',
        ui: { ...ui }, world: model.world, mainBuildingId: model.mainBuildingId,
        playerBaseHexId: model.playerBaseHexId, playerCampId: model.playerCampId, selfRoleId: model.selfRoleId,
        isServerBase: model.isServerBase, actionRecoverSeconds: model.actionRecoverSeconds,
        canHarvest: model.canHarvest, adventureChapter: model.adventureChapter,
        resourceIcons: model.resourceIcons, buildingConfigs: model.buildingConfigs, campConfigs: model.campConfigs,
        territories, territoryColorSlots, playerBaseTerritorySlot, resources: model.resourceBar(), plots, plotDetails,
        collectableBuildings: model.collectableBuildingIds(),
        buildMenu: model.buildMenu(), queues: model.queues(), queueUnlock: model.queueUnlockInfo(),

        placeableHexIds: ui.pendingBuildingId !== 0 ? model.placeableHexIds(ui.pendingBuildingId) : [],

        moveableHexIds: ui.pendingMoveInstanceId !== 0 ? model.moveableHexIds(ui.pendingMoveInstanceId) : [],
        unlockedPlotHexIds: model.unlockedPlotHexIds(), needsMainPlacement: model.needsMainPlacement(),
        plotRows: grid.rows, plotCols: grid.cols,
        cities, monsters, daySnapshot: model.daySnapshot(),
    };
}
