import { _decorator, Color, Component, EventMouse, EventTouch, Graphics, instantiate, Node, Sprite, UIOpacity, UITransform, Vec2, Vec3, type SpriteFrame } from 'cc';
import type { IBigMapArt } from '../application/BigMapArtLoader';
import { bigMapPlotFootprintHexIds, type IBigMapPlotCellView, type IBigMapViewState } from '../application/BigMapViewState';
import {
    BIGMAP_BASE_CONTENT_LIFT, BIGMAP_BASE_TILE_IMAGE_HEIGHT, BIGMAP_BASE_TILE_IMAGE_WIDTH,
    bigMapNearestPlot, buildBigMapBaseLayout, clampBigMapBaseCamera, pickBigMapBasePlot, zoomBigMapBaseCamera,
    type IBigMapBaseCamera, type IBigMapBaseLayout, type IBigMapPlotFootprintBox,
} from './BigMapBasePresentation';
import { bigMapHexCorners } from './BigMapPresentationText';
import { BIGMAP_SKIN_COLORS, requireBigMapTransform } from './BigMapSkin';

import { BigMapBasePlot } from './BigMapBasePlot';

import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapIntent, BigMapUiEvent, type BigMapIntentEvent } from '../application/BigMapEvents';

const { ccclass, property } = _decorator;

/** 确认按钮相对落点格心下沉的行数，与战斗自选基地「基地正下方」的读法一致。 */
const PLACE_CONFIRM_ROW_OFFSET = 0.9;

const LONG_PRESS_SECONDS = 0.4;

const LONG_PRESS_MOVE_LIMIT = 12;

/** 建造选择态六边形边缘：外侧 2px + 内侧 1.5px 淡绿发光，中间 2px 统一绿主边。 */
const PLACE_OUTLINE_WIDTH = 2;
const PLACE_GLOW_OUTER_EXPAND = 3;
const PLACE_GLOW_OUTER_WIDTH = 2;
const PLACE_GLOW_INNER_INSET = 4;
const PLACE_GLOW_INNER_WIDTH = 1.5;

const EMPTY_HEX_SET: ReadonlySet<number> = new Set<number>();

interface IBigMapSelectionEntry {
    readonly x: number;
    readonly y: number;
    readonly kind: 'selected' | 'placeOk' | 'placeBad' | 'placeLocked';
}

@ccclass('BigMapBaseView')
export class BigMapBaseView extends Component {
    private data: IBigMapViewState | null = null;
    private art: IBigMapArt | null = null;
    @property(UITransform) private viewport: UITransform = null!;
    @property(Sprite) private background: Sprite = null!;

    @property(Sprite) private baseMap: Sprite = null!;
    @property(Node) private content: Node = null!;
    @property(UITransform) private contentTransform: UITransform = null!;
    @property(UITransform) private fallback: UITransform = null!;
    @property(Node) private plots: Node = null!;
    @property(Graphics) private selectionLayer: Graphics = null!;
    @property(Node) private plotTemplate: Node = null!;

    @property(Node) private tileTemplate: Node = null!;

    @property(Sprite) private plotGhost: Sprite | null = null;
    @property(UIOpacity) private plotGhostOpacity: UIOpacity | null = null;
    private camera: IBigMapBaseCamera = { zoom: 1, x: 0, y: 0 };

    private mapOffsetX = 0;
    private mapOffsetY = 0;
    private dragStart: Vec2 | null = null;
    private dragMoved = 0;
    private pinched = false;
    private pinchDistance = 0;
    private moving = false;
    private readonly plotViews = new Map<number, BigMapBasePlot>();
    private cells: readonly IBigMapPlotCellView[] = [];
    private layout: IBigMapBaseLayout = buildBigMapBaseLayout([]);
    private currentWidth = 720;
    private currentHeight = 900;
    private selectedHexId = -1;

    private aimHexId = -1;
    private pendingBuildingId = 0;

    private readonly terrainTiles: Node[] = [];

    private readonly terrainByHex = new Map<number, Sprite>();

    private terrainFrame: SpriteFrame | null = null;
    private terrainLayoutKey = '';

    private unlocked: Set<number> = new Set();

    private plotRows = 5;
    private plotCols = 5;

    private placeable: Set<number> = new Set();

    private selectionLayerSignature = '';

