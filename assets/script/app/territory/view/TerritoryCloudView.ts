import { TerritoryCloudItemView } from './TerritoryCloudItemView';
import { TERRITORY_THEME_TOKENS } from './TerritoryTheme';
import {
    Color,
    Graphics,
    Mask,
    Node,
    Prefab,
    type SpriteFrame,
    UITransform,
    Vec3,
    instantiate,
} from 'cc';
import { HEX_GRID_CONTENT_LIFT } from '../../../core/hex/HexGridLayout';
import {
    TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y,
    TERRITORY_CLOUD_DOLLY_FADE_SECONDS,
    TERRITORY_CLOUD_FILL_FADE_SECONDS,
    TERRITORY_CLOUD_POCKET_SCALE,
    TERRITORY_CLOUD_SCALE,
    territoryCloudArtOffsetY,
    territoryCloudClearAction,
    territoryCloudDissolveFrame,
    territoryCloudDollyFadeDue,
    territoryCloudDollyTotalSeconds,
    territoryCloudDollyZoom,
    territoryCloudFillOpacity,
    territoryCloudFillWaveOpacity,
    territoryCloudFillWaveOrder,
    territoryCloudKeepOutPoints,
    territoryCloudSlots,
    type ITerritoryCloudCell,
    type ITerritoryCloudDissolveFrame,
    type ITerritoryCloudPoint,
    type ITerritoryCloudSlot, TerritoryCloudClearAction,
} from './TerritoryCloud';
import {
    TERRITORY_CLOUD_IDLE_COLUMN_WIDTH,
    TERRITORY_CLOUD_IDLE_RETRY_SECONDS,
    TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY,
    territoryCloudIdlePose,
    territoryCloudIdleTick,
    territoryCloudIdleWave,
    type ITerritoryCloudIdleSchedule,
    type ITerritoryCloudIdleWaveState,
} from '../model/TerritoryCloudIdle';
import { territoryMapContentShiftY } from '../model/TerritoryMapLayout';

/** 云层节点名（`attach` 建、插在格子层之后）。用例按这个名字核层级。 */
export const TERRITORY_CLOUD_LAYER_NODE = 'CloudLayer';
/** 挡云遮罩节点名（`CloudLayer` 的父节点）。 */
export const TERRITORY_CLOUD_KEEP_OUT_NODE = 'CloudKeepOut';
/** 消散层节点名（自带一张"排除自己"的挡云遮罩，压在遮罩之上、站点层之下）。 */
export const TERRITORY_CLOUD_DISSOLVE_NODE = 'CloudDissolveLayer';
/** 炸开层节点名（消散时那圈以地块为圆心向外扩散的环）。 */
const TERRITORY_CLOUD_BURST_NODE = 'CloudBurstLayer';
/** 「铺满背景」的虚拟云层（在 `CloudLayer` 之下、同一张挡云遮罩里）。 */
export const TERRITORY_CLOUD_FILL_NODE = 'CloudFillLayer';
/** 「被地块包围的云洞」顶层节点（挂在**页面根**、压在 UI 之上）。 */
export const TERRITORY_CLOUD_POCKET_NODE = 'TerritoryCloudPocket';
/** 云层静态根（`MainTerritoryMap.prefab` 的 `MapLayer` 下，排在价格层之前）。 */
export const TERRITORY_CLOUD_ROOT_NODE = 'TerritoryCloudRoot';
/** 静态节点池：所有云块 / 消散演员 / 炸开环散场后都收到这里（`active = false`）。 */
const TERRITORY_CLOUD_POOL_NODE = 'CloudPool';
/** 池上限：单章最多 ~430 朵云块 × 2 层 + 云洞 / 消散演员，640 足够，超出直接销毁。 */
const TERRITORY_CLOUD_POOL_MAX = 640;
/** 影子层节点名（`CloudKeepOut` 的第 0 个孩子）。 */
export const TERRITORY_CLOUD_SHADOW_NODE = 'CloudShadow';
/** 影子层里的「铺满层影子」子分组（与真实云层影子分开，各自可清空）。 */
const TERRITORY_CLOUD_FILL_SHADOW_NODE = 'CloudFillShadow';
/** 影子层里的「真实云层影子」子分组。 */
const TERRITORY_CLOUD_LAYER_SHADOW_NODE = 'CloudLayerShadow';
/** 炸开层里的影子子分组（环的影子，第 0 个孩子）。 */
const TERRITORY_CLOUD_BURST_SHADOW_NODE = 'CloudBurstShadow';

/** 注入的一套云美术。 */
export interface ITerritoryCloudFrames {
    readonly body: readonly SpriteFrame[];
    readonly shadow: readonly SpriteFrame[];
    readonly dissolveBody: readonly SpriteFrame[];
    readonly dissolveShadow: readonly SpriteFrame[];
    /** 「让位」变体的云体：下标 = `ITerritoryCloudSlot.variant`（0 = 完整云体）。可缺省。 */
    readonly blockBodies?: readonly SpriteFrame[];
    /** 「让位」变体的影子：与 {@link blockBodies} **同下标**。缺省则一律用 {@link shadow} 那张。 */
    readonly blockShadows?: readonly SpriteFrame[];
}

/** 取直接子节点（找不到 / 父无效 ⇒ `null`）。 */
function childOf(parent: Node | null, name: string): Node | null {
    if (!parent?.isValid) return null;
    return parent.getChildByName(name);
}

/** 两个集合是否完全一样（挡云区 / 云洞只在变化时重画 Graphics）。 */
function sameSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
    if (a.size !== b.size) return false;
    for (const value of a) {
        if (!b.has(value)) return false;
    }
    return true;
}

/** 取一档帧的第 1 张（空 / 全是 `null` ⇒ `null`）。待机只用 1 张，见类注释。 */
function firstFrame(frames: readonly SpriteFrame[] | undefined): SpriteFrame | null {
    for (const frame of frames ?? []) {
        if (frame) return frame;
    }
    return null;
}

/** 滤掉空帧、保留顺序（消散序列帧要按下标同步，不能留洞）。 */
function frameList(frames: readonly SpriteFrame[] | undefined): readonly SpriteFrame[] {
    const list: SpriteFrame[] = [];
    for (const frame of frames ?? []) {
        if (frame) list.push(frame);
    }
    return list;
}

/** 同 {@link frameList}，但保留空位（缺一张就用 `null` 占着）。 */
function frameSlots(frames: readonly SpriteFrame[] | undefined): readonly (SpriteFrame | null)[] {
    const list: (SpriteFrame | null)[] = [];
    for (const frame of frames ?? []) list.push(frame ?? null);
    return list;
}

/** 一朵正在消散的云（一次消散 = 一条轨道）。 */
interface ITerritoryCloudDissolveTrack {
    readonly body: TerritoryCloudItemView;
    readonly shadow: TerritoryCloudItemView | null;
    /** 炸开环的云体 / 影子（`null` = 没取到消散帧 ⇒ 不播环，只缩云）。 */
    readonly burst: TerritoryCloudItemView | null;
    readonly burstShadow: TerritoryCloudItemView | null;
    /** 起手位置（= 炸开环的圆心 x）。 */
    readonly baseX: number;
    readonly baseY: number;
    /** 地块中心 y（= 布局点 + 格面中心抬升）；炸开环的圆心，**不含**云体那张画布的偏移。 */
    readonly centerY: number;
    /** 这朵云的基础倍率：解锁区 = {@link TERRITORY_CLOUD_SCALE}；云洞 = 再乘 `POCKET_SCALE`。 */
    readonly baseScale: number;
    elapsed: number;
}

