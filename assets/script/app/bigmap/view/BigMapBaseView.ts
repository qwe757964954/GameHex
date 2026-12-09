import { _decorator, Color, Component, EventMouse, EventTouch, Graphics, instantiate, Label, Node, Sprite, UIOpacity, UITransform, Vec2, Vec3, type SpriteFrame } from 'cc';
import type { IBigMapArt } from '../application/BigMapArtLoader';
import type { IBigMapPlotCellView, IBigMapViewState } from '../application/BigMapViewState';
import {
    BIGMAP_BASE_CONTENT_LIFT, BIGMAP_BASE_TILE_IMAGE_HEIGHT, BIGMAP_BASE_TILE_IMAGE_WIDTH,
    bigMapNearestPlot, buildBigMapBaseLayout, clampBigMapBaseCamera, pickBigMapBasePlot, zoomBigMapBaseCamera,
    type IBigMapBaseCamera, type IBigMapBaseLayout,
} from './BigMapBasePresentation';
import { BIGMAP_PRESENTATION_TEXT, bigMapHexCorners, formatBigMapDuration } from './BigMapPresentationText';
import { BIGMAP_SKIN_COLORS, fitBigMapSprite, requireBigMapTransform } from './BigMapSkin';
// 多格建筑「占哪几格」只有一份展开口径（`bigMapFootprintHexIds`）：视图按 ghost 锚点
// 临时展开待放置建筑的足迹，用的必须和规则判定同一份，否则画出来的浅绿格与真正落位的格不一致。
import { bigMapFootprintHexIds } from '../model/BigMapBase';

import { BigMapBasePlot } from './BigMapBasePlot';

import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapIntent, BigMapUiEvent } from '../application/BigMapEvents';

const { ccclass, property } = _decorator;

/** 长按触发时长（秒）：按住不动 0.4s 进入移建拖拽。 */
const LONG_PRESS_SECONDS = 0.4;
/** 长按判定的手指移动上限（px）：与「点选 vs 平移」共用同一 12px 阈值。 */
const LONG_PRESS_MOVE_LIMIT = 12;
/**
 * 主城图标相对单格的放大倍数（2026-12-08 用户口径：模型放大 3 倍、占 3 格）。
 *
 * 图按足迹质心摆，所以放大后仍压在它那 3 格中间，不会偏到邻格上。
 */
const BIGMAP_BASE_MAIN_ICON_SCALE = 3;
/** 建造进度条：条高、与建筑图底边的间距（用户口径「下方 2px」）、宽度占足迹宽度的比例。 */
const PROGRESS_BAR_HEIGHT = 5;
const PROGRESS_BAR_GAP = 2;
const PROGRESS_BAR_WIDTH_RATIO = 0.7;
/** 倒计时文字压在进度条下方的距离。 */
const PROGRESS_TEXT_GAP = 9;
/** 空集合常量：地皮与足迹判空时用，避免每帧 new Set。 */
const EMPTY_HEX_SET: ReadonlySet<number> = new Set<number>();

interface IBigMapPlotArt {
    readonly root: Node;
    readonly selection: Graphics;
    readonly glow: Graphics;
    readonly progressRing: Graphics;
    readonly icon: Sprite;
    readonly badge: Sprite;
    readonly badgeTransform: UITransform;
    readonly name: Label;
    readonly status: Label;
    readonly resource: Sprite;
}

