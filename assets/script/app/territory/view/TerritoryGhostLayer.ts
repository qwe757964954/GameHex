import { instantiate, Node, Prefab, UITransform } from 'cc';
import type { TerritoryCampaignStage } from '../model/TerritoryCampaignConfig';
import type { ITerritoryMapPoint } from '../model/TerritoryMapLayout';
import type { TerritorySite } from '../model/TerritoryMapConfig';
import { territoryBuildingLift } from '../model/TerritoryBuildingLift';
import { territoryBuildingHeightFit } from '../model/TerritoryBuildingVariant';
import type { ITerritoryMapArt } from './TerritoryMapArt';
import { buildScaleOf, stationIconOf } from './TerritoryStationPresentation';
import { TerritoryStationView, territoryUsesBottomAnchor } from './TerritoryStationView';
import { TERRITORY_COLORS } from './TerritoryTheme';

const TERRITORY_GHOST_LAYER = 'StationGhostLayer';
const TERRITORY_GHOST_SHELL = 'Shell';
const TERRITORY_GHOST_OPACITY = 0.35;
export const TERRITORY_GHOST_FADE_SECONDS = 0.2;

export interface ITerritoryGhostLayerHost {
    readonly stationPrefab: Prefab | null;
    readonly stationIconLayer: Node | null;
    readonly stationCaptionLayer: Node | null;
    readonly stationBadgeLayer: Node | null;
    readonly gridLayer: Node | null;
    readonly cloudRoot: Node | null;
    readonly ghostLayer?: Node | null;
    readonly ghostShell?: Node | null;
    readonly previewCinemaRevealPending: boolean;
    cellCenter(point: ITerritoryMapPoint): ITerritoryMapPoint;
}

export interface ITerritoryGhostSyncInput {
    readonly map: { readonly id: string; readonly sites: readonly TerritorySite[] };
    readonly layout: { readonly points: ReadonlyMap<number, ITerritoryMapPoint> };
    readonly progress: { isCellUnlocked(cellId: number): boolean; isOwned(cellId: number): boolean };
    readonly stageByCell: ReadonlyMap<number, TerritoryCampaignStage>;
    readonly art: ITerritoryMapArt;
    readonly previewCells?: readonly number[];
}

/** 领地建筑虚影层协作者：管理提前披露虚影的同步、淡入淡出与清理。 */
export class TerritoryGhostLayer {
    readonly views = new Map<number, TerritoryStationView>();
    readonly fades = new Map<number, number>();
    readonly fadeIn = new Map<number, number>();
    readonly wanted = new Set<number>();
    readonly previewSet = new Set<number>();
    layer: Node | null = null;
    shell: Node | null = null;
    key = '';

    sync<TInput extends ITerritoryGhostSyncInput>(
        input: TInput,
        renderGhost: (site: TerritorySite, input: TInput, point: ITerritoryMapPoint) => boolean,
    ): void {
        if (input.map.id !== this.key) {
            this.key = input.map.id;
            this.clear();
        }
        const previewCells = input.previewCells;
        if ((!previewCells || previewCells.length === 0) && this.views.size === 0) return;

        const previewSet = this.previewSet;
        previewSet.clear();
        if (previewCells) {
            for (let i = 0; i < previewCells.length; i += 1) previewSet.add(previewCells[i]);
        }
        const wanted = this.wanted;
        wanted.clear();
        for (const site of input.map.sites) {
            if (!previewSet.has(site.cellId) || !site.buildingId) continue;
            if (input.progress.isCellUnlocked(site.cellId) || input.progress.isOwned(site.cellId)) continue;
            const point = input.layout.points.get(site.cellId);
            if (!point) continue;
            if (!renderGhost(site, input, point)) continue;
            wanted.add(site.cellId);
        }
        for (const cellId of this.views.keys()) {
            if (wanted.has(cellId)) continue;
            const activated = input.progress.isCellUnlocked(cellId) || input.progress.isOwned(cellId);
            if (!activated) {
                this.drop(cellId);
                continue;
            }
            if (!this.fades.has(cellId)) this.fades.set(cellId, TERRITORY_GHOST_FADE_SECONDS);
        }
    }