/** 章节地图的未解锁云表现层。 */
export class TerritoryCloudView {
    /** 云层静态根（prefab 里的 `TerritoryCloudRoot`；`null` = 还没 `bind`）。 */
    private root: Node | null = null;
    /** 云层（静止云；`CloudKeepOut` 的子节点）。 */
    private layer: Node | null = null;
    /** 影子层（`CloudKeepOut` 的第 0 个孩子 ⇒ **所有**影子在所有云体之下）。 */
    private shadowLayer: Node | null = null;
    /** 真实云层的影子子分组（住在 {@link shadowLayer} 里）。 */
    private shadowGroup: Node | null = null;
    /** 挡云遮罩节点（`CloudLayer` 的父节点）。 */
    private keepOut: Node | null = null;
    /** 挡云遮罩组件（反向 ⇒ 画到的地方**不显示**云）。 */
    private keepOutMask: Mask | null = null;
    /** 遮罩图形（`Mask` 在 GRAPHICS_STENCIL 下会用同一节点上的 `Graphics` 当模具）。 */
    private keepOutGraphics: Graphics | null = null;
    /** 消散层（自带遮罩：擦邻居、留自己那一格）。 */
    private dissolveLayer: Node | null = null;
    private dissolveShadowGroup: Node | null = null;
    private dissolveMask: Mask | null = null;
    private dissolveGraphics: Graphics | null = null;
    /** 炸开层（**不带遮罩**：环要能扩散到相邻地块上，见 {@link TERRITORY_CLOUD_BURST_NODE}）。 */
    private burstLayer: Node | null = null;
    /** 炸开层的影子分组（第 0 个孩子 ⇒ 环的影子恒在环之下）。 */
    private burstShadowGroup: Node | null = null;
    /** 上一版"正在消散的格"（只在变化时重画消散层的遮罩）。 */
    private readonly dissolveIds = new Set<number>();
    /** 正在批量处理（`sync` 一帧里解锁好几格 / `step` 一帧里散完好几朵）。 */
    private batching = false;
    /** 「铺满背景」的虚拟云层（`CloudKeepOut` 里影子层之后的那层 ⇒ 画在真实格云之下）。 */
    private fillLayer: Node | null = null;
    /** 铺满层的影子子分组（同样住在影子层里，排在真实云层影子之前）。 */
    private fillShadowGroup: Node | null = null;
    /** 已生成的铺满格点（尺寸 / 行列变了才重算）。 */
    private fillPoints: readonly ITerritoryCloudPoint[] = [];
    /** 铺满层的云体 / 影子（按当前 `slots` 顺序重建；与节点表同一批对象）。 */
    private readonly fillSprites: TerritoryCloudItemView[] = [];
    private readonly fillShadowSprites: TerritoryCloudItemView[] = [];
    /** 云块 item prefab（`TerritoryCloudItem.prefab`；挂 `TerritoryCloudItemView`）。 */
    private itemPrefab: Prefab | null = null;
    /** 池化后的演员（云块 / 消散云体 / 炸开环 / 影子共用一个池）。 */
    private readonly itemPool: TerritoryCloudItemView[] = [];
    /** 池节点：回收的演员先搬离绘制层再收起，保证各层 `children` 只含当前在画的节点。 */
    private poolRoot: Node | null = null;
    /** 当前云块：稳定 key（`column|row[#序号]`）→ 体 / 影。 */
    private readonly fillItems = new Map<string, { body: TerritoryCloudItemView; shadow: TerritoryCloudItemView | null }>();
    /** 上一帧云块的 key 顺序（判断节点身份有没有变，决定要不要重挂待机波）。 */
    private fillKeys: string[] = [];
    /** 没有 item prefab 时只提示一次（降级成"没有云"，不刷屏）。 */
    private itemWarned = false;
    /** 这一帧的云块（未解锁地块上方那层云 + 贴着地块的装饰云），与 {@link fillSprites} 同下标。 */
    private slots: readonly ITerritoryCloudSlot[] = [];
    /** 已解锁集合 / 地块集合变过 ⇒ 云块要重算 */
    private slotsDirty = true;
    /** 这一帧的云洞格（它们由页面顶层那层代班，云块不再补兜底云）。 */
    private slotPockets: readonly number[] = [];
    /** 铺满区的指纹（内容层尺寸 + 行列）；同指纹不重建那几百个节点。 */
    private fillKey = '';
    /** 铺满层退场的已用时（秒）；`< 0` = 没在退场。 */
    private fillFadeElapsed = -1;
    /** 每朵铺满雾的波次（`0` = 贴着地块、`1` = 最远），与 {@link fillSprites} 同下标。 */
    private fillWaveOrders: number[] = [];
    /** 本次退场用多长（秒）—— 两条档 */
    private fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
    /** 铺满层已经退完（此时 `active = false`，连绘制都省掉）。 */
    private fillDismissed = false;
    /** 静态云的待机波动：当前有几条波在跑。 */
    private idleSchedule: ITerritoryCloudIdleSchedule = TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY;
    /** 铺满层每朵云的基准 x（按 {@link fillSprites} 下标）。 */
    private idleXs: number[] = [];
    /** 「本章已通关 ⇒ 不管还有没有没激活的格，整片雾都要散」。 */
    private dismissForced = false;
    /** 「全解锁 ⇒ 镜头拉远看雾散」的已用时（秒）；`< 0` = 没在演。 */
    private dollyElapsed = -1;
    /** 「整张图刚好入画」的倍率（≤ 1，只缩不放）—— 页面/视图注入 */
    private dollyFitScale = 1;
    /** 「被地块包围的云洞」顶层节点（页面根的孩子、压在 UI 之上）。 */
    private pocketNode: Node | null = null;
    private pocketShadowGroup: Node | null = null;
    /** 当前云洞格（集合变了才重建那几朵云）。 */
    private pocketCells: ReadonlySet<number> = new Set<number>();
    private readonly pocketSprites: TerritoryCloudItemView[] = [];
    private readonly pocketShadowSprites: TerritoryCloudItemView[] = [];
    /** `setFillArea` 存下的行列（`setFillArea` 没调过时保持 0）。 */
    private fillRows = 0;
    private fillColumns = 0;
    /** `setFillArea` 存下的内容层尺寸（改已盖格时要拿它重算格点）。 */
    private fillWidth = 0;
    private fillHeight = 0;
    /** 历史字段：`setFillOccupied` 注入的"这些格配了内容"。 */
    private fillOccupied: ReadonlySet<number> = new Set<number>();
    /** `MapLayer`（`CloudKeepOut` 的父节点）—— 云洞层每帧对齐它的世界变换。 */
    private mapLayer: Node | null = null;
    /** 缓存 `mapLayer` 的 `UITransform`：只在换层时查一次，帧内不再 `getComponent`。*/
    private pocketMapNode: Node | null = null;
    private pocketMapTransform: UITransform | null = null;
    private readonly pocketOffsetScratch = new Vec3();
    private readonly pocketWorldScratch = new Vec3();
    private pocketAppliedShift = Number.NaN;
    private pocketWorldX = Number.NaN;
    private pocketWorldY = Number.NaN;
    private pocketWorldZ = Number.NaN;
    private pocketScaleX = Number.NaN;
    private pocketScaleY = Number.NaN;
    private pocketScaleZ = Number.NaN;
    /** 内容层偏移（= `TerritoryMapView.applyContentShift` 真正写进 `GridLayer` 的那个 y）。 */
    private contentShiftY = territoryMapContentShiftY();
    /** 最近一次 `sync` 的布局（消散层重画挡云区时要用格坐标）。 */
    private cells: readonly ITerritoryCloudCell[] = [];
    /** 「这一格已经激活」的探针（`sync` 每帧注入；`null` = 没人给 ⇒ 退回 `revealed` 口径）。 */
    private activatedProbe: ((cellId: number) => boolean) | null = null;

    /** 正在待机（静止）盖着的格。**上一帧**的状态，diff 出"刚被解锁"的就是靠它。 */
    private readonly shown = new Set<number>();
    /** 正在散：`cellId → 轨道`（起点 / 基础倍率 / 已用时）。 */
    private readonly dissolving = new Map<number, ITerritoryCloudDissolveTrack>();
    /** 待机云体帧（`cloud_body_0`；空 = 整条云表现静默关闭）。 */
    private idleFrame: SpriteFrame | null = null;
    /** 待机影子帧（`cloud_shadow_0`；`null` = 美术没给影子 ⇒ 只画云体，不报错）。 */
    private shadowFrame: SpriteFrame | null = null;
    /** 消散云体帧（`cloud_dissolve_body_0…1`）。 */
    private dissolveFrames: readonly SpriteFrame[] = [];
    /** 消散影子帧（`cloud_dissolve_shadow_0…1`），与 {@link dissolveFrames} **同 index 同步换帧**。 */
    private dissolveShadowFrames: readonly SpriteFrame[] = [];
    /** 「让位」变体的两套帧，同下标：`[n]` = `variant === n` 的云体 / 影子。 */
    private blockBodyFrames: readonly (SpriteFrame | null)[] = [];
    private blockShadowFrames: readonly (SpriteFrame | null)[] = [];
    /** 上一版挡云范围（只在它变化时才重画遮罩 —— 别每秒重画几百个多边形）。 */
    private readonly keepOutIds = new Set<number>();
    /** 整张格网**的格心坐标（地图视图注入 `input.layout.points`）。 */
    private keepOutPoints: ReadonlyMap<number, ITerritoryCloudPoint> | null = null;
    /** 写透明的复用容器（每帧 `new Color` 会在 update 里造垃圾）。 */
    private readonly tint = new Color(255, 255, 255, 255);
    /** 遮罩模具的填充色：**全透明**（模板只写 stencil，不写颜色）。 */
    private readonly keepOutFill = new Color(255, 255, 255, 0);
    /** 消散层遮罩的填充色：同样全透明。 */
    private readonly dissolveFill = new Color(255, 255, 255, 0);
    /** `forEachKeepOutCell` 的复用对象（每帧几百次调用，不造垃圾）。 */
    private readonly scratchKeepOutCell = { cellId: 0, x: 0, y: 0 };
    private readonly syncSeen = new Set<number>();

    /** 在格子层的父节点里建四层。 */
    /** 运行时兜底：prefab 被外部还原成旧版（没有 `TerritoryCloudRoot`）时 */
    createFallbackLayer(
        mapLayer: Node,
        page: Node | null,
        pocket: Node | null,
    ): { root: Node; pocket: Node | null } {
        // 根先建成 inactive：所有子层 / Mask / Graphics 装完再激活
        const root = this.createFallbackNode(TERRITORY_CLOUD_ROOT_NODE, mapLayer, false);
        const shadow = this.createFallbackNode(TERRITORY_CLOUD_SHADOW_NODE, root, true);
        this.createFallbackNode(TERRITORY_CLOUD_FILL_SHADOW_NODE, shadow, true);
        this.createFallbackNode(TERRITORY_CLOUD_LAYER_SHADOW_NODE, shadow, true);

        const keepOut = this.createFallbackNode(TERRITORY_CLOUD_KEEP_OUT_NODE, root, true);
        this.createFallbackNode(TERRITORY_CLOUD_LAYER_NODE, keepOut, true);
        this.setupFallbackMask(keepOut);

        this.createFallbackNode(TERRITORY_CLOUD_FILL_NODE, root, true);

        const burst = this.createFallbackNode(TERRITORY_CLOUD_BURST_NODE, root, true);
        this.createFallbackNode(TERRITORY_CLOUD_BURST_SHADOW_NODE, burst, true);

        const dissolve = this.createFallbackNode(TERRITORY_CLOUD_DISSOLVE_NODE, root, true);
        this.createFallbackNode(TERRITORY_CLOUD_SHADOW_NODE, dissolve, true);
        this.setupFallbackMask(dissolve);

        const pool = this.createFallbackNode(TERRITORY_CLOUD_POOL_NODE, root, true);
        pool.active = false;

        // 与 prefab 同层序：压在建筑层之上、价格层之下。
        const icons = mapLayer.getChildByName('StationIconLayer');
        if (icons) root.setSiblingIndex(icons.getSiblingIndex() + 1);

        let pocketNode = pocket?.isValid ? pocket : null;
        if (!pocketNode && page?.isValid) {
            pocketNode = this.createFallbackNode(TERRITORY_CLOUD_POCKET_NODE, page, false);
            this.createFallbackNode(TERRITORY_CLOUD_SHADOW_NODE, pocketNode, true);
            pocketNode.setSiblingIndex(page.children.length - 1);
        }

        root.active = true;
        if (pocketNode) pocketNode.active = true;
        return { root, pocket: pocketNode };
    }

