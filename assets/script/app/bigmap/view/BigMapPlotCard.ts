import { _decorator, Button, Component, Graphics, Label, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BigMapUiEvent, type BigMapIntentEvent, BigMapIntent } from '../application/BigMapEvents';
import { drawBigMapCardPanel } from './BigMapSkin';
import { formatBigMapDuration } from './BigMapPresentationText';

const { ccclass, property } = _decorator;

const CONFIRM_CANCEL_TEXT = '确认取消？';
const CONFIRM_UPGRADE_TEXT = '确认升级？';

export interface IBigMapPlotCardAction {
    readonly text: string;
    readonly enabled: boolean;
}

export interface IBigMapPlotCardContent {

    readonly hexId: number;
    readonly name: string;
    readonly level: number;
    readonly targetLevel: number;

    readonly body: string;
    readonly icon: SpriteFrame | null;
    readonly busy: boolean;
    readonly remainSeconds: number;
    readonly primary: IBigMapPlotCardAction | null;
    readonly secondary: IBigMapPlotCardAction | null;
}

@ccclass('BigMapPlotCard')
export class BigMapPlotCard extends Component {
    @property(Graphics) private background: Graphics = null!;
    @property(Sprite) private thumbnail: Sprite = null!;
    @property(Label) private title: Label = null!;
    @property(Label) private status: Label = null!;
    @property(Label) private body: Label = null!;
    @property(Button) private primaryButton: Button = null!;
    @property(Label) private primaryLabel: Label = null!;
    @property(Button) private secondaryButton: Button = null!;
    @property(Label) private secondaryLabel: Label = null!;
    @property(Button) private closeButton: Button = null!;

    private content: IBigMapPlotCardContent | null = null;
    private painted = false;

    private confirmPending = false;

    protected onLoad(): void {
        this.paintBackground();
        this.primaryButton.node.on(Button.EventType.CLICK, this.handlePrimary, this);
        this.secondaryButton.node.on(Button.EventType.CLICK, this.handleSecondary, this);
        this.closeButton.node.on(Button.EventType.CLICK, this.handleClose, this);
    }

    protected onDisable(): void {
        this.confirmPending = false;
        this.content = null;
    }

    private paintBackground(): void {
        if (this.painted) return;
        const transform = this.node.getComponent(UITransform);
        drawBigMapCardPanel(this.background, transform.width, transform.height);
        this.painted = true;
    }

    render(content: IBigMapPlotCardContent | null): void {

        if (this.confirmPending && (
            !content || !this.content
            || content.hexId !== this.content.hexId
            || content.name !== this.content.name
            || content.level !== this.content.level
            || content.targetLevel !== this.content.targetLevel
            || content.busy !== this.content.busy
            || content.primary?.text !== this.content.primary?.text
        )) {
            this.confirmPending = false;
        }
        this.content = content;
        if (!content) return;
        this.paintBackground();
        this.title.string = content.level > 0
            ? (content.busy
                ? `${content.name}  Lv.${content.level} → ${content.targetLevel}`
                : `${content.name}  Lv.${content.level}`)
            : `${content.name}  建造中`;
        this.status.string = content.busy && content.remainSeconds > 0
            ? `剩余 ${formatBigMapDuration(content.remainSeconds)}` : '';
        this.status.node.active = this.status.string !== '';
        this.body.string = content.body;
        this.thumbnail.spriteFrame = content.icon;
        this.thumbnail.node.active = !!content.icon;
        this.renderAction(this.primaryButton, this.primaryLabel, content.primary);
        if (this.confirmPending) {

            this.primaryLabel.string = content.busy ? CONFIRM_CANCEL_TEXT : CONFIRM_UPGRADE_TEXT;
        }
        this.renderAction(this.secondaryButton, this.secondaryLabel, content.secondary);
    }

    private renderAction(button: Button, label: Label, action: IBigMapPlotCardAction | null): void {
        button.node.active = action !== null;
        label.string = action?.text ?? '';
        button.interactable = action?.enabled ?? false;
    }

    private eventScope = '';
    setEventScope(scope: string): void { this.eventScope = scope; }

    private sendIntent(intent: BigMapIntentEvent): void {
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }

    private handlePrimary(): void {
        const content = this.content;
        if (!content || !content.primary) return;
        if (!this.confirmPending) {
            this.confirmPending = true;
            this.primaryLabel.string = content.busy ? CONFIRM_CANCEL_TEXT : CONFIRM_UPGRADE_TEXT;
            return;
        }
        this.confirmPending = false;
        this.sendIntent({ kind: BigMapIntent.Primary });
    }
    private handleSecondary(): void { this.sendIntent({ kind: BigMapIntent.Secondary }); }

    private handleClose(): void { this.sendIntent({ kind: BigMapIntent.Clear }); }
}
