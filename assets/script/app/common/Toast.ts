import { _decorator, director, Label } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';

const { ccclass, property } = _decorator;

const MAX_QUEUE = 32;

@ccclass('Toast')
export class Toast extends PopupBase {
    static prefabPath = 'ui/common/Toast';

    motionEnabled = false;

    private static queue: string[] = [];
    private static owner: Toast | null = null;

    static show(message: string): void {
        if (typeof message !== 'string') return;
        const text = message.trim();
        if (!text) return;
        Toast.queue.push(text);
        if (Toast.queue.length > MAX_QUEUE) Toast.queue.shift();
        Toast.schedule();
    }

    static showAll(messages: readonly string[]): void {
        if (!messages) return;
        for (const message of messages) Toast.show(message);
    }

    static clear(): void {
        Toast.queue.length = 0;
    }

    static get pendingCount(): number {
        return Toast.queue.length;
    }

    private static schedule(): void {
        const current = Toast.owner;
        if (current && current.isValid) return;

        if (!director.getScene()) {
            Toast.queue.length = 0;
            return;
        }

        void Toast.open()
            .then((instance) => {
                if (!instance) Toast.queue.length = 0;
            })
            .catch((error) => {
                console.error('[Toast] 打开失败', error);
                Toast.queue.length = 0;
            });
    }

    @property({ type: Label, group: '吐司', tooltip: 'Bar/Label：提示文字' })
    label: Label = null!;

    @property({ group: '吐司', tooltip: '单条停留时长（秒）' })
    duration = 2;

    private remain = 0;
    private playing = false;
    private selfClosing = false;

    get currentText(): string {
        return this.label.string;
    }

    protected onInit(): void {
        this.closeOnBlank = false;
    }

    protected onOpen(): void {
        Toast.owner = this;
        this.playing = true;
        this.remain = 0;
        this.playNext();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.playing = false;
        this.remain = 0;
        if (Toast.owner === this) Toast.owner = null;
        if (!this.selfClosing) Toast.queue.length = 0;
        this.selfClosing = false;
    }

    update(deltaTime: number): void {
        if (!this.playing) return;
        this.remain -= deltaTime;
        if (this.remain > 0) return;
        this.playNext();
    }

    private playNext(): void {
        const next = Toast.queue.shift();
        if (next === undefined) {
            this.stop();
            return;
        }
        this.label.string = next;
        this.remain = Math.max(0.1, this.duration);
    }

    private stop(): void {
        this.playing = false;
        this.selfClosing = true;
        this.close();
    }
}
