import {
    _decorator,
    Color,
    director,
    Graphics,
    Label,
    Node,
    UITransform,
} from 'cc';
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

    @property({ type: Node, group: '吐司', tooltip: 'Bar：底条 + 文字的容器（图形绘制的宿主）' })
    panel: Node = null!;

    @property({ type: Graphics, group: '吐司', tooltip: 'Bar 上的 cc.Graphics：按下面参数绘制深色圆角底条' })
    panelGraphics: Graphics = null!;

    @property({ type: Label, group: '吐司', tooltip: 'Bar/Label：提示文字' })
    label: Label = null!;

    @property({ group: '吐司', tooltip: '底条宽度（设计像素，固定宽；文字在其中居中）' })
    barWidth = 430;

    @property({ group: '吐司', tooltip: '底条高度（设计像素）。对齐聊天条比例：24 号字塞在 56 高里' })
    barHeight = 56;

    @property({ group: '吐司', tooltip: '圆角半径（会被自动收敛到 min(宽,高)/2 以内）' })
    cornerRadius = 12;

    @property({
        group: '吐司',
        tooltip: '底条填充色。默认 60% 黑（= 聊天条 hud_chat_bar.png 的实测像素 rgba(0,0,0,153)）',
    })
    barColor: Color = new Color(0, 0, 0, 153);

    @property({
        group: '吐司',
        tooltip: '左右内边距：文字可用宽度 = 底条宽 − 2×该值；超出只缩字不折行',
    })
    paddingX = 48;

    @property({ group: '吐司·文字', tooltip: '字号（聊天条消息正文同为 24）' })
    fontSize = 24;

    @property({ group: '吐司·文字', tooltip: '行高（聊天条同为 31，比字号松一点才好读）' })
    lineHeight = 31;

    @property({ group: '吐司·文字', tooltip: '字色：白 @ alpha 145（聊天条消息正文同款，不是纯白）' })
    fontColor: Color = new Color(255, 255, 255, 145);

    @property({ group: '吐司·文字', tooltip: '字距（聊天条同为 0.24）' })
    letterSpacing = 0.24;

    @property({ group: '吐司·文字', tooltip: '字体族（聊天条同为微软雅黑）' })
    fontFamily = 'Microsoft YaHei';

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
        this.applyLayout();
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

    private applyLayout(): void {
        const width = Math.max(64, this.barWidth);
        const height = Math.max(24, this.barHeight);
        const paddingX = Math.max(0, this.paddingX);
        const radius = Math.min(Math.max(0, this.cornerRadius), Math.min(width, height) / 2);

        this.panel.getComponent(UITransform).setContentSize(width, height);

        this.label.overflow = Label.Overflow.SHRINK;
        this.label.enableWrapText = false;
        this.applyTextStyle();

        this.label.node.getComponent(UITransform).setContentSize(Math.max(1, width - paddingX * 2), height);

        this.drawPanel(width, height, radius);
    }

    private applyTextStyle(): void {
        const label = this.label;
        label.fontSize = Math.max(1, this.fontSize);
        label.lineHeight = Math.max(1, this.lineHeight);
        label.color = this.fontColor;
        label.isBold = true;
        label.spacingX = this.letterSpacing;
        if (this.fontFamily) label.fontFamily = this.fontFamily;
    }

    private drawPanel(width: number, height: number, radius: number): void {
        const graphics = this.panelGraphics;
        graphics.clear();
        graphics.fillColor = this.barColor;
        graphics.roundRect(-width / 2, -height / 2, width, height, radius);
        graphics.fill();
    }
}
