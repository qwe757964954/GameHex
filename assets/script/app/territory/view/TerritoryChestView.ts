import {
    Color,
    Graphics,
    instantiate,
    Label,
    lerp,
    Node,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Vec3
} from 'cc';
// `Label.HorizontalAlign` 在引擎声明里是 **静态值**（`static HorizontalAlign: typeof HorizontalTextAlignment`），
// 不能当类型名用（TS2702）⇒ 参数类型直接写这个枚举。
import type { HorizontalTextAlignment } from 'cc';
import {
    territoryChestBeamAlpha,
    territoryChestBodyFx,
    territoryChestCameraFx,
    territoryChestCameraZoomOf,
    territoryChestEndSeconds,
    territoryChestFlyCount,
    territoryChestFlyArriveAt,
    territoryChestFlyFx,
    territoryChestFountainFx,
    territoryChestOpenFrame,
    territoryChestPlacement,
    territoryChestRainbowFx,
    territoryChestRayFx,
    territoryChestStarFx,
    territoryChestTailFade,
    TERRITORY_CHEST_ART_METRICS,
    TERRITORY_CHEST_SPECS,
    type ITerritoryChestSpec,
} from '../model/TerritoryChestAnimation';
import type { TerritoryChestTier } from '../model/TerritoryChestTier';
// 巡逻宝箱胜利结算的读条（比例 / 档位 / 文案 / 颜色全在 model 里判，视图只画）。
import {
    TERRITORY_MONSTER_BOX_SETTLE,
    type ITerritoryMonsterBoxSettleReadout,
} from '../model/TerritoryMonsterBoxSettle';
// 非钱包类（卡牌碎片等）改道飞向底部卡牌入口，此处复用统一判断函数。
import { isTerritoryHeroRewardResId } from '../model/TerritoryHeroReward';
// 建筑归一宽度（唯一真源）：表演里那只箱子必须与地图上静止的那只**同宽**，见 `CHEST_VISIBLE_WIDTH`。
import { BUILDING_VISIBLE_WIDTH } from './TerritoryStationView';
import { TerritoryChestViewBinding } from './TerritoryChestViewBinding';
import { TERRITORY_CHEST_FX_COLORS } from './TerritoryTheme';

/**
 * 章节宝箱开箱的表现层，三档共用一套节点，参数来自 `model/TerritoryChestAnimation`。
 *
 * prefab 承载固定结构、模板、静态尺寸与节点引用（`TerritoryChestViewBinding`），
 * 代码只做每帧重绘与数据驱动写入：Graphics 光效无法序列化，飞行/喷泉槽位按奖励量实例化。
 * 节点顺序即渲染序：箱体之前的星光/光条/光晕不能被箱子遮住，喷泉位于 Stage 最上层；
 * 光柱与彩虹留在箱体之后，作为从箱口射出的背景光。
 * 镜头推进时本类负责覆盖层，地图缩放由 TerritoryMapView 通过 camera hook 同步。
 * 本类被页面复用，step(dt) 由地图视图推进，不创建 tween。
 */

/**
 * 表演里的宝箱**可见宽**（像素）—— 与地图格子上那只静止宝箱**同宽**。
 *
 * 口径「动画的节点大小需要与原宝箱静止状态的大小相近，坐标点保持一致」
 *
 * · 静止态（`territory_fixed_resource_v1`，可见 `143×113` 画布归一后）= **84 × 66.4**；
 * · 表演用补帧图闭合帧（可见 `138×110`）按本常量归一 = **84 × 67.0**。
 * 两者差 0.6px ⇒ 点击那一刻箱子「原地变身」，看不出换过图。
 *
 * 别再按「比地块建筑大一圈」取值。曾经是**可见高 132**（≈ 可见宽 117），
 * 比静止态大 1.4 倍，实机读作「点一下箱子突然弹大一圈」—— 那正是这次要修的问题。
 *
 * 复用的是 `TerritoryStationView.BUILDING_VISIBLE_WIDTH`（不是抄一个 84）：
 * 以后调建筑大小，宝箱跟着一起变，两者不会飘。**这里的"轻微放大"不由常量承担**，
 * 由弹出过冲（`TERRITORY_CHEST_POP_OVERSHOOT = 1.15`）承担 —— 静止帧严格 1:1。
 */
const CHEST_VISIBLE_WIDTH = BUILDING_VISIBLE_WIDTH;

const RAY_COLOR = TERRITORY_CHEST_FX_COLORS.ray;
const STAR_COLORS = TERRITORY_CHEST_FX_COLORS.stars;
const RAINBOW_COLORS = TERRITORY_CHEST_FX_COLORS.rainbow;

/** 一条奖励的图标输入（页面按 `resId` 查表后喂进来；查不到就是 `null`，只是没有图标）。 */
export interface ITerritoryChestIconEntry {
    readonly resId: number;
    readonly amount: number;
    readonly frame: SpriteFrame | null;
}

/**
 * 宝箱**补帧序列**（`chest_seq_0 … chest_seq_N-1`，同为 142×156）。
 *
 * 第 0 张 = 完全闭合（就是地图格子上显示的那只宝箱），最后一张 = 完全开盖（`zw_0005`）。
 * 中间帧由 `tools/gen_chest_open_frames.py` 离线烘焙 —— 两张成品图之间没有可插值的姿态参数。
 */
export interface ITerritoryChestArt {
    /** 按 `0 … N-1` 排好的帧；空数组 / 长度 1 都合法（长度 1 = 只有一张，等于不换帧）。 */
    readonly frames: readonly (SpriteFrame | null)[];
}

interface IChestParticleSlot {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly opacity: UIOpacity;
}

interface IFlySlot extends IChestParticleSlot {
    readonly label: Label;
}

// ============================================================
// 巡逻宝箱读条的几何（全部取自 `chest_time_bg.png` 的原生尺寸）
// ============================================================

/** 底槽原生尺寸（`chest_time_bg.png` = 133×16）。 */
const SETTLE_BAR_WIDTH = 133;
const SETTLE_BAR_HEIGHT = 16;
/** 填充药丸的高度 / 内缩：填充图是 129×12 ⇒ 左右各内缩 2、上下各留 2。 */
const SETTLE_FILL_INSET = 2;
const SETTLE_FILL_HEIGHT = 12;
/**
 * 整组放大倍率。
 *
 * 原生 133 宽挂在宝箱（可见宽 84）底下会显得比箱子窄一圈、数字也只有 12px 高；
 * 1.22 之后 ≈162 宽，与参考图里「条比箱子略宽」的比例一致。
 */
const SETTLE_BAR_SCALE = 1.22;
/** 条心到箱口的垂直距离（逻辑 px，负 = 下方）。箱子可见高 67 ⇒ 底沿约 -34，留 ~24px 缝。 */
const SETTLE_BAR_OFFSET_Y = -58;
/** 档位文案与条之间的间距。 */
const SETTLE_LABEL_GAP = 13;
/** 百分比数字与条右端的间距。 */
const SETTLE_PERCENT_GAP = 9;
/** 百分比数字的文本框宽（只用于排版，不裁剪；「627%」在 18px 下约 46px）。 */
const SETTLE_PERCENT_WIDTH = 96;

