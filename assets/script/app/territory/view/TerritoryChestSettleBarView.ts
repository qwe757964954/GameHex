import { _decorator, Component, Graphics, Label, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import { TERRITORY_MONSTER_BOX_SETTLE, type ITerritoryMonsterBoxSettleReadout } from '../model/TerritoryMonsterBoxSettle';

const { ccclass, property } = _decorator;

/**
 * 巡逻宝箱胜利结算的**读条**（`ui/territory/TerritoryChestSettleBar.prefab` 的根组件）。
 *
 * 尺寸、位置、整组缩放、字号、描边、锚点全在 prefab，本组件只写「每帧会变的东西」：
 * 镜头反向补偿、进度药丸、百分比与档位文案、收尾透明度。
 * 由 `TerritoryChestView` 在同一帧驱动（同一个 `origin` / `zoom`），保证读条跟宝箱一起推近。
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

    @property({ type: Label, tooltip: 'Tier：档位文案（条下方）' })
    tierLabel: Label = null!;

    @property({ type: UIOpacity, tooltip: '整组透明度：收尾跟着开箱一起淡' })
    barOpacity: UIOpacity = null!;

    /** prefab 的设计值与填充原生尺寸；首次绘制时取一次，之后不再回写（prefab 是唯一真源）。 */
    private designScale = 1;
    private offsetY = 0;
    private fillFullWidth = 0;
    private fillHeight = 0;
    private ready = false;

    /** 注入底槽贴图（页面资源就绪后调；不注入 = 只画填充与文字，底槽留空）。 */
    setArt(frame: SpriteFrame | null): void {
        this.track.spriteFrame = frame;
    }

    /** 收起整组（普通固定格宝箱走这条路）。 */
    hide(): void {
        if (this.node.active) this.node.active = false;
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
        this.ensureReady();
        if (!this.node.active) this.node.active = true;
        // 反向缩放：镜头把 stage 放大 k 倍，条要除回去才保持设计大小（否则弱档 / 强档字号差一倍）。
        const scale = this.designScale / Math.max(0.001, zoom);
        this.node.setScale(scale, scale, 1);
        // 纵向偏移也要除一次：stage 的缩放会把**子节点的局部位移**一起放大，
        // 只除自己的 scale 的话强档（k=2.3）条会被甩到箱子下面 133px 处。
        this.node.setPosition(origin.x, origin.y + this.offsetY / Math.max(0.001, zoom), 0);
        const eased = easingProgress(t);
        this.barOpacity.opacity = Math.round(255 * Math.max(0, Math.min(1, fade)));
        this.drawFill(readout, eased);
        this.percentLabel.string = `${Math.round(readout.percent * eased)}%`;
        this.tierLabel.string = readout.label;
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
