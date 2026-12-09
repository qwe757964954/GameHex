import { _decorator, Component, Sprite, UIOpacity, type Node, type SpriteFrame } from 'cc';
import {
    territoryHeroFlightArriveAt,
    territoryHeroFlightCountOf,
    territoryHeroFlightTotalSeconds,
    writeTerritoryHeroFlightFx,
    type ITerritoryHeroFlightFxSink,
} from './TerritoryHeroReward';

const { ccclass, property } = _decorator;

/** 随机格「碎片 / 种族经验 → 飞向底部英雄按钮」的轻量飞行（②）。 */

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
    /** 飞行槽位（prefab 预挂，顺序即飞行序）。 */
    @property({ type: [Sprite], group: '节点引用', tooltip: '8 枚飞行图标（prefab 预挂，顺序即飞行序）' })
    icons: Sprite[] = [];

    @property({ type: [UIOpacity], group: '节点引用', tooltip: '与 icons 对应的 UIOpacity（prefab 预挂）' })
    iconOpacities: UIOpacity[] = [];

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

    /** 起播一次飞行。 */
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
        if (this.node && this.node.isValid !== false && this.node.active) this.node.active = false;
        // 不只收根：池里躺着的实例必须是「一枚都不亮」的干净状态。
        for (const slot of this.slots) {
            if (slot.node && slot.node.isValid !== false && slot.node.active) slot.node.active = false;
        }
    }

    /** 取 prefab 上预挂的 `Sprite` / `UIOpacity`（只取一次，之后逐帧直写）。 */
    private bindIcons(): void {
        if (this.slots.length === this.icons.length) return;
        this.slots.length = 0;
        for (let index = 0; index < this.icons.length; index += 1) {
            const sprite = this.icons[index];
            const opacity = this.iconOpacities[index] ?? sprite.node.getComponent(UIOpacity);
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

    /** 把这一帧写进节点；二次贝塞尔与 `TerritoryChestView.applyFly` 同款。 */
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