export class TerritoryChestView {
    /** 页面坐标系的根节点（`active = false` = 整套收起）。 */
    readonly node: Node;
    private readonly backdrop: Graphics;
    private readonly beam: Graphics;
    private readonly rainbow: Graphics;
    private readonly stage: Node;
    private readonly stars: Graphics;
    private readonly rays: Graphics;
    private readonly glow: Graphics;
    private readonly chest: Node;
    /** 宝箱美术（**一张图换帧**：闭合 → 开盖，见 `ITerritoryChestArt`）。 */
    private readonly chestArt: Node;
    private readonly chestSprite: Sprite;
    private readonly chestTransform: UITransform;
    /** 收尾淡出（与所有光效共用一个系数，见 `territoryChestTailFade`）。 */
    private readonly chestOpacity: UIOpacity;
    private readonly fountain: Node;
    private readonly flyLayer: Node;
    /** 飞向资源栏粒子的模板（`Fly/FlySlot`，prefab 里配好图标 + 数量文字 + 描边；代码只实例化）。 */
    private readonly flyTemplate: Node;
    /** 开箱喷泉粒子的模板（`Fountain/FountainSlot`，prefab 里配好 46×46 + Sprite + UIOpacity）。 */
    private readonly fountainTemplate: Node;

    private readonly fountainSlots: IChestParticleSlot[] = [];
    private readonly flySlots: IFlySlot[] = [];

    private readonly size: { width: number; height: number };
    /** 飞向的落点（页面坐标系）。页面可改；默认屏幕顶部中央。 */
    private catchX = 0;
    private catchY = 0;
    /**
     * **按资源 id 分开的落点**（页面坐标系）。没登记的资源回落到 {@link catchX}/{@link catchY}。
     *
     * 一批奖励里同时有银币（`resId 7`）和体力（`resId 9`）时，
     * 它们该分别落进资源栏的第 1 格和第 2 格 —— 共用一落点就是「两种图标全砸在同一格」，
     * 玩家看不出哪一格涨了。
     */
    private readonly catchPoints = new Map<number, { x: number; y: number }>();
    /** 某一枚图标**落进资源栏**的回调（页面据此让那一格跳一下 + **那一格**闪光，别的格不动）。 */
    private onLanded: ((resId: number, amount: number) => void) | null = null;
    /** 本次表演里通知过落地的资源 id（同一格只该被"击"一次）。 */
    private readonly landedResIds = new Set<number>();

    private art: ITerritoryChestArt = { frames: [] };
    /** 上一次真正写进 Sprite 的帧号（同帧不重复写，站点每秒刷新也标不脏）。 */
    private appliedFrame = -1;
    /**
     * 可见区中心 → 画布中心的落位补偿（屏幕像素，由 `applyChestFrames` 按缩放算好）。
     *
     * 补帧图的画布比闭合箱子高出「箱盖张开的那截」，画布中心因此比箱子的视觉中心高 21px
     * （见 `TERRITORY_CHEST_ART_METRICS`）。不补就会看到箱子沉在格子里、和静止态错位。
     */
    private chestAnchorX = 0;
    private chestAnchorY = 0;

    private spec: ITerritoryChestSpec | null = null;
    private rewards: readonly ITerritoryChestIconEntry[] = [];
    private origin = new Vec3();
    private seed = 0;
    private elapsed = -1;
    private onDone: (() => void) | null = null;
    /**
     * 奖励起飞时刻钩子（由 TerritoryMapView 注入）。
     * 在动画进度达到 spec.flyStart 时单次触发，协调顶层特效层起播。
     */
    private flyStartHook: (() => void) | null = null;
    private flyStartFired = false;
    /**
     * 本帧的**收尾淡出系数**（`1` = 正常，`0` = 全灭）。
     *
     * 用字段而不是逐层传参：`apply()` 内部 9 个 apply* 都要用它，
     * 而它每帧只算一次（`territoryChestTailFade`），传参会把 9 个签名都污染一遍。
     */
    private tailFade = 1;
    /**
     * 本帧的**对焦进度**（`0` = 宝箱在原格，`1` = 已到屏幕中央）。
     *
     * 只有 `Fly` 层用得到它：飞向资源栏的图标活在 Root（不跟镜头缩放），
     * 起点得自己按宝箱当前屏幕位置算（`origin × (1 - cameraFocus)`）。
     */
    private cameraFocus = 0;
    /**
     * 镜头**地图侧**的出口（由 `TerritoryMapView` 注入）。
     *
     * 本类只管覆盖层这一半（宝箱 + 光效），地块归地图 —— 两边必须同帧同值，
     * 否则就是 看到的问题：「只有宝箱放大、地块不动」。
     * 每帧 `applyCamera` 调一次；`stop()` 额外调 `(1, 0)` 把地图还原。
     */
    private cameraHook: ((scale: number, focus: number) => void) | null = null;
    /**
     * 本次表演实际飞行的粒子数（按**奖励总量**分三档：≤50 → 5、≤500 → 15、>500 → 30）。
     *
     * 真源是 `territoryChestFlyCount`；这里只存一份给逐帧渲染与停播判据用
     * （`territoryChestEndSeconds` 必须收到同一个数，否则 30 枚里后面的会被硬切）。
     */
    private flyCount = 0;
    /**
     * 本次表演的**镜头推近倍率**（按奖励总量 1.08 / 1.35 / 2.3）。
     *
     * 真源是 `territoryChestCameraZoomOf`，在 `play()` 里与 `flyCount` 用**同一个 `total`** 算出来
     * （两个函数各判各的档，但输入必须是同一个值 —— 分成两次累加迟早会飘）。
     *
     * 这不是参数表里的 `spec.cameraZoom`（那三档都是 2.3，现在只是上限 / 兜底）。
     * 每帧必须把它传给 `territoryChestCameraFx` 的第三个参数，否则弱档也会按 2.3 推。
     */
    private cameraZoom = 1;
    private readonly scratchColor = new Color(255, 255, 255, 255);

    // ------------------------------------------------------------
    // 巡逻宝箱胜利结算的读条（可选：只有巡逻宝箱那一路会传 readout）
    // ------------------------------------------------------------

    /** 读条整组（挂在 `stage` 里 ⇒ 跟着镜头推近一起走）。 */
    private settleBar: Node | null = null;
    private settleBarOpacity: UIOpacity | null = null;
    /** 填充（每帧重绘的圆角药丸；颜色随档位变）。 */
    private settleBarFill: Graphics | null = null;
    /** 百分比（`50%`）与档位文案（`不错`）。 */
    private settlePercentLabel: Label | null = null;
    private settleTierLabel: Label | null = null;
    /** 底槽贴图（`chest_time_bg`：战斗掉落宝箱那条进度条的底）。 */
    private settleTrack: Sprite | null = null;
    private settleTrackFrame: SpriteFrame | null = null;
    /** 本场要读的数字；`null` = 不画条（普通固定格宝箱）。 */
    private settleReadout: ITerritoryMonsterBoxSettleReadout | null = null;
    /** 本场读条已经画到的比例（0~1），每帧只往前推、不回退。 */
    private settleFillShown = 0;

