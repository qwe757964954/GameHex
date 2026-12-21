import {
    _decorator, Button, Color, Component, EventMouse, EventTouch, Graphics, instantiate,
    Node, Prefab, Sprite, SpriteFrame, UITransform, Vec2, Vec3, Widget,
} from 'cc';
import type { IHexGridLayout } from '../../../core/hex/HexGridLayout';
import type { IBigMapArt } from '../application/BigMapArtLoader';
import type { IBigMapCityView, IBigMapViewState } from '../application/BigMapViewState';
import type { IBigMapCampRoleInfo } from '../model/BigMapCampRoleInfo';
import { BigMapTerritoryOwner } from '../model/BigMapTerritoryColor';
import { BigMapCityState, BigMapTerrain } from '../model/BigMapTypes';
import { bigMapBackgroundLayout } from './BigMapBackgroundLayout';
import {
    BIGMAP_COLORS, BIGMAP_TERRAIN_FILL, BIGMAP_TERRAIN_TINT, BIGMAP_TERRITORY_COLORS,
    BIGMAP_TERRITORY_ENEMY_COLOR,
    BIGMAP_TERRITORY_FILL_ALPHA,
    BIGMAP_TERRITORY_LOCKED_COLOR, BIGMAP_TERRITORY_LOCKED_FILL_ALPHA,
    BIGMAP_TERRITORY_OWNED_FILL_ALPHA,
    BIGMAP_TERRITORY_SELF_COLOR,
    BIGMAP_TERRITORY_STROKE_ALPHA,
    BIGMAP_TRANSPARENT_TERRAIN_FILL, BIGMAP_WORLD_COLORS,
    createBigMapScratchColor,
} from './BigMapTheme';
import {
    BIGMAP_MARKER_BASE_WIDTH,
    BIGMAP_MARKER_CITY_WIDTH,
    BIGMAP_MARKER_MONSTER_WIDTH,
    BIGMAP_TILE_HEIGHT,
    BIGMAP_TILE_WIDTH,
    bigMapGroundIndex, buildBigMapTerritoryEdges, buildBigMapWorldLayout, pickBigMapHex, pickBigMapMarker, visibleBigMapHexes,
    type IBigMapTerritoryEdge,
} from './BigMapWorldLayout';
import { BigMapWorldMarker } from './BigMapWorldMarker';
import { BigMapWorldTemplates } from './BigMapWorldTemplates';

import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapIntent, BigMapUiEvent } from '../application/BigMapEvents';

const { ccclass, property } = _decorator;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 1.6;
const CAMP_REFRESH_DEBOUNCE_SECONDS = 0.15;

const BIGMAP_FOCUSED_CITY_LIFT = 300;

const TERRAIN_TINT = BIGMAP_TERRAIN_TINT;

const TERRAIN_FILL = BIGMAP_TERRAIN_FILL;

const TRANSPARENT_TERRAIN_FILL = BIGMAP_TRANSPARENT_TERRAIN_FILL;
const TRANSPARENT_GRID_COLOR = BIGMAP_WORLD_COLORS.transparentGrid;

enum WorldMarker {
    City = 'city',
    Monster = 'monster',
    Base = 'base',
    Role = 'role',
}

interface IWorldMarker {
    readonly hexId: number;
    readonly kind: WorldMarker.City | WorldMarker.Monster | WorldMarker.Base | WorldMarker.Role;
    readonly id: number | string;
    readonly node: Node;
    readonly icon: Sprite;
    readonly view: BigMapWorldMarker;

    readonly cityId?: number;
}

interface IBigMapMarkerArt {
    readonly frame: SpriteFrame | null;
    readonly plate: SpriteFrame | null;

    readonly level: string;
    readonly name: string;

    readonly occupant: string;
    readonly width: number;
}

