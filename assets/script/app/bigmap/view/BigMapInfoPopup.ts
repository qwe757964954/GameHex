import { _decorator, Button, Label, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapUiEvent, type BigMapIntentEvent, BigMapIntent } from '../application/BigMapEvents';

const { ccclass, property } = _decorator;

/** 弹窗底部一颗按钮的内容；`null` = 不显示。 */
export interface IBigMapInfoPopupAction {
    readonly text: string;
    readonly enabled: boolean;
}

export interface IBigMapInfoPopupContent {
    readonly title: string;
    readonly body: string;
    readonly icon: SpriteFrame | null;
    readonly primary: IBigMapInfoPopupAction | null;
    readonly secondary: IBigMapInfoPopupAction | null;
}

/** 野怪与基地建筑详情；生命周期、模态及空白关闭统一交给 PopupBase。 */
@ccclass('BigMapInfoPopup')
export class BigMapInfoPopup extends PopupBase {
    static prefabPath = 'ui/BigMapInfoPopup';
    @property(Label) private infoTitle: Label = null!;
    @property(Label) private infoBody: Label = null!;
    @property(Sprite) private infoThumbnail: Sprite = null!;
    @property(Button) private closeButton: Button = null!;
    @property(Button) private primaryButton: Button = null!;
    @property(Button) private secondaryButton: Button = null!;

    @property(Label) private primaryLabel: Label = null!;
    @property(Label) private secondaryLabel: Label = null!;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.primaryButton.node.on(Button.EventType.CLICK, this.onPrimary, this);
        this.secondaryButton.node.on(Button.EventType.CLICK, this.onSecondary, this);
    }
    protected onOpen(content: IBigMapInfoPopupContent): void { this.render(content); }
    protected onClose(reason: PopupCloseReason): void {
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: BigMapIntent.Clear });
    }
    private onCloseClick(): void { this.close(PopupCloseReason.CloseButton); }
    private onPrimary(): void { this.sendIntent({ kind: BigMapIntent.Primary }); }
    private onSecondary(): void { this.sendIntent({ kind: BigMapIntent.Secondary }); }
    private sendIntent(intent: BigMapIntentEvent): void { EventMgr.instance.emit(BigMapUiEvent.Intent, { intent }); }

    render(content: IBigMapInfoPopupContent): void {
        this.infoTitle.string = content.title;
        this.infoBody.string = content.body;
        this.infoThumbnail.spriteFrame = content.icon;
        this.infoThumbnail.node.active = !!content.icon;
        this.renderButton(this.primaryButton, this.primaryLabel, content.primary);
        this.renderButton(this.secondaryButton, this.secondaryLabel, content.secondary);
    }
    private renderButton(button: Button, label: Label, action: IBigMapInfoPopupAction | null): void {
        button.node.active = action !== null;
        label.string = action?.text ?? '';
        button.interactable = action?.enabled ?? false;
    }
}
