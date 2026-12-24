import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import type { ILeagueTaskBoxView } from './LeagueTable';
import { LeagueTaskBoxState } from './LeagueTable';

const { ccclass, property } = _decorator;

const BREATH_SEGMENT_SECONDS = 0.5;
const BREATH_PERIOD_SECONDS = BREATH_SEGMENT_SECONDS * 4;
const BREATH_SCALE_MAX = 1.1;
const BREATH_SCALE_MIN = 0.9;

export function leagueTaskBreathScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 1;
    const phase = elapsed % BREATH_PERIOD_SECONDS;
    if (phase < BREATH_SEGMENT_SECONDS) return 1 + (BREATH_SCALE_MAX - 1) * (phase / BREATH_SEGMENT_SECONDS);
    if (phase < BREATH_SEGMENT_SECONDS * 2) {
        return BREATH_SCALE_MAX - (BREATH_SCALE_MAX - 1) * ((phase - BREATH_SEGMENT_SECONDS) / BREATH_SEGMENT_SECONDS);
    }
    if (phase < BREATH_SEGMENT_SECONDS * 3) {
        return 1 - (1 - BREATH_SCALE_MIN) * ((phase - BREATH_SEGMENT_SECONDS * 2) / BREATH_SEGMENT_SECONDS);
    }
    return BREATH_SCALE_MIN + (1 - BREATH_SCALE_MIN) * ((phase - BREATH_SEGMENT_SECONDS * 3) / BREATH_SEGMENT_SECONDS);
}

@ccclass('LeagueTaskBox')
export class LeagueTaskBox extends Component {
    @property({ type: Sprite, tooltip: 'Box：分级宝箱图（tier*_closed 不可领取/可领取 / tier*_open 已领取），呼吸缩放也挂它' })
    chest: Sprite = null!;

    @property({ type: Label, tooltip: 'Pill/Value：里程碑数字（3 / 5 / 8）' })
    valueLabel: Label = null!;

    @property({ type: Node, tooltip: 'Check：已领取对勾（仅「已领取」页）' })
    checkMark: Node = null!;

    @property({ type: Node, tooltip: 'RedDot：可领取红点（仅「可领取」页）' })
    redDot: Node = null!;

    onBoxClick: ((view: ILeagueTaskBoxView) => void) | null = null;

    private current: ILeagueTaskBoxView | null = null;
    private breathing = false;
    private breathElapsed = 0;

    protected onLoad(): void {
        const button = this.chest ? this.chest.getComponent(Button) : null;
        if (button) button.node.on(Button.EventType.CLICK, this.onClick, this);
        else if (this.chest) console.warn('[LeagueTaskBox] Box 缺少 cc.Button，点击不会生效');
        else console.warn('[LeagueTaskBox] Box 缺失，点击不会生效');

        this.startBreathing();
    }

    protected onDestroy(): void {
        const node = this.chest ? this.chest.node : null;
        this.breathing = false;
        this.breathElapsed = 0;
        if (node && node.isValid) node.setScale(1, 1, 1);
        this.current = null;
        this.onBoxClick = null;
    }

    get boxId(): number {
        return this.current?.id ?? 0;
    }

    render(view: ILeagueTaskBoxView | null, frame: SpriteFrame | null): void {
        this.current = view;

        if (!view) {
            this.node.active = false;
            return;
        }
        this.node.active = true;

        if (frame && this.chest) this.chest.spriteFrame = frame;
        this.valueLabel.string = String(view.milestone);
        this.checkMark.active = view.state === LeagueTaskBoxState.Rewarded;

        const dot = this.redDot ? this.redDot.getComponent(RedDot) : null;
        if (dot) dot.setRedDot(view.state === LeagueTaskBoxState.CanReward ? 1 : 0);
        else this.redDot.active = view.state === LeagueTaskBoxState.CanReward;
    }

    private startBreathing(): void {
        if (this.breathing || !this.chest?.node) return;
        this.breathing = true;
        this.breathElapsed = 0;
        this.chest.node.setScale(1, 1, 1);
    }

    protected update(dt: number): void {
        if (!this.breathing) return;
        const node = this.chest ? this.chest.node : null;
        if (!node) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.breathElapsed = (this.breathElapsed + step) % BREATH_PERIOD_SECONDS;
        const scale = leagueTaskBreathScale(this.breathElapsed);
        node.setScale(scale, scale, 1);
    }

    private readonly onClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (this.onBoxClick) this.onBoxClick(view);
    };
}
