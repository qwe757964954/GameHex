import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('PanelHeader')
export class PanelHeader extends Component {
    @property({ type: Sprite, tooltip: '标题木牌底图；留空 = 只显示文字，不画木牌' })
    titlePlate: Sprite | null = null;

    @property({ type: Label, tooltip: '标题文字' })
    titleLabel: Label = null!;

    @property({ type: Button, tooltip: '关闭按钮；留空 = 本标题栏没有关闭钮（关闭钮可独立挂在面板右上角）' })
    closeButton: Button | null = null;

    private onClose: (() => void) | null = null;

    protected onLoad(): void {
        this.ensureCloseBound();
    }

    bindClose(handler: (() => void) | null): void {
        this.ensureCloseBound();
        this.onClose = handler;
    }

    setTitle(title: string): void {
        this.titleLabel.string = title;
    }

    setCloseVisible(visible: boolean): void {
        if (this.closeButton) this.closeButton.node.active = visible;
    }

    setTitleFrame(frame: SpriteFrame | null): void {
        if (this.titlePlate && frame) this.titlePlate.spriteFrame = frame;
    }

    private ensureCloseBound(): void {
        if (!this.closeButton) return;
        this.closeButton.node.on(Button.EventType.CLICK, this.handleCloseClick, this);
    }

    private handleCloseClick(): void {
        this.onClose?.();
    }

    protected onDestroy(): void {
        if (this.closeButton && this.closeButton.isValid) {
            this.closeButton.node.off(Button.EventType.CLICK, this.handleCloseClick, this);
        }
        this.onClose = null;
    }
}
