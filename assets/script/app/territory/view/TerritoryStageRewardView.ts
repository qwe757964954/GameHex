import { Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';
import {
    TERRITORY_STAGE_REWARD_ART_CANVAS_HEIGHT,
    TERRITORY_STAGE_REWARD_ART_CANVAS_WIDTH,
    TERRITORY_STAGE_REWARD_AURA_FPS,
    TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT,
    TERRITORY_STAGE_REWARD_LOCKED_ICON_OPACITY,
    TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON,
    territoryStageRewardColorOf,
    type ITerritoryStageRewardCell,
    type TerritoryStageRewardColor,
} from '../model/TerritoryStageReward';

/**
 * 关卡首通奖励展示（2026-12-18）：未通过关卡的空格上，地块之上叠「光效序列帧 + 资源图标」，
 * 两者相对地块居中、同画布 164×120 等比缩放到格面高度（90px ⇒ 123×90）。
 *
 * 通过（关卡结算新占格）时：静态节点撤掉，由 `TerritoryMapView` 调用现有飞行链路
 * （`playHeroRewardFlight`）把同一张图标从格心飞向底栏角色 icon。
 *
 * 2026-12-18：关卡**未解锁**时只把**奖励图标**的不透明度压到 50%（`TERRITORY_STAGE_REWARD_LOCKED_ICON_OPACITY`），
 * 光圈特效层不透明度不变；关卡激活后图标恢复 100%。
 */
export interface ITerritoryStageRewardArt {
    readonly auras: Readonly<Record<TerritoryStageRewardColor, readonly (SpriteFrame | null)[]>>;
    readonly icons: ReadonlyMap<string, SpriteFrame | null>;
}

export interface ITerritoryStageRewardAnchor {
    readonly x: number;
    readonly y: number;
}

/** 这一拍消失（关卡刚通过）的展示位；调用方拿 `frame` 起飞向角色的图标飞行。 */
export interface ITerritoryStageRewardDeparture {
    readonly cellId: number;
    readonly frame: SpriteFrame | null;
}

interface IStageRewardNode {
    readonly cellId: number;
    icon: string;
    color: TerritoryStageRewardColor;
    readonly root: Node;
    readonly aura: Sprite;
    readonly iconSprite: Sprite;
    /** 只挂在 `Icon` 节点上的不透明度：未解锁 50%，激活后 100%；光圈层不透明度不受影响。 */
    readonly iconOpacity: UIOpacity;
}

const DISPLAY_HEIGHT = HEX_GRID_FACE_HEIGHT;
const DISPLAY_SCALE = DISPLAY_HEIGHT / TERRITORY_STAGE_REWARD_ART_CANVAS_HEIGHT;
const DISPLAY_WIDTH = TERRITORY_STAGE_REWARD_ART_CANVAS_WIDTH * DISPLAY_SCALE;
const CHEST_DISPLAY_SIZE = 80 * DISPLAY_SCALE;
const EMPTY_AURAS: readonly (SpriteFrame | null)[] = [];

export class TerritoryStageRewardView {
    private layer: Node | null = null;
    private art: ITerritoryStageRewardArt | null = null;
    private readonly nodes = new Map<number, IStageRewardNode>();
    private clock = 0;
    private frameIndex = -1;

    constructor(
        private readonly parent: Node,
        private readonly insertAfter: Node | null,
    ) {}

    get hasCells(): boolean {
        return this.nodes.size > 0;
    }

    setArt(art: ITerritoryStageRewardArt | null | undefined): void {
        this.art = art ?? null;
        if (!this.art) this.clear();
    }

    /**
     * 全量对齐本帧该展示的格子（幂等）。
     *
     * @param cells 全部候选展示位（数据来自 `levelFirstPassReward.firstPassRewardShow`）。
     * @param points 格子布局基准点（`layout.points`，本类内部补 `HEX_GRID_CONTENT_LIFT`）。
     * @param canShow 这一格当前是否该显示（已露出且关卡未通过）。
     * @param passed 这一格是否已通过（用于区分「通过消失」与「云遮住 / 换章」）。
     * @param locked 这一格所属关卡是否**未解锁 / 未激活**（图标 50%，光圈不变；激活后 100%）。
     * @returns 本拍因**通过**而撤掉的展示位，调用方用它起播飞向角色的图标飞行。
     */
    sync(
        cells: readonly ITerritoryStageRewardCell[],
        points: ReadonlyMap<number, ITerritoryStageRewardAnchor>,
        canShow: (cellId: number) => boolean,
        passed: (cellId: number) => boolean,
        locked: (cellId: number) => boolean,
    ): readonly ITerritoryStageRewardDeparture[] {
        const art = this.art;
        if (!art || !this.parent || this.parent.isValid === false) {
            this.clear();
            return [];
        }
        const desired = new Map<number, {
            cell: ITerritoryStageRewardCell;
            point: ITerritoryStageRewardAnchor;
            locked: boolean;
        }>();
        for (const cell of cells) {
            if (!canShow(cell.cellId)) continue;
            const point = points.get(cell.cellId);
            if (!point) continue;
            desired.set(cell.cellId, { cell, point, locked: locked(cell.cellId) });
        }
        const departures: ITerritoryStageRewardDeparture[] = [];
        for (const [cellId, record] of Array.from(this.nodes.entries())) {
            if (desired.has(cellId)) continue;
            if (passed(cellId)) departures.push({ cellId, frame: record.iconSprite.spriteFrame });
            this.destroyRecord(cellId, record);
        }
        const frame = this.currentFrame();
        for (const [cellId, { cell, point, locked: isLocked }] of desired) {
            const existing = this.nodes.get(cellId);
            if (existing) {
                this.applyRecord(existing, cell, point, art, frame, isLocked);
                continue;
            }
            const created = this.createRecord(cell, point, art, frame, isLocked);
            if (created) this.nodes.set(cellId, created);
        }
        if (this.nodes.size === 0 && this.layer && this.layer.isValid !== false) this.layer.active = false;
        return departures;
    }

    /** 每帧推进光圈序列帧（12fps 循环，24 帧，纯按累计时间取帧，不建 tween）。 */
    step(dt: number): void {
        if (this.nodes.size === 0) return;
        const increment = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.clock += increment;
        const frame = this.currentFrame();
        if (frame === this.frameIndex) return;
        this.frameIndex = frame;
        const art = this.art;
        if (!art) return;
        for (const record of this.nodes.values()) {
            const frames = art.auras[record.color] ?? EMPTY_AURAS;
            const spriteFrame = frames[frame] ?? null;
            if (record.aura.spriteFrame !== spriteFrame) record.aura.spriteFrame = spriteFrame;
        }
    }

    /** 收起并销毁全部展示节点（换章 / 缺美术 / 页面销毁）。 */
    clear(): void {
        for (const [cellId, record] of Array.from(this.nodes.entries())) {
            this.destroyRecord(cellId, record);
        }
        this.frameIndex = -1;
    }

    private currentFrame(): number {
        const raw = Math.floor(this.clock * TERRITORY_STAGE_REWARD_AURA_FPS);
        return ((raw % TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT) + TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT)
            % TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT;
    }

    private ensureLayer(): Node | null {
        if (this.layer && this.layer.isValid !== false) return this.layer;
        const parent = this.parent;
        if (!parent || parent.isValid === false) return null;
        const layer = new Node('StageRewardLayer');
        layer.layer = parent.layer;
        layer.addComponent(UITransform).setContentSize(1, 1);
        const anchorIndex = this.insertAfter && this.insertAfter.isValid !== false
            ? this.insertAfter.getSiblingIndex()
            : -1;
        if (anchorIndex >= 0) parent.insertChild(layer, anchorIndex + 1);
        else parent.addChild(layer);
        this.layer = layer;
        return layer;
    }

    private createRecord(
        cell: ITerritoryStageRewardCell,
        point: ITerritoryStageRewardAnchor,
        art: ITerritoryStageRewardArt,
        frame: number,
        locked: boolean,
    ): IStageRewardNode | null {
        const layer = this.ensureLayer();
        if (!layer) return null;
        if (layer.layer !== this.parent.layer) layer.layer = this.parent.layer;
        if (!layer.active) layer.active = true;
        const root = new Node(`StageReward_${cell.cellId}`);
        root.layer = layer.layer;
        root.setParent(layer);
        root.addComponent(UITransform).setContentSize(DISPLAY_WIDTH, DISPLAY_HEIGHT);

        // 层级：地块（GridLayer）→ 光圈 → 资源图标。
        const auraNode = new Node('Aura');
        auraNode.layer = layer.layer;
        auraNode.setParent(root);
        auraNode.addComponent(UITransform).setContentSize(DISPLAY_WIDTH, DISPLAY_HEIGHT);
        const aura = auraNode.addComponent(Sprite);
        aura.trim = false;
        aura.sizeMode = Sprite.SizeMode.CUSTOM;
        aura.type = Sprite.Type.SIMPLE;

        const iconNode = new Node('Icon');
        iconNode.layer = layer.layer;
        iconNode.setParent(root);
        iconNode.addComponent(UITransform).setContentSize(DISPLAY_WIDTH, DISPLAY_HEIGHT);
        const iconSprite = iconNode.addComponent(Sprite);
        iconSprite.trim = false;
        iconSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        iconSprite.type = Sprite.Type.SIMPLE;

        // 不透明度只压图标本体：光圈层不挂 UIOpacity，保持 100% 不变。
        const iconOpacity = iconNode.addComponent(UIOpacity);
        const record: IStageRewardNode = {
            cellId: cell.cellId,
            icon: cell.icon,
            color: territoryStageRewardColorOf(cell.icon),
            root,
            aura,
            iconSprite,
            iconOpacity,
        };
        this.applyRecord(record, cell, point, art, frame, locked);
        return record;
    }

    private applyRecord(
        record: IStageRewardNode,
        cell: ITerritoryStageRewardCell,
        point: ITerritoryStageRewardAnchor,
        art: ITerritoryStageRewardArt,
        frame: number,
        locked: boolean,
    ): void {
        const root = record.root;
        if (root.isValid === false) return;
        const x = point.x;
        const y = point.y + HEX_GRID_CONTENT_LIFT;
        const pos = root.position;
        if (!pos || pos.x !== x || pos.y !== y || pos.z !== 0) root.setPosition(x, y, 0);
        record.icon = cell.icon;
        record.color = territoryStageRewardColorOf(cell.icon);
        const frames = art.auras[record.color] ?? EMPTY_AURAS;
        const auraFrame = frames[frame] ?? null;
        if (record.aura.spriteFrame !== auraFrame) record.aura.spriteFrame = auraFrame;
        const iconFrame = art.icons.get(cell.icon) ?? null;
        if (record.iconSprite.spriteFrame !== iconFrame) record.iconSprite.spriteFrame = iconFrame;
        // 随机装备宝箱（配置名 `公用_图标_紫宝箱01`）是方图（新美术裁透明边后 160×160），按同一缩放比显示为 60×60，不拉成 123×90。
        const iconSize = cell.icon === TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON
            ? CHEST_DISPLAY_SIZE : DISPLAY_WIDTH;
        const iconHeight = cell.icon === TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON
            ? CHEST_DISPLAY_SIZE : DISPLAY_HEIGHT;
        const iconTransform = record.iconSprite.node.getComponent(UITransform);
        if (iconTransform) {
            const size = iconTransform.contentSize;
            if (size.width !== iconSize) iconTransform.setContentSize(iconSize, iconHeight);
        }
        const targetOpacity = locked ? TERRITORY_STAGE_REWARD_LOCKED_ICON_OPACITY : 255;
        if (record.iconOpacity.opacity !== targetOpacity) record.iconOpacity.opacity = targetOpacity;
    }

    private destroyRecord(cellId: number, record: IStageRewardNode): void {
        this.nodes.delete(cellId);
        const root = record.root;
        if (root?.isValid !== false) root.destroy();
    }
}
