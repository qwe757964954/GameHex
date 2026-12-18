import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { mailStampVisible, mailStateTextVisible } from './MailArt';
import { IMailRowView, MAIL_STATE_UNREAD } from './MailTable';

const { ccclass, property } = _decorator;

export interface IMailRowArt {
    readonly unread: SpriteFrame | null;
    readonly read: SpriteFrame | null;
}

@ccclass('MailRow')
export class MailRow extends Component {
    @property({ type: Sprite, tooltip: '本节点：行底图（未读 / 已读两张，运行时切换）' })
    background: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Deco：左侧信纸装饰（`ml_mail_deco`，静态）' })
    deco: Sprite = null!;

    @property({ type: Sprite, tooltip: 'MailIcon：信封图标（`ml_mail_icon`，静态）' })
    mailIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Title：邮件标题' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: 'Time：相对时间' })
    timeLabel: Label = null!;

    @property({ type: Label, tooltip: 'State：状态文本（只有「已读」显示）' })
    stateLabel: Label = null!;

    @property({ type: Node, tooltip: 'TakenStamp：「已领取」印章（只有已领取显示）' })
    takenStamp: Node = null!;

    @property({ type: RedDot, tooltip: 'UnreadDot：未读红点（工程通用 RedDot，按未读态显隐）' })
    unreadDot: RedDot = null!;

    @property({ type: Button, tooltip: 'ClaimBtn：行内「领取」（可领取时显示）' })
    claimButton: Button = null!;

    @property({ type: Button, tooltip: '本节点：整行可点（打开详情）' })
    button: Button = null!;

    onOpen: ((id: string) => void) | null = null;

    onClaim: ((id: string) => void) | null = null;

    private mailId = '';

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.emitOpen, this);
        this.claimButton.node.on(Button.EventType.CLICK, this.emitClaim, this);
    }

    render(view: IMailRowView, art: IMailRowArt): void {
        this.mailId = view.id;

        this.titleLabel.string = view.title;
        this.timeLabel.string = view.timeText;

        this.stateLabel.string = view.stateText;
        this.stateLabel.node.active = mailStateTextVisible(view.state) && !view.takeable;

        this.takenStamp.active = mailStampVisible(view.state);

        this.claimButton.node.active = view.takeable;

        this.unreadDot.setRedDot(view.state === MAIL_STATE_UNREAD ? 1 : 0);

        const frame = view.state === MAIL_STATE_UNREAD ? art.unread : art.read;
        this.background.spriteFrame = frame;
    }

    hide(): void {
        this.node.active = false;
    }

    private emitOpen(): void {
        if (!this.mailId) return;
        this.onOpen?.(this.mailId);
    }

    private emitClaim(): void {
        if (!this.mailId) return;
        this.onClaim?.(this.mailId);
    }
}