    /**
     * @param root `ui/territory/TerritoryChest.prefab` 的实例（页面 instantiate 后传进来）；
     * 节点树、模板、静态尺寸与引用全在 prefab（`TerritoryChestViewBinding`），
     * 本类只按 model 的时间轴写每帧状态；Graphics 的绘制指令无法序列化，仍留在代码里。
     */
    constructor(root: Node, size: { width: number; height: number }) {
        this.size = { width: Math.max(1, size.width), height: Math.max(1, size.height) };
        const { width, height } = this.size;
        this.node = root;
        const binding = root.getComponent(TerritoryChestViewBinding);
        if (!binding) throw new Error('TerritoryChest.prefab 缺 TerritoryChestViewBinding');
        binding.rootTransform.setContentSize(width, height);
        root.active = false;
        this.catchX = 0;
        this.catchY = height / 2 - binding.catchTopInset;

        this.backdrop = binding.backdrop;
        this.stage = binding.stage;
        // 光柱 / 彩虹挂在**镜头层**里：镜头推近时宝箱会被挪到屏幕中央，
        // 这两样要是留在 Root，就会与箱子脱开、杵在原格上。它们本来就是"从箱口射出来"的，
        // 跟着箱子一起放大才对。
        this.beam = binding.beam;
        this.rainbow = binding.rainbow;
        this.stars = binding.stars;
        this.rays = binding.rays;
        this.glow = binding.glow;
        this.chest = binding.chest;
        // 宝箱本体的透明度：只在**收尾淡出**时被写（`territoryChestTailFade`）。
        // 挂在 `Chest` 而不是 `ChestArt` 上：光晕/爆点这些兄弟节点各自算 alpha，
        // 分成两层写会出现「箱子已经没了、光晕还亮着」。
        this.chestOpacity = binding.chestOpacity;
        // 一张图换帧：不再拆箱体/箱盖 —— 闭合与开盖是两张成品图，
        // 中间帧由 `tools/gen_chest_open_frames.py` 烘焙，运行时只按帧号换 `spriteFrame`。
        //
        // 缩放要分两层：`Chest` 收**动画**缩放（弹出 / 蓄力挤压），`ChestArt` 收**基准**缩放
        // （把美术缩到 `CHEST_VISIBLE_WIDTH`）。合成一层的话 `applyChest` 每帧写死
        // `setScale(fx.scale, …)` 会把基准覆盖掉，宝箱瞬间缩成 1:1 像素。
        this.chestArt = binding.chestArt;
        this.chestSprite = binding.chestSprite;
        this.chestTransform = binding.chestTransform;
        this.fountain = binding.fountain;
        this.flyLayer = binding.flyLayer;
        // 飞向栏位 / 喷泉的粒子模板：图标、数量文字、描边与静态尺寸都在 prefab 里配
        // （`Fly/FlySlot`、`Fountain/FountainSlot`，active=false），
        // `ensureFlySlots` / `ensureFountainSlots` 只负责实例化 + 按奖励量布局。
        this.flyTemplate = binding.flyTemplate;
        this.fountainTemplate = binding.fountainTemplate;
    }

    /** 注入宝箱美术（页面在资源就绪后调一次）。 */
    setArt(art: ITerritoryChestArt): void {
        this.art = art;
        this.applyChestFrames();
    }

    /**
     * 飞向的落点（页面坐标系）。默认取 prefab 的 `catchTopInset`（距屏幕上沿 46px）。
     *
     * 领地页自身没有资源栏（钱包在主页顶栏），所以默认值只是「飞向顶部并消失」；
     * 页面将来能拿到真实栏位坐标时调这个接口即可，本类不用改。
     */
    setCatchPoint(x: number, y: number): void {
        this.catchX = x;
        this.catchY = y;
    }

    /**
     * 给**某一种资源**单独指定落点（页面坐标系）。
     *
     * 与 {@link setCatchPoint} 的关系：这里是**优先**的，没登记的资源才回落到全局落点。
     * 页面在 `play()` 之前按「银币 → 第 1 格 / 体力 → 第 2 格」各登记一次即可。
     *
     * 每次开箱前页面会重算一遍（资源栏位置可能随安全区变化），所以本方法只覆盖不累加。
     */
    setCatchPointOf(resId: number, x: number, y: number): void {
        const id = Number(resId);
        if (!Number.isFinite(id) || id <= 0) return;
        this.catchPoints.set(id, { x, y });
    }

    /** 清空按资源登记的落点（页面拿不到资源栏时调 ⇒ 全部回落全局落点）。 */
    clearCatchPoints(): void {
        this.catchPoints.clear();
    }

    /** 只清掉某一种资源的落点（回落全局落点）。 */
    clearCatchPointOf(resId: number): void {
        this.catchPoints.delete(Number(resId));
    }

    /**
     * 注入「某一枚图标落地」的回调（页面在建视图后调一次，常驻）。
     *
     * 签名 `(resId, amount)`：`amount` 是**这一批奖励里该资源的数量之和** ——
     * 30 枚图标里同一资源可能占 15 枚，按枚回调会让那一格的数字被「击」15 次，
     * 所以本类**每种资源只通知一次**（第一枚落地时），数量在通知里一次给全。
     */
    setLandedHandler(handler: ((resId: number, amount: number) => void) | null): void {
        this.onLanded = handler;
    }

    /**
     * 注册奖励飞行开始回调。在动画时间到达 spec.flyStart 时触发，确保箱子推至目标位置后起飞。
     */
    setFlyStartHook(hook: (() => void) | null): void {
        this.flyStartHook = hook;
    }

    /** 是否正在播（页面据此决定要不要等它结束再弹奖励窗）。 */
    get isPlaying(): boolean {
        return this.elapsed >= 0;
    }

    /** 本次飞行粒子数（页面/单测可读；按奖励总量分档，见 `territoryChestFlyCount`）。 */
    get flyingCount(): number {
        return this.flyCount;
    }

    /**
     * 注入**镜头地图侧**的出口（`TerritoryMapView` 在建本视图时调一次）。
     *
     * 每帧收到 `(scale, focus)`，收到就要把地图摆到与宝箱一致的位置 ——
     * 具体怎么摆由地图自己决定（它才知道 ScrollView 与 `MapLayer` 的关系）。
     * 传 `null` 解绑（页面销毁时）。
     */
    setCameraHook(hook: ((scale: number, focus: number) => void) | null): void {
        this.cameraHook = hook;
    }

    /**
     * 注入读条底槽贴图（页面资源就绪后调；不注入 = 只画填充与文字，底槽留空）。
     *
     * 底槽用的是**战斗掉落宝箱**那条进度条的底（`image/main/chest/chest_time_bg`），
     * 「样式一致」指的就是这一张 —— 别另画一套胶囊。
     */
    setSettleBarArt(frame: SpriteFrame | null): void {
        this.settleTrackFrame = frame;
        if (this.settleTrack?.isValid) this.settleTrack.spriteFrame = frame;
    }