    renderGhost(
        site: TerritorySite,
        input: ITerritoryGhostSyncInput,
        point: ITerritoryMapPoint,
        host: ITerritoryGhostLayerHost,
    ): boolean {
        const frame = stationIconOf(site, input.stageByCell.get(site.cellId) ?? null, input.art);
        if (!frame) return false;
        const layer = this.ensureLayer(host);
        const shell = this.shell;
        if (!layer || !shell) return false;

        let view = this.views.get(site.cellId);
        if (view && !view.isValid) {
            this.views.delete(site.cellId);
            view = undefined;
        }
        if (!view) {
            const node = instantiate(host.stationPrefab);
            node.layer = layer.layer;
            node.name = `Ghost_${site.id}`;
            node.setParent(shell);
            view = node.getComponent(TerritoryStationView);
            if (!view) {
                node.destroy();
                return false;
            }
            view.initialize({ icon: layer, caption: shell, text: shell, badge: shell, hit: shell }, false);
            this.views.set(site.cellId, view);
            if (host.previewCinemaRevealPending) this.fadeIn.set(site.cellId, TERRITORY_GHOST_FADE_SECONDS);
        }
        const center = host.cellCenter(point);
        view.setMapPosition(center.x, center.y, 0);
        view.render({
            site: null,
            icon: frame,
            iconScale: buildScaleOf(site, input.art),
            bottomAnchor: territoryUsesBottomAnchor(Number(site.buildingId)),
            // 虚影与站点同口径（细高图按可见高归一，见 `model/TerritoryBuildingVariant`）。
            iconHeightFit: territoryBuildingHeightFit(Number(site.buildingId)),
            iconLift: territoryBuildingLift(Number(site.buildingId)),
            caption: '',
            tint: TERRITORY_COLORS.locked,
            badge: '',
            interactive: false,
        });
        if (this.fadeIn.has(site.cellId)) view.setGhostOpacity(0);
        else if (!this.fades.has(site.cellId)) view.setGhostOpacity(TERRITORY_GHOST_OPACITY);
        return true;
    }

    ensureLayer(host: ITerritoryGhostLayerHost): Node | null {
        if (this.layer?.isValid && this.shell?.isValid) return this.layer;
        if (host.ghostLayer?.isValid) {
            this.layer = host.ghostLayer;
            this.shell = host.ghostShell?.isValid
                ? host.ghostShell
                : (this.layer.getChildByName('GhostShell') ?? this.layer.getChildByName(TERRITORY_GHOST_SHELL));
            if (this.shell?.isValid) this.shell.active = false;
            return this.layer;
        }
        const iconLayer = host.stationIconLayer;
        const parent = iconLayer?.parent;
        if (!parent || !iconLayer) return null;
        let layer = parent.getChildByName(TERRITORY_GHOST_LAYER);
        if (!layer) {
            layer = new Node(TERRITORY_GHOST_LAYER);
            layer.layer = iconLayer.layer;
            layer.setPosition(0, host.gridLayer?.position.y ?? 0, 0);
            layer.setParent(parent);
            layer.addComponent(UITransform);
            const above = host.cloudRoot?.isValid
                ? host.cloudRoot
                : (host.stationCaptionLayer ?? host.stationBadgeLayer);
            if (above && above.parent === parent) layer.setSiblingIndex(above.getSiblingIndex());
        }
        this.layer = layer;
        let shell = layer.getChildByName('GhostShell') ?? layer.getChildByName(TERRITORY_GHOST_SHELL);
        if (!shell) {
            shell = new Node(TERRITORY_GHOST_SHELL);
            shell.layer = layer.layer;
            shell.setParent(layer);
            shell.addComponent(UITransform);
            // 非图标子节点与 Button 节点收拢进 inactive 壳，防止阻塞地图点击。
            shell.active = false;
        }
        this.shell = shell;
        return layer;
    }

    stepFade(dt: number): void {
        if (this.fadeIn.size === 0 && this.fades.size === 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        for (const [cellId, remaining] of this.fadeIn) {
            const left = remaining - step;
            if (left <= 0) {
                this.fadeIn.delete(cellId);
                this.views.get(cellId)?.setGhostOpacity(TERRITORY_GHOST_OPACITY);
                continue;
            }
            this.fadeIn.set(cellId, left);
            this.views.get(cellId)?.setGhostOpacity(
                TERRITORY_GHOST_OPACITY * (1 - left / TERRITORY_GHOST_FADE_SECONDS));
        }
        if (this.fades.size === 0) return;
        for (const [cellId, remaining] of this.fades) {
            const left = remaining - dt;
            if (left <= 0) {
                this.drop(cellId);
                continue;
            }
            this.fades.set(cellId, left);
            this.views.get(cellId)?.setGhostOpacity(
                TERRITORY_GHOST_OPACITY * (left / TERRITORY_GHOST_FADE_SECONDS));
        }
    }

    drop(cellId: number): void {
        this.fades.delete(cellId);
        this.fadeIn.delete(cellId);
        const view = this.views.get(cellId);
        this.views.delete(cellId);
        if (!view) return;
        if (view.isValid !== false) view.dispose();
        if (view.node?.isValid) view.node.destroy();
    }

    clear(): void {
        for (const view of this.views.values()) {
            if (view.isValid !== false) view.dispose();
            if (view.node?.isValid) view.node.destroy();
        }
        this.views.clear();
        this.fades.clear();
        this.fadeIn.clear();
        this.wanted.clear();
        this.previewSet.clear();
    }
}
