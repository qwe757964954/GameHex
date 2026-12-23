import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { FriendAvatarLoader } from './FriendAvatar';
import { FriendRowEvent } from './FriendEvents';
import type { IFriendRowView } from './FriendTable';

const { ccclass, property } = _decorator;

@ccclass('FriendApplyRow')
export class FriendApplyRow extends Component {
    @property({ type: Sprite, tooltip: 'Background：申请卡片底框' })
    background: Sprite = null;

    @property({ type: Sprite, tooltip: 'HeadFrame：头像框' })
    headFrame: Sprite = null;

    @property(SpriteFrame)
    frameBlue: SpriteFrame = null!;

    @property(SpriteFrame)
    frameRed: SpriteFrame = null!;

    @property(SpriteFrame)
    frameGreen: SpriteFrame = null!;

    @property({ type: Sprite, tooltip: 'Icon：头像（72×72，运行时按 `CmdFriend.img` 加载）' })
    icon: Sprite = null;

    @property({ type: Sprite, tooltip: 'LvTag：等级角标底' })
    lvTag: Sprite = null;

    @property({ type: Label, tooltip: 'Lv：等级数字' })
    lvLabel: Label = null;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'Power：战力文案' })
    powerLabel: Label = null;

    @property({ type: Node, tooltip: 'RejectBtn：拒绝按钮（珊瑚色底图）' })
    rejectButton: Node = null;

    @property({ type: Node, tooltip: 'AgreeBtn：添加按钮（绿色底图）' })
    agreeButton: Node = null;

    private avatar: FriendAvatarLoader | null = null;
    private friendId = '';

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.icon);
        this.rejectButton.on(Button.EventType.CLICK, this.emitReject, this);
        this.agreeButton.on(Button.EventType.CLICK, this.emitAgree, this);
    }

    render(view: IFriendRowView): void {
        this.friendId = view.id;
        this.lvLabel.string = view.level;
        this.nameLabel.string = view.name;
        this.powerLabel.string = view.powerText;
        this.headFrame.spriteFrame = view.frameColor === 'red' ? this.frameRed
            : view.frameColor === 'green' ? this.frameGreen : this.frameBlue;
        this.avatar?.apply(view.avatarId);
    }

    hide(): void {
        this.node.active = false;
    }

    private emitAgree(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.ApplyAgree, this.friendId);
    }

    private emitReject(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.ApplyReject, this.friendId);
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}