@ccclass('BigMapWorldView')
export class BigMapWorldView extends Component {
    private data: IBigMapViewState | null = null;
    private eventScope = '';
    setEventScope(scope: string): void { this.eventScope = scope; }
    private emitIntent(intent: Parameters<typeof EventMgr.instance.emit>[1]): void {
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }
    @property({ type: UITransform, group: '布局' }) private rootTransform: UITransform = null!;
    @property({ type: Node, group: '布局' }) private viewport: Node = null!;
    @property({ type: UITransform, group: '布局' }) private viewportTransform: UITransform = null!;
    @property({ type: Node, group: '地图图层' }) private content: Node = null!;
    @property({ type: Sprite, group: '背景' }) private background: Sprite = null!;
    @property({ type: Sprite, group: '背景' }) private sand: Sprite = null!;
    @property({ type: UITransform, group: '背景' }) private sandTransform: UITransform = null!;
    @property({ type: Graphics, group: '地图图层' }) private terrainLayer: Graphics = null!;
    @property({ type: Node, group: '地图图层' }) private tileLayer: Node = null!;
    @property({ type: Node, group: '地图图层' }) private decorLayer: Node = null!;
    @property({ type: Graphics, group: '地图图层' }) private markerLayer: Graphics = null!;
    @property({ type: Node, group: '地图图层' }) private iconLayer: Node = null!;
    @property({ type: Prefab, group: '模板资源' }) private templatesPrefab: Prefab = null!;
    private templateRoot: Node | null = null;
    private groundTemplate: Node = null!;
    private decorTemplate: Node = null!;
    private markerTemplate: Node = null!;
    @property({ type: Button, group: '操作按钮' }) private zoomInButton: Button = null!;
    @property({ type: Button, group: '操作按钮' }) private zoomOutButton: Button = null!;
    @property({ type: Button, group: '操作按钮' }) private focusButton: Button = null!;
    private layout: IHexGridLayout = buildBigMapWorldLayout(0, 0);
    private art: IBigMapArt | null = null;
    private backgroundTransform: UITransform | null = null;
    private playerPortrait: SpriteFrame | null = null;
    private readonly rolePortraits = new Map<string, SpriteFrame | null>();
    private readonly tilePool: Sprite[] = [];
    private readonly decorPool: Sprite[] = [];
    private readonly markers: IWorldMarker[] = [];

    private readonly roleMarkers = new Map<string, IWorldMarker>();
    private readonly rolesByMarker = new Map<string, IBigMapCampRoleInfo>();
    private contentKey = '';

    private markerAnchorHexId = -1;
    private zoom = 1;
    private focusOffsetY = 0;
    private selectedHexId = -1;

    private liftedFocusHexId = -1;

    private readonly territoryEdges = new Map<number, readonly IBigMapTerritoryEdge[]>();
    private readonly baseTerritoryEdges = new Map<number, readonly IBigMapTerritoryEdge[]>();
    private readonly territoryScratchColor = createBigMapScratchColor();
    private dragStart: Vec2 | null = null;
    private dragMoved = 0;
    private pinchDistance = 0;
    private gesturePinched = false;
    private readonly flushCampRefresh = (): void => {
        this.reportVisibleCamps();
    };

    build(data: IBigMapViewState, width: number, height: number, insets: { top: number; bottom: number }): void {
        this.ensureTemplates();
        for (const marker of this.markers) marker.node.destroy();
        for (const sprite of this.tilePool) sprite.node.destroy();
        for (const sprite of this.decorPool) sprite.node.destroy();
        this.data = data;
        this.markers.length = 0;
        this.roleMarkers.clear();
        this.rolesByMarker.clear();
        this.tilePool.length = 0;
        this.decorPool.length = 0;
        this.contentKey = '';
        this.selectedHexId = -1;
        this.layout = buildBigMapWorldLayout(data.world.rows, data.world.cols);
        this.rootTransform.setContentSize(width, height);
        this.viewportTransform.setContentSize(width, height);
        this.sandTransform.setContentSize(width, height);
        this.focusOffsetY = (insets.bottom - insets.top) / 2;
        const controls = this.focusButton.node.parent.getComponent(Widget);
        controls.top = insets.top;
        controls.bottom = insets.bottom;
        controls.updateAlignment();
        this.buildMarkers();
        this.markerAnchorHexId = data.playerBaseHexId;
        this.rebuildTerritoryEdges();
        this.paintTerrain();
        this.refresh();
        this.resetCamera();
    }

    private ensureTemplates(): void {
        if (this.templateRoot) return;

        const root = instantiate(this.templatesPrefab);
        root.active = false;
        const templates = root.getComponent(BigMapWorldTemplates);
        if (!templates) {
            root.destroy();
            throw new Error('[BigMapWorldView] 模板预制体缺少 BigMapWorldTemplates 组件');
        }
        if (!templates.groundTemplate || !templates.decorTemplate || !templates.markerTemplate) {
            root.destroy();
            throw new Error('[BigMapWorldView] 模板预制体缺少地块/装饰/据点模板节点');
        }
        this.groundTemplate = templates.groundTemplate;
        this.decorTemplate = templates.decorTemplate;
        this.markerTemplate = templates.markerTemplate;
        this.templateRoot = root;
    }

    private onZoomIn(): void { this.zoomBy(1.2); }
    private onZoomOut(): void { this.zoomBy(1 / 1.2); }
    private onFocus(): void {
        if (this.data) this.focusOn(this.data.playerBaseHexId);
    }

    render(data: IBigMapViewState): void {
        this.data = data;
        let selectedHexId = data.ui.selectedBaseHexId;
        if (data.ui.campRolesVisible) {
            selectedHexId = data.cities.get(data.ui.selectedCityId)?.campRoles[data.ui.campRoleIndex]?.pos ?? -1;
        } else if (data.ui.selectedCityId > 0) {
            selectedHexId = data.cities.get(data.ui.selectedCityId)?.hexId ?? -1;
        } else if (data.ui.selectedMonsterId > 0) {
            selectedHexId = data.monsters.get(data.ui.selectedMonsterId)?.hexId ?? -1;
        }
        this.selectedHexId = selectedHexId;
        this.refresh();
    }

