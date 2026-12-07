import { _decorator, Component, Sprite, UIOpacity, type Node, type SpriteFrame } from 'cc';
import {
    territoryHeroFlightArriveAt,
    territoryHeroFlightCountOf,
    territoryHeroFlightTotalSeconds,
    writeTerritoryHeroFlightFx,
    type ITerritoryHeroFlightFxSink,
} from './TerritoryHeroReward';

const { ccclass, property } = _decorator;

/**
 * 随机格「碎片 / 种族经验 → 飞向底部英雄按钮」的**轻量飞行**（②）。
 *
 * 不复用 `TerritoryChestView` 的 Fly 层
 *
 * 那套 Fly 活在开箱覆盖层里，与三档镜头 / 光柱 / input 锁 / `onDone` 结算绑成一整台戏；
 * 随机格是「解锁即发奖」，本来就有格心喷发 + 一条合成读数，只需要**补一段**飞行。
 * 借它的壳会把「不弹窗、不锁输入」的随机格语义一起改掉。
 *
 * ⇒ 曲线另立真源 `view/TerritoryHeroReward`，但**贝塞尔公式与固定格同款**
 * （`TerritoryChestView.applyFly`），玩家看到的是同一种「奖励被收进按钮」的语言。
 *
 * 节点树全在 prefab 里
 *
 * 根 + `TERRITORY_HERO_FLIGHT_MAX_COUNT` 个槽位（`Sprite` + `UIOpacity`）预挂在
 * `ui/territory/TerritoryHeroFlight.prefab`，代码**不建节点、不拼组件**；
 * 一次飞行 = 一个 prefab 实例，由 `TerritoryMapView` 池化复用（换章 / 复位只收不销毁）。
 * 与 `TerritoryGainBurst` 同一套路：非 tween，逐帧 `step(dt)` 由 `TerritoryMapView.update`
 * 统一推进，时钟置 `-1` 即空闲。
 *
 * 帧循环零分配
 *
 * `update → stepHeroFlights → step → apply` 是每帧路径：帧数据从 `frame` 这块**复用对象**
 * 原地读写（`writeTerritoryHeroFlightFx`），起跳几何（含逐枚抖动、控制点）在 `play()` 里
 * 一批算一次，逐帧只剩多项式求值 + 写节点。
 */

export interface ITerritoryHeroFlightEntry {
    readonly frame: SpriteFrame | null;
}

/** 覆盖层局部坐标（页面坐标系，不跟地图镜头缩放）。 */
export interface ITerritoryHeroFlightPoint {
    readonly x: number;
    readonly y: number;
}

interface ITerritoryHeroFlightSlot {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly opacity: UIOpacity;
    /** 本次起飞的起点（含逐枚抖动），`play()` 一批算一次。 */
    startX: number;
    startY: number;
    /** 控制点 x；逐帧只按 `progress` 求值，不再重算 `startX + dx·0.3`。 */
    controlX: number;
    /** 控制点抬升基准 = `|targetY - startY|`，逐帧乘 `arcRatio`（该系数本身随时间略降）。 */
    lift: number;
}

@ccclass('TerritoryHeroFlight')
export class TerritoryHeroFlight extends Component {
    /**
     * 飞行槽位（prefab 预挂，顺序即飞行序）。
     *
     * 一次飞行按奖励种类分档（2 / 4 / 6 / 8 枚），prefab 按**满批**预置 8 套，
     * `play` 时只亮前 `count` 枚；多出来的槽位只收起，不重建。
     */
    @property({ type: [Sprite], group: '节点引用', tooltip: '8 枚飞行图标（prefab 预挂，顺序即飞行序）' })
    icons: Sprite[] = [];

    private readonly slots: ITerritoryHeroFlightSlot[] = [];
    /** 逐帧复用的帧数据：`update` 里绝不 `new` 对象，也不产生临时 Vec3。 */
    private readonly frame: ITerritoryHeroFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    private count = 0;
    /** 本批终点（覆盖层局部坐标），一批内不变。 */
    private targetX = 0;
    private targetY = 0;
    /** 本批两个时间边界：第一枚落地 / 整批收工 —— `play()` 算一次，逐帧只比数。 */
    private arrivedAt = 0;
    private totalSeconds = 0;
    /** < 0 = 空闲（可被复用）。 */
    private elapsed = -1;
    /** 本批只通知一次落地（第一枚到达时），避免按钮被连抖 8 次。 */
    private landed = false;
    private onLanded: (() => void) | null = null;

