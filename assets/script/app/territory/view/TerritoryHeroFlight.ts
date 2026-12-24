import { _decorator, Component, Sprite, UIOpacity, type Node, type SpriteFrame } from 'cc';
import {
    TERRITORY_HERO_FLIGHT_SECONDS,
    territoryHeroFlightArriveAt,
    territoryHeroFlightCountOf,
    territoryHeroFlightDistance,
    territoryHeroFlightSecondsAtSpeed,
    territoryHeroFlightTotalSeconds,
    writeTerritoryHeroFlightFx,
    type ITerritoryHeroFlightFxSink,
} from './TerritoryHeroReward';

const { ccclass, property } = _decorator;


export interface ITerritoryHeroFlightEntry {
    readonly frame: SpriteFrame | null;
}

export interface ITerritoryHeroFlightPoint {
    readonly x: number;
    readonly y: number;
}

interface ITerritoryHeroFlightSlot {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly opacity: UIOpacity;
    startX: number;
    startY: number;
    controlX: number;
    lift: number;
}

@ccclass('TerritoryHeroFlight')
export class TerritoryHeroFlight extends Component {
    @property({ type: [Sprite], group: '节点引用', tooltip: '8 枚飞行图标（prefab 预挂，顺序即飞行序）' })
    icons: Sprite[] = [];

    @property({ type: [UIOpacity], group: '节点引用', tooltip: '与 icons 对应的 UIOpacity（prefab 预挂）' })
    iconOpacities: UIOpacity[] = [];

    private readonly slots: ITerritoryHeroFlightSlot[] = [];
    private readonly frame: ITerritoryHeroFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    private count = 0;
    private targetX = 0;
    private targetY = 0;
    private arrivedAt = 0;
    private totalSeconds = 0;
    /** 单枚飞行时长（秒）：按起点→终点直线距离 ÷ 320px/s 算，见 `TerritoryHeroReward`。 */
    private flightSeconds = TERRITORY_HERO_FLIGHT_SECONDS;
    private elapsed = -1;
    private landed = false;
    private onLanded: (() => void) | null = null;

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
        this.flightSeconds = territoryHeroFlightSecondsAtSpeed(territoryHeroFlightDistance(origin, target));
        this.arrivedAt = territoryHeroFlightArriveAt(0, this.count, this.flightSeconds);
        this.totalSeconds = territoryHeroFlightTotalSeconds(this.count, this.flightSeconds);
        this.elapsed = 0;
        this.landed = false;
        this.onLanded = onLanded;
        this.node.active = true;
        for (let index = 0; index < this.slots.length; index += 1) {
            const slot = this.slots[index];
            if (index >= this.count) {
                slot.sprite.spriteFrame = null;
                slot.node.active = false;
                continue;
            }
            slot.sprite.spriteFrame = entries[index % entries.length]?.frame ?? null;
            this.aimSlot(slot, index, origin);
        }
        this.apply(0);
        return true;
    }

    step(dt: number): boolean {
        if (this.elapsed < 0) return false;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.elapsed += step;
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

    stop(): void {
        this.elapsed = -1;
        this.count = 0;
        this.flightSeconds = TERRITORY_HERO_FLIGHT_SECONDS;
        this.landed = false;
        this.onLanded = null;
        if (this.node && this.node.isValid !== false) this.node.active = false;
        for (const slot of this.slots) {
            if (slot.node && slot.node.isValid !== false) slot.node.active = false;
        }
    }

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

    private aimSlot(slot: ITerritoryHeroFlightSlot, index: number, origin: ITerritoryHeroFlightPoint): void {
        const startX = origin.x + (index % 2 === 0 ? -1 : 1) * (6 + (index % 5) * 2);
        const startY = origin.y + 16 + (index % 6) * 5;
        slot.startX = startX;
        slot.startY = startY;
        slot.controlX = startX + (this.targetX - startX) * 0.3;
        slot.lift = Math.abs(this.targetY - startY);
    }

    private apply(elapsed: number): void {
        const frame = this.frame;
        const targetX = this.targetX;
        const targetY = this.targetY;
        for (let index = 0; index < this.count; index += 1) {
            const slot = this.slots[index];
            if (!writeTerritoryHeroFlightFx(elapsed, index, this.count, frame, this.flightSeconds)) {
                slot.node.active = false;
                continue;
            }
            slot.node.active = true;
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
            if (slot.node.scale.x !== frame.scale) slot.node.setScale(frame.scale, frame.scale, 1);
            slot.opacity.opacity = Math.max(0, Math.min(255, Math.round(frame.opacity * 255)));
        }
    }
}
