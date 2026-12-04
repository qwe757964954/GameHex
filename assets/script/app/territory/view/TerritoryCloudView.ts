import { Color, Graphics, Mask, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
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
    type ITerritoryCloudSlot,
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
/**
 * 炸开层节点名（消散时那圈**以地块为圆心向外扩散**的环）。
 *
 * 两个要点：
 * · **不挂任何遮罩** —— 环会扩散到相邻地块上，而消散层那张反向遮罩正好把"已解锁的邻居"
 *   挖掉，挂进去就会被擦出一道六边形硬边（同上一轮影子被削）；
 * · **排在消散层之前**（环画在云下面）—— 环和云都是白云，压在上面会糊成一片，
 *   而且环中间那个洞会把云"挖穿"；放下面就是"环从云里扩出去"。
 */
export const TERRITORY_CLOUD_BURST_NODE = 'CloudBurstLayer';
/** 「铺满背景」的虚拟云层（在 `CloudLayer` 之下、同一张挡云遮罩里）。 */
export const TERRITORY_CLOUD_FILL_NODE = 'CloudFillLayer';
/** 「被地块包围的云洞」顶层节点（挂在**页面根**、压在 UI 之上）。 */
const TERRITORY_CLOUD_POCKET_NODE = 'TerritoryCloudPocket';
/**
 * 影子层节点名（`CloudKeepOut` 的**第 0 个**孩子）。
 *
 * 云体与影子是**两张同画布图**（`cloud_body_N` / `cloud_shadow_N`，由
 * `tools/split_cloud_layers.py` 离线拆出来）。所有影子都住进这一层 ⇒
 * **所有影子都在所有云体之下**，跨层也不可能有影子压在云上
 * （第三轮：「云层的影子部分的层级要比云层低」；
 * 修的是**跨层**那一半：云层影子曾排在铺满层云体之上，形成一条灰云带）。
 */
export const TERRITORY_CLOUD_SHADOW_NODE = 'CloudShadow';
/** 影子层里的「铺满层影子」子分组（与真实云层影子分开，各自可清空）。 */
const TERRITORY_CLOUD_FILL_SHADOW_NODE = 'CloudFillShadow';
/** 影子层里的「真实云层影子」子分组。 */
const TERRITORY_CLOUD_LAYER_SHADOW_NODE = 'CloudLayerShadow';
/** 炸开层里的影子子分组（环的影子，第 0 个孩子）。 */
const TERRITORY_CLOUD_BURST_SHADOW_NODE = 'CloudBurstShadow';

/**
 * 注入的一套云美术。
 *
 * 云和影子是**两张图**（美术层拆好的同画布 PNG），所以每一档都要两份：
 *
 * | 字段 | 对应资源 | 用途 |
 * | --- | --- | --- |
 * | `body` | `cloud_body_0` | 未解锁的静止云体（只用第 1 张） |
 * | `shadow` | `cloud_shadow_0` | 静止云的影子（组内第 0 层） |
 * | `dissolveBody` | `cloud_dissolve_body_0…1` | 解锁消散：**炸开环**两帧（环 → 碎屑） |
 * | `dissolveShadow` | `cloud_dissolve_shadow_0…1` | 同上，环的影子两帧（同 index 同步） |
 * | `blockBodies` | `cloud_body_0…4` | 「让位」变体的**云体**，下标 = `variant`（见下） |
 * | `blockShadows` | `cloud_shadow_0…4` | 同一档的**影子**，与 `blockBodies` **同下标配对** |
 *
 * ⚠️ 2026-11-30 起 `dissolve*` 不再写在云体上：云体是"原地缩 + 淡"，用 `body` / `shadow`
 * 那两张待机图；这两套图给的是**外面那圈炸开环**（见 {@link TERRITORY_CLOUD_BURST_NODE}）。
 *
 * ⚠️ `blockBodies` / `blockShadows` 是**拆开的两层**（`tools/split_cloud_layers.py` 离线从
 *    `cloud_idle_0…4` 拆出来，体+影叠回去与原图逐像素相同）。五个变体各缺一侧，
 *    **影子也跟着切过**（五张影子之间差 1597~4001 像素）⇒ 体与影只能**同下标**配对用，
 *    别拿 `blockShadows[0]` 去配 `blockBodies[3]`。
 */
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

/**
 * 同 {@link frameList}，但**保留空位**（缺一张就用 `null` 占着）。
 *
 * 「让位」变体是按**下标**取帧的（`variant` = 几号图），过掉 `null` 会让 3 号图顶到 2 号位上，
 * 换出来的云和重叠侧差一格。
 */
function frameSlots(frames: readonly SpriteFrame[] | undefined): readonly (SpriteFrame | null)[] {
    const list: (SpriteFrame | null)[] = [];
    for (const frame of frames ?? []) list.push(frame ?? null);
    return list;
}

/**
 * 一朵正在消散的云（一次消散 = 一条轨道）。
 *
 * · 缩放都是**相对起手**算的（`baseScale × pose.scale`），消散过程中节点自己的 `scale`
 * 一直在变，不能拿它当基准；
 * · 云洞那朵（0.6 倍）和解锁区的云（1.0 倍）走**同一条**时间轴，只有基准倍率不同；
 * · 云洞那朵是从云洞层"借"过来的临时节点，散完要销毁（解锁区那朵是常驻节点、散完只是收起来），
 * 所以还要一个 `inPocket` 标记 —— 收尾动作不一样；
 * · 炸开环（{@link burst}）是**每次消散现建、散完必销毁**的临时节点（跟借来的云不同），
 * 它圆心固定在地块中心 `(baseX, centerY)`，不随云体的缩放/位置变。
 */
interface ITerritoryCloudDissolveTrack {
    readonly body: Sprite;
    readonly shadow: Sprite | null;
    /** 炸开环的云体 / 影子（`null` = 没取到消散帧 ⇒ 不播环，只缩云）。 */
    readonly burst: Sprite | null;
    readonly burstShadow: Sprite | null;
    /** 从云洞层借来的临时节点（散完销毁；解锁区那朵散完只收起）。 */
    readonly inPocket: boolean;
    /** 起手位置（= 炸开环的圆心 x）。 */
    readonly baseX: number;
    readonly baseY: number;
    /** 地块中心 y（= 布局点 + 格面中心抬升）；炸开环的圆心，**不含**云体那张画布的偏移。 */
    readonly centerY: number;
    /** 这朵云的基础倍率：解锁区 = {@link TERRITORY_CLOUD_SCALE}；云洞 = 再乘 `POCKET_SCALE`。 */
    readonly baseScale: number;
    elapsed: number;
}

/**
 * 章节地图的未解锁云表现层。
 *
 * 云覆盖的是格位而不是格子节点：未揭示格不绘制地皮，云挂在自己的图层按坐标摆放。
 * 层序（2026-11-27 定）：**白云 → 影子 → 地块（建筑和装饰都在地块层）→ UI 独立一层**。
 * 也就是云层整组压在建筑 / 装饰之上、价格层之下（见 `attach` 的 `insertBefore`），
 * 不再"云在建筑背后"——那样读不出云浮在地面上。
 * 不遮挡已解锁地块靠 CloudKeepOut 的反向遮罩实现。
 * 影子统一放在全局影子层，保证任何云体都不会压住其他云的影子。
 * 消散时节点移入 CloudDissolveLayer，该层自带排除自身的遮罩，避免第一帧就被擦掉。
 * 待机不换帧，仅使用一张静止云体；解锁那一刻**两个演员**同时演：
 * 云体原地快速缩小 + 变透明，外面另起一圈以**地块中心**为圆心向外扩散的炸开环
 * （环走 CloudBurstLayer，不带遮罩，见 {@link TERRITORY_CLOUD_BURST_NODE}）。
 * 云体与影子由美术离线拆图，运行时不做 rect 换算。
 */
export class TerritoryCloudView {
    /** 云层（静止云；`CloudKeepOut` 的子节点）。`null` = 还没 `attach`。 */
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
    /**
     * 正在批量处理（`sync` 一帧里解锁好几格 / `step` 一帧里散完好几朵）。
     *
     * 消散层的遮罩一重建就是几百个多边形，逐格重建等于 O(N²)：批量期间只打标记，
     * 这一批结束时统一 flush 一次（`syncDissolveKeepOut` 本来就按集合判等，flush 很便宜）。
     */
    private batching = false;
    /**
     * 「铺满背景」的虚拟云层（`CloudKeepOut` 里**影子层之后**的那层 ⇒ 画在真实格云之下）。
     *
     * 「云的填充整个背景图全部填充，包括玩家信息和资源栏上方」——
     * 原来只在**格位**摆云，地图包围盒之外的留白（`TERRITORY_MAP_CONTENT_PADDING` = 四周 300px）
     * 一片云都没有，滚到边缘时顶部那条露出底图（截图 1 的红框）。
     */
    private fillLayer: Node | null = null;
    /** 铺满层的影子子分组（同样住在影子层里，排在真实云层影子之前）。 */
    private fillShadowGroup: Node | null = null;
    /** 已生成的铺满格点（尺寸 / 行列变了才重算）。 */
    private fillPoints: readonly ITerritoryCloudPoint[] = [];
    /** 铺满层的云体 / 影子（`setFrames` 晚到时要把帧补给它们）。 */
    private readonly fillSprites: Sprite[] = [];
    private readonly fillShadowSprites: Sprite[] = [];
    /**
     * 这一帧的云块（未解锁**地块**上方那层云 + 贴着地块的装饰云），与 {@link fillSprites} **同下标**。
     *
     * 2026-11-27 起它就是"地图上的云"本体：只铺未解锁地块、白云之间不重叠（1~3px 不规律间隙）。
     */
    private slots: readonly ITerritoryCloudSlot[] = [];
    /**
     * 已解锁集合 / 地块集合变过 ⇒ 云块要重算（`syncKeepOut` / `setKeepOutPoints` 置位、
     * `sync` 里消费）。
     */
    private slotsDirty = true;
    /** 这一帧的云洞格（它们由页面顶层那层代班，云块不再补兜底云）。 */
    private slotPockets: readonly number[] = [];
    /** 铺满区的指纹（内容层尺寸 + 行列）；同指纹不重建那几百个节点。 */
    private fillKey = '';
    /**
     * 铺满层**退场**的已用时（秒）；`< 0` = 没在退场。
     *
     * 与消散轨道同一个记法（{@link ITerritoryCloudDissolveTrack.elapsed}）：曲线是模型里的
     * 纯函数 {@link territoryCloudFillWaveOpacity}，视图只负责"已用时 + dt"与最后写进 `Sprite.color.a`。
     *
     * 这是**整条时间轴**的表：每朵雾的窗口（{@link fillWaveOrders}）都压在它以内，
     * 所以"该不该收工"只看它（见 {@link stepFillFade}）。
     */
    private fillFadeElapsed = -1;
    /**
     * 每朵铺满雾的**波次**（`0` = 贴着地块、`1` = 最远），与 {@link fillSprites} 同下标。
     *
     * 空数组 = 编不出波（没有地块坐标 / 还没建好）⇒ 整层退回"一条曲线"的老口径。
     * 只在起淡那一刻编一次（{@link prepareFillWave}）：全解锁时地块位置已经是终态，
     * 每帧按几百朵 × 几百格求最近距离是白白烧 CPU。
     */
    private fillWaveOrders: number[] = [];
    /**
     * 本次退场**用多长**（秒）—— 两条档：
     *
     * · 默认 {@link TERRITORY_CLOUD_FILL_FADE_SECONDS}（跟着消散时长走，现在 0.75s —— 与最后一朵云同长）；
     * · 走镜头散场时 {@link TERRITORY_CLOUD_DOLLY_FADE_SECONDS}（2s，镜头已经拉远，
     * 玩家看着整张图，雾要"逐渐"消失才读得出过程）。
     *
     * 只在**起跑那一刻**写一次，`stepFillFade` 每帧只读它 —— 让时长跟"已用时"一起变
     * 等于每帧换一条曲线，表现是雾忽快忽慢。
     */
    private fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
    /** 铺满层已经退完（此时 `active = false`，连绘制都省掉）。 */
    private fillDismissed = false;
    /**
     * 静态云的**待机波动**：当前有几条波在跑。
     *
     * 2026-12-03 起是**两波交叠**（前一波还在右边收尾，后一波已经从左边起手），
     * 不再是「演一波 → 歇 12s」——所以「当前这一波」不唯一，状态收在调度对象里，
     * 而不是散成 `idleElapsed` / `idleUnits` / `idleSeconds` / `idleDone` 四个字段。
     *
     * 曲线与调度全是模型里的纯函数（{@link territoryCloudIdlePose} / {@link territoryCloudIdleTick}，
     * 零 `cc`），视图只负责「取一拍的调度结果 + 写节点坐标 / 缩放」。只摆**铺满层**那几百朵：
     * 云块层 / 云洞层的云会散场，待机波与消散要抢同一个节点的坐标。
     */
    private idleSchedule: ITerritoryCloudIdleSchedule = TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY;
    /**
     * 铺满层每朵云的基准 x（按 {@link fillSprites} 下标）。
     *
     * 缓一份是因为 `stepCloudIdle` 每帧都要把它喂给调度，而 `step` 里**不许**现 map 数组
     * （每帧几百个数字的临时数组）。只在 `rebindIdleWave`（重建铺满层）时刷。
     */
    private idleXs: number[] = [];
    /**
     * 「本章已通关 ⇒ 不管还有没有没激活的格，整片雾都要散」。
     *
     * 记成**状态**而不是一次性的动作：`sync` 每次都会重算"该不该有雾"，
     * 只做一次动作的话，下一次 `renderMap` 就把雾按回退复原回来了（表现为雾一闪一闪）。
     * 换章（`reset`）/ 真的回退时才清掉。
     */
    private dismissForced = false;
    /**
     * 「全解锁 ⇒ 镜头拉远看雾散」的已用时（秒）；`< 0` = 没在演。
     *
     * 时钟放在**云层**而不是地图视图，因为「拉远 → 雾淡 → 拉回」是一条链：淡出起跑
     * 由 {@link territoryCloudDollyFadeDue} 定，两边各持一只表必然漂。
     * 地图视图每帧读 {@link dollyZoom} 去推 `MapLayer`，读 {@link dollyActive} 决定起/停基准。
     */
    private dollyElapsed = -1;
    /**
     * 「整张图刚好入画」的倍率（≤ 1，只缩不放）—— **页面/视图注入**，
     * 由 `territoryCloudDollyFitScale(layout.width, layout.height, 视口宽, 视口高)` 算出。
     *
     * = 1（或没注入）⇒ 没有拉远的余量（图本来就比视口小）⇒ 不演镜头，只走 0.5s 淡出。
     */
    private dollyFitScale = 1;
    /**
     * 「被地块包围的云洞」顶层节点（**页面根**的孩子、压在 UI 之上）。
     *
     * · 三版口径：**不裁剪**（原来的正像遮罩已撤）。洞里每格只放一朵、缩到
     * `TERRITORY_CLOUD_POCKET_SCALE`，留出观感上的空隙；
     * · 它不在 `MapLayer` 里 ⇒ 不吃 `CloudKeepOut` 的反向擦除，也不被 ScrollView 视口裁掉，
     * 所以"视觉上可以压住 UI"；
     * · 每帧把自己的世界位置 / 缩放对齐 `MapLayer`，于是子节点仍用**地图局部坐标**摆放。
     */
    private pocketNode: Node | null = null;
    private pocketShadowGroup: Node | null = null;
    /** 当前云洞格（集合变了才重建那几朵云）。 */
    private pocketCells: ReadonlySet<number> = new Set<number>();
    private readonly pocketSprites: Sprite[] = [];
    private readonly pocketShadowSprites: Sprite[] = [];
    /** `setFillArea` 存下的行列（`setFillArea` 没调过时保持 0）。 */
    private fillRows = 0;
    private fillColumns = 0;
    /** `setFillArea` 存下的内容层尺寸（改已盖格时要拿它重算格点）。 */
    private fillWidth = 0;
    private fillHeight = 0;
    /**
     * 历史字段：`setFillOccupied` 注入的"这些格配了内容"。
     *
     * ⚠️ 2026-11-27 起**不再参与铺法**（云块层只吃「全量格心 + 已解锁集合」）。见
     * {@link setFillOccupied} —— 那里只剩记账，触发重铺的职责在 {@link setKeepOutPoints}。
     */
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
    /**
     * 内容层偏移（= `TerritoryMapView.applyContentShift` 真正写进 `GridLayer` 的那个 y）。
     *
     * **必须由地图视图注入**（`setContentShiftY`），不能现算缺省值。
     * 自 两份留白都是页面按「视口高 + HUD 底边」反算的**运行时值**，
     * `territoryMapContentShiftY()` 不传参拿到的是老缺省（300 / 0 ⇒ +150），
     * 而 720×1280 上的真值是 342.5 —— 差 192.5px（≈ 两排），
     * 云洞层整排漂到上面那几排已解锁地块上（截图红圈）。
     *
     * 缺省值保留只为「没人注入」的场景（单测 / 页面还没量到 HUD）有个合理兜底。
     */
    private contentShiftY = territoryMapContentShiftY();
    /** 最近一次 `sync` 的布局（消散层重画挡云区时要用格坐标）。 */
    private cells: readonly ITerritoryCloudCell[] = [];
    /**
     * 「这一格**已经激活**」的探针（`sync` 每帧注入；`null` = 没人给 ⇒ 退回 `revealed` 口径）。
     *
     * 与 `revealed` 是**两个口径**，混用就是 那个「还没激活完全部地块，云就散了」：
     * `revealed` 含「在已占领格**前沿**的随机候选格」—— 那些格**能看见、还没开**
     * （见 `territoryRevealedCells`）。它们一进 `revealed`，全解锁判据就提前成立。
     */
    private activatedProbe: ((cellId: number) => boolean) | null = null;

    /** 云体（切过片）/ 影子（切过片）/ 消散帧（切过片）的节点表。 */
    private readonly sprites = new Map<number, Sprite>();
    private readonly shadowSprites = new Map<number, Sprite>();
    /** 正在待机（静止）盖着的格。**上一帧**的状态，diff 出"刚被解锁"的就是靠它。 */
    private readonly shown = new Set<number>();
    /**
     * 正在散：`cellId → 轨道`（起点 / 基础倍率 / 已用时）。
     *
     * 值从"已用时（秒）"升级成轨道，消散要写缩放与上飘，
     * 两者都是**相对起手**算的，光有时间算不出来（见 {@link ITerritoryCloudDissolveTrack}）。
     */
    private readonly dissolving = new Map<number, ITerritoryCloudDissolveTrack>();
    /** 待机云体帧（`cloud_body_0`；空 = 整条云表现静默关闭）。 */
    private idleFrame: SpriteFrame | null = null;
    /** 待机影子帧（`cloud_shadow_0`；`null` = 美术没给影子 ⇒ 只画云体，不报错）。 */
    private shadowFrame: SpriteFrame | null = null;
    /** 消散云体帧（`cloud_dissolve_body_0…1`）。 */
    private dissolveFrames: readonly SpriteFrame[] = [];
    /** 消散影子帧（`cloud_dissolve_shadow_0…1`），与 {@link dissolveFrames} **同 index 同步换帧**。 */
    private dissolveShadowFrames: readonly SpriteFrame[] = [];
    /**
     * 「让位」变体的两套帧，**同下标**：`[n]` = `variant === n` 的云体 / 影子。
     *
     * 空 = 美术没给 / 目录里没有这套图 ⇒ 所有云一律画完整云体（**降级不能崩**：
     * 缺图只是不换图，前沿那一圈该盖还是盖）。
     */
    private blockBodyFrames: readonly (SpriteFrame | null)[] = [];
    private blockShadowFrames: readonly (SpriteFrame | null)[] = [];
    /** 上一版挡云范围（只在它变化时才重画遮罩 —— 别每秒重画几百个多边形）。 */
    private readonly keepOutIds = new Set<number>();
    /**
     * **整张格网**的格心坐标（地图视图注入 `input.layout.points`）。
     *
     * 挡云区不能再只认 {@link cells}（= `territoryCloudCells`，只有
     * `sites` / `randomSites` / 起始格）。`chapter_02` 起「预告关卡」披露的是**整关
     * footprint**（一关 5~10 格），`paintHexes` 会把它们全画成地块，可这些格根本不在
     * `cells` 里 ⇒ 一个挡云多边形都描不上，云直接贴到地块边缘
     * 「第 2 章的云层和地块没有固定间隔」。
     *
     * 注入的是**全量**格心，所以「凡是已揭示、且拿得到坐标的格」都能描出 15px 外扩轮廓；
     * 第一章那种「站点格就是 footprint 本身」的图行为逐格不变。
     */
    private keepOutPoints: ReadonlyMap<number, ITerritoryCloudPoint> | null = null;
    /** 写透明的复用容器（每帧 `new Color` 会在 update 里造垃圾）。 */
    private readonly tint = new Color(255, 255, 255, 255);
    /** 遮罩模具的填充色：**全透明**（模板只写 stencil，不写颜色）。 */
    private readonly keepOutFill = new Color(255, 255, 255, 0);
    /** 消散层遮罩的填充色：同样全透明。 */
    private readonly dissolveFill = new Color(255, 255, 255, 0);
    /**
     * `forEachKeepOutCell` 的复用对象（每帧几百次调用，不造垃圾）。
     *
     * 类型故意**不加** `ITerritoryCloudCell`：那个接口的字段是 `readonly`（对外只读），
     * 而这里要就地改写 —— 标成它就变成 `TS2540 Cannot assign to 'cellId'`。
     */
    private readonly scratchKeepOutCell = { cellId: 0, x: 0, y: 0 };
    private readonly syncSeen = new Set<number>();

    /**
     * 在**格子层的父节点**里建四层。
     *
     * 兄弟序落点（2026-11-27 改）：
     * - 给了 {@link insertBefore} ⇒ 插在它**前面**（= 建筑 / 装饰层之上、价格层之下）；
     * - 没给 ⇒ 退回老的「格子层后一位」。
     *
     * @param hexLayer `TerritoryMapView.gridLayer` —— 只从它身上取父节点 / layer / 兄弟序，
     * 云不会成为它的子节点。
     * @param insertBefore 云层（含影子层）必须排在它之前的那一层。用户 11-27 定的层序是
     *   **白云 → 影子 → 地块（建筑和装饰都在地块层）→ UI 独立一层** ⇒ 传的是价格层
     *   （`StationCaptionLayer`）：建筑 / 装饰都压在云下面，价格与编号气泡留在云上面。
     */
    attach(hexLayer: Node, insertBefore?: Node | null): void {
        if (this.keepOut?.isValid) return;
        const parent = hexLayer?.parent;
        if (!parent?.isValid) return;
        // 只在**同父**时才认这个锚点：跨父的兄弟下标是另一套坐标系，用了会把云层整层挪丢。
        const sibling = insertBefore && insertBefore.isValid && insertBefore.parent === parent
            ? insertBefore.getSiblingIndex()
            : hexLayer.getSiblingIndex() + 1;

        // ① **全局影子层** —— 直接挂在内容层上（`CloudKeepOut` 的**前一个兄弟**），**所有**影子都住在这里。
        //
        // 影子分组原来是"各层各一个（层里第 0 个孩子）"，那只保证
        // **层内**影子在云体之下。两层一叠就漏：`CloudLayer` 的影子在层内是第 0，
        // 但整个 `CloudLayer` 排在 `CloudFillLayer` **之后** ⇒ 真实云层的影子画到了
        // 铺满层的云体**之上**，地图上出现一条"灰云带"（截图）。
        // 现在把影子全部抽到一个独立层里、压在两个云体层之下 —— 跨层也不可能有影子压云。
        //
        // 🔴 2026-11-27 第四轮（用户「白云以及白云的影子可以覆盖在地块上，轻微重叠，
        // 不用再做剪切」）：它原来挂在 `CloudKeepOut`（反向 Mask）**里面** ⇒ 影子压到已解锁
        // 地块上会被"已解锁格 + 15px"擦掉，实机就是紧贴六边形的一道硬边。
        // 现在搬到遮罩**外面**，遮罩只剩逐格云（消散替身）在用。
        const shadowLayer = this.createLayerNode(TERRITORY_CLOUD_SHADOW_NODE, parent, hexLayer.layer, sibling);
        this.shadowLayer = shadowLayer;
        // 两个子分组各自可清空：重建铺满层 / 换章清真实云层时互不干扰。
        this.fillShadowGroup = this.createShadowGroup(shadowLayer, TERRITORY_CLOUD_FILL_SHADOW_NODE);
        this.shadowGroup = this.createShadowGroup(shadowLayer, TERRITORY_CLOUD_LAYER_SHADOW_NODE);

        // ② 挡云遮罩（只剩 `CloudLayer` 一个孩子）——插在影子层之后。
        const keepOut = this.createLayerNode(TERRITORY_CLOUD_KEEP_OUT_NODE, parent, hexLayer.layer, sibling + 1);
        const mask = keepOut.addComponent(Mask);
        // `GRAPHICS_STENCIL` + `inverted`：画到哪、哪里就**看不见**云。
        // 用反向遮罩而不是"画一张云可以被裁的框"，是因为要擦的区域是"已解锁格的外扩并集"，
        // 正向画出来的形状是一堆洞（Graphics 不支持挖洞），反向就变成一笔 `fill()`。
        mask.type = Mask.Type.GRAPHICS_STENCIL;
        mask.inverted = true;
        // 一开始还没有已解锁格 ⇒ 挡云区是空的，先关掉（空模具的反向遮罩在某些驱动上是未定义行为）。
        mask.enabled = false;
        const graphics = keepOut.getComponent(Graphics) ?? keepOut.addComponent(Graphics);
        // 必须显式写全透明：`Mask` 自己建的 Graphics 才是 alpha 0，若这里先建了一个默认的，
        // `_createGraphics` 就不会改它的颜色 ⇒ `fill()` 会画出一块**白色实心**的多边形。
        graphics.fillColor = this.keepOutFill;
        this.mapLayer = parent;
        this.pocketMapNode = null;
        this.pocketMapTransform = null;
        this.keepOut = keepOut;
        this.keepOutMask = mask;
        this.keepOutGraphics = graphics;

        // ②-0 云块层（未解锁地块上方那层云）—— **故意不挂在遮罩里**。
        //
        // 2026-11-27 第三轮（用户第 1 条「允许云块有轻微的遮挡，不用再做切割」）：
        // 挂在 `CloudKeepOut` 下意味着每朵云都被"已解锁格 + 15px"的反向模具擦一口，
        // 实机就是紧贴六边形的那道**直边缺口**（截图两个红圈）。
        // 现在改成"挑位置"而不是"裁形状"：铺法本身就不收「压到已解锁地块」的朵
        // （见 `territoryCloudSlots`），矩形边最多探进邻格半格 —— 那点遮挡就是允许的。
        //
        // 影子层是本节点的前两个兄弟（`sibling` / `sibling+1` 里的影子层）⇒ 天然压在
        // 云体之下（用户第 4 条「白云 → 影子 → 地块」不变）。
        const fill = this.createLayerNode(TERRITORY_CLOUD_FILL_NODE, parent, hexLayer.layer, sibling + 2);
        this.fillLayer = fill;

        // ② 云层（逐格静止云，现在只当"解锁那一刻的消散替身"）——留在遮罩下（反正平时收起）。
        const layer = this.createLayerNode(TERRITORY_CLOUD_LAYER_NODE, keepOut, hexLayer.layer, 1);
        this.layer = layer;

        // ③ 炸开层 —— **不挂遮罩**（环必须能扩散到相邻地块上，挂了会被擦成六边形）。
        //
        // 🔴 兄弟序**必须在消散层之前**（环画在云**下面**）：两者都是白云，
        // 环压在上面时环与云同色直接糊成一片，而且环中间那个洞会把云"挖穿"（预览图里
        // 一朵云中间露出地块）。放下面 = 环只在超出云轮廓的地方露头，「从云里扩出去」。
        const burst = this.createLayerNode(TERRITORY_CLOUD_BURST_NODE, parent, hexLayer.layer, sibling + 3);
        this.burstLayer = burst;
        // 环也有影子（`cloud_dissolve_shadow_*`），统一收在这个子分组里，恒在环体之下。
        this.burstShadowGroup = this.createShadowGroup(burst, TERRITORY_CLOUD_BURST_SHADOW_NODE);

        // ④ 消散层 —— 插在遮罩 / 炸开层**之后**（价格层之下，与云层同属"云"这一组）。
        // 别写成 `parent.children.length`：那会跑到 `GainLayer` 之上，把飘字压住。
        const dissolve = this.createLayerNode(TERRITORY_CLOUD_DISSOLVE_NODE, parent, hexLayer.layer, sibling + 4);
        const dissolveMask = dissolve.addComponent(Mask);
        // 同挡云区：反向擦除。区别只有一个 —— 正在消散的那些格**不进**擦除区（见类注释）。
        dissolveMask.type = Mask.Type.GRAPHICS_STENCIL;
        dissolveMask.inverted = true;
        dissolveMask.enabled = false;
        const dissolveGraphics = dissolve.getComponent(Graphics) ?? dissolve.addComponent(Graphics);
        dissolveGraphics.fillColor = this.dissolveFill;
        this.dissolveLayer = dissolve;
        this.dissolveMask = dissolveMask;
        this.dissolveGraphics = dissolveGraphics;
        this.dissolveShadowGroup = this.createShadowGroup(dissolve);

        // ⑤ 云洞层（页面根，压在 UI 之上、被 `TerritoryOverlay` 压住 —— 见字段注释）。
        this.attachPocket(hexLayer);
    }

    /**
     * 建一个「影子分组」：**所有影子都必须排在所有云体之前**（见 `attach` 里的全局影子层）。
     *
     * 一个分组顶掉"每朵云两套兄弟序"的做法：挪层 / 回退只动分组，不用逐朵算该插到第几位。
     */
    private createShadowGroup(parent: Node, name: string = TERRITORY_CLOUD_SHADOW_NODE): Node {
        return this.createLayerNode(name, parent, parent.layer);
    }

    /**
     * 建一个只装 Sprite 的图层节点：`设 layer → 挂父 → 定兄弟序 → 补 UITransform` 四步合一处。
     *
     * 兄弟序**必须在调用点算**：`attachPocket` 的「挂到最后一个孩子」依赖 `setParent` **之后**
     * 的 `children.length`，挪进这里会差一位（云洞层压不住 UI）。
     */
    private createLayerNode(name: string, parent: Node, layer: number, siblingIndex?: number): Node {
        const node = new Node(name);
        node.layer = layer;
        node.setParent(parent);
        if (siblingIndex !== undefined) node.setSiblingIndex(siblingIndex);
        node.addComponent(UITransform);
        return node;
    }

    /**
     * 建「被地块包围的云洞」的顶层节点（`attach` 里调一次；没有页面根就静默跳过）。
     *
     * 层级要点：
     * · **append 到页面根**（= 最后一个孩子）⇒ 压住玩家信息 / 资源栏等 UI，也压在地块之上；
     * · `TerritoryOverlay`（宝箱 / 飞出的奖励粒子 / 点击反馈）是**之后**才建的，且建的时候会
     * 把自己设成最后一个孩子 ⇒ 天然压在云洞层之上，满足"不能遮挡粒子特效"；
     * · 不注册任何触摸监听、也不挂 `BlockInputEvents` ⇒ **不影响点击**（事件照旧落到下面的
     * ScrollView / 按钮上）；
     * · 三版口径**没有遮罩**：原来"洞外扩 15px"的正像遮罩会把云裁成一块白色六边形。
     */
    private attachPocket(hexLayer: Node): void {
        if (this.pocketNode?.isValid) return;
        // `hexLayer` 是 `GridLayer`：再往上两级才是页面根（`MapLayer → MapViewport → 页面`）。
        const page = hexLayer?.parent?.parent?.parent;
        if (!page?.isValid) return;
        const pocket = new Node(TERRITORY_CLOUD_POCKET_NODE);
        pocket.layer = page.layer;
        pocket.setParent(page);
        pocket.setSiblingIndex(page.children.length - 1);
        pocket.addComponent(UITransform);
        this.pocketNode = pocket;
        this.pocketMapNode = null;
        this.pocketMapTransform = null;
        this.pocketAppliedShift = Number.NaN;
        this.pocketWorldX = Number.NaN;
        this.pocketWorldY = Number.NaN;
        this.pocketWorldZ = Number.NaN;
        this.pocketScaleX = Number.NaN;
        this.pocketScaleY = Number.NaN;
        this.pocketScaleZ = Number.NaN;
        // 云洞层是独立顶层节点 ⇒ 它自己层内"影子在前"就够（同层没有别的云体）。
        this.pocketShadowGroup = this.createShadowGroup(pocket);
    }

    /**
     * 注入美术（云体 / 影子是**两套图**，见 {@link ITerritoryCloudFrames}）。
     *
     * 降级口径（缺图只是不画，不阻断进页面）：
     * - 没有云体帧 ⇒ 整条云表现静默关闭（地图照常渲染）；
     * - 没有影子帧 ⇒ 只画云体（等价于老的单层表现，不会报错）；
     * - 消散两套缺一套 ⇒ 缺的那套留空（影子不动 / 云体不换帧，靠淡出收尾）。
     *
     * 铺满层 / 云洞层可能**先**建了节点（`setFillArea` 早于美术就绪）：这里要把帧补上去，
     * 否则那几百个 Sprite 会一直是空帧、整片背景**没有云**且零报错。
     */
    setFrames(frames: ITerritoryCloudFrames): void {
        this.idleFrame = firstFrame(frames?.body);
        this.shadowFrame = firstFrame(frames?.shadow);
        this.dissolveFrames = frameList(frames?.dissolveBody);
        this.dissolveShadowFrames = frameList(frames?.dissolveShadow);
        this.blockBodyFrames = frameSlots(frames?.blockBodies);
        this.blockShadowFrames = frameSlots(frames?.blockShadows);
        this.rebindSprites(this.fillSprites, this.idleFrame);
        this.rebindSprites(this.fillShadowSprites, this.shadowFrame);
        this.rebindSprites(this.pocketSprites, this.idleFrame);
        this.rebindSprites(this.pocketShadowSprites, this.shadowFrame);
        for (const [cellId, sprite] of this.sprites) {
            // 消散中的那朵正在播序列帧，别拿待机图去覆盖它。
            if (this.dissolving.has(cellId)) continue;
            this.rebindSprites([sprite], this.idleFrame);
        }
        this.rebindSprites(Array.from(this.shadowSprites.values()), this.shadowFrame);
        // 变体帧刚到（`setFillArea` 早于美术就绪）⇒ 已经建好的那批云要按新帧重贴一遍。
        // 只能就地补，**不能** `rebuildFill()`：那条路会清层重建，正在播的波次 / 淡出全丢。
        this.applyBlockVariants();
        if (!this.idleFrame) this.reset();
    }

    /**
     * 注入**整张格网**的格心坐标（`renderMap` 每帧都调，同一份 `layout.points` 直接早退）。
     *
     * 换章时坐标系换了，但 `revealed` 集合有可能碰巧一样 ⇒ `syncKeepOut` 的判等会早退，
     * 旧多边形留在旧格心上、15px 间隔整体错位。所以这里在**引用变化**的那一拍强制重描一次。
     *
     * `null` = 调用方没给（老用例 / 没有布局的退化路径）⇒ 退回「只在有内容云格上描」的旧口径。
     */
    setKeepOutPoints(points: ReadonlyMap<number, ITerritoryCloudPoint> | null): void {
        if (this.keepOutPoints === points) return;
        this.keepOutPoints = points;
        this.rebuildKeepOut();
        // 换了布局 ⇒ 地块格心也整批换了（`cloudCells` 由 `layout.points` 派生）⇒ 云块必须重铺。
        // 换章那条路 `reset()` → `clearFill()` 也会置脏；这里再标一次，防的是"换图但没 reset"
        // 的路径 —— 铺法锚在旧坐标上，云会整体偏一格。
        this.slotsDirty = true;
        // 消散层那张「擦邻居」的遮罩也吃同一套格心 ⇒ 判等缓存一并作废，逼它重画。
        this.dissolveIds.clear();
        this.syncDissolveKeepOut();
    }

    /**
     * 遍历「已揭示、且拿得到格心」的格 —— 挡云区与消散层遮罩**共用这一份**。
     *
     * 有 {@link keepOutPoints} 时按 `keepOutIds`（= `revealed`）× 全量格心来描：
     * 预告披露的 footprint 格、已占领格、随机候选格一个都不漏。
     */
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

    /**
     * 铺满整块背景所需的矩形与行列（`renderMap` 每次都会调，同指纹直接返回）。
     *
     * @param width / @param height 内容层尺寸（`territoryMapContentSize`），以 (0,0) 为中心
     * @param rows / @param columns 地图行列（决定格网相位；虚拟格点靠它延伸）
     */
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

    /**
     * 历史入口：登记"这些格配了内容"（原本用来让铺满层跳过它们）。
     *
     * ⚠️ 2026-11-27 起它**不再参与铺法**。云块层盖的是"**没解锁**的格"（{@link territoryCloudSlots}
     * 只吃「全量格心 + 已解锁集合」），跟"这格有没有配内容"无关 —— 内容格照样要先盖着雾，
     * 解锁那一刻靠逐格云播消散 + 挡云区挖孔露出来。
     *
     * 保留这个入口只为不打断调用点（`TerritoryMapView.syncClouds` 每章喂一次）与老用例；
     * 触发重铺的职责已经交给 {@link setKeepOutPoints}（格心整批换了）与 `syncKeepOut`
     * （已解锁集合变了），所以这里**不重建** —— 重建只会拿同一份输入白造一遍几百个精灵。
     */
    setFillOccupied(cellIds: readonly number[]): void {
        const next = new Set<number>(cellIds ?? []);
        if (sameSet(next, this.fillOccupied)) return;
        this.fillOccupied = next;
    }

    /**
     * 重算云块并重建节点。
     *
     * 2026-11-27 起云块**只铺未解锁的地块**（+ 贴着地块的那圈装饰云），不再铺满整块内容层，
     * 也不再按蜂窝格距密铺 —— 详见 {@link territoryCloudSlots}。锚点是「**地块**格心 +
     * 已解锁集合」，与内容层尺寸无关；`setFillArea` / `setFillOccupied` 只是历史入口，
     * 真正触发重建的是 `setKeepOutPoints` / `syncKeepOut` 置的 {@link slotsDirty}。
     */
    private rebuildFillPoints(): void {
        const next = territoryCloudSlots(
            this.slotAnchors(), this.keepOutIds, TERRITORY_CLOUD_SCALE, this.slotPockets,
            // 全量格网：预告 footprint 的格画成地块却不在 `cloudCells` 里，云照样盖得到它们
            // ⇒ 「压住 ≥50% 换变体图」必须用这份更宽的集合判（见 `territoryCloudSlots` 第 5 参）。
            this.keepOutPoints);
        // 全图激活那一帧：新铺法是 **0 朵**（都解锁了，没有东西可盖），但"雾散"这段演出
        // 恰恰要拿**现在还在画的这批云**去淡（拉远 1.1s + 淡出 2s + 拉回 0.7s）。
        // 这一帧冻结重建 —— 不冻结的症状是：全图激活的瞬间云「啪」地全没，2s 雾散变成 0 帧，
        // 只剩一个空镜头。淡完 `fillDismissed` 之后自然放行（那一帧整层已经 `active = false`）。
        // 回退 / 撤销解锁同理：那时 `dismiss` 时钟已被 `sync` 收掉，这里不再冻结，按新集合重铺。
        if (next.length === 0 && this.slots.length > 0 && !this.fillDismissed
            && (this.dollyElapsed >= 0 || this.fillFadeElapsed >= 0)) return;
        this.slots = next;
        // `fillPoints` 与 `fillSprites` 必须**同下标**（`prepareFillWave` 靠它算"离地块多远"）。
        this.fillPoints = this.slots.map(slot => ({ x: slot.x, y: slot.y }));
        this.rebuildFill();
    }

    /**
     * 云块铺法的锚点 = **地块**（`cloudCells`）格心。
     *
     * 🔴 2026-11-27 第三轮：不再用 `layout.points`（全量格网）。格网里没有地块的空位
     * （章节图 400 格里 ~280 格没内容）本来就不该有云 —— 用户截图红框
     * 「这里应该是空的，云层底下没有未解锁的地块」。贴近地块的那一圈由模型自己留（蓝框）。
     */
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

    /**
     * 编出波次的雾有多少朵（`0` = 编不出波、整层一条曲线；用例用）。
     *
     * 正常全解锁 ⇒ 等于 {@link fillCloudCount}；`0` 只应出现在"没有地块坐标"的退化路径上。
     */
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

    /**
     * 整章云散**是否还在演**（镜头拉远 + 铺满层逐朵淡出，见 {@link startDismiss}）。
     *
     * 页面用它决定「这一帧能不能换图」：`TerritoryMapView.syncGrid` 换章第一件事就是
     * `reset()`，云一散场就被掐掉 —— 「SVG 合并之后，完成章节云层消散的动画
     * 没有了」就是这条。`fillDismissed` 之后才算播完（淡完了才 `active = false`）。
     */
    get dismissing(): boolean {
        if (this.dollyElapsed >= 0) return true;
        return this.fillFadeElapsed >= 0 && !this.fillDismissed;
    }

    /**
     * 本章通关状态。按每帧重算结果写入，不能只执行一次动作。
     *
     * 已通关时由 territoryCloudClearAction 决定散场方式；
     * cleared 为 false 时撤掉标记，避免换章不重建网格时残留上一章状态。
     * 只有首次通关才播动画，持久已通关的章节直接收雾。
     *
     * @param cleared 本章是否已通关
     * @param animate 这一拍是否刚通关，切回旧章时恒为 false
     */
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
        if (action === 'animate') this.startDismiss();
        else if (action === 'instant') this.dismissFillNow();
    }

    /**
     * 把铺满层**直接收掉**（不演散场）—— 「进这一章的时候它本来就该是散开的」那一路。
     *
     * 只写终态：镜头不回拉（`dollyElapsed = -1`）、不编波次（`fillFadeElapsed = -1`）、
     * 铺满层判为已退（`fillDismissed = true` ⇒ `applyFillActive` 会把整层 `active = false`）。
     * 与演完散场之后的终态**完全一致**，所以后续每一拍 `sync` 都当它已经收过了。
     */
    private dismissFillNow(): void {
        this.dollyElapsed = -1;
        this.fillFadeElapsed = -1;
        this.fillDismissed = true;
        this.applyFillActive();
    }

    /**
     * 镜头「拉远程度」：0 = 初始高度、1 = 整张图入画。
     *
     * 没在演时恒 0（= 初始高度），地图视图可以无脑每帧拿它当插值参数。
     */
    get dollyZoom(): number {
        return this.dollyElapsed >= 0 ? territoryCloudDollyZoom(this.dollyElapsed) : 0;
    }

    /** 本次散场用的「整张图入画」倍率（≤ 1）；`1` = 没有余量、不演镜头。 */
    get dollyScale(): number {
        return this.dollyFitScale;
    }

    /**
     * 注入「整张图刚好入画」的倍率（页面按视口与包围盒算好，`territoryCloudDollyFitScale`）。
     *
     * 演出**中途不接受改写**：倍率一变，`dollyZoom` 插出来的倍率就会跳一下
     * （表现为拉远到一半忽然又缩一下）。换章由 `reset()` 清掉，那时演出本来就断了。
     */
    setDollyFitScale(scale: number): void {
        if (this.dollyElapsed >= 0) return;
        const value = Number.isFinite(scale) && scale > 0 ? scale : 1;
        this.dollyFitScale = Math.min(1, value);
    }

    /**
     * 按「这一帧露出哪些格」同步云与挡云区。**幂等**，可每帧调。
     *
     * 三种走向：
     * · 格位没露出来 ⇒ 盖着静止云（首次则建节点）；
     * · 格位刚刚露出来（上一帧还盖着）⇒ 挪进消散层、就地播一次消散，**不再待机**；
     * · 格位早就露出来 ⇒ 什么都不做。
     *
     * 进页面 / 换章的首帧天然不会误播消散：`shown` 是空的 ⇒ 已露出的格走
     * "早就露出来"那条，直接跳过。
     *
     * @param pockets 「被地块包围」的未解锁格（`territoryCloudPocketCells`）。这些格子的云
     * **搬到页面级云洞层**：不吃挡云区的反向擦除、压在 UI 之上（②）。
     * @param isActivated 「这一格已经**激活**」的探针 —— 铺满层收官的判据。
     * **必须**传（只服务端确认过的解锁/占领/通关才算），省略就退回 `revealed`
     * 口径 ⇒ 前沿可买但还没买的随机格会把收官提前（见 {@link activatedProbe}）。
     */
    sync(
        cells: readonly ITerritoryCloudCell[],
        revealed: ReadonlySet<number>,
        pockets: readonly number[] = [],
        isActivated?: (cellId: number) => boolean,
        isInitialCellSync = false,
    ): void {
        const layer = this.layer;
        if (!layer?.isValid) return;
        this.cells = cells;
        this.activatedProbe = isActivated ?? null;
        // 云块铺法的锚点就是这批地块 ⇒ 换了地块（换章 / 换图）必须重铺。
        // `cloudCells` 是**复用数组**（引用不变、内容会变），所以比长度 + 首尾 id 也靠不住；
        // 换章那条路 `setKeepOutPoints`（新 `layout.points` 引用）与 `reset()` 都会置脏，够用。
        this.slotPockets = pockets;
        if (!this.idleFrame) {
            this.reset();
            return;
        }
        // 全地图解锁 ⇒ 整片云收工「只有全地图解锁后才展示」。
        // 光靠挡云区也能擦干净格位，但**内容层留白那圈虚拟云**没有对应的已解锁格，
        // 不显式收掉就会在"全解锁"后还挂着一圈雾 —— 影子同理，要跟着一起收。
        //
        // 两轮：
        // · 第一轮：收工从"瞬间 `active = false`"改成一条淡出时间轴；
        // · 第二轮（本次）：判据从 `revealed` 换成「全部内容格**已激活**」，且开场先演镜头
        // （拉远 → 雾淡 → 拉回）。这里只负责"起跑 / 取消"，推进在 `step` 里。
        if (this.dismissForced || this.isMapCleared(revealed)) {
            // 幂等：已经在淡的那一遍不会被后面的 `sync` 重置（`renderMap` 会反复调）。
            if (!this.fillDismissed && this.fillFadeElapsed < 0 && this.dollyElapsed < 0) {
                this.startDismiss();
            }
        } else if (this.fillDismissed || this.fillFadeElapsed >= 0 || this.dollyElapsed >= 0) {
            // 回退（撤销解锁 / 服务端快照改口径）：与消散的 `cancelDissolve` 同态度 ——
            // **回退不该有动画**，整层立刻复原到全不透明，镜头（若有）也立刻收。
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
        // 云块重建必须排在 `syncKeepOut` **之后**（它要读这一帧最新的已解锁集合）。
        // 只在集合变过的那一帧重建：铺法是几百朵 × 几百格的扫描，不能每帧算。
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
            const existing = this.sprites.get(cellId) ?? null;
            if (!revealed.has(cellId)) {
                const sprite = existing ?? this.createCloud(cellId);
                this.placeCloud(cellId, cell);
                // 回退（撤销解锁 / 服务端快照改口径）：这一格又没露出来 ⇒
                // 立刻取消消散、挪回云层、恢复静止帧。
                // 走 `cancelDissolve` 而不是直接 delete：云洞那朵是从云洞层借来的临时节点，
                // 取消时必须销毁（云洞层会自己重建一朵新的），否则原地留一颗孤儿云。
                this.cancelDissolve(cellId);
                if (sprite.node.parent !== layer) sprite.node.setParent(layer);
                this.restoreShadow(cellId);
                this.applyIdle(cellId);
                // 🔴 2026-11-27：地图上的云改由**云块层**（{@link slots}，未解锁区平铺）负责，
                //    这一层的逐格云一律收起 —— 但**节点要留着**：它是解锁消散的替身
                //    （`startDissolve` 起手会把节点点亮、挪进消散层播两帧，收尾再隐身）。
                //    删掉这层会连带删掉"雾散"的表现，只留下遮罩硬切。
                this.setCloudVisible(cellId, false);
                this.shown.add(cellId);
                continue;
            }
            // 已经在散的那朵：让它自己播完，别在这里收（否则最后一帧看不见"散"）。
            if (this.dissolving.has(cellId)) continue;
            if (!this.shown.has(cellId)) {
                if (existing?.node?.active) existing.node.active = false;
                continue;
            }
            this.shown.delete(cellId);
            if (isInitialCellSync) this.setCloudVisible(cellId, false);
            else this.startDissolve(cellId, cell);
        }
        // 布局里没有的格（换章后旧图残留）⇒ 回收，别留一堆孤儿节点在图外飘。
        for (const cellId of this.sprites.keys()) {
            if (seen.has(cellId)) continue;
            this.recycle(cellId);
        }
        this.batching = false;
        // 消散集合可能刚变过（回退 / 回收）⇒ 让消散层的挡云区跟上。
        this.syncDissolveKeepOut();
    }

    /**
     * 判断全图内容格是否都已激活，决定铺满层是否收掉。
     *
     * 分母只取有内容的 cells，不能用格网总数；分子用 activatedProbe，
     * 不能用 revealed，后者包含尚未激活的前沿随机格。
     * 云团自身的消散仍按露出判定，不能改成激活判定。
     */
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

    /**
     * 开场：全图打通的这一帧。
     *
     * · 有拉远余量（`dollyFitScale < 1`，页面量过视口）⇒ 先演镜头：拉远到位后**才**起淡出，
     * 淡出放慢到 {@link TERRITORY_CLOUD_DOLLY_FADE_SECONDS}；
     * · 没余量 / 页面没注入视口（单测、极小图）⇒ 直接走默认 0.5s 淡出，不锁玩家输入。
     */
    private startDismiss(): void {
        if (this.dollyFitScale < 1) {
            this.dollyElapsed = 0;
            return;
        }
        this.beginFillFade(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    }

    /**
     * 起跑一条铺满层退场时间轴（**唯一入口**：默认档与演出档都从这里进）。
     *
     * 三件事绑在一起做，少一件就有一条路径没编波：
     * ① 定总时长（之后不再改，见 {@link fillFadeSeconds}）；
     * ② 时钟归零；
     * ③ 编波次（{@link prepareFillWave}）—— 必须在这一刻编：全解锁后地块位置已是终态，
     * 而"离地块多远"正是波的唯一依据。
     */
    private beginFillFade(seconds: number): void {
        this.fillFadeSeconds = Number.isFinite(seconds) && seconds > 0
            ? seconds
            : TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.fillFadeElapsed = 0;
        this.prepareFillWave();
    }

    /**
     * 铺满层的 `active` —— **唯一的写入口**（退场收尾 / 回退复原 / 重建都走它）。
     *
     * 退场**过程中**仍是 `true`（要画，只不过越来越透）；只有淡完了才 `active = false`。
     *
     * 还要**有节点**才算在展示（与 {@link rebuildFill} 同一个公式）：只看 `fillDismissed`
     * 的话，节点被清空而没人重建时这一层是"开着但空着"—— 画面是整片裸底图，而 `fillVisible`
     * 依然读 `true`（chapter02 那条就是这么骗过所有人的）。宁可这里说 `false`。
     */
    private applyFillActive(): void {
        const show = !this.fillDismissed && this.fillSprites.length > 0;
        if (this.fillLayer?.isValid && this.fillLayer.active !== show) this.fillLayer.active = show;
        if (this.fillShadowGroup?.isValid && this.fillShadowGroup.active !== show) {
            this.fillShadowGroup.active = show;
        }
    }

    /**
     * 按「这一朵到最近地块的距离」编出每朵的波次（写进 {@link fillWaveOrders}）。
     *
     * 参照物取最近**地块格心**
     *
     * 雾本来就是"盖住没解锁的格"，它的空间语义只有一种参照物 —— 地块。铺满层还铺到了
     * 内容层留白那圈（`TERRITORY_MAP_CONTENT_PADDING`），那圈离地块最远，正好是"最后才散"的那部分。
     *
     * 只在铺满时编一次
     *
     * 几百朵 × 几百格 = 十几万次距离计算。它是**全解锁那一刻**的静态量（地块位置此后不变），
     * 每帧重算是白烧 CPU。重建铺满层 / 换章会清空这个数组（见 `rebuildFill` / `clearFill`）。
     *
     * 退化：没有地块坐标（`cells` 空）或全部距离为 0（雾与地块完全重合）⇒ 保持空数组，
     * 视图退回"整层一条曲线"的老口径 —— 单测与极小图的路径靠它兜底。
     */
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

    /**
     * 写铺满层的**整层**不透明度（`0~1` → `Sprite.color.a` 的 `0~255`）——
     * 回退复原 / 收工归零 / 编不出波时的兜底都走它。
     *
     * 不再给整层挂 `UIOpacity`
     *
     * 老口径给整层挂一个 `UIOpacity` 写同一个 alpha ⇒ 几百朵雾**同一帧**起淡、同一帧淡完，
     * 屏幕上是"整层灰一起变薄"。目标是「从靠近地块的云雾先消失，离地块远的消失的慢」，
     * 那就只能**逐朵**写 —— 而逐朵挂组件会让每个节点退出静态合批（几百个组件只为这 2s），
     * 所以改走 `Sprite.color.a`（与消散同一套做法，见 {@link writeOpacity}）。
     *
     * 影子在**另一个节点**里（`fillShadowGroup` 住在全局影子层），必须一起写 ——
     * 只淡云体不淡影子，退场那几秒里地图上会浮着一层灰。
     */
    private writeFillOpacity(value: number): void {
        for (const sprite of this.fillSprites) this.writeOpacity(sprite, value);
        for (const sprite of this.fillShadowSprites) this.writeOpacity(sprite, value);
    }

    /**
     * 逐朵写不透明度（时间轴上的一帧）—— 每朵按自己的窗口算，见
     * {@link territoryCloudFillWaveOpacity}。
     *
     * 编不出波（{@link fillWaveOrders} 与云朵数对不上）时整层退回一条曲线：
     * 宁可"没有扩散感"，也不要让某一朵停在半透明上。
     */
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
            this.writeOpacity(sprites[index], value);
            const shadow = shadows[index];
            if (shadow) this.writeOpacity(shadow, value);
        }
    }

    /** 推进铺满层的退场时间轴（在 `step` 里每帧调）。 */
    private stepFillFade(delta: number): void {
        if (this.fillFadeElapsed < 0 || this.fillDismissed) return;
        this.fillFadeElapsed += delta;
        // 收工只看**整条时长**：最慢那一朵的窗口右端正好等于它（见 wave 窗口的推导），
        // 所以"时间到"与"全都淡完"是同一时刻，不会出现"还有一朵没淡完就被收起来"。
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

    // ============================================================
    // 待机波动（铺满层的"常驻呼吸"）
    // ============================================================

    /**
     * 推进「静态云待机波动」（在 `step` 里每帧调，排在铺满层退场之后）。
     *
     * 节奏：一道波从左往右逐列扫过去；**还没扫到最右边，下一道波已经从左边起手**
     * （交叠 {@link TERRITORY_CLOUD_IDLE_OVERLAP_SECONDS} 秒）⇒ 屏幕上没有全静的帧。
     * 波与波之间换一批云（`round` 递增），两波同时在跑时**互不共用云**（`exclude`）。
     * **不是**每朵云各转各的循环：整片几百朵同时呼吸会读成"屏幕在闪"。
     *
     * 调度本身是模型里的 {@link territoryCloudIdleTick}（纯函数、可单测）；这里只做三件事：
     * 拿一拍的结果 → 把收工的波批回基准位 → 按新调度摆姿态。
     *
     * 两处必须停摆：
     * · 退场淡出 / 已退完 —— 淡出在写 `Sprite.color.a`、消散在写同一个节点的坐标与缩放，
     *   再摆一套待机就是两个时间轴抢同一只节点（症状：云一边淡一边抖）；
     * · 没有铺满层 —— 全解锁后整层 `active = false`，还在写坐标纯属白烧 CPU。
     */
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

    /**
     * 把这一波此刻的姿态写进节点。
     *
     * 只遍历调度里的 `units`（一条波十来列 × 2~5 朵 ≈ 几十朵，两条最多百来朵），
     * 不遍历几百个 `fillSprites` —— 没被抽中的云这一帧一个属性都不该被写（写了就退出静态合批）。
     * 影子与云体同坐标同缩放（两张图同画布同锚点），只摆云体会让云动而影子不动。
     */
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
                this.moveNode(body.node, x, slot.y);
                this.writeScale(body, scale);
                const shadow = shadows[index];
                if (shadow?.node?.isValid) {
                    this.moveNode(shadow.node, x, slot.y);
                    this.writeScale(shadow, scale);
                }
            }
        }
    }

    /**
     * 收一波：动过的云**批量批回基准位**。
     *
     * 不能只靠 `p = 1` 那一帧的 0 / 1 —— 一波时长末尾留了起手抖动的尾巴，
     * 最后一朵可能只走到 `p = 0.99`；而且中途被打断（退场 / 重建）时 `p` 根本没到 1。
     * 交叠之后这一步更要紧：下一波可能刚好抽到同一朵（那时它已经不在活波里，会被释放回池子）。
     */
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
                this.moveNode(body.node, slot.x, slot.y);
                this.writeScale(body, TERRITORY_CLOUD_SCALE);
            }
            const shadow = shadows[index];
            if (shadow?.node?.isValid) {
                this.moveNode(shadow.node, slot.x, slot.y);
                this.writeScale(shadow, TERRITORY_CLOUD_SCALE);
            }
        }
    }

    /**
     * 铺满层换了节点（解锁一格的代价就是几百个节点全重建）⇒ 把在跑的波按**新下标**重挂。
     *
     * 关键：**时钟不归零、波次不回退**。归零的话每解锁一次那几道波就从最左列重来，
     * 实机是"波永远扫不到右边"（战斗中几秒就解锁一格）。节点是新建的、本来就在基准位，
     * 所以这里补一帧当前姿态即可 —— 被抽中的云直接落到它该在的相位上。
     *
     * 两条波要**按顺序**重编（新波是排除了旧波占着的云才编出来的，顺序反了就编不出同一条波）。
     */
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

    /**
     * 推进「全解锁镜头散场」的时钟（在 `step` 里每帧调）。
     *
     * 它只管**自己这只表**和「什么时候起淡」：
     * · `elapsed >= 拉远时长` 那一帧起淡，时长切到 2s（见 {@link beginFillFade}）；
     * · 到总时长收工 ⇒ `dollyElapsed = -1`（`dollyActive` 变 false、`dollyZoom` 回到 0），
     * 地图视图看到它变 false 就会把 `MapLayer` 还原、放开输入。
     */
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
        // ⇒ 起淡那一帧就能写出第一个不透明度，不会白等一帧。
        this.stepDolly(delta);
        // 铺满层的退场要排在消散的早退之前：全解锁那一帧可能没有任何朵在消散
        // （存档进来就是全解锁的），此时也得有人把雾淡掉。
        this.stepFillFade(delta);
        // 待机波排在退场之后：淡出期间它自己会停摆（两个时间轴不许抢同一个节点）。
        this.stepCloudIdle(delta);
        if (!this.dissolving.size) return;
        this.batching = true;
        this.stepDissolve(delta);
        this.batching = false;
        this.syncDissolveKeepOut();
    }

    /** 整体复位（换章 / 页面收起）：销毁全部云节点、清空挡云区与铺满层。 */
    reset(): void {
        // 云洞那朵消散中的云已经挪出云洞层（住在消散层里）⇒ 不在这两张表里，得单独销毁。
        for (const track of this.dissolving.values()) {
            this.destroyTrackNodes(track);
            this.destroyBurstNodes(track);
        }
        for (const sprite of this.sprites.values()) {
            if (sprite.node?.isValid) sprite.node.destroy();
        }
        for (const sprite of this.shadowSprites.values()) {
            if (sprite.node?.isValid) sprite.node.destroy();
        }
        this.sprites.clear();
        this.shadowSprites.clear();
        this.shown.clear();
        this.dissolving.clear();
        this.cells = [];
        // 换章 / 收起 ⇒ 「通关所以整片散」这个意图作废（新一章有它自己的雾）。
        this.dismissForced = false;
        this.clearKeepOut();
        this.clearFill();
        this.clearPocket();
        this.syncDissolveKeepOut();
    }

    // ============================================================
    // 挡云遮罩
    // ============================================================

    /** 挡云范围只在**已解锁集合**变化时重画（每秒都重画几百个多边形是纯浪费）。 */
    private syncKeepOut(revealed: ReadonlySet<number>): void {
        if (sameSet(revealed, this.keepOutIds)) return;
        this.keepOutIds.clear();
        for (const id of revealed) this.keepOutIds.add(id);
        this.rebuildKeepOut();
        // 云块铺的就是"未解锁区域" ⇒ 已解锁集合一变，铺法整体要重算（见 `rebuildFillPoints`）。
        this.slotsDirty = true;
    }

    /**
     * 重画挡云模具：每个已揭示格画一个「地块轮廓外扩 15px」的六边形。
     *
     * 位置用**格面中心**（布局点 + `HEX_GRID_CONTENT_LIFT`），与地块同源 ——
     * 少加这一下，擦除区会整体低 12.5px，上边缘的云会压到地块。
     *
     * 遍历范围见 {@link forEachKeepOutCell}：**所有已揭示格**，不只是有内容云的那些格。
     */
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

    /**
     * 把一个格的「地块轮廓外扩 15px」描进模具（`rebuildKeepOut` / 消散层共用）。
     *
     * 基准点是**格面中心**（`cell.y + HEX_GRID_CONTENT_LIFT`），不是节点位置：地皮图锚在
     * 整图中心，图心比格面中心低 12.5；而多边形是"格面 + 下方 2.5D 侧壁"外扩来的。
     */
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

    /**
     * 消散层的挡云区：**已解锁格**（= `keepOutIds`）里，**正在消散的那些格不画**。
     *
     * 于是消散中的那朵云：在自己那一格上完整地播（不吃擦除），溢出到邻居地块的部分照旧被擦
     * 15px —— 用户第三轮：「这部分的云朵也要与地块有间隔，且图层在地块的上方」。
     */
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

    /**
     * 批量期间只记账、批末统一重画（见 `batching`）；单独调用（公开的 `startDissolve`）就立即重画。
     */
    private syncDissolveKeepOutDeferred(): void {
        if (this.batching) return;
        this.syncDissolveKeepOut();
    }

    // ============================================================
    // 铺满背景（虚拟格点）
    // ============================================================

    /** 按 `fillPoints` 重建铺满层（几百个静态 Sprite；只在尺寸 / 行列 / 已盖格变化时走）。 */
    private rebuildFill(): void {
        const layer = this.fillLayer;
        if (!layer?.isValid) return;
        this.clearLayerNodes(layer, this.fillShadowGroup);
        this.fillSprites.length = 0;
        this.fillShadowSprites.length = 0;
        // 节点换了 ⇒ 上一套波次（与旧数组同下标）作废，等下一次起淡重编。
        this.fillWaveOrders = [];
        const group = this.fillShadowGroup?.isValid ? this.fillShadowGroup : null;
        // 云块坐标已经是**节点坐标**（模型里算好了重心偏移），这里不许再加任何偏移 ——
        // 加一次就是整片云往下漂 21.5px，正好压在下一排地块上。
        for (const slot of this.slots) {
            const body = this.createSprite(layer, 'CloudFill', this.blockVariantFrame(slot.variant), TERRITORY_CLOUD_SCALE);
            body.node.setPosition(slot.x, slot.y, 0);
            this.fillSprites.push(body);
            if (!group) continue;
            // 影子与云体**同坐标同缩放**：两张图同画布 200×240、同锚点，不用任何补偿。
            // 「一朵白云对一个影子、间隔固定」就是靠这一条（用户 2026-11-27 第 5 条）。
            // 帧要跟变体**同下标**：`cloud_shadow_N` 是 `cloud_body_N` 同一刀切出来的另一半。
            const shadow = this.createSprite(group, 'CloudFillShadow', this.blockVariantShadow(slot.variant), TERRITORY_CLOUD_SCALE);
            shadow.node.setPosition(slot.x, slot.y, 0);
            this.fillShadowSprites.push(shadow);
        }
        // 变体图是「云体+影子」的合并图 ⇒ 用它的那几朵要收掉独立影子（不重建也能对上：
        // `rebuildFill` 之后下标就稳定了，直接按 `slots` 走一遍）。
        this.applyBlockVariants();
        // 退完场之后再重建（换章后尺寸变了）不许把雾又点亮 —— 与 `applyFillActive` 同口径。
        const show = this.slots.length > 0 && !this.fillDismissed;
        layer.active = show;
        if (group) group.active = show;
        // 节点全换了 ⇒ 待机波按新下标重挂（时钟不归零，否则每解锁一格那道波就从头再来）。
        if (show) this.rebindIdleWave();
        else this.resetIdle();
        // 退场**中途**重建（换章同尺寸、只换了已盖格）：新节点是默认全不透明，
        // 不补这一笔就会"啪"地又亮起来 —— 重编波次后按当前已用时重画一帧。
        if (show && this.fillFadeElapsed >= 0) {
            this.prepareFillWave();
            this.applyFillWave(this.fillFadeElapsed);
        }
    }

    /**
     * 某一朵云块该用哪张**云体**帧。
     *
     * `variant = 0` ⇒ 完整云体；`1..4` ⇒ `cloud_body_N`。变体帧缺张 / 美术没给
     * ⇒ **退回完整云体**（这条路必须静默：缺图时云照样盖住未解锁区，只是不让位）。
     */
    private blockVariantFrame(variant: number): SpriteFrame | null {
        if (!(variant > 0)) return this.idleFrame;
        return this.blockBodyFrames[variant] ?? this.idleFrame;
    }

    /** 同一朵的**影子**帧：与云体**同下标**配对（五张影子的缺口各不相同，不能借 0 号）。 */
    private blockVariantShadow(variant: number): SpriteFrame | null {
        if (!(variant > 0)) return this.shadowFrame;
        return this.blockShadowFrames[variant] ?? this.shadowFrame;
    }

    /**
     * 把第 `index` 朵云块写成它自己的变体（幂等）。
     *
     * 体与影**一起换**：`cloud_body_N` / `cloud_shadow_N` 是同一刀拆出来的两半，
     * 只换体不换影，露出来的影子会保持完整轮廓 —— 读起来像"云缺了一块、影子还圆着"。
     */
    private writeBlockVariant(index: number, variant: number): void {
        const body = this.fillSprites[index];
        if (body?.node?.isValid) {
            const frame = this.blockVariantFrame(variant);
            if (frame && body.spriteFrame !== frame) body.spriteFrame = frame;
        }
        const shadow = this.fillShadowSprites[index];
        if (shadow?.node?.isValid) {
            const frame = this.blockVariantShadow(variant);
            if (frame && shadow.spriteFrame !== frame) shadow.spriteFrame = frame;
            if (!shadow.node.active) shadow.node.active = true;
        }
    }

    /** 按当前 `slots` 把所有云块的变体重贴一遍（重建后 / 变体帧晚到时各走一次）。 */
    private applyBlockVariants(): void {
        const count = Math.min(this.slots.length, this.fillSprites.length);
        for (let i = 0; i < count; i += 1) {
            this.writeBlockVariant(i, this.slots[i].variant);
        }
    }

    private clearFill(): void {
        const layer = this.fillLayer;
        if (layer?.isValid) this.clearLayerNodes(layer, this.fillShadowGroup);
        this.fillSprites.length = 0;
        this.fillShadowSprites.length = 0;
        this.fillPoints = [];
        // 云块本身也要作废（节点已经销毁）：留着旧数组会让 `rebuildFillPoints` 的"全解锁冻结"
        // 判据误判成"还有云在画"，换章后就一直不重铺。
        this.slots = [];
        this.slotsDirty = true;
        this.fillKey = '';
        // 行列 / 宽高 **都不撤**：它们是"内容层多大"这件事实，换章后又没变（底部补云带还要用）。
        // 但**节点没了** ⇒ 重铺的职责在这一帧的 `setKeepOutPoints`（置 `slotsDirty`）+ `sync`。
        // 铺满层整个作废 ⇒ 退场时间轴也一并回到"从没淡过"（波次同理，节点都换了）。
        this.fillFadeElapsed = -1;
        this.fillDismissed = false;
        this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.fillWaveOrders = [];
        // 快照里没有在演的散场（换章时地图视图会跟着还原镜头）。
        this.dollyElapsed = -1;
        this.resetIdle();
    }

    // ============================================================
    // 云洞（被地块包围 ⇒ 搬到页面顶层、不裁剪、少放几朵）
    // ============================================================

    /**
     * 同步云洞 → 重建那几朵云。
     *
     * 三版口径（第三轮）：
     * · **不裁剪**（正像遮罩已撤，云不再被切成白色六边形）；
     * · **减少数量**：每个洞格只放**一朵**（原来是「洞格 + 六邻」7 朵）；
     * · **轻微缩小**：`TERRITORY_CLOUD_POCKET_SCALE`，留出与地块的观感空隙；
     * · 图层仍在**页面根**（压在地块与 UI 之上）。
     *
     * 洞格解锁 ⇒ 那朵云要**原地消散**，不许凭空消失
     *
     * 老口径里洞格一旦解锁，`rebuildPocket` 会把它连节点一起销毁，同一帧解锁区那朵（1.0 倍）
     * 又被 `startDissolve` 点亮 ⇒ 实机是"一朵小云凭空没 + 一朵大云凭空来"。现在先把要走的
     * 那朵挪进消散层转成一条消散轨道（倍率仍是 0.6），再重建剩下的洞格。
     */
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
            // 时云本来就该消失，不值得播一段消散。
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
        this.clearLayerNodes(pocket, this.pocketShadowGroup);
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
            // 名字带 cellId：洞格解锁时得靠它把"要走的那一朵"从一堆同款云里认出来。
            const body = this.createSprite(pocket, `CloudPocket_${cell.cellId}`, this.idleFrame, scale);
            body.node.setPosition(cell.x, y, 0);
            this.pocketSprites.push(body);
            if (!group) continue;
            const shadow = this.createSprite(group, `CloudPocketShadow_${cell.cellId}`, this.shadowFrame, scale);
            shadow.node.setPosition(cell.x, y, 0);
            this.pocketShadowSprites.push(shadow);
        }
        // 刚建完就先对齐一次：`step` 里那次要到下一帧才跑，中间会闪一帧"云在错位置"。
        this.syncPocketTransform();
    }

    /**
     * 把一个刚解锁的洞格的云转成消散：挪进消散层 + 记一条轨道（倍率仍是云洞那档）。
     *
     * · 消散层的挡云区会把"正在消散的格"排除，云在自己那格上完整地散；
     * · 云洞那朵缩到 0.6 倍只有 120px 宽，本来就够不着邻居那圈 15px 擦除区 ⇒ 不会被削边；
     * · 两个层用的是**同一套地图局部坐标**（`CloudDissolveLayer` 自己也吃了 150 的内容层偏移），
     * 所以 `setParent` 不改局部坐标、云不会跳位（同 {@link startDissolve}）。
     */
    private startPocketDissolve(cellId: number, cell: ITerritoryCloudCell): void {
        if (this.dissolving.has(cellId)) return;
        const body = this.findSprite(this.pocketNode, `CloudPocket_${cellId}`);
        if (!body?.node?.isValid) return;
        const shadow = this.findSprite(this.pocketShadowGroup, `CloudPocketShadow_${cellId}`);
        this.shown.delete(cellId);
        const layer = this.dissolveLayer;
        if (layer?.isValid && body.node.parent !== layer) body.node.setParent(layer);
        const group = this.dissolveShadowGroup;
        if (shadow?.node?.isValid && group?.isValid && shadow.node.parent !== group) {
            shadow.node.setParent(group);
            if (!shadow.node.active) shadow.node.active = true;
        }
        const track = this.beginTrack(
            cellId,
            body,
            shadow ?? null,
            true,
            TERRITORY_CLOUD_SCALE * TERRITORY_CLOUD_POCKET_SCALE,
            cell,
        );
        const pose = this.poseAt(0);
        if (pose) this.applyDissolve(track, pose);
        this.syncDissolveKeepOutDeferred();
    }

    private clearPocket(): void {
        this.pocketCells = new Set<number>();
        const pocket = this.pocketNode;
        if (pocket?.isValid) this.clearLayerNodes(pocket, this.pocketShadowGroup);
        this.pocketSprites.length = 0;
        this.pocketShadowSprites.length = 0;
    }

    /**
     * 注入「内容层偏移」—— 由 `TerritoryMapView.applyContentShift` 每次现算后写进来。
     *
     * 两份留白都是运行时值，这个数**不能缓存成常量**，也不能在云层这边自己再算一遍
     * （算就会算成缺省值，见 {@link contentShiftY} 的注释）。
     *
     * 幂等：值没变直接返回，避免每帧 `syncContentSize` 都触发一次对齐。
     */
    setContentShiftY(shift: number): void {
        const value = Number.isFinite(shift) ? shift : territoryMapContentShiftY();
        if (value === this.contentShiftY) return;
        this.contentShiftY = value;
        this.syncPocketTransform();
    }

    /**
     * 让云洞层每帧对齐 MapLayer 的世界位置与缩放。
     *
     * 偏移必须取注入的 contentShiftY，因为 MapLayer 的 worldPosition 不含
     * 内容层偏移；若直接对齐会使云洞整体偏低。
     */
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
            // 拿不到 `UITransform`（prefab 结构被改 / 用例桩）时按纯平移降级：宁可差一个缩放系数，
            // 也不要整层掉下去 150。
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

    // ============================================================
    // 单朵云
    // ============================================================

    /** 建一朵云（云体 + 影子），两人共用同一个落点。 */
    private createCloud(cellId: number): Sprite {
        const layer = this.layer;
        if (!layer) throw new Error('TerritoryCloudView 云层节点未绑定');
        const body = this.createSprite(layer, `Cloud_${cellId}`, this.idleFrame, TERRITORY_CLOUD_SCALE);
        this.sprites.set(cellId, body);
        const group = this.shadowGroup?.isValid ? this.shadowGroup : null;
        if (group) {
            this.shadowSprites.set(
                cellId,
                this.createSprite(group, `CloudShadow_${cellId}`, this.shadowFrame, TERRITORY_CLOUD_SCALE),
            );
        }
        return body;
    }

    /** 建一个云 Sprite 节点（`RAW` 跟帧的原始尺寸；云体 / 影子两张图同画布 ⇒ 节点尺寸天然一致）。 */
    private createSprite(parent: Node, name: string, frame: SpriteFrame | null, scale: number): Sprite {
        const node = new Node(name);
        node.layer = parent.layer;
        node.setParent(parent);
        node.addComponent(UITransform);
        const sprite = node.addComponent(Sprite);
        // 序列帧同画布（200×240）：`RAW` 让尺寸跟帧走，不用在这里写死。
        sprite.trim = false;
        sprite.sizeMode = Sprite.SizeMode.RAW;
        node.setScale(scale, scale, 1);
        if (frame && sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        return sprite;
    }

    /**
     * 摆位置（**唯一的落点公式**）。
     *
     * 落点 = 布局点 + `HEX_GRID_CONTENT_LIFT`（格面中心，与 `cellCenter` 同口径）
     * + `territoryCloudArtOffsetY(倍率)`（云体在 200×240 画布里偏上，**按倍率**压回来）。
     */
    private placeCloud(cellId: number, cell: ITerritoryCloudCell): void {
        const y = cell.y + HEX_GRID_CONTENT_LIFT + territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE);
        const body = this.sprites.get(cellId);
        if (body?.node?.isValid) this.moveNode(body.node, cell.x, y);
        const shadow = this.shadowSprites.get(cellId);
        if (shadow?.node?.isValid) this.moveNode(shadow.node, cell.x, y);
    }

    private moveNode(node: Node, x: number, y: number): void {
        if (node.position.x !== x || node.position.y !== y) node.setPosition(x, y, 0);
    }

    /** 写静止图 + 全不透明 + 原始倍率（幂等：同帧不重写，站点每秒刷新也标不脏）。 */
    private applyIdle(cellId: number): void {
        const sprite = this.sprites.get(cellId);
        const frame = this.idleFrame;
        if (!sprite || !frame) return;
        if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        this.writeOpacity(sprite, 1);
        // 消散过程中缩放被改过 ⇒ 回到待机必须复位，否则会停在一朵"半缩的云"上。
        this.writeScale(sprite, TERRITORY_CLOUD_SCALE);
        const shadow = this.shadowSprites.get(cellId);
        if (!shadow) return;
        this.writeOpacity(shadow, 1);
        this.writeScale(shadow, TERRITORY_CLOUD_SCALE);
    }

    /** 影子回到云层（回退时用：它可能跟着消散挪到了消散层）。 */
    private restoreShadow(cellId: number): void {
        const shadow = this.shadowSprites.get(cellId);
        const group = this.shadowGroup;
        if (!shadow?.node?.isValid || !group?.isValid) return;
        if (shadow.node.parent !== group) shadow.node.setParent(group);
        const frame = this.shadowFrame;
        if (frame && shadow.spriteFrame !== frame) shadow.spriteFrame = frame;
        this.writeScale(shadow, TERRITORY_CLOUD_SCALE);
    }

    /** 体 / 影一起显示或收起（云洞格的云由页面顶层那层负责，这里要收起）。 */
    private setCloudVisible(cellId: number, visible: boolean): void {
        const body = this.sprites.get(cellId);
        if (body?.node?.isValid && body.node.active !== visible) body.node.active = visible;
        const shadow = this.shadowSprites.get(cellId);
        if (shadow?.node?.isValid && shadow.node.active !== visible) shadow.node.active = visible;
    }

    /**
     * 一个解锁格起手消散：把云（和影子）挪进消散层，记一条轨道，并写起手姿态。
     *
     * 起手姿态不是"第 0 帧消散图"，而是**整朵云原样**（`index = -1`、缩放 1）——
     * 让"炸一下"的缩放先演，裂开才交给序列帧（见 `territoryCloudDissolveFrame` 的三段表）。
     */
    private startDissolve(cellId: number, cell: ITerritoryCloudCell): void {
        if (this.dissolving.has(cellId)) return;
        const sprite = this.sprites.get(cellId);
        if (!sprite?.node?.isValid) {
            this.shown.delete(cellId);
            return;
        }
        this.shown.delete(cellId);
        // 云洞格平时是收起来的（云洞层那朵顶班）⇒ 起手要先点亮，否则"散"的是空气。
        if (!sprite.node.active) sprite.node.active = true;
        // 挪出遮罩层：这一格刚进挡云区，留在里面会被自己那块"云不许碰"擦掉 ⇒ 消散看不见。
        const dissolveLayer = this.dissolveLayer;
        if (dissolveLayer?.isValid && sprite.node.parent !== dissolveLayer) {
            sprite.node.setParent(dissolveLayer);
        }
        // 影子跟着挪（进影子分组 ⇒ 仍在这朵云体之下）。
        const shadow = this.shadowSprites.get(cellId) ?? null;
        const group = this.dissolveShadowGroup;
        if (shadow?.node?.isValid && group?.isValid && shadow.node.parent !== group) {
            shadow.node.setParent(group);
            if (!shadow.node.active) shadow.node.active = true;
        }
        // 消散层的挡云区要先把这一格排除，否则起手第一帧就被擦掉。
        this.syncDissolveKeepOutDeferred();
        // 消散帧一张都没有 ⇒ 不播姿态（下一帧 `stepDissolve` 就按时间收掉）。别硬写空帧把云画成白块。
        const track = this.beginTrack(cellId, sprite, shadow, false, TERRITORY_CLOUD_SCALE, cell);
        const pose = this.poseAt(0);
        if (pose) this.applyDissolve(track, pose);
    }

    /** 记一条消散轨道（**同时**进 `dissolving`：这一帧的逐格循环靠它认出"这朵已经在散"）。 */
    private beginTrack(
        cellId: number,
        body: Sprite,
        shadow: Sprite | null,
        inPocket: boolean,
        baseScale: number,
        cell: ITerritoryCloudCell,
    ): ITerritoryCloudDissolveTrack {
        const position = body.node.position;
        const scale = Number.isFinite(baseScale) && baseScale > 0 ? baseScale : TERRITORY_CLOUD_SCALE;
        // 圆心 = **地块中心**（布局点 + 格面中心抬升），不是云节点位置 —— 云节点还额外吃了一张
        // 200×240 画布的重心偏移，直接拿它当圆心，环会比地块低 20 多 px。
        const centerY = cell.y + HEX_GRID_CONTENT_LIFT;
        const burst = this.createBurstSprite(
            `CloudBurst_${cellId}`, this.burstLayer, scale, this.dissolveFrames[0] ?? null,
        );
        const burstShadow = burst
            ? this.createBurstSprite(
                `CloudBurstShadow_${cellId}`, this.burstShadowGroup, scale, this.dissolveShadowFrames[0] ?? null,
            )
            : null;
        const track: ITerritoryCloudDissolveTrack = {
            body,
            shadow,
            burst,
            burstShadow,
            inPocket,
            baseX: position.x,
            baseY: position.y,
            centerY,
            baseScale: scale,
            elapsed: 0,
        };
        this.dissolving.set(cellId, track);
        return track;
    }

    /** 建一朵「炸开环」（体 / 影各调一次）：没有消散帧 / 没有炸开层 ⇒ 不建（降级成只缩云）。 */
    private createBurstSprite(
        name: string,
        parent: Node | null,
        scale: number,
        frame: SpriteFrame | null,
    ): Sprite | null {
        if (!parent?.isValid || !frame) return null;
        return this.createSprite(parent, name, frame, scale);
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

    /**
     * 把一帧姿态写到节点上：**云体 / 影子 / 炸开环** 三段各写一套。
     *
     * 缩放全部乘在**轨道记的起手值**上（不是节点当前值）—— 节点自身一直在变，
     * 拿它当基准会滚雪球（每帧再缩一点，半秒后就没有云了）。
     */
    private applyDissolve(track: ITerritoryCloudDissolveTrack, frame: ITerritoryCloudDissolveFrame): void {
        const body = track.body;
        if (!body?.node?.isValid) return;
        // ① 云体：**原地缩 + 淡**，全程用待机整朵图（不换帧、不位移）。
        //    用户第 2 条「云层自身同时播放快速缩小变透明的过程」——裂壳 / 碎屑交给外面的环，
        //    两件事叠在同一个节点上会读成"云先炸开又缩回去"。
        const art = this.idleFrame;
        if (art && body.spriteFrame !== art) body.spriteFrame = art;
        this.writeScale(body, track.baseScale * frame.scale);
        this.writeOpacity(body, frame.opacity);

        // ② 云自己的影子：跟着缩、比云体更早淡（云缩没了，地上不该还剩一团灰）。
        const shadow = track.shadow;
        if (shadow?.node?.isValid) {
            const shadowArt = this.shadowFrame;
            if (shadowArt && shadow.spriteFrame !== shadowArt) shadow.spriteFrame = shadowArt;
            this.writeScale(shadow, track.baseScale * frame.shadowScale);
            this.writeOpacity(shadow, frame.shadowOpacity);
        }

        // ③ 炸开环：圆心固定在地块中心，**只扩不移**。
        const burstScale = track.baseScale * frame.burstScale;
        // 环心在美术画布中心之上（见 `TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y`），
        // 缩放是绕节点原点做的 ⇒ 每帧按当前倍率把这个偏移压回来，环心才钉在地块中心。
        const burstY = track.centerY - TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y * burstScale;
        const burst = track.burst;
        if (burst?.node?.isValid) {
            const burstArt = this.dissolveFrames[frame.burstIndex] ?? null;
            if (burstArt && burst.spriteFrame !== burstArt) burst.spriteFrame = burstArt;
            this.writeScale(burst, burstScale);
            this.writeOpacity(burst, frame.burstOpacity);
            this.moveNode(burst.node, track.baseX, burstY);
        }
        // 环的影子：同一帧、同一倍率、同一圆心（美术把两张画在同一张画布上，位移一致才不会歪）。
        const burstShadow = track.burstShadow;
        if (burstShadow?.node?.isValid) {
            const burstShadowArt = this.dissolveShadowFrames[frame.burstIndex] ?? null;
            if (burstShadowArt && burstShadow.spriteFrame !== burstShadowArt) burstShadow.spriteFrame = burstShadowArt;
            this.writeScale(burstShadow, burstScale);
            this.writeOpacity(burstShadow, frame.burstOpacity);
            this.moveNode(burstShadow.node, track.baseX, burstY);
        }
    }

    /**
     * 消散收尾。
     *
     * · 解锁区那朵是**常驻节点** ⇒ 复位（缩放 / 不透明度 / 隐藏），这一格若又变回未解锁还要用；
     * · 云洞那朵是从云洞层借的**临时节点** ⇒ 直接销毁（云洞层会自己重建，留着就是一颗孤儿云）。
     */
    private settleDissolve(track: ITerritoryCloudDissolveTrack): void {
        // 炸开环是每次消散现建的临时节点 ⇒ 不分档，一律销毁。
        this.destroyBurstNodes(track);
        if (track.inPocket) {
            this.destroyTrackNodes(track);
            this.syncDissolveKeepOutDeferred();
            return;
        }
        const body = track.body;
        if (body?.node?.isValid) {
            this.writeOpacity(body, 1);
            this.writeScale(body, track.baseScale);
            this.moveNode(body.node, track.baseX, track.baseY);
            if (body.node.active) body.node.active = false;
        }
        const shadow = track.shadow;
        if (shadow?.node?.isValid) {
            this.writeOpacity(shadow, 1);
            this.writeScale(shadow, track.baseScale);
            if (shadow.node.active) shadow.node.active = false;
        }
        this.syncDissolveKeepOutDeferred();
    }

    /** 取消消散（回退 / 回收）：解锁区那朵交给调用方复位，云洞那朵直接销毁。 */
    private cancelDissolve(cellId: number): void {
        const track = this.dissolving.get(cellId);
        if (!track) return;
        this.dissolving.delete(cellId);
        this.destroyBurstNodes(track);
        if (track.inPocket) {
            this.destroyTrackNodes(track);
            return;
        }
        // 解锁区那朵的缩放 / 位置已被消散改过 ⇒ 立刻复位，别让"半缩的云"留在云层里。
        const body = track.body;
        if (body?.node?.isValid) {
            this.writeScale(body, track.baseScale);
            this.moveNode(body.node, track.baseX, track.baseY);
        }
        const shadow = track.shadow;
        if (shadow?.node?.isValid) {
            this.writeScale(shadow, track.baseScale);
            this.moveNode(shadow.node, track.baseX, track.baseY);
        }
    }

    /** 销毁一条轨道借来的节点（只用于云洞那朵 —— 解锁区那朵是常驻节点，不能销毁）。 */
    private destroyTrackNodes(track: ITerritoryCloudDissolveTrack): void {
        if (!track.inPocket) return;
        if (track.body?.node?.isValid) track.body.node.destroy();
        if (track.shadow?.node?.isValid) track.shadow.node.destroy();
    }

    /** 销毁一条轨道的炸开环（体 + 影）：这两个**永远**是现建的临时节点，任何收尾路径都要清。 */
    private destroyBurstNodes(track: ITerritoryCloudDissolveTrack): void {
        if (track.burst?.node?.isValid) track.burst.node.destroy();
        if (track.burstShadow?.node?.isValid) track.burstShadow.node.destroy();
    }

    /** 按名字找一朵云（云洞层按 `CloudPocket_${cellId}` 命名，解锁消散时要靠它定位）。 */
    private findSprite(parent: Node | null, name: string): Sprite | null {
        const node = parent?.isValid ? parent.getChildByName(name) : null;
        return node ? node.getComponent(Sprite) : null;
    }

    private recycle(cellId: number): void {
        this.cancelDissolve(cellId);
        const sprite = this.sprites.get(cellId);
        if (sprite?.node?.isValid) sprite.node.destroy();
        const shadow = this.shadowSprites.get(cellId);
        if (shadow?.node?.isValid) shadow.node.destroy();
        this.sprites.delete(cellId);
        this.shadowSprites.delete(cellId);
        this.shown.delete(cellId);
        this.dissolving.delete(cellId);
    }

    // ============================================================
    // 小工具
    // ============================================================

    /** 给已经建好的 Sprite 补帧（美术晚到时用；帧为空就跳过）。 */
    private rebindSprites(sprites: readonly Sprite[], frame: SpriteFrame | null): void {
        if (!frame) return;
        for (const sprite of sprites) {
            if (sprite?.node?.isValid && sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        }
    }

    /** 清空一个层里的云节点（影子分组是常驻节点，只清它自己的孩子）。 */
    private clearLayerNodes(layer: Node | null, group: Node | null): void {
        if (!layer?.isValid) return;
        for (const child of [...layer.children]) {
            if (child === group) continue;
            if (child.isValid) child.destroy();
        }
        if (!group?.isValid) return;
        for (const child of [...group.children]) {
            if (child.isValid) child.destroy();
        }
    }

    /**
     * 写不透明度（值没变就不写）。
     *
     * 用 `sprite.color` 而不是给每朵云挂 `UIOpacity`：几百朵云各挂一个组件只为消散那 0.5s，
     * 而且 `UIOpacity` 会让节点退出静态合批。
     */
    private writeOpacity(sprite: Sprite, opacity: number): void {
        const value = Math.round(Math.max(0, Math.min(1, opacity)) * 255);
        if (sprite.color.a === value) return;
        this.tint.a = value;
        sprite.color = this.tint;
    }

    /** 写缩放（值没变就不写；`z` 恒 1，2D 节点不吃它）。 */
    private writeScale(sprite: Sprite, scale: number): void {
        const node = sprite.node;
        if (!node?.isValid) return;
        const value = Number.isFinite(scale) && scale > 0 ? scale : TERRITORY_CLOUD_SCALE;
        if (node.scale.x === value && node.scale.y === value) return;
        node.setScale(value, value, 1);
    }
}
