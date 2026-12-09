import { _decorator, Component, Sprite, UIOpacity, type Node, type SpriteFrame } from 'cc';
import {
    TERRITORY_GAIN_BURST_COUNT,
    territoryBurstParticle,
    territoryBurstTotalSeconds,
} from './TerritoryResourceGain';

const { ccclass, property } = _decorator;

/** 获得银币或体力时的喷发表现。 */
@ccclass('TerritoryGainBurst')
export class TerritoryGainBurst extends Component {
    /** 12 颗粒子（prefab 预挂，顺序即粒子序）。 */
    @property({ type: [Sprite], group: '节点引用', tooltip: '12 颗粒子（prefab 预挂，顺序即粒子序）' })
    particles: Sprite[] = [];

    private readonly slots: ITerritoryBurstParticleNode[] = [];
    private seed = 0;
    /** 本次喷发的粒子数（`play` 传入；池里节点按**满喷**建好，多出来的收起来）。 */
    private count = TERRITORY_GAIN_BURST_COUNT;
    /** < 0 = 空闲（可被复用）。 */
    private elapsed = -1;

    /** 从 `(originX, originY)` 喷一次（世界外的局部坐标：与格子同坐标系，由调用方给）。 */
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
            // 超出本次个数的槽位：图也清掉，免得下次少喷时留着上一喷的残影。
            const frame = index < this.count && frames.length ? frames[index % frames.length] ?? null : null;
            if (particle.sprite.spriteFrame !== frame) particle.sprite.spriteFrame = frame;
            if (index >= this.count && particle.node.active) particle.node.active = false;
        }
        this.apply(0);
    }

    /** 每帧推进。@returns 是否还在喷（false = 整喷放完，调用方可回收）。 */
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

    /** 立刻收尾（换章 / 重渲染前调）：整喷收起，位置留给下次 `play` 重设。 */
    stop(): void {
        this.elapsed = -1;
        if (this.node.active) this.node.active = false;
        // 不只收容器：池里躺着的粒子组必须是「一颗粒子都不亮」的干净状态。
        for (const particle of this.slots) {
            if (particle.node.active) particle.node.active = false;
        }
    }

    /** 取 prefab 上预挂的 `Sprite` / `UIOpacity`（只取一次，之后逐帧直写）。 */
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

    /** 把这一帧的表现写进节点。 */
    private apply(elapsed: number): boolean {
        let alive = false;
        for (let index = 0; index < this.slots.length; index += 1) {
            const { node, opacity } = this.slots[index];
            // 本次没打算喷这么多颗 ⇒ 这一槽一律收起（不参与「还活着吗」的判定）。
            const fx = index < this.count ? territoryBurstParticle(this.seed, index, elapsed, this.count) : null;
            // null = 这颗还没出发（错峰）或已经消失 ⇒ 直接收起，别让它停在上一帧的位置上。
            if (!fx) {
                if (node.active) node.active = false;
                continue;
            }
            alive = true;
            if (!node.active) node.active = true;
            node.setPosition(fx.offsetX, fx.offsetY, 0);
            // 需求 取消垂直反转（旧版 `setScale(baseScale, baseScale·cos(...), 1)`）
            node.setScale(fx.scale, fx.scale, 1);
            node.angle = fx.rotation;
            const alpha = Math.max(0, Math.min(255, Math.round(fx.opacity * 255)));
            if (opacity.opacity !== alpha) opacity.opacity = alpha;
        }
        return alive;
    }
}

interface ITerritoryBurstParticleNode {
    readonly node: Node;
    readonly sprite: Sprite;
    /** 每颗粒子**各自**淡出 ⇒ 一颗一个 `UIOpacity`（根上一个管不了错峰）。 */
    readonly opacity: UIOpacity;
}
