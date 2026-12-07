import { _decorator, Component, Sprite, UIOpacity, type Node, type SpriteFrame } from 'cc';
import {
    TERRITORY_GAIN_BURST_COUNT,
    territoryBurstParticle,
    territoryBurstTotalSeconds,
} from './TerritoryResourceGain';

const { ccclass, property } = _decorator;

/**
 * 获得银币或体力时的喷发表现。
 *
 * 12 颗图标从格心按倒锥形喷出，飞行中放大并自转，落地后快速淡出。
 * 曲线在 `view/TerritoryResourceGain`，本类只逐帧写节点；粒子节点、`Sprite`、`UIOpacity`
 * 全部预挂在 `ui/territory/TerritoryGainBurst.prefab`，代码**不建节点、不拼组件**。
 * 一次喷发 = 一个 prefab 实例，由 `TerritoryMapView` 池化复用，不建 tween。
 */
@ccclass('TerritoryGainBurst')
export class TerritoryGainBurst extends Component {
    /**
     * 12 颗粒子（prefab 预挂，顺序即粒子序）。
     *
     * 一次喷发按奖励总量分级（5 / 9 / 12 颗），池里实例按**满喷**预置，
     * `play` 时只亮前 `count` 颗；多出来的槽位只收起，不重建。
     */
    @property({ type: [Sprite], group: '节点引用', tooltip: '12 颗粒子（prefab 预挂，顺序即粒子序）' })
    particles: Sprite[] = [];

    private readonly slots: ITerritoryBurstParticleNode[] = [];
    private seed = 0;
    /** 本次喷发的粒子数（`play` 传入；池里节点按**满喷**建好，多出来的收起来）。 */
    private count = TERRITORY_GAIN_BURST_COUNT;
    /** < 0 = 空闲（可被复用）。 */
    private elapsed = -1;

    /**
     * 从 `(originX, originY)` 喷一次（**世界外的局部坐标**：与格子同坐标系，由调用方给）。
     *
     * @param frames 本次喷发要用的图，按粒子序**轮流取**（同时给银币 + 体力时两种图各喷一半）。
     * 空数组 = 图还没加载出来 ⇒ 粒子是空的（不闪不报错），与飘字「缺图仍照常升」同一口径。
     * @param seed 抖动种子：调用方每次点击换一个 ⇒ 同一格连点两次图案不同（纯函数可复现）。
     * @param count 本次吐几颗（按奖励总量分级，见 `territoryBurstCountForTotal`）；
     * 缺省满喷。超出池容量的值按满喷算，绝不越界。
     */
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

    /**
     * 每帧推进。@returns 是否还在喷（false = 整喷放完，调用方可回收）。
     *
     * 收尾判据是「**一颗活着的都没有**」，而不是死等到 `TOTAL_SECONDS`：
     * 12 颗是按错峰各自抛物线落回台面就收的，最后一颗通常 1.2s 左右就没了，
     * 硬等到上限（1.54s）会让容器白挂 0.3s 的空帧。
     * `TOTAL_SECONDS` 只作**硬上限**兜底（脏数据让某颗永不到期时不至于挂死）。
     */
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
        // 只收容器的话，上一喷先出场的几颗会留着 `active = true`，
        // 谁要是复用前忘了 `play`（或将来有人直接读粒子状态）就会看到上一喷的残影。
        for (const particle of this.slots) {
            if (particle.node.active) particle.node.active = false;
        }
    }

    /**
     * 取 prefab 上预挂的 `Sprite` / `UIOpacity`（只取一次，之后逐帧直写）。
     *
     * 不在 `onLoad` 里取：prefab 根是 inactive，实例刚 `instantiate` 出来时组件还没走生命周期，
     * 而 `play()` 会先把根点亮再落第一帧 —— 在 `play` 入口显式绑定，两条路径都稳。
     */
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

    /**
     * 把这一帧的表现写进节点。
     *
     * @returns 是否还有活着的粒子（`false` = 整喷可以收）。
     */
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
            // 需求 **取消垂直反转**（旧版 `setScale(baseScale, baseScale·cos(...), 1)`），
            // 改成「由小变大 + 持续自转」：
            // · 横纵**等比**，同一帧读到 x ≠ y 就是错的（那正是旧版的翻面）；
            // · `angle` 是绕屏幕法线的平面旋转（度），由模型累加给出 ⇒ 这里直接写，不取模。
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
