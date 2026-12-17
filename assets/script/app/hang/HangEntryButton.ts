/**
 * 主城左下角金币车入口，挂在 ArenaRoot/BottomHud/HangRewardEntry。
 *
 * 消费领地账本计时，点击征收当前章节产出；不依赖旧主线解锁数据。
 * 容器覆盖图标、底板和时间文字；显隐整体更新，摇摆只作用于 HangIcon。
 * 不登记 open.url：挂机奖励沿用主城常驻入口。
 */

import { _decorator, Button, Component, Label, Node } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RedDot } from '../common/RedDot';
import { TerritoryUiEvent, TerritoryViewEvent, type ITerritoryRenderEvent } from '../territory/application/TerritoryEvents';
import { TERRITORY_IDLE_REWARD_INTERVAL_MS } from '../territory/model/TerritoryIdleReward';
import { HangPage } from './HangPage';
import { formatHms } from './HangTable';

const { ccclass, property } = _decorator;

/** FGUI `t0` 的单段时长：12 帧 @ 60fps。 */
export const HJ_ENTRY_SHAKE_SEGMENT_SECONDS = 0.2;

/** FGUI `t0` 的旋转幅度（±8°）。 */
export const HJ_ENTRY_SHAKE_DEG = 8;

/** 摇摆角度：0 → +8° → −8° → 0，每段 12 帧，线性推进并周期回绕。 */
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

    /** 摇摆是否在跑（只用来保证 `_startShake` 幂等，不参与任何节点状态的「缓存比较」）。 */
    private _shaking: boolean = false;
    private _shakeElapsed = 0;

    // 生命周期

    onLoad(): void {
        // 监听挂在**节点**上（`cc.Button` 的 click 本来就是 `node.emit` 出来的）。
        // 点击区在根节点：见文件头「点击区落在根节点上」。
        const button = this.node.getComponent(Button);
        this.node.on(Button.EventType.CLICK, this.onClick, this);
        this.node.active = true;
        button.interactable = false;
        this.timeLabel.string = formatHms(0);
        EventMgr.instance.on(TerritoryViewEvent.Render, this.applySnapshot, this);
        EventMgr.instance.emit(TerritoryUiEvent.Ready);
    }

    /**
     * 这里**只**做「停 tween」，不写 `off(...)`：
     * 同节点组件按 `_components` 序销毁，`cc.Button` 排在脚本前面 ⇒ 它先被 destruct、
     * `node` own property 被置 null ⇒ `this.node.getComponent(Button).node.off(...)` 抛
     * `TypeError` 并**中断整条销毁链**（节点留在父 `children` 里 → 重复销毁）。
     * 不 `off` 是安全的：`Node._onPreDestroyBase` 会先 `_eventProcessor.destroy()` 清空监听；
     * 定时器同理，由 `Component._onPreDestroy()` 在 `onDestroy` 前统一 `unscheduleAllCallbacks`。
     */
    protected onDestroy(): void {
        EventMgr.instance.offTarget(this);
        this._stopShake();
    }

    // 公开入口

    /**
     * 点金币车：**只打开征收弹窗，不直接领奖**。
     *
     * 领取 / 扫荡都在弹窗里按按钮触发（`HangPage` 的 `ClaimBtn` / `SweepBtn`）——
     * 早先这里直接 `emit(claimIdleRewards)`，玩家点一下入口就静默领掉了，
     * 看不到服务端到底发了什么。
     */
    onClick(): void {
        void HangPage.open({});
    }

    applySnapshot({ state }: ITerritoryRenderEvent): void {
        this.node.active = true;
        this.node.getComponent(Button).interactable = state.ready;
        this._startMs = state.idleRewardStartedAt;
        this.maxMs = state.idleRewardMaxHours * TERRITORY_IDLE_REWARD_INTERVAL_MS;
        this.unschedule(this._tick);
        this.schedule(this._tick, 1);
        this._tick();
    }

    /** 红点显隐的唯一入口（本轮不接，接口先留好）。 */
    setRedDot(visible: boolean): void {
        this.redDot.setRedDot(visible);
    }

    // 内部

    /**
     * 每秒一跳：刷时长文案、按「能不能领」开关摇摆。
     *
     * 到配置上限后文案定格并停表；征收或切章后的新快照会重启计时。
     */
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

    /** 起摇摆（幂等）。FGUI `t0`：`0 → +8° → -8° → 0`，每段 12 帧。 */
    private _startShake(): void {
        if (this._shaking) return;
        const target = this.shakeNode;
        if (!target.isValid) return;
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

    /**
     * 停摇摆并把角度复位。
     *
     * 复位**必须**判 `isValid`：入口是随宿主 `ArenaRoot` 一起销毁的，`onDestroy` 跑到这里时
     * 子节点内部那个存欧拉角的 `Vec3` 可能已被释放，`setRotationFromEuler` 会抛
     * `TypeError: Cannot set properties of null (setting 'x')` —— 而 `onDestroy` 抛异常会
     * **中断销毁链**（节点留在父 `children` 里 → 下一趟重复 `destroy()`）。
     * 这条在 `activity/ActivityProgressBox.stopBreath()` 上已经踩过一次，照它抄。
     */
    private _stopShake(): void {
        this._shaking = false;
        this._shakeElapsed = 0;
        const target = this.shakeNode;
        if (!target?.isValid) return;
        target.setRotationFromEuler(0, 0, 0);
    }
}
