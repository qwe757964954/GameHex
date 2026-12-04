import { _decorator, Button, Label, Sprite, SpriteFrame, type Color } from 'cc';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapUiEvent, type BigMapIntentEvent, BigMapIntent } from '../application/BigMapEvents';
import { BIGMAP_BUTTON_COLORS } from './BigMapTheme';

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

/** 野怪 / 迁城确认详情（基地建筑走 `BigMapPlotCard`）；生命周期、模态及空白关闭统一交给 PopupBase。 */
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

    /** 按钮文字原色：禁用时只改文字色（按钮预制体是 transition=NONE，interactable 本身不改变外观）。 */
    private primaryBaseColor: Color = null!;
    private secondaryBaseColor: Color = null!;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.primaryButton.node.on(Button.EventType.CLICK, this.onPrimary, this);
        this.secondaryButton.node.on(Button.EventType.CLICK, this.onSecondary, this);
        this.primaryBaseColor = this.primaryLabel.color.clone();
        this.secondaryBaseColor = this.secondaryLabel.color.clone();
    }
    protected onOpen(content?: IBigMapInfoPopupContent): void { this.render(content ?? null); }
    protected onClose(reason: PopupCloseReason): void {
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: BigMapIntent.Clear });
    }
    private onPrimary(): void { this.sendIntent({ kind: BigMapIntent.Primary }); }
    private onSecondary(): void { this.sendIntent({ kind: BigMapIntent.Secondary }); }
    private sendIntent(intent: BigMapIntentEvent): void { EventMgr.instance.emit(BigMapUiEvent.Intent, { intent }); }

    render(content: IBigMapInfoPopupContent | null): void {
        if (!content) return;
        this.infoTitle.string = content.title;
        this.infoBody.string = content.body;
        this.infoThumbnail.spriteFrame = content.icon;
        this.infoThumbnail.node.active = !!content.icon;
        this.renderButton(this.primaryButton, this.primaryLabel, content.primary, this.primaryBaseColor);
        this.renderButton(this.secondaryButton, this.secondaryLabel, content.secondary, this.secondaryBaseColor);
    }
    private renderButton(button: Button, label: Label, action: IBigMapInfoPopupAction | null, baseColor: Color): void {
        button.node.active = action !== null;
        label.string = action?.text ?? '';
        const enabled = action?.enabled ?? false;
        button.interactable = enabled;
        label.color = enabled ? baseColor : BIGMAP_BUTTON_COLORS.disabledText;
    }
}
