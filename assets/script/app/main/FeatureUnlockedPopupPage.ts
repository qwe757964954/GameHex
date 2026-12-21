import { _decorator, Button, Color, Label, Node, Sprite, UITransform, Vec3 } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import {
    featureUnlockFlightAt,
    featureUnlockFlightSeconds,
    FEATURE_UNLOCK_FLIGHT_END_SCALE,
    formatFeatureUnlockMessage,
    type FeatureUnlockPopupContent,
} from './FeatureUnlockPopup';

const { ccclass, property } = _decorator;

/** 打开参数：弹窗内容 + 关闭时图标要飞去的底栏目标图标（中心世界坐标 + 实际显示宽度）。 */
export interface IFeatureUnlockedPopupOpenData {
    readonly content: FeatureUnlockPopupContent;
    readonly targetWorld?: { readonly x: number; readonly y: number; readonly z: number } | null;
    /** 目标底栏图标的实际世界宽度（px）；用来把落点缩放校到和底栏图标一样大。 */
    readonly targetWidth?: number | null;
}

/** 入场图标弹出时长（秒）：0.55 → 1.06 → 1，之后定格。 */
const ENTER_SECONDS = 0.36;

/** 光晕呼吸周期与幅度（秒 / 倍率）。 */
const GLOW_BREATH_CYCLE = 1.8;
const GLOW_BREATH_AMPLITUDE = 0.06;

/** 全屏黑色遮罩透明度（0-255），与 ShowReward 的 Dim 一致。 */
export const FEATURE_UNLOCK_DIM_ALPHA = 150;

function easeOutBack(progress: number): number {
    const p = Math.min(1, Math.max(0, progress));
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}

/**
 * 「解锁新功能」全屏弹窗（2026-12-18）。
 *
 * 视觉：全屏黑色遮罩（与 ShowReward 的 Dim 一致，alpha=150）+ 顶部艺术字「解锁新功能」
 * + 居中功能图标（底衬通用 icon 底光图按图标主色染色，普通 Alpha 混合）+ 下方「【功能名称】：功能描述」
 * + 底部「点击空白处关闭」。
 * 交互：点任意处关闭前，遮罩随飞行淡出，图标以 220px/s 匀速直线飞向底栏对应页签**图标中心**并缩到图标实宽，
 * 落点那一拍才真正 close（组合层收到 onClose 后放行底栏锁态：置灰变亮 + 锁抖动消失 ≤0.5s）。
 * 约定：prefab 里 `closeOnBlank = false`、`motionEnabled = false`，整屏点击由 `Touch` 按钮接。
 */
@ccclass('FeatureUnlockedPopupPage')
export class FeatureUnlockedPopupPage extends PopupBase {
    static prefabPath = 'ui/featureUnlock/FeatureUnlocked';

    @property({ type: Sprite, tooltip: 'Dim：全屏黑色遮罩（dot_white 染黑，与 ShowReward 一致）' })
    dim: Sprite = null!;

    @property({ type: Node, tooltip: 'BannerRoot：顶部「解锁新功能」艺术字横幅' })
    bannerRoot: Node = null!;

    @property({ type: Node, tooltip: 'IconRoot：居中图标根（光晕 + 图标），关闭时整块飞向目标页签' })
    iconRoot: Node = null!;

    @property({ type: Sprite, tooltip: 'IconRoot/Glow：通用 icon 底光（feat_unlock_glow，纯白底光），运行时按图标主色染色' })
    glow: Sprite = null!;

    @property({ type: Sprite, tooltip: 'IconRoot/Icon：功能图标（角色复用底栏 nav_role）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Message：【功能名称】：功能描述' })
    messageLabel: Label = null!;

    @property({ type: Label, tooltip: 'Hint：底部「点击空白处关闭」' })
    hintLabel: Label = null!;

    @property({ type: Button, tooltip: 'Touch：整屏点击关闭' })
    touchButton: Button = null!;

    private content: FeatureUnlockPopupContent | null = null;
    private targetWorld: Vec3 | null = null;
    private elapsed = 0;
    private flying = false;
    private closing = false;
    private flightElapsed = 0;
    private flightSeconds = 0;
    private flightEndScale = FEATURE_UNLOCK_FLIGHT_END_SCALE;
    private readonly homePosition = new Vec3();
    private readonly flightFrom = new Vec3();
    private readonly flightTo = new Vec3();
    private readonly glowColor = new Color(255, 255, 255, 255);
    private readonly flightColor = new Color(255, 255, 255, 255);
    private readonly dimColor = new Color(0, 0, 0, FEATURE_UNLOCK_DIM_ALPHA);

    protected onInit(): void {
        this.motionEnabled = false;
        this.homePosition.set(this.iconRoot.position);
        this.touchButton.node.on(Button.EventType.CLICK, this.onTap, this);
    }