    setArt(art: IBigMapArt): void {
        this.art = art;
        const frame = art.tiledBackground ?? art.background;
        this.background.spriteFrame = frame;
        this.background.node.active = !!frame;
        const transform = this.background.node.getComponent(UITransform);
        if (!transform) throw new Error('[BigMapWorldView] 背景缺少 UITransform');
        this.backgroundTransform = transform;
        this.background.type = art.tiledBackground ? Sprite.Type.TILED : Sprite.Type.SIMPLE;
        this.background.sizeMode = Sprite.SizeMode.CUSTOM;
        this.background.trim = false;
        this.background.color = Color.WHITE;
        transform.setAnchorPoint(0.5, 0.5);
        this.background.node.setParent(art.tiledBackground ? this.content : this.viewport);
        this.background.node.setSiblingIndex(0);
        this.sand.node.active = !art.tiledBackground;
        this.syncBackground();
        this.paintTerrain();
        this.contentKey = '';
        this.refresh();
        this.syncVisibleTiles();
    }

    private syncBackground(): void {
        const tiled = this.art?.tiledBackground;
        const frame = tiled ?? this.art?.background;
        const transform = this.backgroundTransform;
        if (!frame || !transform) return;
        const position = this.content.position;
        const rect = frame.originalSize;

        const scale = tiled ? 1 : Math.max(this.viewportTransform.width / rect.width,
            this.viewportTransform.height / rect.height);
        this.background.node.setScale(scale, scale, 1);
        const layout = tiled
            ? bigMapBackgroundLayout(this.viewportTransform.width, this.viewportTransform.height,
                this.zoom, position.x, position.y, rect.width, rect.height)
            : { x: 0, y: 0, width: rect.width, height: rect.height };
        transform.setContentSize(layout.width, layout.height);
        this.background.node.setPosition(layout.x, layout.y, 0);
    }

    private centerOf(hexId: number): Vec2 {
        const point = this.layout.points.get(hexId);
        return point ? new Vec2(point.x, point.y) : new Vec2();
    }

    pickHexAt(local: Vec2): number {
        const world = this.data?.world;
        return world ? pickBigMapHex(this.layout, world.rows, world.cols, local.x, local.y) : -1;
    }

    private hexPath(g: Graphics, hexId: number): void {
        const center = this.centerOf(hexId);
        const w = BIGMAP_TILE_WIDTH / 2;
        const h = BIGMAP_TILE_HEIGHT / 2;
        g.moveTo(center.x + w, center.y);
        g.lineTo(center.x + w / 2, center.y + h);
        g.lineTo(center.x - w / 2, center.y + h);
        g.lineTo(center.x - w, center.y);
        g.lineTo(center.x - w / 2, center.y - h);
        g.lineTo(center.x + w / 2, center.y - h);
        g.close();
    }

    private paintTerrain(visibleIds: readonly number[] = []): void {
        const world = this.data?.world;
        const g = this.terrainLayer;
        g.clear();
        if (!world) return;
        if (this.art?.tiledBackground) {
            for (const id of visibleIds) {
                const tile = world.tileById.get(id);
                if (!tile) continue;
                const color = TRANSPARENT_TERRAIN_FILL[tile.terrain];
                if (color.a === 0) continue;
                g.fillColor = color;
                this.hexPath(g, id);
                g.fill();
            }
            if (visibleIds.length === 0) return;
            g.lineWidth = 1;
            g.strokeColor = TRANSPARENT_GRID_COLOR;
            for (const id of visibleIds) this.hexPath(g, id);
            g.stroke();
            return;
        }
        if (this.art?.ground) return;
        for (const tile of world.tiles) {
            g.fillColor = TERRAIN_FILL[tile.terrain];
            this.hexPath(g, tile.id);
            g.fill();
        }
        g.lineWidth = 2;
        g.strokeColor = BIGMAP_WORLD_COLORS.fallbackGrid;
        for (const tile of world.tiles) this.hexPath(g, tile.id);
        g.stroke();
    }

    private rebuildTerritoryEdges(): void {
        const data = this.data;
        if (!data) return;
        const world = data.world;
        const regions = data.territories;
        this.territoryEdges.clear();
        for (const region of regions) this.territoryEdges.set(region.id, buildBigMapTerritoryEdges(this.layout, region.hexIds));
        this.baseTerritoryEdges.clear();
        for (const base of world.bases) {
            const hexId = base.isPlayer ? data.playerBaseHexId : base.hexId;
            this.baseTerritoryEdges.set(hexId, buildBigMapTerritoryEdges(this.layout, [hexId]));
        }
    }

