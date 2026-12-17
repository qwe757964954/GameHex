import { _decorator, Color, Component, Graphics, instantiate, lerp, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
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
} from './TerritoryChestAnimation';
import type { TERRITORY_CHEST_TIER } from '../model/TerritoryChestTier';
// 巡逻宝箱胜利结算的读条（比例 / 档位 / 文案 / 颜色全在 model 里判，读条组件只画）。
import type {
    ITerritoryMonsterBoxSettleReadout,
    TERRITORY_MONSTER_BOX_SETTLE_TIER,
} from '../model/TerritoryMonsterBoxSettle';
// 非钱包类（卡牌碎片等）改道飞向底部卡牌入口，此处复用统一判断函数。
import { isTerritoryHeroRewardResId } from './TerritoryHeroReward';
// 建筑归一宽度（唯一真源）：表演里那只箱子必须与地图上静止的那只**同宽**，见 `CHEST_VISIBLE_WIDTH`。
import { BUILDING_VISIBLE_WIDTH } from './TerritoryStationView';
// 紫箱体量倍率：静止态（`territory_fixed_resource_v1`）与开箱表演同乘这一档（§233）。
import { TERRITORY_FIXED_CHEST_ART_SCALE } from '../model/TerritoryMapConfig';
import { TerritoryChestSettleBarView } from './TerritoryChestSettleBarView';
import { TerritoryChestSlotView } from './TerritoryChestSlotView';
import { TERRITORY_CHEST_FX_COLORS } from './TerritoryTheme';

const { ccclass, property } = _decorator;

/** 表演里的宝箱可见宽（像素）—— 与地图格子上那只静止紫箱同宽（含 §233 的 0.77 体量倍率）。 */
const CHEST_VISIBLE_WIDTH = BUILDING_VISIBLE_WIDTH * TERRITORY_FIXED_CHEST_ART_SCALE;

const RAY_COLOR = TERRITORY_CHEST_FX_COLORS.ray;
const STAR_COLORS = TERRITORY_CHEST_FX_COLORS.stars;
const RAINBOW_COLORS = TERRITORY_CHEST_FX_COLORS.rainbow;

/** 一条奖励的图标输入（页面按 `resId` 查表后喂进来；查不到就是 `null`，只是没有图标）。 */
export interface ITerritoryChestIconEntry {
    readonly resId: number;
    readonly amount: number;
    readonly frame: SpriteFrame | null;
}

/** 宝箱补帧序列（`chest_seq_0 … chest_seq_N-1`，同为 212×212）。 */
export interface ITerritoryChestArt {
    /** 按 `0 … N-1` 排好的帧；空数组 / 长度 1 都合法（长度 1 = 只有一张，等于不换帧）。 */
    readonly frames: readonly (SpriteFrame | null)[];
}

// ── 巡逻宝箱读条 ──

/** 章节宝箱开箱的表现层（挂在 `resources/ui/main/MainTerritoryMap.prefab` 的 `TerritoryChest` 节点上）。 */
@ccclass('TerritoryChestView')
export class TerritoryChestView extends Component {
    // prefab 引用（Inspector 里配；`MainTerritoryMap.prefab` 的 `TerritoryOverlay/TerritoryChest` 是唯一真源）