    protected onOpen(userData?: IFeatureUnlockedPopupOpenData): void {
        const data = userData ?? null;
        this.content = data?.content ?? null;
        const target = data?.targetWorld ?? null;
        this.targetWorld = target ? new Vec3(target.x, target.y, target.z) : null;
        this.messageLabel.string = this.content ? formatFeatureUnlockMessage(this.content) : '';
        const glow = this.content?.glowColor ?? { r: 255, g: 255, b: 255 };
        this.glowColor.set(glow.r, glow.g, glow.b, 255);
        this.dimColor.set(0, 0, 0, FEATURE_UNLOCK_DIM_ALPHA);
        this.flightEndScale = this.resolveFlightEndScale(data?.targetWidth ?? null);
        this.resetVisualState();
    }

    /**
     * 落点缩放：底栏图标实际宽度 ÷ 弹窗图标在根缩放 1 时的世界宽度。
     * 算不出来（宽度缺失 / 根还没进画布）退回 `FEATURE_UNLOCK_FLIGHT_END_SCALE`。
     */
    private resolveFlightEndScale(targetWidth: number | null): number {
        if (typeof targetWidth !== 'number' || !(targetWidth > 0)) return FEATURE_UNLOCK_FLIGHT_END_SCALE;
        const iconTransform = this.icon.getComponent(UITransform);
        const ownWidth = (iconTransform?.width ?? 156) * Math.abs(this.node.worldScale.x || 1);
        if (!(ownWidth > 0)) return FEATURE_UNLOCK_FLIGHT_END_SCALE;
        const ratio = targetWidth / ownWidth;
        return Number.isFinite(ratio) && ratio > 0 ? ratio : FEATURE_UNLOCK_FLIGHT_END_SCALE;
    }

    protected onClose(): void {
        this.closing = true;
    }

    private resetVisualState(): void {
        this.elapsed = 0;
        this.flying = false;
        this.closing = false;
        this.flightElapsed = 0;
        this.iconRoot.setPosition(this.homePosition);
        this.iconRoot.setScale(0.55, 0.55, 1);
        this.iconRoot.active = true;
        this.dim.color = this.dimColor;
        this.glow.color = this.glowColor;
        this.glow.node.setScale(1, 1, 1);
        this.bannerRoot.active = true;
        this.messageLabel.node.active = true;
        this.hintLabel.node.active = true;
        this.hintLabel.string = '点击空白处关闭';
    }

    private onTap(): void {
        if (this.flying || this.closing) return;
        if (!this.targetWorld) {
            this.closeByButton();
            return;
        }
        const transform = this.node.getComponent(UITransform);
        if (!transform) {
            this.closeByButton();
            return;
        }
        const local = transform.convertToNodeSpaceAR(this.targetWorld);
        this.flying = true;
        this.flightElapsed = 0;
        this.flightFrom.set(this.iconRoot.position);
        this.flightTo.set(local.x, local.y, 0);
        this.flightSeconds = featureUnlockFlightSeconds(this.flightFrom, this.flightTo);
        // 收起横幅与文案：接下来只剩图标往底栏飞。
        this.bannerRoot.active = false;
        this.messageLabel.node.active = false;
        this.hintLabel.node.active = false;
    }

    update(dt: number): void {
        if (!this.content || this.closing) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (this.flying) {
            this.flightElapsed += step;
            const frame = featureUnlockFlightAt(this.flightElapsed, this.flightFrom, this.flightTo, this.flightEndScale);
            this.iconRoot.setPosition(frame.x, frame.y, 0);
            this.iconRoot.setScale(frame.scale, frame.scale, 1);
            this.flightColor.set(this.glowColor.r, this.glowColor.g, this.glowColor.b, Math.round(255 * frame.glowAlpha));
            this.glow.color = this.flightColor;
            // 遮罩随飞行同步淡出，别让图标飞向暗着的底栏。
            this.dimColor.set(0, 0, 0, Math.round(FEATURE_UNLOCK_DIM_ALPHA * frame.glowAlpha));
            this.dim.color = this.dimColor;
            if (this.flightElapsed >= this.flightSeconds) {
                this.closing = true;
                this.closeByButton();
            }
            return;
        }
        this.elapsed += step;
        const enter = Math.min(1, this.elapsed / ENTER_SECONDS);
        const scale = 0.55 + 0.45 * easeOutBack(enter);
        this.iconRoot.setScale(scale, scale, 1);
        const breath = this.elapsed > ENTER_SECONDS
            ? 1 + GLOW_BREATH_AMPLITUDE * Math.sin((this.elapsed - ENTER_SECONDS) * Math.PI * 2 / GLOW_BREATH_CYCLE)
            : 1;
        this.glow.node.setScale(breath, breath, 1);
    }
}