@ccclass('BigMapBaseView')
export class BigMapBaseView extends Component {
    private data: IBigMapViewState | null = null;
    private art: IBigMapArt | null = null;
    @property(UITransform) private viewport: UITransform = null!;
    @property(Sprite) private background: Sprite = null!;
    /**
     * 整幅「主基地地图」（`BIGMAP_BASE_BG_ART`）：压着平铺沙地、垫在地皮之下。
     *
     * 与 `background` 分工——`background` 是无缝沙地（铺满 `bgSize`，镜头拖到哪儿都有底），
     * 这个是**有构图**的 1:1 大图（只铺 `mapSize`，四周装饰刚好在基地范围边缘），
     * 所以只能是 `SIMPLE`：`TILED` 会把四个角的废弃车/仙人掌重复四份。
     */
    @property(Sprite) private baseMap: Sprite = null!;
    @property(Node) private content: Node = null!;
    @property(UITransform) private contentTransform: UITransform = null!;
    @property(UITransform) private fallback: UITransform = null!;
    @property(Node) private plots: Node = null!;
    @property(Node) private plotTemplate: Node = null!;
    /** 地皮模板：复用 `PlotTemplate/Building` 的 Sprite 节点，避免运行时新建 UI。 */
    @property(Node) private tileTemplate: Node = null!;
    /**
     *摆放预览（半透明建筑图，跟着手指走）。
     *
     *原先选完建筑只有一句 Toast + 所有空格画同一道细边，玩家不知道"放下去长什么样、
     *这格到底能不能放"。ghost 把这两件事一次说清：图长什么样、绿还是红。
     *
     *挂在 `BaseContent` 下（与 `BasePlots` 同级）—— 它要跟着地图坐标系动，
     *不能挂在视口上，否则拖动镜头时 ghost 会飘。
     */
    @property(Sprite) private plotGhost: Sprite | null = null;
    @property(UIOpacity) private plotGhostOpacity: UIOpacity | null = null;
    private camera: IBigMapBaseCamera = { zoom: 1, x: 0, y: 0 };
    /** 地图内容相对浏览区中心的像素偏移（蓝湖稿对齐用；只影响内容，不影响遮罩）。 */
    private mapOffsetX = 0;
    private mapOffsetY = 0;
    private dragStart: Vec2 | null = null;
    private dragMoved = 0;
    private pinched = false;
    private pinchDistance = 0;
    private moving = false;
    private readonly slots = new Map<number, IBigMapPlotArt>();
    private cells: readonly IBigMapPlotCellView[] = [];
    private layout: IBigMapBaseLayout = buildBigMapBaseLayout([]);
    private currentWidth = 720;
    private currentHeight = 900;
    private selectedHexId = -1;
    /** 摆放 / 移建态的落点（`ui.aimPlotHexId`）：松手吸附到的那一格，✓ 才落位。 */
    private aimHexId = -1;
    private pendingBuildingId = 0;
    /** 实际地块的地皮，垫在建筑层下面。 */
    private readonly terrainTiles: Node[] = [];
    /** 地皮索引：`hexId → Sprite`，`refresh` 逐格改显隐 / 染色（平时整片隐藏）。 */
    private readonly terrainByHex = new Map<number, Sprite>();
    /** 已开放的建造格：只有这些格会在建造 / 移建态点亮成「可放置区域」。 */
    private unlocked: Set<number> = new Set();
    /** 建造区行列（按锚点展开多格足迹时用；由 view state 下发）。 */
    private plotRows = 5;
    private plotCols = 5;
    /** 摆放态下放得下的格子（红绿预判；`pendingBuildingId === 0` 时恒空）。 */
    private placeable: Set<number> = new Set();
    /** 已经画过选中/摆放描边的格；refresh 只在这些格上 clear，避免每格无条件重绘。*/
    private readonly selectionPainted = new Set<number>();
    /** ghost 当前吸附的格子；`-1` = 还没指过任何格（回落到选中格）。 */
    private ghostHexId = -1;

    /** 手势状态：idle（无按下）/ press（按下等长按判定）/ dragging（长按触发的移建拖拽）。 */
    private gesture: 'idle' | 'press' | 'dragging' = 'idle';
    /** press 态累计时间（秒），由 update 推进（不依赖 Date.now，测试可注入）。 */
    private pressElapsed = 0;
    /** 按下时命中的候选建筑实例（配置 canMove）；`0` = 没命中可移动建筑。 */
    private pressInstanceId = 0;
    /** dragging 态被拖动建筑的 buildingId（ghost 取图用）。 */
    private dragBuildingId = 0;
    /** 移建态落得下的格子（红绿预判；非移建态恒空）。 */
    private moveable: Set<number> = new Set();

