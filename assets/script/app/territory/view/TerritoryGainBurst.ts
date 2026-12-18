import { _decorator, Component, Sprite, UIOpacity, type Node, type SpriteFrame } from 'cc';
import {
    TERRITORY_GAIN_BURST_COUNT,
    territoryBurstParticle,
    territoryBurstTotalSeconds,
} from './TerritoryResourceGain';

const { ccclass, property } = _decorator;

@ccclass('TerritoryGainBurst')
export class TerritoryGainBurst extends Component {
    @property({ type: [Sprite], group: '节点引用', tooltip: '12 颗粒子（prefab 预挂，顺序即粒子序）' })
    particles: Sprite[] = [];

    private readonly slots: ITerritoryBurstParticleNode[] = [];
    private seed = 0;
    private count = TERRITORY_GAIN_BURST_COUNT;
    private elapsed = -1;

    play(
        originX: number,
        originY: number,
        seed: number,
        frames: readonly (SpriteFrame | null)[],
        count: number = TERRITORY_GAIN_BURST_COUNT,
    ): void {
        this.bindParticles();
        this.node.setPosition(originX, originY, 0);
        this.node.active = true;
        this.seed = Math.floor(seed) | 0;
        this.count = Math.max(1, Math.min(this.slots.length, Math.floor(count) || 1));
        this.elapsed = 0;
        for (let index = 0; index < this.slots.length; index += 1) {
            const particle = this.slots[index];
            const frame = index < this.count && frames.length ? frames[index % frames.length] ?? null : null;
            particle.sprite.spriteFrame = frame;
            if (index >= this.count) particle.node.active = false;
        }
        this.apply(0);
    }

    step(dt: number): boolean {
        if (this.elapsed < 0) return false;
        this.elapsed += dt;
        if (this.elapsed >= territoryBurstTotalSeconds(this.count)) {
            this.stop();
            return false;
        }
        if (!this.apply(this.elapsed)) {
            this.stop();
            return false;
        }
        return true;
    }

    stop(): void {
        this.elapsed = -1;
        this.node.active = false;
        for (const particle of this.slots) {
            particle.node.active = false;
        }
    }

    private bindParticles(): void {
        if (this.slots.length === this.particles.length) return;
        this.slots.length = 0;
        for (const sprite of this.particles) {
            const node = sprite.node;
            const opacity = node.getComponent(UIOpacity);
            if (!opacity) continue;
            this.slots.push({ node, sprite, opacity });
        }
    }

    private apply(elapsed: number): boolean {
        let alive = false;
        for (let index = 0; index < this.slots.length; index += 1) {
            const { node, opacity } = this.slots[index];
            const fx = index < this.count ? territoryBurstParticle(this.seed, index, elapsed, this.count) : null;
            if (!fx) {
                node.active = false;
                continue;
            }
            alive = true;
            node.active = true;
            node.setPosition(fx.offsetX, fx.offsetY, 0);
            node.setScale(fx.scale, fx.scale, 1);
            node.angle = fx.rotation;
            opacity.opacity = Math.max(0, Math.min(255, Math.round(fx.opacity * 255)));
        }
        return alive;
    }
}

interface ITerritoryBurstParticleNode {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly opacity: UIOpacity;
}