    /**
     * 建读条整组（懒建、幂等）。节点全部运行时生成，**prefab 不用动**。
     *
     * 挂在 `stage` 里：镜头推近时条跟着宝箱一起走（挂在根上会留在原地，
     * 宝箱飞到屏幕中央、条还杵在格子上）。字号靠每帧反向缩放拉回来。
     */
    private ensureSettleBar(): Node {
        if (this.settleBar?.isValid) return this.settleBar;
        const bar = new Node('SettleBar');
        bar.layer = this.stage.layer;
        bar.setParent(this.stage);
        bar.addComponent(UITransform).setContentSize(SETTLE_BAR_WIDTH, SETTLE_BAR_HEIGHT);
        this.settleBarOpacity = bar.addComponent(UIOpacity);

        const track = new Node('Track');
        track.layer = bar.layer;
        track.setParent(bar);
        track.addComponent(UITransform).setContentSize(SETTLE_BAR_WIDTH, SETTLE_BAR_HEIGHT);
        const trackSprite = track.addComponent(Sprite);
        trackSprite.type = Sprite.Type.SIMPLE;
        trackSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        trackSprite.spriteFrame = this.settleTrackFrame;
        this.settleTrack = trackSprite;

        const fill = new Node('Fill');
        fill.layer = bar.layer;
        fill.setParent(bar);
        fill.addComponent(UITransform).setContentSize(
            SETTLE_BAR_WIDTH - SETTLE_FILL_INSET * 2,
            SETTLE_FILL_HEIGHT,
        );
        this.settleBarFill = fill.addComponent(Graphics);

        // 百分比贴在条的**右端外侧**：锚点必须是 (0, .5)（左中），否则 133 宽的文本框
        // 以中心为轴铺开，左对齐的「50%」会从条心开始写，一半压在填充上。
        this.settlePercentLabel = this.createSettleLabel(
            bar, 'Percent', SETTLE_BAR_WIDTH / 2 + SETTLE_PERCENT_GAP, 0,
            Label.HorizontalAlign.LEFT, SETTLE_PERCENT_WIDTH, 0);
        this.settleTierLabel = this.createSettleLabel(
            bar, 'Tier', 0, -(SETTLE_BAR_HEIGHT / 2 + SETTLE_LABEL_GAP), Label.HorizontalAlign.CENTER);

        bar.active = false;
        this.settleBar = bar;
        return bar;
    }

    /**
     * 读条上的一个字（白字 + 深色描边：格子是亮绿草地，纯白字压不住）。
     *
     * @param anchorX `0` = 左中锚（文本框整体从节点位置向右铺，用于「贴在条右端外侧」的
     * 百分比）；缺省 `0.5` = 居中（档位文案）。
     */
    private createSettleLabel(
        parent: Node,
        name: string,
        x: number,
        y: number,
        align: HorizontalTextAlignment,
        width = SETTLE_BAR_WIDTH,
        anchorX = 0.5,
    ): Label {
        const node = new Node(name);
        node.layer = parent.layer;
        node.setParent(parent);
        const transform = node.addComponent(UITransform);
        transform.setContentSize(width, 24);
        transform.setAnchorPoint(anchorX, 0.5);
        node.setPosition(x, y, 0);
        const label = node.addComponent(Label);
        label.horizontalAlign = align;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.fontSize = 18;
        label.lineHeight = 20;
        label.isBold = true;
        label.overflow = Label.Overflow.NONE;
        label.color = new Color(255, 255, 255, 255);
        label.enableOutline = true;
        label.outlineColor = new Color(46, 32, 14, 255);
        label.outlineWidth = 2;
        return label;
    }

    /**
     * 画读条（位置 / 反向缩放 / 填充 / 文案）。
     *
     * 没有 readout ⇒ 整组收起（普通固定格宝箱走这条路，一个节点都不建）。
     */
    private applySettleBar(t: number): void {
        const readout = this.settleReadout;
        const bar = readout ? this.ensureSettleBar() : this.settleBar;
        if (!bar?.isValid) return;
        if (!readout) {
            if (bar.active) bar.active = false;
            return;
        }
        if (!bar.active) bar.active = true;
        // 反向缩放：stage 被镜头放大 k 倍，条要除回去才保持原大小（否则弱档 / 强档字号差一倍）。
        const zoom = Math.max(0.001, this.stage.scale.x);
        const scale = SETTLE_BAR_SCALE / zoom;
        bar.setScale(scale, scale, 1);
        // 纵向偏移也要除一次：`stage` 的缩放会把**子节点的局部位移**一起放大，
        // 只除自己的 scale 的话强档（k=2.3）条会被甩到箱子下面 133px 处。
        bar.setPosition(this.origin.x, this.origin.y + SETTLE_BAR_OFFSET_Y / zoom, 0);
        if (this.settleBarOpacity) {
            const fade = Math.max(0, Math.min(1, this.tailFade));
            this.settleBarOpacity.opacity = Math.round(255 * fade);
        }
        // 读条：`readSeconds` 内爬到目标值，之后定住；收尾跟着整场一起淡。
        const seconds = TERRITORY_MONSTER_BOX_SETTLE.readSeconds;
        const progress = seconds > 0 ? Math.min(1, Math.max(0, t / seconds)) : 1;
        const eased = 1 - (1 - progress) * (1 - progress);
        this.settleFillShown = readout.fill * eased;
        this.drawSettleFill(readout);
        if (this.settlePercentLabel) this.settlePercentLabel.string = `${Math.round(readout.percent * eased)}%`;
        if (this.settleTierLabel) this.settleTierLabel.string = readout.label;
    }

    /** 填充药丸：左对齐往右长，最小宽度给一个圆角直径（短条才不会读成一个点）。 */
    private drawSettleFill(readout: ITerritoryMonsterBoxSettleReadout): void {
        const g = this.settleBarFill;
        if (!g) return;
        const full = SETTLE_BAR_WIDTH - SETTLE_FILL_INSET * 2;
        g.clear();
        const ratio = Math.max(0, Math.min(1, this.settleFillShown));
        if (ratio <= 0) return;
        const width = Math.max(SETTLE_FILL_HEIGHT, full * ratio);
        this.scratchColor.set(readout.rgb[0], readout.rgb[1], readout.rgb[2], 255);
        g.fillColor = this.scratchColor;
        g.roundRect(-full / 2, -SETTLE_FILL_HEIGHT / 2, width, SETTLE_FILL_HEIGHT, SETTLE_FILL_HEIGHT / 2);
        g.fill();
    }