    private territoryPaint(cityId: number, city: IBigMapCityView | undefined): { color: Color; alpha: number } {
        if (city?.territoryOwner === BigMapTerritoryOwner.Self) {
            return { color: BIGMAP_TERRITORY_SELF_COLOR, alpha: BIGMAP_TERRITORY_OWNED_FILL_ALPHA };
        }
        if (city?.territoryOwner === BigMapTerritoryOwner.Other) {
            return { color: BIGMAP_TERRITORY_ENEMY_COLOR, alpha: BIGMAP_TERRITORY_OWNED_FILL_ALPHA };
        }

        if (city && (city.unplayable || city.state === BigMapCityState.Unavailable || city.state === BigMapCityState.Locked)) {
            return { color: BIGMAP_TERRITORY_LOCKED_COLOR, alpha: BIGMAP_TERRITORY_LOCKED_FILL_ALPHA };
        }
        const slot = this.data?.territoryColorSlots?.get(cityId) ?? 0;
        return {
            color: BIGMAP_TERRITORY_COLORS[slot % BIGMAP_TERRITORY_COLORS.length],
            alpha: BIGMAP_TERRITORY_FILL_ALPHA,
        };
    }

    private syncVisibleTiles(): void {
        const world = this.data?.world;
        const art = this.art;
        if (!world || !art || (!art.tiledBackground && !art.ground)) return;
        const transparent = !!art.tiledBackground;
        const position = this.content.position;
        const halfWidth = this.viewportTransform.width / 2;
        const halfHeight = this.viewportTransform.height / 2;
        const ids = visibleBigMapHexes(this.layout, world.rows, world.cols, {
            left: (-halfWidth - position.x) / this.zoom, right: (halfWidth - position.x) / this.zoom,
            bottom: (-halfHeight - position.y) / this.zoom, top: (halfHeight - position.y) / this.zoom,
        });
        this.paintTerrain(ids);
        for (let i = 0; i < ids.length; i += 1) {
            const point = this.layout.points.get(ids[i]);
            const tile = world.tileById.get(ids[i]);
            if (!point || !tile) continue;
            if (!transparent) {
                const sprite = this.tilePool[i] ?? this.createTileSlot();
                sprite.node.active = true;
                const variant = bigMapGroundIndex(world.seed, ids[i], art.groundVariants.length);
                sprite.spriteFrame = art.groundVariants[variant] ?? art.ground;
                sprite.color = TERRAIN_TINT[tile.terrain];
                sprite.node.setPosition(point.x, point.y, 0);
                sprite.node.getComponent(UITransform).setContentSize(BIGMAP_TILE_WIDTH, BIGMAP_TILE_HEIGHT);
            }
            const decor = this.decorPool[i] ?? this.createDecorSlot();
            const frame = tile.terrain === BigMapTerrain.Rock ? art.rock : tile.terrain === BigMapTerrain.Forest ? art.grass : null;
            decor.node.active = !!frame;
            decor.spriteFrame = frame;
            decor.color = Color.WHITE;
            decor.node.setPosition(point.x + 24, point.y - 16, 0);
            if (frame) decor.node.setScale(32 / frame.rect.width, 32 / frame.rect.width, 1);
        }
        for (let i = transparent ? 0 : ids.length; i < this.tilePool.length; i += 1) {
            this.tilePool[i].node.active = false;
            if (transparent) this.tilePool[i].spriteFrame = null;
        }
        for (let i = ids.length; i < this.decorPool.length; i += 1) {
            this.decorPool[i].node.active = false;
        }
    }

    private createTileSlot(): Sprite {
        const node = instantiate(this.groundTemplate);
        node.setParent(this.tileLayer);
        const sprite = node.getComponent(Sprite);
        if (!sprite) throw new Error('[BigMapWorldView] 地块模板缺少 Sprite');
        this.tilePool.push(sprite);
        return sprite;
    }

    private createDecorSlot(): Sprite {
        const decorNode = instantiate(this.decorTemplate);
        decorNode.setParent(this.decorLayer);
        const decor = decorNode.getComponent(Sprite);
        if (!decor) throw new Error('[BigMapWorldView] 装饰模板缺少 Sprite');
        this.decorPool.push(decor);
        return decor;
    }

    private buildMarkers(): void {
        const data = this.data;
        if (!data) return;
        for (const city of data.cities.values()) this.addMarker(WorldMarker.City, city.cityId, city.hexId);
        for (const monster of data.world.monsters) this.addMarker(WorldMarker.Monster, monster.instanceId, monster.anchorHexId);

        for (const base of data.world.bases) {
            if (!data.isServerBase && !base.isPlayer) this.addMarker(WorldMarker.Base, base.baseId, base.hexId);
        }

        const playerCity = Array.from(data.cities.values()).find((city) => city.hexId === data.playerBaseHexId);
        if (!playerCity) this.addMarker(WorldMarker.Base, data.world.playerBase.baseId, data.playerBaseHexId);
        this.markers.sort((a, b) => this.centerOf(b.hexId).y - this.centerOf(a.hexId).y);
        this.markers.forEach((marker, index) => marker.node.setSiblingIndex(index));
    }

