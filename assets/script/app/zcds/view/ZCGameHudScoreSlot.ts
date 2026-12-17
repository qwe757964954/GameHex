import { _decorator, Component, easing, Label, Node, Sprite, UITransform, type SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

const PULSE_PEAK_SCALE = 1.2;
const PULSE_UP_SECONDS = 0.1;
const PULSE_DOWN_SECONDS = 0.18;
const PULSE_TOTAL_SECONDS = PULSE_UP_SECONDS + PULSE_DOWN_SECONDS;

const SIZE_GROW_SECONDS = 0.25;
const SIZE_SHRINK_SECONDS = 0.2;

export interface IHudScoreSlotData {

    readonly value: number;

    readonly finished: boolean;

    readonly leading: boolean;
}

interface IScoreSizeAnimation {

    readonly startedAt: number;
    readonly duration: number;
    readonly fromWidth: number;
    readonly fromHeight: number;
    readonly toWidth: number;
    readonly toHeight: number;
    readonly leading: boolean;
    readonly rect: UITransform;
}

interface IScorePulseAnimation {

    readonly startedAt: number;
    readonly target: Node;
}

export function hudScoreSizeProgress(elapsed: number, duration: number, leading: boolean): number {
    const k = normalizeProgress(elapsed, duration);
    return leading ? easing.backOut(k) : easing.quadInOut(k);
}

export function hudScorePulseScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 1;
    if (elapsed >= PULSE_TOTAL_SECONDS) return 1;
    if (elapsed < PULSE_UP_SECONDS) {
        return 1 + (PULSE_PEAK_SCALE - 1) * easing.sineOut(elapsed / PULSE_UP_SECONDS);
    }
    const down = (elapsed - PULSE_UP_SECONDS) / PULSE_DOWN_SECONDS;
    return PULSE_PEAK_SCALE + (1 - PULSE_PEAK_SCALE) * easing.backOut(down);
}

function normalizeProgress(elapsed: number, duration: number): number {
    if (!(duration > 0)) return 1;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    const progress = elapsed / duration;
    return progress >= 1 ? 1 : progress;
}

@ccclass('ZCGameHudScoreSlot')
export class ZCGameHudScoreSlot extends Component {
    @property({ type: Sprite, tooltip: 'Score 自身的九宫格底板 frame_01~04' })
    background: Sprite = null!;

    @property({ type: Label, tooltip: 'Value：地块数（已结束时隐藏）' })
    value: Label = null!;

    @property({ type: Sprite, tooltip: 'Cross：红 X（该玩家已战斗结束；平时隐藏）' })
    cross: Sprite = null!;

    @property({ group: '尺寸', tooltip: '领先格宽度' }) leadWidth = 110;
    @property({ group: '尺寸', tooltip: '领先格高度' }) leadHeight = 77;
    @property({ group: '尺寸', tooltip: '普通格宽度' }) normalWidth = 94;
    @property({ group: '字号', tooltip: '领先格字号' }) leadFontSize = 36;
    @property({ group: '字号', tooltip: '领先格行高' }) leadLineHeight = 44;

    private normalHeight = 0;
    private normalFontSize = 0;
    private normalLineHeight = 0;

    private rendered = false;

    private leading = false;

    private lastValue: number | null = null;

    private animationClock = 0;

    private sizeAnimation: IScoreSizeAnimation | null = null;

    private slotPulseAnimation: IScorePulseAnimation | null = null;

    private valuePulseAnimation: IScorePulseAnimation | null = null;

    protected onLoad(): void {
        this.normalHeight = this.node.getComponent(UITransform).height;
        this.normalFontSize = this.value.fontSize;
        this.normalLineHeight = this.value.lineHeight;
    }