    /**
     * 播一次开箱。
     *
     * @param tier 档位（由 `territoryChestTierOfRewards` 判出来，本类不判）
     * @param origin 页面坐标系里的**箱口位置**（被点格子的台面中心）
     * @param rewards 这一批奖励（用于喷泉 / 飞出的图标与数量）
     * @param onDone 播完回调（页面用它接奖励弹窗；被 `stop()` 打断时**不回调**）
     * @param readout 巡逻宝箱胜利结算的读条数据；缺省 = 不画条
     */
    play(
        tier: TerritoryChestTier,
        origin: Vec3,
        rewards: readonly ITerritoryChestIconEntry[],
        onDone?: () => void,
        readout?: ITerritoryMonsterBoxSettleReadout | null,
    ): void {
        this.spec = TERRITORY_CHEST_SPECS[tier];
        this.rewards = rewards;
        // 累计**这批奖励的总量**（脏值跳过），下面两条都只吃它：
        // · 飞行粒子数：≤50 → 5、≤500 → 15、>500 → 30
        // · 镜头推近倍率：≤50 → 1.08、≤500 → 1.35、>500 → 2.3（同日追加）
        // 两者与档位无关 —— 档位管"演多大"，这两个管"拿了多少"。
        let total = 0;
        for (const reward of rewards) {
            const amount = reward?.amount;
            if (Number.isFinite(amount) && amount > 0) total += amount;
        }
        this.flyCount = territoryChestFlyCount(total);
        this.cameraZoom = territoryChestCameraZoomOf(total);
        this.origin = new Vec3(origin.x, origin.y, 0);
        this.seed = (this.seed + 1) | 0;
        this.elapsed = 0;
        this.onDone = onDone ?? null;
        // 读条归零重来：上一场的 50% 不能带进这一场的第一帧。
        this.settleReadout = readout ?? null;
        this.settleFillShown = 0;
        if (!this.settleReadout && this.settleBar?.isValid && this.settleBar.active) this.settleBar.active = false;
        // 落地通知是**每场一次**：上一场同一资源已经通知过，不能带过来把这一场的第一枚吞掉。
        this.landedResIds.clear();
        this.flyStartFired = false;
        this.node.active = true;
        this.applyChestFrames();
        if (this.chest.active !== true) this.chest.active = true;
        this.apply(0);
    }

    /** 立刻收尾（换章 / 页面销毁前调）。**不触发** `onDone` —— 打断不是"播完了"。 */
    stop(): void {
        this.elapsed = -1;
        this.onDone = null;
        this.flyStartFired = false;
        if (this.node.active) this.node.active = false;
        for (const slot of this.fountainSlots) if (slot.node.active) slot.node.active = false;
        for (const slot of this.flySlots) if (slot.node.active) slot.node.active = false;
        // 地图侧必须还原：中途打断时镜头还怼着、地图还是放大 + 平移过的，不还原就"定住了"。
        this.cameraFocus = 0;
        this.cameraZoom = 1;
        this.cameraHook?.(1, 0);
    }

    /** 逐帧推进。由页面/地图视图的 `update` 调（本类不长在组件树上）。 */
    step(dt: number): void {
        if (this.elapsed < 0 || !this.spec) return;
        const spec = this.spec;
        this.elapsed += dt;
        // 非钱包类奖励的「改道起飞」与原本 Fly 层同拍（按显式时刻判，掉帧跨过也只发一次）。
        if (!this.flyStartFired && this.elapsed >= spec.flyStart) {
            this.flyStartFired = true;
            this.flyStartHook?.();
        }
        // 落地通知必须**在停播判断之前**：最后几枚图标是在收尾段落地的，
        // 放到 `stop()` 之后再判就永远收不到（资源栏那一格不会跳）。
        this.fireLandings(this.elapsed);
        // 停播看 `territoryChestEndSeconds` 而不是 `totalSeconds`：
        // 那个数 = 最后一枚奖励落袋 + settleSeconds + fadeOutSeconds。
        // 用 `totalSeconds` 的话，参数表一旦比这条线长，屏幕上就多一段
        // 「奖励拿完了、开着的空箱子还杵着」（停止的时间太长）。
        // 必须带上 `flyCount`：粒子数按奖励总量能到 30，用表里的 4/6/8 会把后面那串切掉。
        if (this.elapsed >= territoryChestEndSeconds(spec, this.flyCount)) {
            const done = this.onDone;
            this.stop();
            done?.();
            return;
        }
        this.apply(this.elapsed);
    }

    // ============================================================
    // 每帧写入
    // ============================================================

    /**
     * 推进「落地通知」：哪些资源的第一枚图标已经飞到资源栏了。
     *
     * 按**到达时刻**判，而不是看 `territoryChestFlyFx` 返回 null
     *
     * `fx` 到终点就返回 `null`，靠它判到达要记住「上一帧还在、这一帧没了」——
     * 那是逐帧累加，掉帧 / 暂停都会漏。{@link territoryChestFlyArriveAt} 把隐式窗口写成了
     * 显式时刻，`elapsed` 一过就触发，天然幂等（配合 `landedResIds`）。
     *
     * 图标按 `rewards` **轮流取**（30 枚 / 2 条奖励 = 各 15 枚），所以同一资源在
     * `flyCount` 里会出现多次 —— 只在**第一枚**（下标最小、时刻最早）通知一次。
     */
    private fireLandings(t: number): void {
        const handler = this.onLanded;
        const spec = this.spec;
        if (!handler || !spec || this.rewards.length === 0 || this.flyCount <= 0) return;
        if (this.landedResIds.size >= this.rewards.length) return;
        for (let index = 0; index < this.flyCount; index += 1) {
            const resId = Number(this.rewards[index % this.rewards.length]?.resId);
            if (!Number.isFinite(resId) || resId <= 0 || this.landedResIds.has(resId)) continue;
            // 已改道飞向底部卡牌 icon 的资源不在这层落地 ⇒ 不许再通知资源栏那一格。
            if (isTerritoryHeroRewardResId(resId)) continue;
            if (t < territoryChestFlyArriveAt(spec, index, this.flyCount)) continue;
            this.landedResIds.add(resId);
            handler(resId, this.amountOfResId(resId));
        }
    }

    /** 这一批奖励里某种资源的数量之和（同一 `resId` 可能来自多条奖励）。 */
    private amountOfResId(resId: number): number {
        let total = 0;
        for (const reward of this.rewards) {
            if (Number(reward?.resId) !== resId) continue;
            const amount = Number(reward.amount);
            if (Number.isFinite(amount) && amount > 0) total += amount;
        }
        return total;
    }

    private apply(t: number): void {
        const spec = this.spec;
        if (!spec) return;
        // 收尾系数先算：后面每个 apply* 都乘它 ⇒ 宝箱与所有光效只有一个"灭"的时刻。
        this.tailFade = territoryChestTailFade(spec, t);
        this.applyChest(spec, t);
        this.applyCamera(spec, t);
        this.applySettleBar(t);
        this.applyBeam(spec, t);
        this.applyRainbow(spec, t);
        this.applyRays(spec, t);
        this.applyGlow(spec, t);
        this.applyFountain(spec, t);
        this.applyStars(spec, t);
        this.applyFly(spec, t);
    }

    private applyChest(spec: ITerritoryChestSpec, t: number): void {
        const fx = territoryChestBodyFx(spec, t);
        this.chest.active = fx.visible;
        if (!fx.visible) return;
        // 收尾时宝箱与光效一起淡 —— 不是 `stop()` 里一刀切掉（那样会「啪」地消失）。
        const alpha = Math.round(Math.max(0, Math.min(1, this.tailFade)) * 255);
        if (this.chestOpacity.opacity !== alpha) this.chestOpacity.opacity = alpha;
        // 落位补偿按**当前缩放**乘一次：让「可见区中心」恒在 origin 上 ⇒
        // 弹出 / 蓄力是绕箱子自身的视觉中心缩放，任何一帧都不相对静止态上下漂。
        // （不乘的话缩放一变，可见区中心就会在 origin 上下滑 ~2px。）
        this.chest.setPosition(
            this.origin.x + this.chestAnchorX * fx.scale,
            this.origin.y + this.chestAnchorY * fx.scale + fx.offsetY,
            0,
        );
        this.chest.setScale(fx.scale, fx.scale * fx.scaleY, 1);
        // 「开盖」= 换帧（§2）：第 0 张闭合 → 最后一张全开。
        this.applyChestFrame(territoryChestOpenFrame(spec, t));
    }

