import type { IBigMapDaySnapshot } from '../model/BigMapSnapshot';
import type { ITerritoryColorRegion } from '../model/BigMapTerritoryColor';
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

/** 大地图主视图模式：基地内景 / 世界地图。 */
export enum BigMapMode {
    World = 'world',
    Base = 'base',
}

export interface IBigMapUiState {
    readonly mode: BigMapMode;
    readonly selectedCityId: number;
    readonly selectedMonsterId: number;
    readonly selectedPlotHexId: number;
    readonly selectedBaseHexId: number;
    readonly pendingBuildingId: number;
    readonly pendingMoveInstanceId: number;
    readonly baseActionPending: boolean;
    readonly enteringBattle: boolean;
    readonly buildMenuVisible: boolean;
    readonly campRolesVisible: boolean;
    readonly campRoleIndex: number;
    readonly pendingCampMoveId: number;
}

/** 数据消息不携带 Model、Controller 或业务回调。 */
export interface IBigMapViewState {
    readonly ui: IBigMapUiState;
    readonly world: IBigMapWorld;
    readonly mainBuildingId: number;
    readonly playerBaseHexId: number;
    readonly playerCampId: number;
    readonly selfRoleId: string;
    readonly isServerBase: boolean;
    readonly actionRecoverSeconds: number | null;
    readonly canHarvest: boolean;
    readonly adventureChapter: number;
    readonly resourceIcons: ReadonlyMap<BigMapResType, string>;
    readonly buildingConfigs: ReadonlyMap<number, IBigMapBuildingConfig>;
    readonly campConfigs: ReadonlyMap<number, IBigMapCampConfig>;
    readonly territories: readonly ITerritoryColorRegion[];
    readonly resources: readonly IBigMapResourceView[];
    readonly plots: readonly IBigMapPlotCellView[];
    readonly plotDetails: ReadonlyMap<number, IBigMapPlotDetailView>;
    readonly queueNames: ReadonlyMap<number, string>;
    /** 在建格 → 建筑 id（建造中的格不在 `plots` 的建筑里，画图要靠它）。 */
    readonly queueBuildingIds: ReadonlyMap<number, number>;
    readonly collectableBuildings: ReadonlySet<number>;
    readonly buildMenu: readonly IBigMapBuildEntryView[];
    /**
     *摆放态下「哪些空格放得下」（红绿预判）。
     *
     *不在摆放态时恒为空数组。只是客户端预判：联机时以服务端回包为准。
     */
    readonly placeableHexIds: readonly number[];
    /**
     *移建态下「哪些空格落得下」（红绿预判），用 `bigMapCanMove` 逐格判定。
     *
     *不在移建态时恒为空数组；原格不在内（`bigMapCanMove` 对原格返回 false）。
     *只是客户端预判：联机时以服务端回包为准。
     */
    readonly moveableHexIds: readonly number[];
    readonly queues: readonly IBigMapQueueView[];
    readonly queueUnlock: IBigMapQueueUnlockInfo;
    readonly cities: ReadonlyMap<number, IBigMapCityView>;
    readonly monsters: ReadonlyMap<number, IBigMapMonsterView>;
    readonly daySnapshot: IBigMapDaySnapshot | null;
}

export function buildBigMapViewState(model: BigMapModel, ui: IBigMapUiState): IBigMapViewState {
    const plots = model.plotCells();
    const plotDetails = new Map<number, IBigMapPlotDetailView>();
    const queueNames = new Map<number, string>();
    const queueBuildingIds = new Map<number, number>();
    for (const plot of plots) {
        const detail = model.plotDetail(plot.hexId);
        if (detail) plotDetails.set(plot.hexId, detail);
        queueNames.set(plot.hexId, model.buildingNameOfQueueAt(plot.hexId));
        queueBuildingIds.set(plot.hexId, model.buildingIdOfQueueAt(plot.hexId));
    }
    const cities = new Map(model.allCityViews().map((city) => [city.cityId, city]));
    const monsters = new Map<number, IBigMapMonsterView>();
    for (const site of model.world.monsters) {
        const monster = model.monsterView(site.instanceId);
        if (monster) monsters.set(site.instanceId, monster);
    }
    return {
        ui: { ...ui }, world: model.world, mainBuildingId: model.mainBuildingId,
        playerBaseHexId: model.playerBaseHexId, playerCampId: model.playerCampId, selfRoleId: model.selfRoleId,
        isServerBase: model.isServerBase, actionRecoverSeconds: model.actionRecoverSeconds,
        canHarvest: model.canHarvest, adventureChapter: model.adventureChapter,
        resourceIcons: model.resourceIcons, buildingConfigs: model.buildingConfigs, campConfigs: model.campConfigs,
        territories: model.territoryRegions(), resources: model.resourceBar(), plots, plotDetails, queueNames, queueBuildingIds,
        collectableBuildings: new Set(Array.from(model.buildingConfigs.keys()).filter((id) => model.canCollectBuilding(id))),
        buildMenu: model.buildMenu(), queues: model.queues(), queueUnlock: model.queueUnlockInfo(),
        //只有摆放态才算：没选建筑时不必逐格跑 `bigMapCanPlace`（25 次规则判定白跑）。
        placeableHexIds: ui.pendingBuildingId !== 0 ? model.placeableHexIds(ui.pendingBuildingId) : [],
        //移建态同理：逐格跑 `bigMapCanMove`，给长按拖动 / 卡片移动提供红绿落点。
        moveableHexIds: ui.pendingMoveInstanceId !== 0 ? model.moveableHexIds(ui.pendingMoveInstanceId) : [],
        cities, monsters, daySnapshot: model.daySnapshot(),
    };
}
