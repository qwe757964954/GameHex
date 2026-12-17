import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';
import type { ZCSpawnSelectionSnapshot } from '../model/ZCSpawnSelection';
import { ZCGameUiEvent } from '../application/ZCGameHudEvents';
import { EventMgr } from '../../../framework/event/EventMgr';
import { ZC_COUNTDOWN_COLORS, ZC_SPAWN_SELECTION_COLORS } from './ZCTheme';

const { ccclass, property } = _decorator;

const COUNTDOWN_SECONDS = 10;
const CONFIRM_POP_SECONDS = 0.24;

function confirmScale(elapsed: number): number {
    if (elapsed <= 0 || elapsed >= CONFIRM_POP_SECONDS) return 1;
    return 1 + 0.12 * Math.sin(Math.PI * elapsed / CONFIRM_POP_SECONDS);
}

export const SPAWN_HINT_PICKING_Y = -9;
export const SPAWN_HINT_CENTER_Y = 0;

@ccclass('ZCSpawnSelectionView')
export class ZCSpawnSelectionView extends Component {

    private static readonly TOAST_VISIBLE_SECONDS = 1.8;

    private static readonly SPAWN_HINT_TEXTS: Readonly<Record<'picking' | 'waiting', string>> = {
        picking: '选择己方主城位置',
        waiting: '等待其他玩家',
    };

    private static readonly SPAWN_URGENT_SECONDS = 3;

    private lastSelection: number | null = null;
    private confirmStartedAt = 0;

    private static readonly CONFIRM_READY = ZC_SPAWN_SELECTION_COLORS.confirmReady;
    private static readonly CONFIRM_INVALID = ZC_SPAWN_SELECTION_COLORS.confirmInvalid;
    private static readonly CONFIRM_IDLE = ZC_SPAWN_SELECTION_COLORS.confirmIdle;

    @property({ type: Label, group: '节点引用', tooltip: 'SpawnInfoBand/Hint：顶栏文案' })
    hintLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'SpawnInfoBand/Clock：剩余秒数' })
    clockLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'SpawnInfoBand/Progress：整条进度（等待态隐藏）' })
    progressNode: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'SpawnInfoBand/Progress/ProgressFill：FILLED 填充' })
    progressFill: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'ConfirmSpawn：确认落点（等待态隐藏）' })
    confirmButton: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'ConfirmSpawn 上的绿勾（按状态染色）' })
    confirmIcon: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'SpawnToast：只在 flash() 期间 active' })
    toastNode: Node = null!;

    @property({ type: Label, group: '节点引用' })
    toastLabel: Label = null!;

    initialize(): void {

        this.confirmButton.on(Button.EventType.CLICK, this.onConfirmClick, this);
        this.toastNode.active = false;
    }

    private onConfirmClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.SpawnConfirm);
    }

    render(snapshot: ZCSpawnSelectionSnapshot): void {
        const mine = snapshot.selections.player;

        const waiting = mine.confirmedHexId !== null;
        const changed = this.lastSelection !== mine.selectedHexId;
        if (changed) {
            this.lastSelection = mine.selectedHexId;
            this.confirmStartedAt = snapshot.elapsedSeconds;
        }
        if ((changed || waiting) && this.toastNode.active) {
            this.unschedule(this.hideToast);
            this.hideToast();
        }

        this.hintLabel.string = waiting
            ? ZCSpawnSelectionView.SPAWN_HINT_TEXTS.waiting
            : ZCSpawnSelectionView.SPAWN_HINT_TEXTS.picking;

        this.hintLabel.node.setPosition(0, waiting ? SPAWN_HINT_CENTER_Y : SPAWN_HINT_PICKING_Y, 0);

        const urgent = !waiting && snapshot.remainingSeconds <= ZCSpawnSelectionView.SPAWN_URGENT_SECONDS;
        this.clockLabel.node.active = !waiting;
        this.clockLabel.string = String(Math.max(0, Math.ceil(snapshot.remainingSeconds)));
        this.clockLabel.color = urgent ? ZC_COUNTDOWN_COLORS.urgent : ZC_COUNTDOWN_COLORS.normal;

        const phase = Math.ceil(snapshot.remainingSeconds) - snapshot.remainingSeconds;
        const clockScale = urgent && snapshot.remainingSeconds > 0 ? 1 + 0.1 * Math.sin(Math.PI * phase) : 1;
        if (this.clockLabel.node.scale.x !== clockScale) this.clockLabel.node.setScale(clockScale, clockScale, 1);

        this.progressNode.active = !waiting;
        const ratio = snapshot.remainingSeconds / COUNTDOWN_SECONDS;
        this.progressFill.fillRange = Math.max(0, Math.min(1, ratio));

        this.confirmButton.active = !waiting;
        const invalid = mine.selectedHexId !== null && mine.invalidReason !== null;
        const ready = mine.selectedHexId !== null && !invalid;
        const scale = ready && !waiting ? confirmScale(snapshot.elapsedSeconds - this.confirmStartedAt) : 1;
        if (this.confirmButton.scale.x !== scale) this.confirmButton.setScale(scale, scale, 1);
        this.confirmIcon.grayscale = !ready;
        this.confirmIcon.color = invalid
            ? ZCSpawnSelectionView.CONFIRM_INVALID
            : ready ? ZCSpawnSelectionView.CONFIRM_READY : ZCSpawnSelectionView.CONFIRM_IDLE;
    }

    flash(message: string): void {
        this.toastLabel.string = message;
        this.toastNode.active = true;
        this.unschedule(this.hideToast);
        this.scheduleOnce(this.hideToast, ZCSpawnSelectionView.TOAST_VISIBLE_SECONDS);
    }

    private hideToast = (): void => {
        this.toastNode.active = false;
    };
}