    /** 把第 `index` 帧写进 Sprite（同帧不重复写：站点每秒刷新，别把整棵树标脏）。 */
    private applyChestFrame(index: number): void {
        const frames = this.art.frames;
        if (!frames.length) return;
        const clamped = index < 0 ? 0 : index > frames.length - 1 ? frames.length - 1 : index;
        if (clamped === this.appliedFrame) return;
        this.appliedFrame = clamped;
        this.chestSprite.spriteFrame = frames[clamped] ?? null;
    }

    private applyCamera(spec: ITerritoryChestSpec, t: number): void {
        // 第三参数是**本次的倍率**（按奖励总量 1.08 / 1.35 / 2.3）—— 不传就会按参数表的 2.3 推，
        // 弱档那一份"轻微凑近"直接作废。`focus` 的分母也用的是这个值（见 model 里的说明）。
        const fx = territoryChestCameraFx(spec, t, this.cameraZoom);
        this.cameraFocus = fx.focus;
        // 缩放要绕「箱口」而不是屏幕中心，否则推镜时宝箱会漂走；**同时**视角中心要从格心
        // 挪到屏幕中心「放大的同时需要保证宝箱的坐标点在屏幕的中央」。
        //
        // 宝箱在 stage 里位于 `origin`，所以它的页面坐标 = `k × origin + stagePos`。
        // 要求它等于 `origin × (1 - focus)`（focus 0 → 原位，1 → 屏幕中心 0,0），解得：
        // stagePos = origin × (1 - focus - k)
        // 校验：focus=0/k=1 ⇒ stagePos=0（与改动前完全一致）；focus=1/k=本次倍率 ⇒ 宝箱落在 (0,0)。
        const shift = 1 - fx.focus - fx.scale;
        this.stage.setScale(fx.scale, fx.scale, 1);
        this.stage.setPosition(this.origin.x * shift, this.origin.y * shift, 0);
        // 地图那一半交给 `TerritoryMapView`（同帧同值，否则地块和宝箱各走各的）。
        this.cameraHook?.(fx.scale, fx.focus);
        this.drawVignette(fx.vignette * this.tailFade);
    }

    private applyBeam(spec: ITerritoryChestSpec, t: number): void {
        const raw = territoryChestBeamAlpha(spec, t);
        const alpha = raw === null ? null : raw * this.tailFade;
        const g = this.beam;
        g.clear();
        if (alpha === null || alpha <= 0.004) return;
        const topY = this.size.height / 2;
        const mouthY = this.origin.y;
        const topHalf = 74;
        const bottomHalf = 18;
        this.scratchColor.set(255, 250, 226, Math.round(Math.min(1, alpha) * 235));
        g.fillColor = this.scratchColor;
        g.moveTo(this.origin.x - bottomHalf, mouthY - 26);
        g.lineTo(this.origin.x + bottomHalf, mouthY - 26);
        g.lineTo(this.origin.x + topHalf, topY);
        g.lineTo(this.origin.x - topHalf, topY);
        g.close();
        g.fill();
        // 落地光环：光柱砸到箱口时炸开的一圈横向环（规格 §3.2）。
        const ring = territoryChestBeamRing(spec, t) * this.tailFade;
        if (ring > 0) {
            this.scratchColor.set(255, 246, 210, Math.round(ring * 220));
            g.strokeColor = this.scratchColor;
            g.lineWidth = 5;
            const rx = 34 + 86 * (1 - ring);
            const ry = rx * 0.32;
            for (let step = 0; step < 28; step += 1) {
                const a = (step / 28) * Math.PI * 2;
                const b = ((step + 1) / 28) * Math.PI * 2;
                g.moveTo(this.origin.x + Math.cos(a) * rx, mouthY + Math.sin(a) * ry);
                g.lineTo(this.origin.x + Math.cos(b) * rx, mouthY + Math.sin(b) * ry);
            }
            g.stroke();
        }
    }

    private applyRainbow(spec: ITerritoryChestSpec, t: number): void {
        const raw = territoryChestRainbowFx(spec, t);
        const fx = raw ? { alpha: raw.alpha * this.tailFade, spinDeg: raw.spinDeg } : null;
        const g = this.rainbow;
        g.clear();
        if (!fx || fx.alpha <= 0.004) return;
        const mouthY = this.origin.y;
        const length = this.size.height * 0.9;
        const bandAngle = 7;
        for (let index = 0; index < RAINBOW_COLORS.length; index += 1) {
            const color = RAINBOW_COLORS[index];
            const center = fx.spinDeg + index * bandAngle - (RAINBOW_COLORS.length - 1) * bandAngle / 2;
            const rad = (center * Math.PI) / 180;
            const spread = (bandAngle / 2) * (Math.PI / 180);
            const x1 = this.origin.x + Math.sin(rad - spread) * 16;
            const y1 = mouthY + Math.cos(rad - spread) * 16;
            const x2 = this.origin.x + Math.sin(rad + spread) * 16;
            const y2 = mouthY + Math.cos(rad + spread) * 16;
            const x3 = this.origin.x + Math.sin(rad + spread) * length;
            const y3 = mouthY + Math.cos(rad + spread) * length;
            const x4 = this.origin.x + Math.sin(rad - spread) * length;
            const y4 = mouthY + Math.cos(rad - spread) * length;
            this.scratchColor.set(color.r, color.g, color.b, Math.round(fx.alpha * 168));
            g.fillColor = this.scratchColor;
            g.moveTo(x1, y1);
            g.lineTo(x2, y2);
            g.lineTo(x3, y3);
            g.lineTo(x4, y4);
            g.close();
            g.fill();
        }
    }

    private applyRays(spec: ITerritoryChestSpec, t: number): void {
        const raw = territoryChestRayFx(spec, t);
        const fx = raw ? { scale: raw.scale, alpha: raw.alpha * this.tailFade } : null;
        const g = this.rays;
        g.clear();
        if (!fx || fx.alpha <= 0.004) return;
        const mouthY = this.origin.y;
        const count = spec.rayCount;
        this.scratchColor.set(RAY_COLOR.r, RAY_COLOR.g, RAY_COLOR.b, Math.round(fx.alpha * 210));
        g.fillColor = this.scratchColor;
        for (let index = 0; index < count; index += 1) {
            // 均匀铺开但长短交错：偶数条长、奇数条短，读起来更像"放射"而不是"扇子"。
            const angle = (index / count) * Math.PI * 2 + (index % 2 ? 0.11 : 0);
            const length = (74 + (index % 2 ? 26 : 0)) * fx.scale;
            const halfWidth = 3.2;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            g.moveTo(this.origin.x + cos * halfWidth, mouthY + sin * halfWidth);
            g.lineTo(this.origin.x - cos * halfWidth, mouthY - sin * halfWidth);
            g.lineTo(this.origin.x + cos * length, mouthY + sin * length);
            g.close();
            g.fill();
        }
    }