    private rebuildMarkers(): void {
        for (const marker of this.markers) marker.node.destroy();
        this.markers.length = 0;

        this.roleMarkers.clear();
        this.rolesByMarker.clear();
        this.buildMarkers();
    }

    private addMarker(kind: IWorldMarker['kind'], id: number | string, hexId: number,
        cityId = 0): IWorldMarker {
        const center = this.centerOf(hexId);
        const node = instantiate(this.markerTemplate);
        node.name = `${kind}_${id}`;
        node.setParent(this.iconLayer);
        node.setPosition(center.x, center.y, 0);
        const marker = node.getComponent(BigMapWorldMarker);
        if (!marker) throw new Error('[BigMapWorldView] 标记模板缺少 BigMapWorldMarker');
        const entry: IWorldMarker = {
            kind, id, hexId, node, icon: marker.icon, view: marker,
            ...(cityId > 0 ? { cityId } : {}),
        };
        this.markers.push(entry);
        return entry;
    }

    private applyMarker(marker: IWorldMarker, view: IBigMapMarkerArt): void {
        marker.view.render(view.frame, view.plate, view.level, view.name, view.occupant, view.width);
        marker.view.setOccupantFlag(view.occupant ? this.art?.plateFlag ?? null : null);
    }

    private syncRoleMarkers(): string {
        const data = this.data;
        if (!data) return '';

        this.rolesByMarker.clear();
        let changed = false;
        const parts: string[] = [];
        for (const city of data.cities.values()) {
            for (const role of city.campRoles) {
                if (!this.layout.points.has(role.pos)) continue;
                const id = `${city.cityId}:${role.roleId}@${role.pos}`;
                this.rolesByMarker.set(id, role);
                parts.push(`${id}:${role.defenseHp === 0}:${role.buildLevel ?? 0}:${role.avatarId}:${role.roleName}`);
                if (!this.roleMarkers.has(id)) {
                    this.roleMarkers.set(id, this.addMarker(WorldMarker.Role, id, role.pos, city.cityId));
                    changed = true;
                }
            }
        }
        for (const [id, marker] of this.roleMarkers) {
            if (this.rolesByMarker.has(id)) continue;
            this.removeMarker(marker);
            this.roleMarkers.delete(id);
            changed = true;
        }
        if (changed) {

            this.markers.sort((a, b) => this.centerOf(b.hexId).y - this.centerOf(a.hexId).y);
            this.markers.forEach((marker, index) => marker.node.setSiblingIndex(index));
        }
        return parts.join(',');
    }

    private removeMarker(marker: IWorldMarker): void {
        marker.node.destroy();
        const index = this.markers.indexOf(marker);
        if (index >= 0) this.markers.splice(index, 1);
    }

    private renderRoleMarker(marker: IWorldMarker, role: IBigMapCampRoleInfo): void {
        const self = role.roleId === this.data?.selfRoleId;
        this.applyMarker(marker, {
            frame: this.art?.home ?? null,
            plate: this.art?.plates.get(self ? 'self' : 'other') ?? null,
            level: role.buildLevel ? String(role.buildLevel) : '',
            name: role.roleName || role.roleId,
            occupant: '',
            width: BIGMAP_MARKER_BASE_WIDTH,
        });
        marker.view.setPortrait(this.rolePortraits.get(role.avatarId) ?? null, BIGMAP_TILE_HEIGHT);

        marker.icon.grayscale = role.defenseHp === 0;
    }

    setPlayerPortrait(frame: SpriteFrame | null): void {
        this.playerPortrait = frame;
        this.contentKey = '';
        this.refresh();
    }

    setRolePortrait(avatarId: string, frame: SpriteFrame | null): void {
        this.rolePortraits.set(avatarId, frame);

        if (!this.data) return;
        for (const marker of this.markers) {
            if (marker.kind === WorldMarker.Role && this.rolesByMarker.get(String(marker.id))?.avatarId === avatarId) {
                marker.view.setPortrait(frame, BIGMAP_TILE_HEIGHT);
            } else if (marker.kind === WorldMarker.City) {
                const city = this.data.cities.get(Number(marker.id));
                if (city?.rankEntries?.find(row => row.rank === 1)?.avatarId === avatarId) marker.view.setPortrait(frame);
            }
        }
    }

