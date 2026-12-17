import { _decorator, Component, Graphics, Label, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import {
    TERRITORY_MONSTER_BOX_SETTLE,
    TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT,
    territoryMonsterBoxSettleTierOf,
    type ITerritoryMonsterBoxSettleReadout,
    type TERRITORY_MONSTER_BOX_SETTLE_TIER,
} from '../model/TerritoryMonsterBoxSettle';

const { ccclass, property } = _decorator;

/** 切档动效：旧图消失时长 / 新图弹出时长（秒）。 */
const TIER_SWITCH_OUT_SECONDS = 0.1;
const TIER_SWITCH_IN_SECONDS = 0.24;
/** 切档时收小到的缩放（旧图收小消失 → 新图从这个大小弹回 1）。 */
const TIER_SWITCH_FROM_SCALE = 0.55;
/**
 * 档位艺术字的顶边（读条坐标系）。
 *
 * 底槽是 133×16（y ∈ -8…+8），旧的 18px 文案 Label 高 24、中心 y=-21 ⇒ 顶边 -9 正好贴槽底。
 * 四张艺术字带金币 / 皇冠 / 彩带装饰、比 24 高，所以统一**钉住顶边**、向下生长，
 * 不许往上顶进进度条。
 */
const TIER_TOP_Y = -10;

/**
 * 巡逻宝箱胜利结算的**读条**（内联在 `MainTerritoryMap.prefab` 的 `TerritoryChestSettleBar` 节点）。
 *
 * 尺寸、位置、整组缩放、字号、描边、锚点全在 prefab，本组件只写「每帧会变的东西」：
 * 镜头反向补偿、进度药丸、百分比与档位艺术字、收尾透明度。
 * 由 `TerritoryChestView` 在同一帧驱动（同一个 `origin` / `zoom`），保证读条跟宝箱一起推近。
 *
 * 档位展示（2026-12-15 第 228 批，用户口径）：
 * 「用艺术字图片代替【超级大奖】的文字UI，细分成4个档位：0-99 不错，100-250 运气爆棚，
 * 251-350 显示欧皇，351+ 显示超级大奖；艺术字图片大小只比现在的文字UI略大，
 * 当比例跳动切换图片，图片有个消失切换生成新图片的效果」。
 *
 * 🔴 档位图跟的是**正在跳动的百分比**（`percent × eased`），不是最终 `readout.percent`：
 * 读条期间数字从 0 往上爬，跨过 100 / 251 / 351 就换图并播一次「消失 → 生成」。
 */
@ccclass('TerritoryChestSettleBarView')
export class TerritoryChestSettleBarView extends Component {
    @property({ type: Sprite, tooltip: 'Track：底槽（chest_time_bg，页面注入）' })
    track: Sprite = null!;

    @property({ type: Graphics, tooltip: 'Fill：每帧重画的填充药丸' })
    fill: Graphics = null!;

    @property({ type: UITransform, tooltip: 'Fill 的 UITransform：药丸原生尺寸' })
    fillTransform: UITransform = null!;

    @property({ type: Label, tooltip: 'Percent：百分比数字（条右端外侧，左中锚）' })
    percentLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Tier：档位艺术字（四档图按比例切换，页面注入）' })
    tierSprite: Sprite = null!;

    @property({ type: UITransform, tooltip: 'Tier 的 UITransform：按图片宽高比写显示尺寸' })
    tierTransform: UITransform = null!;

    @property({ type: UIOpacity, tooltip: 'Tier 的 UIOpacity：切档时旧图淡出 / 新图淡入' })
    tierOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, tooltip: '整组透明度：收尾跟着开箱一起淡' })
    barOpacity: UIOpacity = null!;

    /** prefab 的设计值与填充原生尺寸；首次绘制时取一次，之后不再回写（prefab 是唯一真源）。 */
    private designScale = 1;
    private offsetY = 0;
    private fillFullWidth = 0;
    private fillHeight = 0;
    private ready = false;

    /** 四档艺术字帧（页面注入；缺哪档就是 null，该档不显图）。 */
    private tierFrames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> = {};
    /** 当前实际显示着的档位图（`null` = 本场还没显过）。 */
    private tierCurrent: TERRITORY_MONSTER_BOX_SETTLE_TIER | null = null;
    /** 当前目标档位（比例跳动跨过阈值就换它）。 */
    private tierTarget: TERRITORY_MONSTER_BOX_SETTLE_TIER | null = null;
    /** 切档动画的起始时刻（`null` = 没在播切换）。 */
    private tierSwitchStart: number | null = null;
    /** 上一帧的 `t`：新一场从 0 重来（`t` 变小）⇒ 自动清场，旧档位图不带进新一场。 */
    private lastT = -1;

    /** 注入底槽贴图（页面资源就绪后调；不注入 = 只画填充与文字，底槽留空）。 */
    setArt(frame: SpriteFrame | null): void {
        this.track.spriteFrame = frame;
    }

    /** 注入四档艺术字（页面资源就绪后调；可多次调，后到的图会立刻刷新当前档）。 */
    setTierFrames(frames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null): void {
        this.tierFrames = frames ?? {};
        if (this.tierCurrent !== null) this.applyTierArt(this.tierCurrent);
    }

    /** 收起整组（普通固定格宝箱走这条路）。 */
    hide(): void {
        this.node.active = false;
        this.reset();
    }

    /**
     * 开新一场前清场：档位回到「没显过」、图片清空、缩放 / 透明度复位。
     *
     * `render` 里靠 `t < lastT` 自动调用（`play()` 的 `apply(0)` 会把 `t` 拉回 0），
     * 所以开箱视图不需要额外记得调；`hide()` 也会清一次。
     */
    reset(): void {
        this.tierCurrent = null;
        this.tierTarget = null;
        this.tierSwitchStart = null;
        this.lastT = -1;
        this.tierSprite.spriteFrame = null;
        this.tierOpacity.opacity = 255;
    }

    /**
     * 画一帧。
     *
     * @param readout model 判好的比例 / 档位 / 文案 / 颜色
     * @param t 本场已播秒数（`play()` 归零，所以进度天然重来）
     * @param fade 收尾淡出系数（`1` = 正常，`0` = 全灭）
     * @param origin 箱口在页面坐标系里的位置
     * @param zoom 镜头推近倍率（`stage.scale.x`）
     */
    render(readout: ITerritoryMonsterBoxSettleReadout, t: number, fade: number, origin: Vec3, zoom: number): void {
        // 新一场 `t` 从 0 重来：上一场的「超级大奖」不许留在这一场 0% 的第一帧。
        if (t < this.lastT) this.reset();
        this.lastT = t;
        this.ensureReady();
        this.node.active = true;
        // 反向缩放：镜头把 stage 放大 k 倍，条要除回去才保持设计大小（否则弱档 / 强档字号差一倍）。
        const scale = this.designScale / Math.max(0.001, zoom);
        this.node.setScale(scale, scale, 1);
        // 纵向偏移也要除一次：stage 的缩放会把**子节点的局部位移**一起放大，
        // 只除自己的 scale 的话强档（k=2.3）条会被甩到箱子下面 133px 处。
        this.node.setPosition(origin.x, origin.y + this.offsetY / Math.max(0.001, zoom), 0);
        const eased = easingProgress(t);
        this.barOpacity.opacity = Math.round(255 * Math.max(0, Math.min(1, fade)));
        this.drawFill(readout, eased);
        const shownPercent = Math.round(readout.percent * eased);
        this.percentLabel.string = `${shownPercent}%`;
        this.renderTier(shownPercent, t);
    }

    /** 档位艺术字：跟随跳动的百分比换档，跨档时播「旧图消失 → 新图生成」。 */
    private renderTier(shownPercent: number, t: number): void {
        const liveTier = territoryMonsterBoxSettleTierOf(shownPercent);
        if (this.tierTarget === null) {
            // 本场首次：直接显示 0% 那一档，不播「生成」动画（起步不该闪一下）。
            this.tierTarget = liveTier;
            this.tierCurrent = liveTier;
            this.tierSwitchStart = null;
            this.applyTierArt(liveTier);
        } else if (this.tierTarget !== liveTier) {
            // 比例跳动跨过阈值 ⇒ 换档；若上一次切档还没播完就被打断，从当前图重新收小再弹新图。
            this.tierTarget = liveTier;
            this.tierSwitchStart = t;
        }
        this.writeTierPose(t);
    }

    /** 每帧写档位图的缩放 / 透明度，并在「消失段」结束那一刻换成目标档的图。 */
    private writeTierPose(t: number): void {
        let scale = 1;
        let opacity = 255;
        if (this.tierSwitchStart !== null) {
            const elapsed = Math.max(0, t - this.tierSwitchStart);
            if (elapsed < TIER_SWITCH_OUT_SECONDS) {
                // ① 旧图消失：收小 + 淡出
                const u = TIER_SWITCH_OUT_SECONDS > 0 ? elapsed / TIER_SWITCH_OUT_SECONDS : 1;
                scale = 1 - (1 - TIER_SWITCH_FROM_SCALE) * u;
                opacity = Math.round(255 * (1 - u));
            } else {
                // ② 生成新图：换成目标档图，从收小的状态弹回 + 淡入
                const target = this.tierTarget;
                if (target !== null && target !== this.tierCurrent) {
                    this.tierCurrent = target;
                    this.applyTierArt(target);
                }
                const span = elapsed - TIER_SWITCH_OUT_SECONDS;
                const v = TIER_SWITCH_IN_SECONDS > 0
                    ? Math.min(1, span / TIER_SWITCH_IN_SECONDS)
                    : 1;
                scale = TIER_SWITCH_FROM_SCALE + (1 - TIER_SWITCH_FROM_SCALE) * easeOutBack(v);
                opacity = Math.round(255 * Math.min(1, v * 2));
                if (v >= 1) {
                    this.tierSwitchStart = null;
                    scale = 1;
                    opacity = 255;
                }
            }
        }
        this.tierSprite.node.setScale(scale, scale, 1);
        this.tierOpacity.opacity = opacity;
    }

    /** 把某一档的艺术字写进 Sprite，并按该图宽高比落位（顶边钉在底槽下沿，向下生长）。 */
    private applyTierArt(tier: TERRITORY_MONSTER_BOX_SETTLE_TIER): void {
        const frame = this.tierFrames[tier] ?? null;
        this.tierSprite.spriteFrame = frame;
        const height = TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT[tier];
        if (!frame || !(height > 0)) {
            this.tierTransform.setContentSize(0, 0);
            return;
        }
        // 四张图都已裁掉透明空白：帧矩形的宽高比就是可见内容的宽高比。
        const rect = frame.rect;
        const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
        const width = height * aspect;
        this.tierTransform.setContentSize(width, height);
        this.tierTransform.node.setPosition(0, TIER_TOP_Y - height / 2, 0);
    }

    /** 填充药丸：左对齐往右长，最小宽度给一个圆角直径（短条才不会读成一个点）。 */
    private drawFill(readout: ITerritoryMonsterBoxSettleReadout, eased: number): void {
        const g = this.fill;
        g.clear();
        const ratio = Math.max(0, Math.min(1, readout.fill * eased));
        if (ratio <= 0) return;
        const width = Math.max(this.fillHeight, this.fillFullWidth * ratio);
        // 直接改 Graphics 自己的填充色实例：既拿到本帧颜色，又不在每帧 new Color。
        g.fillColor.set(readout.rgb[0], readout.rgb[1], readout.rgb[2], 255);
        g.roundRect(-this.fillFullWidth / 2, -this.fillHeight / 2, width, this.fillHeight, this.fillHeight / 2);
        g.fill();
    }

    private ensureReady(): void {
        if (this.ready) return;
        this.ready = true;
        this.designScale = this.node.scale.x;
        this.offsetY = this.node.position.y;
        this.fillFullWidth = this.fillTransform.width;
        this.fillHeight = this.fillTransform.height;
    }
}

/** 读条进度：`readSeconds` 内爬到 1、之后定住；缓动与旧实现一致（`quadOut`）。 */
function easingProgress(t: number): number {
    const seconds = TERRITORY_MONSTER_BOX_SETTLE.readSeconds;
    const progress = seconds > 0 ? Math.min(1, Math.max(0, t / seconds)) : 1;
    return 1 - (1 - progress) * (1 - progress);
}

/** 新图弹出：`easeOutBack`（冲过 1 一点再回弹，读起来是「生成」而不是平移）。 */
function easeOutBack(x: number): number {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const p = Math.max(0, Math.min(1, x)) - 1;
    return 1 + c3 * p * p * p + c1 * p * p;
}