    // 原本这里还有一个 `applyFlash`（白光爆点：12 个同心白圆叠出的径向闪光）。
    // 「移除宝箱打开的圆形闪光特效」⇒ 整层摘掉，连同 model 的
    // `flashStart / flashSeconds / flashPeak` 与 `territoryChestFlashAlpha` 一起删了，
    // 不是把 alpha 调 0（留个 0 的窗口以后一定会被人"顺手改回来"）。

    private applyGlow(spec: ITerritoryChestSpec, t: number): void {
        const g = this.glow;
        g.clear();
        // 光晕跟着「开盖之后」走：开盖前没有，甩开的过程中亮起，之后一直亮到收尾。
        // 判据是**时间**不是箱盖角度：箱盖现在是「甩一下再回正到 0°」，
        // 拿角度当判据会在回正那一刻把光晕关掉（等于开完箱箱口就暗了）。
        const openRatio = spec.lidSeconds > 0
            ? Math.max(0, Math.min(1, (t - spec.lidStart) / spec.lidSeconds))
            : (t >= spec.lidStart ? 1 : 0);
        if (openRatio <= 0.01) return;
        // 收尾不再单独算一条「总时长前 0.6s 开始变暗」的曲线：那是一条**独立于奖励**的时间线，
        // 与 `tailFade` 叠在一起会让光晕比宝箱早灭（正好违反「同步关闭」）。
        // 现在只乘 `tailFade` —— 什么时候灭由「最后一枚奖励落袋」决定，和宝箱同一帧。
        const alpha = openRatio * this.tailFade;
        for (let step = 7; step >= 1; step -= 1) {
            const radius = 10 + step * 9;
            this.scratchColor.set(255, 224, 150, Math.round(alpha * 26));
            g.fillColor = this.scratchColor;
            g.circle(this.origin.x, this.origin.y + 6, radius);
            g.fill();
        }
    }

    private applyFountain(spec: ITerritoryChestSpec, t: number): void {
        const count = spec.fountainCount;
        if (count <= 0) {
            for (const slot of this.fountainSlots) if (slot.node.active) slot.node.active = false;
            return;
        }
        this.ensureFountainSlots(count);
        for (let index = 0; index < this.fountainSlots.length; index += 1) {
            const slot = this.fountainSlots[index];
            const fx = index < count ? territoryChestFountainFx(spec, this.seed, index, t) : null;
            if (!fx) {
                if (slot.node.active) slot.node.active = false;
                continue;
            }
            if (!slot.node.active) slot.node.active = true;
            slot.node.setPosition(this.origin.x + fx.x, this.origin.y + 10 + fx.y, 0);
            slot.node.setScale(fx.scale, fx.scale, 1);
            slot.node.angle = fx.rotationDeg;
            const alpha = Math.round(Math.max(0, Math.min(1, fx.opacity * this.tailFade)) * 255);
            if (slot.opacity.opacity !== alpha) slot.opacity.opacity = alpha;
        }
    }

