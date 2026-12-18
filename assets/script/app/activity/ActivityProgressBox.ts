import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { RedDot } from '../common/RedDot';
import { ActivityBoxPhase } from './LayerActivityTable';

const { ccclass, property } = _decorator;

export interface IActivityBoxArt {
    readonly taken: SpriteFrame | null;
    readonly claimable: SpriteFrame | null;
    readonly locked: SpriteFrame | null;
}

const BREATH_PERIOD = 2;
const BREATH_SCALE_MAX = 1.1;
const BREATH_SCALE_MIN = 0.9;

const WHITE = COMMON_THEME_COLORS.white;
const LOCKED_TINT = COMMON_THEME_COLORS.lockedTint;

export function activityBreathScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 1;
    const phase = elapsed % BREATH_PERIOD;
    if (phase < 0.5) return 1 + (BREATH_SCALE_MAX - 1) * (phase / 0.5);
    if (phase < 1) return BREATH_SCALE_MAX - (BREATH_SCALE_MAX - 1) * ((phase - 0.5) / 0.5);
    if (phase < 1.5) return 1 - (1 - BREATH_SCALE_MIN) * ((phase - 1) / 0.5);
    return BREATH_SCALE_MIN + (1 - BREATH_SCALE_MIN) * ((phase - 1.5) / 0.5);
}

@ccclass('ActivityProgressBox')
export class ActivityProgressBox extends Component {
    @property({ type: Node, tooltip: 'ChestBtn：宝箱本体（挂 cc.Button，呼吸动效作用在它身上）' })
    chestButton: Node = null!;

    @property({ type: Sprite, tooltip: 'ChestBtn/Bg：宝箱图（按状态换 by0/by1/by2）' })
    chestIcon: Sprite = null;

    @property({ type: Node, tooltip: 'ChestBtn/Check：已领取对勾（默认隐藏）' })
    checkMark: Node = null;

    @property({ type: RedDot, tooltip: 'ChestBtn/RedDot：可领取红点（工程通用红点，默认隐藏）' })
    redDot: RedDot = null;

    @property({ type: Label, tooltip: 'ChestBtn/Hint：可领取时显示「可领取」' })
    hintLabel: Label = null;

    @property({ type: Label, tooltip: 'CostLabel：达标积分（FGUI `lab_value`）' })
    costLabel: Label = null;

    onClick: (() => void) | null = null;

    private breathing = false;

    private breathElapsed = 0;

    private defaultFrame: SpriteFrame | null = null;

    protected onLoad(): void {
        this.defaultFrame = this.chestIcon.spriteFrame ?? null;
        this.chestButton.on(Button.EventType.CLICK, this.emitClick, this);
    }

    private emitClick(): void {
        this.onClick?.();
    }

    applyArtSize(size: number): void {
        if (!(size > 0)) return;
        this.chestIcon.sizeMode = Sprite.SizeMode.CUSTOM;
        this.chestIcon.node.getComponent(UITransform).setContentSize(size, size);
    }

    render(cost: number, phase: ActivityBoxPhase, art: IActivityBoxArt, hintText: string): void {
        this.costLabel.string = String(cost);
        const face = phase === ActivityBoxPhase.Taken ? art.taken : phase === ActivityBoxPhase.Claimable ? art.claimable : art.locked;
        this.chestIcon.spriteFrame = face ?? this.defaultFrame;
        this.checkMark.active = phase === ActivityBoxPhase.Taken;
        this.redDot.setRedDot(phase === ActivityBoxPhase.Claimable);
        this.hintLabel.string = phase === ActivityBoxPhase.Claimable ? hintText : '';
        this.stopBreath();
        if (phase === ActivityBoxPhase.Claimable) this.startBreath();
        this.chestIcon.color = phase === ActivityBoxPhase.Locked ? LOCKED_TINT : WHITE;
    }

    protected update(dt: number): void {
        if (!this.breathing) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.breathElapsed = (this.breathElapsed + step) % BREATH_PERIOD;
        const scale = activityBreathScale(this.breathElapsed);
        this.chestButton.setScale(scale, scale, 1);
    }

    private startBreath(): void {
        if (this.breathing) return;
        this.breathing = true;
        this.breathElapsed = 0;
        this.chestButton.setScale(1, 1, 1);
    }

    private stopBreath(): void {
        if (!this.breathing) return;
        this.breathing = false;
        this.breathElapsed = 0;
        if (this.chestButton.isValid) this.chestButton.setScale(1, 1, 1);
    }

    onDestroy(): void {
        this.stopBreath();
    }
}