    /**
     * 起播一次飞行。
     *
     * @param origin 格心（覆盖层局部坐标，`TerritoryMapView.cellPointInNode` 给）
     * @param target 英雄按钮图标中心（覆盖层局部坐标，`setHeroRewardTargetWorld` 换算好）
     * @param entries 要飞的奖励图标，按 `index % entries.length` 轮流取；查不到图只是空图标
     * @param onLanded 第一枚落地时回调一次（页面据此让英雄按钮抖一下）
     */
    play(
        origin: ITerritoryHeroFlightPoint,
        target: ITerritoryHeroFlightPoint,
        entries: readonly ITerritoryHeroFlightEntry[],
        onLanded: (() => void) | null,
    ): boolean {
        if (!entries.length) return false;
        this.bindIcons();
        if (!this.slots.length) return false;
        this.count = Math.min(this.slots.length, territoryHeroFlightCountOf(entries.length));
        this.targetX = target.x;
        this.targetY = target.y;
        this.arrivedAt = territoryHeroFlightArriveAt(0, this.count);
        this.totalSeconds = territoryHeroFlightTotalSeconds(this.count);
        this.elapsed = 0;
        this.landed = false;
        this.onLanded = onLanded;
        this.node.active = true;
        for (let index = 0; index < this.slots.length; index += 1) {
            const slot = this.slots[index];
            // 超出本次个数的槽位：图也清掉，免得下次少飞时留着上一批的残影。
            if (index >= this.count) {
                if (slot.sprite.spriteFrame !== null) slot.sprite.spriteFrame = null;
                if (slot.node.active) slot.node.active = false;
                continue;
            }
            const frame = entries[index % entries.length]?.frame ?? null;
            if (slot.sprite.spriteFrame !== frame) slot.sprite.spriteFrame = frame;
            this.aimSlot(slot, index, origin);
        }
        this.apply(0);
        return true;
    }

    /** 每帧推进。@returns 是否还在飞（false = 已收工，调用方可回池）。 */
    step(dt: number): boolean {
        if (this.elapsed < 0) return false;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.elapsed += step;
        // 按**显式到达时刻**判，而不是看 `fx` 变 null 的隐式窗口（掉帧会漏）。
        if (!this.landed && this.elapsed >= this.arrivedAt) {
            this.landed = true;
            this.onLanded?.();
        }
        if (this.elapsed >= this.totalSeconds) {
            this.stop();
            return false;
        }
        this.apply(this.elapsed);
        return true;
    }

    /** 立刻收尾（换章 / 地图重建前调）：整批收起，节点留着给下次 `play` 复用。 */
    stop(): void {
        this.elapsed = -1;
        this.count = 0;
        this.landed = false;
        this.onLanded = null;
        if (this.node.active) this.node.active = false;
        // 不只收根：池里躺着的实例必须是「一枚都不亮」的干净状态。
        for (const slot of this.slots) {
            if (slot.node.active) slot.node.active = false;
        }
    }

    /**
     * 取 prefab 上预挂的 `Sprite` / `UIOpacity`（只取一次，之后逐帧直写）。
     *
     * 不在 `onLoad` 里取：prefab 根是 inactive，实例刚 `instantiate` 出来时组件还没走生命周期，
     * 而 `play()` 会先把根点亮再落第一帧 —— 在 `play` 入口显式绑定，两条路径都稳。
     */
    private bindIcons(): void {
        if (this.slots.length === this.icons.length) return;
        this.slots.length = 0;
        for (const sprite of this.icons) {
            const opacity = sprite.node.getComponent(UIOpacity);
            if (!opacity) continue;
            this.slots.push({ node: sprite.node, sprite, opacity, startX: 0, startY: 0, controlX: 0, lift: 0 });
        }
    }

    /** 本批几何：起点抖动 + 控制点一批算一次，逐帧只做多项式求值。 */
    private aimSlot(slot: ITerritoryHeroFlightSlot, index: number, origin: ITerritoryHeroFlightPoint): void {
        const startX = origin.x + (index % 2 === 0 ? -1 : 1) * (6 + (index % 5) * 2);
        const startY = origin.y + 16 + (index % 6) * 5;
        slot.startX = startX;
        slot.startY = startY;
        slot.controlX = startX + (this.targetX - startX) * 0.3;
        slot.lift = Math.abs(this.targetY - startY);
    }

    /**
     * 把这一帧写进节点；二次贝塞尔与 `TerritoryChestView.applyFly` 同款。
     *
     * 展开成多项式 `(1-p)²·S + 2(1-p)·p·C + p²·T`：三个系数逐帧只算一次、本批所有图标共用，
     * 比每枚各做 4 次 `lerp` 少一半乘加；帧数据从 {@link frame} 原地读，逐帧**零分配**。
     */
    private apply(elapsed: number): void {
        const frame = this.frame;
        const targetX = this.targetX;
        const targetY = this.targetY;
        for (let index = 0; index < this.count; index += 1) {
            const slot = this.slots[index];
            if (!writeTerritoryHeroFlightFx(elapsed, index, this.count, frame)) {
                if (slot.node.active) slot.node.active = false;
                continue;
            }
            if (!slot.node.active) slot.node.active = true;
            const p = frame.progress;
            const a = 1 - p;
            const aa = a * a;
            const ap2 = 2 * a * p;
            const pp = p * p;
            const controlY = slot.startY + slot.lift * frame.arcRatio;
            slot.node.setPosition(
                aa * slot.startX + ap2 * slot.controlX + pp * targetX,
                aa * slot.startY + ap2 * controlY + pp * targetY,
                0,
            );
            // 缩放只在出场前 0.18s 变化、之后恒 1：不判等就等于每帧白标一次变换脏。
            if (slot.node.scale.x !== frame.scale) slot.node.setScale(frame.scale, frame.scale, 1);
            const alpha = Math.max(0, Math.min(255, Math.round(frame.opacity * 255)));
            if (slot.opacity.opacity !== alpha) slot.opacity.opacity = alpha;
        }
    }
}
