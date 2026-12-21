import { _decorator, Component, Label, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import { createCommonScratchColor } from '../../common/CommonTheme';
import {
    TERRITORY_MONSTER_BOX_SETTLE,
    TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT,
    territoryMonsterBoxSettleTierOf,
    type ITerritoryMonsterBoxSettleReadout,
    type TERRITORY_MONSTER_BOX_SETTLE_TIER,
} from '../model/TerritoryMonsterBoxSettle';

const { ccclass, property } = _decorator;

const TIER_SWITCH_OUT_SECONDS = 0.1;
const TIER_SWITCH_IN_SECONDS = 0.24;
const TIER_SWITCH_FROM_SCALE = 0.55;
const TIER_TOP_Y = -10;

@ccclass('TerritoryChestSettleBarView')
export class TerritoryChestSettleBarView extends Component {
    @property({ type: Sprite, tooltip: 'Track：底槽（chest_time_bg，页面注入）' })
    track: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Fill：九宫格药丸填充条（prim_round_rect 染色）' })
    fill: Sprite = null!;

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

    private designScale = 1;
    private offsetY = 0;
    private fillFullWidth = 0;
    private fillHeight = 0;
    private fillBaseY = 0;
    private readonly fillColor = createCommonScratchColor();
    private ready = false;

    private tierFrames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> = {};
    private tierCurrent: TERRITORY_MONSTER_BOX_SETTLE_TIER | null = null;
    private tierTarget: TERRITORY_MONSTER_BOX_SETTLE_TIER | null = null;
    private tierSwitchStart: number | null = null;
    private lastT = -1;

    setArt(frame: SpriteFrame | null): void {
        this.track.spriteFrame = frame;
    }

    setTierFrames(frames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null): void {
        this.tierFrames = frames ?? {};
        if (this.tierCurrent !== null) this.applyTierArt(this.tierCurrent);
    }

    hide(): void {
        this.node.active = false;
        this.reset();
    }

    reset(): void {
        this.tierCurrent = null;
        this.tierTarget = null;
        this.tierSwitchStart = null;
        this.lastT = -1;
        this.tierSprite.spriteFrame = null;
        this.tierOpacity.opacity = 255;
    }

    render(readout: ITerritoryMonsterBoxSettleReadout, t: number, fade: number, origin: Vec3, zoom: number): void {
        if (t < this.lastT) this.reset();
        this.lastT = t;
        this.ensureReady();
        this.node.active = true;
        const scale = this.designScale / Math.max(0.001, zoom);
        this.node.setScale(scale, scale, 1);
        this.node.setPosition(origin.x, origin.y + this.offsetY / Math.max(0.001, zoom), 0);
        const eased = easingProgress(t);
        this.barOpacity.opacity = Math.round(255 * Math.max(0, Math.min(1, fade)));
        this.drawFill(readout, eased);
        const shownPercent = Math.round(readout.percent * eased);
        this.percentLabel.string = `${shownPercent}%`;
        this.renderTier(shownPercent, t);
    }

    private renderTier(shownPercent: number, t: number): void {
        const liveTier = territoryMonsterBoxSettleTierOf(shownPercent);
        if (this.tierTarget === null) {
            this.tierTarget = liveTier;
            this.tierCurrent = liveTier;
            this.tierSwitchStart = null;
            this.applyTierArt(liveTier);
        } else if (this.tierTarget !== liveTier) {
            this.tierTarget = liveTier;
            this.tierSwitchStart = t;
        }
        this.writeTierPose(t);
    }

    private writeTierPose(t: number): void {
        let scale = 1;
        let opacity = 255;
        if (this.tierSwitchStart !== null) {
            const elapsed = Math.max(0, t - this.tierSwitchStart);
            if (elapsed < TIER_SWITCH_OUT_SECONDS) {
                const u = TIER_SWITCH_OUT_SECONDS > 0 ? elapsed / TIER_SWITCH_OUT_SECONDS : 1;
                scale = 1 - (1 - TIER_SWITCH_FROM_SCALE) * u;
                opacity = Math.round(255 * (1 - u));
            } else {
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

    private applyTierArt(tier: TERRITORY_MONSTER_BOX_SETTLE_TIER): void {
        const frame = this.tierFrames[tier] ?? null;
        this.tierSprite.spriteFrame = frame;
        const height = TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT[tier];
        if (!frame || !(height > 0)) {
            this.tierTransform.setContentSize(0, 0);
            return;
        }
        const rect = frame.rect;
        const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
        const width = height * aspect;
        this.tierTransform.setContentSize(width, height);
        this.tierTransform.node.setPosition(0, TIER_TOP_Y - height / 2, 0);
    }

    private drawFill(readout: ITerritoryMonsterBoxSettleReadout, eased: number): void {
        const sprite = this.fill;
        const ratio = Math.max(0, Math.min(1, readout.fill * eased));
        if (ratio <= 0) {
            sprite.node.active = false;
            return;
        }
        const width = Math.max(this.fillHeight, this.fillFullWidth * ratio);
        this.fillColor.set(readout.rgb[0], readout.rgb[1], readout.rgb[2], 255);
        sprite.color = this.fillColor;
        this.fillTransform.setContentSize(width, this.fillHeight);
        sprite.node.setPosition(-this.fillFullWidth / 2 + width / 2, this.fillBaseY, 0);
        sprite.node.active = true;
    }

    private ensureReady(): void {
        if (this.ready) return;
        this.ready = true;
        this.designScale = this.node.scale.x;
        this.offsetY = this.node.position.y;
        this.fillFullWidth = this.fillTransform.width;
        this.fillHeight = this.fillTransform.height;
        this.fillBaseY = this.fill.node.position.y;
    }
}

function easingProgress(t: number): number {
    const seconds = TERRITORY_MONSTER_BOX_SETTLE.readSeconds;
    const progress = seconds > 0 ? Math.min(1, Math.max(0, t / seconds)) : 1;
    return 1 - (1 - progress) * (1 - progress);
}

function easeOutBack(x: number): number {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const p = Math.max(0, Math.min(1, x)) - 1;
    return 1 + c3 * p * p * p + c1 * p * p;
}
