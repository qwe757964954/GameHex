import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { mailUnreadBadgeVisible } from './MailArt';
import { IMailRowView, MAIL_STATE_UNREAD } from './MailTable';

const { ccclass, property } = _decorator;

const TITLE_COLOR_UNREAD = new Color(66, 38, 18, 255);

const TITLE_COLOR_READ = new Color(120, 92, 68, 255);

const BACKGROUND_COLOR_UNREAD = new Color(255, 255, 255, 255);

const BACKGROUND_COLOR_READ = new Color(240, 232, 225, 255);

export interface IMailRowArt {
    readonly unread: SpriteFrame | null;
    readonly read: SpriteFrame | null;
}

@ccclass('MailRow')
export class MailRow extends Component {
    @property({ type: Sprite, tooltip: '行底图' })
    background: Sprite = null!;

    @property({ type: Sprite, tooltip: 'MailIcon：信封图标' })
    mailIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'UnreadBadge：未读标记' })
    unreadBadge: Node = null!;

    @property({ type: Label, tooltip: 'Title：邮件标题' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: 'Time：时间与状态' })
    timeLabel: Label = null!;

    @property({ type: Button, tooltip: 'ClaimBtn：领取' })
    claimButton: Button = null!;

    @property({ type: Button, tooltip: 'ViewBtn：查看' })
    viewButton: Button = null!;

    @property({ type: Button, tooltip: '整行点击' })
    button: Button = null!;

    onOpen: ((id: string) => void) | null = null;

    onClaim: ((id: string) => void) | null = null;

    private mailId = '';

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.emitOpen, this);
        this.viewButton.node.on(Button.EventType.CLICK, this.emitOpen, this);
        this.claimButton.node.on(Button.EventType.CLICK, this.emitClaim, this);
    }

    render(view: IMailRowView, art: IMailRowArt): void {
        this.mailId = view.id;

        const unread = view.state === MAIL_STATE_UNREAD;
        this.background.color = unread ? BACKGROUND_COLOR_UNREAD : BACKGROUND_COLOR_READ;
        this.titleLabel.string = view.title;
        this.titleLabel.color = unread ? TITLE_COLOR_UNREAD : TITLE_COLOR_READ;
        this.timeLabel.string = view.subText;
        this.mailIcon.spriteFrame = unread ? art.unread : art.read;
        this.unreadBadge.active = mailUnreadBadgeVisible(view.state);
        this.claimButton.node.active = view.takeable;
        this.viewButton.node.active = !view.takeable;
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