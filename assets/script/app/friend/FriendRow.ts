import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame, Vec3 } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { FriendAvatarLoader } from './FriendAvatar';
import { friendTint } from './FriendArt';
import { FriendRowEvent } from './FriendEvents';
import type { IFriendRowView } from './FriendTable';

const { ccclass, property } = _decorator;

export interface IFriendRowArt {
    readonly gold: SpriteFrame | null;
    readonly blue: SpriteFrame | null;
    readonly mute: SpriteFrame | null;
}

@ccclass('FriendRow')
export class FriendRow extends Component {
    @property({ type: Sprite, tooltip: 'Bg：行底框（`fd_row_v2`，九宫格）' })
    background: Sprite = null;

    @property({ type: Sprite, tooltip: 'HeadFrame：头像框（`hud_avatar_frame`）' })
    headFrame: Sprite = null;

    @property({ type: Sprite, tooltip: 'Icon：头像（运行时按 `CmdFriend.img` 加载）' })
    icon: Sprite = null;

    @property({ type: Sprite, tooltip: 'LvTag：等级圆徽底（`hud_level_bg`，32×32）' })
    lvTag: Sprite = null;

    @property({ type: Label, tooltip: 'Lv：等级数字' })
    lvLabel: Label = null;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'Power：战力文案' })
    powerLabel: Label = null;

    @property({ type: Node, tooltip: 'Group：左侧那一组（删除模式下整组右移 64、下移 6）' })
    shiftGroup: Node = null;

    @property({ type: Node, tooltip: 'ChatBtn：私聊按钮（仅好友列表页签显示）' })
    chatButton: Node = null;

    @property({ type: Label, tooltip: 'ChatBtn/Label：私聊文案（静态）' })
    chatLabel: Label = null;

    @property({ type: Node, tooltip: 'ActionBtn：主按钮（赠送 / 申请 / 移除）' })
    actionButton: Node = null;

    @property({ type: Sprite, tooltip: 'ActionBtn：按钮底图（置灰时改 tint）' })
    actionBackground: Sprite = null;

    @property({ type: Label, tooltip: 'ActionBtn/Label：主按钮文案' })
    actionLabel: Label = null;

    @property({ type: Label, tooltip: 'Duration：在线 / 离线时长（仅好友列表页签显示）' })
    durationLabel: Label = null;

    @property({ type: Node, tooltip: 'CheckBtn：勾选框（仅好友列表页签的删除模式显示）' })
    checkButton: Node = null;

    @property({ type: Node, tooltip: 'CheckBtn/Mark：对勾（勾选时显示）' })
    checkMark: Node = null;

    private avatar: FriendAvatarLoader | null = null;
    private normalGroupPosition: Vec3 | null = null;
    private deleteGroupAnchor: Node | null = null;
    private friendId = '';

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.icon);
        this.normalGroupPosition = this.shiftGroup.position.clone();
        this.deleteGroupAnchor = this.node.getChildByName('DeleteGroupAnchor');
        this.actionButton.on(Button.EventType.CLICK, this.emitAction, this);
        this.chatButton.on(Button.EventType.CLICK, this.emitChat, this);
        this.checkButton.on(Button.EventType.CLICK, this.emitCheck, this);
    }

    render(view: IFriendRowView, art?: IFriendRowArt | null): void {
        this.friendId = view.id;
        const tint = friendTint(view.actionGray);
        const color = view.actionColor === 'mute'
            ? new Color(tint[0], tint[1], tint[2], 255)
            : new Color(255, 255, 255, 255);
        const frame = art
            ? view.actionColor === 'blue' ? art.blue : view.actionColor === 'mute' ? art.mute : art.gold
            : null;
        if (frame) this.actionBackground.spriteFrame = frame;

        this.lvLabel.string = view.level;
        this.nameLabel.string = view.name;
        this.powerLabel.string = view.powerText;
        this.avatar?.apply(view.avatarId);

        this.durationLabel.string = view.durationText;
        this.durationLabel.node.active = view.durationText.length > 0;

        this.chatButton.active = view.showChat;

        const target = view.showCheck ? this.deleteGroupAnchor?.position : this.normalGroupPosition;
        if (target) this.shiftGroup.setPosition(target.x, target.y, 0);

        this.actionButton.active = view.showAction;
        this.actionLabel.string = view.actionText;
        this.actionLabel.color = color;
        this.actionBackground.color = color;
        this.actionButton.getComponent(Button).interactable = view.actionEnabled;

        this.checkButton.active = view.showCheck;
        this.checkMark.active = view.showCheck && view.checkSelected;
    }

    hide(): void {
        this.node.active = false;
    }

    private emitAction(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.Action, this.friendId);
    }

    private emitChat(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.Chat, this.friendId);
    }

    private emitCheck(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.Check, this.friendId);
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}