    private terrainHiddenAll = false;

    private ghostHexId = -1;

    private gesture: 'idle' | 'press' | 'dragging' = 'idle';

    private pressElapsed = 0;

    private pressInstanceId = 0;

    private dragBuildingId = 0;

    private moveable: Set<number> = new Set();

    protected onLoad(): void {
        const viewport = this.viewport.node;
        viewport.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
        viewport.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this);
        viewport.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        viewport.on(Node.EventType.TOUCH_CANCEL, this.onTouchCancel, this);
        viewport.on(Node.EventType.MOUSE_WHEEL, this.onWheel, this);
    }

    update(dt: number): void {
        if (this.gesture !== 'press') return;
        this.pressElapsed += Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (this.pressElapsed >= LONG_PRESS_SECONDS && this.pressInstanceId !== 0) this.triggerDragging();
    }

    private beginPress(screen: Vec3): void {
        this.gesture = 'press';
        this.pressElapsed = 0;
        this.pressInstanceId = this.pressCandidateAt(screen);
    }

    private pressCandidateAt(screen: Vec3): number {
        if (this.moving) return 0;
        for (let i = this.layout.paintOrder.length - 1; i >= 0; i -= 1) {
            const hexId = this.layout.paintOrder[i];
            const plot = this.plotViews.get(hexId);
            const cell = this.cells.find((item) => item.hexId === hexId);
            if (!plot || !cell || !plot.node.active || cell.slot === 'empty') continue;
            if (!plot.hitIcon(screen)) continue;
            const config = this.data?.buildingConfigs.get(cell.buildingId);
            if (config?.canMove) return cell.instanceId;
        }
        return 0;
    }

    private eventScope = '';
    setEventScope(scope: string): void { this.eventScope = scope; }
    private emitIntent(intent: BigMapIntentEvent): void {
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }

    private triggerDragging(): void {
        const instanceId = this.pressInstanceId;

        const cell = this.cells.find((item) => item.instanceId === instanceId && item.slot !== 'empty');
        this.gesture = 'dragging';
        this.dragBuildingId = cell?.buildingId ?? 0;
        this.ghostHexId = cell?.anchorHexId ?? cell?.hexId ?? -1;
        this.emitIntent({ kind: BigMapIntent.MoveBegin, instanceId });

        this.refreshGhost();
    }

    private cancelPress(): void {
        if (this.gesture === 'dragging') return;
        this.gesture = 'idle';
        this.pressInstanceId = 0;
        this.pressElapsed = 0;
    }

    private finishDragging(screen: Vec3): void {
        const target = this.placingHexAt(screen);
        this.gesture = 'idle';
        this.ghostHexId = -1;
        if (target >= 0) this.tapPlot(target);
    }

    build(data: IBigMapViewState, width: number, height: number): void {
        this.data = data;
        this.placeable.clear();
        this.moveable.clear();
        for (const hexId of data.placeableHexIds) this.placeable.add(hexId);
        for (const hexId of data.moveableHexIds) this.moveable.add(hexId);
        this.syncPlotArea(data);
        this.currentWidth = width;
        this.currentHeight = height;
        for (const plot of this.plotViews.values()) plot.node.destroy();
        this.plotViews.clear();
        this.selectionLayerSignature = '';
        this.selectionLayer.clear();
        this.selectionLayer.enabled = false;
        this.terrainHiddenAll = false;
        this.terrainFrame = null;
        this.terrainLayoutKey = '';
        this.cells = data.plots;
        requireBigMapTransform(this.node).setContentSize(width, height);
        for (const cell of this.cells) {
            const plotNode = instantiate(this.plotTemplate);
            plotNode.name = `Plot_${cell.hexId}`;
            plotNode.setParent(this.plots);
            plotNode.active = true;
            const plot = plotNode.getComponent(BigMapBasePlot);
            if (!plot) throw new Error('[BigMapBaseView] 地块模板缺少 BigMapBasePlot');
            this.plotViews.set(cell.hexId, plot);
        }
        this.resize(width, height);
        this.camera = { zoom: Math.min(1, width / 600), x: 0, y: 0 };
        const main = this.cells.find((cell) => cell.buildingId === data.mainBuildingId);
        this.focusOn(main?.anchorHexId ?? main?.hexId ?? -1);
    }

    render(data: IBigMapViewState): void {
        this.data = data;
        this.selectedHexId = data.ui.selectedPlotHexId;
        this.aimHexId = data.ui.aimPlotHexId ?? -1;
        this.pendingBuildingId = data.ui.pendingBuildingId;
        this.moving = data.ui.pendingMoveInstanceId !== 0;
        this.placeable.clear();
        this.moveable.clear();
        for (const hexId of data.placeableHexIds) this.placeable.add(hexId);
        for (const hexId of data.moveableHexIds) this.moveable.add(hexId);
        this.syncPlotArea(data);

        if (!this.dragStart) this.ghostHexId = -1;
        if (this.gesture !== 'dragging') {
            this.dragBuildingId = this.moving
                ? data.plots.find(cell => cell.slot !== 'empty' && cell.instanceId === data.ui.pendingMoveInstanceId)?.buildingId ?? 0
                : 0;
        }
        this.refresh();
    }

    private syncPlotArea(data: IBigMapViewState): void {

        let rows = Math.round(data.plotRows ?? 0);
        let cols = Math.round(data.plotCols ?? 0);
        if (rows <= 0 || cols <= 0) {
            let maxRow = 0;
            let maxColumn = 0;
            for (const cell of data.plots) {
                if (cell.row > maxRow) maxRow = cell.row;
                if (cell.column > maxColumn) maxColumn = cell.column;
            }
            if (rows <= 0) rows = maxRow + 1;
            if (cols <= 0) cols = maxColumn + 1;
        }
        this.plotRows = Math.max(1, rows);
        this.plotCols = Math.max(1, cols);
        this.unlocked = new Set(data.unlockedPlotHexIds ?? []);

        if (!data.unlockedPlotHexIds) {
            for (const cell of data.plots) this.unlocked.add(cell.hexId);
        }
    }

    setArt(art: IBigMapArt): void {
        this.art = art;

        const background = art.tiledBackground;
        this.background.spriteFrame = background;

        this.background.node.active = !!background;
        if (this.fallback) this.fallback.node.active = !art.tiledBackground;
        this.background.sizeMode = Sprite.SizeMode.CUSTOM;
        this.background.trim = false;

        const spriteType = (Sprite as unknown as { Type?: { TILED: number; SIMPLE: number } }).Type;
        if (spriteType) this.background.type = art.tiledBackground ? spriteType.TILED : spriteType.SIMPLE;

        this.baseMap.spriteFrame = art.baseBackground;
        this.baseMap.node.active = !!art.baseBackground;
        this.baseMap.sizeMode = Sprite.SizeMode.CUSTOM;
        this.baseMap.trim = false;
        if (spriteType) this.baseMap.type = spriteType.SIMPLE;
        if (this.data) this.resize(this.currentWidth, this.currentHeight);
    }

    resize(width: number, height: number): void {
        this.currentWidth = width;
        this.currentHeight = height;
        requireBigMapTransform(this.node).setContentSize(width, height);
        this.viewport.setContentSize(width, height);
        this.fallback.setContentSize(width, height);
        this.layout = buildBigMapBaseLayout(this.cells);
        this.contentTransform.setContentSize(this.layout.mapSize, this.layout.mapSize);
        const zoom = Math.min(1, this.camera.zoom || 1);
        const bgSize = Math.max(
            this.layout.mapSize,
            Math.ceil(Math.max(width, height) / zoom + Math.max(Math.abs(this.mapOffsetX), Math.abs(this.mapOffsetY)) * 2 + 600),
        );
        requireBigMapTransform(this.background.node).setContentSize(bgSize, bgSize);

        const baseMapSize = this.layout.mapSize
            + Math.max(Math.abs(this.mapOffsetX), Math.abs(this.mapOffsetY)) * 2;
        requireBigMapTransform(this.baseMap.node).setContentSize(baseMapSize, baseMapSize);
        this.rebuildTerrain();
        this.selectionLayerSignature = '';
        this.terrainHiddenAll = false;
        requireBigMapTransform(this.selectionLayer.node).setContentSize(this.layout.mapSize, this.layout.mapSize);
        this.selectionLayer.clear();
        this.selectionLayer.enabled = false;
        for (const plot of this.plotViews.values()) plot.resetRenderCache();
        for (const [index, hexId] of this.layout.paintOrder.entries()) {
            const plot = this.plotViews.get(hexId);
            if (plot) plot.node.setSiblingIndex(index);
        }
        this.refresh();
        this.applyCamera(this.camera);
    }

    private rebuildTerrain(): void {
        const grass = this.art?.baseTileGrass ?? null;
        const layoutKey = this.terrainLayoutSignature();
        if (this.terrainFrame === grass && this.terrainLayoutKey === layoutKey) return;
        this.terrainFrame = grass;
        this.terrainLayoutKey = layoutKey;
        for (const tile of this.terrainTiles) tile.destroy();
        this.terrainTiles.length = 0;
        this.terrainByHex.clear();
        if (!grass) return;
        for (const [index, hexId] of this.layout.paintOrder.entries()) {
            const point = this.layout.points.get(hexId);
            const node = instantiate(this.tileTemplate);
            node.name = `TerrainTile_${hexId}`;
            node.setParent(this.content);

            node.setSiblingIndex(index + 2);
            const sprite = node.getComponent(Sprite);
            sprite.spriteFrame = grass;

            sprite.color = BIGMAP_SKIN_COLORS.plotArea;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            requireBigMapTransform(node).setContentSize(BIGMAP_BASE_TILE_IMAGE_WIDTH, BIGMAP_BASE_TILE_IMAGE_HEIGHT);
            node.setScale(1, 1, 1);
            node.setPosition(point.x, point.y - BIGMAP_BASE_CONTENT_LIFT, 0);
            node.active = false;
            this.terrainTiles.push(node);
            this.terrainByHex.set(hexId, sprite);
        }
    }

    private terrainLayoutSignature(): string {
        let signature = `${this.plotRows}x${this.plotCols}|`;
        for (const hexId of this.layout.paintOrder) {
            const point = this.layout.points.get(hexId);
            signature += `${hexId}:${point ? `${point.x},${point.y}` : '-'};`;
        }
        return signature;
    }

    private get editingPlot(): boolean {
        return this.pendingBuildingId !== 0 || this.moving;
    }

    private ghostFootprintSet(): ReadonlySet<number> {
        const buildingId = this.pendingBuildingId !== 0 ? this.pendingBuildingId : this.dragBuildingId;
        if (buildingId === 0) return EMPTY_HEX_SET;
        const anchor = this.ghostHexId >= 0 ? this.ghostHexId
            : this.aimHexId >= 0 ? this.aimHexId : this.selectedHexId;
        if (anchor < 0) return EMPTY_HEX_SET;
        return new Set(bigMapPlotFootprintHexIds(
            this.data?.buildingConfigs, this.plotRows, this.plotCols, buildingId, anchor,
        ));
    }

    private selectedFootprintSet(): ReadonlySet<number> {
        if (this.selectedHexId < 0) return EMPTY_HEX_SET;
        const buildingId = this.cells.find((cell) => cell.hexId === this.selectedHexId)?.buildingId ?? 0;
        return new Set(bigMapPlotFootprintHexIds(
            this.data?.buildingConfigs, this.plotRows, this.plotCols, buildingId, this.selectedHexId,
        ));
    }

    private paintTerrain(): void {
        const editing = this.editingPlot;
        const selectedFootprint = editing ? EMPTY_HEX_SET : this.selectedFootprintSet();
        if (!editing && selectedFootprint.size === 0) {
            if (this.terrainHiddenAll) return;
            for (const cell of this.cells) {
                const sprite = this.terrainByHex.get(cell.hexId);
                if (sprite) sprite.node.active = false;
            }
            this.terrainHiddenAll = true;
            return;
        }
        this.terrainHiddenAll = false;
        const footprint = editing ? this.ghostFootprintSet() : selectedFootprint;
        for (const cell of this.cells) {
            const sprite = this.terrainByHex.get(cell.hexId);
            if (!sprite) continue;
            const inFootprint = footprint.has(cell.hexId);
            const inArea = editing && cell.slot === 'empty';
            const visible = inFootprint || inArea;
            sprite.node.active = visible;
            if (!visible) continue;
            const unlocked = this.unlocked.has(cell.hexId);
            sprite.color = inFootprint
                ? BIGMAP_SKIN_COLORS.plotFootprint
                : unlocked ? BIGMAP_SKIN_COLORS.plotArea : BIGMAP_SKIN_COLORS.plotLocked;
        }
    }

    refresh(): void {
        const data = this.data;
        if (!data) return;
        this.cells = data.plots;
        const editing = this.editingPlot;
        this.paintTerrain();
        const selections: IBigMapSelectionEntry[] = [];
        const width = this.layout.tileWidth;
        const height = this.layout.tileHeight;
        for (const cell of this.cells) {
            const plot = this.plotViews.get(cell.hexId);
            const point = this.layout.points.get(cell.hexId);
            if (!plot || !point) continue;
            const isEmpty = cell.slot === 'empty';
            const isSelected = cell.hexId === this.selectedHexId;
            if (isSelected && !(cell.footprintHexIds?.length > 1)) {
                selections.push({ x: point.x, y: point.y, kind: 'selected' });
            } else if (isEmpty && editing) {
                const unlocked = this.unlocked.has(cell.hexId);
                const placeOk = unlocked && (this.pendingBuildingId !== 0
                    ? this.placeable.has(cell.hexId)
                    : this.moveable.has(cell.hexId));
                selections.push({ x: point.x, y: point.y,
                    kind: unlocked ? (placeOk ? 'placeOk' : 'placeBad') : 'placeLocked' });
            }
            plot.render({
                cell,
                mainBuildingId: data.mainBuildingId,
                art: this.art,
                x: point.x,
                y: point.y,
                tileWidth: width,
                tileHeight: height,
                layoutScale: this.layout.scale,
                visualScale: this.visualScaleOf(cell.buildingId),
                footprint: this.footprintBox(cell.hexId, cell.footprintHexIds),
                selected: isSelected,
                showName: isSelected || editing,
            });
        }
        this.renderSelectionLayer(selections, width, height);
        this.refreshGhost();
        this.syncVisibility();
    }

    private footprintBox(
        anchorHexId: number,
        footprintHexIds: readonly number[] | undefined,
    ): IBigMapPlotFootprintBox | null {

        if (!footprintHexIds || footprintHexIds.length <= 1) return null;
        const anchor = this.layout.points.get(anchorHexId);
        if (!anchor) return null;
        let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
        let sumX = 0; let sumY = 0; let count = 0;
        for (const hexId of footprintHexIds) {
            const point = this.layout.points.get(hexId);
            if (!point) continue;
            minX = Math.min(minX, point.x);
            maxX = Math.max(maxX, point.x);
            minY = Math.min(minY, point.y);
            maxY = Math.max(maxY, point.y);
            sumX += point.x;
            sumY += point.y;
            count += 1;
        }
        if (count === 0) return null;
        return {
            centerX: sumX / count - anchor.x,
            centerY: sumY / count - anchor.y,
            width: maxX - minX + this.layout.tileWidth,
            height: maxY - minY + this.layout.tileHeight,
        };
    }

    private refreshGhost(): void {

        if (!this.plotGhost || !this.plotGhostOpacity) return;
        const isPlacing = this.pendingBuildingId !== 0;

        const isDragging = this.gesture === 'dragging' || (this.moving && this.aimHexId >= 0);
        const ghostBuildingId = isPlacing ? this.pendingBuildingId : this.dragBuildingId;
        const frame = ghostBuildingId !== 0 ? this.art?.buildings.get(ghostBuildingId) ?? null : null;

        const hexId = this.ghostHexId >= 0 ? this.ghostHexId
            : this.aimHexId >= 0 ? this.aimHexId : this.selectedHexId;
        const point = hexId >= 0 ? this.layout.points.get(hexId) : undefined;
        if (!isPlacing && !isDragging) {
            this.plotGhost.node.active = false;
            return;
        }
        if (!frame || !point) {
            this.plotGhost.node.active = false;
            return;
        }
        this.plotGhost.node.active = true;

        const footprint = bigMapPlotFootprintHexIds(
            this.data?.buildingConfigs, this.plotRows, this.plotCols, ghostBuildingId, hexId,
        );
        const box = this.footprintBox(hexId, footprint);
        this.fitPlotIcon(this.plotGhost, frame, box, point.x + (box?.centerX ?? 0),
            point.y + (box?.centerY ?? 0) - this.layout.tileHeight * 0.04,
            this.visualScaleOf(ghostBuildingId));

        const ok = isPlacing ? this.placeable.has(hexId) : this.moveable.has(hexId);
        this.plotGhost.color = ok ? Color.WHITE : BIGMAP_SKIN_COLORS.placeBad;
        this.plotGhostOpacity.opacity = ok ? 150 : 90;
    }

    private visualScaleOf(buildingId: number): number {
        return this.data?.buildingConfigs.get(buildingId)?.visualScale ?? 1;
    }

    private fitPlotIcon(
        sprite: Sprite, frame: SpriteFrame | null,
        box: { readonly height: number; readonly width?: number } | null, x: number, y: number,
        visualScale = 1,
    ): number {
        sprite.spriteFrame = frame;
        sprite.node.active = !!frame;
        if (!frame) return 0;

        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;

        const ratio = Math.max(1, frame.rect.width) / Math.max(1, frame.rect.height);
        const scale = Number.isFinite(visualScale) && visualScale > 0 ? visualScale : 1;

        // 视觉缩放只放大绘制：上限取足迹盒（多格建筑）或单格（普通建筑），再乘 scale。
        // 足迹盒尺寸来自格子几何，放大后不会越过建筑实际占地区域。
        const maxHeight = (box?.height ?? this.layout.tileHeight) * scale;
        const maxWidth = (box?.width ?? this.layout.tileWidth) * scale;
        const height = Math.min(maxHeight, maxWidth / ratio);
        const width = height * ratio;
        requireBigMapTransform(sprite.node).setContentSize(width, height);
        sprite.node.setScale(1, 1, 1);
        sprite.node.setPosition(x, y, 0);
        return height;
    }

    private hexAt(screen: Vec3): number {
        const local = this.contentTransform.convertToNodeSpaceAR(screen);
        return pickBigMapBasePlot(this.layout, local.x, local.y);
    }

    private nearestHex(screen: Vec3, tolerance: number): number {
        const local = this.contentTransform.convertToNodeSpaceAR(screen);
        return bigMapNearestPlot(this.layout, local.x, local.y, tolerance);
    }

    private placingHexAt(screen: Vec3): number {
        const hit = this.hexAt(screen);
        return hit >= 0 ? hit : this.nearestHex(screen, this.layout.tileHeight * 1.1);
    }

    private moveGhostTo(point: Vec2): void {
        const hexId = this.placingHexAt(new Vec3(point.x, point.y, 0));
        if (hexId === this.ghostHexId) return;
        this.ghostHexId = hexId;
        this.paintTerrain();
        this.refreshGhost();
    }

    private renderSelectionLayer(selections: readonly IBigMapSelectionEntry[], width: number, height: number): void {
        let signature = '';
        if (selections.length > 0) {
            signature = `${width}:${height}|`;
            for (const entry of selections) {
                signature += `${entry.kind}:${entry.x},${entry.y};`;
            }
        }
        if (signature === this.selectionLayerSignature) return;
        this.selectionLayerSignature = signature;
        if (selections.length === 0) {
            this.selectionLayer.clear();
            this.selectionLayer.enabled = false;
            return;
        }
        const graphics = this.selectionLayer;
        graphics.enabled = true;
        graphics.clear();
        for (const entry of selections) {
            if (entry.kind === 'selected' || entry.kind === 'placeOk') {
                this.strokePlaceableHex(graphics, entry.x, entry.y, width, height);
            } else {
                const color = entry.kind === 'placeLocked' ? BIGMAP_SKIN_COLORS.placeLocked
                    : BIGMAP_SKIN_COLORS.placeBad;
                this.strokeHexAt(graphics, entry.x, entry.y, width, height, color, PLACE_OUTLINE_WIDTH);
            }
        }
    }

    /** 外 2px 淡绿发光 → 2px 统一绿主边 → 内 1.5px 淡绿发光。 */
    private strokePlaceableHex(
        graphics: Graphics, centerX: number, centerY: number, width: number, height: number,
    ): void {
        const heightRatio = height / width;
        this.strokeHexAt(graphics, centerX, centerY,
            width + PLACE_GLOW_OUTER_EXPAND * 2,
            height + PLACE_GLOW_OUTER_EXPAND * 2 * heightRatio,
            BIGMAP_SKIN_COLORS.placeGlowOuter, PLACE_GLOW_OUTER_WIDTH);
        this.strokeHexAt(graphics, centerX, centerY, width, height,
            BIGMAP_SKIN_COLORS.placeOk, PLACE_OUTLINE_WIDTH);
        this.strokeHexAt(graphics, centerX, centerY,
            width - PLACE_GLOW_INNER_INSET * 2,
            height - PLACE_GLOW_INNER_INSET * 2 * heightRatio,
            BIGMAP_SKIN_COLORS.placeGlowInner, PLACE_GLOW_INNER_WIDTH);
    }

    private strokeHexAt(
        graphics: Graphics,
        centerX: number,
        centerY: number,
        width: number,
        height: number,
        color: Color,
        lineWidth: number,
    ): void {
        graphics.strokeColor = color;
        graphics.lineWidth = lineWidth;
        const corners = bigMapHexCorners(width, height);
        graphics.moveTo(centerX + corners[0].x, centerY + corners[0].y);
        for (let i = 1; i < corners.length; i += 1) {
            graphics.lineTo(centerX + corners[i].x, centerY + corners[i].y);
        }
        graphics.close();
        graphics.stroke();
    }

    setMapOffset(x: number, y: number): void {
        this.mapOffsetX = x;
        this.mapOffsetY = y;
    }

    /**
     * 当前摆放目标格（含多格足迹中心）在父节点坐标系中的位置。
     * 页面层据此把放置确认按钮钉在落点下方，跟随镜头与落点一起移动。
     */
    confirmPointInParent(): { x: number; y: number } | null {
        const hexId = this.ghostHexId >= 0 ? this.ghostHexId
            : this.aimHexId >= 0 ? this.aimHexId : this.selectedHexId;
        if (hexId < 0) return null;
        const point = this.layout.points.get(hexId);
        if (!point) return null;
        const box = this.footprintBox(hexId, Array.from(this.ghostFootprintSet()));
        const zoom = this.camera.zoom;
        return {
            x: this.node.position.x + this.camera.x + this.mapOffsetX + (point.x + (box?.centerX ?? 0)) * zoom,
            y: this.node.position.y + this.camera.y + this.mapOffsetY + (point.y + (box?.centerY ?? 0)) * zoom
                - this.layout.tileHeight * zoom * PLACE_CONFIRM_ROW_OFFSET,
        };
    }

    focusOn(hexId: number): void {
        const point = this.layout.points.get(hexId);
        this.applyCamera({ ...this.camera, x: -(point?.x ?? 0) * this.camera.zoom, y: -(point?.y ?? 0) * this.camera.zoom });
    }

    zoomBy(factor: number, anchor = new Vec2()): void {
        if (!Number.isFinite(factor) || factor <= 0) return;
        this.applyCamera(zoomBigMapBaseCamera(this.layout, this.currentWidth, this.currentHeight, this.camera, factor, anchor));
    }

    private applyCamera(camera: IBigMapBaseCamera): void {
        this.camera = clampBigMapBaseCamera(this.layout, this.currentWidth, this.currentHeight, camera);
        this.content.setScale(this.camera.zoom, this.camera.zoom, 1);
        this.content.setPosition(this.camera.x + this.mapOffsetX, this.camera.y + this.mapOffsetY, 0);
        this.syncVisibility();
    }

    private syncVisibility(): void {
        const { zoom, x, y } = this.camera;
        for (const [hexId, plot] of this.plotViews) {
            const point = this.layout.points.get(hexId);
            if (!point) continue;
            const margin = Math.max(200, plot.iconTop() + 100) * zoom;
            const visible = Math.abs(point.x * zoom + x + this.mapOffsetX) < this.currentWidth / 2 + margin
                && Math.abs(point.y * zoom + y + this.mapOffsetY) < this.currentHeight / 2 + margin;
            plot.setVisible(visible);
        }
    }

    private toViewport(point: Vec2): Vec3 {
        return this.viewport.convertToNodeSpaceAR(new Vec3(point.x, point.y, 0));
    }

    private onTouchStart(event: EventTouch): void {
        this.dragStart = event.getUILocation();
        const touches = event.getAllTouches();
        if (touches.length < 2) {
            this.dragMoved = 0;
            this.pinched = false;

            if (this.pendingBuildingId !== 0) {
                this.moveGhostTo(event.getUILocation());
                return;
            }

            this.beginPress(new Vec3(event.getUILocation().x, event.getUILocation().y, 0));
            return;
        }
        this.pinched = true;
        this.cancelPress();
        const first = touches[0].getUILocation();
        const second = touches[1].getUILocation();
        this.pinchDistance = Math.hypot(first.x - second.x, first.y - second.y);
    }

    private onTouchMove(event: EventTouch): void {
        const touches = event.getAllTouches();
        if (touches.length >= 2) {
            this.pinched = true;
            this.cancelPress();
            const first = touches[0].getUILocation();
            const second = touches[1].getUILocation();
            const distance = Math.hypot(first.x - second.x, first.y - second.y);
            const anchor = this.toViewport(new Vec2((first.x + second.x) / 2, (first.y + second.y) / 2));
            if (this.pinchDistance > 0) this.zoomBy(distance / this.pinchDistance, new Vec2(anchor.x, anchor.y));
            this.pinchDistance = distance;
            return;
        }
        if (!this.dragStart || this.pinched) return;
        const current = event.getUILocation();

        if (this.pendingBuildingId !== 0) {
            this.moveGhostTo(current);
            return;
        }

        if (this.gesture === 'dragging') {
            this.moveGhostTo(current);
            return;
        }
        const previous = this.toViewport(this.dragStart);
        const local = this.toViewport(current);
        this.dragMoved += Math.hypot(current.x - this.dragStart.x, current.y - this.dragStart.y);

        if (this.gesture === 'press' && this.dragMoved > LONG_PRESS_MOVE_LIMIT) this.cancelPress();
        this.applyCamera({ ...this.camera, x: this.camera.x + local.x - previous.x, y: this.camera.y + local.y - previous.y });
        this.dragStart = current;
    }

    private onTouchEnd(event: EventTouch): void {
        const point = event.getUILocation();
        const screen = new Vec3(point.x, point.y, 0);

        if (this.pendingBuildingId !== 0 && !this.pinched) {
            this.onTouchCancel();
            const target = this.placingHexAt(screen);

            if (target >= 0) this.tapPlot(target);
            return;
        }

        if (this.gesture === 'dragging' && !this.pinched) {
            this.finishDragging(screen);
            this.onTouchCancel();
            return;
        }
        const canSelect = this.dragStart !== null && this.dragMoved <= 12 && !this.pinched;
        this.onTouchCancel();
        if (!canSelect) return;

        for (let i = this.layout.paintOrder.length - 1; i >= 0; i -= 1) {
            const hexId = this.layout.paintOrder[i];
            const plot = this.plotViews.get(hexId);
            if (!plot || !plot.node.active) continue;
            if (plot.hitResource(screen)) {
                const cell = this.cells.find((item) => item.hexId === hexId);
                if (cell && cell.stored > 0) this.emitIntent({ kind: BigMapIntent.Harvest, instanceId: cell.instanceId });
                return;
            }
            if (plot.hitIcon(screen) || plot.hitBadge(screen)) {
                this.tapPlot(hexId);
                return;
            }
        }
        const hexId = this.hexAt(screen);
        if (hexId >= 0) {
            this.tapPlot(hexId);
            return;
        }

        if (this.selectedHexId >= 0 && this.pendingBuildingId === 0 && !this.moving) {
            this.emitIntent({ kind: BigMapIntent.Clear });
        }
    }

    private tapPlot(hexId: number): void {
        this.emitIntent({ kind: BigMapIntent.PlotTap, hexId });
    }

    private onTouchCancel(): void {
        this.dragStart = null;
        this.pinchDistance = 0;
        this.pinched = false;
        this.gesture = 'idle';
        this.pressInstanceId = 0;
        this.pressElapsed = 0;
        this.ghostHexId = -1;
        if (!this.moving) this.dragBuildingId = 0;
        if (this.editingPlot) {
            this.paintTerrain();
            this.refreshGhost();
        }
    }

    private onWheel(event: EventMouse): void {
        const delta = event.getScrollY();
        if (delta === 0) return;
        const anchor = this.toViewport(event.getUILocation());
        this.zoomBy(delta > 0 ? 1.12 : 1 / 1.12, new Vec2(anchor.x, anchor.y));
    }

    protected onDisable(): void { this.onTouchCancel(); }

    protected onDestroy(): void {
        this.data = null;
        this.art = null;
        this.plotViews.clear();
        this.selectionLayerSignature = '';
    }
}