    @property({ type: UITransform, group: '根节点', tooltip: '根节点 UITransform：按视口写覆盖层尺寸' })
    rootTransform: UITransform = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Backdrop：暗角' })
    backdrop: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Beam：光柱 / 落点光环' })
    beam: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Rainbow：六段彩虹光束' })
    rainbow: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Stars：四角星光' })
    stars: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Rays：金色放射光条' })
    rays: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Glow：箱口光晕' })
    glow: Graphics = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Stage：镜头层（光效 / 宝箱 / 喷泉的父节点）' })
    stage: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Chest：动画缩放层' })
    chest: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'ChestArt：宝箱美术（一张图换帧）' })
    chestArt: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'ChestArt 的 Sprite' })
    chestSprite: Sprite = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'ChestArt 的 UITransform（按帧 rect 写尺寸）' })
    chestTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: 'Chest 的 UIOpacity（收尾淡出）' })
    chestOpacity: UIOpacity = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Fountain：喷泉粒子的父节点' })
    fountain: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Fly：飞向资源栏粒子的父节点' })
    flyLayer: Node = null!;

    @property({ type: Node, group: '模板', tooltip: 'Fly/FlySlot：飞行粒子模板（active=false）' })
    flyTemplate: Node = null!;

    @property({ type: Node, group: '模板', tooltip: 'Fountain/FountainSlot：喷泉粒子模板（active=false）' })
    fountainTemplate: Node = null!;

    @property({ type: Node, group: '巡逻读条', tooltip: 'Stage 里的读条 prefab 实例根节点（自身 initial active=false）' })
    settleBarNode: Node = null!;

    @property({ group: '飞行', tooltip: '飞行默认落点距屏幕上沿（像素）；页面可再用 setCatchPoint 覆盖' })
    catchTopInset = 46;

    private readonly fountainSlots: TerritoryChestSlotView[] = [];
    private readonly flySlots: TerritoryChestSlotView[] = [];

    /** 读条组件：在 `mount()` 里从 {@link settleBarNode} 解出。 */
    private settleBar: TerritoryChestSettleBarView = null!;

    private readonly size = { width: 1, height: 1 };
    /** 飞向的落点（页面坐标系）。页面可改；默认屏幕顶部中央。 */
    private catchX = 0;
    private catchY = 0;
    /** 按资源 id 分开的落点**（页面坐标系）。没登记的资源回落到 {@link catchX}/{@link catchY}。 */
    private readonly catchPoints = new Map<number, { x: number; y: number }>();
    /** 某一枚图标**落进资源栏**的回调（页面据此让那一格跳一下 + **那一格**闪光，别的格不动）。 */
    private onLanded: ((resId: number, amount: number) => void) | null = null;
    /** 本次表演里通知过落地的资源 id（同一格只该被"击"一次）。 */
    private readonly landedResIds = new Set<number>();

    private art: ITerritoryChestArt = { frames: [] };
    /** 上一次真正写进 Sprite 的帧号（同帧不重复写，站点每秒刷新也标不脏）。 */
    private appliedFrame = -1;
    /** 可见区中心 → 画布中心的落位补偿（屏幕像素，由 `applyChestFrames` 按缩放算好）。 */
    private chestAnchorX = 0;
    private chestAnchorY = 0;

    private spec: ITerritoryChestSpec | null = null;
    private rewards: readonly ITerritoryChestIconEntry[] = [];
    private origin = new Vec3();
    private seed = 0;
    private elapsed = -1;
    private onDone: (() => void) | null = null;
    /** 奖励起飞时刻钩子（由 TerritoryMapView 注入）。 */
    private flyStartHook: (() => void) | null = null;
    private flyStartFired = false;
    /** 本帧的收尾淡出系数（`1` = 正常，`0` = 全灭）。 */
    private tailFade = 1;
    /** 本帧的对焦进度（`0` = 宝箱在原格，`1` = 已到屏幕中央）。 */
    private cameraFocus = 0;
    /** 镜头地图侧的出口（由 `TerritoryMapView` 注入）。 */
    private cameraHook: ((scale: number, focus: number) => void) | null = null;
    /** 本次表演实际飞行的粒子数（按奖励总量分三档：≤50 → 5、≤500 → 15、>500 → 30）。 */
    private flyCount = 0;
    /** 本次表演的镜头推近倍率（按奖励总量 1.08 / 1.35 / 2.3）。 */
    private cameraZoom = 1;
    private readonly scratchColor = new Color(255, 255, 255, 255);

    // 巡逻宝箱胜利结算的读条（可选：只有巡逻宝箱那一路会传 readout）

    /** 本场要读的数字；`null` = 不画条（普通固定格宝箱）。读条自身在 `settleBar` 里。 */
    private settleReadout: ITerritoryMonsterBoxSettleReadout | null = null;

    /** 由页面在 instantiate 之后调一次：把覆盖层撑到视口大小，并给出飞行默认落点。 */
    mount(size: { width: number; height: number }): void {
        this.size.width = Math.max(1, size.width);
        this.size.height = Math.max(1, size.height);
        this.rootTransform.setContentSize(this.size.width, this.size.height);
        this.catchX = 0;
        this.catchY = this.size.height / 2 - this.catchTopInset;
        this.settleBar = this.resolveSettleBar();
        this.node.active = false;
    }

    /** 注入宝箱美术（页面在资源就绪后调一次）。 */
    setArt(art: ITerritoryChestArt): void {
        this.art = art;
        this.applyChestFrames();
    }

    /** 飞向的落点（页面坐标系）。默认取 prefab 的 `catchTopInset`（距屏幕上沿 46px）。 */
    setCatchPoint(x: number, y: number): void {
        this.catchX = x;
        this.catchY = y;
    }

    /** 给某一种资源单独指定落点（页面坐标系）。 */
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

    /** 注入「某一枚图标落地」的回调（页面在建视图后调一次，常驻）。 */
    setLandedHandler(handler: ((resId: number, amount: number) => void) | null): void {
        this.onLanded = handler;
    }

    /** 注册奖励飞行开始回调。在动画时间到达 spec.flyStart 时触发，确保箱子推至目标位置后起飞。 */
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

    /** 注入镜头地图侧的出口（`TerritoryMapView` 在建本视图时调一次）。 */
    setCameraHook(hook: ((scale: number, focus: number) => void) | null): void {
        this.cameraHook = hook;
    }

    /** 注入读条底槽贴图（页面资源就绪后调；不注入 = 只画填充与文字，底槽留空）。 */
    setSettleBarArt(frame: SpriteFrame | null): void {
        this.resolveSettleBar().setArt(frame);
    }

    /** 注入读条四档艺术字（页面资源就绪后调；缺哪档只是那一档不显图）。 */
    setSettleTierArt(frames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null): void {
        this.resolveSettleBar().setTierFrames(frames);
    }

    /** 把读条推进一帧。 */
    private applySettleBar(t: number): void {
        const settleBar = this.resolveSettleBar();
        const readout = this.settleReadout;
        if (!readout) {
            settleBar.hide();
            return;
        }
        settleBar.render(readout, t, this.tailFade, this.origin, this.stage.scale.x);
    }

    private resolveSettleBar(): TerritoryChestSettleBarView {
        if (this.settleBar) return this.settleBar;
        const settleBar = this.settleBarNode?.getComponent(TerritoryChestSettleBarView);
        if (!settleBar) throw new Error('TerritoryChest 的读条节点缺 TerritoryChestSettleBarView 组件');
        this.settleBar = settleBar;
        return settleBar;
    }

    /** 播一次开箱。 */
    play(
        tier: TERRITORY_CHEST_TIER,
        origin: Vec3,
        rewards: readonly ITerritoryChestIconEntry[],
        onDone?: () => void,
        readout?: ITerritoryMonsterBoxSettleReadout | null,
    ): void {
        this.spec = TERRITORY_CHEST_SPECS[tier];
        this.rewards = rewards;
        // 累计这批奖励的总量（脏值跳过），下面两条都只吃它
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
        // 读条归零重来：上一场的 50% 不能带进这一场的第一帧（进度按 `elapsed` 重算）。
        // 档位艺术字的清场由读条组件自己按「t 回到 0」判定（见 `TerritoryChestSettleBarView.render`）。
        this.settleReadout = readout ?? null;
        // 落地通知是**每场一次**：上一场同一资源已经通知过，不能带过来把这一场的第一枚吞掉。
        this.landedResIds.clear();
        this.flyStartFired = false;
        this.node.active = true;
        this.applyChestFrames();
        this.chest.active = true;
        this.apply(0);
    }

    /** 立刻收尾（换章 / 页面销毁前调）。**不触发** `onDone` —— 打断不是"播完了"。 */
    stop(): void {
        this.elapsed = -1;
        this.onDone = null;
        this.flyStartFired = false;
        if (this.node && this.node.isValid !== false) this.node.active = false;
        for (const slot of this.fountainSlots) slot.hide();
        for (const slot of this.flySlots) slot.hide();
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
        // 落地通知必须在停播判断之前：最后几枚图标是在收尾段落地的
        this.fireLandings(this.elapsed);
        // 停播看 `territoryChestEndSeconds` 而不是 `totalSeconds`
        if (this.elapsed >= territoryChestEndSeconds(spec, this.flyCount)) {
            const done = this.onDone;
            this.stop();
            done?.();
            return;
        }
        this.apply(this.elapsed);
    }

    // ── 每帧写入 ──

    /** 推进「落地通知」：哪些资源的第一枚图标已经飞到资源栏了。 */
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
        this.chestOpacity.opacity = Math.round(Math.max(0, Math.min(1, this.tailFade)) * 255);
        // 落位补偿按当前缩放乘一次：让「可见区中心」恒在 origin 上 ⇒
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
        // 第三参数是本次的倍率（按奖励总量 1.08 / 1.35 / 2.3）—— 不传就会按参数表的 2.3 推
        const fx = territoryChestCameraFx(spec, t, this.cameraZoom);
        this.cameraFocus = fx.focus;
        // 缩放要绕「箱口」而不是屏幕中心，否则推镜时宝箱会漂走；同时视角中心要从格心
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

    private applyGlow(spec: ITerritoryChestSpec, t: number): void {
        const g = this.glow;
        g.clear();
        // 光晕跟着「开盖之后」走：开盖前没有，甩开的过程中亮起，之后一直亮到收尾。
        const openRatio = spec.lidSeconds > 0
            ? Math.max(0, Math.min(1, (t - spec.lidStart) / spec.lidSeconds))
            : (t >= spec.lidStart ? 1 : 0);
        if (openRatio <= 0.01) return;
        // 收尾不再单独算一条「总时长前 0.6s 开始变暗」的曲线：那是一条独立于奖励的时间线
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
            for (const slot of this.fountainSlots) slot.hide();
            return;
        }
        this.ensureFountainSlots(count);
        for (let index = 0; index < this.fountainSlots.length; index += 1) {
            const slot = this.fountainSlots[index];
            const fx = index < count ? territoryChestFountainFx(spec, this.seed, index, t) : null;
            if (!fx) {
                slot.hide();
                continue;
            }
            const alpha = Math.round(Math.max(0, Math.min(1, fx.opacity * this.tailFade)) * 255);
            slot.renderFountain(this.origin.x + fx.x, this.origin.y + 10 + fx.y, fx.scale, fx.rotationDeg, alpha);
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
        // 粒子数由 `play()` 按奖励总量算好（5 / 15 / 30），不再受 `rewards.length` 限制
        const count = this.flyCount;
        if (count <= 0 || this.rewards.length === 0) {
            for (const slot of this.flySlots) slot.hide();
            return;
        }
        this.ensureFlySlots(count);
        // 宝箱可能已被镜头挪到屏幕中央 ⇒ 飞行起点要跟着走
        const originX = this.origin.x * (1 - this.cameraFocus);
        const originY = this.origin.y * (1 - this.cameraFocus);
        for (let index = 0; index < this.flySlots.length; index += 1) {
            const slot = this.flySlots[index];
            const fx = index < count ? territoryChestFlyFx(spec, index, t, count) : null;
            if (!fx) {
                slot.hide();
                continue;
            }
            // 非钱包类奖励改道飞向底部卡牌入口，此处仅保留钱包类资源在页面内飞行动画。
            if (isTerritoryHeroRewardResId(this.rewards[index % this.rewards.length]?.resId)) {
                slot.hide();
                continue;
            }
            // 错峰让每枚的起点略微抖开，免得几十枚从同一个点起跳（规格 §0.3 多枚错峰）。
            const jitterX = (index % 2 === 0 ? -1 : 1) * (6 + (index % 5) * 2.5);
            const startX = originX + jitterX;
            const startY = originY + 16 + (index % 6) * 5;
            // 终点按这一枚的 resId 各自算：银币落资源栏第 1 格、体力落第 2 格。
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
            const alpha = Math.round(Math.max(0, Math.min(1, fx.opacity * this.tailFade)) * 255);
            const amount = this.rewards[index % this.rewards.length]?.amount ?? 0;
            const text = `+${Math.max(0, Math.round(amount))}`;
            slot.renderFly(x, y, fx.scale, alpha, text);
        }
    }

    // ── 节点装配 ──

    /** 把宝箱美术裁成「箱体 + 箱盖」两片并对齐。 */
    /** 注入帧后量一次尺寸（所有帧同画布，只用第一张有图的帧量）。 */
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
            const node = instantiate(this.fountainTemplate);
            const slot = node.getComponent(TerritoryChestSlotView);
            if (!slot) {
                node.destroy();
                throw new Error('[TerritoryChestView] fountainTemplate 缺少 TerritoryChestSlotView 组件');
            }
            slot.mount(this.fountain, `FountainSlot_${index}`, false);
            this.fountainSlots.push(slot);
        }
        // 图标按奖励条目轮流取，保证多种奖励都能展示。
        for (let index = 0; index < this.fountainSlots.length; index += 1) {
            const entry = this.rewards.length ? this.rewards[index % this.rewards.length] : null;
            this.fountainSlots[index].setFrame(entry?.frame ?? null);
        }
    }

    private ensureFlySlots(count: number): void {
        while (this.flySlots.length < count) {
            const index = this.flySlots.length;
            const node = instantiate(this.flyTemplate);
            const slot = node.getComponent(TerritoryChestSlotView);
            if (!slot?.hasAmountLabel) {
                node.destroy();
                throw new Error('[TerritoryChestView] flyTemplate 缺少 TerritoryChestSlotView 或 amountLabel 组件');
            }
            slot.mount(this.flyLayer, `FlySlot_${index}`, false);
            this.flySlots.push(slot);
        }
        // 图标按奖励条目轮流取（与 `applyFly` / 喷发同一口径）：粒子数可能多于奖励条目数
        for (let index = 0; index < this.flySlots.length; index += 1) {
            const entry = this.rewards.length ? this.rewards[index % this.rewards.length] : null;
            this.flySlots[index].setFrame(entry?.frame ?? null);
        }
    }

    /** 暗角 / 压暗（只有强档会传非 0）。 */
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

/** 光柱落点光环的剩余强度（`0` = 不画）。 */
function territoryChestBeamRing(spec: ITerritoryChestSpec, t: number): number {
    if (!(spec.beamDownSeconds > 0)) return 0;
    const start = spec.beamStart + spec.beamDownSeconds;
    const seconds = 0.35;
    if (t < start || t > start + seconds) return 0;
    return 1 - (t - start) / seconds;
}