    private paintTerritory(
        hexIds: readonly number[],
        tint: Color,
        edges: readonly IBigMapTerritoryEdge[],
        fillAlpha = BIGMAP_TERRITORY_FILL_ALPHA,
    ): void {
        const g = this.markerLayer;
        const scratch = this.territoryScratchColor;
        scratch.set(tint.r, tint.g, tint.b, fillAlpha);
        for (const hexId of hexIds) {
            g.fillColor = scratch;
            this.hexPath(g, hexId);
            g.fill();
        }
        scratch.set(tint.r, tint.g, tint.b, 45);
        this.strokeTerritory(edges, scratch, 16);
        scratch.set(tint.r, tint.g, tint.b, BIGMAP_TERRITORY_STROKE_ALPHA);
        this.strokeTerritory(edges, scratch, 6);
        scratch.set((tint.r + 255) / 2, (tint.g + 255) / 2, (tint.b + 255) / 2, 245);
        this.strokeTerritory(edges, scratch, 2);
    }

    private strokeTerritory(edges: readonly IBigMapTerritoryEdge[], color: Color, width: number): void {
        const graphics = this.markerLayer;
        graphics.strokeColor = color;
        graphics.lineWidth = width;
        for (const edge of edges) {
            graphics.moveTo(edge.start.x, edge.start.y);
            graphics.lineTo(edge.end.x, edge.end.y);
        }
        graphics.stroke();
    }

    refresh(): void {
        const data = this.data;
        if (!data) return;

        const anchorHexId = data.playerBaseHexId;
        if (anchorHexId !== this.markerAnchorHexId) {
            this.markerAnchorHexId = anchorHexId;
            this.rebuildMarkers();
            this.contentKey = '';
        }

        const roleKey = this.syncRoleMarkers();
        const cities = Array.from(data.cities.values());
        const monsters = data.world.monsters.map((site) => data.monsters.get(site.instanceId));

        const key = `${this.selectedHexId}|${data.playerCampId}|${this.focusedCityHexId}|`
            + cities.map((c) => `${c.cityId}:${c.state}:${c.unplayable ? 'L' : 'O'}:${c.territoryOwner}:${c.campInfo?.opType}:${c.campInfo?.occupyRoleName}:`
                + (c.rankEntries ?? []).filter((row) => row.rank === 1).map((row) => `${row.roleId}:${row.avatarId}`).join(';')).join(',')
            + '|' + monsters.map((m) => m ? `${m.instanceId}:${m.unlocked}:${m.respawnInSeconds > 0}` : '').join(',')
            + '|' + roleKey;
        if (key === this.contentKey) return;
        this.contentKey = key;
        this.markerLayer.clear();

        for (const region of data.territories) {
            const paint = this.territoryPaint(region.id, data.cities.get(region.id));
            this.paintTerritory(region.hexIds, paint.color,
                this.territoryEdges.get(region.id) ?? [], paint.alpha);
        }
        for (const marker of this.markers) {
            if (marker.kind === WorldMarker.City) {
                const city = data.cities.get(Number(marker.id));
                if (!city) continue;
                const isPlayerBase = marker.hexId === data.playerBaseHexId;

                const plateKey = isPlayerBase || city.territoryOwner === BigMapTerritoryOwner.Self ? 'self'
                    : city.territoryOwner === BigMapTerritoryOwner.Other ? 'other' : 'city';
                this.applyMarker(marker, {
                    frame: isPlayerBase ? this.art?.home ?? null : this.art?.camps.get(city.cityId) ?? this.art?.city ?? null,
                    plate: this.art?.plates.get(plateKey) ?? null,
                    level: !isPlayerBase && city.level > 0 ? String(city.level) : '',
                    name: isPlayerBase ? '主城' : city.name,

                    occupant: city.campInfo?.opType === 1 ? city.campInfo.occupyRoleName : '',
                    width: isPlayerBase ? BIGMAP_MARKER_BASE_WIDTH : BIGMAP_MARKER_CITY_WIDTH,
                });
                marker.icon.color = !isPlayerBase && city.state === BigMapCityState.Unavailable ? BIGMAP_WORLD_COLORS.cityUnavailable : Color.WHITE;
                const champion = city.rankEntries?.find((row) => row.rank === 1);
                marker.view.setPortrait(champion?.avatarId
                    ? this.rolePortraits.get(champion.avatarId) ?? null
                    : isPlayerBase ? this.playerPortrait : null);
            } else if (marker.kind === WorldMarker.Monster) {
                const monster = data.monsters.get(Number(marker.id));
                if (!monster) continue;
                this.applyMarker(marker, {
                    frame: this.art?.monster ?? null,

                    plate: this.art?.plates.get('city') ?? null,
                    level: String(monster.level),

                    name: monster.respawnInSeconds > 0 ? '刷新中' : monster.name,
                    occupant: '',
                    width: BIGMAP_MARKER_MONSTER_WIDTH,
                });
                marker.icon.color = monster.respawnInSeconds > 0 ? BIGMAP_WORLD_COLORS.monsterRespawning : Color.WHITE;
            } else if (marker.kind === WorldMarker.Role) {

                const role = this.rolesByMarker.get(String(marker.id));
                if (!role) continue;
                this.renderRoleMarker(marker, role);
            } else {
                const base = data.world.bases.find((entry) => entry.baseId === marker.id) ?? data.world.playerBase;

                const mineSlot = base.isPlayer ? data.playerBaseTerritorySlot ?? null : null;
                const tint = base.isPlayer
                    ? (mineSlot !== null ? BIGMAP_TERRITORY_SELF_COLOR : BIGMAP_COLORS.open)
                    : BIGMAP_COLORS.campOccupied;

                this.paintTerritory([marker.hexId], tint,
                    this.baseTerritoryEdges.get(marker.hexId) ?? [],
                    base.isPlayer ? BIGMAP_TERRITORY_OWNED_FILL_ALPHA : BIGMAP_TERRITORY_FILL_ALPHA);
                this.applyMarker(marker, {
                    frame: this.art?.home ?? null,

                    plate: this.art?.plates.get(base.isPlayer ? 'self' : 'city') ?? null,
                    level: '',
                    name: base.isPlayer ? '主城' : base.name,
                    occupant: '',
                    width: BIGMAP_MARKER_BASE_WIDTH,
                });
                if (base.isPlayer) marker.view.setPortrait(this.playerPortrait);
            }
        }
        if (this.selectedHexId >= 0) {
            this.markerLayer.strokeColor = BIGMAP_COLORS.gold;
            this.markerLayer.lineWidth = 5;
            this.hexPath(this.markerLayer, this.selectedHexId);
            this.markerLayer.stroke();
        }
        this.applyFocusCamera();
        this.cullMarkers();
    }