    private createFallbackNode(name: string, parent: Node, active: boolean): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        node.active = active;
        node.addComponent(UITransform);
        node.setParent(parent);
        return node;
    }

    private setupFallbackMask(node: Node): void {
        const mask = node.addComponent(Mask);
        // 组件还没 onLoad 时不能走 `inverted` / `type` 的 setter
        Reflect.set(mask, '_type', Mask.Type.GRAPHICS_STENCIL);
        Reflect.set(mask, '_inverted', true);
        mask.enabled = false;
        const graphics = node.addComponent(Graphics);
        graphics.fillColor = TERRITORY_THEME_TOKENS.maskClear;
    }

    bind(root: Node, pocket: Node | null, itemPrefab: Prefab | null): void {
        if (!root?.isValid) return;
        if (this.root === root && this.keepOut?.isValid) {
            this.itemPrefab = itemPrefab ?? this.itemPrefab;
            return;
        }
        this.root = root;
        this.itemPrefab = itemPrefab ?? this.itemPrefab;
        this.mapLayer = root.parent;
        this.resetPocketTransformCache();

        this.shadowLayer = childOf(root, TERRITORY_CLOUD_SHADOW_NODE);
        this.fillShadowGroup = childOf(this.shadowLayer, TERRITORY_CLOUD_FILL_SHADOW_NODE);
        this.shadowGroup = childOf(this.shadowLayer, TERRITORY_CLOUD_LAYER_SHADOW_NODE);

        this.keepOut = childOf(root, TERRITORY_CLOUD_KEEP_OUT_NODE);
        this.layer = childOf(this.keepOut, TERRITORY_CLOUD_LAYER_NODE);
        ({ mask: this.keepOutMask, graphics: this.keepOutGraphics } = this.bindStencilMask(this.keepOut, this.keepOutFill));

        this.fillLayer = childOf(root, TERRITORY_CLOUD_FILL_NODE);

        this.burstLayer = childOf(root, TERRITORY_CLOUD_BURST_NODE);
        this.burstShadowGroup = childOf(this.burstLayer, TERRITORY_CLOUD_BURST_SHADOW_NODE);

        this.dissolveLayer = childOf(root, TERRITORY_CLOUD_DISSOLVE_NODE);
        this.dissolveShadowGroup = childOf(this.dissolveLayer, TERRITORY_CLOUD_SHADOW_NODE);
        ({ mask: this.dissolveMask, graphics: this.dissolveGraphics } = this.bindStencilMask(this.dissolveLayer, this.dissolveFill));

        this.poolRoot = childOf(root, TERRITORY_CLOUD_POOL_NODE);
        if (this.poolRoot?.active) this.poolRoot.active = false;

        this.pocketNode = pocket?.isValid ? pocket : null;
        this.pocketShadowGroup = childOf(this.pocketNode, TERRITORY_CLOUD_SHADOW_NODE);
        this.resetPocketTransformCache();
        // 美术 / 铺法可能先于 bind 到达（换页复用视图对象）⇒ 绑好后补一次差量同步。
        if (this.slots.length) this.reconcileFill();
    }

    private bindStencilMask(
        layer: Node | null,
        fillColor: Color,
    ): { mask: Mask | null; graphics: Graphics | null } {
        if (!layer) return { mask: null, graphics: null };
        const mask = layer.getComponent(Mask) ?? layer.addComponent(Mask);
        const graphics = layer.getComponent(Graphics) ?? layer.addComponent(Graphics);
        if (mask.type !== Mask.Type.GRAPHICS_STENCIL) mask.type = Mask.Type.GRAPHICS_STENCIL;
        mask.enabled = false;
        graphics.fillColor = fillColor;
        return { mask, graphics };
    }

    private resetPocketTransformCache(): void {
        this.pocketMapNode = null;
        this.pocketMapTransform = null;
        this.pocketAppliedShift = Number.NaN;
        this.pocketWorldX = Number.NaN;
        this.pocketWorldY = Number.NaN;
        this.pocketWorldZ = Number.NaN;
        this.pocketScaleX = Number.NaN;
        this.pocketScaleY = Number.NaN;
        this.pocketScaleZ = Number.NaN;
    }

    /** 注入美术（云体 / 影子是两套图，见 {@link ITerritoryCloudFrames}）。 */
    setFrames(frames: ITerritoryCloudFrames): void {
        this.idleFrame = firstFrame(frames?.body);
        this.shadowFrame = firstFrame(frames?.shadow);
        this.dissolveFrames = frameList(frames?.dissolveBody);
        this.dissolveShadowFrames = frameList(frames?.dissolveShadow);
        this.blockBodyFrames = frameSlots(frames?.blockBodies);
        this.blockShadowFrames = frameSlots(frames?.blockShadows);
        this.rebindSprites(this.pocketSprites, this.idleFrame);
        this.rebindSprites(this.pocketShadowSprites, this.shadowFrame);
        if (!this.idleFrame) {
            this.reset();
            return;
        }
        // 云块按当前 `slots` 重贴帧（差量：只改帧 / 位置，不重建节点，正在播的波次与淡出不丢）。
        this.reconcileFill();
    }

    /** 注入整张格网的格心坐标（`renderMap` 每帧都调，同一份 `layout.points` 直接早退）。 */
    setKeepOutPoints(points: ReadonlyMap<number, ITerritoryCloudPoint> | null): void {
        if (this.keepOutPoints === points) return;
        this.keepOutPoints = points;
        this.rebuildKeepOut();
        // 换了布局 ⇒ 地块格心也整批换了（`cloudCells` 由 `layout.points` 派生）⇒ 云块必须重铺。
        this.slotsDirty = true;
        // 消散层那张「擦邻居」的遮罩也吃同一套格心 ⇒ 判等缓存一并作废，逼它重画。
        this.dissolveIds.clear();
        this.syncDissolveKeepOut();
    }

    /** 遍历「已揭示、且拿得到格心」的格 —— 挡云区与消散层遮罩共用这一份。 */
    private forEachKeepOutCell(visit: (cell: ITerritoryCloudCell) => void): void {
        const source = this.keepOutPoints;
        if (source) {
            const scratch = this.scratchKeepOutCell;
            for (const cellId of this.keepOutIds) {
                const point = source.get(cellId);
                if (!point) continue;
                scratch.cellId = cellId;
                scratch.x = point.x;
                scratch.y = point.y;
                visit(scratch);
            }
            return;
        }
        for (const cell of this.cells) {
            if (!this.keepOutIds.has(cell.cellId)) continue;
            visit(cell);
        }
    }

    /** 铺满整块背景所需的矩形与行列（`renderMap` 每次都会调，同指纹直接返回）。 */
    setFillArea(width: number, height: number, rows: number, columns: number): void {
        const key = `${rows}|${columns}|${Math.round(width)}|${Math.round(height)}`;
        this.fillRows = rows > 0 ? rows : 0;
        this.fillColumns = columns > 0 ? columns : 0;
        this.fillWidth = width > 0 ? width : 0;
        this.fillHeight = height > 0 ? height : 0;
        if (key === this.fillKey) return;
        this.fillKey = key;
        this.rebuildFillPoints();
    }

    /** 历史入口：登记"这些格配了内容"（原本用来让铺满层跳过它们）。 */
    setFillOccupied(cellIds: readonly number[]): void {
        const next = new Set<number>(cellIds ?? []);
        if (sameSet(next, this.fillOccupied)) return;
        this.fillOccupied = next;
    }

    /** 重算云块并重建节点。 */
    private rebuildFillPoints(): void {
        const next = territoryCloudSlots(
            this.slotAnchors(), this.keepOutIds, TERRITORY_CLOUD_SCALE, this.slotPockets,
            // 全量格网：预告 footprint 的格画成地块却不在 `cloudCells` 里，云照样盖得到它们
            this.keepOutPoints);
        // 全图激活那一帧：新铺法是 0 朵（都解锁了，没有东西可盖），但"雾散"这段演出
        if (next.length === 0 && this.slots.length > 0 && !this.fillDismissed
            && (this.dollyElapsed >= 0 || this.fillFadeElapsed >= 0)) return;
        this.slots = next;
        // `fillPoints` 与 `fillSprites` 必须**同下标**（`prepareFillWave` 靠它算"离地块多远"）。
        this.fillPoints = this.slots.map(slot => ({ x: slot.x, y: slot.y }));
        this.reconcileFill();
    }

    /** 云块铺法的锚点 = 地块（`cloudCells`）格心。 */
    private slotAnchors(): Map<number, ITerritoryCloudPoint> {
        const map = new Map<number, ITerritoryCloudPoint>();
        for (const cell of this.cells) {
            if (!Number.isFinite(cell.x) || !Number.isFinite(cell.y)) continue;
            map.set(cell.cellId, { x: cell.x, y: cell.y });
        }
        return map;
    }

    get layerNode(): Node | null {
        return this.layer?.isValid ? this.layer : null;
    }

    /** 云层的影子子分组（用例核"影子在云体之下"用）。 */
    get shadowGroupNode(): Node | null {
        return this.shadowGroup?.isValid ? this.shadowGroup : null;
    }

    /** 影子层本体（`CloudKeepOut` 的第 0 个孩子；用例核"跨层也压不住云"用）。 */
    get shadowLayerNode(): Node | null {
        return this.shadowLayer?.isValid ? this.shadowLayer : null;
    }

    /** 云块层本体（`CloudFillLayer`；2026-11-27 第三轮起**不在** `CloudKeepOut` 里）。 */
    get fillLayerNode(): Node | null {
        return this.fillLayer?.isValid ? this.fillLayer : null;
    }

    /** 铺满层的影子子分组（用例核"两层影子都住在影子层里"用）。 */
    get fillShadowGroupNode(): Node | null {
        return this.fillShadowGroup?.isValid ? this.fillShadowGroup : null;
    }

    /** 挡云遮罩节点（用例核层级用）。 */
    get keepOutNode(): Node | null {
        return this.keepOut?.isValid ? this.keepOut : null;
    }

    /** 消散层节点（用例核层级用）。 */
    get dissolveLayerNode(): Node | null {
        return this.dissolveLayer?.isValid ? this.dissolveLayer : null;
    }

    /** 炸开层节点（用例核"不挂遮罩 / 排在消散层之后"用）。 */
    get burstLayerNode(): Node | null {
        return this.burstLayer?.isValid ? this.burstLayer : null;
    }

    /** 正在盖着的云数（调试 / 用例用）。 */
    get cloudCount(): number {
        return this.shown.size;
    }

    /** 正在消散的云数（调试 / 用例用）。 */
    get dissolvingCount(): number {
        return this.dissolving.size;
    }
    /** 铺满背景用的虚拟云数（真实格之外的那些；用例用）。 */
    get fillCloudCount(): number {
        return this.fillSprites.length;
    }

    /** 铺满层的影子数（为 0 说明美术没给 `cloud_shadow_0`；用例用）。 */
    get fillShadowCount(): number {
        return this.fillShadowSprites.length;
    }

    /** 当前云洞格数（没有被包围的小洞时为 0；用例用）。 */
    get pocketCount(): number {
        return this.pocketCells.size;
    }

    /** 云洞层的节点（用例核层级 / 缩放用）。 */
    get pocketLayerNode(): Node | null {
        return this.pocketNode?.isValid ? this.pocketNode : null;
    }

    /** 铺满层是否在展示（全地图解锁并**淡完**后为 `false`；淡出过程中仍为 `true`）。 */
    get fillVisible(): boolean {
        return this.fillLayer?.isValid === true && this.fillLayer.active;
    }

    /** 铺满层的不透明度（0~1；退场时间轴的**名义**读数，用例用）。 */
    get fillOpacityValue(): number {
        return territoryCloudFillOpacity(
            this.fillFadeElapsed < 0 ? 0 : this.fillFadeElapsed,
            this.fillFadeSeconds,
        );
    }

    /** 编出波次的雾有多少朵（`0` = 编不出波、整层一条曲线；用例用）。 */
    get fillWaveCount(): number {
        return this.fillWaveOrders.length;
    }

    /** 本次退场用的时长（秒）—— 0.5（默认）或 2（走镜头散场）。用例用。 */
    get fillFadeDuration(): number {
        return this.fillFadeSeconds;
    }

    /** 「全解锁镜头散场」是否在演 —— 地图视图据此起 / 停镜头基准与输入锁。 */
    get dollyActive(): boolean {
        return this.dollyElapsed >= 0;
    }

    /** 整章云散是否还在演（镜头拉远 + 铺满层逐朵淡出，见 {@link startDismiss}）。 */
    get dismissing(): boolean {
        if (this.dollyElapsed >= 0) return true;
        return this.fillFadeElapsed >= 0 && !this.fillDismissed;
    }

    /** 本章通关状态。按每帧重算结果写入，不能只执行一次动作。 */
    setChapterCleared(cleared: boolean, animate: boolean): void {
        if (!cleared) {
            this.dismissForced = false;
            return;
        }
        this.dismissForced = true;
        if (!this.idleFrame) return;
        const action = territoryCloudClearAction(
            cleared,
            animate,
            this.fillDismissed || this.fillFadeElapsed >= 0 || this.dollyElapsed >= 0,
        );
        if (action === TerritoryCloudClearAction.Animate) this.startDismiss();
        else if (action === TerritoryCloudClearAction.Instant) this.dismissFillNow();
    }

    /** 把铺满层直接收掉（不演散场）—— 「进这一章的时候它本来就该是散开的」那一路。 */
    private dismissFillNow(): void {
        this.dollyElapsed = -1;
        this.fillFadeElapsed = -1;
        this.fillDismissed = true;
        this.applyFillActive();
    }

    /** 镜头「拉远程度」：0 = 初始高度、1 = 整张图入画。 */
    get dollyZoom(): number {
        return this.dollyElapsed >= 0 ? territoryCloudDollyZoom(this.dollyElapsed) : 0;
    }

    /** 本次散场用的「整张图入画」倍率（≤ 1）；`1` = 没有余量、不演镜头。 */
    get dollyScale(): number {
        return this.dollyFitScale;
    }

    /** 注入「整张图刚好入画」的倍率（页面按视口与包围盒算好，`territoryCloudDollyFitScale`）。 */
    setDollyFitScale(scale: number): void {
        if (this.dollyElapsed >= 0) return;
        const value = Number.isFinite(scale) && scale > 0 ? scale : 1;
        this.dollyFitScale = Math.min(1, value);
    }

    /** 按「这一帧露出哪些格」同步云与挡云区。幂等，可每帧调。 */
    sync(
        cells: readonly ITerritoryCloudCell[],
        revealed: ReadonlySet<number>,
        pockets: readonly number[] = [],
        isActivated?: (cellId: number) => boolean,
        isInitialCellSync = false,
    ): void {
        if (!this.layer?.isValid) return;
        this.cells = cells;
        this.activatedProbe = isActivated ?? null;
        // 云块铺法的锚点就是这批地块 ⇒ 换了地块（换章 / 换图）必须重铺。
        this.slotPockets = pockets;
        if (!this.idleFrame) {
            this.reset();
            return;
        }
        // 全地图解锁 ⇒ 整片云收工「只有全地图解锁后才展示」。
        if (this.dismissForced || this.isMapCleared(revealed)) {
            // 幂等：已经在淡的那一遍不会被后面的 `sync` 重置（`renderMap` 会反复调）。
            if (!this.fillDismissed && this.fillFadeElapsed < 0 && this.dollyElapsed < 0) {
                this.startDismiss();
            }
        } else if (this.fillDismissed || this.fillFadeElapsed >= 0 || this.dollyElapsed >= 0) {
            // 回退（撤销解锁 / 服务端快照改口径）：与消散的 `cancelDissolve` 同态度
            this.fillFadeElapsed = -1;
            this.fillDismissed = false;
            this.dollyElapsed = -1;
            this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
            // 真的回退了（撤销解锁 / 快照改口径）⇒ 连"强制散"的意图一起撤，雾该回来就回来。
            this.dismissForced = false;
            this.writeFillOpacity(1);
        }
        this.applyFillActive();
        // 挡云区排在逐格之前：这一帧刚解锁的格子也要立刻进入"云不许碰"的范围。
        this.syncKeepOut(revealed);
        // 云块重建必须排在 `syncKeepOut` 之后（它要读这一帧最新的已解锁集合）。
        if (this.slotsDirty) {
            this.slotsDirty = false;
            this.rebuildFillPoints();
        }
        // 云洞**也要在逐格之前**：洞格解锁时它那朵得原地转成"消散"，而不是跟着洞一起被瞬间销毁。
        this.syncPocket(cells, pockets, revealed, isInitialCellSync);

        // 这一帧可能一口气解锁/回退好几格：消散层遮罩只在批末重建一次。
        this.batching = true;
        this.syncSeen.clear();
        const seen = this.syncSeen;
        for (const cell of cells) {
            const cellId = cell.cellId;
            seen.add(cellId);
            if (!revealed.has(cellId)) {
                // 回退（撤销解锁 / 快照改口径）：这一格又没露出来 ⇒ 取消消散、重新记成"盖着"。
                this.cancelDissolve(cellId);
                this.shown.add(cellId);
                continue;
            }
            // 已经在散的那朵：让它自己播完，别在这里收（否则最后一帧看不见"散"）。
            if (this.dissolving.has(cellId)) continue;
            // 首帧就是已解锁 / 早就露出来 ⇒ 没有"原来盖着"这回事，不补播消散。
            if (!this.shown.has(cellId)) continue;
            this.shown.delete(cellId);
            if (isInitialCellSync) continue;
            this.startDissolve(cellId, cell);
        }
        // 布局里没有的格（换章后旧图残留）⇒ 取消轨道、清掉"盖着"记录。
        for (const cellId of this.shown) {
            if (!seen.has(cellId)) this.shown.delete(cellId);
        }
        for (const cellId of this.dissolving.keys()) {
            if (!seen.has(cellId)) this.cancelDissolve(cellId);
        }
        this.batching = false;
        // 消散集合可能刚变过（回退 / 回收）⇒ 让消散层的挡云区跟上。
        this.syncDissolveKeepOut();
    }

    /** 判断全图内容格是否都已激活，决定铺满层是否收掉。 */
    private isMapCleared(revealed: ReadonlySet<number>): boolean {
        if (this.cells.length === 0) return false;
        const probe = this.activatedProbe;
        if (!probe) {
            // 没人给探针（老的调用点 / 用例）⇒ 退回 `revealed` 口径。
            for (const cell of this.cells) {
                if (!revealed.has(cell.cellId)) return false;
            }
            return true;
        }
        for (const cell of this.cells) {
            if (!probe(cell.cellId)) return false;
        }
        return true;
    }

    /** 开场：全图打通的这一帧。 */
    private startDismiss(): void {
        if (this.dollyFitScale < 1) {
            this.dollyElapsed = 0;
            return;
        }
        this.beginFillFade(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    }

    /** 起跑一条铺满层退场时间轴（唯一入口：默认档与演出档都从这里进）。 */
    private beginFillFade(seconds: number): void {
        this.fillFadeSeconds = Number.isFinite(seconds) && seconds > 0
            ? seconds
            : TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.fillFadeElapsed = 0;
        this.prepareFillWave();
    }

    /** 铺满层的 `active` —— 唯一的写入口（退场收尾 / 回退复原 / 重建都走它）。 */
    private applyFillActive(): void {
        const show = !this.fillDismissed && this.fillSprites.length > 0;
        if (this.fillLayer?.isValid && this.fillLayer.active !== show) this.fillLayer.active = show;
        if (this.fillShadowGroup?.isValid && this.fillShadowGroup.active !== show) {
            this.fillShadowGroup.active = show;
        }
    }

    /** 按「这一朵到最近地块的距离」编出每朵的波次（写进 {@link fillWaveOrders}）。 */
    private prepareFillWave(): void {
        const count = this.fillSprites.length;
        if (this.fillWaveOrders.length === count) return;
        this.fillWaveOrders = [];
        if (count <= 0 || this.cells.length === 0) return;
        const points = this.fillPoints;
        const distances: number[] = [];
        let maxDistance = 0;
        for (let index = 0; index < count; index += 1) {
            const point = points[index];
            let nearest = Number.POSITIVE_INFINITY;
            if (point) {
                for (const cell of this.cells) {
                    const dx = cell.x - point.x;
                    const dy = cell.y - point.y;
                    const distance = dx * dx + dy * dy;
                    if (distance < nearest) nearest = distance;
                }
                nearest = Math.sqrt(nearest);
            }
            // 拿不到格点（`fillPoints` 与 `fillSprites` 不同步）⇒ 当它贴着地块，按近端速度淡。
            if (!Number.isFinite(nearest)) nearest = 0;
            distances.push(nearest);
            if (nearest > maxDistance) maxDistance = nearest;
        }
        if (!(maxDistance > 0)) return;
        const waveOrders: number[] = [];
        for (let i = 0; i < distances.length; i++) {
            waveOrders.push(territoryCloudFillWaveOrder(distances[i], maxDistance));
        }
        this.fillWaveOrders = waveOrders;
    }

    /** 写铺满层的整层不透明度（`0~1` → `Sprite.color.a` 的 `0~255`） */
    private writeFillOpacity(value: number): void {
        for (const item of this.fillSprites) item.setAlpha(value, this.tint);
        for (const item of this.fillShadowSprites) item.setAlpha(value, this.tint);
    }

    /** 逐朵写不透明度（时间轴上的一帧）—— 每朵按自己的窗口算，见 */
    private applyFillWave(elapsed: number): void {
        const sprites = this.fillSprites;
        const orders = this.fillWaveOrders;
        if (orders.length !== sprites.length) {
            this.writeFillOpacity(territoryCloudFillOpacity(elapsed, this.fillFadeSeconds));
            return;
        }
        const shadows = this.fillShadowSprites;
        for (let index = 0; index < sprites.length; index += 1) {
            const value = territoryCloudFillWaveOpacity(elapsed, orders[index], this.fillFadeSeconds);
            sprites[index].setAlpha(value, this.tint);
            shadows[index]?.setAlpha(value, this.tint);
        }
    }

    /** 推进铺满层的退场时间轴（在 `step` 里每帧调）。 */
    private stepFillFade(delta: number): void {
        if (this.fillFadeElapsed < 0 || this.fillDismissed) return;
        this.fillFadeElapsed += delta;
        // 收工只看整条时长：最慢那一朵的窗口右端正好等于它（见 wave 窗口的推导）
        if (this.fillFadeElapsed < this.fillFadeSeconds) {
            this.applyFillWave(this.fillFadeElapsed);
            return;
        }
        // 淡完了才真的把节点收起来（`active = false`）—— 早一帧都会"啪"一下没。
        this.fillFadeElapsed = -1;
        this.fillDismissed = true;
        this.writeFillOpacity(0);
        this.applyFillActive();
    }

    // ── 待机波动（铺满层的"常驻呼吸"） ──

    /** 推进「静态云待机波动」（在 `step` 里每帧调，排在铺满层退场之后）。 */
    private stepCloudIdle(delta: number): void {
        if (this.fillDismissed || this.fillFadeElapsed >= 0 || !this.layer?.isValid) {
            if (this.idleSchedule.waves.length) this.resetIdle();
            return;
        }
        if (!this.fillSprites.length) return;
        // 兜底：还没走过 `rebindIdleWave`（例如极端时序下先 step 后 rebuild）时补一次基准。
        if (this.idleXs.length !== this.slots.length) {
            this.idleXs = this.slots.map((slot) => slot.x);
        }
        const result = territoryCloudIdleTick(this.idleSchedule, this.idleXs, delta);
        this.idleSchedule = result.schedule;
        // 收工的波先把坐标 / 缩放批回基准位，再统一摆新姿态 —— 顺序反了会有一帧"归位前被覆盖"。
        for (const wave of result.finished) this.endIdleWave(wave);
        this.applyIdlePose();
    }

    /** 把这一波此刻的姿态写进节点。 */
    private applyIdlePose(): void {
        const sprites = this.fillSprites;
        const shadows = this.fillShadowSprites;
        const slots = this.slots;
        for (const wave of this.idleSchedule.waves) {
            const elapsed = wave.elapsed;
            for (let order = 0; order < wave.units.length; order += 1) {
                const unit = wave.units[order];
                const index = unit.index;
                const body = sprites[index];
                const slot = slots[index];
                if (!body?.node?.isValid || !slot) continue;
                // 下限逐朵传：整片缩成同一个数会读成"整体在缩放"，各朵差一点点才像每朵自己在呼吸。
                const pose = territoryCloudIdlePose(elapsed, unit.startAt, unit.scaleMin);
                if (!pose.started) continue;
                if (pose.done && wave.done[order]) continue;
                if (pose.done) wave.done[order] = true;
                const x = slot.x + pose.x;
                const scale = TERRITORY_CLOUD_SCALE * pose.scale;
                body.setPosition(x, slot.y);
                body.setUniformScale(scale, TERRITORY_CLOUD_SCALE);
                const shadow = shadows[index];
                if (shadow?.node?.isValid) {
                    shadow.setPosition(x, slot.y);
                    shadow.setUniformScale(scale, TERRITORY_CLOUD_SCALE);
                }
            }
        }
    }

    /** 收一波：动过的云批量批回基准位。 */
    private endIdleWave(wave: ITerritoryCloudIdleWaveState): void {
        const sprites = this.fillSprites;
        const shadows = this.fillShadowSprites;
        const slots = this.slots;
        for (const unit of wave.units) {
            const index = unit.index;
            const slot = slots[index];
            if (!slot) continue;
            const body = sprites[index];
            if (body?.node?.isValid) {
                body.setPosition(slot.x, slot.y);
                body.setUniformScale(TERRITORY_CLOUD_SCALE, TERRITORY_CLOUD_SCALE);
            }
            const shadow = shadows[index];
            if (shadow?.node?.isValid) {
                shadow.setPosition(slot.x, slot.y);
                shadow.setUniformScale(TERRITORY_CLOUD_SCALE, TERRITORY_CLOUD_SCALE);
            }
        }
    }

    /** 铺满层换了节点（解锁一格的代价就是几百个节点全重建）⇒ 把在跑的波按新下标重挂。 */
    private rebindIdleWave(): void {
        this.idleXs = this.slots.map((slot) => slot.x);
        const previous = this.idleSchedule.waves;
        if (!previous.length) {
            this.idleSchedule = {
                waves: [],
                round: this.idleSchedule.round,
                retryAfter: this.idleSchedule.retryAfter,
            };
            return;
        }
        const waves: ITerritoryCloudIdleWaveState[] = [];
        const taken = new Set<number>();
        for (const old of previous) {
            const wave = territoryCloudIdleWave(this.idleXs, old.round, TERRITORY_CLOUD_IDLE_COLUMN_WIDTH, taken);
            if (!wave.units.length || !(wave.seconds > 0)) continue;
            for (const unit of wave.units) taken.add(unit.index);
            waves.push({
                round: old.round,
                units: wave.units,
                seconds: wave.seconds,
                elapsed: old.elapsed,
                done: new Array(wave.units.length).fill(false),
            });
        }
        this.idleSchedule = {
            waves,
            round: this.idleSchedule.round,
            retryAfter: waves.length ? this.idleSchedule.retryAfter : TERRITORY_CLOUD_IDLE_RETRY_SECONDS,
        };
        this.applyIdlePose();
    }

    /** 铺满层整个作废（换章 / 收起）⇒ 波次档期一起清掉；下一个 `step` 立刻起新的一波。 */
    private resetIdle(): void {
        this.idleSchedule = { waves: [], round: this.idleSchedule.round, retryAfter: 0 };
        this.idleXs = [];
    }

    /** 推进「全解锁镜头散场」的时钟（在 `step` 里每帧调）。 */
    private stepDolly(delta: number): void {
        if (this.dollyElapsed < 0) return;
        this.dollyElapsed += delta;
        if (this.fillFadeElapsed < 0 && !this.fillDismissed
            && territoryCloudDollyFadeDue(this.dollyElapsed)) {
            // 拉远到位才起淡：起早了玩家还没看清全图，雾就淡掉一半。
            this.beginFillFade(TERRITORY_CLOUD_DOLLY_FADE_SECONDS);
        }
        if (this.dollyElapsed >= territoryCloudDollyTotalSeconds()) this.dollyElapsed = -1;
    }

    /** 每帧推进：镜头散场 + 铺满层退场 + 消散（待机是静止图，不再换帧）+ 让云洞层跟着地图走。 */
    step(dt: number): void {
        if (!this.layer?.isValid) return;
        this.syncPocketTransform();
        const delta = Number.isFinite(dt) && dt > 0 ? dt : 0;
        // 顺序：镜头时钟在最前（它负责"该不该起淡"），淡出紧随其后消费同一帧的 dt
        this.stepDolly(delta);
        // 铺满层的退场要排在消散的早退之前：全解锁那一帧可能没有任何朵在消散
        this.stepFillFade(delta);
        // 待机波排在退场之后：淡出期间它自己会停摆（两个时间轴不许抢同一个节点）。
        this.stepCloudIdle(delta);
        if (!this.dissolving.size) return;
        this.batching = true;
        this.stepDissolve(delta);
        this.batching = false;
        this.syncDissolveKeepOut();
    }

    /** 整体复位（换章 / 页面收起）：演员全部归池、清空挡云区与铺满层。 */
    reset(): void {
        for (const track of this.dissolving.values()) this.releaseTrackItems(track);
        this.dissolving.clear();
        this.shown.clear();
        this.cells = [];
        // 换章 / 收起 ⇒ 「通关所以整片散」这个意图作废（新一章有它自己的雾）。
        this.dismissForced = false;
        this.clearKeepOut();
        this.clearFill();
        this.clearPocket();
        this.syncDissolveKeepOut();
    }

    // ── 挡云遮罩 ──

    /** 挡云范围只在**已解锁集合**变化时重画（每秒都重画几百个多边形是纯浪费）。 */
    private syncKeepOut(revealed: ReadonlySet<number>): void {
        if (sameSet(revealed, this.keepOutIds)) return;
        this.keepOutIds.clear();
        for (const id of revealed) this.keepOutIds.add(id);
        this.rebuildKeepOut();
        // 云块铺的就是"未解锁区域" ⇒ 已解锁集合一变，铺法整体要重算（见 `rebuildFillPoints`）。
        this.slotsDirty = true;
    }

    /** 重画挡云模具：每个已揭示格画一个「地块轮廓外扩 15px」的六边形。 */
    private rebuildKeepOut(): void {
        const mask = this.keepOutMask;
        const graphics = this.keepOutGraphics;
        if (!mask || !graphics) return;
        graphics.clear();
        if (!this.keepOutIds.size) {
            if (mask.enabled) mask.enabled = false;
            return;
        }
        if (!mask.enabled) mask.enabled = true;
        const points = territoryCloudKeepOutPoints();
        graphics.fillColor = this.keepOutFill;
        this.forEachKeepOutCell((cell) => this.traceKeepOut(graphics, cell, points));
        // 一次 `fill()`：重叠的六边形（相邻格）会在模板里合成一个并集，正是要的"沿岛外一圈"。
        graphics.fill();
    }

    /** 把一个格的「地块轮廓外扩 15px」描进模具（`rebuildKeepOut` / 消散层共用）。 */
    private traceKeepOut(
        graphics: Graphics,
        cell: ITerritoryCloudCell,
        points: readonly ITerritoryCloudPoint[],
    ): void {
        const centerX = cell.x;
        const centerY = cell.y + HEX_GRID_CONTENT_LIFT;
        for (let index = 0; index < points.length; index += 1) {
            const x = centerX + points[index].x;
            const y = centerY + points[index].y;
            if (index === 0) graphics.moveTo(x, y);
            else graphics.lineTo(x, y);
        }
        graphics.close();
    }

    private clearKeepOut(): void {
        this.keepOutIds.clear();
        this.keepOutGraphics?.clear();
        if (this.keepOutMask?.enabled) this.keepOutMask.enabled = false;
    }

    /** 消散层的挡云区：已解锁格（= `keepOutIds`）里，正在消散的那些格不画。 */
    private syncDissolveKeepOut(): void {
        const mask = this.dissolveMask;
        const graphics = this.dissolveGraphics;
        if (!mask || !graphics) return;
        const ids = this.dissolving;
        let changed = ids.size !== this.dissolveIds.size;
        if (!changed) {
            for (const cellId of ids.keys()) {
                if (this.dissolveIds.has(cellId)) continue;
                changed = true;
                break;
            }
        }
        if (!changed) return;
        this.dissolveIds.clear();
        for (const cellId of ids.keys()) this.dissolveIds.add(cellId);
        graphics.clear();
        if (!ids.size || !this.keepOutIds.size) {
            if (mask.enabled) mask.enabled = false;
            return;
        }
        if (!mask.enabled) mask.enabled = true;
        const points = territoryCloudKeepOutPoints();
        graphics.fillColor = this.dissolveFill;
        this.forEachKeepOutCell((cell) => {
            if (ids.has(cell.cellId)) return;
            this.traceKeepOut(graphics, cell, points);
        });
        graphics.fill();
    }

    /** 批量期间只记账、批末统一重画（见 `batching`）；单独调用（公开的 `startDissolve`）就立即重画。 */
    private syncDissolveKeepOutDeferred(): void {
        if (this.batching) return;
        this.syncDissolveKeepOut();
    }

    // ── 铺满背景（虚拟格点） ──

    /** 差量同步云块层：按 `column|row` 复用节点，只增删变化的朵。 */
    private reconcileFill(): void {
        const layer = this.fillLayer;
        if (!layer?.isValid) return;
        const used = new Set<string>();
        const keys: string[] = [];
        const bodies: TerritoryCloudItemView[] = [];
        const shadows: TerritoryCloudItemView[] = [];
        // 云块坐标已经是节点坐标（模型里算好了重心偏移），这里不许再加任何偏移
        for (const slot of this.slots) {
            const key = this.fillSlotKey(slot, used);
            const item = this.ensureFillItem(key);
            if (!item) continue;
            const body = item.body;
            const bodyFrame = this.blockVariantFrame(slot.variant);
            if (bodyFrame) body.setFrame(bodyFrame);
            body.setPosition(slot.x, slot.y);
            body.setUniformScale(TERRITORY_CLOUD_SCALE, TERRITORY_CLOUD_SCALE);
            body.setAlpha(1, this.tint);
            bodies.push(body);
            keys.push(key);
            const shadow = item.shadow;
            if (!shadow) continue;
            // 影子与云体同坐标同缩放：两张图同画布 200×240、同锚点，不用任何补偿。
            const shadowFrame = this.blockVariantShadow(slot.variant);
            if (shadowFrame) shadow.setFrame(shadowFrame);
            shadow.setPosition(slot.x, slot.y);
            shadow.setUniformScale(TERRITORY_CLOUD_SCALE, TERRITORY_CLOUD_SCALE);
            shadow.setAlpha(1, this.tint);
            shadow.setVisible(true);
            shadows.push(shadow);
        }
        // 不在新集合里的 key ⇒ 归还池（不销毁）。
        for (const [key, item] of this.fillItems) {
            if (used.has(key)) continue;
            this.releaseItem(item.body);
            this.releaseItem(item.shadow);
            this.fillItems.delete(key);
        }
        const changed = keys.length !== this.fillKeys.length
            || keys.some((key, index) => key !== this.fillKeys[index]);
        if (changed) {
            // 节点身份 / 顺序换了 ⇒ 上一套波次（与旧数组同下标）作废，等下一次起淡重编。
            this.fillWaveOrders = [];
        }
        this.fillKeys = keys;
        this.fillSprites.length = 0;
        for (const sprite of bodies) this.fillSprites.push(sprite);
        this.fillShadowSprites.length = 0;
        for (const sprite of shadows) this.fillShadowSprites.push(sprite);
        // 退完场之后再重建（换章后尺寸变了）不许把雾又点亮 —— 与 `applyFillActive` 同口径。
        const show = this.slots.length > 0 && !this.fillDismissed;
        if (layer.active !== show) layer.active = show;
        if (this.fillShadowGroup?.isValid && this.fillShadowGroup.active !== show) {
            this.fillShadowGroup.active = show;
        }
        if (show) {
            // 节点身份 / 顺序变了才重编待机波；只是坐标变（同 key）就只刷新基准 x。
            if (changed || this.idleXs.length !== this.slots.length) this.rebindIdleWave();
            else this.idleXs = this.slots.map((slot) => slot.x);
        } else {
            this.resetIdle();
        }
        // 退场中途重建（换章同尺寸、只换了已盖格）：新节点是默认全不透明
        if (show && this.fillFadeElapsed >= 0) {
            this.prepareFillWave();
            this.applyFillWave(this.fillFadeElapsed);
        }
    }

    /** 稳定 key：同格重复的装饰云加 `#序号`（平铺本身可能在同一格点叠两朵）。 */
    private fillSlotKey(slot: ITerritoryCloudSlot, used: Set<string>): string {
        const base = `${slot.column}|${slot.row}`;
        let key = base;
        let duplicate = 0;
        while (used.has(key)) {
            duplicate += 1;
            key = `${base}#${duplicate}`;
        }
        used.add(key);
        return key;
    }

    /** 取（或从池里拿）一朵云块；没有 item prefab ⇒ 静默降级成"没有云"。 */
    private ensureFillItem(key: string): { body: TerritoryCloudItemView; shadow: TerritoryCloudItemView | null } | null {
        const cached = this.fillItems.get(key);
        if (cached) return cached;
        const layer = this.fillLayer;
        if (!layer?.isValid) return null;
        const body = this.acquireItem(layer, 'CloudFill', this.idleFrame, TERRITORY_CLOUD_SCALE);
        if (!body) return null;
        const group = this.fillShadowGroup;
        const shadow = group?.isValid
            ? this.acquireItem(group, 'CloudFillShadow', this.shadowFrame, TERRITORY_CLOUD_SCALE)
            : null;
        const item = { body, shadow };
        this.fillItems.set(key, item);
        return item;
    }

    /** 某一朵云块该用哪张云体帧。 */
    private blockVariantFrame(variant: number): SpriteFrame | null {
        if (!(variant > 0)) return this.idleFrame;
        return this.blockBodyFrames[variant] ?? this.idleFrame;
    }

    /** 同一朵的**影子**帧：与云体**同下标**配对（五张影子的缺口各不相同，不能借 0 号）。 */
    private blockVariantShadow(variant: number): SpriteFrame | null {
        if (!(variant > 0)) return this.shadowFrame;
        return this.blockShadowFrames[variant] ?? this.shadowFrame;
    }

    private clearFill(): void {
        for (const item of this.fillItems.values()) {
            this.releaseItem(item.body);
            this.releaseItem(item.shadow);
        }
        this.fillItems.clear();
        this.fillKeys = [];
        this.fillSprites.length = 0;
        this.fillShadowSprites.length = 0;
        this.fillPoints = [];
        // 云块本身也要作废（节点已经归池）：留着旧数组会让 `rebuildFillPoints` 的"全解锁冻结"
        this.slots = [];
        this.slotsDirty = true;
        this.fillKey = '';
        // 行列 / 宽高 都不撤：它们是"内容层多大"这件事实，换章后又没变（底部补云带还要用）。
        this.fillFadeElapsed = -1;
        this.fillDismissed = false;
        this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.fillWaveOrders = [];
        // 快照里没有在演的散场（换章时地图视图会跟着还原镜头）。
        this.dollyElapsed = -1;
        this.resetIdle();
    }

    // ── 云洞（被地块包围 ⇒ 搬到页面顶层、不裁剪、少放几朵） ──

    /** 同步云洞 → 重建那几朵云。 */
    private syncPocket(
        cells: readonly ITerritoryCloudCell[],
        pockets: readonly number[],
        revealed: ReadonlySet<number>,
        isInitialCellSync: boolean,
    ): void {
        // 逐帧比较（每帧 `new Set` 是白白造垃圾）：长度 + 成员都对得上就直接返回。
        if (pockets.length === this.pocketCells.size) {
            let same = true;
            for (const cellId of pockets) {
                if (this.pocketCells.has(cellId)) continue;
                same = false;
                break;
            }
            if (same) return;
        }
        const previous = this.pocketCells;
        this.pocketCells = new Set(pockets);
        // 必须在 `rebuildPocket` **之前**：重建会把洞格里的云全部销毁，销毁了就没得散了。
        for (const cellId of previous) {
            if (this.pocketCells.has(cellId)) continue;
            // 只有"变成已解锁"才是解锁消散；洞格只是被挪出洞集合（连通块超过封顶 / 贴到边缘）
            if (isInitialCellSync || !revealed.has(cellId)) continue;
            // 炸开环要钉在地块中心 ⇒ 得把这格的坐标带下去（洞格也一定在 `cells` 里）。
            const cell = cells.find((item) => item.cellId === cellId);
            if (cell) this.startPocketDissolve(cellId, cell);
        }
        this.rebuildPocket(cells);
    }

    /** 按当前洞格重建云洞层里的云（洞格量被 `TERRITORY_CLOUD_POCKET_MAX_CELLS` 封顶过）。 */
    private rebuildPocket(cells: readonly ITerritoryCloudCell[]): void {
        const pocket = this.pocketNode;
        if (!pocket?.isValid) return;
        for (const sprite of this.pocketSprites) this.releaseItem(sprite);
        for (const sprite of this.pocketShadowSprites) this.releaseItem(sprite);
        this.pocketSprites.length = 0;
        this.pocketShadowSprites.length = 0;
        if (!this.pocketCells.size) return;
        const group = this.pocketShadowGroup?.isValid ? this.pocketShadowGroup : null;
        const scale = TERRITORY_CLOUD_SCALE * TERRITORY_CLOUD_POCKET_SCALE;
        // 偏移**按这一朵的倍率**算：缩得越小，美术重心离画布中心越近，写死常数会让云往下漂。
        const offsetY = territoryCloudArtOffsetY(scale);
        for (const cell of cells) {
            if (!this.pocketCells.has(cell.cellId)) continue;
            const y = cell.y + HEX_GRID_CONTENT_LIFT + offsetY;
            const body = this.acquireItem(pocket, `CloudPocket_${cell.cellId}`, this.idleFrame, scale);
            if (!body) continue;
            body.setPosition(cell.x, y);
            this.pocketSprites.push(body);
            if (!group) continue;
            const shadow = this.acquireItem(group, `CloudPocketShadow_${cell.cellId}`, this.shadowFrame, scale);
            if (!shadow) continue;
            shadow.setPosition(cell.x, y);
            this.pocketShadowSprites.push(shadow);
        }
        // 刚建完就先对齐一次：`step` 里那次要到下一帧才跑，中间会闪一帧"云在错位置"。
        this.syncPocketTransform();
    }

    /** 把一个刚解锁的洞格的云转成消散：挪进消散层 + 记一条轨道（倍率仍是云洞那档）。 */
    private startPocketDissolve(cellId: number, cell: ITerritoryCloudCell): void {
        if (this.dissolving.has(cellId)) return;
        const layer = this.dissolveLayer;
        if (!layer?.isValid) return;
        const scale = TERRITORY_CLOUD_SCALE * TERRITORY_CLOUD_POCKET_SCALE;
        const y = cell.y + HEX_GRID_CONTENT_LIFT + territoryCloudArtOffsetY(scale);
        const body = this.acquireItem(layer, `Cloud_${cellId}`, this.idleFrame, scale);
        if (!body) return;
        body.setPosition(cell.x, y);
        const group = this.dissolveShadowGroup;
        const shadow = group?.isValid
            ? this.acquireItem(group, `CloudShadow_${cellId}`, this.shadowFrame, scale)
            : null;
        if (shadow) shadow.setPosition(cell.x, y);
        this.shown.delete(cellId);
        const track = this.beginTrack(cellId, body, shadow, scale, cell);
        const pose = this.poseAt(0);
        if (pose) this.applyDissolve(track, pose);
        this.syncDissolveKeepOutDeferred();
    }

    private clearPocket(): void {
        this.pocketCells = new Set<number>();
        for (const sprite of this.pocketSprites) this.releaseItem(sprite);
        for (const sprite of this.pocketShadowSprites) this.releaseItem(sprite);
        this.pocketSprites.length = 0;
        this.pocketShadowSprites.length = 0;
    }

    /** 注入「内容层偏移」—— 由 `TerritoryMapView.applyContentShift` 每次现算后写进来。 */
    setContentShiftY(shift: number): void {
        const value = Number.isFinite(shift) ? shift : territoryMapContentShiftY();
        if (value === this.contentShiftY) return;
        this.contentShiftY = value;
        this.syncPocketTransform();
    }

    /** 让云洞层每帧对齐 MapLayer 的世界位置与缩放。 */
    private syncPocketTransform(): void {
        const pocket = this.pocketNode;
        const map = this.mapLayer;
        if (!pocket?.isValid || !map?.isValid || !this.pocketCells.size) return;
        const shift = this.contentShiftY;
        if (this.pocketMapNode !== map) {
            this.pocketMapNode = map;
            this.pocketMapTransform = map.getComponent(UITransform);
        }
        const transform = this.pocketMapTransform;
        let world = this.pocketWorldScratch;
        if (transform) {
            this.pocketOffsetScratch.x = 0;
            this.pocketOffsetScratch.y = shift;
            this.pocketOffsetScratch.z = 0;
            world = transform.convertToWorldSpaceAR(this.pocketOffsetScratch, this.pocketWorldScratch);
        } else {
            // 拿不到 `UITransform`（prefab 结构被改 / 用例桩）时按纯平移降级：宁可差一个缩放系数
            const scaleY = map.worldScale?.y ?? 1;
            world.x = map.worldPosition.x;
            world.y = map.worldPosition.y + shift * scaleY;
            world.z = map.worldPosition.z;
        }
        if (this.pocketAppliedShift !== shift || this.pocketWorldX !== world.x
            || this.pocketWorldY !== world.y || this.pocketWorldZ !== world.z) {
            this.pocketAppliedShift = shift;
            this.pocketWorldX = world.x;
            this.pocketWorldY = world.y;
            this.pocketWorldZ = world.z;
            pocket.setWorldPosition(world.x, world.y, world.z);
        }
        const scale = map.worldScale;
        if (this.pocketScaleX !== scale.x || this.pocketScaleY !== scale.y || this.pocketScaleZ !== scale.z) {
            this.pocketScaleX = scale.x;
            this.pocketScaleY = scale.y;
            this.pocketScaleZ = scale.z;
            pocket.setWorldScale(scale.x, scale.y, scale.z);
        }
    }

    // ── 演员池（云块 / 消散云体 / 炸开环共用） ──

    /** 从池里取一个演员（`TerritoryCloudItemView`）；池空就按 item prefab 新建。 */
    private acquireItem(
        parent: Node,
        name: string,
        frame: SpriteFrame | null,
        scale: number,
    ): TerritoryCloudItemView | null {
        if (!parent?.isValid) return null;
        let item: TerritoryCloudItemView | null = null;
        while (this.itemPool.length > 0) {
            const candidate = this.itemPool.pop();
            if (candidate?.node?.isValid) {
                item = candidate;
                break;
            }
        }
        if (!item) item = this.instantiateItem(parent, name);
        if (!item?.node?.isValid) return null;
        item.activate(parent, name, frame, scale, TERRITORY_CLOUD_SCALE, this.tint);
        return item;
    }

    /** 按 item prefab 建一个演员；prefab 缺失时由 `TerritoryCloudItemView` 自身兜底构建。 */
    private instantiateItem(parent: Node, name: string): TerritoryCloudItemView | null {
        if (!this.itemPrefab) {
            if (!this.itemWarned) {
                this.itemWarned = true;
                console.warn('[TerritoryCloudView] 未绑定 TerritoryCloudItem.prefab，云块走运行时兜底节点');
            }
            return TerritoryCloudItemView.createFallback(parent, name);
        }
        const node = instantiate(this.itemPrefab);
        if (!node?.isValid) return null;
        const item = node.getComponent(TerritoryCloudItemView);
        if (!item?.sprite) {
            node.destroy();
            return null;
        }
        item.configureRaw();
        return item;
    }

    /** 归还演员：由 `TerritoryCloudItemView` 复位状态并回池或销毁。 */
    private releaseItem(item: TerritoryCloudItemView | null): void {
        if (!item?.node?.isValid) return;
        const keep = this.itemPool.length < TERRITORY_CLOUD_POOL_MAX;
        if (item.recycleToPool(TERRITORY_CLOUD_SCALE, this.tint, this.poolRoot, keep)) {
            this.itemPool.push(item);
        }
    }

    /** 一个解锁格起手消散：从池里取演员、摆到该格、记一条轨道，并写起手姿态。 */
    private startDissolve(cellId: number, cell: ITerritoryCloudCell): void {
        if (this.dissolving.has(cellId)) return;
        const layer = this.dissolveLayer;
        if (!layer?.isValid) {
            this.shown.delete(cellId);
            return;
        }
        const y = cell.y + HEX_GRID_CONTENT_LIFT + territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE);
        const body = this.acquireItem(layer, `Cloud_${cellId}`, this.idleFrame, TERRITORY_CLOUD_SCALE);
        if (!body) {
            this.shown.delete(cellId);
            return;
        }
        body.setPosition(cell.x, y);
        const group = this.dissolveShadowGroup;
        const shadow = group?.isValid
            ? this.acquireItem(group, `CloudShadow_${cellId}`, this.shadowFrame, TERRITORY_CLOUD_SCALE)
            : null;
        if (shadow) shadow.setPosition(cell.x, y);
        this.shown.delete(cellId);
        // 消散层的挡云区要先把这一格排除，否则起手第一帧就被擦掉。
        this.syncDissolveKeepOutDeferred();
        // 消散帧一张都没有 ⇒ 不播姿态（下一帧 `stepDissolve` 就按时间收掉）。别硬写空帧把云画成白块。
        const track = this.beginTrack(cellId, body, shadow, TERRITORY_CLOUD_SCALE, cell);
        const pose = this.poseAt(0);
        if (pose) this.applyDissolve(track, pose);
    }

    /** 记一条消散轨道（**同时**进 `dissolving`：这一帧的逐格循环靠它认出"这朵已经在散"）。 */
    private beginTrack(
        cellId: number,
        body: TerritoryCloudItemView,
        shadow: TerritoryCloudItemView | null,
        baseScale: number,
        cell: ITerritoryCloudCell,
    ): ITerritoryCloudDissolveTrack {
        const position = body.node.position;
        const scale = Number.isFinite(baseScale) && baseScale > 0 ? baseScale : TERRITORY_CLOUD_SCALE;
        // 圆心 = 地块中心（布局点 + 格面中心抬升），不是云节点位置 —— 云节点还额外吃了一张
        const centerY = cell.y + HEX_GRID_CONTENT_LIFT;
        const burstLayer = this.burstLayer;
        const burst = burstLayer?.isValid
            ? this.acquireItem(burstLayer, `CloudBurst_${cellId}`, this.dissolveFrames[0] ?? null, scale)
            : null;
        const burstGroup = this.burstShadowGroup;
        const burstShadow = burst && burstGroup?.isValid
            ? this.acquireItem(
                burstGroup,
                `CloudBurstShadow_${cellId}`,
                this.dissolveShadowFrames[0] ?? null,
                scale,
            )
            : null;
        const track: ITerritoryCloudDissolveTrack = {
            body,
            shadow,
            burst,
            burstShadow,
            baseX: position.x,
            baseY: position.y,
            centerY,
            baseScale: scale,
            elapsed: 0,
        };
        this.dissolving.set(cellId, track);
        return track;
    }

    /** 按已用时取姿态（没有消散帧 ⇒ `null` = 该收了）。 */
    private poseAt(elapsed: number): ITerritoryCloudDissolveFrame | null {
        const frames = this.dissolveFrames;
        return frames.length ? territoryCloudDissolveFrame(elapsed, frames.length) : null;
    }

    private stepDissolve(dt: number): void {
        for (const [cellId, track] of this.dissolving) {
            track.elapsed += dt;
            const frame = this.poseAt(track.elapsed);
            if (!frame) {
                // 没有消散帧也照样收尾（时间到了就收），避免"云永远散不掉"。
                this.dissolving.delete(cellId);
                this.settleDissolve(track);
                continue;
            }
            this.applyDissolve(track, frame);
        }
    }

    /** 把一帧姿态写到云块组件上：云体 / 影子 / 炸开环 三段各写一套。 */
    private applyDissolve(track: ITerritoryCloudDissolveTrack, frame: ITerritoryCloudDissolveFrame): void {
        const body = track.body;
        if (!body?.node?.isValid) return;
        // 用户第 2 条「云层自身同时播放快速缩小变透明的过程」——裂壳 / 碎屑交给外面的环
        if (this.idleFrame) body.setFrame(this.idleFrame);
        body.setUniformScale(track.baseScale * frame.scale, TERRITORY_CLOUD_SCALE);
        body.setAlpha(frame.opacity, this.tint);

        // ② 云自己的影子：跟着缩、比云体更早淡（云缩没了，地上不该还剩一团灰）。
        const shadow = track.shadow;
        if (shadow?.node?.isValid) {
            if (this.shadowFrame) shadow.setFrame(this.shadowFrame);
            shadow.setUniformScale(track.baseScale * frame.shadowScale, TERRITORY_CLOUD_SCALE);
            shadow.setAlpha(frame.shadowOpacity, this.tint);
        }

        // ③ 炸开环：圆心固定在地块中心，**只扩不移**。
        const burstScale = track.baseScale * frame.burstScale;
        // 环心在美术画布中心之上（见 `TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y`）
        const burstY = track.centerY - TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y * burstScale;
        const burst = track.burst;
        if (burst?.node?.isValid) {
            const burstArt = this.dissolveFrames[frame.burstIndex] ?? null;
            if (burstArt) burst.setFrame(burstArt);
            burst.setUniformScale(burstScale, TERRITORY_CLOUD_SCALE);
            burst.setAlpha(frame.burstOpacity, this.tint);
            burst.setPosition(track.baseX, burstY);
        }
        // 环的影子：同一帧、同一倍率、同一圆心（美术把两张画在同一张画布上，位移一致才不会歪）。
        const burstShadow = track.burstShadow;
        if (burstShadow?.node?.isValid) {
            const burstShadowArt = this.dissolveShadowFrames[frame.burstIndex] ?? null;
            if (burstShadowArt) burstShadow.setFrame(burstShadowArt);
            burstShadow.setUniformScale(burstScale, TERRITORY_CLOUD_SCALE);
            burstShadow.setAlpha(frame.burstOpacity, this.tint);
            burstShadow.setPosition(track.baseX, burstY);
        }
    }

    /** 消散收尾：演员（云体 / 影子 / 炸开环）全部归还池。 */
    private settleDissolve(track: ITerritoryCloudDissolveTrack): void {
        this.releaseTrackItems(track);
        this.syncDissolveKeepOutDeferred();
    }

    /** 取消消散（回退 / 回收）：演员直接归还池，云不会停在"半缩"状态。 */
    private cancelDissolve(cellId: number): void {
        const track = this.dissolving.get(cellId);
        if (!track) return;
        this.dissolving.delete(cellId);
        this.releaseTrackItems(track);
        this.syncDissolveKeepOutDeferred();
    }

    /** 归还一条轨道的全部演员（顺序无所谓，回收后都离开绘制层）。 */
    private releaseTrackItems(track: ITerritoryCloudDissolveTrack): void {
        this.releaseItem(track.burst);
        this.releaseItem(track.burstShadow);
        this.releaseItem(track.body);
        this.releaseItem(track.shadow);
    }

    // ── 小工具 ──

    /** 给已经建好的云块组件补帧（美术晚到时用；帧为空就跳过）。 */
    private rebindSprites(items: readonly TerritoryCloudItemView[], frame: SpriteFrame | null): void {
        if (!frame) return;
        for (const item of items) {
            if (item?.node?.isValid) item.setFrame(frame);
        }
    }
}