    protected onLoad(): void {
        const viewport = this.viewport.node;
        viewport.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
        viewport.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this);
        viewport.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        viewport.on(Node.EventType.TOUCH_CANCEL, this.onTouchCancel, this);
        viewport.on(Node.EventType.MOUSE_WHEEL, this.onWheel, this);
    }

    /**
     *长按检测心跳：手指不动时没有 touch 事件，只能靠 update 累计 pressElapsed。
     *
     *非 press 态直接返回，不做逐帧空转。到点且候选建筑可移动才触发拖拽。
     */
    update(dt: number): void {
        if (this.gesture !== 'press') return;
        this.pressElapsed += Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (this.pressElapsed >= LONG_PRESS_SECONDS && this.pressInstanceId !== 0) this.triggerDragging();
    }

    /** 非摆放态单指按下：起一个长按候选，命中可移动建筑才记录实例。 */
    private beginPress(screen: Vec3): void {
        this.gesture = 'press';
        this.pressElapsed = 0;
        this.pressInstanceId = this.pressCandidateAt(screen);
    }

    /** 从最上方建筑向下拾取 icon，只把配置 canMove 的建筑当长按候选。 */
    private pressCandidateAt(screen: Vec3): number {
        if (this.moving) return 0;
        for (let i = this.layout.paintOrder.length - 1; i >= 0; i -= 1) {
            const hexId = this.layout.paintOrder[i];
            const slot = this.slots.get(hexId);
            const cell = this.cells.find((item) => item.hexId === hexId);
            if (!slot || !cell || !slot.root.active || cell.slot === 'empty') continue;
            if (!this.hitSprite(slot.icon, screen)) continue;
            const config = this.data?.buildingConfigs.get(cell.buildingId);
            if (config?.canMove) return cell.instanceId;
        }
        return 0;
    }

    /** 长按到点：乐观进拖拽态并通知 controller 进移建态（moveBegin）。 */
    private triggerDragging(): void {
        const instanceId = this.pressInstanceId;
        //移动的是建筑实例：限定非空格，避免不规范数据里空格带了同 instanceId 时找错格。
        const cell = this.cells.find((item) => item.instanceId === instanceId && item.slot !== 'empty');
        this.gesture = 'dragging';
        this.dragBuildingId = cell?.buildingId ?? 0;
        this.ghostHexId = cell?.hexId ?? -1;
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: BigMapIntent.MoveBegin, instanceId } });
        //乐观窗口先用现有数据画一帧，controller 回 render（moveable 下发）后再精确红绿。
        this.refreshGhost();
    }

    /** 按下后移动超 12px（仲裁为平移）或双指介入时取消长按；已触发的拖拽不受影响。 */
    private cancelPress(): void {
        if (this.gesture === 'dragging') return;
        this.gesture = 'idle';
        this.pressInstanceId = 0;
        this.pressElapsed = 0;
    }

    /**
     *拖拽松手：把落点交给 controller 记为「这一手要放的位置」（`aimPlotHexId`）。
     *
     *合法与否由 ✓ 按钮和 ghost 颜色表达，所以这里不拦非法格 —— 拦掉的话玩家松手后
     *连「为什么不行」都看不到，只剩一个原地不动的建筑。
     */
    private finishDragging(screen: Vec3): void {
        const target = this.placingHexAt(screen);
        this.gesture = 'idle';
        this.dragBuildingId = 0;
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
        for (const slot of this.slots.values()) slot.root.destroy();
        this.slots.clear();
        this.selectionPainted.clear();
        this.cells = data.plots;
        requireBigMapTransform(this.node).setContentSize(width, height);
        for (const cell of this.cells) {
            const plot = instantiate(this.plotTemplate);
            plot.name = `Plot_${cell.hexId}`;
            plot.setParent(this.plots);
            plot.active = true;
            const bindings = plot.getComponent(BigMapBasePlot);
            if (!bindings) throw new Error('[BigMapBaseView] 地块模板缺少 BigMapBasePlot');
            //光效层级由代码定，不依赖 prefab 的 `_children` 顺序：
            //底光要压在建筑图下面（index 1），进度环要盖在建筑图上面（index 3）。
            //（MCP 保存 prefab 时 `_children` 未必按编辑器里看到的重排，实测踩过。）
            bindings.glow.node.setSiblingIndex(1);
            bindings.progressRing.node.setSiblingIndex(3);
            //名字牌描边：`cc.LabelOutline` 组件在 3.8 已废弃（`LabelOutline.width` 会刷 deprecated 警告），
            //直接用 `Label` 自带的 `outlineWidth` / `outlineColor`。参考图是明显的白字深边，2px 才压得住。
            bindings.nameLabel.outlineWidth = 2;
            bindings.nameLabel.outlineColor = BIGMAP_SKIN_COLORS.nameOutline;
            this.slots.set(cell.hexId, {
                root: plot, selection: bindings.selection, glow: bindings.glow,
                progressRing: bindings.progressRing, icon: bindings.icon, badge: bindings.badge,
                badgeTransform: bindings.badgeTransform, name: bindings.nameLabel,
                status: bindings.status, resource: bindings.resource,
            });
        }
        this.resize(width, height);
        this.camera = { zoom: Math.min(1, width / 600), x: 0, y: 0 };
        const main = this.cells.find((cell) => cell.buildingId === data.mainBuildingId);
        this.focusOn(main?.hexId ?? -1);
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
        //退出摆放态就把 ghost 的"指过哪格"忘掉，否则下次选建筑会先闪一下上次的位置。
        if (this.pendingBuildingId === 0) this.ghostHexId = -1;
        this.refresh();
    }

    /** 开放格与建造区尺寸：老数据不带这两项时按「整片建造区」兜底，行为退回改版前。 */
    private syncPlotArea(data: IBigMapViewState): void {
        //行列缺失时按格号反推，别退成 1×1：1×1 的建造区里任何 3 格足迹都判越界，
        //ghost 一格都染不上，看起来像「主城没有体积」（夹具 / 旧存档就会这样）。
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
        //夹具 / 旧存档没有开放格信息时，把整片建造区当作已开放 —— 否则界面上一格都不亮，
        //看起来像「建造按钮坏了」，比多亮几格糟得多。
        if (!data.unlockedPlotHexIds) {
            for (const cell of data.plots) this.unlocked.add(cell.hexId);
        }
    }

    setArt(art: IBigMapArt): void {
        this.art = art;
        //两层底：平铺沙地铺满 `bgSize`（镜头能拖到的范围），整幅主基地图只铺 `mapSize` 盖在中心。
        const background = art.tiledBackground;
        this.background.spriteFrame = background;
        //基地内容层自持沙地背景，平铺铺满基地范围。
        this.background.node.active = !!background;
        if (this.fallback) this.fallback.node.active = !art.tiledBackground;
        this.background.sizeMode = Sprite.SizeMode.CUSTOM;
        this.background.trim = false;
        //Tile 模式必须显式切；测试桩没有 `Sprite.Type` 时跳过，行为退回 SIMPLE。
        const spriteType = (Sprite as unknown as { Type?: { TILED: number; SIMPLE: number } }).Type;
        if (spriteType) this.background.type = art.tiledBackground ? spriteType.TILED : spriteType.SIMPLE;
        //整幅图缺图不致命：隐藏它，观感退回「只有平铺沙地」的老版本。
        this.baseMap.spriteFrame = art.baseBackground;
        this.baseMap.node.active = !!art.baseBackground;
        this.baseMap.sizeMode = Sprite.SizeMode.CUSTOM;
        this.baseMap.trim = false;
        if (spriteType) this.baseMap.type = spriteType.SIMPLE;
        this.resize(this.currentWidth, this.currentHeight);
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
        //整幅图铺 `mapSize` + 一档偏移余量：`mapSize` 就是「网格 + 四周装饰」的设计画布
        //（见 `buildBigMapBaseLayout`），铺得比它大只会把装饰带推出竖屏可见范围、铺得小则格子压到装饰物上。
        //多出来的余量是给 `setMapOffset` 的 —— 蓝湖稿会把整个基地内容上下挪几十像素（`BASE_MAP_OFFSET_Y`），
        //不留这一档，图的上/下边会露到屏幕里，跟下面那层平铺沙地拼出一条明显的接缝。
        const baseMapSize = this.layout.mapSize
            + Math.max(Math.abs(this.mapOffsetX), Math.abs(this.mapOffsetY)) * 2;
        requireBigMapTransform(this.baseMap.node).setContentSize(baseMapSize, baseMapSize);
        this.rebuildTerrain();
        for (const [index, hexId] of this.layout.paintOrder.entries()) {
            const slot = this.slots.get(hexId);
            if (slot) slot.root.setSiblingIndex(index);
        }
        this.refresh();
        this.applyCamera(this.camera);
    }

    /**
     *铺地皮：一格一块，默认全部隐藏。
     *
     *2026-12-08 用户口径「进基地默认不显示格子，只有建造 / 移动时才露出可放置区域」：
     *地皮仍然一次性铺好（resize 不用重建），显隐与染色由 `refresh` 逐格决定 ——
     *拆掉常驻地皮会直接影响命中层与 400 格大基地的观感，没必要。
     */
    private rebuildTerrain(): void {
        for (const tile of this.terrainTiles) tile.destroy();
        this.terrainTiles.length = 0;
        this.terrainByHex.clear();
        const grass = this.art?.baseTileGrass;
        if (!grass) return;
        for (const [index, hexId] of this.layout.paintOrder.entries()) {
            const point = this.layout.points.get(hexId);
            const node = instantiate(this.tileTemplate);
            node.name = `TerrainTile_${hexId}`;
            node.setParent(this.content);
            //0=平铺沙地、1=整幅主基地图，地皮从 2 起 —— 少算这一格，整幅图会被最后一块地皮挤到上面盖住格子。
            node.setSiblingIndex(index + 2);
            const sprite = node.getComponent(Sprite);
            sprite.spriteFrame = grass;
            // 与局内同一张白色 `hex_flat`：只染白色 + 低 alpha（白色比阵营色亮，150 太实），
            // 格与格之间保留 1px 缝，沙地底图从缝里透出来就是格线；不要烘描边或做 alpha 外扩。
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

    /** 是不是在选落点：摆放（选建筑后）或移建（长按拖建筑）。 */
    private get editingPlot(): boolean {
        return this.pendingBuildingId !== 0 || this.moving;
    }

    /** ghost 当前要占的格：按 ghost 锚点展开待放置 / 被拖动建筑的足迹。 */
    private ghostFootprintSet(): ReadonlySet<number> {
        const buildingId = this.pendingBuildingId !== 0 ? this.pendingBuildingId : this.dragBuildingId;
        if (buildingId === 0) return EMPTY_HEX_SET;
        const anchor = this.ghostHexId >= 0 ? this.ghostHexId
            : this.aimHexId >= 0 ? this.aimHexId : this.selectedHexId;
        if (anchor < 0) return EMPTY_HEX_SET;
        const occupyHex = this.data?.buildingConfigs.get(buildingId)?.occupyHex ?? 1;
        return new Set(bigMapFootprintHexIds(this.plotRows, this.plotCols, occupyHex, anchor));
    }

    /**
     *地皮显隐与染色：平时整片隐藏；建造 / 移建态点亮「已开放的空格」，
     *被 ghost 占住的格再叠一档浅绿。
     */
    private paintTerrain(): void {
        const editing = this.editingPlot;
        const footprint = editing ? this.ghostFootprintSet() : EMPTY_HEX_SET;
        for (const cell of this.cells) {
            const sprite = this.terrainByHex.get(cell.hexId);
            if (!sprite) continue;
            const inFootprint = footprint.has(cell.hexId);
            const inArea = editing && cell.slot === 'empty' && this.unlocked.has(cell.hexId);
            const visible = inFootprint || inArea;
            if (sprite.node.active !== visible) sprite.node.active = visible;
            if (!visible) continue;
            const color = inFootprint ? BIGMAP_SKIN_COLORS.plotFootprint : BIGMAP_SKIN_COLORS.plotArea;
            if (sprite.color !== color) sprite.color = color;
        }
    }

    refresh(): void {
        const data = this.data;
        if (!data) return;
        this.cells = data.plots;
        const editing = this.editingPlot;
        this.paintTerrain();
        for (const cell of this.cells) {
            const slot = this.slots.get(cell.hexId);
            const point = this.layout.points.get(cell.hexId);
            if (!slot || !point) continue;
            slot.root.setPosition(point.x, point.y, 0);
            const width = this.layout.tileWidth;
            const height = this.layout.tileHeight;
            const isEmpty = cell.slot === 'empty';
            const isSelected = cell.hexId === this.selectedHexId;
            const wasPainted = this.selectionPainted.has(cell.hexId);
            if (wasPainted || isSelected) slot.selection.clear();
            let painted = false;
            if (isSelected) {
                //双环：深色外环撑对比（对沙地 8.96:1），暖金内环给「选中」语感。
                //单环亮色在沙地上做不出 3:1（纯白也只有 2.09:1），这是唯一可靠的画法。
                this.strokeHex(slot.selection, width, height, BIGMAP_SKIN_COLORS.selectOuter, 6);
                this.strokeHex(slot.selection, width, height, BIGMAP_SKIN_COLORS.selectInner, 2);
                painted = true;
            } else if (isEmpty && editing) {
                //摆放态：逐格判「放得下 / 放不下」；移建态：逐格判 bigMapCanMove 落点。
                //只给**已开放**的格描边 —— 没开放的格整片隐藏，画了红边等于告诉玩家"这里能放但放不下"。
                const ok = this.pendingBuildingId !== 0
                    ? this.placeable.has(cell.hexId)
                    : this.moveable.has(cell.hexId);
                if (this.unlocked.has(cell.hexId)) {
                    this.strokeHex(slot.selection, width, height,
                        ok ? BIGMAP_SKIN_COLORS.placeOk : BIGMAP_SKIN_COLORS.placeBad, 2);
                    painted = true;
                }
            }
            if (painted) this.selectionPainted.add(cell.hexId);
            else this.selectionPainted.delete(cell.hexId);
            this.renderGlow(slot.glow, isSelected, width, height);
            //建造中也要用这座建筑自己的图（2026-11-11 用户口径：那张通用脚手架概念图可以去掉）。
            //`plotCells` 已把在建格的 `buildingId` 从队列补全，视图不再反查。
            //查不到（旧存档 / 本地态）就留空 —— 2026-11-26 随 `concept/sprites` 删库去掉了脚手架兜底。
            const frame = this.art?.buildings.get(cell.buildingId)
                ?? (cell.buildingId === data.mainBuildingId ? this.art?.home : null);
            //多格建筑（主城占 3 格）把图按足迹质心摆，并按倍数放大；
            //单格仍是「撑满一格、底部略沉 `-height * 0.04`」的老口径（正方图直接居中会在等距视角下发飘）。
            const scale = this.iconScaleOf(cell.buildingId);
            const box = this.footprintBox(cell.hexId, cell.footprintHexIds);
            const iconCenterY = (box?.centerY ?? 0) - height * 0.04;
            const iconHeight = this.fitPlotIcon(slot.icon, frame, height * scale, iconCenterY);
            //进度条挂在建筑图**底边**下方 2px：横条比六边形进度环更贴近「施工进度」的读法，
            //也不会被建筑图糊掉半圈（2026-12-08 用户口径）。
            //底边必须按图标自己的实际摆放算（节点锚点 0.5 ⇒ 底边 = 中心 - 占高/2），
            //不能拿足迹中心去减占高 —— 主城放大 3 倍后那两套口径差出 140px，条会飘到隔壁格。
            const iconBottom = iconCenterY - iconHeight / 2;
            const barWidth = (box?.width ?? width) * PROGRESS_BAR_WIDTH_RATIO;
            const barCenterY = iconBottom - PROGRESS_BAR_GAP - PROGRESS_BAR_HEIGHT / 2;
            this.renderProgressBar(slot.progressRing, cell, barWidth, barCenterY);
            const labelScale = Math.min(1, this.layout.scale);
            slot.name.node.setScale(labelScale, labelScale, 1);
            slot.status.node.setScale(labelScale, labelScale, 1);
            //名字牌：只在选中 / 建造 / 搬移时出，且**空地一律不挂** ——
            //「空地」这个词对玩家没有信息，还会在隐藏格子的场景里把整片空地全糊上字。
            const showName = isSelected || editing;
            slot.name.node.active = showName && !isEmpty;
            slot.name.string = isEmpty ? BIGMAP_PRESENTATION_TEXT.emptyPlot
                : cell.slot === 'constructing' ? cell.name
                    : `${cell.name}\n${BIGMAP_PRESENTATION_TEXT.buildingLevel}${cell.level}`;
            //无底板 ⇒ 必须米白字，深棕字在沙地上直接糊成一片。
            slot.name.color = BIGMAP_SKIN_COLORS.text;
            //放到建筑头顶，而不是压在脚下（参考图就是浮在上方）。
            slot.name.node.setPosition(0, (box?.centerY ?? 0) + iconHeight / 2 + height * 0.16, 0);
            //底板彻底停用：保留 prefab 绑定与 `badgeTransform`，但永不显示。
            slot.badge.node.active = false;
            slot.badgeTransform.setContentSize(width * 0.98, 28 * labelScale);
            slot.badge.node.setPosition(0, -height * 0.44, 0);
            //建造中也走「02:00」而不是裸 `120s`：超过一小时要玩家自己换算。
            //施工中的倒计时跟着进度条下移（条上方/下方都别压住建筑图）。
            slot.status.string = cell.remainSeconds > 0 ? formatBigMapDuration(cell.remainSeconds)
                : cell.stored > 0 ? `${BIGMAP_PRESENTATION_TEXT.stored} ${cell.stored}` : '';
            slot.status.node.active = slot.status.string.length > 0;
            slot.status.node.setPosition(0, cell.remainSeconds > 0
                ? barCenterY - PROGRESS_BAR_HEIGHT / 2 - PROGRESS_TEXT_GAP
                : (box?.centerY ?? 0) + iconHeight / 2 + height * 0.08, 0);
            const resourceType = cell.resType;
            fitBigMapSprite(slot.resource, cell.stored > 0 && resourceType ? this.art?.resources.get(resourceType) ?? null : null,
                26 * this.layout.scale, 0, (box?.centerY ?? 0) + iconHeight / 2 + height * 0.3);
        }
        this.refreshGhost();
        this.syncVisibility();
    }

    /** 主城放大 {@link BIGMAP_BASE_MAIN_ICON_SCALE} 倍，其余建筑仍是一格高。 */
    private iconScaleOf(buildingId: number): number {
        return buildingId === this.data?.mainBuildingId ? BIGMAP_BASE_MAIN_ICON_SCALE : 1;
    }

    /**
     *足迹包围盒（相对锚点格中心）：多格建筑把图标摆在质心、进度条按足迹宽度出。
     *
     *单格 / 空足迹返回 `null`，调用方退回「以格心为准」的老口径。
     */
    private footprintBox(
        anchorHexId: number,
        footprintHexIds: readonly number[] | undefined,
    ): { readonly centerX: number; readonly centerY: number; readonly width: number; readonly height: number } | null {
        //老夹具 / 老存档的格没有 `footprintHexIds`：按单格处理，退回老口径。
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

    /**
     *摆放预览：半透明建筑图吸在当前格上。
     *
     *没指过格时落在选中格（点完建造目录、还没动手指的那一帧就有东西可看）；
     *指过就跟着手指。可放 = 原色 + 150 不透明，不可放 = 染红 + 90。
     */
    private refreshGhost(): void {
        //允许未绑定：ghost 是「体验增强」，缺了应该退回旧行为（只有红绿边），
        //而不是整个基地页崩掉。绑定完整时行为见下。
        if (!this.plotGhost || !this.plotGhostOpacity) return;
        const isPlacing = this.pendingBuildingId !== 0;
        //长按拖拽（含 moveBegin 已发、controller 尚未回 render 的乐观窗口）。
        const isDragging = this.gesture === 'dragging';
        const ghostBuildingId = isPlacing ? this.pendingBuildingId : this.dragBuildingId;
        const frame = ghostBuildingId !== 0 ? this.art?.buildings.get(ghostBuildingId) ?? null : null;
        //没指过格时落在「这一手的落点」，再退回选中格（点完建造目录、还没动手指的那一帧就有东西可看）。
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
        //与真正落位后的建筑同一套尺寸口径，否则 ghost 和建成的图对不上（看起来"放歪了"）。
        //多格 / 主城同样按足迹质心摆并放大 —— 拖动 3 格主城时 ghost 必须和落地后一样大。
        const footprint = bigMapFootprintHexIds(this.plotRows, this.plotCols,
            this.data?.buildingConfigs.get(ghostBuildingId)?.occupyHex ?? 1, hexId);
        const box = this.footprintBox(hexId, footprint);
        this.fitPlotIcon(this.plotGhost, frame, this.layout.tileHeight * this.iconScaleOf(ghostBuildingId),
            (box?.centerY ?? 0) - this.layout.tileHeight * 0.04);
        this.plotGhost.node.setPosition(point.x, point.y, 0);
        //两种模式各用各的落点集合：摆放 placeable，拖拽 moveable。
        const ok = isPlacing ? this.placeable.has(hexId) : this.moveable.has(hexId);
        this.plotGhost.color = ok ? Color.WHITE : BIGMAP_SKIN_COLORS.placeBad;
        this.plotGhostOpacity.opacity = ok ? 150 : 90;
    }

    /**
     *把建筑图钉成「高度 = 指定高度、水平居中、纵向中心贴 `y`」。
     *
     *`Building` 节点的锚点是 (0.5, 0.5) ⇒ `y` 是**中心**而不是底边；
     *调用方要贴底排东西（进度条）时用 `y - 返回值 / 2` 求底边，别拿格子中心当底边。
     *
     *为什么按高度而不是宽度约束：格子是扁六边形（`tileWidth : tileHeight ≈ 147 : 96`），
     *建筑图是正方形。按宽度撑（147）会让图高 147，上下各溢出相邻格 25px；
     *按高度撑，建筑的视觉体量才和格子一致 —— 这也是等距视角下「一格一建筑」的正常读法。
     *
     *不复用 `fitBigMapSprite`：那个函数靠 `setScale`，而缩放的是节点自身 contentSize。
     *`PlotTemplate/Building` 的 Sprite 是 RAW 模式，设 `spriteFrame` 时引擎会把 contentSize
     *改成图片原始尺寸 ⇒ 换一张图（212 的新图 / 279 的旧兜底图）尺寸就漂，
     *表现为「建筑忽然变小、还偏出格子中心」。
     *
     *@returns 实际占高（调用方用它排状态文字 / 收取图标）
     */
    private fitPlotIcon(sprite: Sprite, frame: SpriteFrame | null, height: number, y: number): number {
        sprite.spriteFrame = frame;
        sprite.node.active = !!frame;
        if (!frame) return 0;
        //顺序要紧：先给 frame，再改 sizeMode/尺寸 —— RAW 的尺寸纠正发生在 frame setter 里。
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        const frameHeight = Math.max(1, frame.rect.height);
        const width = frame.rect.width * height / frameHeight;
        requireBigMapTransform(sprite.node).setContentSize(width, height);
        sprite.node.setScale(1, 1, 1);
        sprite.node.setPosition(0, y, 0);
        return height;
    }

    /** 屏幕坐标 → 格 id（ghost 与放置共用同一条换算，避免「看到的」和「放下去的」不是一格）。 */
    private hexAt(screen: Vec3): number {
        const local = this.contentTransform.convertToNodeSpaceAR(screen);
        return pickBigMapBasePlot(this.layout, local.x, local.y);
    }

    /**
     *摆放态用最近格吸附，而不是精确命中六边形。
     *
     *六边形之间天生有空隙，`pickBigMapBasePlot` 点偏一点就返回 -1：
     *玩家明明"点了那个格子"，界面却什么都没发生，也没提示 —— 就是那次
     *「我找了放置位置放置，但没发 CmdSlgBuildReqMsg」的现场。
     *放置是"选落点"，不需要像素级精度，吸到最近格更符合直觉（也是 SLG 的普遍做法）。
     */
    private nearestHex(screen: Vec3, tolerance: number): number {
        const local = this.contentTransform.convertToNodeSpaceAR(screen);
        return bigMapNearestPlot(this.layout, local.x, local.y, tolerance);
    }

    /** 摆放态取格：先精确命中，再按 `tileHeight * 1.1` 吸附（覆盖六边形之间的空隙）。 */
    private placingHexAt(screen: Vec3): number {
        const hit = this.hexAt(screen);
        return hit >= 0 ? hit : this.nearestHex(screen, this.layout.tileHeight * 1.1);
    }

    private moveGhostTo(point: Vec2): void {
        const hexId = this.placingHexAt(new Vec3(point.x, point.y, 0));
        if (hexId === this.ghostHexId) return;
        this.ghostHexId = hexId;
        this.refreshGhost();
    }

    /** 选中底光：一格暖金椭圆，压在建筑图下面。不选中时清空（不隐藏节点，省一次 active 切换）。 */
    private renderGlow(glow: Graphics, selected: boolean, width: number, height: number): void {
        glow.clear();
        if (!selected) return;
        glow.fillColor = BIGMAP_SKIN_COLORS.glowFill;
        glow.ellipse(0, -height * 0.08, width * 0.42, height * 0.30);
        glow.fill();
    }

    /**
     *建造进度条：底槽 + 已完成部分，横条画在建筑图底边下方 `PROGRESS_BAR_GAP` px。
     *
     *2026-12-08 用户口径：只在点下放置按钮后展示，位置固定在建筑模型下方 2px。
     *比原来的六边形进度环更好读 —— 环贴着格边，多格建筑放大后会被图盖掉半圈。
     */
    private renderProgressBar(
        bar: Graphics,
        cell: IBigMapPlotCellView,
        width: number,
        centerY: number,
    ): void {
        bar.clear();
        //用 `!(x > 0)` 而不是 `x <= 0`：老夹具 / 老存档里可能没有 `progress` 字段，
        //`undefined <= 0` 是 false，会一路画一条零宽条。
        if (!(cell.progress > 0)) return;
        const height = PROGRESS_BAR_HEIGHT;
        const left = -width / 2;
        const bottom = centerY - height / 2;
        const clamped = Math.max(0, Math.min(1, cell.progress));
        //底槽：让「还剩多少」有参照，否则半条进度看起来像满条。
        bar.fillColor = BIGMAP_SKIN_COLORS.ringUnder;
        bar.rect(left, bottom, width, height);
        bar.fill();
        //已完成部分：剩余不足 1 分钟转暖橙，提示「马上好」。
        bar.fillColor = cell.remainSeconds > 0 && cell.remainSeconds <= 60
            ? BIGMAP_SKIN_COLORS.ringUrgent : BIGMAP_SKIN_COLORS.ringDone;
        bar.rect(left, bottom, width * clamped, height);
        bar.fill();
    }

    /** 描一个六边格轮廓 —— 选中双环 / 放置候选共用同一条路径，避免两处各画一遍。 */
    private strokeHex(graphics: Graphics, width: number, height: number, color: Color, lineWidth: number): void {
        graphics.strokeColor = color;
        graphics.lineWidth = lineWidth;
        const corners = bigMapHexCorners(width, height);
        graphics.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < corners.length; i += 1) graphics.lineTo(corners[i].x, corners[i].y);
        graphics.close();
        graphics.stroke();
    }

    /** 页面布局按蓝湖稿把地皮整体左移/下移；遮罩仍留在浏览区边界。 */
    setMapOffset(x: number, y: number): void {
        this.mapOffsetX = x;
        this.mapOffsetY = y;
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
        for (const [hexId, slot] of this.slots) {
            const point = this.layout.points.get(hexId);
            if (!point) continue;
            const iconTop = slot.icon.node.position.y + requireBigMapTransform(slot.icon.node).height * Math.abs(slot.icon.node.scale.y) / 2;
            const margin = Math.max(200, iconTop + 100) * zoom;
            const visible = Math.abs(point.x * zoom + x + this.mapOffsetX) < this.currentWidth / 2 + margin
                && Math.abs(point.y * zoom + y + this.mapOffsetY) < this.currentHeight / 2 + margin;
            if (slot.root.active !== visible) slot.root.active = visible;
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
            //摆放态下从按下就开始预览，别等手指抬起来才看得见。
            if (this.pendingBuildingId !== 0) {
                this.moveGhostTo(event.getUILocation());
                return;
            }
            //非摆放态：起长按候选（内部判断是否命中可移动建筑、是否已在移建态）。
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
        //摆放态：单指在「选落点」，不是平移镜头 —— 否则手指一动地图跟着跑，ghost 永远对不准。
        //双指缩放仍然可用（上面那条 `touches.length >= 2` 分支）。
        if (this.pendingBuildingId !== 0) {
            this.moveGhostTo(current);
            return;
        }
        //长按已触发：单指在拖 ghost 跟手，不平移镜头。
        if (this.gesture === 'dragging') {
            this.moveGhostTo(current);
            return;
        }
        const previous = this.toViewport(this.dragStart);
        const local = this.toViewport(current);
        this.dragMoved += Math.hypot(current.x - this.dragStart.x, current.y - this.dragStart.y);
        //长按候选还在等：累计移动超过 12px 即仲裁为平移，收起长按（之后正常拖镜头）。
        if (this.gesture === 'press' && this.dragMoved > LONG_PRESS_MOVE_LIMIT) this.cancelPress();
        this.applyCamera({ ...this.camera, x: this.camera.x + local.x - previous.x, y: this.camera.y + local.y - previous.y });
        this.dragStart = current;
    }

    private hitSprite(sprite: Sprite, point: Vec3): boolean {
        if (!sprite.node.active || !sprite.spriteFrame) return false;
        const transform = requireBigMapTransform(sprite.node);
        const local = transform.convertToNodeSpaceAR(point);
        return local.x >= -transform.width * transform.anchorX && local.x <= transform.width * (1 - transform.anchorX)
            && local.y >= -transform.height * transform.anchorY && local.y <= transform.height * (1 - transform.anchorY);
    }

    private onTouchEnd(event: EventTouch): void {
        const point = event.getUILocation();
        const screen = new Vec3(point.x, point.y, 0);
        //摆放态：松手位置就是落点。拖动在这里是"选位置"，所以不受 12px 防误触阈值约束
        //（那个阈值是给"平移镜头 vs 点选"用的，摆放态本来就不平移）。
        if (this.pendingBuildingId !== 0 && !this.pinched) {
            this.onTouchCancel();
            const target = this.placingHexAt(screen);
            //吸附后仍为 -1 = 点在整张基地图外，明确不当作"放在这里"。
            if (target >= 0) this.tapPlot(target);
            return;
        }
        //长按拖拽态松手：落点合法才 requestMove，拖回原位/非法格不动作（等同取消）。
        if (this.gesture === 'dragging' && !this.pinched) {
            this.finishDragging(screen);
            this.onTouchCancel();
            return;
        }
        const canSelect = this.dragStart !== null && this.dragMoved <= 12 && !this.pinched;
        this.onTouchCancel();
        if (!canSelect) return;
        //从最上方建筑向下拾取，收取图标也走同一手势判定，避免拖动松手时误收取。
        for (let i = this.layout.paintOrder.length - 1; i >= 0; i -= 1) {
            const hexId = this.layout.paintOrder[i];
            const slot = this.slots.get(hexId);
            if (!slot || !slot.root.active) continue;
            if (this.hitSprite(slot.resource, screen)) {
                const cell = this.cells.find((item) => item.hexId === hexId);
                if (cell && cell.stored > 0) EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: BigMapIntent.Harvest, instanceId: cell.instanceId } });
                return;
            }
            if (this.hitSprite(slot.icon, screen) || this.hitSprite(slot.badge, screen)) {
                this.tapPlot(hexId);
                return;
            }
        }
        const hexId = this.hexAt(screen);
        if (hexId >= 0) {
            this.tapPlot(hexId);
            return;
        }
        //点到格子外 = 点空地：非模态建筑卡没有"点空白关闭"的天然时机，
        //这里补上 —— 否则选中态和卡片会一直挂着。摆放 / 搬移态不打断（那两手势还没结束）。
        if (this.selectedHexId >= 0 && this.pendingBuildingId === 0 && !this.moving) {
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: BigMapIntent.Clear } });
        }
    }

    private tapPlot(hexId: number): void {
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: BigMapIntent.PlotTap, hexId } });
    }

    private onTouchCancel(): void {
        this.dragStart = null;
        this.pinchDistance = 0;
        this.pinched = false;
        this.gesture = 'idle';
        this.pressInstanceId = 0;
        this.pressElapsed = 0;
        this.dragBuildingId = 0;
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
        this.slots.clear();
    }
}