    render(data: IHudScoreSlotData): void {
        if (!this.slotPulseAnimation) this.node.setScale(1, 1, 1);
        if (!this.valuePulseAnimation) this.value.node.setScale(1, 1, 1);
        this.value.enabled = !data.finished;
        this.cross.enabled = data.finished;
        this.value.string = data.finished ? '' : String(data.value);

        const fontSize = data.leading ? this.leadFontSize : this.normalFontSize;
        if (this.value.fontSize !== fontSize) {
            this.value.fontSize = fontSize;
            this.value.lineHeight = data.leading ? this.leadLineHeight : this.normalLineHeight;
        }
        if (this.value.isBold !== data.leading) this.value.isBold = data.leading;
        const rect = this.node.getComponent(UITransform);
        const targetWidth = data.leading ? this.leadWidth : this.normalWidth;
        const targetHeight = data.leading ? this.leadHeight : this.normalHeight;

        const valueChanged = this.rendered && !data.finished
            && this.lastValue !== null && data.value !== this.lastValue;
        const leadingChanged = this.rendered && data.leading !== this.leading;
        if (!this.rendered) {
            this.sizeAnimation = null;
            rect.setContentSize(targetWidth, targetHeight);
        } else if (leadingChanged) {
            this.startSizeAnimation(rect, targetWidth, targetHeight, data.leading);
            if (data.leading) this.startPulseAnimation(this.node);
        } else if (!this.sizeAnimation) {
            rect.setContentSize(targetWidth, targetHeight);
        }

        if (valueChanged && !leadingChanged) this.startPulseAnimation(this.value.node);
        this.lastValue = data.finished ? null : data.value;
        this.leading = data.leading;
        this.rendered = true;
    }

    setBackgroundFrame(frame: SpriteFrame | null): void {
        if (frame) this.background.spriteFrame = frame;
    }

    protected update(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.animationClock += step;
        this.advanceSizeAnimation();
        this.advancePulseAnimation(true);
        this.advancePulseAnimation(false);
    }

    private startSizeAnimation(rect: UITransform, toWidth: number, toHeight: number, leading: boolean): void {
        this.sizeAnimation = {
            startedAt: this.animationClock,
            duration: leading ? SIZE_GROW_SECONDS : SIZE_SHRINK_SECONDS,
            fromWidth: rect.width,
            fromHeight: rect.height,
            toWidth,
            toHeight,
            leading,
            rect,
        };
    }

    private startPulseAnimation(target: Node): void {
        target.setScale(1, 1, 1);
        const animation: IScorePulseAnimation = { startedAt: this.animationClock, target };
        if (target === this.node) this.slotPulseAnimation = animation;
        else this.valuePulseAnimation = animation;
    }

    private advanceSizeAnimation(): void {
        const animation = this.sizeAnimation;
        if (!animation) return;
        const elapsed = this.animationClock - animation.startedAt;
        if (elapsed >= animation.duration) {
            animation.rect.setContentSize(animation.toWidth, animation.toHeight);
            this.sizeAnimation = null;
            return;
        }
        const ratio = hudScoreSizeProgress(elapsed, animation.duration, animation.leading);
        animation.rect.setContentSize(
            animation.fromWidth + (animation.toWidth - animation.fromWidth) * ratio,
            animation.fromHeight + (animation.toHeight - animation.fromHeight) * ratio,
        );
    }

    private advancePulseAnimation(isSlot: boolean): void {
        const animation = isSlot ? this.slotPulseAnimation : this.valuePulseAnimation;
        if (!animation) return;
        const elapsed = this.animationClock - animation.startedAt;
        if (elapsed >= PULSE_TOTAL_SECONDS) {
            animation.target.setScale(1, 1, 1);
            if (isSlot) this.slotPulseAnimation = null;
            else this.valuePulseAnimation = null;
            return;
        }
        const scale = hudScorePulseScale(elapsed);
        animation.target.setScale(scale, scale, 1);
    }

    protected onDisable(): void {
        this.sizeAnimation = null;
        this.slotPulseAnimation = null;
        this.valuePulseAnimation = null;
        this.node.setScale(1, 1, 1);
        if (this.value.node) this.value.node.setScale(1, 1, 1);
    }

    protected onDestroy(): void {
        this.sizeAnimation = null;
        this.slotPulseAnimation = null;
        this.valuePulseAnimation = null;
        this.node.setScale(1, 1, 1);
        if (this.value.node) this.value.node.setScale(1, 1, 1);
    }
}