    private applyStars(spec: ITerritoryChestSpec, t: number): void {
        const g = this.stars;
        g.clear();
        const count = spec.starCount;
        if (count <= 0) return;
        for (let index = 0; index < count; index += 1) {
            const fx = territoryChestStarFx(spec, this.seed, index, t);
            if (!fx || fx.opacity <= 0.02) continue;
            const color = STAR_COLORS[index % STAR_COLORS.length];
            const x = this.origin.x + fx.x;
            const y = this.origin.y + fx.y;
            const size = 5 * fx.scale;
            const alpha = Math.round(fx.opacity * this.tailFade * 230);
            // 四角星：两个细长菱形交叉（不用贴图，也不会被合批改 rect）。
            this.scratchColor.set(color.r, color.g, color.b, alpha);
            g.fillColor = this.scratchColor;
            const rad = (fx.rotationDeg * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            for (const [ax, ay] of [[1, 0], [0, 1]] as const) {
                const px = ax * cos - ay * sin;
                const py = ax * sin + ay * cos;
                g.moveTo(x + px * size, y + py * size);
                g.lineTo(x - py * size * 0.32, y + px * size * 0.32);
                g.lineTo(x - px * size, y - py * size);
                g.lineTo(x + py * size * 0.32, y - px * size * 0.32);
                g.close();
                g.fill();
            }
        }
    }

    private applyFly(spec: ITerritoryChestSpec, t: number): void {
        // 粒子数由 `play()` 按**奖励总量**算好（5 / 15 / 30），不再受 `rewards.length` 限制 ——
        // 30 枚只有 2 种资源时按 `rewards` **轮流取**图标与数量（与喷泉同一口径）。
        const count = this.flyCount;
        if (count <= 0 || this.rewards.length === 0) {
            for (const slot of this.flySlots) if (slot.node.active) slot.node.active = false;
            return;
        }
        this.ensureFlySlots(count);
        // 宝箱可能已被镜头挪到屏幕中央 ⇒ 飞行起点要跟着走（Fly 层不跟镜头缩放，
        // 所以只能按 `origin × (1 - focus)` 自己算；否则 30 枚会从原来那格凭空冒出来）。
        const originX = this.origin.x * (1 - this.cameraFocus);
        const originY = this.origin.y * (1 - this.cameraFocus);
        for (let index = 0; index < this.flySlots.length; index += 1) {
            const slot = this.flySlots[index];
            const fx = index < count ? territoryChestFlyFx(spec, index, t, count) : null;
            if (!fx) {
                if (slot.node.active) slot.node.active = false;
                continue;
            }
            // 非钱包类奖励改道飞向底部卡牌入口，此处仅保留钱包类资源在页面内飞行动画。
            if (isTerritoryHeroRewardResId(this.rewards[index % this.rewards.length]?.resId)) {
                if (slot.node.active) slot.node.active = false;
                continue;
            }
            if (!slot.node.active) slot.node.active = true;
            // 错峰让每枚的起点略微抖开，免得几十枚从同一个点起跳（规格 §0.3 多枚错峰）。
            // 抖动取模而不是按 index 线性增长：30 枚时线性会让起点飘到 170px 开外。
            const jitterX = (index % 2 === 0 ? -1 : 1) * (6 + (index % 5) * 2.5);
            const startX = originX + jitterX;
            const startY = originY + 16 + (index % 6) * 5;
            // 终点**按这一枚的 resId 各自算**：银币落资源栏第 1 格、体力落第 2 格。
            // 没登记的 resId 回落到全局 `catchX/catchY`（不分配对象，逐帧这里要跑 30 次）。
            const point = this.catchPoints.get(Number(this.rewards[index % this.rewards.length]?.resId));
            const targetX = point ? point.x : this.catchX;
            const targetY = point ? point.y : this.catchY;
            // 二次贝塞尔：控制点 = 起点向上抬（拱高）× 朝终点方向偏 30%。
            const dx = targetX - startX;
            const dy = targetY - startY;
            const controlX = startX + dx * 0.3;
            const controlY = startY + Math.abs(dy) * fx.arcRatio;
            const p = fx.progress;
            const x = lerp(lerp(startX, controlX, p), lerp(controlX, targetX, p), p);
            const y = lerp(lerp(startY, controlY, p), lerp(controlY, targetY, p), p);
            slot.node.setPosition(x, y, 0);
            slot.node.setScale(fx.scale, fx.scale, 1);
            const alpha = Math.round(Math.max(0, Math.min(1, fx.opacity * this.tailFade)) * 255);
            if (slot.opacity.opacity !== alpha) slot.opacity.opacity = alpha;
            const amount = this.rewards[index % this.rewards.length]?.amount ?? 0;
            const text = `+${Math.max(0, Math.round(amount))}`;
            if (slot.label.string !== text) slot.label.string = text;
        }
    }

    // ============================================================
    // 节点装配
    // ============================================================

    /**
     * 把宝箱美术裁成「箱体 + 箱盖」两片并对齐。
     *
     * 两片共享同一张纹理、只改 `rect` ⇒ 拼起来与整图**逐像素一致**（不会出现接缝错位）；
     * 箱盖的锚点定在**底边中点**，`angle` 一转就是绕铰链掀开。
     */
    /**
     * 注入帧后量一次尺寸（所有帧同画布，只用第一张有图的帧量）。
     *
     * 缺图不是错误：`frames` 为空时只是 `chestSprite` 没图（光效照常播），
     * 与「资源加载失败只少一项」的既有口径一致。
     */
    private applyChestFrames(): void {
        const frames = this.art.frames;
        let width = 0;
        let height = 0;
        for (const frame of frames) {
            const size = frame?.rect;
            if (size && size.width > 0 && size.height > 0) {
                width = size.width;
                height = size.height;
                break;
            }
        }
        this.appliedFrame = -1;
        if (!(width > 0 && height > 0)) {
            this.chestSprite.spriteFrame = null;
            this.chestSprite.enabled = false;
            this.chestAnchorX = 0;
            this.chestAnchorY = 0;
            return;
        }
        this.chestSprite.enabled = true;
        // 基准缩放只在 `ChestArt` 上写一次（`Chest` 那层留给每帧的动画缩放）。
        // 归一用**可见宽**（不是画布高）：画布高随箱盖张开的空间变化，按它归一
        // 会把箱子算大 1.4 倍（见 `CHEST_VISIBLE_WIDTH` 的口径说明）。
        const placement = territoryChestPlacement(TERRITORY_CHEST_ART_METRICS, CHEST_VISIBLE_WIDTH, width, height);
        this.chestTransform.setContentSize(width, height);
        this.chestArt.setScale(placement.scale, placement.scale, 1);
        this.chestAnchorX = placement.offsetX;
        this.chestAnchorY = placement.offsetY;
        this.applyChestFrame(0);
    }

    private ensureFountainSlots(count: number): void {
        while (this.fountainSlots.length < count) {
            const index = this.fountainSlots.length;
            // 结构 + 静态表现（46×46、Sprite CUSTOM / trim=false、UIOpacity）全在 prefab 的
            // `Fountain/FountainSlot` 模板里；这里只实例化并按奖励量做**动态布局**。
            const node = instantiate(this.fountainTemplate);
            node.name = `FountainSlot_${index}`;
            node.setParent(this.fountain);
            node.active = false;
            this.fountainSlots.push({
                node,
                sprite: node.getComponent(Sprite),
                opacity: node.getComponent(UIOpacity),
            });
        }
        // 图标按奖励条目**轮流取**（与飘字喷发同一口径）：一批里既有银币又有道具时两种图标都出现。
        for (let index = 0; index < this.fountainSlots.length; index += 1) {
            const entry = this.rewards.length ? this.rewards[index % this.rewards.length] : null;
            const frame = entry?.frame ?? null;
            const sprite = this.fountainSlots[index].sprite;
            if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        }
    }

    private ensureFlySlots(count: number): void {
        while (this.flySlots.length < count) {
            const index = this.flySlots.length;
            // 结构 + 静态表现（图标 Sprite、数量 Label、描边、字号/颜色/对齐、59.4×59.4
            // 与 Amount 的 120×26 / (0,-41.7)）全在 prefab 的 `Fly/FlySlot` 模板里；
            // 这里只实例化并按奖励量做**动态布局**，不写任何静态值。
            const node = instantiate(this.flyTemplate);
            node.name = `FlySlot_${index}`;
            node.setParent(this.flyLayer);
            const labelNode = node.getChildByName('Amount');
            this.flySlots.push({
                node,
                sprite: node.getComponent(Sprite),
                opacity: node.getComponent(UIOpacity),
                label: labelNode.getComponent(Label),
            });
        }
        // 图标按奖励条目**轮流取**（与 `applyFly` / 喷发同一口径）：粒子数可能多于奖励条目数
        // （三档最多 30 枚，而奖励往往只有 2 条），按下标直取会让大部分粒子变成空图标。
        for (let index = 0; index < this.flySlots.length; index += 1) {
            const entry = this.rewards.length ? this.rewards[index % this.rewards.length] : null;
            const frame = entry?.frame ?? null;
            const sprite = this.flySlots[index].sprite;
            if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        }
    }

    /**
     * 暗角 / 压暗（只有强档会传非 0）。
     *
     * 没有渐变贴图：画**一圈圈由外向内变淡的矩形描边**近似径向暗角。
     * 必须用 `stroke`（环带）而不是 `fill`（实心矩形）：实心矩形层层叠加时
     * **越靠中心叠得越多**，结果是中心最黑、边缘最亮 —— 正好相反。
     */
    private drawVignette(alpha: number): void {
        const g = this.backdrop;
        g.clear();
        if (alpha <= 0.004) return;
        const halfW = this.size.width / 2;
        const halfH = this.size.height / 2;
        const steps = 22;
        const band = Math.min(halfW, halfH) * 1.2 / steps;
        g.lineWidth = band + 1;
        for (let step = 0; step < steps; step += 1) {
            const inset = step * band;
            const strength = alpha * (1 - step / steps) * 0.9;
            if (strength <= 0.004) continue;
            this.scratchColor.set(10, 7, 5, Math.round(strength * 255));
            g.strokeColor = this.scratchColor;
            g.rect(-halfW + inset, -halfH + inset, (halfW - inset) * 2, (halfH - inset) * 2);
            g.stroke();
        }
    }
}

/**
 * 光柱落点光环的**剩余强度**（`0` = 不画）。
 *
 * 与光柱本体分开写：环是「砸下来那一下」的冲击波，`0.35s` 走完，
 * 而光柱还要持续照射半秒（规格 §3.2 里它们是两条并行的时间线）。
 */
function territoryChestBeamRing(spec: ITerritoryChestSpec, t: number): number {
    if (!(spec.beamDownSeconds > 0)) return 0;
    const start = spec.beamStart + spec.beamDownSeconds;
    const seconds = 0.35;
    if (t < start || t > start + seconds) return 0;
    return 1 - (t - start) / seconds;
}
