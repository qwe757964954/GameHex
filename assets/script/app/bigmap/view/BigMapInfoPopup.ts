import { _decorator, Button, Label, Sprite, SpriteFrame, type Color } from 'cc';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapUiEvent, type BigMapIntentEvent, BigMapIntent } from '../application/BigMapEvents';
import { BIGMAP_BUTTON_COLORS } from './BigMapTheme';

const { ccclass, property } = _decorator;

export interface IBigMapInfoPopupAction {
    readonly text: string;
    readonly enabled: boolean;
}

export interface IBigMapInfoPopupContent {
    readonly eventScope?: string;
    readonly title: string;
    readonly body: string;
    readonly icon: SpriteFrame | null;
    readonly primary: IBigMapInfoPopupAction | null;
    readonly secondary: IBigMapInfoPopupAction | null;
    readonly attack?: (IBigMapInfoPopupAction & { readonly roleId: string }) | null;
}

@ccclass('BigMapInfoPopup')
export class BigMapInfoPopup extends PopupBase {
    static prefabPath = 'ui/BigMapInfoPopup';
    @property(Label) private infoTitle: Label = null!;
    @property(Label) private infoBody: Label = null!;
    @property(Sprite) private infoThumbnail: Sprite = null!;
    @property(Button) private closeButton: Button = null!;
    @property(Button) private primaryButton: Button = null!;
    @property(Button) private secondaryButton: Button = null!;

    @property(Button) private attackButton: Button = null!;
    @property(Label) private attackLabel: Label = null!;
    private attackRoleId = '';
    @property(Label) private primaryLabel: Label = null!;
    @property(Label) private secondaryLabel: Label = null!;

    private primaryBaseColor: Color = null!;
    private secondaryBaseColor: Color = null!;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.primaryButton.node.on(Button.EventType.CLICK, this.onPrimary, this);
        this.secondaryButton.node.on(Button.EventType.CLICK, this.onSecondary, this);
        this.attackButton.node.on(Button.EventType.CLICK, this.onAttack, this);
        this.primaryBaseColor = this.primaryLabel.color.clone();
        this.secondaryBaseColor = this.secondaryLabel.color.clone();
    }
    protected onOpen(content?: IBigMapInfoPopupContent): void {
        if (content?.eventScope) this.eventScope = content.eventScope;
        this.render(content ?? null);
    }
    protected onClose(reason: PopupCloseReason): void {
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: BigMapIntent.Clear });
    }
    private onAttack(): void {
        this.sendIntent({ kind: BigMapIntent.AttackPlayer, roleId: this.attackRoleId });
    }
    private onPrimary(): void { this.sendIntent({ kind: BigMapIntent.Primary }); }
    private onSecondary(): void { this.sendIntent({ kind: BigMapIntent.Secondary }); }
    private eventScope = '';
    setEventScope(scope: string): void { this.eventScope = scope; }
    private sendIntent(intent: BigMapIntentEvent): void { EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent }); }

    render(content: IBigMapInfoPopupContent | null): void {
        if (!content) return;
        this.infoTitle.string = content.title;
        this.infoBody.string = content.body;
        this.infoThumbnail.spriteFrame = content.icon;
        this.infoThumbnail.node.active = !!content.icon;
        this.attackRoleId = content.attack?.roleId ?? '';
        this.renderButton(this.attackButton, this.attackLabel, content.attack ?? null, this.primaryBaseColor);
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
