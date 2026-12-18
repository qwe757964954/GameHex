import { _decorator, Button, Component, Label, Node } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RedDot } from '../common/RedDot';
import { TerritoryUiEvent, TerritoryViewEvent, type ITerritoryRenderEvent } from '../territory/application/TerritoryEvents';
import { TERRITORY_IDLE_REWARD_INTERVAL_MS } from '../territory/model/TerritoryIdleReward';
import { HangPage } from './HangPage';
import { formatHms } from './HangTable';

const { ccclass, property } = _decorator;

export const HJ_ENTRY_SHAKE_SEGMENT_SECONDS = 0.2;

export const HJ_ENTRY_SHAKE_DEG = 8;

export function hangEntryShakeDegrees(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    const segment = HJ_ENTRY_SHAKE_SEGMENT_SECONDS;
    const phase = elapsed % (segment * 3);
    if (phase < segment) return HJ_ENTRY_SHAKE_DEG * (phase / segment);
    if (phase < segment * 2) return HJ_ENTRY_SHAKE_DEG - HJ_ENTRY_SHAKE_DEG * 2 * ((phase - segment) / segment);
    return -HJ_ENTRY_SHAKE_DEG + HJ_ENTRY_SHAKE_DEG * ((phase - segment * 2) / segment);
}

@ccclass('HangEntryButton')
export class HangEntryButton extends Component {
    @property({
        type: Node,
        tooltip: 'HangIcon：金币车图标，时间文字不参与摇摆',
    })
    shakeNode: Node = null!;

    @property({ type: Label, tooltip: 'HangTime：累计挂机时长' })
    timeLabel: Label = null!;

    @property({
        type: RedDot,
        tooltip: 'RedDot：红点（工程通用 RedDot）。老端从不点亮，本轮不接；接的时候用 setRedDot()。',
    })
    redDot: RedDot = null!;

    private _startMs: number | null = null;
    private maxMs = 0;
    private _button: Button | null = null;

    private _shaking: boolean = false;
    private _shakeElapsed = 0;

    onLoad(): void {
        this._button = this.node.getComponent(Button);
        this.node.on(Button.EventType.CLICK, this.onClick, this);
        this.node.active = true;
        if (this._button) this._button.interactable = false;
        this.timeLabel.string = formatHms(0);
        EventMgr.instance.on(TerritoryViewEvent.Render, this.applySnapshot, this);
        EventMgr.instance.emit(TerritoryUiEvent.Ready);
    }

    protected onDestroy(): void {
        EventMgr.instance.offTarget(this);
        this._stopShake();
    }

    onClick(): void {
        void HangPage.open({});
    }

    applySnapshot({ state }: ITerritoryRenderEvent): void {
        this.node.active = true;
        if (this._button) this._button.interactable = state.ready;
        this._startMs = state.idleRewardStartedAt;
        this.maxMs = state.idleRewardMaxHours * TERRITORY_IDLE_REWARD_INTERVAL_MS;
        this.unschedule(this._tick);
        this.schedule(this._tick, 1);
        this._tick();
    }

    setRedDot(visible: boolean): void {
        this.redDot.setRedDot(visible);
    }

    private _tick(): void {
        const elapsed = this._startMs === null ? 0 : Math.max(0, Date.now() - this._startMs);
        this.timeLabel.string = formatHms(Math.min(elapsed, this.maxMs));

        if (elapsed >= TERRITORY_IDLE_REWARD_INTERVAL_MS) {
            this._startShake();
            if (elapsed >= this.maxMs) this.unschedule(this._tick);
        } else {
            this._stopShake();
        }
    }

    private _startShake(): void {
        if (this._shaking) return;
        const target = this.shakeNode;
        if (!target?.isValid) return;
        this._shaking = true;
        this._shakeElapsed = 0;
        target.setRotationFromEuler(0, 0, 0);
    }

    protected update(dt: number): void {
        if (!this._shaking) return;
        const target = this.shakeNode;
        if (!target?.isValid) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this._shakeElapsed = (this._shakeElapsed + step) % (HJ_ENTRY_SHAKE_SEGMENT_SECONDS * 3);
        target.setRotationFromEuler(0, 0, hangEntryShakeDegrees(this._shakeElapsed));
    }

    private _stopShake(): void {
        this._shaking = false;
        this._shakeElapsed = 0;
        const target = this.shakeNode;
        if (!target?.isValid) return;
        target.setRotationFromEuler(0, 0, 0);
    }
}
