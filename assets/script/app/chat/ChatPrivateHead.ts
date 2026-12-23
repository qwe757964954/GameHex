import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { FriendAvatarLoader } from '../friend/FriendAvatar';

const { ccclass, property } = _decorator;

export interface IChatPrivateHeadView {
    readonly name: string;
    readonly avatarId: string;
    readonly level: number;
    readonly timeText: string;
    readonly lastMsg: string;
    readonly online: boolean;
    readonly unread: number;
    readonly frame?: SpriteFrame | null;
    readonly onlineFrame?: SpriteFrame | null;
    readonly offlineFrame?: SpriteFrame | null;
}

@ccclass('ChatPrivateHead')
export class ChatPrivateHead extends Component {
    @property({ type: Sprite, tooltip: 'Bg：联系人底板（bg_chat_card，九宫格）' })
    background: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Head/Icon：头像（运行时按 img 加载）' })
    headIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Head/Frame：头像框' })
    headFrame: Sprite = null!;

    @property({ type: Node, tooltip: 'Head/Level：等级角标' })
    levelRoot: Node = null!;

    @property({ type: Label, tooltip: 'Head/Level/Label：等级数字' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'Time：最后一条消息时间' })
    timeLabel: Label = null!;

    @property({ type: Label, tooltip: 'LastMsg：最后一条消息摘要' })
    lastMsgLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Head/Dot：在线状态点' })
    onlineDot: Sprite = null!;

    @property({ type: Node, tooltip: 'Unread：未读角标整节点' })
    unreadNode: Node = null!;

    @property({ type: Label, tooltip: 'Unread/Label：未读数' })
    unreadLabel: Label = null!;

    onSelect: (() => void) | null = null;

    private avatar: FriendAvatarLoader | null = null;

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.headIcon);
        this.node.on(Button.EventType.CLICK, this.onSelectClick, this);
    }

    render(view: IChatPrivateHeadView): void {
        this.nameLabel.string = view.name;
        this.timeLabel.string = view.timeText;
        this.lastMsgLabel.string = view.lastMsg;

        const level = view.level > 0 ? view.level : 0;
        this.levelRoot.active = level > 0;
        this.levelLabel.string = level > 0 ? String(level) : '';
        if (view.frame) this.headFrame.spriteFrame = view.frame;

        if (view.online) {
            if (view.onlineFrame) this.onlineDot.spriteFrame = view.onlineFrame;
        } else if (view.offlineFrame) {
            this.onlineDot.spriteFrame = view.offlineFrame;
        }

        const unread = Math.max(0, Math.trunc(view.unread));
        this.unreadNode.active = unread > 0;
        this.unreadLabel.string = unread > 99 ? '99+' : String(unread);

        this.avatar?.apply(view.avatarId);
    }

    hide(): void {
        this.node.active = false;
    }

    private onSelectClick(): void {
        this.onSelect?.();
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}