    private get focusedCityHexId(): number {
        if (this.data?.ui.campRolesVisible || this.data?.ui.pendingCampMoveId > 0) return -1;
        if (this.selectedHexId < 0 || !this.data) return -1;
        for (const city of this.data.cities.values()) {
            if (city.hexId === this.selectedHexId) return this.selectedHexId;
        }
        return -1;
    }

    private applyFocusCamera(): void {
        const focus = this.focusedCityHexId;
        if (focus === this.liftedFocusHexId) return;
        const wasLifted = this.liftedFocusHexId >= 0;
        this.liftedFocusHexId = focus;
        if (focus >= 0) {
            this.centerOnHex(focus, BIGMAP_FOCUSED_CITY_LIFT);
            return;
        }
        if (!wasLifted) return;
        const position = this.content.position;
        this.applyCamera(this.zoom, position.x, position.y - BIGMAP_FOCUSED_CITY_LIFT * this.zoom);
    }

    private cullMarkers(): void {
        const position = this.content.position;
        const halfWidth = this.viewportTransform.width / 2 + 130 * this.zoom;

        const focus = this.focusedCityHexId;
        const focusedCityId = focus >= 0 && this.data
            ? Array.from(this.data.cities.values()).find((city) => city.hexId === focus)?.cityId ?? 0
            : 0;
        for (const marker of this.markers) {
            if (focus >= 0 && !this.isMarkerInFocus(marker, focus, focusedCityId)) {
                marker.node.active = false;
                continue;
            }
            const hitArea = marker.view.hitArea;

            const iconTop = (hitArea.iconY ?? 0) + hitArea.height / 2;
            const plateBottom = (hitArea.badgeY ?? 0) - (hitArea.badgeHeight ?? 30) / 2;
            const halfHeight = this.viewportTransform.height / 2 + Math.max(150, iconTop, -plateBottom) * this.zoom;
            marker.node.active = Math.abs(marker.node.position.x * this.zoom + position.x) < halfWidth
                && Math.abs(marker.node.position.y * this.zoom + position.y) < halfHeight;
        }
    }

    private isMarkerInFocus(marker: IWorldMarker, focusHexId: number, focusedCityId: number): boolean {
        if (marker.kind === WorldMarker.City) return marker.hexId === focusHexId;
        return marker.kind === WorldMarker.Role && focusedCityId > 0 && marker.cityId === focusedCityId;
    }

    private applyCamera(scale: number, x: number, y: number): void {
        this.zoom = scale;
        this.content.setScale(scale, scale, 1);
        this.content.setPosition(x, y, 0);
        this.syncBackground();
        this.syncVisibleTiles();
        this.cullMarkers();
        this.queueCampRefresh();
    }

    private queueCampRefresh(): void {
        this.unschedule(this.flushCampRefresh);
        this.scheduleOnce(this.flushCampRefresh, CAMP_REFRESH_DEBOUNCE_SECONDS);
    }

    private reportVisibleCamps(): void {
        if (!this.isValid || !this.node.activeInHierarchy || !this.data) return;
        const ids = this.markers.filter((marker) => marker.kind === WorldMarker.City && marker.node.active)
            .map((marker) => Number(marker.id));
        this.emitIntent({ kind: BigMapIntent.VisibleCamps, campIds: ids });
    }

    protected onLoad(): void {
        this.viewport.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
        this.viewport.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this);
        this.viewport.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.viewport.on(Node.EventType.TOUCH_CANCEL, this.onTouchCancel, this);
        this.viewport.on(Node.EventType.MOUSE_WHEEL, this.onWheel, this);
        this.zoomInButton.node.on(Button.EventType.CLICK, this.onZoomIn, this);
        this.zoomOutButton.node.on(Button.EventType.CLICK, this.onZoomOut, this);
        this.focusButton.node.on(Button.EventType.CLICK, this.onFocus, this);
    }

    protected onEnable(): void {
        this.queueCampRefresh();
    }

    protected onDisable(): void {
        this.unschedule(this.flushCampRefresh);
    }

    protected onDestroy(): void {
        this.onDisable();

        if (this.templateRoot) {
            this.templateRoot.destroy();
            this.templateRoot = null;
        }
    }

    resetCamera(): void {
        if (!this.data) return;

        this.liftedFocusHexId = -1;
        this.zoom = Math.min(1, Math.max(0.55, this.viewportTransform.width / 720));
        this.centerOnHex(this.data.playerBaseHexId, 0);
    }

    zoomBy(factor: number, anchor = new Vec2()): void {
        const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
        if (scale === this.zoom) return;
        const ratio = scale / this.zoom;
        const position = this.content.position;
        this.applyCamera(scale, anchor.x - (anchor.x - position.x) * ratio, anchor.y - (anchor.y - position.y) * ratio);
    }

    focusOn(hexId: number): void {
        this.centerOnHex(hexId, hexId === this.focusedCityHexId ? BIGMAP_FOCUSED_CITY_LIFT : 0);
    }

    private centerOnHex(hexId: number, lift: number): void {
        const center = this.centerOf(hexId);
        this.applyCamera(this.zoom, -center.x * this.zoom, -center.y * this.zoom + this.focusOffsetY - 100 + lift * this.zoom);
    }

    private onTouchStart(event: EventTouch): void {
        this.dragStart = event.getUILocation();
        const touches = event.getAllTouches();
        if (touches.length < 2) {
            this.dragMoved = 0;
            this.gesturePinched = false;
            return;
        }
        this.gesturePinched = true;
        const a = touches[0].getUILocation();
        const b = touches[1].getUILocation();
        this.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    }

    private onTouchMove(event: EventTouch): void {
        const touches = event.getAllTouches();
        if (touches.length >= 2) {
            this.gesturePinched = true;
            const a = touches[0].getUILocation();
            const b = touches[1].getUILocation();
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            const anchor = this.toViewportSpace(new Vec2((a.x + b.x) / 2, (a.y + b.y) / 2));
            if (this.pinchDistance > 0) this.zoomBy(distance / this.pinchDistance, anchor);
            this.pinchDistance = distance;
            return;
        }
        if (!this.dragStart || this.gesturePinched) return;
        const current = event.getUILocation();
        const previous = this.toViewportSpace(this.dragStart);
        const local = this.toViewportSpace(current);
        this.dragMoved += Math.abs(current.x - this.dragStart.x) + Math.abs(current.y - this.dragStart.y);
        const position = this.content.position;
        this.applyCamera(this.zoom, position.x + local.x - previous.x, position.y + local.y - previous.y);
        this.dragStart = current;
    }

    private onTouchEnd(event: EventTouch): void {
        const canSelect = this.dragStart !== null && this.dragMoved <= 12 && !this.gesturePinched;
        this.dragStart = null;
        this.pinchDistance = 0;
        if (!canSelect) return;
        const local = this.toViewportSpace(event.getUILocation());
        const position = this.content.position;
        const x = (local.x - position.x) / this.zoom;
        const y = (local.y - position.y) / this.zoom;
        const hitAreas = this.markers.filter((marker) => marker.node.active).map((marker) => ({
            hexId: marker.hexId,
            ...marker.view.hitArea,
        }));
        const markerHex = pickBigMapMarker(this.layout, hitAreas, x, y);
        const hexId = markerHex >= 0 ? markerHex : this.pickHexAt(new Vec2(x, y));
        if (hexId < 0) return;
        this.selectedHexId = hexId;
        this.refresh();
        this.emitIntent({ kind: BigMapIntent.WorldTap, hexId });
    }

    private onTouchCancel(): void {
        this.dragStart = null;
        this.pinchDistance = 0;
        this.gesturePinched = false;
    }

    private onWheel(event: EventMouse): void {
        const delta = event.getScrollY();
        if (delta !== 0) this.zoomBy(delta > 0 ? 1.12 : 1 / 1.12, this.toViewportSpace(event.getUILocation()));
    }

    private toViewportSpace(point: Vec2): Vec2 {
        const local = this.viewportTransform.convertToNodeSpaceAR(new Vec3(point.x, point.y, 0));
        return new Vec2(local.x, local.y);
    }
}
